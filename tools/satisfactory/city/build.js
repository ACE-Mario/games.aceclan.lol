// build.js: writes every ACE City blueprint into dist/ and a top-down layout picture (dist/layout.svg).
//
//   node prepare.js <folder with ACE Mall .sbp files>   (only when the malls change: refreshes data/malls.json)
//   node build.js [outDir]
//
// The city (seen from above, north = +y):
//
//                 [T1-2 arm]
//      [district] [ HUB    ] [district]
//      [T7-9 arm] [ spire  ] [T3-4 arm]
//      [district] [        ] [district]
//                 [T5-6 arm]
//
// Each arm is one mall's plot (a std and an alts version, matching the mall you place), the hub is the
// middle, and the one district blueprint fills all four corners. See README.md for how to place them.
'use strict';
const fs = require('fs');
const path = require('path');
const { buildHub } = require('./lib/hub');
const { buildArm, armSize } = require('./lib/arm');
const { buildDistrict } = require('./lib/district');
const { H, LD } = require('./lib/kit');

const out = process.argv[2] || path.join(__dirname, 'dist');
fs.mkdirSync(out, { recursive: true });
const malls = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'malls.json')));

// which mall goes on which side of the hub: dir = the way the arm runs out from the hub (city x, y),
// corner = the two hub corners it touches (where its intake bays are)
const ARMS = [
  { title: 'T1-2', num: 2, dir: [0, 1, 0], corner: [[-1, 1], [1, 1]] },
  { title: 'T3-4', num: 3, dir: [1, 0, 0], corner: [[1, 1], [1, -1]] },
  { title: 'T5-6', num: 4, dir: [0, -1, 0], corner: [[-1, -1], [1, -1]] },
  { title: 'T7-9', num: 5, dir: [-1, 0, 0], corner: [[-1, 1], [-1, -1]] },
];

const summary = [];
/** Write a Plan and note what it is and costs. */
function write(p, desc, extra = {}) {
  const r = p.write(out, desc);
  const total = Object.values(p.count).reduce((a, b) => a + b, 0) - (p.count.sign || 0);
  summary.push({ file: p.name, objects: r.objects, buildings: r.buildings, size_m: [r.real.x * 8, r.real.y * 8, r.real.z * 8], signs: p.count.sign || 0, pieces: total, costs: costs(p), ...extra });
}
/** Item costs from the header the writer made (what placing it takes out of your inventory). */
function costs(p) {
  const h = p.bp.header(null, { x: 1, y: 1, z: 1 });
  return Object.fromEntries(h.itemCosts.map(([ref, n]) => [ref.pathName.split('.').pop().replace(/^Desc_|_C$/g, ''), n]));
}

// ---- hub -----------------------------------------------------------------------------------------
write(buildHub(ARMS), 'ACE City centre: plaza, Central Exchange, the spire, ring road, four avenues, Resource Exchange pavilions on the corners. Place this first.');

// ---- arms (std + alts) ---------------------------------------------------------------------------
for (const a of ARMS) for (const v of ['standard', 'alt']) {
  const m = malls.find(m => m.title === a.title && m.variant === v);
  const { p, rep } = buildArm({ ...a, ...m, num: a.num });
  write(p, `ACE City: the ${a.title} mall's plot (${v === 'alt' ? 'for the alts mall' : 'for the std mall'}). Intake bays at the hub end, skyway belts to beside each mall plug-in, the mall's outline on the pad.`,
    { lines: rep.lines.length, fluids: rep.fluids, length_m: (rep.yEnd - rep.yIn) / 100 });
}

// ---- district --------------------------------------------------------------------------------------
const d = buildDistrict();
write(d.p, 'ACE City skyline district: glass towers, terraces, plazas, parks, streets. Place it in all four corners between the arms.', { blocks: d.blocks.join(' ') });

fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
for (const s of summary) console.log(`${s.file}: ${s.buildings} buildings, ${s.size_m[0]}x${s.size_m[1]}x${s.size_m[2]} m, ${s.signs} signs` + (s.lines != null ? `, ${s.lines} belts, fluids: ${s.fluids.join('; ') || 'none'}` : '') + `\n   ${Object.entries(s.costs).map(([k, n]) => k + ' ' + n).join(', ')}`);

// ---- layout picture ------------------------------------------------------------------------------
// A plain top view: hub, arms (std length), districts, and each mall's outline, in metres.
const rects = [], shapes = [];
const toCity = (a, D, x, y) => { const [ux, uy] = a.dir; return [ux * (y + D) + uy * x, uy * (y + D) - ux * x]; }; // arm local -> city
rects.push({ x0: -H, y0: -H, x1: H, y1: H, fill: '#cfd3d8', label: 'HUB' });
for (const a of ARMS) {
  const m = malls.find(m => m.title === a.title && m.variant === 'standard');
  const { D, yIn, yEnd } = armSize(m.fp);
  const c = [toCity(a, D, -H, yIn), toCity(a, D, H, yEnd)];
  rects.push({ x0: Math.min(c[0][0], c[1][0]), y0: Math.min(c[0][1], c[1][1]), x1: Math.max(c[0][0], c[1][0]), y1: Math.max(c[0][1], c[1][1]), fill: '#e6e9ec', label: a.title + ' mall' });
  const r = m.fp.rotunda, st = m.fp.street, [cx, cy] = toCity(a, D, 0, r.cy);
  shapes.push(`<circle cx="${cx / 100}" cy="${-cy / 100}" r="${r.r / 100}" fill="none" stroke="#10e0d0" stroke-width="2"/>`);
  const s0 = toCity(a, D, -st.halfWidth, st.y0), s1 = toCity(a, D, st.halfWidth, st.y1);
  shapes.push(`<rect x="${Math.min(s0[0], s1[0]) / 100}" y="${-Math.max(s0[1], s1[1]) / 100}" width="${Math.abs(s1[0] - s0[0]) / 100}" height="${Math.abs(s1[1] - s0[1]) / 100}" fill="none" stroke="#10e0d0" stroke-width="2"/>`);
}
for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
  const xs = [sx * H, sx * (H + LD)], ys = [sy * H, sy * (H + LD)];
  rects.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), fill: '#9aa3ad', label: 'district' });
}
const all = rects.flatMap(r => [r.x0, r.x1, r.y0, r.y1]).map(v => v / 100), m = Math.max(...all.map(Math.abs)) + 40;
const svg = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-m} ${-m} ${2 * m} ${2 * m}" width="900" height="900" font-family="sans-serif">`,
  `<rect x="${-m}" y="${-m}" width="${2 * m}" height="${2 * m}" fill="#1d2228"/>`,
  ...rects.map(r => `<rect x="${r.x0 / 100}" y="${-r.y1 / 100}" width="${(r.x1 - r.x0) / 100}" height="${(r.y1 - r.y0) / 100}" fill="${r.fill}" stroke="#111" stroke-width="2"/><text x="${(r.x0 + r.x1) / 200}" y="${-(r.y0 + r.y1) / 200}" font-size="22" text-anchor="middle" fill="#111">${r.label}</text>`),
  ...shapes, `<circle cx="0" cy="0" r="56" fill="none" stroke="#ff8a1a" stroke-width="4"/>`,
  `<text x="${-m + 10}" y="${-m + 30}" font-size="24" fill="#fff">ACE City from above (north up, metres)</text></svg>`];
fs.writeFileSync(path.join(out, 'layout.svg'), svg.join('\n'));
