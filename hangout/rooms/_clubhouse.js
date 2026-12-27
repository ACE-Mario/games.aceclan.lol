// Shared furniture and fittings for the "warm clubhouse" rooms (Lounge, Trophy Room, History Hall, Chess Room).
// Not a room (files starting with _ aren't listed). Everything is built from plain shapes and canvas pictures, and the
// static pieces are merged per material by a Batch, so a room full of furniture stays a few dozen draw calls.
//
// Conventions match the kit: metres, y is the BOTTOM of a shape, facing 0 looks towards +z (a chair with facing 0 has its
// back to -z and you sit looking at +z).

const TAU = Math.PI * 2;
const texCache = new Map();

// ---- Batching ------------------------------------------------------------------------------------------------------
// The Senseless look (hangout/STYLE.md): boxes come out with soft rounded edges (r, default 4% of the smallest side,
// at most 6 cm; thin boards and plates stay square), everything is matte, and metal is only a little metallic.
/** Collect static shapes and merge them into one mesh per material when done() is called. */
export function batch(kit, { cast = true, receive = true } = {}) {
  const { THREE } = kit;
  const parts = new Map();                         // material -> [geometry already moved into place]
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  const matOf = p => p.material || kit.mat(p.color || "#888", matte(p.matOpts));
  function put(geo, mat, p, yMid) {
    E.set(p.rx || 0, p.ry || 0, p.rz || 0);
    Q.setFromEuler(E);
    P.set(p.x || 0, yMid, p.z || 0);
    M.compose(P, Q, S);
    if (p.parent) M.premultiply(p.parent);
    geo.applyMatrix4(M);
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(geo);
    return geo;
  }
  const B = {
    /** r: bevel radius (0 = sharp). */
    box(p) { return put(roundBox(kit, p.w || 1, p.h || 1, p.d || 1, p.r), matOf(p), p, (p.y || 0) + (p.h || 1) / 2); },
    // lying down (rx or rz set): y is the centre of the cylinder, not its bottom
    cyl(p) { const r = p.r ?? 0.5; return put(new THREE.CylinderGeometry(p.rTop ?? r, r, p.h || 1, p.sides || 16, 1, !!p.open), matOf(p), p, (p.y || 0) + (p.rx || p.rz ? 0 : (p.h || 1) / 2)); },
    /** Any geometry, centred where you say (y is the centre here). */
    geo(g, p) { return put(g, matOf(p), p, p.y || 0); },
    done() {
      const out = [];
      for (const [mat, list] of parts) {
        const g = merge(THREE, list);
        list.forEach(x => x.dispose());
        const m = new THREE.Mesh(g, mat);
        m.castShadow = cast && !kit.mobile; m.receiveShadow = receive;
        kit.add(m);
        out.push(m);
      }
      parts.clear();
      return out;
    },
  };
  return B;
}

/** Matte paint and plastic; metal (brass) at most half metallic and never shiny. Smooth shading for rounded shapes. */
export function matte(o = {}) {
  const r = { flat: false, ...o };
  if (r.roughness != null) r.roughness = Math.max(0.55, r.roughness);
  if (r.metalness != null) r.metalness = Math.min(0.45, r.metalness);
  return r;
}
export const BRASS = { color: "#b8913f", matOpts: { metalness: 0.45, roughness: 0.55 } };

/** A rounded box the map export still reads as a plain box. */
function roundBox(kit, w, h, d, r) {
  const small = Math.min(w, h, d);
  const rr = r ?? Math.min(0.06, small * 0.04);
  if (small < 0.03 || rr < 0.004) return new kit.THREE.BoxGeometry(w, h, d);   // boards and plates: square is fine
  const g = kit.pk.rbox(w, h, d, rr);
  g.userData.aceSrc = { type: "BoxGeometry", params: { width: w, height: h, depth: d } };
  return g;
}

