// ACE Hangout avatars: chunky block people in the ACE Senseless style (party/senseless/character.js, Dec 23): six
// rounded plastic parts (head, torso, two arms, two legs) on joints with the same names as the old rigged characters'
// bones, a drawn face, the player's look ({ style, body, accent, skin, hat, face }): shirt = body, trousers = accent,
// style = hair and face pieces, a hat on top. Everything is made in code (no model files), animated in code (a stiff
// swing walk, hands-up jump, idle breathing, sitting and every emote), with a name tag, a talking ring and chat bubbles.
import * as THREE from "../shared/vendor/three-ace.min.js";
import { propKit } from "./propkit.js?v=20261223a";

const K = propKit(THREE);

export const HATS = ["none", "cap", "beanie", "crown", "tophat", "headset", "party", "horns", "halo"];
export const FACES = ["natural", "smile", "grin", "cool", "wink", "sleepy", "angry"];
export const BODY_COLORS = ["#7c3aed", "#e5484d", "#2f9e44", "#3e7bfa", "#f59f00", "#12a594", "#e64980", "#495057", "#f4f1ea", "#1a1b26"];
export const ACCENT_COLORS = ["#f4f1ea", "#c89b3c", "#a78bfa", "#ff4655", "#3bc9db", "#ffd43b", "#212529"];
export const SKIN_COLORS = ["#f1c27d", "#ffdbac", "#e0ac69", "#c68642", "#8d5524", "#5c3a21", "#9ad0ff", "#a3e635"];
/** Character styles (hair and face pieces): id (the games server knows these ids, keep them) and a name for the look
 *  panel. */
export const STYLES = [
  { id: "curly", name: "Curls" }, { id: "beard", name: "Beard" }, { id: "spiky", name: "Spiky" }, { id: "specs", name: "Specs" },
  { id: "buzz", name: "Buzz" }, { id: "buns", name: "Buns" }, { id: "beanie", name: "Beanie" }, { id: "bob", name: "Bob" },
  { id: "tied", name: "Tied back" }, { id: "bunches", name: "Bunches" },
];
const STYLE_IDS = STYLES.map(s => s.id);
export const EMOTES = { wave: 2.4, dance: 6, cheer: 2.4, laugh: 2.2, gg: 2.6, jump: 0.9, point: 2, sit: Infinity };

// People glow very slightly in their own colours (a "character light"), so faces and outfits stay readable in dim,
// warm rooms and when the main light is behind them. Small on purpose: it lifts shadows, it doesn't brighten.
const SELF_LIT = 0.2;
const mats = new Map();
function mat(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : "");
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, flatShading: true, emissive: color, emissiveIntensity: SELF_LIT, ...extra }));
  return mats.get(key);
}

