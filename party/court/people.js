// ACE Kangaroo Court people: the ACE Senseless block characters (party/senseless/character.js), dressed for court.
// Outfits per role (judge's wig and robe with a white jabot, lawyers' suits and ties, the bailiff's cap), hats for the
// defendants, our own drawn faces with expressions, and court actions on top of the Senseless animation: sitting,
// banging the gavel, pointing for an Objection!, slamming a card down, talking with the hands, typing.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { Avatar as BlockAvatar } from "../senseless/character.js?v=20261224r";
import { drawStrokes } from "./sketch.js?v=20261223e";
import { propKit } from "../senseless/propkit.js?v=20261224p";

const K = propKit(THREE);
const U = 0.142;                         // one block unit (character.js)
const SCALE = 1.72 / (5.25 * U);

const mats = new Map();
function plastic(color, k = 0.14, rough = 0.5) {
  const key = color + k + rough;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive: color, emissiveIntensity: k }));
  return mats.get(key);
}
const metal = (color) => {
  const key = "m" + color;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.8, emissive: color, emissiveIntensity: 0.06 }));
  return mats.get(key);
};

// ---- faces: eyes, brows and mouth drawn per expression ------------------------------------------------------------------
const faces = new Map();
export const FACES = ["smile", "grin", "o", "worried", "angry", "smug", "sleepy", "stern"];
function faceMat(kind) {
  if (faces.has(kind)) return faces.get(kind);
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const ink = "#1c1c24";
  g.fillStyle = ink; g.strokeStyle = ink; g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = 7;
  const eye = (x, y, sy = 11) => { g.fillStyle = ink; g.beginPath(); g.ellipse(x, y, 7, sy, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 2, y - sy * 0.35, 2.6, 0, 7); g.fill(); };
  const brow = (x0, y0, x1, y1) => { g.lineWidth = 6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  if (kind === "sleepy") { g.lineWidth = 7; g.beginPath(); g.moveTo(32, 52); g.lineTo(50, 52); g.moveTo(78, 52); g.lineTo(96, 52); g.stroke(); }
  else if (kind === "smug") { g.lineWidth = 7; g.beginPath(); g.moveTo(32, 50); g.quadraticCurveTo(41, 44, 50, 50); g.moveTo(78, 50); g.quadraticCurveTo(87, 44, 96, 50); g.stroke(); }
  else eye(41, 50, kind === "o" ? 13 : 11), eye(87, 50, kind === "o" ? 13 : 11);
  if (kind === "angry" || kind === "stern") { brow(28, 30, 52, kind === "angry" ? 40 : 35); brow(100, 30, 76, kind === "angry" ? 40 : 35); }
  if (kind === "worried") { brow(30, 36, 50, 28); brow(98, 36, 78, 28); }
  if (kind === "o") { brow(30, 26, 50, 24); brow(98, 26, 78, 24); }
  g.lineWidth = 7; g.fillStyle = ink;
  g.beginPath();
  if (kind === "grin") { g.moveTo(36, 76); g.quadraticCurveTo(64, 110, 92, 76); g.closePath(); g.fill(); g.fillStyle = "#fff"; g.fillRect(44, 77, 40, 7); }
  else if (kind === "o") { g.ellipse(64, 88, 9, 12, 0, 0, Math.PI * 2); g.fill(); }
  else if (kind === "worried") { g.moveTo(44, 90); g.quadraticCurveTo(64, 78, 84, 90); g.stroke(); }
  else if (kind === "angry") { g.moveTo(42, 90); g.lineTo(86, 86); g.stroke(); }
  else if (kind === "stern") { g.moveTo(46, 86); g.lineTo(82, 86); g.stroke(); }
  else if (kind === "smug") { g.moveTo(48, 84); g.quadraticCurveTo(70, 94, 88, 78); g.stroke(); }
  else { g.moveTo(42, 78); g.quadraticCurveTo(64, 98, 86, 78); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  faces.set(kind, m);
  return m;
}

// ---- outfit parts (in the head's or torso's block units) ------------------------------------------------------------------
let G = null;
function geos() {
  if (G) return G;
  const blk = (w, h, d, r = 0.12) => K.rbox(w * U, h * U, d * U, r * U, 2, 10);
  const cyl = (rt, rb, h, seg = 20) => new THREE.CylinderGeometry(rt * U, rb * U, h * U, seg);
  G = {
    // judge's wig: a white block cap with rows of curls down the sides and back
    wig: K.merge([
      [blk(1.38, 0.5, 1.34, 0.2), K.T(0, 1.28 * U, -0.02 * U)],
      ...[-1, 1].flatMap(s => [0, 1, 2].map(i => [cyl(0.2, 0.2, 1.3, 12).rotateX(Math.PI / 2), K.T(s * 0.72 * U, (1.0 - i * 0.34) * U, -0.05 * U)])),
      ...[0, 1, 2].map(i => [cyl(0.2, 0.2, 1.36, 12).rotateZ(Math.PI / 2), K.T(0, (1.0 - i * 0.34) * U, -0.66 * U)]),
    ]),
    jabot: K.merge([
      [blk(0.34, 0.5, 0.06, 0.04), K.T(-0.19 * U, 1.66 * U, 0.53 * U, 0, 0, 0.08)],
      [blk(0.34, 0.5, 0.06, 0.04), K.T(0.19 * U, 1.66 * U, 0.53 * U, 0, 0, -0.08)],
    ]),
    robeTrim: K.merge([
      [blk(0.22, 2.02, 1.06, 0.05), K.T(0.55 * U, 1 * U, 0.01 * U)],
      [blk(0.22, 2.02, 1.06, 0.05), K.T(-0.55 * U, 1 * U, 0.01 * U)],
    ]),
    tie: K.merge([
      [blk(0.26, 0.2, 0.08, 0.04), K.T(0, 1.8 * U, 0.53 * U)],
      [blk(0.3, 1.0, 0.07, 0.05), K.T(0, 1.2 * U, 0.53 * U)],
    ]),
    shirtV: blk(0.62, 0.62, 0.05, 0.04).translate(0, 1.66 * U, 0.52 * U),
    lapels: K.merge([
      [blk(0.24, 1.0, 0.07, 0.04), K.T(-0.42 * U, 1.42 * U, 0.53 * U, 0, 0, -0.3)],
      [blk(0.24, 1.0, 0.07, 0.04), K.T(0.42 * U, 1.42 * U, 0.53 * U, 0, 0, 0.3)],
    ]),
    badge: cyl(0.16, 0.16, 0.06, 6).rotateX(Math.PI / 2).translate(0.55 * U, 1.5 * U, 0.54 * U),
    // hats (on the head joint; the head block is 1.25 x 1.2 x 1.2 with its base at 0)
    cap: K.merge([[blk(1.34, 0.42, 1.3, 0.2), K.T(0, 1.3 * U, 0)], [blk(1.1, 0.08, 0.6, 0.04), K.T(0, 1.13 * U, 0.85 * U)]]),
    beanie: K.merge([[blk(1.36, 0.56, 1.32, 0.26), K.T(0, 1.3 * U, 0)], [new THREE.SphereGeometry(0.2 * U, 10, 8), K.T(0, 1.66 * U, 0)]]),
    bucket: K.merge([[cyl(0.62, 0.72, 0.5, 24), K.T(0, 1.38 * U, 0)], [cyl(1.05, 1.05, 0.06, 28), K.T(0, 1.14 * U, 0)]]),
    top: K.merge([[cyl(0.56, 0.56, 1.1, 24), K.T(0, 1.75 * U, 0)], [cyl(0.95, 0.95, 0.07, 28), K.T(0, 1.22 * U, 0)]]),
    topBand: cyl(0.575, 0.575, 0.22, 24).translate(0, 1.38 * U, 0),
    crown: K.merge([[cyl(0.66, 0.62, 0.36, 8), K.T(0, 1.36 * U, 0)],
      ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => [new THREE.ConeGeometry(0.13 * U, 0.34 * U, 4), K.T(Math.sin(i * Math.PI / 4) * 0.62 * U, 1.7 * U, Math.cos(i * Math.PI / 4) * 0.62 * U)])]),
    hardhat: K.merge([[new THREE.SphereGeometry(0.74 * U, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1), K.T(0, 1.18 * U, 0)], [cyl(0.95, 0.95, 0.06, 24), K.T(0, 1.18 * U, 0.08 * U)]]),
    chef: K.merge([[cyl(0.64, 0.6, 0.5, 20), K.T(0, 1.38 * U, 0)], [new THREE.SphereGeometry(0.78 * U, 16, 10).scale(1, 0.62, 1), K.T(0, 1.86 * U, 0)]]),
    cowboy: K.merge([[blk(1.0, 0.62, 0.9, 0.24), K.T(0, 1.46 * U, 0)], [cyl(1.25, 1.25, 0.07, 28).scale(1, 1, 0.82), K.T(0, 1.17 * U, 0)]]),
    officer: K.merge([[cyl(0.7, 0.66, 0.3, 24), K.T(0, 1.3 * U, 0)], [cyl(0.82, 0.82, 0.16, 24), K.T(0, 1.5 * U, 0)], [blk(1.0, 0.06, 0.4, 0.03), K.T(0, 1.18 * U, 0.72 * U)]]),
    glasses: K.merge([
      [new THREE.TorusGeometry(0.2 * U, 0.04 * U, 6, 16), K.T(-0.3 * U, 0.72 * U, 0.62 * U)],
      [new THREE.TorusGeometry(0.2 * U, 0.04 * U, 6, 16), K.T(0.3 * U, 0.72 * U, 0.62 * U)],
      [blk(0.2, 0.05, 0.05, 0.02), K.T(0, 0.74 * U, 0.62 * U)],
    ]),
    // the judge's gavel, held in the right hand (arm joint space: the arm runs along -X)
    gavelHead: cyl(0.3, 0.3, 0.9, 16).rotateZ(Math.PI / 2).translate(0, 0, 0.0),
    gavelBand: cyl(0.32, 0.32, 0.12, 16).rotateZ(Math.PI / 2),
    gavelHandle: cyl(0.09, 0.11, 1.5, 10).rotateX(Math.PI / 2),
    // papers for lawyers / the stenographer's tape
    paper: blk(0.85, 0.04, 1.1, 0.02),
  };
  return G;
}

// ---- outfits ----------------------------------------------------------------------------------------------------------
let STAR = null;
function starGeo() {
  if (STAR) return STAR;
  const sh = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 0.03 : 0.07; sh[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); }
  STAR = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: false });
  return STAR;
}