function merge(THREE, list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, i = 0;
  for (const g of list) {
    const a = g.attributes, c = a.position.count;
    pos.set(a.position.array, v * 3);
    if (a.normal) nor.set(a.normal.array, v * 3);
    if (a.uv) uv.set(a.uv.array, v * 2);
    if (g.index) for (let k = 0; k < g.index.count; k++) idx[i++] = g.index.array[k] + v;
    else for (let k = 0; k < c; k++) idx[i++] = v + k;
    v += c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

/** Turn local (x, z) offsets round a point: returns world [x, z]. */
export function at(cx, cz, facing, lx, lz) {
  const s = Math.sin(facing), c = Math.cos(facing);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

// ---- Textures ------------------------------------------------------------------------------------------------------
function canvasTex(kit, key, w, h, draw, { repeat, srgb = true } = {}) {
  const { THREE } = kit;
  const k = key + (repeat ? repeat.join("x") : "");
  if (texCache.has(k)) return texCache.get(k);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  texCache.set(k, t);
  return t;
}

const rnd = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/** The floor: wide boards in two or three close tones (calm, no herringbone noise). Name kept for the rooms that use it. */
export function parquet(kit, w, d, tone = "oak") { return planks(kit, w, d, tone); }

/** Wide plank floor (warm, matte, low contrast). */
export function planks(kit, w, d, tone = "oak") {
  const pal = tone === "walnut" ? ["#5a3b27", "#5e3e29", "#563825"] : ["#6c4a30", "#714d33", "#68472e"];
  return canvasTex(kit, "boards" + tone, 512, 512, (g, W, H) => {
    const r = rnd(11), rows = 8, rh = H / rows;
    for (let row = 0; row < rows; row++) {
      let x = -Math.floor(r() * 300);
      while (x < W) {
        const len = 300 + Math.floor(r() * 260);
        g.fillStyle = pal[Math.floor(r() * pal.length)];
        g.fillRect(x, row * rh, len, rh);
        g.fillStyle = "rgba(0,0,0,.22)";
        g.fillRect(x, row * rh, 3, rh);                     // the board ends
        x += len;
      }
      g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(0, row * rh, W, 3);   // the gaps between rows
    }
  }, { repeat: [w / 4, d / 4] });
}

/** Painted plaster above the panelling: one flat colour (base). The other arguments are kept for old callers. */
export function wallpaper(kit, base = "#5a3a32") {
  return canvasTex(kit, "paint" + base, 64, 64, (g, W, H) => { g.fillStyle = base; g.fillRect(0, 0, W, H); }, { repeat: [1, 1] });
}

/** A rug texture: a wide border, a thin accent line and a plain field (with a monogram if mono is set). */
export function rugTex(kit, { field = "#6b2430", border = "#3a1a20", accent = "#c89b3c", inner, mono = "" } = {}) {
  return canvasTex(kit, "rug2" + field + border + accent + mono, 512, 512, (g, W, H) => {
    g.fillStyle = border; g.fillRect(0, 0, W, H);
    rr(g, 34, 34, W - 68, H - 68, 26); g.fillStyle = accent; g.fill();
    rr(g, 46, 46, W - 92, H - 92, 20); g.fillStyle = field; g.fill();
    if (inner) { rr(g, W * 0.3, H * 0.3, W * 0.4, H * 0.4, 40); g.fillStyle = inner; g.fill(); }
    if (mono) { g.fillStyle = accent; g.font = "700 96px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(mono, W / 2, H / 2 + 4); }
  });
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

/** A flat rug with a pattern lying on the floor. */
export function rug(kit, { x = 0, z = 0, w, d, ry = 0, y = 0.01, ...style }) {
  const { THREE } = kit;
  // through kit.rug so it stacks with the room's other rugs (depth offset) instead of flickering where they meet
  const m = kit.rug({ x, z, w, d, ry, y: y - 0.006, material: new THREE.MeshStandardMaterial({ map: rugTex(kit, style), roughness: 1 }) });
  m.raycast = () => {};
  return m;
}

// ---- Walls ---------------------------------------------------------------------------------------------------------
/** Chunky wood panelling to `h` on all four walls with a rounded rail and a skirting, skipping door openings.
 *  gaps: [{ wall: "n" | "s" | "e" | "w", at: centre along the wall, half: half width }]. */
export function wainscot(kit, B, { W, D, h = 1.15, color = "#4a2e1e", panel = "#573722", rail = "#c89b3c", gaps = [] }) {
  const walls = { n: { z: -D / 2, len: W, along: "x", f: 1 }, s: { z: D / 2, len: W, along: "x", f: -1 }, w: { x: -W / 2, len: D, along: "z", f: 1 }, e: { x: W / 2, len: D, along: "z", f: -1 } };
  for (const [k, w] of Object.entries(walls)) {
    const cuts = gaps.filter(g => g.wall === k).map(g => [g.at - g.half, g.at + g.half]).sort((a, b) => a[0] - b[0]);
    const runs = [];
    let a = -w.len / 2 + 0.02;
    for (const [lo, hi] of cuts) { if (lo > a) runs.push([a, lo]); a = Math.max(a, hi); }
    if (a < w.len / 2 - 0.02) runs.push([a, w.len / 2 - 0.02]);
    for (const [lo, hi] of runs) {
      const len = hi - lo, mid = (lo + hi) / 2;
      const put = (t, off, hh, y, c, mo, r) => {            // t: thickness off the wall
        const n = off + t / 2;
        if (w.along === "x") B.box({ x: mid, z: w.z + w.f * n, w: len, d: t, h: hh, y, color: c, matOpts: mo, r });
        else B.box({ x: w.x + w.f * n, z: mid, w: t, d: len, h: hh, y, color: c, matOpts: mo, r });
      };
      put(0.06, 0, h, 0, color, undefined, 0);                          // the boards
      put(0.06, 0.04, 0.2, 0, "#2a1a10", undefined, 0.02);              // skirting
      put(0.08, 0.04, 0.1, h - 0.08, rail, { metalness: 0.3, roughness: 0.6 }, 0.035);   // a fat rounded rail
      // a few big raised panels
      const n = Math.max(1, Math.round(len / 1.8)), pl = len / n;
      for (let i = 0; i < n; i++) {
        const c = lo + pl * (i + 0.5), pw = pl - 0.3;
        if (pw < 0.4) continue;
        const nn = 0.06 + 0.02;
        if (w.along === "x") B.box({ x: c, z: w.z + w.f * nn, w: pw, d: 0.05, h: h - 0.55, y: 0.3, color: panel, r: 0.02 });
        else B.box({ x: w.x + w.f * nn, z: c, w: 0.05, d: pw, h: h - 0.55, y: 0.3, color: panel, r: 0.02 });
      }
    }
  }
}

/** A plaster cornice where the walls meet the ceiling. */
export function cornice(kit, B, { W, D, H, color = "#6b5040" }) {
  B.box({ x: 0, z: -D / 2 + 0.09, y: H - 0.22, w: W, d: 0.18, h: 0.22, color });
  B.box({ x: 0, z: D / 2 - 0.09, y: H - 0.22, w: W, d: 0.18, h: 0.22, color });
  B.box({ x: -W / 2 + 0.09, z: 0, y: H - 0.22, w: 0.18, d: D, h: 0.22, color });
  B.box({ x: W / 2 - 0.09, z: 0, y: H - 0.22, w: 0.18, d: D, h: 0.22, color });
}

// ---- Lights (baked: kit.lamp, hangout/STYLE.md) ----------------------------------------------------------------------
const lampAt = (kit, p) => (kit.lamp ? kit.lamp(p) : kit.light({ type: "point", ...p }));

/** A hanging shade (a soft dome or a drum) on a rod from the ceiling, with a warm bulb. light: bake a lamp under it.
 *  Returns the light (or null). */
export function pendant(kit, B, { x, z, ceil, y = 2.6, r = 0.32, shade = "#3a2a1e", style = "dome", light = true, intensity = 3, distance = 7 }) {
  const { THREE } = kit;
  B.cyl({ x, z, y: y + 0.3, r: 0.02, h: ceil - y - 0.3, sides: 8, color: "#2a2018" });
  B.cyl({ x, z, y: ceil - 0.06, r: 0.09, h: 0.06, sides: 14, color: "#2a2018" });
  if (style === "dome") {
    const pts = [[r, 0], [r * 1.02, 0.04], [r * 0.85, 0.18], [r * 0.5, 0.28], [0.06, 0.32]].map(([a, b]) => new THREE.Vector2(a, b));
    B.geo(new THREE.LatheGeometry(pts, 20), { x, z, y, color: shade, matOpts: { side: THREE.DoubleSide } });
  } else {
    B.box({ x, z, y, w: r * 2, d: r * 2, h: 0.34, r: 0.05, color: shade });
  }
  B.geo(new THREE.SphereGeometry(Math.min(0.09, r * 0.35), 12, 8), { x, z, y: y + 0.02, material: kit.glow("#ffe2b0", 0.95) });
  if (style !== "dome") B.box({ x, z, y: y - 0.005, w: r * 1.8, d: r * 1.8, h: 0.01, r: 0, material: kit.glow("#ffe2b0", 0.85) });
  return light ? lampAt(kit, { color: "#ffcf8f", intensity, distance, x, y: y - 0.15, z }) : null;
}

/** A wall light: a chunky brass plate and a round glowing shade. Bakes a small warm pool on the wall. */
export function sconce(kit, B, { x, y = 2.3, z, facing, light = true }) {
  const [ax, az] = at(x, z, facing, 0, 0.03), [bx, bz] = at(x, z, facing, 0, 0.17);
  B.box({ x: ax, z: az, y: y - 0.15, w: 0.16, d: 0.06, h: 0.3, ry: facing, r: 0.025, ...BRASS });
  B.geo(new kit.THREE.SphereGeometry(0.11, 14, 10), { x: bx, z: bz, y: y + 0.02, material: kit.glow("#ffd9a0", 0.9) });
  if (light) { const [lx, lz] = at(x, z, facing, 0, 0.35); lampAt(kit, { color: "#ffc98a", intensity: 1.2, distance: 3.2, x: lx, y, z: lz }); }
}

/** A brass picture light over a frame (a glowing bar). Bakes a little light down onto the picture. */
export function pictureLight(kit, B, { x, y, z, facing, w = 0.8 }) {
  const [ax, az] = at(x, z, facing, 0, 0.1), [bx, bz] = at(x, z, facing, 0, 0.2);
  B.box({ x: ax, z: az, y: y - 0.01, w: 0.06, d: 0.22, h: 0.06, ry: facing, r: 0.02, ...BRASS });
  B.box({ x: bx, z: bz, y: y - 0.1, w, d: 0.1, h: 0.08, ry: facing, r: 0.03, ...BRASS });
  B.box({ x: bx, z: bz, y: y - 0.115, w: w * 0.9, d: 0.06, h: 0.012, ry: facing, r: 0, material: kit.glow("#ffe6b8", 1.0) });
}

// ---- Pictures and notice boards --------------------------------------------------------------------------------------
/** A framed canvas on a wall. draw(ctx, W, H) paints the picture. Returns the kit.canvas. */
export function frame(kit, B, { x, y, z, facing, w, h, px = 512, draw, fps, wood = "#3a2416", lit = true, mat = "#e9dcc3", light = false }) {
  const [fx, fz] = at(x, z, facing, 0, 0.05);
  B.box({ x: fx, z: fz, y: y - h / 2 - 0.1, w: w + 0.2, d: 0.1, h: h + 0.2, ry: facing, r: 0.035, color: wood });
  const [mx, mz] = at(x, z, facing, 0, 0.105);
  B.box({ x: mx, z: mz, y: y - h / 2 - 0.02, w: w + 0.04, d: 0.01, h: h + 0.04, ry: facing, color: mat });
  const [cx, cz] = at(x, z, facing, 0, 0.12);                    // 1 cm clear of the mat so it never flickers
  const c = kit.canvas({ w, h, px, x: cx, y, z: cz, ry: facing, lit, fps, draw });
  if (light) pictureLight(kit, B, { x, y: y + h / 2 + 0.2, z, facing, w: Math.min(1.2, w * 0.7) });
  return c;
}

// ---- Furniture (big rounded blocks, two or three colours each) ----------------------------------------------------------
/** A chunky club armchair you can sit in. */
export function armchair(kit, B, { x, z, facing = 0, color = "#6b2a2a", wood = "#2a1a10", seat = true, label }) {
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c, r = 0.06) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c, r }); };
  box(0, 0.02, 0.9, 0.3, 0.86, 0.1, color);            // base
  box(0, 0.08, 0.62, 0.14, 0.66, 0.38, shade(color, 1.12), 0.06);   // cushion, a touch lighter
  box(0, -0.34, 0.9, 0.62, 0.22, 0.36, color);         // back
  box(-0.37, 0, 0.18, 0.34, 0.84, 0.36, color, 0.08);  // fat arms
  box(0.37, 0, 0.18, 0.34, 0.84, 0.36, color, 0.08);
  box(0, 0.02, 0.8, 0.1, 0.76, 0, wood, 0.03);         // plinth instead of four thin legs
  kit.block({ x, z, w: 0.9, d: 0.9, ry: facing, h: 0.5 });
  if (seat) { const [sx, sz] = L(0, 0.08); kit.seat({ x: sx, z: sz, h: 0.5, facing, label: label || "Sit in the armchair", r: 0.9 }); }
}

/** A chunky sofa: one seat per cushion. n: cushions. */
export function sofa(kit, B, { x, z, facing = 0, color = "#5a2626", wood = "#2a1a10", n = 3, label = "Sit on the sofa" }) {
  const cw = 0.72, len = n * cw + 0.44;
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c, r = 0.06) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c, r }); };
  box(0, 0, len - 0.1, 0.3, 0.92, 0.1, color);
  box(0, -0.36, len, 0.52, 0.24, 0.36, color);                   // back
  box(-len / 2 + 0.11, 0, 0.22, 0.36, 0.94, 0.36, color, 0.09);  // round arms
  box(len / 2 - 0.11, 0, 0.22, 0.36, 0.94, 0.36, color, 0.09);
  const cush = shade(color, 1.12);
  for (let i = 0; i < n; i++) box(-((n - 1) / 2) * cw + i * cw, 0.08, cw - 0.05, 0.13, 0.68, 0.38, cush, 0.06);
  box(0, 0, len - 0.16, 0.1, 0.82, 0, wood, 0.03);
  kit.block({ x, z, w: len, d: 0.95, ry: facing, h: 0.5 });
  for (let i = 0; i < n; i++) { const [sx, sz] = L(-((n - 1) / 2) * cw + i * cw, 0.12); kit.seat({ x: sx, z: sz, h: 0.5, facing, label, r: 0.6 }); }
}

