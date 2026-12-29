// ACE Hangout map: a bird's-eye view of every Hangout room, for the boss. Jerry serves it (bot.py, /hangout_map) and
// passes in an `api` that reads and writes on the clan PC. Drag rooms around, turn them, delete built ones, and wire up
// which door leads where. Door links are saved to server/saved/hangout/world.json, which the games server hands to
// the Hangout (rooms.json "world").
//
//   mountMap(element, api)   api: { data() -> {rooms, world}, room(id) -> room JSON, saveWorld(world), remove(id), rename(id, name) }
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { makeKit } from "../kit.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const COLORS = ["#a78bfa", "#3bc9db", "#ffd43b", "#ff6b6b", "#69db7c", "#f783ac", "#ffa94d", "#748ffc"];

export async function mountMap(root, api) {
  // Rooms are drawn as they look, not run: a stand-in for the games server connection some rooms reach for.
  const nothing = () => ({ on() {}, off() {}, emit() {}, disconnect() {}, connected: false });
  window.AceLive = window.AceLive || { SERVER: "https://play.aceclan.lol", store: { get: () => null, set() {} }, playerId: () => "map", name: () => "Map",
    connect: nothing, isOnline: async () => false, mine: async () => [] };
  root.classList.add("hm");
  root.innerHTML = `
    <div class="hm-stage"><canvas class="hm-gl"></canvas><canvas class="hm-ui"></canvas>
      <div class="hm-help">Drag a room to move it · <b>arrows</b> nudge · <b>R</b> turn · click a door, then another door, to link them · right-drag or Space-drag to pan · scroll to zoom · <b>F</b> fit all · <b>Ctrl+Z</b> undo</div>
      <div class="hm-loading">Drawing the Hangout…</div></div>
    <aside class="hm-side">
      <header><h1>Hangout map</h1><button type="button" class="hm-save" disabled>Saved</button></header>
      <div class="hm-sel"></div>
      <h2>Rooms</h2><ul class="hm-rooms"></ul>
      <h2>Door links</h2><ul class="hm-links"></ul>
    </aside>`;
  const $ = s => root.querySelector(s);
  const gl = $(".hm-gl"), ui = $(".hm-ui"), ctx = ui.getContext("2d");
  const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#07060c");
  scene.add(new THREE.HemisphereLight("#ffffff", "#2a2338", 2.2));
  const sun = new THREE.DirectionalLight("#ffffff", 1.4);
  sun.position.set(20, 60, 30);
  scene.add(sun);
  const grid = new THREE.GridHelper(400, 100, "#2a2440", "#16131f");
  grid.position.y = -0.05;
  scene.add(grid);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  cam.up.set(0, 0, -1);
  const view = { x: 0, z: 0, scale: 9 };                  // scale: pixels per metre

  // ---- Load every room ----------------------------------------------------------------------------------------------------------
  const rooms = new Map();                                  // id -> { id, name, saved, meta, group, w, d, doors, color }
  let world = { rooms: {}, links: [] };
  let dirty = false;
  const stub = { mobile: false, hasArea: id => rooms.has(id), areaName: id => rooms.get(id)?.name || id, isHidden: () => false, launch() {}, sendCustom() {},
    me: () => ({ id: "map", name: "Map", look: {} }), peopleIn: () => [], toast() {}, panel: () => ({ el: document.createElement("div"), close() {} }),
    clan: () => new Promise(() => {}), linkOf: () => null,
    areas: () => [...rooms.values()].map(r => ({ id: r.id, name: r.name, hall: r.meta?.hall, saved: r.saved })), linkedDoors: () => [] };

  async function load() {
    const [list, data] = await Promise.all([fetch(new URL("../rooms/rooms.json", import.meta.url), { cache: "no-cache" }).then(r => r.json()), api.data()]);
    world = { rooms: { ...(data.world?.rooms || {}) }, links: [...(data.world?.links || [])] };
    const entries = [...(list.rooms || []).map(r => ({ ...r, saved: false })), ...(data.rooms || []).map(r => ({ ...r, saved: true }))];
    for (const e of entries) rooms.set(e.id, { id: e.id, name: e.name || e.id, saved: e.saved, meta: e, doors: [], w: 10, d: 10 });
    let i = 0;
    for (const e of entries) { await buildRoom(rooms.get(e.id), e, i++); drawSide(); }
    autoPlace();
    $(".hm-loading").remove();
    fit();
  }

  async function buildRoom(r, e, i) {
    const area = { id: r.id, name: r.name };
    const { kit, R } = makeKit(stub, area);
    r.color = COLORS[i % COLORS.length];
    try {
      const file = e.saved ? "_data.js" : e.file || e.id + ".js";
      const mod = await import(new URL(`../rooms/${file}`, import.meta.url).href);
      const data = e.saved ? await api.room(e.id) : e.data;
      await Promise.race([mod.default.build(kit, data), new Promise((_, no) => setTimeout(() => no(new Error("took too long")), 8000))]);
    } catch (err) {
      console.warn("Hangout map: room", r.id, err);
      r.error = err.message || String(err);
    }
    R.root.traverse(o => { if (o.isLight) o.visible = false; });    // one light for the whole map
    const box = new THREE.Box3().setFromObject(R.root);
    r.w = R.bounds?.w || Math.max(4, box.max.x - box.min.x || 10);
    r.d = R.bounds?.d || Math.max(4, box.max.z - box.min.z || 10);
    r.doors = R.doors.map(d => ({ id: d.id, to: d.to, x: d.wx ?? d.x, z: d.wz ?? d.z, facing: d.facing, label: d.label }));
    r.group = new THREE.Group();
    r.group.add(R.root);
    // A coloured outline so each room stands out from above.
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(r.w + 0.6, 0.1, r.d + 0.6)), new THREE.LineBasicMaterial({ color: r.color }));
    edge.position.y = 8;
    r.edge = edge;
    r.group.add(edge);
    scene.add(r.group);
    R.root.traverse(o => { if (o.isMesh && o.geometry?.type === "PlaneGeometry" && o.rotation.x > 1.5) o.visible = false; });   // ceilings
    // Outdoor rooms (the garden, Minecraft builds, the Town Square) add a sky dome, far hills and a big ground plane
    // round themselves. From above those cover the rooms next door, so anything much bigger than the room, or well
    // outside it, isn't drawn on the map.
    R.root.updateMatrixWorld(true);
    const big = Math.max(r.w, r.d) + 8, mb = new THREE.Box3(), mid = new THREE.Vector3(), sz = new THREE.Vector3();
    R.root.traverse(o => {
      if (!(o.isMesh || o.isPoints) || !o.visible) return;
      mb.setFromObject(o); mb.getCenter(mid); mb.getSize(sz);
      if (sz.x > big || sz.z > big || Math.abs(mid.x) > r.w / 2 + 6 || Math.abs(mid.z) > r.d / 2 + 6) o.visible = false;
    });
    applyPos(r);
  }

  function autoPlace() {
    let x = 0;
    const placed = [...rooms.values()].filter(r => world.rooms[r.id]);
    if (placed.length) x = Math.max(...placed.map(r => world.rooms[r.id].x + r.w / 2)) + 8;
    for (const r of rooms.values()) {
      if (world.rooms[r.id]) continue;
      world.rooms[r.id] = { x: Math.round(x + r.w / 2), z: 0, rot: 0 };
      x += r.w + 8;
      applyPos(r);
    }
  }
  function applyPos(r) {
    const p = world.rooms[r.id] || { x: 0, z: 0, rot: 0 };
    r.group?.position.set(p.x, 0, p.z);
    if (r.group) r.group.rotation.y = -(p.rot || 0) * Math.PI / 2;
  }
  const toWorld = (r, lx, lz) => {
    const p = world.rooms[r.id] || { x: 0, z: 0, rot: 0 };
    const a = -(p.rot || 0) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    return [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
  };
  const toLocal = (r, wx, wz) => {
    const p = world.rooms[r.id] || { x: 0, z: 0, rot: 0 };
    const a = -(p.rot || 0) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    const dx = wx - p.x, dz = wz - p.z;
    return [dx * c - dz * s, dx * s + dz * c];
  };

  // ---- Drawing -------------------------------------------------------------------------------------------------------------------
  let W = 0, Hh = 0;
  function resize() {
    const b = $(".hm-stage").getBoundingClientRect();
    W = b.width; Hh = b.height;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    renderer.setSize(W, Hh, false);
    ui.width = W * devicePixelRatio; ui.height = Hh * devicePixelRatio;
    draw();
  }
  const sx = x => W / 2 + (x - view.x) * view.scale, sz = z => Hh / 2 + (z - view.z) * view.scale;
  const wx = px => view.x + (px - W / 2) / view.scale, wz = py => view.z + (py - Hh / 2) / view.scale;

  let sel = null, linking = null, hover = null;
  const linkOf = id => { const l = world.links.find(l => l.a === id || l.b === id); return l ? (l.a === id ? l.b : l.a) : null; };
  const doorPos = (r, d) => toWorld(r, d.x, d.z);
  const allDoors = () => [...rooms.values()].flatMap(r => r.doors.map(d => ({ r, d })));

  // Rooms only ever turn in quarter turns, so each one's footprint is a box lined up with the map.
  const footprint = r => {
    const p = world.rooms[r.id];
    if (!p) return null;
    const odd = (p.rot || 0) % 2, w = odd ? r.d : r.w, d = odd ? r.w : r.d;
    return { x0: p.x - w / 2, x1: p.x + w / 2, z0: p.z - d / 2, z1: p.z + d / 2 };
  };
  /** Rooms sitting on top of each other on the map: id -> [names of the rooms it overlaps]. Doors still work, but
   *  an overlapping map is hard to read and the Minecraft/Roblox exports place rooms where the map says. */
  function overlaps() {
    const out = new Map(), list = [...rooms.values()].map(r => [r, footprint(r)]).filter(([, f]) => f);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [a, A] = list[i], [b, Bx] = list[j];
      if (A.x0 < Bx.x1 - 0.01 && Bx.x0 < A.x1 - 0.01 && A.z0 < Bx.z1 - 0.01 && Bx.z0 < A.z1 - 0.01) {
        out.set(a.id, [...(out.get(a.id) || []), b.name]);
        out.set(b.id, [...(out.get(b.id) || []), a.name]);
      }
    }
    return out;
  }

  function draw() {
    if (!W) return;
    cam.left = -W / 2 / view.scale; cam.right = W / 2 / view.scale; cam.top = Hh / 2 / view.scale; cam.bottom = -Hh / 2 / view.scale;
    cam.position.set(view.x, 120, view.z); cam.lookAt(view.x, 0, view.z); cam.updateProjectionMatrix();
    for (const r of rooms.values()) if (r.edge) { r.edge.material.color.set(r.id === sel ? "#ffffff" : r.color); }
    renderer.render(scene, cam);
    const k = devicePixelRatio;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, Hh);
    // links
    for (const l of world.links) {
      const A = findDoor(l.a), B = findDoor(l.b);
      if (!A || !B) continue;
      const [ax, az] = doorPos(A.r, A.d), [bx, bz] = doorPos(B.r, B.d);
      ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 3; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(sx(ax), sz(az));
      const mx = (sx(ax) + sx(bx)) / 2, mz = (sz(az) + sz(bz)) / 2 - Math.min(80, Math.hypot(sx(bx) - sx(ax), sz(bz) - sz(az)) * 0.2);
      ctx.quadraticCurveTo(mx, mz, sx(bx), sz(bz)); ctx.stroke();
    }
    // default door targets (not linked): a faint dashed line to the room they lead to
    for (const { r, d } of allDoors()) {
      if (!d.id || linkOf(d.id) || !rooms.has(d.to)) continue;
      const [ax, az] = doorPos(r, d), t = world.rooms[d.to];
      if (!t || d.to === r.id) continue;
      ctx.strokeStyle = "rgba(255,255,255,.22)"; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(sx(ax), sz(az)); ctx.lineTo(sx(t.x), sz(t.z)); ctx.stroke();
    }
    ctx.setLineDash([]);
    if (linking && mouse) {
      const A = findDoor(linking);
      if (A) { const [ax, az] = doorPos(A.r, A.d); ctx.strokeStyle = "#69db7c"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx(ax), sz(az)); ctx.lineTo(mouse.x, mouse.y); ctx.stroke(); }
    }
    // rooms on top of each other: a red outline round each
    for (const id of overlaps().keys()) {
      const f = footprint(rooms.get(id));
      ctx.strokeStyle = "rgba(255,107,107,.9)"; ctx.lineWidth = 2; ctx.setLineDash([8, 5]);
      ctx.strokeRect(sx(f.x0), sz(f.z0), (f.x1 - f.x0) * view.scale, (f.z1 - f.z0) * view.scale);
    }
    ctx.setLineDash([]);
    // room names
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const r of rooms.values()) {
      const p = world.rooms[r.id];
      if (!p) continue;
      const big = Math.max(11, Math.min(22, view.scale * 1.4));
      ctx.font = `700 ${big}px Rajdhani, system-ui, sans-serif`;
      const label = r.name + (r.error ? " (couldn't draw)" : "");
      const tw = ctx.measureText(label).width + 16;
      const y = sz(p.z) - (r.d / 2) * view.scale - big;
      ctx.fillStyle = "rgba(7,6,12,.8)"; ctx.beginPath(); ctx.roundRect(sx(p.x) - tw / 2, y - big * 0.7, tw, big * 1.4, 8); ctx.fill();
      ctx.fillStyle = r.id === sel ? "#fff" : r.color; ctx.fillText(label, sx(p.x), y);
    }
    // door pins
    for (const { r, d } of allDoors()) {
      const [x, z] = doorPos(r, d);
      const linked = d.id && linkOf(d.id);
      const on = d.id && (d.id === linking || d.id === hover);
      ctx.beginPath(); ctx.arc(sx(x), sz(z), on ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = !d.id ? "#555" : linked ? "#ffd43b" : "#69db7c"; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "#07060c"; ctx.stroke();
      if (on || view.scale > 14) {
        ctx.font = "600 12px system-ui, sans-serif"; ctx.fillStyle = "#fff";
        const tgt = linked ? findDoor(linked) : null;
        ctx.fillText(tgt ? `→ ${tgt.r.name}` : d.id ? `→ ${rooms.get(d.to)?.name || d.to || "?"}` : "fixed door", sx(x), sz(z) + 18);
      }
    }
  }
  function findDoor(id) { for (const r of rooms.values()) for (const d of r.doors) if (d.id === id) return { r, d }; return null; }
  let raf = 0;
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  setInterval(redraw, 1000);                                 // animated screens in rooms

  function fit() {
    const ps = [...rooms.values()].map(r => [world.rooms[r.id], r]).filter(([p]) => p);
    if (!ps.length) { resize(); return; }
    const minX = Math.min(...ps.map(([p, r]) => p.x - Math.max(r.w, r.d) / 2)), maxX = Math.max(...ps.map(([p, r]) => p.x + Math.max(r.w, r.d) / 2));
    const minZ = Math.min(...ps.map(([p, r]) => p.z - Math.max(r.w, r.d) / 2)), maxZ = Math.max(...ps.map(([p, r]) => p.z + Math.max(r.w, r.d) / 2));
    resize();
    view.x = (minX + maxX) / 2; view.z = (minZ + maxZ) / 2;
    view.scale = Math.max(2, Math.min(40, Math.min(W / (maxX - minX + 16), Hh / (maxZ - minZ + 20))));
    draw();
  }

  // ---- Mouse -----------------------------------------------------------------------------------------------------------------
  let mouse = null, drag = null, space = false;
  const roomAt = (x, z) => {
    let best = null;
    for (const r of rooms.values()) {
      const [lx, lz] = toLocal(r, x, z);
      if (Math.abs(lx) <= r.w / 2 + 0.4 && Math.abs(lz) <= r.d / 2 + 0.4) best = r;
    }
    return best;
  };
  const doorAt = (px, py) => {
    for (const { r, d } of allDoors()) {
      const [x, z] = doorPos(r, d);
      if (Math.hypot(sx(x) - px, sz(z) - py) < 11) return { r, d };
    }
    return null;
  };
  ui.addEventListener("contextmenu", e => e.preventDefault());
  ui.addEventListener("pointerdown", e => {
    const b = ui.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    ui.setPointerCapture(e.pointerId);
    if (e.button === 2 || e.button === 1 || space) { drag = { pan: true, px, py, vx: view.x, vz: view.z }; return; }
    const door = doorAt(px, py);
    if (door) {
      if (!door.d.id) { flash("That door can't be relinked (it has no id in its room's code)."); return; }
      if (!linking) { linking = door.d.id; sel = door.r.id; drawSide(); redraw(); return; }
      if (linking === door.d.id) { linking = null; redraw(); return; }
      link(linking, door.d.id);
      linking = null; return;
    }
    if (linking) { linking = null; redraw(); return; }
    const r = roomAt(wx(px), wz(py));
    sel = r ? r.id : null;
    drawSide();
    if (r) { const p = world.rooms[r.id]; drag = { room: r, px, py, x0: p.x, z0: p.z }; }
    else drag = { pan: true, px, py, vx: view.x, vz: view.z };
    redraw();
  });
  ui.addEventListener("pointermove", e => {
    const b = ui.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    mouse = { x: px, y: py };
    if (drag?.pan) { view.x = drag.vx - (px - drag.px) / view.scale; view.z = drag.vz - (py - drag.py) / view.scale; redraw(); return; }
    if (drag?.room) {
      const p = world.rooms[drag.room.id];
      const nx = Math.round(drag.x0 + (px - drag.px) / view.scale), nz = Math.round(drag.z0 + (py - drag.py) / view.scale);
      if (nx !== p.x || nz !== p.z) {
        if (!drag.moved) { drag.moved = true; remember(); }       // one undo step per drag
        p.x = nx; p.z = nz; applyPos(drag.room); changed();
      }
      return;
    }
    const d = doorAt(px, py);
    const h = d?.d.id || null;
    if (h !== hover || linking) { hover = h; redraw(); }
    ui.style.cursor = d ? "pointer" : roomAt(wx(px), wz(py)) ? "move" : "grab";
  });
  ui.addEventListener("pointerup", () => { if (drag?.moved) drawSide(); drag = null; });
  ui.addEventListener("wheel", e => {
    e.preventDefault();
    const b = ui.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    const bx = wx(px), bz = wz(py);
    view.scale = Math.max(1.5, Math.min(60, view.scale * (e.deltaY > 0 ? 0.88 : 1.14)));
    view.x = bx - (px - W / 2) / view.scale; view.z = bz - (py - Hh / 2) / view.scale;
    redraw();
  }, { passive: false });
  addEventListener("keydown", e => {
    if (e.target.closest?.("input,textarea,select")) return;
    if (e.key === " ") { space = true; e.preventDefault(); }
    if (e.key === "Escape") { linking = null; redraw(); }
    if ((e.key === "r" || e.key === "R") && sel && !e.ctrlKey && !e.metaKey) turn(sel, e.shiftKey ? -1 : 1);
    if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); }
    if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z") && !e.shiftKey) { e.preventDefault(); restore(past, future); }
    if ((e.ctrlKey || e.metaKey) && (e.key === "y" || ((e.key === "z" || e.key === "Z") && e.shiftKey))) { e.preventDefault(); restore(future, past); }
    if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey) fit();
    // Arrows slide the selected room a metre (Shift: five), for lining rooms up exactly.
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (arrow && sel && world.rooms[sel]) {
      e.preventDefault();
      const k = e.shiftKey ? 5 : 1, p = world.rooms[sel];
      remember();
      p.x += arrow[0] * k; p.z += arrow[1] * k;
      applyPos(rooms.get(sel)); changed(); drawSide();
    }
  });
  addEventListener("keyup", e => { if (e.key === " ") space = false; });
  addEventListener("resize", resize);
  addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  // ---- Changing things ---------------------------------------------------------------------------------------------------------
  // ---- Undo / redo for the map: a copy of the layout and links before each change (moves, turns, links) ----------------
  const past = [], future = [];
  function remember() { past.push(JSON.stringify(world)); if (past.length > 100) past.shift(); future.length = 0; }
  function restore(from, to) {
    if (!from.length) { flash(from === past ? "Nothing to undo." : "Nothing to redo."); return; }
    to.push(JSON.stringify(world));
    world = JSON.parse(from.pop());
    for (const r of rooms.values()) applyPos(r);
    changed(); drawSide();
  }

  function changed() { dirty = true; const s = $(".hm-save"); s.disabled = false; s.textContent = "Save changes"; redraw(); }
  function turn(id, dir) {
    const p = world.rooms[id];
    remember();
    p.rot = (((p.rot || 0) + dir) % 4 + 4) % 4;
    applyPos(rooms.get(id)); changed();
  }
  function link(a, b) {
    if (a === b) return;
    remember();
    world.links = world.links.filter(l => ![l.a, l.b].some(x => x === a || x === b));
    world.links.push({ a, b });
    changed(); drawSide();
    flash(`Linked ${label(a)} ⇄ ${label(b)}`);
  }
  function unlink(id) { remember(); world.links = world.links.filter(l => l.a !== id && l.b !== id); changed(); drawSide(); }
  const label = id => { const f = findDoor(id); return f ? `${f.r.name} (${f.d.label || id.split(".").pop()})` : id; };

  async function save() {
    if (!dirty) return;
    const s = $(".hm-save");
    s.disabled = true; s.textContent = "Saving…";
    try {
      const rooms_ = {};
      for (const [id, p] of Object.entries(world.rooms)) if (rooms.has(id)) rooms_[id] = { x: p.x, z: p.z, rot: p.rot || 0 };
      const links = world.links.filter(l => findDoor(l.a) && findDoor(l.b));
      const r = await api.saveWorld({ rooms: rooms_, links });
      if (r && r.error) throw new Error(r.error);
      dirty = false; s.textContent = "Saved";
      flash("Saved. People in the Hangout get the new doors within a couple of minutes.");
    } catch (err) { s.disabled = false; s.textContent = "Save changes"; flash("Couldn't save: " + err.message); }
  }
  $(".hm-save").onclick = save;

  function flash(text) {
    let t = root.querySelector(".hm-toast");
    if (!t) { t = document.createElement("div"); t.className = "hm-toast"; root.appendChild(t); }
    t.textContent = text; t.classList.add("on");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 3500);
  }

  // ---- Side panel ----------------------------------------------------------------------------------------------------------------
  function drawSide() {
    const list = [...rooms.values()];
    $(".hm-rooms").innerHTML = list.map(r => `<li class="${r.id === sel ? "on" : ""}" data-room="${esc(r.id)}"><i style="background:${r.color}"></i><span>${esc(r.name)}</span><small>${r.saved ? "built" : "code"} · ${r.doors.length} door${r.doors.length === 1 ? "" : "s"}</small></li>`).join("");
    $(".hm-links").innerHTML = world.links.length ? world.links.map(l => `<li><span>${esc(label(l.a))} ⇄ ${esc(label(l.b))}</span><button type="button" data-unlink="${esc(l.a)}" title="Remove link">✕</button></li>`).join("")
      : `<li class="muted">No links yet: doors go where their room says.</li>`;
    const r = rooms.get(sel);
    if (!r) { $(".hm-sel").innerHTML = `<p class="muted">Click a room to select it. Click a door pin (green), then another door, to make them lead to each other.</p>`; return; }
    const doors = allDoors().filter(x => x.d.id && x.r.id !== r.id);
    $(".hm-sel").innerHTML = `
      <div class="hm-card"><h3 style="color:${r.color}">${esc(r.name)}</h3>
        <p class="muted">${r.saved ? `Built in build mode by ${esc(r.meta.author || "someone")} · ${r.meta.items} things` : "Part of the Hangout's code"} · ${Math.round(r.w)}×${Math.round(r.d)} m</p>
        ${r.error ? `<p class="bad">Couldn't draw it: ${esc(r.error)}</p>` : ""}
        ${overlaps().has(r.id) ? `<p class="bad">Sits on top of ${esc(overlaps().get(r.id).join(", "))} on the map. Doors still work, but drag it clear so the map (and the Minecraft and Roblox copies) read right.</p>` : ""}
        <div class="hm-row"><button type="button" data-turn="-1">↺ Turn</button><button type="button" data-turn="1">↻ Turn</button><button type="button" data-zoom>Zoom to</button></div>
        ${r.saved ? `<label>Name <input class="hm-name" maxlength="40" value="${esc(r.name)}"></label>
          <div class="hm-row"><button type="button" data-rename>Rename</button><button type="button" class="danger" data-remove>Delete room</button></div>` : ""}
        <h4>Doors</h4>
        ${r.doors.length ? r.doors.map(d => {
          const cur = d.id ? linkOf(d.id) : null;
          return `<div class="hm-door"><b>${esc(d.label || d.id?.split(".").pop() || "door")}</b>${d.id ? `<select data-door="${esc(d.id)}">
            <option value="">Default: ${esc(rooms.get(d.to)?.name || d.to || "?")}</option>
            ${doors.map(x => `<option value="${esc(x.d.id)}" ${x.d.id === cur ? "selected" : ""}>${esc(x.r.name)} · ${esc(x.d.label || x.d.id.split(".").pop())}</option>`).join("")}
          </select>` : `<small class="muted">fixed in code</small>`}</div>`;
        }).join("") : `<p class="muted">No doors. ${r.saved ? "It gets a door back to the Lounge automatically." : ""}</p>`}
      </div>`;
  }
  root.addEventListener("click", async e => {
    const t = e.target;
    const li = t.closest("[data-room]");
    if (li) { sel = li.dataset.room; const p = world.rooms[sel]; if (p) { view.x = p.x; view.z = p.z; } drawSide(); redraw(); return; }
    if (t.dataset.unlink) { unlink(t.dataset.unlink); return; }
    if (t.dataset.turn) { turn(sel, Number(t.dataset.turn)); return; }
    if (t.hasAttribute("data-zoom")) { const r = rooms.get(sel), p = world.rooms[sel]; view.x = p.x; view.z = p.z; view.scale = Math.min(40, Math.min(W / (r.w + 6), Hh / (r.d + 8))); redraw(); return; }
    if (t.hasAttribute("data-rename")) {
      const name = root.querySelector(".hm-name").value.trim();
      if (!name) return;
      const r = await api.rename(sel, name);
      if (r?.error) { flash(r.error); return; }
      rooms.get(sel).name = name; drawSide(); redraw(); flash("Renamed.");
      return;
    }
    if (t.hasAttribute("data-remove")) {
      const r = rooms.get(sel);
      if (!confirm(`Delete "${r.name}"? People can't visit it any more. (A copy is kept in server/saved/hangout/old.)`)) return;
      const res = await api.remove(sel);
      if (res?.error) { flash(res.error); return; }
      scene.remove(r.group);
      const gone = new Set(r.doors.map(d => d.id));
      world.links = world.links.filter(l => !gone.has(l.a) && !gone.has(l.b));
      delete world.rooms[sel];
      rooms.delete(sel); sel = null;
      dirty = true; await save();
      drawSide(); redraw(); flash(`Deleted ${r.name}.`);
    }
  });
  root.addEventListener("change", e => {
    const s = e.target.closest("[data-door]");
    if (!s) return;
    if (s.value) link(s.dataset.door, s.value); else unlink(s.dataset.door);
  });

  resize();
  await load();
  drawSide();
  return { save, fit };
}
