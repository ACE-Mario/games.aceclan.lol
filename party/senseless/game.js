// ACE Senseless: the 3D game while a level is on. senseless.js (the room page) mounts it once the game starts and
// hands it every room update. Plays the level from SPEC.md: world.js draws it, sounds.js makes every noise,
// voice.js is the proximity voice, and signals/signals.js (the hand signals) plugs in if it's there.
//
// What each role gets on this page (the server has already left out what they can't perceive):
//   blind: black screen, the echo view only (claps, footsteps and sounds light up edges for a moment), spoken
//          narration, a chime when something usable is in reach. Full 3D sound and voice.
//   deaf:  full picture; no sound or voice at all. Sounds become ripples in the world, captions and edge markers;
//          people talking get a ring.
//   mute:  full picture and sound; the microphone is never opened.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { STYLES } from "../../hangout/avatar.js?v=20261209d";
import { Avatar } from "./character.js?v=20261224r";
import { buildWorld, makeEnv, echo, echoMaterial, CELL, SYMBOLS, SYMBOL_NAME, cellCentre, drawSymbol } from "./world.js?v=20261227a";
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from "../../shared/vendor/three-extras.min.js";
import { makeSounds, SOUNDS, CLICK_GAP } from "./sounds.js?v=20261229a";
import { Voice } from "./voice.js?v=20261224a";
import { settings, set as setSetting, onChange as onSettingsChange, keyOf, ACTION } from "./ui/settings.js?v=20261223m";
import { makeInput } from "./ui/input.js?v=20261223m";
import { makeMenu } from "./ui/menu.js?v=20261223m";
import { startGate, levelIntro, levelOutro, noteCard, loadingHtml, levelNames } from "./ui/screens.js?v=20261223m";
import { roleBadge, keyName, padGlyph } from "./ui/icons.js?v=20261223m";

const V = "20261223a";
const ROLE = {
  blind: { name: "Blind", color: "#f5a524", icon: "👁", rule: "You can't see. Space claps: the echo shows the room for a moment. Talk, and listen." },
  deaf: { name: "Deaf", color: "#2bb3a3", icon: "👂", rule: "You can't hear anything. Sounds show up as ripples and captions. You can talk." },
  mute: { name: "Mute", color: "#8b7bff", icon: "👄", rule: "You can't talk. Use hand signals (Q), pings and claps. You can see and hear." },
};
const WALK = 3.9, QUIET = 1.9, RADIUS = 0.32, REACH = 2.3;
const ACCEL = 11, STOP = 15;               // how quickly you get up to speed and stop (1/s)
const HEAD = 1.55, HEAD_LOW = 1.12;        // eye height standing / crouched
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const mobile = matchMedia("(pointer: coarse)").matches;

