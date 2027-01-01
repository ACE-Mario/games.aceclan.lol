// build.js: command line entry point. Turns a planned spec (from plan.js) into blueprint files.
//
//   node build.js specs/tier1-2.json out/            -> writes both variants (standard + alt)
//   node build.js specs/tier1-2.json out/ --variant alt
//
// Each variant becomes <out>/<name> (std).sbp/.sbpcfg or <name> (alts).sbp/.sbpcfg, and a short
// report (shops, plug-ins, warnings) is printed.
'use strict';
const fs = require('fs');
const path = require('path');
const { buildMall } = require('./lib/mall');
const { buildArch } = require('./lib/arch');

const args = process.argv.slice(2);
const specFile = args[0], outDir = args[1] || 'out';
if (!specFile) { console.error('usage: node build.js <spec.json> [outDir] [--variant standard|alt]'); process.exit(1); }
const vi = args.indexOf('--variant');
const spec = JSON.parse(fs.readFileSync(specFile));
const variants = vi >= 0 ? [args[vi + 1]] : ['standard', 'alt'];
fs.mkdirSync(outDir, { recursive: true });

for (const v of variants) {
  const m = buildMall(spec, v);
  m.variant = v;
  const { bp, report } = m;
  // the building around it (skip with --bare to see only the machines and belts)
  const arch = args.includes('--bare') ? null : buildArch(m, spec);
  const name = spec.name + (v === 'alt' ? ' (alts)' : ' (std)');
  const desc = spec.description + (v === 'alt' ? ' Alternate recipes: needs them unlocked.' : ' Default recipes only.');
  bp.write(outDir, name, { description: desc });
  console.log(`\n== ${name}: ${bp.objects ? bp.objects.length : '?'} objects`);
  if (arch) console.log(`  building: ${arch.pieces} pieces, street ${(arch.street.y1 - arch.street.y0) / 100} m long, roof at ${arch.street.roofZ / 100} m`);
  for (const f of report.floors) console.log(`  floor ${f.floor}: ${f.machines} machines, ${f.length / 100} m of street`);
  for (const w of report.warnings) console.log('  warning: ' + w);
}
