// ACE Kangaroo Court surfaces, painted in code on canvases (no downloaded textures): parquet floor, oak panelling,
// carpet with a border, plaster, green leather, marble, brass, velvet curtains, window light. Each comes with a matching
// bump map so the wood grain and carpet pile catch the light.
import * as THREE from "../../shared/vendor/three-ace.min.js";

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function hash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const w = (a) => a * a * (3 - 2 * a);
  const at = (i, j) => hash(((i % p) + p) % p, ((j % p) + p) % p, s);
  const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
  return a + (b - a) * w(xf) + (c - a) * w(yf) + (a - b - c + d) * w(xf) * w(yf);
}
function fbm(u, v, base, oct, s, ax = 1) {
  let t = 0, amp = 0.5, f = base;
  for (let o = 0; o < oct; o++) { t += vnoise(u * f * ax, v * f, f * ax, s + o * 17) * amp; f *= 2; amp *= 0.5; }
  return t;
}
const col = h => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; };
const mix = (a, b, t) => a + (b - a) * t;

/** Paint a w x h texture: fn(u, v, x, y) -> [r, g, b, height 0..1]. Returns { map, bump }. */
function paint(w, h, fn, { repeat = true, bump = true } = {}) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d");
  const img = g.createImageData(w, h);
  const hb = bump ? new Float32Array(w * h) : null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = fn(x / w, y / h, x, y);
    const i = (y * w + x) * 4;
    img.data[i] = o[0]; img.data[i + 1] = o[1]; img.data[i + 2] = o[2]; img.data[i + 3] = 255;
    if (hb) hb[y * w + x] = o[3] ?? 0.5;
  }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  let bmap = null;
  if (hb) {
    const c2 = document.createElement("canvas"); c2.width = w; c2.height = h;
    const g2 = c2.getContext("2d"), im2 = g2.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = Math.max(0, Math.min(255, hb[i] * 255)); im2.data[i * 4] = im2.data[i * 4 + 1] = im2.data[i * 4 + 2] = v; im2.data[i * 4 + 3] = 255; }
    g2.putImageData(im2, 0, 0);
    bmap = new THREE.CanvasTexture(c2);
    if (repeat) bmap.wrapS = bmap.wrapT = THREE.RepeatWrapping;
  }
  return { map, bump: bmap, canvas: c };
}

// a wood colour at (u along the grain, v across it)
function grain(u, v, s, light, dark) {
  const warp = fbm(u, v, 3, 3, s) * 0.6;
  const ring = Math.sin((v * 22 + warp * 6 + fbm(u * 0.3, v, 2, 2, s + 9) * 3) * Math.PI);
  const fine = fbm(u * 0.08, v, 64, 2, s + 3);
  const t = Math.max(0, Math.min(1, 0.5 + ring * 0.22 + (fine - 0.5) * 0.5 + (warp - 0.3) * 0.4));
  return [mix(light[0], dark[0], t), mix(light[1], dark[1], t), mix(light[2], dark[2], t), 0.5 - t * 0.25 + fine * 0.1];
}

const cache = new Map();
function once(key, make) { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); }

/** Herringbone-ish parquet: planks 1/8 of the tile wide, staggered, each its own tone. */
export const parquet = () => once("parquet", () => {
  const L = col("#b07a46"), D = col("#6e4423");
  return paint(512, 512, (u, v) => {
    const row = Math.floor(v * 8), off = (row % 2) * 0.5;
    const pu = (u * 2 + off) % 1, plank = Math.floor(u * 2 + off) + row * 7;
    const tone = hash(plank, row, 5) * 0.35 - 0.15;
    const w = grain(pu * 0.5 + plank * 0.37, (v * 8) % 1 * 0.12 + plank * 0.21, 11 + (plank % 5), L, D);
    const gap = Math.min((v * 8) % 1, 1 - (v * 8) % 1) < 0.025 || Math.min(pu, 1 - pu) < 0.006;
    const k = gap ? 0.45 : 1 + tone;
    return [w[0] * k, w[1] * k, w[2] * k, gap ? 0.1 : w[3]];
  });
});

/** Oak panelling for walls, benches and tables: vertical grain. */
export const oak = (tone = "mid") => once("oak" + tone, () => {
  const pal = { mid: ["#9a6236", "#5c3518"], dark: ["#6b3f22", "#3a2010"], light: ["#c08a55", "#8a5a30"] }[tone];
  const L = col(pal[0]), D = col(pal[1]);
  return paint(512, 512, (u, v) => grain(v, u * 1.5, 23 + tone.length, L, D));
});

/** Carpet: deep green with a pile texture and a gold-on-red border pattern near the edges of the tile. */
export const carpet = (base = "#1f4d3a") => once("carpet" + base, () => {
  const B = col(base);
  return paint(256, 256, (u, v, x, y) => {
    const n = fbm(u, v, 16, 3, 41) * 0.25 + hash(x, y, 3) * 0.12;
    const motif = (Math.sin(u * Math.PI * 8) * Math.sin(v * Math.PI * 8)) > 0.55 ? 0.12 : 0;
    const k = 0.78 + n + motif;
    return [B[0] * k, B[1] * k, B[2] * k, 0.4 + n];
  });
});