/** A long padded bench (museum bench): seats along it, either side. */
export function bench(kit, B, { x, z, facing = 0, len = 2.4, top = "#5a2a2a", wood = "#2a1a10", sides = 2, label = "Sit on the bench" }) {
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c, r) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c, r }); };
  box(0, 0, len, 0.14, 0.58, 0.3, top, 0.06);
  for (const s of [-1, 1]) box(s * (len / 2 - 0.2), 0, 0.22, 0.3, 0.5, 0, wood, 0.04);
  kit.block({ x, z, w: len, d: 0.58, ry: facing, h: 0.44 });
  const n = Math.max(1, Math.floor(len / 0.8));
  for (let i = 0; i < n; i++) for (const s of sides === 2 ? [1, -1] : [1]) {
    const [sx, sz] = L(-((n - 1) / 2) * 0.8 + i * 0.8, s * 0.06);
    kit.seat({ x: sx, z: sz, h: 0.44, facing: s > 0 ? facing : facing + Math.PI, label, r: 0.5 });
  }
}

/** A low table (coffee or side). Returns its top height. */
export function table(kit, B, { x, z, ry = 0, w = 1.2, d = 0.7, h = 0.45, top = "#4a2e1c", legs = "#2a1a10", round = false, solid = true }) {
  if (round) {
    B.cyl({ x, z, y: h - 0.08, r: w / 2, h: 0.08, sides: 28, color: top });
    B.cyl({ x, z, y: 0.06, r: 0.09, h: h - 0.14, sides: 12, color: legs });
    B.cyl({ x, z, y: 0, r: w * 0.3, rTop: w * 0.24, h: 0.08, sides: 20, color: legs });
  } else {
    B.box({ x, z, y: h - 0.09, w, d, h: 0.09, ry, color: top, r: 0.035 });
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [px, pz] = at(x, z, ry, lx * (w / 2 - 0.1), lz * (d / 2 - 0.1)); B.box({ x: px, z: pz, w: 0.11, d: 0.11, h: h - 0.09, ry, color: legs, r: 0.025 }); }
  }
  if (solid) kit.block({ x, z, w, d: round ? w : d, ry, h });
  return h;
}

