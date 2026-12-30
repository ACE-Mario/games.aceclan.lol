// ACE Hangout build mode. Press the hammer, start (or join) a build, and walk around your new room placing walls,
// floors, furniture, lights, doors and game cabinets with friends, live. Saving turns it into a Hangout room.
//
// How it fits together:
//  - The games server keeps the draft (server/games/hangoutbuild.py): a build session is a game room with a 4-letter
//    code, on its own connection (the Hangout's own connection stays on the hangout room).
//  - The draft is shown as a Hangout area "build-<code>" drawn by rooms/_data.js, so everyone building walks around in
//    it together (the Hangout shows people in the same area). Edits change one item at a time, without rebuilding.
//  - Saved rooms are listed by the server (rooms.json "server") and drawn by the same _data.js.
import { CATALOG, TYPES, FIELDS, THEMES, propsOf, buildItem, place, removeItem, buildShell } from "../rooms/_data.js?v=20261223dt";
import { readSchematic } from "./schematic.js?v=20261208mc";
import { decode, groundLayers } from "../rooms/_vox.js?v=20261208mc";

const H = window.hangout;
const Live = window.AceLive;
const THREE = H.THREE;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const TAU = Math.PI * 2;
const mobile = document.body.classList.contains("touch") || matchMedia("(pointer: coarse)").matches;
const store = Live.store;
const API = "/api/hangoutbuild";

// Grid sizes the Grid button steps through (0 = off: things move in 5 cm steps). Kept between visits.
const GRID_STEPS = [0.5, 1, 0.25, 0];
const savedGrid = store.get("ace-hangout-grid") == null ? 0.5 : Number(store.get("ace-hangout-grid"));

const B = {
  socket: null, code: null, area: null, view: null, items: new Map(), meta: null, players: [],
  tool: null, ghost: null, rot: 0, sel: null, grab: null, cat: "furniture", last: {},
  holds: {}, friendGhosts: new Map(), helpers: new Map(), mouse: null, ending: false, savedAt: 0, joined: false,
  thumbs: {}, games: null,
  picked: new Set(),     // more things selected alongside B.sel (Shift+click, Ctrl+A, or "Select more" on phones)
  addMode: false,        // phones: taps add to the selection instead of replacing it
  grid: GRID_STEPS.includes(savedGrid) ? savedGrid : 0.5,
  aim: null,             // where the ghost or the moving things are right now, for the position readout
  find: "",              // the menu's search box
};
const reg = () => (window.hangoutData || new Map()).get(B.area);
const R = () => (H.area === B.area ? H.room : null);
const send = d => { if (B.socket && B.socket.connected) B.socket.emit("live", d); };
const newId = () => { const a = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = ""; for (let i = 0; i < 10; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
const r2 = v => Math.round(v * 1000) / 1000;
const nameOf = pid => B.players.find(p => p.id === pid)?.name || "Someone";
const wrapRot = a => r2(((a % TAU) + TAU) % TAU);
/** Everything selected: the main pick first, then the rest. */
const selIds = () => (B.sel ? [B.sel, ...[...B.picked].filter(id => id !== B.sel && B.items.has(id))] : []);
const step = () => B.grid || 0.05;

// ---- The hammer button and the start screen --------------------------------------------------------------------------
const HAMMER = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4l6 6-3 3-6-6zM11 7L3.5 14.5a2.1 2.1 0 0 0 3 3L14 10"/></svg>`;
const hammer = H.addButton({ title: "Build mode", svg: HAMMER, onClick: () => (B.code ? toggleBar() : openStart()) });
hammer.id = "buildBtn";

async function serverList() {
  const r = await fetch(Live.SERVER + API + "/list", { cache: "no-store" });
  if (!r.ok) throw new Error("The games server is offline.");
  return r.json();
}

async function openStart() {
  const here = H.areas().find(a => a.id === H.area);
  const editable = here && here.file === "_data.js" && !here.id.startsWith("build-");
  const draft = (() => { try { return JSON.parse(store.get("ace-hangout-draft") || "null"); } catch { return null; } })();
  const p = H.panel({ title: "Build mode", wide: true, html: `
    <div class="bm-start">
      <section class="bm-new">
        <h3>Build a new room</h3>
        <label class="bm-f"><span>Name</span><input id="bmName" maxlength="40" placeholder="${esc((H.me().name || "My") + "'s room")}"></label>
        <div class="bm-f"><span>Size</span><div class="bm-chips" id="bmSize">
          <button type="button" class="chip" data-s="10,10">Small 10×10</button><button type="button" class="chip on" data-s="16,16">Medium 16×16</button>
          <button type="button" class="chip" data-s="24,20">Large 24×20</button><button type="button" class="chip" data-s="40,32">Huge 40×32</button></div></div>
        <div class="bm-f"><span>Style</span><div class="bm-themes" id="bmTheme">${Object.entries(THEMES).map(([k, t], i) =>
          `<button type="button" class="bm-theme ${i ? "" : "on"}" data-t="${k}" style="--f:${t.floor};--w:${t.wall};--t:${t.trim}"><i></i>${esc(t.name)}</button>`).join("")}</div></div>
        <button type="button" class="btn primary" id="bmGo">Start building</button>
        ${editable ? `<button type="button" class="btn ghost" id="bmEdit">Edit this room (${esc(here.name)})</button>` : ""}
        ${draft ? `<button type="button" class="btn ghost" id="bmDraft">Carry on with "${esc(draft.name)}"</button>` : ""}
        <button type="button" class="btn ghost" id="bmMcStart">⛏ Import a Minecraft build</button>
        <p class="muted small">A Litematica <b>.litematic</b>, a Create mod <b>.nbt</b> schematic or a WorldEdit <b>.schem</b> becomes a room you can walk around in.</p>
      </section>
      <section class="bm-lists"><h3>Building now</h3><div id="bmLive" class="bm-list"><p class="muted">Looking…</p></div>
        <h3>Saved rooms</h3><div id="bmRooms" class="bm-list"><p class="muted">Looking…</p></div></section>
    </div>` });
  const el = p.el;
  let size = [16, 16], theme = "lounge";
  el.querySelector("#bmSize").addEventListener("click", e => { const b = e.target.closest("[data-s]"); if (!b) return; size = b.dataset.s.split(",").map(Number); el.querySelectorAll("#bmSize .chip").forEach(c => c.classList.toggle("on", c === b)); });
  el.querySelector("#bmTheme").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return; theme = b.dataset.t; el.querySelectorAll(".bm-theme").forEach(c => c.classList.toggle("on", c === b)); });
  el.querySelector("#bmGo").onclick = () => { const name = el.querySelector("#bmName").value.trim() || el.querySelector("#bmName").placeholder; p.close(); start({ name, size, theme }); };
  el.querySelector("#bmEdit")?.addEventListener("click", () => { p.close(); start({ edit: here.id }); });
  el.querySelector("#bmDraft")?.addEventListener("click", () => { p.close(); start({ draft: draft.id }); });
  el.querySelector("#bmMcStart").onclick = () => pickSchematic(file => {
    p.close();
    B.pendingImport = file;
    start({ name: file.name.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "Minecraft build", size: [24, 24], theme: "grass" });
  });
  try {
    const d = await serverList();
    const live = d.live || [];
    el.querySelector("#bmLive").innerHTML = live.length ? live.map(s => `<div class="bm-row"><div><b>${esc(s.name)}</b><small>${esc((s.builders || []).join(", ") || "")} · ${s.people} building</small></div>
      <button type="button" class="btn primary sm" data-join="${esc(s.code)}">Join</button></div>`).join("") : `<p class="muted">Nobody is building right now.</p>`;
    const rooms = d.rooms || [];
    el.querySelector("#bmRooms").innerHTML = rooms.length ? rooms.map(r => `<div class="bm-row"><div><b>${esc(r.name)}</b><small>by ${esc(r.author || "someone")} · ${r.items} things · ${r.size?.[0]}×${r.size?.[1]} m</small></div>
      <span><button type="button" class="btn ghost sm" data-visit="${esc(r.id)}">Visit</button> <button type="button" class="btn ghost sm" data-edit="${esc(r.id)}">Edit</button></span></div>`).join("")
      : `<p class="muted">No saved rooms yet. Build the first one!</p>`;
    H.addAreas(rooms);
    el.addEventListener("click", e => {
      const j = e.target.closest("[data-join]"), v = e.target.closest("[data-visit]"), ed = e.target.closest("[data-edit]");
      if (j) { p.close(); join(j.dataset.join); }
      if (v) { p.close(); H.enter(v.dataset.visit); }
      if (ed) { p.close(); start({ edit: ed.dataset.edit }); }
    });
  } catch (e) {
    el.querySelector("#bmLive").innerHTML = el.querySelector("#bmRooms").innerHTML = `<p class="muted">${esc(e.message)} Build mode needs the games server.</p>`;
    el.querySelector("#bmGo").disabled = true;
  }
}