/** A rug: one texture over the whole rug (not repeating), with a border. */
export const rug = () => once("rug", () => {
  const R = col("#7a1f28"), G = col("#d6a54a"), I = col("#5a1219");
  return paint(512, 512, (u, v, x, y) => {
    const e = Math.min(u, v, 1 - u, 1 - v);
    const n = hash(x, y, 7) * 0.14 + fbm(u, v, 24, 2, 9) * 0.15;
    let c = I;
    if (e < 0.035) c = R; else if (e < 0.05) c = G; else if (e < 0.11) {
      const m = Math.sin((u + v) * 90) > 0.3 ? G : R; c = m;
    } else if (e < 0.125) c = G;
    else { const d = Math.hypot(u - 0.5, v - 0.5); c = d < 0.12 && d > 0.105 ? G : (Math.sin(u * 40) * Math.sin(v * 40) > 0.85 ? R : I); }
    const k = 0.82 + n;
    return [c[0] * k, c[1] * k, c[2] * k, 0.45 + n];
  }, { repeat: false });
});

/** Warm plaster for the upper walls. */
export const plaster = () => once("plaster", () => {
  const C = col("#e2d6bf");
  return paint(256, 256, (u, v) => { const n = fbm(u, v, 6, 4, 77); const k = 0.9 + n * 0.16; return [C[0] * k, C[1] * k, C[2] * k, n]; });
});

/** Green buttoned leather for chairs. */
export const leather = (base = "#24553f") => once("leather" + base, () => {
  const C = col(base);
  return paint(256, 256, (u, v, x, y) => {
    const n = fbm(u, v, 20, 3, 5) * 0.2 + hash(x, y, 1) * 0.05;
    const bu = (u * 4) % 1 - 0.5, bv = (v * 4) % 1 - 0.5, d = Math.hypot(bu, bv);
    const dim = d < 0.06 ? 0.45 : 1 - Math.max(0, 0.35 - d) * 0.5;
    const k = (0.85 + n) * dim;
    return [C[0] * k, C[1] * k, C[2] * k, d < 0.06 ? 0.1 : 0.6 - (0.35 - Math.min(0.35, d))];
  });
});

/** Velvet curtain: vertical folds. */
export const velvet = () => once("velvet", () => {
  const C = col("#7d1626");
  return paint(256, 256, (u, v) => { const f = 0.5 + 0.5 * Math.sin(u * Math.PI * 12 + Math.sin(v * 3) * 0.4); const k = 0.55 + f * 0.6; return [C[0] * k, C[1] * k, C[2] * k, f]; });
});

/** Pale marble (the bench's crest plinth and the floor border). */
export const marble = () => once("marble", () => {
  const C = col("#e8e2d6"), V = col("#9b9488");
  return paint(256, 256, (u, v) => {
    const t = Math.abs(Math.sin((u * 3 + v * 2 + fbm(u, v, 3, 5, 31) * 3) * Math.PI));
    const vein = Math.pow(1 - t, 12);
    return [mix(C[0], V[0], vein), mix(C[1], V[1], vein), mix(C[2], V[2], vein), 0.5];
  });
});

/** The court's crest: scales of justice in brass on a dark disc, with KANGAROO COURT round the rim. */
export function crest(icon) {
  return once("crest", () => {
    const c = document.createElement("canvas"); c.width = c.height = 512;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(256, 230, 40, 256, 256, 250);
    grd.addColorStop(0, "#2a3f33"); grd.addColorStop(1, "#13201a");
    g.fillStyle = grd; g.beginPath(); g.arc(256, 256, 250, 0, 7); g.fill();
    g.lineWidth = 14; g.strokeStyle = "#d4a94f"; g.beginPath(); g.arc(256, 256, 236, 0, 7); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.arc(256, 256, 170, 0, 7); g.stroke();
    g.fillStyle = "#e7c66e"; g.font = "700 46px Rajdhani, 'Segoe UI', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    const ring = (text, start, dir) => {
      const step = 0.135;
      [...text].forEach((ch, i) => {
        const a = start + dir * i * step;
        g.save(); g.translate(256 + Math.cos(a) * 204, 256 + Math.sin(a) * 204); g.rotate(a + (dir > 0 ? Math.PI / 2 : -Math.PI / 2)); g.fillText(ch, 0, 0); g.restore();
      });
    };
    ring("KANGAROO", -Math.PI / 2 - 0.135 * 3.5, 1);
    ring("COURT", Math.PI / 2 + 0.135 * 2, -1);
    g.fillStyle = "#e7c66e"; g.beginPath(); g.arc(256 - 196, 256, 7, 0, 7); g.arc(256 + 196, 256, 7, 0, 7); g.fill();
    if (icon) {
      g.save(); g.translate(256 - 120, 256 - 120); g.scale(10, 10);
      g.strokeStyle = "#e7c66e"; g.lineWidth = 1.6; g.lineCap = "round"; g.lineJoin = "round";
      for (const d of icon) g.stroke(new Path2D(d));
      g.restore();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  });
}

/** Tall window glass: soft daylight with mullion shadows (emissive). */
export const windowGlow = () => once("window", () => {
  const c = document.createElement("canvas"); c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, "#fff4d8"); grd.addColorStop(1, "#ffd9a0");
  g.fillStyle = grd; g.fillRect(0, 0, 128, 256);
  g.fillStyle = "rgba(255,255,255,0.5)";
  for (let i = 0; i < 6; i++) { g.save(); g.translate(20 + i * 22, 0); g.rotate(0.25); g.fillRect(0, -40, 6, 400); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
});

export function clockFace() {
  return once("clock", () => {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#f4efe2"; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill();
    g.strokeStyle = "#2b2219"; g.lineWidth = 8; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.stroke();
    g.fillStyle = "#2b2219";
    for (let i = 0; i < 12; i++) { g.save(); g.translate(128, 128); g.rotate(i * Math.PI / 6); g.fillRect(-3, -108, 6, i % 3 ? 12 : 22); g.restore(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}