const BOOK = ["#7a2a2a", "#2f5a40", "#33416e", "#8a6a2e", "#5a2f4a", "#2f566a", "#9a7a3a"];
/** A tall bookcase against a wall, its shelves filled with a few chunky runs of books. facing points into the room. */
export function bookcase(kit, B, { x, z, facing, w = 1.8, h = 2.6, d = 0.42, wood = "#3a2416", seed = 3, block = true }) {
  const r = rnd(seed);
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, bw, bh, bd, y, c, rad) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w: bw, h: bh, d: bd, ry: facing, color: c, r: rad }); };
  box(0, -d / 2 + 0.03, w - 0.16, h - 0.1, 0.05, 0.05, "#24160d", 0);                // back
  box(-w / 2 + 0.05, 0, 0.1, h, d, 0, wood, 0.03); box(w / 2 - 0.05, 0, 0.1, h, d, 0, wood, 0.03);
  box(0, 0, w + 0.04, 0.1, d + 0.04, h - 0.1, wood, 0.03);                            // top
  box(0, 0.01, w - 0.16, 0.14, d - 0.02, 0, wood, 0.02);                               // plinth
  const shelves = Math.max(3, Math.round((h - 0.25) / 0.55));
  const sh = (h - 0.24) / shelves;
  for (let s = 0; s < shelves; s++) {
    const y = 0.14 + s * sh;
    if (s) box(0, 0, w - 0.18, 0.05, d - 0.06, y - 0.05, wood, 0.015);
    let bx = -w / 2 + 0.12;
    while (bx < w / 2 - 0.2) {
      const bw = 0.12 + r() * 0.22, bh = sh * (0.6 + r() * 0.25);           // a run of books as one block
      const left = w / 2 - 0.12 - bx;
      if (r() < 0.15) { bx += 0.14; continue; }
      const ww = Math.min(bw, left);
      if (ww < 0.08) break;
      box(bx + ww / 2, 0.02, ww - 0.01, bh, d * 0.68, y, BOOK[Math.floor(r() * BOOK.length)], 0.012);
      bx += ww + 0.012;
    }
  }
  if (block) kit.block({ x: L(0, 0)[0], z: L(0, 0)[1], w, d, ry: facing, h });
}

