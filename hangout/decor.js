// ACE Hangout decor: the "warm clubhouse" set pieces every room can use (Dec 9).
// They're mixed into the kit (kit.sign, kit.board, kit.frame, kit.sconce, kit.pendant, kit.panelling, kit.bookcase,
// kit.plant, kit.bench, kit.window, kit.fancyRug), so a room calls them like any other kit piece. See ROOMS.md.
//
// Why: rooms used to hang text and info boards in the air and light themselves with neon tubes. These pieces give
// everything a physical home: a sign is a board with a wooden backing and brass edge, fixed to the wall or hung on
// chains; lamps have shades and arms; walls get panelling. Each piece is merged into a few meshes (one per material),
// so a room full of them stays cheap to draw.
//
// Placement: x, z on the floor plan; y is the CENTRE height for wall pieces (signs, frames, sconces, windows) and the
// floor for standing ones. ry is the way the piece faces, the same as doors: a piece on the west wall facing into the
// room has ry = Math.PI / 2. Wall pieces are placed with their back on (x, z), so give the wall's surface.

import * as THREE_NS from "../shared/vendor/three-ace.min.js";
import { propKit } from "./propkit.js?v=20261223a";
const PK = propKit(THREE_NS);
// Dec 23 (STYLE.md, the Senseless look): every box these pieces are made of has softly rounded edges, lamps are chunky
// with baked light, and plants are made in code.
function soft(w, h, d) {
  const m = Math.min(w, h, d);
  if (m < 0.02) return new THREE_NS.BoxGeometry(w, h, d);
  const g = PK.rbox(w, h, d, Math.min(0.035, m * 0.18), 2, 1.2);
  g.userData.aceSrc = { type: "BoxGeometry", params: { width: w, height: h, depth: d } };
  return g;
}

export const HOUSE = {
  woodDark: "#3a2619", wood: "#6b4a2f", woodLight: "#9a7048",
  brass: "#c89b3c", iron: "#2b2622",
  cream: "#efe2c4", muted: "#c2ab80", ink: "#24180f",
  fabric: "#7a2f35", green: "#2f4a3a", plaster: "#5a4636",
  shade: "#ffdca8",          // a lit lamp shade
};

