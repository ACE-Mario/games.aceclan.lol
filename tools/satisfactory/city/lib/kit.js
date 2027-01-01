// kit.js: the building bits every part of ACE City uses (deck tiles, glowing strips, flat road markings,
// lamp posts, round walls, glass towers, alignment markers).
//
// It sits on top of the mall generator (../../mall/lib): the same blueprint writer (sbp.js), the same sign
// maker (arch.js) and the same belt/lift pieces (parts.js), so the city and the malls come out of one
// toolbox and look like one place.
//
// Only pieces the Tier 1-2 mall already uses are used here (polished concrete 8x1 foundations, glass
// foundations, concrete walls, thin full-frame windows, concrete pillars, medium signs, Mk4+ belts and
// lifts). A blueprint lists every build recipe inside it and the game refuses it until all are unlocked,
// so anything that can place the mall can place the city.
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

// ---- paint (linear colours, the way the game's colour picker stores them) -------------------------
const C = {
  white: [0.86, 0.88, 0.9],      // the malls' white
  pave: [0.42, 0.44, 0.47],      // pavements and plazas: light grey
  pad: [0.7, 0.72, 0.75],        // where a mall stands: paler, so the plot reads from the air
  road: [0.018, 0.02, 0.024],    // roads: near black
  lawn: [0.05, 0.16, 0.07],      // parks
  cyan: [0.0464, 1, 0.952],      // the light strips (same cyan as the malls)
  amber: [1, 0.42, 0.04],        // the spire's accent (the gold lines in the reference picture)
  warm: [1, 0.85, 0.6],          // lamp light
  dark: [0.01, 0.012, 0.015],    // sign backgrounds
};
const paint = c => ({ primary: c, secondary: C.cyan });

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
  tile(x, y, color, { top = 0, yaw = 0, cls = 'Build_Foundation_ConcretePolished_8x1_C' } = {}) {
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
   * Lamp post: two concrete pillars (8 m) with two warm glowing panels on top, back to back, lighting
   * across the road (`across` = unit vector pointing over the road). No power needed: signs glow.
   */
  lamp(x, y, across, color = C.warm) {
    for (const z of [0, 400]) this.add('Build_PillarMiddle_Concrete_C', { at: [x, y, z], paint: paint(C.white) });
    this.strip(x + across[0] * 110, y + across[1] * 110, 750, across, color);
    this.strip(x - across[0] * 110, y - across[1] * 110, 750, [-across[0], -across[1], 0], color);
  }

  // ---- walls and buildings --------------------------------------------------------------------------
  /** A straight wall piece (8 m wide, 4 m tall) whose face looks along `normal`, base at z. */
  wall(x, y, z, normal, glassy, color = C.white) {
    const yaw = Math.atan2(normal[1], normal[0]) * 180 / Math.PI; // a wall at yaw 0 runs along y (faces x)
    return this.add(glassy ? 'Build_Wall_Window_Thin_8x4_01_C' : 'Build_Wall_Concrete_8x4_C', { at: [x, y, z], yaw, paint: paint(color) });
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
   * A glass tower. Square (w x d, centred on x, y) or round (radius r). rows = 4 m storeys.
   * Every `band` rows there's a white concrete band with a cyan strip on it; a floor inside every
   * 4 storeys (so the glass isn't an empty box); a glass roof; optional halo ring on top.
   */
  tower({ x, y, w = 2400, d = 2400, r = 0, rows = 20, band = 3, halo = false, accent = C.cyan, yaw = 0 }) {
    const top = rows * 400;
    // the outline pieces: [x, y, normal] for each 8 m wall position round the tower
    let rim;
    if (r) rim = Plan.arc(x, y, r).map(p => [p.x, p.y, p.n]);
    else {
      rim = [];
      for (let u = -w / 2 + T / 2; u < w / 2; u += T) { rim.push([x + u, y - d / 2, [0, -1, 0]]); rim.push([x + u, y + d / 2, [0, 1, 0]]); }
      for (let v = -d / 2 + T / 2; v < d / 2; v += T) { rim.push([x - w / 2, y + v, [-1, 0, 0]]); rim.push([x + w / 2, y + v, [1, 0, 0]]); }
    }
    for (let row = 0; row < rows; row++) {
      const z = row * 400;
      const solid = row % band === band - 1 || row === rows - 1; // white band (and a white parapet at the top)
      rim.forEach(([px, py, n], i) => {
        // ground floor: leave one opening each side so you can walk in
        if (row === 0 && i % 4 === 1) return;
        this.wall(px, py, z, n, !solid);
        // glowing strip along every other band, a panel on every other wall piece, a little proud of the
        // wall (each panel is a sign costing 5 quartz, so the strips are dashed to keep the city affordable)
        if (solid && row % (band * 2) === band * 2 - 1 && i % 2 === 0) this.strip(px + n[0] * 30, py + n[1] * 30, z + 150, n, accent);
      });
      // a floor inside every 8 storeys (so the glass isn't an empty box) and the glass roof
      if (row % 8 === 7 || row === rows - 1) {
        const fz = z + 400;
        if (r) this.disc(x, y, Math.max(T, r - 100), C.white, { top: fz, glass: row === rows - 1 });
        else for (let u = -w / 2 + T / 2; u < w / 2; u += T) for (let v = -d / 2 + T / 2; v < d / 2; v += T) {
          if (row === rows - 1) this.glass(x + u, y + v, fz); else this.tile(x + u, y + v, C.white, { top: fz });
        }
      }
    }
    if (halo) this.halo(x, y, top + 800, Math.max(r || Math.max(w, d) / 2, 1600) + 800, accent);
    return top;
  }

  /** A floating halo: a ring of glowing panels facing out, with a thin glass walkway ring inside it. */
  halo(cx, cy, z, R, color = C.cyan, walk = true) {
    if (walk) this.ring(cx, cy, R - T, R, C.white, { top: z + 50, glass: true });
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
   * Alignment marker where two city blueprints meet: a white post with an arrow sign facing each way.
   * Place the next piece so its matching marker stands on the same spot.
   */
  align(x, y, text, facing) {
    for (const z of [0, 400, 800]) this.add('Build_PillarMiddle_Concrete_C', { at: [x, y, z], paint: paint(C.white) });
    this.label(x + facing[0] * 110, y + facing[1] * 110, 1000, facing, text, { fg: C.dark, bg: C.cyan });
    this.label(x - facing[0] * 110, y - facing[1] * 110, 1000, [-facing[0], -facing[1], 0], text, { fg: C.dark, bg: C.cyan });
  }

  /** Write the .sbp/.sbpcfg pair. */
  write(dir, description) {
    return this.bp.write(dir, this.name, { description, color: { r: 0.05, g: 1, b: 0.95, a: 1 }, iconID: 782 });
  }
}

module.exports = { Plan, C, T, H, LD, V };
