// ACE board games in 3D: the shared table. The board games (landlord, snakes, crown, dice) can show their live game as
// a 3D table instead of the flat board. hook.js loads this only when someone switches 3D on; it hands over every room
// state the 2D page already renders, and the game's adapter (./<game>.js) builds its board and moves its pieces.
//
// The look is the ACE Senseless / Hangout one: chunky bevelled shapes (propkit.js), matte plastic and wood, the lamp's
// light baked into the vertices of everything that stands still (court/bake.js), blocky people as counters
// (hangout/avatar.js). Live lights are only a soft sky and one key light for the things that move.
//
//   const view = await mount({ root, game, base });   view.update(s, api);   view.show(on);   view.dispose();
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { propKit } from "../../party/senseless/propkit.js?v=20261224p";
import { makeBaker, withBake, fixNormals } from "../../party/court/bake.js?v=20261223b";
import { Avatar, cleanLook, STYLES, SKIN_COLORS } from "../../hangout/avatar.js?v=20261209d";

const K = propKit(THREE);
const MOBILE = matchMedia("(pointer: coarse)").matches;
let HQ = false;                       // localStorage "ace-3d-hq" = "1" keeps full resolution (for screenshots)
try { HQ = localStorage.getItem("ace-3d-hq") === "1"; } catch (e) { /* ignore */ }
const SEAT_COLORS = ["#ff4655", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#ec4899", "#14b8a6", "#eab308", "#64748b"];
export const seatColor = i => (window.AceFX && AceFX.color ? AceFX.color(i) : SEAT_COLORS[i % SEAT_COLORS.length]);
const hash = s => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

// ---- materials ---------------------------------------------------------------------------------------------------------
const mats = new Map();
/** A matte material for things that move (lit by the live lights). */
export function mat(color, o = {}) {
  const key = "m" + color + JSON.stringify(o);
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0, ...o }));
  return mats.get(key);
}
/** A matte material for still things: lit by the bake (only for meshes that go through T.still()). */
export function bmat(color, o = {}) {
  const key = "b" + color + JSON.stringify(o, (k, v) => (v && v.isTexture ? v.uuid : v));
  if (!mats.has(key)) mats.set(key, withBake(new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, ...o })));
  return mats.get(key);
}

/** A canvas texture with a draw callback (sRGB, mipmapped). */
export function canvasTex(w, h, draw) { return K.canvasTex(w, h, draw); }

const blobTex = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, "rgba(0,0,0,.5)"); r.addColorStop(0.6, "rgba(0,0,0,.22)"); r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); return t;
})();
/** A soft round contact shadow (a flat plane), size in units. */
export function blob(size = 1, opacity = 1) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  return m;
}

/** A name pill drawn on a canvas, as a sprite that keeps its size on screen. */
export function label(text, color = "#8b7bff") {
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  const font = "700 44px Rajdhani, 'Segoe UI', Arial, sans-serif";
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 64, h = 68;
  c.width = w; c.height = h;
  g.font = font;
  g.fillStyle = "rgba(20,18,26,.88)";
  g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 30); g.fill();
  g.fillStyle = color; g.beginPath(); g.arc(30, h / 2, 10, 0, 7); g.fill();
  g.fillStyle = "#f4f1ea"; g.textBaseline = "middle"; g.fillText(text, 48, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, sizeAttenuation: false }));
  s.renderOrder = 20;
  s.userData.aspect = w / h;
  s.scale.set(0.034 * w / h, 0.034, 1);
  s.center.set(0.5, 0);
  return s;
}