export function makeDecor(kit, R, THREE) {
  const mat = (c, o) => kit.mat(c, { flat: false, ...o });
  const M = {
    woodDark: () => mat(HOUSE.woodDark, { roughness: 0.75 }),
    wood: () => mat(HOUSE.wood, { roughness: 0.7 }),
    woodLight: () => mat(HOUSE.woodLight, { roughness: 0.7 }),
    brass: () => mat(HOUSE.brass, { metalness: 0.55, roughness: 0.38 }),
    iron: () => mat(HOUSE.iron, { metalness: 0.4, roughness: 0.6 }),
    shade: (s = 1.15) => kit.glow(HOUSE.shade, s),
  };

  // ---- Merging: many small boxes become one mesh per material ------------------------------------------------------
  function builder() {
    const byMat = new Map();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    const push = (material, geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
      e.set(rx, ry, rz); q.setFromEuler(e); v.set(x, y, z);
      m4.compose(v, q, s);
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.applyMatrix4(m4);
      if (!byMat.has(material)) byMat.set(material, []);
      byMat.get(material).push(g);
      if (g !== geo) geo.dispose();
    };
    return {
      box(material, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) { push(material, soft(w, h, d), x, y, z, rx, ry, rz); },
      sharp(material, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) { push(material, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); },
      cyl(material, r, rTop, h, sides, x, y, z, rx = 0, rz = 0) { push(material, new THREE.CylinderGeometry(rTop, r, h, Math.max(sides, 16)), x, y, z, rx, 0, rz); },
      ball(material, r, x, y, z) { push(material, new THREE.SphereGeometry(r, 14, 10), x, y, z); },
      done(group, { shadow = true } = {}) {
        for (const [material, list] of byMat) {
          const mesh = new THREE.Mesh(merge(list), material);
          mesh.castShadow = shadow && !material.isMeshBasicMaterial;
          mesh.receiveShadow = !material.isMeshBasicMaterial;
          group.add(mesh);
        }
        return group;
      },
    };
  }
  function merge(list) {
    let n = 0;
    for (const g of list) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    for (const g of list) {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
      o += g.attributes.position.count;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    out.computeBoundingSphere();
    return out;
  }
  const place = (g, p, y = p.y || 0) => { g.position.set(p.x || 0, y, p.z || 0); g.rotation.y = p.ry || 0; kit.add(g); return g; };
  const noPick = o => { o.traverse(m => { if (m.isMesh) m.raycast = () => {}; }); return o; };

  // ---- Text drawing shared by signs ---------------------------------------------------------------------------
  function fitText(ctx, text, max, size, weight = 700, family = "Rajdhani, 'Segoe UI', system-ui, sans-serif") {
    ctx.font = `${weight} ${size}px ${family}`;
    const w = ctx.measureText(text).width;
    if (w > max) { size = Math.max(10, Math.floor(size * max / w)); ctx.font = `${weight} ${size}px ${family}`; }
    return size;
  }
  const STYLES = {
    plaque: { bg: ["#2c1d14", "#1b110b"], edge: HOUSE.brass, text: HOUSE.cream, sub: HOUSE.muted },
    brass: { bg: ["#d8b25a", "#a8822e"], edge: "#6e5219", text: "#2a1c0c", sub: "#4a3514" },
    chalk: { bg: ["#24312a", "#1a241f"], edge: null, text: "#eef0e8", sub: "#b9c4b8" },
    paper: { bg: ["#efe4cc", "#e2d3b2"], edge: null, text: "#2a1c10", sub: "#5b4528" },
  };

  /** Draw a sign face: title (and an optional smaller line under it), with an accent bar in the room's colour. */
  function drawSign(ctx, W, H, st, title, sub, accent, align = "center") {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, st.bg[0]); g.addColorStop(1, st.bg[1]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (st.edge) { ctx.strokeStyle = st.edge; ctx.lineWidth = Math.max(3, H * 0.035); const i = H * 0.07; ctx.strokeRect(i, i, W - i * 2, H - i * 2); }
    const pad = H * 0.18, maxW = W - pad * 2;
    ctx.textAlign = align; ctx.textBaseline = "middle";
    const x = align === "left" ? pad : align === "right" ? W - pad : W / 2;
    const hasSub = !!sub;
    const tSize = fitText(ctx, title, maxW, Math.round(H * (hasSub ? 0.4 : 0.52)));
    ctx.fillStyle = st.text;
    ctx.fillText(title, x, hasSub ? H * 0.4 : H * 0.52);
    if (hasSub) {
      fitText(ctx, sub, maxW, Math.round(Math.min(tSize * 0.5, H * 0.2)), 600, "system-ui, sans-serif");
      ctx.fillStyle = st.sub; ctx.fillText(sub, x, H * 0.72);
    }
    if (accent) {
      ctx.fillStyle = accent;
      const bw = Math.min(W * 0.3, H * 1.2), bh = Math.max(3, H * 0.045);
      const bx = align === "center" ? W / 2 - bw / 2 : align === "left" ? pad : W - pad - bw;
      ctx.fillRect(bx, H * (hasSub ? 0.57 : 0.8) - bh / 2, bw, bh);
    }
  }

  /** The wooden backing, brass edge and (if hung) chains behind a flat face of w x h. depth: how far the face stands
   *  off the wall (a deeper backing reaches the wall from a door frame, for example). */
  function mount(p, w, h, depth = 0.06) {
    const b = builder(), grp = new THREE.Group();
    const lip = Math.min(0.08, Math.max(0.03, Math.min(w, h) * 0.05));
    b.box(M.woodDark(), w + lip * 2, h + lip * 2, depth, 0, 0, depth / 2);
    if (p.edge !== false) {
      const t = 0.022;
      b.box(M.brass(), w + lip * 2 + t, t, t, 0, h / 2 + lip, depth);
      b.box(M.brass(), w + lip * 2 + t, t, t, 0, -h / 2 - lip, depth);
      b.box(M.brass(), t, h + lip * 2, t, -w / 2 - lip, 0, depth);
      b.box(M.brass(), t, h + lip * 2, t, w / 2 + lip, 0, depth);
    }
    if (p.hang) {
      const top = (typeof p.hang === "number" ? p.hang : R.bounds?.h || 5) - (p.y || 2.5);
      if (top > h / 2 + 0.05) for (const sx of [-1, 1]) b.cyl(M.iron(), 0.012, 0.012, top - h / 2 - lip, 5, sx * w * 0.36, h / 2 + lip + (top - h / 2 - lip) / 2, depth / 2);
    }
    b.done(grp);
    return grp;
  }

  const decor = {
    HOUSE,
    /** Merge your own boxes into one mesh per material: const b = kit.merged(); b.box(mat, w, h, d, x, y, z, ry);
     *  b.done(group). For big repeated set dressing. */
    merged: builder,

    /** A sign on the wall (or hung on chains with hang: true): {text, sub (a second, smaller line), x, y, z, ry,
     *  w (default 2), h (default 0.55), accent (a colour bar: the room's colour), style: "plaque" (dark wood, brass
     *  edge, cream letters; default) | "brass" | "chalk" | "paper", align, depth (how far it stands off the wall),
     *  hang (true, or the ceiling height)}. Returns { group, mesh, set(text, sub) }. */
    sign(p) {
      const w = p.w || 2, h = p.h || 0.55, st = STYLES[p.style] || STYLES.plaque;
      let text = p.text || "", sub = p.sub || "";
      const grp = new THREE.Group();
      grp.add(mount(p, w, h, p.depth ?? 0.06));
      const px = p.px || Math.min(1400, Math.max(400, Math.round(w * 340)));
      const face = kit.canvas({ w, h, px, x: 0, y: 0, z: 0, draw(ctx, W, H) { drawSign(ctx, W, H, st, text, sub, p.accent, p.align); } });
      kit.root.remove(face.mesh);
      face.mesh.position.set(0, 0, (p.depth ?? 0.06) + 0.008);
      grp.add(face.mesh);
      place(grp, p, p.y ?? 2.4);
      return { group: grp, mesh: face.mesh, set(t, s) { text = t ?? text; if (s !== undefined) sub = s; face.redraw(); } };
    },

    /** An information board with your own drawing on it (rules, scores, menus) in a wooden frame, on the wall or hung:
     *  everything kit.canvas takes ({w, h, px, draw, fps}) plus x, y (centre), z, ry, hang, depth, edge (false: no
     *  brass). Returns the kit.canvas screen ({mesh, redraw(), ...}) with .group. */
    board(p) {
      const w = p.w || 2, h = p.h || 1.4;
      const grp = new THREE.Group();
      grp.add(mount(p, w, h, p.depth ?? 0.06));
      const s = kit.canvas({ ...p, x: 0, y: 0, z: 0, ry: 0 });
      kit.root.remove(s.mesh);
      s.mesh.position.set(0, 0, (p.depth ?? 0.06) + 0.008);
      grp.add(s.mesh);
      place(grp, p, p.y ?? 2.2);
      s.group = grp;
      return s;
    },

    /** A framed picture, lit by the room like a painting: {x, y, z, ry, w, h, art ("landscape" | "sunset" | "abstract" |
     *  "portrait" | "map", or your own draw(ctx, W, H)), seed (a number: the same seed paints the same picture),
     *  frame ("gold" | "wood" | "black")}. */
    frame(p) {
      const w = p.w || 1.2, h = p.h || 0.9;
      const b = builder(), grp = new THREE.Group();
      const fm = p.frame === "wood" ? M.wood() : p.frame === "black" ? mat("#1a1412", { roughness: 0.6 }) : M.brass();
      const t = Math.max(0.06, Math.min(w, h) * 0.07), d = 0.07;
      b.box(fm, w + t * 2, t, d, 0, h / 2 + t / 2, d / 2);
      b.box(fm, w + t * 2, t, d, 0, -h / 2 - t / 2, d / 2);
      b.box(fm, t, h, d, -w / 2 - t / 2, 0, d / 2);
      b.box(fm, t, h, d, w / 2 + t / 2, 0, d / 2);
      b.box(mat("#e9dcc0", { roughness: 0.95 }), w, h, 0.02, 0, 0, 0.01);     // the mount behind the canvas
      b.done(grp);
      const draw = typeof p.art === "function" ? p.art : (ctx, W, H) => paint(ctx, W, H, p.art || "landscape", p.seed ?? Math.round((p.x || 0) * 7 + (p.z || 0) * 13));
      const c = kit.canvas({ w: w * 0.9, h: h * 0.9, px: Math.round(Math.min(512, 300 * w)), lit: true, x: 0, y: 0, z: 0, draw });
      kit.root.remove(c.mesh);
      c.mesh.position.set(0, 0, 0.025);
      grp.add(c.mesh);
      return place(grp, p, p.y ?? 2.2);
    },

    /** A wall lamp: brass back plate, arm and a lit fabric shade. {x, y (default 2.4), z, ry, light (true adds a
     *  real point light: costs, use a few), color, intensity} */
    sconce(p) {
      const b = builder(), grp = new THREE.Group();
      b.box(M.brass(), 0.16, 0.28, 0.05, 0, 0, 0.025);
      b.box(M.brass(), 0.05, 0.05, 0.2, 0, 0, 0.14);
      b.cyl(M.brass(), 0.04, 0.04, 0.08, 12, 0, 0.06, 0.24);
      b.cyl(M.shade(), 0.15, 0.11, 0.22, 20, 0, 0.19, 0.24);
      b.cyl(M.brass(), 0.155, 0.155, 0.025, 20, 0, 0.08, 0.24);
      b.done(grp, { shadow: false });
      noPick(grp);
      place(grp, p, p.y ?? 2.4);
      // the light is baked (free), so wall lamps light by default now; light: false for a dark one
      if (p.light !== false) {
        const f = { x: Math.sin(p.ry || 0), z: Math.cos(p.ry || 0) };
        kit.lamp({ color: p.color || "#ffcf8f", intensity: p.intensity ?? 3, distance: p.distance ?? 6, x: (p.x || 0) + f.x * 0.45, y: (p.y ?? 2.4) + 0.12, z: (p.z || 0) + f.z * 0.45 });
      }
      return grp;
    },

    /** A hanging lamp: {x, z, ceiling (default the room's height), drop (cord length, default 1.1), size, kind
     *  ("dome" | "drum" | "bulb" | "billiard": a long shade over a table, w its length), light, color, intensity, distance} */
    pendant(p) {
      const top = p.ceiling ?? R.bounds?.h ?? 4.5, drop = p.drop ?? 1.1, s = p.size || 1;
      const b = builder(), grp = new THREE.Group();
      const y = top - drop;
      b.cyl(M.iron(), 0.008, 0.008, drop, 4, 0, top - drop / 2, 0);
      b.cyl(M.brass(), 0.07 * s, 0.07 * s, 0.03, 10, 0, top - 0.015, 0);       // ceiling rose
      if (p.kind === "billiard") {
        const L = p.w || 2;
        b.box(M.iron(), L, 0.03, 0.03, 0, y + 0.05, 0);
        for (const k of [-1, 1]) b.cyl(M.iron(), 0.008, 0.008, 0.3, 4, k * L * 0.45, y + 0.2, 0);
        b.box(mat("#24402f", { roughness: 0.6 }), L, 0.16, 0.38 * s, 0, y - 0.04, 0);
        b.box(M.shade(1.1), L - 0.06, 0.02, 0.32 * s, 0, y - 0.13, 0);
        b.box(M.brass(), L + 0.02, 0.025, 0.4 * s, 0, y + 0.045, 0);
      } else if (p.kind === "drum") {
        b.cyl(M.shade(), 0.32 * s, 0.32 * s, 0.3 * s, 24, 0, y - 0.15 * s, 0);
        b.cyl(M.brass(), 0.34 * s, 0.34 * s, 0.04, 24, 0, y - 0.3 * s, 0);
        b.cyl(M.brass(), 0.34 * s, 0.34 * s, 0.04, 24, 0, y, 0);
      } else if (p.kind === "bulb") {
        b.cyl(M.brass(), 0.03, 0.03, 0.08, 8, 0, y, 0);
        b.ball(M.shade(1.25), 0.08 * s, 0, y - 0.1, 0);
      } else {
        b.cyl(mat(p.shadeColor || "#2c4a3a", { roughness: 0.5, metalness: 0.2 }), 0.34 * s, 0.05 * s, 0.24 * s, 18, 0, y - 0.1 * s, 0);
        b.cyl(M.shade(1.2), 0.3 * s, 0.3 * s, 0.01, 18, 0, y - 0.22 * s, 0);
      }
      b.done(grp, { shadow: false });
      noPick(grp);
      place(grp, p, 0);
      // a hanging lamp between the camera and you (the third-person camera sits up at lamp height) steps aside: the
      // engine hides it while it's in the way, so it never blocks you or the sign behind it (main.js fadeInTheWay)
      grp.userData.keep = true;                    // (not merged by kit.batchStatic, so it can hide on its own)
      (R.camFade || (R.camFade = [])).push(grp);
      if (p.light) kit.lamp({ color: p.color || "#ffcf8f", intensity: p.intensity ?? 6, distance: p.distance ?? 9, x: p.x || 0, y: y - 0.35, z: p.z || 0 });   // baked
      return grp;
    },

    /** Panelled wainscot along a wall: {from: [x, z], to: [x, z] (on the wall's surface), ry (facing into the room),
     *  h (default 1.1), color, rail (the cap rail's colour, default brass), panel (panel width, default 1.1)}.
     *  Cut at doorways by itself (like any low strip). */
    panelling(p) {
      const [x1, z1] = p.from, [x2, z2] = p.to;
      const len = Math.hypot(x2 - x1, z2 - z1), h = p.h ?? 1.1;
      const ang = Math.atan2(x2 - x1, z2 - z1);                     // along the wall
      const base = mat(p.color || "#4a3020", { roughness: 0.75 }), raised = mat(p.panelColor || p.color || "#4a3020", { roughness: 0.6 });
      // the board, the cap rail and the skirting are plain boxes so R.finish can cut them at doors
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2, f = { x: Math.sin(p.ry || 0), z: Math.cos(p.ry || 0) };
      const along = Math.abs(Math.sin(ang)) > 0.7;                  // runs along x
      const box = (w, hh, d, y, out, m) => kit.box({ x: mx + f.x * out, z: mz + f.z * out, y, w: along ? w : d, d: along ? d : w, h: hh, material: m, shadow: false });
      box(len, h, 0.05, 0, 0.025, base);
      box(len, 0.06, 0.09, h, 0.045, p.rail ? mat(p.rail, { roughness: 0.4 }) : M.brass());
      box(len, 0.16, 0.08, 0, 0.04, M.woodDark());
      // raised panels: boxes too (cut at doors), one per bay
      const n = Math.max(1, Math.round(len / (p.panel || 1.1)));
      const bay = len / n;
      for (let i = 0; i < n; i++) {
        const t = -len / 2 + bay * (i + 0.5);
        kit.box({ x: mx + f.x * 0.06 + (along ? t : 0), z: mz + f.z * 0.06 + (along ? 0 : t), y: 0.28, w: along ? bay - 0.22 : 0.025, d: along ? 0.025 : bay - 0.22, h: h - 0.5, material: raised, shadow: false });
      }
    },

    /** A bookcase full of books (one draw call for all the books): {x, z, ry, w (default 1.6), h (default 2.2),
     *  depth, wood, solid (default true)} */
    bookcase(p) {
      const w = p.w || 1.6, h = p.h || 2.2, d = p.depth || 0.42;
      const b = builder(), grp = new THREE.Group(), wood = p.wood ? mat(p.wood) : M.woodDark();
      b.box(wood, 0.05, h, d, -w / 2 + 0.025, h / 2, 0);
      b.box(wood, 0.05, h, d, w / 2 - 0.025, h / 2, 0);
      b.box(wood, w, 0.05, d, 0, h - 0.025, 0);
      b.box(wood, w, 0.03, d, 0, h * 0.0 + 0.06, 0);
      b.box(wood, w, h, 0.02, 0, h / 2, -d / 2 + 0.01);
      const shelves = Math.max(3, Math.round(h / 0.42));
      const gap = (h - 0.1) / shelves;
      for (let i = 1; i < shelves; i++) b.box(wood, w - 0.1, 0.03, d - 0.02, 0, 0.06 + gap * i, 0.01);
      b.done(grp);
      // books: an instanced box with a colour each
      const COLS = ["#7a2f35", "#2f4a3a", "#3a3f6b", "#8a6a2a", "#5a2a4a", "#6b4a2f", "#2a2a2a", "#a8742c", "#3f5f6f", "#8a3a22"];
      const spots = [];
      let seed = Math.abs(Math.round((p.x || 0) * 31 + (p.z || 0) * 17)) + 7;
      const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
      for (let i = 0; i < shelves; i++) {
        const y0 = 0.075 + gap * i + 0.015;
        let x = -w / 2 + 0.08;
        while (x < w / 2 - 0.1) {
          if (rnd() < 0.07) { x += 0.12 + rnd() * 0.2; continue; }              // a gap
          const bw = 0.035 + rnd() * 0.04, bh = gap * (0.6 + rnd() * 0.3);
          if (x + bw > w / 2 - 0.08) break;
          spots.push([x + bw / 2, y0 + bh / 2, bw, bh, COLS[Math.floor(rnd() * COLS.length)], rnd() < 0.08 ? 0.25 : 0]);
          x += bw + 0.004;
        }
      }
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat("#ffffff", { roughness: 0.8 }), spots.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
      spots.forEach(([x, y, bw, bh, col, tilt], i) => {
        q.setFromEuler(e.set(0, 0, tilt));
        m4.compose(new THREE.Vector3(x, y, 0.02), q, new THREE.Vector3(bw, bh, d * 0.75));
        im.setMatrixAt(i, m4); im.setColorAt(i, c.set(col));
      });
      im.castShadow = false; im.receiveShadow = true;
      grp.add(im);
      place(grp, p, 0);
      if (p.solid !== false) kit.block({ x: p.x, z: p.z, w, d: d + 0.1, ry: p.ry, h });
      return grp;
    },

    /** A potted plant from the model library: {x, z, size ("small" | "big", default big), ry} */
    plant(p) {
      const big = p.size !== "small", k = (p.scale ?? (big ? 2.6 : 2.2)) / (big ? 2.6 : 2.2) * (big ? 1 : 0.55);
      const seed = Math.abs(Math.round((p.x || 0) * 13 + (p.z || 0) * 7)) + 3;
      let r = seed;
      const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
      const parts = [
        { shape: "lathe", points: [[0, 0], [0.2, 0], [0.26, 0.46], [0.29, 0.5], [0.29, 0.56], [0, 0.56]].map(([a, y]) => [a * k, y * k]), color: p.pot || "#a0522d", matOpts: { roughness: 0.8 } },
        { shape: "cyl", r: 0.25 * k, h: 0.03, y: 0.53 * k, color: "#3a2a1e" },
      ];
      // chunky leaves: rounded blades fanning out and up
      const n = big ? 11 : 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd() * 0.5, tilt = big ? 0.2 + rnd() * 0.5 : 0.45 + rnd() * 0.55, len = (big ? 0.8 + rnd() * 0.5 : 0.5 + rnd() * 0.4) * k;
        // each blade leans out from the soil (its middle sits half a blade along the lean)
        const dx = Math.sin(a) * Math.sin(tilt), dy = Math.cos(tilt), dz = Math.cos(a) * Math.sin(tilt);
        parts.push({ shape: "rbox", w: 0.15 * k, h: len, d: 0.045 * k, r: 0.02, x: dx * len / 2, y: 0.52 * k + dy * len / 2 - len / 2, z: dz * len / 2,
          rx: Math.cos(a) * tilt, rz: -Math.sin(a) * tilt, color: i % 3 ? "#3f7a45" : "#4f8f52", matOpts: { roughness: 0.7 } });
      }
      return kit.model({ x: p.x, y: p.y, z: p.z, ry: p.ry, parts, block: big ? { w: 0.6, d: 0.6, h: 1.4 } : undefined });
    },

    /** An upholstered bench on wooden legs: {x, z, ry, len (default 1.8), color (the cushion), solid (default true)} */
    bench(p) {
      const L = p.len || 1.8, b = builder(), grp = new THREE.Group();
      const cush = mat(p.color || HOUSE.fabric, { roughness: 0.9 });
      b.box(M.wood(), L, 0.12, 0.56, 0, 0.32, 0);
      b.box(cush, L - 0.06, 0.14, 0.5, 0, 0.45, 0);
      for (const sx of [-1, 1]) b.box(M.woodDark(), 0.12, 0.32, 0.5, sx * (L / 2 - 0.12), 0.16, 0);
      b.done(grp);
      place(grp, p, 0);
      if (p.solid !== false) kit.block({ x: p.x, z: p.z, w: L, d: 0.56, ry: p.ry, h: 0.52 });
      return grp;
    },

    /** A window in the wall with a view: {x, y (centre, default 2.4), z, ry, w (default 2), h (default 2.2), view
     *  ("night" city | "dusk" | "garden" | your own draw(ctx, W, H)), panes (columns, default 2)} */
    window(p) {
      const w = p.w || 2, h = p.h || 2.2, cols = p.panes || 2, b = builder(), grp = new THREE.Group();
      const fm = M.woodDark(), t = 0.09;
      b.box(fm, w + t * 2, t, 0.16, 0, h / 2 + t / 2, 0.08);
      b.box(fm, w + t * 2.6, t * 1.2, 0.26, 0, -h / 2 - t * 0.6, 0.12);          // sill
      b.box(fm, t, h, 0.16, -w / 2 - t / 2, 0, 0.08);
      b.box(fm, t, h, 0.16, w / 2 + t / 2, 0, 0.08);
      for (let i = 1; i < cols; i++) b.box(fm, 0.04, h, 0.06, -w / 2 + (w / cols) * i, 0, 0.06);
      b.box(fm, w, 0.04, 0.06, 0, h * 0.18, 0.06);
      b.done(grp);
      const draw = typeof p.view === "function" ? p.view : (ctx, W, H) => view(ctx, W, H, p.view || "night", Math.round((p.x || 0) * 5 + (p.z || 0) * 3));
      const c = kit.canvas({ w, h, px: Math.round(Math.min(640, 260 * w)), x: 0, y: 0, z: 0, draw });
      kit.root.remove(c.mesh);
      c.mesh.position.set(0, 0, 0.01);
      grp.add(c.mesh);
      return place(grp, p, p.y ?? 2.4);
    },

    /** A patterned rug: {x, z, w, d, ry, color (the field), border, pattern ("medallion" | "stripes" | "plain")} */
    fancyRug(p) {
      const w = p.w || 3, d = p.d || 2;
      const c = document.createElement("canvas");
      c.width = 512; c.height = Math.round(512 * d / w);
      const g = c.getContext("2d"), W = c.width, H = c.height;
      g.fillStyle = p.color || "#6b2a30"; g.fillRect(0, 0, W, H);
      const bc = p.border || "#c89b3c";
      g.strokeStyle = bc; g.lineWidth = 6; g.strokeRect(10, 10, W - 20, H - 20);
      g.lineWidth = 2; g.strokeRect(22, 22, W - 44, H - 44);
      if (p.pattern === "stripes") { g.fillStyle = "rgba(0,0,0,.18)"; for (let x = 30; x < W - 30; x += 24) g.fillRect(x, 26, 10, H - 52); }
      else if (p.pattern !== "plain") {
        g.fillStyle = bc; g.globalAlpha = 0.55;
        g.beginPath(); g.ellipse(W / 2, H / 2, W * 0.18, H * 0.22, 0, 0, 7); g.fill();
        g.globalAlpha = 1; g.fillStyle = p.color || "#6b2a30";
        g.beginPath(); g.ellipse(W / 2, H / 2, W * 0.11, H * 0.13, 0, 0, 7); g.fill();
        g.fillStyle = bc; g.globalAlpha = 0.4;
        for (const [x, y] of [[0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) { g.beginPath(); g.arc(W * x, H * y, Math.min(W, H) * 0.05, 0, 7); g.fill(); }
        g.globalAlpha = 1;
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      return kit.rug({ x: p.x, z: p.z, w, d, ry: p.ry, material: new THREE.MeshStandardMaterial({ map: tex, roughness: 0.97 }) });
    },
  };
  return decor;
}

// ---- Paintings and window views (drawn, no image files) ---------------------------------------------------------------
function rng(seed) { let s = (Math.abs(seed) % 233280) + 1; return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; }; }

function paint(ctx, W, H, kind, seed) {
  const r = rng(seed);
  if (kind === "abstract") {
    ctx.fillStyle = ["#e8dcc0", "#2c3a4a", "#3a2a22"][Math.floor(r() * 3)]; ctx.fillRect(0, 0, W, H);
    const cols = ["#b5452f", "#d9a441", "#2f5d62", "#7c3a5a", "#1f2a36", "#e9d8b4"];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.globalAlpha = 0.85;
      if (r() < 0.5) { ctx.beginPath(); ctx.arc(r() * W, r() * H, (0.1 + r() * 0.25) * Math.min(W, H), 0, 7); ctx.fill(); }
      else ctx.fillRect(r() * W * 0.7, r() * H * 0.7, (0.15 + r() * 0.4) * W, (0.1 + r() * 0.35) * H);
    }
    ctx.globalAlpha = 1;
    return;
  }
  if (kind === "portrait") {
    const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#3b2c24"); bg.addColorStop(1, "#1d1410");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ["#7a2f35", "#2f4a3a", "#2c3a5a"][Math.floor(r() * 3)];
    ctx.beginPath(); ctx.ellipse(W / 2, H * 1.02, W * 0.42, H * 0.38, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#c9a07a"; ctx.beginPath(); ctx.ellipse(W / 2, H * 0.42, W * 0.17, H * 0.17, 0, 0, 7); ctx.fill();
    ctx.fillStyle = ["#2a1c14", "#5a3a1e", "#8a8a8a"][Math.floor(r() * 3)];
    ctx.beginPath(); ctx.ellipse(W / 2, H * 0.33, W * 0.19, H * 0.11, 0, Math.PI, 0); ctx.fill();
    return;
  }
  if (kind === "map") {
    ctx.fillStyle = "#e6d5ad"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#c7b183";
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.ellipse(r() * W, r() * H, (0.1 + r() * 0.2) * W, (0.08 + r() * 0.15) * H, r() * 3, 0, 7); ctx.fill(); }
    ctx.strokeStyle = "#7a5a2e"; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(W * 0.1, H * 0.8); for (let i = 1; i < 5; i++) ctx.lineTo(W * (0.1 + i * 0.2), H * (0.2 + r() * 0.6)); ctx.stroke();
    ctx.setLineDash([]); ctx.strokeRect(6, 6, W - 12, H - 12);
    return;
  }
  // landscape / sunset: layered hills under a sky
  const sunset = kind === "sunset" || r() < 0.3;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  if (sunset) { sky.addColorStop(0, "#3a3550"); sky.addColorStop(0.55, "#d9895a"); sky.addColorStop(1, "#f0c27a"); }
  else { sky.addColorStop(0, "#7fa3b8"); sky.addColorStop(1, "#d8d2b8"); }
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  if (sunset) { ctx.fillStyle = "#ffe0a0"; ctx.beginPath(); ctx.arc(W * (0.3 + r() * 0.4), H * 0.55, Math.min(W, H) * 0.08, 0, 7); ctx.fill(); }
  const hills = sunset ? ["#6a4a52", "#4a3442", "#2c2230"] : ["#8fa07a", "#5f7a54", "#3b5238"];
  hills.forEach((c, i) => {
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, H);
    const base = H * (0.5 + i * 0.13);
    for (let x = 0; x <= W; x += W / 8) ctx.lineTo(x, base - Math.sin(x / W * 6 + r() * 6 + i) * H * 0.06 - r() * H * 0.04);
    ctx.lineTo(W, H); ctx.fill();
  });
}

