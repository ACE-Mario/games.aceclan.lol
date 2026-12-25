// The Cinema: at the far end of the Hallway. A big screen everyone in the room watches together (hangout/screen.js):
// videos from the cinema folder on the clan PC, YouTube links (website only) and the OBS live stream, kept in sync
// by the hangout server. The bar at the bottom has play/pause, skipping around, the queue, volume and Focus mode
// (the video full screen and flat, still in sync).
//
// Dec 9 rebuild (warm clubhouse look), Dec 23 restyle (Senseless look: chunky rounded matte parts, baked lamps): an old picture palace. You come in through padded doors at the front left,
// the seats climb away from the screen in stadium steps (walk up the side or middle aisles), there are two sofas at
// the very back, a candy bar with popcorn and choc tops on the right, a lit Now Showing case by the door (E to choose
// what's on), film posters on the walls and up-lights on wooden pillars that fade down when the film starts.
// On the right-hand wall: the bingo board (cinema-bingo.js), an ACE Bingo card Jerry switches on.
import { SharedScreen } from "../screen.js?v=20261211cvp";
import { bingoBoard } from "./cinema-bingo.js?v=20261223cin";

// ?export=1 is the Roblox/Minecraft map export: nothing plays there, so the case by the door shows the clan's made-up
// films instead of the queue, with no "Press E to choose", and the candy bar menu has no brand names.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);

const W = 24, D = 30, H = 10;
const north = -D / 2, south = D / 2;
const ROWS = 8, ROW0 = -4.4, ROWGAP = 1.7, RISE = 0.28;          // the stadium: row r sits RISE * r up
const rowZ = r => ROW0 + r * ROWGAP, rowH = r => r * RISE;
const SOFA_Z = 10.6, SOFA_H = rowH(ROWS);                          // the sofas: one more step up at the back
const DOOR_Z = -9;                                                 // the way in, on the left wall
const NOW_Z = -4.55;                                               // the Now Showing case, on the left wall
const BZ = 3;                                                      // the bingo board's middle, on the right wall
const PILLARS = [-12, -6, 0, 6, 12];                               // wooden pillars down both side walls
const WAIN = 3.2;                                                  // wood panelling up to here

