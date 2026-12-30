// ACE Hangout: the shared 3D lobby. This file runs the world: the renderer and camera, walking (keyboard, mouse,
// phone joystick), the rooms (plug-in modules in rooms/, built with kit.js), other players (avatar.js) over the games
// server (server/games/hangout.py), proximity voice (voice.js), chat, emotes and starting games from the arcade.
import * as THREE from "../shared/vendor/three-ace.min.js";
import { Avatar, cleanLook, randomLook, HATS, FACES, BODY_COLORS, ACCENT_COLORS, SKIN_COLORS, EMOTES, STYLES as CHARACTERS, preloadStyle } from "./avatar.js?v=20261227rf";
import { makeKit, canvasSharp, CANVAS_SHARP } from "./kit.js?v=20261229hw";
import { dressLook } from "./look.js?v=20261211sq";
import { Voice } from "./voice.js?v=20261229vc";
import { makeGfx, TIERS, ORDER as TIER_ORDER } from "./gfx.js?v=20261223ss2";
import { makeAudio } from "./audio.js?v=20261229vc";
import { makeBaker, makeLightPool, setBakeScale } from "./bake.js?v=20261223k";
import { STYLES as MOVES, STYLE_IDS as MOVE_IDS, stepMove } from "./move.js?v=20261227rf";
import { makePad } from "./pad.js?v=20261229ef";

const V = "20261229vc";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const DC = window.AceDiscord || null;
const Live = window.AceLive;
const mobile = matchMedia("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const WALK = 4.6, RADIUS = 0.34;
const SUBSTEP = 1 / 120;          // longest slice of walking maths per step (see step())
/** How much of the way to move this frame when easing towards something at `rate`: the same feel at any frame rate
 *  (Math.min(1, dt * rate) gets jumpier as frames get slower). */
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
/** A critically damped spring: o[key] glides to `to` and keeps its speed from frame to frame (stored in o[key + "V"]),
 *  so a target that moves mid-glide bends the motion smoothly instead of restarting it with a jolt. This is what
 *  Roblox's smooth zoom uses. `w` is how snappy it is (bigger = quicker; about 4 / w seconds to settle). Exact for
 *  any dt, so it behaves the same at 30 or 144 frames a second. Returns the new value. */
function spring(o, key, to, w, dt) {
  const vk = key + "V", x0 = o[key] - to, v0 = o[vk] || 0;
  const e = Math.exp(-w * dt), j = (v0 + w * x0) * dt;
  o[vk] = (v0 - w * j) * e;
  return (o[key] = to + (x0 + j) * e);
}
const parentDC = (() => { try { return window.parent !== window && window.parent.AceDiscord && window.parent.AceDiscord.hub ? window.parent.AceDiscord : null; } catch { return null; } })();

// ---- Renderer -------------------------------------------------------------------------------------------------------
const canvas = $("world");
let renderer;
try {
  // alpha: a room can cut a see-through hole in the canvas (kit.hole) to show a web page lined up behind it (the cinema's YouTube player).
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: true, powerPreference: "high-performance" });
} catch (e) {
  $("boot").innerHTML = `<div class="boot-card"><h1>ACE Hangout</h1><p>Your browser couldn't start 3D graphics (WebGL). Try another browser, or turn on hardware acceleration.</p><a class="btn" href="../">Back to ACE Games</a></div>`;
  throw e;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 220);

// ---- Settings (kept per browser) ----------------------------------------------------------------------------------------
const SETTINGS_KEY = "ace-hangout-settings";
const settings = (() => {
  const d = { move: "roblox", gfx: mobile ? "low" : "medium", music: 0.35, sfx: 0.8, sens: 1, fov: 78, invert: false, players: "show", hidden: [], fly: false, noclip: false, fps: "60",
    follow: mobile,   // follow: the camera swings round behind you as you walk (Roblox's "Follow" camera, its phone default)
    // voice (Dec 29): all-voices volume, push-to-talk, chosen mic, Chrome echo fix, lower the film while people talk,
    // and per-person volumes {playerId: 0..2} (0 = muted by you)
    voiceVol: 1, ptt: false, mic: "", echoFix: true, duck: true, voicePeople: {} };
  try { return { ...d, ...JSON.parse(Live.store.get(SETTINGS_KEY) || "{}") }; } catch { return d; }
})();
if (!MOVES[settings.move]) settings.move = "roblox";
if (!TIERS[settings.gfx]) settings.gfx = "medium";
const saveSettings = () => Live.store.set(SETTINGS_KEY, JSON.stringify(settings));
const style = () => MOVES[settings.move];
if (!Array.isArray(settings.hidden)) settings.hidden = [];
if (!settings.voicePeople || typeof settings.voicePeople !== "object") settings.voicePeople = {};
/** Players whose bodies you've hidden (everyone, or one at a time from the players list): their name tags stay. */
const bodyHidden = id => settings.players === "hide" || settings.hidden.includes(String(id));

