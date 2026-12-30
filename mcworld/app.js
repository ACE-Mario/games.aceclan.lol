// ACE Minecraft World: walk or fly around an old Minecraft world in the browser.
//
// Where worlds come from:
//   - the games server on the clan PC (server/mcsave.py) lists the saves it finds and hands out chunk bytes, or
//   - a world folder picked from this computer, read right here (nothing is uploaded).
// worker.js fetches, unpacks and meshes chunks; this file draws them, moves the camera, and runs the panels.
//
// The address remembers where you are: #w=<world>&d=<dimension>&p=x,y,z,yaw,pitch (Copy link sends it to friends).
//
// Dec 29 additions: far-away land past the draw distance (far.js), a cut-away view (C) that slices the world at a
// height to see into buildings and caves, signs you can read (floating labels + a searchable list), chests, barrels
// and lecterns you can open (E), a minimap (N), saved places (B), photos (O), a time-of-day slider, and a Map with
// cursor coordinates, zoom buttons and markers.

import * as THREE from "../shared/vendor/three-ace.min.js";
import { readNBT, maybeGunzip, MIN_Y, H } from "./anvil.js";
import { blockInfo } from "./blocks.js";
import { FarTerrain, lodFromMap } from "./far.js";
import { prettyId } from "./things.js";

const ON_SERVER = ["localhost", "127.0.0.1"].includes(location.hostname);
const SERVER = new URLSearchParams(location.search).get("server") || (ON_SERVER ? location.origin : "https://play.aceclan.lol");
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem("ace-mcworld-" + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("ace-mcworld-" + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
// far: 0 = off, 1..4 = how far the far-away land goes (FAR_STEPS blocks); hour: 0-24, 12 = noon
const settings = Object.assign({ dist: 10, speed: 14, sens: 12, fov: 75, fog: true, invert: false, far: 2, hour: 12, signs: true, mini: true },
  store.get("settings", {}));
const FAR_STEPS = [0, 768, 1536, 3072, 6144];
const DIM_NAMES = { overworld: "Overworld", nether: "Nether", end: "The End" };
const DIM_LOOK = {          // sky colour by day / night, and how bright the shadows are (the Nether and End have no sky)
  overworld: { day: 0x9cc4f0, night: 0x0b1020, ambient: 0.05 },
  nether: { day: 0x3a0f0c, night: 0x3a0f0c, ambient: 0.32 },
  end: { day: 0x17121f, night: 0x17121f, ambient: 0.38 },
};
// T steps through these hours; the slider in Settings goes anywhere in between
const TIMES = [["Day", 12], ["Sunset", 18.6], ["Night", 0], ["Sunrise", 5.6]];

// ---- State ------------------------------------------------------------------------------------------------------------
let world = null;               // { id, name, version, spawn, dims, local?, files? }
let dim = "overworld";
const palette = { label: ["Air"], state: ["minecraft:air"], collide: new Float32Array(1 << 16), liquid: new Uint8Array(1 << 16), drawn: new Uint8Array(1 << 16) };
const chunks = new Map();       // "cx,cz" -> { group, blocks, height }
const mapTiles = new Map();     // "cx,cz" -> ImageData (16 x 16), kept per dimension until the world changes
let worker = null;
let players = [];
let timeIdx = 0;
// Signs, containers and lecterns from the chunks that are loaded ("x,y,z" -> thing; see things.js), by chunk so they
// go when the chunk does. Signs are also kept in knownSigns after their chunk goes, for the Signs list.
const things = new Map();
const chunkThings = new Map();      // "cx,cz" -> ["x,y,z", ...]
const knownSigns = new Map();       // "x,y,z" -> sign (this dimension)
let serverSigns = null;             // the games server's whole-world sign index for this dimension, once it arrives
let cut = null;                     // cut-away height (blocks above it aren't drawn), or null for off

// ---- Renderer ---------------------------------------------------------------------------------------------------------
const canvas = $("view");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // block colours are already the colours to show
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.08, 2000);
camera.rotation.order = "YXZ";

// One shader for every chunk: colour x light, where light = the brighter of sky light (times daylight) and torch light.
const uniforms = {
  daylight: { value: 1 }, ambient: { value: 0.05 }, fogColor: { value: new THREE.Color(0x9cc4f0) },
  fogNear: { value: 100 }, fogFar: { value: 200 }, alpha: { value: 1 }, cutY: { value: 1e6 },
};
const VERT = `
  attribute vec3 color; attribute vec2 lit;
  varying vec3 vColor; varying vec2 vLit; varying float vDepth; varying float vY;
  void main() {
    vColor = color; vLit = lit; vY = position.y;     // chunk groups only move sideways, so this is the world height
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const FRAG = `
  uniform float daylight, ambient, fogNear, fogFar, alpha, cutY; uniform vec3 fogColor;
  varying vec3 vColor; varying vec2 vLit; varying float vDepth; varying float vY;
  // Minecraft's light curve: each level down is a bit darker than the last
  float curve(float l) { return l / (4.0 - 3.0 * l); }
  void main() {
    if (vY > cutY + 0.001) discard;                  // cut-away view: everything above the cut is left out
    float f = smoothstep(fogNear, fogFar, vDepth);
    // with the cut on, solid blocks are drawn from both sides: the inside of a face (rock that's been sliced open)
    // shows as flat dark stone, so the ground reads as solid and the rooms and caves in it stand out
    if (!gl_FrontFacing) { gl_FragColor = vec4(0.13, 0.12, 0.14, alpha); return; }
    float sky = curve(vLit.x) * daylight;
    vec3 torch = curve(vLit.y) * vec3(1.0, 0.86, 0.62);
    vec3 light = max(vec3(sky), torch);
    light = ambient + (1.0 - ambient) * light;
    vec3 c = vColor * light;
    gl_FragColor = vec4(mix(c, fogColor, f), alpha);
  }`;
const makeMat = (alpha, extra = {}) => new THREE.ShaderMaterial({
  uniforms: { ...uniforms, alpha: { value: alpha } }, vertexShader: VERT, fragmentShader: FRAG,
  transparent: alpha < 1, depthWrite: alpha >= 0.7, ...extra,
});
const MATS = [makeMat(1), makeMat(0.45, { side: THREE.DoubleSide }), makeMat(0.72)];
for (const m of MATS) for (const k of Object.keys(uniforms)) if (k !== "alpha") m.uniforms[k] = uniforms[k];
const far = new FarTerrain(scene, uniforms);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (!$("map").hidden) drawMap();
}
addEventListener("resize", resize);

// ---- Start screen: the list of worlds ---------------------------------------------------------------------------------
const fmtBytes = b => b > 1e9 ? (b / 1e9).toFixed(1) + " GB" : b > 1e6 ? Math.round(b / 1e6) + " MB" : Math.round(b / 1e3) + " KB";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function listWorlds() {
  const box = $("worlds");
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 10000);
    const r = await fetch(SERVER + "/api/mcsave/worlds", { signal: ctl.signal, cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    const { worlds } = await r.json();
    if (!worlds.length) { box.innerHTML = `<p class="note">The games server is on, but it didn't find any world saves.</p>`; return []; }
    box.innerHTML = "";
    for (const w of worlds) {
      const size = Object.values(w.dims).reduce((a, d) => a + d.bytes, 0);
      const dims = Object.keys(w.dims).map(d => DIM_NAMES[d]).join(", ");
      const b = document.createElement("button");
      b.className = "world";
      b.innerHTML = `<i class="cube"></i><span><b>${esc(w.name)}</b><small>${esc([w.version || "", w.server || "", dims, fmtBytes(size)].filter(Boolean).join(" · "))}</small></span><span class="go">Explore ›</span>`;
      b.onclick = () => enter({ ...w });
      box.appendChild(b);
    }
    return worlds;
  } catch {
    box.innerHTML = `<p class="note">The games server isn't answering right now (the clan PC may be off). You can still open a world folder from your own computer below.</p>`;
    return [];
  }
}

// A world folder picked from this computer
$("pick").addEventListener("change", async e => {
  const files = [...e.target.files];
  if (!files.length) return;
  const found = localWorlds(files);
  if (!found.length) { $("worlds").insertAdjacentHTML("afterbegin", `<p class="note">That folder has no Minecraft world in it (no level.dat with region files next to it).</p>`); return; }
  const box = $("worlds");
  box.innerHTML = "";
  for (const w of found) {
    await readLocalInfo(w);
    const b = document.createElement("button");
    b.className = "world";
    b.innerHTML = `<i class="cube"></i><span><b>${esc(w.name)}</b><small>${esc(["From this computer", w.version || "", Object.keys(w.dims).map(d => DIM_NAMES[d]).join(", ")].filter(Boolean).join(" · "))}</small></span><span class="go">Explore ›</span>`;
    b.onclick = () => enter(w);
    box.appendChild(b);
  }
  if (found.length === 1) enter(found[0]);
});

