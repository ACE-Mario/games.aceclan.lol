// Minecraft schematics for the Hangout's Minecraft Import Room. Reads, in the browser:
//   .litematic  Litematica (all regions merged into one build)
//   .nbt        Create mod schematics (the vanilla structure format, which Create's schematic table saves)
//   .schem      Sponge / WorldEdit schematics (versions 2 and 3)
// and turns any of them into the small "vox" model the games server keeps (server/games/hangoutbuild.py):
//   { v: 1, name, from, size: [sx, sy, sz], palette: ["minecraft:air", "minecraft:stone", "create:shaft[axis=y]", ...],
//     rle: base64 of varint pairs (palette index, run length), cells in x, then z, then y order, count }
// Palette entry 0 is always air. Empty space around the build is cropped away.

export const MAX_SIDE = 256;                 // blocks along any side, after cropping
export const MAX_SOLID = 600000;             // blocks that aren't air
export const MAX_PALETTE = 4000;

// ---- NBT -------------------------------------------------------------------------------------------------------------
async function gunzip(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return u8;                // already plain NBT
  const ds = new DecompressionStream("gzip");
  const out = new Response(new Blob([u8]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** Reads uncompressed NBT. Compounds become objects, lists arrays, long arrays BigInt64Arrays (big-endian fixed). */
export function readNBT(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = 0;
  const td = new TextDecoder();
  const str = () => { const n = dv.getUint16(p); p += 2; const s = td.decode(u8.subarray(p, p + n)); p += n; return s; };
  const count = () => { const n = dv.getInt32(p); p += 4; if (n < 0 || n > 1 << 27) throw new Error("bad NBT"); return n; };
  function val(t) {
    switch (t) {
      case 1: return dv.getInt8(p++);
      case 2: { const v = dv.getInt16(p); p += 2; return v; }
      case 3: { const v = dv.getInt32(p); p += 4; return v; }
      case 4: { const v = dv.getBigInt64(p); p += 8; return v; }
      case 5: { const v = dv.getFloat32(p); p += 4; return v; }
      case 6: { const v = dv.getFloat64(p); p += 8; return v; }
      case 7: { const n = count(); const v = new Int8Array(u8.buffer.slice(u8.byteOffset + p, u8.byteOffset + p + n)); p += n; return v; }
      case 8: return str();
      case 9: { const et = dv.getInt8(p++); const n = count(); const a = new Array(n); for (let i = 0; i < n; i++) a[i] = val(et); return a; }
      case 10: { const o = {}; for (;;) { const ct = dv.getInt8(p++); if (ct === 0) return o; const k = str(); o[k] = val(ct); } }
      case 11: { const n = count(); const a = new Int32Array(n); for (let i = 0; i < n; i++) { a[i] = dv.getInt32(p); p += 4; } return a; }
      case 12: { const n = count(); const a = new BigInt64Array(n); for (let i = 0; i < n; i++) { a[i] = dv.getBigInt64(p); p += 8; } return a; }
      default: throw new Error("Not a schematic (unknown NBT tag " + t + ").");
    }
  }
  const t = dv.getInt8(p++);
  if (t !== 10) throw new Error("Not a schematic file.");
  str();
  return val(10);
}

const stateName = e => {
  const n = String(e.Name || "minecraft:air");
  const props = e.Properties && typeof e.Properties === "object" ? Object.entries(e.Properties) : [];
  return props.length ? `${n}[${props.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join(",")}]` : n;
};
const AIRS = new Set(["minecraft:air", "minecraft:cave_air", "minecraft:void_air", "minecraft:structure_void", "minecraft:barrier", "minecraft:light"]);
const isAir = s => AIRS.has(s.split("[")[0]);

// ---- A growing block grid, cropped at the end -------------------------------------------------------------------------
class Grid {
  constructor(sx, sy, sz) {
    if (sx * sy * sz > 64e6) throw new Error(`That schematic is too big (${sx}×${sy}×${sz}).`);
    this.sx = sx; this.sy = sy; this.sz = sz;
    this.cells = new Uint16Array(sx * sy * sz);
    this.palette = ["minecraft:air"]; this.ids = new Map([["minecraft:air", 0]]);
  }
  id(state) {
    if (isAir(state)) return 0;
    let i = this.ids.get(state);
    if (i == null) {
      if (this.palette.length >= MAX_PALETTE) throw new Error("That schematic has too many kinds of block.");
      i = this.palette.length; this.palette.push(state); this.ids.set(state, i);
    }
    return i;
  }
  set(x, y, z, id) { if (x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz) this.cells[(y * this.sz + z) * this.sx + x] = id; }
  /** Crop to the blocks, re-index the palette to what's used, and pack it. */
  pack(name, from) {
    const { sx, sy, sz, cells } = this;
    let x0 = sx, y0 = sy, z0 = sz, x1 = -1, y1 = -1, z1 = -1, solid = 0;
    const used = new Uint8Array(this.palette.length);
    for (let y = 0, i = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++, i++) {
      const c = cells[i];
      if (!c) continue;
      solid++; used[c] = 1;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    if (!solid) throw new Error("That schematic is empty.");
    const w = x1 - x0 + 1, h = y1 - y0 + 1, d = z1 - z0 + 1;
    if (w > MAX_SIDE || h > MAX_SIDE || d > MAX_SIDE) throw new Error(`That build is ${w}×${h}×${d} blocks. The most is ${MAX_SIDE} along each side.`);
    if (solid > MAX_SOLID) throw new Error(`That build has ${solid.toLocaleString()} blocks. The most is ${MAX_SOLID.toLocaleString()}.`);
    const remap = new Uint16Array(this.palette.length), palette = ["minecraft:air"];
    for (let i = 1; i < this.palette.length; i++) if (used[i]) { remap[i] = palette.length; palette.push(this.palette[i]); }
    const bytes = [];
    const varint = v => { while (v > 127) { bytes.push((v & 127) | 128); v >>>= 7; } bytes.push(v); };
    let run = -1, len = 0;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const c = remap[cells[(y * sz + z) * sx + x]];
      if (c === run) len++;
      else { if (len) { varint(run); varint(len); } run = c; len = 1; }
    }
    varint(run); varint(len);
    return { v: 1, name: String(name || "Minecraft build").slice(0, 40), from, size: [w, h, d], palette, rle: b64(new Uint8Array(bytes)), count: solid };
  }
}
function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }

// ---- The three formats ----------------------------------------------------------------------------------------------
function fromLitematic(root) {
  const regions = Object.values(root.Regions || {});
  if (!regions.length) throw new Error("That .litematic has no regions.");
  const box = regions.map(r => {
    const P = r.Position, S = r.Size;
    const lo = ["x", "y", "z"].map(k => P[k] + (S[k] < 0 ? S[k] + 1 : 0));
    return { r, lo, n: ["x", "y", "z"].map(k => Math.abs(S[k])) };
  });
  const min = [0, 1, 2].map(i => Math.min(...box.map(b => b.lo[i])));
  const max = [0, 1, 2].map(i => Math.max(...box.map(b => b.lo[i] + b.n[i])));
  const g = new Grid(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  for (const { r, lo, n } of box) {
    const pal = (r.BlockStatePalette || []).map(e => g.id(stateName(e)));
    const bits = Math.max(2, 32 - Math.clz32(Math.max(1, pal.length - 1)));
    const longs = r.BlockStates || new BigInt64Array(0);
    const mask = (1n << BigInt(bits)) - 1n;
    const [nx, ny, nz] = n, ox = lo[0] - min[0], oy = lo[1] - min[1], oz = lo[2] - min[2];
    const total = nx * ny * nz;
    // Fast path through 32-bit halves: litematica packs values tightly, so one can span two longs.
    const lo32 = new Uint32Array(longs.length * 2);
    for (let i = 0; i < longs.length; i++) { const v = BigInt.asUintN(64, longs[i]); lo32[i * 2] = Number(v & 0xffffffffn); lo32[i * 2 + 1] = Number(v >> 32n); }
    const m = Number(mask);
    for (let i = 0; i < total; i++) {
      const bit = i * bits, w = bit >>> 5, off = bit & 31;
      let v = lo32[w] >>> off;
      if (off + bits > 32) v |= lo32[w + 1] << (32 - off);
      v &= m;
      const id = pal[v] || 0;
      if (!id) continue;
      const x = i % nx, z = Math.floor(i / nx) % nz, y = Math.floor(i / (nx * nz));
      g.set(ox + x, oy + y, oz + z, id);
    }
  }
  const name = root.Metadata?.Name || "";
  return g.pack(name, "litematic");
}

function fromStructure(root) {
  const size = root.size;
  const pal = root.palette || (root.palettes && root.palettes[0]);
  if (!size || !pal || !root.blocks) throw new Error("That .nbt isn't a Create or structure schematic.");
  const g = new Grid(size[0], size[1], size[2]);
  const ids = pal.map(e => g.id(stateName(e)));
  for (const b of root.blocks) {
    const id = ids[b.state] || 0;
    if (id && b.pos) g.set(b.pos[0], b.pos[1], b.pos[2], id);
  }
  return g.pack("", "create");
}

function fromSponge(root) {
  const S = root.Schematic && typeof root.Schematic === "object" && !root.Width ? root.Schematic : root;
  const W = S.Width & 0xffff, Hh = S.Height & 0xffff, L = S.Length & 0xffff;
  const palObj = S.Blocks?.Palette || S.Palette, data = S.Blocks?.Data || S.BlockData;
  if (!W || !palObj || !data) throw new Error("That .schem is in a format I can't read (old MCEdit schematics aren't supported).");
  const g = new Grid(W, Hh, L);
  const pal = [];
  for (const [state, i] of Object.entries(palObj)) pal[i] = g.id(state);
  const u8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  let p = 0;
  for (let i = 0; i < W * Hh * L && p < u8.length; i++) {
    let v = 0, s = 0, b;
    do { b = u8[p++]; v |= (b & 127) << s; s += 7; } while (b & 128);
    const id = pal[v] || 0;
    if (id) g.set(i % W, Math.floor(i / (W * L)), Math.floor(i / W) % L, id);
  }
  const name = S.Metadata?.Name || "";
  return g.pack(name, "sponge");
}

/** A File (or ArrayBuffer) -> the vox model. Throws an Error with a friendly message. */
export async function readSchematic(file, fileName = file.name || "") {
  const buf = file.arrayBuffer ? await file.arrayBuffer() : file;
  let root;
  try { root = readNBT(await gunzip(buf)); }
  catch (e) { throw new Error(/schematic|NBT/.test(e.message) ? e.message : "That file isn't a Minecraft schematic."); }
  let vox;
  if (root.Regions) vox = fromLitematic(root);
  else if (root.blocks && (root.palette || root.palettes)) vox = fromStructure(root);
  else if (root.Schematic || root.BlockData || root.Palette) vox = fromSponge(root);
  else throw new Error("That file isn't a Litematica, Create or WorldEdit schematic.");
  if (vox.from !== "litematic" || !vox.name || vox.name === "Unnamed") vox.name = fileName.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "Minecraft build";
  if (vox.palette.some(s => s.startsWith("create:"))) vox.mods = ["create"];
  return vox;
}
