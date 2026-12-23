// ACE Senseless hand signals: everything a player can say without words.
//
//  - Hand signals (Q wheel, 1-9 for counts): the signer's character really makes the sign, with cartoon hands and
//    fingers, a picture of it over their head for a moment, and a light trail for shapes drawn in the air. Seen by
//    the deaf and the mute; sounds made with the body (knock, stomp, snap, clap) are heard by the blind and the mute.
//  - Pings and marks (F, hold F to leave a mark): a beam and ring where you point, an arrow at the screen edge when
//    it's off screen, and the signer's character points at it. Sight only.
//  - Taps, nudges and leading by the hand (G): only the one player you touch gets it, and only within 2.5 m. They feel
//    it (phone vibration, gamepad rumble), hear it on the shoulder you tapped (not the deaf), and see a flash on that
//    side of the screen (not the blind).
//  - For the deaf: soft directional edge flashes for anything aimed at them, and attention signals (Hey, Help,
//    Danger) light the screen edge toward whoever made them.
// The rule: a player only gets what their senses allow. The server strips what a role can't get (SPEC.md section 3);
// this module checks again on the way in, so nothing slips through.
import { setThree, ensureHands, applyPose, aimDir, tipWorld, HANDS } from "./pose.js?v=20261223s";
import { GESTURES, BY_ID, weight } from "./gestures.js?v=20261223s";
import { Wheel } from "./wheel.js?v=20261223s";
import { EXTRA_SOUNDS, uiTick, say, feel, tapBeats } from "./sfx.js?v=20261223s";
import { drawIcon } from "./icons.js?v=20261223s";
import { SignCam } from "./signcam.js?v=20261223s";

export const ROLE_COLOR = { blind: "#f5a524", deaf: "#2bb3a3", mute: "#8b7bff" };   // same as the game's role colours
const ROLE_NAME = { blind: "Blind", deaf: "Deaf", mute: "Mute" };
const TAP_RANGE = 2.5;            // metres, same as the server's check
const TAP_GAP = 0.42;             // seconds: taps closer than this are one message ("tap tap" = 2)
const HOLD = 0.5;                 // seconds: holding G this long starts leading, holding F leaves a mark
const PING_LIFE = 6, MARK_LIFE = 60, MAX_MARKS = 2;
const TAP_MEANING = { 1: "Yes / go", 2: "No / stop", 3: "Danger", 4: "Come to me" };
const PREFS_KEY = "senseless-signals";

// Signs made by the body that aren't on the wheel: reaching out to touch someone.
const REACH = { id: "reach", label: "Tap", dur: 0.75, aim: true, internal: true,
  pose: (t, c) => ({ R: { d: c.aim || [10, 0], p: "down", f: HANDS.flat }, head: c.look }) };
const LEAD = { id: "lead", label: "Leading", dur: 1.1, aim: true, internal: true,
  pose: (t, c) => ({ R: { d: c.aim || [10, -10], p: "in", f: HANDS.claw }, head: c.look }) };
const PING = { id: "ping", label: "Look", dur: 1.4, aim: true, internal: true,
  pose: (t, c) => ({ R: { d: c.aim || [0, 5], p: "down", f: HANDS.point }, head: c.look, torso: { pitch: -0.05 } }) };
const INTERNAL = { reach: REACH, lead: LEAD, ping: PING };
const gestureById = (id) => BY_ID[id] || INTERNAL[id] || null;

let O = null, T = null;
const S = {
  active: new Map(),     // player id -> { g, t, at }
  badges: new Map(),     // player id -> sprite
  marks: [],             // { id, from, at, kind, life, age, group }
  trail: null, trailPts: [],
  edge: [], flashEl: null, toastEl: null, logEl: null, hintEl: null,
  wheel: null,
  keys: {}, taps: 0, tapTo: null, tapTimer: 0, tapDir: null,
  leading: null, leadSend: 0, ledBy: null, ledSeen: 0, ledPulse: 0,
  lastF: 0, fDown: 0, gDown: 0, gHoldDone: false, fMark: null,
  pad: { lb: false, rb: false },
  sent: [], viewmodel: null, layer: null, prefs: { labels: true, calm: false }, listeners: [],
  clock: 0,
};

