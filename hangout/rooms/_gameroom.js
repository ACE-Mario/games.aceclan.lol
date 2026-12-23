// Chunky furniture for the game rooms (Arcade, Casino, Card Room), in the Senseless look (hangout/STYLE.md):
// a few big rounded blocks per piece, one solid colour per part, matte, merged by kit.model into one mesh per colour.
// Lamps draw their fitting and add a baked light (kit.lamp), so a room can have as many as it needs.
// Any room may import these. Every piece takes x, z (and ry: the way a sitter or the front faces, like doors).

export const C = {
  woodDark: "#3a2619", wood: "#6b4a2f", woodLight: "#9a7048", brass: "#c89b3c", iron: "#2b2622",
  cream: "#efe2c4", ink: "#24180f", shade: "#ffdca8", bulb: "#ffe6bf", plant: "#4f7a3a", plantDark: "#3b5f2c", pot: "#8a5a3c",
};
const BRASS = { metalness: 0.45, roughness: 0.5 };

/** Where a point (lx, lz) in a piece's own space lands in the room, for a piece at x, z turned by ry. */
export function local(x, z, ry, lx, lz) {
  const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
  return { x: x + lx * c + lz * s, z: z - lx * s + lz * c };
}

/** A sofa, len wide: plinth, base, cushions, a back and two arms. seats: adds a seat per cushion (label). */
export function sofa(kit, { x, z, ry = 0, len = 2.1, color = "#7a2f35", wood = C.woodDark, cushions, seats = true, label = "Sit down", h = 0.42 }) {
  const n = cushions || Math.max(1, Math.round((len - 0.4) / 0.7));
  const arm = 0.2, inner = len - arm * 2, cw = inner / n;
  const parts = [
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz => ({ shape: "cyl", r: 0.035, h: 0.08, sides: 8, x: sx * (len / 2 - 0.12), z: sz * 0.33, color: wood }))),
    { w: len, h: 0.24, d: 0.86, y: 0.08, r: 0.05, color },                                   // base
    { w: len, h: 0.56, d: 0.24, y: 0.3, z: -0.31, r: 0.07, color },                          // back
    ...[-1, 1].map(sx => ({ w: arm, h: 0.36, d: 0.86, y: 0.3, x: sx * (len / 2 - arm / 2), r: 0.06, color })),
  ];
  for (let i = 0; i < n; i++) parts.push({ w: cw - 0.03, h: 0.13, d: 0.64, y: 0.3, z: 0.1, x: -inner / 2 + cw * (i + 0.5), r: 0.05, color: shadeOf(color, 1.12) });
  const g = kit.model({ x, z, ry, parts, block: { w: len, d: 0.9, h } });
  if (seats) for (let i = 0; i < n; i++) {
    const p = local(x, z, ry, -inner / 2 + cw * (i + 0.5), 0.06);
    kit.seat({ x: p.x, z: p.z, h, facing: ry, label });
  }
  return g;
}

/** An armchair with one seat. */
export function armchair(kit, { x, z, ry = 0, color = "#7a2f35", wood = C.woodDark, label = "Sit down", seat = true }) {
  const g = sofa(kit, { x, z, ry, len: 1.0, color, wood, cushions: 1, seats: false });
  if (seat) { const p = local(x, z, ry, 0, 0.06); kit.seat({ x: p.x, z: p.z, h: 0.42, facing: ry, label }); }
  return g;
}

/** A bar stool (seat height h). Add the seat yourself (bars face different ways). */
export function stool(kit, { x, z, h = 0.72, color = "#7a1f2b", metal = C.iron }) {
  return kit.model({ x, z, parts: [
    { shape: "cyl", r: 0.2, h: 0.04, sides: 16, color: metal, matOpts: BRASS },
    { shape: "cyl", r: 0.04, h: h - 0.1, y: 0.04, sides: 10, color: metal, matOpts: BRASS },
    { shape: "lathe", points: [[0, 0], [0.16, 0], [0.22, 0.03], [0.24, 0.07], [0.22, 0.1], [0, 0.11]], sides: 18, y: h - 0.1, color },
  ], block: { w: 0.45, d: 0.45, h: h + 0.02 } });
}

/** A round table on one leg (top radius r, height h). */
export function roundTable(kit, { x, z, r = 0.45, h = 0.72, color = C.wood, leg = C.woodDark }) {
  return kit.model({ x, z, parts: [
    { shape: "cyl", r: r * 0.7, h: 0.05, sides: 20, color: leg },
    { shape: "cyl", r: 0.06, h: h - 0.1, y: 0.05, sides: 10, color: leg },
    { shape: "lathe", points: [[0, 0], [r - 0.03, 0], [r, 0.025], [r, 0.05], [r - 0.02, 0.07], [0, 0.07]], sides: 28, y: h - 0.07, color },
  ], block: { w: r * 2, d: r * 2, h } });
}

