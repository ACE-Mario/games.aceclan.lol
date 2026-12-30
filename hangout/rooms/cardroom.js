// The Card Room: Ace Poker Night and Canasta played on 3D felt tables. Two oval poker tables (up to 9 chairs) and two
// square canasta tables (4 chairs). Sit in a chair to take a seat (sitting at an empty table opens a game there), and
// the cards, chips, pots and melds are dealt onto the felt for everyone in the room to see. Your own cards come up in
// a hand strip at the bottom of the screen, and the HUD on the right has the moves (fold, call, raise; draw, take the
// pile, meld, discard). Fill with bots works from the HUD; bots and people who play from the page or Discord sit at the
// table as stand-in characters. G opens the full 2D game (options, the log, the admin panel) over the room.
//
// Dec 29 pass: cards are dealt from the button (or the stock) one after another and slide into the middle when folded
// or thrown away; chips glide (stack -> bet -> pot -> winner); a showdown lifts the winning five and the plates say who
// won what with which hand; your poker hand is named under your cards (cardroom/hands.js, checked against the server);
// canasta gets the server's Hint and a Wait before the next deal; the wall boards show the standings and count down to
// the next hand; quiet card/chip sounds (cardroom/sound.js); the lamps over the felts step out of the camera's way.
//
// Shared state: server/games/cardroom.py (room "hangout-cards": which game room each table plays). Each table's game
// is an ordinary poker / canasta room (server/games/poker.py, canasta.py), joined with watch: true (server.py) so
// walking in doesn't take a seat; if you already have a seat there (from the page or Discord) you get it back.
// Built the same way as the Town of ACE Square (rooms/townsquare.js).

import { C, moving, sofa, armchair, roundTable, floorLamp, sconce, plant, stool, bookcase, board } from "./_gameroom.js?v=20261223a";
import { pokerHandName, winningCards } from "./cardroom/hands.js?v=20261229cr";   // "You have: Pair of Kings", showdown lifts
import { makeCardSound } from "./cardroom/sound.js?v=20261229cr";                 // card flicks, chip clacks, your-turn chime

const W = 22, D = 18, H = 4.6;
const CARDS = "hangout-cards";
const TOP = 0.78;                                  // felt height
const CW = 0.11, CH = 0.155, CT = 0.0022;          // a card (a bit bigger than real, so it reads across the room)
const STAD = { a: 0.85, r: 0.9 };                  // poker felt: a stadium, straight half-length a, round ends radius r
const SQ = 0.95;                                   // canasta felt half-size
export const TDEF = [                     // exported for tools/hangout_map_export.mjs (felts in the map export)
  { id: "p1", game: "poker", name: "Poker table 1", x: -5, z: -3, chairs: 9 },
  { id: "p2", game: "poker", name: "Poker table 2", x: 5, z: -3, chairs: 9 },
  { id: "c1", game: "canasta", name: "Canasta table 1", x: -5.5, z: 4, chairs: 4 },
  { id: "c2", game: "canasta", name: "Canasta table 2", x: 5.5, z: 4, chairs: 4 },
];
const GAME_NAME = { poker: "Ace Poker Night", canasta: "Canasta" };
const SUIT = { s: "♠", h: "♥", d: "♦", c: "♣" };
const RANK_TXT = r => (r === "T" ? "10" : r);
const WILD = c => /^(JK|2)/.test(c);

// The avatar module main.js already loaded (same URL, so the character models are shared, not loaded twice).
const avatarUrl = (performance.getEntriesByType("resource").map(e => e.name).find(n => /\/hangout\/avatar\.js(\?|$)/.test(n)))
  || new URL("../avatar.js?v=20261227rf", import.meta.url).href;
const AV = await import(avatarUrl);

/** The address of a game's page: games live in category folders (shared/paths.js: poker is /cards-and-boards/poker/). */
function gameUrl(id, params) {
  let u;
  try { u = window.AcePaths && window.AcePaths.path ? new URL(window.AcePaths.path(id), location.href) : null; } catch { u = null; }
  if (!u) u = new URL(`../cards-and-boards/${id}/`, location.href);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  return u.href;
}
/** A seat's name, with "(bot)" after a bot's name unless the name already says so ("Bot 2" not "Bot 2 (bot)"). */
const botName = p => { const n = (p && p.name) || "Someone"; return p && p.bot && !/\bbot\b/i.test(n) ? `${n} (bot)` : n; };
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Number(n || 0).toLocaleString("en-AU");

