// ACE Hangout avatars: a small low-poly person made from a few shapes, coloured by the player's look
// ({ body, accent, skin, hat, face }), with a name tag, a talking ring and chat bubbles. All movement is
// made up in code (walk cycle, idle bob, emotes), so there are no model files to download.
import * as THREE from "../shared/vendor/three-ace.min.js";

export const HATS = ["none", "cap", "beanie", "crown", "tophat", "headset", "party", "horns", "halo"];
export const FACES = ["smile", "grin", "cool", "wink", "sleepy", "angry"];
export const BODY_COLORS = ["#7c3aed", "#e5484d", "#2f9e44", "#3e7bfa", "#f59f00", "#12a594", "#e64980", "#495057", "#f4f1ea", "#1a1b26"];
export const ACCENT_COLORS = ["#f4f1ea", "#c89b3c", "#a78bfa", "#ff4655", "#3bc9db", "#ffd43b", "#212529"];
export const SKIN_COLORS = ["#f1c27d", "#ffdbac", "#e0ac69", "#c68642", "#8d5524", "#5c3a21", "#9ad0ff", "#a3e635"];
export const EMOTES = { wave: 2.4, dance: 6, cheer: 2.4, laugh: 2.2, gg: 2.6, jump: 0.9, point: 2, sit: Infinity };

const mats = new Map();
function mat(color, extra) {
  const key = color + (extra ? JSON.stringify(extra) : "");
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, flatShading: true, ...extra }));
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
  return { body: hex(l.body, "#7c3aed"), accent: hex(l.accent, "#f4f1ea"), skin: hex(l.skin, "#f1c27d"),
    hat: ok(l.hat, HATS, "none"), face: ok(l.face, FACES, "smile") };
}

export function randomLook() {
  const pick = a => a[Math.floor(Math.random() * a.length)];
  return { body: pick(BODY_COLORS), accent: pick(ACCENT_COLORS), skin: pick(SKIN_COLORS.slice(0, 6)), hat: pick(HATS), face: pick(FACES) };
}

