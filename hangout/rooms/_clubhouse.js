// Shared furniture and fittings for the "warm clubhouse" rooms (Lounge, Trophy Room, History Hall, Chess Room).
// Not a room (files starting with _ aren't listed). Everything is built from plain shapes and canvas pictures, and the
// static pieces are merged per material by a Batch, so a room full of furniture stays a few dozen draw calls.
//
// Conventions match the kit: metres, y is the BOTTOM of a shape, facing 0 looks towards +z (a chair with facing 0 has its
// back to -z and you sit looking at +z).

const TAU = Math.PI * 2;
const texCache = new Map();

// ---- Batching ------------------------------------------------------------------------------------------------------
/** Collect static shapes and merge them into one mesh per material when done() is called. */
export function batch(kit, { cast = true, receive = true } = {}) {
  const { THREE } = kit;
  const parts = new Map();                         // material -> [geometry already moved into place]
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  const matOf = p => p.material || kit.mat(p.color || "#888", p.matOpts);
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
    box(p) { return put(new THREE.BoxGeometry(p.w || 1, p.h || 1, p.d || 1), matOf(p), p, (p.y || 0) + (p.h || 1) / 2); },
    // lying down (rx or rz set): y is the centre of the cylinder, not its bottom
    cyl(p) { const r = p.r ?? 0.5; return put(new THREE.CylinderGeometry(p.rTop ?? r, r, p.h || 1, p.sides || 12, 1, !!p.open), matOf(p), p, (p.y || 0) + (p.rx || p.rz ? 0 : (p.h || 1) / 2)); },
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

/** Herringbone oak parquet. repeat: tiles across the floor (one tile is about 1.6 m). */
export function parquet(kit, w, d, tone = "oak") {
  const pal = tone === "walnut" ? ["#4a3020", "#553826", "#43291b", "#5a3b27", "#4e3322"] : ["#5e3f28", "#66462c", "#583a24", "#6a4a30", "#61432a"];
  return canvasTex(kit, "parquet" + tone, 512, 512, (g, W, H) => {
    const r = rnd(7), pw = 32, pl = 128;
    g.fillStyle = pal[0]; g.fillRect(0, 0, W, H);
    for (let y = -pl; y < H + pl; y += pw) for (let x = -pl; x < W + pl; x += pw * 2) {
      for (const flip of [0, 1]) {
        g.save();
        g.translate(x + flip * pw + ((y / pw) % 2) * 0, y + (x / 2) % pw);
        g.rotate(flip ? -Math.PI / 4 : Math.PI / 4);
        g.fillStyle = pal[Math.floor(r() * pal.length)];
        g.fillRect(0, 0, pl * 0.7, pw * 0.7);
        g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(0, pw * 0.7 - 1.5, pl * 0.7, 1.5); g.fillRect(pl * 0.7 - 1.5, 0, 1.5, pw * 0.7);
        g.fillStyle = "rgba(255,230,190,.05)";
        for (let k = 0; k < 3; k++) g.fillRect(4, 4 + k * 6 + r() * 3, pl * 0.7 - 8, 1);
        g.restore();
      }
    }
  }, { repeat: [w / 2.6, d / 2.6] });
}

/** Wide plank floor (warm, matte). */
export function planks(kit, w, d, tone = "oak") {
  const pal = tone === "walnut" ? ["#4a3020", "#553826", "#43291b", "#5a3b27"] : ["#6e4a2e", "#7a5434", "#68452a", "#80593a", "#74502f"];
  return canvasTex(kit, "planks" + tone, 512, 512, (g, W, H) => {
    const r = rnd(11), rows = 8, rh = H / rows;
    for (let row = 0; row < rows; row++) {
      let x = -Math.floor(r() * 200);
      while (x < W) {
        const len = 140 + Math.floor(r() * 160);
        g.fillStyle = pal[Math.floor(r() * pal.length)];
        g.fillRect(x, row * rh, len - 2, rh - 2);
        g.fillStyle = "rgba(0,0,0,.07)";
        for (let k = 0; k < 4; k++) g.fillRect(x, row * rh + 8 + k * 13 + r() * 4, len - 2, 1);
        x += len;
      }
    }
  }, { repeat: [w / 4, d / 4] });
}

/** A quiet striped wallpaper above the panelling. */
export function wallpaper(kit, base = "#5a3a32", line = "#6a463b", motif = "#7a5444") {
  return canvasTex(kit, "paper" + base + line, 256, 256, (g, W, H) => {
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    g.fillStyle = line;
    for (let x = 0; x < W; x += 64) { g.fillRect(x, 0, 22, H); g.fillRect(x + 28, 0, 3, H); }
    g.fillStyle = motif;
    for (let y = 16; y < H; y += 64) for (let x = 43; x < W; x += 64) { g.beginPath(); g.ellipse(x, y, 4, 7, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(x, y + 32, 3, 5, 0, 0, TAU); g.fill(); }
  }, { repeat: [12, 3] });
}

/** A patterned rug texture (border, field, medallion). */
export function rugTex(kit, { field = "#6b2430", border = "#3a1a20", accent = "#c89b3c", inner = "#8a3a3a", mono = "" } = {}) {
  return canvasTex(kit, "rug" + field + border + accent + mono, 512, 512, (g, W, H) => {
    g.fillStyle = border; g.fillRect(0, 0, W, H);
    g.fillStyle = accent; g.fillRect(18, 18, W - 36, H - 36);
    g.fillStyle = border; g.fillRect(24, 24, W - 48, H - 48);
    for (let i = 0; i < 24; i++) {                                  // the border's little diamonds
      g.fillStyle = accent;
      for (const [x, y] of [[40 + i * 18.5, 40], [40 + i * 18.5, H - 40], [40, 40 + i * 18.5], [W - 40, 40 + i * 18.5]]) { g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.fill(); }
    }
    g.fillStyle = field; g.fillRect(58, 58, W - 116, H - 116);
    g.strokeStyle = accent; g.lineWidth = 3; g.strokeRect(70, 70, W - 140, H - 140);
    g.fillStyle = inner;
    g.beginPath(); g.ellipse(W / 2, H / 2, 140, 110, 0, 0, TAU); g.fill();
    g.strokeStyle = accent; g.lineWidth = 4; g.beginPath(); g.ellipse(W / 2, H / 2, 140, 110, 0, 0, TAU); g.stroke();
    g.beginPath(); g.ellipse(W / 2, H / 2, 100, 75, 0, 0, TAU); g.stroke();
    for (const [x, y] of [[110, 110], [W - 110, 110], [110, H - 110], [W - 110, H - 110]]) { g.fillStyle = inner; g.beginPath(); g.arc(x, y, 26, 0, TAU); g.fill(); g.stroke(); }
    if (mono) { g.fillStyle = accent; g.font = "700 64px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(mono, W / 2, H / 2 + 2); }
  });
}

/** A flat rug with a pattern lying on the floor. */
export function rug(kit, { x = 0, z = 0, w, d, ry = 0, y = 0.01, ...style }) {
  const { THREE } = kit;
  // through kit.rug so it stacks with the room's other rugs (depth offset) instead of flickering where they meet
  const m = kit.rug({ x, z, w, d, ry, y: y - 0.006, material: new THREE.MeshStandardMaterial({ map: rugTex(kit, style), roughness: 1 }) });
  m.raycast = () => {};
  return m;
}

// ---- Walls ---------------------------------------------------------------------------------------------------------
/** Wood panelling to `h` on all four walls with a rail and a skirting, skipping door openings.
 *  gaps: [{ wall: "n" | "s" | "e" | "w", at: centre along the wall, half: half width }]. */
export function wainscot(kit, B, { W, D, h = 1.15, color = "#4a2e1e", panel = "#573722", rail = "#c89b3c", gaps = [] }) {
  const walls = { n: { z: -D / 2, len: W, along: "x", f: 1 }, s: { z: D / 2, len: W, along: "x", f: -1 }, w: { x: -W / 2, len: D, along: "z", f: 1 }, e: { x: W / 2, len: D, along: "z", f: -1 } };
  for (const [k, w] of Object.entries(walls)) {
    // the runs between doors
    const cuts = gaps.filter(g => g.wall === k).map(g => [g.at - g.half, g.at + g.half]).sort((a, b) => a[0] - b[0]);
    const runs = [];
    let a = -w.len / 2 + 0.02;
    for (const [lo, hi] of cuts) { if (lo > a) runs.push([a, lo]); a = Math.max(a, hi); }
    if (a < w.len / 2 - 0.02) runs.push([a, w.len / 2 - 0.02]);
    for (const [lo, hi] of runs) {
      const len = hi - lo, mid = (lo + hi) / 2;
      const put = (t, off, hh, y, c, mo) => {            // t: thickness off the wall
        const n = off + t / 2;
        if (w.along === "x") B.box({ x: mid, z: w.z + w.f * n, w: len, d: t, h: hh, y, color: c, matOpts: mo });
        else B.box({ x: w.x + w.f * n, z: mid, w: t, d: len, h: hh, y, color: c, matOpts: mo });
      };
      put(0.05, 0, h, 0, color);                                         // the boards
      put(0.03, 0.05, 0.16, 0, "#2a1a10");                               // skirting
      put(0.05, 0.05, 0.06, h - 0.06, rail, { metalness: 0.5, roughness: 0.4 });   // the rail
      // raised panels
      const n = Math.max(1, Math.round(len / 1.1)), pl = len / n;
      for (let i = 0; i < n; i++) {
        const c = lo + pl * (i + 0.5), pw = pl - 0.22;
        if (pw < 0.25) continue;
        const nn = 0.05 + 0.012;
        if (w.along === "x") B.box({ x: c, z: w.z + w.f * nn, w: pw, d: 0.024, h: h - 0.5, y: 0.26, color: panel });
        else B.box({ x: w.x + w.f * nn, z: c, w: 0.024, d: pw, h: h - 0.5, y: 0.26, color: panel });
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

// ---- Lights --------------------------------------------------------------------------------------------------------
/** A hanging drum or dome shade on a rod from the ceiling. light: a soft point light under it (counts towards the
 *  room's light budget). Returns the light (or null). */
export function pendant(kit, B, { x, z, ceil, y = 2.6, r = 0.32, shade = "#3a2a1e", style = "dome", light = true, intensity = 3, distance = 7, important = false }) {
  B.cyl({ x, z, y: y + 0.2, r: 0.012, h: ceil - y - 0.2, sides: 6, color: "#2a2018" });
  if (style === "dome") {
    B.cyl({ x, z, y, r, rTop: r * 0.25, h: 0.26, sides: 18, color: shade, matOpts: { side: kit.THREE.DoubleSide } });
  } else {
    B.cyl({ x, z, y, r, h: 0.32, sides: 18, color: shade, matOpts: { side: kit.THREE.DoubleSide } });
  }
  B.cyl({ x, z, y: y + 0.005, r: r * 0.82, h: 0.012, sides: 16, material: kit.glow("#ffe2b0", 0.95) });   // the warm glow under the shade
  return light ? kit.light({ type: "point", color: "#ffcf8f", intensity, distance, x, y: y - 0.15, z, important }) : null;
}

/** A brass wall light with a small glowing shade, flat on a wall. facing points away from the wall. */
export function sconce(kit, B, { x, y = 2.3, z, facing }) {
  const [ax, az] = at(x, z, facing, 0, 0.03), [bx, bz] = at(x, z, facing, 0, 0.16);
  B.box({ x: ax, z: az, y: y - 0.12, w: 0.12, d: 0.04, h: 0.24, ry: facing, color: "#a07a36", matOpts: { metalness: 0.6, roughness: 0.4 } });
  B.cyl({ x: bx, z: bz, y: y - 0.02, r: 0.1, rTop: 0.07, h: 0.16, sides: 10, material: kit.glow("#ffd9a0", 0.9) });
}

/** A brass picture light over a frame (a glowing bar, no light of its own). */
export function pictureLight(kit, B, { x, y, z, facing, w = 0.8 }) {
  const [ax, az] = at(x, z, facing, 0, 0.1), [bx, bz] = at(x, z, facing, 0, 0.18);
  B.box({ x: ax, z: az, y: y + 0.02, w: 0.04, d: 0.2, h: 0.04, ry: facing, color: "#a07a36", matOpts: { metalness: 0.6, roughness: 0.4 } });
  B.cyl({ x: bx, z: bz, y: y - 0.04, r: 0.045, h: w, sides: 8, rz: Math.PI / 2, ry: facing, color: "#a07a36", matOpts: { metalness: 0.6, roughness: 0.4 } });
  B.box({ x: bx, z: bz, y: y - 0.09, w: w * 0.9, d: 0.03, h: 0.012, ry: facing, material: kit.glow("#ffe6b8", 1.0) });
}

// ---- Pictures and notice boards --------------------------------------------------------------------------------------
/** A framed canvas on a wall. draw(ctx, W, H) paints the picture. Returns the kit.canvas. */
export function frame(kit, B, { x, y, z, facing, w, h, px = 512, draw, fps, wood = "#3a2416", lit = true, mat = "#e9dcc3", light = false }) {
  const [fx, fz] = at(x, z, facing, 0, 0.03);
  B.box({ x: fx, z: fz, y: y - h / 2 - 0.08, w: w + 0.16, d: 0.06, h: h + 0.16, ry: facing, color: wood });
  const [mx, mz] = at(x, z, facing, 0, 0.065);
  B.box({ x: mx, z: mz, y: y - h / 2 - 0.02, w: w + 0.04, d: 0.01, h: h + 0.04, ry: facing, color: mat });
  const [cx, cz] = at(x, z, facing, 0, 0.08);                    // 1 cm clear of the mat (at 0.07) so it never flickers
  const c = kit.canvas({ w, h, px, x: cx, y, z: cz, ry: facing, lit, fps, draw });
  if (light) pictureLight(kit, B, { x, y: y + h / 2 + 0.16, z, facing, w: Math.min(1.2, w * 0.7) });
  return c;
}

// ---- Furniture -------------------------------------------------------------------------------------------------------
/** A wing-back armchair you can sit in. */
export function armchair(kit, B, { x, z, facing = 0, color = "#6b2a2a", wood = "#2a1a10", seat = true, label }) {
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c }); };
  box(0, 0.02, 0.84, 0.34, 0.8, 0.08, color);          // base
  box(0, 0.05, 0.66, 0.12, 0.66, 0.42, color);         // cushion
  box(0, -0.36, 0.86, 0.78, 0.18, 0.36, color);        // back
  box(-0.36, -0.06, 0.14, 0.3, 0.74, 0.42, color);     // arms
  box(0.36, -0.06, 0.14, 0.3, 0.74, 0.42, color);
  box(-0.4, -0.28, 0.1, 0.5, 0.3, 0.66, color);        // wings
  box(0.4, -0.28, 0.1, 0.5, 0.3, 0.66, color);
  for (const [lx, lz] of [[-0.34, -0.32], [0.34, -0.32], [-0.34, 0.34], [0.34, 0.34]]) box(lx, lz, 0.06, 0.08, 0.06, 0, wood);
  kit.block({ x, z, w: 0.86, d: 0.86, ry: facing, h: 0.5 });
  if (seat) { const [sx, sz] = L(0, 0.08); kit.seat({ x: sx, z: sz, h: 0.5, facing, label: label || "Sit in the armchair", r: 0.9 }); }
}

/** A chesterfield sofa: one seat per cushion. len: 2 or 3 cushions' worth. */
export function sofa(kit, B, { x, z, facing = 0, color = "#5a2626", wood = "#2a1a10", n = 3, label = "Sit on the sofa" }) {
  const cw = 0.72, len = n * cw + 0.4;
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c }); };
  box(0, 0, len - 0.06, 0.34, 0.9, 0.06, color);
  box(0, -0.37, len, 0.48, 0.2, 0.4, color);                    // back
  box(-len / 2 + 0.1, 0, 0.22, 0.36, 0.94, 0.38, color);        // rolled arms
  box(len / 2 - 0.1, 0, 0.22, 0.36, 0.94, 0.38, color);
  for (let i = 0; i < n; i++) box(-((n - 1) / 2) * cw + i * cw, 0.07, cw - 0.04, 0.1, 0.7, 0.4, color);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sx * (len / 2 - 0.12), sz * 0.36, 0.07, 0.06, 0.07, 0, wood);
  kit.block({ x, z, w: len, d: 0.95, ry: facing, h: 0.5 });
  for (let i = 0; i < n; i++) { const [sx, sz] = L(-((n - 1) / 2) * cw + i * cw, 0.12); kit.seat({ x: sx, z: sz, h: 0.5, facing, label, r: 0.6 }); }
}

