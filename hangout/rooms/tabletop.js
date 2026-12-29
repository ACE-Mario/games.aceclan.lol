// The Tabletop room: ACE Tabletop (games.aceclan.lol/dnd) on a big 3D table, with everyone's avatars sat round it.
//
// How it works: the room opens the real tabletop page in a hidden frame (dnd/?c=<campaign>&embed=1&table=3d). That
// page joins the campaign with your own player id, exactly like opening it on the website, so the DM is still the DM
// and players only get what the server lets them see (fog, hidden tokens). In "table view" the page shows just the map,
// and this room copies its canvas onto the table top whenever it repaints. Tokens also stand up off the map as little
// paper minis. Play (P, the button, or clicking the table) shows the same page full screen to play on; Back (or Esc)
// puts it back on the table. Dice are rolled on the games server (fair for everyone) and tumble onto the table from
// whoever rolled them, for everyone who's allowed to see that roll.
//
// Which campaign is on the table is shared by everyone in the room: when you walk in you ask the others (kit.net), and
// anyone can change it from the campaign button.
//
// Dec 29 pass: sitting down now drops the camera into a "seat view" (over your own chair, looking at the table, so your
// own head is no longer in the way); V swaps it for the top-down table view and back. While you're in either view, rolls
// show as cards in the corner of the screen (the 3D banners sat under the Step back button there). Place cards name the
// hero you play as well as you ("Mario · Thorin"), and when the DM has initiative running a brass turn marker slides
// along the rim to whoever's turn it is (the DM's seat for monsters). It only shows what the Tabletop already knows: no
// new rules. The room also has its own quiet tavern tune with the fire crackling (audio.js "tavern").

const W = 22, D = 18, H = 6.2;
const TW = 4.6, TD = 3.4, TH = 0.78;          // table top (x by z) and height
const MW = 4.0, MD = 3.0;                     // the map on it (4:3, like its canvas)
const TOP = TH + 0.012;                       // the map's surface
const WOOD = "#4a2c18", WOOD_DARK = "#2b180c", GOLD = "#c89b3c";
const SEATS = [
  { dm: true, x: 0, z: -2.3, f: 0 },
  { x: -1.65, z: -2.25, f: 0 }, { x: 1.65, z: -2.25, f: 0 },
  { x: -1.45, z: 2.25, f: Math.PI }, { x: 0, z: 2.25, f: Math.PI }, { x: 1.45, z: 2.25, f: Math.PI },
  { x: -2.85, z: 0, f: Math.PI / 2 }, { x: 2.85, z: 0, f: -Math.PI / 2 },
];
const DICE = [4, 6, 8, 10, 12, 20, 100];
// The map export (tools/hangout_map_export.mjs, ?export=1) copies this room into Roblox and Minecraft, where nothing
// keeps the table, the boards or the place cards up to date and the web controls (P, V, Esc) don't exist. So when
// exporting, the room shows things that stay true there: a hand-drawn map on the table, a notice instead of the
// live party board, and help that only talks about sitting down.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);

