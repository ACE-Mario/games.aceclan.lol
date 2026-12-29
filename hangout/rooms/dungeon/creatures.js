// Tokens in the Walk-in Dungeon as 3D figures. People (bandits, guards, cultists, goblins, orcs, the undead, the
// party) are Hangout characters dressed from the token: skin and size picked from what the token is called. Player
// characters wear their token's colour; everyone else is dressed for who they are (see ROLES: monks in hooded robes,
// guards in helmets and tabards, smiths in aprons...), and the token's colour goes on the round base they stand on, so
// friend and foe still read at a glance. Animals and monsters are small low-poly models made here (no downloads, all
// original shapes).
//
// makeCreature(THREE, token) returns { group, avatar (or null), kind, height, setMoving(m, dt), dispose() }.
// Everything stands on y = 0 and faces +z. A square is 2 m across; size 2 tokens are twice as big.

import { Avatar } from "../../avatar.js?v=20261227rf";

// name -> kind (first match wins). Kinds with "look" are Hangout characters; the rest are built below.
const KINDS = [
  [/\b(mimic)\b/, "mimic"],
  [/\b(animated (armou?r|swords?|statues?)|flying swords?|gargoyles?|scarecrows?)\b/, "golem"],
  [/\b(goats?|sheep|rams?|lambs?)\b/, "goat"],
  [/\b(oxen|ox|cows?|cattle|bulls?|donkeys?|deer|stags?|elks?|camels?)\b/, "horse"],
  [/\b(shadows?|regrets?|hushlings?|the hush)\b/, "ghost"],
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
  [/\b(devils?|demons?|fiends?|imps?|balor|succubus|incubus)\b/, "demon"],
  [/\b(angels?|devas?|planetar|solar)\b/, "angel"],
  [/\b(vampires?)\b/, "vampire"],
  [/\b(hags?|witch|witches)\b/, "hag"],
  [/\b(lizardfolk|kobold|sahuagin|kuo-toa|yuan-ti)\b/, "lizard"],
  [/\b(sharks?|fish|eels?|piranhas?|quippers?)\b/, "fish"],
  [/\b(treants?|trees?|shrubs?|blights?|shambling mound)\b/, "tree"],
  [/\b(mephits?|azers?|salamanders?|djinni|efreeti)\b/, "elemental"],
  [/\b(aboleths?|krakens?|octopus|tentacles?|grick|roper|gibbering)\b/, "aberration"],
];
// Every kind a token's "model" field may name (set by the Tabletop's SRD library, or the DM's "3D look" picker)
export const KIND_NAMES = ["person", "goblin", "orc", "dwarf", "lizard", "hag", "vampire", "ogre", "skeleton", "zombie", "ghost", "demon", "angel",
  "dragon", "wolf", "cat", "bear", "boar", "horse", "goat", "rat", "bat", "bird", "snake", "spider", "beetle", "fish", "ooze", "shroom", "tree",
  "elemental", "golem", "aberration", "mimic", "marker"];
const LOOKS = {   // [skin, scale, style, hat]
  goblin: ["#7bb33a", 0.68, "spiky", "none"],
  orc: ["#6b8f4e", 1.12, "buzz", "none"],
  ogre: ["#8a9a6a", 1.55, "buzz", "none"],
  skeleton: ["#e9e4d4", 1.0, "buzz", "none"],
  zombie: ["#8fa38a", 1.0, "curly", "none"],
  dwarf: ["#e0ac69", 0.8, "beard", "none"],
  lizard: ["#5f8f4a", 1.0, "buzz", "none"],
  hag: ["#7d9a6a", 0.95, "curly", "none"],
  vampire: ["#e9e2e4", 1.0, "tied", "none"],
  demon: ["#a8322a", 1.15, "buzz", "none"],
  angel: ["#f3d9a4", 1.15, "bob", "none"],
  person: [null, 1.0, null, null],
};
const SKINS = ["#f1c27d", "#ffdbac", "#e0ac69", "#c68642", "#8d5524", "#5c3a21"];