// ---- a die: rounded ivory cube with sunk pips; rolls along bounces and lands on the value it's given ---------------------
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
// face value -> outward normal (opposite faces add up to 7)
const FACE = { 1: [0, 1, 0], 6: [0, -1, 0], 2: [1, 0, 0], 5: [-1, 0, 0], 3: [0, 0, 1], 4: [0, 0, -1] };
let dieGeo = null;
function dieGeos() {
  if (dieGeo) return dieGeo;
  const body = K.rbox(1, 1, 1, 0.16, 3, 1);
  const parts = [];
  for (const [v, n] of Object.entries(FACE)) {
    const N = new THREE.Vector3(...n);
    const a = Math.abs(N.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const b = new THREE.Vector3().crossVectors(N, a);
    for (const k of PIPS[v]) {
      const col = (k - 1) % 3 - 1, row = Math.floor((k - 1) / 3) - 1;
      const p = N.clone().multiplyScalar(0.492).addScaledVector(a, row * 0.27).addScaledVector(b, col * 0.27);
      const g = new THREE.SphereGeometry(v === "1" ? 0.11 : 0.085, 12, 6);
      g.scale(1, 1, 0.32);
      const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), N, Math.abs(N.y) > 0.5 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
      m.setPosition(p);
      parts.push([g, m]);
    }
  }
  dieGeo = { body, pips: K.merge(parts) };
  return dieGeo;
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _m3 = new THREE.Matrix3();
export class Die {
  constructor({ size = 0.7, color = "#f3ede0", pip = "#2a2230", one = "#c92a3a" } = {}) {
    const g = dieGeos();
    this.size = size;
    this.group = new THREE.Group();
    this.spin = new THREE.Group();
    this.group.add(this.spin);
    const bodyM = mat(color, { roughness: 0.55 });
    this.body = new THREE.Mesh(g.body, bodyM);
    this.pips = new THREE.Mesh(g.pips, mat(pip, { roughness: 0.8 }));
    this.spin.add(this.body, this.pips);
    this.spin.scale.setScalar(size);
    this.shadow = blob(size * 1.9, 0.9);
    this.group.add(this.shadow);
    this.floor = 0;
    this.value = 1;
    this.anim = null;
    this.restQ = new THREE.Quaternion();
    this.set(1, 0, new THREE.Vector3());
  }
  static faceUp(v, yaw = 0) {
    const n = new THREE.Vector3(...FACE[v] || FACE[1]);
    const q = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0));
    return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
  }
  /** The die's half height for its current turn (so a corner never sinks into the table). */
  lift() {
    const e = _m3.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(this.spin.quaternion)).elements;
    return 0.5 * this.size * (Math.abs(e[1]) + Math.abs(e[4]) + Math.abs(e[7]));
  }
  /** Show value v straight away, at rest at position p (y = the surface). */
  set(v, yaw = 0, p = null) {
    this.value = v;
    this.anim = null;
    this.restQ.copy(Die.faceUp(v, yaw));
    this.spin.quaternion.copy(this.restQ);
    if (p) { this.group.position.copy(p); this.floor = p.y; }
    this.spin.position.y = this.lift();
    this.shadow.position.y = 0.004;
  }
  /** Throw from `from` to `to` (both on the surface), landing on v. dur in seconds. */
  roll(v, from, to, { dur = 1.15, delay = 0, yaw = Math.random() * 6.28, height = 1.6 } = {}) {
    this.value = v;
    const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).normalize();
    if (axis.lengthSq() < 0.01) axis.set(1, 0, 0);
    this.anim = { t: -delay, dur, from: from.clone(), to: to.clone(), axis, turns: 2.2 + Math.random() * 1.4, height, target: Die.faceUp(v, yaw) };
    this.floor = to.y;
    if (delay <= 0) this.group.position.copy(from);
  }
  /** Slide (no tumble) to a new resting spot, keeping the face. */
  slide(to, dur = 0.45) {
    this.anim = { t: 0, dur, from: this.group.position.clone(), to: to.clone(), slide: true, target: this.restQ.clone() };
  }
  get busy() { return !!this.anim; }
  /** The value on top right now (for tests). */
  top() {
    let best = 1, by = -2;
    for (const [v, n] of Object.entries(FACE)) { const y = _v.set(...n).applyQuaternion(this.spin.quaternion).y; if (y > by) { by = y; best = +v; } }
    return best;
  }
  update(dt) {
    const a = this.anim;
    if (!a) return false;
    a.t += dt;
    if (a.t < 0) return true;
    const t = Math.min(1, a.t / a.dur);
    if (a.slide) {
      const k = ease(t);
      this.group.position.lerpVectors(a.from, a.to, k);
      this.spin.position.y = this.lift();
    } else {
      // ground track: fast at first, slowing down
      const k = 1 - (1 - t) ** 2.2;
      this.group.position.lerpVectors(a.from, a.to, k);
      // bounces: falls from the throw height, then two smaller hops
      const B = [[0, 0.34, 1], [0.34, 0.62, 0.32], [0.62, 0.82, 0.1], [0.82, 1, 0.025]];
      let h = 0;
      for (const [t0, t1, hh] of B) if (t >= t0 && t <= t1) {
        const u = (t - t0) / (t1 - t0);
        h = t0 === 0 ? a.height * (1 - u * u) : 4 * hh * a.height * u * (1 - u);
      }
      // tumble that unwinds into the target face: always lands exactly on the server's value
      const spinLeft = (1 - Math.min(1, t / 0.92)) ** 1.6;
      _q.setFromAxisAngle(a.axis, spinLeft * a.turns * Math.PI * 2);
      this.spin.quaternion.copy(a.target).premultiply(_q);
      this.spin.position.y = this.lift() + h;
      this.shadow.material.opacity = 0.9 / (1 + h * 1.2);
      this.shadow.scale.setScalar(1 + h * 0.3);
    }
    if (t >= 1) {
      this.restQ.copy(a.target);
      this.spin.quaternion.copy(a.target);
      this.group.position.copy(a.to);
      this.spin.position.y = this.lift();
      this.shadow.material.opacity = 0.9; this.shadow.scale.setScalar(1);
      this.anim = null;
      if (!a.slide && this.onLand) this.onLand();
    }
    return true;
  }
}

