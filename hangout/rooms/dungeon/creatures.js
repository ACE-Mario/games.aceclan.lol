// Tokens in the Walk-in Dungeon as 3D figures. People (bandits, guards, cultists, goblins, orcs, the undead, the
// party) are Hangout characters dressed from the token: skin and size picked from what the token is called, clothes in
// its colour. Animals and monsters are small low-poly models made here (no downloads, all original shapes).
//
// makeCreature(THREE, token) returns { group, avatar (or null), kind, height, setMoving(m, dt), dispose() }.
// Everything stands on y = 0 and faces +z. A square is 2 m across; size 2 tokens are twice as big.

import { Avatar } from "../../avatar.js?v=20261206a";

// name -> kind (first match wins). Kinds with "look" are Hangout characters; the rest are built below.
const KINDS = [
  [/\b(mimic)\b/, "mimic"],
  [/\b(dragons?|drakes?|wyrms?|wyverns?)\b/, "dragon"],
  [/\b(spiders?|ettercaps?)\b|silk mother/, "spider"],
  [/\b(rat|rats|ratling)\b/, "rat"],
  [/\b(wolf|wolves|dog|hound|jackal|worg|warg)\b/, "wolf"],
  [/\b(bat|bats|stirge)\b/, "bat"],
  [/\b(snakes?|serpents?|vipers?|nagas?)\b/, "snake"],
  [/\b(bears?|owlbears?)\b/, "bear"],
  [/\b(boars?|pigs?)\b/, "boar"],
  [/\b(oozes?|slimes?|jelly|jellies|puddings?|cube|blobs?)\b/, "ooze"],
  [/\b(beetles?|centipedes?|crabs?|scorpions?|insects?)\b/, "beetle"],
  [/\b(ghosts?|spirits?|specters?|spectres?|wraiths?|shades?|phantoms?)\b/, "ghost"],
  [/\b(elementals?|golems?|constructs?|warden)\b/, "golem"],
  [/\b(horses?|ponies|pony|mules?)\b/, "horse"],
  [/\b(cats?|panthers?|lions?|tigers?)\b/, "cat"],
  [/\b(crows?|ravens?|hawks?|eagles?|owls?|birds?)\b/, "bird"],
  [/\b(myconids?|gloomcaps?|mushrooms?|fungus|fungi|shriekers?|gas spores?)\b/, "shroom"],
  [/\b(skeletons?|bones|lich|hollow king)\b/, "skeleton"],
  [/\b(zombies?|ghouls?|ghasts?|wights?|drowned|corpses?|mummy|mummies|abbot)\b/, "zombie"],
  [/\b(goblins?|kobolds?|gnomes?|halflings?|imps?|snagtooth)\b/, "goblin"],
  [/\b(orcs?|hobgoblins?|bugbears?|gnolls?)\b/, "orc"],
  [/\b(ogres?|trolls?|ettins?|minotaurs?|(hill|stone|frost|fire|cloud|storm) giants?)\b/, "ogre"],
  [/\b(dwarf|dwarves|dwarfs|duergar)\b/, "dwarf"],
];
const LOOKS = {   // [skin, scale, style, hat]
  goblin: ["#7bb33a", 0.68, "spiky", "none"],
  orc: ["#6b8f4e", 1.12, "buzz", "none"],
  ogre: ["#8a9a6a", 1.55, "buzz", "none"],
  skeleton: ["#e9e4d4", 1.0, "buzz", "none"],
  zombie: ["#8fa38a", 1.0, "curly", "none"],
  dwarf: ["#e0ac69", 0.8, "beard", "none"],
  person: [null, 1.0, null, null],
};
const SKINS = ["#f1c27d", "#ffdbac", "#e0ac69", "#c68642", "#8d5524", "#5c3a21"];
const STYLES = ["curly", "beard", "spiky", "specs", "buzz", "buns", "beanie", "bob", "tied", "bunches"];

