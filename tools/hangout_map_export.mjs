// Export every ACE Hangout room as plain shapes, for the Roblox experience and the Minecraft plugin to rebuild.
//
//   python server/server.py --local          (in another window: the games server, http://localhost:5050)
//   node tools/hangout_map_export.mjs [room ...]
//
// Writes hangout/export/index.json and hangout/export/<room>.json. Positions are Hangout metres, room-local (y up, the
// floor is y = 0, facing 0 looks towards +z, same handedness as Roblox). Format (shared with the Minecraft thread):
//   {id, name, v, bounds: {min, max}, spawn: {p, yaw},
//    shapes: [{k: "box"|"cyl"|"ball"|"mesh", p: [x,y,z] centre, q: [qx,qy,qz,qw], s: [sx,sy,sz] full size,
//              rt (cyl: top radius / bottom radius, 1 = straight), c: "#rrggbb", o: opacity, e: 1 when it glows,
//              mt: "metal"|"glass"|"wood"|"fabric"|"stone"|"plastic", tex: true when it shows a picture,
//              tc: "#rrggbb" the picture's average colour times the tint (use it instead of c when it's there)}],
//    texts: [{p, q, w, h, text: ["line", ...], c, bg, img?, face?}],  words drawn on signs (the face looks along local +z)
//    img: "<sha1>.png" in hangout/export/img/ (max 512 px), on flat textured shapes (thinnest side < 0.15 m) and
//    texts: the picture/sign/screen as it looks in the Hangout; face: [nx,ny,nz] room-local normal it shows on;
//    kind: "sign" (words), "picture" (painting, poster, photo) or "screen" (redraws itself: live boards, cabinet screens)
//    or "tile" (a repeating pattern: carpet, wallpaper; tile: [repeats along the shape's longer side, along the other],
//    tileSize: [metres per tile, same order]; put it on as a repeating texture, not stretched)
//    part: 1 on boxes that together make up a model (sofas, chairs, plants: its shape in blocks, one set per colour)
//    doors: [{to, id, label, p, yaw, w, h, arrive: {p, yaw}}], seats: [{p, yaw}],
//    uses: [{p, r, label, game?, table?, felt?}],    felt = a Card Room felt id (p1 p2 c1 c2) that live games sit on;
//                                                    game = cabinet game id, table = casino room code
//    lights: [{p, c, i (three.js intensity), d (reach, metres), spot?: [x,y,z] aimed at, a?: cone angle}]}
// Tori, tubes and lathes (rings, ropes, cups) come out as short cylinders; capsules as cylinders, other solids as balls.
// "mesh" is anything else (an extruded shape, a loaded model): its oriented bounding box.
// Merged furniture (kit batches, decor, studio sets) is split back into its boxes and cylinders by watching the
// geometries as they're merged (see patch() below), so nothing is lost to merging.
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "..", "hangout", "export");
const BASE = process.env.ACE_GAMES || "http://localhost:5050";
const SKIP = new Set(["mcworld"]);           // the shared build world comes from the Minecraft link itself

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
page.on("pageerror", e => console.log("page error:", String(e).slice(0, 300)));
page.on("console", m => { if (process.env.DBG && (m.type() === "error" || m.type() === "warning")) console.log("console:", m.text().slice(0, 300)); });
await page.goto(BASE + "/hangout/?export=1");
await page.waitForFunction(() => window.hangout && window.hangout.room, null, { timeout: 60000 });
await page.waitForTimeout(1500);

