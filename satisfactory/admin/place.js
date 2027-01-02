// Loser Inc admin page: "Place the city". Finds the best spot on the map for ACE City, fits it to the real
// ground (every 8 m cell at its own height, ramps between levels, flat under buildings, white skirts where
// the land drops away), shows it on the map, and has the server build it. Nothing changes in the world until
// you press Place and then say yes.
//
// A plug-in for admin.js (like area.js): it adds itself to window.AceAdminPlugins and gets ctx (api, toast,
// esc, num, ASSETS, API) after sign-in, so it uses the same key and server. The maths is cityfit.js.
//
// Server routes (ACE Stats 1.8.0; all need the admin key):
//   GET  /api/admin/ground?x0&y0&x1&y1&step  -> {ok, x0, y0, step, nx, ny, z:[cm], k:[0 none, 1 land, 2 rock, 3 water]}
//        (nx = floor((x1-x0)/step)+1; rows y outer, x inner; at most 65536 points; asked for here in strips)
//   POST /api/admin/spawn {tag, dryRun, pieces:[{c, t:[x,y,z,qx,qy,qz,qw], r, s, sign?}]}
//        -> {ok, spawned, failed:[{i, c, why}], save}  (the first real call of a tag saves the world first)
//   GET  /api/admin/spawn/history -> {ok, list:[{tag, at, count, save}]}
//   POST /api/admin/spawn/undo {tag, loadSave?} -> takes that tag's pieces down again (or loads the save)
// The plan (every piece of the city, in city coordinates) is city-plan.json, made by
// tools/satisfactory/city/placeplan.js.
(() => {
  "use strict";
  (window.AceAdminPlugins = window.AceAdminPlugins || []).push(start);

  // the live map's world bounds (game cm), same as app.js / area.js
  const MAP = { x0: -324698, x1: 425301, y0: -375000, y1: 375000 };
  const COARSE = 4000;     // scan grid: one ground sample per 40 m over the whole map (about 35,000)
  const CHUNK = 5000;      // pieces per spawn call (Cloudflare cuts a request off at about 100 s)
  const GROUND_CHUNK = 12000; // ground points per call (a big trace batch stalls the game for a moment)

  let started = false;
  function start(ctx) {
    if (started || !document.getElementById("pmap")) return;
    started = true;
    const { api, toast, esc, num } = ctx;
    const F = window.AceCityFit;
    const $ = (id) => document.getElementById(id);

    // ---------------- state ----------------
    let plan = null;          // city-plan.json
    let world = null;         // /api/satisfactory/world (the person's builds)
    let nodes = [];           // /api/satisfactory/nodes
    let spots = [];           // scan() answers, best first
    let spot = null;          // the chosen {x, y, yaw}
    let result = null;        // fit() answer for `spot`
    let busy = false;

    // ---------------- the map ----------------
    const LL = (x, y) => L.latLng(-y / 100, x / 100);
    const toGame = (ll) => ({ x: Math.round(ll.lng * 100), y: Math.round(-ll.lat * 100) });
    const WORLD = L.latLngBounds([[-3750, -3246.98832], [3750, 4253.01832]]);
    const map = L.map("pmap", { crs: L.CRS.Simple, minZoom: -4, maxZoom: 3, zoomSnap: 0.25, attributionControl: false, maxBounds: WORLD.pad(0.2) });
    L.imageOverlay(ctx.ASSETS + "map.jpg", WORLD, { interactive: false }).addTo(map);
    map.fitBounds(WORLD);
    const canvas = L.canvas({ padding: 0.3 });
    const builds = L.layerGroup().addTo(map), marks = L.layerGroup().addTo(map), shape = L.layerGroup().addTo(map);

    // the pane is hidden until its tab opens: size the map then
    new MutationObserver(() => { if (!$("place").hidden) map.invalidateSize(); }).observe($("place"), { attributes: true, attributeFilter: ["hidden"] });

    function drawBuilds() {
      builds.clearLayers();
      for (const b of world?.buildings || []) if (b.x != null) L.circleMarker(LL(b.x, b.y), { renderer: canvas, radius: 1.5, color: "#c9c4b8", weight: 0, fillOpacity: 0.5, interactive: false }).addTo(builds);
    }

    // ---------------- loading ----------------
    async function loadAll() {
      say("Loading the city plan and your world…");
      const [p, w, n] = await Promise.all([
        fetch(ctx.ASSETS + "admin/city-plan.json", { cache: "no-store" }).then((r) => r.json()),
        fetch(ctx.API + "/api/satisfactory/world", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(ctx.API + "/api/satisfactory/nodes", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      plan = p; world = w; nodes = n?.nodes || [];
      drawBuilds();
      // is the server new enough? a tiny ground call answers 404 "unknown admin route" on older mods
      const probe = await api(`/api/admin/ground?x0=0&y0=0&x1=100&y1=100&step=100`).catch(() => ({ ok: false }));
      if (!probe.ok) { say(probe.missing ? "The server needs ACE Stats 1.8.0 for this (ground measuring and placing). It isn't installed yet." : "Couldn't ask the server for ground heights.", true); return; }
      say(`${num(plan.pieces.length)} pieces ready. Press Find the best spot, or click the map to choose your own.`);
      $("pfind").disabled = false;
      loadHistory();
    }

    /**
     * Ground heights over a box, asked for in strips of rows so each call stays small, then stitched back
     * into one grid with the same shape as a single answer ({x0, y0, step, nx, ny, z, k}).
     */
    async function groundBox(x0, y0, x1, y1, step, label) {
      const nx = Math.floor((x1 - x0) / step) + 1, ny = Math.floor((y1 - y0) / step) + 1;
      const rows = Math.max(1, Math.floor(GROUND_CHUNK / nx));
      const z = [], k = [];
      for (let j = 0; j < ny; j += rows) {
        const ya = y0 + j * step, yb = y0 + Math.min(ny - 1, j + rows - 1) * step;
        say(`${label} (${Math.round((j / ny) * 100)} %)…`);
        const g = await api(`/api/admin/ground?x0=${x0}&y0=${ya}&x1=${x0 + (nx - 1) * step}&y1=${yb}&step=${step}`);
        if (!g.ok) throw new Error(g.error || "ground");
        if (g.nx !== nx) throw new Error(`the server measured ${g.nx} points across, expected ${nx}`);
        z.push(...g.z); k.push(...g.k);
      }
      return { ok: true, x0, y0, step, nx, ny, z, k };
    }

    // ---------------- find the best spot ----------------
    /** Where the person's base is: the middle of their buildings, so spots nearer home score a bit better. */
    function base() {
      const b = world?.buildings || [];
      if (!b.length) return null;
      return { x: b.reduce((a, q) => a + q.x, 0) / b.length, y: b.reduce((a, q) => a + q.y, 0) / b.length };
    }
    $("pfind").onclick = async () => {
      if (busy) return;
      busy = true; $("pfind").disabled = true;
      try {
        const g = await groundBox(MAP.x0, MAP.y0, MAP.x1, MAP.y1, COARSE, "Measuring the ground over the whole map, one sample every 40 m");
        say("Trying every spot and turn (takes a few seconds)…");
        await new Promise((r) => setTimeout(r, 30));   // let the message show before the busy loop
        spots = F.scan({ plan, ground: g, buildings: world?.buildings || [], nodes, base: base(), stride: 2, keep: 6 });
        drawSpots();
        if (!spots.length) { say("No spot on the map fits the whole city without water or your builds in the way. Click the map to try one yourself.", true); return; }
        await choose(spots[0]);
      } catch (e) { if (e.message !== "key") say("That didn't work: " + e.message, true); }
      finally { busy = false; $("pfind").disabled = false; }
    };
    function why(s) {
      const p = s.parts, bits = [];
      bits.push(`${Math.round(p.spread)} m up and down`);
      if (p.near) bits.push(`${p.near} resource node${p.near > 1 ? "s" : ""} within 800 m`);
      if (p.under) bits.push(`covers ${p.under} node${p.under > 1 ? "s" : ""}`);
      if (p.rock > 0.15) bits.push("rocky");
      if (p.far) bits.push(`${(p.far / 1000).toFixed(1)} km from your base`);
      return bits.join(", ");
    }
    function drawSpots() {
      marks.clearLayers();
      $("pspots").innerHTML = spots.map((s, i) =>
        `<button class="chip${spot && s.x === spot.x && s.y === spot.y ? " on" : ""}" data-i="${i}">#${i + 1}: ${esc(why(s))}</button>`).join("");
      // numbered dots (Leaflet's default pin needs image files this page doesn't ship)
      spots.forEach((s, i) => L.circleMarker(LL(s.x, s.y), { radius: 9, color: "#1a1408", weight: 2, fillColor: "#e0b354", fillOpacity: 1 })
        .bindTooltip("#" + (i + 1), { permanent: true, direction: "center", className: "pnum" }).on("click", () => choose(spots[i])).addTo(marks));
      $("pspots").querySelectorAll("button").forEach((b) => (b.onclick = () => choose(spots[+b.dataset.i])));
    }
    // your own spot: click the map
    map.on("click", (e) => { if (!plan || busy) return; const g = toGame(e.latlng); choose({ x: snap8(g.x), y: snap8(g.y), yaw: spot ? spot.yaw : 0 }); });
    const snap8 = (v) => Math.round(v / 800) * 800;

    // ---------------- fit the chosen spot ----------------
    async function choose(s) {
      spot = { x: s.x, y: s.y, yaw: s.yaw || 0 };
      drawSpots();
      await refit();
    }
    async function refit() {
      if (!spot) return;
      busy = true;
      try {
        const box = F.fineBox(plan, spot);
        const g = await groundBox(box.x0, box.y0, box.x1, box.y1, box.step, "Measuring the ground under the city, every 8 m");
        result = F.fit({ plan, spot, ground: g });
        drawResult();
        map.fitBounds(L.latLngBounds(result.cells.map((c) => LL(c.x, c.y))).pad(0.15));
      } catch (e) { if (e.message !== "key") say("That didn't work: " + e.message, true); }
      finally { busy = false; }
    }
    // turn / nudge
    $("pturn").onclick = () => { if (spot && !busy) { spot.yaw = (spot.yaw + 90) % 360; refit(); } };
    for (const [id, dx, dy] of [["pn", 0, -4000], ["ps", 0, 4000], ["pw", -4000, 0], ["pe", 4000, 0]])
      $(id).onclick = () => { if (spot && !busy) { spot.x += dx; spot.y += dy; refit(); } };

    /** Colour for how far a cell sits above (+) or below (-) its ground, in m. */
    function heat(dz) {
      const m = dz / 100;
      if (m < -1.5) return "#e0573b";     // dug into the hill
      if (m <= 2) return "#5fd6c9";       // on the ground
      if (m <= 6) return "#f0c24a";       // raised a bit (skirts)
      return "#f08a3a";                   // raised a lot
    }
    function drawResult() {
      shape.clearLayers();
      const half = 400;
      for (const c of result.cells) {
        // the cell is a square in world space whatever the turn (turns are whole quarter turns)
        L.rectangle([LL(c.x - half, c.y - half), LL(c.x + half, c.y + half)], { renderer: canvas, weight: 0, fillColor: heat(c.dz), fillOpacity: 0.55, interactive: false }).addTo(shape);
      }
      L.circleMarker(LL(spot.x, spot.y), { radius: 6, color: "#fff", weight: 2, fillColor: "#5fd6c9", fillOpacity: 1 }).bindTooltip("Hub middle").addTo(shape);
      for (const m of result.malls) L.circleMarker(LL(m.x, m.y), { radius: 6, color: "#fff", weight: 2, fillColor: "#e0b354", fillOpacity: 1 }).bindTooltip("Mall " + m.title + " goes here").addTo(shape);
      const st = result.stats, inWay = countInWay();
      $("presult").hidden = false;
      $("psummary").innerHTML = `
        <div><b>${num(st.pieces)}</b> pieces · turned ${spot.yaw}° · middle at X ${Math.round(spot.x / 100)} m, Y ${Math.round(spot.y / 100)} m</div>
        <div>Deck from <b>${Math.round(st.lowest / 100)} m</b> to <b>${Math.round(st.highest / 100)} m</b> high, following the ground with
          <b>${num(st.ramps)}</b> ramps and <b>${num(st.skirts)}</b> skirt walls. On average it sits ${st.avgFill.toFixed(1)} m over the ground
          and ${st.avgCut.toFixed(1)} m into it.</div>
        <div class="${st.water || inWay ? "bad" : "note"}">${st.water ? num(st.water) + " cells over water. " : ""}${inWay ? num(inWay) + " of your buildings are inside it (they stay; the city goes round them, overlapping). " : "None of your buildings are in the way. "}
          The mall plots are left flat and empty for you to place the malls on (spots below). The skyway belts from the hub to the malls aren't placed.</div>
        <div><b>Mall spots</b> (put each mall blueprint's middle here, turned so its entrance faces the hub):
          ${result.malls.map((m) => `${esc(m.title)}: X ${Math.round(m.x / 100)} m, Y ${Math.round(m.y / 100)} m, floor ${Math.round(m.z / 100)} m`).join(" · ")}</div>
        <div class="note">Colours: <span style="color:#5fd6c9">on the ground</span>, <span style="color:#f0c24a">raised a little</span>,
          <span style="color:#f08a3a">raised a lot</span>, <span style="color:#e0573b">dug in</span>.</div>`;
      $("pplace").disabled = false;
      say("Fitted. Look it over, turn or nudge it if you like, then press Place.");
    }
    function countInWay() {
      if (!world?.buildings?.length || !result) return 0;
      const set = new Set(result.cells.map((c) => Math.round(c.x / 800) + "," + Math.round(c.y / 800)));
      return world.buildings.filter((b) => set.has(Math.round(b.x / 800) + "," + Math.round(b.y / 800))).length;
    }

    // ---------------- place ----------------
    $("pplace").onclick = () => {
      if (!result) return;
      $("pconfirmtext").textContent = `Build ${num(result.stats.pieces)} pieces here, for free? The server saves the world first, and you can take it all down again below.`;
      $("pconfirm").hidden = false; $("pplace").disabled = true;
    };
    $("pno").onclick = () => { $("pconfirm").hidden = true; $("pplace").disabled = false; };
    $("pyes").onclick = async () => {
      $("pconfirm").hidden = true;
      if (!result || busy) return;
      busy = true;
      const tag = "acecity-" + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
      const all = result.pieces;
      try {
        // a dry run of everything first: the server checks every class/recipe/swatch before building any
        say("Checking every piece with the server first…");
        for (let i = 0; i < all.length; i += CHUNK) {
          const j = await api("/api/admin/spawn", { tag, dryRun: true, pieces: all.slice(i, i + CHUNK) });
          if (!j.ok || (j.failed && j.failed.length)) throw new Error(j.error || `the server can't build ${j.failed.length} pieces, e.g. ${j.failed[0].c.split(".").pop()}: ${j.failed[0].why}`);
        }
        let done = 0;
        for (let i = 0; i < all.length; i += CHUNK) {
          say(`Building… ${num(done)} of ${num(all.length)}`);
          const j = await api("/api/admin/spawn", { tag, dryRun: false, pieces: all.slice(i, i + CHUNK) });
          if (!j.ok) throw new Error(j.error || "spawn");
          done += j.spawned || 0;
        }
        say(`Done: ${num(done)} pieces built (${tag}). The mall spots are listed above; you can take it all down below.`);
        toast("ACE City is built");
        ctx.loadLog && ctx.loadLog();
      } catch (e) { if (e.message !== "key") say("Building stopped: " + e.message + ". Anything already built is listed below and can be taken down.", true); }
      finally { busy = false; $("pplace").disabled = false; loadHistory(); }
    };

    // ---------------- history / take down ----------------
    async function loadHistory() {
      const j = await api("/api/admin/spawn/history").catch(() => null);
      const list = j?.list || [];
      $("phistory").innerHTML = list.length ? list.map((h, i) => `
        <div class="hrow"><span><b>${esc(h.tag)}</b> · ${num(h.count)} pieces · ${esc(new Date(h.at > 1e12 ? h.at : h.at * 1000).toLocaleString())}</span>
          <button class="ghost" data-i="${i}">Take it down</button></div>`).join("") : `<span class="note">Nothing placed from here yet.</span>`;
      $("phistory").querySelectorAll("button").forEach((b) => (b.onclick = async () => {
        const h = list[+b.dataset.i];
        if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = `Yes, remove all ${num(h.count)}`; b.className = "danger"; return; }
        b.disabled = true;
        const r = await api("/api/admin/spawn/undo", { tag: h.tag }).catch((e) => ({ ok: false, error: e.message }));
        toast(r.ok ? `Took down ${num(r.removed || h.count)} pieces` : "Couldn't: " + (r.error || ""), !r.ok);
        loadHistory();
      }));
    }

    function say(text, bad) { const m = $("pmsg"); m.textContent = text; m.className = "msg" + (bad ? " bad" : ""); }

    $("pfind").disabled = true; $("pplace").disabled = true;
    loadAll().catch((e) => say("Couldn't load the plan: " + e.message, true));
  }
})();