export default {
  id: "tabletop",
  name: "Tabletop",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile;
    const engine = window.hangout || null;
    const store = kit.live.store;
    const st = {
      here: false, slug: "", camps: [], frame: null, api: null, error: "", loading: false, playing: false,
      paints: -1, copyAt: 0, taintAt: 0, tainted: false, lastLog: -1, ready: false, people: [], mySeat: -1, viewing: null, askT: 0,
      minis: store.get("ace-tt3-minis") !== "0", attention: false, online: null,
      viewKind: "",                    // "seat" (over your chair) or "top" (straight down at the map) while st.viewing is set
      turnSeat: -1,                    // the seat the turn marker is in front of (-1: no initiative running)
    };

    // ---- The hall ----------------------------------------------------------------------------------------------
    // Dec 23 restyle (hangout/STYLE.md, the Senseless look): chunky rounded furniture merged into a few meshes, matte
    // colours in big fields, plain walls and big simple flagstones, and lamps whose light is baked onto the room.
    // S collects every still part that isn't turned (timber frame, shelves, fireplace, sideboard...) into ONE model:
    // one mesh per colour for the whole hall.
    const S = [];
    const part = (q) => { S.push(q); return q; };
    const lamp = p => kit.lamp(p);
    kit.sky("#0c0806", [16, 40]);
    kit.music("tavern");                       // a slow lute-like tune and the fire crackling (hangout/audio.js)
    kit.room({ w: W, d: D, h: H,
      floorMaterial: new THREE.MeshStandardMaterial({ map: flagstones(THREE), roughness: 0.88, metalness: 0 }),
      wall: "#6b5038", ceiling: "#2a1a10", trim: WOOD_DARK, beams: false });
    // timber frame: posts, a beam round the top and beams across the ceiling
    const DOOR_HALF = 1.55;                    // the door frame on the south wall is 3 m wide
    for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
      if (!(s > 0 && i === 0)) part({ x: i * 4.4, z: s * (D / 2 - 0.13), w: 0.4, d: 0.26, h: H, r: 0.04, color: WOOD_DARK });
      if (Math.abs(i) < 2) part({ x: s * (W / 2 - 0.13), z: i * 4.2, w: 0.26, d: 0.4, h: H, r: 0.04, color: WOOD_DARK });
    }
    for (const s of [-1, 1]) {
      part({ x: 0, z: s * (D / 2 - 0.11), y: H - 0.52, w: W, d: 0.22, h: 0.32, r: 0.04, color: WOOD_DARK });
      part({ x: s * (W / 2 - 0.11), z: 0, y: H - 0.52, w: 0.22, d: D, h: 0.32, r: 0.04, color: WOOD_DARK });
    }
    for (let i = -2; i <= 2; i++) part({ x: i * 4.4, z: 0, y: H - 0.44, w: 0.34, d: D - 0.1, h: 0.4, r: 0.05, color: BEAM });
    // wainscot: a chunky panelled skirt with a capping rail
    const southW = W / 2 - DOOR_HALF;
    for (const [x, z, w, d] of [[0, -D / 2 + 0.06, W, 0.12], [-(DOOR_HALF + southW / 2), D / 2 - 0.06, southW, 0.12], [DOOR_HALF + southW / 2, D / 2 - 0.06, southW, 0.12],
      [-W / 2 + 0.06, 0, 0.12, D], [W / 2 - 0.06, 0, 0.12, D]]) {
      part({ x, z, w, d, h: 1.05, r: 0.03, color: PANEL });
      part({ x, z, w: w === 0.12 ? 0.2 : w, d: d === 0.12 ? 0.2 : d, y: 1.03, h: 0.08, r: 0.03, color: RAIL });
    }

    // ---- Light: warm and low, candles over the table and a fire (baked: STYLE.md) ----------------------------------
    kit.light({ type: "hemi", color: "#ffd9a8", ground: "#2a160c", intensity: mobile ? 1.5 : 1.05 });
    kit.light({ type: "sun", color: "#ffe1b8", intensity: 0.5, x: 3, y: 14, z: 5, target: [0, 0, 0], shadow: true, shadowSize: 12 });
    lamp({ color: "#ffb860", intensity: 18, distance: 10, x: 0, y: 4.6, z: 0 });         // the chandelier
    lamp({ color: "#ff8a3c", intensity: 8, distance: 9, x: W / 2 - 1.4, y: 1.1, z: 0 });  // the fire

    // ---- Doors and arrival ---------------------------------------------------------------------------------------
    const hall = kit.engine.hasArea("hallway");
    kit.door({ to: hall ? "hallway" : "lounge", id: "tabletop.main", x: 0, z: D / 2, facing: Math.PI, color: GOLD });
    kit.spawn({ x: 0, z: D / 2 - 2.6, facing: Math.PI });
    // the room's name carved into a board over the middle post
    part({ x: 0, z: -D / 2 + 0.3, y: 4.45, w: 5.2, d: 0.14, h: 0.9, r: 0.05, color: WOOD_DARK });
    part({ x: 0, z: -D / 2 + 0.38, y: 4.5, w: 5.0, d: 0.04, h: 0.8, r: 0.015, color: "#5c3a1e" });
    kit.text({ text: "THE TABLETOP", w: 4.8, h: 0.7, x: 0, y: 4.9, z: -D / 2 + 0.41, size: 120, px: 1024, color: "#e8c27a", lit: true });

    // ---- The table -------------------------------------------------------------------------------------------------
    const RIM = TH + 0.05;                    // top of the raised rim
    const TOPC = "#6a4024", LEG = WOOD_DARK, BRASS = { metalness: 0.5, roughness: 0.45 };
    const table = [
      { y: TH - 0.1, w: TW, h: 0.1, d: TD, r: 0.04, color: TOPC },
      { y: TH - 0.22, w: TW - 0.34, h: 0.13, d: TD - 0.34, r: 0.03, color: LEG },
      // the raised rim round the map, with brass corners
      { x: 0, z: -(MD / 2 + 0.1), y: TH - 0.01, w: MW + 0.4, d: 0.2, h: 0.06, r: 0.02, color: TOPC },
      { x: 0, z: MD / 2 + 0.1, y: TH - 0.01, w: MW + 0.4, d: 0.2, h: 0.06, r: 0.02, color: TOPC },
      { x: -(MW / 2 + 0.1), z: 0, y: TH - 0.01, w: 0.2, d: MD, h: 0.06, r: 0.02, color: TOPC },
      { x: MW / 2 + 0.1, z: 0, y: TH - 0.01, w: 0.2, d: MD, h: 0.06, r: 0.02, color: TOPC },
    ];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const lx = sx * (TW / 2 - 0.32), lz = sz * (TD / 2 - 0.32);
      table.push({ shape: "lathe", x: lx, z: lz, sides: 14, color: LEG,
        points: [[0.15, 0], [0.16, 0.05], [0.12, 0.14], [0.08, 0.22], [0.09, 0.32], [0.07, 0.42], [0.075, TH - 0.24], [0.11, TH - 0.22], [0, TH - 0.21]] });
      table.push({ x: sx * (MW / 2 + 0.1), z: sz * (MD / 2 + 0.1), y: TH + 0.05, w: 0.14, d: 0.14, h: 0.03, r: 0.012, color: GOLD, matOpts: BRASS });
    }
    kit.model({ parts: table });
    kit.block({ x: 0, z: 0, w: TW, d: TD, h: TH });

    // the map: our own canvas, filled from the tabletop page's canvas
    const CW = mobile ? 1024 : 1280, CH = CW * 3 / 4;
    let mapCanvas = document.createElement("canvas");
    mapCanvas.width = CW; mapCanvas.height = CH;
    let mctx = mapCanvas.getContext("2d");
    const mapTex = new THREE.CanvasTexture(mapCanvas);
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.anisotropy = mobile ? 4 : 8;
    // Lit softly so it stays readable: the candle light right over the table and bloom (Medium and High) used to burn the
    // pale parchment of a map to white, so the map takes less of the light and glows a little on its own.
    const mapMesh = new THREE.Mesh(new THREE.PlaneGeometry(MW, MD), new THREE.MeshStandardMaterial({
      map: mapTex, color: "#9c9c9c", emissive: "#ffffff", emissiveMap: mapTex, emissiveIntensity: 0.22, roughness: 0.95 }));
    mapMesh.rotation.x = -Math.PI / 2;
    mapMesh.position.set(0, TOP, 0);
    mapMesh.receiveShadow = true;
    markLive(mapMesh);                         // a picture that changes: keep it out of the bake
    kit.add(mapMesh);

    // the DM's screen, on the DM's side of the table: three rounded panels, the art on the players' side
    const screen = new THREE.Group();
    const panelTex = dmScreenArt(THREE);
    const panelGeo = kit.pk.rbox(0.5, 0.32, 0.03, 0.012);
    const artGeo = new THREE.PlaneGeometry(0.46, 0.28);
    const artMat = new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.8, metalness: 0 });
    for (const i of [-1, 0, 1]) {
      const p = new THREE.Mesh(panelGeo, kit.mat("#5b1a1a", { flat: false, roughness: 0.8 }));
      p.position.set(i * 0.47, 0.16, i ? -0.068 : 0);
      p.rotation.y = i * 0.32;
      p.castShadow = !mobile;
      const art = new THREE.Mesh(artGeo, artMat);
      art.position.z = 0.017;
      p.add(art);
      screen.add(p);
    }
    screen.position.set(0, RIM, -TD / 2 + 0.15);      // on the rim; the art faces the players, the panels wrap round the DM
    kit.add(screen);

    // Candles: the wax and holders go into the hall's model, the flames are one instanced mesh that sways a little.
    const flames = [];
    const candle = (x, y, z, s = 0.16) => {
      part({ shape: "cyl", x, z, y, r: s * 0.2, h: s * 0.9, sides: 10, color: "#efe3c8" });
      part({ shape: "cyl", x, z, y, r: s * 0.36, h: s * 0.07, sides: 12, color: IRON, matOpts: { metalness: 0.3, roughness: 0.6 } });
      flames.push({ x, y: y + s * 0.9 + s * 0.15, z, s });
    };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) candle(sx * (MW / 2 + 0.1), RIM + 0.02, sz * (MD / 2 + 0.1), 0.16);
    // the chandelier: a chunky iron wheel on four chains under the middle beam (its underside is at H - 0.44)
    const CHY = 4.95;
    const chParts = [{ shape: "lathe", y: CHY - 0.06, sides: 40, color: IRON, matOpts: { metalness: 0.4, roughness: 0.55 },
      points: [[1.04, 0], [1.16, 0], [1.18, 0.04], [1.16, 0.08], [1.04, 0.08], [1.02, 0.04], [1.04, 0]] }];
    const hookY = H - 0.44;
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + Math.PI / 8;
      const fx = Math.cos(a) * 1.1, fz = Math.sin(a) * 1.1, len = Math.hypot(fx, hookY - CHY, fz);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-fx, hookY - CHY, -fz).normalize());
      const e = new THREE.Euler().setFromQuaternion(q);
      const cy = (CHY + hookY) / 2, ch = len;
      chParts.push({ shape: "cyl", x: fx / 2, z: fz / 2, y: cy - ch / 2, r: 0.016, h: ch, sides: 5, rx: e.x, ry: e.y, rz: e.z, color: IRON });
    }
    chParts.push({ shape: "ball", y: hookY - 0.04, r: 0.07, sides: 10, color: IRON });
    for (const q of chParts) part(q);
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; candle(Math.cos(a) * 1.1, CHY + 0.02, Math.sin(a) * 1.1, 0.12); }

    // ---- Chairs, the DM's throne and place cards ------------------------------------------------------------------
    const seatUses = [];
    const cards = [];
    SEATS.forEach((s, i) => {
      const chairMesh = chair(kit, s);
      const fx = Math.sin(s.f), fz = Math.cos(s.f);
      // a name card with the name on both sides: a little tent on the rim, or (the DM's) a plate along the top of the screen
      cards[i] = placeCard(s.dm ? "Dungeon Master" : EXPORT ? "Adventurer" : "Free seat", s.dm,
        s.dm ? { x: 0, y: RIM + 0.32, z: -TD / 2 + 0.15, ry: 0 } : { x: s.x + fx * 0.6, y: RIM, z: s.z + fz * 0.6, ry: s.f });
      const seatOpts = { x: s.x - fx * 0.15, z: s.z - fz * 0.15, r: 0.95, label: s.dm ? "Sit in the DM's chair" : "Sit at the table", onUse: () => useSeat(i) };
      seatUses[i] = kit.seat ? kit.seat({ ...seatOpts, x: s.x, z: s.z, h: 0.475, facing: s.f, useX: seatOpts.x, useZ: seatOpts.z, mesh: chairMesh }) : kit.use(seatOpts);
    });

    // The turn marker: a little brass stand with a pennant that sits on the rim in front of whoever's turn it is, when the DM
    // runs initiative on the Tabletop. It slides from seat to seat (onFrame) and hides when no fight is on. Matte brass and
    // a dark red pennant, no glow: it's a game piece, not a light.
    const marker = new THREE.Group();
    {
      const brass = kit.mat(GOLD, { flat: false, metalness: 0.5, roughness: 0.5 }), cloth = kit.mat("#7a1f2b", { flat: false, roughness: 0.85 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.025, 20), brass);
      base.position.y = 0.0125;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.26, 8), brass);
      pole.position.y = 0.14;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), brass);
      knob.position.y = 0.275;
      // the pennant: a flat triangle off the top of the pole, both sides drawn
      const flag = new THREE.BufferGeometry();
      flag.setAttribute("position", new THREE.Float32BufferAttribute([0, 0.26, 0, 0, 0.17, 0, 0.12, 0.215, 0], 3));
      flag.computeVertexNormals();
      const pennant = new THREE.Mesh(flag, cloth.clone());
      pennant.material.side = THREE.DoubleSide;
      for (const m of [base, pole, knob, pennant]) { m.castShadow = !mobile; marker.add(m); }
    }
    marker.visible = false;
    marker.userData.at = null;                     // where it's sliding to: { x, z, ry }
    markLive(marker);                              // it moves: keep it out of the light bake
    kit.add(marker);
    // where the marker stands for seat i: on the rim, beside that seat's place card (the DM's: beside the screen)
    function markerSpot(i) {
      const s = SEATS[i], fx = Math.sin(s.f), fz = Math.cos(s.f);
      if (s.dm) return { x: 0.95, z: -TD / 2 + 0.12, ry: s.f };
      return { x: s.x + fx * 0.6 + fz * 0.38, z: s.z + fz * 0.6 - fx * 0.38, ry: s.f };
    }

    function placeCard(text, dm, at) {
      const g = new THREE.Group();
      g.position.set(at.x, at.y, at.z);
      g.rotation.y = at.ry;
      const lean = dm ? 0 : 0.24, h = 0.11, faces = [];
      for (const side of [0, Math.PI]) {
        const t = kit.text({ text, w: 0.5, h, size: 44, px: 400, color: dm ? "#ffd479" : "#f1e2c4", bg: "rgba(25,14,6,.94)", radius: 10, fit: true });
        const holder = new THREE.Group();
        holder.rotation.y = side;
        t.mesh.position.set(0, Math.cos(lean) * h / 2, Math.sin(lean) * h / 2 + (dm ? 0.0015 : 0));
        t.mesh.rotation.set(-lean, 0, 0);
        holder.add(t.mesh);                        // (moves it out of the room's root into the card)
        g.add(holder);
        faces.push(t);
      }
      kit.add(g);
      return { text, set(v) { faces.forEach(f => f.set(v)); } };
    }

    // ---- The party board on the north wall ----------------------------------------------------------------------
    // (the wall posts are at x 0, ±4.4 and ±8.8: each board fits in a bay between two of them)
    const board = kit.canvas({ w: 3.7, h: 2.3, px: 1024, x: -6.6, y: 2.6, z: -D / 2 + 0.18, lit: false, draw: (c, w, h) => drawBoard(c, w, h) });
    part({ x: -6.6, z: -D / 2 + 0.1, y: 1.3, w: 3.95, h: 2.6, d: 0.14, r: 0.04, color: FRAME });
    const help = kit.canvas({ w: 3.4, h: 2.3, px: 800, x: 6.6, y: 2.6, z: -D / 2 + 0.18, draw: (c, w, h) => drawHelp(c, w, h) });
    part({ x: 6.6, z: -D / 2 + 0.1, y: 1.3, w: 3.65, h: 2.6, d: 0.14, r: 0.04, color: FRAME });
    void help;

    // ---- Fireplace (east) and bookshelves (west) ------------------------------------------------------------------
    fireplace(kit, part, W / 2, 0);
    const fire = fireMesh(kit, W / 2 - 0.47, 0);     // in the fireplace's opening
    bookshelves(kit, part, -W / 2 + 0.35, [-5.5, -2.6, 2.6, 5.5]);
    for (const z of [-6, 6]) banner(kit, part, W / 2 - 0.05, z, z < 0 ? "#7a1f2b" : "#1f3d7a");
    kit.rug({ x: 0, z: 0, w: 8.2, d: 6.8, color: "#4a1d1d" });
    kit.rug({ x: 0, z: 0, w: 7.8, d: 6.4, y: 0.01, color: "#6b2a24" });
    barrel(part, -9.9, D / 2 - 1.0); barrel(part, -9.0, D / 2 - 0.7);
    for (const [x, z] of [[-9.9, D / 2 - 1.0], [-9.0, D / 2 - 0.7]]) kit.block({ x, z, w: 0.84, d: 0.84, h: 1.0 });
    windows(kit, part);                             // two tall night windows either side of the name board
    sconces(part, candle, lamp);                    // iron candle sconces on the wall posts
    readingNook(kit, lamp);                         // armchairs, a lamp and a little table in front of the books
    hearth(kit, part);                              // armchairs by the fire
    drinks(kit, part);                              // a sideboard with tankards and a keg by the door
    armour(kit, part);                              // a suit of armour and a weapon rack in the other corner by the door
    // the DM's writing desk under the party board: E there picks the campaign on the table
    dmDesk(kit, part, candle, -6.6, -D / 2 + 0.75, () => pickCampaign());
    chest(kit, part, 6.6, -D / 2 + 0.6);
    kit.model({ parts: S });                         // every still part above, merged by colour

    // the flames: one instanced cone per candle (glowing, so never baked), swaying gently in onFrame
    const flameMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.09, 0.32, 7), kit.glow("#ffb347", 2.0), flames.length);
    const fM = new THREE.Matrix4(), fQ = new THREE.Quaternion(), fP = new THREE.Vector3(), fS = new THREE.Vector3();
    function setFlames(t) {
      flames.forEach((f, i) => {
        const k = 1 + Math.sin(t * 13 + i * 2.1) * 0.12 + Math.sin(t * 7.3 + i) * 0.08;
        fS.set(f.s, f.s * k, f.s); fP.set(f.x, f.y + 0.16 * f.s * (k - 1) * 0.5, f.z);
        flameMesh.setMatrixAt(i, fM.compose(fP, fQ, fS));
      });
      flameMesh.instanceMatrix.needsUpdate = true;
    }
    setFlames(0);
    flameMesh.computeBoundingSphere();
    markLive(flameMesh);
    kit.add(flameMesh);

    // ---- State -------------------------------------------------------------------------------------------------
    const minis = new Map();         // token id -> { g, card, key, x, z }
    const miniRoot = new THREE.Group();
    kit.add(miniRoot);
    const diceRoot = new THREE.Group();
    kit.add(diceRoot);
    let dice = [], banners = [];

    // ---- The tabletop page in a frame --------------------------------------------------------------------------
    function frameSize(full) {
      const f = st.frame;
      if (!f) return;
      const dpr = window.devicePixelRatio || 1;
      if (full) Object.assign(f.style, { left: "0", top: "0", width: "100vw", height: "100dvh", opacity: "1", pointerEvents: "auto", zIndex: "80" });
      else Object.assign(f.style, { left: "0", top: "0", width: Math.round(CW / dpr) + "px", height: Math.round(CH / dpr) + "px", opacity: "0", pointerEvents: "none", zIndex: "-1" });
    }
    function openFrame() {
      closeFrame();
      if (!st.slug) return;
      st.error = ""; st.loading = true; st.ready = false; st.tainted = false; st.lastLog = -1; st.paints = -1;
      const f = document.createElement("iframe");
      f.className = "tt3-frame";
      f.title = "ACE Tabletop";
      f.setAttribute("allow", "autoplay; clipboard-write");
      f.tabIndex = -1;
      f.src = `../together/dnd/?c=${encodeURIComponent(st.slug)}&embed=1&table=3d`;
      st.frame = f;
      frameSize(false);
      document.body.appendChild(f);
      paintPlaceholder();
      updateHud();
    }
    function closeFrame() {
      if (st.playing) stopPlay();
      if (st.frame) st.frame.remove();
      st.frame = null; st.api = null; st.ready = false;
      clearMinis();
    }
    function onMessage(e) {
      if (!st.frame || e.source !== st.frame.contentWindow) return;
      const m = e.data || {};
      if (m.type === "ace-table-ready") {
        try { st.api = st.frame.contentWindow.aceTable; } catch { st.api = null; }
        if (st.api) st.api.onState(onTableState);
      } else if (m.type === "ace-table-error") {
        st.error = m.error || "That campaign couldn't be opened.";
        st.loading = false; st.ready = false;
        if (st.playing) stopPlay();
        paintPlaceholder(); updateHud();
      } else if (m.type === "ace-table-back") stopPlay();
    }

    // Each update of the campaign: dice, the board, the HUD.
    function onTableState(s, old) {
      st.loading = false;
      st.ready = true;
      st.error = "";
      const ids = (s.log || []).map(e => e.id);
      const top = ids.length ? Math.max(...ids) : 0;
      if (st.lastLog < 0 || !old) st.lastLog = top;               // don't replay old rolls when you sit down
      else {
        for (const e of s.log) if (e.id > st.lastLog && e.kind === "roll" && e.roll) throwDice(e);
        st.lastLog = Math.max(st.lastLog, top);
      }
      board.redraw();
      updateHud();
    }

    // Play: the tabletop page full screen.
    function startPlay() {
      if (!st.api || !st.frame) { kit.toast(st.slug ? "The table is still setting up…" : "Pick a campaign for the table first."); return; }
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      st.playing = true;
      frameSize(true);
      document.body.classList.add("tt3-playing");
      engine?.pause(true);
      requestAnimationFrame(() => { try { st.api.setTable(false); st.frame.focus(); st.frame.contentWindow.focus(); } catch { /* gone */ } });
      updateHud();
    }
    function stopPlay() {
      if (!st.playing) return;
      st.playing = false;
      frameSize(false);
      document.body.classList.remove("tt3-playing");
      engine?.pause(false);
      requestAnimationFrame(() => { try { st.api && st.api.setTable(true); } catch { /* gone */ } st.paints = -1; });
      try { st.frame && st.frame.blur(); } catch { /* gone */ }
      window.focus();
      updateHud();
    }

    // Two camera views of the table (both are kit.focus, so Esc or "Step back" returns to walking about):
    //  - table view (V): the camera straight above the table, map the right way up;
    //  - seat view: when you sit down, the camera goes just over your own chair and looks at the middle of the table, the
    //    way you'd see it sat there. Before, the normal follow camera sat behind your head, which hid half the map.
    // V swaps between them while you're sitting; standing, V turns table view on and off.
    const endView = () => { st.viewing = null; st.viewKind = ""; updateHud(); };
    function tableView() {
      if (st.viewing && st.viewKind === "top") {          // back from the top: to your seat's view if you're still sat down
        st.viewing.release(); endView();
        if (sittingNow() >= 0) seatView(sittingNow());
        return;
      }
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      // on a tall phone screen the map's width is what has to fit: widen the view (the ceiling stops the camera going higher)
      const aspect = innerWidth / innerHeight;
      const fov = aspect < 1 ? Math.min(96, 2 * Math.atan((MW / 2 + 0.25) / 4.3 / aspect) * 180 / Math.PI) : 46;
      st.viewKind = "top";
      st.viewing = kit.focus({ x: 0, y: aspect < 1 ? TOP + 4.3 : 4.5, z: aspect < 1 ? 0.6 : 2.05, look: [0, TOP, aspect < 1 ? 0.05 : 0.12], fov, onExit: endView });
      updateHud();
    }
    function seatView(i) {
      const s = SEATS[i];
      if (!s) return;
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      const fx = Math.sin(s.f), fz = Math.cos(s.f);
      // just above your own head and a touch in front of it (so neither your head nor the DM's tall chair back is in the
      // shot), high enough to see over the DM's screen, close enough that the far side of the map is still readable.
      // Tall phone screens go a little higher and wider.
      const aspect = innerWidth / innerHeight, back = aspect < 1 ? -0.05 : -0.12, y = aspect < 1 ? 2.3 : 2.0;
      st.viewKind = "seat";
      st.viewing = kit.focus({ x: s.x - fx * back, y, z: s.z - fz * back, look: [fx * 0.25, TOP, fz * 0.25], fov: aspect < 1 ? 70 : 55, onExit: endView });
      updateHud();
    }
    // the seat you're sitting in right now (-1: standing)
    const sittingNow = () => (engine ? seatOf(engine.player.x, engine.player.z) : -1);

    // ---- Copying the map onto the table -------------------------------------------------------------------------
    function paintPlaceholder() {
      if (EXPORT) { paintExportMap(mctx, CW, CH); mapTex.needsUpdate = true; return; }
      const c = mctx;
      const g = c.createRadialGradient(CW / 2, CH / 2, 40, CW / 2, CH / 2, CW * 0.7);
      g.addColorStop(0, "#3a2a18"); g.addColorStop(1, "#120d09");
      c.fillStyle = g; c.fillRect(0, 0, CW, CH);
      c.strokeStyle = "rgba(200,155,60,.5)"; c.lineWidth = 6; c.strokeRect(30, 30, CW - 60, CH - 60);
      c.textAlign = "center"; c.fillStyle = "#f1e2c4";
      c.font = `700 ${CW * 0.07}px Rajdhani, system-ui, sans-serif`;
      c.fillText("ACE TABLETOP", CW / 2, CH * 0.36);
      c.font = `600 ${CW * 0.034}px Rajdhani, system-ui, sans-serif`;
      c.fillStyle = "#e0c48a";
      const msg = st.online === false ? "The game server is off right now."
        : st.error ? st.error
        : st.slug ? (st.loading ? `Setting up ${campName()}…` : `${campName()}`)
        : st.camps.length ? "Pick a campaign with the button at the bottom."
        : "No campaigns yet. A DM can start one from the D&D page in Together.";
      wrapText(c, msg, CW / 2, CH * 0.5, CW * 0.78, CW * 0.045);
      c.font = `600 ${CW * 0.024}px system-ui, sans-serif`;
      c.fillStyle = "rgba(241,226,196,.6)";
      c.fillText("Sit down, then press P (or click the table) to play", CW / 2, CH * 0.78);
      mapTex.needsUpdate = true;
    }
    function copyMap(now) {
      const api = st.api;
      if (!api || st.playing || !st.ready || !api.table || st.tainted) return;
      if (api.paints === st.paints || now - st.copyAt < 40) return;
      st.paints = api.paints;
      st.copyAt = now;
      try {
        mctx.drawImage(api.canvas, 0, 0, CW, CH);
        if (now - st.taintAt > 2000) {            // a picture without CORS would make the canvas unusable for WebGL
          st.taintAt = now;
          mctx.getImageData(0, 0, 1, 1);
        }
        mapTex.needsUpdate = true;
      } catch (e) {
        if (e && e.name === "SecurityError") {     // start a clean canvas and say so on the table
          mapCanvas = document.createElement("canvas");
          mapCanvas.width = CW; mapCanvas.height = CH;
          mctx = mapCanvas.getContext("2d");
          mapTex.image = mapCanvas;
          st.error = "This map's picture can't be shown on the 3D table. Press P to play on the full table.";
          st.tainted = true;
          paintPlaceholder();
        }
      }
    }

    // ---- Minis: tokens stand up off the map as paper standees ----------------------------------------------------
    function clearMinis() {
      for (const m of minis.values()) disposeMini(m);
      minis.clear();
    }
    function disposeMini(m) {
      miniRoot.remove(m.g);
      m.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    }
    function updateMinis() {
      const api = st.api;
      const v = st.minis && api && st.ready && !st.playing ? api.view() : null;
      if (!v || !v.W) { if (minis.size) clearMinis(); return; }
      const sq = v.cam.z * v.dpr / v.W * MW;              // metres per square on the table
      const seen = new Set();
      for (const t of v.tokens.slice(0, 80)) {
        const cx = ((t.x + t.size / 2 - v.cam.x) * v.cam.z * v.dpr) / v.W, cy = ((t.y + t.size / 2 - v.cam.y) * v.cam.z * v.dpr) / v.H;
        if (cx < 0 || cx > 1 || cy < 0 || cy > 1) continue;
        seen.add(t.id);
        const size = Math.max(0.05, t.size * sq);
        const imgOk = t.img && t.img.complete && t.img.naturalWidth > 0;
        const key = [t.name, t.c, imgOk ? t.img.src : "", t.icon ? 1 : 0, t.hidden ? 1 : 0, Math.round(size * 100), t.hp <= 0 && t.mhp ? "down" : ""].join("|");
        let m = minis.get(t.id);
        if (m && m.key !== key) { disposeMini(m); minis.delete(t.id); m = null; }
        const x = (cx - 0.5) * MW, z = (cy - 0.5) * MD;
        if (!m) {
          m = makeMini(THREE, t, size, imgOk);
          m.key = key; m.x = x; m.z = z;
          m.g.position.set(x, TOP, z);
          miniRoot.add(m.g);
          minis.set(t.id, m);
        }
        m.tx = x; m.tz = z;
      }
      for (const [id, m] of minis) if (!seen.has(id)) { disposeMini(m); minis.delete(id); }
    }
    function moveMinis(dt) {
      const cam = engine && engine.camera;
      for (const m of minis.values()) {
        const k = Math.min(1, dt * 12);
        m.x += (m.tx - m.x) * k; m.z += (m.tz - m.z) * k;
        m.g.position.set(m.x, TOP, m.z);
        if (cam && m.card && !m.down) m.card.rotation.y = Math.atan2(cam.position.x - m.x, cam.position.z - m.z);
      }
    }

    // ---- Dice --------------------------------------------------------------------------------------------------
    function throwDice(e) {
      const by = e.by;
      const meNow = kit.me();
      let from = null;
      if (by && by === meNow.id && engine) from = { x: engine.player.x, z: engine.player.z };
      else { const p = kit.people().find(q => q.id === by); if (p) from = { x: p.x, z: p.z }; }
      if (!from) from = { x: 0, z: 4 };
      const len = Math.hypot(from.x, from.z) || 1;
      const dir = { x: -from.x / len, z: -from.z / len };
      // where it comes over the rim: the edge of the map nearest the roller
      const sx = Math.max(-MW / 2 + 0.2, Math.min(MW / 2 - 0.2, -dir.x * 3)), sz = Math.max(-MD / 2 + 0.2, Math.min(MD / 2 - 0.2, -dir.z * 3));
      const colour = colourFor(by || "x");
      const list = [];
      for (const p of e.roll.parts || []) {
        if (!p.d) continue;
        const m = /(\d+)d(\d+)/.exec(p.d.replace("%", "100"));
        const sides = m ? Number(m[2]) : 20;
        (p.r || []).forEach((r, i) => list.push({ sides, value: r, kept: !p.k || p.k.includes(i) }));
      }
      if (!list.length) return;
      while (dice.length + list.length > 14 && dice.length) removeDie(dice[0]);
      list.slice(0, 12).forEach((d, i) => {
        const die = makeDie(THREE, d.sides, colour, d.kept);
        const r = die.r;
        die.mesh.position.set(sx + (Math.random() - 0.5) * 0.3, TOP + 0.45 + i * 0.05, sz + (Math.random() - 0.5) * 0.3);
        const sp = 2.4 + Math.random() * 1.1, spread = (Math.random() - 0.5) * 0.7;
        die.v = new THREE.Vector3((dir.x + -dir.z * spread) * sp, 0.6 + Math.random() * 0.8, (dir.z + dir.x * spread) * sp);
        die.w = new THREE.Vector3(Math.random() * 18 - 9, Math.random() * 18 - 9, Math.random() * 18 - 9);
        die.mesh.quaternion.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
        Object.assign(die, { value: d.value, sides: d.sides, r, t: 0, still: 0, settled: false, life: 0, kept: d.kept });
        diceRoot.add(die.mesh);
        dice.push(die);
      });
      window.AceFX?.sound?.("roll");
      const label = `${e.who || "Someone"}${e.text ? " · " + e.text : ""}`;
      const crit = e.roll.crit;
      setTimeout(() => {
        rollCard(label, `${e.roll.expr} = ${e.roll.total}`, crit, e.to === "dm");
        rollBanner(label, `${e.roll.expr} = ${e.roll.total}`, crit, e.to === "dm");
        if (crit === "hit") window.AceFX?.sound?.("win");
        else if (crit === "miss") window.AceFX?.sound?.("lose");
      }, 1100);
    }
    function removeDie(d) {
      diceRoot.remove(d.mesh);
      d.mesh.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
      dice = dice.filter(x => x !== d);
    }
    const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    function stepDice(dt) {
      const lim = { x: MW / 2, z: MD / 2 };
      for (const d of [...dice]) {
        d.life += dt;
        if (d.life > 9) {
          d.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 5));
          if (d.mesh.scale.x < 0.05) removeDie(d);
          continue;
        }
        if (d.settled) {
          if (d.turn < 1) {                                   // roll over onto the face that shows the number
            d.turn = Math.min(1, d.turn + dt * 4);
            d.mesh.quaternion.slerpQuaternions(d.q0, d.q1, ease(d.turn));
            d.mesh.position.y = TOP + d.rest + Math.sin(d.turn * Math.PI) * 0.04;
            if (d.turn >= 1) showValue(d);
          }
          continue;
        }
        const steps = 3, h = Math.min(dt, 0.05) / steps;
        for (let s = 0; s < steps; s++) {
          d.v.y -= 9.8 * h;
          d.mesh.position.addScaledVector(d.v, h);
          const ang = d.w.length();
          if (ang > 1e-4) { tmpQ.setFromAxisAngle(tmpV.copy(d.w).divideScalar(ang), ang * h); d.mesh.quaternion.premultiply(tmpQ); }
          const p = d.mesh.position, floor = TOP + d.bottomDist(d.mesh.quaternion);   // its lowest corner on the map
          if (p.y < floor) {
            p.y = floor;
            if (d.v.y < 0) d.v.y = -d.v.y * 0.42;
            d.v.x *= 0.82; d.v.z *= 0.82; d.w.multiplyScalar(0.72);
            if (Math.abs(d.v.y) > 0.4) d.bounce = (d.bounce || 0) + 1;
          }
          for (const ax of ["x", "z"]) {
            const m = lim[ax] - d.r * 1.15;               // corners stay off the rim
            if (p[ax] > m) { p[ax] = m; d.v[ax] = -Math.abs(d.v[ax]) * 0.55; d.w.multiplyScalar(0.8); }
            if (p[ax] < -m) { p[ax] = -m; d.v[ax] = Math.abs(d.v[ax]) * 0.55; d.w.multiplyScalar(0.8); }
          }
        }
        // die against die: push apart
        for (const o of dice) if (o !== d && !o.settled) {
          tmpV.subVectors(d.mesh.position, o.mesh.position);
          const dist = tmpV.length(), min = d.r + o.r;
          if (dist > 0 && dist < min) { tmpV.multiplyScalar((min - dist) / dist / 2); d.mesh.position.add(tmpV); o.mesh.position.sub(tmpV); }
        }
        const speed = d.v.length() + d.w.length() * 0.05;
        d.still = speed < 0.25 && d.mesh.position.y < TOP + d.r * 1.15 ? d.still + dt : 0;
        if (d.still > 0.15 || d.life > 2.6) settle(d);
      }
    }
    // Lie flat on the face nearest the top, and print the server's number on it.
    function settle(d) {
      d.settled = true;
      let best = null, bestUp = -2;
      for (const f of d.faces) {
        tmpV.copy(f.n).applyQuaternion(d.mesh.quaternion);
        if (tmpV.y > bestUp) { bestUp = tmpV.y; best = f; }
      }
      d.top = best;
      tmpV.copy(best.n).applyQuaternion(d.mesh.quaternion);
      d.q0 = d.mesh.quaternion.clone();
      d.q1 = new THREE.Quaternion().setFromUnitVectors(tmpV, up).multiply(d.q0);
      d.rest = best.dist;                                     // centre height above the table when lying on the opposite face
      d.rest = d.bottomDist(d.q1);
      d.turn = 0;
    }
    function showValue(d) {
      const tex = numberTexture(THREE, d.value, d.sides, d.kept);
      const plane = new THREE.Mesh(new THREE.CircleGeometry(d.top.inr * 0.95, 24), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
      // on the top face, in the die's own space
      const n = d.top.n.clone();
      plane.position.copy(d.top.c).addScaledVector(n, 0.003);
      plane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      // turn the number to face the person looking (roughly south-up on the table)
      const qInv = d.mesh.quaternion.clone().invert();
      const want = new THREE.Vector3(0, 0, -1).applyQuaternion(qInv);   // world "north" in die space
      const yAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(plane.quaternion);
      const proj = want.sub(n.clone().multiplyScalar(want.dot(n))).normalize();
      if (proj.lengthSq() > 0.01) {
        let a = Math.acos(Math.max(-1, Math.min(1, yAxis.dot(proj))));
        if (new THREE.Vector3().crossVectors(yAxis, proj).dot(n) < 0) a = -a;
        plane.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(n, a));
      }
      d.mesh.add(plane);
    }
    function rollBanner(title, line, crit, secret) {
      const c = document.createElement("canvas");
      c.width = 640; c.height = 180;
      const g = c.getContext("2d");
      const col = crit === "hit" ? "#ffd43b" : crit === "miss" ? "#ff6b6b" : "#f1e2c4";
      g.fillStyle = "rgba(20,12,6,.9)"; g.beginPath(); g.roundRect(4, 4, 632, 172, 26); g.fill();
      g.strokeStyle = crit ? col : "rgba(200,155,60,.7)"; g.lineWidth = 5; g.stroke();
      g.textAlign = "center"; g.fillStyle = "#e0c48a";
      // long titles and long rolls shrink to fit (the total must never be cut off)
      const fit = (text, px, max) => { let size = px; g.font = `700 ${size}px Rajdhani, system-ui, sans-serif`;
        while (g.measureText(text).width > max && size > 22) { size -= 2; g.font = `700 ${size}px Rajdhani, system-ui, sans-serif`; } return text; };
      let head = (secret ? "🔒 " : "") + title;
      if (head.length > 48) head = head.slice(0, 47) + "…";
      g.fillText(fit(head, 40, 580), 320, 62);
      const total = line.split("= ").pop();
      let big = crit === "hit" ? `NAT 20! ${total}` : crit === "miss" ? `NAT 1 · ${total}` : line;
      if (!crit && big.length > 44) { const expr = line.slice(0, line.length - total.length - 3); big = expr.slice(0, 38 - total.length) + "… = " + total; }
      g.fillStyle = col;
      g.fillText(fit(big, 64, 590), 320, 140);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
      s.scale.set(1.6, 0.45, 1);
      s.renderOrder = 20;
      s.position.set(0, TH + 1.55 + banners.length * 0.5, 0);
      s.userData.t = 0;
      kit.add(s);
      banners.push(s);
      while (banners.length > 3) dropBanner(banners[0]);
    }
    // The same roll as a card in the top-right corner of the screen. It's what you read while looking down at the table
    // (table view or seat view): the 3D banner is out of shot there. Cards fade away after a few seconds, the newest on top.
    function rollCard(title, line, crit, secret) {
      if (!hud) return;
      let feed = document.querySelector(".tt3-rolls");
      if (!feed) { feed = document.createElement("div"); feed.className = "tt3-rolls"; feed.setAttribute("aria-live", "polite"); document.body.appendChild(feed); }
      const total = line.split("= ").pop(), expr = line.slice(0, Math.max(0, line.length - total.length - 3));
      const card = document.createElement("div");
      card.className = "tt3-roll" + (crit === "hit" ? " hit" : crit === "miss" ? " miss" : "");
      const who = document.createElement("small"), big = document.createElement("b"), how = document.createElement("span");
      who.textContent = (secret ? "🔒 " : "") + title;                   // textContent: names and labels are other people's words
      big.textContent = crit === "hit" ? `NAT 20 · ${total}` : crit === "miss" ? `NAT 1 · ${total}` : total;
      how.textContent = expr;
      card.append(who, big, how);
      feed.prepend(card);
      while (feed.children.length > 4) feed.lastChild.remove();
      setTimeout(() => card.classList.add("gone"), 6500);
      setTimeout(() => card.remove(), 7200);
    }
    function dropBanner(s) {
      kit.root.remove(s);
      s.material.map.dispose(); s.material.dispose();
      banners = banners.filter(b => b !== s);
    }

    function roll(expr, label) {
      if (!st.api || !st.ready) { kit.toast(st.slug ? "The table is still setting up…" : "Pick a campaign for the table first."); return; }
      const secret = !!(hud && hud.querySelector("[data-secret]")?.checked);
      st.api.roll(expr, label || "", { dm: secret }, err => { if (err) kit.toast(err, 4000); });
    }

    // ---- Seats -----------------------------------------------------------------------------------------------------
    function seatOf(x, z) { return SEATS.findIndex(s => Math.hypot(s.x - x, s.z - z) < 0.3); }
    function useSeat(i) {
      if (st.mySeat === i && engine && seatOf(engine.player.x, engine.player.z) === i) { startPlay(); return; }
      const s = SEATS[i];
      const who = kit.people().find(p => Math.hypot(s.x - p.x, s.z - p.z) < 0.3);
      if (who) { kit.toast(`${who.name || "Someone"} is sitting there.`); return; }
      // seat: the chair's height, like kit.seat does, so you're drawn on the cushion and the chair doesn't push you off
      if (kit.teleport) kit.teleport({ x: s.x, z: s.z, facing: s.f, seat: 0.475 });
      else if (engine) Object.assign(engine.player, { x: s.x, z: s.z, f: s.f, vy: 0 });
      if (engine) {                                       // look over your chair at the table
        engine.cam.yaw = s.f + Math.PI;
        engine.cam.pitch = 0.95;
        if (engine.cam.want > 2.8) engine.cam.want = 2.8;
      }
      if (kit.emote) kit.emote("sit");
      else document.querySelector('#emotes button[data-e="sit"]')?.click();
      st.mySeat = i;
      seatUses[i].label = "Play at the table";
      const lab = document.getElementById("useLabel");
      if (lab) lab.textContent = "Play at the table";
      if (!st.slug) setTimeout(pickCampaign, 300);
      else {
        setTimeout(() => { if (st.here && !st.playing && sittingNow() === i) seatView(i); }, 250);   // once the sit has landed
        kit.toast(s.dm ? "You're in the DM's chair. P runs the game, V looks down at the map, Esc to look around."
          : "P (or click the table) to play, V to look down at the map. Esc to look around, then walk to stand up.", 5200);
      }
    }
    function updateSeats() {
      const me = kit.me();
      const all = [...kit.people().map(p => ({ id: p.id, name: p.name, x: p.x, z: p.z })), engine ? { id: me.id, name: me.name || "You", x: engine.player.x, z: engine.player.z, me: true } : null].filter(Boolean);
      const mine = engine ? seatOf(engine.player.x, engine.player.z) : -1;
      if (mine !== st.mySeat) {
        if (st.mySeat >= 0) seatUses[st.mySeat].label = SEATS[st.mySeat].dm ? "Sit in the DM's chair" : "Sit at the table";
        st.mySeat = mine;
      }
      // The Tabletop's own state (when the table is set up): which hero token each player owns on this map, and whose
      // turn it is if the DM is running initiative. Hangout and Tabletop use the same player id, so p.id is the token's owner.
      const camp = st.api && st.ready ? st.api.state : null;
      let sc = null;
      try { sc = camp && st.api.scene(); } catch { sc = null; }
      const heroOf = id => (sc && id ? (sc.tokens || []).find(t => t.owner === id && !t.hidden) : null);
      SEATS.forEach((s, i) => {
        const p = all.find(q => Math.hypot(s.x - q.x, s.z - q.z) < 0.3);
        const hero = p && !s.dm ? heroOf(p.id) : null;
        const text = p ? (hero && hero.name && hero.name !== p.name ? `${p.name} · ${String(hero.name).slice(0, 18)}` : p.name) : s.dm ? "Dungeon Master" : "Free seat";
        if (cards[i].text !== text) { cards[i].text = text; cards[i].set(text); }
      });
      // the turn marker: in front of the player whose hero's turn it is, or the DM's seat for a monster or NPC
      let turn = -1;
      const init = camp && camp.init;
      const cur = init && init.cur && (init.list || []).find(e => e.id === init.cur);
      if (cur) {
        const tok = sc && (sc.tokens || []).find(t => t.id === cur.tok);
        const owner = tok && tok.owner;
        if (owner) {
          const p = all.find(q => q.id === owner);
          turn = p ? seatOf(p.x, p.z) : -1;           // their player isn't at the table: no marker
        } else turn = 0;
      }
      if (turn !== st.turnSeat) {
        st.turnSeat = turn;
        if (turn >= 0) { marker.userData.at = markerSpot(turn); if (!marker.visible) { const a = marker.userData.at; marker.position.set(a.x, RIM, a.z); marker.rotation.y = a.ry; } }
        marker.visible = turn >= 0;
        board.redraw();
      }
      const names = all.filter(p => seatOf(p.x, p.z) >= 0).map(p => p.name).join(",");
      if (names !== st.people.join(",")) { st.people = names ? names.split(",") : []; board.redraw(); }
    }

    // ---- Picking the campaign (shared by everyone in the room) ----------------------------------------------------
    const campName = () => (st.camps.find(c => c.slug === st.slug) || {}).name || (st.api && st.api.state && st.api.state.camp && st.api.state.camp.name) || st.slug;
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
      store.set("ace-tt3-camp", slug);
      if (announce) kit.net.send("tt-camp", { slug, by: kit.me().name || "" });
      if (st.here) openFrame();
      updateHud();
    }
    function defaultCamp() {
      if (!st.camps.length) return "";
      const saved = store.get("ace-tt3-camp");
      if (saved && st.camps.some(c => c.slug === saved)) return saved;
      return [...st.camps].sort((a, b) => (b.online || 0) - (a.online || 0) || (b.updated || 0) - (a.updated || 0))[0].slug;
    }
    async function pickCampaign() {
      await loadCamps();
      const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
      const rows = st.camps.map(c => `<li${c.slug === st.slug ? ' class="on"' : ""}><div><b>${esc(c.name)}</b><small>${c.scenes} scene${c.scenes === 1 ? "" : "s"}${c.online ? ` · ${c.online} playing now` : ""}</small></div>
        <button type="button" class="btn ${c.slug === st.slug ? "ghost" : "primary"}" data-slug="${esc(c.slug)}">${c.slug === st.slug ? "On the table" : "Put on the table"}</button></li>`).join("");
      const p = kit.panel({ title: "Campaign on the table",
        html: `<p class="muted" style="margin:0 0 10px">Everyone in this room plays the campaign you put on the table. You join it with your usual ACE name, so the DM is still the DM.</p>
          ${st.online === false ? `<p>The game server is off right now, so campaigns can't be opened.</p>`
          : st.camps.length ? `<ul class="tt3-camps">${rows}</ul>` : `<p>No campaigns yet.</p>`}
          <p class="muted small" style="margin:12px 0 0">New campaigns are made on the ACE Tabletop page: <a href="../together/dnd/" data-new>open it</a>.</p>` });
      p.el.addEventListener("click", e => {
        const b = e.target.closest("[data-slug]");
        if (b) { setCamp(b.dataset.slug, true); p.close(); return; }
        const n = e.target.closest("[data-new]");
        if (n) { e.preventDefault(); kit.openExternal(new URL("../together/dnd/", location.href).href); }
      });
    }
    kit.net.on("tt-ask", () => { if (st.slug && st.here) kit.net.send("tt-camp", { slug: st.slug }); });
    kit.net.on("tt-camp", d => {
      if (!d || !d.slug || d.slug === st.slug) return;
      const had = !!st.slug;
      setCamp(d.slug, false);
      if (had && d.by) kit.toast(`${d.by} put ${campName()} on the table.`, 4000);
    });

    // ---- The bar at the bottom ---------------------------------------------------------------------------------
    let hud = null;
    function makeHud() {
      css();
      hud = document.createElement("div");
      hud.className = "tt3-hud";
      hud.innerHTML = `
        <button type="button" class="tt3-camp" data-a="camp" title="Change the campaign on the table"><small>Campaign</small><b data-name>…</b></button>
        <button type="button" class="tt3-btn primary" data-a="play" title="Play on the full tabletop (P)"><svg viewBox="0 0 24 24"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg><span>Play</span><kbd>P</kbd></button>
        <button type="button" class="tt3-btn" data-a="view" title="Look down at the table (V)"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><span>Table view</span><kbd>V</kbd></button>
        <div class="tt3-dice" role="group" aria-label="Roll dice">${DICE.map(n => `<button type="button" data-d="${n}" title="Roll a d${n}">d${n === 100 ? "%" : n}</button>`).join("")}
          <form data-form><input data-expr maxlength="40" placeholder="2d6+3" aria-label="Roll anything, like 1d20+5 adv"></form>
          <label class="tt3-secret" data-dmonly hidden title="Only you see the roll"><input type="checkbox" data-secret> Secret</label></div>
        <button type="button" class="tt3-btn icon" data-a="minis" title="Minis standing on the map"><svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="3"/><path d="M9 21h6l-1-8h-4zM7 21h10"/></svg></button>
        <p class="tt3-attn" data-attn hidden>Something's waiting for you on the table. <b>Press P</b></p>`;
      document.body.appendChild(hud);
      hud.addEventListener("click", e => {
        const a = e.target.closest("[data-a]");
        const d = e.target.closest("[data-d]");
        if (d) { roll("1d" + d.dataset.d, ""); d.blur(); return; }
        if (!a) return;
        if (a.dataset.a === "camp") pickCampaign();
        if (a.dataset.a === "play") startPlay();
        if (a.dataset.a === "view") tableView();
        if (a.dataset.a === "minis") { st.minis = !st.minis; store.set("ace-tt3-minis", st.minis ? "1" : "0"); updateHud(); }
        a.blur();
      });
      hud.querySelector("[data-form]").addEventListener("submit", e => {
        e.preventDefault();
        const i = hud.querySelector("[data-expr]");
        const v = i.value.trim();
        if (v) roll(v, "");
        i.value = "";
        i.blur();
      });
      updateHud();
    }
    function updateHud() {
      if (!hud) return;
      hud.querySelector("[data-name]").textContent = st.slug ? campName() : st.online === false ? "Server off" : "Pick one";
      hud.querySelector('[data-a="view"]').classList.toggle("on", st.viewKind === "top");
      document.body.classList.toggle("tt3-looking", !!st.viewing);
      hud.querySelector('[data-a="minis"]').classList.toggle("on", st.minis);
      const dm = !!(st.api && st.ready && st.api.state && st.api.state.dm);
      hud.querySelector("[data-dmonly]").hidden = !dm;
      hud.querySelector("[data-attn]").hidden = !st.attention || st.playing;
      hud.classList.toggle("off", !st.ready);
    }
    function onKey(e) {
      if (!st.here || st.playing || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = document.activeElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (document.querySelector(".panel-wrap:not([hidden])")) return;
      const k = e.key.toLowerCase();
      if (k === "p") { e.preventDefault(); startPlay(); }
      if (k === "v") { e.preventDefault(); tableView(); }
    }

    // ---- Clicking the table plays ------------------------------------------------------------------------------
    kit.click(mapMesh, () => {
      if (!engine) return startPlay();
      if (st.viewing || Math.hypot(engine.player.x, engine.player.z) < 4.2) startPlay();
      else kit.toast("Walk up to the table (or sit down) to play.");
    });

    // ---- Coming and going --------------------------------------------------------------------------------------
    kit.onEnter(async () => {
      if (EXPORT) { paintPlaceholder(); return; }   // no campaign, frame or HUD: just the room as it looks
      st.here = true;
      window.addEventListener("message", onMessage);
      window.addEventListener("keydown", onKey);
      makeHud();
      paintPlaceholder();
      const asked = st.askT = Date.now();
      kit.net.send("tt-ask", {});
      await loadCamps();
      paintPlaceholder();
      updateHud();
      setTimeout(() => {                     // nobody here said which campaign: pick the likeliest
        if (!st.here || st.askT !== asked) return;
        if (!st.slug) setCamp(defaultCamp(), false);
        else if (!st.frame) openFrame();
        paintPlaceholder();
        updateHud();
      }, 1200);
    });
    kit.onLeave(() => {
      st.here = false;
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      closeFrame();       // (clears minis too)
      for (const d of [...dice]) removeDie(d);
      for (const b of [...banners]) dropBanner(b);
      if (hud) { hud.remove(); hud = null; }
      document.querySelector(".tt3-rolls")?.remove();
      document.body.classList.remove("tt3-looking");
      st.attention = false; st.viewKind = ""; st.turnSeat = -1; marker.visible = false;
    });

    let slow = 0;
    kit.onFrame((dt, t) => {
      const now = performance.now();
      copyMap(now);
      slow += dt;
      if (slow > 0.1 && !EXPORT) {
        slow = 0;
        updateMinis();
        updateSeats();
        if (st.api && st.ready) {
          let a = false;
          try { a = st.api.attention(); } catch { /* reloading */ }
          if (a !== st.attention) { st.attention = a; updateHud(); if (a && !st.playing) window.AceFX?.sound?.("ding"); }
          // a pop-up on the hidden page mustn't keep the keyboard from walking
          if (!st.playing && document.activeElement === st.frame) { try { st.frame.blur(); } catch { /* gone */ } window.focus(); }
        }
      }
      moveMinis(dt);
      stepDice(dt);
      if (marker.visible && marker.userData.at) {          // the turn marker slides along the rim to the next seat
        const a = marker.userData.at, k = Math.min(1, dt * 4);
        marker.position.x += (a.x - marker.position.x) * k;
        marker.position.z += (a.z - marker.position.z) * k;
        marker.position.y = RIM;
        marker.rotation.y += (a.ry - marker.rotation.y) * k;
      }
      for (const b of banners) {
        b.visible = !st.viewing;                             // looking down at the table: the corner cards show the roll
        b.userData.t += dt;
        const i = banners.indexOf(b), k = Math.min(1, dt * 6);
        // over the table, or (looking down at it) small along its far edge
        const want = st.viewing ? [TOP + 0.9, -MD / 2 + 0.25 + i * 0.3, 0.9] : [TH + 1.55 + i * 0.5, 0, 1.6];
        b.position.y += (want[0] - b.position.y) * k;
        b.position.z += (want[1] - b.position.z) * k;
        b.scale.set(want[2], want[2] * 0.28, 1);
        if (b.userData.t > 6) b.material.opacity = Math.max(0, 1 - (b.userData.t - 6) * 2);
        if (b.userData.t > 6.6) dropBanner(b);
      }
      setFlames(t);
      fire.tick(t);
    });

    // ---- The wall boards -----------------------------------------------------------------------------------------
    function drawBoard(c, w, h) {
      c.fillStyle = "#e9d8b4"; c.fillRect(0, 0, w, h);
      parchment(c, w, h);
      if (EXPORT) return drawNotice(c, w, h);
      c.fillStyle = "#3a1f0e"; c.textAlign = "left";
      c.font = "700 64px Rajdhani, Georgia, serif";
      const s = st.api && st.ready ? st.api.state : null;
      c.fillText(s ? s.camp.name : "The Tabletop", 48, 84);
      c.font = "600 34px Georgia, serif"; c.fillStyle = "#6b4423";
      const sc = s && st.api.scene();
      c.fillText(sc ? sc.name : st.slug ? "Setting up the table…" : "No campaign on the table yet", 50, 132);
      // a fight on: the round and whose turn it is, top right (from the Tabletop's initiative, nothing new)
      const init = s && s.init, cur = init && init.cur && (init.list || []).find(e => e.id === init.cur);
      if (cur) {
        c.textAlign = "right"; c.font = "700 34px Rajdhani, sans-serif"; c.fillStyle = "#7a1f2b";
        c.fillText(`ROUND ${init.round || 1}`, w - 50, 84);
        c.font = "600 30px Georgia, serif"; c.fillStyle = "#3a1f0e";
        c.fillText(`${String(cur.name || "Someone").slice(0, 20)}'s turn`, w - 50, 132);
        c.textAlign = "left";
      }
      c.strokeStyle = "rgba(90,50,20,.4)"; c.lineWidth = 3; c.beginPath(); c.moveTo(48, 156); c.lineTo(w - 48, 156); c.stroke();
      c.font = "700 36px Rajdhani, sans-serif"; c.fillStyle = "#3a1f0e";
      c.fillText("THE PARTY", 50, 204);
      const party = s && sc ? sc.tokens.filter(t => t.owner && !t.hidden).slice(0, 7) : [];
      if (!party.length) { c.font = "italic 30px Georgia, serif"; c.fillStyle = "#6b4423"; c.fillText(s ? "No player tokens on this map." : "—", 50, 250); }
      party.forEach((t, i) => {
        const y = 248 + i * 50;
        c.fillStyle = t.c; c.beginPath(); c.arc(66, y - 10, 15, 0, 7); c.fill();
        if (cur && cur.tok === t.id) { c.strokeStyle = "#7a1f2b"; c.lineWidth = 4; c.beginPath(); c.arc(66, y - 10, 21, 0, 7); c.stroke(); }   // their turn
        c.fillStyle = "#3a1f0e"; c.font = "600 34px Georgia, serif";
        c.fillText(String(t.name).slice(0, 18), 94, y);
        if (t.mhp) {
          const k = Math.max(0, Math.min(1, (t.hp ?? 0) / t.mhp));
          c.fillStyle = "rgba(58,31,14,.25)"; c.fillRect(440, y - 24, 300, 18);
          c.fillStyle = k > 0.5 ? "#2f9e44" : k > 0.25 ? "#e8590c" : "#c92a2a"; c.fillRect(440, y - 24, 300 * k, 18);
          c.fillStyle = "#3a1f0e"; c.font = "600 26px Rajdhani, sans-serif"; c.fillText(`${t.hp ?? "?"} / ${t.mhp}`, 756, y - 8);
        }
      });
      c.font = "700 36px Rajdhani, sans-serif"; c.fillStyle = "#3a1f0e";
      c.fillText("AT THE TABLE", 50, h - 96);
      c.font = "600 30px Georgia, serif"; c.fillStyle = "#6b4423";
      c.fillText(st.people.length ? st.people.join(", ").slice(0, 60) : "Nobody yet. Pull up a chair!", 50, h - 52);
    }
    function drawHelp(c, w, h) {
      c.fillStyle = "#e9d8b4"; c.fillRect(0, 0, w, h);
      parchment(c, w, h);
      c.fillStyle = "#3a1f0e"; c.textAlign = "left";
      c.font = "700 54px Rajdhani, Georgia, serif";
      c.fillText(EXPORT ? "At the table" : "How to play", 40, 70);
      c.font = "600 28px Georgia, serif"; c.fillStyle = "#4a2c18";
      const lines = EXPORT ? ["Pull up a chair and sit down.", "The Dungeon Master takes the", "   big chair at the head.", "Seven seats for the party.",
        "Warm your feet by the fire.", "A drink at the Thirsty D20.", "Mind the suit of armour."] : ["Sit down: walk to a chair, press E.", "The DM takes the big chair.", "Play on the full table: P,", "   or click the table.", "Look straight down at it: V.",
        "Roll: the dice at the bottom.", "Esc looks around; walk to stand."];
      lines.forEach((l, i) => c.fillText(l, 44, 132 + i * 48));
    }

    // ---- Styles for the bar and the frame (once) ---------------------------------------------------------------
    function css() {
      if (document.getElementById("tt3-css")) return;
      const s = document.createElement("style");
      s.id = "tt3-css";
      s.textContent = `
.tt3-frame{position:fixed;border:0;background:#0a0b0f;transition:opacity .25s}
body.tt3-playing .hud-top,body.tt3-playing .dock,body.tt3-playing .touch-ui,body.tt3-playing .tt3-hud,body.tt3-playing .chat-log{visibility:hidden}
.tt3-hud{position:fixed;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;
  padding:7px;border-radius:16px;background:rgba(22,13,7,.86);border:1px solid rgba(200,155,60,.45);box-shadow:0 10px 30px rgba(0,0,0,.45);
  backdrop-filter:blur(8px);color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;width:max-content;max-width:calc(100vw - 20px);box-sizing:border-box}
.tt3-hud.off .tt3-dice,.tt3-hud.off [data-a="play"]{opacity:.45}
.tt3-hud button{font:inherit;color:inherit;cursor:pointer}
.tt3-camp{display:flex;flex-direction:column;align-items:flex-start;line-height:1.05;padding:5px 12px;border-radius:11px;border:1px solid rgba(200,155,60,.35);background:rgba(255,255,255,.04);max-width:190px}
.tt3-camp small{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#c89b3c}
.tt3-camp b{font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:166px}
.tt3-btn{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;height:40px;padding:0 13px;border-radius:11px;border:1px solid rgba(200,155,60,.35);background:rgba(255,255,255,.05);font-size:16px;letter-spacing:.03em}
.tt3-btn.primary{background:linear-gradient(#d9a843,#a8761f);color:#1d1006;border-color:#f0c463}
.tt3-btn.on{background:rgba(200,155,60,.3)}
.tt3-btn.icon{width:40px;padding:0;justify-content:center}
.tt3-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.tt3-btn kbd{font:700 11px system-ui;min-width:0;height:auto;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.25);color:inherit;box-shadow:none;opacity:.8}
.tt3-camp:hover,.tt3-btn:hover{border-color:#f0c463}
.tt3-dice{display:flex;align-items:center;gap:3px;padding-left:6px;border-left:1px solid rgba(200,155,60,.3)}
.tt3-dice button{min-width:36px;height:36px;border-radius:9px;border:1px solid rgba(200,155,60,.3);background:rgba(255,255,255,.04);font-size:15px}
.tt3-dice button:hover{background:rgba(200,155,60,.28)}
.tt3-dice input{width:78px;height:36px;border-radius:9px;border:1px solid rgba(200,155,60,.3);background:rgba(0,0,0,.3);color:#f1e2c4;padding:0 8px;font:600 15px Rajdhani,system-ui}
.tt3-secret{display:flex;align-items:center;gap:4px;font-size:13px;padding:0 4px;cursor:pointer;white-space:nowrap}
.tt3-secret[hidden]{display:none}
.tt3-secret input{width:16px;height:16px;min-height:0;margin:0;padding:0;accent-color:#c89b3c}
.tt3-attn{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);margin:0;white-space:nowrap;padding:7px 14px;border-radius:999px;background:#c89b3c;color:#1d1006;font-size:15px;box-shadow:0 4px 14px rgba(0,0,0,.4)}
.tt3-rolls{position:fixed;right:14px;top:74px;z-index:31;display:none;flex-direction:column;gap:6px;width:230px;pointer-events:none}
body.tt3-looking .tt3-rolls{display:flex}
body.tt3-playing .tt3-rolls{display:none}
body.tt3-looking #usePrompt{display:none}
.tt3-roll{display:flex;flex-direction:column;padding:8px 12px;border-radius:12px;background:rgba(22,13,7,.9);border:1px solid rgba(200,155,60,.45);
  color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.4);transition:opacity .6s}
.tt3-roll small{font-size:13px;color:#e0c48a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tt3-roll b{font-size:28px;line-height:1.05}
.tt3-roll span{font-size:12px;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tt3-roll.hit{border-color:#e0b43c}.tt3-roll.hit b{color:#ffd43b}
.tt3-roll.miss{border-color:#c0504d}.tt3-roll.miss b{color:#ff8787}
.tt3-roll.gone{opacity:0}
.tt3-camps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto}
.tt3-camps li{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}
.tt3-camps li.on{border-color:#c89b3c}
.tt3-camps li div{flex:1;display:flex;flex-direction:column;min-width:0}
.tt3-camps small{opacity:.7}
body.touch .tt3-rolls{top:auto;bottom:max(14px,env(safe-area-inset-bottom));right:10px;width:190px}
body.touch .tt3-hud{bottom:auto;top:58px;flex-wrap:wrap;justify-content:center;gap:5px;padding:5px}
body.touch .tt3-btn kbd,body.touch [data-a="view"] span{display:none}
@media (max-width:860px){.tt3-dice [data-d="4"],.tt3-dice [data-d="10"],.tt3-dice [data-d="12"],.tt3-dice [data-d="100"]{display:none}.tt3-btn kbd{display:none}.tt3-hud{flex-wrap:wrap;justify-content:center}}`;
      document.head.appendChild(s);
    }
  },
};