// ---- In the page: watch geometry, then read rooms ----------------------------------------------------------------
await page.evaluate(() => {
  const { THREE } = window.hangout;
  const G = THREE.BufferGeometry.prototype;
  // Torus, tube and lathe count too, so a batch with a chandelier ring or a velvet rope in it still splits into its parts
  // (they become short cylinders, see prim() in exportRoom) instead of one box the size of the whole batch.
  const PRIM = new Set(["BoxGeometry", "CylinderGeometry", "ConeGeometry", "IcosahedronGeometry", "SphereGeometry", "PlaneGeometry", "CircleGeometry",
    "DodecahedronGeometry", "OctahedronGeometry", "TetrahedronGeometry", "CapsuleGeometry", "RingGeometry", "TorusGeometry", "TubeGeometry", "LatheGeometry"]);
  const src = g => g.userData.aceSrc || (PRIM.has(g.type) ? { type: g.type, params: { ...g.parameters } } : null);
  const pending = [];
  window.__acePending = pending;
  const apply = G.applyMatrix4;
  G.applyMatrix4 = function (m) {
    const s = src(this);
    if (s) {
      this.userData.aceSrc = s;
      this.userData.aceM = (this.userData.aceM ? m.clone().multiply(this.userData.aceM) : m.clone());
    }
    return apply.call(this, m);
  };
  const copyTo = (from, to) => {
    const s = src(from);
    if (s && to !== from) {
      to.userData.aceSrc = s;
      if (from.userData.aceM) to.userData.aceM = from.userData.aceM.clone();
    }
    return to;
  };
  const toNI = G.toNonIndexed;
  G.toNonIndexed = function () { return copyTo(this, toNI.call(this)); };
  const clone = G.clone;
  G.clone = function () { return copyTo(this, clone.call(this)); };
  const dispose = G.dispose;
  G.dispose = function () {
    if (this.userData.aceM && this.userData.aceSrc && !this.userData.aceDone) {
      this.userData.aceDone = true;
      pending.push({ src: this.userData.aceSrc, m: this.userData.aceM.clone(), n: this.attributes.position ? this.attributes.position.count : 0 });
    }
    return dispose.call(this);
  };
  const add = THREE.Object3D.prototype.add;
  THREE.Object3D.prototype.add = function (...objs) {
    for (const o of objs) {
      if (o && o.isMesh && !src(o.geometry) && pending.length) {
        const n = o.geometry.attributes.position ? o.geometry.attributes.position.count : -1;
        let sum = 0, k = pending.length;
        // take the pending parts from the end until their vertices add up to this mesh's
        while (k > 0 && sum < n) { k--; sum += pending[k].n; }
        if (sum === n) o.userData.aceParts = pending.splice(k);
        pending.length = 0;
      }
    }
    return add.apply(this, objs);
  };
  // Words drawn on canvases (signs, plaques, screens)
  const fill = CanvasRenderingContext2D.prototype.fillText;
  // Roblox (and Minecraft servers) don't allow off-site links anywhere, pictures included: words that are or name a
  // website, app or social site are left off every exported picture (the web Hangout itself is unchanged).
  const LINK = /(https?:|www\.|\.(com|lol|gg|net|org|io|tv|co|app|me)\b|aceclan|discord|youtube|youtu\.be|twitch|twitter|facebook|guilded|tiktok|instagram|reddit|steam)/i;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
    const c = this.canvas;
    if (LINK.test(String(text))) { (c.__aceLinks ||= []).push(String(text)); return; }
    if (c) {
      const t = String(text).trim();
      if (t) (c.__aceTexts ||= []).push({ t, y, size: parseFloat(this.font) || 12, colour: typeof this.fillStyle === "string" ? this.fillStyle : null });
    }
    return fill.call(this, text, x, y, ...rest);
  };
  const stroke = CanvasRenderingContext2D.prototype.strokeText;
  CanvasRenderingContext2D.prototype.strokeText = function (text, ...rest) {
    if (LINK.test(String(text))) return;
    return stroke.call(this, text, ...rest);
  };
  // What a cabinet or table opens, when its "use" runs
  window.__aceLaunch = null;
  window.hangout.engine.launch = (game, title) => { window.__aceLaunch = { game, title }; };
});

const rooms = await page.evaluate(() => [...document.querySelectorAll("*")].length && window.hangout.engine.areas
  ? window.hangout.engine.areas() : null);
const list = rooms || JSON.parse(fs.readFileSync(path.join(HERE, "..", "hangout", "rooms", "rooms.json"), "utf8")).rooms;
const want = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const index = [];

// Pictures (paintings, posters, signs, screens): the page hands back PNG data URLs keyed "@n"; each is saved once as
// hangout/export/img/<sha1>.png and the "@n" on shapes and texts becomes that file name.
const IMG = path.join(OUT, "img");
fs.mkdirSync(IMG, { recursive: true });
const picFile = new Map();
function savePics(data) {
  for (const [key, url] of Object.entries(data.pics || {})) {
    const buf = Buffer.from(url.split(",")[1], "base64");
    const name = crypto.createHash("sha1").update(buf).digest("hex") + ".png";
    if (!fs.existsSync(path.join(IMG, name))) fs.writeFileSync(path.join(IMG, name), buf);
    picFile.set(key, name);
  }
  delete data.pics;
  for (const x of [...data.shapes, ...data.texts]) if (x.img) { const f = picFile.get(x.img); if (f) x.img = f; else { delete x.img; delete x.face; } }
}

