// ACE Hangout data rooms: rooms made in build mode (hangout/build/) and saved as JSON on the games server.
// rooms.json lists them with  file: "_data.js"  and  data: "/api/hangoutbuild/lookup/room?id=<id>".
//
// A saved room is { id, name, size: [w, d], theme, spawn: {x, z, facing}, items: [...] } where each item is
// { id, type, kind, x, y, z, rot, props }. Every item kind is in CATALOG below: build mode's menu is made from it,
// and the same code draws the item in a saved room, in a live build and in Jerry's Hangout map.
//
// Each item is built at the origin facing +z, then its meshes are put in one group at the item's place. Its collision
// boxes, doors and "use" spots are moved the same way, so build mode can move, rebuild or delete one item at a time.

import { decode, buildGeometry, makeCollider } from "./_vox.js?v=20261208mc";

export const THEMES = {
  lounge: { name: "Lounge", floor: "#3a3445", wall: "#2a2438", trim: "#a78bfa", ceiling: "#17131f", sky: "#0b0a12", h: 5 },
  neon:   { name: "Neon club", floor: "#14121f", wall: "#1a1030", trim: "#ff4fd8", ceiling: "#0c0816", sky: "#07050d", h: 5.5 },
  wood:   { name: "Cabin", floor: "#7a5534", wall: "#e8dcc8", trim: "#4a3220", ceiling: "#5b4029", sky: "#101014", h: 4.2, warm: true },
  stone:  { name: "Castle", floor: "#5b5e66", wall: "#43464d", trim: "#2b2d31", ceiling: "#2b2d31", sky: "#0d0e10", h: 6 },
  white:  { name: "Gallery", floor: "#d9dce1", wall: "#f3f4f6", trim: "#9aa0aa", ceiling: "#e9ebee", sky: "#1a1c20", h: 5, bright: true },
  space:  { name: "Space deck", floor: "#141a33", wall: "#0b0f22", trim: "#3bc9db", ceiling: false, sky: "#03040a", h: 4, stars: true },
  grass:  { name: "Garden", floor: "#3f7d3a", wall: "#6b4f35", trim: "#4a3324", ceiling: false, sky: "#c4d8e6", h: 1.1, outdoor: true },
};

const TAU = Math.PI * 2;
const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const rnd = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const f = c => Math.max(0, Math.min(255, Math.round(c * k)));
  return "#" + [f(n >> 16), f((n >> 8) & 255), f(n & 255)].map(v => v.toString(16).padStart(2, "0")).join("");
};

// ---- The catalog ---------------------------------------------------------------------------------------------------
// Each kind: { type, name, icon, props (defaults), size: [w, d] (rough footprint for the menu and snapping), wall: true
// (snaps to 90° turns), edit: [settings shown in build mode], draw(kit, P, item) }. P is props with the defaults filled in.
const C = {};
const def = (kind, o) => { C[kind] = { kind, props: {}, edit: [], size: [1, 1], ...o }; };

// Walls ---------------------------------------------------------------------------------------------------------------
const wallMat = (kit, P) => kit.mat(P.color, { flat: false, roughness: 0.9 });
def("wall", { type: "wall", name: "Wall", icon: "▮", wall: true, size: [4, 0.2], props: { w: 4, h: 3, color: "#3a3150" }, edit: ["w", "h", "color"],
  draw(kit, P) { kit.box({ w: P.w, h: P.h, d: 0.2, material: wallMat(kit, P), solid: true, camera: true }); } });
def("halfwall", { type: "wall", name: "Low wall", icon: "▬", wall: true, size: [4, 0.2], props: { w: 4, h: 1.1, color: "#3a3150" }, edit: ["w", "h", "color"],
  draw(kit, P) {
    kit.box({ w: P.w, h: P.h, d: 0.24, material: wallMat(kit, P), solid: true });
    kit.box({ w: P.w + 0.08, h: 0.06, d: 0.34, y: P.h, color: shade(P.color, 0.6) });
  } });
def("window", { type: "wall", name: "Window wall", icon: "⊞", wall: true, size: [4, 0.2], props: { w: 4, h: 3, color: "#3a3150" }, edit: ["w", "h", "color"],
  draw(kit, P) {
    const m = wallMat(kit, P), side = Math.max(0.3, (P.w - 2.4) / 2), top = Math.max(0.3, P.h - 2.4);
    kit.box({ w: P.w, h: 0.9, d: 0.2, material: m, solid: true, camera: true });
    kit.box({ w: P.w, h: top, d: 0.2, y: P.h - top, material: m, camera: true });
    for (const s of [-1, 1]) kit.box({ w: side, h: P.h, d: 0.2, x: s * (P.w - side) / 2, material: m, camera: true });
    const gw = P.w - side * 2, gh = P.h - top - 0.9;
    kit.box({ w: gw, h: gh, d: 0.04, y: 0.9, material: kit.mat("#9fd3ff", { transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.3, depthWrite: false }) });
    kit.box({ w: 0.06, h: gh, d: 0.08, y: 0.9, color: shade(P.color, 0.5) });
    kit.box({ w: gw, h: 0.06, d: 0.08, y: 0.9 + gh / 2, color: shade(P.color, 0.5) });
  } });
def("doorway", { type: "wall", name: "Doorway", icon: "⊓", wall: true, size: [4, 0.2], props: { w: 4, h: 3, color: "#3a3150" }, edit: ["w", "h", "color"],
  draw(kit, P) {
    const m = wallMat(kit, P), gap = 1.6, side = Math.max(0.2, (P.w - gap) / 2);
    for (const s of [-1, 1]) kit.box({ w: side, h: P.h, d: 0.2, x: s * (gap + side) / 2, material: m, solid: true, camera: true });
    kit.box({ w: gap, h: Math.max(0.2, P.h - 2.4), d: 0.2, y: Math.min(2.4, P.h - 0.2), material: m });
  } });
def("glass", { type: "wall", name: "Glass wall", icon: "▯", wall: true, size: [4, 0.1], props: { w: 4, h: 3, color: "#9fd3ff" }, edit: ["w", "h", "color"],
  draw(kit, P) {
    kit.box({ w: P.w, h: P.h, d: 0.06, solid: true, material: kit.mat(P.color, { transparent: true, opacity: 0.25, roughness: 0.05, metalness: 0.4, depthWrite: false }) });
    kit.box({ w: P.w, h: 0.08, d: 0.12, color: "#c0c6d0" });
    kit.box({ w: P.w, h: 0.08, d: 0.12, y: P.h - 0.08, color: "#c0c6d0" });
  } });
def("fence", { type: "wall", name: "Fence", icon: "╫", wall: true, size: [4, 0.1], props: { w: 4, color: "#8a6a48" }, edit: ["w", "color"],
  draw(kit, P) {
    const n = Math.max(2, Math.round(P.w / 1) + 1);
    for (let i = 0; i < n; i++) kit.box({ w: 0.1, h: 1.05, d: 0.1, x: -P.w / 2 + (P.w * i) / (n - 1), color: shade(P.color, 0.85) });
    for (const y of [0.35, 0.8]) kit.box({ w: P.w, h: 0.08, d: 0.05, y, color: P.color });
    kit.block({ w: P.w, d: 0.2, h: 1.05 });
  } });