// ---- Helpers ---------------------------------------------------------------------------------------------------------

const ease = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
function colourFor(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 62%, 52%)`;
}
function seeded(n) {
  let x = (n >>> 0) || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return ((x >>> 0) % 100000) / 100000; };
}

// The party board when exporting: a notice that stays true when nobody updates it
function drawNotice(c, w, h) {
  c.fillStyle = "#3a1f0e"; c.textAlign = "left";
  c.font = "700 64px Rajdhani, Georgia, serif";
  c.fillText("The Tabletop", 48, 84);
  c.font = "italic 600 34px Georgia, serif"; c.fillStyle = "#6b4423";
  c.fillText("Tales are told at this table", 50, 132);
  c.strokeStyle = "rgba(90,50,20,.4)"; c.lineWidth = 3; c.beginPath(); c.moveTo(48, 156); c.lineTo(w - 48, 156); c.stroke();
  c.font = "700 36px Rajdhani, sans-serif"; c.fillStyle = "#3a1f0e";
  c.fillText("ADVENTURERS WANTED", 50, 210);
  c.font = "600 32px Georgia, serif"; c.fillStyle = "#4a2c18";
  ["Seven seats round the table,", "one big chair for the DM.", "Bring a hero, roll some dice", "and see where the story goes."]
    .forEach((l, i) => c.fillText(l, 50, 262 + i * 46));
  c.font = "700 36px Rajdhani, sans-serif"; c.fillStyle = "#3a1f0e";
  c.fillText("HOUSE RULES", 50, h - 96);
  c.font = "600 30px Georgia, serif"; c.fillStyle = "#6b4423";
  c.fillText("Be kind, be brave, and share the snacks.", 50, h - 52);
  // a wax seal in the corner
  c.fillStyle = "#8a1c1c"; c.beginPath(); c.arc(w - 120, h - 110, 54, 0, 7); c.fill();
  c.strokeStyle = "rgba(255,210,160,.45)"; c.lineWidth = 4; c.beginPath(); c.arc(w - 120, h - 110, 38, 0, 7); c.stroke();
  c.fillStyle = "rgba(255,220,170,.8)"; c.font = "700 40px Georgia, serif"; c.textAlign = "center"; c.fillText("D20", w - 120, h - 96);
  c.textAlign = "left";
}

// The table when exporting: a hand-drawn adventure map (made up, the same every time) under a title
function paintExportMap(c, w, h) {
  const rnd = seeded(20261211);
  c.fillStyle = "#e4cfa1"; c.fillRect(0, 0, w, h);
  parchment(c, w, h);
  const k = w / 1280;
  // the sea along the west and south, with a wobbly coast
  const coast = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    // from the top edge down the west side, round the south-west and along the bottom
    const x = t < 0.5 ? w * (0.16 + Math.sin(t * 9) * 0.04 + t * 0.12) : w * (0.22 + (t - 0.5) * 1.7);
    const y = t < 0.5 ? h * t * 1.6 : h * (0.8 + Math.sin(t * 11) * 0.04 - (t - 0.5) * 0.12);
    coast.push([x + (rnd() - 0.5) * 18 * k, y + (rnd() - 0.5) * 18 * k]);
  }
  c.beginPath(); c.moveTo(0, 0);
  for (const [x, y] of coast) c.lineTo(x, y);
  c.lineTo(w, h); c.lineTo(0, h); c.closePath();
  c.fillStyle = "rgba(70,110,130,.55)"; c.fill();
  c.lineWidth = 4 * k; c.strokeStyle = "rgba(60,40,20,.7)";
  c.beginPath(); coast.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
  for (let r = 1; r <= 3; r++) {                     // ripple lines off the coast
    c.strokeStyle = `rgba(40,70,90,${0.35 - r * 0.08})`; c.lineWidth = 2 * k;
    c.beginPath(); coast.forEach(([x, y], i) => { const xx = x - r * 14 * k, yy = y + r * 12 * k; i ? c.lineTo(xx, yy) : c.moveTo(xx, yy); }); c.stroke();
  }
  // two islands
  for (const [x, y, s] of [[0.07, 0.55, 40], [0.12, 0.9, 28]]) {
    c.beginPath();
    for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI * 2, rr = s * k * (0.8 + rnd() * 0.4); c.lineTo(w * x + Math.cos(a) * rr * 1.4, h * y + Math.sin(a) * rr); }
    c.fillStyle = "#dcc493"; c.fill(); c.strokeStyle = "rgba(60,40,20,.7)"; c.lineWidth = 3 * k; c.stroke();
  }
  // mountains in the north-east
  const mount = (x, y, s) => {
    c.beginPath(); c.moveTo(x - s, y); c.lineTo(x, y - s * 1.2); c.lineTo(x + s, y); c.closePath();
    c.fillStyle = "#cdb27c"; c.fill(); c.strokeStyle = "rgba(60,40,20,.85)"; c.lineWidth = 3 * k; c.stroke();
    c.beginPath(); c.moveTo(x, y - s * 1.2); c.lineTo(x + s * 0.35, y - s * 0.3); c.lineTo(x + s, y); c.fillStyle = "rgba(90,60,30,.25)"; c.fill();
  };
  for (let i = 0; i < 16; i++) mount(w * (0.58 + rnd() * 0.36), h * (0.16 + rnd() * 0.24), (26 + rnd() * 20) * k);
  // a forest in the middle
  for (let i = 0; i < 46; i++) {
    const x = w * (0.36 + rnd() * 0.22), y = h * (0.42 + rnd() * 0.22), s = (10 + rnd() * 8) * k;
    c.fillStyle = "#6e7d43"; c.beginPath(); c.arc(x, y, s, 0, 7); c.fill();
    c.strokeStyle = "rgba(50,40,20,.7)"; c.lineWidth = 2 * k; c.stroke();
    c.fillStyle = "#4b3420"; c.fillRect(x - 1.5 * k, y + s - 2 * k, 3 * k, 6 * k);
  }
  // a river from the mountains to the sea
  c.strokeStyle = "rgba(60,100,125,.85)"; c.lineWidth = 5 * k; c.beginPath();
  c.moveTo(w * 0.7, h * 0.36);
  c.bezierCurveTo(w * 0.62, h * 0.55, w * 0.75, h * 0.62, w * 0.6, h * 0.78);
  c.stroke();
  // towns, joined by a dotted road
  const towns = [[0.3, 0.28], [0.5, 0.33], [0.78, 0.6], [0.45, 0.74], [0.88, 0.82]];
  c.setLineDash([10 * k, 9 * k]); c.strokeStyle = "rgba(90,50,20,.8)"; c.lineWidth = 3 * k;
  c.beginPath(); towns.forEach(([x, y], i) => i ? c.lineTo(w * x, h * y) : c.moveTo(w * x, h * y)); c.stroke();
  c.setLineDash([]);
  for (const [x, y] of towns) {
    const X = w * x, Y = h * y, s = 12 * k;
    c.fillStyle = "#8a1c1c"; c.fillRect(X - s, Y - s * 0.6, s * 2, s * 1.4);
    c.beginPath(); c.moveTo(X - s * 1.25, Y - s * 0.6); c.lineTo(X, Y - s * 1.7); c.lineTo(X + s * 1.25, Y - s * 0.6); c.fillStyle = "#4a2c18"; c.fill();
  }
  // an X marks the spot
  const xs = [w * 0.86, h * 0.47], xl = 16 * k;
  c.strokeStyle = "#a01d1d"; c.lineWidth = 7 * k; c.beginPath();
  c.moveTo(xs[0] - xl, xs[1] - xl); c.lineTo(xs[0] + xl, xs[1] + xl); c.moveTo(xs[0] + xl, xs[1] - xl); c.lineTo(xs[0] - xl, xs[1] + xl); c.stroke();
  // a compass rose in the sea
  const cx = w * 0.12, cy = h * 0.22, cr = 62 * k;
  c.strokeStyle = "rgba(60,40,20,.85)"; c.lineWidth = 3 * k; c.beginPath(); c.arc(cx, cy, cr * 0.8, 0, 7); c.stroke();
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 - Math.PI / 2, b = a + Math.PI / 4;
    c.beginPath(); c.moveTo(cx + Math.cos(a) * cr, cy + Math.sin(a) * cr);
    c.lineTo(cx + Math.cos(b) * cr * 0.22, cy + Math.sin(b) * cr * 0.22);
    c.lineTo(cx, cy); c.closePath(); c.fillStyle = i === 0 ? "#8a1c1c" : "#4a2c18"; c.fill();
  }
  c.fillStyle = "#3a1f0e"; c.font = `700 ${26 * k}px Georgia, serif`; c.textAlign = "center";
  c.fillText("N", cx, cy - cr - 10 * k);
  // the title on a scroll at the top
  const tw = 520 * k, th = 86 * k, tx = w / 2, ty = 70 * k;
  c.fillStyle = "#efdcb0"; c.strokeStyle = "rgba(90,50,20,.8)"; c.lineWidth = 4 * k;
  c.fillRect(tx - tw / 2, ty - th / 2, tw, th); c.strokeRect(tx - tw / 2, ty - th / 2, tw, th);
  for (const sx of [-1, 1]) { c.beginPath(); c.arc(tx + sx * tw / 2, ty, th / 2, 0, 7); c.fillStyle = "#e0c896"; c.fill(); c.stroke(); }
  c.fillStyle = "#3a1f0e"; c.font = `700 ${54 * k}px Rajdhani, Georgia, serif`;
  c.fillText("ACE TABLETOP", tx, ty + 18 * k);
  c.textAlign = "left";
}

function wrapText(c, text, x, y, maxW, lh) {
  const words = String(text).split(" ");
  let line = "", n = 0;
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (c.measureText(t).width > maxW && line) { c.fillText(line, x, y + n * lh); line = w; n++; }
    else line = t;
  }
  c.fillText(line, x, y + n * lh);
}
function parchment(c, w, h) {
  const rnd = EXPORT ? seeded(w * 7 + h) : Math.random;     // the same picture every export (one upload in Roblox)
  const g = c.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, "rgba(255,248,225,.5)"); g.addColorStop(1, "rgba(120,80,30,.45)");
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(110,70,30,${rnd() * 0.05})`; c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 30, 1 + rnd() * 3); }
  c.strokeStyle = "rgba(90,50,20,.55)"; c.lineWidth = 8; c.strokeRect(14, 14, w - 28, h - 28);
}

