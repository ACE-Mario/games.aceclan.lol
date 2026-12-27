// ACE Hangout light baking (the Senseless approach, see party/senseless/bake.js and hangout/STYLE.md).
// Live point and spot lights cost on every pixel of every frame, and the rooms have many of them. Instead, when a room
// is built, the light each of its point/spot lights throws on everything that stands still is worked out once and stored
// on the vertices ("aceBake"), with:
//   - the same maths three.js uses for those lights (colour x intensity x angle x distance fall-off, spot cones), so a
//     room looks as it did, only without the per-pixel cost;
//   - shadows from tall solid blocks (walls, pillars, bookcases) between the light and the surface, on Medium/High;
//   - soft corner shading: floors darken next to blocks, walls at their foot, undersides a little.
// The baked lights are then switched off. A small pool of real lights (makeLightPool) sits on the lamps nearest the
// player, so people and moving things are still lit and shiny things still get their highlights; on baked surfaces
// that pool only adds a quarter of its light (the bake already has the rest).
// Not baked: anything marked userData.live (kit.moving), instanced and skinned meshes, non-standard materials (canvases,
// glow), and the export mode (?export=1, the Minecraft/Roblox exporter reads the original shapes).
import * as THREE from "../shared/vendor/three-ace.min.js";

const POOL_K = 0.25;
const patched = new WeakSet();
const poolK = { value: POOL_K };
const bakeK = { value: 1 };   // whole-room bake strength (kit.bakeScale): a cinema dims its baked lamps for a film
export function setBakeScale(k) { bakeK.value = Math.max(0, +k || 0); }

/** Make a standard material use the bake (in place, so rooms that change its colour at runtime still can). Meshes
 *  without the bake attribute get the default (0, 0, 0, 1) = "not baked" and look exactly as before. */
function patchMaterial(m) {
  if (patched.has(m)) return;
  patched.add(m);
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.defaultAttributeValues = { ...(m.defaultAttributeValues || {}), aceBake: [0, 0, 0, 1] };
  m.onBeforeCompile = function (sh, r) {
    if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev.call(this, sh, r);
    sh.uniforms.uPoolK = poolK; sh.uniforms.uBakeK = bakeK;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aceBake; varying vec3 vBake; varying float vAo; varying float vBaked;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBaked = step(aceBake.w, 0.0); vBake = aceBake.rgb; vAo = mix(1.0, -aceBake.w, vBaked);");
    const begin = THREE.ShaderChunk.lights_fragment_begin.replace(
      "#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )",
      "reflectedLight.directDiffuse *= mix(1.0, uPoolK * uBakeK, vBaked);\n#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBake; varying float vAo; varying float vBaked; uniform float uPoolK; uniform float uBakeK;")
      .replace("#include <lights_fragment_begin>", begin)
      .replace("#include <lights_fragment_maps>", "#include <lights_fragment_maps>\nirradiance = irradiance * vAo + vBake * uBakeK;");
  };
  m.customProgramCacheKey = function () { return (prevKey && prevKey !== THREE.Material.prototype.customProgramCacheKey ? prevKey.call(this) : "") + "|acebake"; };
  m.needsUpdate = true;
}

