// prepare.js: makes data/malls.json (every mall's footprint + plug-ins with their rates) from
//   * data/footprints.jsonl, written by the mall generator (one line per tier and variant), and
//   * the mall blueprints themselves, for the per-minute rate printed on each plug-in sign.
//
//   node prepare.js "<folder with the ACE Mall *.sbp files>"
'use strict';
const fs = require('fs');
const path = require('path');
const { Parser } = require(path.join(__dirname, '..', 'mall', 'node_modules', '@etothepii', 'satisfactory-file-parser'));

const dir = process.argv[2];
if (!dir) { console.error('usage: node prepare.js <folder with ACE Mall .sbp files>'); process.exit(1); }
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

/** name -> list of rates from the mall's "X IN n/min" signs (in sign order). */
function rates(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  const bp = Parser.ParseBlueprintFiles('m', ab(fs.readFileSync(file)), ab(fs.readFileSync(file + 'cfg')));
  for (const o of bp.objects) {
    const t = o.properties && o.properties.mPrefabTextElementSaveData;
    if (!t) continue;
    const txt = t.values.map(v => v.properties.Text.value).join(' ');
    const m = /^(.*) IN\s+(\d+)\/min/.exec(txt.replace(/\r\n/g, ' '));
    if (m) (out[m[1]] = out[m[1]] || []).push(+m[2]);
  }
  return out;
}

const malls = [];
for (const line of fs.readFileSync(path.join(__dirname, 'data', 'footprints.jsonl'), 'utf8').split('\n').filter(Boolean)) {
  const f = JSON.parse(line);
  const t = f.tier.replace('tier', 'T');
  const r = rates(path.join(dir, `ACE Mall ${t} (${f.v === 'alt' ? 'alts' : 'std'}).sbp`));
  const seen = {};
  const plugs = f.plugs.map(s => {
    const [name, xyz] = s.split('@'), [x, y, z] = xyz.split(',').map(Number);
    const list = r[name.toUpperCase()] || [];
    const i = seen[name] = (seen[name] ?? -1) + 1;
    return { name, x, y, z, rate: list[Math.min(i, list.length - 1)] ?? null };
  });
  malls.push({ tier: f.tier, title: t, variant: f.v, fp: f.fp, roofZ: f.roofZ, power: f.power, plugs });
}
fs.writeFileSync(path.join(__dirname, 'data', 'malls.json'), JSON.stringify(malls, null, 1));
for (const m of malls) console.log(m.title, m.variant, m.plugs.map(p => `${p.name} ${p.rate ?? '?'}`).join(', '));
