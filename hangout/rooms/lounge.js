// The Lounge: where everyone arrives. A friends' clubhouse at night: a conversation pit of chesterfields round a coffee
// table (pick a game for everyone there), a stone fireplace with reading chairs and bookcases, a proper bar, a pool
// table under its own lamp, the jukebox, and big windows on the city. Doors to the Arcade (east), the Trophy Room
// (west), the Casino (north) and the Hallway (south), where every other room has its own door.
//
// Things to do here (Dec 29 pass): the coffee table and the card table open a picker with every ACE game (read from
// the games site's home page, with what's on now and whether it fits the group: lounge/picker.js), the pool table is
// playable and shared (lounge/pool.js, its chalkboard keeps the rack's score), the north screens show who's in which
// room and which games are on right now.
import { openPicker } from "./lounge/picker.js?v=20261229lg";
import { poolTable, poolBoard } from "./lounge/pool.js?v=20261229lg";
import { batch, at, parquet, wallpaper, wainscot, pendant, sconce, frame, armchair, sofa, table, bookcase, fireplace, plant, nameBoard, rug } from "./_clubhouse.js?v=20261223r";


export default {
  id: "lounge",
  name: "Lounge",
  build(kit) {
    const { THREE } = kit;
    const W = 26, D = 22, H = 6;
    kit.sky("#0b0a12");
    const B = batch(kit), Bn = batch(kit, { cast: false });       // Bn: small things that needn't cast shadows

    // ---- Shell: oak parquet, panelled walls with a quiet plum paper above, a plaster cornice ----
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: parquet(kit, W, D), roughness: 0.8 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: wallpaper(kit, "#583b35"), roughness: 0.95 }),
      ceiling: "#2a1f1a", shine: 0 });   // no kit trim: the wainscot has its own skirting (two in one spot flickered)
    wainscot(kit, Bn, { W, D, h: 1.25, color: "#3a2416", panel: "#452b1a", rail: "#b08a40",
      gaps: [{ wall: "n", at: 0, half: 1.55 }, { wall: "s", at: 0, half: 1.55 }, { wall: "e", at: 0, half: 1.55 }, { wall: "w", at: 0, half: 1.55 }] });

    // ---- Light: low and warm, from lamps you can see ----
    kit.light({ type: "hemi", color: "#ffe2c0", ground: "#3a2618", intensity: 0.55 });
    kit.light({ type: "sun", color: "#ffe8cc", intensity: 0.7, x: 5, y: 14, z: 7, target: [0, 0, 0], shadow: true, shadowSize: 15 });

    // ---- Doors ----
    kit.door({ to: "arcade", id: "lounge.east", x: W / 2, z: 0, facing: -Math.PI / 2, color: "#ff4fd8" });
    kit.door({ to: "trophies", id: "lounge.west", x: -W / 2, z: 0, facing: Math.PI / 2, color: "#ffd43b" });
    kit.door({ to: "casino", id: "lounge.north", x: 0, z: -D / 2, facing: 0, color: "#40c057", label: "Casino" });
    kit.door({ to: "hallway", id: "lounge.south", x: 0, z: D / 2, facing: Math.PI, color: "#3bc9db", label: "Hallway" });
    kit.spawn({ x: 0, z: 6.5, facing: Math.PI });
    kit.music("lounge");

    // ---- North wall: the name board and two screens in wooden surrounds ----
    nameBoard(kit, Bn, { x: 0, y: 5.05, z: -D / 2, facing: 0, text: "THE ACE HANGOUT", w: 7.6, h: 1.0, size: 140 });
    for (const x of [-6.6, 6.6]) {
      Bn.box({ x, z: -D / 2 + 0.06, y: 1.42, w: 5.5, h: 3.16, d: 0.12, color: "#3a2416" });
      Bn.box({ x, z: -D / 2 + 0.13, y: 1.5, w: 5.2, h: 3.0, d: 0.04, color: "#120c08" });
    }
    // Left screen: everyone in the Hangout and the room each of them is in (you first). Redrawn only when that changes.
    let whoList = [], whoKey = "", liveList = [], nowAt = 0;      // (before the canvases: they draw straight away)
    const who = kit.canvas({ w: 5, h: 2.8, x: -6.6, y: 3.0, z: -D / 2 + 0.16, px: 800, draw(ctx, w, h) { drawWho(ctx, w, h, whoList) } });
    // Right screen: the clock, games that are on right now (with who's playing), and a tip. Redrawn once a second while in view.
    const now = kit.canvas({ w: 5, h: 2.8, x: 6.6, y: 3.0, z: -D / 2 + 0.16, px: 800, draw(ctx, w, h) { drawNow(ctx, w, h, liveList) } });
    kit.onFrame((dt, t) => {
      if (t - nowAt < 1) return;                       // check once a second, redraw only if something changed
      nowAt = t;
      if (!kit.inView(who.mesh, 30) && !kit.inView(now.mesh, 30)) return;
      const list = everyone(kit), key = JSON.stringify(list);
      if (key !== whoKey) { whoKey = key; whoList = list; who.redraw(); }
      liveList = liveGames(kit);
      now.redraw();                                    // the clock and the tip change by themselves
    });
    for (const x of [-10.6, -2.6, 2.6, 10.6]) sconce(kit, Bn, { x, y: 2.5, z: -D / 2 + 0.02, facing: 0 });

    // ---- The pit: chesterfields round a coffee table on a big rug ----
    const cx = 0, cz = -1.6;
    rug(kit, { x: cx, z: cz, w: 7.4, d: 5.6, field: "#5a2430", border: "#2e1418", accent: "#b08a40", inner: "#6e2e3a", mono: "ACE" });
    sofa(kit, B, { x: cx, z: cz - 2.1, facing: 0, color: "#6a2c2c", n: 3 });
    sofa(kit, B, { x: cx - 3.0, z: cz + 0.3, facing: Math.PI / 2, color: "#6a2c2c", n: 2 });
    sofa(kit, B, { x: cx + 3.0, z: cz + 0.3, facing: -Math.PI / 2, color: "#6a2c2c", n: 2 });
    armchair(kit, B, { x: cx - 1.7, z: cz + 2.3, facing: Math.PI * 0.85, color: "#4a3a5e" });
    armchair(kit, B, { x: cx + 1.7, z: cz + 2.3, facing: -Math.PI * 0.85, color: "#4a3a5e" });
    const top = table(kit, B, { x: cx, z: cz, w: 2.0, d: 1.1, h: 0.46, top: "#4a2e1c" });
    gamesNight(kit, Bn, cx, cz, top);
    for (const s of [-1, 1]) {                                        // side tables with lamps at the sofa ends
      const sx = cx + s * 3.1, sz = cz - 2.1;
      table(kit, B, { x: sx, z: sz, w: 0.55, round: true, h: 0.6 });
      Bn.cyl({ x: sx, z: sz, y: 0.6, r: 0.1, rTop: 0.06, h: 0.32, sides: 10, color: "#6a4a2a" });
      Bn.cyl({ x: sx, z: sz, y: 0.9, r: 0.24, rTop: 0.16, h: 0.26, sides: 14, material: kit.glow("#ffd9a8", 0.85) });
    }
    pendant(kit, Bn, { x: cx, z: cz, ceil: H, y: 3.1, r: 0.55, style: "drum", shade: "#5a3a26", intensity: 7, distance: 9, important: true });

    // ---- West wall: fireplace with reading chairs, bookcases either side ----
    const fz = -6.6;
    fireplace(kit, B, { x: -W / 2, z: fz, facing: Math.PI / 2, w: 2.4, h: 1.5, chimney: H - 0.2 });
    frame(kit, Bn, { x: -W / 2 + 0.25, y: 3.05, z: fz, facing: Math.PI / 2, w: 1.7, h: 1.1, px: 512, light: true, draw: (ctx, w, h) => painting(ctx, w, h) });
    bookcase(kit, B, { x: -W / 2 + 0.22, z: -9.55, facing: Math.PI / 2, w: 2.0, h: 2.8, seed: 4 });
    bookcase(kit, B, { x: -W / 2 + 0.22, z: -3.6, facing: Math.PI / 2, w: 2.0, h: 2.8, seed: 9 });
    armchair(kit, B, { x: -9.7, z: fz - 1.1, facing: -Math.PI / 2 - 0.35, color: "#6a3a22", label: "Sit by the fire" });
    armchair(kit, B, { x: -9.7, z: fz + 1.1, facing: -Math.PI / 2 + 0.35, color: "#6a3a22", label: "Sit by the fire" });
    table(kit, B, { x: -9.4, z: fz, w: 0.5, round: true, h: 0.55 });
    rug(kit, { x: -10.6, z: fz, w: 3.4, d: 4.2, field: "#3a3a28", border: "#1e1e14", accent: "#a08040", inner: "#4a4630" });

    // ---- The bar (south-west): counter, stools, a back bar with bottles and a mirror ----
    const bx = -8.8;
    B.box({ x: bx, z: 6.6, w: 5.6, d: 0.8, h: 1.06, color: "#3a2214" });                         // counter front
    for (let i = 0; i < 7; i++) Bn.box({ x: bx - 2.4 + i * 0.8, z: 7.01 - 0.42 - 0.4, y: 0.2, w: 0.6, d: 0.02, h: 0.7, color: "#4a2c1a" });   // panels
    B.box({ x: bx, z: 6.65, y: 1.06, w: 5.9, d: 1.0, h: 0.07, color: "#5a3a22" });               // top
    Bn.cyl({ x: bx, z: 6.05, y: 0.2, r: 0.025, h: 5.5, sides: 8, rz: Math.PI / 2, color: "#b08a40", matOpts: { metalness: 0.6, roughness: 0.4 } });   // foot rail
    kit.block({ x: bx, z: 6.6, w: 5.9, d: 1.0, h: 1.1 });
    for (let i = 0; i < 5; i++) {                                                                // stools you can sit on
      const sx = bx - 2.2 + i * 1.1, sz = 5.55;
      Bn.cyl({ x: sx, z: sz, r: 0.2, h: 0.03, sides: 12, color: "#2a1a10" });
      Bn.cyl({ x: sx, z: sz, y: 0.03, r: 0.035, h: 0.7, sides: 8, color: "#b08a40", matOpts: { metalness: 0.6, roughness: 0.4 } });
      B.cyl({ x: sx, z: sz, y: 0.72, r: 0.22, h: 0.1, sides: 14, color: "#6a2c2c" });
      kit.seat({ x: sx, z: sz, h: 0.82, facing: Math.PI, label: "Sit at the bar", r: 0.5 });
    }
    const backZ = D / 2 - 0.25;
    B.box({ x: bx, z: backZ, w: 5.8, d: 0.5, h: 0.95, color: "#3a2214" });
    Bn.box({ x: bx, z: D / 2 - 0.04, y: 1.3, w: 5.4, d: 0.04, h: 1.6, material: new THREE.MeshStandardMaterial({ color: "#4a4440", roughness: 0.55, metalness: 0.3 }) });   // the mirror (smoky, not shiny)
    for (const y of [1.35, 1.9, 2.45]) Bn.box({ x: bx, z: D / 2 - 0.17, y, w: 5.6, d: 0.28, h: 0.04, color: "#5a3a22" });
    const glass = ["#4a6a3a", "#6a3a2a", "#8a6a3a", "#3a4a5a", "#7a2a2a", "#c8b48a"];
    let k = 0;
    const few = kit.mobile || kit.quality === "low";
    for (const y of [1.39, 1.94]) for (let i = 0; i < (few ? 6 : 12); i++) {
      const c = glass[(k++ * 7) % glass.length], hh = 0.26 + ((i * 13) % 5) * 0.03;
      const gx = bx - 2.5 + i * (few ? 0.9 : 0.45);
      Bn.cyl({ x: gx, z: D / 2 - 0.17, y, r: 0.06, h: hh, sides: 12, color: c });
      Bn.cyl({ x: gx, z: D / 2 - 0.17, y: y + hh, r: 0.06, rTop: 0.025, h: 0.06, sides: 12, color: c });
      Bn.cyl({ x: gx, z: D / 2 - 0.17, y: y + hh + 0.06, r: 0.025, h: 0.07, sides: 8, color: c });
    }
    for (let i = 0; i < 6; i++) Bn.cyl({ x: bx - 2.2 + i * 0.88, z: D / 2 - 0.17, y: 2.49, r: 0.07, rTop: 0.085, h: 0.15, sides: 14, color: "#d8d0c0" });   // glasses
    nameBoard(kit, Bn, { x: bx, y: 3.35, z: D / 2, facing: Math.PI, text: "THE BAR", w: 2.6, h: 0.6, size: 100 });
    for (const px of [bx - 1.8, bx, bx + 1.8]) pendant(kit, Bn, { x: px, z: 6.6, ceil: H, y: 2.55, r: 0.2, shade: "#4a3020", light: px === bx, intensity: 4, distance: 7 });

    // ---- Pool table (south-east) under its lamp, a cue rack on the wall ----
    const px = 8.4, pz = 5.6;
    B.box({ x: px, z: pz, y: 0.12, w: 2.5, d: 1.4, h: 0.66, color: "#4a2a17" });
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box({ x: px + lx * 1.1, z: pz + lz * 0.55, w: 0.18, d: 0.18, h: 0.12, color: "#3a2010" });
    kit.block({ x: px, z: pz, w: 2.6, d: 1.5, h: 0.9 });
    Bn.box({ x: px, z: pz, y: 0.78, w: 2.3, d: 1.2, h: 0.04, color: "#2a5a3a", matOpts: { roughness: 1 } });
    for (const [x, z, w, d] of [[0, -0.68, 2.6, 0.14], [0, 0.68, 2.6, 0.14], [-1.23, 0, 0.14, 1.5], [1.23, 0, 0.14, 1.5]]) B.box({ x: px + x, z: pz + z, y: 0.78, w, d, h: 0.1, color: "#5c3a21" });
    Bn.box({ x: px, z: pz, y: 3.05, w: 1.9, d: 0.5, h: 0.22, color: "#2a4a32" });
    Bn.box({ x: px, z: pz, y: 3.03, w: 1.7, d: 0.36, h: 0.02, material: kit.glow("#fff1c8", 1.0) });
    for (const sx of [-0.7, 0.7]) Bn.cyl({ x: px + sx, z: pz, y: 3.27, r: 0.012, h: H - 3.27, sides: 6, color: "#2a2018" });
    kit.lamp({ color: "#fff1c8", intensity: 5, distance: 6, x: px, y: 2.8, z: pz });
    // cue rack on the east wall
    Bn.box({ x: W / 2 - 0.06, z: 6.2, y: 0.5, w: 0.08, d: 1.1, h: 1.9, color: "#3a2214" });
    for (let i = 0; i < 5; i++) Bn.cyl({ x: W / 2 - 0.14, z: 5.8 + i * 0.2, y: 0.55, r: 0.014, rTop: 0.008, h: 1.75, sides: 6, color: "#8a6a40" });
    // The chalkboard keeps the score of the rack being played (pool.js draws it), the table itself is playable.
    const board = frame(kit, Bn, { x: W / 2, y: 2.9, z: 3.6, facing: -Math.PI / 2, w: 1.0, h: 1.3, px: 360, draw: poolBoard });
    poolTable(kit, { cx: px, cz: pz, top: 0.82, board });

    // ---- South wall: windows on the city with curtains either side ----
    const sky = skyline(THREE);
    for (const x of [-4.6, 4.6]) {
      Bn.box({ x, z: D / 2 - 0.08, y: 1.35, w: 3.4, h: 3.0, d: 0.16, color: "#2a1a10" });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 2.7), new THREE.MeshBasicMaterial({ map: sky, toneMapped: false, color: "#c9b8a8" }));
      m.position.set(x, 2.85, D / 2 - 0.17); m.rotation.y = Math.PI; kit.add(m);
      Bn.box({ x, z: D / 2 - 0.19, y: 2.82, w: 3.1, h: 0.06, d: 0.05, color: "#2a1a10" });
      Bn.box({ x, z: D / 2 - 0.19, y: 1.5, w: 0.06, h: 2.7, d: 0.05, color: "#2a1a10" });
      Bn.box({ x, z: D / 2 - 0.14, y: 1.25, w: 3.6, h: 0.1, d: 0.3, color: "#3a2416" });                         // sill
      for (const s of [-1, 1]) B.box({ x: x + s * 1.95, z: D / 2 - 0.3, y: 0.05, w: 0.55, d: 0.16, h: 4.55, color: "#5a2a30" });   // curtains
      Bn.cyl({ x, z: D / 2 - 0.3, y: 4.62, r: 0.025, h: 4.6, sides: 6, rz: Math.PI / 2, color: "#b08a40" });
    }

    // ---- East side: the jukebox, a round card table in the north-east ----
    jukebox(kit, 11.9, -5.2);
    table(kit, B, { x: 8.2, z: -6.8, w: 1.3, round: true, h: 0.74, top: "#2a4a32" });
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4, sx = 8.2 + Math.sin(a) * 1.05, sz = -6.8 + Math.cos(a) * 1.05;
      chair(kit, B, sx, sz, a + Math.PI);
    }
    pendant(kit, Bn, { x: 8.2, z: -6.8, ceil: H, y: 2.5, r: 0.3, shade: "#2a4a32", intensity: 3, distance: 6 });
    // E between the chairs (or a click on the felt) deals a card or board game for the table.
    const deal = () => openPicker(kit, { title: "Deal a game at the card table", cats: ["cards-and-boards"],
      note: "Cards and board games. Everyone in the Lounge gets asked to join." });
    kit.use({ x: 8.2, z: -6.8, r: 1.7, label: "Deal a card game", onUse: deal });

    // ---- Plants and a pair of armchairs by the windows ----
    for (const [x, z] of [[-11.9, -10.2], [11.9, -10.2], [11.9, 10.2], [-2.0, 10.2], [2.0, 10.2], [-3.7, -10.2], [3.7, -10.2]]) plant(kit, { x, z, scale: 3.8 });
    armchair(kit, B, { x: 4.6, z: 8.7, facing: Math.PI, color: "#4a3a5e" });
    armchair(kit, B, { x: -4.6, z: 8.7, facing: Math.PI, color: "#4a3a5e" });
    pendant(kit, Bn, { x: 0, z: 6.5, ceil: H, y: 4.6, r: 0.4, shade: "#5a3a26", light: false });

    B.done(); Bn.done();
  },
};

