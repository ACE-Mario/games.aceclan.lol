// The ACE Game Show Studio: the Game shows shelf (Big Board, ACE Summit, Spin & Solve, Hunted, Long Shot, Spotlight,
// Clan Trivia, ACE Punchline) played live on a 3D stage. Whoever walks up to the host desk puts a show on; it's an
// ordinary room of that game on the games server, so the website, Discord and the studio all play the same show.
// Everyone in the studio watches it on the LED wall; stepping up to a podium takes a seat. From the studio floor you
// can buzz in (B, the podium's button or the Buzz button), answer when it's your go (a small window docked under the
// wall: a text box, or a button per option), click clues and answers on the wall, vote (Punchline lets the whole
// audience vote) and spin the wheel. The host says a line at the big moments (captions, plus the recording once the
// voice booth has one). Full screen (G) opens the show's normal page over the studio, in sync with the same room.
//
// Shared state: server/games/studio.py (room "hangout-studio": which show is on, who asked for which podium). The show
// itself: the game's own room, joined as a watcher (server.py join {watch: true}) so walking in doesn't take a seat.

const V = new URL(import.meta.url).search;
const { SHOWS, ORDER, drawIdle, drawLobby, hexA } = await import("./studio/screens.js" + V);
const SET = await import("./studio/set.js" + V);

// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs): the LED wall holds still on one show's
// title card, the LED floor's light rays (a see-through glow, not a floor) are left out, and the host desk and podiums
// say which shows they put on (uses with games), since those worlds pick a show from a menu instead of this desk's panel.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);

const W = 32, D = 28, H = 10;
const STUDIO = "hangout-studio";
const PODIUMS = [[3.4, -0.6], [4.6, -2.7], [5.7, -4.8], [6.6, -6.9], [7.3, -9.0], [7.8, -11.1]];
const DESK = { x: -8.4, z: -5.6 };
const CENTRE = { x: -1.6, z: -6.2 };
const DAIS = { r: 2.9, h: 0.3 };
const WALL = { w: 13.6, h: 7.65, y: 5.05, z: -D / 2 + 0.36 };
// The lighting rig: high, and its back bar well forward of the LED wall, so from the floor and the audience the lamps
// and the bar sit above the wall's title bar and the ACE STUDIO sign instead of in front of them.
const TRUSS_Y = 9.4, TRUSS_BACK = -9.5, TRUSS_FRONT = -1.5;   // TRUSS_Y: the underside of the bars
const LAMPS = { turn: "#4dabf7", buzz: "#ffd43b", out: "#495057", locked: "#20c997", win: "#ffd43b" };
// Lighting moods. Kept slow and soft on purpose: colours fade over a second or two and the moving heads drift, so
// nothing ever flashes or strobes (people with photosensitive epilepsy play too).
const MOODS = {
  idle: { a: "#d88a4a", b: "#8a6ae0", speed: 0.05, led: "#f0a868" },
  tension: { a: "#c92a2a", b: "#5f3dc4", speed: 0.03, led: "#e03131" },
  reveal: { a: "#fff3bf", b: "#ffd43b", speed: 0.06, led: "#fff3bf" },
  right: { a: "#40c057", b: "#b2f2bb", speed: 0.06, led: "#40c057" },
  wrong: { a: "#e03131", b: "#862e9c", speed: 0.04, led: "#fa5252" },
  win: { a: "#ffd43b", b: "#ff922b", speed: 0.08, led: "#ffd43b" },
  dark: { a: "#1c1c3a", b: "#101020", speed: 0.03, led: "#343a60" },
};
// Each show's own colours (its idle lighting) and stage dressing (see dress() below).
const SETS = {
  bigboard: { a: "#1c3fd8", b: "#f6c453", led: "#4c6ef5" },
  summit: { a: "#1c3fa8", b: "#ff9f2e", led: "#ff9f2e" },
  spin: { a: "#4fa3ff", b: "#f783ac", led: "#ffd43b" },
  hunted: { a: "#c92a2a", b: "#1b2a6b", led: "#ff3b4f" },
  longshot: { a: "#0b7285", b: "#2ee6c8", led: "#2ee6c8" },
  spotlight: { a: "#5f3dc4", b: "#ffc56b", led: "#ffc56b" },
  trivia: { a: "#1f4fb8", b: "#e0b64a", led: "#3e7bfa" },
  punchline: { a: "#7a3aa8", b: "#d9a21b", led: "#d9a21b" },
};