for (const r of list) {
  const id = r.id;
  if (SKIP.has(id) || (want.length && !want.includes(id))) continue;
  process.stdout.write(`${id} ... `);
  try {
    await page.evaluate(async id => {
      window.__acePending.length = 0;
      await window.hangout.reload(id);                 // throw away anything built before the hooks
      if (window.hangout.area !== id) await window.hangout.enter(id);
    }, id);
    await page.waitForFunction(id => window.hangout.area === id && window.hangout.room, id, { timeout: 60000 });
    // rooms that fill in after loading (pictures, data boards): wait until the mesh count stops changing
    let last = -1;
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(1000);
      const n = await page.evaluate(() => { let n = 0; window.hangout.room.root.traverse(o => { if (o.isMesh) n++; }); return n; });
      if (process.env.DBG) console.log(" meshes", n);
      if (n === last && i >= 7) break;
      last = n;
    }
    const data = await page.evaluate(exportRoom, { id, name: r.name, v: r.v });
    // canvases that get redrawn on their own are live screens (kit.canvas fps, data boards, cabinet screens)
    await page.waitForTimeout(2500);
    const live = new Set(await page.evaluate(() => Object.entries(window.__acePicTex || {})
      .filter(([, x]) => x.map.version !== x.v).map(([k]) => k)));
    for (const x of [...data.shapes, ...data.texts]) if (x.img && live.has(x.img)) x.kind = "screen";
    savePics(data);
    if (id === "cardroom") {
      // the Card Room's felts: live poker and canasta games sit on these (server/worlds.py tables(), "table": felt id)
      const felts = await page.evaluate(async () => (await import("/hangout/rooms/cardroom.js?export")).TDEF);
      for (const f of felts || []) data.uses.push({ p: [f.x, 0, f.z], r: 2.4, label: `${f.name}`, felt: f.id, game: f.game });
    }
    fs.writeFileSync(path.join(OUT, id + ".json"), JSON.stringify(data));
    index.push({ id, name: r.name, v: r.v, shapes: data.shapes.length, bounds: data.bounds });
    console.log(`${data.lights.length} lights, ${data.shapes.length} shapes, ${data.texts.length} texts, ${data.doors.length} doors, ${data.seats.length} seats, ${data.uses.length} uses`);
  } catch (e) {
    console.log("FAILED", String(e).slice(0, 300));
  }
}
const old = fs.existsSync(path.join(OUT, "index.json")) ? JSON.parse(fs.readFileSync(path.join(OUT, "index.json"), "utf8")) : { rooms: [] };
const merged = new Map(old.rooms.map(x => [x.id, x]));
for (const x of index) merged.set(x.id, x);
const order = list.map(x => x.id);
fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify({
  start: "lounge", units: "metres", made: new Date().toISOString(),
  rooms: [...merged.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
}, null, 1));
await browser.close();

