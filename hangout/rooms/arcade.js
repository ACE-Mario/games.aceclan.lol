// The Arcade: a cabinet for every ACE party game. Walk up to one and press E (or tap Use) to start that game for
// everyone; the others get a "Join" prompt and follow you in.
//
// Dec 9 rebuild (warm clubhouse look, the arcade allowed to stay a bit louder): three cabinet bays with their own
// colour, each with a lit marquee on the wall and a runner rug in front (party games north, game shows south, cards and
// board games east). By the door: the "Live now" nook with a sofa to watch games from, the claw machines and the prize
// counter. In the middle the dance floor with a DJ booth (its decks really change the music, just for you), a snack
// bar in the north-east corner and a quiet corner with armchairs in the south-east. Signs are all on walls or screens.
// Lights: one hemi, the sun and four point lights at most (phones keep all four), the rest is glow strips.
//
// Dec 29 deep pass:
//  - every party game has a cabinet again: the nine made after Dec 24 stand on a double-sided island between the
//    Party Games wall and the dance floor ("MORE PARTY GAMES"), and Landlord joined Cards & Boards;
//  - "Find a game" kiosk by the door: search every cabinet, see what's on and who won last, walk to it or start it;
//  - "Latest results" board on the west wall and a "last winner" line on each idle cabinet screen, from the games
//    server's /api/arcade/results (server/arcade_results.py keeps a line for each finished game);
//  - the claw machines really play now: steer the claw for 20 seconds, drop it, maybe win a plush; the prize counter
//    shows the ones you've won (kept in this browser).
import { C, moving, sofa, armchair, lowTable, roundTable, floorLamp, sconce, plant, stool, speaker, shadeOf } from "./_gameroom.js?v=20261223a";

const PARTY = [
  ["sketch", "Sketch & Guess", "#e5484d"], ["relay", "Relay", "#12a594"], ["town", "Town of ACE", "#ffc53d"], ["case", "Case Files", "#e0b64a"],
  ["bomb", "Bomb Squad", "#f2c232"], ["whoami", "Who Am I?", "#f783ac"], ["agents", "Ace Agents", "#ff4655"], ["kaboom", "Kaboom", "#ff7a1f"], ["dub", "Dub Off", "#c084fc"],
  ["context", "Out of Context", "#ff8f5a"], ["court", "Kangaroo Court", "#d9b45a"], ["wingit", "Winging It", "#3fc1b0"], ["senseless", "Senseless", "#7f9cff"],
];
const PARTY_AT = -1.2, PARTY_GAP = 1.4;   // 13 cabinets: shifted west of the snack bar's stools (the claws moved to the west wall)
// The party games made from Dec 27 on (most with the game kit): a double-sided island of cabinets in front of the
// Party Games wall. Five face south (towards the dance floor), four face north (towards the wall).
const MORE_PARTY = [
  ["napkin", "Back of the Napkin", "#f5a524"], ["readroom", "Read the Room", "#8b7bff"], ["forgery", "Forgery", "#e5484d"],
  ["straightface", "Straight Face", "#c9a227"], ["blendin", "Blend In", "#c0566a"], ["inkbrawl", "Ink Brawl", "#ff6b9a"],
  ["deadair", "Dead Air", "#4f8fd8"], ["yearbook", "Yearbook", "#e6b85c"], ["micdrop", "Mic Drop", "#ff7a59"],
];
const IX = 0.6, IZ = -7.2, ISLAND_GAP = 1.4;     // the island's middle and the space between its cabinets
const SHOWS = [
  ["summit", "Summit", "#ff9f2e"], ["spin", "Spin & Solve", "#4fa3ff"], ["bigboard", "Big Board", "#f6c453"], ["hunted", "Hunted", "#ff3b4f"],
  ["trivia", "Clan Trivia", "#3e7bfa"], ["punchline", "Punchline", "#d9a21b"], ["longshot", "Long Shot", "#2ee6c8"], ["spotlight", "Spotlight", "#ffc56b"],
];
const TABLE = [
  ["poker", "Poker Night", "#2f9e44"], ["canasta", "Canasta", "#e64980"], ["snakes", "Snakes & Ladders", "#40c057"],
  ["crown", "Crown Quest", "#9775fa"], ["dice", "ACE Dice", "#e5484d"], ["cryptic", "Cryptic", "#e3b552"],
  ["landlord", "Landlord", "#d0743c"],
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
    RES.cabs = []; RES.redraw = [];                // this build's cabinets (for the kiosk) and screens that show results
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
        cabinet(kit, { game, title: t, color: c, x: p.x, z: p.z, facing: p.ry, bay: title });
      });
      // two spot lamps aimed down at the cabinets (baked)
      for (const k of [-0.27, 0.27]) {
        const q = wallAt(side, mid + k * len, 2.4), aim = wallAt(side, mid + k * len, 0.6);
        kit.lamp({ x: q.x, y: H - 0.3, z: q.z, color: "#ffe0c0", intensity: 5, distance: 8, cone: { target: [aim.x, 1.2, aim.z], angle: 0.75, penumbra: 0.8 } });
      }
    };
    bay("n", PARTY, PARTY_GAP, "PARTY GAMES", "#e0559f", "#5a2c52", PARTY_AT);
    bay("s", SHOWS, 1.75, "GAME SHOWS", "#3fb3c4", "#24505c");
    bay("e", TABLE, 1.8, "CARDS & BOARDS", "#e8b23e", "#5c4822");
    island(kit);

    // ---- By the door: the "Find a game" kiosk (search every cabinet, walk there or start it) ----
    kiosk(kit, -9.7, -2.5);

    // ---- West wall: the ARCADE name, the "how it works" poster and the Live now nook ----
    marquee(kit, "w", 6.3, "ACE ARCADE", "#8b7bff", 4.15, 4.4);
    // (the old "How it works" poster lived here; the kiosk by the door explains it now, and the results board took its wall)
    resultsBoard(kit, wallAt("w", -7.0, 0.05));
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
    for (const [x, z] of [[10.3, 6.9], [-10.3, 9.0], [10.3, -6.9]]) plant(kit, { x, z, size: 1.25 });   // west one clear of the results board

    // the results feed (board, cabinet screens, kiosk) refreshes while you're in here
    kit.onEnter(() => { loadResults(kit); clearInterval(RES.timer); RES.timer = setInterval(() => loadResults(kit), 30000); });
    kit.onLeave(() => clearInterval(RES.timer));
    kit.net.on("claw", (d) => { if (d && d.name) kit.toast(`🧸 ${String(d.name).slice(0, 20)} won a plush at the claw machine!`); });
  },
};

