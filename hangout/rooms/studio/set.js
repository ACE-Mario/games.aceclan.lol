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

export const C = {
  walnut: "#4a2c1c", walnutDark: "#2e1b12", oak: "#7a4a2c", brass: "#b8893a", velvet: "#6e1820", seat: "#7a1f2a",
  fabric: "#43263a", ceiling: "#5a4030", bulb: "#ffd59a", plaster: "#3a2a24",
};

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
/** A canvas picture of floor planks (no image files needed), tiled across the floor. */
function planks(THREE, rx, ry) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  const rows = 8, rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    let x = -((r * 173) % 400);
    while (x < 512) {
      const len = 220 + ((r * 97 + x) % 180);
      const l = 26 + ((r * 31 + x * 7) % 9);
      g.fillStyle = `hsl(24, 42%, ${l}%)`;
      g.fillRect(x, r * rh, len, rh);
      g.fillStyle = "rgba(0,0,0,.05)";                      // a little grain
      for (let k = 0; k < 6; k++) g.fillRect(x, r * rh + 6 + k * 10 + ((x + k) % 5), len, 2);
      g.fillStyle = "rgba(20,8,2,.55)";
      g.fillRect(x, r * rh, 3, rh);                          // plank ends
      x += len;
    }
    g.fillStyle = "rgba(20,8,2,.6)";
    g.fillRect(0, r * rh, 512, 3);                           // seams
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
  const floorMat = new THREE.MeshStandardMaterial({ map: planks(THREE, W / 5, D / 5), roughness: 0.62, metalness: 0 });
  const r = kit.room({ w: W, d: D, h: H, floorMaterial: floorMat, wall: C.fabric, ceiling: C.ceiling, trim: C.brass, shine: 0.08 });
  const wood = kit.mat(C.walnut, { roughness: 0.7 }), woodDark = kit.mat(C.walnutDark, { roughness: 0.75 });
  const brass = kit.mat(C.brass, { metalness: 0.5, roughness: 0.4 });
  const fabric = kit.mat("#5a2a3a", { roughness: 0.95, flat: false });
  const X = W / 2, Z = D / 2;

  // Wood panelling to waist height with a brass rail, all the way round (the door cuts its own gap: kit R.finish)
  for (const [x, z, w, d] of [[0, -Z + 0.07, W, 0.14], [0, Z - 0.07, W, 0.14], [-X + 0.07, 0, 0.14, D], [X - 0.07, 0, 0.14, D]]) {
    kit.box({ x, z, w, d, h: 1.15, material: wood, shadow: false });
    kit.box({ x, z, y: 1.15, w: w === W ? W : 0.2, d: d === D ? D : 0.2, h: 0.06, material: brass, shadow: false });
  }
  // Pilasters between tall fabric panels on the side walls and either side of the stage; a cornice under the ceiling
  const pil = [], panels = [];
  for (const side of [-1, 1]) {
    for (let z = -12; z <= 12; z += 4) pil.push([side * (X - 0.16), 0, z, 0.32, H, 0.6]);
    for (let z = -10; z <= 10; z += 4) panels.push([side * (X - 0.1), 1.6, z, 0.08, 6.6, 3.0]);
    for (const x of [8.2, 12.2]) pil.push([side * x, 0, -Z + 0.16, 0.6, H, 0.32]);
    for (const x of [4, 8, 12]) pil.push([side * x, 0, Z - 0.16, 0.6, H, 0.32]);
  }
  boxes(kit, pil, wood);
  boxes(kit, panels, fabric);
  boxes(kit, [[0, H - 0.35, -Z + 0.12, W, 0.35, 0.24], [0, H - 0.35, Z - 0.12, W, 0.35, 0.24],
    [-X + 0.12, H - 0.35, 0, 0.24, 0.35, D], [X - 0.12, H - 0.35, 0, 0.24, 0.35, D]], woodDark);
  // Acoustic baffles over the audience (the rig is over the stage)
  boxes(kit, [1.5, 3.5, 5.5, 7.5, 9.5, 11.5].map(z => [0, H - 0.55, z, W - 1, 0.5, 0.1]), woodDark);

  // Red velvet: tall drapes gathered back in the two back corners, and a valance across the top of the back wall
  const velvet = new THREE.MeshStandardMaterial({ color: C.velvet, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  drape(kit, { x0: -X + 3.6, x1: -X + 0.1, z: -Z + 0.35, top: H - 0.4, bottom: 0, folds: 7, amp: 0.14, gather: 0.55, tieY: 2.8, mat: velvet });
  drape(kit, { x0: X - 3.6, x1: X - 0.1, z: -Z + 0.35, top: H - 0.4, bottom: 0, folds: 7, amp: 0.14, gather: 0.55, tieY: 2.8, mat: velvet });
  // (behind the LED wall's frame and the ACE STUDIO sign, so it frames them instead of covering them)
  drape(kit, { x0: -X + 0.2, x1: X - 0.2, z: -Z + 0.2, top: H - 0.36, bottom: H - 1.05, folds: 40, amp: 0.06, mat: velvet });
  // tie-backs: brass hooks with a gold rope
  for (const side of [-1, 1]) {
    kit.box({ x: side * (X - 0.6), z: -Z + 0.5, y: 2.72, w: 0.9, h: 0.1, d: 0.14, material: brass, shadow: false });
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
  const wood = kit.mat(C.walnut, { roughness: 0.72 }), brass = kit.mat(C.brass, { metalness: 0.5, roughness: 0.4 });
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
  boxes(kit, risers, wood, { shadow: false });
  boxes(kit, nose, brass);
  const aisle = [];
  for (const side of [-1, 1]) for (let r = 1; r < rows; r++) aisle.push([side * (xIn - 0.55), r * rise - 0.12, z0 + r * dz - dz / 2 + 0.03, 0.18, 0.05, 0.02]);
  boxes(kit, aisle, kit.glow("#ffc98a", 0.9));

  // Seats: a velvet cushion and back on a dark stand, one draw call each part
  const n = seats.length;
  const parts = [
    [new THREE.BoxGeometry(0.58, 0.12, 0.5), kit.mat(C.seat, { roughness: 0.9, flat: false }), (s, p) => p.set(s.x, s.y + 0.4, s.z - 0.06)],
    [new THREE.BoxGeometry(0.58, 0.62, 0.1), kit.mat(C.seat, { roughness: 0.9, flat: false }), (s, p) => p.set(s.x, s.y + 0.72, s.z + 0.22)],
    [new THREE.BoxGeometry(0.66, 0.36, 0.42), kit.mat("#1e1410", { roughness: 0.8 }), (s, p) => p.set(s.x, s.y + 0.17, s.z)],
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
  const bodyGeo = new THREE.CapsuleGeometry(0.19, 0.34, 3, 8);
  const headGeo = new THREE.IcosahedronGeometry(0.14, 1);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), people.length);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.75 }), people.length);
  const shirts = ["#a8322d", "#2d5f8a", "#3f7a4a", "#c27a2c", "#6a3f7a", "#2f7a7a", "#7a7064", "#b5607a", "#c9a03a", "#4a4440", "#e6d8c0"];
  const skins = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac"];
  const col = new THREE.Color();
  people.forEach((p, i) => {
    bodies.setColorAt(i, col.set(shirts[Math.floor(p.seed * 7.3) % shirts.length]));
    heads.setColorAt(i, col.set(skins[Math.floor(p.seed * 13) % skins.length]));
  });
  bodies.castShadow = heads.castShadow = false;
  kit.add(bodies); kit.add(heads);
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
          bodies.setMatrixAt(i, m); heads.setMatrixAt(i, m);
          return;
        }
        const hop = cheer > 0.05 ? Math.max(0, Math.sin(t * 7 + p.seed * 5)) * 0.14 * Math.min(1, cheer) : 0;
        const sway = Math.sin(t * (tense ? 0.5 : 1.1) + p.seed) * 0.03;
        q.copy(face);
        pos.set(p.x + sway, p.y + 0.36 + hop, p.z);
        bodies.setMatrixAt(i, m.compose(pos, q, one));
        pos.y += 0.47;
        heads.setMatrixAt(i, m.compose(pos, q, one));
      });
      bodies.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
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
  const dark = kit.mat("#1d1a1a", { roughness: 0.6, metalness: 0.3 }), grey = kit.mat("#5b5550", { roughness: 0.6, metalness: 0.3 });
  const add = (geo, mat, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = !kit.mobile; g.add(o); return o; };
  // the pedestal: a three-wheeled base, a column and a steering ring
  add(new THREE.CylinderGeometry(0.42, 0.46, 0.14, 3), dark, 0, 0.17, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 10), grey, Math.sin(a) * 0.36, 0.07, Math.cos(a) * 0.36, 0).rotation.z = Math.PI / 2;
  }
  add(new THREE.CylinderGeometry(0.1, 0.12, 1.05, 12), grey, 0, 0.77, 0);
  add(new THREE.TorusGeometry(0.34, 0.025, 6, 24), dark, 0, 1.02, 0, Math.PI / 2);
  // the head: body, lens, hood, viewfinder, pan bars
  const head = new THREE.Group();
  head.position.set(0, 1.4, 0);
  head.rotation.x = -Math.atan2(aim[1] - 1.45, Math.hypot(aim[0] - x, aim[2] - z)) * 0.8;
  g.add(head);
  const hadd = (geo, mat, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = !kit.mobile; head.add(o); return o; };
  hadd(new THREE.BoxGeometry(0.16, 0.12, 0.16), dark, 0, -0.14, 0);
  hadd(new THREE.BoxGeometry(0.3, 0.34, 0.56), kit.mat("#2b2624", { roughness: 0.55, metalness: 0.2 }), 0, 0.04, 0);
  hadd(new THREE.CylinderGeometry(0.11, 0.12, 0.38, 16), dark, 0, 0.02, 0.45, Math.PI / 2);
  hadd(new THREE.CylinderGeometry(0.105, 0.105, 0.01, 16), kit.glow("#3a4a6a", 0.6), 0, 0.02, 0.645, Math.PI / 2);
  hadd(new THREE.BoxGeometry(0.3, 0.26, 0.04), dark, 0, 0.04, 0.68);     // matte box
  hadd(new THREE.BoxGeometry(0.22, 0.17, 0.16), dark, 0, 0.3, -0.18);    // viewfinder
  const vf = hadd(new THREE.PlaneGeometry(0.18, 0.13), kit.glow("#7a8aa8", 0.7), 0, 0.3, -0.265);
  vf.rotation.y = Math.PI;
  for (const sx of [-0.28, 0.28]) {
    const bar = hadd(new THREE.CylinderGeometry(0.018, 0.018, 0.75, 8), grey, sx, -0.1, -0.5, Math.PI / 2 - 0.35);
    void bar;
  }
  const tallyMat = new THREE.MeshBasicMaterial({ color: "#3a1010", toneMapped: false });
  hadd(new THREE.BoxGeometry(0.08, 0.05, 0.05), tallyMat, 0, 0.24, 0.14).userData.keep = true;
  // the number on the back, for whoever stands behind it
  const tag = kit.canvas({ w: 0.26, h: 0.12, px: 160, draw: (c, W, H) => {
    c.fillStyle = "#14110f"; c.fillRect(0, 0, W, H);
    c.fillStyle = "#ffd59a"; c.font = "700 64px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(label, W / 2, H / 2 + 3);
  } });
  kit.root.remove(tag.mesh);
  tag.mesh.position.set(0, 0.04, -0.281); tag.mesh.rotation.y = Math.PI;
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
  const dark = kit.mat("#1d1a1a", { roughness: 0.6, metalness: 0.3 }), grey = kit.mat("#5b5550", { roughness: 0.6, metalness: 0.3 });
  const base = new THREE.Group();
  base.position.set(x, 0, z);
  const add = (p, geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = !kit.mobile; p.add(o); return o; };
  for (let i = 0; i < 3; i++) {                          // tripod legs
    const a = (i / 3) * Math.PI * 2;
    const leg = add(base, new THREE.CylinderGeometry(0.04, 0.05, 2.3, 8), grey, Math.sin(a) * 0.45, 1.05, Math.cos(a) * 0.45);
    leg.rotation.set(Math.cos(a) * 0.38, 0, -Math.sin(a) * 0.38);
  }
  add(base, new THREE.CylinderGeometry(0.12, 0.14, 0.3, 12), dark, 0, 2.15, 0);
  const yaw = new THREE.Group();
  yaw.position.y = 2.35;
  base.add(yaw);
  const arm = new THREE.Group();
  arm.rotation.x = -0.28;                                // the camera end is up in the air
  yaw.add(arm);
  add(arm, new THREE.BoxGeometry(0.16, 0.16, len + 1.6), grey, 0, 0, len / 2 - 0.8);
  add(arm, new THREE.BoxGeometry(0.5, 0.5, 0.5), dark, 0, -0.1, -1.4);   // counterweights
  add(arm, new THREE.BoxGeometry(0.42, 0.42, 0.3), dark, 0, -0.1, -1.0);
  const cam = new THREE.Group();
  cam.position.set(0, -0.15, len);
  arm.add(cam);
  add(cam, new THREE.BoxGeometry(0.26, 0.28, 0.46), kit.mat("#2b2624"), 0, -0.15, 0).rotation.x = 0.5;
  add(cam, new THREE.CylinderGeometry(0.09, 0.1, 0.3, 14), dark, 0, -0.3, 0.2).rotation.x = Math.PI / 2 + 0.5;
  const tallyMat = new THREE.MeshBasicMaterial({ color: "#3a1010", toneMapped: false });
  add(cam, new THREE.BoxGeometry(0.06, 0.04, 0.04), tallyMat, 0, 0.02, 0.1);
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
    tick(t) { yaw.rotation.y = yaw0 + Math.sin(t * 0.09) * 0.3; arm.rotation.x = -0.28 + Math.sin(t * 0.07 + 1) * 0.06; },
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
  const wood = kit.mat(C.walnut, { roughness: 0.7 }), dark = kit.mat("#1a1412", { roughness: 0.6 }), brass = kit.mat(C.brass, { metalness: 0.5, roughness: 0.4 });
  const add = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(3.0, 0.86, 1.0), wood, 0, 0.43, 0);
  add(new THREE.BoxGeometry(3.06, 0.04, 1.06), brass, 0, 0.88, 0);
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
  add(new THREE.BoxGeometry(2.9, 0.08, 0.3), dark, 0, 1.0, -0.38);
  [-0.72, 0.72].forEach((mx, i) => {
    add(new THREE.BoxGeometry(1.16, 0.7, 0.06), dark, mx, 1.45, -0.42);
    add(new THREE.BoxGeometry(0.08, 0.4, 0.08), dark, mx, 1.15, -0.42);
    const tex = monitors[i];
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.6), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    scr.position.set(mx, 1.45, -0.385);
    g.add(scr);
  });
  // a gooseneck desk lamp
  add(new THREE.CylinderGeometry(0.08, 0.1, 0.03, 12), dark, 1.3, 0.95, 0.3);
  const neck = add(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 6), dark, 1.3, 1.15, 0.25);
  neck.rotation.x = -0.3;
  add(new THREE.SphereGeometry(0.05, 10, 8), kit.glow("#ffd59a", 1.1), 1.3, 1.36, 0.17);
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
  const box = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.8, 0.26), kit.mat("#1a1412", { roughness: 0.6 }));
  g.add(box);
  const face = kit.canvas({ w: 3.0, h: 0.64, px: 900, draw: (c, W, H) => {
    c.fillStyle = "#3a0c0c"; c.fillRect(0, 0, W, H);
    c.font = "800 150px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillStyle = "#ffe8d0"; c.fillText("APPLAUSE", W / 2, H / 2 + 6);
  } });
  kit.root.remove(face.mesh);
  face.mesh.position.z = 0.135;
  g.add(face.mesh);
  for (const sx of [-1.2, 1.2]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, hangTo - y - 0.4, 6), kit.mat("#3a3230"));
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
  const wood = kit.mat(C.walnut, { roughness: 0.7 }), dark = kit.mat(C.walnutDark), brass = kit.mat(C.brass, { metalness: 0.5, roughness: 0.4 });
  const W = 4.2, Hh = 2.9, Dd = 0.62;
  const add = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.receiveShadow = true; g.add(o); return o; };
  add(new THREE.BoxGeometry(W + 0.2, 0.3, Dd + 0.1), dark, 0, 0.15, 0);                    // plinth
  add(new THREE.BoxGeometry(W - 0.2, Hh, 0.06), kit.mat(C.velvet, { roughness: 0.95, flat: false }), 0, 0.3 + Hh / 2, -Dd / 2 + 0.03);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.1, Hh, Dd), wood, sx * (W / 2 - 0.05), 0.3 + Hh / 2, 0);
  add(new THREE.BoxGeometry(W + 0.2, 0.22, Dd + 0.1), wood, 0, 0.3 + Hh + 0.11, 0);          // crown
  const SHELF = 1.3;                                       // the top row of trophies stands on a shelf, the other on the floor of it
  add(new THREE.BoxGeometry(W - 0.1, 0.05, Dd - 0.05), wood, 0, 0.3 + SHELF - 0.025, 0);
  add(new THREE.BoxGeometry(W - 0.2, 0.03, 0.03), kit.glow("#ffd59a", 1.1), 0, 0.3 + Hh - 0.06, Dd / 2 - 0.08);   // the light inside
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
  add(new THREE.BoxGeometry(3.2, 0.42, 0.04), dark, 0, 0.3 + Hh + 0.42, 0.02);
  // a trophy per show: a gold cup on a base in the show's colour, its name on a brass plate
  const pts = [[0, 0], [0.13, 0], [0.13, 0.03], [0.05, 0.06], [0.035, 0.2], [0.05, 0.24], [0.17, 0.32], [0.2, 0.5], [0.19, 0.52], [0.16, 0.36], [0.04, 0.26]].map(([a, b]) => new THREE.Vector2(a, b));
  const cupGeo = new THREE.LatheGeometry(pts, 24);
  const gold = kit.mat("#d9a84a", { metalness: 0.6, roughness: 0.35, flat: false });
  const handleGeo = new THREE.TorusGeometry(0.08, 0.016, 6, 16, Math.PI);
  shows.forEach((s, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const t = new THREE.Group();
    t.position.set((col - 1) * 1.3, 0.3 + (row === 0 ? SHELF : 0.02), 0.02);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.34), kit.mat(s.color, { roughness: 0.6 }));
    base.position.y = 0.08; t.add(base);
    const cup = new THREE.Mesh(cupGeo, gold); cup.position.y = 0.16; cup.scale.setScalar(1.25); t.add(cup);
    for (const sx of [-1, 1]) { const h = new THREE.Mesh(handleGeo, gold); h.position.set(sx * 0.24, 0.74, 0); h.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2; t.add(h); }
    const plate = kit.canvas({ w: 0.9, h: 0.16, px: 360, draw: (c, Wc, Hc) => {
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
    const col = Math.max(0, Math.min(2, Math.round(local.x / 1.3) + 1)), row = local.y > 0.3 + SHELF - 0.05 ? 0 : 1;
    const s = shows[row * 3 + col];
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
  const frame = new THREE.Mesh(new THREE.BoxGeometry(pw + 0.16, ph + 0.16, 0.06), kit.mat(C.walnutDark, { roughness: 0.6 }));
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
  art.mesh.position.z = 0.035;
  g.add(art.mesh);
  // the picture light: a brass arm and a warm strip just above the frame
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.1), kit.mat(C.brass, { metalness: 0.5, roughness: 0.4 }));
  arm.position.set(0, ph / 2 + 0.16, 0.16); g.add(arm);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.015, 0.03), kit.glow("#ffd59a", 1.1));
  glow.position.set(0, ph / 2 + 0.125, 0.18); g.add(glow);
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
  kit.prop("loungeSofa", { x: wallX - 0.7, z: sz, ry: -Math.PI / 2, scale: 2.2, colors: { carpet: "#7a3a2a", wood: "#2a1a10" }, block: { w: 0.9, d: 2.0, h: 0.45 } });
  for (const dz of [-0.55, 0.55]) kit.seat({ x: wallX - 0.75, z: sz + dz, h: 0.42, facing: -Math.PI / 2, label: "Sit in the green room" });
  kit.prop("loungeChairRelax", { x: x0 + 1.2, z: sz - 0.2, ry: Math.PI / 2, scale: 2.3, colors: { carpet: "#c8893a", wood: "#2a1a10" }, block: { w: 1.0, d: 1.0, h: 0.45 } });
  kit.seat({ x: x0 + 1.2, z: sz - 0.2, h: 0.42, facing: Math.PI / 2, label: "Sit in the green room" });
  kit.prop("tableCoffee", { x: (x0 + wallX) / 2 + 0.2, z: sz, ry: Math.PI / 2, scale: 2.0, block: { w: 0.7, d: 1.3, h: 0.4 } });
  kit.prop("lampRoundFloor", { x: wallX - 0.55, z: sz - 1.45, scale: 2.2 });
  kit.prop("pottedPlant", { x: wallX - 0.6, z: z0 + 0.6, scale: 2.3, block: { w: 0.6, d: 0.6, h: 1.2 } });

  // dressing table with a bulb-ringed mirror on the wall
  const mz = 2;
  const wood = kit.mat(C.walnut, { roughness: 0.7 });
  kit.box({ x: wallX - 0.32, z: mz, w: 0.6, d: 1.7, h: 0.78, material: wood, solid: true });
  kit.box({ x: wallX - 0.32, z: mz, y: 0.78, w: 0.64, d: 1.74, h: 0.04, material: kit.mat(C.brass, { metalness: 0.5, roughness: 0.4 }) });
  const mirror = kit.canvas({ w: 1.3, h: 0.95, px: 360, lit: true, x: wallX - 0.1, y: 1.65, z: mz, ry: -Math.PI / 2, draw: (c, W, H) => {
    const gr = c.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, "#8a9aa6"); gr.addColorStop(0.5, "#c8d2da"); gr.addColorStop(1, "#6a7a86");
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    c.fillStyle = "rgba(255,255,255,.25)"; c.beginPath(); c.moveTo(W * 0.1, 0); c.lineTo(W * 0.3, 0); c.lineTo(W * 0.05, H); c.lineTo(0, H); c.fill();
    c.fillStyle = "#2a1a10"; c.font = "700 34px Rajdhani, sans-serif"; c.textAlign = "center"; c.fillText("Change your look", W / 2, H - 26);
  } });
  kit.box({ x: wallX - 0.04, z: mz, y: 1.1, w: 0.05, d: 1.55, h: 1.15, material: kit.mat(C.walnutDark) });
  const bulbGeo = new THREE.SphereGeometry(0.045, 10, 8);
  const ring = [];
  for (let i = 0; i < 6; i++) { ring.push([1.15 + i * 0.19, -0.72]); ring.push([1.15 + i * 0.19, 0.72]); }
  for (let i = 0; i < 6; i++) ring.push([2.13, -0.6 + i * 0.24]);
  const bim = new THREE.InstancedMesh(bulbGeo, kit.glow("#fff0d0", 1.2), ring.length);
  const M = new THREE.Matrix4();
  ring.forEach(([y, dz], i) => bim.setMatrixAt(i, M.makeTranslation(wallX - 0.12, y, mz + dz)));
  kit.add(bim);
  kit.light({ type: "point", color: "#ffd8a8", intensity: 3.5, distance: 6, x: wallX - 1.2, y: 2.2, z: mz });
  // a stool
  kit.cyl({ x: wallX - 1.0, z: mz, r: 0.22, h: 0.5, sides: 14, color: "#2a1a10" });
  kit.cyl({ x: wallX - 1.0, z: mz, y: 0.5, r: 0.25, h: 0.08, sides: 16, color: "#7a3a2a" });
  kit.seat({ x: wallX - 1.0, z: mz, h: 0.58, facing: Math.PI / 2, label: "Sit at the mirror" });

  // the clothes rail: two posts, a bar, and a few things hanging on it
  const rx = x0 + 0.9, rz = z0 + 1.1;
  const metal = kit.mat("#8a7a66", { metalness: 0.5, roughness: 0.4 });
  const rail = new THREE.Group();
  const radd = (geo, mat, px, py, pz) => { const o = new THREE.Mesh(geo, mat); o.position.set(px, py, pz); o.castShadow = !kit.mobile; rail.add(o); return o; };
  for (const dz of [-0.9, 0.9]) { radd(new THREE.CylinderGeometry(0.025, 0.025, 1.75, 8), metal, 0, 0.875, dz); radd(new THREE.BoxGeometry(0.5, 0.04, 0.06), metal, 0, 0.02, dz); }
  radd(new THREE.CylinderGeometry(0.02, 0.02, 1.86, 8), metal, 0, 1.74, 0).rotation.x = Math.PI / 2;
  const cloth = ["#a8322d", "#e6d8c0", "#2d5f8a", "#c9a03a", "#1a1a1a", "#6a3f7a", "#3f7a4a"];
  const clothes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.9, 0.05), new THREE.MeshStandardMaterial({ roughness: 0.9 }), cloth.length);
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