const gfx = makeGfx({ renderer, scene, camera, mobile });
const audio = makeAudio();
audio.setVolume("music", settings.music);
audio.setVolume("sfx", settings.sfx);
function resize() {
  gfx.resize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
// Baked lighting (bake.js, STYLE.md): rooms' point and spot lights are worked out once onto the room and switched off;
// this pool of real lights follows the lamps nearest you, so people and moving things are still lit.
const EXPORT = new URLSearchParams(location.search).has("export") || new URLSearchParams(location.search).has("nobake");   // ?nobake: compare with live lights
const lightPool = makeLightPool(scene, 4);
const POOL_SIZE = { low: 2, medium: 3, high: 4 };
function setTier(t) { Avatar.shadows = t === "high"; gfx.setTier(t); lightPool.setSize(POOL_SIZE[gfx.tier] ?? 3); resize(); }
setTier(settings.gfx);

// ---- State ------------------------------------------------------------------------------------------------------------
const store = Live.store;
let look = (() => { try { return cleanLook(JSON.parse(store.get("ace-hangout-look") || "null") || randomLook()); } catch { return cleanLook(randomLook()); } })();
const me = { id: Live.playerId(), name: Live.name() || "", avatar: null };
const player = { x: 0, z: 0, y: 0, lift: 0, vx: 0, vz: 0, vy: 0, f: 0, speed: 0, air: false, coyote: 0, buffer: 0, ground: 0, crouch: false, sprint: false, seat: null };
const CAM0 = innerWidth < innerHeight ? 7.4 : 5.6;    // a phone held upright sees a narrow slice, so the camera starts further back (you filled the screen)
const cam = { yaw: 0, pitch: 0.32, dist: CAM0, want: CAM0, cd: CAM0, view: 0, dip: 0, bobT: 0, eye: 1.62, fx: 0, fy: 0, fz: 0, placed: false };
const S = {
  fastRuns: 0,
  areas: new Map(), order: [], start: "lounge", lastState: null, clockOffset: 0, clockSamples: [], hidden: new Set(), built: new Map(), area: null, R: null,
  people: new Map(), tables: [], socket: null, connected: false, joined: false, launchSeen: -1, chatSeen: -1,
  doorCool: 0, onDoor: null, entering: false, editing: false, panel: null, dcSpeaking: new Map(),
  links: new Map(), paused: false, hooks: { area: [], frame: [], state: [] },
};
me.avatar = new Avatar(look, me.name);
me.avatar.tag.visible = false;            // you know your own name; your chat bubbles still show
scene.add(me.avatar.group);
gfx.hide(me.avatar.group);

// ---- Rooms ------------------------------------------------------------------------------------------------------------
const engine = {
  /** Change the music right now (kit.music(mood, true), e.g. the lounge jukebox). */
  setMusic(mood) { audio.start(); audio.setMood(mood); },
  mobile,
  get quality() { return gfx.tier; },
  shadowsChanged: () => gfx.shadowsChanged(),
  hasArea: id => S.areas.has(id),
  areaName: id => S.areas.get(id)?.name || id,
  isHidden: game => S.hidden.has(game),
  launch: (game, title) => launch(game, title),
  watch: (game, room) => { if (/^[a-z]+$/.test(game) && /^[A-Z]{4}$/.test(room)) goToGame(game, room, false, true); },
  /** Take a seat in a game that's on (a live table): opens it over the Hangout like a cabinet game. */
  sit: (game, room) => { if (/^[a-z]+$/.test(game) && /^[A-Z]{4}$/.test(room)) goToGame(game, room, false, false); },
  /** Games being played right now in any world (Hangout, Minecraft, Roblox) for a game id: [{room, seats, watchers,
   *  inGame, status}] (server/worlds.py, fetched every few seconds). */
  liveTables: game => S.tables.filter(t => t.game === game && t.room && t.seats.length),
  sendCustom(area, k, d) { if (S.connected && area === S.area) S.socket.emit("live", { t: "x", k, d }); },
  me: () => ({ id: me.id, name: me.name, look }),
  peopleIn: area => [...S.people.values()].filter(p => p.online && p.area === area).map(p => ({ id: p.id, name: p.name, look: p.look, x: p.cur.x, z: p.cur.z })),
  toast: (t, ms) => toast(t, ms),
  openExternal: url => openExternal(url),
  focus: (area, o) => focus(area, o),
  panel: p => openPanel(p),
  clan: () => clan(),
  // A door with an id ("lounge.north") can be linked to a door in another room by the world map (rooms.json "world").
  linkOf: id => { const t = S.links.get(id); return t ? { to: t.split(".")[0], door: t } : null; },
  /** Every room: [{ id, name, hall }] (hall: false keeps a room off the hallway). The hallway builds its doors from this. */
  areas: () => [...S.areas.values()].filter(a => !a.id.startsWith("build-")).map(a => ({ id: a.id, name: a.name, hall: a.hall, saved: a.file === "_data.js" })),
  /** Every door id the world map links to something ("lounge.north", "myroom.3"). */
  linkedDoors: () => [...S.links.keys()],
  /** Ask the games server to change something in the hangout (room modules: type "screen" etc.). Resolves to the error text or null. */
  action: (area, type, data) => new Promise(res => {
    if (!S.connected || area !== S.area) { res("The games server is offline."); return; }
    S.socket.emit("action", { ...data, type, area }, r => res(r && r.error ? r.error : null));
  }),
  /** The latest server state (rooms read their own part of it, e.g. state.screens[area]). */
  state: () => S.lastState,
  /** Seconds on the games server's clock (for things everyone must see at the same moment, like a film's position). */
  serverTime: () => Date.now() / 1000 + S.clockOffset,
  /** Put yourself somewhere in the room you're in (a cinema seat), facing a way, and maybe play an emote ("sit"). */
  teleport(area, p) {
    if (area !== S.area) return;
    player.x = p.x; player.z = p.z; player.vy = 0; player.lift = 0;
    // A seat (kit.seat passes its height): stand on whatever the seat stands on (a cinema step), and stay put in it even
    // when it's inside a block (a sofa), until you walk off. Anything else lands on the floor as before.
    player.y = p.seat ? groundAt(p.x, p.z, Math.max(0, p.seat - 0.25)) : 0;
    player.seat = p.seat ? { x: p.x, z: p.z } : null;
    if (p.facing !== undefined) { player.f = p.facing; cam.yaw = p.facing + Math.PI; }
    sendMove(true);
  },
  emote: e => emote(e),
  /** Is this mesh on screen and within far metres? Rooms use it to skip redrawing canvases nobody can see. */
  inView: (mesh, far = 26) => viewDist(mesh) <= far,
  /** The 3D view's camera and canvas (a room lining a web page up with a screen, like the cinema's YouTube player). */
  camera, canvas,
};

async function loadAreas() {
  const [list, hidden] = await Promise.all([
    fetch("rooms/rooms.json?v=" + V, { cache: "no-cache" }).then(r => r.json()),
    fetch("../hidden.json?t=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
  ]);
  S.start = list.start || "lounge";
  addAreas(list.rooms || []);
  (hidden.hidden || []).forEach(g => S.hidden.add(g));
  // Rooms kept on the games server (made in build mode) and the world map's door links. Both optional.
  const extra = async (path, use) => {
    if (!path || !window.io) return;
    try {
      const ctl = new AbortController();
      setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(Live.SERVER + path, { cache: "no-store", signal: ctl.signal });
      if (r.ok) use(await r.json());
    } catch { /* server off: the built-in rooms still work */ }
  };
  await Promise.all([
    extra(list.server, d => addAreas(d.rooms || [])),
    extra(list.world, d => setLinks(d.links || [])),
  ]);
}

/** Rooms: [{ id, name, file (module in rooms/, default <id>.js), v, data (object or URL, passed to build(kit, data)) }]. */
function addAreas(rooms) {
  let changed = false;
  for (const a of rooms) {
    if (!/^[a-z0-9-]{1,24}$/.test(a.id || "")) continue;
    const old = S.areas.get(a.id);
    if (!old) S.order.push(a.id);
    if (!old || old.name !== (a.name || a.id)) changed = changed || !a.id.startsWith("build-");
    S.areas.set(a.id, { id: a.id, name: a.name || a.id, file: a.file || a.id + ".js", v: a.v || V, data: a.data, hall: a.hall !== false });
  }
  if (changed) staleHall();
}
/** The hallway grows a door for every room, so it's built again when rooms or door links change. */
function staleHall() {
  for (const [id, R] of [...S.built]) if (id === "hallway" || id === "lounge") { if (S.area !== id) { S.built.delete(id); disposeRoom(R); } else S.hallStale = true; }
}
/** Free a built room's graphics memory (geometry, textures, the floor mirror, its light probe). Anything shared that is
 *  still used elsewhere is simply uploaded again by three.js the next time it's drawn. */
function disposeRoom(R) {
  if (!R) return;
  R.root.traverse(o => {
    o.geometry?.dispose?.();
    for (const m of [].concat(o.material || [])) { for (const v of Object.values(m)) if (v && v.isTexture) v.dispose(); m.dispose?.(); }
  });
  R.mirror?.dispose?.();
  R.envRT?.dispose?.(); R.envRT = null; R.envTex = null;
}
/** Door links: [{ a: "lounge.north", b: "casino.main" }], both ways. */
function setLinks(links) {
  const before = JSON.stringify([...S.links]);
  S.links.clear();
  for (const l of links) if (l && l.a && l.b) { S.links.set(String(l.a), String(l.b)); S.links.set(String(l.b), String(l.a)); }
  if (JSON.stringify([...S.links]) !== before) staleHall();
}

/** Build a room (once: the result is kept in S.built). A build already under way (preloadNext started it in the
 *  background) is shared, so walking through the door mid-build waits for it instead of building the room twice. */
const building = new Map();
function build(id) {
  if (S.built.has(id)) return Promise.resolve(S.built.get(id));
  if (!building.has(id)) building.set(id, buildRoom(id).finally(() => building.delete(id)));
  return building.get(id);
}
async function buildRoom(id) {
  const area = S.areas.get(id);
  if (!/^[A-Za-z0-9_.-]+\.js$/.test(area.file)) throw new Error("Bad room file name.");
  const mod = await import(`./rooms/${area.file}?v=${area.v}`);
  let data = area.data;
  if (typeof data === "string") data = await fetch(data.startsWith("/api/") ? Live.SERVER + data : data, { cache: "no-store" }).then(r => r.json());
  const { kit, R } = makeKit(engine, area);
  await mod.default.build(kit, data);
  R.finish();
  R.root.updateMatrixWorld(true);
  safe(dressLook, R, id, { userRoom: !!area.data });
  if (R.batchStatic && !new URLSearchParams(location.search).has("export")) safe(R.batchStatic);   // kit.batchStatic(): one mesh per material
  if (!EXPORT) {
    const baker = makeBaker(R, { quality: gfx.tier });
    safe(() => baker.bakeAll());
    R.bakeLamps = baker.lamps;
    R.rebake = () => { safe(() => baker.bakeAll()); if (S.R === R) lightPool.setLamps(R.bakeLamps); };
    let later = new Set(), timer = 0;
    R.setBakeScale = k => { R.bakeK = k; if (S.R === R) setBakeScale(k); };
    R.bakeLater = o => { later.add(o); clearTimeout(timer); timer = setTimeout(() => { const l = later; later = new Set(); l.forEach(x => safe(() => baker.bakeObject(x))); }, 120); };
  }
  S.built.set(id, R);
  return R;
}

async function enterArea(id, from, toDoor) {
  if (S.entering || !S.areas.has(id)) return;
  S.entering = true;
  const fade = $("fade");
  if (S.area) { fade.classList.add("on"); await sleep(260); }
  let R;
  try { R = await build(id); }
  catch (e) {
    console.error("Hangout: room", id, e);
    toast(`The ${engine.areaName(id)} couldn't load. ${e.message || ""}`, 5000);
    fade.classList.remove("on");
    S.entering = false;
    return;
  }
  endFocus(true); clearHover();
  if (S.R) { scene.remove(S.R.root); S.R.leaves.forEach(fn => safe(fn)); }
  if (S.hallStale && S.area && S.area !== id && (S.area === "hallway" || S.area === "lounge")) { S.built.delete(S.area); disposeRoom(S.R); S.hallStale = false; }
  S.area = id; S.R = R;
  S.built.delete(id); S.built.set(id, R);          // most recently used last
  forgetOldRooms();
  scene.add(R.root);
  scene.background = new THREE.Color(R.sky?.color || "#0b0a12");
  scene.fog = R.sky?.fog ? new THREE.Fog(R.sky.color || "#0b0a12", R.sky.fog[0], R.sky.fog[1]) : null;
  renderer.toneMappingExposure = R.exposure ?? 1.4;
  const door = (toDoor && R.doors.find(d => d.id === toDoor)) || (from && R.doors.find(d => d.to === from));
  const at = door ? door.arrive : R.spawns[0] || { x: 0, z: 0, facing: 0 };
  player.x = at.x; player.z = at.z; player.f = at.facing; player.y = 0; player.lift = 0; player.vy = 0; player.vx = 0; player.vz = 0; player.air = false;
  if (door) stepClearOfDoor(R, at, door);
  cam.yaw = at.facing + Math.PI; cam.placed = false;
  gfx.enterRoom(R);
  lightPool.setLamps(R.bakeLamps || []);
  setBakeScale(R.bakeK ?? 1);
  S.enteredAt = performance.now();
  audio.setMood(R.music || (["lounge", "arcade", "trophies", "casino"].includes(id) ? id : "chill"));
  S.doorCool = 0.8; S.onDoor = door || null;
  R.enters.forEach(fn => safe(fn));
  if (S.lastState) R.states.forEach(fn => safe(fn, S.lastState));
  $("areaName").textContent = engine.areaName(id);
  if (S.connected) S.socket.emit("action", { type: "area", area: id, p: [player.x, player.z, player.f] });
  sendMove(true);
  drawPeople();
  S.hooks.area.forEach(fn => safe(fn, id, R));
  // Warm the room up behind the black fade: three.js turns each new kind of material into a shader program the first
  // time it's drawn, which froze the first frame in a new room for a moment (a hitch just as the fade lifted).
  // compileAsync builds them all now, in parallel where the browser can, and the fade lifts once they're ready
  // (or after 1.5 s at most, so a slow graphics card never keeps you in the dark).
  if (!R.warmed) {
    R.warmed = true;
    try { await Promise.race([renderer.compileAsync(scene, camera), sleep(1500)]); } catch { /* drawn the old way */ }
  }
  await sleep(40);
  fade.classList.remove("on");
  S.entering = false;
}

// Coming in through a door you land 2.4 m in front of it, so the wall behind keeps the camera close and your own
// back filled the screen (a phone held upright worst of all). Walk the arrival on into the room, up to 2 m on a
// portrait screen and 1 m otherwise, while the way is clear: nothing to bump into, no other door, inside the room.
function stepClearOfDoor(R, at, from) {
  const more = innerWidth < innerHeight ? 2 : 1, fx = Math.sin(at.facing), fz = Math.cos(at.facing);
  const b = R.bounds;
  let ok = 0;
  for (let t = 0.2; t <= more + 1e-6; t += 0.2) {
    const x = at.x + fx * t, z = at.z + fz * t;
    if (b && (Math.abs(x) > b.w / 2 - 1 || Math.abs(z) > b.d / 2 - 1)) break;
    if (R.doors.some(d => d !== from && Math.hypot(d.x - x, d.z - z) < 1.6)) break;
    const [cx, cz] = collide(x, z, 0);
    if (Math.hypot(cx - x, cz - z) > 1e-4) break;
    ok = t;
  }
  ok = Math.max(0, ok - 0.4);                               // a little short of whatever stopped it
  player.x = at.x + fx * ok; player.z = at.z + fz * ok;
}

// ---- Getting the next room ready (computers only) ------------------------------------------------------------------
// The first visit to a room has to build it (shapes, pictures, baked light), which can keep the fade dark for a second
// or two. While you stand still for a few seconds, the room behind the nearest door is built quietly in the
// background, so walking through it is as quick as going back to a room you've been in. Phones skip this: they keep
// fewer rooms in memory (KEEP_ROOMS) and the extra building costs battery.
let stillSince = performance.now(), preloading = false;
function preloadNext() {
  if (mobile || preloading || S.entering || S.playing || S.unloaded || !S.R || document.hidden) return;
  if (performance.now() - stillSince < 3000 || performance.now() - (S.enteredAt || 0) < 4000) return;
  if (S.built.size >= KEEP_ROOMS - 1) return;          // never push out a room you were just in
  const next = S.R.doors
    .filter(d => d.open && d.to && S.areas.has(d.to) && !S.built.has(d.to))
    .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0];
  if (!next) return;
  preloading = true;
  const go = () => build(next.to).catch(e => console.warn("Hangout: couldn't get", next.to, "ready:", e)).finally(() => { preloading = false; });
  (window.requestIdleCallback || setTimeout)(go, { timeout: 2000 });
}
setInterval(preloadNext, 1000);

function safe(fn, ...a) { try { return fn(...a); } catch (e) { console.warn("Hangout room:", e); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- Input -------------------------------------------------------------------------------------------------------------
const keys = new Set();
const joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
const gamepad = makePad();     // a game controller, if one is plugged in (pad.js; read once a frame by padFrame)
const typing = () => { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable); };
const frozen = () => !!(S.panel || S.editing || S.paused || S.focus || S.playing || S.settingsOpen);
const fps = () => style().view === "first" && !(settings.move === "blocky" && cam.view);     // a first-person style right now
// Controls on a computer. The Roblox style (the default): WASD walks relative to the camera, Space jumps, hold the RIGHT
// mouse button to turn the camera, scroll or I/O to zoom (all the way in is first person), Shift toggles shift lock,
// arrows turn the camera, double-tap W to sprint, C crouches. The first-person styles lock the mouse when you click and
// use Shift to walk quietly. E uses things, / or Enter chats. Phones keep the joystick and drag-to-look.
let lastTap = { k: "", t: 0 };
addEventListener("keydown", e => {
  if (S.playing) {                                          // the game over the Hangout has the keyboard,
    if (e.key === "Escape" && !typing()) closeGame();       // but Esc still works when the bar (not the game) has focus
    return;
  }
  if (typing()) {
    if (e.key === "Escape") { document.activeElement.blur(); closeChat(); }
    return;
  }
  if (e.key === "Escape" && !$("help").hidden) { $("helpClose").click(); return; }
  if (e.key === "Escape" && !$("launch").hidden) { $("launchStay").click(); return; }
  if (e.key === "Escape" && S.editing && !$("lookPanel").hidden && S.lookFirst === false) { $("lookDone").click(); return; }
  if (S.settingsOpen && e.key === "Escape") { closeSettings(); return; }
  if (S.panel && e.key === "Escape") { S.panel.close(); return; }
  if (S.panel?.travel && e.key === "Tab") { e.preventDefault(); S.panel.close(); return; }
  if (S.focus && e.key === "Escape") { endFocus(true); return; }
  if (S.panel || S.editing || S.playing || S.settingsOpen) return;
  const k = e.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", " ", "shift", "c", "control"].includes(k)) { keys.add(k); if (k !== "shift" && k !== "control") e.preventDefault(); }
  if (k === " " && !e.repeat) jump();
  if (["w", "arrowup"].includes(k) && !e.repeat) {               // double-tap forward to sprint
    const now = performance.now();
    if (lastTap.k === "w" && now - lastTap.t < 300) player.sprint = true;
    lastTap = { k: "w", t: now };
  }
  if (k === "e" || k === "f") useNearest();
  if (k === "enter" || k === "/" || k === "t") { e.preventDefault(); openChat(); }
  if (k === "m") toggleMute();
  if (k === "tab") { e.preventDefault(); openTravel(); }
  if (k === "shift" && !e.repeat && !mobile && settings.move === "roblox") toggleShiftLock();
  if ((k === "f5" || k === "v") && settings.move === "blocky") { e.preventDefault(); cycleView(); }
  if (k === "i" && !fps()) zoom(0.8);
  if (k === "o" && !fps()) zoom(1.25);
  if (/^[1-8]$/.test(k)) emote(Object.keys(EMOTES)[Number(k) - 1]);
});
addEventListener("keyup", e => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (k === "shift") keys.delete("shift");
});
addEventListener("blur", () => { keys.clear(); S.rmb = false; canvas.classList.remove("turning"); });

const MIN_ZOOM = 0.5, MAX_ZOOM = 14;
const firstPerson = () => fps() || (style().view !== "first" && cam.want <= 0.6);
const locked = () => document.pointerLockElement === canvas;
const wantLock = () => !S.focus && (S.shiftLock || firstPerson() || (settings.move === "blocky"));
function lock() {
  if (locked() || mobile) return;
  try {
    const p = canvas.requestPointerLock({ unadjustedMovement: true });
    if (p && p.catch) p.catch(() => { try { const q = canvas.requestPointerLock(); if (q && q.catch) q.catch(() => {}); } catch { /* not allowed here: dragging still turns the camera */ } });
  } catch { /* old browsers or a frame without pointer lock */ }
}
function unlock() { if (locked() && !wantLock()) document.exitPointerLock(); }
function zoom(f) {
  if (fps() || (settings.move === "blocky")) return;
  let z = cam.want * f;
  if (f < 1 && z < 1.1) z = MIN_ZOOM;                   // snap into first person
  if (f > 1 && cam.want <= MIN_ZOOM + 0.01) z = 1.6;     // and back out
  cam.want = clamp(z, MIN_ZOOM, MAX_ZOOM);
  if (!firstPerson()) cam.pitch = clamp(cam.pitch, -0.6, 1.3);
  if (firstPerson()) lock(); else unlock();
  drawCrosshair();
}
function toggleShiftLock() {
  S.shiftLock = !S.shiftLock;
  if (S.shiftLock) lock(); else unlock();
  // the full hint only the first time; after that a short note (it sits below the browser's "press Esc" bar)
  let seen = false;
  try { seen = localStorage.getItem("ace-hangout-shifthint") === "1"; localStorage.setItem("ace-hangout-shifthint", "1"); } catch { /* private mode */ }
  if (!seen && S.shiftLock) toast("Shift lock on: the camera follows your mouse. Shift again to turn it off.", 2600);
  else toast(S.shiftLock ? "Shift lock on" : "Shift lock off", 900);
  drawCrosshair();
}
// The block-game style: first person, behind you, in front of you.
function cycleView() {
  cam.view = (cam.view + 1) % 3;
  cam.want = cam.view ? 4.2 : MIN_ZOOM;
  cam.cd = cam.view ? 1.2 : 0;
  toast(["First person", "Third person", "Facing you"][cam.view], 1000);
  drawCrosshair();
}
function drawCrosshair() {
  let c = $("crosshair");
  if (!c) { c = document.createElement("div"); c.id = "crosshair"; c.className = "crosshair"; document.body.appendChild(c); }
  c.hidden = !(S.shiftLock || firstPerson());
  c.classList.toggle("shift", !!S.shiftLock);
}
document.addEventListener("pointerlockchange", () => {
  if (!locked() && S.shiftLock && !S.rmb) { S.shiftLock = false; drawCrosshair(); }   // Esc lets go of shift lock too
});
/** Apply a movement style: the first-person ones zoom right in, the others back out. */
function applyMove() {
  const st = style();
  if (S.shiftLock && settings.move !== "roblox") { S.shiftLock = false; }
  cam.view = 0;
  if (st.view === "first") { cam.want = MIN_ZOOM; cam.cd = 0; }
  else if (cam.want <= 0.6) { cam.want = CAM0; }
  player.sprint = false;
  drawCrosshair();
}

const drags = new Map();
canvas.addEventListener("pointerdown", e => {
  if (S.editing || S.settingsOpen) return;
  audio.start();
  if ((e.pointerType !== "mouse" || e.button === 0) && pick(e, "clicks", true)) return;   // a room's touchable screen
  if (S.focus) return;
  if (e.pointerType === "mouse") {
    // right-drag turns the camera without grabbing the mouse, so the browser's "press Esc" bar doesn't pop up
    if (e.button === 2) { S.rmb = true; canvas.classList.add("turning"); }
    else if (e.button === 0 && wantLock()) lock();      // a click takes the mouse back after Esc
    return;
  }
  canvas.setPointerCapture(e.pointerId);
  drags.set(e.pointerId, { x: e.clientX, y: e.clientY });
});
document.addEventListener("mousemove", e => {
  if (e.target === canvas && !S.rmb && !locked()) hoverEv = e;      // checked once a frame (a fast mouse sends far more moves than frames)
  if (S.editing || S.focus || S.settingsOpen || !(S.rmb || locked())) return;
  const k = 0.0042 * settings.sens;
  cam.manualAt = performance.now();
  cam.yaw -= (e.movementX || 0) * k;
  cam.pitch = clamp(cam.pitch + (e.movementY || 0) * k * (settings.invert ? -1 : 1), firstPerson() ? -1.45 : -0.6, firstPerson() ? 1.45 : 1.3);
});
addEventListener("mouseup", e => { if (e.button === 2 && S.rmb) { S.rmb = false; canvas.classList.remove("turning"); unlock(); } });
canvas.addEventListener("pointermove", e => {
  const d = drags.get(e.pointerId);
  if (!d || S.focus) return;
  if (drags.size === 2) {                      // pinch zoom
    const [a, b] = [...drags.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    d.x = e.clientX; d.y = e.clientY;
    const [a2, b2] = [...drags.values()];
    const after = Math.hypot(a2.x - b2.x, a2.y - b2.y);
    if (!fps()) cam.want = clamp(cam.want * (before / Math.max(1, after)), 2.4, 11);
    return;
  }
  const k = 0.0075 * settings.sens;
  cam.manualAt = performance.now();
  cam.yaw -= (e.clientX - d.x) * k;
  cam.pitch = clamp(cam.pitch + (e.clientY - d.y) * k * 0.8 * (settings.invert ? -1 : 1), firstPerson() ? -1.3 : -0.05, firstPerson() ? 1.3 : 1.25);
  d.x = e.clientX; d.y = e.clientY;
});
const endDrag = e => drags.delete(e.pointerId);
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
canvas.addEventListener("wheel", e => {
  e.preventDefault();
  if (settings.move === "source") { if (!frozen()) { player.buffer = style().buffer; player.wheelJump = 0.15; } return; }   // scroll to bunny hop
  zoom(e.deltaY > 0 ? 1.12 : 0.89);
}, { passive: false });
canvas.addEventListener("contextmenu", e => e.preventDefault());

// Phone joystick: the left part of the screen.
const pad = $("joyZone"), knob = $("joyKnob"), base = $("joyBase");
pad.addEventListener("pointerdown", e => {
  if (joy.id !== null) return;
  audio.start();
  if (S.focus) endFocus(true);                         // pushing the stick walks away from a screen
  joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY;
  pad.setPointerCapture(e.pointerId);
  base.style.left = e.clientX + "px"; base.style.top = e.clientY + "px";
  base.classList.add("on");
});
pad.addEventListener("pointermove", e => {
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const len = Math.hypot(dx, dy), max = 52;
  if (len > max) { dx *= max / len; dy *= max / len; }
  joy.x = dx / max; joy.y = dy / max;
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
});
const joyEnd = e => {
  if (e.pointerId !== joy.id) return;
  joy.id = null; joy.x = joy.y = 0;
  knob.style.transform = "";
  base.classList.remove("on");
};
pad.addEventListener("pointerup", joyEnd);
pad.addEventListener("pointercancel", joyEnd);

function jump() { if (!frozen()) player.buffer = style().buffer; }
$("jumpBtn").addEventListener("pointerdown", e => { e.preventDefault(); jump(); player.touchJump = 0.25; player.touchHold = true; });
for (const ev of ["pointerup", "pointercancel", "pointerleave"]) $("jumpBtn").addEventListener(ev, () => { player.touchHold = false; });   // held = fly up
$("useBtn").addEventListener("click", useNearest);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angleTo = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// ---- Moving and bumping into things ---------------------------------------------------------------------------------
// Blocks are boxes standing on the floor (b.h tall). Anything no higher than your feet plus a small step is something
// you can walk up onto, and you can jump onto the rest if it's low enough.
function collide(x, z, y = player.y, stepUp = 0.04) {
  const R = S.R;
  if (!R) return [x, z];
  if (player.seat) {                                      // sitting (see engine.teleport): seats can be inside a block
    if (Math.hypot(x - player.seat.x, z - player.seat.z) < 0.02) return [x, z];
    player.seat = null;                                   // walked off: bump into things again
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const b of R.blocks) {
      if (y + stepUp >= b.h) continue;                    // on top of it, or it's a step
      const cx = clamp(x, b.x - b.hw, b.x + b.hw), cz = clamp(z, b.z - b.hd, b.z + b.hd);
      const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= RADIUS * RADIUS) continue;
      if (d2 > 1e-9) { const d = Math.sqrt(d2); x = cx + dx / d * RADIUS; z = cz + dz / d * RADIUS; }
      else {                                                // inside the box: out the nearest side
        const opts = [[b.x - b.hw - RADIUS - x, 0], [b.x + b.hw + RADIUS - x, 0], [0, b.z - b.hd - RADIUS - z], [0, b.z + b.hd + RADIUS - z]];
        opts.sort((p, q) => Math.abs(p[0] + p[1]) - Math.abs(q[0] + q[1]));
        x += opts[0][0]; z += opts[0][1];
      }
    }
  }
  for (const c of R.colliders || []) [x, z] = c.collide(x, z, y, stepUp, RADIUS);   // e.g. a Minecraft build (rooms/_vox.js)
  return [x, z];
}
/** How high the seat at this spot is (rooms add seats with kit.seat), or 0 on the floor. */
function seatHeight(x, z) {
  const st = S.R?.seats?.find(s => Math.hypot(s.x - x, s.z - z) < 0.35);
  return st ? st.h : 0;
}
/** The highest thing under you that's no higher than y (the floor is 0). */
function groundAt(x, z, y) {
  let g = 0;
  const R = S.R;
  if (!R) return 0;
  const m = RADIUS * 0.55;
  for (const b of R.blocks) {
    if (b.h > y + 0.001 || b.h <= g || b.h > 2.6) continue;
    if (Math.abs(x - b.x) <= b.hw + m && Math.abs(z - b.z) <= b.hd + m) g = b.h;
  }
  for (const c of R.colliders || []) g = Math.max(g, c.groundAt(x, z, y, m));
  return g;
}
/** The lowest thing over your head (only rooms with their own colliders have ceilings you can bump). */
function ceilingAt(x, z, y) {
  let c = Infinity;
  for (const k of S.R?.colliders || []) if (k.ceilingAt) c = Math.min(c, k.ceilingAt(x, z, y, RADIUS));
  return c;
}
// In a room with a Minecraft build you walk up half-block steps (slabs, stairs) like in Minecraft.
const world = { collide, groundAt, ceilingAt, minStep: () => (S.R?.colliders?.length ? 0.6 : 0) };
// Noclip (Settings): walk or fly through walls and furniture. You still stand on things and never go under the floor.
// It stops a long way past the walls so you can't get lost in the dark.
function freeMove(x, z) {
  const B = S.R?.bounds, lim = B ? Math.max(B.w, B.d) / 2 + 40 : 200;
  return [clamp(x, -lim, lim), clamp(z, -lim, lim)];
}
const ghostWorld = { collide: freeMove, groundAt, ceilingAt: () => Infinity, minStep: world.minStep };

