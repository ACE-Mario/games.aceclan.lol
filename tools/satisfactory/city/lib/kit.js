// kit.js: the building bits every part of ACE City uses (deck tiles, glowing strips, flat road markings,
// lamp posts, round walls, glass towers, alignment markers).
//
// It sits on top of the mall generator (../../mall/lib): the same blueprint writer (sbp.js), the same sign
// maker (arch.js) and the same belt/lift pieces (parts.js), so the city and the malls come out of one
// toolbox and look like one place.
//
// Pieces: polished concrete 8x1 foundations, glass foundations, FICSIT walls (they take white paint;
// concrete walls stay grey whatever colour they get), thin full-frame windows, concrete pillars under
// the skyways, street lights, medium signs, Mk4+ belts and lifts. A blueprint lists every build recipe
// inside it and the game refuses it until all are unlocked; all of these were unlocked in "Losers Inc"
// on Jan 1 2027 (the street light is in the person's own "Steet Straight" blueprint).
//
// Paint: exact custom colours (see C below and mall/lib/sbp.js customization()); roads and lawns use the
// world's swatch slots. Sign colours are real colours too.
//
// Units: centimetres, x forward, y right, z up (Unreal). 800 cm = one foundation. Deck top is z = 0.
'use strict';
const path = require('path');
const MALL = path.join(__dirname, '..', '..', 'mall', 'lib');
const { Blueprint } = require(path.join(MALL, 'sbp'));
const { sign } = require(path.join(MALL, 'arch'));
const { Parts, V } = require(path.join(MALL, 'parts'));
const G = require(path.join(MALL, 'geo'));

const T = 800;                 // one foundation / wall width
const H = 16800;               // half size of the hub square (42 foundations across)
const LD = 35200;              // side of a skyline district square (44 foundations)

// ---- paint ---------------------------------------------------------------------------------------
// Pieces: swatch slots of the world it's placed in (names from mall/lib/sbp.js SLOT, or a swatch name).
// Signs: real linear colours (cyan, amber, warm, dark).
// Jan 2 (second rework): exact custom colours, in the style of the person's reference blueprint "Mega
// Warehouse Facility": glossy black (linear -20) with orange trim as the secondary colour, clean bright
// white (above 1) for the curved halls, dark floors, and cyan / amber light strips. ACE Stats 1.8.2
// spawns these exactly (cp / cs / fin on each piece). Roads and lawns keep their world slots.
const ORANGE = [0.956, 0.304, 0.067];   // the reference's trim orange
const C = {
  white: { custom: [4, 4, 4] },                       // curved halls, stilts, trims: bright clean white
  steel: { custom: [-20, -20, -20], custom2: ORANGE }, // tower cladding: glossy black, orange trim lines
  black: { custom: [-20, -20, -20] },                  // all-black pieces (crowns, frames)
  floor: { custom: [0.05, 0.05, 0.055] },              // plazas and tower floors: near-black polished
  pave: { custom: [0.18, 0.18, 0.19] },                // pavements: mid grey
  pad: { custom: [4, 4, 4] },                          // where a mall stands: white, so the plot reads from the air
  road: 'road',                  // roads: black asphalt (world slot)
  lawn: 'lawn',                  // parks: olive green (world slot)
  cyan: [0.0464, 1, 0.952],      // light strips (same cyan as the malls)
  amber: [1, 0.55, 0.05],        // the towers' light strips (yellow-amber, like the reference)
  purple: [0.55, 0.15, 1],       // crown light panels
  warm: [1, 0.85, 0.6],          // lamp light
  dark: [0.01, 0.012, 0.015],    // sign backgrounds
};
// a custom colour object goes through as it is; a slot name becomes { slot }
const paint = (c) => (c && typeof c === 'object' && !Array.isArray(c) ? c : { slot: c });

// quaternion for "turn about x by 90 degrees": stands a sign's face (local +y) straight up (+z)
const FLAT = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };

