// ACE Senseless surface textures, all made in code: colour, bump (as a normal map) and roughness for each surface of
// the Quiet Works. Every map tiles seamlessly (periodic noise), and maps are made once per palette and kept.
//
// One texture covers one real-world tile: walls 2 m x 3 m (one cell face), floors 2 m x 2 m, props 1 m x 1 m. The
// world sets UVs in metres divided by those sizes, so seams and bolts line up with the grid.
import * as THREE from "../../shared/vendor/three-ace.min.js";

// ---- Periodic noise ----------------------------------------------------------------------------------------------
function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, period, seed) {        // value noise that repeats every `period` lattice steps
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const m = v => ((v % period) + period) % period;
  const a = hash(m(xi), m(yi), seed), b = hash(m(xi + 1), m(yi), seed);
  const c = hash(m(xi), m(yi + 1), seed), d = hash(m(xi + 1), m(yi + 1), seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(u, v, base, oct, seed, aspect = 1) { // u, v in 0..1 over the tile
  let s = 0, amp = 0.5, f = base, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(u * f, v * f * aspect, f, seed + i * 17);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return s / norm;
}
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const hex = c => { const v = new THREE.Color(c); return [v.r * 255, v.g * 255, v.b * 255]; };
const mix = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- A tile being painted: colour (rgb), height and roughness per pixel ---------------------------------------
function tile(w, h) {
  return { w, h, col: new Float32Array(w * h * 3), hgt: new Float32Array(w * h), rough: new Float32Array(w * h).fill(0.85) };
}
function finish(t, { bump = 3, wrap = true } = {}) {
  const { w, h } = t;
  const mk = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const cc = mk(), nc = mk(), rc = mk();
  const ci = cc.getContext("2d").createImageData(w, h), ni = nc.getContext("2d").createImageData(w, h), ri = rc.getContext("2d").createImageData(w, h);
  const H = (x, y) => t.hgt[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = i * 4;
    ci.data[j] = Math.min(255, Math.max(0, t.col[i * 3])); ci.data[j + 1] = Math.min(255, Math.max(0, t.col[i * 3 + 1])); ci.data[j + 2] = Math.min(255, Math.max(0, t.col[i * 3 + 2])); ci.data[j + 3] = 255;
    const dx = (H(x + 1, y) - H(x - 1, y)) * bump, dy = (H(x, y + 1) - H(x, y - 1)) * bump;
    const l = Math.hypot(dx, dy, 1);
    ni.data[j] = (-dx / l * 0.5 + 0.5) * 255; ni.data[j + 1] = (dy / l * 0.5 + 0.5) * 255; ni.data[j + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[j + 3] = 255;
    const r = Math.min(1, Math.max(0.04, t.rough[i])) * 255;
    ri.data[j] = ri.data[j + 1] = ri.data[j + 2] = r; ri.data[j + 3] = 255;
  }
  cc.getContext("2d").putImageData(ci, 0, 0); nc.getContext("2d").putImageData(ni, 0, 0); rc.getContext("2d").putImageData(ri, 0, 0);
  const tex = (c, srgb) => {
    const x = new THREE.CanvasTexture(c);
    if (srgb) x.colorSpace = THREE.SRGBColorSpace;
    x.wrapS = x.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    x.anisotropy = 8;
    x.userData.keep = true;           // shared across levels: world.dispose() leaves it
    x.generateMipmaps = true;
    x.minFilter = THREE.LinearMipmapLinearFilter;
    return x;
  };
  return { map: tex(cc, true), normalMap: tex(nc, false), roughnessMap: tex(rc, false) };
}
function paint(t, fn) {
  const { w, h } = t;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const o = fn(x / w, y / h, x, y);
    t.col[i * 3] = o[0]; t.col[i * 3 + 1] = o[1]; t.col[i * 3 + 2] = o[2];
    if (o[3] != null) t.hgt[i] = o[3];
    if (o[4] != null) t.rough[i] = o[4];
  }
}
// distance to the nearest line in a set of positions (0..1), for seams
const nearLine = (v, lines) => { let d = 9; for (const l of lines) d = Math.min(d, Math.abs(v - l), Math.abs(v - l - 1), Math.abs(v - l + 1)); return d; };
function bolts(t, pts, rad, depth = 0.6) {
  for (const [u, v] of pts) {
    const cx = u * t.w, cy = v * t.h;
    for (let y = Math.floor(cy - rad - 1); y <= cy + rad + 1; y++) for (let x = Math.floor(cx - rad - 1); x <= cx + rad + 1; x++) {
      const d = Math.hypot(x - cx, y - cy) / rad;
      if (d > 1.15) continue;
      const xx = (x + t.w) % t.w, yy = (y + t.h) % t.h, i = yy * t.w + xx;
      const k = d < 1 ? Math.sqrt(1 - d * d) : 0;
      t.hgt[i] += k * depth;
      const sh = d < 1 ? 1.0 + (0.5 - (y - cy) / rad * 0.5) * 0.25 : 0.7;   // a lit top, a dark rim
      for (let c = 0; c < 3; c++) t.col[i * 3 + c] *= sh;
      t.rough[i] = d < 1 ? 0.45 : t.rough[i];
    }
  }
}

// ---- The surfaces ---------------------------------------------------------------------------------------------------
function wallTile(pal, seed) {
  // 2 m x 3 m: a painted lower band (0 to 1.1 m) with chipped edges, concrete panels above, seams at 1.1 and 2.2 m,
  // a vertical seam at the cell edges, bolts at panel corners, rain-down grime and dirt at the foot.
  const t = tile(256, 384);
  const lo = hex(pal.wall2), hi = hex(pal.wall), trim = hex(pal.trim), acc = hex(pal.accent);
  const band = 1 - 1.1 / 3, seam2 = 1 - 2.2 / 3;
  paint(t, (u, v) => {
    const n = fbm(u, v, 4, 5, seed, 1.5), fine = fbm(u, v, 32, 2, seed + 5, 1.5);
    const streak = fbm(u * 6, v * 0.6, 3, 3, seed + 9);
    const sv = Math.min(nearLine(v, [band, seam2, 0]) * 3, nearLine(u, [0]) * 2);   // seam distance in metres-ish
    const seam = 1 - sstep(0.004, 0.012, sv);
    const lower = v > band;
    const chip = lower && fbm(u, v, 10, 3, seed + 31, 1.5) > 0.66 && v < band + 0.06;
    let base = lower && !chip ? lo : hi;
    const shade = 0.82 + n * 0.32 + (fine - 0.5) * 0.12;
    let r = base[0] * shade, g = base[1] * shade, b = base[2] * shade;
    // a thin accent stripe on the band's top edge
    if (lower && v < band + 0.012) { r = mix(r, acc[0] * 0.55, 0.7); g = mix(g, acc[1] * 0.55, 0.7); b = mix(b, acc[2] * 0.55, 0.7); }
    const grime = (1 - v) * 0 + sstep(0.5, 0.8, streak) * 0.18 * (1 - v * 0.6) + sstep(0.85, 1, v) * 0.35;
    r *= 1 - grime; g *= 1 - grime; b *= 1 - grime;
    r = mix(r, trim[0], seam * 0.85); g = mix(g, trim[1], seam * 0.85); b = mix(b, trim[2], seam * 0.85);
    const hgt = n * 0.5 + fine * 0.25 - seam * 1.4 + (lower && !chip ? 0.25 : 0);
    const rough = lower && !chip ? 0.55 + n * 0.2 : 0.88 + fine * 0.1;
    return [r, g, b, hgt, rough];
  });
  const bp = [];
  for (const u of [0.04, 0.96]) for (const v of [0.035, seam2 - 0.025, seam2 + 0.025, band - 0.025]) bp.push([u, v]);
  bolts(t, bp, 3.2);
  return finish(t, { bump: 2.2 });
}

function floorTile(pal, seed) {
  // 2 m x 2 m: four worn concrete tiles with grooves, scuffs along the middle, and the odd crack.
  const t = tile(384, 384);
  const f = hex(pal.floor), trim = hex(pal.trim);
  const R = rng(seed);
  const cracks = Array.from({ length: 3 }, () => [R(), R(), R() * Math.PI, 0.1 + R() * 0.25]);
  paint(t, (u, v) => {
    const n = fbm(u, v, 4, 5, seed), fine = fbm(u, v, 48, 2, seed + 3);
    const wear = fbm(u, v, 2, 3, seed + 8);
    const sd = Math.min(nearLine(u, [0, 0.5]), nearLine(v, [0, 0.5]));
    const groove = 1 - sstep(0.003, 0.009, sd);
    let crack = 0;
    for (const [cx, cy, a, len] of cracks) {
      const dx = u - cx, dy = v - cy;
      const along = dx * Math.cos(a) + dy * Math.sin(a), across = -dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(along) < len) crack = Math.max(crack, 1 - sstep(0.0, 0.0025, Math.abs(across + (fbm(along * 3 + 0.5, cx, 4, 2, seed + 40) - 0.5) * 0.03)));
    }
    const shade = 0.78 + n * 0.38 + (fine - 0.5) * 0.14 + sstep(0.55, 0.8, wear) * 0.12;
    let r = f[0] * shade, g = f[1] * shade, b = f[2] * shade;
    const dark = Math.max(groove * 0.8, crack * 0.6);
    r = mix(r, trim[0] * 0.6, dark); g = mix(g, trim[1] * 0.6, dark); b = mix(b, trim[2] * 0.6, dark);
    return [r, g, b, n * 0.4 + fine * 0.2 - groove * 1.2 - crack * 0.6, 0.72 + fine * 0.15 - sstep(0.55, 0.8, wear) * 0.25];
  });
  return finish(t, { bump: 2.5 });
}

function grateTile(seed) {
  // 2 m x 2 m: steel floor grating over a dark void.
  const t = tile(256, 256);
  paint(t, (u, v) => {
    const n = fbm(u, v, 8, 3, seed);
    const gx = (u * 16) % 1, gy = (v * 32) % 1;
    const bar = gx < 0.18 || gy < 0.3;
    const frame = Math.min(u, 1 - u, v, 1 - v) < 0.02;
    const solid = bar || frame;
    const k = solid ? 0.7 + n * 0.2 : 0.08;
    return [92 * k, 98 * k, 106 * k, solid ? 0.6 + n * 0.1 : -0.6, solid ? 0.45 + n * 0.25 : 0.95];
  });
  return finish(t, { bump: 2 });
}

function ceilTile(pal, seed) {
  // 2 m x 2 m: dark ribbed ceiling panels with one cross beam.
  const t = tile(256, 256);
  const c = hex(pal.trim), w = hex(pal.wall2);
  paint(t, (u, v) => {
    const n = fbm(u, v, 4, 4, seed);
    const rib = Math.sin(u * Math.PI * 16) * 0.5 + 0.5;
    const beam = Math.abs(v - 0.5) < 0.06;
    const k = 0.7 + n * 0.4;
    const base = beam ? w : c;
    return [base[0] * k * (beam ? 0.7 : 0.9 + rib * 0.15), base[1] * k * (beam ? 0.7 : 0.9 + rib * 0.15), base[2] * k * (beam ? 0.7 : 0.9 + rib * 0.15), beam ? 1 : rib * 0.3 + n * 0.2, 0.9];
  });
  return finish(t, { bump: 2 });
}

function metalTile(color, seed, { brushed = true, paint: painted = false } = {}) {
  // 1 m x 1 m: worn painted or brushed metal for props, frames, pipes and doors.
  const t = tile(256, 256);
  const c = hex(color);
  paint(t, (u, v) => {
    const n = fbm(u, v, 4, 4, seed), streak = brushed ? fbm(u * 0.5, v * 24, 6, 2, seed + 2) : 0.5;
    const scratch = fbm(u, v, 24, 2, seed + 6);
    const worn = painted ? sstep(0.8, 0.86, fbm(u, v, 6, 4, seed + 11)) * 0.5 : 0;
    const k = 0.82 + n * 0.3 + (streak - 0.5) * 0.18;
    const bare = [112, 114, 118];
    const r = mix(c[0], bare[0], worn) * k, g = mix(c[1], bare[1], worn) * k, b = mix(c[2], bare[2], worn) * k;
    return [r, g, b, n * 0.2 + (streak - 0.5) * 0.15 - worn * 0.2, painted ? 0.62 - worn * 0.25 : 0.32 + scratch * 0.25];
  });
  return finish(t, { bump: 1.2 });
}

function crateTile(seed) {
  // 1.6 m crate face: planks in a frame with a cross brace, stencil-free.
  const t = tile(256, 256);
  paint(t, (u, v) => {
    const grain = fbm(u * 0.3, v * 6, 6, 4, seed), n = fbm(u, v, 8, 3, seed + 4);
    const plank = Math.floor(v * 5);
    const pk = 0.85 + hash(plank, 1, seed) * 0.25;
    const gap = 1 - sstep(0.0, 0.012, nearLine(v * 5 % 1, [0]) / 5);
    const frame = Math.min(u, 1 - u, v, 1 - v) < 0.09;
    const brace = Math.abs(u - v) < 0.06;
    const raised = frame || brace;
    const k = (0.75 + grain * 0.4) * pk * (raised ? 1.08 : 1);
    return [122 * k * (1 - gap * 0.6), 88 * k * (1 - gap * 0.6), 52 * k * (1 - gap * 0.6), (raised ? 0.8 : 0) + grain * 0.2 - gap * 0.8 + n * 0.1, 0.8];
  });
  return finish(t, { bump: 2.5 });
}

function doorTile(seed) {
  // 2 m x 3 m door slab: steel panel with a recessed window-less inset, rivets and hazard stripes at the foot.
  const t = tile(256, 384);
  paint(t, (u, v) => {
    const n = fbm(u, v, 4, 4, seed, 1.5), fine = fbm(u, v, 30, 2, seed + 1, 1.5);
    const inset = u > 0.12 && u < 0.88 && v > 0.08 && v < 0.78;
    const edge = inset && Math.min(u - 0.12, 0.88 - u, v - 0.08, 0.78 - v) < 0.012;
    const stripe = v > 0.86 && v < 0.97;
    let r = 92, g = 99, b = 108;
    if (stripe) { const s = ((u * 6 + v * 4) % 1) < 0.5; [r, g, b] = s ? [214, 168, 46] : [28, 28, 30]; }
    const k = 0.8 + n * 0.3 + (fine - 0.5) * 0.1;
    return [r * k * (edge ? 0.6 : 1), g * k * (edge ? 0.6 : 1), b * k * (edge ? 0.6 : 1), (inset ? -0.3 : 0.2) + n * 0.15 - (edge ? 0.6 : 0), stripe ? 0.6 : 0.42 + fine * 0.2];
  });
  const bp = [];
  for (let i = 0; i < 7; i++) { bp.push([0.06, 0.06 + i * 0.13]); bp.push([0.94, 0.06 + i * 0.13]); }
  bolts(t, bp, 3);
  return finish(t, { bump: 2 });
}

function waterTile(seed) {
  const t = tile(256, 256);
  paint(t, (u, v) => {
    const n = fbm(u, v, 4, 5, seed), r = fbm(u, v, 12, 3, seed + 3);
    return [24 + n * 20, 60 + n * 30, 70 + n * 34, r * 0.8 + n * 0.4, 0.08];
  });
  return finish(t, { bump: 3 });
}

// ---- Cache ------------------------------------------------------------------------------------------------------------
const cache = new Map();
/** Every surface set for a palette (kept for the page's life: they're small and levels share palettes). */
export function surfaces(pal, name = "works") {
  if (cache.has(name)) return cache.get(name);
  const seed = [...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  const s = {
    wall: wallTile(pal, seed), floor: floorTile(pal, seed + 1), grate: grateTile(seed + 2), ceil: ceilTile(pal, seed + 3),
    steel: metalTile("#7d838b", seed + 4), dark: metalTile("#2a2e34", seed + 5, { brushed: false }),
    painted: metalTile(pal.wall2, seed + 6, { brushed: false, paint: true }), pipe: metalTile("#5d646c", seed + 7),
    crate: crateTile(seed + 8), door: doorTile(seed + 9), water: waterTile(seed + 10),
  };
  cache.set(name, s);
  return s;
}
