// Look at an exported Hangout room the way Roblox / Minecraft get it: draws hangout/export/<room>.json with plain
// boxes, cylinders and balls (pictures, signs, screens and tiled patterns on their faces) and saves a few views.
//
//   python server/server.py --local            (or any static server from the repo root on ACE_GAMES)
//   node tools/hangout_export_preview.mjs arcade [out folder]          -> <out>/<room>-1.png ... (default /tmp)
//
// Views: from the spawn, from each corner at eye height, and from above. Only for checking: nothing is written to the repo.
import { createRequire } from "module";
import path from "path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.ACE_GAMES || "http://localhost:5050";
const room = process.argv[2] || "arcade", out = process.argv[3] || "/tmp";

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on("pageerror", e => console.log("page error:", String(e).slice(0, 300)));
await page.goto(BASE + "/hangout/export/index.json");
const views = await page.evaluate(async ({ BASE, room }) => {
  const THREE = await import(BASE + "/shared/vendor/three-ace.min.js");
  const d = await (await fetch(`${BASE}/hangout/export/${room}.json`, { cache: "no-store" })).json();
  document.body.innerHTML = "";
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(1280, 800);
  r.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(r.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b0a10");
  scene.add(new THREE.HemisphereLight("#ffffff", "#444455", 1.6));
  for (const l of d.lights || []) { const p = new THREE.PointLight(l.c, l.i * 0.6, l.d, 1.2); p.position.fromArray(l.p); scene.add(p); }
  const loader = new THREE.TextureLoader();
  const tex = new Map();
  const getTex = (f, tile) => {
    const k = f + (tile ? tile.join("x") : "");
    if (!tex.has(k)) {
      const t = loader.load(`${BASE}/hangout/export/img/${f}`);
      t.colorSpace = THREE.SRGBColorSpace;
      if (tile) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(tile[0], tile[1]); }
      tex.set(k, t);
    }
    return tex.get(k);
  };
  for (const s of d.shapes) {
    let g;
    if (s.k === "cyl") g = new THREE.CylinderGeometry(s.rt != null ? 0.5 * s.rt : 0.5, 0.5, 1, 16);
    else if (s.k === "ball") g = new THREE.SphereGeometry(0.5, 16, 12);
    else g = new THREE.BoxGeometry(1, 1, 1);
    const col = s.tc && !s.img ? s.tc : s.c;
    const opts = { color: s.img ? "#ffffff" : col, transparent: (s.o ?? 1) < 1, opacity: s.o ?? 1 };
    const m = s.e ? new THREE.MeshBasicMaterial(opts) : new THREE.MeshStandardMaterial({ ...opts, roughness: 0.8, metalness: s.mt === "metal" ? 0.5 : 0 });
    if (s.img) {
      // the picture goes on the face it shows on: a flat box is thin along one axis, so all its big faces get it
      const t = getTex(s.img, s.kind === "tile" ? (s.s[0] >= s.s[1] ? s.tile : [s.tile[1], s.tile[0]]) : null);
      m.map = t; if (s.kind !== "tile") m.transparent = true;
      if (s.k === "mesh") m.color.set(s.c);
    }
    const o = new THREE.Mesh(g, m);
    o.position.fromArray(s.p); o.quaternion.fromArray(s.q); o.scale.fromArray(s.s.map(x => Math.max(x, 0.005)));
    scene.add(o);
  }
  // (texts[] repeat signs that are already shapes with img, so they aren't drawn twice)
  await new Promise(res => setTimeout(res, 2500));
  const cam = new THREE.PerspectiveCamera(70, 1280 / 800, 0.05, 400);
  const b = d.bounds, cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const mx = b.max[0] - 1, mz = b.max[2] - 1, nx = b.min[0] + 1, nz = b.min[2] + 1;
  const sp = d.spawn.p;
  const shots = [
    [[sp[0], 1.7, sp[2]], [sp[0] + Math.sin(d.spawn.yaw) * 5, 1.5, sp[2] + Math.cos(d.spawn.yaw) * 5]],
    [[mx, 2.2, mz], [cx, 1, cz]], [[nx, 2.2, mz], [cx, 1, cz]], [[mx, 2.2, nz], [cx, 1, cz]], [[nx, 2.2, nz], [cx, 1, cz]],
    [[cx, Math.min(b.max[1] - 0.3, 14), cz + 0.01], [cx, 0, cz]],
  ];
  const urls = [];
  for (const [p, at] of shots) {
    cam.position.fromArray(p); cam.lookAt(...at); cam.updateMatrixWorld();
    // hide the ceiling for the view from above
    scene.traverse(o => { if (o.isMesh && p[1] > 4) o.visible = !(o.position.y > b.max[1] - 0.8 && o.scale.x * o.scale.z > 20); });
    r.render(scene, cam);
    urls.push(r.domElement.toDataURL("image/png"));
  }
  window.__extra = { THREE, r, scene, cam };
  return urls;
}, { BASE, room });
const fs = await import("fs");
views.forEach((u, i) => fs.writeFileSync(path.join(out, `${room}-${i + 1}.png`), Buffer.from(u.split(",")[1], "base64")));
// extra close-ups: ACE_LOOK="x,y,z>x,y,z;..."
if (process.env.ACE_LOOK) {
  const list = process.env.ACE_LOOK.split(";").map(s => s.split(">").map(v => v.split(",").map(Number)));
  const more = await page.evaluate(list => list.map(([p, at]) => {
    const { r, scene, cam } = window.__extra;
    scene.traverse(o => { if (o.isMesh) o.visible = true; });
    cam.position.set(...p); cam.lookAt(...at); cam.updateMatrixWorld(); r.render(scene, cam);
    return r.domElement.toDataURL("image/png");
  }), list);
  more.forEach((u, i) => fs.writeFileSync(path.join(out, `${room}-look${i + 1}.png`), Buffer.from(u.split(",")[1], "base64")));
}
console.log(`saved ${views.length} views of ${room} in ${out}`);
await browser.close();
