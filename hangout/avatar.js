// ACE Hangout avatars: rigged, animated characters (Kenney Mini Characters, CC0, in assets/chars/) recoloured with
// the player's look ({ style, body, accent, skin, hat, face }), with a hat on the head bone, an optional drawn face,
// a name tag, a talking ring and chat bubbles. Animations blend (idle, walk, sprint, jump, fall, sit, crouch) and the
// emotes and the lean, squash and stretch are layered on top in code. If a model can't load, the old block person
// made from shapes stands in, so nobody is ever invisible.
import * as THREE from "../shared/vendor/three-ace.min.js";
import { MeshoptDecoder, cloneSkinned } from "../shared/vendor/three-extras.min.js";

export const HATS = ["none", "cap", "beanie", "crown", "tophat", "headset", "party", "horns", "halo"];
export const FACES = ["natural", "smile", "grin", "cool", "wink", "sleepy", "angry"];
export const BODY_COLORS = ["#7c3aed", "#e5484d", "#2f9e44", "#3e7bfa", "#f59f00", "#12a594", "#e64980", "#495057", "#f4f1ea", "#1a1b26"];
export const ACCENT_COLORS = ["#f4f1ea", "#c89b3c", "#a78bfa", "#ff4655", "#3bc9db", "#ffd43b", "#212529"];
export const SKIN_COLORS = ["#f1c27d", "#ffdbac", "#e0ac69", "#c68642", "#8d5524", "#5c3a21", "#9ad0ff", "#a3e635"];
/** Character models: id -> file in assets/chars/ and a friendly name for the look panel. */
export const STYLES = [
  { id: "curly", file: "male_a", name: "Curls" }, { id: "beard", file: "male_b", name: "Beard" },
  { id: "spiky", file: "male_d", name: "Spiky" }, { id: "specs", file: "male_e", name: "Specs" },
  { id: "buzz", file: "male_f", name: "Buzz" }, { id: "buns", file: "female_b", name: "Buns" },
  { id: "beanie", file: "female_c", name: "Beanie" }, { id: "bob", file: "female_d", name: "Bob" },
  { id: "tied", file: "female_e", name: "Tied back" }, { id: "bunches", file: "female_f", name: "Bunches" },
];
const STYLE_IDS = STYLES.map(s => s.id);
const SIT_DROP = 0.22;          // see sitLift
export const EMOTES = { wave: 2.4, dance: 6, cheer: 2.4, laugh: 2.2, gg: 2.6, jump: 0.9, point: 2, sit: Infinity };

// People glow very slightly in their own colours (a "character light"), so faces and outfits stay readable in dim,
// warm rooms and when the main light is behind them. Small on purpose: it lifts shadows, it doesn't brighten.
const SELF_LIT = 0.2;
const selfLit = (m, tex) => { m.emissive = new THREE.Color("#ffffff"); m.emissiveMap = tex; m.emissiveIntensity = SELF_LIT; return m; };
const mats = new Map();
function mat(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : "");
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, flatShading: true, emissive: color, emissiveIntensity: SELF_LIT, ...extra }));
  return mats.get(key);
}