export function kindOf(t) {
  const n = String(t.name || "").toLowerCase();
  if (/^dm\b|^dm:/.test(n)) return "marker";
  for (const [re, k] of KINDS) if (re.test(n)) return k;
  return "person";
}
const seedOf = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export function makeCreature(THREE, t, { shadows = true } = {}) {
  const kind = kindOf(t);
  const size = Math.max(0.5, Math.min(6, t.size || 1));
  const group = new THREE.Group();
  const out = { group, avatar: null, kind, height: 2, setMoving: () => {}, dispose: () => {} };
  const look = LOOKS[kind];
  if (look) {
    const seed = seedOf(t.name || t.id);
    const [skin, scale, style, hat] = look;
    const body = /^#[0-9a-f]{6}$/i.test(t.c || "") ? t.c : "#6b5a48";
    const a = new Avatar({ style: style || STYLES[seed % STYLES.length], body, accent: kind === "skeleton" || kind === "zombie" ? "#2b2622" : "#3a2f25",
      skin: skin || SKINS[seed % SKINS.length], hat: hat || "none", face: kind === "person" || kind === "dwarf" ? "natural" : "angry" }, t.name || "");
    const s = scale * Math.max(1, size * 0.9);
    a.group.scale.setScalar(s);
    a.tag.visible = false;                       // the dungeon draws its own name tags (with HP)
    group.add(a.group);
    out.avatar = a;
    out.height = 1.9 * s;
    out.setMoving = (m, dt) => a.update(dt, m * 4.6, 0, {});
    out.dispose = () => a.dispose();
    return out;
  }
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, flatShading: true, ...o });
  const mats = [];
  const M = (c, o) => { const m = mat(c, o); mats.push(m); return m; };
  const add = (geo, m, x, y, z, parent = group) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = shadows; parent.add(o); return o; };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const S = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
  const C = (r, h, s = 8, rt = r) => new THREE.CylinderGeometry(rt, r, h, s);
  const legs = [];
  const eye = M("#ffd34d", { emissive: "#ffb000", emissiveIntensity: 0.9 });
  const tint = /^#[0-9a-f]{6}$/i.test(t.c || "") ? t.c : "#777";
  let h = 1;
  switch (kind) {
    case "rat": {
      const fur = M("#6d5d52");
      add(S(0.32, 1), fur, 0, 0.3, 0).scale.set(0.85, 0.7, 1.3);
      add(S(0.18, 1), fur, 0, 0.34, 0.42).scale.set(0.9, 0.85, 1.2);
      for (const s of [-1, 1]) { add(S(0.07), M("#d8a7a0"), s * 0.11, 0.5, 0.38); add(S(0.035), eye, s * 0.08, 0.38, 0.6); }
      const tail = add(C(0.025, 0.7, 5, 0.01), M("#c99a8f"), 0, 0.22, -0.62); tail.rotation.x = Math.PI / 2 - 0.3;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push(add(B(0.07, 0.2, 0.07), fur, sx * 0.17, 0.1, sz * 0.22));
      h = 0.7; break;
    }
    case "wolf": case "cat": case "boar": case "bear": case "horse": {
      const big = { wolf: 1, cat: 0.9, boar: 0.95, bear: 1.5, horse: 1.7 }[kind];
      const col = { wolf: "#7d7f85", cat: "#3a3330", boar: "#5a4334", bear: "#5b3f2a", horse: "#7a5534" }[kind];
      const fur = M(col);
      const g = new THREE.Group(); g.scale.setScalar(big); group.add(g);
      add(B(0.5, 0.45, 1.1), fur, 0, 0.75, 0, g);
      const head = add(B(0.36, 0.36, 0.42), fur, 0, 1.0, 0.65, g);
      add(B(0.2, 0.18, 0.26), M(kind === "boar" ? "#d39b8e" : col), 0, 0.92, 0.92, g);
      for (const s of [-1, 1]) {
        add(S(0.04), eye, s * 0.11, 1.06, 0.86, g);
        if (kind !== "boar" && kind !== "horse") add(new THREE.ConeGeometry(0.08, 0.2, 4), fur, s * 0.12, 1.25, 0.6, g);
        if (kind === "boar") add(new THREE.ConeGeometry(0.03, 0.16, 5), M("#f1ead8"), s * 0.1, 0.9, 1.05, g).rotation.x = -1.2;
      }
      if (kind === "horse") { head.position.set(0, 1.35, 0.75); head.scale.set(0.9, 1.2, 1.3); add(B(0.08, 0.5, 0.5), M("#2a1d14"), 0, 1.25, 0.35, g); }
      const tail = add(C(0.05, 0.5, 5, 0.02), fur, 0, 0.85, -0.65, g); tail.rotation.x = -0.9;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) legs.push(add(B(0.13, 0.55, 0.13), fur, sx * 0.17, 0.28, sz * 0.4, g));
      h = 1.3 * big; break;
    }
    case "spider": {
      const c = M(kind === "spider" && /silk mother/i.test(t.name) ? "#3a2a4a" : "#2c2624");
      const g = new THREE.Group(); g.scale.setScalar(Math.max(1, size)); group.add(g);
      add(S(0.42, 1), c, 0, 0.55, -0.3, g).scale.set(1, 0.85, 1.2);
      add(S(0.24, 1), c, 0, 0.5, 0.25, g);
      for (let i = 0; i < 4; i++) for (const s of [-1, 1]) add(S(0.035), eye, s * (0.05 + i * 0.03), 0.6 - (i % 2) * 0.05, 0.45, g);
      for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
        const leg = new THREE.Group(); leg.position.set(s * 0.18, 0.5, 0.15 - i * 0.18); leg.rotation.y = s * (0.4 + i * 0.35) - (s < 0 ? Math.PI : 0);
        add(C(0.03, 0.6, 5), c, 0.28, 0.12, 0, leg).rotation.z = -1.0;
        add(C(0.025, 0.6, 5), c, 0.62, -0.18, 0, leg).rotation.z = 0.6;
        g.add(leg); legs.push(leg);
      }
      h = 1 * Math.max(1, size); break;
    }
    case "bat": case "bird": {
      const c = M(kind === "bat" ? "#2b2530" : "#26242a");
      add(S(0.2, 1), c, 0, 1.6, 0).scale.set(0.9, 1, 1.1);
      for (const s of [-1, 1]) {
        add(S(0.03), eye, s * 0.07, 1.68, 0.17);
        const wing = add(new THREE.ConeGeometry(0.25, 0.7, 3), c, s * 0.38, 1.62, 0); wing.rotation.z = s * Math.PI / 2; wing.scale.z = 0.15;
        legs.push(wing);
      }
      out.flying = true;
      h = 1.9; break;
    }
    case "snake": {
      const c = M("#4f7d3a");
      for (let i = 0; i < 7; i++) add(S(0.16 - i * 0.012, 1), c, Math.sin(i * 0.9) * 0.25, 0.14, 0.4 - i * 0.18);
      add(S(0.18, 1), c, 0, 0.55, 0.5).scale.set(1, 0.8, 1.3);
      add(C(0.13, 0.5, 6), c, 0, 0.3, 0.48);
      for (const s of [-1, 1]) add(S(0.035), eye, s * 0.08, 0.6, 0.68);
      h = 0.8; break;
    }
    case "ooze": {
      const m = M(t.c && t.c !== "#e5484d" ? t.c : "#5fbf4a", { transparent: true, opacity: 0.72, roughness: 0.15 });
      const blob = add(S(0.7 * Math.max(1, size * 0.8), 2), m, 0, 0.55, 0); blob.scale.y = 0.75;
      add(S(0.08), eye, -0.18, 0.8, 0.5); add(S(0.08), eye, 0.2, 0.75, 0.52);
      out.blob = blob;
      h = 1.2; break;
    }
    case "beetle": {
      const c = M("#3c4a5a", { roughness: 0.35, metalness: 0.3 });
      add(S(0.45, 1), c, 0, 0.42, 0).scale.set(1, 0.55, 1.3);
      add(S(0.2, 1), c, 0, 0.38, 0.55);
      for (const s of [-1, 1]) { add(S(0.04), eye, s * 0.1, 0.45, 0.72); add(new THREE.ConeGeometry(0.03, 0.3, 4), c, s * 0.1, 0.4, 0.85).rotation.x = Math.PI / 2; }
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) legs.push(add(B(0.4, 0.05, 0.05), c, s * 0.42, 0.25, 0.25 - i * 0.25));
      h = 0.8; break;
    }
    case "ghost": {
      const m = M("#cfe3ff", { transparent: true, opacity: 0.55, emissive: "#9fc3ff", emissiveIntensity: 0.4 });
      add(new THREE.ConeGeometry(0.55, 1.6, 10, 1, true), m, 0, 0.95, 0).rotation.x = Math.PI;
      add(S(0.36, 1), m, 0, 1.85, 0);
      for (const s of [-1, 1]) add(S(0.06), M("#0d1b2e"), s * 0.13, 1.9, 0.3);
      out.flying = true;
      h = 2.3; break;
    }
    case "golem": {
      const st = M(/forge|ember|fire/i.test(t.name) ? "#5a3b2c" : "#77736a");
      const g = new THREE.Group(); g.scale.setScalar(Math.max(1.2, size * 0.85)); group.add(g);
      add(B(0.9, 0.9, 0.6), st, 0, 1.35, 0, g);
      add(B(0.45, 0.4, 0.4), st, 0, 2.0, 0.05, g);
      for (const s of [-1, 1]) {
        add(B(0.09, 0.06, 0.02), M("#ff8a2a", { emissive: "#ff6a00", emissiveIntensity: 1.2 }), s * 0.1, 2.05, 0.26, g);
        legs.push(add(B(0.3, 0.9, 0.3), st, s * 0.25, 0.45, 0, g));
        add(B(0.26, 0.9, 0.26), st, s * 0.6, 1.25, 0, g);
      }
      h = 2.3 * Math.max(1.2, size * 0.85); break;
    }
    case "dragon": {
      const sc = M(tint !== "#e5484d" ? tint : "#7a2323");
      const g = new THREE.Group(); g.scale.setScalar(Math.max(1, size * 0.8)); group.add(g);
      add(S(0.6, 1), sc, 0, 1.0, 0).scale.set(0.9, 0.8, 1.5);
      g.add(group.children.pop());
      const neck = add(C(0.18, 0.9, 6, 0.12), sc, 0, 1.55, 0.75, g); neck.rotation.x = 0.7;
      add(B(0.36, 0.3, 0.6), sc, 0, 1.95, 1.15, g);
      for (const s of [-1, 1]) {
        add(S(0.05), eye, s * 0.13, 2.02, 1.4, g);
        add(new THREE.ConeGeometry(0.06, 0.35, 4), M("#e8dcc0"), s * 0.12, 2.2, 1.0, g).rotation.x = -0.6;
        const wing = add(new THREE.ConeGeometry(0.9, 1.8, 3), sc, s * 1.0, 1.6, -0.1, g); wing.rotation.z = s * 1.2; wing.scale.z = 0.08;
        legs.push(wing);
        for (const z of [-0.45, 0.45]) add(B(0.18, 0.7, 0.18), sc, s * 0.35, 0.35, z, g);
      }
      const tail = add(new THREE.ConeGeometry(0.2, 1.6, 6), sc, 0, 0.8, -1.4, g); tail.rotation.x = -Math.PI / 2 - 0.2;
      out.wings = true;
      h = 2.4 * Math.max(1, size * 0.8); break;
    }
    case "mimic": {
      const wood = M("#7a4a24"), lid = new THREE.Group();
      add(B(1.0, 0.55, 0.7), wood, 0, 0.28, 0);
      lid.position.set(0, 0.55, -0.35); group.add(lid);
      add(B(1.0, 0.25, 0.7), M("#6a3e1c"), 0, 0.12, 0.35, lid);
      for (let i = 0; i < 7; i++) add(new THREE.ConeGeometry(0.04, 0.14, 4), M("#f1ead8"), -0.42 + i * 0.14, 0.52, 0.34).rotation.x = Math.PI;
      add(B(0.8, 0.06, 0.5), M("#a3263a"), 0, 0.5, 0.05);
      out.lid = lid;
      h = 1.1; break;
    }
    case "shroom": {
      const cap = M(/gloom/i.test(t.name) ? "#6b4fa0" : "#b5493a");
      add(C(0.2, 0.9, 8, 0.16), M("#e8dcc4"), 0, 0.45, 0);
      add(new THREE.SphereGeometry(0.55, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), cap, 0, 0.85, 0);
      for (const s of [-1, 1]) add(S(0.05), eye, s * 0.1, 0.65, 0.18);
      h = 1.5; break;
    }
    default: {                                    // a DM marker: a glowing pin only the DM is likely to see
      add(new THREE.ConeGeometry(0.25, 0.7, 4), M("#b197fc", { emissive: "#845ef7", emissiveIntensity: 0.8 }), 0, 1.2, 0).rotation.x = Math.PI;
      add(S(0.22, 1), M("#b197fc", { emissive: "#845ef7", emissiveIntensity: 0.8 }), 0, 1.6, 0);
      h = 1.9;
    }
  }
  out.height = h;
  let ph = Math.random() * 6;
  out.setMoving = (m, dt) => {
    ph += dt * (2 + m * 9);
    legs.forEach((l, i) => {
      if (out.flying || out.wings) { l.rotation.x = Math.sin(ph * 2 + i) * 0.5; return; }
      l.rotation.x = Math.sin(ph + (i % 2) * Math.PI) * 0.5 * m;
    });
    if (out.flying) group.children.forEach(c => { if (c.isMesh) c.position.y += Math.sin(ph * 1.5) * 0.002; });
    if (out.blob) out.blob.scale.set(1 + Math.sin(ph) * 0.05, 0.75 - Math.sin(ph) * 0.05, 1 + Math.sin(ph) * 0.05);
    if (out.lid) out.lid.rotation.x = -0.15 - Math.max(0, Math.sin(ph * 0.7)) * 0.35;
  };
  out.dispose = () => {
    group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    for (const m of mats) m.dispose();
  };
  return out;
}

/** Make every material in a figure see-through (hidden tokens, for the DM) or solid again. */
export function ghostly(group, on) {
  group.traverse(o => {
    if (!o.isMesh) return;
    const ms = [].concat(o.material);
    for (const m of ms) {
      if (m.userData.dgOpacity === undefined) m.userData.dgOpacity = { t: m.transparent, o: m.opacity };
      m.transparent = on ? true : m.userData.dgOpacity.t;
      m.opacity = on ? 0.38 : m.userData.dgOpacity.o;
      m.needsUpdate = true;
    }
  });
}