function hatMesh(hat, accent, body) {
  const g = new THREE.Group();
  const add = (geo, m, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); o.castShadow = true; g.add(o); return o; };
  const gold = mat("#e8b931", { metalness: 0.6, roughness: 0.3 });
  switch (hat) {
    case "cap":
      add(new THREE.CylinderGeometry(0.3, 0.31, 0.16, 8, 1, false, 0, Math.PI * 2), mat(body), 0, 0.06, 0);
      add(new THREE.SphereGeometry(0.3, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), mat(body), 0, 0.12, 0);
      add(new THREE.BoxGeometry(0.42, 0.04, 0.26), mat(accent), 0, 0.02, 0.32);
      break;
    case "beanie":
      add(new THREE.SphereGeometry(0.32, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), mat(accent), 0, 0.02, 0);
      add(new THREE.CylinderGeometry(0.33, 0.33, 0.1, 8), mat(body), 0, 0.03, 0);
      add(new THREE.IcosahedronGeometry(0.08, 0), mat(body), 0, 0.36, 0);
      break;
    case "crown": {
      add(new THREE.CylinderGeometry(0.28, 0.26, 0.16, 8, 1, true), gold, 0, 0.08, 0);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        add(new THREE.ConeGeometry(0.06, 0.16, 4), gold, Math.sin(a) * 0.26, 0.23, Math.cos(a) * 0.26);
      }
      add(new THREE.OctahedronGeometry(0.05), mat("#ff4655", { emissive: "#ff4655", emissiveIntensity: 0.4 }), 0, 0.09, 0.27);
      break;
    }
    case "tophat":
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 12), mat("#15151c"), 0, 0.02, 0);
      add(new THREE.CylinderGeometry(0.24, 0.25, 0.42, 12), mat("#15151c"), 0, 0.24, 0);
      add(new THREE.CylinderGeometry(0.255, 0.255, 0.07, 12), mat(accent), 0, 0.08, 0);
      break;
    case "headset":
      add(new THREE.TorusGeometry(0.32, 0.035, 5, 12, Math.PI), mat("#22222c"), 0, -0.14, 0, 0, 0);
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8), mat(accent), 0.32, -0.16, 0, 0, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8), mat(accent), -0.32, -0.16, 0, 0, Math.PI / 2);
      add(new THREE.BoxGeometry(0.03, 0.03, 0.26), mat("#22222c"), -0.3, -0.3, 0.14);
      add(new THREE.SphereGeometry(0.04, 6, 4), mat("#ff4655", { emissive: "#ff4655", emissiveIntensity: 0.6 }), -0.3, -0.3, 0.28);
      break;
    case "party": {
      const c = document.createElement("canvas");
      c.width = 64; c.height = 64;
      const x = c.getContext("2d");
      x.fillStyle = body; x.fillRect(0, 0, 64, 64);
      x.fillStyle = accent;
      for (let i = 0; i < 64; i += 16) x.fillRect(0, i, 64, 8);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const cone = add(new THREE.ConeGeometry(0.2, 0.48, 8), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, flatShading: true }), 0.05, 0.22, 0, 0, -0.15);
      add(new THREE.IcosahedronGeometry(0.06, 0), mat("#ffd43b"), 0.09, 0.47, 0);
      cone.castShadow = true;
      break;
    }
    case "horns":
      add(new THREE.ConeGeometry(0.07, 0.24, 6), mat("#c92a2a"), 0.2, 0.08, 0, 0, -0.45);
      add(new THREE.ConeGeometry(0.07, 0.24, 6), mat("#c92a2a"), -0.2, 0.08, 0, 0, 0.45);
      break;
    case "halo": {
      const h = add(new THREE.TorusGeometry(0.24, 0.035, 6, 16), new THREE.MeshBasicMaterial({ color: "#ffe066" }), 0, 0.24, 0, Math.PI / 2);
      h.castShadow = false;
      break;
    }
    default: break;
  }
  return g;
}

function pill(text, opts = {}) {
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  const font = `700 ${opts.size || 38}px Rajdhani, "Segoe UI", system-ui, sans-serif`;
  g.font = font;
  const w = Math.min(900, Math.ceil(g.measureText(text).width) + 56 + (opts.icon ? 44 : 0));
  c.width = w; c.height = 64;
  g.font = font;
  g.fillStyle = opts.bg || "rgba(12,10,22,.78)";
  g.beginPath(); g.roundRect(2, 4, w - 4, 56, 28); g.fill();
  if (opts.border) { g.strokeStyle = opts.border; g.lineWidth = 4; g.stroke(); }
  let x = 28;
  if (opts.icon) {                    // a little microphone
    g.fillStyle = opts.border || "#40c057";
    g.beginPath(); g.roundRect(x, 16, 16, 24, 8); g.fill();
    g.strokeStyle = g.fillStyle; g.lineWidth = 3;
    g.beginPath(); g.arc(x + 8, 30, 13, 0.1 * Math.PI, 0.9 * Math.PI); g.stroke();
    g.fillRect(x + 6.5, 43, 3, 7);
    x += 44;
  }
  g.fillStyle = opts.color || "#fff";
  g.textBaseline = "middle";
  g.fillText(text, x, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, aspect: w / 64 };
}

function bubbleTexture(text) {
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  const font = '600 34px system-ui, "Segoe UI", sans-serif';
  g.font = font;
  const words = String(text).split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > 460 && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  lines.splice(3, 99);
  const w = Math.max(120, Math.min(520, Math.ceil(Math.max(...lines.map(l => g.measureText(l).width))) + 48));
  const h = lines.length * 42 + 36 + 18;
  c.width = w; c.height = h;
  g.font = font;
  g.fillStyle = "#fff";
  g.beginPath(); g.roundRect(2, 2, w - 4, h - 22, 20); g.fill();
  g.beginPath(); g.moveTo(w / 2 - 14, h - 21); g.lineTo(w / 2, h - 2); g.lineTo(w / 2 + 14, h - 21); g.fill();
  g.fillStyle = "#16141f";
  g.textBaseline = "top";
  lines.forEach((l, i) => g.fillText(l, 24, 18 + i * 42));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { tex: t, w, h };
}