// ---- Dressed for who they are ------------------------------------------------------------------------------------------
// Every NPC used to wear a shirt in its token's colour, and Tabletop's NPCs are almost all the same green, so a room of
// monks, guards and scholars was a room of identical green people. Now the words in a token's name pick an outfit
// (first match wins; the lists come from the names in the campaigns played so far). Colours are earthy and matte.
// extras: robe (long skirt to the floor), hood, helmet, tabard, apron, cloak. A role can also set the hair, a hat or a
// size (children). Nothing here changes the token, only how its figure looks.
const ROLES = [
  { id: "monk", re: /\b(brother|sister|monks?|novices?|abbot|abbess|friars?|nuns?|avowed|gatekeepers?|acolytes?|priests?|priestess|clerics?)\b/,
    body: ["#6b4f3a", "#5c5148", "#7a6a55", "#4f4a44"], extras: ["robe", "hood"], style: "buzz" },
  { id: "scholar", re: /\b(scholars?|sages?|clerks?|librarians?|scribes?|master|wizards?|mages?|cartographers?|archivists?|tutors?|alchemists?)\b/,
    body: ["#2f4a6b", "#4a2f4f", "#2f5a4a", "#5a3a2a"], extras: ["robe"] },
  { id: "guard", re: /\b(guards?|captain|soldiers?|watch(man|men)?|sentry|sentries|knights?|sergeant|militia|patrol)\b/,
    body: ["#6f747c"], accent: ["#3a3530"], tabard: ["#7a2a2a", "#2a4a7a", "#2f5a3a"], extras: ["helmet", "tabard"] },
  { id: "rough", re: /\b(thugs?|smugglers?|bandits?|brigands?|cutthroats?|thie(f|ves)|rogues?|ruffians?|pirates?|raiders?|cultists?|crooks?|toughs?)\b|'s (man|men)\b/,
    body: ["#3d332b", "#2f2a26", "#4a3b2c"], accent: ["#2a2522"], extras: ["hood?"] },
  { id: "worker", re: /\b(smiths?|blacksmiths?|bakers?|cooks?|innkeepers?|barkeeps?|bartenders?|butchers?|tanners?)\b/,
    body: ["#7a6a4f", "#8a5a3c", "#5f6b4a", "#9a8a6a"], accent: ["#4a3b2c", "#3a3a40"], extras: ["apron"] },
  { id: "village", re: /\b(farmers?|carters?|tinkers?|coachm[ae]n|villagers?|pilgrims?|labourers?|miners?|stablehands?|fisher\w*|merchants?|traders?|peddlers?|crowd|wife|husband|elder|grandm\w*|grandf\w*)\b/,
    body: ["#7a6a4f", "#8a5a3c", "#5f6b4a", "#9a8a6a", "#6a5a7a", "#7a4a4a"], accent: ["#4a3b2c", "#3a3a40", "#5a4a3a"] },
  { id: "noble", re: /\b(lady|ladies|madame|duchess|countess|baroness|princess|queen)\b/,
    body: ["#6a2a3a", "#2a3a6a", "#4a2a5a", "#2a5a4a"], accent: ["#d8c8a0"], extras: ["robe"], hat: n => /queen|princess/.test(n) ? "crown" : "none" },
  { id: "noble", re: /\b(lord|lords|sir|duke|count|baron|prince|king|noble\w*)\b/,
    body: ["#6a2a3a", "#2a3a6a", "#4a2a5a", "#2a5a4a"], accent: ["#1e1b22"], extras: ["cloak"], hat: n => /king|prince/.test(n) ? "crown" : "none" },
  { id: "child", re: /\b(boys?|girls?|child|children|kids?|lad|lass|urchins?)\b/,
    body: ["#7a6a4f", "#5f6b4a", "#8a5a3c", "#5a6a8a"], accent: ["#4a3b2c"], scale: 0.72 },
  { id: "traveller", re: /\b(hooded|cloaked|strangers?|travell?ers?|wanderers?)\b/,
    body: ["#4a4038"], accent: ["#2d2823"], extras: ["cloak", "hood"], style: "buzz" },
];
// people the names don't place: plain village clothes, picked by name so they're the same on every screen
const PLAIN = { body: ["#7a6a4f", "#8a5a3c", "#5f6b4a", "#6a5a7a", "#5a6a7a", "#7a4a4a", "#8a7a5a"], accent: ["#4a3b2c", "#3a3a40", "#5a4a3a"] };
// monsters that wear clothes: worn leathers and rags (their token colour is on the base)
const KIT = {
  goblin: ["#5a4a36", "#4a3f33", "#6b5a40"], orc: ["#4a3f33", "#3f3a33", "#5a4430"], ogre: ["#6b5a40", "#5a4a36"], lizard: ["#4a3f33"],
  skeleton: ["#6b6458", "#4f4a40"], zombie: ["#5f5a4c", "#4f4a40"], dwarf: null, hag: ["#3f4a36", "#3a3330"], vampire: ["#2a1420"],
  demon: ["#3a1a14"], angel: ["#e8e2d4"],
};
const pickBy = (list, seed, k = 0) => list[(seed >>> k) % list.length];
/** How a token's figure stands: "kneel" (kneeling, praying, sitting) or "lie" (the dead, carcasses, sleepers), else "". */
export function poseOf(t) {
  const n = String(t.name || "").toLowerCase();
  if (/\b(dead|corpses?|carcass(es)?|bodies|asleep|sleeping|unconscious|cocoon(ed)?|slain)\b/.test(n)) return "lie";
  if (/\b(kneeling|kneels|praying|sitting|seated)\b/.test(n)) return "kneel";
  return "";
}

