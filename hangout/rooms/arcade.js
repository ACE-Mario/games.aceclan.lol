// The Arcade: a cabinet for every ACE party game. Walk up to one and press E (or tap Use) to start that game for
// everyone; the others get a "Join" prompt and follow you in.
//
// Dec 9 rebuild (warm clubhouse look, the arcade allowed to stay a bit louder): three cabinet bays with their own
// colour, each with a lit marquee on the wall and a runner rug in front (party games north, game shows south, cards and
// board games east). By the door: the "Live now" nook with a sofa to watch games from, the claw machines and the prize
// counter. In the middle the dance floor with a DJ booth (its decks really change the music, just for you), a snack
// bar in the north-east corner and a quiet corner with armchairs in the south-east. Signs are all on walls or screens.
// Lights: one hemi, the sun and four point lights at most (phones keep all four), the rest is glow strips.
const PARTY = [
  ["sketch", "Sketch & Guess", "#e5484d"], ["relay", "Relay", "#12a594"], ["town", "Town of ACE", "#ffc53d"], ["case", "Case Files", "#e0b64a"],
  ["bomb", "Bomb Squad", "#f2c232"], ["whoami", "Who Am I?", "#f783ac"], ["agents", "Ace Agents", "#ff4655"], ["kaboom", "Kaboom", "#ff7a1f"], ["dub", "Dub Off", "#c084fc"],
];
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
const WOOD = "#2c1c14", BRASS = "#b8893f";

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

    kit.light({ type: "hemi", color: "#f0dcff", ground: "#3a2430", intensity: mobile ? 2.2 : 1.9 });
    kit.light({ type: "sun", color: "#ffe0c0", intensity: 0.85, x: -4, y: 12, z: 6, target: [0, 0, 0], shadow: true, shadowSize: 14 });
    kit.light({ type: "point", color: "#ffc98a", intensity: 7, distance: 8, x: 8.8, y: 3.6, z: -9.6 });     // snack bar
    kit.light({ type: "point", color: "#ffc98a", intensity: 6, distance: 8, x: -8.2, y: 3.6, z: 8.6 });     // prize counter
    kit.light({ type: "point", color: "#ffb37a", intensity: 5, distance: 8, x: 8.8, y: 3.4, z: 9.6 });      // armchairs

    kit.door({ to: "lounge", id: "arcade.west", x: -W / 2, z: 0, facing: Math.PI / 2, color: "#a78bfa" });
    kit.spawn({ x: -7, z: 0, facing: Math.PI / 2 });

    // ---- The shell: a dark wood dado with a brass rail, soft cove light under the ceiling, downlights ----
    const DOOR_HALF = 1.5;
    for (const side of ["n", "s", "e", "w"]) {
      const len = side === "n" || side === "s" ? W : D;
      const parts = side === "w" ? [[-(len / 2 + DOOR_HALF) / 2, len / 2 - DOOR_HALF], [(len / 2 + DOOR_HALF) / 2, len / 2 - DOOR_HALF]] : [[0, len]];
      for (const [t, w] of parts) {
        kit.box({ ...wallAt(side, t, 0.05), w, d: 0.1, h: 1.0, color: WOOD, shadow: false });
        kit.box({ ...wallAt(side, t, 0.08), y: 1.0, w, d: 0.12, h: 0.05, color: BRASS, shadow: false, matOpts: { metalness: 0.4, roughness: 0.5 } });
      }
      // a cove under the ceiling: a dark lip with a warm glow line above it (lights the ceiling, no blinking)
      kit.box({ ...wallAt(side, 0, 0.2), y: H - 0.55, w: len - 0.4, d: 0.4, h: 0.08, color: "#1a1220", shadow: false });
      kit.box({ ...wallAt(side, 0, 0.06), y: H - 0.47, w: len - 0.4, d: 0.04, h: 0.04, material: kit.glow("#ffb070", 0.9), shadow: false });
    }
    // downlights: one instanced batch of warm discs in the ceiling
    {
      const pts = [];
      for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) if (!(Math.abs(i * 3.6 - 1) < 3.6 && Math.abs(j * 3.4) < 3.5)) pts.push([i * 3.6 + 1, j * 3.4]);
      const im = new THREE.InstancedMesh(new THREE.CircleGeometry(0.17, 16), kit.glow("#ffd9a8", 0.95), pts.length);
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)), S1 = new THREE.Vector3(1, 1, 1);
      pts.forEach(([x, z], k) => im.setMatrixAt(k, M.compose(new THREE.Vector3(x, H - 0.01, z), Q, S1)));
      im.userData.noShadow = true; im.raycast = () => {};
      kit.add(im);
    }

    // ---- Three cabinet bays: a coloured wall panel, a lit marquee on the wall and a runner rug ----
    const bay = (side, list, spacing, title, color, dark) => {
      const n = list.length, len = (n - 1) * spacing + 1.6;
      kit.box({ ...wallAt(side, 0, 0.11), y: 1.05, w: len, d: 0.02, h: 1.75, color: dark, shadow: false });
      kit.box({ ...wallAt(side, 0, 0.13), y: 2.8, w: len, d: 0.03, h: 0.035, material: kit.glow(color, 1.1), shadow: false });
      marquee(kit, side, 0, title, color, 3.75, Math.min(7, len - 1));
      // runner rug in front of the cabinets, a darker border round it
      const r = wallAt(side, 0, 2.05), along = side === "n" || side === "s";
      kit.rug({ x: r.x, z: r.z, w: along ? len + 0.3 : 1.5, d: along ? 1.5 : len + 0.3, color: "#2a1c30" });
      kit.rug({ x: r.x, z: r.z, y: 0.003, w: along ? len : 1.2, d: along ? 1.2 : len, color: dark });
      list.forEach(([game, t, c], i) => {
        const p = wallAt(side, (i - (n - 1) / 2) * spacing, 0.75);
        kit.cabinet({ game, title: t, color: c, x: p.x, z: p.z, facing: p.ry });
      });
    };
    bay("n", PARTY, 1.75, "PARTY GAMES", "#ff5fc8", "#5a2c52");
    bay("s", SHOWS, 1.75, "GAME SHOWS", "#4fd0e0", "#24505c");
    bay("e", TABLE, 2.1, "CARDS & BOARDS", "#ffcc4a", "#5c4822");

    // ---- West wall: the ARCADE name, the "how it works" poster and the Live now nook ----
    marquee(kit, "w", 6.3, "ACE ARCADE", "#b69cff", 4.05, 4.4);
    poster(kit, wallAt("w", -6.2, 0.08), "HOW IT WORKS", ["Walk up to a cabinet and press E", "(tap Use on a phone).", "Everyone here gets a Join prompt", "and follows you into the game."]);
    // the Live now screen sits in a wood frame; a sofa and a low table face it
    const lv = wallAt("w", 6.3, 0.03);
    kit.box({ x: lv.x, z: lv.z, ry: lv.ry, y: 1.05, w: 3.75, d: 0.06, h: 2.25, color: "#1b1310", shadow: false });
    liveScreen(kit, -W / 2 + 0.06, -6.3);
    kit.rug({ x: -8.4, z: -6.3, w: 3.6, d: 3.4, color: "#2a1a2e" });
    kit.rug({ x: -8.4, z: -6.3, y: 0.003, w: 3.3, d: 3.1, color: "#4a2a3e" });
    kit.prop("loungeSofa", { x: -6.9, z: -6.3, ry: -Math.PI / 2, scale: 2.2, colors: { carpet: "#5b2a4a", wood: "#22160f" }, block: { w: 0.9, d: 2.0, h: 0.45 } });
    for (const dz of [-0.55, 0.55]) kit.seat({ x: -6.95, z: -6.3 + dz, h: 0.42, facing: -Math.PI / 2, label: "Sit and watch" });
    kit.prop("tableCoffee", { x: -8.4, z: -6.3, ry: Math.PI / 2, scale: 1.8, colors: { wood: "#3a2418" }, block: { w: 0.6, d: 1.1, h: 0.4 } });

    // ---- North-west: two claw machines.  South-west: the prize counter ----
    claw(kit, -9.9, -10.3);
    claw(kit, -8.3, -10.3);
    prizeCounter(kit, -8.9, 10.1, low);   // shelf ends at x -7.3: clear of the Spotlight cabinet and the bay panel

    // ---- The dance floor (one instanced batch of tiles) and the DJ booth ----
    const N = 6, S = 1.1, FX = 0.4, FZ = 0;
    const tileGeo = new THREE.BoxGeometry(S - 0.06, 0.05, S - 0.06);
    const tileMat = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
    const tiles = new THREE.InstancedMesh(tileGeo, tileMat, N * N);
    tiles.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * N * 3), 3);
    {
      const M = new THREE.Matrix4();
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) tiles.setMatrixAt(i * N + j, M.makeTranslation(FX + (i - (N - 1) / 2) * S, 0.03, FZ + (j - (N - 1) / 2) * S));
    }
    tiles.userData.noShadow = true; tiles.raycast = () => {};
    kit.add(tiles);
    const half = N * S / 2 + 0.12;
    kit.box({ x: FX, z: FZ, w: half * 2, d: half * 2, h: 0.025, color: "#120d16" });
    // a low brass rail round it with gaps on the west and east (walk in, DJ side)
    for (const [x, z, w, d] of [[FX, FZ - half, half * 2, 0.06], [FX, FZ + half, half * 2, 0.06],
      [FX - half, FZ - half / 2 - 0.6, 0.06, half - 1.2], [FX - half, FZ + half / 2 + 0.6, 0.06, half - 1.2]]) {
      kit.box({ x, z, y: 0.9, w, d, h: 0.05, color: BRASS, shadow: false, matOpts: { metalness: 0.4, roughness: 0.5 } });
    }
    for (const [x, z] of [[-1, -half], [1, -half], [-1, half], [1, half], [-1, -1.2], [-1, 1.2]]) kit.cyl({ x: FX + x * half, z: FZ + z, r: 0.035, h: 0.9, sides: 8, color: BRASS, shadow: false });
    // a light trough over the floor instead of a hanging ball
    for (const [x, z, w, d] of [[FX, FZ - half, half * 2, 0.12], [FX, FZ + half, half * 2, 0.12], [FX - half, FZ, 0.12, half * 2], [FX + half, FZ, 0.12, half * 2]]) {
      kit.box({ x, z, y: H - 0.3, w, d, h: 0.3, color: "#1a1220", shadow: false });
    }
    const trough = [];
    for (const [x, z, w, d] of [[FX, FZ - half + 0.07, half * 2 - 0.1, 0.02], [FX, FZ + half - 0.07, half * 2 - 0.1, 0.02], [FX - half + 0.07, FZ, 0.02, half * 2 - 0.1], [FX + half - 0.07, FZ, 0.02, half * 2 - 0.1]]) {
      const m = new THREE.MeshBasicMaterial({ color: "#ff5fc8", toneMapped: false });
      kit.box({ x, z, y: H - 0.29, w, d, h: 0.02, material: m, shadow: false });
      trough.push(m);
    }
    const floorLight = kit.light({ type: "point", color: "#ff5fc8", intensity: 7, distance: 9, x: FX, y: 3.4, z: FZ, important: true });
    const dj = djBooth(kit, FX + half + 1.25, FZ);

    const palette = ["#ff5fc8", "#4fd0e0", "#ffcc4a", "#b69cff", "#52c97a", "#ff7a6b"].map(c => new THREE.Color(c));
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
          mix(tmp, slow + (i * 3 + j * 5) * 0.37).multiplyScalar(0.45 + 0.2 * Math.sin(t * 0.9 + (i + j) * 0.6));
          tiles.setColorAt(i * N + j, tmp);
        }
        tiles.instanceColor.needsUpdate = true;
        mix(tmp2, slow + 1.5);
        for (const m of trough) m.color.copy(tmp2).multiplyScalar(0.9);
        if (floorLight) floorLight.color.copy(tmp2);
      }
      dj.tick(dt);
    });

    // ---- North-east: a snack bar.  South-east: armchairs ----
    snackBar(kit, low);
    kit.rug({ x: 8.9, z: 10.1, w: 3.4, d: 3.4, color: "#2e1d18" });
    kit.rug({ x: 8.9, z: 10.1, y: 0.003, w: 3.1, d: 3.1, color: "#5a3524" });
    kit.prop("tableRound", { x: 9.3, z: 10.5, scale: 1.6, colors: { wood: "#3a2418" }, block: { w: 0.8, d: 0.8, h: 0.75 } });
    kit.prop("lampSquareTable", { x: 9.3, z: 10.5, y: 0.82, scale: 1.6 });
    for (const [x, z, f] of [[7.9, 10.5, Math.PI / 2], [9.3, 9.0, 0]]) {
      kit.prop("loungeChairRelax", { x, z, ry: f, scale: 2.3, colors: { carpet: "#7a3a2e", wood: "#22160f" }, block: { w: 1.0, d: 1.0, h: 0.5 } });
      kit.seat({ x: x + Math.sin(f) * 0.05, z: z + Math.cos(f) * 0.05, h: 0.4, facing: f, label: "Sit down" });
    }
    kit.prop("lampRoundFloor", { x: 10.4, z: 12.2, scale: 2.2 });
    for (const [x, z] of [[10.3, 6.9], [-10.3, 7.6], [10.3, -6.9]]) kit.prop("pottedPlant", { x, z, ry: x + z, scale: 3.2, block: { w: 0.7, d: 0.7, h: 2 } });
  },
};