export default {
  id: "cardroom",
  name: "Card Room",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile, low = kit.quality === "low";
    const me = () => kit.me();
    let inside = false;
    const N = { sq: null, st: null, err: "" };
    const ui = { focus: null, sel: new Set(), target: null, sitting: null, raise: null, hint: null };
    const snd = makeCardSound();                                 // table sounds (quiet; through the Hangout's Effects volume)
    const loud = () => inside && !kit.solo;                      // a game page's 3D view has the page's own sounds
    const stand = (kit.solo && kit.solo.seated) || new Map();   // (a game page's 3D view hides the one the camera sits behind)                        // "table:player id" -> stand-in avatar sitting in a chair

    // ---- The room: dark wood, deep green walls, warm lamps over the felts (matte: nothing glossy) ---------------------
    kit.sky("#0d0b09", [22, 48]);
    kit.room({ w: W, d: D, h: H,
      floorMaterial: new THREE.MeshStandardMaterial({ map: planks(THREE), roughness: 0.88 }),
      wallMaterial: new THREE.MeshStandardMaterial({ color: "#2a3a31", roughness: 0.95 }),
      ceiling: "#15110d", trim: "#8a7246", shine: 0.04, beams: false });
    kit.music("casino");
    kit.probe({ x: 0, y: 1.8, z: 0, intensity: 0.32 });
    const hall = kit.engine.hasArea("hallway");
    kit.door({ to: hall ? "hallway" : "lounge", id: "cardroom.main", x: 0, z: D / 2, facing: Math.PI, color: "#c9a45a" });
    kit.spawn({ x: 0, z: D / 2 - 2.2, facing: Math.PI });

    kit.light({ type: "hemi", color: "#ffe9cc", ground: "#2a1c12", intensity: mobile ? 1.7 : 1.35 });
    kit.light({ type: "sun", color: "#fff0d8", intensity: 0.7, x: 3, y: 12, z: 5, target: [0, 0, 0], shadow: true, shadowSize: 13 });
    for (const d of TDEF) kit.lamp({ x: d.x, y: 2.3, z: d.z, color: "#ffd6a0", intensity: 16, distance: 7 });

    // wainscot to 1.1 m with a rounded cap rail, and chunky beams under the ceiling
    const DOOR_HALF = 1.6, southW = W / 2 - DOOR_HALF;
    {
      const parts = [];
      for (const [x, z, w, d] of [[0, -D / 2 + 0.07, W, 0.14], [-(DOOR_HALF + southW / 2), D / 2 - 0.07, southW, 0.14], [DOOR_HALF + southW / 2, D / 2 - 0.07, southW, 0.14],
        [-W / 2 + 0.07, 0, 0.14, D], [W / 2 - 0.07, 0, 0.14, D]]) {
        parts.push({ x, z, w, d, h: 1.1, r: 0.03, color: "#3a2618" });
        parts.push({ x, z, y: 1.07, w: w === 0.14 ? 0.2 : w, d: d === 0.14 ? 0.2 : d, h: 0.08, r: 0.035, color: "#6b4a2f" });
      }
      for (const z of [-4.5, 0, 4.5]) parts.push({ x: 0, z, y: H - 0.32, w: W, d: 0.32, h: 0.32, r: 0.05, color: "#2e1f14" });
      kit.model({ x: 0, z: 0, parts });
    }

    // the bar along the north wall, with bottles (watchers can lean on it)
    kit.model({ x: 0, z: -D / 2 + 1.0, parts: [
      { w: 6.3, h: 0.12, d: 0.66, r: 0.03, color: "#1f140d" },
      { w: 6.4, h: 0.95, d: 0.7, y: 0.1, r: 0.06, color: "#4a2e1c" },
      ...[-2.4, -0.8, 0.8, 2.4].map(x => ({ w: 1.4, h: 0.6, d: 0.04, x, y: 0.28, z: 0.36, r: 0.02, color: "#5a3a24" })),
      { w: 6.6, h: 0.08, d: 0.84, y: 1.02, r: 0.035, color: "#6b4a2f" },
    ], block: { w: 6.4, d: 0.7, h: 1.1 } });
    {
      const back = [{ w: 6.1, h: 0.05, d: 0.32, y: 1.36, r: 0.015, color: "#5a3a24" }, { w: 6.1, h: 0.05, d: 0.32, y: 1.96, r: 0.015, color: "#5a3a24" }];
      const bottleCols = ["#3f6b3a", "#7a3b1e", "#2f4a6b", "#8a6a2a", "#5a2a3a", "#c8b48a"];
      for (let i = 0; i < (low ? 10 : 22); i++) {
        const row = i % 2, x = -2.8 + (i * 0.53) % 5.6, bh = 0.26 + (i % 3) * 0.04;
        back.push({ shape: "lathe", x, y: row ? 2.01 : 1.41, points: [[0, 0], [0.05, 0], [0.05, bh * 0.6], [0.02, bh * 0.8], [0.018, bh], [0, bh]], sides: 10, color: bottleCols[i % bottleCols.length] });
      }
      kit.model({ x: 0, z: -D / 2 + 0.25, parts: back });
    }
    for (const x of [-2.4, -0.8, 0.8, 2.4]) {
      stool(kit, { x, z: -D / 2 + 1.75, h: 0.78, color: "#5a1d24" });
      kit.seat({ x, z: -D / 2 + 1.75, h: 0.78, facing: Math.PI, label: "Sit at the bar" });
    }
    board(kit, { text: "CARD ROOM", x: 0, y: 3.15, z: -D / 2 + 0.02, w: 4.0, h: 0.62, frame: "#6b4a2f", inset: "#1f2a22", color: "#d8b46a", size: 110 });
    // sofas for watchers along the side walls, plants in the corners
    for (const [x, z, ry] of [[-W / 2 + 0.7, 0.6, Math.PI / 2], [W / 2 - 0.7, 0.6, -Math.PI / 2]]) sofa(kit, { x, z, ry, len: 2.2, color: "#5a1d24", cushions: 2, label: "Sit and watch" });
    for (const [x, z] of [[-W / 2 + 0.8, -D / 2 + 0.8], [W / 2 - 0.8, -D / 2 + 0.8]]) plant(kit, { x, z, size: 1.05 });
    dressRoom(kit, low);

    // ---- Shared bits: card faces, chairs, chips ----------------------------------------------------------------------
    const cardGeo = new THREE.BoxGeometry(CW, CT, CH);
    const edgeMat = new THREE.MeshStandardMaterial({ color: "#f2ede2", roughness: 0.9 });
    const backMat = new THREE.MeshStandardMaterial({ map: cardBack(THREE), roughness: 0.85 });
    const faceMats = new Map();
    const faceMat = code => {
      const k = code.startsWith("JK") ? "JK" : code.slice(0, 2);
      if (!faceMats.has(k)) faceMats.set(k, new THREE.MeshStandardMaterial({ map: cardFace(THREE, k), roughness: 0.85 }));
      return faceMats.get(k);
    };
    const chipGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.009, low ? 10 : 16);
    const chipMat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.7 });
    const ringMat = new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0, depthWrite: false });
    const wood = new THREE.MeshStandardMaterial({ color: "#4a2e1c", roughness: 0.8 });
    const leather = new THREE.MeshStandardMaterial({ color: "#4a1c20", roughness: 0.75 });
    const chairMat = new THREE.MeshStandardMaterial({ color: "#6a2a2e", roughness: 0.8 });

    // ---- Tables ---------------------------------------------------------------------------------------------------------
    const tables = TDEF.map(d => makeTable(d));

    function makeTable(d) {
      const poker = d.game === "poker";
      let T = null;                                       // this table (filled in at the end; closures below use it later)
      const g = new THREE.Group();
      g.position.set(d.x, 0, d.z);
      kit.add(g);
      const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
      const felt = new THREE.MeshStandardMaterial({ map: feltTex(THREE, poker), roughness: 1 });
      if (poker) {
        const shape = r => { const s = new THREE.Shape(); s.absarc(STAD.a, 0, r, -Math.PI / 2, Math.PI / 2, false); s.absarc(-STAD.a, 0, r, Math.PI / 2, Math.PI * 1.5, false); return s; };
        const ext = (r, h) => { const geo = new THREE.ExtrudeGeometry(shape(r), { depth: h, bevelEnabled: false, curveSegments: low ? 12 : 24 }); geo.rotateX(-Math.PI / 2); return geo; };
        const railShape = shape(STAD.r + 0.15);                                       // padded rail: a ring round the felt
        railShape.holes.push(shape(STAD.r - 0.01));
        const railGeo = new THREE.ExtrudeGeometry(railShape, { depth: 0.075, bevelEnabled: false, curveSegments: low ? 12 : 24 });
        railGeo.rotateX(-Math.PI / 2);
        add(railGeo, leather, 0, TOP - 0.035, 0);
        const top = add(ext(STAD.r, 0.022), felt, 0, TOP - 0.01, 0);
        fixFeltUV(top.geometry, (STAD.a + STAD.r) * 2, STAD.r * 2);
        add(ext(STAD.r - 0.05, 0.12), wood, 0, TOP - 0.18, 0);
        for (const x of [-STAD.a, STAD.a]) add(new THREE.CylinderGeometry(0.1, 0.16, TOP - 0.18, 16), wood, x, (TOP - 0.18) / 2, 0);
        kit.block({ x: d.x, z: d.z, w: (STAD.a + STAD.r) * 2 + 0.2, d: STAD.r * 2 + 0.2, h: TOP + 0.04 });
      } else {
        add(kit.pk.rbox(SQ * 2 + 0.24, 0.08, SQ * 2 + 0.24, 0.035), leather, 0, TOP - 0.05, 0);
        add(new THREE.BoxGeometry(SQ * 2, 0.02, SQ * 2), felt, 0, TOP + 0.0, 0);
        add(kit.pk.rbox(SQ * 2 - 0.1, 0.1, SQ * 2 - 0.1, 0.03), wood, 0, TOP - 0.13, 0);
        add(new THREE.CylinderGeometry(0.11, 0.11, TOP - 0.18, 16), wood, 0, (TOP - 0.18) / 2, 0);
        add(kit.pk.cyl(0.45, 0.06, 28, 0.02), wood, 0, 0.03, 0);
        kit.block({ x: d.x, z: d.z, w: SQ * 2 + 0.3, d: SQ * 2 + 0.3, h: TOP + 0.04 });
      }
      // the lamp over the table (a steady warm glow: no flicker). Its own group, so it can step out of the way when it
      // hangs between the third-person camera and you (lampsOutOfTheWay, the same as kit.pendant lamps)
      const sr = poker ? 0.56 : 0.44;
      const lampG = new THREE.Group();
      lampG.userData.keep = true;
      g.add(lampG);
      const addL = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.set(0, y, 0); o.castShadow = o.receiveShadow = true; lampG.add(o); return o; };
      addL(new THREE.CylinderGeometry(0.01, 0.01, H - 2.6, 6), kit.mat("#2b2622"), 2.6 + (H - 2.6) / 2);
      addL(kit.pk.lathe([[0, 0.005], [sr - 0.02, 0.005], [sr, 0.02], [sr * 0.9, 0.08], [sr * 0.5, 0.22], [0.08, 0.3], [0, 0.3]], 32),
        kit.mat("#2f4a3a", { flat: false, roughness: 0.8 }), 2.4);
      addL(kit.pk.lathe([[0, 0], [0.09, 0], [0.11, 0.05], [0.06, 0.09], [0, 0.09]], 16), kit.mat("#2b2622", { flat: false }), 2.69);
      const bulb = new THREE.Mesh(new THREE.CircleGeometry(sr - 0.06, 32), kit.glow("#ffe2b0", 0.8));
      bulb.rotation.x = Math.PI / 2; bulb.position.set(0, 2.398, 0); bulb.userData.noShadow = true; lampG.add(bulb);

      // chairs: where they stand (world), their facing and the spots in front of them on the felt (local)
      const spots = [];
      for (let i = 0; i < d.chairs; i++) spots.push(poker ? stadSpot((i + 0.5) / d.chairs) : sqSpot(i));
      const chairs = spots.map((sp, i) => {
        const cx = d.x + sp.cx + sp.nx * (poker ? STAD.r + 0.62 : SQ + 0.55), cz = d.z + sp.cz + sp.nz * (poker ? STAD.r + 0.62 : SQ + 0.55);
        const facing = Math.atan2(-sp.nx, -sp.nz);
        const cg = new THREE.Group();
        cg.position.set(cx, 0, cz); cg.rotation.y = facing;
        const ca = (parts, m) => { const o = new THREE.Mesh(kit.pk.merge(parts), m); o.castShadow = o.receiveShadow = true; cg.add(o); return o; };
        ca([[kit.pk.rbox(0.52, 0.1, 0.5, 0.035), kit.pk.T(0, 0.44, 0)], [kit.pk.rbox(0.52, 0.56, 0.09, 0.035), kit.pk.T(0, 0.77, -0.22)]], chairMat);
        ca([-0.21, 0.21].flatMap(lx => [-0.2, 0.2].map(lz => [new THREE.CylinderGeometry(0.03, 0.025, 0.4, 10), kit.pk.T(lx, 0.2, lz)])), wood);
        kit.add(cg);
        const use = kit.seat({ x: cx, z: cz, h: 0.49, facing, mesh: cg, r: 0.95, label: "Sit down", onUse: () => chairUse(T, i) });
        return { x: cx, z: cz, facing, use, sp };
      });
      // per-seat plates on the felt (name, points or cards, what they did)
      const plates = spots.map(sp => {
        const c = document.createElement("canvas"); c.width = 320; c.height = 96;
        const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.12), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1, depthWrite: false }));
        m.rotation.order = "YXZ"; m.rotation.set(-Math.PI / 2, Math.atan2(sp.nx, sp.nz), 0);
        const r = poker ? 0.82 : 0.86;
        m.position.set(sp.cx + sp.nx * r - (poker ? 0 : sp.nz * 0.0), TOP + 0.024, sp.cz + sp.nz * r);
        m.userData.noShadow = true;
        g.add(moving(m));
        return { c, tex, m, sig: "" };
      });
      // the table's board: a framed screen on the side wall next to it (who's playing, whose turn)
      const side = Math.sign(d.x), bx = side * (W / 2 - 0.1), bry = -side * Math.PI / 2;
      kit.rbox({ x: side * (W / 2 - 0.05), z: d.z, ry: bry, y: 1.74, w: 2.04, d: 0.08, h: 1.04, r: 0.035, color: "#6b4a2f", shadow: false });
      const board = kit.canvas({ w: 1.8, h: 0.76, px: 680, x: bx, y: 2.26, z: d.z, ry: bry, lit: false, draw: (c, w, h) => drawBoard(T, c, w, h) });
      kit.rug({ x: d.x, z: d.z, w: poker ? 5.2 : 4.0, d: poker ? 3.9 : 4.0, color: "#2a1612" });
      kit.rug({ x: d.x, z: d.z, y: 0.003, w: poker ? 4.9 : 3.7, d: poker ? 3.6 : 3.7, color: poker ? "#4a1f22" : "#23382c" });
      const turnRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.235, 40), ringMat.clone());
      turnRing.rotation.x = -Math.PI / 2; turnRing.position.y = TOP + 0.022; turnRing.userData.noShadow = true; g.add(turnRing);
      const button = add(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 20), kit.mat("#f4f1ea", { roughness: 0.6 }), 0, TOP + 0.03, 0);
      button.visible = false;
      moving(button);
      const chips = new THREE.InstancedMesh(chipGeo, chipMat, 420);
      chips.count = 0; chips.frustumCulled = false; chips.castShadow = true; chips.receiveShadow = true;
      chips.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(420 * 3), 3);
      g.add(chips);
      const cards = moving(new THREE.Group());
      g.add(cards);
      kit.text({ text: d.name.toUpperCase(), w: 1.2, h: 0.16, size: 70, color: "#d8b46a", x: d.x, y: 0.28, z: d.z + (poker ? STAD.r + 0.08 : SQ + 0.13), lit: true });
      T = { ...d, poker, g, lampG, chairs, plates, board, turnRing, button, chips, cards, live: new Map(), sock: null, code: null, v: null, err: "", ring: 0,
        dying: [],                    // cards leaving the felt (folded, discarded): they slide to the middle, then go
        chipNow: new Map(),           // chip key -> where that chip is drawn now ({x, y, z}); it glides to its target
        chipList: [], chipMove: false, nextAt: 0, nextShown: -1 };
      return T;
    }

    // ---- Seat spots (local to the table): the centre of the chair's side and the outward normal ------------------------
    function stadSpot(f) {
      const { a, r } = STAD, P = 4 * a + 2 * Math.PI * r;
      let s = ((f % 1) + 1) % 1 * P;
      if (s < a) return { cx: s, cz: 0, nx: 0, nz: 1 };
      s -= a;
      if (s < Math.PI * r) { const th = Math.PI / 2 - s / r; return { cx: a, cz: 0, nx: Math.cos(th), nz: Math.sin(th) }; }
      s -= Math.PI * r;
      if (s < 2 * a) return { cx: a - s, cz: 0, nx: 0, nz: -1 };
      s -= 2 * a;
      if (s < Math.PI * r) { const th = -Math.PI / 2 - s / r; return { cx: -a, cz: 0, nx: Math.cos(th), nz: Math.sin(th) }; }
      s -= Math.PI * r;
      return { cx: -a + s, cz: 0, nx: 0, nz: 1 };
    }
    function sqSpot(i) {                                   // seats 0..3: south, west, north, east (partners face each other)
      const n = [[0, 1], [-1, 0], [0, -1], [1, 0]][i];
      return { cx: 0, cz: 0, nx: n[0], nz: n[1] };
    }
    // a point on the felt: r out from the spine along the seat's normal, plus t along its tangent (to the seat's right)
    const at = (sp, r, t = 0) => ({ x: sp.cx + sp.nx * r - sp.nz * t, z: sp.cz + sp.nz * r + sp.nx * t });

    // ---- Connections ----------------------------------------------------------------------------------------------------
    function connectRoom() {
      if (N.sq) return;
      const s = N.sq = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: CARDS }, r => {
        if (r && r.error) { N.err = "The Card Room isn't on this games server yet (it needs a pull and a restart)."; refresh(); }
      }));
      s.on("state", st => { N.st = st; N.err = ""; onRoom(); });
      s.on("connect_error", () => { N.err = "The games server is offline, so the tables can't deal right now."; refresh(); });
    }
    function sqAct(type, data = {}) {
      return new Promise(resolve => {
        if (!N.sq || !N.sq.connected) { kit.toast("The Card Room isn't connected to the games server."); return resolve(false); }
        N.sq.timeout(6000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 4000); return resolve(false); }
          resolve(true);
        });
      });
    }
    function onRoom() {
      for (const T of tables) {
        const g = N.st.tables[T.id];
        if (!g) closeTable(T);
        else if (g.room !== T.code) openTable(T, g);
      }
      refresh();
    }
    function openTable(T, g) {
      closeTable(T);
      T.code = g.room;
      const s = T.sock = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: g.room, watch: true }, r => {
        if (r && r.error) {
          if (/no room|doesn't exist|not found/i.test(r.error)) sqAct("gone", { t: T.id, room: g.room });
          else kit.toast(r.error, 4000);
        }
      }));
      s.on("state", v => onTable(T, v));
    }
    function closeTable(T) {
      if (T.sock) { T.sock.disconnect(); T.sock = null; }
      T.code = null; T.v = null; T.nextAt = 0;
      for (const [, m] of T.live) m.removeFromParent();
      T.live.clear();
      for (const m of T.dying) m.removeFromParent();
      T.dying = [];
      T.chipNow.clear(); T.chipList = []; T.chips.count = 0; T.chipMove = false;
    }
    function act(T, type, data = {}) {
      return new Promise(resolve => {
        if (!T.sock || !T.sock.connected) { kit.toast("Not connected to that table yet."); return resolve(false); }
        T.sock.timeout(6000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 3500); return resolve(false); }
          resolve(true);
        });
      });
    }

    // ---- What a table's state means -------------------------------------------------------------------------------------
    const youId = T => (T.v && T.v.you) || me().id;
    function lobbySeats(T) { return T.v ? (T.v.players || []).filter(p => p.role === "player").slice(0, T.chairs.length) : []; }
    /** Who sits in each chair: [{ id, name, bot, online }] (null for an empty chair). */
    function occupants(T) {
      const v = T.v, out = new Array(T.chairs.length).fill(null);
      if (!v) return out;
      if (v.started) (v.seats || []).slice(0, T.chairs.length).forEach((p, i) => { out[i] = p; });
      else lobbySeats(T).forEach((p, i) => { out[i] = p; });
      return out;
    }
    function myChair(T) {
      const id = youId(T);
      const i = occupants(T).findIndex(p => p && p.id === id);
      return i < 0 ? null : i;
    }
    const inGame = T => !!(T.v && T.v.started && !T.v.over);
    const myTurn = T => !!(T.v && T.v.started && !T.v.over && T.v.mySeat != null && T.v.turn === T.v.mySeat && (T.poker ? T.v.phase === "betting" : T.v.phase !== "between"));

    let lastTurnKey = "";
    function onTable(T, v) {
      const prev = T.v;
      T.v = v;
      // a new game started (seats shuffle): if you were sitting at this table, move to your new chair
      const chair = myChair(T);
      if (ui.sitting && ui.sitting.t === T.id && chair != null && chair !== ui.sitting.chair) sitIn(T, chair, true);
      if (ui.sitting && ui.sitting.t === T.id && chair == null && prev && v.started === prev.started) ui.sitting = null;
      if (T.poker && prev && prev.handNo !== v.handNo) ui.raise = null;
      if (!T.poker && prev && (prev.turn !== v.turn || prev.handNo !== v.handNo)) { if (T === focusT()) { ui.sel.clear(); ui.target = null; ui.hint = null; } }
      if (prev && !prev.started && v.started && inside && chair != null) kit.toast(`${GAME_NAME[T.game]} is on at ${T.name}. Good luck!`, 3500);
      const tk = `${T.id}:${v.handNo}:${v.turn}:${v.phase}`;
      if (myTurn(T) && tk !== lastTurnKey && loud()) { lastTurnKey = tk; snd.turn(); }
      if (loud() && v.started && prev && prev.started && prev.handNo !== v.handNo) snd.shuffle(T.x, T.z);
      // the next hand deals itself after a pause: count it down here (the server only says how long was left)
      T.nextAt = v.started && v.nextIn != null ? performance.now() / 1000 + v.nextIn : 0;
      layTable(T);
      refresh();
    }

    // ---- Laying the cards and chips on the felt ---------------------------------------------------------------------------
    function want(list, key, code, x, z, opts = {}) {
      list.push({ key, code, x, z, y: opts.y || 0, ry: opts.ry || 0, up: opts.up ?? code !== "??", s: opts.s || 1, tilt: opts.tilt || 0 });
    }
    function layTable(T) {
      const v = T.v, list = [];
      const occ = occupants(T);
      const chipList = [];                                     // [x, y, z, color]
      if (v && v.started) {
        if (T.poker) layPoker(T, v, list, chipList);
        else layCanasta(T, v, list);
      }
      // reconcile: reuse meshes by key; new ones are dealt from the dealer's button (poker) or the stock (canasta), one
      // after another, so a new hand looks dealt rather than appearing all at once
      const keep = new Set();
      const from = dealFrom(T);
      let fresh = 0;
      for (const w of list) {
        keep.add(w.key);
        let m = T.live.get(w.key);
        if (!m) {
          m = new THREE.Mesh(cardGeo, [edgeMat, edgeMat, backMat, backMat, edgeMat, edgeMat]);
          m.castShadow = true; m.receiveShadow = true;
          m.rotation.order = "YXZ";
          m.position.set(from.x, TOP + 0.05, from.z);
          m.userData.flip = Math.PI;                         // dealt face down, turned over on the way if it's face up
          m.userData.wait = Math.min(fresh, 24) * 0.045;     // seconds before it leaves the deck
          fresh++;
          T.cards.add(m);
          T.live.set(w.key, m);
        }
        const mats = m.material;
        mats[2] = w.code && w.code !== "??" ? faceMat(w.code) : backMat;
        m.scale.setScalar(w.s);
        m.userData.to = { x: w.x, y: TOP + 0.013 + CT / 2 * w.s + w.y, z: w.z, ry: w.ry, flip: w.up ? 0 : Math.PI, tilt: w.tilt };
      }
      // cards that left (folded, discarded, a finished hand): slide into the middle and go
      const muck = T.poker ? { x: 0, z: -0.05 } : { x: 0.14, z: 0 };
      for (const [k, m] of T.live) if (!keep.has(k)) {
        T.live.delete(k);
        m.userData.to = { ...m.userData.to, x: muck.x, z: muck.z, y: TOP + 0.02, flip: Math.PI };
        m.userData.wait = 0; m.userData.die = 0.4;
        T.dying.push(m);
      }
      if (fresh && loud()) snd.cards(T.x, T.z, fresh);
      layChips(T, chipList);
      // the dealer button and the turn ring
      const turn = v && v.started && !v.over && v.turn != null && (T.poker ? v.phase === "betting" : v.phase !== "between") ? v.turn : null;
      T.ringTo = turn != null ? 1 : 0;
      if (turn != null && T.chairs.length > turn) { const p = at(T.chairs[turn].sp, T.poker ? 0.62 : 0.74); T.turnRing.position.x = p.x; T.turnRing.position.z = p.z; }
      if (T.poker && v && v.started && v.dealer != null && T.chairs[v.dealer]) {
        const p = at(T.chairs[v.dealer].sp, 0.5, -0.24);
        T.button.position.set(p.x, TOP + 0.03, p.z); T.button.visible = true;
      } else T.button.visible = false;
      // plates
      occ.forEach((p, i) => drawPlate(T, i, p));
      T.board.redraw();
    }

    /** n chips in a column at (x, z) on the felt; each chip gets a key (`${key}:${k}`) so it can glide when it moves. */
    function stack(list, key, x, z, n, colors, h0 = 0) {
      for (let k = 0; k < n; k++) list.push([`${key}:${k}`, x, h0 + k * 0.0092, z, colors[Math.floor(k / 5) % colors.length]]);
    }
    /** Where new cards come from: the dealer's button at poker, the stock at canasta (table-local x, z). */
    function dealFrom(T) {
      const v = T.v;
      if (T.poker && v && v.dealer != null && T.chairs[v.dealer]) return at(T.chairs[v.dealer].sp, 0.45);
      return T.poker ? { x: 0, z: 0 } : { x: -0.14, z: 0 };
    }
    /**
     * Put the chips on the felt. Chips that were already there glide to where they now belong (a bet into the pot, the
     * pot over to whoever won it); new bets drop in. One InstancedMesh per table, so this stays one draw call.
     */
    function layChips(T, list) {
      const now = T.chipNow, keep = new Set(list.map(c => c[0]));
      // Chips that left a stack hand their spot to the chips that appear where they went: a seat's stack feeds that
      // seat's bet ("s3" -> "b3"), and bets feed the pot ("b*" -> "pot"). Anything else just drops in.
      const freed = {};
      const group = k => k.split(":")[0];                       // "s3:1:4" -> "s3", "b3:2" -> "b3", "pot2:5" -> "pot2"
      for (const [k, p] of now) if (!keep.has(k)) { const g = group(k); (freed[g] = freed[g] || []).push(p); now.delete(k); }
      const source = k => {
        const g = group(k);
        if (g[0] === "b") return freed["s" + g.slice(1)];
        if (g.startsWith("pot")) return Object.entries(freed).find(([f, l]) => f[0] === "b" && l.length)?.[1];
        return null;
      };
      let added = 0, moved = 0;
      for (const [k, x, y, z] of list) {
        const p = now.get(k);
        if (!p) {
          const from = source(k), f = from && from.length ? from.pop() : null;
          now.set(k, f ? { ...f } : { x, y: y + 0.1, z });
          added++;
        } else if (Math.abs(p.x - x) + Math.abs(p.z - z) > 0.01) moved++;
      }
      T.chipList = list.slice(0, 420);
      T.chipMove = true;
      const col = new THREE.Color();
      T.chips.count = T.chipList.length;
      T.chipList.forEach((c, i) => T.chips.setColorAt(i, col.set(c[4])));
      if (T.chips.instanceColor) T.chips.instanceColor.needsUpdate = true;
      drawChips(T, 1);
      if ((added || moved) && loud() && T.v && T.v.started) snd.chips(T.x, T.z, Math.ceil((added + moved) / 4));
    }
    /** Move each chip a step (k = 0..1) toward its place and draw it; stops asking for frames once they've all landed. */
    const chipM = new THREE.Matrix4();
    function drawChips(T, k) {
      let busy = false;
      T.chipList.forEach(([key, x, y, z], i) => {
        const p = T.chipNow.get(key);
        if (!p) return;
        p.x += (x - p.x) * k; p.y += (y - p.y) * k; p.z += (z - p.z) * k;
        if (Math.abs(x - p.x) + Math.abs(y - p.y) + Math.abs(z - p.z) > 0.002) busy = true;
        // chips crossing the felt lift a little, so they pass over the cards and other stacks
        const lift = Math.min(0.05, Math.hypot(x - p.x, z - p.z) * 0.3);
        chipM.makeTranslation(p.x, TOP + 0.016 + p.y + lift, p.z);
        T.chips.setMatrixAt(i, chipM);
      });
      T.chips.instanceMatrix.needsUpdate = true;
      T.chipMove = busy;
    }
    function layPoker(T, v, list, chipList) {
      const start = Number((v.options || {}).stack) || 1000, big = v.big || 10;
      const mine = v.mySeat;
      const lift = winningCards(v);                            // at a showdown, the winners' five cards rise a little
      const between = v.phase === "between" && v.results;
      (v.table || []).forEach((p, i) => {
        const ch = T.chairs[i];
        if (!ch) return;
        const sp = ch.sp, ry = Math.atan2(sp.nx, sp.nz);
        if (p.cards) p.cards.forEach((c, k) => {
          const q = at(sp, 0.6, (k - 0.5) * 0.12);
          want(list, `h${v.handNo}:${i}:${k}`, c, q.x, q.z, { ry: ry + (k - 0.5) * 0.08, y: k * 0.003 + (lift.has(c) ? 0.012 : 0), up: c !== "??", s: i === mine ? 1.05 : 1 });
        });
        // the seat's points: three little columns (red, blue, black)
        if (p.chips > 0) {
          const n = Math.max(1, Math.min(30, Math.ceil(p.chips / start * 12)));
          const per = Math.ceil(n / 3);
          for (let c = 0; c < 3; c++) {
            const q = at(sp, 0.64 - (c === 2 ? 0.06 : 0), 0.24 + (c % 2) * 0.06 + (c === 2 ? 0.03 : 0));
            stack(chipList, `s${i}:${c}`, q.x, q.z, Math.max(0, Math.min(per, n - c * per)), [["#b3261e", "#1f4f9e", "#1b1b1b"][c]]);
          }
        }
        if (p.bet > 0 && !between) {
          const q = at(sp, 0.38);
          stack(chipList, `b${i}`, q.x, q.z, Math.max(1, Math.min(12, Math.ceil(p.bet / big))), ["#2f7d3b", "#e8e2d0"]);
        }
      });
      (v.board || []).forEach((c, k) => want(list, `b${v.handNo}:${k}`, c, (k - 2) * 0.14, 0.02, { y: lift.has(c) ? 0.012 : 0 }));
      // the pot: in the middle while the hand is on; once it's won, pushed over in front of the winner(s)
      const pot = between ? (v.pot || 0) : (v.pot || 0) - (v.table || []).reduce((t, p) => t + (p.bet || 0), 0);
      if (pot > 0) {
        const n = Math.max(1, Math.min(60, Math.ceil(pot / big / 1.5)));
        const per = Math.ceil(n / 5);
        const winners = between ? [...new Set((v.results.pots || []).flatMap(p => p.winners || []))].filter(w => T.chairs[w]) : [];
        for (let c = 0; c < 5; c++) {
          let x = -0.14 + c * 0.065, z = -0.22 + (c % 2) * 0.03;
          if (winners.length) {                                // column c goes to winner c (shared out when it's split)
            const sp = T.chairs[winners[c % winners.length]].sp;
            const q = at(sp, 0.36, -0.12 + (c % 3) * 0.065);
            x = q.x; z = q.z;
          }
          stack(chipList, `pot${c}`, x, z, Math.max(0, Math.min(per, n - c * per)), [["#b3261e", "#1f4f9e", "#1b1b1b", "#2f7d3b", "#e8e2d0"][c]]);
        }
      }
    }
    /** What each seat won in the hand that just ended: { seat: points } (from the server's results). */
    function wonBy(v) {
      const out = {};
      for (const p of (v && v.results && v.results.pots) || []) {
        const ws = p.winners || [];
        for (const w of ws) out[w] = (out[w] || 0) + Math.floor(p.amount / ws.length);
      }
      return out;
    }
    function layCanasta(T, v, list) {
      const n = (v.seats || []).length;
      const mine = v.mySeat;
      const showAll = (v.phase === "between" || v.over) && v.hands;
      // hands: a fan in front of each seat (yours face up, everyone's face up between hands)
      (v.counts || []).forEach((cnt, i) => {
        const ch = T.chairs[i];
        if (!ch) return;
        const sp = ch.sp, ry = Math.atan2(sp.nx, sp.nz);
        const cards = i === mine && v.hand ? v.hand : showAll ? v.hands[i] : new Array(cnt).fill("??");
        const k = Math.min(cards.length, 22);
        const gap = Math.min(0.045, 0.75 / Math.max(1, k));
        for (let j = 0; j < k; j++) {
          const t = (j - (k - 1) / 2) * gap;
          const q = at(sp, 0.74 - Math.abs(t) * 0.12, t);
          want(list, `h${i}:${j}`, cards[j], q.x, q.z, { ry: ry - t * 0.5, y: j * 0.0012, s: 0.78 });
        }
      });
      // melds: per side, in front of the side's first seat, one column per rank
      (v.melds || []).forEach((melds, sd) => {
        const seat = (v.sides && v.sides[sd] ? v.sides[sd][0] : sd);
        const ch = T.chairs[seat];
        if (!ch) return;
        const sp = ch.sp, ry = Math.atan2(sp.nx, sp.nz);
        const m = melds.length;
        melds.forEach((meld, j) => {
          const t = (j - (m - 1) / 2) * 0.085;
          const show = meld.cards.slice(-7);
          const canasta = meld.cards.length >= 7;
          show.forEach((c, k) => {
            const q = at(sp, 0.5 - k * (canasta ? 0.004 : 0.024), t);
            want(list, `m${sd}:${meld.rank}:${k}`, c, q.x, q.z, { ry, y: k * 0.0016, s: 0.6, tilt: canasta ? 0 : 0 });
          });
        });
        (v.red3 || [])[sd] && v.red3[sd].forEach((c, k) => {
          const q = at(sp, 0.56, 0.44 + k * 0.03);
          want(list, `r${sd}:${k}`, c, q.x, q.z, { ry: ry + 0.2, y: k * 0.0016, s: 0.6 });
        });
      });
      // the stock and the discard pile in the middle
      const stockN = Math.min(Math.ceil((v.stock || 0) / 6), 18);
      for (let k = 0; k < stockN; k++) want(list, `s${k}`, "??", -0.14, 0, { y: k * 0.0028, s: 0.9 });
      const pileN = Math.min(Math.max(0, (v.pileSize || 0) - 1), 12);
      for (let k = 0; k < pileN; k++) want(list, `p${k}`, "??", 0.14, 0, { y: k * 0.0024, ry: (k % 3 - 1) * 0.12, s: 0.9 });
      if (v.pileTop) want(list, `ptop:${v.pileSize}`, v.pileTop, 0.14, 0, { y: pileN * 0.0024, ry: v.frozen ? Math.PI / 2 : 0.05, s: 0.9 });
      void n;
    }

    function drawPlate(T, i, p) {
      const P = T.plates[i], v = T.v;
      let line1 = "", line2 = "", hot = false;
      if (p) {
        line1 = botName(p);
        if (v && v.started) {
          if (T.poker) {
            const t = (v.table || [])[i];
            const won = v.phase === "between" ? wonBy(v)[i] : 0, res = v.results || {};
            const hand = res.showdown && res.hands ? res.hands[String(i)] : null;
            if (won) { line2 = `Wins ${fmt(won)}${hand ? " · " + hand : ""}`; hot = true; }
            else if (hand && t && !t.folded) line2 = hand;                 // shown at the showdown but beaten
            else if (t) line2 = t.out ? "Out" : t.folded ? "Folded" : t.allin ? `All in · ${fmt(t.chips)}` : `${fmt(t.chips)} pts${t.action ? " · " + t.action : ""}`;
          } else {
            const sd = v.sides ? v.sides.findIndex(s => s.includes(i)) : i;
            line2 = `${(v.counts || [])[i] ?? 0} cards · ${fmt((v.scores || [])[sd])} pts`;
          }
          hot = hot || (!v.over && v.turn === i);
        } else line2 = "Ready";
      }
      const sig = [line1, line2, hot].join("|");
      if (sig === P.sig) return;
      P.sig = sig;
      const g = P.c.getContext("2d");
      g.clearRect(0, 0, 320, 96);
      if (!p) return void (P.tex.needsUpdate = true);
      g.fillStyle = hot ? "rgba(70, 52, 18, .82)" : "rgba(12, 22, 16, .7)";
      g.beginPath(); g.roundRect(4, 4, 312, 88, 18); g.fill();
      g.strokeStyle = hot ? "#e8c06a" : "rgba(216, 180, 106, .45)"; g.lineWidth = 3; g.stroke();
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = "#f4ead2"; g.font = "700 34px Rajdhani, system-ui, sans-serif";
      g.fillText(clip(g, line1, 296), 160, 32);
      g.fillStyle = hot ? "#ffd98a" : "#c9b98f"; g.font = "600 26px Rajdhani, system-ui, sans-serif";
      g.fillText(clip(g, line2, 296), 160, 68);
      P.tex.needsUpdate = true;
    }

    function drawBoard(T, g, w, h) {
      if (!T) return;
      const v = T.v, st = N.st && N.st.tables ? N.st.tables[T.id] : null;
      g.fillStyle = "#14110d"; g.beginPath(); g.roundRect(0, 0, w, h, 26); g.fill();
      g.strokeStyle = "#8a7246"; g.lineWidth = 6; g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 22); g.stroke();
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = "#d8b46a"; g.font = "700 46px Rajdhani, system-ui, sans-serif";
      g.fillText(T.name.toUpperCase(), w / 2, 52);
      g.fillStyle = "#f1e6cc"; g.font = "600 34px Rajdhani, system-ui, sans-serif";
      let l1 = "", l2 = "";
      if (N.err) { l1 = "Offline"; l2 = ""; }
      else if (!st) { l1 = `${GAME_NAME[T.game]} · empty table`; l2 = "Sit down to open a game"; }
      else if (!v) { l1 = "Joining…"; }
      else if (!v.started) { l1 = `${GAME_NAME[T.game]} · ${lobbySeats(T).length} seated`; l2 = `Waiting for the leader to deal`; }
      else if (v.over) { l1 = "Game over"; l2 = v.result || ""; }
      else if (T.poker) {
        const who = v.turn != null && v.seats[v.turn] ? v.seats[v.turn].name : "";
        const side = (v.pots || []).length > 1 ? ` (${v.pots.length - 1} side pot${v.pots.length > 2 ? "s" : ""})` : "";
        l1 = `Hand ${v.handNo} · Pot ${fmt(v.pot)}${side} · Blinds ${fmt(v.big / 2)}/${fmt(v.big)}`;
        l2 = v.phase === "between" ? winLine(v) : `${who} to act`;
      } else {
        const sc = (v.scores || []).map((s, sd) => `${sideName(v, sd)} ${fmt(s)}`).join("  ·  ");
        l1 = `Hand ${v.handNo} · to ${fmt(v.target)}`;
        l2 = v.phase === "between" ? lastLog(v) : sc;
      }
      g.fillText(clip(g, l1, w - 50), w / 2, 118);
      g.fillStyle = "#c9b98f"; g.font = "500 30px Rajdhani, system-ui, sans-serif";
      g.fillText(clip(g, l2, w - 50), w / 2, 168);
      if (v && v.started && !T.poker && v.phase !== "between" && !v.over) {
        const who = v.seats[v.turn] ? v.seats[v.turn].name : "";
        g.fillStyle = "#e8c06a"; g.font = "600 28px Rajdhani, system-ui, sans-serif";
        g.fillText(clip(g, `${who} to ${v.phase === "draw" ? "draw" : "play"}`, w - 50), w / 2, 218);
      } else if (v && v.started) {
        g.fillStyle = "#8f866e"; g.font = "500 24px Rajdhani, system-ui, sans-serif";
        const left = T.nextAt ? Math.max(0, Math.ceil(T.nextAt - performance.now() / 1000)) : 0;
        const l3 = v.phase === "between" ? (v.over ? "" : left ? `Next hand in ${left}s` : "") : lastLog(v);
        g.fillText(clip(g, l3, w - 50), w / 2, 218);
      }
      // the standings along the bottom: everyone's points at poker, each side's canastas at canasta
      if (v && v.started && !N.err) {
        let row = "";
        if (T.poker) row = (v.table || []).map((p, i) => ({ n: (v.seats[i] || {}).name || "?", c: p.chips, out: p.out }))
          .filter(p => !p.out).sort((a, b) => b.c - a.c).map(p => `${p.n} ${fmt(p.c)}`).join("   ");
        else row = (v.canastas || []).map((c, sd) => `${sideName(v, sd)}: ${c} canasta${c === 1 ? "" : "s"}`).join("   ·   ")
          + (v.needCanastas > 1 ? `   (${v.needCanastas} to go out)` : "");
        g.fillStyle = "#b9a982"; g.font = "600 22px Rajdhani, system-ui, sans-serif";
        g.fillText(clip(g, row, w - 50), w / 2, h - 30);
      }
    }
    /** Who won the hand that just ended, from the server's results ("Ann wins 340 with Full house, Kings full of 3s"). */
    function winLine(v) {
      const won = wonBy(v), seats = Object.keys(won);
      if (!seats.length) return lastLog(v);
      const res = v.results || {}, names = seats.map(i => (v.seats[i] || {}).name || "?");
      const hand = res.showdown && res.pots && res.pots[0] && res.pots[0].hand;
      const total = seats.reduce((t, i) => t + won[i], 0);
      return `${names.join(" & ")} ${seats.length > 1 ? "split" : "wins"} ${fmt(total)}${hand ? " with " + hand : ""}`;
    }
    const lastLog = v => { const l = (v.log || []).filter(x => x.kind !== "admin"); return l.length ? l[l.length - 1].text : ""; };
    function sideName(v, sd) {
      const s = v.sides && v.sides[sd];
      if (!s) return "";
      return s.map(i => (v.seats[i] || {}).name || "?").join(" & ");
    }

    // ---- Sitting down ---------------------------------------------------------------------------------------------------
    function chairLabel(T, i) {
      const st = N.st && N.st.tables ? N.st.tables[T.id] : null;
      const occ = occupants(T)[i], mine = myChair(T);
      if (N.err || !N.st) return null;
      if (!st) return `Sit down: open a ${T.poker ? "poker" : "canasta"} game here`;
      if (!T.v) return null;
      if (mine === i) return ui.sitting && ui.sitting.t === T.id ? null : "Sit in your seat";
      if (mine != null) return null;
      if (occ) return null;
      if (inGame(T)) return null;
      if (T.v.over) return "Sit down for the next game";
      return `Sit down to play ${GAME_NAME[T.game]}`;
    }
    async function chairUse(T, i) {
      if (!N.sq || !N.sq.connected) { kit.toast(N.err || "Not connected to the games server yet."); connectRoom(); return; }
      const st = N.st && N.st.tables ? N.st.tables[T.id] : null;
      if (!st) return openGame(T);
      if (!T.v) { kit.toast("Joining that table…"); return; }
      const mine = myChair(T);
      if (mine != null) return sitIn(T, mine);
      const occ = occupants(T)[i];
      if (occ) { kit.toast(`${occ.name} has that seat.`); return; }
      if (inGame(T)) { kit.toast("A game is on at this table. Watch, or ask the leader for a seat (G opens the full game).", 4500); return; }
      await leaveOtherSeats(T);
      if (await act(T, "seat", { play: true })) {
        const c = myChair(T);
        sitIn(T, c != null ? c : i);
      }
    }
    async function leaveOtherSeats(T) {
      for (const O of tables) if (O !== T && O.v && !O.v.started && myChair(O) != null) await act(O, "seat", { play: false });
    }
    function sitIn(T, chair, moved) {
      const c = T.chairs[chair];
      if (!c || !inside) return;
      const viewing = !!view;
      if (view) view.release(), view = null;
      kit.teleport({ x: c.x, z: c.z, facing: c.facing });
      setTimeout(() => kit.emote("sit"), 40);
      ui.sitting = { t: T.id, chair };
      ui.focus = T.id;
      if (moved) kit.toast(`Your seat is now chair ${chair + 1}.`, 2500);
      if (!moved || viewing) setTimeout(() => tableView(T, chair), 450);
    }

    // ---- Table view: the camera leans in over your seat (or the nearest chair) and looks down at the felt -------------------
    let view = null;
    function tableView(T, chair) {
      T = T || focusT();
      if (!T || !inside) return;
      if (view) { view.release(); view = null; refresh(); return; }
      if (chair == null) chair = myChair(T);
      if (chair == null) {                                    // watching: the chair nearest you
        const pl = window.hangout && window.hangout.player;
        let bd = Infinity;
        T.chairs.forEach((c, i) => { const d = pl ? Math.hypot(pl.x - c.x, pl.z - c.z) : i; if (d < bd) { bd = d; chair = i; } });
      }
      const c = T.chairs[chair];
      const back = T.poker ? 0.35 : 0.25;
      const nx = (c.x - T.x), nz = (c.z - T.z), l = Math.hypot(nx, nz) || 1;
      const lookAt = at(c.sp, T.poker ? 0.05 : 0.12);
      view = kit.focus({ x: c.x + nx / l * back, y: T.poker ? 2.05 : 1.85, z: c.z + nz / l * back, look: [T.x + lookAt.x * 0.5, TOP, T.z + lookAt.z * 0.5], fov: T.poker ? 58 : 54,
        onExit: () => { view = null; refresh(); } });
      refresh();
    }
    let opening = null;                                       // the id of the table being opened, while it opens
    async function openGame(T) {
      if (opening) return;
      opening = T.id;
      kit.toast(`Opening ${GAME_NAME[T.game]} at ${T.name}…`);
      // Sit down straight away (whoever opens a table gets its first chair), so you're not left standing there while
      // the games server makes the game; the table view comes once the seat is really yours.
      const c0 = T.chairs[0];
      if (c0 && inside) {
        if (view) { view.release(); view = null; }
        kit.teleport({ x: c0.x, z: c0.z, facing: c0.facing });
        setTimeout(() => kit.emote("sit"), 40);
        ui.sitting = { t: T.id, chair: 0 }; ui.focus = T.id;
        hudSig = ""; renderHud();
      }
      try {
        await leaveOtherSeats(T);
        const code = await new Promise((resolve, reject) => {
          const s = kit.live.connect();
          const tm = setTimeout(() => { s.disconnect(); reject(new Error("The games server didn't answer.")); }, 9000);
          s.on("connect", () => s.emit("create", { game: T.game, playerId: me().id, name: me().name || "Guest" }, r => {
            clearTimeout(tm);
            s.disconnect();
            if (r && r.room) resolve(r.room); else reject(new Error((r && r.error) || "Couldn't open a game."));
          }));
        });
        if (await sqAct("table", { t: T.id, room: code })) {
          ui.focus = T.id;
          const wait = setInterval(() => { const c = myChair(T); if (c != null) { clearInterval(wait); sitIn(T, c); } }, 150);
          setTimeout(() => clearInterval(wait), 6000);
          kit.toast("Table open! Others can sit down, or Fill with bots from the panel on the right.", 5000);
        }
      } catch (e) {
        kit.toast(e.message || "Couldn't open a game.", 5000);
      } finally { opening = null; hudSig = ""; }
    }

    // ---- Full screen: the poker / canasta page over the room --------------------------------------------------------------
    let fullP = null;
    function openFull(T) {
      T = T || focusT();
      if (!T || !T.code) { kit.toast("Sit at a table first (or walk up to one that's playing)."); return; }
      const src = gameUrl(T.game, { room: T.code, embed: "1" });
      const p = fullP = kit.panel({ title: GAME_NAME[T.game], wide: true,
        html: `<iframe src="${src}" title="${esc(GAME_NAME[T.game])}" allow="autoplay; clipboard-write"
          style="display:block;width:100%;height:100%;border:0;background:#0b0d16"></iframe>
          <button type="button" class="kr-back">✕ Back to the Card Room</button>`,
        onClose: () => { if (fullP === p) fullP = null; refresh(); } });
      const box = p.el.closest(".panel");
      if (box) {
        Object.assign(box.style, { width: "100vw", height: "100dvh", maxHeight: "100dvh", borderRadius: "0", overflow: "hidden", border: "0" });
        const head = box.querySelector("header");
        if (head) head.style.display = "none";
      }
      Object.assign(p.el.style, { padding: "0", flex: "1", overflow: "hidden", position: "relative" });
      p.el.querySelector(".kr-back").addEventListener("click", () => p.close());
      refresh();
    }

    // ---- Which table the HUD is about: the one you sit at, else the nearest one --------------------------------------------
    function focusT() {
      const pl = window.hangout && window.hangout.player;
      const seated = tables.filter(T => myChair(T) != null);
      if (seated.length === 1) return seated[0];
      const pool = seated.length ? seated : tables;
      if (!pl) return pool.find(T => T.id === ui.focus) || null;
      let best = null, bd = Infinity;
      for (const T of pool) { const d = Math.hypot(pl.x - T.x, pl.z - T.z); if (d < bd) { bd = d; best = T; } }
      if (!seated.length && bd > 4.2) return null;
      return best;
    }

    // ---- The HUD ---------------------------------------------------------------------------------------------------------
    injectCss();
    const hud = document.createElement("aside");
    hud.className = "kr-hud"; hud.hidden = true;
    hud.innerHTML = `<div class="kr-top"><b class="kr-title"></b><span class="kr-tag"></span></div><p class="kr-sub"></p><div class="kr-btns"></div>`;
    const strip = document.createElement("div");
    strip.className = "kr-hand"; strip.hidden = true;
    let hudSig = "", stripSig = "";
    hud.addEventListener("click", e => { const b = e.target.closest("button[data-a]"); if (b) hudAction(b.dataset.a, b); });
    hud.addEventListener("input", e => {
      if (e.target.matches(".kr-range")) { ui.raise = Number(e.target.value); const n = hud.querySelector(".kr-num"); if (n) n.value = ui.raise; const r = hud.querySelector("[data-a=raise]"); if (r) r.textContent = `Raise to ${fmt(ui.raise)}`; }
      if (e.target.matches(".kr-num")) { ui.raise = Number(e.target.value); const r = hud.querySelector("[data-a=raise]"); if (r) r.textContent = `Raise to ${fmt(ui.raise)}`; }
    });
    strip.addEventListener("click", e => {
      const c = e.target.closest("[data-c]");
      if (c) { const k = c.dataset.c; if (ui.sel.has(k)) ui.sel.delete(k); else ui.sel.add(k); ui.hint = null; stripSig = ""; renderStrip(); hudSig = ""; renderHud(); return; }
      const m = e.target.closest("[data-m]");
      if (m) { ui.target = ui.target === m.dataset.m ? null : m.dataset.m; stripSig = ""; renderStrip(); }
    });

    function hudAction(a) {
      const T = focusT();
      if (!T) return;
      const v = T.v;
      if (a === "full") return openFull(T);
      if (a === "view") return tableView(T);
      if (a === "open") return openGame(T);
      if (a === "myseat") { const c = myChair(T); if (c != null) sitIn(T, c); return; }
      if (a === "sit") {
        const free = occupants(T).findIndex(p => !p);
        if (free < 0) { kit.toast("Every chair at this table is taken. Watch, or try the other table."); return; }
        return chairUse(T, free);
      }
      if (a === "stand") { ui.sitting = null; return act(T, "seat", { play: false }); }
      if (a === "fill") return act(T, "fill_bots");
      if (a === "bot") return act(T, "add_bot");
      if (a === "start") return act(T, "start");
      if (a === "clear") return sqAct("end", { t: T.id, over: !!(v && v.over) });
      if (a === "next") return act(T, "next_hand");
      if (a === "show") return act(T, "show");
      if (T.poker) {
        if (a === "raise") { const to = Math.round(ui.raise || (v.me || {}).minTo || 0); return act(T, "raise", { to }).then(ok => ok && (ui.raise = null)); }
        if (["fold", "check", "call", "allin"].includes(a)) return act(T, a);
        if (a === "half" || a === "pot") {
          const m = v.me || {}, pot = v.pot || 0;
          const to = Math.max(m.minTo, Math.min(m.maxTo, v.toCall + Math.round(pot * (a === "half" ? 0.5 : 1))));
          ui.raise = to; hudSig = ""; renderHud();
          return;
        }
      } else {
        if (a === "draw") return act(T, "draw").then(() => { ui.sel.clear(); });
        if (a === "take") { const g = groups(T, true); if (g) act(T, "take", { groups: g }).then(ok => ok && clearSel()); return; }
        if (a === "meld") { const g = groups(T, false); if (g) act(T, "meld", { groups: g }).then(ok => ok && clearSel()); return; }
        if (a === "discard") {
          if (ui.sel.size !== 1) { kit.toast("Pick one card in your hand to throw away."); return; }
          return act(T, "discard", { card: [...ui.sel][0] }).then(ok => ok && clearSel());
        }
        if (a === "clearsel") return clearSel();
        if (a === "hint") return showHint(T);
        if (a === "wait") return act(T, "wait");
      }
    }
    /** Canasta's Suggest (server/games/canasta.py suggest(): what the bots would do): pick those cards in your hand. */
    function showHint(T) {
      const sug = T.v && T.v.suggest;
      if (!sug || !sug.groups || !sug.groups.length) { kit.toast("Nothing to meld right now. Draw, then throw away a card you don't need."); return; }
      ui.sel.clear(); ui.target = null;
      const hand = T.v.hand || [];
      for (const g of sug.groups) for (const c of g.cards) if (hand.includes(c)) ui.sel.add(c);
      // keep the hint's own groups: it may put wild cards on two different ranks, which picking by hand can't say
      ui.hint = { groups: sug.groups.map(g => ({ ...g, cards: g.cards.slice() })), sig: [...ui.sel].sort().join(",") };
      stripSig = ""; hudSig = ""; renderStrip(); renderHud();
      kit.toast(sug.take ? "Picked: take the pile with these." : "Picked: meld these.", 3000);
    }
    function clearSel() { ui.sel.clear(); ui.target = null; ui.hint = null; stripSig = ""; hudSig = ""; renderStrip(); renderHud(); }
    /** Turn the picked cards into meld groups for the server: one group per rank, wild cards join the one rank picked
     *  (or the meld you tapped above your hand). Taking the pile adds its top card. */
    function groups(T, take) {
      const v = T.v, picked = [...ui.sel].filter(c => (v.hand || []).includes(c));
      if (ui.hint && ui.hint.sig === [...picked].sort().join(",")) return ui.hint.groups;   // the Hint, as the bots planned it
      const cards = take ? [...picked, v.pileTop] : picked;
      if (!picked.length && !take) { kit.toast("Pick the cards to meld first (tap them in your hand)."); return null; }
      const rk = c => (c.startsWith("JK") ? "JK" : c[0]);
      const by = new Map(), wilds = [];
      for (const c of cards) { if (!c) continue; if (WILD(c)) wilds.push(c); else { const r = rk(c); if (!by.has(r)) by.set(r, []); by.get(r).push(c); } }
      if (wilds.length) {
        const into = take ? rk(v.pileTop) : by.size === 1 ? [...by.keys()][0] : by.size === 0 ? ui.target : null;
        if (!into) { kit.toast(by.size ? "Wild cards can only go with one rank at a time. Meld them separately." : "Tap one of your side's melds above your hand to put the wild cards on it.", 4500); return null; }
        if (!by.has(into)) by.set(into, []);
        by.get(into).push(...wilds);
      }
      return [...by.entries()].map(([rank, cs]) => ({ rank, cards: cs }));
    }

    function renderHud() {
      if (!inside) { hud.hidden = true; strip.hidden = true; return; }
      const T = focusT();
      hud.hidden = !!fullP || !T;
      renderStrip();
      if (!T) return;
      const v = T.v, st = N.st && N.st.tables ? N.st.tables[T.id] : null;
      const chair = myChair(T), leader = !!(v && v.isHost), seated = chair != null;
      const sittingHere = seated && ui.sitting && ui.sitting.t === T.id;
      let tag = "", sub = N.err || "", btns = [];
      const B = (a, label, cls = "") => btns.push(`<button type="button" data-a="${a}" class="${cls}">${label}</button>`);
      if (!sub) {
        if (!N.st) sub = "Connecting to the Card Room…";
        else if (!st && opening === T.id) sub = `Opening the table for ${GAME_NAME[T.game]}…`;
        else if (!st) { sub = `Nobody's playing here. Sit in any chair to open a ${GAME_NAME[T.game]} table.`; B("open", "Open a table", "primary"); }
        else if (!v) sub = "Joining the table…";
        else if (!v.started || v.over) {
          const n = lobbySeats(T).length, need = v.minPlayers || 2;
          tag = v.over ? "Game over" : "Lobby";
          sub = v.over ? `${v.result || "Game over."} ${leader ? "Deal again, or clear the table." : ""}`
            : seated ? `You're in. ${n} seated (${need} to ${v.maxPlayers} play). ${leader ? "Fill the empty seats with bots, or deal." : "The leader deals when everyone's ready."}`
              : `${n} seated. Sit in a free chair to play.`;
          if (!seated) B("sit", "Take a seat", "primary");
          else if (!v.over) B("stand", "Leave seat");
          if (leader && v.botsAllowed && !v.over) { if (n < (v.botFill || need)) B("fill", "Fill with bots"); if (n < v.maxPlayers) B("bot", "Add a bot"); }
          if (leader && n >= need) B("start", v.over ? "Deal again" : T.poker ? "Deal" : "Start", "primary");
          if (st && (st.byId === youId(T) || v.over || leader)) B("clear", "Clear table", "ghost");
        } else if (T.poker) {
          const me_ = (v.table || [])[v.mySeat] || {};
          tag = `Hand ${v.handNo}`;
          if (!seated) sub = v.phase === "between" ? winLine(v) + "." : `Pot ${fmt(v.pot)}. ${v.seats[v.turn] ? v.seats[v.turn].name : ""} to act. You're watching.`;
          else if (myTurn(T)) {
            const m = v.me || {};
            sub = m.owe ? `${fmt(m.owe)} to call. Pot ${fmt(v.pot)}.` : `Nothing to call. Pot ${fmt(v.pot)}.`;
            B("fold", "Fold", "bad");
            if (m.canCheck) B("check", "Check"); else B("call", `Call ${fmt(m.callAmount)}`, "primary");
            if (m.canRaise) {
              const val = Math.max(m.minTo, Math.min(m.maxTo, ui.raise || m.minTo));
              ui.raise = val;
              const step = Math.max(1, Math.floor((v.big || 10) / 2));
              btns.push(`<div class="kr-raise"><input class="kr-range" type="range" min="${m.minTo}" max="${m.maxTo}" step="${step}" value="${val}"><input class="kr-num" type="number" min="${m.minTo}" max="${m.maxTo}" step="${step}" value="${val}"></div>`);
              B("half", "½ pot", "small"); B("pot", "Pot", "small");
              B("raise", `Raise to ${fmt(val)}`, "primary");
            }
            B("allin", "All in", "ghost");
          } else if (v.phase === "between") {
            const left = T.nextAt ? Math.max(0, Math.ceil(T.nextAt - performance.now() / 1000)) : 0;
            sub = winLine(v) + "." + (left ? ` Next hand in ${left}s.` : "");
            if (me_.cards && me_.cards[0] !== "??" && !(v.results && v.results.showdown) && !me_.folded) B("show", "Show my cards");
            if (leader) B("next", "Deal next hand", "primary");
          } else sub = me_.folded ? "You folded. Wait for the next hand." : me_.out ? "You're out of points. Watch the rest." : `${v.seats[v.turn] ? v.seats[v.turn].name : "Someone"} to act.`;
          if (seated) tag += ` · ${fmt(me_.chips)} pts`;
        } else {
          tag = `Hand ${v.handNo}`;
          const sd = v.mySide;
          if (!seated) sub = v.phase === "between" ? lastLog(v) : `${v.seats[v.turn] ? v.seats[v.turn].name : ""} to ${v.phase === "draw" ? "draw" : "play"}. You're watching.`;
          else if (v.phase === "between") {
            const left = T.nextAt ? Math.max(0, Math.ceil(T.nextAt - performance.now() / 1000)) : 0;
            sub = lastLog(v) + (left ? ` Next hand in ${left}s.` : "");
            B("next", "Deal next hand", "primary");
            if (left) B("wait", "Wait", "ghost");                // hold the deal (e.g. to read the score table)
          }
          else if (myTurn(T)) {
            const need = sd != null && (v.minMeld || [])[sd] ? ` Your first meld needs ${v.minMeld[sd]} points.` : "";
            if (v.phase === "draw") {
              sub = `Your turn: draw from the stock, or pick cards that match the pile's top card and take the pile.${need}`;
              B("draw", "Draw", "primary"); B("take", ui.sel.size ? `Take the pile with ${ui.sel.size}` : "Take the pile");
            } else {
              sub = `Meld what you can, then throw one card away.${need}`;
              B("meld", ui.sel.size ? `Meld ${ui.sel.size}` : "Meld", "primary"); B("discard", "Discard", ui.sel.size === 1 ? "primary" : "");
            }
            if (v.suggest) B("hint", "Hint", "ghost");
            if (ui.sel.size) B("clearsel", "Clear picks", "ghost");
          } else sub = `${v.seats[v.turn] ? v.seats[v.turn].name : "Someone"} to ${v.phase === "draw" ? "draw" : "play"}.`;
          if (sd != null) tag += ` · ${fmt((v.scores || [])[sd])} pts`;
        }
      }
      if (seated && !sittingHere && v && v.started) B("myseat", "Go to my seat");
      if (st) B("view", view ? `Step back <kbd>V</kbd>` : `Table view <kbd>V</kbd>`, "ghost");
      if (T.code) B("full", `Full game <kbd>G</kbd>`, "ghost");
      const sig = [T.id, tag, sub, btns.join(""), !!fullP].join("|");
      if (sig === hudSig) return;
      hudSig = sig;
      hud.querySelector(".kr-title").textContent = T.name;
      hud.querySelector(".kr-tag").textContent = tag;
      hud.querySelector(".kr-sub").textContent = sub;
      hud.querySelector(".kr-btns").innerHTML = btns.join("");
    }

    function cardHtml(c, opts = {}) {
      if (!c || c === "??") return `<span class="kr-card back"></span>`;
      if (c.startsWith("JK")) return `<span class="kr-card joker${opts.sel ? " sel" : ""}" ${opts.pick ? `data-c="${esc(c)}"` : ""}><b>★</b><i>JOKER</i></span>`;
      const r = c[0], s = c[1], red = s === "h" || s === "d";
      return `<span class="kr-card${red ? " red" : ""}${opts.sel ? " sel" : ""}${WILD(c) ? " wild" : ""}" ${opts.pick ? `data-c="${esc(c)}"` : ""}><b>${RANK_TXT(r)}</b><i>${SUIT[s] || ""}</i></span>`;
    }
    function renderStrip() {
      const T = focusT(), v = T && T.v;
      let html = "";
      if (inside && !fullP && v && v.started && v.mySeat != null) {
        if (T.poker) {
          const p = (v.table || [])[v.mySeat];
          if (p && p.cards && !p.folded) {
            const have = pokerHandName([...p.cards, ...(v.board || [])]);
            html = `${have ? `<div class="kr-have">You have <b>${esc(have)}</b></div>` : ""}<div class="kr-cards">${p.cards.map(c => cardHtml(c)).join("")}</div>`;
          }
        } else if (v.hand) {
          for (const c of [...ui.sel]) if (!v.hand.includes(c)) ui.sel.delete(c);
          const mine = v.mySide != null ? (v.melds || [])[v.mySide] || [] : [];
          const melds = mine.length && myTurn(T) && v.phase === "play" ? `<div class="kr-melds">${mine.map(m => `<button type="button" data-m="${esc(m.rank)}" class="${ui.target === m.rank ? "on" : ""}">${RANK_TXT(m.rank)} ×${m.cards.length}</button>`).join("")}</div>` : "";
          const pick = myTurn(T);
          html = `${melds}<div class="kr-cards fan">${v.hand.map(c => cardHtml(c, { pick, sel: ui.sel.has(c) })).join("")}</div>`;
        }
      }
      if (html === stripSig) return;
      stripSig = html;
      strip.innerHTML = html;
      strip.hidden = !html;
    }

    function refresh() {
      for (const T of tables) {
        T.chairs.forEach((c, i) => { const l = chairLabel(T, i); c.use.label = l || ""; c.use.r = l ? 0.95 : 0; });
        T.board.redraw();
      }
      syncStandIns();
      renderHud();
      if (kit.solo && kit.solo.cards) kit.solo.cards(tables);    // a game page's 3D view (hangout/solo.js) aims its camera from this
    }

    // ---- Stand-ins: bots and people playing from the page or Discord sit in their chairs -----------------------------------
    function syncStandIns() {
      // (a game page's 3D view, kit.solo, has nobody walking about: everyone at the table, you too, is a stand-in)
      const here = new Set(kit.solo ? [] : [me().id, ...kit.people().map(p => p.id)]);
      const wantMap = new Map();
      if (inside) for (const T of tables) {
        occupants(T).forEach((p, i) => {
          if (!p || !p.id || here.has(p.id) || (!kit.solo && p.id === youId(T))) return;
          wantMap.set(`${T.id}:${p.id}`, { p, c: T.chairs[i] });
        });
      }
      for (const [k, a] of stand) if (!wantMap.has(k)) { a.group.removeFromParent(); a.dispose && a.dispose(); stand.delete(k); }
      for (const [k, w] of wantMap) {
        let a = stand.get(k);
        if (!a) {
          a = new AV.Avatar(lookFor(w.p.name + w.p.id), botName(w.p));
          a.play("sit");
          if (kit.solo) a.tag.visible = false;            // a game page's 3D view: the plates on the felt say who it is
          kit.add(a.group);
          stand.set(k, a);
        }
        a.group.position.set(w.c.x, 0, w.c.z);
        a.group.rotation.y = w.c.facing;
      }
    }
    function lookFor(seed) {
      let n = 7;
      for (const c of String(seed)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
      const pick = (a, k) => a[(n >>> k) % a.length];
      const styles = (AV.STYLES || []).map(s => s.id);
      return AV.cleanLook({ style: styles.length ? pick(styles, 0) : undefined, body: pick(AV.BODY_COLORS, 3), accent: pick(AV.ACCENT_COLORS, 7),
        skin: pick(AV.SKIN_COLORS.slice(0, 6), 11), hat: (n >>> 15) % 3 ? "none" : pick(AV.HATS, 17), face: "natural" });
    }

    // ---- Keys: G opens the full game --------------------------------------------------------------------------------------
    const onKey = e => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
      if (document.querySelector(".panel-wrap") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "g") { e.preventDefault(); openFull(); }
      if (e.key.toLowerCase() === "v") { e.preventDefault(); tableView(); }
    };

    /** The lamps over the felts hang at head height for the camera: let the engine hide one while it's between the camera
     *  and you (main.js fadeInTheWay reads the room's camFade list; kit.pendant joins it the same way). */
    function lampsOutOfTheWay() {
      const R = window.hangout && window.hangout.room;
      if (kit.solo || !R || R.root !== kit.root) return;
      R.camFade = R.camFade || [];
      for (const T of tables) if (!R.camFade.includes(T.lampG)) R.camFade.push(T.lampG);
    }

    // ---- Coming and going ---------------------------------------------------------------------------------------------------
    kit.onEnter(() => {
      inside = true;
      lampsOutOfTheWay();
      if (!kit.solo) {                                     // a game page's 3D view has the page's own controls instead
        if (!hud.isConnected) document.body.appendChild(hud);
        if (!strip.isConnected) document.body.appendChild(strip);
        addEventListener("keydown", onKey);
      }
      connectRoom();
      refresh();
    });
    kit.onLeave(() => {
      inside = false;
      removeEventListener("keydown", onKey);
      hud.remove(); strip.remove();
      if (fullP) fullP.close();
      if (view) { view.release(); view = null; }
      for (const T of tables) closeTable(T);
      if (N.sq) { N.sq.disconnect(); N.sq = null; }
      N.st = null; ui.sitting = null; hudSig = stripSig = "";
      for (const [, a] of stand) { a.group.removeFromParent(); a.dispose && a.dispose(); }
      stand.clear();
    });

    // ---- Every frame: cards glide to their places, boards face you, the turn ring fades ------------------------------------
    let hudT = 0, peopleT = 0, peopleSig = "";
    const camPos = new THREE.Vector3();
    kit.onFrame((dt, t) => {
      const k = Math.min(1, dt * 9);
      const glide = m => {                                   // one card a step toward its place (after its deal delay)
        const to = m.userData.to;
        if (!to) return;
        if (m.userData.wait > 0) { m.userData.wait -= dt; return; }
        m.position.x += (to.x - m.position.x) * k;
        m.position.z += (to.z - m.position.z) * k;
        const lift = Math.min(0.08, Math.hypot(to.x - m.position.x, to.z - m.position.z) * 0.5);
        m.position.y += (to.y + lift - m.position.y) * k;
        let dr = to.ry - m.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
        m.rotation.y += dr * k;
        m.userData.flip += (to.flip - m.userData.flip) * k;
        m.rotation.x = m.userData.flip;
      };
      const nowS = performance.now() / 1000;
      for (const T of tables) {
        for (const [, m] of T.live) glide(m);
        if (T.dying.length) {                                // folded / discarded cards: slide to the middle, then go
          for (const m of T.dying) { glide(m); m.userData.die -= dt; if (m.userData.die <= 0) m.removeFromParent(); }
          T.dying = T.dying.filter(m => m.userData.die > 0);
        }
        if (T.chipMove) drawChips(T, Math.min(1, dt * 7));
        // the turn ring fades in and out but holds steady while it's showing (nothing on the felt pulses or blinks)
        T.ring += (T.ringTo - T.ring) * Math.min(1, dt * 3);
        T.turnRing.material.opacity = T.ring * 0.62;
        T.turnRing.visible = T.ring > 0.01;
        // the "next hand in" count on the wall board ticks once a second
        const left = T.nextAt ? Math.max(0, Math.ceil(T.nextAt - nowS)) : -1;
        if (left !== T.nextShown) { T.nextShown = left; T.board.redraw(); hudSig = ""; }
      }
      // stand-ins' name tags step aside when the camera is right next to them (table view sits among them); the
      // plates on the felt say who's who up close
      const cam = window.hangout && window.hangout.camera;
      for (const [, a] of stand) {
        a.update(dt, 0, 0, { seatH: 0.49 });
        if (cam && !kit.solo) a.tag.visible = Math.hypot(cam.position.x - a.group.position.x, cam.position.z - a.group.position.z) > 2.4;
      }
      hudT += dt;
      if (hudT > 0.3) { hudT = 0; renderHud(); }
      peopleT += dt;
      if (peopleT > 1) {
        peopleT = 0;
        const sig = kit.people().map(p => p.id).sort().join(",");
        if (sig !== peopleSig) { peopleSig = sig; refresh(); }
        // stood up from your chair? then you're not "sitting" any more (you keep the seat)
        const pl = window.hangout && window.hangout.player;
        if (ui.sitting && pl) {
          const T = tables.find(x => x.id === ui.sitting.t), c = T && T.chairs[ui.sitting.chair];
          if (!c || Math.hypot(pl.x - c.x, pl.z - c.z) > 0.6) ui.sitting = null;
        }
      }
    });
  },
};