const shadowTex = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  r.addColorStop(0, "rgba(0,0,0,.55)"); r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

export function cleanLook(look) {
  const l = look || {};
  const ok = (v, list, d) => (list.includes(v) ? v : d);
  const hex = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || "") ? v : d);
  const out = { body: hex(l.body, "#7c3aed"), accent: hex(l.accent, "#f4f1ea"), skin: hex(l.skin, "#f1c27d"),
    hat: ok(l.hat, HATS, "none"), face: ok(l.face, FACES, "smile") };
  // A look from before characters existed (or from a games server that doesn't know "style" yet) still gets the same
  // character on every screen: one picked from its colours.
  const seed = [...(out.body + out.accent + out.skin + out.hat)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  out.style = ok(l.style, STYLE_IDS, STYLE_IDS[seed % STYLE_IDS.length]);
  return out;
}

export function randomLook() {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  return { style: pick(STYLE_IDS), body: pick(BODY_COLORS), accent: pick(ACCENT_COLORS), skin: pick(SKIN_COLORS.slice(0, 6)),
    hat: Math.random() < 0.5 ? "none" : pick(HATS), face: "natural" };
}

// ---- The block person ---------------------------------------------------------------------------------------------------
// Joints (torso space: +x the character's LEFT, +y up, +z forward), same names and frames as Senseless (its hand signals
// put poses on them): root > torso (at the hips) > head, arm-left, arm-right;  root > leg-left, leg-right.
// A right arm runs along its joint's -X; the left arm is the same part mirrored.
const U = 0.142;                       // one block unit
const HEIGHT = 1.72;                   // metres, feet to the top of the head
const SCALE = HEIGHT / (5.25 * U);     // legs 2 + torso 2 + head 1.25
const HAIR = "#3b2a20";
export function preloadStyle() { return Promise.resolve(null); }   // nothing to load any more (kept for callers)

const plastics = new Map();
function plastic(color, k = 0.16) {
  color = color || "#888888";
  const key = color + "|" + k;
  if (!plastics.has(key)) plastics.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0, emissive: color, emissiveIntensity: k }));
  return plastics.get(key);
}
const shade = (hex, f) => "#" + new THREE.Color(hex).multiplyScalar(f).getHexString();

