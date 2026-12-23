// ACE Senseless hand signals: the sign cam. While someone signs, a small framed close-up of them seen from the front
// shows on the left of your screen, with who it is and what the sign means. In a third-person game you mostly see
// people from behind (or your own big head is in the way), so this is what makes a sign readable from any angle.
// It also shows your OWN signs while you make them, which you'd otherwise only ever see from behind.
// Drawn with the game's own renderer into a scissored corner after the main frame (no second WebGL context).
import { drawIcon } from "./icons.js?v=20261223s";

const W = 200, H = 236;            // CSS pixels of the picture
const HOLD = 0.6;                  // seconds the picture stays after the sign ends
const FOV = 30;

export class SignCam {
  constructor({ THREE, renderer, scene, hud, rig, hideDuring }) {
    this.T = THREE; this.renderer = renderer; this.scene = scene; this.rig = rig; this.hideDuring = hideDuring || (() => []);
    this.cam = new THREE.PerspectiveCamera(FOV, W / H, 0.5, 30);
    this.cur = null;               // { id, g, name, color, mine, t, life }
    this.fade = 0;
    this.pos = null; this.look = null;
    this.el = document.createElement("div");
    this.el.className = "sig-cam";
    this.el.innerHTML = `<div class="sig-cam-pic"></div><div class="sig-cam-cap"><canvas width="64" height="64"></canvas><span><small></small><b></b></span></div>`;
    this.pic = this.el.querySelector(".sig-cam-pic");
    this.icon = this.el.querySelector("canvas");
    this.who = this.el.querySelector("small");
    this.what = this.el.querySelector("b");
    hud.prepend(this.el);
  }

  /** Someone (or me) started a sign. */
  show(id, g, { name, color, mine, at }) {
    const same = this.cur && this.cur.id === id;
    this.cur = { id, g, t: 0, life: g.dur + HOLD, mine, at: g.aim && at ? at : null };
    if (!same) { this.pos = null; }           // jump the camera to a new person, glide within one person's signs
    this.el.style.setProperty("--c", color);
    this.who.textContent = mine ? "You're signing" : name;
    this.what.textContent = g.label;
    const c = this.icon.getContext("2d"); c.clearRect(0, 0, 64, 64); drawIcon(c, g.icon, 2, 2, 60, g.color || "#fff");
    this.el.classList.remove("pop"); void this.el.offsetWidth; this.el.classList.add("pop", "on");
  }

