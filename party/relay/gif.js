// A small animated GIF maker for ACE Relay's "Save GIF" (a chain as a slideshow, or a Flipbook as an animation).
// No libraries: GIF is an old, simple format, so this writes it directly.
//
//   const bytes = AceGif.encode(frames, width, height)    // frames: [{ data: ImageData-like RGBA, delay: ms }]
//   AceGif.download(bytes, "name.gif")
//
// How it works:
//   1. One palette for the whole GIF (GIF allows 256 colours). Drawings use few colours, so every pixel's colour is
//      rounded to 5 bits a channel, the 255 most common of those are the palette, and every pixel is mapped to its
//      nearest palette colour (cached per rounded colour, so it's quick).
//   2. Each frame is written as palette numbers, squeezed with LZW (the compression GIF uses), in 255-byte blocks.
//   3. A NETSCAPE2.0 block makes it loop forever.
window.AceGif = (() => {
  "use strict";

  // ---- 1. Palette ----------------------------------------------------------------------------------------------
  const key15 = (r, g, b) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);   // a colour rounded to 5 bits a channel

  function palette(frames) {
    const counts = new Uint32Array(32768);
    for (const f of frames) {
      const d = f.data;
      for (let i = 0; i < d.length; i += 4 * 3) counts[key15(d[i], d[i + 1], d[i + 2])]++;   // every 3rd pixel is plenty
    }
    const keys = [];
    for (let k = 0; k < 32768; k++) if (counts[k]) keys.push(k);
    keys.sort((a, b) => counts[b] - counts[a]);
    const cols = keys.slice(0, 256).map(k => [((k >> 10) & 31) << 3 | 4, ((k >> 5) & 31) << 3 | 4, (k & 31) << 3 | 4]);
    while (cols.length < 256) cols.push([0, 0, 0]);     // GIF palettes are a power of two long
    return cols;
  }

  // Nearest palette entry for a pixel, cached by its rounded colour.
  function mapper(cols) {
    const cache = new Int16Array(32768).fill(-1);
    return (r, g, b) => {
      const k = key15(r, g, b);
      let hit = cache[k];
      if (hit >= 0) return hit;
      let best = 0, bestD = Infinity;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i], dr = c[0] - r, dg = c[1] - g, db = c[2] - b;
        const dist = dr * dr * 2 + dg * dg * 3 + db * db;        // green counts most to the eye
        if (dist < bestD) { bestD = dist; best = i; }
      }
      cache[k] = best;
      return best;
    };
  }

  // ---- 2. LZW ----------------------------------------------------------------------------------------------------
  // GIF's LZW: codes start 9 bits wide (for 8-bit colour numbers), grow up to 12 bits, and the table is reset with a
  // Clear code when it's full. Codes are packed into bytes lowest bit first.
  function lzw(indices, out) {
    const MIN = 8, CLEAR = 1 << MIN, END = CLEAR + 1;
    out.push(MIN);
    let size = MIN + 1, next = END + 1;
    let table = new Map();                // (prefix code << 8 | colour) -> code
    let acc = 0, bits = 0;
    const bytes = [];
    const put = code => {
      acc |= code << bits;
      bits += size;
      while (bits >= 8) { bytes.push(acc & 255); acc >>>= 8; bits -= 8; }
    };
    put(CLEAR);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const c = indices[i], k = prefix << 8 | c;
      const hit = table.get(k);
      if (hit !== undefined) { prefix = hit; continue; }
      put(prefix);
      if (next < 4096) {
        table.set(k, next++);
        if (next > (1 << size) && size < 12) size++;
      } else {                            // table full: start again
        put(CLEAR);
        table = new Map();
        size = MIN + 1;
        next = END + 1;
      }
      prefix = c;
    }
    put(prefix);
    put(END);
    if (bits > 0) bytes.push(acc & 255);
    for (let i = 0; i < bytes.length; i += 255) {          // sub-blocks of at most 255 bytes
      const n = Math.min(255, bytes.length - i);
      out.push(n);
      for (let j = 0; j < n; j++) out.push(bytes[i + j]);
    }
    out.push(0);
  }

  // ---- 3. The file -----------------------------------------------------------------------------------------------
  function encode(frames, width, height) {
    const out = [];
    const word = n => out.push(n & 255, (n >> 8) & 255);
    const text = s => { for (const ch of s) out.push(ch.charCodeAt(0)); };
    const cols = palette(frames), near = mapper(cols);
    text("GIF89a");
    word(width); word(height);
    out.push(0xf7, 0, 0);                 // global palette, 256 colours (2^(7+1)); background 0; square pixels
    for (const c of cols) out.push(c[0], c[1], c[2]);
    out.push(0x21, 0xff, 11); text("NETSCAPE2.0"); out.push(3, 1); word(0); out.push(0);   // loop forever
    for (const f of frames) {
      out.push(0x21, 0xf9, 4, 0x04);      // graphic control: "leave this frame in place" (no transparency)
      word(Math.max(2, Math.round((f.delay || 100) / 10)));    // delay in hundredths of a second
      out.push(0, 0);
      out.push(0x2c); word(0); word(0); word(width); word(height); out.push(0);   // the image, whole size, no local palette
      const d = f.data, idx = new Uint8Array(width * height);
      for (let p = 0, i = 0; p < idx.length; p++, i += 4) idx[p] = near(d[i], d[i + 1], d[i + 2]);
      lzw(idx, out);
    }
    out.push(0x3b);                       // the end
    return new Uint8Array(out);
  }

  function download(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: "image/gif" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name.replace(/[\\/:*?"<>|]/g, "");
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return { encode, download };
})();