export default {
  id: "studio",
  name: "Game Show Studio",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile;
    const me = () => kit.me();
    let inside = false;

    // ---- Live state ----------------------------------------------------------------------------------------------------
    const N = { studio: null, show: null, code: null, game: null, st: null, v: null, at: 0, cueSeen: null, err: "", named: "" };
    // the host's last line (see "The host's voice" below): declared up here because the screens draw while the room builds
    const host = { lines: {}, say: null, sayAt: 0, audio: null, missing: new Set(), lastAt: 0, n: 0 };
    const hostCaption = () => (host.say && performance.now() - host.sayAt < 8000 ? host.say : "");
    let mood = "idle", moodUntil = 0, baseMood = "idle", cheer = 0, lastSlots = [];
    const mix = { a: new THREE.Color(MOODS.idle.a), b: new THREE.Color(MOODS.idle.b), led: new THREE.Color(MOODS.idle.led), speed: 0.35 };

    function nameOf(pid) {
      if (pid == null) return "";
      const p = N.v && (N.v.players || []).find(q => q.id === pid);
      return p ? p.name : (N.st && N.st.people && N.st.people[pid]) || "Someone";
    }
    function hostName() {
      const v = N.v;
      const p = v && (v.players || []).find(q => q.id === v.host);
      return p ? p.name : (N.st && N.st.show ? N.st.show.by : "");
    }
    function clockLeft(v) {
      const S = SHOWS[N.game];
      const c = S && v && v.started ? S.clock(v) : null;
      if (!c || c.left == null) return null;
      return { left: Math.max(0, c.left - ui.since), total: c.total || c.left };
    }
    const showDef = () => (N.game ? SHOWS[N.game] : null);
    const live = () => N.v && N.v.started && showDef();


    // ---- The room ----------------------------------------------------------------------------------------------------
    kit.sky("#1e1612");
    SET.shell(kit, { W, D, H });
    const HEMI = mobile ? 1.5 : 1.0;
    const hemi = kit.light({ type: "hemi", color: "#ffdcb8", ground: "#2a1810", intensity: HEMI });
    kit.light({ type: "sun", color: "#ffd6a0", intensity: 0.45, x: -6, y: 18, z: 10, target: [0, 0, -4], shadow: true, shadowSize: 18 });
    // The room's two live lights (STYLE.md): the LED wall's spill, which takes each show's colour, and the stage wash,
    // which slowly takes the lighting mood's colour. Everything else is a baked lamp with a fitting you can see.
    const wallGlow = kit.light({ type: "point", color: "#7048e8", intensity: 12, distance: 16, x: 0, y: 4, z: -D / 2 + 3, important: true, live: true });
    const wash = kit.light({ type: "point", color: "#9775fa", intensity: mobile ? 8 : 11, distance: 15, decay: 1.4, x: CENTRE.x + 1.5, y: 6.5, z: CENTRE.z + 1, important: true, live: true });
    // Warm key lights: two fresnels on the rig's front bar (drawn with the rig below), one on the host desk, one on the
    // podiums
    const KEYS = [{ x: -6.4, aim: [DESK.x, 1, DESK.z] }, { x: 6.4, aim: [5.6, 1, -5.6] }];
    for (const k of KEYS) kit.lamp({ x: k.x, y: TRUSS_Y - 0.7, z: TRUSS_FRONT, color: "#ffe2bc", intensity: 46, distance: 16, decay: 1.2, cone: { target: k.aim, angle: 0.42, penumbra: 0.7 } });

    const hall = kit.engine.hasArea && kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.door({ to: hall, id: "studio.main", x: 0, z: D / 2, facing: Math.PI, color: "#a78bfa" });
    kit.spawn({ x: 0, z: D / 2 - 3, facing: Math.PI });

    // An ON AIR sign over the door:
    // lit a steady red while a show is on (no blinking), dark when it's off
    let airOn = false;
    kit.rbox({ x: 0, y: 4.6 - 0.45, z: D / 2 - 0.13, w: 2.7, h: 0.9, d: 0.22, r: 0.07, color: "#2a1e18", shadow: false });   // the lightbox it sits in
    const onAir = kit.canvas({ w: 2.4, h: 0.7, px: 600, transparent: true, x: 0, y: 4.6, z: D / 2 - 0.25, ry: Math.PI, draw: (g, w, h) => {
      g.fillStyle = airOn ? "#b3121f" : "#1a0d10";
      g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 30); g.fill();
      g.lineWidth = 6; g.strokeStyle = airOn ? "#e8666a" : "#3a1b20"; g.stroke();
      g.font = "700 120px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = airOn ? "#fff5f5" : "#4a2a30";
      g.fillText(airOn ? "ON AIR" : "OFF AIR", w / 2, h / 2 + 4);
    } });

    // ---- LED floor and stage -------------------------------------------------------------------------------------------
    const ledMats = [];                                   // every LED strip: they take the lighting mood's colour
    const led = (w, h, d, x, y, z, ry = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
      m.position.set(x, y, z); m.rotation.y = ry;
      kit.add(m);
      ledMats.push(m.material);
      return m;
    };
    let floorMood = MOODS.idle;
    // the stage: a low matte deck with a soft rounded edge, the LED floor drawn over it
    const deck = new THREE.Mesh(kit.pk.lathe([[0, 0], [8.24, 0], [8.3, 0.012], [8.26, 0.024], [0, 0.024]], 72), SET.matte(kit, "#3a2418", { roughness: 0.82 }));
    deck.position.set(CENTRE.x + 1.5, -0.016, CENTRE.z + 0.6);
    deck.receiveShadow = true;
    kit.add(deck);
    const stageFloor = kit.canvas({ w: 17, h: 17, px: mobile ? 512 : 1024, x: CENTRE.x + 1.5, y: 0, z: CENTRE.z + 0.6, draw: (g, w, h, t) => drawFloor(g, w, h, t, floorMood) });
    stageFloor.mesh.rotation.set(-Math.PI / 2, 0, 0);
    stageFloor.mesh.position.y = 0.012;
    stageFloor.mesh.material.transparent = true;
    stageFloor.mesh.material.depthWrite = false;
    if (EXPORT) stageFloor.mesh.userData.aceSkip = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(8.2, 0.05, 8, 96), new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(CENTRE.x + 1.5, 0.03, CENTRE.z + 0.6);
    kit.add(ring);
    ledMats.push(ring.material);

    // ---- The LED wall ------------------------------------------------------------------------------------------------
    // the LED wall in a chunky rounded bezel, on two thick walnut legs with feet
    kit.rbox({ x: 0, z: WALL.z - 0.24, y: WALL.y - WALL.h / 2 - 0.38, w: WALL.w + 0.8, d: 0.34, h: WALL.h + 0.76, r: 0.1, color: "#1e1814" });
    kit.model({ x: 0, z: WALL.z - 0.1, parts: [-1, 1].flatMap(sx => [
      { x: sx * (WALL.w / 2 + 0.55), y: 0, z: 0, w: 0.4, h: WALL.y + WALL.h / 2 + 0.4, d: 0.56, r: 0.08, color: SET.C.walnut },
      { x: sx * (WALL.w / 2 + 0.55), y: 0, z: 0.05, w: 0.62, h: 0.3, d: 0.8, r: 0.08, color: SET.C.walnutDark },
    ]) });
    led(WALL.w + 0.7, 0.06, 0.06, 0, WALL.y + WALL.h / 2 + 0.35, WALL.z - 0.05);
    led(WALL.w + 0.7, 0.06, 0.06, 0, WALL.y - WALL.h / 2 - 0.35, WALL.z - 0.05);
    const ui = { me: me().id, zones: [], hover: null, since: 0, name: pid => nameOf(pid), hostName: () => hostName(), clockLeft: v => clockLeft(v) };
    let zones = [];
    const PX = mobile ? 960 : 1440;
    const wall = kit.canvas({ w: WALL.w, h: WALL.h, px: PX, x: 0, y: WALL.y, z: WALL.z, draw: (g, w, h, t) => drawWall(g, w, h, t) });
    wall.mesh.material.toneMapped = true;                    // bright tiles stay readable instead of blooming out
    if (EXPORT) { wall.t = 2; wall.redraw(); }
    // over the wall, in front of its frame (the frame's top is at 9.23 m, the ceiling at 10 m): a lit sign box, not a neon
    // tube (no glow halo), its light baked onto the valance round it
    kit.rbox({ x: 0, y: 9.6 - 0.38, z: WALL.z + 0.02, w: 4.5, h: 0.76, d: 0.18, r: 0.07, color: "#2a1e18", shadow: false });
    kit.text({ text: "ACE STUDIO", x: 0, y: 9.6, z: WALL.z + 0.115, w: 4.2, h: 0.62, size: 150, color: "#d6ccff", lit: true });
    kit.lamp({ x: 0, y: 9.4, z: WALL.z + 0.7, color: "#b197fc", intensity: 3, distance: 5, decay: 1.6 });

    // The side screens: everyone's scores on the left, the host's line on the right
    const sideL = kit.canvas({ w: 5.2, h: 2.9, px: 760, x: -11.6, y: 4.6, z: -10.6, ry: 0.55, draw: (g, w, h) => drawScores(g, w, h) });
    const sideR = kit.canvas({ w: 5.2, h: 2.9, px: 760, x: 11.6, y: 4.6, z: -10.6, ry: -0.55, draw: (g, w, h) => drawHostScreen(g, w, h) });
    for (const s of [sideL, sideR]) {
      const fr = new THREE.Mesh(SET.rbox(kit, 5.6, 3.3, 0.22, 0.08), SET.matte(kit, SET.C.walnutDark));
      fr.position.copy(s.mesh.position); fr.rotation.y = s.mesh.rotation.y; fr.translateZ(-0.12);
      kit.add(fr);
    }


    // ---- Truss and moving heads ------------------------------------------------------------------------------------------
    // The rig: a chunky box truss (rounded chords, cross pieces), with moving heads hanging under it. The heads' bodies
    // and the truss never move, so they're one baked model; only the lenses take the mood's colours. The stage wash (a
    // live light) does the lighting. (Dec 29: the see-through beam cones under the heads are gone. They were additive
    // glow shapes that washed pale stripes over the LED wall from the cameras and the floor: hangout/STYLE.md says no
    // glow halos.)
    const HEAD_Y = TRUSS_Y - 0.1 - 0.25;                    // the lamp body's centre: it hangs from a clamp under the truss
    const heads = [];
    const headSpots = [-9, -3, 3, 9].map(x => [x, TRUSS_BACK]).concat([-9, -3, 3, 9].map(x => [x, TRUSS_FRONT]));
    const T = "#3a3432", TH = "#5a524c", HEAD = "#26232a";
    const rigParts = [];
    for (const z of [TRUSS_BACK, TRUSS_FRONT]) {
      for (const dy of [0, 0.3]) for (const dz of [-0.14, 0.14]) rigParts.push({ x: 0, y: TRUSS_Y + dy, z: z + dz, w: 26.3, h: 0.1, d: 0.1, r: 0.03, color: TH });
      for (let x = -12.5; x <= 12.5; x += 1) rigParts.push({ x, y: TRUSS_Y, z, w: 0.08, h: 0.4, d: 0.36, r: 0.02, color: T });
    }
    for (const x of [-12.8, 12.8]) {
      for (const dy of [0, 0.3]) for (const dx of [-0.14, 0.14]) rigParts.push({ x: x + dx, y: TRUSS_Y + dy, z: (TRUSS_BACK + TRUSS_FRONT) / 2, w: 0.1, h: 0.1, d: TRUSS_FRONT - TRUSS_BACK + 0.4, r: 0.03, color: TH });
      for (let z = TRUSS_BACK + 1; z < TRUSS_FRONT; z += 1) rigParts.push({ x, y: TRUSS_Y, z, w: 0.36, h: 0.4, d: 0.08, r: 0.02, color: T });
      rigParts.push({ shape: "cyl", r: 0.03, h: H - TRUSS_Y - 0.4, sides: 8, x, y: TRUSS_Y + 0.4, z: (TRUSS_BACK + TRUSS_FRONT) / 2, color: T });   // hung from the ceiling
    }
    headSpots.forEach(([x, z]) => {
      rigParts.push({ shape: "cyl", r: 0.08, h: 0.14, sides: 12, x, y: HEAD_Y + 0.22, z, color: T });                           // clamp
      rigParts.push({ x, y: HEAD_Y + 0.12, z, w: 0.7, h: 0.1, d: 0.3, r: 0.04, color: HEAD });                                  // yoke top
      for (const s of [-1, 1]) rigParts.push({ x: x + s * 0.32, y: HEAD_Y - 0.22, z, w: 0.08, h: 0.38, d: 0.24, r: 0.03, color: HEAD });   // yoke arms
      rigParts.push({ shape: "lathe", points: [[0.18, -0.24], [0.25, -0.2], [0.27, 0.06], [0.2, 0.12], [0, 0.12]], sides: 18, x, y: HEAD_Y, z, color: HEAD });
    });
    // the two warm key-light fresnels (lit above with kit.lamp), tilted at what they light
    for (const k of KEYS) {
      rigParts.push({ shape: "cyl", r: 0.08, h: 0.14, sides: 12, x: k.x, y: TRUSS_Y - 0.12, z: TRUSS_FRONT, color: T });
      rigParts.push({ x: k.x, y: TRUSS_Y - 0.72, z: TRUSS_FRONT, w: 0.36, h: 0.5, d: 0.46, r: 0.06, color: "#2e2a2a", rx: 0.5 });
    }
    kit.model({ shadow: false, parts: rigParts });
    for (const k of KEYS) kit.ball({ x: k.x, y: TRUSS_Y - 0.62, z: TRUSS_FRONT - 0.24, r: 0.13, detail: 2, material: kit.glow("#ffe2bc", 1) });
    headSpots.forEach(([x, z], i) => {
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.185, 18), new THREE.MeshBasicMaterial({ color: "#fff", toneMapped: false }));
      lens.rotation.x = Math.PI / 2; lens.position.set(x, HEAD_Y - 0.242, z);
      kit.add(lens);
      heads.push({ lens, odd: i % 2 });
    });


    // ---- The podiums ---------------------------------------------------------------------------------------------------
    const podiums = PODIUMS.map(([x, z], i) => podium(kit, x, z, i, led));
    podiums.forEach((p, i) => {
      p.take = kit.use({ x: p.stand.x, z: p.stand.z, r: 1.25, label: `Step up to podium ${i + 1}`, onUse: () => takePodium(i) });
      if (EXPORT) p.take.games = ORDER.slice();
      p.buzzUse = kit.use({ x: p.stand.x, z: p.stand.z, r: 0, label: "BUZZ IN!", onUse: () => buzz() });
      kit.click(p.button, () => { if (mySlot() === i) buzz(); else takePodium(i); });
    });

    // ---- The host desk -------------------------------------------------------------------------------------------------
    const desk = hostDesk(kit, DESK.x, DESK.z);
    const deskUse = kit.use({ x: desk.stand.x, z: desk.stand.z, r: 1.6, label: "Host desk", onUse: () => openDesk() });
    if (EXPORT) deskUse.games = ORDER.slice();

    // ---- The centrepiece: the wheel (Spin & Solve) or the ACE hologram ---------------------------------------------------
    kit.model({ x: CENTRE.x, z: CENTRE.z, parts: [{ shape: "lathe", sides: 64, color: "#3a2418", matOpts: { roughness: 0.8 },
      points: [[0, 0], [DAIS.r, 0], [DAIS.r, DAIS.h - 0.06], [DAIS.r - 0.04, DAIS.h - 0.01], [DAIS.r - 0.1, DAIS.h], [0, DAIS.h]] }] });
    const daisRim = new THREE.Mesh(new THREE.TorusGeometry(DAIS.r - 0.03, 0.05, 8, 64), SET.matte(kit, SET.C.brass, SET.METAL));

    daisRim.rotation.x = -Math.PI / 2; daisRim.position.set(CENTRE.x, DAIS.h - 0.01, CENTRE.z);
    kit.add(daisRim);
    kit.block({ x: CENTRE.x, z: CENTRE.z, w: DAIS.r * 2, d: DAIS.r * 2, h: 4 });        // the set piece on it isn't for climbing
    const daisRing = new THREE.Mesh(new THREE.TorusGeometry(DAIS.r - 0.05, 0.035, 6, 80), new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
    daisRing.rotation.x = -Math.PI / 2; daisRing.position.set(CENTRE.x, DAIS.h + 0.01, CENTRE.z);
    kit.add(daisRing);
    ledMats.push(daisRing.material);
    const holo = hologram(kit, CENTRE.x, CENTRE.z);
    let wheel = null;                                        // made the first time Spin & Solve is on
    const sets = {};                                         // each show's stage dressing, made the first time it's on
    function dress(game) {
      if (game && !sets[game] && DRESS[game]) {
        const g = new THREE.Group();
        g.userData.blocks = [];
        const solid = (x, z, w, d) => g.userData.blocks.push(kit.block({ x, z, w, d, h: 4 }));
        DRESS[game](kit, g, solid);
        // matte like the rest of the set (STYLE.md: no gloss): metal at most a little metallic, nothing shiny
        g.traverse(o => {
          const m = o.isMesh && o.material;
          if (m && m.isMeshStandardMaterial && !m.transparent && !m.map && (m.metalness > 0.35 || m.roughness < 0.55)) {
            o.material = SET.matte(kit, "#" + m.color.getHexString(), { metalness: Math.min(0.35, m.metalness), roughness: Math.max(0.55, m.roughness) });
          }
        });
        kit.add(SET.moving(g));                                // it comes and goes with its show: never baked

        sets[game] = g;
      }
      for (const [k, g] of Object.entries(sets)) {
        g.visible = k === game;
        for (const b of g.userData.blocks) b.h = g.visible ? 4 : -1;     // a hidden set piece doesn't block anyone
      }
    }

    // ---- The audience ----------------------------------------------------------------------------------------------------
    const crowd = SET.seating(kit);
    crowd.seats.forEach((st, i) => {
      kit.seat({ x: st.x, z: st.z - 0.05, h: st.h, facing: Math.PI, r: st.row === 0 ? 0.75 : 0.5, label: "Take a seat in the audience", onUse: () => sitIn(st) });
      st.i = i;
    });
    for (const im of crowd.meshes) kit.click(im, hit => sitIn(crowd.seats[hit.instanceId]));
    function sitIn(st) {
      if (!st) return;
      const who = kit.people().find(o => Math.hypot(o.x - st.x, o.z - (st.z - 0.05)) < 0.3);
      if (who) { kit.toast(`${who.name || "Someone"} is sitting there.`); return; }
      kit.teleport({ x: st.x, z: st.z - 0.05, facing: Math.PI });
      const pl = window.hangout && window.hangout.player;
      if (pl) pl.y = st.y;                                 // up on the riser (teleport puts you on the floor)
      setTimeout(() => kit.emote("sit"), 30);
    }

    // ---- Around the stage: cameras, the sound desk, the APPLAUSE sign, the Hall of Fame, posters, the green room ------
    const CAMS = [
      { label: "CAM 1", name: "Camera 1: the stage", x: 0.9, z: 3.6, aim: [-1, 3.2, -12], view: { x: 0.9, y: 1.85, z: 3.4, look: [-0.8, 3.4, -12], fov: 52 } },
      { label: "CAM 2", name: "Camera 2: the podiums", x: -1.9, z: 0.4, aim: [5.6, 1.4, -6.2], view: { x: -1.6, y: 1.7, z: 0.1, look: [5.6, 1.35, -6.2], fov: 44 } },
      { label: "CAM 3", name: "Camera 3: the host", x: -3.4, z: -2.0, aim: [-8.4, 1.4, -5.6], view: { x: -3.7, y: 1.75, z: -2.2, look: [-8.4, 1.35, -5.6], fov: 40 } },
    ];
    const tvCams = CAMS.map(c => SET.tvCamera(kit, c));
    const crane = SET.jib(kit, { x: 11.0, z: 3.4, toward: [0, -6] });
    CAMS.push({ label: "CRANE", name: "Camera 4: the crane", view: { x: 5.6, y: 6.6, z: 0.2, look: [-1.4, 1.2, -7.5], fov: 56 } });
    tvCams.forEach((c, i) => kit.click(c.group, () => viewCam(i)));
    kit.click(crane.group, () => viewCam(3));

    const desk2 = SET.soundDesk(kit, { x: -11.2, z: 2.4, look: [-1, -6], monitors: [wall.mesh.material.map, sideL.mesh.material.map],
      onPad: id => playCue(id), onHouse: id => setHouse(id) });
    kit.use({ x: desk2.stand.x, z: desk2.stand.z, r: 1.4, label: "Sound desk", onUse: () => openSoundDesk() });
    const applause = SET.applauseSign(kit, { x: 0, y: 8.3, z: TRUSS_FRONT + 0.2, hangTo: TRUSS_Y });

    const showList = ORDER.map(k => ({ id: k, title: SHOWS[k].title, color: SHOWS[k].color, blurb: SHOWS[k].blurb }));
    const cabinet = SET.hallOfFame(kit, { x: -W / 2 + 0.68, z: -2, ry: Math.PI / 2, shows: showList, onPick: id => openHall(id) });
    kit.use({ x: cabinet.stand.x, z: cabinet.stand.z, r: 1.6, label: "Hall of Fame", onUse: () => openHall() });
    // [x, z, ry]: on the side walls between the pilasters, and (shows 7 and 8) on the back wall either side of the door
    const side = (sx, z) => [sx * (W / 2 - 0.12), z, -sx * Math.PI / 2];
    const POSTERS = [side(-1, -6), side(-1, 6), side(-1, 10), side(1, -6), side(1, 6), side(1, 10), [-6.5, D / 2 - 0.12, Math.PI], [6.5, D / 2 - 0.12, Math.PI]];
    const posterWall = new THREE.Group();
    kit.add(posterWall);
    showList.forEach((sh, i) => {
      const [x, z, ry] = POSTERS[i];
      const p = SET.poster(kit, { x, y: 3.9, z, ry, show: sh, parent: posterWall });
      kit.click(p.mesh, () => openHall(sh.id));
    });
    SET.mergeStatic(kit, posterWall);                    // the six frames and lights: a few meshes, not two dozen
    SET.greenRoom(kit, { x0: W / 2 - 4.6, x1: W / 2 - 0.15, z0: -7.2, z1: 2.4, onLook: () => document.getElementById("lookBtn")?.click() });

    // ---- The studio HUD (a small card on the right while you're in here) ---------------------------------------------------
    const hud = makeHud();

    function connectStudio() {
      if (N.studio) return;
      if (!kit.solo) loadShowtime();                        // (a game page plays its own show sounds)
      const s = N.studio = kit.live.connect();
      N.named = me().name || "Guest";
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: STUDIO }, r => {
        if (r && r.error) { N.err = "The studio isn't on this games server yet (it needs a restart)."; hud.render(); }
      }));
      s.on("state", st => { N.st = st; onStudio(); });
      s.on("connect_error", () => { N.err = "The games server is offline, so shows can't run right now."; hud.render(); });
    }
    function studioAct(type, data = {}) {
      return new Promise(resolve => {
        if (!N.studio || !N.studio.connected) { kit.toast("The studio isn't connected to the games server."); return resolve(false); }
        N.studio.timeout(6000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 4000); return resolve(false); }
          resolve(true);
        });
      });
    }
    function onStudio() {
      N.err = "";
      const cue = N.st.cue;
      if (cue && cue.n !== cueSeen) {
        if (cueSeen !== null) runCue(cue);                // (walking in doesn't replay the last one)
        cueSeen = cue.n;
      } else if (!cue) cueSeen = 0;
      house.want = HOUSE_LEVEL[N.st.house] ?? 1;
      if (desk2) desk2.set({ house: N.st.house || "show" });
      const show = N.st.show;
      if (!show) closeShow();
      else if (show.room !== N.code) openShow(show);
      refresh();
    }
    function openShow(show) {
      closeShow();
      N.code = show.room;
      N.game = show.game;
      N.cueSeen = null;
      const s = N.show = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: show.room, watch: true }, r => {
        if (r && r.error) {
          if (/no room/i.test(r.error)) studioAct("gone", { room: show.room });
          else kit.toast(r.error, 4000);
        }
      }));
      s.on("state", v => onShow(v));
    }
    function closeShow() {
      if (N.show) { N.show.disconnect(); N.show = null; }
      N.code = null; N.game = null; N.v = null;
      if (wheel) wheel.group.visible = false;
      holo.group.visible = true;
      if (answerP) answerP.close();
    }
    function showAct(type, data = {}) {
      if (!N.show || !N.show.connected) { kit.toast("Not connected to the show yet."); return; }
      N.show.timeout(6000).emit("action", { type, ...data }, (err, r) => {
        if (err) kit.toast("The games server didn't answer.");
        else if (r && r.error) kit.toast(r.error, 3500);
      });
    }

    function onShow(v) {
      const prev = N.v;
      N.v = v;
      N.at = performance.now();
      ui.since = 0;
      ui.me = me().id;
      const S = showDef();
      if (!S) return;
      // Sounds and lights for what just happened, and the host's line for it
      if (prev && prev.started && v.started && inside && !focusP) {
        for (const e of S.events(prev, v, ui) || []) fire(e);
      }
      if (inside && !focusP) hostMoments(prev, v);
      if (!prev && !v.started) hostSay("lobby", "lobby");   // walking in on a show that's waiting to start
      if (v.cues) playCues(v.cues);
      baseMood = !v.started ? "idle" : v.phase === "buzz" || v.phase === "answer" || (v.phase === "toss" && v.toss && v.toss.buzz != null) ? "tension" : baseMood === "tension" ? "idle" : baseMood;
      if (N.game === "spin") syncWheel(v);
      refresh();
    }
    function playCues(cues) {
      const top = cues.length ? cues[cues.length - 1].n : 0;
      if (N.cueSeen === null || top < N.cueSeen) {
        N.cueSeen = top;
        const last = cues[cues.length - 1];
        if (last && last.light) baseMood = last.light === "right" || last.light === "wrong" ? "idle" : last.light;
        return;
      }
      cues.filter(c => c.n > N.cueSeen).forEach(c => {
        if (c.light) {
          if (c.light === "right" || c.light === "wrong" || c.light === "win") fire({ light: c.light, cheer: c.light === "right" ? 1 : c.light === "win" ? 2 : 0 });
          else baseMood = c.light;
        }
        if (c.sound && inside && !focusP) String(c.sound).split(",").forEach((n, i) => setTimeout(() => sound(n.trim()), i * 350));
      });
      N.cueSeen = top;
    }
    function fire(e) {
      if (e.sound) sound(e.sound);
      if (e.light) {
        if (["right", "wrong", "win", "reveal"].includes(e.light)) { mood = e.light; moodUntil = performance.now() + (e.light === "win" ? 5000 : 2400); }
        else baseMood = e.light;
      }
      if (e.cheer) { cheer = Math.max(cheer, e.cheer); if (e.cheer > 1) sound("applause"); }
    }
    function sound(name) {
      if (!inside || focusP || kit.solo) return;          // a game page's 3D view: the page plays its own sounds
      if (window.AceShow) window.AceShow.sound(name); else window.AceFX?.sound?.(name);
    }

    // ---- The host's voice --------------------------------------------------------------------------------------------------
    // Every show on the shelf has host lines (gameshows/<show>/voice/lines.json, the voice booth's format: [{id, text}],
    // ids like "right_2") and, once recorded, voice/<id>.ogg next to them. The studio's host says a fitting line at the
    // big moments: the show going on, the start, right and wrong answers, the end. The words show on the right-hand
    // screen and the HUD card as a caption; the recording plays when there is one (a show without recordings is
    // captions only). Everyone in the studio picks the same line (chosen from the show's room code and the moment), so
    // a room full of people hears one host, not a choir.
    const voiceDir = game => `${window.AcePaths ? AcePaths.path(game) : `../gameshows/${game}/`}voice/`;
    function hostLines(game) {
      if (!host.lines[game]) {
        host.lines[game] = fetch(voiceDir(game) + "lines.json", { cache: "no-cache" })
          .then(r => (r.ok ? r.json() : [])).then(l => (Array.isArray(l) ? l : [])).catch(() => []);
      }
      return host.lines[game];
    }
    /** The host says a line for this moment: kinds are tried in order ("right", then "all_right"...). */
    async function hostSay(kinds, moment = "") {
      const game = N.game, code = N.code;
      if (!game || !inside || focusP || kit.solo) return;  // (full screen: the show's own page has its host)
      const now = performance.now();
      if (now - host.lastAt < 5000) return;                // one line at a time, never chattering
      host.lastAt = now;
      const lines = await hostLines(game);
      if (N.game !== game) return;
      for (const kind of [].concat(kinds)) {
        const pool = lines.filter(l => l && l.id && (l.id === kind || new RegExp(`^${kind}_\\d+$`).test(l.id)));
        if (!pool.length) continue;
        let h = 0;                                         // the same pick on every screen: hash the room and the moment
        for (const ch of `${code}|${kind}|${moment}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        const line = pool[h % pool.length];
        host.say = line.text; host.sayAt = now; host.n++;
        sideR.redraw(); hud.render();
        playLine(game, line.id);
        return;
      }
      host.lastAt = 0;                                     // nothing fitting: don't block the next moment
    }
    function playLine(game, id) {
      const key = `${game}/${id}`;
      if (host.missing.has(key) || (window.AceFX && AceFX.muted)) return;
      try { if (host.audio) host.audio.pause(); } catch { /* fine */ }
      const a = host.audio = new Audio(voiceDir(game) + encodeURIComponent(id) + ".ogg");
      a.volume = 0.9;
      a.addEventListener("error", () => host.missing.add(key), { once: true });   // not recorded yet: caption only
      a.play().catch(() => { /* not recorded, or autoplay blocked before the first click: the caption still shows */ });
    }
    /** The big moments of any show, from two of its states in a row (each show's own events() does the sounds). */
    function hostMoments(prev, v) {
      if (!prev || !v) return;
      if (!prev.started && v.started) return hostSay("open", "open");
      if (!v.started) return;
      if (v.phase === "done" && prev.phase !== "done") return hostSay(["end_win", "end"], "end");
      if (N.game === "trivia") {                           // Trivia's lines are about the whole room: all right, or nobody
        if (v.phase !== "reveal" || prev.phase === "reveal") return;
        const ans = (v.board || []).filter(r => r.answered), right = ans.filter(r => (r.gained || 0) > 0);
        if (ans.length && right.length === ans.length) return hostSay("all_right", `${v.index}`);
        if (ans.length && !right.length) return hostSay("none_right", `${v.index}`);
        return;
      }
      const right = { bigboard: ["right"], summit: ["right"], spin: ["solved"], hunted: ["home"], longshot: ["best"], spotlight: ["finish"], punchline: ["reveal"] };
      const wrong = { bigboard: ["wrong"], summit: ["wrong"], spin: ["wrong_letter"], hunted: ["caught"] };
      const S = showDef();
      for (const e of (S && S.events(prev, v, ui)) || []) {
        const n = `${v.index ?? ""}.${v.round ?? ""}.${(v.log || []).length}`;
        if (e.light === "right" || e.light === "win") return hostSay(right[N.game] || ["right"], n);
        if (e.light === "wrong" && wrong[N.game]) return hostSay(wrong[N.game], n);
      }
    }

    // ---- The sound desk and the house lights ---------------------------------------------------------------------------
    let cueSeen = null;
    const HOUSE_LEVEL = { up: 1.45, show: 1, down: 0.5 };
    const house = { now: 1, want: 1 };
    async function playCue(id) {
      desk2.set({ pressed: id });
      if (!await studioAct("sfx", { name: id })) desk2.set({ pressed: null });
    }
    async function setHouse(id) {
      if (await studioAct("house", { mode: id })) sound("lockin");
    }
    function runCue(cue) {
      desk2.set({ pressed: cue.name });
      if (cue.name === "applause" || cue.name === "fanfare") { applause.lit(true); applauseUntil = performance.now() + 3200; cheer = Math.max(cheer, 1.6); }
      if (cue.name === "correct") cheer = Math.max(cheer, 0.8);
      if (cue.name === "reveal" || cue.name === "correct" || cue.name === "wrong") fire({ light: cue.name === "correct" ? "right" : cue.name });
      if (!inside) return;
      if (cue.name === "drumroll" || cue.name === "rimshot") deskSound(cue.name);
      else sound(cue.name);
    }
    let applauseUntil = 0;
    function openSoundDesk() {
      const p = kit.panel({ title: "Sound desk", html: `
        <div class="st-desk2">
          <p>Everyone in the studio hears these, and the audience joins in.</p>
          <div class="st-pads">${SET.PADS.map(q => `<button type="button" class="btn" data-pad="${q.id}" style="--c:${q.color}">${q.label}</button>`).join("")}</div>
          <h4>House lights</h4>
          <div class="st-house">${SET.HOUSE.map(q => `<button type="button" class="btn ${(N.st && N.st.house || "show") === q.id ? "primary" : "ghost"}" data-house="${q.id}">${q.label}</button>`).join("")}</div>
        </div>` });
      p.el.querySelectorAll("[data-pad]").forEach(b => b.addEventListener("click", () => playCue(b.dataset.pad)));
      p.el.querySelectorAll("[data-house]").forEach(b => b.addEventListener("click", async () => {
        await setHouse(b.dataset.house);
        p.el.querySelectorAll("[data-house]").forEach(x => { x.classList.toggle("primary", x === b); x.classList.toggle("ghost", x !== b); });
      }));
    }
    // Two cues the shared show kit doesn't have, made here in the browser like the rest
    let actx = null;
    function deskSound(name) {
      if (window.AceFX && window.AceFX.muted) return;
      try {
        actx = actx || new (window.AudioContext || window.webkitAudioContext)();
        if (actx.state === "suspended") actx.resume();
        const t0 = actx.currentTime + 0.02;
        const noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.3, actx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        const hit = (at, dur, vol, freq, type = "bandpass") => {
          const src = actx.createBufferSource(); src.buffer = noiseBuf;
          const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.9;
          const g = actx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
          src.connect(f).connect(g).connect(actx.destination); src.start(at); src.stop(at + dur + 0.02);
        };
        const tone = (at, dur, vol, freq) => {
          const o = actx.createOscillator(); o.frequency.setValueAtTime(freq, at); o.frequency.exponentialRampToValueAtTime(freq * 0.5, at + dur);
          const g = actx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
          o.connect(g).connect(actx.destination); o.start(at); o.stop(at + dur + 0.02);
        };
        if (name === "drumroll") {                         // a snare roll that swells, then a crash
          for (let i = 0; i < 46; i++) { const k = i / 46; hit(t0 + i * 0.045, 0.06, 0.05 + k * 0.12, 1800); }
          hit(t0 + 2.1, 1.2, 0.22, 5000, "highpass"); tone(t0 + 2.1, 0.35, 0.3, 90);
        } else {                                          // ba-dum-tss
          tone(t0, 0.12, 0.35, 180); hit(t0, 0.1, 0.12, 1800);
          tone(t0 + 0.2, 0.18, 0.4, 110);
          hit(t0 + 0.42, 0.7, 0.16, 6000, "highpass");
        }
      } catch { /* sound is a nice-to-have */ }
    }

    // ---- Looking through the cameras ---------------------------------------------------------------------------------------
    let camMode = -1, camHold = null;
    function viewCam(i) {
      const c = CAMS[i];
      if (!c) return;
      camMode = i;
      camHold = kit.focus({ ...c.view, onExit: () => { camMode = -1; camHold = null; hud.render(); } });
      kit.toast(`${c.name}. Keys 1 to 4 switch cameras, Esc steps away.`, 3200);
      sound("lockin");
      hud.render();
    }
    function leaveCam() { if (camHold) { camHold.release(); camHold = null; } camMode = -1; hud.render(); }

    // ---- The Hall of Fame -------------------------------------------------------------------------------------------------
    let hallData = null, hallAt = 0;
    function fetchHall() {
      return new Promise(resolve => {
        if (hallData && performance.now() - hallAt < 60000) return resolve(hallData);
        if (!N.studio || !N.studio.connected) return resolve(null);
        N.studio.timeout(6000).emit("action", { type: "hall" }, (err, r) => {
          if (err || !r || r.error || !r.hall) return resolve(null);
          hallData = r.hall; hallAt = performance.now();
          resolve(hallData);
        });
      });
    }
    async function openHall(pick) {
      const first = pick || N.game || ORDER[0];
      const p = kit.panel({ title: "Hall of Fame", wide: true, html: `
        <div class="st-hall">
          <nav>${ORDER.map(k => `<button type="button" data-g="${k}" style="--c:${SHOWS[k].color}">${esc(SHOWS[k].title.replace(/^ACE /, ""))}</button>`).join("")}</nav>
          <section class="st-hall-body"><p class="st-hint">Looking up the records…</p></section>
        </div>` });
      const body = p.el.querySelector(".st-hall-body");
      const data = await fetchHall();
      const draw = g => {
        p.el.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.g === g));
        const S = SHOWS[g], rec = data && data[g];
        const canStart = !(N.st && N.st.show);
        let html = `<h3 style="color:${S.color}">${esc(S.title)}</h3><p class="st-blurb">${esc(S.blurb)}</p>`;
        if (!data) html += `<p class="st-hint">The records live on the games server, which needs a restart before the studio can show them.</p>`;
        else if (!rec) html += `<p class="st-hint">No records yet. Win a show and your name goes up here.</p>`;
        else {
          const label = rec.label || "points";
          const row = (a, b) => `<li><span>${esc(a)}</span><b>${esc(b)}</b></li>`;
          html += `<div class="st-hall-cols">`;
          html += `<div><h4>Best ${esc(label)}</h4><ol>${(rec.top || []).map(e => row(e.name, fmt(e.score))).join("") || "<li>None yet</li>"}</ol></div>`;
          html += `<div><h4>Most wins</h4><ol>${(rec.wins || []).map(e => row(e.name, `${e.wins} of ${e.played}`)).join("") || "<li>None yet</li>"}</ol></div>`;
          html += `<div><h4>Latest winners</h4><ol>${(rec.recent || []).map(e => row((e.names || []).join(" & "), fmt(e.score))).join("") || "<li>None yet</li>"}</ol></div>`;
          html += `</div><p class="st-hint">${rec.shows || 0} show${rec.shows === 1 ? "" : "s"} played${rec.low ? " · lowest score wins" : ""}${rec.jackpot ? ` · jackpot now ${fmt(rec.jackpot)}` : ""}</p>`;
        }
        if (canStart) html += `<button type="button" class="btn primary st-put">Put ${esc(S.title)} on</button>`;
        body.innerHTML = html;
        const put = body.querySelector(".st-put");
        if (put) put.addEventListener("click", () => { p.close(); if (!N.studio || !N.studio.connected) openDesk(); else startShow(g); });
      };
      p.el.querySelectorAll("nav button").forEach(b => b.addEventListener("click", () => draw(b.dataset.g)));
      draw(SHOWS[first] ? first : ORDER[0]);
    }
    const fmt = n => typeof n === "number" ? n.toLocaleString() : String(n ?? "");
    const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    // ---- Who stands where ---------------------------------------------------------------------------------------------
    function rows() {
      const v = N.v, S = showDef();
      if (!v || !S) return [];
      const r = v.started ? S.podiums(v, ui) : null;
      if (r) return r;
      return (v.players || []).filter(p => p.role === "player").map(p => ({ id: p.id, name: p.name, score: "Ready", lamp: p.online ? null : "out" }));
    }
    function slotsFor(list) {
      const slots = Array(PODIUMS.length).fill(null);
      const spots = (N.st && N.st.spots) || {};
      const rest = [];
      for (const r of list) {
        const i = spots[r.id];
        if (Number.isInteger(i) && i >= 0 && i < slots.length && !slots[i]) slots[i] = r; else rest.push(r);
      }
      for (const r of rest) { const i = slots.indexOf(null); if (i < 0) break; slots[i] = r; }
      return slots;
    }
    const mySlot = () => lastSlots.findIndex(r => r && r.id === me().id);
    async function takePodium(i) {
      if (!N.code) { kit.toast("No show is on. Walk up to the host desk to start one."); return; }
      const here = lastSlots[i];
      if (here && here.id !== me().id) { kit.toast(`${here.name} is at podium ${i + 1}.`); return; }
      const ok = await studioAct("podium", { i });
      if (!ok) return;
      const mine = (N.v && (N.v.players || []).find(p => p.id === me().id)) || {};
      if (mine.role !== "player") showAct("seat", { play: true });
      sound("lockin");
    }
    async function leavePodium() {
      await studioAct("podium", { i: null });
      if (N.v && !N.v.started) showAct("seat", { play: false });
    }
    function buzz() {
      const S = showDef();
      const a = S && N.v && N.v.started ? S.buzz(N.v, ui) : null;
      if (!a) { kit.toast("The buzzers aren't open."); return; }
      showAct(a[0], a[1]);
      sound("buzzer");
      const p = podiums[mySlot()];
      if (p) p.press = 1;
    }

    // ---- Refresh everything that depends on the state -------------------------------------------------------------------
    function refresh() {
      const v = N.v, S = showDef();
      const list = rows();
      const slots = slotsFor(list);
      lastSlots = slots;
      const mine = mySlot();
      const canBuzz = !!(S && v && v.started && S.buzz(v, ui));
      podiums.forEach((p, i) => {
        p.set(slots[i], S ? S.color : "#9775fa", slots[i] && slots[i].id === me().id);
        const atMine = i === mine;
        p.take.r = atMine && canBuzz ? 0 : 1.25;
        p.buzzUse.r = atMine && canBuzz ? 1.4 : 0;
        p.take.label = atMine ? (v && v.started ? `Podium ${i + 1}: you` : `Podium ${i + 1}: you're in`) : `Step up to podium ${i + 1}`;
        p.armed = canBuzz && atMine;
      });
      desk.set(N.st && N.st.show ? { title: S ? S.title : N.st.show.title, host: hostName(), color: S ? S.color : "#9775fa" } : null);
      if (airOn !== !!N.code) { airOn = !!N.code; onAir.redraw(); }
      if (S && S.color) wallGlow.color.set(S.color); else wallGlow.color.set("#7048e8");
      if (wheel) wheel.group.visible = N.game === "spin";
      holo.group.visible = !N.code;                          // with a show on, the hologram stood in front of the bottom of the big screen
      dress(N.game);
      wall.redraw();
      sideL.redraw();
      sideR.redraw();
      hud.render();
      maybeAnswer();
      // a game page's own 3D view (hangout/solo.js): who stands where, so it can put people at the podiums and the desk
      if (kit.solo && kit.solo.studio) kit.solo.studio({ slots, stands: podiums.map(p => p.stand), podiums: PODIUMS, desk: DESK, deskStand: desk.stand, host: v ? v.host : null, game: N.game, v, cams: CAMS, wall: WALL, centre: CENTRE });
    }

    // ---- Drawing the screens ------------------------------------------------------------------------------------------
    function drawWall(g, w, h, t) {
      g.W = w; g.H = h;
      zones = [];
      ui.zone = (x, y, zw, zh, action, data, hover) => zones.push({ x, y, w: zw, h: zh, action, data, hover });
      const S = showDef(), v = N.v;
      if (!S || !v) return drawIdle(g, t);
      if (!v.started) return drawLobby(g, S, v, ui, t);
      try { S.draw(g, v, ui, t); } catch (e) { console.warn("studio screen", e); }
    }
    function drawScores(g, w, h) {
      g.fillStyle = "#06081a"; g.fillRect(0, 0, w, h);
      const S = showDef();
      g.fillStyle = S ? S.color : "#9775fa"; g.fillRect(0, 0, w, 64);
      g.font = "700 40px Rajdhani, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillStyle = "#0b0b16";
      g.fillText(S ? "SCOREBOARD" : "TONIGHT IN THE STUDIO", 22, 34);
      const list = S ? rows() : ORDER.map(k => ({ name: SHOWS[k].title, score: "", color: SHOWS[k].color }));
      const rh = Math.min(76, (h - 84) / Math.max(1, list.length));
      list.slice(0, 10).forEach((r, i) => {
        const y = 80 + i * rh;
        g.fillStyle = i % 2 ? "rgba(255,255,255,.04)" : "rgba(255,255,255,.08)"; g.fillRect(12, y, w - 24, rh - 4);
        const px = Math.round(rh * 0.55);
        g.font = `700 ${px}px Rajdhani, sans-serif`;
        const sw = r.score ? g.measureText(String(r.score)).width : 0;
        g.textAlign = "right"; g.fillStyle = "#ffe066";
        g.fillText(r.score || "", w - 26, y + rh / 2);
        g.textAlign = "left";                              // the name gets what's left of the row, never running into the score
        g.fillStyle = r.color || (r.lamp ? LAMPS[r.lamp] || "#fff" : "#fff");
        fitText(g, r.name, 26, y + rh / 2, w - 52 - sw - 24, px);
      });
      if (S && !list.length) { g.font = "600 34px Rajdhani, sans-serif"; g.textAlign = "center"; g.fillStyle = "#aab3e8"; g.fillText("Step up to a podium to play", w / 2, h / 2); }
    }
    function drawHostScreen(g, w, h) {
      g.fillStyle = "#06081a"; g.fillRect(0, 0, w, h);
      const S = showDef(), v = N.v;
      g.fillStyle = S ? S.color : "#9775fa"; g.fillRect(0, 0, w, 64);
      g.font = "700 40px Rajdhani, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillStyle = "#0b0b16";
      g.fillText(S ? (hostName() ? `HOST: ${hostName().toUpperCase()}` : "HOST") : "ACE STUDIO", 22, 34);
      let line = "";
      const said = hostCaption();
      if (S && said) line = `“${said}”`;
      else if (!S) line = "No show on right now. The host desk (on the left of the stage) puts one on for everyone here.";
      else if (!v) line = "Connecting to the show…";
      else if (!v.started) line = v.result || `${S.title}: take a podium, then the host starts the show from the desk.`;
      else line = S.line(v) || "";
      g.font = "600 40px Rajdhani, sans-serif";
      const words = String(line).split(/\s+/);
      const lines = [];
      let cur = "";
      for (const wd of words) { const tt = cur ? cur + " " + wd : wd; if (g.measureText(tt).width > w - 60 && cur) { lines.push(cur); cur = wd; } else cur = tt; }
      if (cur) lines.push(cur);
      g.fillStyle = said && S ? "#ffe8a8" : "#fff"; g.textAlign = "center";
      lines.slice(0, 5).forEach((l, i) => g.fillText(l, w / 2, h / 2 + 30 + (i - (Math.min(5, lines.length) - 1) / 2) * 46));
    }
    kit.click(wall.mesh, hit => {
      if (!hit.uv) return;
      const px = hit.uv.x * wall.W, py = (1 - hit.uv.y) * wall.H;
      const z = zones.find(q => px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h);
      if (z) { sound("lockin"); showAct(z.action, z.data); }
    });
    kit.hover(wall.mesh, hit => {
      let hv = null;
      if (hit && hit.uv) {
        const px = hit.uv.x * wall.W, py = (1 - hit.uv.y) * wall.H;
        const z = zones.find(q => px >= q.x && px <= q.x + q.w && py >= q.y && py <= q.y + q.h);
        hv = z ? z.hover || null : null;
      }
      if (JSON.stringify(hv) !== JSON.stringify(ui.hover)) { ui.hover = hv; wall.redraw(); }
    });

    // ---- Spin & Solve's wheel -----------------------------------------------------------------------------------------
    const spinS = { rot: 0, seen: 0, anim: null, lastPeg: 0, tickAt: 0 };
    function syncWheel(v) {
      if (!v.wheel) return;
      if (!wheel) {
        wheel = makeWheel(kit, CENTRE.x, CENTRE.z, v.wheel);
        kit.click(wheel.disc, () => {
          if (SHOWS.spin.canSpin(N.v)) { showAct("spin", { power: 0.45 + Math.random() * 0.5 }); sound("whoosh"); }
          else kit.toast(N.v && N.v.turn === N.v.mySeat ? "Not now: spin when it's your turn to spin." : "It's not your turn to spin.");
        });
      }
      wheel.group.visible = true;
      const sp = v.spin;
      if (sp && sp.n !== spinS.seen) {
        spinS.seen = sp.n;
        const WEDGE = 360 / v.wheel.length;
        const target = ((-(sp.wedge - 0.5 + sp.offset) * WEDGE) % 360 + 360) % 360;
        const left = sp.seconds - 0.45 - sp.age;
        const cur = ((spinS.rot % 360) + 360) % 360;
        if (left <= 0.3) { spinS.rot = spinS.rot - cur + target; spinS.anim = null; }
        else {
          const turns = Math.round(3 + sp.power * 4);
          spinS.anim = { from: spinS.rot, delta: ((target - cur) % 360 + 360) % 360 + turns * 360, t0: performance.now(), dur: left * 1000, wedge: WEDGE };
        }
      }
    }

    // ---- Typing answers in the studio ---------------------------------------------------------------------------------
    // The answer window. It docks under the LED wall instead of covering the room (no dimmed, blurred backdrop), so
    // you can still read the wall, click it and see the podiums while you type or pick. Two kinds (screens.js answer()):
    // typed (a text box) and picked (a button per option, for multiple choice, votes and Hunted's three answers).
    let answerP = null, answerKey = "";
    function maybeAnswer() {
      const S = showDef(), v = N.v;
      const a = S && v && v.started ? S.answer(v, ui) : null;
      const key = a ? `${N.code}:${a.title}:${a.hint}` : "";
      if (!a) { if (answerP) answerP.close(); answerKey = ""; return; }
      if (answerP && answerKey === key) return;
      // the same kind of window as before: change what it says in place (no window closing and opening every question)
      if (answerP && answerP.kind === (a.choices ? "pick" : "type") && (a.keep || a.choices)) { answerKey = key; answerP.update(a); return; }
      if (!inside || focusP || kit.solo || (document.querySelector(".panel-wrap") && !answerP)) return;   // (a game page's 3D view: the page has the answer box)
      answerKey = key;
      openAnswer(a);
      hud.render();                                         // (its Answer button hides while the window is open)
    }
    function openAnswer(a) {
      let typingTimer = 0;
      const pick = !!a.choices;
      const p = answerP = kit.panel({ title: a.title, html: pick
        ? `<div class="st-answer"><p class="st-hint"></p><div class="st-choices"></div></div>`
        : `<form class="st-answer" autocomplete="off">
          <p class="st-hint"></p>
          <input maxlength="80" placeholder="Type your answer and press Enter" aria-label="Your answer">
          <div class="st-row"><button class="btn primary" type="submit">Answer</button><button class="btn ghost st-pass" type="button" hidden>Pass</button></div>
        </form>`, onClose: () => { if (answerP === p) answerP = null; clearTimeout(typingTimer); hud.render(); } });
      p.kind = pick ? "pick" : "type";
      dock(p);
      const current = () => { const S = showDef(); return S && N.v ? S.answer(N.v, ui) : null; };
      // fill in (or refresh) what the window says for answer a
      p.update = a => {
        const head = p.el.closest(".panel")?.querySelector("header h2");
        if (head) head.textContent = a.title || "";
        p.el.querySelector(".st-hint").textContent = a.hint || "";
        if (pick) {
          const box = p.el.querySelector(".st-choices");
          box.innerHTML = "";
          (a.choices || []).forEach((c, i) => {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "btn st-choice";
            b.textContent = typeof c === "string" ? c : c.label;
            b.disabled = !!(c && c.off);
            b.addEventListener("click", () => {
              const cur = current();
              if (!cur || !cur.pick) return;
              const [type, data] = cur.pick(i);
              sound("lockin");
              showAct(type, data);
              box.querySelectorAll("button").forEach(x => { x.disabled = true; x.classList.toggle("on", x === b); });
            });
            box.appendChild(b);
          });
        } else {
          const pass = p.el.querySelector(".st-pass");
          pass.hidden = !a.pass;
          pass.textContent = a.passLabel || "Pass";
        }
      };
      p.update(a);
      if (pick) return;
      const input = p.el.querySelector("input");
      setTimeout(() => input.focus(), 30);
      p.el.querySelector("form").addEventListener("submit", e => {
        e.preventDefault();
        const cur = current();
        const text = input.value.trim();
        if (!cur || !text) return;
        const [type, data] = cur.send(text);
        showAct(type, data);
        input.value = "";
        if (!cur.keep) p.close();
      });
      if (a.typing) input.addEventListener("input", () => {
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => { const cur = current(); if (cur && cur.typing) { const [type, data] = cur.typing(input.value); showAct(type, data); } }, 200);
      });
      p.el.querySelector(".st-pass").addEventListener("click", () => { const cur = current(); if (cur && cur.pass) { const [type, data] = cur.pass(); showAct(type, data); } input.focus(); });
    }
    /** Turn a Hangout window into the studio's docked answer window: no dimmed backdrop, sat at the bottom of the
     *  screen, and clicks outside it go through to the room (the LED wall stays clickable). */
    function dock(p) {
      const wrap = p.el.closest(".panel-wrap");
      if (wrap) wrap.classList.add("st-dock");
    }

    // ---- Full screen: the show's own page over the studio ----------------------------------------------------------------
    let focusP = null;
    function openFocus() {
      if (!N.code || !N.game) { kit.toast("No show is on right now."); return; }
      if (answerP) answerP.close();
      const S = showDef();
      const src = `${window.AcePaths ? AcePaths.path(N.game) : `../${encodeURIComponent(N.game)}/`}?room=${encodeURIComponent(N.code)}&embed=1`;
      const p = focusP = kit.panel({ title: S ? S.title : "Show", wide: true,
        html: `<iframe src="${src}" title="${(S ? S.title : "Show").replace(/"/g, "")}" allow="autoplay; clipboard-write; microphone"
          style="display:block;width:100%;height:100%;border:0;background:#05060f"></iframe>
          <button type="button" class="st-back">✕ Back to the studio</button>`,
        onClose: () => { if (focusP === p) focusP = null; hud.render(); setTimeout(maybeAnswer, 300); } });
      const box = p.el.closest(".panel");
      if (box) {
        Object.assign(box.style, { width: "100vw", height: "100dvh", maxHeight: "100dvh", borderRadius: "0", overflow: "hidden", border: "0" });
        const head = box.querySelector("header");
        if (head) head.style.display = "none";
      }
      Object.assign(p.el.style, { padding: "0", flex: "1", overflow: "hidden", position: "relative" });
      p.el.querySelector(".st-back").addEventListener("click", () => p.close());
      hud.render();
    }

    // ---- The host desk's menu ------------------------------------------------------------------------------------------
    function openDesk() {
      const show = N.st && N.st.show;
      if (!N.studio || !N.studio.connected) { kit.toast(N.err || "The studio isn't connected to the games server."); connectStudio(); return; }
      if (!show) return openPicker();
      const S = showDef();
      const leader = N.v && N.v.isHost;
      const p = kit.panel({ title: S ? S.title : show.title, html: `
        <div class="st-desk">
          <p>${leader ? "You're hosting. The show's controls (start, options, bots, the admin panel) are on its own page." : `Hosted by <b></b>. You can still open the show to play or watch.`}</p>
          <button class="btn primary st-open" type="button">${leader ? "Open the host controls" : "Open the show full screen"}</button>
          <button class="btn st-switch" type="button">Switch to another show</button>
          <button class="btn ghost st-end" type="button">End the show</button>
        </div>` });
      const b = p.el.querySelector("b");
      if (b) b.textContent = hostName();
      p.el.querySelector(".st-open").addEventListener("click", () => { p.close(); openFocus(); });
      p.el.querySelector(".st-switch").addEventListener("click", () => { p.close(); openPicker(); });
      p.el.querySelector(".st-end").addEventListener("click", async () => { p.close(); if (await studioAct("end")) kit.toast("The show's over. Thanks for watching!"); });
    }
    function openPicker() {
      const p = kit.panel({ title: "Put a show on", wide: true, html: `<div class="st-picker">${ORDER.map(k => {
        const S = SHOWS[k];
        return `<button type="button" class="st-show" data-g="${k}" style="--c:${S.color}"><b>${S.title}</b><span>${S.blurb}</span></button>`;
      }).join("")}</div><p class="st-note">Everyone in the studio sees it on the big screens. You'll be the host: start it from the desk when people are at the podiums.</p>` });
      p.el.querySelectorAll(".st-show").forEach(b => b.addEventListener("click", () => { p.close(); startShow(b.dataset.g); }));
    }
    let starting = false;
    async function startShow(game) {
      if (starting) return;
      starting = true;
      const S = SHOWS[game];
      kit.toast(`Putting ${S.title} on…`);
      try {
        const code = await new Promise((resolve, reject) => {
          const s = kit.live.connect();
          const t = setTimeout(() => { s.disconnect(); reject(new Error("The games server didn't answer.")); }, 9000);
          s.on("connect", () => s.emit("create", { game, playerId: me().id, name: me().name || "Guest" }, r => {
            clearTimeout(t);
            s.disconnect();
            if (r && r.room) resolve(r.room); else reject(new Error((r && r.error) || "Couldn't start the show."));
          }));
        });
        if (await studioAct("show", { game, room: code, title: S.title })) {
          fire({ sound: "fanfare", light: "reveal", cheer: 2 });
          kit.toast(`${S.title} is on! Step up to a podium to play, then start it from the host desk.`, 5000);
        }
      } catch (e) {
        kit.toast(e.message || "Couldn't start the show.", 5000);
      } finally { starting = false; }
    }

    // ---- The HUD card ----------------------------------------------------------------------------------------------------
    function makeHud() {
      injectCss();
      const el = document.createElement("aside");
      el.className = "st-hud";
      el.hidden = true;
      el.innerHTML = `<div class="st-top"><i class="st-dot"></i><b class="st-title"></b></div><p class="st-sub"></p><p class="st-say" hidden></p>
        <div class="st-btns"><button type="button" class="st-buzz">Buzz <kbd>B</kbd></button><button type="button" class="st-ans">Answer</button>
        <button type="button" class="st-full">Full screen <kbd>G</kbd></button><button type="button" class="st-cams">Cameras</button><button type="button" class="st-leave">Step down</button></div>
        <p class="st-tip">Around the stage: the TV cameras, the sound desk, the Hall of Fame and the posters can all be clicked.</p>`;
      el.querySelector(".st-buzz").addEventListener("click", () => buzz());
      el.querySelector(".st-full").addEventListener("click", () => openFocus());
      el.querySelector(".st-leave").addEventListener("click", () => leavePodium());
      el.querySelector(".st-cams").addEventListener("click", () => (camMode >= 0 ? leaveCam() : viewCam(0)));
      el.querySelector(".st-ans").addEventListener("click", () => { const S = showDef(); const a = S && N.v ? S.answer(N.v, ui) : null; if (a) { answerKey = ""; openAnswer(a); } });
      return {
        el,
        render() {
          if (!inside) { el.hidden = true; return; }
          el.hidden = !!focusP;
          const S = showDef(), v = N.v;
          el.querySelector(".st-title").textContent = S ? S.title : "Game Show Studio";
          el.querySelector(".st-dot").classList.toggle("on", !!N.code);
          el.style.setProperty("--c", S ? S.color : "#9775fa");
          const slot = mySlot();
          let sub = N.err;
          if (!sub) {
            if (!S) sub = "No show on. The host desk on the left of the stage puts one on.";
            else if (!v) sub = "Joining the show…";
            else if (slot >= 0) sub = v.started ? `You're at podium ${slot + 1}.` : `You're at podium ${slot + 1}. Waiting for the host to start.`;
            else sub = v.started ? "You're in the audience. Watch, or step up to a free podium if the show lets you join." : "Step up to a podium to play.";
          }
          el.querySelector(".st-sub").textContent = sub;
          const say = el.querySelector(".st-say"), cap = hostCaption();
          say.hidden = !cap || !S;
          if (cap) say.textContent = `Host: “${cap}”`;
          const canBuzz = !!(S && v && v.started && S.buzz(v, ui));
          const ans = !!(S && v && v.started && S.answer(v, ui));
          el.querySelector(".st-buzz").hidden = !canBuzz;
          el.querySelector(".st-buzz").classList.toggle("hot", canBuzz);
          el.querySelector(".st-ans").hidden = !ans || !!answerP;
          el.querySelector(".st-full").hidden = !N.code;
          el.querySelector(".st-leave").hidden = slot < 0 || !!(v && v.started);
          el.querySelector(".st-cams").textContent = camMode >= 0 ? `${CAMS[camMode].label}: step away` : "Cameras";
        },
      };
    }

    // ---- Keys: B buzzes, G opens the show full screen ----------------------------------------------------------------------
    const onKey = e => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
      // (the docked answer window doesn't count: with it open you can still buzz, switch cameras and go full screen)
      if (document.querySelector(".panel-wrap:not(.st-dock)") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "b") { e.preventDefault(); buzz(); }
      if (k === "g") { e.preventDefault(); openFocus(); }
      if (camMode >= 0 && /^[1-4]$/.test(k)) { e.preventDefault(); viewCam(Number(k) - 1); }
    };

    // ---- Coming and going ----------------------------------------------------------------------------------------------
    let boxesMerged = false;
    kit.onEnter(() => {
      inside = true;
      if (!boxesMerged) {
        // the room's loose boxes and cylinders (panelling, rails, truss, plinths...) become a few meshes. Done here, not in
        // build(), because the Hangout cuts doorway gaps in low wall strips after build() returns.
        boxesMerged = true;
        const R = window.hangout && window.hangout.room;
        const skip = new Set([...(R?.camBlockers || []), ...(R?.clicks || []).map(c => c.mesh)]);
        const loose = kit.root.children.filter(o => o.isMesh && !o.isInstancedMesh && !skip.has(o) && !o.material.map
          && (o.geometry.type === "BoxGeometry" || o.geometry.type === "CylinderGeometry"));
        const tmp = new THREE.Group();
        kit.add(tmp);
        loose.forEach(o => tmp.add(o));
        SET.mergeStatic(kit, tmp);
      }
      if (!kit.solo) {                                     // a game page's 3D view has the page's own controls instead
        if (!hud.el.isConnected) document.body.appendChild(hud.el);
        addEventListener("keydown", onKey);
      }
      connectStudio();
      refresh();
    });
    kit.onLeave(() => {
      inside = false;
      removeEventListener("keydown", onKey);
      hud.el.remove();
      if (answerP) answerP.close();
      if (focusP) focusP.close();
      leaveCam();
      closeShow();
      if (N.studio) { N.studio.disconnect(); N.studio = null; }
      N.st = null;
    });

    // ---- Your name ------------------------------------------------------------------------------------------------------
    // Both rooms (the studio's and the show's) were joined with the name you had when you walked in. Someone who
    // walks in before picking a name (a ?room=studio link, a first visit) would stay "Guest" on the podiums, the
    // host desk and the scoreboard, so a new name is passed on to both (server.py's "rename" works in any room).
    let nameT = 0;
    function syncName(dt) {
      nameT += dt;
      if (nameT < 1) return;
      nameT = 0;
      const now = me().name;
      if (!now || now === N.named) return;
      N.named = now;
      for (const s of [N.studio, N.show]) if (s && s.connected) s.emit("action", { type: "rename", name: now });
    }

    // ---- Every frame -----------------------------------------------------------------------------------------------------
    let wallT = 0, sideT = 0, floorT = 0, floorSpin = 0, occT = 0;
    const tmpA = new THREE.Color(), tmpB = new THREE.Color(), tmpL = new THREE.Color();
    kit.onFrame((dt, t) => {
      const now = performance.now();
      ui.since = N.v ? (now - N.at) / 1000 : 0;
      if (inside) syncName(dt);
      if (mood !== baseMood && now > moodUntil && ["right", "wrong", "win", "reveal"].includes(mood)) mood = baseMood;
      if (!["right", "wrong", "win", "reveal"].includes(mood)) mood = baseMood;
      let M = MOODS[mood] || MOODS.idle;
      if (mood === "idle" && N.game && SETS[N.game]) M = { ...MOODS.idle, ...SETS[N.game] };
        const k = Math.min(1, dt * 0.9);                   // a slow fade, never a snap
      mix.a.lerp(tmpA.set(M.a), k); mix.b.lerp(tmpB.set(M.b), k); mix.led.lerp(tmpL.set(M.led), k);
      mix.speed += (M.speed - mix.speed) * k;
      floorMood = { a: "#" + mix.a.getHexString(), b: "#" + mix.b.getHexString(), speed: mix.speed };
      for (const m of ledMats) m.color.copy(mix.led);
      // the moving heads' lenses take the mood's two colours (slow fades, see above)
      for (const h of heads) h.lens.material.color.copy(h.odd ? mix.b : mix.a);
      wash.color.copy(mix.a).lerp(mix.b, 0.4);
      // the crowd and the podiums
      cheer = Math.max(0, cheer - dt * 0.35);
      crowd.tick(t, cheer, mood === "tension");
      podiums.forEach(p => p.tick(dt, t));
      holo.tick(t);
      crane.tick(t);
      if (applauseUntil && now > applauseUntil) { applauseUntil = 0; applause.lit(false); }
      applause.tick(dt);
      desk2.tick();
      tvCams.forEach((c, i) => c.tally(camMode === i));
      crane.tally(camMode === 3);
      // the house lights fade (slowly) to where the sound desk set them
      if (Math.abs(house.now - house.want) > 0.002) {
        house.now += (house.want - house.now) * Math.min(1, dt * 0.8);
      }

      hemi.intensity = HEMI * (N.game === "spotlight" ? 0.6 : 1) * house.now;
      // real people in the audience take the place of whoever was sitting there
      occT += dt;
      if (occT > 0.5) {
        occT = 0;
        const list = kit.people().map(o => ({ x: o.x, z: o.z }));
        const pl = window.hangout && window.hangout.player;
        if (pl) list.push({ x: pl.x, z: pl.z });
        crowd.occupy(list);
      }
      // the wheel
      if (wheel && wheel.group.visible) {
        const a = spinS.anim;
        if (a) {
          const u = Math.min(1, (now - a.t0) / a.dur);
          spinS.rot = a.from + a.delta * (1 - Math.pow(1 - u, 3.2));
          const peg = Math.floor((spinS.rot + a.wedge / 2) / a.wedge);
          if (peg !== spinS.lastPeg) { spinS.lastPeg = peg; if (now - spinS.tickAt > 45) { spinS.tickAt = now; sound("wheel"); } }
          if (u >= 1) spinS.anim = null;
        }
        wheel.spinner.rotation.y = -spinS.rot * Math.PI / 180;
      }
      // screens
      const live_ = !!N.v;
      wallT += dt; sideT += dt; floorT += dt;
      // (the export keeps the idle loop on its first title card, fully faded in: t = 2 s into ACE Big Board)
      if (wallT > (mobile ? 1 / 6 : live_ ? 1 / 12 : 1 / 10)) { wallT = 0; if (kit.inView(wall.mesh, 40)) { wall.t = EXPORT && !live_ ? 2 : t; wall.redraw(); } }
      if (sideT > 1.5) {
        sideT = 0; sideL.redraw(); sideR.redraw();
        if (host.say && performance.now() - host.sayAt > 8000) { host.say = null; hud.render(); }
      }
      // The rays turn by turning the floor itself (cheap); the canvas is only redrawn for the slow rings and colour fades.
      floorSpin += dt * 0.24 * mix.speed;
      stageFloor.mesh.rotation.z = floorSpin;
      if (floorT > (mobile ? 1 : 0.25)) { floorT = 0; stageFloor.t = t; stageFloor.redraw(); }
    });
      },
};