/** A lit marquee on a wall: a dark board with glowing top and bottom edges and the words in neon (no light of its own). */
function marquee(kit, side, t, text, color, y, w) {
  const b = wallAt(side, t, 0.06);
  kit.box({ ...b, y: y - 0.58, w: w + 0.3, d: 0.1, h: 1.16, color: "#140f18", shadow: false });
  for (const dy of [0.55, -0.58]) kit.box({ ...wallAt(side, t, 0.12), y: y + dy, w: w + 0.3, d: 0.02, h: 0.035, material: kit.glow(color, 1.05), shadow: false });
  kit.text({ text, ...wallAt(side, t, 0.115), y, w, h: 0.95, size: 140, color: "#fff4ea", glow: color, px: 1024 });
}

/** A framed poster on a wall: a title and a few lines. */
function poster(kit, at, title, lines) {
  kit.box({ ...at, y: 1.35, w: 1.8, d: 0.05, h: 1.5, color: "#3a2418", shadow: false });
  kit.canvas({ ...at, x: at.x + Math.sin(at.ry) * 0.03, z: at.z + Math.cos(at.ry) * 0.03, y: 2.1, w: 1.62, h: 1.32, px: 560, lit: true, draw(ctx, w, h) {
    ctx.fillStyle = "#efe2c8"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#7a3a5e"; ctx.lineWidth = 6; ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = "#4a1f3a"; ctx.font = "700 64px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(title, w / 2, 90);
    ctx.fillStyle = "#3a2a2a"; ctx.font = "600 34px Rajdhani, sans-serif";
    lines.forEach((l, i) => ctx.fillText(l, w / 2, 180 + i * 56));
  } });
}