function canvasTex(THREE, w, h, draw, repeat) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  return t;
}
// Big plain flagstones: a few warm greys in a running bond with soft grout lines (no speckle: STYLE.md).
function flagstones(THREE) {
  return canvasTex(THREE, 512, 512, (g, w, h) => {
    g.fillStyle = "#1e1813"; g.fillRect(0, 0, w, h);
    const tones = ["#4a4038", "#433a33", "#504539", "#3f372f"];
    const rows = 4, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (w / 8);
      for (let c = -1; c < 4; c++) {
        const x = c * (w / 4) + off, y = r * rh;
        g.fillStyle = tones[(r * 3 + c * 5 + 8) % tones.length];
        g.fillRect(x + 4, y + 4, w / 4 - 8, rh - 8);
        g.fillStyle = "rgba(255,235,200,.05)"; g.fillRect(x + 4, y + 4, w / 4 - 8, 6);        // a soft lit top edge
        g.fillStyle = "rgba(0,0,0,.12)"; g.fillRect(x + 4, y + rh - 10, w / 4 - 8, 6);          // and a shaded bottom one
      }
    }
  }, [W / 2.4, D / 2.4]);
}
function dmScreenArt(THREE) {
  return canvasTex(THREE, 256, 164, (g, w, h) => {
    g.fillStyle = "#6b1d1d"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#c89b3c"; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = "#e9c46a"; g.textAlign = "center"; g.font = "700 30px Rajdhani, Georgia, serif";
    g.fillText("ACE", w / 2, h / 2 - 6);
    g.font = "600 18px Georgia, serif"; g.fillText("Dungeon Master", w / 2, h / 2 + 24);
    g.beginPath(); g.moveTo(w / 2 - 50, h / 2 + 38); g.lineTo(w / 2 + 50, h / 2 + 38); g.stroke();
  });
}