// Fly (Settings): no gravity. Space (or the jump button) goes up, C or Ctrl goes down, double-tap W to fly fast.
// On a phone, letting go of the jump button drifts you back down slowly.
const FLY = { speed: 7, fast: 15, vert: 5.5, ease: 9 };
function flyStep(dt, wx, wz, live, up, down) {
  const top = player.sprint ? FLY.fast : FLY.speed;
  const k = Math.min(1, dt * FLY.ease);
  player.vx += (wx * top - player.vx) * k;
  player.vz += (wz * top - player.vz) * k;
  const vWant = live ? ((up ? 1 : 0) - (down ? 1 : 0) - (mobile && !up ? 0.35 : 0)) * FLY.vert * (player.sprint ? 1.6 : 1) : 0;
  player.vy += (vWant - player.vy) * k;
  const w = settings.noclip ? ghostWorld : world;
  const [cx, cz] = w.collide(player.x + player.vx * dt, player.z + player.vz * dt, player.y, 0.04);
  if (dt > 0) { player.vx = (cx - player.x) / dt; player.vz = (cz - player.z) / dt; }
  player.x = cx; player.z = cz;
  const floor = groundAt(player.x, player.z, player.y + 0.04);
  const roof = settings.noclip ? 80 : Math.max(floor, (S.R?.bounds?.h ?? 40) - 1.85);
  player.y = clamp(player.y + player.vy * dt, floor, roof);
  if ((player.y <= floor && player.vy < 0) || (player.y >= roof && player.vy > 0)) player.vy = 0;
  player.air = false; player.ground = floor; player.coyote = 0; player.buffer = 0;
  return { jumped: false, landed: 0 };
}

let stepDist = 0;
function step(dt) {
  const st = style();
  let ix = 0, iz = 0;
  const live = !frozen() && !typing();
  if (live) {
    if (keys.has("w") || keys.has("arrowup")) iz += 1;
    if (keys.has("s") || keys.has("arrowdown")) iz -= 1;
    if (keys.has("a")) ix -= 1;
    if (keys.has("d")) ix += 1;
    if (keys.has("arrowleft")) cam.yaw += 2.4 * dt;            // arrows turn the camera, like Roblox
    if (keys.has("arrowright")) cam.yaw -= 2.4 * dt;
    if (keys.has("arrowleft") || keys.has("arrowright")) cam.manualAt = performance.now();
    ix += joy.x; iz -= joy.y;
    ix += gamepad.mx; iz -= gamepad.my;                                 // a controller's left stick (0 when there isn't one)
  } else if (S.focus || S.panel || S.playing) { player.buffer = 0; }
  const len = Math.min(1, Math.hypot(ix, iz));
  if (len < 0.1 && joy.id === null) player.sprint = false;     // a double-tap sprint lasts until you stop
  const joyRun = (joy.id !== null && Math.hypot(joy.x, joy.y) > 0.95) || gamepad.run;   // stick pushed all the way: run
  const crouch = live && (keys.has("c") || keys.has("control") || (keys.has("shift") && settings.move === "blocky"));
  const slow = live && keys.has("shift") && (settings.move === "tactical" || settings.move === "source");
  const faceCamera = S.shiftLock || firstPerson() || (settings.move === "blocky");
  // which way "forward" is: away from the camera
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = -fz, rz = fx;
  let wx = 0, wz = 0;
  if (len > 0.08) {
    const n = Math.min(1, Math.hypot(ix, iz));
    const ux = ix / Math.hypot(ix, iz), uz = iz / Math.hypot(ix, iz);
    wx = (fx * uz + rx * ux) * n; wz = (fz * uz + rz * ux) * n;
  }
  if (crouch !== player.crouch && player.air && settings.move === "source") player.y += crouch ? 0.3 : -0.3;   // crouch-jump tucks your legs up
  player.crouch = crouch;
  player.wheelJump = Math.max(0, (player.wheelJump || 0) - dt);
  player.touchJump = Math.max(0, (player.touchJump || 0) - dt);
  const upHeld = live && (keys.has(" ") || gamepad.jump || player.wheelJump > 0 || player.touchJump > 0 || (settings.fly && player.touchHold));
  // Roblox style: keep Space (or the jump button) held and you hop again each time you land
  if (st.holdJump && live && !settings.fly && !player.air && (keys.has(" ") || gamepad.jump || player.touchHold)) player.buffer = st.buffer;
  let ev;
  if (settings.fly) ev = flyStep(dt, wx, wz, live, upHeld, crouch);
  else {
    // The walking maths runs in small fixed slices (at most 1/120 s each) however fast the screen draws, so a jump is
    // the same height at 30 or 60 frames a second and a quick frame can't carry you through a thin wall.
    const n = Math.max(1, Math.ceil(dt / SUBSTEP)), h = dt / n;
    const input = { wx, wz, sprint: player.sprint || joyRun, crouch, slow, jumpHeld: upHeld, canJump: live };
    const w = settings.noclip ? ghostWorld : world;
    ev = { jumped: false, landed: 0, stepUp: 0, stepDown: 0 };
    for (let i = 0; i < n; i++) {
      const e = stepMove(st, player, input, h, w);
      ev.jumped ||= e.jumped; ev.landed = Math.max(ev.landed, e.landed);
      ev.stepUp += e.stepUp || 0; ev.stepDown += e.stepDown || 0;
    }
  }
  // Steps and small drops move your feet at once (that's what keeps you on the floor) but what you SEE glides up or
  // down over a few frames, the way a Roblox character takes stairs: player.lift is the bit still to glide.
  if (ev.stepUp) player.lift -= ev.stepUp;
  if (ev.stepDown) player.lift += ev.stepDown;
  if (ev.jumped || ev.landed) player.lift = 0;                          // jumps and landings are already smooth
  player.lift = clamp(player.lift, -0.7, 0.7) * Math.exp(-dt * 16);
  if (settings.fly) player.crouch = false;                    // C means "down" while flying, not crouch
  const sp = Math.hypot(player.vx, player.vz);
  // facing: where you're going, turned smoothly (or where you look, in first person and shift lock)
  if (faceCamera && !S.editing) player.f += angleTo(player.f, cam.yaw + Math.PI) * ease(20, dt);
  else if (sp > 0.3 && !S.editing) player.f += angleTo(player.f, Math.atan2(player.vx, player.vz)) * ease(st.turn, dt);
  player.speed = sp / WALK;
  // Follow camera (Settings > Camera; on by default on phones, like Roblox's "Follow" mode there): while you walk and
  // leave the camera alone, it swings slowly round behind you, quicker the more you're walking across its view, so you
  // can steer with the stick alone. Walking towards the camera doesn't spin it round (it waits until you turn away), and
  // touching the camera yourself pauses it for a moment.
  if (settings.follow && live && !faceCamera && !player.air && sp > 1 && !S.rmb && drags.size === 0 && performance.now() - (cam.manualAt || 0) > 900) {
    const d = angleTo(cam.yaw, Math.atan2(-player.vx, -player.vz));
    if (Math.abs(d) < 2.2) cam.yaw += d * ease(2.4 * Math.min(1, Math.abs(Math.sin(d)) + 0.2) * Math.min(1, sp / WALK), dt);
  }
  if (sp > 0.05 || keys.size || joy.id !== null) stillSince = performance.now();   // for preloadNext: you're on the move
  // feel: sounds, camera dip on landing
  if (ev.jumped) audio.jump();
  if (ev.landed) {
    const hard = clamp(ev.landed / 9, 0.15, 1);
    audio.land(hard);
    cam.dip = Math.min(0.22, cam.dip + hard * 0.18);
    player.landed = hard;
  }
  if (!player.air && sp > 0.6 && !(settings.fly && player.y > player.ground + 0.05)) {
    stepDist += sp * dt;
    const stride = crouch || slow ? 0.75 : 0.62 + sp * 0.05;
    if (stepDist > stride) { stepDist = 0; if (!slow) audio.step(clamp(sp / 6, 0.35, 1), 0, 0, crouch, player.x, player.z); }
  } else if (!player.air) stepDist = 0.5;
  me.avatar.group.position.set(player.x, 0, player.z);
  me.avatar.group.rotation.y = player.f;
  // speed (metres a second) lets the walk keep its feet in step with the ground instead of skating
  me.avatar.update(dt, player.speed * (crouch && !settings.fly ? 0.8 : 1), Math.max(0, player.y + player.lift), { air: player.air, vy: player.vy, crouch: player.crouch, landed: player.landed, speed: player.air ? 0 : sp, seatH: me.avatar.sitting ? seatHeight(player.x, player.z) : 0 });
  player.landed = 0;

  // doors
  S.doorCool = Math.max(0, S.doorCool - dt);
  const R = S.R;
  if (R && !S.entering) {
    const on = R.doors.find(d => Math.hypot(d.x - player.x, d.z - player.z) < 1.0 && player.y < 1);
    if (on && on !== S.onDoor && S.doorCool <= 0) {
      if (on.open) enterArea(on.to, S.area, on.toDoor);
      else toast(`${on.label || "That room"} is coming soon.`);
    }
    S.onDoor = on || null;
  }
  // something to use?
  let best = null, bd = Infinity;
  if (R) for (const u of R.uses) {
    const d = Math.hypot(u.x - player.x, u.z - player.z);
    if (d < u.r && d < bd) { best = u; bd = d; }
  }
  if (best !== S.near) {
    S.near = best;
    $("usePrompt").hidden = !best;
    document.body.classList.toggle("can-use", !!best);
    if (best) $("useLabel").textContent = best.label;
  }
}

function useNearest() {
  if (!S.near || S.panel || S.editing) return;
  window.AceFX?.sound?.("tick");
  safe(S.near.onUse, S.built.get(S.area));
}