let G = null;
function geos() {
  if (G) return G;
  const r = 0.16 * U;
  const blk = (w, h, d, rr = r) => K.rbox(w * U, h * U, d * U, rr, 2, 10);
  const ball = (rad, x, y, z, sx = 1, sy = 1, sz = 1) => [new THREE.SphereGeometry(rad * U, 12, 8), K.T(x * U, y * U, z * U, 0, 0, 0, sx, sy, sz)];
  G = {
    leg: blk(1, 1.72, 1).translate(0, -0.86 * U, 0),
    shoe: blk(1.02, 0.34, 1.12, 0.12 * U).translate(0, -1.83 * U, 0.05 * U),
    torso: blk(2, 2, 1).translate(0, 1 * U, 0),
    belt: blk(2.04, 0.22, 1.04, 0.06 * U).translate(0, 0.14 * U, 0),
    collar: blk(1.0, 0.16, 1.04, 0.06 * U).translate(0, 1.95 * U, 0),
    sleeve: blk(0.8, 1.04, 1.04).translate(-0.42 * U, 0, 0),
    arm: blk(1.3, 0.96, 0.96).translate(-1.3 * U, 0, 0),
    head: blk(1.25, 1.2, 1.2, 0.3 * U).translate(0, 0.62 * U, 0),
    face: new THREE.PlaneGeometry(1.1 * U, 1.0 * U).translate(0, 0.58 * U, 0.601 * U + 0.002),
    // hair and face pieces, one per style (head space: the head block is 1.25 wide, 1.2 tall and deep, from y 0.02)
    hair: {
      curly: K.merge([[-0.42, 0.24], [0, 0.32], [0.42, 0.24], [-0.24, -0.2], [0.24, -0.2], [-0.5, -0.2], [0.5, -0.2]].map(([x, z]) => ball(0.3, x, 1.22, z))
        .concat([[blk(1.32, 0.5, 1.0, 0.18 * U), K.T(0, 0.95 * U, -0.16 * U)]])),
      beard: K.merge([[blk(1.3, 0.22, 1.26, 0.1 * U), K.T(0, 1.13 * U, 0)], [blk(1.1, 0.5, 0.2, 0.08 * U), K.T(0, 0.12 * U, 0.6 * U)],
        [blk(0.18, 0.5, 0.9, 0.06 * U), K.T(0.6 * U, 0.3 * U, 0.15 * U)], [blk(0.18, 0.5, 0.9, 0.06 * U), K.T(-0.6 * U, 0.3 * U, 0.15 * U)]]),
      spiky: K.merge([[blk(1.3, 0.2, 1.26, 0.08 * U), K.T(0, 1.14 * U, 0)]].concat([-0.4, 0, 0.4].flatMap(x => [0.3, -0.25].map(z =>
        [new THREE.ConeGeometry(0.22 * U, 0.55 * U, 4), K.T(x * U, 1.48 * U, z * U, z > 0 ? 0.35 : -0.25, 0.78, x * -0.5)])))),
      specs: K.merge([[blk(1.3, 0.2, 1.26, 0.08 * U), K.T(0, 1.13 * U, -0.02 * U)]]),
      buzz: K.merge([[blk(1.29, 0.12, 1.25, 0.05 * U), K.T(0, 1.12 * U, 0)]]),
      buns: K.merge([[blk(1.32, 0.24, 1.28, 0.1 * U), K.T(0, 1.12 * U, 0)], ball(0.3, -0.42, 1.45, -0.1), ball(0.3, 0.42, 1.45, -0.1)]),
      beanie: K.merge([[blk(1.36, 0.42, 1.34, 0.16 * U), K.T(0, 1.06 * U, 0)], ball(0.16, 0, 1.56, 0)]),
      bob: K.merge([[blk(1.34, 0.3, 1.3, 0.1 * U), K.T(0, 1.1 * U, 0)], [blk(0.2, 0.95, 1.2, 0.08 * U), K.T(0.66 * U, 0.55 * U, -0.05 * U)],
        [blk(0.2, 0.95, 1.2, 0.08 * U), K.T(-0.66 * U, 0.55 * U, -0.05 * U)], [blk(1.3, 1.0, 0.22, 0.08 * U), K.T(0, 0.55 * U, -0.62 * U)]]),
      tied: K.merge([[blk(1.3, 0.24, 1.26, 0.1 * U), K.T(0, 1.12 * U, 0)], [blk(1.3, 0.6, 0.18, 0.08 * U), K.T(0, 0.75 * U, -0.62 * U)],
        [blk(0.34, 0.9, 0.34, 0.14 * U), K.T(0, 0.55 * U, -0.86 * U, -0.35, 0, 0)]]),
      bunches: K.merge([[blk(1.3, 0.24, 1.26, 0.1 * U), K.T(0, 1.12 * U, 0)], ball(0.26, 0.82, 0.75, -0.1, 1, 1.4, 1), ball(0.26, -0.82, 0.75, -0.1, 1, 1.4, 1)]),
    },
    glasses: K.merge([[blk(0.44, 0.3, 0.08, 0.06 * U), K.T(-0.27 * U, 0.72 * U, 0.63 * U)], [blk(0.44, 0.3, 0.08, 0.06 * U), K.T(0.27 * U, 0.72 * U, 0.63 * U)],
      [blk(0.16, 0.06, 0.06, 0.02 * U), K.T(0, 0.75 * U, 0.63 * U)]]),
  };
  return G;
}

