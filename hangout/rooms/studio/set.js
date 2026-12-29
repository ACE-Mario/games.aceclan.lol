// The Game Show Studio's set: the room itself (warm wood, velvet and brass, in the Hangout's "warm clubhouse" look),
// and the things around the stage you can use. studio.js builds the stage (LED wall, podiums, host desk, wheel) and
// runs the shows; this file builds the rest and hands back small handles studio.js drives:
//
//   shell(kit, room)          floor, walls, ceiling, curtains, marquee bulbs
//   seating(kit, ...)         theatre seats on risers, the studio audience sitting in them (every seat can be sat in)
//   tvCamera(kit, ...)        a TV camera on a pedestal (click it to look through it)
//   jib(kit, ...)             a camera crane that drifts slowly over the stage
//   soundDesk(kit, ...)       the control desk: sound pads, house lights, two monitors with the show on them
//   applauseSign(kit, ...)    the APPLAUSE sign over the stage
//   hallOfFame(kit, ...)      a trophy cabinet, one trophy per show (click for that show's records)
//   poster(kit, ...)          a framed poster for one show
//   greenRoom(kit, ...)       sofa, mirror with bulbs, clothes rail (the mirror and rail open "Your look")
//
// Nothing here blinks or flashes (the person asked for that everywhere): lights only ever fade slowly.
//
// The look (hangout/STYLE.md, the ACE Senseless style): chunky parts with soft rounded edges (rbox), matte paint and
// wood, one colour per part, lamps you can see with their light baked onto the room (kit.lamp), and only the things
// that move or change colour kept out of the bake (kit.live).

export const C = {
  walnut: "#5a3622", walnutDark: "#34201a", oak: "#8a5a36", brass: "#b8893a", velvet: "#7a1e26", seat: "#8a2a30",
  fabric: "#4a2a3c", ceiling: "#3a2a24", bulb: "#ffd59a", plaster: "#3a2a24", cream: "#e8d8bc", ink: "#1e1714",
};
/** Brass and other real metal: a little metal, never shiny (STYLE.md: no gloss). */
export const METAL = { metalness: 0.35, roughness: 0.5 };

/** A rounded box geometry (soft edges that catch the light) that the map export still sees as a plain box. */
export function rbox(kit, w, h, d, r, lite) {
  // lite: one round-over step and no split faces, for shapes copied a hundred times (seats, the audience): instanced
  // copies get no per-vertex baked light, so the extra vertices only cost triangles (~110 instead of ~340 each)
  const g = lite ? kit.pk.rbox(w, h, d, r ?? Math.min(0.06, Math.min(w, h, d) * 0.12), 1, 10)
    : kit.pk.rbox(w, h, d, r ?? Math.min(0.06, Math.min(w, h, d) * 0.12));
  g.userData.aceSrc = { type: "BoxGeometry", params: { width: w, height: h, depth: d } };
  return g;
}
/** Keep something out of the light bake because it moves or changes colour (STYLE.md's kit.live: the kit's own
 *  "live" name is the games server connection, AceLive, so this sets the flag the bake reads directly). */
export const moving = o => { if (o) o.userData.live = true; return o; };
/** A matte, smooth-shaded material (shared per colour). */
export const matte = (kit, color, o = {}) => kit.mat(color, { flat: false, roughness: 0.78, metalness: 0, ...o });

/** Many still blocks of one colour as ONE rounded, baked mesh: list of [x, y (bottom), z, w, h, d, ry]. */
export function slabs(kit, list, color, matOpts = {}, { r, shadow = false } = {}) {
  return kit.model({ shadow, parts: list.map(([x, y, z, w, h, d, ry = 0]) => ({ x, y, z, w, h, d, ry, r, color, matOpts: { roughness: 0.78, metalness: 0, ...matOpts } })) });
}

/** Fewer draw calls: every plain mesh under root that shares a material becomes one mesh (pictures, screens and
 *  anything marked userData.keep stay as they are). Only for things that never move relative to root. */
export function mergeStatic(kit, root) {
  const { THREE } = kit;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const byMat = new Map();
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || o.material.map || o.userData.keep) return;
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(o);
  });
  const M = new THREE.Matrix4();
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue;
    const pos = [], nor = [];
    for (const o of list) {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(M.multiplyMatrices(inv, o.matrixWorld));
      pos.push(g.attributes.position.array);
      nor.push(g.attributes.normal.array);
      g.dispose();
    }
    const cat = arrs => { const out = new Float32Array(arrs.reduce((n, a) => n + a.length, 0)); let k = 0; for (const a of arrs) { out.set(a, k); k += a.length; } return out; };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(cat(pos), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(cat(nor), 3));
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = list.some(o => o.castShadow); m.receiveShadow = true;
    for (const o of list) { o.parent.remove(o); o.geometry.dispose(); }
    root.add(m);
  }
  return root;
}

// ---- The room --------------------------------------------------------------------------------------------------------
/** A canvas picture of wide floor boards (no image files needed), tiled across the floor: big calm colour fields,
 *  two close tones and soft seams, no grain noise (STYLE.md). */
function planks(THREE, rx, ry) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  const rows = 4, rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    let x = -((r * 211) % 380);
    let k = r;
    while (x < 512) {
      const len = 300 + ((r * 97 + k * 61) % 160);
      g.fillStyle = k % 2 ? "#6a4128" : "#734730";
      g.fillRect(x, r * rh, len, rh);
      g.fillStyle = "rgba(255,230,200,.05)";                 // a soft sheen along each board's top edge
      g.fillRect(x, r * rh + 4, len, 6);
      g.fillStyle = "rgba(30,14,6,.5)";
      g.fillRect(x, r * rh, 3, rh);                          // board ends
      x += len; k++;
    }
    g.fillStyle = "rgba(30,14,6,.55)";
    g.fillRect(0, r * rh, 512, 4);                           // seams
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}

/** Many copies of one box in one draw call: list of [x, y (bottom), z, w, h, d]. */
export function boxes(kit, list, material, { shadow = false } = {}) {
  const { THREE } = kit;
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  list.forEach(([x, y, z, w, h, d, ry = 0], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    im.setMatrixAt(i, m.compose(p.set(x, y + h / 2, z), q, s.set(w, h, d)));
  });
  im.castShadow = shadow; im.receiveShadow = true;
  kit.add(im);
  return im;
}

/** A velvet curtain: folds across, and (gather > 0) pulled in towards one side by a tie-back at tieY.
 *  x0..x1 along the wall (x1 is the side it's gathered to), top/bottom heights, z the wall it hangs in front of. */
function drape(kit, { x0, x1, z, top, bottom, folds = 9, amp = 0.12, gather = 0, tieY = 2.6, ry = 0, mat }) {
  const { THREE } = kit;
  const w = Math.abs(x1 - x0), h = top - bottom;
  const geo = new THREE.PlaneGeometry(w, h, Math.max(24, folds * 6), 24);
  const pos = geo.attributes.position;
  const dir = Math.sign(x1 - x0) || 1;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i), ly = pos.getY(i);
    const u = (lx + w / 2) / w;                             // 0 at x0, 1 at x1
    const y = ly + h / 2 + bottom;
    // the tie-back squeezes the cloth towards x1, most at tieY, less above (where it hangs from the rail) and below
    let k = 0;
    if (gather) {
      const d = y > tieY ? (y - tieY) / (top - tieY) : (tieY - y) / Math.max(0.01, tieY - bottom);
      k = gather * (1 - Math.min(1, d) ** (y > tieY ? 1.4 : 0.8));
    }
    const uu = u + (1 - u) * k;
    const fold = Math.sin(u * folds * Math.PI * 2) * amp * (1 + k * 1.6);
    pos.setXYZ(i, (x0 + dir * uu * w) - (x0 + x1) / 2, ly, fold);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat);
  m.position.set((x0 + x1) / 2, bottom + h / 2, z);
  m.rotation.y = ry;
  m.receiveShadow = true;
  kit.add(m);
  return m;
}