export default {
  id: "cinema",
  name: "Cinema",
  build(kit) {
    const { THREE } = kit;
    const PK = kit.pk;
    const back = kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.sky("#0d0806");
    if (kit.music) kit.music("off");                               // the film is the sound in here
    // No bloom in here: it washed the film out and spilled light over the seats. (The graphics code draws a room with
    // noPost set straight, without bloom or floor reflections.)
    kit.onEnter(() => { const R = window.hangout && window.hangout.room; if (R) R.noPost = true; });

    // ---- Materials (Dec 23 restyle: chunky matte shapes in a few big colour fields, STYLE.md) ----
    const stepCarpet = kit.mat(C.step, { roughness: 0.95, flat: false });
    // the lamps fade down when something plays (lights() below), so they get their own glow materials
    const lampBase = new THREE.Color("#ffd6a0"), lampMat = new THREE.MeshBasicMaterial({ color: lampBase.clone() });
    const stepBase = new THREE.Color("#ffb46a").multiplyScalar(0.5), stepMat = new THREE.MeshBasicMaterial({ color: stepBase.clone() });

    // ---- Shell ----
    const shell = kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: carpet(THREE), roughness: 0.95 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: fabric(THREE), roughness: 0.95 }), ceiling: C.ceiling, shine: 0 });
    // the ceiling: warm plaster that keeps a little of the lamps' glow, so it isn't a black lid (dims with the lights)
    const ceilMat = new THREE.MeshStandardMaterial({ color: C.ceiling, roughness: 0.95, emissive: "#24160e", emissiveIntensity: 1 });
    shell.ceiling.material = ceilMat;
    // chunky ceiling beams across the room and a cornice with a warm cove line where the walls meet it
    const top = [];
    for (let z = north + 1.5; z < south; z += 3) top.push({ w: W - 0.1, h: 0.4, d: 0.42, y: H - 0.4, z, r: 0.05, color: C.woodDark });
    for (const s of [-1, 1]) top.push({ x: s * (W / 2 - 0.27), y: H - 0.74, w: 0.54, d: D - 0.1, h: 0.2, r: 0.05, color: C.woodDark });
    kit.model({ parts: top, castShadow: false });
    for (const s of [-1, 1]) kit.box({ x: s * (W / 2 - 0.5), z: 0, y: H - 0.6, w: 0.05, d: D - 0.3, h: 0.05, material: lampMat, shadow: false });

    // ---- Light (the house light and the screen's spill change with the film, so those two stay live) ----
    const hemi = kit.light({ type: "hemi", color: "#ffd8b8", ground: "#2a120c", intensity: 1.35 });
    const amb = kit.light({ type: "ambient", color: "#ffe6d0", intensity: 0.22 });
    const house = kit.light({ type: "point", color: "#ffc48a", intensity: 10, distance: 26, x: 0, y: H - 1.2, z: 2, important: true, live: true });
    const spill = kit.light({ type: "point", color: "#8899ff", intensity: 0, distance: 26, decay: 1.2, x: 0, y: 5, z: north + 4, important: true, live: true });
    kit.lamp({ color: "#ffc070", intensity: 5, distance: 9, x: W / 2 - 2.2, y: 3.2, z: -9.3 });      // over the candy bar

    // ---- Walls: wood panelling, pillars with up-lights, film posters ----
    wainscot(kit);
    const behind = [];                                   // hidden while the bingo board hangs over them
    const pil = [], bay = [], shades = [], bayShades = [];
    for (const side of [-1, 1]) for (const z of PILLARS) {
      const x = side * (W / 2 - 0.16);
      const mine = side === 1 && Math.abs(z - BZ) < 3.5;   // the bingo board's bay
      const parts = mine ? bay : pil;
      parts.push({ x, z, w: 0.32, d: 0.66, h: H - 1.0, y: 0.25, r: 0.05, color: C.woodDark },          // the shaft
        { x, z, w: 0.42, d: 0.8, h: 0.3, r: 0.05, color: C.wood },                                      // base
        { x, z, y: H - 1.05, w: 0.42, d: 0.8, h: 0.3, r: 0.05, color: C.wood },                          // capital
        { x: x - side * 0.17, z, y: 4.15, w: 0.06, d: 0.32, h: 0.56, r: 0.02, color: C.brass, matOpts: BRASS }, // back plate
        { x: x - side * 0.25, z, y: 4.36, w: 0.14, d: 0.08, h: 0.08, r: 0.02, color: C.brass, matOpts: BRASS }); // arm
      (mine ? bayShades : shades).push([PK.lathe(SHADE, 16, 0, Math.PI), PK.T(x - side * 0.3, 4.42, z, 0, side > 0 ? Math.PI : 0, 0)]);
      if (!mine) kit.lamp({ color: "#ffc48a", intensity: 3.2, distance: 5.5, decay: 1.6, x: x - side * 0.45, y: 5.0, z });   // throws light up the wall
    }
    kit.model({ parts: pil, castShadow: false });
    const bayModel = kit.model({ parts: bay, castShadow: false });
    behind.push(bayModel);
    kit.add(new THREE.Mesh(PK.merge(shades), lampMat));
    const bayShade = kit.add(new THREE.Mesh(PK.merge(bayShades), lampMat));
    behind.push(bayShade);
    // film posters between the pillars (the clan's own made-up films)
    POSTERS.forEach((p, i) => poster(kit, p, i));

    // ---- Screen, stage and curtains ----
    const SW = 13, SH = SW * 9 / 16, SY = 1.45 + SH / 2, SZ = north + 0.6, STAGE = 2.4, STH = 0.55;
    kit.box({ x: 0, z: north + 0.22, y: 0, w: SW + 6, d: 0.24, h: H, color: "#0a0706", shadow: false });               // dark masking round the screen
    kit.box({ x: 0, z: north + 0.38, y: SY - SH / 2 - 0.3, w: SW + 0.6, d: 0.2, h: SH + 0.6, color: "#050404", shadow: false });
    const archTop = SY + SH / 2 + 0.55, CH = archTop - STH;
    const stage = [
      { z: north + STAGE / 2, w: W - 0.02, d: STAGE, h: STH - 0.06, r: 0.04, color: C.woodDark },                   // stage
      { z: north + STAGE / 2 + 0.02, y: STH - 0.1, w: W - 0.02, d: STAGE + 0.04, h: 0.1, r: 0.04, color: C.wood },     // its top, a lip over the front
      { z: north + STAGE + 0.03, y: STH - 0.16, w: W - 0.2, d: 0.06, h: 0.05, r: 0.02, color: C.brass, matOpts: BRASS }, // nosing
      // proscenium: a chunky wooden arch with a brass edge
      { z: north + 0.55, y: archTop, w: SW + 5.1, d: 0.76, h: 0.84, r: 0.06, color: C.wood },
      { z: north + 0.95, y: archTop - 0.06, w: SW + 5.2, d: 0.1, h: 0.1, r: 0.03, color: C.brass, matOpts: BRASS },
      { z: north + 0.95, y: archTop + 0.8, w: SW + 5.2, d: 0.1, h: 0.1, r: 0.03, color: C.brass, matOpts: BRASS },
    ];
    for (const s of [-1, 1]) {
      const x = s * (SW / 2 + 2.2);
      stage.push({ x, z: north + 0.55, y: STH, w: 0.78, d: 0.78, h: CH + 0.84, r: 0.06, color: C.wood },
        { x, z: north + 0.55, y: STH, w: 0.92, d: 0.92, h: 0.4, r: 0.05, color: C.woodDark },
        { x: x - s * 0.39, z: north + 0.95, y: STH + 0.4, w: 0.08, d: 0.1, h: CH, r: 0.03, color: C.brass, matOpts: BRASS });
    }
    // curtains: fat velvet folds each side, swept back, and a valance with a gold fringe across the top
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      stage.push({ shape: "cyl", x: s * (SW / 2 + 0.58 + i * 0.3), y: STH, z: north + 1.0 + (i % 2) * 0.1, r: 0.22, h: CH - 0.4, sides: 14, color: i % 2 ? C.velvetDark : C.velvet });
    }
    stage.push({ z: north + 1.08, y: archTop - 0.78, w: SW + 3.1, d: 0.36, h: 0.78, r: 0.08, color: C.velvet },
      { z: north + 1.28, y: archTop - 0.86, w: SW + 3.0, d: 0.06, h: 0.1, r: 0.03, color: C.brass, matOpts: BRASS });
    for (let i = 0; i < 9; i++) stage.push({ shape: "ball", x: -SW / 2 - 1.2 + i * ((SW + 2.4) / 8), y: archTop - 0.8, z: north + 1.14, r: 0.3, sides: 14, color: C.velvetDark });
    kit.model({ parts: stage });
    kit.block({ x: 0, z: north + STAGE / 2, w: W, d: STAGE, h: STH });
    for (const s of [-1, 1]) kit.block({ x: s * (SW / 2 + 2.2), z: north + 0.55, w: 0.8, d: 0.8, h: archTop + 0.8 });
    kit.box({ x: 0, z: north + STAGE + 0.04, y: 0.12, w: W - 0.4, d: 0.02, h: 0.03, material: stepMat, shadow: false }); // soft foot light
    kit.text({ text: "ACE  CINEMA", w: 6, h: 0.6, x: 0, y: archTop + 0.42, z: north + 0.94, size: 90, color: "#f3d9a4", px: 1024, lit: true });
    kit.block({ x: 0, z: north + 1, w: W, d: 1.6 });
    // speakers and plants on the stage wings
    for (const s of [-1, 1]) {
      kit.model({ x: s * 10.2, z: north + 1.3, y: STH, ry: -s * 0.3, block: { w: 0.9, d: 0.8, h: STH + 2.3 }, parts: speakerParts() });
      kit.model({ x: s * 11.2, z: north + 2.0, y: STH, parts: plantParts() });
    }

    // ---- The stadium: each row a step up, aisles in the middle and down both sides ----
    const edges = [], steps = [];
    for (let r = 1; r <= ROWS; r++) {
      const front = r === ROWS ? SOFA_Z - 1.1 : rowZ(r) - ROWGAP / 2;
      steps.push({ z: (front + south) / 2, w: W - 0.02, d: south - front, h: rowH(r), r: 0.03 });
      kit.block({ x: 0, z: (front + south) / 2, w: W, d: south - front, h: rowH(r) });
      edges.push([0, rowH(r) - 0.011, front + 0.03]);                     // the strip sits just proud of the step
    }
    for (const q of steps) {
      const m = new THREE.Mesh(PK.rbox(q.w, q.h, q.d, q.r), stepCarpet);
      m.position.set(0, q.h / 2, q.z);
      m.receiveShadow = true;
      kit.add(m);
    }
    instanced(kit, new THREE.BoxGeometry(W - 0.4, 0.03, 0.05), stepMat, edges, { shadow: false });     // step-edge lights

    // ---- Bingo board (switched on from Jerry; hidden while it's off). Hangs on the panelling. ----
    const bingo = bingoBoard(kit, { x: W / 2 - 0.12, z: BZ, y: 5.2, w: 5.4, h: 6.4, behind });

    const lights = (dim, col) => {
      bingo.dim(dim);
      kit.bakeScale(1 - dim * 0.8);   // the baked sconces and pendants dim with the house lights
      if (hemi) hemi.intensity = 1.35 - dim * 0.95;
      if (amb) amb.intensity = 0.22 - dim * 0.14;
      if (house) house.intensity = 10 * (1 - dim);
      lampMat.color.copy(lampBase).multiplyScalar(1 - dim * 0.75);
      ceilMat.emissiveIntensity = 1 - dim * 0.85;
      stepMat.color.copy(stepBase).multiplyScalar(1 - dim * 0.3);
      if (spill) {
        spill.intensity = dim * 14;
        if (col) spill.color.setRGB(0.35 + col[0] * 0.65, 0.35 + col[1] * 0.65, 0.35 + col[2] * 0.65);
      }
    };
    const screen = new SharedScreen(kit, { w: SW, h: SH, x: 0, y: SY, z: SZ, onLights: lights });

    // ---- Seats: eight stepped rows, two blocks with a middle aisle (E to sit) ----
    const perSide = 6, sp = 0.95, spots = [], ends = [];
    for (let r = 0; r < ROWS; r++) {
      const z = rowZ(r), y = rowH(r);
      for (const side of [-1, 1]) {
        const x1 = side * (1.4 + (perSide - 1) * sp);
        for (let i = 0; i < perSide; i++) spots.push([side * (1.4 + i * sp), y, z]);
        kit.block({ x: side * (1.4 + (perSide - 1) * sp / 2), z: z + 0.42, w: (perSide - 1) * sp + sp, d: 0.24, h: y + 1.05 });   // the backs of the row
        ends.push({ x: side * (Math.abs(x1) + 0.43), y, z: z + 0.04, w: 0.14, d: 0.86, h: 0.72, r: 0.05, color: C.woodDark });       // row end, against the last seat
      }
    }
    kit.model({ parts: ends });
    seats(kit, spots);

    // ---- Sofas at the very back (one step up from the last row) ----
    for (const x of [-5.4, 0, 5.4]) {
      kit.rug({ x, z: SOFA_Z + 0.1, y: SOFA_H + 0.005, w: 3.4, d: 2.2, color: "#4a1a1c" });
      kit.model({ x, z: SOFA_Z + 0.35, y: SOFA_H, ry: Math.PI, block: { w: 2.6, d: 1.0, h: SOFA_H + 0.9 }, parts: sofaParts() });
      for (const dx of [-0.6, 0.6]) kit.seat({ x: x + dx, z: SOFA_Z, h: SOFA_H + 0.47, facing: Math.PI, label: "Sit on the sofa" });
    }
    for (const x of [-8.3, 8.3]) {
      kit.model({ x, z: SOFA_Z + 0.2, y: SOFA_H, block: { w: 0.7, d: 0.7, h: SOFA_H + 0.6 }, parts: tableLampParts() });
      kit.lamp({ color: "#ffc890", intensity: 2.5, distance: 4.5, x, y: SOFA_H + 1.25, z: SOFA_Z + 0.2 });
    }

    // ---- Projection booth up the back wall ----
    const booth = [
      { z: south - 0.58, y: 5.2, w: 5, d: 1.16, h: 2.4, r: 0.06, color: C.woodDark },
      { z: south - 1.15, y: 5.12, w: 5.1, d: 0.08, h: 0.1, r: 0.03, color: C.brass, matOpts: BRASS },
      { z: south - 1.15, y: 7.55, w: 5.1, d: 0.08, h: 0.1, r: 0.03, color: C.brass, matOpts: BRASS },
    ];
    for (const x of [-1.1, 1.1]) booth.push({ x, z: south - 1.16, y: 5.85, w: 0.76, d: 0.04, h: 0.6, r: 0.015, color: "#0b0806" },
      { x, z: south - 1.18, y: 5.98, w: 0.54, d: 0.02, h: 0.34, color: "#ffe0a8", glow: 0.55, shape: "box" });
    kit.model({ parts: booth, castShadow: false });

    // ---- The way in, the Now Showing case, the candy bar ----
    kit.door({ to: back, id: "cinema.main", x: -W / 2, z: DOOR_Z, facing: Math.PI / 2, style: "doors", wood: "#5a1e22", frame: "#24140c", color: "#ffb46a",
      label: back === "hallway" ? "Hallway" : "Lounge" });
    kit.spawn({ x: -W / 2 + 3, z: DOOR_Z, facing: Math.PI / 2 });
    nowShowing(kit, screen);
    candyBar(kit);
  },
};