/** One city blueprint: the writer plus a piece counter and the belt/lift helper. */
class Plan {
  constructor(name, tiers) {
    this.name = name;
    this.bp = new Blueprint();
    this.parts = new Parts(this.bp, tiers || { belt: 4, lift: 4, pipe: 2 });
    this.count = {};
  }
  add(cls, o) { this.count[cls] = (this.count[cls] || 0) + 1; return this.bp.add(cls, o); }

  // ---- floors -------------------------------------------------------------------------------------
  /** A deck tile (8x1 polished concrete, top at z = top) centred at x, y, turned yaw degrees. */
  tile(x, y, color, { top = 0, yaw = 0, cls } = {}) {
    // asphalt for roads; FICSIT foundations (they take slot paint cleanly) for everything else
    cls = cls || (color === C.road ? 'Build_Foundation_Asphalt_8x1_C' : 'Build_Foundation_8x1_01_C');
    return this.add(cls, { at: [x, y, top - 50], yaw, paint: paint(color) });
  }
  /** Glass floor tile (8x1), top at z = top. */
  glass(x, y, top, yaw = 0) { return this.add('Build_FoundationGlass_01_C', { at: [x, y, top - 50], yaw, paint: paint(C.white) }); }

  /**
   * Fill a rectangle of the 8 m grid. colorAt(x, y) returns a colour for the tile centred there, or null
   * to leave it empty (something round goes there, or a neighbouring blueprint owns it).
   */
  deck(x0, y0, x1, y1, colorAt, top = 0) {
    for (let x = x0 + T / 2; x < x1; x += T) for (let y = y0 + T / 2; y < y1; y += T) {
      const c = colorAt(x, y);
      if (c) this.tile(x, y, c, { top });
    }
  }

  /**
   * A round band of floor between radii r0 and r1 around (cx, cy): rings of turned tiles, 8 m apart.
   * Neighbouring tiles overlap a little on the inside of each ring; they are the same colour and height,
   * so it doesn't show. Rings sit 5 cm under the grid deck so the two never fight where they meet.
   */
  ring(cx, cy, r0, r1, color, { top = 0, glass = false, a0 = 0, a1 = Math.PI * 2 } = {}) {
    for (let rc = r0 + T / 2; rc - T / 2 < r1 - 1; rc += T) {
      const n = Math.max(3, Math.ceil((a1 - a0) * (rc + T / 2) / T));
      for (let i = 0; i < n; i++) {
        const phi = a0 + (i + 0.5) * (a1 - a0) / n;
        const x = cx + rc * Math.cos(phi), y = cy + rc * Math.sin(phi), yaw = phi * 180 / Math.PI;
        if (glass) this.glass(x, y, top - 5, yaw); else this.tile(x, y, color, { top: top - 5, yaw });
      }
    }
  }

  /** A solid round floor of radius r: grid tiles inside, plus turned tiles round the edge. */
  disc(cx, cy, r, color, { top = 0, glass = false } = {}) {
    for (let x = Math.floor((cx - r) / T) * T + T / 2; x < cx + r; x += T)
      for (let y = Math.floor((cy - r) / T) * T + T / 2; y < cy + r; y += T)
        if (Math.hypot(x - cx, y - cy) <= r - T * 0.75) { if (glass) this.glass(x, y, top); else this.tile(x, y, color, { top }); }
    this.ring(cx, cy, Math.max(0, r - T), r, color, { top, glass });
  }