// ---- Showtime sounds (shared/showtime.js) -------------------------------------------------------------------------------
function loadShowtime() {
  if (window.AceShow || document.querySelector("script[data-showtime]")) return;
  const s = document.createElement("script");
  s.src = "../shared/showtime.js?v=20261204s";
  s.dataset.showtime = "1";
  document.head.appendChild(s);
}

// ---- The LED floor: rays and rings in the mood's colours -----------------------------------------------------------------
function drawFloor(g, w, h, t, m) {
  g.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2, R = w * 0.48;
  // (no radial glow in the middle any more: just the faint rays and rings, STYLE.md's no bright radial blobs)
  g.save();
  g.translate(cx, cy);                                     // (the rays turn with the floor mesh, not here: see onFrame)
  for (let i = 0; i < 24; i++) {
    g.rotate(Math.PI / 12);
    g.fillStyle = i % 2 ? hexA(m.a, 0.07) : hexA(m.b, 0.04);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-R * 0.13, -R); g.lineTo(R * 0.13, -R); g.fill();
  }
  g.restore();
  for (let i = 1; i <= 5; i++) {
    const r = ((i / 5 + t * 0.05 * (m.speed || 0.3)) % 1) * R;
    g.strokeStyle = hexA(m.a, 0.16 * (1 - r / R));
    g.lineWidth = 6;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
  }
}