// ---- Dec 23 furniture: chunky rounded parts (kit.model), one mesh per colour ---------------------------------------
const IRON = "#2a211b", BEAM = "#2f1c10", PANEL = "#4a2e1a", RAIL = "#6a4428", FRAME = "#2e1b0f";
const STEEL = { metalness: 0.4, roughness: 0.55 };
// cylinders lying down: along z (layZ) or along x (layX); yc is the centre height
const layZ = (x, yc, z, r, h, color, more) => ({ shape: "cyl", x, z, y: yc - h / 2, r, h, rx: Math.PI / 2, sides: 12, color, ...more });
const layX = (x, yc, z, r, h, color, more) => ({ shape: "cyl", x, z, y: yc - h / 2, r, h, rz: Math.PI / 2, sides: 12, color, ...more });

// A table chair (or the DM's high-backed one). Faces +z before turning; the seat top is at 0.475 m like before.
function chair(kit, s) {
  const big = !!s.dm;
  const sw = big ? 0.8 : 0.58, sd = sw * 0.9, backH = big ? 1.4 : 0.7, wood = big ? "#4e2c17" : "#5a3a20", dark = WOOD_DARK;
  const cloth = big ? "#7a1f2b" : "#6b2f22", bz = -sd / 2 + 0.05;
  const parts = [
    { y: 0.36, w: sw, h: 0.07, d: sd, r: 0.025, color: wood },
    { y: 0.42, w: sw - 0.08, h: 0.06, d: sd - 0.08, z: 0.02, r: 0.03, color: cloth },
  ];
  for (const ax of [-1, 1]) for (const az of [-1, 1]) parts.push({ x: ax * (sw / 2 - 0.06), z: az * (sd / 2 - 0.06), w: 0.08, h: 0.37, d: 0.08, r: 0.02, color: dark });
  for (const ax of [-1, 1]) parts.push({ x: ax * (sw / 2 - 0.06), z: bz, y: 0.4, w: 0.08, h: backH, d: 0.08, r: 0.025, color: dark });
  parts.push({ z: bz, y: 0.4 + backH - 0.1, w: sw, h: 0.12, d: 0.09, r: 0.03, color: wood });
  if (big) {
    parts.push({ z: bz + 0.01, y: 0.55, w: sw * 0.72, h: backH * 0.72, d: 0.05, r: 0.025, color: cloth });
    for (const ax of [-1, 1]) {
      parts.push({ x: ax * (sw / 2 - 0.04), y: 0.58, w: 0.1, h: 0.08, d: sd * 0.85, r: 0.03, color: wood });
      parts.push({ x: ax * (sw / 2 - 0.04), z: sd / 2 - 0.1, y: 0.43, w: 0.07, h: 0.16, d: 0.07, r: 0.02, color: dark });
      parts.push({ shape: "ball", x: ax * (sw / 2 - 0.06), z: bz, y: 0.4 + backH + 0.05, r: 0.065, sides: 12, color: GOLD, matOpts: { metalness: 0.5, roughness: 0.45 } });
    }
  } else {
    parts.push({ z: bz, y: 0.62, w: sw - 0.16, h: 0.08, d: 0.05, r: 0.02, color: wood });
  }
  return kit.model({ x: s.x, z: s.z, ry: s.f, parts });
}
// An overstuffed armchair facing +z before turning. Seat top about 0.46 m.
function armchair(kit, x, z, ry, fabric, trim = WOOD_DARK) {
  const parts = [
    { y: 0.08, w: 1.0, h: 0.3, d: 0.95, r: 0.06, color: fabric },
    { y: 0.36, w: 0.66, h: 0.12, d: 0.74, z: 0.08, r: 0.05, color: fabric },
    { y: 0.36, z: -0.36, w: 1.0, h: 0.64, d: 0.24, r: 0.06, color: fabric },
    { y: 0.85, z: -0.36, w: 0.9, h: 0.14, d: 0.26, r: 0.07, color: fabric },
  ];
  for (const s of [-1, 1]) parts.push({ x: s * 0.4, y: 0.36, z: 0.02, w: 0.2, h: 0.28, d: 0.92, r: 0.06, color: fabric });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push({ shape: "cyl", x: sx * 0.4, z: sz * 0.38, r: 0.05, rTop: 0.04, h: 0.08, sides: 10, color: trim });
  kit.model({ x, z, ry, parts });
  kit.block({ x, z, w: 1.0, d: 1.0, h: 0.9 });
}
// A stone chimney breast 0.8 m deep with a real opening (1.7 m wide, 1.2 m high, 0.5 m deep) for the fire to sit in.
function fireplace(kit, part, wx, z) {
  const x = wx - 0.4, stone = "#5a5048", soot = "#17100b";
  const OW = 1.7, OH = 1.2, OD = 0.5, front = x - 0.4;
  kit.block({ x, z, w: 0.8, d: 3.2, h: 3.2 });                                                    // can't walk into it
  const sm = kit.mat(stone, { flat: false, roughness: 0.9 });
  kit.rbox({ x: wx - 0.15, z, w: 0.3, d: 3.2, h: 3.2, r: 0.04, material: sm, camera: true });         // back, against the wall
  for (const s of [-1, 1]) kit.rbox({ x: front + OD / 2, z: z + s * (OW / 2 + (3.2 - OW) / 4), w: OD, d: (3.2 - OW) / 2, h: 3.2, r: 0.05, material: sm, camera: true });
  kit.rbox({ x: front + OD / 2, z, w: OD, d: OW + 0.04, y: OH, h: 3.2 - OH, r: 0.05, material: sm, camera: true });   // over the opening
  part({ shape: "box", x: front + OD - 0.01, z, w: 0.02, d: OW, h: OH, color: soot });                   // sooty inside
  for (const s of [-1, 1]) part({ shape: "box", x: front + OD / 2, z: z + s * (OW / 2 - 0.01), w: OD - 0.02, d: 0.02, h: OH, color: soot });
  part({ shape: "box", x: front + OD / 2, z, w: OD - 0.02, d: OW - 0.02, y: OH - 0.02, h: 0.02, color: soot });
  part({ shape: "box", x: front + OD / 2, z, w: OD - 0.02, d: OW - 0.02, h: 0.02, color: "#241a12" });     // floor of the fire
  // a chunky stone surround round the opening, the mantel shelf and the hearth stone
  for (const s of [-1, 1]) part({ x: front - 0.05, z: z + s * (OW / 2 + 0.12), w: 0.12, d: 0.24, h: OH + 0.1, r: 0.03, color: "#6a5f55" });
  part({ x: front - 0.05, z, w: 0.12, d: OW + 0.48, y: OH, h: 0.24, r: 0.03, color: "#6a5f55" });
  part({ x: front - 0.06, z, w: 0.24, d: 3.5, y: 3.18, h: 0.16, r: 0.04, color: "#3a2a1e" });         // mantel
  part({ x: front - 0.25, z, w: 0.6, d: 2.3, h: 0.08, r: 0.03, color: "#4a4038" });                      // hearth stone
  // on the mantel: two candlesticks and a pewter jug
  for (const s of [-1, 1]) part({ shape: "lathe", x: front - 0.05, z: z + s * 1.2, y: 3.34, sides: 12, color: GOLD, matOpts: { metalness: 0.5, roughness: 0.45 },
    points: [[0.07, 0], [0.07, 0.03], [0.025, 0.05], [0.02, 0.22], [0.05, 0.25], [0, 0.26]] });
  part({ shape: "lathe", x: front - 0.05, z: z - 0.4, y: 3.34, sides: 14, color: "#8a8a84", matOpts: { metalness: 0.4, roughness: 0.5 },
    points: [[0.06, 0], [0.09, 0.08], [0.08, 0.18], [0.05, 0.24], [0.06, 0.27], [0, 0.27]] });
}
function fireMesh(kit, x, z) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x - 0.08, 0.03, z);
  const logs = kit.mat("#4a2a14", { flat: false, roughness: 0.9 });
  const logGeo = kit.pk.cyl(0.07, 0.9, 10, 0.02);
  for (const a of [-0.4, 0.4]) { const l = new THREE.Mesh(logGeo, logs); l.rotation.set(Math.PI / 2, 0, a); l.position.y = 0.07; g.add(l); }
  const ember = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.04, 12), kit.glow("#ff6a1a", 1.1));
  ember.position.y = 0.02; g.add(ember);
  const tongues = [];
  for (let i = 0; i < 5; i++) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.11 + (i % 2) * 0.04, 0.55 + ((i * 7) % 3) * 0.12, 7), kit.glow(i % 2 ? "#ff7a1a" : "#ffb347", 1.8));
    t.position.set(((i * 37) % 5 - 2) * 0.03, 0.32, (i - 2) * 0.16);
    g.add(t); tongues.push(t);
  }
  markLive(g);
  kit.add(g);
  return { tick(t) { tongues.forEach((m, i) => { m.scale.y = 0.85 + Math.abs(Math.sin(t * (3 + i * 0.6) + i * 1.7)) * 0.35; m.rotation.z = Math.sin(t * 2 + i) * 0.08; }); } };
}
// Open bookcases with the books inside them. The cases go into the hall's model; the books are one instanced mesh
// for all four cases (about 270 books in 1 draw call).
function bookshelves(kit, part, x, zs) {
  const { THREE } = kit;
  const cols = ["#7a2a2b", "#2a4a7a", "#3a6b44", "#8a6a2a", "#5a3a7a", "#7a4a2a", "#c8b48a"].map(c => new THREE.Color(c));
  const books = [];
  const Wd = 0.6, Dp = 2.2, Hh = 2.6, dark = "#2e1b0f";
  let n = 1;
  const rnd = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  for (const z of zs) {
    kit.block({ x, z, w: Wd, d: Dp, h: Hh });
    part({ x: x - Wd / 2 + 0.04, z, w: 0.08, d: Dp, h: Hh, r: 0.02, color: dark });                          // back
    for (const s of [-1, 1]) part({ x, z: z + s * (Dp / 2 - 0.05), w: Wd, d: 0.1, h: Hh, r: 0.03, color: "#4a2c18" });   // sides
    part({ x: x + 0.02, z, y: Hh - 0.08, w: Wd + 0.06, d: Dp + 0.08, h: 0.12, r: 0.035, color: "#4a2c18" });   // top
    part({ x: x + 0.02, z, w: Wd + 0.02, d: Dp, h: 0.12, r: 0.03, color: "#4a2c18" });                          // plinth
    for (let shelf = 0; shelf < 4; shelf++) {
      const y = 0.18 + shelf * 0.62;
      part({ x: x + 0.03, z, y: y - 0.05, w: Wd - 0.06, d: Dp - 0.14, h: 0.05, r: 0.015, color: "#5a3a20" });
      let zz = z - Dp / 2 + 0.11;
      while (true) {
        const t = 0.06 + rnd() * 0.06, hh = 0.34 + rnd() * 0.14;
        if (zz + t > z + Dp / 2 - 0.1) break;
        books.push({ x: x + 0.06, y: y + hh / 2, z: zz + t / 2, w: 0.38, h: hh, d: t, c: cols[Math.floor(rnd() * cols.length)] });
        zz += t + 0.006;
      }
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), kit.mat("#ffffff", { flat: false, roughness: 0.85 }), books.length);
  const m = new THREE.Matrix4();
  books.forEach((b, i) => {
    m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y, b.z);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, b.c);
  });
  mesh.computeBoundingSphere();                  // so it isn't culled as a 1 m box at the origin
  mesh.receiveShadow = true;
  kit.add(mesh);
}
function banner(kit, part, x, z, colour) {
  const { THREE } = kit;
  part(layZ(x - 0.06, 4.65, z, 0.03, 1.4, GOLD, { sides: 10, matOpts: { metalness: 0.5, roughness: 0.45 } }));
  for (const s of [-1, 1]) part({ shape: "ball", x: x - 0.06, z: z + s * 0.72, y: 4.65, r: 0.05, sides: 10, color: GOLD, matOpts: { metalness: 0.5, roughness: 0.45 } });
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = colour; g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#c89b3c"; g.beginPath(); g.moveTo(64, 70); g.lineTo(96, 120); g.lineTo(64, 170); g.lineTo(32, 120); g.fill();
  g.fillStyle = colour; g.beginPath(); g.arc(64, 120, 18, 0, 7); g.fill();
  g.fillStyle = "#c89b3c"; g.fillRect(0, 0, 128, 10);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const shape = new THREE.PlaneGeometry(1.2, 2.4, 1, 6);
  const m = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }));
  m.position.set(x - 0.06, 3.42, z);
  m.rotation.y = -Math.PI / 2;
  kit.add(m);
}
function windows(kit, part) {
  // tall arched windows in the north bays either side of the middle post: moonlight on a hillside, leaded panes
  for (const x of [-2.2, 2.2]) {
    const z = -D / 2 + 0.13, y = 2.75;
    part({ x, z: -D / 2 + 0.08, y: y - 1.45, w: 1.9, d: 0.16, h: 3.1, r: 0.03, color: WOOD_DARK });
    for (const s of [-1, 1]) part({ x: x + s * 0.88, z: z + 0.06, y: y - 1.45, w: 0.16, d: 0.14, h: 3.1, r: 0.04, color: "#4a2c18" });   // jambs
    part({ x, z: z + 0.06, y: y + 1.5, w: 1.92, d: 0.14, h: 0.2, r: 0.04, color: "#4a2c18" });                                       // head
    part({ x, z: z + 0.16, y: y - 1.6, w: 2.1, d: 0.32, h: 0.12, r: 0.035, color: "#5c3a1e" });                                     // sill
    kit.canvas({ w: 1.6, h: 2.7, x, y, z: z + 0.045, px: 320, draw(c, w, h) {   // in front of the backing board (its face is at z + 0.03)
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#141c33"); g.addColorStop(0.7, "#2a3150"); g.addColorStop(1, "#3a3248");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      c.fillStyle = "rgba(255,240,210,.8)";
      for (let i = 0; i < 26; i++) c.fillRect((i * 97 + x * 40) % w, (i * 53) % (h * 0.55), 2, 2);
      if (x > 0) { c.fillStyle = "#f1e6c8"; c.beginPath(); c.arc(w * 0.62, h * 0.2, 26, 0, 7); c.fill(); }
      c.fillStyle = "#121520"; c.beginPath(); c.moveTo(0, h * 0.78);
      for (let i = 0; i <= 8; i++) c.lineTo(w * i / 8, h * (0.72 + Math.sin(i * 1.3 + x) * 0.05)); c.lineTo(w, h); c.lineTo(0, h); c.fill();
      c.strokeStyle = "#1a120b"; c.lineWidth = 6;
      for (let i = 1; i < 3; i++) { c.beginPath(); c.moveTo(w * i / 3, 0); c.lineTo(w * i / 3, h); c.stroke(); }
      for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(0, h * i / 5); c.lineTo(w, h * i / 5); c.stroke(); }
      // the arch: the corners above it are wall
      c.fillStyle = "#2b180c"; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, w / 2); c.arc(w / 2, w / 2, w / 2, Math.PI, 0); c.lineTo(w, 0); c.fill();
      c.lineWidth = 12; c.strokeStyle = "#2b180c"; c.strokeRect(0, 0, w, h);
    } });
  }
}
function sconces(part, candle, lamp) {
  // an iron bracket with a drip tray and a fat candle on each free post; each one throws a little baked light
  const at = [];
  for (const x of [-4.4, 4.4]) at.push([x, -D / 2 + 0.32, 0]);
  for (const x of [-8.8, -4.4, 4.4, 8.8]) at.push([x, D / 2 - 0.32, Math.PI]);
  for (const z of [-4.2, 4.2]) at.push([W / 2 - 0.32, z, -Math.PI / 2]);
  for (const [x, z, ry] of at) {
    const fx = Math.sin(ry), fz = Math.cos(ry), along = Math.abs(fz) > 0.5;
    part({ x: x - fx * 0.04, z: z - fz * 0.04, y: 2.3, w: along ? 0.14 : 0.05, d: along ? 0.05 : 0.14, h: 0.32, r: 0.015, color: IRON });   // back plate
    part({ x: x + fx * 0.04, z: z + fz * 0.04, y: 2.46, w: along ? 0.06 : 0.22, d: along ? 0.22 : 0.06, h: 0.06, r: 0.02, color: IRON });  // arm
    part({ shape: "lathe", x: x + fx * 0.12, z: z + fz * 0.12, y: 2.5, sides: 14, color: IRON, matOpts: { metalness: 0.3, roughness: 0.6 },
      points: [[0.02, 0], [0.11, 0.01], [0.12, 0.05], [0.1, 0.05], [0, 0.03]] });
    candle(x + fx * 0.12, 2.53, z + fz * 0.12, 0.3);
    lamp({ color: "#ffbf73", intensity: 2.6, distance: 5, decay: 1.8, x: x + fx * 0.4, y: 2.9, z: z + fz * 0.4 });
  }
}
function readingNook(kit, lamp) {
  const x = -8.3, z = -3.9;
  kit.rug({ x, z, w: 3.2, d: 3.6, color: "#3e2a44" });
  kit.rug({ x, z, w: 2.9, d: 3.3, y: 0.004, color: "#523a58" });
  for (const [dz, ry] of [[-1.15, Math.PI / 2 - 0.5], [1.15, Math.PI / 2 + 0.5]]) {
    armchair(kit, x + 0.2, z + dz, ry, "#7a3028");
    kit.seat({ x: x + 0.25, z: z + dz * 0.95, h: 0.45, facing: ry, label: "Sit in the armchair" });
  }
  // a round side table with a stack of books, and a standing lamp with a warm shade
  const tx = x - 0.6;
  kit.model({ x: tx, z, parts: [
    { shape: "cyl", y: 0.56, r: 0.36, h: 0.05, sides: 24, color: "#4a2c18" },
    { shape: "lathe", sides: 14, color: WOOD_DARK, points: [[0.2, 0], [0.2, 0.04], [0.06, 0.08], [0.045, 0.4], [0.07, 0.5], [0.12, 0.56], [0, 0.56]] },
    { y: 0.61, w: 0.28, d: 0.2, h: 0.05, r: 0.012, color: "#7a2a2b" },
    { y: 0.66, w: 0.26, d: 0.19, h: 0.05, r: 0.012, ry: 0.3, color: "#2a4a7a" },
    { y: 0.71, w: 0.24, d: 0.18, h: 0.05, r: 0.012, ry: 0.6, color: "#8a6a2a" },
  ] });
  kit.block({ x: tx, z, w: 0.6, d: 0.6, h: 0.6 });
  const lx = x - 1.0, lz = z - 1.6;
  kit.model({ x: lx, z: lz, parts: [
    { shape: "cyl", r: 0.2, rTop: 0.17, h: 0.05, sides: 20, color: IRON, matOpts: STEEL },
    { shape: "cyl", y: 0.05, r: 0.025, h: 1.55, sides: 10, color: IRON, matOpts: STEEL },
    { shape: "lathe", y: 1.5, sides: 24, color: "#e8b878", points: [[0.27, 0], [0.18, 0.38], [0.16, 0.38], [0.25, 0]] },
    { shape: "ball", y: 1.62, r: 0.07, sides: 12, color: "#ffd59a", glow: 1.2 },
  ] });
  kit.block({ x: lx, z: lz, w: 0.5, d: 0.5, h: 2 });
  lamp({ color: "#ffc27a", intensity: 5, distance: 7, x: lx, y: 1.7, z: lz });
}
function hearth(kit, part) {
  const x = 7.6;
  kit.rug({ x: x + 0.6, z: 0, w: 3.0, d: 3.8, color: "#5a2a1a" });
  kit.rug({ x: x + 0.6, z: 0, w: 2.7, d: 3.5, y: 0.004, color: "#7a3a22" });
  for (const s of [-1, 1]) {
    const ry = Math.PI / 2 + s * 0.6;                // turned in towards the fire
    armchair(kit, x, s * 1.5, ry, "#4a5a30");
    kit.seat({ x: x + 0.05, z: s * 1.45, h: 0.45, facing: ry, label: "Sit by the fire" });
  }
  // a low coffee table with a tankard on it
  const cx = x + 0.6;
  part({ x: cx, z: 0, y: 0.32, w: 0.7, d: 1.2, h: 0.08, r: 0.03, color: "#5a3a20" });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) part({ x: cx + sx * 0.27, z: sz * 0.5, w: 0.07, d: 0.07, h: 0.32, r: 0.02, color: WOOD_DARK });
  part({ shape: "lathe", x: cx, z: 0.25, y: 0.4, sides: 14, color: "#8a8a84", matOpts: { metalness: 0.4, roughness: 0.5 },
    points: [[0.06, 0], [0.065, 0.02], [0.06, 0.13], [0.065, 0.14], [0, 0.14]] });
  kit.block({ x: cx, z: 0, w: 0.7, d: 1.2, h: 0.4 });
  // the log pile
  const lx = W / 2 - 0.9;
  part({ x: lx, z: 2.0, w: 0.56, d: 0.56, h: 0.42, r: 0.03, color: "#3a2010" });
  for (let i = 0; i < 6; i++) part(layZ(lx - 0.15 + (i % 3) * 0.15, 0.475 + Math.floor(i / 3) * 0.11, 2.0, 0.055, 0.5, "#5a3418", { sides: 8 }));
}
function drinks(kit, part) {
  // a sideboard against the south wall between the posts west of the door
  const x = -6.6, z = D / 2 - 0.45;
  kit.block({ x, z, w: 2.8, d: 0.7, h: 0.95 });
  part({ x, z, w: 2.8, d: 0.7, h: 0.95, r: 0.04, color: "#4a2c18" });
  part({ x, z, y: 0.93, w: 2.98, d: 0.82, h: 0.08, r: 0.03, color: WOOD_DARK });
  part({ x, z, w: 2.86, d: 0.74, h: 0.1, r: 0.03, color: WOOD_DARK });                                            // plinth
  for (const dx of [-0.7, 0.7]) {
    part({ x: x + dx, z: z - 0.36, y: 0.16, w: 1.22, d: 0.05, h: 0.66, r: 0.02, color: "#5a3820" });             // cupboard doors
    part({ shape: "ball", x: x + dx + (dx < 0 ? 0.5 : -0.5), z: z - 0.4, y: 0.52, r: 0.025, sides: 8, color: GOLD, matOpts: { metalness: 0.5, roughness: 0.45 } });
  }
  // a little keg on a cradle, tankards and bottles
  part({ x: x - 0.9, z, y: 1.01, w: 0.5, d: 0.5, h: 0.08, r: 0.02, color: WOOD_DARK });
  part({ shape: "lathe", x: x - 0.9 - 0.25, z, y: 1.3, rz: -Math.PI / 2, sides: 16, color: "#7a4a24",
    points: [[0.24, 0], [0.28, 0.12], [0.29, 0.25], [0.28, 0.38], [0.24, 0.5], [0, 0.5]] });
  for (const dx of [-0.13, 0.13]) part(layX(x - 0.9 + dx, 1.3, z, 0.29, 0.04, IRON, { sides: 16 }));
  for (let i = 0; i < 4; i++) part({ shape: "lathe", x: x - 0.1 + i * 0.22, z: z + 0.05, y: 1.01, sides: 12, color: "#8a8a84", matOpts: { metalness: 0.4, roughness: 0.5 },
    points: [[0.065, 0], [0.07, 0.02], [0.065, 0.15], [0.07, 0.16], [0, 0.16]] });
  for (let i = 0; i < 3; i++) part({ shape: "lathe", x: x + 0.85 + i * 0.14, z: z + 0.12, y: 1.01, sides: 12, color: ["#2a5a34", "#6a2424", "#4a3414"][i],
    points: [[0.05, 0], [0.05, 0.2], [0.02, 0.26], [0.018, 0.34], [0, 0.34]] });
  part({ x, z: D / 2 - 0.08, y: 1.85, w: 2.56, d: 0.06, h: 0.52, r: 0.025, color: WOOD_DARK });
  kit.text({ text: "THE THIRSTY D20", w: 2.4, h: 0.4, x, y: 2.1, z: D / 2 - 0.12, ry: Math.PI, size: 70, color: "#e8c27a", bg: "#24140a", lit: true });
  kit.use({ x, z: z - 1.2, r: 1.4, label: "Pour a drink", onUse: () => { kit.emote("cheer"); kit.toast("🍺 Cheers! To rolling well."); } });
}
function armour(kit, part) {
  // a suit of armour on a stand and a weapon rack, east of the door
  const x = 5.4, z = D / 2 - 0.7, steel = "#7c7670", dark = IRON, SO = STEEL;
  kit.block({ x, z, w: 0.7, d: 0.6, h: 1.9 });
  part({ x, z, w: 0.72, d: 0.62, h: 0.14, r: 0.04, color: WOOD_DARK });
  for (const s of [-1, 1]) {
    part({ x: x + s * 0.12, z, y: 0.14, w: 0.16, d: 0.2, h: 0.8, r: 0.05, color: steel, matOpts: SO });           // legs
    part({ x: x + s * 0.12, z: z - 0.04, y: 0.14, w: 0.18, d: 0.28, h: 0.1, r: 0.04, color: steel, matOpts: SO });  // sabatons
    part({ shape: "ball", x: x + s * 0.3, z, y: 1.47, r: 0.14, sides: 14, color: steel, matOpts: SO });            // pauldrons
    part({ x: x + s * 0.33, z, y: 0.92, w: 0.13, d: 0.15, h: 0.52, r: 0.05, color: steel, matOpts: SO });          // arms
  }
  part({ x, z, y: 0.9, w: 0.52, d: 0.32, h: 0.64, r: 0.1, color: steel, matOpts: SO });                           // breastplate
  part({ x, z, y: 0.88, w: 0.54, d: 0.34, h: 0.08, r: 0.03, color: dark });                                     // belt
  part({ shape: "lathe", x, z, y: 1.54, sides: 16, color: steel, matOpts: SO, points: [[0.1, 0], [0.16, 0.04], [0.17, 0.2], [0.13, 0.32], [0, 0.36]] });   // helm
  part({ x, z: z - 0.16, y: 1.68, w: 0.24, d: 0.03, h: 0.04, r: 0.01, color: dark });                           // visor slit
  part({ shape: "lathe", x, z, y: 1.88, sides: 10, color: "#7a1f2b", points: [[0.03, 0], [0.06, 0.1], [0.04, 0.2], [0, 0.22]] });   // plume
  // the rack: two rails on the wall with a sword, an axe and a spear
  const rx = 7.9, rz = D / 2 - 0.2;
  for (const y of [1.0, 1.9]) part({ x: rx, z: rz, y, w: 1.6, d: 0.14, h: 0.12, r: 0.03, color: WOOD_DARK });
  part({ x: rx - 0.5, z: rz - 0.1, y: 0.7, w: 0.08, d: 0.03, h: 1.3, r: 0.01, color: steel, matOpts: SO });          // sword blade
  part({ x: rx - 0.5, z: rz - 0.1, y: 1.98, w: 0.08, d: 0.03, h: 0.06, r: 0.01, color: steel, matOpts: SO, rz: Math.PI / 4 });
  part({ x: rx - 0.5, z: rz - 0.1, y: 0.62, w: 0.32, d: 0.06, h: 0.07, r: 0.02, color: GOLD, matOpts: { metalness: 0.5, roughness: 0.45 } });
  part({ x: rx - 0.5, z: rz - 0.1, y: 0.4, w: 0.05, d: 0.05, h: 0.22, r: 0.02, color: "#5a3a1e" });
  part({ shape: "cyl", x: rx, z: rz - 0.1, y: 0.4, r: 0.028, h: 1.9, sides: 8, color: "#6a4422" });            // spear shaft
  part({ shape: "lathe", x: rx, z: rz - 0.1, y: 2.28, sides: 8, color: steel, matOpts: SO, points: [[0.03, 0], [0.06, 0.08], [0, 0.3]] });
  part({ shape: "cyl", x: rx + 0.5, z: rz - 0.1, y: 0.5, r: 0.028, h: 1.4, sides: 8, color: "#6a4422" });        // axe handle
  part({ x: rx + 0.64, z: rz - 0.1, y: 1.6, w: 0.26, d: 0.04, h: 0.32, r: 0.02, color: steel, matOpts: SO });
  part(layZ(9.6, 1.1, rz - 0.08, 0.42, 0.06, "#2a4a7a", { sides: 24 }));                                      // a round shield
  part(layZ(9.6, 1.1, rz - 0.13, 0.12, 0.06, GOLD, { sides: 16, matOpts: { metalness: 0.5, roughness: 0.45 } }));
  part(layZ(9.6, 1.1, rz - 0.11, 0.44, 0.03, "#8a6a3a", { sides: 24 }));
}
function dmDesk(kit, part, candle, x, z, onUse) {
  kit.block({ x, z, w: 2.0, d: 0.9, h: 0.8 });
  part({ x: x - 0.7, z, w: 0.55, d: 0.86, h: 0.8, r: 0.03, color: "#4a2c18" });                                // drawers left
  part({ x: x + 0.7, z, w: 0.55, d: 0.86, h: 0.8, r: 0.03, color: "#4a2c18" });                                // and right
  part({ x, z: z - 0.38, y: 0.1, w: 0.9, d: 0.08, h: 0.68, r: 0.02, color: "#3a2213" });                        // modesty panel
  part({ x, z, y: 0.78, w: 2.12, d: 0.98, h: 0.07, r: 0.03, color: WOOD_DARK });
  for (const dx of [-0.7, 0.7]) for (const y of [0.18, 0.46]) part({ x: x + dx, z: z + 0.44, y, w: 0.42, d: 0.03, h: 0.22, r: 0.012, color: "#5a3820" });
  part({ shape: "box", x, z: z + 0.1, y: 0.85, w: 0.7, d: 0.5, h: 0.012, ry: 0.08, color: "#e9d8b4" });       // open notes
  part({ shape: "lathe", x: x + 0.55, z: z - 0.15, y: 0.85, sides: 10, color: "#1a1410", points: [[0.05, 0], [0.055, 0.05], [0.03, 0.08], [0, 0.08]] });   // ink
  part({ x: x + 0.58, z: z - 0.15, y: 0.88, w: 0.02, d: 0.02, h: 0.3, r: 0.008, rz: 0.3, color: "#efe3c8" });  // quill
  for (let i = 0; i < 3; i++) part(layX(x - 0.75, 0.89, z - 0.15 + i * 0.12, 0.04, 0.5, "#e3cfa2", { sides: 10 }));   // scrolls
  for (let i = 0; i < 4; i++) part({ x: x - 0.35, z: z - 0.2, y: 0.85 + i * 0.07, w: 0.34, d: 0.26, h: 0.07, r: 0.015, ry: i * 0.15, color: ["#7a2a2b", "#3a6b44", "#2a4a7a", "#5a3a7a"][i] });
  candle(x + 0.8, 0.85, z + 0.25, 0.22);
  // a plain wooden chair pushed in at the desk
  const cz = z + 0.75;
  part({ x, z: cz, y: 0.42, w: 0.5, d: 0.48, h: 0.06, r: 0.02, color: "#5a3a20" });
  for (const ax of [-1, 1]) for (const az of [-1, 1]) part({ x: x + ax * 0.2, z: cz + az * 0.19, w: 0.06, d: 0.06, h: 0.43, r: 0.015, color: WOOD_DARK });
  for (const ax of [-1, 1]) part({ x: x + ax * 0.2, z: cz + 0.21, y: 0.45, w: 0.06, d: 0.06, h: 0.55, r: 0.015, color: WOOD_DARK });
  part({ x, z: cz + 0.21, y: 0.86, w: 0.5, d: 0.06, h: 0.14, r: 0.02, color: "#5a3a20" });
  kit.use({ x, z: z + 1.3, r: 1.3, label: "Pick the campaign on the table", onUse });
}
function chest(kit, part, x, z) {
  kit.block({ x, z, w: 1.2, d: 0.7, h: 0.9 });
  part({ x, z, w: 1.2, d: 0.7, h: 0.56, r: 0.04, color: "#5a3420" });
  part(layX(x, 0.55, z, 0.34, 1.18, "#5a3420", { sides: 18 }));
  for (const dx of [-0.42, 0.42]) {
    part({ x: x + dx, z, w: 0.09, d: 0.74, h: 0.58, r: 0.02, color: IRON });
    part(layX(x + dx, 0.55, z, 0.36, 0.09, IRON, { sides: 18 }));
  }
  part({ x, z: z + 0.36, y: 0.38, w: 0.16, d: 0.04, h: 0.2, r: 0.015, color: GOLD, matOpts: { metalness: 0.5, roughness: 0.45 } });
}
function barrel(part, x, z) {
  part({ shape: "lathe", x, z, sides: 18, color: "#6a4222", points: [[0.36, 0], [0.42, 0.25], [0.44, 0.5], [0.42, 0.75], [0.36, 1.0], [0, 1.0]] });
  for (const [y, r] of [[0.12, 0.4], [0.82, 0.4], [0.46, 0.445]]) part({ shape: "cyl", x, z, y, r, h: 0.05, sides: 18, color: IRON });
}
// A token as a paper mini: a coloured base and a card with its picture (or icon, or initials) that turns to face you.
function makeMini(THREE, t, size, imgOk) {
  const g = new THREE.Group();
  const down = t.hp <= 0 && !!t.mhp;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.42, size * 0.46, Math.max(0.008, size * 0.08), 20),
    new THREE.MeshStandardMaterial({ color: t.c, roughness: 0.5, transparent: t.hidden, opacity: t.hidden ? 0.45 : 1 }));
  base.position.y = Math.max(0.004, size * 0.04);
  base.castShadow = true;
  g.add(base);
  const art = withImg => {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 176;
    const x = c.getContext("2d");
    x.fillStyle = "#15110d"; x.beginPath(); x.roundRect(0, 0, 128, 176, 16); x.fill();
    x.fillStyle = t.c; x.beginPath(); x.roundRect(6, 6, 116, 116, 12); x.fill();
    x.save(); x.beginPath(); x.roundRect(6, 6, 116, 116, 12); x.clip();
    if (withImg) {
      const iw = t.img.naturalWidth, ih = t.img.naturalHeight, k = Math.max(116 / iw, 116 / ih);
      try { x.drawImage(t.img, 6 + (116 - iw * k) / 2, 6 + (116 - ih * k) / 2, iw * k, ih * k); } catch { /* tainted */ }
    } else if (t.icon) {
      try { x.translate(64 - 256 * 0.17, 64 - 256 * 0.17); x.scale(0.17, 0.17); x.fillStyle = t.c === "#f4f1ea" ? "#15171d" : "#fff"; x.fill(t.icon); } catch { /* no icon */ }
    } else {
      x.fillStyle = "#fff"; x.font = "700 52px Rajdhani, system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText((String(t.name).trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "?").toUpperCase(), 64, 66);
    }
    x.restore();
    x.fillStyle = "#f1e2c4"; x.font = "700 24px Rajdhani, system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(String(t.name || "").slice(0, 11), 64, 150);
    return c;
  };
  let c = art(imgOk);
  if (imgOk) { try { c.getContext("2d").getImageData(0, 0, 1, 1); } catch { c = art(false); } }   // a picture without CORS can't go on a 3D card
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const ch = size * 1.25, cw = ch * 128 / 176;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), new THREE.MeshStandardMaterial({
    map: tex, side: THREE.DoubleSide, transparent: true, opacity: t.hidden ? 0.5 : 1, roughness: 0.8, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.35 }));
  card.castShadow = true;
  const holder = new THREE.Group();
  holder.add(card);
  if (down) { card.rotation.x = -Math.PI / 2; card.position.set(0, size * 0.09, 0); }
  else card.position.y = size * 0.08 + ch / 2;
  g.add(holder);
  return { g, card: holder, down };
}