// ---- Cutting big triangles so the light has vertices to land on -------------------------------------------------------
function tessellate(geo, scale, maxLen) {
  const max2 = (maxLen / scale) ** 2;
  // quick check on the triangles as they are: nothing to cut keeps the geometry (and its index) as it is
  {
    const P = geo.attributes.position, I = geo.index, n = I ? I.count : P.count;
    let need = false;
    const at = k => (I ? I.getX(k) : k);
    for (let i = 0; i + 2 < n && !need; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = at(i + e), b = at(i + (e + 1) % 3);
        const dx = P.getX(a) - P.getX(b), dy = P.getY(a) - P.getY(b), dz = P.getZ(a) - P.getZ(b);
        if (dx * dx + dy * dy + dz * dz > max2) { need = true; break; }
      }
    }
    if (!need) return geo.clone();
  }
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const names = Object.keys(g.attributes).filter(n => n !== "aceBake");
  const attrs = names.map(n => g.attributes[n]);
  const pos = g.attributes.position, n = pos.count;
  const out = attrs.map(() => []);
  const vert = i => attrs.map(a => { const v = []; for (let k = 0; k < a.itemSize; k++) v.push(a.array[i * a.itemSize + k]); return v; });
  const mid = (A, B) => A.map((va, j) => {
    const r = va.map((x, k) => (x + B[j][k]) / 2);
    if (names[j] === "normal") { const l = Math.hypot(r[0], r[1], r[2]) || 1; r[0] /= l; r[1] /= l; r[2] /= l; }
    return r;
  });
  const d2 = (A, B) => { const p = A[0], q = B[0]; return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; };
  let budget = 60000;
  const emit = (A, B, C, depth) => {
    const ab = d2(A, B), bc = d2(B, C), ca = d2(C, A), m = Math.max(ab, bc, ca);
    // only cut triangles that are big both ways: long thin ones (beams, rails, trims) keep their shape
    const p = A[0], q = B[0], r = C[0];
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);   // twice the area
    const thin = area2 / Math.sqrt(m) < Math.sqrt(max2) * 0.35;
    if (m > max2 && !thin && depth < 12 && budget > 0) {
      budget--;
      if (m === ab) { const M = mid(A, B); emit(A, M, C, depth + 1); emit(M, B, C, depth + 1); }
      else if (m === bc) { const M = mid(B, C); emit(A, B, M, depth + 1); emit(A, M, C, depth + 1); }
      else { const M = mid(C, A); emit(A, B, M, depth + 1); emit(M, B, C, depth + 1); }
      return;
    }
    for (const V of [A, B, C]) V.forEach((v, j) => { for (const x of v) out[j].push(x); });
  };
  for (let i = 0; i < n; i += 3) emit(vert(i), vert(i + 1), vert(i + 2), 0);
  const res = new THREE.BufferGeometry();
  names.forEach((nm, j) => res.setAttribute(nm, new THREE.BufferAttribute(new Float32Array(out[j]), attrs[j].itemSize, attrs[j].normalized)));
  res.groups = [];                         // multi-material groups don't survive the cut: those meshes aren't cut (see bakeMesh)
  res.userData = { ...geo.userData };
  g.dispose();
  return res;
}