export function shell(kit, { W, D, H }) {
  const { THREE } = kit;
  const floorMat = new THREE.MeshStandardMaterial({ map: planks(THREE, W / 6, D / 6), roughness: 0.8, metalness: 0 });
  const r = kit.room({ w: W, d: D, h: H, floorMaterial: floorMat, wall: C.fabric, ceiling: C.ceiling, shine: 0 });
  const brass = matte(kit, C.brass, METAL);
  const X = W / 2, Z = D / 2;

  // Wood panelling to waist height with a chunky brass-capped rail, all the way round (the door cuts its own gap:
  // kit R.finish), as rounded blocks merged into one mesh per colour
  const dado = [], rail = [];
  for (const [x, z, w, d] of [[0, -Z + 0.09, W, 0.18], [0, Z - 0.09, W, 0.18], [-X + 0.09, 0, 0.18, D], [X - 0.09, 0, 0.18, D]]) {
    dado.push([x, 0, z, w, 1.15, d]);
    rail.push([x, 1.15, z, w === W ? W : 0.26, 0.09, d === D ? D : 0.26]);
  }
  slabs(kit, dado, C.walnut);
  slabs(kit, rail, C.brass, METAL);
  // Pilasters between tall fabric panels on the side walls and either side of the stage; a cornice under the ceiling
  const pil = [], caps = [], panels = [];
  for (const side of [-1, 1]) {
    for (let z = -12; z <= 12; z += 4) { pil.push([side * (X - 0.18), 0, z, 0.36, H, 0.62]); caps.push([side * (X - 0.2), 0, z, 0.46, 0.34, 0.74]); }
    for (let z = -10; z <= 10; z += 4) panels.push([side * (X - 0.1), 1.6, z, 0.1, 6.6, 3.0]);
    for (const x of [8.2, 12.2]) { pil.push([side * x, 0, -Z + 0.18, 0.62, H, 0.36]); caps.push([side * x, 0, -Z + 0.2, 0.74, 0.34, 0.46]); }
    for (const x of [4, 8, 12]) { pil.push([side * x, 0, Z - 0.18, 0.62, H, 0.36]); caps.push([side * x, 0, Z - 0.2, 0.74, 0.34, 0.46]); }
  }
  slabs(kit, pil, C.walnut);
  slabs(kit, caps, C.walnutDark);                          // a chunky plinth at the foot of each pilaster
  slabs(kit, panels, "#5c2e40", { roughness: 0.95 });
  slabs(kit, [[0, H - 0.4, -Z + 0.15, W, 0.4, 0.3], [0, H - 0.4, Z - 0.15, W, 0.4, 0.3],
    [-X + 0.15, H - 0.4, 0, 0.3, 0.4, D], [X - 0.15, H - 0.4, 0, 0.3, 0.4, D]], C.walnutDark);
  // Acoustic baffles over the audience (the rig is over the stage): soft rounded fabric pillows
  slabs(kit, [1.5, 3.5, 5.5, 7.5, 9.5, 11.5].map(z => [0, H - 0.62, z, W - 1, 0.5, 0.22]), "#4a2a3c", { roughness: 0.95 }, { r: 0.08 });

  // House lights: chunky drum pendants hanging from the baffles over the audience, and brass sconces on the side walls
  // between the pilasters. Their light is baked (kit.lamp); only the shades glow.
  const pend = [], pendCord = [], pendGlow = [];
  for (const z of [4.5, 8.5]) for (const x of [-9, -3.6, 3.6, 9]) {
    pendCord.push({ shape: "cyl", r: 0.02, h: 1.7, x, y: H - 1.7, z });
    pend.push({ shape: "lathe", points: [[0.05, 0], [0.42, 0], [0.42, 0.04], [0.36, 0.34], [0.1, 0.4], [0.05, 0.4]], sides: 20, x, y: H - 2.1, z });
    pendGlow.push({ shape: "cyl", r: 0.33, h: 0.04, x, y: H - 2.12, z });
    kit.lamp({ x, y: H - 2.3, z, color: "#ffcf96", intensity: 5, distance: 9, decay: 1.6 });
  }
  kit.model({ shadow: false, parts: [...pend.map(p => ({ ...p, color: C.walnutDark, matOpts: { roughness: 0.7 } })),
    ...pendCord.map(p => ({ ...p, color: C.ink })), ...pendGlow.map(p => ({ ...p, color: "#e8b070", glow: 0.75 }))] });
  const sconce = [];
  for (const side of [-1, 1]) for (const z of [-6, 6, 10]) {
    const x = side * (X - 0.12);
    sconce.push({ x, y: 5.6, z, w: 0.12, h: 0.36, d: 0.3, color: C.brass, matOpts: METAL });
    sconce.push({ shape: "lathe", points: [[0.06, 0], [0.18, 0], [0.13, 0.3], [0.05, 0.3]], sides: 16, x: x - side * 0.2, y: 5.62, z, color: C.cream, glow: 0.9 });
    kit.lamp({ x: x - side * 0.4, y: 5.9, z, color: "#ffc98a", intensity: 2.6, distance: 6, decay: 1.6 });
  }
  kit.model({ shadow: false, parts: sconce });

  // Red velvet: tall drapes gathered back in the two back corners, and a valance across the top of the back wall
  const velvet = new THREE.MeshStandardMaterial({ color: C.velvet, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  drape(kit, { x0: -X + 3.6, x1: -X + 0.1, z: -Z + 0.35, top: H - 0.4, bottom: 0, folds: 7, amp: 0.14, gather: 0.55, tieY: 2.8, mat: velvet });
  drape(kit, { x0: X - 3.6, x1: X - 0.1, z: -Z + 0.35, top: H - 0.4, bottom: 0, folds: 7, amp: 0.14, gather: 0.55, tieY: 2.8, mat: velvet });
  // (behind the LED wall's frame and the ACE STUDIO sign, so it frames them instead of covering them)
  drape(kit, { x0: -X + 0.2, x1: X - 0.2, z: -Z + 0.2, top: H - 0.36, bottom: H - 1.05, folds: 40, amp: 0.06, mat: velvet });
  // tie-backs: brass hooks with a gold rope
  for (const side of [-1, 1]) {
    kit.rbox({ x: side * (X - 0.6), z: -Z + 0.5, y: 2.7, w: 0.9, h: 0.14, d: 0.18, material: brass, shadow: false });
  }

  // Marquee bulbs along the bottom of the valance (steady, never chasing)
  const bulbGeo = new THREE.SphereGeometry(0.06, 10, 8);
  const bulbs = [];
  for (let x = -X + 0.6; x <= X - 0.6; x += 0.5) if (Math.abs(x) > 7.5) bulbs.push(x);   // not across the LED wall's frame
  const bim = new THREE.InstancedMesh(bulbGeo, kit.glow(C.bulb, 1.25), bulbs.length);
  const M = new THREE.Matrix4();
  bulbs.forEach((x, i) => bim.setMatrixAt(i, M.makeTranslation(x, H - 1.1, -Z + 0.34)));
  kit.add(bim);
  return r;
}

// ---- The audience ---------------------------------------------------------------------------------------------------
/** Tiered theatre seats either side of the aisle, with the studio audience in most of them. Every seat can be sat in
 *  (E, or click it): a person sitting down takes the place of the audience member who was there.
 *  Returns { tick(t, cheer, tense), seats: [{x, z, h}], occupy(list of {x, z}) }. */
export function seating(kit, { rows = 4, z0 = 6.3, dz = 1.5, rise = 0.42, xIn = 3.3, xOut = 14.3, step = 0.75 } = {}) {
  const { THREE } = kit;
  const mobile = kit.mobile;
  const seats = [];
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      const y = r * rise, z = z0 + r * dz;
      for (let x = xIn; x <= xOut + 0.01; x += step) seats.push({ x: side * x, z, y, h: 0.47, row: r, side });   // h: above the riser
    }
  }
  // Risers: a wood step per row (the front row is on the floor), a brass nosing, and soft aisle lights
  const risers = [], nose = [];
  const xMid = (xIn + xOut) / 2, xW = xOut - xIn + 1.2;
  for (const side of [-1, 1]) {
    for (let r = 1; r < rows; r++) {
      const z = z0 + r * dz, deep = r === rows - 1 ? 2.4 : dz;
      const zc = z - dz / 2 + deep / 2;
      risers.push([side * xMid, 0, zc, xW, r * rise, deep]);
      nose.push([side * xMid, r * rise - 0.03, z - dz / 2 + 0.02, xW, 0.04, 0.05]);
      kit.block({ x: side * xMid, z: zc, w: xW, d: deep, h: r * rise });
    }
    // (the seat rows themselves aren't solid: sitting down puts you in the seat, and a solid seat would push you out)
    // the rail at the very back
    nose.push([side * xMid, (rows - 1) * rise, z0 + (rows - 1) * dz + 1.6, xW, 0.95, 0.06]);
  }
  slabs(kit, risers, C.walnut, {}, { r: 0.04 });
  slabs(kit, nose, C.brass, METAL);
  const aisle = [];
  for (const side of [-1, 1]) for (let r = 1; r < rows; r++) aisle.push([side * (xIn - 0.55), r * rise - 0.12, z0 + r * dz - dz / 2 + 0.03, 0.18, 0.05, 0.02]);
  boxes(kit, aisle, kit.glow("#ffc98a", 0.9));

  // Seats: a plump velvet cushion and back between two chunky arms on a dark stand, one draw call each part
  // (instanced, so never baked: the hemisphere light and the live pool light them)
  const n = seats.length;
  const velvet = matte(kit, C.seat, { roughness: 0.92 }), stand = matte(kit, "#2a1c16");
  const parts = [
    [rbox(kit, 0.56, 0.16, 0.5, 0.06, true), velvet, (s, p) => p.set(s.x, s.y + 0.39, s.z - 0.06)],
    [rbox(kit, 0.56, 0.6, 0.14, 0.06, true), velvet, (s, p) => p.set(s.x, s.y + 0.74, s.z + 0.21)],
    [rbox(kit, 0.68, 0.34, 0.44, 0.04, true), stand, (s, p) => p.set(s.x, s.y + 0.17, s.z)],
  ];
  const meshes = parts.map(([geo, mat, at]) => {
    const im = new THREE.InstancedMesh(geo, mat, n);
    const m = new THREE.Matrix4(), p = new THREE.Vector3();
    seats.forEach((s, i) => { at(s, p); im.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)); });
    im.receiveShadow = true;
    kit.add(im);
    return im;
  });

  // The studio audience: most seats taken, a few on the aisle end of the front row left free for people
  const people = [];
  seats.forEach((s, i) => {
    const free = s.row === 0 && Math.abs(s.x) < xIn + step * 3.5;
    const seed = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    if (!free && Math.abs(seed) < 0.82) people.push({ seat: i, x: s.x, y: s.y + 0.47, z: s.z - 0.02, seed: Math.abs(seed) * 10 });
  });
  // The audience are blocky plastic people like everyone else in the Hangout: a rounded torso with the arms resting
  // on it, a rounded head and a cap of hair, in one draw call per part.
  const bodyGeo = rbox(kit, 0.46, 0.5, 0.28, 0.07, true);
  const headGeo = rbox(kit, 0.3, 0.3, 0.3, 0.07, true);
  const hairGeo = rbox(kit, 0.32, 0.1, 0.32, 0.04, true);
  const plastic = () => new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
  const bodies = new THREE.InstancedMesh(bodyGeo, plastic(), people.length);
  const heads = new THREE.InstancedMesh(headGeo, plastic(), people.length);
  const hairs = new THREE.InstancedMesh(hairGeo, plastic(), people.length);
  // two dark eyes on the front of each head (they face the stage), one draw call for all of them
  const eyeGeo = kit.pk.merge([-1, 1].map(s => [new THREE.BoxGeometry(0.045, 0.06, 0.02), kit.pk.T(s * 0.065, 0.02, 0.15)]));
  const eyes = new THREE.InstancedMesh(eyeGeo, new THREE.MeshBasicMaterial({ color: "#1a1412" }), people.length);
  const shirts = ["#c0433a", "#3a6ea0", "#4a8a54", "#d08a3a", "#7a4a8a", "#3a8a8a", "#8a8070", "#c06a84", "#d8b048", "#5a524c", "#ece0c8"];
  const skins = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac"];
  const hairCols = ["#2a1a10", "#4a2c18", "#1a1a1a", "#a8742a", "#6a3a1a", "#d8c090"];
  const col = new THREE.Color();
  people.forEach((p, i) => {
    bodies.setColorAt(i, col.set(shirts[Math.floor(p.seed * 7.3) % shirts.length]));
    heads.setColorAt(i, col.set(skins[Math.floor(p.seed * 13) % skins.length]));
    hairs.setColorAt(i, col.set(hairCols[Math.floor(p.seed * 17) % hairCols.length]));
  });
  bodies.castShadow = heads.castShadow = hairs.castShadow = eyes.castShadow = false;
  kit.add(bodies); kit.add(heads); kit.add(hairs); kit.add(eyes);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0), pos = new THREE.Vector3();
  const face = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  const hidden = new Set();                                // seats a real person is sitting in
  let last = -1;
  return {
    seats, meshes,
    /** Real people sitting down: the audience member in that seat makes room. list: [{x, z}] */
    occupy(list) {
      hidden.clear();
      for (const o of list) {
        const i = seats.findIndex(s => Math.abs(s.x - o.x) < 0.3 && Math.abs(s.z - o.z) < 0.4);
        if (i >= 0) hidden.add(i);
      }
    },
    tick(t, cheer, tense) {
      if (mobile && Math.floor(t * 15) === last) return;
      last = Math.floor(t * 15);
      people.forEach((p, i) => {
        if (hidden.has(p.seat)) {
          m.compose(zero, q, zero);
          bodies.setMatrixAt(i, m); heads.setMatrixAt(i, m); hairs.setMatrixAt(i, m); eyes.setMatrixAt(i, m);
          return;
        }
        const hop = cheer > 0.05 ? Math.max(0, Math.sin(t * 7 + p.seed * 5)) * 0.14 * Math.min(1, cheer) : 0;
        const sway = Math.sin(t * (tense ? 0.5 : 1.1) + p.seed) * 0.03;
        q.copy(face);
        pos.set(p.x + sway, p.y + 0.27 + hop, p.z);
        bodies.setMatrixAt(i, m.compose(pos, q, one));
        pos.y += 0.42;
        heads.setMatrixAt(i, m.compose(pos, q, one));
        eyes.setMatrixAt(i, m);
        pos.y += 0.17;
        hairs.setMatrixAt(i, m.compose(pos, q, one));
      });
      bodies.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      hairs.instanceMatrix.needsUpdate = true;
      eyes.instanceMatrix.needsUpdate = true;


    },
  };
}

