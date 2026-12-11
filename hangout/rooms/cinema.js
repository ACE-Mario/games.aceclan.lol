// The Cinema: at the far end of the Hallway. A big screen everyone in the room watches together (hangout/screen.js):
// videos from the cinema folder on the clan PC, YouTube links (website only) and the OBS live stream, kept in sync
// by the hangout server. The bar at the bottom has play/pause, skipping around, the queue, volume and Focus mode
// (the video full screen and flat, still in sync).
//
// Dec 9 rebuild (warm clubhouse look): an old picture palace. You come in through padded doors at the front left,
// the seats climb away from the screen in stadium steps (walk up the side or middle aisles), there are two sofas at
// the very back, a candy bar with popcorn and choc tops on the right, a lit Now Showing case by the door (E to choose
// what's on), film posters on the walls and up-lights on wooden pillars that fade down when the film starts.
// On the right-hand wall: the bingo board (cinema-bingo.js), an ACE Bingo card Jerry switches on.
import { SharedScreen } from "../screen.js?v=20261211cvp";
import { bingoBoard } from "./cinema-bingo.js?v=20261211cin";

// ?export=1 is the Roblox/Minecraft map export: nothing plays there, so the case by the door shows the clan's made-up
// films instead of the queue, with no "Press E to choose", and the candy bar menu has no brand names.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);

const W = 24, D = 30, H = 10;
const north = -D / 2, south = D / 2;
const ROWS = 8, ROW0 = -4.4, ROWGAP = 1.7, RISE = 0.28;          // the stadium: row r sits RISE * r up
const rowZ = r => ROW0 + r * ROWGAP, rowH = r => r * RISE;
const SOFA_Z = 10.6, SOFA_H = rowH(ROWS);                          // the sofas: one more step up at the back
const DOOR_Z = -9;                                                 // the way in, on the left wall
const BZ = 3;                                                      // the bingo board's middle, on the right wall
const PILLARS = [-12, -6, 0, 6, 12];                               // wooden pillars down both side walls
const WAIN = 3.2;                                                  // wood panelling up to here

