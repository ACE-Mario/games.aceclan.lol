// Loser Inc: live map of ACE's Satisfactory server, squaremap style.
// The ACE Stats mod (on the server) serves a snapshot at /api/satisfactory on map.aceclan.lol (Apex port 6065).
// On games.aceclan.lol we read that address; the PC relay (play.aceclan.lol/api/satisfactory) is the fallback.
// The last snapshot is kept in localStorage, so the page still shows the factory while the server is off.
(() => {
  "use strict";
  const HOST = location.hostname;
  const LOCAL = ["localhost", "127.0.0.1"].includes(HOST);
  const ASSETS = HOST === "games.aceclan.lol" || LOCAL ? "" : "https://games.aceclan.lol/satisfactory/";
  const q = new URLSearchParams(location.search);
  const APIS = q.get("api") ? [q.get("api")]
    : LOCAL ? ["/api/satisfactory"]
    : HOST === "games.aceclan.lol" ? ["https://map.aceclan.lol/api/satisfactory", "https://play.aceclan.lol/api/satisfactory"]
    : ["/api/satisfactory", "https://play.aceclan.lol/api/satisfactory"];
  const POLL = 10000;
  const KEEP = "ace-satisfactory-last";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const num = (n, d = 1) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
  const mw = (n) => num(n, 1) + " MW";
  const sum = (l, k) => (l || []).reduce((a, x) => a + (+x[k] || 0), 0);
  const empty = (t) => `<div class="empty">${t}</div>`;
  const cargo = (c) => (c || []).map((i) => `${num(i.count, 0)} ${esc(i.item)}`).join(", ");
  const ago = (s) => { s = Math.max(0, Date.now() / 1000 - s); return s < 90 ? "just now" : s < 5400 ? Math.round(s / 60) + " min ago" : s < 172800 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " days ago"; };
  const hours = (s) => { if (s == null) return "–"; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : `${m}m`; };

  // ---------------- data: accept the mod's raw snapshot or the PC relay's shaped one ----------------
  const g = (o, k) => (o ? o[k] ?? o[k[0].toUpperCase() + k.slice(1)] : undefined);
  const arr = (v, k) => { if (v && !Array.isArray(v) && typeof v === "object") v = g(v, k); return Array.isArray(v) ? v : []; };
  function shape(r) {
    if (Array.isArray(r.buildings)) { if (!r.production) r.production = production(r.buildings, r.extractors || []); return r; }   // already shaped by the PC relay
    const st = g(r.state, "serverGameState") || r.state || {};
    const veh = r.vehicles || {};
    const sinkRaw = g(r.sink, "sink") || r.sink || {};
    const storeRaw = r.storage && (g(r.storage, "items") || r.storage);
    const buildings = arr(r.factory, "buildings").map((b) => ({ ...b, inputs: b.inputs || [], outputs: b.outputs || [] }));
    const extractors = arr(r.extractors, "extractors");
    const d = {
      at: r.at, history: r.history || [],
      server: { name: st.activeSessionName, players: st.numConnectedPlayers, techTier: st.techTier, tickRate: st.averageTickRate,
        playedSeconds: st.totalGameDuration, running: st.isGameRunning, paused: st.isGamePaused, phase: st.gamePhase, schematic: st.activeSchematic },
      power: arr(r.power, "circuits").map((c) => ({ id: g(c, "id"), produced: g(c, "powerProduced"), consumed: g(c, "powerConsumed"),
        capacity: g(c, "powerProductionCapacity"), maxUse: g(c, "maximumPowerConsumption"), battery: g(c, "batteryPowerInput") })),
      storage: storeRaw && typeof storeRaw === "object" && !Array.isArray(storeRaw) ? storeRaw : {},
      sink: { coupons: g(sinkRaw, "coupons"), pointsToNextCoupon: g(sinkRaw, "pointsToNextCoupon") },
      players: arr(r.players, "players").map((p) => ({ name: g(p, "name"), online: !!(p.bOnline ?? p.online), x: g(p, "x"), y: g(p, "y") })),
      trains: arr(r.trains, "trains"),
      buildings, extractors,
      generators: arr(r.generators, "generators"),
      containers: r.containers == null ? null : arr(r.containers, "containers"),
      vehicles: arr(veh, "vehicles"), drones: arr(veh, "drones"), stations: arr(veh, "stations"),
      logistics: r.logistics || null,
    };
    d.production = production(buildings, extractors);
    return d;
  }
  function production(buildings, extractors) {
    const rows = new Map();
    const row = (i) => { if (!rows.has(i)) rows.set(i, { item: i, made: 0, used: 0 }); return rows.get(i); };
    buildings.filter((b) => b.producing).forEach((b) => {
      b.outputs.forEach((o) => (row(o.item).made += +o.perMin || 0));
      b.inputs.forEach((o) => (row(o.item).used += +o.perMin || 0));
    });
    extractors.filter((e) => e.producing && e.resource).forEach((e) => (row(e.resource).made += +e.perMin || 0));
    return [...rows.values()].map((r) => ({ ...r, net: r.made - r.used })).sort((a, b) => Math.max(b.made, b.used) - Math.max(a.made, a.used));
  }

  let data = null, live = false, hist = [], apiUsed = APIS[0];
  const SAMPLE = q.has("sample");                  // ?sample: made-up test factory (3d/sample.js), no server needed
  let sampleMod = null, sampleWorld = null;
  try { const c = JSON.parse(localStorage.getItem(KEEP) || "null"); if (c && c.at) { data = c; hist = c.history || []; } } catch (e) {}

  async function fetchOne(url) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    try { const r = await fetch(url, { cache: "no-store", signal: ctl.signal }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    finally { clearTimeout(t); }
  }
  // ACE Stats 1.3+ also serves /world: every building's real footprint (foundations and walls too) and belt splines.
  // It only changes when something is built or removed (v), so ask once a minute and redraw only when v moves.
  const KEEP_WORLD = "ace-satisfactory-world";
  let world = null, worldAsked = 0;
  try { world = JSON.parse(localStorage.getItem(KEEP_WORLD) || "null"); } catch (e) {}
  async function loadWorld(url) {
    if (Date.now() - worldAsked < 60000) return;
    worldAsked = Date.now();
    try {
      const w = await fetchOne(url.replace(/\/+$/, "") + "/world");
      if (!w || !Array.isArray(w.buildings) || (world && world.v === w.v && world.at === w.at)) return;
      world = { v: w.v, at: w.at, colors: w.colors || [], buildings: w.buildings, belts: w.belts || [], pipes: w.pipes || [], rails: w.rails || [] };
      try { localStorage.setItem(KEEP_WORLD, JSON.stringify(world)); } catch (e) {}
      drawMap();
    } catch (e) { /* older mod or the PC relay: no /world, keep the dots */ }
  }
  async function load() {
    if (SAMPLE) {
      sampleMod = sampleMod || await import((ASSETS || "./") + "3d/sample.js");
      sampleWorld = sampleWorld || sampleMod.sampleWorld();
      data = shape(sampleMod.sampleLive(sampleWorld)); data.production = production(data.buildings, data.extractors); hist = data.history; live = true; render(); return;
    }
    for (const url of APIS) {
      try {
        const raw = await fetchOne(url);
        if (!raw || !raw.at) continue;                 // relay answered but hasn't reached the game yet
        data = shape(raw); apiUsed = url;
        if (data.history && data.history.length) hist = data.history;
        else { hist.push([data.at, sum(data.power, "produced"), sum(data.power, "consumed"), data.players.filter((p) => p.online).length]); hist = hist.slice(-360); }
        data.history = hist;
        live = Date.now() / 1000 - data.at < 90;
        try { localStorage.setItem(KEEP, JSON.stringify(data)); } catch (e) {}
        render();
        loadWorld(url);
        return;
      } catch (e) { /* try the next address */ }
    }
    live = false;
    render();
  }

  // ---------------- map ----------------
  // Unreal units are cm; the map works in metres with north up (lat = -y).
  const LL = (p) => L.latLng(-p.y / 100, p.x / 100);
  const WORLD = L.latLngBounds([[-3750, -3246.98832], [3750, 4253.01832]]);
  const map = L.map("map", { crs: L.CRS.Simple, minZoom: -3.5, maxZoom: 3, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
    zoomControl: false, attributionControl: false, preferCanvas: true, maxBounds: WORLD.pad(0.25), maxBoundsViscosity: 0.8 });
  L.control.zoom({ position: "bottomright" }).addTo(map);
  const PAD = () => (innerWidth > 720 && !$("side").classList.contains("folded") ? { paddingTopLeft: [400, 10], paddingBottomRight: [190, 10] } : { paddingBottomRight: [0, innerHeight * 0.45] });
  map.fitBounds(WORLD, PAD());
  // map art: one 4096 px picture for the whole world, plus 16 sharper 2048 px tiles (8192 px in all) once zoomed in
  map.createPane("art").style.zIndex = 250;   // under footprints (390) and the belts/dots canvas (overlay pane, 400)
  const art = L.layerGroup().addTo(map);
  L.imageOverlay(ASSETS + "map.jpg", WORLD, { interactive: false, pane: "art" }).addTo(art);
  const sharp = L.layerGroup();
  const sw = WORLD.getSouthWest(), ne = WORLD.getNorthEast(), tw = (ne.lng - sw.lng) / 4, th = (ne.lat - sw.lat) / 4;
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++)
    L.imageOverlay(ASSETS + `tiles/${tx}_${ty}.jpg`, [[ne.lat - (ty + 1) * th, sw.lng + tx * tw], [ne.lat - ty * th, sw.lng + (tx + 1) * tw]], { interactive: false, pane: "art" }).addTo(sharp);
  const sharpen = () => { const want = map.getZoom() > -1.25; if (want && !art.hasLayer(sharp)) art.addLayer(sharp); else if (!want && art.hasLayer(sharp)) art.removeLayer(sharp); };
  map.on("zoomend", sharpen);

  const C = { builds: "#8d8f96", belts: "#ffb347", pipes: "#4dabf7", rails: "#dcdce6", buildings: "#9b8cff", generators: "#ffc94d", extractors: "#51cf66",
    containers: "#e8a46a", stations: "#f783ac", vehicles: "#a9e34b", drones: "#38d9a9", trains: "#4ea8ff", players: "#ff4f5e" };
  const LAYERS = [
    ["art", "Map art"], ["players", "Pioneers"], ["trains", "Trains"], ["drones", "Drones"], ["vehicles", "Vehicles"],
    ["buildings", "Machines"], ["generators", "Power"], ["extractors", "Miners"], ["containers", "Storage"], ["stations", "Stations"],
    ["belts", "Belts"], ["pipes", "Pipes"], ["rails", "Rails"], ["builds", "Foundations & footprints"],
  ];
  // footprints sit under belts and dots, in their own pane and canvas
  map.createPane("foot").style.zIndex = 390;
  const footCanvas = L.canvas({ pane: "foot", padding: 0.3 });
  const group = {}; LAYERS.forEach(([k]) => (group[k] = k === "art" ? art : L.layerGroup().addTo(map)));
  const hl = L.layerGroup().addTo(map);
  const off = JSON.parse(localStorage.getItem("ace-satisfactory-layers") || '["pipes"]');
  off.forEach((k) => group[k] && map.removeLayer(group[k]));
  function drawLayerPanel() {
    const count = { players: (data?.players || []).filter((p) => p.online).length, trains: data?.trains?.length, drones: data?.drones?.length,
      vehicles: data?.vehicles?.length, buildings: data?.buildings?.length, generators: data?.generators?.length, extractors: data?.extractors?.length,
      containers: data?.containers?.length, stations: data?.stations?.length, belts: data?.logistics?.belts?.length, pipes: data?.logistics?.pipes?.length,
      rails: data?.logistics?.rails?.length, builds: world?.buildings?.length, ...extraCount };
    $("layers").innerHTML = `<button class="ttl" id="ltoggle">Layers <span>${$("layers").classList.contains("shut") ? "▸" : "▾"}</span></button>` + LAYERS.map(([k, n]) =>
      `<label><input type="checkbox" data-l="${k}" ${map.hasLayer(group[k]) ? "checked" : ""}><span class="sw" style="background:${C[k] || "linear-gradient(135deg,#6b8f5a,#a08a5a)"}"></span>${n}<span class="n">${count[k] ? num(count[k], 0) : ""}</span></label>`).join("");
  }
  if (innerWidth <= 720) $("layers").classList.add("shut");
  $("layers").addEventListener("click", (e) => { if (e.target.closest("#ltoggle")) { $("layers").classList.toggle("shut"); drawLayerPanel(); } });
  $("layers").addEventListener("change", (e) => {
    const k = e.target.dataset.l; if (!k) return;
    e.target.checked ? map.addLayer(group[k]) : map.removeLayer(group[k]);
    localStorage.setItem("ace-satisfactory-layers", JSON.stringify(LAYERS.map(([k]) => k).filter((k) => !map.hasLayer(group[k]))));
  });
  map.on("mousemove", (e) => { $("coords").textContent = `X ${num(e.latlng.lng, 0)} m · Y ${num(-e.latlng.lat, 0)} m`; });
  map.on("mouseout", () => ($("coords").textContent = "Scroll to zoom · drag to move"));
  $("coords").textContent = "Scroll to zoom · drag to move";

  const pop = (html) => ({ html, opts: { closeButton: true, autoPan: true, maxWidth: 280 } });
  const radius = () => Math.max(2.5, Math.min(7, 3 + map.getZoom() * 1.3));
  function dots(layer, list, info) {
    group[layer].clearLayers();
    (list || []).forEach((p) => {
      if (p.x == null) return;
      const m = L.circleMarker(LL(p), { radius: radius(), color: "#0b0b10", weight: 1, fillColor: C[layer], fillOpacity: .95 });
      const pp = pop(info(p)); m.bindPopup(pp.html, pp.opts); m.addTo(group[layer]);
    });
  }
  // A belt or pipe ends at the machine's port (2-3 m from a smelter's middle, ~8 m from a miner's), but a machine is
  // drawn as one dot at its middle, so the line stopped short of it. Join each loose end to the machine it plugs into.
  const PORT_REACH = 1000; // cm: furthest a port sits from its machine's middle (Miner Mk.1 output is 8 m out)
  function plugs() {
    return ["buildings", "generators", "extractors", "containers", "stations"].flatMap((k) => (data?.[k] || []).filter((p) => p.x != null));
  }
  function joinEnd(x, y, near) {
    let best = null, bd = PORT_REACH * PORT_REACH;
    for (const p of near) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  }
  // ---------------- footprints from /world ----------------
  // x,y = middle of the building's clearance box (cm), w along its own X, l along its own Y, yaw turns X towards Y
  const STRUCT = /Foundation|Ramp|Floor|Quarter|Corner|Catwalk|Walkway|Stair|Frame|Ladder|Pillar|Beam|Support|Wall|Fence|Railing|Barrier|Window|Gate|Door|Roof/i;
  const KIND = [["extractors", /Miner|OilPump|Fracking|WaterPump|ResourceWell/i], ["generators", /Generator|Reactor/i],
    ["stations", /Station|Docking|DroneTerminal|TruckStation/i], ["containers", /Storage|Container|Locker|Silo|Depot|FluidBuffer|PipeStorage/i],
    ["buildings", /Smelter|Foundry|Constructor|Assembler|Manufacturer|Refinery|Blender|Packager|Particle|Hadron|Quantum|Encoder|Converter/i]];
  const kindOf = (cls) => (STRUCT.test(cls) ? "struct" : (KIND.find(([, re]) => re.test(cls)) || ["other"])[0]);
  const pretty = (cls) => String(cls || "Building").replace(/^(Build|BUILD|BP)_/, "").replace(/_C$/, "").replace(/_01$/, "")
    .replace(/Mk(\d)/gi, " Mk.$1").replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
  function corners(b) {
    const a = ((b.yaw || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), hw = (b.w || 100) / 2, hl = (b.l || 100) / 2;
    return [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([dx, dy]) => LL({ x: b.x + dx * c - dy * s, y: b.y + dx * s + dy * c }));
  }
  function footprints() {
    group.builds.clearLayers();
    if (!world) return;
    const list = world.buildings.filter((b) => b.x != null && b.w && b.l).sort((a, b) => (a.z || 0) - (b.z || 0));   // higher floors on top
    for (const b of list) {
      const k = kindOf(b.cls), sw = world.colors[b.sw] || [];
      const st = k === "struct"
        ? { color: "#2a2b30", weight: 1, opacity: .7, fillColor: sw[0] && sw[0] !== "#000000" ? sw[0] : C.builds, fillOpacity: .8 }
        : { color: C[k] || "#c9c4b8", weight: 1.2, opacity: .9, fillColor: C[k] || "#c9c4b8", fillOpacity: .28 };
      const pg = L.polygon(corners(b), { ...st, renderer: footCanvas, interactive: k === "struct" || k === "other" });
      if (k === "struct" || k === "other") { const pp = pop(`<b>${esc(pretty(b.cls))}</b><div class="sub">${num(b.w / 100)} × ${num(b.l / 100)} m · ${num(b.h / 100)} m tall</div>`); pg.bindPopup(pp.html, pp.opts); }
      pg.addTo(group.builds);
    }
  }
  // a spline from /world: points are [x,y,z, arrive tangent xyz, leave tangent xyz]; curve it like the game (Hermite)
  function splineXY(pts) {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const A = pts[i], B = pts[i + 1], dx = B[0] - A[0], dy = B[1] - A[1], len = Math.hypot(dx, dy);
      const t0 = A.length >= 9 ? [A[6], A[7]] : [dx, dy], t1 = B.length >= 9 ? [B[3], B[4]] : [dx, dy];
      const bent = len > 1 && [t0, t1].some((t) => { const m = Math.hypot(t[0], t[1]); return m > 1e-3 && (t[0] * dx + t[1] * dy) / (m * len) < 0.9995; });
      const n = bent ? Math.max(6, Math.min(40, Math.ceil(len / 100))) : 1;
      for (let k = i ? 1 : 0; k <= n; k++) {
        const u = k / n, u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
        out.push([h00 * A[0] + h10 * t0[0] + h01 * B[0] + h11 * t1[0], h00 * A[1] + h10 * t0[1] + h01 * B[1] + h11 * t1[1]]);
      }
    }
    return out;
  }
  const worldLines = (k) => (world && Array.isArray(world[k]) && world[k].some((l) => l.pts?.length > 1) ? world[k].map((l) => ({ pts: splineXY(l.pts) })) : null);

  function lines(layer, list, w) {
    group[layer].clearLayers();
    const near = layer === "rails" ? [] : plugs();
    const all = (list || []).map((l) => {
      const f = l.pts ? l.pts.flat() : [l.x0, l.y0, l.x1, l.y1]; const xy = [];
      for (let i = 0; i + 1 < f.length; i += 2) xy.push({ x: f[i], y: f[i + 1] });
      if (xy.length > 1 && near.length) {
        const a = joinEnd(xy[0].x, xy[0].y, near), b = joinEnd(xy[xy.length - 1].x, xy[xy.length - 1].y, near);
        if (a) xy.unshift(a);
        if (b && b !== a) xy.push(b);
      }
      return xy.map(LL);
    }).filter((l) => l.length > 1);
    if (all.length) L.polyline(all, { color: C[layer], weight: w, opacity: .85, interactive: false, lineCap: "round" }).addTo(group[layer]);
  }
  // movers (players, trains, drones, vehicles) glide between snapshots
  const movers = new Map();
  function mover(layer, key, p, icon, html) {
    let m = movers.get(layer + key);
    const to = LL(p);
    if (!m) {
      m = { mk: L.marker(to, { icon, keyboard: false, riseOnHover: true }), from: to, to, t: performance.now() };
      m.mk.bindPopup(html, { maxWidth: 280 }); movers.set(layer + key, m);
    } else {
      m.from = m.mk.getLatLng(); m.to = to; m.t = performance.now(); m.mk.setIcon(icon); m.mk.setPopupContent(html);
    }
    m.seen = true; m.layer = layer;
    if (!group[layer].hasLayer(m.mk)) m.mk.addTo(group[layer]);
  }
  function sweep() { movers.forEach((m, k) => { if (!m.seen) { group[m.layer].removeLayer(m.mk); movers.delete(k); } m.seen = false; }); }
  (function glide() {
    const now = performance.now();
    movers.forEach((m) => { const k = Math.min(1, (now - m.t) / POLL); if (k < 1 || !m.mk.getLatLng().equals(m.to)) m.mk.setLatLng(L.latLng(m.from.lat + (m.to.lat - m.from.lat) * k, m.from.lng + (m.to.lng - m.from.lng) * k)); });
    requestAnimationFrame(glide);
  })();
  const stopsHtml = (t) => `<div class="stops">${(t.stops || []).map((s, i) => `<span class="${i === t.currentStop ? "now" : ""}">${esc(s.station || s)}</span>`).join("")}</div>`;

  let fitted = false;
  function drawMap() {
    if (!data) return;
    const lg = data.logistics || {};
    footprints();
    lines("rails", worldLines("rails") || lg.rails, 4); lines("pipes", worldLines("pipes") || lg.pipes, 3); lines("belts", worldLines("belts") || lg.belts, 3);
    dots("buildings", data.buildings, (b) => `<b>${esc(b.name)}</b><div class="sub">${esc(b.recipe || "No recipe set")}</div>${b.producing ? '<span class="tag ok">working</span>' : '<span class="tag bad">idle</span>'} ${num((b.potential || 0) * 100, 0)}% clock` +
      (b.outputs.length ? `<div>Makes ${b.outputs.map((o) => `${num(o.perMin)} ${esc(o.item)}/min`).join(", ")}</div>` : ""));
    dots("generators", data.generators, (x) => `<b>${esc(x.name)}</b><div class="sub">${esc(x.fuel || "")}</div>${mw(x.powerMW)} of ${mw(x.maxMW)}`);
    dots("extractors", data.extractors, (x) => `<b>${esc(x.name)}</b><div class="sub">${esc(x.resource || "")} · ${esc(x.purity || "?")} node</div>${num(x.perMin)}/min ${x.producing ? '<span class="tag ok">running</span>' : '<span class="tag bad">stopped</span>'}`);
    dots("containers", data.containers, (x) => `<b>${esc(x.name)}</b><div class="sub">${x.used ?? "–"}/${x.slots ?? "–"} slots</div>${cargo(x.items) || "Empty"}`);
    dots("stations", data.stations, (x) => `<b>${esc(x.name)}</b><div class="sub">${esc(x.kind)} station</div>${cargo(x.cargo)}`);
    (data.players || []).forEach((p) => p.x != null && mover("players", p.name, p,
      L.divIcon({ className: "", html: `<div class="pin ${p.online ? "" : "off"}"><div class="dot"></div><div class="lbl">${esc(p.name)}</div></div>`, iconSize: [12, 12], iconAnchor: [6, 6] }),
      `<b>${esc(p.name)}</b><div class="sub">${p.online ? "Online now" : "Offline · last spot"}</div>`));
    (data.trains || []).forEach((t, i) => t.x != null && mover("trains", t.name || i, t,
      L.divIcon({ className: "", html: `<div class="mover"><div class="body">T</div><div class="lbl">${esc(t.name || "")}</div></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
      `<b>${esc(t.name || "Train")}</b><div class="sub">${num(Math.abs(t.speed || 0), 0)} km/h · ${esc(t.status || "")}</div>${stopsHtml(t)}${cargo(t.cargo) || "Empty"}`));
    (data.drones || []).forEach((d, i) => d.x != null && mover("drones", i, d,
      L.divIcon({ className: "", html: `<div class="mover drone"><div class="body">D</div></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
      `<b>Drone</b><div class="sub">${esc(d.home || "?")} → ${esc(d.destination || "–")}</div>${cargo(d.cargo) || "Empty"}`));
    (data.vehicles || []).forEach((v, i) => v.x != null && mover("vehicles", (v.name || "") + i, v,
      L.divIcon({ className: "", html: `<div class="mover vehicle"><div class="body">V</div></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }),
      `<b>${esc(v.name || "Vehicle")}</b><div class="sub">${num(v.speed, 0)} km/h${v.selfDriving ? " · self-driving" : ""}</div>`));
    sweep();
    drawHighlights();
    drawLayerPanel();
    if (!fitted) {
      fitted = true;
      const pts = [...(data.buildings || []), ...(data.extractors || []), ...(data.players || [])].filter((p) => p.x != null).map(LL);
      if (pts.length) map.flyToBounds(L.latLngBounds(pts).pad(0.6), { ...PAD(), maxZoom: -0.75, duration: 1.2 });
    }
  }
  map.on("zoomend", () => LAYERS.forEach(([k]) => group[k].eachLayer && group[k].eachLayer((l) => l.setRadius && l.setRadius(radius()))));

  // ---------------- side panel ----------------
  const extraTabs = {}, extraCount = {};   // filled by plug-ins through AceMap.addTab / setCount (see the end of this file)
  let tab = (location.hash.slice(1) || "overview"); if (tab === "3d") tab = "overview";
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    tab = b.dataset.tab; window.history.replaceState(null, "", "#" + tab); renderPanel();
  });
  $("fold").onclick = () => { $("side").classList.add("folded"); $("unfold").hidden = false; };
  $("unfold").onclick = () => { $("side").classList.remove("folded"); $("unfold").hidden = true; };

  function render() {
    const d = data;
    if (d) document.dispatchEvent(new CustomEvent("acesat", { detail: d }));
    const st = $("status");
    if (!d) { st.className = "status off"; st.querySelector("span").textContent = "Server offline · no data yet"; }
    else if (live) { st.className = "status ok"; st.querySelector("span").textContent = `Online · ${(d.players || []).filter((p) => p.online).length} playing · updated ${new Date(d.at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`; }
    else { st.className = "status off"; st.querySelector("span").textContent = `Offline · showing the factory from ${ago(d.at)}`; }
    if (d?.server?.name) { $("name").textContent = d.server.name; document.title = d.server.name + " · ACE Satisfactory map"; }
    const s = d?.server || {};
    const use = sum(d?.power, "consumed"), cap = sum(d?.power, "capacity");
    $("kpis").innerHTML = [
      [d?.power?.length ? `${num(use, 0)} / ${num(cap, 0)} MW` : "No grid", "Power used", d?.power?.length ? meter(use, cap) : ""],
      [`${(d?.players || []).filter((p) => p.online).length}`, "Pioneers online", ""],
      [num((d?.buildings || []).length, 0), "Machines", ""],
      [s.techTier != null ? `Tier ${s.techTier}` : "–", s.playedSeconds != null ? hours(s.playedSeconds) + " played" : "Progress", ""],
    ].map(([v, k, x]) => `<div class="kpi"><b>${v}</b><span>${k}</span>${x}</div>`).join("");
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    renderPanel();
    drawMap();
    drawLayerPanel();
  }
  function meter(used, cap) {
    const p = cap ? Math.min(100, (used / cap) * 100) : 0;
    return `<div class="meter"><i class="${p > 95 ? "bad" : p > 80 ? "warn" : ""}" style="width:${p}%"></i></div>`;
  }
  const focus = (p) => p && p.x != null && map.flyTo(LL(p), Math.max(map.getZoom(), 1), { duration: .8 });

  function renderPanel() {
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    const d = data, P = $("panel");
    if (!d) { P.innerHTML = empty("Nothing from the server yet. The map is ready; the factory appears here once the server answers."); return; }
    ({ overview, production: prod, power, factory, storage, trains, ...extraTabs }[tab] || overview)(d, P);
  }
  function overview(d, P) {
    const on = (d.players || []).filter((p) => p.online), offl = (d.players || []).filter((p) => !p.online);
    const sk = d.sink || {};
    P.innerHTML = `<h3>Pioneers</h3>` + ((d.players || []).length ? [...on, ...offl].map((p, i) =>
        `<div class="row click" data-p="${i}"><span>${esc(p.name)}</span><span class="tag ${p.online ? "ok" : ""}">${p.online ? "online" : "offline"}</span></div>`).join("") : empty("Nobody has joined yet."))
      + `<h3>Power, last hour</h3>` + (hist.length > 1 ? `<canvas class="chart" id="ch"></canvas><div class="legend2"><span><i style="background:#ffc94d"></i>Made</span><span><i style="background:#51cf66"></i>Used</span></div>` : empty(d.power.length ? "The chart fills in as the page stays open." : "No power grid yet."))
      + `<h3>Top production</h3>` + (d.production.length ? d.production.slice(0, 6).map((r) => `<div class="row"><span>${esc(r.item)}</span><span class="r">${num(r.made)}/min</span></div>`).join("") : empty("No machines running yet."))
      + `<h3>AWESOME Sink</h3><div class="row"><span>Coupons to spend</span><span class="r">${num(sk.coupons, 0)}</span></div><div class="row"><span>Points to the next</span><span class="r">${num(sk.pointsToNextCoupon, 0)}</span></div>`
      + `<h3>Everything built</h3>` + builtList(d, 8);
    const list = [...on, ...offl];
    P.querySelectorAll("[data-p]").forEach((r) => (r.onclick = () => focus(list[+r.dataset.p])));
    chart($("ch"));
  }
  function builtList(d, n) {
    const c = Object.entries(d.logistics?.counts || {}).sort((a, b) => b[1] - a[1]);
    return c.length ? c.slice(0, n).map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span class="r">${num(v, 0)}</span></div>`).join("") : empty("Nothing built yet.");
  }
  function prod(d, P) {
    P.innerHTML = `<input class="q" id="pq" placeholder="Find an item">
      <p class="note">Items per minute from every running machine and miner. Red means more is used than made.</p><div id="pt"></div>`;
    const draw = () => {
      const f = $("pq").value.trim().toLowerCase(), rows = d.production.filter((r) => !f || r.item.toLowerCase().includes(f));
      $("pt").innerHTML = rows.length ? `<table class="t"><tr><th>Item</th><th class="n">Made</th><th class="n">Used</th><th class="n">Spare</th></tr>` +
        rows.map((r) => `<tr><td>${esc(r.item)}</td><td class="n">${num(r.made)}</td><td class="n">${num(r.used)}</td><td class="n ${r.net < -0.01 ? "neg" : r.net > 0.01 ? "pos" : ""}">${r.net > 0 ? "+" : ""}${num(r.net)}</td></tr>`).join("") + `</table>`
        : empty(d.buildings.length ? "Nothing matches." : "Nothing is being made yet. Set a recipe on a machine and it shows up here.");
    };
    $("pq").oninput = draw; draw();
  }
  function power(d, P) {
    const gens = new Map(); (d.generators || []).forEach((x) => { const k = x.name + "|" + (x.fuel || ""); if (!gens.has(k)) gens.set(k, []); gens.get(k).push(x); });
    P.innerHTML = `<h3>Last hour</h3>` + (hist.length > 1 ? `<canvas class="chart" id="ch"></canvas><div class="legend2"><span><i style="background:#ffc94d"></i>Made</span><span><i style="background:#51cf66"></i>Used</span></div>` : empty("The chart fills in as the page stays open."))
      + `<h3>Grids</h3>` + (d.power.length ? d.power.map((c) => `<div class="card"><b>Grid ${esc(c.id)}</b><div class="row"><span>Using</span><span class="r">${mw(c.consumed)} of ${mw(c.capacity)}</span></div>${meter(c.consumed, c.capacity)}<div class="row"><span>Making</span><span class="r">${mw(c.produced)}</span></div><div class="row"><span>Max use</span><span class="r ${c.maxUse > c.capacity ? "neg" : ""}">${mw(c.maxUse)}</span></div></div>`).join("") : empty("No power grid yet."))
      + `<h3>Generators</h3>` + (gens.size ? `<table class="t"><tr><th>Generator</th><th class="n">On</th><th class="n">Making</th></tr>` + [...gens.values()].map((l) => `<tr><td>${esc(l[0].name)}<div class="note" style="margin:0">${esc(l[0].fuel || "")}</div></td><td class="n">${l.filter((x) => x.producing).length}/${l.length}</td><td class="n">${mw(sum(l, "powerMW"))}</td></tr>`).join("") + `</table>` : empty("No generators yet."));
    chart($("ch"));
  }
  function factory(d, P) {
    const by = new Map(); (d.buildings || []).forEach((b) => { if (!by.has(b.name)) by.set(b.name, []); by.get(b.name).push(b); });
    const ex = new Map(); (d.extractors || []).forEach((e) => { const k = e.resource || "?"; if (!ex.has(k)) ex.set(k, []); ex.get(k).push(e); });
    P.innerHTML = `<h3>Machines</h3>` + (by.size ? `<table class="t"><tr><th>Machine</th><th class="n">Working</th><th class="n">Idle</th></tr>` +
        [...by.entries()].sort((a, b) => b[1].length - a[1].length).map(([n, l]) => { const w = l.filter((b) => b.producing && !b.paused).length; return `<tr class="click" data-m="${esc(n)}"><td>${esc(n)}</td><td class="n">${w}</td><td class="n ${l.length - w ? "neg" : ""}">${l.length - w}</td></tr>`; }).join("") + `</table>` : empty("No machines yet."))
      + `<h3>Mined per minute</h3>` + (ex.size ? `<table class="t"><tr><th>Resource</th><th class="n">Per min</th><th class="n">Miners</th></tr>` +
        [...ex.entries()].map(([r, l]) => `<tr><td>${esc(r)}</td><td class="n">${num(sum(l.filter((e) => e.producing), "perMin"))}</td><td class="n">${l.length}</td></tr>`).join("") + `</table>` : empty("No miners yet."))
      + `<h3>Everything built</h3>` + builtList(d, 100);
    P.querySelectorAll("[data-m]").forEach((r) => (r.onclick = () => { const l = by.get(r.dataset.m); if (l?.length) map.flyToBounds(L.latLngBounds(l.map(LL)).pad(0.5), { maxZoom: 1.5 }); }));
  }
  let findQ = "";
  function holders(f) {
    f = f.toLowerCase(); const out = [];
    (data.containers || []).forEach((c) => (c.items || []).forEach((i) => i.item.toLowerCase().includes(f) && out.push({ ...c, item: i.item, count: i.count, where: c.name })));
    (data.stations || []).forEach((c) => (c.cargo || []).forEach((i) => i.item.toLowerCase().includes(f) && out.push({ ...c, item: i.item, count: i.count, where: c.name })));
    Object.entries(data.storage || {}).forEach(([k, v]) => k.toLowerCase().includes(f) && out.push({ where: "Dimensional Depot", item: k, count: v }));
    return out.sort((a, b) => b.count - a.count);
  }
  function drawHighlights() {
    hl.clearLayers();
    if (!findQ || !data) return;
    holders(findQ).filter((h) => h.x != null).forEach((h) => L.marker(LL(h), { icon: L.divIcon({ className: "", html: '<div class="hl"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false }).addTo(hl));
  }
  function storage(d, P) {
    const depot = Object.entries(d.storage || {});
    P.innerHTML = `<input class="q" id="fq" placeholder="Find an item, e.g. Screws" value="${esc(findQ)}"><div id="ft"></div>
      <h3>Dimensional Depot</h3>` + (depot.length ? depot.slice(0, 40).map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span class="r">${num(v, 0)}</span></div>`).join("") : empty("Nothing uploaded yet."))
      + `<h3>Boxes</h3>` + (d.containers == null ? empty("Needs ACE Stats 1.1 on the server.") : d.containers.filter((c) => (c.items || []).length).length
        ? d.containers.filter((c) => (c.items || []).length).map((c, i) => `<div class="card click" data-c="${i}"><b>${esc(c.name)}</b> <span class="tag">${c.used ?? "–"}/${c.slots ?? "–"}</span><div class="note" style="margin:4px 0 0">${cargo(c.items)}</div></div>`).join("")
        : empty("No storage with anything in it yet."));
    const boxes = (d.containers || []).filter((c) => (c.items || []).length);
    P.querySelectorAll("[data-c]").forEach((r) => (r.onclick = () => focus(boxes[+r.dataset.c])));
    const draw = () => {
      findQ = $("fq").value.trim();
      const h = findQ ? holders(findQ) : [];
      $("ft").innerHTML = !findQ ? `<p class="note">Lights up every box and station holding it on the map.</p>` : h.length
        ? h.map((x, i) => `<div class="row click" data-h="${i}"><span>${esc(x.where)}<div class="note" style="margin:0">${esc(x.item)}</div></span><span class="r">${num(x.count, 0)}</span></div>`).join("")
        : empty("Not in any storage.");
      $("ft").querySelectorAll("[data-h]").forEach((r) => (r.onclick = () => focus(h[+r.dataset.h])));
      drawHighlights();
    };
    $("fq").oninput = draw; draw();
  }
  function trains(d, P) {
    P.innerHTML = `<h3>Trains</h3>` + ((d.trains || []).length ? d.trains.map((t, i) => `<div class="card click" data-t="${i}"><b>${esc(t.name || "Train")}</b> <span class="tag ${/derail|power/i.test(t.status || "") ? "bad" : "ok"}">${esc(t.status || (t.speed ? "moving" : "stopped"))}</span>
        <div class="note" style="margin:2px 0">${num(Math.abs(t.speed || 0), 0)} km/h${t.selfDriving === false ? " · manual" : ""}</div>${stopsHtml(t)}<div class="note" style="margin:0">${cargo(t.cargo) || "Empty"}</div></div>`).join("") : empty("No trains yet."))
      + `<h3>Drones</h3>` + ((d.drones || []).length ? d.drones.map((x, i) => `<div class="row click" data-d="${i}"><span>${esc(x.home || "?")} → ${esc(x.destination || "–")}<div class="note" style="margin:0">${cargo(x.cargo) || "Empty"}</div></span><span class="tag">${esc(x.state || "")}</span></div>`).join("") : empty("No drones yet."))
      + `<h3>Stations</h3>` + ((d.stations || []).length ? d.stations.map((x, i) => `<div class="row click" data-s="${i}"><span>${esc(x.name)}</span><span class="tag">${esc(x.kind)}</span></div>`).join("") : empty("No stations yet."))
      + `<h3>Vehicles</h3>` + ((d.vehicles || []).length ? d.vehicles.map((x, i) => `<div class="row click" data-v="${i}"><span>${esc(x.name)}</span><span class="r">${num(x.speed, 0)} km/h</span></div>`).join("") : empty("No vehicles yet."));
    [["t", d.trains], ["d", d.drones], ["s", d.stations], ["v", d.vehicles]].forEach(([k, l]) => P.querySelectorAll(`[data-${k}]`).forEach((r) => (r.onclick = () => focus(l[+r.dataset[k]]))));
  }

  function chart(cv) {
    if (!cv) return;
    const h = hist, dpr = devicePixelRatio || 1;
    const W = (cv.width = cv.clientWidth * dpr), H = (cv.height = cv.clientHeight * dpr), x = cv.getContext("2d");
    const max = Math.max(1, ...h.map((r) => Math.max(r[1], r[2]))) * 1.15, t0 = h[0][0], t1 = h[h.length - 1][0] || t0 + 1;
    x.strokeStyle = "rgba(255,255,255,.06)"; x.lineWidth = 1;
    for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(0, (H * i) / 4); x.lineTo(W, (H * i) / 4); x.stroke(); }
    const line = (i, col, fill) => {
      x.beginPath();
      h.forEach((r, j) => { const px = ((r[0] - t0) / (t1 - t0 || 1)) * W, py = H - (r[i] / max) * H; j ? x.lineTo(px, py) : x.moveTo(px, py); });
      x.strokeStyle = col; x.lineWidth = 2 * dpr; x.stroke();
      if (fill) { x.lineTo(W, H); x.lineTo(0, H); x.closePath(); x.fillStyle = fill; x.fill(); }
    };
    line(1, "#ffc94d", "rgba(255,201,77,.08)"); line(2, "#51cf66");
    x.fillStyle = "#8f8da0"; x.font = `${10 * dpr}px Manrope`; x.fillText(`${num(max / 1.15, 0)} MW`, 4 * dpr, 12 * dpr);
  }

  // ---------------- 3D: walk around the factory (3d/view3d.js, loaded only when opened) ----------------
  let v3 = null;
  async function open3d() {
    if (v3) return;
    const host = $("v3d"); host.hidden = false; document.body.classList.add("in3d");
    const c = map.getCenter();
    try {
      const m = await import((ASSETS || "./") + "3d/view3d.js");
      v3 = m.open3d({ host, assets: ASSETS, api: apiUsed || (LOCAL ? "/api/satisfactory" : APIS[0]), getLive: () => data, start: { x: c.lng * 100, y: -c.lat * 100 },
        sample: SAMPLE && sampleWorld ? { world: sampleWorld } : null,
        onClose: (p) => { v3 = null; host.hidden = true; document.body.classList.remove("in3d"); if (location.hash === "#3d") history.replaceState(null, "", "#" + tab); map.invalidateSize(); if (p) map.setView(LL(p), Math.max(map.getZoom(), 0.5)); } });
      window.AceSat3D = v3; history.replaceState(null, "", "#3d");
    } catch (e) { host.hidden = true; document.body.classList.remove("in3d"); console.error(e); alert("The 3D view couldn't start in this browser."); }
  }
  // 3D view switched off (person, Dec 23: "too gimmicky"); open3d() and satisfactory/3d/ stay in the repo
  if ($("go3d")) $("go3d").onclick = open3d;

  render();
  // ---------------- blueprints: link to the library, and "Will it fit?" (?fit=<name>) ----------------
  const BP = location.hostname === "map.aceclan.lol" ? "https://games.aceclan.lol/satisfactory/blueprints/" : ASSETS + "blueprints/";
  const bpLink = document.createElement("a");
  bpLink.className = "bplink"; bpLink.href = BP; bpLink.textContent = "Blueprints";
  document.querySelector(".brand > div").appendChild(bpLink);
  // once the server's mod serves the library itself (ACE Stats 1.3.0), keep people on map.aceclan.lol/blueprints
  if (location.hostname === "map.aceclan.lol") fetch("/api/blueprints", { method: "GET", cache: "no-store" }).then((r) => { if (r.ok) bpLink.href = "/blueprints"; }).catch(() => {});
  // factory planner: map.aceclan.lol/recipe once the mod serves it (ACE Stats 1.7.0), otherwise the copy on this site
  const rcLink = document.createElement("a");
  rcLink.className = "bplink"; rcLink.textContent = "Recipes";
  rcLink.href = location.hostname === "map.aceclan.lol" ? "https://games.aceclan.lol/satisfactory/recipe/" : ASSETS + "recipe/";
  document.querySelector(".brand > div").appendChild(rcLink);
  if (location.hostname === "map.aceclan.lol") fetch("/recipe", { method: "GET", cache: "no-store" }).then((r) => { if (r.ok) rcLink.href = "/recipe"; }).catch(() => {});
  // ---------------- plug-ins: other files (resources.js) add their own layers and side-panel tabs ----------------
  // addLayer(key, name, colour, { startOff }) -> a Leaflet layer group that the Layers box switches on and off.
  //   startOff: hidden the first time someone sees it (busy layers like collectibles); after that their choice sticks.
  // addTab(key, label, render) -> a tab button; render(data, panelElement) draws it, same as the built-in tabs.
  // setCount(key, n) -> the small number beside a layer's name in the Layers box.
  const KNOWN = "ace-satisfactory-layers-known";
  function addLayer(k, name, color, o = {}) {
    let known = []; try { known = JSON.parse(localStorage.getItem(KNOWN) || "[]"); } catch (e) {}
    if (!known.includes(k)) {   // first visit since this layer was added: remember it, and start it hidden if asked
      known.push(k); localStorage.setItem(KNOWN, JSON.stringify(known));
      if (o.startOff && !off.includes(k)) { off.push(k); localStorage.setItem("ace-satisfactory-layers", JSON.stringify(off)); }
    }
    LAYERS.push([k, name]); C[k] = color;
    group[k] = L.layerGroup(); if (!off.includes(k)) group[k].addTo(map);
    drawLayerPanel();
    return group[k];
  }
  function addTab(k, label, render) {
    extraTabs[k] = render;
    const b = document.createElement("button"); b.dataset.tab = k; b.textContent = label; $("tabs").appendChild(b);
    if (tab === k) renderPanel();   // the page was opened straight on this tab (#resources)
  }
  const setCount = (k, n) => { extraCount[k] = n; drawLayerPanel(); };
  // focus(p): fly the map to anything with x, y in game centimetres; LL(p): the same point as a Leaflet latLng
  window.AceMap = { map, L, assets: ASSETS, get api() { return apiUsed; }, get data() { return data; }, get sample() { return SAMPLE; },
    addLayer, addTab, setCount, LL, focus, esc, num, rerender: renderPanel, get tab() { return tab; } };
  document.dispatchEvent(new CustomEvent("acemap"));
  if (q.get("fit")) {
    const add = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = ASSETS + src; s.onload = ok; s.onerror = no; document.body.appendChild(s); });
    add("../shared/vendor/satisfactory-file-parser.min.js").then(() => add("blueprints/analyze.js")).then(() => add("blueprints/fit.js")).catch(() => {});
  }

  load();
  setInterval(load, POLL);
})();