// ---- TV cameras -----------------------------------------------------------------------------------------------------
/** A studio camera on a pedestal at x, z, pointed at aim [x, y, z]. Returns { group, tally(on) }. */
export function tvCamera(kit, { x, z, aim, label }) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = Math.atan2(aim[0] - x, aim[2] - z);        // local +z points at what it films
  const dark = matte(kit, "#2a2624", { roughness: 0.7 }), grey = matte(kit, "#6b645c", { roughness: 0.65 }), body = matte(kit, "#d8cdb8", { roughness: 0.7 });
  const add = (geo, mat, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = !kit.mobile; g.add(o); return o; };
  // the pedestal: a chunky three-wheeled base, a fat column and a steering ring
  add(kit.pk.lathe([[0, 0], [0.48, 0], [0.5, 0.04], [0.5, 0.12], [0.44, 0.18], [0, 0.18]], 3), dark, 0, 0.08, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
    add(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 14), grey, Math.sin(a) * 0.38, 0.08, Math.cos(a) * 0.38, 0).rotation.z = Math.PI / 2;
  }
  add(kit.pk.cyl(0.13, 1.05, 16, 0.02), grey, 0, 0.78, 0);
  add(new THREE.TorusGeometry(0.34, 0.035, 8, 28), dark, 0, 1.02, 0, Math.PI / 2);
  // the head: body, lens, hood, viewfinder, pan bars
  const head = new THREE.Group();
  head.position.set(0, 1.4, 0);
  head.rotation.x = -Math.atan2(aim[1] - 1.45, Math.hypot(aim[0] - x, aim[2] - z)) * 0.8;
  g.add(head);
  const hadd = (geo, mat, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = !kit.mobile; head.add(o); return o; };
  hadd(rbox(kit, 0.2, 0.14, 0.2), dark, 0, -0.14, 0);
  hadd(rbox(kit, 0.34, 0.38, 0.6, 0.06), body, 0, 0.05, 0);                   // a chunky cream camera body
  hadd(kit.pk.cyl(0.12, 0.38, 18, 0.02), dark, 0, 0.02, 0.45, Math.PI / 2);
  hadd(new THREE.CylinderGeometry(0.1, 0.1, 0.01, 18), kit.glow("#3a4a6a", 0.6), 0, 0.02, 0.645, Math.PI / 2);
  hadd(rbox(kit, 0.34, 0.3, 0.06, 0.02), dark, 0, 0.04, 0.68);              // matte box
  hadd(rbox(kit, 0.24, 0.19, 0.18, 0.04), dark, 0, 0.32, -0.18);            // viewfinder
  const vf = hadd(new THREE.PlaneGeometry(0.18, 0.13), kit.glow("#7a8aa8", 0.7), 0, 0.32, -0.275);
  vf.rotation.y = Math.PI;
  for (const sx of [-0.28, 0.28]) {
    const bar = hadd(kit.pk.cyl(0.026, 0.75, 10), grey, sx, -0.1, -0.5, Math.PI / 2 - 0.35);
    void bar;
  }
  const tallyMat = new THREE.MeshBasicMaterial({ color: "#3a1010", toneMapped: false });
  hadd(rbox(kit, 0.09, 0.06, 0.06, 0.015), tallyMat, 0, 0.27, 0.14).userData.keep = true;
  // the number on the back, for whoever stands behind it
  const tag = kit.canvas({ w: 0.26, h: 0.12, px: 160, draw: (c, W, H) => {
    c.fillStyle = "#14110f"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#ffd59a"; c.font = "700 64px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(label, W / 2, H / 2 + 3);
  } });
  kit.root.remove(tag.mesh);
  tag.mesh.position.set(0, 0.04, -0.302); tag.mesh.rotation.y = Math.PI;
  head.add(tag.mesh);
  kit.add(g);
  mergeStatic(kit, g);
  kit.block({ x, z, w: 0.9, d: 0.9, h: 1.8 });
  let on = false;
  return { group: g, tally(v) { if (v === on) return; on = v; tallyMat.color.set(v ? "#ff3030" : "#3a1010"); } };
}

