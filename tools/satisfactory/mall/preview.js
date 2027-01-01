// preview.js: renders pictures of a generated blueprint with the site's own blueprint preview
// (satisfactory/blueprints/view3d.js), so a layout can be eyeballed without opening the game.
//
//   node preview.js "out/ACE Mall T1-2 (std).sbp" out/pictures
//
// Writes <name>-angle.jpg (the library's default view), -top.jpg (straight down) and -cut<n>.jpg
// (each floor seen from above with everything higher cut away).
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..', '..');
const file = path.resolve(process.argv[2]), outDir = path.resolve(process.argv[3] || 'pictures');
const name = path.basename(file, '.sbp');
const TYPES = { '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html' };
const PAGE = `<!doctype html><html><body style="margin:0">
<div id="stage" style="position:relative;width:1600px;height:1000px"></div>
<script src="/shared/vendor/satisfactory-file-parser.min.js"></script>
<script src="/satisfactory/blueprints/analyze.js"></script>
<script type="module">
import { createViewer } from "/satisfactory/blueprints/view3d.js";
const game = await (await fetch("/satisfactory/blueprints/game.json")).json();
const get = async (u) => (await fetch(u)).arrayBuffer();
window.bp = window.AceBlueprint.analyze(window.AceSFP.parseBlueprint("x", await get("/bp.sbp"), await get("/bp.sbpcfg")), game);
window.viewer = createViewer(document.getElementById("stage"), {});
viewer.show(bp);
window.ready = true;
</script></body></html>`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/test.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
  if (url === '/bp.sbp' || url === '/bp.sbpcfg') return fs.createReadStream(file + (url.endsWith('cfg') ? 'cfg' : '')).pipe(res);
  const f = path.join(ROOT, url);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.on('pageerror', e => console.error('page error:', e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/test.html`);
    await page.waitForFunction(() => window.ready, null, { timeout: 120000 });
    const shot = async (tag) => { await page.waitForTimeout(500); await page.screenshot({ path: path.join(outDir, `${name}-${tag}.jpg`), quality: 85 }); };
    await shot('angle');
    await page.evaluate(() => viewer.setTop(true)); await shot('top');
    const cuts = process.argv.slice(4).map(Number);
    for (const c of cuts) { await page.evaluate(c => viewer.setCut(c), c); await shot('cut' + c); }
  } finally { await browser.close(); server.close(); }
})();
