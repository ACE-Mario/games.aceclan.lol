// Loser Inc dashboard: live stats from ACE's Satisfactory server.
// The PC's games server asks the Satisfactory server (with the admin token, which never comes here) and serves
// the numbers at /api/satisfactory. On satisfactory.aceclan.lol and localhost that's this same address;
// on games.aceclan.lol it's play.aceclan.lol.
(() => {
  const SAME = ["satisfactory.aceclan.lol", "play.aceclan.lol", "localhost", "127.0.0.1"].includes(location.hostname);
  const API = (SAME ? "" : "https://play.aceclan.lol") + "/api/satisfactory";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const num = (n, d = 1) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
  const mw = (n) => num(n, 1) + " MW";
  let data = null;
  let tab = location.hash.slice(1) || "overview";

  // ---- tabs ----
  function show(name) {
    tab = document.querySelector(`[data-panel="${name}"]`) ? name : "overview";
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    document.querySelectorAll("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== tab));
    if (data) draw();
  }
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) { history.replaceState(null, "", "#" + b.dataset.tab); show(b.dataset.tab); }
  });
  $("prod-q").addEventListener("input", () => data && drawProduction());
  $("b-filter").addEventListener("change", () => data && drawBuildings());

  // ---- loading ----
  async function load() {
    try {
      const r = await fetch(API, { cache: "no-store" });
      data = await r.json();
    } catch (e) {
      data = data || null;
      setStatus(false, "Can't reach the stats right now (the ACE PC may be off).");
      return;
    }
    draw();
  }

  function setStatus(ok, text) {
    $("status").innerHTML = `<span class="dot ${ok ? "ok" : "bad"}"></span> ${esc(text)}`;
  }

  function hours(s) {
    if (s == null) return "–";
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? `${h}h ${m}m` : `${m}m`;
  }

  function draw() {
    const d = data;
    if (!d) return;
    const s = d.server || {};
    if (!d.at) {
      setStatus(false, d.error ? "Waiting for the server: " + d.error : "Asking the server…");
    } else {
      const old = Date.now() / 1000 - d.at > 60;
      const on = (d.players || []).filter((p) => p.online).length;
      setStatus(!old && s.running !== false,
        old ? "Last seen " + new Date(d.at * 1000).toLocaleTimeString() : `Online · ${on} playing`);
    }
    if (s.name) { $("name").textContent = s.name; document.title = s.name + " · ACE Satisfactory"; }
    $("facts").innerHTML = [
      ["Tier", s.techTier ?? "–"],
      ["Played", hours(s.playedSeconds)],
      ["Tick rate", s.tickRate ? num(s.tickRate, 1) + "/s" : "–"],
      ["Machines", (d.buildings || []).length],
      ["Power use", mw(total(d.power, "consumed"))],
    ].map(([k, v]) => `<div class="fact"><b>${esc(v)}</b><span>${k}</span></div>`).join("");
    $("age").textContent = d.at ? "Updated " + new Date(d.at * 1000).toLocaleTimeString() + "." : "";
    if (tab === "overview") drawOverview();
    if (tab === "production") drawProduction();
    if (tab === "power") drawPower();
    if (tab === "buildings") drawBuildings();
    if (tab === "resources") drawResources();
    if (tab === "map") drawMap();
  }

  const total = (list, k) => (list || []).reduce((a, c) => a + (c[k] || 0), 0);
  const empty = (t) => `<p class="empty">${t}</p>`;

  function meter(used, cap) {
    const p = cap ? Math.min(100, (used / cap) * 100) : 0;
    return `<div class="meter"><i class="${p > 95 ? "bad" : p > 80 ? "warn" : ""}" style="width:${p}%"></i></div>`;
  }

  // ---- overview ----
  function drawOverview() {
    const d = data;
    const prod = total(d.power, "produced"), use = total(d.power, "consumed"), cap = total(d.power, "capacity");
    $("ov-power").innerHTML = d.power && d.power.length
      ? `<div class="big">${mw(use)} <small>used of ${mw(cap)}</small></div>${meter(use, cap)}<div class="note">Making ${mw(prod)} across ${d.power.length} grid${d.power.length > 1 ? "s" : ""}</div>`
      : empty("No power grid yet.");
    chart($("ov-chart"), d.history || []);
    $("ov-players").innerHTML = (d.players || []).length
      ? d.players.slice().sort((a, b) => b.online - a.online).map((p) =>
        `<div class="row"><span>${esc(p.name)}</span><span class="tag ${p.online ? "ok" : ""}">${p.online ? "online" : "offline"}</span></div>`).join("")
      : empty("Nobody has joined yet.");
    const top = (d.production || []).slice(0, 6);
    $("ov-prod").innerHTML = top.length
      ? top.map((r) => `<div class="row"><span>${esc(r.item)}</span><span>${num(r.made)}/min</span></div>`).join("")
      : empty(d.buildings ? "No machines running." : "Needs ACE Stats 1.1 on the server.");
    const sk = d.sink || {};
    $("ov-sink").innerHTML = `<div class="big">${num(sk.coupons, 0)} <small>coupons to spend</small></div><div class="note">${num(sk.pointsToNextCoupon, 0)} points to the next one</div>`;
    const items = Object.entries(d.storage || {});
    $("ov-storage").innerHTML = items.length
      ? items.slice(0, 8).map(([k, v]) => `<div class="row"><span>${esc(k)}</span><span>${num(v, 0)}</span></div>`).join("")
      : empty("Nothing uploaded yet.");
    $("ov-trains").innerHTML = (d.trains || []).length
      ? d.trains.map((t) => `<div class="row"><span>${esc(t.name || "Train")}</span></div>`).join("")
      : empty("No trains yet.");
  }

  // ---- production ----
  function drawProduction() {
    const q = $("prod-q").value.trim().toLowerCase();
    const rows = (data.production || []).filter((r) => !q || r.item.toLowerCase().includes(q));
    $("prod").innerHTML = !data.buildings ? `<tr><td>${empty("Needs ACE Stats 1.1 on the server.")}</td></tr>` : rows.length
      ? `<tr><th>Item</th><th class="n">Made</th><th class="n">Used</th><th class="n">Spare</th></tr>` +
        rows.map((r) => `<tr><td>${esc(r.item)}</td><td class="n">${num(r.made)}</td><td class="n">${num(r.used)}</td>` +
          `<td class="n ${r.net < -0.01 ? "neg" : r.net > 0.01 ? "pos" : ""}">${r.net > 0 ? "+" : ""}${num(r.net)}</td></tr>`).join("")
      : `<tr><td>${empty("Nothing being made right now.")}</td></tr>`;
  }

  // ---- power ----
  function drawPower() {
    chart($("pw-chart"), data.history || []);
    const c = data.power || [];
    $("circuits").innerHTML = c.length
      ? `<tr><th>Grid</th><th class="n">Making</th><th class="n">Using</th><th class="n">Capacity</th><th class="n">Max use</th><th class="n">Battery in</th></tr>` +
        c.map((g) => `<tr><td>#${esc(g.id)}</td><td class="n">${mw(g.produced)}</td><td class="n">${mw(g.consumed)}</td><td class="n">${mw(g.capacity)}</td>` +
          `<td class="n ${g.maxUse > g.capacity ? "neg" : ""}">${mw(g.maxUse)}</td><td class="n">${mw(g.battery)}</td></tr>`).join("")
      : `<tr><td>${empty("No power grid yet.")}</td></tr>`;
    const gens = group(data.generators || [], (g) => g.name + "|" + (g.fuel || ""));
    $("gens").innerHTML = gens.length
      ? `<tr><th>Generator</th><th>Fuel</th><th class="n">Count</th><th class="n">Running</th><th class="n">Making</th><th class="n">Max</th></tr>` +
        gens.map(([, l]) => `<tr><td>${esc(l[0].name)}</td><td>${esc(l[0].fuel || "–")}</td><td class="n">${l.length}</td>` +
          `<td class="n">${l.filter((g) => g.producing).length}</td><td class="n">${mw(total(l, "powerMW"))}</td><td class="n">${mw(total(l, "maxMW"))}</td></tr>`).join("")
      : `<tr><td>${empty(data.generators ? "No generators yet." : "Needs ACE Stats 1.1 on the server.")}</td></tr>`;
  }

  function group(list, key) {
    const m = new Map();
    list.forEach((x) => { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }

  // ---- buildings ----
  function drawBuildings() {
    const all = data.buildings || [];
    const f = $("b-filter").value;
    const list = all.filter((b) => !f || (f === "idle" ? !b.producing || b.paused : b.producing && !b.paused));
    const g = group(list, (b) => b.name);
    $("bsum").innerHTML = g.length
      ? `<tr><th>Machine</th><th class="n">Count</th><th class="n">Working</th><th class="n">Idle</th><th class="n">Avg. efficiency</th></tr>` +
        g.map(([n, l]) => {
          const w = l.filter((b) => b.producing && !b.paused).length;
          const eff = l.reduce((a, b) => a + (b.productivity || 0), 0) / l.length;
          return `<tr><td>${esc(n)}</td><td class="n">${l.length}</td><td class="n">${w}</td><td class="n ${l.length - w ? "neg" : ""}">${l.length - w}</td><td class="n">${num(eff * 100, 0)}%</td></tr>`;
        }).join("")
      : `<tr><td>${empty(data.buildings ? "No machines here." : "Needs ACE Stats 1.1 on the server.")}</td></tr>`;
    $("blist").innerHTML = list.length
      ? `<tr><th>Machine</th><th>Recipe</th><th>State</th><th class="n">Clock</th><th>Makes</th></tr>` +
        list.slice(0, 500).map((b) => `<tr><td>${esc(b.name)}</td><td>${esc(b.recipe || "–")}</td>` +
          `<td><span class="tag ${b.paused ? "bad" : b.producing ? "ok" : "bad"}">${b.paused ? "paused" : b.producing ? "working" : b.recipe ? "idle" : "no recipe"}</span></td>` +
          `<td class="n">${num((b.potential || 0) * 100, 0)}%</td><td>${b.outputs.map((o) => `${num(o.perMin)} ${esc(o.item)}`).join(", ")}</td></tr>`).join("")
      : "";
  }

  // ---- resources ----
  function drawResources() {
    const ex = data.extractors || [];
    const g = group(ex, (e) => e.resource || "?");
    $("res").innerHTML = g.length
      ? `<tr><th>Resource</th><th class="n">Per minute</th><th class="n">Miners</th><th class="n">Pure</th><th class="n">Normal</th><th class="n">Impure</th></tr>` +
        g.map(([r, l]) => `<tr><td>${esc(r)}</td><td class="n">${num(total(l.filter((e) => e.producing), "perMin"))}</td><td class="n">${l.length}</td>` +
          ["Pure", "Normal", "Impure"].map((p) => `<td class="n">${l.filter((e) => e.purity === p).length || ""}</td>`).join("") + `</tr>`).join("")
      : `<tr><td>${empty(data.extractors ? "No miners yet." : "Needs ACE Stats 1.1 on the server.")}</td></tr>`;
    $("miners").innerHTML = ex.length
      ? `<tr><th>Building</th><th>Resource</th><th>Node</th><th class="n">Per minute</th><th>State</th></tr>` +
        ex.map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(e.resource)}</td><td>${esc(e.purity || "–")}</td><td class="n">${num(e.perMin)}</td>` +
          `<td><span class="tag ${e.producing ? "ok" : "bad"}">${e.producing ? "running" : "stopped"}</span></td></tr>`).join("")
      : "";
  }

  // ---- chart: power over the last hour ----
  function chart(cv, h) {
    const W = (cv.width = cv.clientWidth * devicePixelRatio), H = (cv.height = (+cv.getAttribute("height")) * devicePixelRatio);
    const x = cv.getContext("2d");
    x.clearRect(0, 0, W, H);
    if (h.length < 2) return;
    const max = Math.max(1, ...h.map((r) => Math.max(r[1], r[2]))) * 1.1;
    const t0 = h[0][0], t1 = h[h.length - 1][0] || t0 + 1;
    const line = (i, col) => {
      x.beginPath();
      h.forEach((r, j) => {
        const px = ((r[0] - t0) / (t1 - t0 || 1)) * W, py = H - (r[i] / max) * (H - 6) - 3;
        j ? x.lineTo(px, py) : x.moveTo(px, py);
      });
      x.strokeStyle = col; x.lineWidth = 2 * devicePixelRatio; x.stroke();
    };
    line(1, "#e0b354");
    line(2, "#45c58a");
    x.fillStyle = "#8f8da0"; x.font = `${11 * devicePixelRatio}px Manrope`;
    x.fillText(`${num(max / 1.1, 0)} MW`, 4, 12 * devicePixelRatio);
  }

  // ---- map: everything at its game coordinates (cm), no game art ----
  // The playable world is about 7.5 km across: x -3,246 m .. 4,253 m, y -3,750 m .. 3,750 m.
  const WORLD = { x0: -324600, x1: 425300, y0: -375000, y1: 375000 };
  const view = { cx: (WORLD.x0 + WORLD.x1) / 2, cy: 0, span: WORLD.x1 - WORLD.x0, fitted: false };
  function fit() {
    const pts = [...(data.buildings || []), ...(data.generators || []), ...(data.extractors || []), ...(data.players || [])]
      .filter((p) => p.x != null);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 40000) * 1.3;
    Object.assign(view, { cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, span, fitted: true });
  }
  function drawMap() {
    if (!view.fitted) fit();
    const cv = $("map"), S = cv.clientWidth * devicePixelRatio;
    cv.width = cv.height = S;
    const x = cv.getContext("2d");
    const k = S / view.span;
    const P = (p) => [(p.x - view.cx) * k + S / 2, (p.y - view.cy) * k + S / 2];
    // grid: about 6-12 lines across, in round metres
    x.strokeStyle = "rgba(255,255,255,.06)"; x.lineWidth = 1;
    const step = [10000, 25000, 50000, 100000, 250000, 500000, 1000000].find((s) => view.span / s <= 12) || 1000000;
    for (let g = Math.floor((view.cx - view.span) / step) * step; g < view.cx + view.span; g += step) {
      const [a] = P({ x: g, y: 0 }); x.beginPath(); x.moveTo(a, 0); x.lineTo(a, S); x.stroke();
    }
    for (let g = Math.floor((view.cy - view.span) / step) * step; g < view.cy + view.span; g += step) {
      const [, b] = P({ x: 0, y: g }); x.beginPath(); x.moveTo(0, b); x.lineTo(S, b); x.stroke();
    }
    x.strokeStyle = "rgba(255,255,255,.18)";
    const [wx0, wy0] = P({ x: WORLD.x0, y: WORLD.y0 }), [wx1, wy1] = P({ x: WORLD.x1, y: WORLD.y1 });
    x.strokeRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    const dot = (list, col, r) => {
      x.fillStyle = col;
      (list || []).forEach((p) => { if (p.x == null) return; const [a, b] = P(p); x.beginPath(); x.arc(a, b, r * devicePixelRatio, 0, 7); x.fill(); });
    };
    dot(data.buildings, "#8b7bff", 2.5);
    dot(data.generators, "#e0b354", 3.5);
    dot(data.extractors, "#45c58a", 3.5);
    dot(data.trains, "#4ea8ff", 4);
    dot((data.players || []).filter((p) => p.online), "#ff4f5e", 5);
    x.fillStyle = "#eceaf3"; x.font = `${12 * devicePixelRatio}px Manrope`;
    (data.players || []).filter((p) => p.online && p.x != null).forEach((p) => { const [a, b] = P(p); x.fillText(p.name, a + 8 * devicePixelRatio, b + 4 * devicePixelRatio); });
    x.fillStyle = "#8f8da0";
    x.fillText(`grid squares: ${step >= 100000 ? step / 100000 + " km" : step / 100 + " m"}`, 8 * devicePixelRatio, S - 8 * devicePixelRatio);
  }
  (() => {
    const cv = $("map");
    let drag = null;
    cv.addEventListener("wheel", (e) => { e.preventDefault(); view.span *= e.deltaY > 0 ? 1.2 : 1 / 1.2; view.fitted = true; drawMap(); }, { passive: false });
    cv.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const k = view.span / cv.clientWidth;
      view.cx -= (e.clientX - drag[0]) * k; view.cy -= (e.clientY - drag[1]) * k; drag = [e.clientX, e.clientY]; view.fitted = true; drawMap();
    });
    cv.addEventListener("pointerup", () => (drag = null));
  })();

  show(tab);
  load();
  setInterval(load, 10000);
  addEventListener("resize", () => data && draw());
})();
