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
//    cut: 1 on a picture plate cut to a round or shaped outline (outside see-through): show only the picture, not the part
//    live: what a live screen shows (e.g. {casino: "jackpot"}, from kit.canvas live), on texts and shapes
//    part: 1 (with k2 "mesh") on boxes that together make up a model (sofas, chairs, plants, rails), one set per colour
//    doors: [{to, id, label, p, yaw, w, h, arrive: {p, yaw}}], seats: [{p, yaw}],
//    uses: [{p, r, label, game?, games?, table?, felt?, teleport?, jump?, img?}],
//                                                    felt = a Card Room felt id (p1 p2 c1 c2) that live games sit on;
//                                                    teleport = {p, yaw} where the use takes you; jump = [{label, p, yaw}]
//                                                    a list of places to pick from; img = a picture to show up close
//                                                    game = cabinet game id, table = casino room code,
//                                                    games = a list of games to pick one from (the studio's host desk)
//    lights: [{p, c, i (three.js intensity), d (reach, metres), spot?: [x,y,z] aimed at, a?: cone angle}]}
// Tori, tubes and lathes (rings, ropes, cups) come out as short cylinders; capsules as cylinders, other solids as balls.
// Anything else (an extruded shape, a loaded furniture model) is cut into boxes
// on a small grid (about 6 cm, see boxesOf()) so it keeps its outline instead of becoming one solid block; those
// boxes are k "box" with k2 "mesh". A flat picture on such a shape (a stadium felt) keeps the biggest rectangle that
// fits inside it, cropped from the picture, lying just on top. Soft floor shadows and see-through pictures are left out.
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
    "DodecahedronGeometry", "OctahedronGeometry", "TetrahedronGeometry", "CapsuleGeometry", "RingGeometry", "TorusGeometry", "TubeGeometry", "LatheGeometry",
    "ExtrudeGeometry", "ShapeGeometry"]);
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
  // A canvas painted over or cleared edge to edge is being redrawn (e.g. a "Record pending" plaque that then gets its
  // record): forget the words drawn before, so the text matches the picture
  for (const fn of ["fillRect", "clearRect"]) {
    const orig = CanvasRenderingContext2D.prototype[fn];
    CanvasRenderingContext2D.prototype[fn] = function (x, y, w, h) {
      const c = this.canvas;
      if (c && c.__aceTexts && x <= 0 && y <= 0 && x + w >= c.width && y + h >= c.height) c.__aceTexts.length = 0;
      return orig.call(this, x, y, w, h);
    };
  }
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
  for (const x of [...data.shapes, ...data.texts, ...(data.uses || [])]) if (x.img) { const f = picFile.get(x.img); if (f) x.img = f; else { delete x.img; delete x.face; } }
}