// ---- Dice shapes ---------------------------------------------------------------------------------------------------
function d10Geometry(THREE, r) {
  const top = [0, r * 1.05, 0], bot = [0, -r * 1.05, 0], ring = [];
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; ring.push([Math.cos(a) * r, (i % 2 ? 0.1 : -0.1) * r, Math.sin(a) * r]); }
  const pos = [];
  for (let i = 0; i < 5; i++) { const a = ring[i], b = ring[(i + 1) % 5]; pos.push(...top, ...b, ...a, ...bot, ...a, ...b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
function makeDie(THREE, sides, colour, kept) {
  const r = 0.085;
  let geo;
  if (sides === 4) geo = new THREE.TetrahedronGeometry(r * 1.25);
  else if (sides === 6) geo = new THREE.BoxGeometry(r * 1.25, r * 1.25, r * 1.25).toNonIndexed();
  else if (sides === 8) geo = new THREE.OctahedronGeometry(r * 1.1);
  else if (sides === 10 || sides === 100) geo = d10Geometry(THREE, r);
  else if (sides === 12) geo = new THREE.DodecahedronGeometry(r * 1.05);
  else geo = new THREE.IcosahedronGeometry(r * 1.08);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.28, metalness: 0.15, flatShading: true, transparent: !kept, opacity: kept ? 1 : 0.45,
    emissive: colour, emissiveIntensity: 0.12 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 10), new THREE.LineBasicMaterial({ color: "#fff3d6", transparent: true, opacity: 0.55 }));
  mesh.add(edges);
  // faces: unique outward normals, with each face's centre and the size of a circle that fits on it
  const p = geo.attributes.position, faces = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), cen = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
    cen.copy(a).add(b).add(c).divideScalar(3);
    if (n.dot(cen) < 0) n.negate();
    let f = faces.find(x => x.n.dot(n) > 0.999);
    if (!f) { f = { n: n.clone(), pts: [] }; faces.push(f); }
    f.pts.push(a.clone(), b.clone(), c.clone());
  }
  for (const f of faces) {
    const uniq = [];
    for (const v of f.pts) if (!uniq.some(u => u.distanceTo(v) < 1e-5)) uniq.push(v);
    f.c = uniq.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(uniq.length);
    f.dist = f.c.dot(f.n);
    // the biggest circle round the centre that stays inside the face's edges (roughly)
    let inr = Infinity;
    for (let i = 0; i < uniq.length; i++) for (let j = i + 1; j < uniq.length; j++) {
      const e = new THREE.Vector3().subVectors(uniq[j], uniq[i]);
      const t = Math.max(0, Math.min(1, new THREE.Vector3().subVectors(f.c, uniq[i]).dot(e) / e.lengthSq()));
      const q = uniq[i].clone().addScaledVector(e, t);
      const d = q.distanceTo(f.c);
      if (d > 1e-5) inr = Math.min(inr, d);
    }
    f.inr = Math.min(inr, r);
  }
  // how high the centre sits when the die rests in orientation q (its lowest vertex on the table)
  const verts = [];
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    if (!verts.some(u => u.distanceToSquared(v) < 1e-10)) verts.push(v);       // corners only once (checked every step)
  }
  const bottomDist = q => { let lo = Infinity; const v = new THREE.Vector3(); for (const x of verts) { v.copy(x).applyQuaternion(q); lo = Math.min(lo, v.y); } return -lo; };
  return { mesh, faces, r, bottomDist };
}
function numberTexture(THREE, value, sides, kept) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(255,248,230,.0)";
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = kept ? "#fffaf0" : "#d0c8b8";
  g.strokeStyle = "rgba(0,0,0,.55)";
  g.lineWidth = 8;
  g.textAlign = "center"; g.textBaseline = "middle";
  const txt = String(value);
  g.font = `800 ${txt.length > 2 ? 54 : txt.length > 1 ? 74 : 92}px Rajdhani, system-ui, sans-serif`;
  g.strokeText(txt, 64, 70);
  g.fillText(txt, 64, 70);
  if ((value === 6 || value === 9) && sides > 6) { g.fillRect(40, 108, 48, 7); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// Keep a mesh out of the light bake (it moves or changes). kit.live is the games-server helper (AceLive) in this
// kit, so this sets the flag the bake reads (STYLE.md) directly.
function markLive(o) { if (o) o.userData.live = true; return o; }
