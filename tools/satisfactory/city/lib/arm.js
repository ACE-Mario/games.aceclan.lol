// arm.js: one mall's plot. A 336 m wide strip running out from one side of the hub, with:
//
//   * the mall's outline drawn on a pale pad in glowing dashes (entrance rotunda at the hub end, the
//     straight street, the round far end), so you can see exactly where the mall blueprint goes;
//   * an avenue from the hub's ring road straight up to the mall's entrance, with lamps;
//   * the resource routing: an intake bay at each inner corner (right next to the hub's Resource Exchange
//     pavilion). Each raw resource the mall takes gets its own signed belt end there. From the intake the
//     belt climbs a lift onto a glass skyway 9 m up along the side of the plot, runs out to level with
//     the mall's plug-in for it, drops down, and runs in under the mall's overhang to end 3 m from the
//     mall's own plug-in stub, pointing straight at it (a glowing amber mark + sign: "join to mall"). Once
//     the mall is placed, drag one short belt between the two ends.
//   * Fluids (water, crude oil, nitrogen) aren't piped in: each fluid plug-in gets a sign on the plot
//     saying where it is and how high up, because pipes want pumps and their own planning.
//
// Coordinates: the MALL's own (the mall blueprint's origin is (0, 0), its street runs along +y, the
// entrance rotunda at -y faces the hub). The hub's centre is at (0, -D). Belt ends sit 1 m above the
// deck, like every belt end in the malls.
'use strict';
const { Plan, C, T, H, LD, V } = require('./kit');

const FLUIDS = new Set(['Water', 'Crude Oil', 'Nitrogen Gas']);
const AVE = 1600;
const LANE0 = 14700, LANE_GAP = 200;   // skyway lanes: first lane |x|, then 2 m apart outwards
const SKY = 1000;                      // skyway belt height (deck top at 900)
const ICON = { 'Iron Ore': 193, 'Copper Ore': 198, Limestone: 204, Coal: 205, 'Raw Quartz': 206, 'Caterium Ore': 200, Bauxite: 199, 'Crude Oil': 202 };
const up8 = v => Math.ceil(v / T) * T;

/** How far the mall's origin is from the hub centre, and where the plot ends, for one footprint. */
function armSize(fp) {
  const rot = fp.rotunda, st = fp.street;
  const D = up8(H + 2400 + (rot.r - rot.cy));                  // 24 m of plaza in front of the rotunda
  const yEnd = up8(Math.max(st.y1 + st.halfWidth, fp.tower.y + 1600) + 3200);
  return { D, yIn: H - D, yEnd };
}

/** Belt Mk for a rate: Mk4 up to 480/min (what the person has now), Mk5/Mk6 only where a line needs it. */
const beltMk = rate => rate <= 480 ? 4 : rate <= 780 ? 5 : 6;

/**
 * arm = { title, tier, variant, fp (footprint from the mall thread), plugs: [{name, x, y, z, rate}] }
 */
