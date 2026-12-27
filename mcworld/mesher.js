// Turns decoded chunk columns (anvil.js) into triangle lists for the world viewer.
//
// Only faces that can be seen are made: a face against a solid full block is skipped. Full blocks get Minecraft's
// "smooth lighting": every corner averages the light of the four cells in front of it, and corners tucked into a
// crease get darker (ambient occlusion). Light itself (sky and torch light, 0-15 each) goes to the shader as its own
// attribute, so the page can change the time of day without remaking any mesh.
//
// One chunk gives three lists: pass 0 solid blocks, pass 1 see-through blocks (glass, ice), pass 2 water.
// Each list: pos Float32 (x, y, z), col Uint8 (r, g, b) with face shading and occlusion already in, lit Uint8
// (sky, block) as 0-255, idx Uint32 triangles.

import { MIN_Y, H } from "./anvil.js";

export const SHAPE = { none: 0, cube: 1, boxes: 2, cross: 3, liquid: 4 };

/** Flattens blockInfo() results into typed arrays the mesher can index by block id fast. */
export class Table {
  constructor() { this.n = 0; this.cap = 0; this.boxes = []; this.grow(1024); }
  grow(cap) {
    // every field is a typed array indexed by block id; growing copies the old values over
    const copy = (name, T) => { const a = new T(cap); if (this[name]) a.set(this[name]); this[name] = a; };
    copy("shape", Uint8Array); copy("opaque", Uint8Array); copy("pass", Uint8Array);
    copy("top", Uint32Array); copy("side", Uint32Array); copy("bottom", Uint32Array);
    copy("axis", Uint8Array); copy("leaves", Uint8Array); copy("collide", Float32Array);
    this.cap = cap;
  }
  /** Adds block id `id` (they're handed out in order, 0 = air first). */
  set(id, info) {
    if (id >= this.cap) this.grow(this.cap * 2);
    this.shape[id] = SHAPE[info.shape] ?? 1;
    this.opaque[id] = info.opaque && info.shape === "cube" ? 1 : 0;
    this.pass[id] = info.pass || 0;
    this.top[id] = info.top; this.side[id] = info.side; this.bottom[id] = info.bottom;
    this.axis[id] = info.axis === "x" ? 1 : info.axis === "z" ? 2 : 0;
    this.leaves[id] = info.leaves ? 1 : info.lava ? 2 : 0;
    this.collide[id] = info.collide || 0;
    this.boxes[id] = info.boxes || null;
    this.n = Math.max(this.n, id + 1);
  }
}

// The six faces of a cube: normal, the two edge directions along the face, corner offsets (0/1), and face shade
const FACES = [
  { n: [1, 0, 0], shade: 0.6 }, { n: [-1, 0, 0], shade: 0.6 },
  { n: [0, 1, 0], shade: 1.0 }, { n: [0, -1, 0], shade: 0.5 },
  { n: [0, 0, 1], shade: 0.8 }, { n: [0, 0, -1], shade: 0.8 },
];
for (const f of FACES) {
  const a = f.n.findIndex(v => v !== 0);                     // the axis this face points along
  const u = (a + 1) % 3, v = (a + 2) % 3;
  f.axis = a; f.u = u; f.v = v;
  f.U = [0, 0, 0]; f.U[u] = 1; f.V = [0, 0, 0]; f.V[v] = 1;
  // corners in (u, v) order 00, 10, 11, 01; flipped for the negative faces so every face winds outward
  const pos = f.n[a] > 0;
  f.corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const cross = [f.U[1] * f.V[2] - f.U[2] * f.V[1], f.U[2] * f.V[0] - f.U[0] * f.V[2], f.U[0] * f.V[1] - f.U[1] * f.V[0]];
  if ((cross[a] > 0) !== pos) f.corners.reverse();
}

const AO = [0.5, 0.68, 0.84, 1.0];      // corner darkening for 3, 2, 1, 0 neighbouring solid blocks