  // ---- light ----------------------------------------------------------------------------------------
  /** A glowing strip: a Medium sign (2 m x 1 m) in one colour, face pointing along `facing`. */
  strip(x, y, z, facing, color = C.cyan) {
    this.count.sign = (this.count.sign || 0) + 1;
    return sign(this.bp, { at: [x, y, z], facing, fg: color, bg: color });
  }
  /** A glowing road marking: a sign lying flat on the deck, long side along yaw (degrees). */
  mark(x, y, yaw, color = C.cyan, top = 0) {
    this.count.sign = (this.count.sign || 0) + 1;
    const h = sign(this.bp, { at: [x, y, top + 3], facing: [1, 0, 0], fg: color, bg: color });
    // sign() faced it along +x; lay it down: first stand the face up, then turn it to run along yaw
    h.t.rotation = G.qmul(G.yawQ(yaw), FLAT);
    return h;
  }
  /** A sign with words on it, standing at (x, y, z), face towards `facing`. */
  label(x, y, z, facing, text, { icon = -1, fg = C.cyan, bg = C.dark } = {}) {
    this.count.sign = (this.count.sign || 0) + 1;
    return sign(this.bp, { at: [x, y, z], facing, text, icon, fg, bg });
  }

  /**
   * Lamp post: a real Street Light, turned so its head leans over the road (`across` = unit vector
   * pointing over the road). It lights once a power line reaches it (hook one pole per street; lights
   * pass no power on). The first version stacked two Big Concrete Pillars here, which are 4 m blocks:
   * in game they were the "random blocks" on the plaza.
   */
  lamp(x, y, across) {
    const yaw = Math.atan2(across[1], across[0]) * 180 / Math.PI;
    return this.add('Build_StreetLight_C', { at: [x, y, 0], yaw, paint: paint(C.white) });
  }

  // ---- walls and buildings --------------------------------------------------------------------------
  /** A straight wall piece (8 m wide, 4 m tall) whose face looks along `normal`, base at z. */
  wall(x, y, z, normal, glassy, color = C.white) {
    const yaw = Math.atan2(normal[1], normal[0]) * 180 / Math.PI; // a wall at yaw 0 runs along y (faces x)
    // glassy: true = full-height thin glass; 'grid' = a steel wall with a window grid; false = solid
    const cls = glassy === 'grid' ? 'Build_SteelWall_8x4_Window_01_C' : glassy === 'grid2' ? 'Build_SteelWall_8x4_Window_03_C'
      : glassy ? 'Build_Wall_Window_Thin_8x4_01_C' : (color === C.steel ? 'Build_SteelWall_8x4_C' : 'Build_Wall_8x4_01_C');
    return this.add(cls, { at: [x, y, z], yaw, paint: paint(color) });
  }

  /**
   * Points for round walls: 8 m pieces edge to edge on a circle (chord = 8 m, so the radius is nudged to
   * fit a whole number). Same maths as the malls' arc() in mall/lib/arch.js.
   */
  static arc(cx, cy, R, a0 = 0, a1 = Math.PI * 2) {
    const n = Math.max(1, Math.ceil((a1 - a0) / (2 * Math.asin(Math.min(1, (T / 2) / R)))));
    const d = (a1 - a0) / n, apo = (T / 2) / Math.tan(d / 2);
    const out = [];
    for (let i = 0; i < n; i++) { const phi = a0 + (i + 0.5) * d; out.push({ x: cx + apo * Math.cos(phi), y: cy + apo * Math.sin(phi), phi, apo, n: [Math.cos(phi), Math.sin(phi), 0] }); }
    return out;
  }

