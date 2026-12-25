// ACE factory renderer: draws a factory (ACE Stats 1.3 /world shape, see README.md) in three.js.
// Shared by the live 3D view (view3d.js) and anything else that wants to show factory pieces in 3D,
// such as blueprint previews: createFactoryView(el, { ground: "plain" }).setWorld(bp).fit().
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { kindOf, sizeOf, makeTextures, makeMaterials, makeKit } from "./models.js";
import { buildLogistics, sampleSpline, TIER_RATE } from "./belts.js";

export const WORLD_CM = { x0: -324698.832, y0: -375000, x1: 425301.832, y1: 375000 };
const V = (x, y, z) => new THREE.Vector3(x / 100, z / 100, y / 100);
const NOPICK = new Set(["foundation", "wall", "pillar", "roof"]);
const hex = (c, d) => new THREE.Color(c || d);

export function createFactoryView(el, opts = {}) {
  const assets = opts.assets || "";
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, preserveDrawingBuffer: !!opts.keepFrame });
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const SKY = new THREE.Color(0xa9bfd1);
  scene.background = SKY; scene.fog = new THREE.Fog(0xc4d0d8, 500, 4200);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 9000);
  camera.rotation.order = "YXZ";
  // sky dome + the same gradient as a reflection map, so painted metal picks up sky and ground
  const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: {},
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "varying vec3 vP; void main(){ float h = vP.y; vec3 top = vec3(0.36,0.55,0.78), hor = vec3(0.80,0.85,0.88), gnd = vec3(0.42,0.38,0.33);" +
      "vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.55)) : mix(hor, gnd, pow(-h, 0.4)); gl_FragColor = vec4(c, 1.0); }" });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 32, 16), skyMat); sky.frustumCulled = false; sky.renderOrder = -1;
  {
    const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat.clone()));
    const sunBlob = new THREE.Mesh(new THREE.SphereGeometry(6, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff2d8 })); sunBlob.position.set(25, 38, 15); es.add(sunBlob);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0.02).texture; pm.dispose();
  }
  scene.add(sky);
  scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x6b5a48, 0.7));
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.9);
  sun.castShadow = true; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);

  const tex = makeTextures(), mats = makeMaterials(tex); mats.beltTex = tex.belt; mats.treadTex = tex.tread;
  const kit = makeKit();
  const root = new THREE.Group(); scene.add(root);
  const ghosts = new THREE.Group(); scene.add(ghosts);
  const movers = new THREE.Group(); scene.add(movers);
  let world = null, logi = null, ground = null, list = [], instMeshes = [], hlGroup = new THREE.Group(); scene.add(hlGroup);
  let gfx = { ratio: Math.min(devicePixelRatio, 1.5), shadows: 2048, itemRange: 320 };

  // ---------------- ground ----------------
  let terrain = null, planeY = 0;
  const fHash = new Map();                                 // 16 m cells -> walkable tops (foundations etc.)
  const bHash = new Map();                                 // 16 m cells -> solid building boxes
  const cellKey = (x, z) => Math.floor(x / 16) + "," + Math.floor(z / 16);
  function hashBox(map, b) {
    const r = Math.hypot(b.w, b.l) / 2 + 1;
    for (let x = Math.floor((b.p.x - r) / 16); x <= Math.floor((b.p.x + r) / 16); x++)
      for (let z = Math.floor((b.p.z - r) / 16); z <= Math.floor((b.p.z + r) / 16); z++) { const k = x + "," + z; if (!map.has(k)) map.set(k, []); map.get(k).push(b); }
  }
  const local = (b, x, z) => { const dx = x - b.p.x, dz = z - b.p.z; return [dx * b.c + dz * b.s, -dx * b.s + dz * b.c]; };
  function terrainAt(x, z) {
    if (terrain) {
      const t = terrain, fx = (x * 100 - t.x0) / t.step, fz = (z * 100 - t.y0) / t.step;
      if (fx >= 0 && fz >= 0 && fx < t.nx - 1 && fz < t.ny - 1) {
        const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, Z = t.z, n = t.nx;
        return ((Z[j * n + i] * (1 - a) + Z[j * n + i + 1] * a) * (1 - b) + (Z[(j + 1) * n + i] * (1 - a) + Z[(j + 1) * n + i + 1] * a) * b) / 100;
      }
    }
    return planeY;
  }
  // highest walkable surface at (x, z) that is at or below y
  function groundAt(x, z, y = 1e9) {
    let g = terrainAt(x, z);
    for (const b of fHash.get(cellKey(x, z)) || []) {
      const [lx, lz] = local(b, x, z);
      if (Math.abs(lx) <= b.w / 2 && Math.abs(lz) <= b.l / 2) { const top = b.p.y + b.h; if (top <= y + 0.05 && top > g) g = top; }
    }
    return g;
  }

  function mapTexture(url, cb) {
    new THREE.TextureLoader().load(url, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; cb(t); });
  }
  // a crop of the map art (the sharper 2048 px tiles) for the terrain patch
  function cropTexture(x0, z0, x1, z1, px, cb) {
    const W = WORLD_CM, tw = (W.x1 - W.x0) / 4, th = (W.y1 - W.y0) / 4;
    const c = document.createElement("canvas"); c.width = c.height = px; const g = c.getContext("2d");
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const need = [];
    for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
      const ax = W.x0 + tx * tw, ay = W.y0 + ty * th;
      if (ax > x1 * 100 || ax + tw < x0 * 100 || ay > z1 * 100 || ay + th < z0 * 100) continue;
      need.push([tx, ty, ax, ay]);
    }
    need.forEach(([tx, ty, ax, ay]) => {
      const img = new Image(); img.crossOrigin = "anonymous";
      img.onload = () => {
        const sx = px / ((x1 - x0) * 100), sy = px / ((z1 - z0) * 100);
        g.drawImage(img, (ax - x0 * 100) * sx, (ay - z0 * 100) * sy, tw * sx, th * sy); t.needsUpdate = true;
      };
      img.src = assets + `tiles/${tx}_${ty}.jpg`;
    });
    cb(t); return t;
  }
  function buildGround() {
    if (ground) { root.remove(ground); ground.traverse((o) => o.geometry && o.geometry.dispose()); }
    ground = new THREE.Group(); root.add(ground);
    if (opts.ground === "plain") {
      const m = new THREE.Mesh(new THREE.CircleGeometry(400, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f6a5a, roughness: 1 }));
      m.position.y = planeY - 0.02; m.receiveShadow = true; ground.add(m); return;
    }
    const W = WORLD_CM, X0 = W.x0 / 100, X1 = W.x1 / 100, Z0 = W.y0 / 100, Z1 = W.y1 / 100;
    // whole world: one plane with the 4096 px map art
    const pg = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0).rotateX(-Math.PI / 2); pg.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
    const pm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    const plane = new THREE.Mesh(pg, pm); plane.position.y = planeY - (terrain ? 0.6 : 0.02); plane.receiveShadow = true; ground.add(plane);
    mapTexture(assets + "map.jpg", (t) => { pm.map = t; pm.needsUpdate = true; });
    // measured terrain patch (from the mod) with a skirt down to the plane
    if (terrain) {
      const t = terrain, nx = t.nx, ny = t.ny, pos = [], uv = [], idx = [];
      const x0 = t.x0 / 100, z0 = t.y0 / 100, x1 = (t.x0 + (nx - 1) * t.step) / 100, z1 = (t.y0 + (ny - 1) * t.step) / 100;
      for (let j = -1; j <= ny; j++) for (let i = -1; i <= nx; i++) {
        const ci = Math.max(0, Math.min(nx - 1, i)), cj = Math.max(0, Math.min(ny - 1, j)), edge = ci !== i || cj !== j;
        const x = (t.x0 + ci * t.step) / 100, z = (t.y0 + cj * t.step) / 100;
        pos.push(x, edge ? planeY - 0.6 : t.z[cj * nx + ci] / 100, z); uv.push((x - x0) / (x1 - x0), 1 - (z - z0) / (z1 - z0));
      }
      const N = nx + 2;
      for (let j = 0; j < ny + 1; j++) for (let i = 0; i < nx + 1; i++) { const a = j * N + i; idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
      const tm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
      const m = new THREE.Mesh(g, tm); m.receiveShadow = true; ground.add(m);
      const px = Math.min(4096, Math.max(512, Math.round(((x1 - x0) / 0.9)))); // about the tiles' own sharpness
      cropTexture(x0, z0, x1, z1, Math.pow(2, Math.ceil(Math.log2(px))), (tx) => { tm.map = tx; tm.needsUpdate = true; });
    }
    for (const w of (world && world.water) || []) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(w.r / 100, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2f6f8f, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 }));
      const p = V(w.x, w.y, w.z); m.position.copy(p); ground.add(m);
    }
  }

  // ---------------- buildings ----------------
  // list of buildings -> instanced meshes, one per (model, material slot). Returns { group, items, meshes }
  function buildBuildings(blist, colors, ghost) {
    const group = new THREE.Group(), by = new Map(), items = [], realParts = new Map();
    for (const b of blist) {
      const kind = kindOf(b.cls, b.name);
      const def = sizeOf(kind, b.cls, b.name);
      const w = (b.w || def[0] * 100) / 100, l = (b.l || def[1] * 100) / 100, h = (b.h || def[2] * 100) / 100;
      const yaw = ((b.yaw || 0) * Math.PI) / 180;
      const it = { b, kind, p: V(b.x, b.y, b.z ?? 0), w, l, h, yaw, c: Math.cos(yaw), s: Math.sin(yaw), sw: b.sw ?? 0 };
      // a real model for this class (only when opts.models gives one): drawn at its own size, no paint tint
      const real = !ghost && opts.models && opts.models.get(b.cls);
      const key = real ? "real:" + b.cls : kind;
      if (real && !by.has(key)) realParts.set(key, real);
      items.push(it); if (!by.has(key)) by.set(key, []); by.get(key).push(it);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    const meshes = [];
    const ghostMat = ghost ? new THREE.MeshStandardMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.42, depthWrite: false, emissive: 0x1f6f9a, emissiveIntensity: 0.6 }) : null;
    for (const [key, its] of by) {
      const kind = its[0].kind, real = realParts.get(key);
      if (real) {
        for (const part of real) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, its.length);
          its.forEach((it, i) => im.setMatrixAt(i, m4.compose(it.b.pz != null ? V(it.b.x, it.b.y, it.b.pz) : it.p, q.setFromAxisAngle(UP, -it.yaw), sc.set(1, 1, 1))));   // pz = the actor's own pivot height
          im.castShadow = im.receiveShadow = true; im.userData = { kind, its, slot: "real" };
          group.add(im); meshes.push(im);
        }
        continue;
      }
      for (const part of kit[kind] || kit.block) {
        const mat = ghost ? ghostMat : Array.isArray(part.mat) ? part.mat.map((m) => mats[m]) : mats[part.mat];
        const im = new THREE.InstancedMesh(part.geo, mat, its.length);
        its.forEach((it, i) => {
          im.setMatrixAt(i, m4.compose(it.p, q.setFromAxisAngle(UP, -it.yaw), sc.set(it.w, it.h, it.l)));
          const pal = (colors && colors[it.sw]) || ["#c9ced6", "#3d4452"];
          if (ghost) col.set(0xffffff);
          else if (part.mat === "paint" || Array.isArray(part.mat)) col.copy(hex(pal[0])).lerp(new THREE.Color(0xffffff), kind === "foundation" ? 0.45 : 0);
          else if (part.mat === "trim") col.copy(hex(pal[1]));
          else if (part.mat === "glow") col.set(0x6b7280);
          else col.set(0xffffff);
          im.setColorAt(i, col);
        });
        im.castShadow = !ghost; im.receiveShadow = !ghost; im.userData = { kind, its, slot: part.mat };
        group.add(im); meshes.push(im);
      }
    }
    return { group, items, meshes };
  }

  // ---------------- connections (for "where does its input come from") ----------------
  let links = null;
  function buildLinks() {
    // belt ends meet machines when they're inside (or touching) the machine's box, and meet other belts end to start
    const ends = [];
    (logi?.pick || []).forEach((p, i) => { if ((p.kind === "belt" || p.kind === "lift") && p.F) ends.push({ i, a: p.F[0].p, z: p.F[p.F.length - 1].p, p }); });
    const inside = (it, v, pad) => { const [lx, lz] = local(it, v.x, v.z); return Math.abs(lx) <= it.w / 2 + pad && Math.abs(lz) <= it.l / 2 + pad && v.y >= it.p.y - 1.5 && v.y <= it.p.y + it.h + 1; };
    const near = (v) => { const out = []; for (const it of bHash.get(cellKey(v.x, v.z)) || []) if (inside(it, v, 1.4)) out.push(it); return out; };
    const feeds = new Map();                   // node -> upstream nodes. nodes: building items and belt pick entries
    const up = (to, from) => { if (!feeds.has(to)) feeds.set(to, new Set()); feeds.get(to).add(from); };
    for (const e of ends) {
      near(e.z).forEach((it) => up(it, e.p));        // belt delivers into machine
      near(e.a).forEach((it) => up(e.p, it));        // machine outputs onto belt
      for (const o of ends) if (o !== e && o.z.distanceTo(e.a) < 0.8) up(e.p, o.p);
      // a belt running straight through a splitter feeds it
      const F = e.p.F, L = F[F.length - 1].dist;
      for (let d = 1, j = 0; d < L - 1; d += 1) {
        while (j < F.length - 2 && F[j + 1].dist < d) j++;
        const v = F[j].p.clone().lerp(F[j + 1].p, (d - F[j].dist) / Math.max(1e-6, F[j + 1].dist - F[j].dist));
        for (const it of bHash.get(cellKey(v.x, v.z)) || []) if (it.kind === "split" && inside(it, v, 0.2)) up(it, e.p);
      }
    }
    // explicit links from the mod win when present (belt.from / belt.to = building ids)
    const byId = new Map(list.map((it) => [it.b.id, it]));
    for (const e of ends) { const b = e.p.data; if (b.from != null && b.from !== -1 && byId.has(b.from)) up(e.p, byId.get(b.from)); if (b.to != null && b.to !== -1 && byId.has(b.to)) up(byId.get(b.to), e.p); }
    links = feeds;
  }
  function upstream(start) {
    const seen = new Set([start]), q = [start];
    while (q.length && seen.size < 600) { const n = q.shift(); for (const u of links?.get(n) || []) if (!seen.has(u)) { seen.add(u); q.push(u); } }
    seen.delete(start); return [...seen];
  }

  // ---------------- highlight ----------------
  function clearHighlight() { hlGroup.children.forEach((c) => c.geometry && c.geometry.dispose()); hlGroup.clear(); }
  function highlight(target, chain) {
    clearHighlight();
    const glow = new THREE.MeshBasicMaterial({ color: 0xffc94d, transparent: true, opacity: 0.85, toneMapped: false, depthTest: false });
    const box = (it, color) => {
      const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(it.w + 0.4, it.h + 0.4, it.l + 0.4));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, toneMapped: false, depthTest: false, transparent: true }));
      l.position.copy(it.p).add(new THREE.Vector3(0, it.h / 2, 0)); l.rotation.y = -it.yaw; l.renderOrder = 10; hlGroup.add(l);
    };
    if (target?.w) box(target, 0xffffff);
    for (const n of chain) {
      if (n.w) box(n, 0xffc94d);
      else if (n.F) {
        const pts = n.F.map((f) => f.p.clone().addScaledVector(f.up, 0.25));
        const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.length > 1 ? pts : [pts[0], pts[0].clone().add(new THREE.Vector3(0, 0.01, 0))]), Math.max(2, pts.length * 2), 0.14, 6, false);
        const m = new THREE.Mesh(g, glow); m.renderOrder = 9; hlGroup.add(m);
      }
    }
  }

  // ---------------- world ----------------
  function setWorld(w) {
    world = w;
    root.children.slice().forEach((c) => { if (c !== ground) root.remove(c); });
    fHash.clear(); bHash.clear(); clearHighlight();
    terrain = w.terrain && w.terrain.z && w.terrain.z.length === w.terrain.nx * w.terrain.ny ? w.terrain : null;
    // base height: lowest foundation bottom, else the median building height, else 0
    const zs = (w.buildings || []).map((b) => b.z ?? 0).sort((a, b) => a - b);
    planeY = terrain ? terrain.z.reduce((a, b) => (b < a ? b : a), Infinity) / 100 - 1 : zs.length ? zs[Math.floor(zs.length * 0.1)] / 100 : 0;
    const B = buildBuildings(w.buildings || [], w.colors);
    list = B.items; instMeshes = B.meshes; root.add(B.group);
    for (const it of list) { if (it.kind === "foundation" || it.kind === "roof") hashBox(fHash, it); else if (it.kind !== "pole") hashBox(bHash, it); }
    for (const it of list) if (it.kind === "wall" || it.kind === "pillar") hashBox(fHash, it);
    buildGround();
    logi = buildLogistics(w, mats, groundAt); root.add(logi.group);
    buildLinks();
    return api;
  }

  // live status: machine lights + movers
  const STATUS = { on: new THREE.Color(0x45d483), idle: new THREE.Color(0xffb020), off: new THREE.Color(0xff4f5e), none: new THREE.Color(0x6b7280) };
  let live = null;
  // 1.3 sends the clearance box's bottom centre, the snapshot the actor's origin: they can be a few metres apart on
  // big machines, so match by id when both have one, otherwise the nearest snapshot entry inside the footprint
  function liveFor(it) {
    if (!live) return null;
    const lists = [live.buildings, live.generators, live.extractors, live.containers, live.stations];
    const id = it.b.id;
    let best = null, bd = Infinity;
    for (const l of lists) for (const x of l || []) {
      if (id != null && x.id != null) { if (x.id === id) return x; continue; }
      if (x.x == null) continue;
      const [lx, lz] = local(it, x.x / 100, x.y / 100);
      if (Math.abs(lx) > it.w / 2 + 2 || Math.abs(lz) > it.l / 2 + 2) continue;
      const d = lx * lx + lz * lz; if (d < bd) { bd = d; best = x; }
    }
    return best;
  }
  function setLive(d) {
    live = d;
    for (const im of instMeshes) {
      if (im.userData.slot !== "glow" && im.userData.slot !== "hot") continue;
      im.userData.its.forEach((it, i) => {
        const x = liveFor(it);
        const st = !x ? "none" : x.producing === false || x.paused ? (x.paused ? "off" : "idle") : "on";
        im.setColorAt(i, im.userData.slot === "hot" ? (st === "on" ? new THREE.Color(0xffffff) : new THREE.Color(0x333333)) : STATUS[st]);
      });
      im.instanceColor.needsUpdate = true;
    }
    updateMovers(d);
    return api;
  }

  // ---------------- movers: trains, drones, players, vehicles ----------------
  const mv = new Map();
  const POLL = 10000;
  function label(text, color = "#fff") {
    const c = document.createElement("canvas"); const g = c.getContext("2d"); g.font = "700 40px Manrope, sans-serif";
    const w = Math.ceil(g.measureText(text).width) + 36; c.width = w; c.height = 64; g.font = "700 40px Manrope, sans-serif";
    g.fillStyle = "rgba(12,13,18,.78)"; g.beginPath(); g.roundRect(0, 4, w, 56, 28); g.fill(); g.fillStyle = color; g.textBaseline = "middle"; g.fillText(text, 18, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set((w / 64) * 0.9, 0.9, 1); s.renderOrder = 20; return s;
  }
  const loco = () => { const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(3, 3.2, 16).translate(0, 2.4, 0), new THREE.MeshStandardMaterial({ color: 0x2f5d8a, roughness: 0.5, metalness: 0.4 }));
    const cab = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.6, 4).translate(0, 4.6, 5), new THREE.MeshStandardMaterial({ color: 0xe8e3d6, roughness: 0.5 }));
    const band = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.4, 16.1).translate(0, 1.6, 0), new THREE.MeshBasicMaterial({ color: 0xffc94d, toneMapped: false }));
    g.add(body, cab, band); g.traverse((o) => (o.castShadow = true)); return g; };
  const wagon = () => { const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(3, 0.6, 15).translate(0, 1, 0), new THREE.MeshStandardMaterial({ color: 0x3a3e46, metalness: 0.5, roughness: 0.6 })));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.4, 14).translate(0, 2.5, 0), new THREE.MeshStandardMaterial({ color: 0x8a6f4f, roughness: 0.7 })));
    g.traverse((o) => (o.castShadow = true)); return g; };
  const drone = () => { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 0.4, roughness: 0.4 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 2.4), m));
    for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 16).translate(x, 0.5, z), new THREE.MeshStandardMaterial({ color: 0x46a3a0, transparent: true, opacity: 0.7 })));
    return g; };
  const pawn = () => { const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 1.1, 4, 12).translate(0, 0.9, 0), new THREE.MeshStandardMaterial({ color: 0xff4f5e, roughness: 0.6 })));
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.25, 0.1).translate(0, 1.55, -0.33), new THREE.MeshBasicMaterial({ color: 0x9ae6ff, toneMapped: false })));
    g.traverse((o) => (o.castShadow = true)); return g; };
  // rails as polylines with lengths, for snapping trains and placing wagons behind them
  function railWalk(p, back, dirHint) {
    let best = null, bd = 400;
    (logi?.rails || []).forEach((poly, ri) => poly.forEach((q, k) => { const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (d < bd) { bd = d; best = [ri, k]; } }));
    if (!best) return null;
    let [ri, k] = best; const poly = logi.rails[ri];
    const t = poly[Math.min(poly.length - 1, k + 1)].clone().sub(poly[Math.max(0, k - 1)]).normalize();
    let dir = dirHint && dirHint.dot(t) < 0 ? 1 : -1;                     // walk against the way it's moving
    const out = [{ p: poly[k].clone(), t: t.clone().multiplyScalar(-dir) }];
    let left = back, cur = poly[k].clone(), poly2 = poly, kk = k, guard = 0;
    while (left > 0 && guard++ < 4000) {
      const nk = kk + dir;
      if (nk < 0 || nk >= poly2.length) {                                   // hop to a connected rail piece
        let hop = null;
        logi.rails.forEach((pl, j) => { if (pl === poly2) return; if (pl[0].distanceTo(cur) < 1.5) hop = [pl, 0, 1]; else if (pl[pl.length - 1].distanceTo(cur) < 1.5) hop = [pl, pl.length - 1, -1]; });
        if (!hop) break; [poly2, kk, dir] = hop; continue;
      }
      const seg = poly2[nk].distanceTo(cur);
      if (seg >= left) { const np = cur.clone().lerp(poly2[nk], left / seg); out.push({ p: np, t: poly2[nk].clone().sub(cur).normalize().multiplyScalar(-1) }); cur = np; left = 0; break; }
      left -= seg; cur = poly2[nk].clone(); kk = nk;
      if (out.length < 200) out.push({ p: cur.clone(), t: poly2[nk].clone().sub(poly2[kk - dir] || cur).normalize().multiplyScalar(-1) });
    }
    return out;
  }
  function moverAt(key, make, x, name) {
    let m = mv.get(key);
    if (!m) { m = { obj: make(), from: null, to: null, t: 0 }; if (name) { m.lbl = label(name); scene.add(m.lbl); } movers.add(m.obj); mv.set(key, m); }
    m.seen = true; m.from = m.cur ? m.cur.clone() : null; m.to = x; m.t = performance.now(); return m;
  }
  function updateMovers(d) {
    mv.forEach((m) => (m.seen = false));
    (d.trains || []).forEach((t, i) => { if (t.x == null) return; const m = moverAt("t" + (t.name || i), () => { const g = new THREE.Group(); g.add(loco()); for (let k = 0; k < (t.cars ?? 2); k++) g.add(wagon()); return g; }, V(t.x, t.y, t.z ?? 0), t.name); m.kind = "train"; m.data = t; });
    (d.drones || []).forEach((x, i) => { if (x.x == null) return; const p = V(x.x, x.y, x.z ?? 0); if (x.z == null) p.y = groundAt(p.x, p.z) + 40; const m = moverAt("d" + i, drone, p); m.kind = "drone"; m.data = x; });
    (d.players || []).filter((p) => p.online && p.x != null).forEach((p) => { const v = V(p.x, p.y, p.z ?? 0); if (p.z == null) v.y = groundAt(v.x, v.z); else v.y -= 0.9; const m = moverAt("p" + p.name, pawn, v, p.name); m.kind = "player"; m.data = p; });
    (d.vehicles || []).forEach((x, i) => { if (x.x == null) return; const v = V(x.x, x.y, x.z ?? 0); if (x.z == null) v.y = groundAt(v.x, v.z); const m = moverAt("v" + i, () => { const b = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 6).translate(0, 1.4, 0), new THREE.MeshStandardMaterial({ color: 0xa9e34b, roughness: 0.6 })); b.castShadow = true; return b; }, v, x.name); m.kind = "vehicle"; m.data = x; });
    mv.forEach((m, k) => { if (!m.seen) { movers.remove(m.obj); if (m.lbl) scene.remove(m.lbl); mv.delete(k); } });
  }
  function animateMovers(now) {
    mv.forEach((m) => {
      const k = m.from ? Math.min(1, (now - m.t) / POLL) : 1;
      const p = m.from ? m.from.clone().lerp(m.to, k) : m.to.clone();
      const moving = m.cur ? p.clone().sub(m.cur) : null;
      m.cur = p;
      if (m.kind === "train") {
        const path = railWalk(p, 17 * m.obj.children.length, moving && moving.lengthSq() > 1e-6 ? moving.normalize() : m.lastDir);
        if (moving && moving.lengthSq() > 1e-6) m.lastDir = moving.clone().normalize();
        if (path) {
          // car k sits 17 m further back along the rail
          let acc = 0, idx = 0;
          m.obj.children.forEach((car, ci) => {
            const want = ci * 17 + 8;
            while (idx < path.length - 1 && acc + path[idx].p.distanceTo(path[idx + 1].p) < want) { acc += path[idx].p.distanceTo(path[idx + 1].p); idx++; }
            const q = path[Math.min(idx, path.length - 1)];
            car.position.copy(q.p).sub(m.obj.position); car.position.y += 0.25; car.rotation.y = Math.atan2(q.t.x, q.t.z);
          });
          m.obj.position.set(0, 0, 0);
        } else m.obj.position.copy(p);
      } else {
        if (m.kind === "drone") p.y += Math.sin(now / 600) * 0.4;
        m.obj.position.copy(p);
        if (moving && moving.lengthSq() > 1e-5) m.obj.rotation.y = Math.atan2(moving.x, moving.z);
      }
      if (m.lbl) { const top = m.kind === "train" ? m.obj.children[0].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 7.5, 0)) : p.clone().add(new THREE.Vector3(0, 2.4, 0)); m.lbl.position.copy(top); }
    });
  }

  // ---------------- picking ----------------
  const ray = new THREE.Raycaster(); ray.far = 600;
  function pickAt(ndc) {
    ray.setFromCamera(ndc, camera);
    const targets = instMeshes.filter((m) => !NOPICK.has(m.userData.kind));
    (logi?.meshes || []).forEach((m) => (m.userData.kind === "belt" || m.userData.kind === "pipe") && targets.push(m));
    movers.children.forEach((c) => targets.push(c));
    const hit = ray.intersectObjects(targets, true)[0];
    if (!hit) return null;
    const o = hit.object;
    if (o.isInstancedMesh && o.userData.its) { const it = o.userData.its[hit.instanceId]; return { type: "building", it, live: liveFor(it), chain: upstream(it), point: hit.point }; }
    for (const [, m] of mv) { let p = o; while (p) { if (p === m.obj) return { type: m.kind, data: m.data, point: hit.point }; p = p.parent; } }
    if (o.userData.kind === "belt" || o.userData.kind === "pipe") {
      const v = hit.faceIndex * 3;
      const e = logi.pick.find((p) => p.chunk && (o === p.chunk.topMesh || o === p.chunk.pipeMesh) && v >= p.from && v < p.to && (o.userData.kind === "pipe") === (p.kind === "pipe"));
      if (e) return { type: e.kind, data: e.data, entry: e, chain: e.kind === "pipe" ? [] : upstream(e), point: hit.point, rate: TIER_RATE[e.data.tier] };
    }
    return null;
  }

  // ---------------- ghost (blueprint) placement ----------------
  // bp: { buildings, belts, lifts, pipes } with positions in cm relative to the blueprint's own origin
  let ghost = null;
  function setGhost(bp) {
    ghosts.clear(); ghost = null; if (!bp) return api;
    const g = new THREE.Group(), B = buildBuildings(bp.buildings || [], bp.colors, true);
    g.add(B.group);
    const L = buildLogistics({ belts: bp.belts || [], lifts: bp.lifts || [], pipes: bp.pipes || [], rails: [] }, mats, () => null);
    L.group.traverse((o) => { if (o.isMesh) { o.material = new THREE.MeshStandardMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.4, depthWrite: false, emissive: 0x1f6f9a }); o.castShadow = false; } });
    g.add(L.group); ghosts.add(g);
    ghost = { g, items: B.items, yaw: 0, at: new THREE.Vector3(), clash: false };
    return api;
  }
  function moveGhost(point, yawDeg) {
    if (!ghost) return null;
    ghost.at.copy(point); ghost.yaw = yawDeg;
    ghost.g.position.copy(point); ghost.g.rotation.y = (-yawDeg * Math.PI) / 180;
    // clash check: any ghost building overlapping a real one (both boxes, simple separating-axis test on the ground plane)
    const c = Math.cos((yawDeg * Math.PI) / 180), s = Math.sin((yawDeg * Math.PI) / 180);
    let clash = 0;
    for (const it of ghost.items) {
      const wx = point.x + it.p.x * c - it.p.z * s, wz = point.z + it.p.x * s + it.p.z * c, wy = point.y + it.p.y;
      const gy = it.yaw + (yawDeg * Math.PI) / 180, G = { p: new THREE.Vector3(wx, wy, wz), w: it.w, l: it.l, h: it.h, c: Math.cos(gy), s: Math.sin(gy) };
      const near = [...(bHash.get(cellKey(wx, wz)) || []), ...(fHash.get(cellKey(wx, wz)) || []).filter(() => it.kind !== "foundation")];
      for (const o of near) if (overlap(G, o)) { clash++; break; }
    }
    ghost.clash = clash;
    ghost.g.traverse((o) => { if (o.material && o.material.color) { o.material.color.set(clash ? 0xff6b6b : 0x7fd8ff); if (o.material.emissive) o.material.emissive.set(clash ? 0x7a1f1f : 0x1f6f9a); } });
    return clash;
  }
  function overlap(a, b) {
    if (a.p.y + a.h <= b.p.y + 0.05 || b.p.y + b.h <= a.p.y + 0.05) return false;
    const ax = [[a.c, a.s], [-a.s, a.c]], bx = [[b.c, b.s], [-b.s, b.c]], d = [b.p.x - a.p.x, b.p.z - a.p.z];
    const ea = [a.w / 2 - 0.05, a.l / 2 - 0.05], eb = [b.w / 2 - 0.05, b.l / 2 - 0.05];
    for (const n of [...ax, ...bx]) {
      const ra = ea[0] * Math.abs(ax[0][0] * n[0] + ax[0][1] * n[1]) + ea[1] * Math.abs(ax[1][0] * n[0] + ax[1][1] * n[1]);
      const rb = eb[0] * Math.abs(bx[0][0] * n[0] + bx[0][1] * n[1]) + eb[1] * Math.abs(bx[1][0] * n[0] + bx[1][1] * n[1]);
      if (Math.abs(d[0] * n[0] + d[1] * n[1]) > ra + rb) return false;
    }
    return true;
  }

  // ---------------- solid boxes for walking into ----------------
  function solidsNear(x, z) { return bHash.get(cellKey(x, z)) || []; }

  // ---------------- size, settings, loop ----------------
  function resize() {
    const w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
    renderer.setPixelRatio(gfx.ratio); renderer.setSize(w, h, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = "100%";
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  addEventListener("resize", resize);
  function setGfx(level) {
    const L = { low: { ratio: 1, shadows: 0, itemRange: 120 }, medium: { ratio: Math.min(devicePixelRatio, 1.5), shadows: 2048, itemRange: 320 }, high: { ratio: devicePixelRatio, shadows: 4096, itemRange: 700 } }[level] || gfx;
    gfx = L; renderer.shadowMap.enabled = !!L.shadows; sun.castShadow = !!L.shadows;
    if (L.shadows) { sun.shadow.mapSize.set(L.shadows, L.shadows); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    scene.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true)); });
    resize(); return api;
  }
  // frame the whole world (used by blueprint previews and as a fallback start)
  function fit() {
    const box = new THREE.Box3();
    list.forEach((it) => box.expandByPoint(it.p).expandByPoint(it.p.clone().add(new THREE.Vector3(0, it.h, 0))));
    logi?.runs.forEach((r) => box.expandByPoint(r.centre));
    if (box.isEmpty()) return api;
    const c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2 + 5;
    camera.position.set(c.x + r * 0.9, c.y + r * 0.7, c.z + r * 0.9); camera.lookAt(c); return api;
  }

  const clock = new THREE.Timer(); let running = true, onFrame = null, t0 = performance.now();
  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    clock.update(); const dt = Math.min(0.25, clock.getDelta()), now = performance.now(), t = (now - t0) / 1000;
    if (onFrame) onFrame(dt, t);
    sky.position.copy(camera.position);
    logi?.update(t, camera.position, gfx.itemRange);
    animateMovers(now);
    // sun and its shadow box follow the camera
    const f = camera.position;
    const span = Math.min(260, Math.max(60, (f.y - groundAt(f.x, f.z)) * 2 + 80));
    sun.position.set(f.x + 160, f.y + 260, f.z + 90); sun.target.position.set(f.x, f.y - 20, f.z);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 900; sc.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  resize(); frame();

  const api = {
    THREE, scene, camera, renderer, el, setWorld, setLive, setGfx, fit, pickAt, highlight, clearHighlight, setGhost, moveGhost, groundAt, solidsNear, local,
    get world() { return world; }, get ghost() { return ghost; }, get items() { return list; },
    onFrame(fn) { onFrame = fn; },
    dispose() { running = false; removeEventListener("resize", resize); renderer.dispose(); el.removeChild(renderer.domElement); },
    renderOnce() { renderer.render(scene, camera); },
  };
  return api;
}