// ---- Runs in the page: one room -> plain data -------------------------------------------------------------------
function exportRoom({ id, name, v }) {
  const H = window.hangout, { THREE } = H, R = H.room;
  const root = R.root;
  root.updateMatrixWorld(true);
  // Animated screens are saved as one still: draw them all at the same moment, where the slow glows (PRESS START on
  // the cabinets) are at full brightness, so no picture catches a screen half faded out.
  for (const sc of R.screens || []) { try { sc.t = Math.PI / 4.4; sc.redraw(); } catch { /* */ } }
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const r3 = x => Math.round(x * 1000) / 1000;
  const r4 = x => Math.round(x * 10000) / 10000;
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  const shapes = [], texts = [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const grow = (p, s) => { for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i] - s / 2); max[i] = Math.max(max[i], p[i] + s / 2); } };

  const hex = c => "#" + c.getHexString();
  // The average colour of a texture (a canvas or a loaded picture), sampled once per image
  const avgCache = window.__aceAvg || (window.__aceAvg = new Map());
  function average(img) {
    if (!img) return null;
    if (avgCache.has(img)) return avgCache.get(img);
    let out = null;
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data;
      let r = 0, gg = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3] / 255;
        if (a < 0.1) continue;
        r += d[i] * a; gg += d[i + 1] * a; b += d[i + 2] * a; n += a;
      }
      if (n > 0) out = new THREE.Color(r / n / 255, gg / n / 255, b / n / 255);   // sRGB values
    } catch { out = null; }
    avgCache.set(img, out);
    return out;
  }
  // A picture's PNG (max 512 px on the long side), once per image. Tiled textures (repeat > 1) and videos aren't pictures.
  const picKey = window.__acePicKey || (window.__acePicKey = new Map());
  const pics = {};
  function pic(map, tiled) {
    const img = map && map.image;
    if (!img || (typeof HTMLVideoElement !== "undefined" && img instanceof HTMLVideoElement)) return null;
    if (!tiled && map.repeat && (map.repeat.x > 1.01 || map.repeat.y > 1.01)) return null;
    if (picKey.has(img)) { const k = picKey.get(img); if (k && !(k in pics) && window.__acePicUrl[k]) pics[k] = window.__acePicUrl[k]; return k; }
    let key = null;
    try {
      const w0 = img.naturalWidth || img.videoWidth || img.width, h0 = img.naturalHeight || img.videoHeight || img.height;
      if (w0 >= 8 && h0 >= 8) {
        const k = Math.min(1, 512 / Math.max(w0, h0));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
        const g = c.getContext("2d");
        if (map.flipY === false) { g.translate(0, c.height); g.scale(1, -1); }   // keep every picture upright
        g.drawImage(img, 0, 0, c.width, c.height);
        window.__acePicUrl ||= {};
        key = "@" + (picKey.size + 1);
        window.__acePicUrl[key] = c.toDataURL("image/png");
        pics[key] = window.__acePicUrl[key];
        (window.__acePicTex ||= {})[key] = { map, v: map.version };
      }
    } catch { key = null; }
    picKey.set(img, key);
    return key;
  }
  // sign (words on it), picture (painting, poster, photo) or screen (a canvas that redraws itself)
  const screenImgs = new Set((R.screens || []).map(x => x.canvas));
  const kindOf = map => screenImgs.has(map.image) ? "screen" : map.image && map.image.__aceTexts ? "sign" : "picture";
  // which way a flat picture faces: its thin axis, turned towards the middle of the room for boxes (planes face +z)
  function facing(s, plane) {
    const i = plane ? 2 : s.indexOf(Math.min(...s));
    const n = new THREE.Vector3(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0).applyQuaternion(Q);
    if (!plane && n.dot(new THREE.Vector3(-P.x, 0, -P.z)) < 0) n.negate();
    return [r3(n.x), r3(n.y), r3(n.z)];
  }
  function look(mat) {
    const out = { c: "#888888", o: 1, e: 0, mt: "plastic" };
    if (!mat) return out;
    if (mat.color) out.c = hex(mat.color);
    if (mat.userData && mat.userData.glow || mat.isMeshBasicMaterial) out.e = 1;
    if (mat.emissive && mat.emissiveIntensity > 0.25 && mat.emissive.getHex() !== 0) { out.e = 1; out.c = hex(mat.emissive); }
    if (mat.transparent || mat.opacity < 1) out.o = r3(mat.opacity ?? 1);
    // the material as the room made it: look.js tones every room's shine down afterwards, which would turn brass and
    // gold into plastic and glass into frosted panels here
    const made = (mat.userData && mat.userData.ungraded) || mat;
    if ((made.metalness ?? 0) > 0.35) out.mt = "metal";
    else if (out.o < 0.6 && (made.roughness ?? 1) < 0.4) out.mt = "glass";
    if (mat.map) {
      out.tex = true;
      const avg = average(mat.map.image);
      if (avg) {
        // texture colour (sRGB) times the tint (sRGB of the material colour)
        const t = {};
        new THREE.Color(out.c).getRGB(t, THREE.SRGBColorSpace);
        const to = x => Math.max(0, Math.min(255, Math.round(x * 255))).toString(16).padStart(2, "0");
        out.tc = "#" + to(avg.r * t.r) + to(avg.g * t.g) + to(avg.b * t.b);
      }
    }
    return out;
  }
  function emit(kind, m, params, mat, extra) {
    // m: room-local matrix of a unit-placed primitive
    m.decompose(P, Q, S);
    let s;
    const plane = kind === "plane";
    if (kind === "box") s = [params.width * S.x, params.height * S.y, params.depth * S.z];
    else if (kind === "plane") { kind = "box"; s = [params.width * S.x, params.height * S.y, 0.02]; }
    else if (kind === "cyl") s = [Math.max(params.radiusTop, params.radiusBottom) * 2 * S.x, params.height * S.y, Math.max(params.radiusTop, params.radiusBottom) * 2 * S.z];
    else if (kind === "disc") { kind = "cyl"; s = [params.radius * 2 * S.x, 0.02, params.radius * 2 * S.y]; Q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)); }
    else s = [params.radius * 2 * S.x, params.radius * 2 * S.y, params.radius * 2 * S.z];
    if (!(s[0] > 0.004 && s[1] > 0.004 && s[2] > 0.004) && !(kind === "box")) return;
    if (s.some(x => !isFinite(x))) return;
    const o = { k: kind, p: [r3(P.x), r3(P.y), r3(P.z)], q: [r4(Q.x), r4(Q.y), r4(Q.z), r4(Q.w)], s: s.map(r3), ...look(mat), ...extra };
    if (o.tex && (kind === "box") && Math.min(...s) < 0.15 && Math.max(...s) >= 0.12 && Math.max(...s) < 12) {
      const k = pic(mat.map);
      if (k) { o.img = k; o.face = facing(s, plane); o.kind = kindOf(mat.map); }
    }
    // a repeating pattern (carpets, wallpaper, floorboards) on a flat floor or wall: the tile as a picture, and how many
    // times it repeats across the shape's two long sides (tile: [along the wider side, along the other])
    if (o.tex && !o.img && kind === "box" && Math.min(...s) < 0.15 && mat.map && mat.map.repeat &&
      (mat.map.repeat.x > 1.01 || mat.map.repeat.y > 1.01)) {
      const k = pic(mat.map, true);
      if (k) {
        o.img = k; o.face = facing(s, plane); o.kind = "tile";
        const long = [...s].sort((a, b) => b - a);
        // planes map u along their width (first size) and v along their height (second size)
        const ru = mat.map.repeat.x, rv = mat.map.repeat.y;
        o.tile = s[0] >= s[1] ? [r3(ru), r3(rv)] : [r3(rv), r3(ru)];
        o.tileSize = [r3(long[0] / o.tile[0]), r3(long[1] / o.tile[1])];
      }
    }
    if (kind === "cyl" && params.radiusBottom !== params.radiusTop) o.rt = r3(params.radiusTop / Math.max(params.radiusBottom, 1e-4));
    if (o.o === 1) delete o.o;
    if (!o.e) delete o.e;
    if (o.mt === "plastic") delete o.mt;
    shapes.push(o);
    for (const cx of [-0.5, 0.5]) for (const cy of [-0.5, 0.5]) for (const cz of [-0.5, 0.5]) {
      const v = new THREE.Vector3(cx * s[0], cy * s[1], cz * s[2]).applyQuaternion(Q).add(P);
      grow([v.x, v.y, v.z], 0);
    }
  }
  // A cylinder between two points of a geometry (radius r0 at a, r1 at b), placed by the geometry's matrix m
  const UP = new THREE.Vector3(0, 1, 0);
  function between(m, a, b, r0, r1, mat, extra) {
    if (r1 > r0) [a, b, r0, r1] = [b, a, r1, r0];      // wide end at the bottom, so rt stays 0..1
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    if (len < 0.004) return;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().divideScalar(len));
    const mm = m.clone().multiply(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    emit("cyl", mm, { radiusTop: r1, radiusBottom: r0, height: len }, mat, extra);
  }
  function prim(src, m, mat, extra) {
    const t = src.type, pa = src.params;
    if (t === "BoxGeometry") emit("box", m, pa, mat, extra);
    else if (t === "CylinderGeometry") emit("cyl", m, pa, mat, extra);
    else if (t === "ConeGeometry") emit("cyl", m, { radiusTop: 0, radiusBottom: pa.radius, height: pa.height }, mat, extra);
    else if (t === "CapsuleGeometry") emit("cyl", m, { radiusTop: pa.radius, radiusBottom: pa.radius, height: (pa.height ?? pa.length ?? 1) + pa.radius * 2 }, mat, extra);
    else if (/^(Icosahedron|Sphere|Dodecahedron|Octahedron|Tetrahedron)Geometry$/.test(t)) emit("ball", m, { radius: pa.radius ?? 1 }, mat, extra);
    else if (t === "PlaneGeometry") emit("plane", m, pa, mat, extra);
    else if (t === "CircleGeometry") emit("disc", m, pa, mat, extra);
    else if (t === "RingGeometry") emit("disc", m, { radius: pa.outerRadius }, mat, extra);
    else if (t === "TorusGeometry") {
      // a ring of short cylinders round the torus's circle (it lies in its own x-y plane)
      const arc = pa.arc ?? Math.PI * 2, n = Math.max(3, Math.min(16, Math.round((pa.tubularSegments || 12) * arc / (Math.PI * 2))));
      const pt = a => new THREE.Vector3(Math.cos(a) * pa.radius, Math.sin(a) * pa.radius, 0);
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * arc, a1 = ((i + 1) / n) * arc, grow = 1 + pa.tube / Math.max(pa.radius, 1e-3) * 0.5;
        const c = pt((a0 + a1) / 2), h = pt(a1).sub(pt(a0)).multiplyScalar(grow / 2);   // a little longer, so joints close
        between(m, c.clone().sub(h), c.clone().add(h), pa.tube, pa.tube, mat, extra);
      }
    } else if (t === "TubeGeometry") {
      // short straight cylinders along the curve
      const path = pa.path, n = Math.max(1, Math.min(8, pa.tubularSegments || 8));
      if (!path || !path.getPointAt) return;
      for (let i = 0; i < n; i++) between(m, path.getPointAt(i / n), path.getPointAt((i + 1) / n), pa.radius, pa.radius, mat, extra);
    } else if (t === "LatheGeometry") {
      // the outline turned round y: a stack of cones, one per step that goes up (steps going down are the inside)
      const pts = pa.points || [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        if (b.y - a.y < 0.002 || Math.max(a.x, b.x) < 0.002) continue;
        between(m, new THREE.Vector3(0, a.y, 0), new THREE.Vector3(0, b.y, 0), Math.max(a.x, 0.001), Math.max(b.x, 0.001), mat, extra);
      }
    }
  }
  function obb(mesh, m, mat) {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox;
    if (!bb || bb.isEmpty()) return;
    const c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
    // a model whose box is big in two directions is many things merged (chandeliers, garlands): its box would be a
    // solid slab across the room, so it's left out
    { const e = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); mm.decompose(e, q, sc);
      const d = [sz.x * sc.x, sz.y * sc.y, sz.z * sc.z].sort((a, b) => b - a);
      if (d[1] > 3) return; }
    // a real model (sofas, armchairs, plants, lamps, speakers): blocks that follow its shape, not one box round it
    if (voxels(mesh, m, mat)) return;
    emit("box", mm, { width: Math.max(sz.x, 0.01), height: Math.max(sz.y, 0.01), depth: Math.max(sz.z, 0.01) }, mat, { k2: "mesh" });
    shapes[shapes.length - 1].k = "mesh";
  }
  // A model as blocks: its triangles are drawn into a grid (about 14 cells on its longest side, never under 5 cm), the
  // inside is filled, and the cells are merged into as few boxes as possible. Each part of a model (its fabric, its
  // wood) is done on its own, so the colours stay where they were. Only the triangles a part really uses count (glTF
  // parts often share one vertex list, so their bounding boxes are all the whole model). Kind "box", part: 1.
  function voxels(mesh, m, mat) {
    const g = mesh.geometry, pos = g.attributes.position;
    if (!pos || pos.count < 12) return false;
    m.decompose(P, Q, S);
    const sc = [Math.abs(S.x), Math.abs(S.y), Math.abs(S.z)];
    const idx = g.index, start = g.drawRange.start || 0;
    const end = Math.min(idx ? idx.count : pos.count, g.drawRange.count === Infinity ? Infinity : start + g.drawRange.count);
    const vi = i => (idx ? idx.getX(i) : i);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) {
      const v = vi(i);
      for (let a = 0; a < 3; a++) { const x = pos.getComponent(v, a); if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; }
    }
    if (!(hi[0] >= lo[0])) return false;
    const key = sc.map(x => x.toFixed(3)).join(",") + "|" + start + "|" + end;
    const cache = g.userData.aceVox || (g.userData.aceVox = {});
    let boxes = cache[key];
    if (!boxes) {
      const world = [0, 1, 2].map(a => (hi[a] - lo[a]) * sc[a]);
      let cell = Math.max(0.05, Math.max(...world) / 14);
      for (let tries = 0; tries < 4 && !boxes; tries++, cell *= 1.35) boxes = carve(cell);
      cache[key] = boxes || [];
    }
    if (!boxes || !boxes.length) return false;
    for (const b of boxes) {
      const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation(b[0], b[1], b[2]));
      emit("box", mm, { width: b[3], height: b[4], depth: b[5] }, mat, { part: 1 });
    }
    return true;

    function carve(cell) {
      const n = [0, 1, 2].map(a => Math.max(1, Math.min(40, Math.ceil((hi[a] - lo[a]) * sc[a] / cell - 1e-6))));
      const cs = [0, 1, 2].map(a => Math.max((hi[a] - lo[a]) / n[a], 1e-6));    // a cell's size in the model's own units
      const N = n[0] * n[1] * n[2], id = (x, y, z) => x + n[0] * (y + n[1] * z);
      const full = new Uint8Array(N);
      const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), X = new THREE.Vector3();
      const mark = p => {
        const x = Math.min(n[0] - 1, Math.max(0, Math.floor((p.x - lo[0]) / cs[0])));
        const y = Math.min(n[1] - 1, Math.max(0, Math.floor((p.y - lo[1]) / cs[1])));
        const z = Math.min(n[2] - 1, Math.max(0, Math.floor((p.z - lo[2]) / cs[2])));
        full[id(x, y, z)] = 1;
      };
      const span = (u, v) => Math.hypot((u.x - v.x) / cs[0], (u.y - v.y) / cs[1], (u.z - v.z) / cs[2]);
      for (let i = start; i + 2 < end; i += 3) {
        A.fromBufferAttribute(pos, vi(i)); B.fromBufferAttribute(pos, vi(i + 1)); C.fromBufferAttribute(pos, vi(i + 2));
        const k = Math.min(200, Math.ceil(Math.max(span(A, B), span(B, C), span(C, A)) * 2) + 1);
        for (let u = 0; u <= k; u++) for (let w = 0; w <= k - u; w++) {
          const a = u / k, b = w / k;
          X.set(A.x + (B.x - A.x) * a + (C.x - A.x) * b, A.y + (B.y - A.y) * a + (C.y - A.y) * b, A.z + (B.z - A.z) * a + (C.z - A.z) * b);
          mark(X);
        }
      }
      // fill the inside: every empty cell the outside can't reach
      const out = new Uint8Array(N), stack = [];
      const seed = (x, y, z) => { const j = id(x, y, z); if (!full[j] && !out[j]) { out[j] = 1; stack.push(j); } };
      for (let x = 0; x < n[0]; x++) for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++)
        if (x === 0 || y === 0 || z === 0 || x === n[0] - 1 || y === n[1] - 1 || z === n[2] - 1) seed(x, y, z);
      while (stack.length) {
        const j = stack.pop(), x = j % n[0], y = Math.floor(j / n[0]) % n[1], z = Math.floor(j / (n[0] * n[1]));
        if (x > 0) seed(x - 1, y, z); if (x < n[0] - 1) seed(x + 1, y, z);
        if (y > 0) seed(x, y - 1, z); if (y < n[1] - 1) seed(x, y + 1, z);
        if (z > 0) seed(x, y, z - 1); if (z < n[2] - 1) seed(x, y, z + 1);
      }
      for (let j = 0; j < N; j++) if (!out[j]) full[j] = 1;
      // merge: grow each box along x, then y, then z while every cell it takes is full and free
      const used = new Uint8Array(N), boxes = [];
      for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
        if (!full[id(x, y, z)] || used[id(x, y, z)]) continue;
        let x1 = x; while (x1 + 1 < n[0] && full[id(x1 + 1, y, z)] && !used[id(x1 + 1, y, z)]) x1++;
        const rowOk = (yy, zz) => { for (let xx = x; xx <= x1; xx++) if (!full[id(xx, yy, zz)] || used[id(xx, yy, zz)]) return false; return true; };
        let y1 = y; while (y1 + 1 < n[1] && rowOk(y1 + 1, z)) y1++;
        const layerOk = zz => { for (let yy = y; yy <= y1; yy++) if (!rowOk(yy, zz)) return false; return true; };
        let z1 = z; while (z1 + 1 < n[2] && layerOk(z1 + 1)) z1++;
        for (let zz = z; zz <= z1; zz++) for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) used[id(xx, yy, zz)] = 1;
        boxes.push([lo[0] + (x + x1 + 1) / 2 * cs[0], lo[1] + (y + y1 + 1) / 2 * cs[1], lo[2] + (z + z1 + 1) / 2 * cs[2],
          (x1 - x + 1) * cs[0], (y1 - y + 1) * cs[1], (z1 - z + 1) * cs[2]]);
        if (boxes.length > 90) return null;                 // too fine for this model: try bigger cells
      }
      return boxes;
    }
  }
  function textsOf(mesh, m, mat) {
    const img = mat && mat.map && mat.map.image;
    if (!img || !img.__aceTexts || !mesh.geometry.parameters) return;
    const pa = mesh.geometry.parameters;
    const w = pa.width, h = pa.height;
    if (!w || !h) return;
    m.decompose(P, Q, S);
    // the words, top to bottom, biggest first if they overlap; front face looks along local +z
    const seen = new Set(), lines = [];
    for (const t of [...img.__aceTexts].sort((a, b) => a.y - b.y)) if (!seen.has(t.t)) { seen.add(t.t); lines.push(t.t); }
    if (!lines.length) return;
    const first = img.__aceTexts.find(t => t.colour && /^#|^rgb/.test(t.colour));
    texts.push({ p: [r3(P.x), r3(P.y), r3(P.z)], q: [r4(Q.x), r4(Q.y), r4(Q.z), r4(Q.w)], w: r3(w * S.x), h: r3(h * S.y),
      text: lines.slice(0, 8), c: first ? first.colour : "#ffffff", bg: hex(mat.color || new THREE.Color("#222")) });
    const k = pic(mat.map);
    if (k) { const t = texts[texts.length - 1]; t.img = k; t.face = facing([1, 1, 0], true); t.kind = kindOf(mat.map); }
  }

  const PRIM_TYPES = /^(Box|Cylinder|Cone|Capsule|Icosahedron|Sphere|Dodecahedron|Octahedron|Tetrahedron|Plane|Circle|Ring|Torus|Tube|Lathe)Geometry$/;
  const lights = [];
  root.traverse(o => {
    // lights the graphics setting switched off to save the browser work (gfx.js, gfxOff) are still the room's lights
    if (!(o.isPointLight || o.isSpotLight) || (o.visible === false && !o.userData.gfxOff)) return;
    const v = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
    const l = { p: [r3(v.x), r3(v.y), r3(v.z)], c: hex(o.color), i: r3(o.intensity), d: r3(o.distance || 12) };
    if (o.isSpotLight) {
      const t = new THREE.Vector3().setFromMatrixPosition(o.target.matrixWorld).applyMatrix4(inv);
      l.spot = [r3(t.x), r3(t.y), r3(t.z)];
      l.a = r3(o.angle);
    }
    lights.push(l);
  });
  const people = new Set();
  root.traverse(o => { if (o.userData && (o.userData.avatar || o.userData.person)) o.traverse(x => people.add(x)); });
  root.traverse(o => {
    if (!o.isMesh || people.has(o) || o.isSkinnedMesh || o.userData.aceSkip) return;   // aceSkip: soft floor shadows
    let vis = true;
    for (let p = o; p && p !== root; p = p.parent) if (p.visible === false) { vis = false; break; }
    if (!vis) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const mat = mats[0];
    if (mat && (mat.visible === false || mat.opacity === 0 || mat.colorWrite === false)) return;
    const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    if (o.isInstancedMesh) {
      const im = new THREE.Matrix4();
      const s = o.userData.aceSrc || (o.geometry.parameters ? { type: o.geometry.type, params: o.geometry.parameters } : null);
      const ic = new THREE.Color();
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, im);
        const mm = local.clone().multiply(im);
        // per-instance colours (dance floor tiles, coloured batches): the tint times the instance's colour
        let extra;
        if (o.instanceColor) { o.getColorAt(i, ic); if (mat && mat.color) ic.multiply(mat.color); extra = { c: hex(ic) }; }
        if (s) prim(s, mm, mat, extra); else obb(o, mm, mat);
      }
      return;
    }
    if (o.userData.aceParts) {
      for (const part of o.userData.aceParts) prim(part.src, local.clone().multiply(part.m), mat);
      return;
    }
    const g = o.geometry;
    const s = g.userData.aceSrc || (g.parameters && g.type ? { type: g.type, params: g.parameters } : null);
    if (s && PRIM_TYPES.test(s.type)) {
      const m = g.userData.aceM ? local.clone().multiply(g.userData.aceM) : local;
      prim(s, m, mat, mat && mat.map ? { tex: true } : undefined);
      if (s.type === "PlaneGeometry") textsOf(o, m, mat);
    } else obb(o, local, mat);
  });

  // Doors, seats, spawns, cabinets and tables
  const yawQ = f => r3(f || 0);
  const doors = (R.doors || []).map(d => ({ to: d.to, id: d.id, label: d.label || d.to, open: d.open !== false,
    p: [r3(d.x), 0, r3(d.z)], yaw: yawQ(d.facing), arrive: d.arrive ? { p: [r3(d.arrive.x), 0, r3(d.arrive.z)], yaw: yawQ(d.arrive.facing) } : null }));
  const seats = (R.seats || []).map(s => ({ p: [r3(s.x), r3(s.h ?? 0.47), r3(s.z)], yaw: yawQ(s.facing) }));
  const uses = [];
  for (const u of R.uses || []) {
    const out = { p: [r3(u.x), 0, r3(u.z)], r: r3(u.r || 1.6), label: u.label || "Use" };
    if (u.facing != null) out.yaw = yawQ(u.facing);
    // run it with launching and panels caught, to learn what game or casino table it opens
    window.__aceLaunch = null;
    const before = new Set(document.querySelectorAll("iframe"));
    try { if (u.onUse && /Play|Sit|table|machine/i.test(out.label)) u.onUse(); } catch { /* a use that needs more than a click */ }
    if (window.__aceLaunch) out.game = window.__aceLaunch.game;
    if (/slots/i.test(out.label) && !out.table) out.table = "casino-slots";
    for (const f of document.querySelectorAll("iframe")) {
      if (before.has(f)) continue;
      const m = /[?&]t=([a-z0-9-]+)/.exec(f.getAttribute("src") || "");
      if (m) out.table = m[1];
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.querySelectorAll(".panel .close, [data-close]").forEach(b => { try { b.click(); } catch { /* */ } });
    uses.push(out);
  }
  const sp = (R.spawns || [])[0] || { x: 0, z: 0, facing: 0 };
  const b = R.bounds;
  return {
    id, name, v, units: "metres",
    bounds: { min: min.map(r3), max: max.map(r3) }, size: b ? { w: b.w, d: b.d, h: b.h } : null,
    spawn: { p: [r3(sp.x), 0, r3(sp.z)], yaw: yawQ(sp.facing) },
    shapes, texts, doors, seats, uses, lights, pics,
  };
}