/** A chunky stone fireplace on a wall with a steady fire (the flames sway gently, the light is baked, nothing flickers).
 *  facing points out into the room. Returns the fire light. */
export function fireplace(kit, B, { x, z, facing, w = 2.2, h = 1.5, stone = "#7a6a5a", mantel = "#3a2416", chimney = 0 }) {
  const { THREE } = kit;
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, bw, bh, bd, y, c, mat, r) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w: bw, h: bh, d: bd, ry: facing, color: c, material: mat, r }); };
  box(-w / 2 + 0.22, 0.2, 0.44, h, 0.44, 0, stone, undefined, 0.05); box(w / 2 - 0.22, 0.2, 0.44, h, 0.44, 0, stone, undefined, 0.05);
  box(0, 0.2, w, 0.34, 0.44, h - 0.34, stone, undefined, 0.05);
  box(0, 0.28, w + 0.34, 0.14, 0.6, h, mantel, undefined, 0.04);                // mantel shelf
  box(0, 0.5, w + 0.6, 0.08, 0.9, 0, shade(stone, 0.8), undefined, 0.03);       // hearth
  box(0, 0.06, w - 0.88, h - 0.34, 0.06, 0, "#120c0a", undefined, 0);           // the firebox back
  if (chimney) box(0, 0.1, w - 0.2, chimney - h - 0.14, 0.25, h + 0.14, stone, undefined, 0.04);   // chimney breast up the wall
  for (const [lx, rz] of [[-0.25, 0.4], [0.2, -0.35], [0, 0.05]]) {
    const [px, pz] = L(lx, 0.22);
    B.cyl({ x: px, z: pz, y: 0.14 + (lx === 0 ? 0.1 : 0), r: 0.09, h: 0.6, sides: 10, rz: Math.PI / 2, ry: facing + rz, color: "#4a3020" });
  }
  // the fire: a few soft glowing shapes that sway slowly (not baked: they move)
  const fire = new THREE.Group();
  const [fx, fz] = L(0, 0.24);
  fire.position.set(fx, 0.22, fz); fire.rotation.y = facing;
  const flame = (c, s, ox) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.17 * s, 0.52 * s, 10, 1), kit.glow(c, 1));
    m.position.set(ox, 0.26 * s, 0); fire.add(m); return m;
  };
  const flames = [flame("#ff9a3c", 1.0, 0), flame("#ffb85c", 0.72, -0.22), flame("#ffb85c", 0.68, 0.2), flame("#ffe0a0", 0.48, 0.02)];
  const embers = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.3), kit.glow("#ff7a2a", 1.0));
  embers.position.y = -0.02; fire.add(embers);
  kit.add(fire);
  kit.moving?.(fire);
  const light = lampAt(kit, { color: "#ff9d4d", intensity: 4, distance: 7, x: L(0, 0.9)[0], y: 0.8, z: L(0, 0.9)[1] });
  kit.onFrame((dt, t) => { flames.forEach((f, i) => { f.scale.y = 0.94 + 0.08 * Math.sin(t * (0.9 + i * 0.17) + i); }); });
  kit.block({ x, z: z, w: w + 0.6, d: 1.0, ry: facing, h: 0.12 });
  kit.block({ x: L(0, 0.15)[0], z: L(0, 0.15)[1], w: w, d: 0.5, ry: facing, h: h });
  return light;
}