function faceTexture(skin, face) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = skin;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#1b1b24";
  g.strokeStyle = "#1b1b24";
  g.lineCap = "round";
  g.lineWidth = 7;
  const eye = (x, y, kind) => {
    g.beginPath();
    if (kind === "closed") { g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.stroke(); return; }
    if (kind === "wink") { g.moveTo(x - 9, y + 2); g.quadraticCurveTo(x, y - 8, x + 9, y + 2); g.stroke(); return; }
    g.ellipse(x, y, 7, 10, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#fff";
    g.beginPath(); g.arc(x + 2.5, y - 4, 2.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1b1b24";
  };
  if (face === "cool") {
    g.fillStyle = "#11121a";
    g.beginPath(); g.roundRect(18, 40, 40, 22, 8); g.roundRect(70, 40, 40, 22, 8); g.fill();
    g.fillRect(52, 44, 24, 6);
    g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(24, 44, 12, 4); g.fillRect(76, 44, 12, 4);
  } else if (face === "sleepy") { eye(42, 54, "closed"); eye(86, 54, "closed"); }
  else if (face === "wink") { eye(42, 52); eye(86, 54, "wink"); }
  else { eye(42, 52); eye(86, 52); }
  if (face === "angry") {
    g.beginPath(); g.moveTo(28, 32); g.lineTo(54, 40); g.moveTo(100, 32); g.lineTo(74, 40); g.stroke();
  }
  g.fillStyle = "rgba(255,120,120,.35)";
  g.beginPath(); g.ellipse(26, 76, 10, 6, 0, 0, Math.PI * 2); g.ellipse(102, 76, 10, 6, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#1b1b24";
  g.beginPath();
  if (face === "grin") { g.moveTo(40, 80); g.quadraticCurveTo(64, 112, 88, 80); g.closePath(); g.fill(); g.fillStyle = "#fff"; g.fillRect(48, 81, 32, 6); }
  else if (face === "angry") { g.moveTo(46, 96); g.quadraticCurveTo(64, 82, 82, 96); g.stroke(); }
  else if (face === "sleepy") { g.ellipse(64, 92, 7, 9, 0, 0, Math.PI * 2); g.fill(); }
  else { g.moveTo(44, 84); g.quadraticCurveTo(64, 102, 84, 84); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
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


// ---- Character models ---------------------------------------------------------------------------------------------------
const HEIGHT = 1.8;                        // metres, from the feet to the top of the hair
const BASE = new URL("assets/chars/", import.meta.url).href;
let loader = null;
const models = new Map();                  // file -> Promise<{ scene, clips, info, atlas }>

/** Load a character file once: the model, its animation clips, and what each colour square of its palette is for. */
function loadModel(file) {
  if (models.has(file)) return models.get(file);
  if (!loader) { loader = new THREE.GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
  const p = loader.loadAsync(BASE + file + ".glb").then(g => {
    const scene = g.scene;
    scene.updateMatrixWorld(true);
    const clips = new Map(g.animations.map(a => [a.name, a]));
    return { scene, clips, info: study(scene), atlas: findAtlas(scene) };
  });
  p.catch(() => models.delete(file));
  models.set(file, p);
  return p;
}
export function preloadStyle(style) { const s = STYLES.find(x => x.id === style) || STYLES[0]; return loadModel(s.file).catch(() => null); }

function findAtlas(scene) {
  let img = null;
  scene.traverse(o => { if (o.isMesh && o.material?.map?.image && !img) img = o.material.map.image; });
  return img;
}

// The models are coloured from one 512 px palette: 16 columns x 4 rows of colour squares. Work out which squares are
// the skin, the shirt (on the arms, so sleeves count) and the trousers, so they can be painted in the player's colours,
// and where the front of the face and the top of the head are (for drawn faces and hats).
function study(scene) {
  const head = scene.getObjectByName("head");
  const use = { head: new Map(), arm: new Map(), torso: new Map(), leg: new Map() };
  const sq = (u, v) => Math.min(3, Math.floor(v * 4)) * 16 + Math.min(15, Math.floor(u * 16));
  const bump = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
  const headPts = [];
  const v = new THREE.Vector3(), nrm = new THREE.Vector3();
  const toHead = new THREE.Matrix4().copy(head.matrixWorld).invert();
  scene.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry, uv = g.attributes.uv, J = g.attributes.skinIndex, W = g.attributes.skinWeight, P = g.attributes.position, N = g.attributes.normal;
    const bones = o.skeleton.bones;
    for (let i = 0; i < uv.count; i++) {
      let bi = 0, bw = -1;
      for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k); if (w > bw) { bw = w; bi = J.getComponent(i, k); } }
      const name = bones[bi]?.name || "";
      const s = sq(uv.getX(i), uv.getY(i));
      const part = name.startsWith("arm") ? "arm" : name.startsWith("leg") ? "leg" : name === "head" ? "head" : "torso";
      bump(use[part], s);
      if (part === "head") {
        o.applyBoneTransform(i, v.fromBufferAttribute(P, i)).applyMatrix4(o.matrixWorld).applyMatrix4(toHead);
        nrm.fromBufferAttribute(N, i);
        headPts.push({ x: v.x, y: v.y, z: v.z, nz: nrm.z, s });
      }
    }
  });
  const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  const SKINS = [32, 33, 58, 59, 60, 61, 62, 63];        // the palette's skin tones (row 2 cream, row 3 tans and browns)
  const skin = top(use.head).find(s => SKINS.includes(s) && use.arm.has(s)) ?? top(use.head).find(s => SKINS.includes(s)) ?? top(use.head)[0];
  const body = top(use.arm).find(s => s !== skin) ?? top(use.torso).find(s => s !== skin);
  const accent = top(use.leg).find(s => s !== skin && s !== body);
  // head size and the front of the face (the skin squares facing forward)
  const b = new THREE.Box3();
  headPts.forEach(p => b.expandByPoint(v.set(p.x, p.y, p.z)));
  const front = headPts.filter(p => p.s === skin && p.nz > 0.7);
  const fz = front.length ? Math.max(...front.map(p => p.z)) : b.max.z;
  const face = front.filter(p => p.z > fz - 0.004);
  const fb = new THREE.Box3();
  face.forEach(p => fb.expandByPoint(v.set(p.x, p.y, p.z)));
  const fw = fb.max.x - fb.min.x, fh = fb.max.y - fb.min.y;
  const inFace = headPts.filter(p => p.nz > 0.5 && p.x > fb.min.x && p.x < fb.max.x && p.y > fb.min.y && p.y < fb.max.y);
  const decalZ = Math.max(fz, ...inFace.map(p => p.z)) + 0.002;
  const size = Math.min(fw, fh) * 0.98;
  return {
    skin, body, accent, height: new THREE.Box3().setFromObject(scene).max.y,
    headTop: b.max.y, headW: b.max.x - b.min.x, headCx: (b.min.x + b.max.x) / 2, headCz: (b.min.z + b.max.z) / 2,
    face: face.length ? { x: (fb.min.x + fb.max.x) / 2, y: (fb.min.y + fb.max.y) / 2, z: decalZ, w: Math.max(size, fw * 0.9), h: size } : null,
  };
}

// The palette repainted in the player's colours (shaded like the original square), one per model and look.
const atlases = new Map();
function paintAtlas(model, look) {
  const key = model.file + look.body + look.accent + look.skin;
  if (atlases.has(key)) { const a = atlases.get(key); a.users++; return a; }
  const N = 256, c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(model.atlas, 0, 0, N, N);
  const cw = N / 16, ch = N / 4;
  const paint = (s, hex) => {
    if (s == null) return;
    const x = (s % 16) * cw, y = Math.floor(s / 16) * ch;
    const d = g.getImageData(x, y, cw, ch), px = d.data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
    const mean = Math.max(1, sum / (px.length / 4));
    const col = new THREE.Color(hex);
    const r = col.r * 255, gg = col.g * 255, b = col.b * 255;
    for (let i = 0; i < px.length; i += 4) {
      const k = 0.55 + 0.45 * ((px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / mean);   // keep the shading, softly
      px[i] = Math.min(255, r * k); px[i + 1] = Math.min(255, gg * k); px[i + 2] = Math.min(255, b * k);
    }
    g.putImageData(d, x, y);
  };
  paint(model.info.skin, look.skin);
  paint(model.info.body, look.body);
  paint(model.info.accent, look.accent);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 2;
  const mtl = selfLit(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.04 }), tex);
  const a = { key, mtl, tex, users: 1 };
  atlases.set(key, a);
  return a;
}
function dropAtlas(a) {
  if (!a || --a.users > 0) return;
  atlases.delete(a.key); a.tex.dispose(); a.mtl.dispose();
}

