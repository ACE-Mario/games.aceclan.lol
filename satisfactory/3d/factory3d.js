// ACE factory renderer: draws a factory (ACE Stats 1.3 /world shape, see README.md) in three.js.
// Used by the blueprint library's 3D preview (../blueprints/view3d.js) and, through the same files, the Blueprint
// Organiser app: createFactoryView(el, { ground: "plain" }).setWorld(bp).fit(). The first-person walk-around view
// that used to sit on the map was taken out (switched off Dec 23, removed in the Dec 29 deep pass).
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { kindOf, sizeOf, makeTextures, makeMaterials, makeKit } from "./models.js";
import { buildLogistics, sampleSpline, TIER_RATE } from "./belts.js";

const V = (x, y, z) => new THREE.Vector3(x / 100, z / 100, y / 100);
const NOPICK = new Set(["foundation", "wall", "pillar", "roof"]);
const hex = (c, d) => new THREE.Color(c || d);

// Frees what a group holds on the GPU. Instanced meshes always give back their instance buffers. With own = true the
// geometries and materials go too: use that only for things built just for this group (belts, highlights, ground),
// never for building meshes, which share the model kit's geometry and materials with every other world.
function disposeTree(obj, own) {
  obj.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
    if (o.userData && o.userData.ownGeo && o.geometry) o.geometry.dispose();   // painted real models clone their geometry
    if (!own) return;
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}

