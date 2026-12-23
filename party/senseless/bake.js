// ACE Senseless light baking. The Quiet Works is lit by many ceiling lamps; drawing them all as live lights is what
// made weak graphics cards fall over. Instead the light each lamp throws on the (still) walls, floors and fittings is
// worked out once when a level loads and stored on every vertex ("bake"), with:
//   - soft shadows: each lamp is sampled at a few points, and walls between lamp and surface block it (on the grid),
//   - corner shading (ambient occlusion) where walls meet floors, ceilings and each other,
//   - a little bounce light, so a lit room fills up instead of showing black corners.
// Lamps inside a "dark" thing's cells are kept in their own channel (bakeG), so a blackout can switch them off live.
// Only a handful of real lights remain (the pool near the camera, for highlights and for people and moving parts).
import * as THREE from "../../shared/vendor/three-ace.min.js";

export const LAMP_Y = 2.82;
const RANGE = 14;

/** level + palette + lamps [{x, z, group}] + dark groups [Set of "c,r"] -> a baker. */
export function makeBaker(level, pal, lamps, darkGroups) {
  const W = level.w, H = level.h, map = level.map, CELL = 2;
  const ch = (c, r) => (r >= 0 && r < H && c >= 0 && c < W ? map[r][c] : "#");
  const solid = (c, r) => ch(c, r) === "#";
  const groupOfCell = (c, r) => { for (let i = 0; i < darkGroups.length; i++) if (darkGroups[i].has(c + "," + r)) return i + 1; return 0; };
  const lampCol = new THREE.Color(pal.lamp);
  const amb = { sky: new THREE.Color(pal.hemi[0]).multiplyScalar(0.075), ground: new THREE.Color(pal.hemi[1]).multiplyScalar(0.14) };

  // line of sight on the grid (walls block, glass and doors don't: doors are open whenever it matters)
  function sight(x0, z0, x1, z1) {
    let c = Math.floor(x0 / CELL), r = Math.floor(z0 / CELL);
    const c1 = Math.floor(x1 / CELL), r1 = Math.floor(z1 / CELL);
    const dx = x1 - x0, dz = z1 - z0;
    const sx = Math.sign(dx), sz = Math.sign(dz);
    const tdx = sx ? CELL / Math.abs(dx) : Infinity, tdz = sz ? CELL / Math.abs(dz) : Infinity;
    let tx = sx ? ((sx > 0 ? (c + 1) * CELL - x0 : x0 - c * CELL) / Math.abs(dx)) : Infinity;
    let tz = sz ? ((sz > 0 ? (r + 1) * CELL - z0 : z0 - r * CELL) / Math.abs(dz)) : Infinity;
    for (let i = 0; i < 64; i++) {
      if (c === c1 && r === r1) return true;
      if (tx < tz) { c += sx; tx += tdx; } else { r += sz; tz += tdz; }
      if (solid(c, r)) return false;
    }
    return true;
  }

  // per-lamp sample points (a 0.35 m wide tube) for soft shadow edges
  const OFF = [[0, 0], [0.3, 0.12], [-0.3, -0.12], [0.12, -0.3], [-0.12, 0.3]];
  const nearLamps = new Map();             // cell -> lamps within range (cached per cell)
  function lampsNear(c, r) {
    const k = c + "," + r;
    let l = nearLamps.get(k);
    if (!l) {
      const cx = c * CELL + 1, cz = r * CELL + 1;
      l = lamps.filter(L => Math.hypot(L.x - cx, L.z - cz) < RANGE + 2);
      nearLamps.set(k, l);
    }
    return l;
  }

  // direct light from the lamps at a point with a normal -> [r, g, b] for group 0 and scalars for groups 1, 2
  const out = { c: new THREE.Color(), g: [0, 0] };
  function direct(px, py, pz, nx, ny, nz, soft = true) {
    out.c.setRGB(0, 0, 0); out.g[0] = out.g[1] = 0;
    const c = Math.floor(px / CELL), r = Math.floor(pz / CELL);
    for (const L of lampsNear(c, r)) {
      const lx = L.x - px, ly = LAMP_Y - py, lz = L.z - pz;
      const d = Math.hypot(lx, ly, lz);
      if (d > RANGE || d < 1e-4) continue;
      const lam = (lx * nx + ly * ny + lz * nz) / d;
      if (lam <= 0) continue;
      const cone = 0.22 + 0.78 * Math.pow(Math.max(0, ly / d), 0.8);   // the fittings throw light down, not up
      const win = Math.pow(Math.max(0, 1 - Math.pow(d / RANGE, 4)), 2);
      const att = 1 / (1 + (d / 1.35) * (d / 1.35)) * win;
      let vis = 0;
      const offs = soft ? OFF : OFF.slice(0, 1);
      for (const [ox, oz] of offs) if (sight(px, pz, L.x + ox, L.z + oz)) vis++;
      vis /= offs.length;
      if (!vis) continue;
      const k = 3.4 * lam * cone * att * vis;
      if (L.group) out.g[L.group - 1] += k; else out.c.r += k * lampCol.r, out.c.g += k * lampCol.g, out.c.b += k * lampCol.b;
    }
    return out;
  }

  // how lit each open cell's floor is, for the bounce fill (one cheap sample per cell)
  const fill = new Map();
  function cellFill(c, r) {
    const k = c + "," + r;
    if (fill.has(k)) return fill.get(k);
    const o = direct(c * CELL + 1, 0, r * CELL + 1, 0, 1, 0, false);
    const v = { c: o.c.clone(), g: [...o.g] };
    fill.set(k, v);
    return v;
  }

  // corner shading: distance from a point to nearby wall cells (2D), skipping the wall the point sits on
  function occlusion(px, py, pz, nx, ny, nz) {
    const qx = px + nx * 0.06, qz = pz + nz * 0.06;
    const c = Math.floor(qx / CELL), r = Math.floor(qz / CELL);
    let ao = 1;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const cc = c + dc, rr = r + dr;
      if (!solid(cc, rr)) continue;
      const ex = Math.max(cc * CELL - qx, 0, qx - (cc + 1) * CELL), ez = Math.max(rr * CELL - qz, 0, qz - (rr + 1) * CELL);
      const d = Math.hypot(ex, ez);
      if (d < 0.04) continue;                            // the wall this face belongs to
      ao *= 1 - 0.55 * Math.exp(-d / 0.32);
    }
    if (Math.abs(ny) < 0.5) {                            // walls: darker at the foot and under the ceiling
      ao *= 1 - 0.45 * Math.exp(-Math.max(0, py) / 0.22);
      ao *= 1 - 0.3 * Math.exp(-Math.max(0, 3 - py) / 0.25);
    }
    if (py < -0.05) ao *= Math.max(0.05, 1 + py / 6);    // down a pit: fades to black
    return ao;
  }

  /** Writes bake (vec3) and bakeG (vec2) onto a geometry whose positions and normals are in world space. */
  function bakeGeometry(geo, { aoK = 1, lightK = 1 } = {}) {
    const pos = geo.attributes.position, nor = geo.attributes.normal, n = pos.count;
    const bake = new Float32Array(n * 3), bakeG = new Float32Array(n * 2);
    const sky = amb.sky, ground = amb.ground;
    for (let i = 0; i < n; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      const o = direct(px + nx * 0.03, py + ny * 0.03, pz + nz * 0.03, nx, ny, nz);
      const ao = 1 - (1 - occlusion(px, py, pz, nx, ny, nz)) * aoK;
      const qc = Math.floor((px + nx * 0.1) / CELL), qr = Math.floor((pz + nz * 0.1) / CELL);
      const f = cellFill(qc, qr);
      const g = groupOfCell(qc, qr);
      const h = ny * 0.5 + 0.5;
      // ambient + bounce: in a dark zone they belong to that zone's channel, so the blackout takes them too
      const ar = (ground.r + (sky.r - ground.r) * h) + f.c.r * 0.28, ag = (ground.g + (sky.g - ground.g) * h) + f.c.g * 0.28, ab = (ground.b + (sky.b - ground.b) * h) + f.c.b * 0.28;
      let r = o.c.r * lightK, gg = o.c.g * lightK, b = o.c.b * lightK;
      const gs = [o.g[0] * lightK + f.g[0] * 0.16, o.g[1] * lightK + f.g[1] * 0.16];
      if (g) gs[g - 1] += (ar + ag + ab) / 3 / Math.max(0.2, (lampCol.r + lampCol.g + lampCol.b) / 3);
      else { r += ar; gg += ag; b += ab; }
      // soft roll-off right under a lamp, so walls next to one don't burn out
      const lum = (r + gg + b) / 3 + gs[0] + gs[1], soft = 1 / (1 + lum / 0.16);
      bake[i * 3] = r * ao * soft; bake[i * 3 + 1] = gg * ao * soft; bake[i * 3 + 2] = b * ao * soft;
      bakeG[i * 2] = gs[0] * ao * soft; bakeG[i * 2 + 1] = gs[1] * ao * soft;
    }
    geo.setAttribute("bake", new THREE.BufferAttribute(bake, 3));
    geo.setAttribute("bakeG", new THREE.BufferAttribute(bakeG, 2));
    return geo;
  }

  /** A mesh that sits still: clone its geometry into world space-free bake (positions stay local). */
  function bakeMesh(mesh, opts) {
    mesh.updateWorldMatrix(true, false);
    const local = mesh.geometry;
    const world = local.clone().applyMatrix4(mesh.matrixWorld);
    if (!world.attributes.normal) world.computeVertexNormals();
    bakeGeometry(world, opts);
    const g = local.clone();
    g.setAttribute("bake", world.attributes.bake);
    g.setAttribute("bakeG", world.attributes.bakeG);
    world.dispose();
    mesh.geometry = g;
    return g;
  }

  return { bakeGeometry, bakeMesh, sight, lampCol, direct };
}

// ---- Materials that use the bake ---------------------------------------------------------------------------------------
export const bakeUniforms = {
  uDark: { value: new THREE.Vector2(1, 1) },        // 1 = that dark zone's lamps are on
  uLampCol: { value: new THREE.Color(1, 1, 1) },
  uBakeK: { value: 110 },
};

/** Turns a MeshStandardMaterial into one lit by its vertices' bake. Live lights add only highlights. */
export function withBake(m) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, bakeUniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec3 bake; attribute vec2 bakeG; uniform vec2 uDark; uniform vec3 uLampCol; varying vec3 vBake;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vBake = bake + uLampCol * (bakeG.x * uDark.x + bakeG.y * uDark.y);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBake; uniform float uBakeK;")
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n irradiance += vBake * uBakeK;")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n reflectedLight.directDiffuse *= 0.22;");
  };
  m.customProgramCacheKey = () => "bake";
  return m;
}