// ---- Joining a build session ---------------------------------------------------------------------------------------
function openSocket(first) {
  if (!window.io) { H.toast("Build mode needs the games server, and it couldn't load."); return; }
  const s = B.socket = Live.connect();
  const hello = () => ({ playerId: H.me().id, name: H.me().name || "Builder" });
  s.on("connect", () => {
    if (B.code) s.emit("join", { ...hello(), room: B.code }, r => { if (r?.error) { H.toast(r.error, 5000); end(); } });
    else first(s, hello());
  });
  s.on("state", onState);
  s.on("live", onLive);
  s.on("disconnect", () => { if (!B.ending) status("Reconnecting…"); });
  s.on("connect_error", () => { if (!B.code) { H.toast("The games server is offline, so build mode can't start."); end(); } });
}

function start(options) {
  if (B.code || B.socket) end();
  H.toast("Setting up the build…");
  openSocket((s, hello) => s.emit("create", { ...hello, game: "hangoutbuild", options }, r => {
    if (!r || r.error) { H.toast(r?.error || "Couldn't start a build.", 5000); end(); return; }
    B.code = r.room;
  }));
}

function join(code) {
  if (B.code || B.socket) end();
  B.code = code;
  openSocket(() => {});
}

async function onState(v) {
  if (v.game !== "hangoutbuild") return;
  B.code = v.room;
  B.view = v;
  B.players = v.players || [];
  B.holds = v.holds || {};
  const d = v.draft;
  store.set("ace-hangout-draft", JSON.stringify({ id: d.draftId, name: d.name }));
  if (!B.joined) {
    B.joined = true;
    B.area = "build-" + v.room.toLowerCase();
    B.meta = { name: d.name, size: d.size, theme: d.theme, spawn: d.spawn, base: d.base };
    B.items = new Map(d.items.map(i => [i.id, i]));
    B.savedAt = v.saved?.at || 0;
    H.addAreas([{ id: B.area, name: "Building: " + d.name, file: "_data.js", data: { ...d, building: true } }]);
    await H.reload(B.area, { ...d, building: true });          // clears any old copy of this area
    if (H.area !== B.area) await H.enter(B.area);
    showBar();
    announce(v.players.filter(p => p.online).length <= 1);
    if (B.pendingImport) { const f = B.pendingImport; B.pendingImport = null; B.cat = "import"; drawBar(); importSchematic(f, true); }
    return;
  }
  // A whole new copy (after an undo, a clear, or someone joining): bring the room in line with it.
  const meta = { name: d.name, size: d.size, theme: d.theme, spawn: d.spawn, base: d.base };
  if (JSON.stringify(meta) !== JSON.stringify(B.meta)) applyMeta(meta);
  const want = new Map(d.items.map(i => [i.id, i]));
  for (const id of [...B.items.keys()]) if (!want.has(id)) applyDel([id]);
  for (const [id, item] of want) if (JSON.stringify(B.items.get(id)) !== JSON.stringify(item)) applyPut(item);
  if (v.saved && v.saved.at !== B.savedAt) { B.savedAt = v.saved.at; onSaved(v.saved); }
  drawBar();
}

function onLive(d) {
  if (!d || !B.joined) return;
  if (d.k === "put") applyPut(d.item);
  else if (d.k === "putmany") d.items.forEach(applyPut);
  else if (d.k === "del") applyDel(d.ids);
  else if (d.k === "meta") applyMeta({ ...B.meta, ...d });
  else if (d.k === "drag") {
    B.holds[d.id] = d.by;
    const rec = reg()?.items.get(d.id), item = B.items.get(d.id);
    if (rec && item && !B.grab?.ids.includes(d.id)) place(rec, { ...item, x: d.x, y: d.y, z: d.z, rot: d.rot }, { building: true });
  } else if (d.k === "free") {
    delete B.holds[d.id];
    const rec = reg()?.items.get(d.id), item = B.items.get(d.id);
    if (rec && item) place(rec, item, { building: true });
  } else if (d.k === "ghost") friendGhost(d.by, d.g);
  if (["put", "putmany", "del", "meta"].includes(d.k)) drawBar();
}

// ---- Changing the room ----------------------------------------------------------------------------------------------
function applyPut(item) {
  B.items.set(item.id, item);
  const g = reg();
  if (!g) return;
  const old = g.items.get(item.id);
  if (old) removeItem(old, R());
  const rec = buildItem(g.kit, item, { areaId: B.area, building: true });
  g.items.set(item.id, rec);
  const h = B.helpers.get(item.id);
  if (h) { H.scene.remove(h); h.geometry.dispose(); B.helpers.delete(item.id); drawHelpers(); }
  if (B.grab?.ids.includes(item.id)) B.grab = null;     // someone else changed it under us: let go
  if (B.sel === item.id || B.picked.has(item.id)) { drawHelpers(); if (B.sel === item.id) drawSide(); }
}
function applyDel(ids) {
  const g = reg();
  for (const id of ids) {
    B.items.delete(id);
    const rec = g?.items.get(id);
    if (rec) { removeItem(rec, R()); g.items.delete(id); }
    B.picked.delete(id);
    if (B.sel === id) select(null);
    if (B.grab?.ids.includes(id)) B.grab = null;
  }
}
function applyMeta(m) {
  const g = reg();
  const shellChanged = !B.meta || m.theme !== B.meta.theme || String(m.size) !== String(B.meta.size);
  B.meta = { name: m.name, size: m.size, theme: m.theme, spawn: m.spawn, base: m.base ?? B.meta?.base };
  const a = H.areas().find(x => x.id === B.area);
  if (a) a.name = "Building: " + m.name;
  if (H.area === B.area) $("areaName").textContent = "Building: " + m.name;
  if (!g) return;
  if (shellChanged) {
    removeItem(g.shell, R());
    g.shell = buildShell(g.kit, { size: m.size, theme: m.theme, items: [...B.items.values()] }, true);
    roofless();
    const sky = R()?.sky;
    if (sky) { H.scene.background = new THREE.Color(sky.color); H.scene.fog = sky.fog ? new THREE.Fog(sky.color, sky.fog[0], sky.fog[1]) : null; }
  }
  const room = R();
  if (room && room.spawns[0]) Object.assign(room.spawns[0], { x: m.spawn.x, z: m.spawn.z, facing: m.spawn.facing });
  drawSpawn();
}

function commit(item) { commitMany([item]); }
/** Put one or more changed things in the room and tell everyone. Several go as one edit, so one undo puts them all back. */
function commitMany(items) {
  if (!items.length) return;
  items.forEach(applyPut);
  send(items.length === 1 ? { k: "put", item: items[0] } : { k: "putmany", items });
  if (B.view) B.view.canRedo = false;               // a new edit ends what you could redo
  drawBar();
}
function remove(ids) { applyDel(ids); send({ k: "del", ids }); if (B.view) B.view.canRedo = false; drawBar(); }
function setMeta(m) { applyMeta({ ...B.meta, ...m }); send({ k: "meta", ...m }); if (B.view) B.view.canRedo = false; drawBar(); drawGrid(); }

// ---- Ghosts: what you (and friends) are about to place ---------------------------------------------------------------
function ghostOf(item, tint) {
  const g = reg();
  if (!g) return null;
  const rec = buildItem(g.kit, { ...item, id: "ghost" + Math.random().toString(36).slice(2, 8) }, { areaId: B.area, building: true });
  removeItem(rec, R());                               // not part of the room: no collision, no doors
  rec.group.traverse(o => {
    if (o.isLight) { o.visible = false; o.intensity = 0; }
    if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.45; o.material.depthWrite = false; if (tint && o.material.color) o.material.color.lerp(new THREE.Color(tint), 0.35); o.castShadow = false; }
  });
  g.kit.root.add(rec.group);
  return rec;
}
function dropGhost(rec) { if (rec) { rec.group.parent?.remove(rec.group); rec.group.traverse(o => { if (o.isMesh) o.material.dispose(); }); } }
function friendGhost(pid, item) {
  const old = B.friendGhosts.get(pid);
  if (!item) { if (old) { dropGhost(old.rec); B.friendGhosts.delete(pid); } return; }
  if (!old || old.kind !== item.kind || JSON.stringify(old.props) !== JSON.stringify(item.props || {})) {
    if (old) dropGhost(old.rec);
    const rec = ghostOf(item, "#ffd43b");
    if (!rec) return;
    B.friendGhosts.set(pid, { rec, kind: item.kind, props: item.props || {} });
  }
  place(B.friendGhosts.get(pid).rec, item, { building: true });
}