/** A camera crane on a tripod: the arm drifts slowly from side to side over the stage. Returns { group, tick(t), tally(on) }. */
export function jib(kit, { x, z, toward, len = 6.5 }) {
  const { THREE } = kit;
  const dark = matte(kit, "#2a2624", { roughness: 0.7 }), grey = matte(kit, "#6b645c", { roughness: 0.65 });
  const base = new THREE.Group();
  base.position.set(x, 0, z);
  const add = (p, geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = !kit.mobile; p.add(o); return o; };
  for (let i = 0; i < 3; i++) {                          // tripod legs
    const a = (i / 3) * Math.PI * 2;
    const leg = add(base, new THREE.CylinderGeometry(0.05, 0.065, 2.3, 10), grey, Math.sin(a) * 0.45, 1.05, Math.cos(a) * 0.45);
    leg.rotation.set(Math.cos(a) * 0.38, 0, -Math.sin(a) * 0.38);
  }
  add(base, kit.pk.cyl(0.15, 0.3, 16, 0.03), dark, 0, 2.15, 0);
  const yaw = moving(new THREE.Group());                 // the arm drifts: never baked
  yaw.position.y = 2.35;
  base.add(yaw);
  const arm = new THREE.Group();
  // The camera end is only a little up. (It used to rise to ~4 m, right across the sightline from the door and the
  // audience to the right-hand side screen: Dec 29.)
  arm.rotation.x = -0.07;
  yaw.add(arm);
  add(arm, rbox(kit, 0.2, 0.2, len + 1.6, 0.05), grey, 0, 0, len / 2 - 0.8);
  add(arm, rbox(kit, 0.52, 0.52, 0.52, 0.08), dark, 0, -0.1, -1.4);   // counterweights
  add(arm, rbox(kit, 0.44, 0.44, 0.3, 0.07), dark, 0, -0.1, -1.0);
  const cam = new THREE.Group();
  cam.position.set(0, -0.15, len);
  arm.add(cam);
  add(cam, rbox(kit, 0.3, 0.32, 0.5, 0.06), matte(kit, "#d8cdb8", { roughness: 0.7 }), 0, -0.15, 0).rotation.x = 0.5;
  add(cam, kit.pk.cyl(0.1, 0.3, 16, 0.02), dark, 0, -0.3, 0.2).rotation.x = Math.PI / 2 + 0.5;
  const tallyMat = new THREE.MeshBasicMaterial({ color: "#3a1010", toneMapped: false });
  add(cam, rbox(kit, 0.07, 0.05, 0.05, 0.012), tallyMat, 0, 0.04, 0.1);
  kit.add(base);
  for (const part of [cam, arm]) mergeStatic(kit, part);
  kit.block({ x, z, w: 1.2, d: 1.2, h: 2.4 });
  const yaw0 = Math.atan2(toward[0] - x, toward[1] - z);
  yaw.rotation.y = yaw0;
  let on = false;
  return {
    group: base,
    /** Where the camera on the end is right now, and the way it's facing. */
    where(out) { cam.updateMatrixWorld(true); return cam.getWorldPosition(out); },
    tick(t) { yaw.rotation.y = yaw0 + Math.sin(t * 0.09) * 0.3; arm.rotation.x = -0.07 + Math.sin(t * 0.07 + 1) * 0.04; },
    tally(v) { if (v === on) return; on = v; tallyMat.color.set(v ? "#ff3030" : "#3a1010"); },
  };
}

// ---- The sound desk ------------------------------------------------------------------------------------------------------
export const PADS = [
  { id: "applause", label: "Applause", color: "#e8a64a" }, { id: "fanfare", label: "Fanfare", color: "#d9b84a" },
  { id: "drumroll", label: "Drum roll", color: "#c2703a" }, { id: "rimshot", label: "Ba-dum-tss", color: "#a8603a" },
  { id: "correct", label: "Correct", color: "#4a9a5a" }, { id: "wrong", label: "Wrong", color: "#b8433a" },
  { id: "suspense", label: "Suspense", color: "#6a4a9a" }, { id: "reveal", label: "Reveal", color: "#3a7a9a" },
];
export const HOUSE = [{ id: "up", label: "House up" }, { id: "show", label: "Show" }, { id: "down", label: "House down" }];

/** The control desk at x, z, facing the stage at look [x, z]. The desk top is one canvas (pads and house light
 *  buttons); click it and onPad(id) / onHouse(id) run. monitors: [texture, texture] shown on the two screens.
 *  Returns { stand: {x, z}, set({house, pressed}) }. */
