// placeplan.js: the whole of ACE City as one list of pieces, for the admin site's "Place the city" page
// (satisfactory/admin/place.js), which fits it to the real ground and has the server spawn it.
//
//   node placeplan.js [out.json]      (default: ../../../satisfactory/admin/city-plan.json)
//
// Same composition as preview.js: the hub in the middle, the four std arms turned to face their side, the
// district in all four corners. Every piece keeps its class, transform, build recipe, swatch and (for signs)
// the text and colours. What the page needs on top of that is how each piece may move with the terrain:
//
//   group -1  "follows its cell": deck tiles, road marks, street lights, labels, rim strips, the skyways.
//             Each one is lifted by the height of the 8 m ground cell it stands on.
//   group n   "stays in one piece": a tower, a terrace, a pavilion, the whole round hub middle, a mall plot.
//             The page flattens the ground cells under it to one height and lifts the whole group by that.
//
// kind: 0 = a grid deck tile (the page may swap it for a ramp), 1 = anything else.
// Belts, lifts and other pieces with connections are left out (the server places pieces without hooking them
// up), and listed in `skipped`. `malls` says where each mall blueprint goes (name, spot, turn, its plot's group):
// the page shows those so the person can place the malls themselves on their flat plots.
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('../mall/lib/geo');
const { buildHub, ROAD1 } = require('./lib/hub');
const { buildArm, armSize } = require('./lib/arm');
const { buildDistrict } = require('./lib/district');
const { T } = require('./lib/kit');

const out = path.resolve(process.argv[2] || path.join(__dirname, '..', '..', '..', 'satisfactory', 'admin', 'city-plan.json'));
const malls = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'malls.json')));
const ARMS = [
  { title: 'T1-2', num: 2, dir: [0, 1, 0], corner: [[-1, 1], [1, 1]] },
  { title: 'T3-4', num: 3, dir: [1, 0, 0], corner: [[1, 1], [1, -1]] },
  { title: 'T5-6', num: 4, dir: [0, -1, 0], corner: [[-1, -1], [1, -1]] },
  { title: 'T7-9', num: 5, dir: [-1, 0, 0], corner: [[-1, 1], [-1, -1]] },
];
const SKIP = /ConveyorBelt|ConveyorLift|Pipeline|PowerLine|PowerPole/;

// ---- tables so each piece is a short row of numbers -----------------------------------------------
const tables = { classes: [], recipes: [], swatches: [], groups: [], signs: [] };
const index = (list, v) => { let i = list.indexOf(v); if (i < 0) { i = list.length; list.push(v); } return i; };
const pathOf = p => p && p.value && p.value.pathName;
const pieces = [];
const skipped = {};
const mallSpots = []; // where each mall blueprint goes (see the arms below)

/** Sign data the server needs to set on a widget sign (same fields arch.js sign() fills in). */
function signData(props) {
  const text = ((props.mPrefabTextElementSaveData || {}).values || []).find(v => v.properties.ElementName.value === 'Name');
  let icon = -1;
  for (const v of ((props.mPrefabIconElementSaveData || {}).values || [])) if (v.properties.ElementName.value === 'Icon') {
    icon = v.properties.IconID.type === 'IntProperty' ? v.properties.IconID.value : v.properties.IconID.value.properties.IconID.value;
  }
  const col = p => p ? [p.value.r, p.value.g, p.value.b, p.value.a].map(n => +n.toFixed(4)) : [0, 0, 0, 1];
  return { layout: pathOf(props.mSoftActivePrefabLayout) || (props.mSoftActivePrefabLayout && props.mSoftActivePrefabLayout.value && props.mSoftActivePrefabLayout.value.path) || '',
    text: text ? text.properties.Text.value : '', icon, fg: col(props.mForegroundColor), bg: col(props.mBackgroundColor), aux: col(props.mAuxilaryColor) };
}