export default {
  id: "cinema",
  name: "Cinema",
  build(kit) {
    const { THREE } = kit;
    const back = kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.sky("#0d0806");
    if (kit.music) kit.music("off");                               // the film is the sound in here
    // No bloom in here: it washed the film out and spilled light over the seats. (The graphics code draws a room with
    // noPost set straight, without bloom or floor reflections.)
    kit.onEnter(() => { const R = window.hangout && window.hangout.room; if (R) R.noPost = true; });

    // ---- Materials ----
    const wood = kit.mat("#3a2216", { roughness: 0.85 }), woodDark = kit.mat("#24140c", { roughness: 0.9 });
    const brass = kit.mat("#b88a3e", { metalness: 0.35, roughness: 0.5 });
    const velvet = kit.mat("#6e1420", { roughness: 0.95, flat: false });
    const stepCarpet = kit.mat("#3a1218", { roughness: 1, flat: false });
    // the lamps fade down when something plays (lights() below), so they get their own glow materials
    const lampBase = new THREE.Color("#ffc890"), lampMat = new THREE.MeshBasicMaterial({ color: lampBase.clone(), toneMapped: false, side: THREE.DoubleSide });
    const washMat = new THREE.MeshBasicMaterial({ map: wash(THREE), color: "#ffb070", transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const stepBase = new THREE.Color("#ffb46a").multiplyScalar(0.55), stepMat = new THREE.MeshBasicMaterial({ color: stepBase.clone(), toneMapped: false });

    // ---- Shell ----
    const shell = kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: carpet(THREE), roughness: 1 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: fabric(THREE), roughness: 1 }), ceiling: "#2e1f18", shine: 0 });
    // the ceiling: warm plaster that keeps a little of the lamps' glow, so it isn't a black lid (dims with the lights)
    const ceilMat = new THREE.MeshStandardMaterial({ color: "#3a2a20", roughness: 1, emissive: "#24160e", emissiveIntensity: 1 });
    shell.ceiling.material = ceilMat;
    // ceiling beams across the room and a warm cove line where the walls meet it
    const beams = [];
    for (let z = north + 1.5; z < south; z += 3) beams.push([0, H - 0.18, z]);
    instanced(kit, new THREE.BoxGeometry(W, 0.36, 0.32), woodDark, beams, { shadow: false });
    for (const s of [-1, 1]) {
      kit.box({ x: s * (W / 2 - 0.25), z: 0, y: H - 0.7, w: 0.5, d: D, h: 0.14, material: woodDark, shadow: false });
      kit.box({ x: s * (W / 2 - 0.47), z: 0, y: H - 0.64, w: 0.04, d: D - 0.2, h: 0.04, material: lampMat, shadow: false });
    }

    // ---- Light (dims while something plays) ----
    const hemi = kit.light({ type: "hemi", color: "#ffd8b8", ground: "#2a120c", intensity: 1.35 });
    const amb = kit.light({ type: "ambient", color: "#ffe6d0", intensity: 0.22 });
    const house = kit.light({ type: "point", color: "#ffc48a", intensity: 10, distance: 26, x: 0, y: H - 1.2, z: 2, important: true });
    const candy = kit.light({ type: "point", color: "#ffc070", intensity: 5, distance: 9, x: W / 2 - 2.2, y: 3.2, z: -9.3 });
    const spill = kit.light({ type: "point", color: "#8899ff", intensity: 0, distance: 26, decay: 1.2, x: 0, y: 5, z: north + 4, important: true });

    // ---- Walls: wood panelling, pillars with up-lights, film posters ----
    wainscot(kit, wood, brass);
    const behind = [];                                   // hidden while the bingo board hangs over them
    const pil = [], plates = [], shades = [], washes = [];
    for (const side of [-1, 1]) for (const z of PILLARS) {
      const x = side * (W / 2 - 0.13);
      const mine = side === 1 && Math.abs(z - BZ) < 3.5;   // the bingo board's bay
      if (mine) {
        behind.push(kit.box({ x, z, w: 0.26, d: 0.6, h: H - 0.7, material: woodDark, shadow: false }));
        behind.push(kit.box({ x: x - side * 0.14, z, y: 4.2, w: 0.04, d: 0.3, h: 0.5, material: brass, shadow: false }));
        const sh = new THREE.Mesh(shadeGeo(THREE), lampMat); sh.position.set(x - side * 0.15, 4.55, z); sh.rotation.y = side > 0 ? Math.PI : 0; kit.add(sh); behind.push(sh);
        const wa = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.2), washMat); wa.position.set(x - side * 0.14, 5.9, z); wa.rotation.y = -side * Math.PI / 2; wa.raycast = () => {}; kit.add(wa); behind.push(wa);
        continue;
      }
      pil.push([x, (H - 0.7) / 2, z]);
      plates.push([x - side * 0.14, 4.45, z]);
      shades.push({ x: x - side * 0.15, y: 4.55, z, ry: side > 0 ? Math.PI : 0 });
      washes.push({ x: x - side * 0.14, y: 5.9, z, ry: -side * Math.PI / 2 });
    }
    instanced(kit, new THREE.BoxGeometry(0.26, H - 0.7, 0.6), woodDark, pil, { shadow: false });
    instanced(kit, new THREE.BoxGeometry(0.04, 0.5, 0.3), brass, plates, { shadow: false });
    placed(kit, shadeGeo(THREE), lampMat, shades);
    placed(kit, new THREE.PlaneGeometry(1.6, 3.2), washMat, washes, true);
    // film posters between the pillars (the clan's own made-up films)
    POSTERS.forEach((p, i) => poster(kit, p, brass, i));

    // ---- Screen, stage and curtains ----
    const SW = 13, SH = SW * 9 / 16, SY = 1.45 + SH / 2, SZ = north + 0.6, STAGE = 2.4, STH = 0.55;
    kit.box({ x: 0, z: north + 0.22, y: 0, w: SW + 6, d: 0.24, h: H, color: "#0a0706", shadow: false });               // dark masking round the screen
    kit.box({ x: 0, z: north + 0.38, y: SY - SH / 2 - 0.3, w: SW + 0.6, d: 0.2, h: SH + 0.6, color: "#050404", shadow: false });
    kit.box({ x: 0, z: north + STAGE / 2, w: W, d: STAGE, h: STH, material: woodDark, solid: true });                    // stage
    kit.box({ x: 0, z: north + STAGE + 0.01, y: STH - 0.08, w: W, d: 0.04, h: 0.08, material: brass, shadow: false });   // nosing
    kit.box({ x: 0, z: north + STAGE + 0.02, y: 0.12, w: W - 0.2, d: 0.02, h: 0.03, material: stepMat, shadow: false }); // soft foot light
    // proscenium: a carved wooden arch with brass edges
    const archTop = SY + SH / 2 + 0.55;
    kit.box({ x: 0, z: north + 0.55, y: archTop, w: SW + 5, d: 0.7, h: 0.8, material: wood });
    kit.box({ x: 0, z: north + 0.92, y: archTop + 0.06, w: SW + 5, d: 0.04, h: 0.06, material: brass, shadow: false });
    kit.box({ x: 0, z: north + 0.92, y: archTop + 0.68, w: SW + 5, d: 0.04, h: 0.06, material: brass, shadow: false });
    for (const s of [-1, 1]) {
      kit.box({ x: s * (SW / 2 + 2.2), z: north + 0.55, y: STH, w: 0.7, d: 0.7, h: archTop - STH + 0.8, material: wood, solid: true });
      kit.box({ x: s * (SW / 2 + 2.2), z: north + 0.92, y: STH, w: 0.06, d: 0.04, h: archTop - STH + 0.8, material: brass, shadow: false });
    }
    kit.text({ text: "ACE  CINEMA", w: 6, h: 0.6, x: 0, y: archTop + 0.37, z: north + 0.91, size: 90, color: "#f3d9a4", px: 1024, lit: true });
    // curtains: folds of velvet each side and a valance across the top
    const CH = archTop - STH, folds = [], val = [];
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) folds.push([s * (SW / 2 + 0.55 + i * 0.27), STH + CH / 2, north + 0.95 + (i % 2) * 0.08]);
    instanced(kit, new THREE.CylinderGeometry(0.2, 0.2, CH, 8), velvet, folds);
    for (let i = 0; i < 16; i++) val.push([-SW / 2 - 1.2 + i * ((SW + 2.4) / 15), archTop - 0.35, north + 1.0]);
    instanced(kit, new THREE.CylinderGeometry(0.22, 0.22, 0.75, 8), velvet, val);
    kit.block({ x: 0, z: north + 1, w: W, d: 1.6 });
    // speakers and plants on the stage wings
    for (const s of [-1, 1]) {
      kit.prop("speaker", { x: s * 10.2, z: north + 1.2, y: STH, ry: -s * 0.3, scale: 3.4, colors: { wood: "#1e1410", metalMedium: "#2e2622" }, block: { w: 0.9, d: 0.8, h: 2.4 } });
      kit.prop("pottedPlant", { x: s * 11.3, z: north + 2.0, y: STH, colors: { wood: "#3a2216", woodDark: "#24140c" } });
    }

    // ---- The stadium: each row a step up, aisles in the middle and down both sides ----
    const edges = [];
    for (let r = 1; r <= ROWS; r++) {
      const front = r === ROWS ? SOFA_Z - 1.1 : rowZ(r) - ROWGAP / 2;
      kit.box({ x: 0, z: (front + south) / 2, w: W, d: south - front, h: rowH(r), material: stepCarpet, solid: true, shadow: false });
      edges.push([0, rowH(r) - 0.011, front + 0.02]);                     // the strip sits 4 mm proud of the step (flush, its top flickered with the carpet)
    }
    instanced(kit, new THREE.BoxGeometry(W - 0.3, 0.03, 0.05), stepMat, edges, { shadow: false });     // step-edge lights

    // ---- Bingo board (switched on from Jerry; hidden while it's off). Hangs on the panelling. ----
    const bingo = bingoBoard(kit, { x: W / 2 - 0.12, z: BZ, y: 5.2, w: 5.4, h: 6.4, behind });

    const lights = (dim, col) => {
      bingo.dim(dim);
      if (hemi) hemi.intensity = 1.35 - dim * 0.95;
      if (amb) amb.intensity = 0.22 - dim * 0.14;
      if (house) house.intensity = 10 * (1 - dim);
      if (candy) candy.intensity = 5 * (1 - dim * 0.6);
      lampMat.color.copy(lampBase).multiplyScalar(1 - dim * 0.75);
      ceilMat.emissiveIntensity = 1 - dim * 0.85;
      washMat.opacity = 0.32 * (1 - dim * 0.8);
      stepMat.color.copy(stepBase).multiplyScalar(1 - dim * 0.3);
      if (spill) {
        spill.intensity = dim * 14;
        if (col) spill.color.setRGB(0.35 + col[0] * 0.65, 0.35 + col[1] * 0.65, 0.35 + col[2] * 0.65);
      }
    };
    const screen = new SharedScreen(kit, { w: SW, h: SH, x: 0, y: SY, z: SZ, onLights: lights });

    // ---- Seats: eight stepped rows, two blocks with a middle aisle (E to sit) ----
    const seatMat = kit.mat("#8e1a28", { roughness: 0.95 }), frame = kit.mat("#2a1410"), arm = kit.mat("#1e0f0b");
    const perSide = 6, sp = 0.95, spots = [];
    for (let r = 0; r < ROWS; r++) {
      const z = rowZ(r), y = rowH(r);
      for (const side of [-1, 1]) {
        const x1 = side * (1.4 + (perSide - 1) * sp);
        for (let i = 0; i < perSide; i++) spots.push([side * (1.4 + i * sp), y, z]);
        kit.block({ x: side * (1.4 + (perSide - 1) * sp / 2), z: z + 0.42, w: (perSide - 1) * sp + sp, d: 0.24, h: y + 1.05 });   // the backs of the row
        kit.box({ x: side * (Math.abs(x1) + 0.41), y, z: z + 0.04, w: 0.12, d: 0.84, h: 0.68, material: arm });           // row end, against the last seat
      }
    }
    seats(kit, spots, seatMat, frame, arm);

    // ---- Sofas at the very back (one step up from the last row) ----
    for (const x of [-5.4, 0, 5.4]) {
      kit.rug({ x, z: SOFA_Z + 0.1, y: SOFA_H + 0.005, w: 3.4, d: 2.2, color: "#4a1a1c" });
      kit.prop("loungeSofa", { x, z: SOFA_Z + 0.35, y: SOFA_H, ry: Math.PI, colors: { carpet: "#7a1c26", wood: "#24140c" }, block: { w: 2.6, d: 1.0, h: SOFA_H + 0.9 } });
      for (const dx of [-0.6, 0.6]) kit.seat({ x: x + dx, z: SOFA_Z, h: SOFA_H + 0.47, facing: Math.PI, label: "Sit on the sofa" });
    }
    for (const x of [-8.3, 8.3]) {
      kit.prop("tableRound", { x, z: SOFA_Z + 0.2, y: SOFA_H, scale: 1.6, colors: { wood: "#3a2216" }, block: { w: 0.7, d: 0.7, h: SOFA_H + 0.6 } });
      kit.prop("lampSquareTable", { x, z: SOFA_Z + 0.2, y: SOFA_H + 0.55, scale: 1.6 });
    }

    // ---- Projection booth up the back wall ----
    kit.box({ x: 0, z: south - 0.55, y: 5.2, w: 5, d: 1.1, h: 2.4, material: woodDark });
    kit.box({ x: 0, z: south - 1.11, y: 5.15, w: 5.1, d: 0.06, h: 0.08, material: brass, shadow: false });
    for (const x of [-1.1, 1.1]) {
      kit.box({ x, z: south - 1.12, y: 6.05, w: 0.7, d: 0.04, h: 0.5, color: "#0b0806", shadow: false });
      kit.box({ x, z: south - 1.14, y: 6.15, w: 0.5, d: 0.02, h: 0.3, material: kit.glow("#ffe0a8", 0.55), shadow: false });
    }

    // ---- The way in, the Now Showing case, the candy bar ----
    kit.door({ to: back, id: "cinema.main", x: -W / 2, z: DOOR_Z, facing: Math.PI / 2, style: "doors", wood: "#5a1e22", frame: "#24140c", color: "#ffb46a",
      label: back === "hallway" ? "Hallway" : "Lounge" });
    kit.spawn({ x: -W / 2 + 3, z: DOOR_Z, facing: Math.PI / 2 });
    nowShowing(kit, screen, brass);
    candyBar(kit, wood, woodDark, brass);
  },
};

