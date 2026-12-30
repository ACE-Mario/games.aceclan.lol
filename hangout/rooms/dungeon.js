// The Walk-in Dungeon: an ACE Tabletop map built as a 3D level you can walk round with your Hangout avatar.
//
// Every square of the map becomes 2 m of floor. Painted walls stand up as stone, doors hang in their doorways (walk up
// and press E to open or shut them, exactly like clicking them in Tabletop), props become little 3D models, labels float
// over the places they name, and every token stands on its square as a paper mini. Players only get what Tabletop shows
// them: squares still under the fog are a wall of black mist that you can't walk into, and it lifts as the party
// explores (move your token from here with "Bring my token here" (B), or in Tabletop as usual). The DM sees the whole map,
// with the squares the players haven't seen yet shaded, and can walk any scene of the campaign.
//
// How it works: like the Campaign Map Room, the room opens its own games-server connection and joins the campaign
// ("c:<slug>") with your usual player id, so the server decides what each person gets. Nothing new on the server.
// The campaign is shared by everyone in the room (kit.net "dg-ask"/"dg-camp"); which scene the DM walks is their own.
//
// The room itself is a small stone entrance hall (door back to the Hallway, a model of the map on a plinth, and an
// archway into the level). The level is built north of it, far enough away that the hall's walls hide it.

import { makeCreature, kindOf, ghostly } from "./dungeon/creatures.js?v=20261229dg";
import { makeDice } from "./dungeon/dice.js?v=20261208snd";
import { makeDungeonSound } from "./dungeon/sound.js?v=20261208snd";
import { makeBuilder } from "./dungeon/build.js?v=20261208b";
import { makeTable } from "./dungeon/table.js?v=20261229dg";

const CELL = 2.0;                 // metres per map square
const WALLH = 3.4;                // painted walls
const ROCKH = 3.0;                // "nothing" squares round a dungeon: rough rock
const HALL_W = 16, HALL_D = 12, HALL_H = 6;
const GAP = 24;
const HALL_BOUNDS = { w: HALL_W + 0.4, d: HALL_D + 0.4, h: HALL_H };                   // from the hall's back wall to the level's south edge
const TILE_COL = { f: "#b9b3a6", o: "#9a7046", g: "#6f9a4a", d: "#a48a5e", s: "#3f7fae", l: "#e06a1f", p: "#141210", D: "#9a7046", S: "#b9b3a6" };
const OUTDOOR = "gds";
const seedOf = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const BLOCKED = ".whHp?";         // squares you can't walk onto (h only reaches the DM; players get floor there)

// ---- The map export (tools/hangout_map_export.mjs opens the Hangout with ?export=1 for Roblox and Minecraft) ----------------
// Out there nobody can choose a campaign or open the Tabletop, and a real campaign would hand its secrets (and its fog) to
// anyone walking in. So the export gets a small sample dungeon instead, built right behind the archway so you simply walk
// in: no campaign, no tokens, no fog, doors standing open, nothing to press. It's only something to look at.
const EXPORT = typeof location !== "undefined" && /[?&]export\b/.test(location.search);
const SAMPLE_SCENE = {
  id: "sample", name: "The Sunken Shrine", cols: 14, rows: 12, fog: false,
  tiles: [
    "wwwwwwwwwwwwww",
    "wffffwffwoooow",
    "wsfffwffwoooow",
    "wsfffwffwoooow",
    "wwwfwwffwwowww",
    "wffffffffffffw",
    "wffffffffffffw",
    "wffffffffffffw",
    "wwwwwwffwwwwww",
    ".....wffw.....",
    ".....wffw.....",
    ".....wffw.....",
  ].join(""),
  walls: [
    { id: "sd1", p: [3, 5, 4, 5], door: true, open: true },
    { id: "sd2", p: [10, 5, 11, 5], door: true, open: true },
  ],
  props: [
    { k: "altar", x: 3, y: 1 }, { k: "statue", x: 2, y: 1 }, { k: "torch", x: 4, y: 3 },
    { k: "well", x: 6, y: 1 }, { k: "torch", x: 7, y: 2 },
    { k: "shelf", x: 10, y: 1 }, { k: "barrel", x: 9, y: 1 }, { k: "barrel", x: 9, y: 2 }, { k: "crate", x: 12, y: 1 },
    { k: "crate", x: 12, y: 3 }, { k: "chest", x: 11, y: 3 }, { k: "torch", x: 12, y: 2 },
    { k: "pillar", x: 3, y: 5 }, { k: "pillar", x: 3, y: 7 }, { k: "pillar", x: 10, y: 5 }, { k: "pillar", x: 10, y: 7 },
    { k: "rug", x: 6, y: 6 }, { k: "rug", x: 7, y: 6 }, { k: "rug", x: 6, y: 7 }, { k: "rug", x: 7, y: 7 },
    { k: "torch", x: 1, y: 5 }, { k: "torch", x: 12, y: 5 }, { k: "torch", x: 1, y: 7 }, { k: "torch", x: 12, y: 7 },
    { k: "rubble", x: 11, y: 6 },
  ],
  tokens: [], labels: [],
};