  update(dt) {
    const c = this.cur;
    if (c) { c.t += dt; if (c.t > c.life) { this.cur = null; } }
    const want = this.cur ? 1 : 0;
    this.fade += (want - this.fade) * Math.min(1, dt * 12);
    if (!this.cur && this.fade < 0.03) { this.el.classList.remove("on"); this.fade = 0; }
    if (!this.cur) return;
    const rig = this.rig(this.cur.id);
    this.ready = !!(rig && rig.group);
    if (!this.ready) return;                                       // their character is still loading: wait, keep the caption
    // in front of the chest, a little to one side so arms pointing at you still show their length
    const T = this.T, torso = rig.bones?.torso || rig.group;
    rig.group.updateMatrixWorld(true);
    const base = new T.Vector3(); rig.group.getWorldPosition(base);
    const fwd = new T.Vector3(0, 0, 1).applyQuaternion(torso.getWorldQuaternion(new T.Quaternion()));
    fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1); fwd.normalize();
    const side = new T.Vector3(fwd.z, 0, -fwd.x);                  // the character's left
    // frame the head and whichever hands are out: that's where the sign is
    const pts = [];
    const head = rig.bones?.head; const hp = new T.Vector3();
    if (head) head.getWorldPosition(hp); else hp.copy(base).add(new T.Vector3(0, 1.3, 0));
    pts.push(hp.clone().add(new T.Vector3(0, 0.1, 0)));
    let handSide = 0;
    for (const b of ["arm-right", "arm-left"]) {
      const h = rig.bones?.[b]?.children.find(c => c.name === "sig-hand");
      if (h && h.visible) {
        const v = h.getWorldPosition(new T.Vector3()); pts.push(v); handSide += v.clone().sub(base).dot(side);
        if (h.userData.tipObj) pts.push(h.userData.tipObj.getWorldPosition(new T.Vector3()));   // fingertips too (pointing)
      }
    }
    const mid = new T.Vector3(); pts.forEach(v => mid.add(v)); mid.multiplyScalar(1 / pts.length);
    mid.lerp(hp, 0.25);                                              // stay mostly on the hands, keep the face in
    let spread = 0.75; for (const v of pts) spread = Math.max(spread, v.distanceTo(mid) + 0.55);
    const half = Math.atan(Math.tan(FOV * Math.PI / 360) * (W / H));  // the narrow (horizontal) half angle
    const D = Math.max(2.6, Math.min(5, spread / Math.tan(half)));
    // straight on, turned a little toward the hand in use so its fingers aren't edge-on
    const turn = Math.max(-0.35, Math.min(0.35, handSide * 0.4));
    let dir = fwd.clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn));
    // pointing: film from the side of the arm (a finger pointed straight at the camera is just a fist)
    const at = this.cur.at;
    if (at) {
      const a = new T.Vector3(at[0] - base.x, 0, at[2] - base.z);
      if (a.lengthSq() > 0.04) {
        a.normalize();
        const rot = (k) => new T.Vector3(a.x * Math.cos(k) - a.z * Math.sin(k), 0, a.x * Math.sin(k) + a.z * Math.cos(k));
        const p1 = rot(1.2), p2 = rot(-1.2);
        dir = p1.dot(fwd) > p2.dot(fwd) ? p1 : p2;
      }
    }
    const pos = mid.clone().addScaledVector(dir, D).add(new T.Vector3(0, 0.25, 0));
    const look = mid;
    if (!this.pos) { this.pos = pos; this.look = look; }
    else { const k = Math.min(1, dt * 8); this.pos.lerp(pos, k); this.look.lerp(look, k); }
    this.cam.position.copy(this.pos); this.cam.lookAt(this.look);
    // anything between the camera and the signer (a wall behind me, someone standing there) is clipped away
    const dist = this.pos.distanceTo(this.look);
    this.cam.near = Math.max(0.3, dist - 1.4);
    this.cam.far = dist + 7;                                         // only the room around them: cheap to draw
    this.cam.updateProjectionMatrix();
  }

  /** Called by the game right after its own frame is on screen. */
  render() {
    if (!this.cur || !this.renderer || !this.ready || !this.pos) return;
    const r = this.renderer, canvas = r.domElement;
    const box = this.pic.getBoundingClientRect(), cv = canvas.getBoundingClientRect();
    if (!box.width || !cv.width) return;
    const x = box.left - cv.left, y = cv.bottom - box.bottom;
    if (x + box.width < 0 || y + box.height < 0 || x > cv.width || y > cv.height) return;
    const rig = this.rig(this.cur.id);
    const T = this.T;
    // what must not show in the picture (badges above heads, marks drawn on top of everything, first-person hands)
    const hidden = this.hideDuring().filter(o => o && o.visible);
    hidden.forEach(o => { o.visible = false; });
    const wasHidden = rig && rig.group.visible === false;          // first person: my own character is hidden
    if (wasHidden) rig.group.visible = true;
    const vp = r.getViewport(new T.Vector4()), sc = r.getScissor(new T.Vector4()), st = r.getScissorTest();
    const sh = r.shadowMap.autoUpdate;                              // the main frame already drew this frame's shadows
    const ac = r.autoClear, exp = r.toneMappingExposure, cc = r.getClearColor(new T.Color()), ca = r.getClearAlpha();
    const target = r.getRenderTarget();
    try {
      r.setRenderTarget(null);
      r.setViewport(x, y, box.width, box.height);
      r.setScissor(x, y, box.width, box.height);
      r.setScissorTest(true);
      r.setClearColor(0x15121f, 1);
      r.clear(true, true, false);
      r.autoClear = false; r.shadowMap.autoUpdate = false;
      r.toneMappingExposure = exp * 1.35;                           // a touch brighter: it's a close-up, faces should read
      this.cam.aspect = box.width / box.height; this.cam.updateProjectionMatrix();
      r.render(this.scene, this.cam);
    } finally {
      r.autoClear = ac; r.toneMappingExposure = exp; r.shadowMap.autoUpdate = sh;
      r.setClearColor(cc, ca);
      r.setScissorTest(st); r.setScissor(sc); r.setViewport(vp);
      r.setRenderTarget(target);
      if (wasHidden) rig.group.visible = false;
      hidden.forEach(o => { o.visible = true; });
    }
  }

  get showing() { return this.cur ? { id: this.cur.id, g: this.cur.g.id } : null; }

  destroy() { this.el.remove(); this.cur = null; }
}

export const CAM_SIZE = { W, H };