/** A long padded bench (museum bench): seats along it, either side. */
export function bench(kit, B, { x, z, facing = 0, len = 2.4, top = "#5a2a2a", wood = "#2a1a10", sides = 2, label = "Sit on the bench" }) {
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c }); };
  box(0, 0, len, 0.1, 0.56, 0.34, top);
  box(0, 0, len - 0.1, 0.06, 0.5, 0.29, wood);
  for (const s of [-1, 1]) box(s * (len / 2 - 0.12), 0, 0.08, 0.29, 0.48, 0, wood);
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
    B.cyl({ x, z, y: h - 0.05, r: w / 2, h: 0.05, sides: 24, color: top });
    B.cyl({ x, z, y: 0, r: 0.05, h: h - 0.05, sides: 8, color: legs });
    B.cyl({ x, z, y: 0, r: w * 0.25, rTop: w * 0.18, h: 0.05, sides: 16, color: legs });
  } else {
    B.box({ x, z, y: h - 0.06, w, d, h: 0.06, ry, color: top });
    B.box({ x, z, y: h - 0.14, w: w - 0.08, d: d - 0.08, h: 0.08, ry, color: legs });
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [px, pz] = at(x, z, ry, lx * (w / 2 - 0.07), lz * (d / 2 - 0.07)); B.box({ x: px, z: pz, w: 0.06, d: 0.06, h: h - 0.06, ry, color: legs }); }
  }
  if (solid) kit.block({ x, z, w, d: round ? w : d, ry, h });
  return h;
}