export default {
  id: "dungeon",
  name: "Walk-in Dungeon",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile, low = kit.quality === "low";
    const engine = window.hangout || null;
    const store = kit.live.store;
    const st = {
      here: false, slug: "", camps: [], online: null, socket: null, S: null, error: "", loading: false, askT: 0,
      scene: "",                  // the scene being walked (the DM picks; players get the one they're on)
      sig: "", sceneShown: "", inLevel: false, viewing: null,
      ctrl: "",                   // the token the DM is walking as
      pending: false, sentTo: null, sentAt: 0, lastLog: -1, flat: null, followT: 0,
      popSeen: -1, fight: false, turn: "", ambOut: null,
    };
    const snd = makeDungeonSound(engine);

    // ---- The entrance hall ----------------------------------------------------------------------------------------
    kit.sky("#0b0d12", [30, 120]);
    kit.music("delve");                                     // slow and dark; "battle" while initiative is running
    const stoneTex = bricks(THREE, "#6d675e", "#4b463f");
    const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.92 });
    const flagTex = flags(THREE);
    const hallFloor = new THREE.Mesh(new THREE.PlaneGeometry(HALL_W, HALL_D), new THREE.MeshStandardMaterial({ map: flagTex, roughness: 0.8 }));
    hallFloor.rotation.x = -Math.PI / 2;
    hallFloor.receiveShadow = true;
    kit.add(hallFloor);
    const ARCH = 2.4;                                         // half the archway's width in the north wall
    // hall walls: big laid stones at their real size (a texture repeat per wall piece, so they never stretch)
    const wallMats = new Map();
    const stoneFor = (len, h) => {
      const key = Math.round(len * 4) + "x" + Math.round(h * 4);
      if (!wallMats.has(key)) {
        const t = stoneTex.clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, len / 2), Math.max(1, h / 1.7));
        wallMats.set(key, new THREE.MeshStandardMaterial({ map: t, roughness: 0.88 }));
      }
      return wallMats.get(key);
    };
    const wallBox = (x, z, w, d, h = HALL_H, y = 0) => kit.box({ x, z, y, w, d, h, material: stoneFor(Math.max(w, d), h), solid: y === 0, camera: true });
    wallBox(-(ARCH + (HALL_W / 2 - ARCH) / 2), -HALL_D / 2 - 0.3, HALL_W / 2 - ARCH, 0.6);
    wallBox(ARCH + (HALL_W / 2 - ARCH) / 2, -HALL_D / 2 - 0.3, HALL_W / 2 - ARCH, 0.6);
    wallBox(0, -HALL_D / 2 - 0.3, ARCH * 2, 0.6, HALL_H - 4.2, 4.2);
    if (!EXPORT) kit.block({ x: 0, z: -HALL_D / 2 - 0.3, w: ARCH * 2, d: 0.6, h: 9 });    // the archway is a picture you use, not a way through
    for (const s of [-1, 1]) wallBox(s * (HALL_W / 2 + 0.3), 0, 0.6, HALL_D + 1.2);
    wallBox(-(HALL_W / 4 + 0.8), HALL_D / 2 + 0.3, HALL_W / 2 - 1.6, 0.6);
    wallBox(HALL_W / 4 + 0.8, HALL_D / 2 + 0.3, HALL_W / 2 - 1.6, 0.6);
    wallBox(0, HALL_D / 2 + 0.3, 3.2, 0.6, HALL_H - 3.4, 3.4);
    kit.box({ x: 0, z: 0, y: HALL_H, w: HALL_W + 1.2, d: HALL_D + 1.2, h: 0.3, color: "#221d17", shadow: false });
    // chunky pillars (base, shaft, cap) and timber ribs under the ceiling
    const PIL = "#8a8274", PILD = "#6a6358", RIB = "#4a3426";
    const hallParts = [];
    for (const sx of [-1, 1]) for (const z of [-3, 1.5]) {
      const x = sx * (HALL_W / 2 - 0.9);
      hallParts.push({ w: 1.15, h: 0.4, d: 1.15, x, z, r: 0.06, color: PILD },
        { w: 0.84, h: HALL_H - 0.9, d: 0.84, x, z, y: 0.4, r: 0.06, color: PIL },
        { w: 1.1, h: 0.36, d: 1.1, x, z, y: HALL_H - 0.86, r: 0.06, color: PILD });
      kit.block({ x, z, w: 0.84, d: 0.84, h: HALL_H });
    }
    for (const z of [-3, 1.5]) hallParts.push({ w: HALL_W, h: 0.5, d: 0.46, z, y: HALL_H - 0.5, r: 0.05, color: RIB });
    // the archway: a dark doorway with a glow you step through
    const archMat = new THREE.MeshBasicMaterial({ color: "#1d2a3a", transparent: true, opacity: 0.92, toneMapped: false });
    const archMesh = new THREE.Mesh(new THREE.PlaneGeometry(ARCH * 2, 4.2), archMat);
    archMesh.position.set(0, 2.1, -HALL_D / 2 + 0.02);
    if (!EXPORT) kit.add(archMesh);                          // exported, the archway is open: the sample dungeon is right behind it
    else {
      kit.box({ x: 0, z: -HALL_D / 2 - 0.3, y: 0, w: ARCH * 2, d: 0.6, h: 0.02, material: stone });   // the floor under the arch
      kit.box({ x: 0, z: -HALL_D / 2 - 0.3, y: WALLH, w: ARCH * 2, d: 0.6, h: 4.2 - WALLH, material: stone });   // down to the level's roof
    }
    for (const s of [-1, 1]) hallParts.push({ w: 0.5, h: 4.4, d: 0.56, x: s * (ARCH + 0.2), z: -HALL_D / 2 + 0.12, r: 0.06, color: RIB });
    hallParts.push({ w: ARCH * 2 + 0.9, h: 0.56, d: 0.6, z: -HALL_D / 2 + 0.12, y: 4.2, r: 0.07, color: RIB });
    const archSign = kit.text({ text: "THE WALK-IN DUNGEON", w: 6, h: 0.7, x: 0, y: 5.2, z: -HALL_D / 2 + 0.36, size: 70, color: "#f3d9a4", glow: "#c8892c", px: 1024 });
    const sceneSign = kit.text({ text: "", w: 4.6, h: 0.5, x: 0, y: 4.75, z: -HALL_D / 2 + 0.38, size: 54, color: "#d8c39a", px: 1024 });
    // torches on the walls by the arch
    const flame = kit.glow("#ffb347", 2.2);
    const flames = [];
    for (const s of [-1, 1]) {
      hallParts.push({ w: 0.22, h: 0.56, d: 0.16, x: s * 3.4, z: -HALL_D / 2 + 0.08, y: 2.2, r: 0.03, color: RIB },
        { shape: "lathe", points: [[0.05, 0], [0.14, 0.1], [0.15, 0.22], [0.1, 0.22], [0.05, 0.08]], sides: 12, x: s * 3.4, z: -HALL_D / 2 + 0.3, y: 2.62, color: "#4a4a50" });
      const f = new THREE.Mesh(kit.pk.lathe([[0, 0], [0.11, 0.08], [0.09, 0.2], [0, 0.38]], 10), flame);
      f.position.set(s * 3.4, 2.78, -HALL_D / 2 + 0.3);
      kit.add(f); flames.push(f);
      kit.light({ type: "point", color: "#ffaa55", intensity: 9, distance: 10, x: s * 3.4, y: 3.1, z: -HALL_D / 2 + 0.9, important: s < 0 });
    }
    kit.light({ type: "hemi", color: "#ffe6c4", ground: "#1d1712", intensity: mobile ? 1.5 : 1.05 });
    // the sun is shared with the level: it's moved over the map once one is built
    const sun = kit.light({ type: "sun", color: "#fff1dc", intensity: 0.8, x: 6, y: 18, z: 4, target: [0, 0, 0], shadow: true, shadowSize: 12 });

    const hall = kit.engine.hasArea("hallway");
    kit.door({ to: hall ? "hallway" : "lounge", id: "dungeon.main", x: 0, z: HALL_D / 2, facing: Math.PI, color: "#c8892c" });
    kit.spawn({ x: 0, z: HALL_D / 2 - 2.4, facing: Math.PI });

    // the plinth with a model of the map: click it to change the campaign
    const PL = { x: 0, z: -0.6, w: 3.6, d: 2.6, h: 1.0 };
    hallParts.push({ w: PL.w + 0.36, h: 0.18, d: PL.d + 0.36, x: PL.x, z: PL.z, r: 0.06, color: PILD },
      { w: PL.w, h: PL.h - 0.06, d: PL.d, x: PL.x, z: PL.z, y: 0.06, r: 0.06, color: PIL },
      { w: PL.w + 0.14, h: 0.12, d: PL.d + 0.14, x: PL.x, z: PL.z, y: PL.h - 0.11, r: 0.04, color: RIB });
    kit.block({ x: PL.x, z: PL.z, w: PL.w, d: PL.d, h: PL.h });
    kit.model({ parts: hallParts });
    const miniCanvas = document.createElement("canvas");
    miniCanvas.width = 512; miniCanvas.height = 370;
    const miniTex = new THREE.CanvasTexture(miniCanvas);
    miniTex.colorSpace = THREE.SRGBColorSpace;
    const miniMesh = new THREE.Mesh(new THREE.PlaneGeometry(PL.w - 0.3, PL.d - 0.3), new THREE.MeshStandardMaterial({ map: miniTex, roughness: 0.85, emissive: "#ffffff", emissiveMap: miniTex, emissiveIntensity: 0.25 }));
    miniMesh.rotation.x = -Math.PI / 2;
    miniMesh.position.set(PL.x, PL.h + 0.035, PL.z);           // just above the wooden rim's top (at PL.h + 0.01): level with it, they flickered
    kit.add(miniMesh);
    kit.click(miniMesh, () => pickCampaign());
    if (!EXPORT) {                                           // exported there's no campaign to choose and you just walk in
      kit.use({ x: PL.x, z: PL.z + PL.d / 2 + 0.8, r: 1.5, label: "Choose the campaign", onUse: () => pickCampaign() });
      kit.use({ x: 0, z: -HALL_D / 2 + 1.3, r: 2.2, label: "Walk into the dungeon", onUse: () => enterLevel() });
    }
    kit.click(archMesh, () => enterLevel());
    function paintMini() {
      const c = miniCanvas.getContext("2d"), W = miniCanvas.width, H = miniCanvas.height;
      c.fillStyle = "#1b1712"; c.fillRect(0, 0, W, H);
      const sc = curScene();
      if (sc && sc.tiles && sc.tiles.length === sc.cols * sc.rows) {
        const k = Math.min((W - 30) / sc.cols, (H - 30) / sc.rows), ox = (W - k * sc.cols) / 2, oy = (H - k * sc.rows) / 2;
        for (let y = 0; y < sc.rows; y++) for (let x = 0; x < sc.cols; x++) {
          const t = sc.tiles[y * sc.cols + x];
          c.fillStyle = t === "?" ? "#050505" : t === "." ? "#2a251f" : "wHh".includes(t) ? "#5c554d" : TILE_COL[t] || "#888";
          c.fillRect(ox + x * k, oy + y * k, Math.ceil(k), Math.ceil(k));
        }
        for (const t of sc.tokens || []) {
          c.fillStyle = t.c || "#fff";
          c.beginPath(); c.arc(ox + (t.x + (t.size || 1) / 2) * k, oy + (t.y + (t.size || 1) / 2) * k, Math.max(2.5, k * 0.45 * (t.size || 1)), 0, 7); c.fill();
        }
      } else {
        c.fillStyle = "#d8c39a"; c.textAlign = "center";
        c.font = "700 34px Rajdhani, Georgia, serif";
        c.fillText(st.S ? "This scene has no painted map" : "Choose a campaign", W / 2, H / 2 - 6);
        c.font = "24px Georgia, serif"; c.fillStyle = "#a8957a";
        c.fillText(status(), W / 2, H / 2 + 30);
      }
      miniTex.needsUpdate = true;
      sceneSign.set(sc ? sc.name : st.slug ? status() : "");
    }
    function status() {
      if (st.error) return st.error;
      if (st.online === false) return "The game server is off right now.";
      if (!st.slug) return "Click the map to choose a campaign.";
      if (st.loading || !st.S) return "Opening the campaign…";
      return "";
    }

    // ---- The level -----------------------------------------------------------------------------------------------------
    // Map square (x, y) has its top-left corner at world (L.ox + x * CELL, L.oz + y * CELL).
    const level = new THREE.Group();
    level.name = "dungeon-level";
    kit.add(level);
    const dice = makeDice(THREE, kit.root, (x, z, v) => snd.dieHit(x, z, v));
    const L = { ox: 0, oz: 0, cols: 0, rows: 0, blocks: [], cam: [], doors: new Map(), uses: [], tokens: new Map(), labels: new Map(), torches: [], water: null, lights: [],
      fires: [], surf: new Map(), tiles: "", props: new Map(), tblocks: [], tcam: [], terrain: null, floor: null, mats: null };
    // A warm glow round you in the level, as if you carried a lantern: it fades in when you walk in and out when you
    // leave. (Made once so adding it later doesn't make every material rebuild; it's off on Low graphics.)
    const lantern = low || EXPORT ? null : new THREE.PointLight("#ffb066", 0, 9, 1.6);
    if (lantern) { lantern.userData.important = true; lantern.userData.live = true; lantern.position.set(0, 2.2, 0); kit.add(lantern); }
    const cx = x => L.ox + x * CELL, cz = y => L.oz + y * CELL;
    const cellOf = (wx, wz) => [Math.floor((wx - L.ox) / CELL), Math.floor((wz - L.oz) / CELL)];
    const R = () => (engine && engine.room) || null;

    function curScene() {
      const S = st.S;
      if (!S || !S.scenes || !S.scenes.length) return null;
      if (!S.dm) return S.scenes[0];
      return S.scenes.find(s => s.id === st.scene) || S.scenes.find(s => s.id === S.active) || S.scenes[0];
    }
    function clearLevel() {
      const r = R();
      if (r) {
        const drop = (arr, list) => { for (const v of list) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); } };
        drop(r.blocks, L.blocks); drop(r.camBlockers, L.cam); drop(r.uses, L.uses);
      }
      L.blocks = []; L.cam = []; L.uses = []; L.labels = new Map(); L.torches = []; L.water = null; L.fires = []; L.surf = new Map(); L.tiles = "";
      L.props = new Map(); L.tblocks = []; L.tcam = []; L.terrain = null; L.floor = null;
      lampSig = "";
      for (const m of L.tokens.values()) dropFigure(m);
      for (const d of L.doors.values()) unclick(d.leaf);
      L.doors.clear(); L.tokens.clear();
      if (partyBase) partyBase.visible = false;
      dice.clear();
      level.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.isInstancedMesh) o.dispose();
        if (o.material) for (const m of [].concat(o.material)) { if (m.map && m.userData.own) m.map.dispose(); if (m.userData.own) m.dispose(); }
      });
      level.clear();
      if (L.mats) for (const m of Object.values(L.mats)) m.dispose();
      L.mats = null;
      st.sig = "";
    }
    const own = m => { m.userData.own = true; return m; };
    function unclick(mesh) {
      const r = R();
      if (r) { const i = r.clicks.findIndex(c => c.mesh === mesh); if (i >= 0) r.clicks.splice(i, 1); }
    }
    function block(x, z, w, d, h) {
      const b = { x, z, hw: w / 2, hd: d / 2, h };
      L.blocks.push(b);
      const r = R();
      if (r) r.blocks.push(b);
      return b;
    }
    function use(u) {
      L.uses.push(u);
      const r = R();
      if (r) r.uses.push(u);
      return u;
    }

    /** Join squares that match into rectangles (fewer blocks to bump into). */
    function rects(cols, rows, test) {
      const done = new Uint8Array(cols * rows), out = [];
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        if (done[i] || !test(x, y)) continue;
        let w = 1;
        while (x + w < cols && !done[i + w] && test(x + w, y)) w++;
        let h = 1;
        grow: while (y + h < rows) {
          for (let k = 0; k < w; k++) if (done[(y + h) * cols + x + k] || !test(x + k, y + h)) break grow;
          h++;
        }
        for (let yy = 0; yy < h; yy++) for (let k = 0; k < w; k++) done[(y + yy) * cols + x + k] = 1;
        out.push({ x, y, w, h });
      }
      return out;
    }

    // The level is kept in layers, so a fog reveal (a token takes a step and a few squares come out of the dark) only
    // redoes what changed instead of the whole level: the TERRAIN (walls, rock, fog, mist, water, what you bump into)
    // is cheap to make again; the floor picture repaints only the squares that changed; PROPS come and go one by one;
    // tokens, doors and labels are left alone.
    // Torches light the level the Senseless way (STYLE.md): each one's light is baked onto the floor and props when it
    // comes into view, and the engine's few real lights follow the torches nearest you. Nothing to switch on and off here.
    let rebakeT = 0, lampSig = "";
    const rebakeSoon = () => { clearTimeout(rebakeT); rebakeT = setTimeout(() => kit.rebake(), 250); };
    const shadowsMoved = () => { try { engine && engine.shadowsChanged && engine.shadowsChanged(); } catch { /* old engine */ } };
    const validTiles = sc => !!(sc.cols && sc.rows && (sc.tiles || "").length === sc.cols * sc.rows && sc.tiles.replace(/[.?]/g, ""));
    const isOutdoor = T => [...T].filter(t => OUTDOOR.includes(t)).length > T.length * 0.15;

    function buildLevel(sc) {
      clearLevel();
      const { cols, rows } = sc;
      if (!validTiles(sc)) return false;
      const T = sc.tiles;
      L.cols = cols; L.rows = rows;
      L.ox = -cols * CELL / 2;
      L.oz = -HALL_D / 2 - (EXPORT ? 0.6 : GAP) - rows * CELL;   // exported: right behind the archway's wall
      const outdoor = isOutdoor(T);
      const dm = !!(st.S && st.S.dm);
      const unseen = dm && sc.fog && sc.seen && sc.seen.length === T.length ? sc.seen : "";

      // floor: one painted picture for the whole map (later only changed squares are painted again)
      const ppc = Math.max(8, Math.min(48, Math.floor((mobile || low ? 2048 : 4096) / Math.max(cols, rows))));
      const fc = document.createElement("canvas");
      fc.width = cols * ppc; fc.height = rows * ppc;
      paintFloor(fc.getContext("2d"), T, cols, rows, ppc, unseen, null);
      const ftex = new THREE.CanvasTexture(fc);
      ftex.colorSpace = THREE.SRGBColorSpace;
      ftex.anisotropy = 8;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(cols * CELL, rows * CELL), own(new THREE.MeshStandardMaterial({ map: ftex, roughness: 0.88 })));
      floor.material.map.userData = {};
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(L.ox + cols * CELL / 2, 0.01, L.oz + rows * CELL / 2);
      floor.receiveShadow = true;
      if (!EXPORT) level.add(floor);
      else {
        // a picture this big doesn't go out with the export (only a flat colour would), so the floor goes out as
        // patches of each kind of ground instead: stone, planks, water and so on keep their own colours
        for (const t of new Set(T)) {
          if (".?wHh".includes(t)) continue;
          const mat = own(new THREE.MeshStandardMaterial({ color: TILE_COL[t] || "#9a9a9a", roughness: 0.9 }));
          for (const q of rects(cols, rows, (x, y) => T[y * cols + x] === t)) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(q.w * CELL, 0.04, q.h * CELL), mat);
            m.position.set(cx(q.x) + q.w * CELL / 2, -0.01, cz(q.y) + q.h * CELL / 2);
            level.add(m);
          }
        }
      }
      L.floor = { c: fc, tex: ftex, ppc, unseen };
      // a wide dark ground round the map, so it doesn't float in space
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(cols * CELL + 400, rows * CELL + 400), own(new THREE.MeshStandardMaterial({ color: outdoor ? "#2c3a24" : "#0d0b09", roughness: 1 })));
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(floor.position.x, -0.02, floor.position.z);
      if (!EXPORT) level.add(ground);                      // (exported it would be a 400 m slab under every other room)

      // materials the terrain keeps between rebuilds (a new material would have to be set up again on the GPU)
      L.mats = {
        wall: own(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.9 })),
        hidden: own(new THREE.MeshStandardMaterial({ map: stoneTex, color: "#b9a3ff", roughness: 0.9, transparent: true, opacity: 0.55 })),
        rock: own(new THREE.MeshStandardMaterial({ color: "#2a251f", roughness: 1, flatShading: true })),
        fog: own(new THREE.MeshBasicMaterial({ color: "#020203" })),
        mist: own(new THREE.MeshBasicMaterial({ map: mistTex(THREE), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })),
        water: own(new THREE.MeshStandardMaterial({ color: "#2f6f9f", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.72 })),
      };
      L.mist = L.mats.mist;
      L.terrain = new THREE.Group();
      level.add(L.terrain);
      buildTerrain(T, outdoor);
      L.tiles = T;

      const MW = cols * CELL, MD = rows * CELL;           // the edge of the map
      block(L.ox + MW / 2, L.oz - 0.5, MW + 2, 1, 9); block(L.ox + MW / 2, L.oz + MD + 0.5, MW + 2, 1, 9);
      block(L.ox - 0.5, L.oz + MD / 2, 1, MD + 2, 9); block(L.ox + MW + 0.5, L.oz + MD / 2, 1, MD + 2, 9);

      syncProps(sc);
      if (EXPORT) {
        // a stone roof on the walls: out there the sky is daylight, and a dungeon open to the sky doesn't feel like one
        const roof = new THREE.Mesh(new THREE.BoxGeometry(MW, 0.4, MD), own(new THREE.MeshStandardMaterial({ color: "#16130f", roughness: 1 })));
        roof.position.set(L.ox + MW / 2, WALLH + 0.2, L.oz + MD / 2);     // thick enough to cover the pillars' tops
        level.add(roof);
      }

      // the sun and its shadows cover the whole map; dungeons are dark, with only torches and a dim glow
      const span = Math.max(MW, MD) / 2 + 4;
      const mx = L.ox + MW / 2, mz = L.oz + MD / 2;
      sun.position.set(mx + span * 0.35, span * 1.2 + 10, mz + span * 0.5);
      sun.target.position.set(mx, 0, mz);
      Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: span * 4 + 40 });
      sun.shadow.camera.updateProjectionMatrix();
      const shadowSize = !mobile && !low ? 2048 : sun.shadow.mapSize.x;
      if (sun.shadow.mapSize.x !== shadowSize) {
        sun.shadow.mapSize.set(shadowSize, shadowSize);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      sun.intensity = outdoor ? 1.6 : 0.35;
      sun.color.set(outdoor ? "#fff1dc" : "#8fa3c9");
      L.outdoor = outdoor;
      const scn = engine && engine.scene;                 // open-air maps get a dusk sky instead of the dungeon dark
      if (scn) {
        const sky = outdoor ? "#5d7898" : "#0b0d12";
        if (scn.background && scn.background.isColor) scn.background.set(sky);
        if (scn.fog) { scn.fog.color.set(sky); if ("far" in scn.fog) { scn.fog.near = outdoor ? 60 : 30; scn.fog.far = outdoor ? 220 : 120; } }
      }
      shadowsMoved();
      st.sceneShown = sc.id;
      return true;
    }

    /** The same map with some squares changed (fog lifted, the DM painted, squares seen): only the cheap parts again.
     *  Returns false when it needs the whole level built again instead. */
    function updateLevel(sc) {
      if (!validTiles(sc) || !L.floor || !L.terrain || sc.cols !== L.cols || sc.rows !== L.rows) return false;
      const T = sc.tiles, cols = sc.cols, rows = sc.rows;
      const outdoor = isOutdoor(T);
      if (outdoor !== L.outdoor) return false;           // the sky and the sun change too
      const dm = !!(st.S && st.S.dm);
      const unseen = dm && sc.fog && sc.seen && sc.seen.length === T.length ? sc.seen : "";
      const oldT = L.tiles, oldU = L.floor.unseen;
      let dirty = null;
      for (let i = 0; i < T.length; i++) {
        if (T[i] === oldT[i] && (unseen ? unseen[i] === "1" : true) === (oldU ? oldU[i] === "1" : true)) continue;
        (dirty = dirty || new Uint8Array(T.length))[i] = 1;
      }
      if (dirty) {
        paintFloor(L.floor.c.getContext("2d"), T, cols, rows, L.floor.ppc, unseen, dirty);
        L.floor.tex.needsUpdate = true;
      }
      L.floor.unseen = unseen;
      if (T !== oldT) { buildTerrain(T, outdoor); L.tiles = T; }
      syncProps(sc);
      shadowsMoved();
      return true;
    }

    /** Walls, rock, fog, mist, battlements, water and lava, and the blocks you bump into. Remade whole (it's quick);
     *  the materials are kept. */
    function buildTerrain(T, outdoor) {
      const { cols, rows } = L;
      const r = R();
      for (const b of L.tblocks) dropBlock(b);
      for (const m of L.tcam) for (const arr of [L.cam, r && r.camBlockers].filter(Boolean)) { const i = arr.indexOf(m); if (i >= 0) arr.splice(i, 1); }
      L.tblocks = []; L.tcam = [];
      L.terrain.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
      L.terrain.clear();
      L.water = null;
      const add = o => { L.terrain.add(o); return o; };
      const tile = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? "." : T[y * cols + x]);

      // walls (painted walls, shown hidden walls; the DM also sees hidden ones, purple), rock round dungeons, fog
      const M = L.mats;
      const kinds = [
        { test: t => t === "w" || t === "H", h: WALLH, mat: M.wall },
        { test: t => t === "h", h: WALLH, mat: M.hidden },
        { test: t => t === ".", h: ROCKH, mat: M.rock, rock: true },
        { test: t => t === "?", h: WALLH + 0.6, mat: M.fog, fog: true },
      ];
      const m4 = new THREE.Matrix4();
      let wallGeo = null;
      for (const k of kinds) {
        const cells = [];
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          if (!k.test(T[y * cols + x])) continue;
          // rock nobody can reach or see (nowhere near an open square) isn't worth drawing
          if (k.rock && ![[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([a, b]) => { const t = tile(x + a, y + b); return t !== "." && t !== "?"; })) continue;
          cells.push([x, y]);
        }
        if (!cells.length) continue;
        // chunky stone: every wall square is its own block with soft edges, so a wall reads as big laid stones
        const geo = k.fog ? new THREE.BoxGeometry(CELL, k.h, CELL)
          : k.h === WALLH ? (wallGeo = wallGeo || kit.pk.boxUV(kit.pk.rbox(CELL, WALLH, CELL, 0.07, 2, 1), 0.5, 0.25)) : kit.pk.rbox(CELL, k.h, CELL, 0.12, 2, 1);
        const im = new THREE.InstancedMesh(geo, k.mat, cells.length);
        cells.forEach(([x, y], i) => {
          const jit = k.rock ? (hash(x, y) - 0.5) * 0.8 : 0;
          m4.makeScale(1, 1 + jit * 0.3, 1).setPosition(cx(x) + CELL / 2, (k.h * (1 + jit * 0.3)) / 2, cz(y) + CELL / 2);
          im.setMatrixAt(i, m4);
        });
        im.castShadow = !k.fog; im.receiveShadow = !k.fog;
        im.userData.tall = true;                         // lowered in the tabletop view (see wallHeight)
        add(im);
        if (!k.fog) { L.cam.push(im); L.tcam.push(im); if (r) r.camBlockers.push(im); }
      }
      // fog squares get a soft mist along their edge with seen ground, so the dark doesn't look like a solid wall
      if (T.includes("?")) {
        const pos = [];
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          if (T[y * cols + x] !== "?") continue;
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const n = tile(x + a, y + b);
            if (n === "?" || n === ".") continue;
            pos.push(cx(x) + CELL / 2 + a * (CELL / 2 + 0.02), cz(y) + CELL / 2 + b * (CELL / 2 + 0.02), a !== 0 ? Math.PI / 2 : 0);
          }
        }
        if (pos.length) {
          const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(CELL, WALLH + 0.6), M.mist, pos.length / 3);
          for (let i = 0; i < pos.length / 3; i++) {
            m4.makeRotationY(pos[i * 3 + 2]).setPosition(pos[i * 3], (WALLH + 0.6) / 2, pos[i * 3 + 1]);
            im.setMatrixAt(i, m4);
          }
          im.userData.tall = true;
          add(im);
        }
      }
      // battlements on walls that face the open air
      if (outdoor && !low) {
        const merl = [];
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          if (tile(x, y) !== "w" || (x + y) % 2) continue;
          if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => OUTDOOR.includes(tile(x + a, y + b)))) merl.push([x, y]);
        }
        if (merl.length) {
          const im = new THREE.InstancedMesh(kit.pk.boxUV(kit.pk.rbox(CELL * 0.55, 0.7, CELL * 0.55, 0.06, 2, 1), 0.5), M.wall, merl.length);
          merl.forEach(([x, y], i) => { m4.makeTranslation(cx(x) + CELL / 2, WALLH + 0.35, cz(y) + CELL / 2); im.setMatrixAt(i, m4); });
          im.castShadow = true;
          im.userData.crown = true;                      // hidden while the walls are low
          add(im);
        }
      }
      // water and lava: a moving surface over the painted floor (you can wade through water)
      const wet = rects(cols, rows, (x, y) => T[y * cols + x] === "s");
      for (const q of wet) {
        const m = add(new THREE.Mesh(new THREE.PlaneGeometry(q.w * CELL, q.h * CELL), M.water));
        m.rotation.x = -Math.PI / 2;
        m.position.set(cx(q.x) + q.w * CELL / 2, 0.12, cz(q.y) + q.h * CELL / 2);
      }
      if (wet.length) L.water = M.water;
      for (const q of rects(cols, rows, (x, y) => T[y * cols + x] === "l")) {
        const m = add(new THREE.Mesh(new THREE.PlaneGeometry(q.w * CELL, q.h * CELL), kit.glow("#ff6a1a", 1.5)));
        m.rotation.x = -Math.PI / 2;
        m.position.set(cx(q.x) + q.w * CELL / 2, 0.06, cz(q.y) + q.h * CELL / 2);
      }
      // what you can't walk through: walls, rock, pits and the fog
      for (const q of rects(cols, rows, (x, y) => BLOCKED.includes(T[y * cols + x]))) {
        L.tblocks.push(block(cx(q.x) + q.w * CELL / 2, cz(q.y) + q.h * CELL / 2, q.w * CELL, q.h * CELL, 9));
      }
      wallHeight(true);
    }

    // ---- Low walls (the tabletop view) -------------------------------------------------------------------------------------
    // Leaning over the table, 3.4 m walls stood between you and the room you were looking into: a wall on the near side
    // of a room hid half of it, and a whole corridor behind it. So in the 2.5D view the walls (and rock, fog, doors) drop
    // to about knee height, like a cut-away dollhouse or a 3D-printed dungeon tile set: you see every room's outline and
    // everyone in it. Walking round as your avatar they're always full height. "Walls" on the bar (or H) puts them up
    // again in 2.5D, remembered per browser. It changes only how you see the map; nothing else.
    const LOWWALL = 1.0;                                  // metres, in the tabletop view
    const lowWalls = () => !!st.table && store.get("ace-dg-walls") !== "tall";
    let wallK = 1;
    /** Squash (or stand up) everything tall in the level to fit the view. force: after the terrain was remade. */
    function wallHeight(force) {
      const k = lowWalls() ? LOWWALL / WALLH : 1;
      if (k === wallK && !force) return;
      wallK = k;
      if (L.terrain) for (const o of L.terrain.children) {
        if (o.userData.tall) o.scale.y = k;                // instances stand on y = 0, so they shrink down onto the floor
        if (o.userData.crown) o.visible = k === 1;
      }
      for (const d of L.doors.values()) d.g.scale.y = k;
      for (const s of L.labels.values()) s.mesh.position.y = k === 1 ? WALLH + 1.6 : 3.2;
      shadowsMoved();
    }
    function toggleWalls() {
      if (!st.table) { kit.toast("Walls are always full height when you walk round. In 2.5D you can lower them.", 3500); return; }
      store.set("ace-dg-walls", lowWalls() ? "tall" : "low");
      wallHeight();
      kit.toast(lowWalls() ? "Walls down: you can see into every room." : "Walls up to full height.", 2500);
      updateHud();
    }

    // ---- Props, one by one -----------------------------------------------------------------------------------------------
    const propId = pr => String(pr.id ?? `${pr.k}@${pr.x},${pr.y}`);
    function addProp(pr) {
      const e = { pr, key: JSON.stringify(pr), g: null, b: null };
      const g = propModel(THREE, kit, pr.k, pr);
      if (!g) return e;
      g.position.set(cx(pr.x) + CELL / 2, 0, cz(pr.y) + CELL / 2);
      g.rotation.y = -(pr.r || 0) * Math.PI / 2;
      if (pr.hidden) g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); own(o.material); o.material.transparent = true; o.material.opacity = 0.4; } });
      g.traverse(o => { if (o.isMesh) { o.castShadow = !mobile; o.receiveShadow = true; } });
      level.add(g);
      e.g = g;
      const solid = SOLID_PROPS[pr.k];
      if (solid && !pr.hidden) e.b = block(g.position.x, g.position.z, CELL * solid[0], CELL * solid[0], solid[1]);
      return e;
    }
    function dropProp(e) {
      if (e.b) dropBlock(e.b);
      if (!e.g) return;
      level.remove(e.g);
      e.g.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) for (const m of [].concat(o.material)) if (m.userData.own) m.dispose();
      });
    }
    function syncProps(sc) {
      const want = new Map();
      for (const pr of sc.props || []) want.set(propId(pr), pr);
      for (const [id, e] of L.props) {
        const pr = want.get(id);
        if (pr && JSON.stringify(pr) === e.key) { e.pr = pr; continue; }
        dropProp(e); L.props.delete(id);
      }
      for (const [id, pr] of want) if (!L.props.has(id)) L.props.set(id, addProp(pr));
      L.torches = []; L.fires = []; L.surf = new Map();
      const lit = [];
      for (const [id, e] of L.props) {
        const pr = e.pr;
        if (pr.k === "rug" || pr.k === "rubble") L.surf.set(pr.x + "," + pr.y, pr.k === "rug" ? "rug" : "gravel");
        if ((pr.k === "torch" || pr.k === "campfire") && !pr.off && e.g) {
          L.torches.push(e.g.userData.flame);
          L.fires.push({ x: e.g.position.x, z: e.g.position.z, big: pr.k === "campfire" });
          lit.push([id, e]);
        }
      }
      // each lit torch carries its own (baked) light; bake again when the set of torches or props changes
      for (const [, e] of L.props) {
        const on = lit.some(([, x]) => x === e);
        if (on && !e.light) {
          const big = e.pr.k === "campfire";
          // softer than before (14 / 9): on wooden floors the torches burned a bright orange patch round every one
          const l = e.light = new THREE.PointLight(big ? "#ffa860" : "#ffb070", big ? 9 : 6, big ? 11 : 8.5, 1.6);
          l.userData.bake = true;
          l.position.set(0, big ? 1.2 : 2.3, 0);
          e.g.add(l);
        } else if (!on && e.light) { e.light.removeFromParent(); e.light = null; }
      }
      const sig = [...L.props.keys()].join("|");
      if (sig !== lampSig) { lampSig = sig; if (!EXPORT) rebakeSoon(); }
    }

    /** Paints the floor picture: every square, or only the ones marked in `only` (each square stays inside its own box,
     *  so painting one again never smudges its neighbours). */
    function paintFloor(c, T, cols, rows, k, unseen, only) {
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        if (only && !only[y * cols + x]) continue;
        const X = x * k, Y = y * k;
        c.save();
        c.beginPath(); c.rect(X, Y, k, k); c.clip();
        paintSquare(c, T[y * cols + x], x, y, X, Y, k);
        if (unseen && unseen[y * cols + x] !== "1") { c.fillStyle = "rgba(10,12,30,.45)"; c.fillRect(X, Y, k, k); }
        c.restore();
      }
    }
    function paintSquare(c, t, x, y, X, Y, k) {
      const h = hash(x, y);
      if (t === "?" || t === ".") { c.fillStyle = "#0a0908"; c.fillRect(X, Y, k, k); return; }
      if ("wHh".includes(t)) { c.fillStyle = "#4b463f"; c.fillRect(X, Y, k, k); return; }
      const base = new THREE.Color(TILE_COL[t] || "#9a9a9a").offsetHSL(0, 0, (h - 0.5) * 0.06);
      c.fillStyle = "#" + base.getHexString();
      c.fillRect(X, Y, k, k);
      if (t === "f" || t === "S") {                     // flagstones: four slabs a square
        c.strokeStyle = "rgba(40,34,28,.35)"; c.lineWidth = Math.max(1, k / 24);
        const off = (y % 2) * k / 4;
        for (let i = 0; i < 2; i++) { c.strokeRect(X + i * k / 2 + off - (off && i ? k : 0) + 0.5, Y + 0.5, k / 2, k / 2); c.strokeRect(X + i * k / 2 + 0.5, Y + k / 2 + 0.5, k / 2, k / 2); }
      } else if (t === "o" || t === "D") {               // planks
        c.strokeStyle = "rgba(50,28,10,.45)"; c.lineWidth = Math.max(1, k / 28);
        for (let i = 1; i < 4; i++) { c.beginPath(); c.moveTo(X, Y + i * k / 4); c.lineTo(X + k, Y + i * k / 4); c.stroke(); }
        c.beginPath(); c.moveTo(X + ((x * 7 + y * 3) % 4) * k / 4, Y); c.lineTo(X + ((x * 7 + y * 3) % 4) * k / 4, Y + k / 4); c.stroke();
      } else if (t === "g") {                           // tufts of grass
        c.strokeStyle = "rgba(40,80,25,.55)"; c.lineWidth = Math.max(1, k / 32);
        for (let i = 0; i < 6; i++) {
          const a = hash(x * 13 + i, y * 7 - i), b = hash(x * 5 - i, y * 11 + i);
          c.beginPath(); c.moveTo(X + a * k, Y + b * k); c.lineTo(X + a * k + k * 0.04, Y + b * k - k * 0.12); c.stroke();
        }
      } else if (t === "d") {                           // pebbles
        c.fillStyle = "rgba(90,70,45,.4)";
        for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(X + hash(x + i, y * 3) * k, Y + hash(x * 3, y + i) * k, k * 0.03 + 0.5, 0, 7); c.fill(); }
      } else if (t === "p") {
        const gr = c.createRadialGradient(X + k / 2, Y + k / 2, 0, X + k / 2, Y + k / 2, k * 0.7);
        gr.addColorStop(0, "#000"); gr.addColorStop(1, "#2a2520");
        c.fillStyle = gr; c.fillRect(X, Y, k, k);
      }
    }

    // ---- Doors: walk up and press E, like clicking them in Tabletop --------------------------------------------------
    function syncDoors(sc) {
      const dm = !!(st.S && st.S.dm);
      const seen = new Set();
      for (const w of sc.walls || []) {
        if (!w.door || !Array.isArray(w.p)) continue;
        seen.add(w.id);
        let d = L.doors.get(w.id);
        if (!d) { d = makeDoor(sc, w); L.doors.set(w.id, d); }
        d.w = w;
        const want = w.open ? 1 : 0;
        if (want !== d.want) snd.door(!!want, d.mx, d.mz);   // it starts to swing: a creak
        d.want = want;
        // the server only tells players a door is locked when the DM shows them the padlock (it never sends them showlock)
        d.lock.visible = !!w.locked;
        d.leaf.traverse(o => { if (o.isMesh && o.material.userData.door) o.material.opacity = w.secret ? 0.45 : 1; });
        relabel(d, `${w.open ? "Shut" : "Open"} the ${w.secret ? "secret door" : "door"}`);
      }
      for (const [id, d] of L.doors) if (!seen.has(id)) {
        level.remove(d.g);
        unclick(d.leaf);
        const r = R();
        for (const arr of [L.uses, r && r.uses].filter(Boolean)) { const i = arr.indexOf(d.u); if (i >= 0) arr.splice(i, 1); }
        if (d.b) dropBlock(d.b);
        for (const m of d.camMeshes) for (const arr of [L.cam, r && r.camBlockers].filter(Boolean)) { const i = arr.indexOf(m); if (i >= 0) arr.splice(i, 1); }
        L.doors.delete(id);
      }
    }
    /** The Hangout only redraws the "E" prompt when the nearest thing to use changes, so a door that opened while you
     *  stood by it kept saying "Open the door": a new label is a new use in the same place. */
    function relabel(d, label) {
      if (d.u.label === label || !d.u.onUse) { d.u.label = label; return; }
      const u = { ...d.u, label }, r = R();
      for (const arr of [L.uses, r && r.uses].filter(Boolean)) { const i = arr.indexOf(d.u); if (i >= 0) arr[i] = u; }
      d.u = u;
    }
    function dropBlock(b) {
      const r = R();
      for (const arr of [L.blocks, r && r.blocks].filter(Boolean)) { const i = arr.indexOf(b); if (i >= 0) arr.splice(i, 1); }
    }
    const doorWood = own(new THREE.MeshStandardMaterial({ color: "#6b4524", roughness: 0.7 }));
    doorWood.userData.door = true; doorWood.transparent = true;
    const iron = kit.mat("#2b2b30", { metalness: 0.7, roughness: 0.45 });
    function makeDoor(sc, w) {
      const [x1, y1, x2, y2] = w.p;
      const ax = cx(x1), az = cz(y1), bx = cx(x2), bz = cz(y2);
      const len = Math.hypot(bx - ax, bz - az) || CELL;
      const g = new THREE.Group();
      g.position.set(ax, 0, az);
      g.rotation.y = -Math.atan2(bz - az, bx - ax);
      const hinge = new THREE.Group();
      g.add(hinge);
      const leaf = new THREE.Group();
      const H = Math.min(WALLH - 0.3, 2.9);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(len - 0.12, H, 0.14), doorWood);
      slab.position.set(len / 2, H / 2, 0);
      leaf.add(slab);
      for (const yy of [0.5, H - 0.5]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(len - 0.2, 0.1, 0.18), iron);
        band.position.set(len / 2, yy, 0);
        leaf.add(band);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.022, 6, 14), iron);
      ring.position.set(len - 0.35, 1.15, 0.11);
      leaf.add(ring);
      const ring2 = ring.clone(); ring2.position.z = -0.11; leaf.add(ring2);
      hinge.add(leaf);
      // a padlock (the DM always sees it; players only when the DM shows it)
      const lock = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, 0.24), kit.mat("#c89b3c", { metalness: 0.8, roughness: 0.3 }));
      const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 6, 12, Math.PI), iron);
      shackle.position.y = 0.11;
      lock.add(body, shackle);
      lock.position.set(len - 0.35, 1.45, 0);
      leaf.add(lock);
      // the frame round it
      for (const px of [0, len]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, WALLH, 0.5), kit.mat("#3b2a1c"));
        post.position.set(px, WALLH / 2, 0);
        g.add(post);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(len + 0.26, WALLH - H, 0.5), kit.mat("#3b2a1c"));
      lintel.position.set(len / 2, H + (WALLH - H) / 2, 0);
      g.add(lintel);
      g.traverse(o => { if (o.isMesh) { o.castShadow = !mobile; o.receiveShadow = true; } });
      level.add(g);
      const r = R();                                  // the camera doesn't pass through doors or their frames
      const camMeshes = [slab, ...g.children.filter(o => o.isMesh)];
      for (const m of camMeshes) { L.cam.push(m); if (r) r.camBlockers.push(m); }
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      kit.click(leaf, () => {                         // in the tabletop view you click a door to open or shut it
        if (!st.table) return;
        table.noteClick();
        send("door", { sc: sc.id, id: w.id });
      });
      const d = { g, hinge, leaf, lock, w, open: w.open ? 1 : 0, want: w.open ? 1 : 0, b: null, len, mx, mz,
        across: Math.abs(bx - ax) > Math.abs(bz - az), camMeshes };
      d.u = EXPORT ? { label: "" }                     // the sample dungeon's doors just stand open
        : use({ x: mx, z: mz, r: 2.4, label: "Open the door", onUse: () => send("door", { sc: sc.id, id: w.id }) });
      hinge.rotation.y = d.open * Math.PI * 0.55;
      g.scale.y = wallK;                                 // the same height as the walls round it
      setDoorBlock(d);
      return d;
    }
    function setDoorBlock(d) {
      const shut = d.want < 0.5;
      if (shut && !d.b) d.b = block(d.mx, d.mz, d.across ? d.len : 0.3, d.across ? 0.3 : d.len, 9);
      if (!shut && d.b) { dropBlock(d.b); d.b = null; }
    }

    // ---- Tokens: 3D figures (people are Hangout characters, monsters are models) ---------------------------------------
    // Your own token is you: walking moves it (see walkStep). Anyone else who's walking their token here hides their
    // figure too, so you see their avatar where their token is. The DM can take any token over ("Walk as this").
    // the round bases: one shape per token size and one matte material per colour, shared (and kept) for the visit
    const BASEH = 0.08;
    const baseGeos = new Map(), baseMats = new Map();
    function baseGeo(size) {
      if (!baseGeos.has(size)) {
        const r = Math.min(CELL * size / 2 - 0.08, 0.58 * size);
        baseGeos.set(size, kit.pk.lathe([[0, 0], [r, 0], [r, BASEH * 0.6], [r - 0.04, BASEH], [0, BASEH]], 32));
      }
      return baseGeos.get(size);
    }
    function baseMat(c) {
      c = /^#[0-9a-f]{6}$/i.test(c || "") ? c : "#6b6a66";
      if (!baseMats.has(c)) baseMats.set(c, new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(0.8), roughness: 0.75 }));
      return baseMats.get(c);
    }
    function tagSprite(text, sub, colour) {
      const c = document.createElement("canvas");
      c.width = 512; c.height = sub ? 150 : 96;
      const g = c.getContext("2d");
      g.font = "700 54px Rajdhani, system-ui, sans-serif";
      const w = Math.min(500, Math.max(140, g.measureText(text).width + 50));
      g.fillStyle = "rgba(12,10,8,.78)";
      g.beginPath(); g.roundRect((512 - w) / 2, 4, w, 88, 40); g.fill();
      g.strokeStyle = colour || "rgba(255,255,255,.2)"; g.lineWidth = 5; g.stroke();
      g.fillStyle = "#fff4d6"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(text.length > 18 ? text.slice(0, 17) + "…" : text, 256, 50);
      if (sub) {
        g.font = "700 40px Rajdhani, system-ui, sans-serif";
        g.fillStyle = sub.colour; g.fillText(sub.text, 256, 124);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })));
      sp.material.map.userData = {}; sp.material.userData.tex = tex;
      sp.scale.set(1.5, 1.5 * c.height / 512, 1);
      sp.renderOrder = 12;
      return sp;
    }
    function hpLine(t, dm, mine) {
      if ((dm || mine || t.showhp) && t.mhp) {
        const k = Math.max(0, t.hp ?? t.mhp) / t.mhp;
        return { text: `${t.hp ?? t.mhp} / ${t.mhp} HP`, colour: k <= 0 ? "#ff6b6b" : k <= 0.5 ? "#ffa94d" : "#8ce99a" };
      }
      if (t.look && t.look !== "fine") return { text: t.look, colour: t.look === "down" ? "#ff6b6b" : t.look === "bloodied" ? "#ffa94d" : "#ffd43b" };
      return null;
    }
    function currentTurnTok() {
      const I = st.S && st.S.init;
      const e = I && I.list.find(x => x.id === I.cur);
      return e && e.tok || "";
    }
    function dropFigure(m) {
      level.remove(m.g);
      m.fig.dispose();
      if (m.tag) { m.tag.material.userData.tex.dispose(); m.tag.material.dispose(); }
      const r = R();
      if (r) { const i = r.clicks.findIndex(c => c.mesh === m.g); if (i >= 0) r.clicks.splice(i, 1); }
    }
    function syncTokens(sc) {
      const dm = !!(st.S && st.S.dm);
      const mine = myTokenIds();
      const turn = currentTurnTok();
      const seen = new Set();
      const lay = table.layout(), P = table.party();
      let base = null;
      for (const t of sc.tokens || []) {
        const kind = kindOf(t);
        if (kind === "marker" && !dm) continue;
        seen.add(t.id);
        const key = [t.name, t.c, t.size, kind].join("|");
        let m = L.tokens.get(t.id);
        if (m && m.key !== key) { dropFigure(m); L.tokens.delete(t.id); m = null; }
        const size = Math.max(0.5, Math.min(6, t.size || 1));
        const off = lay.get(t.id);                          // the party: everyone on one base round the square
        if (off && off.tag) base = [cx(t.x + size / 2), cz(t.y + size / 2)];
        const wx = cx(t.x + size / 2) + (off ? off.dx : 0), wz = cz(t.y + size / 2) + (off ? off.dz : 0);
        if (!m) {
          const g = new THREE.Group();
          const fig = makeCreature(THREE, t, { shadows: !mobile });
          g.add(fig.group);
          // Every figure stands on a round base in its token's colour, like a painted mini: the same colour code as
          // Tabletop (the DM's green friends, red foes, your own colour), now that clothes come from who they are.
          let base = null;
          if (kind !== "marker") {
            base = new THREE.Mesh(baseGeo(size), baseMat(t.c));
            base.receiveShadow = true;
            g.add(base);
            fig.group.position.y = BASEH;
          }
          const ring = new THREE.Mesh(new THREE.RingGeometry(size * 0.62, size * 0.78, 32), own(new THREE.MeshBasicMaterial({ color: "#ffd43b", transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })));
          ring.rotation.x = -Math.PI / 2; ring.position.y = BASEH + 0.02; ring.visible = false;
          g.add(ring);
          g.position.set(wx, 0, wz);
          fig.group.rotation.y = 0;                         // facing south (towards the hall) until it moves
          level.add(g);
          const id = t.id;
          kit.click(g, () => { table.noteClick(); tokenPanel(id); });
          m = { g, fig, ring, base, key, tag: null, tagKey: "", x: wx, z: wz, ghost: null, down: false };
          L.tokens.set(t.id, m);
        }
        if (Math.abs(m.x - wx) > 0.01 || Math.abs(m.z - wz) > 0.01) {
          // it moved: walk the squares it went through (the server sends the way it walked), not straight over walls
          const p = Array.isArray(t.path) && t.path.length > 1 ? t.path : null;
          const last = p && p[p.length - 1];
          m.way = p && Math.round(last[0]) === Math.round(t.x) && Math.round(last[1]) === Math.round(t.y) && p.length < 80
            ? p.slice(1, -1).map(([px, py]) => [cx(px + size / 2) + (off ? off.dx : 0), cz(py + size / 2) + (off ? off.dz : 0)]) : null;
        }
        m.x = wx; m.z = wz; m.t = t;
        m.g.scale.setScalar(off ? off.s : 1);
        const head = off && off.tag;
        const sub = head ? { text: P.leaderName ? `👑 ${P.leaderName}` : `${P.toks.length} adventurers`, colour: "#ffd43b" } : hpLine(t, dm, mine.has(t.id));
        const label = head ? "The party" : t.name || "?";
        const tagKey = label + "|" + (sub ? sub.text : "") + "|" + mine.has(t.id) + "|" + (off ? off.s : 1);
        if (tagKey !== m.tagKey) {
          if (m.tag) { m.g.remove(m.tag); m.tag.material.userData.tex.dispose(); m.tag.material.dispose(); }
          m.tag = tagSprite(label, sub, head ? "#ffd43b" : mine.has(t.id) ? "#4dabf7" : null);
          m.tag.userData.base = m.tag.scale.clone();
          m.tag.position.y = m.fig.height + 0.55;
          m.g.add(m.tag);
          m.tagKey = tagKey;
        }
        m.tag.visible = !off || !!off.tag;
        const ringCol = t.id === turn ? "#ffd43b" : mine.has(t.id) ? "#4dabf7" : dm && t.hidden ? "#b197fc" : "";
        m.ring.visible = !!ringCol;
        if (ringCol) m.ring.material.color.set(ringCol);
        m.turn = t.id === turn;
        if (!m.fig.avatar && m.ghost !== !!t.hidden) { ghostly(m.fig.group, !!t.hidden); m.ghost = !!t.hidden; }
        // out of the fight, or named as lying there ("Corvin Hale (dead)", "Goat carcass", "...asleep"): laid down
        const down = (t.mhp && (t.hp ?? 1) <= 0) || t.look === "down" || m.fig.pose === "lie";
        const lift = m.base ? BASEH : 0;
        if (down !== m.down) { m.down = down; m.fig.group.rotation.z = down ? Math.PI / 2 * 0.95 : 0; m.fig.group.position.y = down ? 0.35 + lift : lift; }
        if (m.base) m.base.material = baseMat(t.hidden && dm ? "#b197fc" : t.c);
      }
      for (const [id, m] of L.tokens) if (!seen.has(id)) { dropFigure(m); L.tokens.delete(id); }
      if (!partyBase && base) {
        partyBase = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.04, 40), new THREE.MeshBasicMaterial({ color: "#ffd43b", transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        partyBase.rotation.x = -Math.PI / 2;
        kit.add(partyBase);
      }
      if (partyBase) { partyBase.visible = !!base; if (base) partyBase.userData.to = base; }
    }
    let partyBase = null;
    function ownerOf(t) {
      if (!t) return "";
      const ch = t.char && (st.S.chars || []).find(c => c.id === t.char);
      return (ch && ch.owner) || t.owner || "";
    }
    function myTokenIds() {
      const S = st.S, me = kit.live.playerId(), out = new Set();
      const sc = curScene();
      if (!S || !sc) return out;
      for (const t of sc.tokens || []) if (ownerOf(t) === me) out.add(t.id);
      return out;
    }
    function myToken() {
      const sc = curScene(), ids = myTokenIds();
      return sc ? (sc.tokens || []).find(t => ids.has(t.id)) || null : null;
    }
    /** The token you're walking: the one the DM took over, or your own (players). */
    function walkToken() {
      const sc = curScene();
      if (!sc) return null;
      if (st.ctrl) return (sc.tokens || []).find(t => t.id === st.ctrl) || null;
      if (!st.S || st.S.dm) return null;
      const t = myToken(), P = table.party();
      if (t && P.together && P.toks.some(x => x.id === t.id) && !P.canLead) return null;   // the party leader walks the party
      return t;
    }
    /** Walking this token moves the whole party (it's one of the party and they're together). */
    function movesParty(t) {
      const P = table.party();
      return !st.ctrl && P.together && P.toks.some(x => x.id === t.id);
    }

    // ---- Walking is moving your token ----------------------------------------------------------------------------------
    // Each time you step onto another square the token is moved there, the same as dragging it in Tabletop: the server
    // walks it square by square, so walls, doors, fog, traps, "ask the DM" triggers and stairs all work as usual. If the
    // server stops it short (a trap, a trigger, a cutscene), you're put back on your token.
    function walkStep(now) {
      if (!st.inLevel || st.viewing || st.flat || !st.socket || st.table) return;
      const t = walkToken(), sc = curScene(), me = engine && engine.player;
      if (!t || !sc || !me) return;
      const [x, y] = cellOf(me.x, me.z);
      if (x < 0 || y < 0 || x >= sc.cols || y >= sc.rows || BLOCKED.includes(sc.tiles[y * sc.cols + x])) return;
      // Only a step onto another square moves the token. Standing still must not: when the DM (or a trigger) moves your
      // token, you'd send it straight back to where you stand before followToken could take you to it.
      const here = `${sc.id}:${x},${y}`;
      if (here === st.walkCell) return;
      const size = Math.max(1, Math.round(t.size || 1));
      const tx = Math.max(0, Math.min(sc.cols - size, x - Math.floor((size - 1) / 2))), ty = Math.max(0, Math.min(sc.rows - size, y - Math.floor((size - 1) / 2)));
      if (tx === Math.round(t.x) && ty === Math.round(t.y)) { st.walkCell = here; return; }
      if (st.pending && now - st.sentAt < 4000) return;
      if (st.sentTo && st.sentTo[0] === tx && st.sentTo[1] === ty && now - st.sentAt < 1500) return;
      const to = [tx, ty], id = t.id;
      st.pending = true; st.sentTo = to; st.sentAt = now; st.walkCell = here;
      const msg = movesParty(t) ? { type: "party_move", sc: sc.id, x: tx, y: ty } : { type: "tok_move", sc: sc.id, id, x: tx, y: ty };
      st.socket.timeout(8000).emit("action", msg, (err, res) => {
        st.pending = false;
        if (err) return;
        if (res && res.error) { kit.toast(res.error, 3500); snapToToken(); st.sentTo = null; return; }
        setTimeout(() => {                                  // stopped short of where we sent it: back onto the token
          if (st.sentTo !== to || st.pending) return;
          const tok = walkToken();
          if (tok && tok.id === id && (Math.round(tok.x) !== to[0] || Math.round(tok.y) !== to[1])) snapToToken();
        }, 450);
      });
    }
    function snapToToken() {
      const t = walkToken();
      if (!t || !st.inLevel || st.table) return;
      const size = t.size || 1;
      kit.teleport({ x: cx(t.x + size / 2), z: cz(t.y + size / 2), facing: engine ? engine.player.f : Math.PI });
    }
    // the DM (or a trigger) moved your token while you stood still: follow it
    function followToken(now) {
      if (!st.inLevel || st.pending || now - st.sentAt < 2000 || st.flat || st.table) return;
      const t = walkToken(), me = engine && engine.player;
      if (!t || !me) return;
      const size = t.size || 1;
      if (Math.hypot(cx(t.x + size / 2) - me.x, cz(t.y + size / 2) - me.z) > CELL * 2.2) snapToToken();
    }

    // ---- Labels over the places they name ----------------------------------------------------------------------------------
    function syncLabels(sc) {
      // only labels that are new or changed are drawn again (each is a big canvas picture; this runs on every update)
      const want = new Map();
      for (const lb of (sc.labels || []).slice(0, 60)) want.set(JSON.stringify([lb.text, lb.x, lb.y, !!lb.dm]), lb);
      for (const [key, s] of L.labels) if (!want.has(key)) {
        level.remove(s.mesh);
        s.mesh.geometry?.dispose();
        s.mesh.material.map?.dispose(); s.mesh.material.dispose();
        L.labels.delete(key);
      }
      for (const [key, lb] of want) {
        if (L.labels.has(key)) continue;
        const s = kit.text({ text: lb.text, w: 7, h: 0.9, size: 64, color: lb.dm ? "#d0bfff" : "#fff4d6", glow: "#000000", px: 1024 });
        kit.root.remove(s.mesh);
        s.mesh.position.set(cx(lb.x), wallK === 1 ? WALLH + 1.6 : 3.2, cz(lb.y));
        own(s.mesh.material);
        s.mesh.material.depthTest = true;
        level.add(s.mesh);
        L.labels.set(key, s);
      }
    }

    // ---- Keeping the level in step with the campaign -----------------------------------------------------------------------
    function refresh() {
      const sc = curScene();
      try { sync(sc); } finally { paintMini(); updateHud(); }
    }
    function sync(sc) {
      if (!st.here) return;
      if (!sc) { if (st.sig) clearLevel(); return; }
      const dm = !!(st.S && st.S.dm);
      const base = [sc.id, sc.cols, sc.rows, sc.wl, dm].join("§");
      const sig = [base, sc.tiles, dm ? sc.seen : "", JSON.stringify(sc.props || [])].join("§");
      if (sig !== st.sig) {
        const was = st.sceneShown;
        // the same map with squares revealed or changed: update it in place (a full rebuild froze the game every step)
        const ok = (st.sig && base === st.sigBase && updateLevel(sc)) || buildLevel(sc);
        st.sigBase = ok ? base : "";
        st.sig = ok ? sig : "";
        if (!ok && st.inLevel) { toEntrance(); kit.toast(`${sc.name} has no painted map to walk round.`, 4500); }
        if (ok && st.inLevel && was && was !== sc.id) { kit.toast(`On to ${sc.name}.`, 3500); if (!st.table) arrive(); }
        else if (ok && st.inLevel && !st.table && standingInRock()) arrive();       // the map changed under your feet
      }
      if (!st.sig) return;
      syncDoors(sc);
      syncTokens(sc);
      syncLabels(sc);
      table.changed();
    }

    function spotFor() {
      const sc = curScene();
      if (!sc || !st.sig) return null;
      const wt = walkToken();
      if (wt) return { x: cx(wt.x + (wt.size || 1) / 2), z: cz(wt.y + (wt.size || 1) / 2), facing: Math.PI };
      const best = freeCell(sc);
      if (!best) return null;
      return { x: cx(best[0]) + CELL / 2, z: cz(best[1]) + CELL / 2, facing: Math.PI };
    }
    /** An open square: next to your own token, else the party, else the party's way in, else nearest the middle.
     *  With `near` ([x, y]) the open square nearest that one instead. */
    function freeCell(sc, near) {
      const T = sc.tiles;
      const free = (x, y) => x >= 0 && y >= 0 && x < sc.cols && y < sc.rows && !BLOCKED.includes(T[y * sc.cols + x]);
      const pcs = (sc.tokens || []).filter(t => t.owner || t.char);
      const t = near ? null : myToken() || pcs[0];
      const want = near ? near : t ? [Math.floor(t.x + (t.size || 1) / 2), Math.floor(t.y + (t.size || 1) / 2)]
        : sc.spawn ? [sc.spawn.x + Math.floor(sc.spawn.w / 2), sc.spawn.y + Math.floor(sc.spawn.h / 2)]
          : [Math.floor(sc.cols / 2), Math.floor(sc.rows / 2)];
      let best = null, bd = 1e9;
      for (let y = 0; y < sc.rows; y++) for (let x = 0; x < sc.cols; x++) {
        if (!free(x, y)) continue;
        const d = (x - want[0]) ** 2 + (y - want[1]) ** 2 + (t && x === want[0] && y === want[1] ? 2.5 : 0);   // beside the token, not in it
        if (d < bd) { bd = d; best = [x, y]; }
      }
      return best;
    }
    /** "Here" on the map: the square you stand on when walking, or the middle of the view in the tabletop view (where
     *  your avatar waits in the entrance hall, off the map). Always an open square, or null. */
    function hereCell() {
      const sc = curScene(), me = engine && engine.player;
      if (!sc || !st.sig) return null;
      const at = st.table ? table.lookCell() : me ? cellOf(me.x, me.z) : null;
      if (!at) return freeCell(sc);
      const [x, y] = at;
      const inside = x >= 0 && y >= 0 && x < sc.cols && y < sc.rows;
      return inside && !BLOCKED.includes(sc.tiles[y * sc.cols + x]) ? [x, y]
        : freeCell(sc, [Math.max(0, Math.min(sc.cols - 1, x)), Math.max(0, Math.min(sc.rows - 1, y))]);
    }
    function standingInRock() {
      const sc = curScene(), me = engine && engine.player;
      if (!sc || !me) return false;
      const [x, y] = cellOf(me.x, me.z);
      return x < 0 || y < 0 || x >= sc.cols || y >= sc.rows || BLOCKED.includes(sc.tiles[y * sc.cols + x]);
    }
    function enterLevel() {
      if (!st.S) { if (!st.slug) pickCampaign(); else kit.toast(status() || "Opening the campaign…"); return; }
      const sc = curScene();
      if (!st.sig && sc && st.S.dm) { builder.startBlank(); return; }      // the DM builds an empty scene from nothing
      if (!st.sig) { kit.toast(sc ? `${sc.name} has no painted map to walk round.` : "This campaign has no scenes yet.", 4500); return; }
      st.inLevel = true;
      arrive();
      window.AceFX?.sound?.("whoosh");
      if (view() === "table") table.start();
      updateHud();
    }
    // How you see the level: "table" (2.5D, leaning over the map; the default) or "walk" (your avatar, third person).
    // 2D is the Tabletop page itself (openFlat). Remembered per browser.
    const view = () => (store.get("ace-dg-mode") === "walk" ? "walk" : "table");
    function setView(v) {
      if (v === "2d") { openFlat(); return; }
      if (st.flat) closeFlat();
      store.set("ace-dg-mode", v);
      if (!st.inLevel) { enterLevel(); return; }
      if (v === "table") { if (st.viewing) { st.viewing.release(); st.viewing = null; } table.start(); }
      else if (table.on) { table.stop(); st.inLevel = true; arrive(); }
      updateHud();
    }
    // In the tabletop view your avatar waits in the entrance hall, off to the side (everyone else sees your mini)
    function park() {
      kit.teleport({ x: -HALL_W / 2 + 2.6, z: 0.5, facing: Math.PI / 2 });
    }
    function arrive() {
      const p = spotFor();
      if (p) kit.teleport(p);
    }
    function toEntrance() {
      table.stop();
      st.inLevel = false;
      kit.teleport({ x: 0, z: -HALL_D / 2 + 2.2, facing: 0 });
      updateHud();
    }
    function mapView() {
      if (table.on) { table.overview(); return; }
      if (st.viewing) { st.viewing.release(); st.viewing = null; updateHud(); return; }
      if (!st.sig) return;
      const MW = L.cols * CELL, MD = L.rows * CELL;
      const aspect = innerWidth / innerHeight, fov = 55;
      const half = Math.tan(fov * Math.PI / 360);
      const hgt = Math.max(MD / 2 / half, MW / 2 / half / aspect) * 1.18 + WALLH;   // a little room round the edges
      st.viewing = kit.focus({ x: L.ox + MW / 2, y: hgt, z: L.oz + MD / 2 + 0.01, look: [L.ox + MW / 2, 0, L.oz + MD / 2], fov,
        onExit: () => { st.viewing = null; updateHud(); } });
      updateHud();
    }

    // ---- Build mode (DM): build the map in 3D; every edit goes into the Tabletop scene (see dungeon/build.js) -------------
    const builder = makeBuilder({ THREE, kit, st, level, L, CELL, WALLH, cx, cz, curScene, esc: s => esc(s), propModel,
      enter: () => enterLevel(), changed: () => updateHud(),
      walkScene: id => { st.scene = id; store.set("ace-dg-scene:" + st.slug, id); refresh(); } });

    // ---- The tabletop view (2.5D): click a square and the mini or the party walks there (see dungeon/table.js) ------------
    const table = makeTable({ THREE, kit, st, L, CELL, cx, cz, curScene, BLOCKED, send: (t, d) => send(t, d), myTokenIds: () => myTokenIds(),
      ownerOf: t => ownerOf(t), park: () => park(), building: () => builder.on, onChange: () => updateHud() });

    // ---- The connection to the campaign (same as the Map Room) ----------------------------------------------------------
    function connect() {
      disconnect();
      if (!st.slug || !st.here) return;
      st.loading = true; st.error = ""; st.S = null;
      paintMini();
      const sock = kit.live.connect();
      st.socket = sock;
      const slug = st.slug;
      sock.on("connect", () => {
        sock.timeout(8000).emit("join", { playerId: kit.live.playerId(), name: kit.live.name() || kit.me().name || "Player", room: "c:" + slug }, (err, res) => {
          if (st.socket !== sock) return;
          if (err) { st.error = "Can't reach the game server. Retrying…"; paintMini(); return; }
          if (res && res.error) { st.error = "That campaign couldn't be opened. It may have been deleted."; st.loading = false; paintMini(); updateHud(); }
        });
      });
      sock.on("connect_error", () => { if (st.socket === sock && !st.S) { st.error = "Can't reach the game server. Retrying…"; paintMini(); } });
      sock.on("state", s => { if (st.socket === sock) onState(s); });
    }
    function disconnect() {
      if (st.socket) { try { st.socket.disconnect(); } catch { /* gone */ } }
      st.socket = null;
      st.S = null;
      st.ctrl = ""; st.lastLog = -1; st.pending = false; st.sentTo = null; st.popSeen = -1;
      builder.stop();
      drawInit();
      if (st.inLevel && st.here) toEntrance();
      clearLevel();
    }
    function send(type, data) {
      if (!st.socket) return;
      st.socket.timeout(10000).emit("action", { type, ...data }, (err, res) => {
        if (err) kit.toast("The game server didn't answer.");
        else if (res && res.error) kit.toast(res.error, 4000);
      });
    }
    function onState(s) {
      st.S = s;
      st.loading = false; st.error = "";
      if (s.deleted) st.error = "This campaign was deleted.";
      if (st.autoFlat) { st.autoFlat = false; setTimeout(openFlat, 0); }
      if (s.dm && !st.scene) st.scene = store.get("ace-dg-scene:" + st.slug) || "";
      if (s.dm && st.scene && !s.scenes.some(x => x.id === st.scene)) st.scene = "";
      if (!s.dm) st.ctrl = "";
      // new dice rolls: thrown in 3D where the roller is
      const top = Math.max(0, ...(s.log || []).map(e => e.id || 0));
      if (st.lastLog < 0) st.lastLog = top;
      else {
        for (const e of s.log || []) if (e.id > st.lastLog && e.kind === "roll" && e.roll) showRoll(e);
        st.lastLog = Math.max(st.lastLog, top);
      }
      refresh();
      drawInit();
      showPops(s);
      fightMusic();
      flatFight();
    }

    // ---- Fights on the flat map: a Tabletop "fight" trigger (or "every fight goes 2D") puts everyone in 2D till it's over ----
    function flatFight() {
      const I = st.S && st.S.init, on = !!(st.here && I && I.flat && (I.list || []).length);
      if (on !== st.flatFight) {
        const was = st.flatFight;
        st.flatFight = on;
        if (on && !st.flat) {
          openFlat();
          st.forced = true;                       // we moved you, so we move you back after
          store.set("ace-dg-view", "3d");         // and next time you come in it's 3D, as you had it
          kit.toast("⚔ A fight! Everyone's on the 2D map until it's over.", 5000);
        } else if (!on && was !== undefined) {
          const back = st.forced && st.flat;
          st.forced = false;
          if (back) { closeFlat(); kit.toast("The fight's over: back in 3D.", 4000); }
        }
      }
      lockFlat();
    }
    function lockFlat() {
      if (!st.flat) return;
      const locked = !!(st.flatFight && !(st.S && st.S.dm));   // players stay on the 2D map while the fight's on; the DM can leave
      const b = st.flat.querySelector(".dg-back3d"), tag = st.flat.querySelector(".dg-fighttag");
      b.hidden = locked;
      tag.hidden = !st.flatFight;
    }

    // ---- Atmosphere: music that turns to a fight when initiative starts, room sound, the lantern glow ---------------------
    function fightMusic() {
      const S = st.S, I = S && S.init, list = (I && I.list) || [];
      const fight = !!(st.here && list.length);
      if (fight !== st.fight) {
        st.fight = fight;
        kit.music(fight ? "battle" : "delve", true);
        if (fight) snd.fightStart();
      }
      // your turn comes round: a soft chime
      const cur = list.find(e => e.id === (I && I.cur));
      const wt = walkToken();
      const mineNow = cur && cur.tok && (myTokenIds().has(cur.tok) || (wt && wt.id === cur.tok)) && !(S && S.dm && !st.ctrl);
      const key = mineNow ? `${I.round}:${cur.id}` : "";
      if (key && key !== st.turn) snd.yourTurn();
      st.turn = key;
    }
    // Messages from traps and triggers: in Tabletop they pop up in a box; here they're a toast (with the trap's sound).
    function showPops(s) {
      const list = s.pops || [], top = list.length ? list[list.length - 1].n : 0;
      if (st.popSeen < 0 || top < st.popSeen) { st.popSeen = top; return; }   // not the old ones when you walk in
      for (const p of list) {
        if (p.n <= st.popSeen) continue;
        if (/^trap/i.test(p.title || "")) snd.trap("snap");
        else if (/^crash/i.test(p.title || "")) snd.trap("crash");
        if (!st.flat && st.here) kit.toast(`${p.dm ? "⚡ " : ""}${p.title}${p.text ? ": " + p.text : ""}`, 6500);
      }
      st.popSeen = top;
    }
    /** What you're walking on at world (x, z): stone, wood, grass, dirt, gravel, rug, water or hot. */
    function surfaceAt(x, z) {
      if (z > -HALL_D / 2 - 1 || !L.tiles) return "stone";            // the entrance hall's flagstones
      const [cx0, cy0] = cellOf(x, z);
      const on = L.surf.get(cx0 + "," + cy0);
      if (on) return on;
      const t = cx0 >= 0 && cy0 >= 0 && cx0 < L.cols && cy0 < L.rows ? L.tiles[cy0 * L.cols + cx0] : "f";
      return { o: "wood", D: "wood", g: "grass", d: "dirt", s: "water", l: "hot" }[t] || "stone";
    }
    function stepVoice(vol, pan, soft, x, z) { snd.step(surfaceAt(x, z), vol, pan, soft); }
    let lanternOn = 0;
    function atmosphere(dt) {
      const me = engine && engine.player;
      const outside = !!(st.inLevel && L.outdoor);
      // the room's sound starts once the browser allows sound, and changes when you step out onto an open-air map
      if (st.here && (!snd.ambOn || st.ambOut !== outside) && snd.startAmbience(outside)) st.ambOut = outside;
      snd.tick(dt, st.inLevel ? L.fires : []);
      if (lantern && me) {
        const want = st.inLevel && !L.outdoor ? 1.4 : 0;
        lanternOn += (want - lanternOn) * Math.min(1, dt * 0.8);       // a slow fade in and out
        lantern.intensity = lanternOn < 0.01 ? 0 : lanternOn;
        // held a little to the side and behind you (the way the camera looks from), not right over your head
        const yaw = engine.cam ? engine.cam.yaw : me.f + Math.PI;
        const sel = table.on && table.selection(), lm = sel && sel.t && L.tokens.get(sel.t.id);
        if (lm) { lantern.position.set(lm.g.position.x, 2.6, lm.g.position.z + 0.5); return; }
        lantern.position.set(me.x + Math.sin(yaw) * 1.5 + Math.cos(yaw) * 0.6, 2.1, me.z + Math.cos(yaw) * 1.5 - Math.sin(yaw) * 0.6);
      }
    }

    // ---- Picking the campaign (shared by everyone in the room) and the DM's scene -----------------------------------------
    const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
    const campName = () => (st.S && st.S.camp && st.S.camp.name) || (st.camps.find(c => c.slug === st.slug) || {}).name || st.slug;
    async function loadCamps() {
      st.online = await kit.live.isOnline();
      if (!st.online) { st.camps = []; return; }
      try {
        const r = await fetch(kit.live.SERVER + "/api/dnd/list", { cache: "no-store" });
        st.camps = (await r.json()).campaigns || [];
      } catch { st.camps = []; }
    }
    function setCamp(slug, announce) {
      slug = String(slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
      if (!slug || slug === st.slug) return;
      st.slug = slug;
      st.scene = "";
      store.set("ace-dg-camp", slug);
      if (announce) kit.net.send("dg-camp", { slug, by: kit.me().name || "" });
      if (st.here) connect();
      updateHud();
    }
    function defaultCamp() {
      if (!st.camps.length) return "";
      for (const k of ["ace-dg-camp", "ace-tt3-camp", "ace-map-camp"]) {
        const saved = store.get(k);
        if (saved && st.camps.some(c => c.slug === saved)) return saved;
      }
      return [...st.camps].sort((a, b) => (b.online || 0) - (a.online || 0) || (b.updated || 0) - (a.updated || 0))[0].slug;
    }
    async function pickCampaign() {
      await loadCamps();
      const rows = st.camps.map(c => `<li${c.slug === st.slug ? ' class="on"' : ""}><div><b>${esc(c.name)}</b><small>${c.scenes} scene${c.scenes === 1 ? "" : "s"}${c.online ? ` · ${c.online} playing now` : ""}</small></div>
        <button type="button" class="btn ${c.slug === st.slug ? "ghost" : "primary"}" data-slug="${esc(c.slug)}">${c.slug === st.slug ? "Open now" : "Walk this one"}</button></li>`).join("");
      const p = kit.panel({ title: "Which campaign?",
        html: `<p class="muted" style="margin:0 0 10px">Everyone in this room walks the same campaign. You see it the way you do in Tabletop: players see what the party has found, the DM sees everything.</p>
          ${st.online === false ? `<p>The game server is off right now, so campaigns can't be opened.</p>`
          : st.camps.length ? `<ul class="dg-list">${rows}</ul>` : `<p>No campaigns yet.</p>`}` });
      p.el.addEventListener("click", e => {
        const b = e.target.closest("[data-slug]");
        if (b) { setCamp(b.dataset.slug, true); p.close(); }
      });
    }
    function pickScene() {
      const S = st.S;
      if (!S || !S.dm) return;
      const cur = curScene();
      const rows = S.scenes.map(s => {
        const painted = s.tiles && s.tiles.replace(/[.]/g, "").length > 0;
        return `<li${cur && s.id === cur.id ? ' class="on"' : ""}><div><b>${esc(s.name)}</b><small>${s.cols} × ${s.rows}${s.id === S.active ? " · the party is here" : ""}${painted ? "" : " · no painted map"}</small></div>
          <button type="button" class="btn ${cur && s.id === cur.id ? "ghost" : "primary"}" data-sc="${esc(s.id)}">${cur && s.id === cur.id ? "Here now" : painted ? "Walk it" : "Build it"}</button></li>`;
      }).join("");
      const p = kit.panel({ title: "Which scene? (DM)", html: `<p class="muted" style="margin:0 0 10px">Only you change scene: players always walk the one they're on in Tabletop.</p><ul class="dg-list">${rows}</ul>` });
      p.el.addEventListener("click", e => {
        const b = e.target.closest("[data-sc]");
        if (!b) return;
        st.scene = b.dataset.sc;
        store.set("ace-dg-scene:" + st.slug, st.scene);
        p.close();
        refresh();
        if (!st.sig) builder.startBlank();                // nothing painted yet: start building it
      });
    }
    kit.net.on("dg-ask", () => { if (st.slug && st.here) kit.net.send("dg-camp", { slug: st.slug }); });
    kit.net.on("dg-camp", d => {
      if (!d || !d.slug || d.slug === st.slug) return;
      const had = !!st.slug;
      setCamp(d.slug, false);
      if (had && d.by) kit.toast(`${d.by} opened ${campName()}.`, 4000);
    });

    // ---- Dice ----------------------------------------------------------------------------------------------------------------
    const colourOf = id => `hsl(${seedOf(String(id || "x")) % 360}, 70%, 55%)`;
    function showRoll(e) {
      if (!st.here) return;
      const me = engine && engine.player, myId = kit.live.playerId();
      let at = null;
      if (e.by === myId && me && st.inLevel && !st.table) at = { x: me.x, z: me.z, f: me.f };   // (in 2.5D you wait in the hall)
      else {
        const p = kit.people().find(q => q.id === e.by && q.z < -HALL_D / 2 - 1);
        if (p) at = { x: p.x, z: p.z, f: Math.random() * Math.PI * 2 };
      }
      if (!at) {                                          // the roller's token, or the token the roll is for
        const sc = curScene();
        const t = sc && ((sc.tokens || []).find(x => x.name === e.who) || (sc.tokens || []).find(x => ownerOf(x) === e.by));
        if (t) at = { x: cx(t.x + (t.size || 1) / 2), z: cz(t.y + (t.size || 1) / 2), f: Math.random() * Math.PI * 2 };
      }
      if (!at || !st.inLevel) {                           // nobody to throw from (or you're not in the level): just say it
        kit.toast(`${e.who || "Someone"}${e.text ? " · " + e.text : ""}: ${e.roll.expr} = ${e.roll.total}`, 4500);
        return;
      }
      dice.throwRoll(e, at.x, at.z, at.f, colourOf(e.by));          // the dice clack as they land (snd.dieHit)
    }
    function dicePanel(preset) {
      const S = st.S;
      if (!S) return;
      const t = walkToken() || myToken();
      const last = store.get("ace-dg-dice") || "1d20";
      const p = kit.panel({ title: "Roll dice", html: `
        <div class="dg-dice">
          <div class="dg-dgrid">${[4, 6, 8, 10, 12, 20, 100].map(n => `<button type="button" class="btn ghost" data-die="${n}">d${n === 100 ? "%" : n}</button>`).join("")}</div>
          <label class="dg-row">What to roll <input data-expr value="${esc(preset || last)}" maxlength="40" spellcheck="false"></label>
          <label class="dg-row">What for (optional) <input data-label maxlength="60" placeholder="Attack, Perception, Fireball…"></label>
          <div class="dg-row dg-modes"><label><input type="radio" name="dgmode" value="" checked> Normal</label><label><input type="radio" name="dgmode" value="adv"> Advantage</label><label><input type="radio" name="dgmode" value="dis"> Disadvantage</label></div>
          ${S.dm ? `<label class="dg-row dg-check"><input type="checkbox" data-secret> Only I see it</label>` : `<label class="dg-row dg-check"><input type="checkbox" data-secret> Only the DM sees it</label>`}
          <button type="button" class="btn primary" data-roll>Roll${t ? ` for ${esc(t.name)}` : ""}</button>
        </div>` });
      const ex = p.el.querySelector("[data-expr]");
      p.el.addEventListener("click", e => {
        const d = e.target.closest("[data-die]");
        if (d) {                                          // tapping a die adds one more of it
          const n = d.dataset.die, cur = ex.value.trim();
          const m = new RegExp(`(^|\\+)(\\d*)d${n}(?!\\d)`).exec(cur);
          ex.value = m ? cur.replace(m[0], `${m[1]}${(Number(m[2]) || 1) + 1}d${n}`) : (cur && !/^1d20$/.test(cur) ? cur + "+" : "") + `1d${n}`;
          return;
        }
        if (!e.target.closest("[data-roll]")) return;
        const expr = ex.value.trim() || "1d20";
        store.set("ace-dg-dice", expr);
        const mode = (p.el.querySelector("[name=dgmode]:checked") || {}).value || "";
        send("roll", { expr, mode, label: p.el.querySelector("[data-label]").value.trim(), to: p.el.querySelector("[data-secret]").checked ? "dm" : null,
          as: t ? t.name : undefined });
        p.close();
      });
      ex.addEventListener("keydown", e => { if (e.key === "Enter") p.el.querySelector("[data-roll]").click(); });
    }

    // ---- Turn order (initiative), along the top --------------------------------------------------------------------------
    let initEl = null;
    function drawInit() {
      const S = st.S, I = S && S.init;
      const show = st.here && S && st.inLevel && !st.flat && !st.viewing;   // map view has its own button up there
      if (!show) { if (initEl) initEl.hidden = true; return; }
      if (!initEl) {
        css();
        initEl = document.createElement("div");
        initEl.className = "dg-init";
        document.body.appendChild(initEl);
        initEl.addEventListener("click", e => {
          const b = e.target.closest("[data-i]");
          if (!b) return;
          const sc = curScene(), k = b.dataset.i;
          if (k === "start") {
            const ids = (sc.tokens || []).filter(t => kindOf(t) !== "marker").map(t => t.id);
            if (!ids.length) { kit.toast("There's nobody on this map to fight."); return; }
            send("init_add", { sc: sc.id, ids, roll: true });
            setTimeout(() => send("init_next", {}), 400);
          }
          if (k === "join") { const t = walkToken() || myToken(); if (t) send("init_add", { sc: sc.id, ids: [t.id], roll: true }); }
          if (k === "next") send("init_next", {});
          if (k === "prev") send("init_prev", {});
          if (k === "end") { if (b.dataset.sure) send("init_clear", {}); else { b.dataset.sure = "1"; b.textContent = "Sure? End it"; } }
          if (k === "tok" && b.dataset.tok) tokenPanel(b.dataset.tok);
        });
      }
      initEl.hidden = false;
      const dm = !!S.dm, list = I.list || [], mine = myTokenIds(), wt = walkToken();
      const cur = list.find(e => e.id === I.cur);
      const myTurn = cur && cur.tok && (mine.has(cur.tok) || (wt && wt.id === cur.tok));
      const inIt = wt && list.some(e => e.tok === wt.id);
      if (!list.length) {
        initEl.innerHTML = dm ? `<button type="button" class="dg-ibtn primary" data-i="start">⚔ Start a fight (everyone on this map rolls)</button>` : "";
        initEl.hidden = !dm;
        return;
      }
      const chips = list.map(e => `<button type="button" class="dg-chip${e.id === I.cur ? " cur" : ""}${e.pc ? " pc" : ""}${e.hidden ? " hid" : ""}" data-i="tok" data-tok="${esc(e.tok || "")}">
        <b>${e.val ?? "–"}</b><span>${esc(e.hidden && !dm ? "???" : e.name)}</span></button>`).join("");
      initEl.innerHTML = `<span class="dg-round">Round ${Math.max(1, I.round || 1)}</span><div class="dg-chips">${chips}</div>
        ${!dm && wt && !inIt ? `<button type="button" class="dg-ibtn primary" data-i="join">Roll initiative</button>` : ""}
        ${myTurn && !dm ? `<button type="button" class="dg-ibtn primary" data-i="next">End my turn</button>` : ""}
        ${dm ? `<button type="button" class="dg-ibtn" data-i="prev" title="Back a turn">◀</button><button type="button" class="dg-ibtn primary" data-i="next">Next turn ▶</button><button type="button" class="dg-ibtn" data-i="end">End fight</button>` : ""}`;
      const c = initEl.querySelector(".cur");
      if (c) c.scrollIntoView({ block: "nearest", inline: "center" });
    }

    // ---- Clicking a token: what you can do with it ------------------------------------------------------------------------
    function tokenPanel(id) {
      const S = st.S, sc = curScene();
      const t = sc && (sc.tokens || []).find(x => x.id === id);
      if (!S || !t) return;
      const dm = !!S.dm, mine = myTokenIds().has(id), sub = hpLine(t, dm, mine);
      const inFight = (S.init.list || []).some(e => e.tok === id);
      const facts = [sub ? sub.text : "", dm && t.ac ? `AC ${t.ac}` : "", dm && t.hidden ? "hidden from players" : "", dm && t.note ? esc(t.note) : ""].filter(Boolean);
      const can = dm || mine;
      const p = kit.panel({ title: esc(t.name || "Token"), html: `
        ${facts.length ? `<p class="muted" style="margin:0 0 10px">${facts.join(" · ")}</p>` : ""}
        ${can && t.mhp ? `<div class="dg-row dg-hp"><span>Hurt</span>${[1, 5, 10].map(n => `<button type="button" class="btn ghost" data-hp="${-n}">−${n}</button>`).join("")}
          <span>Heal</span>${[1, 5].map(n => `<button type="button" class="btn ghost" data-hp="${n}">+${n}</button>`).join("")}
          <input data-n type="number" min="1" max="999" placeholder="#" style="width:64px"><button type="button" class="btn ghost" data-hpn="-1">Hurt</button><button type="button" class="btn ghost" data-hpn="1">Heal</button></div>` : ""}
        <div class="dg-acts">
          ${can ? `<button type="button" class="btn ghost" data-do="roll">Roll for it</button>` : ""}
          ${can && !inFight ? `<button type="button" class="btn ghost" data-do="fight">Add to the fight</button>` : ""}
          ${dm ? `<button type="button" class="btn ${st.ctrl === id ? "ghost" : "primary"}" data-do="ctrl">${st.ctrl === id ? (st.table ? "Stop moving it" : "Stop walking as it") : st.table ? "Move this (click squares)" : "Walk as this"}</button>` : ""}
          ${dm && ownerOf(t) && ownerOf(t) !== (S.settings || {}).leader ? `<button type="button" class="btn ghost" data-do="crown">👑 Make ${esc((S.names || {})[ownerOf(t)] || "them")} the party leader</button>` : ""}
          ${dm ? `<button type="button" class="btn ghost" data-do="here">Bring it to me</button>` : ""}
          ${dm ? `<button type="button" class="btn ghost" data-do="hide">${t.hidden ? "Show it to players" : "Hide it from players"}</button>` : ""}
        </div>` });
      p.el.addEventListener("click", e => {
        const h = e.target.closest("[data-hp]"), hn = e.target.closest("[data-hpn]"), b = e.target.closest("[data-do]");
        if (h) { send("tok_edit", { sc: sc.id, id, set: { hpd: Number(h.dataset.hp) } }); p.close(); return; }
        if (hn) {
          const n = Math.abs(parseInt(p.el.querySelector("[data-n]").value, 10) || 0);
          if (n) { send("tok_edit", { sc: sc.id, id, set: { hpd: n * Number(hn.dataset.hpn) } }); p.close(); }
          return;
        }
        if (!b) return;
        const k = b.dataset.do;
        if (k === "roll") { p.close(); setTimeout(() => dicePanel(), 50); return; }
        if (k === "fight") send("init_add", { sc: sc.id, ids: [id], roll: true });
        if (k === "hide") send("tok_edit", { sc: sc.id, id, set: { hidden: !t.hidden } });
        if (k === "crown") send("party_leader", { pid: ownerOf(t) });
        if (k === "ctrl") {
          st.ctrl = st.ctrl === id ? "" : id;
          if (st.ctrl) { kit.toast(st.table ? `Click a square and ${t.name} walks there. Click it again to stop.` : `You're walking as ${t.name}. Click it again to stop.`, 4000); snapToToken(); }
          syncTokens(sc);
        }
        if (k === "here") {
          const at = hereCell(), size = Math.max(1, Math.round(t.size || 1)), dx = st.table ? 0 : 1;   // beside you when walking
          if (at) send("tok_move", { sc: sc.id, id, x: Math.min(sc.cols - size, at[0] + dx), y: Math.min(sc.rows - size, at[1]) });
        }
        p.close();
        updateHud();
      });
    }
    function makeMyToken() {
      const sc = curScene();
      if (!sc) return;
      // (in the tabletop view your avatar waits in the entrance hall, so "where you stand" was off the map's bottom edge)
      const [x, y] = hereCell() || [Math.floor(sc.cols / 2), Math.floor(sc.rows / 2)];
      const name = kit.live.name() || kit.me().name || "Adventurer";
      send("tok_add", { sc: sc.id, tok: { name, x: Math.max(0, Math.min(sc.cols - 1, x)), y: Math.max(0, Math.min(sc.rows - 1, y)), c: "#3e7bfa" } });
      kit.toast(st.table ? "Your mini is on the map. Click a square and it walks there." : "Your token is on the map. Walking moves it now.", 4000);
    }
    // The SRD 5.1 bestiary (CC BY 4.0, together/dnd/srd): the DM drops a monster next to themselves, with HP, AC, stat
    // block and 3D look (the same data as the Tabletop's Tokens tab)
    function srdLib() {
      if (window.ACE_SRD) return window.ACE_SRD.load();
      return new Promise((ok, no) => {
        const s = document.createElement("script");
        s.src = "../together/dnd/srd/srd.js?v=20261211b";
        s.onload = () => window.ACE_SRD.load().then(ok, no);
        s.onerror = no;
        document.head.appendChild(s);
      });
    }
    function srdPick() {
      const sc = curScene();
      if (!sc || !st.S || !st.S.dm) return;
      const p = kit.panel({ title: "SRD monsters", html: `<div class="dg-col"><input type="search" class="dg-srd-q" placeholder="Search: goblin, owlbear, dragon…" aria-label="Search SRD monsters">
        <div class="dg-srd-list"><p class="muted">Opening the SRD library…</p></div>
        <label class="muted"><input type="checkbox" class="dg-srd-hide"> Hidden from players</label>
        <p class="muted" style="margin:2px 0 0;font-size:.75em">From the SRD 5.1 by Wizards of the Coast, CC BY 4.0.</p></div>` });
      const list = p.el.querySelector(".dg-srd-list"), q = p.el.querySelector(".dg-srd-q");
      let data = null;
      const fill = () => {
        if (!data) return;
        const w = q.value.toLowerCase().split(/\s+/).filter(Boolean);
        const hits = data.monsters.filter(m => w.every(x => (m.n + " " + m.t).toLowerCase().includes(x)))
          .sort((a, b) => (b.n.toLowerCase().startsWith(w.join(" ")) - a.n.toLowerCase().startsWith(w.join(" "))) || a.n.localeCompare(b.n)).slice(0, 30);
        list.innerHTML = hits.map(m => `<button type="button" class="btn ghost dg-srd-m" data-id="${m.id}"><b>${esc(m.n)}</b> <span class="muted">CR ${esc(m.cr)} · HP ${m.hp} · AC ${m.ac}</span></button>`).join("") || `<p class="muted">Nothing matches.</p>`;
      };
      srdLib().then(d => { data = d; fill(); q.focus(); }, () => { list.innerHTML = `<p class="muted">The SRD library didn't load.</p>`; });
      q.addEventListener("input", fill);
      q.addEventListener("keydown", e => e.stopPropagation());       // typing a name shouldn't walk you around
      list.addEventListener("click", e => {
        const b = e.target.closest(".dg-srd-m"), m = b && window.ACE_SRD.monster(b.dataset.id), at = hereCell();
        if (!m || !at) return;
        const dx = st.table ? 0 : 1, [x, y] = [at[0] + dx - 1, at[1]], size = Math.max(1, Math.round(m.size));
        const same = (sc.tokens || []).filter(t => t.name.replace(/\s+\d+$/, "") === m.n).length;
        send("tok_add", { sc: sc.id, tok: { name: same ? `${m.n} ${same + 1}` : m.n, c: m.c, size: m.size, hp: m.hp, mhp: m.hp, ac: m.ac,
          speed: parseInt(m.st.speed, 10) || null, stats: m.st, model: m.model, hidden: p.el.querySelector(".dg-srd-hide").checked,
          x: Math.max(0, Math.min(sc.cols - size, x + 1)), y: Math.max(0, Math.min(sc.rows - size, y)) } });
        kit.toast(st.table ? `${m.n} is in the middle of your view.` : `${m.n} is next to you.`, 2500);
      });
    }
    function dmPanel() {
      const S = st.S, sc = curScene();
      if (!S || !S.dm || !sc) return;
      const wt = st.ctrl && walkToken();
      const fighting = !!(S.init && (S.init.list || []).length);
      const p = kit.panel({ title: "DM tools", html: `
        <div class="dg-acts dg-col">
          <button type="button" class="btn ghost" data-do="scene">Walk another scene…</button>
          <button type="button" class="btn ghost" data-do="srd">Put down an SRD monster…</button>
          <button type="button" class="btn ghost" data-do="build">${builder.on ? "Stop building" : "Build this map in 3D (B)"}</button>
          ${sc.id !== S.active ? `<button type="button" class="btn primary" data-do="party">Move the party to ${esc(sc.name)}</button>` : ""}
          ${sc.fog ? `<button type="button" class="btn ghost" data-do="fogon">Show the players this whole map</button><button type="button" class="btn ghost" data-do="fogoff">Cover it all with fog again</button>` : ""}
          ${wt ? `<button type="button" class="btn ghost" data-do="stop">Stop ${st.table ? "moving" : "walking as"} ${esc(wt.name)}</button>` : ""}
          ${leaderPick()}
          ${fighting ? `<button type="button" class="btn ${S.init.flat ? "ghost" : "primary"}" data-do="flat">${S.init.flat ? "Let this fight go back to 3D" : "Move this fight to 2D (everyone)"}</button>` : ""}
          <label class="dg-check"><input type="checkbox" data-do="fight2d"${S.settings && S.settings.fight2d ? " checked" : ""}> Every fight goes to the 2D map</label>
          <p class="muted" style="margin:4px 0 0">Click any token to hurt, heal, hide it or walk as it. Doors open with E. Rolls you make here show in Tabletop's log too.</p>
        </div>` });
      p.el.addEventListener("click", e => {
        const b = e.target.closest("[data-do]");
        if (!b) return;
        const k = b.dataset.do;
        if (k === "scene") { p.close(); setTimeout(pickScene, 50); return; }
        if (k === "srd") { p.close(); setTimeout(srdPick, 50); return; }
        if (k === "build") builder.toggle();
        if (k === "party") { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = `Yes, move everyone to ${sc.name}`; return; } send("scene_show", { sc: sc.id }); }
        if (k === "fogon") send("fog_all", { sc: sc.id, show: true });
        if (k === "fogoff") send("fog_all", { sc: sc.id, show: false });
        if (k === "stop") { st.ctrl = ""; syncTokens(sc); }
        if (k === "lead") send("party_leader", { pid: b.dataset.pid || "" });
        if (k === "flat") send("settings", { flat: !S.init.flat });
        if (k === "fight2d") { send("settings", { fight2d: b.checked }); return; }
        p.close();
        updateHud();
      });
    }

    /** The DM's party leader buttons: whoever has a character on this map. */
    function leaderPick() {
      const S = st.S, P = table.party();
      const who = [...new Set(P.toks.map(t => ownerOf(t)).filter(Boolean))];
      if (!who.length) return "";
      const name = q => esc((S.names || {})[q] || "Player");
      return `<p class="muted" style="margin:6px 0 0">Party leader: they move the party token (with you). ${P.leader ? `Now: <b>${name(P.leader)}</b>` : "Nobody yet, so anyone in the party can."}</p>
        <div class="dg-acts">${who.map(q => `<button type="button" class="btn ${q === P.leader ? "primary" : "ghost"}" data-do="lead" data-pid="${esc(q)}">👑 ${name(q)}</button>`).join("")}
        ${P.leader ? `<button type="button" class="btn ghost" data-do="lead" data-pid="">No leader</button>` : ""}</div>`;
    }

    // ---- 2D: the Tabletop page itself, just for you -----------------------------------------------------------------------
    function openFlat() {
      if (st.flat || !st.slug) return;
      builder.stop();
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      css();
      const w = document.createElement("div");
      w.className = "dg-flat";
      w.innerHTML = `<iframe title="ACE Tabletop" allow="autoplay; clipboard-write" src="../together/dnd/?c=${encodeURIComponent(st.slug)}&from=dungeon"></iframe>
        <button type="button" class="dg-btn dg-back3d" title="Back to the 3D dungeon (only for you)"><svg viewBox="0 0 24 24"><path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/></svg><span>Back to 3D</span></button>
        <p class="dg-fighttag" hidden>⚔ Fight on: 2D till it's over</p>`;
      document.body.appendChild(w);
      w.querySelector(".dg-back3d").addEventListener("click", closeFlat);
      st.flat = w;
      if (!st.flatMsg) {                                  // V on the 2D map (keys.js) asks to come back to 3D
        st.flatMsg = true;
        addEventListener("message", e => {
          if (e.origin !== location.origin || !e.data || e.data.type !== "ace-dg-3d" || !st.flat) return;
          const b = st.flat.querySelector(".dg-back3d");
          if (b && b.hidden) { kit.toast("The fight's on the 2D map until it's over.", 3000); return; }
          closeFlat();
        });
      }
      lockFlat();
      store.set("ace-dg-view", "2d");
      w.querySelector(".dg-back3d span").textContent = view() === "table" ? "Back to 2.5D" : "Back to 3D";
      engine?.pause(true);
      if (hud) hud.hidden = true;
      drawInit();
    }
    function closeFlat(keep) {
      if (!st.flat) return;
      st.flat.remove();
      st.flat = null;
      st.forced = false;
      if (keep !== true) store.set("ace-dg-view", "3d");
      engine?.pause(false);
      if (hud) hud.hidden = false;
      window.focus();
      drawInit();
      if (keep !== true && st.here && !st.inLevel && st.sig) enterLevel();   // back from 2D: into the map, the way you like it
      updateHud();
    }

    // ---- The bar at the bottom -------------------------------------------------------------------------------------------
    let hud = null;
    const ICON = {
      camp: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
      dm: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
      enter: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5M15 12H3"/>',
      leave: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17-5-5 5-5M11 12h10"/>',
      token: '<circle cx="12" cy="7" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/>',
      view: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
      dice: '<path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5M12 12v10"/>',
      table: '<path d="M3 15 12 19l9-4-9-4z"/><path d="M12 11V4M9 6l3-2 3 2"/>',
      walk: '<circle cx="13" cy="4" r="2"/><path d="m9 20 3-6 3 3v4M7 12l3-4 4 1 3 3"/>',
      party: '<circle cx="9" cy="7" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 21a6 6 0 0 1 12 0M14 21a4.5 4.5 0 0 1 8 0"/>',
      flat: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
      keys: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>',
      walls: '<path d="M3 21h18M5 21v-6h14v6M5 15V9h6v6M11 9V3h8v12"/>',
      build: '<path d="m15 12-8.5 8.5a2.1 2.1 0 0 1-3-3L12 9"/><path d="M17.6 6.4 15 4l3-1 3 3-1 3-2.4-2.6zM12 9l3 3"/>',
    };
    const btn = (a, label, key, extra = "") => `<button type="button" class="dg-btn" data-a="${a}" ${extra}><svg viewBox="0 0 24 24">${ICON[a]}</svg><span>${label}</span>${key ? `<kbd>${key}</kbd>` : ""}</button>`;
    function makeHud() {
      css();
      hud = document.createElement("div");
      hud.className = "dg-hud";
      hud.innerHTML = `
        <button type="button" class="dg-camp" data-a="camp" title="Change the campaign"><small>Campaign</small><b data-name>…</b></button>
        ${btn("enter", "Walk in", "", "title=\"Into the map\"")}
        ${btn("token", "Make my token", "", "title=\"Put a token for you on this map: walking moves it\" hidden")}
        ${btn("dice", "Dice", "R", "title=\"Roll dice (everyone sees them land)\" hidden")}
        ${btn("dm", "DM", "", "title=\"DM tools: scenes, fog, the party\" hidden")}
        ${btn("build", "Build", "B", "title=\"Build this map in 3D (it saves into Tabletop)\" hidden")}
        ${btn("view", "Map", "", "title=\"Look down on the whole map\" hidden")}
        <span class="dg-seg" data-seg hidden>${btn("table", "2.5D", "", "title=\"Lean over the map like a table: click a square and your mini walks there\"")}${btn("flat", "2D", "V", "title=\"The flat Tabletop map (only for you)\"")}${btn("walk", "Walk", "", "title=\"Walk round in 3D as your avatar\"")}</span>
        ${btn("walls", "Low walls", "H", "title=\"Lower the walls so you can see into every room (only for you, only in 2.5D)\" hidden")}
        ${btn("party", "Split up", "", "title=\"The party moves as one token. Split up to move everyone on their own (a fight), regroup to move together again\" hidden")}
        ${btn("leave", "Entrance", "", "title=\"Back to the entrance hall\" hidden")}
        ${btn("keys", "Keys", "?", "title=\"Keyboard shortcuts\"")}
        <p class="dg-tip" data-tip></p>`;
      document.body.appendChild(hud);
      hud.addEventListener("click", e => {
        const a = e.target.closest("[data-a]");
        if (!a) return;
        const k = a.dataset.a;
        if (k === "camp") pickCampaign();
        if (k === "dm") dmPanel();
        if (k === "build") builder.toggle();
        if (k === "enter") enterLevel();
        if (k === "leave") { if (st.viewing) { st.viewing.release(); st.viewing = null; } toEntrance(); }
        if (k === "token") makeMyToken();
        if (k === "dice") dicePanel();
        if (k === "view") mapView();
        if (k === "flat") setView("2d");
        if (k === "table") setView("table");
        if (k === "walk") setView("walk");
        if (k === "party") { const sc = curScene(), P = table.party(); if (sc) send("party", { sc: sc.id, together: !P.together }); }
        if (k === "keys") keyCard();
        if (k === "walls") toggleWalls();
        a.blur();
      });
      updateHud();
    }
    function updateHud() {
      drawInit();
      if (st.backToTable && !builder.on) { st.backToTable = false; if (st.inLevel && !st.flat && view() === "table") { table.start(); return; } }
      wallHeight();                                       // the tabletop view came or went: walls down or up
      if (!hud) return;
      const S = st.S, dm = !!(S && S.dm), sc = curScene(), wt = walkToken();
      hud.querySelector("[data-name]").textContent = st.slug ? campName() : st.online === false ? "Server off" : "Pick one";
      hud.querySelector('[data-a="dm"]').hidden = !dm || !st.inLevel;
      hud.querySelector('[data-a="build"]').hidden = !dm || !S || !sc || (!st.inLevel && !!st.sig);
      hud.querySelector('[data-a="build"]').classList.toggle("on", builder.on);
      hud.querySelector('[data-a="enter"]').hidden = st.inLevel || !st.sig;
      hud.querySelector('[data-a="leave"]').hidden = !st.inLevel;
      hud.querySelector('[data-a="view"]').hidden = !st.inLevel;
      hud.querySelector('[data-a="view"] span').textContent = st.table ? "Whole map" : "Map";
      hud.querySelector('[data-a="dice"]').hidden = !st.inLevel;
      const seg = hud.querySelector("[data-seg]");
      seg.hidden = !st.slug || !S || (!st.inLevel && !st.sig);
      seg.querySelector('[data-a="table"]').classList.toggle("on", !!st.table);
      seg.querySelector('[data-a="walk"]').classList.toggle("on", st.inLevel && !st.table);
      const P = table.party(), pb = hud.querySelector('[data-a="party"]');
      pb.hidden = !st.inLevel || !S || !P.toks.length || !P.canLead || (P.toks.length < 2 && P.together);
      pb.querySelector("span").textContent = P.together ? "Split up" : "Regroup";
      pb.classList.toggle("on", !P.together);
      hud.querySelector('[data-a="view"]').classList.toggle("on", !!st.viewing);
      const wb = hud.querySelector('[data-a="walls"]');
      wb.hidden = !st.inLevel || !st.table || builder.on;
      wb.classList.toggle("on", lowWalls());
      hud.querySelector('[data-a="token"]').hidden = !st.inLevel || !!myToken() || dm || !S;
      const tip = hud.querySelector("[data-tip]");
      const fogged = sc && sc.tiles && sc.tiles.includes("?");
      const sel = st.table && table.selection();
      tip.textContent = !st.inLevel ? (sc ? sc.name : status())
        : st.table ? (sel ? `Click a square: ${sel.kind === "party" ? (P.canLead ? "the party walks there" : `${P.leaderName} moves the party`) : `${sel.t.name} walks there`}`
          : dm ? "Click a token, then Move this" : "Make your token to move on the map")
        : wt ? (dm ? `Walking as ${wt.name}` : fogged ? "Walk to explore: you are your token" : "You are your token")
        : dm ? (sc && sc.fog ? "Shaded squares: the players haven't seen them yet" : "Click a token to run it") : "";
      tip.hidden = !tip.textContent;
    }
    // One set of keys for the 2D table and this dungeon: together/dnd/keys.js has the list and the "?" card.
    function keyCard() {
      const show = () => window.ACE_KEYS.toggle("3d", !!(st.S && st.S.dm));
      if (window.ACE_KEYS) return show();
      const s = document.createElement("script");
      s.src = "../together/dnd/keys.js?v=20261229dg";
      s.onload = show;
      document.head.appendChild(s);
    }
    function sheetPanel() {
      if (!st.slug) return;
      css();
      const p = kit.panel({ title: "Your character", wide: true,
        html: `<iframe class="dg-sheetframe" title="Character sheet" src="../sheet/?c=${encodeURIComponent(st.slug)}"></iframe>` });
      const onMsg = e => { if (e.origin === location.origin && e.data && e.data.type === "ace-sheet-close") { p.close(); window.focus(); } };
      addEventListener("message", onMsg);
      const frame = p.el.querySelector("iframe");
      const gone = new MutationObserver(() => { if (!frame.isConnected) { removeEventListener("message", onMsg); gone.disconnect(); } });
      gone.observe(document.body, { childList: true });
    }
    function onKey(e) {
      if (!st.here || st.flat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = document.activeElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (document.querySelector(".panel-wrap:not([hidden])")) return;
      if (e.key === "?") { e.preventDefault(); keyCard(); return; }
      const k = e.key.toLowerCase();
      if (builder.on && k === "v") { e.preventDefault(); mapView(); return; }   // building: V looks down from above
      if (k === "v" && st.slug && st.S) { e.preventDefault(); openFlat(); }       // 3D <-> 2D map (V on the 2D map comes back)
      if (k === "r" && st.inLevel && st.S) { e.preventDefault(); dicePanel(); }
      if (k === "c" && st.S) { e.preventDefault(); sheetPanel(); }       // (the Hangout's crouch isn't needed down here)
      if (k === "n" && st.S && st.S.init && (st.S.init.list || []).length) {
        e.preventDefault();
        if (!e.shiftKey) send("init_next", {});                          // the server only lets a player end their own turn
        else if (st.S.dm) send("init_prev", {});
      }
      if (k === "b" && st.S && st.S.dm && (st.inLevel || !st.sig)) { e.preventDefault(); builder.toggle(); }
      if (k === "h" && st.inLevel && st.table && !builder.on) { e.preventDefault(); toggleWalls(); }
    }

    // ---- Coming and going --------------------------------------------------------------------------------------------------
    kit.onEnter(async () => {
      st.here = true;
      st.inLevel = false;
      if (EXPORT) {                                   // the sample dungeon, seen as a player; no campaign, no server
        st.S = { dm: false, scenes: [SAMPLE_SCENE], active: SAMPLE_SCENE.id, log: [] };
        refresh();
        return;
      }
      st.autoFlat = store.get("ace-dg-view") === "2d";      // you left in 2D last time: back to 2D
      window.addEventListener("keydown", onKey);
      engine?.audio?.setStepVoice(stepVoice);
      makeHud();
      paintMini();
      const asked = st.askT = Date.now();
      kit.net.send("dg-ask", {});
      await loadCamps();
      paintMini();
      updateHud();
      setTimeout(() => {                              // nobody here said which campaign: pick the likeliest
        if (!st.here || st.askT !== asked) return;
        if (!st.slug) setCamp(defaultCamp(), false);
        else if (!st.socket) connect();
        paintMini();
        updateHud();
      }, 1200);
    });
    kit.onLeave(() => {
      st.here = false;
      st.inLevel = false;
      window.removeEventListener("keydown", onKey);
      engine?.audio?.setStepVoice(null);
      snd.stopAmbience(); st.ambOut = null;
      st.fight = false; st.turn = ""; st.popSeen = -1; st.flatFight = undefined;
      kit.music("delve");                                 // next time you come in it starts calm
      if (lantern) { lantern.intensity = 0; lanternOn = 0; }
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      closeFlat(true);
      table.destroy();
      builder.destroy();
      disconnect();
      if (hud) { hud.remove(); hud = null; }
      if (initEl) { initEl.remove(); initEl = null; }
    });

    const camQ = new THREE.Quaternion();
    kit.onFrame((dt, t) => {
      const r = R();                                  // in the hall the camera stays inside it; out in the level it roams
      const me0 = engine && engine.player;
      if (r && me0) r.bounds = me0.z < -HALL_D / 2 - 1 ? null : HALL_BOUNDS;
      for (const f of flames) f.scale.y = 1 + Math.sin(t * 0.7 + f.position.x) * 0.06;   // slow, no flicker
      archMat.opacity = 0.86 + Math.sin(t * 1.6) * 0.06;
      atmosphere(dt);
      if (!st.sig) return;
      const me = engine && engine.player;
      // walking out of the level's end (or into the hall) keeps the bar right
      if (me) {
        const inMap = me.z < -HALL_D / 2 - 1 || st.table;
        if (inMap !== st.inLevel) { st.inLevel = inMap; updateHud(); }
      }
      // flames sway and torch light breathes slowly (the person's rule: no blinking or flicker, only slow smooth fades)
      for (const fl of L.torches) if (fl) fl.scale.setScalar(1 + Math.sin(t * 0.8 + fl.id) * 0.05);
      if (L.water) L.water.opacity = 0.7 + Math.sin(t * 1.3) * 0.05;
      for (const d of L.doors.values()) {
        if (d.open !== d.want) {
          d.open += Math.sign(d.want - d.open) * Math.min(Math.abs(d.want - d.open), dt * 2.2);
          d.hinge.rotation.y = d.open * Math.PI * 0.55;
          setDoorBlock(d);
          if (d.open === d.want && !d.want) snd.doorShut(d.mx, d.mz);
        }
      }
      const cam = engine && engine.camera;
      if (cam) cam.getWorldQuaternion(camQ);
      // tokens walk (not slide) to where they are; anyone walking their token here stands in for its figure
      const walkers = new Set(kit.people().filter(p => p.z < -HALL_D / 2 - 1).map(p => p.id));
      const wt = st.inLevel ? walkToken() : null;
      for (const m of L.tokens.values()) {
        while (m.way && m.way.length && Math.hypot(m.way[0][0] - m.g.position.x, m.way[0][1] - m.g.position.z) < 0.05) m.way.shift();
        const to = m.way && m.way.length ? m.way[0] : [m.x, m.z];
        const dx = to[0] - m.g.position.x, dz = to[1] - m.g.position.z, dist = Math.hypot(dx, dz);
        const sp = Math.min(dist, dt * (dist > CELL * 4 ? 14 : 4.6));
        if (dist > 0.01) {
          m.g.position.x += dx / dist * sp; m.g.position.z += dz / dist * sp;
          const want = Math.atan2(dx, dz);
          let d = want - m.fig.group.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
          if (!m.down) m.fig.group.rotation.y += d * Math.min(1, dt * 10);
        }
        m.fig.setMoving(dist > 0.05 ? 1 : 0, dt);
        const owner = m.t ? ownerOf(m.t) : "";
        const stoodIn = !st.table && ((wt && wt.id === m.t.id) || (owner && walkers.has(owner) && owner !== kit.live.playerId()));
        if (m.tag) {
          // leaning over the table, tags keep about the same size on screen as you zoom (they used to be fixed at 1.8x:
          // zoomed in they covered the minis, zoomed out they were unreadable specks)
          const zk = st.table ? Math.max(1, Math.min(3.4, table.dist / 10.5)) : 1;
          const k = Math.round(zk / m.g.scale.x * 20) / 20; if (m.tag.userData.k !== k) { m.tag.userData.k = k; m.tag.scale.copy(m.tag.userData.base).multiplyScalar(k); }
          // walking, a name tag right in front of the camera filled half the screen: tags fade out as you get close
          // (from 5 m down to 2.5 m) and are back as soon as you step away. Leaning over the table they always show.
          let op = 1;
          if (!st.table && cam) {
            const d = Math.hypot(cam.position.x - m.g.position.x, cam.position.z - m.g.position.z);
            op = Math.max(0, Math.min(1, (d - 2.5) / 2.5));
          }
          if (m.tag.material.opacity !== op) m.tag.material.opacity = op;
        }
        m.g.visible = !stoodIn;
        if (m.turn) m.ring.material.opacity = 0.7 + Math.sin(t * 1.6) * 0.2;
      }
      if (cam) for (const l of L.labels.values()) {
        l.mesh.quaternion.copy(camQ);                   // (a Map since #126)
        // walking, labels far across the map (a dozen over the walls at once) fade out; close by and from above they show
        let op = 1;
        if (!st.table) {
          const d = Math.hypot(cam.position.x - l.mesh.position.x, cam.position.z - l.mesh.position.z);
          op = Math.max(0, Math.min(1, (34 - d) / 14));
        }
        if (l.mesh.material.opacity !== op) { l.mesh.material.opacity = op; l.mesh.material.transparent = true; l.mesh.visible = op > 0.01; }
      }
      if (partyBase && partyBase.visible) {                // the party's base slides along under them
        const [bx, bz] = partyBase.userData.to, k = Math.min(1, dt * 6);
        let near = null;
        for (const m of L.tokens.values()) if (m.tag && m.tag.visible && m.g.scale.x < 1) near = m;
        if (near) partyBase.position.set(near.g.position.x - (near.x - bx), 0.06, near.g.position.z - (near.z - bz));
        else partyBase.position.set(partyBase.position.x + (bx - partyBase.position.x) * k, 0.06, partyBase.position.z + (bz - partyBase.position.z) * k);
      }
      table.frame(dt);
      // Building from the 2.5D view: building is done standing in the level, so step in. (Before, the table switched off
      // with your avatar still parked in the entrance hall, which counted as leaving the level and stopped building at
      // once: B did nothing in 2.5D.) When you stop building you're back at the table.
      if (builder.on && table.on) { table.stop(); arrive(); st.backToTable = true; }
      dice.step(dt);
      builder.frame();
      const now = performance.now();
      walkStep(now);
      if (now - st.followT > 500) { st.followT = now; followToken(now); }
    });
    paintMini();

    // ---- Styles for the bar (once) -------------------------------------------------------------------------------------------
    function css() {
      if (document.getElementById("dg-css")) return;
      const s = document.createElement("style");
      s.id = "dg-css";
      s.textContent = `
/* The bar sits a little left of centre and never reaches the Hangout's emote and chat buttons (bottom right, ~120 px):
   it used to run under them in the level, so there was no way to open chat mid-session. Too many buttons wrap to a
   second row instead. */
.dg-hud{position:fixed;left:calc(50% - 66px);bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;
  flex-wrap:wrap;justify-content:center;
  padding:7px;border-radius:16px;background:rgba(12,11,10,.86);border:1px solid rgba(200,137,44,.45);box-shadow:0 10px 30px rgba(0,0,0,.45);
  backdrop-filter:blur(8px);color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;width:max-content;max-width:calc(100vw - 140px);box-sizing:border-box}
.dg-hud button{font:inherit;color:inherit;cursor:pointer}
.dg-hud [hidden]{display:none}
.dg-camp{display:flex;flex-direction:column;align-items:flex-start;line-height:1.05;padding:5px 12px;border-radius:11px;border:1px solid rgba(200,137,44,.35);background:rgba(255,255,255,.04);max-width:200px}
.dg-camp small{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#c8892c}
.dg-camp b{font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:176px}
.dg-btn{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;height:40px;padding:0 13px;border-radius:11px;border:1px solid rgba(200,137,44,.35);background:rgba(255,255,255,.05);font-size:16px;letter-spacing:.03em}
.dg-btn[data-a="enter"]{background:linear-gradient(#d99a43,#a8661f);color:#1d1006;border-color:#f0b463}
.dg-btn.on{background:rgba(200,137,44,.3)}
.dg-btn span{max-width:180px;overflow:hidden;text-overflow:ellipsis}
.dg-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.dg-btn kbd{font:700 11px system-ui;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.25);color:inherit;box-shadow:none;opacity:.8}
.dg-camp:hover,.dg-btn:hover{border-color:#f0b463}
.dg-tip{margin:0;padding:0 8px 0 4px;font-size:15px;color:#e0b97a;white-space:nowrap;min-width:0;max-width:340px;overflow:hidden;text-overflow:ellipsis}
/* the hint sits just above the bar, so the bar itself stays one row of buttons */
body:has(#usePrompt:not([hidden])) .dg-hud .dg-tip{display:none}   /* the Hangout's "E: open the door" prompt sits there */
.dg-hud .dg-tip{position:absolute;left:50%;bottom:calc(100% + 6px);transform:translateX(-50%);max-width:none;padding:3px 12px;border-radius:9px;
  background:rgba(12,11,10,.78);pointer-events:none;font-size:14px}
@media (max-width:1500px){.dg-btn kbd{display:none}.dg-btn{padding:0 11px}}
.dg-hud>button,.dg-seg{flex-shrink:0}
.dg-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto}
.dg-list li{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}
.dg-list li.on{border-color:#c8892c}
.dg-list li div{flex:1;display:flex;flex-direction:column;min-width:0}
.dg-list small{opacity:.7}
body.touch .dg-hud{bottom:auto;top:58px;left:50%;max-width:calc(100vw - 20px);flex-wrap:wrap;justify-content:center;gap:5px;padding:5px}
body.touch .dg-btn kbd,body.touch .dg-btn span,body.touch .dg-tip{display:none}
body.touch .dg-btn{width:40px;padding:0;justify-content:center}
@media (max-width:860px){.dg-btn kbd,.dg-tip{display:none}.dg-hud{flex-wrap:wrap;justify-content:center}}
.dg-init{position:fixed;left:50%;top:62px;transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:14px;
  background:rgba(12,11,10,.86);border:1px solid rgba(200,137,44,.45);color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;max-width:calc(100vw - 20px);box-sizing:border-box}
.dg-init[hidden]{display:none}
.dg-init button{font:inherit;color:inherit;cursor:pointer}
.dg-round{white-space:nowrap;color:#c8892c;letter-spacing:.06em;text-transform:uppercase;font-size:12px}
.dg-chips{display:flex;gap:5px;overflow-x:auto;max-width:56vw;scrollbar-width:none}
.dg-chip{display:flex;align-items:center;gap:6px;white-space:nowrap;padding:4px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05)}
.dg-chip b{color:#ffd36b}
.dg-chip.pc span{color:#a5d8ff}
.dg-chip.hid{opacity:.55}
.dg-chip.cur{background:rgba(255,212,59,.22);border-color:#ffd43b;box-shadow:0 0 12px rgba(255,212,59,.35)}
.dg-ibtn{white-space:nowrap;height:32px;padding:0 12px;border-radius:9px;border:1px solid rgba(200,137,44,.4);background:rgba(255,255,255,.05)}
.dg-ibtn.primary{background:linear-gradient(#d99a43,#a8661f);color:#1d1006;border-color:#f0b463}
.dg-dice{display:flex;flex-direction:column;gap:10px}
.dg-dgrid{display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.dg-row{display:flex;flex-direction:column;gap:4px;font-size:14px}
.dg-row input[data-expr],.dg-row input[data-label]{font:600 18px Rajdhani,system-ui,sans-serif;padding:8px 10px;border-radius:9px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:inherit}
.dg-modes{flex-direction:row;gap:14px;flex-wrap:wrap}
.dg-check{flex-direction:row;align-items:center;gap:8px}
.dg-hp{flex-direction:row;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.dg-acts{display:flex;gap:8px;flex-wrap:wrap}
.dg-acts.dg-col{flex-direction:column;align-items:stretch}
.dg-flat{position:fixed;inset:0;z-index:80;background:#0b0a09}
.dg-flat [hidden]{display:none!important}
.dg-flat iframe{width:100%;height:100%;border:0;display:block}
.dg-sheetframe{width:min(900px,86vw);height:76vh;border:0;display:block;border-radius:10px;background:#0b0a09}
.dg-fighttag{position:fixed;left:50%;transform:translateX(-50%);top:max(10px,env(safe-area-inset-top));z-index:81;margin:0;padding:6px 14px;border-radius:999px;background:rgba(150,30,25,.92);color:#ffe9d6;font:600 13px/1.3 system-ui,sans-serif;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.4)}
.dg-check{display:flex;gap:8px;align-items:center;font-size:14px;cursor:pointer;margin-top:4px}
.dg-back3d{position:fixed;right:14px;bottom:max(14px,env(safe-area-inset-bottom));z-index:81;background:linear-gradient(#d99a43,#a8661f)!important;color:#1d1006!important;border-color:#f0b463!important;
  box-shadow:0 8px 24px rgba(0,0,0,.5);font:600 16px Rajdhani,system-ui,sans-serif;cursor:pointer}
body.touch .dg-init{top:104px}
.dg-seg{display:inline-flex;gap:0;border-radius:12px;overflow:hidden;border:1px solid rgba(200,137,44,.45)}
.dg-seg[hidden]{display:none}
.dg-seg .dg-btn{border:0;border-radius:0;background:rgba(255,255,255,.03)}
.dg-seg .dg-btn+.dg-btn{border-left:1px solid rgba(200,137,44,.3)}
.dg-seg .dg-btn.on{background:linear-gradient(#d99a43,#a8661f);color:#1d1006}
body.dg-table #focusExit{display:none!important}
body.dg-table #joyZone,body.dg-table #jumpBtn{display:none!important}
.dg-dist{position:fixed;z-index:40;pointer-events:none;padding:3px 9px;border-radius:8px;background:rgba(12,11,10,.88);border:1px solid #ffd43b;color:#fff4d6;
  font:700 15px Rajdhani,system-ui,sans-serif;white-space:nowrap}
.dg-dist.over{border-color:#ff922b;color:#ffc078}
.dg-dist[hidden]{display:none}`;
      document.head.appendChild(s);
    }
    void archSign;
  },
};

// ---- Props as little 3D models (one map square is 2 m across) -------------------------------------------------------------
// [footprint in squares, height you can climb onto] for props you can't walk through
const SOLID_PROPS = {
  table: [0.8, 0.9], barrel: [0.5, 1.1], crate: [0.6, 0.9], chest: [0.6, 0.7], bed: [0.8, 0.7], shelf: [0.8, 2.4],
  pillar: [0.5, 9], statue: [0.5, 9], altar: [0.7, 1.1], well: [0.7, 1.0], tree: [0.25, 9], rock: [0.6, 0.9],
};
function propModel(THREE, kit, k, pr) {
  // Chunky toy-like props (hangout/STYLE.md): rounded blocks and smooth turned shapes, merged into one mesh per colour.
  const g = new THREE.Group();
  const C = 2;                                                    // CELL
  const PK = kit.pk;
  const bins = new Map();
  const put = (geo, color, x, y, z, rx = 0, ry = 0, rz = 0, opts) => {
    const key = color + JSON.stringify(opts || {});
    if (!bins.has(key)) bins.set(key, { color, opts, parts: [] });
    bins.get(key).parts.push([geo, PK.T(x, y, z, rx, ry, rz)]);
  };
  const B = (w, h, d, r = Math.min(0.05, Math.min(w, h, d) * 0.2)) => PK.rbox(w, h, d, r);
  const Cy = (r, h, s = 16, rt = r) => new THREE.CylinderGeometry(rt, r, h, s);
  const Ball = (r, s = 12) => new THREE.SphereGeometry(r, s, Math.max(6, s >> 1));
  const Lathe = (pts, s = 18) => PK.lathe(pts, s);
  const wood = "#8a5d36", dark = "#54382a", stone = "#9a9386", iron = "#4a4a50";
  let flame = null;
  switch (k) {
    case "table":
      put(B(C * 0.86, 0.12, C * 0.56, 0.04), wood, 0, 0.84, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(B(0.12, 0.8, 0.12, 0.03), dark, sx * C * 0.36, 0.4, sz * C * 0.22);
      break;
    case "chair":
      put(B(0.54, 0.1, 0.54, 0.03), wood, 0, 0.47, 0);
      put(B(0.54, 0.62, 0.1, 0.03), wood, 0, 0.82, -0.22);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(B(0.09, 0.46, 0.09, 0.02), dark, sx * 0.2, 0.23, sz * 0.2);
      break;
    case "barrel":
      put(Lathe([[0, 0], [0.38, 0], [0.43, 0.3], [0.45, 0.55], [0.43, 0.8], [0.38, 1.1], [0, 1.1]]), wood, 0, 0, 0);
      for (const y of [0.18, 0.92]) put(Cy(0.44, 0.07, 18), iron, 0, y, 0, 0, 0, 0, { metalness: 0.4, roughness: 0.5 });
      break;
    case "crate":
      put(B(1.1, 0.9, 1.1, 0.05), "#a87e4e", 0, 0.45, 0);
      put(B(1.14, 0.14, 0.14, 0.03), dark, 0, 0.45, 0.5); put(B(0.14, 0.14, 1.14, 0.03), dark, 0.5, 0.45, 0);
      put(B(1.14, 0.14, 0.14, 0.03), dark, 0, 0.45, -0.5); put(B(0.14, 0.14, 1.14, 0.03), dark, -0.5, 0.45, 0);
      break;
    case "chest":
      put(B(1.0, 0.52, 0.66, 0.04), "#8a5228", 0, 0.26, 0);
      put(new THREE.CylinderGeometry(0.33, 0.33, 1.0, 16, 1, false, 0, Math.PI), "#76461f", 0, 0.52, 0, 0, 0, Math.PI / 2);
      for (const sx of [-0.36, 0.36]) put(B(0.1, 0.54, 0.7, 0.02), iron, sx, 0.27, 0, 0, 0, 0, { metalness: 0.4, roughness: 0.5 });
      put(B(0.16, 0.2, 0.08, 0.02), "#d1a446", 0, 0.5, 0.35, 0, 0, 0, { metalness: 0.5, roughness: 0.4 });
      break;
    case "bed":
      put(B(1.24, 0.42, 1.94, 0.05), wood, 0, 0.21, 0);
      put(B(1.12, 0.18, 1.82, 0.07), "#e2d8c2", 0, 0.5, 0);
      put(B(0.8, 0.16, 0.38, 0.07), "#f4eee0", 0, 0.66, -0.66);
      put(B(1.16, 0.14, 1.14, 0.06), "#9a3434", 0, 0.62, 0.33);
      put(B(1.24, 0.8, 0.12, 0.04), dark, 0, 0.4, -0.94);
      break;
    case "shelf": {
      // an open bookcase: back, sides, top and four shelves, with books standing on them
      put(B(1.64, 2.3, 0.08, 0.02), dark, 0, 1.15, -0.81);
      for (const sx of [-1, 1]) put(B(0.09, 2.3, 0.5, 0.03), dark, sx * 0.775, 1.15, -0.6);
      put(B(1.7, 0.1, 0.54, 0.03), dark, 0, 2.3, -0.6);
      const cols = ["#8a3434", "#34598a", "#3a7a48", "#9a7a34", "#6a3a7a"];
      for (let r = 0; r < 4; r++) {
        put(B(1.5, 0.06, 0.46, 0.015), wood, 0, 0.1 + r * 0.52, -0.6);
        for (let i = 0; i < 6; i++) {
          const bh = 0.32 + ((i * 7 + r) % 3) * 0.04;
          put(B(0.17, bh, 0.3, 0.02), cols[(i + r * 2) % 5], -0.6 + i * 0.24, 0.13 + r * 0.52 + bh / 2, -0.62);
        }
      }
      break;
    }
    case "pillar":
      put(B(0.95, 0.3, 0.95, 0.06), stone, 0, 0.15, 0);
      put(Cy(0.34, 3.2, 18), stone, 0, 1.9, 0);
      put(B(0.95, 0.3, 0.95, 0.06), stone, 0, 3.55, 0);
      break;
    case "statue":
      put(B(0.95, 0.6, 0.95, 0.06), stone, 0, 0.3, 0);
      put(Lathe([[0, 0], [0.32, 0], [0.26, 0.5], [0.22, 1.0], [0.3, 1.2], [0, 1.3]]), "#b4ad9f", 0, 0.6, 0);
      put(Ball(0.22), "#b4ad9f", 0, 2.1, 0);
      break;
    case "stairs":
      for (let i = 0; i < 5; i++) put(B(C * 0.9, 0.16 * (i + 1), C * 0.18, 0.03), stone, 0, 0.08 * (i + 1), -C * 0.36 + i * C * 0.18);
      break;
    case "torch":
      put(Cy(0.06, 1.6, 10), dark, 0, 0.8, 0);
      put(Lathe([[0.05, 0], [0.13, 0.08], [0.14, 0.2], [0.1, 0.2], [0.05, 0.06]], 12), iron, 0, 1.6, 0, 0, 0, 0, { metalness: 0.4, roughness: 0.5 });
      flame = new THREE.Mesh(Lathe([[0, 0], [0.11, 0.08], [0.09, 0.22], [0, 0.42]], 10), kit.glow("#ffb347", 2.2));
      flame.position.set(0, 1.74, 0);
      break;
    case "campfire":
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; put(B(0.3, 0.2, 0.26, 0.08), "#7a756c", Math.cos(a) * 0.5, 0.1, Math.sin(a) * 0.5, 0, -a, 0); }
      for (let i = 0; i < 3; i++) put(Cy(0.08, 0.85, 8), dark, 0, 0.14, 0, Math.PI / 2, 0, i * Math.PI / 3);
      flame = new THREE.Mesh(Lathe([[0, 0], [0.26, 0.1], [0.2, 0.4], [0, 0.8]], 10), kit.glow("#ff9a3c", 2.4));
      flame.position.set(0, 0.1, 0);
      break;
    case "altar":
      put(B(1.5, 1.0, 0.9, 0.06), "#bdb6a8", 0, 0.5, 0);
      put(B(1.66, 0.12, 1.02, 0.04), "#dcd5c6", 0, 1.06, 0);
      for (const s of [-1, 1]) put(Cy(0.06, 0.26, 10), "#f2e9d2", s * 0.5, 1.25, 0);
      for (const s of [-1, 1]) put(Lathe([[0, 0], [0.03, 0.02], [0.025, 0.08], [0, 0.11]], 8), "#ffd27a", s * 0.5, 1.38, 0, 0, 0, 0, { emissive: "#ffb347", emissiveIntensity: 0.9 });
      break;
    case "well":
      put(Cy(0.72, 0.9, 20), stone, 0, 0.45, 0);
      put(Cy(0.78, 0.12, 20), "#857e72", 0, 0.9, 0);
      put(Cy(0.56, 0.02, 20), "#1a2f40", 0, 0.9, 0);
      for (const s of [-1, 1]) put(B(0.12, 1.5, 0.12, 0.03), dark, s * 0.62, 1.65, 0);
      put(Cy(0.06, 1.3, 8), dark, 0, 1.9, 0, 0, 0, Math.PI / 2);
      put(new THREE.ConeGeometry(1.05, 0.6, 4), "#7a3e26", 0, 2.7, 0, 0, Math.PI / 4, 0);
      break;
    case "tree":
      put(Cy(0.2, 2.0, 10, 0.15), "#6a4528", 0, 1.0, 0);
      put(new THREE.IcosahedronGeometry(1.1, 1), "#4a7d36", 0, 2.6, 0);
      put(new THREE.IcosahedronGeometry(0.8, 1), "#5a9140", 0.3, 3.3, 0.2);
      break;
    case "bush":
      put(new THREE.IcosahedronGeometry(0.55, 1), "#4f8a3a", 0, 0.45, 0);
      put(new THREE.IcosahedronGeometry(0.4, 1), "#62a046", 0.35, 0.35, 0.2);
      break;
    case "rock":
      put(B(1.3, 0.7, 1.0, 0.22), "#8a8478", 0, 0.35, 0, 0, 0.4, 0);
      put(B(0.6, 0.45, 0.6, 0.15), "#7d776d", 0.45, 0.22, 0.35, 0, 1.1, 0);
      break;
    case "rubble":
      for (let i = 0; i < 6; i++) { const s = 0.22 + (i % 3) * 0.1; put(B(s, s * 0.7, s, s * 0.25), "#857f74", Math.cos(i * 2.1) * 0.5, s * 0.35, Math.sin(i * 1.7) * 0.5, 0, i, 0); }
      break;
    case "rug":
      put(B(C * 0.9, 0.03, C * 0.65, 0.012), "#8a3434", 0, 0.015, 0);
      put(B(C * 0.75, 0.03, C * 0.5, 0.012), "#c2903e", 0, 0.025, 0);
      break;
    case "web": {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.9, 8), new THREE.MeshBasicMaterial({ color: "#e9e9ef", transparent: true, opacity: 0.35, side: THREE.DoubleSide, wireframe: true }));
      m.position.set(0, 1.4, 0); m.rotation.y = Math.PI / 4;
      g.add(m);
      break;
    }
    case "trap":
      put(B(C * 0.7, 0.04, C * 0.7, 0.015), "#6a2424", 0, 0.02, 0);
      for (let i = 0; i < 5; i++) put(new THREE.ConeGeometry(0.07, 0.26, 8), "#c0c0c8", -0.4 + i * 0.2, 0.15, 0, 0, 0, 0, { metalness: 0.4, roughness: 0.45 });
      break;
    case "lever":
      put(B(0.42, 0.5, 0.32, 0.05), "#6a655e", 0, 0.25, 0);
      put(Cy(0.045, 0.8, 8), iron, 0, 0.75, 0, 0, 0, pr && pr.off ? -0.5 : 0.5);
      put(Ball(0.08), "#b83a2a", (pr && pr.off ? 0.19 : -0.19), 1.08, 0);
      break;
    case "plate":
      put(B(C * 0.7, 0.06, C * 0.7, 0.02), "#77726a", 0, 0.03, 0);
      break;
    default:
      put(B(0.5, 0.5, 0.5), "#888", 0, 0.25, 0);
  }
  for (const { color, opts, parts } of bins.values()) g.add(new THREE.Mesh(PK.merge(parts), kit.mat(color, { flat: false, roughness: 0.8, ...opts })));
  if (flame) { g.add(flame); g.userData.flame = flame; }
  return g;
}