  /**
   * A tower in the person's Jan 2 reference style: dark FICSIT steel cladding with window grids, a lit
   * amber strip along every floor line, a glass lift shaft up one face, a two-step boxy crown with purple
   * light panels, and a FICSIT sign near the top. Square (w x d, centred on x, y) or round (radius r);
   * one row = one 4 m storey.
   * (The first version alternated white FICSIT walls and glass: in game that read as brown/cream stripes.)
   */
  tower({ x, y, w = 2400, d = 2400, r = 0, rows = 20, halo = false, accent = C.amber, name = 'FICSIT' }) {
    rows = Math.max(4, rows);
    const crown = rows >= 10 ? 2 : 0;          // the top storeys step in
    const body = rows - crown;
    const outline = (ww, dd, rr) => {
      if (rr) return Plan.arc(x, y, rr).map(p => [p.x, p.y, p.n]);
      const rim = [];
      for (let u = -ww / 2 + T / 2; u < ww / 2; u += T) { rim.push([x + u, y - dd / 2, [0, -1, 0]]); rim.push([x + u, y + dd / 2, [0, 1, 0]]); }
      for (let v = -dd / 2 + T / 2; v < dd / 2; v += T) { rim.push([x - ww / 2, y + v, [-1, 0, 0]]); rim.push([x + ww / 2, y + v, [1, 0, 0]]); }
      return rim;
    };
    const floorAt = (ww, dd, rr, fz, glassy) => {
      if (rr) this.disc(x, y, Math.max(T, rr - 100), C.floor, { top: fz, glass: glassy });
      else for (let u = -ww / 2 + T / 2; u < ww / 2; u += T) for (let v = -dd / 2 + T / 2; v < dd / 2; v += T) {
        if (glassy) this.glass(x + u, y + v, fz); else this.tile(x + u, y + v, C.floor, { top: fz });
      }
    };
    // the lift shaft sits on the +x face (square towers at least 24 m wide), centred
    const shaft = !r && w >= 2400 && rows >= 8;
    const rim = outline(w, d, r);
    for (let row = 0; row < body; row++) {
      const z = row * 400;
      rim.forEach(([px, py, n], i) => {
        if (shaft && n[0] === 1 && Math.abs(py - y) < T) return;         // the shaft replaces this piece
        if (row === 0) { if (i % 4 !== 1) this.wall(px, py, z, n, true, C.steel); return; } // glass lobby, doorways
        this.wall(px, py, z, n, row % 3 === 0 ? 'grid2' : 'grid', C.steel);
        // a lit strip along the floor line of every storey (a sign panel every 4 m, just proud of the wall)
        // (every other storey: each panel is a sign, and signs are full actors, so thousands would lag)
        if (row % 2 === 1) this.strip(px + n[0] * 30, py + n[1] * 30, z + 30, n, accent);
      });
      if (row > 0 && row % 2 === 0) floorAt(w, d, r, z, false);
      // the glass lift shaft: an 8 m glass box standing 8 m proud of the +x face
      if (shaft) {
        const sx = x + w / 2;
        this.wall(sx + T, y, z, [1, 0, 0], true, C.steel);
        this.wall(sx + T / 2, y - T / 2, z, [0, -1, 0], true, C.steel);
        this.wall(sx + T / 2, y + T / 2, z, [0, 1, 0], true, C.steel);
        if (row % 2 === 0) this.glass(sx + T / 2, y, z);
      }
    }
    // the crown: two storeys stepped 8 m in on each side, purple panels, glass roof
    const cw = Math.max(T * 2, w - 2 * T), cd = Math.max(T * 2, d - 2 * T), cr = r ? Math.max(T, r - T) : 0;
    floorAt(w, d, r, body * 400, false);                              // the terrace round the crown
    if (crown) {
      const crim = outline(cw, cd, cr);
      for (let k = 0; k < crown; k++) {
        const z = (body + k) * 400;
        crim.forEach(([px, py, n], i) => {
          this.wall(px, py, z, n, k === 0 ? 'grid' : false, C.steel);
          if (i % 2 === 0) this.strip(px + n[0] * 30, py + n[1] * 30, z + 200, n, k === 0 ? C.purple : accent);
        });
      }
      floorAt(cw, cd, cr, rows * 400, true);
    }
    // a FICSIT sign near the top of the -x face (or the front of a round tower)
    const topZ = (body - 2) * 400 + 200;
    if (rows >= 12) this.label(x - (r || w / 2) - 30, y, topZ, [-1, 0, 0], name, { fg: C.amber, bg: C.dark });
    if (halo) this.halo(x, y, rows * 400 + 800, Math.max(r || Math.max(w, d) / 2, 1600) + 800, accent);
    return rows * 400;
  }