class Out {
  constructor() { this.pos = []; this.col = []; this.lit = []; this.idx = []; this.v = 0; }
  done() {
    return { pos: new Float32Array(this.pos), col: new Uint8Array(this.col), lit: new Uint8Array(this.lit), idx: new Uint32Array(this.idx) };
  }
}

/** A small stable random number per block, so neighbouring blocks of the same kind aren't all one flat colour. */
function jitter(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return 0.94 + ((h >>> 0) % 1000) / 1000 * 0.12;
}

/**
 * Meshes the column at cols[4] (cols is the 3 x 3 block of columns around it, row by row from -z, null = nothing).
 * Columns: { blocks: Uint16Array, light: Uint8Array, minY, maxY }.
 */
export function meshColumn(cols, T) {
  const c = cols[4];
  const out = [new Out(), new Out(), new Out()];
  if (!c || c.maxY < 0) return out.map(o => o.done());
  const B = c.blocks, L = c.light;

  // block id / light at any cell, including one block into the neighbours
  const at = (x, y, z) => {
    if (y < 0 || y >= H) return 0;
    let col = c;
    if (x < 0 || x > 15 || z < 0 || z > 15) {
      col = cols[(z < 0 ? 0 : z > 15 ? 2 : 1) * 3 + (x < 0 ? 0 : x > 15 ? 2 : 1)];
      if (!col) return 0;
      x &= 15; z &= 15;
    }
    return col.blocks[(y * 16 + z) * 16 + x];
  };
  const lightAt = (x, y, z) => {
    if (y >= H) return 0xf0;
    if (y < 0) return 0;
    let col = c;
    if (x < 0 || x > 15 || z < 0 || z > 15) {
      col = cols[(z < 0 ? 0 : z > 15 ? 2 : 1) * 3 + (x < 0 ? 0 : x > 15 ? 2 : 1)];
      if (!col) return 0xf0;
      x &= 15; z &= 15;
    }
    return col.light[(y * 16 + z) * 16 + x];
  };

  const rgb = (k, colour) => [((colour >> 16) & 255) * k, ((colour >> 8) & 255) * k, (colour & 255) * k];
  const push = (o, x, y, z, r, g, b, sky, blk) => {
    o.pos.push(x, y, z);
    o.col.push(Math.min(255, r) | 0, Math.min(255, g) | 0, Math.min(255, b) | 0);
    o.lit.push(Math.min(255, sky * 17) | 0, Math.min(255, blk * 17) | 0);
    return o.v++;
  };
  const quad = (o, flip) => {
    const v = o.v - 4;
    if (flip) o.idx.push(v + 1, v + 2, v + 3, v + 1, v + 3, v);
    else o.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  };

  const y0 = Math.max(0, c.minY), y1 = Math.min(H - 1, c.maxY);
  for (let y = y0; y <= y1; y++) {
    const wy = y + MIN_Y;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + z) * 16 + x;
      const id = B[i];
      if (!id) continue;
      const shape = T.shape[id];
      if (!shape) continue;
      const pass = T.pass[id];
      const o = out[pass];
      const j = jitter(x + 7, y, z + 3) * (T.leaves[id] === 1 ? jitter(z, y * 3, x) : 1);

      if (shape === 1) {                                       // full cube
        for (let fi = 0; fi < 6; fi++) {
          const f = FACES[fi];
          const nx = x + f.n[0], ny = y + f.n[1], nz = z + f.n[2];
          const nb = at(nx, ny, nz);
          if (T.opaque[nb]) continue;
          if (pass && nb === id) continue;                     // glass next to the same glass
          if (T.leaves[id] === 1 && T.leaves[nb] === 1) continue;
          let colour = f.axis === 1 ? (f.n[1] > 0 ? T.top[id] : T.bottom[id]) : T.side[id];
          const ax = T.axis[id];                               // logs lying on their side
          if (ax === 1) colour = f.axis === 0 ? T.top[id] : T.side[id];
          if (ax === 2) colour = f.axis === 2 ? T.top[id] : T.side[id];
          const [r, g, b] = rgb(f.shade * j, colour);
          const U = f.U, V = f.V;
          let a0 = 0, a2 = 0, a1 = 0, a3 = 0;
          for (let k = 0; k < 4; k++) {
            const [cu, cv] = f.corners[k];
            const su = cu ? 1 : -1, sv = cv ? 1 : -1;
            const s1x = nx + su * U[0], s1y = ny + su * U[1], s1z = nz + su * U[2];
            const s2x = nx + sv * V[0], s2y = ny + sv * V[1], s2z = nz + sv * V[2];
            const cx = s1x + sv * V[0], cy = s1y + sv * V[1], cz = s1z + sv * V[2];
            const o1 = T.opaque[at(s1x, s1y, s1z)], o2 = T.opaque[at(s2x, s2y, s2z)];
            const o3 = o1 && o2 ? 1 : T.opaque[at(cx, cy, cz)];
            const ao = o1 && o2 ? 0 : 3 - (o1 + o2 + o3);
            // smooth light: average the open cells in front of this corner
            let sky = 0, blk = 0, cnt = 0;
            const add = l => { sky += l >> 4; blk += l & 15; cnt++; };
            add(lightAt(nx, ny, nz));
            if (!o1) add(lightAt(s1x, s1y, s1z));
            if (!o2) add(lightAt(s2x, s2y, s2z));
            if (!o3 && !(o1 && o2)) add(lightAt(cx, cy, cz));
            const px = x + (f.n[0] > 0 ? 1 : 0) + cu * U[0] + cv * V[0];
            const py = wy + (f.n[1] > 0 ? 1 : 0) + cu * U[1] + cv * V[1];
            const pz = z + (f.n[2] > 0 ? 1 : 0) + cu * U[2] + cv * V[2];
            const k2 = AO[ao];
            push(o, px, py, pz, r * k2, g * k2, b * k2, sky / cnt, blk / cnt);
            if (k === 0) a0 = ao; else if (k === 1) a1 = ao; else if (k === 2) a2 = ao; else a3 = ao;
          }
          quad(o, a0 + a2 < a1 + a3);                          // split along the brighter diagonal
        }
      } else if (shape === 2) {                                // a few boxes (slabs, stairs, fences, ...)
        const own = L[i];
        for (const bx of T.boxes[id] || []) {
          const lo = [bx[0] / 16, bx[1] / 16, bx[2] / 16], hi = [bx[3] / 16, bx[4] / 16, bx[5] / 16];
          for (let fi = 0; fi < 6; fi++) {
            const f = FACES[fi], a = f.axis, posFace = f.n[a] > 0;
            const edge = posFace ? hi[a] === 1 : lo[a] === 0;     // this face lies on the block's own side
            const nb = at(x + f.n[0], y + f.n[1], z + f.n[2]);
            if (edge && T.opaque[nb]) continue;
            // light from the cell the face looks into (or the block's own cell, whichever is brighter)
            const l = T.opaque[nb] ? own : lightAt(x + f.n[0], y + f.n[1], z + f.n[2]);
            const colour = a === 1 ? (posFace ? T.top[id] : T.bottom[id]) : T.side[id];
            const [r, g, b] = rgb(f.shade * j, colour);
            const sky = Math.max(l >> 4, own >> 4), blk = Math.max(l & 15, own & 15);
            for (const [cu, cv] of f.corners) {
              const p = [0, 0, 0];
              p[a] = posFace ? hi[a] : lo[a];
              p[f.u] = cu ? hi[f.u] : lo[f.u];
              p[f.v] = cv ? hi[f.v] : lo[f.v];
              push(o, x + p[0], wy + p[1], z + p[2], r, g, b, sky, blk);
            }
            quad(o, false);
          }
        }
      } else if (shape === 3) {                                // plants: two crossed planes, seen from both sides
        const l = L[i];
        const [r, g, b] = rgb(0.95 * j, T.side[id]);
        const s = l >> 4, bl = l & 15;
        const planes = [[[0.15, 0.15], [0.85, 0.85]], [[0.15, 0.85], [0.85, 0.15]]];
        for (const [[ax, az], [bx2, bz]] of planes) {
          for (const back of [false, true]) {
            const pts = [[ax, 0, az], [bx2, 0, bz], [bx2, 1, bz], [ax, 1, az]];
            if (back) pts.reverse();
            for (const p of pts) push(o, x + p[0], wy + p[1] * 0.9, z + p[2], r, g, b, s, bl);
            quad(o, false);
          }
        }
      } else if (shape === 4) {                                // water and lava
        const above = at(x, y + 1, z);
        const top = above === id || T.shape[above] === 4 ? 1 : 0.875;
        const lava = T.leaves[id] === 2;
        for (let fi = 0; fi < 6; fi++) {
          const f = FACES[fi];
          const nx = x + f.n[0], ny = y + f.n[1], nz = z + f.n[2];
          const nb = at(nx, ny, nz);
          if (T.opaque[nb] || T.shape[nb] === 4) continue;
          if (f.n[1] < 0 && nb) continue;                      // water resting on something
          const l = lightAt(nx, ny, nz);
          const [r, g, b] = rgb(lava ? 1 : f.shade * 0.5 + 0.5, T.side[id]);
          for (const [cu, cv] of f.corners) {
            const p = [0, 0, 0];
            p[f.axis] = f.n[f.axis] > 0 ? 1 : 0;
            p[f.u] = cu; p[f.v] = cv;
            push(o, x + p[0], wy + Math.min(p[1], top), z + p[2], r, g, b, l >> 4, lava ? 15 : l & 15);
          }
          quad(o, false);
        }
      }
    }
  }
  return out.map(o => o.done());
}