// matte cloth and metal for the extras (shared by every figure; never disposed)
const cloth = new Map();
function clothMat(THREE, c, metal) {
  const k = c + (metal ? "m" : "");
  if (!cloth.has(k)) cloth.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: metal ? 0.55 : 0.85, metalness: metal ? 0.35 : 0, flatShading: true }));
  return cloth.get(k);
}
// Extras are built in the avatar's own joint space, where one unit is a "block" (U = 0.142 before the body's scale): the
// torso is 2 wide, 2 tall (from its hip joint up) and 1 deep, the head 1.25 wide and 1.2 tall and deep, the legs 1.83
// long. The numbers below are in those blocks.
const BU = 0.142;
function dress(THREE, a, extras, col) {
  const b = a.bones;
  if (!b) return [];
  const made = [];
  const box = (w, h, d, c, x, y, z, parent, metal) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w * BU, h * BU, d * BU), clothMat(THREE, c, metal));
    m.position.set(x * BU, y * BU, z * BU); m.castShadow = true; parent.add(m); made.push(m); return m;
  };
  for (const x of extras) {
    if (x === "robe") {                       // a long skirt from the belt to the floor (it hides the legs; robes do)
      const g = new THREE.CylinderGeometry(1.12 * BU, 1.38 * BU, 2.05 * BU, 8);
      const m = new THREE.Mesh(g, clothMat(THREE, col.robe || col.body));
      m.scale.z = 0.62; m.position.set(0, -0.86 * BU, 0); m.castShadow = true;
      b.torso.add(m); made.push(m);
    }
    if (x === "hood") {                       // open at the front: top, two sides, back, and a fold over the shoulders
      const c = col.hood || col.body;
      box(1.5, 0.26, 1.42, c, 0, 1.3, -0.02, b.head);
      for (const sd of [-1, 1]) box(0.16, 1.2, 1.4, c, sd * 0.7, 0.62, -0.02, b.head);
      box(1.5, 1.3, 0.18, c, 0, 0.62, -0.68, b.head);
      box(2.2, 0.3, 1.2, c, 0, 1.92, -0.02, b.torso);
    }
    if (x === "helmet") {                     // a round steel cap with a rim and a nose guard
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.74 * BU, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), clothMat(THREE, "#8a8f96", true));
      cap.position.set(0, 1.02 * BU, 0); cap.scale.set(1, 0.85, 1); cap.castShadow = true; b.head.add(cap); made.push(cap);
      box(1.56, 0.12, 1.5, "#6f747c", 0, 1.05, 0, b.head, true);
      box(0.14, 0.5, 0.1, "#6f747c", 0, 0.78, 0.66, b.head, true);
    }
    if (x === "tabard") box(1.3, 2.5, 0.12, col.tabard, 0, 0.75, 0.55, b.torso);
    if (x === "apron") box(1.5, 2.9, 0.1, col.apron, 0, 0.3, 0.55, b.torso);
    if (x === "cloak") box(2.2, 3.7, 0.12, col.cloak || "#2d2823", 0, 0.1, -0.58, b.torso);
  }
  return made;
}
const STYLES = ["curly", "beard", "spiky", "specs", "buzz", "buns", "beanie", "bob", "tied", "bunches"];