// ---- Camera -------------------------------------------------------------------------------------------------------------
// The camera follows a point that trails you slightly (quicker sideways than up and down, so jumps don't jolt it),
// pulls in fast when something gets between it and you and eases back out after, widens a little when you sprint,
// dips when you land, and in first person bobs gently with your steps.
const ray = new THREE.Raycaster();
const CAM_RAYS = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
const head = new THREE.Vector3(), want = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), upv = new THREE.Vector3(), tmp = new THREE.Vector3();
function placeCamera(dt) {
  if (S.editing) {                               // looking at your own avatar while you change it
    const pr = $("lookPanel").getBoundingClientRect();
    const wide = pr.width ? pr.right < innerWidth * 0.62 : innerWidth > 760;       // panel down the side (not a bottom sheet)
    const f = player.f, sd = wide ? -0.9 : 0, dist = wide ? 3.6 : 4.8;
    const cx = player.x + Math.sin(f) * dist + Math.cos(f) * sd, cz = player.z + Math.cos(f) * dist - Math.sin(f) * sd;
    camera.position.lerp(want.set(cx, player.y + (wide ? 1.55 : 1.3), cz), Math.min(1, dt * 6));
    setFov(innerWidth < innerHeight ? 74 : 62, dt);
    // Phones: the look panel covers the bottom of the screen, so aim the camera low enough that your whole avatar
    // stands in the space between the top bar and the panel (looking at your feet left only the head showing).
    let ly = 1.15;
    if (!wide) {
      const bottom = pr.top > 140 ? pr.top : innerHeight;
      const off = (innerHeight / 2 - (90 + bottom) / 2) / innerHeight;            // how far above the middle, 0..0.5
      ly = 0.8 - off * 2 * dist * Math.tan(camera.fov * Math.PI / 360);
    }
    camera.lookAt(player.x + Math.cos(f) * sd * 0.9, player.y + ly, player.z - Math.sin(f) * sd * 0.9);
    me.avatar.group.visible = true;
    return;
  }
  if (S.focus) {                                 // looking at a room's screen
    const F = S.focus, k = Math.min(1, dt * 5);
    camera.position.lerp(F.pos, k);
    F.cur.lerp(F.look, k);
    camera.lookAt(F.cur);
    if (Math.abs(camera.fov - F.fov) > 0.05) { camera.fov += (F.fov - camera.fov) * k; camera.updateProjectionMatrix(); }
    head.set(player.x, 1.1 + player.y, player.z);  // hide yourself if you stand between the camera and the screen
    me.avatar.group.visible = segDist(head, camera.position, F.look) > 0.7;
    cam.placed = false;
    return;
  }
  const st = style();
  const sp = Math.hypot(player.vx, player.vz);
  // the point we look at, smoothed
  const eyeWant = player.crouch ? 1.15 : 1.62;
  cam.eye += (eyeWant - cam.eye) * ease(12, dt);
  cam.dip += (0 - cam.dip) * ease(7, dt);
  const ty = player.y + player.lift + (firstPerson() ? cam.eye : 1.5) - cam.dip;
  if (!cam.placed) { cam.fx = player.x; cam.fy = ty; cam.fz = player.z; cam.placed = true; cam.cd = cam.want; }
  // Sideways the camera stays tight on you, like Roblox's (a loose follow feels like walking through syrup); up and down
  // it is softer, and softer still mid-jump, so hops don't bounce the whole screen.
  const kxz = firstPerson() ? 1 : ease(26, dt), ky = firstPerson() ? ease(22, dt) : ease(player.air ? 6 : 12, dt);
  cam.fx += (player.x - cam.fx) * kxz; cam.fz += (player.z - cam.fz) * kxz; cam.fy += (ty - cam.fy) * ky;
  // field of view: wider when sprinting
  const base = firstPerson() ? settings.fov : innerWidth < innerHeight ? 74 : 62;
  const kick = st.fovKick * clamp((sp - st.walk) / Math.max(0.5, st.sprint - st.walk), 0, 1);
  setFov(base + kick, dt);
  spring(cam, "dist", cam.want, 12, dt);                               // scroll zoom glides (a spring, like Roblox's)
  const yaw = cam.yaw + (cam.view === 2 ? Math.PI : 0), pitch = cam.view === 2 ? -cam.pitch * 0.6 + 0.15 : cam.pitch;
  const cp = Math.cos(pitch), spp = Math.sin(pitch);
  dir.set(Math.sin(yaw) * cp, spp, Math.cos(yaw) * cp).normalize();
  if (firstPerson() && cam.dist < 1.2) {                                // first person: the camera is your eyes
    me.avatar.group.visible = false;
    fadeInTheWay(null, true);
    cam.bobT += dt * (sp > 0.3 && !player.air ? 4 + sp * 1.2 : 0);
    const bob = st.bob * Math.min(1, sp / 5) * (player.air ? 0 : 1);
    head.set(cam.fx, cam.fy + Math.abs(Math.sin(cam.bobT)) * 0.05 * bob, cam.fz);
    side.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)).multiplyScalar(Math.sin(cam.bobT) * 0.025 * bob);
    head.add(side);
    camera.position.copy(head);
    camera.lookAt(want.copy(head).addScaledVector(dir, -1));
    camera.rotateZ(Math.sin(cam.bobT) * 0.004 * bob);
    return;
  }
  head.set(cam.fx, cam.fy, cam.fz);
  if (S.shiftLock) head.add(want.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)).multiplyScalar(0.85));   // over the shoulder
  // keep walls and big things out from between the camera and you: five rays (middle and four corners)
  let d = cam.dist;
  if (S.R && S.R.camBlockers.length) {
    side.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(0.28);
    upv.crossVectors(dir, side).normalize().multiplyScalar(0.2);
    for (let i = 0; i < CAM_RAYS.length; i++) {
      const off = CAM_RAYS[i];
      tmp.copy(head).addScaledVector(side, off[0]).addScaledVector(upv, off[1]);
      ray.set(tmp, dir);
      ray.far = d + 0.3;
      const hit = ray.intersectObjects(S.R.camBlockers, false)[0];
      if (!hit) continue;
      // Like Roblox's Poppercam: the middle ray always counts (something is right between you and the camera). A corner
      // ray only counts near the camera's end, where the thing would poke into the lens. A corner grazing a pillar or a
      // door frame halfway along doesn't hide you, and counting it made the camera jump in and out as you walked past.
      if (i > 0 && hit.distance < d - 0.9) continue;
      d = Math.min(d, Math.max(0.35, hit.distance - 0.3));
    }
  }
  for (const c of S.R?.colliders || []) if (c.ray) { const t = c.ray(head, dir, d + 0.3); if (t < d + 0.3) d = Math.min(d, Math.max(0.35, t - 0.3)); }
  if (d < cam.cd - 0.005) {                                             // pull in fast (never see through a wall)
    cam.cd += (d - cam.cd) * ease(30, dt);
    cam.cdV = 0; cam.hold = 0.35;
  } else if (cam.hold > 0) cam.hold -= dt;                              // wait a moment before backing out: walking past
                                                                        // a row of pillars doesn't pump the camera in and out
  else spring(cam, "cd", d, 4.5, dt);                                   // then glide back out
  want.copy(head).addScaledVector(dir, cam.cd);
  if (S.R?.bounds) {
    want.y = Math.min(want.y, S.R.bounds.h - 0.3);
    const bw = S.R.bounds.w / 2 - 0.25, bd = S.R.bounds.d / 2 - 0.25;   // never outside the room
    want.x = clamp(want.x, -bw, bw); want.z = clamp(want.z, -bd, bd);
  }
  want.y = Math.max(0.35, want.y);
  camera.position.copy(want);
  camera.lookAt(head);
  me.avatar.group.visible = cam.cd > 0.75;
  fadeInTheWay(head);
}
/** Hanging lamps (kit.pendant) between the camera and your head hide until the camera has moved past them. */
const fadeBox = new THREE.Box3();
function fadeInTheWay(head, off = false) {
  const list = S.R?.camFade;
  if (!list) return;
  for (const o of list) {
    let sp = o.userData.fadeSphere;
    if (!sp) sp = o.userData.fadeSphere = fadeBox.setFromObject(o).getBoundingSphere(new THREE.Sphere());
    const inWay = !off && segDist(sp.center, camera.position, head) < sp.radius + 0.15;
    if (o.visible === inWay) o.visible = !inWay;
  }
}
function setFov(f, dt) {
  if (Math.abs(camera.fov - f) < 0.02) return;
  camera.fov += (f - camera.fov) * Math.min(1, dt * 6);
  camera.updateProjectionMatrix();
}

const segA = new THREE.Vector3(), segB = new THREE.Vector3();
function segDist(p, a, b) {
  segB.subVectors(b, a);
  const t = clamp(segA.subVectors(p, a).dot(segB) / Math.max(1e-6, segB.lengthSq()), 0, 1);
  return segA.copy(a).addScaledVector(segB, t).distanceTo(p);
}

// ---- Screens rooms can focus on and touch (kit.focus / kit.click / kit.hover) ---------------------------------------
function focus(area, o = {}) {
  if (area !== S.area) return { release() {} };
  endFocus(false);
  freeMouse();
  keys.clear();
  const look = o.look || [o.x || 0, o.y || 1.5, (o.z || 0) - 1];
  const F = {
    pos: new THREE.Vector3(o.x || 0, o.y ?? 1.6, o.z || 0), look: new THREE.Vector3(...look),
    cur: camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(4)),
    fov: o.fov || 50, fov0: S.fovBack || camera.fov, onExit: o.onExit,
  };
  S.focus = F;
  canvasSharp.value = CANVAS_SHARP.focused;            // the screen you stepped up to uses its full-size picture
  $("focusExit").hidden = false;
  return {
    release() { if (S.focus === F) endFocus(false); },
    // Glide the camera to a new spot without leaving the screen (pan and zoom over a map table, say). Takes the same
    // x, y, z, look and fov as kit.focus; anything left out stays where it is.
    move(m = {}) {
      if (S.focus !== F) return;
      if (m.x !== undefined || m.y !== undefined || m.z !== undefined) F.pos.set(m.x ?? F.pos.x, m.y ?? F.pos.y, m.z ?? F.pos.z);
      if (m.look) F.look.set(...m.look);
      if (m.fov) F.fov = m.fov;
    },
  };
}
function endFocus(byUser) {
  const F = S.focus;
  if (!F) return;
  S.focus = null;
  canvasSharp.value = CANVAS_SHARP.normal;
  S.fovBack = F.fov0;
  $("focusExit").hidden = true;
  if (byUser && F.onExit) safe(F.onExit);
}
$("focusExit").addEventListener("click", () => endFocus(true));

const pointer = new THREE.Vector2(), pickRay = new THREE.Raycaster();
/** The nearest of this room's clickable (or hoverable) meshes under the pointer, or under the middle of the screen when the mouse is locked. */
function hitAt(e, list) {
  if (!S.R || !S.R[list].length) return null;
  if (locked()) pointer.set(0, 0);
  else { const r = canvas.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); }
  pickRay.setFromCamera(pointer, camera);
  let best = null;
  for (const c of S.R[list]) {
    const h = pickRay.intersectObject(c.mesh, true)[0];
    if (h && (!best || h.distance < best.hit.distance)) best = { c, hit: h };
  }
  return best;
}
function pick(e, list) {
  const b = hitAt(e, list);
  if (!b) return false;
  safe(b.c.fn, b.hit, e);
  return true;
}
let hovered = null, hoverEv = null;
function hoverAt(e) {
  if (!S.R || (!S.R.hovers.length && !S.R.clicks.length)) { if (hovered) clearHover(); return; }
  const b = hitAt(e, "hovers");
  if (hovered && (!b || b.c !== hovered)) safe(hovered.fn, null);
  hovered = b ? b.c : null;
  if (b) safe(b.c.fn, b.hit);
  canvas.style.cursor = (b || hitAt(e, "clicks")) ? "pointer" : "";
}
function clearHover() { if (hovered) safe(hovered.fn, null); hovered = null; canvas.style.cursor = ""; }

// ---- Other players ------------------------------------------------------------------------------------------------------
function person(p) {
  let o = S.people.get(p.id);
  if (!o) {
    o = { id: p.id, name: p.name, look: p.look, area: p.area, online: p.online, voice: false, cur: { x: 0, z: 0, f: 0, y: 0 }, target: { x: 0, z: 0, f: 0, y: 0 }, placed: false, moving: 0, seen: 0 };
    o.avatar = new Avatar(p.look, p.name);
    o.avatar.group.visible = false;
    scene.add(o.avatar.group);
    gfx.hide(o.avatar.group);
    S.people.set(p.id, o);
  }
  return o;
}

function onState(s) {
  S.lastState = s;
  if (typeof s.now === "number") {                 // the server's clock, smoothed (a film's position is worked out from it)
    // An update that waited (the page was busy building a room when it came in) reads the server's clock as behind,
    // which put a late joiner's film seconds behind everyone else's. A late reading can only be too low, so keep the
    // highest of the last few readings.
    const off = s.now - Date.now() / 1000;
    S.clockSamples.push(off);
    if (S.clockSamples.length > 8) S.clockSamples.shift();
    S.clockOffset = Math.max(...S.clockSamples);
  }
  if (S.R) S.R.states.forEach(fn => safe(fn, s));
  const ids = new Set();
  for (const p of s.people || []) {
    if (p.id === me.id) continue;
    ids.add(p.id);
    const o = person(p);
    o.name = p.name; o.look = p.look; o.area = p.area; o.voice = p.voice;
    if (o.online && !p.online) voice?.drop(p.id);
    o.online = p.online;
    o.avatar.setLook(p.look);
    o.avatar.setName(p.src ? `${p.name} · ${WORLD_TAG[p.src] || p.src}` : p.name);
    o.src = p.src || null;
    if (p.pos && !o.placed) { o.placed = true; Object.assign(o.cur, { x: p.pos[0], z: p.pos[1], f: p.pos[2] }); Object.assign(o.target, o.cur); }
  }
  for (const [id, o] of S.people) if (!ids.has(id)) { scene.remove(o.avatar.group); gfx.unhide(o.avatar.group); o.avatar.dispose(); S.people.delete(id); voice?.drop(id); }
  if (voice?.on) voice.sync([...S.people.values()].filter(o => o.online && o.voice).map(o => o.id));
  // chat lines
  // (lines from before you arrived go into the history only; recent ones pop up too)
  for (const c of s.chat || []) {
    if (c.n <= S.chatSeen) continue;
    remember(c);
    if (S.chatSeen >= 0 || c.ago < 8) showChat(c);
  }
  S.chatSeen = Math.max(S.chatSeen, ...(s.chat || []).map(c => c.n), 0);
  // someone started a game at the arcade
  const L = s.launch;
  if (L && S.launchSeen >= 0 && L.n > S.launchSeen && L.byId !== me.id && L.ago < 30) launchPrompt(L);
  if (S.launchSeen < 0 || (L && L.n > S.launchSeen)) S.launchSeen = L ? L.n : 0;
  drawPeople();
  S.hooks.state.forEach(fn => safe(fn, s));
}

// People in the clan's Minecraft server and the ACE Roblox experience show here too (server/worlds.py), with a tag.
const WORLD_TAG = { mc: "Minecraft", rbx: "Roblox" };
const WORLD_AREA = { minecraft: "Minecraft", roblox: "Roblox" };
async function pollTables() {
  if (document.hidden) return;
  try {
    const r = await fetch(Live.SERVER + "/api/worlds/tables", { cache: "no-store" });
    if (r.ok) S.tables = (await r.json()).tables || [];
  } catch { /* the games server is offline: keep what we had */ }
}
pollTables();
setInterval(pollTables, 5000);

function onLive(d) {
  if (!d || typeof d !== "object") return;
  if (d.t === "mv") {
    const o = S.people.get(d.id);
    if (!o) return;
    const moved = o.area !== d.a;
    o.area = d.a;
    Object.assign(o.target, { x: d.p[0], z: d.p[1], f: d.p[2], y: d.y || 0 });
    if (!o.placed) { o.placed = true; Object.assign(o.cur, o.target); }
    o.moving = d.m; o.k = d.k; o.seen = performance.now();
    addSnap(o, snapTime(o, o.seen, d.c), o.target, moved);
  } else if (d.t === "emo") {
    S.people.get(d.id)?.avatar.play(d.e);
  } else if (d.t === "sig") {
    voice?.onSignal(d.from, d.d);
  } else if (d.t === "x" && d.k === "arcade.back") {         // whoever started the game brought everyone back
    if (S.playing && d.d && S.playing.code === d.d.room) closeGame(S.people.get(d.id)?.name || "The host");
  } else if (d.t === "x") {
    const R = S.built.get(d.a);
    if (R && d.a === S.area) (R.listeners.get(d.k) || []).forEach(fn => safe(fn, d.d, d.id));
  }
}

// ---- Other players' movement: a short replay buffer -------------------------------------------------------------------
// Everyone's page sends where they are about 15 times a second while they move. Chasing the newest message makes people
// look like they stutter (messages never arrive evenly), so instead, like Roblox and most online games, we keep the last
// second of messages per person and show them a fixed beat in the past (about two messages behind), sliding smoothly
// between the two messages either side of that moment. When the next message is late we carry on in a straight line
// for a moment rather than freezing, then wait. The beat stretches by itself for someone on a jumpy connection.
const NET = {
  minDelay: 0.09, maxDelay: 0.3,  // seconds behind real time we show other people (adapts between these)
  extrapolate: 0.15,              // how long to keep going on our own when a message is late (seconds)
  snapDist: 6,                    // a jump this far between two messages is a door or teleport: no sliding
  keep: 1.2,                      // seconds of messages kept
};
/** When a message "happened", on our clock. Messages say when they were sent on the sender's clock (c, newer servers);
 *  the smallest gap seen between that and when one arrives is the network's best case, so sent time + that gap is
 *  when it would have arrived with no hold-ups. That keeps the replay evenly spaced however unevenly messages land.
 *  The best case slowly forgets itself (a few ms a second) in case the route changes. Without c: when it arrived. */
