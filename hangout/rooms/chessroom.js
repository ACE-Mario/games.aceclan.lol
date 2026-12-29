// The Chess Room: three 3D chess tables (a grand one in the middle and two by the walls). Sit down to play a friend, put
// a bot in the other chair (Stockfish at five strengths, six ACE Engine personalities, PC engines or a bot you import),
// or put two bots against each other and watch. Everyone in the room sees every board, the big screen follows the best
// game on, and the record board keeps score.
//
// Playing feels like the big chess sites: click a piece then a square (dots show where it can go), queue a premove while
// the other side thinks (played the moment it's your turn, Esc cancels), click any move in the list (or use the arrow
// keys) to look back without stopping the game, and see the opening's name and who's up on material by each name. If
// your opponent leaves the room you can claim the game after 30 seconds; between two people, Rematch is an offer.
//
// The tables live on the games server (server/games/acechess.py, room "hangout-chess"): seats, moves, clocks and
// results. Moves are checked there too. Bots think in the browser of whoever put them in the chair (chessroom/engines.js).
// The rules, the engine and the 3D sets are in chessroom/. Nothing here uses the chess course's chess/ folder.

import { batch, BRASS, parquet, wallpaper, wainscot, sconce, pendant, armchair, bench, table, bookcase, plant, nameBoard, rug } from "./_clubhouse.js?v=20261223r";

const V = "20261229c";
// The map export for Roblox/Minecraft (?export=1, tools/hangout_map_export.mjs): empty tables (no seats from the live
// server), potted plants from plain shapes, and no web-only prompts (importing a bot, downloading PGN).
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);
const W = 22, D = 20, H = 6.2;
const ROOM = "hangout-chess";
const TABLE_DEFS = [
  { x: 0, z: -1.6, s: 0.1, name: "The Grand Table" },
  { x: -6.6, z: 3.0, s: 0.085, name: "West Table" },
  { x: 6.6, z: 3.0, s: 0.085, name: "East Table" },
];
const TOP = 0.8;                         // table height (the board sits just above)
const TCS = [[0, 0, "No clock"], [1, 0, "1 min"], [3, 0, "3 min"], [3, 2, "3 | 2"], [5, 0, "5 min"], [5, 3, "5 | 3"], [10, 0, "10 min"], [10, 5, "10 | 5"], [15, 10, "15 | 10"], [30, 0, "30 min"]];
const REASON_TEXT = {
  checkmate: "by checkmate", stalemate: "Stalemate", repetition: "Draw by repetition", fifty: "Draw by the 50-move rule",
  material: "Draw: not enough pieces to mate", resigned: "by resignation", time: "on time", agreed: "Draw agreed", left: "(the other player left)",
  aborted: "Game aborted", leftdraw: "Draw: the other player left",
};
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };   // for the +N material count by each name
const CLAIM_AFTER = 30;                  // seconds the server makes you wait before claiming a game your opponent left
const PIECE_GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };

