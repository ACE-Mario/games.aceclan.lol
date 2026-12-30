// The world viewer's background worker: fetches chunks, unpacks them and builds their meshes, so the page itself only
// draws. app.js talks to it with messages:
//
//   page -> worker  { type: "open", source }          source = { kind: "remote", base, world, dim }
//                                                     or { kind: "local", regions: { "r.0.0": File, ... } }
//                   { type: "view", cx, cz, r }        where the camera is (chunk) and how far to draw (chunks)
//   worker -> page  { type: "palette", add: [[id, state, label, collide, liquid, drawn], ...] }   new block kinds, before any chunk uses them
//                   { type: "chunk", cx, cz, meshes: [3 x {pos, col, lit, idx}], blocks, top, height, things }
//                     things = the chunk's signs, containers and lecterns (see readThings below)
//                   { type: "drop", keys: ["cx,cz", ...] }   chunks that went out of range
//                   { type: "status", loaded, queued, failed, error }

import { readNBT, unpack, decodeChunk, MIN_Y, H } from "./anvil.js";
import { blockInfo } from "./blocks.js";
import { Table, meshColumn, topView } from "./mesher.js";
import { readThings } from "./things.js";

const BATCH = 32;                 // chunks per request
const PARALLEL = 3;               // requests at once
const KEEP = 3;                   // keep chunk data this many chunks past the draw distance

const T = new Table();
const ids = new Map([["minecraft:air", 0]]);
T.set(0, blockInfo("minecraft:air"));
let pendingPalette = [];
function idOf(state) {
  let id = ids.get(state);
  if (id === undefined) {
    id = ids.size;
    ids.set(state, id);
    const info = blockInfo(state);
    T.set(id, info);
    pendingPalette.push([id, state, info.label, info.collide, info.shape === "liquid" ? 1 : 0, info.shape === "none" ? 0 : 1]);
  }
  return id;
}

let source = null;
let gen = 0;                      // bumped when a new world/dimension opens: answers for an older one are thrown away
const cols = new Map();           // "cx,cz" -> column, or null for "nothing saved there"
const meshed = new Set();
const asked = new Set();          // requested and not back yet
let view = { cx: 0, cz: 0, r: 8 };
let failed = 0, lastError = "";
let inflight = 0;

const key = (x, z) => x + "," + z;

self.onmessage = e => {
  const m = e.data;
  if (m.type === "open") {
    gen++;
    source = m.source;
    cols.clear(); meshed.clear(); asked.clear();
    failed = 0; lastError = ""; inflight = 0;
    regionHeads.clear();
  } else if (m.type === "view") {
    view = { cx: m.cx, cz: m.cz, r: m.r };
    trim();
    meshReady();
    pump();
  }
};

