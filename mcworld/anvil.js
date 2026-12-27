// Reads Minecraft's save format (Anvil region files and the NBT inside them) in the browser, for the world viewer.
// Pure functions, no DOM: worker.js runs them off the main thread.
//
// What it understands:
//   compression  gzip (1), zlib (2), none (3) and LZ4 (4, the 1.20.5+ server option)
//   chunks       1.18+ (sections[].block_states), 1.13-1.17 (Level.Sections[].Palette/BlockStates, both the
//                packed-across-longs layout before 1.16 and the one-long-per-group layout after), and pre-1.13
//                worlds (numeric block ids, see LEGACY at the bottom)
//   light        the SkyLight / BlockLight the game stored with each section, when it stored any
//
// A decoded chunk is a "column": 16 x 16 blocks wide and H = 384 tall (y -64 .. 319, enough for every version),
// kept as flat arrays indexed  ((y - MIN_Y) * 16 + z) * 16 + x.

export const MIN_Y = -64;
export const H = 384;
export const CELLS = 16 * 16 * H;

// ---- Decompression ----------------------------------------------------------------------------------------------------
async function inflate(bytes, kind) {
  const ds = new DecompressionStream(kind);
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** LZ4 as Minecraft writes it (lz4-java's LZ4BlockOutputStream): "LZ4Block" frames, each raw or LZ4-compressed. */
function lz4Blocks(src) {
  const parts = [];
  let p = 0, total = 0;
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  while (p + 21 <= src.length) {
    const magic = String.fromCharCode(...src.subarray(p, p + 8));
    if (magic !== "LZ4Block") break;
    const method = src[p + 8] & 0xf0;
    const clen = dv.getInt32(p + 9, true), dlen = dv.getInt32(p + 13, true);
    p += 21;                                      // magic, token, two lengths, checksum
    if (dlen === 0) break;                        // the end marker
    const block = src.subarray(p, p + clen);
    p += clen;
    const out = method === 0x10 ? block.slice() : lz4Raw(block, dlen);
    parts.push(out); total += out.length;
  }
  const all = new Uint8Array(total);
  let o = 0;
  for (const part of parts) { all.set(part, o); o += part.length; }
  return all;
}

/** One plain LZ4 block (literals + back references). */
function lz4Raw(src, size) {
  const dst = new Uint8Array(size);
  let s = 0, d = 0;
  while (s < src.length) {
    const token = src[s++];
    let lit = token >> 4;
    if (lit === 15) { let b; do { b = src[s++]; lit += b; } while (b === 255); }
    dst.set(src.subarray(s, s + lit), d); s += lit; d += lit;
    if (s >= src.length) break;                   // the last sequence has literals only
    const off = src[s] | (src[s + 1] << 8); s += 2;
    let len = token & 15;
    if (len === 15) { let b; do { b = src[s++]; len += b; } while (b === 255); }
    len += 4;
    for (let i = 0; i < len; i++, d++) dst[d] = dst[d - off];   // byte by byte: copies may overlap
  }
  return dst;
}

/** A chunk's stored bytes -> its uncompressed NBT bytes. */
export async function unpack(comp, bytes) {
  if (comp === 1) return inflate(bytes, "gzip");
  if (comp === 2) return inflate(bytes, "deflate");
  if (comp === 3) return bytes;
  if (comp === 4) return lz4Blocks(bytes);
  throw new Error("unknown chunk compression " + comp);
}

/** A whole file that may or may not be gzipped (level.dat, player files). */
export async function maybeGunzip(u8) {
  return u8[0] === 0x1f && u8[1] === 0x8b ? inflate(u8, "gzip") : u8;
}

// ---- NBT ------------------------------------------------------------------------------------------------------------
// Compounds become objects and lists arrays. Long arrays come back as Uint32Arrays of (low, high) word pairs,
// which is what the bit unpacking below wants (JavaScript has no fast 64-bit ints).
export function readNBT(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const td = new TextDecoder();
  let p = 0;
  const str = () => { const n = dv.getUint16(p); p += 2; const s = td.decode(u8.subarray(p, p + n)); p += n; return s; };
  const count = () => { const n = dv.getInt32(p); p += 4; if (n < 0 || n > 1 << 26) throw new Error("bad NBT length"); return n; };
  function val(t) {
    switch (t) {
      case 1: return dv.getInt8(p++);
      case 2: { const v = dv.getInt16(p); p += 2; return v; }
      case 3: { const v = dv.getInt32(p); p += 4; return v; }
      case 4: { const v = Number(dv.getBigInt64(p)); p += 8; return v; }
      case 5: { const v = dv.getFloat32(p); p += 4; return v; }
      case 6: { const v = dv.getFloat64(p); p += 8; return v; }
      case 7: { const n = count(); const v = u8.slice(p, p + n); p += n; return v; }
      case 8: return str();
      case 9: { const et = dv.getInt8(p++); const n = count(); const a = new Array(n); for (let i = 0; i < n; i++) a[i] = val(et); return a; }
      case 10: { const o = {}; for (;;) { const ct = dv.getInt8(p++); if (ct === 0) return o; const k = str(); o[k] = val(ct); } }
      case 11: { const n = count(); const a = new Int32Array(n); for (let i = 0; i < n; i++, p += 4) a[i] = dv.getInt32(p); return a; }
      case 12: {
        const n = count(); const a = new Uint32Array(n * 2);
        for (let i = 0; i < n; i++, p += 8) { a[2 * i + 1] = dv.getUint32(p); a[2 * i] = dv.getUint32(p + 4); }
        return a;
      }
      default: throw new Error("unknown NBT tag " + t);
    }
  }
  const t = dv.getInt8(p++);
  if (t !== 10) throw new Error("not NBT");
  str();
  return val(10);
}

/** n bits starting at bit `pos` of a (low, high) word array. */
function bitsAt(words, pos, n) {
  const w = pos >>> 5, sh = pos & 31;
  let v = words[w] >>> sh;
  if (sh + n > 32) v |= words[w + 1] << (32 - sh);
  return v & ((1 << n) - 1);
}

/**
 * One palette entry -> "minecraft:oak_stairs[facing=east,half=bottom]". Palette entries come in three shapes:
 *   up to 26.2   {Name: "minecraft:oak_stairs", Properties: {facing: "east", ...}}
 *   26.3+        "minecraft:deepslate" (no properties), {id: "minecraft:oak_stairs", properties: {...}},
 *                and {"": "minecraft:dirt"} for a plain name in a list that mixes both kinds
 */
export function stateName(e) {
  if (typeof e === "string") return e;
  if (!e || typeof e !== "object") return "minecraft:air";
  const n = String(e.Name || e.id || e[""] || "minecraft:air");
  const raw = e.Properties || e.properties;
  const props = raw && typeof raw === "object" ? Object.entries(raw) : [];
  if (!props.length) return n;
  props.sort(([a], [b]) => (a < b ? -1 : 1));
  return n + "[" + props.map(([k, v]) => k + "=" + v).join(",") + "]";
}

// ---- Chunk -> column --------------------------------------------------------------------------------------------------
/**
 * Decodes one chunk's NBT into a column.
 * idOf(stateString) -> the viewer's own block id (0 = air), so palettes from every chunk share one numbering.
 * Returns { blocks: Uint16Array(CELLS), light: Uint8Array(CELLS) (sky << 4 | block), hasLight, minY, maxY } or null.
 */
export function decodeChunk(root, idOf) {
  const dataVersion = root.DataVersion || 0;
  const level = root.Level || root;              // before 1.18 everything sat under "Level"
  const sections = root.sections || level.sections || level.Sections;
  if (!Array.isArray(sections)) return null;
  const status = String(root.Status || level.Status || "full").replace("minecraft:", "");
  if (status && !["full", "postprocessed", "spawn", "heightmaps", "light", "features", "fullchunk"].includes(status)) return null;
  const blocks = new Uint16Array(CELLS);
  const light = new Uint8Array(CELLS);
  const lit = new Uint8Array(H / 16);            // which sections came with light
  let minY = H, maxY = -1, hasLight = false;
  const spanning = dataVersion > 0 && dataVersion < 2529;   // 1.13-1.15 pack values across long boundaries

  for (const s of sections) {
    const sy = s.Y | 0;
    const base = (sy * 16 - MIN_Y) * 256;         // first cell of this section in the column
    if (base < 0 || base >= CELLS) continue;
    let filled = false;

    const bs = s.block_states;                    // 1.18+
    const palette = bs ? bs.palette : s.Palette;
    const data = bs ? bs.data : s.BlockStates;
    if (Array.isArray(palette) && palette.length) {
      const ids = palette.map(e => idOf(stateName(e)));
      if (!data || palette.length === 1) {
        if (ids[0]) { blocks.fill(ids[0], base, base + 4096); filled = true; }
      } else {
        const bits = Math.max(4, Math.ceil(Math.log2(palette.length)));
        const per = Math.floor(64 / bits);
        for (let i = 0; i < 4096; i++) {
          const pos = spanning ? i * bits : Math.floor(i / per) * 64 + (i % per) * bits;
          if ((pos >>> 5) >= data.length) break;
          const id = ids[bitsAt(data, pos, bits)] || 0;
          if (id) { blocks[base + i] = id; filled = true; }
        }
      }
    } else if (s.Blocks instanceof Uint8Array) {  // pre-1.13: numeric ids + 4-bit data values
      const add = s.Add instanceof Uint8Array ? s.Add : null;
      const meta = s.Data instanceof Uint8Array ? s.Data : null;
      for (let i = 0; i < 4096; i++) {
        let b = s.Blocks[i];
        if (add) b |= ((add[i >> 1] >> ((i & 1) * 4)) & 15) << 8;
        if (!b) continue;
        const m = meta ? (meta[i >> 1] >> ((i & 1) * 4)) & 15 : 0;
        const id = idOf(legacyName(b, m));
        if (id) { blocks[base + i] = id; filled = true; }
      }
    }

    const sky = s.SkyLight, bl = s.BlockLight;
    if (sky instanceof Uint8Array && sky.length === 2048) {
      for (let i = 0; i < 4096; i++) light[base + i] = ((sky[i >> 1] >> ((i & 1) * 4)) & 15) << 4;
      lit[(base / 4096) | 0] = 1; hasLight = true;
    }
    if (bl instanceof Uint8Array && bl.length === 2048) {
      for (let i = 0; i < 4096; i++) light[base + i] |= (bl[i >> 1] >> ((i & 1) * 4)) & 15;
      hasLight = true;
    }
    if (filled) {
      const y0 = sy * 16 - MIN_Y;
      if (y0 < minY) minY = y0;
      if (y0 + 15 > maxY) maxY = y0 + 15;
    }
  }
  if (maxY < 0) return { blocks, light, hasLight: false, lit, minY: 0, maxY: -1, empty: true };
  return { blocks, light, hasLight, lit, minY, maxY };
}

// ---- Pre-1.13 worlds -------------------------------------------------------------------------------------------------
// The common numeric ids (with their data value where it changes the look). Anything else shows as stone-grey.
const COLOURS16 = ["white", "orange", "magenta", "light_blue", "yellow", "lime", "pink", "gray", "light_gray", "cyan",
  "purple", "blue", "brown", "green", "red", "black"];
const WOODS = ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak"];
const LEGACY = {
  1: m => ["stone", "granite", "polished_granite", "diorite", "polished_diorite", "andesite", "polished_andesite"][m] || "stone",
  2: "grass_block", 3: m => (m === 1 ? "coarse_dirt" : m === 2 ? "podzol" : "dirt"), 4: "cobblestone",
  5: m => WOODS[m & 7] + "_planks", 6: m => WOODS[m & 7] + "_sapling", 7: "bedrock", 8: "water", 9: "water",
  10: "lava", 11: "lava", 12: m => (m ? "red_sand" : "sand"), 13: "gravel", 14: "gold_ore", 15: "iron_ore", 16: "coal_ore",
  17: m => WOODS[m & 3] + "_log", 18: m => WOODS[m & 3] + "_leaves", 19: "sponge", 20: "glass", 21: "lapis_ore",
  22: "lapis_block", 23: "dispenser", 24: "sandstone", 25: "note_block", 26: "red_bed", 27: "powered_rail", 28: "detector_rail",
  30: "cobweb", 31: m => (m === 2 ? "fern" : "short_grass"), 32: "dead_bush", 35: m => COLOURS16[m] + "_wool",
  37: "dandelion", 38: "poppy", 39: "brown_mushroom", 40: "red_mushroom", 41: "gold_block", 42: "iron_block",
  43: "smooth_stone_slab[type=double]", 44: m => "smooth_stone_slab[type=" + (m & 8 ? "top" : "bottom") + "]",
  45: "bricks", 46: "tnt", 47: "bookshelf", 48: "mossy_cobblestone", 49: "obsidian", 50: "torch", 51: "fire", 52: "spawner",
  53: m => stairs("oak", m), 54: "chest", 55: "redstone_wire", 56: "diamond_ore", 57: "diamond_block", 58: "crafting_table",
  59: "wheat", 60: "farmland", 61: "furnace", 62: "furnace", 63: "oak_sign", 64: "oak_door", 65: "ladder", 66: "rail",
  67: m => stairs("cobblestone", m), 68: "oak_wall_sign", 70: "stone_pressure_plate", 72: "oak_pressure_plate",
  73: "redstone_ore", 74: "redstone_ore", 75: "redstone_torch", 76: "redstone_torch", 78: m => "snow[layers=" + ((m & 7) + 1) + "]",
  79: "ice", 80: "snow_block", 81: "cactus", 82: "clay", 83: "sugar_cane", 84: "jukebox", 85: "oak_fence", 86: "carved_pumpkin",
  87: "netherrack", 88: "soul_sand", 89: "glowstone", 91: "jack_o_lantern", 92: "cake", 95: m => COLOURS16[m] + "_stained_glass",
  96: "oak_trapdoor", 97: "stone", 98: m => ["stone_bricks", "mossy_stone_bricks", "cracked_stone_bricks", "chiseled_stone_bricks"][m & 3],
  99: "brown_mushroom_block", 100: "red_mushroom_block", 101: "iron_bars", 102: "glass_pane", 103: "melon", 106: "vine",
  107: "oak_fence_gate", 108: m => stairs("brick", m), 109: m => stairs("stone_brick", m), 110: "mycelium", 111: "lily_pad",
  112: "nether_bricks", 113: "nether_brick_fence", 114: m => stairs("nether_brick", m), 116: "enchanting_table",
  118: "cauldron", 120: "end_portal_frame", 121: "end_stone", 123: "redstone_lamp", 124: "redstone_lamp[lit=true]",
  125: m => WOODS[m & 7] + "_slab[type=double]", 126: m => WOODS[m & 7] + "_slab[type=" + (m & 8 ? "top" : "bottom") + "]",
  128: m => stairs("sandstone", m), 129: "emerald_ore", 130: "ender_chest", 133: "emerald_block",
  134: m => stairs("spruce", m), 135: m => stairs("birch", m), 136: m => stairs("jungle", m), 138: "beacon",
  139: "cobblestone_wall", 140: "flower_pot", 141: "carrots", 142: "potatoes", 145: "anvil", 146: "trapped_chest",
  152: "redstone_block", 153: "nether_quartz_ore", 154: "hopper", 155: "quartz_block", 156: m => stairs("quartz", m),
  159: m => COLOURS16[m] + "_terracotta", 160: m => COLOURS16[m] + "_stained_glass_pane",
  161: m => WOODS[4 + (m & 1)] + "_leaves", 162: m => WOODS[4 + (m & 1)] + "_log", 163: m => stairs("acacia", m),
  164: m => stairs("dark_oak", m), 165: "slime_block", 167: "iron_trapdoor", 168: "prismarine", 169: "sea_lantern",
  170: "hay_block", 171: m => COLOURS16[m] + "_carpet", 172: "terracotta", 173: "coal_block", 174: "packed_ice",
  175: m => ["sunflower", "lilac", "tall_grass", "large_fern", "rose_bush", "peony"][m & 7] || "tall_grass",
  179: "red_sandstone", 180: m => stairs("red_sandstone", m), 183: "spruce_fence_gate", 188: "spruce_fence",
  189: "birch_fence", 190: "jungle_fence", 191: "dark_oak_fence", 192: "acacia_fence", 198: "end_rod", 201: "purpur_block",
  206: "end_stone_bricks", 208: "dirt_path", 213: "magma_block", 214: "nether_wart_block", 215: "red_nether_bricks",
  216: "bone_block", 251: m => COLOURS16[m] + "_concrete", 252: m => COLOURS16[m] + "_concrete_powder",
};
function stairs(wood, m) {
  const facing = ["east", "west", "south", "north"][m & 3];
  return wood + "_stairs[facing=" + facing + ",half=" + (m & 4 ? "top" : "bottom") + "]";
}
function legacyName(id, meta) {
  const e = LEGACY[id];
  const n = typeof e === "function" ? e(meta) : e || "stone";
  return "minecraft:" + n;
}