// The room's colours: a few big fields (STYLE.md), from the warm clubhouse palette.
const C = {
  wood: "#5a3622", woodDark: "#33201a", brass: "#c9a05a", velvet: "#8a1e2c", velvetDark: "#661620", step: "#4a1820",
  ceiling: "#3e2c22", cream: "#f2dcb4", black: "#161010",
};
const BRASS = { metalness: 0.4, roughness: 0.5 };
// A lamp shade's profile ([radius, y], bottom to top): a chunky open-topped cup, flat side against the wall.
const SHADE = [[0, 0], [0.13, 0], [0.15, 0.02], [0.25, 0.3], [0.25, 0.34], [0, 0.34]];

// A tall cinema speaker: wooden cabinet, dark grille, two big cones with brass rings. Faces +z.
function speakerParts() {
  const p = [
    { w: 0.9, h: 2.2, d: 0.8, r: 0.06, color: C.woodDark },
    { y: 0.12, z: 0.41, w: 0.76, h: 1.96, d: 0.04, r: 0.02, color: C.black },
  ];
  for (const [y, r] of [[1.55, 0.27], [0.65, 0.3]]) {
    p.push({ shape: "cyl", y: y - 0.03, z: 0.44, rx: Math.PI / 2, r: r + 0.03, h: 0.04, sides: 24, color: C.brass, matOpts: BRASS },
      { shape: "cyl", y: y - 0.03, z: 0.46, rx: Math.PI / 2, r, h: 0.04, sides: 24, color: "#2a2422" },
      { shape: "ball", y, z: 0.47, r: r * 0.28, sides: 12, color: "#1a1614" });
  }
  return p;
}

