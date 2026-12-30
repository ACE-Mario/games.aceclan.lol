// Reads which alternate recipes a Satisfactory save has unlocked, right in the browser (the file never leaves the PC).
//
//   const found = await AceSaveAlts.read(fileOrArrayBuffer, data, progress)
//     -> { ids: [recipe ids from data.json that are alternates], chunks, bytes }
//   progress(done, total) is called now and then with bytes read so far (for a progress bar)
//
// How a .sav file is laid out (game versions 0.8 to 1.x): a short header (save name, map, play time), then the
// world as a run of zlib-packed chunks. Each chunk starts with the Unreal "package tag" 0x9E2A83C1 and a small header
// that says how big the packed data is. Unpacked, the world lists every recipe you can use (the recipe manager's
// "available recipes"), each written as a path like
//   /Game/FactoryGame/Recipes/Constructor/Alternate/Recipe_Alternate_Screw.Recipe_Alternate_Screw_C
// A recipe only gets into that list once it's unlocked, so reading out every "Recipe_..._C" name and keeping the
// alternates is enough; no full save parser needed. Locked hard drive choices are schematics, not recipes, so they
// don't show up.
(function (root) {
  "use strict";
  const TAG = 0x9e2a83c1;           // Unreal's package file tag, little-endian bytes C1 83 2A 9E
  const V2 = 0x22222222;            // the newer chunk header (1.0+) has this right after the tag

  // the packed size and where the packed bytes start, for the chunk whose tag is at `o`; null if it isn't one
  function chunkAt(dv, o) {
    if (o + 48 > dv.byteLength || dv.getUint32(o, true) !== TAG) return null;
    const u64 = (p) => dv.getUint32(p, true) + dv.getUint32(p + 4, true) * 4294967296;
    // 1.0+: tag, 0x22222222, max chunk size (8), compressor (1), packed (8), unpacked (8), packed (8), unpacked (8)
    // older: tag, 0, max chunk size (8), packed (8), unpacked (8), packed (8), unpacked (8)
    const v2 = dv.getUint32(o + 4, true) === V2;
    const start = o + (v2 ? 49 : 48), packed = u64(o + (v2 ? 17 : 16));
    if (start + packed > dv.byteLength || packed <= 0 || packed > 64 * 1024 * 1024) return null;
    if (dv.getUint8(start) !== 0x78) return null;   // every zlib stream starts with 0x78
    return { start, packed };
  }

  // one zlib chunk -> its bytes, with the browser's own decompressor (zlib = "deflate" in the Compression Streams API)
  async function inflate(bytes) {
    const ds = new DecompressionStream("deflate");
    const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  }

  async function read(src, data, progress) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser can't unpack save files (it's too old).");
    const buf = src instanceof ArrayBuffer ? src : await src.arrayBuffer();
    const bytes = new Uint8Array(buf), dv = new DataView(buf);
    // the first chunk: look for the tag (the header before it is a few hundred bytes of names and numbers)
    let o = -1;
    for (let i = 0; i + 4 <= Math.min(bytes.length, 1 << 20); i++) {
      if (bytes[i] === 0xc1 && bytes[i + 1] === 0x83 && bytes[i + 2] === 0x2a && bytes[i + 3] === 0x9e && chunkAt(dv, i)) { o = i; break; }
    }
    if (o < 0) throw new Error("That doesn't look like a Satisfactory save file (.sav).");
    const latin1 = new TextDecoder("latin1");
    const names = new Set();
    // a recipe class name; the lookahead stops "Recipe_Alternate_Concrete_C" being cut at "_C"oncrete
    const RX = /Recipe_([A-Za-z0-9_]+?)_C(?![A-Za-z0-9_])/g;
    let tail = "", chunks = 0;
    while (o >= 0 && o < bytes.length) {
      const c = chunkAt(dv, o);
      if (!c) break;
      const text = tail + latin1.decode(await inflate(bytes.subarray(c.start, c.start + c.packed)));
      for (let m; (m = RX.exec(text));) names.add(m[1]);
      tail = text.slice(-300);                       // a name can be split across two chunks
      chunks++;
      o = c.start + c.packed;
      if (progress && chunks % 40 === 0) { progress(o, bytes.length); await new Promise((r) => setTimeout(r, 0)); }
    }
    if (!chunks) throw new Error("Couldn't unpack that save file.");
    if (progress) progress(bytes.length, bytes.length);
    // keep only alternates we know about (the standard recipes are always on anyway)
    const ids = [...names].filter((id) => data.recipes[id] && data.recipes[id].alt).sort();
    return { ids, chunks, bytes: bytes.length, recipesSeen: names.size };
  }

  const api = { read, chunkAt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceSaveAlts = api;
})(typeof self !== "undefined" ? self : this);