export default {
  id: "chessroom",
  name: "Chess Room",
  async build(kit) {
    const { THREE } = kit;
    const [{ Chess, replay, START }, { ChessSet, pieceKit, makePiece }, E] = await Promise.all([
      import(`./chessroom/rules.js?v=${V}`), import(`./chessroom/set3d.js?v=${V}r`), import(`./chessroom/engines.js?v=${V}`),
    ]);
    const mobile = kit.mobile, low = kit.quality === "low";
    const me = () => kit.me();

    // ---- State ----------------------------------------------------------------------------------------------------------
    const N = { socket: null, st: null, err: "", here: false, at: 0, offset: 0, bots: E.BOTS.slice() };
    // Per table, in this browser: the game as replayed from the server's moves, what you've clicked (sel, promo), a queued
    // premove (pre: {from, to}), the move you're looking back at (view: a ply number, viewGame: the game at that ply,
    // null = live), the pieces each side has lost, and whether the low-time beep has gone this game.
    const L = TABLE_DEFS.map(() => ({ n: -1, len: -1, game: new Chess(), sel: null, hover: null, promo: null, think: null, eval: null, stopEval: null,
      pre: null, view: null, viewGame: null, lost: { w: [], b: [] }, lowBeep: false }));
    let seated = null;          // { t, side } while you sit at a table
    let view = null, viewMode = "player";
    let analysis = false;
    let watchSide = "w";        // which side a watcher's close-up camera sits on (Flip swaps it)

    // ---- Opening names (Lichess's CC0 list, built into chessroom/openings.json by build_openings.mjs) ----------------
    // Loaded once, the first time you walk in. Maps "e2e4 c7c5 ..." to "B20|Sicilian Defense"; a game gets the name of
    // the longest list entry its moves start with, so the name sticks once the game leaves the book.
    let OPENINGS = null, openingsLoading = false;
    function loadOpenings() {
      if (OPENINGS || openingsLoading || EXPORT) return;
      openingsLoading = true;
      fetch(new URL(`./chessroom/openings.json?v=${V}`, import.meta.url)).then(r => r.json())
        .then(j => { OPENINGS = j.openings || {}; L.forEach(l => { l.open = undefined; }); hud.render(); bcast.redraw(); })
        .catch(() => { openingsLoading = false; });
    }
    /** "B20 Sicilian Defense" for the game at table i (or "" off-book from the start, or for games from a FEN). */
    function openingOf(i) {
      const l = L[i], t = N.st && N.st.tables[i];
      if (!OPENINGS || !t || (t.fen0 && t.fen0 !== START)) return "";
      const ucis = l.game.ucis;
      if (l.open !== undefined && l.openLen === ucis.length && l.openN === t.n) return l.open;
      let found = "";
      for (let k = Math.min(ucis.length, 40); k > 0; k--) {
        const hit = OPENINGS[ucis.slice(0, k).join(" ")];
        if (hit) { const [eco, name] = hit.split("|"); found = `${eco} ${name}`; break; }
      }
      l.open = found; l.openLen = ucis.length; l.openN = t.n;
      return found;
    }


    // ---- The hall: a quiet club library. Walnut parquet, slate-blue paper over oak panelling, beams --------------------
    const B = batch(kit), Bn = batch(kit, { cast: false });
    kit.sky("#0a0b10", [20, 46]);
    kit.room({ w: W, d: D, h: H, beams: false,
      floorMaterial: new THREE.MeshStandardMaterial({ map: parquet(kit, W, D, "walnut"), roughness: 0.8 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: wallpaper(kit, "#2f3c46"), roughness: 0.95 }),
      ceiling: "#2a2018", shine: 0 });   // no kit trim: the wainscot has its own skirting (two in one spot flickered)
    kit.music("chill");
    kit.probe({ x: 0, y: 2, z: 0, intensity: 0.42 });
    const hall = kit.engine.hasArea("hallway");
    kit.door({ to: hall ? "hallway" : "lounge", id: "chessroom.main", x: 0, z: D / 2, facing: Math.PI, color: "#c9a45a" });
    kit.spawn({ x: 0, z: D / 2 - 2.4, facing: Math.PI });
    wainscot(kit, Bn, { W, D, h: 1.2, color: "#3a2416", panel: "#452b1a", rail: "#b08a40", gaps: [{ wall: "s", at: 0, half: 1.55 }] });
    // oak pilasters and a coffered ceiling of beams
    for (const x of [-W / 2 + 0.15, W / 2 - 0.15]) for (const z of [-6, 0, 6]) Bn.box({ x, z, w: 0.22, d: 0.44, h: H, color: "#3a2416" });
    for (const z of [-6, 0, 6]) B.box({ x: 0, z, y: H - 0.35, w: W, d: 0.3, h: 0.35, color: "#3a2416" });
    for (const x of [-5.5, 0, 5.5]) B.box({ x, z: 0, y: H - 0.3, w: 0.3, d: D, h: 0.3, color: "#3a2416" });
    for (const x of [-W / 2, W / 2]) for (const z of [-7.6, 3]) sconce(kit, Bn, { x: x + (x < 0 ? 0.02 : -0.02), y: 2.5, z, facing: x < 0 ? Math.PI / 2 : -Math.PI / 2 });

    // ---- Light (steady: no flicker anywhere) -----------------------------------------------------------------------------
    kit.light({ type: "hemi", color: "#ffe6c8", ground: "#1a140e", intensity: mobile ? 1.2 : 0.7 });
    kit.light({ type: "sun", color: "#fff1dc", intensity: 0.6, x: 4, y: 14, z: 6, target: [0, 0, -1], shadow: true, shadowSize: 12 });
    kit.light({ type: "spot", color: "#ffe2b0", intensity: 42, x: 0, y: H - 0.4, z: -1.6, target: [0, TOP, -1.6], distance: 9, angle: 0.55, penumbra: 0.6, important: true });
    // a green-shaded lamp low over each side table
    for (const d of TABLE_DEFS.slice(1)) pendant(kit, Bn, { x: d.x, z: d.z, ceil: H, y: 2.2, r: 0.38, style: "dome", shade: "#2a4a32", intensity: 6, distance: 6 });

    // ---- Decor: giant pieces, plants, bookcases, the dais ------------------------------------------------------------------
    const K = pieceKit(THREE, kit.quality);
    for (const [x, z, t, c, ry] of [[-9.2, -8.2, "k", "w", 0.3], [9.2, -8.2, "q", "b", -0.3], [-9.2, 8.2, "n", "w", Math.PI * 0.8], [9.2, 8.2, "r", "b", 0]]) {
      B.cyl({ x, z, r: 0.75, h: 0.42, sides: 24, color: "#2a1c12" });
      kit.block({ x, z, w: 1.5, d: 1.5, h: 0.42 });
      Bn.cyl({ x, z, y: 0.42, r: 0.8, h: 0.05, sides: 24, color: "#b08a40", matOpts: { metalness: 0.5, roughness: 0.4 } });
      const g = makePiece(THREE, K, t, c, 1.35);
      g.position.set(x, 0.47, z); g.rotation.y = ry;
      kit.add(g);
    }
    for (const [x, z] of [[-10, -4.6], [10, -4.6]]) {
      if (EXPORT) plantShapes(kit, x, z, 1.75);
      else plant(kit, { x, z, scale: 3.2 });
    }
    // bookcases along the south half of the side walls, and a reading corner by each
    for (const [x, ry] of [[-W / 2 + 0.22, Math.PI / 2], [W / 2 - 0.22, -Math.PI / 2]]) {
      bookcase(kit, B, { x, z: 4.6, facing: ry, w: 2.0, h: 2.8, seed: x < 0 ? 5 : 8 });
      bookcase(kit, B, { x, z: 6.7, facing: ry, w: 2.0, h: 2.8, seed: x < 0 ? 12 : 15 });
    }
    for (const sx of [-1, 1]) {
      armchair(kit, B, { x: sx * 3.6, z: 8.2, facing: Math.PI + sx * 0.5, color: "#5a2a24", label: "Sit and watch" });
      table(kit, B, { x: sx * 4.7, z: 8.6, w: 0.55, round: true, h: 0.55 });
      Bn.box({ x: sx * 4.7, z: 8.6, y: 0.55, w: 0.22, d: 0.3, h: 0.06, color: "#5a1f1f" });                 // a chess book
    }
    const dais = TABLE_DEFS[0];
    B.cyl({ x: dais.x, z: dais.z, r: 3.3, h: 0.12, sides: 48, color: "#2a1c12" });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.06, 10, 96), kit.mat(BRASS.color, { flat: false, ...BRASS.matOpts }));
    rim.rotation.x = -Math.PI / 2; rim.position.set(dais.x, 0.12, dais.z); kit.add(rim);
    // an inlaid board of squares on the dais
    const inlay = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2), new THREE.MeshStandardMaterial({ map: inlayTex(THREE), roughness: 0.85 }));
    inlay.rotation.x = -Math.PI / 2; inlay.rotation.z = Math.PI / 4; inlay.position.set(dais.x, 0.123, dais.z); inlay.receiveShadow = true; kit.add(inlay);
    rug(kit, { x: TABLE_DEFS[1].x, z: TABLE_DEFS[1].z, w: 3.4, d: 3.8, field: "#2a3a44", border: "#141c22", accent: "#a08040", inner: "#34464f" });
    rug(kit, { x: TABLE_DEFS[2].x, z: TABLE_DEFS[2].z, w: 3.4, d: 3.8, field: "#2a3a44", border: "#141c22", accent: "#a08040", inner: "#34464f" });
    nameBoard(kit, Bn, { x: 0, y: 5.45, z: -D / 2, facing: 0, text: "THE CHESS ROOM", w: 5.2, h: 0.7, size: 120 });

    // ---- Tables -------------------------------------------------------------------------------------------------------------
    const wood = new THREE.MeshStandardMaterial({ map: woodTex(THREE), roughness: 0.65 });
    const leather = kit.mat("#5a1d24", { flat: false, roughness: 0.7 });
    const tables = TABLE_DEFS.map((d, i) => {
      const big = i === 0;
      const tw = d.s * 8 + 0.75, td = d.s * 8 + 0.55;
      const base = big ? 0.12 : 0;
      // top, apron and a turned pedestal
      kit.rbox({ x: d.x, z: d.z, y: base + TOP - 0.07, w: tw, d: td, h: 0.07, r: 0.03, material: wood });
      kit.rbox({ x: d.x, z: d.z, y: base + TOP - 0.17, w: tw - 0.12, d: td - 0.12, h: 0.11, r: 0.03, color: "#22140b" });
      kit.cyl({ x: d.x, z: d.z, y: base, r: 0.16, rTop: 0.12, h: TOP - 0.16, sides: 20, color: "#22140b" });
      kit.cyl({ x: d.x, z: d.z, y: base, r: 0.42, rTop: 0.2, h: 0.08, sides: 20, color: "#22140b" });
      kit.block({ x: d.x, z: d.z, w: tw, d: td, h: base + TOP });
      const set = new ChessSet(kit, K, { x: d.x, z: d.z, s: d.s, y: base + TOP + 0.016, quality: kit.quality });
      // the two chairs: white on the +z side, black on the -z side
      const chairs = {};
      for (const side of ["w", "b"]) {
        const sz = side === "w" ? 1 : -1, cz = d.z + sz * (td / 2 + 0.42);
        const g = new THREE.Group();
        g.position.set(d.x, base, cz);
        g.rotation.y = side === "w" ? Math.PI : 0;
        const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
        // a chunky club chair: rounded leather seat and back on a dark wooden frame, a brass rail on top
        const rb = (w, h, dd, r) => { const geo = kit.pk.rbox(w, h, dd, r); geo.userData.aceSrc = { type: "BoxGeometry", params: { width: w, height: h, depth: dd } }; return geo; };
        add(rb(0.56, 0.12, 0.54, 0.04), leather, 0, 0.45, 0);
        add(rb(0.56, 0.62, 0.12, 0.04), leather, 0, 0.8, -0.24);
        add(rb(0.5, 0.06, 0.48, 0.02), kit.mat("#22140b", { flat: false }), 0, 0.37, 0);
        for (const lx of [-0.22, 0.22]) for (const lz of [-0.2, 0.2]) add(new THREE.CylinderGeometry(0.045, 0.035, 0.37, 12), kit.mat("#22140b", { flat: false }), lx, 0.185, lz);
        add(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 12).rotateZ(Math.PI / 2), kit.mat("#c9a45a", { flat: false, metalness: 0.45, roughness: 0.55 }), 0, 1.13, -0.24);
        kit.add(g);
        const use = kit.seat({ x: d.x, z: cz, h: base + 0.49, facing: side === "w" ? Math.PI : 0, mesh: g,
          label: `Play ${side === "w" ? "White" : "Black"} at ${d.name}`, r: 0.9, onUse: () => sitDown(i, side) });
        chairs[side] = { g, use, x: d.x, z: cz };
      }
      // name plates on the table edge, facing each player's opponent... and the room
      const plates = {};
      for (const side of ["w", "b"]) {
        const sz = side === "w" ? 1 : -1;
        plates[side] = kit.text({ text: "", w: Math.min(1, d.s * 8), h: 0.12, size: 64, color: "#f6e7c1", bg: "rgba(20,14,8,.0)", px: 512,
          live: { chess: "plate", table: `chess-${i + 1}`, side: side === "w" ? "white" : "black" },
          x: d.x, y: base + TOP - 0.11, z: d.z + sz * (td / 2 + 0.003), ry: side === "w" ? 0 : Math.PI });
      }
      kit.text({ text: d.name.toUpperCase(), w: 2.2, h: 0.22, size: 70, color: "#c9a45a", px: 640, x: d.x, y: base + 0.16, z: d.z + td / 2 + 0.003, fit: true });
      const clickBoard = hit => onSquare(i, set.squareAt(hit.point));
      kit.click(set.board, clickBoard);
      kit.click(set.pieceRoot, hit => { let o = hit.object; while (o && !o.userData.sq) o = o.parent; onSquare(i, o ? o.userData.sq : set.squareAt(hit.point)); });
      kit.hover(set.board, hit => { const sq = hit ? set.squareAt(hit.point) : null; if (L[i].hover !== sq) { L[i].hover = sq; if (canPlay(i)) paintHighlights(i); } });
      // live screens for the map export: Roblox/Minecraft redraw these from server/worlds.py tables() ("chess-1".."chess-3")
      set.board.userData.aceLive = { chess: "board", table: `chess-${i + 1}` };
      for (const o of set.clockGroup.children) if (o.material && o.material.map === set.clockTex) o.userData.aceLive = { chess: "clock", table: `chess-${i + 1}` };
      return { ...d, set, chairs, plates, base };
    });
    // spectator benches round the grand table
    for (const [x, z, ry] of [[dais.x - 3.9, dais.z, Math.PI / 2], [dais.x + 3.9, dais.z, -Math.PI / 2]]) {
      bench(kit, B, { x, z, facing: ry, len: 2.4, sides: 1, top: "#5a2a24", label: "Sit and watch" });
    }
    B.done(); Bn.done();

    // ---- Wall screens: the broadcast (north), the record board (west), the bot wall (east) --------------------------------
    const bcast = kit.canvas({ w: 7.2, h: 3.6, px: mobile ? 900 : 1600, x: 0, y: 3.0, z: -D / 2 + 0.1, fps: 0, live: { chess: "broadcast" }, draw: (c, w, h) => drawBroadcast(c, w, h) });
    Bn.box({ x: 0, z: -D / 2 + 0.04, y: 1.04, w: 7.6, d: 0.08, h: 3.92, color: "#3a2416" });
    Bn.box({ x: 0, z: -D / 2 + 0.07, y: 1.15, w: 7.3, d: 0.04, h: 3.7, color: "#0a0c10" });
    for (const z of [-2.5]) for (const sx of [-1, 1]) {           // wooden surrounds for the side screens
      Bn.box({ x: sx * (W / 2 - 0.04), z, y: 1.3, w: 0.08, d: 4.5, h: 3.2, color: "#3a2416" });
      Bn.box({ x: sx * (W / 2 - 0.07), z, y: 1.38, w: 0.04, d: 4.3, h: 3.04, color: "#0a0c10" });
    }
    const records = kit.canvas({ w: 4.2, h: 3.0, px: 900, x: -W / 2 + 0.1, y: 2.9, z: -2.5, ry: Math.PI / 2, fps: 0, live: { chess: "records" }, draw: (c, w, h) => drawRecords(c, w, h) });
    const botWall = kit.canvas({ w: 4.2, h: 3.0, px: 900, x: W / 2 - 0.1, y: 2.9, z: -2.5, ry: -Math.PI / 2, fps: 0, draw: (c, w, h) => drawBots(c, w, h) });
    if (!EXPORT) {
      kit.use({ x: W / 2 - 1.4, z: -2.5, r: 1.8, label: "Bots: see them all, or import your own", onUse: () => botPanel() });
      kit.use({ x: -W / 2 + 1.4, z: -2.5, r: 1.8, label: "Download the last games (PGN)", onUse: () => pgnPanel() });
    }
    kit.click(botWall.mesh, () => botPanel());

    function connect() {
      if (N.socket) return;
      const s = N.socket = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: ROOM }, r => {
        if (r && r.error) { N.err = /no room/i.test(r.error) ? "The Chess Room isn't on the games server yet (it needs a pull and a restart)." : r.error; hud.render(); }
      }));
      s.on("state", st => onState(st));
      s.on("connect_error", () => { N.err = "The games server is offline, so the tables can't save moves right now."; hud.render(); });
    }
    function act(type, data = {}) {
      return new Promise(resolve => {
        if (!N.socket || !N.socket.connected) { kit.toast("Not connected to the games server."); return resolve(false); }
        N.socket.timeout(8000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 4000); return resolve(false); }
          resolve(true);
        });
      });
    }

    function onState(st) {
      N.err = "";
      N.st = st;
      N.at = performance.now();
      N.offset = st.now * 1000 - Date.now();
      st.tables.forEach((t, i) => syncTable(i, t));
      // am I sitting somewhere?
      const mine = st.tables.findIndex(t => t.mine);
      if (mine >= 0) seated = { t: mine, side: st.tables[mine].mine };
      else if (seated) { seated = null; endView(); }
      records.redraw(); bcast.redraw();
      runBots();
      runReviews();
      hud.render();
    }

    function syncTable(i, t) {
      const l = L[i], T = tables[i];
      const prevLen = l.len, sameGame = l.n === t.n;
      const moves = t.moves || [];
      const changed = !sameGame || moves.length !== prevLen;
      // Looking back at an earlier move: a player snaps back to the live board when anything happens (so they never
      // miss their turn); a watcher stays where they are unless it's a new game or a takeback past where they look.
      if (l.view != null && changed && (t.mine || !sameGame || l.view > moves.length)) { l.view = null; l.viewGame = null; T.set.setPosition(l.game.board()); }
      const live = l.view == null;
      if (sameGame && moves.length === prevLen + 1 && l.game.ucis.every((u, k) => u === moves[k])) {
        const uci = moves[moves.length - 1];
        const mv = l.game.moves().find(m => m.uci === uci);
        if (mv) {
          const board0 = l.game.pos.b;
          const from = mv.from, to = mv.to;
          let rook = null, capSq = null;
          if (mv.castle) rook = to[0] === "g" ? ["h" + to[1], "f" + to[1]] : ["a" + to[1], "d" + to[1]];
          if (mv.piece === "p" && mv.capture && !board0[(to.charCodeAt(1) - 49) * 16 + to.charCodeAt(0) - 97]) capSq = to[0] + from[1];
          l.game.move(uci);
          const g = l.game;
          if (live) T.set.animate(from, to, { rook, capSq, done: () => { if (l.game === g && l.view == null && l.game.ucis.length === moves.length) T.set.setPosition(g.board()); } });
          sound(mv.capture ? "capture" : "move", T);
          if (l.game.inCheck()) setTimeout(() => sound("check", T), 120);
        } else {
          l.game = replay(t.fen0, moves) || new Chess();
          if (live) T.set.setPosition(l.game.board());
        }
      } else if (changed) {
        l.game = replay(t.fen0, moves) || new Chess(t.fen0 || START);
        if (live) T.set.setPosition(l.game.board());
      }
      if (l.status !== t.status && t.status === "over" && l.n === t.n && prevLen >= 0) sound("end", T);
      if (!sameGame) { l.pre = null; l.lowBeep = false; }
      l.n = t.n; l.len = moves.length; l.status = t.status; l.t = t;
      if (changed) { l.sel = null; l.promo = null; if (l.eval) startEval(i); }
      if (t.status !== "playing" || !t.mine) l.pre = null;
      // A premove goes the moment it's your turn, if it's legal now (a pawn reaching the end becomes a queen);
      // if it isn't, it's quietly dropped, like on the big chess sites.
      if (l.pre && changed && live && l.game.turn() === t.mine) {
        const pre = l.pre;
        l.pre = null;
        const opts = l.game.moves().filter(m => m.from === pre.from && m.to === pre.to);
        const m = opts.find(x => !x.uci[4] || x.uci[4] === "q") || opts[0];
        if (m) setTimeout(() => { if (N.st && N.st.tables[i].n === t.n && L[i].game.ucis.length === moves.length) play(i, m.uci); }, 40);
      }
      // captured pieces
      const start = countPieces(new Chess(t.fen0 || START).board()), now = countPieces(l.game.board());
      const lost = { w: [], b: [] };
      for (const c of ["w", "b"]) for (const p of ["q", "r", "b", "n", "p"]) for (let k = 0; k < (start[c][p] || 0) - (now[c][p] || 0); k++) lost[c].push(p);
      l.lost = lost;
      T.set.setCaptured(lost);
      // name plates, and what E does at each chair
      for (const side of ["w", "b"]) {
        const ch = T.chairs[side];
        ch.use.label = t.mine === side ? "Back to the board view" : t.status === "playing" ? `Watch ${T.name}` : `Play ${side === "w" ? "White" : "Black"} at ${T.name}`;
        const seat = t[side === "w" ? "white" : "black"];
        T.plates[side].set(seat ? `${seat.kind === "bot" ? "⚙ " : ""}${seat.name}` : EXPORT ? "Empty chair" : "");
      }
      paintHighlights(i);
    }

    function countPieces(rows) {
      const c = { w: {}, b: {} };
      rows.forEach(r => r.forEach(p => { if (p) c[p.color][p.type] = (c[p.color][p.type] || 0) + 1; }));
      return c;
    }

    function paintHighlights(i) {
      const l = L[i], T = tables[i], live = l.view == null, g = live ? l.game : l.viewGame;
      const last = g.ucis.length ? [g.ucis[g.ucis.length - 1].slice(0, 2), g.ucis[g.ucis.length - 1].slice(2, 4)] : null;
      let check = null;
      if (g.inCheck()) { const k = g.pos.kings[g.pos.turn]; check = "abcdefgh"[k & 7] + ((k >> 4) + 1); }
      const dots = [], caps = [];
      const t = N.st && N.st.tables[i];
      if (l.sel && live) {
        if (t && t.mine && g.turn() !== t.mine) dots.push(...premoveTargets(g, l.sel));     // picking a premove
        else for (const m of g.moves()) if (m.from === l.sel) (m.capture ? caps : dots).push(m.to);
      }
      T.set.highlight({ sel: live ? l.sel : null, dots, caps, last, check, hover: live && canPlay(i) ? l.hover : null, pre: live && l.pre ? [l.pre.from, l.pre.to] : null,
        arrow: live && l.eval && l.eval.best && showEval(i) ? [l.eval.best.slice(0, 2), l.eval.best.slice(2, 4)] : null });
    }

    // ---- Playing: clicking squares ---------------------------------------------------------------------------------------
    function canPlay(i) {
      const t = N.st && N.st.tables[i];
      return !!(t && t.status === "playing" && t.mine && L[i].game.turn() === t.mine);
    }
    if (/chessdebug/.test(location.search)) window.__chess = { L, N, tables, onSquare: (i, sq) => onSquare(i, sq), lookBack: (i, p) => lookBack(i, p), sit: (i, side) => sitDown(i, side) };
    const pieceOn = (g, sq) => g.board().flat().find(p => p && p.square === sq) || null;
    /** Where a piece could go once the opponent has moved: every square it reaches on an open board (pieces in the way
     *  may be gone by then), pawn captures both ways, and castling. Legal or not is checked when the premove is played. */
    function premoveTargets(g, from) {
      const p = pieceOn(g, from);
      if (!p) return [];
      const f0 = from.charCodeAt(0) - 97, r0 = from.charCodeAt(1) - 49, out = [];
      const add = (f, r) => { if (f >= 0 && f < 8 && r >= 0 && r < 8) out.push("abcdefgh"[f] + (r + 1)); };
      const rays = dirs => { for (const [df, dr] of dirs) for (let k = 1; k < 8; k++) add(f0 + df * k, r0 + dr * k); };
      const ROOK = [[1, 0], [-1, 0], [0, 1], [0, -1]], BISHOP = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      if (p.type === "n") for (const [df, dr] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) add(f0 + df, r0 + dr);
      if (p.type === "b") rays(BISHOP);
      if (p.type === "r") rays(ROOK);
      if (p.type === "q") rays([...ROOK, ...BISHOP]);
      if (p.type === "k") {
        for (const [df, dr] of [...ROOK, ...BISHOP]) add(f0 + df, r0 + dr);
        const home = p.color === "w" ? 0 : 7;
        if (f0 === 4 && r0 === home) { add(6, home); add(2, home); }
      }
      if (p.type === "p") {
        const dir = p.color === "w" ? 1 : -1;
        add(f0, r0 + dir);
        if (r0 === (p.color === "w" ? 1 : 6)) add(f0, r0 + 2 * dir);
        add(f0 - 1, r0 + dir); add(f0 + 1, r0 + dir);
      }
      return out;
    }
    function onSquare(i, sq) {
      if (/chessdebug/.test(location.search)) console.log("chess square", i, sq);
      if (!sq) return;
      const t = N.st && N.st.tables[i];
      if (!t) return;
      if (!t.mine) {
        if (t.status !== "playing" && (!t.white || !t.black)) kit.toast("Sit in one of the chairs to play here.");
        return;
      }
      if (t.status !== "playing") { kit.toast(t.status === "over" ? "This game is over. Rematch or start a new one." : "Start the game first (the Start button)."); return; }
      const l = L[i], g = l.game;
      if (l.view != null) { lookBack(i, null); return; }          // looking back: a click on the board brings you to the game
      if (g.turn() !== t.mine) return premoveClick(i, sq, t);
      l.pre = null;
      const moves = g.moves();
      if (l.sel) {
        const options = moves.filter(m => m.from === l.sel && m.to === sq);
        if (options.length) {
          if (options.length > 1) { l.promo = { from: l.sel, to: sq }; hud.render(); return; }
          return play(i, options[0].uci);
        }
      }
      const piece = pieceOn(g, sq);
      l.sel = piece && piece.color === t.mine && moves.some(m => m.from === sq) ? (l.sel === sq ? null : sq) : null;
      l.promo = null;
      paintHighlights(i); hud.render();
    }
    /** A click while it's the other side's move: pick one of your pieces, then a square, and that's your premove.
     *  Clicking again (or Esc) cancels it. */
    function premoveClick(i, sq, t) {
      const l = L[i], g = l.game, own = pieceOn(g, sq);
      if (l.pre) {                                             // any click drops the queued premove first
        l.pre = null; l.sel = null;
        if (!own || own.color !== t.mine) { paintHighlights(i); hud.render(); return; }
      }
      if (l.sel && sq !== l.sel && premoveTargets(g, l.sel).includes(sq)) {
        l.pre = { from: l.sel, to: sq };
        l.sel = null;
      } else l.sel = own && own.color === t.mine && l.sel !== sq ? sq : null;
      paintHighlights(i); hud.render();
    }
    /** Look back at the position after `ply` moves at table i (null: back to the live game). Only this browser's board
     *  changes; the game goes on. */
    function lookBack(i, ply) {
      const l = L[i], T = tables[i], t = N.st && N.st.tables[i];
      if (!t) return;
      const n = l.game.ucis.length;
      if (ply != null) ply = Math.max(0, Math.min(n, ply));
      if (ply == null || ply === n) {
        if (l.view == null) return;
        l.view = null; l.viewGame = null;
        T.set.setPosition(l.game.board());
      } else {
        l.view = ply;
        l.viewGame = replay(t.fen0, l.game.ucis.slice(0, ply)) || new Chess(t.fen0 || START);
        l.sel = null; l.promo = null;
        T.set.setPosition(l.viewGame.board());
      }
      paintHighlights(i); hud.render();
    }
    async function play(i, uci) {
      const l = L[i], t = N.st.tables[i];
      l.sel = null; l.promo = null;
      paintHighlights(i);
      await act("move", { t: i, uci, n: t.n, ply: t.moves.length });
    }

    // ---- Sitting, standing, views ----------------------------------------------------------------------------------------
    async function sitDown(i, side) {
      const t = N.st && N.st.tables[i];
      if (!t) { kit.toast(N.err || "Connecting to the games server..."); return; }
      const seat = t[side === "w" ? "white" : "black"];
      if (seat && seat.kind === "human" && seat.id === me().id) { goSit(i, side); return; }
      if (t.status === "playing") { watch(i); kit.toast("A game is on here. You're watching."); return; }
      if (await act("sit", { t: i, side })) goSit(i, side);
    }
    function goSit(i, side) {
      const c = tables[i].chairs[side];
      kit.teleport({ x: c.x, z: c.z, facing: side === "w" ? Math.PI : 0 });
      setTimeout(() => kit.emote("sit"), 40);
      seated = { t: i, side };
      setTimeout(() => playerView(), 120);
    }
    function camFor(i, side, mode) {
      const T = tables[i], y = T.base + TOP, k = T.s / 0.1, dir = side === "w" ? 1 : -1;
      const portrait = innerWidth < innerHeight;
      // on a phone (portrait) the panel sits at the bottom, so the board goes in the top half of the picture
      const up = portrait ? dir * 0.34 * k : 0;
      if (mode === "top") return { x: T.x, y: y + (portrait ? 1.9 : 1.25) * k, z: T.z + dir * 0.02 + up, look: [T.x, y, T.z + up], fov: portrait ? 62 : 50 };
      if (mode === "side") return { x: T.x + 1.25 * k, y: y + 1.05 * k, z: T.z + dir * 0.3, look: [T.x, y, T.z + up], fov: portrait ? 66 : 50 };
      return { x: T.x, y: y + (portrait ? 1.3 : 0.78) * k, z: T.z + dir * (portrait ? 0.8 : 0.86) * k, look: [T.x, y, T.z + dir * 0.06 + up * 0.7], fov: portrait ? 64 : 52 };
    }
    function setView(i, side, mode) {
      if (view) view.release();
      viewMode = mode;
      view = kit.focus({ ...camFor(i, side, mode), onExit: () => { view = null; hud.render(); } });
      view.t = i;
      hud.render();
    }
    function playerView() { if (seated) setView(seated.t, seated.side, viewMode === "top" ? "top" : "player"); }
    function watch(i) { setView(i, watchSide, "side"); }
    function endView() { if (view) { view.release(); view = null; } hud.render(); }

    // ---- Bots ---------------------------------------------------------------------------------------------------------------
    const thinking = new Map();
    function elected() {
      const ids = Object.keys((N.st && N.st.people) || {}).sort();
      return ids[0] === me().id;
    }
    function runBots() {
      if (!N.st || !N.here) return;
      N.st.tables.forEach((t, i) => {
        if (t.status !== "playing") return;
        const g = L[i].game, side = g.turn();
        const seat = t[side === "w" ? "white" : "black"];
        if (!seat || seat.kind !== "bot") return;
        const mine = seat.by === me().id || (!seat.local && !seat.online && elected());
        if (!mine) return;
        const key = `${i}:${t.n}:${t.moves.length}`;
        if (thinking.has(key)) return;
        thinking.set(key, true);
        const both = t.white && t.black && t.white.kind === "bot" && t.black.kind === "bot";
        const started = performance.now();
        const left = t.tc ? t.left[side === "w" ? 0 : 1] - (side === g.turn() ? (t.think || 0) : 0) : 0;
        const clock = t.tc ? { left, inc: t.tc[1] * 1000 } : null;
        const ask = id => E.botMove(id, t.fen0, t.moves, clock);
        ask(seat.bot).catch(err => {
          const info = E.botInfo(seat.bot);
          if (info && (info.sf || info.uci) && !seat.local) { kit.toast(`${seat.name} couldn't start (${err.message}). ACE Engine is moving for it.`, 5000); return ask("ace-engine"); }
          throw err;
        }).then(r => {
          const wait = Math.max(0, (both ? 900 : 350) - (performance.now() - started));
          setTimeout(() => {
            const now = N.st.tables[i];
            if (now.n !== t.n || now.moves.length !== t.moves.length || now.status !== "playing" || !r.uci) { thinking.delete(key); return; }
            act("move", { t: i, uci: r.uci, n: t.n, ply: t.moves.length }).then(ok => { if (!ok) setTimeout(() => thinking.delete(key), 3000); });
          }, wait);
        }).catch(err => {
          kit.toast(`${seat.name} couldn't move: ${err.message}`, 5000);
          setTimeout(() => thinking.delete(key), 8000);
        });
      });
      if (thinking.size > 60) for (const k of [...thinking.keys()].slice(0, 30)) thinking.delete(k);
    }

    // ---- Analysis (Stockfish's eval bar and best-move arrow) ------------------------------------------------------------------
    function showEval(i) {
      const t = N.st && N.st.tables[i];
      if (!t || !analysis) return false;
      return !(t.mine && t.status === "playing");          // never while you're playing (unless it's over)
    }
    function startEval(i) {
      const l = L[i];
      if (l.stopEval) { l.stopEval(); l.stopEval = null; }
      if (!showEval(i)) { l.eval = null; return; }
      const t = N.st.tables[i];
      l.eval = l.eval || {};
      l.stopEval = E.analyse(t.fen0, t.moves, info => { l.eval = info; paintHighlights(i); hud.renderEval(); }, mobile ? 13 : 17);
    }
    function stopAllEval() { L.forEach((l, i) => { if (l.stopEval) l.stopEval(); l.stopEval = null; l.eval = null; paintHighlights(i); }); }

    // ---- Sounds (a soft wooden tock, made live) ------------------------------------------------------------------------
    let actx = null;
    function sound(kind, T) {
      if (!N.here) return;
      const pl = window.hangout && window.hangout.player;
      const dist = pl && T ? Math.hypot(pl.x - T.x, pl.z - T.z) : 0;
      const vol = Math.max(0, 1 - dist / 14);
      if (vol <= 0.02) return;
      try {
        actx = actx || new (window.AudioContext || window.webkitAudioContext)();
        const now = actx.currentTime;
        const tone = (f, dur, gain, type = "sine", at = 0) => {
          const o = actx.createOscillator(), g = actx.createGain();
          o.type = type; o.frequency.setValueAtTime(f, now + at); o.frequency.exponentialRampToValueAtTime(f * 0.6, now + at + dur);
          g.gain.setValueAtTime(0.0001, now + at); g.gain.exponentialRampToValueAtTime(gain * vol, now + at + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
          o.connect(g).connect(actx.destination); o.start(now + at); o.stop(now + at + dur + 0.02);
        };
        if (kind === "move") { tone(520, 0.07, 0.22, "triangle"); tone(260, 0.09, 0.12); }
        if (kind === "capture") { tone(420, 0.09, 0.3, "triangle"); tone(210, 0.12, 0.18); tone(640, 0.05, 0.12, "triangle", 0.05); }
        if (kind === "check") { tone(880, 0.16, 0.12); tone(1320, 0.18, 0.07, "sine", 0.06); }
        // ten seconds left on your own clock: two low, soft taps (once a game; no lights, no alarm)
        if (kind === "low") { tone(330, 0.12, 0.16, "sine"); tone(330, 0.12, 0.16, "sine", 0.22); }
        if (kind === "end") { [523, 659, 784].forEach((f, k) => tone(f, 0.5, 0.1, "sine", k * 0.12)); }
      } catch { /* no audio: fine */ }
    }

    // ---- The HUD (a card on the right while you're near a table) ---------------------------------------------------------
    const hud = makeHud();
    function nearTable() {
      if (seated) return seated.t;
      if (view && view.t != null) return view.t;
      const pl = window.hangout && window.hangout.player;
      if (!pl) return null;
      let best = null, bd = 3.6;
      tables.forEach((T, i) => { const d = Math.hypot(pl.x - T.x, pl.z - T.z); if (d < bd) { bd = d; best = i; } });
      return best;
    }
    /** Seconds a player in a chair has been out of the room (the server's count, plus time since that update). */
    function awayFor(seat) { return (seat.away || 0) + (performance.now() - N.at) / 1000; }
    function clockText(ms) {
      if (ms == null) return "";
      ms = Math.max(0, ms);
      const s = ms / 1000;
      if (s < 10) return s.toFixed(1);
      const m = Math.floor(s / 60);
      return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    }
    function clocks(t) {
      if (!t.tc) return { w: null, b: null };
      const left = { w: t.left[0], b: t.left[1] };
      if (t.status === "playing" && t.since) {
        const side = L[N.st.tables.indexOf(t)].game.turn();
        const since = (performance.now() - N.at) + (t.think || 0);
        left[side] -= since;
      }
      return left;
    }
    function statusLine(i) {
      const t = N.st.tables[i], g = L[i].game;
      if (t.status === "over") {
        if (t.reason === "aborted") return "Game aborted";
        if (t.result === "1/2-1/2") return REASON_TEXT[t.reason] || "Draw";
        const win = t.result === "1-0" ? t.white : t.black;
        return `${win ? win.name : t.result === "1-0" ? "White" : "Black"} wins ${REASON_TEXT[t.reason] || ""}`;
      }
      if (t.status === "playing") {
        const side = g.turn(), seat = t[side === "w" ? "white" : "black"];
        const lastSan = g.sans.length && innerWidth <= 640 ? ` (last: ${g.sans[g.sans.length - 1]})` : "";
        if (t.mine === side) return (g.inCheck() ? "Your move. You're in check!" : "Your move") + lastSan;
        return `${seat ? seat.name : side === "w" ? "White" : "Black"} to move${g.inCheck() ? " (check)" : ""}${seat && seat.kind === "bot" ? "... thinking" : ""}`;
      }
      if (!t.white || !t.black) return "Take a chair, or put a bot in one";
      return "Ready. Press Start";
    }

    function makeHud() {
      css();
      const el = document.createElement("div");
      el.className = "cr-hud";
      let lastKey = "";
      const api = { el };
      api.render = () => {
        if (!N.here) return;
        const i = nearTable();
        el.hidden = false;
        if (N.err && !N.st) { el.innerHTML = `<div class="cr-card"><b>Chess Room</b><p>${esc(N.err)}</p></div>`; return; }
        if (!N.st) { el.innerHTML = `<div class="cr-card"><b>Chess Room</b><p>Connecting...</p></div>`; return; }
        if (i == null) {
          if (!el.querySelector(".cr-mini")) el.innerHTML = `<div class="cr-card cr-mini"><b>Chess Room</b><p>Walk up to a table to play or watch. Sit in a chair (E) to play, and put a bot in the other one if nobody's around.</p>
            <div class="cr-row"><button data-a="bots">Bots</button><button data-a="pgn">Game records</button><button data-a="progress">My progress</button></div></div>`;
          lastKey = "null";
          return;
        }
        const t = N.st.tables[i], l = L[i], g = l.game, T = tables[i];
        const ck = clocks(t);
        const seatRow = side => {
          const seat = t[side === "w" ? "white" : "black"], turn = t.status === "playing" && g.turn() === side;
          const who = seat ? `<span class="cr-name">${seat.kind === "bot" ? `<i class="cr-bot">BOT</i>` : ""}${esc(seat.name)}${seat.kind === "human" && !seat.online ? ` <em>(away)</em>` : ""}</span>`
            : `<span class="cr-name cr-empty">Empty chair</span>`;
          // what this side has taken (the other side's lost pieces), and +N when it's ahead on material
          const took = (l.lost[side === "w" ? "b" : "w"] || []).slice().sort((a, b) => VALUE[b] - VALUE[a]);
          const sum = a => a.reduce((n, p) => n + VALUE[p], 0), ahead = sum(took) - sum(l.lost[side] || []);
          const mat = took.length || ahead > 0 ? `<span class="cr-mat" title="Pieces taken">${took.map(p => PIECE_GLYPH[p]).join("")}${ahead > 0 ? `<b>+${ahead}</b>` : ""}</span>` : "";
          let btns = "";
          if (t.status !== "playing") {
            if (!seat || (seat.kind === "bot")) btns += `<button data-a="sit" data-s="${side}">${seat ? "Sit here" : "Sit"}</button>`;
            // a Bot button on an empty chair or a bot's chair (not on a person's, yours included: stand up first)
            if (!(seat && seat.kind === "human" && (seat.online || seat.id === me().id))) btns += `<button data-a="addbot" data-s="${side}">${seat && seat.kind === "bot" ? "Change bot" : "Bot"}</button>`;
            if (seat && seat.kind === "bot") btns += `<button data-a="clear" data-s="${side}" title="Take the bot out">&times;</button>`;
          }
          return `<div class="cr-seat ${turn ? "on" : ""}"><span class="cr-dot ${side}"></span>${who}${mat}<span class="cr-btns">${btns}</span>
            ${t.tc ? `<span class="cr-clock ${turn ? "run" : ""} ${ck[side] != null && ck[side] < 20000 ? "low" : ""}" data-clock="${side}">${clockText(ck[side])}</span>` : ""}</div>`;
        };
        const mineSide = t.mine;
        const top = mineSide === "b" ? "w" : "b", bottom = top === "w" ? "b" : "w";
        let actions = "";
        if (t.status === "idle" || t.status === "over") {
          const tcSel = `<select data-a="tc">${TCS.map(([b, inc, name]) => `<option value="${b}|${inc}" ${(t.tc ? `${t.tc[0]}|${t.tc[1]}` : "0|0") === `${b}|${inc}` ? "selected" : ""}>${name}</option>`).join("")}</select>`;
          const ready = t.white && t.black;
          const people = ready && t.white.kind === "human" && t.black.kind === "human";
          const oppSeat = mineSide ? t[mineSide === "w" ? "black" : "white"] : null;
          if (t.status === "over" && ready && people && mineSide && t.rematch && t.rematch !== mineSide)
            actions += `<span class="cr-ask">${esc(oppSeat.name)} wants a rematch</span><button class="go" data-a="rematch">Play again</button><button data-a="norematch">No thanks</button>`;
          else if (t.status === "over" && ready && people && mineSide && t.rematch === mineSide)
            actions += `<button data-a="rematch" disabled>Rematch offered</button><button data-a="reset">Clear board</button>`;
          else if (t.status === "over" && ready) actions += `<button class="go" data-a="rematch">Rematch</button><button data-a="reset">Clear board</button>`;
          else actions += `<button class="go" data-a="start" ${ready ? "" : "disabled"}>Start</button>`;
          actions += tcSel;
          if (t.status === "over") actions += `<button data-a="copypgn">Copy PGN</button>`;
          if (t.status === "idle" && ready) actions += `<button data-a="fen" title="Start from a position">From FEN</button>`;
        } else if (mineSide) {
          const opp = t[mineSide === "w" ? "black" : "white"];
          if (t.draw && t.draw !== mineSide) actions += `<span class="cr-ask">${esc(opp.name)} offers a draw</span><button class="go" data-a="draw">Accept</button><button data-a="nodraw">No</button>`;
          else if (t.undo && t.undo !== mineSide) actions += `<span class="cr-ask">${esc(opp.name)} asks to take back</span><button class="go" data-a="undo">Allow</button><button data-a="noundo">No</button>`;
          else if (opp && opp.kind === "human" && !opp.online) {
            // your opponent left the room: after 30 s you can take the win or call it a draw (or just wait for them)
            const gone = awayFor(opp);
            if (gone < CLAIM_AFTER) actions += `<span class="cr-ask">${esc(opp.name)} left the room. You can claim the game in ${Math.ceil(CLAIM_AFTER - gone)} s</span>`;
            else if (t.moves.length < 2) actions += `<span class="cr-ask">${esc(opp.name)} left</span><button class="go" data-a="claim">End the game</button>`;
            else actions += `<span class="cr-ask">${esc(opp.name)} left</span><button class="go" data-a="claim">Claim the win</button><button data-a="claimdraw">Call it a draw</button>`;
            actions += `<button data-a="resign">${t.moves.length < 2 ? "Abort" : "Resign"}</button>`;
          }
          else {
            actions += `<button data-a="resign">${t.moves.length < 2 ? "Abort" : "Resign"}</button>`;
            if (opp && opp.kind === "human") actions += `<button data-a="draw" ${t.draw === mineSide ? "disabled" : ""}>${t.draw === mineSide ? "Draw offered" : "Offer draw"}</button>`;
            if (!(opp && opp.kind === "bot" && t.tc)) actions += `<button data-a="undo" ${t.undo === mineSide ? "disabled" : ""}>${t.undo === mineSide ? "Asked" : "Take back"}</button>`;
          }
        }
        const promo = l.promo ? `<div class="cr-promo">Promote to ${["q", "r", "b", "n"].map(p => `<button data-a="promo" data-p="${p}">${PIECE_GLYPH[p]}</button>`).join("")}</div>`
          : l.pre ? `<div class="cr-pre">Premove ${l.pre.from} → ${l.pre.to}, played the moment it's your turn <button data-a="nopre">Cancel</button></div>` : "";
        const sans = g.sans;
        let list = "";
        const blackFirst = (t.fen0 || START).split(" ")[1] === "b";
        let n = +((t.fen0 || START).split(" ")[5]) || 1;
        // each move can be clicked to look back at the board after it (the highlighted one is what the board shows)
        const shown = l.view == null ? sans.length : l.view;
        const mv = k => k < sans.length ? `<span class="cr-ply ${k === shown - 1 ? (l.view == null ? "last" : "view") : ""}" data-ply="${k + 1}">${sans[k]}</span>` : "<span></span>";
        for (let k = 0; k < sans.length;) {
          if (k === 0 && blackFirst) { list += `<span class="n">${n}.</span><span>...</span>${mv(0)}`; k = 1; n++; continue; }
          list += `<span class="n">${n}.</span>${mv(k)}${mv(k + 1)}`;
          k += 2; n++;
        }
        const opening = openingOf(i);
        // "after 12... Nf6": the move number counts from the start position (a FEN game can start late, or with Black)
        const viewNo = p => { const ply = p - 1 + (blackFirst ? 1 : 0), no0 = +((t.fen0 || START).split(" ")[5]) || 1; return `${no0 + Math.floor(ply / 2)}${ply % 2 ? "..." : "."}`; };
        const viewing = l.view != null ? `<div class="cr-viewing"><span>Looking back: ${l.view ? `after ${viewNo(l.view)} ${esc(sans[l.view - 1] || "")}` : "the start"}</span>
          <button data-a="vprev" title="Back (←)">◀</button><button data-a="vnext" title="Forward (→)">▶</button><button class="go" data-a="live">Back to the game</button></div>` : "";
        const viewBtns = (seated || view) ? `${seated ? `<button data-a="pview" class="${view && viewMode === "player" ? "on" : ""}">Player view</button><button data-a="tview" class="${view && viewMode === "top" ? "on" : ""}">Top view</button>` : `<button data-a="unwatch">Step back</button>`}`
          : `<button data-a="watch">Watch close up</button>`;
        const flipBtn = view && !seated ? `<button data-a="flip" title="Watch from the other side">Flip</button>` : "";
        const clockless = html => html.replace(/(data-clock="[wb]">)[^<]*/g, "$1");
        const parts = [
          ["head", `<div class="cr-head"><b>${esc(T.name)}</b><span>${t.tc ? (TCS.find(x => x[0] === t.tc[0] && x[1] === t.tc[1]) || [0, 0, ""])[2] : "No clock"}</span></div>
            <div class="cr-status">${esc(statusLine(i))}</div>${opening ? `<div class="cr-open" title="Opening">${esc(opening)}</div>` : ""}`],
          ["top", seatRow(top)],
          ["mid", `<div class="cr-mid"><div class="cr-evalbar ${analysis && showEval(i) ? "" : "off"}"><div class="cr-evalfill"></div></div>
            <div class="cr-moves">${list || `<em>No moves yet</em>`}</div></div>`],
          ["viewing", viewing],
          ["bottom", seatRow(bottom)],
          ["promo", promo],
          ["review", reviewPart(t)],
          ["actions", `<div class="cr-row cr-actions">${actions}</div>`],
          ["small", `<div class="cr-row cr-small">${viewBtns}${flipBtn}
            ${seated ? `<button data-a="stand">Stand up</button>` : ""}
            <button data-a="analysis" class="${analysis ? "on" : ""}" title="Stockfish's opinion (not while you play)">Eval</button>
            <button data-a="bots">Bots</button></div>`],
          ["eval", `<div class="cr-evaltext"></div>`],
        ];
        let card = el.querySelector(".cr-card.cr-full");
        if (!card) { el.innerHTML = `<div class="cr-card cr-full">${parts.map(([k]) => `<div data-part="${k}"></div>`).join("")}</div>`; card = el.firstChild; }
        for (const [k, html] of parts) {
          const box = card.querySelector(`[data-part="${k}"]`), key = k === "eval" ? "x" : clockless(html);
          if (box.dataset.h === key) continue;
          if (k === "mid" && box.firstChild) {           // keep the eval bar element (it animates), swap only the moves
            box.querySelector(".cr-evalbar").className = `cr-evalbar ${analysis && showEval(i) ? "" : "off"}`;
            box.querySelector(".cr-moves").innerHTML = list || `<em>No moves yet</em>`;
          } else box.innerHTML = html;
          box.dataset.h = key;
        }
        const mvs = el.querySelector(".cr-moves");
        if (mvs && l.view == null) mvs.scrollTop = mvs.scrollHeight;
        else if (mvs) { const on = mvs.querySelector(".cr-ply.view"); if (on) on.scrollIntoView({ block: "nearest" }); }
        api.renderEval();
        lastKey = String(i);
      };
      api.renderEval = () => {
        const i = nearTable();
        const bar = el.querySelector(".cr-evalfill"), txt = el.querySelector(".cr-evaltext");
        if (!bar || i == null) return;
        const e = L[i].eval;
        if (!analysis || !showEval(i) || !e || (e.cp == null && e.mate == null)) { if (txt) txt.textContent = analysis && N.st && N.st.tables[i].mine && N.st.tables[i].status === "playing" ? "Eval is off while you play." : ""; return; }
        const cp = e.mate != null ? (e.mate > 0 ? 1000 : -1000) : e.cp;
        const pct = 50 + 50 * (2 / (1 + Math.exp(-cp / 260)) - 1);
        bar.style.height = pct + "%";
        const g = L[i].game;
        let best = "";
        try { const m = g.moves().find(x => x.uci === e.best); if (m) best = m.san; } catch { /* stale */ }
        txt.textContent = `${e.mate != null ? `Mate in ${Math.abs(e.mate)} for ${e.mate > 0 ? "White" : "Black"}` : `${cp > 0 ? "+" : ""}${(cp / 100).toFixed(1)}`}  ·  depth ${e.depth}${best ? `  ·  best ${best}` : ""}`;
      };
      api.tick = () => {
        if (!N.st || el.hidden) return;
        const i = nearTable();
        if (String(i) !== lastKey) { api.render(); return; }
        if (i == null) return;
        const t = N.st.tables[i], ck = clocks(t);
        for (const side of ["w", "b"]) { const c = el.querySelector(`[data-clock="${side}"]`); if (c) { c.textContent = clockText(ck[side]); c.classList.toggle("low", ck[side] != null && ck[side] < 20000); } }
        // ten seconds left on your own clock: one soft double tap, once a game
        const l = L[i];
        if (t.status === "playing" && t.mine && t.tc && !l.lowBeep && ck[t.mine] != null && ck[t.mine] < 10000 && l.game.turn() === t.mine) {
          l.lowBeep = true; sound("low", tables[i]);
        }
        // the "claim the game in N s" countdown when your opponent has left: redraw once a second
        const opp = t.mine && t.status === "playing" ? t[t.mine === "w" ? "black" : "white"] : null;
        if (opp && opp.kind === "human" && !opp.online && performance.now() - (api.awayAt || 0) > 1000) { api.awayAt = performance.now(); api.render(); }
      };
      el.addEventListener("click", async e => {
        const ply = e.target.closest("[data-ply]");
        if (ply && nearTable() != null) { lookBack(nearTable(), +ply.dataset.ply); return; }
        const b = e.target.closest("button");
        if (!b) return;
        const a = b.dataset.a, i = nearTable(), s = b.dataset.s;
        if (a === "bots") return botPanel();
        if (a === "pgn") return pgnPanel();
        if (a === "progress") return progressPanel();
        if (i == null) return;
        if (a === "review") { const g = tableGame(i); if (g.rv) reviewPanel(g); return; }
        const t = N.st.tables[i];
        if (a === "sit") return sitDown(i, s);
        if (a === "addbot") return botPanel({ t: i, side: s });
        if (a === "clear") return act("clear", { t: i, side: s });
        if (a === "start") { await act("start", { t: i }); if (seated && seated.t === i && !view) playerView(); return; }
        if (a === "rematch") return act("rematch", { t: i });
        if (a === "norematch") return act("norematch", { t: i });
        if (a === "claim") return act("claim", { t: i, kind: "win" });
        if (a === "claimdraw") return act("claim", { t: i, kind: "draw" });
        if (a === "nopre") { L[i].pre = null; L[i].sel = null; paintHighlights(i); return api.render(); }
        if (a === "vprev") return lookBack(i, (L[i].view ?? L[i].game.ucis.length) - 1);
        if (a === "vnext") return lookBack(i, (L[i].view ?? L[i].game.ucis.length) + 1);
        if (a === "live") return lookBack(i, null);
        if (a === "flip") { watchSide = watchSide === "w" ? "b" : "w"; return watch(i); }
        if (a === "reset") return act("reset", { t: i });
        if (a === "resign") { if (t.moves.length < 2 || confirmIn(b, "Resign?")) act("resign", { t: i }); return; }
        if (a === "draw") return act("draw", { t: i });
        if (a === "nodraw") return act("nodraw", { t: i });
        if (a === "undo") return act("undo", { t: i });
        if (a === "noundo") return act("noundo", { t: i });
        if (a === "stand") {
          if (t.status === "playing" && t.mine && t.moves.length >= 2 && !confirmIn(b, "Leave? That loses the game")) return;
          await act("stand", { t: i }); seated = null; endView(); return;
        }
        if (a === "pview") { viewMode = "player"; return playerView(); }
        if (a === "tview") { viewMode = "top"; return playerView(); }
        if (a === "watch") return watch(i);
        if (a === "unwatch") return endView();
        if (a === "copypgn") return copyPgn(i);
        if (a === "fen") return fenPanel(i);
        if (a === "analysis") { analysis = !analysis; if (analysis) L.forEach((l, k) => { if (k === i) startEval(k); }); else stopAllEval(); api.render(); return; }
        if (a === "promo") { const l = L[i]; if (l.promo) play(i, l.promo.from + l.promo.to + b.dataset.p); api.render(); }
      });
      el.addEventListener("change", e => {
        const sel = e.target.closest('select[data-a="tc"]');
        if (!sel) return;
        const [base, inc] = sel.value.split("|").map(Number);
        act("tc", { t: nearTable(), base, inc });
      });
      return api;
    }
    // a second click within 3 s confirms (no browser dialogs: they stall the 3D view)
    function confirmIn(btn, text) {
      if (btn.dataset.armed && Date.now() - +btn.dataset.armed < 3000) return true;
      btn.dataset.armed = Date.now();
      btn.textContent = text + " Click again";
      return false;
    }

    // ---- Panels: bots, FEN, PGN ------------------------------------------------------------------------------------------------
    async function botPanel(target) {
      N.bots = await E.botList();
      const groups = {};
      for (const b of N.bots) (groups[b.group] = groups[b.group] || []).push(b);
      const t = target ? N.st.tables[target.t] : null;
      const p = kit.panel({ title: target ? `Pick a bot to play ${target.side === "w" ? "White" : "Black"}` : "Chess bots", wide: true, html: `
        <div class="cr-botlist">${Object.entries(groups).map(([gname, list]) => `<h4>${esc(gname)}</h4><div class="cr-botgrid">${list.map(b => `
          <button class="cr-botcard" data-bot="${b.id}" ${target ? "" : "data-info"} style="--c:${b.color}">
            <span class="cr-botname">${esc(b.name)}</span>${b.elo ? `<span class="cr-elo">~${b.elo}</span>` : ""}
            <span class="cr-blurb">${esc(b.blurb || "")}</span>
            ${b.local ? `<span class="cr-rm" data-rm="${b.id}" title="Remove this bot">Remove</span>` : ""}
          </button>`).join("")}</div>`).join("")}</div>
        <div class="cr-import">
          <h4>Import a bot</h4>
          <p>Bring your own: any chess engine that speaks UCI and runs in a browser (a stockfish.js file, for example), or a bot you write
          yourself with one function, <code>chooseMove(game)</code>. Imported bots live in this browser and only you can run them.
          Big engines (like the full 100 MB Stockfish) go in the <code>hangout/rooms/chessroom/engines</code> folder on the PC instead: see ENGINES.md there.</p>
          <div class="cr-row"><label class="cr-file">Choose a .js file<input type="file" accept=".js,.mjs,text/javascript" hidden></label>
          <button data-tpl>Get the bot template</button></div>
          <div class="cr-imp-msg"></div>
        </div>
        ${t ? "" : `<p class="cr-note">To play a bot: walk to a table, sit in one chair, then press "Bot" on the other chair.</p>`}` });
      p.el.addEventListener("click", async e => {
        const rm = e.target.closest("[data-rm]");
        if (rm) { e.stopPropagation(); E.removeBot(rm.dataset.rm); p.close(); botPanel(target); return; }
        if (e.target.closest("[data-tpl]")) { download("my-chess-bot.js", E.TEMPLATE, "text/javascript"); return; }
        const card = e.target.closest("[data-bot]");
        if (!card || !target) return;
        const b = N.bots.find(x => x.id === card.dataset.bot);
        if (!b) return;
        if (await act("bot", { t: target.t, side: target.side, bot: b.id, name: b.name, local: !!b.local })) p.close();
      });
      const input = p.el.querySelector('input[type="file"]'), msg = p.el.querySelector(".cr-imp-msg");
      input.addEventListener("change", async () => {
        const f = input.files && input.files[0];
        if (!f) return;
        msg.textContent = `Trying ${f.name}...`;
        try {
          const bot = await E.importBot(f.name, await f.text());
          msg.textContent = `Added ${bot.name}. It's under "Your bots".`;
          setTimeout(() => { p.close(); botPanel(target); }, 900);
        } catch (err) { msg.textContent = err.message; }
      });
    }
    function fenPanel(i) {
      const p = kit.panel({ title: "Start from a position", html: `<p>Paste a position in FEN (from a puzzle, a book or another site). The game starts from there.</p>
        <input class="cr-fen" placeholder="${START}"><div class="cr-row"><button class="go" data-go>Start from here</button></div><div class="cr-imp-msg"></div>` });
      const inp = p.el.querySelector(".cr-fen");
      p.el.querySelector("[data-go]").addEventListener("click", async () => {
        const fen = inp.value.trim();
        try { new Chess(fen); } catch { p.el.querySelector(".cr-imp-msg").textContent = "That isn't a FEN the board understands."; return; }
        if (await act("start", { t: i, fen })) p.close();
      });
    }
    function pgnOf(t, g) {
      const tag = s => (s ? s.name : "?");
      return g.pgn({ White: tag(t.white), Black: tag(t.black), Result: t.result || "*", TimeControl: t.tc ? `${t.tc[0] * 60}+${t.tc[1]}` : "-",
        Termination: t.reason || "" });
    }
    function copyPgn(i) {
      const text = pgnOf(N.st.tables[i], L[i].game);
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => kit.toast("PGN copied. Paste it into any chess site to look back at the game."),
        () => download("ace-chess-game.pgn", text, "application/x-chess-pgn"));
    }
    async function pgnPanel() {
      let games = [];
      games = (await fetchGames()) || [];
      const acc = g => g.rv ? `<span class="cr-accs" title="Accuracy (White / Black)">${[g.rv.w.acc, g.rv.b.acc].map(a => a == null ? "-" : Math.round(a) + "%").join(" / ")}</span>` : "";
      const p = kit.panel({ title: "The last games in the Chess Room", wide: true, html: games.length ? `<div class="cr-games">${games.slice().reverse().map((g, k) => `
        <div class="cr-game"><span>${esc(g.white)} vs ${esc(g.black)}</span><b>${g.result}</b>${acc(g)}<span class="cr-when">${new Date(g.at * 1000).toLocaleString()}</span>
        ${(g.moves || []).length >= 2 && g.gid ? `<button data-rv="${g.gid}">${g.rv ? "Review" : "Review it"}</button>` : ""}<button data-k="${games.length - 1 - k}">PGN</button></div>`).join("")}</div>
        <div class="cr-row"><button data-all>Download all as one PGN file</button></div>` : "<p>No finished games yet.</p>" });
      const pgn = g => {
        const game = replay(g.fen0, g.moves) || new Chess();
        return game.pgn({ White: g.white, Black: g.black, Result: g.result || "*", Date: new Date(g.at * 1000).toISOString().slice(0, 10).replace(/-/g, "."), Termination: g.reason || "" });
      };
      p.el.addEventListener("click", e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.rv) { openReview(+b.dataset.rv); return; }
        if (b.dataset.all != null) download("ace-chess-room.pgn", games.map(pgn).join("\n"), "application/x-chess-pgn");
        else if (b.dataset.k) download(`ace-chess-${b.dataset.k}.pgn`, pgn(games[+b.dataset.k]), "application/x-chess-pgn");
      });
    }
    function download(name, text, type) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    // ---- Game reviews: Stockfish goes over every finished game (one browser does it), and the server keeps the result ----
    const reviewing = new Map();          // gid -> { done, total, stop } for reviews running in this browser
    const CLS = { x: ["??", "Blunder", "#ff5d6c"], m: ["?", "Mistake", "#ff9f43"], i: ["?!", "Inaccuracy", "#ffd166"], b: ["★", "Stockfish's move", "#7dd3a8"] };
    function reviewer(t) {
      // a player still at the table runs it (White first), otherwise whoever runs the bots
      for (const key of ["white", "black"]) { const s = t[key]; if (s && s.kind === "human" && s.online) return s.id === me().id; }
      return elected();
    }
    function runReviews() {
      if (!N.st || !N.here || EXPORT) return;
      N.st.tables.forEach(t => {
        if (t.status !== "over" || !t.gid || t.review || t.reason === "aborted" || (t.moves || []).length < 2) return;
        if (reviewing.has(t.gid) || !reviewer(t)) return;
        startReview(t.gid, t.fen0, t.moves);
      });
    }
    /** Review a game in this browser and send the scores. Resolves true when the server has the review. */
    function startReview(gid, fen0, moves) {
      if (reviewing.has(gid)) return reviewing.get(gid).p;
      const job = { done: 0, total: moves.length + 1 };
      const run = E.reviewGame(fen0 || START, moves, { depth: mobile ? 11 : 14, movetime: mobile ? 250 : 400,
        onProgress: (d, n) => { job.done = d; job.total = n; hud.render(); if (job.onProgress) job.onProgress(d, n); } });
      job.stop = run.stop;
      reviewing.set(gid, job);
      job.p = run.then(evals => act("review", { gid, evals }))
        .catch(err => { if (err.message !== "cancelled") kit.toast(`The game review didn't finish: ${err.message}`, 5000); return false; })
        .then(ok => { if (!ok) setTimeout(() => reviewing.delete(gid), 30000); else reviewing.delete(gid); hud.render(); return ok; });
      return job.p;
    }
    function stopReviews() { for (const j of reviewing.values()) if (j.stop) j.stop(); reviewing.clear(); }
    function countsText(s) {
      const bits = [[s.x, "blunder"], [s.m, "mistake"], [s.i, "inaccuracy"]].filter(([n]) => n).map(([n, w]) => `${n} ${w}${n > 1 ? (w === "inaccuracy" ? "" : "s") : ""}`.replace("inaccuracy", n > 1 ? "inaccuracies" : "inaccuracy"));
      return bits.length ? bits.join(" · ") : "No mistakes";
    }
    function reviewPart(t) {
      if (t.status !== "over" || t.reason === "aborted" || (t.moves || []).length < 2) return "";
      if (!t.review) {
        const job = reviewing.get(t.gid);
        const pct = job ? Math.round(job.done / job.total * 100) : null;
        return `<div class="cr-review"><div class="cr-rv-wait"><span class="cr-spin"></span>Stockfish is reviewing the game${pct != null ? `: ${pct}%` : "..."}</div></div>`;
      }
      const rv = t.review;
      const row = c => {
        const seat = t[c === "w" ? "white" : "black"], s = rv[c];
        return `<div class="cr-rv-row"><span class="cr-dot ${c}"></span><span class="cr-name">${esc(seat ? seat.name : c === "w" ? "White" : "Black")}</span>
          <span class="cr-acc" style="--a:${s.acc ?? 0}">${s.acc != null ? Math.round(s.acc) + "%" : "-"}</span><span class="cr-cnt">${esc(countsText(s))}</span></div>`;
      };
      return `<div class="cr-review"><div class="cr-rv-title">Game review <span>accuracy</span></div>${row("w")}${row("b")}
        <div class="cr-row"><button class="go" data-a="review">Step through it</button><button data-a="progress">My progress</button></div></div>`;
    }
    function tableGame(i) {
      const t = N.st.tables[i];
      return { gid: t.gid, white: t.white ? t.white.name : "White", black: t.black ? t.black.name : "Black", result: t.result, reason: t.reason,
        fen0: t.fen0, moves: t.moves, rv: t.review, mine: t.mine };
    }
    async function fetchGames() {
      try { return (await (await fetch(`${kit.live.SERVER}/api/acechess/lookup/games`, { cache: "no-store" })).json()).games || []; }
      catch { return null; }
    }
    /** Open a game's review by its id (from the record book or someone's history), reviewing it first if nobody has. */
    async function openReview(gid) {
      const games = await fetchGames();
      if (!games) { kit.toast("The games server is offline."); return; }
      const g = games.find(x => x.gid === gid);
      if (!g) { kit.toast("That game is too old: the record book keeps the last 40."); return; }
      if (g.rv) return reviewPanel(g);
      const p = kit.panel({ title: `Reviewing ${g.white} vs ${g.black}`, html: `<p>Stockfish is going over every move. This takes about a second for every two moves.</p><div class="cr-bar"><i></i></div><p class="cr-note cr-pct">0%</p>` });
      const bar = p.el.querySelector(".cr-bar i"), pct = p.el.querySelector(".cr-pct");
      const pr = startReview(g.gid, g.fen0, g.moves);
      const job = reviewing.get(g.gid);
      if (job) job.onProgress = (d, n) => { bar.style.width = (d / n * 100) + "%"; pct.textContent = Math.round(d / n * 100) + "%"; };
      const ok = await pr;
      if (!p.el.isConnected) return;
      p.close();
      if (ok) { const again = (await fetchGames()) || []; const done = again.find(x => x.gid === gid); if (done && done.rv) reviewPanel(done); }
    }

    function reviewPanel(g) {
      const rv = g.rv;
      const game = new Chess(g.fen0 || START);
      const boards = [game.board()], sans = [], bestSan = [""], fromTo = [null];
      for (let k = 0; k < g.moves.length; k++) {
        const legal = game.moves(), best = rv.plies[k] && rv.plies[k][1];
        const b = best && legal.find(m => m.uci === best);
        bestSan[k] = b ? b.san : "";
        const san = game.move(g.moves[k]);
        if (!san) break;
        sans.push(san); boards.push(game.board()); fromTo.push([g.moves[k].slice(0, 2), g.moves[k].slice(2, 4)]);
      }
      const n = sans.length;
      const evalAt = p => p === 0 ? (rv.first ? rv.first[0] : 0) : rv.plies[p - 1][0];
      const wc = cp => cp == null ? 50 : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1000, Math.min(1000, cp)))) - 1);
      const blackFirst = (g.fen0 || START).split(" ")[1] === "b";
      const startNo = +((g.fen0 || START).split(" ")[5]) || 1;
      const moverOf = k => ((k % 2 === 1) !== blackFirst) ? "b" : "w";
      const moveNo = k => `${startNo + Math.floor((k + (blackFirst ? 1 : 0)) / 2)}${moverOf(k) === "w" ? "." : "..."}`;
      const flip = g.mine === "b";
      const scoreText = cp => cp == null ? "?" : Math.abs(cp) >= 9000 ? (cp > 0 ? `White mates in ${10000 - cp}` : `Black mates in ${10000 + cp}`).replace(/ in 0$/, "") : `${cp > 0 ? "+" : ""}${(cp / 100).toFixed(1)}`;
      const card = c => {
        const s = rv[c];
        return `<div class="cr-rv-card"><div class="cr-rv-who"><span class="cr-dot ${c}"></span>${esc(c === "w" ? g.white : g.black)}</div>
          <div class="cr-rv-big">${s.acc != null ? Math.round(s.acc) : "-"}<small>% accuracy</small></div>
          <div class="cr-rv-tags">${["x", "m", "i", "b"].map(k => `<span style="--c:${CLS[k][2]}" title="${CLS[k][1]}"><b>${CLS[k][0]}</b> ${k === "b" ? s.best : s[k]} ${k === "b" ? (s.best === 1 ? "best move" : "best moves") : CLS[k][1].toLowerCase() + (s[k] !== 1 ? "s" : "")}</span>`).join("").replace(/inaccuracys/, "inaccuracies")}</div></div>`;
      };
      let list = "";
      for (let k = 0; k < n; k++) {
        if (moverOf(k) === "w" || k === 0) list += `<span class="n">${moveNo(k).replace("...", "...")}</span>`;
        if (k === 0 && blackFirst) list += `<span></span>`;
        const c = rv.plies[k][2];
        list += `<button data-p="${k + 1}" class="cr-mv ${c ? "c-" + c : ""}">${esc(sans[k])}${c && c !== "b" ? `<b>${CLS[c][0]}</b>` : ""}</button>`;
      }
      const p = kit.panel({ title: `Game review: ${g.white} vs ${g.black}`, wide: true, onClose: () => removeEventListener("keydown", onKeyRv, true), html: `
        <div class="cr-rv">
          <div class="cr-rv-cards">${card("w")}${card("b")}</div>
          <div class="cr-rv-graph"><canvas height="110"></canvas><div class="cr-rv-tip" hidden></div></div>
          <div class="cr-rv-main">
            <div class="cr-rv-boardbox"><canvas class="cr-rv-board" width="560" height="560"></canvas>
              <div class="cr-row cr-rv-nav"><button data-nav="first" title="Start">⏮</button><button data-nav="prev" title="Back (←)">◀</button>
              <button data-nav="next" title="Forward (→)">▶</button><button data-nav="last" title="End">⏭</button><button data-nav="bad">Next mistake</button></div></div>
            <div class="cr-rv-side"><div class="cr-rv-say"></div><div class="cr-rv-moves">${list}</div></div>
          </div>
          <p class="cr-note">Scored by Stockfish 19. Accuracy and win chance use Lichess's formulas. A move is an inaccuracy, mistake or blunder when it throws away 10, 20 or 30% of your chance to win. Reviewed in ${esc(rv.by || "someone")}'s browser.</p>
        </div>` });
      const root = p.el, graph = root.querySelector(".cr-rv-graph canvas"), tip = root.querySelector(".cr-rv-tip");
      const boardC = root.querySelector(".cr-rv-board"), say = root.querySelector(".cr-rv-say"), movesEl = root.querySelector(".cr-rv-moves");
      let cur = n;
      // the win-chance graph: White's chance after each move, dots on the mistakes
      const drawGraph = () => {
        const dpr = Math.min(2, devicePixelRatio || 1), w = graph.clientWidth || 600, h = 110;
        graph.width = w * dpr; graph.height = h * dpr;
        const c = graph.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.fillStyle = "#1b1715"; c.fillRect(0, 0, w, h);
        const X = p0 => n ? 4 + (w - 8) * p0 / n : w / 2, Y = v => h - 4 - (h - 8) * v / 100;
        c.beginPath(); c.moveTo(X(0), h);
        for (let q = 0; q <= n; q++) c.lineTo(X(q), Y(wc(evalAt(q))));
        c.lineTo(X(n), h); c.closePath(); c.fillStyle = "#e9dcc0"; c.fill();
        c.strokeStyle = "rgba(201,164,90,.55)"; c.lineWidth = 1; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(0, Y(50)); c.lineTo(w, Y(50)); c.stroke(); c.setLineDash([]);
        c.strokeStyle = "#c9a45a"; c.lineWidth = 2; c.beginPath(); c.moveTo(X(cur), 0); c.lineTo(X(cur), h); c.stroke();
        for (let k = 0; k < n; k++) {
          const cl = rv.plies[k][2];
          if (!cl || cl === "b") continue;
          c.beginPath(); c.arc(X(k + 1), Y(wc(evalAt(k + 1))), 5, 0, Math.PI * 2);
          c.fillStyle = CLS[cl][2]; c.fill(); c.lineWidth = 2; c.strokeStyle = "#1b1715"; c.stroke();
        }
        return { X, w };
      };
      const plyAtX = x => { const w = graph.clientWidth || 600; return Math.max(0, Math.min(n, Math.round((x - 4) / (w - 8) * n))); };
      graph.addEventListener("pointermove", e => {
        const q = plyAtX(e.offsetX);
        tip.hidden = false;
        tip.style.left = Math.min(e.offsetX + 12, (graph.clientWidth || 600) - 170) + "px";
        tip.textContent = q === 0 ? `Start: ${scoreText(evalAt(0))}` : `${moveNo(q - 1)} ${sans[q - 1]}${rv.plies[q - 1][2] && rv.plies[q - 1][2] !== "b" ? CLS[rv.plies[q - 1][2]][0] : ""}  ${scoreText(evalAt(q))} · White ${Math.round(wc(evalAt(q)))}%`;
      });
      graph.addEventListener("pointerleave", () => { tip.hidden = true; });
      graph.addEventListener("click", e => go(plyAtX(e.offsetX)));
      const drawBoard = () => {
        const c = boardC.getContext("2d"), S = boardC.width, q = S / 8;
        const at = sq => { const f = sq.charCodeAt(0) - 97, r = 7 - (sq.charCodeAt(1) - 49); return flip ? [7 - f, 7 - r] : [f, r]; };
        for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { c.fillStyle = (r + f) % 2 ? "#8b5a36" : "#ecd9b2"; c.fillRect(f * q, r * q, q, q); }
        const ft = fromTo[cur], cls = cur ? rv.plies[cur - 1][2] : "";
        if (ft) for (const sq of ft) { const [f, r] = at(sq); c.fillStyle = cls && cls !== "b" ? CLS[cls][2] + "88" : "rgba(255,214,102,.45)"; c.fillRect(f * q, r * q, q, q); }
        c.textAlign = "center"; c.textBaseline = "middle"; c.font = `${q * 0.82}px "Segoe UI Symbol", "Noto Sans Symbols 2", "DejaVu Sans", serif`;
        boards[cur].forEach(row => row.forEach(pc => {
          if (!pc) return;
          const [f, r] = at(pc.square), x = f * q + q / 2, y = r * q + q * 0.54;
          c.lineWidth = q * 0.06; c.strokeStyle = pc.color === "w" ? "#2a1a10" : "#f6ead0"; c.fillStyle = pc.color === "w" ? "#fffaf0" : "#16120f";
          c.strokeText(PIECE_GLYPH[pc.type], x, y); c.fillText(PIECE_GLYPH[pc.type], x, y);
        }));
        // the move Stockfish wanted instead (green arrow), for anything worse than an inaccuracy-free move
        const best = cur ? rv.plies[cur - 1][1] : "";
        if (best && cls && cls !== "b") {
          const [f1, r1] = at(best.slice(0, 2)), [f2, r2] = at(best.slice(2, 4));
          const x1 = f1 * q + q / 2, y1 = r1 * q + q / 2, x2 = f2 * q + q / 2, y2 = r2 * q + q / 2, a = Math.atan2(y2 - y1, x2 - x1);
          c.strokeStyle = c.fillStyle = "rgba(60,200,120,.85)"; c.lineWidth = q * 0.16; c.lineCap = "round";
          c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2 - Math.cos(a) * q * 0.3, y2 - Math.sin(a) * q * 0.3); c.stroke();
          c.beginPath(); c.moveTo(x2, y2); c.lineTo(x2 - Math.cos(a - 0.5) * q * 0.45, y2 - Math.sin(a - 0.5) * q * 0.45); c.lineTo(x2 - Math.cos(a + 0.5) * q * 0.45, y2 - Math.sin(a + 0.5) * q * 0.45); c.closePath(); c.fill();
        }
      };
      const sayText = () => {
        if (cur === 0) return `<b>Start.</b> Stockfish: ${scoreText(evalAt(0))}. Use ◀ ▶ (or the arrow keys), click a move, or click the graph.`;
        const k = cur - 1, cl = rv.plies[k][2], who = moverOf(k) === "w" ? g.white : g.black;
        const head = `<b>${moveNo(k)} ${esc(sans[k])}</b> by ${esc(who)}`;
        const swing = `${scoreText(evalAt(k))} → ${scoreText(evalAt(cur))}`;
        if (cl === "b") return `${head}: <span style="color:${CLS.b[2]}">Stockfish's own choice.</span> ${swing}`;
        if (!cl) return `${head}. ${swing}${bestSan[k] ? `. Stockfish liked ${esc(bestSan[k])}` : ""}`;
        return `${head}: <span style="color:${CLS[cl][2]}">${CLS[cl][1].toLowerCase()} ${CLS[cl][0]}</span>. ${swing}.${bestSan[k] ? ` Best was <b style="color:${CLS.b[2]}">${esc(bestSan[k])}</b> (green arrow).` : ""}`;
      };
      const go = q => {
        cur = Math.max(0, Math.min(n, q));
        drawGraph(); drawBoard();
        say.innerHTML = sayText();
        movesEl.querySelectorAll(".cr-mv.on").forEach(b => b.classList.remove("on"));
        const b = movesEl.querySelector(`[data-p="${cur}"]`);
        if (b) { b.classList.add("on"); b.scrollIntoView({ block: "nearest" }); }
      };
      const nextBad = () => { for (let k = cur; k < n; k++) if (["x", "m"].includes(rv.plies[k][2])) return go(k + 1); for (let k = 0; k < n; k++) if (["x", "m"].includes(rv.plies[k][2])) return go(k + 1); kit.toast("No mistakes or blunders in this game."); };
      root.addEventListener("click", e => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.p) go(+b.dataset.p);
        const nav = b.dataset.nav;
        if (nav === "first") go(0); else if (nav === "prev") go(cur - 1); else if (nav === "next") go(cur + 1); else if (nav === "last") go(n); else if (nav === "bad") nextBad();
      });
      function onKeyRv(e) {
        if (!root.isConnected) { removeEventListener("keydown", onKeyRv, true); return; }
        if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); go(cur - 1); }
        if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); go(cur + 1); }
      }
      addEventListener("keydown", onKeyRv, true);
      // start on the first blunder or mistake, if there is one
      const firstBad = rv.plies.findIndex(x => x[2] === "x" || x[2] === "m");
      requestAnimationFrame(() => go(firstBad >= 0 ? firstBad + 1 : n));
    }

    // ---- Progress: each player's accuracy over time, from their reviewed games --------------------------------------------
    async function progressPanel(id) {
      id = id || me().id;
      let player = null;
      try { player = (await (await fetch(`${kit.live.SERVER}/api/acechess/lookup/player?id=${encodeURIComponent(id)}`, { cache: "no-store" })).json()).player; }
      catch { kit.toast("The games server is offline."); return; }
      const people = new Map(((N.st && N.st.top) || []).map(r => [r.id, r.name]));
      if (player) people.set(player.id, player.name);
      if (!people.has(me().id) && N.st && N.st.me) people.set(me().id, N.st.me.name);
      const pick = people.size > 1 ? `<select class="cr-who">${[...people].map(([q, nm]) => `<option value="${esc(q)}" ${q === id ? "selected" : ""}>${esc(nm)}${q === me().id ? " (you)" : ""}</option>`).join("")}</select>` : "";
      const hist = ((player && player.hist) || []).filter(h => h.acc != null);
      const title = player ? `${player.name}'s chess progress` : "Chess progress";
      if (!hist.length) {
        kit.panel({ title, html: `${pick ? `<div class="cr-row">${pick}</div>` : ""}<p>${player ? "No reviewed games yet." : "You haven't finished a game in the Chess Room yet."} Finish a game at any table and Stockfish reviews it straight after. Your accuracy, blunders and best games build up here.</p>` });
        bindPick();
        return;
      }
      const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
      const last10 = hist.slice(-10), prev10 = hist.slice(-20, -10);
      const accNow = avg(last10.map(h => h.acc)), accBefore = avg(prev10.map(h => h.acc));
      const blNow = avg(last10.map(h => h.x)), blBefore = avg(prev10.map(h => h.x));
      const bestGame = hist.reduce((b, h) => (!b || h.acc > b.acc ? h : b), null);
      const split = f => { const a = hist.filter(f).map(h => h.acc); return a.length ? `${Math.round(avg(a))}% <small>(${a.length})</small>` : "-"; };
      const delta = (now, before, good, unit) => before == null ? `<small>Shows the change once you've played ${hist.length < 19 ? `${20 - hist.length} more games` : "1 more game"}</small>`
        : `<small class="${(now - before) * good > 0.05 ? "up" : (now - before) * good < -0.05 ? "down" : ""}">${now - before > 0 ? "▲" : now - before < 0 ? "▼" : "="} ${Math.abs(now - before).toFixed(1)}${unit} on the 10 before</small>`;
      const resText = { w: "Won", l: "Lost", d: "Draw" };
      const p = kit.panel({ title, wide: true, html: `
        ${pick ? `<div class="cr-row">${pick}</div>` : ""}
        <div class="cr-pg-tiles">
          <div><span>Accuracy, last 10 games</span><b>${Math.round(accNow)}%</b>${delta(accNow, accBefore, 1, " pts")}</div>
          <div><span>Blunders a game, last 10</span><b>${blNow.toFixed(1)}</b>${delta(blNow, blBefore, -1, "")}</div>
          <div><span>Best game</span><b>${Math.round(bestGame.acc)}%</b><small>vs ${esc(bestGame.opp)}, ${new Date(bestGame.at * 1000).toLocaleDateString()}</small></div>
          <div><span>Reviewed games</span><b>${hist.length}</b><small>${player.w}W ${player.d}D ${player.l}L in all</small></div>
        </div>
        <div class="cr-pg-chart"><canvas height="170"></canvas><div class="cr-rv-tip" hidden></div></div>
        <p class="cr-note">Each dot is one game's accuracy (<span style="color:#7dd3a8">●</span> won, <span style="color:#ff8a96">●</span> lost, <span style="color:#c3ccd8">●</span> drawn). The gold line is the average of the last 5 games. Hover a dot for the game; click it to open its review.</p>
        <div class="cr-pg-split"><span>As White <b>${split(h => h.c === "w")}</b></span><span>As Black <b>${split(h => h.c === "b")}</b></span>
          <span>Against people <b>${split(h => !h.bot)}</b></span><span>Against bots <b>${split(h => h.bot)}</b></span></div>
        <h4>Recent games</h4>
        <div class="cr-games">${hist.slice(-12).reverse().map(h => `<div class="cr-game"><span>${resText[h.res] || ""} vs ${esc(h.opp)}${h.bot ? " ⚙" : ""}</span><b>${Math.round(h.acc)}%</b>
          <span class="cr-when">${esc(countsText(h))}</span><button data-gid="${h.gid}">Review</button></div>`).join("")}</div>` });
      bindPick();
      const cv = p.el.querySelector(".cr-pg-chart canvas"), tip = p.el.querySelector(".cr-pg-chart .cr-rv-tip");
      const pts = hist.slice(-60);
      const geo = () => { const w = cv.clientWidth || 600, h = 170, L0 = 34, R0 = 10, T0 = 10, B0 = 22; return { w, h, X: k => L0 + (w - L0 - R0) * (pts.length > 1 ? k / (pts.length - 1) : 0.5), Y: v => T0 + (h - T0 - B0) * (1 - v / 100) }; };
      const draw = hover => {
        const dpr = Math.min(2, devicePixelRatio || 1), { w, h, X, Y } = geo();
        cv.width = w * dpr; cv.height = h * dpr;
        const c = cv.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
        c.font = "12px Rajdhani, sans-serif"; c.fillStyle = "#8b95a3"; c.textAlign = "right"; c.textBaseline = "middle";
        for (const v of [0, 25, 50, 75, 100]) { c.strokeStyle = "rgba(255,255,255,.07)"; c.lineWidth = 1; c.beginPath(); c.moveTo(34, Y(v)); c.lineTo(w - 10, Y(v)); c.stroke(); c.fillText(v + "%", 28, Y(v)); }
        c.textAlign = "left"; c.fillText(new Date(pts[0].at * 1000).toLocaleDateString(), 34, h - 8);
        c.textAlign = "right"; c.fillText(new Date(pts[pts.length - 1].at * 1000).toLocaleDateString(), w - 10, h - 8);
        c.strokeStyle = "#c9a45a"; c.lineWidth = 2; c.beginPath();
        pts.forEach((_, k) => { const a = avg(pts.slice(Math.max(0, k - 4), k + 1).map(x => x.acc)); k ? c.lineTo(X(k), Y(a)) : c.moveTo(X(k), Y(a)); });
        c.stroke();
        pts.forEach((x, k) => {
          c.beginPath(); c.arc(X(k), Y(x.acc), k === hover ? 6 : 4, 0, Math.PI * 2);
          c.fillStyle = x.res === "w" ? "#7dd3a8" : x.res === "l" ? "#ff8a96" : "#c3ccd8"; c.fill(); c.lineWidth = 2; c.strokeStyle = "#0a0d14"; c.stroke();
        });
      };
      const nearest = e => { const { X } = geo(); let b = 0, bd = 1e9; pts.forEach((_, k) => { const d = Math.abs(X(k) - e.offsetX); if (d < bd) { bd = d; b = k; } }); return bd < 24 ? b : -1; };
      cv.addEventListener("pointermove", e => {
        const k = nearest(e); draw(k);
        if (k < 0) { tip.hidden = true; return; }
        const x = pts[k]; tip.hidden = false; tip.style.left = Math.min(e.offsetX + 12, (cv.clientWidth || 600) - 190) + "px";
        tip.textContent = `${resText[x.res]} vs ${x.opp} · ${Math.round(x.acc)}% · ${countsText(x)} · ${new Date(x.at * 1000).toLocaleDateString()}`;
      });
      cv.addEventListener("pointerleave", () => { tip.hidden = true; draw(-1); });
      cv.addEventListener("click", e => { const k = nearest(e); if (k >= 0) openReview(pts[k].gid); });
      p.el.addEventListener("click", e => { const b = e.target.closest("[data-gid]"); if (b) openReview(+b.dataset.gid); });
      requestAnimationFrame(() => draw(-1));
      function bindPick() {
        const s = document.querySelector(".panel-wrap .cr-who");
        if (s) s.addEventListener("change", () => progressPanel(s.value));
      }
    }

    // ---- Wall screens ----------------------------------------------------------------------------------------------------
    function featured() {
      if (!N.st) return 0;
      const ts = N.st.tables;
      const live = ts.map((t, i) => [t, i]).filter(([t]) => t.status === "playing");
      if (live.length) {
        const humans = live.filter(([t]) => [t.white, t.black].some(s => s && s.kind === "human"));
        return (humans.length ? humans : live)[0][1];
      }
      let best = 0, at = -1;
      ts.forEach((t, i) => { if (t.ended && t.ended > at) { at = t.ended; best = i; } });
      return best;
    }
    function drawBroadcast(c, w, h) {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#0e1320"); g.addColorStop(1, "#06080d");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      const u = w / 1600;
      c.textBaseline = "middle";
      if (!N.st) { c.fillStyle = "#c9a45a"; c.font = `700 ${64 * u}px Rajdhani, sans-serif`; c.textAlign = "center"; c.fillText("ACE CHESS ROOM", w / 2, h / 2); return; }
      const i = featured(), t = N.st.tables[i], l = L[i], game = l.game;
      // board on the left
      const bs = h * 0.86, bx = h * 0.07, by = h * 0.07, q = bs / 8;
      for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { c.fillStyle = (r + f) % 2 ? "#8b5a36" : "#ecd9b2"; c.fillRect(bx + f * q, by + r * q, q, q); }
      const last = game.ucis[game.ucis.length - 1];
      if (last) for (const sq of [last.slice(0, 2), last.slice(2, 4)]) { const f = sq.charCodeAt(0) - 97, r = 7 - (sq.charCodeAt(1) - 49); c.fillStyle = "rgba(255,214,102,.45)"; c.fillRect(bx + f * q, by + r * q, q, q); }
      c.textAlign = "center"; c.font = `${q * 0.82}px "Segoe UI Symbol", "Noto Sans Symbols 2", "DejaVu Sans", serif`;
      game.board().forEach((row, r) => row.forEach((p, f) => {
        if (!p) return;
        const x = bx + f * q + q / 2, y = by + r * q + q * 0.54;
        c.lineWidth = q * 0.06; c.strokeStyle = p.color === "w" ? "#2a1a10" : "#f6ead0";
        c.fillStyle = p.color === "w" ? "#fffaf0" : "#16120f";
        c.strokeText(PIECE_GLYPH[p.type], x, y); c.fillText(PIECE_GLYPH[p.type], x, y);
      }));
      // the side panel
      const px = bx + bs + h * 0.08, pw = w - px - h * 0.06;
      c.textAlign = "left";
      c.fillStyle = "#c9a45a"; c.font = `700 ${54 * u}px Rajdhani, sans-serif`;
      c.fillText(`${t.status === "playing" ? "LIVE" : t.status === "over" ? "FINAL" : "NEXT UP"} · ${tables[i].name.toUpperCase()}`, px, h * 0.1);
      const ck = clocks(t);
      const row = (side, y) => {
        const seat = t[side === "w" ? "white" : "black"], on = t.status === "playing" && game.turn() === side;
        c.fillStyle = on ? "rgba(201,164,90,.18)" : "rgba(255,255,255,.04)";
        c.fillRect(px, y - 56 * u, pw, 112 * u);
        c.fillStyle = side === "w" ? "#f6ead0" : "#1b1715"; c.strokeStyle = "#c9a45a"; c.lineWidth = 3 * u;
        c.beginPath(); c.arc(px + 40 * u, y, 22 * u, 0, Math.PI * 2); c.fill(); c.stroke();
        c.fillStyle = "#fff"; c.font = `700 ${66 * u}px Rajdhani, sans-serif`;
        c.fillText(seat ? `${seat.name}${seat.kind === "bot" ? "  ⚙" : ""}` : "Empty chair", px + 80 * u, y + 2 * u);
        if (t.tc) { c.textAlign = "right"; c.font = `700 ${68 * u}px "Courier New", monospace`; c.fillStyle = on ? "#7dffb0" : "#8b95a3"; c.fillText(clockText(ck[side]), px + pw - 20 * u, y + 4 * u); c.textAlign = "left"; }
      };
      row("b", h * 0.25); row("w", h * 0.41);
      c.fillStyle = "#dfe6f2"; c.font = `600 ${54 * u}px Rajdhani, sans-serif`;
      c.fillText(statusLine(i), px, h * 0.54, pw);
      // the opening, once the game is in the book
      const opening = openingOf(i);
      if (opening) { c.fillStyle = "#c9a45a"; c.font = `500 ${42 * u}px Rajdhani, sans-serif`; c.fillText(opening, px, h * 0.615, pw); }
      // the last five moves each side, numbered from the start position (a game from a FEN can start on move 30, or with
      // Black to move)
      c.font = `500 ${48 * u}px Rajdhani, sans-serif`; c.fillStyle = "#9aa6b6";
      const sans = game.sans, fen0 = t.fen0 || START;
      const blackFirst = fen0.split(" ")[1] === "b", no0 = +fen0.split(" ")[5] || 1;
      const lines = [];
      for (let k = 0; k < sans.length; k++) {
        const ply = k + (blackFirst ? 1 : 0), no = no0 + Math.floor(ply / 2);
        if (ply % 2 === 0) lines.push(`${no}. ${sans[k]}`);
        else if (k === 0) lines.push(`${no}... ${sans[k]}`);
        else lines[lines.length - 1] += `  ${sans[k]}`;
      }
      let y = h * (opening ? 0.7 : 0.65);
      for (const line of lines.slice(-5)) { if (y > h * 0.95) break; c.fillText(line, px, y, pw); y += 58 * u; }
      if (!sans.length && t.status === "idle") { c.fillText("Sit down at a table to play.", px, y, pw); c.fillText("Bots are waiting.", px, y + 58 * u, pw); }
    }
    function drawRecords(c, w, h) {
      c.fillStyle = "#0b0e15"; c.fillRect(0, 0, w, h);
      c.strokeStyle = "#c9a45a"; c.lineWidth = 8; c.strokeRect(12, 12, w - 24, h - 24);
      c.textAlign = "center"; c.textBaseline = "middle";
      c.fillStyle = "#c9a45a"; c.font = "700 70px Rajdhani, sans-serif"; c.fillText("THE RECORD BOOK", w / 2, 74);
      c.textAlign = "left"; c.font = "600 40px Rajdhani, sans-serif";
      const top = (N.st && N.st.top) || [];
      c.fillStyle = "#8b95a3"; c.fillText("PLAYER", 50, 140); c.textAlign = "right"; c.fillText("W   D   L", w - 50, 140); c.textAlign = "left";
      if (!top.length) { c.fillStyle = "#dfe6f2"; c.fillText("No games yet. Be the first.", 50, 196); }
      top.slice(0, 5).forEach((r, k) => {
        const y = 196 + k * 54;
        c.fillStyle = k === 0 ? "#ffd27a" : "#dfe6f2";
        c.fillText(`${k + 1}. ${r.name}`, 50, y);
        c.textAlign = "right"; c.fillText(`${r.w}   ${r.d}   ${r.l}`, w - 50, y); c.textAlign = "left";
      });
      const recent = (N.st && N.st.recent) || [];
      c.fillStyle = "#8b95a3"; c.font = "600 40px Rajdhani, sans-serif"; c.fillText("LATEST RESULTS", 50, 480); c.textAlign = "right"; c.fillText("ACCURACY", w - 50, 480); c.textAlign = "left";
      c.font = "500 36px Rajdhani, sans-serif";
      if (!recent.length) { c.fillStyle = "#6f7a88"; c.fillText("Finished games show up here.", 50, 530); }
      recent.slice(0, 4).forEach((g, k) => {
        c.fillStyle = "#c3ccd8";
        c.fillText(`${g.white}  ${g.result === "1-0" ? "1-0" : g.result === "0-1" ? "0-1" : "\u00BD-\u00BD"}  ${g.black}`, 50, 530 + k * 46, w - 300);
        if (g.acc) { c.textAlign = "right"; c.fillStyle = "#8b95a3"; c.fillText(g.acc.map(a => a == null ? "-" : Math.round(a) + "%").join(" / "), w - 50, 530 + k * 46); c.textAlign = "left"; }
      });
    }
    function drawBots(c, w, h) {
      c.fillStyle = "#0b0e15"; c.fillRect(0, 0, w, h);
      c.strokeStyle = "#62b6ff"; c.lineWidth = 6; c.strokeRect(10, 10, w - 20, h - 20);
      c.textAlign = "center"; c.textBaseline = "middle";
      c.fillStyle = "#9fd0ff"; c.font = "700 70px Rajdhani, sans-serif"; c.fillText("THE BOTS", w / 2, 74);
      const list = N.bots;
      const rowH = Math.min(52, (h - 200) / Math.max(1, Math.min(14, list.length)));
      c.font = `600 ${Math.round(rowH * 0.66)}px Rajdhani, sans-serif`;
      list.slice(0, 14).forEach((b, k) => {
        const y = 150 + k * rowH;
        c.textAlign = "left"; c.fillStyle = b.color || "#fff"; c.fillText(b.name, 50, y);
        const bw = (w - 420) * Math.min(1, (b.elo || 1200) / 3100);
        c.fillStyle = "rgba(255,255,255,.08)"; c.fillRect(330, y - rowH * 0.25, w - 420, rowH * 0.5);
        c.fillStyle = b.color || "#fff"; c.globalAlpha = 0.75; c.fillRect(330, y - rowH * 0.25, bw, rowH * 0.5); c.globalAlpha = 1;
        c.textAlign = "right"; c.fillStyle = "#c3ccd8"; c.fillText(b.elo ? `~${b.elo}` : "", w - 40, y);
      });
      c.textAlign = "center"; c.fillStyle = "#8b95a3"; c.font = "500 34px Rajdhani, sans-serif";
      c.fillText(EXPORT ? "Sit at a table and put one in the other chair" : "Walk up and press E (or click) to import your own bot", w / 2, h - 50);
    }

    // ---- Keys: V switches player / top view while you sit ------------------------------------------------------------------
    const onKey = e => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable)) return;
      if (document.querySelector(".panel-wrap") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "v" && seated) { e.preventDefault(); viewMode = viewMode === "top" ? "player" : "top"; playerView(); }
      // at a table: ← → look back through the moves (only your board changes), Esc cancels a premove/selection or
      // comes back to the live game
      const i = nearTable();
      if (i == null || !N.st) return;
      const l = L[i];
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        if (!seated && !view) return;                 // walking about: the arrow keys turn the camera
        e.preventDefault(); e.stopPropagation();
        lookBack(i, (l.view ?? l.game.ucis.length) + (e.key === "ArrowLeft" ? -1 : 1));
      }
      if (e.key === "Escape" && (l.pre || l.sel || l.view != null)) {
        e.preventDefault(); e.stopPropagation();
        if (l.view != null) lookBack(i, null);
        l.pre = null; l.sel = null; l.promo = null;
        paintHighlights(i); hud.render();
      }
    };

    // ---- Coming and going ---------------------------------------------------------------------------------------------------
    kit.onEnter(() => {
      N.here = true;
      if (!hud.el.isConnected) document.body.appendChild(hud.el);
      addEventListener("keydown", onKey, true);        // capture: the arrows/Esc here mustn't also turn or drop the camera
      if (!EXPORT) connect();
      else if (!N.st) onState({ now: Date.now() / 1000, top: [], me: null, recent: [], people: {},     // three empty tables, set up
        tables: TABLE_DEFS.map(() => ({ n: 0, white: null, black: null, status: "idle", fen0: START, moves: [], tc: null, left: [0, 0], since: null, result: null, reason: null, mine: null })) });
      E.botList().then(list => { N.bots = list; botWall.redraw(); });
      loadOpenings();
      hud.render();
    });
    kit.onLeave(() => {
      N.here = false;
      removeEventListener("keydown", onKey, true);
      hud.el.remove();
      endView();
      stopAllEval();
      stopReviews();
      E.closeBots();
      thinking.clear();
      if (N.socket) { N.socket.disconnect(); N.socket = null; }
      N.st = null;
      seated = null;
      L.forEach(l => { l.n = -1; l.len = -1; });
    });

    let clockT = 0, bcastT = 0, botT = 0;
    kit.onFrame((dt) => {
      for (const T of tables) T.set.tick(dt);
      clockT += dt; bcastT += dt; botT += dt;
      if (clockT > 0.1 && N.st) {
        clockT = 0;
        N.st.tables.forEach((t, i) => {
          const ck = clocks(t), T = tables[i];
          if (!kit.inView(T.set.board, 14)) return;
          T.set.setClock({ w: ck.w, b: ck.b, turn: L[i].game.turn(), live: t.status === "playing" });
          T.set.drawClock();
        });
        hud.tick();
      }
      if (bcastT > 0.5) { bcastT = 0; if (kit.inView(bcast.mesh, 30)) bcast.redraw(); }
      if (botT > 1) { botT = 0; runBots(); }
    });
  },
};

