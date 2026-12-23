// "Will it fit?" on the live map (?fit=<blueprint name>): shows a blueprint's footprint where you click, turns it,
// lists existing buildings it would sit on, and compares its cost with the server's storage.
// Loaded by ../app.js only when ?fit= is in the address; uses window.AceMap from there.
(() => {
  "use strict";
  const M = window.AceMap; if (!M) return;
  const { map, L } = M;
  const name = new URLSearchParams(location.search).get("fit");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (n, d = 1) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
  const KIND = { machine: "#e0b354", extractor: "#d98a4a", power: "#8b7bff", pole: "#8b7bff", storage: "#4ea8ff", logistics: "#45c58a", structure: "#8a8b9a", other: "#9a98aa" };

  const box = document.createElement("div");
  box.className = "glass fitbox";
  box.innerHTML = `<b>Will it fit?</b><div class="note">Loading ${esc(name)}…</div>`;
  document.body.appendChild(box);
  const style = document.createElement("style");
  style.textContent = `.fitbox{position:fixed;z-index:1001;right:70px;bottom:14px;width:330px;max-height:calc(100vh - 180px);overflow:auto;padding:14px 16px;font-size:13.5px}
    .fitbox b{font:700 18px Rajdhani,sans-serif}.fitbox .btns{display:flex;gap:6px;margin:10px 0}.fitbox button,.fitbox a.b{flex:1;border:1px solid var(--line-strong);background:var(--surface-2);color:var(--text);border-radius:10px;padding:7px 8px;font:700 12.5px Manrope,sans-serif;cursor:pointer;text-align:center;text-decoration:none}
    .fitbox .bad{color:#ff8a8a}.fitbox .good{color:var(--good)}.fitbox .row{padding:5px 0}
    @media (max-width:720px){.fitbox{left:14px;right:14px;width:auto;top:auto;bottom:14px;max-height:45vh}}`;
  document.head.appendChild(style);

  let a = null, at = null, turn = 0;
  const layer = L.layerGroup().addTo(map);

  async function load() {
    const base = M.api.replace(/\/api\/satisfactory$/, "");
    const get = async (ext) => { const r = await fetch(`${base}/api/blueprints/file?name=${encodeURIComponent(name)}&ext=${ext}`); if (!r.ok) throw new Error("not on the server"); return r.arrayBuffer(); };
    try {
      const [sbp, cfg] = await Promise.all([get("sbp"), get("sbpcfg")]);
      let game = { items: {}, recipes: {}, buildings: {} };
      try { game = await (await fetch(M.assets + "blueprints/game.json")).json(); } catch (e) {}
      a = window.AceBlueprint.analyze(window.AceSFP.parseBlueprint(name, sbp, cfg), game);
      at = map.getCenter();
      map.setView(at, Math.max(map.getZoom(), 1.5));
      draw();
    } catch (e) { box.innerHTML = `<b>Will it fit?</b><div class="note">Couldn't load ${esc(name)}: ${esc(e.message)}</div>${closeBtn()}`; }
  }
  const closeBtn = () => `<div class="btns"><a class="b" href="${location.pathname}">Done</a></div>`;

  // blueprint-local cm -> world cm, turned around the blueprint centre
  const toWorld = (x, y) => {
    const t = turn * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    return { x: at.lng * 100 + x * c - y * s, y: -at.lat * 100 + x * s + y * c };
  };
  const ll = (p) => L.latLng(-p.y / 100, p.x / 100);
  function rect(b, pad) {
    const hx = b.s[0] * 50 + pad, hy = b.s[1] * 50 + pad, r = b.yaw * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => toWorld(b.x + x * c - y * s, b.y + x * s + y * c));
  }
  const inside = (pt, poly) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi, xj, yj] = [poly[i].x, poly[i].y, poly[j].x, poly[j].y];
      if ((yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };

  function draw() {
    layer.clearLayers();
    const half = a.designer.metres * 50;
    L.polygon([[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => ll(toWorld(x, y))),
      { color: "#e0b354", weight: 2, dashArray: "6 6", fill: false, interactive: false }).addTo(layer);
    const polys = [];
    a.blocks.forEach((b) => {
      const p = rect(b, 0);
      if (b.kind !== "structure") polys.push(rect(b, 100));
      L.polygon(p.map(ll), { color: KIND[b.kind] || KIND.other, weight: 1, fillOpacity: b.kind === "structure" ? 0.25 : 0.6, interactive: false }).addTo(layer);
    });
    a.belts.concat(a.pipes).forEach((l) => L.polyline(l.pts.map((p) => ll(toWorld(p[0], p[1]))), { color: /Pipe/.test(l.cls) ? "#ff9b3d" : "#c9c7d6", weight: 3, interactive: false }).addTo(layer));
    const area = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => toWorld(x, y));

    // existing things under it (the map only knows each building's centre, not its shape or height)
    const d = M.data || {};
    const things = [].concat(d.buildings || [], d.extractors || [], d.generators || [], d.containers || [], d.stations || []).filter((p) => p && p.x != null);
    const under = things.filter((p) => inside(p, area));
    const clash = under.filter((p) => polys.some((poly) => inside(p, poly)));
    clash.forEach((p) => L.circleMarker(ll(p), { radius: 9, color: "#ff4f5e", weight: 3, fill: false, interactive: false }).addTo(layer));

    const stock = new Map();
    const add = (k, v) => stock.set(k, (stock.get(k) || 0) + (+v || 0));
    Object.entries(d.storage || {}).forEach(([k, v]) => add(k, v));
    (d.containers || []).forEach((c) => (c.items || []).forEach((i) => add(i.item, i.count)));
    const short = a.cost.filter((c) => (stock.get(c.name) || 0) < c.count);

    box.innerHTML = `<b>${esc(name)}</b><div class="note" style="margin:2px 0 0">Mk.${a.designer.mk} · ${a.designer.metres} m square. Click the map to move it.</div>
      <div class="btns"><button data-t="-90">⟲ 90°</button><button data-t="-15">−15°</button><button data-t="15">+15°</button><button data-t="90">⟳ 90°</button></div>
      <div class="row ${clash.length ? "bad" : "good"}">${clash.length ? `Sits on ${clash.length} existing building${clash.length === 1 ? "" : "s"}` : "Nothing in the way"}${under.length > clash.length ? ` <span class="note">(${under.length - clash.length} more inside the square)</span>` : ""}</div>
      ${clash.slice(0, 6).map((p) => `<div class="note" style="margin:0">· ${esc(p.name || p.resource || "Building")}</div>`).join("")}
      <div class="row ${short.length ? "bad" : "good"}">${short.length ? "Storage is short of:" : "Storage has enough to place it"}</div>
      ${short.map((c) => `<div class="note" style="margin:0">· ${esc(c.name)}: need ${num(c.count, 0)}, have ${num(stock.get(c.name) || 0, 0)}</div>`).join("")}
      <p class="note">Checks map positions only: the map doesn't know building heights or shapes, so stacked floors can look like clashes.</p>
      <div class="btns"><a class="b" href="${M.assets}blueprints/#bp=${encodeURIComponent("server:" + name)}">Back to the blueprint</a><a class="b" href="${location.pathname}">Done</a></div>`;
    box.querySelectorAll("[data-t]").forEach((btn) => (btn.onclick = () => { turn = (turn + +btn.dataset.t + 360) % 360; draw(); }));
  }

  map.on("click", (e) => { if (!a) return; at = e.latlng; draw(); });
  addEventListener("keydown", (e) => { if (a && (e.key === "r" || e.key === "R") && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { turn = (turn + (e.shiftKey ? -90 : 90) + 360) % 360; draw(); } });
  load();
})();