/** A low coffee table, w x d. */
export function lowTable(kit, { x, z, ry = 0, w = 1.2, d = 0.6, h = 0.42, color = C.wood, leg = C.woodDark }) {
  return kit.model({ x, z, ry, parts: [
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz => ({ w: 0.08, h: h - 0.06, d: 0.08, x: sx * (w / 2 - 0.1), z: sz * (d / 2 - 0.1), r: 0.02, color: leg }))),
    { w: w - 0.1, h: 0.04, d: d - 0.1, y: 0.12, r: 0.015, color: leg },
    { w, h: 0.08, d, y: h - 0.08, r: 0.03, color },
  ], block: { w, d, h } });
}

/** A standing lamp: a weighted base, a pole and a drum shade, lit (baked). */
export function floorLamp(kit, { x, z, shade = C.shade, metal = C.brass, intensity = 2.2, distance = 5, color = "#ffc98a" }) {
  kit.model({ x, z, parts: [
    { shape: "cyl", r: 0.2, h: 0.05, sides: 18, color: metal, matOpts: BRASS },
    { shape: "cyl", r: 0.025, h: 1.45, y: 0.05, sides: 8, color: metal, matOpts: BRASS },
    { shape: "cyl", r: 0.26, rTop: 0.2, h: 0.32, y: 1.4, sides: 18, color: shade, glow: 0.85 },
  ], block: { w: 0.4, d: 0.4, h: 1.75 } });
  return kit.lamp({ x, y: 1.5, z, color, intensity, distance });
}

/** A pendant lamp hanging from the ceiling (ceil) to y: a rod, a dome shade and a glowing disc under it, lit (baked). */
export function pendant(kit, { x, z, ceil, y = 2.6, r = 0.32, shade = "#2f4a3a", color = "#ffd6a0", intensity = 6, distance = 7, light = true }) {
  kit.model({ x, z, y, parts: [
    { shape: "cyl", r: 0.012, h: ceil - y, y: 0.2, sides: 6, color: C.iron },
    { shape: "lathe", points: [[0.05, 0.26], [0.09, 0.24], [r * 0.6, 0.16], [r * 0.92, 0.04], [r, 0], [r - 0.02, 0.0], [r * 0.9, 0.035], [r * 0.55, 0.14], [0.06, 0.22]], sides: 24, color: shade },
    { shape: "cyl", r: r * 0.78, h: 0.01, y: 0.02, sides: 24, color: C.bulb, glow: 0.9 },
  ] });
  return light ? kit.lamp({ x, y: y - 0.1, z, color, intensity, distance }) : null;
}

/** A wall lamp: a small plate on the wall and a glowing cup, lit (baked). x, z on the wall, ry facing into the room. */
export function sconce(kit, { x, y = 2.3, z, ry = 0, metal = C.brass, color = "#ffc98a", intensity = 1.6, distance = 4, light = true }) {
  kit.model({ x, z, y: y - 0.2, ry, parts: [
    { w: 0.12, h: 0.24, d: 0.04, z: 0.02, r: 0.015, color: metal, matOpts: BRASS },
    { w: 0.04, h: 0.04, d: 0.14, y: 0.1, z: 0.1, r: 0.01, color: metal, matOpts: BRASS },
    { shape: "lathe", points: [[0.04, 0], [0.09, 0.08], [0.11, 0.18], [0.1, 0.18], [0.04, 0.02]], sides: 14, y: 0.14, z: 0.17, color: C.shade, glow: 0.9 },
  ] });
  if (!light) return null;
  const p = local(x, z, ry, 0, 0.25);
  return kit.lamp({ x: p.x, y: y + 0.05, z: p.z, color, intensity, distance });
}

