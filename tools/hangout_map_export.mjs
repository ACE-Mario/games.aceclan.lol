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
  function pic(map) {
    const img = map && map.image;
    if (!img || (typeof HTMLVideoElement !== "undefined" && img instanceof HTMLVideoElement)) return null;
    if (map.repeat && (map.repeat.x > 1.01 || map.repeat.y > 1.01)) return null;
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
  // A model (furniture kit props: plants, pots, lamps) cut into slices along its height: each slice becomes a cylinder
  // (round slices, tapered from its bottom outline to its top one) or a box, so a plant is a pot with leaves on top
  // instead of one blobby box or ball. Things too big or too small for that keep their bounding box.
  function sliced(mesh, m, mat) {
    const g = mesh.geometry, pos = g.attributes && g.attributes.position;
    if (!pos || pos.count < 12 || g.parameters || g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox;
    if (!bb || bb.isEmpty()) return false;
    const T = new THREE.Vector3(), TQ = new THREE.Quaternion(), TS = new THREE.Vector3();
    m.decompose(T, TQ, TS);
    const sz = bb.getSize(new THREE.Vector3()).toArray(), lo = bb.min.toArray();
    const ws = [sz[0] * Math.abs(TS.x), sz[1] * Math.abs(TS.y), sz[2] * Math.abs(TS.z)];
    const big = Math.max(...ws), mid = [...ws].sort((a, b) => b - a)[1];
    if (big < 0.25 || big > 4 || mid > 3) return false;
    const a = ws[1] >= 0.6 * big ? 1 : ws.indexOf(big);          // slice along the height unless it's lying down
    const [u, w] = [0, 1, 2].filter(i => i !== a);
    if (sz[a] < 1e-4) return false;
    const n = Math.max(2, Math.min(10, Math.round(ws[a] / 0.18)));
    const step = sz[a] / n;
    const box = () => ({ u0: Infinity, u1: -Infinity, w0: Infinity, w1: -Infinity, pts: [] });
    const sl = Array.from({ length: n }, box), edge = Array.from({ length: n + 1 }, box);
    const put = (b, pu, pw) => { b.u0 = Math.min(b.u0, pu); b.u1 = Math.max(b.u1, pu); b.w0 = Math.min(b.w0, pw); b.w1 = Math.max(b.w1, pw); b.pts.push(pu, pw); };
    const V = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const at = v => [v.x, v.y, v.z];
    const slot = y => Math.min(n - 1, Math.max(0, Math.floor((y - lo[a]) / step)));
    const idx = g.index ? g.index.array : null, tri = (idx ? idx.length : pos.count) / 3;
    for (let t = 0; t < tri; t++) {
      const P3 = [0, 1, 2].map(k => at(V[k].fromBufferAttribute(pos, idx ? idx[t * 3 + k] : t * 3 + k)));
      for (const p of P3) {
        put(sl[slot(p[a])], p[u], p[w]);
        const e = (p[a] - lo[a]) / step;
        if (Math.abs(e - Math.round(e)) < 1e-4) put(edge[Math.round(e)], p[u], p[w]);
      }
      for (const [p, q] of [[P3[0], P3[1]], [P3[1], P3[2]], [P3[2], P3[0]]]) {
        const ya = Math.min(p[a], q[a]), yb = Math.max(p[a], q[a]);
        for (let k = Math.ceil((ya - lo[a]) / step); k <= n && lo[a] + k * step <= yb; k++) {
          const y = lo[a] + k * step;
          if (y <= ya || y >= yb) continue;
          const f = (y - p[a]) / (q[a] - p[a]), pu = p[u] + (q[u] - p[u]) * f, pw = p[w] + (q[w] - p[w]) * f;
          put(edge[k], pu, pw);
          if (k > 0) put(sl[k - 1], pu, pw);
          if (k < n) put(sl[k], pu, pw);
        }
      }
    }
    // join neighbouring slices that are the same size, then emit
    const parts = [];
    for (let k = 0; k < n; k++) {
      const s = sl[k];
      if (!(s.u1 > s.u0) || !(s.w1 > s.w0)) continue;
      const cu = (s.u0 + s.u1) / 2, cw = (s.w0 + s.w1) / 2, hu = (s.u1 - s.u0) / 2, hw = (s.w1 - s.w0) / 2;
      let far = 0;
      for (let i = 0; i < s.pts.length; i += 2) far = Math.max(far, Math.hypot((s.pts[i] - cu) / hu, (s.pts[i + 1] - cw) / hw));
      const ext = b => b.u1 > b.u0 ? ((b.u1 - b.u0) / (s.u1 - s.u0) + (b.w1 - b.w0) / (s.w1 - s.w0)) / 2 : 0;
      const part = { k0: k, k1: k + 1, cu, cw, du: s.u1 - s.u0, dw: s.w1 - s.w0, round: far < 1.2,
        rb: Math.min(1, ext(edge[k])), rt: Math.min(1, ext(edge[k + 1])) };
      const prev = parts[parts.length - 1];
      const same = (x, y) => Math.abs(x - y) <= 0.06 * Math.max(x, y);
      if (prev && prev.k1 === k && prev.round === part.round && same(prev.du, part.du) && same(prev.dw, part.dw) &&
          same(prev.cu, part.cu) && same(prev.cw, part.cw) && prev.rt > 0.9 && part.rb > 0.9 && part.rt > 0.9) { prev.k1 = k + 1; prev.rt = part.rt; continue; }
      parts.push(part);
    }
    if (!parts.length) return false;
    // local frame: slice axis a becomes the shape's y
    const rot = a === 1 ? new THREE.Matrix4() : a === 0 ? new THREE.Matrix4().makeRotationZ(-Math.PI / 2) : new THREE.Matrix4().makeRotationX(Math.PI / 2);
    for (const p of parts) {
      const c = [0, 0, 0];
      c[a] = lo[a] + (p.k0 + p.k1) / 2 * step; c[u] = p.cu; c[w] = p.cw;
      const h = (p.k1 - p.k0) * step;
      // after rot, local x is axis u (or w) and local z the other: pick sizes to match
      const xu = new THREE.Vector3(1, 0, 0).applyMatrix4(rot), sx = Math.abs(xu.getComponent(u)) > 0.5 ? p.du : p.dw, sz2 = sx === p.du ? p.dw : p.du;
      const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation(c[0], c[1], c[2])).multiply(rot)
        .multiply(new THREE.Matrix4().makeScale(Math.max(sx, 0.004), Math.max(h, 0.004), Math.max(sz2, 0.004)));
      if (p.round) {
        let rb = Math.max(p.rb, 0.05), rt = Math.max(p.rt, 0.05);
        if (Math.max(rb, rt) < 0.85) rb = rt = 1;               // bulges in the middle: a straight cylinder covers it
        const k = Math.max(rb, rt);
        mm.multiply(new THREE.Matrix4().makeScale(k, 1, k));
        // wider at the top: turn it upside down, so the top is never wider than the bottom (rt stays 1 or less)
        if (rt > rb * 1.02) { mm.multiply(new THREE.Matrix4().makeRotationX(Math.PI)); [rb, rt] = [rt, rb]; }
        emit("cyl", mm, { radiusTop: rt / k / 2, radiusBottom: rb / k / 2, height: 1 }, mat);
      } else emit("box", mm, { width: 1, height: 1, depth: 1 }, mat);
    }
    return true;
  }
  function obb(mesh, m, mat) {
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox;
    if (!bb || bb.isEmpty()) return;
    const c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
    const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
    emit("box", mm, { width: Math.max(sz.x, 0.01), height: Math.max(sz.y, 0.01), depth: Math.max(sz.z, 0.01) }, mat, { k2: "mesh" });
    shapes[shapes.length - 1].k = "mesh";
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
    if (!o.isMesh || people.has(o) || o.isSkinnedMesh) return;
    let vis = true;
    for (let p = o; p && p !== root; p = p.parent) if (p.visible === false) { vis = false; break; }
    if (!vis) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const mat = mats[0];
    if (mat && (mat.visible === false || mat.opacity === 0 || mat.colorWrite === false)) return;
    // the soft round shadows look.js lays under furniture: a see-through gradient, which would come out as a black square
    if (mat && R.look && mat === R.look.blobMat) return;
    const local = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
    if (o.isInstancedMesh) {
      const im = new THREE.Matrix4();
      const s = o.userData.aceSrc || (o.geometry.parameters ? { type: o.geometry.type, params: o.geometry.parameters } : null);
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, im);
        const mm = local.clone().multiply(im);
        if (s) prim(s, mm, mat); else obb(o, mm, mat);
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
    } else if (!sliced(o, local, mat)) obb(o, local, mat);
  });

  // Doors, seats, spawns, cabinets and tables
  const yawQ = f => { let y = (f || 0) % (2 * Math.PI); if (y > Math.PI) y -= 2 * Math.PI; if (y <= -Math.PI) y += 2 * Math.PI; return r3(y); };   // -pi..pi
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