// ---- a counter: a blocky ACE person, small, that hops from spot to spot ----------------------------------------------------
const SKINS = SKIN_COLORS.slice(0, 6);
export class Token {
  constructor({ name = "", seat = 0, scale = 0.42 }) {
    const h = hash(name + "|" + seat);
    const look = cleanLook({ body: seatColor(seat), accent: ["#2d3a4f", "#f4f1ea", "#3b3b3b", "#c89b3c"][h % 4], skin: SKINS[(h >>> 3) % SKINS.length],
      style: STYLES[(h >>> 6) % STYLES.length].id, hat: "none", face: ["smile", "grin", "natural", "cool"][(h >>> 9) % 4] });
    this.av = new Avatar(look, "");
    this.av.tag.visible = false;
    this.av.ring.visible = false;
    this.group = new THREE.Group();
    this.group.add(this.av.group);
    this.av.group.scale.setScalar(scale);
    this.scale = scale;
    this.name = name; this.seat = seat;
    // a round base in the player's colour, like a game piece, so counters read from above
    const base = new THREE.Mesh(K.cyl(0.36, 0.07, 28, 0.02).translate(0, 0.035, 0), mat(seatColor(seat), { roughness: 0.6 }));
    base.scale.setScalar(scale / 0.6);
    this.group.add(base);
    this.base = base;
    this.tag = label(name || "?", seatColor(seat));
    this.tag.position.y = 1.72 * scale + 0.18;
    this.tag.visible = false;
    this.group.add(this.tag);
    this.queue = [];
    this.cur = null;
    this.hop = 0; this.moving = 0;
    this.face = 0; this.wantFace = 0;
  }
  setName(name) {
    if (name === this.name) return;
    this.name = name;
    this.group.remove(this.tag);
    this.tag.material.map.dispose();
    const y = this.tag.position.y, vis = this.tag.visible;
    this.tag = label(name || "?", seatColor(this.seat));
    this.tag.position.y = y; this.tag.visible = vis;
    this.group.add(this.tag);
  }
  /** Stand at p now (cancels moves). */
  place(p, face) {
    this.queue = []; this.cur = null;
    this.group.position.copy(p);
    if (face != null) this.face = this.wantFace = face;
  }
  /** Queue a hop to p. kind: "hop" (one square), "walk" (no hop), "jump" (big arc), "slide" (glide, for a snake). */
  to(p, { kind = "hop", dur = null, path = null } = {}) {
    this.queue.push({ p: p.clone(), kind, dur: dur ?? (kind === "jump" ? 0.75 : kind === "slide" ? 0.9 : kind === "climb" ? 0.8 : 0.2), path });
  }
  get busy() { return !!this.cur || this.queue.length > 0; }
  /** A promise that resolves when every queued move is done. */
  done() { return new Promise(res => { const w = () => (this.busy ? setTimeout(w, 40) : res()); w(); }); }
  update(dt) {
    if (!this.cur && this.queue.length) {
      const c = this.queue.shift();
      c.from = this.group.position.clone(); c.t = 0;
      const d = _v.subVectors(c.p, c.from);
      if (d.x * d.x + d.z * d.z > 1e-4) this.wantFace = Math.atan2(d.x, d.z);
      if (c.kind === "climb" || c.kind === "slide") this.wantFace = Math.atan2(d.x, d.z);
      this.cur = c;
    }
    let moving = 0, hop = 0;
    const c = this.cur;
    if (c) {
      c.t += dt;
      const t = Math.min(1, c.t / c.dur);
      if (c.path && c.path.length > 1) {
        // follow a polyline (a ladder or a snake's body)
        const f = (c.kind === "slide" ? ease(t) : t) * (c.path.length - 1);
        const i = Math.min(c.path.length - 2, Math.floor(f)), u = f - i;
        this.group.position.lerpVectors(c.path[i], c.path[i + 1], u);
        const d = _v.subVectors(c.path[i + 1], c.path[i]);
        if (d.x * d.x + d.z * d.z > 1e-5) this.wantFace = Math.atan2(d.x, d.z);
        if (c.kind === "climb") hop = Math.abs(Math.sin(f * Math.PI * 1.5)) * 0.08;
        moving = c.kind === "climb" ? 1 : 0.2;
      } else {
        const k = c.kind === "walk" ? t : ease(t);
        this.group.position.lerpVectors(c.from, c.p, k);
        const H = c.kind === "jump" ? 1.6 : c.kind === "hop" ? 0.28 : 0;
        hop = 4 * H * t * (1 - t);
        moving = c.kind === "walk" ? 1 : 0.6;
      }
      if (t >= 1) { this.group.position.copy(c.p); this.cur = null; }
    }
    let df = this.wantFace - this.face; df = Math.atan2(Math.sin(df), Math.cos(df));
    this.face += df * Math.min(1, dt * 10);
    this.av.group.rotation.y = this.face;
    this.av.update(dt, moving, hop / this.scale, { air: hop > 0.02 });
    this.av.group.position.y = 0.07 * this.scale / 0.6;
    this.av.rig.position.y = hop / this.scale + this.av.sitLift(0);
    this.base.position.y = hop * 0.999;
    return !!c;
  }
  dispose() { this.tag.material.map.dispose(); this.av.dispose && this.av.dispose(); }
}