// ---- Textures ------------------------------------------------------------------------------------------------------------
// ---- Dec 9 dressing (warm clubhouse): a fireplace corner with the rule book, bookcases, pictures and sconces ----------
// Table boards moved from over the tables onto the side walls; nothing hangs from the ceiling but the lamps.
function dressRoom(kit, low) {
  // fireplace on the south wall, west of the door: a chunky stone surround, a mantel, a steady ember glow (no flicker)
  const fx = -7.4, fz = D / 2;
  kit.model({ x: fx, z: fz - 0.3, parts: [
    { w: 2.7, h: 0.14, d: 0.8, z: -0.05, r: 0.04, color: "#4e463f" },
    ...[-1, 1].map(sx => ({ w: 0.7, h: 1.35, d: 0.62, x: sx * 0.98, r: 0.06, color: "#6a6058" })),
    { w: 1.3, h: 0.45, d: 0.62, y: 0.9, r: 0.06, color: "#6a6058" },
    { w: 1.3, h: 0.9, d: 0.5, z: 0.08, r: 0.02, color: "#1a120d" },
    { w: 1.1, h: 0.28, d: 0.04, y: 0.12, z: -0.18, r: 0.01, color: "#ff8a3a", glow: 0.8 },
    ...[0, 1, 2].map(i => ({ shape: "cyl", r: 0.07, h: 0.7, x: -0.35 + i * 0.35, y: 0.18, z: -0.15, rz: Math.PI / 2, sides: 10, color: "#4a2e1c" })),
    { w: 2.95, h: 0.12, d: 0.78, y: 1.35, z: -0.06, r: 0.04, color: "#4a2e1c" },
    { w: 2.0, h: 2.6, d: 0.3, y: 1.47, z: 0.1, r: 0.06, color: "#5e544c" },
    ...[[-1.1, "#c8b48a"], [-0.95, "#8a6a2a"], [1.0, "#3f6b3a"]].map(([dx, c]) => ({ shape: "lathe", x: dx, y: 1.47, z: -0.15, points: [[0, 0], [0.05, 0], [0.05, 0.17], [0.02, 0.23], [0.018, 0.28], [0, 0.28]], sides: 10, color: c })),
  ], block: { w: 2.6, d: 0.6, h: 1.35 } });
  picture(kit, fx, 2.45, fz - 0.39, Math.PI, 1.3, 0.95, "ace");
  kit.lamp({ x: fx, y: 0.5, z: fz - 1.1, color: "#ff9a4a", intensity: 3.2, distance: 5 });
  kit.rug({ x: fx, z: fz - 2.1, w: 3.6, d: 2.0, color: "#5a2a1c" });               // ends at z 6.1: clear of the canasta table's rug
  kit.rug({ x: fx, z: fz - 2.1, y: 0.003, w: 3.3, d: 1.7, color: "#7a3a24" });
  for (const [x, f] of [[fx - 1.1, Math.PI * 0.85], [fx + 1.1, -Math.PI * 0.85]]) armchair(kit, { x, z: fz - 2.2, ry: f, color: "#6a2a2e", label: "Sit by the fire" });
  roundTable(kit, { x: fx, z: fz - 2.55, r: 0.34, h: 0.62 });
  // the rule book on the little table
  const book = kit.rbox({ x: fx, z: fz - 2.55, y: 0.63, w: 0.34, d: 0.26, h: 0.06, r: 0.012, color: "#7a2f35" });
  kit.rbox({ x: fx + 0.01, z: fz - 2.55, y: 0.635, w: 0.33, d: 0.24, h: 0.05, r: 0.008, color: "#efe6d2", shadow: false });
  const openRules = () => kit.panel({ title: "House rules", html: RULES });
  kit.use({ x: fx, z: fz - 3.3, r: 1.2, label: "Read the rule book", onUse: openRules });
  kit.click(book, openRules);
  // east of the door: bookcases and a reading lamp
  for (const x of [5.0, 7.0]) bookcase(kit, { x, z: D / 2 - 0.3, ry: Math.PI, w: 1.9, h: 2.5, low });
  floorLamp(kit, { x: 8.6, z: D / 2 - 0.6 });
  plant(kit, { x: W / 2 - 0.8, z: D / 2 - 0.8, size: 1.05 });
  plant(kit, { x: -W / 2 + 0.8, z: D / 2 - 0.8, size: 1.05 });
  // pictures on the side walls, between the table boards, and brass sconces along them (every other one lit)
  for (const side of [-1, 1]) {
    picture(kit, side * (W / 2 - 0.05), 2.35, -7.2, -side * Math.PI / 2, 1.0, 0.75, side < 0 ? "spade" : "heart");
    picture(kit, side * (W / 2 - 0.05), 2.35, 7.3, -side * Math.PI / 2, 1.0, 0.75, side < 0 ? "club" : "diamond");
    [-5.3, -0.7, 2.0, 6.0].forEach((z, i) => sconce(kit, { x: side * (W / 2 - 0.04), y: 2.2, z, ry: -side * Math.PI / 2, light: i % 2 === 0, intensity: 1.4, distance: 4 }));
  }
  // two more pictures over the bar's back wall
  picture(kit, -5.6, 2.4, -D / 2 + 0.06, 0, 1.4, 1.0, "chips");
  picture(kit, 5.6, 2.4, -D / 2 + 0.06, 0, 1.4, 1.0, "cards");
}