/** The coffee table: a board, cards and the games menu. E here opens "Start a game for everyone". */
function gamesNight(kit, B, x, z, top) {
  const { THREE } = kit;
  B.box({ x: x - 0.45, z, y: top, w: 0.6, d: 0.6, h: 0.03, color: "#d8c8a0" });
  for (let i = 0; i < 4; i++) B.box({ x: x - 0.45 + (i % 2 ? 0.15 : -0.15), z: z + (i > 1 ? 0.15 : -0.15), y: top + 0.03, w: 0.3, d: 0.3, h: 0.004, color: i % 3 ? "#7a2a2a" : "#2a4a6a" });
  for (let i = 0; i < 5; i++) B.box({ x: x + 0.35 + i * 0.03, z: z - 0.1 + i * 0.02, y: top + i * 0.004, w: 0.12, d: 0.17, h: 0.004, ry: 0.2 * i, color: "#f2ead8" });
  B.geo(new THREE.BoxGeometry(0.08, 0.08, 0.08), { x: x + 0.55, z: z + 0.2, y: top + 0.04, ry: 0.4, color: "#efe6d4" });
  B.geo(new THREE.BoxGeometry(0.08, 0.08, 0.08), { x: x + 0.7, z: z + 0.12, y: top + 0.04, ry: 1.1, color: "#efe6d4" });
  B.cyl({ x: x + 0.1, z: z + 0.3, y: top, r: 0.05, h: 0.12, sides: 10, color: "#c8b48a" });     // a candle
  B.cyl({ x: x + 0.1, z: z + 0.3, y: top + 0.12, r: 0.012, rTop: 0, h: 0.04, sides: 6, material: kit.glow("#ffd9a0", 1.1) });
  const open = () => openPicker(kit);                  // every game, what's on now, what fits the group
  kit.use({ x, z: z + 1.0, r: 1.3, label: "Start a game for everyone", onUse: open });
  kit.use({ x, z: z - 1.0, r: 1.0, label: "Start a game for everyone", onUse: open });
}