// ---- The baker for one room ------------------------------------------------------------------------------------------
/** R: a built room (kit.js). opts: {quality, shadows}. Returns {bakeAll(), bakeObject(o), lamps}. */
export function makeBaker(R, { quality = "medium" } = {}) {
  const maxLen = quality === "low" ? 1.2 : 0.8;
  const shadows = quality !== "low";
  const lamps = [];
  const _v = new THREE.Vector3(), _t = new THREE.Vector3();

  function collectLamps() {
    lamps.length = 0;
    R.root.updateMatrixWorld(true);
    R.root.traverse(o => {
      if (!(o.isPointLight || o.isSpotLight) || o.userData.live || !o.userData.bake) return;
      if (!o.userData.bakeIntensity) o.userData.bakeIntensity = o.intensity;
      o.getWorldPosition(_v);
      const c = o.color.clone().multiplyScalar(o.userData.bakeIntensity);
      const L = { light: o, x: _v.x, y: _v.y, z: _v.z, c, dist: o.distance, decay: o.decay, spot: null };
      if (o.isSpotLight) {
        o.target.getWorldPosition(_t);
        const dir = _t.sub(_v).normalize();
        L.spot = { dx: dir.x, dy: dir.y, dz: dir.z, cone: Math.cos(o.angle), pen: Math.cos(o.angle * (1 - o.penumbra)) };
      }
      L.reach = o.distance > 0 ? o.distance : Math.sqrt(Math.max(c.r, c.g, c.b) / 0.004);   // where it fades under ~0.4%
      lamps.push(L);
      o.userData.baked = true;
      o.visible = false;
    });
  }

  // tall solid blocks throw shadows (walls, pillars, shelves); low furniture doesn't
  const occ = () => R.blocks.filter(b => b.h >= 1.4 && b.hw > 0.05 && b.hd > 0.05);
  let occluders = [];
  function blocked(px, py, pz, L) {
    const dx = L.x - px, dy = L.y - py, dz = L.z - pz;
    for (const b of occluders) {
      // skip the block the point is on or in (its own wall or shelf)
      if (Math.abs(px - b.x) <= b.hw + 0.03 && Math.abs(pz - b.z) <= b.hd + 0.03 && py <= b.h + 0.03) continue;
      // skip blocks the lamp is in (a lamp in a wall sconce)
      if (Math.abs(L.x - b.x) <= b.hw + 0.02 && Math.abs(L.z - b.z) <= b.hd + 0.02 && L.y <= b.h + 0.02) continue;
      // segment vs box (slabs)
      let t0 = 0, t1 = 1;
      const slab = (o, d, lo, hi) => {
        if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
        let a = (lo - o) / d, c = (hi - o) / d;
        if (a > c) [a, c] = [c, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, c);
        return t0 <= t1;
      };
      if (slab(px, dx, b.x - b.hw, b.x + b.hw) && slab(pz, dz, b.z - b.hd, b.z + b.hd) && slab(py, dy, -1, b.h)) return true;
    }
    return false;
  }

  // corner shading against the blocks' footprints
  function occlusion(px, py, pz, nx, ny, nz) {
    let ao = 1;
    if (ny > 0.6) {                                   // floors and table tops: darker next to things standing on them
      for (const b of R.blocks) {
        if (b.h < py + 0.12) continue;               // only things taller than the surface
        const ex = Math.max(Math.abs(px - b.x) - b.hw, 0), ez = Math.max(Math.abs(pz - b.z) - b.hd, 0);
        const d = Math.hypot(ex, ez);
        if (d < 0.001) continue;                     // under it / on it
        if (d < 1) ao *= 1 - 0.42 * Math.exp(-d / 0.28);
      }
    } else if (Math.abs(ny) <= 0.6) {                 // walls and sides: darker at their foot
      ao *= 1 - 0.38 * Math.exp(-Math.max(0, py) / 0.3);
      if (R.height) ao *= 1 - 0.22 * Math.exp(-Math.max(0, R.height - py) / 0.3);
    } else ao *= 0.88;                                // undersides
    return Math.max(0.35, ao);
  }

  function irradiance(px, py, pz, nx, ny, nz, out) {
    out[0] = out[1] = out[2] = 0;
    for (const L of lamps) {
      let lx = L.x - px, ly = L.y - py, lz = L.z - pz;
      const d = Math.hypot(lx, ly, lz);
      if (d > L.reach || d < 1e-4) continue;
      lx /= d; ly /= d; lz /= d;
      const dot = lx * nx + ly * ny + lz * nz;
      if (dot <= 0) continue;
      let att = 1 / Math.max(Math.pow(d, L.decay), 0.01);
      if (L.dist > 0) { const q = Math.min(1, Math.max(0, 1 - (d / L.dist) ** 4)); att *= q * q; }
      if (L.spot) {
        const a = -(lx * L.spot.dx + ly * L.spot.dy + lz * L.spot.dz);
        const s = L.spot.pen > L.spot.cone ? Math.min(1, Math.max(0, (a - L.spot.cone) / (L.spot.pen - L.spot.cone))) : (a >= L.spot.cone ? 1 : 0);
        att *= s * s * (3 - 2 * s);
      }
      const k = dot * att;
      if (k < 1e-4) continue;
      if (shadows && occluders.length && blocked(px + nx * 0.04, py + ny * 0.04, pz + nz * 0.04, L)) continue;
      out[0] += L.c.r * k; out[1] += L.c.g * k; out[2] += L.c.b * k;
    }
  }

  const skip = o => { for (let p = o; p && p !== R.root.parent; p = p.parent) if (p.userData.live || p.userData.noBake) return true; return false; };
  const bakeable = m => m && m.isMeshStandardMaterial && !m.userData.glow;
  const tmp = [0, 0, 0], nm = new THREE.Matrix3();

  function bakeMesh(mesh) {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.isSkinnedMesh || !mesh.geometry?.attributes?.position || !mesh.geometry.attributes.normal) return 0;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!mats.every(bakeable) || skip(mesh)) return 0;
    mesh.updateWorldMatrix(true, false);
    let geo = mesh.geometry;
    if (!geo.userData.aceBaked) {
      const s = mesh.matrixWorld.getMaxScaleOnAxis() || 1;
      geo = mats.length === 1 ? tessellate(geo, s, maxLen) : geo.clone();
      geo.userData.aceBaked = true;
      mesh.geometry = geo;            // each mesh gets its own copy (the light depends on where it stands)
    }
    const pos = geo.attributes.position, nor = geo.attributes.normal, n = pos.count;
    const out = new Float32Array(n * 4);
    nm.getNormalMatrix(mesh.matrixWorld);
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      q.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      irradiance(p.x, p.y, p.z, q.x, q.y, q.z, tmp);
      const ao = occlusion(p.x, p.y, p.z, q.x, q.y, q.z);
      out[i * 4] = tmp[0] * ao; out[i * 4 + 1] = tmp[1] * ao; out[i * 4 + 2] = tmp[2] * ao;
      out[i * 4 + 3] = -ao;           // negative w = baked (see patchMaterial)
    }
    geo.setAttribute("aceBake", new THREE.BufferAttribute(out, 4));
    mats.forEach(patchMaterial);
    return n;
  }

  function bakeObject(o) {
    let verts = 0;
    o.updateMatrixWorld(true);
    o.traverse(m => { verts += bakeMesh(m); });
    return verts;
  }

  return {
    lamps,
    bakeAll() {
      const t0 = performance.now();
      collectLamps();
      occluders = shadows ? occ() : [];
      if (!R.height) R.root.traverse(o => { if (o.userData.ceilingH) R.height = o.userData.ceilingH; });
      // no baked lamps (an outdoor room whose light all changes, like the Town Square): nothing to bake, and corner
      // shading alone isn't worth cutting up every big surface
      const verts = lamps.length ? bakeObject(R.root) : 0;
      R.bakeStats = { lamps: lamps.length, verts, ms: Math.round(performance.now() - t0) };
      return R.bakeStats;
    },
    bakeObject(o) { if (!lamps.length) collectLamps(); return lamps.length ? bakeObject(o) : 0; },
  };
}