// faces: drawn on a see-through square stuck to the front of the head (eyes, mouth, brows, blush), shared per kind
const faceMats = new Map();
function faceMat(face, style) {
  const kind = face + (style === "beard" ? "|b" : "");
  if (faceMats.has(kind)) return faceMats.get(kind);
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#1c1c24"; g.strokeStyle = "#1c1c24"; g.lineCap = "round"; g.lineWidth = 7;
  const eye = (x, y, k) => {
    g.beginPath();
    if (k === "closed") { g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.stroke(); return; }
    if (k === "wink") { g.moveTo(x - 9, y + 2); g.quadraticCurveTo(x, y - 8, x + 9, y + 2); g.stroke(); return; }
    g.ellipse(x, y, 7, 11, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 2, y - 4, 2.6, 0, 7); g.fill(); g.fillStyle = "#1c1c24";
  };
  if (face === "cool") {
    g.fillStyle = "#11121a"; g.beginPath(); g.roundRect(20, 36, 38, 24, 8); g.roundRect(70, 36, 38, 24, 8); g.fill(); g.fillRect(52, 40, 24, 6);
    g.fillStyle = "rgba(255,255,255,.3)"; g.fillRect(26, 40, 12, 4); g.fillRect(76, 40, 12, 4); g.fillStyle = "#1c1c24";
  } else if (face === "sleepy") { eye(41, 50, "closed"); eye(87, 50, "closed"); }
  else if (face === "wink") { eye(41, 48); eye(87, 50, "wink"); }
  else { eye(41, 48); eye(87, 48); }
  if (face === "angry") { g.beginPath(); g.moveTo(26, 26); g.lineTo(52, 34); g.moveTo(102, 26); g.lineTo(76, 34); g.stroke(); }
  if (style !== "beard") {
    g.fillStyle = "rgba(255,110,110,.28)"; g.beginPath(); g.ellipse(22, 72, 10, 6, 0, 0, 7); g.ellipse(106, 72, 10, 6, 0, 0, 7); g.fill(); g.fillStyle = "#1c1c24";
  }
  const my = style === "beard" ? -10 : 0;
  g.beginPath();
  if (face === "grin") { g.moveTo(38, 76 + my); g.quadraticCurveTo(64, 108 + my, 90, 76 + my); g.closePath(); g.fill(); g.fillStyle = "#fff"; g.fillRect(46, 77 + my, 36, 6); }
  else if (face === "angry") { g.moveTo(44, 94 + my); g.quadraticCurveTo(64, 80 + my, 84, 94 + my); g.stroke(); }
  else if (face === "sleepy") { g.ellipse(64, 88 + my, 7, 9, 0, 0, Math.PI * 2); g.fill(); }
  else { g.moveTo(42, 78 + my); g.quadraticCurveTo(64, 98 + my, 86, 78 + my); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  faceMats.set(kind, m);
  return m;
}

function blockPerson(look) {
  const g = geos();
  const shirt = plastic(look.body), skin = plastic(look.skin), pants = plastic(look.accent, 0.12), dark = plastic("#23262e", 0.1);
  const trim = plastic(shade(look.body, 0.62), 0.12);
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
  mesh(g.torso, shirt, torso); mesh(g.belt, dark, torso); mesh(g.collar, trim, torso);
  const arms = {};
  for (const [name, x, sgn] of [["arm-left", 1, -1], ["arm-right", -1, 1]]) {
    const j = new THREE.Group(); j.name = name; j.position.set(x * 1.5 * U, 1.72 * U, 0); torso.add(j);
    const holder = new THREE.Group(); holder.scale.x = sgn; j.add(holder);
    mesh(g.sleeve, shirt, holder); mesh(g.arm, skin, holder);
    j.rotation.z = sgn * Math.PI / 2;          // hang down
    arms[name] = j;
  }
  const head = new THREE.Group(); head.name = "head"; head.position.set(0, 2 * U, 0); torso.add(head);
  mesh(g.head, skin, head);
  const face = new THREE.Mesh(g.face, faceMat(look.face === "natural" ? "smile" : look.face, look.style));
  face.userData.shared = true; face.userData.noShadow = true; head.add(face);
  const hairCol = look.style === "beanie" ? look.accent : HAIR;
  if (g.hair[look.style]) mesh(g.hair[look.style], plastic(hairCol, 0.1), head);
  if (look.style === "specs") mesh(g.glasses, dark, head);
  // the hat sits on the top of the head (hats were made for a head about 0.54 m wide; this one is ~0.41)
  if (look.hat && look.hat !== "none") {
    const hat = hatMesh(look.hat, look.accent, look.body);
    const top = look.style === "beanie" ? 1.5 : look.style === "curly" || look.style === "buns" ? 1.42 : 1.25;
    hat.position.y = top * U;
    hat.scale.setScalar(0.85 / SCALE);
    head.add(hat);
  }
  const bones = { root, torso, head, "arm-left": arms["arm-left"], "arm-right": arms["arm-right"], "leg-left": legs["leg-left"], "leg-right": legs["leg-right"] };
  return { root, bones };
}

// ---- Avatar -------------------------------------------------------------------------------------------------------------------
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const ease = (a, b, k) => a + (b - a) * k;

export class Avatar {
  /** Whether people cast real shadows (the graphics setting turns this off where shadows aren't redrawn often). */
  static shadows = true;
  constructor(look, name) {
    this.group = new THREE.Group();
    this.rig = new THREE.Group();          // everything that bobs, leans and squashes
    this.group.add(this.rig);
    this.move = 0; this.emote = null; this.emoteT = 0; this.speaking = 0;
    this.name = ""; this.tagState = "";
    this.lean = 0; this.squash = 0; this.lastF = null; this.wasAir = false; this.phase = 0;
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    this.blob.rotation.x = -Math.PI / 2; this.blob.position.y = 0.015;
    this.group.add(this.blob);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 24), new THREE.MeshBasicMaterial({ color: "#40c057", transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.03;
    this.group.add(this.ring);
    this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
    this.tag.position.y = 2.32;
    this.tag.renderOrder = 10;
    this.group.add(this.tag);
    this.bubble = null; this.bubbleUntil = 0;
    this.setLook(look);
    this.setName(name || "");
  }

  setLook(look) {
    look = cleanLook(look);
    const key = JSON.stringify(look);
    if (key === this.lookKey) return;
    this.lookKey = key;
    this.look = look;
    this.useBlocks(look);
  }

  clearBody() {
    if (!this.body) return;
    this.rig.remove(this.body);
    this.body.traverse(o => {
      if (o.userData.ownMat) { o.userData.ownMat.map?.dispose(); o.userData.ownMat.dispose(); }
      if (o.isMesh && !o.isSkinnedMesh && o.geometry && !o.userData.shared) o.geometry.dispose();
    });
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
    this.body = null; this.blocks = null; this.bones = null; this.actions = null;
  }

  useBlocks(look) {
    this.clearBody();
    const p = blockPerson(look);
    this.body = p.root;
    this.blocks = p;                 // update() animates "blocks" bodies through animateBlocks()
    this.bones = p.bones;
    this.rest = {};
    for (const [n, b] of Object.entries(p.bones)) this.rest[n] = b.quaternion.clone();
    this.rig.add(p.root);
    this.headY = HEIGHT;
    this.tag.position.y = HEIGHT + 0.42;
    // blend weights (0..1) that ease in and out, so one pose melts into the next instead of snapping:
    // air = jumping, fall = dropping, crouch, emo = how much of the current (or just-finished) emote shows
    this.pose = { air: 0, fall: 0, crouch: 0, emo: 0, lastE: null, lastT: 0, breathe: Math.random() * 6 };
  }

  setName(name) {
    this.name = name;
    this.drawTag();
  }

  drawTag() {
    const state = this.name + "|" + (this.speaking > 0.15 ? "s" : "") + "|" + (this.voiceOn ? "v" : "");
    if (state === this.tagState) return;
    this.tagState = state;
    const talking = this.speaking > 0.15;
    const { tex, aspect } = pill(this.name || "…", { icon: this.voiceOn || talking, border: talking ? "#40c057" : this.voiceOn ? "rgba(255,255,255,.25)" : null });
    if (this.tag.material.map) this.tag.material.map.dispose();
    this.tag.material.map = tex;
    this.tag.material.needsUpdate = true;
    this.tag.scale.set(0.42 * aspect, 0.42, 1);
  }

  say(text) {
    if (this.bubble) { this.group.remove(this.bubble); this.bubble.material.map.dispose(); this.bubble.material.dispose(); }
    const { tex, w, h } = bubbleTexture(text);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    const k = 1 / 190;
    s.scale.set(w * k, h * k, 1);
    s.center.set(0.5, 0);
    s.position.y = this.tag.position.y + 0.28;
    s.renderOrder = 11;
    this.group.add(s);
    this.bubble = s;
    this.bubbleUntil = performance.now() + 4500 + Math.min(5000, text.length * 60);
  }

  play(emote) {
    if (!(emote in EMOTES)) return;
    this.emote = emote; this.emoteT = 0;
    if (emote === "gg") this.say("GG! 🎉");
  }
  get sitting() { return this.emote === "sit"; }
  /** How far to raise the body while sitting: the models' sit pose drops the hips about 0.22 m below the feet, so lift
   *  them onto the floor, or onto a seat seatH high. Follows the sit clip as it blends in. */
  sitLift(seatH) {
    // the legs swing forward at the hips (0.65 m up), so the seat of the trousers is 0.49 m off the floor: lower it onto
    // the floor, or onto a seat seatH high
    return this.emote === "sit" ? seatH - 0.49 : 0;
  }

  /** moving: how fast (0 still, 1 walking, about 1.6 sprinting). hop: height off the ground.
   *  st (optional): { air: in the air, vy: going up (+) or down (-), crouch, landed: just hit the ground (0..1 how hard),
   *  speed: real ground speed in metres a second (when given, the legs swing in step with it so feet don't skate) } */
  update(dt, moving, hop = 0, st = {}) {
    this.move += (moving - this.move) * Math.min(1, dt * 10);
    const m = this.move;
    if (m > 0.05 && this.emote && this.emote !== "jump") this.emote = null;
    const air = st.air ?? hop > 0.04;
    // landing squash and the lean into turns, for everyone (from how the facing changes)
    if (this.wasAir && !air) this.squash = Math.max(this.squash, Math.min(1, st.landed ?? 0.6));
    this.wasAir = air;
    this.squash = Math.max(0, this.squash - dt * 4.5);
    const f = this.group.rotation.y;
    if (this.lastF !== null && dt > 0) {
      let df = f - this.lastF; df = Math.atan2(Math.sin(df), Math.cos(df));
      const want = Math.max(-0.22, Math.min(0.22, -(df / dt) * 0.05 * Math.min(1.4, m)));
      this.lean += (want - this.lean) * Math.min(1, dt * 8);
    }
    this.lastF = f;
    if (this.emote) { this.emoteT += dt; if (this.emoteT > EMOTES[this.emote]) this.emote = null; }
    this.st = st; this.hop = hop;
    if (this.blocks) this.animateBlocks(dt, m);
    const sq = this.squash, sy = 1 - sq * 0.16 + (air && (st.vy ?? 0) > 1 ? 0.05 : 0), sxz = 1 + sq * 0.12;
    this.rig.scale.set(sxz, sy, sxz);
    this.rig.position.y = hop + this.sitLift(st.seatH || 0);
    this.rig.rotation.z = this.lean;
    this.blob.scale.setScalar(Math.max(0.4, 1 - hop * 0.35));
    this.blob.material.opacity = Math.max(0.25, 1 - hop * 0.5);
    // talking ring and name tag
    this.ring.material.opacity = Math.min(0.9, this.speaking * 1.6);
    const s = 1 + this.speaking * 0.25;
    this.ring.scale.set(s, s, s);
    this.drawTag();
    if (this.bubble && performance.now() > this.bubbleUntil) {
      this.group.remove(this.bubble); this.bubble.material.map.dispose(); this.bubble.material.dispose(); this.bubble = null;
    }
  }

  animateBlocks(dt, m) {
    const B = this.bones, R = this.rest, st = this.st || {}, P = this.pose;
    if (!B || !R) return;
    for (const [n, q] of Object.entries(R)) B[n].quaternion.copy(q);
    B.root.position.y = 0;
    const air = st.air ?? (this.hop || 0) > 0.04;
    const k = Math.min(1, dt * 12);
    // going up = the jump pose, coming down (from a jump or off a ledge) = the fall pose; they cross-fade mid-air
    const falling = air && (st.vy ?? 0) < -2.5;
    P.air = ease(P.air, (air && !falling) || this.emote === "jump" ? 1 : 0, k);
    P.fall = ease(P.fall, falling ? 1 : 0, Math.min(1, dt * 7));
    P.crouch = ease(P.crouch, st.crouch ? 1 : 0, k);
    const inAir = Math.min(1, P.air + P.fall);
    // a stiff, even swing: legs and arms pivot at hip and shoulder, opposite each other (faster and wider sprinting).
    // With the real speed, one swing (half a cycle) covers one stride, a little longer the faster you go, so feet keep
    // pace with the floor; without it (rooms' stand-ins, older callers) the old timing.
    if (st.speed != null && st.speed > 0.05) this.phase += dt * Math.min(19, st.speed * Math.PI / (0.95 + st.speed * 0.06));
    else this.phase += dt * (6 + m * 3.5) * (m > 0.02 ? 1 : 0);
    const amp = Math.min(1.25, m) * (0.85 - P.crouch * 0.35) * (1 - inAir);
    const s = Math.sin(this.phase) * amp;
    P.breathe += dt;
    const turn = (bone, x, y, z) => { if (!bone || (!x && !y && !z)) return; _q.setFromEuler(_e.set(x, y, z)); bone.quaternion.premultiply(_q); };
    turn(B["leg-left"], s, 0, 0);
    turn(B["leg-right"], -s, 0, 0);
    turn(B["arm-left"], -s * 0.9, 0, 0);
    turn(B["arm-right"], s * 0.9, 0, 0);
    if (m > 1.2) turn(B.torso, 0.12 * Math.min(1, m - 1.2) * 2, 0, 0);       // sprinting: lean in
    // jumping/falling: both arms up over the head, legs apart a little
    if (P.air > 0.01) {
      turn(B["arm-left"], -2.9 * P.air, 0, 0);
      turn(B["arm-right"], -2.9 * P.air, 0, 0);
      turn(B["leg-left"], -0.25 * P.air, 0, 0);
      turn(B["leg-right"], 0.15 * P.air, 0, 0);
    }
    // falling: arms thrown up and out to the sides, one knee raised, the way a Roblox character drops
    if (P.fall > 0.01) {
      const w = Math.sin(P.breathe * 9) * 0.08;            // a little flail
      turn(B["arm-left"], -1.9 * P.fall, 0, (0.55 + w) * P.fall);
      turn(B["arm-right"], -1.9 * P.fall, 0, -(0.55 + w) * P.fall);
      turn(B["leg-left"], -0.45 * P.fall, 0, 0);
      turn(B["leg-right"], 0.1 * P.fall, 0, 0);
    }
    // crouching: lean in, knees forward, arms held out a touch
    if (P.crouch > 0.01) {
      turn(B.torso, 0.22 * P.crouch, 0, 0);
      turn(B["arm-left"], -0.35 * P.crouch, 0, 0.12 * P.crouch);
      turn(B["arm-right"], -0.35 * P.crouch, 0, -0.12 * P.crouch);
      B.root.position.y -= 0.08 * P.crouch;
    }
    // idle breathing and a slight bob in the walk
    const idle = Math.max(0, 1 - m * 3);
    turn(B["arm-left"], 0, 0, 0.04 * idle * (1 + Math.sin(P.breathe * 2) * 0.5));
    turn(B["arm-right"], 0, 0, -0.04 * idle * (1 + Math.sin(P.breathe * 2) * 0.5));
    turn(B.head, Math.sin(P.breathe * 1.3) * 0.03 * idle, 0, 0);
    B.root.position.y += Math.abs(Math.sin(this.phase)) * 0.05 * Math.min(1, amp);
    if (this.speaking > 0.1 && !this.emote) turn(B.head, Math.sin(performance.now() / 110) * 0.06 * this.speaking, 0, 0);
    // emotes, blended in and out over about a fifth of a second (an emote that's just ended, or was cut short by
    // walking off, fades out from where it was instead of snapping back to standing)
    if (this.emote && this.emote !== "jump") { P.lastE = this.emote; P.lastT = this.emoteT; }
    P.emo = ease(P.emo, this.emote && this.emote !== "jump" ? 1 : 0, Math.min(1, dt * 10));
    if (P.emo < 0.01) P.lastE = null;
    const e = this.emote === "sit" ? "sit" : P.lastE, t = P.lastT, w = P.emo;
    const te = (bone, x, y, z) => turn(bone, x * w, y * w, z * w);   // turn, scaled by the emote's blend
    if (e === "wave") te(B["arm-right"], 0, 0, -2.6 - Math.sin(t * 14) * 0.35);
    else if (e === "cheer") { te(B["arm-right"], 0, 0, -2.7); te(B["arm-left"], 0, 0, 2.7); B.root.position.y += Math.abs(Math.sin(t * 9)) * 0.18 * w; }
    else if (e === "gg") { te(B["arm-right"], -2.7, 0, 0); te(B["arm-left"], -2.7, 0, 0); }
    else if (e === "point") te(B["arm-right"], -1.5, 0, 0);
    else if (e === "laugh") { te(B.torso, -0.18 + Math.sin(t * 26) * 0.06, 0, 0); te(B.head, -0.25, 0, 0); }
    else if (e === "dance") {
      const d = Math.sin(t * 8);
      te(B.torso, 0, Math.sin(t * 4) * 0.4, d * 0.1);
      te(B["arm-right"], 0, 0, -1.3 - d * 0.8); te(B["arm-left"], 0, 0, 1.3 - d * 0.8);
      te(B["leg-left"], Math.max(0, d) * -0.6, 0, 0); te(B["leg-right"], Math.max(0, -d) * -0.6, 0, 0);
      B.root.position.y += Math.abs(d) * 0.06 * w;
    } else if (e === "sit") {       // sitting stays exact: the body is lifted onto the seat at the same moment (sitLift)
      turn(B["leg-left"], -1.5, 0, 0); turn(B["leg-right"], -1.5, 0, 0);
      turn(B["arm-left"], -0.5, 0, 0); turn(B["arm-right"], -0.5, 0, 0);     // hands on the knees
    }
  }

  dispose() {
    this.disposed = true;
    this.clearBody();
    this.group.traverse(o => {
      if (o.geometry && !o.isSkinnedMesh) o.geometry.dispose();
      if (o.isSprite && o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  }
}