/** Top-down colours (RGBA 16 x 16) and the height of the top block for each spot, for the overview map. */
export function topView(col, T, north) {
  const px = new Uint8ClampedArray(16 * 16 * 4);
  const height = new Int16Array(256).fill(-9999);
  if (!col || col.maxY < 0) return { px, height };
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    let water = 0;
    for (let y = col.maxY; y >= Math.max(0, col.minY); y--) {
      const id = col.blocks[(y * 16 + z) * 16 + x];
      if (!id || !T.shape[id]) continue;
      if (T.pass[id] === 2) { water++; if (water < 8) continue; }
      if (T.pass[id] === 1 || T.shape[id] === 3) continue;    // look through glass and past plants
      height[z * 16 + x] = y + MIN_Y;
      let cc = T.top[id];
      let r = (cc >> 16) & 255, g = (cc >> 8) & 255, b = cc & 255;
      if (water) { const k = Math.min(0.85, 0.45 + water * 0.06); r = r * (1 - k) + 0x3f * k; g = g * (1 - k) + 0x76 * k; b = b * (1 - k) + 0xe4 * k; }
      const q = (z * 16 + x) * 4;
      px[q] = r; px[q + 1] = g; px[q + 2] = b; px[q + 3] = 255;
      break;
    }
  }
  // hill shading: lighter where the ground rises toward the north, darker where it falls (like a paper map)
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const h = height[z * 16 + x];
    if (h < -9000) continue;
    const hn = z > 0 ? height[(z - 1) * 16 + x] : north ? north[240 + x] : h;
    if (hn < -9000) continue;
    const k = h > hn ? 1.12 : h < hn ? 0.86 : 1;
    const q = (z * 16 + x) * 4;
    px[q] *= k; px[q + 1] *= k; px[q + 2] *= k;
  }
  return { px, height };
}