// ---- Furniture -------------------------------------------------------------------------------------------------------------
/** fillText that shrinks the font until the text fits maxW (long names never run off a small screen). */
function fitText(ctx, text, x, y, maxW, px, weight = 700) {
  text = String(text);
  let size = px;
  do { ctx.font = `${weight} ${size}px Rajdhani, sans-serif`; size -= 2; } while (ctx.measureText(text).width > maxW && size > 12);
  ctx.fillText(text, x, y);
}
function podium(kit, x, z, i, led) {
  const { THREE } = kit;
  const facing = Math.atan2(-4 - x, 2 - z);                // they face the audience side of the stage
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = facing;
  const add = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; g.add(o); return o; };
  // a chunky rounded podium: plinth, body, a soft brass-coloured top, LED strips in the show's colour
  const body = SET.matte(kit, "#5a3424", { roughness: 0.75 });
  add(SET.rbox(kit, 1.22, 1.08, 0.82, 0.08), body, 0, 0.6, 0);
  add(SET.rbox(kit, 1.4, 0.1, 0.98, 0.045), SET.matte(kit, "#c89a4a", SET.METAL), 0, 1.17, 0);
  add(SET.rbox(kit, 1.34, 0.12, 0.94, 0.04), SET.matte(kit, "#2a1a12"), 0, 0.06, 0);
  const strip = new THREE.Mesh(SET.rbox(kit, 1.2, 0.07, 0.03, 0.012), new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
  strip.position.set(0, 0.16, 0.415);
  g.add(strip);
  const strip2 = strip.clone(); strip2.material = strip.material; strip2.position.y = 1.07; g.add(strip2);
  const btnMat = new THREE.MeshBasicMaterial({ color: "#c92a2a", toneMapped: false });
  const button = add(kit.pk.lathe([[0, 0], [0.15, 0], [0.15, 0.05], [0.12, 0.09], [0, 0.1]], 20), btnMat, 0.36, 1.2, -0.18);
  button.userData.keep = true;                               // it moves when pressed (the rest of the podium is merged)
  SET.moving(button);
  add(kit.pk.cyl(0.19, 0.05, 20, 0.015), SET.matte(kit, "#1e1714"), 0.36, 1.235, -0.18);
  kit.add(g);
  kit.block({ x, z, w: 1.3, d: 0.9 });
  // The name screen on the front, and the little screen on top that faces whoever's standing there
  let row = null, color = "#9775fa", mine = false, key = "";
  const front = kit.canvas({ w: 1.1, h: 0.62, px: 440, draw: (ctx, W, H) => {
    ctx.fillStyle = "#070814"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = row ? (row.lamp ? LAMPS[row.lamp] : color) : "#22223a";
    ctx.fillRect(0, 0, W, 10); ctx.fillRect(0, H - 10, W, 10);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    if (!row) {
      ctx.fillStyle = "#4a4a72"; ctx.font = "700 46px Rajdhani, sans-serif";
      ctx.fillText(`PODIUM ${i + 1}`, W / 2, H / 2);
      return;
    }
    ctx.fillStyle = "#fff";
    fitText(ctx, row.name, W / 2, H * 0.38, W - 30, 70);
    ctx.fillStyle = "#ffe066";
    fitText(ctx, row.score || "", W / 2, H * 0.74, W - 30, 52);
  } });
  kit.root.remove(front.mesh);
  front.mesh.position.set(0, 0.62, 0.418);
  g.add(front.mesh);
  const top = kit.canvas({ w: 0.62, h: 0.36, px: 300, draw: (ctx, W, H) => {
    ctx.fillStyle = "#070814"; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = mine ? "#ffe066" : "#aab3e8";
    fitText(ctx, row ? (mine ? "YOU" : row.name) : "FREE", W / 2, H * 0.35, W - 20, 40);
    ctx.fillStyle = "#fff";
    fitText(ctx, row ? (row.sub || row.score || "") : "Press E to play", W / 2, H * 0.72, W - 20, 34, 600);
  } });
  kit.root.remove(top.mesh);
  const topG = new THREE.Group();                            // the screen in a little housing, so its back isn't see-through
  topG.position.set(-0.2, 1.36, -0.16);
  topG.rotation.set(-0.5, Math.PI, 0);
  topG.add(top.mesh);
  const housing = new THREE.Mesh(SET.rbox(kit, 0.7, 0.44, 0.07, 0.025), body);
  housing.position.z = -0.04;
  topG.add(housing);
  g.add(topG);
  SET.mergeStatic(kit, g);
  const back = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
  const P = {
    button, armed: false, press: 0,
    stand: { x: x - back.x * 1.05, z: z - back.z * 1.05 },
    set(r, c, isMe) {
      const k = JSON.stringify([r, c, isMe]);
      if (k === key) return;
      key = k; row = r; color = c; mine = isMe;
      front.redraw(); top.redraw();
      const lamp = r ? (r.lamp ? LAMPS[r.lamp] : c) : "#2b2b45";
      strip.material.color.set(lamp);
    },
    tick(dt, t) {
      P.press = Math.max(0, P.press - dt * 4);
      button.position.y = 1.2 - P.press * 0.04;
      const lit = P.armed ? 0.8 + Math.sin(t * 2.5) * 0.2 : row && row.lamp === "buzz" ? 1 : 0.35;
      btnMat.color.setRGB(0.95 * lit + 0.05, 0.12 * lit, 0.12 * lit);
    },
  };
  return P;
}