// ---- The live light pool ---------------------------------------------------------------------------------------------
/** A fixed number of point lights (so shaders never recompile) placed on the baked lamps nearest to a point. */
export function makeLightPool(scene, size = 3) {
  const pool = Array.from({ length: size }, () => {
    const L = new THREE.PointLight("#ffffff", 0, 10, 2);
    L.userData = { lamp: null, k: 0, gfxSkip: true };
    scene.add(L);
    return L;
  });
  let lamps = [], t = 0, on = size;
  return {
    pool,
    setLamps(list) { lamps = list || []; pool.forEach(L => { L.userData.lamp = null; L.userData.k = 0; L.intensity = 0; }); t = 0; },
    /** How many pool lights may be on (the graphics setting). */
    setSize(k) { on = Math.max(0, Math.min(size, k)); },
    update(dt, x, y, z) {
      t -= dt;
      if (t <= 0) {
        t = 0.3;
        const want = lamps.map(L => [L, (L.x - x) ** 2 + (L.y - y) ** 2 * 0.3 + (L.z - z) ** 2]).filter(a => a[1] < (a[0].reach + 2) ** 2)
          .sort((a, b) => a[1] - b[1]).slice(0, on).map(a => a[0]);
        const keep = new Set();
        pool.forEach(L => { if (L.userData.lamp && want.includes(L.userData.lamp)) keep.add(L.userData.lamp); else L.userData.lamp = null; });
        const free = want.filter(l => !keep.has(l));
        pool.forEach(L => {
          if (L.userData.lamp || !free.length) return;
          const l = free.shift();
          L.userData.lamp = l; L.userData.k = 0;
          L.position.set(l.x, l.y, l.z);
          L.color.copy(l.light.color);
          L.userData.full = l.light.userData.bakeIntensity;
          L.distance = l.dist; L.decay = l.decay;
        });
      }
      for (const L of pool) {
        const want = L.userData.lamp ? 1 : 0;
        L.userData.k += (want - L.userData.k) * Math.min(1, dt * 4);
        L.intensity = (L.userData.full || 0) * L.userData.k;
      }
    },
  };
}
