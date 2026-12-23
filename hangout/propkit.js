// Hangout copy of ACE Senseless's prop kit (party/senseless/propkit.js), used by kit.rbox / kit.model / kit.pk.
// ACE Senseless prop kit: small modelling helpers shared by props.js (things) and decor.js (static dressing).
// Everything is made from code: rounded boxes with real bevels (so edges catch the light), lathe profiles,
// bolts, and a merge that turns many parts into one geometry per material, so a keypad is 3 draw calls, not 30.

/** Build the kit for a THREE namespace. Cached per THREE, so calling it per thing is free. */
const kits = new WeakMap();
export function propKit(THREE) {
  if (kits.has(THREE)) return kits.get(THREE);
  const V3 = THREE.Vector3, M4 = THREE.Matrix4, Q = THREE.Quaternion, E = THREE.Euler;

  /** A box w x h x d with every edge and corner rounded by r (seg steps per quarter round). Smooth normals. */
  function rbox(w, h, d, r = 0.015, seg = 2, step = 0.5) {
    r = Math.max(0.0005, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
    if (r < 0.013) seg = 1;                     // a small round-over needs only one step
    const size = [w, h, d];
    // flat middles are split into ~step quads so per-vertex baked light has something to shade
    const mid = size.map(sz => Math.max(1, Math.ceil((sz - 2 * r) / step)));
    const N = mid.map(m => seg * 2 + m);
    const g = new THREE.BoxGeometry(1, 1, 1, N[0], N[1], N[2]);
    const pos = g.attributes.position, nor = g.attributes.normal;
    const half = [w / 2 - r, h / 2 - r, d / 2 - r];
    const dir = [0, 0, 0], out = [0, 0, 0];
    for (let i = 0; i < pos.count; i++) {
      for (let a = 0; a < 3; a++) {
        const u = pos.getComponent(i, a);
        const k = Math.round((u + 0.5) * N[a]);
        if (k <= seg) { const f = Math.tan((1 - k / seg) * Math.PI / 4); out[a] = -half[a]; dir[a] = -f; }
        else if (k >= N[a] - seg) { const f = Math.tan(((k - (N[a] - seg)) / seg) * Math.PI / 4); out[a] = half[a]; dir[a] = f; }
        else { out[a] = -half[a] + 2 * half[a] * (k - seg) / mid[a]; dir[a] = 0; }
      }
      const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      for (let a = 0; a < 3; a++) {
        const n = dir[a] / l;
        pos.setComponent(i, a, out[a] + n * r);
        nor.setComponent(i, a, n);
      }
    }
    return g;
  }

  /** A solid of revolution from [radius, y] pairs (bottom to top), seg sides. */
  function lathe(points, seg = 24, phiStart = 0, phiLen = Math.PI * 2) {
    return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(Math.max(0.0001, x), y)), seg, phiStart, phiLen);
  }

  /** A cylinder along Y, with an optional small bevel on both rims (b). */
  function cyl(r, h, seg = 20, b = 0) {
    if (!b) return new THREE.CylinderGeometry(r, r, h, seg, Math.max(1, Math.ceil(h / 0.5)));
    const y = h / 2;
    return lathe([[0, -y], [r - b, -y], [r, -y + b], [r, y - b], [r - b, y], [0, y]], seg);
  }

  /** A hex bolt head lying on a surface facing +Z, centred at the origin. */
  function bolt(r = 0.018, h = 0.012) {
    const g = lathe([[0, 0], [r, 0], [r, h * 0.7], [r * 0.75, h], [0, h]], 6);
    return g.rotateX(Math.PI / 2);
  }

  /** A transform from position, euler rotation (radians) and scale. */
  function T(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    return new M4().compose(new V3(x, y, z), new Q().setFromEuler(new E(rx, ry, rz)), new V3(sx, sy, sz));
  }

  /** Turn every part's UVs into world-size box projection (density = texture repeats per metre). */
  function boxUV(g, density = 1, off = 0) {
    const p = g.attributes.position, n = g.attributes.normal;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      let u, v;
      if (ax >= ay && ax >= az) { u = p.getZ(i) * Math.sign(n.getX(i) || 1); v = p.getY(i); }
      else if (ay >= az) { u = p.getX(i); v = p.getZ(i) * Math.sign(n.getY(i) || 1); }
      else { u = -p.getX(i) * Math.sign(n.getZ(i) || 1) * -1; v = p.getY(i); }
      uv[i * 2] = u * density + off; uv[i * 2 + 1] = v * density + off;
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return g;
  }

  /** Planar UVs on the XY plane: maps rect [x0..x1]x[y0..y1] (metres) to uv rect [u0..u1]x[v0..v1]. */
  function planarUV(g, x0, y0, x1, y1, u0, v0, u1, v1) {
    const p = g.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const fx = (p.getX(i) - x0) / (x1 - x0), fy = (p.getY(i) - y0) / (y1 - y0);
      uv[i * 2] = u0 + Math.max(0, Math.min(1, fx)) * (u1 - u0);
      uv[i * 2 + 1] = v0 + Math.max(0, Math.min(1, fy)) * (v1 - v0);
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return g;
  }

  /** Merge [geometry, matrix?] parts into one indexed geometry (position, normal, uv). Disposes the parts. */
  function merge(parts) {
    let nv = 0, ni = 0;
    const ready = parts.filter(Boolean).map(p => {
      const [g0, m] = Array.isArray(p) ? p : [p, null];
      const g = g0.index ? g0 : g0.toNonIndexed();
      if (m) g.applyMatrix4(m);
      if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.attributes.normal) g.computeVertexNormals();
      nv += g.attributes.position.count;
      ni += g.index ? g.index.count : g.attributes.position.count;
      return g;
    });
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2);
    const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0;
    for (const g of ready) {
      const c = g.attributes.position.count;
      P.set(g.attributes.position.array, vo * 3);
      N.set(g.attributes.normal.array, vo * 3);
      U.set(g.attributes.uv.array, vo * 2);
      if (g.index) for (let k = 0; k < g.index.count; k++) I[io++] = g.index.array[k] + vo;
      else for (let k = 0; k < c; k++) I[io++] = k + vo;
      vo += c;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(P, 3));
    out.setAttribute("normal", new THREE.BufferAttribute(N, 3));
    out.setAttribute("uv", new THREE.BufferAttribute(U, 2));
    out.setIndex(new THREE.BufferAttribute(I, 1));
    out.computeBoundingSphere();
    return out;
  }

  /** Collects parts per material key and gives back one mesh per key. */
  function builder() {
    const bins = new Map();
    return {
      add(key, geo, m) { if (!bins.has(key)) bins.set(key, []); bins.get(key).push([geo, m || null]); return this; },
      /** mats: key -> material; uv: key -> box UV density (0 keeps the part's own UVs). */
      meshes(mats, uv = {}) {
        const out = {};
        uv = { hazard: 2.5, ...uv };
        for (const [key, parts] of bins) {
          const g = merge(parts);
          if (uv[key]) boxUV(g, uv[key]);
          const mesh = new THREE.Mesh(g, mats[key]);
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.name = key;
          out[key] = mesh;
        }
        return out;
      },
    };
  }

  /** A canvas texture (sRGB, mipmapped) with a redraw(fn) helper. */
  function canvasTex(w, h, draw) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.redraw = fn => { fn(c.getContext("2d"), w, h); t.needsUpdate = true; };
    if (draw) t.redraw(draw);
    return t;
  }

  const kit = { rbox, lathe, cyl, bolt, T, boxUV, planarUV, merge, builder, canvasTex };
  kits.set(THREE, kit);
  return kit;
}