// A potted palm: a brass urn and a few round clumps of leaves.
function plantParts() {
  return [
    { shape: "lathe", points: [[0, 0], [0.2, 0], [0.26, 0.1], [0.3, 0.5], [0.33, 0.56], [0.26, 0.58], [0, 0.58]], sides: 20, color: C.brass, matOpts: BRASS },
    { shape: "ball", y: 0.85, r: 0.36, sides: 14, color: "#3f6b34" },
    { shape: "ball", x: 0.22, y: 1.15, z: 0.08, r: 0.28, sides: 14, color: "#4c7d3e" },
    { shape: "ball", x: -0.18, y: 1.25, z: -0.1, r: 0.26, sides: 14, color: "#386030" },
  ];
}

// A three-seat velvet sofa: base, two seat cushions, a back and two arms, on little feet. Faces +z.
function sofaParts() {
  const p = [
    { y: 0.08, w: 2.6, h: 0.26, d: 0.95, r: 0.06, color: C.velvetDark },
    { y: 0.08, z: -0.33, w: 2.6, h: 0.86, d: 0.3, r: 0.08, color: C.velvet },
  ];
  for (const s of [-1, 1]) {
    p.push({ x: s * 0.6, y: 0.32, z: 0.08, w: 1.12, h: 0.16, d: 0.76, r: 0.06, color: C.velvet },
      { x: s * 1.17, y: 0.08, w: 0.28, h: 0.56, d: 0.95, r: 0.08, color: C.velvet });
    for (const dz of [-0.36, 0.36]) p.push({ shape: "cyl", x: s * 1.17, z: dz, r: 0.05, rTop: 0.04, h: 0.08, sides: 10, color: C.woodDark });
  }
  return p;
}