function setTool(kind) {
  dropGhost(B.ghost); B.ghost = null;
  if (B.grab) cancelGrab();
  B.tool = kind;
  if (kind) {
    select(null);
    const def = CATALOG[kind];
    B.rot = def.wall ? Math.round(B.rot / (Math.PI / 2)) * (Math.PI / 2) : B.rot;
    B.ghost = ghostOf({ type: def.type, kind, props: B.last[kind] || {}, x: 0, z: 0, rot: B.rot });
  } else send({ k: "ghost", g: null });
  document.body.classList.toggle("bm-placing", !!kind);
  drawGrid(); drawBar();
}

// ---- Pointing at the floor (and at walls and table tops) --------------------------------------------------------------
const ray = new THREE.Raycaster();
const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
const nrm = new THREE.Vector3();
const snapTo = v => Math.round(v / step()) * step();
function pointer(e) { return new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); }
const clampIn = (x, z) => { const [w, d] = B.meta.size; return { x: Math.max(-w / 2, Math.min(w / 2, r2(x))), z: Math.max(-d / 2, Math.min(d / 2, r2(z))) }; };
function floorAt(p) {
  ray.setFromCamera(p, H.camera);
  if (!ray.ray.intersectPlane(floor, hit)) return null;
  return clampIn(snapTo(hit.x), snapTo(hit.z));
}
function itemAt(p) {
  const g = reg();
  if (!g) return null;
  ray.setFromCamera(p, H.camera);
  const groups = [...g.items.values()].map(r => r.group);
  const h = ray.intersectObjects(groups, true).find(x => x.object.visible && x.object.userData.itemId);
  return h ? h.object.userData.itemId : null;
}

// Things that hang on a wall: pointed at a wall (the room's own or a built one) they stick flat to it, facing out.
const MOUNT = new Set(["poster", "banner", "neon", "neonstrip", "door"]);
// Things that can sit on top of other things (a lamp on a table, a trophy on a shelf, a cabinet on a stage).
const STACKS = new Set(["furniture", "deco", "light", "cabinet"]);
/**
 * Where something of this kind would go if dropped where the pointer is: { x, z, y, rot?, on? }.
 * Like Roblox Studio's surface snapping: the first surface under the pointer wins. A top face lifts the thing onto
 * it, a wall face turns a wall-hung thing to face out from it. Anything else lands on the floor grid.
 * skip: item ids to look through (the things being moved).
 */
function aimAt(p, kind, skip) {
  const base = floorAt(p);                            // null when pointing above the horizon (high on a wall)
  const def = CATALOG[kind], g = reg();
  const flat = base && { ...base, y: 0 };
  if (!def || !g) return flat;
  const mount = MOUNT.has(kind), stack = STACKS.has(def.type) && !mount;
  if (!mount && !stack) return flat;
  ray.setFromCamera(p, H.camera);
  const targets = [...g.items.values()].filter(r => !skip || !skip.has(r.id)).map(r => r.group);
  if (mount && g.shell) targets.push(g.shell.group);
  const first = ray.intersectObjects(targets, true).find(h => h.object.visible && h.face && !(h.object.material?.opacity < 0.15));
  if (!first) return flat;
  nrm.copy(first.face.normal).transformDirection(first.object.matrixWorld);
  const onId = first.object.userData.itemId, onItem = onId && B.items.get(onId);
  const onName = onItem ? CATALOG[onItem.kind]?.name : "the wall";
  if (mount && Math.abs(nrm.y) < 0.35) {
    // Flat against the wall, a hair in front of it, slid along it on the grid.
    const along = Math.abs(nrm.x) > Math.abs(nrm.z) ? "z" : "x";
    const pt = { x: first.point.x + nrm.x * 0.03, z: first.point.z + nrm.z * 0.03 };
    pt[along] = snapTo(pt[along]);
    return { ...clampIn(pt.x, pt.z), y: 0, rot: wrapRot(Math.atan2(nrm.x, nrm.z)), on: onName };
  }
  if (stack && nrm.y > 0.6 && first.point.y > 0.04 && first.point.y < 20) {
    return { ...clampIn(snapTo(first.point.x), snapTo(first.point.z)), y: r2(first.point.y), on: onName };
  }
  return flat;
}

const canvas = $("world");
let down = null;
canvas.addEventListener("pointermove", e => { if (B.joined) B.mouse = pointer(e); });
canvas.addEventListener("pointerdown", e => { if (B.joined) { B.mouse = pointer(e); down = { x: e.clientX, y: e.clientY, t: performance.now() }; } });
canvas.addEventListener("pointerup", e => {
  if (!B.joined || !down || H.area !== B.area) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t;
  down = null;
  if (moved > 7 || dt > 600) return;                  // that was looking around, not a click
  click(pointer(e), e);
});

function click(p, e = {}) {
  if (B.tool) {
    const at = aimAt(p, B.tool);
    if (!at) return;
    const def = CATALOG[B.tool];
    const item = { id: newId(), type: def.type, kind: B.tool, x: at.x, y: at.y || 0, z: at.z, rot: at.rot ?? wrapRot(B.rot) };
    const props = B.last[B.tool];
    if (props && Object.keys(props).length) item.props = { ...props };
    if (def.type === "cabinet" && !item.props) item.props = { ...def.props };
    commit(item);
    window.AceFX?.sound?.("tick");
    return;
  }
  if (B.grab) { dropGrab(); return; }
  const id = itemAt(p);
  if (e.altKey && id) { pickUp(id); return; }          // Alt+click: the eyedropper
  select(id, false, e.shiftKey || B.addMode);
}

// ---- Selecting, moving, turning, deleting ----------------------------------------------------------------------------
/** Select a thing. add: Shift+click style, add it to (or take it out of) the selection instead of starting afresh. */
function select(id, keepPanel, add) {
  id = id && B.items.has(id) ? id : null;
  if (add && id) {
    if (id === B.sel) { const rest = selIds().slice(1); B.sel = rest[0] || null; B.picked.delete(B.sel); }
    else if (B.picked.has(id)) B.picked.delete(id);
    else if (B.sel) B.picked.add(id);
    else B.sel = id;
  } else if (!add) {
    B.sel = id;
    B.picked.clear();
  }
  drawHelpers();
  if (!keepPanel || !B.sel) drawSide();
  drawBar();
}
function selectAll(kind) {
  const ids = [...B.items.values()].filter(i => !kind || i.kind === kind).map(i => i.id);
  if (!ids.length) return;
  B.sel = kind && B.sel && B.items.get(B.sel)?.kind === kind ? B.sel : ids[0];
  B.picked = new Set(ids.filter(id => id !== B.sel));
  drawHelpers(); drawSide(); drawBar();
}
/** The eyedropper: place more of this thing, with the same colours, size and turn. */
function pickUp(id) {
  const it = B.items.get(id);
  if (!it) return;
  if (it.kind === "mcbuild") { H.toast("Import another schematic to add another Minecraft build."); return; }
  B.last[it.kind] = { ...(it.props || {}) };
  B.rot = it.rot || 0;
  setTool(it.kind);
  H.toast(`Placing more ${CATALOG[it.kind]?.name || "things"} like that one. Esc to stop.`);
}