/** Small seeded random (same numbers on every machine, so all three players see the same dressing). */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Painted wear for canvas art: chipped edges, grime towards the bottom, a few scratches. */
export function wear(g, w, h, seed = 1, k = 1) {
  const r = rng(seed);
  g.save();
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "rgba(0,0,0,0)"); grd.addColorStop(0.7, "rgba(20,14,8,0.06)"); grd.addColorStop(1, `rgba(20,14,8,${0.22 * k})`);
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40 * k; i++) {
    const edge = r() < 0.5;
    const x = edge ? (r() < 0.5 ? r() * w * 0.06 : w - r() * w * 0.06) : r() * w;
    const y = edge ? r() * h : (r() < 0.5 ? r() * h * 0.08 : h - r() * h * 0.08);
    g.fillStyle = `rgba(${r() < 0.5 ? "60,52,44" : "38,32,26"},${0.2 + r() * 0.3})`;
    g.beginPath(); g.ellipse(x, y, 1 + r() * w * 0.012, 1 + r() * h * 0.01, r() * 3, 0, 7); g.fill();
  }
  g.strokeStyle = "rgba(0,0,0,0.08)"; g.lineWidth = 1;
  for (let i = 0; i < 12 * k; i++) { const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * w * 0.3, y + (r() - 0.5) * h * 0.1); g.stroke(); }
  g.restore();
}