const BOOK = ["#5a1f1f", "#1f3a2a", "#2a2a4a", "#6b4a1a", "#3a1a2a", "#1a2f3a", "#7a5a2a", "#4a1a1a", "#2a3a1a"];
/** A tall built-in bookcase full of books, against a wall. facing points out into the room. */
export function bookcase(kit, B, { x, z, facing, w = 1.8, h = 2.6, d = 0.4, wood = "#3a2416", seed = 3, block = true }) {
  const r = rnd(seed);
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, bw, bh, bd, y, c) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w: bw, h: bh, d: bd, ry: facing, color: c }); };
  // back, top and plinth fit between the sides: full width, their ends shared faces with the sides and flickered
  box(0, -d / 2 + 0.02, w - 0.12, h, 0.04, 0, "#24160d");                // back
  box(-w / 2 + 0.03, 0, 0.06, h, d, 0, wood); box(w / 2 - 0.03, 0, 0.06, h, d, 0, wood);
  box(0, 0, w - 0.12, 0.06, d, h - 0.06, wood); box(0, 0.02, w - 0.12, 0.12, d - 0.04, 0, wood);
  const shelves = Math.max(3, Math.round((h - 0.2) / 0.42));
  const sh = (h - 0.18) / shelves;
  for (let s = 0; s < shelves; s++) {
    const y = 0.12 + s * sh;
    if (s) box(0, 0, w - 0.1, 0.03, d - 0.04, y - 0.03, wood);
    let bx = -w / 2 + 0.08;
    while (bx < w / 2 - 0.12) {
      const bw = 0.03 + r() * 0.04, bh = sh * (0.62 + r() * 0.26);
      if (r() < 0.08) { bx += 0.1; continue; }                                // a gap now and then
      box(bx + bw / 2, 0.01, bw, bh, d * 0.7, y, BOOK[Math.floor(r() * BOOK.length)]);
      bx += bw + 0.004;
    }
  }
  if (block) kit.block({ x: L(0, 0)[0], z: L(0, 0)[1], w, d, ry: facing, h });
}