function chair(kit, B, x, z, facing) {
  const L = (lx, lz) => at(x, z, facing, lx, lz);
  const box = (lx, lz, w, h, d, y, c) => { const [px, pz] = L(lx, lz); B.box({ x: px, z: pz, y, w, h, d, ry: facing, color: c }); };
  box(0, 0, 0.46, 0.06, 0.46, 0.44, "#6a2c2c");
  box(0, -0.21, 0.46, 0.5, 0.05, 0.5, "#3a2214");
  for (const [lx, lz] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) box(lx, lz, 0.05, 0.44, 0.05, 0, "#3a2214");
  kit.block({ x, z, w: 0.5, d: 0.5, h: 0.5 });
  kit.seat({ x, z, h: 0.5, facing, label: "Sit at the card table", r: 0.55 });
}

function painting(ctx, w, h) {
  // a warm night landscape over the fire: hills, a lake and the moon (our own drawing)
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#1c2238"); g.addColorStop(0.55, "#5a3a4a"); g.addColorStop(1, "#c9845a");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#f6e6c0"; ctx.beginPath(); ctx.arc(w * 0.72, h * 0.24, h * 0.08, 0, 7); ctx.fill();
  ctx.fillStyle = "#3a2a30";
  ctx.beginPath(); ctx.moveTo(0, h * 0.62); ctx.quadraticCurveTo(w * 0.25, h * 0.42, w * 0.5, h * 0.6); ctx.quadraticCurveTo(w * 0.75, h * 0.48, w, h * 0.6); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
  ctx.fillStyle = "#24181c";
  ctx.beginPath(); ctx.moveTo(0, h * 0.75); ctx.quadraticCurveTo(w * 0.4, h * 0.62, w, h * 0.78); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.fill();
  ctx.fillStyle = "rgba(246,230,192,.25)"; ctx.fillRect(w * 0.66, h * 0.66, w * 0.12, 3); ctx.fillRect(w * 0.68, h * 0.7, w * 0.08, 2);
}