def("pillar", { type: "wall", name: "Pillar", icon: "▥", size: [0.7, 0.7], props: { h: 4, color: "#d8d2c4" }, edit: ["h", "color"],
  draw(kit, P) {
    kit.box({ w: 0.7, h: 0.25, d: 0.7, color: shade(P.color, 0.8) });
    kit.cyl({ r: 0.26, h: P.h - 0.5, y: 0.25, sides: 14, color: P.color, solid: true });
    kit.box({ w: 0.7, h: 0.25, d: 0.7, y: P.h - 0.25, color: shade(P.color, 0.8) });
  } });
def("stairs", { type: "wall", name: "Steps (decor)", icon: "▟", size: [2, 2], props: { w: 2, color: "#6c6478" }, edit: ["w", "color"],
  draw(kit, P) {
    for (let i = 0; i < 5; i++) kit.box({ w: P.w, h: 0.22 * (i + 1), d: 0.4, z: 0.8 - i * 0.4, color: shade(P.color, 1 - i * 0.05) });
    kit.block({ w: P.w, d: 2, h: 0.6 });
  } });

// Floors --------------------------------------------------------------------------------------------------------------
function floorTile(kit, P, paint) {
  if (!paint) return kit.rug({ w: P.w, d: P.d, color: P.color, y: 0.002 });
  const px = Math.min(512, Math.max(128, Math.round(Math.max(P.w, P.d) * 48)));
  return kit.canvas({ w: P.w, h: P.d, px, rx: -Math.PI / 2, y: 0.008, lit: true, draw: (ctx, W, H) => paint(ctx, W, H) });
}
const floorProps = { w: 4, d: 4 };
def("wood", { type: "floor", name: "Wood floor", icon: "▤", size: [4, 4], props: { ...floorProps, color: "#8b5e3c" }, edit: ["w", "d", "color"],
  draw(kit, P, it) { const r = rnd(hash(it.id)); floorTile(kit, P, (c, W, H) => {
    const rows = Math.max(4, Math.round(P.d * 4)), rh = H / rows;
    for (let i = 0; i < rows; i++) {
      let x = -r() * W * 0.5;
      while (x < W) { const len = W * (0.25 + r() * 0.3); c.fillStyle = shade(P.color, 0.82 + r() * 0.3); c.fillRect(x, i * rh, len - 2, rh - 2); x += len; }
    }
  }); } });
def("tiles", { type: "floor", name: "Checker tiles", icon: "▦", size: [4, 4], props: { ...floorProps, color: "#f1f3f5", color2: "#212529" }, edit: ["w", "d", "color", "color2"],
  draw(kit, P) { floorTile(kit, P, (c, W, H) => {
    const n = Math.max(2, Math.round(P.w * 2)), m = Math.max(2, Math.round(P.d * 2));
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { c.fillStyle = (i + j) % 2 ? P.color2 : P.color; c.fillRect(i * W / n, j * H / m, W / n + 1, H / m + 1); }
  }); } });
def("marble", { type: "floor", name: "Marble", icon: "◇", size: [4, 4], props: { ...floorProps, color: "#e9e4dc" }, edit: ["w", "d", "color"],
  draw(kit, P, it) { const r = rnd(hash(it.id)); floorTile(kit, P, (c, W, H) => {
    c.fillStyle = P.color; c.fillRect(0, 0, W, H);
    c.strokeStyle = shade(P.color, 0.7); c.globalAlpha = 0.35;
    for (let i = 0; i < 14; i++) { c.lineWidth = 1 + r() * 2; c.beginPath(); let x = r() * W, y = r() * H; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * W * 0.3; y += (r() - 0.5) * H * 0.3; c.lineTo(x, y); } c.stroke(); }
    c.globalAlpha = 1; c.strokeStyle = shade(P.color, 0.85); c.lineWidth = 2;
    const g = W / Math.max(1, Math.round(P.w / 2)); for (let x = 0; x <= W; x += g) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    const gh = H / Math.max(1, Math.round(P.d / 2)); for (let y = 0; y <= H; y += gh) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  }); } });
def("carpet", { type: "floor", name: "Carpet", icon: "▩", size: [4, 4], props: { ...floorProps, color: "#7c3aed" }, edit: ["w", "d", "color"],
  draw(kit, P) { floorTile(kit, P, (c, W, H) => {
    c.fillStyle = P.color; c.fillRect(0, 0, W, H);
    c.strokeStyle = shade(P.color, 1.35); c.lineWidth = Math.max(4, W / 40); c.strokeRect(W * 0.06, H * 0.06, W * 0.88, H * 0.88);
    c.lineWidth = 2; c.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
  }); } });
def("grassfloor", { type: "floor", name: "Grass", icon: "▒", size: [4, 4], props: { ...floorProps, color: "#3f7d3a" }, edit: ["w", "d", "color"],
  draw(kit, P, it) { const r = rnd(hash(it.id)); floorTile(kit, P, (c, W, H) => {
    c.fillStyle = P.color; c.fillRect(0, 0, W, H);
    for (let i = 0; i < W * H / 60; i++) { c.fillStyle = shade(P.color, 0.75 + r() * 0.5); c.fillRect(r() * W, r() * H, 2, 5); }
  }); } });
def("neongrid", { type: "floor", name: "Neon grid", icon: "#", size: [4, 4], props: { ...floorProps, color: "#3bc9db" }, edit: ["w", "d", "color"],
  draw(kit, P) {
    kit.canvas({ w: P.w, h: P.d, px: Math.min(512, Math.round(Math.max(P.w, P.d) * 64)), rx: -Math.PI / 2, y: 0.008, draw: (c, W, H) => {
      c.fillStyle = "#06060c"; c.fillRect(0, 0, W, H);
      c.strokeStyle = P.color; c.shadowColor = P.color; c.shadowBlur = 8; c.lineWidth = 2;
      const g = W / Math.max(1, P.w);
      for (let x = 0; x <= W + 1; x += g) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
      for (let y = 0; y <= H + 1; y += g) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    } });
  } });
def("water", { type: "floor", name: "Pool", icon: "≈", size: [4, 3], props: { w: 4, d: 3, color: "#1c7ed6" }, edit: ["w", "d", "color"],
  draw(kit, P) {
    for (const [x, z, w, d] of [[0, -P.d / 2, P.w + 0.4, 0.2], [0, P.d / 2, P.w + 0.4, 0.2], [-P.w / 2, 0, 0.2, P.d], [P.w / 2, 0, 0.2, P.d]])
      kit.box({ x, z, w, d, h: 0.25, color: "#e9ecef" });
    const s = kit.canvas({ w: P.w, h: P.d, px: 256, fps: 10, rx: -Math.PI / 2, y: 0.12, draw: (c, W, H, t) => {
      c.fillStyle = P.color; c.fillRect(0, 0, W, H);
      c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 2;
      for (let i = 0; i < 9; i++) { c.beginPath(); for (let x = 0; x <= W; x += 8) c.lineTo(x, (i + 0.5) * H / 9 + Math.sin(x / 18 + t * 2 + i) * 3); c.stroke(); }
    } });
    kit.block({ w: P.w, d: P.d, h: 0.25 });
    return s;
  } });
def("stage", { type: "floor", name: "Stage", icon: "▭", size: [4, 3], props: { w: 4, d: 3, color: "#2b2238" }, edit: ["w", "d", "color"],
  draw(kit, P) {
    kit.box({ w: P.w, d: P.d, h: 0.12, color: P.color });
    kit.box({ w: P.w, d: 0.06, h: 0.03, y: 0.12, z: P.d / 2 - 0.05, material: kit.glow("#ffe066", 1.2) });
  } });

