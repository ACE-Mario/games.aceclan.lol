// The Arcade: a cabinet for every ACE party game. Walk up to one and press E (or tap Use) to start that game for
// everyone; the others get a "Join" prompt and follow you in.
//
// Dec 9 rebuild (warm clubhouse look, the arcade allowed to stay a bit louder): three cabinet bays with their own
// colour, each with a lit marquee on the wall and a runner rug in front (party games north, game shows south, cards and
// board games east). By the door: the "Live now" nook with a sofa to watch games from, the claw machines and the prize
// counter. In the middle the dance floor with a DJ booth (its decks really change the music, just for you), a snack
// bar in the north-east corner and a quiet corner with armchairs in the south-east. Signs are all on walls or screens.
// Lights: one hemi, the sun and four point lights at most (phones keep all four), the rest is glow strips.
import { C, moving, sofa, armchair, lowTable, roundTable, floorLamp, sconce, plant, stool, speaker, shadeOf } from "./_gameroom.js?v=20261223a";

const PARTY = [
  ["sketch", "Sketch & Guess", "#e5484d"], ["relay", "Relay", "#12a594"], ["town", "Town of ACE", "#ffc53d"], ["case", "Case Files", "#e0b64a"],
  ["bomb", "Bomb Squad", "#f2c232"], ["whoami", "Who Am I?", "#f783ac"], ["agents", "Ace Agents", "#ff4655"], ["kaboom", "Kaboom", "#ff7a1f"], ["dub", "Dub Off", "#c084fc"],
  ["context", "Out of Context", "#ff8f5a"], ["court", "Kangaroo Court", "#d9b45a"], ["wingit", "Winging It", "#3fc1b0"], ["senseless", "Senseless", "#7f9cff"],
];
const PARTY_AT = -1.2, PARTY_GAP = 1.4;   // 13 cabinets: shifted west of the snack bar's stools (the claws moved to the west wall)
const SHOWS = [
  ["summit", "Summit", "#ff9f2e"], ["spin", "Spin & Solve", "#4fa3ff"], ["bigboard", "Big Board", "#f6c453"], ["hunted", "Hunted", "#ff3b4f"],
  ["trivia", "Clan Trivia", "#3e7bfa"], ["punchline", "Punchline", "#d9a21b"], ["longshot", "Long Shot", "#2ee6c8"], ["spotlight", "Spotlight", "#ffc56b"],
];
const TABLE = [
  ["poker", "Poker Night", "#2f9e44"], ["canasta", "Canasta", "#e64980"], ["snakes", "Snakes & Ladders", "#40c057"],
  ["crown", "Crown Quest", "#9775fa"], ["dice", "ACE Dice", "#e5484d"], ["cryptic", "Cryptic", "#e3b552"],
];
// The DJ booth's records: music moods from audio.js (each one really plays, for you only).
const RECORDS = [["arcade", "Arcade (chiptune)"], ["funk", "Funk"], ["anthem", "Anthem"], ["battle", "Boss fight"], ["lounge", "Lo-fi"]];
const W = 22, D = 26, H = 5.5;
const FX = 0.4, FZ = 0;                          // the middle of the dance floor
const BRASS = { metalness: 0.45, roughness: 0.5 };

/** A spot on a wall: side n/s/e/w, t along it, off metres out from it. Faces into the room. */
function wallAt(side, t, off = 0) {
  if (side === "n") return { x: t, z: -D / 2 + off, ry: 0 };
  if (side === "s") return { x: -t, z: D / 2 - off, ry: Math.PI };
  if (side === "e") return { x: W / 2 - off, z: t, ry: -Math.PI / 2 };
  return { x: -W / 2 + off, z: -t, ry: Math.PI / 2 };
}

