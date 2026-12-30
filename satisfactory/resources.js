// Resources and collectibles for the Loser Inc live map (map.aceclan.lol and games.aceclan.lol/satisfactory).
//
// What it adds:
//   * "Resource nodes" layer: every ore node, oil node, geyser and resource well on the server, coloured by resource.
//     Pure nodes get a bright ring, impure ones are drawn smaller; nodes someone already mines are faded.
//   * "Collectibles" layer: power slugs, Somersloops, Mercer Spheres and crash sites still out in the world.
//     Picked-up ones vanish, so the map only ever shows what's left to find.
//   * "Resources" tab: what's free per resource and purity, the nearest matching nodes to a pioneer or the factory,
//     and the nearest collectibles of each kind.
//
// Where the data comes from: ACE Stats 1.4 serves GET /api/satisfactory/nodes (same host as the snapshot).
//   { v, at, nodes: [{ id, kind, res, purity, x, y, z, taken, by, byCls, core, empty }], items: [{ id, kind, x, y, z, open, looted, need }] }
//   Fracking cores have purity "" (their satellites carry it). ids stay the same across server restarts; `by` doesn't.
//   kind for nodes: ore | fluid | geyser | core | well | deposit; for items: slug1 | slug2 | slug3 | sloop | sphere | pod.
//   Positions are game centimetres (x east, y south), the same as every other layer.
// Older mods (1.3 and before) don't have the route, so the tab says so and the layers stay empty.
// ?sample on the page uses made-up nodes round the test factory instead, so this can be tried without a server.
//
// Loaded after app.js, which hands over its map and helpers as window.AceMap (see the end of app.js).
(() => {
  "use strict";

  // app.js sets window.AceMap synchronously before this file runs, but wait for its event in case the order changes
  if (window.AceMap) start(window.AceMap); else document.addEventListener("acemap", () => start(window.AceMap), { once: true });

  function start(M) {
    const { map, L, LL, focus, esc, num } = M;
    const KEEP = "ace-satisfactory-nodes";        // last /nodes answer, so the layer shows straight away next visit
    const PREFS = "ace-satisfactory-resfilter";   // the Resources tab's filters
    const ASK_EVERY = 60000;                      // nodes only change when someone builds a miner or picks a slug up

    // ---------------- what things look like ----------------
    // One colour per resource, picked to be easy to tell apart on the dark map art.
    const RES_COLOUR = {
      "Iron Ore": "#c98f72", "Copper Ore": "#e8793a", "Limestone": "#e7dfc0", "Coal": "#5c5c66", "Caterium Ore": "#f2c94c",
      "Raw Quartz": "#f7a8d8", "Sulfur": "#e8f04a", "Bauxite": "#d0553f", "Uranium": "#7dff5a", "SAM": "#b26bff",
      "Crude Oil": "#2e2a33", "Water": "#4dabf7", "Nitrogen Gas": "#a9e0ff", "Geyser": "#ff8f8f",
    };
    const colourOf = (res) => RES_COLOUR[res] || "#c9c4b8";
    const PURITY = ["pure", "normal", "impure"];
    const PURITY_NAME = { pure: "Pure", normal: "Normal", impure: "Impure" };
    const MULT = { impure: 0.5, normal: 1, pure: 2 };   // how much a node gives compared to a normal one

    // Collectibles: name, colour and size on the map
    const ITEM = {
      slug1: { name: "Blue power slug", colour: "#5cc8ff", r: 3 },
      slug2: { name: "Yellow power slug", colour: "#ffd43b", r: 3.5 },
      slug3: { name: "Purple power slug", colour: "#c77dff", r: 4 },
      sloop: { name: "Somersloop", colour: "#ff5c7a", r: 4.5 },
      sphere: { name: "Mercer Sphere", colour: "#9b8cff", r: 4.5 },
      pod: { name: "Crash site", colour: "#ff9f43", r: 5 },
    };
    const ITEM_ORDER = ["slug3", "slug2", "slug1", "sloop", "sphere", "pod"];

    // ---------------- how much a node would give ----------------
    // Base rates at 100% clock on a normal node (Satisfactory 1.0). Overclocking goes up to 250%.
    // Miners: Mk.1 60, Mk.2 120, Mk.3 240 per minute. Oil Extractor 120 m³. Resource Well satellite 60 m³.
    // Geothermal Generator on a geyser: 200 MW on average (it swings up and down), 100 impure, 400 pure.
    function yields(n) {
      const m = MULT[n.purity] || 1;
      if (n.kind === "ore" || n.kind === "deposit")
        return `Miner Mk.1 ${num(60 * m, 0)} · Mk.2 ${num(120 * m, 0)} · Mk.3 ${num(240 * m, 0)} /min<br>Mk.3 at 250%: ${num(600 * m, 0)} /min`;
      if (n.kind === "fluid") return `Oil Extractor ${num(120 * m, 0)} m³/min<br>At 250%: ${num(Math.min(600, 300 * m), 0)} m³/min`;
      if (n.kind === "well") return `Well satellite ${num(60 * m, 0)} m³/min at 100%`;
      if (n.kind === "core") return "Fracking core: place a Resource Well Pressurizer here to open its satellites";
      if (n.kind === "geyser") return `Geothermal Generator about ${num(200 * m, 0)} MW on average`;
      return "";
    }
    const kindName = (n) => ({ ore: "node", fluid: "node", geyser: "", core: "well core", well: "well satellite", deposit: "deposit" })[n.kind] ?? "node";
    const label = (n) => n.kind === "geyser" ? `${PURITY_NAME[n.purity] || ""} Geyser` : `${PURITY_NAME[n.purity] || ""} ${n.res} ${kindName(n)}`.trim();
    // "Build_MinerMk2_C" -> "Miner Mk.2"
    const prettyCls = (c) => String(c || "").replace(/^(Build|BP)_/, "").replace(/_C$/, "").replace(/Mk(\d)/, " Mk.$1").replace(/([a-z])([A-Z])/g, "$1 $2");

    // ---------------- distances ----------------
    // Game cm -> metres, and a compass direction from a to b (north is -y in game units)
    const metres = (a, b) => Math.hypot(b.x - a.x, b.y - a.y) / 100;
    function compass(a, b) {
      const deg = (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;   // 0 = north, 90 = east
      return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(((deg + 360) % 360) / 45) % 8];
    }
    const far = (m) => (m < 1000 ? `${num(m, 0)} m` : `${num(m / 1000, 1)} km`);

    // ---------------- the two map layers ----------------
    const nodeLayer = M.addLayer("nodes", "Resource nodes", "conic-gradient(#c98f72 0 25%, #e8793a 0 50%, #f2c94c 0 75%, #4dabf7 0)");
    const itemLayer = M.addLayer("collect", "Collectibles", "conic-gradient(#5cc8ff 0 33%, #ffd43b 0 66%, #c77dff 0)", { startOff: true });

    // ---------------- state ----------------
    let got = null;           // the last /nodes answer: { v, at, nodes, items }
    let missing = false;      // true when the server's mod is older than 1.4 (no /nodes)
    let asked = 0;
    let pref = { res: "", freeOnly: false, purity: { pure: true, normal: true, impure: true }, near: "", items: {} };
    try { pref = { ...pref, ...JSON.parse(localStorage.getItem(PREFS) || "{}") }; } catch (e) {}
    const savePref = () => localStorage.setItem(PREFS, JSON.stringify(pref));
    try { got = JSON.parse(localStorage.getItem(KEEP) || "null"); } catch (e) {}

    // Which nodes pass the Resources tab's filters. The map and the tab's lists both use this, so they always agree.
    const passes = (n) => (!pref.res || n.res === pref.res) && (!pref.freeOnly || !n.taken) && pref.purity[n.purity] !== false;
    // An item kind is shown unless someone switched it off in the tab
    const itemOn = (k) => pref.items[k] !== false;

    // ---------------- loading ----------------
    async function load() {
      if (M.sample) { got = got && got.sample ? got : sampleNodes(); draw(); return; }
      if (Date.now() - asked < ASK_EVERY || !M.api) return;
      asked = Date.now();
      try {
        const r = await fetch(M.api.replace(/\/+$/, "") + "/nodes", { cache: "no-store" });
        if (r.status === 404) { missing = true; M.setCount("nodes", 0); if (M.tab === "resources") M.rerender(); return; }
        if (!r.ok) return;                                   // server hiccup: keep what we have
        const j = await r.json();
        if (!j || !Array.isArray(j.nodes)) return;
        missing = false;
        if (got && got.v === j.v && got.at === j.at) return; // nothing changed since last time
        got = { v: j.v, at: j.at, nodes: j.nodes, items: j.items || [] };
        try { localStorage.setItem(KEEP, JSON.stringify(got)); } catch (e) {}
        draw();
      } catch (e) { /* offline or an older mod behind a proxy: keep the cached copy */ }
    }

    // Search box (explore.js): free resource nodes by resource and purity, e.g. "pure iron" -> those nodes on the map.
    const addSearch = () => M.addSearch((f) => {
      if (!got) return [];
      const g = new Map();
      for (const n of got.nodes) {
        if (n.x == null || n.taken || n.empty) continue;
        const l = label(n);
        if (!l.toLowerCase().includes(f)) continue;
        if (!g.has(l)) g.set(l, []); g.get(l).push(n);
      }
      return [...g].map(([l, pts]) => ({ label: l, sub: `${pts.length} free`, pts, kind: "node" }));
    });
    if (M.addSearch) addSearch(); else document.addEventListener("acemapsearch", addSearch, { once: true });

    // ---------------- drawing ----------------
    const size = () => Math.max(2.5, Math.min(8, 3.5 + map.getZoom() * 1.3));   // dots grow as you zoom in
    function draw() {
      nodeLayer.clearLayers(); itemLayer.clearLayers();
      if (!got) return;
      const s = size();
      for (const n of got.nodes) {
        if (n.x == null || !passes(n)) continue;
        // pure: bright white ring; normal: thin dark ring; impure: smaller, dashed ring
        const ring = n.purity === "pure" ? { color: "#ffffff", weight: 2.2 } : n.purity === "impure" ? { color: "#0b0b10", weight: 1, dashArray: "2 2" } : { color: "#0b0b10", weight: 1.2 };
        const m = L.circleMarker(LL(n), { radius: n.purity === "impure" ? s * 0.8 : s * (n.kind === "geyser" || n.kind === "core" ? 1.2 : 1),
          ...ring, fillColor: colourOf(n.res), fillOpacity: n.taken ? 0.3 : 0.95, opacity: n.taken ? 0.5 : 1 });
        m.bindPopup(nodePopup(n), { maxWidth: 280 });
        m.addTo(nodeLayer);
      }
      for (const it of got.items) {
        const k = ITEM[it.kind];
        if (!k || it.x == null || !itemOn(it.kind)) continue;
        const opened = it.kind === "pod" && (it.open || it.looted);   // opened or looted = nothing left to find
        const m = L.circleMarker(LL(it), { radius: k.r * (s / 4.5) + 1, color: opened ? "#55545e" : "#0b0b10", weight: it.kind === "pod" ? 2 : 1,
          fillColor: opened ? "#55545e" : k.colour, fillOpacity: opened ? 0.35 : 0.95 });
        m.bindPopup(itemPopup(it), { maxWidth: 260 });
        m.addTo(itemLayer);
      }
      M.setCount("nodes", got.nodes.filter(passes).length);
      M.setCount("collect", got.items.filter((i) => itemOn(i.kind) && !(i.kind === "pod" && (i.open || i.looted))).length);
      if (M.tab === "resources") M.rerender();
    }
    map.on("zoomend", () => { if (got) draw(); });

    function nodePopup(n) {
      const who = n.taken ? `<span class="tag">in use${n.byCls ? " · " + esc(prettyCls(n.byCls)) : ""}</span>` : '<span class="tag ok">free</span>';
      if (n.kind === "deposit" && n.empty) return `<b>${esc(label(n))}</b><div class="sub">Dug out (empty)</div>`;
      const z = n.z != null ? ` · ${num(n.z / 100, 0)} m up` : "";
      return `<b>${esc(label(n))}</b><div class="sub">X ${num(n.x / 100, 0)} · Y ${num(n.y / 100, 0)} m${z}</div>${who}<div style="margin-top:6px">${yields(n)}</div>`;
    }
    function itemPopup(it) {
      const k = ITEM[it.kind] || { name: it.kind };
      let extra = "";
      if (it.kind === "pod") {
        extra = it.open || it.looted ? '<span class="tag">already opened</span>' : '<span class="tag ok">not opened yet</span>';
        if (!it.open && !it.looted && it.need) extra += `<div>Needs ${it.need.item ? `${num(it.need.count, 0)} × ${esc(it.need.item)}` : ""}${it.need.item && it.need.power ? " and " : ""}${it.need.power ? `${num(it.need.power, 0)} MW of power` : ""} to open</div>`;
      }
      return `<b>${esc(k.name)}</b><div class="sub">X ${num(it.x / 100, 0)} · Y ${num(it.y / 100, 0)} m${it.z != null ? ` · ${num(it.z / 100, 0)} m up` : ""}</div>${extra}`;
    }

    // ---------------- the Resources tab ----------------
    // "Near" point: an online pioneer, or the middle of the factory. Lists are sorted by distance from it.
    function nearPoints() {
      const d = M.data || {};
      const pts = (d.players || []).filter((p) => p.online && p.x != null).map((p) => ({ key: "p:" + p.name, name: p.name, x: p.x, y: p.y }));
      const built = [...(d.buildings || []), ...(d.extractors || []), ...(d.generators || [])].filter((b) => b.x != null);
      if (built.length) pts.push({ key: "factory", name: "The factory (middle)", x: built.reduce((a, b) => a + b.x, 0) / built.length, y: built.reduce((a, b) => a + b.y, 0) / built.length });
      const c = map.getCenter(); pts.push({ key: "view", name: "Middle of the map view", x: c.lng * 100, y: -c.lat * 100 });
      return pts;
    }

    function tabResources(_d, P) {
      if (missing && !got) { P.innerHTML = `<div class="empty">The server's ACE Stats mod is older than 1.4, so it doesn't send resource nodes yet.</div>`; return; }
      if (!got) { P.innerHTML = `<div class="empty">Asking the server for resource nodes…</div>`; return; }
      const nodes = got.nodes, pts = nearPoints();
      const here = pts.find((p) => p.key === pref.near) || pts[0];
      const resources = [...new Set(nodes.map((n) => n.res))].sort((a, b) => (RES_COLOUR[a] ? 0 : 1) - (RES_COLOUR[b] ? 0 : 1) || a.localeCompare(b));

      // 1. summary table: free / total per purity, per resource. Clicking a row filters the map to that resource.
      const cell = (res, p) => {
        const all = nodes.filter((n) => n.res === res && n.purity === p && n.kind !== "core");
        if (!all.length) return `<td class="n" style="opacity:.35">–</td>`;
        const free = all.filter((n) => !n.taken).length;
        return `<td class="n" title="${free} free of ${all.length}">${free}<span style="opacity:.5">/${all.length}</span></td>`;
      };
      const summary = `<table class="t"><tr><th>Resource</th><th class="n">Pure</th><th class="n">Normal</th><th class="n">Impure</th></tr>` +
        resources.map((r) => `<tr class="click ${pref.res === r ? "on" : ""}" data-res="${esc(r)}"><td><span class="resdot" style="background:${colourOf(r)}"></span>${esc(r)}</td>${PURITY.map((p) => cell(r, p)).join("")}</tr>`).join("") + `</table>`;

      // 2. nearest nodes that pass the filters
      const near = nodes.filter((n) => n.x != null && passes(n) && n.kind !== "core").map((n) => ({ n, m: metres(here, n) })).sort((a, b) => a.m - b.m).slice(0, 12);
      const nearList = near.length ? near.map(({ n, m }, i) =>
        `<div class="row click" data-n="${i}"><span><span class="resdot" style="background:${colourOf(n.res)}"></span>${esc(label(n))}${n.taken ? ' <span class="tag">in use</span>' : ""}</span><span class="r">${far(m)} ${compass(here, n)}</span></div>`).join("")
        : `<div class="empty">No nodes match. Loosen the filters above.</div>`;

      // 3. collectibles still out there, nearest of each kind
      const items = got.items.filter((i) => i.x != null && !(i.kind === "pod" && (i.open || i.looted)));
      const collect = ITEM_ORDER.map((k) => {
        const of = items.filter((i) => i.kind === k);
        const best = of.map((i) => ({ i, m: metres(here, i) })).sort((a, b) => a.m - b.m)[0];
        return `<div class="row"><label class="chk"><input type="checkbox" data-item="${k}" ${itemOn(k) ? "checked" : ""}><span class="resdot" style="background:${ITEM[k].colour}"></span>${ITEM[k].name}s</label>` +
          `<span class="r">${num(of.length, 0)} left${best ? ` · <a href="#" data-go="${k}">nearest ${far(best.m)} ${compass(here, best.i)}</a>` : ""}</span></div>`;
      }).join("");

      P.innerHTML = `
        <p class="note">Every node on the server. Faded ones are already mined. Pick a row to show only that resource on the map.</p>
        <div class="resbar">
          <label>Near <select id="rnear">${pts.map((p) => `<option value="${esc(p.key)}" ${p.key === here.key ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select></label>
          <label class="chk"><input type="checkbox" id="rfree" ${pref.freeOnly ? "checked" : ""}>Free only</label>
        </div>
        <div class="resbar">${PURITY.map((p) => `<label class="chk"><input type="checkbox" data-pur="${p}" ${pref.purity[p] !== false ? "checked" : ""}>${PURITY_NAME[p]}</label>`).join("")}
          ${pref.res ? `<button class="mini" id="rall">Show every resource</button>` : ""}</div>
        <h3>Free / all nodes</h3>${summary}
        <h3>Nearest${pref.res ? " " + esc(pref.res) : ""}</h3>${nearList}
        <h3>Collectibles still out there</h3>
        <p class="note">Picked-up ones disappear from the map. Tick a kind to show it on the Collectibles layer.</p>${collect}
        <p class="note">Updated ${got.at ? new Date(got.at * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "–"}${M.sample ? " · made-up sample data" : ""}.</p>`;

      // wire up the controls; every change saves the filters, redraws the map and this tab
      const changed = () => { savePref(); draw(); };
      P.querySelectorAll("[data-res]").forEach((r) => (r.onclick = () => { pref.res = pref.res === r.dataset.res ? "" : r.dataset.res; showNodes(); changed(); }));
      P.querySelectorAll("[data-pur]").forEach((c) => (c.onchange = () => { pref.purity[c.dataset.pur] = c.checked; changed(); }));
      P.querySelectorAll("[data-item]").forEach((c) => (c.onchange = () => { pref.items[c.dataset.item] = c.checked; if (c.checked) showItems(); changed(); }));
      P.querySelectorAll("[data-n]").forEach((r) => (r.onclick = () => { showNodes(); focusAndOpen(near[+r.dataset.n].n); }));
      P.querySelectorAll("[data-go]").forEach((a) => (a.onclick = (e) => {
        e.preventDefault();
        const k = a.dataset.go, best = items.filter((i) => i.kind === k).sort((x, y) => metres(here, x) - metres(here, y))[0];
        pref.items[k] = true; savePref(); showItems(); draw(); focusAndOpen(best);
      }));
      P.querySelector("#rfree").onchange = (e) => { pref.freeOnly = e.target.checked; changed(); };
      P.querySelector("#rnear").onchange = (e) => { pref.near = e.target.value; savePref(); M.rerender(); };
      const all = P.querySelector("#rall"); if (all) all.onclick = () => { pref.res = ""; changed(); };
    }

    // Make sure a layer is switched on when the tab points at something on it (and tick its box in the Layers panel)
    const showLayer = (k, g) => { if (!map.hasLayer(g)) { map.addLayer(g); const box = document.querySelector(`#layers input[data-l="${k}"]`); if (box) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); } } };
    const showNodes = () => showLayer("nodes", nodeLayer), showItems = () => showLayer("collect", itemLayer);
    // fly to a node or item and open its popup once the map has arrived
    function focusAndOpen(p) {
      if (!p) return;
      focus(p);
      map.once("moveend", () => [nodeLayer, itemLayer].forEach((g) => g.eachLayer((l) => { if (l.getLatLng().equals(LL(p))) l.openPopup(); })));
    }

    M.addTab("resources", "Resources", tabResources);
    // Ask when the page's snapshot arrives (it tells us which server address works), then once a minute
    document.addEventListener("acesat", load);
    setInterval(load, ASK_EVERY);
    if (got) draw();
    load();
  }

  // ---------------- ?sample: made-up nodes so the page can be tried without a server ----------------
  // Clusters of nodes round the test factory in 3d/sample.js plus a scatter across the map. Not the real node spots.
  function sampleNodes() {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const res = ["Iron Ore", "Iron Ore", "Copper Ore", "Limestone", "Coal", "Caterium Ore", "Raw Quartz", "Sulfur", "Bauxite", "Uranium", "SAM", "Crude Oil"];
    const pur = () => { const r = rnd(); return r < 0.25 ? "pure" : r < 0.7 ? "normal" : "impure"; };
    const nodes = [], items = [];
    let id = 1;
    // a ring of nodes near the sample factory (-48000, 152000), a couple of them mined
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, r = 8000 + rnd() * 30000, rr = res[i % res.length];
      nodes.push({ id: id++, kind: rr === "Crude Oil" ? "fluid" : "ore", res: rr, purity: pur(), x: -48000 + Math.cos(a) * r, y: 152000 + Math.sin(a) * r, z: 1500, taken: i < 3, by: i < 3 ? 100 + i : -1, byCls: i < 3 ? "Build_MinerMk2_C" : "" });
    }
    // a scatter over the rest of the world
    for (let i = 0; i < 160; i++) {
      const rr = res[Math.floor(rnd() * res.length)];
      nodes.push({ id: id++, kind: rr === "Crude Oil" ? "fluid" : "ore", res: rr, purity: pur(), x: -280000 + rnd() * 660000, y: -320000 + rnd() * 640000, z: 2000, taken: false, by: -1 });
    }
    // a fracking site (core + 4 satellites) and a few geysers
    const core = { id: id++, kind: "core", res: "Nitrogen Gas", purity: "normal", x: 60000, y: -40000, z: 3000, taken: false, by: -1 };
    nodes.push(core);
    for (let i = 0; i < 4; i++) nodes.push({ id: id++, kind: "well", res: "Nitrogen Gas", purity: pur(), x: core.x + Math.cos(i * 1.6) * 4000, y: core.y + Math.sin(i * 1.6) * 4000, z: 3000, taken: false, by: -1, core: core.id });
    for (let i = 0; i < 6; i++) nodes.push({ id: id++, kind: "geyser", res: "Geyser", purity: pur(), x: -200000 + rnd() * 500000, y: -250000 + rnd() * 500000, z: 2000, taken: i === 0, by: -1 });
    const kinds = ["slug1", "slug1", "slug1", "slug2", "slug2", "slug3", "sloop", "sphere", "sphere", "pod"];
    for (let i = 0; i < 220; i++) {
      const k = kinds[Math.floor(rnd() * kinds.length)];
      items.push({ id: id++, kind: k, x: -300000 + rnd() * 700000, y: -340000 + rnd() * 680000, z: 2000, ...(k === "pod" ? { open: rnd() < 0.3, need: rnd() < 0.5 ? { item: "Modular Frame", count: 5 } : { power: 30 } } : {}) });
    }
    return { v: 1, at: Date.now() / 1000, nodes, items, sample: true };
  }
})();