/** Groups picked files into worlds: { name, local: true, dims: { dim: { regions: { "r.x.z": File } } }, root files } */
function localWorlds(files) {
  const byPath = new Map(files.map(f => [f.webkitRelativePath || f.name, f]));
  const roots = files.filter(f => /(^|\/)level\.dat$/.test(f.webkitRelativePath)).map(f => f.webkitRelativePath.replace(/\/?level\.dat$/, ""));
  const out = [];
  for (const root of roots) {
    const parent = root.includes("/") ? root.slice(0, root.lastIndexOf("/")) : "";
    const base = root.slice(root.lastIndexOf("/") + 1);
    const folders = {
      // vanilla, Paper (Nether and End next to the world) and Minecraft 26.x (dimensions/minecraft/<name>)
      overworld: [root + "/region", root + "/dimensions/minecraft/overworld/region"],
      nether: [root + "/DIM-1/region", (parent ? parent + "/" : "") + base + "_nether/DIM-1/region", root + "/dimensions/minecraft/the_nether/region"],
      end: [root + "/DIM1/region", (parent ? parent + "/" : "") + base + "_the_end/DIM1/region", root + "/dimensions/minecraft/the_end/region"],
    };
    const dims = {};
    for (const [d, opts] of Object.entries(folders)) {
      for (const folder of opts) {
        const regions = {};
        for (const [p, f] of byPath) {
          if (!p.startsWith(folder + "/")) continue;
          const m = p.slice(folder.length + 1).match(/^r\.(-?\d+)\.(-?\d+)\.mca$/);
          if (m && f.size > 8192) regions[`r.${m[1]}.${m[2]}`] = f;
        }
        if (Object.keys(regions).length) { dims[d] = { regions, list: Object.keys(regions).map(k => k.split(".").slice(1).map(Number)) }; break; }
      }
    }
    if (!Object.keys(dims).length) continue;
    const players = files.filter(f => (f.webkitRelativePath.startsWith(root + "/playerdata/") || f.webkitRelativePath.startsWith(root + "/players/data/")) && f.name.endsWith(".dat"));
    const cache = byPath.get((parent ? parent + "/" : "") + "usercache.json") || byPath.get(root + "/usercache.json");
    out.push({ id: "local-" + base, name: base, local: true, dims, levelDat: byPath.get(root + "/level.dat"), playerFiles: players, usercache: cache, spawn: [0, 80, 0] });
  }
  return out;
}

async function readNbtFile(file) {
  return readNBT(await maybeGunzip(new Uint8Array(await file.arrayBuffer())));
}

async function readLocalInfo(w) {
  try {
    const d = (await readNbtFile(w.levelDat)).Data || {};
    w.name = String(d.LevelName || w.name);
    if (d.Version && d.Version.Name) w.version = d.Version.Name;
    if (d.spawn && Array.isArray(d.spawn.pos)) w.spawn = [...d.spawn.pos];
    else if (d.SpawnX != null) w.spawn = [d.SpawnX, d.SpawnY, d.SpawnZ];
    else if (d.spawn && d.spawn.pos instanceof Int32Array) w.spawn = [...d.spawn.pos];
  } catch { /* unreadable level.dat: the world still opens at 0, 0 */ }
}

async function localPlayers(w) {
  const names = {};
  if (w.usercache) {
    try { for (const u of JSON.parse(await w.usercache.text())) names[String(u.uuid).toLowerCase()] = u.name; } catch { /* no names */ }
  }
  const out = [];
  for (const f of w.playerFiles || []) {
    try {
      const d = await readNbtFile(f);
      if (!Array.isArray(d.Pos)) continue;
      const raw = d.Dimension;
      const dimName = raw === -1 ? "nether" : raw === 1 ? "end" : typeof raw === "string" ? raw.split(":").pop().replace("the_", "") : "overworld";
      const uuid = f.name.replace(/\.dat$/, "").toLowerCase();
      out.push({ name: names[uuid] || (uuid.startsWith("00000000-0000-0000-") ? "Bedrock " + uuid.slice(-4) : uuid.slice(0, 8)), pos: d.Pos.map(Number), yaw: (d.Rotation || [0])[0], dim: DIM_NAMES[dimName] ? dimName : "overworld", seen: f.lastModified / 1000 });
    } catch { /* a broken player file */ }
  }
  return out.sort((a, b) => b.seen - a.seen);
}

// ---- Entering a world -------------------------------------------------------------------------------------------------
async function enter(w, at) {
  world = w;
  $("start").hidden = true;
  $("hud").hidden = false;
  $("hudName").textContent = w.name;
  $("hudVersion").textContent = "Minecraft" + (w.version ? " " + w.version : "");
  const dims = $("dims");
  dims.innerHTML = "";
  for (const d of Object.keys(DIM_NAMES)) {
    if (!w.dims[d]) continue;
    const b = document.createElement("button");
    b.className = "pill"; b.dataset.dim = d; b.textContent = DIM_NAMES[d];
    b.onclick = () => openDim(d);
    dims.appendChild(b);
  }
  mapTiles.clear();
  syncSettings();                        // the far-land setting says when this world can't have any
  players = w.local ? await localPlayers(w) : await fetch(`${SERVER}/api/mcsave/${encodeURIComponent(w.id)}/players`).then(r => r.ok ? r.json() : { players: [] }).then(j => j.players).catch(() => []);
  renderPlayers();
  const startDim = at && w.dims[at.dim] ? at.dim : w.dims.overworld ? "overworld" : Object.keys(w.dims)[0];
  openDim(startDim, at);
}

function openDim(d, at) {
  dim = d;
  for (const b of $("dims").children) b.classList.toggle("on", b.dataset.dim === d);
  for (const c of chunks.values()) dispose(c);
  chunks.clear();
  mapTiles.clear();
  far.clear();
  things.clear(); chunkThings.clear(); knownSigns.clear(); serverSigns = null;
  loadServerSigns();
  if (worker) worker.terminate();
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = onWorker;
  worker.onerror = e => showLoading("The viewer hit a problem: " + (e.message || "worker error"));
  const source = world.local ? { kind: "local", regions: world.dims[d].regions } : { kind: "remote", base: SERVER, world: world.id, dim: d };
  worker.postMessage({ type: "open", source });
  // where to stand: the link's spot, else spawn (overworld), else the middle of the saved area
  if (at && at.pos) { player.pos.set(...at.pos); player.yaw = at.yaw || 0; player.pitch = at.pitch || 0; }
  else if (d === "overworld") { const s = world.spawn || [0, 80, 0]; player.pos.set(s[0] + 0.5, Math.max(s[1], 64) + 30, s[2] + 0.5); player.pitch = -0.5; }
  else {
    const regs = world.dims[d].regions instanceof Array ? world.dims[d].regions : world.dims[d].list || [];
    const mid = regs.length ? regs[Math.floor(regs.length / 2)] : [0, 0];
    player.pos.set(mid[0] * 512 + 256, d === "nether" ? 70 : 80, mid[1] * 512 + 256);
  }
  player.vel.set(0, 0, 0);
  player.fly = true; updateMode();                     // links and teleports land flying (pos = the eye)
  waitingForGround = !at || !at.pos;
  checkInside = !waitingForGround;
  const look = DIM_LOOK[d];
  uniforms.ambient.value = look.ambient;
  setCut(null);
  applyTime();
  renderSigns();
  lastSent = "";
  sendView(true);
  updateHash(true);
}

function dispose(c) {
  scene.remove(c.group);
  for (const m of c.group.children) m.geometry.dispose();
}

/** A chunk's signs / containers / lecterns arrived (or the chunk went: list = null). */
function setThings(k, list) {
  for (const p of chunkThings.get(k) || []) things.delete(p);
  chunkThings.delete(k);
  if (!list || !list.length) return;
  const keys = [];
  let newSign = false;
  for (const t of list) {
    const p = t.x + "," + t.y + "," + t.z;
    things.set(p, t); keys.push(p);
    if (t.kind === "sign" && !knownSigns.has(p)) { knownSigns.set(p, t); newSign = true; }
  }
  chunkThings.set(k, keys);
  if (newSign && !$("people").hidden) renderSigns();
}