export const Signals = {
  init(opts) {
    O = opts; T = opts.THREE; setThree(T);
    try { Object.assign(S.prefs, JSON.parse(localStorage.getItem(PREFS_KEY) || "{}")); } catch (e) { /* defaults */ }
    // our extra sounds go into the engine's table (so they're positional, and ripples for the deaf)
    // (the game should hand us its SOUNDS table: importing sounds.js here could load a second copy under another ?v=)
    const addSounds = (tbl) => { if (tbl) for (const [k, f] of Object.entries(EXTRA_SOUNDS)) if (!tbl[k]) tbl[k] = f; };
    if (opts.SOUNDS) addSounds(opts.SOUNDS);
    else import("../sounds.js").then(m => addSounds(m.SOUNDS)).catch(() => {});
    buildHud();
    bindInput();
    if (!isBlind()) buildWorldBits();
    // the sign cam needs the game's renderer (and its post() call); the blind gets no pictures at all
    if (!isBlind() && O.renderer && S.prefs.cam !== false) {
      S.cam = new SignCam({ THREE: T, renderer: O.renderer, scene: O.scene, hud: S.camWrap, rig: (id) => O.rig && O.rig(id),
        hideDuring: () => {
          // badges, marks and name tags are drawn on top of everything: in a close-up they'd cover the hands
          const out = [...S.badges.values(), ...S.marks.map(m => m.group), S.viewmodel && S.viewmodel.root];
          for (const p of players()) { const r = O.rig && O.rig(p.id); if (r && r.group) r.group.traverse(o => { if (o.isSprite && o.name !== "sig-glow") out.push(o); }); }
          return out;
        } });
    }
    return Signals;
  },

  /** A signal from another player, already filtered by the server for my role. */
  receive(msg) {
    if (!O || !msg || msg.t !== "sig" || !msg.from || msg.from === O.myId) return;
    // belt and braces: never show a blind player anything, never play a deaf player anything
    const see = isBlind() ? null : msg.see, hear = isDeaf() ? null : msg.hear, felt = msg.feel && (!msg.feel.to || msg.feel.to === O.myId) ? msg.feel : null;   // the server drops "to" once it has picked who gets it
    const from = player(msg.from);
    if (msg.kind === "gesture" || msg.kind === "knock") {
      const g = gestureById(msg.g || see?.g);
      if (see && g) startGesture(msg.from, g, see.aim || msg.at);
      if (hear && hear.s) playBeats(hear.s, hear.beats || [0], from ? [from.x, (from.y || 0) + 1.2, from.z] : msg.at);
      if (msg.hear && msg.hear.ripple && isDeaf() && O.ripple) O.ripple(msg.hear.ripple, "");
      if (see && g && g.attention) attention(msg.from, g);
      // a sign from someone you can't see right now: a soft glow on the edge toward them (the sign cam shows what it was)
      else if (see && g && !g.internal && from) { const at = [from.x, 1.2, from.z]; if (!onScreen(screenDir(at))) flashToward(at, roleColor(msg.from), 1); }
      if (see && g && !g.internal) logLine(from, g);
    } else if (msg.kind === "ping" || msg.kind === "mark") {
      if (see && msg.at) {
        addMark({ from: msg.from, at: msg.at, kind: msg.kind, type: see.type || "look", key: see.key });
        startGesture(msg.from, PING, msg.at);
        if (isDeaf() || see.type === "danger") flashToward(msg.at, see.type === "danger" ? "#ff4d4d" : roleColor(msg.from), see.type === "danger" ? 2 : 1);
      }
      if (see && see.clear) clearMark(msg.from, see.key);
    } else if (msg.kind === "tap") {
      if (see && see.to) startGesture(msg.from, msg.feel?.lead || see.lead ? LEAD : REACH, posOf(see.to));
      if (felt) feltTouch(msg.from, felt);
    }
  },

  update(dt) {
    if (!O) return;
    dt = Math.min(0.1, dt || 0.016);
    S.clock += dt;
    pollPad();
    inputTick(dt);
    if (!isBlind()) {
      animateBodies(dt);
      updateMarks(dt);
      updateTrail(dt);
      updateEdges();
      updateViewmodel(dt);
      if (S.cam) S.cam.update(dt);
    }
    ledTick(dt);
  },

  /** The game calls this right after its frame is on screen: the sign cam draws its corner then. */
  post() { if (S.cam) S.cam.render(); },

  blocking() { return !!(S.wheel && S.wheel.open); },

  /** Take everything back out (the game calls this when it unmounts). */
  destroy() {
    for (const [t, f, o] of S.listeners) removeEventListener(t, f, o);
    S.listeners = [];
    for (const id of [...S.badges.keys()]) hideBadge(id);
    for (const m of [...S.marks]) dropMark(m);
    if (S.trail) { O.scene.remove(S.trail); S.trail.geometry.dispose(); S.trail.material.dispose(); S.trail = null; }
    if (S.viewmodel) { O.scene.remove(S.viewmodel.root); S.viewmodel = null; }
    for (const p of players()) {
      const rig = O.rig && O.rig(p.id);
      for (const b of ["arm-right", "arm-left"]) { const bone = rig?.bones?.[b]; const h = bone?.children.find(c => c.name === "sig-hand"); if (h) bone.remove(h); }
    }
    if (S.cam) { S.cam.destroy(); S.cam = null; }
    if (S.layer) S.layer.remove();
    S.active.clear(); S.trailPts = []; S.edge = []; S.leading = S.ledBy = null; S.taps = 0;
    O = null;
  },

  /** For the game's own buttons/tutorials: make my character sign something (same as picking it on the wheel). */
  sign(id) { const g = BY_ID[id]; if (g) sendGesture(g); },

  get gestures() { return GESTURES; },
  prefs: S.prefs,
  setPref(k, v) { S.prefs[k] = v; try { localStorage.setItem(PREFS_KEY, JSON.stringify(S.prefs)); } catch (e) { /* private mode */ } },
  /** Test hook: what's going on right now (no DOM or three.js objects). */
  state() {
    return { active: [...S.active].map(([id, a]) => ({ id, g: a.g.id, t: +a.t.toFixed(2) })), marks: S.marks.map(m => ({ from: m.from, kind: m.kind, type: m.type })),
      leading: S.leading, ledBy: S.ledBy, wheel: !!S.wheel?.open, sent: S.sent.slice(-20), cam: S.cam ? S.cam.showing : null };
  },
};
export default Signals;

// ---- helpers ------------------------------------------------------------------------------------------------------------
const isBlind = () => O.myRole === "blind";
const isDeaf = () => O.myRole === "deaf";
const players = () => (O.players && O.players()) || [];
const player = (id) => players().find(p => p.id === id) || null;
const me = () => players().find(p => p.me || p.id === O.myId) || null;
const posOf = (id) => { const p = player(id); return p ? [p.x, (p.y || 0) + 1, p.z] : null; };
const roleColor = (id) => ROLE_COLOR[player(id)?.role] || "#ffd43b";
const nameOf = (p) => (p && (p.name || ROLE_NAME[p.role])) || "Someone";
const now = () => performance.now() / 1000;
function playSound(name, at, opts) { if (O.sound && !isDeaf()) { try { O.sound(name, at, opts); } catch (e) { /* engine without that sound */ } } }

function send(msg) {
  // our own limit, under the server's 8 a second, so a held key never gets messages dropped
  const t = now();
  S.sent = S.sent.filter(x => t - x.t < 1);
  if (S.sent.length >= 6) return false;
  S.sent.push({ t, kind: msg.kind, g: msg.g });
  try { O.send(msg); } catch (e) { console.warn("signals: send failed", e); }
  return true;
}

// ---- sending ------------------------------------------------------------------------------------------------------------
function aimPoint() {
  if (!O.raycast) return null;
  let x = 0, y = 0;
  if (!document.pointerLockElement && S.mouse && O.canvas) {
    const r = O.canvas.getBoundingClientRect();
    x = ((S.mouse.x - r.left) / r.width) * 2 - 1; y = -(((S.mouse.y - r.top) / r.height) * 2 - 1);
    if (Math.abs(x) > 1 || Math.abs(y) > 1) { x = 0; y = 0; }
  }
  const hit = O.raycast(x, y);
  return hit && hit.point ? { at: [hit.point.x, hit.point.y, hit.point.z], thing: hit.thing || null } : null;
}

function sendGesture(g) {
  const m = me(); if (!m) return;
  const here = [m.x, (m.y || 0) + 1.2, m.z];
  const hit = g.aim ? aimPoint() : null;
  const msg = { t: "sig", kind: g.sound ? "knock" : "gesture", g: g.id, at: hit ? hit.at : here, see: { g: g.id } };
  if (hit) { msg.see.aim = hit.at; if (hit.thing) msg.see.thing = hit.thing; }
  if (g.sound) msg.hear = { s: g.sound, beats: g.beats };
  if (!send(msg)) return;
  startGesture(O.myId, g, hit ? hit.at : null);
  if (g.sound) playBeats(g.sound, g.beats, here);       // you hear your own knock (unless you're deaf: playSound skips)
  feedback(g);
}