// Moving: every selected thing follows the pointer, keeping its place relative to the main pick (the pivot).
// R turns the whole group around the pivot, [ ] lift it. B.grab = { ids, base: {id: item before}, x, z, dy, drot }.
function startGrab() {
  const ids = selIds();
  if (!ids.length) return;
  const busy = ids.find(id => B.holds[id] && B.holds[id] !== H.me().id);
  if (busy) { H.toast(`${nameOf(B.holds[busy])} is moving that.`); return; }
  const base = {};
  for (const id of ids) base[id] = { ...B.items.get(id) };
  const pivot = base[ids[0]];
  B.grab = { ids, base, px: pivot.x, pz: pivot.z, x: pivot.x, z: pivot.z, dy: 0, drot: 0 };
  document.body.classList.add("bm-placing");
  drawGrid(); drawBar();
}
/** Where one moved thing is now, worked out from the grab. */
function grabbed(id) {
  const g = B.grab, b = g.base[id];
  const ox = b.x - g.px, oz = b.z - g.pz, c = Math.cos(g.drot), s = Math.sin(g.drot);
  const y = b.kind === "mcbuild" ? b.y + g.dy : Math.max(0, b.y + g.dy);
  return { ...B.items.get(id), x: r2(g.x + ox * c + oz * s), z: r2(g.z - ox * s + oz * c), y: Math.min(20, r2(y)), rot: wrapRot(b.rot + g.drot) };
}
function cancelGrab() {
  const g = B.grab;
  B.grab = null;
  document.body.classList.remove("bm-placing");
  drawGrid();
  if (!g) return;
  for (const id of g.ids) {
    const rec = reg()?.items.get(id);
    if (rec && B.items.has(id)) place(rec, B.items.get(id), { building: true });
    send({ k: "free", id });
  }
  drawBar();
}
function dropGrab() {
  const g = B.grab;
  if (!g) return;
  const items = g.ids.filter(id => B.items.has(id)).map(grabbed);
  B.grab = null;
  document.body.classList.remove("bm-placing");
  drawGrid();
  commitMany(items);
  for (const id of g.ids) send({ k: "free", id });
  window.AceFX?.sound?.("tick");
}
/** The turn step: a quarter turn for walls, an eighth for the rest, 15° with the grid off. */
function turnStep(kinds) { return !B.grid ? Math.PI / 12 : kinds.some(k => CATALOG[k]?.wall) ? Math.PI / 2 : Math.PI / 4; }
function turn(dir) {
  if (B.tool) { B.rot += dir * turnStep([B.tool]); return; }
  if (B.grab) { B.grab.drot += dir * turnStep(B.grab.ids.map(id => B.items.get(id)?.kind)); return; }
  const ids = selIds();
  if (!ids.length) return;
  const items = ids.map(id => B.items.get(id));
  const a = dir * turnStep(items.map(i => i.kind));
  // A group turns around its middle, like one piece; one thing just turns where it stands.
  const cx = items.reduce((t, i) => t + i.x, 0) / items.length, cz = items.reduce((t, i) => t + i.z, 0) / items.length;
  const c = Math.cos(a), s = Math.sin(a);
  commitMany(items.map(i => {
    const ox = i.x - cx, oz = i.z - cz;
    return { ...i, x: r2(cx + ox * c + oz * s), z: r2(cz - ox * s + oz * c), rot: wrapRot(i.rot + a) };
  }));
}
function raise(dir) {
  const mc = id => B.items.get(id)?.kind === "mcbuild";
  const st = id => (mc(id) ? propsOf(B.items.get(id)).scale || 1 : 0.25);
  if (B.grab) { B.grab.lift = (B.grab.lift || 0) + dir * st(B.grab.ids[0]); return; }
  commitMany(selIds().map(id => { const it = B.items.get(id); return { ...it, y: Math.max(mc(id) ? -250 : 0, Math.min(20, r2(it.y + dir * st(id)))) }; }));
}
/** Slide the selection one grid step (arrow keys), along whichever room axis is nearest the way the camera looks. */
function nudge(fwd, right, big) {
  const ids = selIds();
  if (!ids.length) return;
  const yaw = H.cam.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const ax = Math.abs(fx) > Math.abs(fz) ? [Math.sign(fx), 0] : [0, Math.sign(fz)];   // "forward", squared to an axis
  const rt = [-ax[1], ax[0]];                                                          // and "right" of it
  const d = (B.grid || 0.1) * (big ? 4 : 1);
  const dx = (ax[0] * fwd + rt[0] * right) * d, dz = (ax[1] * fwd + rt[1] * right) * d;
  commitMany(ids.map(id => { const it = B.items.get(id); return { ...it, ...clampIn(it.x + dx, it.z + dz) }; }));
}
/** A copy of things with fresh ids, moved by (dx, dz). */
const cloneItems = (items, dx, dz) => items.map(it => {
  const c = { ...it, id: newId(), x: r2(it.x + dx), z: r2(it.z + dz) };
  if (it.props) c.props = { ...it.props }; else delete c.props;
  return c;
});
function copySel() {
  const ids = selIds();
  if (!ids.length) return;
  const d = Math.max(1, B.grid);
  const copies = cloneItems(ids.map(id => B.items.get(id)), d, d);
  commitMany(copies);
  B.sel = copies[0].id; B.picked = new Set(copies.slice(1).map(c => c.id));
  drawHelpers(); drawSide();
  startGrab();
}
function delSel() { const ids = selIds(); if (ids.length) { select(null); remove(ids); } }

// The clipboard (Ctrl+C / Ctrl+V) lives in the browser, so things copied in one build can be pasted into another.
function copyToClip() {
  const ids = selIds();
  if (!ids.length) return false;
  const items = ids.map(id => B.items.get(id)), p = items[0];
  store.set("ace-hangout-clip", JSON.stringify(items.map(it => ({ ...it, x: r2(it.x - p.x), z: r2(it.z - p.z) }))));
  H.toast(ids.length === 1 ? `Copied the ${CATALOG[p.kind]?.name || "thing"}.` : `Copied ${ids.length} things.`);
  return true;
}
function pasteClip() {
  let list;
  try { list = JSON.parse(store.get("ace-hangout-clip") || "null"); } catch { list = null; }
  if (!Array.isArray(list) || !list.length) { H.toast("Nothing copied yet. Select something and press Ctrl+C."); return; }
  const at = (B.mouse && floorAt(B.mouse)) || clampIn(H.player.x, H.player.z);
  const room = (B.view?.limits?.items || 900) - B.items.size;
  if (room <= 0) { H.toast("This room is full."); return; }
  const copies = cloneItems(list.slice(0, Math.min(200, room)), at.x, at.z).filter(i => CATALOG[i.kind]);
  commitMany(copies);
  B.sel = copies[0].id; B.picked = new Set(copies.slice(1).map(c => c.id));
  drawHelpers(); drawSide();
  startGrab();
}

// Every frame: ghosts and moving things follow the pointer, boxes follow what they outline.
let lastSend = 0, lastPos = 0;
H.on("frame", (dt, t) => {
  if (!B.joined || H.area !== B.area) return;
  if (mobile && !B.mouse) B.mouse = new THREE.Vector2(0, -0.1);
  const now = performance.now();
  B.aim = null;
  if (B.tool && B.ghost && B.mouse) {
    const at = aimAt(B.mouse, B.tool);
    if (at) {
      const g = { type: CATALOG[B.tool].type, kind: B.tool, x: at.x, y: at.y || 0, z: at.z, rot: at.rot ?? B.rot, props: B.last[B.tool] };
      place(B.ghost, g, { building: true });
      B.aim = { ...g, on: at.on };
      if (now - lastSend > 120) { lastSend = now; send({ k: "ghost", g: { ...g, rot: wrapRot(g.rot) } }); }
    }
  }
  if (B.grab && B.mouse) {
    const g = B.grab, one = g.ids.length === 1 ? B.items.get(g.ids[0]) : null;
    // One thing on its own can be set on a table top or hung on a wall, like when placing it.
    const at = one ? aimAt(B.mouse, one.kind, new Set(g.ids)) : floorAt(B.mouse);
    if (at) {
      g.x = at.x; g.z = at.z;
      // Lifted with [ ]: on top of whatever surface it's over (one thing), or from where the group started.
      g.dy = one && one.kind !== "mcbuild" && at.y != null ? at.y - g.base[one.id].y + (g.lift || 0) : g.lift || 0;
      if (one && at.rot != null) g.drot = at.rot - g.base[one.id].rot;
    }
    const many = g.ids.length <= 12;                  // a big group only shows its pivot moving to the others
    g.ids.forEach((id, i) => {
      const rec = reg()?.items.get(id);
      if (!rec || !B.items.has(id)) return;
      const it = grabbed(id);
      place(rec, it, { building: true });
      if (i === 0) B.aim = { ...it, on: at?.on };
      if ((many || i === 0) && now - lastSend > 90) send({ k: "drag", id, x: it.x, y: it.y, z: it.z, rot: it.rot });
    });
    if (now - lastSend > 90) lastSend = now;
  }
  if (now - lastPos > 100) { lastPos = now; drawPos(); }
  for (const h of B.helpers.values()) h.update();
  if (spawnMark) spawnMark.children[0].material.opacity = 0.55 + Math.sin(t * 3) * 0.2;
});

/** The little readout over the build bar: where the thing is, how it's turned, what it's sitting on. */
function drawPos() {
  const el = $("bmPos");
  if (!el) return;
  const a = B.aim || (B.sel && !B.grab ? B.items.get(B.sel) : null);
  if (!a) { el.hidden = true; return; }
  const n = selIds().length;
  const deg = Math.round(((a.rot || 0) * 180 / Math.PI) % 360);
  el.hidden = false;
  el.textContent = `x ${a.x.toFixed(2)}  z ${a.z.toFixed(2)}${a.y ? `  ↑ ${a.y.toFixed(2)} m` : ""}  ·  ${deg}°` +
    (a.on ? `  ·  on ${a.on}` : "") + (n > 1 && !B.tool ? `  ·  ${n} selected` : "");
}

const helperMat = color => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true });
function drawHelpers() {
  const want = new Map();
  selIds().forEach((id, i) => want.set(id, i ? "#8ce99a" : "#40c057"));
  for (const [id, pid] of Object.entries(B.holds)) if (pid !== H.me().id) want.set(id, "#ffa94d");
  for (const [id, h] of B.helpers) if (!want.has(id) || h.userData.color !== want.get(id)) { H.scene.remove(h); h.geometry.dispose(); B.helpers.delete(id); }
  const g = reg();
  for (const [id, color] of want) {
    if (B.helpers.has(id)) continue;
    const rec = g?.items.get(id);
    if (!rec) continue;
    const h = new THREE.BoxHelper(rec.group, color);
    h.material = helperMat(color);
    h.renderOrder = 10;
    h.userData.color = color;
    H.scene.add(h);
    B.helpers.set(id, h);
  }
}