// A round side table with a table lamp on it (the shade glows; its light is a baked lamp).
function tableLampParts() {
  return [
    { shape: "cyl", r: 0.2, rTop: 0.14, h: 0.06, sides: 18, color: C.woodDark },
    { shape: "cyl", y: 0.06, r: 0.06, h: 0.44, sides: 12, color: C.woodDark },
    { shape: "cyl", y: 0.5, r: 0.36, h: 0.07, sides: 24, color: C.wood },
    { shape: "lathe", y: 0.57, points: [[0, 0], [0.12, 0], [0.1, 0.06], [0.05, 0.12], [0.03, 0.38], [0, 0.38]], sides: 16, color: C.brass, matOpts: BRASS },
    { shape: "cyl", y: 0.88, r: 0.24, rTop: 0.15, h: 0.3, sides: 18, color: "#ffd2a0", glow: 0.85 },
  ];
}

// The made-up films on the posters.
const POSTERS = [
  { side: -1, z: 3, title: "RETURN OF\nTHE BARON", tag: "This time it's personal", a: "#3b1d5e", b: "#d9822b" },
  { side: -1, z: 9, title: "FIVE STACK", tag: "They queued together. They lost together.", a: "#12324a", b: "#e0b04a" },
  { side: 1, z: -3, title: "NEXUS\nDOWN", tag: "Forty minutes. One base.", a: "#4a1414", b: "#f2c46d" },
  { side: 1, z: 9, title: "THE LAST\nBUY ROUND", tag: "An ACE original", a: "#1d3b2a", b: "#e8c27a" },
];

function poster(kit, p, i) {
  const x = p.side * (12 - 0.1), ry = -p.side * Math.PI / 2, y = 5.0;          // flat on the wall, not 6 cm off it
  kit.rbox({ x: p.side * (12 - 0.05), z: p.z, y: y - 1.28, w: 0.1, d: 1.96, h: 2.56, r: 0.04, color: C.brass, matOpts: BRASS, shadow: false });
  kit.canvas({ w: 1.7, h: 2.3, px: 340, x, y, z: p.z, ry, lit: true, draw(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, p.a); g.addColorStop(1, "#0c0806");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // a big sun / moon behind the title, a different shape on each
    ctx.fillStyle = p.b; ctx.globalAlpha = 0.85;
    ctx.beginPath();
    if (i % 2) ctx.arc(w / 2, h * 0.36, w * 0.3, 0, 7); else { ctx.moveTo(w * 0.12, h * 0.6); ctx.lineTo(w / 2, h * 0.14); ctx.lineTo(w * 0.88, h * 0.6); }
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0c0806"; ctx.fillRect(0, h * 0.58, w, h * 0.42);
    ctx.fillStyle = "#f6e7c8"; ctx.textAlign = "center"; ctx.font = "700 46px Rajdhani, sans-serif";
    p.title.split("\n").forEach((l, k) => ctx.fillText(l, w / 2, h * 0.7 + k * 44));
    ctx.fillStyle = p.b; ctx.font = "italic 600 15px Georgia, serif";
    ctx.fillText(p.tag, w / 2, h * 0.92);
    ctx.strokeStyle = p.b; ctx.lineWidth = 6; ctx.strokeRect(8, 8, w - 16, h - 16);
  } });
}