// ---- Results: what finished lately, from the games server (server/arcade_results.py) --------------------------------
// One shared object for the room: the board, the cabinet screens and the kiosk all read it. RES.redraw holds the
// canvases to repaint when new results come in (the cabinet screens repaint themselves a few times a second anyway).
const RES = { list: [], now: 0, got: 0, err: "", last: new Map(), cabs: [], redraw: [], timer: 0 };

/** Fetch /api/arcade/results (every 30 s while you're in the Arcade). Quietly keeps the old list if it fails. */
async function loadResults(kit) {
  const Live = window.AceLive;
  if (!Live) { RES.err = "The games server isn't reachable from here."; RES.redraw.forEach(f => f()); return; }
  try {
    const r = await fetch(Live.SERVER + "/api/arcade/results", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    const d = await r.json();
    RES.list = Array.isArray(d.results) ? d.results : [];
    RES.now = Number(d.now) || Date.now() / 1000;
    RES.got = Date.now() / 1000;
    RES.err = "";
    RES.last = new Map();                              // the newest result of each game, for the cabinet screens
    for (const e of RES.list) if (e && e.game && !RES.last.has(e.game)) RES.last.set(e.game, e);
  } catch {
    // An older games server has no /api/arcade/results yet (404) or it's offline: the board says so, nothing breaks.
    RES.err = RES.list.length ? "" : "Results show up here once the games server has been updated.";
  }
  RES.redraw.forEach(f => f());
}

/** "just now", "12 min ago", "3 h ago", "2 days ago" for a result's unix time (by the server's clock). */
function ago(at) {
  const now = RES.now + (Date.now() / 1000 - RES.got);
  const s = Math.max(0, now - at);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 36 * 3600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

/** Who won a result, for one short line: "Mario", "Mario & Jess", or the game's own result line for co-op games. */
function winLine(e) {
  const w = (e.winners || []).map(x => x.name + (x.bot ? " (bot)" : ""));
  if (w.length) return w.length > 2 ? `${w[0]}, ${w[1]} +${w.length - 2}` : w.join(" & ");
  return e.result || "Game over";
}

/** Real people's wins in the last 7 days, most first: [[name, wins], ...]. */
function weekWins() {
  const since = RES.now - 7 * 86400, n = new Map();
  for (const e of RES.list) {
    if (e.at < since) continue;
    for (const w of e.winners || []) if (!w.bot) n.set(w.name, (n.get(w.name) || 0) + 1);
  }
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** A cabinet (kit.cabinet) whose idle screen also says who won its last game, and that the kiosk knows about. */
function cabinet(kit, p) {
  const seed = [...p.title].reduce((a, c) => a + c.charCodeAt(0), 0);
  // kit.cabinet draws the background, the title, the LIVE overlay and PRESS START; art() adds the middle of the screen
  const art = (ctx, W, H, t) => {
    ctx.fillStyle = p.color;                           // the little bouncing blocks of the default attract screen
    for (let i = 0; i < 5; i++) ctx.fillRect(W * (0.2 + i * 0.13), H * 0.5 - ((i + Math.floor(t * 4 + seed)) % 3) * 7, 16, 16);
    const e = RES.last.get(p.game);
    if (!e) return;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "700 17px Rajdhani, sans-serif"; ctx.fillStyle = "rgba(255,255,255,.78)";
    ctx.fillText(((e.winners || []).length ? "LAST WINNER · " : "LAST GAME · ") + ago(e.at).toUpperCase(), W / 2, H * 0.64);
    ctx.font = "700 25px Rajdhani, sans-serif"; ctx.fillStyle = "#fff";
    const line = winLine(e);
    ctx.fillText(line.length > 22 ? line.slice(0, 21) + "…" : line, W / 2, H * 0.74, W - 16);
  };
  const use = kit.cabinet({ game: p.game, title: p.title, color: p.color, x: p.x, z: p.z, facing: p.facing, art });
  if (use) RES.cabs.push({ ...p, use });                // null when the game is hidden (hidden.json)
  return use;
}

/** The double-sided island of newer party games: a spine panel, cabinets back to back, a sign on top facing both ways. */
function island(kit) {
  const n = MORE_PARTY.length, south = Math.ceil(n / 2), north = n - south;
  const len = (south - 1) * ISLAND_GAP + 1.6;
  // the spine: a dark rounded panel the cabinets back onto, with a coloured cap
  kit.model({ x: IX, z: IZ, parts: [
    { w: len + 0.2, h: 2.5, d: 0.16, r: 0.05, color: "#3b2244" },
    { w: len + 0.3, h: 0.12, d: 0.24, y: 2.5, r: 0.04, color: "#e0559f" },
    { w: len + 0.4, h: 0.08, d: 1.95, r: 0.03, color: "#22172a" },           // a plinth under both rows
  ], block: { w: len + 0.2, d: 0.2, h: 2.6 } });
  // the sign over it, readable from both sides (two text faces back to back)
  kit.model({ x: IX, z: IZ, y: 2.66, parts: [
    { w: 5.2, h: 0.86, d: 0.22, r: 0.06, color: shadeOf("#e0559f", 0.55) },
    { w: 5.0, h: 0.68, d: 0.26, y: 0.09, r: 0.03, color: "#1c1420" },
  ] });
  for (const [dz, ry] of [[0.14, 0], [-0.14, Math.PI]]) kit.text({ text: "MORE PARTY GAMES", x: IX, z: IZ + dz, y: 3.09, ry, w: 4.6, h: 0.56, size: 120, color: "#fff1e2", px: 1024 });
  // cabinets: the first five face the dance floor (south), the rest face the Party Games wall (north)
  MORE_PARTY.forEach(([game, title, color], i) => {
    const southSide = i < south, k = southSide ? i : i - south, count = southSide ? south : north;
    const x = IX + (k - (count - 1) / 2) * ISLAND_GAP, z = IZ + (southSide ? 0.5 : -0.5);
    cabinet(kit, { game, title, color, x, z, facing: southSide ? 0 : Math.PI, bay: "MORE PARTY GAMES" });
  });
  // a rug on each side and spot lamps aimed at both rows (baked)
  for (const s of [1, -1]) {
    kit.rug({ x: IX, z: IZ + s * 1.95, w: len + 0.3, d: 1.3, color: "#2a1c30" });
    kit.rug({ x: IX, z: IZ + s * 1.95, y: 0.003, w: len, d: 1.0, color: "#5a2c52" });
    for (const k of [-0.3, 0.3]) kit.lamp({ x: IX + k * len, y: H - 0.3, z: IZ + s * 2.6, color: "#ffe0c0", intensity: 4, distance: 7, cone: { target: [IX + k * len, 1.2, IZ + s * 0.6], angle: 0.75, penumbra: 0.8 } });
  }
}

/** The "Find a game" kiosk by the door: a lectern with a screen; E opens a searchable list of every cabinet. */
function kiosk(kit, x, z) {
  kit.model({ x, z, ry: Math.PI / 2, parts: [
    { w: 0.7, h: 0.08, d: 0.5, r: 0.03, color: "#22172a" },
    { w: 0.34, h: 1.0, d: 0.26, y: 0.08, r: 0.05, color: "#4a2f52" },
    { w: 0.8, h: 0.52, d: 0.12, y: 1.05, r: 0.04, color: "#2a1c30" },                 // upright screen box
    { w: 0.04, h: 0.6, d: 0.27, x: -0.16, y: 0.4, r: 0.015, color: "#8b7bff" },
  ], block: { w: 0.7, d: 0.5, h: 1.3 } });
  kit.canvas({ w: 0.7, h: 0.4, px: 350, x: x + 0.065, y: 1.31, z, ry: Math.PI / 2, draw(ctx, w, h) {
    ctx.fillStyle = "#14101c"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#8b7bff"; ctx.fillRect(0, 0, w, 44);
    ctx.fillStyle = "#fff"; ctx.font = "700 34px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("FIND A GAME", w / 2, 23);
    ctx.font = "600 24px Rajdhani, sans-serif"; ctx.fillStyle = "#d9d3ea";
    ctx.fillText("Press E to search", w / 2, 92);
    ctx.fillText("every cabinet", w / 2, 124);
    ctx.fillStyle = "#ffd9a8"; ctx.fillText("and see who won last", w / 2, 156);
  } });
  kit.use({ x: x + 0.95, z, r: 1.2, label: "Find a game", onUse: () => openFinder(kit) });
}

/** The kiosk's window: how the Arcade works, a search box and every cabinet (what's on, last winner, Show me / Play). */
function openFinder(kit) {
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const bays = [...new Set(RES.cabs.map(c => c.bay))];
  const row = c => {
    const e = RES.last.get(c.game);
    return `<div class="af-row" data-name="${esc(c.title.toLowerCase())} ${esc(c.game)}" style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.07)">` +
      `<span style="width:10px;height:28px;border-radius:4px;background:${esc(c.color)};flex:none"></span>` +
      `<span style="flex:1;min-width:0"><b>${esc(c.title)}</b><br><small class="muted">${e ? esc((e.winners || []).length ? `Last won by ${winLine(e)} · ${ago(e.at)}` : `Last played ${ago(e.at)}`) : "No results yet"}</small></span>` +
      `<button type="button" class="btn ghost" data-go="${esc(c.game)}">Show me</button>` +
      `<button type="button" class="btn primary" data-play="${esc(c.game)}">Play</button></div>`;
  };
  const panel = kit.panel({ title: "Find a game", html:
    `<p class="muted" style="margin-top:0">Walk up to a cabinet and press E (tap Use on a phone) to start that game. Everyone in the Arcade gets a Join prompt and follows you in.</p>` +
    `<input type="search" class="af-search" placeholder="Search ${RES.cabs.length} games" aria-label="Search games" style="width:100%;box-sizing:border-box;padding:8px 10px;margin:4px 0 8px;border-radius:8px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:inherit;font:inherit">` +
    `<div class="af-list" style="max-height:52vh;overflow:auto">` +
    bays.map(b => `<div class="af-bay"><h4 style="margin:10px 0 2px;letter-spacing:.08em;opacity:.75">${esc(b)}</h4>` + RES.cabs.filter(c => c.bay === b).map(row).join("") + `</div>`).join("") +
    `</div>` });
  const box = panel.el.querySelector(".af-search");
  box.addEventListener("input", () => {
    const q = box.value.trim().toLowerCase();
    panel.el.querySelectorAll(".af-row").forEach(r => { r.style.display = !q || r.dataset.name.includes(q) ? "flex" : "none"; });
    panel.el.querySelectorAll(".af-bay").forEach(b => { b.style.display = [...b.querySelectorAll(".af-row")].some(r => r.style.display !== "none") ? "" : "none"; });
  });
  box.addEventListener("keydown", e => {               // Enter plays the only match left
    if (e.key !== "Enter") return;
    const shown = [...panel.el.querySelectorAll(".af-row")].filter(r => r.style.display !== "none");
    if (shown.length === 1) shown[0].querySelector("[data-play]").click();
  });
  if (!kit.mobile) setTimeout(() => box.focus(), 50);
  panel.el.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    const c = RES.cabs.find(k => k.game === (b.dataset.go || b.dataset.play));
    if (!c) return;
    panel.close();
    if (b.dataset.play) { c.use.onUse(); return; }   // same as pressing E at the cabinet (offers Watch/Join if it's on)
    // stand in front of the cabinet, facing it
    kit.teleport({ x: c.x + Math.sin(c.facing) * 1.15, z: c.z + Math.cos(c.facing) * 1.15, facing: c.facing + Math.PI });
  });
}

/** The "Latest results" board: the last few finished games and this week's most wins (real people only). */
function resultsBoard(kit, at) {
  const BW = 2.7, BH = 1.75;
  kit.rbox({ ...at, y: 1.2, w: BW + 0.2, d: 0.1, h: BH + 0.2, r: 0.045, color: "#22172a", shadow: false });
  const scr = kit.canvas({ ...at, x: at.x + Math.sin(at.ry) * 0.06, z: at.z + Math.cos(at.ry) * 0.06, y: 1.3 + BH / 2, w: BW, h: BH, px: 900, lit: true, draw(ctx, W, H) {
    ctx.fillStyle = "#16111d"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#e8b23e"; ctx.fillRect(0, 0, W, 96);
    ctx.fillStyle = "#1c1420"; ctx.font = "700 62px Rajdhani, sans-serif"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
    ctx.fillText("LATEST RESULTS", 34, 50);
    ctx.textAlign = "right"; ctx.font = "700 40px Rajdhani, sans-serif"; ctx.fillText("WINS THIS WEEK", W - 34, 52);
    const split = W * 0.64;
    ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fillRect(split, 110, 2, H - 130);
    const list = RES.list.slice(0, 5);
    ctx.textAlign = "left";
    if (!list.length) {
      ctx.fillStyle = "#c9c6d9"; ctx.font = "600 38px Rajdhani, sans-serif"; ctx.textAlign = "center";
      const say = RES.err ? [RES.err] : ["No finished games yet.", "Win one and you're up here!"];
      say.forEach((l, i) => ctx.fillText(l, split / 2, H / 2 + 20 + (i - (say.length - 1) / 2) * 52, split - 60));
    }
    list.forEach((e, i) => {
      const y = 156 + i * 84;
      if (i % 2 === 0) { ctx.fillStyle = "rgba(232,178,62,.06)"; ctx.fillRect(20, y - 34, split - 36, 76); }
      ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "700 38px Rajdhani, sans-serif";
      ctx.fillText(String(e.title || e.game).replace(/^(ACE|Ace) /, "").slice(0, 22), 36, y - 8);
      ctx.textAlign = "right"; ctx.fillStyle = "#a99fc0"; ctx.font = "600 27px Rajdhani, sans-serif";
      ctx.fillText(ago(e.at), split - 26, y - 8);
      ctx.textAlign = "left"; ctx.fillStyle = (e.winners || []).length ? "#ffd98a" : "#cfc7e3"; ctx.font = "600 29px Rajdhani, sans-serif";
      const w = ((e.winners || []).length ? "🏆 " : "") + winLine(e);
      ctx.fillText(w.length > 44 ? w.slice(0, 43) + "…" : w, 36, y + 26, split - 60);
    });
    const top = weekWins().slice(0, 7);
    ctx.textAlign = "left";
    if (!top.length) { ctx.fillStyle = "#8f87a6"; ctx.font = "600 30px Rajdhani, sans-serif"; ctx.fillText("Nobody yet", split + 30, 160); }
    top.forEach(([name, n], i) => {
      const y = 158 + i * 64;
      ctx.fillStyle = i === 0 ? "#e8b23e" : "#8f87a6"; ctx.font = "700 34px Rajdhani, sans-serif"; ctx.textAlign = "left";
      ctx.fillText(String(i + 1), split + 26, y);
      ctx.fillStyle = "#fff"; ctx.fillText(name.slice(0, 14), split + 62, y, W - split - 150);
      ctx.textAlign = "right"; ctx.fillStyle = "#ffd98a"; ctx.fillText(String(n), W - 30, y);
    });
  } });
  RES.redraw.push(() => scr.redraw());
  kit.lamp({ x: at.x + 1.6, y: 3.6, z: at.z, color: "#ffd2a0", intensity: 3, distance: 5, cone: { target: [at.x, 2.1, at.z], angle: 0.8, penumbra: 0.9 } });
  kit.use({ x: at.x + 1.4, z: at.z, r: 1.3, label: "See all results", onUse: () => {
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const top = weekWins();
    kit.panel({ title: "Arcade results", html: (RES.list.length ? "" : `<p>${esc(RES.err || "No finished games yet.")}</p>`) +
      (top.length ? `<h4 style="margin:4px 0">Wins this week</h4><p>${top.map(([n, k], i) => `${i + 1}. <b>${esc(n)}</b> ${k}`).join(" &nbsp; ")}</p>` : "") +
      `<div style="max-height:55vh;overflow:auto">` + RES.list.slice(0, 60).map(e =>
        `<div style="padding:6px 0;border-bottom:1px solid rgba(255,255,255,.07)"><b>${esc(e.title)}</b> <small class="muted">· ${esc(ago(e.at))} · ${esc((e.players || []).join(", "))}${e.bots ? ` + ${e.bots} bot${e.bots > 1 ? "s" : ""}` : ""}</small><br>${esc(e.result || winLine(e))}</div>`).join("") + `</div>` });
  } });
}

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
  // your shelf: the plushies you've won at the claw machines (kept in this browser)
  kit.use({ x, z: z - 1.1, r: 1.4, label: "Your prizes", onUse: () => {
    const won = plushies();
    const dots = won.slice(-60).map(c => `<span title="Plush" style="display:inline-block;width:22px;height:22px;margin:3px;border-radius:50%;background:${/^#[0-9a-f]{6}$/i.test(c) ? c : "#ccc"}"></span>`).join("");
    kit.panel({ title: "Your prizes", html: won.length
      ? `<p>You've won <b>${won.length}</b> plush${won.length === 1 ? "" : "es"} at the claw machines.</p><div>${dots}</div><p class="muted">Kept in this browser.</p>`
      : `<p>No plushies yet. The claw machines are by the door: steer the claw, drop it, and anything you win ends up here.</p>` });
  } });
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

// ---- Claw machines: a real (small) game ------------------------------------------------------------------------------
// Press E at a claw: the camera steps up to the glass, you have 20 seconds to steer the claw (arrows / WASD, or the
// buttons on a phone) and drop it (Space / E / Drop). It grabs the nearest toy if it lands close enough: dead on is
// a good chance, a bit off a small one, and it can still slip on the way to the chute. Wins are kept in this browser
// (localStorage) and the prize counter shows them; everyone in the Arcade gets a short "X won a plush" note.
// Only you see your claw move (it's your machine while you play); for everyone else it keeps idly wandering.
const PLUSH_KEY = "ace-arcade-plush";
const PLUSH_COLS = ["#ffcc4a", "#4fc0d0", "#52b06e", "#ff7a6b", "#a78bfa"];
const plushies = () => { try { const a = JSON.parse(localStorage.getItem(PLUSH_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; } };

function claw(kit, x, z, ry = 0) {
  const { THREE } = kit;
  const fx = Math.sin(ry), fz = Math.cos(ry);      // the front (the prize chute and the sign) faces this way
  const cos = Math.cos(ry), sin = Math.sin(ry);
  const world = (lx, lz) => [x + lx * cos + lz * sin, z - lx * sin + lz * cos];   // the model's own x/z -> the room's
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
  // the toy pile: nine balls on the floor of the case (y 0.96 is the top of the base); one merged mesh per colour
  const toys = [];
  for (let i = 0; i < 9; i++) toys.push({ lx: -0.4 + (i % 3) * 0.4, lz: -0.4 + Math.floor(i / 3) * 0.4 - 0.05, color: PLUSH_COLS[i % 5] });
  kit.model({ x, z, parts: toys.map(o => { const [wx, wz] = world(o.lx, o.lz); return { shape: "ball", x: wx - x, z: wz - z, y: 1.12, r: 0.16, sides: 10, color: o.color }; }) });
  const HEAD_Y = 1.62, LOW_Y = 1.3;
  const head = moving(kit.model({ x, z, y: HEAD_Y, parts: [
    { shape: "cyl", r: 0.015, h: 0.5, y: 0.1, sides: 6, color: "#c8c8c8" },
    { shape: "cyl", r: 0.09, rTop: 0.05, h: 0.12, sides: 10, color: "#c8c8c8" },
    ...[0, 2.1, 4.2].map(a => ({ w: 0.025, h: 0.12, d: 0.025, x: Math.cos(a) * 0.07, z: Math.sin(a) * 0.07, y: -0.1, r: 0.008, color: "#c8c8c8" })),
  ] }));
  // the toy in the claw's grip (only shown while carrying one)
  const held = moving(new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), kit.mat("#ffffff", { flat: false, roughness: 0.9 })));
  held.visible = false; held.userData.noShadow = true; kit.add(held);

  let G = null;                                      // the game being played at this machine (yours), or null
  kit.onFrame((dt, t) => {
    if (!G) {                                        // idle: the claw drifts about by itself
      head.position.set(x + Math.sin(t * 0.7 + x) * 0.35, HEAD_Y, z + Math.cos(t * 0.5 + x) * 0.35);
      return;
    }
    step(dt);
  });

  // steering: the camera looks at the machine from the front, so "right" on screen is the model's +x
  const keyDir = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] };
  const onKey = (e, down) => {
    if (!G) return;
    const k = e.key.toLowerCase();
    if (keyDir[k]) { G.keys[k] = down; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (down && (k === " " || k === "e" || k === "enter")) { e.preventDefault(); e.stopImmediatePropagation(); drop(); }
  };
  const kd = e => onKey(e, true), ku = e => onKey(e, false);

  function start() {
    if (G) return;
    const [cx, cz] = world(0, 0);
    G = { phase: "steer", left: 20, lx: 0, lz: 0, keys: {}, hold: {}, y: HEAD_Y, toy: null, t: 0 };
    head.position.set(cx, HEAD_Y, cz);
    G.focus = kit.focus({ x: x + fx * 1.75, y: 2.05, z: z + fz * 1.75, look: [x, 1.25, z], fov: 48, onExit: () => stop(true) });
    addEventListener("keydown", kd, true);
    addEventListener("keyup", ku, true);
    // the on-screen bar: time left, steering buttons (hold to move) and Drop
    const bar = document.createElement("div");
    bar.className = "claw-bar";
    bar.style.cssText = "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:40;display:flex;gap:8px;align-items:center;" +
      "background:rgba(20,14,28,.88);border:1px solid rgba(255,255,255,.12);border-radius:14px;padding:8px 10px;color:#fff;font:600 15px Rajdhani,sans-serif";
    bar.innerHTML = `<span class="claw-time" style="min-width:58px;text-align:center">20 s</span>` +
      [["arrowleft", "◀"], ["arrowup", "▲"], ["arrowdown", "▼"], ["arrowright", "▶"]].map(([k, l]) => `<button type="button" class="btn ghost" data-k="${k}" style="min-width:44px">${l}</button>`).join("") +
      `<button type="button" class="btn primary" data-drop>Drop</button>` +
      `<span style="opacity:.6;margin-left:4px" class="long">Arrows / WASD, Space drops</span>`;
    for (const b of bar.querySelectorAll("[data-k]")) {
      const k = b.dataset.k;
      const on = e => { e.preventDefault(); if (G) G.hold[k] = true; }, off = () => { if (G) G.hold[k] = false; };
      b.addEventListener("pointerdown", on); b.addEventListener("pointerup", off); b.addEventListener("pointerleave", off); b.addEventListener("pointercancel", off);
    }
    bar.querySelector("[data-drop]").addEventListener("click", () => drop());
    document.body.appendChild(bar);
    G.bar = bar;
  }

  function stop(byUser) {
    if (!G) return;
    const g = G;
    G = null;
    removeEventListener("keydown", kd, true);
    removeEventListener("keyup", ku, true);
    g.bar?.remove();
    held.visible = false;
    if (!byUser) g.focus?.release();
  }

  function drop() { if (G && G.phase === "steer") { G.phase = "down"; G.t = 0; } }

  // one frame of the game: steer, then down - grab - up - over the chute - let go
  function step(dt) {
    const g = G;
    g.t += dt;
    if (g.phase === "steer") {
      g.left -= dt;
      let mx = 0, mz = 0;
      for (const [k, [a, b]] of Object.entries(keyDir)) if (g.keys[k] || g.hold[k]) { mx += a; mz += b; }
      g.lx = Math.max(-0.5, Math.min(0.5, g.lx + Math.sign(mx) * dt * 0.45));
      g.lz = Math.max(-0.5, Math.min(0.5, g.lz + Math.sign(mz) * dt * 0.45));
      const tEl = g.bar?.querySelector(".claw-time");
      if (tEl) tEl.textContent = `${Math.max(0, Math.ceil(g.left))} s`;
      if (g.left <= 0) drop();
    } else if (g.phase === "down") {
      g.y = Math.max(LOW_Y, HEAD_Y - g.t * 0.45);
      if (g.y <= LOW_Y) {
        // the nearest toy to where the claw came down, and the chance it holds on
        let best = null;
        for (const o of toys) { const d = Math.hypot(o.lx - g.lx, o.lz - g.lz); if (!best || d < best.d) best = { o, d }; }
        const chance = best.d < 0.08 ? 0.7 : best.d < 0.16 ? 0.4 : best.d < 0.24 ? 0.12 : 0;
        g.toy = Math.random() < chance ? best.o : null;
        g.slip = g.toy && Math.random() < 0.2;          // it can still slip out on the way to the chute
        if (g.toy) { held.material = kit.mat(g.toy.color, { flat: false, roughness: 0.9 }); held.visible = true; }
        g.phase = "up"; g.t = 0;
      }
    } else if (g.phase === "up") {
      g.y = Math.min(HEAD_Y, LOW_Y + g.t * 0.45);
      if (g.y >= HEAD_Y) { g.phase = "carry"; g.t = 0; g.from = [g.lx, g.lz]; }
    } else if (g.phase === "carry") {
      const k = Math.min(1, g.t / 1.2), e = k * k * (3 - 2 * k);
      g.lx = g.from[0] + (0.38 - g.from[0]) * e;     // the chute is the front right corner
      g.lz = g.from[1] + (0.5 - g.from[1]) * e;
      if (g.slip && k > 0.45 && held.visible) { held.visible = false; kit.toast("So close! It slipped out of the claw."); g.toy = null; }
      if (k >= 1) { g.phase = "done"; g.t = 0; finish(g); }
    } else if (g.phase === "done" && g.t > 1.6) {
      stop(false);
      return;
    }
    const [wx, wz] = world(g.lx, g.lz);
    head.position.set(wx, g.y, wz);
    if (held.visible) held.position.set(wx, g.y - 0.22, wz);
  }

  function finish(g) {
    held.visible = false;
    if (!g.toy) { if (!g.slip) kit.toast("The claw comes up empty. Classic."); return; }
    const list = plushies();
    list.push(g.toy.color);
    try { localStorage.setItem(PLUSH_KEY, JSON.stringify(list.slice(-200))); } catch { /* private mode: just not kept */ }
    kit.toast(`🧸 You won a plush! That's ${list.length} on your shelf at the prize counter.`, 4000);
    window.AceFX?.sound?.("ding");
    kit.net.send("claw", { name: kit.me()?.name || "Someone" });
  }

  kit.onLeave(() => stop(false));
  kit.use({ x: x + fx * 1.2, z: z + fz * 1.2, r: 1.0, label: "Play the claw", onUse: () => start() });
}