/**
 * Add every object of one blueprint, turned by yaw about the city's middle after moving by (dx, dy).
 * src = 'hub' | 'arm:T1-2' | 'district:0'...; the grouping rules below use it.
 */
function place(plan, src, yaw, dx = 0, dy = 0) {
  const q = G.yawQ(yaw);
  const rows = [];
  for (const o of plan.bp.objects) {
    const cls = o.typePath.split('.').pop();
    if (SKIP.test(cls)) { skipped[cls] = (skipped[cls] || 0) + 1; continue; }
    const t = o.transform;
    const local = { x: t.translation.x, y: t.translation.y, z: t.translation.z };
    const v = G.rot(q, { x: local.x + dx, y: local.y + dy, z: local.z }), r = G.qmul(q, t.rotation);
    const props = o.properties || {};
    const cd = props.mCustomizationData && props.mCustomizationData.value.properties;
    let swatch = pathOf(cd && cd.SwatchDesc) || '';
    // custom paint (exact colours + finish) goes in the same table as "swatch|r,g,b|r,g,b|finish", so a
    // row stays one number; satisfactory/admin/cityfit.js splits it back out for the spawn route
    const ov = cd && cd.OverrideColorData && cd.OverrideColorData.value.properties;
    if (ov) {
      const lc = (c) => (c ? [c.value.r, c.value.g, c.value.b].map((n) => +n.toFixed(4)).join(',') : '');
      swatch += '|' + lc(ov.PrimaryColor) + '|' + lc(ov.SecondaryColor) + '|' + (pathOf(ov.PaintFinish) || '');
    }
    rows.push({ cls, local, v, r, o, props, swatch, recipe: pathOf(props.mBuiltWithRecipe) || '' });
  }
  group(rows, src);
  for (const p of rows) {
    const sign = /WidgetSign/.test(p.cls) ? index(tables.signs, JSON.stringify(signData(p.props))) : -1;
    pieces.push([index(tables.classes, p.o.typePath), Math.round(p.v.x), Math.round(p.v.y), Math.round(p.v.z),
      +p.r.x.toFixed(5), +p.r.y.toFixed(5), +p.r.z.toFixed(5), +p.r.w.toFixed(5),
      index(tables.recipes, p.recipe), index(tables.swatches, p.swatch), p.g, sign, p.kind]);
  }
}

// ---- grouping -------------------------------------------------------------------------------------
const cellKey = (x, y) => Math.floor(x / T) + ',' + Math.floor(y / T);
const isGridTile = p => /Foundation_ConcretePolished_8x1/.test(p.cls) && Math.abs(p.local.z + 50) < 60 &&
  Math.abs(((Math.atan2(2 * (p.o.transform.rotation.w * p.o.transform.rotation.z), 1 - 2 * p.o.transform.rotation.z ** 2) * 180 / Math.PI) % 90 + 90) % 90) < 0.5;

