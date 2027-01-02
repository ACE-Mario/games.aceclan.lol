// Headless blueprint pictures: draws .sbp files with the same 3D viewer as the Blueprint Organiser and the website
// (tools/blueprint-organiser/viewer/viewer.html -> satisfactory/blueprints/view3d.js) in a headless Chromium and saves
// PNG pictures from set angles, plus a JSON report per blueprint (part counts, paint used, checks).
//
//   node tools/satisfactory/render_blueprint.js <file.sbp | folder> [...] --out <folder>
//        [--views iso,top,front,side,iso2,low]   angles (see VIEWS in view3d.js; "side" = right)
//        [--size 1600x1000]                      picture size in pixels
//        [--models <folder>]                     real game models: a Blueprint Organiser model cache folder (with
//                                                manifest.json). PC only: the models come from the person's own
//                                                install and must never be copied off it. Without it, ACE's own models.
//        [--slots <slots.json>]                  the world's colour slots ([[primaryHex, secondaryHex], ...])
//        [--jpeg]                                smaller JPEG pictures instead of PNG
//
// Needs Playwright (pre-installed in the cloud containers). On the PC use the Organiser's own hidden renderer instead:
// "ACE Blueprint Organiser.exe" --render ... (same pages, real models, no browser to install).
const fs = require("fs"), path = require("path"), http = require("http");

const ROOT = path.join(__dirname, "..", "..");
const VIEWER = path.join(ROOT, "tools", "blueprint-organiser", "viewer");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg" };

function args() {
  const a = process.argv.slice(2), o = { files: [], views: ["iso", "top", "front", "iso2"], w: 1600, h: 1000, out: null, models: null, slots: null, type: "png" };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === "--out") o.out = a[++i];
    else if (k === "--views") o.views = a[++i].split(",").map((v) => (v === "side" ? "right" : v.trim())).filter(Boolean);
    else if (k === "--size") { const [w, h] = a[++i].split("x").map(Number); o.w = w || o.w; o.h = h || o.h; }
    else if (k === "--models") o.models = a[++i];
    else if (k === "--slots") o.slots = JSON.parse(fs.readFileSync(a[++i], "utf8"));
    else if (k === "--jpeg") o.type = "jpeg";
    else o.files.push(k);
  }
  // folders -> every .sbp inside
  o.files = o.files.flatMap((f) => (fs.statSync(f).isDirectory() ? fs.readdirSync(f).filter((n) => n.endsWith(".sbp")).map((n) => path.join(f, n)) : [f]));
  if (!o.files.length || !o.out) { console.error("usage: render_blueprint.js <file.sbp | folder> ... --out <folder> [--views iso,top] [--size 1600x1000] [--models dir]"); process.exit(2); }
  return o;
}

// Serves the viewer the way the Organiser lays it out: viewer.html + real.js from the Organiser's viewer folder,
// everything else (shared/, satisfactory/) from the repo, and the model cache under /models/.
function serve(models) {
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file;
    if (u === "/viewer.html" || u === "/real.js") file = path.join(VIEWER, u.slice(1));
    else if (u.startsWith("/models/") && models) file = path.join(models, u.slice(8));
    else file = path.join(ROOT, u);
    const base = u.startsWith("/models/") ? models : ROOT;
    if (!file || (!file.startsWith(VIEWER) && !path.resolve(file).startsWith(path.resolve(base))) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv)));
}

(async () => {
  const o = args();
  fs.mkdirSync(o.out, { recursive: true });
  const { chromium } = require("playwright");
  const srv = await serve(o.models);
  const port = srv.address().port;
  // software WebGL works headless everywhere (slower than a GPU, fine for pictures)
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: o.w, height: o.h } });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto(`http://127.0.0.1:${port}/viewer.html?render`);
  await page.waitForFunction(() => window.aceRender, null, { timeout: 60000 });
  if (o.models) {
    const manifest = JSON.parse(fs.readFileSync(path.join(o.models, "manifest.json"), "utf8"));
    await page.evaluate(({ base, manifest }) => window.aceSetModels({ base, manifest }), { base: `http://127.0.0.1:${port}/models/`, manifest });
  }
  let bad = 0;
  for (const f of o.files) {
    const name = path.basename(f, ".sbp"), cfg = f.replace(/\.sbp$/, ".sbpcfg");
    const sbp = fs.readFileSync(f).toString("base64"), c = fs.existsSync(cfg) ? fs.readFileSync(cfg).toString("base64") : "";
    const t0 = Date.now();
    try {
      const r = await page.evaluate((m) => window.aceRender(m), { name, sbp, cfg: c, views: o.views, w: o.w, h: o.h, format: o.type, slots: o.slots });
      r.images.forEach((im) => fs.writeFileSync(path.join(o.out, `${name} - ${im.view}.${o.type === "jpeg" ? "jpg" : "png"}`), Buffer.from(im.data.split(",")[1], "base64")));
      delete r.images;
      fs.writeFileSync(path.join(o.out, `${name}.json`), JSON.stringify(r, null, 2));
      const ck = r.checks;
      console.log(`${name}: ${r.stats.parts} parts, ${o.views.length} pictures in ${((Date.now() - t0) / 1000).toFixed(1)} s` +
        (ck.unknownClasses.length ? `  UNKNOWN CLASSES: ${ck.unknownClasses.join(", ")}` : "") +
        (ck.drawnWithoutRealModel.length ? `  (no real model: ${ck.drawnWithoutRealModel.join(", ")})` : ""));
    } catch (e) { bad++; console.error(`${name}: FAILED ${e.message}`); }
  }
  await browser.close(); srv.close();
  process.exit(bad ? 1 : 0);
})();
