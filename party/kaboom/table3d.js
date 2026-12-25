// ACE Kaboom in 3D (optional; the 2D table in kaboom.js stays the default and the fallback). Everyone sits round a
// round wooden table under one hanging lamp as the ACE block characters (party/court/people.js, which dresses the
// Senseless characters). The bomb is a real object: it sits in the holder's hands, flies hand to hand in an arc when a
// word is played, its fuse burns down (never showing when it will go, same curve as the 2D one), and when it blows
// there's a flash, a fireball, smoke, bits of casing, a scorch mark on the table and a slumped, sooty victim.
//
// The page keeps doing the words: kaboom.js still draws the seat labels (name, hearts, alphabet meter, what the holder
// is typing), the entry line, the keyboard and the results; this file only moves the labels over the characters' heads.
// Lighting is baked into the room's vertices (court/bake.js) with three live lights (sky, key, the fuse's spark).
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { propKit } from "../senseless/propkit.js?v=20261224p";
import { makeBaker, withBake, fixNormals, guardMaterials } from "../court/bake.js?v=20261223b";
import { CourtPerson, SEAT_COLOURS, SKINS, PANTS } from "../court/people.js?v=20261223a";
import * as TX from "../court/textures.js?v=20261223a";

const K = propKit(THREE);
const MOBILE = matchMedia("(pointer: coarse)").matches;
const TABLE_H = 0.74;
const HATS = ["none", "cap", "beanie", "none", "bucket", "none", "cowboy", "none", "chef", "hardhat"];
const hashOf = s => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);

export function webglOK() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

// ---- a seated player who can hold a bomb out in front of them ------------------------------------------------------------
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const turn = (bone, x, y, z) => { if (!bone) return; _q.setFromEuler(_e.set(x, y, z)); bone.quaternion.premultiply(_q); };
class Player extends CourtPerson {
  constructor(look, name) { super(look, name); this.holdK = 0; this.holding = false; this.sweat = 0; }
  animateBlocks(dt, m) {
    super.animateBlocks(dt, m);
    const B = this.bones;
    if (!B) return;
    this.holdK += ((this.holding ? 1 : 0) - this.holdK) * Math.min(1, dt * 9);
    const k = this.holdK;
    if (k > 0.01) {
      // both arms out over the table, hands together round the bomb; a nervous jiggle that grows with the heat
      const j = Math.sin(performance.now() / 55) * 0.05 * this.sweat;
      turn(B["arm-right"], -1.12 * k + j, 0, 0.32 * k);
      turn(B["arm-left"], -1.12 * k - j, 0, -0.32 * k);
      turn(B.head, 0.22 * k, 0, 0);
      turn(B.torso, 0.08 * k, 0, 0);
    }
  }
}

// ---- small textures drawn in code ------------------------------------------------------------------------------------------
function radial(stops, size = 128) {
  return K.canvasTex(size, size, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    stops.forEach(([at, c]) => gr.addColorStop(at, c));
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  });
}
function smokeTex() {
  return K.canvasTex(128, 128, (g, w) => {
    for (let i = 0; i < 9; i++) {
      const x = w / 2 + Math.cos(i * 2.1) * w * 0.16, y = w / 2 + Math.sin(i * 1.7) * w * 0.14, r = w * (0.22 + (i % 3) * 0.05);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,0.5)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }
  });
}
function letterTex() {
  return K.canvasTex(256, 128, () => {});
}