// ---- What to load next ------------------------------------------------------------------------------------------------
/** Chunks around the camera, nearest first, out to the draw distance plus one ring (meshing needs the neighbours). */
function wanted() {
  const out = [];
  const R = view.r + 1;
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const d = dx * dx + dz * dz;
    if (d > R * R + R) continue;
    out.push([d, view.cx + dx, view.cz + dz]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out;
}

function pump() {
  if (!source) return;
  while (inflight < PARALLEL) {
    const batch = [];
    for (const [, x, z] of wanted()) {
      const k = key(x, z);
      if (cols.has(k) || asked.has(k)) continue;
      batch.push([x, z]);
      if (batch.length >= BATCH) break;
    }
    if (!batch.length) break;
    for (const [x, z] of batch) asked.add(key(x, z));
    inflight++;
    const g = gen;
    fetchChunks(batch).then(list => g === gen && take(list), err => {
      if (g !== gen) return;
      failed += batch.length; lastError = String(err && err.message || err);
      for (const [x, z] of batch) { asked.delete(key(x, z)); cols.set(key(x, z), null); }
    }).finally(() => {
      if (g !== gen) return;
      inflight--;
      status();
      pump();
    });
  }
  status();
}

function status() {
  let loaded = 0;
  for (const v of cols.values()) if (v) loaded++;
  self.postMessage({ type: "status", loaded, queued: asked.size, failed, error: lastError, meshed: meshed.size });
}

/** Forget chunks that are now far away. */
function trim() {
  const R = view.r + KEEP, drop = [];
  for (const k of cols.keys()) {
    const [x, z] = k.split(",").map(Number);
    if (Math.abs(x - view.cx) > R || Math.abs(z - view.cz) > R) {
      cols.delete(k);
      if (meshed.delete(k)) drop.push(k);
    }
  }
  if (drop.length) self.postMessage({ type: "drop", keys: drop });
}

// ---- Getting chunk bytes -------------------------------------------------------------------------------------------
async function fetchChunks(batch) {
  if (source.kind === "remote") {
    const url = `${source.base}/api/mcsave/${encodeURIComponent(source.world)}/${source.dim}/chunks?c=` + batch.map(([x, z]) => x + "," + z).join(";");
    const r = await fetch(url);
    if (!r.ok) throw new Error("The games server said " + r.status);
    const u8 = new Uint8Array(await r.arrayBuffer());
    const dv = new DataView(u8.buffer);
    const out = [];
    for (let p = 0; p + 13 <= u8.length;) {
      const cx = dv.getInt32(p), cz = dv.getInt32(p + 4), comp = u8[p + 8], len = dv.getUint32(p + 9);
      p += 13;
      out.push({ cx, cz, comp, bytes: u8.subarray(p, p + len) });
      p += len;
    }
    return out;
  }
  // a world folder picked from this computer: read the region files directly
  const out = [];
  for (const [cx, cz] of batch) out.push({ cx, cz, ...(await localChunk(cx, cz)) });
  return out;
}

const regionHeads = new Map();    // "r.x.z" -> Promise of its 4 KB location table (or null)
async function localChunk(cx, cz) {
  const name = `r.${cx >> 5}.${cz >> 5}`;
  const file = source.regions[name];
  if (!file) return { comp: 0, bytes: null };
  if (!regionHeads.has(name)) regionHeads.set(name, file.slice(0, 4096).arrayBuffer().then(b => new DataView(b)));
  const head = await regionHeads.get(name);
  const entry = head.getUint32(4 * ((cx & 31) + (cz & 31) * 32));
  const offset = entry >>> 8, sectors = entry & 255;
  if (offset < 2 || !sectors) return { comp: 0, bytes: null };
  const buf = new Uint8Array(await file.slice(offset * 4096, (offset + sectors) * 4096).arrayBuffer());
  const dv = new DataView(buf.buffer);
  const len = dv.getUint32(0), comp = buf[4];
  if (comp & 128) return { comp: 0, bytes: null };   // stored outside the region file (huge chunk): skipped
  return { comp, bytes: buf.subarray(5, 4 + len) };
}

// ---- Decoding and meshing ---------------------------------------------------------------------------------------------
async function take(list) {
  const g = gen;
  for (const { cx, cz, comp, bytes } of list) {
    const k = key(cx, cz);
    asked.delete(k);
    let col = null;
    if (comp && bytes && bytes.length) {
      try {
        const root = readNBT(await unpack(comp, bytes));
        if (g !== gen) return;
        col = decodeChunk(root, idOf);
        if (col && !col.empty) { fixLight(col); col.things = readThings(root); } else col = null;
      } catch (err) {
        failed++; lastError = "chunk " + k + ": " + (err.message || err);
        col = null;
      }
    }
    cols.set(k, col);
  }
  meshReady();
}

/** Fills in sky light where the save didn't keep any (sections in open sky, or worlds saved without light). */
function fixLight(col) {
  const height = new Int16Array(256).fill(-1);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    for (let y = col.maxY; y >= col.minY; y--) {
      const id = col.blocks[(y * 16 + z) * 16 + x];
      if (id && (T.opaque[id] || T.shape[id] === 4 || T.leaves[id] === 1)) { height[z * 16 + x] = y; break; }
    }
  }
  col.height = height;
  for (let s = 0; s < H / 16; s++) {
    if (col.hasLight && col.lit[s]) continue;
    for (let i = 0; i < 4096; i++) {
      const c = s * 4096 + i, y = (c >> 8), zx = c & 255;
      const sky = y > height[zx] ? 15 : col.hasLight ? 0 : 5;     // no light saved at all: keep indoors visible
      col.light[c] = (sky << 4) | (col.light[c] & 15);
    }
  }
}

function meshReady() {
  const R = view.r;
  const ready = [];
  for (const [d, x, z] of wanted()) {
    if (d > R * R + R) continue;
    const k = key(x, z);
    if (meshed.has(k) || !cols.get(k)) continue;
    let all = true;
    for (let dz = -1; dz <= 1 && all; dz++) for (let dx = -1; dx <= 1; dx++) if (!cols.has(key(x + dx, z + dz))) { all = false; break; }
    if (all) ready.push([x, z]);
  }
  for (const [x, z] of ready) {
    const around = [];
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) around.push(cols.get(key(x + dx, z + dz)) || null);
    const col = around[4];
    const meshes = meshColumn(around, T);
    const north = cols.get(key(x, z - 1));
    const top = topView(col, T, north && north.topHeight);
    col.topHeight = top.height;
    meshed.add(key(x, z));
    if (pendingPalette.length) { self.postMessage({ type: "palette", add: pendingPalette }); pendingPalette = []; }
    const blocks = col.blocks.slice();
    const height = top.height.slice();
    const transfer = [blocks.buffer, top.px.buffer, height.buffer];
    for (const m of meshes) transfer.push(m.pos.buffer, m.col.buffer, m.lit.buffer, m.idx.buffer);
    self.postMessage({ type: "chunk", cx: x, cz: z, meshes, blocks, top: top.px, height, minY: MIN_Y, things: col.things || [] }, transfer);
  }
}