const RULES = `<div style="line-height:1.5">
  <h3 style="margin:.2em 0">Poker (Texas Hold'em)</h3>
  <p class="muted">Two cards each, five shared on the table. Best five-card hand wins. From best to worst:</p>
  <ol style="margin:.3em 0 1em 1.2em;padding:0">
    <li>Royal flush: A K Q J 10, one suit</li><li>Straight flush: five in a row, one suit</li><li>Four of a kind</li>
    <li>Full house: three of a kind and a pair</li><li>Flush: five of one suit</li><li>Straight: five in a row</li>
    <li>Three of a kind</li><li>Two pair</li><li>One pair</li><li>High card</li></ol>
  <h3 style="margin:.2em 0">Canasta (partners sit opposite)</h3>
  <ul style="margin:.3em 0 0 1.2em;padding:0">
    <li>Draw from the stock, or take the whole discard pile if you can meld its top card.</li>
    <li>Meld three or more of a rank. 2s and jokers are wild (never more wilds than natural cards).</li>
    <li>Seven of a rank is a canasta: natural (no wilds) 500, mixed 300.</li>
    <li>Your side needs a canasta before anyone can go out. Discard one card to end your turn.</li>
    <li>Red 3s go face up for 100 each. Black 3s block the pile.</li></ul>
  <p class="muted" style="margin-top:1em">Sit in any chair to play. V shows your table view, G opens the full game.</p></div>`;