/** Everyone in the Hangout with the room they're in, you first: [{ name, room, me }]. Minecraft and Roblox players
 *  (server/worlds.py) show with their world's name. */
function everyone(kit) {
  const e = kit.engine;
  const me = kit.me();
  const out = [{ name: me.name || "You", room: "Lounge", me: true }];
  const ids = (e.areas ? e.areas().map(a => a.id) : ["lounge"]).concat(["minecraft", "roblox"]);
  const WORLD = { minecraft: "Minecraft", roblox: "Roblox" };
  for (const id of ids) for (const p of e.peopleIn(id)) out.push({ name: p.name || "Someone", room: WORLD[id] || e.areaName(id) });
  // people in this room first, then by room name, then by name, so the list doesn't shuffle as people move about
  return [out[0], ...out.slice(1).sort((a, b) => (b.room === "Lounge") - (a.room === "Lounge") || a.room.localeCompare(b.room) || a.name.localeCompare(b.name))];
}

/** Games on right now, anywhere (site, Minecraft, Roblox): [{ title, seats }]. From the engine's /api/worlds/tables poll. */
function liveGames(kit) {
  const e = kit.engine;
  const out = [];
  for (const id of LIVE_IDS) for (const t of (e.liveTables ? e.liveTables(id) : [])) out.push({ title: LIVE_NAMES[id] || id, seats: t.seats || [] });
  return out.slice(0, 4);
}
// Ids to check for live games, with a short display name (the picker has the full titles; this screen only needs a label).
const LIVE_NAMES = { sketch: "Sketch & Guess", relay: "Relay", town: "Town of ACE", case: "Case Files", bomb: "Bomb Squad", whoami: "Who Am I?",
  dub: "Dub Off", agents: "Ace Agents", kaboom: "Kaboom", context: "Out of Context", senseless: "Senseless", court: "Kangaroo Court",
  wingit: "Winging It", forgery: "Forgery", blendin: "Blend In", straightface: "Straight Face", inkbrawl: "Ink Brawl", deadair: "Dead Air",
  yearbook: "Yearbook", micdrop: "Mic Drop", readroom: "Read the Room", napkin: "Back of the Napkin", summit: "Summit", spin: "Spin & Solve",
  bigboard: "Big Board", hunted: "Hunted", trivia: "Clan Trivia", punchline: "Punchline", longshot: "Long Shot", spotlight: "Spotlight",
  poker: "Poker Night", canasta: "Canasta", snakes: "Snakes & Ladders", crown: "Crown Quest", dice: "ACE Dice", cryptic: "Cryptic",
  landlord: "Landlord", board: "ACE Board", bingo: "Bingo" };