export default {
  id: "arcade",
  name: "Arcade",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile, low = kit.quality === "low";
    kit.sky("#0d0a12", [20, 55]);
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: carpet(THREE), roughness: 0.95 }),
      wall: "#3b2a44", ceiling: "#2a2030", shine: 0.06 });
    kit.music("arcade");
    kit.probe({ x: 0, y: 1.8, z: 0, intensity: 0.35 });

    kit.light({ type: "hemi", color: "#f0dcff", ground: "#3a2430", intensity: mobile ? 2.0 : 1.7 });
    kit.light({ type: "sun", color: "#ffe0c0", intensity: 0.8, x: -4, y: 12, z: 6, target: [0, 0, 0], shadow: true, shadowSize: 14 });

    kit.door({ to: "lounge", id: "arcade.west", x: -W / 2, z: 0, facing: Math.PI / 2, color: "#a78bfa" });
    kit.spawn({ x: -7, z: 0, facing: Math.PI / 2 });

    // ---- The shell: a chunky painted dado with a rounded cap rail, square ceiling lights with their light baked ----
    const DOOR_HALF = 1.5;
    for (const side of ["n", "s", "e", "w"]) {
      const len = side === "n" || side === "s" ? W : D;
      const parts = side === "w" ? [[-(len / 2 + DOOR_HALF) / 2, len / 2 - DOOR_HALF], [(len / 2 + DOOR_HALF) / 2, len / 2 - DOOR_HALF]] : [[0, len]];
      for (const [t, w] of parts) {
        kit.rbox({ ...wallAt(side, t, 0.07), w, d: 0.14, h: 1.0, r: 0.03, color: "#4a2f52", shadow: false });
        kit.rbox({ ...wallAt(side, t, 0.1), y: 0.98, w, d: 0.2, h: 0.08, r: 0.035, color: "#2a1c30", shadow: false });
        kit.rbox({ ...wallAt(side, t, 0.06), w, d: 0.14, h: 0.14, r: 0.03, color: "#22172a", shadow: false });   // skirting
      }
    }
    // ceiling lights: rounded square fittings with a soft panel; a few of them light the room (baked)
    {
      const fit = [];
      for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) {
        const x = i * 3.6 + 1, z = j * 3.4;
        if (Math.abs(x - FX) < 3.7 && Math.abs(z - FZ) < 3.7) continue;   // the dance floor has its own trough
        fit.push([x, z]);
      }
      const parts = [];
      for (const [x, z] of fit) {
        parts.push({ w: 0.62, h: 0.08, d: 0.62, x, z, y: H - 0.08, r: 0.03, color: "#1e1624" });
        parts.push({ w: 0.48, h: 0.02, d: 0.48, x, z, y: H - 0.095, r: 0.008, color: "#ffe2bf", glow: 0.9 });
      }
      kit.model({ x: 0, z: 0, parts });
      for (const [x, z] of fit) if ((Math.round(x) + Math.round(z)) % 2 === 0) kit.lamp({ x, y: H - 0.4, z, color: "#ffd2a0", intensity: 3.2, distance: 7.5 });
    }

    // ---- Three cabinet bays: a coloured wall panel, a chunky sign board over it and a runner rug ----
    const bay = (side, list, spacing, title, color, dark, mid = 0) => {
      const n = list.length, len = (n - 1) * spacing + 1.6;
      kit.rbox({ ...wallAt(side, mid, 0.18), y: 1.06, w: len, d: 0.08, h: 1.9, r: 0.04, color: dark, shadow: false });
      kit.rbox({ ...wallAt(side, mid, 0.2), y: 2.96, w: len, d: 0.12, h: 0.12, r: 0.04, color, shadow: false });
      marquee(kit, side, mid, title, color, 3.95, Math.min(7, len - 1));
      // runner rug in front of the cabinets, a darker border round it
      const r = wallAt(side, mid, 2.05), along = side === "n" || side === "s";
      kit.rug({ x: r.x, z: r.z, w: along ? len + 0.3 : 1.5, d: along ? 1.5 : len + 0.3, color: "#2a1c30" });
      kit.rug({ x: r.x, z: r.z, y: 0.003, w: along ? len : 1.2, d: along ? 1.2 : len, color: dark });
      list.forEach(([game, t, c], i) => {
        const p = wallAt(side, mid + (i - (n - 1) / 2) * spacing, 0.75);
        kit.cabinet({ game, title: t, color: c, x: p.x, z: p.z, facing: p.ry });
      });
      // two spot lamps aimed down at the cabinets (baked)
      for (const k of [-0.27, 0.27]) {
        const q = wallAt(side, mid + k * len, 2.4), aim = wallAt(side, mid + k * len, 0.6);
        kit.lamp({ x: q.x, y: H - 0.3, z: q.z, color: "#ffe0c0", intensity: 5, distance: 8, cone: { target: [aim.x, 1.2, aim.z], angle: 0.75, penumbra: 0.8 } });
      }
    };
    bay("n", PARTY, PARTY_GAP, "PARTY GAMES", "#e0559f", "#5a2c52", PARTY_AT);
    bay("s", SHOWS, 1.75, "GAME SHOWS", "#3fb3c4", "#24505c");
    bay("e", TABLE, 2.1, "CARDS & BOARDS", "#e8b23e", "#5c4822");

    // ---- West wall: the ARCADE name, the "how it works" poster and the Live now nook ----
    marquee(kit, "w", 6.3, "ACE ARCADE", "#8b7bff", 4.15, 4.4);
    poster(kit, wallAt("w", -6.2, 0.08), "HOW IT WORKS", ["Walk up to a cabinet and press E", "(tap Use on a phone).", "Everyone here gets a Join prompt", "and follows you into the game."]);
    // the Live now screen sits in a chunky frame; a sofa and a low table face it
    const lv = wallAt("w", 6.3, 0.05);
    kit.rbox({ x: lv.x, z: lv.z, ry: lv.ry, y: 1.0, w: 3.85, d: 0.1, h: 2.35, r: 0.05, color: "#22172a", shadow: false });
    liveScreen(kit, -W / 2 + 0.06, -6.3);
    kit.rug({ x: -8.4, z: -6.3, w: 3.6, d: 3.4, color: "#2a1a2e" });
    kit.rug({ x: -8.4, z: -6.3, y: 0.003, w: 3.3, d: 3.1, color: "#4a2a3e" });
    sofa(kit, { x: -6.9, z: -6.3, ry: -Math.PI / 2, len: 2.2, color: "#6a3358", cushions: 2, label: "Sit and watch" });
    lowTable(kit, { x: -8.4, z: -6.3, ry: Math.PI / 2, w: 1.1, d: 0.6, h: 0.4 });
    sconce(kit, { x: -W / 2 + 0.05, y: 2.4, z: -8.9, ry: Math.PI / 2 });
    sconce(kit, { x: -W / 2 + 0.05, y: 2.4, z: -3.7, ry: Math.PI / 2 });

    // ---- West wall, south of the door: two claw machines facing into the room.  South-west: the prize counter ----
    claw(kit, -10.2, 2.95, Math.PI / 2);
    claw(kit, -10.2, 4.5, Math.PI / 2);
    prizeCounter(kit, -8.9, 10.1, low);   // shelf ends at x -7.3: clear of the Spotlight cabinet and the bay panel

    // ---- The dance floor (one instanced batch of tiles) and the DJ booth ----
    const N = 6, S = 1.1;
    const tileGeo = kit.pk.rbox(S - 0.07, 0.05, S - 0.07, 0.02);
    const tileMat = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
    const tiles = new THREE.InstancedMesh(tileGeo, tileMat, N * N);
    tiles.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * N * 3), 3);
    {
      const M = new THREE.Matrix4();
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) tiles.setMatrixAt(i * N + j, M.makeTranslation(FX + (i - (N - 1) / 2) * S, 0.05, FZ + (j - (N - 1) / 2) * S));
    }
    tiles.userData.noShadow = true; tiles.raycast = () => {};
    kit.add(moving(tiles));
    const half = N * S / 2 + 0.12;
    kit.rbox({ x: FX, z: FZ, w: half * 2 + 0.1, d: half * 2 + 0.1, h: 0.06, r: 0.03, color: "#1a1220" });
    // a chunky brass rail round it with gaps on the west and east (walk in, DJ side)
    {
      const parts = [];
      for (const [x, z, w, d] of [[0, -half, half * 2, 0.08], [0, half, half * 2, 0.08],
        [-half, -half / 2 - 0.6, 0.08, half - 1.2], [-half, half / 2 + 0.6, 0.08, half - 1.2]]) parts.push({ x, z, y: 0.86, w, d, h: 0.08, r: 0.035, color: C.brass, matOpts: BRASS });
      for (const [x, z] of [[-1, -half], [1, -half], [-1, half], [1, half], [-1, -1.2], [-1, 1.2]]) parts.push({ shape: "cyl", x: x * half, z, r: 0.045, h: 0.9, sides: 12, color: C.brass, matOpts: BRASS });
      kit.model({ x: FX, z: FZ, parts });
    }
    // a light trough over the floor: a dark rounded frame with a strip that drifts through the colours
    for (const [x, z, w, d] of [[FX, FZ - half, half * 2, 0.2], [FX, FZ + half, half * 2, 0.2], [FX - half, FZ, 0.2, half * 2], [FX + half, FZ, 0.2, half * 2]]) {
      kit.rbox({ x, z, y: H - 0.32, w, d, h: 0.32, r: 0.05, color: "#22172a", shadow: false });
    }
    const troughMat = new THREE.MeshBasicMaterial({ color: "#e0559f", toneMapped: false });
    for (const [x, z, w, d] of [[FX, FZ - half + 0.11, half * 2 - 0.1, 0.03], [FX, FZ + half - 0.11, half * 2 - 0.1, 0.03], [FX - half + 0.11, FZ, 0.03, half * 2 - 0.1], [FX + half - 0.11, FZ, 0.03, half * 2 - 0.1]]) {
      moving(kit.box({ x, z, y: H - 0.33, w, d, h: 0.03, material: troughMat, shadow: false }));
    }
    const floorLight = kit.light({ type: "point", color: "#e0559f", intensity: 6, distance: 9, x: FX, y: 3.4, z: FZ, important: true, live: true });
    const dj = djBooth(kit, FX + half + 1.25, FZ);

    const palette = ["#e0559f", "#3fb3c4", "#e8b23e", "#8b7bff", "#52b06e", "#e8735f"].map(c => new THREE.Color(c));
    const tmp = new THREE.Color(), tmp2 = new THREE.Color();
    // Colours drift slowly from one to the next (about 3 s each) with a gentle brightness wave: no blinking or hard
    // switches, so nothing flashes (keep it that way: some people can't look at flashing lights).
    const mix = (out, x) => { const i = Math.floor(x), f = x - i, e = f * f * (3 - 2 * f); return out.copy(palette[i % palette.length]).lerp(palette[(i + 1) % palette.length], e); };
    let acc = 0;
    kit.onFrame((dt, t) => {
      acc += dt;
      if (acc > (low ? 0.1 : 0.04)) {                     // a slow drift: no need to repaint 36 tiles every frame
        acc = 0;
        const slow = t / 3;
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
          mix(tmp, slow + (i * 3 + j * 5) * 0.37).multiplyScalar(0.42 + 0.16 * Math.sin(t * 0.9 + (i + j) * 0.6));
          tiles.setColorAt(i * N + j, tmp);
        }
        tiles.instanceColor.needsUpdate = true;
        mix(tmp2, slow + 1.5);
        troughMat.color.copy(tmp2).multiplyScalar(0.85);
        if (floorLight) floorLight.color.copy(tmp2);
      }
      dj.tick(dt);
    });

    // ---- North-east: a snack bar.  South-east: armchairs ----
    snackBar(kit, low);
    kit.rug({ x: 8.9, z: 10.1, w: 3.4, d: 3.4, color: "#2e1d18" });
    kit.rug({ x: 8.9, z: 10.1, y: 0.003, w: 3.1, d: 3.1, color: "#5a3524" });
    roundTable(kit, { x: 9.3, z: 10.5, r: 0.42, h: 0.62 });
    kit.model({ x: 9.3, z: 10.5, y: 0.62, parts: [
      { shape: "cyl", r: 0.09, h: 0.03, sides: 14, color: C.brass, matOpts: BRASS },
      { shape: "cyl", r: 0.015, h: 0.22, y: 0.03, sides: 6, color: C.brass, matOpts: BRASS },
      { shape: "cyl", r: 0.13, rTop: 0.09, h: 0.16, y: 0.22, sides: 14, color: C.shade, glow: 0.85 },
    ] });
    kit.lamp({ x: 9.3, y: 1.0, z: 10.5, color: "#ffc98a", intensity: 2, distance: 4.5 });
    for (const [x, z, f] of [[7.9, 10.5, Math.PI / 2], [9.3, 9.0, 0]]) armchair(kit, { x, z, ry: f, color: "#8a4230" });
    floorLamp(kit, { x: 10.4, z: 12.2 });
    for (const [x, z] of [[10.3, 6.9], [-10.3, 7.6], [10.3, -6.9]]) plant(kit, { x, z, size: 1.25 });
  },
};

