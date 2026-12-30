// Tidy: lays a factory board out neatly, raw resources on the left and products on the right, with as few belt
// crossings as it can find. Used by the board's "Tidy" button and when a plan is put on the board.
//
//   AceTidy.layout(nodes, edges, geom, opts) -> { crossings, before }   (moves the nodes' x / y, sets belts' via)
//     nodes  board tiles { id, type, tag, x, y }      edges  belts { from, fp, to, tp, via }
//     geom   { width(n), height(n), portY(n, side, k) }   portY = a port's height inside its tile ("in" / "out", k-th)
//     opts   { gapX, gapY, grid }
//   AceTidy.crossings(nodes, edges, geom) -> how many pairs of belts cross between neighbouring columns (for tests)
//
// It's the standard way to draw flow charts (Sugiyama's layered layout, the one dagre and ELK use):
//   1. columns: every tile goes one column right of the furthest thing feeding it (loops like recycled rubber are
//      cut first, so they don't push each other right forever). Inputs stay in the first column, wanted outputs in
//      the last, leftovers and sinks right after whatever fills them.
//   2. a belt that skips columns gets invisible stand-ins in the columns it passes, so the ordering keeps a lane free
//      for it; the belt is then bent through that lane (its "via" point) instead of running under tiles.
//   3. order inside each column: sweep left-right and right-left, putting each tile at the average height of the
//      ports it connects to; the order with the fewest crossings wins.
//   4. heights: each tile wants to sit level with what it connects to; tiles in a column can't overlap, so that's an
//      isotonic regression (pool-adjacent-violators), done a few times back and forth.
(function (root) {
  "use strict";

  function layout(nodes, edges, geom, opts) {
    opts = opts || {};
    const gapX = opts.gapX || 150, gapY = opts.gapY || 40, grid = opts.grid || 0;
    if (!nodes.length) return { crossings: 0, before: 0 };
    const before = crossings(nodes, edges, geom);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const live = edges.filter((e) => byId.has(e.from) && byId.has(e.to) && e.from !== e.to);

    // ---- 1. cut loops: a depth-first walk; a belt back to a tile still on the walk is a loop's back belt ----
    const outs = new Map(nodes.map((n) => [n.id, []]));
    live.forEach((e) => outs.get(e.from).push(e));
    const back = new Set(), state = new Map();
    // start from inputs first, then the rest in board order, so the "forward" direction follows the factory's flow
    const starts = [...nodes].sort((a, b) => (a.type === "miner" ? 0 : 1) - (b.type === "miner" ? 0 : 1) || a.x - b.x || a.y - b.y);
    for (const s of starts) {
      if (state.has(s.id)) continue;
      const stack = [[s.id, 0]]; state.set(s.id, 1);
      while (stack.length) {
        const top = stack[stack.length - 1], list = outs.get(top[0]);
        if (top[1] >= list.length) { state.set(top[0], 2); stack.pop(); continue; }
        const e = list[top[1]++], st = state.get(e.to);
        if (st === 1) back.add(e);
        else if (!st) { state.set(e.to, 1); stack.push([e.to, 0]); }
      }
    }
    const fwd = live.filter((e) => !back.has(e));

    // ---- columns: longest path from the inputs ----
    const preds = new Map(nodes.map((n) => [n.id, []])), succs = new Map(nodes.map((n) => [n.id, []]));
    fwd.forEach((e) => { preds.get(e.to).push(e.from); succs.get(e.from).push(e.to); });
    // walked in topological order (no loops are left), so a long chain doesn't need deep recursion
    const col = new Map(nodes.map((n) => [n.id, 0]));
    const indeg = new Map(nodes.map((n) => [n.id, preds.get(n.id).length])), queue = nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id);
    for (let qi = 0; qi < queue.length; qi++) {
      const id = queue[qi];
      for (const s of succs.get(id)) { col.set(s, Math.max(col.get(s), col.get(id) + 1)); indeg.set(s, indeg.get(s) - 1); if (!indeg.get(s)) queue.push(s); }
    }
    // tiles nothing feeds (other than inputs) slide right to just before the first thing they feed, so a lone
    // splitter or a machine with no inputs doesn't sit miles away from its line
    for (let pass = 0; pass < 3; pass++) for (const n of nodes) {
      if (n.type === "miner" || preds.get(n.id).length || !succs.get(n.id).length) continue;
      col.set(n.id, Math.max(col.get(n.id), Math.min(...succs.get(n.id).map((s) => col.get(s))) - 1));
    }
    let last = 0;
    nodes.forEach((n) => { if (!(n.type === "out" && n.tag !== "spare")) last = Math.max(last, col.get(n.id)); });
    // wanted outputs line up in the last column; leftovers and sinks stay beside what fills them
    nodes.forEach((n) => { if (n.type === "out" && n.tag !== "spare" && preds.get(n.id).length) col.set(n.id, Math.max(col.get(n.id), last + 1)); });

    // ---- 2. stand-ins for belts that skip columns ----
    // a column entry is a tile or a stand-in { dummy: true, e, h }
    const cols = [];
    const put = (c, v) => (cols[c] = cols[c] || []).push(v);
    nodes.forEach((n) => put(col.get(n.id), { n, id: n.id }));
    const chains = [];                               // per long belt, its stand-ins in column order
    const segs = [];                                  // every belt piece between neighbouring columns: [a, aSide, b]
    const slot = new Map();                           // tile id -> its column entry
    cols.forEach((list) => list && list.forEach((v) => slot.set(v.id, v)));
    for (const e of fwd) {
      const a = slot.get(e.from), b = slot.get(e.to), ca = col.get(e.from), cb = col.get(e.to);
      if (cb <= ca) continue;                          // same column (rare): drawn as it is
      let prev = { v: a, k: e.fp, side: "out" };
      const chain = [];
      for (let c = ca + 1; c < cb; c++) {
        const d = { dummy: true, id: "d" + chains.length + "_" + c, e, h: 24 };
        put(c, d); chain.push(d);
        segs.push([prev, { v: d, k: 0, side: "in" }]); prev = { v: d, k: 0, side: "out" };
      }
      segs.push([prev, { v: b, k: e.tp, side: "in" }]);
      if (chain.length) chains.push({ e, chain });
    }
    for (let c = 0; c < cols.length; c++) cols[c] = cols[c] || [];

    // where a port sits inside its column entry (stand-ins have one lane in the middle)
    const hOf = (v) => (v.dummy ? v.h : geom.height(v.n));
    const portOff = (end) => (end.v.dummy ? end.v.h / 2 : geom.portY(end.v.n, end.side, end.k));
    // neighbours of each entry: on its left and on its right, with the port offsets of both ends
    const left = new Map(), right = new Map();
    cols.forEach((list) => list.forEach((v) => { left.set(v, []); right.set(v, []); }));
    for (const [a, b] of segs) { right.get(a.v).push({ v: b.v, mine: portOff(a), theirs: portOff(b) }); left.get(b.v).push({ v: a.v, mine: portOff(b), theirs: portOff(a) }); }

    // ---- 3. order inside each column ----
    // start from where the tiles are now (top to bottom), so a hand-made order is kept when it's already good
    cols.forEach((list) => list.sort((p, q) => (p.n ? p.n.y : 0) - (q.n ? q.n.y : 0)));
    const stackY = (list) => { let y = 0; for (const v of list) { v.y = y; y += hOf(v) + gapY; } };
    cols.forEach(stackY);
    // crossings between column c and column c + 1: two belts cross when their ends come in opposite orders
    const between = (c) => {
      if (c < 0 || c + 1 >= cols.length) return 0;
      const ps = [];
      for (const v of cols[c]) for (const r of right.get(v)) ps.push([v.y + r.mine, r.v.y + r.theirs]);
      let x = 0;
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++)
        if ((ps[i][0] - ps[j][0]) * (ps[i][1] - ps[j][1]) < 0) x++;
      return x;
    };
    const count = () => { let x = 0; for (let c = 0; c + 1 < cols.length; c++) x += between(c); return x; };
    // after the sweeps: swap neighbours in a column whenever that alone removes crossings (the "transpose" step)
    function transpose() {
      for (let round = 0, better = true; better && round < 8; round++) {
        better = false;
        for (let c = 0; c < cols.length; c++) {
          const list = cols[c];
          for (let i = 0; i + 1 < list.length; i++) {
            const was = between(c - 1) + between(c);
            [list[i], list[i + 1]] = [list[i + 1], list[i]]; stackY(list);
            if (between(c - 1) + between(c) < was) better = true;
            else { [list[i], list[i + 1]] = [list[i + 1], list[i]]; stackY(list); }
          }
        }
      }
    }
    let best = count(), bestOrder = cols.map((l) => l.slice());
    for (let pass = 0; pass < 24 && best > 0; pass++) {
      const down = pass % 2 === 0;
      const seq = down ? cols.map((_, i) => i) : cols.map((_, i) => cols.length - 1 - i);
      for (const c of seq) {
        const list = cols[c];
        for (const v of list) {
          const nb = (down ? left : right).get(v);
          // the average height of the ports this entry connects to, less where its own port sits
          v.bc = nb.length ? nb.reduce((s, r) => s + r.v.y + r.theirs - r.mine, 0) / nb.length + hOf(v) / 2 : v.y + hOf(v) / 2;
        }
        list.sort((p, q) => p.bc - q.bc);
        stackY(list);
      }
      const x = count();
      if (x < best) { best = x; bestOrder = cols.map((l) => l.slice()); }
    }
    bestOrder.forEach((l, c) => { cols[c] = l; stackY(l); });
    if (best > 0) transpose();

    // ---- 4. heights: each entry level with its neighbours, no overlaps, order kept ----
    // pool-adjacent-violators: the closest heights to the wished ones that keep the column in order and apart
    function settle(list, wish) {
      const off = []; let o = 0;
      for (const v of list) { off.push(o); o += hOf(v) + gapY; }
      const blocks = [];
      list.forEach((v, i) => {
        blocks.push({ sum: wish[i] - off[i], n: 1 });
        while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
          const b = blocks.pop(); blocks[blocks.length - 1].sum += b.sum; blocks[blocks.length - 1].n += b.n;
        }
      });
      let i = 0;
      for (const b of blocks) { const z = b.sum / b.n; for (let k = 0; k < b.n; k++, i++) list[i].y = z + off[i]; }
    }
    // centre every column on 0 first, so a short column doesn't hang off the top
    cols.forEach((l) => { const tot = l.reduce((s, v) => s + hOf(v) + gapY, -gapY); l.forEach((v) => (v.y -= tot / 2)); });
    for (let pass = 0; pass < 10; pass++) {
      const down = pass % 2 === 0;
      const seq = down ? cols.map((_, i) => i) : cols.map((_, i) => cols.length - 1 - i);
      for (const c of seq) {
        const list = cols[c];
        const wish = list.map((v) => {
          // late passes listen to both sides, so a tile ends between what feeds it and what it feeds
          const nb = pass >= 6 ? left.get(v).concat(right.get(v)) : (down ? left : right).get(v);
          return nb.length ? nb.reduce((s, r) => s + r.v.y + r.theirs - r.mine, 0) / nb.length : v.y;
        });
        settle(list, wish);
      }
    }

    // ---- place the tiles: columns as wide as their widest tile ----
    let x = 0, minY = Infinity;
    const colX = [];
    cols.forEach((l) => { colX.push(x); x += Math.max(0, ...l.map((v) => (v.dummy ? 40 : geom.width(v.n)))) + gapX; });
    cols.forEach((l) => l.forEach((v) => { minY = Math.min(minY, v.y); }));
    const sn = (v) => (grid ? Math.round(v / grid) * grid : Math.round(v));
    cols.forEach((l, c) => l.forEach((v) => {
      v.y -= minY;
      if (v.dummy) return;
      // a narrow tile sits in the middle of a wide column, so its belts don't have to cross the gap twice
      const w = Math.max(...l.filter((q) => !q.dummy).map((q) => geom.width(q.n)));
      v.n.x = sn(colX[c] + (w - geom.width(v.n)) / 2); v.n.y = sn(v.y);
    }));
    // belts: old bends are dropped; a belt that skips columns bends through the lane kept for it (its middle stand-in)
    live.forEach((e) => { delete e.via; });
    for (const { e, chain } of chains) {
      const d = chain[Math.floor(chain.length / 2)], c = cols.findIndex((l) => l.includes(d));
      e.via = { x: Math.round(colX[c] + 20), y: Math.round(d.y + d.h / 2) };
    }
    return { crossings: crossings(nodes, edges, geom), before };
  }

  // belts that cross between neighbouring columns, counted from where the tiles are now (columns = tiles whose
  // left edges are within half a tile of each other)
  function crossings(nodes, edges, geom) {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const seg = [];
    for (const e of edges) {
      const a = byId.get(e.from), b = byId.get(e.to); if (!a || !b) continue;
      const p = { x: a.x + geom.width(a), y: a.y + geom.portY(a, "out", e.fp) }, q = { x: b.x, y: b.y + geom.portY(b, "in", e.tp) };
      if (e.via) { seg.push([p, e.via], [e.via, q]); } else seg.push([p, q]);
    }
    // straight-line crossings between every pair of belt pieces (belts that share an end don't count)
    const cross = (s, t) => {
      const [a, b] = s, [c, d] = t;
      const same = (u, v) => Math.abs(u.x - v.x) < 0.5 && Math.abs(u.y - v.y) < 0.5;
      if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false;
      const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
      return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
    };
    let x = 0;
    for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) if (cross(seg[i], seg[j])) x++;
    return x;
  }

  const api = { layout, crossings };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceTidy = api;
})(typeof self !== "undefined" ? self : this);
