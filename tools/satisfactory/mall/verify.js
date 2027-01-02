// verify.js: reads a generated blueprint back with the parser and checks it is sound.
//
//   node verify.js "out/ACE Mall T1-2 (std).sbp"
//
// Checks: the file parses; every belt/pipe connection points back at its partner; connected ports sit
// at the same spot (within 5 cm, using data/ports.json); every machine has power and a recipe; lists
// building counts and any machine whose input or output is not hooked up.
'use strict';
const fs = require('fs');
const path = require('path');
const { Parser } = require('@etothepii/satisfactory-file-parser');
const G0 = require('./lib/geo');
// world point from a local one; takes [x,y,z] or {x,y,z}, gives [x,y,z]
const G = { toWorld: (t, v) => { const w = G0.toWorld(t, Array.isArray(v) ? { x: v[0], y: v[1], z: v[2] } : v); return [w.x, w.y, w.z]; } };
const PORTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'ports.json')));

const file = process.argv[2];
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const bp = Parser.ParseBlueprintFiles(path.basename(file, '.sbp'), ab(fs.readFileSync(file)), ab(fs.readFileSync(file + 'cfg')));
const byName = new Map(bp.objects.map(o => [o.instanceName, o]));
const cls = o => o.typePath.split('.').pop();
const problems = [];
const counts = {};
for (const o of bp.objects) if (o.type === 'SaveEntity') counts[cls(o)] = (counts[cls(o)] || 0) + 1;

// world position of a component's port (components are named <parent>.<short>)
function portPos(compName) {
  const i = compName.lastIndexOf('.');
  const parent = byName.get(compName.slice(0, i)), short = compName.slice(i + 1);
  const c = cls(parent);
  const t = parent.transform;
  if (/ConveyorBelt/.test(c) || /Pipeline_/.test(c) || /^Build_Pipeline(Mk2)?(_NoIndicator)?_C$/.test(c)) {
    const pts = parent.properties.mSplineData.values;
    const pt = short.endsWith('0') ? pts[0] : pts[pts.length - 1];
    const loc = pt.properties ? pt.properties.Location.value : pt.Location;
    return G.toWorld(t, [loc.x, loc.y, loc.z]);
  }
  if (/ConveyorLift/.test(c)) {
    if (short.endsWith('0')) return G.toWorld(t, [0, 0, 0]);
    const tt = parent.properties.mTopTransform.value.properties.Translation.value;
    return G.toWorld(t, [tt.x, tt.y, tt.z]);
  }
  const p = PORTS[c] && PORTS[c][short];
  if (!p) return null;
  return G.toWorld(t, p.p);
}

// travel direction of items at a belt-kind port (unit vector), or null if we don't know it. Lifts,
// measured in real blueprints: items go in along the base's local -x and come out along the top's +x.
function beltDir(compName) {
  const i = compName.lastIndexOf('.');
  const parent = byName.get(compName.slice(0, i)), short = compName.slice(i + 1);
  const c = cls(parent), t = parent.transform;
  const unit = v => { const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };
  if (/ConveyorBelt/.test(c)) {
    const pts = parent.properties.mSplineData.values;
    const pt = short.endsWith('0') ? pts[0] : pts[pts.length - 1];
    const tg = (short.endsWith('0') ? pt.properties.LeaveTangent : pt.properties.ArriveTangent).value;
    return unit(G0.rot(t.rotation, tg));
  }
  if (/ConveyorLift/.test(c)) {
    if (short.endsWith('0')) return unit(G0.rot(t.rotation, { x: -1, y: 0, z: 0 }));
    const tr = parent.properties.mTopTransform.value.properties.Rotation.value;
    const q = t.rotation; // world = base * top
    const w = { x: q.w * tr.x + q.x * tr.w + q.y * tr.z - q.z * tr.y, y: q.w * tr.y - q.x * tr.z + q.y * tr.w + q.z * tr.x, z: q.w * tr.z + q.x * tr.y - q.y * tr.x + q.z * tr.w, w: q.w * tr.w - q.x * tr.x - q.y * tr.y - q.z * tr.z };
    return unit(G0.rot(w, { x: 1, y: 0, z: 0 }));
  }
  const p = PORTS[c] && PORTS[c][short];
  if (!p || p.kind !== 'belt' || !p.d) return null;
  return unit(G0.rot(t.rotation, { x: p.d[0], y: p.d[1], z: p.d[2] }));
}

let links = 0, backwards = 0;
for (const o of bp.objects) {
  if (o.type !== 'SaveComponent') continue;
  const other = o.properties && (o.properties.mConnectedComponent || o.properties.mConnectedTo);
  if (!other) continue;
  links++;
  const target = byName.get(other.value.pathName);
  if (!target) { problems.push('dangling link ' + o.instanceName + ' -> ' + other.value.pathName); continue; }
  const back = target.properties.mConnectedComponent || target.properties.mConnectedTo;
  if (!back || back.value.pathName !== o.instanceName) problems.push('one-way link ' + o.instanceName + ' -> ' + target.instanceName);
  const a = portPos(o.instanceName), b = portPos(target.instanceName);
  // both sides of a belt joint must agree on which way the items go (catches pieces built back to front)
  const da = beltDir(o.instanceName), db = beltDir(target.instanceName);
  // (lift straight onto lift is a vertical joint: the game doesn't care which way either one faces)
  const liftPair = /ConveyorLift/.test(o.instanceName) && /ConveyorLift/.test(target.instanceName);
  if (!liftPair && da && db && da.x * db.x + da.y * db.y + da.z * db.z < 0.9 && ++backwards <= 10) problems.push('items turn round at ' + o.instanceName.split('.').slice(-2).join('.') + ' -> ' + target.instanceName.split('.').slice(-2).join('.'));
  if (a && b) { const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (d > 5) problems.push(`gap ${d.toFixed(0)} cm: ${o.instanceName.split('.').slice(-2).join('.')} -> ${target.instanceName.split('.').slice(-2).join('.')}`); }
}