function view(ctx, W, H, kind, seed) {
  const r = rng(seed);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  if (kind === "garden") { sky.addColorStop(0, "#9cc3dc"); sky.addColorStop(1, "#e3e2c8"); }
  else if (kind === "dusk") { sky.addColorStop(0, "#2a2448"); sky.addColorStop(0.6, "#a25a5a"); sky.addColorStop(1, "#e59a5c"); }
  else { sky.addColorStop(0, "#0d0c1f"); sky.addColorStop(0.7, "#2a1f3d"); sky.addColorStop(1, "#4a2f3a"); }
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  if (kind === "garden") {
    ctx.fillStyle = "#5b7d4a"; ctx.fillRect(0, H * 0.68, W, H);
    for (let i = 0; i < 7; i++) { ctx.fillStyle = ["#3f6a3a", "#4f7d44", "#35593a"][i % 3]; ctx.beginPath(); ctx.arc(r() * W, H * 0.66, H * (0.06 + r() * 0.1), 0, 7); ctx.fill(); }
    return;
  }
  if (kind === "night") { ctx.fillStyle = "#f3ead0"; for (let i = 0; i < 30; i++) ctx.fillRect(r() * W, r() * H * 0.45, 1.5, 1.5); ctx.beginPath(); ctx.arc(W * 0.78, H * 0.2, H * 0.05, 0, 7); ctx.fill(); }
  let x = -10;
  while (x < W) {
    const bw = W * (0.06 + r() * 0.08), bh = H * (0.25 + r() * 0.4);
    ctx.fillStyle = kind === "night" ? "#120e1e" : "#3a2a3a"; ctx.fillRect(x, H - bh, bw, bh);
    ctx.fillStyle = kind === "night" ? "#f2c46a" : "#f5d08a";
    for (let wy = H - bh + 8; wy < H - 6; wy += 10) for (let wx = x + 4; wx < x + bw - 5; wx += 8) if (r() < 0.28) ctx.fillRect(wx, wy, 3, 4);
    x += bw + 2;
  }
}
