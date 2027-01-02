// Reads the person's own good-looking blueprints (reference builds) and turns each one into
//   1. a report: which pieces it uses, how many, which paint slots/swatches, its size, and
//   2. a "module": every piece in the blueprint's own coordinates (centred, bottom at z = 0), in the same
//      row format as city-plan.json, so the city can stamp the real building into the world through
//      POST /api/admin/spawn (ACE Stats 1.8+) exactly as it was designed in game.
//
//   node refs.js <folder or .sbp files...> --out <folder>
//
// Pieces the spawn route can't place as plain buildings (belts, lifts, pipes, rails: anything with a spline
// or a connection) are counted in the report and left out of the module.
// Run it from anywhere; the parser module lives in ../mall/node_modules.
const fs = require('fs');
const path = require('path');
const { Parser } = require(path.join(__dirname, '..', 'mall', 'node_modules', '@etothepii', 'satisfactory-file-parser'));

const args = process.argv.slice(2);
const outIx = args.indexOf('--out');
const OUT = outIx >= 0 ? args.splice(outIx, 2)[1] : path.join(__dirname, 'refs-out');
const files = args.flatMap((f) => (fs.statSync(f).isDirectory()
  ? fs.readdirSync(f).filter((n) => n.endsWith('.sbp')).map((n) => path.join(f, n)) : [f]));
if (!files.length) { console.error('usage: node refs.js <folder | file.sbp> ... [--out folder]'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });

const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const short = (p) => (p ? String(p).split('.').pop() : '');
// things that need splines or connections: the spawn route doesn't place these
const SKIP = /Conveyor(Belt|Lift)|Pipeline|Railroad(Track|Switch)|Hypertube|PowerLine|Wire|Beam_Cable/;

for (const file of files) {
  const name = path.basename(file, '.sbp');
  let bp;
  try {
    const cfg = fs.existsSync(file + 'cfg') ? ab(fs.readFileSync(file + 'cfg')) : undefined;
    bp = Parser.ParseBlueprintFiles(name, ab(fs.readFileSync(file)), cfg);
  } catch (e) { console.error(name + ': could not read (' + e.message + ')'); continue; }

  const ents = bp.objects.filter((o) => o.type === 'SaveEntity' && o.transform);
  const counts = {}, paints = {}, skipped = {};
  const rows = [];
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const o of ents) {
    const cls = short(o.typePath);
    counts[cls] = (counts[cls] || 0) + 1;
    const pr = o.properties || {};
    // paint: the swatch (slot) the piece uses
    const cd = pr.mCustomizationData && pr.mCustomizationData.value && pr.mCustomizationData.value.properties;
    const sw = cd && cd.SwatchDesc && cd.SwatchDesc.value ? short(cd.SwatchDesc.value.pathName) : '';
    const mat = cd && cd.MaterialDesc && cd.MaterialDesc.value ? short(cd.MaterialDesc.value.pathName) : '';
    const pat = cd && cd.PatternDesc && cd.PatternDesc.value ? short(cd.PatternDesc.value.pathName) : '';
    const key = [sw || '(default)', mat, pat].filter(Boolean).join(' + ');
    paints[key] = (paints[key] || 0) + 1;
    if (SKIP.test(cls)) { skipped[cls] = (skipped[cls] || 0) + 1; continue; }
    const t = o.transform.translation, q = o.transform.rotation;
    x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); z0 = Math.min(z0, t.z);
    x1 = Math.max(x1, t.x); y1 = Math.max(y1, t.y); z1 = Math.max(z1, t.z);
    const rec = pr.mBuiltWithRecipe && pr.mBuiltWithRecipe.value ? pr.mBuiltWithRecipe.value.pathName : '';
    // signs keep their words and colours
    let sign = null;
    if (/WidgetSign/.test(cls)) {
      const col = (p) => (pr[p] && pr[p].value ? [pr[p].value.r, pr[p].value.g, pr[p].value.b] : null);
      const texts = {};
      for (const v of (pr.mPrefabTextElementSaveData && pr.mPrefabTextElementSaveData.values) || []) {
        texts[v.properties.ElementName.value] = v.properties.Text.value;
      }
      sign = { texts, fg: col('mForegroundColor'), bg: col('mBackgroundColor'), aux: col('mAuxilaryColor'),
        emissive: pr.mEmissive ? pr.mEmissive.value : undefined, glossy: pr.mGlossiness ? pr.mGlossiness.value : undefined };
    }
    // custom paint: the blueprint keeps the exact colours (linear, may be negative or > 1) and pattern
    const ov = cd && cd.OverrideColorData && cd.OverrideColorData.value && cd.OverrideColorData.value.properties;
    const lc = (v) => (v && v.value ? [v.value.r, v.value.g, v.value.b] : undefined);
    const row = { c: o.typePath, t: [t.x, t.y, t.z, q.x, q.y, q.z, q.w], r: rec, s: cd && cd.SwatchDesc ? cd.SwatchDesc.value.pathName : '' };
    if (cd && cd.MaterialDesc) row.mat = cd.MaterialDesc.value.pathName;
    if (cd && cd.PatternDesc) row.pat = cd.PatternDesc.value.pathName;
    if (cd && cd.PaintFinishDesc) row.fin = cd.PaintFinishDesc.value.pathName;
    if (cd && cd.PatternRotation) row.pr = cd.PatternRotation.value;
    if (ov) { row.cp = lc(ov.PrimaryColor); row.cs = lc(ov.SecondaryColor); }
    if (sign) row.sign = sign;
    rows.push(row);
  }
  // centre the module on its footprint, bottom at 0
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (const r of rows) { r.t[0] = Math.round(r.t[0] - cx); r.t[1] = Math.round(r.t[1] - cy); r.t[2] = Math.round(r.t[2] - z0); }
  const size = [Math.round((x1 - x0) / 100), Math.round((y1 - y0) / 100), Math.round((z1 - z0) / 100)];
  const report = { name, pieces: ents.length, placeable: rows.length, size_m: size,
    classes: Object.entries(counts).sort((a, b) => b[1] - a[1]), paints: Object.entries(paints).sort((a, b) => b[1] - a[1]), skipped };
  fs.writeFileSync(path.join(OUT, name + '.report.json'), JSON.stringify(report, null, 1));
  fs.writeFileSync(path.join(OUT, name + '.module.json'), JSON.stringify({ name, size_m: size, pieces: rows }));
  console.log(`${name}: ${ents.length} pieces (${rows.length} placeable), ${size.join(' x ')} m, top classes: ` +
    report.classes.slice(0, 6).map(([c, n]) => `${c.replace(/^Build_|_C$/g, '')} ${n}`).join(', '));
}
