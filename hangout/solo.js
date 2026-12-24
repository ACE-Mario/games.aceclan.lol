// One Hangout room on a game's own page: the optional 3D view of the studio game shows (Game Show Studio) and the
// card tables (Card Room). shared/view3d.js loads this only when someone turns 3D on.
//
// It builds the very same room module the Hangout uses (rooms/studio.js, rooms/cardroom.js) with the same kit, look,
// bake and graphics tiers, but none of the Hangout around it: no walking, no hallway, no other people, no hangout
// server. Instead of the games server the room gets a stand-in connection ("fake live", below) that hands it the
// state the page already has: the studio thinks the page's show is the one on, the card room thinks the page's game
// is at its first table. Moves are made with the page's own controls; a click on something in 3D that the room
// turns into a move (a clue on the LED wall, the wheel) goes through the page's own connection (api.send).
//
// kit.solo tells a room it's on a game page: it then skips its HUD, keys and sounds (the page has its own) and
// reports who stands where (kit.solo.studio / kit.solo.cards) so this file can put people at the podiums and aim the
// camera. The camera is a small director: fixed shots with a slow drift, cut on what happens in the game; drag to
// orbit, and it goes back to directing after a while (or with the Auto camera button).
//
//   const view = await mount({ canvas, room: "studio" | "cardroom", game, me: { id, name }, send, toast });
//   view.feed(code, state);   // every state the page renders
//   view.active(true/false);  // drawing on/off (off while the 2D view is showing)
//   view.auto();              // back to the director;  view.onCam = mode => {}  ("auto" | "free")
//   view.dispose();
import * as THREE from "../shared/vendor/three-ace.min.js";
import { makeKit } from "./kit.js?v=20261224hq";
import { dressLook } from "./look.js?v=20261211sq";
import { makeGfx, TIERS, ORDER as TIER_ORDER } from "./gfx.js?v=20261223ss2";
import { makeBaker, makeLightPool, setBakeScale } from "./bake.js?v=20261223k";
import { Avatar, cleanLook, STYLES, BODY_COLORS, ACCENT_COLORS, SKIN_COLORS, HATS } from "./avatar.js?v=20261223ss2";

const SHARED = { studio: "hangout-studio", cardroom: "hangout-cards" };
const TABLE = { poker: "p1", canasta: "c1" };            // the card room table a page's game sits at (rooms/cardroom.js TDEF)
const TITLES = { bigboard: "ACE Big Board", summit: "ACE Summit", spin: "ACE Spin & Solve", hunted: "ACE Hunted", longshot: "ACE Long Shot", spotlight: "ACE Spotlight" };