// The made-up films on the posters.
const POSTERS = [
  { side: -1, z: 3, title: "RETURN OF\nTHE BARON", tag: "This time it's personal", a: "#3b1d5e", b: "#d9822b" },
  { side: -1, z: 9, title: "FIVE STACK", tag: "They queued together. They lost together.", a: "#12324a", b: "#e0b04a" },
  { side: 1, z: -3, title: "NEXUS\nDOWN", tag: "Forty minutes. One base.", a: "#4a1414", b: "#f2c46d" },
  { side: 1, z: 9, title: "THE LAST\nBUY ROUND", tag: "An ACE original", a: "#1d3b2a", b: "#e8c27a" },
];

function poster(kit, p, brass, i) {
  const x = p.side * (12 - 0.1), ry = -p.side * Math.PI / 2, y = 5.0;          // flat on the wall, not 6 cm off it
  kit.box({ x: p.side * (12 - 0.04), z: p.z, y: y - 1.25, w: 0.08, d: 1.9, h: 2.5, material: brass, shadow: false });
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
function nowShowing(kit, screen, brass) {
  const x = -12 + 0.135, z = -4.9, ry = Math.PI / 2, y = 1.95;                  // the case sits on the wall
  kit.box({ x: -12 + 0.06, z, y: y - 1.3, w: 0.12, d: 1.9, h: 2.6, material: brass, shadow: false });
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
  kit.box({ x: -12 + 0.1, z, y: y + 1.28, w: 0.2, d: 1.0, h: 0.06, material: brass, shadow: false });       // the little lamp over it
  kit.box({ x: -12 + 0.25, z, y: y + 1.24, w: 0.12, d: 0.9, h: 0.04, material: kit.glow("#ffe0a8", 0.8), shadow: false });
  if (!EXPORT) kit.use({ x: -12 + 1.3, z, r: 1.5, label: "Choose what's on", onUse: () => screen.openPicker() });
}

// The candy bar on the right wall by the stage: counter, popcorn machine, choc tops, a menu board on the wall.
function candyBar(kit, wood, woodDark, brass) {
  const { THREE } = kit;
  const x = 12 - 0.75, z = -9.3, L = 3.4;
  kit.box({ x, z, w: 0.9, d: L, h: 1.05, material: wood, solid: true });
  kit.box({ x: x - 0.46, z, y: 0.12, w: 0.02, d: L - 0.2, h: 0.75, color: "#4a1a1c", shadow: false });          // front panel
  kit.box({ x, z, y: 1.05, w: 1.0, d: L + 0.1, h: 0.06, material: woodDark });
  kit.box({ x: x - 0.51, z, y: 1.0, w: 0.04, d: L + 0.1, h: 0.04, material: brass, shadow: false });
  // popcorn machine: a glass box full of popcorn with a red roof
  const px = x + 0.05, pz = z - 0.9;
  kit.box({ x: px, z: pz, y: 1.11, w: 0.7, d: 0.8, h: 0.08, color: "#7a1c26" });
  kit.box({ x: px, z: pz, y: 1.19, w: 0.66, d: 0.76, h: 0.8, material: new THREE.MeshStandardMaterial({ color: "#fff3dc", transparent: true, opacity: 0.22, roughness: 0.3, depthWrite: false }) });
  kit.box({ x: px, z: pz, y: 1.99, w: 0.72, d: 0.82, h: 0.12, color: "#7a1c26" });
  const cornMat = kit.mat("#ffe39a");
  kit.box({ x: px, z: pz, y: 1.19, w: 0.62, d: 0.72, h: 0.14, material: cornMat, shadow: false });                    // the heap
  const corn = [];
  for (let i = 0; i < 24; i++) corn.push([px - 0.25 + (i % 6) * 0.1 + (Math.floor(i / 6) % 2) * 0.05, 1.35, pz - 0.27 + Math.floor(i / 6) * 0.18]);
  instanced(kit, new THREE.IcosahedronGeometry(0.045, 0), cornMat, corn, { shadow: false });
  // choc tops in a little freezer, and paper cups stacked up
  kit.box({ x: px, z: z + 0.6, y: 1.11, w: 0.6, d: 0.9, h: 0.35, color: "#d8d2c8" });
  kit.box({ x: px - 0.31, z: z + 0.6, y: 1.2, w: 0.01, d: 0.8, h: 0.2, color: "#20344a", shadow: false });
  const tops = [];
  for (let i = 0; i < 6; i++) tops.push([px - 0.1 + (i % 2) * 0.2, 1.5, z + 0.32 + Math.floor(i / 2) * 0.28]);
  instanced(kit, new THREE.ConeGeometry(0.06, 0.16, 8), kit.mat("#e6c79a"), tops, { shadow: false });
  instanced(kit, new THREE.SphereGeometry(0.065, 8, 6), kit.mat("#4a2414"), tops.map(([a, b, c]) => [a, b + 0.08, c]), { shadow: false });
  for (let i = 0; i < 4; i++) kit.cyl({ x: px, z: z + 1.4, y: 1.11 + i * 0.07, r: 0.08, rTop: 0.1, h: 0.12, color: i % 2 ? "#f6efe2" : "#b8202c", shadow: false });
  // the back wall: shelf and menu board
  kit.box({ x: 12 - 0.2, z, y: 1.05, w: 0.2, d: L + 0.6, h: 2.6, material: woodDark, shadow: false });
  kit.canvas({ w: L - 0.2, h: 1.1, x: 12 - 0.31, y: 2.95, z, ry: -Math.PI / 2, px: 640, lit: true, draw(ctx, w, h) {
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
  kit.box({ x: 12 - 0.4, z, y: 3.62, w: 0.4, d: L - 0.2, h: 0.08, material: brass, shadow: false });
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

// Wood panelling up to WAIN on the side and back walls, with a brass rail on top, and a gap for the door.
function wainscot(kit, wood, brass) {
  const runs = [[-1, -15, DOOR_Z - 1.55], [-1, DOOR_Z + 1.55, 15], [1, -15, 15]];
  for (const [s, a, b] of runs) {
    const x = s * (W / 2 - 0.06), z = (a + b) / 2, d = b - a;
    kit.box({ x, z, w: 0.12, d, h: WAIN, material: wood, shadow: false });
    kit.box({ x: s * (W / 2 - 0.14), z, y: WAIN - 0.04, w: 0.08, d, h: 0.08, material: brass, shadow: false });
    kit.box({ x: s * (W / 2 - 0.13), z, y: 0, w: 0.06, d, h: 0.16, color: "#1a0e08", shadow: false });
  }
  kit.box({ x: 0, z: 15 - 0.06, w: W, d: 0.12, h: WAIN + SOFA_H, material: wood, shadow: false });
  kit.box({ x: 0, z: 15 - 0.14, y: WAIN + SOFA_H - 0.04, w: W, d: 0.08, h: 0.08, material: brass, shadow: false });
}

// A lamp shade: half a cone, open at both ends, its flat side against the wall.
function shadeGeo(THREE) {
  const g = new THREE.CylinderGeometry(0.24, 0.12, 0.34, 14, 1, true, 0, Math.PI);
  return g;
}

// A soft glow of light up the wall above each lamp (one picture, drawn additively).
function wash(THREE) {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 128;
  const g = c.getContext("2d");
  g.scale(0.25, 1);                                    // an upright oval that fades out before every edge
  const r = g.createRadialGradient(128, 128, 2, 128, 128, 124);
  r.addColorStop(0, "rgba(255,255,255,0.9)"); r.addColorStop(0.35, "rgba(255,255,255,0.35)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// All the seats as instanced meshes (one per part) instead of hundreds of boxes: the same look, far fewer draw calls.
// Each seat still has its own (invisible) box to click, and E to sit close by.
function seats(kit, spots, seatMat, frame, arm) {
  const { THREE } = kit;
  const parts = [[0.7, 0.34, 0.62, 0, 0.17, 0, frame], [0.64, 0.16, 0.6, 0, 0.41, -0.02, seatMat], [0.68, 0.74, 0.18, 0, 0.74, 0.36, seatMat],
    [0.08, 0.24, 0.62, -0.39, 0.56, 0, arm], [0.08, 0.24, 0.62, 0.39, 0.56, 0, arm]];
  for (const [w, h, d, px, py, pz, m] of parts) instanced(kit, new THREE.BoxGeometry(w, h, d), m, spots.map(([x, y, z]) => [x + px, y + py, z + pz]), { shadow: !kit.mobile });
  const roll = new THREE.CylinderGeometry(0.1, 0.1, 0.68, 10); roll.rotateZ(Math.PI / 2);
  instanced(kit, roll, seatMat, spots.map(([x, y, z]) => [x, y + 1.11, z + 0.36]), { shadow: false });                 // the rounded top of the back
  instanced(kit, new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10), kit.mat("#0c0806"), spots.map(([x, y, z]) => [x + 0.39, y + 0.685, z - 0.2]), { shadow: false });   // cup holders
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

/** Like instanced(), with a turn for each: at = [{x, y, z, ry}]. */
function placed(kit, geo, mat, at, noHit) {
  const { THREE } = kit;
  const m = new THREE.InstancedMesh(geo, mat, at.length), o = new THREE.Object3D();
  at.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.ry || 0, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.instanceMatrix.needsUpdate = true;
  m.computeBoundingSphere();
  if (noHit) m.raycast = () => {};
  kit.add(m);
  return m;
}

function carpet(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#3a1216"; g.fillRect(0, 0, 256, 256);
  // an old picture-palace pattern: gold diamonds and little fans on deep red
  g.strokeStyle = "rgba(201,161,90,0.45)"; g.lineWidth = 3;
  for (let i = -1; i <= 2; i++) for (let j = -1; j <= 2; j++) {
    const x = i * 128 + (j % 2 ? 64 : 0), y = j * 64;
    g.beginPath(); g.moveTo(x, y - 30); g.lineTo(x + 30, y); g.lineTo(x, y + 30); g.lineTo(x - 30, y); g.closePath(); g.stroke();
  }
  g.fillStyle = "rgba(120,40,40,0.6)";
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(i * 64 + 32, j * 64 + 32, 6, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(8, 10);
  return t;
}

// Deep red pleated fabric for the walls above the panelling.
function fabric(THREE) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#4a161c"; g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    const gr = g.createLinearGradient(x, 0, x + 32, 0);
    gr.addColorStop(0, "rgba(0,0,0,0.28)"); gr.addColorStop(0.5, "rgba(255,200,160,0.08)"); gr.addColorStop(1, "rgba(0,0,0,0.28)");
    g.fillStyle = gr; g.fillRect(x, 0, 32, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 1);
  return t;
}