// ---- the camera: orbit + zoom by mouse/touch, gentle follow of whatever the game points at --------------------------------
class OrbitCam {
  constructor(camera, el, onUse) {
    this.camera = camera; this.el = el; this.onUse = onUse;
    this.home = { target: new THREE.Vector3(), theta: 0, phi: 0.8, fit: [10, 10], zoom: 1 };
    this.target = new THREE.Vector3(); this.theta = 0; this.phi = 0.8; this.r = 16;
    this.want = { target: new THREE.Vector3(), theta: 0, phi: 0.8, zoom: 1 };
    this.userAt = -1e9; this.userZoom = 1;
    this.focus = null; this.focusK = 0;
    this.limits = { phi: [0.18, 1.32], zoom: [0.45, 1.7] };
    this.aspect = 1;
    const ptrs = new Map();
    let pinch = 0, moved = 0;
    el.addEventListener("pointerdown", e => {
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture(e.pointerId);
      moved = 0;
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    el.addEventListener("pointermove", e => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (ptrs.size === 1 && moved > 4) {
        this.grab();
        this.want.theta -= dx * 0.0085;
        this.want.phi = clamp(this.want.phi - dy * 0.0065, ...this.limits.phi);
      } else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0) { this.grab(); this.userZoom = clamp(this.userZoom * pinch / d, ...this.limits.zoom); }
        pinch = d;
      }
    });
    const up = e => {
      const was = ptrs.has(e.pointerId);
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = 0;
      if (was && moved < 6 && ptrs.size === 0 && this.onTap) this.onTap(e);
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", e => { ptrs.delete(e.pointerId); pinch = 0; });
    el.addEventListener("wheel", e => {
      e.preventDefault();
      this.grab();
      this.userZoom = clamp(this.userZoom * Math.exp(e.deltaY * 0.0012), ...this.limits.zoom);
    }, { passive: false });
    el.addEventListener("dblclick", () => this.reset());
  }
  grab() { this.userAt = performance.now(); this.onUse && this.onUse(); }
  get userActive() { return performance.now() - this.userAt < 7000; }
  reset() {
    this.userAt = -1e9; this.userZoom = 1;
    this.want.theta = this.home.theta; this.want.phi = this.home.phi;
  }
  setHome(h) {
    Object.assign(this.home, h);
    if (h.box) this.home.target = new THREE.Vector3((h.box[0] + h.box[2]) / 2, 0, (h.box[1] + h.box[3]) / 2);
    else if (h.target) this.home.target = h.target.clone();
    if (!this.started) {
      this.started = true;
      this.target.copy(this.home.target); this.want.target.copy(this.home.target);
      this.theta = this.want.theta = this.home.theta; this.phi = this.want.phi = this.home.phi;
      this.r = this.fitR();
    }
  }
  /** Distance that fits the home box on screen at the home angle (corners projected, so the near edge counts more).
   *  home.fit = [w, d] around home.target, or home.box = [x0, z0, x1, z1]; home.fitH = how tall things stand. */
  fitR() {
    const h = this.home, key = [this.aspect, h.phi, h.theta, h.fit, h.box, h.fitH, h.target.x, h.target.z].join("|");
    if (key === this.fitKey) return this.fitVal * (h.zoom || 1);
    const box = h.box || [h.target.x - h.fit[0] / 2, h.target.z - h.fit[1] / 2, h.target.x + h.fit[0] / 2, h.target.z + h.fit[1] / 2];
    const c = this.probe || (this.probe = new THREE.PerspectiveCamera());
    c.fov = this.camera.fov; c.aspect = this.aspect; c.near = 0.1; c.far = 500; c.updateProjectionMatrix();
    const t = h.target, pts = [];
    for (const x of [box[0], box[2]]) for (const z of [box[1], box[3]]) for (const y of [0, h.fitH ?? 0.6]) pts.push(new THREE.Vector3(x, y, z));
    const fits = r => {
      const sp = Math.sin(h.phi);
      c.position.set(t.x + r * sp * Math.sin(h.theta), t.y + r * Math.cos(h.phi), t.z + r * sp * Math.cos(h.theta));
      c.lookAt(t); c.updateMatrixWorld();
      return pts.every(p => { const q = p.clone().project(c); return Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95 && q.z < 1; });
    };
    let lo = 1, hi = 300;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    this.fitKey = key; this.fitVal = hi;
    return hi * (h.zoom || 1);
  }
  /** Look a little towards p (weight 0..1, 0 = home). zoom < 1 moves in. */
  follow(p, k = 0.35, zoom = 0.85) { this.focus = p || null; this.focusK = p ? k : 0; this.focusZoom = zoom; }
  update(dt) {
    const want = this.want.target.copy(this.home.target);
    let z = 1;
    if (this.focus && !this.userActive) { want.lerp(this.focus, this.focusK); z = this.focusZoom; }
    if (!this.userActive && performance.now() - this.userAt > 7000 && this.userAt > 0) {
      // drift back towards the home angle after someone has looked around
      this.want.theta += (this.home.theta - this.want.theta) * Math.min(1, dt * 0.6);
      this.want.phi += (this.home.phi - this.want.phi) * Math.min(1, dt * 0.6);
    }
    const k = Math.min(1, dt * 3.2), kt = Math.min(1, dt * 1.6);
    this.target.lerp(want, kt);
    this.theta += (this.want.theta - this.theta) * Math.min(1, dt * 9);
    this.phi += (this.want.phi - this.phi) * Math.min(1, dt * 9);
    const r = this.fitR() * z * this.userZoom;
    this.r += (r - this.r) * k;
    const sp = Math.sin(this.phi);
    this.camera.position.set(this.target.x + this.r * sp * Math.sin(this.theta), this.target.y + this.r * Math.cos(this.phi), this.target.z + this.r * sp * Math.cos(this.theta));
    this.camera.lookAt(this.target);
  }
}