function snapTime(o, arrived, c) {
  if (typeof c !== "number") return arrived;
  let off = arrived - c;
  if (o.clockC != null && c < o.clockC - 5e6) o.off = null;              // their clock wrapped round (every ~2.8 hours)
  o.clockC = c;
  if (o.off == null || off < o.off || Math.abs(off - o.off) > 2000) o.off = off;   // a better case (or a new page)
  else o.off += 0.004 * Math.min(1000, arrived - (o.offT || arrived));    // drift up slowly
  o.offT = arrived;
  const t = Math.min(arrived, c + o.off);
  o.late = (o.late || 0) + ((arrived - t) / 1000 - (o.late || 0)) * 0.1;   // how late messages usually land (seconds)
  return t;
}
/** Remember one movement message (t in ms, from performance.now()). `jumped` = changed room: start afresh there. */
function addSnap(o, t, p, jumped) {
  const list = o.snaps || (o.snaps = []);
  const last = list[list.length - 1];
  if (jumped || (last && Math.hypot(p.x - last.x, p.z - last.z) > NET.snapDist)) {
    list.length = 0;                                          // teleported: show them at the new spot straight away
    Object.assign(o.cur, p);
  } else if (last) {
    const gap = (t - last.t) / 1000;
    if (gap < 0.4) o.gap = o.gap == null ? gap : o.gap + (gap - o.gap) * 0.1;   // typical time between messages
    o.jitter = (o.jitter || 0) + (Math.abs(gap - (o.gap || gap)) - (o.jitter || 0)) * 0.1;
    // They stood still for a while (pages send rarely while nobody moves), then set off: pretend the last message came
    // just one normal gap ago, so the walk starts now instead of being stretched across the whole quiet spell.
    if (gap > 0.35) list.push({ ...last, t: t - (o.gap || 0.066) * 1000 });
  }
  list.push({ t, x: p.x, z: p.z, y: p.y, f: p.f });
  while (list.length > 2 && list[1].t < t - NET.keep * 1000) list.shift();
}
/** Where to show someone right now, from their message buffer. Writes into `out` ({x, z, y, f}); false = nothing yet. */
function sampleSnaps(o, now, out) {
  const list = o.snaps;
  if (!list || !list.length) return false;
  // about one and a half messages behind, plus room for how unevenly / how late their messages land
  const want = clamp((o.gap || 0.066) * 1.5 + (o.jitter || 0) * 2 + (o.late || 0) * 1.5 + 0.02, NET.minDelay, NET.maxDelay);
  // the beat itself changes only slowly (a jumpy beat would make them speed up and slow down on screen)
  const since = Math.min(0.1, (now - (o.sampledAt || now)) / 1000);
  o.sampledAt = now;
  o.delay = o.delay == null ? want : o.delay + (want - o.delay) * ease(0.6, since);
  const rt = now - o.delay * 1000;
  const last = list[list.length - 1];
  if (rt >= last.t) {                                         // past the newest message: keep going for a moment
    const prev = list[list.length - 2];
    const over = Math.min(NET.extrapolate, (rt - last.t) / 1000);
    if (prev && o.moving && last.t > prev.t) {
      const span = (last.t - prev.t) / 1000;
      out.x = last.x + (last.x - prev.x) / span * over;
      out.z = last.z + (last.z - prev.z) / span * over;
    } else { out.x = last.x; out.z = last.z; }
    out.y = last.y; out.f = last.f;
    return true;
  }
  let i = list.length - 1;
  while (i > 0 && list[i - 1].t > rt) i--;
  const a = list[Math.max(0, i - 1)], b = list[i];
  const u = b.t > a.t ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 1;
  out.x = a.x + (b.x - a.x) * u; out.z = a.z + (b.z - a.z) * u; out.y = a.y + (b.y - a.y) * u;
  // Sideways, a curve instead of straight lines: a Hermite spline whose speed at each message is worked out from the
  // messages either side of it. Someone running round in a circle then moves round a circle, not a polygon with a
  // little kink in speed and direction at every message (13 a second). With no message either side yet it's the same
  // straight line as above. Speeds are capped at 1.5 times this stretch's own, so stopping doesn't overshoot.
  const h = (b.t - a.t) / 1000;
  if (h > 0 && i >= 1) {
    const p0 = list[i - 2] || a, p3 = list[i + 1] || b;
    const seg = Math.hypot(b.x - a.x, b.z - a.z) / h, cap = seg * 1.5;
    const tan = (p, q) => {                                   // speed (m/s) from message p to message q, capped
      const dt = (q.t - p.t) / 1000 || h;
      let vx = (q.x - p.x) / dt, vz = (q.z - p.z) / dt;
      const l = Math.hypot(vx, vz);
      if (l > cap) { vx *= cap / l; vz *= cap / l; }
      return [vx * h, vz * h];
    };
    const [ax, az] = tan(p0, b), [bx, bz] = tan(a, p3);
    const u2 = u * u, u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3, h11 = u3 - u2;
    out.x = h00 * a.x + h10 * ax + h01 * b.x + h11 * bx;
    out.z = h00 * a.z + h10 * az + h01 * b.z + h11 * bz;
  }
  out.f = a.f + angleTo(a.f, b.f) * u;
  return true;
}
const netAt = { x: 0, z: 0, y: 0, f: 0 };

function updatePeople(dt) {
  const now = performance.now();
  for (const o of S.people.values()) {
    const show = o.online && o.placed && o.area === S.area;
    o.avatar.group.visible = show;
    if (!show) continue;
    // where the replay buffer says they are (or, before any movement message, where the room update put them)
    if (!sampleSnaps(o, now, netAt)) Object.assign(netAt, o.target);
    // a light final smoothing takes the corner off the switch from "keep going" back to real messages
    const k = ease(28, dt);
    const dx = netAt.x - o.cur.x, dz = netAt.z - o.cur.z;
    o.cur.x += dx * k; o.cur.z += dz * k; const y0 = o.cur.y;
    o.cur.y += (netAt.y - o.cur.y) * ease(20, dt);
    o.vy = (o.vy || 0) + ((o.cur.y - y0) / Math.max(dt, 1e-3) - (o.vy || 0)) * ease(12, dt);   // how fast they rise or drop
    o.cur.f += angleTo(o.cur.f, netAt.f) * ease(18, dt);
    // how fast they're really going (metres a second), smoothed, so their legs keep in step with the ground
    const inst = Math.hypot(dx * k, dz * k) / Math.max(dt, 1e-3);
    o.speed = (o.speed || 0) + (inst - (o.speed || 0)) * ease(10, dt);
    const sp = o.speed / 10;
    o.avatar.group.position.set(o.cur.x, 0, o.cur.z);
    o.avatar.group.rotation.y = o.cur.f;
    // what they're doing: newer servers pass k (1 in the air, 2 crouching, 4 going up); older ones only the height
    const air = o.k != null ? !!(o.k & 1) : o.cur.y > 0.05, crouch = !!(o.k & 2);
    // Nothing heard for a while (their tab went to the background, so their page stopped sending): stop them walking on the spot.
    if (o.moving && performance.now() - o.seen > 4000) o.moving = 0;
    const mv = o.moving ? clamp(typeof o.moving === "number" && o.moving > 1 ? o.moving : sp / WALK * 10, 0.6, 2) : 0;
    if (mv && !air) {                         // their footsteps, quieter the further away
      o.stepD = (o.stepD || 0) + mv * WALK * dt;
      if (o.stepD > 0.7 + mv * 0.25) {
        o.stepD = 0;
        const ddx = o.cur.x - player.x, ddz = o.cur.z - player.z, dist = Math.hypot(ddx, ddz);
        const pan = dist > 0.1 ? (ddx * Math.cos(cam.yaw) - ddz * Math.sin(cam.yaw)) / dist : 0;
        audio.step(0.5, Math.max(1, dist), pan, crouch, o.cur.x, o.cur.z);
      }
    }
    const lvl = voice?.levelOf(o.id) || (S.dcSpeaking.get(o.id) ? 0.6 : 0);
    o.avatar.speaking += (lvl - o.avatar.speaking) * Math.min(1, dt * 12);
    o.avatar.voiceOn = o.voice;
    const hideBody = bodyHidden(o.id);
    o.avatar.rig.visible = !hideBody; o.avatar.blob.visible = !hideBody;
    // going up (k bit 4), or dropping (their height falling fast: the fall pose), or neither
    const vy = o.k & 4 ? 1 : air && o.vy < -1.5 ? -3 : -1;
    o.avatar.update(dt, mv, o.cur.y, { air, vy, crouch, speed: air ? 0 : o.speed, seatH: o.avatar.sitting ? seatHeight(o.cur.x, o.cur.z) : 0 });
  }
  const mine = voice?.on ? voice.level : S.dcSpeaking.get(me.id) ? 0.6 : 0;
  me.avatar.speaking += (mine - me.avatar.speaking) * Math.min(1, dt * 12);
  me.avatar.voiceOn = !!voice?.on && !voice.muted;
}

let lastSent = { x: 0, z: 0, f: 0, m: 0, k: 0, y: 0, t: 0 };
function sendMove(force) {
  if (!S.connected || !S.area) return;
  const now = performance.now();
  const m = player.speed > 0.05 ? Math.max(1, Math.round(player.speed * 10) / 10) : 0;          // 1 walking, more when running
  const k = (player.air ? 1 : 0) | (player.crouch ? 2 : 0) | (player.vy > 0.5 ? 4 : 0);
  const changed = Math.abs(player.x - lastSent.x) > 0.02 || Math.abs(player.z - lastSent.z) > 0.02 || Math.abs(angleTo(lastSent.f, player.f)) > 0.03 || m !== lastSent.m || k !== lastSent.k || Math.abs(player.y - lastSent.y) > 0.05;
  // about 15 a second while moving (the replay buffer above needs a steady stream), at once when you jump or land,
  // and every 2.5 s standing still so late joiners see you
  const gate = k !== lastSent.k ? 30 : 66;
  if (!force && (now - lastSent.t < gate || (!changed && now - lastSent.t < 2500))) return;
  lastSent = { x: player.x, z: player.z, f: player.f, m, k, y: player.y, t: now };
  // c = our clock when sent (see addSnap: it lets everyone else replay the moves with the gaps we really sent them at)
  S.socket.emit("live", { t: "mv", p: [round(player.x), round(player.z), Math.round(player.f * 1000) / 1000], a: S.area, m, k, y: round(player.y), c: Math.round(now) % 1e7 });
}
const round = v => Math.round(v * 100) / 100;

// ---- Server ----------------------------------------------------------------------------------------------------------------
function connect() {
  if (!window.io) { setNet("Offline: the games server couldn't load, so you're on your own.", "bad"); return; }
  const socket = S.socket = Live.connect();
  socket.on("connect", () => {
    const hello = { playerId: me.id, name: me.name || "Guest" };
    const done = r => {
      if (!r || r.error) { setNet(r?.error || "Couldn't join the hangout.", "bad"); return; }
      S.connected = true; S.joined = true;
      setNet("", "ok");
      socket.emit("action", { type: "look", look });
      socket.emit("action", { type: "voice", on: !!voice?.on });
      if (S.area) socket.emit("action", { type: "area", area: S.area, p: [player.x, player.z, player.f] });
      sendMove(true);
    };
    socket.emit("join", { ...hello, room: "hangout" }, done);   // one hangout for everyone: the website and every Discord call
  });
  socket.on("state", onState);
  socket.on("live", onLive);
  socket.on("disconnect", () => { S.connected = false; setNet("Reconnecting to the games server…", "warn"); });
  socket.on("connect_error", () => { if (!S.joined) setNet("The games server is offline, so you're here on your own. It runs on the ACE host's PC.", "bad"); });
}

function setNet(text, cls) {
  const n = $("netNote");
  n.textContent = text;
  n.className = "net-note " + (cls || "");
  n.hidden = !text;
}

// ---- Starting games from the arcade -------------------------------------------------------------------------------------------
async function launch(game, title) {
  if (!S.connected) { toast("The games server is offline, so games can't start from here right now."); return; }
  if (S.launching) return;
  S.launching = true;
  toast(`Starting ${title}…`);
  try {
    const code = await new Promise((resolve, reject) => {
      const s = Live.connect();
      const t = setTimeout(() => { s.disconnect(); reject(new Error("The games server didn't answer.")); }, 9000);
      s.on("connect", () => s.emit("create", { game, playerId: me.id, name: me.name || "Guest" }, r => {
        clearTimeout(t);
        s.disconnect();
        if (r && r.room) resolve(r.room); else reject(new Error(r?.error || "Couldn't start the game."));
      }));
    });
    S.socket.emit("action", { type: "launch", game, room: code, title });
    window.AceFX?.sound?.("ding");
    await sleep(350);
    goToGame(game, code, true);
  } catch (e) {
    toast(e.message || "Couldn't start the game.", 5000);
  } finally { S.launching = false; }
}

// Games started at a cabinet open over the Hangout instead of leaving it: you stay standing in the arcade (others still see
// you, voice keeps going) and "Back to the arcade" closes the game. The person who started it can bring everyone back.
function goToGame(game, code, host, watch) {
  if (S.playing) closeGame();
  $("launch").hidden = true;
  clearInterval(launchTimer);
  freeMouse();
  keys.clear();
  S.paused = true;
  const wrap = document.createElement("div");
  wrap.className = "play-frame";
  wrap.innerHTML = `<div class="play-bar"><button type="button" class="btn" data-back>← Back<span class="long"> to the ${esc(engine.areaName(S.area || "arcade"))}</span> <kbd>Esc</kbd></button>` +
    (host ? `<button type="button" class="btn ghost" data-all title="Closes the game for everyone who joined from the Hangout">Everyone back</button>` : "") +
    `</div><iframe title="Game" allow="autoplay; microphone; clipboard-write; fullscreen"></iframe>`;
  const frame = wrap.querySelector("iframe");
  frame.src = `${window.AcePaths ? AcePaths.path(game) : `../${encodeURIComponent(game)}/`}?room=${encodeURIComponent(code)}&embed=1${watch ? "&watch=1" : ""}`;   // watch: spectate
  // The game's own links home (the ACE Games badge) mean "leave the game": close it rather than show the site in here.
  frame.addEventListener("load", () => {
    try {
      const w = frame.contentWindow;
      if ((window.AcePaths ? AcePaths.id(w.location.pathname) : w.location.pathname.split("/")[1]) !== game) { closeGame(); return; }
      w.addEventListener("keydown", e => {                // Esc (when you're not typing) also takes you back
        const t = e.target, typingThere = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
        if (e.key === "Escape" && !typingThere && !e.defaultPrevented) closeGame();
      });
    } catch { /* not ours */ }
  });
  wrap.querySelector("[data-back]").onclick = () => closeGame();
  const all = wrap.querySelector("[data-all]");
  if (all) all.onclick = () => {
    if (S.connected) S.socket.emit("live", { t: "x", k: "arcade.back", d: { room: code } });
    closeGame();
  };
  document.body.appendChild(wrap);
  S.playing = { game, code, wrap, spot: { area: S.area, x: player.x, z: player.z, f: player.f, yaw: cam.yaw, pitch: cam.pitch } };
  canvas.style.visibility = "hidden";
  if (mobile) setTimeout(() => { if (S.playing) unloadWorld(); }, 300);   // phones: give the memory back too, rebuilt on return
  requestAnimationFrame(() => wrap.classList.add("show"));
  frame.focus();
}
function closeGame(by) {
  const P = S.playing;
  if (!P) return;
  S.playing = null;
  S.paused = false;
  P.wrap.classList.remove("show");
  P.wrap.querySelector("iframe").src = "about:blank";     // leaves the game (your seat is kept if you go back in)
  setTimeout(() => P.wrap.remove(), 250);
  if (by) toast(`${by} brought everyone back to the arcade.`, 3500);
  canvas.style.visibility = "";
  if (S.stopped) { S.stopped = false; clock.update(); clock.getDelta(); requestAnimationFrame(frame); }
  if (S.unloaded) reloadWorld(P.spot);
  canvas.focus?.();
}
/** Built rooms stay in memory so walking back is instant, but not all sixteen: each holds 100-400k vertices of
 *  baked geometry on the graphics card, and a phone that walked the whole Hangout ran out (the "graphics lost" crash).
 *  Keep the few used last (the room you left and the hallway are nearly always among them) and rebuild the rest
 *  when you go back, the same way a phone rebuilds after a game. */
const KEEP_ROOMS = mobile ? 3 : 6;
function forgetOldRooms() {
  const ids = [...S.built.keys()].filter(k => k !== S.area);
  for (const k of ids.slice(0, Math.max(0, ids.length - (KEEP_ROOMS - 1)))) {
    const R = S.built.get(k);
    S.built.delete(k);
    disposeRoom(R);
  }
}
/** Throw away every built room (geometry, textures) while a game is open on a phone. */
function unloadWorld() {
  if (!S.R) return;
  S.R.leaves.forEach(fn => safe(fn));
  scene.remove(S.R.root);
  for (const R of S.built.values()) disposeRoom(R);
  S.built.clear();
  S.R = null;
  renderer.renderLists.dispose();
  S.unloaded = true;
}
async function reloadWorld(spot) {
  S.unloaded = false;
  const keep = S.area;
  S.area = null;                                   // so enterArea builds it again
  await enterArea(spot.area || keep);
  if (S.area !== (spot.area || keep)) return;
  player.x = spot.x; player.z = spot.z; player.f = spot.f; cam.yaw = spot.yaw; cam.pitch = spot.pitch;
  sendMove(true);
}