// ACE Stats 1.2 has no /world yet: make a rough one from the 10 s snapshot (positions only, default sizes, no turns)
export function worldFromSnapshot(d) {
  const B = [];
  const add = (l, fallback) => (l || []).forEach((x, i) => { if (x.x == null) return; B.push({ id: fallback + i, cls: x.cls || x.className || x.name || fallback, name: x.name, x: x.x, y: x.y, z: x.z ?? 0, yaw: x.yaw ?? x.rotation ?? 0 }); });
  add(d.buildings, "Machine"); add(d.generators, "Generator"); add(d.extractors, "Miner"); add(d.containers, "Storage"); add(d.stations, "Station");
  // pts may come as [[x,y],...] pairs or one flat [x0,y0,x1,y1,...] list
  const pairs = (x) => { const f = x.pts ? x.pts.flat() : [x.x0, x.y0, x.x1, x.y1]; const out = []; for (let i = 0; i + 1 < f.length; i += 2) if (f[i] != null) out.push([f[i], f[i + 1]]); return out; };
  const zs = B.map((b) => b.z).sort((a, b) => a - b), base = zs.length ? zs[Math.floor(zs.length / 2)] : 0;
  // without heights, put each point at the height of the nearest machine (machines do have a real z)
  const zAt = (x, y) => { let best = base, bd = Infinity; for (const b of B) { const d = (b.x - x) ** 2 + (b.y - y) ** 2; if (d < bd) { bd = d; best = b.z; } } return best; };
  const lift = (l, dz) => (l || []).map(pairs).filter((p) => p.length > 1).map((p) => ({ pts: p.map(([x, y]) => [x, y, zAt(x, y) + dz]) }));
  const lg = d.logistics || {};
  const pads = B.filter((b) => !/Foundation/i.test(b.cls)).map((b, i) => ({ id: "pad" + i, cls: "Build_Foundation_8x1_01_C", x: b.x, y: b.y, z: b.z - 100, yaw: 0, w: 1400, l: 1600, h: 100, sw: 0 }));
  return { v: "snapshot-" + (lg.belts || []).length + "-" + B.length, approx: true, colors: null, buildings: [...pads, ...B],
    belts: lift(lg.belts, 60).map((b) => ({ ...b, tier: 2 })), pipes: [], rails: lift(lg.rails, 20), lifts: [] };
}
export { sampleSpline };