function onWorker(e) {
  const m = e.data;
  if (m.type === "palette") {
    for (const [id, state, label, collide, liquid, drawn] of m.add) {
      palette.state[id] = state; palette.label[id] = label; palette.collide[id] = collide; palette.liquid[id] = liquid; palette.drawn[id] = drawn;
    }
  } else if (m.type === "chunk") {
    const k = m.cx + "," + m.cz;
    if (chunks.has(k)) dispose(chunks.get(k));
    const group = new THREE.Group();
    group.position.set(m.cx * 16, 0, m.cz * 16);
    m.meshes.forEach((data, pass) => {
      if (!data.idx.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(data.pos, 3));
      g.setAttribute("color", new THREE.BufferAttribute(data.col, 3, true));
      g.setAttribute("lit", new THREE.BufferAttribute(data.lit, 2, true));
      g.setIndex(new THREE.BufferAttribute(data.idx, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, MATS[pass]);
      mesh.renderOrder = pass;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    });
    group.updateMatrixWorld(true);
    group.matrixAutoUpdate = false;
    scene.add(group);
    chunks.set(k, { group, blocks: m.blocks, height: m.height });
    setThings(k, m.things);
    const img = new ImageData(new Uint8ClampedArray(m.top.buffer), 16, 16);   // explored chunks show on the map at once
    mapTiles.set(k, img);
    mapDirty = true;
  } else if (m.type === "drop") {
    for (const k of m.keys) { const c = chunks.get(k); if (c) { dispose(c); chunks.delete(k); } setThings(k, null); }
  } else if (m.type === "status") {
    if (m.queued > 0) showLoading(`Loading chunks… ${m.meshed} drawn, ${m.queued} on the way`);
    else if (m.error && !m.loaded) showLoading("Couldn't load this area: " + m.error);
    else showLoading("");
  }
}

function showLoading(text) {
  const el = $("loading");
  el.hidden = !text;
  el.textContent = text;
}

// ---- Looking up blocks (for walking and the "looking at" line) --------------------------------------------------------
function blockAt(x, y, z) {
  const c = chunks.get((x >> 4) + "," + (z >> 4));
  if (!c) return -1;                                          // not loaded yet
  const ly = y - MIN_Y;
  if (ly < 0 || ly >= H) return 0;
  return c.blocks[(ly * 16 + (z & 15)) * 16 + (x & 15)];
}
/** How tall the block is for bumping into (0 = walk through). Unloaded chunks count as solid, so you never fall out. */
function solidHeight(x, y, z) {
  const id = blockAt(x, y, z);
  return id < 0 ? 1 : palette.collide[id] || 0;
}

// ---- Moving around ----------------------------------------------------------------------------------------------------
const player = { pos: new THREE.Vector3(0, 100, 0), vel: new THREE.Vector3(), yaw: 0, pitch: 0, fly: true, ground: false };
const keys = new Set();
let waitingForGround = false;      // just teleported: drop to the ground once it has loaded
const W = 0.3, TALL = 1.8, EYE = 1.62;

function boxHits(px, py, pz) {
  for (let x = Math.floor(px - W); x <= Math.floor(px + W); x++)
    for (let z = Math.floor(pz - W); z <= Math.floor(pz + W); z++)
      for (let y = Math.floor(py) - 1; y <= Math.floor(py + TALL); y++) {
        const h = solidHeight(x, y, z);
        if (h > 0 && py < y + h && py + TALL > y) return y + h;    // returns the top of what we hit
      }
  return null;
}

function inLiquid() {
  const id = blockAt(Math.floor(player.pos.x), Math.floor(player.pos.y + 0.4), Math.floor(player.pos.z));
  return id > 0 && palette.liquid[id];
}

function step(dt) {
  const fast = keys.has("ControlLeft") || keys.has("ControlRight");
  const f = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0) + touch.fwd;
  const s = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0) + touch.side;
  const up = keys.has("Space") || touch.up, down = keys.has("ShiftLeft") || keys.has("ShiftRight") || touch.down;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  const dx = -sin * f + cos * s, dz = -cos * f - sin * s;
  const len = Math.hypot(dx, dz) || 1;

  if (player.fly) {
    const sp = settings.speed * (fast ? 3 : 1);
    const k = Math.min(1, dt * 10);                             // ease into the new speed so flying feels smooth
    player.vel.x += ((dx / len) * sp * Math.min(1, Math.hypot(f, s)) - player.vel.x) * k;
    player.vel.z += ((dz / len) * sp * Math.min(1, Math.hypot(f, s)) - player.vel.z) * k;
    player.vel.y += (((up ? 1 : 0) - (down ? 1 : 0)) * sp - player.vel.y) * k;
    player.pos.addScaledVector(player.vel, dt);
    if (waitingForGround) dropToGround();
    else if (checkInside) liftOutOfGround();
    return;
  }

  // walking: gravity, bumping into blocks, stepping up slabs and stairs by themselves
  const wet = inLiquid();
  const sp = (fast ? 5.6 : 4.3) * (wet ? 0.6 : 1);
  const k = Math.min(1, dt * (player.ground ? 14 : 4));
  player.vel.x += ((dx / len) * sp * Math.min(1, Math.hypot(f, s)) - player.vel.x) * k;
  player.vel.z += ((dz / len) * sp * Math.min(1, Math.hypot(f, s)) - player.vel.z) * k;
  if (wet) { player.vel.y += (up ? 6 : -2) * dt * 4; player.vel.y = Math.max(-3, Math.min(4, player.vel.y)); }
  else {
    player.vel.y -= 30 * dt;
    if (up && player.ground) player.vel.y = 8.6;
    player.vel.y = Math.max(player.vel.y, -60);
  }
  const p = player.pos;
  // horizontal, one axis at a time, with a 0.6 block step-up
  for (const axis of ["x", "z"]) {
    const d = player.vel[axis] * dt;
    if (!d) continue;
    const nx = axis === "x" ? p.x + d : p.x, nz = axis === "z" ? p.z + d : p.z;
    if (boxHits(nx, p.y, nz) == null) { p[axis] += d; continue; }
    if (player.ground && boxHits(nx, p.y + 0.6, nz) == null) {
      const top = boxHits(nx, p.y, nz);
      p[axis] += d; p.y = Math.max(p.y, Math.min(top, p.y + 0.6));
      continue;
    }
    player.vel[axis] = 0;
  }
  const dy = player.vel.y * dt;
  player.ground = false;
  if (boxHits(p.x, p.y + dy, p.z) == null) p.y += dy;
  else {
    if (dy < 0) { const top = boxHits(p.x, p.y + dy, p.z); p.y = Math.max(p.y + dy, top ?? p.y); player.ground = true; }
    player.vel.y = 0;
  }
  if (p.y < MIN_Y - 40) { p.y = 200; player.fly = true; updateMode(); }   // fell out of the world
}

/** After a teleport: once the chunk under us has loaded, put us a little above the ground. */
function dropToGround() {
  const c = chunks.get((Math.floor(player.pos.x) >> 4) + "," + (Math.floor(player.pos.z) >> 4));
  if (!c) return;
  const h = c.height[(Math.floor(player.pos.z) & 15) * 16 + (Math.floor(player.pos.x) & 15)];
  waitingForGround = false;
  if (h > -9000 && dim !== "nether") player.pos.y = h + 1 + 12;
  else if (dim === "nether") {
    // the Nether has a roof: find the first open space with floor under it, from the bottom up
    for (let y = 32; y < 120; y++) {
      const x = Math.floor(player.pos.x), z = Math.floor(player.pos.z);
      if (solidHeight(x, y - 1, z) && !solidHeight(x, y, z) && !solidHeight(x, y + 1, z)) { player.pos.y = y + 0.5; break; }
    }
  }
}

/** Fly or walk. Flying, pos is the eye; walking, pos is the feet. Switching keeps the eye where it is. */
function setFly(on) {
  if (on === player.fly) return;
  player.pos.y += on ? EYE : -EYE;
  player.fly = on;
  player.vel.set(0, 0, 0);
  updateMode();
}

/** A shared link (or typed height) can land inside a mountain: once the chunk is in, rise to open air above it. */
let checkInside = false;
function liftOutOfGround() {
  const x = Math.floor(player.pos.x), z = Math.floor(player.pos.z);
  const c = chunks.get((x >> 4) + "," + (z >> 4));
  if (!c) return;
  checkInside = false;
  const y = Math.floor(player.pos.y);
  if (!solidHeight(x, y, z)) return;
  if (dim === "nether") { waitingForGround = true; dropToGround(); return; }
  const h = c.height[(z & 15) * 16 + (x & 15)];
  if (h > -9000) player.pos.y = h + 1 + EYE + 2;
}

function updateMode() {
  $("modeBtn").textContent = player.fly ? "Fly" : "Walk";
  $("modeBtn").classList.toggle("on", !player.fly);
}

// ---- Input ------------------------------------------------------------------------------------------------------------
canvas.addEventListener("click", () => { if (!matchMedia("(pointer: coarse)").matches) canvas.requestPointerLock?.(); });
document.addEventListener("pointerlockchange", () => { $("clickToLook").hidden = document.pointerLockElement === canvas; });
document.addEventListener("mousemove", e => {
  if (document.pointerLockElement !== canvas) return;
  const k = settings.sens / 6000;
  player.yaw -= e.movementX * k;
  player.pitch -= e.movementY * k * (settings.invert ? -1 : 1);
  player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch));
});
canvas.addEventListener("wheel", e => {
  if (!player.fly) return;
  settings.speed = Math.max(4, Math.min(80, Math.round(settings.speed * (e.deltaY < 0 ? 1.15 : 0.87))));
  saveSettings(); syncSettings();
}, { passive: true });
addEventListener("keydown", e => {
  // typing in a text box doesn't move you (but a ticked box or a slider keeps the keys working)
  if (e.target.closest && e.target.closest("input:not([type=checkbox]):not([type=range]), textarea")) return;
  if ($("hud").hidden) return;
  keys.add(e.code);
  if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
  if (e.repeat) return;
  if (e.code === "KeyF") setFly(!player.fly);
  if (e.code === "KeyM") toggleMap();
  if (e.code === "KeyP") togglePanel("people");
  if (e.code === "KeyH") togglePanel("help");
  if (e.code === "KeyT") nextTime();
  if (e.code === "KeyC") toggleCut();
  if (e.code === "BracketLeft" && cut != null) setCut(cut - (e.ctrlKey ? 8 : 1));
  if (e.code === "BracketRight" && cut != null) setCut(cut + (e.ctrlKey ? 8 : 1));
  if (e.code === "KeyE") openLooked();
  if (e.code === "KeyN") { settings.mini = !settings.mini; saveSettings(); syncSettings(); }
  if (e.code === "KeyO") takePhoto();
  if (e.code === "KeyB") { togglePanel("people", true); $("saveSpot").elements.name.focus(); e.preventDefault(); }
  if (e.code === "Escape" && !$("thing").hidden) $("thing").hidden = true;
  if (e.code === "Escape" && !$("map").hidden) toggleMap(false);
});
addEventListener("keyup", e => keys.delete(e.code));
addEventListener("blur", () => keys.clear());

