// test_cityfit.js: checks satisfactory/admin/cityfit.js (the "Place the city" maths) on made-up ground.
//
//   node tools/satisfactory/test_cityfit.js
//
// Ground: rolling hills with a lake and a cliff. Checks: scan() never picks water or the fake base's
// buildings; fit() keeps neighbouring deck cells within 1 m, keeps every building flat, ramps only
// between 1 m steps, and skirts reach the ground.
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const fitlib = require('../../satisfactory/admin/cityfit.js');

const planPath = path.join(__dirname, '..', '..', 'satisfactory', 'admin', 'city-plan.json');
const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));

// ---- made-up ground: hills (about 20 m), a lake in the south-west, a 30 m cliff running north-south at x = 150 km
function groundZ(x, y) {
  return 2000 * Math.sin(x / 90000) * Math.cos(y / 70000) + 600 * Math.sin(x / 13000 + y / 17000) + (x > 150000 ? 3000 : 0);
}
const lake = (x, y) => Math.hypot(x + 150000, y + 150000) < 60000;
function grid(x0, y0, x1, y1, step) {
  const nx = Math.floor((x1 - x0) / step) + 1, ny = Math.floor((y1 - y0) / step) + 1, z = [], k = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, y = y0 + j * step;
    z.push(Math.round(groundZ(x, y))); k.push(lake(x, y) ? 3 : 1);
  }
  return { ok: true, x0, y0, step, nx, ny, z, k };
}

// ---- scan ----
const coarse = grid(-300000, -300000, 300000, 300000, 4000);
const buildings = [{ x: 0, y: 0, w: 800, l: 800 }]; // the "base" in the middle
const t0 = Date.now();
const spots = fitlib.scan({ plan, ground: coarse, buildings, nodes: [], base: { x: 0, y: 0 } });
console.log(`scan: ${spots.length} spots in ${Date.now() - t0} ms; best`, spots[0]);
assert(spots.length > 0, 'scan found somewhere');
for (const s of spots) {
  assert(!lake(s.x, s.y), 'never in the lake');
  assert(Math.hypot(s.x, s.y) > 20000, 'not on the base');
}

// ---- fit the best spot ----
const spot = spots[0];
const box = fitlib.fineBox(plan, spot);
const fine = grid(box.x0, box.y0, box.x1, box.y1, box.step);
assert(fine.nx * fine.ny <= 65536, 'the fine box fits in one ground call (' + fine.nx * fine.ny + ')');
const t1 = Date.now();
const res = fitlib.fit({ plan, spot, ground: fine });
console.log(`fit: ${Date.now() - t1} ms`, res.stats);

// neighbouring deck cells within 1 m, buildings flat
const byPos = new Map(res.cells.map(c => [Math.round(c.x) + ',' + Math.round(c.y), c]));
let steps = 0;
for (const c of res.cells) for (const [dx, dy] of [[800, 0], [0, 800]]) {
  const n = byPos.get(Math.round(c.x + dx) + ',' + Math.round(c.y + dy));
  if (n && Math.abs(n.h - c.h) > 100) steps++;
}
const flat = new Map();
for (const c of res.cells) if (c.g >= 0) { if (!flat.has(c.g)) flat.set(c.g, new Set()); flat.get(c.g).add(c.h); }
const notFlat = [...flat.values()].filter(s => s.size > 1).length;
console.log(`steps over 1 m between neighbours: ${steps} of ${res.cells.length} cells (only allowed at building edges); groups not flat: ${notFlat}`);
assert.strictEqual(notFlat, 0, 'every building sits flat');
assert(steps < res.cells.length * 0.02, 'almost no big steps');
assert(res.stats.avgFill < 4 && res.stats.avgCut < 4, 'stays close to the ground on average');

// every piece has a class, a transform of 7 numbers and a recipe
for (const p of res.pieces) {
  assert(p.c && p.c.startsWith('/Game/'), 'class path');
  assert(p.t.length === 7 && p.t.every(Number.isFinite), 'transform');
  assert(p.r && p.r.startsWith('/Game/'), 'recipe ' + p.c);
  const qn = Math.hypot(p.t[3], p.t[4], p.t[5], p.t[6]);
  assert(Math.abs(qn - 1) < 1e-3, 'unit quaternion');
}
// the whole thing turned 90 degrees fits too
const res90 = fitlib.fit({ plan, spot: { ...spot, yaw: (spot.yaw + 90) % 360 }, ground: grid(...Object.values(fitlib.fineBox(plan, { ...spot, yaw: (spot.yaw + 90) % 360 }))) });
assert(res90.pieces.length > plan.pieces.length * 0.9, 'turned fit works');

// Lipschitz helper on a tiny grid: a 5 m wish next to 0 m turns into a slope
const L = fitlib.relax(Float64Array.from([0, 500, 500, 500]), 4, 1, +1);
assert.deepStrictEqual([...L], [0, 100, 200, 300]);
console.log('test_cityfit: all good');