// ---- mount ---------------------------------------------------------------------------------------------------------------
export async function mount({ root, game, base }) {
  const canvas = document.createElement("canvas");
  canvas.className = "t3d-canvas";
  root.appendChild(canvas);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: "high-performance", alpha: false });
  } catch (e) {
    canvas.remove();
    throw new Error("nogl");
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#17120e");
  scene.fog = new THREE.Fog("#17120e", 26, 60);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
  const hemi = new THREE.HemisphereLight("#ffe9cf", "#3a2818", 1.15);
  const keyL = new THREE.DirectionalLight("#ffe2bd", 1.6);
  keyL.position.set(2.5, 12, 4);
  scene.add(hemi, keyL, keyL.target);

  let kick = 1;                                // seconds of full-rate drawing still owed (moves, camera)
  const cam = new OrbitCam(camera, canvas, () => { kick = Math.max(kick, 1.5); });

  // ---- the room: a big wooden table under a hanging lamp (all baked) ----
  const stillList = [];
  const occluders = [];
  const still = (mesh, occlude = false) => {
    stillList.push(mesh);
    if (occlude) {
      mesh.updateWorldMatrix(true, false);
      const b = new THREE.Box3().setFromObject(mesh);
      occluders.push({ min: b.min.toArray(), max: b.max.toArray() });
    }
    return mesh;
  };
  const roomG = new THREE.Group();
  scene.add(roomG);
  const woodTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = "#6b4426"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const y = (i / 26) * h;
      g.fillStyle = i % 2 ? "rgba(40,22,10,.08)" : "rgba(255,210,160,.03)";
      g.fillRect(0, y, w, h / 26);
    }
    g.strokeStyle = "rgba(30,16,6,.12)"; g.lineWidth = 1.5;
    for (let i = 0; i < 60; i++) { const y = Math.random() * h; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * .3, y + 6, w * .6, y - 6, w, y + 2); g.stroke(); }
  });
  woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;
  const TABLE = { w: 26, d: 20, y: 0 };
  const tableTop = new THREE.Mesh(K.boxUV(K.rbox(TABLE.w, 0.6, TABLE.d, 0.18, 3, 1.2).translate(0, -0.3, 0), 0.08), bmat("#ffffff", { map: woodTex, roughness: 0.8 }));
  roomG.add(still(tableTop, true));
  const floor = new THREE.Mesh(K.rbox(80, 0.2, 80, 0.05, 1, 4).translate(0, -7.1, 0), bmat("#2a1d14"));
  roomG.add(still(floor));
  // lamp: a wide matte shade with a warm bulb under it
  const LAMP = new THREE.Vector3(0, 13, 0);
  const shade = new THREE.Mesh(K.lathe([[0.4, 1.2], [0.5, 1.15], [2.2, 0.15], [2.3, 0]], 32), new THREE.MeshStandardMaterial({ color: "#2f4a3a", roughness: 0.7, side: THREE.DoubleSide, emissive: "#2f4a3a", emissiveIntensity: 0.15 }));
  shade.position.copy(LAMP);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 12), new THREE.MeshBasicMaterial({ color: "#ffe2a8" }));
  bulb.position.set(LAMP.x, LAMP.y + 0.25, LAMP.z);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 20, 6), mat("#1a1410"));
  cord.position.set(LAMP.x, LAMP.y + 11, LAMP.z);
  roomG.add(shade, bulb, cord);

  const baker = () => makeBaker({
    lights: [
      { p: [LAMP.x, LAMP.y - 0.4, LAMP.z], color: "#ffd9a6", k: 7.2, range: 34, r0: 6.5, down: 0.8 },
      { p: [-14, 7, 12], color: "#c9d6ff", k: 0.55, range: 30, r0: 10 },
      { p: [15, 6, -10], color: "#ffcf9e", k: 0.5, range: 30, r0: 10 },
    ],
    boxes: occluders,
    room: { min: [-40, -7, -40], max: [40, 30, 40] },
    sky: "#ffe7c8", ground: "#5a3a22", skyK: 0.2, groundK: 0.1,
  });
  function bakeAll(list = stillList) {
    const b = baker();
    for (const m of list) {
      if (!m.geometry) continue;
      fixNormals(m);
      b.bakeMesh(m);
    }
  }

  /** A round wooden dice dish with a felt bed, standing on the table at x, z (still; baked). Felt top is at y = 0.16. */
  function roundTray({ x = 0, z = 0, r = 1.6, felt = "#2d6a4f", wood = "#7a4a26" } = {}) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const rim = new THREE.Mesh(K.lathe([[r * 0.92, 0.14], [r * 0.94, 0.02], [r, 0], [r + 0.12, 0.06], [r + 0.16, 0.3], [r + 0.1, 0.42], [r - 0.02, 0.4], [r - 0.08, 0.2], [r * 0.9, 0.16]], 48), bmat(wood, { roughness: 0.7 }));
    const bed = new THREE.Mesh(K.cyl(r * 0.93, 0.16, 48, 0).translate(0, 0.08, 0), bmat(felt, { roughness: 0.95 }));
    g.add(still(rim), still(bed));
    scene.add(g);
    g.updateMatrixWorld(true);
    occluders.push({ min: [x - r - 0.1, 0, z - r - 0.1], max: [x + r + 0.1, 0.12, z + r + 0.1] });
    return g;
  }

  // ---- the game's adapter ----
  const T = {
    THREE, K, scene, camera, cam, renderer, mat, bmat, blob, label, canvasTex, Die, Token, seatColor, hash, TABLE, MOBILE,
    still, bake: bakeAll, roundTray,
    /** Add a box that blocks light in the bake: [x0, y0, z0], [x1, y1, z1]. */
    occluder(min, max) { occluders.push({ min, max }); },
    /** Ask for full-rate drawing for a while (something is moving). */
    wake(s = 1) { kick = Math.max(kick, s); },
    /** Objects the game wants taps on: pickables.push(mesh) with mesh.userData.pick = () => {...} */
    pickables: [],
    hover: null,
  };
  const mod = await import(`${base}${game}.js?v=20261223a`);
  const adapter = mod.create(T);
  bakeAll();

  // taps and hover on pickable things
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hitAt = e => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const live = T.pickables.filter(o => o.visible !== false && o.userData.pick && (!o.userData.can || o.userData.can()));
    const hit = ray.intersectObjects(live, true)[0];
    if (!hit) return null;
    let o = hit.object;
    while (o && !o.userData.pick) o = o.parent;
    return o;
  };
  cam.onTap = e => { const o = hitAt(e); if (o) { o.userData.pick(); kick = 1.5; } };
  if (!MOBILE) canvas.addEventListener("pointermove", e => {
    if (e.buttons) return;
    const o = hitAt(e);
    canvas.style.cursor = o ? "pointer" : "grab";
  });

  // ---- size, frame rate, auto resolution, pausing ----
  let W = 0, H = 0, dpr = Math.min(MOBILE ? 1.5 : 2, devicePixelRatio || 1), scale = 1;
  const resize = () => {
    const w = Math.max(1, root.clientWidth), h = Math.max(1, root.clientHeight);
    if (w === W && h === H) return;
    W = w; H = h;
    renderer.setPixelRatio(dpr * scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; cam.aspect = w / h;
    camera.updateProjectionMatrix();
    kick = Math.max(kick, 0.5);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  let on = true, raf = 0, last = performance.now(), acc = 0, slow = 0, fast = 0, lost = false;
  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault(); lost = true;
    const m = document.createElement("div");
    m.className = "t3d-msg";
    m.innerHTML = "<b>3D graphics stopped</b><span>Your browser reset its graphics. Switch to 2D, or reload the page (your seat is kept).</span>";
    root.appendChild(m);
  });
  function frame(now) {
    raf = 0;
    if (!on || lost || document.hidden) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    const busy = kick > 0;
    // 60 fps cap; 24 fps when nothing is moving (people still breathe)
    const minDt = busy ? 1 / 61 : 1 / 24;
    if (dt < minDt) return;
    last = now;
    kick = Math.max(0, kick - dt);
    resize();
    let moving = false;
    if (adapter.tick && adapter.tick(dt)) moving = true;
    if (moving) kick = Math.max(kick, 0.4);
    cam.update(dt);
    renderer.render(scene, camera);
    if (busy) {
      // auto resolution: drop the pixel count when frames get slow, bring it back when there's room
      if (dt > 1 / 40) { slow++; fast = 0; } else if (dt < 1 / 57) { fast++; slow = 0; }
      if (slow > 20 && scale > 0.55 && !HQ) { scale = Math.max(0.55, scale - 0.15); slow = 0; W = 0; }
      if (fast > 180 && scale < 1) { scale = Math.min(1, scale + 0.1); fast = 0; W = 0; }
    }
  }
  const go = () => { if (on && !raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener("visibilitychange", go);
  window.__t3d = { T, adapter, renderer, cam, scene };
  go();

  return {
    update(s, api) {
      if (!s || !api) return;
      window.__t3d.last = [s, api];
      try { adapter.update(s, api); } catch (e) { console.error("3D view:", e); }
      kick = Math.max(kick, 0.6);
    },
    show(v) { on = !!v; if (on) { kick = 1; W = 0; go(); } },
    dispose() { on = false; ro.disconnect(); renderer.dispose(); canvas.remove(); },
  };
}
