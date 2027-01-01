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
const { routeFluids } = require('./fluids');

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
  Build_ResourceSink_C: { w: 1400, l: 1400, h: 2400 }, // AWESOME Sink (no recipe, eats anything)
};
const BELT_SPEED = { 1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200 };

// Fixed distances from the middle of the street (|x|, cm). See the drawing at the top.
const X0 = {
  slabEdge: 1200,   // floors stop here; the atrium is open between the two slab edges
  liftCol: 1000,    // where the lifts stand in the atrium (innermost column)
  chain: 1100,      // splitter chain in the atrium when one shop feeds several lifts
  shop: 1700,       // storage box centre (box input at 2100, output at 1300)
  collector: 2400,  // merger line
  machineOut: 2800, // every machine's output port lines up here
};
// Tall malls need more lifts than one column per side holds. Each extra column widens the atrium by
// 4 m (everything from the slab edge out moves over); column k stands at liftCol + 400k with its
// splitter chain 1 m further out.
const COL = 400;
function layoutX(cols) {
  const w = COL * (cols - 1);
  return { ...X0, cols, slabEdge: X0.slabEdge + w, shop: X0.shop + w, collector: X0.collector + w, machineOut: X0.machineOut + w,
    lift: k => X0.liftCol + COL * k, chainAt: k => X0.chain + COL * k };
}
const X = layoutX(1);
const GAP = 200;     // space between machines in a group (power poles, walking)
const SLOT = 500;    // distance between bus lines

function machineInfo(cls) {
  const m = MACHINE[cls];
  if (!m) throw new Error('no size for ' + cls + ' (add it to MACHINE in lib/mall.js)');
  const ports = PORTS[cls];
  const ins = Object.entries(ports).filter(([, p]) => p.io === 'in').map(([n, p]) => ({ n, ...p }));
  const outs = Object.entries(ports).filter(([, p]) => p.io === 'out').map(([n, p]) => ({ n, ...p }));
  // +1: items go along local +y. A sink has no output: items go the way its input points.
  const flow = outs.length ? Math.sign(outs[0].p[1] - ins[0].p[1]) : Math.sign(ins[0].d[1]);
  const power = Object.entries(ports).find(([, p]) => p.kind === 'power');
  return { ...m, cls, ins, outs, flow, power: power && { n: power[0], ...power[1] } };
}

/**
 * Plan + build. spec: see specs/README.md. variant: 'standard' | 'alt'.
 * Returns { bp, report } (bp is a Blueprint ready to write).
 */
function buildMall(spec, variant, style) {
  // Try one lift column per side, then more (up to 4) until every shop's lifts find room. A shop that
  // still finds none gets 8 m more street along its machines (more spots for its box and lifts) and
  // the whole mall is planned again; a build takes well under a second, so a few rounds are cheap.
  const fixed = spec.liftColumns;
  let best = null;
  for (let cols = fixed || 1; cols <= (fixed || 4); cols++) {
    const extra = {};
    for (let round = 0; round < (cols === (fixed || 4) ? 24 : 6); round++) {
      const m = buildOnce(spec, variant, style, layoutX(cols), extra);
      m.report.liftColumns = cols;
      if (!best || m.report.stuck.length < best.report.stuck.length) best = m;
      if (!m.report.stuck.length) return m;
      for (const id of m.report.stuck) extra[id] = (extra[id] || 0) + 800;
    }
  }
  return best;
}