function buildArm(arm) {
  const { fp, plugs } = arm;
  const { D, yIn, yEnd } = armSize(fp);
  const rot = fp.rotunda, st = fp.street, hw = st.halfWidth;
  const p = new Plan(`ACE City ${arm.num} ${arm.title} arm (${arm.variant === 'alt' ? 'alts' : 'std'})`);
  const inPad = (x, y) => Math.hypot(x - rot.cx, y - rot.cy) < rot.r + 400 || (y >= st.y0 && y <= st.y1 && Math.abs(x) < hw + 400) || (y > st.y1 && Math.hypot(x, y - st.y1) < hw + 400);

  // ---- deck --------------------------------------------------------------------------------------
  const front = rot.cy - rot.r; // the rotunda's front edge, facing the hub
  p.deck(-H, yIn, H, yEnd, (x, y) => {
    if (inPad(x, y)) return C.pad;
    if (Math.abs(x) < AVE && y < front) return C.road;   // the avenue up to the entrance
    return C.pave;
  });

  // ---- the mall's outline: glowing dashes every 16 m ------------------------------------------------
  const dashArc = (cx, cy, r, a0, a1, keep) => {
    const n = Math.max(1, Math.round((a1 - a0) * r / (2 * T)));
    for (let i = 0; i < n; i++) { const a = a0 + (i + 0.5) * (a1 - a0) / n, x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      if (!keep || keep(x, y)) p.mark(x, y, a * 180 / Math.PI + 90); }
  };
  // rotunda: the part of the circle that isn't inside the street
  dashArc(rot.cx, rot.cy, rot.r, 0, Math.PI * 2, (x, y) => !(y > st.y0 && Math.abs(x) < hw));
  for (const s of [-1, 1]) for (let y = st.y0 + 800; y < st.y1; y += 2 * T) if (Math.hypot(s * hw - rot.cx, y - rot.cy) > rot.r) p.mark(s * hw, y, 90);
  dashArc(0, st.y1, hw, 0, Math.PI);
  // what goes here
  p.label(0, front - 1200, 500, [0, -1, 0], `${arm.title} MALL\r\nplace it inside the cyan line`);
  p.label(0, front - 1200, 500, [0, 1, 0], `${arm.title} MALL\r\nentrance faces the hub`);

  // ---- avenue: centre dashes and lamps ------------------------------------------------------------
  for (let y = yIn + 800; y < front - 400; y += 1600) p.mark(0, y, 90);
  for (let y = yIn + 1200; y < front - 400; y += 2400) for (const s of [-1, 1]) p.lamp(s * (AVE + 300), y, [-s, 0, 0]);

  // ---- resource routing ---------------------------------------------------------------------------
  const solids = plugs.filter(q => !FLUIDS.has(q.name));
  const rep = { lines: [], fluids: [] };
  for (const s of [-1, 1]) {
    // nearest plug-in first on the innermost lane (nothing here ever crosses, but it keeps it tidy)
    const mine = solids.filter(q => Math.sign(q.x) === s).sort((a, b) => a.y - b.y);
    const used = new Set();
    mine.forEach((q, i) => {
      const lx = s * (LANE0 + LANE_GAP * i), mk = beltMk(q.rate || 0);
      let yDrop = q.y; while (used.has(yDrop)) yDrop += 400; used.add(yDrop); // two plug-ins level: shift one 4 m
      const dy = V(0, 1, 0), dIn = V(-s, 0, 0);
      const P0 = V(lx, yIn + 400, 100), P1 = V(lx, yIn + 1200, 100);
      // J: the open end, 3 m short of the mall's own plug-in stub (the ground under the mall's upper-floor
      // overhang is open, so the belt runs in under it); the gap is one short belt once the mall is down
      const Q = V(lx, yDrop, SKY), J = V(s * (Math.abs(q.x) + 300), yDrop, 100);
      const upL = p.parts.lift(P1, dy, SKY - 100, dy, { tier: mk });
      p.parts.connect(null, P0, dy, upL.first, P1, dy, { tier: mk });          // intake stub (open start)
      const down = p.parts.lift(Q, dy, 100 - SKY, dIn, { tier: mk });
      p.parts.connect(upL.last, upL.top, dy, down.first, Q, dy, { tier: mk });   // along the skyway
      p.parts.connect(down.last, down.top, dIn, null, J, dIn, { tier: mk });     // to the mall (open end)
      const what = q.name.toUpperCase(), rate = q.rate ? `${Math.round(q.rate)}/min` : '';
      // intake sign hangs over the belt end, facing the hub; the join sign over the far end, facing the mall
      p.label(lx, yIn + 300, 450, [0, -1, 0], `${what} IN\r\n${rate} Mk${mk}`, { icon: ICON[q.name] ?? -1 });
      p.mark(J.x - s * 100, J.y, 0, C.amber);
      p.label(J.x + s * 100, J.y, 450, [-s, 0, 0], `${what}\r\njoin to mall`, { icon: ICON[q.name] ?? -1 });
      rep.lines.push({ item: q.name, rate: q.rate, side: s, mk, drop: [lx, yDrop], length: Math.round((yDrop - yIn + Math.abs(lx - J.x)) / 100) });
    });
    if (!mine.length) continue;
    // the skyway: a 24 m wide glass deck under the lanes, on white pillars every 24 m (none where a
    // belt comes down and crosses under), cyan edges
    const y0 = yIn + 2400, y1 = up8(Math.max(...mine.map(q => q.y)) + 1200);
    // (no glass where a belt drops through: a lift may not pass through a floor)
    const drops = rep.lines.filter(l => l.side === s).map(l => l.drop);
    for (let y = y0 + 400; y < y1; y += T) for (const xc of [14800, 15600, 16400])
      if (drops.every(([dx, dy]) => Math.abs(dx - s * xc) > 500 || Math.abs(dy - y) > 500)) p.glass(s * xc, y, SKY - 100);
    for (let y = y0 + 800; y < y1; y += 2400) if (mine.every(q => Math.abs(q.y - y) > 1000)) for (const xc of [14300, 16300]) for (const z of [0, 400]) p.add('Build_PillarMiddle_Concrete_C', { at: [s * xc, y, z], paint: { primary: C.white, secondary: C.cyan } });
    for (let y = y0 + 800; y < y1; y += 2 * T) { p.strip(s * 14370, y, SKY - 150, [-s, 0, 0]); p.strip(s * 16770, y, SKY - 150, [s, 0, 0]); }
    p.label(s * 15600, yIn + 2000, 1400, [0, -1, 0], `${arm.title} SKYWAY\r\nraw resources to the mall`);
  }
  for (const q of plugs.filter(q => FLUIDS.has(q.name))) {
    const s = Math.sign(q.x) || 1;
    p.label(s * (hw + 500), q.y, 450, [-s, 0, 0], `${q.name.toUpperCase()} plug-in\r\n${Math.round(q.z / 100)} m up: bring a pipe`);
    rep.fluids.push(q.name + ' @ ' + Math.round(q.z / 100) + ' m');
  }

  // ---- lamps along the plot (clear of the belts coming in) -----------------------------------------
  const dropYs = solids.map(q => q.y);
  for (const s of [-1, 1]) for (let y = yIn + 2800; y < yEnd - 800; y += 3200)
    if (!inPad(s * 14000, y) && dropYs.every(d => Math.abs(d - y) > 800)) p.lamp(s * 14000, y, [-s, 0, 0]);

  // ---- edges: cyan strip along the far end, and along the sides past the districts -----------------
  p.rim(-H, yEnd, H, yEnd, [0, 1, 0]);
  const yDist = yIn + LD;
  for (const s of [-1, 1]) if (yEnd > yDist) p.rim(s * H, yDist, s * H, yEnd, [s, 0, 0]);

  // ---- alignment posts ----------------------------------------------------------------------------
  for (const s of [-1, 1]) {
    p.align(s * H, yIn + 200, 'HUB\r\nLINE UP HERE', [0, -1, 0]);
    if (yEnd > yDist) p.align(s * (H - 200), yDist, 'DISTRICT CORNER\r\nLINE UP HERE', [s, 0, 0]);
  }
  rep.D = D; rep.yIn = yIn; rep.yEnd = yEnd;
  return { p, rep };
}

module.exports = { buildArm, armSize };