/** A sign board on a wall: a chunky rounded frame in the bay's colour, a dark inset and the words (no glow halo). */
function marquee(kit, side, t, text, color, y, w) {
  const b = wallAt(side, t, 0.04);
  kit.model({ x: b.x, z: b.z, ry: b.ry, y: y - 0.62, parts: [
    { w: w + 0.4, h: 1.24, d: 0.12, r: 0.06, color: shadeOf(color, 0.55) },
    { w: w + 0.16, h: 1.0, d: 0.06, y: 0.12, z: 0.06, r: 0.03, color: "#1c1420" },
    { w: w + 0.4, h: 0.1, d: 0.16, y: 1.2, r: 0.04, color },
    { w: w + 0.4, h: 0.1, d: 0.16, y: -0.04, r: 0.04, color },
  ] });
  kit.text({ text, ...wallAt(side, t, 0.15), y, w, h: 0.9, size: 140, color: "#fff1e2", px: 1024 });
}

/** A framed poster on a wall: a title and a few lines. */
function poster(kit, at, title, lines) {
  kit.rbox({ ...at, y: 1.36, w: 1.82, d: 0.08, h: 1.5, r: 0.035, color: C.woodDark, shadow: false });
  kit.canvas({ ...at, x: at.x + Math.sin(at.ry) * 0.05, z: at.z + Math.cos(at.ry) * 0.05, y: 2.11, w: 1.62, h: 1.32, px: 560, lit: true, draw(ctx, w, h) {
    ctx.fillStyle = "#efe2c8"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#6a2f55"; ctx.fillRect(0, 0, w, 140);
    ctx.fillStyle = "#fff1e2"; ctx.font = "700 64px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(title, w / 2, 72);
    ctx.fillStyle = "#3a2a2a"; ctx.font = "600 34px Rajdhani, sans-serif";
    lines.forEach((l, i) => ctx.fillText(l, w / 2, 200 + i * 56));
  } });
}