// The Now Showing case by the door: what's on and what's next; E in front of it to choose.
function nowShowing(kit, screen) {
  const x = -12 + 0.215, z = NOW_Z, ry = Math.PI / 2, y = 1.95;                 // the case stands proud of the panelling
  kit.rbox({ x: -12 + 0.1, z, y: y - 1.32, w: 0.2, d: 1.96, h: 2.64, r: 0.04, color: C.brass, matOpts: BRASS, shadow: false });
  kit.canvas({ w: 1.7, h: 2.4, x, y, z, ry, px: 340, fps: 1, draw(ctx, w, h) {
    ctx.fillStyle = "#140c08"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#c9a15a"; ctx.lineWidth = 5; ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.textAlign = "center";
    ctx.fillStyle = "#f3d9a4"; ctx.font = "700 44px Rajdhani, sans-serif"; ctx.fillText("NOW SHOWING", w / 2, 70);
    ctx.fillStyle = "#c9a15a"; ctx.fillRect(w * 0.2, 90, w * 0.6, 2);
    if (EXPORT) {                                       // a still bill of the films on the posters
      ctx.fillStyle = "#e8c98e"; ctx.font = "600 19px system-ui"; ctx.fillText("TONIGHT", w / 2, 128);
      POSTERS.forEach((p, k) => {
        ctx.fillStyle = "#fff"; ctx.font = "700 27px Rajdhani, sans-serif"; ctx.fillText(p.title.replace("\n", " "), w / 2, 175 + k * 62);
        ctx.fillStyle = "#c9a15a"; ctx.font = "600 17px system-ui"; ctx.fillText(["7:00", "8:30", "9:15", "10:45"][k], w / 2, 198 + k * 62);
      });
      ctx.fillStyle = "#c9a15a"; ctx.font = "italic 600 18px Georgia, serif"; ctx.fillText("Popcorn's on the house", w / 2, h - 40);
      return;
    }
    const sc = (kit.state()?.screens || {}).cinema, q = sc?.queue || [];
    ctx.fillStyle = "#fff"; ctx.font = "600 24px system-ui";
    wrap(ctx, q[0] ? q[0].title : "Nothing yet", w / 2, 150, w - 50, 30, 3);
    ctx.fillStyle = "#e8c98e"; ctx.font = "600 19px system-ui";
    if (q[1]) { ctx.fillText("NEXT", w / 2, 290); ctx.fillStyle = "#fff"; wrap(ctx, q[1].title, w / 2, 318, w - 50, 24, 2); }
    if (q.length > 2) { ctx.fillStyle = "#e8c98e"; ctx.fillText(`+${q.length - 2} more in the queue`, w / 2, 390); }
    ctx.fillStyle = "#c9a15a"; ctx.font = "700 20px system-ui"; ctx.fillText("Press E to choose", w / 2, h - 40);
  } });
  // the little picture lamp over it: a brass arm and a rounded hood with a glowing strip underneath
  kit.model({ x: -12, z, y: y + 1.3, castShadow: false, parts: [
    { x: 0.08, y: -0.06, w: 0.12, d: 0.12, h: 0.12, r: 0.03, color: C.brass, matOpts: BRASS },
    { x: 0.22, w: 0.3, d: 1.0, h: 0.1, r: 0.04, color: C.brass, matOpts: BRASS },
    { shape: "box", x: 0.28, y: -0.01, w: 0.12, d: 0.9, h: 0.02, color: "#ffe0a8", glow: 0.8 },
  ] });
  kit.lamp({ color: "#ffd8a0", intensity: 1.6, distance: 3, x: -12 + 0.5, y: y + 1.1, z });
  if (!EXPORT) kit.use({ x: -12 + 1.3, z, r: 1.5, label: "Choose what's on", onUse: () => screen.openPicker() });
}