let launchTimer = 0;
function launchPrompt(L) {
  clearInterval(launchTimer);
  const box = $("launch");
  const same = L.area === S.area;
  let left = same ? 10 : 0;
  $("launchTitle").textContent = `${L.by} started ${L.title}`;
  const tick = () => {
    $("launchSub").textContent = left > 0 ? `Taking you there in ${left}…` : "Jump in with them?";
    if (same && left-- <= 0) { clearInterval(launchTimer); goToGame(L.game, L.room); }
  };
  box.hidden = false;
  tick();
  if (same) launchTimer = setInterval(tick, 1000);
  $("launchGo").onclick = () => { clearInterval(launchTimer); goToGame(L.game, L.room); };
  $("launchStay").onclick = () => { clearInterval(launchTimer); box.hidden = true; };
  window.AceFX?.sound?.("ding");
}

// ---- Chat, emotes, people ----------------------------------------------------------------------------------------------------------
// Links to other sites. Inside Discord a page can't open them itself: the Discord SDK asks the user and opens them.
function openExternal(url) {
  const sdk = (parentDC && parentDC.sdk) || (DC && DC.sdk);
  if (DC && DC.inDiscord) {
    if (sdk) sdk.commands.openExternalLink({ url }).catch(e => toast("Discord couldn't open the link: " + (e.message || e), 4000));
    else toast("Open " + url + " in your browser.", 6000);
    return;
  }
  window.open(url, "_blank", "noopener");
}
function freeMouse() { S.rmb = false; canvas.classList.remove("turning"); if (document.pointerLockElement) document.exitPointerLock(); }
// Chat (Dec 29 pass): Enter, / or T opens it. While it's open the log above shows the whole history (the server keeps
// the last 30 lines, including ones from before you came) and scrolls; closed, new lines pop up and fade. Up/Down
// bring back what you sent before, "/me waves" is an action line, and a line with your name in it is highlighted
// and stays up longer. The server turns away floods (5 lines in 6 seconds).
S.chatAll = [];                 // every line we know about, oldest first (history panel)
S.sent = [];                    // what I sent, newest last (Up/Down recall)
S.sentAt = -1;
function remember(c) {
  if (S.chatAll.some(x => x.n === c.n && x.src === c.src)) return;
  S.chatAll.push({ ...c, when: Date.now() - (c.ago || 0) * 1000 });
  if (S.chatAll.length > 60) S.chatAll.shift();
}
function openChat() {
  freeMouse();
  $("chatBox").hidden = false;
  $("chatInput").focus();
  S.sentAt = S.sent.length;
  S.chatUnread = 0; drawUnread();
  drawHistory();
}
function closeChat() {
  $("chatBox").hidden = true;
  $("chatLog").classList.remove("open");
  // back to the pop-up view: only lines from the last few seconds stay
  const log = $("chatLog");
  log.innerHTML = "";
  for (const c of S.chatAll.filter(c => Date.now() - c.when < 12000).slice(-6)) log.appendChild(chatLine(c));
}
$("chatBtn").addEventListener("click", openChat);
$("chatBox").addEventListener("submit", e => {
  e.preventDefault();
  const text = $("chatInput").value.trim();
  $("chatInput").value = "";
  $("chatInput").blur();
  closeChat();
  if (!text) return;
  if (S.sent[S.sent.length - 1] !== text) S.sent.push(text);
  if (S.sent.length > 30) S.sent.shift();
  if (S.connected) S.socket.emit("action", { type: "chat", text }, r => { if (r && r.error) toast(r.error, 2500); });
  else { me.avatar.say(text); }
});
// Up/Down: what you sent before (like a terminal); Escape closes.
$("chatInput").addEventListener("keydown", e => {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    if (!S.sent.length) return;
    e.preventDefault();
    S.sentAt = clamp(S.sentAt + (e.key === "ArrowUp" ? -1 : 1), 0, S.sent.length);
    $("chatInput").value = S.sent[S.sentAt] || "";
  }
});
// Clicking away (on the 3D view, Settings...) closes it too, back to the pop-up view.
$("chatInput").addEventListener("blur", () => { setTimeout(() => { if (document.activeElement !== $("chatInput") && $("chatLog").classList.contains("open")) closeChat(); }, 150); });
const mentionsMe = text => {
  const n = (me.name || "").trim();
  return n.length >= 2 && new RegExp(`(^|[^\\p{L}\\p{N}])@?${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(text);
};
const chatClock = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function chatLine(c) {
  const line = document.createElement("p");
  const where = c.area !== S.area ? ` <i>(${esc(WORLD_AREA[c.area] || engine.areaName(c.area))})</i>` : "";
  const tag = c.src && WORLD_TAG[c.src] ? `<span class="world-tag ${esc(c.src)}">${WORLD_TAG[c.src]}</span> ` : "";
  const time = `<time>${chatClock(c.when || Date.now())}</time>`;
  line.innerHTML = c.me ? `${time}${tag}<span class="act">* <b>${esc(c.by)}</b> ${esc(c.text)}</span>${where}` : `${time}${tag}<b>${esc(c.by)}</b>${where} ${esc(c.text)}`;
  if (c.id !== me.id && mentionsMe(c.text)) line.classList.add("mention");
  if (c.id === me.id) line.classList.add("mine");
  return line;
}
function drawHistory() {
  const log = $("chatLog");
  log.classList.add("open");
  log.innerHTML = "";
  if (!S.chatAll.length) { const p = document.createElement("p"); p.className = "empty"; p.textContent = "No messages yet. Say hi!"; log.appendChild(p); }
  for (const c of S.chatAll) log.appendChild(chatLine(c));
  log.scrollTop = log.scrollHeight;
}
function drawUnread() {
  const b = $("chatBtn");
  b.dataset.unread = S.chatUnread > 0 ? (S.chatUnread > 9 ? "9+" : S.chatUnread) : "";
}
function showChat(c) {
  const who = c.id === me.id ? me : S.people.get(c.id);
  if (who && c.area === S.area) who.avatar.say(c.me ? "* " + c.text : c.text);
  const log = $("chatLog");
  const line = chatLine({ ...c, when: c.when || Date.now() - (c.ago || 0) * 1000 });
  log.appendChild(line);
  if (log.classList.contains("open")) { log.scrollTop = log.scrollHeight; return; }
  while (log.children.length > 6) log.firstChild.remove();
  const mention = line.classList.contains("mention");
  if (mention) audio.ping?.();
  if (c.id !== me.id) { S.chatUnread = (S.chatUnread || 0) + 1; drawUnread(); }
  setTimeout(() => line.classList.add("old"), mention ? 30000 : 12000);
}

function emote(e) {
  if (!e) return;
  me.avatar.play(e);
  if (S.connected) S.socket.emit("live", { t: "emo", e });
}
$("emotes").innerHTML = Object.keys(EMOTES).map((e, i) => `<button type="button" data-e="${e}" title="${e} (${i + 1})">${{ wave: "👋", dance: "💃", cheer: "🙌", laugh: "😂", gg: "GG", jump: "⤴", point: "👉", sit: "🪑" }[e]}</button>`).join("");
$("emotes").addEventListener("click", e => { const b = e.target.closest("button"); if (b) emote(b.dataset.e); });
$("emoteBtn").addEventListener("click", () => $("emotes").classList.toggle("open"));

function drawPeople() {
  if (S.dragVol) { drawPeopleSoon(); return; }            // a volume slider is being dragged: redraw after
  const list = [...S.people.values()].filter(p => p.online);
  $("peopleCount").textContent = list.length + 1;
  const vOn = !!voice?.on;
  // Voice line under someone who has voice on while yours is on too: how the call is going + your volume for them.
  const voiceRow = id => {
    const st = voice.statusOf(id), v = voice.personVolume(id);
    const note = st === "trouble" ? '<em class="vbad" title="Your browsers can\'t reach each other right now (a strict network or firewall). Retrying by itself.">Can\'t connect, retrying</em>'
      : st === "connecting" ? '<em>Connecting…</em>' : "";
    return `<div class="vrow" data-vrow="${esc(id)}">${note}<button type="button" class="vmute${v === 0 ? " on" : ""}" data-pmute="${esc(id)}" title="${v === 0 ? "Unmute them (just for you)" : "Mute them (just for you)"}">${v === 0 ? "🔇" : "🔊"}</button><input type="range" min="0" max="2" step="0.05" value="${v}" data-pvol="${esc(id)}" aria-label="Their volume" title="Their volume, just for you"><output>${Math.round(v * 100)}%</output></div>`;
  };
  const row = (name, area, mic, isMe, id) => `<li class="${area === S.area ? "here" : ""}" data-pid="${esc(id || me.id)}"><span class="dot"></span><b>${esc(name)}${isMe ? " (you)" : ""}</b><small>${esc(WORLD_AREA[area] ? "In " + WORLD_AREA[area] : engine.areaName(area))}</small>${mic ? '<span class="mic" title="Voice on">🎙</span>' : ""}${isMe ? "" : `<button type="button" class="go-btn" data-goto="${esc(id)}" title="Go to them">Go</button>`}${isMe ? "" : `<button type="button" class="hide-btn${bodyHidden(id) ? " on" : ""}" data-hide="${esc(id)}" title="${settings.players === "hide" ? "Everyone is hidden (Settings)" : bodyHidden(id) ? "Show them" : "Hide them so they don't block your view"}"${settings.players === "hide" ? " disabled" : ""}>${bodyHidden(id) ? "Show" : "Hide"}</button>`}${!isMe && mic && vOn ? voiceRow(id) : ""}</li>`;
  $("peopleList").innerHTML = row(me.name || "You", S.area, vOn, true) + list.map(p => row(p.src ? `${p.name} (${WORLD_TAG[p.src] || p.src})` : p.name, p.area, p.voice, false, p.id)).join("");
}
// Call status changes come in bursts (everyone connecting at once): redraw the list once, a moment later. Not while a
// volume slider is being dragged, or the redraw would pull it out from under the mouse.
function drawPeopleSoon() {
  clearTimeout(S.peopleT);
  S.peopleT = setTimeout(drawPeople, 250);
}
// Who's talking right now lights up in the players list (checked a few times a second, no full redraw).
function lightTalkers() {
  if (!$("peoplePanel").classList.contains("open")) return;
  for (const li of $("peopleList").children) {
    const id = li.dataset.pid;
    const lv = id === me.id ? (voice?.on ? voice.level : 0) : voice?.levelOf(id) || (S.dcSpeaking.get(id) ? 0.6 : 0);
    li.classList.toggle("talking", lv > 0.12);
  }
}
setInterval(lightTalkers, 150);
$("peopleBtn").addEventListener("click", () => $("peoplePanel").classList.toggle("open"));
$("peopleList").addEventListener("pointerdown", e => { if (e.target.closest("[data-pvol]")) S.dragVol = true; });
addEventListener("pointerup", () => { S.dragVol = false; });
addEventListener("pointercancel", () => { S.dragVol = false; });
$("peopleList").addEventListener("input", e => {
  const r = e.target.closest("[data-pvol]");
  if (!r || !voice) return;
  const id = r.dataset.pvol, v = Number(r.value);
  voice.setPersonVolume(id, v);
  if (v === 1) delete settings.voicePeople[id]; else settings.voicePeople[id] = v;
  r.nextElementSibling.textContent = Math.round(v * 100) + "%";
  const m = r.parentElement.querySelector("[data-pmute]");
  if (m) { m.classList.toggle("on", v === 0); m.textContent = v === 0 ? "🔇" : "🔊"; }
  saveSettings();
});
$("peopleList").addEventListener("click", e => {
  const g = e.target.closest("[data-goto]");
  if (g) { goTo(g.dataset.goto); return; }
  const m = e.target.closest("[data-pmute]");
  if (m && voice) {                                       // mute just for me; unmuting goes back to what it was before
    const id = m.dataset.pmute, was = voice.personVolume(id);
    const v = was === 0 ? (S.unmuteTo?.[id] ?? 1) : 0;
    if (was !== 0) (S.unmuteTo ||= {})[id] = was;
    voice.setPersonVolume(id, v);
    if (v === 1) delete settings.voicePeople[id]; else settings.voicePeople[id] = v;
    saveSettings();
    drawPeople();
    return;
  }
  const b = e.target.closest("[data-hide]");
  if (!b) return;
  const id = b.dataset.hide, i = settings.hidden.indexOf(id);
  if (i >= 0) settings.hidden.splice(i, 1); else settings.hidden.push(id);
  saveSettings();
  drawPeople();
});

// ---- Quick travel: every room, who's in it, one click to go (Tab or the map button) ----------------------------------------------
const ROOM_INFO = {
  lounge: ["Sofas, the jukebox and the big clock", "#a78bfa"], arcade: ["Cabinets that start a game for everyone", "#22b8cf"],
  trophies: ["Clan records and the leaderboard", "#fcc419"], casino: ["Play-money tables and the wheel", "#ff6b6b"],
  hallway: ["The corridor with a door to every room", "#748ffc"], cinema: ["Watch something together", "#ff4655"],
  tabletop: ["ACE Tabletop on a big table", "#e8590c"], studio: ["The six game shows on a stage", "#9775fa"],
  maproom: ["The campaign's world map", "#c89b3c"], dubbooth: ["Dub Off in a recording booth", "#f06595"],
  history: ["The clan's League history, month by month", "#ffd43b"], dungeon: ["Walk the Tabletop map in 3D", "#c8892c"],
  townsquare: ["Town of ACE in a village", "#69db7c"], chessroom: ["Chess tables, clocks and bots", "#dee2e6"],
  cardroom: ["Poker and canasta felts", "#40c057"], mcworld: ["The clan Minecraft server, live", "#6e9f3e"],
};
function travelRooms() {
  const counts = new Map(), names = new Map();
  const add = (area, name) => { counts.set(area, (counts.get(area) || 0) + 1); (names.get(area) || names.set(area, []).get(area)).push(name); };
  for (const p of S.people.values()) if (p.online) add(p.area, p.name);
  return S.order.filter(id => S.areas.has(id) && !id.startsWith("build-")).map(id => ({ id, name: engine.areaName(id), n: counts.get(id) || 0, who: names.get(id) || [] }));
}
function openTravel() {
  if (S.panel?.travel) { S.panel.close(); return; }
  if (S.playing || S.editing || S.entering) return;
  const card = r => {
    const [blurb, color] = ROOM_INFO[r.id] || ["A room built in build mode", "#868e96"];
    const here = r.id === S.area;
    const who = r.who.length ? `${r.who.slice(0, 3).map(esc).join(", ")}${r.who.length > 3 ? ` +${r.who.length - 3}` : ""}` : "";
    return `<button type="button" class="tr-room${here ? " here" : ""}${r.n ? " busy" : ""}" data-go="${esc(r.id)}" style="--c:${color}"${here ? " disabled" : ""}>
      <b>${esc(r.name)}</b><small>${esc(blurb)}</small>
      <span class="tr-who">${here ? "You're here" : r.n ? `<i>${r.n}</i> ${who}` : "Empty"}</span></button>`;
  };
  const rooms = travelRooms();
  const p = openPanel({ title: "Go to a room", wide: true, html: `<p class="tr-tip">Jump straight to any room. Rooms with people in them glow.<span class="tr-key"> Press Tab to open or close this.</span></p><div class="tr-grid">${rooms.map(card).join("")}</div>` });
  p.travel = true;
  p.el.addEventListener("click", e => {
    const b = e.target.closest("[data-go]");
    if (!b || b.disabled) return;
    p.close();
    enterArea(b.dataset.go);
  });
}
/** Go to the room a friend is in and stand next to them. */
async function goTo(id) {
  const o = S.people.get(id);
  if (!o || !o.online || !S.areas.has(o.area)) return;
  $("peoplePanel").classList.remove("open");
  if (o.area !== S.area) await enterArea(o.area);
  if (S.area !== o.area) return;
  const a = (o.cur.f || 0) + Math.PI;                       // in front of them, facing them
  engine.teleport(S.area, { x: o.cur.x + Math.sin(a) * -1.4, z: o.cur.z + Math.cos(a) * -1.4, facing: a });
}
$("travelBtn").addEventListener("click", openTravel);

let toastTimer = 0, toastHide = 0;
function toast(text, ms = 3200) {
  const t = $("toast");
  t.textContent = text;
  t.classList.toggle("low", locked() || !!S.shiftLock || firstPerson());   // keep clear of the browser's "press Esc" bar
  t.hidden = false;
  t.classList.add("show");
  clearTimeout(toastTimer); clearTimeout(toastHide);     // a new toast mustn't be hidden by the last one's fade-out
  toastTimer = setTimeout(() => { t.classList.remove("show"); toastHide = setTimeout(() => { t.hidden = true; }, 300); }, ms);
}

// ---- Panels (2D windows rooms can open) -----------------------------------------------------------------------------------------
function openPanel(p) {
  if (S.panel) S.panel.close();
  freeMouse();
  const wrap = document.createElement("div");
  wrap.className = "panel-wrap";
  wrap.innerHTML = `<section class="panel ${p.wide ? "wide" : ""}" role="dialog" aria-label="${esc(p.title || "")}">
    <header><h2>${esc(p.title || "")}</h2><button type="button" class="x" aria-label="Close">✕</button></header>
    <div class="panel-body"></div></section>`;
  const body = wrap.querySelector(".panel-body");
  if (p.html) body.innerHTML = p.html;
  document.body.appendChild(wrap);
  keys.clear();
  const api = {
    el: body,
    close() {
      if (S.panel !== api) return;
      S.panel = null;
      wrap.remove();
      safe(p.onClose || (() => {}));
    },
  };
  wrap.querySelector(".x").addEventListener("click", api.close);
  wrap.addEventListener("click", e => {                // links to other sites (Discord needs its SDK for those)
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || !/^https?:/i.test(a.getAttribute("href")) || new URL(a.href).origin === location.origin) return;
    e.preventDefault();
    openExternal(a.href);
  });
  wrap.addEventListener("pointerdown", e => { if (e.target === wrap) api.close(); });
  S.panel = api;
  return api;
}

// ---- Clan records (trophy room) ---------------------------------------------------------------------------------------------------
let clanPromise = null;
function clan() {
  if (!clanPromise) {
    clanPromise = fetch(Live.SERVER + "/api/hangout/lookup/clan", { cache: "no-store" })
      .then(r => r.ok ? r.json() : Promise.reject(new Error("The games server is offline.")))
      .then(d => d.error ? Promise.reject(new Error(d.error)) : d);
    clanPromise.catch(() => setTimeout(() => { clanPromise = null; }, 30000));
  }
  return clanPromise;
}

// ---- Voice ------------------------------------------------------------------------------------------------------------------------
// The voice button: first click turns voice on. After that a click mutes/unmutes, or with push-to-talk you hold it
// (phones) or hold B (keyboard) to talk. Settings has the voice volume, mic picker, push-to-talk and echo fix; the
// players list has a volume slider per person.
let voice = null;
const PTT_KEY = "b";
function voiceSettings() {
  return { volume: settings.voiceVol, ptt: settings.ptt, mic: settings.mic, echoFix: settings.echoFix, duck: settings.duck, people: settings.voicePeople };
}
async function voiceButton() {
  if (voice?.on) { if (!voice.ptt) toggleMute(); return; }   // push-to-talk: the button is held, see pointer events below
  if (!voice) {
    voice = new Voice({ myId: me.id, signal: (to, d) => S.connected && S.socket.emit("live", { t: "sig", to, d }), settings: voiceSettings() });
    voice.onChange = () => drawPeopleSoon();
  }
  $("voiceBtn").disabled = true;
  const mode = await voice.start();
  $("voiceBtn").disabled = false;
  if (DC && mode !== "mic") {                    // Discord didn't let the activity have the mic
    voice.stop();
    toast("Discord doesn't let activities use your mic, so talk in the Discord call as normal. Proximity voice works on games.aceclan.lol/hangout in a browser.", 8000);
    return;
  }
  if (S.connected) S.socket.emit("action", { type: "voice", on: true });
  voice.sync([...S.people.values()].filter(o => o.online && o.voice).map(o => o.id));
  const how = voice.ptt ? (mobile ? "Hold the mic button to talk." : "Hold B (or the mic button) to talk.") : "M mutes you.";
  if (mode === "mic") toast(DC ? "Proximity voice is on. Mute yourself in Discord so people don't hear you twice." : `Voice is on. People hear you louder the closer you are. ${how}`, 5000);
  else toast("Your mic isn't available, so you can listen but nobody will hear you. Check the browser's mic permission.", 6000);
  drawVoice();
  drawPeople();
}
function toggleMute() {
  if (!voice?.on) return;
  if (voice.ptt) { toast(`Push-to-talk is on: hold ${mobile ? "the mic button" : "B"} to talk.`, 1800); return; }
  voice.setMuted(!voice.muted);
  toast(voice.muted ? "Mic muted" : "Mic on", 1400);
  drawVoice();
}
/** Push-to-talk pressed or released (key B or holding the mic button). */
function pttHold(down) {
  if (!voice?.on || !voice.ptt) return;
  voice.hold(down);
  drawVoice();
}
function leaveVoice() {
  voice?.stop();
  if (S.connected) S.socket.emit("action", { type: "voice", on: false });
  drawVoice();
  drawPeople();
}
function drawVoice() {
  const b = $("voiceBtn");
  const on = !!voice?.on;
  const talking = on && voice.sending;
  b.classList.toggle("on", talking || (on && !voice.ptt && !voice.muted));
  b.classList.toggle("muted", on && voice.muted);
  b.classList.toggle("ptt", on && voice.ptt && !voice.muted);
  $("voiceLabel").textContent = !on ? "Voice"
    : !voice.stream ? "Listening"
    : voice.muted ? "Muted"
    : voice.ptt ? (talking ? "Talking" : mobile ? "Hold to talk" : "Hold B")
    : "Mic on";
  $("leaveVoice").hidden = !on;
}
$("voiceBtn").addEventListener("click", voiceButton);
$("leaveVoice").addEventListener("click", leaveVoice);
// Holding the mic button talks while push-to-talk is on (phones have no B key). Pointer capture keeps it held if the
// finger slides off the button.
$("voiceBtn").addEventListener("pointerdown", e => { if (voice?.on && voice.ptt) { $("voiceBtn").setPointerCapture?.(e.pointerId); pttHold(true); } });
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) $("voiceBtn").addEventListener(ev, () => pttHold(false));
addEventListener("keydown", e => { if (e.key.toLowerCase() === PTT_KEY && !e.repeat && !typing() && !S.playing) pttHold(true); });
addEventListener("keyup", e => { if (e.key.toLowerCase() === PTT_KEY) pttHold(false); });
addEventListener("blur", () => pttHold(false));     // let go if the window loses focus mid-sentence

// ---- Your look --------------------------------------------------------------------------------------------------------------------
function openLook(first) {
  freeMouse();
  S.lookFirst = !!first;
  S.editing = true;
  document.body.classList.add("editing");
  const sw = (list, key) => list.map(c => `<button type="button" class="sw ${look[key] === c ? "on" : ""}" data-k="${key}" data-v="${c}" style="--c:${c}" aria-label="${c}"></button>`).join("");
  const label = v => v === "none" ? "No hat" : v === "natural" ? "Their own" : v[0].toUpperCase() + v.slice(1);
  const chip = (list, key) => list.map(v => `<button type="button" class="chip ${look[key] === v ? "on" : ""}" data-k="${key}" data-v="${v}">${label(v)}</button>`).join("");
  const chars = CHARACTERS.map(c => `<button type="button" class="chip ${look.style === c.id ? "on" : ""}" data-k="style" data-v="${c.id}">${esc(c.name)}</button>`).join("");
  const nameLocked = !!(DC && DC.inDiscord && me.name);
  $("lookPanel").innerHTML = `
    <h1>${first ? "Welcome to the <span>Hangout</span>" : "Your look"}</h1>
    ${first ? `<p class="muted">Walk around with the clan, start games together at the arcade, and check the trophy room.</p>` : ""}
    <label class="field">Your name<input id="nameInput" maxlength="20" value="${esc(me.name)}" placeholder="Name the others will see" ${nameLocked ? "readonly" : ""}></label>
    <div class="group"><h3>Character</h3><div class="row">${chars}</div></div>
    <div class="group"><h3>Top</h3><div class="row">${sw(BODY_COLORS, "body")}</div></div>
    <div class="group"><h3>Trousers</h3><div class="row">${sw(ACCENT_COLORS, "accent")}</div></div>
    <div class="group"><h3>Skin</h3><div class="row">${sw(SKIN_COLORS, "skin")}</div></div>
    <div class="group"><h3>Hat</h3><div class="row">${chip(HATS, "hat")}</div></div>
    <div class="group"><h3>Face</h3><div class="row">${chip(FACES, "face")}</div></div>
    <div class="look-actions">
      <button type="button" class="btn ghost" id="lookRandom">Shuffle</button>
      <button type="button" class="btn primary" id="lookDone">${first ? "Enter the Hangout" : "Done"}</button>
    </div>
    <p class="error" id="lookError" hidden></p>`;
  $("lookPanel").hidden = false;
  const p = $("lookPanel");
  p.onclick = e => {
    const b = e.target.closest("[data-k]");
    if (b) {
      look = cleanLook({ ...look, [b.dataset.k]: b.dataset.v });
      p.querySelectorAll(`[data-k="${b.dataset.k}"]`).forEach(x => x.classList.toggle("on", x === b));
      me.avatar.setLook(look);
      if (b.dataset.k === "hat" || b.dataset.k === "face" || b.dataset.k === "style") me.avatar.play("wave");
    }
  };
  $("lookRandom").onclick = () => { look = cleanLook(randomLook()); me.avatar.setLook(look); me.avatar.play("dance"); openLook(first); };
  $("lookDone").onclick = () => {
    const name = $("nameInput").value.replace(/\s+/g, " ").trim().slice(0, 20);
    if (!name) { $("lookError").textContent = "Pick a name first."; $("lookError").hidden = false; return; }
    me.name = name;
    Live.setName(name);
    me.avatar.setName(name);
    store.set("ace-hangout-look", JSON.stringify(look));
    $("lookPanel").hidden = true;
    S.editing = false;
    document.body.classList.remove("editing");
    cam.yaw = player.f + Math.PI;
    if (!S.socket) connect();
    else if (S.connected) {
      S.socket.emit("action", { type: "rename", name });
      S.socket.emit("action", { type: "look", look });
    }
    drawPeople();
    if (first) showHelp();
  };
  me.avatar.play("wave");
}
$("lookBtn").addEventListener("click", () => openLook(false));

// ---- Settings: movement style, graphics, sound ----------------------------------------------------------------------------
function openSettings() {
  freeMouse();
  keys.clear();
  S.settingsOpen = true;
  const seg = (key, list) => `<div class="seg">${list.map(([v, n]) => `<button type="button" class="${String(settings[key]) === String(v) ? "on" : ""}" data-set="${key}" data-v="${v}">${esc(n)}</button>`).join("")}</div>`;
  const moves = MOVE_IDS.map(id => `<button type="button" class="move-card ${settings.move === id ? "on" : ""}" data-set="move" data-v="${id}"><b>${esc(MOVES[id].name)}</b><small>${esc(MOVES[id].blurb)}</small></button>`).join("");
  const slider = (key, label, min, max, stepv) => `<label class="slide"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${stepv}" value="${settings[key]}" data-range="${key}"><output>${fmt(key, settings[key])}</output></label>`;
  const P = $("settingsPanel");
  P.innerHTML = `
    <header><h2>Settings</h2><button type="button" class="x" id="settingsClose" aria-label="Close">✕</button></header>
    <div class="set-body">
      <h3>Movement style</h3>
      <div class="moves">${moves}</div>
      <p class="muted small">Only changes how you move on your screen. Everyone else sees you walk around as normal.</p>
      <h3>Graphics</h3>
      ${seg("gfx", Object.entries(TIERS).map(([k, t]) => [k, t.name]))}
      <p class="muted small" id="gfxNote">${gfxNote()}</p>
      <h3>Frame rate</h3>
      ${seg("fps", [["60", "Smooth 60"], ["screen", "Match my screen"]])}
      <p class="muted small"><span id="fpsNow">${pace.describe()}</span> "Match my screen" draws every refresh on a fast screen (smoother, but warmer and more battery).</p>
      <h3>Sound</h3>
      ${slider("music", "Music and ambience", 0, 1, 0.05)}
      ${slider("sfx", "Footsteps and effects", 0, 1, 0.05)}
      ${DC ? "" : `<h3>Voice</h3>
      ${slider("voiceVol", "Everyone's voices", 0, 2, 0.05)}
      <label class="slide"><span>Microphone</span><select data-mic><option value="">Browser default</option></select></label>
      <label class="check"><input type="checkbox" data-check="ptt" ${settings.ptt ? "checked" : ""}> Push to talk: ${mobile ? "hold the mic button" : "hold B (or the mic button)"} to talk</label>
      <label class="check"><input type="checkbox" data-check="echoFix" ${settings.echoFix ? "checked" : ""}> Echo fix for speakers (stops your speakers sending everyone's voices back to them)</label>
      <label class="check"><input type="checkbox" data-check="duck" ${settings.duck ? "checked" : ""}> Lower the Cinema film while people near you talk</label>
      <p class="muted small">To change one person's volume or mute them just for you, open the players list.</p>`}
      <h3>Camera</h3>
      ${slider("sens", "Mouse sensitivity", 0.3, 2.5, 0.05)}
      ${slider("fov", "First-person field of view", 60, 100, 1)}
      <label class="check"><input type="checkbox" data-check="invert" ${settings.invert ? "checked" : ""}> Invert looking up and down</label>
      <label class="check"><input type="checkbox" data-check="follow" ${settings.follow ? "checked" : ""}> Follow camera: swings round behind you as you walk</label>
      <p class="muted small">A game controller works too: left stick walks, right stick looks, A jumps, X uses, B goes back, Y opens quick travel, LB and RB zoom, the d-pad emotes.</p>
      <h3>Fly and noclip</h3>
      <label class="check"><input type="checkbox" data-check="fly" ${settings.fly ? "checked" : ""}> Fly: ${mobile ? "hold jump to go up, let go to drift down" : "Space goes up, C goes down, double-tap W to fly fast"}</label>
      <label class="check"><input type="checkbox" data-check="noclip" ${settings.noclip ? "checked" : ""}> Noclip: walk and fly through walls and furniture</label>
      <p class="muted small">Only for you. Everyone else sees you floating where you are.</p>
      <h3>Other players</h3>
      ${seg("players", [["show", "Show everyone"], ["hide", "Hide everyone"]])}
      <p class="muted small">Hidden players keep their name tag so you know where they are. To hide one person, use Hide next to their name in the players list.</p>
    </div>`;
  P.hidden = false;
  requestAnimationFrame(() => P.classList.add("show"));
  $("settingsClose").onclick = closeSettings;
  // Fill the mic list (the names only show once the browser has been allowed to use the mic).
  const micSel = P.querySelector("[data-mic]");
  if (micSel) {
    Voice.mics().then(list => {
      micSel.innerHTML = `<option value="">Browser default</option>` + list.filter(d => d.deviceId && d.deviceId !== "default")
        .map((d, i) => `<option value="${esc(d.deviceId)}"${d.deviceId === settings.mic ? " selected" : ""}>${esc(d.label || "Microphone " + (i + 1))}</option>`).join("");
    });
    micSel.onchange = () => { settings.mic = micSel.value; saveSettings(); voice?.setMic(settings.mic); };
  }
  P.onclick = e => {
    const b = e.target.closest("[data-set]");
    if (!b) return;
    const key = b.dataset.set, v = b.dataset.v;
    settings[key] = v;
    saveSettings();
    P.querySelectorAll(`[data-set="${key}"]`).forEach(x => x.classList.toggle("on", x === b));
    if (key === "gfx") { setTier(v); S.gfxPicked = true; $("gfxNote").textContent = gfxNote(); }
    if (key === "move") applyMove();
    if (key === "fps") { pace.apply(); $("fpsNow").textContent = pace.describe(); }
    if (key === "players") drawPeople();
  };
  P.oninput = e => {
    const r = e.target.closest("[data-range]"), c = e.target.closest("[data-check]");
    if (c) {
      settings[c.dataset.check] = c.checked; saveSettings();
      if (voice && c.dataset.check === "ptt") { voice.setPtt(c.checked); drawVoice(); }
      if (voice && c.dataset.check === "echoFix") voice.setEchoFix(c.checked);
      if (voice && c.dataset.check === "duck") voice.duckFilm = c.checked;
      if (c.dataset.check === "fly" && !c.checked) { player.air = player.y > 0.01; player.vy = 0; }   // fly off: fall back down
      if (c.dataset.check === "noclip" && !c.checked) {               // back inside the room, and out of anything you're inside
        const B = S.R?.bounds;
        if (B) { player.x = clamp(player.x, -B.w / 2 + 0.6, B.w / 2 - 0.6); player.z = clamp(player.z, -B.d / 2 + 0.6, B.d / 2 - 0.6); }
        [player.x, player.z] = collide(player.x, player.z);
      }
      return;
    }
    if (!r) return;
    const key = r.dataset.range, v = Number(r.value);
    settings[key] = v;
    r.nextElementSibling.textContent = fmt(key, v);
    if (key === "music" || key === "sfx") audio.setVolume(key, v);
    if (key === "voiceVol") voice?.setVolume(v);
    saveSettings();
  };
}
function fmt(key, v) { return key === "fov" ? v + "°" : key === "sens" ? v.toFixed(2) + "×" : Math.round(v * 100) + "%"; }
function gfxNote() {
  return { low: "Fastest: no shadows or glow. Best for phones and older laptops.",
    medium: "Shadows, glow on neon and screens, and the room's light on everything. The best pick for most computers.",
    high: "Soft shadows, glow, and shiny reflective floors. Needs a decent graphics card." }[gfx.tier];
}
function closeSettings() {
  const P = $("settingsPanel");
  S.settingsOpen = false;
  P.classList.remove("show");
  setTimeout(() => { if (!S.settingsOpen) P.hidden = true; }, 250);
}
$("settingsBtn").addEventListener("click", () => (S.settingsOpen ? closeSettings() : openSettings()));

function showHelp() {
  if (store.get("ace-hangout-help")) return;
  store.set("ace-hangout-help", "1");
  $("help").hidden = false;
  setTimeout(() => $("help").classList.add("show"), 30);
  const close = () => { $("help").classList.remove("show"); setTimeout(() => { $("help").hidden = true; }, 300); };
  $("helpClose").onclick = () => { clearTimeout(S.helpTimer); close(); };
  clearTimeout(S.helpTimer);
  S.helpTimer = setTimeout(close, 14000);
}
$("helpBtn").addEventListener("click", () => { store.set("ace-hangout-help", ""); showHelp(); });

// ---- Frame loop -------------------------------------------------------------------------------------------------------------------
const clock = new THREE.Timer();
const frustum = new THREE.Frustum(), viewBox = new THREE.Matrix4(), sphere = new THREE.Sphere();
let slow = 0, frames = 0, tAcc = 0, lastF = 0;

// ---- Frame pacing ---------------------------------------------------------------------------------------------------
// The Hangout draws about 60 frames a second by default (more only costs power and heat). The old cap skipped any
// refresh that came less than 15 ms after the last drawn frame, which is fine on a 60 or 120 Hz screen but uneven
// everywhere else: a 144 Hz screen drew every third refresh (48 fps), 90 Hz every second (45 fps) and 75 Hz every
// second (37 fps), and those low numbers then made the auto-graphics drop the graphics for no reason.
// Now the screen's real refresh rate is measured (the middle of the last 60 gaps between refreshes), and the Hangout
// draws every n-th refresh, with n the most refreshes that still give 60 frames a second or more:
//   60 / 75 / 90 / 100 Hz -> every refresh (60 / 75 / 90 / 100 fps)
//   120 / 144 / 165 Hz    -> every 2nd     (60 / 72 / 82 fps)
//   240 Hz                -> every 4th     (60 fps)
// Every drawn frame is the same number of refreshes apart, which is what looks smooth. Settings > Frame rate >
// "Match my screen" draws every refresh instead (all 144 on a 144 Hz screen).
const pace = {
  gaps: [],             // the latest gaps between screen refreshes (ms)
  refresh: 1000 / 60,   // the measured time between two refreshes
  every: 1,             // draw every n-th refresh
  count: 0,             // refreshes since the last drawn frame
  last: 0,              // when the last refresh came
  /** Called on every screen refresh. True when this one should be drawn. */
  tick(now) {
    const gap = now - this.last;
    this.last = now;
    // gaps over 50 ms are a busy page or a hidden tab, not the screen's rate: leave them out of the measurement
    if (gap > 2 && gap < 50) {
      this.gaps.push(gap);
      if (this.gaps.length >= 60) {
        const sorted = this.gaps.sort((a, b) => a - b);
        this.refresh = sorted[sorted.length >> 1];
        this.gaps = [];
        this.apply();
      }
    }
    if (++this.count < this.every) return false;
    this.count = 0;
    return true;
  },
  /** Work out n again from the measured refresh and the Frame rate setting. */
  apply() {
    this.every = settings.fps === "screen" ? 1 : Math.max(1, Math.floor((1000 / 60) / this.refresh + 0.15));
  },
  /** What the screen and the Hangout run at right now, for the settings note. */
  describe() {
    const hz = Math.round(1000 / this.refresh), fps = Math.round(hz / this.every);
    // gaps longer than a 55 Hz screen's are the computer being busy, not the screen
    if (this.refresh > 18) return `Your computer is drawing about ${hz} frames a second right now.`;
    return `Your screen refreshes ${hz} times a second, so the Hangout draws ${fps} frames a second.`;
  },
};

/** How far away a mesh is (metres to its nearest edge), or Infinity when it's hidden or off screen. */
function viewDist(m) {
  if (!m || !m.visible) return Infinity;
  if (!m.geometry) return 0;
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  sphere.copy(m.geometry.boundingSphere).applyMatrix4(m.matrixWorld);
  if (!frustum.intersectsSphere(sphere)) return Infinity;
  return Math.max(0, sphere.center.distanceTo(camera.position) - sphere.radius);
}
/** A game controller's buttons and camera stick, once a frame (its left stick and A are read in step()). The layout is
 *  in pad.js. Buttons reuse what the keyboard does: B sends Esc, so it closes whatever Esc would close. */
function padFrame(dt) {
  gamepad.poll();
  if (!gamepad.connected || S.playing) return;       // a game open over the Hangout reads the controller itself
  if (gamepad.firstUse) toast("Controller ready: left stick walks, right stick looks, A jumps, X uses, Y travels, LB/RB zoom.", 5200);
  const P = gamepad.pressed;
  if (P.has("b")) dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  if (P.has("start")) $("settingsBtn").click();
  if (S.settingsOpen || S.editing) return;
  if (P.has("y") || P.has("back")) { if (S.panel?.travel) S.panel.close(); else if (!S.panel) openTravel(); }
  if (frozen() || typing()) return;
  if (P.has("a")) jump();
  if (P.has("x")) useNearest();
  if (P.has("l3")) player.sprint = !player.sprint;
  if (P.has("lb")) zoom(1.25);
  if (P.has("rb")) zoom(0.8);
  ["up", "right", "down", "left"].forEach((d, i) => { if (P.has(d)) emote(Object.keys(EMOTES)[i]); });
  if (gamepad.lx || gamepad.ly) {                        // the right stick turns the camera (pad.js already curved it)
    cam.manualAt = performance.now();
    cam.yaw -= gamepad.lx * 3.6 * settings.sens * dt;
    const fp = firstPerson();
    cam.pitch = clamp(cam.pitch + gamepad.ly * 2.4 * settings.sens * dt * (settings.invert ? -1 : 1), fp ? -1.45 : -0.6, fp ? 1.45 : 1.3);
  }
}

// Smooth time steps. requestAnimationFrame hands every frame the time its screen refresh started, which ticks evenly;
// reading the clock inside the frame instead picks up however late the browser got round to running us (a millisecond
// or two of wobble every frame), and that wobble shows as a faint shimmer in anything that moves. On top of that, a gap
// that's within a quarter refresh of a whole number of refreshes is rounded to it: the screen can only show frames on
// refreshes, so that's how much time really passed between two pictures.
let lastTs = 0;
function frameDt(ts) {
  const raw = lastTs ? (ts - lastTs) / 1000 : 1 / 60;
  lastTs = ts;
  const r = pace.refresh / 1000, n = Math.round(raw / r);
  const snapped = n >= 1 && Math.abs(raw - n * r) < r * 0.25 ? n * r : raw;
  return Math.min(0.05, Math.max(0.001, snapped));
}
function frame(ts) {
  if (S.playing) { S.stopped = true; lastTs = 0; return; }   // a game is open over the Hangout: the world isn't drawn or moved at all
  requestAnimationFrame(frame);
  if (typeof ts !== "number") ts = performance.now();         // first call by hand
  // Frame pacing (see pace below): on a fast screen only every n-th screen refresh is drawn, so frames come out evenly.
  // Checked first, so a skipped refresh also skips the walking, room and camera work (the clock isn't read on a skipped
  // refresh, so the next drawn frame's dt covers the gap).
  if (!pace.tick(ts)) return;
  clock.update();
  const dt = frameDt(ts);
  padFrame(dt);
  const t = clock.getElapsed();
  if (S.R) {
    step(dt);
    for (const fn of S.R.frames) safe(fn, dt, t);
    // Animated screens only redraw while you could see them: in view and near enough to make out (each redraw re-uploads
    // the picture to the graphics card, and a room like the arcade has two dozen of them).
    // (last frame's camera: rooms ask engine.inView from their onFrame, before the camera moves this frame)
    camera.updateMatrixWorld(); viewBox.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(viewBox);
    for (const s of S.R.screens) if (t >= s.next) {
      s.next = t + 1 / s.fps;
      const far = viewDist(s.mesh);
      if (far > 26) continue;
      if (far > 9) s.next = t + 3 / s.fps;           // across the room: a third as often (too small to tell)
      s.t = t; s.redraw();
    }
    if (hoverEv) { const e = hoverEv; hoverEv = null; if (!S.rmb && !locked()) hoverAt(e); }
  }
  S.hooks.frame.forEach(fn => safe(fn, dt, t));
  updatePeople(dt);
  voice?.update({ x: player.x, z: player.z, yaw: cam.yaw + Math.PI }, id => {
    const o = S.people.get(id);
    return o ? { x: o.cur.x, z: o.cur.z, sameRoom: o.online && o.area === S.area } : null;
  }, dt);
  placeCamera(dt);
  sendMove(false);
  audio.tick(dt);
  lightPool.update(dt, player.x, (player.y || 0) + 1.5, player.z);
  gfx.tick(dt);
  gfx.render();
  // Keeping it smooth: after about 4 seconds under 45 frames a second, drop the graphics a step (High, Medium, Low,
  // then fewer pixels). Not saved, so it's back to your setting next time; picking a setting yourself stops it.
  // Measured on the real clock: dt is capped at 0.05 s, which made a slow device look faster than it was.
  // A screen or battery saver that holds the page at 30 frames a second (iPhone Low Power Mode, many Android battery
  // savers) never gets faster with fewer pixels, so once a lower resolution brings no gain it stops there instead of
  // blurring the picture down to the floor.
  const now = performance.now();
  if (now - lastF > 500) { frames = 0; tAcc = now; }   // a pause (a game was open, the tab was hidden) isn't slowness
  lastF = now;
  frames++;
  if (now - tAcc > 2000) {
    const rate = frames * 1000 / (now - tAcc);
    frames = 0; tAcc = now;
    const settling = now - (S.enteredAt || 0) < 3000 || document.hidden || S.playing || S.entering;
    if (S.lowered && !settling) {                       // did the last step down help?
      if (rate < S.lowered * 1.1) S.gfxCapped = true;
      S.lowered = 0;
    }
    if (rate < 45 && !settling && !S.gfxPicked && !S.gfxCapped) {
      if (++slow >= 2) {
        slow = 0;
        const i = TIER_ORDER.indexOf(gfx.tier);
        if (i > 0) {
          setTier(TIER_ORDER[i - 1]);
          toast(`Graphics lowered to ${TIERS[gfx.tier].name} to keep things smooth. You can change it with the gear.`, 4500);
        } else if (gfx.lower()) S.lowered = rate;
      }
    } else slow = 0;
    // and back up: a long run of smooth frames at a lowered resolution steps it up again (Senseless-style adaptive
    // resolution), unless lowering didn't help in the first place
    if (rate >= 57 && !settling && gfx.scale < 1 && !S.gfxCapped && !S.lowered) {
      if (++S.fastRuns >= 5) { S.fastRuns = 0; gfx.raise(); }
    } else S.fastRuns = 0;
  }
}

// ---- For add-ons (build mode, the world map): window.hangout ------------------------------------------------------------
window.hangout = {
  THREE, scene, camera, renderer, engine, makeKit, player, cam,
  get area() { return S.area; },
  get room() { return S.R; },                          // { root, blocks, doors, uses, spawns, ... } of the room you're in
  get socket() { return S.socket; },
  get connected() { return S.connected; },
  get voice() { return voice; },
  settings, gfx, audio,
  me: () => ({ id: me.id, name: me.name, look }),
  /** Everyone else on screen: id -> { cur: where they're shown, target: their newest message, avatar, ... } (tests use it) */
  get people() { return S.people; },
  /** Stop (true) or allow (false) walking with the keys and joystick, e.g. while a build menu is open. */
  pause(on) { S.paused = !!on; if (on) keys.clear(); },
  /** Go to a room by id (fades, puts you at its spawn; with from, at the door that leads back to that room). */
  enter: (id, from) => enterArea(id, from),
  /** Throw away a built room and build it again (after build mode saved it); you stay where you are if you're in it. */
  async reload(id, data) {
    const a = S.areas.get(id);
    if (!a) return;
    if (data !== undefined) a.data = data;
    a.v = V + "-" + Date.now();
    const old = S.built.get(id);
    S.built.delete(id);
    if (S.area === id) {
      const keep = { x: player.x, z: player.z, f: player.f };
      S.area = null;
      if (S.R) { scene.remove(S.R.root); S.R.leaves.forEach(fn => safe(fn)); S.R = null; }   // the room's own clean-up (timers, sockets, keys) runs first
      await enterArea(id);
      Object.assign(player, { x: keep.x, z: keep.z, f: keep.f });
    }
    if (old && old !== S.R) disposeRoom(old);
  },
  addAreas, setLinks,
  areas: () => [...S.areas.values()],
  /** A round button in the top bar: { title, svg or text, onClick }. Returns the button. */
  addButton(p) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hud-btn icon";
    b.title = p.title || "";
    b.innerHTML = p.svg || esc(p.text || "?");
    b.addEventListener("click", p.onClick);
    document.querySelector(".hud-right").prepend(b);
    return b;
  },
  /** on("area", fn(id, room)), on("frame", fn(dt, t)), on("state", fn(serverState)) */
  on(ev, fn) { (S.hooks[ev] || []).push(fn); },
  panel: p => openPanel(p),
  toast: (t, ms) => toast(t, ms),
  /** For tests and for checking a slow computer: the measured screen rate, how many refreshes each frame takes and the
   *  rooms already built. */
  debug: () => ({ refresh: pace.refresh, every: pace.every, built: [...S.built.keys()] }),
};

// ---- Start ------------------------------------------------------------------------------------------------------------------------
document.body.classList.toggle("touch", mobile);
(async () => {
  try {
    await loadAreas();
    // ?room=<id> lands straight in that room (Tabletop's "Walk in 3D" opens ?room=dungeon); anything else: the start room
    const want = new URLSearchParams(location.search).get("room");
    if (want && S.areas.has(want)) await enterArea(want);
    if (!S.area) await enterArea(S.start);
  } catch (e) {
    console.error(e);
    $("boot").querySelector("p").textContent = "The hangout couldn't load. Reload the page to try again.";
    return;
  }
  preloadStyle(look.style);
  $("boot").classList.add("gone");
  setTimeout(() => $("boot").remove(), 600);
  requestAnimationFrame(frame);
  applyMove();
  if (me.name && store.get("ace-hangout-look")) { connect(); showHelp(); }   // been here before: straight in
  else openLook(true);
})();
document.addEventListener("visibilitychange", () => { if (document.hidden) keys.clear(); });