/** A framed painting on a wall, drawn on a canvas: card suits, chips, a fanned hand or the ACE crest. */
function picture(kit, x, y, z, ry, w, h, kind) {
  const fx = Math.sin(ry), fz = Math.cos(ry);
  kit.rbox({ x, z, ry, y: y - h / 2 - 0.08, w: w + 0.18, d: 0.08, h: h + 0.16, r: 0.035, color: "#8a7246", shadow: false, matOpts: { roughness: 0.6, metalness: 0.3 } });
  kit.canvas({ x: x + fx * 0.05, z: z + fz * 0.05, ry, y, w, h, px: 400, lit: true, draw(g, W, H) {
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#2b3a30"); bg.addColorStop(1, "#16211b");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.textAlign = "center"; g.textBaseline = "middle";
    const suit = { spade: ["♠", "#efe6d2"], heart: ["♥", "#b8322e"], club: ["♣", "#efe6d2"], diamond: ["♦", "#b8322e"] }[kind];
    if (suit) { g.fillStyle = suit[1]; g.font = `${H * 0.7}px serif`; g.fillText(suit[0], W / 2, H * 0.54); return; }
    if (kind === "ace") {
      g.fillStyle = "#d8b46a"; g.font = `700 ${H * 0.42}px Rajdhani, serif`; g.fillText("ACE", W / 2, H * 0.45);
      g.font = `600 ${H * 0.1}px Rajdhani, serif`; g.fillStyle = "#c9b48a"; g.fillText("CARD ROOM · EST. 2026", W / 2, H * 0.75);
      return;
    }
    if (kind === "chips") {
      const cols = ["#b8322e", "#2f6b8a", "#efe6d2", "#2f8a4a", "#1e1e1e"];
      for (let s = 0; s < 5; s++) for (let k = 0; k < 4 + (s % 3); k++) {
        const cx = W * (0.2 + s * 0.15), cy = H * 0.78 - k * H * 0.07;
        g.fillStyle = cols[s]; g.beginPath(); g.ellipse(cx, cy, W * 0.06, H * 0.035, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 2; g.stroke();
      }
      return;
    }
    // a fanned hand of cards
    const cards = [["A", "♠", "#1e1e1e"], ["A", "♥", "#b8322e"], ["A", "♦", "#b8322e"], ["A", "♣", "#1e1e1e"]];
    cards.forEach(([r, s2, c], i) => {
      g.save(); g.translate(W / 2, H * 0.9); g.rotate((i - 1.5) * 0.28);
      g.fillStyle = "#f4efe3"; g.fillRect(-W * 0.11, -H * 0.62, W * 0.22, H * 0.46);
      g.fillStyle = c; g.font = `700 ${H * 0.12}px serif`; g.fillText(r + s2, 0, -H * 0.5);
      g.restore();
    });
  } });
}

function clip(g, text, max) {
  text = String(text || "");
  if (g.measureText(text).width <= max) return text;
  while (text.length > 1 && g.measureText(text + "…").width > max) text = text.slice(0, -1);
  return text + "…";
}
function canvasTex(THREE, w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}
function planks(THREE) {
  return canvasTex(THREE, 512, 512, (g, w, h) => {
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = r * h / rows;
      let x = -((r * 137) % 200);
      while (x < w) {
        const len = 180 + ((r * 53 + x) % 140);
        const l = 22 + ((r * 7 + Math.floor(x)) % 9);
        g.fillStyle = `hsl(24, 32%, ${l}%)`;
        g.fillRect(x, y, len, h / rows);
        g.strokeStyle = "rgba(0,0,0,.35)"; g.lineWidth = 2; g.strokeRect(x, y, len, h / rows);
        for (let k = 0; k < 6; k++) { g.strokeStyle = "rgba(0,0,0,.08)"; g.beginPath(); const yy = y + 6 + k * (h / rows - 12) / 5; g.moveTo(x, yy); g.lineTo(x + len, yy + ((k % 2) ? 2 : -2)); g.stroke(); }
        x += len;
      }
    }
  }, [5, 5]);
}
function feltTex(THREE, poker) {
  return canvasTex(THREE, 1024, poker ? 512 : 1024, (g, w, h) => {
    g.fillStyle = "#1d5a3a"; g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
    const grd = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, Math.max(w, h) * 0.6);
    grd.addColorStop(0, "rgba(255,240,200,.08)"); grd.addColorStop(1, "rgba(0,0,0,.28)");
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(232, 214, 160, .32)"; g.lineWidth = 5;
    g.textAlign = "center"; g.textBaseline = "middle";
    if (poker) {
      g.beginPath(); g.roundRect(w * 0.26, h * 0.36, w * 0.48, h * 0.28, 16); g.stroke();
      g.fillStyle = "rgba(232, 214, 160, .2)"; g.font = "700 46px Georgia, serif";
      g.fillText("ACE POKER NIGHT", w / 2, h * 0.2);
    } else {
      g.beginPath(); g.roundRect(w * 0.36, h * 0.43, w * 0.28, h * 0.14, 16); g.stroke();
      g.fillStyle = "rgba(232, 214, 160, .18)"; g.font = "700 54px Georgia, serif";
      g.fillText("CANASTA", w / 2, h * 0.33);
    }
  });
}
/** ExtrudeGeometry's top face gets UVs in shape units: map them onto the whole texture instead. */
function fixFeltUV(geo, w, d) {
  const uv = geo.attributes.uv, pos = geo.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, -pos.getZ(i) / d + 0.5);
  uv.needsUpdate = true;
}
function cardBack(THREE) {
  return canvasTex(THREE, 160, 224, (g, w, h) => {
    g.fillStyle = "#f4efe4"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#7a1f2b"; g.beginPath(); g.roundRect(9, 9, w - 18, h - 18, 10); g.fill();
    g.strokeStyle = "rgba(255, 226, 170, .55)"; g.lineWidth = 2;
    for (let k = -h; k < w + h; k += 14) { g.beginPath(); g.moveTo(k, 9); g.lineTo(k + h, h - 9); g.stroke(); g.beginPath(); g.moveTo(k + h, 9); g.lineTo(k, h - 9); g.stroke(); }
    g.fillStyle = "#7a1f2b"; g.beginPath(); g.arc(w / 2, h / 2, 30, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#e8c98a"; g.lineWidth = 3; g.stroke();
    g.fillStyle = "#e8c98a"; g.font = "700 26px Rajdhani, Georgia, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("ACE", w / 2, h / 2 + 1);
  });
}
function cardFace(THREE, k) {
  return canvasTex(THREE, 160, 224, (g, w, h) => {
    g.fillStyle = "#fbf8f1"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(0,0,0,.18)"; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
    g.textAlign = "center"; g.textBaseline = "middle";
    if (k === "JK") {
      g.fillStyle = "#7a1f2b"; g.font = "700 30px Rajdhani, Georgia, sans-serif";
      g.fillText("JOKER", w / 2, 34); g.fillText("JOKER", w / 2, h - 34);
      g.font = "92px Georgia, serif"; g.fillStyle = "#c9a45a"; g.fillText("★", w / 2, h / 2 + 4);
      return;
    }
    const r = k[0], s = k[1], red = s === "h" || s === "d";
    g.fillStyle = red ? "#c8212f" : "#15151a";
    const rt = r === "T" ? "10" : r;
    g.font = `700 ${rt.length > 1 ? 44 : 52}px Rajdhani, Georgia, sans-serif`;
    g.fillText(rt, 34, 36);
    g.font = "38px Georgia, serif"; g.fillText({ s: "♠", h: "♥", d: "♦", c: "♣" }[s], 34, 78);
    g.font = "104px Georgia, serif"; g.fillText({ s: "♠", h: "♥", d: "♦", c: "♣" }[s], w / 2 + 12, h / 2 + 26);
    g.save(); g.translate(w, h); g.rotate(Math.PI);
    g.font = `700 ${rt.length > 1 ? 44 : 52}px Rajdhani, Georgia, sans-serif`; g.fillText(rt, 34, 36);
    g.restore();
  });
}

function injectCss() {
  if (document.getElementById("cardroom-css")) return;
  const s = document.createElement("style");
  s.id = "cardroom-css";
  s.textContent = `
  .kr-hud { position: fixed; right: max(14px, env(safe-area-inset-right)); top: 50%; transform: translateY(-50%); z-index: 17; width: 270px;
    padding: 12px 14px; border-radius: 14px; background: rgba(18, 16, 12, .9); border: 1px solid rgba(216, 180, 106, .4);
    font-family: Rajdhani, system-ui, sans-serif; color: #f1e6cc; }
  .kr-hud[hidden], .kr-hand[hidden] { display: none; }
  .kr-top { display: flex; align-items: baseline; gap: 8px; }
  .kr-title { font: 700 19px/1.1 Rajdhani, sans-serif; letter-spacing: .03em; text-transform: uppercase; color: #fff; flex: 1; }
  .kr-tag { font: 700 15px Rajdhani, sans-serif; color: #d8b46a; font-variant-numeric: tabular-nums; }
  .kr-sub { margin: 6px 0 9px; font-size: 14px; line-height: 1.35; color: #e2d6bb; font-family: system-ui, sans-serif; }
  .kr-btns { display: flex; flex-wrap: wrap; gap: 6px; }
  .kr-btns button { flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 10px; border-radius: 9px; cursor: pointer;
    border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff; font: 700 15px Rajdhani, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
  .kr-btns button:hover { background: rgba(216, 180, 106, .28); }
  .kr-btns button.primary { background: #2f6b46; border-color: #5fa57a; }
  .kr-btns button.primary:hover { background: #3a7f55; }
  .kr-btns button.bad { background: rgba(160, 40, 40, .55); border-color: rgba(255,120,120,.4); }
  .kr-btns button.ghost { background: transparent; }
  .kr-btns button.small { flex: 0 0 auto; padding: 5px 9px; font-size: 13px; }
  .kr-btns kbd { min-width: 20px; height: 20px; font-size: 12px; }
  .kr-raise { display: flex; gap: 6px; width: 100%; align-items: center; }
  .kr-raise .kr-range { flex: 1; accent-color: #d8b46a; }
  .kr-raise .kr-num { width: 84px; padding: 5px 6px; border-radius: 7px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.35); color: #fff; font: 600 15px Rajdhani, sans-serif; }
  .kr-back { position: absolute; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 2; padding: 9px 18px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,.22); background: rgba(11,10,18,.88); color: #fff; font: 700 15px Rajdhani, system-ui, sans-serif; letter-spacing: .05em;
    text-transform: uppercase; cursor: pointer; }
  .kr-back:hover { background: rgba(216, 180, 106, .6); }
  .kr-hand { position: fixed; left: 50%; bottom: calc(max(12px, env(safe-area-inset-bottom)) + 118px); transform: translateX(-50%); z-index: 16;
    display: flex; flex-direction: column; align-items: center; gap: 8px; max-width: min(96vw, 1100px); pointer-events: none; }
  .kr-cards { display: flex; justify-content: center; pointer-events: auto; }
  .kr-cards.fan .kr-card + .kr-card { margin-left: -18px; }
  .kr-card { position: relative; width: 58px; height: 82px; border-radius: 7px; background: #fbf8f1; border: 1px solid rgba(0,0,0,.25); color: #15151a;
    display: flex; flex-direction: column; align-items: center; justify-content: center; font-family: Rajdhani, Georgia, sans-serif; box-shadow: 0 3px 10px rgba(0,0,0,.45);
    transition: transform .15s ease; user-select: none; }
  .kr-card b { font: 700 26px/1 Rajdhani, Georgia, sans-serif; }
  .kr-card i { font-style: normal; font-size: 24px; line-height: 1; }
  .kr-card.red { color: #c8212f; }
  .kr-card.joker { color: #7a1f2b; } .kr-card.joker i { font: 700 11px Rajdhani, sans-serif; letter-spacing: .08em; }
  .kr-card.wild { box-shadow: 0 0 0 2px #d8b46a inset, 0 3px 10px rgba(0,0,0,.45); }
  .kr-card.back { background: repeating-linear-gradient(45deg, #7a1f2b 0 6px, #8e2a37 6px 12px); }
  .kr-card[data-c] { cursor: pointer; }
  .kr-card[data-c]:hover { transform: translateY(-6px); }
  .kr-card.sel { transform: translateY(-16px); box-shadow: 0 0 0 3px #e8c06a, 0 8px 16px rgba(0,0,0,.5); }
  .kr-melds { display: flex; gap: 6px; pointer-events: auto; flex-wrap: wrap; justify-content: center; }
  .kr-melds button { padding: 4px 10px; border-radius: 8px; border: 1px solid rgba(216,180,106,.5); background: rgba(18,16,12,.85); color: #f1e6cc;
    font: 700 14px Rajdhani, sans-serif; cursor: pointer; }
  .kr-melds button.on { background: #8a7246; color: #fff; }
  .kr-have { padding: 4px 12px; border-radius: 999px; background: rgba(18, 16, 12, .85); border: 1px solid rgba(216, 180, 106, .35);
    color: #e2d6bb; font: 600 14px Rajdhani, system-ui, sans-serif; letter-spacing: .03em; }
  .kr-have b { color: #f1d28a; font-weight: 700; }
  @media (max-width: 760px), (max-height: 500px) {
    .kr-hud { top: max(60px, env(safe-area-inset-top)); transform: none; width: 200px; padding: 8px 10px; border-radius: 12px; }
    .kr-title { font-size: 15px; }
    .kr-sub { font-size: 12px; margin: 4px 0 6px; }
    .kr-btns { gap: 4px; }
    .kr-btns button { padding: 6px 8px; font-size: 13px; border-radius: 8px; }
    .kr-card { width: 40px; height: 58px; } .kr-card b { font-size: 19px; } .kr-card i { font-size: 17px; }
    .kr-cards.fan .kr-card + .kr-card { margin-left: -14px; }
    .kr-hand { bottom: calc(max(10px, env(safe-area-inset-bottom)) + 90px); }
  }
  body.touch .kr-btns kbd { display: none; }
  `;
  document.head.appendChild(s);
}