function sendPing(type) {
  const hit = aimPoint(); if (!hit) { toast("Nothing there to point at"); return; }
  // pinging on top of your own mark takes the mark away
  const mine = S.marks.find(x => x.from === O.myId && x.kind === "mark" && dist(x.at, hit.at) < 1.2);
  if (mine) { send({ t: "sig", kind: "mark", at: mine.at, see: { clear: true, key: mine.key } }); clearMark(O.myId, mine.key); toast("Mark removed"); return; }
  const msg = { t: "sig", kind: "ping", g: "ping", at: hit.at, see: { type, thing: hit.thing } };
  if (!send(msg)) return;
  if (!isBlind()) addMark({ from: O.myId, at: hit.at, kind: "ping", type });
  startGesture(O.myId, PING, hit.at);
  feedback({ id: "ping", label: type === "danger" ? "Danger there" : "Look there", see: true });
  return msg;
}

function sendMark() {
  const hit = aimPoint(); if (!hit) { toast("Nothing there to mark"); return; }
  const key = Math.random().toString(36).slice(2, 8);
  const own = S.marks.filter(x => x.from === O.myId && x.kind === "mark");
  if (own.length >= MAX_MARKS) { const old = own[0]; send({ t: "sig", kind: "mark", at: old.at, see: { clear: true, key: old.key } }); clearMark(O.myId, old.key); }
  if (!send({ t: "sig", kind: "mark", g: "mark", at: hit.at, see: { type: "mark", key, thing: hit.thing } })) return;
  if (!isBlind()) addMark({ from: O.myId, at: hit.at, kind: "mark", type: "mark", key });
  startGesture(O.myId, PING, hit.at);
  feedback({ id: "mark", label: "Mark left (stays a minute)", see: true });
}

/** The teammate I'd touch: the nearest one within reach, preferring whoever is in front of me. */
function touchTarget() {
  const m = me(); if (!m) return null;
  const fwd = new T.Vector3(); O.camera.getWorldDirection(fwd);
  let best = null, bs = 1e9;
  for (const p of players()) {
    if (p.id === m.id) continue;
    const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz);
    if (d > TAP_RANGE) continue;
    const facing = d > 0.01 ? (dx * fwd.x + dz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1) : 1;
    const score = d - facing * 0.8;
    if (score < bs) { bs = score; best = p; }
  }
  return best;
}

function flushTaps() {
  const n = Math.min(4, S.taps); S.taps = 0;
  const to = S.tapTo; S.tapTo = null;
  if (!n || !to) return;
  const m = me(), p = player(to);
  if (!m || !p || Math.hypot(p.x - m.x, p.z - m.z) > TAP_RANGE) { toast("Too far away to touch"); return; }
  const felt = { to, n };
  if (S.tapDir) felt.nudge = S.tapDir;
  const msg = { t: "sig", kind: "tap", g: S.tapDir ? "nudge" : "tap", at: [m.x, (m.y || 0) + 1, m.z], see: { to }, feel: felt };
  S.tapDir = null;
  if (!send(msg)) return;
  startGesture(O.myId, REACH, posOf(to));
  if (isBlind()) uiTick("sent");
  else toast(felt.nudge ? `You nudged ${nameOf(p)}` : `You tapped ${nameOf(p)} ${n === 1 ? "once" : n + " times"}${TAP_MEANING[n] ? ` (${TAP_MEANING[n]})` : ""}`);
}

function startLead() {
  const p = touchTarget();
  if (!p) { toast("Get close to someone to take their hand"); if (isBlind()) uiTick("cancel"); return; }
  S.leading = p.id; S.leadSend = 0;
  if (isBlind()) uiTick("pick"); else toast(`Leading ${nameOf(p)} by the hand. Press G to let go`);
}
function stopLead(why) {
  if (!S.leading) return;
  const p = player(S.leading);
  S.leading = null;
  if (isBlind()) uiTick("cancel"); else toast(why || `You let go of ${nameOf(p)}`);
}

/** After sending: say who got it (and who couldn't). The blind player hears a tick instead of reading this. */
function feedback(g) {
  if (isBlind()) { uiTick("sent"); return; }
  const miss = S.wheel ? S.wheel.missing(g) : [];
  if (S.cam && !g.internal && BY_ID[g.id]) { if (miss.length) toast(miss.map(x => x.text).join(", "), "warn"); return; }   // the sign cam shows the sign itself
  toast(`You signed: ${g.label}` + (miss.length ? `  ·  ${miss.map(x => x.text).join(", ")}` : ""), miss.length ? "warn" : "");
}

// ---- input ----------------------------------------------------------------------------------------------------------------
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
function typing(e) { const t = e.target; return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable); }