  /**
   * A curved hall raised on white stilts (the person's reference: a white S-shaped factory on stilts with a
   * glass roof). A band of floor between radii R0 and R1 round (cx, cy), from angle a0 to a1, at height z;
   * glass walls (rows 4 m rows) with a white band on top on both curved sides, white end walls, a glass
   * roof, a cyan line round the roof edge, and white concrete stilts every ~16 m down both sides.
   */
  hall(cx, cy, R0, R1, a0, a1, { z = 1200, rows = 2 } = {}) {
    this.ring(cx, cy, R0, R1, C.white, { top: z, a0, a1 });
    const top = z + rows * 400 + 400;
    this.ring(cx, cy, R0, R1, C.white, { top, glass: true, a0, a1 });
    for (const [R, out] of [[R1, 1], [R0, -1]]) {
      const segs = Plan.arc(cx, cy, R, a0, a1);
      segs.forEach((g, i) => {
        const n = [g.n[0] * out, g.n[1] * out, 0];
        for (let row = 0; row <= rows; row++) this.wall(g.x, g.y, z + row * 400, n, row < rows, C.white);
        if (i % 2 === 0) this.strip(g.x + n[0] * 30, g.y + n[1] * 30, top - 60, n, C.cyan);
        // stilts: a column of big concrete pillars (4 m each) from the ground to the floor, every other piece
        if (i % 2 === 0) for (let zz = 0; zz < z - 100; zz += 400)
          this.add('Build_PillarMiddle_Concrete_C', { at: [g.x - g.n[0] * 200 * out, g.y - g.n[1] * 200 * out, zz], paint: paint(C.white) });
      });
    }
    // end walls, closing each end of the band
    for (const a of [a0, a1]) {
      const u = [Math.cos(a), Math.sin(a)], n = a === a0 ? [Math.sin(a), -Math.cos(a), 0] : [-Math.sin(a), Math.cos(a), 0];
      for (let rr = R0 + T / 2; rr < R1; rr += T) for (let row = 0; row <= rows; row++)
        this.wall(cx + u[0] * rr, cy + u[1] * rr, z + row * 400, n, row > 0 && row < rows, C.white);
    }
    return top;
  }

  /** A floating halo: a ring of glowing panels facing out, with a thin glass walkway ring inside it. */
  halo(cx, cy, z, R, color = C.amber, walk = true) {
    if (walk) this.ring(cx, cy, R - T, R, C.floor, { top: z + 50, glass: true });
    const n = Math.ceil(2 * Math.PI * R / 600); // a panel every 6 m
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      this.strip(cx + (R + 30) * c, cy + (R + 30) * s, z - 50, [c, s, 0], color);
    }
  }

  /** Cyan strips along a straight deck edge from (x0, y0) to (x1, y1), facing `out`, one per 16 m. */
  rim(x0, y0, x1, y1, out, color = C.cyan) {
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(L / (2 * T)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      this.strip(x0 + (x1 - x0) * t + out[0] * 30, y0 + (y1 - y0) * t + out[1] * 30, -60, out, color);
    }
  }

  /**
   * Alignment marker where two city blueprints meet: a street light with a cyan sign facing each way
   * and a cyan cross on the deck. Place the next piece so its matching marker stands on the same spot.
   */
  align(x, y, text, facing) {
    this.lamp(x, y, facing);
    this.mark(x, y, 0); this.mark(x, y, 90);
    this.label(x + facing[0] * 40, y + facing[1] * 40, 300, facing, text, { fg: C.dark, bg: C.cyan });
    this.label(x - facing[0] * 40, y - facing[1] * 40, 300, [-facing[0], -facing[1], 0], text, { fg: C.dark, bg: C.cyan });
  }

  /** Write the .sbp/.sbpcfg pair. */
  write(dir, description) {
    return this.bp.write(dir, this.name, { description, color: { r: 0.05, g: 1, b: 0.95, a: 1 }, iconID: 782 });
  }
}

module.exports = { Plan, C, T, H, LD, V };