for (const r of list) {
  const id = r.id;
  if (SKIP.has(id) || (want.length && !want.includes(id))) continue;
  process.stdout.write(`${id} ... `);
  try {
    await page.evaluate(async id => {
      window.__acePending.length = 0;
      delete window.__aceRoomWaiting;
      await window.hangout.reload(id);                 // throw away anything built before the hooks
      if (window.hangout.area !== id) await window.hangout.enter(id);
    }, id);
    await page.waitForFunction(id => window.hangout.area === id && window.hangout.room, id, { timeout: 60000 });
    // rooms that need live data first (the History Hall gathers the clan's history from the RIOT API) show a
    // "Gathering…" stand-in and set __aceRoomWaiting; they rebuild themselves once the data is in. Never export the stand-in.
    const waiting = () => page.evaluate(id => (window.__aceRoomWaiting && window.__aceRoomWaiting.room === id ? window.__aceRoomWaiting.why : null), id);
    if (await waiting()) {
      process.stdout.write("waiting for its data ... ");
      for (let i = 0; i < 90 && await waiting(); i++) await page.waitForTimeout(2000);
      const why = await waiting();
      if (why) { console.log(`SKIPPED, kept the old file (${why}; is the RIOT API running on this PC?)`); continue; }
      await page.waitForFunction(id => window.hangout.area === id && window.hangout.room, id, { timeout: 60000 });
    }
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
    for (const x of [...data.shapes, ...data.texts]) if (x.img && (live.has(x.img) || x.live)) x.kind = "screen";   // (live: always a screen, however few frames ran)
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
    const plain = o.plain;
    delete o.plain;
    if (plain) {                     // a piece of a cut-up shape: its picture's colour, no picture
      if (o.tc) o.c = o.tc;
      delete o.tc; delete o.tex;
    }
    if (!plain && o.tex && clear(mat.map)) return;                // a see-through picture (an empty name plate)
    if (!plain && o.tex && (kind === "box") && Math.min(...s) < 0.15 && Math.max(...s) >= 0.12 &&
      (Math.max(...s) < 12 || (Math.max(...s) < 20 && !(mat.map.repeat && (mat.map.repeat.x > 1.01 || mat.map.repeat.y > 1.01))))) {   // big screens too (the cinema's is 13 m), not big repeating walls
      const k = pic(mat.map);
      if (k) { o.img = k; o.face = facing(s, plane); o.kind = kindOf(mat.map); }
    }
    // a repeating pattern (carpets, wallpaper, floorboards) on a flat floor or wall: the tile as a picture, and how many
    // times it repeats across the shape's two long sides (tile: [along the wider side, along the other])
    if (!plain && o.tex && !o.img && kind === "box" && Math.min(...s) < 0.15 && mat.map && mat.map.repeat &&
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
    else if (t === "CylinderGeometry" && pa.openEnded && (pa.thetaLength ?? Math.PI * 2) < Math.PI * 2 - 0.01) arc(m, pa, mat, extra);
    else if (t === "CylinderGeometry") emit("cyl", m, pa, mat, extra);
    else if (t === "ConeGeometry") emit("cyl", m, { radiusTop: 0, radiusBottom: pa.radius, height: pa.height }, mat, extra);
    else if (t === "CapsuleGeometry") emit("cyl", m, { radiusTop: pa.radius, radiusBottom: pa.radius, height: (pa.height ?? pa.length ?? 1) + pa.radius * 2 }, mat, extra);
    else if (/^(Icosahedron|Sphere|Dodecahedron|Octahedron|Tetrahedron)Geometry$/.test(t)) emit("ball", m, { radius: pa.radius ?? 1 }, mat, extra);
    else if (t === "PlaneGeometry") emit("plane", m, pa, mat, extra);
    else if (t === "CircleGeometry") disc(m, pa, mat, extra);
    else if (t === "ExtrudeGeometry" || t === "ShapeGeometry") {
      // rebuilt from its parameters (it may come from a merged batch) and cut into boxes; a flat shape with a picture
      // also gets the picture on a plate cut to its outline
      // (the mesh's own geometry only when nothing was baked into it: a geometry that was rotated or moved in place,
      // e.g. geo.rotateX(), already has that in its points, and m has it too, so it would be turned twice)
      const geo = curGeo && curGeo.type === t && !curGeo.userData.aceM ? curGeo
        : t === "ExtrudeGeometry" ? new THREE.ExtrudeGeometry(pa.shapes, pa.options) : new THREE.ShapeGeometry(pa.shapes, pa.curveSegments);
      boxesOf({ geometry: geo, material: mat }, m, mat, extra);
      if (t === "ShapeGeometry" && mat && mat.map && !clear(mat.map)) {
        const list = Array.isArray(pa.shapes) ? pa.shapes : [pa.shapes];
        curGeo = geo;
        for (const sh of list) if (sh && sh.extractPoints) cutPlate(m, mat, extra, sh.extractPoints(pa.curveSegments || 12).shape, 0.004);
      }
    }
    else if (t === "RingGeometry") emit("disc", m, { radius: pa.outerRadius }, mat, extra);
    else if (t === "TorusGeometry") {
      // a ring of short cylinders round the torus's circle (it lies in its own x-y plane)
      // (a big ring, like a stage edge, gets more pieces so it stays round: about one every half metre, up to 64)
      const arc = pa.arc ?? Math.PI * 2, segs = Math.round((pa.tubularSegments || 12) * arc / (Math.PI * 2));
      const n = Math.max(3, Math.min(segs, Math.max(16, Math.min(64, Math.ceil(pa.radius * arc / 0.5)))));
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
      // the outline turned round y: a stack of cones, one per step that goes up (steps going down are the inside).
      // Steps too short to keep (under ~6 mm once scaled: a chess pawn's round head) are joined with the next ones,
      // so a finely turned piece keeps its top instead of losing every slice to the size limit in emit().
      const pts = pa.points || [];
      const sy = new THREE.Vector3().setFromMatrixColumn(m, 1).length() || 1, minStep = 0.006 / sy;
      const cone = (a, b) => { if (Math.max(a.x, b.x) >= 0.002) between(m, new THREE.Vector3(0, a.y, 0), new THREE.Vector3(0, b.y, 0), Math.max(a.x, 0.001), Math.max(b.x, 0.001), mat, extra); };
      let a = pts[0], prev = pts[0];
      for (let i = 1; i < pts.length; i++) {
        const b = pts[i];
        if (b.y - prev.y < 0.002) {                     // flat or going down: finish the cone so far, start again here
          if (prev !== a) cone(a, prev);
          a = prev = b;
          continue;
        }
        prev = b;
        if (b.y - a.y >= minStep) { cone(a, b); a = b; }
      }
      if (a && prev !== a) cone(a, prev);
    }
  }
  // The geometry prim() is working on right now (for its UVs: a shaped felt's picture is cut to the shape)
  let curGeo = null;
  // Texture UVs of points in a geometry's own space, from its uv attribute (UVs that are a flat linear map of x, y,
  // as shape felts and circles have): fitted from three of its points.
  function uvMap(g) {
    const P0 = g && g.attributes.position, U = g && g.attributes.uv;
    if (!P0 || !U || P0.count < 3) return null;
    const pt = i => [P0.getX(i), P0.getY(i), U.getX(i), U.getY(i)];
    const a = pt(0);
    let b = null, c = null;
    for (let i = 1; i < P0.count && !c; i++) {
      const p = pt(i);
      if (!b) { if (Math.hypot(p[0] - a[0], p[1] - a[1]) > 1e-4) b = p; continue; }
      if (Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > 1e-5) c = p;
    }
    if (!c) return null;
    // u = A x + B y + C (and v the same) through a, b, c
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    const solve = j => {
      const A = ((b[j] - a[j]) * (c[1] - a[1]) - (c[j] - a[j]) * (b[1] - a[1])) / det;
      const B = ((c[j] - a[j]) * (b[0] - a[0]) - (b[j] - a[j]) * (c[0] - a[0])) / det;
      return [A, B, a[j] - A * a[0] - B * a[1]];
    };
    const su = solve(2), sv = solve(3);
    return { Au: su[0], Bu: su[1], Cu: su[2], Av: sv[0], Bv: sv[1], Cv: sv[2] };
  }
  // A thin picture-only plate over a flat shape (lying in its local xy plane, facing +z): the whole picture (UV 0..1,
  // where the web Hangout draws it), upright (top = the plate's +y), with everything outside the outline see-through.
  // It carries cut: 1, meaning "show only the picture, not the part under it".
  function cutPlate(m, mat, extra, pts, lift) {
    const f = uvMap(curGeo), img = mat && mat.map && mat.map.image;
    if (!f || !img || Math.abs(f.Au) < 1e-6 || Math.abs(f.Bv) < 1e-6) return;
    if (Math.abs(f.Bu) > 1e-4 * Math.abs(f.Au) || Math.abs(f.Av) > 1e-4 * Math.abs(f.Bv)) return;   // turned pictures: not handled
    const xa = (0 - f.Cu) / f.Au, xb = (1 - f.Cu) / f.Au, ya = (0 - f.Cv) / f.Bv, yb = (1 - f.Cv) / f.Bv;
    const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb), y0 = Math.min(ya, yb), y1 = Math.max(ya, yb);
    const w = x1 - x0, h = y1 - y0;
    m.decompose(P, Q, S);
    if (!(w * S.x > 0.05 && h * S.y > 0.05 && w * S.x < 12 && h * S.y < 12)) return;
    const IW = img.naturalWidth || img.width, IH = img.naturalHeight || img.height;
    if (!(IW >= 8 && IH >= 8)) return;
    const k0 = 512 / Math.max(w, h);
    const CW = Math.max(8, Math.round(w * k0)), CH = Math.max(8, Math.round(h * k0));
    const key = (pic(mat.map) || "?") + "|" + [x0, x1, y0, y1].map(v => v.toFixed(3)).join(",") + "|" + pts.length + "|" + pts.slice(0, 4).map(p => p.x.toFixed(2) + "," + p.y.toFixed(2)).join(";");
    window.__aceCut ||= new Map();
    let k = window.__aceCut.get(key);
    if (k === undefined) {
      k = null;
      try {
        const c = document.createElement("canvas");
        c.width = CW; c.height = CH;
        const g = c.getContext("2d");
        const px = x => (x - x0) / w * CW, py = y => (y1 - y) / h * CH;
        g.beginPath();
        pts.forEach((p, i) => (i ? g.lineTo(px(p.x), py(p.y)) : g.moveTo(px(p.x), py(p.y))));
        g.closePath();
        g.clip();
        // source pixel (sx, sy) -> UV -> shape x, y -> canvas pixel
        const ax = CW / (IW * f.Au * w), cx = (-f.Cu / f.Au - x0) / w * CW;
        const up = mat.map.flipY !== false;      // flipY: v = 1 is the top row of the image
        const dy = (up ? 1 : -1) * CH / (IH * f.Bv * h);
        const fy = up ? (y1 - (1 - f.Cv) / f.Bv) / h * CH : (y1 + f.Cv / f.Bv) / h * CH;
        g.setTransform(ax, 0, 0, dy, cx, fy);
        g.drawImage(img, 0, 0, IW, IH);
        k = "@c" + (window.__aceCut.size + 1);
        window.__acePicUrl ||= {};
        window.__acePicUrl[k] = c.toDataURL("image/png");
      } catch { k = null; }
      window.__aceCut.set(key, k);
    }
    if (!k) return;
    pics[k] = window.__acePicUrl[k];
    const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, lift));
    const n = shapes.length;
    emit("plane", mm, { width: w, height: h }, mat, extra);
    if (shapes.length > n) {
      const o = shapes[shapes.length - 1];
      o.img = k; o.cut = 1; o.kind = "picture";
      o.face = facing([w, h, 0.02], true);
    }
  }
  // A circle; with a picture on it (the money wheel, dartboards, clocks) the picture goes on a plate cut round
  function disc(m, pa, mat, extra) {
    emit("disc", m, pa, mat, extra);
    if (!(mat && mat.map)) return;
    const o = shapes[shapes.length - 1];
    if (o && o.tc) { o.c = o.tc; delete o.tc; delete o.tex; }
    const r = pa.radius || 1, n = 48, s0 = pa.thetaStart || 0, len = pa.thetaLength ?? Math.PI * 2;
    const pts = [];
    if (len < Math.PI * 2 - 1e-3) pts.push({ x: 0, y: 0 });
    for (let i = 0; i <= n; i++) { const a = s0 + len * i / n; pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r }); }
    cutPlate(m, mat, extra, pts, 0.012);
  }
  // Part of an open tube (a curved screen round a desk, a bent panel): flat plates along the curve, each about 20
  // degrees wide, carrying its slice of the picture, instead of one solid cylinder all the way round
  function arc(m, pa, mat, extra) {
    const len = pa.thetaLength, s0 = pa.thetaStart || 0, r = Math.max(pa.radiusTop, pa.radiusBottom);
    const n = Math.max(1, Math.ceil(len / 0.35)), step = len / n, w = 2 * r * Math.sin(step / 2) * 1.02, d = r + 0.015;   // (just proud of the curve: the part behind it is solid)
    for (let i = 0; i < n; i++) {
      const a = s0 + step * (i + 0.5);
      // CylinderGeometry puts angle a at (r sin a, y, r cos a), facing out; a plane faces +z, so turn it by a round y
      const mm = m.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(a) * d, 0, Math.cos(a) * d),
        new THREE.Quaternion().setFromAxisAngle(UP, a), new THREE.Vector3(1, 1, 1)));
      const k = shapes.length;
      emit("plane", mm, { width: w, height: pa.height }, mat, extra);
      const o = shapes[k];
      if (!o || !(mat && mat.map)) continue;
      // u runs round the tube from thetaStart, v from the bottom (picCrop keeps it upright)
      const key = picCrop(mat.map, i / n, (i + 1) / n, 0, 1);
      if (key) { o.img = key; o.kind = kindOf(mat.map); o.face = facing(o.s, true); }
      else { delete o.img; delete o.face; delete o.kind; }
    }
  }
  // A picture that's (almost) fully see-through right now: nothing to show
  const clearCache = window.__aceClear || (window.__aceClear = new Map());
  function clear(map) {
    const img = map && map.image;
    if (!img || (typeof HTMLVideoElement !== "undefined" && img instanceof HTMLVideoElement)) return false;
    if (clearCache.has(img) && !(img instanceof HTMLCanvasElement)) return clearCache.get(img);
    let out = false;
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, 32, 32);
      const d = g.getImageData(0, 0, 32, 32).data;
      let mx = 0;
      for (let i = 3; i < d.length; i += 4) mx = Math.max(mx, d[i]);
      out = mx < 12;
    } catch { out = false; }
    clearCache.set(img, out);
    return out;
  }
  // A picture cut down to part of itself (u0..u1, v0..v1 of its texture), as its own PNG
  function picCrop(map, u0, u1, v0, v1) {
    const img = map && map.image;
    if (!img) return null;
    try {
      const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
      // texture v runs bottom-up when flipY (the default), and pic() keeps pictures upright
      const top = map.flipY === false ? v0 : 1 - v1, bot = map.flipY === false ? v1 : 1 - v0;
      const sx = Math.max(0, u0 * w0), sy = Math.max(0, top * h0), sw = Math.min(w0, (u1 - u0) * w0), sh = Math.min(h0, (bot - top) * h0);
      if (sw < 4 || sh < 4) return null;
      const k = Math.min(1, 512 / Math.max(sw, sh));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
      const g = c.getContext("2d");
      if (map.flipY === false) { g.translate(0, c.height); g.scale(1, -1); }
      g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      window.__acePicUrl ||= {};
      const key = "@c" + Object.keys(window.__acePicUrl).length;
      window.__acePicUrl[key] = c.toDataURL("image/png");
      pics[key] = window.__acePicUrl[key];
      return key;
    } catch { return null; }
  }
  // Anything that isn't a box, cylinder or ball: cut it into boxes on a grid of about `cell` metres (inside filled in,
  // open sides like a bookcase's shelves stay open), so a sofa looks like a sofa and a ring stays a ring.
  function boxesOf(mesh, m, matIn, extraIn) {
    const g = mesh.geometry, pos = g.attributes.position;
    if (!pos) return;
    const mats = Array.isArray(matIn) ? matIn : [matIn];
    const idx = g.index;
    const total = idx ? idx.count : pos.count;
    const start0 = g.drawRange.start, end0 = Math.min(total, g.drawRange.start + g.drawRange.count);
    const groups = g.groups && g.groups.length && Array.isArray(matIn)
      ? g.groups.map(x => ({ s: Math.max(start0, x.start), e: Math.min(end0, x.start + x.count), mat: mats[x.materialIndex ?? 0] }))
      : [{ s: start0, e: end0, mat: mats[0] }];
    m.decompose(P, Q, S);
    const sc = [Math.abs(S.x), Math.abs(S.y), Math.abs(S.z)];
    const V = i => [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (const grp of groups) {
      const mat = grp.mat;
      if (!mat || mat.visible === false || mat.opacity === 0) continue;
      const tris = [];
      for (let t = grp.s; t + 2 < grp.e; t += 3) tris.push([0, 1, 2].map(k => V(idx ? idx.getX(t + k) : t + k)));
      if (!tris.length) continue;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const tri of tris) for (const v of tri) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], v[i]); hi[i] = Math.max(hi[i], v[i]); }
      const lsz = [0, 1, 2].map(i => Math.max(hi[i] - lo[i], 1e-4));
      const tex = mat.map && mat.map.image && !clear(mat.map) ? mat.map : null;
      const flat = tex && Math.min(...lsz.map((x, i) => x * sc[i])) < 0.15;
      // ~6 cm cells, finer for small models (a 12 cm chess knight came out as one slab): at least ~12 cells across
      let cell = Math.min(0.06, Math.max(0.008, Math.max(...lsz.map((x, i) => x * sc[i])) / 12)), boxes = null, n = null, grid = null;
      for (let tries = 0; tries < 4; tries++, cell *= 1.6) {
        n = [0, 1, 2].map(i => Math.max(1, Math.min(48, Math.round(lsz[i] * sc[i] / cell))));
        grid = new Uint8Array(n[0] * n[1] * n[2]);
        const at = (x, y, z) => (y * n[2] + z) * n[0] + x;
        const gc = v => [0, 1, 2].map(i => (v[i] - lo[i]) / lsz[i] * n[i]);
        const cl = (x, i) => Math.max(0, Math.min(n[i] - 1, Math.floor(x)));
        for (const tri of tris) {
          const [a, b, c] = tri.map(gc);
          const len = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          const k = Math.max(1, Math.ceil(Math.max(len(a, b), len(b, c), len(a, c)) * 2));
          for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
            const u = i / k, w = j / k;
            grid[at(cl(a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * w, 0), cl(a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * w, 1), cl(a[2] + (b[2] - a[2]) * u + (c[2] - a[2]) * w, 2))] = 1;
          }
        }
        // fill the inside: everything the outside can't reach
        const out = new Uint8Array(grid.length), stack = [];
        for (let x = 0; x < n[0]; x++) for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) {
          if (x && y && z && x < n[0] - 1 && y < n[1] - 1 && z < n[2] - 1) continue;
          const i = at(x, y, z);
          if (!grid[i] && !out[i]) { out[i] = 1; stack.push([x, y, z]); }
        }
        while (stack.length) {
          const [x, y, z] = stack.pop();
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const X = x + dx, Y = y + dy, Z = z + dz;
            if (X < 0 || Y < 0 || Z < 0 || X >= n[0] || Y >= n[1] || Z >= n[2]) continue;
            const i = at(X, Y, Z);
            if (!grid[i] && !out[i]) { out[i] = 1; stack.push([X, Y, Z]); }
          }
        }
        for (let i = 0; i < grid.length; i++) if (!out[i]) grid[i] = 1;
        // greedy merge into boxes: along x, then z, then y
        const used = new Uint8Array(grid.length);
        const free = (x, y, z) => grid[at(x, y, z)] && !used[at(x, y, z)];
        boxes = [];
        for (let y = 0; y < n[1]; y++) for (let z = 0; z < n[2]; z++) for (let x = 0; x < n[0]; x++) {
          if (!free(x, y, z)) continue;
          let w = 1; while (x + w < n[0] && free(x + w, y, z)) w++;
          let d = 1; while (z + d < n[2] && [...Array(w).keys()].every(k => free(x + k, y, z + d))) d++;
          let h = 1; while (y + h < n[1] && [...Array(w).keys()].every(k => [...Array(d).keys()].every(j => free(x + k, y + h, z + j)))) h++;
          for (let yy = y; yy < y + h; yy++) for (let zz = z; zz < z + d; zz++) for (let xx = x; xx < x + w; xx++) used[at(xx, yy, zz)] = 1;
          boxes.push([x, y, z, w, h, d]);
        }
        if (boxes.length <= 70) break;
      }
      const cs = [0, 1, 2].map(i => lsz[i] / n[i]);
      const put = (c, size, extra) => {
        const mm = m.clone().multiply(new THREE.Matrix4().makeTranslation(c[0], c[1], c[2]));
        emit("box", mm, { width: Math.max(size[0], 1e-3), height: Math.max(size[1], 1e-3), depth: Math.max(size[2], 1e-3) }, mat, extra);
      };
      for (const [x, y, z, w, h, d] of boxes)
        put([lo[0] + (x + w / 2) * cs[0], lo[1] + (y + h / 2) * cs[1], lo[2] + (z + d / 2) * cs[2]], [w * cs[0], h * cs[1], d * cs[2]], { ...extraIn, tex: undefined, k2: "mesh", part: 1, plain: true });
      if (!flat) continue;
      // a flat picture on a curved outline (a stadium felt): the biggest centred rectangle that's all inside it,
      // its piece of the picture on top, if the texture lies straight on the shape
      const thin = lsz.map((x, i) => x * sc[i]).indexOf(Math.min(...lsz.map((x, i) => x * sc[i])));
      const [A, B] = [0, 1, 2].filter(i => i !== thin);
      const uvA = g.attributes.uv;
      if (!uvA) continue;
      const fit = (getT) => {                    // t = k * coord + c along the best axis, if it fits within 1%
        let best = null;
        for (const ax of [A, B]) {
          let sx = 0, st = 0, sxx = 0, sxt = 0, cnt = 0;
          const pts = [];
          for (let t = grp.s; t < grp.e; t++) { const i = idx ? idx.getX(t) : t; const x = V(i)[ax], tt = getT(i); pts.push([x, tt]); sx += x; st += tt; sxx += x * x; sxt += x * tt; cnt++; }
          const den = cnt * sxx - sx * sx;
          if (!cnt || Math.abs(den) < 1e-12) continue;
          const k = (cnt * sxt - sx * st) / den, c0 = (st - k * sx) / cnt;
          const err = Math.max(...pts.map(([x, tt]) => Math.abs(k * x + c0 - tt)));
          if (err < 0.01 && Math.abs(k) > 1e-6 && (!best || err < best.err)) best = { ax, k, c0, err };
        }
        return best;
      };
      const fu = fit(i => uvA.getX(i)), fv = fit(i => uvA.getY(i));
      if (!fu || !fv || fu.ax === fv.ax) continue;
      // centred rectangle: grow both ways from the middle while every cell under it is filled (any layer)
      const filled2 = (a, b) => { for (let t = 0; t < n[thin]; t++) { const c = [0, 0, 0]; c[A] = a; c[B] = b; c[thin] = t; if (grid[(c[1] * n[2] + c[2]) * n[0] + c[0]]) return true; } return false; };
      const ca = (n[A] - 1) / 2, cb = (n[B] - 1) / 2;
      let ra = 0, rb = 0, grew = true;
      const okRect = (ra2, rb2) => {
        for (let a = Math.ceil(ca - ra2); a <= Math.floor(ca + ra2); a++) for (let b = Math.ceil(cb - rb2); b <= Math.floor(cb + rb2); b++)
          if (a < 0 || b < 0 || a >= n[A] || b >= n[B] || !filled2(a, b)) return false;
        return true;
      };
      while (grew) {
        grew = false;
        if (okRect(ra + 1, rb)) { ra++; grew = true; }
        if (okRect(ra, rb + 1)) { rb++; grew = true; }
      }
      const halfA = (ra + 0.5) * cs[A], halfB = (rb + 0.5) * cs[B];
      const mid = [0, 1, 2].map(i => lo[i] + lsz[i] / 2);
      const coordToT = (f, x) => f.k * x + f.c0;
      const uLo = coordToT(fu, mid[fu.ax] - (fu.ax === A ? halfA : halfB)), uHi = coordToT(fu, mid[fu.ax] + (fu.ax === A ? halfA : halfB));
      const vLo = coordToT(fv, mid[fv.ax] - (fv.ax === A ? halfA : halfB)), vHi = coordToT(fv, mid[fv.ax] + (fv.ax === A ? halfA : halfB));
      const key = picCrop(tex, Math.min(uLo, uHi), Math.max(uLo, uHi), Math.min(vLo, vHi), Math.max(vLo, vHi));
      if (!key) continue;
      // which way is "out" along the thin axis: the side the picture's normals point to
      let nrm = 0;
      const na = g.attributes.normal;
      if (na) for (let t = grp.s; t < grp.e; t++) { const i = idx ? idx.getX(t) : t; nrm += [na.getX(i), na.getY(i), na.getZ(i)][thin]; }
      const sgn = nrm < 0 ? -1 : 1;
      const c = mid.slice(), size = [0, 0, 0];
      size[A] = halfA * 2; size[B] = halfB * 2; size[thin] = 0.01 / sc[thin];
      c[thin] = (sgn > 0 ? hi[thin] : lo[thin]) + sgn * (0.006 / sc[thin]);
      put(c, size, { ...extraIn, k2: "mesh" });
      const o = shapes[shapes.length - 1];
      if (o && o.tex) { o.img = key; o.kind = kindOf(tex); o.face = facing(o.s, false); }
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
    if (mesh.userData.aceLive) texts[texts.length - 1].live = mesh.userData.aceLive;
  }

  // A ribbon (a glowing band along a wall, History Hall): straight bars, one per stretch that keeps its direction
  // (within ~3 degrees), so a long ribbon is a few dozen parts instead of grid-cut slabs
  function ribbonOf(rb, m, mat) {
    const pts = rb.pts;
    if (!pts || pts.length < 2) return;
    const runs = [0];
    let a0 = null;
    for (let i = 1; i < pts.length; i++) {
      const a = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0]);
      const from = pts[runs[runs.length - 1]];
      if (a0 !== null && (Math.abs(a - a0) > 0.05 || Math.hypot(pts[i][0] - from[0], pts[i][1] - from[1]) > 6)) { runs.push(i - 1); a0 = a; }
      else if (a0 === null) a0 = a;
    }
    runs.push(pts.length - 1);
    const cx = rb.x + rb.into * rb.depth / 2;
    for (let k = 0; k + 1 < runs.length; k++) {
      const [z0, y0] = pts[runs[k]], [z1, y1] = pts[runs[k + 1]];
      const len = Math.hypot(z1 - z0, y1 - y0);
      if (len < 0.01) continue;
      // a bar along the stretch (its length on local z), as deep off the wall as the band, as tall as the band;
      // a touch longer so the joints between bars close
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.atan((y1 - y0) / ((z1 - z0) || 1e-6)));
      const mm = m.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(cx, (y0 + y1) / 2, (z0 + z1) / 2), q, new THREE.Vector3(1, 1, 1)));
      emit("box", mm, { width: rb.depth, height: rb.hw * 2, depth: len + rb.hw }, mat);
    }
  }
  const PRIM_TYPES = /^(Box|Cylinder|Cone|Capsule|Icosahedron|Sphere|Dodecahedron|Octahedron|Tetrahedron|Plane|Circle|Ring|Torus|Tube|Lathe|Extrude|Shape)Geometry$/;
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
    if (!o.isMesh || people.has(o) || o.isSkinnedMesh || o.userData.aceSkip) return;   // aceSkip: soft floor shadows (look.js)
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
      // a shape turned before it was instanced (geometry.rotateZ: the cinema seats' rounded backs lie on their side)
      const gm = s && o.geometry.userData.aceM;
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, im);
        const mm = local.clone().multiply(im);
        if (gm) mm.multiply(gm);
        // per-instance colours (dance floor tiles, coloured batches): the tint times the instance's colour
        let extra;
        if (o.instanceColor) { o.getColorAt(i, ic); if (mat && mat.color) ic.multiply(mat.color); extra = { c: hex(ic) }; }
        if (s) prim(s, mm, mat, extra); else boxesOf(o, mm, o.material, extra);
      }
      return;
    }
    if (o.userData.aceParts) {
      for (const part of o.userData.aceParts) prim(part.src, local.clone().multiply(part.m), mat);
      return;
    }
    const g = o.geometry;
    if (g.userData.aceRibbon) { ribbonOf(g.userData.aceRibbon, local, mat); return; }
    const s = g.userData.aceSrc || (g.parameters && g.type ? { type: g.type, params: g.parameters } : null);
    const extra = {};
    if (mat && mat.map) extra.tex = true;
    if (o.userData.aceLive) extra.live = o.userData.aceLive;
    if (s && PRIM_TYPES.test(s.type)) {
      const m = g.userData.aceM ? local.clone().multiply(g.userData.aceM) : local;
      curGeo = g;
      prim(s, m, mat, Object.keys(extra).length ? extra : undefined);
      curGeo = null;
      if (s.type === "PlaneGeometry") textsOf(o, m, mat);
    } else boxesOf(o, local, o.material, extra.live ? { live: extra.live } : undefined);
  });

  // Doors, seats, spawns, cabinets and tables
  const yawQ = f => { let y = (f || 0) % (2 * Math.PI); if (y > Math.PI) y -= 2 * Math.PI; if (y <= -Math.PI) y += 2 * Math.PI; return r3(y); };   // -pi..pi
  const doors = (R.doors || []).map(d => ({ to: d.to, id: d.id, label: d.label || d.to, open: d.open !== false,
    p: [r3(d.x), 0, r3(d.z)], yaw: yawQ(d.facing), arrive: d.arrive ? { p: [r3(d.arrive.x), 0, r3(d.arrive.z)], yaw: yawQ(d.arrive.facing) } : null }));
  const seats = (R.seats || []).map(s => ({ p: [r3(s.x), r3(s.h ?? 0.47), r3(s.z)], yaw: yawQ(s.facing) }));
  const uses = [];
  for (const u of R.uses || []) {
    if (u.r === 0) continue;                         // switched off (the cinema's bingo board while it's hidden, the studio's BUZZ IN!)
    const out = { p: [r3(u.x), 0, r3(u.z)], r: r3(u.r || 1.6), label: u.label || "Use" };
    if (u.games) out.games = [...u.games];    // a chooser: it puts one of these games on (the studio's host desk)
    if (u.facing != null) out.yaw = yawQ(u.facing);
    // what a use does beyond opening a web panel: go somewhere (teleport: {p, yaw}), pick a place to go (jump:
    // [{label, p, yaw}]), or show a picture in the room up close (img: the picture's file, e.g. a History Hall plaque)
    if (u.teleport) out.teleport = { p: u.teleport.p.map(r3), yaw: yawQ(u.teleport.yaw) };
    if (u.jump) out.jump = u.jump.map(j => ({ label: j.label, p: j.p.map(r3), yaw: yawQ(j.yaw) }));
    if (u.picture && u.picture.material && u.picture.material.map) { const k = pic(u.picture.material.map); if (k) out.img = k; }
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