function on(type, fn, opts) { addEventListener(type, fn, opts); S.listeners.push([type, fn, opts]); }
function bindInput() {
  on("keydown", (e) => {
    if (typing(e) || (O.busy && O.busy() && !S.wheel.open)) return;
    if (e.repeat) { if (e.code === "KeyQ" && S.wheel?.open) e.preventDefault(); return; }
    if (e.code === "KeyQ") {
      e.preventDefault();
      if (S.wheel.open && S.wheel.sticky) { S.wheel.sticky = false; S.wheel.hide(false); S.qDown = 0; return; }
      S.qDown = now(); S.wheel.sticky = false; S.wheel.show();
    }
    else if (S.wheel.open && /^Digit[1-9]$/.test(e.code)) { e.preventDefault(); S.wheel.pickIndex(+e.code.slice(5)); S.wheel.sticky = false; }
    else if (e.code === "Escape" && S.wheel.open) { e.preventDefault(); S.wheel.hide(false); }
    else if (e.code === "KeyF") { S.fDown = now(); }
    else if (e.code === "KeyG") { S.gDown = now(); S.gHoldDone = false; }
    else if (/^Digit[1-9]$/.test(e.code) && !S.wheel.open && !e.ctrlKey && !e.altKey && !e.metaKey) { sendGesture(BY_ID["n" + e.code.slice(5)]); }
  });
  on("keyup", (e) => {
    if (typing(e)) return;
    if (e.code === "KeyQ") {
      e.preventDefault();
      if (!S.wheel.open || !S.qDown) return;
      // a quick tap with nothing picked keeps the wheel open: then click, press a number, or Q again to close
      if (now() - S.qDown < 0.25 && !S.wheel.item) { S.wheel.sticky = true; S.qDown = 0; return; }
      S.qDown = 0; S.wheel.hide(true);
    }
    else if (e.code === "KeyF" && S.fDown) {
      const held = now() - S.fDown; S.fDown = 0;
      if (held >= HOLD) sendMark();
      else if (now() - S.lastF < 0.32) { sendPing("danger"); S.lastF = 0; }
      else { sendPing("look"); S.lastF = now(); }
    } else if (e.code === "KeyG" && S.gDown) {
      const held = now() - S.gDown; S.gDown = 0;
      if (S.gHoldDone) return;                         // that hold started leading
      if (S.leading) { stopLead(); return; }
      if (held >= HOLD) return;
      const p = touchTarget();
      if (!p) { if (isBlind()) uiTick("cancel"); else toast("Nobody close enough to touch"); return; }
      if (S.tapTo && S.tapTo !== p.id) flushTaps();
      S.tapTo = p.id; S.taps++; S.tapTimer = TAP_GAP;
      const mv = moveDir();
      if (mv) S.tapDir = mv;
    }
  });
  on("mousemove", (e) => {
    S.mouse = { x: e.clientX, y: e.clientY };
    if (!S.wheel?.open) return;
    if (document.pointerLockElement) S.wheel.steer(e.movementX * 1.5, e.movementY * 1.5);
    else S.wheel.pointerAt(e.clientX, e.clientY);
  });
  on("mousedown", (e) => {
    if (S.wheel?.open) {
      if (e.button === 0 && S.wheel.item) { e.preventDefault(); S.wheel.sticky = false; S.qDown = 0; S.wheel.hide(true); }
      else if (e.button === 2) { e.preventDefault(); S.wheel.sticky = false; S.qDown = 0; S.wheel.hide(false); }
      return;
    }
    if (e.button === 1) { e.preventDefault(); sendPing("look"); }
    else if (e.button === 3) { e.preventDefault(); sendGesture(BY_ID.yes); }
    else if (e.button === 4) { e.preventDefault(); sendGesture(BY_ID.no); }
  });
  on("wheel", (e) => { if (S.wheel?.open) { e.preventDefault(); S.wheel.cycle(e.deltaY > 0 ? 1 : -1); } }, { passive: false });
  on("mouseup", (e) => { if (e.button === 3 || e.button === 4) e.preventDefault(); });
  on("blur", () => { if (S.wheel?.open) S.wheel.hide(false); S.fDown = S.gDown = 0; });
}

/** The way my movement keys point, as a flat world direction (for nudges), or null. */
function moveDir() {
  const held = O.keys && O.keys.held; if (!held) return null;
  let x = 0, y = 0;
  for (const [k, v] of Object.entries(MOVE)) if (held.has(k)) { x += v[0]; y += v[1]; }
  if (!x && !y) return null;
  const f = new T.Vector3(); O.camera.getWorldDirection(f); f.y = 0; f.normalize();
  const r = new T.Vector3(-f.z, 0, f.x);
  const d = f.multiplyScalar(y).add(r.multiplyScalar(x)).normalize();
  return [+d.x.toFixed(3), +d.z.toFixed(3)];
}

function inputTick(dt) {
  if (S.taps) { S.tapTimer -= dt; if (S.tapTimer <= 0) flushTaps(); }
  if (S.gDown && !S.gHoldDone && now() - S.gDown >= HOLD) {
    S.gHoldDone = true;
    if (S.leading) stopLead(); else startLead();
  }
  if (S.leading) {
    const m = me(), p = player(S.leading);
    if (!m || !p) { stopLead("They're gone"); return; }
    if (Math.hypot(p.x - m.x, p.z - m.z) > TAP_RANGE) { stopLead(`You let go of ${nameOf(p)} (too far apart)`); return; }
    S.leadSend -= dt;
    if (S.leadSend <= 0) {
      S.leadSend = 0.45;
      send({ t: "sig", kind: "tap", g: "lead", at: [m.x, (m.y || 0) + 1, m.z], see: { to: p.id, lead: true }, feel: { to: p.id, lead: true } });
      startGesture(O.myId, LEAD, posOf(p.id));
    }
  }
}

function pollPad() {
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  const pad = pads[0]; if (!pad) return;
  const lb = !!pad.buttons[4]?.pressed, rb = !!pad.buttons[5]?.pressed;
  if (lb && !S.pad.lb) S.wheel.show();
  if (!lb && S.pad.lb) S.wheel.hide(true);
  if (lb && S.wheel.open) {
    const x = pad.axes[2] || 0, y = pad.axes[3] || 0;
    if (Math.hypot(x, y) > 0.25) S.wheel.steer(x, y, true);
  }
  if (rb && !S.pad.rb) sendPing("look");
  S.pad.lb = lb; S.pad.rb = rb;
}

// ---- feeling a touch (taps, nudges, being led) ---------------------------------------------------------------------------
function feltTouch(fromId, f) {
  const from = player(fromId), m = me();
  const side = shoulderSide(from);
  const at = shoulderPoint(from, 0.35);
  if (f.lead) {
    if (S.ledBy !== fromId) {
      S.ledBy = fromId; S.ledPulse = 0;
      if (!isBlind()) toast(`${nameOf(from)} took your hand: follow the pull`, "", true);
    }
    S.ledSeen = now();
    return;
  }
  const n = Math.max(1, Math.min(4, f.n | 0 || 1));
  feel(tapBeats(n, f.nudge ? 0.9 : 0.7));
  if (f.nudge) {
    playSound("nudge", m && f.nudge ? [m.x - f.nudge[0] * 0.4, (m.y || 0) + 1.3, m.z - f.nudge[1] * 0.4] : at);
    window.dispatchEvent(new CustomEvent("senseless-nudge", { detail: { from: fromId, dir: f.nudge } }));
  } else {
    for (let i = 0; i < n; i++) setTimeout(() => playSound("tap", at, { volume: 0.9 }), i * 200);
  }
  if (!isBlind()) {
    flashSide(side, roleColor(fromId), n, f.nudge);
    toast(f.nudge ? `${nameOf(from)} nudged you` : `${nameOf(from)} tapped you ${n === 1 ? "once" : n + " times"}${TAP_MEANING[n] ? ` (${TAP_MEANING[n]})` : ""}`, "", true);
    if (f.nudge) nudgeArrow(f.nudge);
    shake(0.25);
  }
}

