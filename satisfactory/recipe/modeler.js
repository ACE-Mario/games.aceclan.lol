// ACE factory modeler: the board where you lay out a factory machine by machine (like Satisfactory Modeler).
//
// How to use it (also in the ? help box):
//   * double-click (or right-click) empty board, or "+ Add"  -> chooser: a recipe, an input/miner, an output, a sink
//     or a splitter
//   * drag from a port (the dots) to another port -> a belt; drag a belt onto empty board -> chooser for what goes there
//   * type a limit at the bottom of a machine (1.5, 6/5, 1 1/5) and the calculator does the rest
//   * left-drag board = pan, scroll = zoom, right-drag board = box select, click a machine = select (shift adds)
//   * Delete, Ctrl+Z / Ctrl+Y, Ctrl+C / Ctrl+X / Ctrl+V, Ctrl+A; double-click or right-click a machine for its menu
//   * right-click a belt's label to remove it; drag the label to bend the belt; double-click it to straighten
//   * a machine's menu also sets its clock speed (with the Power Shards that takes) and its Somersloops
//   * Tidy (T) lays the board out with as few belt crossings as it can (tidy.js); arrows nudge the selection,
//     space + drag pans, F fits the selection (or everything), Shift+1 fits everything, Ctrl+F finds a tile
//   * B (or the machine's menu) marks machines as built; the summary counts how much of the factory is done
//   * zoomed out, tiles show just the product and the count, so a big board stays readable (CSS .zfar / .zmid)
//   * trackpads: two fingers scroll the board, pinch zooms; a mouse wheel zooms (settings: "Scroll wheel")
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
  const NAMES = { miner: "Input", sink: "AWESOME Sink", out: "Output", split: "Splitter / Merger", prio: "Priority Splitter / Merger" };
  // the most one belt or pipe can carry a minute (Mk.6 belt, Mk.2 pipe); a belt label above this turns red
  const MAX_BELT = 1200, MAX_PIPE = 600;
  // "Power" is the made-up item power plants make (1 a minute = 1 MW): it goes into the grid, never onto a belt
  const POWER = "Power";
  // how close to a whole number of machines counts as whole: a plan's inputs are rounded up to 2 decimals so nothing
  // runs short, which can leave "1.00002 machines"; that's 1 machine at 100.002 %, not 2 machines
  const WHOLE = 1e-4;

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
    // wheel: "auto" (trackpad scrolls, mouse wheel zooms), "zoom" or "pan"; recent: last recipes placed (chooser top)
    const settings = Object.assign({ calc: "full", style: "curve", snap: true, grid: 20, wheel: "auto", recent: [], sumOpen: true }, store.settings);
    if (!Array.isArray(settings.recent)) settings.recent = [];
    // a board from storage or a file, made safe to draw: unknown tiles, broken belts and bad numbers are dropped
    function cleanModel(m) {
      if (!m || typeof m !== "object" || !Array.isArray(m.nodes)) return blankModel();
      const fin = (v) => typeof v === "number" && isFinite(v);
      const TYPES = ["recipe", "miner", "sink", "out", "split", "prio"];
      const nodes = m.nodes.filter((n) => n && fin(n.id) && fin(n.x) && fin(n.y) && TYPES.includes(n.type)
        && (n.type !== "recipe" || data.recipes[n.recipe]) && (n.item == null || data.items[n.item]));
      nodes.forEach((n) => { if (n.limit != null && typeof n.limit !== "string") n.limit = String(n.limit); if (!fin(n.clock) || n.clock <= 0 || n.clock > 250) n.clock = 100; n.built = n.built === true || undefined; });
      const ids = new Set(nodes.map((n) => n.id));
      const edges = (Array.isArray(m.edges) ? m.edges : []).filter((e) => e && ids.has(e.from) && ids.has(e.to) && fin(e.fp) && fin(e.tp));
      const next = Math.max(fin(m.next) ? m.next : 1, ...nodes.map((n) => n.id + 1), 1) + edges.length;
      const view = m.view && fin(m.view.x) && fin(m.view.y) && fin(m.view.k) && m.view.k > 0 ? m.view : undefined;
      return Object.assign({}, m, { nodes, edges, next, view });
    }
    if (!store.boards || typeof store.boards !== "object") store.boards = {};
    let model = cleanModel(store.boards[store.current]);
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
        <button data-b="add" class="madd" title="Place a machine, input, output, sink or splitter (or double-click the board)">+ Add</button>
        <button data-b="tidy" class="mtidy" title="Tidy (T): lay the board out with raw resources on the left, products on the right and as few belt crossings as possible">Tidy</button>
        <button data-b="find" title="Find a machine on the board (Ctrl+F)">Find</button>
        <span class="msep2"></span>
        <select class="mboards" aria-label="Boards"></select>
        <button data-b="new" title="New empty board">New</button>
        <button data-b="rename" title="Rename this board">Rename</button>
        <button data-b="undo" title="Undo (Ctrl+Z)">↶</button><button data-b="redo" title="Redo (Ctrl+Y)">↷</button>
        <button data-b="zout" title="Zoom out">−</button><button data-b="fit" title="Fit everything on screen">Fit</button><button data-b="zin" title="Zoom in">+</button><button data-b="z100" class="mzoom" title="Zoom (click for 100%)">100%</button>
        <button data-b="export" title="Save this board as a file">Export</button>
        <button data-b="import" title="Open a board file">Import</button>
        <button data-b="settings" title="Settings">⚙</button>
        <button data-b="help" title="How it works">?</button>
        <input type="file" class="mfile" accept=".json,.acefactory" hidden>
      </div>
      <div class="mnote" hidden></div>
      <div class="mempty"><span class="mouse">Double-click the board (or press <b>+ Add</b>) to place a machine</span><span class="touch">Press <b>+ Add</b>, or hold a finger on the board, to place a machine. Two fingers zoom.</span></div>
      <div class="mpop glass" hidden></div>`;
    const world = host.querySelector(".mworld"), svg = host.querySelector(".mwires"), layer = host.querySelector(".mnodes");
    const labsEl = host.querySelector(".mlabs"), pop = host.querySelector(".mpop"), note = host.querySelector(".mnote"), empty = host.querySelector(".mempty");
    const NS = "http://www.w3.org/2000/svg";
    // semantic zoom: zoomed out, tiles drop their small print and show the product and count big (style.css .zfar)
    const applyView = () => { const zl = host.querySelector(".mzoom"); if (zl) zl.textContent = Math.round(view.k * 100) + "%";
      host.classList.toggle("zfar", view.k < 0.45); host.classList.toggle("zmid", view.k >= 0.45 && view.k < 0.75); world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`; host.style.backgroundPosition = `${view.x}px ${view.y}px`; host.style.backgroundSize = `${22 * view.k}px ${22 * view.k}px`; };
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
    // the tile sizes tidy.js needs
    const geom = { width: (n) => width(n), height: (n) => height(n), portY: (n, side, k) => portTop(n, side, k) + ROWH / 2 };
    // what an input tile is called: the machine that gets that resource out of the ground, or plain "Input" for
    // anything else coming in (from another factory, a train, your storage)
    const inputLabel = (it) => !it || !isRes(it) ? "Input" : it === "Water" || it === "LiquidOil" ? "Extractor" : it === "NitrogenGas" ? "Well" : "Miner";
    // the building drawn in the middle of a tile
    const tileBuilding = (n) => n.type === "recipe" ? (data.recipes[n.recipe] || {}).b
      : n.type === "miner" ? (n.item === "Water" ? "WaterPump" : n.item === "LiquidOil" ? "OilPump" : n.item && isRes(n.item) ? "Miner" : "Input")
      : n.type === "sink" ? "Sink" : n.type === "out" ? "Output" : n.type === "prio" ? "Prio" : "Splitter";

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
      let title, big, unit = "", exact = "", xline = "";
      if (n.type === "recipe") {
        const r = data.recipes[n.recipe] || { n: "?", b: "" }, b = data.buildings[r.b] || [r.b];
        const prod = r.gen || !(r.p && r.p[0]) ? r.n : itemName(r.p[0][0]);   // power plants keep their own name
        title = esc(prod) + (r.alt ? ' <span class="tag alt">ALT</span>' : "") + (r.n !== prod ? ` <span class="msub">${esc(r.n)}</span>` : "") + (n.clock && n.clock !== 100 ? ` <span class="mclk">${fmt(n.clock)}%</span>` : "")
          + (n.sloops ? ` <span class="msl" title="${n.sloops} Somersloop${n.sloops > 1 ? "s" : ""} in each machine: ${fmt((C.boost(n, data) - 1) * 100)}% more output">${C2.sloop()}${n.sloops}</span>` : "");
        const machines = typeof v === "number" ? v / c : v;
        // what you'd build: whole machines, and the clock that makes them come out exactly ("2 × Refinery at 98.5%")
        const built = typeof machines === "number" ? Math.ceil(machines - WHOLE) : null;
        big = machines == null ? "" : machines === "?" ? "?" : built ? fmt(built) : "0";
        const at = built && Math.abs(built - machines) > 1e-6 ? ` at ${fmt(machines / built * (n.clock || 100))}%` : "";
        unit = "× " + esc(b[0]) + at;   // wraps under the number when the building's name is long (see .mn.recipe .mv)
        if (typeof machines === "number") exact = C.fraction(machines) + " × " + b[0] + " at " + fmt(n.clock || 100) + "%";
      } else {
        const label = n.type === "miner" ? inputLabel(n.item) : n.type === "out" && n.tag === "spare" ? "Leftover" : NAMES[n.type];
        title = esc(label) + (n.item ? ` <span class="msub">${esc(itemName(n.item))}</span>` : "");
        big = v == null ? "" : v === "?" ? "?" : fmt(v);
        unit = (n.item && fluid(n.item) ? "m³" : "") + "/min";
        if (typeof v === "number") exact = C.fraction(v) + " a minute";
        // a raw resource: how many miners/extractors that takes (right-click to change the Mk, node purity, clock)
        const x = typeof v === "number" ? C.extractorUse(n, data, v) : null;
        if (x) { const xb = Math.ceil(x.count - WHOLE), xat = Math.abs(xb - x.count) > 1e-6 ? ` at ${fmt(x.count / xb * (n.clock || 100))}%` : n.clock && n.clock !== 100 ? ` at ${fmt(n.clock)}%` : "";
          xline = `${fmt(xb)} × ${x.name}${xat}${x.purity ? " · " + (n.purity || "normal") : ""}`;
          exact += ` · ${C.fraction(x.count)} × ${x.name} using ${fmt(x.power)} MW`; }
      }
      // one port = an item chip on the tile's edge with what flows through it beside it; drag it to make a belt
      const chip = (q, k, side) => {
        const rate = typeof v === "number" ? v * q.k : null;
        // a power plant's power: shown like a port, but it feeds the grid, not a belt
        if (q.item === POWER) return `<div class="mp ${side} pwr" data-side="${side}" data-k="${k}" style="top:${portTop(n, side, k)}px" title="Power made${rate != null ? ": " + fmt(rate) + " MW" : ""} (goes into the power grid, not onto a belt)">
          <span class="chip">${C2.item(POWER)}</span><em>${rate != null ? fmt(rate) : ""}</em></div>`;
        return `<div class="mp ${side}" data-side="${side}" data-k="${k}" style="top:${portTop(n, side, k)}px" title="${esc(itemName(q.item))}${rate != null ? " · " + C.fraction(rate) + (fluid(q.item) ? " m³" : "") + "/min" : ""} (drag to make a belt)">
          <span class="chip" style="--c:${q.item ? `hsl(${hue(q.item)} 60% 55%)` : "var(--muted)"}">${C2.item(q.item)}</span><em>${rate != null ? fmt(rate) : v === "?" ? "?" : ""}</em></div>`;
      };
      const lim = n.limit || "";
      const bad = lim && isNaN(C.parseAmount(lim));
      // the zoomed-out face of the tile: the product's icon and the one number that matters, big
      const farItem = n.type === "recipe" ? ((data.recipes[n.recipe] || {}).p || [[null]])[0][0] : n.item;
      const far = `<div class="mfar"><span class="fi">${C2.item(farItem)}</span><b>${big !== "" ? big : "–"}</b><small>${n.type === "recipe" ? esc(((data.buildings[(data.recipes[n.recipe] || {}).b] || [""])[0])) : esc(itemName(n.item)) + (big !== "" ? " /min" : "")}</small></div>`;
      // why a tile has no number, in words (the research found people stuck on boards full of blanks)
      const why = settings.calc === "none" ? "" : v === "?" ? "Not enough numbers to work this out: give it, or something it's belted to, a target"
        : n.type === "recipe" ? "Nothing limits this machine yet: type a number of machines at the bottom, or belt it to an Input that has a limit"
        : n.type === "miner" ? "Type how much a minute comes in at the bottom" : "Belt something into it";
      // a long building name wraps onto two lines under the count, so that tile draws its building a bit smaller
      const longName = n.type === "recipe" && ((data.buildings[(data.recipes[n.recipe] || {}).b] || [""])[0]).length > 14;
      return `<div class="mn ${n.type}${longName ? " lname" : ""}${sel.has(n.id) ? " sel" : ""}${n.built ? " built" : ""}${v == null && settings.calc !== "none" ? " blank" : ""}${v === 0 ? " zero" : ""}" data-id="${n.id}" style="left:${n.x}px;top:${n.y}px;width:${width(n)}px;height:${height(n)}px;--bc:${C2.buildingColor(tileBuilding(n))}">
        <div class="mh" title="${esc(n.type === "recipe" ? (data.recipes[n.recipe] || {}).n || "" : itemName(n.item))}">${n.built ? '<span class="mbuilt" title="Marked as built (B)">✓</span>' : ""}${title}</div>${far}
        <div class="mc" style="top:${HEAD}px;height:${bodyH(n)}px"><span class="mbld">${C2.building(tileBuilding(n))}</span>
          <div class="mv" title="${esc(exact)}">${big !== "" ? `<b>${big}</b><small>${unit}</small>` : `<span class="mdash" title="${esc(why)}">–</span>`}</div>${xline ? `<div class="mx">${esc(xline)}</div>` : ""}</div>
        ${p.ins.map((q, k) => chip(q, k, "in")).join("")}${p.outs.map((q, k) => chip(q, k, "out")).join("")}
        ${PREVIEW ? `<div class="ml ro">${esc(buildText(n, v))}</div>`
          : `<div class="ml"><input class="${bad ? "bad" : ""}" value="${esc(lim)}" placeholder="${settings.calc === "manual" ? "target" : "limit"}${n.type === "recipe" ? " machines" : " /min"}" aria-label="Limit"></div>`}
      </div>`;
    }
    // the preview's footer: how you'd build this tile ("9 × Constructor at 96.3%", "819 /min")
    function buildText(n, v) {
      if (typeof v !== "number") return "";
      if (n.type === "recipe") {
        const r = data.recipes[n.recipe] || { b: "" }, b = data.buildings[r.b] || [r.b];
        return v > 1e-6 ? G.machinesText(v, b[0]) : "not needed";
      }
      return fmt(v) + (n.item && fluid(n.item) ? " m³" : "") + " a minute";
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
        const wet = !!(item && fluid(item)), over = typeof f === "number" && f > (wet ? MAX_PIPE : MAX_BELT) + 1e-6;
        const car = typeof f === "number" ? G.carrier(f, wet) : "";   // "Mk.3 belt", or "2 × Mk.6 belts" past the fastest
        const tip = `${itemName(item)}${car ? " · " + C.fraction(f) + (wet ? " m³" : "") + "/min · needs " + (/^\d/.test(car) ? car : "a " + car) : ""}${over ? " (more than one " + (wet ? "pipe" : "belt") + " can carry)" : ""}`;
        h += `<path data-a="${e.from}" data-b="${e.to}" class="mw${wet ? " fluid" : ""}${f === 0 ? " idle" : ""}${over ? " over" : ""}" d="${wirePath(pa, pb, e.via)}" stroke="${col}"/>`;
        // the belt's label: what it carries and how much; drag it to bend the belt, right-click to remove the belt
        labs += `<div data-a="${e.from}" data-b="${e.to}" class="mlab${f === 0 ? " idle" : ""}${over ? " over" : ""}" data-e="${esc(e.id)}" style="left:${mid.x}px;top:${mid.y}px" title="${esc(tip)}">${C2.item(item)}<b>${esc(label)}</b>${over ? `<small>×${Math.ceil(f / (wet ? MAX_PIPE : MAX_BELT))}</small>` : ""}</div>`;
      }
      svg.innerHTML = h + '<path class="mw temp" d="" hidden/>';
      labsEl.innerHTML = labs;
    }
    function draw() {
      layer.innerHTML = model.nodes.map(nodeHtml).join("");
      drawWires(); applyView();
      empty.hidden = PREVIEW || model.nodes.length > 0;   // the read-only chart has its own message
      note.hidden = !result.note; note.textContent = result.note || "";
      drawBoards();
    }
    function drawBoards() {
      const s = host.querySelector(".mboards");
      s.innerHTML = Object.keys(Object.assign({ [store.current]: 1 }, store.boards)).map((k) => `<option${k === store.current ? " selected" : ""}>${esc(k)}</option>`).join("");
    }

    // ---------------- summary panel: what the whole board makes, uses and needs ----------------
    function drawSummary() {
      const el = opts.summary, mach = {}, inputs = {}, outputs = {}, sunk = {}, alts = new Map();
      let power = 0, made = 0, blanks = 0, shardsN = 0, sloopsN = 0;   // made = MW from power plants on the board
      let doneN = 0;                                  // machines on tiles marked as built
      for (const n of model.nodes) {
        const v = result.values[n.id], p = ports(n);
        if (typeof v !== "number") { if (v == null && settings.calc !== "none") blanks++; continue; }
        if (n.type === "recipe") {
          const r = data.recipes[n.recipe]; if (!r) continue;
          const b = data.buildings[r.b] || [r.b, 0], c = (n.clock || 100) / 100, count = v / c, built = Math.ceil(count - WHOLE);
          const m = (mach[b[0]] = mach[b[0]] || { exact: 0, built: 0, key: r.b }); m.exact += count; m.built += built;
          if (n.built) doneN += built;
          // as built: whole machines sharing the work at one clock (clock curve and Somersloops included)
          if (built > 0) power += built * C.machinePower(n, data, c * count / built);
          made += v * (r.gen || 0);                         // a plant's output is straight in line with its clock
          shardsN += built * C.shards(n.clock || 100);      // every machine needs its own shards and Somersloops
          sloopsN += built * (n.sloops || 0);
          if (r.alt) alts.set(r.n, r.p[0][0]);          // alternate's name -> its main product (for the icon)
        }
        if (n.type === "miner" && n.item) {
          inputs[n.item] = (inputs[n.item] || 0) + v;
          const x = C.extractorUse(n, data, v);        // miners and extractors draw power too
          if (x) { const m = (mach[x.name] = mach[x.name] || { exact: 0, built: 0, key: x.key }); m.exact += x.count; m.built += Math.ceil(x.count - WHOLE);
            if (n.built) doneN += Math.ceil(x.count - WHOLE);
            power += x.power; shardsN += Math.ceil(x.count - WHOLE) * C.shards(n.clock || 100); }
        }
        if (n.type === "out" && n.item) outputs[n.item] = (outputs[n.item] || 0) + v;
        if (n.type === "sink" && n.item) sunk[n.item] = (sunk[n.item] || 0) + v;
        p.outs.forEach((q, k) => {     // a loose output leaves the build: it's a product (power goes to the grid instead)
          if (n.type === "miner" || !q.item || q.item === POWER || model.edges.some((e) => e.from === n.id && e.fp === k)) return;
          const r = v * q.k; if (r > 1e-6) outputs[q.item] = (outputs[q.item] || 0) + r;
        });
      }
      // belts carrying more than one belt or pipe can
      const over = model.edges.filter((e) => { const f = result.flows[e.id], a = byId(e.from), it = a && (ports(a).outs[e.fp] || {}).item;
        return typeof f === "number" && f > (it && fluid(it) ? MAX_PIPE : MAX_BELT) + 1e-6; }).length;
      const list = (o, unit) => Object.entries(o).filter(([, v]) => v > 1e-6).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="srow"><span>${C2.item(k)}${esc(itemName(k))}</span><b title="${esc(C.fraction(v))}">${fmt(v)}${fluid(k) ? " m³" : ""}${unit}</b></div>`).join("") || '<div class="muted">None</div>';
      // AWESOME Sink points a minute (fluids and waste can't be sunk; they score nothing)
      let points = 0;
      for (const k in sunk) points += sunk[k] * ((data.items[k] && !data.items[k][1] && data.items[k][2]) || 0);
      const machines = Object.values(mach).reduce((a, m) => a + m.built, 0);
      // the summary can fold away to a thin strip with the main numbers, to give the board the room
      el.classList.toggle("folded", !settings.sumOpen);
      const anyBuilt = model.nodes.some((n) => n.built);
      lastList = { mach, inputs, outputs, power, made, machines: Object.values(mach).reduce((a, m) => a + m.built, 0) };
      el.innerHTML = `<button class="sfold" title="${settings.sumOpen ? "Fold the summary away" : "Open the summary"}" aria-label="Fold summary">${settings.sumOpen ? "›" : "‹"}</button>
        <div class="sstrip"><b>${fmt(power)}</b><span>MW</span><b>${fmt(lastList.machines)}</b><span>machines</span>${anyBuilt ? `<b>${Math.round(doneN / Math.max(1, lastList.machines) * 100)}%</b><span>built</span>` : ""}</div>
        <h3>Summary</h3>
        ${anyBuilt ? `<div class="sbuilt" title="Machines on tiles marked as built (select tiles and press B)"><div class="sbar"><i style="width:${Math.min(100, doneN / Math.max(1, lastList.machines) * 100)}%"></i></div><span><b>${doneN}</b> of ${lastList.machines} machines built</span></div>` : ""}
        <div class="skpis"><div class="skpi"><b>${fmt(power)}</b><span>MW used</span></div><div class="skpi"><b>${fmt(machines)}</b><span>machines</span></div>
          ${made ? `<div class="skpi good"><b>${fmt(made)}</b><span>MW made</span></div><div class="skpi${made + 1e-6 < power ? " bad" : ""}"><b>${fmt(made - power)}</b><span>MW ${made + 1e-6 < power ? "short" : "to spare"}</span></div>` : ""}</div>
        ${shardsN || sloopsN ? `<div class="sextra">${shardsN ? `<span>${C2.shard()}<b>${shardsN}</b> Power Shard${shardsN > 1 ? "s" : ""}</span>` : ""}${sloopsN ? `<span>${C2.sloop()}<b>${sloopsN}</b> Somersloop${sloopsN > 1 ? "s" : ""}</span>` : ""}</div>` : ""}
        <h4>Machines</h4>${Object.entries(mach).map(([k, m]) => `<div class="srow"><span>${C2.building(m.key)}${esc(k)}</span><b title="${esc(C.fraction(m.exact))} exactly">${m.built} <small>(${fmt(m.exact)})</small></b></div>`).join("") || '<div class="muted">None</div>'}
        <h4>Coming in</h4>${list(inputs, "/min")}
        <h4>Going out</h4>${list(outputs, "/min")}
        ${Object.keys(sunk).length ? `<h4>Sunk <small class="muted">${fmt(points)} points a minute</small></h4>${list(sunk, "/min")}` : ""}
        ${alts.size ? `<h4>Alternate recipes</h4>${[...alts].map(([a, it]) => `<div class="srow"><span>${C2.item(it)}${esc(a)}</span></div>`).join("")}` : ""}
        ${over ? `<p class="note bad">${over} belt${over > 1 ? "s carry" : " carries"} more than one belt or pipe can (the red labels).</p>` : ""}
        ${blanks ? `<p class="note">${blanks} blank: nothing limits ${blanks > 1 ? "those machines" : "that machine"}. Hover the dash on a tile to see why.</p>` : ""}
        <button class="btn sm scopy" title="Copy a plain-text build list (machines, power, what comes in and goes out), ready to paste in Discord">Copy build list</button>`;
    }
    // the board as a plain-text build list, for pasting into Discord or a note
    let lastList = null;
    function buildList() {
      const L = lastList; if (!L) return "";
      const rows = (o) => Object.entries(o).filter(([, v]) => v > 1e-6).sort((a, b) => b[1] - a[1]).map(([k, v]) => `  ${fmt(v)}${fluid(k) ? " m³" : ""}/min ${itemName(k)}`);
      return [`${store.current}: ${fmt(L.power)} MW, ${L.machines} machines${L.made ? `, ${fmt(L.made)} MW made` : ""}`,
        "Build:", ...Object.entries(L.mach).map(([k, m]) => `  ${m.built} × ${k}`),
        "Coming in:", ...(rows(L.inputs).length ? rows(L.inputs) : ["  nothing"]),
        "Going out:", ...(rows(L.outputs).length ? rows(L.outputs) : ["  nothing"])].join("\n");
    }
    if (opts.summary) opts.summary.addEventListener("click", (ev) => {
      if (ev.target.closest(".sfold, .sstrip")) { settings.sumOpen = !settings.sumOpen; persist(); drawSummary(); return; }
      if (ev.target.closest(".scopy")) {
        const t = buildList();
        (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Build list copied"), () => { prompt("Copy the build list:", t); });
      }
    });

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
    // place = where the new tile goes, in screen pixels (default: where the chooser opens)
    function openChooser(cx, cy, wire, place) {
      const at = toWorld(place ? place.x : cx, place ? place.y : cy);
      const want = wire && (wire.from ? wire.from.item : wire.to.item);
      const fits = (id) => {
        if (!wire || !want) return true;
        const r = data.recipes[id];
        return wire.from ? r.i.some(([it]) => it === want) : r.p.some(([it]) => it === want);
      };
      const ids = Object.keys(data.recipes).filter(fits).sort((a, b) => data.recipes[a].n.localeCompare(data.recipes[b].n));
      const spec = [];
      if (!wire || wire.to) spec.push(["miner", "Input / Miner", wire && want ? itemName(want) : "a raw resource or anything made elsewhere"]);
      if (!wire || wire.from) spec.push(["out", "Output", "leaves the build: storage, a train, another line"], ["sink", "AWESOME Sink", "eats anything (points!)"]);
      spec.push(["split", "Splitter / Merger", "share one item"], ["prio", "Priority Splitter / Merger", "top side first"]);
      pop.innerHTML = `<input class="mq" placeholder="Search recipes${want ? " with " + esc(itemName(want)) : ""}" aria-label="Search recipes">
        <div class="mch"><div class="mspec">${spec.map(([t, a, b]) => `<button data-t="${t}" class="row">${C2.building({ miner: "Miner", sink: "Sink", out: "Output", prio: "Prio" }[t] || "Splitter")}<div><b>${a}</b><span>${esc(b)}</span></div></button>`).join("")}</div>
        <div class="mrec"></div></div>`;
      const list = pop.querySelector(".mrec"), q = pop.querySelector(".mq");
      // best matches first: the exact recipe or product name, then the standard recipe for it, then names that start
      // with what was typed, then alternates; ties stay alphabetical
      const rank = (id, s) => {
        const r = data.recipes[id], n = r.n.toLowerCase(), main = itemName(r.p[0][0]).toLowerCase();
        return (n === s ? 0 : main === s ? 1 : n.startsWith(s) ? 2 : main.startsWith(s) ? 3 : 4) * 2 + (r.alt ? 1 : 0);
      };
      const show = () => {
        const s = q.value.trim().toLowerCase();
        let hit = ids.filter((id) => { const r = data.recipes[id]; return !s || r.n.toLowerCase().includes(s) || r.p.some(([it]) => itemName(it).toLowerCase().includes(s)) || (data.buildings[r.b] || [""])[0].toLowerCase().includes(s); });
        if (s) hit = hit.map((id) => [rank(id, s), id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);   // sort is stable
        // nothing typed: the recipes placed most recently come first
        const recent = new Set(!s ? settings.recent.filter((id) => hit.includes(id)) : []);
        if (recent.size) hit = [...recent, ...hit.filter((id) => !recent.has(id))];
        list.innerHTML = hit.slice(0, 120).map((id) => { const r = data.recipes[id];
          return `<button data-r="${esc(id)}" class="row" title="${esc((data.buildings[r.b] || [r.b])[0])} · ${esc(r.i.map(([it]) => itemName(it)).join(" + ") || "nothing")} → ${esc(r.p.map(([it]) => itemName(it)).join(" + "))}">${C2.item(r.p[0][0])}<div><b>${esc(r.n)}${r.alt ? ' <span class="tag alt">ALT</span>' : ""}</b>
            <span class="flow">${C2.building(r.b)}<i>${r.i.map(([it, k]) => C2.item(it)).join("") || "–"}</i>→<i>${r.p.map(([it]) => C2.item(it)).join("")}</i>${recent.has(id) ? '<em class="mrecent">recent</em>' : ""}</span></div></button>`; }).join("") || '<div class="muted pad">No recipe matches.</div>';
      };
      show(); q.oninput = show;
      q.onkeydown = (ev) => { if (ev.key === "Enter") { const f = list.querySelector("button"); if (f) f.click(); } };   // Enter = first match
      placePop(cx, cy);
      setTimeout(() => q.focus(), 0);
      pop.onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.t === "miner" && !(wire && want)) { pickResource(cx, cy, at); return; }
        let n = null;
        change(() => {
          if (b.dataset.r) { n = addNode({ type: "recipe", recipe: b.dataset.r }, at.x, at.y);
            settings.recent = [b.dataset.r, ...settings.recent.filter((x) => x !== b.dataset.r)].slice(0, 8); }
          else n = addNode({ type: b.dataset.t, item: want || null }, at.x, at.y);
          if (wire) {
            const p = ports(n);
            if (wire.from) { const k = Math.max(0, p.ins.findIndex((x) => !x.item || x.item === want)); n.x = snap(at.x); connect(wire.from.id, wire.from.k, n.id, k); }
            else { const k = Math.max(0, p.outs.findIndex((x) => !x.item || x.item === want)); n.x = snap(at.x - width(n)); connect(n.id, k, wire.to.id, wire.to.k); }
          }
          sel.clear(); sel.add(n.id);
        });
        closePop();
        if (n) ensureVisible(n);      // a machine dropped near an edge would hang off the board otherwise
      };
    }
    // Input / Miner with no belt yet: pick what comes in (raw resources first)
    function pickResource(cx, cy, at) {
      const res = Object.keys(data.resources).sort((a, b) => itemName(a).localeCompare(itemName(b)));
      const other = Object.keys(data.items).filter((k) => !isRes(k)).sort((a, b) => itemName(a).localeCompare(itemName(b)));
      pop.innerHTML = `<input class="mq" placeholder="What comes in?" aria-label="Item"><div class="mrec one"></div>`;
      const list = pop.querySelector(".mrec"), q = pop.querySelector(".mq");
      const show = () => { const s = q.value.trim().toLowerCase();
        const rank = (k) => { const n = itemName(k).toLowerCase(); return n === s ? 0 : n.startsWith(s) ? 1 : 2; };
        list.innerHTML = [...res, ...other].filter((k) => !s || itemName(k).toLowerCase().includes(s)).sort((a, b) => (s ? rank(a) - rank(b) : 0)).slice(0, 100)
          .map((k) => `<button data-i="${esc(k)}" class="row">${C2.item(k)}<div><b>${esc(itemName(k))}</b><span>${isRes(k) ? "raw resource" : "made elsewhere"}</span></div></button>`).join(""); };
      show(); q.oninput = show; setTimeout(() => q.focus(), 0);
      q.onkeydown = (ev) => { if (ev.key === "Enter") { const f = list.querySelector("button"); if (f) f.click(); } };
      pop.onclick = (ev) => { const b = ev.target.closest("button[data-i]"); if (!b) return;
        let n = null;
        change(() => { n = addNode({ type: "miner", item: b.dataset.i }, at.x, at.y); sel.clear(); sel.add(n.id); }); closePop(); if (n) ensureVisible(n); };
    }
    // a machine's menu: other recipes for the same thing, clock speed (+ Power Shards), Somersloops, duplicate, delete
    function openMenu(n, cx, cy) {
      const r = n.type === "recipe" ? data.recipes[n.recipe] : null;
      const flowIcons = (rec) => `<span class="flow"><i>${rec.i.map(([it]) => C2.item(it)).join("") || "–"}</i>→<i>${rec.p.map(([it]) => C2.item(it)).join("")}</i></span>`;
      let h = `<div class="mmenu"><div class="mmh">${r ? esc(r.n) : esc((n.type === "miner" ? inputLabel(n.item) : NAMES[n.type]) + (n.item ? " · " + itemName(n.item) : ""))}</div>`;
      const X = C.extractor(n, data);   // an input on a raw resource: its miners / extractors
      if (X) {
        h += `<div class="mml"><small>each ${esc(X.name)} gives ${fmt(X.each)}${fluid(n.item) ? " m³" : ""}/min at 100%${X.perPressurizer ? "; a 150 MW Pressurizer runs up to 8" : ""}</small></div>`;
        if (X.mk) h += `<div class="mml">Miner</div><div class="mseg">${[1, 2, 3].map((k) => `<button data-mk="${k}"${(n.mk || 2) === k ? ' class="on"' : ""}>Mk.${k}</button>`).join("")}</div>`;
        if (X.purity) h += `<div class="mml">Node</div><div class="mseg">${["impure", "normal", "pure"].map((k) => `<button data-pur="${k}"${(n.purity || "normal") === k ? ' class="on"' : ""}>${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>`;
      }
      if (r || X) {
        // clock speed and Somersloops first (the things you change most), other recipes after
        // clock speed: quick picks plus a box; each 50 % past 100 % needs a Power Shard in every machine
        const clk = n.clock || 100, sh = C.shards(clk);
        h += `<div class="mml">Clock speed</div><div class="mseg">${[50, 100, 150, 200, 250].map((c) => `<button data-clk="${c}"${Math.abs(clk - c) < 1e-6 ? ' class="on"' : ""}>${c}%</button>`).join("")}</div>
          <label class="mml mrowin"><input type="number" class="mclock" min="1" max="250" step="any" value="${clk}"><span>%</span><small>${sh ? `${C2.shard()} ${sh} Power Shard${sh > 1 ? "s" : ""} in each machine` : "no Power Shards needed"}</small></label>`;
      }
      if (r) {
        // Somersloops: only machines that have the slots
        const slots = C.SLOOPS[r.b] || 0;
        if (slots) h += `<div class="mml">Somersloops <small>each adds ${fmt(100 / slots)}% output; power grows with the square</small></div>
          <div class="mseg">${Array.from({ length: slots + 1 }, (_, k) => `<button data-sl="${k}"${(n.sloops || 0) === k ? ' class="on"' : ""}>${k ? C2.sloop() + k : "None"}</button>`).join("")}</div>`;
        const main = r.p[0][0];
        const others = Object.keys(data.recipes).filter((id) => id !== n.recipe && data.recipes[id].p.some(([it]) => it === main));
        if (others.length) h += `<div class="msep"></div><div class="mml">Other ways to make ${esc(itemName(main))}</div>` + others.map((id) => { const o = data.recipes[id];
          return `<button data-swap="${esc(id)}" class="row">${C2.building(o.b)}<div><b>${esc(o.n)}${o.alt ? ' <span class="tag alt">ALT</span>' : ""}</b>${flowIcons(o)}</div></button>`; }).join("");
      } else if (n.item) h += `<button data-any>Take any item again</button>`;
      h += `<div class="msep"></div><button data-built>${n.built ? "✓ Built (press to unmark)" : "Mark as built"} <small class="muted">B</small></button>`;
      // several tiles selected: line them up
      if (sel.size > 1 && sel.has(n.id)) h += `<div class="mml">Line up the ${sel.size} selected</div><div class="mseg"><button data-al="left" title="Same left edge">Left</button><button data-al="top" title="Same top edge">Top</button><button data-al="vdist" title="Even gaps top to bottom">Space ↕</button><button data-al="hdist" title="Even gaps left to right">Space ↔</button></div>`;
      h += `<button data-dup>Duplicate</button><button data-cut>Remove its belts</button><button data-del class="danger">Delete</button></div>`;
      pop.innerHTML = h; placePop(cx, cy);
      pop.onclick = (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.clk) { change(() => (n.clock = +b.dataset.clk)); openMenu(n, cx, cy); return; }       // stay open to fine-tune
        if (b.dataset.mk) { change(() => (n.mk = +b.dataset.mk)); openMenu(n, cx, cy); return; }
        if (b.dataset.pur) { change(() => (n.purity = b.dataset.pur)); openMenu(n, cx, cy); return; }
        if (b.dataset.sl) { change(() => (n.sloops = +b.dataset.sl || 0)); openMenu(n, cx, cy); return; }
        if (b.dataset.swap) change(() => { n.recipe = b.dataset.swap; n.sloops = Math.min(n.sloops || 0, C.SLOOPS[data.recipes[n.recipe].b] || 0); const p = ports(n);
          // keep the belts whose item is still on the same side
          model.edges = model.edges.filter((e) => (e.from !== n.id || (p.outs[e.fp] && p.outs[e.fp].item === (ports(byId(e.to)).ins[e.tp] || {}).item)) && (e.to !== n.id || (p.ins[e.tp] && p.ins[e.tp].item === (ports(byId(e.from)).outs[e.fp] || {}).item))); });
        else if (b.hasAttribute("data-any")) change(() => { n.item = null; model.edges = model.edges.filter((e) => e.from !== n.id && e.to !== n.id); });
        else if (b.hasAttribute("data-built")) { markBuilt(sel.has(n.id) ? [...sel] : [n.id], !n.built); }
        else if (b.dataset.al) { lineUp(b.dataset.al); }
        else if (b.hasAttribute("data-dup")) change(() => { const c = addNode(Object.assign({}, n, { id: undefined }), n.x + 40, n.y + 40); c.id = model.next - 1; sel.clear(); sel.add(c.id); });
        else if (b.hasAttribute("data-cut")) change(() => { model.edges = model.edges.filter((e) => e.from !== n.id && e.to !== n.id); });
        else if (b.hasAttribute("data-del")) change(() => removeNodes(new Set([n.id])));
        closePop();
      };
      const ck = pop.querySelector(".mclock");
      if (ck) ck.onchange = () => { const v = Math.min(250, Math.max(1, +ck.value || 100)); change(() => (n.clock = v)); openMenu(n, cx, cy); };
    }
    // pan just enough that a tile is fully on screen (clear of the toolbar at the top)
    function ensureVisible(n) {
      const r = host.getBoundingClientRect(), pad = 24, top = 70;
      const x0 = view.x + n.x * view.k, y0 = view.y + n.y * view.k, x1 = x0 + width(n) * view.k, y1 = y0 + height(n) * view.k;
      let dx = 0, dy = 0;
      if (x1 > r.width - pad) dx = r.width - pad - x1;
      if (x0 + dx < pad) dx = pad - x0;
      if (y1 > r.height - pad) dy = r.height - pad - y1;
      if (y0 + dy < top) dy = top - y0;
      if (dx || dy) { view.x += dx; view.y += dy; applyView(); persist(); }
    }
    function placePop(cx, cy) {
      const r = host.getBoundingClientRect();
      pop.hidden = false;
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      pop.style.left = Math.max(8, Math.min(r.width - pw - 8, cx - r.left)) + "px";
      pop.style.top = Math.max(8, Math.min(r.height - ph - 8, cy - r.top)) + "px";
    }
    function closePop() { pop.hidden = true; pop.innerHTML = ""; pop.onclick = null; }
    // mark tiles as built (or not): they dim and get a tick, and the summary counts them
    function markBuilt(ids, on) {
      change(() => ids.forEach((id) => { const n = byId(id); if (n) n.built = on || undefined; }));
      toast(on ? `Marked ${ids.length > 1 ? ids.length + " tiles" : "as"} built` : "Not built yet");
    }
    // line the selected tiles up: same left or top edge, or even gaps between them
    function lineUp(how) {
      const list = model.nodes.filter((n) => sel.has(n.id)); if (list.length < 2) return;
      change(() => {
        if (how === "left") { const x = Math.min(...list.map((n) => n.x)); list.forEach((n) => (n.x = x)); }
        else if (how === "top") { const y = Math.min(...list.map((n) => n.y)); list.forEach((n) => (n.y = y)); }
        else {
          const v = how === "vdist", pos = (n) => (v ? n.y : n.x), size = (n) => (v ? height(n) : width(n));
          list.sort((a, b) => pos(a) - pos(b));
          const start = pos(list[0]), end = pos(list[list.length - 1]) + size(list[list.length - 1]);
          const gap = Math.max(20, (end - start - list.reduce((s, n) => s + size(n), 0)) / (list.length - 1));
          let at = start; list.forEach((n) => { if (v) n.y = Math.round(at); else n.x = Math.round(at); at += size(n) + gap; });
        }
      });
    }
    // Tidy: the layered layout in tidy.js (the whole board, or just the selected tiles when 2+ are selected)
    function tidy() {
      if (!root.AceTidy || !model.nodes.length) return;
      const only = sel.size > 1 ? new Set(sel) : null;
      let res = null;
      change(() => {
        const nodes = only ? model.nodes.filter((n) => only.has(n.id)) : model.nodes;
        const edges = only ? model.edges.filter((e) => only.has(e.from) && only.has(e.to)) : model.edges;
        // a selection stays where it was: tidy it, then move it back so its top-left corner is where it started
        const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y));
        res = root.AceTidy.layout(nodes, edges, geom, { grid: settings.snap ? settings.grid : 0 });
        if (only) { const x1 = Math.min(...nodes.map((n) => n.x)), y1 = Math.min(...nodes.map((n) => n.y));
          nodes.forEach((n) => { n.x += x0 - x1; n.y += y0 - y1; }); edges.forEach((e) => { if (e.via) { e.via.x += x0 - x1; e.via.y += y0 - y1; } }); }
      });
      if (!only) fit(0.1);
      if (res) toast(res.before > res.crossings ? `Tidied: belt crossings ${res.before} → ${res.crossings}` : res.crossings ? `Tidied (${res.crossings} belt crossings left)` : "Tidied: no belts cross");
    }
    function removeNodes(ids) {
      model.nodes = model.nodes.filter((n) => !ids.has(n.id));
      model.edges = model.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
      ids.forEach((id) => sel.delete(id));
    }

    // ---------------- mouse and touch ----------------
    let drag = null;   // { kind: "pan" | "box" | "nodes" | "wire" | "label" | "pinch", ... }
    // phones and tablets: two fingers pinch to zoom (and move the board), a long press does what a right-click does
    const fingers = new Map();   // pointer id -> where that finger is now
    let press = 0;               // the long-press timer
    const pinchNow = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    // stop whatever one finger was doing (a moved machine still gets its undo step)
    function endDrag() {
      clearTimeout(press);
      if (drag && drag.kind === "nodes" && drag.moved) { undo.push(drag.before); redo.length = 0; persist(); }
      const t = svg.querySelector(".temp"); if (t) t.hidden = true;
      const bx = host.querySelector(".mbox"); if (bx) bx.remove();
      drag = null;
    }
    // lifting the finger after a long press "clicks" whatever is under it, which is now the menu that just opened:
    // swallow that one click
    let eatClick = false;
    host.addEventListener("click", (ev) => { if (eatClick) { eatClick = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
    host.addEventListener("contextmenu", (ev) => ev.preventDefault());
    host.addEventListener("pointerdown", (ev) => {
      eatClick = false;
      if (ev.target.closest(".mpop, .mbar, .ml input")) return;
      if (ev.pointerType === "touch") {
        fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
        if (fingers.size >= 2) {     // a second finger: pinch instead of whatever the first finger started
          ev.preventDefault(); endDrag();
          if (fingers.size === 2) { const p0 = pinchNow(); drag = { kind: "pinch", d0: p0.d, x0: p0.x, y0: p0.y, k0: view.k, vx: view.x, vy: view.y }; }
          return;
        }
      }
      if (!pop.hidden) closePop();
      const portEl = ev.target.closest(".mp"), nodeEl = ev.target.closest(".mn"), lab = ev.target.closest(".mlab");
      // keep getting moves even when the pointer leaves the board; some browsers and embedded views refuse, which is fine
      try { host.setPointerCapture(ev.pointerId); } catch (_) { /* window listeners below still see the moves */ }
      ev.preventDefault();   // stops the browser starting a text selection or image drag instead
      const start = { x: ev.clientX, y: ev.clientY, moved: false, button: ev.button };
      if (spaceDown || ev.button === 1) { drag = Object.assign(start, { kind: "pan", vx: view.x, vy: view.y }); return; }   // space or middle button = pan
      if (PREVIEW && (portEl || lab || ev.button === 2) && !nodeEl) { drag = Object.assign(start, { kind: "pan", vx: view.x, vy: view.y }); return; }
      if (PREVIEW && nodeEl) {      // the chart is read-only: a tile can be moved or tapped (the page shows its options)
        drag = Object.assign(start, { kind: "nodes", id: +nodeEl.dataset.id, orig: [[byId(+nodeEl.dataset.id), byId(+nodeEl.dataset.id).x, byId(+nodeEl.dataset.id).y]], before: JSON.stringify(model) });
        return;
      }
      if (portEl && ev.button === 0) {
        const id = +nodeEl.dataset.id, side = portEl.dataset.side, k = +portEl.dataset.k, n = byId(id);
        const item = (side === "out" ? ports(n).outs[k] : ports(n).ins[k]).item;
        if (item === POWER) { toast("Power goes into the power grid, not onto a belt"); return; }
        drag = Object.assign(start, { kind: "wire", id, side, k, item });
      } else if (lab) {
        const e = model.edges.find((x) => x.id === lab.dataset.e);
        if (ev.button === 2) { change(() => (model.edges = model.edges.filter((x) => x !== e))); return; }
        drag = Object.assign(start, { kind: "label", e });
      } else if (nodeEl) {
        const id = +nodeEl.dataset.id;
        if (ev.button === 2) {        // right-click: select it (so it's clear which machine the menu is for) and open its menu
          if (!sel.has(id)) { sel.clear(); sel.add(id); layer.querySelectorAll(".mn").forEach((el) => el.classList.toggle("sel", sel.has(+el.dataset.id))); }
          openMenu(byId(id), ev.clientX, ev.clientY); return;
        }
        if (ev.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); }
        else if (!sel.has(id)) { sel.clear(); sel.add(id); }
        drag = Object.assign(start, { kind: "nodes", id, orig: [...sel].map((i) => { const n = byId(i); return [n, n.x, n.y]; }), before: JSON.stringify(model) });
        layer.querySelectorAll(".mn").forEach((el) => el.classList.toggle("sel", sel.has(+el.dataset.id)));
      } else {
        drag = Object.assign(start, { kind: ev.button === 2 ? "box" : "pan", vx: view.x, vy: view.y });
      }
      // a finger held still for a moment = right-click: a machine's menu, a belt's removal, or the chooser on the board
      if (ev.pointerType === "touch" && drag && drag.kind !== "wire") {
        const d0 = drag;
        clearTimeout(press);
        press = setTimeout(() => {
          if (drag !== d0 || d0.moved) return;
          drag = null; eatClick = true;
          if (d0.kind === "nodes") openMenu(byId(d0.id), d0.x, d0.y);
          else if (d0.kind === "label") { change(() => (model.edges = model.edges.filter((x) => x !== d0.e))); toast("Belt removed (↶ brings it back)"); }
          else openChooser(d0.x, d0.y);
        }, 550);
      }
    });
    window.addEventListener("pointermove", (ev) => {
      if (fingers.has(ev.pointerId)) fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (!drag) return;
      if (drag.kind === "pinch") {
        if (fingers.size < 2) return;
        // the board point that was under the middle of the two fingers stays under it while they spread or move
        const p1 = pinchNow(), r = host.getBoundingClientRect();
        const k = Math.min(2.5, Math.max(0.1, drag.k0 * p1.d / drag.d0));
        const wx = (drag.x0 - r.left - drag.vx) / drag.k0, wy = (drag.y0 - r.top - drag.vy) / drag.k0;
        view = { k, x: p1.x - r.left - wx * k, y: p1.y - r.top - wy * k }; applyView();
        return;
      }
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > (ev.pointerType === "touch" ? 8 : 4)) { drag.moved = true; clearTimeout(press); }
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
      fingers.delete(ev.pointerId); clearTimeout(press);
      if (drag && drag.kind === "pinch") { if (fingers.size < 2) { drag = null; persist(); } return; }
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
      } else if (d.kind === "nodes" && !d.moved && PREVIEW) { const n = byId(d.id); if (opts.onPick && n) opts.onPick(n.gkey || null, ev.clientX, ev.clientY); }
      else if (d.kind === "nodes" && d.moved) { undo.push(d.before); redo.length = 0; persist(); }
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
    // the browser took the touch over (a system gesture, the page scrolling): drop the half-done drag
    window.addEventListener("pointercancel", (ev) => { fingers.delete(ev.pointerId); if (drag && (drag.kind !== "pinch" || fingers.size < 2)) endDrag(); });
    host.addEventListener("dblclick", (ev) => {
      if (PREVIEW) return;
      // the board captures the pointer on pointerdown, so the browser reports the board itself as the target here:
      // look up what is really under the pointer instead
      const under = document.elementFromPoint(ev.clientX, ev.clientY) || ev.target;
      if (under.closest(".mpop, .mbar, .ml")) return;
      const lab = under.closest(".mlab");
      if (lab) { const e = model.edges.find((x) => x.id === lab.dataset.e); if (e) change(() => delete e.via); return; }
      const nodeEl = under.closest(".mn");
      if (nodeEl) openMenu(byId(+nodeEl.dataset.id), ev.clientX, ev.clientY);
      else openChooser(ev.clientX, ev.clientY);
    });
    // zoom by a factor around a point on screen (the pointer, or the middle of the board for the buttons)
    function zoomAt(cx, cy, f) {
      const r = host.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
      const k = Math.min(2.5, Math.max(0.1, view.k * f));
      view.x = px - ((px - view.x) * k) / view.k; view.y = py - ((py - view.y) * k) / view.k; view.k = k; applyView();
      clearTimeout(host._wt); host._wt = setTimeout(persist, 400);
    }
    const zoomBy = (f) => { const r = host.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
    host.addEventListener("wheel", (ev) => {
      if (ev.target.closest(".mpop")) return;
      ev.preventDefault();
      // trackpads send pixel-sized, often sideways or fractional scrolls, and pinch arrives as a wheel with Ctrl held;
      // a mouse wheel sends whole notches straight up or down. So: pinch / Ctrl+wheel / mouse wheel zoom, two-finger
      // scrolling pans (Figma and Miro work the same way). The "Scroll wheel" setting can force either.
      const pad = ev.deltaMode === 0 && (ev.deltaX !== 0 || !Number.isInteger(ev.deltaY) || Math.abs(ev.deltaY) < 40);
      const pan = !ev.ctrlKey && (settings.wheel === "pan" || (settings.wheel === "auto" && pad));
      if (pan) { view.x -= ev.deltaX; view.y -= ev.deltaY; applyView(); clearTimeout(host._wt); host._wt = setTimeout(persist, 400); return; }
      // pinch deltas are small, so they get a stronger factor than wheel notches
      zoomAt(ev.clientX, ev.clientY, Math.exp(-ev.deltaY * (ev.ctrlKey && pad ? 0.01 : 0.0015)));
    }, { passive: false });
    // limits typed at the bottom of a machine
    host.addEventListener("change", (ev) => {
      const inp = ev.target.closest(".ml input"); if (!inp) return;
      const n = byId(+inp.closest(".mn").dataset.id);
      change(() => (n.limit = inp.value.trim()));
    });
    host.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.closest(".ml input")) ev.target.blur(); });

    // ---------------- hover: light up a tile's belts and neighbours, fade the rest ----------------
    host.addEventListener("pointerover", (ev) => {
      if (drag) return;
      const t = ev.target.closest(".mn"), id = t ? t.dataset.id : null;
      if (id === host._hov) return; host._hov = id;
      host.classList.toggle("hov", !!id);
      const near = new Set(id ? [id] : []);
      host.querySelectorAll(".mw[data-a], .mlab[data-a]").forEach((w) => { const on = !!id && (w.dataset.a === id || w.dataset.b === id); w.classList.toggle("hot", on); if (on) { near.add(w.dataset.a); near.add(w.dataset.b); } });
      layer.querySelectorAll(".mn").forEach((n) => n.classList.toggle("hot", near.has(n.dataset.id)));
    });

    // ---------------- keyboard ----------------
    let clip = null;
    document.addEventListener("keydown", (ev) => {
      if (host.offsetParent === null) return;                       // board not on screen
      // Esc always closes an open chooser or menu, even while its search box (or the clock box) has the focus
      if (ev.key === "Escape" && !pop.hidden) { ev.preventDefault(); closePop(); return; }
      if (ev.target.closest("input, textarea, select")) { if (ev.key === "Escape") ev.target.blur(); return; }
      if (PREVIEW && ev.key.toLowerCase() !== "f") return;   // the read-only chart only takes F (fit)
      const ctl = ev.ctrlKey || ev.metaKey, key = ev.key.toLowerCase();
      if (ev.key === "Escape") { closePop(); sel.clear(); draw(); }
      else if ((ev.key === "Delete" || ev.key === "Backspace") && sel.size) { ev.preventDefault(); change(() => removeNodes(new Set(sel))); }
      else if (key === "f" && !ctl && sel.size && !PREVIEW) fitNodes(model.nodes.filter((n) => sel.has(n.id)));   // F = fit the selection
      else if (key === "f" && !ctl) fit(PREVIEW ? 0.5 : 0.1);                  // ... or everything on screen
      else if (ev.code === "Digit1" && ev.shiftKey && !ctl) fit(0.1);           // Shift+1 = everything (as in Figma)
      else if (ctl && key === "f") { ev.preventDefault(); findBox(host.querySelector('[data-b="find"]')); }
      else if (key === "t" && !ctl) tidy();
      else if (key === "b" && !ctl && sel.size) { const ids = [...sel]; markBuilt(ids, !ids.every((id) => (byId(id) || {}).built)); }
      else if (ev.key.startsWith("Arrow") && sel.size && !ctl) {
        // nudge the selection a grid step (Shift: five), one undo step per key press
        ev.preventDefault();
        const step = (settings.snap ? settings.grid : 10) * (ev.shiftKey ? 5 : 1);
        const dx = ev.key === "ArrowLeft" ? -step : ev.key === "ArrowRight" ? step : 0, dy = ev.key === "ArrowUp" ? -step : ev.key === "ArrowDown" ? step : 0;
        change(() => { model.nodes.forEach((n) => { if (sel.has(n.id)) { n.x += dx; n.y += dy; } });
          model.edges.forEach((e) => { if (e.via && sel.has(e.from) && sel.has(e.to)) { e.via.x += dx; e.via.y += dy; } }); });
      }
      else if (ev.key === " " && !ev.repeat) { ev.preventDefault(); spaceDown = true; host.classList.add("spacepan"); }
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

    // space held: a drag anywhere (even on a tile) moves the board, like Figma and Blender
    let spaceDown = false;
    document.addEventListener("keyup", (ev) => { if (ev.key === " ") { spaceDown = false; host.classList.remove("spacepan"); } });
    window.addEventListener("blur", () => { spaceDown = false; host.classList.remove("spacepan"); });

    // ---------------- find a tile ----------------
    function findBox(btn) {
      const r = (btn || host).getBoundingClientRect();
      pop.innerHTML = `<input class="mq" placeholder="Find on this board: a product, recipe or machine" aria-label="Find"><div class="mrec one"></div>`;
      const q = pop.querySelector(".mq"), list = pop.querySelector(".mrec");
      const label = (n) => n.type === "recipe" ? (() => { const rr = data.recipes[n.recipe] || { n: "?", p: [[null]], b: "" }; return [itemName(rr.p[0][0]), rr.n + " · " + (data.buildings[rr.b] || [rr.b])[0], rr.p[0][0]]; })()
        : [(n.type === "miner" ? inputLabel(n.item) : NAMES[n.type] || "Output") + (n.item ? " · " + itemName(n.item) : ""), "", n.item];
      const show = () => {
        const s = q.value.trim().toLowerCase();
        const hit = model.nodes.filter((n) => { const [a, b] = label(n); return !s || (a + " " + b).toLowerCase().includes(s); }).slice(0, 60);
        list.innerHTML = hit.map((n) => { const [a, b, it] = label(n); const v = result.values[n.id];
          return `<button data-id="${n.id}" class="row">${C2.item(it)}<div><b>${esc(a)}</b><span>${esc(b)}${typeof v === "number" ? " · " + fmt(n.type === "recipe" ? v / ((n.clock || 100) / 100) : v) : ""}</span></div></button>`; }).join("") || '<div class="muted pad">Nothing on this board matches.</div>';
      };
      show(); q.oninput = show; setTimeout(() => q.focus(), 0);
      q.onkeydown = (ev) => { if (ev.key === "Enter") { const f = list.querySelector("button"); if (f) f.click(); } };
      placePop(r.left, r.bottom + 6);
      pop.onclick = (ev) => {
        const b = ev.target.closest("button[data-id]"); if (!b) return;
        const n = byId(+b.dataset.id); if (!n) return;
        sel.clear(); sel.add(n.id); closePop(); draw();
        // zoom to read it (at least 80 %) and put it in the middle
        const hr = host.getBoundingClientRect(), k = Math.max(view.k, 0.8);
        view = { k, x: hr.width / 2 - (n.x + width(n) / 2) * k, y: hr.height / 2 - (n.y + height(n) / 2) * k }; applyView(); persist();
      };
    }
    // fit some tiles on screen (the selection, for F)
    function fitNodes(list) {
      if (!list.length) return;
      const r = host.getBoundingClientRect();
      const x0 = Math.min(...list.map((n) => n.x)), y0 = Math.min(...list.map((n) => n.y));
      const x1 = Math.max(...list.map((n) => n.x + width(n))), y1 = Math.max(...list.map((n) => n.y + height(n)));
      const k = Math.max(0.1, Math.min(1.5, (r.width - 80) / (x1 - x0), (r.height - 130) / (y1 - y0)));
      view = { k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: 60 + (r.height - 60 - (y1 - y0) * k) / 2 - y0 * k }; applyView(); persist();
    }

    // ---------------- toolbar ----------------
    // fit(): everything on screen however small; fit(0.55): no smaller than that, starting at the left (the raw
    // resources) if it doesn't all fit, so a big plan opens readable and you drag along to see the rest
    function fit(minK) {
      if (!model.nodes.length) { view = { x: 80, y: 80, k: 1 }; applyView(); return; }
      const r = host.getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      model.nodes.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + width(n)); y1 = Math.max(y1, n.y + height(n)); });
      const k = Math.max(typeof minK === "number" ? minK : PREVIEW ? 0.5 : 0.1, Math.min(1.2, (r.width - 80) / (x1 - x0), (r.height - 130) / (y1 - y0)));
      view = { k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: 60 + (r.height - 60 - (y1 - y0) * k) / 2 - y0 * k };
      // the preview never shrinks tiles past readable: a big plan starts at its first column, drag to see the rest
      if ((x1 - x0) * k > r.width - 40) view.x = 30 - x0 * k;
      if ((y1 - y0) * k > r.height - 80) view.y = 70 - y0 * k;
      applyView(); persist();
    }
    host.querySelector(".mbar").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      const act = b.dataset.b;
      if (act === "add") {      // chooser near the top; the new tile lands in the middle of what's on screen
        const r = host.getBoundingClientRect();
        openChooser(r.left + Math.max(10, r.width / 2 - 320), r.top + 64, null, { x: r.left + r.width / 2 - (W * view.k) / 2, y: r.top + r.height / 2 - 60 * view.k });
      }
      else if (act === "tidy") tidy();
      else if (act === "find") findBox(b);
      else if (act === "zin" || act === "zout") zoomBy(act === "zin" ? 1.25 : 0.8);
      else if (act === "z100") zoomBy(1 / view.k);
      else if (act === "undo") doUndo();
      else if (act === "redo") doRedo();
      else if (act === "fit") fit(PREVIEW ? 0.5 : 0.1);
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
        const cm = cleanModel(j.model); if (!cm.nodes.length && j.model.nodes.length) throw new Error("nothing usable");
        store.boards[name] = cm; switchBoard(name); toast(`Opened "${name}"`);
      } catch (e) { toast("That file isn't a factory board"); }
    };
    function switchBoard(name) {
      store.current = name; model = store.boards[name] ? cleanModel(store.boards[name]) : blankModel(); view = model.view || { x: 80, y: 80, k: 1 };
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
          if (!confirm(`Delete the board "${store.current}"? This can't be undone (Export it first to keep a copy).`)) return;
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
        <label class="mml">Scroll wheel <select data-s="wheel">${opt("wheel", "auto", "Auto: trackpad scrolls, mouse wheel zooms")}${opt("wheel", "zoom", "Always zooms")}${opt("wheel", "pan", "Always scrolls (Ctrl+wheel zooms)")}</select></label>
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
        <p><b>Add:</b> press <b>+ Add</b>, or double-click or right-click empty board, then pick a recipe, an input, an output, a sink or a splitter. Type to search; Enter takes the top match.</p>
        <p><b>Belts:</b> drag from a dot to a dot. Drop a belt on empty board to add what it feeds. Right-click a belt's number to remove it, drag the number to bend it, double-click it to straighten. A <b>red</b> number is more than one belt or pipe can carry (×2 = you need two).</p>
        <p><b>Machines:</b> right-click or double-click one for its other recipes, clock speed (it counts the Power Shards) and Somersloops.</p>
        <p><b>Numbers:</b> type a limit at the bottom of a machine or input (1.5, 6/5 and 1 1/5 all work). Place one box per recipe and let the calculator say how many machines you need. Hover any number for the exact fraction.</p>
        <p><b>Blank</b> = nothing limits it. <b>?</b> = not enough numbers to work it out (Manual calculator).</p>
        <p><b>Leaving the build:</b> an output dot with no belt is a product. Once a dot has a belt, everything it makes has to go down its belts, so put an <b>Output</b> or a sink on the end for the extra, or the machine slows down to match. An input with no belt gets nothing, so that machine stops.</p>
        <p><b>Power:</b> power plants' lightning dots feed the grid, not belts. The summary shows MW used and made.</p>
        <p><b>Tidy:</b> lays the board out for you, raw resources on the left and products on the right, with as few belt crossings as it can find (select some tiles first to tidy just those). <b>Find</b> jumps to any tile.</p>
        <p><b>Built:</b> press B (or use a machine's menu) to tick machines off as you build them; the summary counts how much is done.</p>
        <p><b>Keys:</b> T tidy, B built, F fit the selection (Shift+1 everything), Ctrl+F find, arrows nudge, Delete, Ctrl+Z / Ctrl+Y, Ctrl+C / X / V, Ctrl+A, Esc. Left-drag the board (or hold space and drag anywhere) to move around, right-drag to box select, shift-click to add to the selection. A mouse wheel zooms; on a trackpad two fingers scroll and a pinch zooms.</p>
        <p><b>Phones:</b> hold a finger where you'd right-click, two fingers to zoom.</p></div>`;
      placePop(r.left - 300, r.bottom + 6);
    }

    // ---------------- a plan from the planner, as a board ----------------
    // keepView: the same factory with new numbers (the plan's amounts changed): don't jump the view back
    function loadPlan(plan, name, keepView) {
      const m = G.model(plan, data); G.layout(m);
      const nb = blankModel(), ids = {};
      for (const g of m.nodes) {
        let spec;
        if (g.kind === "recipe" && !(g.machines > 1e-4)) continue;   // recipes the plan doesn't really use
        if (g.kind !== "recipe" && (g.outs[0] || g.ins[0] || {}).rate < 5e-3) continue;   // and the solver's rounding dust
        // Somersloops the plan placed: those machines are whole machines with a full set each, so their count is fixed
        if (g.kind === "recipe") spec = { type: "recipe", recipe: g.id, sloops: g.sloops || 0, limit: g.sloops ? String(Math.round(g.machines)) : "" };
        else if (g.kind === "res" || g.kind === "have") spec = { type: "miner", item: g.key.slice(2), have: g.kind === "have" || undefined, mk: plan.miningSet ? plan.miningSet.mk : undefined, purity: plan.miningSet ? plan.miningSet.purity : undefined, limit: String(Math.ceil(g.outs[0].rate * 100 - 1e-6) / 100) };   // 2 decimals, rounded up so nothing runs short
        // wanted items and leftovers end in an Output tile. (They can't just be loose outputs: when the same machine
        // also feeds another machine, a belt has to take the rest away or that machine backs up and stops.)
        else if ((g.kind === "out" || g.kind === "spare") && g.key.slice(2) !== POWER) spec = { type: "out", item: g.key.slice(2), tag: g.kind === "spare" ? "spare" : "" };
        else continue;                                  // power goes to the grid
        const n = Object.assign({ id: nb.next++, gkey: g.key, x: Math.round(g.x * 1.15), y: Math.round(g.y * 1.1), limit: "", clock: 100 }, spec);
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
      // then the Tidy layout on top (fewer belt crossings, belts that skip a column bend round the tiles)
      if (root.AceTidy) root.AceTidy.layout(nb.nodes, nb.edges, geom, { grid: settings.snap ? settings.grid : 0 });
      if (PREVIEW) { model = nb; undo.length = 0; redo.length = 0; sel.clear(); recalc(); draw(); if (!keepView) setTimeout(() => fit(0.5), 0); return name; }
      let nm = name || "Plan"; let i = 2; while (store.boards[nm]) nm = (name || "Plan") + " " + i++;
      persist(); store.boards[nm] = nb; switchBoard(nm); setTimeout(() => fit(0.55), 0);
      return nm;
    }

    recalc(); draw();
    return { loadPlan, fit: () => fit(PREVIEW ? 0.5 : 0.1), redraw: () => { recalc(); draw(); }, get model() { return model; } };
  }

  root.AceModeler = { create };
})(typeof self !== "undefined" ? self : this);