// The candy bar on the right wall by the stage: counter, popcorn machine, choc tops, a menu board on the wall.
function candyBar(kit) {
  const { THREE } = kit;
  const x = 12 - 0.75, z = -9.3, L = 3.4, px = x + 0.05, pz = z - 0.9;
  const bar = [
    { x, z, w: 0.9, h: 1.02, d: L, r: 0.05, color: C.wood },                                              // counter
    { x: x - 0.44, z, y: 0.14, w: 0.06, h: 0.72, d: L - 0.3, r: 0.03, color: C.velvet },                   // front panel
    { x, z, y: 0.98, w: 1.02, h: 0.1, d: L + 0.12, r: 0.04, color: C.woodDark },                          // top
    { x: x - 0.52, z, y: 0.94, w: 0.06, h: 0.06, d: L + 0.1, r: 0.02, color: C.brass, matOpts: BRASS },    // rail
    // popcorn machine: red base and roof, a glass box of popcorn between
    { x: px, z: pz, y: 1.08, w: 0.72, h: 0.12, d: 0.82, r: 0.04, color: "#a3242e" },
    { x: px, z: pz, y: 1.98, w: 0.76, h: 0.16, d: 0.86, r: 0.05, color: "#a3242e" },
    { x: px, z: pz, y: 1.2, w: 0.62, h: 0.16, d: 0.72, r: 0.05, color: "#ffe39a" },                       // the heap
    // choc-top freezer with a dark glass lid
    { x: px, z: z + 0.6, y: 1.08, w: 0.62, h: 0.36, d: 0.92, r: 0.05, color: "#e2dcd2" },
    { x: px, z: z + 0.6, y: 1.44, w: 0.52, h: 0.02, d: 0.82, r: 0.01, color: "#20344a" },
    // the back wall: a dark board for the menu and a brass shelf
    { x: 12 - 0.2, z, y: 1.05, w: 0.22, h: 2.66, d: L + 0.6, r: 0.05, color: C.woodDark },
    { x: 12 - 0.42, z, y: 3.6, w: 0.42, h: 0.1, d: L - 0.1, r: 0.03, color: C.brass, matOpts: BRASS },
  ];
  for (const s of [-1, 1]) for (const dz of [-1, 1]) bar.push({ shape: "cyl", x: px + s * 0.31, z: pz + dz * 0.36, y: 1.2, r: 0.025, h: 0.78, sides: 8, color: "#a3242e" });
  for (let i = 0; i < 4; i++) bar.push({ shape: "cyl", x: px, z: z + 1.4, y: 1.08 + i * 0.07, r: 0.08, rTop: 0.1, h: 0.12, sides: 14, color: i % 2 ? "#f6efe2" : "#b8202c" });
  kit.model({ parts: bar, block: { w: 0.9, d: L, h: 1.08 } });
  kit.box({ x: px, z: pz, y: 1.2, w: 0.64, d: 0.74, h: 0.78, material: new THREE.MeshStandardMaterial({ color: "#fff3dc", transparent: true, opacity: 0.18, roughness: 0.5, depthWrite: false }), shadow: false });
  const cornMat = kit.mat("#ffe39a", { roughness: 0.9 });
  const corn = [];
  for (let i = 0; i < 24; i++) corn.push([px - 0.25 + (i % 6) * 0.1 + (Math.floor(i / 6) % 2) * 0.05, 1.39, pz - 0.27 + Math.floor(i / 6) * 0.18]);
  instanced(kit, new THREE.IcosahedronGeometry(0.05, 1), cornMat, corn, { shadow: false });
  const tops = [];
  for (let i = 0; i < 6; i++) tops.push([px - 0.1 + (i % 2) * 0.2, 1.55, z + 0.32 + Math.floor(i / 2) * 0.28]);
  instanced(kit, new THREE.ConeGeometry(0.06, 0.16, 12).rotateX(Math.PI), kit.mat("#e6c79a", { roughness: 0.8 }), tops, { shadow: false });
  instanced(kit, new THREE.SphereGeometry(0.065, 12, 8), kit.mat("#4a2414", { roughness: 0.7, flat: false }), tops.map(([a, b, c]) => [a, b + 0.08, c]), { shadow: false });
  kit.canvas({ w: L - 0.2, h: 1.1, x: 12 - 0.32, y: 2.95, z, ry: -Math.PI / 2, px: 640, lit: true, draw(ctx, w, h) {
    ctx.fillStyle = "#1a110c"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#c9a15a"; ctx.lineWidth = 5; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = "#f3d9a4"; ctx.textAlign = "center"; ctx.font = "700 54px Rajdhani, sans-serif"; ctx.fillText("CANDY BAR", w / 2, 62);
    ctx.font = "600 22px system-ui"; ctx.fillStyle = "#fff";
    (EXPORT ? ["Popcorn", "Choc tops", "Slushies", "Lollies"] : ["Popcorn", "Choc tops", "Frozen Coke", "Jaffas"]).forEach((t, k) => {
      const cx = w * (0.14 + k * 0.24);
      ctx.fillText(t, cx, 140);
      ctx.fillStyle = "#c9a15a"; ctx.fillText("free", cx, 176); ctx.fillStyle = "#fff";
    });
  } });
  kit.use({ x: x - 1.3, z, r: 1.6, label: "Grab popcorn", onUse: () => { kit.emote("cheer"); kit.toast("🍿 Popcorn's on the house."); } });
}

function wrap(ctx, text, x, y, max, lh, lines) {
  const words = String(text).split(/\s+/);
  let line = "", n = 0;
  for (let i = 0; i < words.length; i++) {
    const t = line ? line + " " + words[i] : words[i];
    if (ctx.measureText(t).width > max && line) {
      if (n === lines - 1) { ctx.fillText(line + "…", x, y + n * lh); return; }
      ctx.fillText(line, x, y + n * lh); n++; line = words[i];
    } else line = t;
  }
  if (line) ctx.fillText(line, x, y + n * lh);
}

