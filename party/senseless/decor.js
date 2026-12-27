// ACE Senseless decor: static dressing that makes the Quiet Works feel like a working plant: pipe runs with
// flanges and clamps, cable trays, conduit drops, junction boxes, breaker panels and vents. Nothing here can be
// touched or walked into: it all sits within 0.25 m of a wall, off faces where a thing is mounted.
// decorate(ctx, batch): batch.add(key, geometry, matrix4) with key one of steel, dark, painted, pipe, trim, crate;
// the world merges each key into one mesh and bakes its lighting. Same seed on every machine, so all three
// players see the same pipes.
import { propKit, rng } from "./propkit.js?v=20261224p";

const CELL = 2, WALL_H = 3;

export function decorate(ctx, batch) {
  const { THREE } = ctx;
  const K0 = propKit(THREE);
  // decor is seen from a distance and merged into big static meshes: one-step bevels, coarser subdivision
  const K = { ...K0, rbox: (w, h, d, r, seg, step) => (Math.max(w, h, d) < 0.35 ? new THREE.BoxGeometry(w, h, d) : K0.rbox(w, h, d, r, 1, step || 1)) };
  const faces = (ctx.faces || []).filter(f => f && f.side);
  if (!faces.length) return;
  const seed = [...String((ctx.level && ctx.level.id) || "works")].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const R = rng(seed);

  /** Local frame on a wall face: X along the wall, Y up, Z out of the wall into the room. */
  const frameOf = (f) => {
    const nx = f.nx ?? ({ e: -1, w: 1 }[f.side] || 0), nz = f.nz ?? ({ n: 1, s: -1 }[f.side] || 0);
    const ang = Math.atan2(nx, nz);
    return new THREE.Matrix4().makeRotationY(ang).setPosition(f.x, 0, f.z);
  };
  const add = (key, geo, local, base) => batch.add(key, geo, base.clone().multiply(local));

  /** A pipe along local X with UVs in metres (density = texture repeats per metre). */
  const pipe = (len, r, seg = 12, density = 1.2) => {
    const g = new THREE.CylinderGeometry(r, r, len, seg, Math.max(1, Math.ceil(len / 0.5)), true).rotateZ(Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r * density, uv.getY(i) * len * density);
    return g;
  };
  const elbow = (R0, r) => new THREE.TorusGeometry(R0, r, 10, 8, Math.PI / 2);
  const flange = (r) => K.cyl(r * 1.45, 0.045, 10, 0.008).rotateZ(Math.PI / 2);

  // ---- Runs: consecutive faces of the same wall line, broken at mounted faces ----
  const lines = new Map();
  for (const f of faces) {
    const horiz = f.side === "n" || f.side === "s";
    const key = f.side + ":" + (horiz ? f.r : f.c);
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push({ f, i: horiz ? f.c : f.r });
  }
  const runs = [];
  for (const list of lines.values()) {
    list.sort((a, b) => a.i - b.i);
    let cur = [];
    for (const it of list) {
      if (it.f.mounted || (cur.length && it.i !== cur[cur.length - 1].i + 1)) { if (cur.length) runs.push(cur); cur = []; }
      if (!it.f.mounted) cur.push(it);
    }
    if (cur.length) runs.push(cur);
  }

  const used = new Set();            // faces that already carry something at hand height
  for (const run of runs) {
    if (run.length < 2) continue;
    const roll = R();
    const a = run[0].f, b = run[run.length - 1].f;
    // the run's local frame sits at its first face; X runs towards the last face
    const base = frameOf(a);
    const dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    const len = dir.length();
    // our frame's +X must point along the run; flip if it points the other way
    const xAxis = new THREE.Vector3(1, 0, 0).applyMatrix4(new THREE.Matrix4().extractRotation(base));
    const sgn = len > 0 && xAxis.dot(dir) < 0 ? -1 : 1;
    const L = len + CELL - 0.3;                  // stop a little short of the corners
    const x0 = -CELL / 2 + 0.15;
    const at = (x) => sgn * x;
    if (roll < 0.55) {
      // two pipes: a big one high up and a thin one under it, elbowing up into the ceiling at both ends
      const pipes = [[2.42, 0.075, 0.11], [2.16, 0.045, 0.07]].slice(0, run.length >= 3 || R() < 0.5 ? 2 : 1);
      for (const [y, r, off] of pipes) {
        const ER = 0.16;
        add("pipe", pipe(L - 2 * ER, r), K.T(at(x0 + L / 2), y, off), base);
        for (const end of [0, 1]) {
          const ex = end ? x0 + L - ER : x0 + ER;
          // elbow from horizontal to vertical, then up to the ceiling
          const rz = (end === 1) !== (sgn < 0) ? -Math.PI / 2 : Math.PI;
          add("pipe", elbow(ER, r), K.T(at(ex), y + ER, off, 0, 0, rz), base);
          const up = WALL_H - (y + ER);
          if (up > 0.02) add("pipe", pipe(up, r).rotateZ(Math.PI / 2), K.T(at(end ? ex + ER : ex - ER), y + ER + up / 2, off), base);
          add("trim", K.cyl(r * 1.6, 0.03, 14), K.T(at(end ? ex + ER : ex - ER), WALL_H - 0.015, off), base);
        }
        // flanges at every cell joint and a clamp at every cell middle
        for (let k = 1; k < run.length; k++) add("steel", flange(r), K.T(at(x0 - 0.15 + k * CELL), y, off), base);
        for (let k = 0; k < run.length; k++) {
          const cx = at(x0 - 0.15 + CELL / 2 + k * CELL);
          add("dark", K.rbox(0.05, 0.04, off, 0.008), K.T(cx, y - r - 0.02, off / 2), base);
          add("dark", new THREE.TorusGeometry(r + 0.01, 0.012, 3, 10).rotateY(Math.PI / 2), K.T(cx, y, off), base);
        }
        // a valve wheel on the big pipe, now and then
        if (r > 0.06 && R() < 0.5) {
          const vx = at(x0 - 0.15 + CELL * (0.5 + Math.floor(R() * run.length)) + 0.45);
          add("steel", K.cyl(r * 0.45, 0.16, 10).rotateX(Math.PI / 2), K.T(vx, y, off + r + 0.06), base);
          add("painted", new THREE.TorusGeometry(0.1, 0.012, 6, 20), K.T(vx, y, off + r + 0.14), base);
          for (let s = 0; s < 3; s++) add("painted", K.rbox(0.2, 0.014, 0.014, 0.004, 1), K.T(vx, y, off + r + 0.14, 0, 0, s * Math.PI / 3), base);
        }
      }
    } else if (roll < 0.85) {
      // a cable tray just under the ceiling, with a few cables laid in it
      const y = 2.72, D = 0.2;
      add("steel", K.rbox(L, 0.012, D, 0.004, 1), K.T(at(x0 + L / 2), y, D / 2 + 0.02), base);
      add("steel", K.rbox(L, 0.06, 0.012, 0.004, 1), K.T(at(x0 + L / 2), y + 0.03, D + 0.02), base);
      for (let k = 0; k <= run.length; k++) {
        const bx = at(x0 + Math.min(L, k * CELL - 0.15 + 0.15));
        add("dark", K.rbox(0.03, 0.03, D + 0.02, 0.006), K.T(bx, y - 0.02, (D + 0.02) / 2), base);
        add("dark", K.rbox(0.02, WALL_H - y, 0.02, 0.004, 1), K.T(bx, (WALL_H + y) / 2, D), base);
      }
      const n = 2 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) add(i % 2 ? "dark" : "trim", pipe(L - 0.02, 0.014 + R() * 0.008, 8), K.T(at(x0 + L / 2), y + 0.02, 0.05 + i * (D - 0.06) / Math.max(1, n - 1)), base);
    }
  }

  // ---- Single faces: junction boxes, breaker panels, vents, conduit drops ----
  for (const f of faces) {
    if (f.mounted) continue;
    const base = frameOf(f);
    const key = f.c + "," + f.r + f.side;
    const roll = R();
    if (used.has(key)) continue;
    if (roll < 0.12) {
      // junction box with a conduit to the ceiling
      const x = (R() - 0.5) * 0.9, y = 1.5 + R() * 0.3;
      add("painted", K.rbox(0.26, 0.3, 0.12, 0.015), K.T(x, y, 0.06), base);
      add("dark", K.rbox(0.22, 0.26, 0.01, 0.004, 1), K.T(x, y, 0.123), base);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) add("steel", K.bolt(0.01, 0.008), K.T(x + sx * 0.1, y + sy * 0.12, 0.128), base);
      add("steel", pipe(WALL_H - y - 0.15, 0.02, 8).rotateZ(Math.PI / 2), K.T(x, (WALL_H + y + 0.15) / 2, 0.04), base);
    } else if (roll < 0.2) {
      // breaker panel: a taller door with a seam, a handle and a warning plate
      const x = (R() - 0.5) * 0.6;
      add("painted", K.rbox(0.55, 0.8, 0.14, 0.02), K.T(x, 1.35, 0.07), base);
      add("dark", K.rbox(0.5, 0.006, 0.006, 0.002, 1), K.T(x, 1.35, 0.142), base);
      add("dark", K.rbox(0.025, 0.14, 0.03, 0.008), K.T(x + 0.2, 1.35, 0.155), base);
      add("trim", K.rbox(0.18, 0.06, 0.006, 0.002, 1), K.T(x, 1.62, 0.142), base);
      add("steel", pipe(WALL_H - 1.75, 0.03, 10).rotateZ(Math.PI / 2), K.T(x - 0.15, (WALL_H + 1.75) / 2, 0.06), base);
      add("steel", pipe(WALL_H - 1.75, 0.02, 8).rotateZ(Math.PI / 2), K.T(x + 0.15, (WALL_H + 1.75) / 2, 0.05), base);
    } else if (roll < 0.3) {
      // low louvred vent
      const x = (R() - 0.5) * 0.8, y = 0.35;
      add("trim", K.rbox(0.62, 0.36, 0.05, 0.012), K.T(x, y, 0.025), base);
      for (let i = 0; i < 6; i++) add("dark", K.rbox(0.54, 0.035, 0.03, 0.006, 1), K.T(x, y - 0.13 + i * 0.052, 0.045, -0.5, 0, 0), base);
    } else if (roll < 0.36) {
      // a pipe drop from ceiling to floor, with a floor flange
      const x = (R() - 0.5) * 1.2, r = 0.05;
      add("pipe", pipe(WALL_H - 0.04, r, 14).rotateZ(Math.PI / 2), K.T(x, WALL_H / 2, 0.1), base);
      add("steel", K.cyl(r * 1.6, 0.04, 14, 0.008), K.T(x, 0.02, 0.1), base);
      add("trim", K.cyl(r * 1.6, 0.03, 14), K.T(x, WALL_H - 0.015, 0.1), base);
      for (const y of [0.9, 2.0]) add("dark", K.rbox(0.05, 0.04, 0.1, 0.008), K.T(x, y, 0.05), base);
    }
  }
}