// ---- Textures (made here, no downloads) -----------------------------------------------------------------------------------
function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
// Clean, chunky surfaces (STYLE.md): a few big blocks per face in close shades, soft mortar, a light speckle.
function speckle(g, size, n, a) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${a * (0.4 + rnd() * 0.6)})`; const r = 1 + rnd() * 3; g.fillRect(rnd() * size, rnd() * size, r, r); }
}
function bricks(THREE, a, b) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = b; g.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 4; r++) for (let i = -1; i < 3; i++) {             // four courses of big blocks
    const x = i * 128 + (r % 2) * 64, y = r * 64;
    const col = new THREE.Color(a).offsetHSL(0, 0, (hash(i + 3, r) - 0.5) * 0.06);
    g.fillStyle = "#" + col.getHexString();
    g.beginPath(); g.roundRect(x + 3, y + 3, 122, 58, 8); g.fill();
  }
  speckle(g, 256, 600, 0.05);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function flags(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#4a443b"; g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const col = new THREE.Color("#8a8274").offsetHSL(0, 0, (hash(x, y) - 0.5) * 0.06);
    g.fillStyle = "#" + col.getHexString();
    g.beginPath(); g.roundRect(x * 128 + 4, y * 128 + 4, 120, 120, 14); g.fill();
  }
  speckle(g, 512, 1200, 0.05);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 3);
  t.anisotropy = 4;
  return t;
}
let mistCache = null;
function mistTex(THREE) {
  if (mistCache) return mistCache;
  const c = document.createElement("canvas");
  c.width = 64; c.height = 256;
  const g = c.getContext("2d");
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "rgba(10,10,16,0)");
  gr.addColorStop(0.35, "rgba(14,14,22,.55)");
  gr.addColorStop(1, "rgba(18,18,28,.85)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 256);
  mistCache = new THREE.CanvasTexture(c);
  return mistCache;
}
