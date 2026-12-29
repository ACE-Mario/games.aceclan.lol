// Browser check of the blueprint library's 3D preview (satisfactory/blueprints/view3d.js on satisfactory/3d/factory3d.js).
// node tools/satisfactory/test_blueprint_preview.js
//
// Serves the repo from a tiny static server, opens a test page that loads the sample blueprints from
// tools/satisfactory/samples/ into one viewer (the way the library reuses one viewer for a whole visit) and checks:
//   1. opening blueprint after blueprint doesn't pile up GPU geometry (it used to grow ~12 per blueprint, forever)
//   2. the viewer stops drawing while hidden (it used to draw 60 frames a second behind the list) and starts again
//   3. a click on a machine still picks it when zoomed all the way out (picking used to give up at 600 m)
//   4. no page errors
const http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..", "..");
const TYPES = { ".js": "text/javascript", ".json": "application/json", ".html": "text/html" };

// the test page: parser + analyser as plain scripts, the viewer as a module, like blueprints/index.html does
const PAGE = `<!doctype html><html><body style="margin:0">
<div id="stage" style="position:relative;width:800px;height:500px"></div>
<script src="/shared/vendor/satisfactory-file-parser.min.js"></script>
<script src="/satisfactory/blueprints/analyze.js"></script>
<script type="module">
import { createViewer } from "/satisfactory/blueprints/view3d.js";
const S = "/tools/satisfactory/samples/";
const game = await (await fetch("/satisfactory/blueprints/game.json")).json();
const get = async (u) => (await fetch(u)).arrayBuffer();
window.loadBp = async (n) => window.AceBlueprint.analyze(
  window.AceSFP.parseBlueprint(n, await get(S + encodeURIComponent(n) + ".sbp"), await get(S + encodeURIComponent(n) + ".sbpcfg")), game);
window.viewer = createViewer(document.getElementById("stage"), {});
window.ready = true;
</script></body></html>`;

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split("?")[0]);
  if (url === "/test.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end(PAGE); }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // software WebGL so it runs on machines without a GPU (CI, the cloud)
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(base + "/test.html");
    await page.waitForFunction(() => window.ready, null, { timeout: 30000 });

    // 1. geometry count settles: the same four blueprints three times over should end where the first round ended
    const names = ["Screw block", "Reinforced plates starter", "Iron ingot line", "release-two-foundations"];
    const rounds = [];
    for (let r = 0; r < 3; r++) {
      for (const n of names) await page.evaluate(async (n) => { viewer.show(await loadBp(n)); await new Promise((r) => setTimeout(r, 100)); }, n);
      rounds.push(await page.evaluate(() => viewer.factory.renderer.info.memory.geometries));
    }
    assert.strictEqual(rounds[2], rounds[1], `geometries keep growing between rounds: ${rounds.join(" -> ")}`);

    // 2. hidden = no drawing; shown again = drawing again
    const frames = (hide) => page.evaluate(async (hide) => {
      document.getElementById("stage").style.display = hide ? "none" : "";
      await new Promise((r) => setTimeout(r, 300));                       // let it notice
      const i = viewer.factory.renderer.info, a = i.render.frame;
      await new Promise((r) => setTimeout(r, 1000));
      return i.render.frame - a;
    }, hide);
    assert.strictEqual(await frames(true), 0, "still drawing while hidden");
    assert(await frames(false) > 0, "didn't start drawing again when shown");

    // 3. zoom all the way out, then pick a machine through the middle of its box
    await page.evaluate(async () => { viewer.show(await loadBp("Screw block")); });
    const hit = await page.evaluate(() => {
      const el = viewer.factory.renderer.domElement;
      for (let i = 0; i < 20; i++) el.dispatchEvent(new WheelEvent("wheel", { deltaY: 500, bubbles: true, cancelable: true }));
      const fv = viewer.factory, m = fv.items.find((it) => it.kind !== "foundation");
      const v = m.p.clone(); v.y += m.h / 2; v.project(fv.camera);
      const h = fv.pickAt(new fv.THREE.Vector2(v.x, v.y));
      return h && h.type;
    });
    assert.strictEqual(hit, "building", "click on a machine when zoomed out picked nothing");

    assert.deepStrictEqual(errors, [], "page errors");
    console.log(`blueprint preview tests passed (geometries per round: ${rounds.join(", ")})`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