/** The DJ booth: a desk with two decks; using it changes the music (for you only). */
function djBooth(kit, x, z) {
  const { THREE } = kit;
  kit.box({ x, z, w: 0.9, d: 2.4, h: 1.0, color: "#3a2a40", solid: true });
  kit.box({ x: x - 0.46, z, y: 0.12, w: 0.02, d: 2.2, h: 0.04, material: kit.glow("#ff5fc8", 1), shadow: false });
  kit.box({ x, z, y: 1.0, w: 1.0, d: 2.5, h: 0.05, color: "#2a2030" });
  const decks = [-0.6, 0.6].map(dz => {
    kit.box({ x, z: z + dz, y: 1.05, w: 0.6, d: 0.6, h: 0.05, color: "#141018" });
    const rec = kit.cyl({ x, z: z + dz, y: 1.1, r: 0.24, h: 0.015, sides: 28, color: "#0c0a0e" });
    kit.cyl({ x, z: z + dz, y: 1.115, r: 0.07, h: 0.004, sides: 16, color: "#ffcc4a" });
    return rec;
  });
  kit.box({ x, z, y: 1.05, w: 0.4, d: 0.36, h: 0.06, color: "#26202c" });
  for (const dz of [-1.7, 1.7]) kit.prop("speaker", { x: x + 0.1, z: z + dz, ry: -Math.PI / 2, scale: 2.4, colors: { wood: "#1d1630" }, block: { w: 0.7, d: 0.7, h: 1.8 } });
  // what's playing: a little screen on the front of the desk
  let k = 0;
  const label = kit.canvas({ w: 0.8, h: 0.3, px: 400, x: x - 0.47, y: 0.62, z, ry: -Math.PI / 2, draw(ctx, w, h) {
    ctx.fillStyle = "#120d16"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ff9fe0"; ctx.font = "700 30px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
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
  // counter parallel to the east wall in the north-east corner, a back shelf and a drinks fridge, stools in front
  const cx = 9.2, cz = -9.6;
  kit.box({ x: cx, z: cz, w: 0.75, d: 4.2, h: 1.05, color: "#3a2418", solid: true });
  kit.box({ x: cx, z: cz, y: 1.05, w: 0.9, d: 4.35, h: 0.06, color: "#6a4228" });
  kit.box({ x: cx - 0.39, z: cz, y: 0.08, w: 0.02, d: 4.1, h: 0.04, material: kit.glow("#ffb070", 0.9), shadow: false });
  // fridge: a glowing glass front with rows of cans
  kit.box({ x: W / 2 - 0.45, z: cz - 1.2, w: 0.8, d: 1.2, h: 2.1, color: "#1d1820", solid: true });
  kit.box({ x: W / 2 - 0.86, z: cz - 1.2, y: 0.2, w: 0.02, d: 1.0, h: 1.75, material: kit.glow("#cfe8ff", 0.55), shadow: false });
  const cans = ["#e5484d", "#4fa3ff", "#ffcc4a", "#52c97a", "#ff7a1f"];
  for (let r = 0; r < 4; r++) for (let i = 0; i < (low ? 3 : 6); i++)
    kit.cyl({ x: W / 2 - 0.9, z: cz - 1.62 + i * (0.84 / ((low ? 3 : 6) - 1)), y: 0.35 + r * 0.42, r: 0.045, h: 0.14, sides: 8, color: cans[(i + r) % 5], shadow: false });
  // popcorn cart on the counter
  kit.box({ x: cx, z: cz + 1.3, y: 1.11, w: 0.5, d: 0.5, h: 0.6, color: "#b8322e" });
  kit.box({ x: cx, z: cz + 1.3, y: 1.71, w: 0.56, d: 0.56, h: 0.08, color: "#e0b64a" });
  kit.box({ x: cx - 0.26, z: cz + 1.3, y: 1.25, w: 0.01, d: 0.4, h: 0.35, material: kit.glow("#ffe6a8", 0.8), shadow: false });
  // menu board on the wall
  kit.canvas({ w: 2.0, h: 1.0, px: 640, x: W / 2 - 0.06, y: 3.0, z: cz + 0.6, ry: -Math.PI / 2, lit: true, draw(ctx, w, h) {
    ctx.fillStyle = "#1e1a16"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#8a6a3a"; ctx.lineWidth = 10; ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.fillStyle = "#ffd9a8"; ctx.font = "700 56px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText("SNACKS", w / 2, 70);
    ctx.font = "600 34px Rajdhani, sans-serif"; ctx.fillStyle = "#efe6da"; ctx.textAlign = "left";
    [["Popcorn", "free"], ["Fizzy drinks", "free"], ["Nachos", "free"], ["Bragging rights", "priceless"]].forEach(([a, b], i) => {
      ctx.fillText(a, 50, 130 + i * 44); ctx.textAlign = "right"; ctx.fillText(b, w - 50, 130 + i * 44); ctx.textAlign = "left";
    });
  } });
  for (let i = 0; i < 4; i++) {
    const z = cz - 1.5 + i * 1.0;
    kit.cyl({ x: cx - 0.85, z, r: 0.03, h: 0.72, sides: 8, color: "#2a2a2a" });
    kit.cyl({ x: cx - 0.85, z, y: 0.72, r: 0.2, h: 0.07, sides: 16, color: "#6a2a3a" });
    kit.seat({ x: cx - 0.85, z, h: 0.79, facing: Math.PI / 2, label: "Sit at the snack bar" });
  }
}

function prizeCounter(kit, x, z, low) {
  // a glass-topped counter with plushies on a shelf behind it
  kit.box({ x, z, w: 3.6, d: 0.8, h: 0.95, color: "#3a2418", solid: true });
  kit.box({ x, z, y: 0.95, w: 3.7, d: 0.9, h: 0.04, color: BRASS, matOpts: { metalness: 0.4, roughness: 0.5 } });
  kit.box({ x, z: z - 0.41, y: 0.25, w: 3.4, d: 0.02, h: 0.6, material: kit.glow("#ffe6c0", 0.45), shadow: false });
  kit.box({ x, z: D / 2 - 0.3, w: 3.2, d: 0.5, h: 2.3, color: "#2a1a12", solid: true });
  for (const y of [0.8, 1.45, 2.1]) kit.box({ x, z: D / 2 - 0.58, y, w: 3.1, d: 0.06, h: 0.04, color: "#4a3020" });
  // plush teddies sitting on the shelves, facing the room: one merged mesh per colour
  const cols = ["#ff7ab8", "#4fd0e0", "#ffcc4a", "#52c97a", "#b69cff", "#ff7a6b"];
  const fur = cols.map(c => kit.mat(c, { roughness: 0.95 }));
  const pale = cols.map(c => kit.mat("#" + new kit.THREE.Color(c).lerp(new kit.THREE.Color("#fff4e6"), 0.6).getHexString(), { roughness: 0.95 }));
  const button = kit.mat("#1a1214", { roughness: 0.4 });
  const b = kit.merged(), group = new kit.THREE.Group();
  for (const [k, y] of [[0, 0.82], [1, 1.47], [2, 2.12]]) for (let i = 0; i < (low ? 4 : 7); i++) {
    const px = x - 1.35 + i * (2.7 / ((low ? 4 : 7) - 1)), pz = D / 2 - 0.62, f = -1;   // f: towards the room (-z)
    const c = (i + k * 2) % 6, m = fur[c], lt = pale[c];
    teddy(b, m, lt, button, px, y, pz, f);
  }
  b.done(group);
  kit.add(group);
  kit.text({ text: "PRIZES", size: 120, w: 2.0, h: 0.5, color: "#fff4ea", glow: "#ffcc4a", x, y: 2.75, z: D / 2 - 0.1, ry: Math.PI });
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
  // a classic arcade carpet, toned down: small shapes in soft colours on deep plum, low contrast so it doesn't buzz
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#2a1e33"; g.fillRect(0, 0, 512, 512);
  const cols = ["#b0508f", "#3f9aa6", "#c69a3a", "#6f55b8"];
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  g.lineWidth = 3;
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 512, y = rnd() * 512, s = 6 + rnd() * 10, k = Math.floor(rnd() * 4);
    g.strokeStyle = cols[k]; g.fillStyle = cols[k]; g.globalAlpha = 0.42;
    g.save(); g.translate(x, y); g.rotate(rnd() * 6);
    const shape = i % 4;
    g.beginPath();
    if (shape === 0) { g.moveTo(0, -s); g.lineTo(s * 0.9, s * 0.6); g.lineTo(-s * 0.9, s * 0.6); g.closePath(); g.stroke(); }
    else if (shape === 1) { g.arc(0, 0, s * 0.7, 0, 7); g.stroke(); }
    else if (shape === 2) { g.moveTo(-s, 0); g.quadraticCurveTo(-s / 2, -s / 2, 0, 0); g.quadraticCurveTo(s / 2, s / 2, s, 0); g.stroke(); }
    else { g.fillRect(-s * 0.25, -s * 0.25, s * 0.5, s * 0.5); }
    g.restore();
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 6);
  t.anisotropy = 8;
  return t;
}

function claw(kit, x, z) {
  const { THREE } = kit;
  kit.box({ x, z, w: 1.4, d: 1.4, h: 0.9, color: "#e64980", solid: true });
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), new THREE.MeshStandardMaterial({ color: "#a5d8ff", transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.1 }));
  glass.position.set(x, 1.55, z); kit.add(glass);
  kit.box({ x, z, y: 2.2, w: 1.4, d: 1.4, h: 0.35, color: "#e64980" });
  kit.text({ text: "CLAW", size: 90, w: 1.2, h: 0.3, color: "#fff", glow: "#ff4fd8", x, y: 2.37, z: z + 0.71 });
  const cols = ["#ffd43b", "#3bc9db", "#40c057", "#ff6b6b", "#a78bfa"];
  for (let i = 0; i < 9; i++) kit.ball({ x: x - 0.4 + (i % 3) * 0.4, z: z - 0.4 + Math.floor(i / 3) * 0.4, y: 1.0, r: 0.16, detail: 0, color: cols[i % 5] });
  const arm = kit.cyl({ x, z, y: 1.75, r: 0.015, h: 0.45, color: "#ccc" });
  const head = kit.cyl({ x, z, y: 1.65, r: 0.1, rTop: 0.04, h: 0.12, color: "#ccc", sides: 6 });
  kit.onFrame((dt, t) => {
    const ox = Math.sin(t * 0.7 + x) * 0.35, oz = Math.cos(t * 0.5 + x) * 0.35;
    arm.position.x = head.position.x = x + ox; arm.position.z = head.position.z = z + oz;
  });
  kit.use({ x, z: z + 1.2, r: 1.0, label: "Try the claw", onUse: () => kit.toast(Math.random() < 0.15 ? "🧸 You won a plush Poro! (it's imaginary)" : "The claw slips. Classic.") });
}