function hostDesk(kit, x, z) {
  const { THREE } = kit;
  const facing = Math.atan2(4 - x, 0 - z);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = facing;
  const A = Math.PI * 0.36, CZ = -0.6;                     // the desk is an arc round (0, CZ), bulging towards the stage
  // A closed curved slab: outer radius R, inner radius r, h tall, from y. Every face is solid, so it looks right from all sides.
  const sector = (R, r, h, y, m) => {
    if (EXPORT) {
      // for the Roblox/Minecraft map export: the same curve as 16 boxes round the arc, which those worlds build as
      // clean blocks (an extruded curve would be cut up into a ridged staircase)
      const N = 16, step = (2 * A) / N, part = new THREE.Group();
      for (let i = 0; i < N; i++) {
        const a = -A + step * (i + 0.5);
        const o = new THREE.Mesh(new THREE.BoxGeometry(2 * R * Math.sin(step / 2) * 1.04, h, R - r), m);
        o.position.set(Math.sin(a) * (R + r) / 2, y + h / 2, CZ + Math.cos(a) * (R + r) / 2);
        o.rotation.y = a;
        part.add(o);
      }
      g.add(part);
      return part;
    }
    const sh = new THREE.Shape();
    const N = 24;
    for (let i = 0; i <= N; i++) { const a = -A + (2 * A * i) / N; const px = Math.sin(a) * R, py = -Math.cos(a) * R; i ? sh.lineTo(px, py) : sh.moveTo(px, py); }
    for (let i = N; i >= 0; i--) { const a = -A + (2 * A * i) / N; sh.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
    sh.closePath();
    // a small rounded bevel on every edge, so the curved desk catches the light like the rest of the set
    const bv = Math.min(0.03, h * 0.3, (R - r) * 0.2);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.001, h - 2 * bv), bevelEnabled: bv > 0.004, bevelThickness: bv, bevelSize: bv * 0.8, bevelOffset: -bv * 0.8, bevelSegments: 2, curveSegments: 1 });
    geo.translate(0, 0, bv);
    geo.rotateX(-Math.PI / 2);
    const o = new THREE.Mesh(geo, m);
    o.position.set(0, y, CZ);
    o.castShadow = !kit.mobile; o.receiveShadow = true;
    g.add(o);
    return o;
  };
  const body = SET.matte(kit, "#5a3424", { roughness: 0.75 });
  const goldM = SET.matte(kit, "#c89a4a", SET.METAL);
  sector(1.56, 0.9, 0.12, 0, SET.matte(kit, "#2a1a12"));   // plinth
  sector(1.5, 0.95, 1.06, 0, body);
  sector(1.62, 0.86, 0.09, 1.04, goldM);
  const stripMat = new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false });
  sector(1.52, 1.48, 0.05, 0.12, stripMat);
  let info = null;
  const drawInfo = (ctx, W, H) => {
    ctx.fillStyle = "#070814"; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = info ? info.color : "#9775fa";
    fitText(ctx, info ? info.title.toUpperCase() : "HOST", W / 2, H * 0.36, W - 24, 44);
    ctx.fillStyle = "#fff";
    fitText(ctx, info ? (info.host ? `Host: ${info.host}` : "") : "Press E to put a show on", W / 2, H * 0.74, W - 24, 34, 600);
  };
  // the front screen follows the desk's curve
  const front = kit.canvas({ w: 1.6, h: 0.5, px: 520, draw: drawInfo });
  kit.root.remove(front.mesh);
  const span = 1.6 / 1.505;
  front.mesh.geometry.dispose();
  front.mesh.geometry = new THREE.CylinderGeometry(1.505, 1.505, 0.5, 24, 1, true, -span / 2, span);
  front.mesh.position.set(0, 0.62, CZ);
  g.add(front.mesh);
  // the host's own monitor on the desk top, facing whoever stands behind it
  const mon = new THREE.Group();
  mon.position.set(0, 1.13, CZ + 1.05);
  mon.rotation.set(-0.45, Math.PI, 0);
  const screen = kit.canvas({ w: 0.7, h: 0.24, px: 400, draw: drawInfo });
  kit.root.remove(screen.mesh);
  mon.add(screen.mesh);
  const back = new THREE.Mesh(SET.rbox(kit, 0.78, 0.32, 0.06, 0.02), body);
  back.position.z = -0.035;
  mon.add(back);
  g.add(mon);
  kit.add(g);
  SET.mergeStatic(kit, g);
  kit.block({ x, z, w: 2.6, d: 2.6, h: 4 });
  const f = { x: Math.sin(facing), z: Math.cos(facing) };
  return {
    stand: { x: x - f.x * 1.9, z: z - f.z * 1.9 },
    set(i) { const k = JSON.stringify(i); if (k === this.key) return; this.key = k; info = i; front.redraw(); screen.redraw(); stripMat.color.set(i ? i.color : "#9775fa"); },
  };
}