/** The DJ booth: a desk with two decks; using it changes the music (for you only). */
function djBooth(kit, x, z) {
  const { THREE } = kit;
  kit.model({ x, z, parts: [
    { w: 0.9, h: 0.98, d: 2.4, r: 0.06, color: "#4a2f52" },
    { w: 0.06, h: 0.98, d: 2.2, x: -0.46, r: 0.02, color: "#e0559f" },
    { w: 1.02, h: 0.07, d: 2.52, y: 0.98, r: 0.03, color: "#22172a" },
    ...[-0.6, 0.6].map(dz => ({ w: 0.62, h: 0.06, d: 0.62, y: 1.04, z: dz, r: 0.025, color: "#2e2434" })),
    { w: 0.4, h: 0.08, d: 0.36, y: 1.04, r: 0.02, color: "#3a2f40" },
    ...[-0.08, 0, 0.08].map(dz => ({ shape: "cyl", r: 0.022, h: 0.03, y: 1.12, z: dz, sides: 10, color: "#e8b23e" })),
  ], block: { w: 0.9, d: 2.4, h: 1.0 } });
  const decks = [-0.6, 0.6].map(dz => {
    const rec = moving(kit.model({ x, z: z + dz, y: 1.1, parts: [
      { shape: "cyl", r: 0.25, h: 0.02, sides: 28, color: "#141016" },
      { shape: "cyl", r: 0.08, h: 0.006, y: 0.02, sides: 18, color: "#e8b23e" },
      { w: 0.04, h: 0.01, d: 0.18, x: 0.15, y: 0.02, r: 0.004, color: "#6a5a70" },
    ] }));
    return rec;
  });
  for (const dz of [-1.75, 1.75]) speaker(kit, { x: x + 0.1, z: z + dz, ry: -Math.PI / 2, h: 1.7 });
  // what's playing: a little screen on the front of the desk
  let k = 0;
  const label = kit.canvas({ w: 0.8, h: 0.3, px: 400, x: x - 0.5, y: 0.62, z, ry: -Math.PI / 2, draw(ctx, w, h) {
    ctx.fillStyle = "#1c1420"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#f2a5cf"; ctx.font = "700 30px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("NOW PLAYING", w / 2, 40);
    ctx.fillStyle = "#fff"; ctx.font = "700 46px Rajdhani, sans-serif"; ctx.fillText(RECORDS[k][1], w / 2, 104);
  } });
  kit.use({ x: x - 1.1, z, r: 1.3, label: "Change the music", onUse: () => {
    k = (k + 1) % RECORDS.length;
    kit.music(RECORDS[k][0], true);
    label.redraw();
    kit.toast(`🎵 ${RECORDS[k][1]} (just for you)`);
  } });
  kit.onLeave(() => { if (k) { k = 0; label.redraw(); } });
  return { tick(dt) { for (const d of decks) d.rotation.y += dt * 3.5; } };
}