// ---- Textures ---------------------------------------------------------------------------------------------------------------
// a potted plant from plain shapes, for the map export (the furniture-kit model comes out as a stack of blocks)
function plantShapes(kit, x, z, k) {
  const { THREE } = kit;
  kit.cyl({ x, z, r: 0.2 * k, rTop: 0.25 * k, h: 0.5 * k, sides: 16, color: "#5a3a26" });
  kit.cyl({ x, z, y: 0.5 * k, r: 0.26 * k, h: 0.05 * k, sides: 16, color: "#3a2618" });
  kit.cyl({ x, z, y: 0.48 * k, r: 0.22 * k, h: 0.04 * k, sides: 16, color: "#2a1c12" });
  const leaf = kit.mat("#3f8a68"), leaf2 = kit.mat("#5aa884");
  for (let i = 0; i < 14; i++) {                      // long upright leaves, leaning out a little
    const a = i / 14 * Math.PI * 2 + (i % 2) * 0.25, lean = 0.1 + (i % 3) * 0.08, len = (0.65 + ((i * 7) % 5) * 0.1) * k;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.06 * k, len, 6), i % 2 ? leaf : leaf2);
    m.position.set(x + Math.cos(a) * (0.06 * k + lean * len * 0.5), 0.52 * k + len / 2 * Math.cos(lean), z + Math.sin(a) * (0.06 * k + lean * len * 0.5));
    m.rotation.set(Math.sin(a) * lean, 0, -Math.cos(a) * lean);
    kit.add(m);
  }
  kit.block({ x, z, w: 0.7, d: 0.7, h: 2 });
}
function inlayTex(THREE) {
  // an 8x8 board of maple and walnut squares with a brass border, set into the dais
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#8a6a3a"; g.fillRect(0, 0, 512, 512);
  g.fillStyle = "#2a1a10"; g.fillRect(12, 12, 488, 488);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    g.fillStyle = (i + j) % 2 ? "#4a2e1c" : "#a07c50";
    g.fillRect(24 + i * 58, 24 + j * 58, 58, 58);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function woodTex(THREE) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 256;
  const x = c.getContext("2d");
  x.fillStyle = "#4a2c18"; x.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 40; k++) {
    x.strokeStyle = `rgba(${k % 2 ? "25,12,5" : "120,80,45"},${0.08 + (k % 5) * 0.02})`;
    x.lineWidth = 1 + (k % 3);
    x.beginPath(); const y = k * 6.4; x.moveTo(0, y);
    for (let s = 1; s <= 8; s++) x.lineTo(s * 32, y + Math.sin(k + s * 0.9) * 3);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])); }

