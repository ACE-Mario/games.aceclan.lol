// Explore tools for the Loser Inc live map (map.aceclan.lol and games.aceclan.lol/satisfactory).
//
// What it adds:
//   * Belt trace: click a machine and every belt back to the machines feeding it lights up blue, every belt forward to
//     the machines it feeds lights up gold, and the popup says how many machines are on each side.
//     Uses /world belts (ACE Stats 1.3+): each belt's from/to building ids when the mod sends them, otherwise its two
//     spline ends joined to the building (or lift) they sit in. Splitters, mergers and lifts pass the trace through.
//   * Area: Shift + drag on the map (or the ▭ button, then drag; works with a finger too) draws a box. The Area tab
//     then shows what's inside: machines working / idle, power made, what comes in from outside the box, what goes
//     out, storage, and "Open in planner", which opens the factory planner (/recipe) on Best recipes with the box's
//     outputs as the wish list and its inputs as free supplies.
//   * Search: one box in the side panel for pioneers, trains, stations, machines (by recipe, machine or item made),
//     miners, generators, items in storage, resource nodes (from resources.js) and "X, Y" coordinates.
//
// Loaded after app.js, which hands over its map and helpers as window.AceMap (see the end of app.js).
(() => {
  "use strict";
  if (window.AceMap) start(window.AceMap); else document.addEventListener("acemap", () => start(window.AceMap), { once: true });

  function start(M) {
    const { map, L, LL, esc, num } = M;
    const $ = (id) => document.getElementById(id);

    // =====================================================================================
    // Belt trace
    // =====================================================================================
    const traceLayer = L.layerGroup().addTo(map);
    map.createPane("trace").style.zIndex = 420;     // above belts and dots, under popups
    const traceCanvas = L.canvas({ pane: "trace", padding: 0.3 });
    const NODE_KINDS = ["buildings", "generators", "extractors", "containers", "stations"];
    const isMachine = (b) => { const k = M.kindOf(b.cls); return k !== "struct" && k !== "other"; };
    let graph = null, graphKey = "";

    // Nodes = every non-structure building plus every lift. Edges = belts (pipes too: fluids feed machines as well).
    function buildGraph() {
      const w = M.world;
      if (!w) return null;
      const key = w.v + "|" + w.at;
      if (graph && graphKey === key) return graph;
      const nodes = [], byId = new Map(), CELL = 3000, bucket = new Map();
      const addNode = (n) => {
        nodes.push(n); if (n.id != null) byId.set(n.id, n);
        const k = Math.floor(n.x / CELL) + "," + Math.floor(n.y / CELL);
        if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push(n);
      };
      for (const b of w.buildings) if (b.x != null && M.kindOf(b.cls) !== "struct") addNode({ id: b.id, x: b.x, y: b.y, b, out: [], in: [] });
      for (const l of w.lifts || []) if (l.x != null) addNode({ id: l.id, x: l.x, y: l.y, lift: l, out: [], in: [] });
      // the node a loose belt end plugs into: the building whose footprint it touches, else a lift within 1.5 m
      const nodeAt = (x, y) => {
        const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
        let best = null, bd = Infinity;
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const n of bucket.get(cx + i + "," + (cy + j)) || []) {
          const d = (n.x - x) ** 2 + (n.y - y) ** 2;
          const ok = n.b ? M.inside(n.b, x, y, 150) : d < 150 * 150;
          if (ok && d < bd) { bd = d; best = n; }
        }
        return best;
      };
      const edges = [];
      for (const [kind, list] of [["belt", w.belts || []], ["pipe", w.pipes || []]]) for (const l of list) {
        if (!l.pts || l.pts.length < 2) continue;
        const a = l.pts[0], z = l.pts[l.pts.length - 1];
        const from = (l.from != null && l.from >= 0 && byId.get(l.from)) || nodeAt(a[0], a[1]);
        const to = (l.to != null && l.to >= 0 && byId.get(l.to)) || nodeAt(z[0], z[1]);
        const e = { kind, l, from, to };
        edges.push(e);
        if (from) from.out.push(e);
        if (to && to !== from) to.in.push(e);
      }
      graph = { nodes, edges, nodeOfBuilding: new Map(nodes.filter((n) => n.b).map((n) => [n.b, n])) };
      graphKey = key;
      return graph;
    }
    // Walk belts one way from a node; machines stop nothing (the whole chain lights up), but each node is visited once.
    function walk(start, dir) {
      const seen = new Set([start]), belts = new Set(), machines = new Set(), next = [start];
      while (next.length) {
        const n = next.pop();
        for (const e of dir === "down" ? n.out : n.in) {
          belts.add(e);
          const m = dir === "down" ? e.to : e.from;
          if (!m || seen.has(m)) continue;
          seen.add(m);
          if (m.b && isMachine(m.b)) machines.add(m);
          next.push(m);
        }
      }
      return { belts, machines };
    }
    // machines directly next to this one (first machine reached along each belt, through splitters/mergers/lifts)
    function neighbours(start, dir) {
      const out = new Set(), seen = new Set([start]), next = [start];
      while (next.length) {
        const n = next.pop();
        for (const e of dir === "down" ? n.out : n.in) {
          const m = dir === "down" ? e.to : e.from;
          if (!m || seen.has(m)) continue;
          seen.add(m);
          if (m.b && isMachine(m.b)) out.add(m); else next.push(m);
        }
      }
      return out;
    }
    const COL = { up: "#4dd6ff", down: "#ffd43b" };
    function drawTrace(node) {
      traceLayer.clearLayers();
      const up = walk(node, "up"), down = walk(node, "down");
      const line = (e, col) => {
        const ll = M.splineLL(e.l.pts);
        L.polyline(ll, { renderer: traceCanvas, color: "#000", weight: 8, opacity: .45, interactive: false, lineCap: "round" }).addTo(traceLayer);
        L.polyline(ll, { renderer: traceCanvas, color: col, weight: 4.5, opacity: 1, interactive: false, lineCap: "round", dashArray: e.kind === "pipe" ? "6 6" : null }).addTo(traceLayer);
      };
      up.belts.forEach((e) => line(e, COL.up));
      down.belts.forEach((e) => !up.belts.has(e) && line(e, COL.down));
      const outline = (n, col, wt) => n.b && L.polygon(M.corners(n.b), { renderer: traceCanvas, color: col, weight: wt, fill: false, interactive: false }).addTo(traceLayer);
      up.machines.forEach((n) => outline(n, COL.up, 2.5));
      down.machines.forEach((n) => outline(n, COL.down, 2.5));
      outline(node, "#fff", 3.5);
      return { up: up.machines.size, down: down.machines.size, upNext: neighbours(node, "up"), downNext: neighbours(node, "down") };
    }
    const nameOfNode = (n) => { const lv = M.liveOf(n.b); return lv?.item?.name || M.pretty(n.b.cls); };
    document.addEventListener("acesatpick", (ev) => {
      const { wb, popup } = ev.detail;
      const g = buildGraph();
      const node = g && wb && g.nodeOfBuilding.get(wb);
      if (!node || !isMachine(wb)) { traceLayer.clearLayers(); return; }
      const t = drawTrace(node);
      const names = (set) => { const c = new Map(); set.forEach((n) => { const k = nameOfNode(n); c.set(k, (c.get(k) || 0) + 1); }); return [...c].map(([k, v]) => `${v > 1 ? v + " × " : ""}${esc(k)}`).join(", "); };
      // the popup keeps its content as a string, so add the trace lines to that (anything after the marker is the last trace)
      const base = String(popup.getContent() || "").split("<!--trace-->")[0];
      const html = !t.up && !t.down ? `<span class="tnote">No belts plugged in.</span>`
        : `${t.upNext.size ? `<div><i class="up"></i>Fed by ${names(t.upNext)}</div>` : ""}${t.downNext.size ? `<div><i class="down"></i>Feeds ${names(t.downNext)}</div>` : ""}` +
          `<span class="tnote">Lit up: ${t.up} machine${t.up === 1 ? "" : "s"} before it, ${t.down} after it</span>`;
      popup.setContent(base + `<!--trace--><div class="trace">${html}</div>`);
    });
    document.addEventListener("acesatunpick", () => traceLayer.clearLayers());
    document.addEventListener("acesatdraw", () => { graph = null; });   // /world or the snapshot changed: rebuild next time

    // =====================================================================================
    // Area select
    // =====================================================================================
    const KEEP_AREA = "ace-satisfactory-area";
    let area = null;            // L.LatLngBounds of the box
    const areaLayer = L.layerGroup().addTo(map);
    try { const a = JSON.parse(localStorage.getItem(KEEP_AREA) || "null"); if (a) area = L.latLngBounds(a); } catch (e) {}
    const qa = new URLSearchParams(location.search).get("area");    // ?area=x0,y0,x1,y1 (game metres) from a shared link
    if (qa) { const v = qa.split(",").map(Number); if (v.length === 4 && v.every(isFinite)) area = L.latLngBounds([-v[1], v[0]], [-v[3], v[2]]); }
    map.boxZoom.disable();      // Shift + drag is ours now
    let picking = false, drag = null;
    const toolBtn = M.addTool("&#9645;", "Select an area: drag a box (or hold Shift and drag)", () => setPicking(!picking));
    function setPicking(on) {
      picking = on; toolBtn.classList.toggle("on", on);
      map.getContainer().classList.toggle("picking", on);
      if (on) M.toast("Drag a box over part of the factory");
    }
    const box = map.getContainer();
    // capture phase on the map box, so Leaflet's own drag never starts while we draw
    box.addEventListener("pointerdown", (e) => {
      if (!(picking || e.shiftKey) || e.button > 0 || e.target.closest(".leaflet-control, .leaflet-popup")) return;
      e.stopPropagation(); e.preventDefault();
      box.setPointerCapture?.(e.pointerId);
      const a = map.mouseEventToLatLng(e);
      drag = { a, rect: L.rectangle([a, a], { color: "#ffd43b", weight: 2, dashArray: "6 5", fillOpacity: .08, interactive: false }).addTo(map) };
    }, true);
    box.addEventListener("pointermove", (e) => { if (!drag) return; e.stopPropagation(); drag.rect.setBounds(L.latLngBounds(drag.a, map.mouseEventToLatLng(e))); }, true);
    const finish = (e) => {
      if (!drag) return;
      e.stopPropagation();
      const b = drag.rect.getBounds(); map.removeLayer(drag.rect); drag = null;
      const p0 = map.latLngToContainerPoint(b.getNorthWest()), p1 = map.latLngToContainerPoint(b.getSouthEast());
      if (Math.abs(p1.x - p0.x) < 8 || Math.abs(p1.y - p0.y) < 8) return;     // a tap, not a box
      setPicking(false);
      setArea(b);
      M.showTab("area");
      if (document.getElementById("side").classList.contains("folded")) document.getElementById("unfold").click();
      document.getElementById("side").classList.add("open");                  // phones: open the sheet to show it
    };
    box.addEventListener("pointerup", finish, true);
    box.addEventListener("pointercancel", finish, true);
    function setArea(b) {
      area = b;
      try { localStorage.setItem(KEEP_AREA, JSON.stringify(b ? [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]] : null)); } catch (e) {}
      drawArea();
    }
    function drawArea() {
      areaLayer.clearLayers();
      if (area) L.rectangle(area, { color: "#ffd43b", weight: 2, dashArray: "6 5", fill: false, interactive: false }).addTo(areaLayer);
      if (M.tab === "area") M.rerender();
    }
    const inArea = (p) => area && p && p.x != null && area.contains(LL(p)) && M.zOK(p.z);
    // everything in the box, worked out from the snapshot (same maths as the Production tab)
    function summary() {
      const d = M.data || {};
      const pick = (k) => (d[k] || []).filter(inArea);
      const s = { buildings: pick("buildings"), generators: pick("generators"), extractors: pick("extractors"), containers: pick("containers"), stations: pick("stations") };
      const rows = new Map(), row = (i) => { if (!rows.has(i)) rows.set(i, { item: i, made: 0, used: 0 }); return rows.get(i); };
      s.buildings.filter((b) => b.producing && !b.paused).forEach((b) => {
        (b.outputs || []).forEach((o) => (row(o.item).made += +o.perMin || 0));
        (b.inputs || []).forEach((o) => (row(o.item).used += +o.perMin || 0));
      });
      s.extractors.filter((e) => e.producing && e.resource).forEach((e) => (row(e.resource).made += +e.perMin || 0));
      s.flow = [...rows.values()].map((r) => ({ ...r, net: r.made - r.used }));
      s.powerMade = s.generators.reduce((a, g) => a + (+g.powerMW || 0), 0);
      s.powerUse = s.buildings.some((b) => b.powerMW != null) ? s.buildings.reduce((a, b) => a + (+b.powerMW || 0), 0) : null;
      return s;
    }
    const tbl = (rows, head, cell) => `<table class="t"><tr>${head}</tr>${rows.map(cell).join("")}</table>`;
    function renderArea(d, P) {
      if (!area) {
        P.innerHTML = `<h3>Area</h3><p class="note">Hold <b>Shift</b> and drag on the map, or press the ▭ button (bottom right) and drag, to draw a box round part of the factory.
          This tab then shows its machines, power, what goes in, what comes out and what's to spare.</p>
          <button class="abtn" id="arStart">Draw a box</button>`;
        $("arStart").onclick = () => setPicking(true);
        return;
      }
      const s = summary(), sw = area.getSouthWest(), ne = area.getNorthEast();
      const ins = s.flow.filter((r) => r.net < -0.01).sort((a, b) => a.net - b.net);
      const outs = s.flow.filter((r) => r.net > 0.01).sort((a, b) => b.net - a.net);
      const inside = s.flow.filter((r) => r.made > 0.01 && r.used > 0.01);
      const by = new Map(); s.buildings.forEach((b) => { if (!by.has(b.name)) by.set(b.name, []); by.get(b.name).push(b); });
      const work = s.buildings.filter((b) => M.stateOf("buildings", b) === "working").length;
      const stored = new Map(); s.containers.forEach((c) => (c.items || []).forEach((i) => stored.set(i.item, (stored.get(i.item) || 0) + (+i.count || 0))));
      P.innerHTML = `<h3>Area <span class="dim">${num(ne.lng - sw.lng, 0)} × ${num(ne.lat - sw.lat, 0)} m</span></h3>
        <div class="btnrow"><button class="abtn gold" id="arPlan" ${outs.length ? "" : "disabled"}>Open in planner</button><button class="abtn" id="arZoom">Zoom to it</button><button class="abtn" id="arLink">Copy link</button><button class="abtn" id="arClear">Clear</button></div>
        <div class="kpis mini">
          <div class="kpi"><b>${s.buildings.length}</b><span>machines · ${work} working</span></div>
          <div class="kpi"><b>${s.extractors.length}</b><span>miners &amp; pumps</span></div>
          <div class="kpi"><b>${num(s.powerMade, 0)}</b><span>MW made here</span></div>
          <div class="kpi"><b>${s.powerUse == null ? "–" : num(s.powerUse, 0)}</b><span>MW used here</span></div>
        </div>`
        + `<h3>Comes in from outside</h3>` + (ins.length ? tbl(ins, `<th>Item</th><th class="n">Per min</th>`, (r) => `<tr><td>${esc(r.item)}</td><td class="n neg">${num(-r.net)}</td></tr>`) : `<p class="note">Nothing: the box feeds itself (or nothing in it is running).</p>`)
        + `<h3>Goes out (or piles up)</h3>` + (outs.length ? tbl(outs, `<th>Item</th><th class="n">Per min</th>`, (r) => `<tr><td>${esc(r.item)}</td><td class="n pos">+${num(r.net)}</td></tr>`) : `<p class="note">Nothing leaves the box.</p>`)
        + (inside.length ? `<h3>Made and used inside</h3>` + tbl(inside, `<th>Item</th><th class="n">Made</th><th class="n">Used</th><th class="n">Spare</th>`,
            (r) => `<tr><td>${esc(r.item)}</td><td class="n">${num(r.made)}</td><td class="n">${num(r.used)}</td><td class="n ${r.net < -0.01 ? "neg" : r.net > 0.01 ? "pos" : ""}">${r.net > 0 ? "+" : ""}${num(r.net)}</td></tr>`) : "")
        + `<h3>Machines</h3>` + (by.size ? tbl([...by].sort((a, b) => b[1].length - a[1].length), `<th>Machine</th><th class="n">Working</th><th class="n">Not</th>`,
            ([n, l]) => { const w = l.filter((b) => M.stateOf("buildings", b) === "working").length; return `<tr><td>${esc(n)}</td><td class="n">${w}</td><td class="n ${l.length - w ? "neg" : ""}">${l.length - w}</td></tr>`; }) : `<p class="note">No machines in the box.</p>`)
        + (stored.size ? `<h3>In storage here</h3>` + [...stored].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span class="r">${num(v, 0)}</span></div>`).join("") : "");
      $("arClear").onclick = () => setArea(null);
      $("arZoom").onclick = () => map.flyToBounds(area.pad(0.15), { duration: .6 });
      $("arLink").onclick = () => {
        const u = new URL(location.href);
        u.searchParams.set("area", [sw.lng, -ne.lat, ne.lng, -sw.lat].map((v) => Math.round(v)).join(","));
        u.hash = "area";
        const link = u.toString().replace(/%2C/g, ",");
        (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => M.toast("Link copied"), () => prompt("Copy this link", link));
      };
      $("arPlan").onclick = () => openPlanner(ins, outs);
    }
    // The planner's share format: #plan=<base64url JSON of { name, targets, have, mode, goal }> with its own item keys,
    // so map the snapshot's item names to keys through the planner's data.json (fetched once, only when asked).
    let recipeData = null;
    async function openPlanner(ins, outs) {
      const b = $("arPlan"); b.disabled = true; b.textContent = "Opening…";
      try {
        const base = M.recipeUrl.replace(/[#?].*$/, "").replace(/\/?$/, "/");
        recipeData = recipeData || await fetch(M.assets + "recipe/data.json").then((r) => r.json());
        const key = {}; for (const k in recipeData.items) key[String(recipeData.items[k][0]).toLowerCase()] = k;
        const rows = (l, sign) => l.map((r) => ({ item: key[r.item.toLowerCase()], rate: Math.round(sign * r.net * 100) / 100 })).filter((r) => r.item && r.rate > 0);
        // spare ore leaving the box isn't something to plan a factory for, so raw resources only count as supplies
        const raw = (r) => recipeData.resources && r.item in recipeData.resources;
        const plan = { name: "Area from the map", targets: rows(outs, 1).filter((r) => !raw(r)), have: rows(ins, -1), mode: "rate", goal: "resources" };
        if (!plan.targets.length) { M.toast("Nothing in the box the planner knows"); return; }
        const s = btoa(unescape(encodeURIComponent(JSON.stringify(plan)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        window.open(base + "#plan=" + s, "_blank", "noopener");
      } catch (e) { M.toast("Couldn't open the planner"); }
      finally { b.disabled = false; b.textContent = "Open in planner"; }
    }
    M.addTab("area", "Area", renderArea);
    drawArea();
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (picking || drag)) { if (drag) { map.removeLayer(drag.rect); drag = null; } setPicking(false); } });

    // =====================================================================================
    // Search
    // =====================================================================================
    // Other plug-ins add their own results with AceMap.addSearch(fn): fn(query lower case) -> [{ label, sub, pts, kind }]
    const sources = [];
    M.addSearch = (fn) => sources.push(fn);
    const wrap = document.createElement("div");
    wrap.className = "mapsearch";
    wrap.innerHTML = `<input id="msq" type="search" placeholder="Search: pioneer, machine, item, station…" autocomplete="off" aria-label="Search the map"><div id="msr" class="msr" hidden></div>`;
    $("kpis").after(wrap);
    const has = (s, f) => String(s || "").toLowerCase().includes(f);
    function results(f) {
      const d = M.data || {}, out = [];
      const add = (label, sub, pts, kind) => pts.length && out.push({ label, sub, pts, kind });
      const m = f.match(/^\s*x?\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*y?\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (m) add(`X ${m[1]} · Y ${m[2]} m`, "Go to these coordinates", [{ x: +m[1] * 100, y: +m[2] * 100 }], "place");
      (d.players || []).forEach((p) => has(p.name, f) && add(p.name, p.online ? "Pioneer, online" : "Pioneer, last spot", [p], "player"));
      (d.trains || []).forEach((t) => has(t.name, f) && add(t.name || "Train", "Train", [t], "train"));
      (d.stations || []).forEach((s) => (has(s.name, f) || has(s.kind, f)) && add(s.name, `${s.kind || ""} station`, [s], "station"));
      // machines grouped by what they make and by machine name
      const groups = new Map(), grp = (k, label, sub, p) => { if (!groups.has(k)) groups.set(k, { label, sub, pts: [] }); groups.get(k).pts.push(p); };
      (d.buildings || []).forEach((b) => {
        (b.outputs || []).forEach((o) => has(o.item, f) && grp("m:" + o.item, o.item, "made by", b));
        if (has(b.recipe, f) && !(b.outputs || []).some((o) => has(o.item, f))) grp("r:" + b.recipe, b.recipe, "recipe on", b);
        if (has(b.name, f)) grp("n:" + b.name, b.name, "", b);
      });
      (d.extractors || []).forEach((e) => (has(e.resource, f) || has(e.name, f)) && grp("e:" + e.resource, e.resource || e.name, "mined by", e));
      (d.generators || []).forEach((g) => (has(g.name, f) || has(g.fuel, f)) && grp("g:" + g.name, g.name, "", g));
      groups.forEach((g) => add(g.label, `${g.sub ? g.sub + " " : ""}${g.pts.length} ${g.pts.length === 1 ? "machine" : "machines"}`, g.pts.filter((p) => p.x != null), "machine"));
      const boxes = (d.containers || []).filter((c) => (c.items || []).some((i) => has(i.item, f)));
      if (boxes.length) add(`“${f}” in storage`, `${boxes.length} box${boxes.length === 1 ? "" : "es"}`, boxes, "storage");
      for (const fn of sources) { try { (fn(f) || []).forEach((r) => add(r.label, r.sub, r.pts, r.kind || "other")); } catch (e) {} }
      return out.slice(0, 12);
    }
    let found = [], hi = 0;
    const markLayer = L.layerGroup().addTo(map);
    function go(r) {
      if (!r) return;
      $("msr").hidden = true;
      markLayer.clearLayers();
      r.pts.forEach((p) => L.marker(LL(p), { icon: L.divIcon({ className: "", html: '<div class="hl"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false }).addTo(markLayer));
      setTimeout(() => markLayer.clearLayers(), 8000);
      if (r.pts.length === 1) map.flyTo(LL(r.pts[0]), Math.max(map.getZoom(), 1), { duration: .8 });
      else map.flyToBounds(L.latLngBounds(r.pts.map(LL)).pad(0.3), { maxZoom: 1.5, duration: .8 });
      if (innerWidth <= 720) document.getElementById("side").classList.remove("open");
    }
    function drawResults() {
      const f = $("msq").value.trim().toLowerCase();
      found = f.length < 2 ? [] : results(f); hi = 0;
      $("msr").hidden = !f || f.length < 2;
      $("msr").innerHTML = found.length ? found.map((r, i) => `<button class="${i === hi ? "on" : ""}" data-i="${i}"><b>${esc(r.label)}</b><span>${esc(r.sub)}</span></button>`).join("")
        : `<div class="none">Nothing on the map matches.</div>`;
    }
    $("msq").addEventListener("input", drawResults);
    $("msq").addEventListener("focus", () => $("msq").value.trim().length > 1 && drawResults());
    $("msq").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); go(found[hi]); }
      else if (e.key === "Escape") { $("msq").value = ""; $("msr").hidden = true; }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + found.length) % Math.max(1, found.length);
        $("msr").querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === hi));
      }
    });
    $("msr").addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) go(found[+b.dataset.i]); });
    document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) $("msr").hidden = true; });
    document.dispatchEvent(new CustomEvent("acemapsearch"));
  }
})();