function snackBar(kit, low) {
  // counter parallel to the east wall in the north-east corner, a drinks fridge and a popcorn cart, stools in front
  const cx = 9.2, cz = -9.6;
  kit.model({ x: cx, z: cz, parts: [
    { w: 0.78, h: 0.12, d: 4.1, r: 0.03, color: "#22160f" },
    { w: 0.76, h: 0.95, d: 4.2, y: 0.08, r: 0.05, color: "#6a3a28" },
    { w: 0.08, h: 0.8, d: 4.22, x: -0.38, y: 0.14, r: 0.03, color: "#8a4a30" },
    { w: 0.95, h: 0.08, d: 4.4, y: 1.02, r: 0.035, color: "#c2ab80" },
  ], block: { w: 0.8, d: 4.3, h: 1.1 } });
  // fridge: a rounded cabinet with a softly lit glass front and rows of cans
  const fx = W / 2 - 0.45, fz = cz - 1.2;
  const parts = [
    { w: 0.82, h: 2.1, d: 1.22, r: 0.06, color: "#d9d2c6" },
    { w: 0.04, h: 1.7, d: 1.0, x: -0.41, y: 0.22, r: 0.015, color: "#dff0ff", glow: 0.42 },
    { w: 0.06, h: 0.4, d: 0.06, x: -0.45, y: 1.0, z: 0.42, r: 0.02, color: "#8a8f96", matOpts: BRASS },
  ];
  const cans = ["#d24a4d", "#3f86d4", "#e8b23e", "#52b06e", "#e8763a"], per = low ? 3 : 6;
  for (let r = 0; r < 4; r++) for (let i = 0; i < per; i++)
    parts.push({ shape: "cyl", x: -0.46, z: -0.42 + i * (0.84 / (per - 1)), y: 0.32 + r * 0.42, r: 0.05, h: 0.15, sides: 10, color: cans[(i + r) % 5] });
  kit.model({ x: fx, z: fz, parts, block: { w: 0.85, d: 1.25, h: 2.1 } });
  kit.lamp({ x: fx - 0.8, y: 1.3, z: fz, color: "#dff0ff", intensity: 1.4, distance: 3 });
  // popcorn cart on the counter
  kit.model({ x: cx, z: cz + 1.3, y: 1.1, parts: [
    { w: 0.52, h: 0.18, d: 0.52, r: 0.03, color: "#b8322e" },
    { w: 0.5, h: 0.4, d: 0.5, y: 0.18, r: 0.02, color: "#fff1d6", glow: 0.55 },
    { w: 0.6, h: 0.1, d: 0.6, y: 0.58, r: 0.04, color: "#b8322e" },
    { shape: "lathe", points: [[0.24, 0], [0.18, 0.12], [0.04, 0.18], [0, 0.18]], sides: 16, y: 0.68, color: "#e8b23e" },
  ] });
  // menu board on the wall
  kit.rbox({ x: W / 2 - 0.05, z: cz + 0.6, ry: -Math.PI / 2, y: 2.42, w: 2.16, h: 1.16, d: 0.08, r: 0.04, color: C.woodDark, shadow: false });
  kit.canvas({ w: 2.0, h: 1.0, px: 640, x: W / 2 - 0.1, y: 3.0, z: cz + 0.6, ry: -Math.PI / 2, lit: true, draw(ctx, w, h) {
    ctx.fillStyle = "#2a2420"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ffd9a8"; ctx.font = "700 56px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText("SNACKS", w / 2, 70);
    ctx.font = "600 34px Rajdhani, sans-serif"; ctx.fillStyle = "#efe6da"; ctx.textAlign = "left";
    [["Popcorn", "free"], ["Fizzy drinks", "free"], ["Nachos", "free"], ["Bragging rights", "priceless"]].forEach(([a, b], i) => {
      ctx.fillText(a, 50, 130 + i * 44); ctx.textAlign = "right"; ctx.fillText(b, w - 50, 130 + i * 44); ctx.textAlign = "left";
    });
  } });
  // a pendant over the counter
  kit.model({ x: cx - 0.1, z: cz, y: 2.7, parts: [
    { w: 0.02, h: H - 2.7, d: 0.02, y: 0.18, r: 0.005, color: C.iron },
    { w: 0.34, h: 0.2, d: 3.2, r: 0.06, color: "#6a3a28" },
    { w: 0.26, h: 0.02, d: 3.0, y: -0.005, r: 0.008, color: C.bulb, glow: 0.9 },
  ] });
  kit.lamp({ x: cx - 0.1, y: 2.5, z: cz, color: "#ffc98a", intensity: 5, distance: 6 });
  for (let i = 0; i < 4; i++) {
    const z = cz - 1.5 + i * 1.0;
    stool(kit, { x: cx - 0.85, z, h: 0.79, color: "#8a3a4a" });
    kit.seat({ x: cx - 0.85, z, h: 0.79, facing: Math.PI / 2, label: "Sit at the snack bar" });
  }
}