export function soundDesk(kit, { x, z, look, monitors, onPad, onHouse }) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const theta = Math.atan2(-(look[0] - x), -(look[1] - z));   // local -z faces the stage, the operator stands at +z
  g.rotation.y = theta;
  const wood = matte(kit, C.walnut), dark = matte(kit, "#221a16", { roughness: 0.7 }), brass = matte(kit, C.brass, METAL);
  const add = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; g.add(o); return o; };
  add(rbox(kit, 3.0, 0.82, 1.0, 0.06), wood, 0, 0.41, 0);
  add(rbox(kit, 3.1, 0.08, 1.1, 0.03), brass, 0, 0.86, 0);
  for (const sx of [-1.25, 1.25]) add(rbox(kit, 0.22, 0.06, 1.04, 0.02), dark, sx, 0.05, 0);   // a dark kick at each end
  // the sloped work surface (the canvas), tipped up towards the operator
  let state = { house: "show", pressed: null, hover: null };
  const zones = [];
  const top = kit.canvas({ w: 2.8, h: 0.8, px: 1120, draw: (c, W, H) => {
    zones.length = 0;
    c.fillStyle = "#1a1412"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#2a201b"; c.fillRect(8, 8, W * 0.7 - 16, H - 16); c.fillRect(W * 0.7 + 8, 8, W * 0.3 - 16, H - 16);
    c.textBaseline = "middle"; c.textAlign = "center";
    c.font = "600 22px Rajdhani, sans-serif"; c.fillStyle = "#c9b8a0";
    c.fillText("SOUND · EVERYONE IN THE STUDIO HEARS IT", W * 0.35, 28);
    c.fillText("HOUSE LIGHTS", W * 0.85, 28);
    const pw = (W * 0.7 - 40) / 4, ph = (H - 70) / 2;
    PADS.forEach((p, i) => {
      const px = 20 + (i % 4) * pw, py = 50 + Math.floor(i / 4) * ph;
      const hot = state.pressed === p.id, hov = state.hover === "pad:" + p.id;
      c.fillStyle = hot ? "#fff1d6" : p.color;
      c.globalAlpha = hot ? 1 : hov ? 0.95 : 0.78;
      c.beginPath(); c.roundRect(px + 6, py + 6, pw - 12, ph - 12, 14); c.fill();
      c.globalAlpha = 1;
      c.fillStyle = hot ? "#2a1a10" : "#1a0f08"; c.font = "700 36px Rajdhani, sans-serif";
      c.fillText(p.label, px + pw / 2, py + ph / 2 + 2);
      zones.push({ x: px, y: py, w: pw, h: ph, kind: "pad", id: p.id });
    });
    const hx = W * 0.7 + 20, hw = W * 0.3 - 40, hh = (H - 70) / 3;
    HOUSE.forEach((h, i) => {
      const y = 50 + i * hh, on = state.house === h.id, hov = state.hover === "house:" + h.id;
      c.fillStyle = on ? "#ffd59a" : hov ? "#5a463a" : "#3a2c24";
      c.beginPath(); c.roundRect(hx + 4, y + 5, hw - 8, hh - 10, 12); c.fill();
      c.fillStyle = on ? "#2a1a10" : "#e8d8c0"; c.font = "700 32px Rajdhani, sans-serif";
      c.fillText(h.label, hx + hw / 2, y + hh / 2 + 2);
      zones.push({ x: hx, y, w: hw, h: hh, kind: "house", id: h.id });
    });
  } });
  kit.root.remove(top.mesh);
  top.mesh.position.set(0, 0.93, 0.06);
  top.mesh.rotation.x = -Math.PI / 2 + 0.28;
  g.add(top.mesh);
  const hitZone = hit => {
    if (!hit || !hit.uv) return null;
    const px = hit.uv.x * top.W, py = (1 - hit.uv.y) * top.H;
    return zones.find(q => px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h) || null;
  };
  kit.click(top.mesh, hit => {
    const zn = hitZone(hit);
    if (!zn) return;
    if (zn.kind === "pad") onPad(zn.id); else onHouse(zn.id);
  });
  kit.hover(top.mesh, hit => {
    const zn = hitZone(hit);
    const k = zn ? `${zn.kind}:${zn.id}` : null;
    if (k !== state.hover) { state.hover = k; top.redraw(); }
  });
  // a bridge at the back with two monitors facing the operator: the LED wall and the scoreboard
  add(rbox(kit, 2.9, 0.1, 0.32, 0.03), dark, 0, 1.0, -0.38);
  [-0.72, 0.72].forEach((mx, i) => {
    add(rbox(kit, 1.2, 0.74, 0.08, 0.03), dark, mx, 1.45, -0.43);
    add(rbox(kit, 0.1, 0.4, 0.1, 0.02), dark, mx, 1.15, -0.42);
    const tex = monitors[i];
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.6), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    scr.position.set(mx, 1.45, -0.385);
    g.add(scr);
  });
  // a gooseneck desk lamp
  add(kit.pk.cyl(0.1, 0.04, 16, 0.01), dark, 1.3, 0.92, 0.3);
  const neck = add(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 8), dark, 1.3, 1.15, 0.25);
  neck.rotation.x = -0.3;
  const shade = add(kit.pk.lathe([[0.03, 0], [0.11, 0.1], [0.1, 0.12], [0.03, 0.04]], 16), brass, 1.3, 1.3, 0.16);
  shade.rotation.x = Math.PI;
  add(new THREE.CylinderGeometry(0.075, 0.075, 0.01, 14), kit.glow("#ffd59a", 1), 1.3, 1.2, 0.16);
  kit.add(g);
  mergeStatic(kit, g);
  kit.block({ x, z, w: 3.0, d: 3.0, h: 1.0 });
  const back = new THREE.Vector3(Math.sin(theta), 0, Math.cos(theta));   // local +z in the world
  let pressT = 0;
  return {
    stand: { x: x + back.x * 1.1, z: z + back.z * 1.1 },
    mesh: top.mesh,
    set(s) {
      if (s.pressed) pressT = performance.now();
      const k = JSON.stringify([s.house, s.pressed]);
      if (k === JSON.stringify([state.house, state.pressed])) return;
      state = { ...state, ...s };
      top.redraw();
    },
    tick() { if (state.pressed && performance.now() - pressT > 900) { state.pressed = null; top.redraw(); } },
  };
}

// ---- The APPLAUSE sign ----------------------------------------------------------------------------------------------------
/** A lightbox over the stage facing the audience. tick(dt) fades it towards lit(on) slowly (never a flash). */
export function applauseSign(kit, { x, y, z, hangTo }) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const box = new THREE.Mesh(rbox(kit, 3.3, 0.9, 0.3, 0.08), matte(kit, "#2a1e18", { roughness: 0.7 }));
  g.add(box);
  const face = kit.canvas({ w: 3.0, h: 0.64, px: 900, draw: (c, W, H) => {
    c.fillStyle = "#3a0c0c"; c.fillRect(0, 0, W, H);
    c.font = "800 150px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillStyle = "#ffe8d0"; c.fillText("APPLAUSE", W / 2, H / 2 + 6);
  } });
  kit.root.remove(face.mesh);
  face.mesh.position.z = 0.155;
  g.add(face.mesh);
  for (const sx of [-1.2, 1.2]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, hangTo - y - 0.4, 8), matte(kit, "#3a3230"));

    rod.position.set(sx, (hangTo - y) / 2 + 0.2, 0);
    g.add(rod);
  }
  kit.add(g);
  const mat = face.mesh.material;
  let level = 0, want = 0;
  const dim = new THREE.Color(0.16, 0.12, 0.12), full = new THREE.Color(1, 1, 1);
  mat.color.copy(dim);
  return {
    lit(v) { want = v ? 1 : 0; },
    tick(dt) {
      if (Math.abs(level - want) < 0.002) return;
      level += Math.sign(want - level) * Math.min(Math.abs(want - level), dt * (want ? 2.2 : 0.8));
      mat.color.copy(dim).lerp(full, level);
    },
  };
}

// ---- The Hall of Fame cabinet ---------------------------------------------------------------------------------------------
/** A glass-fronted trophy cabinet against a wall at x, z (ry turns it to face into the room), one trophy per show.
 *  shows: [{ id, title, color }]. onPick(id) when someone clicks a trophy. Returns { stand }. */
