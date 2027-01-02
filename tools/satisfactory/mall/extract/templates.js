// Builds data/templates.json: one clean, empty example object (plus its component objects) per building
// class, copied from real game files so every property the game expects is there.
//
// Usage: node extract/templates.js <save objects.json> <folder of .sbp files> <out templates.json>
//   <save objects.json> = every object of a parsed .sav (see extract/README), used for classes that no
//   blueprint has. Blueprint objects win because they are already in blueprint form.
//
// "Clean" means: inventories emptied, belts/pipes/wires unhooked, run-time numbers (progress, fluid
// amounts, network ids, productivity) removed and saveCustomVersion set to 0, like the game writes
// into a blueprint.
const fs = require('fs'), path = require('path');
const { Parser } = require('@etothepii/satisfactory-file-parser');

const [saveJson, bpDir, outFile] = process.argv.slice(2);
const saveObjs = JSON.parse(fs.readFileSync(saveJson));

// Every .sbp under bpDir, newest game version first (their objects are closest to today's format).
const bps = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const q = path.join(d, f);
  if (fs.statSync(q).isDirectory()) walk(q); else if (q.endsWith('.sbp')) bps.push(q); } })(bpDir);
const bpObjs = [];
for (const f of bps) {
  try {
    const a = fs.readFileSync(f); let c = null; try { c = fs.readFileSync(f + 'cfg'); } catch {}
    const bp = Parser.ParseBlueprintFiles('x', a.buffer.slice(a.byteOffset, a.byteOffset + a.length), c ? c.buffer.slice(c.byteOffset, c.byteOffset + c.length) : undefined);
    bpObjs.push({ ver: bp.header.saveVersion, objects: bp.objects });
  } catch (e) { console.warn('skip', f, e.message); }
}
bpObjs.sort((a, b) => b.ver - a.ver);

// Properties that only mean something while the game runs.
const DROP = new Set(['mLastEditedBy', 'mCurrentManufacturingProgress', 'mLastProductivityMeasurementProduceDuration',
  'mLastProductivityMeasurementDuration', 'mCurrentProductivityMeasurementDuration', 'mProductivityMonitorEnabled',
  'mFluidBox', 'mPipeNetworkID', 'mIsProducing', 'mBlueprintProxy', 'mCurrentProductionBoost', 'mPendingProductionBoost',
  'mTimeSinceStartStopProducing', 'mDidFirstTimeUse', 'mIsProductionPaused', 'mCurrentPowerLevel', 'mCurrentCircuitID']);

function clean(o) {
  o = JSON.parse(JSON.stringify(o));
  for (const k of Object.keys(o.properties || {})) if (DROP.has(k)) delete o.properties[k];
  const p = o.properties || {};
  if (p.mConnectedComponent) delete p.mConnectedComponent;               // belt/pipe link
  if (p.mWires) p.mWires.values = [];                                     // power wires
  if (p.mInventoryStacks) for (const s of p.mInventoryStacks.values) {   // empty every slot
    s.properties.Item.value.itemReference = { levelName: '', pathName: '' }; s.properties.NumItems.value = 0; }
  if (p.mSnappedPassthroughs) for (const v of p.mSnappedPassthroughs.values) { v.levelName = ''; v.pathName = ''; }
  o.saveCustomVersion = 0;
  return o;
}

const want = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'template_classes.json'))));
const out = {};
function take(objs, byName, o) {
  const cls = o.typePath.split('.').pop();
  if (!want.has(cls) || out[cls] || !o.transform) return;
  const comps = (o.components || []).map(c => byName.get(c.pathName)).filter(Boolean).map(clean);
  const main = clean(o);
  main.transform = { rotation: { x: 0, y: 0, z: 0, w: 1 }, translation: { x: 0, y: 0, z: 0 }, scale3d: { x: 1, y: 1, z: 1 } };
  main.parentObject = { levelName: 'Persistent_Level', pathName: 'Persistent_Level:PersistentLevel.BuildableSubsystem' };
  out[cls] = { object: main, components: comps };
}
for (const b of bpObjs) { const m = new Map(b.objects.map(o => [o.instanceName, o])); for (const o of b.objects) take(b.objects, m, o); }
const sm = new Map(saveObjs.map(o => [o.instanceName, o]));
for (const o of saveObjs) take(saveObjs, sm, o);
const missing = [...want].filter(c => !out[c]);
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('templates', Object.keys(out).length, 'missing (made from a sibling class at run time):', missing.join(' '));