// Furniture -----------------------------------------------------------------------------------------------------------
def("sofa", { type: "furniture", name: "Sofa", icon: "🛋", size: [2.2, 0.9], props: { w: 2.2, color: "#5f3dc4" }, edit: ["w", "color"],
  draw(kit, P) {
    const dark = shade(P.color, 0.7);
    kit.box({ w: P.w, h: 0.42, d: 0.9, color: dark, solid: true });
    kit.box({ w: P.w, h: 0.5, d: 0.22, y: 0.42, z: -0.34, color: P.color });
    for (const s of [-1, 1]) kit.box({ w: 0.2, h: 0.28, d: 0.9, y: 0.42, x: s * (P.w / 2 - 0.1), color: P.color });
    const n = Math.max(1, Math.round((P.w - 0.4) / 0.75));
    for (let i = 0; i < n; i++) kit.box({ w: (P.w - 0.44) / n - 0.04, h: 0.14, d: 0.62, x: -P.w / 2 + 0.22 + ((P.w - 0.44) / n) * (i + 0.5), y: 0.42, z: 0.08, color: shade(P.color, 1.15) });
  } });
def("armchair", { type: "furniture", name: "Armchair", icon: "💺", size: [1, 0.9], props: { color: "#c2255c" }, edit: ["color"],
  draw(kit, P) { C.sofa.draw(kit, { w: 1.05, color: P.color }); } });
def("beanbag", { type: "furniture", name: "Beanbag", icon: "●", size: [0.9, 0.9], props: { color: "#f59f00" }, edit: ["color"],
  draw(kit, P) { const b = kit.ball({ r: 0.45, y: 0.3, color: P.color, detail: 2 }); b.scale.set(1.05, 0.65, 1.05); kit.block({ w: 0.8, d: 0.8, h: 0.6 }); } });
def("chair", { type: "furniture", name: "Chair", icon: "🪑", size: [0.5, 0.5], props: { color: "#8b5e3c" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 0.48, h: 0.06, d: 0.48, y: 0.45, color: P.color });
    kit.box({ w: 0.48, h: 0.5, d: 0.05, y: 0.5, z: -0.21, color: P.color });
    for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) kit.box({ w: 0.05, h: 0.45, d: 0.05, x, z, color: shade(P.color, 0.7) });
    kit.block({ w: 0.48, d: 0.48, h: 1 });
  } });
def("table", { type: "furniture", name: "Table", icon: "▭", size: [1.8, 1], props: { w: 1.8, d: 1, color: "#8b5e3c" }, edit: ["w", "d", "color"],
  draw(kit, P) {
    kit.box({ w: P.w, h: 0.07, d: P.d, y: 0.74, color: P.color, solid: true });
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box({ w: 0.07, h: 0.74, d: 0.07, x: sx * (P.w / 2 - 0.1), z: sz * (P.d / 2 - 0.1), color: shade(P.color, 0.7) });
  } });
def("coffee", { type: "furniture", name: "Coffee table", icon: "▱", size: [1.2, 0.6], props: { color: "#2b2238" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 1.2, h: 0.06, d: 0.6, y: 0.38, color: P.color, solid: true });
    kit.box({ w: 1.0, h: 0.38, d: 0.45, color: shade(P.color, 0.7) });
  } });
def("bar", { type: "furniture", name: "Bar counter", icon: "🍸", size: [3, 0.7], props: { w: 3, color: "#3b2a1e" }, edit: ["w", "color"],
  draw(kit, P) {
    kit.box({ w: P.w, h: 1.05, d: 0.6, color: P.color, solid: true, camera: true });
    kit.box({ w: P.w + 0.1, h: 0.06, d: 0.75, y: 1.05, color: "#d9c7a8" });
    kit.box({ w: P.w, h: 0.04, d: 0.02, y: 0.2, z: 0.31, material: kit.glow("#ff4fd8", 1.4) });
  } });
def("stool", { type: "furniture", name: "Bar stool", icon: "⊥", size: [0.45, 0.45], props: { color: "#c92a2a" }, edit: ["color"],
  draw(kit, P) {
    kit.cyl({ r: 0.04, h: 0.72, color: "#adb5bd" });
    kit.cyl({ r: 0.2, h: 0.03, color: "#495057" });
    kit.cyl({ r: 0.22, h: 0.08, y: 0.72, color: P.color });
    kit.block({ w: 0.4, d: 0.4, h: 0.8 });
  } });
def("shelf", { type: "furniture", name: "Bookshelf", icon: "📚", size: [1.6, 0.4], props: { w: 1.6, color: "#5b4029" }, edit: ["w", "color"],
  draw(kit, P, it) {
    const r = rnd(hash(it.id)), H = 2.2;
    kit.box({ w: P.w, h: H, d: 0.08, z: -0.18, color: P.color, solid: true, camera: true });
    for (const s of [-1, 1]) kit.box({ w: 0.06, h: H, d: 0.4, x: s * (P.w / 2 - 0.03), color: P.color });
    for (let i = 0; i < 5; i++) {
      const y = i * (H / 5);
      kit.box({ w: P.w, h: 0.04, d: 0.4, y, color: shade(P.color, 0.85) });
      if (i === 4) break;
      let x = -P.w / 2 + 0.08;
      while (x < P.w / 2 - 0.15) {
        const bw = 0.05 + r() * 0.06, bh = 0.24 + r() * 0.14;
        kit.box({ w: bw, h: bh, d: 0.26, x: x + bw / 2, y: y + 0.04, color: ["#c92a2a", "#1971c2", "#2f9e44", "#f08c00", "#5f3dc4", "#e9ecef"][Math.floor(r() * 6)], shadow: false });
        x += bw + 0.01;
      }
    }
  } });
def("bed", { type: "furniture", name: "Bed", icon: "🛏", size: [1.6, 2.1], props: { color: "#4263eb" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 1.6, h: 0.4, d: 2.1, color: "#5b4029", solid: true });
    kit.box({ w: 1.5, h: 0.18, d: 2.0, y: 0.4, color: "#f8f9fa" });
    kit.box({ w: 1.52, h: 0.06, d: 1.4, y: 0.58, z: 0.3, color: P.color });
    for (const s of [-1, 1]) kit.box({ w: 0.6, h: 0.14, d: 0.36, x: s * 0.36, y: 0.58, z: -0.78, color: "#ffffff" });
    kit.box({ w: 1.6, h: 0.7, d: 0.08, y: 0.4, z: -1.04, color: "#5b4029" });
  } });