const LIVE_IDS = Object.keys(LIVE_NAMES);

function drawWho(ctx, w, h, list) {
  bg(ctx, w, h, "#2a1a14", "#3a2418");
  ctx.fillStyle = "#e9c88a"; ctx.font = "700 54px Rajdhani, sans-serif"; ctx.textAlign = "left";
  ctx.fillText("IN THE HANGOUT", 40, 80);
  ctx.fillStyle = "#b9a58a"; ctx.font = "600 34px Rajdhani, sans-serif"; ctx.textAlign = "right";
  ctx.fillText(`${list.length} online`, w - 40, 80);
  ctx.textAlign = "left";
  const rows = list.slice(0, 7);
  rows.forEach((p, i) => {
    const y = 152 + i * 50;
    ctx.fillStyle = p.room === "Lounge" ? "#8fcf7a" : "#c9a86a"; ctx.beginPath(); ctx.arc(54, y - 12, 9, 0, 7); ctx.fill();
    ctx.fillStyle = "#f6ead6"; ctx.font = "600 38px Rajdhani, sans-serif";
    ctx.fillText(clip(ctx, p.me ? `${p.name} (you)` : p.name, 430), 80, y);
    ctx.fillStyle = "#b9a58a"; ctx.font = "500 32px Rajdhani, sans-serif"; ctx.textAlign = "right";
    ctx.fillText(clip(ctx, p.room, 250), w - 40, y);
    ctx.textAlign = "left";
  });
  if (list.length > 7) { ctx.fillStyle = "#b9a58a"; ctx.font = "600 34px Rajdhani, sans-serif"; ctx.fillText(`+${list.length - 7} more`, 80, 152 + 7 * 50); }
  if (list.length === 1) { ctx.fillStyle = "#b9a58a"; ctx.font = "500 30px system-ui, sans-serif"; ctx.fillText("Just you so far. Friends show up here as they join.", 44, 230); }
}