/** A chandelier: a fat brass hoop with chunky candles round it. Bakes its light. */
export function chandelier(kit, B, { x, z, ceil, y = 3.6, r = 0.7, n = 8, light = true, intensity = 6, distance = 10 }) {
  B.cyl({ x, z, y: y + 0.5, r: 0.025, h: ceil - y - 0.5, sides: 8, color: "#2a2018" });
  B.cyl({ x, z, y: y + 0.02, r: 0.09, rTop: 0.05, h: 0.5, sides: 12, ...BRASS });
  B.geo(new kit.THREE.TorusGeometry(r, 0.05, 10, 40).rotateX(Math.PI / 2), { x, z, y: y + 0.05, ...BRASS });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r;
    B.cyl({ x: cx, z: cz, y: y + 0.05, r: 0.07, h: 0.05, sides: 12, ...BRASS });
    B.cyl({ x: cx, z: cz, y: y + 0.1, r: 0.04, h: 0.18, sides: 10, color: "#f2e6cc" });
    B.geo(new kit.THREE.SphereGeometry(0.04, 10, 8), { x: cx, z: cz, y: y + 0.33, material: kit.glow("#ffd9a0", 1.1) });
  }
  return light ? lampAt(kit, { color: "#ffcf8f", intensity, distance, x, y: y - 0.1, z }) : null;
}