// ---- The old block person (stands in if the model can't load) -------------------------------------------------------------
function blockPerson(look) {
  const b = new THREE.Group();
  const body = mat(look.body), accent = mat(look.accent), skin = mat(look.skin), dark = mat("#2b2b38");
  const mesh = (geo, m, x, y, z, parent = b) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const limb = (len, r) => new THREE.CapsuleGeometry(r, len, 2, 6).translate(0, -len / 2 - r * 0.2, 0);
  const legs = [-0.14, 0.14].map(x => {
    const hip = new THREE.Group(); hip.position.set(x, 0.78, 0); b.add(hip);
    mesh(limb(0.5, 0.11), dark, 0, 0, 0, hip);
    mesh(new THREE.BoxGeometry(0.22, 0.12, 0.3), mat("#f4f1ea"), 0, -0.71, 0.04, hip);
    return hip;
  });
  const torso = new THREE.Group(); torso.position.y = 0.78; b.add(torso);
  mesh(new THREE.CylinderGeometry(0.34, 0.27, 0.62, 7), body, 0, 0.31, 0, torso);
  mesh(new THREE.BoxGeometry(0.2, 0.2, 0.04), accent, 0, 0.36, 0.3, torso).rotation.x = -0.12;
  const arms = [-1, 1].map(side => {
    const sh = new THREE.Group(); sh.position.set(side * 0.42, 0.54, 0); torso.add(sh);
    mesh(limb(0.42, 0.095), body, 0, 0, 0, sh);
    mesh(new THREE.IcosahedronGeometry(0.1, 0), skin, 0, -0.62, 0, sh);
    return sh;
  });
  const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
  const faceTex = faceTexture(look.skin, look.face === "natural" ? "smile" : look.face);
  const faceMat = selfLit(new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.7 }), faceTex);
  const hm = mesh(new THREE.BoxGeometry(0.54, 0.5, 0.5), [skin, skin, skin, skin, faceMat, skin], 0, 0.25, 0, head);
  hm.userData.ownMat = faceMat;
  const hat = hatMesh(look.hat, look.accent, look.body);
  hat.position.y = 0.5;
  head.add(hat);
  return { root: b, legs, arms, torso, head };
}

