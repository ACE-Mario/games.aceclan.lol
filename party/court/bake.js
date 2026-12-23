// ACE Kangaroo Court light baking, in the ACE Senseless way: the courtroom never moves, so the light from its lamps
// and windows is worked out once at load and stored on every vertex. Each vertex gets:
//   - direct light from every lamp in range, with a shadow test against the big furniture (boxes),
//   - corner shading (ambient occlusion) from short rays against the same boxes and the room's walls,
//   - a warm/cool sky fill (brighter facing up, darker facing down) and a little bounce off the floor.
// Only a couple of live lights stay (for the people and for highlights), so weak graphics cards keep 60 fps.
import * as THREE from "../../shared/vendor/three-ace.min.js";

/** lights: [{ p: [x,y,z], color, k, range, down (0..1 how much it throws downwards) }]
 *  boxes: [{ min: [x,y,z], max: [x,y,z] }] occluders; room: { min, max } (walls, floor, ceiling) */
export function makeBaker({ lights, boxes, room, sky = "#ffe6c4", ground = "#3a2616", skyK = 0.12, groundK = 0.06 }) {
  const L = lights.map(l => ({ ...l, c: new THREE.Color(l.color || "#ffe2b8") }));
  const skyC = new THREE.Color(sky).multiplyScalar(skyK), groundC = new THREE.Color(ground).multiplyScalar(groundK);

  // segment p -> q blocked by any box? (slab test, ignoring hits right at the ends)
  function blocked(px, py, pz, qx, qy, qz) {
    const dx = qx - px, dy = qy - py, dz = qz - pz;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      let t0 = 0.002, t1 = 0.998;
      let ok = true;
      for (let a = 0; a < 3 && ok; a++) {
        const o = a === 0 ? px : a === 1 ? py : pz, d = a === 0 ? dx : a === 1 ? dy : dz;
        const lo = b.min[a], hi = b.max[a];
        if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) ok = false; continue; }
        let ta = (lo - o) / d, tb = (hi - o) / d;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) ok = false;
      }
      if (ok) return true;
    }
    return false;
  }

  // the nearest hit along a short ray (boxes and room planes), as a fraction of len, or 1
  function hit(px, py, pz, dx, dy, dz, len) {
    let best = 1;
    for (let a = 0; a < 3; a++) {                  // room planes
      const o = a === 0 ? px : a === 1 ? py : pz, d = (a === 0 ? dx : a === 1 ? dy : dz) * len;
      if (d > 1e-6) best = Math.min(best, (room.max[a] - o) / d);
      else if (d < -1e-6) best = Math.min(best, (room.min[a] - o) / d);
    }
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      let t0 = 0.01, t1 = best;
      let ok = true;
      for (let a = 0; a < 3 && ok; a++) {
        const o = a === 0 ? px : a === 1 ? py : pz, d = (a === 0 ? dx : a === 1 ? dy : dz) * len;
        if (Math.abs(d) < 1e-9) { if (o < b.min[a] || o > b.max[a]) ok = false; continue; }
        let ta = (b.min[a] - o) / d, tb = (b.max[a] - o) / d;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) ok = false;
      }
      if (ok && t0 < best) best = t0;
    }
    return Math.max(0, best);
  }

  // AO directions: a fixed spread over the hemisphere around +Z, turned to each normal
  const DIRS = [];
  for (let i = 0; i < 10; i++) {
    const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 10);
    DIRS.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r)]);
  }
  const tmpT = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpN = new THREE.Vector3();

  function occlusion(px, py, pz, nx, ny, nz) {
    tmpN.set(nx, ny, nz);
    tmpT.set(Math.abs(ny) < 0.9 ? 0 : 1, Math.abs(ny) < 0.9 ? 1 : 0, 0).cross(tmpN).normalize();
    tmpB.crossVectors(tmpN, tmpT);
    let occ = 0;
    const len = 1.1;
    for (const [a, b, c] of DIRS) {
      const dx = tmpT.x * a + tmpB.x * b + nx * c, dy = tmpT.y * a + tmpB.y * b + ny * c, dz = tmpT.z * a + tmpB.z * b + nz * c;
      const t = hit(px + nx * 0.02, py + ny * 0.02, pz + nz * 0.02, dx, dy, dz, len);
      occ += (1 - t) * (1 - t);
    }
    return 1 - 0.85 * occ / DIRS.length;
  }

  function lightAt(px, py, pz, nx, ny, nz, out) {
    out.setRGB(0, 0, 0);
    const ox = px + nx * 0.03, oy = py + ny * 0.03, oz = pz + nz * 0.03;
    for (const l of L) {
      const lx = l.p[0] - px, ly = l.p[1] - py, lz = l.p[2] - pz;
      const d = Math.hypot(lx, ly, lz);
      const range = l.range || 12;
      if (d > range || d < 1e-4) continue;
      const lam = (lx * nx + ly * ny + lz * nz) / d;
      if (lam <= 0) continue;
      const cone = l.down ? (1 - l.down) + l.down * Math.max(0, -ly / d) ** 0.7 : 1;
      if (cone <= 0.001) continue;
      const win = (1 - (d / range) ** 4) ** 2;
      const att = win / (1 + (d / (l.r0 || 2.2)) ** 2);
      if (blocked(ox, oy, oz, l.p[0], l.p[1], l.p[2])) continue;
      const k = (l.k || 1) * lam * cone * att;
      out.r += l.c.r * k; out.g += l.c.g * k; out.b += l.c.b * k;
    }
    return out;
  }

  const c = new THREE.Color();
  /** Write a "bake" vec3 attribute on a geometry whose positions/normals are in world space (returns the array). */
  function bakeWorld(geo, { aoK = 1, k = 1, fill = 1 } = {}) {
    const pos = geo.attributes.position, nor = geo.attributes.normal, n = pos.count;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      lightAt(px, py, pz, nx, ny, nz, c);
      const ao = 1 - (1 - occlusion(px, py, pz, nx, ny, nz)) * aoK;
      const h = ny * 0.5 + 0.5;
      // sky fill + floor bounce (the floor is lit, so anything facing down picks up a warm glow)
      const fr = (groundC.r + (skyC.r - groundC.r) * h) * fill, fg = (groundC.g + (skyC.g - groundC.g) * h) * fill, fb = (groundC.b + (skyC.b - groundC.b) * h) * fill;
      let r = c.r * k + fr, g = c.g * k + fg, b = c.b * k + fb;
      const lum = (r + g + b) / 3, soft = 1 / (1 + lum / 2.2);          // roll off hot spots right under a lamp
      out[i * 3] = r * ao * soft; out[i * 3 + 1] = g * ao * soft; out[i * 3 + 2] = b * ao * soft;
    }
    return out;
  }

  /** Bake a still mesh in place (its geometry gets a "bake" attribute; positions stay local). */
  function bakeMesh(mesh, opts) {
    mesh.updateWorldMatrix(true, false);
    const world = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    if (!world.attributes.normal) world.computeVertexNormals();
    const arr = bakeWorld(world, opts);
    world.dispose();
    mesh.geometry.setAttribute("bake", new THREE.BufferAttribute(arr, 3));
  }

  return { bakeMesh, bakeWorld, lightAt, blocked };
}

