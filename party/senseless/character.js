// ACE Senseless characters: our own chunky block people, in the spirit of classic block-avatar games. Six rigid parts
// (head, torso, two arms, two legs) in smooth plastic with bevelled edges, a drawn face, and a role colour on the
// shirt. Each part hangs off a joint with the same name and local frame as the Hangout characters' bones, so the hand
// signals (signals/pose.js: hands on the arm ends, poses blended on top) work unchanged. Animation is made in code: a
// stiff swing walk, a hands-up jump, idle breathing and the Hangout emotes.
//
// Joints (torso space: +x the character's LEFT, +y up, +z forward):
//   root > torso (at the hips) > head, arm-left, arm-right;  root > leg-left, leg-right (at the hips)
//   a right arm runs along its joint's -X, 0.284 long; its palm side is -Y, thumb side +Z (left arm: mirror, +X).
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { Avatar, EMOTES } from "../../hangout/avatar.js?v=20261209d";
import { propKit } from "./propkit.js?v=20261224p";

const K = propKit(THREE);
const U = 0.142;                      // one block unit: an arm is 2 units = 0.284 (what the hand signals expect)
const HEIGHT = 1.72;                  // metres, feet to the top of the head
const SCALE = HEIGHT / (5.25 * U);    // legs 2 + torso 2 + head 1.25
const ROLE_LOOK = {                   // a small, friendly kit per role, so roles read at a glance
  blind: "shades", deaf: "muffs", mute: "scarf",
};

// ---- materials: four per character (shirt, skin, trousers, dark trim) + the face, shared by colour; smooth plastic -----------------------------------------------------
const mats = new Map();
function plastic(color, k = 0.22) {
  color = color || "#888888";             // a look can arrive with body/skin undefined (spread keeps undefined over defaults)
  const key = color + "|" + k;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0, emissive: color, emissiveIntensity: k }));
  return mats.get(key);
}

// ---- shared geometry (built once) ------------------------------------------------------------------------------------
let G = null;
function geos() {
  if (G) return G;
  const r = 0.16 * U;                                 // the soft bevel on every block
  const blk = (w, h, d, rr = r) => K.rbox(w * U, h * U, d * U, rr, 2, 10);
  G = {
    leg: blk(1, 1.72, 1).translate(0, -0.86 * U - 0.0 * U, 0),
    shoe: blk(1.02, 0.34, 1.12, 0.12 * U).translate(0, -1.83 * U, 0.05 * U),
    torso: blk(2, 2, 1).translate(0, 1 * U, 0),
    belt: blk(2.04, 0.22, 1.04, 0.06 * U).translate(0, 0.14 * U, 0),
    collar: blk(1.0, 0.16, 1.04, 0.06 * U).translate(0, 1.95 * U, 0),
    // arm along -X (right arm); the left arm uses the same geometry mirrored by its joint's scale
    sleeve: blk(0.8, 1.04, 1.04).translate(-0.42 * U, 0, 0),
    arm: blk(1.3, 0.96, 0.96).translate(-1.3 * U, 0, 0),
    head: blk(1.25, 1.2, 1.2, 0.3 * U).translate(0, 0.62 * U, 0),
    face: new THREE.PlaneGeometry(1.1 * U, 1.0 * U).translate(0, 0.58 * U, 0.601 * U + 0.002),
    // role kit
    shades: K.merge([
      [blk(1.12, 0.26, 0.12, 0.05 * U), K.T(0, 0.74 * U, 0.63 * U)],
      [blk(0.06, 0.12, 1.1, 0.02 * U), K.T(0.6 * U, 0.74 * U, 0.1 * U)],
      [blk(0.06, 0.12, 1.1, 0.02 * U), K.T(-0.6 * U, 0.74 * U, 0.1 * U)],
    ]),
    muffs: K.merge([
      [new THREE.CylinderGeometry(0.3 * U, 0.3 * U, 0.2 * U, 20).rotateZ(Math.PI / 2), K.T(0.7 * U, 0.6 * U, 0)],
      [new THREE.CylinderGeometry(0.3 * U, 0.3 * U, 0.2 * U, 20).rotateZ(Math.PI / 2), K.T(-0.7 * U, 0.6 * U, 0)],
      [new THREE.TorusGeometry(0.72 * U, 0.07 * U, 6, 20, Math.PI), K.T(0, 0.6 * U, 0)],
    ]),
    scarf: K.merge([
      // a neckerchief on the torso (on the head it read as a beard)
      [blk(1.5, 0.34, 1.16, 0.12 * U), K.T(0, 1.86 * U, 0.02 * U)],
      [blk(0.4, 0.62, 0.12, 0.06 * U), K.T(0.3 * U, 1.5 * U, 0.55 * U, 0, 0, 0.18)],
    ]),
  };
  Object.values(G).forEach(g => { g.computeBoundingSphere(); });
  return G;
}

