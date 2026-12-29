// ACE factory modeler: the calculator behind the board (no page code here, so tests can run it in node).
//
// A model is what the person built on the board:
//   nodes: [{ id, type, recipe?, item?, limit?, clock? }]
//     type "recipe"  a machine running one recipe          value = machines (at 100 % clock)
//          "miner"   a raw resource coming in               value = parts a minute
//          "sink"    AWESOME Sink, eats anything            value = parts a minute
//          "out"     Output: leaves the build (storage, a train, another line), value = parts a minute
//          "split"   splitter/merger for one item           value = parts a minute through it
//          "prio"    priority splitter/merger, 2 in 2 out   value = parts a minute; port 0 (top) is served first
//   edges: [{ id, from: nodeId, fp: output port index, to: nodeId, tp: input port index }]
//   limit: text the person typed ("2", "1.5", "6/5", "1 1/5"); empty = no limit
//   sloops: Somersloops in a machine (0 up to its slots, see SLOOPS); each one adds the same share of extra output
//
// How the flow works (same rules as the game):
//   * every belt carries what flows through it; a connected port's belts must carry exactly what the machine
//     makes or uses there (an output nobody takes backs the machine up)
//   * an input with no belt gets nothing, so that machine stands still
//   * an output with no belt leaves the build (it's one of the build's products)
//   * a port with several belts splits or merges by itself
//
// Calculators:
//   "full"    like basic, and splitters/mergers share evenly unless one side backs up (priority ones fill the top first)
//   "basic"   typed numbers are LIMITS; the calculator runs everything as hard as the limits allow.
//             A machine nothing limits shows blank (it could be any number).
//   "manual"  typed numbers are EXACT targets, like a spreadsheet; the rest is worked out from them.
//             Values the targets don't pin down show "?"; targets that can't all be true are bent as little as possible.
//   "none"    nothing is calculated.
//
// AceModelCalc.calc(model, data) -> { values: { nodeId: number | null (blank) | "?" }, flows: { edgeId: number | null },
//                                     status, note }
(function (root) {
  "use strict";
  const LP = root.AceLP || (typeof require !== "undefined" ? require("./lp.js") : null);
  const CAP = 1e7;          // "unlimited" stand-in: anything that reaches near this had nothing holding it back
  const BLANK = 1e6;

  // "1 1/5" -> 1.2, "6/5" -> 1.2, "1.2" -> 1.2, "" -> null, junk -> NaN
  function parseAmount(text) {
    const s = String(text == null ? "" : text).trim();
    if (!s) return null;
    const m = s.match(/^(\d+(?:\.\d+)?)?\s*(?:(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?))?$/);
    if (!m || (!m[1] && !m[2])) return NaN;
    let v = m[1] ? parseFloat(m[1]) : 0;
    if (m[2]) { const d = parseFloat(m[3]); if (!d) return NaN; v += parseFloat(m[2]) / d; }
    return v;
  }

  // 1.2 -> "6/5", 2.3333333 -> "7/3" (best fraction with a small bottom number), for the exact-value tooltip
  function fraction(v) {
    if (v == null || !isFinite(v)) return "";
    const neg = v < 0; v = Math.abs(v);
    let h1 = 1, h0 = 0, k1 = 0, k0 = 1, x = v;
    for (let i = 0; i < 30; i++) {
      const a = Math.floor(x);
      [h1, h0] = [a * h1 + h0, h1]; [k1, k0] = [a * k1 + k0, k1];
      if (Math.abs(v - h1 / k1) < 1e-9 * Math.max(1, v) || k1 > 100000) break;
      x = 1 / (x - a);
    }
    const whole = Math.floor(h1 / k1), rest = h1 - whole * k1;
    const s = k1 === 1 ? String(h1) : whole ? `${whole} ${rest}/${k1}` : `${h1}/${k1}`;
    return (neg ? "-" : "") + s;
  }

  // Somersloop slots per machine (production amplification, game 1.0). A full machine makes twice as much from the
  // same inputs and uses 4 times the power: output x (1 + filled / slots), power x (1 + filled / slots)^2.
  // Packagers, miners, extractors and power plants can't take Somersloops.
  const SLOOPS = { SmelterMk1: 1, ConstructorMk1: 1, AssemblerMk1: 2, FoundryMk1: 2, OilRefinery: 2, Converter: 2,
    ManufacturerMk1: 4, Blender: 4, HadronCollider: 4, QuantumEncoder: 4 };
  // how much a node's output is multiplied by its Somersloops (1 = none)
  function boost(node, data) {
    if (node.type !== "recipe" || !node.sloops) return 1;
    const r = data.recipes[node.recipe], slots = r ? SLOOPS[r.b] || 0 : 0;
    return slots ? 1 + Math.min(slots, node.sloops) / slots : 1;
  }
  // a machine's power at a clock speed (1 = 100 %) with its Somersloops, in MW per machine:
  // the game's curve is clock^1.321929, and amplification multiplies power by (1 + filled / slots)^2
  function machinePower(node, data, clock) {
    const r = data.recipes[node.recipe]; if (!r) return 0;
    const b = data.buildings[r.b] || [r.b, 0], base = r.mw != null ? r.mw : b[1];
    return base * Math.pow(clock, 1.321929) * Math.pow(boost(node, data), 2);
  }
  // ---------------- what gets a raw resource out of the ground ----------------
  // An input tile on a raw resource is worked by extractors: Miner Mk.1/2/3 on ore nodes (60/120/240 a minute on a
  // normal node, 5/15/45 MW), Water Extractors (120 m³, 20 MW), Oil Extractors (120 m³ on a normal node, 40 MW) and,
  // for Nitrogen Gas, Resource Well satellites (60 m³ on a normal one) run by 150 MW Pressurizers, up to 8 satellites
  // each. Impure nodes give half, pure ones double. Numbers from the game data (SatisfactoryTools, MIT).
  const PURITY = { impure: 0.5, normal: 1, pure: 2 };
  const MINER = { 1: [60, 5], 2: [120, 15], 3: [240, 45] };
  function extractor(node, data) {
    if (node.type !== "miner" || node.have || !node.item || !data.resources || data.resources[node.item] == null) return null;
    const it = node.item, pur = PURITY[node.purity] || 1;
    if (it === "Water") return { key: "WaterPump", name: "Water Extractor", each: 120, mw: 20, purity: false, mk: false };
    if (it === "LiquidOil") return { key: "OilPump", name: "Oil Extractor", each: 120 * pur, mw: 40, purity: true, mk: false };
    if (it === "NitrogenGas") return { key: "OilPump", name: "Well satellite", each: 60 * pur, mw: 150, perPressurizer: 8, purity: true, mk: false };
    const mk = MINER[node.mk] ? node.mk : 2;
    return { key: "Miner", name: "Miner Mk." + mk, each: MINER[mk][0] * pur, mw: MINER[mk][1], purity: true, mk: true };
  }
  // how many extractors a rate needs at the tile's clock speed, and the MW they draw
  function extractorUse(node, data, rate) {
    const x = extractor(node, data); if (!x || !(rate > 0)) return null;
    // built like machines: whole extractors sharing the work at one clock speed
    const c = (node.clock || 100) / 100, count = rate / (x.each * c), whole = Math.ceil(count - 1e-6) || 1;
    const curve = Math.pow(c * count / whole, 1.321929);
    const power = x.perPressurizer ? Math.ceil(count / x.perPressurizer - 1e-9) * x.mw * Math.pow(c, 1.321929) : whole * x.mw * curve;
    return Object.assign({ count, power }, x);
  }
  // Power Shards a machine needs for a clock speed: one per 50 % above 100 % (three at most, for 250 %)
  const shards = (clockPct) => Math.max(0, Math.min(3, Math.ceil((clockPct - 100 - 1e-6) / 50)));

  // the ports a node has, and how many parts a minute flow through each port per unit of the node's value
  function ports(node, data) {
    if (node.type === "recipe") {
      const r = data.recipes[node.recipe];
      if (!r) return { ins: [], outs: [] };
      const f = 60 / r.t, more = boost(node, data);
      return { ins: r.i.map(([item, n]) => ({ item, k: n * f })), outs: r.p.map(([item, n]) => ({ item, k: n * f * more })) };
    }
    const it = node.item || null;
    if (node.type === "miner") return { ins: [], outs: [{ item: it, k: 1 }] };
    if (node.type === "sink" || node.type === "out") return { ins: [{ item: it, k: 1 }], outs: [] };
    if (node.type === "split") return { ins: [{ item: it, k: 1 }], outs: [{ item: it, k: 1 }] };
    if (node.type === "prio") return { ins: [{ item: it, k: 1, group: true }, { item: it, k: 1, group: true }], outs: [{ item: it, k: 1, group: true }, { item: it, k: 1, group: true }] };
    return { ins: [], outs: [] };
  }

  function calc(model, data, calculator) {
    const mode = calculator || "basic";
    const nodes = model.nodes, edges = model.edges.filter((e) => nodes.some((n) => n.id === e.from) && nodes.some((n) => n.id === e.to));
    const out = { values: {}, flows: {}, status: "ok", note: "" };
    if (mode === "none" || !nodes.length) { nodes.forEach((n) => (out.values[n.id] = null)); return out; }

    // variables: one per node (its value), one per belt (its flow)
    const nIdx = {}; nodes.forEach((n, i) => (nIdx[n.id] = i));
    const N = nodes.length, E = edges.length;
    const P = nodes.map((n) => ports(n, data));
    const limits = nodes.map((n) => parseAmount(n.limit));
    const rows = [];
    // belts on each port
    const outsOf = {}, insOf = {};
    edges.forEach((e, j) => { (outsOf[e.from + ":" + e.fp] = outsOf[e.from + ":" + e.fp] || []).push(j); (insOf[e.to + ":" + e.tp] = insOf[e.to + ":" + e.tp] || []).push(j); });
    nodes.forEach((n, i) => {
      const p = P[i];
      if (n.type === "prio") {
        // priority splitter/merger: everything in comes out; each side's belts share the node's value
        const ins = [...(insOf[n.id + ":0"] || []), ...(insOf[n.id + ":1"] || [])];
        const outs = [...(outsOf[n.id + ":0"] || []), ...(outsOf[n.id + ":1"] || [])];
        const a = { [i]: -1 }; ins.forEach((j) => (a[N + j] = (a[N + j] || 0) + 1)); rows.push({ a, op: "=", b: 0 });
        if (outs.length) { const b = { [i]: -1 }; outs.forEach((j) => (b[N + j] = (b[N + j] || 0) + 1)); rows.push({ a: b, op: "=", b: 0 }); }
        return;
      }
      p.ins.forEach((port, k) => {
        const list = insOf[n.id + ":" + k] || [];
        const a = { [i]: -port.k }; list.forEach((j) => (a[N + j] = (a[N + j] || 0) + 1));
        rows.push({ a, op: "=", b: 0 });                   // no belts: the machine gets nothing and can't run
      });
      p.outs.forEach((port, k) => {
        const list = outsOf[n.id + ":" + k] || [];
        if (!list.length) return;                          // loose output: leaves the build freely
        const a = { [i]: -port.k }; list.forEach((j) => (a[N + j] = (a[N + j] || 0) + 1));
        rows.push({ a, op: "=", b: 0 });
      });
    });
    // tp[i] = parts a minute through node i's busiest port per unit of its value, so "how hard a node runs"
    // is always measured in parts a minute (a machine's value is machines, a miner's is already parts a minute)
    const tp = nodes.map((n, i) => Math.max(1, ...[...P[i].ins, ...P[i].outs].map((p) => p.k)));
    // the "unlimited" cap, in parts a minute through the node
    for (let i = 0; i < N; i++) rows.push({ a: { [i]: 1 }, op: "<=", b: CAP / tp[i] });
    const isBlank = (i, v) => v * tp[i] > BLANK;
    // priority: a tiny bonus for belts on the top ports so they fill first
    const prioBonus = (j) => {
      const e = edges[j], a = nodes[nIdx[e.from]], b = nodes[nIdx[e.to]];
      return (a.type === "prio" && e.fp === 0 ? 1e-3 : 0) + (b.type === "prio" && e.tp === 0 ? 1e-3 : 0);
    };

    if (mode === "basic" || mode === "full") {
      limits.forEach((L, i) => { if (L != null && !isNaN(L)) rows.push({ a: { [i]: 1 }, op: "<=", b: Math.max(0, L) }); });
      const cost = [];
      for (let i = 0; i < N; i++) cost[i] = -tp[i];
      for (let j = 0; j < E; j++) cost[N + j] = -prioBonus(j) - 1e-7;
      // "full": splitters and mergers like to share evenly, as in the game. For every port with several belts,
      // an extra number d >= |belt A - belt B| costs a little, so belts end up equal unless one side backs up.
      // (Priority splitters/mergers skip this: they fill the top first.)
      let n = N + E;
      if (mode === "full") {
        const groups = [];
        for (const k in outsOf) if (outsOf[k].length > 1 && nodes[nIdx[edges[outsOf[k][0]].from]].type !== "prio") groups.push(outsOf[k]);
        for (const k in insOf) if (insOf[k].length > 1 && nodes[nIdx[edges[insOf[k][0]].to]].type !== "prio") groups.push(insOf[k]);
        for (const g of groups) for (let q = 1; q < g.length; q++) {
          const d = n++, a = N + g[0], b = N + g[q];
          cost[d] = 1e-4;
          rows.push({ a: { [d]: 1, [a]: -1, [b]: 1 }, op: ">=", b: 0 }, { a: { [d]: 1, [a]: 1, [b]: -1 }, op: ">=", b: 0 });
        }
      }
      for (let j = 0; j < n; j++) cost[j] = cost[j] || 0;
      const s = LP.solve({ n, cost, rows });
      if (s.status !== "optimal") { out.status = s.status; nodes.forEach((n) => (out.values[n.id] = "?")); return out; }
      nodes.forEach((nd, i) => (out.values[nd.id] = isBlank(i, s.x[i]) ? null : clean(s.x[i])));
      edges.forEach((e, j) => (out.flows[e.id] = s.x[N + j] > BLANK ? null : clean(s.x[N + j])));
      if (nodes.some((n) => out.values[n.id] === null)) out.note = "Blank = nothing limits that machine. Type a limit on a miner or a machine.";
      return out;
    }

    // manual: typed numbers are targets. First bend them as little as possible so they fit together,
    // then for every other node see whether the targets pin it down (lowest possible = highest possible).
    const typed = []; limits.forEach((L, i) => { if (L != null && !isNaN(L)) typed.push(i); });
    if (!typed.length) { nodes.forEach((n) => (out.values[n.id] = "?")); out.note = "Type a number on at least one machine."; return out; }
    const nv = N + E + typed.length * 2;
    const r1 = rows.slice();
    typed.forEach((i, t) => r1.push({ a: { [i]: 1, [N + E + 2 * t]: 1, [N + E + 2 * t + 1]: -1 }, op: "=", b: limits[i] }));
    const c1 = new Array(nv).fill(0);
    typed.forEach((i, t) => { c1[N + E + 2 * t] = tp[i]; c1[N + E + 2 * t + 1] = tp[i]; });
    const s1 = LP.solve({ n: nv, cost: c1, rows: r1 });
    if (s1.status !== "optimal") { out.status = s1.status; nodes.forEach((n) => (out.values[n.id] = "?")); return out; }
    const bent = typed.filter((i, t) => s1.x[N + E + 2 * t] + s1.x[N + E + 2 * t + 1] > 1e-6);
    if (bent.length) out.note = `${bent.length} number${bent.length > 1 ? "s" : ""} couldn't all be true together, so the closest fit is shown.`;
    // fix the targets where the first pass put them
    const r2 = rows.slice();
    typed.forEach((i) => r2.push({ a: { [i]: 1 }, op: "=", b: s1.x[i] }));
    const range = (idx) => {
      const lo = LP.solve({ n: N + E, cost: unit(N + E, idx, 1), rows: r2 });
      const hi = LP.solve({ n: N + E, cost: unit(N + E, idx, -1), rows: r2 });
      if (lo.status !== "optimal" || hi.status !== "optimal") return null;
      const a = lo.x[idx], b = hi.x[idx];
      return b - a < 1e-5 * (1 + Math.abs(a)) ? clean(a) : (idx < N ? isBlank(idx, b) : b > BLANK) ? null : "?";
    };
    nodes.forEach((n, i) => (out.values[n.id] = typed.includes(i) ? clean(s1.x[i]) : range(i)));
    edges.forEach((e, j) => { const v = range(N + j); out.flows[e.id] = typeof v === "number" ? v : null; });
    return out;
  }
  const unit = (n, i, v) => { const c = new Array(n).fill(0); c[i] = v; return c; };
  // the solver loosens each row by ~1e-7 to avoid going round in circles; round that dust away
  const clean = (v) => (Math.abs(v) < 1e-4 ? 0 : Math.round(v * 1e4) / 1e4);

  const api = { calc, ports, parseAmount, fraction, boost, machinePower, shards, SLOOPS, extractor, extractorUse, PURITY };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceModelCalc = api;
})(typeof self !== "undefined" ? self : this);