// The floor grid: drawn while placing or moving, with lines where things snap to. Coarser on huge rooms so it
// never draws more than about 300 lines each way.
let gridLines = null;
function drawGrid() {
  const want = B.joined && H.area === B.area && B.grid && (B.tool || B.grab) ? `${B.meta.size}|${B.grid}` : "";
  if (gridLines && gridLines.userData.key === want) return;
  if (gridLines) { H.scene.remove(gridLines); gridLines.geometry.dispose(); gridLines.material.dispose(); gridLines = null; }
  if (!want) return;
  const [w, d] = B.meta.size, s = B.grid * Math.max(1, Math.ceil(Math.max(w, d) / B.grid / 300));
  const pts = [];
  for (let x = Math.ceil(-w / 2 / s) * s; x <= w / 2 + 1e-6; x += s) pts.push(x, 0, -d / 2, x, 0, d / 2);
  for (let z = Math.ceil(-d / 2 / s) * s; z <= d / 2 + 1e-6; z += s) pts.push(-w / 2, 0, z, w / 2, 0, z);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  gridLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.16, depthWrite: false }));
  gridLines.position.y = 0.02;
  gridLines.renderOrder = 2;
  gridLines.userData.key = want;
  H.scene.add(gridLines);
}
setInterval(() => { if (B.joined) drawHelpers(); }, 500);

let spawnMark = null;
function drawSpawn() {
  const g = reg();
  if (spawnMark) { spawnMark.parent?.remove(spawnMark); spawnMark = null; }
  if (!g || !B.meta) return;
  const m = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: "#40c057", transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 32), mat);
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 3), mat);
  arrow.rotation.x = Math.PI / 2; arrow.position.set(0, 0.05, 0.8);
  m.add(ring, arrow);
  m.position.set(B.meta.spawn.x, 0, B.meta.spawn.z);
  m.rotation.y = B.meta.spawn.facing;
  m.name = "spawn-marker";
  g.kit.root.add(m);
  spawnMark = m;
}

// ---- Keys ---------------------------------------------------------------------------------------------------------------
// Studio-style shortcuts. Ctrl+Z / Ctrl+Y undo and redo, Ctrl+C / Ctrl+V copy and paste (even between builds),
// Ctrl+D duplicate, Ctrl+A select everything, arrows slide the selection a grid step (Shift: four steps).
const typing = () => { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable); };
const building = () => B.joined && H.area === B.area && !typing() && !document.querySelector(".panel-wrap");
const ARROWS = { arrowup: [1, 0], arrowdown: [-1, 0], arrowleft: [0, -1], arrowright: [0, 1] };
// Arrows normally turn the camera (main.js). While something is selected they move it instead, so this listener runs
// first (capture) and stops the Hangout's own one. Same for Shift (below).
addEventListener("keydown", e => {
  // Shift is shift lock in the Hangout, but here it's for Shift+click, Shift+R and Shift+arrows. Shift lock hides the
  // pointer you build with anyway, so the Hangout doesn't see Shift while you're building.
  if (e.key === "Shift" && building()) { e.stopImmediatePropagation(); return; }
  const a = ARROWS[e.key.toLowerCase()];
  if (!a || !building() || !B.sel || B.tool || B.grab || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault(); e.stopImmediatePropagation();
  nudge(a[0], a[1], e.shiftKey);
}, true);
addEventListener("keydown", e => {
  if (!building()) return;
  const k = e.key.toLowerCase();
  if (k === "escape") { if (B.tool) setTool(null); else if (B.grab) cancelGrab(); else select(null); return; }
  if (e.key === "?") { helpPanel(); return; }
  if (e.ctrlKey || e.metaKey) {
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
    else if (k === "c" && B.sel) { e.preventDefault(); copyToClip(); }
    else if (k === "v") { e.preventDefault(); pasteClip(); }
    else if (k === "d" && B.sel) { e.preventDefault(); copySel(); }
    else if (k === "a") { e.preventDefault(); setTool(null); selectAll(); }
    return;
  }
  if (e.altKey) return;
  if (k === "r") turn(e.shiftKey ? -1 : 1);
  else if (k === "q") turn(-1);
  else if (k === "g") B.grab ? dropGrab() : startGrab();
  else if (k === "x" || k === "delete" || k === "backspace") { e.preventDefault(); delSel(); }
  else if (k === "c" && B.sel) copySel();
  else if (k === "pageup" || k === "]") raise(1);
  else if (k === "pagedown" || k === "[") raise(-1);
  else if (k === "b") toggleBar();
  else if (k === "v") overview();
  else if (k === "tab") { e.preventDefault(); B.find = ""; const i = TYPES.findIndex(([t]) => t === B.cat); B.cat = TYPES[(i + (e.shiftKey ? TYPES.length - 1 : 1)) % TYPES.length][0]; drawBar(); }
});

// ---- The build bar and side panel -----------------------------------------------------------------------------------------
const bar = document.createElement("div");
bar.className = "bm";
bar.hidden = true;
bar.innerHTML = `
  <div class="bm-head">
    <div class="bm-title"><b id="bmTitle"></b><small id="bmStatus"></small></div>
    <button type="button" class="bm-btn" id="bmUndo" title="Undo (Ctrl+Z)">↶ Undo</button>
    <button type="button" class="bm-btn" id="bmRedo" title="Redo (Ctrl+Y)">↷</button>
    <button type="button" class="bm-btn" id="bmView" title="Look down on the room (V)">Overview</button>
    <button type="button" class="bm-btn" id="bmSnap" title="Grid size: click to change">Grid</button>
    <button type="button" class="bm-btn" id="bmRoomBtn" title="Room settings">Room</button>
    <button type="button" class="bm-btn" id="bmHelp" title="Every shortcut">?</button>
    <button type="button" class="bm-btn primary" id="bmSave" title="Save as a Hangout room">Save</button>
    <button type="button" class="bm-btn" id="bmHide" title="Hide the menu (B)">▾</button>
  </div>
  <div class="bm-catrow"><div class="bm-cats" id="bmCats"></div>
    <input id="bmFind" class="bm-find" type="search" placeholder="Find…" maxlength="30" aria-label="Find something to place"></div>
  <div class="bm-items" id="bmItems"></div>
  <p class="bm-hint" id="bmHint"></p>
  <div class="bm-pos" id="bmPos" hidden></div>`;
document.body.appendChild(bar);
const side = document.createElement("aside");
side.className = "bm-side";
side.hidden = true;
document.body.appendChild(side);
const mini = document.createElement("button");
mini.type = "button"; mini.className = "bm-mini"; mini.hidden = true; mini.innerHTML = HAMMER + "<span>Build</span>";
mini.onclick = () => toggleBar(true);
document.body.appendChild(mini);

bar.querySelector("#bmUndo").onclick = undo;
bar.querySelector("#bmRedo").onclick = redo;
bar.querySelector("#bmHelp").onclick = () => helpPanel();
// The search box looks through every group at once; Esc empties it, Enter picks the first match.
const findBox = bar.querySelector("#bmFind");
findBox.addEventListener("input", () => { B.find = findBox.value.trim().toLowerCase(); drawBar(); });
findBox.addEventListener("keydown", e => {
  if (e.key === "Escape" || e.key === "Enter") e.stopPropagation();     // not the Hangout's Esc or open-chat on Enter
  if (e.key === "Escape") { findBox.value = B.find = ""; findBox.blur(); drawBar(); }
  if (e.key === "Enter") { const first = $("bmItems").querySelector("[data-kind]"); if (first) { setTool(first.dataset.kind); findBox.blur(); } }
});
bar.querySelector("#bmView").onclick = () => overview();
bar.querySelector("#bmSnap").onclick = () => {
  B.grid = GRID_STEPS[(GRID_STEPS.indexOf(B.grid) + 1) % GRID_STEPS.length];
  store.set("ace-hangout-grid", String(B.grid));
  drawGrid(); drawBar();
};
bar.querySelector("#bmRoomBtn").onclick = () => { select(null); setTool(null); drawSide(true); };
bar.querySelector("#bmSave").onclick = () => saveDialog();
bar.querySelector("#bmHide").onclick = () => toggleBar(false);
bar.querySelector("#bmCats").addEventListener("click", e => { const b = e.target.closest("[data-cat]"); if (b) { B.cat = b.dataset.cat; B.find = findBox.value = ""; drawBar(); } });
bar.querySelector("#bmItems").addEventListener("click", e => { const b = e.target.closest("[data-kind]"); if (b) setTool(B.tool === b.dataset.kind ? null : b.dataset.kind); });

// A builder's view: no ceiling while building, and the camera can go up high to look down on the room.
let over = null;
function roofless() { const room = R(); if (room?.bounds) room.bounds.h = 300; }
function overview(force) {
  const on = force ?? !over;
  if (on && !over) { over = { want: H.cam.want, pitch: H.cam.pitch }; H.cam.want = 11; H.cam.pitch = 1.25; }
  else if (!on && over) { H.cam.want = over.want; H.cam.pitch = over.pitch; over = null; }
  $("bmView")?.classList.toggle("on", !!over);
}

function showBar() {
  roofless();
  document.body.classList.add("building");
  bar.hidden = false; mini.hidden = true;
  hammer.classList.add("on");
  drawBar(); drawSide(); drawSpawn();
  makeThumbs();
}
function toggleBar(force) {
  if (!B.joined) return;
  const show = force ?? bar.hidden;
  bar.hidden = !show; mini.hidden = show;
  side.hidden = !show || side.dataset.empty === "1";
  if (!show) setTool(null);
}

function status(text) { const s = $("bmStatus"); if (s) s.textContent = text; }
function drawBar() {
  if (!B.joined) return;
  $("bmTitle").textContent = B.meta.name;
  const online = B.players.filter(p => p.online);
  status(`${B.items.size} things · ${online.length === 1 ? "just you" : online.map(p => p.name).join(", ")} · code ${B.code}`);
  $("bmSnap").classList.toggle("on", !!B.grid);
  $("bmSnap").textContent = B.grid ? `Grid ${B.grid} m` : "Grid off";
  $("bmUndo").disabled = !B.view?.canUndo && !B.items.size;
  $("bmRedo").disabled = !B.view?.canRedo;
  $("bmCats").innerHTML = TYPES.map(([t, label]) => `<button type="button" class="bm-cat ${t === B.cat && !B.find ? "on" : ""}" data-cat="${t}">${label}</button>`).join("");
  const shown = B.find ? Object.values(CATALOG).filter(c => c.kind !== "mcbuild" && (c.name.toLowerCase().includes(B.find) || c.type.includes(B.find)))
    : Object.values(CATALOG).filter(c => c.type === B.cat);
  if (B.cat === "import" && !B.find) drawImport();
  else if (!shown.length) $("bmItems").innerHTML = `<p class="muted bm-none">Nothing called "${esc(B.find)}".</p>`;
  else $("bmItems").innerHTML = shown.map(c =>
    `<button type="button" class="bm-item ${B.tool === c.kind ? "on" : ""}" data-kind="${c.kind}" title="${esc(c.name)}">
      ${B.thumbs[c.kind] ? `<img src="${B.thumbs[c.kind]}" alt="">` : `<span class="ic">${c.icon}</span>`}<small>${esc(c.name)}</small></button>`).join("");
  const n = selIds().length;
  $("bmHint").innerHTML = B.tool ? (mobile ? `Tap the floor to place. <b>↻</b> turns it.` : `<b>Click</b> to place · <b>R</b> turn · point at a table top or a wall to put it there · <b>Esc</b> stop`)
    : B.grab ? (mobile ? `Tap where it should go.` : `<b>Click</b> to drop ${n > 1 ? `all ${n}` : "it"} · <b>R</b> turn · <b>[ ]</b> up/down · <b>Esc</b> cancel`)
    : B.sel ? (mobile ? `Use the buttons on the right.` : `<b>G</b> move · <b>arrows</b> nudge · <b>R</b> turn · <b>C</b> copy · <b>X</b> delete · <b>Shift+click</b> select more · <b>Alt+click</b> place more like it`)
    : (mobile ? `Pick something above, or tap a thing to change it.` : `Pick something to place, or click a thing to change it. <b>Shift+click</b> several · <b>Ctrl+V</b> paste · <b>?</b> all keys`);
  if (mobile && (B.tool || B.grab)) $("bmHint").innerHTML += ` <button type="button" class="bm-btn" id="bmTurn">↻</button> <button type="button" class="bm-btn" id="bmStop">Done</button>`;
  $("bmTurn")?.addEventListener("click", () => turn(1));
  $("bmStop")?.addEventListener("click", () => { if (B.tool) setTool(null); else cancelGrab(); });
}

async function gameList() {
  if (B.games) return B.games;
  try {
    const html = await fetch("../index.html", { cache: "no-cache" }).then(r => r.text());
    const out = [];
    const re = /<a class="game" href="([^"/]+)\/?"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = re.exec(html))) {
      const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(m[2]);
      const name = h2 ? h2[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim() : m[1];
      if (m[1] !== "hangout") out.push({ id: m[1], name });
    }
    B.games = out;
  } catch { B.games = [{ id: "trivia", name: "Trivia" }, { id: "poker", name: "Poker" }]; }
  return B.games;
}