/** A stone fireplace on a wall with a log fire that glows steadily (a slow, gentle swell, never a flicker).
 *  facing points out into the room. Returns the fire light. */
export function fireplace(kit, B, { x, z, facing, w = 2.2, h = 1.5, stone = "#7a6a5a", mantel = "#3a2416", chimney = 0 }) {
  const { THREE } = kit;
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, bw, bh, bd, y, c, mat) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w: bw, h: bh, d: bd, ry: facing, color: c, material: mat }); };
  box(-w / 2 + 0.2, 0.2, 0.4, h, 0.4, 0, stone); box(w / 2 - 0.2, 0.2, 0.4, h, 0.4, 0, stone);
  box(0, 0.2, w, 0.3, 0.4, h - 0.3, stone);
  box(0, 0.26, w + 0.3, 0.1, 0.56, h, mantel);                            // mantel shelf
  box(0, 0.5, w + 0.6, 0.06, 0.9, 0, "#5a4a3e");                           // hearth
  box(0, 0.06, w - 0.8, h - 0.3, 0.06, 0, "#120c0a");                      // the firebox back
  if (chimney) box(0, 0.1, w - 0.2, chimney - h - 0.1, 0.25, h + 0.1, stone);   // chimney breast up the wall
  for (const [lx, rz] of [[-0.25, 0.4], [0.2, -0.35], [0, 0.05]]) {
    const [px, pz] = L(lx, 0.22);
    B.cyl({ x: px, z: pz, y: 0.12 + (lx === 0 ? 0.08 : 0), r: 0.07, h: 0.62, sides: 8, rz: Math.PI / 2, ry: facing + rz, color: "#3a2618" });
  }
  // the fire: a few soft glowing shapes, and a warm light that swells slowly
  const fire = new THREE.Group();
  const [fx, fz] = L(0, 0.24);
  fire.position.set(fx, 0.2, fz); fire.rotation.y = facing;
  const flame = (c, s, ox, k) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.16 * s, 0.55 * s, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: true }));
    m.position.set(ox, 0.27 * s, 0); fire.add(m); return m;
  };
  const flames = [flame("#ff9a3c", 1.0, 0, 1.2), flame("#ffb85c", 0.75, -0.22, 1.1), flame("#ffb85c", 0.7, 0.2, 1.1), flame("#ffe0a0", 0.5, 0.02, 1.3)];
  const embers = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.3), kit.glow("#ff7a2a", 1.0));
  embers.position.y = -0.02; fire.add(embers);
  kit.add(fire);
  const light = kit.light({ type: "point", color: "#ff9d4d", intensity: 4, distance: 7, x: L(0, 0.9)[0], y: 0.8, z: L(0, 0.9)[1], important: true });
  kit.onFrame((dt, t) => {
    // a slow swell (5-7 s), no flicker
    const s = 0.5 + 0.5 * Math.sin(t * 1.1) * Math.sin(t * 0.7 + 1);
    flames.forEach((f, i) => { f.scale.y = 0.92 + 0.1 * Math.sin(t * (0.9 + i * 0.17) + i); });
    if (light) light.intensity = 3.6 + s * 0.8;
  });
  kit.block({ x, z: z, w: w + 0.6, d: 1.0, ry: facing, h: 0.12 });
  kit.block({ x: L(0, 0.15)[0], z: L(0, 0.15)[1], w: w, d: 0.5, ry: facing, h: h });
  return light;
}