def("desk", { type: "furniture", name: "Gaming desk", icon: "🖥", size: [1.6, 0.8], props: { color: "#212529" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 1.6, h: 0.05, d: 0.8, y: 0.74, color: P.color, solid: true });
    for (const s of [-1, 1]) kit.box({ w: 0.05, h: 0.74, d: 0.7, x: s * 0.75, color: shade(P.color, 1.4) });
    kit.box({ w: 0.06, h: 0.32, d: 0.06, y: 0.79, z: -0.25, color: "#343a40" });
    kit.box({ w: 0.9, h: 0.5, d: 0.04, y: 1.0, z: -0.24, color: "#111" });
    kit.canvas({ w: 0.86, h: 0.46, px: 256, fps: 4, y: 1.25, z: -0.215, draw: (c, W, H, t) => {
      const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#1b1035"); g.addColorStop(1, "#7c3aed"); c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.fillStyle = "#fff"; c.font = "700 44px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("ACE.", W / 2, H / 2);
      c.fillStyle = "#ff4655"; c.fillRect(W * (0.2 + 0.6 * ((t * 0.3) % 1)), H * 0.8, 12, 4);
    } });
    kit.box({ w: 0.5, h: 0.02, d: 0.16, y: 0.79, z: 0.12, color: "#343a40" });
    kit.box({ w: 0.5, h: 0.01, d: 0.015, y: 0.8, z: 0.2, material: kit.glow("#3bc9db", 1.3) });
  } });
def("tv", { type: "furniture", name: "Big screen", icon: "📺", size: [2.4, 0.5], props: { color: "#7c3aed", text: "ACE." }, edit: ["color", "text"],
  draw(kit, P) {
    kit.box({ w: 2.0, h: 0.5, d: 0.45, color: "#1d1a2b", solid: true });
    kit.box({ w: 2.3, h: 1.35, d: 0.08, y: 0.65, z: -0.1, color: "#0d0d12" });
    kit.canvas({ w: 2.2, h: 1.25, px: 512, fps: 12, y: 1.325, z: -0.055, draw: (c, W, H, t) => {
      const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#0b0a14"); g.addColorStop(1, P.color); c.fillStyle = g; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 18; i++) { c.fillStyle = `rgba(255,255,255,${0.15 + (i % 3) * 0.15})`; c.beginPath(); c.arc((i * 131 + t * 40 * (1 + i % 3)) % W, (i * 71) % H, 2 + i % 3, 0, TAU); c.fill(); }
      c.fillStyle = "#fff"; c.shadowColor = P.color; c.shadowBlur = 20; c.font = `700 ${Math.round(W / Math.max(4, P.text.length * 0.7))}px Rajdhani, sans-serif`;
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(P.text, W / 2, H / 2 + Math.sin(t * 1.5) * 6); c.shadowBlur = 0;
    } });
  } });
def("pooltable", { type: "furniture", name: "Pool table", icon: "🎱", size: [2.6, 1.5], props: { color: "#2b8a3e" }, edit: ["color"],
  draw(kit, P, it) {
    const r = rnd(hash(it.id));
    kit.box({ w: 2.6, h: 0.14, d: 1.5, y: 0.66, color: "#5b3a20", solid: true });
    kit.box({ w: 2.3, h: 0.02, d: 1.2, y: 0.8, color: P.color });
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box({ w: 0.16, h: 0.66, d: 0.16, x: x * 1.1, z: z * 0.6, color: "#3b2414" });
    const cols = ["#f8f9fa", "#ffd43b", "#1971c2", "#e03131", "#5f3dc4", "#f76707", "#2f9e44", "#862e9c", "#111"];
    cols.forEach((col, i) => kit.ball({ r: 0.05, y: 0.87, x: i === 0 ? -0.7 : 0.35 + Math.floor(Math.sqrt(i * 2)) * 0.09, z: i === 0 ? 0 : (r() - 0.5) * 0.4, color: col, detail: 1 }));
  } });
def("plant", { type: "furniture", name: "Plant", icon: "🪴", size: [0.6, 0.6], props: { color: "#2f9e44" }, edit: ["color"],
  draw(kit, P, it) {
    const r = rnd(hash(it.id));
    kit.cyl({ r: 0.26, rTop: 0.3, h: 0.5, sides: 10, color: "#c2703d", solid: true });
    for (let i = 0; i < 5; i++) kit.ball({ r: 0.22 + r() * 0.12, detail: 0, x: (r() - 0.5) * 0.4, z: (r() - 0.5) * 0.4, y: 0.75 + r() * 0.45, color: shade(P.color, 0.8 + r() * 0.4) });
  } });
def("tree", { type: "furniture", name: "Tree", icon: "🌳", size: [1.6, 1.6], props: { color: "#2b8a3e", h: 4 }, edit: ["h", "color"],
  draw(kit, P, it) {
    const r = rnd(hash(it.id));
    kit.cyl({ r: 0.18, rTop: 0.12, h: P.h * 0.55, sides: 7, color: "#6b4f35", solid: true });
    for (let i = 0; i < 6; i++) kit.ball({ r: 0.55 + r() * 0.4, detail: 0, x: (r() - 0.5) * 1.1, z: (r() - 0.5) * 1.1, y: P.h * 0.6 + r() * P.h * 0.3, color: shade(P.color, 0.75 + r() * 0.5) });
  } });
def("crate", { type: "furniture", name: "Crate", icon: "📦", size: [0.8, 0.8], props: { color: "#b5835a" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 0.8, h: 0.8, d: 0.8, color: P.color, solid: true });
    for (const y of [0.05, 0.71]) kit.box({ w: 0.82, h: 0.08, d: 0.82, y, color: shade(P.color, 0.7) });
  } });
def("piano", { type: "furniture", name: "Piano", icon: "🎹", size: [1.6, 0.7], props: { color: "#111111" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 1.6, h: 1.3, d: 0.5, z: -0.1, color: P.color, solid: true, camera: true });
    kit.box({ w: 1.5, h: 0.06, d: 0.25, y: 0.74, z: 0.25, color: "#f8f9fa" });
    for (let i = 0; i < 18; i++) kit.box({ w: 0.04, h: 0.03, d: 0.14, x: -0.7 + i * 0.083, y: 0.8, z: 0.2, color: "#111", shadow: false });
    kit.box({ w: 0.8, h: 0.05, d: 0.35, y: 0.48, z: 0.75, color: P.color });
  } });

// Lights --------------------------------------------------------------------------------------------------------------
def("ceilinglamp", { type: "light", name: "Ceiling lamp", icon: "💡", size: [0.6, 0.6], props: { color: "#ffd8a8", intensity: 2, h: 3.4 }, edit: ["color", "intensity", "h"],
  draw(kit, P) {
    kit.cyl({ r: 0.01, h: 1.2, y: P.h, color: "#222" });
    kit.cyl({ r: 0.32, rTop: 0.08, h: 0.28, y: P.h - 0.28, color: "#2b2238", sides: 12 });
    kit.ball({ r: 0.1, y: P.h - 0.3, material: kit.glow(P.color, 1.4) });
    kit.light({ type: "point", color: P.color, intensity: 6 * P.intensity, distance: 12, y: P.h - 0.45 });
  } });
def("floorlamp", { type: "light", name: "Floor lamp", icon: "🛋", size: [0.5, 0.5], props: { color: "#ffe8cc", intensity: 1.5 }, edit: ["color", "intensity"],
  draw(kit, P) {
    kit.cyl({ r: 0.2, h: 0.04, color: "#343a40" });
    kit.cyl({ r: 0.02, h: 1.6, color: "#495057" });
    kit.cyl({ r: 0.26, rTop: 0.16, h: 0.32, y: 1.5, color: P.color, sides: 12, matOpts: { emissive: P.color, emissiveIntensity: 0.5 } });
    kit.light({ type: "point", color: P.color, intensity: 5 * P.intensity, distance: 8, y: 1.6 });
    kit.block({ w: 0.4, d: 0.4, h: 1.9 });
  } });
