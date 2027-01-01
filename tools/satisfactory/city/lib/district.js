// district.js: a skyline district, one of the four 352 m squares in the corners between the mall arms.
// The same blueprint goes in all four corners (turned 90 degrees each time).
//
//   * Streets every 88 m (16 m wide, black, glowing centre dashes, lamps at the corners) cut it into 16
//     blocks of 72 m.
//   * Each block is picked from a few kinds (seeded, so every build is the same): glass towers (square or
//     round, white bands, cyan strips, the tallest with halos), a stepped terrace building like the
//     reference "Frank" factory, a glass plaza with a round pavilion, or a park.
//   * Blocks nearer the hub are taller, so the skyline climbs towards the spire from every side.
//   * The two outer edges get the city's cyan rim.
//
// Coordinates: the north-east corner of the city. The hub corner is (H, H); the district covers
// x, y in H..H+LD. Its west edge (x = H) runs along the north arm, its south edge (y = H) along the east arm.
'use strict';
const { Plan, C, T, H, LD } = require('./kit');

const BLOCK = 8800, STREET = 1600;

/** Tiny seeded random numbers (mulberry32), so the district is the same every build. */
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function buildDistrict() {
  const p = new Plan('ACE City 6 District (place in all four corners)');
  const rand = rng(2027);
  const inStreet = w => ((w % BLOCK) + BLOCK) % BLOCK < STREET;

  // pick every block's kind first, so the deck knows where the parks are
  const blocks = [];
  for (let bi = 0; bi < 4; bi++) for (let bj = 0; bj < 4; bj++) {
    const u0 = bi * BLOCK + STREET, v0 = bj * BLOCK + STREET, size = BLOCK - STREET;
    const near = 1 - Math.hypot(bi + 0.5, bj + 0.5) / Math.hypot(4, 4); // 1 next to the hub, ~0 at the far corner
    let kind;
    if (bi === 0 && bj === 0) kind = 'twin';           // hub corner: the tallest pair, with halos
    else if (bi + bj === 6) kind = 'park';             // far corner: a park to end on
    else { const r = rand(); kind = r < 0.5 ? 'towers' : r < 0.68 ? 'terrace' : r < 0.86 ? 'plaza' : 'park'; }
    blocks.push({ bi, bj, x: H + u0, y: H + v0, size, cx: H + u0 + size / 2, cy: H + v0 + size / 2, near, kind });
  }
  const blockAt = (x, y) => blocks.find(b => x >= b.x && x < b.x + b.size && y >= b.y && y < b.y + b.size);

  // ---- deck ----------------------------------------------------------------------------------------
  p.deck(H, H, H + LD, H + LD, (x, y) => {
    if (inStreet(x - H) || inStreet(y - H)) return C.road;
    const b = blockAt(x, y);
    return b && b.kind === 'park' ? C.lawn : C.pave;
  });

  // ---- streets: centre dashes, lamps at every corner --------------------------------------------------
  for (let k = 0; k < 4; k++) {
    const c = H + k * BLOCK + STREET / 2;
    for (let w = H + 800; w < H + LD; w += 1600) {
      if (!inStreet(w - H)) { p.mark(c, w, 90); p.mark(w, c, 0); }
    }
  }
  // (two opposite corners per block: with the neighbours' lamps every crossing still gets one on each side)
  for (const b of blocks) for (const [dx, dy] of [[0, 0], [1, 1]]) {
    const x = b.x + 200 + dx * (b.size - 400), y = b.y + 200 + dy * (b.size - 400);
    p.lamp(x, y, [dx ? 1 : -1, 0, 0]);
  }

  // ---- blocks ----------------------------------------------------------------------------------------
  const rows = (lo, hi, near) => Math.round(lo + (hi - lo) * near * (0.75 + 0.5 * rand()));
  for (const b of blocks) {
    const { cx, cy, near } = b;
    if (b.kind === 'twin') {
      // two round towers, one square, halos on the round ones
      p.tower({ x: cx - 1600, y: cy + 1600, r: 1600, rows: 46, band: 3, halo: true });
      p.tower({ x: cx + 1600, y: cy - 1600, r: 1600, rows: 38, band: 3, halo: true, accent: C.amber });
      p.tower({ x: cx + 2000, y: cy + 2000, w: 1600, d: 1600, rows: 24, band: 2 });
    } else if (b.kind === 'towers') {
      const round = rand() < 0.4;
      const main = rows(12, 40, near);
      if (round) p.tower({ x: cx - 800, y: cy - 800, r: 1600 + 400 * Math.floor(rand() * 2), rows: main, band: 3, halo: main > 30 });
      else p.tower({ x: cx - 800, y: cy - 800, w: 3200, d: 2400, rows: main, band: 3, halo: main > 30 });
      p.tower({ x: cx + 2000, y: cy + 2000, w: 1600, d: 1600, rows: rows(6, 22, near), band: 2, accent: rand() < 0.3 ? C.amber : C.cyan });
      if (rand() < 0.5) p.tower({ x: cx + 2000, y: cy - 2400, w: 1600, d: 1600, rows: rows(5, 14, near), band: 2 });
    } else if (b.kind === 'terrace') {
      // stepped white terraces: three floors of glass, each smaller, glass roof on each step
      let z = 0;
      for (const w of [5600, 4000, 2400]) {
        const rim = [];
        for (let u = -w / 2 + T / 2; u < w / 2; u += T) { rim.push([cx + u, cy - w / 2, [0, -1, 0]]); rim.push([cx + u, cy + w / 2, [0, 1, 0]]); }
        for (let v = -w / 2 + T / 2; v < w / 2; v += T) { rim.push([cx - w / 2, cy + v, [-1, 0, 0]]); rim.push([cx + w / 2, cy + v, [1, 0, 0]]); }
        for (let row = 0; row < 3; row++) rim.forEach(([x, y, n], i) => {
          if (z === 0 && row === 0 && i % 3 === 1) return; // doorways
          p.wall(x, y, z + row * 400, n, row !== 2);
          if (row === 2) p.strip(x + n[0] * 30, y + n[1] * 30, z + row * 400 + 150, n);
        });
        z += 1200;
        for (let u = -w / 2 + T / 2; u < w / 2; u += T) for (let v = -w / 2 + T / 2; v < w / 2; v += T) p.glass(cx + u, cy + v, z);
      }
    } else if (b.kind === 'plaza') {
      // a glass disc, a ring of lamps, and a small round glass pavilion in the middle
      p.disc(cx, cy, 2800, C.floor, { top: 3, glass: true });
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; p.lamp(cx + 3200 * Math.cos(a), cy + 3200 * Math.sin(a), [-Math.cos(a), -Math.sin(a), 0]); }
      p.tower({ x: cx, y: cy, r: 1000, rows: 2, band: 2 });
    } else {
      // park: lamps on a ring path, a few glowing markers like flower beds
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; p.lamp(cx + 2400 * Math.cos(a), cy + 2400 * Math.sin(a), [Math.cos(a), Math.sin(a), 0]); }
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; p.mark(cx + 1400 * Math.cos(a), cy + 1400 * Math.sin(a), a * 180 / Math.PI + 90, C.amber); }
    }
  }

  // ---- outer edges and alignment posts ----------------------------------------------------------------
  p.rim(H + LD, H, H + LD, H + LD, [1, 0, 0]);
  p.rim(H, H + LD, H + LD, H + LD, [0, 1, 0]);
  p.align(H + 300, H + 300, 'HUB CORNER\r\nLINE UP HERE', [-Math.SQRT1_2, -Math.SQRT1_2, 0]);
  p.align(H + 300, H + LD - 300, 'ARM SIDE\r\nLINE UP HERE', [-1, 0, 0]);
  p.align(H + LD - 300, H + 300, 'ARM SIDE\r\nLINE UP HERE', [0, -1, 0]);
  return { p, blocks: blocks.map(b => b.kind) };
}

module.exports = { buildDistrict };