function hologram(kit, x, z) {
  const { THREE } = kit;
  const group = new THREE.Group();
  group.position.set(x, DAIS.h, z);
  // (Dec 29: no see-through glow cone under it any more: hangout/STYLE.md's no-glow rule. The sign floats on its own.)
  const sign = kit.canvas({ w: 1.9, h: 0.95, px: 512, transparent: true, draw: (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 210px Rajdhani, sans-serif";
    g.fillStyle = "#e5dbff"; g.fillText("ACE", W / 2, H * 0.46);
    g.font = "700 54px Rajdhani, sans-serif"; g.fillStyle = "#ffd43b"; g.fillText("GAME SHOWS", W / 2, H * 0.86);
  } });
  kit.root.remove(sign.mesh);
  sign.mesh.material.depthWrite = false;
  // two faces back to back (not one double-sided one), so ACE reads the right way round from behind too
  const spin = new THREE.Group();
  spin.position.y = 1.7;
  spin.add(sign.mesh);
  const back = new THREE.Mesh(sign.mesh.geometry, sign.mesh.material);
  back.rotation.y = Math.PI;
  spin.add(back);
  group.add(spin);
  kit.add(group);
  return { group, tick(t) { spin.rotation.y = t * 0.6; spin.position.y = 1.7 + Math.sin(t * 1.0) * 0.1; } };
}