export function mount({ root, api }) {
  const socket = api.socket;
  const st = {};                     // latest room update
  let me = "", role = null, seat = null;
  let world = null, levelKey = "";
  let alive = true;

  // ---- DOM ------------------------------------------------------------------------------------------------------
  root.innerHTML = `
    <canvas class="sl-canvas"></canvas>
    <div class="sl-vignette"></div>
    <div class="sl-hud">
      <div class="sl-top"><div class="sl-level"><small></small><b></b></div><div class="sl-clock"></div></div>
      <div class="sl-team"></div>
      <div class="sl-role"></div>
      <div class="sl-prompt" hidden></div>
      <div class="sl-caps" aria-live="polite"></div>
      <div class="sl-edges"></div>
      <div class="sl-card" hidden></div>
      <div class="sl-flash"></div>
      <div class="sl-panel" hidden></div>
      <div class="sl-voice"></div>
      <div class="sl-help" hidden></div>
      <div class="sl-signals"></div>
      <div class="sl-touch" hidden>
        <div class="sl-stick"><span></span></div>
        <button type="button" class="sl-tbtn sl-tuse">Use</button>
        <button type="button" class="sl-tbtn sl-tclap">Clap</button>
        <button type="button" class="sl-tbtn sl-tmenu" aria-label="Menu">☰</button>
      </div>
      <div class="sl-dot" hidden></div>
      <div class="sl-intro-layer" hidden></div>
      <div class="sl-notes"></div>
      <div class="sl-lockhint" hidden>Click to look around</div>
      <div class="sl-start" hidden></div>
      <div class="sl-menu-layer" hidden></div>
      <div class="sl-load-layer" hidden></div>
    </div>`;
  const q = sel => root.querySelector(sel);
  const canvas = q(".sl-canvas");
  const hud = { level: q(".sl-level"), clock: q(".sl-clock"), team: q(".sl-team"), role: q(".sl-role"), prompt: q(".sl-prompt"),
    caps: q(".sl-caps"), edges: q(".sl-edges"), card: q(".sl-card"), flash: q(".sl-flash"), panel: q(".sl-panel"),
    voice: q(".sl-voice"), help: q(".sl-help"), signals: q(".sl-signals"), touch: q(".sl-touch"), start: q(".sl-start"),
    dot: q(".sl-dot"), intro: q(".sl-intro-layer"), notes: q(".sl-notes"), lockhint: q(".sl-lockhint"), menu: q(".sl-menu-layer"), load: q(".sl-load-layer") };
  // keys go through the rebinding translator; controllers press the same keys (ui/input.js)
  const input = makeInput({
    ui: () => (menu && menu.isOpen ? hud.menu : panel ? hud.panel : !hud.start.hidden ? hud.start : null),
    onPause: inMenu => { if (inMenu) { if (menu.isOpen) menu.close(); } else if (started) menu.open(); },
    onAny: kind => { if (kind !== usingPad) { usingPad = kind; drawHelp(); nearId = undefined; } },
  });
  let usingPad = "key";

  // ---- Renderer ---------------------------------------------------------------------------------------------------
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: "high-performance" });
  } catch (e) {
    root.innerHTML = `<div class="sl-nogl"><h2>ACE Senseless needs 3D graphics</h2><p>Your browser couldn't start WebGL. Try another browser, or turn on hardware acceleration.</p></div>`;
    return { update() {}, unmount() {} };
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  // Graphics: "auto" adapts the resolution to keep the frame rate up; "low" draws at 0.75x with no bloom; "high"
  // up to 1.5x with bloom. The menus' settings store fires "senseless-settings" with { graphics }.
  const gfx = { mode: "auto", scale: 1, bloom: !mobile, frames: 0, slow: 0, fast: 0, t: 0 };
  const dprMax = () => Math.min(gfx.mode === "high" ? 1.5 : 1.25, devicePixelRatio || 1);
  function applyGfx() {
    const want = gfx.mode === "low" ? 0.75 : gfx.mode === "high" ? dprMax() : Math.min(dprMax(), gfx.scale);
    gfx.bloom = gfx.mode === "high" || (gfx.mode === "auto" && !mobile && gfx.scale >= 0.9);
    renderer.setPixelRatio(want);
    resize();
  }
  function onSettings(e) {
    const g = (e && e.detail && e.detail.graphics) || (window.__slSettings && window.__slSettings.graphics);
    if (g && g !== gfx.mode) { gfx.mode = g; gfx.scale = 1; applyGfx(); }
  }
  addEventListener("senseless-settings", onSettings);
  renderer.setPixelRatio(Math.min(1.25, devicePixelRatio || 1));
  // a lost graphics context (driver reset, too many tabs) shows a message instead of a frozen page
  let glLost = false;
  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault(); glLost = true;
    const m = document.createElement("div");
    m.className = "sl-nogl";
    m.innerHTML = "<h2>Graphics stopped</h2><p>Your browser reset its 3D graphics (this happens with many 3D tabs open or a busy graphics card). Close other 3D tabs, then reload. Your place in the run is kept.</p><button class=\"btn\" type=\"button\">Reload</button>";
    m.querySelector("button").addEventListener("click", () => location.reload());
    root.appendChild(m);
  });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.08, 120);
  const hemi = new THREE.HemisphereLight("#ffe0b8", "#2a1d12", 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#ffffff", 0);
  sun.position.set(10, 20, 6);
  scene.add(sun);
  // a few live lights that sit on the lamps nearest the camera: highlights on walls, light on people and moving parts
  const POOL = 6;
  const pool = Array.from({ length: POOL }, () => { const L = new THREE.PointLight("#ffffff", 0, 11, 2); L.userData.k = 0; scene.add(L); return L; });
  let poolT = 0;
  function lightPool(dt) {
    if (!world || role === "blind") { pool.forEach(L => { L.intensity = 0; }); return; }
    poolT -= dt;
    if (poolT <= 0) {
      poolT = 0.3;
      const cx = camera.position.x, cz = camera.position.z;
      const lit = world.lamps.filter(L => !L.group || world.darkK[L.group - 1] > 0.5)
        .map(L => [L, (L.x - cx) ** 2 + (L.z - cz) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, POOL).map(a => a[0]);
      // keep lights on lamps that are still wanted, move the rest
      const keep = new Set();
      pool.forEach(L => { if (L.userData.lamp && lit.includes(L.userData.lamp)) keep.add(L.userData.lamp); else L.userData.lamp = null; });
      const free = lit.filter(l => !keep.has(l));
      pool.forEach(L => { if (!L.userData.lamp && free.length) { L.userData.lamp = free.shift(); L.userData.k = 0; L.position.set(L.userData.lamp.x, 2.7, L.userData.lamp.z); L.color.set(world.palette.lamp); } });
    }
    pool.forEach(L => { const want = L.userData.lamp ? 1 : 0; L.userData.k += (want - L.userData.k) * Math.min(1, dt * 4); L.intensity = 5 * L.userData.k; });
  }
  // the finish: gentle bloom on lamps and lights only (high threshold), then tone mapping
  let composer = null, bloom = null;
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, null));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.5, 0.92);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  } catch (e) { console.warn("Senseless: no bloom", e); composer = null; }
  scene.fog = new THREE.Fog("#000000", 6, 34);
  const fx = new THREE.Group();          // ripples, pings
  scene.add(fx);

  function resize() {
    const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  resize();

  // ---- Me ---------------------------------------------------------------------------------------------------------
  const P = { x: 0, z: 0, yaw: 0, pitch: -0.32, y: 0, tpN: null, falling: 0, moving: 0, quiet: false, stepT: 0, bumpT: 0, pushT: 0, pushHeld: 0,
    vx: 0, vz: 0, crouchOn: false, head: HEAD, bobT: 0, bobK: 0 };
  const people = new Map();              // id -> { av, x, z, yaw, tx, tz, tyaw, m, q, stepT, name, role }
  let tagsHiddenUntil = 0;                // name tags off for a moment (the Level clear card)
  let sounds = null, voice = null, Signals = null;
  let lastEv = null;
  let started = false;                   // the "click to start" gate (audio + mic need a click)
  const keys = { held: new Set() };
  let panel = null;                      // { id, kind }
  let card = null;

  // ---- Helpers on the level ----------------------------------------------------------------------------------------
  const lv = () => st.level;
  function charAt(c, r) {
    const L = lv();
    if (!L || r < 0 || r >= L.h || c < 0 || c >= L.w) return "#";
    return L.map[r][c];
  }
  const cellOf = (x, z) => [Math.floor(x / CELL), Math.floor(z / CELL)];
  function doorClosed(c, r) {
    if (!world) return false;
    for (const rec of world.things.values()) if (rec.t.type === "door" && rec.t.at[0] === c && rec.t.at[1] === r) return rec.solid ? rec.solid() : !rec.on;
    return false;
  }
  function crateAt(c, r) {
    for (const [id, cell] of Object.entries(st.crates || {})) if (cell[0] === c && cell[1] === r) return id;
    return null;
  }
  function solid(c, r) {
    const ch = charAt(c, r);
    return ch === "#" || ch === "w" || ch === "_" || doorClosed(c, r) || !!crateAt(c, r);
  }
  function bridged(c, r) {
    if (!world) return false;
    for (const rec of world.things.values()) {
      if (rec.t.type !== "bridge" || !rec.on) continue;
      const cells = rec.t.cells && rec.t.cells.length ? rec.t.cells : [[rec.t.at[0], rec.t.at[1]]];
      if (cells.some(([a, b]) => a === c && b === r)) return true;
    }
    return Object.values(st.crates || {}).some(([a, b]) => a === c && b === r);
  }
  // The way with the longest run of floor from a spot (where to face when you arrive)
  function openYaw(x, z) {
    const [c, r] = cellOf(x, z);
    let best = 0, yaw = 0;
    for (const [dc, dr, y] of [[0, -1, 0], [-1, 0, Math.PI / 2], [0, 1, Math.PI], [1, 0, -Math.PI / 2]]) {
      let n = 0;
      while (n < 30 && !solid(c + dc * (n + 1), r + dr * (n + 1)) && charAt(c + dc * (n + 1), r + dr * (n + 1)) !== "#") n++;
      if (n > best) { best = n; yaw = y; }
    }
    return yaw;
  }
  const isPit = (c, r) => " x".includes(charAt(c, r)) && !bridged(c, r);
  function thingPos(t) {
    const [cx, cz] = cellCentre(t.at[0], t.at[1]);
    const off = { n: [0, -0.9], s: [0, 0.9], e: [0.9, 0], w: [-0.9, 0] }[t.at[2]] || [0, 0];
    return [cx + off[0], t.at[2] ? (t.y ?? 1.35) : 0.6, cz + off[1]];
  }
  // How much a sound / voice from (x2, z2) is muffled on its way to (x1, z1): walls and closed doors muffle,
  // glass blocks voice and halves sounds, railings do nothing.
  function occlusion(x1, z1, x2, z2, isVoice = false) {
    const d = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(1, Math.ceil(d / 0.4));
    let walls = 0, glass = 0, last = "";
    for (let i = 1; i < n; i++) {
      const x = x1 + (x2 - x1) * i / n, z = z1 + (z2 - z1) * i / n;
      const [c, r] = cellOf(x, z);
      const key = c + "," + r;
      if (key === last) continue;
      last = key;
      const ch = charAt(c, r);
      if (ch === "#" || doorClosed(c, r)) walls++;
      else if (ch === "w") glass++;
    }
    if (isVoice && glass) return { gain: 0, cutoff: 400 };
    let gain = 1, cutoff = 18000;
    if (walls) { gain = walls === 1 ? 0.28 : 0.12; cutoff = walls === 1 ? 750 : 420; }
    if (glass) { gain *= 0.5; cutoff = Math.min(cutoff, 2400); }
    return { gain, cutoff };
  }

  // ---- Settings ------------------------------------------------------------------------------------------------------
  // (ui/settings.js: one store, saved, shared with the renderer and the sounds through "senseless-settings")
  const offSettings = onSettingsChange(k => {
    if (sounds) { sounds.setVolume(settings.volume); if (sounds.setMix) sounds.setMix({ sfx: settings.sfx, ambience: settings.ambience, music: settings.music, ui: settings.ui }); }
    if (voice && voice.setVolume) voice.setVolume(settings.voice);
    if (/help|binds/.test(k)) drawHelp();
  });

  // ---- Speech (narration for the blind, and spoken notes) ---------------------------------------------------------
  function say(text, urgent = false) {
    if (!window.speechSynthesis || role === "deaf" || !text) return;
    try {
      if (urgent) speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text));
      u.rate = settings.narrationRate || 1.05; u.pitch = 0.95; u.volume = Math.min(1, (settings.narration ?? 1) * Math.min(1, settings.volume + 0.1));
      if (sounds && sounds.duckMusic) { u.onstart = () => sounds.duckMusic(true); u.onend = u.onerror = () => sounds.duckMusic(false); }
      speechSynthesis.speak(u);
    } catch { /* no voices */ }
  }

  // ---- Cards, captions, flashes -----------------------------------------------------------------------------------
  function showCard(html, ms = 4200, cls = "") {
    hud.card.innerHTML = html;
    hud.card.className = "sl-card show " + cls;
    hud.card.hidden = false;
    clearTimeout(card);
    if (ms) card = setTimeout(() => { hud.card.classList.remove("show"); setTimeout(() => { if (!hud.card.classList.contains("show")) hud.card.hidden = true; }, 400); }, ms);
  }
  function flash(kind) {
    if (kind !== "tap") input.rumble(kind === "zap" ? 0.8 : 0.55, kind === "zap" ? 320 : 240);
    hud.flash.className = "sl-flash " + kind;
    void hud.flash.offsetWidth;
    hud.flash.classList.add("go");
  }
  function direction(x, z) {
    const dx = x - P.x, dz = z - P.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) return { word: "right here", ang: 0, dist };
    let a = Math.atan2(-dx, -dz) - P.yaw;        // 0 = straight ahead
    a = Math.atan2(Math.sin(a), Math.cos(a));
    const deg = a * 180 / Math.PI;
    const word = Math.abs(deg) < 35 ? "ahead" : Math.abs(deg) > 140 ? "behind" : deg > 0 ? "left" : "right";
    return { word, ang: a, dist };
  }
  function caption(text, at) {
    if (role !== "deaf" || !text) return;
    const d = at ? direction(at[0], at[2]) : null;
    const el = document.createElement("div");
    el.className = "sl-cap";
    const arrow = d ? `<i style="transform:rotate(${-d.ang}rad)">↑</i>` : "<i>•</i>";
    el.innerHTML = `${arrow}<span>${esc(text)}</span>${d ? `<small>${esc(d.word)}${d.dist >= 1.2 ? " · " + Math.round(d.dist) + " m" : ""}</small>` : ""}`;
    hud.caps.prepend(el);
    while (hud.caps.children.length > 5) hud.caps.lastChild.remove();
    setTimeout(() => el.classList.add("old"), 3500);
    setTimeout(() => el.remove(), 5200);
  }
  // A ripple in the world where a sound was (what the deaf see), and an arrow at the screen edge if it's off screen.
  const rippleGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
  function ripple(at, label, strong = 1) {
    if (!at) return;
    for (let i = 0; i < (strong > 0.6 ? 2 : 1); i++) {
      const m = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({ color: "#bfe9ff", transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
      m.position.set(at[0], Math.max(0.05, Math.min(1.5, (at[1] ?? 0.1) * 0.3)), at[2]);
      m.userData = { t: -i * 0.25, life: 1.4, grow: 1.6 + strong * 2.4 };
      fx.add(m);
    }
    const v = new THREE.Vector3(at[0], at[1] ?? 1, at[2]).project(camera);
    const off = v.z > 1 || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95;
    if (off && role === "deaf") {
      const d = direction(at[0], at[2]);
      const e = document.createElement("div");
      e.className = "sl-edge";
      const a = d.ang;
      const x = 50 - Math.sin(a) * 44, y = 50 - Math.cos(a) * 40;
      e.style.left = x + "%"; e.style.top = y + "%";
      e.style.transform = `translate(-50%,-50%) rotate(${-a}rad)`;
      hud.edges.appendChild(e);
      setTimeout(() => e.remove(), 1400);
    }
    if (label) caption(label, at);
  }
  function tickFx(dt) {
    for (const m of [...fx.children]) {
      const u = m.userData;
      u.t += dt;
      if (u.t < 0) { m.visible = false; continue; }
      m.visible = true;
      const k = u.t / u.life;
      if (k >= 1) { fx.remove(m); m.material.dispose(); continue; }
      const s = 0.3 + k * u.grow;
      m.scale.set(s, s, s);
      m.material.opacity = (1 - k) * 0.85;
    }
  }

  // ---- Echo (blind) ---------------------------------------------------------------------------------------------------
  const clock = () => performance.now() / 1000;
  function pulse(x, z, reach) { if (role === "blind") echo.pulse(x, z, reach, clock()); }

  // ---- Sound play with role rules -------------------------------------------------------------------------------------
  function play(name, at, o = {}) {
    if (role === "blind" && at) pulse(at[0], at[2], o.echo ?? 6);
    if (!sounds) return;
    sounds.play(name, at, o);
  }

  // ---- Start gate: a click so audio and the mic can start ---------------------------------------------------------------
  let gate = null;
  function showStartGate() {
    const team = (st.seats || []).map(x => ({ name: (st.names || {})[x.id] || x.name, role: (st.roleOf || {})[x.id], me: x.id === me }));
    const L = st.level;
    gate = startGate(hud.start, { role, team, levelName: L ? `Level ${(st.levelI ?? 0) + 1} of ${st.levels || 1} · ${L.name}` : "", onGo: go });
  }
  async function go() {
    if (started) return;
    started = true;
    gate = null;
    hud.start.hidden = true;
    await startSounds();
    await startVoice();
    startLoops();
    if (!mobile) lockPointer();
    if (st.level) introCard();
  }
  /** The game's sounds, made for my role: the deaf get none at all (only ripples and captions). */
  async function startSounds() {
    const old = sounds;
    if (old) { old.stopAll(); setTimeout(() => { try { old.ctx && old.ctx.close(); } catch { /* closed */ } }, 1000); }
    const snd = sounds = makeSounds({ deaf: role === "deaf", occlusion: (x, z) => occlusion(P.x, P.z, x, z), onRipple: (at, label) => ripple(at, label, 0.5) });
    await snd.start();
    snd.setVolume(settings.volume);
    if (snd.setMix) snd.setMix({ sfx: settings.sfx, ambience: settings.ambience, music: settings.music, ui: settings.ui });
  }
  /** Voice for my role (none while watching). Run again when my role changes mid-run: the leader's Give seat swaps
   *  seats, and roles go with the seat, so a deaf player moved to the mute's seat must start hearing (and the reverse). */
  let voiceRole;
  async function startVoice() {
    voiceRole = role;
    if (voice) { voice.stop(); voice = null; }
    if (!role) { voiceUi("watch"); return; }
    const v = new Voice({ myId: me, role, roleOf: id => (st.roleOf || {})[id], signal: (to, d) => socket.emit("live", { t: "rtc", to, d }),
      occlusion: (a, b, c, d) => occlusion(a, b, c, d, true) });
    v.volume = settings.voice;
    voice = v;
    const mode = await v.start();
    if (voice !== v) { v.stop(); return; }        // the role changed again while the mic prompt was up
    voiceUi(mode);
    // Teammates who pressed start before us already sent their offers, and those were dropped while our voice was
    // still off (or waiting on the mic prompt): say hello so each pair connects again, whoever started first.
    v.hello(voiceIds());
  }
  function voiceIds() {                   // teammates who are here now (not me, not dropped out)
    return Object.keys(st.pos || {}).filter(id => id !== me && ((st.players || []).find(x => x.id === id) || {}).online);
  }
  function voiceUi(mode) {
    const msg = { mic: "Mic on", listen: "No mic found: listening only", nomic: "Mic off (you're mute)", watch: "Watching" }[mode] || "";
    hud.voice.innerHTML = `<span class="sl-mic ${mode}"></span><span>${esc(msg)}</span>${mode === "mic" ? `<kbd>${esc(keyName(keyOf("mic")))}</kbd>` : ""}
      <button type="button" class="sl-gear" title="Menu (Esc)" aria-label="Menu"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`;
    hud.voice.querySelector(".sl-gear").addEventListener("click", () => menu.open());
  }
  function openSettings() { menu.open("settings"); }

  // ---- Menu (Esc / controller Menu / the button by the mic) -------------------------------------------------------------
  const notesSeen = [];                    // notes found this run, for the menu's Notes page
  const menu = makeMenu({
    el: hud.menu, input, getRole: () => role, getNotes: () => notesSeen,
    hasMix: () => !!(sounds && sounds.setMix),
    sfx: name => { try { if (sounds && sounds.ui) sounds.ui(name); } catch { /* no menu sound */ } },
    onResume: () => { if (started && !mobile && !panel) lockPointer(); },
    onCheckpoint: () => restart(),
    onLeave: () => { location.href = "../../"; },
  });
  // Pointer lock: Esc in the browser drops it without a key event, so losing it mid-game opens the menu.
  let wantUnlock = 0;
  function lockPointer() {
    if (mobile || !started) return;
    try { const r = canvas.requestPointerLock?.({ unadjustedMovement: false }); if (r && r.catch) r.catch(() => {}); } catch { /* not now */ }
  }
  function unlockPointer() { wantUnlock = performance.now(); document.exitPointerLock?.(); }
  const onLockChange = () => {
    const locked = document.pointerLockElement === canvas;
    if (!locked && alive && started && !menu.isOpen && !panel && !(Signals && Signals.blocking && Signals.blocking()) && performance.now() - wantUnlock > 400) menu.open();
  };
  document.addEventListener("pointerlockchange", onLockChange);

  // ---- Level (re)build -------------------------------------------------------------------------------------------------------
  const loops = [];
  function stopLoops() { while (loops.length) loops.pop()(); }
  function startLoops() {
    stopLoops();
    if (!sounds || !st.level || role === "deaf") return;
    loops.push(sounds.loop("ambience", null, { palette: st.level.palette, level: st.level }));
    const ex = exitCentre();
    if (ex) loops.push(sounds.loop("exit_hum", [ex[0], 1, ex[1]], { range: 12 }));
    beamLoops.clear();
    loopSpeakers.clear();
  }
  function exitCentre() {
    const L = st.level;
    if (!L) return null;
    let sx = 0, sz = 0, n = 0;
    L.map.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === "E") { sx += c; sz += r; n++; } }));
    return n ? [(sx / n) * CELL + 1, (sz / n) * CELL + 1] : null;
  }
  const beamLoops = new Map(), loopSpeakers = new Map(), speakerNext = new Map();

  function buildLevel() {
    if (world) { scene.remove(world.root); world.dispose(); }
    world = buildWorld(st.level, { blind: role === "blind" });
    scene.add(world.root);
    const pal = world.palette;
    if (role === "blind") {
      scene.background = new THREE.Color("#000000");
      scene.fog = null;
      scene.environment = null;
      hemi.intensity = 0; sun.intensity = 0;
    } else {
      scene.background = new THREE.Color(pal.sky);
      scene.fog = new THREE.Fog(pal.fog, 6, 34);
      try { scene.environment = makeEnv(renderer, pal); scene.environmentIntensity = 0.35; } catch { scene.environment = null; }
      hemi.color.set(pal.hemi[0]); hemi.groundColor.set(pal.hemi[1]); hemi.intensity = 0.45;
      sun.intensity = 0;
    }
    speakerNext.clear();
    if (started) startLoops();
    applyThings();
  }

  let intro = null, levelFalls = 0;
  function introCard() {
    const L = st.level;
    if (!L) return;
    const n = (st.levelI ?? 0) + 1;
    levelFalls = Object.values(st.falls || {}).reduce((a, b) => a + b, 0);
    if (role === "blind") say(`Level ${n} of ${st.levels}. ${L.name}. ${L.intro || ""}`, true);
    if (intro) intro.dismiss();
    intro = settings.introCards || role === "blind" ? levelIntro(hud.intro, { n, of: st.levels || 1, name: L.name, intro: L.intro, role }) : null;
  }
  // a short loading cover while a level builds (textures, models), so you never see it pop in
  function loading(on, title) {
    if (on) { hud.load.innerHTML = loadingHtml(title || "The Quiet Works", "Building the level"); hud.load.hidden = false; hud.load.firstElementChild.classList.add("show"); return; }
    const box = hud.load.firstElementChild;
    if (!box) return;
    box.classList.remove("show");
    setTimeout(() => { if (hud.load.firstElementChild === box) { hud.load.hidden = true; hud.load.innerHTML = ""; } }, 450);
  }

  // ---- Applying room updates ------------------------------------------------------------------------------------------------
  function applyThings() {
    if (!world) return;
    for (const [id, rec] of world.things) {
      const on = !!(st.things || {})[id];
      const extra = rec.t.type === "keypad" ? { entry: (st.entry || {})[id] } : rec.t.type === "dial" ? { pos: (st.dial || {})[id] } : null;
      if (rec.on !== on || extra) rec.set(on, extra);
      if (rec.setCell && st.crates && st.crates[id]) rec.setCell(...st.crates[id]);
    }
  }

  function update(s) {
    Object.assign(st, s);
    me = s.you;
    seat = s.mySeat;
    const newRole = s.myRole || null;
    if (role !== newRole && world) { levelKey = ""; }
    role = newRole;
    if (started && voiceRole !== undefined && voiceRole !== role) {   // Give seat moved me to another role mid-run
      if ((voiceRole === "deaf") !== (role === "deaf")) startSounds();    // (before the level rebuilds its sound loops)
      startVoice();
    }
    document.body.classList.toggle("sl-blind", role === "blind");
    document.body.classList.toggle("sl-deaf", role === "deaf");
    document.body.classList.toggle("sl-mute", role === "mute");
    if (!s.level) return;
    const key = JSON.stringify([s.levelI, s.level.id, s.level.things.map(t => [t.show, t.play])]);
    const fresh = key !== levelKey;
    if (fresh) {
      levelKey = key;
      loading(true, s.level.name);
      buildLevel();
      requestAnimationFrame(() => requestAnimationFrame(() => loading(false)));
      if (started) introCard();
    }
    applyThings();
    // teleports (spawn, falls, beams, restart)
    if (s.tp && (s.tp.n !== P.tpN || fresh)) {
      const first = P.tpN == null;
      P.tpN = s.tp.n;
      const was = first && (s.pos || {})[me];          // a reload mid-level: carry on where the server last saw you
      if (was && !s.tp.why) { P.x = was[0]; P.z = was[1]; } else { P.x = s.tp.at[0]; P.z = s.tp.at[1]; }
      P.y = 0; P.falling = 0; P.vx = P.vz = 0;
      if (first || fresh) P.yaw = openYaw(P.x, P.z);
      sendMove(true);
    }
    // people
    for (const [id, p] of Object.entries(s.pos || {})) {
      if (id === me) continue;
      let o = people.get(id);
      if (!o) {
        const name = (s.players.find(x => x.id === id) || {}).name || "Player";
        o = { x: p[0], z: p[1], yaw: p[2], tx: p[0], tz: p[1], tyaw: p[2], m: 0, q: 0, stepT: 0, name };
        people.set(id, o);
      }
      if (fresh) { o.x = o.tx = p[0]; o.z = o.tz = p[1]; }
    }
    for (const id of [...people.keys()]) if (!(s.pos || {})[id]) { const o = people.get(id); if (o.av) { scene.remove(o.av.group); o.av.dispose(); } people.delete(id); }
    syncAvatars();
    if (voice) voice.sync(voiceIds());
    // events
    const evs = s.ev || [];
    if (lastEv == null) lastEv = evs.length ? evs[evs.length - 1].n : 0;
    for (const e of evs) if (e.n > lastEv) { lastEv = e.n; onEvent(e); }
    drawTeam();
    drawTop();
    if (panel && panel.kind !== "settings") drawPanel();
  }

  // ---- Avatars ------------------------------------------------------------------------------------------------------------
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function lookFor(id, r) {
    const h = hash(id);
    return { style: STYLES[h % STYLES.length].id, body: (ROLE[r] || {}).color || "#888888", accent: "#f4f1ea",
      skin: ["#f1c27d", "#ffdbac", "#e0ac69", "#c68642", "#8d5524"][(h >> 5) % 5], hat: "none", face: "natural",
      role: r, pants: ["#3c5a8c", "#4a4f5c", "#5b4a3a", "#2f6b5a"][(h >> 9) % 4] };
  }
  let mine = null;
  function syncAvatars() {
    const all = [[me, P]];
    for (const [id, o] of people) all.push([id, o]);
    for (const [id, o] of all) {
      const r = (st.roleOf || {})[id];
      const name = (st.names || {})[id] || (st.players.find(x => x.id === id) || {}).name || "";
      if (!o.av) {
        o.av = new Avatar(lookFor(id, r), name);
        scene.add(o.av.group);
        if (id === me) mine = o.av;
      }
      if (o.role !== r) { o.role = r; o.av.setLook(lookFor(id, r)); }
      const tag = name + (ROLE[r] ? " · " + ROLE[r].name : "");
      if (o.tagText !== tag) { o.tagText = tag; o.av.setName(tag); }
      o.tagOn = role !== "blind" && id !== me;
      o.av.tag.visible = o.tagOn && performance.now() >= tagsHiddenUntil;
    }
  }
  let echoT = 0;
  function echoAvatars(dt) {             // the blind see people only as echo outlines
    if (role !== "blind") return;
    echoT -= dt;
    if (echoT > 0) return;
    echoT = 0.5;
    const em = echoAvatars.mat || (echoAvatars.mat = echoMaterial(false, 1.2));
    const fix = av => av && av.group.traverse(o => {
      if (o.isMesh && !o.userData.echoed && o !== av.blob && o !== av.ring) { o.userData.echoed = true; o.material = em; }
      if (o === av.blob || o === av.ring || o.isSprite || o.userData.face) o.visible = false;
    });
    fix(mine);
    for (const o of people.values()) fix(o.av);
  }

  // ---- Events from the room ---------------------------------------------------------------------------------------------------
  function onEvent(e) {
    if (e.ripple !== undefined) { ripple(e.ripple, e.cap || "a sound", 0.7); return; }
    if (!e.s) return;
    const at = e.at;
    const s = e.s;
    if (s === "level_start") { play("level_start", null); return; }
    if (s === "level_done") {
      play("level_done", null);
      const last = (st.splits || [])[st.splits.length - 1];
      const more = (st.levelI ?? 0) + 1 < (st.levels || 0);
      const fallsNow = Object.values(st.falls || {}).reduce((a, b) => a + b, 0);
      if (intro) intro.dismiss();
      tagsHiddenUntil = performance.now() + 6000;   // everyone is bunched on the exit: their name tags covered the Level clear card
      levelNames().then(nm => {
        if (!alive) return;
        const ids = Object.keys(nm), next = more ? nm[ids[(st.levelI ?? 0) + 1]] || "the next level" : null;
        const o = levelOutro(hud.intro, { name: st.level ? st.level.name : "", levelId: last ? last.level : (st.level || {}).id, secs: last ? last.secs : 0,
          falls: Math.max(0, fallsNow - levelFalls), next, wait: 6 });
        if (role === "blind") say(`Level clear in ${last ? Math.floor(last.secs / 60) + " minutes " + (last.secs % 60) + " seconds" : ""}. ${o.isNew && o.best !== "First clear" ? "New best time. " : ""}${more ? "Next level coming up." : ""}`, true);
      });
      if (window.AceFX && AceFX.confetti && role !== "blind") AceFX.confetti();
      return;
    }
    if (s === "checkpoint") { play("checkpoint", null); toast("Checkpoint"); if (role === "blind") say("Checkpoint."); return; }
    if (s === "note") {
      const text = e.text || "";
      const sense = e.sense || "both";
      if (role !== "blind" && sense !== "hear") {
        noteCard(hud.notes, { text, from: e.role ? `Note for the ${e.role}` : "Note" });
        notesSeen.push({ text, level: st.level ? st.level.name : "" });
      }
      if (role !== "deaf" && (sense === "hear" || (sense === "both" && role === "blind"))) say(text);
      return;
    }
    if (s === "fall" || s === "zap") {
      const who = e.who;
      const mineEv = who === seat;
      const rn = ROLE[e.role] ? ROLE[e.role].name : "Someone";
      if (mineEv) { flash(s === "zap" ? "zap" : "fall"); if (role === "blind") say(s === "zap" ? "Laser. Back to the checkpoint." : "You fell. Back to the checkpoint.", true); }
      play(s, mineEv ? null : at);
      if (!mineEv && role !== "blind") toast(`${rn} ${s === "zap" ? "hit a laser" : e.why === "restart" ? "went back to the checkpoint" : "fell"}`);
      return;
    }
    if (s.startsWith("tone:") && e.pad && world) {
      const rec = world.things.get(e.pad);
      if (rec && rec.flash && e.sym) rec.flash(e.sym);
    }
    if (s === "dial_tick" && world && e.dial) {
      const rec = world.things.get(e.dial);
      if (rec) {
        rec.set(rec.on, { pos: e.pos });
        const syms = SYMBOLS[rec.t.symbols || "digits"] || SYMBOLS.digits;
        const n = rec.t.positions || syms.length;
        const sym = n <= syms.length ? syms[e.pos] : String(e.pos);
        setTimeout(() => play("tone:" + sym, at, { range: 12, echo: 2 }), 320);
      }
    }
    if (s === "lights_off" || s === "lights_on") toast(s === "lights_off" ? "The lights went out" : "Lights back on");
    play(s, at, { range: 18, label: e.cap });
    if (role === "deaf" && at) ripple(at, e.cap, 0.7);
  }
  function toast(text) {
    const el = document.createElement("div");
    el.className = "sl-toast";
    el.textContent = text;
    hud.root ||= root.querySelector(".sl-hud");
    hud.root.appendChild(el);
    setTimeout(() => el.classList.add("old"), 2400);
    setTimeout(() => el.remove(), 3000);
  }
  const fmt = secs => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;

  // ---- Live messages ----------------------------------------------------------------------------------------------------------
  function onLive(m) {
    if (!alive || !m) return;
    if (m.t === "mv") {
      const o = people.get(m.id);
      if (!o) return;
      o.tx = m.p[0]; o.tz = m.p[1]; o.tyaw = m.p[2]; o.m = m.m; o.q = m.q;
      o.seen = performance.now();
    } else if (m.t === "rtc") {
      if (voice) voice.onSignal(m.from, m.d);
    } else if (m.t === "clap") {
      play("clap", m.at, { range: 22, echo: 11 });
    } else if (m.t === "ripple") {
      ripple(m.at, m.cap === "clap" ? `${roleName(m.from)} clapped` : m.cap, 1);
    } else if (m.t === "sig") {
      if (Signals) try { Signals.receive(m); } catch (e) { console.warn("Signals.receive", e); }
    }
  }
  const roleName = id => (ROLE[(st.roleOf || {})[id]] || {}).name || "Someone";
  socket.on("live", onLive);

  let lastSent = 0, lastSentKey = "";
  function sendMove(force) {
    const now = performance.now();
    const key = [P.x.toFixed(2), P.z.toFixed(2), P.yaw.toFixed(2)].join();
    if (!force && (now - lastSent < 66 || (key === lastSentKey && now - lastSent < 600))) return;
    if (seat == null || P.tpN == null) return;
    lastSent = now; lastSentKey = key;
    socket.emit("live", { t: "mv", p: [+P.x.toFixed(2), +P.z.toFixed(2), +P.yaw.toFixed(2)], n: P.tpN, m: P.moving ? (P.quiet ? 0.5 : 1) : 0, q: P.quiet ? 1 : 0 });
  }

  // ---- Input ------------------------------------------------------------------------------------------------------------------------
  const busy = () => !!panel || menu.isOpen || (Signals && Signals.blocking && Signals.blocking()) || !started;
  function onKey(e, down) {
    if (!alive) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (!root.isConnected || root.hidden) return;
    const k = e.code;
    if (down) keys.held.add(k); else keys.held.delete(k);
    if (!down) return;
    if (panel && panel.kind !== "settings") {
      if (panelKey(e)) { e.preventDefault(); return; }
    }
    if (k === "Escape" && panel) { closePanel(); return; }
    if (k === "Escape" && started && !menu.isOpen && !(Signals && Signals.blocking && Signals.blocking())) { if (!e.repeat) menu.open(); return; }
    if (busy()) return;
    if (k === "ShiftLeft" && !e.repeat && settings.toggleSneak) P.crouchOn = !P.crouchOn;
    if (intro && intro.open && /Key[WASD]|Arrow/.test(k)) intro.dismiss();
    if (k === "Space") { e.preventDefault(); clap(); }
    else if (k === "KeyE") use();
    else if (k === "KeyR") restart();
    else if (k === "KeyV" && voice) { voice.setMuted(!voice.muted); voiceUi(voice.muted ? "muted" : "mic"); if (voice.muted) hud.voice.querySelector("span:nth-child(2)").textContent = "Mic muted (V)"; }
    else if (k === "KeyH") setSetting("help", !settings.help);
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) e.preventDefault();
  }
  // A nudge from a teammate (signals/): slide a short step that way, walls still in the way.
  let nudge = null;
  const onNudge = e => {
    const d = e.detail && e.detail.dir;
    if (!Array.isArray(d) || seat == null) return;
    const len = Math.hypot(d[0], d[1]) || 1;
    nudge = { x: d[0] / len, z: d[1] / len, t: 0.3 };
  };
  addEventListener("senseless-nudge", onNudge);
  const kd = e => onKey(e, true), ku = e => onKey(e, false);
  addEventListener("keydown", kd);
  addEventListener("keyup", ku);
  const blur = () => keys.held.clear();
  addEventListener("blur", blur);
  canvas.addEventListener("click", () => { if (started && !panel && !menu.isOpen && !mobile) lockPointer(); });
  const mm = e => {
    if (document.pointerLockElement !== canvas) return;
    look(e.movementX, e.movementY);
  };
  addEventListener("mousemove", mm);
  function look(dx, dy, pad = false) {
    const k = pad ? settings.padSens : settings.sens, inv = (pad ? settings.padInvert : settings.invert) ? -1 : 1;
    P.yaw -= dx * 0.0024 * k;
    P.pitch -= dy * 0.0022 * k * inv;
    P.pitch = Math.max(-0.95, Math.min(0.5, P.pitch));
  }
  // right stick: a curve so small pushes aim finely and a full push turns quickly
  function padLook(dt) {
    const [x, y] = input.pad.look;
    if (!x && !y) return;
    if (Signals && Signals.blocking && Signals.blocking()) return;      // the stick aims the signals wheel
    const c = v => Math.sign(v) * Math.pow(Math.abs(v), 1.6);
    look(c(x) * dt * 1250, c(y) * dt * 850, true);
  }

  // touch: left half = stick, right half = look
  const touch = { id: null, sx: 0, sy: 0, x: 0, y: 0, lid: null, lx: 0, ly: 0 };
  if (mobile) {
    hud.touch.hidden = false;
    canvas.addEventListener("touchstart", e => {
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth * 0.45 && touch.id == null) { touch.id = t.identifier; touch.sx = t.clientX; touch.sy = t.clientY; touch.x = 0; touch.y = 0; }
        else if (touch.lid == null) { touch.lid = t.identifier; touch.lx = t.clientX; touch.ly = t.clientY; }
      }
    }, { passive: true });
    canvas.addEventListener("touchmove", e => {
      for (const t of e.changedTouches) {
        if (t.identifier === touch.id) { touch.x = Math.max(-1, Math.min(1, (t.clientX - touch.sx) / 60)); touch.y = Math.max(-1, Math.min(1, (t.clientY - touch.sy) / 60)); }
        if (t.identifier === touch.lid) { look((t.clientX - touch.lx) * 2.2, (t.clientY - touch.ly) * 2.2); touch.lx = t.clientX; touch.ly = t.clientY; }
      }
      const knob = hud.touch.querySelector(".sl-stick span");
      knob.style.transform = `translate(${touch.x * 26}px, ${touch.y * 26}px)`;
    }, { passive: true });
    const end = e => {
      for (const t of e.changedTouches) {
        if (t.identifier === touch.id) { touch.id = null; touch.x = touch.y = 0; hud.touch.querySelector(".sl-stick span").style.transform = ""; }
        if (t.identifier === touch.lid) touch.lid = null;
      }
    };
    canvas.addEventListener("touchend", end); canvas.addEventListener("touchcancel", end);
    hud.touch.querySelector(".sl-tuse").addEventListener("click", () => use());
    hud.touch.querySelector(".sl-tclap").addEventListener("click", () => clap());
    hud.touch.querySelector(".sl-tmenu").addEventListener("click", () => menu.open());
  }

  let clapT = 0;
  function clap() {
    if (seat == null || clock() - clapT < 0.65) return;
    clapT = clock();
    play("clap", [P.x, 1.3, P.z], { range: 22, echo: 14 });
    if (role === "deaf") ripple([P.x, 0.2, P.z], "", 1);
    socket.emit("live", { t: "clap" });
    if (mine) mine.play("cheer");
  }
  function restart() {
    if (seat == null) return;
    api.send("restart");
  }

  // ---- Using things ----------------------------------------------------------------------------------------------------------------------
  const USABLE = { button: "Press", lever: "Pull", keypad: "Use the keypad", dial: "Turn the dial" };
  function nearest() {
    if (!world || seat == null) return null;
    let best = null, bestD = REACH;
    for (const rec of world.things.values()) {
      if (!USABLE[rec.t.type]) continue;
      const p = thingPos(rec.t);
      const d = Math.hypot(p[0] - P.x, p[2] - P.z);
      if (d > bestD) continue;
      if (role !== "blind") {
        let a = Math.atan2(-(p[0] - P.x), -(p[2] - P.z)) - P.yaw;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        if (Math.abs(a) > 1.9 && d > 1.1) continue;
      }
      best = rec; bestD = d;
    }
    return best;
  }
  function labelOf(t) { return t.label || { button: "Button", lever: "Lever", keypad: "Keypad", dial: "Dial" }[t.type] || t.type; }
  function use() {
    const rec = nearest();
    if (!rec) { if (role === "blind") play("bump", [P.x, 1, P.z], { volume: 0.4, echo: 1.5 }); return; }
    const t = rec.t;
    if (t.type === "keypad" || t.type === "dial") { openPanel(t); return; }
    api.send("use", { id: t.id });
    if (mine) mine.play("point");
  }
  function openPanel(t) {
    panel = { id: t.id, kind: t.type };
    hud.card.hidden = true;
    hud.panel.hidden = false;
    document.exitPointerLock?.();
    drawPanel();
    if (role === "blind") say(t.type === "keypad" ? `Keypad. Pads 1 to ${(SYMBOLS[t.symbols || "shapes"] || []).length}. Escape to step back.` : "Dial. Left and right to turn. Escape to step back.", true);
  }
  function closePanel() {
    panel = null;
    hud.panel.hidden = true;
    hud.panel.innerHTML = "";
    if (started && !mobile) lockPointer();
  }
  function symCanvas(sym, size) {
    const c = document.createElement("canvas");
    c.width = c.height = size * 2;
    const g = c.getContext("2d");
    drawSymbol(g, sym, size, size, size * 1.4, "#e9eef5");
    c.style.width = c.style.height = size + "px";
    return c;
  }
  function drawPanel() {
    if (!panel || !world) return;
    const rec = world.things.get(panel.id);
    if (!rec) { closePanel(); return; }
    const t = rec.t;
    const p = thingPos(t);
    if (Math.hypot(p[0] - P.x, p[2] - P.z) > REACH + 0.6) { closePanel(); return; }
    const sees = role !== "blind";
    if (t.type === "keypad") {
      const set = SYMBOLS[t.symbols || "shapes"];
      const entry = (st.entry || {})[t.id];
      const n = (st.codeLen || {})[t.id] || 0;
      const done = !!(st.things || {})[t.id];
      const got = Array.isArray(entry) ? entry.length : (entry || 0);
      const box = document.createElement("div");
      box.className = "sl-pbox sl-keypad" + (done ? " done" : "");
      box.innerHTML = `<h3>${esc(labelOf(t))}</h3><div class="sl-entry"></div><div class="sl-pads" style="--cols:${set.length > 6 ? 3 : 3}"></div>
        <p class="sl-phint">${done ? "Open." : sees ? "Keys 1–" + set.length + " or click a pad · Esc to step back" : "Keys 1–" + set.length + " press pads, left to right · Esc"}</p>`;
      const ent = box.querySelector(".sl-entry");
      for (let i = 0; i < n; i++) {
        const slot = document.createElement("span");
        if (i < got) {
          if (sees && Array.isArray(entry)) slot.appendChild(symCanvas(entry[i], 26)); else slot.textContent = "●";
          slot.className = "on";
        }
        ent.appendChild(slot);
      }
      const pads = box.querySelector(".sl-pads");
      set.forEach((sym, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sl-pad";
        if (sees) b.appendChild(symCanvas(sym, 40));
        const num = document.createElement("small");
        num.textContent = i + 1;
        b.appendChild(num);
        if (sees) b.title = SYMBOL_NAME[sym] || sym;
        b.addEventListener("click", () => pressPad(i));
        pads.appendChild(b);
      });
      hud.panel.replaceChildren(box);
    } else if (t.type === "dial") {
      const set = SYMBOLS[t.symbols || "digits"];
      const pos = (st.dial || {})[t.id] || 0;
      const n = t.positions || set.length;
      const box = document.createElement("div");
      box.className = "sl-pbox sl-dialbox" + ((st.things || {})[t.id] ? " done" : "");
      box.innerHTML = `<h3>${esc(labelOf(t))}</h3><div class="sl-dialrow"><button type="button" class="btn sl-dl">◀</button><div class="sl-dialnow"></div><button type="button" class="btn sl-dr">▶</button></div>
        <p class="sl-phint">${sees ? "← → or A / D to turn" : "Left and right turn it. Each step ticks, then plays where it is."} · Esc to step back</p>`;
      const now = box.querySelector(".sl-dialnow");
      if (sees) now.appendChild(symCanvas(n <= set.length ? set[pos] : String(pos), 56)); else now.textContent = "?";
      box.querySelector(".sl-dl").addEventListener("click", () => turnDial(-1));
      box.querySelector(".sl-dr").addEventListener("click", () => turnDial(1));
      hud.panel.replaceChildren(box);
    }
  }
  function panelKey(e) {
    if (!panel) return false;
    const rec = world && world.things.get(panel.id);
    if (!rec) return false;
    if (e.code === "Escape" || e.code === "KeyE") { closePanel(); return true; }
    if (rec.t.type === "keypad") {
      const m = /^(Digit|Numpad)(\d)$/.exec(e.code);
      if (m) { pressPad(+m[2] - 1); return true; }
    } else if (rec.t.type === "dial") {
      if (e.code === "ArrowLeft" || e.code === "KeyA") { turnDial(-1); return true; }
      if (e.code === "ArrowRight" || e.code === "KeyD") { turnDial(1); return true; }
    }
    return ["KeyW", "KeyS", "KeyA", "KeyD", "Space", "KeyQ", "KeyF", "KeyG"].includes(e.code);
  }
  function pressPad(i) {
    if (!panel) return;
    const rec = world.things.get(panel.id);
    const set = SYMBOLS[rec.t.symbols || "shapes"];
    if (i < 0 || i >= set.length || (st.things || {})[panel.id]) return;
    api.send("use", { id: panel.id, sym: i });
  }
  function turnDial(d) { if (panel) api.send("use", { id: panel.id, dir: d }); }

  // ---- HUD drawing ------------------------------------------------------------------------------------------------------------------------
  // The key (or controller button) for an action, as the player has it set up
  const btn = id => (usingPad === "pad" && ACTION[id].pad != null ? padGlyph(ACTION[id].pad) : `<kbd>${esc(keyName(keyOf(id)))}</kbd>`);
  let topKey = "";
  function drawTop() {
    const L = st.level;
    if (!L) return;
    hud.level.querySelector("small").textContent = `Level ${(st.levelI ?? 0) + 1} of ${st.levels || 1}${st.cp ? " · checkpoint " + st.cp : ""}`;
    hud.level.querySelector("b").textContent = L.name || "";
    const R = ROLE[role];
    const k = role + "|" + usingPad;
    if (k === topKey) return;
    topKey = k;
    hud.role.innerHTML = R ? `${roleBadge(role, 40)}<div><b>You're ${esc(R.name.toLowerCase())}</b><small>${esc(R.rule)}</small></div>`
      : `${roleBadge("watch", 40)}<div><b>Watching</b><small>You see and hear like the mute.</small></div>`;
  }
  function drawTeam() {
    const rows = (st.seats || []).map(x => {
      const r = (st.roleOf || {})[x.id];
      const R = ROLE[r] || { name: "?", color: "#888" };
      return `<div class="sl-mate${x.id === me ? " me" : ""}${x.online ? "" : " away"}" data-id="${esc(x.id)}" style="--rc:${R.color}">
        ${roleBadge(r, 30)}<span class="sl-mname">${esc((st.names || {})[x.id] || x.name)}</span><small>${esc(R.name)}${x.id === me ? " · you" : x.online ? "" : " · away"}</small><span class="sl-talk" title="Talking"></span></div>`;
    }).join("");
    if (hud.team.dataset.k !== rows) { hud.team.dataset.k = rows; hud.team.innerHTML = rows; }
  }
  // The controls bar: only what this role uses, in the keys / buttons this player has
  function drawHelp() {
    hud.help.hidden = !settings.help || mobile;
    if (hud.help.hidden) return;
    const pad = usingPad === "pad";
    const move = pad ? `${padGlyph(10)}<span>move</span>` : `${btn("forward")}${btn("left")}${btn("back")}${btn("right")}<span>move</span>`;
    const parts = [move, `${btn("use")}<span>use</span>`, `${btn("clap")}<span>clap</span>`, `${btn("sneak")}<span>crouch</span>`];
    if (role) parts.push(`${btn("signals")}<span>signals</span>`, `${btn("ping")}<span>ping</span>`);
    if (role === "mute") parts.push(`${btn("tap")}<span>tap</span>`);
    if (role && role !== "mute") parts.push(`${btn("mic")}<span>mic</span>`);
    parts.push(`${btn("checkpoint")}<span>checkpoint</span>`, `${pad ? padGlyph(9) : "<kbd>Esc</kbd>"}<span>menu</span>`);
    const html = parts.map(x => `<i>${x}</i>`).join("");
    if (hud.help.dataset.k !== html) { hud.help.dataset.k = html; hud.help.innerHTML = html; }
  }
  // "E Use the keypad" over the thing in reach; the blind hear a chime and its name instead
  let nearId = null;
  function drawPrompt() {
    const n = seat != null && !panel && !menu.isOpen ? nearest() : null;
    const id = n ? n.t.id : null;
    if (id === nearId) return;
    nearId = id;
    hud.prompt.hidden = !n;
    if (n) {
      const what = esc(USABLE[n.t.type]) + (n.t.type === "button" || n.t.type === "lever" ? " " + esc(labelOf(n.t).toLowerCase()) : "");
      hud.prompt.innerHTML = `${mobile ? "<kbd>Use</kbd>" : btn("use")}<span>${what}</span>`;
    }
    if (n && role === "blind" && nearAnnounced !== id) { nearAnnounced = id; play("near", thingPos(n.t), { range: 6, echo: 1.6 }); say(labelOf(n.t)); }
  }
  // The little dot in the middle (aim for pings) and "Click to look around" when the mouse isn't captured
  function drawAim() {
    const locked = document.pointerLockElement === canvas;
    const free = started && !panel && !menu.isOpen && !(Signals && Signals.blocking && Signals.blocking());
    hud.dot.hidden = !free || role === "blind";
    hud.lockhint.hidden = !free || mobile || locked || usingPad === "pad" || !hud.start.hidden;
  }

  // ---- Frame ----------------------------------------------------------------------------------------------------------------------
  let lastT = performance.now(), nearAnnounced = null, lastDraw = 0;
  const fpsCap = (() => { try { return +localStorage.getItem("ace-senseless-fps") || 0; } catch { return 0; } })();   // the browser playtest draws less
  const tmpV = new THREE.Vector3();
  function frame() {
    if (!alive) return;
    requestAnimationFrame(frame);
    const now = performance.now();
    // a 120/144 Hz screen: skip the whole frame (movement, sounds, HUD), not only the drawing, between ~60 a second.
    // lastT isn't moved on a skipped frame, so the next dt covers the gap.
    if (now - lastT < 1000 / 62 - 1) return;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (!world || !st.level) { if (!glLost) draw(); return; }
    if (seat != null) stepMe(dt);
    else spectate(dt);
    for (const [, o] of people) {
      o.x += (o.tx - o.x) * Math.min(1, dt * 12);
      o.z += (o.tz - o.z) * Math.min(1, dt * 12);
      let dy = o.tyaw - o.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      o.yaw += dy * Math.min(1, dt * 10);
      const moving = Math.hypot(o.tx - o.x, o.tz - o.z) > 0.03 || (o.m && performance.now() - (o.seen || 0) < 250);
      if (o.av) {
        o.av.tag.visible = !!o.tagOn && now >= tagsHiddenUntil;
        o.av.group.position.set(o.x, 0, o.z);
        o.av.group.rotation.y = o.yaw + Math.PI;
        o.av.speaking = voice ? voice.levelOf(Object.keys(st.pos || {}).find(id => people.get(id) === o)) : 0;
        o.av.update(dt, moving ? (o.q ? 0.5 : 1) : 0, 0, { crouch: !!o.q });
      }
      if (moving) {
        o.stepT -= dt;
        if (o.stepT <= 0) {
          o.stepT = o.q ? 0.62 : 0.42;
          const [c, r] = cellOf(o.x, o.z);
          const ch = charAt(c, r);
          const nm = ch === "~" ? "step_water" : ch === "=" ? "step_grate" : "step";
          if (!o.q || ch === "~" || ch === "=") {
            play(nm, [o.x, 0.1, o.z], { range: o.q ? 6 : 14, volume: o.q ? 0.35 : 0.9, echo: o.q ? 1.4 : 3.2, noRipple: true });
            if (role === "deaf" && (ch === "~" || ch === "=")) ripple([o.x, 0.05, o.z], "", 0.15);
          }
        }
      }
    }
    if (mine) {
      mine.group.position.set(P.x, P.y, P.z);
      mine.group.rotation.y = P.yaw + Math.PI;
      mine.speaking = voice ? voice.level : 0;
      mine.update(dt, P.moving ? (P.quiet ? 0.5 : 1) : 0, 0, { crouch: P.quiet });
    }
    // talking dots in the team list (the deaf see who's talking, never hear it)
    if (voice) hud.team.querySelectorAll(".sl-mate").forEach(el => {
      const id = el.dataset.id;
      const lvl = id === me ? voice.level : voice.levelOf(id);
      el.style.setProperty("--talk", Math.min(1, lvl * 1.6).toFixed(2));
    });
    echoAvatars(dt);
    for (const rec of world.things.values()) rec.tick(dt);
    darkness(dt);
    speakers(dt);
    if (Signals && Signals.update) try { Signals.update(dt); } catch (e) { console.warn("Signals.update", e); Signals = null; }
    tickFx(dt);
    camFollow(dt);
    if (sounds) sounds.listener(P.x, P.z, P.yaw);
    if (voice) voice.update({ x: P.x, z: P.z, yaw: P.yaw }, id => { const o = people.get(id); return o ? { x: o.x, z: o.z } : null; }, dt);
    echo.uniforms.uNow.value = clock();
    echo.uniforms.uMe.value.set(P.x, 0, P.z);
    drawPrompt();
    drawAim();
    drawClock();
    lightPool(dt);
    if (world.tick) world.tick(dt, now / 1000);
    if (glLost) return;
    const cap = fpsCap || 62;                    // never faster than ~60 a second: high refresh screens draw no more
    if (now - lastDraw < 1000 / cap - 1) return;
    adapt(now - lastDraw);
    lastDraw = now;
    draw();
  }

  function draw() {
    if (composer && gfx.bloom && role !== "blind") { composer.passes[0].camera = camera; composer.render(); }
    else renderer.render(scene, camera);
    if (Signals && Signals.post) try { Signals.post(); } catch (e) { console.warn("Signals.post", e); }
  }
  // auto graphics: if frames take too long for a few seconds, draw at a lower resolution (and back up when it's easy)
  function adapt(ms) {
    if (gfx.mode !== "auto" || fpsCap || document.hidden) return;
    if (ms > 26) gfx.slow++; else gfx.slow = Math.max(0, gfx.slow - 0.5);
    if (ms < 17.5) gfx.fast++; else gfx.fast = 0;
    if (gfx.slow > 90 && gfx.scale > 0.6) { gfx.scale = Math.max(0.6, gfx.scale - 0.15); gfx.slow = 0; applyGfx(); }
    else if (gfx.fast > 600 && gfx.scale < 1) { gfx.scale = Math.min(1, gfx.scale + 0.1); gfx.fast = 0; applyGfx(); }
  }

  function drawClock() {
    if (!st.tLevel || !st.now) return;
    const secs = Math.max(0, Date.now() / 1000 - st.tLevel - (Date.now() / 1000 - st.now) * 0) ;
    const shown = fmt(st.phase === "play" ? secs : (st.splits && st.splits.length ? st.splits[st.splits.length - 1].secs : secs));
    if (hud.clock.textContent !== shown) hud.clock.textContent = shown;
  }

  function stepMe(dt) {
    let f = 0, sd = 0, turn = 0;
    if (!busy()) {
      const h = keys.held;
      if (h.has("KeyW") || h.has("ArrowUp")) f += 1;
      if (h.has("KeyS") || h.has("ArrowDown")) f -= 1;
      if (h.has("KeyA")) sd -= 1;
      if (h.has("KeyD")) sd += 1;
      if (h.has("ArrowLeft")) turn += 1;
      if (h.has("ArrowRight")) turn -= 1;
      if (mobile) { f -= touch.y; sd += touch.x; }
      const [px, py] = input.pad.move;
      f -= py; sd += px;
      padLook(dt);
    }
    // turning with the arrow keys eases in, so a tap nudges and a hold turns smoothly
    P.turnV = (P.turnV || 0) + (turn * 2.4 - (P.turnV || 0)) * Math.min(1, dt * 10);
    P.yaw += P.turnV * dt;
    const held = keys.held.has("ShiftLeft") || keys.held.has("ShiftRight");
    if (!settings.toggleSneak) P.crouchOn = false;
    P.quiet = settings.toggleSneak ? P.crouchOn : held;
    P.head += ((P.quiet ? HEAD_LOW : HEAD) - P.head) * Math.min(1, dt * 9);
    const [c0, r0] = cellOf(P.x, P.z);
    if (P.falling || (isPit(c0, r0) && st.phase === "play")) {
      P.falling += dt;
      P.y = -P.falling * P.falling * 9;
      P.moving = false;
      P.vx = P.vz = 0;
      sendMove();
      return;
    }
    if (nudge && nudge.t > 0) {
      const k = Math.min(dt, nudge.t);
      nudge.t -= k;
      tryMove(nudge.x * 2.2 * k, 0); tryMove(0, nudge.z * 2.2 * k);
    }
    // velocity eases toward where the keys / stick point: quick to start, quicker to stop, never floaty
    const len = Math.min(1, Math.hypot(f, sd));
    const go = len > 0.05 && st.phase === "play";
    let tx = 0, tz = 0;
    if (go) {
      const sp = (P.quiet ? QUIET : WALK) * len;
      const n = Math.hypot(f, sd);
      const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
      const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
      tx = (fx * f + rx * sd) / n * sp; tz = (fz * f + rz * sd) / n * sp;
    }
    const k = Math.min(1, dt * (go ? ACCEL : STOP));
    P.vx += (tx - P.vx) * k; P.vz += (tz - P.vz) * k;
    const speed = Math.hypot(P.vx, P.vz);
    if (speed < 0.05) { P.vx = P.vz = 0; }
    P.moving = speed > 0.35;
    if (speed > 0) {
      const bx = tryMove(P.vx * dt, 0); if (bx) P.vx *= 0.2;
      const bz = tryMove(0, P.vz * dt); if (bz) P.vz *= 0.2;
      if ((bx || bz) && go) bumped(bx || bz, tx, tz, dt); else P.pushHeld = 0;
    }
    // head bob follows the distance walked; footsteps land on the bob's low points
    P.bobK += ((P.moving ? Math.min(1, speed / WALK) : 0) - P.bobK) * Math.min(1, dt * 8);
    if (P.moving) {
      const before = Math.floor(P.bobT / Math.PI);
      P.bobT += dt * speed * (P.quiet ? 2.6 : 2.2);
      if (Math.floor(P.bobT / Math.PI) !== before) {
        const [c, r] = cellOf(P.x, P.z);
        const ch = charAt(c, r);
        play(ch === "~" ? "step_water" : ch === "=" ? "step_grate" : "step", [P.x, 0.05, P.z], { volume: P.quiet ? 0.25 : 0.55, range: 8, echo: P.quiet ? 1.2 : 2.2, noRipple: true });
      }
    }
    sendMove();
  }
  // Move by (dx, dz) unless a solid cell is in the way. Returns the blocking cell or null.
  function tryMove(dx, dz) {
    const nx = P.x + dx, nz = P.z + dz;
    for (const [ox, oz] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]]) {
      const [c, r] = cellOf(nx + ox, nz + oz);
      if (solid(c, r)) return [c, r];
    }
    P.x = nx; P.z = nz;
    return null;
  }
  function bumped([c, r], vx, vz, dt) {
    const crate = crateAt(c, r);
    if (crate) {
      if (!P.pushHeld) P.pushHeld = clock();      // when this push started, in real time (a slow frame rate mustn't make crates stubborn)
      if (clock() - P.pushHeld > 0.25 && clock() - P.pushT > 0.55) {
        P.pushT = clock();
        const dir = Math.abs(vx) > Math.abs(vz) ? (vx > 0 ? "e" : "w") : (vz > 0 ? "s" : "n");
        api.send("push", { id: crate, dir });
      }
      return;
    }
    if (clock() - P.bumpT > 0.45) {
      P.bumpT = clock();
      const [cx, cz] = cellCentre(c, r);
      const at = [P.x + (cx - P.x) * 0.3, 1, P.z + (cz - P.z) * 0.3];
      if (role === "blind") play("bump", at, { volume: 0.6, range: 5, echo: 1.8 });
    }
  }

  let specIdx = 0;
  function spectate(dt) {
    const ids = Object.keys(st.pos || {});
    if (!ids.length) return;
    const o = people.get(ids[specIdx % ids.length]);
    if (!o) return;
    P.x += (o.x - P.x) * Math.min(1, dt * 6);
    P.z += (o.z - P.z) * Math.min(1, dt * 6);
    if (keys.held.has("Tab")) { keys.held.delete("Tab"); specIdx++; }
    if (mine) mine.group.visible = false;
  }

  // Third-person camera, pulled in when a wall is behind you. Distance, field of view and head bob come from the
  // settings; crouching lowers it; turning leans it a touch (not with Reduce motion).
  const headV = new THREE.Vector3(), dirV = new THREE.Vector3();
  let camRoll = 0, camDistNow = settings.camDist, lastYaw = 0;
  function camFollow(dt) {
    const calm = settings.reduceMotion;
    const bobOn = settings.headBob && !calm && role !== "blind";
    const amt = bobOn ? settings.bob * P.bobK : 0;
    const bobY = Math.abs(Math.sin(P.bobT)) * 0.055 * amt, bobX = Math.sin(P.bobT) * 0.035 * amt;
    const head = headV.set(P.x, P.head + Math.max(-3, P.y) + bobY, P.z);
    const back = settings.camDist;
    const dir = dirV.set(Math.sin(P.yaw) * Math.cos(P.pitch), -Math.sin(P.pitch), Math.cos(P.yaw) * Math.cos(P.pitch));
    let dist = back;
    for (let d = 0.2; d <= back; d += 0.1) {
      tmpV.copy(head).addScaledVector(dir, d);
      const [c, r] = cellOf(tmpV.x, tmpV.z);
      const ch = charAt(c, r);
      if (ch === "#" || doorClosed(c, r) || tmpV.y < 0.15 || tmpV.y > 2.7 && ch !== " ") { dist = Math.max(0.25, d - 0.25); break; }
    }
    // pull in at once when a wall cuts in, ease back out when it clears (no popping)
    camDistNow = dist < camDistNow ? dist : camDistNow + (dist - camDistNow) * Math.min(1, dt * 3);
    const want = tmpV.copy(head).addScaledVector(dir, camDistNow);
    want.x += Math.cos(P.yaw) * bobX; want.z -= Math.sin(P.yaw) * bobX;
    // over the shoulder: a little to the right, pulled in when a wall is that side
    const sx = Math.cos(P.yaw) * 0.45, sz = -Math.sin(P.yaw) * 0.45;
    const [sc, sr] = cellOf(want.x + sx * 1.6, want.z + sz * 1.6);
    const shoulder = charAt(sc, sr) !== "#" && !doorClosed(sc, sr) ? Math.min(1, camDistNow / 2) : 0;
    want.x += sx * shoulder; want.z += sz * shoulder;
    want.y = Math.min(want.y, 2.7);
    camera.position.lerp(want, Math.min(1, dt * 14));
    camera.position.y = Math.max(0.3, camera.position.y);
    // aim past the head, a little above it: the character sits low in the frame and you see where you're going
    // (close to a wall the aim comes back in, so the character never slides off screen)
    const ahead = 0.6 + 0.9 * Math.min(1, camDistNow / back);
    camera.lookAt(head.x - Math.sin(P.yaw) * ahead + sx * shoulder, head.y + 0.1 + 0.22 * Math.min(1, camDistNow / back), head.z - Math.cos(P.yaw) * ahead + sz * shoulder);
    // a slight lean into turns
    let dy = P.yaw - lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); lastYaw = P.yaw;
    const lean = calm || dt <= 0 ? 0 : Math.max(-0.035, Math.min(0.035, (dy / dt) * 0.006));
    camRoll += (lean - camRoll) * Math.min(1, dt * 6);
    if (camRoll) camera.rotateZ(camRoll);
    const fov = settings.fov + (P.moving && !calm ? 1.5 * P.bobK : 0);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
    if (mine) mine.group.visible = seat != null && camDistNow > 1.2;
  }

  // Dark zones: their lamps go out, and a sighted player standing in one sees about 1.5 m.
  let fogFar = 30;
  function darkness(dt) {
    if (role === "blind") return;
    const darkCells = new Set();
    for (const rec of world.things.values()) if (rec.t.type === "dark" && !rec.on) rec.cells.forEach(k => darkCells.add(k));
    world.darkIds.forEach((id, i) => {
      const rec = world.things.get(id);
      const want = rec && !rec.on ? 0 : 1;
      const k = world.darkK[i] + (want - world.darkK[i]) * Math.min(1, dt * 5);
      world.setDark(i, Math.abs(k - want) < 0.01 ? want : k);
    });
    const [c, r] = cellOf(P.x, P.z);
    const inDark = darkCells.has(c + "," + r);
    const want = inDark ? 2.2 : 30;
    fogFar += (want - fogFar) * Math.min(1, dt * 3);
    if (scene.fog) { scene.fog.far = fogFar; scene.fog.near = Math.min(7, fogFar * 0.2); }
    hemi.intensity = inDark ? 0.05 : 0.45;
  }

  // Speakers: tunes and loops for those who can hear (the deaf get none of it, the server never sent the tune).
  function speakers(dt) {
    if (!sounds || role === "deaf") return;
    const t = clock();
    for (const rec of world.things.values()) {
      const sp = rec.t;
      if (sp.type === "beam") {
        const on = rec.on, has = beamLoops.has(sp.id);
        if (on && !has) { const [x, z] = cellCentre(sp.at[0], sp.at[1]); beamLoops.set(sp.id, sounds.loop("beam_hum", [x, 1, z], { range: 7 })); }
        if (!on && has) { beamLoops.get(sp.id)(); beamLoops.delete(sp.id); }
        continue;
      }
      if (sp.type !== "speaker") continue;
      const on = sp.when === undefined ? (rec.on !== false) : rec.on;
      const live = (st.things || {})[sp.id] !== false;
      const at = thingPos(sp);
      if (sp.sound) {
        const has = loopSpeakers.has(sp.id);
        if (live && !has) loopSpeakers.set(sp.id, sounds.loop(sp.sound, at, { range: sp.range || 10, volume: sp.volume ?? 1 }));
        if (!live && has) { loopSpeakers.get(sp.id)(); loopSpeakers.delete(sp.id); }
      }
      if (Array.isArray(sp.play) && live && on !== false) {
        let next = speakerNext.get(sp.id);
        if (next == null) { next = t + 1.5 + (hash(sp.id) % 30) / 10; speakerNext.set(sp.id, next); }
        if (t >= next) {
          // Each symbol starts once the one before it has finished plus a clear pause, so digits (that many clicks)
          // never run into each other: a 9 used to still be clicking when the next number began.
          let ms = 0;
          sp.play.forEach(sym => {
            const startAt = ms;
            setTimeout(() => {
              if (!alive) return;
              play("tone:" + sym, at, { range: sp.range || 10, volume: sp.volume ?? 1, echo: 2.5 });
              rec.kick = 1;
            }, startAt);
            ms += /^\d$/.test(sym) ? (+sym - 1) * CLICK_GAP * 1000 + 1600 : 750;
          });
          // The quiet gap ("every") is counted from the END of the tune, so the next play never overlaps this one.
          speakerNext.set(sp.id, t + (sp.every || 6) + ms / 1000);
        }
      }
    }
  }

  // ---- Hand signals (signals/ folder, built by its own thread) -----------------------------------------------------------------
  import("./signals/signals.js?v=" + V).then(mod => {
    if (!alive) return;
    const S = mod.Signals || mod.default;
    if (!S || !S.init) return;
    const link = document.createElement("link");
    link.rel = "stylesheet"; link.href = new URL("./signals/signals.css?v=" + V, import.meta.url).href;
    document.head.appendChild(link);
    const ray = new THREE.Raycaster();
    S.init({
      THREE, scene, camera, canvas, renderer, SOUNDS, hud: hud.signals, myId: me, myRole: role,
      send: msg => socket.emit("live", msg),
      players: () => {
        const out = [];
        const ids = Object.keys(st.pos || {});
        for (const id of ids) {
          const o = id === me ? P : people.get(id);
          if (!o) continue;
          out.push({ id, name: (st.players.find(x => x.id === id) || {}).name || "", role: (st.roleOf || {})[id], x: o.x, y: 0, z: o.z, yaw: o.yaw, me: id === me });
        }
        return out;
      },
      rig: id => {
        const o = id === me ? { av: mine } : people.get(id);
        const av = o && o.av;
        return av ? { group: av.group, bones: av.bones || {}, rest: av.rest || {}, look: av.look } : null;
      },
      raycast: (nx, ny) => {
        ray.setFromCamera({ x: nx, y: ny }, camera);
        const hits = ray.intersectObject(world ? world.root : scene, true);
        const h = hits.find(x => x.object.visible);
        if (!h) return null;
        let o = h.object, thing = null;
        while (o) { if (o.userData && o.userData.thing) { thing = o.userData.thing; break; } o = o.parent; }
        return { point: { x: h.point.x, y: h.point.y, z: h.point.z }, thing };
      },
      sound: (name, at, opts = {}) => play(name, at, opts),
      ripple: (at, label) => ripple(at, label, 0.6),
      keys,
      busy: () => !!panel || menu.isOpen || !started,
      say,
    });
    Signals = S;
    window.__slSignals = S;               // ui/input.js aims the wheel with the right stick
  }).catch(() => { /* no signals yet: the game runs without them */ });

  // For the browser playtest (server/playtest/senseless_browsers.mjs): only when this browser asks for it.
  try {
    if (localStorage.getItem("ace-senseless-debug")) {
      window.__senseless = { P, get st() { return st; }, get me() { return me; }, send: (a, d) => api.send(a, d), renderer, gfx, people, keys, get world() { return world; }, get voice() { return voice; }, get sounds() { return sounds; },
        get panel() { return panel; }, use, openPanel, pressPad, turnDial, closePanel, nearest, clap, echo, sendMove };
    }
  } catch { /* storage blocked */ }

  // ---- Start -----------------------------------------------------------------------------------------------------------------------
  drawHelp();
  requestAnimationFrame(frame);

  return {
    update(s) {
      update(s);
      if (!started && hud.start.hidden) showStartGate();
      drawHelp();
    },
    get role() { return role; },
    unmount() {
      alive = false;
      socket.off("live", onLive);
      removeEventListener("keydown", kd); removeEventListener("keyup", ku); removeEventListener("mousemove", mm); removeEventListener("blur", blur); removeEventListener("senseless-nudge", onNudge);
      document.removeEventListener("pointerlockchange", onLockChange);
      input.destroy(); menu.destroy(); offSettings();
      if (gate) gate.destroy();
      delete window.__slSignals;
      ro.disconnect();
      stopLoops();
      for (const f of beamLoops.values()) f();
      for (const f of loopSpeakers.values()) f();
      if (sounds) sounds.stopAll();
      if (voice) voice.stop();
      if (Signals && Signals.destroy) try { Signals.destroy(); } catch { /* fine */ }
      if (world) world.dispose();
      for (const o of people.values()) if (o.av) o.av.dispose();
      if (mine) mine.dispose();
      try { speechSynthesis.cancel(); } catch { /* none */ }
      document.exitPointerLock?.();
      removeEventListener("senseless-settings", onSettings);
      if (composer) composer.dispose();
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch { /* gone */ }
      root.innerHTML = "";
      document.body.classList.remove("sl-blind", "sl-deaf", "sl-mute");
    },
  };
}
