// hub.js: the middle of ACE City. A 336 m square with:
//
//   * a round white plaza (96 m radius) with the Central Exchange on it: three stepped round glass floors
//     (white bands, cyan rings, like the malls' rotundas) under a 260 m spire: a solid white shaft with
//     glass slots and amber corner strips, three floating halos (the big one at the top), a glass lantern;
//   * a black ring road round the plaza with a glowing centre line, and four avenues from it straight out
//     to the four mall arms (each avenue ends at a mall's entrance rotunda);
//   * a Resource Exchange pavilion on each corner, beside the intake bays of the two arms that meet there;
//   * a square glass tower and a round one in each quadrant between the ring road and the edges;
//   * lamp posts along every road, alignment posts where each arm and district joins on.
//
// Coordinates: the hub's centre is (0, 0); it covers -H..H on x and y. The arms join on at y = H (north,
// arm "n"), x = H (east), y = -H (south) and x = -H (west); see city.js for which mall goes where.
'use strict';
const { Plan, C, T, H } = require('./kit');

const PLAZA = 9600;      // plaza radius
const ROAD0 = 9600, ROAD1 = 12800; // ring road between these radii
const AVE = 1600;        // half width of the avenues

function buildHub(arms) {
  const p = new Plan('ACE City 1 Hub');

  // ---- the deck: grid tiles outside the ring road; avenues black, everything else pavement -----------
  p.deck(-H, -H, H, H, (x, y) => {
    const r = Math.hypot(x, y);
    if (r < ROAD1 + T * 0.75) return null;                 // the round parts fill this
    if (Math.abs(x) < AVE || Math.abs(y) < AVE) return C.road; // the four avenues
    return C.pave;
  });
  p.ring(0, 0, ROAD1, ROAD1 + T, C.pave);                  // pavement ring to close the gap to the grid
  p.ring(0, 0, ROAD0, ROAD1, C.road);                      // ring road
  p.disc(0, 0, PLAZA, C.floor);                            // plaza

  // plaza pattern: four glass rays on the diagonals between the Exchange and the ring road, laid 3 cm
  // proud of the plaza floor (walkable, and they read as a pattern from the air)
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + Math.PI / 4;
    for (let rr = 6800; rr < PLAZA - 400; rr += T) p.glass(rr * Math.cos(a), rr * Math.sin(a), 3, a * 180 / Math.PI);
  }

  // ---- road markings: dashed glowing centre lines --------------------------------------------------
  const rc = (ROAD0 + ROAD1) / 2, nDash = Math.round(2 * Math.PI * rc / 1600); // a dash every 16 m
  for (let i = 0; i < nDash; i++) {
    const a = (i + 0.5) / nDash * Math.PI * 2;
    p.mark(rc * Math.cos(a), rc * Math.sin(a), a * 180 / Math.PI + 90);
  }
  for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    for (let s = ROAD1 + 800; s < H; s += 1600) p.mark(ux * s, uy * s, Math.atan2(uy, ux) * 180 / Math.PI);
    // lamps both sides of each avenue, every 24 m
    for (let s = ROAD1 + 1200; s < H; s += 2400) for (const side of [-1, 1]) {
      // perp = the avenue's left; a lamp stands just off the road and its panels light across it
      const perp = [-uy, ux], off = side * (AVE + 300);
      p.lamp(ux * s + perp[0] * off, uy * s + perp[1] * off, [-perp[0] * side, -perp[1] * side, 0]);
    }
  }
  // lamps round the outside of the ring road, every 32 m
  { const rl = ROAD1 + 300, n = Math.round(2 * Math.PI * rl / 3200);
    for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * Math.PI * 2; p.lamp(rl * Math.cos(a), rl * Math.sin(a), [-Math.cos(a), -Math.sin(a), 0]); } }

  // ---- Central Exchange: three stepped round glass floors ------------------------------------------
  const tiers = [5600, 4400, 3200];
  let z = 0;
  tiers.forEach((R, ti) => {
    const segs = Plan.arc(0, 0, R);
    for (let row = 0; row < 3; row++) {
      for (const g of segs) {
        // ground floor: open doorways facing the four avenues
        const facingAve = Math.min(...[0, 1, 2, 3].map(k => Math.abs(((g.phi - k * Math.PI / 2) + 3 * Math.PI) % (2 * Math.PI) - Math.PI)));
        if (ti === 0 && row < 2 && facingAve < 0.2) continue;
        p.wall(g.x, g.y, z + row * 400, g.n, row < 2);
        if (row === 2) p.strip(g.x + g.n[0] * 30, g.y + g.n[1] * 30, z + row * 400 + 150, g.n); // cyan ring
      }
    }
    z += 1200;
    // the floor on top: a terrace ring out to this tier's wall, the next tier stands on it
    p.disc(0, 0, R - 100, C.floor, { top: z, glass: ti === tiers.length - 1 });
  });
  // the exchange's name over each doorway
  for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]])
    p.label(ux * (tiers[0] + 60), uy * (tiers[0] + 60), 900, [ux, uy, 0], 'ACE CITY\r\nCENTRAL EXCHANGE');

  // ---- the spire ----------------------------------------------------------------------------------
  // A solid white shaft (the first version was a glass core between four pillar columns, and in game
  // only the columns showed: "bare frame columns"). 16 m square up to the middle halo, then 8 m square
  // to the top; white FICSIT walls with a glass slot every fourth row and amber strips up each corner.
  const SPIRE = 26000, base = z, STEP = 20000;
  const shaft = (half, z0, z1) => {
    const sides = [];
    for (let u = -half + T / 2; u < half; u += T)
      sides.push([u, -half, [0, -1, 0]], [u, half, [0, 1, 0]], [-half, u, [-1, 0, 0]], [half, u, [1, 0, 0]]);
    for (let zz = z0; zz < z1; zz += 400) {
      const glassRow = ((zz - z0) / 400) % 4 === 3;
      for (const [x, y, n] of sides) p.wall(x, y, zz, n, glassRow);
    }
    // amber strips up the four corners, one every 8 m, facing out diagonally
    for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const d = [cx * Math.SQRT1_2, cy * Math.SQRT1_2, 0];
      for (let zz = z0 + 200; zz < z1; zz += 800) p.strip(cx * (half + 30), cy * (half + 30), zz, d, C.amber);
    }
    p.disc(0, 0, half, C.floor, { top: z1 }); // a lid where it steps in
  };
  shaft(800, base, STEP);
  shaft(400, STEP, SPIRE);
  // halos: small, middle, and the big one at the top (like the reference picture)
  p.halo(0, 0, 14400, 2400);
  p.halo(0, 0, 20000, 3600);
  p.halo(0, 0, SPIRE - 1600, 6400);
  p.halo(0, 0, SPIRE - 2400, 4800, C.amber, false);
  // the tip: a short glass lantern with a beacon ring of cyan on top
  for (let zz = SPIRE; zz < SPIRE + 1600; zz += 400)
    for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) p.wall(n[0] * 400, n[1] * 400, zz, n, zz < SPIRE + 1200);
  p.glass(0, 0, SPIRE + 1600);
  for (const d of [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]]) p.strip(d[0] * 430, d[1] * 430, SPIRE + 1400, d);

  // ---- Resource Exchange pavilions on the corners (beside the arms' intake bays) --------------------
  // a 16 m glass cube: white walls on the corners, glass between, glass roof, cyan line round the top
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const cx = sx * (H - 1200), cy = sy * (H - 1200);
    for (const n of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const t of [-400, 400]) {
      const x = cx + n[0] * 800 - n[1] * t, y = cy + n[1] * 800 + n[0] * t;
      for (let zz = 0; zz < 1200; zz += 400) {
        // ground row: one doorway per side; top row: white band
        if (zz === 0 && t === 400) continue;
        p.wall(x, y, zz, [n[0], n[1], 0], zz < 800);
      }
      p.strip(x + n[0] * 30, y + n[1] * 30, 1000, [n[0], n[1], 0]);
    }
    for (const dx of [-400, 400]) for (const dy of [-400, 400]) p.glass(cx + dx, cy + dy, 1200);
    const which = arms.filter(a => a.corner.some(([ax, ay]) => ax === sx && ay === sy)).map(a => a.title).join(' + ');
    for (const f of [[sx, 0, 0], [0, sy, 0]]) p.label(cx + f[0] * 830, cy + f[1] * 830, 1400, f, 'RESOURCE EXCHANGE\r\n' + which);
  }

  // ---- curved glass halls on white stilts over the ring road, one per quarter (between the avenues) ----
  // (Jan 2: the person's reference of a white curved factory raised on stilts with a glass roof)
  for (let k = 0; k < 4; k++) {
    const gap = Math.asin((AVE + T) / ROAD0);                 // keep clear of the avenue crossings
    p.hall(0, 0, ROAD0 + 400, ROAD1 - 400, k * Math.PI / 2 + gap, (k + 1) * Math.PI / 2 - gap, { z: 1600, rows: 2 });
  }

  // ---- towers in the four hub quadrants, between the ring road and the edges (the skyline starts here) -
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    p.tower({ x: sx * 14000, y: sy * 6000, w: 1600, d: 2400, rows: 14, band: 2 });
    p.tower({ x: sx * 6000, y: sy * 14000, r: 1000, rows: 18, band: 3, accent: C.amber });
  }

  // ---- alignment posts: where each arm / district joins the hub --------------------------------------
  for (const a of arms) for (const [ax, ay] of a.corner) {
    const x = ax * H, y = ay * H, f = a.dir;
    p.align(x - f[0] * 200, y - f[1] * 200, a.title + ' ARM\r\nLINE UP HERE', f);
  }
  return p;
}

module.exports = { buildHub, PLAZA, ROAD1 };
