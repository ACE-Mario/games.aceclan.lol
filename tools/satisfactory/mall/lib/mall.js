// mall.js: turns a mall spec (what to make, how many machines) into a working factory layout.
//
// THE LAYOUT (seen from above, one floor; every floor is the same and they stack up):
//
//   outer wall | bus lines | feeders | machines ->| collector | shop boxes |  ATRIUM (open void)  | mirror of the west side
//   (plug-ins)   (run along the street)             (mergers)   (storage)     lifts stand in here
//
// * The street (the atrium) runs along +y. Each side has a row of machine GROUPS; a group = every machine
//   making one item. Their outputs merge into one collector that fills that item's SHOP (a storage box
//   facing the atrium, with a glowing name sign), so you can grab any part while walking down the street.
// * Each shop's output goes out into the atrium, where lifts carry it up to the floor(s) and side(s) that
//   use it. Up high it crosses over the machines ("crossover") and drops onto a BUS LINE behind them.
//   Bus lines run along the street at one height; each line has a splitter behind every machine that
//   uses it, and a lift takes the item down to that machine's input. Items only ever flow up a floor or
//   stay on the same floor, so groups are placed in recipe order (raw inputs first, final parts last).
// * Raw inputs are shops too, fed by a belt that sticks out of the outer wall: that belt end is where you
//   plug your own belt in (it has a sign saying what goes in and how much per minute).
// * Nothing ever crosses at the same height: bus lines are at BUS height, same-side crossovers at CROSS,
//   cross-the-street crossovers at CROSS2, feeders at the floor. See reserve() for the one shared space,
//   the atrium, where lifts get their own spot along the street.
//
// Units: cm. West side x < 0 (sign -1), east side x > 0 (sign +1).
'use strict';
const path = require('path');
const fs = require('fs');
const G = require('./geo');
const { Blueprint, PORTS } = require('./sbp');
const { Parts, V, sub, len } = require('./parts');

const RECIPES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'recipes.json')));

// Size of each machine: w = across its flow, l = along its flow, h = height (cm). From the game's wiki
// dimensions, rounded up a little so machines never touch.
const MACHINE = {
  Build_SmelterMk1_C: { w: 600, l: 900, h: 900 },
  Build_ConstructorMk1_C: { w: 800, l: 1000, h: 800 },
  Build_AssemblerMk1_C: { w: 1000, l: 1500, h: 1100 },
  Build_FoundryMk1_C: { w: 1000, l: 900, h: 900 },
  Build_ManufacturerMk1_C: { w: 1800, l: 2000, h: 1200 },
  Build_OilRefinery_C: { w: 1000, l: 2000, h: 3100 },
  Build_Blender_C: { w: 1800, l: 1600, h: 1500 },
  Build_Packager_C: { w: 800, l: 800, h: 1200 },
  Build_HadronCollider_C: { w: 3800, l: 2400, h: 3200 },
  Build_Converter_C: { w: 1600, l: 1600, h: 1700 },
  Build_QuantumEncoder_C: { w: 2200, l: 4800, h: 2700 },
};
const BELT_SPEED = { 1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200 };

// Fixed distances from the middle of the street (|x|, cm). See the drawing at the top.
const X = {
  slabEdge: 1200,   // floors stop here; the atrium is open between the two slab edges
  liftCol: 1000,    // where the lifts stand in the atrium
  chain: 1100,      // splitter chain in the atrium when one shop feeds several lifts
  shop: 1700,       // storage box centre (box input at 2100, output at 1300)
  collector: 2400,  // merger line
  machineOut: 2800, // every machine's output port lines up here
};
const GAP = 200;     // space between machines in a group (power poles, walking)
const SLOT = 500;    // distance between bus lines

function machineInfo(cls) {
  const m = MACHINE[cls];
  if (!m) throw new Error('no size for ' + cls + ' (add it to MACHINE in lib/mall.js)');
  const ports = PORTS[cls];
  const ins = Object.entries(ports).filter(([, p]) => p.io === 'in').map(([n, p]) => ({ n, ...p }));
  const outs = Object.entries(ports).filter(([, p]) => p.io === 'out').map(([n, p]) => ({ n, ...p }));
  const flow = Math.sign(outs[0].p[1] - ins[0].p[1]); // +1: items go along local +y
  const power = Object.entries(ports).find(([, p]) => p.kind === 'power');
  return { ...m, cls, ins, outs, flow, power: power && { n: power[0], ...power[1] } };
}