/** A chandelier: a ring of glowing candles under a brass hoop. */
export function chandelier(kit, B, { x, z, ceil, y = 3.6, r = 0.7, n = 8, light = true, intensity = 6, distance = 10 }) {
  const brass = { color: "#a07a36", matOpts: { metalness: 0.6, roughness: 0.4 } };
  B.cyl({ x, z, y: y + 0.5, r: 0.015, h: ceil - y - 0.5, sides: 6, color: "#2a2018" });
  B.cyl({ x, z, y: y + 0.05, r: 0.05, rTop: 0.03, h: 0.5, sides: 8, ...brass });
  B.geo(new kit.THREE.TorusGeometry(r, 0.025, 6, 40).rotateX(Math.PI / 2), { x, z, y: y + 0.05, ...brass });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU, cx = x + Math.cos(a) * r, cz = z + Math.sin(a) * r;
    B.cyl({ x: cx, z: cz, y: y + 0.03, r: 0.05, h: 0.03, sides: 8, ...brass });
    B.cyl({ x: cx, z: cz, y: y + 0.06, r: 0.022, h: 0.14, sides: 6, color: "#f2e6cc" });
    B.cyl({ x: cx, z: cz, y: y + 0.2, r: 0.018, rTop: 0, h: 0.07, sides: 6, material: kit.glow("#ffd9a0", 1.2) });
  }
  return light ? kit.light({ type: "point", color: "#ffcf8f", intensity, distance, x, y: y - 0.1, z, important: true }) : null;
}