export function hallOfFame(kit, { x, z, ry, shows, onPick }) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const wood = matte(kit, C.walnut), dark = matte(kit, C.walnutDark);
  const W = 4.2, Hh = 2.9, Dd = 0.62;
  const add = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.receiveShadow = true; g.add(o); return o; };
  add(rbox(kit, W + 0.24, 0.3, Dd + 0.12, 0.05), dark, 0, 0.15, 0);                    // plinth
  add(rbox(kit, W - 0.2, Hh, 0.06, 0.02), matte(kit, C.velvet, { roughness: 0.95 }), 0, 0.3 + Hh / 2, -Dd / 2 + 0.03);
  for (const sx of [-1, 1]) add(rbox(kit, 0.14, Hh, Dd, 0.04), wood, sx * (W / 2 - 0.07), 0.3 + Hh / 2, 0);
  add(rbox(kit, W + 0.24, 0.26, Dd + 0.12, 0.06), wood, 0, 0.3 + Hh + 0.13, 0);          // crown
  const SHELF = 1.3;                                       // the top row of trophies stands on a shelf, the other on the floor of it
  add(rbox(kit, W - 0.14, 0.06, Dd - 0.05, 0.02), wood, 0, 0.3 + SHELF - 0.03, 0);
  add(rbox(kit, W - 0.3, 0.04, 0.05, 0.015), kit.glow("#ffd59a", 1), 0, 0.3 + Hh - 0.06, Dd / 2 - 0.08);   // the light inside
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.1, Hh), new THREE.MeshStandardMaterial({ color: "#c8d8e0", transparent: true, opacity: 0.1, roughness: 0.1, metalness: 0, depthWrite: false }));
  glass.position.set(0, 0.3 + Hh / 2, Dd / 2);
  glass.raycast = () => {};
  g.add(glass);
  // the header: brass letters on the crown
  const head = kit.canvas({ w: 3.0, h: 0.34, px: 900, transparent: true, draw: (c, Wc, Hc) => {
    c.clearRect(0, 0, Wc, Hc);
    c.font = "800 78px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#e6c27a";
    c.fillText("HALL OF FAME", Wc / 2, Hc / 2 + 4);
  } });
  kit.root.remove(head.mesh);
  head.mesh.position.set(0, 0.3 + Hh + 0.42, 0.05);
  g.add(head.mesh);
  add(rbox(kit, 3.2, 0.42, 0.06, 0.02), dark, 0, 0.3 + Hh + 0.42, 0.01);
  // a trophy per show: a gold cup on a base in the show's colour, its name on a brass plate
  const pts = [[0, 0], [0.13, 0], [0.13, 0.03], [0.05, 0.06], [0.035, 0.2], [0.05, 0.24], [0.17, 0.32], [0.2, 0.5], [0.19, 0.52], [0.16, 0.36], [0.04, 0.26]].map(([a, b]) => new THREE.Vector2(a, b));
  const cupGeo = new THREE.LatheGeometry(pts, 24);
  const gold = matte(kit, "#d9a84a", { metalness: 0.4, roughness: 0.45 });
  const handleGeo = new THREE.TorusGeometry(0.08, 0.022, 8, 16, Math.PI);
  // the trophies in rows of up to four (eight shows: four on the shelf, four on the cabinet's floor)
  const PER = Math.min(4, Math.max(3, Math.ceil(shows.length / 2))), STEP = (W - 0.3) / PER;
  shows.forEach((s, i) => {
    const col = i % PER, row = Math.floor(i / PER);
    const t = new THREE.Group();
    t.position.set((col - (PER - 1) / 2) * STEP, 0.3 + (row === 0 ? SHELF : 0.02), 0.02);
    const base = new THREE.Mesh(rbox(kit, 0.36, 0.18, 0.36, 0.04), matte(kit, s.color, { roughness: 0.7 }));
    base.position.y = 0.08; t.add(base);
    const cup = new THREE.Mesh(cupGeo, gold); cup.position.y = 0.16; cup.scale.setScalar(1.25); t.add(cup);
    for (const sx of [-1, 1]) { const h = new THREE.Mesh(handleGeo, gold); h.position.set(sx * 0.24, 0.74, 0); h.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2; t.add(h); }
    const plate = kit.canvas({ w: Math.min(0.9, STEP - 0.08), h: 0.16, px: 360, draw: (c, Wc, Hc) => {
      c.fillStyle = "#b8893a"; c.fillRect(0, 0, Wc, Hc);
      c.fillStyle = "#2a1a08"; c.textAlign = "center"; c.textBaseline = "middle";
      let size = 40;
      do { c.font = `700 ${size}px Rajdhani, sans-serif`; size -= 2; } while (c.measureText(s.title).width > Wc - 16 && size > 14);
      c.fillText(s.title, Wc / 2, Hc / 2 + 2);
    } });
    kit.root.remove(plate.mesh);
    plate.mesh.position.set(0, 0.06, 0.25);
    plate.mesh.rotation.x = -0.25;
    t.add(plate.mesh);
    g.add(t);
  });
  kit.add(g);
  mergeStatic(kit, g);
  // which trophy was clicked: by where on the cabinet (the trophies are merged into a few meshes)
  const local = new THREE.Vector3();
  kit.click(g, hit => {
    g.worldToLocal(local.copy(hit.point));
    const col = Math.max(0, Math.min(PER - 1, Math.round(local.x / STEP + (PER - 1) / 2))), row = local.y > 0.3 + SHELF - 0.05 ? 0 : 1;
    const s = shows[row * PER + col];
    if (s) onPick(s.id);
  });
  const f = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
  const right = new THREE.Vector3(Math.cos(ry), 0, -Math.sin(ry));
  kit.block({ x: x + f.x * 0.05, z: z + f.z * 0.05, w: Math.abs(right.x) * W + Math.abs(f.x) * Dd + 0.2, d: Math.abs(right.z) * W + Math.abs(f.z) * Dd + 0.2, h: 3.4 });
  return { stand: { x: x + f.x * 1.3, z: z + f.z * 1.3 } };
}