/**
 * Plan + build. spec: see specs/README.md. variant: 'standard' | 'alt'.
 * Returns { bp, report } (bp is a Blueprint ready to write).
 */
function buildMall(spec, variant, style) {
  const bp = new Blueprint();
  const parts = new Parts(bp, spec.tiers || { belt: 'Mk4', lift: 'Mk4', pipe: 'Mk2' });
  const report = { warnings: [], shops: [], inputs: [], floors: [] };
  const warn = m => report.warnings.push(m);

  // ---- 1. groups in recipe order --------------------------------------------------------------------
  // Anything that makes more than one belt carries is split into several groups ("instances", ids
  // item#1, item#2...), each with its own shop box, lifts and lines, so no belt is ever asked to carry
  // more than it can. Raw inputs get one plug-in per belt's worth.
  const beltMax = BELT_SPEED[tierNum(parts.tiers.belt)];
  const inMax = BELT_SPEED[tierNum(parts.tiers.input || parts.tiers.belt)];
  const groups = [];
  for (const inp of spec.inputs) {
    const n = inp.fluid ? 1 : Math.max(inp.lines || 1, Math.ceil(inp.rate / inMax - 1e-9));
    for (let k = 0; k < n; k++) groups.push({ id: n > 1 ? inp.item + '#' + (k + 1) : inp.item, item: inp.item, name: inp.name, raw: true,
      rate: inp.rate / n, share: 1 / n, fluid: !!inp.fluid, lines: 1 });
  }
  const isFluid = item => !!(RECIPES.items[item] && RECIPES.items[item].form === 'fluid');
  for (const g of spec.groups) {
    const v = g[variant] || (variant === 'alt' ? g.standard : null) || (g.recipe ? g : null);
    if (!v) continue;
    const r = RECIPES.recipes[v.recipe];
    if (!r) throw new Error('unknown recipe ' + v.recipe);
    const per = 60 / r.time * (v.clock || 1);           // recipe runs a minute, per machine
    const main = r.out.find(o => o.item === g.item) || r.out[0];
    const perMachine = main.amount * per;
    // how many instances: the fewest that keep every instance's main output on one belt
    let k = 1;
    if (!isFluid(main.item)) while (k < v.count && Math.ceil(v.count / k) * perMachine > beltMax + 1e-6) k++;
    if (!isFluid(main.item) && perMachine > beltMax + 1e-6) warn(g.name + ': one machine makes more than a belt carries');
    for (let j = 0; j < k; j++) {
      const count = Math.floor(v.count / k) + (j < v.count % k ? 1 : 0);
      groups.push({ id: k > 1 ? g.item + '#' + (j + 1) : g.item, item: g.item, name: g.name || RECIPES.items[g.item].name, recipe: v.recipe, building: v.building,
        count, clock: v.clock || 1, share: count / v.count, shop: g.shop !== false, info: machineInfo(v.building), toShop: (v.toShop || 0) * count / v.count,
        ins: r.in.map(i => ({ item: i.item, rate: i.amount * per * count, perMachine: i.amount * per, fluid: isFluid(i.item) })),
        outs: r.out.map(o => ({ item: o.item, rate: o.amount * per * count, fluid: isFluid(o.item) })) });
    }
  }
  const byId = new Map(groups.map(g => [g.id, g]));
  const byItem = new Map();                 // item -> every group (instance) that makes it
  for (const g of groups) { if (!byItem.has(g.item)) byItem.set(g.item, []); byItem.get(g.item).push(g); }
  for (const g of groups) for (const i of g.ins || []) if (!byItem.has(i.item)) throw new Error(g.name + ' needs ' + i.item + ' but nothing makes it');
  // topological order: a group comes after everything it eats
  const order = [], seen = new Set();
  const visit = g => { if (seen.has(g.id)) return; seen.add(g.id); for (const i of g.ins || []) for (const src of byItem.get(i.item)) visit(src); order.push(g); };
  for (const g of groups) visit(g);

  // ---- 2. floors and sides --------------------------------------------------------------------------
  const maxLen = spec.streetLength || 12000;           // street length per floor before we go up a floor
  const floors = [];
  const newFloor = () => { const f = { i: floors.length, y: { '-1': 0, '1': 0 }, groups: [], hmax: 800 }; floors.push(f); return f; };
  let fl = newFloor();
  const RAWW = 1000; // y-space of a raw input shop
  for (const g of order) {
    if (g.fluid) { warn(g.name + ': fluids are not routed yet, skipped'); g.skip = true; continue; }
    const pitch = g.raw ? RAWW : g.info.w + GAP;
    g.n = g.raw ? 0 : g.count;
    // enough street for its own lift chain too (one lift per consumer floor side, 400 apart, plus the
    // riser), so chains of neighbouring shops on this floor never overlap
    const eaters = groups.filter(c => (c.ins || []).some(i => i.item === g.item && !i.fluid)).length;
    const chainLen = 400 * (Math.ceil(Math.min(eaters * 2, eaters + 4) / byItem.get(g.item).length) + 1) + 500;
    g.width = Math.max(g.raw ? RAWW : g.n * pitch, 900, chainLen);
    g.pitch = pitch;
    let side = fl.y['-1'] <= fl.y['1'] ? -1 : 1;
    if (fl.y[side] + g.width > maxLen && !g.raw) { fl = newFloor(); side = -1; }
    g.floor = fl; g.side = side; g.y0 = fl.y[side]; fl.y[side] += g.width + 200;
    fl.groups.push(g);
    if (!g.raw) fl.hmax = Math.max(fl.hmax, g.info.h);
  }
  // heights
  let z = 0;
  for (const f of floors) {
    f.z = z;
    f.port = z + 100;
    f.bus = z + 600;
    f.cross = z + f.hmax + 300;
    f.cross2 = f.cross + 250;
    f.height = Math.ceil((f.cross2 + 400 - z) / 400) * 400;
    z += f.height;
    f.len = Math.max(f.y['-1'], f.y['1']);
  }
  const streetLen = Math.max(...floors.map(f => f.len));

  // ---- 3. machines, collectors, shops ---------------------------------------------------------------
  const sgn = s => s; // readability
  const toward = s => V(-s, 0, 0);  // unit vector pointing at the street from side s
  const outward = s => V(s, 0, 0);
  const shopOf = new Map();          // item -> { outComp, p, y, floor, side }
  for (const f of floors) for (const g of f.groups) {
    const s = g.side;
    g.yc = g.y0 + g.width / 2;        // shop in the middle of its machines
    g.machines = [];
    if (!g.raw) {
      const info = g.info;
      // yaw that points the machine's flow at the street
      const yaw = (s < 0 ? -90 : 90) * info.flow;
      const outP = info.outs[0].p;   // the main output port, local
      for (let i = 0; i < g.n; i++) {
        const y = g.y0 + (i + 0.5) * g.pitch;
        // place so the (rotated) main output port lands on |x| = machineOut
        const q = G.yawQ(yaw);
        const o = G.rot(q, V(outP[0], outP[1], 0));
        const cx = s * X.machineOut - o.x, cy = y - o.y;
        const h = bp.add(g.building, { at: [cx, cy, f.z], yaw });
        bp.setRecipe(h, g.recipe, g.clock);
        g.machines.push(h);
      }
    }
  }

  // The shop (storage box + the mergers collecting every machine's output into it) is placed once the
  // atrium is planned (step 6), because the box's y decides where its lifts can stand: the box output
  // belt runs straight across the atrium to the first lift, so the shop goes where that path is free.
  function placeShop(g, yc) {
    const s = g.side, f = g.floor;
    g.yc = yc;
    // the shop: a storage box, flow toward the street
    const boxYaw = s < 0 ? -90 : 90;
    const box = bp.add('Build_StorageContainerMk1_C', { at: [s * X.shop, g.yc, f.z], yaw: boxYaw });
    g.box = box;
    const bin = box.port('Input0'), bout = box.port('Output1');
    if (g.raw) {
      // plug-in belt from the outer wall straight to the box (wall position is known once bus lines are counted)
      g.plugIn = bin;
    } else {
      // outputs: solid main output to the collector / box
      const mainOut = g.info.outs.find(o => o.kind === 'belt');
      if (g.n === 1) {
        const mp = g.machines[0].port(mainOut.n);
        // straight to the box if lined up, else a gentle curve
        parts.connect(g.machines[0].name + '.' + mainOut.n, mp.p, mp.d, box.name + '.Input0', bin.p, bin.d);
      } else {
        // final merger in the collector lane at the shop's y, flowing at the street
        const fm = parts.attachment('merger', V(s * X.collector, g.yc, f.port), toward(s));
        const fmOut = fm.port('Output1');
        parts.connect(fm.name + '.Output1', fmOut.p, fmOut.d, box.name + '.Input0', bin.p, bin.d);
        // machines below the shop's y chain upward (+y) into the final merger, above it chain downward
        // (sorted by where the OUTPUT PORT is, since that is where each merger goes; a port that lines up
        // with the shop feeds the final merger straight from behind)
        const py = m => m.port(mainOut.n).p.y;
        const lower = g.machines.filter(m => py(m) < g.yc - 1), upper = g.machines.filter(m => py(m) > g.yc + 1);
        const middle = g.machines.filter(m => Math.abs(py(m) - g.yc) <= 1);
        for (const m of middle) { const mp = m.port(mainOut.n); const bi = fm.port('Input1'); parts.connect(m.name + '.' + mainOut.n, mp.p, mp.d, fm.name + '.Input1', bi.p, bi.d); }
        for (const [list, dir] of [[lower, V(0, 1, 0)], [upper.slice().reverse(), V(0, -1, 0)]]) {
          let prev = null; // { comp, p, d }
          list.sort((a, b) => dir.y * (py(a) - py(b)));
          for (const m of list) {
            const mp = m.port(mainOut.n);
            const mg = parts.attachment('merger', V(s * X.collector, mp.p.y, f.port), dir);
            // side input facing the machine
            const side = parts.nearestPort(mg, ['Input2', 'Input3'], mp.p);
            parts.connect(m.name + '.' + mainOut.n, mp.p, mp.d, mg.name + '.' + side.short, side.p, side.d);
            if (prev) { const bi = mg.port('Input1'); parts.connect(prev.comp, prev.p, prev.d, mg.name + '.Input1', bi.p, bi.d); }
            const o = mg.port('Output1'); prev = { comp: mg.name + '.Output1', p: o.p, d: o.d };
          }
          if (prev) { const fin = parts.nearestPort(fm, ['Input2', 'Input3'], prev.p); parts.connect(prev.comp, prev.p, prev.d, fm.name + '.' + fin.short, fin.p, fin.d); }
        }
      }
      // byproducts (a second solid output) go to a second box right next to the machines' collector...
      for (const o of g.info.outs.filter(o => o !== mainOut && o.kind === 'belt')) warn(g.name + ': second solid output ' + o.n + ' not routed');
      for (const o of g.outs.filter(o => o.fluid)) warn(g.name + ': fluid output ' + o.item + ' not routed');
    }
    shopOf.set(g.id, { g, outComp: box.name + '.Output1', p: bout.p, d: bout.d, floor: f, side: s });
    report.shops.push({ name: g.name, floor: f.i, side: s < 0 ? 'west' : 'east', raw: !!g.raw, machines: g.n, building: g.building, recipe: g.recipe, clock: g.clock });
  }

  // A shop's y must either line up with a machine's output (that machine feeds the final merger from
  // behind) or stay 4 m clear of every output, or a chain merger would sit on top of the final merger.
  function frontOk(g, y) {
    if (g.raw) return true;
    const out = g.info.outs.find(o => o.kind === 'belt');
    if (!out) return true;
    return g.machines.every(m => { const d = Math.abs(m.port(out.n).p.y - y); return d < 1 || d >= 400; });
  }

  // ---- 4. who needs what: one bus line per (item, floor, side) ----------------------------------
  // what an instance makes a minute and still has spare for the lines
  const left = g => (g.raw ? g.rate : (g.outs.find(o => o.item === g.item) || g.outs[0]).rate) - (g.used || 0);
  const lines = new Map(); // key source id|floor|side -> { item, floor, side, taps:[{machine, port, y}] }
  for (const f of floors) for (const g of f.groups) {
    if (g.raw) continue;
    const beltIns = g.info.ins.filter(p => p.kind === 'belt').sort((a, b) => a.n.localeCompare(b.n));
    const solids = g.ins.filter(i => !i.fluid);
    if (solids.length > beltIns.length) throw new Error(g.name + ': more solid inputs than the machine has');
    solids.forEach((ing, k) => {
      // each machine takes this item from the instance with the most left over (see step 1)
      let last = null; // keep a group's machines on one source while it has enough (fewer lines)
      for (const m of g.machines) {
        const srcs = byItem.get(ing.item);
        const src = last && left(last) >= ing.perMachine - 1e-6 ? last : srcs.reduce((a, b) => (left(b) > left(a) ? b : a));
        last = src;
        src.used = (src.used || 0) + ing.perMachine;
        const key = src.id + '|' + f.i + '|' + g.side;
        if (!lines.has(key)) lines.set(key, { item: ing.item, src: src.id, floor: f, side: g.side, taps: [], rate: 0 });
        const L = lines.get(key);
        L.rate += ing.perMachine;
        L.taps.push({ m, port: beltIns[k].n, pp: m.port(beltIns[k].n) });
      }
    });
    for (const ing of g.ins.filter(i => i.fluid)) warn(g.name + ': fluid input ' + ing.item + ' not routed');
  }

  // ---- 5. bus slots per floor side (lines that never overlap along the street share a slot) --------
  for (const f of floors) for (const s of [-1, 1]) {
    const mine = [...lines.values()].filter(L => L.floor === f && L.side === s);
    // the line spans from where its crossover lands (chosen later, inside the source shop's y-range or
    // near it) to its last tap; reserve the full tap range plus the landing spot
    for (const L of mine) {
      const ys = L.taps.map(t => t.pp.p.y);
      L.y0 = Math.min(...ys); L.y1 = Math.max(...ys);
    }
    mine.sort((a, b) => a.y0 - b.y0);
    const slotEnds = [];
    for (const L of mine) {
      // landing y is decided in step 6; give each line its own slot for now (simple and always safe)
      L.slot = slotEnds.length; slotEnds.push(L.y1);
    }
    // deepest machine input on this side decides where slot 0 sits
    let deep = X.machineOut + 600;
    for (const g of f.groups.filter(g => g.side === s && !g.raw)) for (const m of g.machines)
      { deep = Math.max(deep, Math.abs(m.t.translation.x) + MACHINE[m.cls].l / 2);
        for (const pn of m.ports()) { const pp = m.port(pn); if (pp.io === 'in') deep = Math.max(deep, Math.abs(pp.p.x)); } }
    f['deep' + s] = deep;
    f['slots' + s] = mine.length;
    for (const L of mine) L.x = s * (deep + 400 + L.slot * SLOT);
    // outer wall: past the last bus line, snapped to the 8 m foundation grid that starts at the slab edge
    // (lib/arch.js lays the floor in 8 m tiles from X.slabEdge outward and stands the wall on the last edge)
    const need = deep + 400 + Math.max(0, mine.length - 1) * SLOT + 600;
    f['wall' + s] = X.slabEdge + 800 * Math.ceil((need - X.slabEdge) / 800);
  }

  // ---- 6. atrium: lifts from each shop to every line it feeds -------------------------------------
  // A lift in the atrium owns a stretch of street (y) for its height range; crossovers over the street
  // own a y at their height. reserve() finds a free y for a new lift near the one wanted.
  const columns = []; // { side, y0, y1, z0, z1 }
  const crossings = []; // { y, z }
  const clash = (side, y0, y1, z0, z1) =>
    columns.some(c => c.side === side && c.y0 < y1 + 150 && y0 - 150 < c.y1 && c.z0 < z1 && z0 < c.z1) ||
    crossings.some(c => c.y > y0 - 250 && c.y < y1 + 250 && c.z >= z0 && c.z <= z1);
  const lineList = [...lines.values()];
  const bySource = new Map();
  for (const L of lineList) { if (!bySource.has(L.src)) bySource.set(L.src, []); bySource.get(L.src).push(L); }

  // sources in floor order, so the lifts of lower floors (which pass every floor above) are planned first
  const sources = [...bySource].sort((a, b) => byId.get(a[0]).floor.i - byId.get(b[0]).floor.i);
  for (const [item, ls] of sources) {
    const g = byId.get(item), f = g.floor, s = g.side;
    // each target line gets a lift; lifts stand 400 apart along +y starting at the shop
    const n = ls.length;
    const zTop = L => (L.side === s ? L.floor.cross : L.floor.cross2);
    const zHi = Math.max(...ls.map(zTop));
    // The shop's box sits at y = front, and its output belt goes straight across into the atrium there.
    //   one line:  a lift right at the front, up to the crossover height.
    //   more:      a short riser at the front lifts the belt to CHAIN height, then a splitter chain runs
    //              along +y at that height, one lift per line, 400 apart. Nothing but the front itself
    //              sits at the floor's belt height, so other shops' box belts never get blocked.
    const zChain = f.port + 400;
    const liftYs = cand => (n === 1 ? [cand] : ls.map((L, i) => cand + 400 * (i + 1)));
    const reserveFor = cand => (n === 1
      ? [{ side: s, y0: cand, y1: cand, z0: f.port - 50, z1: zHi }]
      : [{ side: s, y0: cand, y1: cand, z0: f.port - 50, z1: zChain + 50 }, { side: s, y0: cand + 400, y1: cand + 400 * n, z0: zChain - 50, z1: zHi }]);
    const fits = cand => {
      if (!frontOk(g, cand)) return false;
      const ys = liftYs(cand);
      if (ls.some((L, i) => L.taps.some(t => Math.abs(t.pp.p.y - ys[i]) < 350))) return false; // landing lift would hit a tap
      if (reserveFor(cand).some(c => clash(s, c.y0, c.y1, c.z0, c.z1))) return false;
      // a line crossing the street passes over the other side's lane at its height
      return !ls.some((L, i) => L.side !== s && (columns.some(k => k.side !== s && k.y0 - 250 < ys[i] && ys[i] < k.y1 + 250 && k.z0 <= zTop(L) && zTop(L) <= k.z1) ||
        crossings.some(k => Math.abs(k.y - ys[i]) < 300 && Math.abs(k.z - zTop(L)) < 100)));
    };
    // the front can be anywhere along the group's own machines (that's where its box goes)
    const mid = g.y0 + g.width / 2, room = Math.max(0, g.width / 2 - 350);
    let front = mid, ok = false;
    for (let d = 0; d <= room && !ok; d += 100) for (const cand of d ? [mid - d, mid + d] : [mid]) if (!ok && fits(cand)) { front = cand; ok = true; }
    if (!ok) warn(g.name + ' (' + item + '): no free spot in the atrium for its lifts, they may overlap others');
    placeShop(g, front);
    const src = shopOf.get(item);
    columns.push(...reserveFor(front));
    const ys = liftYs(front);
    ls.forEach((L, i) => { L.liftY = ys[i]; if (L.side !== s) crossings.push({ y: L.liftY, z: zTop(L) }); });

    // belts: box output -> (riser -> splitter chain) -> lifts
    const street = toward(s);
    const chainX = s * X.chain, liftX = s * X.liftCol;
    if (n === 1) {
      const base = V(liftX, front, f.port);
      const lf = buildLift(ls[0], base, street);
      parts.connect(src.outComp, src.p, src.d, lf.first, base, street);
    } else {
      const rBase = V(chainX, front, f.port);
      const riser = parts.lift(rBase, street, zChain - f.port, V(0, 1, 0));
      parts.connect(src.outComp, src.p, src.d, riser.first, rBase, street);
      let feed = { comp: riser.last, p: riser.top, d: V(0, 1, 0) };
      ls.forEach((L, i) => {
        const ly = L.liftY;
        if (i === n - 1) {
          // last line: the chain bends over into its lift
          const base = V(liftX, ly, zChain);
          const lf = buildLift(L, base, V(0, 1, 0));
          parts.connect(feed.comp, feed.p, feed.d, lf.first, base, V(0, 1, 0));
          return;
        }
        const sp = parts.attachment('splitter', V(chainX, ly, zChain), V(0, 1, 0));
        const si = sp.port('Input1');
        parts.connect(feed.comp, feed.p, feed.d, sp.name + '.Input1', si.p, si.d);
        // the output toward the street feeds this lift; the +y output carries on to the next splitter
        const outs = ['Output1', 'Output2', 'Output3'].map(nm => sp.port(nm));
        const toStreet = outs.reduce((a, b) => (b.d.x * street.x > a.d.x * street.x ? b : a));
        const onward = outs.reduce((a, b) => (b.d.y > a.d.y ? b : a));
        const base = V(liftX, ly, zChain);
        const lf = buildLift(L, base, toStreet.d);
        parts.connect(sp.name + '.' + toStreet.short, toStreet.p, toStreet.d, lf.first, base, toStreet.d);
        feed = { comp: sp.name + '.' + onward.short, p: onward.p, d: onward.d };
      });
    }

    function buildLift(L, base, dIn) {
      const top = zTop(L);
      const out = L.side === s ? outward(s) : street; // same side: turn back over the machines; other side: carry on across
      const lf = parts.lift(base, dIn, top - base.z, out);
      // crossover at the top, over to the landing lift above the line's slot
      const land = V(L.x - L.side * 0 + (L.side) * -100, L.liftY, top); // landing lift base, just street-side of the line
      const landBase = V(L.x - L.side * 100, L.liftY, top);
      const dOver = V(Math.sign(landBase.x - lf.top.x), 0, 0);
      const lnd = parts.lift(landBase, dOver, L.floor.bus - top, outward(L.side));
      parts.connect(lf.last, lf.top, out, lnd.first, landBase, dOver);
      L.landing = { comp: lnd.last, p: lnd.top, d: outward(L.side) };
      return lf;
    }
  }

  // shops nothing else eats (the finished parts) go as near the middle of their machines as they can
  for (const g of order) if (!g.skip && !g.box) {
    const mid = g.y0 + g.width / 2;
    let y = mid;
    for (let d = 0; d < g.width / 2; d += 100) { const c = [mid - d, mid + d].find(c => frontOk(g, c)); if (c != null) { y = c; break; } }
    placeShop(g, y);
  }

  // ---- 7. bus lines: landing splitter, then splitters behind each machine, lifts down to the inputs -----
  for (const L of lineList) {
    if (!L.landing) continue;
    const s = L.side, f = L.floor;
    const land = parts.attachment('splitter', V(L.x, L.liftY, f.bus), outward(s));
    const li = land.port('Input1');
    parts.connect(L.landing.comp, L.landing.p, L.landing.d, land.name + '.Input1', li.p, li.d);
    const taps = L.taps.slice().sort((a, b) => a.pp.p.y - b.pp.p.y);
    const up = taps.filter(t => t.pp.p.y > L.liftY), down = taps.filter(t => t.pp.p.y <= L.liftY).reverse();
    const tier = tierNum(parts.tiers.belt);
    if (L.rate > BELT_SPEED[tier]) warn(RECIPES.items[L.item].name + ' line on floor ' + f.i + ' needs ' + Math.round(L.rate) + '/min, more than one Mk' + tier + ' belt');
    for (const [list, dir] of [[up, V(0, 1, 0)], [down, V(0, -1, 0)]]) {
      if (!list.length) continue;
      const startOut = parts.nearestPort(land, ['Output2', 'Output3'], V(L.x, L.liftY + dir.y * 100, f.bus));
      let prev = { comp: land.name + '.' + startOut.short, p: startOut.p, d: startOut.d };
      list.forEach((t, k) => {
        const sp = parts.attachment('splitter', V(L.x, t.pp.p.y, f.bus), dir);
        const si = sp.port('Input1');
        parts.connect(prev.comp, prev.p, prev.d, sp.name + '.Input1', si.p, si.d, { tier });
        // side output toward the machines
        const so = parts.nearestPort(sp, ['Output2', 'Output3'], V(L.x - s * 100, t.pp.p.y, f.bus));
        // lift straight down to the input's height, then a short belt into the machine
        const base = so.p;
        const drop = parts.lift(base, so.d, t.pp.p.z - f.bus, V(-s, 0, 0));
        bp.link(sp.name + '.' + so.short, drop.first);
        parts.connect(drop.last, drop.top, V(-s, 0, 0), t.m.name + '.' + t.port, t.pp.p, t.pp.d);
        if (k < list.length - 1) { const o = sp.port('Output1'); prev = { comp: sp.name + '.Output1', p: o.p, d: o.d }; }
      });
    }
  }

  // ---- 8. raw inputs: belt from the outer wall into the box ----------------------------------------
  for (const f of floors) for (const g of f.groups.filter(g => g.raw)) {
    const s = g.side, bin = g.plugIn;
    const wallX = s * f['wall' + s];
    // the plug point lines up with the middle of an 8 m wall tile (tiles are centred on 400 + 800k, see
    // lib/arch.js) so a conveyor-hole wall fits there exactly; the belt bends over to the box if needed
    const plugY = 400 + 800 * Math.round((bin.p.y - 400) / 800);
    const start = V(wallX + s * 100, plugY, bin.p.z);
    const r = parts.run(start, bin.d, bin.p, bin.d, { tier: parts.tiers.input || parts.tiers.belt });
    if (g.rate > BELT_SPEED[tierNum(parts.tiers.input || parts.tiers.belt)]) warn(g.name + ' input needs ' + Math.round(g.rate) + '/min, more than one belt');
    bp.link(r.last, g.box.name + '.Input0');
    g.plugPoint = start;
    report.inputs.push({ name: g.name, perMin: g.rate, floor: f.i, side: s < 0 ? 'west' : 'east', at: start });
  }

  // ---- 9. power: one Mk3 pole per 9 machines, chained, with the plug at the first raw input ------
  const poles = [];
  for (const f of floors) for (const s of [-1, 1]) {
    const ms = f.groups.filter(g => g.side === s && !g.raw).flatMap(g => g.machines);
    for (let i = 0; i < ms.length; i += 9) {
      const chunk = ms.slice(i, i + 9);
      // stand the pole in the 2 m gap after the middle machine, just behind the machines (feeders pass
      // at the machines' input ports, never in the gaps)
      const mid = chunk[Math.floor((chunk.length - 1) / 2)];
      const py = mid.t.translation.y + (MACHINE[mid.cls].w + GAP) / 2;
      const pole = bp.add('Build_PowerPoleMk3_C', { at: [s * (f['deep' + s] + 150), py, f.z] });
      const pp = pole.port('PowerConnection');
      for (const m of chunk) { const mp = m.port(m.ports().find(n => PORTS[m.cls][n].kind === 'power')); bp.wire(pole.name + '.PowerConnection', pp.p, m.name + '.' + mp.short, mp.p); }
      poles.push({ pole, pp });
    }
  }
  // chain the poles (each uses 1-2 of its 10 links)
  for (let i = 1; i < poles.length; i++) bp.wire(poles[i - 1].pole.name + '.PowerConnection', poles[i - 1].pp.p, poles[i].pole.name + '.PowerConnection', poles[i].pp.p);

  report.floors = floors.map(f => ({ floor: f.i, z: f.z, height: f.height, length: f.len, machines: f.groups.reduce((a, g) => a + (g.n || 0), 0), westLines: f['slots-1'], eastLines: f['slots1'] }));
  report.streetLength = streetLen;
  report.power = poles[0] ? poles[0].pole.name : null;
  return { bp, parts, floors, report, X, lines: lineList, groups: order, RECIPES };
}

const tierNum = t => Number(String(t).replace(/\D/g, '')) || 1;

module.exports = { buildMall, MACHINE, X, RECIPES };