async function drawSide(roomPanel) {
  if (!B.joined) return;
  const it = B.sel && B.items.get(B.sel);
  if (!it && !roomPanel) { side.hidden = true; side.dataset.empty = "1"; return; }
  side.dataset.empty = "0";
  side.hidden = bar.hidden;
  if (!it) {
    const [w, d] = B.meta.size;
    side.innerHTML = `<header><h3>Room</h3><button type="button" class="x" id="bsClose">✕</button></header>
      <label class="bm-f"><span>Name</span><input id="bsName" maxlength="40" value="${esc(B.meta.name)}"></label>
      <label class="bm-f"><span>Width <b id="bsWv">${w} m</b></span><input type="range" id="bsW" min="6" max="${maxSize()}" step="1" value="${w}"></label>
      <label class="bm-f"><span>Depth <b id="bsDv">${d} m</b></span><input type="range" id="bsD" min="6" max="${maxSize()}" step="1" value="${d}"></label>
      <div class="bm-f"><span>Style</span><div class="bm-themes small">${Object.entries(THEMES).map(([k, t]) =>
        `<button type="button" class="bm-theme ${k === B.meta.theme ? "on" : ""}" data-t="${k}" style="--f:${t.floor};--w:${t.wall};--t:${t.trim}"><i></i>${esc(t.name)}</button>`).join("")}</div></div>
      <button type="button" class="btn ghost" id="bsSpawn">Set the arrival point where I'm standing</button>
      <button type="button" class="btn ghost" id="bsInvite">Invite people in the Hangout</button>
      <button type="button" class="btn ghost danger" id="bsClear">Clear everything</button>
      <button type="button" class="btn ghost" id="bsLeave">Stop building</button>
      ${B.meta.base ? `<p class="muted small">Editing the saved room <b>${esc(B.meta.base)}</b>. Saving updates it for everyone.</p>` : ""}`;
    side.querySelector("#bsClose").onclick = () => { side.hidden = true; side.dataset.empty = "1"; };
    side.querySelector("#bsName").onchange = e => setMeta({ name: e.target.value.trim() || B.meta.name });
    for (const [id, i] of [["bsW", 0], ["bsD", 1]]) {
      const inp = side.querySelector("#" + id);
      inp.oninput = () => { side.querySelector("#" + id + "v").textContent = inp.value + " m"; };
      inp.onchange = () => { const size = [...B.meta.size]; size[i] = Number(inp.value); setMeta({ size }); };
    }
    side.querySelector(".bm-themes").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (b) { setMeta({ theme: b.dataset.t }); drawSide(true); } });
    side.querySelector("#bsSpawn").onclick = () => { const p = H.player; setMeta({ spawn: { x: r2(p.x), z: r2(p.z), facing: r2(((p.f % TAU) + TAU) % TAU) } }); H.toast("People will arrive here."); };
    side.querySelector("#bsInvite").onclick = () => announce(true);
    side.querySelector("#bsClear").onclick = e => { if (confirmTwice(e.currentTarget, "Tap again to clear the room")) B.socket.emit("action", { type: "clear" }, r => r?.error && H.toast(r.error)); };
    side.querySelector("#bsLeave").onclick = () => leave();
    return;
  }
  const ids = selIds();
  const TOOLS = `<div class="bm-tools">
      <button type="button" class="bm-btn" data-a="move" title="Move (G)">✥ Move</button>
      <button type="button" class="bm-btn" data-a="left" title="Turn left (Q)">↺</button>
      <button type="button" class="bm-btn" data-a="right" title="Turn right (R)">↻</button>
      <button type="button" class="bm-btn" data-a="up" title="Raise (])">▲</button>
      <button type="button" class="bm-btn" data-a="down" title="Lower ([)">▼</button>
      <button type="button" class="bm-btn" data-a="copy" title="Copy (C or Ctrl+D)">⧉ Copy</button>
      <button type="button" class="bm-btn danger" data-a="del" title="Delete (X)">🗑 Delete</button>
    </div>
    <div class="bm-tools wide">
      ${it.kind !== "mcbuild" && ids.length === 1 ? `<button type="button" class="bm-btn" data-a="more" title="Alt+click: place more like this one">＋ More like this</button>` : ""}
      <button type="button" class="bm-btn" data-a="same" title="Select every ${esc(CATALOG[it.kind]?.name || "thing")} in the room">Select all like this</button>
      ${mobile ? `<button type="button" class="bm-btn ${B.addMode ? "on" : ""}" data-a="add" title="Taps add to the selection">Select more</button>` : ""}
    </div>`;
  const wireTools = () => side.querySelectorAll(".bm-tools").forEach(t => t.addEventListener("click", e => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    ({ move: startGrab, left: () => turn(-1), right: () => turn(1), up: () => raise(1), down: () => raise(-1), copy: copySel, del: delSel,
      more: () => pickUp(B.sel), same: () => selectAll(B.items.get(B.sel)?.kind), add: () => { B.addMode = !B.addMode; drawSide(); } })[a]?.();
  }));
  if (ids.length > 1) {
    // A group: the same tools work on all of them at once. Settings stay per thing (click one on its own to change it).
    const kinds = {};
    for (const id of ids) { const k = B.items.get(id).kind; kinds[k] = (kinds[k] || 0) + 1; }
    side.innerHTML = `<header><h3>${ids.length} things</h3><button type="button" class="x" id="bsClose">✕</button></header>
      ${TOOLS}
      <p class="muted small">${Object.entries(kinds).map(([k, n]) => `${n} × ${esc(CATALOG[k]?.name || k)}`).join(" · ")}</p>
      <p class="muted small">They move, turn and copy as one piece. Shift+click a thing to take it out of the group.</p>`;
    side.querySelector("#bsClose").onclick = () => select(null);
    wireTools();
    return;
  }
  const def = CATALOG[it.kind], P = propsOf(it);
  const held = B.holds[it.id] && B.holds[it.id] !== H.me().id;
  const fields = await Promise.all(def.edit.map(async f => {
    const F = FIELDS[f], v = P[f] ?? "";
    if (F.color) return `<label class="bm-f row"><span>${F.label}</span><input type="color" data-f="${f}" value="${esc(v || "#ffffff")}"></label>`;
    if (F.text) return `<label class="bm-f"><span>${F.label}</span><input data-f="${f}" maxlength="${F.text}" value="${esc(v)}"></label>`;
    if (F.room) {
      const rooms = H.areas().filter(a => !a.id.startsWith("build-"));
      return `<label class="bm-f"><span>${F.label}</span><select data-f="${f}">${rooms.map(a => `<option value="${esc(a.id)}" ${a.id === v ? "selected" : ""}>${esc(a.name)}</option>`).join("")}
        ${rooms.some(a => a.id === v) ? "" : `<option value="${esc(v)}" selected>${esc(v)}</option>`}</select></label>`;
    }
    if (F.game) {
      const games = await gameList();
      return `<label class="bm-f"><span>${F.label}</span><select data-f="game">${games.map(g => `<option value="${esc(g.id)}" data-name="${esc(g.name)}" ${g.id === v ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>`;
    }
    return `<label class="bm-f"><span>${F.label} <b data-v="${f}">${Number(v)}${F.unit ? " " + F.unit : ""}</b></span><input type="range" data-f="${f}" min="${F.min}" max="${F.max}" step="${F.step}" value="${Number(v)}"></label>`;
  }));
  if (B.sel !== it.id) return;
  side.innerHTML = `<header><h3>${def.icon} ${esc(def.name)}</h3><button type="button" class="x" id="bsClose">✕</button></header>
    ${held ? `<p class="bm-held">${esc(nameOf(B.holds[it.id]))} is moving this.</p>` : ""}
    ${TOOLS}${fields.join("")}`;
  side.querySelector("#bsClose").onclick = () => select(null);
  wireTools();
  let timer = 0;
  side.querySelectorAll("[data-f]").forEach(inp => {
    const f = inp.dataset.f;
    const upd = () => {
      const cur = B.items.get(it.id);
      if (!cur) return;
      let v = inp.type === "range" ? Number(inp.value) : inp.value;
      const props = { ...(cur.props || {}), [f]: v };
      if (f === "game") props.label = inp.selectedOptions[0]?.dataset.name || v;
      if (inp.type === "range") side.querySelector(`[data-v="${f}"]`).textContent = v + (FIELDS[f].unit ? " " + FIELDS[f].unit : "");
      B.last[it.kind] = { ...(B.last[it.kind] || {}), [f]: v, ...(f === "game" ? { label: props.label } : {}) };
      clearTimeout(timer);
      timer = setTimeout(() => commit({ ...cur, props }), inp.type === "range" || inp.type === "color" ? 140 : 0);
    };
    inp.addEventListener(inp.tagName === "SELECT" || inp.type === "text" || !inp.type ? "change" : "input", upd);
    if (inp.type === "color") inp.addEventListener("change", upd);
  });
}

// The browser's confirm() never opens in a Discord Activity (and the Hangout runs there too), so a risky button asks
// for a second press instead: the first one changes its label for 3 s. Clearing can still be undone.
function confirmTwice(btn, label) {
  if (btn.dataset.armed) { clearTimeout(+btn.dataset.armed); delete btn.dataset.armed; btn.textContent = btn.dataset.was; return true; }
  btn.dataset.was = btn.textContent;
  btn.textContent = label;
  btn.dataset.armed = setTimeout(() => { delete btn.dataset.armed; btn.textContent = btn.dataset.was; }, 3000);
  return false;
}

// ---- Minecraft builds (the Minecraft Import Room) ------------------------------------------------------------------------
// Pick a .litematic (Litematica), .nbt (Create mod schematic) or .schem (WorldEdit) file. It's read here in the browser
// (schematic.js), the block model goes to the games server, and a "Minecraft build" item is put in the middle of the
// room, which grows to fit it. Move, turn and resize it like anything else; doors, lights and furniture go around it.
const maxSize = () => B.view?.limits?.size?.[1] || 80;
function pickSchematic(then) {
  const inp = document.createElement("input");
  inp.type = "file"; inp.accept = ".litematic,.nbt,.schem,.schematic";
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) then(f); };
  inp.click();
}
function drawImport() {
  const builds = [...B.items.values()].filter(i => i.kind === "mcbuild");
  $("bmItems").innerHTML = `<div class="bm-import">
    <button type="button" class="btn primary" id="bmMcPick">⛏ Upload a schematic</button>
    <p><b>.litematic</b> from Litematica, <b>.nbt</b> from Create's schematic table, or <b>.schem</b> from WorldEdit.
    It becomes a build you can walk inside, up the stairs and onto the roof.</p>
    ${B.importing ? `<p class="bm-busy">${esc(B.importing)}</p>` : ""}
    ${builds.length ? `<p class="muted small">In this room: ${builds.map(i => `<a href="#" data-sel="${esc(i.id)}">${esc(i.props?.label || "Minecraft build")}</a>`).join(", ")}</p>` : ""}
  </div>`;
  $("bmMcPick").onclick = () => pickSchematic(f => importSchematic(f, !B.items.size));
  $("bmItems").querySelectorAll("[data-sel]").forEach(a => a.onclick = e => { e.preventDefault(); select(a.dataset.sel, false); });
}
async function importSchematic(file, fresh) {
  const busy = t => { B.importing = t; if (B.cat === "import") drawBar(); };
  try {
    if (file.size > 40e6) throw new Error("That file is over 40 MB.");
    busy(`Reading ${file.name}…`);
    const vox = await readSchematic(file);
    busy(`Uploading ${vox.count.toLocaleString()} blocks…`);
    const q = new URLSearchParams({ kind: "vox", room: B.code, player: H.me().id });
    const res = await fetch(`${Live.SERVER}${API}/upload?${q}`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(vox) });
    const out = await res.json().catch(() => ({ error: "The games server didn't answer." }));
    if (!res.ok || out.error) throw new Error(out.error || "The upload didn't work.");
    const [sx, sy, sz] = vox.size;
    // One block is a metre (you're about two blocks tall, like in Minecraft), unless it wouldn't fit.
    const room = maxSize() - 8;
    const scale = Math.max(0.25, Math.min(1, Math.floor((room / Math.max(sx, sz)) * 20) / 20));
    const w = Math.min(maxSize(), Math.max(B.meta.size[0], Math.ceil(sx * scale) + 8));
    const d = Math.min(maxSize(), Math.max(B.meta.size[1], Math.ceil(sz * scale) + 8));
    const meta = { size: [w, d] };
    if (fresh) Object.assign(meta, { name: vox.name, theme: B.meta.theme === "lounge" ? "grass" : B.meta.theme, spawn: { x: 0, z: r2(d / 2 - 2), facing: Math.PI } });
    const sink = groundLayers(decode(vox)) * scale;          // its solid ground goes under the floor
    const item = { id: newId(), type: "import", kind: "mcbuild", x: 0, y: sink ? r2(0.01 - sink) : 0, z: 0, rot: 0, props: { src: out.id, scale, vw: sx, vh: sy, vd: sz, label: vox.name.slice(0, 32) } };
    commit(item);
    // The room grows to fit (and its sky and sun are set for a big build): a fresh shell, even if the size is the same.
    if (B.meta) B.meta.size = [0, 0];
    setMeta(meta);
    busy("");
    H.toast(`"${vox.name}" is in: ${sx}×${sy}×${sz} blocks${vox.mods ? " (with Create parts)" : ""}${scale < 1 ? `, shrunk to ${scale} m a block to fit` : ""}.`, 6000);
    window.AceFX?.sound?.("ding");
    select(item.id);
  } catch (e) {
    busy("");
    H.toast(e.message || "That schematic couldn't be imported.", 6000);
  }
}

// ---- Saving ----------------------------------------------------------------------------------------------------------------
function saveDialog() {
  if (!B.items.size) { H.toast("Place something first."); return; }
  const p = H.panel({ title: "Save this room", html: `
    <p>Saving makes <b>${esc(B.meta.name)}</b> a room in the Hangout that anyone can visit. Link it up with a door,
    or ask the boss to connect it on the Hangout map in Jerry.</p>
    <label class="bm-f"><span>Name</span><input id="svName" maxlength="40" value="${esc(B.meta.name)}"></label>
    <div class="bm-save-btns">
      <button type="button" class="btn primary" id="svGo">${B.meta.base ? "Save changes" : "Save room"}</button>
      ${B.meta.base ? `<button type="button" class="btn ghost" id="svNew">Save as a new room</button>` : ""}
    </div>` });
  const go = asNew => {
    const name = p.el.querySelector("#svName").value.trim();
    if (name && name !== B.meta.name) setMeta({ name });
    p.close();
    setTimeout(() => B.socket.emit("action", { type: "save", asNew }, r => { if (r?.error) H.toast(r.error, 5000); }), 120);
  };
  p.el.querySelector("#svGo").onclick = () => go(false);
  p.el.querySelector("#svNew")?.addEventListener("click", () => go(true));
}

function onSaved(s) {
  B.meta.base = s.id;
  const entry = { id: s.id, name: s.name, file: "_data.js", data: `${API}/lookup/room?id=${encodeURIComponent(s.id)}` };
  H.addAreas([entry]);
  H.reload(s.id);                                      // drop any older copy of it
  H.toast(`${s.by} saved "${s.name}". It's a Hangout room now.`, 4500);
  window.AceFX?.sound?.("ding");
  drawSide(side.dataset.empty === "0" && !B.sel);
}

function undo() { B.socket?.emit("action", { type: "undo" }, r => { if (r?.error) H.toast(r.error); }); }
function redo() { B.socket?.emit("action", { type: "redo" }, r => { if (r?.error) H.toast(r.error); }); }

/** Every shortcut on one card (the ? button). */
function helpPanel() {
  const rows = [
    ["Click", "place the picked thing, or select a thing"], ["Shift+click", "add a thing to the selection (or take it out)"],
    ["Alt+click", "place more like that thing (same colour, size and turn)"], ["Ctrl+A", "select everything"],
    ["G", "pick up the selection and move it; click to drop"], ["Arrows", "slide the selection one grid step (Shift: four)"],
    ["R / Q", "turn (a quarter for walls, an eighth for the rest, 15° with the grid off)"], ["[ ]", "lower / raise"],
    ["C or Ctrl+D", "duplicate"], ["Ctrl+C / Ctrl+V", "copy and paste, even into another build"], ["X / Delete", "delete"],
    ["Ctrl+Z / Ctrl+Y", "undo / redo your own changes"], ["V", "look down on the room"], ["Tab", "next group of things"],
    ["B", "hide the build menu"], ["Esc", "stop placing, drop the move, or clear the selection"],
  ];
  H.panel({ title: "Build mode keys", html: `<table class="bm-keys">${rows.map(([k, t]) => `<tr><th>${esc(k)}</th><td>${esc(t)}</td></tr>`).join("")}</table>
    <p class="muted small">Point at a table top while placing a lamp, a plant or a trophy and it sits on top. Point a picture, banner,
    neon sign or door at a wall and it hangs flat on it. The Grid button changes the snap size (0.5 m, 1 m, 0.25 m or off).</p>` });
}

function announce(force) {
  if (!force || !H.connected) return;
  H.socket.emit("action", { type: "chat", text: `🔨 is building "${B.meta.name}". Press the hammer and Join to help!` });
}

// ---- Leaving -----------------------------------------------------------------------------------------------------------------
function leave() {
  const back = B.meta?.base && B.savedAt ? B.meta.base : "lounge";
  const area = B.area;
  end();
  window.hangoutData?.delete(area);
  H.enter(H.areas().some(a => a.id === back) ? back : "lounge");
}
function end() {
  B.ending = true;
  if (B.socket) { B.socket.removeAllListeners(); B.socket.disconnect(); }
  dropGhost(B.ghost);
  for (const g of B.friendGhosts.values()) dropGhost(g.rec);
  for (const h of B.helpers.values()) H.scene.remove(h);
  Object.assign(B, { socket: null, code: null, view: null, joined: false, tool: null, ghost: null, sel: null, grab: null, holds: {}, friendGhosts: new Map(), helpers: new Map(), ending: false,
    picked: new Set(), addMode: false, aim: null });
  drawGrid();
  if (spawnMark) { spawnMark.parent?.remove(spawnMark); spawnMark = null; }
  overview(false);
  document.body.classList.remove("building", "bm-placing");
  bar.hidden = side.hidden = mini.hidden = true;
  hammer.classList.remove("on");
}
H.on("area", id => {
  if (B.joined && B.area && id !== B.area) { const a = B.area; end(); window.hangoutData?.delete(a); }
});

// ---- Pictures of every item for the menu, drawn once ---------------------------------------------------------------------------
let thumbsMade = false;
async function makeThumbs() {
  if (thumbsMade) return;
  thumbsMade = true;
  let r;
  try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return; }
  r.setSize(96, 96); r.setPixelRatio(1);
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.3;
  const stub = { mobile: false, hasArea: () => true, areaName: () => "Lounge", isHidden: () => false, launch() {}, sendCustom() {}, me: () => ({}), peopleIn: () => [], toast() {}, panel() {}, clan: () => Promise.resolve(null), linkOf: () => null };
  const cam = new THREE.PerspectiveCamera(32, 1, 0.05, 200);
  const box = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3();
  for (const def of Object.values(CATALOG)) {
    const scene = new THREE.Scene();
    const { kit } = H.makeKit(stub, { id: "thumb", name: "" });
    scene.add(kit.root);
    scene.add(new THREE.HemisphereLight("#ffffff", "#30283f", 2.2));
    const sun = new THREE.DirectionalLight("#ffffff", 1.6); sun.position.set(3, 6, 5); scene.add(sun);
    const rec = buildItem(kit, { id: "thumb" + def.kind, type: def.type, kind: def.kind, x: 0, y: 0, z: 0, rot: def.wall ? 0 : -0.5, props: {} }, { areaId: "thumb", building: true });
    rec.group.traverse(o => { if (o.isLight && !o.isAmbientLight && !o.isHemisphereLight && o !== sun) o.intensity *= 0.3; });
    kit.root.updateMatrixWorld(true);
    box.setFromObject(rec.group); box.getSize(size); box.getCenter(mid);
    const rad = Math.max(size.x, size.y, size.z, 0.4) * 0.62;
    const dist = rad / Math.sin((cam.fov * Math.PI / 180) / 2);
    cam.position.set(mid.x + dist * 0.45, mid.y + dist * 0.42, mid.z + dist * 0.79);
    cam.lookAt(mid);
    try { r.render(scene, cam); B.thumbs[def.kind] = r.domElement.toDataURL("image/png"); } catch { /* keep the icon */ }
    scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.map.dispose(); } });
    await new Promise(res => requestAnimationFrame(res));
  }
  r.dispose(); r.forceContextLoss?.();
  drawBar();
}

// ---- Keeping door links fresh: Jerry's Hangout map can rewire doors while people are here --------------------------------------
let worldAt = -1;
async function refreshWorld() {
  try {
    const w = await fetch(Live.SERVER + API + "/lookup/world", { cache: "no-store" }).then(r => r.json());
    if (worldAt >= 0 && w.updated !== worldAt) {
      H.setLinks(w.links || []);
      for (const a of H.areas()) if (a.id !== H.area && !a.id.startsWith("build-")) H.reload(a.id);
    }
    worldAt = w.updated || 0;
  } catch { /* server off */ }
}
if (window.io) { setTimeout(refreshWorld, 5000); setInterval(refreshWorld, 120000); }