function prizeCounter(kit, x, z, low) {
  // a counter with a lit glass front and plushies on a shelf unit behind it
  kit.model({ x, z, parts: [
    { w: 3.6, h: 0.1, d: 0.78, r: 0.03, color: "#22160f" },
    { w: 3.6, h: 0.86, d: 0.8, y: 0.08, r: 0.05, color: "#6a3a28" },
    { w: 3.3, h: 0.6, d: 0.04, y: 0.22, z: -0.41, r: 0.015, color: "#fff0d6", glow: 0.45 },
    { w: 3.75, h: 0.07, d: 0.92, y: 0.93, r: 0.03, color: C.brass, matOpts: BRASS },
  ], block: { w: 3.6, d: 0.8, h: 1.0 } });
  const sz = D / 2 - 0.3;
  const shelf = [{ w: 3.2, h: 2.4, d: 0.5, r: 0.05, color: "#4a2a1c" }, { w: 3.0, h: 2.1, d: 0.06, y: 0.15, z: -0.19, r: 0.02, color: "#e0559f" }];
  for (const y of [0.76, 1.41, 2.06]) shelf.push({ w: 3.06, h: 0.06, d: 0.4, y, z: -0.04, r: 0.02, color: "#6a3a28" });
  kit.model({ x, z: sz, parts: shelf, block: { w: 3.2, d: 0.5, h: 2.4 } });
  // plush teddies sitting on the shelves, facing the room: one merged mesh per colour
  const cols = ["#ff7ab8", "#4fd0e0", "#ffcc4a", "#52c97a", "#b69cff", "#ff7a6b"];
  const fur = cols.map(c => kit.mat(c, { roughness: 0.95, flat: false }));
  const pale = cols.map(c => kit.mat("#" + new kit.THREE.Color(c).lerp(new kit.THREE.Color("#fff4e6"), 0.6).getHexString(), { roughness: 0.95, flat: false }));
  const button = kit.mat("#1a1214", { roughness: 0.6, flat: false });
  const b = kit.merged(), group = new kit.THREE.Group();
  for (const [k, y] of [[0, 0.82], [1, 1.47], [2, 2.12]]) for (let i = 0; i < (low ? 4 : 7); i++) {
    const px = x - 1.35 + i * (2.7 / ((low ? 4 : 7) - 1)), pz = D / 2 - 0.62, f = -1;   // f: towards the room (-z)
    const c = (i + k * 2) % 6, m = fur[c], lt = pale[c];
    teddy(b, m, lt, button, px, y, pz, f);
  }
  b.done(group);
  kit.add(group);
  kit.rbox({ x, z: D / 2 - 0.06, y: 2.48, w: 2.3, d: 0.1, h: 0.62, r: 0.04, color: "#5c4822", shadow: false });
  kit.text({ text: "PRIZES", size: 120, w: 2.0, h: 0.5, color: "#fff1e2", x, y: 2.79, z: D / 2 - 0.12, ry: Math.PI });
  kit.lamp({ x, y: 3.4, z: z + 0.6, color: "#ffc98a", intensity: 4, distance: 6, cone: { target: [x, 1.2, D / 2 - 0.4], angle: 0.8, penumbra: 0.8 } });
  kit.use({ x, z: z - 1.1, r: 1.4, label: "Look at the prizes", onUse: () => kit.toast("🎟️ Win a game, pick a plushie. They're imaginary, but so is the money in the casino.") });
}