// Wood panelling up to WAIN on the side and back walls: chunky raised panels, a brass rail on top, a dark skirting,
// and a gap for the door. All one model (a mesh per colour).
function wainscot(kit) {
  const parts = [];
  const run = (along, a, b, fixed, s, hTop) => {        // along "z" (side walls) or "x" (back wall); s = which way is into the room
    const mid = (a + b) / 2, len = b - a;
    const at = (u, off, w, h, d, y) => along === "z"
      ? { x: fixed - s * off, z: u, w: d, d: w, h, y }
      : { x: u, z: fixed - s * off, w, d, h, y };
    parts.push({ ...at(mid, 0.06, len, hTop, 0.12, 0), r: 0.03, color: C.wood });
    parts.push({ ...at(mid, 0.15, len, 0.1, 0.1, hTop - 0.06), r: 0.03, color: C.brass, matOpts: BRASS });
    parts.push({ ...at(mid, 0.14, len, 0.18, 0.08, 0), r: 0.02, color: C.woodDark });
    const n = Math.max(1, Math.round(len / 1.5)), pw = len / n;
    for (let i = 0; i < n; i++) if (!(along === "z" && s < 0 && Math.abs(a + pw * (i + 0.5) - NOW_Z) < 1.2)) parts.push({ ...at(a + pw * (i + 0.5), 0.13, pw - 0.3, hTop - 1.0, 0.06, 0.55), r: 0.025, color: C.woodDark });
  };
  run("z", -15, DOOR_Z - 1.55, -W / 2, -1, WAIN);
  run("z", DOOR_Z + 1.55, 15, -W / 2, -1, WAIN);
  run("z", -15, 15, W / 2, 1, WAIN);
  run("x", -W / 2 + 0.2, W / 2 - 0.2, 15, 1, WAIN + SOFA_H);
  kit.model({ parts, castShadow: false });
}

// All the seats as instanced meshes (one per part) instead of hundreds of boxes: chunky rounded parts, few draw
// calls. Each seat still has its own (invisible) box to click, and E to sit close by.
function seats(kit, spots) {
  const { THREE } = kit;
  const PK = kit.pk;
  const seatMat = kit.mat(C.velvet, { roughness: 0.9, flat: false }), frame = kit.mat(C.woodDark, { roughness: 0.85, flat: false });
  const parts = [[0.7, 0.34, 0.62, 0, 0.17, 0, frame, 0.05], [0.64, 0.18, 0.6, 0, 0.42, -0.02, seatMat, 0.07], [0.68, 0.84, 0.2, 0, 0.8, 0.36, seatMat, 0.09],
    [0.1, 0.26, 0.64, -0.39, 0.56, 0, frame, 0.045], [0.1, 0.26, 0.64, 0.39, 0.56, 0, frame, 0.045]];
  // one round-over step and no split faces: 96 copies, and instanced seats get no per-vertex baked light anyway
  for (const [w, h, d, px, py, pz, m, r] of parts) instanced(kit, PK.rbox(w, h, d, r, 1, 10), m, spots.map(([x, y, z]) => [x + px, y + py, z + pz]), { shadow: !kit.mobile });
  instanced(kit, new THREE.CylinderGeometry(0.045, 0.045, 0.03, 12), kit.mat("#0c0806"), spots.map(([x, y, z]) => [x + 0.39, y + 0.695, z - 0.2]), { shadow: false });   // cup holders
  const hitGeo = new THREE.BoxGeometry(0.7, 1.1, 0.8), hitMat = new THREE.MeshBasicMaterial();
  for (const [x, y, z] of spots) {
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.set(x, y + 0.55, z + 0.05);
    hit.visible = false;                 // not drawn, but clicks still find it
    kit.add(hit);
    // E close by, or click the seat from anywhere in the room (backs to the south, facing the screen)
    kit.seat({ x, z: z - 0.05, h: y + 0.47, facing: Math.PI, r: 0.75, mesh: hit });
  }
}

/** Many copies of one shape in one draw call: at = [[x, y, z], ...] (centres). */
function instanced(kit, geo, mat, at, { shadow = true } = {}) {
  const { THREE } = kit;
  const m = new THREE.InstancedMesh(geo, mat, at.length), o = new THREE.Object3D();
  at.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingSphere();
  m.castShadow = shadow; m.receiveShadow = true;
  kit.add(m);
  return m;
}

// A simple old picture-palace carpet: deep red with a quiet gold diamond lattice (big tiles, low contrast).
function carpet(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#4a1820"; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(201,150,90,0.22)"; g.lineWidth = 6;
  g.beginPath(); g.moveTo(128, 0); g.lineTo(256, 128); g.lineTo(128, 256); g.lineTo(0, 128); g.closePath(); g.stroke();
  g.fillStyle = "rgba(201,150,90,0.2)";
  for (const [x, y] of [[128, 128], [0, 0], [256, 0], [0, 256], [256, 256]]) { g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 10);
  return t;
}

// Deep red wall fabric above the panelling: broad soft pleats, no fine texture.
function fabric(THREE) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 8;
  const g = c.getContext("2d");
  g.fillStyle = "#5a1c22"; g.fillRect(0, 0, 128, 8);
  const gr = g.createLinearGradient(0, 0, 128, 0);
  gr.addColorStop(0, "rgba(0,0,0,0.16)"); gr.addColorStop(0.5, "rgba(255,210,170,0.05)"); gr.addColorStop(1, "rgba(0,0,0,0.16)");
  g.fillStyle = gr; g.fillRect(0, 0, 128, 8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 1);
  return t;
}