function css() {
  if (document.getElementById("cr-css")) return;
  const s = document.createElement("style");
  s.id = "cr-css";
  s.textContent = `
.cr-hud{position:fixed;right:max(12px,env(safe-area-inset-right));top:72px;z-index:30;width:320px;max-width:calc(100vw - 24px);font:500 14px/1.35 Rajdhani,system-ui,sans-serif;color:#e8edf5}
.cr-card{background:rgba(10,13,20,.86);border:1px solid rgba(201,164,90,.45);border-radius:14px;padding:10px 12px;box-shadow:0 10px 30px rgba(0,0,0,.45);backdrop-filter:blur(6px)}
.cr-card p{margin:6px 0 8px;color:#c3ccd8}
.cr-head{display:flex;justify-content:space-between;align-items:baseline}.cr-head b{color:#ffd27a;font-size:17px;letter-spacing:.5px}.cr-head span{color:#8b95a3}
.cr-status{margin:4px 0 8px;color:#dfe6f2;font-weight:600}
.cr-seat{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:9px;background:rgba(255,255,255,.04);margin:4px 0;transition:background .3s}
.cr-seat.on{background:rgba(201,164,90,.18)}
.cr-dot{width:14px;height:14px;border-radius:50%;flex:none;border:2px solid #c9a45a}.cr-dot.w{background:#f6ead0}.cr-dot.b{background:#1b1715}
.cr-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}.cr-name em{color:#8b95a3;font-weight:500}.cr-empty{color:#8b95a3;font-weight:500}
.cr-bot{font-style:normal;font-size:10px;background:#62b6ff;color:#06101c;border-radius:4px;padding:1px 4px;margin-right:5px;vertical-align:2px}
.cr-btns{display:flex;gap:4px}
.cr-clock{font:700 17px "Courier New",monospace;background:#14171c;border-radius:6px;padding:2px 7px;color:#8b95a3}.cr-clock.run{color:#7dffb0;background:#123020}.cr-clock.low.run{color:#ff6b7a;background:#3a0d12}
.cr-mid{display:flex;gap:8px;margin:4px 0}
.cr-evalbar{width:10px;border-radius:5px;background:#1b1715;position:relative;overflow:hidden;flex:none}.cr-evalbar.off{display:none}
.cr-evalfill{position:absolute;left:0;right:0;bottom:0;height:50%;background:#f6ead0;transition:height .4s}
.cr-moves{flex:1;max-height:118px;overflow:auto;display:grid;grid-template-columns:30px 1fr 1fr;gap:1px 6px;font-size:14px;padding:4px 6px;background:rgba(255,255,255,.03);border-radius:8px}
.cr-moves .n{color:#6f7a88}.cr-moves .last{color:#ffd27a;font-weight:700}.cr-moves em{grid-column:1/-1;color:#6f7a88}
.cr-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}
.cr-hud button,.cr-hud select,.panel .cr-row button,.panel .cr-game button,.cr-file{font:600 13px Rajdhani,system-ui,sans-serif;color:#e8edf5;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:4px 9px;cursor:pointer}
.cr-hud button:hover,.cr-file:hover{background:rgba(255,255,255,.16)}
.cr-hud button.go,.panel button.go{background:#c9a45a;color:#1b1307;border-color:#c9a45a}
.cr-hud button.on{background:rgba(98,182,255,.25);border-color:#62b6ff}
.cr-hud button:disabled{opacity:.45;cursor:default}
.cr-small button{font-size:12px;padding:3px 7px}
.cr-ask{color:#ffd27a;font-weight:700;margin-right:4px}
.cr-promo{display:flex;align-items:center;gap:6px;margin-top:8px;color:#ffd27a;font-weight:700}.cr-promo button{font-size:24px!important;line-height:1;padding:2px 8px!important}
.cr-evaltext{color:#9aa6b6;font-size:12px;margin-top:6px;min-height:0}
.cr-botlist h4,.cr-import h4{margin:10px 0 6px;color:#ffd27a;font:700 16px Rajdhani,system-ui,sans-serif;letter-spacing:.5px}
.cr-botgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}
.cr-botcard{position:relative;text-align:left;display:flex;flex-direction:column;gap:2px;padding:9px 10px;border-radius:10px;border:1px solid var(--c);background:linear-gradient(135deg,rgba(255,255,255,.06),rgba(0,0,0,.2));color:#e8edf5;cursor:pointer;font:500 13px Rajdhani,system-ui,sans-serif}
.cr-botcard:hover{background:rgba(255,255,255,.1)}
.cr-botcard[data-info]{cursor:default}
.cr-botname{font-weight:700;font-size:16px;color:var(--c)}.cr-elo{position:absolute;right:9px;top:9px;color:#9aa6b6;font-weight:700}.cr-blurb{color:#c3ccd8}
.cr-rm{align-self:flex-start;margin-top:4px;font-size:12px;color:#ff8f9a;text-decoration:underline;cursor:pointer}
.cr-import p,.cr-note{color:#c3ccd8;font:500 14px/1.4 Rajdhani,system-ui,sans-serif}.cr-import code{color:#ffd27a}
.cr-imp-msg{margin-top:6px;color:#ffd27a;font-weight:600}
.cr-fen{width:100%;box-sizing:border-box;font:500 13px "Courier New",monospace;padding:7px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.3);color:#fff}
.cr-games{display:flex;flex-direction:column;gap:4px;max-height:50vh;overflow:auto}
.cr-game{display:grid;grid-template-columns:1fr 60px 170px auto;gap:8px;align-items:center;padding:5px 8px;border-radius:8px;background:rgba(255,255,255,.04)}.cr-when{color:#8b95a3;font-size:12px}
@media (max-width:640px){.cr-hud{top:auto;right:8px;left:8px;width:auto;max-width:none;bottom:calc(96px + env(safe-area-inset-bottom));font-size:13px}
.cr-card{padding:7px 9px;border-radius:12px}.cr-head b{font-size:15px}.cr-status{margin:2px 0 4px}
.cr-mid{display:none}.cr-seat{padding:3px 7px;margin:3px 0}.cr-row{margin-top:5px;gap:4px}
.cr-hud button,.cr-hud select{padding:3px 7px;font-size:12px}.cr-evaltext{margin-top:3px}
.cr-game{grid-template-columns:1fr 50px auto}.cr-when{display:none}}
/* game reviews and progress (Dec 13) */
.cr-game{display:flex;flex-wrap:wrap}.cr-game>span:first-child{flex:1;min-width:140px}.cr-game>b{min-width:44px}.cr-accs{color:#c9a45a;font-weight:700;font-size:13px;min-width:80px}
.cr-review{margin-top:8px;padding:7px 8px;border-radius:10px;background:rgba(201,164,90,.08);border:1px solid rgba(201,164,90,.25)}
.cr-rv-title{color:#ffd27a;font-weight:700;display:flex;justify-content:space-between}.cr-rv-title span{color:#8b95a3;font-weight:500;font-size:12px}
.cr-rv-row{display:flex;align-items:center;gap:7px;margin-top:4px;font-size:13px}.cr-rv-row .cr-name{flex:0 1 auto;max-width:110px}
.cr-acc{font:700 15px Rajdhani,sans-serif;color:#1b1307;background:#c9a45a;border-radius:6px;padding:0 6px;min-width:38px;text-align:center}
.cr-cnt{color:#9aa6b6;font-size:12px;flex:1;text-align:right;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cr-rv-wait{display:flex;align-items:center;gap:8px;color:#c3ccd8;font-size:13px}
.cr-spin{width:12px;height:12px;border-radius:50%;border:2px solid rgba(201,164,90,.3);border-top-color:#c9a45a;animation:crspin 1s linear infinite}
@keyframes crspin{to{transform:rotate(360deg)}}
.cr-bar{height:8px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden}.cr-bar i{display:block;height:100%;width:0;background:#c9a45a;transition:width .3s}
.cr-rv{font:500 14px/1.4 Rajdhani,system-ui,sans-serif;color:#e8edf5}
.cr-rv-cards{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cr-rv-card{padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}
.cr-rv-who{display:flex;align-items:center;gap:7px;font-weight:700;font-size:16px}
.cr-rv-big{font:700 38px/1.1 Rajdhani,sans-serif;color:#ffd27a;margin:4px 0}.cr-rv-big small{font-size:14px;color:#9aa6b6;font-weight:500;margin-left:4px}
.cr-rv-tags{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:13px;color:#c3ccd8}.cr-rv-tags b{color:var(--c);font-weight:800}
.cr-rv-graph,.cr-pg-chart{position:relative;margin:10px 0 4px}.cr-rv-graph canvas,.cr-pg-chart canvas{width:100%;display:block;border-radius:8px;cursor:pointer}
.cr-rv-tip{position:absolute;top:6px;pointer-events:none;background:rgba(10,13,20,.95);border:1px solid rgba(201,164,90,.5);border-radius:6px;padding:3px 7px;font-size:12px;white-space:nowrap;color:#e8edf5}
.cr-rv-main{display:flex;gap:12px;margin-top:8px}
.cr-rv-boardbox{width:min(46%,340px);flex:none}.cr-rv-board{width:100%;aspect-ratio:1;border-radius:6px;display:block}
.cr-rv-nav{justify-content:center}
.cr-rv-side{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px}
.cr-rv-say{min-height:58px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.05)}
.cr-rv-moves{display:grid;grid-template-columns:34px 1fr 1fr;gap:2px 6px;max-height:300px;overflow:auto;align-content:start}
.cr-rv-moves .n{color:#6f7a88;align-self:center}
.cr-mv{text-align:left;font:600 14px Rajdhani,sans-serif;color:#e8edf5;background:none;border:0;border-radius:5px;padding:2px 6px;cursor:pointer}
.cr-mv:hover{background:rgba(255,255,255,.08)}.cr-mv.on{background:rgba(201,164,90,.3)}.cr-mv b{margin-left:3px}
.cr-mv.c-x b{color:#ff5d6c}.cr-mv.c-m b{color:#ff9f43}.cr-mv.c-i b{color:#ffd166}
.cr-pg-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px}
.cr-pg-tiles>div{display:flex;flex-direction:column;padding:9px 11px;border-radius:12px;background:rgba(255,255,255,.04)}
.cr-pg-tiles span{color:#9aa6b6;font-size:12px}.cr-pg-tiles b{font:700 30px/1.15 Rajdhani,sans-serif;color:#ffd27a}.cr-pg-tiles small{color:#9aa6b6;font-size:12px}
.cr-pg-tiles small.up{color:#7dd3a8}.cr-pg-tiles small.down{color:#ff8a96}
.cr-pg-split{display:flex;flex-wrap:wrap;gap:6px 16px;color:#9aa6b6;font-size:13px}.cr-pg-split b{color:#e8edf5}
.cr-who{font:600 14px Rajdhani,sans-serif;color:#e8edf5;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);border-radius:8px;padding:4px 8px}
.panel h4{color:#ffd27a;font:700 16px Rajdhani,system-ui,sans-serif;margin:12px 0 6px}
/* Dec 29: opening name, material, clickable moves, looking back, premoves */
.cr-open{color:#c9a45a;font-size:13px;margin:-4px 0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cr-mat{color:#9aa6b6;font-size:13px;letter-spacing:-1px;white-space:nowrap;flex:none}.cr-mat b{color:#c3ccd8;letter-spacing:0;margin-left:3px}
.cr-ply{cursor:pointer;border-radius:4px;padding:0 3px}.cr-ply:hover{background:rgba(255,255,255,.08)}
.cr-moves .view{background:rgba(201,164,90,.28);color:#ffd27a;font-weight:700}
.cr-viewing{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin:4px 0;padding:5px 8px;border-radius:9px;background:rgba(201,164,90,.12);border:1px solid rgba(201,164,90,.3);color:#e7cf98;font-size:13px}
.cr-viewing span{flex:1;min-width:120px}
.cr-pre{display:flex;align-items:center;gap:6px;margin-top:6px;color:#c3b6e6;font-size:13px}
@media (max-width:640px){.cr-rv-main{flex-direction:column}.cr-rv-boardbox{width:100%}.cr-rv-cards{gap:6px}.cr-rv-big{font-size:30px}.cr-pg-tiles{grid-template-columns:1fr 1fr}.cr-rv-moves{max-height:180px}}
`;
  document.head.appendChild(s);
}