/** Brass posts with a thick velvet rope between them (museum style). pts: [[x, z], ...] in order. */
export function ropes(kit, B, pts, { rope = "#7a1f2b", closed = false } = {}) {
  const { THREE } = kit;
  for (const [x, z] of pts) {
    B.cyl({ x, z, r: 0.17, rTop: 0.14, h: 0.06, sides: 16, ...BRASS });
    B.cyl({ x, z, y: 0.06, r: 0.04, h: 0.82, sides: 12, ...BRASS });
    B.geo(new THREE.SphereGeometry(0.07, 12, 8), { x, z, y: 0.92, ...BRASS });
  }
  const segs = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const a = new THREE.Vector3(ax, 0.86, az), b = new THREE.Vector3(bx, 0.86, bz), m = a.clone().lerp(b, 0.5);
    m.y -= 0.16;
    const curve = new THREE.QuadraticBezierCurve3(a, m, b);
    B.geo(new THREE.TubeGeometry(curve, 10, 0.04, 8, false), { x: 0, y: 0, z: 0, color: rope });
  }
}

/** A chunky potted plant: a rounded pot and a clump of fat leaves (modelled here, no downloaded model). scale is kept
 *  for old callers: 3.6 is about 1.4 m tall. */
export function plant(kit, { x, z, scale = 3.6, pot = "#5a3a26", leaf = "#4f7a45" }) {
  const k = scale / 3.6, r = rnd(Math.floor(Math.abs(x * 31 + z * 17)) + 1);
  const parts = [
    { shape: "lathe", points: [[0, 0], [0.24, 0], [0.3, 0.1], [0.32, 0.5], [0.34, 0.54], [0, 0.54]], sides: 18, color: pot },
    { shape: "cyl", r: 0.28, h: 0.03, y: 0.5, sides: 18, color: "#2a1d14" },
  ];
  const n = 8;
  for (let i = 0; i < n; i++) {
    // lean each fat leaf out round the pot (small-angle tilt about x and z, so they really fan out)
    const a = (i / n) * TAU + r() * 0.4, lean = 0.45 + r() * 0.4, len = 0.5 + r() * 0.35;
    parts.push({ w: 0.26, h: len, d: 0.06, r: 0.028, x: Math.sin(a) * 0.08, y: 0.48, z: Math.cos(a) * 0.08,
      rx: lean * Math.cos(a), rz: -lean * Math.sin(a), color: i % 2 ? leaf : shade(leaf, 0.82) });
  }
  parts.push({ w: 0.24, h: 0.8, d: 0.06, r: 0.028, y: 0.48, rx: 0.1, color: shade(leaf, 1.12) });
  return kit.model({ x, z, ry: x * 1.7 + z, scale: k * 1.15, parts, block: { w: 0.7 * k, d: 0.7 * k, h: 1.2 * k } });
}

/** A carved wooden name board on a wall, with gilt letters (replaces floating neon titles). */
export function nameBoard(kit, B, { x, y, z, facing, text, w = 5, h = 0.8, wood = "#3a2416", gilt = "#e0b65a", size = 120 }) {
  const [bx, bz] = at(x, z, facing, 0, 0.06);
  B.box({ x: bx, z: bz, y: y - h / 2 - 0.08, w: w + 0.16, h: h + 0.16, d: 0.12, ry: facing, r: 0.05, color: wood });
  const [ix, iz] = at(x, z, facing, 0, 0.125);
  B.box({ x: ix, z: iz, y: y - h / 2 + 0.02, w: w - 0.04, h: h - 0.04, d: 0.01, ry: facing, color: "#2a1a10" });
  const [tx, tz] = at(x, z, facing, 0, 0.135);
  return kit.text({ text, w: w - 0.2, h: h - 0.12, size, color: gilt, x: tx, y, z: tz, ry: facing, px: 1024, lit: true });
}

/** A colour made lighter (k > 1) or darker (k < 1). */
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => f(v).toString(16).padStart(2, "0")).join("");
}
