// Belts, lifts, pipes and rails for the 3D view, built from the game's spline points
// (location + arrive/leave tangents per point, the same data the game uses to bend them).
// Belts get a scrolling rubber surface and items riding along at the real tier speed.
import * as THREE from "../../shared/vendor/three-ace.min.js";

export const TIER_RATE = [0, 60, 120, 270, 480, 780, 1200];       // items per minute per belt tier
const CELL = 256;                                                  // metres per merged chunk (lets the camera skip far ones)
const V = (x, y, z) => new THREE.Vector3(x / 100, z / 100, y / 100);   // game cm (x east, y south, z up) -> three metres (y up)

// ---------------- spline sampling ----------------
// pts: [[x,y,z, ax,ay,az, lx,ly,lz], ...] (cm). Older 2D data ([x,y] or [x,y,z]) is joined with straight lines.
export function sampleSpline(pts, z0 = 0) {
  const P = pts.map((p) => ({ p: V(p[0], p[1], p.length > 2 ? p[2] : z0), a: p.length >= 9 ? V(p[3], p[4], p[5]) : null, l: p.length >= 9 ? V(p[6], p[7], p[8]) : null }));
  const out = [];
  for (let i = 0; i + 1 < P.length; i++) {
    const A = P[i], B = P[i + 1], chord = B.p.clone().sub(A.p), len = chord.length();
    if (len < 1e-4) continue;
    const t0 = A.l || chord, t1 = B.a || chord, c = chord.clone().normalize();
    const bent = t0.clone().normalize().dot(c) < 0.9995 || t1.clone().normalize().dot(c) < 0.9995;
    const n = bent ? Math.max(6, Math.min(48, Math.ceil(len / 0.8))) : 1;
    for (let k = i ? 1 : 0; k <= n; k++) {
      const s = k / n, s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
      out.push(A.p.clone().multiplyScalar(h00).addScaledVector(t0, h10).addScaledVector(B.p, h01).addScaledVector(t1, h11));
    }
  }
  return out;
}

// frames along a sampled path: tangent, side, up, distance
function frames(path, seedSide) {
  const F = []; let dist = 0, prevSide = seedSide ? seedSide.clone() : new THREE.Vector3(1, 0, 0);
  const UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    const t = b.clone().sub(a).normalize();
    if (i) dist += path[i].distanceTo(path[i - 1]);
    let side = new THREE.Vector3().crossVectors(t, UP);
    if (side.lengthSq() < 0.01) side.copy(prevSide); else side.normalize();
    if (side.dot(prevSide) < 0 && i && side.lengthSq() < 0.5) side.negate();
    prevSide = side;
    const up = new THREE.Vector3().crossVectors(side, t).normalize();
    F.push({ p: path[i], t, side, up, dist });
  }
  return F;
}

// sweep a 2D profile (list of edges [[s0,u0],[s1,u1], normal [ns,nu], uScale]) along frames into arrays
function sweep(F, profile, out, extra) {
  for (let i = 0; i + 1 < F.length; i++) {
    const A = F[i], B = F[i + 1];
    for (const [[s0, u0], [s1, u1], [ns, nu], uv0, uv1] of profile) {
      const q = (f, s, u) => f.p.clone().addScaledVector(f.side, s).addScaledVector(f.up, u);
      const nA = A.side.clone().multiplyScalar(ns).addScaledVector(A.up, nu), nB = B.side.clone().multiplyScalar(ns).addScaledVector(B.up, nu);
      const v = [[q(A, s0, u0), nA, uv0, A.dist], [q(A, s1, u1), nA, uv1, A.dist], [q(B, s1, u1), nB, uv1, B.dist], [q(B, s0, u0), nB, uv0, B.dist]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [p, n, u, d] = v[k];
        out.pos.push(p.x, p.y, p.z); out.nor.push(n.x, n.y, n.z); out.uv.push(u, d);
        if (extra) extra(out);
      }
    }
  }
}
function geo(o, extraName, size) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(o.pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(o.nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(o.uv, 2));
  if (extraName) g.setAttribute(extraName, new THREE.Float32BufferAttribute(o.x, size));
  g.computeBoundingSphere(); return g;
}

