// ACE factory planner: the flow chart (a node editor view of a plan, like a whiteboard of machines and belts).
//
//   const g = AceGraph.create(hostElement, { onPick(node), onMoved(positions) })
//   g.draw(plan, data, positions)   plan from planner.js; positions = { nodeKey: [x, y] } the person dragged before
//   g.fit()  g.tidy()  g.zoomBy(f)
//
// Nodes: raw resources (left), "already have" feeds, one box per recipe (how many machines, what goes in and out),
// wanted items (right) and leftovers. Lines are belts or pipes, labelled with the flow and the belt/pipe tier needed.
// Drag a box to move it, drag the background to pan, scroll or pinch to zoom, click a recipe box for its options.
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const W = 236, HEAD = 56, ROW = 20, GAP_X = 96, GAP_Y = 24;
  const BELTS = [[60, "Mk.1"], [120, "Mk.2"], [270, "Mk.3"], [480, "Mk.4"], [780, "Mk.5"], [1200, "Mk.6"]];
  const PIPES = [[300, "Mk.1"], [600, "Mk.2"]];

  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const fmt = (v) => (v >= 100 ? Math.round(v).toString() : v >= 10 ? (Math.round(v * 10) / 10).toString() : (Math.round(v * 100) / 100).toString());
  // same item -> same colour every time (a hue from the item id)
  const hue = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 360; };
  // which belt or pipe carries this much: "Mk.3 belt", or "2 × Mk.6 belts" past the fastest one
  function carrier(rate, fluid) {
    const list = fluid ? PIPES : BELTS, word = fluid ? "pipe" : "belt";
    for (const [cap, name] of list) if (rate <= cap + 1e-6) return `${name} ${word}`;
    const [cap, name] = list[list.length - 1];
    return `${Math.ceil(rate / cap)} × ${name} ${word}s`;
  }
  // 3.4 machines -> "4 × Constructor at 85%" (every machine at the same clock, which is how most people build)
  function machinesText(m, building) {
    const n = Math.max(1, Math.ceil(m - 1e-6)), clock = (m / n) * 100;
    return `${n} × ${building}` + (Math.abs(clock - 100) > 0.05 ? ` at ${fmt(clock)}%` : "");
  }

  // plan -> { nodes, edges }; each edge carries one item from one box to another
  function model(plan, data) {
    const nodes = [], byKey = {};
    const add = (n) => { nodes.push(n); byKey[n.key] = n; return n; };
    const name = (it) => (data.items[it] ? data.items[it][0] : it);
    for (const k in plan.raw) add({ key: "m:" + k, kind: "res", title: name(k), sub: "Mined", ins: [], outs: [{ item: k, rate: plan.raw[k] }] });
    for (const k in plan.fed) add({ key: "h:" + k, kind: "have", title: name(k), sub: "From your other lines", ins: [], outs: [{ item: k, rate: plan.fed[k] }] });
    for (const r of plan.recipes) {
      // r.sloops: the plan put a full set of Somersloops in each of these machines, so they make twice as much.
      // The same recipe can then show up twice (with and without), so those get their own key
      const rec = data.recipes[r.id], f = (60 / rec.t) * r.machines, b = data.buildings[rec.b], boost = r.sloops ? 2 : 1;
      add({ key: "r:" + r.id + (r.sloops ? "@s" : ""), kind: "recipe", id: r.id, alt: !!rec.alt, title: rec.n,
        sub: machinesText(r.machines, b ? b[0] : rec.b) + (r.sloops ? ` with ${r.sloops} Somersloop${r.sloops > 1 ? "s" : ""} each` : ""),
        power: r.power, machines: r.machines, sloops: r.sloops || 0,
        ins: rec.i.map(([it, n]) => ({ item: it, rate: n * f })), outs: rec.p.map(([it, n]) => ({ item: it, rate: n * f * boost })) });
    }
    for (const k in plan.out) add({ key: "o:" + k, kind: "out", title: name(k), sub: "Wanted", ins: [{ item: k, rate: plan.out[k] }], outs: [] });
    for (const k in plan.spare) add({ key: "s:" + k, kind: "spare", title: name(k), sub: data.items[k] && data.items[k][1] ? "Leftover (feed back or store)" : "Leftover (sink it)", ins: [{ item: k, rate: plan.spare[k] }], outs: [] });
    for (const n of nodes) n.h = HEAD + ROW * (n.ins.length + n.outs.length) + 10;

    // match suppliers to users item by item (first come, first served)
    const sup = {}, use = {};
    nodes.forEach((n) => {
      n.outs.forEach((p, i) => (sup[p.item] = sup[p.item] || []).push({ n, i, left: p.rate }));
      n.ins.forEach((p, i) => (use[p.item] = use[p.item] || []).push({ n, i, left: p.rate }));
    });
    const edges = [];
    for (const it in use) {
      const s = sup[it] || [];
      let a = 0;
      for (const u of use[it]) {
        while (u.left > 1e-6 && a < s.length) {
          const take = Math.min(u.left, s[a].left);
          if (take > 1e-6 && s[a].n !== u.n) edges.push({ item: it, rate: take, from: s[a].n, fi: s[a].i, to: u.n, ti: u.i, fluid: !!(data.items[it] && data.items[it][1]) });
          u.left -= take; s[a].left -= take;
          if (s[a].left <= 1e-6) a++;
        }
      }
    }
    return { nodes, edges, byKey };
  }

  // columns by "how many steps from the raw resources", then order inside each column so lines cross less
  function layout(m) {
    const next = new Map(), prev = new Map();
    m.nodes.forEach((n) => { next.set(n, new Set()); prev.set(n, new Set()); });
    m.edges.forEach((e) => { next.get(e.from).add(e.to); prev.get(e.to).add(e.from); });
    const depth = new Map(), state = new Map();
    // longest path from a source; loops (recycled rubber/plastic) are cut where the walk comes back on itself
    function walk(n) {
      if (depth.has(n)) return depth.get(n);
      if (state.get(n) === 1) return -1;
      state.set(n, 1);
      let d = 0;
      for (const p of prev.get(n)) { const v = walk(p); if (v >= 0) d = Math.max(d, v + 1); }
      state.set(n, 2); depth.set(n, d);
      return d;
    }
    m.nodes.forEach(walk);
    let maxD = 0;
    m.nodes.forEach((n) => { if (n.kind !== "out") maxD = Math.max(maxD, depth.get(n)); });
    m.nodes.forEach((n) => { if (n.kind === "out") depth.set(n, maxD + 1); });
    const cols = [];
    m.nodes.forEach((n) => (cols[depth.get(n)] = cols[depth.get(n)] || []).push(n));
    for (let i = 0; i < cols.length; i++) cols[i] = cols[i] || [];
    const place = () => cols.forEach((col, c) => {
      const total = col.reduce((s, n) => s + n.h + GAP_Y, -GAP_Y);
      let y = -total / 2;
      col.forEach((n) => { n.x = c * (W + GAP_X); n.y = y; y += n.h + GAP_Y; });
    });
    place();
    const centre = (n) => n.y + n.h / 2;
    for (let pass = 0; pass < 6; pass++) {
      const fwd = pass % 2 === 0;
      const order = fwd ? cols : [...cols].reverse();
      order.forEach((col) => {
        col.forEach((n) => {
          const nb = [...(fwd ? prev : next).get(n)];
          n._b = nb.length ? nb.reduce((s, x) => s + centre(x), 0) / nb.length : centre(n);
        });
        col.sort((a, b) => a._b - b._b);
      });
      place();
    }
  }

  function create(host, opts) {
    opts = opts || {};
    const svg = el("svg", { class: "graph", width: "100%", height: "100%" }, host);
    const defs = el("defs", {}, svg);
    const mk = el("marker", { id: "arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" }, defs);
    el("path", { d: "M0,0 L10,5 L0,10 z", fill: "context-stroke" }, mk);
    const vp = el("g", {}, svg);
    const gEdges = el("g", { class: "edges" }, vp), gLabels = el("g", { class: "labels" }, vp), gNodes = el("g", { class: "nodes" }, vp);
    let view = { x: 0, y: 0, k: 1 }, m = null, positions = {};
    const apply = () => vp.setAttribute("transform", `translate(${view.x},${view.y}) scale(${view.k})`);

    const portY = (n, side, i) => n.y + HEAD + ROW * (side === "in" ? i : n.ins.length + i) + ROW / 2 + 2;
    function edgePath(e) {
      const x1 = e.from.x + W, y1 = portY(e.from, "out", e.fi), x2 = e.to.x, y2 = portY(e.to, "in", e.ti);
      const dx = Math.max(60, Math.abs(x2 - x1) / 2);
      return { d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
    }
    function drawEdges() {
      gEdges.textContent = ""; gLabels.textContent = "";
      for (const e of m.edges) {
        const p = edgePath(e), c = `hsl(${hue(e.item)} 70% 62%)`;
        const w = Math.min(7, 1.6 + Math.log10(1 + e.rate) * 1.6);
        e.path = el("path", { d: p.d, class: "edge" + (e.fluid ? " fluid" : ""), stroke: c, "stroke-width": w, "marker-end": "url(#arrow)" }, gEdges);
        const t = `${fmt(e.rate)}${e.fluid ? " m³" : ""}/min · ${carrier(e.rate, e.fluid)}`;
        const g = el("g", { class: "elabel", transform: `translate(${p.mx},${p.my})` }, gLabels);
        const bg = el("rect", { rx: 6, ry: 6, height: 18, y: -9 }, g);
        const tx = el("text", { "text-anchor": "middle", y: 4 }, g); tx.textContent = t;
        const tw = t.length * 6.1 + 12; bg.setAttribute("width", tw); bg.setAttribute("x", -tw / 2);
        e.label = g;
      }
    }
    function drawNodes() {
      gNodes.textContent = "";
      const name = (it) => (m.data.items[it] ? m.data.items[it][0] : it);
      for (const n of m.nodes) {
        const g = el("g", { class: `node ${n.kind}`, transform: `translate(${n.x},${n.y})` }, gNodes);
        n.g = g;
        el("rect", { class: "box", width: W, height: n.h, rx: 12, ry: 12 }, g);
        el("rect", { class: "head", width: W, height: HEAD - 6, rx: 12, ry: 12 }, g);
        const t = el("text", { class: "t", x: 12, y: 21 }, g); t.textContent = n.title.length > 27 ? n.title.slice(0, 26) + "…" : n.title;
        if (n.alt) { const a = el("text", { class: "alt", x: W - 12, y: 21, "text-anchor": "end" }, g); a.textContent = "ALT"; }
        const s = el("text", { class: "s", x: 12, y: 40 }, g); s.textContent = n.sub + (n.power ? ` · ${fmt(n.power)} MW` : "");
        const row = (p, i, side) => {
          const y = HEAD + ROW * (side === "in" ? i : n.ins.length + i) + ROW / 2 + 2;
          el("circle", { class: "port", cx: side === "in" ? 0 : W, cy: y, r: 4.5, fill: `hsl(${hue(p.item)} 70% 62%)` }, g);
          const lt = el("text", { class: "pl", x: side === "in" ? 12 : 12, y: y + 4 }, g);
          lt.textContent = (side === "in" ? "← " : "→ ") + name(p.item);
          const rt = el("text", { class: "pr", x: W - 12, y: y + 4, "text-anchor": "end" }, g);
          rt.textContent = fmt(p.rate) + "/min";
        };
        n.ins.forEach((p, i) => row(p, i, "in"));
        n.outs.forEach((p, i) => row(p, i, "out"));
        hookDrag(g, n);
      }
    }
    function moveNode(n) {
      n.g.setAttribute("transform", `translate(${n.x},${n.y})`);
      for (const e of m.edges) if (e.from === n || e.to === n) {
        const p = edgePath(e);
        e.path.setAttribute("d", p.d); e.label.setAttribute("transform", `translate(${p.mx},${p.my})`);
      }
    }
    function light(n, on) {
      for (const e of m.edges) {
        const hit = on && (e.from === n || e.to === n);
        e.path.classList.toggle("hot", hit); e.label.classList.toggle("hot", hit);
        e.path.classList.toggle("dim", on && !hit); e.label.classList.toggle("dim", on && !hit);
      }
    }

    // pointer handling: drag a box, or pan the board; a press that doesn't move is a click
    function hookDrag(g, n) {
      g.addEventListener("pointerenter", () => light(n, true));
      g.addEventListener("pointerleave", () => light(n, false));
      g.addEventListener("pointerdown", (ev) => {
        ev.stopPropagation(); g.setPointerCapture(ev.pointerId);
        const sx = ev.clientX, sy = ev.clientY, ox = n.x, oy = n.y;
        let moved = false;
        const mv = (e2) => {
          const dx = (e2.clientX - sx) / view.k, dy = (e2.clientY - sy) / view.k;
          if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
          n.x = ox + dx; n.y = oy + dy; moveNode(n);
        };
        const up = () => {
          g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up);
          if (moved) { positions[n.key] = [Math.round(n.x), Math.round(n.y)]; if (opts.onMoved) opts.onMoved(positions); }
          else if (opts.onPick) opts.onPick(n);
        };
        g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up);
      });
    }
    const pointers = new Map();
    svg.addEventListener("pointerdown", (ev) => {
      svg.setPointerCapture(ev.pointerId);
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (opts.onPick && pointers.size === 1) opts.onPick(null);
    });
    svg.addEventListener("pointermove", (ev) => {
      if (!pointers.has(ev.pointerId)) return;
      const p = pointers.get(ev.pointerId);
      if (pointers.size === 1) { view.x += ev.clientX - p.x; view.y += ev.clientY - p.y; apply(); }
      else if (pointers.size === 2) {        // pinch zoom on phones
        const [a, b] = [...pointers.values()];
        const before = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = ev.clientX; p.y = ev.clientY;
        const after = Math.hypot(a.x - b.x, a.y - b.y);
        if (before > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, after / before);
        return;
      }
      p.x = ev.clientX; p.y = ev.clientY;
    });
    const drop = (ev) => pointers.delete(ev.pointerId);
    svg.addEventListener("pointerup", drop); svg.addEventListener("pointercancel", drop);
    function zoomAt(cx, cy, f) {
      const r = svg.getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
      const k = Math.min(3, Math.max(0.12, view.k * f));
      view.x = px - ((px - view.x) * k) / view.k; view.y = py - ((py - view.y) * k) / view.k; view.k = k; apply();
    }
    svg.addEventListener("wheel", (ev) => { ev.preventDefault(); zoomAt(ev.clientX, ev.clientY, Math.exp(-ev.deltaY * 0.0015)); }, { passive: false });

    // fit(): the whole chart on screen. fit(0.5): no smaller than half size; if it doesn't fit, start at the left
    // (the raw resources) and let the person pan along to the right
    function fit(minK) {
      if (!m || !m.nodes.length) return;
      const r = svg.getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      m.nodes.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + W); y1 = Math.max(y1, n.y + n.h); });
      const pad = 40, k = Math.min(1.2, Math.min((r.width - pad * 2) / (x1 - x0 || 1), (r.height - pad * 2) / (y1 - y0 || 1)));
      view.k = Math.max(0.12, k);
      view.x = (r.width - (x1 - x0) * view.k) / 2 - x0 * view.k; view.y = (r.height - (y1 - y0) * view.k) / 2 - y0 * view.k;
      if (minK && view.k < minK) {
        view.k = minK;
        view.x = pad - x0 * view.k;
        view.y = Math.max(pad + 50 - y0 * view.k, (r.height - (y1 - y0) * view.k) / 2 - y0 * view.k);
      }
      apply();
    }
    function draw(plan, data, pos) {
      positions = Object.assign({}, pos || {});
      m = model(plan, data); m.data = data;
      layout(m);
      // boxes the person moved before stay where they put them
      m.nodes.forEach((n) => { const p = positions[n.key]; if (p) { n.x = p[0]; n.y = p[1]; } });
      drawEdges(); drawNodes();
      return m;
    }
    function tidy() { positions = {}; if (opts.onMoved) opts.onMoved(positions); layout(m); m.nodes.forEach(moveNode); fit(0.55); }
    const zoomBy = (f) => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
    return { draw, fit, tidy, zoomBy, svg, get model() { return m; } };
  }

  root.AceGraph = { create, model, layout, carrier, machinesText, fmt, W, HEAD, ROW };
})(typeof self !== "undefined" ? self : this);