function drawNow(ctx, w, h, live) {
  bg(ctx, w, h, "#1e2226", "#2a2a2a");
  const d = new Date();
  ctx.textAlign = "left";
  ctx.fillStyle = "#f6ead6"; ctx.font = "700 110px Rajdhani, sans-serif";
  ctx.fillText(d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), 40, 130);
  ctx.fillStyle = "#e9c88a"; ctx.font = "700 34px Rajdhani, sans-serif";
  ctx.fillText(d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }).toUpperCase(), 44, 178);
  if (live.length) {
    ctx.fillStyle = "#e9c88a"; ctx.font = "700 34px Rajdhani, sans-serif"; ctx.fillText("ON NOW", 44, 240);
    live.slice(0, 3).forEach((g, i) => {
      const y = 286 + i * 44;
      ctx.fillStyle = "#c8645a"; ctx.beginPath(); ctx.arc(54, y - 10, 8, 0, 7); ctx.fill();   // a steady dot, never blinking
      ctx.fillStyle = "#f6ead6"; ctx.font = "600 32px Rajdhani, sans-serif"; ctx.fillText(g.title, 74, y);
      const tw = ctx.measureText(g.title).width;
      ctx.fillStyle = "#b9a58a"; ctx.font = "500 28px Rajdhani, sans-serif";
      ctx.fillText(clip(ctx, g.seats.join(", "), w - 120 - tw), 90 + tw, y);
    });
    ctx.fillStyle = "#b9a58a"; ctx.font = "500 26px system-ui, sans-serif";
    ctx.fillText("Watch or join from the coffee table", 44, h - 30);
    return;
  }
  const tips = ["Press E at the coffee table to start any ACE game for everyone here",
    "The pool table is playable: press E next to it, point and click to shoot",
    "The card table deals Poker, Canasta, Landlord and the board games",
    "Press Tab (or the map button) to jump straight to any room",
    "The Arcade (east door) has a cabinet for every ACE game", "The Trophy Room (west door) has the clan's best ever League games",
    "Turn on Voice and walk over to someone to talk", "Press 1-8 for emotes, Enter to chat",
    "The Hallway (south door) has a door for every room, and the Cinema at the far end", "The jukebox by the arcade door changes your music"];
  ctx.fillStyle = "#e8dccb"; ctx.font = "600 30px system-ui, sans-serif";
  wrap(ctx, tips[Math.floor(Date.now() / 8000) % tips.length], 44, 260, 720, 40);
}