/** A plush teddy sitting down, about 0.45 m tall, its face towards f (+1: +z, -1: -z), made of round parts. */
function teddy(b, m, light, dark, x, y, z, f) {
  b.ball(m, 0.13, x, y + 0.14, z);                                   // body
  b.ball(light, 0.085, x, y + 0.13, z + f * 0.065);                  // tummy
  b.ball(m, 0.1, x, y + 0.32, z + f * 0.01);                         // head
  for (const s of [-1, 1]) {
    b.ball(m, 0.04, x + s * 0.075, y + 0.405, z);                    // ears
    b.ball(light, 0.022, x + s * 0.075, y + 0.405, z + f * 0.025);
    b.ball(m, 0.045, x + s * 0.125, y + 0.17, z + f * 0.04);         // arms
    b.ball(m, 0.05, x + s * 0.07, y + 0.045, z + f * 0.1);           // feet
    b.ball(light, 0.03, x + s * 0.07, y + 0.045, z + f * 0.14);      // paws
    b.ball(dark, 0.014, x + s * 0.036, y + 0.345, z + f * 0.093);    // eyes
  }
  b.ball(light, 0.042, x, y + 0.3, z + f * 0.09);                    // muzzle
  b.ball(dark, 0.016, x, y + 0.315, z + f * 0.13);                   // nose
}

// ---- Live now: watch any ACE game without taking a seat (server.py /api/live, spectators see no hidden cards) ----------
function liveScreen(kit, x, z) {
  const Live = window.AceLive;
  let games = [], status = "", timer = 0;
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const who = g => g.players.slice(0, 3).join(", ") + (g.players.length > 3 ? ` +${g.players.length - 3}` : "") + (g.bots ? ` + ${g.bots} bot${g.bots > 1 ? "s" : ""}` : "");
  kit.box({ x: x + 0.04, z, y: 1.1, w: 0.08, d: 3.5, h: 2.1, color: "#0b0a12" });
  // fps 0.2: it's a live board (the map export marks it as a screen); the list itself changes when load() redraws it
  const scr = kit.canvas({ w: 3.3, h: 1.9, px: 900, fps: 0.2, x: x + 0.09, y: 2.15, z, ry: Math.PI / 2, draw(ctx, W, H) {
    ctx.fillStyle = "#0d0b18"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ff4655"; ctx.beginPath(); ctx.arc(54, 62, 16, 0, Math.PI * 2); ctx.fill();
    ctx.font = "700 84px Rajdhani, sans-serif"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
    ctx.fillText("LIVE NOW", 84, 64);
    ctx.font = "600 34px Rajdhani, sans-serif"; ctx.fillStyle = "#a78bfa"; ctx.textAlign = "right";
    ctx.fillText("Press E here to watch", W - 30, 66); ctx.textAlign = "left";
    const list = games.filter(g => g.inGame).slice(0, 4);
    if (!list.length) {
      ctx.font = "600 46px Rajdhani, sans-serif"; ctx.fillStyle = "#c9c6d9"; ctx.textAlign = "center";
      const say = status ? [status] : ["No games on right now.", "Start one at a cabinet!"];
      say.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + 10 + (i - (say.length - 1) / 2) * 60, W - 80));
      ctx.textAlign = "left";
      return;
    }
    list.forEach((g, i) => {
      const y = 160 + i * 94;
      ctx.fillStyle = i % 2 ? "rgba(255,255,255,.03)" : "rgba(167,139,250,.08)"; ctx.fillRect(24, y - 42, W - 48, 86);
      ctx.font = "700 50px Rajdhani, sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(g.title.replace(/^(ACE|Ace) /, ""), 44, y - 10);
      ctx.font = "500 32px Rajdhani, sans-serif"; ctx.fillStyle = "#b8bccb"; ctx.fillText(who(g).slice(0, 44), 44, y + 26);
      ctx.textAlign = "right"; ctx.font = "700 36px Rajdhani, sans-serif"; ctx.fillStyle = "#ffd43b";
      ctx.fillText((g.discord ? "DISCORD · " : "") + (g.watchers ? `👀 ${g.watchers}` : "LIVE"), W - 44, y);
      ctx.textAlign = "left";
    });
  } });
  async function load() {
    if (!Live) { status = "The games server isn't reachable from here."; scr.redraw(); return; }
    try {
      const r = await fetch(Live.SERVER + "/api/live", { cache: "no-store" });
      games = r.ok ? ((await r.json()).games || []).filter(g => /^[a-z]+$/.test(g.game) && /^[A-Z]{4}$/.test(g.room)) : [];
      status = "";
    } catch { games = []; status = "The games server is offline right now."; }
    scr.redraw();
  }
  kit.onEnter(() => { load(); clearInterval(timer); timer = setInterval(load, 10000); });
  kit.onLeave(() => clearInterval(timer));
  kit.use({ x: x + 1.5, z, r: 1.6, label: "Watch a live game", onUse: async () => {
    await load();
    const list = games.filter(g => g.inGame);
    const panel = kit.panel({ title: "Watch a live game", html: list.length
      ? `<p class="muted">You watch without a seat. Nobody's hidden cards, answers or bomb manual are shown.</p><div class="watch-list">` +
        list.map(g => `<div class="watch-row" style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.08)">` +
          `<span style="flex:1;min-width:0"><b>${esc(g.title)}</b><br><small class="muted">${esc(who(g))}${g.discord ? " · in Discord" : ""}${g.watchers ? ` · 👀 ${g.watchers} watching` : ""}</small></span>` +
          `<button type="button" class="btn primary" data-game="${esc(g.game)}" data-room="${esc(g.room)}">Watch</button></div>`).join("") + `</div>`
      : `<p>${esc(status || "No games on right now. Start one at a cabinet and others can watch it here.")}</p>` });
    panel.el.addEventListener("click", e => {
      const b = e.target.closest("button[data-room]");
      if (!b) return;
      panel.close();
      kit.watch(b.dataset.game, b.dataset.room);
    });
  } });
}

