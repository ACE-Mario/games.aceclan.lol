// preview.js: pictures of the whole city put together (hub, the four std arms, four districts), and of each
// blueprint on its own, using the mall generator's preview (the site's blueprint 3D view, ACE's own models,
// so it's a sketch rather than the game's look).
//
//   node preview.js [pictureDir]
//
// The whole-city blueprint made here is only for the picture: it's too big to place in one go.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const G = require('../mall/lib/geo');
const { Plan } = require('./lib/kit');
const { buildHub } = require('./lib/hub');
const { buildArm, armSize } = require('./lib/arm');
const { buildDistrict } = require('./lib/district');

const outDir = path.resolve(process.argv[2] || path.join(__dirname, 'pictures'));
const tmp = fs.mkdtempSync('/tmp/acecity-');
const malls = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'malls.json')));
const ARMS = [
  { title: 'T1-2', num: 2, dir: [0, 1, 0], corner: [[-1, 1], [1, 1]] },
  { title: 'T3-4', num: 3, dir: [1, 0, 0], corner: [[1, 1], [1, -1]] },
  { title: 'T5-6', num: 4, dir: [0, -1, 0], corner: [[-1, -1], [1, -1]] },
  { title: 'T7-9', num: 5, dir: [-1, 0, 0], corner: [[-1, 1], [-1, -1]] },
];

/** Copy every object of plan `src` into `dst`, turned by yaw degrees about the origin after moving by (dx, dy). */
function place(dst, src, yaw, dx = 0, dy = 0) {
  const q = G.yawQ(yaw);
  for (const o of src.bp.objects) {
    const t = o.transform, v = G.rot(q, { x: t.translation.x + dx, y: t.translation.y + dy, z: t.translation.z });
    t.translation = v; t.rotation = G.qmul(q, t.rotation);
    dst.bp.objects.push(o);
  }
  dst.bp.components.push(...src.bp.components);
  for (const [k, n] of src.bp.built) dst.bp.built.set(k, (dst.bp.built.get(k) || 0) + n);
}

const city = new Plan('ACE City (whole, preview only)');
place(city, buildHub(ARMS), 0);
for (const a of ARMS) {
  const m = malls.find(m => m.title === a.title && m.variant === 'standard');
  const { D } = armSize(m.fp);
  place(city, buildArm({ ...a, ...m }).p, Math.atan2(a.dir[1], a.dir[0]) * 180 / Math.PI - 90, 0, D);
}
for (const yaw of [0, 90, 180, 270]) place(city, buildDistrict().p, yaw);
city.write(tmp, 'preview');
fs.mkdirSync(outDir, { recursive: true });
execFileSync('node', [path.join(__dirname, '..', 'mall', 'preview.js'), path.join(tmp, 'ACE City (whole, preview only).sbp'), outDir], { stdio: 'inherit' });
for (const f of process.argv.slice(3)) execFileSync('node', [path.join(__dirname, '..', 'mall', 'preview.js'), path.resolve(f), outDir], { stdio: 'inherit' });