// phones and tablets: left half of the screen moves, right half looks
const touch = { fwd: 0, side: 0, up: false, down: false };
const touches = new Map();
canvas.addEventListener("pointerdown", e => {
  if (e.pointerType !== "touch") return;
  $("touch").hidden = false; $("clickToLook").hidden = true;
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY, move: e.clientX < innerWidth / 2 });
});
canvas.addEventListener("pointermove", e => {
  const t = touches.get(e.pointerId);
  if (!t) return;
  if (t.move) {
    touch.side = Math.max(-1, Math.min(1, (e.clientX - t.x) / 50));
    touch.fwd = Math.max(-1, Math.min(1, -(e.clientY - t.y) / 50));
  } else {
    player.yaw -= (e.clientX - t.x) * 0.005; player.pitch -= (e.clientY - t.y) * 0.005;
    player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch));
    t.x = e.clientX; t.y = e.clientY;
  }
});
const endTouch = e => { const t = touches.get(e.pointerId); if (t && t.move) { touch.fwd = 0; touch.side = 0; } touches.delete(e.pointerId); };
canvas.addEventListener("pointerup", endTouch);
canvas.addEventListener("pointercancel", endTouch);
for (const [id, k] of [["tUp", "up"], ["tDown", "down"]]) {
  $(id).addEventListener("pointerdown", () => { touch[k] = true; });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) $(id).addEventListener(ev, () => { touch[k] = false; });
}

// ---- Panels -----------------------------------------------------------------------------------------------------------
function togglePanel(name, open) {
  $("thing").hidden = true;
  for (const p of ["people", "settings", "help"]) {
    const el = $(p);
    el.hidden = p === name ? (open != null ? !open : !el.hidden) : true;
  }
  if (!$(name).hidden) document.exitPointerLock?.();
  if (name === "people" && !$("people").hidden) { renderPlaces(); renderSigns(); }
}
$("peopleBtn").onclick = () => togglePanel("people");
$("setBtn").onclick = () => togglePanel("settings");
$("helpBtn").onclick = () => togglePanel("help");
$("modeBtn").onclick = () => setFly(!player.fly);
$("timeBtn").onclick = nextTime;
$("cutBtn").onclick = toggleCut;
$("photoBtn").onclick = () => takePhoto();
$("mapBtn").onclick = () => toggleMap();
$("back").onclick = () => {
  if (worker) worker.terminate();
  worker = null;
  for (const c of chunks.values()) dispose(c);
  chunks.clear();
  far.clear();
  things.clear(); chunkThings.clear(); knownSigns.clear();
  for (const el of signEls) el.hidden = true;
  $("thing").hidden = true;
  world = null;
  $("hud").hidden = true; $("start").hidden = false;
  history.replaceState(null, "", location.pathname + location.search);
};

/** Daylight (0.12 at night .. 1 at noon) and how orange the sky is, for an hour of the day (0-24). */
function dayAt(hour) {
  // sun up from 6 to 18, with an hour of dawn and dusk either side
  const up = Math.max(0, Math.min(1, (Math.min(hour - 5, 19 - hour)) / 2));
  const glow = Math.max(0, 1 - Math.abs(hour - 6) / 1.3) + Math.max(0, 1 - Math.abs(hour - 18.2) / 1.3);
  return { light: 0.12 + 0.88 * up * up * (3 - 2 * up), glow: Math.min(1, glow) };
}
const hourText = h => { const hh = Math.floor(h) % 24, mm = Math.round((h % 1) * 60); return `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "am" : "pm"}`; };
function applyTime() {
  const look = DIM_LOOK[dim];
  const { light, glow } = dayAt(settings.hour);
  const sky = new THREE.Color(look.night).lerp(new THREE.Color(look.day), dim === "overworld" ? (light - 0.12) / 0.88 : 1);
  if (dim === "overworld") sky.lerp(new THREE.Color(0xf2a35e), glow * 0.5);
  uniforms.daylight.value = dim === "overworld" ? light : 0;
  scene.background = sky;
  uniforms.fogColor.value.copy(sky);
  // far-away land has no stored light: full daylight in the Overworld, a steady dim light in the End
  far.uniforms.farLight.value = dim === "overworld" ? look.ambient + (1 - look.ambient) * light : 0.7;
  const named = TIMES.find(t => Math.abs(t[1] - settings.hour) < 0.01);
  $("timeBtn").textContent = dim === "overworld" ? (named ? named[0] : hourText(settings.hour)) : "Time";
  $("hour").value = settings.hour; $("hourOut").textContent = hourText(settings.hour);
}
function nextTime() {
  timeIdx = (TIMES.findIndex(t => Math.abs(t[1] - settings.hour) < 0.01) + 1) % TIMES.length;
  settings.hour = TIMES[timeIdx][1];
  saveSettings(); applyTime();
}

function goTo(x, y, z, d = dim, yaw) {
  if (d !== dim && world.dims[d]) { openDim(d, { pos: [x, (y ?? 100) + EYE, z], yaw: yaw ?? player.yaw, pitch: 0 }); if (y == null) waitingForGround = true; return; }
  player.pos.set(x, (y ?? 100) + (player.fly ? EYE : 0), z);
  if (yaw != null) player.yaw = yaw;
  player.vel.set(0, 0, 0);
  if (y == null) { waitingForGround = true; setFly(true); } else checkInside = true;
  sendView(true);
}