/** A small blocky joey kangaroo (our own little model): body, head, ears, big feet, tail, a pouch-coloured belly. */
function makeJoey(look) {
  const fur = plastic("#b9773f", 0.12, 0.7), belly = plastic("#e6c49a", 0.1, 0.7), dark = plastic("#2a2026", 0.2, 0.4);
  const tint = plastic(look.body || "#888", 0.14, 0.6);
  const g = new THREE.Group();
  const box = (w, h, d, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(K.rbox(w, h, d, Math.min(w, h, d) * 0.3, 2, 8), mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
  box(0.26, 0.32, 0.22, fur, 0, 0.3, 0);
  box(0.18, 0.2, 0.04, belly, 0, 0.27, 0.11);
  box(0.2, 0.18, 0.2, fur, 0, 0.55, 0.03);
  box(0.09, 0.07, 0.09, belly, 0, 0.52, 0.15);
  box(0.035, 0.035, 0.02, dark, 0, 0.55, 0.2);
  for (const x of [-0.05, 0.05]) box(0.03, 0.03, 0.02, dark, x, 0.6, 0.13);
  const ears = [-0.06, 0.06].map(x => { const e = box(0.05, 0.16, 0.03, fur, x, 0.71, 0.0); return e; });
  for (const x of [-0.07, 0.07]) box(0.08, 0.06, 0.24, fur, x, 0.04, 0.06);
  box(0.06, 0.06, 0.32, fur, 0, 0.14, -0.22, 0.6);
  box(0.12, 0.05, 0.1, tint, 0, 0.44, 0.06);          // a little scarf in the person's colour, so you can tell who it is
  g.userData.ears = ears;
  g.userData.live = true;
  return g;
}

export const OUTFITS = {
  judge: { body: "#1c1c22", pants: "#1c1c22", trim: "#2c2c36", wig: true, jabot: true, face: "stern" },
  prosecution: { body: "#23324f", pants: "#1d283f", suit: true, tie: "#b3263a" },
  defence: { body: "#3b3a42", pants: "#2e2d34", suit: true, tie: "#d9a531" },
  bailiff: { body: "#7aa0c8", pants: "#2a3446", hat: "officer", badge: true, face: "stern" },
  steno: { body: "#7d5a8c", pants: "#3a3340", glasses: true },
  journalist: { body: "#b08a55", pants: "#3b3328", hat: "bucket", glasses: true, face: "smug" },
};

/** A court character. look: { body, pants, skin, hat, face, outfit (key of OUTFITS), accent } */
export class CourtPerson extends BlockAvatar {
  constructor(look, name) {
    super({}, name);
    this.act = null;                  // { kind, t, dur }
    this.seated = false;
    this.seatH = 0.46;
    this.typing = false;
    this.dress(look);
  }

  dress(look) {
    const o = OUTFITS[look.outfit] || {};
    const full = { skin: look.skin || "#f1c27d", body: o.body || look.body || "#888", pants: o.pants || look.pants || "#333a44", face: "smile" };
    const key = JSON.stringify(look);
    if (key === this.dressKey) return;
    this.dressKey = key;
    this.lookKey = null;
    this.setLook(full);
    this.lookColours = full;
    const g = geos();
    const B = this.bones;
    const add = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); m.userData.shared = true; m.castShadow = true; parent.add(m); return m; };
    const head = B.head, torso = B.torso;
    if (o.wig) add(g.wig, plastic("#eeeae0", 0.2, 0.75), head);
    if (o.jabot) add(g.jabot, plastic("#f4f2ec", 0.25), torso);
    if (o.trim) add(g.robeTrim, plastic(o.trim, 0.1), torso);
    if (o.suit) {
      add(g.shirtV, plastic("#f2f0ea", 0.25), torso);
      add(g.lapels, plastic(shade(o.body, -0.25), 0.1), torso);
      add(g.tie, plastic(o.tie, 0.2), torso);
      if (look.accent) add(g.badge, plastic(look.accent, 0.4), torso);
    }
    if (o.badge) add(g.badge, metal("#d9b45a"), torso);
    if (o.glasses || look.glasses) add(g.glasses, plastic("#26242c", 0.05), head);
    const hat = o.hat || look.hat;
    if (hat && hat !== "none" && g[hat]) {
      const hc = look.hatColor || { cap: "#c0392b", beanie: "#2e86de", bucket: "#d7c49e", top: "#1b1b1b", crown: "#e8c14a", hardhat: "#f1c40f", chef: "#f6f6f6", cowboy: "#7a5230", officer: "#1f2a3c" }[hat];
      add(g[hat], hat === "crown" ? metal(hc) : plastic(hc, 0.14, 0.6), head);
      if (hat === "top") add(g.topBand, plastic("#8e1b2b", 0.12), head);
    }
    this.faceMesh = null;
    head.traverse(m => { if (m.userData && m.userData.face) this.faceMesh = m; });
    this.baseFace = look.face || o.face || "smile";
    this.setFace(this.baseFace);
    // the gavel lives in the judge's hand
    this.gavel = null;
    if (look.outfit === "judge") {
      const grp = new THREE.Group();
      add(g.gavelHandle, plastic("#5a3720", 0.08), grp).position.set(0, 0, 0.75 * U);
      add(g.gavelHead, plastic("#6b4226", 0.1), grp).position.set(0, 0, 1.55 * U);
      add(g.gavelBand, metal("#d9b45a"), grp).position.set(0, 0, 1.55 * U);
      grp.position.set(-1.85 * U, -0.2 * U, 0);
      const arm = B["arm-right"];
      arm.add(grp);
      this.gavel = grp;
    }
  }

  setFace(kind, hold = 0) {
    if (!this.faceMesh) return;
    this.faceMesh.material = faceMat(FACES.includes(kind) ? kind : "smile");
    this.faceUntil = hold ? performance.now() + hold * 1000 : 0;
  }

  /** Start a court action: gavel, object, slam, point, nod, shake, cheer, slump, stand, think */
  do(kind, dur) {
    const D = { gavel: 0.7, object: 2.2, slam: 0.8, point: 2, nod: 1.1, shake: 1.2, cheer: 2.6, slump: 4, think: 3, shrug: 1.4, wave: 2 };
    this.act = { kind, t: 0, dur: dur || D[kind] || 1.5 };
    if (kind === "object") this.setFace("angry", 2.4);
    if (kind === "cheer") this.setFace("grin", 3);
    if (kind === "slump") this.setFace("worried", 4.5);
    if (kind === "shrug") this.setFace("o", 1.5);
  }

  /** A juror's sign: a few words in big marker on card, held up over the head on two sticks. */
  showSign(text, secs = 5, draw = null) {
    if (!this.sign) {
      const c = document.createElement("canvas"); c.width = 512; c.height = 256;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const grp = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.42, 0.02), [plastic("#e9e1cf", 0.05), plastic("#e9e1cf", 0.05), plastic("#e9e1cf", 0.05), plastic("#e9e1cf", 0.05), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }), plastic("#c9bfa8", 0.05)]);
      board.userData.live = true;
      grp.add(board);
      for (const x of [-0.26, 0.26]) {
        const stick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), plastic("#8a6a44", 0.05));
        stick.position.set(x, -0.42, -0.02);
        grp.add(stick);
      }
      grp.visible = false;
      this.group.add(grp);
      this.sign = { grp, c, tex, until: 0, up: 0 };
    }
    const g = this.sign.c.getContext("2d");
    g.fillStyle = "#f4efe2"; g.fillRect(0, 0, 512, 256);
    g.strokeStyle = "#c9bfa8"; g.lineWidth = 10; g.strokeRect(5, 5, 502, 246);
    g.fillStyle = "#16161c"; g.textAlign = "center"; g.textBaseline = "middle";
    // a drawing fills the sign (or its left part when there's writing too)
    let x0 = 0, cw = 512;
    if (draw && draw.length) {
      const dw = text ? 260 : 341, dx = text ? 40 : (512 - 341) / 2;
      g.save(); g.translate(dx, (256 - dw * 0.75) / 2);
      drawStrokes(g, draw, dw, dw * 0.75, "#f4efe2");
      g.restore();
      if (text) { x0 = 304; cw = 168; }
    }
    if (!text) { this.sign.tex.needsUpdate = true; this.sign.until = performance.now() + secs * 1000; this.setFace("grin", secs); return; }
    g.save(); g.translate(x0, 0); g.scale(cw / 512, 1);
    g.fillStyle = "#16161c";
    // wrap into up to three lines, as big as fits
    const words = String(text).toUpperCase().split(/\s+/);
    let size = 96, lines = [];
    for (; size > 30; size -= 6) {
      g.font = `900 ${size}px "Arial Black", Impact, system-ui, sans-serif`;
      lines = []; let line = "";
      for (const w of words) {
        const t = line ? line + " " + w : w;
        if (g.measureText(t).width > 470 && line) { lines.push(line); line = w; } else line = t;
      }
      lines.push(line);
      if (lines.length * size * 1.05 <= 230 && lines.every(l => g.measureText(l).width <= 480)) break;
    }
    lines.forEach((l, i) => g.fillText(l, 256, 128 + (i - (lines.length - 1) / 2) * size * 1.05, 490));
    g.restore();
    this.sign.tex.needsUpdate = true;
    this.sign.until = performance.now() + secs * 1000;
    this.setFace("grin", secs);
  }

  /** Seeing stars: a ring of little stars spins over the head while secs > 0. */
  setStunned(secs) {
    if (secs > 0 && !this.stars) {
      const grp = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: "#ffd84a", toneMapped: false });
      const geo = starGeo();
      for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(geo, mat); const a = i / 5 * Math.PI * 2; m.position.set(Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26); grp.add(m); }
      grp.userData.live = true;
      this.group.add(grp);
      this.stars = grp;
    }
    this.stunUntil = secs > 0 ? performance.now() + secs * 1000 : 0;
    if (secs > 0) this.setFace("o", secs);
  }

  /** In cuffs: hands together in front, a pair of cuffs on the wrists. */
  setCuffed(on) {
    this.cuffed = !!on;
    if (on && !this.cuffMesh) {
      const grp = new THREE.Group();
      const mat = metal("#c8ccd4");
      for (const x of [-0.07, 0.07]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.016, 8, 18), mat);
        ring.position.set(x, 0, 0); ring.rotation.y = Math.PI / 2;
        grp.add(ring);
      }
      const chain = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.014, 0.014), mat);
      grp.add(chain);
      this.group.add(grp);
      this.cuffMesh = grp;
    }
    if (this.cuffMesh) this.cuffMesh.visible = this.cuffed;
  }

  /** The bailiff's wand: a little kangaroo joey instead of the person, until it's undone. */
  setJoey(on) {
    on = !!on;
    if (on === !!this.joey) return;
    if (on) {
      this.joey = makeJoey(this.lookColours || {});
      this.group.add(this.joey);
    } else {
      this.group.remove(this.joey);
      this.joey = null;
    }
    if (this.bones && this.bones.root) this.bones.root.visible = !on;
    if (this.tag) { if (on) { this.tagY = this.tag.position.y; this.tag.position.y = 1.05; } else if (this.tagY != null) this.tag.position.y = this.tagY; }
  }

  /** The jury desk light: red for guilty, green for not guilty, off for undecided. */
  setLean(v) {
    if (!v && !this.leanMesh) return;
    if (!this.leanMesh) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.04), new THREE.MeshBasicMaterial({ color: "#fff", toneMapped: false }));
      m.position.set(0, 0.86, 0.42);
      m.userData.live = true;
      this.group.add(m);
      this.leanMesh = m;
    }
    this.leanMesh.visible = !!v;
    if (v) this.leanMesh.material.color.set(v === "guilty" ? "#ff4a4a" : "#4adf7a");
  }

  sitLift() { return 0; }

  update(dt, moving, hop = 0, st = {}) {
    if (this.faceUntil && performance.now() > this.faceUntil) this.setFace(this.baseFace);
    if (this.act) { this.act.t += dt; if (this.act.t > this.act.dur) this.act = null; }
    this.talkT = (this.talkT || 0) + dt;
    super.update(dt, moving, hop, st);
  }

  animateBlocks(dt, m) {
    super.animateBlocks(dt, m);
    const B = this.bones;
    if (!B) return;
    const turn = (bone, x, y, z) => { if (!bone || (!x && !y && !z)) return; _q.setFromEuler(_e.set(x, y, z)); bone.quaternion.premultiply(_q); };
    // sitting: thighs forward, knees down (the block legs are one piece, so the legs just swing forward), body lowered
    this.sitK = (this.sitK || 0) + ((this.seated && m < 0.1 ? 1 : 0) - (this.sitK || 0)) * Math.min(1, dt * 6);
    const s = this.sitK;
    if (s > 0.01) {
      turn(B["leg-left"], -1.45 * s, 0, 0);
      turn(B["leg-right"], -1.45 * s, 0, 0);
      B.root.position.y -= (2 * U * SCALE - this.seatH) * s;
      B.root.position.z = 0.06 * s;
    } else B.root.position.z = 0;
    const talk = this.speaking || 0;
    if (talk > 0.08 && !this.act) {
      // talking with the hands: the right forearm rises and waves a little
      const w = Math.sin(this.talkT * 5.2), w2 = Math.sin(this.talkT * 3.1 + 1);
      turn(B["arm-right"], -0.55 * talk - w * 0.18 * talk, 0, -0.15 * talk);
      turn(B["arm-left"], -0.3 * talk * (0.5 + 0.5 * w2), 0, 0.1 * talk);
      turn(B.torso, 0, Math.sin(this.talkT * 1.7) * 0.08 * talk, 0);
    }
    if (this.typing) {
      const k = Math.sin(this.talkT * 18) * 0.06;
      turn(B["arm-right"], -1.2 + k, 0, 0.25); turn(B["arm-left"], -1.2 - k, 0, -0.25);
      turn(B.head, 0.2, 0, 0);
    }
    if (this.stars) {
      const on = performance.now() < (this.stunUntil || 0);
      this.stars.visible = on;
      if (on) { this.stars.rotation.y += dt * 5; this.stars.position.set(0, (this.joey ? 0.75 : this.seated ? 1.62 : 2.02), 0); turn(B.head, Math.sin(this.talkT * 9) * 0.12, 0, Math.sin(this.talkT * 7) * 0.15); }
    }
    if (this.cuffed && !this.joey) {
      turn(B["arm-right"], -0.9, 0, 0.35); turn(B["arm-left"], -0.9, 0, -0.35);
      if (this.cuffMesh) this.cuffMesh.position.set(0, this.seated ? 0.78 : 1.08, 0.36);
    }
    if (this.joey) {
      const hop = Math.abs(Math.sin(this.talkT * 4.2));
      this.joey.position.y = (this.seated ? 0.46 : 0) + hop * 0.12;
      this.joey.rotation.x = -hop * 0.12;
      const ears = this.joey.userData.ears;
      if (ears) ears.forEach((e, i) => { e.rotation.z = (i ? -1 : 1) * (0.15 + Math.sin(this.talkT * 6 + i) * 0.1); });
    }
    // the sign goes up over the head with both arms, then comes down
    const sg = this.sign;
    if (sg) {
      const want = performance.now() < sg.until ? 1 : 0;
      sg.up += (want - sg.up) * Math.min(1, dt * 7);
      sg.grp.visible = sg.up > 0.02;
      if (sg.grp.visible) {
        const u = sg.up;
        turn(B["arm-right"], -2.7 * u, 0, 0.12 * u);
        turn(B["arm-left"], -2.7 * u, 0, -0.12 * u);
        const top = this.joey ? 1.0 + (this.seated ? 0.46 : 0) : this.seated ? 1.62 : 2.0;
        sg.grp.position.set(0, top - 0.5 + 0.68 * u + Math.sin(this.talkT * 3) * 0.02 * u, 0.12);
        sg.grp.rotation.z = Math.sin(this.talkT * 2.2) * 0.05 * u;
      }
    }
    const a = this.act;
    if (!a) return;
    const t = a.t, p = t / a.dur;
    const env = Math.min(1, t / 0.15) * Math.min(1, (a.dur - t) / 0.25);
    if (a.kind === "gavel") {
      // raise, then a sharp bang down (two bangs if long)
      const ph = (t * 2.8) % 1;
      const up = ph < 0.55 ? ph / 0.55 : Math.max(0, 1 - (ph - 0.55) / 0.12);
      turn(B["arm-right"], -0.9 - 1.6 * up * env, 0, 0);
      turn(B.torso, 0.1 * env, 0, 0);
    } else if (a.kind === "object") {
      // stand tall, arm straight out at the other side, lean in
      turn(B["arm-right"], -1.55 * env, 0.35 * env, 0);
      turn(B.torso, -0.05 * env, -0.25 * env, 0);
      turn(B.head, -0.08 * env, -0.15 * env, 0);
    } else if (a.kind === "slam") {
      const up = p < 0.45 ? p / 0.45 : Math.max(0, 1 - (p - 0.45) / 0.1);
      turn(B["arm-right"], -0.6 - 1.4 * up, 0, 0);
      turn(B.torso, 0.15 * (1 - up) * env, 0, 0);
    } else if (a.kind === "point") {
      turn(B["arm-right"], -1.5 * env, 0, 0);
    } else if (a.kind === "nod") {
      turn(B.head, Math.sin(t * 14) * 0.25 * env, 0, 0);
    } else if (a.kind === "shake") {
      turn(B.head, 0, Math.sin(t * 16) * 0.35 * env, 0);
    } else if (a.kind === "cheer") {
      turn(B["arm-right"], 0, 0, -2.6 * env); turn(B["arm-left"], 0, 0, 2.6 * env);
      B.root.position.y += Math.abs(Math.sin(t * 9)) * 0.14 * env * (this.seated ? 0.3 : 1);
    } else if (a.kind === "slump") {
      turn(B.torso, 0.35 * env, 0, 0); turn(B.head, 0.35 * env, 0, 0);
      turn(B["arm-left"], 0.2 * env, 0, 0); turn(B["arm-right"], 0.2 * env, 0, 0);
    } else if (a.kind === "think") {
      turn(B["arm-right"], -1.9 * env, 0, -0.5 * env); turn(B.head, -0.1 * env, 0.2 * env, 0.08 * env);
    } else if (a.kind === "shrug") {
      turn(B["arm-right"], -0.6 * env, 0, -0.9 * env); turn(B["arm-left"], -0.6 * env, 0, 0.9 * env);
      turn(B.head, 0, 0, 0.15 * env);
    } else if (a.kind === "wave") {
      turn(B["arm-right"], 0, 0, -2.6 * env - Math.sin(t * 14) * 0.3 * env);
    }
  }
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler();

function shade(hex, k) {
  const c = new THREE.Color(hex);
  return "#" + c.offsetHSL(0, 0, k * 0.5).getHexString();
}

// colours for people who aren't in a suit or robe (witnesses, jurors, the gallery), picked by seat
export const SEAT_COLOURS = ["#e8590c", "#2f9e44", "#1c7ed6", "#ae3ec9", "#f08c00", "#0c8599", "#d6336c", "#5c940d", "#7048e8", "#c92a2a"];
export const SKINS = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac", "#f5deb3", "#a1665e"];
export const PANTS = ["#2d3a4f", "#3b3b3b", "#5b4636", "#24324a", "#4a4a52", "#1f3b2f"];