// machines: recipe, power, every belt port hooked up
const MACH = /Smelter|Constructor|Assembler|Foundry|Manufacturer|OilRefinery|Blender|Packager|HadronCollider|Converter|QuantumEncoder/;
for (const o of bp.objects) {
  if (o.type !== 'SaveEntity' || !MACH.test(cls(o))) continue;
  if (!o.properties.mCurrentRecipe) problems.push('no recipe on ' + o.instanceName);
  for (const [short, p] of Object.entries(PORTS[cls(o)] || {})) {
    const comp = byName.get(o.instanceName + '.' + short);
    if (p.kind === 'power') { if (!comp || !comp.properties.mWires || !comp.properties.mWires.values.length) problems.push('no power: ' + o.instanceName); continue; }
    if (p.kind !== 'belt') continue;
    // only ports the recipe uses need a belt; report unhooked ones as info
    if (!comp || !comp.properties.mConnectedComponent) counts['(open ' + p.io + ' port)'] = (counts['(open ' + p.io + ' port)'] || 0) + 1;
  }
}
// belts and lifts must not pass through a floor: sample points along each one against every foundation
const slabs = bp.objects.filter(o => /Foundation/.test(cls(o)) && !/Passthrough/.test(cls(o))).map(o => o.transform.translation);
const grid = new Map(); // 8 m cells -> foundations, for speed
for (const t of slabs) { const k = Math.round(t.x / 800) + ',' + Math.round(t.y / 800); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); }
const inSlab = (p) => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const t of grid.get((Math.round(p[0] / 800) + dx) + ',' + (Math.round(p[1] / 800) + dy)) || [])
  if (Math.abs(p[0] - t.x) < 390 && Math.abs(p[1] - t.y) < 390 && p[2] > t.z - 50 && p[2] < t.z + 50) return true; return false; };
let clips = 0;
for (const o of bp.objects) {
  const c = cls(o), t = o.transform;
  let pts = [];
  if (/ConveyorLift/.test(c)) { const h = o.properties.mTopTransform.value.properties.Translation.value.z; for (let z = 0; Math.abs(z) <= Math.abs(h); z += 25 * Math.sign(h || 1)) pts.push(G.toWorld(t, [0, 0, z])); }
  else if (/ConveyorBelt/.test(c)) { const v = o.properties.mSplineData.values; const L = q => q.properties ? q.properties.Location.value : q.Location; const a = L(v[0]), b = L(v[v.length - 1]);
    for (let i = 0; i <= 20; i++) { const f = i / 20; pts.push(G.toWorld(t, [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f])); } }
  else continue;
  if (pts.some(p => inSlab(Array.isArray(p) ? p : [p.x, p.y, p.z]))) { clips++; if (clips <= 10) problems.push('goes through a floor: ' + o.instanceName.split('.').pop() + ' at ' + [t.translation.x, t.translation.y, t.translation.z].map(Math.round)); }
}
if (backwards > 10) problems.push(`... ${backwards} joints where items turn round`);
if (clips > 10) problems.push(`... ${clips} belts/lifts go through floors`);

// two splitters/mergers/lifts in the same spot (they'd be built inside each other)
{
  const things = [];
  for (const o of bp.objects) {
    if (o.type !== 'SaveEntity') continue;
    const c = cls(o), t = o.transform.translation;
    if (/ConveyorAttachment/.test(c)) things.push({ o, x: t.x, y: t.y, z0: t.z - 100, z1: t.z + 100, r: 90 });
    else if (/ConveyorLift/.test(c)) { const h = o.properties.mTopTransform.value.properties.Translation.value.z; things.push({ o, x: t.x, y: t.y, z0: Math.min(t.z, t.z + h) + 30, z1: Math.max(t.z, t.z + h) - 30, r: 90 }); }
  }
  let hits = 0;
  for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) {
    const a = things[i], b = things[j];
    if (Math.abs(a.x - b.x) < Math.min(a.r, b.r) && Math.abs(a.y - b.y) < Math.min(a.r, b.r) && a.z0 < b.z1 && b.z0 < a.z1) {
      hits++; if (hits <= 10) problems.push('built inside each other: ' + a.o.instanceName.split('.').pop() + ' and ' + b.o.instanceName.split('.').pop() + ' at ' + [a.x, a.y, a.z0].map(Math.round));
    }
  }
  if (hits > 10) problems.push(`... ${hits} pairs built inside each other`);
}

console.log(file, '\n designer size', bp.header.designerDimension, 'recipes', bp.header.recipeReferences.length, 'links', links);
console.log(counts);
console.log(problems.length ? problems.slice(0, 40).join('\n') + (problems.length > 40 ? `\n... ${problems.length} problems` : '') : 'no problems');