function renderPlayers() {
  const box = $("playerList");
  if (!players.length) { box.innerHTML = `<p class="note">No player files in this world.</p>`; return; }
  box.innerHTML = "";
  for (const p of players) {
    const b = document.createElement("button");
    b.className = "player";
    const hue = [...p.name].reduce((a, c) => a + c.charCodeAt(0) * 37, 0) % 360;
    const when = p.seen ? new Date(p.seen * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
    b.innerHTML = `<i style="background:hsl(${hue} 55% 50%)"></i><span><b>${esc(p.name)}</b><small>${esc(DIM_NAMES[p.dim] || p.dim)} · ${p.pos.map(v => Math.round(v)).join(", ")}${when ? " · " + when : ""}</small></span>`;
    // Minecraft yaw: 0 = facing south (+z), turning clockwise; ours: 0 = facing -z, turning counter-clockwise
    b.onclick = () => { setFly(false); goTo(p.pos[0], p.pos[1] + 0.1, p.pos[2], p.dim, Math.PI - (p.yaw || 0) * Math.PI / 180); togglePanel("people", false); };
    box.appendChild(b);
  }
}
$("toSpawn").onclick = () => { const s = world.spawn || [0, 80, 0]; goTo(s[0] + 0.5, s[1] + 0.1, s[2] + 0.5, "overworld"); togglePanel("people", false); };
$("goto").addEventListener("submit", e => {
  e.preventDefault();
  const f = new FormData(e.target);
  const x = parseFloat(f.get("x")), z = parseFloat(f.get("z")), y = f.get("y") === "" ? null : parseFloat(f.get("y"));
  if (Number.isFinite(x) && Number.isFinite(z)) { goTo(x + 0.5, Number.isFinite(y) ? y : null, z + 0.5); togglePanel("people", false); }
});
$("copyLink").onclick = async () => {
  updateHash(true);
  const btn = $("copyLink");
  try { await navigator.clipboard.writeText(location.href); btn.textContent = "Copied!"; }
  catch { btn.textContent = "Copy the address bar"; }
  setTimeout(() => { btn.textContent = "Copy link to this spot"; }, 1800);
};

// settings panel
function syncSettings() {
  for (const k of ["dist", "speed", "sens", "fov"]) { $(k).value = settings[k]; $(k + "Out").textContent = settings[k] + (k === "dist" ? " chunks" : k === "fov" ? "°" : ""); }
  $("fog").checked = settings.fog; $("invert").checked = settings.invert;
  $("far").value = settings.far;
  $("farOut").textContent = settings.far ? `${(FAR_STEPS[settings.far] / 1000).toFixed(1).replace(".0", "")} km` + (world && world.local ? " (games server worlds only)" : "") : "Off";
  $("signsOn").checked = settings.signs; $("miniOn").checked = settings.mini;
  $("mini").hidden = !settings.mini;
}
function saveSettings() { store.set("settings", settings); }
for (const k of ["dist", "speed", "sens", "fov"]) $(k).addEventListener("input", e => {
  settings[k] = +e.target.value; syncSettings(); saveSettings();
  if (k === "fov") { camera.fov = settings.fov; camera.updateProjectionMatrix(); }
  if (k === "dist") sendView(true);
});
$("fog").onchange = e => { settings.fog = e.target.checked; saveSettings(); };
$("far").addEventListener("input", e => { settings.far = +e.target.value; saveSettings(); syncSettings(); farAt = 0; });
$("hour").addEventListener("input", e => { settings.hour = +e.target.value; saveSettings(); applyTime(); });
$("signsOn").onchange = e => { settings.signs = e.target.checked; saveSettings(); };
$("miniOn").onchange = e => { settings.mini = e.target.checked; saveSettings(); syncSettings(); };
$("invert").onchange = e => { settings.invert = e.target.checked; saveSettings(); };
syncSettings();

// ---- Telling the worker where we are ----------------------------------------------------------------------------------
let lastSent = "";
function sendView(force) {
  if (!worker) return;
  const cx = Math.floor(player.pos.x) >> 4, cz = Math.floor(player.pos.z) >> 4;
  const k = cx + "," + cz + "," + settings.dist;
  if (!force && k === lastSent) return;
  lastSent = k;
  worker.postMessage({ type: "view", cx, cz, r: settings.dist });
}

let hashTimer = 0;
function updateHash(now) {
  if (!world || world.local) return;
  clearTimeout(hashTimer);
  const write = () => {
    const p = player.pos;
    const h = `#w=${encodeURIComponent(world.id)}&d=${dim}&p=${[p.x, player.fly ? p.y : p.y + EYE, p.z].map(v => v.toFixed(1)).join(",")},${player.yaw.toFixed(2)},${player.pitch.toFixed(2)}`;
    history.replaceState(null, "", h);
  };
  if (now) write(); else hashTimer = setTimeout(write, 600);
}

// ---- The overview map -------------------------------------------------------------------------------------------------
const map = { cx: 0, cz: 0, scale: 1, drag: null };     // centre (blocks) and pixels per block
let mapDirty = true;
// Whole-region maps the games server makes from the save (server/mcsave.py build_region_map): "dim:rx,rz" ->
// { state: "loading" | "wait" | "ready" | "none", canvas, retry }
const regionMaps = new Map();
const mapColour = new Map();     // block name -> [r, g, b] of its top face
function topColour(name) {
  let c = mapColour.get(name);
  if (!c) { const t = blockInfo(name).top; c = [(t >> 16) & 255, (t >> 8) & 255, t & 255]; mapColour.set(name, c); }
  return c;
}
let mapFetches = 0;                // region map downloads under way (a few at once, nearest asked first)
async function loadRegionMap(rx, rz) {
  const k = dim + ":" + rx + "," + rz;
  const have = regionMaps.get(k);
  if (have && (have.state === "loading" || have.state === "ready" || have.state === "none" || (have.state === "wait" && performance.now() < have.retry))) return;
  if (mapFetches >= 4) return;
  mapFetches++;
  regionMaps.set(k, { state: "loading" });
  try {
    const r = await fetch(`${SERVER}/api/mcsave/${encodeURIComponent(world.id)}/${dim}/map/r.${rx}.${rz}`);
    if (r.status === 202) { regionMaps.set(k, { state: "wait", retry: performance.now() + 3000 }); return; }
    if (!r.ok) { regionMaps.set(k, { state: "none" }); return; }
    const u8 = new Uint8Array(await r.arrayBuffer());
    const dv = new DataView(u8.buffer);
    const plen = dv.getUint32(8);
    const names = JSON.parse(new TextDecoder().decode(u8.subarray(12, 12 + plen)));
    const ds = new DecompressionStream("deflate");
    const cells = new Uint8Array(await new Response(new Blob([u8.subarray(12 + plen)]).stream().pipeThrough(ds)).arrayBuffer());
    const cv = document.createElement("canvas"); cv.width = cv.height = 512;
    const img = cv.getContext("2d").createImageData(512, 512);
    const cd = new DataView(cells.buffer);
    for (let z = 0; z < 512; z++) for (let x = 0; x < 512; x++) {
      const o = (z * 512 + x) * 5, pid = cd.getUint16(o);
      if (!pid) continue;
      const h = cd.getInt16(o + 2), w = cells[o + 4];
      let [cr, cg, cb] = topColour(names[pid]);
      if (w) { const a = Math.min(0.85, 0.45 + w * 0.05); cr = cr * (1 - a) + 0x3f * a; cg = cg * (1 - a) + 0x76 * a; cb = cb * (1 - a) + 0xe4 * a; }
      else if (z > 0) {                                  // hill shading against the block to the north
        const hn = cd.getInt16(o - 512 * 5 + 2);
        const kk = h > hn ? 1.12 : h < hn ? 0.86 : 1;
        cr *= kk; cg *= kk; cb *= kk;
      }
      const q = (z * 512 + x) * 4;
      img.data[q] = cr; img.data[q + 1] = cg; img.data[q + 2] = cb; img.data[q + 3] = 255;
    }
    cv.getContext("2d").putImageData(img, 0, 0);
    // the far-away land's grid comes from the same cells (small, so it's kept; the cells themselves aren't)
    regionMaps.set(k, { state: "ready", canvas: cv, lod: lodFromMap(cells, names, topColour) });
    mapDirty = true;
  } catch {
    regionMaps.set(k, { state: "wait", retry: performance.now() + 8000 });
  } finally {
    mapFetches--;
  }
}
/** Explored chunks, from their top-down colours (they fill in places the region maps haven't got to yet). */
const tile = document.createElement("canvas"); tile.width = tile.height = 16;
const tg = tile.getContext("2d");
function drawTiles(g, ox, oz, s, w, h) {
  for (const [k, img] of mapTiles) {
    const [x, z] = k.split(",").map(Number);
    const px = ox + x * 16 * s, pz = oz + z * 16 * s;
    if (px > w || pz > h || px + 16 * s < 0 || pz + 16 * s < 0) continue;
    tg.putImageData(img, 0, 0);
    g.drawImage(tile, px, pz, 16 * s + 0.5, 16 * s + 0.5);
  }
}
/** Spawn, saved places, players' last spots and (on the big map, if ticked) signs. */
function drawMarkers(g, ox, oz, s, small) {
  const labels = [];                     // name boxes already drawn: a name that would overlap one is left out
  const label = (x, z, text, colour) => {
    g.font = `700 ${small ? 10 : 12}px Manrope, sans-serif`; g.textAlign = "center";
    const w = g.measureText(text).width + 6, box = [x - w / 2, z - 22, x + w / 2, z - 6];
    if (labels.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return;
    labels.push(box);
    g.fillStyle = "rgba(0,0,0,.75)"; g.fillText(text, x + 1, z - 8); g.fillStyle = colour; g.fillText(text, x, z - 9);
  };
  const dot = (x, z, colour, r) => { g.fillStyle = colour; g.strokeStyle = "rgba(0,0,0,.7)"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, z, r, 0, 7); g.fill(); g.stroke(); };
  if (!small && $("mapSigns").checked) {
    for (const t of allSigns()) dot(ox + (t.x + 0.5) * s, oz + (t.z + 0.5) * s, "#c9a46a", 3);
  }
  if (dim === "overworld" && world.spawn) {
    const x = ox + (world.spawn[0] + 0.5) * s, z = oz + (world.spawn[2] + 0.5) * s;
    g.fillStyle = "#fff"; g.strokeStyle = "#000"; g.lineWidth = 1.5;
    g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 2.5 : 6; g.lineTo(x + Math.cos(a) * r, z + Math.sin(a) * r); }
    g.closePath(); g.fill(); g.stroke();
    if (!small) label(x, z, "Spawn", "#fff");
  }
  if (small || $("mapPlaces").checked) {
    for (const p of getPlaces()) {
      if (p.dim !== dim) continue;
      const x = ox + p.pos[0] * s, z = oz + p.pos[2] * s;
      dot(x, z, "#45c58a", 4.5);
      label(x, z, p.name, "#bff5d9");
    }
  }
  if (small || $("mapPlayers").checked) {
    for (const p of players) {
      if (p.dim !== dim) continue;
      const x = ox + p.pos[0] * s, z = oz + p.pos[2] * s;
      dot(x, z, "#fff3a3", 4);
      if (!small) label(x, z, p.name, "#fff");
    }
  }
}
/** You: an arrow pointing the way you're facing. */
function drawMe(g, x, z) {
  g.save(); g.translate(x, z); g.rotate(-player.yaw);
  g.fillStyle = "#45c58a"; g.strokeStyle = "#07140d"; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.stroke(); g.fill();
  g.restore();
}