function carpet(THREE) {
  // a calm arcade carpet: deep plum with a faint square weave and a small star in a few soft colours, low contrast
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#2c2036"; g.fillRect(0, 0, 256, 256);
  g.fillStyle = "#30243b"; g.fillRect(8, 8, 112, 112); g.fillRect(136, 136, 112, 112);
  const cols = ["#4a2c4c", "#2c4250", "#4a4030", "#383060"];
  [[64, 64], [192, 192], [192, 64], [64, 192]].forEach(([x, y], i) => {
    g.fillStyle = cols[i]; g.beginPath();
    for (let k = 0; k < 8; k++) { const r = k % 2 ? 5 : 12, a = k * Math.PI / 4; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    g.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(7, 8);
  t.anisotropy = 8;
  return t;
}

function claw(kit, x, z, ry = 0) {
  const { THREE } = kit;
  const fx = Math.sin(ry), fz = Math.cos(ry);      // the front (the prize chute and the sign) faces this way
  kit.model({ x, z, ry, parts: [
    { w: 1.4, h: 0.9, d: 1.4, r: 0.06, color: "#c9447a" },
    { w: 1.44, h: 0.08, d: 1.44, y: 0.88, r: 0.03, color: "#2a1c30" },
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz => ({ w: 0.08, h: 1.3, d: 0.08, x: sx * 0.66, z: sz * 0.66, y: 0.9, r: 0.03, color: "#2a1c30" }))),
    { w: 1.44, h: 0.4, d: 1.44, y: 2.18, r: 0.06, color: "#c9447a" },
    { w: 1.1, h: 0.28, d: 0.04, y: 2.24, z: 0.72, r: 0.015, color: "#1c1420" },
    { w: 0.3, h: 0.08, d: 0.3, x: 0.38, y: 0.9, z: 0.5, r: 0.03, color: "#2a1c30" },
  ], block: { w: 1.4, d: 1.4, h: 2.6 } });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.28, 1.3), new THREE.MeshStandardMaterial({ color: "#cfe6f5", transparent: true, opacity: 0.14, roughness: 0.2, depthWrite: false }));
  glass.position.set(x, 1.54, z); glass.userData.noShadow = true; kit.add(glass);
  kit.text({ text: "CLAW", size: 90, w: 1.0, h: 0.26, color: "#fff1e2", x: x + fx * 0.75, y: 2.38, z: z + fz * 0.75, ry });
  const cols = ["#ffcc4a", "#4fc0d0", "#52b06e", "#ff7a6b", "#a78bfa"];
  const toys = [];
  for (let i = 0; i < 9; i++) toys.push({ shape: "ball", x: -0.4 + (i % 3) * 0.4, z: -0.4 + Math.floor(i / 3) * 0.4, y: 1.08, r: 0.16, sides: 10, color: cols[i % 5] });
  kit.model({ x, z, parts: toys });
  const head = moving(kit.model({ x, z, y: 1.62, parts: [
    { shape: "cyl", r: 0.015, h: 0.5, y: 0.1, sides: 6, color: "#c8c8c8" },
    { shape: "cyl", r: 0.09, rTop: 0.05, h: 0.12, sides: 10, color: "#c8c8c8" },
    ...[0, 2.1, 4.2].map(a => ({ w: 0.025, h: 0.12, d: 0.025, x: Math.cos(a) * 0.07, z: Math.sin(a) * 0.07, y: -0.1, r: 0.008, color: "#c8c8c8" })),
  ] }));
  kit.onFrame((dt, t) => {
    head.position.x = x + Math.sin(t * 0.7 + x) * 0.35;
    head.position.z = z + Math.cos(t * 0.5 + x) * 0.35;
  });
  kit.use({ x: x + fx * 1.2, z: z + fz * 1.2, r: 1.0, label: "Try the claw", onUse: () => kit.toast(Math.random() < 0.15 ? "🧸 You won a plush Poro! (it's imaginary)" : "The claw slips. Classic.") });
}