/** Brass posts with a velvet rope between them (museum style). pts: [[x, z], ...] in order. */
export function ropes(kit, B, pts, { rope = "#7a1f2b", closed = false } = {}) {
  const { THREE } = kit;
  const brass = { color: "#b08a40", matOpts: { metalness: 0.6, roughness: 0.4 } };
  for (const [x, z] of pts) {
    B.cyl({ x, z, r: 0.14, h: 0.04, sides: 12, ...brass });
    B.cyl({ x, z, y: 0.04, r: 0.025, h: 0.86, sides: 8, ...brass });
    B.cyl({ x, z, y: 0.9, r: 0.045, h: 0.06, sides: 8, ...brass });
  }
  const segs = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segs; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    const a = new THREE.Vector3(ax, 0.88, az), b = new THREE.Vector3(bx, 0.88, bz), m = a.clone().lerp(b, 0.5);
    m.y -= 0.18;
    const curve = new THREE.QuadraticBezierCurve3(a, m, b);
    B.geo(new THREE.TubeGeometry(curve, 10, 0.022, 5, false), { x: 0, y: 0, z: 0, color: rope });
  }
}

/** A plant in a pot (the furniture kit's model). */
export function plant(kit, { x, z, scale = 3.6, pot = "#5a3a26" }) {
  kit.prop("pottedPlant", { x, z, ry: x * 1.7 + z, scale, colors: { wood: pot, woodDark: "#3a2618" }, block: { w: 0.7, d: 0.7, h: 2 } });
}

/** A carved wooden name board on a wall, with gilt letters (replaces floating neon titles). */
export function nameBoard(kit, B, { x, y, z, facing, text, w = 5, h = 0.8, wood = "#3a2416", gilt = "#e0b65a", size = 120 }) {
  const [bx, bz] = at(x, z, facing, 0, 0.04);
  B.box({ x: bx, z: bz, y: y - h / 2 - 0.06, w: w + 0.12, h: h + 0.12, d: 0.08, ry: facing, color: wood });
  const [ix, iz] = at(x, z, facing, 0, 0.085);
  B.box({ x: ix, z: iz, y: y - h / 2 + 0.02, w: w - 0.04, h: h - 0.04, d: 0.01, ry: facing, color: "#2a1a10" });
  const [tx, tz] = at(x, z, facing, 0, 0.093);
  return kit.text({ text, w: w - 0.2, h: h - 0.12, size, color: gilt, x: tx, y, z: tz, ry: facing, px: 1024, lit: true });
}
