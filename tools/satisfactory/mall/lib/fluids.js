// fluids.js: pipes for the mall. One pipe network per fluid per floor (mall.js keeps every group that
// makes or eats a fluid on the same floor, so pipes never have to climb between floors).
//
// Seen from above, one side of one floor:
//
//   outer wall  | bus lines |  SPINE (back header)  | machines |  FRONT header | collector | shops | atrium
//   plug-in ====|===========|==o=======o=======o====|          |==o=====o==+   |
//                              |       |       |  taps into      |     |   | link pipe at the end of the
//                              +--> machine pipe inputs          outputs   | group row, in the gap
//
// * Both headers run along the street at 4 m up (above the belts that run at 1 m, below the bus at 6 m).
// * SPINE: at |x| = deepest machine input + 2.5 m. A cross junction sits behind every machine pipe input,
//   with a short pipe down into it.
// * FRONT: on the collector lane (|x| = 24 m), a junction in front of every machine pipe output.
// * The front header joins the spine with a pipe through the gap after the last group that uses it.
// * If both sides of the floor use the fluid, the two spines meet across the street at the far end
//   (4 m up, so you walk under it).
// * Fluids nobody on the floor makes (water, crude oil, nitrogen) come in through a plug-in pipe in the
//   outer wall, signed like the belt plug-ins.
// Pipe ends that touch are linked directly; every junction side that isn't needed is left closed.
'use strict';
const { V } = require('./parts');

const HEAD_UP = 400;   // header height above the floor

/**
 * ctx: { floors, groups, parts, bp, X, warn, report, RECIPES, inputs }
 * inputs: the spec's fluid inputs by item (for plug-in names).
 */
