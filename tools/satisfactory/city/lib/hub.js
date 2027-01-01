// hub.js: the middle of ACE City. A 336 m square with:
//
//   * a round white plaza (96 m radius) with the Central Exchange on it: three stepped round glass floors
//     (white bands, cyan rings, like the malls' rotundas) under a 260 m spire: four white columns with amber
//     strips round a glass core, three floating halos (the big one at the top), a beacon at the tip;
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
  p.disc(0, 0, PLAZA, C.white);                            // plaza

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
    p.disc(0, 0, R - 100, C.white, { top: z, glass: ti === tiers.length - 1 });
  });
  // the exchange's name over each doorway
  for (const [ux, uy] of [[1, 0], [0, 1], [-1, 0], [0, -1]])
    p.label(ux * (tiers[0] + 60), uy * (tiers[0] + 60), 900, [ux, uy, 0], 'ACE CITY\r\nCENTRAL EXCHANGE');

  // ---- the spire ----------------------------------------------------------------------------------
  const SPIRE = 26000, base = z;
  // glass core (8 m square) up to the top halo
  for (let zz = base; zz < SPIRE - 2400; zz += 400)
    for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) p.wall(n[0] * 400, n[1] * 400, zz, n, (zz / 400) % 6 !== 5);
  // four white columns at the corners with amber strips every 8 m, facing out diagonally
  for (const [cx, cy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = cx * 900, py = cy * 900, d = [cx * Math.SQRT1_2, cy * Math.SQRT1_2, 0];
    for (let zz = base; zz < SPIRE; zz += 400) p.add('Build_PillarMiddle_Concrete_C', { at: [px, py, zz], paint: { primary: C.white, secondary: C.amber } });
    for (let zz = base + 400; zz < SPIRE; zz += 800) p.strip(px + d[0] * 140, py + d[1] * 140, zz, d, C.amber);
  }
  // halos: small, middle, and the big one at the top (like the reference picture)
  p.halo(0, 0, 14400, 2400);
  p.halo(0, 0, 20000, 3600);
  p.halo(0, 0, SPIRE - 1600, 6400);
  p.halo(0, 0, SPIRE - 2400, 4800, C.amber, false);
  // the tip: a thin column and a beacon
  for (let zz = SPIRE; zz < SPIRE + 4000; zz += 400) p.add('Build_PillarMiddle_Concrete_C', { at: [0, 0, zz], paint: { primary: C.white, secondary: C.cyan } });
  for (const d of [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]]) p.strip(d[0] * 140, d[1] * 140, SPIRE + 3800, d);

  // ---- Resource Exchange pavilions on the corners (beside the arms' intake bays) --------------------
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    const cx = sx * (H - 1200), cy = sy * (H - 1200);
    // four pillars, 12 m tall, and a glass roof over 16 m x 16 m
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) for (let zz = 0; zz < 1200; zz += 400)
      p.add('Build_PillarMiddle_Concrete_C', { at: [cx + dx * 700, cy + dy * 700, zz], paint: paint2() });
    for (const dx of [-400, 400]) for (const dy of [-400, 400]) p.glass(cx + dx, cy + dy, 1250);
    // cyan outline round the roof edge: two panels per side
    for (const n of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const t of [-400, 400])
      p.strip(cx + n[0] * 830 - n[1] * t, cy + n[1] * 830 + n[0] * t, 1150, [n[0], n[1], 0]);
    const which = arms.filter(a => a.corner.some(([ax, ay]) => ax === sx && ay === sy)).map(a => a.title).join(' + ');
    for (const f of [[sx, 0, 0], [0, sy, 0]]) p.label(cx + f[0] * 820, cy + f[1] * 820, 1000, f, 'RESOURCE EXCHANGE\r\n' + which);
  }

  // ---- towers in the four hub quadrants, between the ring road and the edges (the skyline starts here) -
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    p.tower({ x: sx * 14000, y: sy * 6000, w: 1600, d: 2400, rows: 14, band: 3 });
    p.tower({ x: sx * 6000, y: sy * 14000, r: 1000, rows: 18, band: 3, accent: C.amber });
  }

  // ---- alignment posts: where each arm / district joins the hub --------------------------------------
  for (const a of arms) for (const [ax, ay] of a.corner) {
    const x = ax * H, y = ay * H, f = a.dir;
    p.align(x - f[0] * 200, y - f[1] * 200, a.title + ' ARM\r\nLINE UP HERE', f);
  }
  return p;
}

function paint2() { return { primary: C.white, secondary: C.cyan }; }

module.exports = { buildHub, PLAZA, ROAD1 };