/** Sets p.g (group index or -1) and p.kind on every row of one blueprint. */
function group(rows, src) {
  for (const p of rows) { p.kind = isGridTile(p) ? 0 : 1; p.g = -1; }
  // the round middle of the hub (plaza, exchange, spire, ring road) is one flat piece
  if (src === 'hub') {
    const g = index(tables.groups, 'hub middle');
    for (const p of rows) if (Math.hypot(p.local.x, p.local.y) < ROAD1 + T * 1.5) p.g = g;
  }
  // a mall plot (the paler pad the mall blueprint stands on) must be flat: the mall is one rigid blueprint
  if (src.startsWith('arm:')) {
    const g = index(tables.groups, 'mall plot ' + src.slice(4));
    for (const p of rows) if (p.kind === 0 && /SwatchDesc_Slot6/.test(p.swatch)) p.g = g;
  }
  // buildings: walls, glass and raised floors, joined into one group when they touch (cells within 8 m).
  // The arms' skyways are left to follow the ground (they're long; a flat one would cut through hills).
  const structural = p => p.g < 0 && (/Wall_/.test(p.cls) ||
    (/FoundationGlass|Foundation_ConcretePolished/.test(p.cls) && (p.kind === 1) && !(src.startsWith('arm:') && p.local.z > 700 && p.local.z < 1000)));
  const cells = new Map(); // cell -> rows
  for (const p of rows) if (structural(p)) { const k = cellKey(p.local.x, p.local.y); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); }
  const seen = new Set();
  for (const start of cells.keys()) {
    if (seen.has(start)) continue;
    const g = index(tables.groups, src + ' building ' + tables.groups.length);
    const todo = [start]; seen.add(start);
    const mine = new Set();
    while (todo.length) {
      const k = todo.pop(); mine.add(k);
      for (const p of cells.get(k)) p.g = g;
      const [i, j] = k.split(',').map(Number);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const n = (i + di) + ',' + (j + dj);
        if (cells.has(n) && !seen.has(n)) { seen.add(n); todo.push(n); }
      }
    }
    // the rest of a building: strips, halos, signs on it, the tiles under it (anything within 24 m of its
    // cells that is up in the air, or any tile inside them)
    const near = (p, d) => { const i = Math.floor(p.local.x / T), j = Math.floor(p.local.y / T);
      for (let di = -d; di <= d; di++) for (let dj = -d; dj <= d; dj++) if (mine.has((i + di) + ',' + (j + dj))) return true; return false; };
    for (const p of rows) if (p.g < 0 && ((p.local.z > 150 && near(p, 3)) || (p.local.z <= 150 && near(p, 0)))) p.g = g;
  }
}

// ---- the city ---------------------------------------------------------------------------------------
place(buildHub(ARMS), 'hub', 0);
for (const a of ARMS) {
  const m = malls.find(m => m.title === a.title && m.variant === 'standard');
  const { D } = armSize(m.fp);
  const yaw = Math.atan2(a.dir[1], a.dir[0]) * 180 / Math.PI - 90;
  place(buildArm({ ...a, ...m }).p, 'arm:' + a.title, yaw, 0, D);
  // where the mall blueprint itself goes: the arm is built in the mall's own coordinates, so the mall's
  // origin is the arm's (0, 0), moved by D and turned with it; it stands on that arm's flat plot
  const o = G.rot(G.yawQ(yaw), { x: 0, y: D, z: 0 });
  mallSpots.push({ title: a.title, names: { std: `ACE Mall ${a.title} (std)`, alts: `ACE Mall ${a.title} (alts)` },
    x: Math.round(o.x), y: Math.round(o.y), yaw: ((Math.round(yaw) % 360) + 360) % 360, group: tables.groups.indexOf('mall plot ' + a.title) });
}
[0, 90, 180, 270].forEach((yaw, i) => place(buildDistrict().p, 'district:' + i, yaw));

let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
for (const p of pieces) { x0 = Math.min(x0, p[1]); x1 = Math.max(x1, p[1]); y0 = Math.min(y0, p[2]); y1 = Math.max(y1, p[2]); }
const plan = {
  v: 1, made: new Date().toISOString().slice(0, 10), cell: T,
  note: 'ACE City for satisfactory/admin/place.js. Piece row: [class, x, y, z, qx, qy, qz, qw, recipe, swatch, group, sign, kind]; cm, city middle at 0,0, deck top at z=0.',
  bounds: [x0, y0, x1, y1].map(n => Math.floor(n / T) * T), ...tables, signs: tables.signs.map(s => JSON.parse(s)), skipped, malls: mallSpots, pieces,
};
fs.writeFileSync(out, JSON.stringify(plan));
console.log(`${pieces.length} pieces, ${tables.groups.length} groups, ${tables.signs.length} sign kinds, bounds ${plan.bounds.map(n => n / 100).join(' ')} m -> ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`);
console.log('left out:', JSON.stringify(skipped));