// ---- Show posters -----------------------------------------------------------------------------------------------------------
const MOTIF = {
  bigboard(c, W, H, col) {                                 // the board: a grid of value tiles
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
      c.fillStyle = "#1c2f9a"; c.fillRect(W * 0.14 + k * W * 0.18, H * 0.3 + r * H * 0.085, W * 0.16, H * 0.075);
      c.fillStyle = col; c.font = `700 ${W * 0.06}px Rajdhani, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(String((r + 1) * 200), W * 0.22 + k * W * 0.18, H * 0.34 + r * H * 0.085);
    }
  },
  summit(c, W, H, col) {                                   // a mountain with a snowy peak and a flag
    c.fillStyle = "#2a3a7a"; c.beginPath(); c.moveTo(W * 0.08, H * 0.66); c.lineTo(W * 0.5, H * 0.26); c.lineTo(W * 0.92, H * 0.66); c.fill();
    c.fillStyle = "#e7ecff"; c.beginPath(); c.moveTo(W * 0.4, H * 0.355); c.lineTo(W * 0.5, H * 0.26); c.lineTo(W * 0.6, H * 0.355); c.lineTo(W * 0.53, H * 0.33); c.lineTo(W * 0.47, H * 0.36); c.fill();
    c.fillStyle = col; c.fillRect(W * 0.5, H * 0.19, W * 0.012, H * 0.07); c.fillRect(W * 0.512, H * 0.19, W * 0.09, H * 0.035);
  },
  spin(c, W, H, col) {                                     // a wheel
    const cx = W / 2, cy = H * 0.45, r = W * 0.32, cols = ["#c0392b", "#2d5f8a", "#d08a2a", "#3f7a4a", "#6a3f7a", "#2f7a7a"];
    for (let i = 0; i < 12; i++) { c.fillStyle = cols[i % cols.length]; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, r, i * Math.PI / 6, (i + 1) * Math.PI / 6); c.fill(); }
    c.strokeStyle = col; c.lineWidth = W * 0.02; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    c.fillStyle = col; c.beginPath(); c.arc(cx, cy, r * 0.18, 0, Math.PI * 2); c.fill();
  },
  hunted(c, W, H, col) {                                   // the chase board: steps down to home
    for (let i = 0; i < 7; i++) { c.fillStyle = i < 2 ? "#8a1f26" : i === 6 ? "#2f7a3a" : "#1c2a6a"; c.fillRect(W * 0.2, H * 0.24 + i * H * 0.058, W * 0.6, H * 0.05); }
    c.fillStyle = col; c.beginPath(); c.arc(W * 0.5, H * 0.265, W * 0.035, 0, Math.PI * 2); c.fill();
  },
  longshot(c, W, H, col) {                                 // a target with an arrow far from the middle
    const cx = W / 2, cy = H * 0.45;
    [0.32, 0.24, 0.16, 0.08].forEach((r, i) => { c.fillStyle = i % 2 ? "#0b3a44" : "#126a6a"; c.beginPath(); c.arc(cx, cy, W * r, 0, Math.PI * 2); c.fill(); });
    c.strokeStyle = col; c.lineWidth = W * 0.015; c.beginPath(); c.moveTo(W * 0.15, H * 0.2); c.lineTo(cx + W * 0.25, cy - W * 0.06); c.stroke();
  },
  trivia(c, W, H, col) {                                   // four answer tiles, A to D
    const cols = ["#c0392b", "#2d5f8a", "#c08a2a", "#3f7a4a"];
    "ABCD".split("").forEach((L, i) => {
      const x = W * 0.14 + (i % 2) * W * 0.38, y = H * 0.24 + Math.floor(i / 2) * H * 0.2;
      c.fillStyle = cols[i]; c.fillRect(x, y, W * 0.34, H * 0.16);
      c.fillStyle = "#f4ead8"; c.font = `700 ${W * 0.12}px Rajdhani, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(L, x + W * 0.17, y + H * 0.085);
    });
    c.fillStyle = col; c.fillRect(W * 0.14, H * 0.645, W * 0.72, H * 0.008);
  },
  punchline(c, W, H, col) {                                // a microphone on a stand in front of a brick wall
    c.fillStyle = "#5a2a22";
    for (let r = 0; r < 7; r++) for (let k = -1; k < 5; k++) c.fillRect(W * 0.12 + k * W * 0.19 + (r % 2) * W * 0.095, H * 0.2 + r * H * 0.06, W * 0.17, H * 0.05);
    c.fillStyle = "#1a1210"; c.fillRect(0, H * 0.2, W * 0.12, H * 0.45); c.fillRect(W * 0.88, H * 0.2, W * 0.12, H * 0.45);
    c.fillStyle = "#2a2226"; c.fillRect(W * 0.49, H * 0.36, W * 0.02, H * 0.26); c.fillRect(W * 0.4, H * 0.615, W * 0.2, H * 0.012);
    c.fillStyle = "#8a8a90"; c.beginPath(); c.ellipse(W * 0.5, H * 0.33, W * 0.045, H * 0.04, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = col; c.fillRect(W * 0.3, H * 0.645, W * 0.4, H * 0.008);
  },
  spotlight(c, W, H, col) {                                // a chair under one beam of light
    const gr = c.createLinearGradient(0, H * 0.15, 0, H * 0.65);
    gr.addColorStop(0, "rgba(255,220,160,.05)"); gr.addColorStop(1, "rgba(255,220,160,.35)");
    c.fillStyle = gr; c.beginPath(); c.moveTo(W * 0.44, H * 0.15); c.lineTo(W * 0.56, H * 0.15); c.lineTo(W * 0.78, H * 0.62); c.lineTo(W * 0.22, H * 0.62); c.fill();
    c.fillStyle = "#141418"; c.fillRect(W * 0.4, H * 0.42, W * 0.2, H * 0.12); c.fillRect(W * 0.4, H * 0.5, W * 0.2, H * 0.04); c.fillRect(W * 0.48, H * 0.54, W * 0.04, H * 0.06);
    c.fillStyle = col; c.fillRect(W * 0.3, H * 0.62, W * 0.4, H * 0.008);
  },
};
/** A framed poster for one show on a wall at x, y, z (ry faces it into the room), with a little brass picture light. */
export function poster(kit, { x, y, z, ry, show, parent }) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  const pw = 1.5, ph = 2.1;
  const frame = new THREE.Mesh(rbox(kit, pw + 0.22, ph + 0.22, 0.08, 0.035), matte(kit, C.walnutDark));
  g.add(frame);
  const art = kit.canvas({ w: pw, h: ph, px: 420, draw: (c, W, H) => {
    const gr = c.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, "#2a1a1a"); gr.addColorStop(1, "#120c0c");
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.strokeStyle = show.color; c.lineWidth = 6; c.strokeRect(14, 14, W - 28, H - 28);
    c.fillStyle = "#e6c27a"; c.font = "700 26px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText("ACE GAME SHOW STUDIO PRESENTS", W / 2, 50);
    try { (MOTIF[show.id] || (() => {}))(c, W, H, show.color); } catch { /* a poster's picture is decoration */ }
    const name = show.title.replace(/^ACE /, "");
    c.fillStyle = show.color;
    let size = 92;
    do { c.font = `800 ${size}px Rajdhani, sans-serif`; size -= 4; } while (c.measureText(name.toUpperCase()).width > W - 50 && size > 30);
    c.fillText(name.toUpperCase(), W / 2, H * 0.76);
    c.fillStyle = "#e8dccb"; c.font = "500 24px Rajdhani, sans-serif";
    const words = show.blurb.split(" "); const lines = []; let cur = "";
    for (const wd of words) { const t = cur ? cur + " " + wd : wd; if (c.measureText(t).width > W - 70 && cur) { lines.push(cur); cur = wd; } else cur = t; }
    if (cur) lines.push(cur);
    lines.slice(0, 3).forEach((l, i) => c.fillText(l, W / 2, H * 0.84 + i * 28));
    // (not in the Roblox/Minecraft map export, ?export=1: posters there can't be clicked)
    if (!/[?&]export=1\b/.test(location.search)) { c.fillStyle = "#9a8a78"; c.font = "600 20px Rajdhani, sans-serif"; c.fillText("CLICK FOR THE HALL OF FAME", W / 2, H - 34); }
  } });
  kit.root.remove(art.mesh);
  art.mesh.material.color.setScalar(0.82);                 // printed paper under a picture light, not a glowing screen
  art.mesh.position.z = 0.045;
  g.add(art.mesh);
  // the picture light: a chunky brass hood on a short arm, a warm strip under it
  const arm = new THREE.Mesh(rbox(kit, 0.9, 0.09, 0.16, 0.035), matte(kit, C.brass, METAL));
  arm.position.set(0, ph / 2 + 0.2, 0.16); g.add(arm);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.015, 0.08), kit.glow("#ffd59a", 1));
  glow.position.set(0, ph / 2 + 0.152, 0.17); g.add(glow);
  kit.lamp({ x: x + Math.sin(ry) * 0.55, y: y + ph / 2 - 0.1, z: z + Math.cos(ry) * 0.55, color: "#ffd59a", intensity: 1.6, distance: 3.2, decay: 1.6 });

  if (parent) parent.add(g); else kit.add(g);
  return { group: g, mesh: art.mesh };
}

// ---- The green room -----------------------------------------------------------------------------------------------------------
/** A corner where contestants wait: sofa and chair (seats), a coffee table, a dressing table with a mirror ringed with
 *  bulbs, a clothes rail and a plant. onLook() runs when someone uses the mirror or the rail ("Your look"). */