export function kindOf(t) {
  const n = String(t.name || "").toLowerCase();
  if (/^dm\b|^dm:/.test(n)) return "marker";
  if (t.model && KIND_NAMES.includes(t.model)) return t.model;
  for (const [re, k] of KINDS) if (re.test(n)) return k;
  return "person";
}
const seedOf = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export function makeCreature(THREE, t, { shadows = true } = {}) {
  const kind = kindOf(t);
  const size = Math.max(0.5, Math.min(6, t.size || 1));
  const group = new THREE.Group();
  // pose: "kneel" or "lie" from the name (the dungeon lays "lie" figures down, people kneel themselves below)
  const out = { group, avatar: null, kind, height: 2, pose: poseOf(t), setMoving: () => {}, dispose: () => {} };
  const look = LOOKS[kind];
  if (look) {
    const seed = seedOf(t.name || t.id);
    const [skin, scale, style, hat] = look;
    const name = String(t.name || "").toLowerCase();
    const tokenCol = /^#[0-9a-f]{6}$/i.test(t.c || "") ? t.c : "#6b5a48";
    // who they are: a player's character wears their own token colour; people get an outfit from their name; monsters
    // that wear clothes get worn leathers (dwarves are people too)
    const pc = !!(t.owner || t.char);
    const role = !pc && (kind === "person" || kind === "dwarf") ? ROLES.find(r => r.re.test(name)) || null : null;
    const wear = pc ? null : role || (kind === "person" || kind === "dwarf" ? PLAIN : null);
    const body = pc ? tokenCol : wear ? pickBy(wear.body, seed) : KIT[kind] ? pickBy(KIT[kind], seed) : tokenCol;
    const extras = ((role && role.extras) || []).filter(x => !x.endsWith("?") || seed % 2).map(x => x.replace("?", ""));
    // (under a robe the trousers are the robe's colour: a pale pair peeked out at the sides)
    const accent = kind === "skeleton" || kind === "zombie" ? "#2b2622" : extras.includes("robe") ? body
      : wear && wear.accent ? pickBy(wear.accent, seed, 3) : "#3a2f25";
    const a = new Avatar({ style: (role && role.style) || (extras.includes("hood") ? "buzz" : style || STYLES[seed % STYLES.length]), body, accent,
      skin: skin || SKINS[seed % SKINS.length], hat: (role && role.hat && role.hat(name)) || hat || "none",
      face: kind === "person" || kind === "dwarf" ? "natural" : "angry" }, t.name || "");
    const s = scale * Math.max(1, size * 0.9) * ((role && role.scale) || 1);
    a.group.scale.setScalar(s);
    a.tag.visible = false;                       // the dungeon draws its own name tags (with HP)
    group.add(a.group);
    const extra = dress(THREE, a, extras, {
      body, hood: extras.includes("cloak") ? "#2d2823" : body, robe: body,
      tabard: role && role.tabard ? pickBy(role.tabard, seed, 5) : body,
      apron: /smith|tanner|butcher/.test(name) ? "#4a3626" : "#d8d0bc", cloak: role && role.id === "noble" ? "#1e1b22" : "#2d2823",
    });
    const dressed = extra.length;
    if (kind === "demon" || kind === "angel" || kind === "vampire") {
      const X = (geo, c, o) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, flatShading: true, ...o }); const me = new THREE.Mesh(geo, m); me.castShadow = shadows; a.group.add(me); extra.push(me); return me; };
      if (kind === "demon") for (const sd of [-1, 1]) { const h = X(new THREE.ConeGeometry(0.06, 0.32, 6), "#2a1a14"); h.position.set(sd * 0.14, 1.95, 0.02); h.rotation.z = -sd * 0.45; }
      if (kind === "angel") { const r = X(new THREE.TorusGeometry(0.17, 0.025, 6, 20), "#ffe58a", { emissive: "#ffcf3a", emissiveIntensity: 0.9 }); r.position.set(0, 2.08, 0); r.rotation.x = Math.PI / 2; }
      if (kind !== "vampire") for (const sd of [-1, 1]) {
        const w = X(new THREE.ConeGeometry(0.45, 1.1, 3), kind === "angel" ? "#f4f1e8" : "#3a1414");
        w.position.set(sd * 0.42, 1.35, -0.22); w.rotation.z = sd * 1.15; w.scale.z = 0.1;
      }
      if (kind === "vampire") { const c = X(new THREE.ConeGeometry(0.45, 1.3, 10, 1, true), "#1a0d14", { side: THREE.DoubleSide }); c.position.set(0, 0.95, -0.06); }
    }
    out.avatar = a;
    out.height = 1.9 * s;
    // kneeling (or sitting) people sit on the floor and get up to walk; the lying ones are laid down by the dungeon
    if (out.pose === "kneel") { a.play("sit"); out.height = 1.3 * s; }
    out.setMoving = (m, dt) => {
      if (out.pose === "kneel" && m === 0 && !a.sitting) a.play("sit");
      a.update(dt, m * 4.6, 0, {});
    };
    out.dispose = () => {
      a.dispose();
      extra.forEach((m, i) => { m.geometry.dispose(); if (i >= dressed) m.material.dispose(); });   // dress()'s cloth is shared
    };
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
    case "wolf": case "cat": case "boar": case "bear": case "horse": case "goat": {
      const big = { wolf: 1, cat: 0.9, boar: 0.95, bear: 1.5, horse: 1.7, goat: 0.85 }[kind];
      const col = { wolf: "#7d7f85", cat: "#3a3330", boar: "#5a4334", bear: "#5b3f2a", horse: "#7a5534", goat: "#cfc6b4" }[kind];
      const fur = M(col);
      const g = new THREE.Group(); g.scale.setScalar(big); group.add(g);
      add(B(0.5, 0.45, 1.1), fur, 0, 0.75, 0, g);
      const head = add(B(0.36, 0.36, 0.42), fur, 0, 1.0, 0.65, g);
      add(B(0.2, 0.18, 0.26), M(kind === "boar" ? "#d39b8e" : col), 0, 0.92, 0.92, g);
      for (const s of [-1, 1]) {
        add(S(0.04), eye, s * 0.11, 1.06, 0.86, g);
        if (kind !== "boar" && kind !== "horse" && kind !== "goat") add(new THREE.ConeGeometry(0.08, 0.2, 4), fur, s * 0.12, 1.25, 0.6, g);
        if (kind === "goat") add(new THREE.ConeGeometry(0.05, 0.32, 5), M("#6b6050"), s * 0.1, 1.28, 0.52, g).rotation.x = -0.7;   // swept-back horns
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
    case "fish": {
      const c = M(/shark/i.test(t.name) ? "#6f7f8c" : "#4a7a8c");
      add(S(0.4, 1), c, 0, 0.9, 0).scale.set(0.6, 0.7, 1.6);
      const tail = add(new THREE.ConeGeometry(0.3, 0.5, 3), c, 0, 0.9, -0.75); tail.rotation.x = Math.PI / 2; tail.scale.z = 0.25;
      add(new THREE.ConeGeometry(0.15, 0.35, 3), c, 0, 1.3, -0.05).scale.z = 0.3;
      for (const sd of [-1, 1]) { add(S(0.045), eye, sd * 0.18, 1.0, 0.45); legs.push(add(new THREE.ConeGeometry(0.1, 0.3, 3), c, sd * 0.25, 0.8, 0.15)); }
      legs.push(tail);
      out.flying = true;
      h = 1.5; break;
    }
    case "tree": {
      const bark = M("#5a4330"), leaf = M(/blight|shambling/i.test(t.name) ? "#4d5a2c" : "#3f7a35");
      const g = new THREE.Group(); g.scale.setScalar(Math.max(1, size * 0.8)); group.add(g);
      add(C(0.28, 1.6, 7, 0.2), bark, 0, 0.8, 0, g);
      add(S(0.75, 1), leaf, 0, 2.0, 0, g).scale.set(1, 0.85, 1);
      add(S(0.45, 1), leaf, 0.4, 1.7, 0.2, g);
      for (const sd of [-1, 1]) { add(S(0.06), eye, sd * 0.1, 1.25, 0.24, g); const arm = add(C(0.08, 0.9, 5, 0.05), bark, sd * 0.45, 1.2, 0, g); arm.rotation.z = sd * 0.9; legs.push(arm); }
      h = 2.8 * Math.max(1, size * 0.8); break;
    }
    case "elemental": {
      const n = String(t.name || "").toLowerCase();
      const col = /fire|magma|efreeti|salamander|azer/.test(n) ? "#ff7a1a" : /water|steam|ice/.test(n) ? "#3aa0ff" : /air|dust|djinni|stalker/.test(n) ? "#cfe6f2" : /earth|mud/.test(n) ? "#8a6a46" : "#9a7bff";
      const glow = M(col, { emissive: col, emissiveIntensity: /earth|mud/.test(n) ? 0.1 : 0.7, transparent: true, opacity: 0.85 });
      const g = new THREE.Group(); g.scale.setScalar(Math.max(1, size * 0.75)); group.add(g);
      const bits = [];
      for (let i = 0; i < 7; i++) bits.push(add(S(0.42 - i * 0.04, 0), glow, 0, 0.35 + i * 0.3, 0, g));
      for (const sd of [-1, 1]) add(S(0.06), M("#fff", { emissive: "#fff", emissiveIntensity: 1 }), sd * 0.12, 1.95, 0.24, g);
      out.swirl = bits;
      h = 2.4 * Math.max(1, size * 0.75); break;
    }
    case "aberration": {
      const skin = M(tint !== "#e5484d" ? tint : "#6d4a8a", { roughness: 0.4 });
      const g = new THREE.Group(); g.scale.setScalar(Math.max(1, size * 0.75)); group.add(g);
      add(S(0.6, 1), skin, 0, 1.1, 0, g).scale.set(1, 0.85, 1.1);
      for (let i = 0; i < 5; i++) add(S(0.06 + (i % 2) * 0.03), eye, Math.sin(i * 1.3) * 0.35, 1.2 + Math.cos(i * 2.1) * 0.25, 0.52, g);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, tn = add(C(0.08, 1.0, 5, 0.03), skin, Math.cos(a) * 0.4, 0.45, Math.sin(a) * 0.4, g);
        tn.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); legs.push(tn);
      }
      h = 1.9 * Math.max(1, size * 0.75); break;
    }
    default: {                                    // a DM marker: a glowing pin only the DM is likely to see
      add(new THREE.ConeGeometry(0.25, 0.7, 4), M("#b197fc", { emissive: "#845ef7", emissiveIntensity: 0.8 }), 0, 1.2, 0).rotation.x = Math.PI;
      add(S(0.22, 1), M("#b197fc", { emissive: "#845ef7", emissiveIntensity: 0.8 }), 0, 1.6, 0);
      h = 1.9;
    }
  }
  if (size > 1 && ["rat", "wolf", "cat", "boar", "bear", "horse", "bat", "bird", "snake", "beetle", "ghost", "mimic", "shroom", "fish"].includes(kind)) {
    const k = Math.min(3, 0.55 + size * 0.5);     // big beasts (a giant boar, a roc, a purple worm) come out bigger
    for (const c of group.children) { c.position.multiplyScalar(k); c.scale.multiplyScalar(k); }
    h *= k;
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
    if (out.swirl) out.swirl.forEach((b, i) => { b.position.x = Math.sin(ph * 0.8 + i) * 0.12; b.position.z = Math.cos(ph * 0.8 + i) * 0.12; b.rotation.y += dt * (1 + i * 0.3); });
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