function toggleMap(open) {
  const el = $("map");
  el.hidden = open != null ? !open : !el.hidden;
  if (!el.hidden) {
    document.exitPointerLock?.();
    map.cx = player.pos.x; map.cz = player.pos.z;
    drawMap();
  }
}
$("mapClose").onclick = () => toggleMap(false);
function drawMap() {
  const cv = $("mapCanvas");
  const dpr = Math.min(devicePixelRatio, 2);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#0a0c10"; g.fillRect(0, 0, innerWidth, innerHeight);
  const s = map.scale, ox = innerWidth / 2 - map.cx * s, oz = innerHeight / 2 - map.cz * s;
  // where the world has been saved at all (each region = 512 x 512 blocks)
  const regs = world.local ? world.dims[dim].list : world.dims[dim].regions;
  g.fillStyle = "rgba(255,255,255,.05)"; g.strokeStyle = "rgba(255,255,255,.08)";
  let waiting = 0;
  // nearest regions to the middle of the screen first, so they're asked for (and drawn) first
  const near = (regs || []).map(([rx, rz]) => [rx, rz, (rx * 512 + 256 - map.cx) ** 2 + (rz * 512 + 256 - map.cz) ** 2]).sort((a, b) => a[2] - b[2]);
  for (const [rx, rz] of near) {
    const x = ox + rx * 512 * s, z = oz + rz * 512 * s;
    if (x > innerWidth || z > innerHeight || x + 512 * s < 0 || z + 512 * s < 0) continue;
    const rm = world.local ? null : regionMaps.get(dim + ":" + rx + "," + rz);
    if (!world.local && (!rm || rm.state === "wait")) loadRegionMap(rx, rz);
    if (rm && rm.state === "ready") g.drawImage(rm.canvas, x, z, 512 * s, 512 * s);
    else { g.fillRect(x, z, 512 * s, 512 * s); if (!world.local && (!rm || rm.state !== "none")) waiting++; }
    g.strokeRect(x, z, 512 * s, 512 * s);
  }
  $("mapWait").hidden = !waiting;
  if (waiting) $("mapWait").textContent = `Drawing the map of ${waiting} more region${waiting > 1 ? "s" : ""} (the first look at a world takes a while)…`;
  drawTiles(g, ox, oz, s, innerWidth, innerHeight);
  drawMarkers(g, ox, oz, s, false);
  drawMe(g, ox + player.pos.x * s, oz + player.pos.z * s);
  mapDirty = false;
}
const mc = $("mapCanvas");
mc.addEventListener("pointerdown", e => { map.drag = { x: e.clientX, y: e.clientY, cx: map.cx, cz: map.cz, moved: false }; mc.setPointerCapture(e.pointerId); });
mc.addEventListener("pointermove", e => {
  const bx = Math.floor(map.cx + (e.clientX - innerWidth / 2) / map.scale), bz = Math.floor(map.cz + (e.clientY - innerHeight / 2) / map.scale);
  $("mapAt").textContent = `x ${bx}  z ${bz} · region ${bx >> 9}, ${bz >> 9}`;
  if (!map.drag) return;
  const dx = e.clientX - map.drag.x, dy = e.clientY - map.drag.y;
  if (Math.abs(dx) + Math.abs(dy) > 4) map.drag.moved = true;
  map.cx = map.drag.cx - dx / map.scale; map.cz = map.drag.cz - dy / map.scale;
  drawMap();
});
mc.addEventListener("pointerup", e => {
  const d = map.drag; map.drag = null;
  if (!d || d.moved) return;
  const x = map.cx + (e.clientX - innerWidth / 2) / map.scale, z = map.cz + (e.clientY - innerHeight / 2) / map.scale;
  toggleMap(false);
  goTo(x, null, z);
});
function zoomMap(k) {
  map.scale = Math.max(0.05, Math.min(12, map.scale * k));
  drawMap();
}
$("zoomIn").onclick = () => zoomMap(1.5);
$("zoomOut").onclick = () => zoomMap(1 / 1.5);
$("zoomMe").onclick = () => { map.cx = player.pos.x; map.cz = player.pos.z; drawMap(); };
for (const id of ["mapPlayers", "mapPlaces", "mapSigns"]) $(id).onchange = () => drawMap();
mc.addEventListener("wheel", e => {
  e.preventDefault();
  const k = e.deltaY < 0 ? 1.25 : 0.8;
  const mx = map.cx + (e.clientX - innerWidth / 2) / map.scale, mz = map.cz + (e.clientY - innerHeight / 2) / map.scale;
  map.scale = Math.max(0.05, Math.min(12, map.scale * k));
  map.cx = mx - (e.clientX - innerWidth / 2) / map.scale; map.cz = mz - (e.clientY - innerHeight / 2) / map.scale;
  drawMap();
}, { passive: false });

// ---- Cut-away view ----------------------------------------------------------------------------------------------------
// Everything above the cut height isn't drawn (the chunks' and far land's shaders throw it away), so from above you
// look straight into rooms, mines and caves, like Dynmap's cave view. Blocks inside solid ground have no faces, so
// solid rock turns see-through and only the open spaces show.
/** C: slice at the block you're looking at (a roof, say, so you see the room under it), else just above your feet. */
function toggleCut() {
  if (cut != null) return setCut(null);
  const hit = lookingAt();
  setCut(hit ? hit.y : Math.floor(player.pos.y - (player.fly ? EYE : 0)) + 1);
}
function setCut(y) {
  cut = y == null ? null : Math.max(MIN_Y, Math.min(MIN_Y + H, y));
  uniforms.cutY.value = cut == null ? 1e6 : cut;
  MATS[0].side = cut == null ? THREE.FrontSide : THREE.DoubleSide;
  $("cutBtn").classList.toggle("on", cut != null);
  $("cutChip").hidden = cut == null;
  if (cut != null) $("cutChip").textContent = `Cut-away at y ${cut} · [ ] to move it · C to turn off`;
}

// ---- Signs, chests and lecterns ---------------------------------------------------------------------------------------
const signText = t => t.front.filter(Boolean).join("\n") || (t.back || []).filter(Boolean).join("\n");
const BOXES = { chest: "Chest", trapped_chest: "Trapped Chest", barrel: "Barrel", hopper: "Hopper", dispenser: "Dispenser", dropper: "Dropper",
  furnace: "Furnace", blast_furnace: "Blast Furnace", smoker: "Smoker", brewing_stand: "Brewing Stand", chiseled_bookshelf: "Bookshelf",
  crafter: "Crafter", decorated_pot: "Pot", jukebox: "Jukebox", campfire: "Campfire", soul_campfire: "Soul Campfire" };
function thingTitle(t) {
  if (t.kind === "sign") return "Sign";
  if (t.kind === "book") return t.title || "Book on a lectern";
  const short = t.id.replace(/^[a-z0-9_.-]+:/, "");
  return t.name || BOXES[short] || (short.endsWith("shulker_box") ? prettyId(short) : prettyId(short));
}
function thingLine(t) {
  if (t.kind === "sign") return `“${signText(t).replace(/\n/g, " ")}”`;
  if (t.kind === "book") return `${t.pages.length} page${t.pages.length === 1 ? "" : "s"}`;
  const n = t.items.reduce((a, i) => a + i.n, 0);
  return t.items.length ? `${n} item${n === 1 ? "" : "s"}` : t.loot ? "never opened (its loot is rolled when someone opens it)" : "empty";
}

/** The thing at a block, or for double chests, the block it's stored on (the game keeps each half's items apart). */
function thingAt(x, y, z) { return things.get(x + "," + y + "," + z) || null; }

let looked = null;            // what the crosshair is on: { id, x, y, z, thing }
function openLooked() { if (looked && looked.thing) openThing(looked.thing); }
$("look").onclick = openLooked;

let bookPage = 0;
function openThing(t) {
  document.exitPointerLock?.();
  for (const p of ["people", "settings", "help"]) $(p).hidden = true;
  const box = $("thingBody");
  const where = `${t.x}, ${t.y}, ${t.z}`;
  if (t.kind === "sign") {
    box.innerHTML = `<h2>Sign</h2><p class="sub">${where}</p><div class="signface">${esc(t.front.join("\n").trim() || " ")}</div>` +
      (t.back ? `<h3>On the back</h3><div class="signface">${esc(t.back.join("\n").trim())}</div>` : "");
  } else if (t.kind === "book") {
    bookPage = 0;
    const draw = () => {
      box.innerHTML = `<h2>${esc(t.title || "Book")}</h2><p class="sub">${t.author ? "by " + esc(t.author) + " · " : ""}on a lectern at ${where}</p>
        <div class="page">${esc(t.pages[bookPage] || "")}</div>
        <div class="pager"><button class="btn small ghost" id="pgPrev" ${bookPage ? "" : "disabled"}>‹ Back</button>
        <span>Page ${bookPage + 1} of ${t.pages.length}</span>
        <button class="btn small ghost" id="pgNext" ${bookPage < t.pages.length - 1 ? "" : "disabled"}>Next ›</button></div>`;
      $("pgPrev").onclick = () => { bookPage--; draw(); };
      $("pgNext").onclick = () => { bookPage++; draw(); };
    };
    draw();
  } else {
    const slot = i => `<div class="slot"><span class="n">${i.n}</span><b>${esc(i.name || prettyId(i.id))}</b>${i.name ? `<small>${esc(prettyId(i.id))}</small>` : ""}` +
      (i.inside && i.inside.length ? `<small>holds ${esc(i.inside.map(x => x.n + " " + (x.name || prettyId(x.id))).join(", "))}</small>` : "") + `</div>`;
    box.innerHTML = `<h2>${esc(thingTitle(t))}</h2><p class="sub">${where} · ${esc(thingLine(t))}</p>` +
      (t.items.length ? `<div class="slots">${t.items.map(slot).join("")}</div>` : "");
  }
  $("thing").hidden = false;
}
$("thingClose").onclick = () => { $("thing").hidden = true; };