function buildOnce(spec, variant, style, X, extra = {}) {
  const bp = new Blueprint();
  const parts = new Parts(bp, spec.tiers || { belt: 'Mk4', lift: 'Mk4', pipe: 'Mk2' });
  const report = { warnings: [], shops: [], inputs: [], floors: [], stuck: [] };
  const warn = m => report.warnings.push(m);

  // ---- 1. groups in recipe order --------------------------------------------------------------------
  // Anything that makes more than one belt carries is split into several groups ("instances", ids
  // item#1, item#2...), each with its own shop box, lifts and lines, so no belt is ever asked to carry
  // more than it can. Raw inputs get one plug-in per belt's worth.
  const beltMax = BELT_SPEED[tierNum(parts.tiers.belt)];
  const inMax = BELT_SPEED[tierNum(parts.tiers.input || parts.tiers.belt)];
  const maxLen = spec.streetLength || 12000;           // street length per floor before we go up a floor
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
    // AWESOME Sink: no recipe, eats what the spec lists (v.ins = [[item, per minute], ...] for the group)
    if (!v.recipe && /ResourceSink/.test(v.building || '')) {
      const count = v.count || 1;
      groups.push({ id: 'sink:' + (g.item || groups.length), item: null, name: g.name || 'AWESOME Sink', sink: true, building: v.building, count, clock: 1,
        share: 1, shop: false, info: machineInfo(v.building), toShop: 0,
        ins: (v.ins || []).map(([item, rate]) => ({ item, rate, perMachine: rate / count, fluid: isFluid(item) })), outs: [] });
      continue;
    }
    const r = RECIPES.recipes[v.recipe];
    if (!r) throw new Error('unknown recipe ' + v.recipe);
    const per = 60 / r.time * (v.clock || 1);           // recipe runs a minute, per machine
    // What goes in the shop: the recipe's solid output (a refinery making fuel + polymer resin shops the
    // resin; fuel only goes down pipes). Fluid outputs go into the floor's pipe network (lib/fluids.js).
    const solids = r.out.filter(o => !isFluid(o.item));
    if (solids.length > 1) warn(g.name + ': more than one solid output, only ' + solids[0].item + ' is collected');
    const shopOut = solids.find(o => o.item === g.item) || solids[0] || null;
    const perMachine = shopOut ? shopOut.amount * per : 0;
    // how many instances: the fewest that keep every instance's shop belt within one belt
    let k = 1;
    if (shopOut) while (k < v.count && Math.ceil(v.count / k) * perMachine > beltMax + 1e-6) k++;
    // ...and that keep one instance's row of machines within 90% of a floor's street
    const pitch = machineInfo(v.building).w + GAP;
    while (k < v.count && Math.ceil(v.count / k) * pitch > maxLen * 0.9) k++;
    if (perMachine > beltMax + 1e-6) warn(g.name + ': one machine makes more than a belt carries');
    for (let j = 0; j < k; j++) {
      const count = Math.floor(v.count / k) + (j < v.count % k ? 1 : 0);
      groups.push({ id: k > 1 ? g.item + '#' + (j + 1) : g.item, item: g.item, shopItem: shopOut ? shopOut.item : null,
        name: shopOut ? RECIPES.items[shopOut.item].name : (g.name || RECIPES.items[g.item].name), recipe: v.recipe, building: v.building,
        count, clock: v.clock || 1, share: count / v.count, shop: !!shopOut && g.shop !== false, info: machineInfo(v.building), toShop: (v.toShop || 0) * count / v.count,
        ins: r.in.map(i => ({ item: i.item, rate: i.amount * per * count, perMachine: i.amount * per, fluid: isFluid(i.item) })),
        outs: r.out.map(o => ({ item: o.item, rate: o.amount * per * count, perMachine: o.amount * per, fluid: isFluid(o.item) })) });
    }
  }
  const byId = new Map(groups.map(g => [g.id, g]));
  // item -> every group (instance) that supplies it: raw inputs, shops (solids), and for fluids every
  // group whose recipe puts that fluid out
  const byItem = new Map();
  const addSrc = (item, g) => { if (!byItem.has(item)) byItem.set(item, []); if (!byItem.get(item).includes(g)) byItem.get(item).push(g); };
  for (const g of groups) {
    if (g.raw) addSrc(g.item, g);
    else if (!g.sink) { if (g.shopItem) addSrc(g.shopItem, g); for (const o of g.outs) if (o.fluid) addSrc(o.item, g); }
  }
  for (const g of groups) for (const i of g.ins || []) if (!byItem.has(i.item)) throw new Error(g.name + ' needs ' + i.item + ' but nothing makes it');
  const solidSources = item => byItem.get(item).filter(g => g.raw || g.shopItem === item);
  // topological order: a group comes after everything it eats
  const order = [], seen = new Set();
  const visit = g => { if (seen.has(g.id)) return; seen.add(g.id); for (const i of g.ins || []) for (const src of byItem.get(i.item)) if (src !== g) visit(src); order.push(g); };
  for (const g of groups) visit(g);

  // ---- 2. floors and sides --------------------------------------------------------------------------
  const floors = [];
  const newFloor = () => { const f = { i: floors.length, y: { '-1': 0, '1': 0 }, groups: [], hmax: 800 }; floors.push(f); return f; };
  let fl = newFloor();
  const RAWW = 1000; // y-space of a raw input shop
  // Groups joined by a fluid they make and eat (oil -> plastic -> heavy oil residue -> fuel ...) must
  // share a floor: pipes stay on their floor (lib/fluids.js). Such a cluster is placed in one go, at the
  // point in recipe order where its last member comes.
  const fluidMade = new Map(); // fluid -> groups making it
  for (const g of groups) for (const o of g.outs || []) if (o.fluid) { if (!fluidMade.has(o.item)) fluidMade.set(o.item, []); fluidMade.get(o.item).push(g); }
  const cluster = new Map(); // group id -> cluster id (union-find)
  const root = id => { while (cluster.get(id) !== id) id = cluster.get(id); return id; };
  for (const g of groups) cluster.set(g.id, g.id);
  // (a fluid that also comes in through a plug-in, like water a refinery gives back, doesn't tie groups
  // together: each floor has its own plug-in for it, and the byproduct just tops it up)
  const plugged = new Set(groups.filter(g => g.raw && g.fluid).map(g => g.item));
  for (const g of groups) for (const i of g.ins || []) if (i.fluid && !plugged.has(i.item)) for (const p of fluidMade.get(i.item) || []) cluster.set(root(g.id), root(p.id));
  for (const [item, ms] of fluidMade) if (!plugged.has(item)) for (let i = 1; i < ms.length; i++) cluster.set(root(ms[i].id), root(ms[0].id));
  const members = new Map();
  for (const g of order) { const r = root(g.id); if (!members.has(r)) members.set(r, []); members.get(r).push(g); }
  const lastOf = new Map(); order.forEach((g, i) => lastOf.set(root(g.id), i));
  const placeOrder = [];
  order.forEach((g, i) => { const r = root(g.id); if (lastOf.get(r) === i) placeOrder.push(members.get(r)); });

  const sizeUp = g => {
    const pitch = g.raw ? RAWW : g.info.w + GAP;
    g.n = g.raw ? 0 : g.count;
    // enough street for its own lift chain too (one lift per consumer floor side, 400 apart, plus the
    // riser), so chains of neighbouring shops on this floor never overlap
    const eaters = g.shopItem || g.raw ? groups.filter(c => (c.ins || []).some(i => i.item === (g.raw ? g.item : g.shopItem) && !i.fluid)).length : 0;
    const chainLen = eaters ? 400 * (Math.ceil(Math.min(eaters * 2, eaters + 4) / solidSources(g.raw ? g.item : g.shopItem).length) + 1) + 500 : 0;
    g.width = Math.max(g.raw ? RAWW : g.n * pitch, 900, chainLen) + (extra[g.id] || 0);
    g.pitch = pitch;
  };
  for (const set of placeOrder) {
    const live = set.filter(g => !(g.raw && g.fluid)); // fluid inputs are plug-in pipes, not shops
    for (const g of set) if (g.raw && g.fluid) g.skip = true;
    if (!live.length) continue;
    live.forEach(sizeUp);
    const need = live.reduce((a, g) => a + g.width + 200, 0);
    // a cluster that won't fit in what is left of this floor starts a new one (single groups too)
    const room = 2 * maxLen - fl.y['-1'] - fl.y['1'];
    if (need > room && (fl.groups.length && live.some(g => !g.raw))) fl = newFloor();
    for (const g of live) {
      let side = fl.y['-1'] <= fl.y['1'] ? -1 : 1;
      if (live.length === 1 && fl.y[side] + g.width > maxLen && !g.raw && fl.groups.length) { fl = newFloor(); side = -1; }
      g.floor = fl; g.side = side; g.y0 = fl.y[side]; fl.y[side] += g.width + 200;
      fl.groups.push(g);
      if (!g.raw) fl.hmax = Math.max(fl.hmax, g.info.h);
    }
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
    // a fluid used on both sides of the floor crosses the street past the last group: keep 4 m for it
    const fl = s => new Set(f.groups.filter(g => g.side === s && !g.raw).flatMap(g => [...(g.ins || []), ...(g.outs || [])]).filter(i => i.fluid).map(i => i.item));
    const w = fl(-1), e = fl(1);
    f.crossY = [...w].some(i => e.has(i)) ? f.len + 200 : null;
    if (f.crossY != null) f.len += 400;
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
      // the main output port, local (a sink has none: line up its far end instead)
      const outP = info.outs[0] ? info.outs[0].p : [0, info.flow * info.l / 2, 0];
      for (let i = 0; i < g.n; i++) {
        const y = g.y0 + (i + 0.5) * g.pitch;
        // place so the (rotated) main output port lands on |x| = machineOut
        const q = G.yawQ(yaw);
        const o = G.rot(q, V(outP[0], outP[1], 0));
        const cx = s * X.machineOut - o.x, cy = y - o.y;
        const h = bp.add(g.building, { at: [cx, cy, f.z], yaw });
        if (g.recipe) bp.setRecipe(h, g.recipe, g.clock);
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
      // fluid outputs go into the floor's pipes (lib/fluids.js)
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
  const left = g => (g.raw ? g.rate : g.outs.find(o => o.item === g.shopItem).rate) - (g.used || 0);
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
        const srcs = solidSources(ing.item);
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
    // fluid inputs come off the floor's pipes (lib/fluids.js)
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
    // a side with pipes keeps 2 m more behind the machines: the pipe header runs there (lib/fluids.js),
    // clear of the power poles and of the lifts dropping from the bus
    const behind = f.groups.some(g => g.side === s && [...(g.ins || []), ...(g.outs || [])].some(i => i.fluid)) ? 600 : 400;
    f['behind' + s] = behind;
    f['slots' + s] = mine.length;
    for (const L of mine) L.x = s * (deep + behind + L.slot * SLOT);
    // outer wall: past the last bus line, snapped to the 8 m foundation grid that starts at the slab edge
    // (lib/arch.js lays the floor in 8 m tiles from X.slabEdge outward and stands the wall on the last edge)
    const need = deep + behind + Math.max(0, mine.length - 1) * SLOT + 600;
    f['wall' + s] = X.slabEdge + 800 * Math.ceil((need - X.slabEdge) / 800);
  }

  // ---- 6. atrium: lifts from each shop to every line it feeds -------------------------------------
  // A lift in the atrium owns a stretch of street (y) for its height range; crossovers over the street
  // own a y at their height. reserve() finds a free y for a new lift near the one wanted.
  // Belts passing over columns (crossovers at the top of a lift, a box belt on its way to an inner
  // column) are "crossings": { y, z, over: [[side, k], ...] = the columns they pass over }.
  const columns = []; // { side, k, y0, y1, z0, z1 }
  const crossings = [];
  const passes = (c, side, k) => c.over.some(([s2, k2]) => s2 === side && k2 === k);
  const clash = (side, k, y0, y1, z0, z1) =>
    columns.some(c => c.side === side && c.k === k && c.y0 < y1 + 150 && y0 - 150 < c.y1 && c.z0 < z1 && z0 < c.z1) ||
    crossings.some(c => passes(c, side, k) && c.y0 - 250 < y1 && y0 < c.y1 + 250 && c.z >= z0 && c.z <= z1);
  const allCols = [];
  for (const sd of [-1, 1]) for (let k = 0; k < X.cols; k++) allCols.push([sd, k]);
  // the columns a crossover from column k of side s passes: same side = the ones further out, other
  // side = the ones further in on this side and every column over there
  const overFor = (s, k, toOther) => (toOther ? allCols.filter(([s2, k2]) => (s2 === s ? k2 < k : true)) : allCols.filter(([s2, k2]) => s2 === s && k2 > k));
  // a crossing spans y0..y1 (a crossover may jog sideways a little to land between two taps)
  const crossClear = (over, y0, y1, z) => !columns.some(c => over.some(([s2, k2]) => s2 === c.side && k2 === c.k) && c.y0 - 250 < y1 && y0 < c.y1 + 250 && c.z0 <= z && z <= c.z1) &&
    !crossings.some(c => c.y0 - 300 < y1 && y0 < c.y1 + 300 && Math.abs(c.z - z) < 100);
  // where a line's landing splitter goes: as near the lift's y as it can while 2.5 m clear of every tap
  // splitter on the line (taps are at least 8 m apart, so a spot within 4 m always exists)
  const landDelta = (L, y) => { for (let d = 0; d <= 400; d += 50) for (const dd of d ? [d, -d] : [0]) if (L.taps.every(t => Math.abs(t.pp.p.y - (y + dd)) >= 250)) return dd; return null; };
  const lineList = [...lines.values()];
  // a floor's pipes crossing the street (lib/fluids.js) own their y at header height across every column
  for (const f of floors) if (f.crossY != null) crossings.push({ y0: f.crossY, y1: f.crossY, z: f.z + 400, over: allCols });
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
    const reserveFor = (cand, k) => (n === 1
      ? [{ side: s, k, y0: cand, y1: cand, z0: Math.min(f.port, zHi) - 50, z1: Math.max(f.port, zHi) + 50 }]
      : [{ side: s, k, y0: cand, y1: cand, z0: f.port - 50, z1: zChain + 50 }, { side: s, k, y0: cand + 400, y1: cand + 400 * n, z0: zChain - 50, z1: zChain + 50 },
        // each lift only as high as its own line's crossover
        ...ls.map((L, i) => ({ side: s, k, y0: cand + 400 * (i + 1), y1: cand + 400 * (i + 1), z0: Math.min(zChain, zTop(L)) - 50, z1: Math.max(zChain, zTop(L)) + 50 }))]);
    // the box belt on its way in to column k passes over the columns further out, at belt height
    const boxOver = k => allCols.filter(([s2, k2]) => s2 === s && k2 > k);
    const no = () => false; // (each no() names why a spot was turned down: front, tap, clash, box, cross)
    const fits = (cand, k) => {
      if (!frontOk(g, cand)) return no('front');
      const ys = liftYs(cand);
      const ds = ls.map((L, i) => landDelta(L, ys[i]));
      if (ds.some(d => d == null)) return no('tap'); // nowhere for the landing splitter between the taps
      if (reserveFor(cand, k).some(c => clash(s, k, c.y0, c.y1, c.z0, c.z1))) return no('clash');
      if (!crossClear(boxOver(k), cand, cand, f.port)) return no('box');
      if (!ls.every((L, i) => crossClear(overFor(s, k, L.side !== s), Math.min(ys[i], ys[i] + ds[i]), Math.max(ys[i], ys[i] + ds[i]), zTop(L)))) return no('cross');
      // each crossover at the top passes over other columns at its height
      return ls.every((L, i) => crossClear(overFor(s, k, L.side !== s), ys[i], zTop(L)));
    };
    // the front can be anywhere along the group's own machines (that's where its box goes)
    const mid = g.y0 + g.width / 2, room = Math.max(0, g.width / 2 - 350);
    let front = mid, col = 0, ok = false;
    for (let d = 0; d <= room && !ok; d += 100) for (const cand of d ? [mid - d, mid + d] : [mid]) for (let k = 0; k < X.cols && !ok; k++) if (fits(cand, k)) { front = cand; col = k; ok = true; }
    if (!ok) report.stuck.push(item);
    if (!ok) warn(g.name + ' (' + item + '): no free spot in the atrium for its lifts, they may overlap others');
    placeShop(g, front);
    const src = shopOf.get(item);
    columns.push(...reserveFor(front, col));
    if (col < X.cols - 1) crossings.push({ y0: front, y1: front, z: f.port, over: boxOver(col) });
    const ys = liftYs(front);
    ls.forEach((L, i) => {
      L.liftY = ys[i]; L.landY = ys[i] + (landDelta(L, ys[i]) ?? 0);
      crossings.push({ y0: Math.min(L.liftY, L.landY), y1: Math.max(L.liftY, L.landY), z: zTop(L), over: overFor(s, col, L.side !== s) });
    });

    // belts: box output -> (riser -> splitter chain) -> lifts
    const street = toward(s);
    const chainX = s * X.chainAt(col), liftX = s * X.lift(col);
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
      // landing lift just OUTSIDE the line (the taps' drop lifts stand on its street side, so the two
      // never meet); it comes down to bus height and turns back into the line's landing splitter
      const landBase = V(L.x + L.side * 100, L.landY, top);
      const dOver = V(Math.sign(landBase.x - lf.top.x), 0, 0); // (a gentle S-bend if landY differs from liftY)
      const lnd = parts.lift(landBase, dOver, L.floor.bus - top, toward(L.side));
      parts.connect(lf.last, lf.top, out, lnd.first, landBase, dOver);
      L.landing = { comp: lnd.last, p: lnd.top, d: toward(L.side) };
      return lf;
    }
  }

  // shops nothing else eats (the finished parts) go as near the middle of their machines as they can
  for (const g of order) if (!g.skip && !g.box && (g.shopItem || g.raw)) {
    const mid = g.y0 + g.width / 2;
    let y = mid;
    for (let d = 0; d < g.width / 2; d += 100) { const c = [mid - d, mid + d].find(c => frontOk(g, c)); if (c != null) { y = c; break; } }
    placeShop(g, y);
  }

  // ---- 7. bus lines: landing splitter, then splitters behind each machine, lifts down to the inputs -----
  for (const L of lineList) {
    if (!L.landing) continue;
    const s = L.side, f = L.floor;
    const land = parts.attachment('splitter', V(L.x, L.landY, f.bus), toward(s)); // fed from outside the line
    const li = land.port('Input1');
    parts.connect(L.landing.comp, L.landing.p, L.landing.d, land.name + '.Input1', li.p, li.d);
    const taps = L.taps.slice().sort((a, b) => a.pp.p.y - b.pp.p.y);
    const up = taps.filter(t => t.pp.p.y > L.landY), down = taps.filter(t => t.pp.p.y <= L.landY).reverse();
    const tier = tierNum(parts.tiers.belt);
    if (L.rate > BELT_SPEED[tier]) warn(RECIPES.items[L.item].name + ' line on floor ' + f.i + ' needs ' + Math.round(L.rate) + '/min, more than one Mk' + tier + ' belt');
    for (const [list, dir] of [[up, V(0, 1, 0)], [down, V(0, -1, 0)]]) {
      if (!list.length) continue;
      const startOut = parts.nearestPort(land, ['Output2', 'Output3'], V(L.x, L.landY + dir.y * 100, f.bus));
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

  // ---- 8b. pipes: one network per fluid per floor (lib/fluids.js) -------------------------------
  routeFluids({ floors, groups, parts, bp, X, warn, report, RECIPES });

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

module.exports = { buildMall, MACHINE, X, layoutX, RECIPES };