def("neonstrip", { type: "light", name: "Neon strip", icon: "━", size: [2, 0.1], props: { color: "#ff4fd8", w: 2, h: 2.6, intensity: 1 }, edit: ["color", "w", "h", "intensity"],
  draw(kit, P) {
    kit.box({ w: P.w, h: 0.06, d: 0.06, y: P.h, material: kit.glow(P.color, 1.8) });
    kit.light({ type: "point", color: P.color, intensity: 4 * P.intensity, distance: Math.max(5, P.w * 2), y: P.h, z: 0.5 });
  } });
def("spot", { type: "light", name: "Spotlight", icon: "🔦", size: [0.4, 0.4], props: { color: "#ffffff", intensity: 1, h: 4.4 }, edit: ["color", "intensity", "h"],
  draw(kit, P) {
    kit.cyl({ r: 0.14, rTop: 0.2, h: 0.3, y: P.h - 0.3, color: "#212529" });
    kit.light({ type: "spot", color: P.color, intensity: 40 * P.intensity, distance: P.h * 3, y: P.h - 0.32, target: [0, 0, 0] });
    const beam = kit.cyl({ r: 1.0, rTop: 0.12, h: P.h - 0.35, sides: 16, material: kit.mat(P.color, { transparent: true, opacity: 0.05, depthWrite: false, flat: false }), shadow: false });
    beam.castShadow = false;
  } });
def("lantern", { type: "light", name: "Lantern", icon: "🏮", size: [0.4, 0.4], props: { color: "#ffa94d", intensity: 1 }, edit: ["color", "intensity"],
  draw(kit, P) {
    kit.box({ w: 0.26, h: 0.04, d: 0.26, color: "#212529" });
    kit.box({ w: 0.2, h: 0.32, d: 0.2, y: 0.04, material: kit.glow(P.color, 1.3) });
    kit.box({ w: 0.26, h: 0.04, d: 0.26, y: 0.36, color: "#212529" });
    const l = kit.light({ type: "point", color: P.color, intensity: 3 * P.intensity, distance: 5, y: 0.5 });
    if (l) kit.onFrame((dt, t) => { l.intensity = 3 * P.intensity * (0.9 + Math.sin(t * 1.7) * 0.05); });   // a slow, soft glow: no flicker
  } });
def("orb", { type: "light", name: "Glow orb", icon: "🔮", size: [0.5, 0.5], props: { color: "#748ffc", intensity: 1, h: 2.2 }, edit: ["color", "intensity", "h"],
  draw(kit, P, it) {
    const b = kit.ball({ r: 0.22, y: P.h, detail: 2, material: kit.glow(P.color, 1.6) });
    const l = kit.light({ type: "point", color: P.color, intensity: 4 * P.intensity, distance: 7, y: P.h });
    const ph = (hash(it.id) % 100) / 16;
    kit.onFrame((dt, t) => { b.position.y = P.h + Math.sin(t * 1.4 + ph) * 0.15; if (l) l.position.y = b.position.y; });
  } });

// Doors and cabinets --------------------------------------------------------------------------------------------------
def("door", { type: "door", name: "Door", icon: "🚪", wall: true, size: [3, 0.5], props: { to: "lounge", color: "#a78bfa" }, edit: ["to", "label", "color"],
  draw(kit, P, it, ctx) {
    const d = kit.door({ to: P.to, label: P.label, color: P.color, id: ctx.doorId, x: 0, z: 0, facing: 0 });
    return d;
  } });
def("cabinet", { type: "cabinet", name: "Game cabinet", icon: "🕹", size: [1.1, 0.9], props: { game: "trivia", label: "Trivia", color: "#a78bfa" }, edit: ["game", "color"],
  draw(kit, P) { kit.cabinet({ game: P.game, title: P.label || P.game, color: P.color, light: true, x: 0, z: 0, facing: 0 }); } });

// Decorations ---------------------------------------------------------------------------------------------------------
def("neon", { type: "deco", name: "Neon sign", icon: "✨", wall: true, size: [3, 0.2], props: { text: "ACE.", color: "#ff4fd8", h: 3 }, edit: ["text", "color", "h"],
  draw(kit, P) { kit.neon({ text: P.text, color: P.color, w: Math.max(1.2, Math.min(6, P.text.length * 0.5)), h: 0.9, y: P.h, z: 0.02 }); } });
def("sign", { type: "deco", name: "Sign", icon: "🪧", size: [1.4, 0.3], props: { text: "Welcome!", color: "#ffffff", color2: "#2b2238" }, edit: ["text", "color", "color2"],
  draw(kit, P) {
    kit.box({ w: 0.08, h: 1.4, d: 0.08, color: "#5b4029" });
    kit.text({ text: P.text, w: 1.4, h: 0.55, y: 1.6, z: 0.05, size: 70, color: P.color, bg: P.color2, lit: true });
    kit.text({ text: P.text, w: 1.4, h: 0.55, y: 1.6, z: -0.05, ry: Math.PI, size: 70, color: P.color, bg: P.color2, lit: true });
    kit.block({ w: 0.3, d: 0.3, h: 1.9 });
  } });