// ---- faces -----------------------------------------------------------------------------------------------------------
const faces = new Map();
function faceMat(kind) {
  if (faces.has(kind)) return faces.get(kind);
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#1c1c24"; g.strokeStyle = "#1c1c24"; g.lineCap = "round"; g.lineWidth = 7;
  const eye = (x, y) => { g.beginPath(); g.ellipse(x, y, 7, 11, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 2, y - 4, 2.6, 0, 7); g.fill(); g.fillStyle = "#1c1c24"; };
  if (kind === "sleepy") { g.beginPath(); g.moveTo(32, 50); g.lineTo(50, 50); g.moveTo(78, 50); g.lineTo(96, 50); g.stroke(); }
  else { eye(41, 48); eye(87, 48); }
  g.beginPath();
  if (kind === "grin") { g.moveTo(38, 76); g.quadraticCurveTo(64, 108, 90, 76); g.closePath(); g.fill(); g.fillStyle = "#fff"; g.fillRect(46, 77, 36, 6); }
  else if (kind === "zip") { g.moveTo(44, 84); g.lineTo(84, 84); g.stroke(); g.lineWidth = 3; for (let x = 48; x <= 80; x += 8) { g.beginPath(); g.moveTo(x, 78); g.lineTo(x, 90); g.stroke(); } }
  else if (kind === "o") { g.ellipse(64, 86, 8, 10, 0, 0, Math.PI * 2); g.fill(); }
  else { g.moveTo(42, 78); g.quadraticCurveTo(64, 98, 86, 78); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  faces.set(kind, m);
  return m;
}

function buildPerson(look) {
  const g = geos();
  const shirt = plastic(look.body), skin = plastic(look.skin), pants = plastic(look.pants || "#3c5a8c", 0.18), dark = plastic("#23262e", 0.12);
  const mesh = (geo, m, parent) => { const o = new THREE.Mesh(geo, m); o.castShadow = Avatar.shadows; o.userData.shared = true; parent.add(o); return o; };
  const root = new THREE.Group(); root.name = "root";
  const body = new THREE.Group(); body.scale.setScalar(SCALE); root.add(body);
  const legs = {};
  for (const [name, x] of [["leg-left", 0.5], ["leg-right", -0.5]]) {
    const j = new THREE.Group(); j.name = name; j.position.set(x * U, 2 * U, 0); body.add(j);
    mesh(g.leg, pants, j); mesh(g.shoe, dark, j);
    legs[name] = j;
  }
  const torso = new THREE.Group(); torso.name = "torso"; torso.position.set(0, 2 * U, 0); body.add(torso);
  mesh(g.torso, shirt, torso); mesh(g.belt, dark, torso); mesh(g.collar, dark, torso);
  const arms = {};
  for (const [name, x, s] of [["arm-left", 1, -1], ["arm-right", -1, 1]]) {
    const j = new THREE.Group(); j.name = name; j.position.set(x * 1.5 * U, 1.72 * U, 0); torso.add(j);
    // the left arm is the right arm mirrored, so both share geometry; only its joint's local frame differs (+X)
    const holder = new THREE.Group(); holder.scale.x = s; j.add(holder);
    mesh(g.sleeve, shirt, holder); mesh(g.arm, skin, holder);
    j.rotation.z = s * Math.PI / 2;           // hang down: right arm's -X -> down (+90 deg), left arm's +X -> down (-90 deg)
    arms[name] = j;
  }
  const head = new THREE.Group(); head.name = "head"; head.position.set(0, 2 * U, 0); torso.add(head);
  mesh(g.head, skin, head);
  const face = new THREE.Mesh(g.face, faceMat(look.role === "mute" ? "zip" : look.face === "grin" || look.face === "sleepy" ? look.face : "smile"));
  face.userData.shared = true; face.userData.face = true; head.add(face);
  const kit = ROLE_LOOK[look.role];
  if (kit === "shades") mesh(g.shades, dark, head);
  else if (kit === "muffs") mesh(g.muffs, dark, head);
  else if (kit === "scarf") mesh(g.scarf, pants, torso);
  const bones = { root, torso, head, "arm-left": arms["arm-left"], "arm-right": arms["arm-right"], "leg-left": legs["leg-left"], "leg-right": legs["leg-right"] };
  return { root, bones };
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const ease = (a, b, k) => a + (b - a) * k;

export class SenselessAvatar extends Avatar {
  setLook(look) {
    look = { body: "#888888", skin: "#f1c27d", face: "smile", ...look };
    const key = JSON.stringify(look);
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.look = look;
    this.clearBody();
    const p = buildPerson(look);
    this.body = p.root;
    this.blocks = p;                 // the base class animates "blocks" bodies through animateBlocks()
    this.bones = p.bones;
    this.rest = {};
    for (const [n, b] of Object.entries(p.bones)) this.rest[n] = b.quaternion.clone();
    this.rig.add(p.root);
    this.headY = HEIGHT;
    this.tag.position.y = HEIGHT + 0.42;
    this.pose = { swing: 0, air: 0, crouch: 0, breathe: 0 };
  }

  update(dt, moving, hop = 0, st = {}) {
    this.st = st; this.hop = hop;
    super.update(dt, moving, hop, st);
  }

  sitLift(seatH) { return this.emote === "sit" ? Math.max(0, seatH - 0.34) - 0.34 : 0; }

  animateBlocks(dt, m) {
    const B = this.bones, R = this.rest, st = this.st || {}, P = this.pose;
    if (!B || !R) return;
    for (const [n, q] of Object.entries(R)) B[n].quaternion.copy(q);
    B.root.position.y = 0;
    const air = st.air ?? (this.hop || 0) > 0.04;
    const k = Math.min(1, dt * 12);
    P.air = ease(P.air, air ? 1 : 0, k);
    P.crouch = ease(P.crouch, st.crouch ? 1 : 0, k);
    // a stiff, even swing: legs and arms pivot at hip and shoulder, opposite each other
    this.phase += dt * (6 + m * 3.5) * (m > 0.02 ? 1 : 0);
    const amp = Math.min(1, m) * (0.85 - P.crouch * 0.35) * (1 - P.air);
    const s = Math.sin(this.phase) * amp;
    P.breathe += dt;
    const turn = (bone, x, y, z) => { if (!bone || (!x && !y && !z)) return; _q.setFromEuler(_e.set(x, y, z)); bone.quaternion.premultiply(_q); };
    // in the joint's parent frame (premultiply), so the same swing works for both arms whatever their rest twist
    turn(B["leg-left"], s, 0, 0);
    turn(B["leg-right"], -s, 0, 0);
    turn(B["arm-left"], -s * 0.9, 0, 0);
    turn(B["arm-right"], s * 0.9, 0, 0);
    // jumping/falling: both arms up over the head, legs together
    if (P.air > 0.01) {
      turn(B["arm-left"], -2.9 * P.air, 0, 0);
      turn(B["arm-right"], -2.9 * P.air, 0, 0);
      turn(B["leg-left"], -0.25 * P.air, 0, 0);
      turn(B["leg-right"], 0.15 * P.air, 0, 0);
    }
    // sneaking (quiet walk): lean in, knees a little forward, arms held out a touch
    if (P.crouch > 0.01) {
      turn(B.torso, 0.22 * P.crouch, 0, 0);
      turn(B["arm-left"], -0.35 * P.crouch, 0, 0.12 * P.crouch);
      turn(B["arm-right"], -0.35 * P.crouch, 0, -0.12 * P.crouch);
      B.root.position.y -= 0.06 * P.crouch;
    }
    // idle breathing and a slight bob in the walk
    const idle = Math.max(0, 1 - m * 3);
    turn(B["arm-left"], 0, 0, 0.04 * idle * (1 + Math.sin(P.breathe * 2) * 0.5));
    turn(B["arm-right"], 0, 0, -0.04 * idle * (1 + Math.sin(P.breathe * 2) * 0.5));
    turn(B.head, Math.sin(P.breathe * 1.3) * 0.03 * idle, 0, 0);
    B.root.position.y += Math.abs(Math.sin(this.phase)) * 0.05 * amp;
    if (this.speaking > 0.1) turn(B.head, Math.sin(performance.now() / 110) * 0.06 * this.speaking, 0, 0);
    // emotes (the same set the Hangout has)
    const e = this.emote, t = this.emoteT;
    if (e === "wave") turn(B["arm-right"], 0, 0, -2.6 - Math.sin(t * 14) * 0.35);
    else if (e === "cheer") { turn(B["arm-right"], 0, 0, -2.7); turn(B["arm-left"], 0, 0, 2.7); B.root.position.y += Math.abs(Math.sin(t * 9)) * 0.18; }
    else if (e === "gg") { turn(B["arm-right"], -2.7, 0, 0); turn(B["arm-left"], -2.7, 0, 0); }
    else if (e === "point") turn(B["arm-right"], -1.5, 0, 0);
    else if (e === "laugh") { turn(B.torso, -0.18 + Math.sin(t * 26) * 0.06, 0, 0); turn(B.head, -0.25, 0, 0); }
    else if (e === "dance") {
      const d = Math.sin(t * 8);
      turn(B.torso, 0, Math.sin(t * 4) * 0.4, d * 0.1);
      turn(B["arm-right"], 0, 0, -1.3 - d * 0.8); turn(B["arm-left"], 0, 0, 1.3 - d * 0.8);
      turn(B["leg-left"], Math.max(0, d) * -0.6, 0, 0); turn(B["leg-right"], Math.max(0, -d) * -0.6, 0, 0);
      B.root.position.y += Math.abs(d) * 0.06;
    } else if (e === "sit") { turn(B["leg-left"], -1.5, 0, 0); turn(B["leg-right"], -1.5, 0, 0); }
  }

  clearBody() {
    if (!this.body) return;
    this.rig.remove(this.body);
    this.body = null; this.blocks = null; this.bones = null; this.actions = null; this.mixer = null;
  }
}

export { SenselessAvatar as Avatar, EMOTES };