function makeWheel(kit, x, z, wedges) {
  const { THREE } = kit;
  const COLORS = ["#e03131", "#1971c2", "#f08c00", "#2f9e44", "#9c36b5", "#0c8599", "#e8590c", "#5c940d"];
  const n = wedges.length, WEDGE = (Math.PI * 2) / n, R = 2.55;
  const c = document.createElement("canvas");
  c.width = c.height = kit.mobile ? 1024 : 2048;
  const g = c.getContext("2d"), S = c.width, CR = S / 2;
  g.translate(CR, CR);
  wedges.forEach((w, i) => {
    const a0 = (i - 0.5) * WEDGE - Math.PI / 2, a1 = (i + 0.5) * WEDGE - Math.PI / 2;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, CR, a0, a1); g.closePath();
    g.fillStyle = w === "BANKRUPT" ? "#111" : w === "LOSE" ? "#f4f1ea" : w === "ACE" ? "#e0b64a" : w === "2500" ? "#c9d1df" : COLORS[i % COLORS.length];
    g.fill();
    g.strokeStyle = "#f1d58a"; g.lineWidth = S * 0.005; g.stroke();
    g.save();
    g.rotate(i * WEDGE);
    g.fillStyle = w === "LOSE" || w === "2500" ? "#1d1626" : w === "ACE" ? "#3b2604" : "#fff";
    g.textAlign = "center"; g.textBaseline = "middle";
    const label = w === "LOSE" ? "LOSE A TURN" : w === "BANKRUPT" ? "BANKRUPT" : w;
    // Letters read from the rim inwards with their tops towards the hub, so the wedge at the pointer reads the right
    // way up from the audience (the pointer faces them).
    if (label.length > 4) {
      g.rotate(-Math.PI / 2);
      g.font = `700 ${S * 0.034}px Rajdhani, sans-serif`;
      g.fillText(label, CR * 0.6, 0);
    } else {
      g.font = `700 ${S * 0.055}px Rajdhani, sans-serif`;
      [...label].forEach((ch, k) => { g.save(); g.translate(0, -CR * 0.86 + k * S * 0.055); g.rotate(Math.PI); g.fillText(ch, 0, 0); g.restore(); });
    }
    g.restore();
  });
  g.beginPath(); g.arc(0, 0, CR * 0.2, 0, Math.PI * 2); g.fillStyle = "#e0b64a"; g.fill();
  g.lineWidth = S * 0.008; g.strokeStyle = "#7a5310"; g.stroke();
  g.font = `700 ${S * 0.075}px Rajdhani, sans-serif`; g.fillStyle = "#3b2604"; g.textAlign = "center"; g.textBaseline = "middle"; g.rotate(Math.PI); g.fillText("ACE", 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const gold = SET.matte(kit, "#d4a64a", { metalness: 0.4, roughness: 0.48 });
  const dark = SET.matte(kit, "#2a2230", { roughness: 0.7 });
  const group = new THREE.Group();
  group.position.set(x, DAIS.h, z);
  group.rotation.y = Math.PI;                              // the pointer (the top of the drawing) faces the audience
  const add = (parent, geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; parent.add(o); return o; };
  // the base and hub it turns on
  add(group, kit.pk.lathe([[0, 0], [1.45, 0], [1.45, 0.2], [1.25, 0.28], [0, 0.28]], 40), dark, 0, 0, 0);
  add(group, kit.pk.lathe([[0, 0], [1.18, 0], [1.12, 0.36], [0.95, 0.44], [0, 0.44]], 40), dark, 0, 0.28, 0);      // a solid drum under the wheel
  add(group, new THREE.TorusGeometry(0.96, 0.03, 6, 48), gold, 0, 0.72, 0).rotation.x = Math.PI / 2;
  add(group, new THREE.CylinderGeometry(0.42, 0.55, 0.62, 24), gold, 0, 0.58, 0);
  // the wheel itself: a thick disc at waist height, tipped a little towards the audience so you can read it
  const tilt = new THREE.Group();
  tilt.position.y = 0.98;
  tilt.rotation.x = 0.1;                                   // the audience side (local -z) dips
  group.add(tilt);
  const spinner = new THREE.Group();
  tilt.add(spinner);
  add(spinner, new THREE.CylinderGeometry(R, R, 0.2, 96), gold, 0, 0, 0);
  const face = new THREE.Mesh(new THREE.CircleGeometry(R - 0.04, 96), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0 }));
  face.rotation.x = -Math.PI / 2;                          // canvas top -> -z (the pointer)
  face.position.y = 0.102;
  face.receiveShadow = true;
  spinner.add(face);
  add(spinner, new THREE.TorusGeometry(R, 0.06, 8, 96), gold, 0, 0.1, 0).rotation.x = Math.PI / 2;
  const pegMat = SET.matte(kit, "#e8e2d6", { metalness: 0.3, roughness: 0.5 });
  const pegGeo = new THREE.CylinderGeometry(0.034, 0.034, 0.16, 10);
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * WEDGE;
    add(spinner, pegGeo, pegMat, Math.sin(a) * (R - 0.1), 0.18, -Math.cos(a) * (R - 0.1));
  }
  // bulbs round the rim
  const bulbMat = new THREE.MeshBasicMaterial({ color: "#fff3bf", toneMapped: false });
  const bulbGeo = new THREE.SphereGeometry(0.035, 8, 6);
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    add(spinner, bulbGeo, bulbMat, Math.sin(a) * (R + 0.005), 0, -Math.cos(a) * (R + 0.005));
  }
  // the pointer: a post standing on the dais at the audience side, with a flapper reaching over the rim (high enough
  // to clear the pegs as they go past)
  const flap = add(tilt, new THREE.ConeGeometry(0.12, 0.5, 3), SET.matte(kit, "#e8434f", { roughness: 0.6 }), 0, 0.4, -(R - 0.05));
  flap.rotation.x = Math.PI / 2;                           // points in towards the hub
  tilt.updateMatrix();
  const tip = new THREE.Vector3(0, 0.4, -(R + 0.2)).applyMatrix4(tilt.matrix);   // the flapper's outer end, in the base's space
  const postH = tip.y + 0.06;
  add(group, new THREE.CylinderGeometry(0.06, 0.06, postH, 10), gold, 0, postH / 2, tip.z - 0.02);
  add(group, new THREE.CylinderGeometry(0.16, 0.18, 0.05, 16), dark, 0, 0.025, tip.z - 0.02);
  add(tilt, SET.rbox(kit, 0.1, 0.1, 0.32, 0.03), gold, 0, 0.4, -(R + 0.12));     // the arm from the post to the flapper
  kit.add(SET.moving(group));                               // it turns, and it comes and goes with Spin & Solve: never baked
  return { group, spinner, disc: face, flap };
}