def("poster", { type: "deco", name: "Picture", icon: "🖼", wall: true, size: [1.4, 0.1], props: { color: "#7c3aed", text: "", h: 1.8 }, edit: ["color", "text", "h"],
  draw(kit, P, it) {
    const r = rnd(hash(it.id));
    kit.box({ w: 1.36, h: 1.0, d: 0.05, y: P.h - 0.5, color: "#c9a227" });
    kit.canvas({ w: 1.2, h: 0.84, px: 360, y: P.h, z: 0.03, lit: true, draw: (c, W, H) => {
      c.fillStyle = shade(P.color, 0.35); c.fillRect(0, 0, W, H);
      for (let i = 0; i < 7; i++) { c.fillStyle = shade(P.color, 0.6 + r() * 0.9); c.globalAlpha = 0.7; c.beginPath(); c.arc(r() * W, r() * H, 20 + r() * 80, 0, TAU); c.fill(); }
      c.globalAlpha = 1;
      if (P.text) { c.fillStyle = "#fff"; c.font = "700 54px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.shadowColor = "#000"; c.shadowBlur = 8; c.fillText(P.text, W / 2, H / 2); }
    } });
  } });
def("banner", { type: "deco", name: "ACE banner", icon: "🏳", wall: true, size: [1.2, 0.1], props: { color: "#7c3aed", text: "ACE.", h: 3.6 }, edit: ["color", "text", "h"],
  draw(kit, P) {
    kit.box({ w: 1.3, h: 0.05, d: 0.05, y: P.h, color: "#c9a227" });
    kit.canvas({ w: 1.1, h: 2.0, px: 220, y: P.h - 1.05, z: 0.02, lit: true, transparent: true, draw: (c, W, H) => {
      c.fillStyle = P.color; c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0); c.lineTo(W, H); c.lineTo(W / 2, H * 0.86); c.lineTo(0, H); c.closePath(); c.fill();
      c.strokeStyle = "#ffd43b"; c.lineWidth = 6; c.stroke();
      c.fillStyle = "#fff"; c.font = `700 ${Math.round(W / Math.max(2.4, P.text.length * 0.62))}px Rajdhani, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(P.text, W / 2, H * 0.42);
    } });
  } });
def("rug", { type: "deco", name: "Rug", icon: "▢", size: [3, 2], props: { w: 3, d: 2, color: "#c2255c" }, edit: ["w", "d", "color"],
  draw(kit, P) { kit.rug({ w: P.w, d: P.d, color: P.color, y: 0.012 }); kit.rug({ w: P.w - 0.3, d: P.d - 0.3, color: shade(P.color, 1.25), y: 0.016 }); } });
def("trophy", { type: "deco", name: "Trophy", icon: "🏆", size: [0.7, 0.7], props: { color: "#fcc419", text: "" }, edit: ["color", "text"],
  draw(kit, P) {
    kit.box({ w: 0.7, h: 1.0, d: 0.7, color: "#2b2238", solid: true });
    const gold = kit.mat(P.color, { metalness: 0.8, roughness: 0.25 });
    kit.cyl({ r: 0.16, h: 0.08, y: 1.0, material: gold });
    kit.cyl({ r: 0.04, h: 0.22, y: 1.08, material: gold });
    kit.cyl({ r: 0.12, rTop: 0.22, h: 0.3, y: 1.3, material: gold, sides: 14 });
    if (P.text) kit.text({ text: P.text, w: 0.66, h: 0.2, y: 0.7, z: 0.36, size: 60, color: "#ffe066", lit: true });
  } });
def("balloons", { type: "deco", name: "Balloons", icon: "🎈", size: [0.6, 0.6], props: {}, edit: [],
  draw(kit, P, it) {
    const r = rnd(hash(it.id)), list = [];
    for (let i = 0; i < 5; i++) {
      const x = (r() - 0.5) * 0.5, z = (r() - 0.5) * 0.5, y = 1.7 + r() * 0.6;
      kit.cyl({ r: 0.005, h: y, x, z, color: "#dee2e6", shadow: false });
      list.push(kit.ball({ r: 0.18, detail: 2, x, z, y: y + 0.18, color: ["#e03131", "#ffd43b", "#4dabf7", "#ae3ec9", "#40c057"][i] }));
    }
    kit.onFrame((dt, t) => list.forEach((b, i) => { b.position.y += Math.sin(t * 1.3 + i) * 0.0015; }));
  } });
def("statue", { type: "deco", name: "Statue", icon: "🗿", size: [0.9, 0.9], props: { color: "#ced4da" }, edit: ["color"],
  draw(kit, P) {
    kit.box({ w: 0.9, h: 0.9, d: 0.9, color: shade(P.color, 0.75), solid: true });
    kit.cyl({ r: 0.22, rTop: 0.28, h: 0.9, y: 0.9, color: P.color, sides: 8 });
    kit.ball({ r: 0.24, y: 2.05, color: P.color, detail: 1 });
    kit.box({ w: 0.8, h: 0.14, d: 0.16, y: 1.55, color: P.color });
  } });

// Minecraft builds ------------------------------------------------------------------------------------------------------
// A schematic someone imported in build mode (build/schematic.js reads .litematic, Create .nbt and .schem files; the
// games server keeps the block model as saved/hangout/vox/<src>.json). Drawn and walked on by rooms/_vox.js.
// props: src (the model's id), scale (metres per block), vh / vw / vd (its height, width and depth in blocks).
const voxModels = new Map();               // src -> Promise of { M, geos, lights }: each build is read and meshed once
const voxMats = {};
const liveLamps = new WeakMap();           // kit -> how many live lights its Minecraft builds have added
export function loadVox(src) {
  if (!voxModels.has(src)) {
    const base = window.AceLive?.SERVER || "";
    const p = fetch(`${base}/api/hangoutbuild/asset/vox/${encodeURIComponent(src)}.json`)
      .then(r => { if (!r.ok) throw new Error("That Minecraft build isn't on the games server."); return r.json(); })
      .then(vox => { const M = decode(vox); return { M, vox, ...buildGeometry(window.hangout?.THREE || voxMats.THREE, M) }; });
    p.catch(() => voxModels.delete(src));
    voxModels.set(src, p);
  }
  return voxModels.get(src);
}
function voxMat(THREE, kind) {
  if (!voxMats[kind]) {
    voxMats[kind] = kind === "glow" ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
      : kind === "clear" ? new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide })
      : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    voxMats[kind].userData.shared = true;
  }
  return voxMats[kind];
}
def("mcbuild", { type: "import", name: "Minecraft build", icon: "⛏", wall: true, size: [4, 4], props: { scale: 1 }, edit: ["scale"],
  draw(kit, P, it) {
    const { THREE } = kit;
    voxMats.THREE = THREE;
    const holder = new THREE.Group();
    holder.name = "minecraft-build";
    kit.add(holder);
    const s = P.scale || 1;
    if (!P.src) {                                       // the menu picture: a grass block
      kit.box({ w: 1, h: 0.85, d: 1, color: "#866043" });
      kit.box({ w: 1.02, h: 0.15, d: 1.02, y: 0.85, color: "#6e9f3e" });
      return;
    }
    // A stand-in the size of the build until it has loaded (and if it can't).
    const w = (P.vw || 8) * s, d = (P.vd || 8) * s, h = (P.vh || 4) * s;
    const box = kit.box({ w, h, d, material: kit.mat("#7c3aed", { transparent: true, opacity: 0.12, depthWrite: false }), shadow: false });
    // Collision is there from the start (the build part of the room loads a moment later), and follows the item when moved.
    const col = { impl: null,
      sync() {
        const g = holder.parent;
        const I = col.impl;
        if (!I || !g || !g.parent) { if (I) I.on = false; return I; }
        I.on = true; I.x = g.position.x; I.y = g.position.y; I.z = g.position.z; I.rot = g.rotation.y; I.scale = s;
        return I;
      },
      collide: (x, z, y, st, r) => col.sync()?.collide(x, z, y, st, r) ?? [x, z],
      groundAt: (x, z, y, m) => col.sync()?.groundAt(x, z, y, m) ?? -Infinity,
      ceilingAt: (x, z, y, r) => col.sync()?.ceilingAt(x, z, y, r) ?? Infinity,
      ray: (p, dir, far) => col.sync()?.ray(p, dir, far) ?? far,
    };
    kit.collider(col);
    loadVox(P.src).then(({ M, geos, lights }) => {
      box.parent?.remove(box); box.geometry.dispose();
      const inner = new THREE.Group();
      inner.scale.setScalar(s);
      for (const { geo, kind } of geos) {
        const mesh = new THREE.Mesh(geo, voxMat(THREE, kind));
        mesh.castShadow = kind === "solid"; mesh.receiveShadow = kind !== "glow";
        mesh.userData.itemId = it.id;
        mesh.userData.sharedGeo = true;
        mesh.userData.live = true;                      // its colours are on its vertices already: never baked (STYLE.md)
        inner.add(mesh);
      }
      // The build's brightest lamps (glowstone, lanterns...): live lights, at most 2 per room however many builds it has.
      const used = liveLamps.get(kit) || 0;
      if (!kit.mobile) for (const L of lights.slice(0, Math.max(0, 2 - used))) {
        const pl = new THREE.PointLight(new THREE.Color(L.color), Math.min(12, 3 + L.n * 0.4), Math.max(6, 14 * s), 1.6);
        pl.position.set(L.x, L.y + 0.6, L.z);
        pl.userData.live = true;
        inner.add(pl);
        liveLamps.set(kit, (liveLamps.get(kit) || 0) + 1);
      }
      holder.add(inner);
      inner.traverse(o => { o.userData.itemId = it.id; });
      col.impl = makeCollider(M);
    }).catch(e => { console.warn("Hangout: Minecraft build", P.src, e); });
    return box;
  } });

export const CATALOG = C;
export const TYPES = [
  ["wall", "Walls"], ["floor", "Floors"], ["furniture", "Furniture"], ["light", "Lights"], ["door", "Doors"], ["cabinet", "Cabinets"], ["deco", "Decor"],
  ["import", "Minecraft"],
];
/** Settings build mode can change, with how to show them. */
export const FIELDS = {
  w: { label: "Width", min: 0.5, max: 20, step: 0.5, unit: "m" },
  d: { label: "Depth", min: 0.5, max: 20, step: 0.5, unit: "m" },
  h: { label: "Height", min: 0.3, max: 12, step: 0.1, unit: "m" },
  intensity: { label: "Brightness", min: 0.1, max: 4, step: 0.1 },
  color: { label: "Colour", color: true },
  color2: { label: "Second colour", color: true },
  text: { label: "Text", text: 40 },
  label: { label: "Name on the door", text: 30 },
  to: { label: "Leads to", room: true },
  game: { label: "Game", game: true },
  scale: { label: "Block size", min: 0.25, max: 2, step: 0.05, unit: "m" },
};
export const propsOf = item => ({ ...(CATALOG[item.kind]?.props || {}), ...(item.props || {}) });

// ---- Building items -----------------------------------------------------------------------------------------------
/** Build one item and return its record: { group, blocks, uses, doors }. ctx: { areaId, building } */
export function buildItem(kit, item, ctx = {}) {
  const def = CATALOG[item.kind];
  const { THREE } = kit;
  const group = new THREE.Group();
  group.name = "item:" + item.id;
  group.userData.itemId = item.id;
  const rec = { id: item.id, group, blocks: [], uses: [], doors: [], lights: [] };
  if (!def) return rec;
  const before = new Set(kit.root.children);
  // Catch what the item adds, so it can be moved and deleted on its own.
  rec.colliders = [];
  const orig = { block: kit.block, use: kit.use, door: kit.door, collider: kit.collider };
  kit.collider = c => { const k = orig.collider.call(kit, c); rec.colliders.push(k); return k; };
  kit.block = p => { const b = orig.block.call(kit, p); rec.blocks.push(b); return b; };
  kit.use = p => { const u = orig.use.call(kit, p); rec.uses.push(u); return u; };
  kit.door = p => { const d = orig.door.call(kit, p); rec.doors.push(d); return d; };
  try {
    def.draw(kit, propsOf(item), item, { doorId: `${ctx.areaId || kit.area.id}.${item.id}`, building: ctx.building });
  } catch (e) { console.warn("Hangout build: item", item.kind, e); }
  finally { Object.assign(kit, orig); }
  for (const o of [...kit.root.children]) if (!before.has(o)) { kit.root.remove(o); group.add(o); }
  group.traverse(o => { o.userData.itemId = item.id; if (o.isLight) rec.lights.push(o); });
  kit.root.add(group);
  rec.local = { blocks: rec.blocks.map(b => ({ ...b })), uses: rec.uses.map(u => ({ x: u.x, z: u.z, facing: u.facing })),
    doors: rec.doors.map(d => ({ x: d.x, z: d.z, arrive: { ...d.arrive }, facing: d.facing })) };
  place(rec, item, ctx);
  return rec;
}

/** Put a built item where the item says (and its collision, doors and use spots with it). */
export function place(rec, item, ctx = {}) {
  const { x = 0, y = 0, z = 0, rot = 0 } = item;
  rec.group.position.set(x, y, z);
  rec.group.rotation.y = rot;
  rec.group.updateMatrixWorld(true);
  const c = Math.cos(rot), s = Math.sin(rot);
  const tx = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];      // rotation about +y, as three.js does it
  rec.blocks.forEach((b, i) => {
    const L = rec.local.blocks[i];
    [b.x, b.z] = tx(L.x, L.z);
    b.hw = Math.abs(c) * L.hw + Math.abs(s) * L.hd;
    b.hd = Math.abs(s) * L.hw + Math.abs(c) * L.hd;
    b.h = L.h + y;
  });
  rec.uses.forEach((u, i) => {
    const L = rec.local.uses[i];
    [u.x, u.z] = tx(L.x, L.z);
    if (L.facing != null) u.facing = L.facing + rot;
  });
  rec.doors.forEach((d, i) => {
    const L = rec.local.doors[i];
    if (ctx.building) { d.x = d.z = NaN; }                  // in a build you don't fall through your own doors
    else [d.x, d.z] = tx(L.x, L.z);
    const [ax, az] = tx(L.arrive.x, L.arrive.z);
    d.arrive = { x: ax, z: az, facing: L.arrive.facing + rot };
    d.facing = L.facing + rot;
    d.wx = tx(L.x, L.z)[0]; d.wz = tx(L.x, L.z)[1];
  });
}

/** Take a built item out of the room (and out of the room's collision, doors and use spots). R: the engine's room. */
export function removeItem(rec, R) {
  rec.group.parent?.remove(rec.group);
  if (R) {
    const drop = (arr, list) => { for (const v of list) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); } };
    drop(R.blocks, rec.blocks); drop(R.uses, rec.uses); drop(R.doors, rec.doors);
    if (R.colliders && rec.colliders) drop(R.colliders, rec.colliders);
    const gone = o => { while (o) { if (o === rec.group) return true; o = o.parent; } return false; };
    for (const arr of [R.camBlockers, R.screens]) for (let i = arr.length - 1; i >= 0; i--) if (gone(arr[i].mesh || arr[i])) arr.splice(i, 1);
    R.lights = Math.max(0, R.lights - rec.lights.filter(l => l.isPointLight).length);
  }
  for (const c of rec.colliders || []) if (c.impl) c.impl.on = false;     // also when R isn't to hand
  rec.group.traverse(o => { if (o.isMesh && o.material?.map && o.material.map.isCanvasTexture) o.material.map.dispose(); });
}

// ---- The room shell (floor, walls, base lighting) ------------------------------------------------------------------
export function buildShell(kit, data, building) {
  const T = THEMES[data.theme] || THEMES.lounge;
  const [w, d] = data.size || [16, 16];
  const mc = (data.items || []).filter(i => i.kind === "mcbuild");
  const tall = Math.max(0, ...mc.map(i => (i.y || 0) + (i.props?.vh || 0) * (i.props?.scale || 1)));
  const before = new Set(kit.root.children);
  const blocks0 = [];
  const orig = kit.block;
  kit.block = p => { const b = orig.call(kit, p); blocks0.push(b); return b; };
  try {
    // A Minecraft build is big and outdoors-ish: fog far away, so you can see the whole thing.
    kit.sky(T.sky, mc.length ? (T.outdoor ? [Math.max(70, w * 1.2), Math.max(200, w * 2.6)] : null) : T.outdoor ? [30, 90] : null);
    const outdoorFloor = T.outdoor ? new kit.THREE.MeshStandardMaterial({ map: grassTex(kit, w, d), roughness: 1 }) : null;
    kit.room({ w, d, h: T.h, floor: T.floor, floorMaterial: outdoorFloor || undefined, wall: T.outdoor ? "#7a7266" : T.wall, trim: T.outdoor ? "#5a544a" : T.trim,
      ceiling: T.ceiling === false || building || mc.length ? false : T.ceiling, shine: T.outdoor ? 0 : undefined });
    if (T.outdoor) outdoors(kit, w, d, T);
    if (mc.length && kit.bounds?.()) kit.bounds().h = Math.max(T.h, tall + 12);    // the camera can follow you up onto the roof
    // one sky light (STYLE.md: one hemi, one sun); it carries what the old extra ambient light gave
    kit.light({ type: "hemi", color: T.bright || T.outdoor ? "#ffffff" : "#d9ccff", ground: T.outdoor ? "#55703c" : "#2a2236", intensity: T.bright || T.outdoor ? 2.1 : 1.6 });
    const sunY = mc.length ? Math.max(14, tall + 25) : 14;
    kit.light({ type: "sun", x: w * 0.3, y: sunY, z: d * 0.35, intensity: T.outdoor ? 1.6 : 0.9, shadow: true, shadowSize: Math.max(w, d) * 0.6, color: T.warm ? "#ffe3c2" : "#ffffff",
      ...(mc.length ? { shadowFar: sunY + Math.max(w, d) * 1.2 + 20, shadowMap: 2048 } : {}) });
    if (T.stars) {
      const { THREE } = kit;
      const g = new THREE.BufferGeometry(), pts = [], r = rnd(42);
      for (let i = 0; i < 500; i++) { const a = r() * TAU, b = r() * Math.PI * 0.45, R = 60; pts.push(Math.cos(a) * Math.cos(b) * R, Math.sin(b) * R + 5, Math.sin(a) * Math.cos(b) * R); }
      g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      kit.add(new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 0.35, sizeAttenuation: true })));
    }
  } finally { kit.block = orig; }
  const group = new kit.THREE.Group();
  group.name = "shell";
  for (const o of [...kit.root.children]) if (!before.has(o)) { kit.root.remove(o); group.add(o); }
  kit.root.add(group);
  return { group, blocks: blocks0, uses: [], doors: [], lights: [], local: { blocks: [], uses: [], doors: [] } };
}

// ---- The garden outdoors (and Minecraft builds): a soft sky all round, far hills, grass with some life in it -------------
function grassTex(kit, w, d) {
  const { THREE } = kit;
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d"), r = rnd(9);
  g.fillStyle = "#5e9340"; g.fillRect(0, 0, 256, 256);          // one clean green with a light speckle (STYLE.md)
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${0.025 + r() * 0.04})`;
    const k = 1 + r() * 3;
    g.fillRect(r() * 256, r() * 256, k, k);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(w / 4, d / 4);
  t.anisotropy = 8;
  return t;
}

function outdoors(kit, w, d, T) {
  const { THREE } = kit;
  // a sky dome that follows the camera (so it's always behind everything), bright at the horizon, deeper overhead
  const c = document.createElement("canvas");
  c.width = 4; c.height = 256;
  const g = c.getContext("2d"), grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#4f86c6"); grad.addColorStop(0.45, "#8fbbe6"); grad.addColorStop(0.497, "#d4e2ea"); grad.addColorStop(0.503, "#8fa47e"); grad.addColorStop(0.56, "#6f8a5a"); grad.addColorStop(1, "#5a7a48");
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(190, 24, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
  dome.renderOrder = -10;
  dome.raycast = () => {};
  dome.userData.noShadow = true;
  kit.add(dome);
  // far hills: a ring of soft low shapes just inside the dome, coloured like distance (they sit in the haze)
  const hills = new THREE.Group();
  const hm = new THREE.MeshBasicMaterial({ color: "#8aa08a", fog: false, depthWrite: false });
  const hm2 = new THREE.MeshBasicMaterial({ color: "#7a9478", fog: false, depthWrite: false });
  const r = rnd(5);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU + r() * 0.2, R = 170 + r() * 10, hh = 10 + r() * 16, ww = 40 + r() * 40;
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 2), i % 2 ? hm : hm2);
    m.scale.set(ww, hh, ww * 0.4);
    m.position.set(Math.cos(a) * R, -2, Math.sin(a) * R);
    m.rotation.y = -a + Math.PI / 2;
    m.renderOrder = -9;
    hills.add(m);
  }
  hills.traverse(o => { o.raycast = () => {}; });
  kit.add(hills);
  const cam = kit.engine.camera;
  kit.onFrame(() => { if (cam) { dome.position.set(cam.position.x, 0, cam.position.z); hills.position.copy(dome.position); } });
  // a dry-stone wall cap and a gravel path round the inside of the walls
  const cap = kit.mat("#9a9284", { flat: false }), gravel = kit.mat("#9a8f7a", { roughness: 1 });
  for (const [x, z, ww, dd] of [[0, -d / 2 + 0.2, w, 0.5], [0, d / 2 - 0.2, w, 0.5], [-w / 2 + 0.2, 0, 0.5, d], [w / 2 - 0.2, 0, 0.5, d]]) {
    (kit.rbox || kit.box)({ x, z, y: (T.h || 1.1) - 0.04, w: ww + 0.12, d: dd + 0.12, h: 0.2, r: 0.06, material: cap, shadow: false });   // a chunky rounded cap
    kit.rug({ x, z: z, w: ww === 0.5 ? 1.6 : ww - 1, d: dd === 0.5 ? 1.6 : dd - 1, material: gravel, y: 0.004 }).position[ww === 0.5 ? "x" : "z"] += (ww === 0.5 ? (x < 0 ? 1 : -1) : (z < 0 ? 1 : -1)) * 0.75;
  }
}

// ---- The room module -------------------------------------------------------------------------------------------------
// Live builds (and build mode) keep a handle on each built data room here, so items can be changed one at a time.
const registry = window.hangoutData || (window.hangoutData = new Map());

export default {
  id: "_data",
  name: "Built room",
  async build(kit, data) {
    if (data && data.room) data = data.room;                   // /api/hangoutbuild/lookup/room answers { room }
    if (!data || data.error) {
      kit.room({ w: 10, d: 10, floor: "#2a2438" });
      kit.text({ text: "This room couldn't load.\nIs the games server on?", w: 6, h: 1.4, y: 2.2, z: -4.7, size: 54 });
      kit.door({ to: "lounge", x: 0, z: 5, facing: Math.PI });
      kit.spawn({ x: 0, z: 2.6, facing: Math.PI });
      return;
    }
    const building = !!data.building;
    const areaId = kit.area.id;
    const shell = buildShell(kit, data, building);
    const items = new Map();
    for (const item of data.items || []) items.set(item.id, buildItem(kit, item, { areaId, building }));
    const sp = data.spawn || { x: 0, z: 0, facing: 0 };
    kit.spawn({ x: sp.x, z: sp.z, facing: sp.facing });
    // A saved room nobody gave a door: a way back to the lounge by the spawn point.
    const doors = (data.items || []).filter(i => i.type === "door").length;
    if (!building && !doors) {
      const [w, d] = data.size || [16, 16];
      const hall = kit.engine.hasArea("hallway");       // saved rooms hang off the hallway
      kit.door({ to: hall ? "hallway" : "lounge", x: 0, z: d / 2 - 0.15, facing: Math.PI, label: hall ? "Back to the Hallway" : "Back to the Lounge", id: areaId + ".exit" });
    }
    registry.set(areaId, { kit, data, shell, items, building });
  },
};