function routeFluids(ctx) {
  const { floors, parts, bp, X, warn, report, RECIPES } = ctx;
  const cap = /2/.test(String(parts.tiers.pipe || 'Mk2')) ? 600 : 300;
  report.fluidPlugs = [];
  const isFluid = item => RECIPES.items[item] && RECIPES.items[item].form === 'fluid';
  const name = item => (RECIPES.items[item] || {}).name || item;

  for (const f of floors) {
    const Z = f.z + HEAD_UP;
    const nets = new Map(); // fluid -> { taps: {side: []}, outs: {side: []}, use, make }
    const net = item => { if (!nets.has(item)) nets.set(item, { taps: { '-1': [], '1': [] }, outs: { '-1': [], '1': [] }, use: 0, make: 0, groups: { '-1': new Set(), '1': new Set() } }); return nets.get(item); };
    for (const g of f.groups) {
      if (g.raw || !g.machines || !g.machines.length) continue;
      const pipeIns = g.info.ins.filter(p => p.kind === 'pipe').map(p => p.n).sort();
      const pipeOuts = g.info.outs.filter(p => p.kind === 'pipe').map(p => p.n).sort();
      const fIns = g.ins.filter(i => i.fluid), fOuts = g.outs.filter(o => o.fluid);
      if (fIns.length > pipeIns.length) { warn(g.name + ': needs ' + fIns.length + ' fluids but the machine has ' + pipeIns.length + ' pipe inputs'); continue; }
      if (fOuts.length > pipeOuts.length) { warn(g.name + ': makes ' + fOuts.length + ' fluids but the machine has ' + pipeOuts.length + ' pipe outputs'); continue; }
      fIns.forEach((ing, k) => { const n = net(ing.item); n.use += ing.rate; n.groups[g.side].add(g);
        for (const m of g.machines) n.taps[g.side].push({ m, short: pipeIns[k], pp: m.port(pipeIns[k]) }); });
      fOuts.forEach((o, k) => { const n = net(o.item); n.make += o.rate; n.groups[g.side].add(g);
        for (const m of g.machines) n.outs[g.side].push({ m, short: pipeOuts[k], pp: m.port(pipeOuts[k]) }); });
    }

    for (const [item, n] of nets) {
      const sides = [-1, 1].filter(s => n.taps[s].length || n.outs[s].length);
      const TOL = 0.5; // a minute; planner rounding
      const needsPlug = n.use > 0 && n.make < n.use - TOL;
      // (a floor that makes some of a plug-in fluid itself, like water back from a refinery, just needs less through the plug-in)
      if (n.make > n.use + TOL) warn(name(item) + ' on floor ' + f.i + ': ' + Math.round(n.make - n.use) + ' a minute more is made than used; the pipes fill up and those machines stop until it is used');
      // more than a pipe carries: fine when several plug-ins each feed part of the header (below), else warn
      const plugsNeeded = needsPlug ? Math.ceil((n.use - n.make) / cap - 1e-9) : 0;
      if (n.make > cap || (!needsPlug && n.use > cap)) warn(name(item) + ' on floor ' + f.i + ': ' + Math.round(Math.max(n.use, n.make)) + ' a minute is more than one pipe carries (' + cap + ')');
      const plugSide = needsPlug ? (sides.find(s => n.taps[s].length) || sides[0]) : null;

      // where each side's front header turns back to the spine: in the gap after its last group
      const groupEnd = s => Math.max(...[...n.groups[s]].map(g => g.y0 + g.width)) + 100;
      const yFar = f.crossY; // kept free past the last group by mall.js
      const spines = {};
      for (const s of sides) {
        const xb = s * (f['deep' + s] + 250), xf = s * X.collector; // spine / front header
        const street = V(-s, 0, 0);
        // junction helpers: yaw 90 puts Connection0/1 along the street (-y/+y), 2/3 across it
        const J = (x, y) => parts.junction(V(x, y, Z), V(0, 1, 0));
        const towardStreet = j => (s > 0 ? 'Connection2' : 'Connection3');
        const awayFromStreet = j => (s > 0 ? 'Connection3' : 'Connection2');
        const spine = []; // { y, j }
        // taps: junction behind each input, short pipe down into the machine
        for (const t of n.taps[s]) {
          const j = J(xb, t.pp.p.y);
          spine.push({ y: t.pp.p.y, j });
          const c = j.port(towardStreet(j));
          parts.connect(j.name + '.' + c.short, c.p, V(-c.d.x, -c.d.y, -c.d.z), t.m.name + '.' + t.short, t.pp.p, t.pp.d, { pipe: true });
        }
        // front header (if this side makes the fluid) and its link pipe to the spine
        if (n.outs[s].length) {
          const yl = groupEnd(s);
          const front = n.outs[s].map(o => { const j = J(xf, o.pp.p.y);
            const c = j.port(awayFromStreet(j));
            parts.connect(o.m.name + '.' + o.short, o.pp.p, o.pp.d, j.name + '.' + c.short, c.p, c.d, { pipe: true });
            return { y: o.pp.p.y, j }; });
          const corner = J(xf, yl);
          front.push({ y: yl, j: corner });
          chain(front);
          const link = J(xb, yl);
          spine.push({ y: yl, j: link });
          const a = corner.port(awayFromStreet(corner)), b = link.port(towardStreet(link));
          parts.connect(corner.name + '.' + a.short, a.p, V(-a.d.x, -a.d.y, -a.d.z), link.name + '.' + b.short, b.p, b.d, { pipe: true });
        }
        // plug-ins: through the outer wall, each lined up with a wall tile (see lib/arch.js). One pipe carries
        // `cap` a minute, so a bigger need gets several plug-ins, each just before its own share of the taps.
        if (s === plugSide) {
          const taps = n.taps[s].map(t => t.pp.p.y).sort((a, b) => a - b);
          const per = Math.ceil(taps.length / plugsNeeded);
          for (let k = 0; k < plugsNeeded; k++) {
            const firstY = k === 0 ? Math.min(...spine.map(p => p.y)) : taps[k * per];
            if (firstY == null) break;
            // a tile centre (400 + 800k) at least 5 m before the first tap of its share
            let yp = 400 + 800 * Math.floor((firstY - 500 - 400) / 800);
            // not on a tile another plug-in already uses on this wall, nor on a junction of this header
            const taken = y => ctx.groups.some(g => g.raw && g.floor === f && g.side === s && g.plugPoint && Math.abs(g.plugPoint.y - y) < 1)
              || report.fluidPlugs.some(p => p.floor === f && p.side === s && Math.abs(p.plugPoint.y - y) < 1)
              || spine.some(p => Math.abs(p.y - y) < 150);
            while (taken(yp)) yp -= 800;
            const j = J(xb, yp);
            spine.push({ y: yp, j });
            const c = j.port(awayFromStreet(j));
            const start = V(s * (f['wall' + s] + 100), yp, f.z + 100);
            parts.connect(null, start, street, j.name + '.' + c.short, c.p, c.d, { pipe: true });
            report.fluidPlugs.push({ raw: true, item, name: name(item), rate: (n.use - n.make) / plugsNeeded, floor: f, side: s, plugPoint: start, fluid: true });
          }
        }
        if (sides.length === 2) { const j = J(xb, yFar); spine.push({ y: yFar, j }); spines[s] = j; }
        chain(spine);
      }
      // both sides: join the two spines across the street at the far end
      if (sides.length === 2) {
        const w = spines[-1], e = spines[1];
        // a lift from a lower floor's shop rising through the atrium right there would be in the way
        const hit = bp.objects.some(o => /ConveyorLift/.test(o.typePath) && Math.abs(o.transform.translation.x) < X.slabEdge
          && Math.abs(o.transform.translation.y - yFar) < 200 && o.transform.translation.z < Z
          && o.transform.translation.z + o.properties.mTopTransform.value.properties.Translation.value.z > Z - 100);
        if (hit) warn(name(item) + ' on floor ' + f.i + ': the pipe across the street passes a lift at y ' + Math.round(yFar));
        const a = w.port('Connection3'), b = e.port('Connection2'); // west street side faces +x, east faces -x
        parts.connect(w.name + '.' + a.short, a.p, V(1, 0, 0), e.name + '.' + b.short, b.p, V(1, 0, 0), { pipe: true });
      }
    }
  }

  // junctions in a row along the street, joined end to end (Connection1 faces +y, Connection0 faces -y)
  function chain(list) {
    list.sort((a, b) => a.y - b.y);
    for (let i = 1; i < list.length; i++) {
      const A = list[i - 1].j, B = list[i].j;
      if (Math.abs(list[i].y - list[i - 1].y) < 1) { warn('two pipe junctions at the same spot (y ' + Math.round(list[i].y) + ')'); continue; }
      const a = A.port('Connection1'), b = B.port('Connection0');
      parts.connect(A.name + '.Connection1', a.p, V(0, 1, 0), B.name + '.Connection0', b.p, V(0, 1, 0), { pipe: true });
    }
  }
}

module.exports = { routeFluids };