// ---- Each show's stage dressing (built the first time that show is on; hidden for the others) -----------------------
const DRESS = {
  // Big Board: two tall money towers flanking the wall, gold-trimmed, stacked with dollar values
  bigboard(kit, g, solid) {
    const { THREE } = kit;
    for (const side of [-1, 1]) {
      const x = side * 8.1, z = -D / 2 + 0.8;
      boxIn(g, kit, 1.3, 7.2, 0.9, x, 0, z, kit.mat("#101a5a", { metalness: 0.3, roughness: 0.5 }));
      solid(x, z, 1.3, 0.9);
      boxIn(g, kit, 1.42, 0.12, 1.0, x, 7.2, z, kit.mat("#d4a64a", { metalness: 0.7, roughness: 0.3 }));
      const panel = kit.canvas({ w: 1.1, h: 6.6, px: 220, draw: (ctx, W, H) => {
        ctx.fillStyle = "#081040"; ctx.fillRect(0, 0, W, H);
        const vals = [1000, 800, 600, 400, 200];
        vals.forEach((v, i) => {
          const y = i * H / 5;
          ctx.fillStyle = "#1730a8"; ctx.fillRect(10, y + 10, W - 20, H / 5 - 20);
          ctx.fillStyle = "#f6c453"; ctx.font = "700 64px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText("$" + v, W / 2, y + H / 10);
        });
      } });
      kit.root.remove(panel.mesh);
      panel.mesh.position.set(x, 3.6, z + 0.46);
      g.add(panel.mesh);
    }
  },
  // ACE Summit: snowy peaks either side of the wall and a glowing ladder of 15 rungs
  summit(kit, g, solid) {
    const { THREE } = kit;
    const rock = kit.mat("#1d2550", { roughness: 0.9 }), snow = kit.mat("#e7ecff", { roughness: 0.7 });
    [[-10.6, -12.6, 2.2, 5.2], [-13.1, -12.9, 1.4, 2.7], [10.4, -12.6, 2.1, 5.0], [13.2, -12.9, 1.4, 2.6]].forEach(([x, z, r, h]) => {
      solid(x, z, r * 1.4, r * 1.4);
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 5), rock); m.position.set(x, h / 2, z); m.castShadow = !kit.mobile; g.add(m);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.32, h * 0.32, 5), snow); cap.position.set(x, h - h * 0.16 + 0.01, z); g.add(cap);
    });
    for (let i = 0; i < 15; i++) {
      const safe = i === 4 || i === 9 || i === 14;
      const m = new THREE.Mesh(new THREE.BoxGeometry(safe ? 1.3 : 1.0, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: safe ? "#ffd43b" : "#ff9f2e", toneMapped: false }));
      m.position.set(-7.9, 0.9 + i * 0.42, -D / 2 + 0.45);
      g.add(m);
    }
    for (const sx of [-0.62, 0.62]) boxIn(g, kit, 0.1, 6.8, 0.1, -7.9 + sx, 0.5, -D / 2 + 0.45, kit.mat("#d4a64a", { metalness: 0.7, roughness: 0.3 }));
  },
  // Spin & Solve: two marquee arches of warm bulbs either side of the puzzle board
  spin(kit, g, solid) {
    const { THREE } = kit;
    const frame = kit.mat("#2a1d4a", { metalness: 0.4, roughness: 0.4 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: "#ffe8a3", toneMapped: false });
    const bulbGeo = new THREE.SphereGeometry(0.07, 8, 6);
    for (const side of [-1, 1]) {
      const cx = side * 9.4, z = -D / 2 + 0.6;            // the inner posts clear the LED wall's frame
      const arch = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.18, 8, 32, Math.PI), frame);
      arch.position.set(cx, 4.2, z); g.add(arch);
      for (const px of [-2.2, 2.2]) { boxIn(g, kit, 0.36, 4.2, 0.36, cx + px, 0, z, frame); solid(cx + px, z, 0.4, 0.4); }
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * Math.PI;
        const b = new THREE.Mesh(bulbGeo, bulbMat); b.position.set(cx + Math.cos(a) * 2.2, 4.2 + Math.sin(a) * 2.2, z + 0.2); g.add(b);
      }
      for (let i = 0; i < 9; i++) for (const px of [-2.2, 2.2]) {
        const b = new THREE.Mesh(bulbGeo, bulbMat); b.position.set(cx + px, 0.3 + i * 0.47, z + 0.2); g.add(b);
      }
    }
  },
  // Hunted: the Hunter's raised perch at the back, and the 8-step chase board running along the stage floor
  hunted(kit, g, solid) {
    const { THREE } = kit;
    const x = -9.4, z = -11.4;
    boxIn(g, kit, 3.0, 1.2, 2.4, x, 0, z, kit.mat("#141a3a", { metalness: 0.3, roughness: 0.5 }));
    solid(x, z, 3.0, 2.4);
    boxIn(g, kit, 3.1, 0.08, 2.5, x, 1.2, z, kit.mat("#c92a2a", { roughness: 0.4 }));
    boxIn(g, kit, 1.1, 0.5, 1.0, x, 1.28, z - 0.3, kit.mat("#1b1b24"));
    boxIn(g, kit, 1.1, 1.6, 0.25, x, 1.28, z - 0.85, kit.mat("#1b1b24"));   // stays under the scoreboard screen
    const red = new THREE.MeshBasicMaterial({ color: "#ff3b4f", toneMapped: false });
    boxIn(g, kit, 3.12, 0.05, 0.05, x, 0.6, z + 1.22, red);
    for (let i = 0; i < 9; i++) {
      const home = i === 8;
      const tile = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.7), new THREE.MeshBasicMaterial({ color: home ? "#2f9e44" : i < 2 ? "#c92a2a" : "#1c2a7a", transparent: true, opacity: 0.85, toneMapped: false }));
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(-6.8 + i * 1.12, 0.02, 1.6);
      g.add(tile);
    }
  },
  // Long Shot: a tall glass column with the countdown glowing up its middle
  longshot(kit, g, solid) {
    const { THREE } = kit;
    for (const x of [-10.4, 10.4]) {
      const z = -12.6;
      solid(x, z, 1.6, 1.6);
      boxIn(g, kit, 1.6, 0.3, 1.6, x, 0, z, kit.mat("#0b1e26", { metalness: 0.4 }));
      boxIn(g, kit, 1.6, 0.3, 1.6, x, 6.4, z, kit.mat("#0b1e26", { metalness: 0.4 }));
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 6.1, 32, 1, true), new THREE.MeshStandardMaterial({ color: "#a5f3eb", transparent: true, opacity: 0.18, roughness: 0.1, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false }));
      glass.position.set(x, 3.35, z); g.add(glass);
      const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 4.2, 24), new THREE.MeshBasicMaterial({ color: "#2ee6c8", transparent: true, opacity: 0.55, toneMapped: false }));
      fill.position.set(x, 0.3 + 2.1, z); g.add(fill);
    }
  },
  // Spotlight: one black chair on the dais under a single soft pool of light
  spotlight(kit, g) {
    const { THREE } = kit;
    const leather = SET.matte(kit, "#22222a", { roughness: 0.7 });
    const chair = new THREE.Group();
    chair.position.set(CENTRE.x, DAIS.h, CENTRE.z);
    chair.rotation.y = 0.35;
    const add = (geo, px, py, pz) => { const m = new THREE.Mesh(geo, leather); m.position.set(px, py, pz); m.castShadow = !kit.mobile; chair.add(m); return m; };
    add(kit.pk.cyl(0.08, 0.45, 12), 0, 0.22, 0);
    add(kit.pk.lathe([[0, 0], [0.5, 0], [0.48, 0.05], [0.4, 0.07], [0, 0.07]], 24), 0, 0, 0);
    add(SET.rbox(kit, 0.92, 0.24, 0.86, 0.07), 0, 0.55, 0);
    add(SET.rbox(kit, 0.92, 1.15, 0.24, 0.08), 0, 1.15, -0.38);
    for (const sx of [-0.5, 0.5]) add(SET.rbox(kit, 0.14, 0.27, 0.82, 0.05), sx, 0.78, 0);
    g.add(chair);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), new THREE.MeshBasicMaterial({ color: "#ffe8b0", transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(CENTRE.x, DAIS.h + 0.015, CENTRE.z);
    g.add(pool);                                             // (a soft pool on the dais, no glowing cone above it: STYLE.md)
  },
  // Clan Trivia: four tall answer columns, A to D in the quiz's four colours, two either side of the LED wall
  trivia(kit, g, solid) {
    const cols = [["A", "#b8483a"], ["B", "#2f5f94"], ["C", "#c08a2a"], ["D", "#3f7a4a"]];
    const xs = [-9.6, -8.1, 8.1, 9.6], z = -D / 2 + 0.8;
    cols.forEach(([L, c], i) => {
      const x = xs[i];
      boxIn(g, kit, 1.1, 5.6, 0.8, x, 0, z, SET.matte(kit, c, { roughness: 0.75 }));
      boxIn(g, kit, 1.24, 0.14, 0.92, x, 5.6, z, SET.matte(kit, SET.C.brass, SET.METAL));
      boxIn(g, kit, 1.24, 0.2, 0.92, x, 0, z, SET.matte(kit, SET.C.walnutDark));
      solid(x, z, 1.1, 0.8);
      // the letter on a cream plate on the front
      const plate = kit.canvas({ w: 0.8, h: 0.8, px: 200, draw: (ctx, W, H) => {
        ctx.fillStyle = "#f1e6d0"; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = c; ctx.font = "700 150px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(L, W / 2, H / 2 + 8);
      } });
      kit.root.remove(plate.mesh);
      plate.mesh.material.color.setScalar(0.85);           // painted, not lit from inside
      plate.mesh.position.set(x, 4.4, z + 0.41);
      g.add(plate.mesh);
    });
  },
  // ACE Punchline: a comedy club corner. Brick flats either side of the wall, and a mic stand and a stool on the dais
  punchline(kit, g, solid) {
    const { THREE } = kit;
    const brick = kit.canvas({ w: 3.2, h: 6.4, px: 256, draw: (ctx, W, H) => {
      ctx.fillStyle = "#3a1c16"; ctx.fillRect(0, 0, W, H);
      const bw = W / 4, bh = H / 24;
      for (let r = 0; r < 24; r++) for (let k = -1; k < 5; k++) {
        ctx.fillStyle = (r * 7 + k * 3) % 5 ? "#6a2e24" : "#5a2820";
        ctx.fillRect(k * bw + (r % 2) * bw / 2 + 2, r * bh + 2, bw - 4, bh - 4);
      }
    } });
    kit.root.remove(brick.mesh);
    brick.mesh.material.color.setScalar(0.8);
    for (const sx of [-1, 1]) {
      const x = sx * 9.4, z = -D / 2 + 0.75;
      boxIn(g, kit, 3.4, 6.6, 0.3, x, 0, z, SET.matte(kit, "#2a1410"));
      solid(x, z, 3.4, 0.3);
      const face = new THREE.Mesh(brick.mesh.geometry, brick.mesh.material);
      face.position.set(x, 3.3, z + 0.16);
      g.add(face);
    }
    // the mic stand and a bar stool, on the dais, angled to the audience
    const metal = SET.matte(kit, "#2a2628", { metalness: 0.3, roughness: 0.55 });
    const stand = new THREE.Group();
    stand.position.set(CENTRE.x + 0.5, DAIS.h, CENTRE.z + 0.8);
    const add = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; stand.add(o); return o; };
    add(kit.pk.lathe([[0, 0], [0.22, 0], [0.2, 0.04], [0, 0.05]], 20), metal, 0, 0, 0);
    add(kit.pk.cyl(0.018, 1.45, 10), metal, 0, 0.05 + 1.45 / 2, 0);            // (cylinders are centred on y)
    const head = add(kit.pk.cyl(0.035, 0.16, 12, 0.01), metal, 0, 1.52, 0.04);
    head.rotation.x = -0.6;
    add(new THREE.SphereGeometry(0.05, 12, 8), SET.matte(kit, "#9a9aa0", { roughness: 0.6 }), 0, 1.6, 0.1);
    g.add(stand);
    const stool = new THREE.Group();
    stool.position.set(CENTRE.x - 0.7, DAIS.h, CENTRE.z + 0.2);
    const wood = SET.matte(kit, SET.C.walnut);
    const sadd = (geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; stool.add(o); return o; };
    sadd(kit.pk.cyl(0.24, 0.08, 20, 0.02), wood, 0, 0.74, 0);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; const leg = sadd(kit.pk.cyl(0.025, 0.76, 8), metal, Math.sin(a) * 0.16, 0.38, Math.cos(a) * 0.16); leg.rotation.set(Math.cos(a) * 0.12, 0, -Math.sin(a) * 0.12); }
    sadd(new THREE.TorusGeometry(0.17, 0.015, 6, 20), metal, 0, 0.32, 0).rotation.x = Math.PI / 2;
    g.add(stool);
  },
};
function boxIn(g, kit, w, h, d, x, y, z, m) {
  const o = new kit.THREE.Mesh(SET.rbox(kit, w, h, d), m);

  o.position.set(x, y + h / 2, z);
  o.castShadow = !kit.mobile; o.receiveShadow = true;
  g.add(o);
  return o;
}

// ---- Styles for the studio's HUD and windows -------------------------------------------------------------------------------
function injectCss() {
  if (document.getElementById("studio-css")) return;
  const s = document.createElement("style");
  s.id = "studio-css";
  s.textContent = `
  .st-hud { position: fixed; right: max(14px, env(safe-area-inset-right)); top: 50%; transform: translateY(-50%); z-index: 17; width: 250px;
    padding: 12px 14px; border-radius: 16px; background: rgba(12, 10, 24, .86); border: 1px solid color-mix(in srgb, var(--c, #9775fa) 55%, transparent);
    box-shadow: 0 8px 22px rgba(0, 0, 0, .35); backdrop-filter: blur(8px); font-family: Rajdhani, system-ui, sans-serif; }
  .st-hud[hidden] { display: none; }
  .st-top { display: flex; align-items: center; gap: 8px; }
  .st-title { font: 700 19px/1.1 Rajdhani, sans-serif; letter-spacing: .03em; text-transform: uppercase; color: #fff; }
  .st-dot { width: 10px; height: 10px; border-radius: 50%; background: #495057; flex: none; }
  .st-dot.on { background: #e03141; }                       /* steady, like the ON AIR sign: nothing blinks */
  .st-sub { margin: 6px 0 8px; font-size: 14px; line-height: 1.3; color: #c9cff5; font-family: system-ui, sans-serif; }
  .st-btns { display: flex; flex-wrap: wrap; gap: 6px; }
  .st-btns button { flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 10px; border-radius: 10px; cursor: pointer;
    border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff; font: 700 15px Rajdhani, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
  .st-btns button:hover { background: color-mix(in srgb, var(--c, #9775fa) 45%, transparent); }
  .st-btns button[hidden] { display: none; }
  .st-btns kbd { min-width: 20px; height: 20px; font-size: 12px; }
  .st-buzz.hot { background: #c92a2a !important; border-color: #ff8787 !important; }
  @media (max-width: 760px), (max-height: 500px) {
    /* phones: a compact card in the bottom corner, above the chat and emote buttons, so it covers less of you and the stage */
    .st-hud { top: auto; bottom: calc(max(14px, env(safe-area-inset-bottom)) + 74px); width: 176px; padding: 8px 10px; border-radius: 12px; }
    .st-title { font-size: 15px; }
    .st-sub { font-size: 12px; margin: 4px 0 6px; }
    .st-btns { gap: 4px; }
    .st-btns button { padding: 6px 8px; font-size: 13px; border-radius: 8px; }
  }
  body.touch .st-btns kbd { display: none; }
  .st-answer { display: grid; gap: 10px; }
  /* the docked answer window: no dimmed backdrop, sits low so the LED wall and the podiums stay in view */
  .panel-wrap.st-dock { background: none; backdrop-filter: none; place-items: end center; pointer-events: none;
    padding-bottom: max(18px, env(safe-area-inset-bottom)); }
  .panel-wrap.st-dock .panel { pointer-events: auto; width: min(560px, 94vw); max-height: 46dvh; }
  .st-choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
  .st-choice { text-align: left; justify-content: flex-start; white-space: normal; line-height: 1.25; padding: 10px 14px; min-height: 46px; }
  .st-choice.on { background: color-mix(in srgb, var(--c, #8b7bff) 55%, #1a1210); color: #fff; }
  .st-choice:disabled:not(.on) { opacity: .45; }
  @media (max-width: 760px), (max-height: 500px) { .panel-wrap.st-dock .panel { max-height: 58dvh; } .st-choices { grid-template-columns: 1fr; } }
  .st-answer .st-hint { margin: 0; color: #c9cff5; font-size: 16px; line-height: 1.35; }
  .st-answer input { font: 600 20px system-ui, sans-serif; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: #0d0b18; color: #fff; }
  .st-row { display: flex; gap: 8px; }
  .st-desk { display: grid; gap: 10px; }
  .st-desk p { margin: 0 0 4px; color: #c9cff5; line-height: 1.4; }
  .st-picker { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
  .st-show { text-align: left; display: grid; gap: 6px; padding: 16px; border-radius: 16px; cursor: pointer; color: #fff;
    border: 1px solid color-mix(in srgb, var(--c) 60%, transparent); background: linear-gradient(160deg, color-mix(in srgb, var(--c) 30%, #0d0b18), #0d0b18 70%); }
  .st-show:hover { border-color: var(--c); background: linear-gradient(160deg, color-mix(in srgb, var(--c) 40%, #0d0b18), #0d0b18 70%); }
  .st-show b { font: 700 22px Rajdhani, sans-serif; letter-spacing: .03em; text-transform: uppercase; color: var(--c); }
  .st-show span { font-size: 14px; color: #dfe3ff; line-height: 1.35; }
  .st-note { margin: 12px 0 0; color: #aab3e8; font-size: 14px; }
  .st-back { position: absolute; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 2; padding: 9px 18px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,.22); background: rgba(11,10,18,.88); color: #fff; font: 700 15px Rajdhani, system-ui, sans-serif; letter-spacing: .05em;
    text-transform: uppercase; cursor: pointer; backdrop-filter: blur(6px); }
  .st-back:hover { background: rgba(112, 72, 232, .7); }
  .st-say { margin: 0 0 8px; padding: 6px 8px; border-radius: 8px; background: rgba(255, 232, 168, .08); color: #ffe8a8;
    font: 500 13px/1.35 system-ui, sans-serif; }
  .st-say[hidden] { display: none; }
  .st-tip { margin: 8px 0 0; font-size: 12px; line-height: 1.35; color: #c9b8a0; }
  @media (max-width: 760px), (max-height: 500px) { .st-tip { display: none; } }
  .st-desk2 p { margin: 0 0 10px; color: #d8cbb8; }
  .st-desk2 h4 { margin: 14px 0 8px; font: 700 15px Rajdhani, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #e6c27a; }
  .st-pads { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .st-pads .btn { background: color-mix(in srgb, var(--c) 70%, #1a1210); color: #fff; border: 0; }
  .st-house { display: flex; gap: 8px; flex-wrap: wrap; }
  @media (max-width: 520px) { .st-pads { grid-template-columns: repeat(2, 1fr); } }
  .st-hall nav { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .st-hall nav button { padding: 7px 12px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--c) 55%, transparent); background: transparent;
    color: #eee; font: 700 14px Rajdhani, sans-serif; letter-spacing: .04em; text-transform: uppercase; cursor: pointer; }
  .st-hall nav button.on { background: color-mix(in srgb, var(--c) 35%, #1a1210); color: #fff; }
  .st-hall h3 { margin: 0; font: 700 26px Rajdhani, sans-serif; text-transform: uppercase; letter-spacing: .03em; }
  .st-hall .st-blurb { margin: 4px 0 12px; color: #d8cbb8; }
  .st-hall .st-hint { color: #b8a890; }
  .st-hall-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 14px; }
  .st-hall-cols h4 { margin: 0 0 6px; font: 700 15px Rajdhani, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #e6c27a; }
  .st-hall-cols ol { margin: 0; padding-left: 20px; display: grid; gap: 4px; }
  .st-hall-cols li span { color: #fff; }
  .st-hall-cols li b { float: right; color: #ffe066; font-weight: 700; }
  .st-hall .st-put { margin-top: 14px; }
  `;
  document.head.appendChild(s);
}