// Floating sign labels: the nearest signs in front of you that you can actually see (not behind a wall)
const signEls = [];
function clearLine(x0, y0, z0, x1, y1, z1) {
  // walks the blocks between the eye and the sign; true if nothing solid is in the way
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0, z1 - z0) * 2);
  for (let i = 1; i < n - 1; i++) {
    const t = i / n;
    const x = Math.floor(x0 + (x1 - x0) * t), y = Math.floor(y0 + (y1 - y0) * t), z = Math.floor(z0 + (z1 - z0) * t);
    const id = blockAt(x, y, z);
    if (id > 0 && palette.collide[id] >= 1 && !palette.liquid[id] && thingAt(x, y, z) == null && (cut == null || y < cut)) return false;
  }
  return true;
}
let shownSigns = [];          // [{ t, el }] picked a few times a second, moved every frame
function pickSigns() {
  shownSigns = [];
  if (!settings.signs) { for (const el of signEls) el.hidden = true; return; }
  const c = camera.position, list = [];
  for (const t of things.values()) {
    if (t.kind !== "sign") continue;
    if (cut != null && t.y > cut) continue;
    const d = Math.hypot(t.x + 0.5 - c.x, t.y + 0.5 - c.y, t.z + 0.5 - c.z);
    if (d < 40) list.push([d, t]);
  }
  list.sort((a, b) => a[0] - b[0]);
  let i = 0;
  for (const [, t] of list) {
    if (i >= 16) break;
    if (!clearLine(c.x, c.y, c.z, t.x + 0.5, t.y + 0.5, t.z + 0.5)) continue;
    let el = signEls[i];
    if (!el) { el = document.createElement("div"); el.className = "sign"; $("labels").appendChild(el); signEls.push(el); }
    const text = signText(t);
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle("glow", !!t.glow);
    shownSigns.push({ t, el });
    i++;
  }
  for (; i < signEls.length; i++) signEls[i].hidden = true;
}
const _v = new THREE.Vector3();
function placeSigns() {
  const w = innerWidth, h = innerHeight;
  for (const { t, el } of shownSigns) {
    const d = Math.hypot(t.x + 0.5 - camera.position.x, t.y + 0.5 - camera.position.y, t.z + 0.5 - camera.position.z);
    _v.set(t.x + 0.5, t.y + 1.15, t.z + 0.5).project(camera);
    if (_v.z > 1 || _v.z < -1 || Math.abs(_v.x) > 1.2 || Math.abs(_v.y) > 1.2) { el.hidden = true; continue; }
    el.hidden = false;
    const k = Math.max(0.55, Math.min(1.1, 9 / d));       // smaller further away
    el.style.opacity = d > 30 ? String(Math.max(0, (40 - d) / 10)) : "1";
    el.style.transform = `translate(${(_v.x + 1) / 2 * w}px, ${(1 - _v.y) / 2 * h}px) translate(-50%, -100%) scale(${k.toFixed(3)})`;
  }
}

/** The sign list in Places: every sign seen so far plus the games server's whole-world index, searchable. */
async function loadServerSigns() {
  if (!world || world.local) return;
  const forDim = dim;
  try {
    const r = await fetch(`${SERVER}/api/mcsave/${encodeURIComponent(world.id)}/${dim}/signs`);
    if (!r.ok || forDim !== dim) return;
    serverSigns = await r.json();
    if (!$("people").hidden) renderSigns();
    if (serverSigns.building && !$("people").hidden) setTimeout(() => forDim === dim && loadServerSigns(), 6000);
  } catch { /* the list just shows the signs seen so far */ }
}
function allSigns() {
  const out = new Map(knownSigns);
  for (const t of (serverSigns && serverSigns.signs) || []) {
    const p = t.x + "," + t.y + "," + t.z;
    if (!out.has(p)) out.set(p, { kind: "sign", x: t.x, y: t.y, z: t.z, front: t.front || [], back: t.back || null });
  }
  return [...out.values()];
}
function renderSigns() {
  const box = $("signList"), q = $("signSearch").value.trim().toLowerCase();
  const me = player.pos;
  let list = allSigns().filter(t => !q || [...t.front, ...(t.back || [])].join(" ").toLowerCase().includes(q));
  list.sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
  const total = list.length;
  list = list.slice(0, 60);
  const idx = serverSigns;
  $("signNote").textContent = world && world.local ? "Signs show up here as you explore." :
    !idx ? "Signs you pass show up here." :
    idx.building ? `Reading the whole world for signs: ${idx.done} of ${idx.total} regions so far…` :
    `${total} sign${total === 1 ? "" : "s"}${q ? " match" : " in this world"}, nearest first.`;
  box.innerHTML = "";
  for (const t of list) {
    const b = document.createElement("button");
    b.className = "player";
    const d = Math.round(Math.hypot(t.x - me.x, t.z - me.z));
    b.innerHTML = `<i class="sg"></i><span><b>${esc(signText(t).replace(/\n/g, " · ") || "(blank)")}</b><small>${t.x}, ${t.y}, ${t.z} · ${d} blocks away</small></span>`;
    b.onclick = () => { goToSign(t); togglePanel("people", false); };
    box.appendChild(b);
  }
}
$("signSearch").addEventListener("input", renderSigns);

/** Stands three blocks in front of a sign, looking at it. Which way it faces comes from its block (when that
 *  chunk is loaded): standing signs have rotation 0-15 (0 = facing south, +z), wall signs a facing. */
function goToSign(t) {
  let a = 0;                                   // angle the sign's front faces, radians, 0 = south, clockwise
  const id = blockAt(t.x, t.y, t.z);
  const st = id > 0 ? palette.state[id] : "";
  const rot = /rotation=(\d+)/.exec(st), face = /facing=(\w+)/.exec(st);
  if (rot) a = +rot[1] * Math.PI / 8;
  else if (face) a = { south: 0, west: Math.PI / 2, north: Math.PI, east: Math.PI * 1.5 }[face[1]] ?? 0;
  const dx = -Math.sin(a), dz = Math.cos(a);   // a step out of the sign's front
  setFly(true);
  // our yaw: 0 looks toward -z, turning left is +; face back toward the sign
  goTo(t.x + 0.5 + dx * 3, t.y + 0.2, t.z + 0.5 + dz * 3, dim, Math.atan2(dx, dz));
  player.pitch = -0.12;
}

// ---- Saved places (kept in this browser, per world) -------------------------------------------------------------------
const placesKey = () => "places-" + (world ? world.id : "");
const getPlaces = () => store.get(placesKey(), []);
function renderPlaces() {
  const box = $("placeList");
  const list = getPlaces().filter(p => p.dim === dim || world.dims[p.dim]);
  if (!list.length) { box.innerHTML = `<p class="note">Name a spot above (or press B) to come back to it later.</p>`; return; }
  box.innerHTML = "";
  list.forEach(p => {
    const b = document.createElement("button");
    b.className = "player";
    b.innerHTML = `<i style="background:#45c58a"></i><span><b>${esc(p.name)}</b><small>${esc(DIM_NAMES[p.dim] || p.dim)} · ${p.pos.map(v => Math.round(v)).join(", ")}</small></span><span class="del" title="Forget this place">✕</span>`;
    b.onclick = e => {
      if (e.target.classList.contains("del")) {
        store.set(placesKey(), getPlaces().filter(q => q.at !== p.at)); renderPlaces(); mapDirty = true; return;
      }
      setFly(p.fly !== false);
      goTo(p.pos[0], p.pos[1], p.pos[2], p.dim, p.yaw); player.pitch = p.pitch || 0;
      togglePanel("people", false);
    };
    box.appendChild(b);
  });
}
$("saveSpot").addEventListener("submit", e => {
  e.preventDefault();
  const input = e.target.elements.name;
  const name = input.value.trim() || `Spot ${getPlaces().length + 1}`;
  const p = player.pos;
  const feet = player.fly ? p.y - EYE : p.y;
  store.set(placesKey(), [...getPlaces(), { name, dim, pos: [p.x, feet, p.z].map(v => Math.round(v * 10) / 10), yaw: player.yaw, pitch: player.pitch, fly: player.fly, at: Date.now() }]);
  input.value = ""; input.blur();
  renderPlaces(); mapDirty = true;
  toast(`Saved “${name}”`);
});