export function mount({ root, seatEl, burn: burnOf }) {
  const wrap = document.createElement("div");
  wrap.className = "k3-view";
  wrap.innerHTML = `<canvas class="k3-canvas"></canvas><div class="k3-prompt" aria-hidden="true"></div>`;
  root.appendChild(wrap);
  const canvas = wrap.querySelector("canvas"), promptEl = wrap.querySelector(".k3-prompt");
  let alive = true;

  // ---- renderer: capped at 60 fps, resolution drops on its own when frames run slow -----------------------------------
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: "high-performance" });
  } catch (e) {
    wrap.remove();
    return null;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const dprMax = () => Math.min(MOBILE ? 1.5 : 1.25, devicePixelRatio || 1);
  const gfx = { scale: 1, slow: 0, fast: 0 };
  renderer.setPixelRatio(dprMax());
  let glLost = false;
  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault(); glLost = true;
    const m = document.createElement("div");
    m.className = "k3-lost";
    m.innerHTML = "<b>The 3D table stopped</b><span>Your browser reset its graphics. Switch back to 2D, or reload: your seat is kept.</span>";
    wrap.appendChild(m);
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#120c08");
  scene.fog = new THREE.Fog("#120c08", 7, 15);
  const camera = new THREE.PerspectiveCamera(40, 1.6, 0.05, 40);
  scene.add(new THREE.HemisphereLight("#ffe2c0", "#2a1a10", 0.9));
  const key = new THREE.DirectionalLight("#ffe4c2", 1.25); key.position.set(0.5, 6, 2.5); scene.add(key);
  const sparkLight = new THREE.PointLight("#ff9a40", 0, 2.2, 2); scene.add(sparkLight);
  function resize() {
    const w = root.clientWidth || 640, h = root.clientHeight || 400;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    placeCamera(true);
  }

  // ---- the room (built once, baked) -----------------------------------------------------------------------------------
  const room = new THREE.Group();
  scene.add(room);
  const std = o => withBake(new THREE.MeshStandardMaterial(o));
  const tex = (t, rx = 1, ry = rx) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
  const pq = TX.parquet(), oakM = TX.oak("mid"), oakD = TX.oak("dark"), pl = TX.plaster();
  const MATS = {
    floor: std({ map: tex(pq.map, 9, 9), bumpMap: tex(pq.bump, 9, 9), bumpScale: 0.5, roughness: 0.7, color: "#9a928a" }),
    plaster: std({ map: tex(pl.map, 3, 1.5), roughness: 0.95 }),
    oak: std({ map: oakM.map, bumpMap: oakM.bump, bumpScale: 0.4, roughness: 0.55 }),
    oakDark: std({ map: oakD.map, bumpMap: oakD.bump, bumpScale: 0.4, roughness: 0.55 }),
    felt: std({ color: "#5a3a26", roughness: 0.95 }),
    rug: std({ map: tex(TX.carpet("#5f8a6c").map, 6, 6), roughness: 0.95 }),
    rugEdge: std({ color: "#b48a3c", roughness: 0.9 }),
    iron: std({ color: "#2b2622", roughness: 0.55, metalness: 0.5 }),
    shade: std({ color: "#3d5a44", roughness: 0.6, side: THREE.DoubleSide }),
    cushion: std({ color: "#7a2f2a", roughness: 0.9 }),
  };
  const LAMP = [0, 3.0, 0];
  const RW = 6.5;                         // the room runs -RW..RW both ways
  const lights = [
    { p: [LAMP[0], LAMP[1] - 0.12, LAMP[2]], color: "#ffdcb0", k: 3.6, range: 9, r0: 2.2, down: 0.7 },
    { p: [-RW + 0.4, 1.9, -2.5], color: "#ffc98a", k: 0.9, range: 5, r0: 1.2, down: 0.2 },
    { p: [RW - 0.4, 1.9, -2.5], color: "#ffc98a", k: 0.9, range: 5, r0: 1.2, down: 0.2 },
    { p: [0, 1.9, -RW + 0.4], color: "#ffc98a", k: 0.9, range: 5, r0: 1.2, down: 0.2 },
  ];
  function buildRoom() {
    const B = K.builder();
    const T = K.T;
    B.add("floor", new THREE.PlaneGeometry(RW * 2, RW * 2, 26, 26).rotateX(-Math.PI / 2));
    for (const [x, z, ry] of [[0, -RW, 0], [-RW, 0, Math.PI / 2], [RW, 0, -Math.PI / 2], [0, RW, Math.PI]]) {
      B.add("plaster", new THREE.PlaneGeometry(RW * 2, 3.4, 18, 6).translate(0, 1.7, 0), T(x, 0, z, 0, ry, 0));
      B.add("oakDark", K.rbox(RW * 2, 1.0, 0.06, 0.01, 1, 0.6).translate(0, 0.5, 0.03), T(x, 0, z, 0, ry, 0));
      B.add("oak", K.rbox(RW * 2, 0.08, 0.1, 0.02, 1, 0.6).translate(0, 1.02, 0.05), T(x, 0, z, 0, ry, 0));
    }
    // a low sideboard and a bookcase so the walls aren't bare when the camera swings
    B.add("oakDark", K.rbox(2.6, 0.85, 0.5, 0.03, 2, 0.4), T(-2.2, 0.425, -RW + 0.3));
    B.add("oak", K.rbox(2.7, 0.06, 0.56, 0.02, 2, 0.4), T(-2.2, 0.88, -RW + 0.3));
    B.add("oakDark", K.rbox(1.6, 2.2, 0.4, 0.03, 2, 0.4), T(2.6, 1.1, -RW + 0.22));
    for (let r = 0; r < 4; r++) B.add("oak", K.rbox(1.5, 0.04, 0.36, 0.01, 1, 0.4), T(2.6, 0.35 + r * 0.5, -RW + 0.25));
    const books = ["#7a2f2a", "#2f4a6a", "#5a6a2f", "#8a6a2a", "#4a2f5a"];
    for (let r = 0; r < 4; r++) for (let i = 0; i < 9; i++) {
      const h = 0.28 + ((i * 7 + r * 3) % 5) * 0.03;
      B.add("book" + ((i + r) % books.length), K.rbox(0.13, h, 0.26, 0.01, 1, 0.4), T(2.0 + i * 0.15, 0.37 + r * 0.5 + h / 2, -RW + 0.27));
    }
    books.forEach((c, i) => { MATS["book" + i] = std({ color: c, roughness: 0.85 }); });
    // the rug and the lamp (rod, shade)
    B.add("rug", new THREE.CircleGeometry(2.9, 48).rotateX(-Math.PI / 2).translate(0, 0.006, 0));
    B.add("rugEdge", new THREE.RingGeometry(2.9, 3.05, 48).rotateX(-Math.PI / 2).translate(0, 0.007, 0));
    B.add("iron", new THREE.CylinderGeometry(0.012, 0.012, 3.4 - LAMP[1], 6), T(LAMP[0], (3.4 + LAMP[1]) / 2, LAMP[2]));
    B.add("shade", K.lathe([[0.05, 0.14], [0.08, 0.12], [0.28, -0.02], [0.3, -0.04]], 32), T(LAMP[0], LAMP[1], LAMP[2]));
    const meshes = B.meshes(MATS, { oak: 1.2, oakDark: 1.2, plaster: 0 });
    const baker = makeBaker({ lights, boxes: [], room: { min: [-RW, 0, -RW], max: [RW, 3.4, RW] }, sky: "#ffe2c0", ground: "#3a2616", skyK: 0.1, groundK: 0.05 });
    for (const mesh of Object.values(meshes)) {
      fixNormals(mesh); baker.bakeMesh(mesh, { aoK: 0.8 });
      mesh.castShadow = mesh.receiveShadow = false;
      room.add(mesh);
    }
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe6b8").multiplyScalar(1.4) }));
    bulb.position.set(LAMP[0], LAMP[1] - 0.06, LAMP[2]);
    room.add(bulb);
    return baker;
  }
  const baker = buildRoom();

  // ---- the table and chairs (rebuilt when the number of seats changes) --------------------------------------------------
  let furniture = null, tableR = 1.2, chairR = 1.6, nSeats = 0;
  function buildTable(n) {
    if (furniture) { room.remove(furniture); furniture.traverse(o => o.geometry && o.geometry.dispose()); }
    furniture = new THREE.Group();
    nSeats = n;
    tableR = Math.max(1.05, Math.min(1.75, 0.8 + n * 0.1));
    chairR = tableR + 0.5;
    const B = K.builder(), T = K.T;
    B.add("oak", K.cyl(tableR, 0.07, 64, 0.02), T(0, TABLE_H - 0.035, 0));
    B.add("felt", new THREE.CircleGeometry(tableR - 0.14, 64).rotateX(-Math.PI / 2), T(0, TABLE_H + 0.002, 0));
    B.add("oakDark", K.cyl(tableR - 0.06, 0.09, 64, 0.01), T(0, TABLE_H - 0.11, 0));
    B.add("oakDark", K.lathe([[0.42, 0], [0.38, 0.05], [0.12, 0.14], [0.09, 0.5], [0.14, 0.6], [0.2, TABLE_H - 0.15], [0, TABLE_H - 0.15]], 28));
    for (let i = 0; i < n; i++) {
      const p = seatPos(i, n, chairR + 0.05), ry = Math.atan2(-p.x, -p.z);
      const M = (x, y, z) => T(p.x + Math.sin(ry) * z + Math.cos(ry) * x, y, p.z + Math.cos(ry) * z - Math.sin(ry) * x, 0, ry, 0);
      B.add("oak", K.rbox(0.5, 0.05, 0.48, 0.02, 2, 0.3), M(0, 0.43, 0));
      B.add("cushion", K.rbox(0.44, 0.04, 0.42, 0.018, 2, 0.3), M(0, 0.47, 0));
      for (const [lx, lz] of [[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]]) B.add("oakDark", K.rbox(0.045, 0.42, 0.045, 0.01, 1, 0.3), M(lx, 0.21, lz));
      B.add("oakDark", K.rbox(0.48, 0.5, 0.05, 0.02, 2, 0.3), M(0, 0.73, -0.23));
    }
    const meshes = B.meshes(MATS, { oak: 1.5, oakDark: 1.5, felt: 0 });
    for (const mesh of Object.values(meshes)) { fixNormals(mesh); baker.bakeMesh(mesh, { aoK: 0.9 }); furniture.add(mesh); }
    room.add(furniture);
    scorches.forEach(sc => { sc.position.y = TABLE_H + 0.004; });
  }
  // seat i of n, with my seat nearest the camera and the rest going round clockwise (as in the 2D table)
  let mySeat = 0;
  function seatPos(i, n, r) {
    const k = ((i - mySeat) % n + n) % n;
    const a = (k / n) * Math.PI * 2;
    return new THREE.Vector3(-Math.sin(a) * r, 0, Math.cos(a) * r);
  }

  // ---- people ---------------------------------------------------------------------------------------------------------
  const people = [];          // per seat: { av, id, name, pos, rot, label }
  function lookFor(i, id) {
    const h = hashOf(id || "seat" + i);
    return { body: SEAT_COLOURS[i % SEAT_COLOURS.length], skin: SKINS[h % SKINS.length], pants: PANTS[(h >> 3) % PANTS.length],
      hat: HATS[(h >> 5) % HATS.length] };
  }
  function cast(s) {
    const n = s.seats.length;
    if (n !== nSeats || mySeat !== (s.mySeat ?? 0)) { mySeat = s.mySeat ?? 0; buildTable(n); people.forEach(p => p && (p.placed = false)); }
    for (let i = 0; i < n; i++) {
      const seat = s.seats[i];
      let o = people[i];
      if (o && o.id !== seat.id) { scene.remove(o.av.group); o.av.dispose && o.av.dispose(); o = null; }
      if (!o) {
        const av = new Player(lookFor(i, seat.id), "");
        av.tag.visible = false;
        av.ring.visible = false;
        av.seated = true; av.seatH = 0.47;
        guardMaterials(av.group);
        scene.add(av.group);
        o = people[i] = { av, id: seat.id, placed: false, out: false, won: false };
      }
      if (!o.placed) {
        o.pos = seatPos(i, n, chairR);
        o.rot = Math.atan2(-o.pos.x, -o.pos.z);
        o.av.group.position.copy(o.pos);
        o.av.group.rotation.y = o.rot;
        o.placed = true;
      }
      const out = s.lives[i] <= 0;
      if (out !== o.out) {
        o.out = out;
        if (out) { o.av.do("slump", 1e9); o.av.baseFace = "sleepy"; o.av.setFace("sleepy"); }
        else { o.av.act = null; o.av.baseFace = "smile"; o.av.setFace("smile"); }
      }
      const won = !!(s.over && s.winner === i);
      if (won && !o.won) { o.av.do("cheer", 4); o.av.setFace("grin", 6); }
      o.won = won;
    }
    for (let i = n; i < people.length; i++) if (people[i]) { scene.remove(people[i].av.group); people[i] = null; }
    people.length = n;
  }
  function handsOf(i) {
    const o = people[i];
    if (!o || !o.pos) return new THREE.Vector3(0, TABLE_H + 0.25, 0);
    const d = o.pos.clone().setY(0).normalize();
    return o.pos.clone().addScaledVector(d, -0.62).setY(0.98);
  }

  // ---- the bomb -------------------------------------------------------------------------------------------------------
  const bomb = new THREE.Group();
  scene.add(bomb);
  const BR = 0.2;
  const ironM = new THREE.MeshStandardMaterial({ color: "#26272c", roughness: 0.62, metalness: 0.35, emissive: "#ff3a12", emissiveIntensity: 0 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(BR, 36, 24), ironM);
  bomb.add(body);
  // a band and a few rivets so it reads as cast iron, the cap the fuse comes out of
  const band = new THREE.Mesh(new THREE.TorusGeometry(BR * 1.0, 0.012, 8, 48), new THREE.MeshStandardMaterial({ color: "#3a3832", roughness: 0.5, metalness: 0.5 }));
  band.rotation.x = Math.PI / 2; bomb.add(band);
  const capM = new THREE.MeshStandardMaterial({ color: "#6d6250", roughness: 0.45, metalness: 0.6 });
  const cap = new THREE.Mesh(K.cyl(0.065, 0.07, 18, 0.01), capM);
  cap.position.set(0.07, BR * 0.92, 0); cap.rotation.z = -0.35; bomb.add(cap);
  const fusePath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.09, BR + 0.03, 0), new THREE.Vector3(0.14, BR + 0.12, 0.01), new THREE.Vector3(0.12, BR + 0.21, -0.02),
    new THREE.Vector3(0.18, BR + 0.27, -0.03), new THREE.Vector3(0.25, BR + 0.28, 0.0),
  ]);
  // the fuse is drawn from the cap out to the tip; it burns from the tip back, so we shorten the draw range
  const FUSE_SEG = 48, FUSE_RAD = 8;
  const fuseGeo = new THREE.TubeGeometry(fusePath, FUSE_SEG, 0.011, FUSE_RAD, false);
  const fuseM = new THREE.MeshStandardMaterial({ color: "#c8b48a", roughness: 0.95 });
  const fuse = new THREE.Mesh(fuseGeo, fuseM);
  bomb.add(fuse);
  const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: radial([[0, "rgba(255,245,210,1)"], [0.25, "rgba(255,190,90,0.9)"], [0.6, "rgba(255,110,30,0.35)"], [1, "rgba(255,80,20,0)"]]),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  spark.scale.setScalar(0.12);
  bomb.add(spark);
  // the letters, printed on the side of the bomb facing the camera (a sprite, so it always reads)
  const ltex = letterTex();
  const letters = new THREE.Sprite(new THREE.SpriteMaterial({ map: ltex, transparent: true, depthWrite: false }));
  letters.scale.set(0.34, 0.17, 1);
  letters.renderOrder = 5;
  bomb.add(letters);
  let lettersText = null;
  function drawLetters(t) {
    if (t === lettersText) return;
    lettersText = t;
    ltex.redraw((g, w, h) => {
      g.clearRect(0, 0, w, h);
      if (!t) return;
      const size = t.length > 2 ? 78 : 92;
      g.font = `${size}px Bangers, Rajdhani, Impact, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.lineJoin = "round"; g.lineWidth = 12; g.strokeStyle = "#140c08";
      g.save(); g.translate(w / 2, h / 2 + 4); g.rotate(-0.12);
      g.strokeText(t, 0, 0); g.fillStyle = "#f6efe2"; g.fillText(t, 0, 0);
      g.restore();
    });
  }
  bomb.position.set(0, TABLE_H + BR, 0);

  // where the bomb is going: { from, to, t0, dur, arc } or resting at a target
  let fly = null, bombAt = new THREE.Vector3(0, TABLE_H + BR, 0), bombShown = true, spin = 0;
  function sendBomb(to, dur = 0.5, arc = 0.75) {
    fly = { from: bomb.position.clone(), to: to.clone(), t0: performance.now(), dur: dur * 1000, arc };
    bombAt.copy(to);
  }

  // ---- the blast -------------------------------------------------------------------------------------------------------
  const fxGroup = new THREE.Group();
  scene.add(fxGroup);
  const flashTex = radial([[0, "rgba(255,248,225,1)"], [0.3, "rgba(255,200,120,0.85)"], [0.7, "rgba(255,120,40,0.25)"], [1, "rgba(255,90,20,0)"]]);
  const fireTex = radial([[0, "rgba(255,220,150,1)"], [0.4, "rgba(255,130,40,0.8)"], [1, "rgba(120,30,10,0)"]], 64);
  const puffTex = smokeTex();
  const scorchTex = radial([[0, "rgba(10,6,4,0.85)"], [0.5, "rgba(20,12,8,0.55)"], [1, "rgba(20,12,8,0)"]]);
  const parts = [];
  const scorches = [];
  const debrisGeo = K.rbox(0.05, 0.035, 0.04, 0.008, 1, 1);
  const debrisM = new THREE.MeshStandardMaterial({ color: "#2a2724", roughness: 0.7, metalness: 0.3 });
  let shake = 0;
  function blast(at, seat) {
    shake = 1;
    const add = (o, life, step) => { fxGroup.add(o); parts.push({ o, t: 0, life, step }); };
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flash.position.copy(at);
    add(flash, 0.35, (p, k) => { p.o.scale.setScalar(0.6 + k * 3.4); p.o.material.opacity = 1 - k; });
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: fireTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.7, Math.random() - 0.5).normalize();
      f.position.copy(at);
      const life = 0.45 + Math.random() * 0.35, sp = 0.8 + Math.random() * 1.2;
      add(f, life, (p, k, dt) => { p.o.position.addScaledVector(dir, sp * dt * (1 - k)); p.o.scale.setScalar(0.18 + k * 0.7); p.o.material.opacity = (1 - k) * 0.9; });
    }
    for (let i = 0; i < 16; i++) {
      const m = new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, color: new THREE.Color().setHSL(0.07, 0.08, 0.16 + Math.random() * 0.12), opacity: 0 });
      const s = new THREE.Sprite(m);
      const dir = new THREE.Vector3(Math.random() - 0.5, 0.25 + Math.random() * 0.8, Math.random() - 0.5);
      s.position.copy(at);
      const delay = Math.random() * 0.15, life = 2.2 + Math.random() * 1.4, rot = (Math.random() - 0.5) * 1.5;
      add(s, life, (p, k, dt) => {
        const kk = Math.max(0, k - delay / life);
        p.o.position.addScaledVector(dir, dt * 0.9 * (1 - kk) + 0.0);
        p.o.position.y += dt * 0.25;
        p.o.scale.setScalar(0.25 + kk * 1.3);
        p.o.material.rotation += rot * dt;
        p.o.material.opacity = kk <= 0 ? 0 : Math.min(1, kk * 8) * (1 - kk) * 0.85;
      });
    }
    for (let i = 0; i < 22; i++) {
      const d = new THREE.Mesh(debrisGeo, debrisM);
      d.position.copy(at);
      const v = new THREE.Vector3((Math.random() - 0.5) * 4, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 4);
      const w = new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12);
      add(d, 2.6, (p, k, dt) => {
        v.y -= 9.8 * dt;
        p.o.position.addScaledVector(v, dt);
        const floorY = Math.hypot(p.o.position.x, p.o.position.z) < tableR ? TABLE_H + 0.02 : 0.02;
        if (p.o.position.y < floorY) { p.o.position.y = floorY; v.y = Math.abs(v.y) * 0.3; v.x *= 0.6; v.z *= 0.6; w.multiplyScalar(0.5); }
        p.o.rotation.x += w.x * dt; p.o.rotation.y += w.y * dt; p.o.rotation.z += w.z * dt;
        if (k > 0.85) p.o.scale.setScalar((1 - k) / 0.15);
      });
    }
    // a scorch mark that stays on the table (the last eight)
    const sc = new THREE.Mesh(new THREE.CircleGeometry(0.34 + Math.random() * 0.12, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, depthWrite: false }));
    const flat = at.clone(); flat.y = 0;
    if (flat.length() > tableR - 0.25) flat.setLength(tableR - 0.25);
    sc.position.set(flat.x, TABLE_H + 0.004, flat.z);
    sc.rotation.y = Math.random() * 6;
    scene.add(sc); scorches.push(sc);
    if (scorches.length > 8) { const old = scorches.shift(); scene.remove(old); old.geometry.dispose(); old.material.dispose(); }
    // the victim slumps with a sooty face; everyone else jumps
    people.forEach((o, i) => {
      if (!o) return;
      if (o.out && i !== seat) return;
      if (i === seat) { if (o.out) return; o.av.do("slump", 2.6); o.av.setFace("worried", 3.2); }
      else if (!o.out) { o.av.do("shrug", 1.1); o.av.setFace("o", 1.6); }
    });
  }
  function stepFx(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt;
      const k = Math.min(1, p.t / p.life);
      p.step(p, k, dt);
      if (k >= 1) {
        fxGroup.remove(p.o);
        if (p.o.material && p.o.material !== debrisM) p.o.material.dispose();
        parts.splice(i, 1);
      }
    }
  }

  // ---- camera: behind my seat, looking across the table, leaning a little toward the bomb -------------------------------
  const look = new THREE.Vector3(0, TABLE_H, 0), lookWant = new THREE.Vector3();
  function placeCamera(snap) {
    const portrait = camera.aspect < 1.2;
    const dist = (chairR + 2.5) * (portrait ? 1.25 : 1);
    const want = new THREE.Vector3(0, 3.3 + chairR * 1.0 + (portrait ? 1.2 : 0), dist);
    if (snap) camera.position.copy(want);
    else camera.position.lerp(want, 0.05);
  }

  // ---- state from the page ----------------------------------------------------------------------------------------------
  let st = null, burn = { f: 0, heat: 0, lit: false };
  function update(s) {
    st = s;
    burn = burnOf();
    cast(s);
    const holder = s.phase === "lit" ? s.turn : null;
    people.forEach((o, i) => { if (o) { o.av.holding = holder === i; o.av.sweat = holder === i ? burn.heat : 0; } });
    const show = s.phase === "lit" || s.phase === "ready";
    if (show && !bombShown && !fly) { bomb.position.set(0, TABLE_H + BR, 0); bombAt.set(0, TABLE_H + BR, 0); }
    bombShown = show;
    if (holder != null && !fly) {
      const want = handsOf(holder);
      if (want.distanceTo(bombAt) > 0.05) sendBomb(want, 0.45, 0.4);
    }
    if (s.phase === "ready") { bombAt.set(0, TABLE_H + BR, 0); if (!fly) bomb.position.copy(bombAt); }
    drawLetters(s.phase === "lit" ? String(s.prompt || "").toUpperCase() : "");
    promptEl.textContent = s.phase === "lit" ? String(s.prompt || "").toUpperCase() : "";
    promptEl.hidden = s.phase !== "lit";
    wrap.classList.toggle("lv-hot", (s.promptLevel || 0) >= 3);
  }
  function event(ev, s) {
    if (!ev) return;
    if (ev.kind === "lit") {
      bomb.position.set(0, TABLE_H + BR, 0);
      sendBomb(handsOf(ev.seat), 0.55, 0.5);
    } else if (ev.kind === "pass" || ev.kind === "skip") {
      sendBomb(handsOf(ev.to), 0.5, 0.75);
      const o = people[ev.seat];
      if (o && ev.kind === "pass") { o.av.setFace(ev.heal ? "grin" : "smug", 1.4); }
      const t = people[ev.to];
      if (t) t.av.setFace("worried", 1.2);
    } else if (ev.kind === "boom") {
      const at = bombShownPos();
      fly = null;
      bombShown = false;
      blast(at, ev.seat);
    }
  }
  function bombShownPos() { return bomb.position.clone(); }

  // ---- labels over heads: the page's own seat elements -------------------------------------------------------------------
  const v3 = new THREE.Vector3();
  function placeLabels() {
    const w = root.clientWidth, h = root.clientHeight;
    people.forEach((o, i) => {
      const el = seatEl(i);
      if (!o || !el) return;
      v3.copy(o.pos).setY(o.out ? 1.45 : 1.72).project(camera);
      // kept inside the table: a label projected far off (first frames, a camera move) would stretch the page,
      // and the stage's fit-to-screen would then shrink the whole game for a moment
      const cl = (n, hi) => Math.max(0, Math.min(hi, n));
      el.style.left = cl((v3.x + 1) / 2 * w, w).toFixed(1) + "px";
      el.style.top = cl((1 - v3.y) / 2 * h, h).toFixed(1) + "px";
      el.style.zIndex = String(100 - Math.round(v3.z * 50));
    });
  }
  function screenOf(p) { v3.copy(p).project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (v3.x + 1) / 2 * r.width, y: r.top + (1 - v3.y) / 2 * r.height }; }

  // ---- frame loop ----------------------------------------------------------------------------------------------------------
  let lastT = performance.now(), lastDraw = 0, paused = false;
  function frame() {
    if (!alive) return;
    requestAnimationFrame(frame);
    if (paused) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    step(dt, now);
    if (glLost) return;
    const cap = document.hidden ? 10 : 60;
    if (now - lastDraw < 1000 / cap - 1) return;
    adapt(now - lastDraw);
    lastDraw = now;
    draw();
  }
  function step(dt, now) {
    burn = burnOf();
    for (const o of people) if (o) o.av.update(dt, 0);
    // the bomb: flying, or held (bobbing in nervous hands)
    if (fly) {
      const k = Math.min(1, (now - fly.t0) / fly.dur), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      bomb.position.lerpVectors(fly.from, fly.to, e);
      bomb.position.y += Math.sin(Math.PI * k) * fly.arc;
      spin += dt * 14;
      if (k >= 1) fly = null;
    } else if (bombShown) {
      bomb.position.lerp(bombAt, Math.min(1, dt * 8));
      spin *= 0.9;
    }
    bomb.visible = bombShown;
    bomb.rotation.set(Math.sin(spin) * 0.5, spin * 0.6, 0);
    const lit = bombShown && burn.lit;
    // fuse: shorten from the tip; the spark sits on the burning end
    const left = lit ? 1 - burn.f : 1;
    const segs = Math.max(1, Math.round(FUSE_SEG * left));
    fuseGeo.setDrawRange(0, segs * FUSE_RAD * 6);
    const tip = fusePath.getPointAt(Math.min(1, segs / FUSE_SEG));
    spark.position.copy(tip);
    spark.visible = lit;
    const jig = 0.8 + Math.random() * 0.45;
    spark.scale.setScalar(0.1 * jig + burn.heat * 0.04);
    spark.material.rotation = now / 90;
    bomb.updateMatrixWorld();
    sparkLight.position.copy(tip).applyMatrix4(bomb.matrixWorld);
    sparkLight.intensity = lit ? (0.7 + Math.random() * 0.5) * (0.6 + burn.heat) : 0;
    // heat: the iron warms to a dull red, and a heartbeat that quickens
    ironM.emissiveIntensity = lit ? burn.heat * 0.22 : 0;
    const beat = lit ? 1 + Math.max(0, Math.sin(now / (520 - burn.heat * 330))) ** 8 * (0.03 + burn.heat * 0.07) : 1;
    body.scale.setScalar(beat);
    letters.position.copy(camera.position).sub(bomb.position).setLength(BR * 1.02);
    letters.position.applyQuaternion(bomb.quaternion.clone().invert());
    stepFx(dt);
    // camera: settle, drift toward the bomb, and shake after a blast
    placeCamera(false);
    lookWant.set(bomb.position.x * 0.3, TABLE_H + 0.1, bomb.position.z * 0.3);
    look.lerp(lookWant, Math.min(1, dt * 2.5));
    camera.lookAt(look);
    if (shake > 0) {
      shake = Math.max(0, shake - dt * 1.8);
      const a = shake * shake * 0.06;
      camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a;
      camera.rotation.z += (Math.random() - 0.5) * a * 0.6;
    }
    placeLabels();
  }
  function draw() { renderer.render(scene, camera); }
  function adapt(ms) {
    if (document.hidden) return;
    if (ms > 26) gfx.slow++; else gfx.slow = Math.max(0, gfx.slow - 0.5);
    if (ms < 17.5) gfx.fast++; else gfx.fast = 0;
    if (gfx.slow > 90 && gfx.scale > 0.55) { gfx.scale = Math.max(0.55, gfx.scale - 0.15); gfx.slow = 0; renderer.setPixelRatio(dprMax() * gfx.scale); resize(); }
    else if (gfx.fast > 600 && gfx.scale < 1) { gfx.scale = Math.min(1, gfx.scale + 0.1); gfx.fast = 0; renderer.setPixelRatio(dprMax() * gfx.scale); resize(); }
  }
  const ro = new ResizeObserver(resize); ro.observe(root); resize();
  requestAnimationFrame(frame);

  return {
    update, event,
    bombScreen: () => screenOf(bomb.position),
    // for tests: stop the loop and render single frames on demand (software GL is slow)
    debug: { pause(v) { paused = v; }, frame(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) { lastT = performance.now(); step(dt, performance.now()); } draw(); }, scene, camera, renderer },
    unmount() {
      alive = false;
      ro.disconnect();
      for (const o of people) if (o) o.av.dispose && o.av.dispose();
      renderer.dispose();
      renderer.forceContextLoss && renderer.forceContextLoss();
      wrap.remove();
    },
  };
}