export const bakeUniforms = { uBakeK: { value: 1 }, uLiveK: { value: 0.18 } };

/** A MeshStandardMaterial lit by its vertices' bake (live lights only add a little, mostly highlights). */
export function withBake(m) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, bakeUniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 bake; varying vec3 vBake;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBake = bake;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBake; uniform float uBakeK; uniform float uLiveK;")
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\n irradiance = irradiance * uLiveK + vBake * 3.14159 * uBakeK;")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n reflectedLight.directDiffuse *= uLiveK;");
  };
  m.customProgramCacheKey = () => "court-bake";
  return m;
}

/** Lathed shapes that close at the axis (the drinking glasses, the jug) get zero-length normals there, and a single
 *  NaN pixel from one of them spreads through the bloom blur into a black screen. Point any broken normal up. */
export function fixNormals(root) {
  root.traverse(o => {
    const n = o.geometry && o.geometry.attributes && o.geometry.attributes.normal;
    if (!n) return;
    let bad = 0;
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i), y = n.getY(i), z = n.getZ(i), l = Math.hypot(x, y, z);
      if (!(l > 1e-4)) { n.setXYZ(i, 0, 1, 0); bad++; } else if (Math.abs(l - 1) > 1e-3) n.setXYZ(i, x / l, y / l, z / l);
    }
    if (bad) n.needsUpdate = true;
  });
}

/** A safety net under the bloom: every court material clamps its output and turns a NaN into black for that one pixel,
 *  so one bad pixel (a tiny glossy highlight overflowing, a broken normal) can't spread through the blur and black
 *  out the whole screen. Chains onto any onBeforeCompile the material already has; each material is done once. */
const guarded = new WeakSet();
export function guardMaterials(root) {
  root.traverse(o => {
    const list = !o.material ? [] : Array.isArray(o.material) ? o.material : [o.material];
    for (const m of list) {
      if (guarded.has(m) || !m.isMaterial) continue;
      guarded.add(m);
      const before = m.onBeforeCompile, key = m.customProgramCacheKey;
      m.onBeforeCompile = (sh, r) => {
        if (before) before.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace("#include <dithering_fragment>",
          "#include <dithering_fragment>\n if (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);\n gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(48.0));");
      };
      m.customProgramCacheKey = () => (key ? key.call(m) : "") + "|court-safe";
      m.needsUpdate = true;
    }
  });
}