/** Being led: a gentle squeeze every 0.6 s from the side the leader is on, stronger the further they pull ahead. */
function ledTick(dt) {
  if (!S.ledBy) return;
  if (now() - S.ledSeen > 1.3) {
    const p = player(S.ledBy); S.ledBy = null;
    if (!isBlind()) toast(`${nameOf(p)} let go of your hand`);
    feel([{ at: 0, ms: 40, strong: 0.2, weak: 0.3 }]);
    return;
  }
  S.ledPulse -= dt;
  if (S.ledPulse > 0) return;
  const from = player(S.ledBy), m = me();
  if (!from || !m) return;
  const d = Math.hypot(from.x - m.x, from.z - m.z);
  const pull = Math.min(1, Math.max(0.15, (d - 0.6) / 1.6));
  S.ledPulse = 0.85 - pull * 0.35;
  feel([{ at: 0, ms: 60, strong: 0.25 + pull * 0.5, weak: 0.35 }, { at: 0.14, ms: 50, strong: 0.15 + pull * 0.35, weak: 0.25 }]);
  playSound("lead", shoulderPoint(from, 0.5), { volume: 0.5 + pull * 0.5 });
  if (!isBlind()) flashSide(shoulderSide(from), roleColor(S.ledBy), 1, false, 0.35 + pull * 0.4);
}

/** Which side of my view someone is on: "left" | "right" | "front" | "back". */
function shoulderSide(p) {
  if (!p) return "front";
  const v = screenDir([p.x, (p.y || 0) + 1, p.z]);
  if (!v) return "front";
  if (v.behind) return Math.abs(v.x) < 0.3 ? "back" : v.x < 0 ? "left" : "right";
  return v.x < -0.35 ? "left" : v.x > 0.35 ? "right" : "front";
}
/** A spot just off my shoulder toward someone (where a tap is heard). */
function shoulderPoint(p, k) {
  const m = me(); if (!m) return null;
  if (!p) return [m.x, (m.y || 0) + 1.4, m.z];
  const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz) || 1;
  return [m.x + dx / d * k, (m.y || 0) + 1.4, m.z + dz / d * k];
}

/** Body sounds on the beat (the knock lands when the fist lands). */
function playBeats(name, beats, at) {
  for (const b of beats || [0]) setTimeout(() => playSound(name, at), b * 1000);
}

// ---- bodies: hands, gestures, badges, trails ---------------------------------------------------------------------------
function startGesture(id, g, at) {
  if (!g) return;
  const prev = S.active.get(id);
  // the same continuous sign (leading) just keeps going instead of restarting
  if (prev && prev.g === g && g.internal && prev.t < g.dur) { prev.t = Math.min(prev.t, 0.3); prev.at = at || prev.at; return; }
  S.active.set(id, { g, t: 0, at: at || null });
  if (!g.internal && S.prefs.labels && !isBlind() && id !== O.myId) showBadge(id, g);   // your own sign: the sign cam says it
  if (!g.internal && S.cam) { const p = player(id); S.cam.show(id, g, { name: nameOf(p), color: roleColor(id), mine: id === O.myId, at }); }
}

function animateBodies(dt) {
  // signs from someone with no character on screen still run out (and never pile up)
  for (const [id, a] of S.active) if (!(O.rig && O.rig(id)) && (a.t += dt) > a.g.dur) { S.active.delete(id); hideBadge(id); }
  for (const p of players()) {
    const rig = O.rig && O.rig(p.id);
    if (!rig || !rig.bones || !rig.bones["arm-right"]) continue;
    const hands = ensureHands(rig, rig.look?.skin || rig.skin);
    if (!hands) continue;
    const a = S.active.get(p.id);
    if (!a) { applyPose(rig, hands, null, 0); setGlow(hands, null, 0); continue; }
    a.t += dt;
    if (a.t > a.g.dur) { S.active.delete(p.id); hideBadge(p.id); applyPose(rig, hands, null, 0); setGlow(hands, null, 0); continue; }
    const c = context(rig, a);
    let pose = a.g.pose(a.t, c);
    if (c.left && pose.R && !pose.L) pose = { ...pose, L: pose.R, R: undefined };
    const w = weight(a.g, a.t);
    applyPose(rig, hands, pose, w);
    setGlow(hands, a.g.glow, w);
    if (a.g.trail && pose.trace && !(p.id === O.myId && S.vmOn)) {
      rig.group.updateMatrixWorld(true);
      S.trailPts.push({ p: tipWorld(hands.R), age: 0, color: roleColor(p.id) });
    }
  }
  // badges follow heads
  for (const [id, b] of S.badges) {
    const rig = O.rig && O.rig(id), a = S.active.get(id);
    if (!rig || !a) { hideBadge(id); continue; }
    const pos = new T.Vector3(); rig.group.getWorldPosition(pos);
    b.position.set(pos.x, pos.y + 2.98 + Math.sin(a.t * 3) * 0.03, pos.z);
    const k = Math.min(1, a.t / 0.18), out = Math.max(0, Math.min(1, (a.g.dur - a.t) / 0.3));
    b.material.opacity = Math.min(k, out);
    const s = 0.78 * (0.7 + 0.3 * Math.min(1, a.t / 0.18) + (a.t < 0.3 ? Math.sin(a.t / 0.3 * Math.PI) * 0.12 : 0));
    b.scale.set(s * b.userData.aspect, s, 1);
  }
}

/** Where the target is from this rig (for pointing gestures), and which arm is nearer to it. */
function context(rig, a) {
  if (!a.g.aim || !a.at) return {};
  rig.group.updateMatrixWorld(true);
  const dR = aimDir(rig, "R", a.at);
  const left = dR[0] > 0.2;                                    // target on the character's left: use the left arm
  const d = left ? aimDir(rig, "L", a.at) : dR;
  const yaw = Math.max(-0.8, Math.min(0.8, Math.atan2(d[0], d[2])));
  const pitch = Math.max(-0.4, Math.min(0.5, -Math.asin(Math.max(-1, Math.min(1, d[1]))) * 0.7));
  return { aim: d, left, look: { yaw, pitch } };
}

function badgeTexture(g, color) {
  const c = document.createElement("canvas");
  const H = 96, pad = 18, icon = 70;
  const g2 = c.getContext("2d");
  const font = '700 44px Rajdhani, "Segoe UI", system-ui, sans-serif';
  g2.font = font;
  const tw = Math.ceil(g2.measureText(g.label).width);
  c.width = pad * 2 + icon + 12 + tw; c.height = H;
  g2.font = font;
  g2.fillStyle = "rgba(14,12,24,.86)";
  g2.beginPath(); g2.roundRect(3, 3, c.width - 6, H - 6, 44); g2.fill();
  g2.strokeStyle = color; g2.lineWidth = 5; g2.stroke();
  drawIcon(g2, g.icon, pad, (H - icon) / 2, icon, g.color || "#fff");
  g2.fillStyle = "#fff"; g2.textBaseline = "middle"; g2.fillText(g.label, pad + icon + 10, H / 2 + 2);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return { tex: t, aspect: c.width / H };
}
function showBadge(id, g) {
  hideBadge(id);
  const { tex, aspect } = badgeTexture(g, roleColor(id));
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, opacity: 0 }));
  s.renderOrder = 30; s.userData.aspect = aspect;
  O.scene.add(s);
  S.badges.set(id, s);
}
function hideBadge(id) {
  const b = S.badges.get(id); if (!b) return;
  O.scene.remove(b); b.material.map.dispose(); b.material.dispose(); S.badges.delete(id);
}