// ---- Avatar -------------------------------------------------------------------------------------------------------------------
const CLIPS = ["idle", "walk", "sprint", "jump", "fall", "sit", "crouch", "emote-yes", "interact-right"];
const _q = new THREE.Quaternion(), _e = new THREE.Euler();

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
    const token = this.loading = {};
    const style = STYLES.find(s => s.id === look.style) || STYLES[0];
    loadModel(style.file).then(m => {
      if (this.loading !== token || this.disposed) return;
      this.useModel({ ...m, file: style.file }, look);
    }).catch(e => {
      if (this.loading !== token || this.disposed) return;
      console.warn("Hangout: character model", style.file, e);
      this.useBlocks(look);
    });
    if (!this.body) this.useBlocks(look);           // something to see straight away; the model replaces it
  }

  clearBody() {
    if (!this.body) return;
    this.rig.remove(this.body);
    this.body.traverse(o => {
      if (o.userData.ownMat) { o.userData.ownMat.map?.dispose(); o.userData.ownMat.dispose(); }
      if (o.isMesh && !o.isSkinnedMesh && o.geometry && !o.userData.shared) o.geometry.dispose();
    });
    dropAtlas(this.atlas); this.atlas = null;
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
    this.body = null; this.blocks = null; this.bones = null; this.actions = null;
  }

  useBlocks(look) {
    this.clearBody();
    this.blocks = blockPerson(look);
    this.body = this.blocks.root;
    this.rig.add(this.body);
    this.headY = 2.0;
  }

  useModel(m, look) {
    this.clearBody();
    const o = cloneSkinned(m.scene);
    const info = m.info;
    const scale = HEIGHT / Math.max(0.2, info.height);
    o.scale.setScalar(scale);
    this.atlas = paintAtlas(m, look);
    o.traverse(x => {
      if (x.isMesh) { x.material = this.atlas.mtl; x.castShadow = Avatar.shadows; x.receiveShadow = false; x.frustumCulled = false; }
    });
    const bones = this.bones = {};
    for (const n of ["root", "torso", "head", "arm-left", "arm-right", "leg-left", "leg-right"]) bones[n] = o.getObjectByName(n);
    this.rest = {};
    for (const [n, b] of Object.entries(bones)) if (b) this.rest[n] = b.quaternion.clone();
    // a drawn face (unless the character keeps its own)
    const head = bones.head;
    if (look.face !== "natural" && info.face) {
      const F = info.face;
      const ft = faceTexture(look.skin, look.face);
      const fm = selfLit(new THREE.MeshStandardMaterial({ map: ft, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }), ft);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(F.w, F.h), fm);
      plane.position.set(F.x, F.y, F.z);
      plane.userData.ownMat = fm;
      head.add(plane);
    }
    // a hat on top (hair included)
    if (look.hat !== "none") {
      const hat = hatMesh(look.hat, look.accent, look.body);
      const k = info.headW / 0.6;
      hat.scale.setScalar(k);
      hat.position.set(info.headCx, info.headTop - 0.02 * k, info.headCz);
      hat.traverse(x => { if (x.isMesh) x.castShadow = Avatar.shadows; });
      head.add(hat);
    }
    this.mixer = new THREE.AnimationMixer(o);
    this.actions = {};
    for (const n of CLIPS) {
      const clip = m.clips.get(n);
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.enabled = true; a.setEffectiveWeight(n === "idle" ? 1 : 0); a.play();
      if (n === "jump" || n === "fall" || n === "sit" || n === "crouch") a.setLoop(THREE.LoopRepeat);
      this.actions[n] = { a, w: n === "idle" ? 1 : 0 };
    }
    this.body = o;
    this.rig.add(o);
    this.headY = HEIGHT;
    this.tag.position.y = HEIGHT + 0.55;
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
    if (this.mixer) { const w = this.actions?.sit?.w || 0; return w > 0.001 ? (SIT_DROP + seatH) * w : 0; }
    if (this.blocks && this.emote === "sit") return Math.max(0, seatH - 0.36);
    return 0;
  }

  /** moving: how fast (0 still, 1 walking, about 1.6 sprinting). hop: height off the ground.
   *  st (optional): { air: in the air, vy: going up (+) or down (-), crouch, landed: just hit the ground (0..1 how hard) } */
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
    if (this.mixer) this.animateModel(dt, m, air, st);
    else if (this.blocks) this.animateBlocks(dt, m);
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

  animateModel(dt, m, air, st) {
    const e = this.emote;
    let want = "idle", speed = 1;
    if (e === "sit") want = "sit";
    else if (air || e === "jump") want = (st.vy ?? 1) > 0.5 || e === "jump" ? "jump" : "fall";
    else if (st.crouch) { want = m > 0.08 ? "walk" : "crouch"; speed = 0.7; }
    else if (m > 1.25) { want = "sprint"; speed = 0.8 + m * 0.2; }
    else if (m > 0.08) { want = "walk"; speed = 0.6 + m * 0.55; }
    else if (e === "laugh" || e === "gg") want = "emote-yes";
    else if (e === "point") want = "interact-right";
    const A = this.actions;
    if (!A[want]) want = "idle";
    const k = Math.min(1, dt * (air ? 16 : 10));
    for (const [n, x] of Object.entries(A)) {
      x.w += ((n === want ? 1 : 0) - x.w) * k;
      x.a.setEffectiveWeight(x.w);
      x.a.timeScale = n === want ? speed : 1;
    }
    this.mixer.update(dt);
    // layered on top of the clips
    const B = this.bones, t = performance.now() / 1000, k2 = this.emoteT;
    const turn = (bone, x, y, z) => { if (!bone) return; _q.setFromEuler(_e.set(x, y, z)); bone.quaternion.multiply(_q); };
    if (e === "wave") turn(B["arm-right"], 0, 0, -2.5 + Math.sin(k2 * 14) * 0.35);
    else if (e === "cheer") { turn(B["arm-right"], 0, 0, -2.6); turn(B["arm-left"], 0, 0, 2.6); this.rig.position.y += Math.abs(Math.sin(k2 * 9)) * 0.2; }
    else if (e === "gg") { turn(B["arm-right"], -2.6, 0, 0); turn(B["arm-left"], -2.6, 0, 0); }
    else if (e === "point") turn(B["arm-right"], -1.45, 0, 0);
    else if (e === "laugh") { turn(B.torso, -0.2 + Math.sin(k2 * 26) * 0.06, 0, 0); turn(B.head, -0.25, 0, 0); }
    else if (e === "dance") {
      const s = Math.sin(k2 * 8);
      turn(B.torso, 0, Math.sin(k2 * 4) * 0.5, s * 0.12);
      turn(B["arm-right"], 0, 0, -1.4 + s * 0.9); turn(B["arm-left"], 0, 0, 1.4 + s * 0.9);
      turn(B["leg-left"], Math.max(0, s) * -0.6, 0, 0); turn(B["leg-right"], Math.max(0, -s) * -0.6, 0, 0);
    }
    if (this.speaking > 0.1 && !e) turn(B.head, Math.sin(t * 9) * 0.05 * this.speaking, 0, 0);
    if (e === "cheer" || e === "dance") this.rig.position.y += Math.abs(Math.sin(k2 * 8)) * 0.08;
  }

  animateBlocks(dt, m) {
    const { legs: [LL, RL], arms: [L, R], torso, head } = this.blocks;
    this.phase += dt * (5 + m * 4) * Math.min(1, m * 1.5 + 0.0001);
    const swing = Math.sin(this.phase) * 0.75 * Math.min(1, m);
    L.rotation.set(swing, 0, -0.08); R.rotation.set(-swing, 0, 0.08);
    LL.rotation.set(-swing, 0, 0); RL.rotation.set(swing, 0, 0);
    head.rotation.set(0, 0, 0);
    torso.rotation.set(m * 0.08, 0, 0);
    this.blocks.root.position.y = Math.abs(Math.sin(this.phase)) * 0.06 * Math.min(1, m);
    const e = this.emote, k = this.emoteT;
    if (e === "wave") R.rotation.set(0, 0, 2.6 + Math.sin(k * 14) * 0.35);
    else if (e === "cheer" || e === "gg") { L.rotation.set(0, 0, -2.7); R.rotation.set(0, 0, 2.7); }
    else if (e === "point") R.rotation.set(-1.55, 0, 0);
    else if (e === "sit") { LL.rotation.set(-1.45, 0, 0.08); RL.rotation.set(-1.45, 0, -0.08); this.blocks.root.position.y = -0.42; }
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
