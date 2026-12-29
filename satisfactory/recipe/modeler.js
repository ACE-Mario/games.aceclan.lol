// ACE factory modeler: the board where you lay out a factory machine by machine (like Satisfactory Modeler).
//
// How to use it (also in the ? help box):
//   * double-click (or right-click) empty board  -> recipe chooser: pick a recipe, a miner/input, a sink or a splitter
//   * drag from a port (the dots) to another port -> a belt; drag a belt onto empty board -> chooser for what goes there
//   * type a limit at the bottom of a machine (1.5, 6/5, 1 1/5) and the calculator does the rest
//   * left-drag board = pan, scroll = zoom, right-drag board = box select, click a machine = select (shift adds)
//   * Delete, Ctrl+Z / Ctrl+Y, Ctrl+C / Ctrl+X / Ctrl+V, Ctrl+A; double-click or right-click a machine for its menu
//   * right-click a belt's label to remove it; drag the label to bend the belt; double-click it to straighten
//
// The numbers come from modelcalc.js. Boards are saved in this browser (localStorage "ace-modeler").
//
//   const M = AceModeler.create(hostElement, data, { summary: element, toast(text) })
//   M.loadPlan(plan)  puts a plan from the planner on the board (one machine box per recipe, miners limited)
(function (root) {
  "use strict";
  const C = root.AceModelCalc, G = root.AceGraph;
  const C2 = root.AceIcons;
  // tile sizes in board pixels (match the .mn rules in style.css):
  // title strip, then the body (input chips left, machine in the middle, output chips right), then the limit box
  const W = 262, WS = 158, HEAD = 26, ROWH = 38, BODY = 92, FOOT = 38;
  const KEY = "ace-modeler";
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (v) => (v == null ? "" : v === "?" ? "?" : !isFinite(v) ? "" : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : String(Math.round(v * 100) / 100));
  const hue = (s) => { let h = 0; for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) >>> 0; return h % 360; };
  const NAMES = { miner: "Input", sink: "AWESOME Sink", split: "Splitter / Merger", prio: "Priority Splitter / Merger" };

  function create(host, data, opts) {
    opts = opts || {};
    const toast = opts.toast || (() => {});
    const itemName = (it) => (it == null ? "Any item" : data.items[it] ? data.items[it][0] : it);
    const isRes = (it) => data.resources[it] != null;
    const fluid = (it) => !!(data.items[it] && data.items[it][1]);

    // ---------------- saved state ----------------
    // preview = a throwaway board (the Best recipes flow chart): nothing is saved and the board picker is hidden
    const PREVIEW = !!opts.preview;
    const saved = PREVIEW ? {} : (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
    const store = Object.assign({ boards: {}, current: "My factory", settings: {} }, saved);
    const settings = Object.assign({ calc: "full", style: "curve", snap: true, grid: 20 }, store.settings);
    let model = store.boards[store.current] || blankModel();
    let view = model.view || { x: 80, y: 80, k: 1 };
    let result = { values: {}, flows: {}, note: "" };
    const sel = new Set();
    const undo = [], redo = [];
    function blankModel() { return { nodes: [], edges: [], next: 1 }; }
    function persist() {
      if (PREVIEW) return;
      model.view = view; store.boards[store.current] = model; store.settings = settings;
      try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
    }
    // every change goes through here: remember the old board for undo, recalc, redraw, save
    function change(fn) {
      undo.push(JSON.stringify(model)); if (undo.length > 200) undo.shift(); redo.length = 0;
      fn(); recalc(); draw(); persist();
    }
    function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(model)); model = JSON.parse(undo.pop()); sel.clear(); recalc(); draw(); persist(); }
    function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(model)); model = JSON.parse(redo.pop()); sel.clear(); recalc(); draw(); persist(); }

    // ---------------- page parts ----------------
    host.classList.add("mhost"); if (PREVIEW) host.classList.add("preview");
    host.innerHTML = `
      <div class="mworld"><svg class="mwires"></svg><div class="mlabs"></div><div class="mnodes"></div></div>
      <div class="mbar glass">
        <select class="mboards" aria-label="Boards"></select>
        <button data-b="new" title="New empty board">New</button>
        <button data-b="rename" title="Rename this board">Rename</button>
        <button data-b="undo" title="Undo (Ctrl+Z)">↶</button><button data-b="redo" title="Redo (Ctrl+Y)">↷</button>
        <button data-b="fit" title="Fit everything on screen">Fit</button>
        <button data-b="export" title="Save this board as a file">Export</button>
        <button data-b="import" title="Open a board file">Import</button>
        <button data-b="settings" title="Settings">⚙</button>
        <button data-b="help" title="How it works">?</button>
        <input type="file" class="mfile" accept=".json,.acefactory" hidden>
      </div>
      <div class="mnote" hidden></div>
      <div class="mempty">Double-click the board to add a machine</div>
      <div class="mpop glass" hidden></div>`;
    const world = host.querySelector(".mworld"), svg = host.querySelector(".mwires"), layer = host.querySelector(".mnodes");
    const labsEl = host.querySelector(".mlabs"), pop = host.querySelector(".mpop"), note = host.querySelector(".mnote"), empty = host.querySelector(".mempty");
    const NS = "http://www.w3.org/2000/svg";
    const applyView = () => { world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; host.style.backgroundPosition = `${view.x}px ${view.y}px`; host.style.backgroundSize = `${22 * view.k}px ${22 * view.k}px`; };
    const toWorld = (cx, cy) => { const r = host.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; };
    const snap = (v) => (settings.snap ? Math.round(v / settings.grid) * settings.grid : Math.round(v));

    // ---------------- geometry ----------------
    const byId = (id) => model.nodes.find((n) => n.id === id);
    const ports = (n) => C.ports(n, data);
    const width = (n) => (n.type === "recipe" ? W : WS);
    const bodyH = (n) => { const p = ports(n); return Math.max(BODY, 8 + ROWH * Math.max(p.ins.length, p.outs.length)); };
    const height = (n) => HEAD + bodyH(n) + FOOT;
    // a port's chips are centred on their side of the body, so a lone port sits in the middle like in the game tools
    const portTop = (n, side, k) => { const cnt = ports(n)[side === "in" ? "ins" : "outs"].length; return HEAD + (bodyH(n) - ROWH * cnt) / 2 + ROWH * k; };
    const portXY = (n, side, k) => ({ x: n.x + (side === "in" ? 0 : width(n)), y: n.y + portTop(n, side, k) + ROWH / 2 });
    // the building drawn in the middle of a tile
    const tileBuilding = (n) => n.type === "recipe" ? (data.recipes[n.recipe] || {}).b
      : n.type === "miner" ? (n.item === "Water" ? "WaterPump" : n.item === "LiquidOil" ? "OilPump" : n.item && isRes(n.item) ? "Miner" : "Input")
      : n.type === "sink" ? "Sink" : n.type === "prio" ? "Prio" : "Splitter";

    // ---------------- calculating ----------------
    function recalc() {
      // limits are typed in shown machines (at the node's clock speed); the calculator works at 100 %
      const m = { nodes: model.nodes.map((n) => {
        const c = (n.clock || 100) / 100, L = C.parseAmount(n.limit);
        return Object.assign({}, n, { limit: n.type === "recipe" && L != null && !isNaN(L) ? String(L * c) : n.limit });
      }), edges: model.edges };
      try { result = C.calc(m, data, settings.calc); } catch (e) { result = { values: {}, flows: {}, note: "Couldn't calculate this board." }; }
      if (opts.summary) drawSummary();
    }

    // ---------------- drawing ----------------
    function nodeHtml(n) {
      const p = ports(n), v = result.values[n.id], c = (n.clock || 100) / 100;
      let title, big, unit = "", exact = "";
      if (n.type === "recipe") {
        const r = data.recipes[n.recipe] || { n: "?", b: "" }, b = data.buildings[r.b] || [r.b];
        title = esc(r.n) + (r.alt ? ' <span class="tag alt">ALT</span>' : "") + (n.clock && n.clock !== 100 ? ` <span class="mclk">${fmt(n.clock)}%</span>` : "");
        const machines = typeof v === "number" ? v / c : v;
        big = machines == null ? "" : machines === "?" ? "?" : fmt(machines);
        unit = "× " + esc(b[0]);
        if (typeof machines === "number") exact = C.fraction(machines) + " × " + b[0];
      } else {
        title = esc(n.type === "miner" ? (n.item && isRes(n.item) ? "Miner" : "Input") : NAMES[n.type]) + (n.item ? ` <span class="msub">${esc(itemName(n.item))}</span>` : "");
        big = v == null ? "" : v === "?" ? "?" : fmt(v);
        unit = (n.item && fluid(n.item) ? "m³" : "") + "/min";
        if (typeof v === "number") exact = C.fraction(v) + " a minute";
      }
      // one port = an item chip on the tile's edge with what flows through it beside it; drag it to make a belt
      const chip = (q, k, side) => {
        const rate = typeof v === "number" ? v * q.k : null;
        return `<div class="mp ${side}" data-side="${side}" data-k="${k}" style="top:${portTop(n, side, k)}px" title="${esc(itemName(q.item))}${rate != null ? " · " + C.fraction(rate) + "/min" : ""} (drag to make a belt)">
          <span class="chip" style="--c:${q.item ? `hsl(${hue(q.item)} 60% 55%)` : "var(--muted)"}">${C2.item(q.item)}</span><em>${rate != null ? fmt(rate) : v === "?" ? "?" : ""}</em></div>`;
      };
      const lim = n.limit || "";
      const bad = lim && isNaN(C.parseAmount(lim));
      return `<div class="mn ${n.type}${sel.has(n.id) ? " sel" : ""}${v == null && settings.calc !== "none" ? " blank" : ""}${v === 0 ? " zero" : ""}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px;width:${width(n)}px;height:${height(n)}px">
        <div class="mh" title="${esc(n.type === "recipe" ? (data.recipes[n.recipe] || {}).n || "" : itemName(n.item))}">${title}</div>
        <div class="mc" style="top:${HEAD}px;height:${bodyH(n)}px"><span class="mbld">${C2.building(tileBuilding(n))}</span>
          <div class="mv" title="${esc(exact)}">${big !== "" ? `<b>${big}</b><small>${unit}</small>` : '<span class="mdash" title="Nothing limits this yet">–</span>'}</div></div>
        ${p.ins.map((q, k) => chip(q, k, "in")).join("")}${p.outs.map((q, k) => chip(q, k, "out")).join("")}
        <div class="ml"><input class="${bad ? "bad" : ""}" value="${esc(lim)}" placeholder="${settings.calc === "manual" ? "target" : "limit"}${n.type === "recipe" ? " machines" : " /min"}" aria-label="Limit"></div>
      </div>`;
    }
    function wirePath(a, b, via) {
      if (via) return wirePath(a, via, null) + " " + wirePath(via, b, null).replace(/^M[^ ]+ /, "");
      if (settings.style === "direct") return `M${a.x},${a.y} L${b.x},${b.y}`;
      if (settings.style === "2d") { const mx = (a.x + b.x) / 2; return `M${a.x},${a.y} L${mx},${a.y} L${mx},${b.y} L${b.x},${b.y}`; }
      const dx = Math.max(50, Math.abs(b.x - a.x) / 2);
      return `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
    }
    function drawWires() {
      let h = "", labs = "";
      for (const e of model.edges) {
        const a = byId(e.from), b = byId(e.to); if (!a || !b) continue;
        const pa = portXY(a, "out", e.fp), pb = portXY(b, "in", e.tp);
        const item = (ports(a).outs[e.fp] || {}).item || (ports(b).ins[e.tp] || {}).item;
        const f = result.flows[e.id], col = item ? `hsl(${hue(item)} 60% 58%)` : "#999";
        const mid = e.via || { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
        const label = f == null ? (settings.calc === "none" ? "" : "–") : fmt(f);
        const tip = `${itemName(item)}${typeof f === "number" ? " · " + C.fraction(f) + "/min · " + G.carrier(f, item && fluid(item)) : ""}`;
        h += `<path class="mw${item && fluid(item) ? " fluid" : ""}${f === 0 ? " idle" : ""}" d="${wirePath(pa, pb, e.via)}" stroke="${col}"/>`;
        // the belt's label: what it carries and how much; drag it to bend the belt, right-click to remove the belt
        labs += `<div class="mlab${f === 0 ? " idle" : ""}" data-e="${esc(e.id)}" style="left:${mid.x}px;top:${mid.y}px" title="${esc(tip)}">${C2.item(item)}<b>${esc(label)}</b></div>`;
      }
      svg.innerHTML = h + '<path class="mw temp" d="" hidden/>';
      labsEl.innerHTML = labs;
    }
    function draw() {
      layer.innerHTML = model.nodes.map(nodeHtml).join("");
      drawWires(); applyView();
      empty.hidden = model.nodes.length > 0;
      note.hidden = !result.note; note.textContent = result.note || "";
      drawBoards();
    }
    function drawBoards() {
      const s = host.querySelector(".mboards");
      s.innerHTML = Object.keys(Object.assign({ [store.current]: 1 }, store.boards)).map((k) => `<option${k === store.current ? " selected" : ""}>${esc(k)}</option>`).join("");
    }

    // ---------------- summary panel: what the whole board makes, uses and needs ----------------
    function drawSummary() {
      const el = opts.summary, mach = {}, inputs = {}, outputs = {}, alts = new Set();
      let power = 0, made = 0, blanks = 0;   // made = MW from power plants on the board
      for (const n of model.nodes) {
        const v = result.values[n.id], p = ports(n);
        if (typeof v !== "number") { if (v == null && settings.calc !== "none") blanks++; continue; }
        if (n.type === "recipe") {
          const r = data.recipes[n.recipe], b = data.buildings[r.b] || [r.b, 0], c = (n.clock || 100) / 100, count = v / c;
          const m = (mach[b[0]] = mach[b[0]] || { exact: 0, built: 0, key: r.b }); m.exact += count; m.built += Math.ceil(count - 1e-6);
          // power grows faster than clock speed in the game (exponent 1.321929)
          power += count * (r.mw != null ? r.mw : b[1]) * Math.pow(c, 1.321929);
          made += count * (r.gen || 0) * c;      // a plant's output scales straight with its clock
          if (r.alt) alts.add(r.n);
        }
        if (n.type === "miner") inputs[n.item] = (inputs[n.item] || 0) + v;
        if (n.type === "sink" && n.item) outputs[n.item] = (outputs[n.item] || 0) + v;
        p.outs.forEach((q, k) => {     // a loose output leaves the build: it's a product
          if (n.type === "miner" || model.edges.some((e) => e.from === n.id && e.fp === k) || !q.item) return;
          const r = v * q.k; if (r > 1e-6) outputs[q.item] = (outputs[q.item] || 0) + r;
        });
      }
      const list = (o, unit) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="srow"><span>${C2.item(k)}${esc(itemName(k))}</span><b title="${esc(C.fraction(v))}">${fmt(v)}${fluid(k) ? " m³" : ""}${unit}</b></div>`).join("") || '<div class="muted">None</div>';
      el.innerHTML = `<h3>Summary</h3>
        <div class="skpis"><div class="skpi"><b>${fmt(power)}</b><span>MW</span></div>${made ? `<div class="skpi"><b>${fmt(made)}</b><span>MW made</span></div>` : ""}<div class="skpi"><b>${Object.values(mach).reduce((a, m) => a + m.built, 0)}</b><span>machines</span></div></div>
        <h4>Machines</h4>${Object.entries(mach).map(([k, m]) => `<div class="srow"><span>${C2.building(m.key)}${esc(k)}</span><b title="${esc(C.fraction(m.exact))} exactly">${m.built} <small>(${fmt(m.exact)})</small></b></div>`).join("") || '<div class="muted">None</div>'}
        <h4>Coming in</h4>${list(inputs, "/min")}
        <h4>Going out</h4>${list(outputs, "/min")}
        ${alts.size ? `<h4>Alternate recipes</h4>${[...alts].map((a) => `<div class="srow"><span>${esc(a)}</span></div>`).join("")}` : ""}
        ${blanks ? `<p class="note">${blanks} blank: nothing limits ${blanks > 1 ? "those machines" : "that machine"}.</p>` : ""}`;
    }

    // ---------------- adding things ----------------
    function addNode(spec, x, y) {
      const n = Object.assign({ id: model.next++, x: snap(x), y: snap(y), limit: "", clock: 100 }, spec);
      model.nodes.push(n); return n;
    }
    function connect(fromId, fp, toId, tp) {
      const a = byId(fromId), b = byId(toId); if (!a || !b || a === b && false) return false;
      const oi = ports(a).outs[fp], ii = ports(b).ins[tp]; if (!oi || !ii) return false;
      if (oi.item && ii.item && oi.item !== ii.item) { toast(`${itemName(oi.item)} can't go into ${itemName(ii.item)}`); return false; }
      if (model.edges.some((e) => e.from === fromId && e.fp === fp && e.to === toId && e.tp === tp)) return false;
      // a splitter, sink or input that takes any item becomes that item
      if (!oi.item && ii.item) a.item = ii.item;
      if (!ii.item && oi.item) b.item = oi.item;
      model.edges.push({ id: "e" + model.next++, from: fromId, fp, to: toId, tp });
      return true;
    }

    // the chooser: specialty machines on the left, recipes on the right, search on top.
    // wire = { from: {id, k, item} } or { to: {id, k, item} } when a belt was dropped on empty board
    function openChooser(cx, cy, wire) {
      const at = toWorld(cx, cy);
      const want = wire && (wire.from ? wire.from.item : wire.to.item);
      const fits = (id) => {
        if (!wire || !want) return true;
        const r = data.recipes[id];
        return wire.from ? r.i.some(([it]) => it === want) : r.p.some(([it]) => it === want);
      };
      const ids = Object.keys(data.recipes).filter(fits).sort((a, b) => data.recipes[a].n.localeCompare(data.recipes[b].n));
      const spec = [];
      if (!wire || wire.to) spec.push(["miner", "Input / Miner", wire && want ? itemName(want) : "a raw resource or anything made elsewhere"]);
      if (!wire || wire.from) spec.push(["sink", "AWESOME Sink", "eats anything"]);
      spec.push(["split", "Splitter / Merger", "share one item"], ["prio", "Priority Splitter / Merger", "top side first"]);
      pop.innerHTML = `<input class="mq" placeholder="Search recipes${want ? " with " + esc(itemName(want)) : ""}" aria-label="Search recipes">
        <div class="mch"><div class="mspec">${spec.map(([t, a, b]) => `<button data-t="${t}" class="row">${C2.building(t === "miner" ? "Miner" : t === "sink" ? "Sink" : t === "prio" ? "Prio" : "Splitter")}<div><b>${a}</b><span>${esc(b)}</span></div></button>`).join("")}</div>
        <div class="mrec"></div></div>`;
      const list = pop.querySelector(".mrec"), q = pop.querySelector(".mq");
      const show = () => {
        const s = q.value.trim().toLowerCase();
        const hit = ids.filter((id) => { const r = data.recipes[id]; return !s || r.n.toLowerCase().includes(s) || r.p.some(([it]) => itemName(it).toLowerCase().includes(s)) || (data.buildings[r.b] || [""])[0].toLowerCase().includes(s); });
        list.innerHTML = hit.slice(0, 120).map((id) => { const r = data.recipes[id];
          return `<button data-r="${esc(id)}" class="row" title="${esc((data.buildings[r.b] || [r.b])[0])} · ${esc(r.i.map(([it]) => itemName(it)).join(" + ") || "nothing")} → ${esc(r.p.map(([it]) => itemName(it)).join(" + "))}">${C2.item(r.p[0][0])}<div><b>${esc(r.n)}${r.alt ? ' <span class="tag alt">ALT</span>' : ""}</b>
            <span class="flow">${C2.building(r.b)}<i>${r.i.map(([it, k]) => C2.item(it)).join("") || "–"}</i>→<i>${r.p.map(([it]) => C2.item(it)).join("")}</i></span></div></button>`; }).join("") || '<div class="muted pad">No recipe matches.</div>';
      };
      show(); q.oninput = show;
      placePop(cx, cy);
      setTimeout(() => q.focus(), 0);
      pop.onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.t === "miner" && !(wire && want)) { pickResource(cx, cy, at); return; }
        change(() => {
          let n;
          if (b.dataset.r) n = addNode({ type: "recipe", recipe: b.dataset.r }, at.x, at.y);
          else n = addNode({ type: b.dataset.t, item: want || null }, at.x, at.y);
          if (wire) {
            const p = ports(n);
            if (wire.from) { const k = Math.max(0, p.ins.findIndex((x) => !x.item || x.item === want)); n.x = snap(at.x); connect(wire.from.id, wire.from.k, n.id, k); }
            else { const k = Math.max(0, p.outs.findIndex((x) => !x.item || x.item === want)); n.x = snap(at.x - width(n)); connect(n.id, k, wire.to.id, wire.to.k); }
          }
          sel.clear(); sel.add(n.id);
        });
        closePop();
      };
    }
    // Input / Miner with no belt yet: pick what comes in (raw resources first)
    function pickResource(cx, cy, at) {
      const res = Object.keys(data.resources).sort((a, b) => itemName(a).localeCompare(itemName(b)));
      const other = Object.keys(data.items).filter((k) => !isRes(k)).sort((a, b) => itemName(a).localeCompare(itemName(b)));
      pop.innerHTML = `<input class="mq" placeholder="What comes in?" aria-label="Item"><div class="mrec one"></div>`;
      const list = pop.querySelector(".mrec"), q = pop.querySelector(".mq");
      const show = () => { const s = q.value.trim().toLowerCase();
        list.innerHTML = [...res, ...other].filter((k) => !s || itemName(k).toLowerCase().includes(s)).slice(0, 100)
          .map((k) => `<button data-i="${esc(k)}" class="row">${C2.item(k)}<div><b>${esc(itemName(k))}</b><span>${isRes(k) ? "raw resource" : "made elsewhere"}</span></div></button>`).join(""); };
      show(); q.oninput = show; setTimeout(() => q.focus(), 0);
      pop.onclick = (ev) => { const b = ev.target.closest("button[data-i]"); if (!b) return;
        change(() => { const n = addNode({ type: "miner", item: b.dataset.i }, at.x, at.y); sel.clear(); sel.add(n.id); }); closePop(); };
    }
    // a machine's menu: other recipes for the same thing, clock speed, duplicate, delete
    function openMenu(n, cx, cy) {
      let h = `<div class="mmenu"><div class="mmh">${n.type === "recipe" ? esc(data.recipes[n.recipe].n) : esc(NAMES[n.type] || "Input")}</div>`;
      if (n.type === "recipe") {
        const main = data.recipes[n.recipe].p[0][0];
        const others = Object.keys(data.recipes).filter((id) => id !== n.recipe && data.recipes[id].p.some(([it]) => it === main));
        if (others.length) h += `<div class="mml">Other ways to make ${esc(itemName(main))}</div>` + others.map((id) => `<button data-swap="${esc(id)}" class="row">${C2.building(data.recipes[id].b)}<span>${esc(data.recipes[id].n)}${data.recipes[id].alt ? ' <span class="tag alt">ALT</span>' : ""}<span class="muted"> · ${esc((data.buildings[data.recipes[id].b] || [""])[0])}</span></span></button>`).join("");
        h += `<label class="mml">Clock speed % <input type="number" class="mclock" min="1" max="250" step="any" value="${n.clock || 100}"></label>`;
      } else if (n.item) h += `<button data-any>Take any item again</button>`;
      h += `<button data-dup>Duplicate</button><button data-cut>Remove its belts</button><button data-del class="danger">Delete</button></div>`;
      pop.innerHTML = h; placePop(cx, cy);
      pop.onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.swap) change(() => { n.recipe = b.dataset.swap; const p = ports(n);
          // keep the belts whose item is still on the same side
          model.edges = model.edges.filter((e) => (e.from !== n.id || (p.outs[e.fp] && p.outs[e.fp].item === (ports(byId(e.to)).ins[e.tp] || {}).item)) && (e.to !== n.id || (p.ins[e.tp] && p.ins[e.tp].item === (ports(byId(e.from)).outs[e.fp] || {}).item))); });
        else if (b.hasAttribute("data-any")) change(() => { n.item = null; model.edges = model.edges.filter((e) => e.from !== n.id && e.to !== n.id); });
        else if (b.hasAttribute("data-dup")) change(() => { const c = addNode(Object.assign({}, n, { id: undefined }), n.x + 40, n.y + 40); c.id = model.next - 1; sel.clear(); sel.add(c.id); });
        else if (b.hasAttribute("data-cut")) change(() => { model.edges = model.edges.filter((e) => e.from !== n.id && e.to !== n.id); });
        else if (b.hasAttribute("data-del")) change(() => removeNodes(new Set([n.id])));
        closePop();
      };
      const ck = pop.querySelector(".mclock");
      if (ck) ck.onchange = () => { const v = Math.min(250, Math.max(1, +ck.value || 100)); change(() => (n.clock = v)); };
    }
    function placePop(cx, cy) {
      const r = host.getBoundingClientRect();
      pop.hidden = false;
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      pop.style.left = Math.max(8, Math.min(r.width - pw - 8, cx - r.left)) + "px";
      pop.style.top = Math.max(8, Math.min(r.height - ph - 8, cy - r.top)) + "px";
    }
    function closePop() { pop.hidden = true; pop.innerHTML = ""; pop.onclick = null; }
    function removeNodes(ids) {
      model.nodes = model.nodes.filter((n) => !ids.has(n.id));
      model.edges = model.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
      ids.forEach((id) => sel.delete(id));
    }

    // ---------------- mouse and touch ----------------
    let drag = null;   // { kind: "pan" | "box" | "nodes" | "wire" | "label", ... }
    host.addEventListener("contextmenu", (ev) => ev.preventDefault());
    host.addEventListener("pointerdown", (ev) => {
      if (ev.target.closest(".mpop, .mbar, .ml input")) return;
      if (!pop.hidden) closePop();
      const portEl = ev.target.closest(".mp"), nodeEl = ev.target.closest(".mn"), lab = ev.target.closest(".mlab");
      // keep getting moves even when the pointer leaves the board; some browsers and embedded views refuse, which is fine
      try { host.setPointerCapture(ev.pointerId); } catch (_) { /* window listeners below still see the moves */ }
      ev.preventDefault();   // stops the browser starting a text selection or image drag instead
      const start = { x: ev.clientX, y: ev.clientY, moved: false, button: ev.button };
      if (portEl && ev.button === 0) {
        const id = +nodeEl.dataset.id, side = portEl.dataset.side, k = +portEl.dataset.k, n = byId(id);
        drag = Object.assign(start, { kind: "wire", id, side, k, item: (side === "out" ? ports(n).outs[k] : ports(n).ins[k]).item });
      } else if (lab) {
        const e = model.edges.find((x) => x.id === lab.dataset.e);
        if (ev.button === 2) { change(() => (model.edges = model.edges.filter((x) => x !== e))); return; }
        drag = Object.assign(start, { kind: "label", e });
      } else if (nodeEl) {
        const id = +nodeEl.dataset.id;
        if (ev.button === 2) { openMenu(byId(id), ev.clientX, ev.clientY); return; }
        if (ev.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); }
        else if (!sel.has(id)) { sel.clear(); sel.add(id); }
        drag = Object.assign(start, { kind: "nodes", orig: [...sel].map((i) => { const n = byId(i); return [n, n.x, n.y]; }), before: JSON.stringify(model) });
        layer.querySelectorAll(".mn").forEach((el) => el.classList.toggle("sel", sel.has(+el.dataset.id)));
      } else {
        drag = Object.assign(start, { kind: ev.button === 2 ? "box" : "pan", vx: view.x, vy: view.y });
      }
    });
    window.addEventListener("pointermove", (ev) => {
      if (!drag) return;
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (!drag.moved) return;
      if (drag.kind === "pan") { view.x = drag.vx + dx; view.y = drag.vy + dy; applyView(); }
      else if (drag.kind === "nodes") {
        for (const [n, x, y] of drag.orig) { n.x = snap(x + dx / view.k); n.y = snap(y + dy / view.k); const el = layer.querySelector(`[data-id="${n.id}"]`); if (el) { el.style.left = n.x + "px"; el.style.top = n.y + "px"; } }
        drawWires();
      } else if (drag.kind === "label") { drag.e.via = toWorld(ev.clientX, ev.clientY); drawWires(); }
      else if (drag.kind === "wire") {
        const n = byId(drag.id), p = portXY(n, drag.side, drag.k), w = toWorld(ev.clientX, ev.clientY);
        const t = svg.querySelector(".temp"); t.hidden = false;
        t.setAttribute("d", drag.side === "out" ? wirePath(p, w) : wirePath(w, p));
      } else if (drag.kind === "box") {
        let b = host.querySelector(".mbox"); if (!b) { b = document.createElement("div"); b.className = "mbox"; host.appendChild(b); }
        const r = host.getBoundingClientRect();
        Object.assign(b.style, { left: Math.min(drag.x, ev.clientX) - r.left + "px", top: Math.min(drag.y, ev.clientY) - r.top + "px", width: Math.abs(dx) + "px", height: Math.abs(dy) + "px" });
      }
    });
    window.addEventListener("pointerup", (ev) => {
      const d = drag; drag = null; if (!d) return;
      if (d.kind === "pan" && !d.moved) { if (sel.size) { sel.clear(); draw(); } }
      else if (d.kind === "box") {
        const b = host.querySelector(".mbox"); if (b) b.remove();
        if (!d.moved) { openChooser(ev.clientX, ev.clientY); return; }     // a right click on the board = chooser
        const a = toWorld(d.x, d.y), z = toWorld(ev.clientX, ev.clientY);
        const x0 = Math.min(a.x, z.x), x1 = Math.max(a.x, z.x), y0 = Math.min(a.y, z.y), y1 = Math.max(a.y, z.y);
        if (!ev.shiftKey) sel.clear();
        model.nodes.forEach((n) => { if (n.x < x1 && n.x + width(n) > x0 && n.y < y1 && n.y + height(n) > y0) sel.add(n.id); });
        draw();
      } else if (d.kind === "nodes" && d.moved) { undo.push(d.before); redo.length = 0; persist(); }
      else if (d.kind === "label" && d.moved) persist();
      else if (d.kind === "wire") {
        const t = svg.querySelector(".temp"); if (t) t.hidden = true;
        if (!d.moved) return;
        const under = document.elementFromPoint(ev.clientX, ev.clientY), portEl = under && under.closest(".mp"), nodeEl = under && under.closest(".mn");
        if (portEl && nodeEl && portEl.dataset.side !== d.side) {
          const id = +nodeEl.dataset.id, k = +portEl.dataset.k;
          const snapModel = JSON.stringify(model);
          const ok = d.side === "out" ? connect(d.id, d.k, id, k) : connect(id, k, d.id, d.k);
          if (ok) { undo.push(snapModel); redo.length = 0; recalc(); draw(); persist(); }
        } else if (!nodeEl) {
          openChooser(ev.clientX, ev.clientY, d.side === "out" ? { from: { id: d.id, k: d.k, item: d.item } } : { to: { id: d.id, k: d.k, item: d.item } });
        }
      }
    });
    host.addEventListener("dblclick", (ev) => {
      if (ev.target.closest(".mpop, .mbar, .ml")) return;
      const lab = ev.target.closest(".mlab");
      if (lab) { const e = model.edges.find((x) => x.id === lab.dataset.e); if (e) change(() => delete e.via); return; }
      const nodeEl = ev.target.closest(".mn");
      if (nodeEl) openMenu(byId(+nodeEl.dataset.id), ev.clientX, ev.clientY);
      else openChooser(ev.clientX, ev.clientY);
    });
    host.addEventListener("wheel", (ev) => {
      if (ev.target.closest(".mpop")) return;
      ev.preventDefault();
      const r = host.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
      const k = Math.min(2.5, Math.max(0.1, view.k * Math.exp(-ev.deltaY * 0.0015)));
      view.x = px - ((px - view.x) * k) / view.k; view.y = py - ((py - view.y) * k) / view.k; view.k = k; applyView();
      clearTimeout(host._wt); host._wt = setTimeout(persist, 400);
    }, { passive: false });
    // limits typed at the bottom of a machine
    host.addEventListener("change", (ev) => {
      const inp = ev.target.closest(".ml input"); if (!inp) return;
      const n = byId(+inp.closest(".mn").dataset.id);
      change(() => (n.limit = inp.value.trim()));
    });
    host.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.closest(".ml input")) ev.target.blur(); });

    // ---------------- keyboard ----------------
    let clip = null;
    document.addEventListener("keydown", (ev) => {
      if (host.offsetParent === null) return;                       // board not on screen
      if (ev.target.closest("input, textarea, select")) { if (ev.key === "Escape") ev.target.blur(); return; }
      const ctl = ev.ctrlKey || ev.metaKey, key = ev.key.toLowerCase();
      if (ev.key === "Escape") { closePop(); sel.clear(); draw(); }
      else if ((ev.key === "Delete" || ev.key === "Backspace") && sel.size) { ev.preventDefault(); change(() => removeNodes(new Set(sel))); }
      else if (ctl && key === "z" && !ev.shiftKey) { ev.preventDefault(); doUndo(); }
      else if (ctl && (key === "y" || (key === "z" && ev.shiftKey))) { ev.preventDefault(); doRedo(); }
      else if (ctl && key === "a") { ev.preventDefault(); model.nodes.forEach((n) => sel.add(n.id)); draw(); }
      else if (ctl && (key === "c" || key === "x") && sel.size) {
        ev.preventDefault();
        clip = { nodes: model.nodes.filter((n) => sel.has(n.id)), edges: model.edges.filter((e) => sel.has(e.from) && sel.has(e.to)) };
        clip = JSON.parse(JSON.stringify(clip));
        if (key === "x") change(() => removeNodes(new Set(sel)));
      } else if (ctl && key === "v" && clip) {
        ev.preventDefault();
        change(() => {
          const map = {}; sel.clear();
          for (const n of clip.nodes) { const c = Object.assign({}, n, { id: model.next++, x: n.x + 60, y: n.y + 60 }); map[n.id] = c.id; model.nodes.push(c); sel.add(c.id); }
          for (const e of clip.edges) model.edges.push(Object.assign({}, e, { id: "e" + model.next++, from: map[e.from], to: map[e.to], via: e.via ? { x: e.via.x + 60, y: e.via.y + 60 } : undefined }));
          clip.nodes.forEach((n) => { n.x += 60; n.y += 60; });
        });
      }
    });

    // ---------------- toolbar ----------------
    function fit() {
      if (!model.nodes.length) { view = { x: 80, y: 80, k: 1 }; applyView(); return; }
      const r = host.getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      model.nodes.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + width(n)); y1 = Math.max(y1, n.y + height(n)); });
      const k = Math.max(PREVIEW ? 0.5 : 0.1, Math.min(1.2, (r.width - 80) / (x1 - x0), (r.height - 130) / (y1 - y0)));
      view = { k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: 60 + (r.height - 60 - (y1 - y0) * k) / 2 - y0 * k };
      // the preview never shrinks tiles past readable: a big plan starts at its first column, drag to see the rest
      if ((x1 - x0) * k > r.width - 40) view.x = 30 - x0 * k;
      if ((y1 - y0) * k > r.height - 80) view.y = 70 - y0 * k;
      applyView(); persist();
    }
    host.querySelector(".mbar").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      const act = b.dataset.b;
      if (act === "undo") doUndo();
      else if (act === "redo") doRedo();
      else if (act === "fit") fit();
      else if (act === "new") { persist(); let i = 1; while (store.boards["Board " + i]) i++; switchBoard("Board " + i); }
      else if (act === "rename") renameBox(b);
      else if (act === "export") {
        const blob = new Blob([JSON.stringify({ ace: "factory-board", name: store.current, model }, null, 1)], { type: "application/json" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = store.current.replace(/[^\w -]+/g, "") + ".acefactory.json"; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } else if (act === "import") host.querySelector(".mfile").click();
      else if (act === "settings") settingsBox(b);
      else if (act === "help") helpBox(b);
    });
    host.querySelector(".mboards").onchange = (ev) => { persist(); switchBoard(ev.target.value); };
    host.querySelector(".mfile").onchange = async (ev) => {
      const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
      try {
        const j = JSON.parse(await f.text());
        if (!j.model || !Array.isArray(j.model.nodes)) throw new Error("not a board");
        let name = j.name || f.name.replace(/\..*$/, ""); while (store.boards[name]) name += " (2)";
        store.boards[name] = j.model; switchBoard(name); toast(`Opened "${name}"`);
      } catch (e) { toast("That file isn't a factory board"); }
    };
    function switchBoard(name) {
      store.current = name; model = store.boards[name] || blankModel(); view = model.view || { x: 80, y: 80, k: 1 };
      undo.length = 0; redo.length = 0; sel.clear(); recalc(); draw(); persist();
    }
    function renameBox(btn) {
      const r = btn.getBoundingClientRect();
      pop.innerHTML = `<div class="mmenu"><label class="mml">Board name <input class="mname" value="${esc(store.current)}" maxlength="50"></label>
        <button data-ok>Rename</button><button data-del class="danger">Delete this board</button></div>`;
      placePop(r.left, r.bottom + 6);
      pop.onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-ok")) {
          const v = pop.querySelector(".mname").value.trim(); if (!v || store.boards[v]) { toast(v ? "That name is taken" : "Type a name"); return; }
          delete store.boards[store.current]; store.current = v; persist(); drawBoards();
        } else {
          delete store.boards[store.current];
          const left = Object.keys(store.boards); switchBoard(left[0] || "My factory");
        }
        closePop();
      };
    }
    function settingsBox(btn) {
      const r = btn.getBoundingClientRect();
      const opt = (k, v, t) => `<option value="${v}"${settings[k] === v ? " selected" : ""}>${t}</option>`;
      pop.innerHTML = `<div class="mmenu wide"><div class="mmh">Settings</div>
        <label class="mml">Calculator <select data-s="calc">${opt("calc", "full", "Full: limits, splitters share evenly")}${opt("calc", "basic", "Basic: limits, any split")}${opt("calc", "manual", "Manual: numbers are exact targets")}${opt("calc", "none", "None: just a drawing")}</select></label>
        <label class="mml">Belts drawn as <select data-s="style">${opt("style", "curve", "Curves")}${opt("style", "direct", "Straight lines")}${opt("style", "2d", "Right angles")}</select></label>
        <label class="mml"><span><input type="checkbox" data-s="snap"${settings.snap ? " checked" : ""}> Snap to grid</span></label>
        <label class="mml">Grid size <input type="number" data-s="grid" min="5" max="200" value="${settings.grid}"></label>
        <button data-tidy>Snap every machine to the grid now</button></div>`;
      placePop(r.left - 200, r.bottom + 6);
      pop.onchange = (ev) => {
        const k = ev.target.dataset.s; if (!k) return;
        settings[k] = ev.target.type === "checkbox" ? ev.target.checked : k === "grid" ? Math.max(5, +ev.target.value || 20) : ev.target.value;
        recalc(); draw(); persist();
      };
      pop.onclick = (ev) => { if (ev.target.closest("[data-tidy]")) change(() => model.nodes.forEach((n) => { n.x = Math.round(n.x / settings.grid) * settings.grid; n.y = Math.round(n.y / settings.grid) * settings.grid; })); };
    }
    function helpBox(btn) {
      const r = btn.getBoundingClientRect();
      pop.innerHTML = `<div class="mmenu wide help"><div class="mmh">How the board works</div>
        <p><b>Add:</b> double-click or right-click empty board, then pick a recipe, an input/miner, a sink or a splitter.</p>
        <p><b>Belts:</b> drag from a dot to a dot. Drop a belt on empty board to add what it feeds. Right-click a belt's number to remove it, drag the number to bend it, double-click it to straighten.</p>
        <p><b>Numbers:</b> type a limit at the bottom of a machine or miner (1.5, 6/5 and 1 1/5 all work). Place one box per recipe and let the calculator say how many machines you need. Hover any number for the exact fraction.</p>
        <p><b>Blank</b> = nothing limits it. <b>?</b> = not enough numbers to work it out (Manual calculator).</p>
        <p><b>Belts with nothing on the end</b> leave the build (they're its products). An input with no belt gets nothing, so that machine stops.</p>
        <p><b>Keys:</b> Delete, Ctrl+Z / Ctrl+Y, Ctrl+C / X / V, Ctrl+A, Esc. Left-drag board to pan, right-drag to box select, scroll to zoom, shift-click to add to the selection.</p></div>`;
      placePop(r.left - 300, r.bottom + 6);
    }

    // ---------------- a plan from the planner, as a board ----------------
    function loadPlan(plan, name) {
      const m = G.model(plan, data); G.layout(m);
      const nb = blankModel(), ids = {};
      for (const g of m.nodes) {
        let spec;
        if (g.kind === "recipe" && !(g.machines > 1e-4)) continue;   // recipes the plan doesn't really use
        if (g.kind === "recipe") spec = { type: "recipe", recipe: g.id };
        else if (g.kind === "res" || g.kind === "have") spec = { type: "miner", item: g.key.slice(2), limit: String(Math.ceil(g.outs[0].rate * 100 - 1e-6) / 100) };   // 2 decimals, rounded up so nothing runs short
        else continue;                                  // wanted items and leftovers are loose outputs on the board
        const n = Object.assign({ id: nb.next++, x: Math.round(g.x * 1.15), y: Math.round(g.y * 1.1), limit: "", clock: 100 }, spec);
        nb.nodes.push(n); ids[g.key] = n.id;
      }
      for (const e of m.edges) if (ids[e.from.key] && ids[e.to.key]) nb.edges.push({ id: "e" + nb.next++, from: ids[e.from.key], fp: e.fi, to: ids[e.to.key], tp: e.ti });
      // keep the chart's left-to-right columns, but stack each column again with this board's tile sizes
      const cols = {};
      nb.nodes.forEach((n) => (cols[n.x] = cols[n.x] || []).push(n));
      Object.keys(cols).map(Number).sort((a, b) => a - b).forEach((x, ci) => {
        let y = 0;
        cols[x].sort((a, b) => a.y - b.y).forEach((n) => { n.x = ci * (W + 150); n.y = y; y += height(n) + 44; });
      });
      if (PREVIEW) { model = nb; undo.length = 0; redo.length = 0; sel.clear(); recalc(); draw(); setTimeout(fit, 0); return name; }
      let nm = name || "Plan"; let i = 2; while (store.boards[nm]) nm = (name || "Plan") + " " + i++;
      persist(); store.boards[nm] = nb; switchBoard(nm); setTimeout(fit, 0);
      return nm;
    }

    recalc(); draw();
    return { loadPlan, fit, redraw: () => { recalc(); draw(); }, get model() { return model; } };
  }

  root.AceModeler = { create };
})(typeof self !== "undefined" ? self : this);