/** Cut text with an ellipsis so it fits max pixels in the current font. */
function clip(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

function bg(ctx, w, h, a, b) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, a); g.addColorStop(1, b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,.04)";
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
}

function wrap(ctx, text, x, y, max, lh) {
  let line = "";
  for (const word of text.split(" ")) {
    const t = line ? line + " " + word : word;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = word; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
}



function skyline(THREE) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 640;
  const g = c.getContext("2d");
  const s = g.createLinearGradient(0, 0, 0, 640);
  s.addColorStop(0, "#090726"); s.addColorStop(0.6, "#2a1155"); s.addColorStop(1, "#6b2a7a");
  g.fillStyle = s; g.fillRect(0, 0, 1024, 640);
  g.fillStyle = "#fff";
  for (let i = 0; i < 90; i++) g.fillRect((i * 173) % 1024, (i * 97) % 300, i % 7 ? 1.5 : 3, i % 7 ? 1.5 : 3);
  g.fillStyle = "#fff6d5"; g.beginPath(); g.arc(820, 120, 46, 0, 7); g.fill();
  for (let layer = 0; layer < 2; layer++) {
    let x = -20;
    while (x < 1024) {
      const w = 50 + ((x * 13 + layer * 50) % 70), h = (layer ? 220 : 160) + ((x * 7) % 230);
      g.fillStyle = layer ? "#0a0818" : "#1d1438";
      g.fillRect(x, 640 - h, w, h);
      if (layer) for (let wy = 640 - h + 12; wy < 630; wy += 18) for (let wx = x + 8; wx < x + w - 8; wx += 14) {
        if (((wx * 31 + wy * 17) % 11) < 4) { g.fillStyle = ((wx + wy) % 3) ? "#ffd27a" : "#9be7ff"; g.fillRect(wx, wy, 6, 8); }
      }
      x += w + 6;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}




function jukebox(kit, x, z) {
  // a chunky jukebox: rounded cabinet, an arched top, a warm-lit window and three soft colour bands (no neon tubes)
  const body = "#5a2e22", trim = "#b8913f";
  kit.model({ x, z, ry: -Math.PI / 2, block: { w: 1.3, d: 0.75, h: 2 }, parts: [
    { w: 1.3, h: 1.45, d: 0.72, r: 0.08, color: body },
    { shape: "cyl", r: 0.65, h: 0.72, rx: Math.PI / 2, y: 1.45 - 0.36, z: 0, sides: 28, color: body },
    { w: 1.36, h: 0.12, d: 0.78, r: 0.04, y: 1.38, color: trim, matOpts: { metalness: 0.4, roughness: 0.55 } },
    { w: 1.1, h: 0.14, d: 0.76, r: 0.04, color: "#2a1610" },
    { w: 0.9, h: 0.5, d: 0.04, r: 0.015, y: 0.78, z: 0.36, color: "#ffe8b0", glow: 0.9 },
    { w: 1.0, h: 0.08, d: 0.04, r: 0.02, y: 0.52, z: 0.37, color: trim, matOpts: { metalness: 0.4, roughness: 0.55 } },
    { w: 0.9, h: 0.06, d: 0.04, r: 0.02, y: 1.48, z: 0.37, color: "#d9708a", glow: 0.9 },
    { w: 0.66, h: 0.06, d: 0.04, r: 0.02, y: 1.62, z: 0.37, color: "#e0b050", glow: 0.9 },
    { w: 0.4, h: 0.06, d: 0.04, r: 0.02, y: 1.76, z: 0.37, color: "#5aa8a8", glow: 0.9 },
  ] });
  kit.lamp({ color: "#ffb070", intensity: 2.5, distance: 5, x: x - 0.8, y: 1.4, z });
  // Each song is one of the music moods in audio.js; the jukebox really switches the music (just for you).
  const songs = [["Lo-fi Beats to Lose LP To", "lounge"], ["ACE Anthem (Pentakill Remix)", "anthem"], ["Baron Steal (Extended)", "baron"],
    ["Queue Pop Funk", "funk"], ["Victory Screen Waltz", "waltz"]];
  let n = 0;
  kit.use({ x: x - 1.1, z, r: 1.4, label: "Change the song", onUse: () => {
    n = (n + 1) % songs.length;
    kit.music(songs[n][1], true);
    kit.toast(`🎵 Now playing: ${songs[n][0]}`);
  } });
}