// belt cross-section (metres): rubber on top, a metal channel around it
const BELT_TOP = [[[-0.55, 0], [0.55, 0], [0, 1], 0, 1]];
const BELT_FRAME = [
  [[-0.7, -0.28], [-0.7, 0.13], [-1, 0], 0, 0.4], [[-0.7, 0.13], [-0.55, 0.13], [0, 1], 0, 0.1], [[-0.55, 0.13], [-0.55, 0], [1, 0], 0, 0.1],
  [[0.55, 0], [0.55, 0.13], [-1, 0], 0, 0.1], [[0.55, 0.13], [0.7, 0.13], [0, 1], 0, 0.1], [[0.7, 0.13], [0.7, -0.28], [1, 0], 0, 0.4],
  [[0.7, -0.28], [-0.7, -0.28], [0, -1], 0, 1],
];
// edges run clockwise in (side, up) so the faces point outwards (counter-clockwise ones face in and get culled)
const ring = (r, n) => Array.from({ length: n }, (_, i) => { const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
  return [[Math.cos(a1) * r, Math.sin(a1) * r], [Math.cos(a0) * r, Math.sin(a0) * r], [Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)], (i + 1) / n, i / n]; });
const RAIL = [[-0.78, -0.66], [0.66, 0.78]].flatMap(([a, b]) => [[[a, 0.2], [b, 0.2], [0, 1], 0, 1], [[a, 0], [a, 0.2], [-1, 0], 0, 1], [[b, 0.2], [b, 0], [1, 0], 0, 1]]);
const BALLAST = [[[-1.7, -0.05], [-1.3, 0.06], [-0.3, 1], 0, 0.1], [[-1.3, 0.06], [1.3, 0.06], [0, 1], 0.1, 0.9], [[1.3, 0.06], [1.7, -0.05], [0.3, 1], 0.9, 1]];

// item colours by name (our own simple palette)
const ITEM_COLORS = [[/coal|carbon|petroleum coke/i, 0x2a2a2e], [/iron ore/i, 0x8a4b3c], [/copper ore/i, 0xb8754a], [/limestone|concrete/i, 0xd8d2c2],
  [/caterium/i, 0xd8b25a], [/quartz|crystal|silica/i, 0xe9d8f0], [/sulfur/i, 0xe6d84c], [/bauxite|aluminum|alumin/i, 0xc9cdd3], [/uranium/i, 0x7bd66a],
  [/copper/i, 0xd4884f], [/iron|steel|screw|rod|plate|frame/i, 0x9ea6b0], [/wire|cable/i, 0xc98a52], [/plastic|rubber/i, 0x3d7fb8], [/circuit|computer/i, 0x3aa776],
  [/water/i, 0x4dabf7], [/oil|fuel/i, 0x3a2f3a]];
export function itemColor(name = "") {
  for (const [re, c] of ITEM_COLORS) if (re.test(name)) return c;
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return new THREE.Color().setHSL((h % 360) / 360, 0.45, 0.55).getHex();
}