let toastTimer = 0;
function toast(text) {
  const el = $("toast");
  el.textContent = text; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 1600);
}

// ---- Photo ------------------------------------------------------------------------------------------------------------
/** Draws one frame at twice the screen's resolution and saves it as a PNG (the HUD isn't in it). */
function takePhoto() {
  if (!world) return;
  const was = renderer.getPixelRatio();
  renderer.setPixelRatio(Math.min(3, Math.max(2, devicePixelRatio)));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.render(scene, camera);
  const p = player.pos;
  const name = `${world.name} ${Math.round(p.x)} ${Math.round(p.y)} ${Math.round(p.z)}.png`.replace(/[\\/:*?"<>|]/g, "");
  canvas.toBlob(b => {
    if (!b) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, "image/png");
  renderer.setPixelRatio(was);
  renderer.setSize(innerWidth, innerHeight, false);
  toast("Photo saved");
}

// ---- Minimap ----------------------------------------------------------------------------------------------------------
// North-up, 1 pixel per block, the same tiles as the big Map; click it to open the Map.
const mini = $("mini");
$("mini").onclick = () => toggleMap(true);
function drawMini() {
  if (mini.hidden || !world) return;
  const size = mini.clientWidth || 180, dpr = Math.min(devicePixelRatio, 2);
  if (mini.width !== size * dpr) { mini.width = mini.height = size * dpr; }
  const g = mini.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = false;
  g.fillStyle = "#0a0c10"; g.fillRect(0, 0, size, size);
  const s = 1, ox = size / 2 - player.pos.x * s, oz = size / 2 - player.pos.z * s;
  const regs = world.local ? world.dims[dim].list : world.dims[dim].regions;
  for (const [rx, rz] of regs || []) {
    const x = ox + rx * 512 * s, z = oz + rz * 512 * s;
    if (x > size || z > size || x + 512 * s < 0 || z + 512 * s < 0) continue;
    const rm = regionMaps.get(dim + ":" + rx + "," + rz);
    if (rm && rm.state === "ready") g.drawImage(rm.canvas, x, z, 512 * s, 512 * s);
    else if (!world.local && (!rm || rm.state === "wait")) loadRegionMap(rx, rz);
  }
  drawTiles(g, ox, oz, s, size, size);
  drawMarkers(g, ox, oz, s, true);
  drawMe(g, size / 2, size / 2);
  // N marker on the rim
  g.font = "800 11px Manrope, sans-serif"; g.textAlign = "center"; g.fillStyle = "#fff"; g.fillText("N", size / 2, 13);
}

// ---- Far-away land ----------------------------------------------------------------------------------------------------
let farAt = 0;
function updateFar(now) {
  if (now - farAt < 250) return;
  farAt = now;
  const radius = world && !world.local && dim !== "nether" ? FAR_STEPS[settings.far] || 0 : 0;
  const cx = Math.floor(player.pos.x) >> 4, cz = Math.floor(player.pos.z) >> 4;
  const regs = radius ? world.dims[dim].regions || [] : [];
  far.update(player.pos.x, player.pos.z, cx * 16 + 8, cz * 16 + 8, settings.dist * 16 - 4, radius, regs, (rx, rz) => {
    const rm = regionMaps.get(dim + ":" + rx + "," + rz);
    if (rm && rm.state === "ready") return rm.lod;
    if (!rm || rm.state === "wait") loadRegionMap(rx, rz);
    return null;
  });
}
const farRadius = () => world && !world.local && dim !== "nether" ? FAR_STEPS[settings.far] || 0 : 0;

// ---- HUD lines --------------------------------------------------------------------------------------------------------
const FACING = ["north (-z)", "west (-x)", "south (+z)", "east (+x)"];
function lookingAt() {
  // step along the view ray a block at a time (DDA) until it hits something drawn
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(camera.rotation);
  let x = Math.floor(camera.position.x), y = Math.floor(camera.position.y), z = Math.floor(camera.position.z);
  const step = [Math.sign(dir.x), Math.sign(dir.y), Math.sign(dir.z)];
  const tDelta = [Math.abs(1 / dir.x), Math.abs(1 / dir.y), Math.abs(1 / dir.z)];
  const frac = (p, s) => (s > 0 ? Math.floor(p) + 1 - p : p - Math.floor(p));
  const tMax = [frac(camera.position.x, step[0]) * tDelta[0], frac(camera.position.y, step[1]) * tDelta[1], frac(camera.position.z, step[2]) * tDelta[2]];
  for (let i = 0; i < 160; i++) {
    const id = blockAt(x, y, z);
    if (id < 0) return null;
    if (id > 0 && palette.drawn[id] && !palette.liquid[id] && (cut == null || y < cut)) return { id, x, y, z };   // skip invisible light/barrier blocks (and what the cut-away hides)
    const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
    if (a === 0) x += step[0]; else if (a === 1) y += step[1]; else z += step[2];
    tMax[a] += tDelta[a];
  }
  return null;
}
let hudTimer = 0, miniAt = 0, frames = 0, fps = 0, fpsAt = performance.now();
function hud() {
  const p = player.pos;
  const yawDeg = ((player.yaw * 180 / Math.PI) % 360 + 360) % 360;
  const face = FACING[Math.round(yawDeg / 90) % 4];
  $("coords").textContent = `XYZ ${p.x.toFixed(1)} / ${(player.fly ? p.y - EYE : p.y).toFixed(1)} / ${p.z.toFixed(1)}\nChunk ${Math.floor(p.x) >> 4}, ${Math.floor(p.z) >> 4} · facing ${face}\n${fps} fps · ${chunks.size} chunks`;
  const hit = lookingAt();
  const look = $("look");
  looked = hit ? { ...hit, thing: thingAt(hit.x, hit.y, hit.z) } : null;
  if (hit) {
    look.hidden = false;
    const t = looked.thing;
    const html = t ? `${esc(thingTitle(t))} · ${esc(thingLine(t)).slice(0, 80)}<kbd>E</kbd>`
      : `${esc(palette.label[hit.id] || "Block")} · ${hit.x} ${hit.y} ${hit.z}`;
    if (look.innerHTML !== html) look.innerHTML = html;
    look.classList.toggle("can", !!t);
  } else look.hidden = true;
}

// ---- Main loop --------------------------------------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!world || $("hud").hidden) return;
  if ($("map").hidden) {
    step(dt);
    // the camera is the player's eyes when walking (pos = feet), or the pos itself when flying
    camera.position.set(player.pos.x, player.pos.y + (player.fly ? 0 : EYE), player.pos.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    // how far there is anything to see: the chunks, or the far-away land past them
    const near = settings.dist * 16, edge = Math.max(near, farRadius());
    uniforms.fogFar.value = settings.fog ? edge : edge * 4;
    uniforms.fogNear.value = settings.fog ? (edge > near ? edge * 0.45 : near * 0.6) : edge * 3;
    camera.far = edge * 1.5 + 64;
    camera.near = edge > 1000 ? 0.15 : 0.08;                 // a little less depth precision up close buys a lot far away
    camera.updateProjectionMatrix();
    updateFar(now);
    renderer.render(scene, camera);
    placeSigns();
    sendView();
    updateHash();
    frames++;
    if (now - fpsAt > 1000) { fps = Math.round(frames * 1000 / (now - fpsAt)); frames = 0; fpsAt = now; }
    if (now - hudTimer > 150) { hudTimer = now; hud(); pickSigns(); }
    if (now - miniAt > 200) { miniAt = now; drawMini(); }
  } else if (mapDirty || (!$("mapWait").hidden && now - mapRedrawAt > 1500)) { mapRedrawAt = now; drawMap(); }
}
let mapRedrawAt = 0;

// ---- Start ------------------------------------------------------------------------------------------------------------
resize();
updateMode();
requestAnimationFrame(frame);
let worldList = [];
/** A shared link: #w=<id>&d=<dim>&p=x,y,z,yaw,pitch. Pasting one into the address bar of an open viewer works too. */
function followLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  const w = worldList.find(x => x.id === h.get("w"));
  if (!w) return;
  const p = (h.get("p") || "").split(",").map(Number);
  const at = p.length >= 3 && p.every(Number.isFinite) ? { dim: h.get("d"), pos: p.slice(0, 3), yaw: p[3] || 0, pitch: p[4] || 0 } : { dim: h.get("d") };
  if (world && world.id === w.id && at.pos) {
    // already in this world: just go there (the link's height is the eye)
    setFly(true);
    if (at.dim && at.dim !== dim && w.dims[at.dim]) return openDim(at.dim, at);
    player.pos.set(...at.pos); player.yaw = at.yaw; player.pitch = at.pitch; player.vel.set(0, 0, 0);
    checkInside = true; sendView(true);
  } else enter({ ...w }, at);
}
(async () => {
  worldList = await listWorlds();
  followLink();
})();
// our own updateHash uses replaceState, which doesn't fire this; only a pasted or typed link does
addEventListener("hashchange", followLink);