export function greenRoom(kit, { x0, x1, z0, z1, onLook }) {
  const { THREE } = kit;
  const wallX = x1;                                          // the room's right-hand wall
  const cz = (z0 + z1) / 2;
  kit.rug({ x: (x0 + x1) / 2 + 0.2, z: cz, w: x1 - x0 - 0.6, d: z1 - z0 - 0.6, color: "#5a2e24" });
  kit.rug({ x: (x0 + x1) / 2 + 0.2, z: cz, y: 0.002, w: x1 - x0 - 1.0, d: z1 - z0 - 1.0, color: "#6e3a2a" });
  // sofa against the wall, facing the stage side; a chair opposite; a coffee table between
  // (the side wall has pilasters every 4 m, at z = ..., -4, 0, 4, ...: things against the wall sit between them)
  const sz = -2;
  // Chunky sofa (base, two plump cushions, back, arms) and an armchair the same way: local +z is the way they face
  const sofaParts = (w, c, cDark) => [
    { x: 0, y: 0, z: 0, w: w - 0.1, h: 0.08, d: 0.8, color: C.ink, r: 0.02 },                    // plinth
    { x: 0, y: 0.06, z: 0, w, h: 0.24, d: 0.92, color: cDark, r: 0.06 },                          // base
    ...(w > 1.4 ? [-1, 1].map(s => ({ x: s * (w - 0.5) / 4, y: 0.28, z: 0.06, w: (w - 0.5) / 2 - 0.02, h: 0.14, d: 0.72, color: c, r: 0.06 }))
      : [{ x: 0, y: 0.28, z: 0.06, w: w - 0.5, h: 0.14, d: 0.72, color: c, r: 0.06 }]),
    { x: 0, y: 0.28, z: -0.34, w, h: 0.52, d: 0.24, color: cDark, r: 0.08 },                       // back
    ...[-1, 1].map(s => ({ x: s * (w / 2 - 0.12), y: 0.06, z: 0.02, w: 0.24, h: 0.5, d: 0.9, color: cDark, r: 0.08 })),   // arms
  ];
  kit.model({ x: wallX - 0.65, z: sz, ry: -Math.PI / 2, parts: sofaParts(2.1, "#a04a34", "#7a3426"), block: { w: 2.1, d: 0.92, h: 0.45 } });
  for (const dz of [-0.55, 0.55]) kit.seat({ x: wallX - 0.75, z: sz + dz, h: 0.42, facing: -Math.PI / 2, label: "Sit in the green room" });
  kit.model({ x: x0 + 1.2, z: sz - 0.2, ry: Math.PI / 2, parts: sofaParts(1.0, "#d8a050", "#b07a34"), block: { w: 1.0, d: 0.92, h: 0.45 } });
  kit.seat({ x: x0 + 1.2, z: sz - 0.2, h: 0.42, facing: Math.PI / 2, label: "Sit in the green room" });
  // a round-cornered coffee table with a mug and a stack of scripts
  const tx = (x0 + wallX) / 2 + 0.2;
  kit.model({ x: tx, z: sz, ry: Math.PI / 2, block: { w: 1.3, d: 0.7, h: 0.4 }, parts: [
    { x: 0, y: 0.32, z: 0, w: 1.3, h: 0.08, d: 0.7, color: C.walnut, r: 0.03 },
    ...[[-0.55, -0.26], [0.55, -0.26], [-0.55, 0.26], [0.55, 0.26]].map(([lx, lz]) => ({ x: lx, y: 0, z: lz, w: 0.08, h: 0.32, d: 0.08, color: C.walnutDark, r: 0.02 })),
    { x: -0.25, y: 0.4, z: 0.05, w: 0.32, h: 0.06, d: 0.42, color: C.cream, r: 0.01 },
    { shape: "cyl", r: 0.05, h: 0.1, sides: 14, x: 0.3, y: 0.4, z: -0.1, color: "#c0433a" },
  ] });
  // a floor lamp by the sofa (its light baked onto the corner) and a potted plant
  const lx = wallX - 0.55, lz = sz - 1.45;
  kit.model({ x: lx, z: lz, parts: [
    { shape: "cyl", r: 0.2, h: 0.05, sides: 20, x: 0, y: 0, z: 0, color: C.ink },
    { shape: "cyl", r: 0.025, h: 1.4, sides: 10, x: 0, y: 0.05, z: 0, color: C.brass, matOpts: METAL },
    { shape: "lathe", points: [[0.06, 0], [0.24, 0], [0.18, 0.34], [0.05, 0.34]], sides: 20, x: 0, y: 1.3, z: 0, color: C.cream, glow: 0.85 },
  ] });
  kit.lamp({ x: lx, y: 1.45, z: lz, color: "#ffcf96", intensity: 3, distance: 5, decay: 1.6 });
  const px = wallX - 0.6, pz = z0 + 0.6;
  kit.model({ x: px, z: pz, block: { w: 0.6, d: 0.6, h: 1.2 }, parts: [
    { shape: "lathe", points: [[0, 0], [0.2, 0], [0.26, 0.42], [0.28, 0.46], [0, 0.46]], sides: 18, x: 0, y: 0, z: 0, color: "#b0603a" },
    { shape: "ball", r: 0.34, sides: 12, x: 0, y: 0.82, z: 0, color: "#3f7a4a" },
    { shape: "ball", r: 0.24, sides: 10, x: 0.14, y: 1.12, z: 0.06, color: "#4a8a54" },
    { shape: "ball", r: 0.22, sides: 10, x: -0.16, y: 1.06, z: -0.08, color: "#356a40" },
  ] });

  // dressing table with a bulb-ringed mirror on the wall
  const mz = 2;
  const wood = matte(kit, C.walnut);
  kit.rbox({ x: wallX - 0.32, z: mz, w: 0.6, d: 1.7, h: 0.78, r: 0.04, material: wood, solid: true });
  kit.rbox({ x: wallX - 0.32, z: mz, y: 0.76, w: 0.66, d: 1.76, h: 0.06, r: 0.025, material: matte(kit, C.brass, METAL) });
  const mirror = kit.canvas({ w: 1.3, h: 0.95, px: 360, lit: true, x: wallX - 0.1, y: 1.65, z: mz, ry: -Math.PI / 2, draw: (c, W, H) => {
    const gr = c.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, "#8a9aa6"); gr.addColorStop(0.5, "#c8d2da"); gr.addColorStop(1, "#6a7a86");
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.fillStyle = "rgba(255,255,255,.25)"; c.beginPath(); c.moveTo(W * 0.1, 0); c.lineTo(W * 0.3, 0); c.lineTo(W * 0.05, H); c.lineTo(0, H); c.fill();
    c.fillStyle = "#2a1a10"; c.font = "700 34px Rajdhani, sans-serif"; c.textAlign = "center"; c.fillText("Change your look", W / 2, H - 26);
  } });
  kit.rbox({ x: wallX - 0.05, z: mz, y: 1.08, w: 0.07, d: 1.6, h: 1.2, r: 0.03, material: matte(kit, C.walnutDark) });
  const bulbGeo = new THREE.SphereGeometry(0.045, 10, 8);
  const ring = [];
  for (let i = 0; i < 6; i++) { ring.push([1.15 + i * 0.19, -0.72]); ring.push([1.15 + i * 0.19, 0.72]); }
  for (let i = 0; i < 6; i++) ring.push([2.13, -0.6 + i * 0.24]);
  const bim = new THREE.InstancedMesh(bulbGeo, kit.glow("#fff0d0", 1.2), ring.length);
  const M = new THREE.Matrix4();
  ring.forEach(([y, dz], i) => bim.setMatrixAt(i, M.makeTranslation(wallX - 0.12, y, mz + dz)));
  kit.add(bim);
  kit.lamp({ color: "#ffd8a8", intensity: 3.5, distance: 6, x: wallX - 1.2, y: 2.2, z: mz });
  // a stool: a fat cushion on a chunky drum
  kit.model({ x: wallX - 1.0, z: mz, parts: [
    { shape: "lathe", points: [[0, 0], [0.22, 0], [0.24, 0.03], [0.2, 0.46], [0, 0.46]], sides: 18, x: 0, y: 0, z: 0, color: C.walnutDark },
    { shape: "lathe", points: [[0, 0], [0.24, 0], [0.27, 0.04], [0.26, 0.1], [0.2, 0.13], [0, 0.13]], sides: 20, x: 0, y: 0.45, z: 0, color: "#a04a34" },
  ] });
  kit.seat({ x: wallX - 1.0, z: mz, h: 0.58, facing: Math.PI / 2, label: "Sit at the mirror" });

  // the clothes rail: two posts, a bar, and a few things hanging on it
  const rx = x0 + 0.9, rz = z0 + 1.1;
  const metal = matte(kit, "#8a7a66", METAL);
  const rail = new THREE.Group();
  const radd = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = !kit.mobile; rail.add(o); return o; };
  for (const dz of [-0.9, 0.9]) { radd(kit.pk.cyl(0.035, 1.75, 10), metal, 0, 0.875, dz); radd(rbox(kit, 0.54, 0.06, 0.1, 0.025), metal, 0, 0.03, dz); }
  radd(kit.pk.cyl(0.03, 1.86, 10), metal, 0, 1.74, 0).rotation.x = Math.PI / 2;
  const cloth = ["#c0433a", "#ece0c8", "#3a6ea0", "#d8b048", "#2a2624", "#7a4a8a", "#4a8a54"];
  const clothes = new THREE.InstancedMesh(rbox(kit, 0.46, 0.9, 0.08, 0.03), new THREE.MeshStandardMaterial({ roughness: 0.9 }), cloth.length);

  const cm = new THREE.Matrix4(), cq = new THREE.Quaternion(), cp = new THREE.Vector3(), cs = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), cc = new THREE.Color();
  cloth.forEach((c, i) => {
    const dz = -0.72 + i * 0.24;
    clothes.setMatrixAt(i, cm.compose(cp.set(0, 1.22, dz), cq.setFromAxisAngle(up, i % 2 ? 0.08 : -0.06), cs));
    clothes.setColorAt(i, cc.set(c));
    radd(new THREE.TorusGeometry(0.06, 0.008, 4, 10, Math.PI), metal, 0, 1.69, dz).rotation.y = Math.PI / 2;
  });
  clothes.castShadow = !kit.mobile;
  rail.add(clothes);
  rail.position.set(rx, 0, rz);
  kit.add(rail);
  mergeStatic(kit, rail);
  kit.block({ x: rx, z: rz, w: 0.6, d: 2.0, h: 1.8 });
  kit.click(mirror.mesh, () => onLook());
  kit.click(rail, () => onLook());
  kit.use({ x: wallX - 1.0, z: mz - 0.7, r: 1.1, label: "Change your look", onUse: () => onLook() });
  kit.use({ x: rx + 0.7, z: rz, r: 1.0, label: "Try something on", onUse: () => onLook() });
  // the name, painted on the wall above the sofa (not a floating sign)
  kit.text({ text: "GREEN ROOM", w: 2.6, h: 0.5, size: 90, color: "#e6c27a", lit: true, x: wallX - 0.05, y: 3.0, z: sz, ry: -Math.PI / 2 });
}