// ---------------- build everything ----------------
// world: the /world payload; mats: materials; groundAt(x, z): ground height (three metres) for support legs
export function buildLogistics(world, mats, groundAt) {
  const group = new THREE.Group(); group.name = "logistics";
  const uTime = { value: 0 };
  const chunks = new Map();
  const chunk = (p) => { const k = Math.floor(p.x / CELL) + "," + Math.floor(p.z / CELL); if (!chunks.has(k)) chunks.set(k, { top: { pos: [], nor: [], uv: [], x: [] }, frame: { pos: [], nor: [], uv: [] }, pipe: { pos: [], nor: [], uv: [], x: [] }, rail: { pos: [], nor: [], uv: [] }, ballast: { pos: [], nor: [], uv: [] } }); return chunks.get(k); };
  const runs = [], legs = [], sleepers = [], pick = [];
  const leg = (p) => { const g = groundAt(p.x, p.z, p.y - 0.3); if (g != null && p.y - g > 1.2) legs.push([p.x, g, p.z, p.y - 0.3 - g]); };

  const addBelt = (b, path, seed, isLift) => {
    if (path.length < 2) return;
    const F = frames(path, seed);
    const rate = TIER_RATE[b.tier] || 120, speed = rate / 60;                      // 1 item per metre at full rate -> m/s
    const c = chunk(F[0].p);
    const before = c.top.pos.length / 3;
    sweep(F, BELT_TOP, c.top, (o) => o.x.push(speed));
    sweep(F, BELT_FRAME, c.frame);
    pick.push({ kind: isLift ? "lift" : "belt", data: b, chunk: c, from: before, to: c.top.pos.length / 3, F });
    if (!isLift) { let last = -99; F.forEach((f, i) => { if (f.dist - last > 10 || i === F.length - 1) { leg(f.p); last = f.dist; } }); }
    // resample every 0.5 m for the riding items
    const L = F[F.length - 1].dist, step = 0.5, n = Math.max(2, Math.ceil(L / step) + 1), xyz = new Float32Array(n * 4);
    let j = 0;
    for (let k = 0; k < n; k++) {
      const d = Math.min(L, k * step);
      while (j < F.length - 2 && F[j + 1].dist < d) j++;
      const A = F[j], B = F[j + 1], s = (d - A.dist) / Math.max(1e-6, B.dist - A.dist);
      const p = A.p.clone().lerp(B.p, s).addScaledVector(A.up, 0.17);
      xyz[k * 4] = p.x; xyz[k * 4 + 1] = p.y; xyz[k * 4 + 2] = p.z; xyz[k * 4 + 3] = Math.atan2(A.t.x, A.t.z);
    }
    const full = b.perMin != null ? Math.min(1, Math.max(0, b.perMin / rate)) : b.item ? 0.5 : 0;
    const centre = F[Math.floor(F.length / 2)].p;
    runs.push({ xyz, n, step, L, speed, spacing: full > 0 ? 1 / full : 0, phase: Math.random() * 3, color: new THREE.Color(itemColor(b.item)), centre, r: L / 2 + 2 });
  };

  for (const b of world.belts || []) addBelt(b, sampleSpline(b.pts || [], 0));
  // lifts: a straight vertical belt inside an open frame
  const liftFrames = { pos: [], nor: [], uv: [] };
  for (const l of world.lifts || []) {
    const base = V(l.x, l.y, l.z), h = (l.h || 400) / 100, yaw = ((l.yaw || 0) * Math.PI) / 180;
    const seed = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    addBelt(l, [base.clone().add(new THREE.Vector3(0, 0.4, 0)), base.clone().add(new THREE.Vector3(0, h, 0))], seed, true);
    const posts = [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]];
    const bx = new THREE.BoxGeometry(0.18, h + 0.6, 0.18).toNonIndexed();
    for (const [sx, sz] of posts) {
      const g = bx.clone(); g.translate(sx, (h + 0.6) / 2, sz); g.rotateY(yaw); g.translate(base.x, base.y, base.z);
      liftFrames.pos.push(...g.attributes.position.array); liftFrames.nor.push(...g.attributes.normal.array); liftFrames.uv.push(...new Array((g.attributes.position.count) * 2).fill(0));
    }
    for (const y of [0, h + 0.3]) {
      const g = new THREE.BoxGeometry(2.2, 0.3, 2.2).toNonIndexed(); g.translate(0, y + 0.15, 0); g.rotateY(yaw); g.translate(base.x, base.y, base.z);
      liftFrames.pos.push(...g.attributes.position.array); liftFrames.nor.push(...g.attributes.normal.array); liftFrames.uv.push(...new Array((g.attributes.position.count) * 2).fill(0));
    }
  }
  for (const p of world.pipes || []) {
    const path = sampleSpline(p.pts || [], 0); if (path.length < 2) continue;
    const F = frames(path), c = chunk(F[0].p), col = new THREE.Color(itemColor(p.fluid || "water")).lerp(new THREE.Color(0xd8dde4), 0.55);
    const before = c.pipe.pos.length / 3;
    sweep(F, ring((p.mk || 1) > 1 ? 0.55 : 0.42, 12), c.pipe, (o) => o.x.push(col.r, col.g, col.b));
    pick.push({ kind: "pipe", data: p, chunk: c, from: before, to: c.pipe.pos.length / 3, mesh: "pipe" });
    let last = -99; F.forEach((f) => { if (f.dist - last > 12) { leg(f.p); last = f.dist; } });
  }
  for (const r of world.rails || []) {
    const path = sampleSpline(r.pts || [], 0); if (path.length < 2) continue;
    const F = frames(path), c = chunk(F[0].p);
    sweep(F, RAIL, c.rail); sweep(F, BALLAST, c.ballast);
    // a sleeper every 0.7 m
    const L = F[F.length - 1].dist; let j = 0;
    for (let d = 0.35; d < L; d += 0.7) {
      while (j < F.length - 2 && F[j + 1].dist < d) j++;
      const A = F[j], B = F[j + 1], s = (d - A.dist) / Math.max(1e-6, B.dist - A.dist), p = A.p.clone().lerp(B.p, s);
      sleepers.push([p.x, p.y + 0.06, p.z, Math.atan2(A.t.x, A.t.z)]);
    }
    pick.push({ kind: "rail", data: r, F });
  }

  // ---- meshes ----
  // belts/frames/legs have no vertex colours: mats.dark wants them (it would draw black), so use plain copies
  const plain = (c) => { const m = mats.dark.clone(); m.vertexColors = false; m.color.set(c); return m; };
  const frameMat = plain(0xa7adb5), legMat = plain(0x8d939b);
  const beltMat = plain(0xffffff);
  beltMat.map = mats.beltTex; beltMat.roughness = 0.85; beltMat.metalness = 0.05; beltMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aSpeed; uniform float uTime;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv.y -= uTime * aSpeed;\n#endif");
  };
  beltMat.customProgramCacheKey = () => "belt";
  const pipeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.55 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0xb9bec6, roughness: 0.3, metalness: 0.85 });
  const ballastMat = new THREE.MeshStandardMaterial({ color: 0x5b5852, roughness: 1 });
  const meshes = [];
  for (const c of chunks.values()) {
    const add = (o, mat, extra, size, kind) => { if (!o.pos.length) return; const m = new THREE.Mesh(geo(o, extra, size), mat); m.castShadow = kind !== "ballast"; m.receiveShadow = true; m.userData.kind = kind; group.add(m); meshes.push(m); return m; };
    c.topMesh = add(c.top, beltMat, "aSpeed", 1, "belt");
    add(c.frame, frameMat, null, 0, "frame");
    c.pipeMesh = add(c.pipe, pipeMat, "color", 3, "pipe");
    add(c.rail, railMat, null, 0, "rail");
    add(c.ballast, ballastMat, null, 0, "ballast");
  }
  if (liftFrames.pos.length) { const m = new THREE.Mesh(geo(liftFrames), frameMat); m.castShadow = m.receiveShadow = true; group.add(m); }
  // support legs and sleepers as instances
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
  if (legs.length) {
    const g = new THREE.CylinderGeometry(0.16, 0.22, 1, 8); g.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(g, legMat, legs.length);
    legs.forEach(([x, y, z, h], i) => im.setMatrixAt(i, m4.compose(p.set(x, y, z), q.identity(), s.set(1, h, 1))));
    im.castShadow = true; group.add(im);
  }
  if (sleepers.length) {
    const g = new THREE.BoxGeometry(2.5, 0.14, 0.26); g.translate(0, 0.07, 0);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0x6e655a, roughness: 0.95 }), sleepers.length);
    sleepers.forEach(([x, y, z, a], i) => im.setMatrixAt(i, m4.compose(p.set(x, y, z), q.setFromAxisAngle(UPV, a), s.set(1, 1, 1))));
    im.receiveShadow = true; group.add(im);
  }

  // ---- riding items: one instanced mesh, refilled each frame near the camera ----
  const CAP = 12000;
  const ig = new THREE.BoxGeometry(0.42, 0.3, 0.42); ig.translate(0, 0.15, 0);
  const items = new THREE.InstancedMesh(ig, new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2 }), CAP);
  items.instanceMatrix.setUsage(THREE.DynamicDrawUsage); items.count = 0; items.frustumCulled = false; items.castShadow = true;
  items.setColorAt(0, new THREE.Color()); group.add(items);
  const e = items.instanceMatrix.array;
  function update(t, cam, range) {
    uTime.value = t;
    let n = 0;
    const r2 = range * range;
    for (const R of runs) {
      if (!R.spacing) continue;
      const dx = R.centre.x - cam.x, dy = R.centre.y - cam.y, dz = R.centre.z - cam.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) - R.r;
      if (d > range || d * d > r2) continue;
      let pos = (t * R.speed + R.phase) % R.spacing;
      for (; pos < R.L && n < CAP; pos += R.spacing) {
        const k = Math.min(R.n - 1, Math.round(pos / R.step)), o = k * 4, a = R.xyz[o + 3], c = Math.cos(a), s2 = Math.sin(a), b = n * 16;
        e[b] = c; e[b + 1] = 0; e[b + 2] = -s2; e[b + 3] = 0; e[b + 4] = 0; e[b + 5] = 1; e[b + 6] = 0; e[b + 7] = 0;
        e[b + 8] = s2; e[b + 9] = 0; e[b + 10] = c; e[b + 11] = 0; e[b + 12] = R.xyz[o]; e[b + 13] = R.xyz[o + 1]; e[b + 14] = R.xyz[o + 2]; e[b + 15] = 1;
        if (R.colorDirty !== false || items.count <= n) items.setColorAt(n, R.color);
        n++;
      }
    }
    items.count = n; items.instanceMatrix.needsUpdate = true; if (items.instanceColor) items.instanceColor.needsUpdate = true;
  }
  // rails as evenly spaced points (every 2 m), for snapping trains onto them
  const even = (path) => { const out = [path[0]]; for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], n = Math.max(1, Math.ceil(a.distanceTo(b) / 2)); for (let k = 1; k <= n; k++) out.push(a.clone().lerp(b, k / n)); } return out; };
  return { group, update, pick, runs, rails: (world.rails || []).map((r) => sampleSpline(r.pts || [], 0)).filter((p) => p.length > 1).map(even), meshes };
}