export class Avatar {
  constructor(look, name) {
    this.group = new THREE.Group();
    this.rig = new THREE.Group();          // everything that bobs and turns
    this.group.add(this.rig);
    this.phase = 0; this.move = 0; this.emote = null; this.emoteT = 0; this.hop = 0; this.speaking = 0;
    this.name = ""; this.tagState = "";
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.015;
    this.group.add(blob);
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
    if (this.body) { this.rig.remove(this.body); this.body.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const b = this.body = new THREE.Group();
    const body = mat(look.body), accent = mat(look.accent), skin = mat(look.skin), dark = mat("#2b2b38");
    const mesh = (geo, m, x, y, z, parent = b) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    const limb = (len, r, m) => new THREE.CapsuleGeometry(r, len, 2, 6).translate(0, -len / 2 - r * 0.2, 0);
    // legs (pivot at the hip)
    this.legs = [-0.14, 0.14].map(x => {
      const hip = new THREE.Group(); hip.position.set(x, 0.78, 0); b.add(hip);
      mesh(limb(0.5, 0.11), dark, 0, 0, 0, hip);
      mesh(new THREE.BoxGeometry(0.22, 0.12, 0.3), mat("#f4f1ea"), 0, -0.71, 0.04, hip);
      return hip;
    });
    // torso
    this.torso = new THREE.Group(); this.torso.position.y = 0.78; b.add(this.torso);
    mesh(new THREE.CylinderGeometry(0.34, 0.27, 0.62, 7), body, 0, 0.31, 0, this.torso);
    mesh(new THREE.CylinderGeometry(0.275, 0.29, 0.1, 7), dark, 0, 0.03, 0, this.torso);
    mesh(new THREE.BoxGeometry(0.2, 0.2, 0.04), accent, 0, 0.36, 0.3, this.torso).rotation.x = -0.12;
    // arms (pivot at the shoulder)
    this.arms = [-1, 1].map(side => {
      const sh = new THREE.Group(); sh.position.set(side * 0.42, 0.54, 0); this.torso.add(sh);
      mesh(limb(0.42, 0.095), body, 0, 0, 0, sh);
      mesh(new THREE.IcosahedronGeometry(0.1, 0), skin, 0, -0.62, 0, sh);
      sh.rotation.z = side * 0.08;
      return sh;
    });
    // head
    this.head = new THREE.Group(); this.head.position.y = 0.66; this.torso.add(this.head);
    const faceMat = new THREE.MeshStandardMaterial({ map: faceTexture(look.skin, look.face), roughness: 0.7 });
    const headMesh = mesh(new THREE.BoxGeometry(0.54, 0.5, 0.5), [skin, skin, skin, skin, faceMat, skin], 0, 0.25, 0, this.head);
    headMesh.userData.ownMat = faceMat;
    const hat = hatMesh(look.hat, look.accent, look.body);
    hat.position.y = 0.5;
    this.head.add(hat);
    this.rig.add(b);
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
    s.position.y = 2.6;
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

  // moving: 0..1 how fast (1 = walking, 1.7 = running). hop: height off the ground (jumping).
  update(dt, moving, hop = 0) {
    this.move += (moving - this.move) * Math.min(1, dt * 10);
    const m = this.move;
    if (m > 0.05 && this.emote) this.emote = null;
    this.phase += dt * (5 + m * 4) * Math.min(1, m * 1.5 + 0.0001);
    const swing = Math.sin(this.phase) * 0.75 * Math.min(1, m);
    const t = performance.now() / 1000;
    let bob = Math.abs(Math.sin(this.phase)) * 0.06 * Math.min(1, m) + Math.sin(t * 2) * 0.012 * (1 - Math.min(1, m));
    let ry = 0, rz = 0, sit = 0;
    const [L, R] = this.arms, [LL, RL] = this.legs;
    L.rotation.set(swing, 0, -0.08); R.rotation.set(-swing, 0, 0.08);
    LL.rotation.set(-swing, 0, 0); RL.rotation.set(swing, 0, 0);
    this.head.rotation.set(0, 0, 0);
    this.torso.rotation.set(m * 0.08, 0, 0);
    if (this.emote) {
      this.emoteT += dt;
      const e = this.emote, k = this.emoteT;
      if (k > EMOTES[e]) this.emote = null;
      else if (e === "wave") { R.rotation.set(0, 0, 2.6 + Math.sin(k * 14) * 0.35); }
      else if (e === "cheer") { L.rotation.set(0, 0, -2.7); R.rotation.set(0, 0, 2.7); bob += Math.abs(Math.sin(k * 9)) * 0.25; }
      else if (e === "dance") {
        bob += Math.abs(Math.sin(k * 8)) * 0.12; ry = Math.sin(k * 4) * 0.6; rz = Math.sin(k * 8) * 0.08;
        L.rotation.set(0, 0, -1.4 - Math.sin(k * 8) * 0.9); R.rotation.set(0, 0, 1.4 - Math.sin(k * 8) * 0.9);
        LL.rotation.x = Math.max(0, Math.sin(k * 8)) * -0.6; RL.rotation.x = Math.max(0, -Math.sin(k * 8)) * -0.6;
      } else if (e === "laugh") { this.torso.rotation.x = -0.25 + Math.sin(k * 26) * 0.06; this.head.rotation.x = -0.3; L.rotation.set(0.6, 0, -0.5); R.rotation.set(0.6, 0, 0.5); }
      else if (e === "gg") { L.rotation.set(-2.9, 0, 0); R.rotation.set(-2.9, 0, 0); bob += Math.abs(Math.sin(k * 6)) * 0.08; }
      else if (e === "jump") { bob += Math.sin(Math.min(1, k / 0.9) * Math.PI) * 0.9; L.rotation.set(0, 0, -2.2); R.rotation.set(0, 0, 2.2); }
      else if (e === "point") { R.rotation.set(-1.55, 0, 0); this.head.rotation.x = 0.05; }
      else if (e === "sit") { sit = 1; }
    }
    if (sit) {
      LL.rotation.set(-1.45, 0, 0.08); RL.rotation.set(-1.45, 0, -0.08);
      L.rotation.set(-0.5, 0, -0.1); R.rotation.set(-0.5, 0, 0.1);
      this.rig.position.y = -0.42 + hop;
    } else this.rig.position.y = bob + hop;
    this.rig.rotation.set(0, ry, rz);
    // talking ring and name tag
    this.ring.material.opacity = Math.min(0.9, this.speaking * 1.6);
    const s = 1 + this.speaking * 0.25;
    this.ring.scale.set(s, s, s);
    this.drawTag();
    if (this.bubble && performance.now() > this.bubbleUntil) {
      this.group.remove(this.bubble); this.bubble.material.map.dispose(); this.bubble.material.dispose(); this.bubble = null;
    }
  }

  dispose() {
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.isSprite && o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      if (o.userData.ownMat) { o.userData.ownMat.map.dispose(); o.userData.ownMat.dispose(); }
    });
  }
}