export function createFactoryView(el, opts = {}) {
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
  let world = null, logi = null, ground = null, list = [], instMeshes = [], hlGroup = new THREE.Group(); scene.add(hlGroup);
  let gfx = { ratio: Math.min(devicePixelRatio, 1.5), shadows: 2048, itemRange: 320 };

  // ---------------- ground ----------------
  let planeY = 0;                                          // the build's base height, metres
  const fHash = new Map();                                 // 16 m cells -> walkable tops (foundations etc.)
  const bHash = new Map();                                 // 16 m cells -> solid building boxes
  const cellKey = (x, z) => Math.floor(x / 16) + "," + Math.floor(z / 16);
  function hashBox(map, b) {
    const r = Math.hypot(b.w, b.l) / 2 + 1;
    for (let x = Math.floor((b.p.x - r) / 16); x <= Math.floor((b.p.x + r) / 16); x++)
      for (let z = Math.floor((b.p.z - r) / 16); z <= Math.floor((b.p.z + r) / 16); z++) { const k = x + "," + z; if (!map.has(k)) map.set(k, []); map.get(k).push(b); }
  }
  const local = (b, x, z) => { const dx = x - b.p.x, dz = z - b.p.z; return [dx * b.c + dz * b.s, -dx * b.s + dz * b.c]; };
  // highest walkable surface at (x, z) that is at or below y
  function groundAt(x, z, y = 1e9) {
    let g = planeY;
    for (const b of fHash.get(cellKey(x, z)) || []) {
      const [lx, lz] = local(b, x, z);
      if (Math.abs(lx) <= b.w / 2 && Math.abs(lz) <= b.l / 2) { const top = b.p.y + b.h; if (top <= y + 0.05 && top > g) g = top; }
    }
    return g;
  }

  function buildGround() {
    if (ground) { root.remove(ground); disposeTree(ground, true); }
    ground = new THREE.Group(); root.add(ground);
    // A plain field under the build (the whole-world map ground went with the walk-around view). 5 km across so its
    // edge sits past the fog: zoomed out, the build stands on ground that fades into the haze, not on a green disc
    // with a grey band behind it.
    const m = new THREE.Mesh(new THREE.CircleGeometry(5000, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f6a5a, roughness: 1 }));
    m.position.y = planeY - 0.02; m.receiveShadow = true; ground.add(m);
  }

  // ---------------- buildings ----------------
  // a part's rotation: the file's full quaternion when it has one (tipped walls, upside-down ramps), else its yaw.
  // Unreal (x, y, z) -> three (x, z, y) mirrors the axes, so the quaternion becomes (-x, -z, -y, w).
  const rot = (it) => (it.b.q ? q.set(-it.b.q[0], -it.b.q[2], -it.b.q[1], it.b.q[3]) : q.setFromAxisAngle(UP, -it.yaw));
  // size times the part's own scale (Unreal x, y, z = three x, z, y)
  const scl = (it, x, y, z) => (it.b.sc ? sc.set(x * it.b.sc[0], y * it.b.sc[2], z * it.b.sc[1]) : sc.set(x, y, z));
  // the colour of a part's own material before paint: the game multiplies this by the paint colour, so concrete,
  // asphalt and polished concrete stay grey-ish even painted white, and FICSIT metal takes the paint fully
  function base(cls = "") {
    if (/Asphalt/i.test(cls)) return 0x4a4b4e;
    if (/ConcretePolished|Polished/i.test(cls)) return 0xc9c7c1;
    if (/Concrete/i.test(cls)) return 0xa9a7a0;
    if (/Grip|Metal/i.test(cls)) return 0xb4b8bd;
    return 0xffffff;
  }
  const tint = (hexStr, cls) => new THREE.Color(hexStr).multiply(new THREE.Color(base(cls)));
  // per-instance paint colours for real models (attributes aPaintP / aPaintS, read by real.js's shader patch)
  function paintInstances(im, its) {
    const P = new Float32Array(its.length * 4), S = new Float32Array(its.length * 4), c = new THREE.Color();
    its.forEach((it, i) => {
      const lk = it.b.look;
      if (!lk) { P[i * 4 + 3] = 0; return; }                       // w = 0: keep the model's own colours
      c.set(lk.p); P.set([c.r, c.g, c.b, 1], i * 4);
      c.set(lk.s); S.set([c.r, c.g, c.b, lk.metal != null ? 0.01 + lk.metal : 0], i * 4);   // S.w = 0: finish unknown
      if (lk.rough != null) S[i * 4 + 3] += Math.round(lk.rough * 100) * 10;                // packed: metal + rough*1000
    });
    im.geometry = im.geometry.clone();                               // per-mesh attributes (geometry is shared by class)
    im.geometry.setAttribute("aPaintP", new THREE.InstancedBufferAttribute(P, 4));
    im.geometry.setAttribute("aPaintS", new THREE.InstancedBufferAttribute(S, 4));
    im.userData.ownGeo = true;
  }
  // list of buildings -> instanced meshes, one per (model, material slot). Returns { group, items, meshes }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function buildBuildings(blist, colors) {
    const group = new THREE.Group(), by = new Map(), items = [], realParts = new Map();
    for (const b of blist) {
      const kind = kindOf(b.cls, b.name);
      const def = sizeOf(kind, b.cls, b.name);
      const w = (b.w || def[0] * 100) / 100, l = (b.l || def[1] * 100) / 100, h = (b.h || def[2] * 100) / 100;
      const yaw = ((b.yaw || 0) * Math.PI) / 180;
      const it = { b, kind, p: V(b.x, b.y, b.z ?? 0), w, l, h, yaw, c: Math.cos(yaw), s: Math.sin(yaw), sw: b.sw ?? 0 };
      // a real model for this class (only when opts.models gives one): drawn at its own size, no paint tint
      const real = opts.models && opts.models.get(b.cls);
      const key = real ? "real:" + b.cls : kind;
      if (real && !by.has(key)) realParts.set(key, real);
      items.push(it); if (!by.has(key)) by.set(key, []); by.get(key).push(it);
    }
    const col = new THREE.Color();
    const meshes = [];
    for (const [key, its] of by) {
      const kind = its[0].kind, real = realParts.get(key);
      if (real) {
        for (const part of real) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, its.length);
          its.forEach((it, i) => im.setMatrixAt(i, m4.compose(it.b.pz != null ? V(it.b.x, it.b.y, it.b.pz) : it.p, rot(it), scl(it, 1, 1, 1))));   // pz = the actor's own pivot height
          // paint: each instance carries its primary/secondary colour; real.js's material mixes them in where the
          // game's paint mask says (parts that aren't paintable ignore them)
          if (part.paint) paintInstances(im, its);
          im.castShadow = !part.glass; im.receiveShadow = true; im.userData = { kind, its, slot: "real" };
          if (part.glass) im.renderOrder = 2;
          group.add(im); meshes.push(im);
        }
        continue;
      }
      for (const part of kit[kind] || kit.block) {
        const mat = Array.isArray(part.mat) ? part.mat.map((m) => mats[m]) : mats[part.mat];
        const im = new THREE.InstancedMesh(part.geo, mat, its.length);
        its.forEach((it, i) => {
          im.setMatrixAt(i, m4.compose(it.p, rot(it), scl(it, it.w, it.h, it.l)));
          // colours: the part's own paint (blueprints, paint.js lookOf) wins over the live map's per-swatch palette;
          // unpainted parts get their material's bare colour (concrete, asphalt, FICSIT metal)
          const lk = it.b.look;
          const pal = lk ? [tint(lk.p, it.b.cls), tint(lk.s, it.b.cls)] : ((colors && colors[it.sw]) || ["#c9ced6", "#3d4452"]).map((c) => hex(c));
          if (part.mat === "glass") col.set(0xdff0f7);                  // panes aren't painted in game (own glass colour)
          else if (part.mat === "paint" || Array.isArray(part.mat)) col.copy(pal[0]).lerp(new THREE.Color(0xffffff), kind === "foundation" && !lk ? 0.45 : 0);
          else if (part.mat === "trim") col.copy(pal[1]);
          else if (part.mat === "glow") col.set(0x6b7280);
          else col.set(0xffffff);
          im.setColorAt(i, col);
        });
        im.castShadow = part.mat !== "glass"; im.receiveShadow = true; im.userData = { kind, its, slot: part.mat };
        if (part.mat === "glass") im.renderOrder = 2;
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
  function clearHighlight() { disposeTree(hlGroup, true); hlGroup.clear(); }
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
    // free the last world's GPU buffers before building the next one. Before this, every blueprint opened in the
    // library left its belts, items and instance buffers behind (about 12 geometries per blueprint, never freed).
    // Buildings share the model kit's geometry and materials (and the Organiser's real models), so only their
    // per-world instance buffers go; logistics are built fresh for each world, so all of theirs go.
    root.children.slice().forEach((c) => {
      if (c === ground) return;
      root.remove(c);
      disposeTree(c, c === logi?.group);
    });
    fHash.clear(); bHash.clear(); clearHighlight();
    // base height: lowest foundation bottom, else the median building height, else 0
    const zs = (w.buildings || []).map((b) => b.z ?? 0).sort((a, b) => a - b);
    planeY = zs.length ? zs[Math.floor(zs.length * 0.1)] / 100 : 0;
    const B = buildBuildings(w.buildings || [], w.colors);
    list = B.items; instMeshes = B.meshes; root.add(B.group);
    for (const it of list) { if (it.kind === "foundation" || it.kind === "roof") hashBox(fHash, it); else if (it.kind !== "pole") hashBox(bHash, it); }
    for (const it of list) if (it.kind === "wall" || it.kind === "pillar") hashBox(fHash, it);
    buildGround();
    logi = buildLogistics(w, mats, groundAt); root.add(logi.group);
    buildLinks();
    return api;
  }

  // ---------------- picking ----------------
  const ray = new THREE.Raycaster(); ray.far = 2000;   // orbit cameras sit up to 900 m out (was 600: far clicks missed)
  function pickAt(ndc) {
    ray.setFromCamera(ndc, camera);
    const targets = instMeshes.filter((m) => !NOPICK.has(m.userData.kind));
    (logi?.meshes || []).forEach((m) => (m.userData.kind === "belt" || m.userData.kind === "pipe") && targets.push(m));
    const hit = ray.intersectObjects(targets, true)[0];
    if (!hit) return null;
    const o = hit.object;
    if (o.isInstancedMesh && o.userData.its) { const it = o.userData.its[hit.instanceId]; return { type: "building", it, chain: upstream(it), point: hit.point }; }
    if (o.userData.kind === "belt" || o.userData.kind === "pipe") {
      const v = hit.faceIndex * 3;
      const e = logi.pick.find((p) => p.chunk && (o === p.chunk.topMesh || o === p.chunk.pipeMesh) && v >= p.from && v < p.to && (o.userData.kind === "pipe") === (p.kind === "pipe"));
      if (e) return { type: e.kind, data: e.data, entry: e, chain: e.kind === "pipe" ? [] : upstream(e), point: hit.point, rate: TIER_RATE[e.data.tier] };
    }
    return null;
  }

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

  // ---------------- focus: what the sun's shadow box is centred on ----------------
  // By default the shadow box follows the camera (right for walking about). An orbit camera sits well away from
  // what it looks at, so a viewer passes its target and the build's radius here and shadows stay under the build
  // however far out it zooms.
  let focus = null, focusR = 0;
  function setFocus(v, radius) { focus = v ? v.clone() : null; focusR = radius || 0; return api; }

  // ---------------- only draw while someone can see it ----------------
  // The library keeps one viewer for the whole visit. Going back to the list hides it, and it used to keep drawing
  // 60 frames a second behind the list (fans and battery for nothing). Now the loop stops while the canvas is off
  // screen or has no size, and starts again when it shows.
  let onScreen = true;
  const seen = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((list) => { const was = onScreen; onScreen = list[list.length - 1].isIntersecting; if (onScreen && !was) wake(); })
    : null;
  if (seen) seen.observe(renderer.domElement);

  const clock = new THREE.Timer(); let running = true, sleeping = false, onFrame = null, t0 = performance.now();
  function wake() { if (running && sleeping) { sleeping = false; clock.update(); requestAnimationFrame(frame); } }
  function frame() {
    if (!running) return;
    if (!onScreen || !renderer.domElement.clientWidth) { sleeping = true; return; }   // wake() restarts it
    requestAnimationFrame(frame);
    clock.update(); const dt = Math.min(0.25, clock.getDelta()), now = performance.now(), t = (now - t0) / 1000;
    if (onFrame) onFrame(dt, t);
    sky.position.copy(camera.position);
    logi?.update(t, camera.position, gfx.itemRange);
    placeSun();
    renderer.render(scene, camera);
  }
  // sun and its shadow box follow the focus (see setFocus), else the camera
  function placeSun() {
    const f = focus || camera.position;
    const span = focus ? Math.min(300, Math.max(30, focusR * 1.3 + 10)) : Math.min(260, Math.max(60, (f.y - groundAt(f.x, f.z)) * 2 + 80));
    sun.position.set(f.x + 160, f.y + 260, f.z + 90); sun.target.position.set(f.x, f.y - 20, f.z);
    const sc = sun.shadow.camera; sc.left = sc.bottom = -span; sc.right = sc.top = span; sc.near = 1; sc.far = 900; sc.updateProjectionMatrix();
    sky.position.copy(camera.position);
  }
  // the canvas size changed without a window resize (the viewer's ResizeObserver) or it came back into view
  addEventListener("resize", wake);
  resize(); frame();

  const api = {
    THREE, scene, camera, renderer, el, setWorld, setGfx, fit, pickAt, highlight, clearHighlight, groundAt, local, setFocus,
    get world() { return world; }, get items() { return list; },
    onFrame(fn) { onFrame = fn; },
    dispose() {
      running = false; if (seen) seen.disconnect();
      removeEventListener("resize", resize); removeEventListener("resize", wake);
      scene.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      renderer.dispose(); el.removeChild(renderer.domElement);
    },
    // draws one frame now, even while the loop sleeps (the Organiser's picture tiles use it off screen)
    renderOnce() { placeSun(); renderer.render(scene, camera); },
  };
  return api;
}

export { sampleSpline };