let glowTex = null;
function setGlow(hands, color, w) {
  const h = hands.R;
  if (!color || w < 0.02) { if (h.userData.glow) h.userData.glow.visible = false; return; }
  if (!glowTex) {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.35, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    glowTex = new T.CanvasTexture(c);
  }
  if (!h.userData.glow) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    s.name = "sig-glow"; s.position.set(-0.11, 0, 0); s.scale.setScalar(0.5);
    h.add(s); h.userData.glow = s;
  }
  const s = h.userData.glow;
  s.visible = true; s.material.color.set(color);
  s.material.opacity = w * (0.75 + Math.sin(S.clock * 6) * 0.2);
}

// light trail for shapes drawn in the air
function buildWorldBits() {
  const geo = new T.SphereGeometry(0.045, 8, 6);
  const mat = new T.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthWrite: false, blending: T.AdditiveBlending });
  S.trail = new T.InstancedMesh(geo, mat, 160);
  S.trail.instanceMatrix.setUsage(T.DynamicDrawUsage);
  S.trail.count = 0; S.trail.frustumCulled = false; S.trail.renderOrder = 25;
  O.scene.add(S.trail);
}
function updateTrail(dt) {
  if (!S.trail) return;
  const LIFE = 1.6;
  S.trailPts = S.trailPts.filter(p => (p.age += dt) < LIFE).slice(-160);
  const m = new T.Matrix4(), q = new T.Quaternion(), col = new T.Color();
  S.trailPts.forEach((p, i) => {
    const k = 1 - p.age / LIFE, s = 0.4 + 0.8 * k;
    m.compose(p.p, q, new T.Vector3(s, s, s));
    S.trail.setMatrixAt(i, m);
    S.trail.setColorAt(i, col.set(p.color).multiplyScalar(0.5 + 0.7 * k));
  });
  S.trail.count = S.trailPts.length;
  S.trail.instanceMatrix.needsUpdate = true;
  if (S.trail.instanceColor) S.trail.instanceColor.needsUpdate = true;
}

// ---- first-person hands: when my own character isn't on screen, my signs show from the bottom of my view ----------------
function updateViewmodel(dt) {
  const a = S.active.get(O.myId);
  const mine = O.rig && O.rig(O.myId);
  // third person (my character is in view) needs no extra hands
  if (mine && mine.group && mine.group.visible !== false) {
    const hp = new T.Vector3(); (mine.bones?.head || mine.group).getWorldPosition(hp);
    if (hp.distanceTo(O.camera.position) > 1.0) { if (S.viewmodel) S.viewmodel.root.visible = false; S.vmOn = false; return; }
  }
  if (!S.viewmodel) S.viewmodel = buildViewmodel(mine?.look?.skin || mine?.skin);
  const V = S.viewmodel;
  V.fade += ((a ? 1 : 0) - V.fade) * Math.min(1, dt * 10);
  V.root.visible = V.fade > 0.02;
  S.vmOn = true;
  if (!V.root.visible) return;
  O.camera.updateMatrixWorld();
  V.root.position.copy(O.camera.getWorldPosition(new T.Vector3()));
  V.root.quaternion.copy(O.camera.getWorldQuaternion(new T.Quaternion()));
  V.torso.position.y = -0.52 - (1 - V.fade) * 0.4;
  for (const [n, q] of Object.entries(V.rest)) V.bones[n].quaternion.copy(q);
  V.torso.rotation.set(0, Math.PI, 0);
  if (a) {
    let pose = a.g.pose(a.t, a.g.aim && a.at ? vmContext(V, a.at) : {});
    pose = { ...pose, head: null, torso: null, legR: null, R: squeeze(pose.R), L: squeeze(pose.L) };
    // only the hands the sign uses come up into view
    V.bones["arm-right"].visible = !!pose.R; V.bones["arm-left"].visible = !!pose.L;
    applyPose(V, V.hands, pose, weight(a.g, a.t));
    if (a.g.trail && pose.trace) { V.root.updateMatrixWorld(true); S.trailPts.push({ p: tipWorld(V.hands.R), age: 0, color: ROLE_COLOR[O.myRole] || "#ffd43b" }); }
  } else applyPose(V, V.hands, null, 0);
}
/** First person: pull a pose's arms in toward the middle of the view, so signs made out to the side still show. */
function squeeze(P) {
  if (!P) return P;
  const sq = (d) => Array.isArray(d) ? (d.length === 2 ? [d[0] * 0.45, d[1]] : [d[0] * 0.5, d[1], d[2]]) : d;
  return { ...P, d: sq(P.d), fd: sq(P.fd) };
}
function vmContext(V, at) {
  V.root.updateMatrixWorld(true);
  return { aim: aimDir(V, "R", at) };
}
function buildViewmodel(skin) {
  const root = new T.Group(); root.name = "sig-viewmodel";
  const torso = new T.Group(); torso.rotation.y = Math.PI; torso.position.set(0, -0.52, -0.8); torso.scale.setScalar(1.05);
  root.add(torso);
  const sleeve = new T.MeshStandardMaterial({ color: ROLE_COLOR[O.myRole] || "#7c3aed", roughness: 0.7, flatShading: true });
  const bones = { torso, head: null };
  const rest = {};
  // shoulders closer together than the real model, so signs land in the middle of your view
  for (const [n, x, qz] of [["arm-right", -0.1, -0.381], ["arm-left", 0.1, 0.381]]) {
    const b = new T.Group(); b.position.set(x, 0.3, 0.027);
    b.quaternion.set(0, 0, qz, -0.925).normalize();
    // a short cuff only (VR-style floating hands read better up close than whole arms)
    const cuff = new T.Mesh(new T.BoxGeometry(0.07, 0.1, 0.12), sleeve);
    cuff.position.x = x < 0 ? -0.25 : 0.25;
    b.add(cuff);
    torso.add(b);
    bones[n] = b; rest[n] = b.quaternion.clone();
  }
  const V = { root, torso, bones, rest, fade: 0, group: root };
  V.hands = ensureHands(V, skin);
  root.traverse(o => { if (o.isMesh) { o.renderOrder = 40; o.castShadow = false; o.frustumCulled = false; } });
  root.visible = false;
  O.scene.add(root);
  return V;
}

