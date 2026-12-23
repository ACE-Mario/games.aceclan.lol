// ACE Senseless decor: the pipes, conduits, vents and wall boxes that make the Quiet Works look lived in. None of it
// does anything. Static pieces go through batch.add(key, geometry, matrix) (keys: steel, dark, painted, pipe, trim,
// crate) and world.js merges and bakes them. Keep within 0.25 m of a wall, and off faces where a thing hangs.
import * as THREE from "../../shared/vendor/three-ace.min.js";

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
const place = (x, y, z, ry = 0, rx = 0, rz = 0) => M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S1).clone();
function hash(a, b, c) { let h = (a * 73856093) ^ (b * 19349663) ^ (c * 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
const SIDE_N = { n: 0, s: 1, e: 2, w: 3 };

export function decorate(ctx, batch) {
  const { faces, CELL, WALL_H } = ctx;
  const seed = [...String(ctx.level.id)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
  // which wall lines carry a pipe run: decided per straight line, so runs stay continuous along a wall
  const lineKey = f => (f.side === "n" || f.side === "s" ? "z" + f.z.toFixed(2) : "x" + f.x.toFixed(2)) + f.side;
  const lineHash = new Map();
  const lh = f => { const k = lineKey(f); if (!lineHash.has(k)) lineHash.set(k, hash([...k].reduce((a, c) => a * 31 + c.charCodeAt(0), seed), 3, 7)); return lineHash.get(k); };
  const pipeR = 0.07, conduitR = 0.025;
  for (const f of faces) {
    const rot = Math.atan2(f.nx, f.nz);
    const along = [Math.cos(rot), -Math.sin(rot)];         // the wall's direction in x, z
    const at = (d, off) => [f.x + f.nx * off + along[0] * d, f.z + f.nz * off + along[1] * d];
    const h = lh(f), hf = hash(f.c + seed, f.r, SIDE_N[f.side]);
    if (h < 0.42) {                                        // a big pipe high on the wall, with brackets
      const [x, z] = at(0, 0.14);
      batch.add("pipe", new THREE.CylinderGeometry(pipeR, pipeR, CELL, 14), place(x, 2.5, z, rot, 0, Math.PI / 2));
      for (const d of [-0.5, 0.5]) {
        const [bx, bz] = at(d, 0.07);
        batch.add("dark", new THREE.BoxGeometry(0.05, 0.2, 0.14), place(bx, 2.5, bz, rot));
      }
      if (hf < 0.18) {                                     // a flange joint
        const [jx, jz] = at(0, 0.14);
        batch.add("steel", new THREE.CylinderGeometry(pipeR * 1.4, pipeR * 1.4, 0.06, 16), place(jx, 2.5, jz, rot, 0, Math.PI / 2));
      }
    }
    if (h > 0.6) {                                         // a pair of thin conduits under the ceiling
      for (const [y, off] of [[2.78, 0.05], [2.7, 0.05]]) {
        const [x, z] = at(0, off);
        batch.add("painted", new THREE.CylinderGeometry(conduitR, conduitR, CELL, 8), place(x, y, z, rot, 0, Math.PI / 2));
      }
    }
    if (f.mounted) continue;
    if (hf > 0.86) {                                       // a vent low on the wall
      const [x, z] = at((hf - 0.93) * 6, 0.02);
      batch.add("dark", new THREE.BoxGeometry(0.62, 0.36, 0.04), place(x, 0.42, z, rot));
      for (let i = 0; i < 5; i++) batch.add("steel", new THREE.BoxGeometry(0.56, 0.025, 0.03), place(x + f.nx * 0.02, 0.29 + i * 0.065, z + f.nz * 0.02, rot, -0.5));
    } else if (hf > 0.78) {                                // a junction box with a conduit up to the ceiling run
      const d = (hf - 0.82) * 5;
      const [x, z] = at(d, 0.07);
      batch.add("painted", new THREE.BoxGeometry(0.34, 0.44, 0.14), place(x, 1.55, z, rot));
      batch.add("dark", new THREE.BoxGeometry(0.28, 0.06, 0.16), place(x, 1.31, z, rot));
      const [cx, cz] = at(d, 0.04);
      batch.add("painted", new THREE.CylinderGeometry(conduitR, conduitR, WALL_H - 1.77, 8), place(cx, (WALL_H + 1.77) / 2, cz));
    } else if (hf < 0.05 && h < 0.42) {                    // a drop pipe from the run down to a valve
      const [x, z] = at(0.6, 0.14);
      batch.add("pipe", new THREE.CylinderGeometry(pipeR * 0.7, pipeR * 0.7, 2.5 - 0.9, 12), place(x, (2.5 + 0.9) / 2, z));
      batch.add("steel", new THREE.TorusGeometry(0.13, 0.018, 8, 20), place(x, 1.2, z + 0, rot));
      batch.add("dark", new THREE.CylinderGeometry(pipeR * 0.9, pipeR * 0.9, 0.12, 12), place(x, 0.85, z));
    }
  }
}