export async function mount({ canvas, room, game, me, send, toast }) {
  const mobile = matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance" });
  } catch (e) {
    const err = new Error("no-webgl");
    err.cause = e;
    throw err;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.4;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 160);
  const gfx = makeGfx({ renderer, scene, camera, mobile });
  const lightPool = makeLightPool(scene, 4);
  const POOL = { low: 2, medium: 3, high: 4 };
  let W = 1, H = 1, safeRight = 0;
  const setTier = t => { Avatar.shadows = t === "high"; gfx.setTier(t); lightPool.setSize(POOL[gfx.tier] ?? 3); size(); };

  // ---- The stand-in games server ---------------------------------------------------------------------------------------
  const hub = { socks: new Set(), shared: null, code: null, v: null, clickAt: 0 };
  class FakeSock {
    constructor() { this.ls = {}; this.connected = false; this.room = null; hub.socks.add(this); setTimeout(() => { if (!hub.socks.has(this)) return; this.connected = true; this.fire("connect"); }, 0); }
    on(e, f) { (this.ls[e] = this.ls[e] || []).push(f); return this; }
    fire(e, ...a) { for (const f of this.ls[e] || []) { try { f(...a); } catch (err) { console.warn("3D view:", err); } } }
    timeout() { return { emit: (e, d, cb) => this.emit(e, d, r => cb && cb(null, r)) }; }
    emit(e, d = {}, cb) {
      const done = r => cb && setTimeout(() => cb(r), 0);
      if (e === "join") {
        this.room = d.room;
        done({ ok: true });
        setTimeout(() => this.push(), 0);
      } else if (e === "action") {
        if (this.room === SHARED[room]) return done({});           // podium spots, sound desk: nothing to keep here
        if (this.room !== hub.code || !send) return done({ error: "Not connected to the game." });
        // only moves you asked for by clicking the 3D view go through (never one a room makes by itself)
        if (performance.now() - hub.clickAt > 1500) return done({ error: "Use the game's own buttons for that." });
        const { type, ...rest } = d;
        Promise.resolve(send(type, rest)).then(() => done({}), () => done({}));
      } else if (e === "create") done({ error: "Start a game from the page." });
      else done({});
    }
    push() {
      if (!this.connected) return;
      if (this.room === SHARED[room]) { if (hub.shared) this.fire("state", hub.shared); }
      else if (this.room && this.room === hub.code && hub.v) this.fire("state", hub.v);
    }
    disconnect() { this.connected = false; hub.socks.delete(this); }
  }
  const live = {
    connect: () => new FakeSock(),
    playerId: () => me.id,
    name: () => me.name,
    SERVER: (window.AceLive && window.AceLive.SERVER) || "",
    store: window.AceLive ? window.AceLive.store : { get: () => null, set() {} },
  };
  function sharedFor(code) {
    if (room === "studio") return { show: code ? { room: code, game, title: TITLES[game] || game, by: "" } : null, spots: {}, people: {}, house: "show", cue: null };
    return { tables: code ? { [TABLE[game] || "p1"]: { room: code, game } } : {} };
  }

  // ---- The engine a room's kit talks to (kit.js); most of the Hangout's parts aren't here ---------------------------------
  const stubPanel = p => {
    const el = document.createElement("div");
    el.innerHTML = p.html || "";
    let open = true;
    return { el, close() { if (!open) return; open = false; try { p.onClose && p.onClose(); } catch { /* fine */ } } };
  };
  const myLook = (() => {
    try { const l = JSON.parse(localStorage.getItem("ace-hangout-look") || "null"); if (l) return cleanLook(l); } catch { /* fine */ }
    return lookFor(me.name + me.id);
  })();
  const engine = {
    setMusic() {}, mobile,
    get quality() { return gfx.tier; },
    shadowsChanged: () => gfx.shadowsChanged(),
    hasArea: () => false, areaName: id => id, isHidden: () => false,
    launch() {}, watch() {}, sit() {}, liveTables: () => [], sendCustom() {},
    me: () => ({ id: me.id, name: me.name, look: myLook }),
    peopleIn: () => [],
    toast: (t, ms) => toast && toast(t, ms),
    openExternal: url => window.open(url, "_blank", "noopener"),
    focus: () => ({ release() {} }),
    panel: stubPanel,
    clan: () => Promise.resolve(null),
    linkOf: () => null, areas: () => [], linkedDoors: () => [],
    action: () => Promise.resolve("Not here."), state: () => null,
    serverTime: () => Date.now() / 1000,
    teleport() {}, emote() {},
    camera,
    inView: () => true,
  };

  const people = new Map();                                // stand-ins this file puts in the studio: id -> Avatar
  const info = { studio: null, cards: null };

  // ---- People at the podiums and the host desk (the card room seats its own stand-ins) --------------------------------
  function placeStudio(s) {
    const want = new Map();
    s.slots.forEach((r, i) => {
      if (!r || !r.id || !s.stands[i]) return;
      const st = s.stands[i], [px, pz] = s.podiums[i];
      want.set(r.id, { name: r.name, x: st.x, z: st.z, f: Math.atan2(px - st.x, pz - st.z), lamp: r.lamp });
    });
    // someone always stands at the host desk: the room's host when they aren't playing at a podium, or the house presenter
    const d = s.deskStand;
    if (d && s.v) {
      const h = s.host && !want.has(s.host) ? (s.v.players || []).find(p => p.id === s.host) : null;
      want.set(h ? h.id : "~host", { name: h ? h.name : "Host", x: d.x, z: d.z, f: Math.atan2(s.desk.x - d.x, s.desk.z - d.z), host: true });
    }
    for (const [id, a] of people) if (!want.has(id)) { a.group.removeFromParent(); gfx.unhide(a.group); a.dispose && a.dispose(); people.delete(id); }
    for (const [id, w] of want) {
      let a = people.get(id);
      if (!a) {
        a = new Avatar(id === me.id ? myLook : id === "~host" ? HOST_LOOK : lookFor(w.name + id), w.name || "Player");
        a.tag.visible = false;                             // the podiums and the desk say who it is
        a.lampWas = null;
        scene.add(a.group);
        gfx.hide(a.group);
        people.set(id, a);
      }
      if (a.name !== w.name && w.name) a.setName(w.name);
      a.group.position.set(w.x, 0, w.z);
      a.group.rotation.y = w.f;
      if (w.lamp !== a.lampWas) {
        if (w.lamp === "win") a.play("cheer");
        else if (w.lamp === "buzz") a.play("point");
        a.lampWas = w.lamp;
      }
    }
  }

  // ---- The camera: a director with fixed shots, or orbit by drag -------------------------------------------------------
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const director = makeDirector();
  function makeDirector() {
    const D = { mode: "auto", shot: null, name: "", until: 0, next: 0, idle: 0, sig: "", lamp: null, phase: null, turn: null, hand: null, t0: 0 };
    // a shot: where the camera is, what it looks at, its lens, and a slow sideways drift (metres) so it's never dead still
    const shot = (p, l, fov, drift = 0.35) => ({ p: V3(...p), l: V3(...l), fov, drift });
    function studioShots() {
      const s = info.studio;
      const C = (s && s.cams) || [];
      const view = (i, fallback) => (C[i] && C[i].view ? shot([C[i].view.x, C[i].view.y, C[i].view.z], C[i].view.look, C[i].view.fov) : fallback);
      const out = {
        wall: view(0, shot([0.9, 1.85, 3.4], [-0.8, 3.4, -12], 52)),
        podiums: view(1, shot([-1.6, 1.7, 0.1], [5.6, 1.35, -6.2], 44)),
        host: view(2, shot([-3.7, 1.75, -2.2], [-8.4, 1.35, -5.6], 40)),
        crane: view(3, shot([5.6, 6.6, 0.2], [-1.4, 1.2, -7.5], 56), 0.6),
        wide: shot([0, 5.2, 11.5], [-1, 2.6, -8], 50, 0.8),
      };
      if (s) s.podiums.forEach(([x, z], i) => {
        const f = Math.atan2(-4 - x, 2 - z), dx = Math.sin(f), dz = Math.cos(f);
        // from in front and off to the stage side, a little above head height, so the face clears the podium's screen
        out["pod" + i] = shot([x + dx * 4.0 - dz * 1.3, 3.05, z + dz * 4.0 + dx * 1.3], [x - dx * 0.7, 1.35, z - dz * 0.7], 40, 0.25);
      });
      return out;
    }
    function cardShots() {
      const T = (info.cards || []).find(t => t.code) || (info.cards || [])[0];
      if (!T) return { top: shot([-5, 3.4, -0.8], [-5, 0.78, -3], 48) };
      const v = T.v || {}, n = T.chairs.length;
      const mine = v.mySeat != null && T.chairs[v.mySeat] ? v.mySeat : 0;
      const ch = T.chairs[mine], nx = ch.sp.nx, nz = ch.sp.nz;
      const out = {
        // over your shoulder: behind your chair and a bit to the side, looking down at the felt
        // (straight behind and above your own chair: you step out of the picture, so nobody's back fills the view)
        mine: shot([ch.x + nx * 0.7, 2.05, ch.z + nz * 0.7], [(ch.x + T.x) / 2 - nx * 0.25, 0.78, (ch.z + T.z) / 2 - nz * 0.25], 54, 0.08),
        // high over the felt, under the table lamp's shade
        top: shot([T.x + nx * 1.05, 2.25, T.z + nz * 1.05], [T.x - nx * 0.3, 0.78, T.z - nz * 0.3], 60, 0.15),
        wide: shot([T.x + nx * 3.0 + nz * 2.6, 3.1, T.z + nz * 3.0 - nx * 2.6], [T.x, 0.85, T.z], 46, 0.5),   // high enough to see over the heads
        room: shot([0, 3.0, 8.0], [T.x * 0.6, 0.9, T.z], 55, 0.7),
      };
      for (let i = 0; i < n; i++) {
        const c = T.chairs[i];
        out["seat" + i] = shot([T.x - c.sp.nx * 1.55, 1.45, T.z - c.sp.nz * 1.55], [c.x, 0.95, c.z], 42, 0.15);
      }
      out.T = T;
      return out;
    }
    let shots = {};
    const now = () => performance.now() / 1000;
    function cut(name, hold) {
      if (!shots[name]) return;
      if (D.name !== name) { D.name = name; D.shot = shots[name]; D.t0 = now(); snap = true; }
      D.until = now() + hold;
    }
    // Something happened in the game: pick the shot that shows it.
    D.cue = () => {
      shots = room === "studio" ? studioShots() : cardShots();
      if (D.mode !== "auto" || now() < D.lockUntil) return;
      if (room === "studio") {
        const s = info.studio;
        const v = s && s.v;
        if (!v || !v.started) { if (!D.name || D.name.startsWith("pod")) cut("crane", 8); D.phase = null; return; }
        const slots = s.slots || [];
        const lit = slots.findIndex(r => r && r.lamp === "buzz");
        const turn = lit >= 0 ? lit : slots.findIndex(r => r && r.lamp === "turn");
        const key = lit >= 0 ? "b" + lit : turn >= 0 ? "t" + turn : "";
        if (v.over && D.phase !== "over") { D.phase = "over"; cut("podiums", 7); return; }
        if (key && key !== D.lamp) { D.lamp = key; D.phase = v.phase; cut("pod" + (lit >= 0 ? lit : turn), lit >= 0 ? 4.5 : 3.5); return; }
        if (!key) D.lamp = null;
        if (v.phase !== D.phase) { D.phase = v.phase; if (!D.name.startsWith("pod") || now() > D.until) cut("wall", 9); }
      } else {
        const T = shots.T, v = T && T.v;
        if (!v || !v.started) { if (!D.name) cut("wide", 8); return; }
        const turn = v.over ? null : v.turn;
        const hand = `${v.handNo}:${(v.board || []).length}:${v.phase}`;
        if (v.over && D.phase !== "over") { D.phase = "over"; cut("top", 8); return; }
        D.phase = v.phase;
        if (turn !== D.turn) {
          D.turn = turn;
          if (turn != null && turn === v.mySeat) cut("mine", 30);
          else if (turn != null) cut("seat" + turn, 3.2);
          return;
        }
        if (hand !== D.hand) { D.hand = hand; if (!(turn != null && turn === v.mySeat)) cut("top", 4); }
      }
    };
    // Nothing new for a while: a slow round of the other shots, back to the main one in between.
    D.idleCut = () => {
      if (D.mode !== "auto" || now() < D.until) return;
      if (room === "studio") {
        const v = info.studio && info.studio.v;
        const round = v && v.started ? ["wall", "podiums", "wall", "host", "wall", "crane"] : ["crane", "wide", "podiums", "host"];
        D.idle = (D.idle + 1) % round.length;
        cut(round[D.idle], round[D.idle] === "wall" ? 10 : 6);
      } else {
        const T = shots.T, v = T && T.v;
        if (v && v.started && !v.over && v.turn === v.mySeat) { cut("mine", 30); return; }
        const round = ["top", "wide", "mine", "room"];
        D.idle = (D.idle + 1) % round.length;
        cut(round[D.idle], 7);
      }
    };
    D.start = () => { D.cue(); if (!D.name) cut(room === "studio" ? "crane" : "wide", 6); };
    D.current = () => D.shot;
    D.lockUntil = 0;
    D.force = (name, hold = 600) => { D.lockUntil = now() + hold; shots = room === "studio" ? studioShots() : cardShots(); cut(name, hold); return Object.keys(shots); };
    return D;
  }

  // free orbit (drag), shared with the director's shot as the starting point
  const orbit = { yaw: 0, pitch: 0.3, dist: 6, target: V3(0, 1, 0), lastInput: 0 };
  let snap = true;
  const camPos = V3(0, 3, 8), camLook = V3(0, 1, 0);
  let camFov = 50;
  function intoOrbit() {
    const d = camPos.clone().sub(camLook);
    orbit.target.copy(camLook);
    orbit.dist = Math.max(1.5, Math.min(18, d.length()));
    orbit.yaw = Math.atan2(d.x, d.z);
    orbit.pitch = Math.asin(Math.max(-0.99, Math.min(0.99, d.y / d.length())));
  }
  function setMode(m) {
    if (director.mode === m) return;
    director.mode = m;
    if (m === "free") intoOrbit();
    else { director.name = ""; director.start(); }
    api.onCam && api.onCam(m);
  }
  function placeCamera(dt, t) {
    const aspect = camera.aspect || 1.6;
    if (director.mode === "auto") {
      if (performance.now() / 1000 > director.until) director.idleCut();
      const s = director.current();
      if (s) {
        const age = performance.now() / 1000 - director.t0;
        const side = V3(s.l.z - s.p.z, 0, s.p.x - s.l.x).normalize();
        const k = Math.sin(age * 0.11) * s.drift;          // a slow drift sideways and a hint of push in
        const p = s.p.clone().addScaledVector(side, k).lerp(s.l, Math.min(0.06, age * 0.004));
        if (snap) { camPos.copy(p); camLook.copy(s.l); snap = false; }
        else { camPos.lerp(p, Math.min(1, dt * 3)); camLook.lerp(s.l, Math.min(1, dt * 3)); }
        camFov = s.fov;
      }
    } else {
      const cp = Math.cos(orbit.pitch);
      const want = V3(Math.sin(orbit.yaw) * cp, Math.sin(orbit.pitch), Math.cos(orbit.yaw) * cp).multiplyScalar(orbit.dist).add(orbit.target);
      want.y = Math.max(0.35, want.y);
      camPos.lerp(want, Math.min(1, dt * 10));
      camLook.lerp(orbit.target, Math.min(1, dt * 10));
      if (performance.now() - orbit.lastInput > 45000) setMode("auto");     // left alone for a while: back to the director
    }
    // a tall or square window (a phone held upright) sees as much across as a wide one would, not a thin slice
    const want = aspect < 1.5 ? 2 * Math.atan(Math.tan(camFov * Math.PI / 360) * 1.5 / aspect) * 180 / Math.PI : camFov;
    const fov = Math.min(80, want);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    void t;
  }

  // ---- Build the room ---------------------------------------------------------------------------------------------------
  const base = new URL("./", import.meta.url);
  const list = await fetch(new URL("rooms/rooms.json", base), { cache: "no-cache" }).then(r => r.json()).catch(() => ({ rooms: [] }));
  const area0 = (list.rooms || []).find(a => a.id === room) || { id: room, name: room };
  const area = { id: area0.id, name: area0.name || room, file: room + ".js", v: area0.v || "1", hall: false };
  setTier(mobile ? "low" : "medium");
  const mod = await import(new URL(`rooms/${area.file}?v=${area.v}`, base).href);
  const { kit, R } = makeKit(engine, area);
  kit.live = live;
  kit.solo = {
    studio: s => { info.studio = s; placeStudio(s); director.cue(); },
    cards: tables => { info.cards = tables; director.cue(); },
    seated: new Map(),            // the room's own seated stand-ins (Card Room): hidden like people when the camera is on them
  };
  await mod.default.build(kit);
  R.finish();
  R.root.updateMatrixWorld(true);
  try { dressLook(R, room); } catch (e) { console.warn("3D view look:", e); }
  if (R.batchStatic) { try { R.batchStatic(); } catch (e) { console.warn("3D view batch:", e); } }   // one mesh per material, as main.js does
  const baker = makeBaker(R, { quality: gfx.tier });
  try { baker.bakeAll(); } catch (e) { console.warn("3D view bake:", e); }
  R.bakeLamps = baker.lamps;
  R.rebake = () => { try { baker.bakeAll(); } catch { /* fine */ } lightPool.setLamps(R.bakeLamps); };
  R.setBakeScale = k => { R.bakeK = k; setBakeScale(k); };
  let later = new Set(), laterT = 0;
  R.bakeLater = o => { later.add(o); clearTimeout(laterT); laterT = setTimeout(() => { const l = later; later = new Set(); l.forEach(x => { try { baker.bakeObject(x); } catch { /* fine */ } }); }, 120); };

  scene.add(R.root);
  scene.background = new THREE.Color(R.sky?.color || "#0b0a12");
  scene.fog = R.sky?.fog ? new THREE.Fog(R.sky.color || "#0b0a12", R.sky.fog[0], R.sky.fog[1]) : null;
  renderer.toneMappingExposure = R.exposure ?? 1.4;
  gfx.enterRoom(R);
  lightPool.setLamps(R.bakeLamps || []);
  setBakeScale(R.bakeK ?? 1);
  for (const fn of R.enters) { try { fn(); } catch (e) { console.warn("3D view room:", e); } }

  // ---- Input: drag to orbit, pinch or scroll to zoom, click things -------------------------------------------------------
  const ptrs = new Map();
  let downAt = null, pinch = 0;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  canvas.style.touchAction = "none";
  const onDown = e => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) downAt = { x: e.clientX, y: e.clientY, moved: 0 };
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine */ }
  };
  const onMove = e => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (downAt) downAt.moved += Math.abs(dx) + Math.abs(dy);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) { setMode("free"); orbit.dist = Math.max(1.5, Math.min(18, orbit.dist * pinch / Math.max(1, d))); }
      pinch = d;
      orbit.lastInput = performance.now();
      return;
    }
    if (downAt && downAt.moved > 6) {
      setMode("free");
      orbit.yaw -= dx * 0.006;
      orbit.pitch = Math.max(0.05, Math.min(1.3, orbit.pitch + dy * 0.005));
      orbit.lastInput = performance.now();
    }
  };
  const onUp = e => {
    const was = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = 0;
    if (was && downAt && downAt.moved <= 6 && ptrs.size === 0) clickAt(e);
    if (ptrs.size === 0) downAt = null;
  };
  const onWheel = e => {
    e.preventDefault();
    setMode("free");
    orbit.dist = Math.max(1.5, Math.min(18, orbit.dist * (1 + Math.sign(e.deltaY) * 0.1)));
    orbit.lastInput = performance.now();
  };
  function clickAt(e) {
    if (!R.clicks.length) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(R.clicks.map(c => c.mesh), true);
    for (const hit of hits) {
      const c = R.clicks.find(c => { let o = hit.object; while (o) { if (o === c.mesh) return true; o = o.parent; } return false; });
      if (c) { hub.clickAt = performance.now(); try { c.fn(hit, e); } catch (err) { console.warn("3D view click:", err); } return; }
    }
  }
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  // ---- Size, frames, pausing --------------------------------------------------------------------------------------------
  function applyOffset() {
    // the picture's centre moves into the part of the canvas the panel doesn't cover
    const pw = Math.min(safeRight, W * 0.5);
    if (pw > 0) camera.setViewOffset(W + pw, H, pw, 0, W, H);
    else camera.clearViewOffset();
    camera.aspect = (W + pw) / H;
    camera.updateProjectionMatrix();
  }
  function size() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    gfx.resize(W, H);
    applyOffset();
  }
  const ro = new ResizeObserver(() => size());
  ro.observe(canvas);
  size();

  const clock = new THREE.Timer();
  let on = false, raf = 0, lastDraw = 0, frames = 0, tAcc = 0, lastF = 0, slow = 0, fast = 0, lowered = 0, capped = false, since = performance.now();
  const frustum = new THREE.Frustum(), viewBox = new THREE.Matrix4(), sphere = new THREE.Sphere();
  function viewDist(m) {
    if (!m || !m.visible) return Infinity;
    if (!m.geometry) return 0;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    sphere.copy(m.geometry.boundingSphere).applyMatrix4(m.matrixWorld);
    if (!frustum.intersectsSphere(sphere)) return Infinity;
    return Math.max(0, sphere.center.distanceTo(camera.position) - sphere.radius);
  }
  function frame() {
    raf = 0;
    if (!on) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    clock.update();
    const dt = Math.min(0.05, clock.getDelta());
    const t = clock.getElapsed();
    for (const fn of R.frames) { try { fn(dt, t); } catch (e) { console.warn("3D view room:", e); } }
    camera.updateMatrixWorld();
    viewBox.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewBox);
    for (const s of R.screens) if (t >= s.next) {
      s.next = t + 1 / s.fps;
      const far = viewDist(s.mesh);
      if (far > 26) continue;
      if (far > 9) s.next = t + 3 / s.fps;
      s.t = t; s.redraw();
    }
    for (const a of people.values()) a.update(dt, 0, 0, {});
    placeCamera(dt, t);
    // Never film through someone's head: a person the camera is right behind (your own over-the-shoulder shot,
    // or a cut that lands at a chair) steps out of the picture until the camera moves on.
    for (const list of [people, kit.solo.seated]) for (const a of list.values()) {
      const p = a.group.position, dx = camera.position.x - p.x, dz = camera.position.z - p.z;
      a.group.visible = dx * dx + dz * dz > 0.95 * 0.95;
    }
    lightPool.update(dt, camLook.x, 1.6, camLook.z);
    gfx.tick(dt);
    const nowD = performance.now();
    if (nowD - lastDraw < 1000 / 62 - 1) return;            // never more than ~60 frames a second
    lastDraw = nowD;
    gfx.render();
    // Keeping it smooth, like the Hangout: under 45 frames a second for a while, a graphics step down, then fewer pixels
    if (nowD - lastF > 500) { frames = 0; tAcc = nowD; }
    lastF = nowD;
    frames++;
    if (nowD - tAcc > 2000) {
      const rate = frames * 1000 / (nowD - tAcc);
      frames = 0; tAcc = nowD;
      const settling = nowD - since < 3000;
      if (lowered && !settling) { if (rate < lowered * 1.1) capped = true; lowered = 0; }
      if (rate < 45 && !settling && !capped) {
        if (++slow >= 2) {
          slow = 0;
          const i = TIER_ORDER.indexOf(gfx.tier);
          if (i > 0) { setTier(TIER_ORDER[i - 1]); gfx.enterRoom(R); }
          else if (gfx.lower()) lowered = rate;
        }
      } else slow = 0;
      if (rate >= 57 && !settling && gfx.scale < 1 && !capped && !lowered) { if (++fast >= 5) { fast = 0; gfx.raise(); } }
      else fast = 0;
    }
  }

  const api = {
    onCam: null,
    tier: () => TIERS[gfx.tier].name,
    feed(code, v) {
      const changed = code !== hub.code;
      hub.code = code || null;
      hub.v = v || null;
      if (changed || !hub.shared) {
        hub.shared = sharedFor(hub.code);
        for (const s of hub.socks) if (s.room === SHARED[room]) s.push();
      }
      for (const s of hub.socks) if (s.room && s.room === hub.code) s.push();
    },
    active(yes) {
      yes = !!yes;
      if (yes === on) return;
      on = yes;
      if (on) { since = performance.now(); size(); clock.reset?.(); lastF = 0; if (!director.name) director.start(); if (!raf) raf = requestAnimationFrame(frame); }
      else if (raf) { cancelAnimationFrame(raf); raf = 0; }
    },
    auto() { setMode("auto"); },
    /** Hold one of the director's shots (tests, screenshots): returns every shot name. */
    shot(name, hold) { setMode("auto"); return director.force(name, hold); },
    /** Keep the middle of the picture clear of a panel over the canvas: { right } in CSS pixels. */
    frame({ right = 0 } = {}) { safeRight = Math.max(0, right | 0); applyOffset(); },
    get mode() { return director.mode; },
    dispose() {
      api.active(false);
      ro.disconnect();
      for (const fn of R.leaves) { try { fn(); } catch { /* fine */ } }
      for (const s of [...hub.socks]) s.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      R.root.traverse(o => { o.geometry?.dispose?.(); for (const m of [].concat(o.material || [])) m.dispose?.(); });
      renderer.dispose();
    },
  };
  return api;
}

const HOST_LOOK = cleanLook({ style: "beard", body: "#1a1b26", accent: "#c89b3c", skin: "#e0ac69", hat: "tophat", face: "smile" });

/** A look picked from a name, so a bot or player always looks the same (same idea as the card room's stand-ins). */
function lookFor(seed) {
  let n = 7;
  for (const c of String(seed)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const pick = (a, k) => a[(n >>> k) % a.length];
  const styles = (STYLES || []).map(s => s.id);
  return cleanLook({ style: styles.length ? pick(styles, 0) : undefined, body: pick(BODY_COLORS, 3), accent: pick(ACCENT_COLORS, 7),
    skin: pick(SKIN_COLORS.slice(0, 6), 11), hat: (n >>> 15) % 3 ? "none" : pick(HATS, 17), face: "natural" });
}