/** A potted plant: a tapered pot and a few chunky leaf clumps. */
export function plant(kit, { x, z, size = 1, pot = C.pot, leaf = C.plant }) {
  const s = size;
  const dark = shadeOf(leaf, 0.8);
  return kit.model({ x, z, parts: [
    { shape: "lathe", points: [[0, 0], [0.17 * s, 0], [0.22 * s, 0.38 * s], [0.25 * s, 0.42 * s], [0.25 * s, 0.46 * s], [0, 0.46 * s]], sides: 16, color: pot },
    { shape: "ball", r: 0.32 * s, y: 0.78 * s, sides: 8, color: leaf },
    { shape: "ball", r: 0.24 * s, x: 0.2 * s, y: 1.0 * s, z: 0.05 * s, sides: 8, color: dark },
    { shape: "ball", r: 0.22 * s, x: -0.17 * s, y: 1.08 * s, z: -0.08 * s, sides: 8, color: leaf },
    { shape: "ball", r: 0.18 * s, y: 1.3 * s, sides: 8, color: dark },
  ], block: { w: 0.55 * s, d: 0.55 * s, h: 1.5 * s } });
}

/** A bookcase against a wall (ry facing into the room): a frame, shelves and rows of chunky books. */
export function bookcase(kit, { x, z, ry = 0, w = 1.6, h = 2.2, d = 0.42, wood = C.woodDark, low = false }) {
  const parts = [
    { w, h: 0.08, d, y: 0, r: 0.02, color: wood }, { w, h: 0.06, d: d + 0.04, y: h - 0.06, r: 0.02, color: wood },
    { w, h, d: 0.04, z: -d / 2 + 0.02, r: 0.01, color: shadeOf(wood, 0.8) },
    ...[-1, 1].map(sx => ({ w: 0.06, h, d, x: sx * (w / 2 - 0.03), r: 0.02, color: wood })),
  ];
  const shelves = 4, sh = (h - 0.14) / shelves;
  const book = ["#7a2f35", "#2f4a3a", "#2f4a6b", "#8a6a2a", "#5a3a5a", "#c2ab80"];
  let k = 3;
  for (let s = 0; s < shelves; s++) {
    const y0 = 0.08 + s * sh;
    if (s) parts.push({ w: w - 0.1, h: 0.035, d: d - 0.04, y: y0 - 0.035, r: 0.01, color: wood });
    if (low && s % 2) continue;
    let bx = -w / 2 + 0.1;
    while (bx < w / 2 - 0.16) {
      k = (k * 7 + 3) % 97;
      const bw = 0.05 + (k % 4) * 0.015, bh = sh * (0.62 + (k % 5) * 0.05);
      parts.push({ w: bw, h: bh, d: d * 0.7, x: bx + bw / 2, y: y0, z: 0.02, r: 0.008, color: book[k % book.length] });
      bx += bw + 0.008 + (k % 9 === 0 ? 0.14 : 0);
    }
  }
  return kit.model({ x, z, ry, parts, block: { w: Math.abs(Math.sin(ry || 0)) > 0.5 ? d : w, d: Math.abs(Math.sin(ry || 0)) > 0.5 ? w : d, h } });
}

/** A floor speaker: a cabinet with two round cones on the front. */
export function speaker(kit, { x, z, ry = 0, h = 1.5, color = "#241c2a", cone = "#120e14", rim = "#4a3f52" }) {
  return kit.model({ x, z, ry, parts: [
    { w: 0.62, h, d: 0.55, r: 0.05, color },
    ...[[h * 0.68, 0.2], [h * 0.3, 0.13]].flatMap(([y, r]) => [
      { shape: "cyl", r: r + 0.025, h: 0.03, sides: 20, y, z: 0.28, rx: Math.PI / 2, color: rim },
      { shape: "cyl", r, h: 0.03, sides: 20, y, z: 0.29, rx: Math.PI / 2, color: cone },
    ]),
  ], block: { w: 0.62, d: 0.55, h } });
}

/** A sign board on a wall: a chunky rounded frame, a flat inset and the words on it (no glow). Returns kit.text's {set}. */
export function board(kit, { x, y, z, ry = 0, w, h, text, frame = C.woodDark, inset = "#1c1418", color = C.cream, size = 120, px = 1024, live }) {
  kit.model({ x, z, y: y - h / 2, ry, parts: [
    { w: w + 0.16, h: h + 0.16, d: 0.08, y: -0.08, z: 0.04, r: 0.035, color: frame },
    { w, h, d: 0.02, z: 0.085, r: 0.008, color: inset },
  ] });
  const f = local(x, z, ry, 0, 0.1);
  return kit.text({ text, x: f.x, z: f.z, y, ry, w: w - 0.1, h: h - 0.06, size, color, px, live });
}

/** A colour a bit lighter (k > 1) or darker (k < 1). */
export function shadeOf(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const ch = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => ch(v).toString(16).padStart(2, "0")).join("");
}

/** Mark something that moves or changes colour so the light bake leaves it alone (STYLE.md). Returns it. */
export function moving(o) { if (o) o.userData.live = true; return o; }