// ---- pings and marks ----------------------------------------------------------------------------------------------------
let ringGeo = null, beamGeo = null;
function addMark({ from, at, kind, type, key }) {
  if (isBlind()) return;
  if (kind === "ping") {                 // one live ping per person: a new one replaces the last
    S.marks.filter(m => m.from === from && m.kind === "ping").forEach(m => dropMark(m));
  }
  const color = type === "danger" ? "#ff4d4d" : roleColor(from);
  ringGeo = ringGeo || new T.RingGeometry(0.42, 0.55, 40);
  beamGeo = beamGeo || new T.CylinderGeometry(0.05, 0.05, 1, 10, 1, true).translate(0, 0.5, 0);
  const g = new T.Group(); g.position.set(at[0], at[1], at[2]);
  const ring = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, side: T.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
  const pulse = ring.clone(); pulse.material = ring.material.clone();
  const beam = new T.Mesh(beamGeo, new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false, blending: T.AdditiveBlending }));
  beam.scale.y = kind === "mark" ? 3.2 : 2.4;
  const icon = iconSprite(type === "danger" ? "pdanger" : kind === "mark" ? "mark" : "look", color, nameOf(player(from)));
  icon.position.y = beam.scale.y + 0.35;
  g.add(ring, pulse, beam, icon);
  g.renderOrder = 22;
  O.scene.add(g);
  const m = { from, at, kind, type, key, life: kind === "mark" ? MARK_LIFE : PING_LIFE, age: 0, group: g, ring, pulse, beam, icon, color };
  S.marks.push(m);
  return m;
}
function iconSprite(id, color, label) {
  const c = document.createElement("canvas"); c.width = 220; c.height = 120;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(14,12,24,.85)"; g.strokeStyle = color; g.lineWidth = 6;
  g.beginPath(); g.arc(110, 50, 42, 0, Math.PI * 2); g.fill(); g.stroke();
  drawIcon(g, id, 70, 10, 80);
  g.font = '700 26px Rajdhani, "Segoe UI", system-ui, sans-serif'; g.textAlign = "center"; g.fillStyle = "#fff";
  g.fillText(label || "", 110, 114);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
  const s = new T.Sprite(new T.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false }));
  s.scale.set(1.1, 0.6, 1); s.renderOrder = 31;
  return s;
}
function dropMark(m) {
  O.scene.remove(m.group);
  m.group.traverse(o => { if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
  S.marks = S.marks.filter(x => x !== m);
}
function clearMark(from, key) { S.marks.filter(m => m.from === from && (!key || m.key === key)).forEach(dropMark); }
function updateMarks(dt) {
  for (const m of [...S.marks]) {
    m.age += dt;
    if (m.age > m.life) { dropMark(m); continue; }
    const fade = Math.min(1, (m.life - m.age) / 0.8) * Math.min(1, m.age / 0.15);
    const k = (m.age * (m.type === "danger" ? 1.6 : 1.1)) % 1;
    m.pulse.scale.setScalar(1 + k * 2.2);
    m.pulse.material.opacity = (1 - k) * 0.7 * fade;
    m.ring.material.opacity = 0.9 * fade;
    m.beam.material.opacity = (0.3 + 0.15 * Math.sin(m.age * 5)) * fade;
    m.icon.material.opacity = fade;
    const pop = m.age < 0.25 ? 1 + Math.sin(m.age / 0.25 * Math.PI) * 0.35 : 1;
    m.icon.scale.set(1.1 * pop, 0.6 * pop, 1);
    m.icon.position.y = m.beam.scale.y + 0.35 + Math.sin(m.age * 2.4) * 0.05;
  }
}

// ---- HUD: wheel, toasts, edge arrows, flashes ---------------------------------------------------------------------------
function buildHud() {
  const L = S.layer = document.createElement("div");
  L.className = "sig-layer" + (isBlind() ? " sig-blind" : "");
  O.hud.appendChild(L);
  S.wheel = new Wheel({
    hud: L,
    teammates: () => players().filter(p => !p.me && p.id !== O.myId),
    onOpen: () => { if (isBlind()) { uiTick("open"); speak("Signals"); } },
    onHover: ({ item, cat }) => {
      if (!isBlind()) return;
      uiTick("hover");
      speak(item ? item.label : cat ? cat.label : "");
    },
    onClose: (picked) => { if (!picked && isBlind()) uiTick("cancel"); },
    onPick: (g) => { if (isBlind()) uiTick("pick"); sendGesture(g); },
  });
  S.flashEl = el("div", "sig-flash", L);
  for (const s of ["left", "right", "top", "bottom"]) el("i", "sig-flash-" + s, S.flashEl);
  S.toastEl = el("div", "sig-toast", L);
  S.camWrap = el("div", "sig-side", L);         // left column: the sign cam, then the last few signs
  S.logEl = el("div", "sig-log", S.camWrap);
  S.edgeWrap = el("div", "sig-edges", L);
  S.arrowEl = el("div", "sig-nudge", L);
  S.hintEl = el("div", "sig-hint", L);
  S.hintEl.innerHTML = `<b>Q</b> signals (Q+1-8 quick, scroll: more) <b>1-9</b> count <b>F</b> point (hold: mark, double: danger) <b>G</b> tap (tap-tap, hold: take hand, + move key: nudge)`;
  setTimeout(() => S.hintEl.classList.add("gone"), 14000);
  // phones: three thumb buttons
  if (matchMedia && matchMedia("(pointer: coarse)").matches) {
    const pad = el("div", "sig-touch", L);
    const b = (label, cls, fn, hold) => {
      const x = el("button", cls, pad); x.type = "button"; x.textContent = label;
      let t0 = 0, timer = null;
      x.addEventListener("pointerdown", (e) => { e.preventDefault(); t0 = now(); if (hold) timer = setTimeout(() => { timer = null; hold(); }, HOLD * 1000); });
      x.addEventListener("pointerup", (e) => { e.preventDefault(); if (timer) { clearTimeout(timer); timer = null; fn(); } else if (!hold) fn(); });
      return x;
    };
    b("✋", "sig-t-wheel", () => (S.wheel.open ? S.wheel.hide(false) : S.wheel.show()));
    b("👆", "sig-t-tap", () => {
      const p = touchTarget(); if (!p) { toast("Nobody close enough to touch"); return; }
      if (S.leading) { stopLead(); return; }
      if (S.tapTo && S.tapTo !== p.id) flushTaps();
      S.tapTo = p.id; S.taps++; S.tapTimer = TAP_GAP;
    }, () => (S.leading ? stopLead() : startLead()));
    if (!isBlind()) b("👁", "sig-t-ping", () => sendPing("look"), () => sendMark());
  }
}
/** Read a wheel label to the blind player: the game's narrator voice if it lends us one, else the browser's. */
function speak(text) { if (!text) return; if (O.say) { try { O.say(text, true); return; } catch (e) { /* fall back */ } } say(text); }
function el(tag, cls, parent) { const e = document.createElement(tag); e.className = cls; parent.appendChild(e); return e; }

let toastTimer = 0;
function toast(text, cls = "", big = false) {
  if (!S.toastEl || isBlind()) return;
  S.toastEl.textContent = text;
  S.toastEl.className = "sig-toast on " + cls + (big ? " big" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => S.toastEl.classList.remove("on"), big ? 3200 : 2400);
}

/** A running list of the last few signals, so a sign you half-missed can still be read. */
function logLine(from, g) {
  if (!S.logEl || isBlind()) return;
  const row = document.createElement("div");
  row.className = "sig-log-row";
  row.style.setProperty("--c", ROLE_COLOR[from?.role] || "#ffd43b");
  const c = document.createElement("canvas"); c.width = c.height = 44; c.style.width = c.style.height = "22px";
  drawIcon(c.getContext("2d"), g.icon, 0, 0, 44, g.color || "#fff");
  const t = document.createElement("span"); t.textContent = `${nameOf(from)}: ${g.label}`;
  row.append(c, t);
  S.logEl.prepend(row);
  while (S.logEl.childElementCount > 4) S.logEl.lastChild.remove();
  setTimeout(() => row.classList.add("old"), 9000);
}

/** Screen direction of a world point: x, y in -1..1 (on screen) or beyond, behind = it's behind me. */
function screenDir(at) {
  const v = new T.Vector3(at[0], at[1], at[2]);
  const cam = O.camera;
  cam.updateMatrixWorld();
  const local = v.clone().applyMatrix4(cam.matrixWorldInverse);
  const behind = local.z > 0;
  v.project(cam);
  let x = v.x, y = v.y;
  if (behind) { x = -x; y = -y; if (Math.abs(x) < 1 && Math.abs(y) < 1) { const k = 1.5 / Math.max(0.001, Math.hypot(x, y)); x *= k; y *= k; } }
  return { x, y, behind };
}

/** Arrows at the screen edge pointing at pings/marks (and attention signs) that are off screen. */
function updateEdges() {
  if (!S.edgeWrap) return;
  const want = [];
  for (const m of S.marks) want.push({ key: "m" + m.from + (m.key || m.kind), at: [m.at[0], m.at[1] + 1, m.at[2]], color: m.color, icon: m.type === "danger" ? "pdanger" : m.kind === "mark" ? "mark" : "look" });
  for (const [id, a] of S.active) if (a.g.attention && id !== O.myId) { const at = posOf(id); if (at) want.push({ key: "p" + id, at, color: roleColor(id), icon: a.g.icon, urgent: true }); }
  const W = innerWidth, H = innerHeight;
  const seen = new Set();
  for (const w of want) {
    const d = screenDir(w.at);
    if (!d.behind && Math.abs(d.x) < 0.92 && Math.abs(d.y) < 0.88) continue;   // on screen: the beam/badge is enough
    seen.add(w.key);
    let e = S.edge.find(x => x.key === w.key);
    if (!e) {
      const node = el("div", "sig-edge", S.edgeWrap);
      node.innerHTML = `<i></i><canvas width="56" height="56"></canvas>`;
      drawIcon(node.querySelector("canvas").getContext("2d"), w.icon, 0, 0, 56);
      e = { key: w.key, node }; S.edge.push(e);
    }
    const ang = Math.atan2(-d.y, d.x);
    const k = Math.min((W / 2 - 46) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - 46) / Math.abs(Math.sin(ang) || 1e-6));
    const x = W / 2 + Math.cos(ang) * k, y = H / 2 + Math.sin(ang) * k;
    e.node.style.transform = `translate(${x}px, ${y}px)`;
    e.node.style.setProperty("--c", w.color);
    e.node.style.setProperty("--a", ang + "rad");
    e.node.classList.toggle("urgent", !!w.urgent);
  }
  S.edge = S.edge.filter(e => { if (seen.has(e.key)) return true; e.node.remove(); return false; });
}

/** Soft glow at the screen edge(s) toward a world point. n = how many pulses. */
function flashToward(at, color, n = 1) {
  const d = screenDir(at);
  const side = d.behind ? "bottom" : Math.abs(d.x) > Math.abs(d.y) ? (d.x < 0 ? "left" : "right") : (d.y > 0 ? "top" : "bottom");
  flashSide(onScreen(d) ? "all" : side, color, n);
}
const onScreen = (d) => !d.behind && Math.abs(d.x) < 0.7 && Math.abs(d.y) < 0.7;
function flashSide(side, color, n = 1, strong = false, power = 1) {
  if (!S.flashEl || isBlind()) return;
  const calm = S.prefs.calm;
  const f = S.flashEl;
  const sides = side === "all" || side === "front" ? ["left", "right", "top", "bottom"] : side === "back" ? ["bottom"] : [side];
  f.style.setProperty("--c", color);
  f.style.setProperty("--p", String((calm ? 0.45 : strong ? 1 : 0.8) * power));
  f.style.setProperty("--n", String(calm ? 1 : Math.min(3, n)));
  for (const s of ["left", "right", "top", "bottom"]) f.querySelector(".sig-flash-" + s).classList.toggle("lit", sides.includes(s));
  f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
}
/** Attention signs (Hey, Help, Danger) light the edge toward whoever made them, for everyone who can see. */
function attention(fromId, g) {
  const at = posOf(fromId); if (!at) return;
  flashToward(at, g.id === "danger" ? "#ff4d4d" : roleColor(fromId), g.id === "hey" ? 1 : 2);
}
function nudgeArrow(dir) {
  if (!S.arrowEl) return;
  const f = new T.Vector3(); O.camera.getWorldDirection(f); f.y = 0; f.normalize();
  const r = new T.Vector3(-f.z, 0, f.x);
  const x = dir[0] * r.x + dir[1] * r.z, y = dir[0] * f.x + dir[1] * f.z;   // screen right, screen forward
  S.arrowEl.style.setProperty("--a", Math.atan2(-y, x) + "rad");
  S.arrowEl.classList.remove("go"); void S.arrowEl.offsetWidth; S.arrowEl.classList.add("go");
}
function shake(k) {
  if (!O.canvas || S.prefs.calm) return;
  O.canvas.classList.remove("sig-shake"); void O.canvas.offsetWidth; O.canvas.classList.add("sig-shake");
  O.canvas.style.setProperty("--shake", (k * 10) + "px");
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
