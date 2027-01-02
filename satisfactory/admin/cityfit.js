// cityfit.js: the maths behind "Place the city" (place.js). Pure functions, no DOM, so
// tools/satisfactory/test_cityfit.js runs the same code in Node.
//
// Input: the city plan (city-plan.json, made by tools/satisfactory/city/placeplan.js) and ground heights the
// server measured (ACE Stats 1.8 GET /api/admin/ground: a grid of z values + what was hit there).
//
//   scan()  looks at a coarse grid of the whole map and ranks spots + turns (0/90/180/270) where the city
//           fits: not in water, not over the person's builds, not on top of resource nodes, as little
//           up-and-down as possible, some nodes close by, not too far from the base.
//   fit()   takes one spot + a fine grid (one sample per 8 m cell) and works out every piece's real height:
//           * every 8 m deck cell gets its own height in whole metres, close to the ground,
//           * neighbouring cells differ by at most 1 m (so a 1 m ramp always joins them),
//           * buildings and mall plots sit flat: their cells share one height,
//           * a cell that meets a higher neighbour on one side becomes a ramp,
//           * where the deck ends above lower ground, or steps down more than 1 m, white walls go down to
//             the ground (skirts), so nothing floats.
//
// Units: game cm; x/y like the live map; z up. The plan's deck top is z = 0.
(function (root) {
  "use strict";

  const CELL = 800;                 // one foundation
  const STEP = 100;                 // height steps: 1 m (a Foundation 1 m / Ramp 1 m)
  const CLEAR = 50;                 // deck top at least this far over the ground sample (terrain bumps)
  const MAX_SKIRT = 40;             // at most 40 walls (160 m) down at one edge

  // the 1 m ramp (polished concrete). UP = which local direction it climbs; Z = where its pivot sits
  // relative to the top of its low end. Measured from the person's own concrete ramps on the server
  // (their low end faces local +x); tested in game on the first placement.
  const RAMP = {
    cls: "/Game/FactoryGame/Buildable/Building/Foundation/PolishedConcreteSet/Build_Ramp_Polished_8x1.Build_Ramp_Polished_8x1_C",
    recipe: "/Game/FactoryGame/Buildable/Building/Foundation/PolishedConcreteSet/Recipe_Ramp_Polished_8x1.Recipe_Ramp_Polished_8x1_C",
    up: [-1, 0], z: 0,
  };
  const SKIRT = {
    cls: "/Game/FactoryGame/Buildable/Building/Wall/Build_Wall_8x4_01.Build_Wall_8x4_01_C",
    recipe: "/Game/FactoryGame/Recipes/Buildings/Walls/Recipe_Wall_8x4_01.Recipe_Wall_8x4_01_C",
    swatch: "/Game/FactoryGame/Buildable/-Shared/Customization/Swatches/SwatchDesc_Slot6.SwatchDesc_Slot6_C",
  };

  // ---- small maths -------------------------------------------------------------------------------
  /** (x, y) turned by yaw degrees (a multiple of 90) about the origin; +x towards +y like Unreal's yaw. */
  function rot(yaw, x, y) {
    switch (((yaw % 360) + 360) % 360) {
      case 90: return [-y, x];
      case 180: return [-x, -y];
      case 270: return [y, -x];
      default: return [x, y];
    }
  }
  const yawQ = (deg) => { const h = (deg * Math.PI) / 360; return [0, 0, Math.sin(h), Math.cos(h)]; };
  /** quaternion product a*b, [x, y, z, w] */
  function qmul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ];
  }
  const median = (arr) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[s.length >> 1]; };
  const quantile = (s, q) => s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
  const snap = (z) => Math.round(z / STEP) * STEP;

  /** A ground answer as a lookup: at(x, y) -> {z, k} of the nearest sample, or null outside the grid. */
  function sampler(g) {
    return {
      g,
      at(x, y) {
        const i = Math.round((x - g.x0) / g.step), j = Math.round((y - g.y0) / g.step);
        if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return null;
        const n = j * g.nx + i;
        return { z: g.z[n], k: g.k[n] };
      },
    };
  }

  // ---- what the city covers ------------------------------------------------------------------------
  /** Cells (size `size` cm) the city's low pieces (deck, walls' bottom rows) stand on, as [x, y] centres in city coords. */
  function footprint(plan, size) {
    const seen = new Set(), out = [];
    for (const p of plan.pieces) {
      if (p[3] > 150) continue;
      const i = Math.floor(p[1] / size), j = Math.floor(p[2] / size), k = i + "," + j;
      if (!seen.has(k)) { seen.add(k); out.push([i * size + size / 2, j * size + size / 2]); }
    }
    return out;
  }

  // ---- scan: rank spots on a coarse grid -------------------------------------------------------------
  /**
   * opts: { plan, ground (coarse, any step), buildings:[{x,y,w,l}], nodes:[{x,y,taken,kind}], base:{x,y} | null,
   *         stride (candidate spacing in samples, default 2), keep (how many to return, default 8) }
   * Returns [{ x, y, yaw, cost, parts:{spread, bumps, rock, under, near, far} }] best first, at least 1 km apart.
   */
  function scan(opts) {
    const { plan, ground } = opts, S = ground.step, gs = sampler(ground);
    const cells = footprint(plan, S);
    // the person's builds, as coarse cells (plus one cell round them, to leave room)
    const busy = new Set();
    for (const b of opts.buildings || []) {
      const i = Math.round((b.x - ground.x0) / S), j = Math.round((b.y - ground.y0) / S);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) busy.add(i + di + "," + (j + dj));
    }
    const nodes = (opts.nodes || []).filter((n) => !n.taken && n.kind !== "geyser");
    const stride = opts.stride || 2, found = [];
    for (let cj = 0; cj < ground.ny; cj += stride) for (let ci = 0; ci < ground.nx; ci += stride) {
      const ox = ground.x0 + ci * S, oy = ground.y0 + cj * S;
      const c0 = gs.at(ox, oy);
      if (!c0 || c0.k === 0 || c0.k === 3) continue;
      for (const yaw of [0, 90, 180, 270]) {
        const zs = [], grid = new Map();
        let ok = true, rock = 0;
        for (const [cx, cy] of cells) {
          const [dx, dy] = rot(yaw, cx, cy), x = ox + dx, y = oy + dy;
          const s = gs.at(x, y);
          if (!s || s.k === 0 || s.k === 3) { ok = false; break; }
          const i = Math.round((x - ground.x0) / S), j = Math.round((y - ground.y0) / S);
          if (busy.has(i + "," + j)) { ok = false; break; }
          if (s.k === 2) rock++;
          zs.push(s.z); grid.set(i + "," + j, s.z);
        }
        if (!ok) continue;
        // bumps: how far each sample is from the average of its neighbours (a plain slope costs nothing)
        let bumps = 0, nb = 0;
        for (const [key, z] of grid) {
          const [i, j] = key.split(",").map(Number);
          const a = grid.get(i - 1 + "," + j), b = grid.get(i + 1 + "," + j), c = grid.get(i + "," + (j - 1)), d = grid.get(i + "," + (j + 1));
          if (a != null && b != null) { bumps += Math.abs(z - (a + b) / 2); nb++; }
          if (c != null && d != null) { bumps += Math.abs(z - (c + d) / 2); nb++; }
        }
        zs.sort((a, b) => a - b);
        const spread = (quantile(zs, 0.9) - quantile(zs, 0.1)) / 100;      // m
        const bumpy = nb ? bumps / nb / 100 : 0;                               // m
        // resource nodes: under the deck is bad (they'd be covered); within 800 m of the middle is good
        let under = 0, near = 0;
        for (const n of nodes) {
          const d = Math.hypot(n.x - ox, n.y - oy);
          if (d > 120000) continue;
          const i = Math.round((n.x - ground.x0) / S), j = Math.round((n.y - ground.y0) / S);
          if (grid.has(i + "," + j)) under++; else if (d < 80000) near++;
        }
        const far = opts.base ? Math.hypot(ox - opts.base.x, oy - opts.base.y) / 100 : 0; // m
        const rockShare = rock / cells.length;
        const cost = 0.25 * spread + 6 * bumpy + 25 * rockShare + 12 * under - Math.min(near, 12) + far / 250;
        found.push({ x: ox, y: oy, yaw, cost, parts: { spread, bumps: bumpy, rock: rockShare, under, near, far } });
      }
    }
    found.sort((a, b) => a.cost - b.cost);
    const keep = [], n = opts.keep || 8;
    for (const f of found) {
      if (keep.every((k) => Math.hypot(k.x - f.x, k.y - f.y) > 100000)) keep.push(f);
      if (keep.length >= n) break;
    }
    return keep;
  }

  /** The fine ground box for a spot: world bounds (cell centres) that fit() needs, for GET /api/admin/ground. */
  function fineBox(plan, spot) {
    const [bx0, by0, bx1, by1] = plan.bounds;
    const corners = [[bx0, by0], [bx1, by0], [bx0, by1], [bx1, by1]].map(([x, y]) => rot(spot.yaw, x, y));
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
    // world cell centres are spot + 400 (mod 800) on both axes whatever the turn (see fit())
    const lo = (v) => Math.floor(v / CELL) * CELL + CELL / 2;
    return { x0: spot.x + lo(Math.min(...xs)) - CELL, y0: spot.y + lo(Math.min(...ys)) - CELL,
      x1: spot.x + lo(Math.max(...xs)) + CELL * 2, y1: spot.y + lo(Math.max(...ys)) + CELL * 2, step: CELL };
  }

  // ---- fit: heights for every piece ---------------------------------------------------------------------
  /**
   * opts: { plan, spot:{x, y, yaw}, ground (fine: step 800, sampled at fineBox(plan, spot)) }
   * Returns { pieces:[{c, t:[x,y,z,qx,qy,qz,qw], r, s, sign?}], malls:[{title, names, x, y, z, yaw}], stats,
   *           cells:[{x, y, h, g}] (world, for the preview) }
   */
  function fit(opts) {
    const { plan, spot } = opts, gs = sampler(opts.ground);
    const [bx0, by0, bx1, by1] = plan.bounds;
    const nx = Math.round((bx1 - bx0) / CELL) + 1, ny = Math.round((by1 - by0) / CELL) + 1;
    const idx = (i, j) => j * nx + i;
    const cellOf = (x, y) => [Math.floor((x - bx0) / CELL), Math.floor((y - by0) / CELL)];
    // world position of a city cell's centre
    const worldOf = (i, j) => { const [dx, dy] = rot(spot.yaw, bx0 + i * CELL + CELL / 2, by0 + j * CELL + CELL / 2); return [spot.x + dx, spot.y + dy]; };

    // ground under every cell (missing / water samples take the lowest nearby good one, and are counted)
    const N = nx * ny, G = new Float64Array(N), K = new Int8Array(N);
    let bad = 0, water = 0;
    // With ground finer than a cell (step < 8 m) each cell takes the HIGHEST sample inside it, so a rock
    // between two cell centres can't poke up through the deck. Water wins only if most samples are water.
    const sub = opts.ground.step < CELL ? Math.round(CELL / opts.ground.step) : 1;
    const offs = [];
    for (let a = 0; a < sub; a++) offs.push(-CELL / 2 + (a + 0.5) * (CELL / sub));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const [x, y] = worldOf(i, j);
      let top = -Infinity, kind = 0, wet = 0, seen = 0;
      for (const ox of offs) for (const oy of offs) {
        const s = gs.at(x + ox, y + oy);
        if (!s) continue;
        seen++;
        if (s.k === 3) { wet++; continue; }
        if (s.k === 0) continue;
        if (s.z > top) { top = s.z; kind = s.k; }
      }
      if (seen && wet * 2 > seen) { const s = gs.at(x, y); G[idx(i, j)] = s ? s.z : NaN; K[idx(i, j)] = 3; }
      else if (top > -Infinity) { G[idx(i, j)] = top; K[idx(i, j)] = kind; }
      else { G[idx(i, j)] = NaN; K[idx(i, j)] = 0; }
    }
    const good = [];
    for (let n = 0; n < N; n++) if (!Number.isNaN(G[n]) && K[n] !== 0 && K[n] !== 3) good.push(G[n]);
    const fallback = good.length ? Math.min(...good) : 0;
    for (let n = 0; n < N; n++) if (Number.isNaN(G[n]) || K[n] === 0) G[n] = fallback;

    // which cells are deck, and which group (building / flat area) owns each cell
    // Two groups that stand on the same cell become one (they have to share its height): union-find.
    const parent = new Map();
    const find = (g) => { while (parent.has(g) && parent.get(g) !== g) g = parent.get(g); return g; };
    const unite = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
    const deck = new Uint8Array(N), owner = new Int32Array(N).fill(-1);
    for (const p of plan.pieces) {
      if (p[3] > 150) continue;
      const [i, j] = cellOf(p[1], p[2]);
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const n = idx(i, j);
      deck[n] = 1;
      if (p[10] >= 0) { if (!parent.has(p[10])) parent.set(p[10], p[10]); if (owner[n] >= 0) unite(owner[n], p[10]); else owner[n] = p[10]; }
    }
    const root = (g) => (g >= 0 ? find(g) : -1);
    const groupCells = new Map();
    for (let n = 0; n < N; n++) if (owner[n] >= 0) {
      owner[n] = root(owner[n]);
      if (!groupCells.has(owner[n])) groupCells.set(owner[n], new Set());
      groupCells.get(owner[n]).add(n);
    }
    // a group whose pieces are all up in the air (no cells of its own) takes the height of its root, or of
    // the cell under each piece if it has none
    for (const g of parent.keys()) if (!groupCells.has(root(g))) groupCells.set(root(g), new Set());
    for (let n = 0; n < N; n++) if (deck[n]) { if (K[n] === 3) water++; if (K[n] === 0) bad++; }

    // the height each cell would like: just over its ground, in whole metres
    const want = new Float64Array(N);
    for (let n = 0; n < N; n++) want[n] = snap(G[n] + CLEAR + STEP / 2 - 1);
    const H = new Map(); // group -> its one height
    for (const [g, set] of groupCells) if (set.size) H.set(g, snap(median([...set].map((n) => want[n]))));

    // Heights with at most 1 m between neighbours: the lowest and highest such surfaces that stay within
    // reach of every cell's wish (min-plus / max-plus passes), and the middle of the two. Groups are pinned
    // to one height; if the heights around them disagree, the group moves to the middle and we go again.
    let h = new Float64Array(N);
    // FLAT (opts.flat): the whole city on one level, just over the highest ground under any of it, so
    // nothing pokes through and every road, plaza and skyway lines up. Skirts close the sides down to the
    // ground. This looks far cleaner in game than 1 m terrain steps (Jan 2 in-game test).
    if (opts.flat) {
      let level = -Infinity;
      for (let n = 0; n < N; n++) if (deck[n] && K[n] !== 3 && K[n] !== 0) level = Math.max(level, want[n]);
      if (!Number.isFinite(level)) level = snap(fallback + CLEAR);
      h.fill(level);
      for (const g of groupCells.keys()) H.set(g, level);
    }
    for (let round = 0; round < (opts.flat ? 0 : 6); round++) {
      const T = Float64Array.from(want);
      for (const [g, set] of groupCells) for (const n of set) T[n] = H.get(g);
      const U = relax(T, nx, ny, +1), L = relax(T, nx, ny, -1);
      for (let n = 0; n < N; n++) h[n] = snap((U[n] + L[n]) / 2 + 1e-6);
      let moved = false;
      for (const [g, set] of groupCells) {
        if (!set.size) continue;
        const m = snap(median([...set].map((n) => h[n])));
        if (m !== H.get(g)) { H.set(g, m); moved = true; }
      }
      if (!moved) break;
    }
    const fixed = new Uint8Array(N);
    for (const [g, set] of groupCells) for (const n of set) { h[n] = H.get(g); fixed[n] = 1; }
    // Pinning the groups can leave a cell more than 1 m from a group next to it: sweep the free cells back
    // into line (each one clamped to within 1 m of its neighbours), in alternating directions until calm.
    for (let sweep = 0; sweep < (opts.flat ? 0 : 60); sweep++) {
      let changed = 0;
      const rev = sweep % 2 === 1;
      for (let jj = 0; jj < ny; jj++) for (let ii = 0; ii < nx; ii++) {
        const i = rev ? nx - 1 - ii : ii, j = rev ? ny - 1 - jj : jj, n = idx(i, j);
        if (fixed[n]) continue;
        let lo = -Infinity, hi = Infinity;
        if (i > 0) { lo = Math.max(lo, h[n - 1] - STEP); hi = Math.min(hi, h[n - 1] + STEP); }
        if (i < nx - 1) { lo = Math.max(lo, h[n + 1] - STEP); hi = Math.min(hi, h[n + 1] + STEP); }
        if (j > 0) { lo = Math.max(lo, h[n - nx] - STEP); hi = Math.min(hi, h[n - nx] + STEP); }
        if (j < ny - 1) { lo = Math.max(lo, h[n + nx] - STEP); hi = Math.min(hi, h[n + nx] + STEP); }
        let v = h[n];
        if (lo > hi) v = snap((lo + hi) / 2);          // squeezed between two things: split the difference
        else if (v < lo) v = lo; else if (v > hi) v = hi;
        if (v !== h[n]) { h[n] = v; changed++; }
      }
      if (!changed) break;
    }

    // ---- pieces ----
    const out = [], q0 = yawQ(spot.yaw);
    const place = (c, lx, ly, z, q, r, s, sign) => {
      const [dx, dy] = rot(spot.yaw, lx, ly), qq = qmul(q0, q);
      const piece = { c, t: [Math.round(spot.x + dx), Math.round(spot.y + dy), Math.round(z), ...qq.map((v) => +v.toFixed(5))], r, s };
      // custom paint rides in the swatch table as "swatch|r,g,b|r,g,b|finish" (see city/placeplan.js);
      // ACE Stats 1.8.2 takes it as cp (primary), cs (secondary) and fin (paint finish)
      if (s && s.indexOf('|') >= 0) {
        const [sw, cp, cs, fin] = s.split('|');
        piece.s = sw;
        if (cp) piece.cp = cp.split(',').map(Number);
        if (cs) piece.cs = cs.split(',').map(Number);
        if (fin) piece.fin = fin;
      }
      if (sign) piece.sign = sign;
      out.push(piece);
    };
    const heightAt = (x, y) => { const [i, j] = cellOf(x, y); return (i < 0 || j < 0 || i >= nx || j >= ny) ? 0 : h[idx(i, j)]; };
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const nb = (i, j, d) => { const a = i + d[0], b = j + d[1]; return (a < 0 || b < 0 || a >= nx || b >= ny) ? -1 : idx(a, b); };

    // ramps: a free deck cell with exactly one higher (by 1 m) deck neighbour, and nothing higher opposite
    const ramp = new Map(); // cell -> direction index it climbs towards
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = idx(i, j);
      if (!deck[n] || owner[n] >= 0) continue;
      const up = DIRS.map((d, k) => { const m = nb(i, j, d); return m >= 0 && deck[m] && h[m] === h[n] + STEP ? k : -1; }).filter((k) => k >= 0);
      if (up.length !== 1) continue;
      const opp = nb(i, j, [-DIRS[up[0]][0], -DIRS[up[0]][1]]);
      if (opp >= 0 && deck[opp] && h[opp] > h[n]) continue;
      ramp.set(n, up[0]);
    }

    let ramps = 0, marksDropped = 0;
    for (const p of plan.pieces) {
      const [ci, x, y, z, qx, qy, qz, qw, ri, si, g, sgn, kind] = p;
      const [i, j] = cellOf(x, y), n = (i < 0 || j < 0 || i >= nx || j >= ny) ? -1 : idx(i, j);
      const gr = root(g);
      const base = gr >= 0 && groupCells.get(gr).size ? H.get(gr) : heightAt(x, y);
      const sign = sgn >= 0 ? plan.signs[sgn] : null;
      if (kind === 0 && g < 0 && ramp.has(n)) {
        // swap the tile for a ramp that climbs towards its higher neighbour
        const d = DIRS[ramp.get(n)];
        const yawUp = (Math.atan2(d[1], d[0]) - Math.atan2(RAMP.up[1], RAMP.up[0])) * 180 / Math.PI;
        place(RAMP.cls, x, y, base + RAMP.z, yawQ(yawUp), RAMP.recipe, plan.swatches[si]);
        ramps++;
        continue;
      }
      // a road mark lying flat (its face, local +y, points up) can't lie on a ramp: leave it out there
      if (g < 0 && n >= 0 && ramp.has(n) && sign && z < 50 && 2 * (qy * qz + qw * qx) > 0.9) { marksDropped++; continue; }
      const lift = g < 0 && n >= 0 && ramp.has(n) ? STEP / 2 : 0;
      place(plan.classes[ci], x, y, z + base + lift, [qx, qy, qz, qw], plan.recipes[ri], plan.swatches[si], sign);
    }

    // skirts: white walls down from the deck where it ends above the ground or steps down more than 1 m
    let skirts = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = idx(i, j);
      if (!deck[n]) continue;
      for (const d of DIRS) {
        const m = nb(i, j, d);
        const top = h[n] - STEP;                        // underside of this cell's 1 m foundation
        let bottom;
        if (m >= 0 && deck[m]) { if (h[m] >= h[n] - STEP) continue; bottom = h[m]; }
        else bottom = Math.min(G[n], m >= 0 ? G[m] : G[n]);
        const count = Math.min(opts.maxSkirt || MAX_SKIRT, Math.ceil((top - bottom) / 400));
        if (count <= 0) continue;
        // the wall sits on the cell's edge, facing out (towards the lower side)
        const cx = bx0 + i * CELL + CELL / 2 + d[0] * CELL / 2, cy = by0 + j * CELL + CELL / 2 + d[1] * CELL / 2;
        const q = yawQ(Math.atan2(d[1], d[0]) * 180 / Math.PI);
        for (let k = 1; k <= count; k++) { place(SKIRT.cls, cx, cy, top - 400 * k, q, SKIRT.recipe, SKIRT.swatch); skirts++; }
      }
    }

    // numbers for the page
    let cut = 0, fill = 0, cellsN = 0;
    const cells = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = idx(i, j);
      if (!deck[n]) continue;
      cellsN++;
      const dz = h[n] - G[n];
      if (dz > 0) fill += dz; else cut -= dz;
      const [wx, wy] = worldOf(i, j);
      cells.push({ x: wx, y: wy, h: h[n], dz, g: owner[n] });
    }
    const hs = cells.map((c) => c.h).sort((a, b) => a - b);
    // the malls: each whole blueprint on its flat plot (the plot's group height is its floor)
    const malls = (plan.malls || []).map((m) => {
      const [dx, dy] = rot(spot.yaw, m.x, m.y), gr = root(m.group);
      return { title: m.title, names: m.names, x: Math.round(spot.x + dx), y: Math.round(spot.y + dy),
        z: gr >= 0 && H.has(gr) ? H.get(gr) : heightAt(m.x, m.y), yaw: (m.yaw + spot.yaw) % 360 };
    });
    return {
      pieces: out, cells, malls,
      stats: { pieces: out.length, cells: cellsN, ramps, skirts, marksDropped, water, noGround: bad,
        lowest: hs[0], highest: hs[hs.length - 1], avgFill: fill / Math.max(1, cellsN) / 100, avgCut: cut / Math.max(1, cellsN) / 100,
        groups: groupCells.size },
    };
  }

  /**
   * One Lipschitz pass pair over the grid: sign +1 -> the highest surface <= T that climbs at most STEP per
   * cell (U = min over cells of T + STEP * distance); -1 -> the lowest surface >= T (L). Manhattan distance,
   * so a forward and a backward raster pass are exact.
   */
  function relax(T, nx, ny, sign) {
    const A = Float64Array.from(T);
    const better = sign > 0 ? (a, b) => (b + STEP < a ? b + STEP : a) : (a, b) => (b - STEP > a ? b - STEP : a);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const n = j * nx + i;
        if (i > 0) A[n] = better(A[n], A[n - 1]);
        if (j > 0) A[n] = better(A[n], A[n - nx]);
      }
      for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
        const n = j * nx + i;
        if (i < nx - 1) A[n] = better(A[n], A[n + 1]);
        if (j < ny - 1) A[n] = better(A[n], A[n + nx]);
      }
    }
    return A;
  }

  const api = { scan, fit, fineBox, footprint, rot, qmul, yawQ, relax, RAMP, SKIRT, CELL, STEP };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceCityFit = api;
})(typeof window !== "undefined" ? window : globalThis);
