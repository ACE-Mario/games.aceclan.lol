// Town of ACE Square: Town of ACE (town/, server/games/town.py) played in a walkable 3D village. Every seat gets a house
// round the square, the sky follows the game (night, dawn, the day running down to dusk), the accused stands on the
// gallows in the middle while the town judges them, and a house goes dark (boarded door, a grave in the yard) when its
// owner dies. You play by walking about: knock on a house at night to use your power on them, walk up to one by day to
// vote them onto trial, and judge from the HUD. The town hall's notice board shows the state of the game, and the
// bell in front of it starts one (the host's bell menu: start, fill with bots, options). The HUD carries the game's chat
// (speech bubbles pop up over whoever talks), your notebook and last will; walking up to a grave reads that player's
// will. Bots and people playing from the page stand on their doorsteps and walk to the gallows to watch each trial.
// Full screen (G) opens the normal Town of ACE page (options, the full chat) over the village, in sync with the same room.
//
// Shared state: server/games/townsquare.py (room "hangout-town": which Town of ACE room the village plays). The game
// itself is an ordinary Town of ACE room, joined with watch: true (server.py) so walking in doesn't take a seat; if
// you already have a seat in it (you joined from the page or Discord) you get it back, role and all.
// Plugs in the same way as the Game Show Studio (rooms/studio.js).

// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs). Those worlds rebuild the village from
// plain shapes and play Town of ACE from a menu, so the export leaves out what only makes sense in a browser: the
// 380 m sky dome (it became a solid grey ball round the whole room), the hills (half-buried giant balls) and most of
// the 420 m outside lawn; the bell opens the Town of ACE menu; houses get no "Use" prompt and their name plates show a
// family name instead of "Empty house / Walk up to move in", and the notice board explains the game, not the web HUD.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);
const FAMILIES = ["The Millers", "The Thatchers", "The Coopers", "The Bakers", "The Weavers", "The Fletchers", "The Smiths", "The Tanners",
  "The Chandlers", "The Potters", "The Masons", "The Carters", "The Shepherds", "The Brewers", "The Fishers", "The Wrights"];
const W = 56, D = 56, WALL_H = 2.4;
const SQUARE = "hangout-town";
const RING = 19;                                   // houses stand round the square this far from the middle
const HOUSES = 16;                                 // Town of ACE's most players
const HOUSE = { w: 3.8, d: 3.4, h: 2.9 };
const GALLOWS = { x: 0, z: 0, w: 4.4, d: 4.4, h: 0.42 };
const TRAP = { x: 0, z: -0.5 };                    // the trapdoor (where the accused stands)
const HALL = { x: 0, z: -22.2, w: 11, d: 6, h: 5.2 };
const BELL = { x: 4.4, z: -16.4 };
const LAMPS = [[-7.5, 7.5], [7.5, 7.5], [-7.5, -7.5], [7.5, -7.5]];
const PLASTER = ["#e9dcc0", "#d9c7a6", "#e5d3b8", "#cdbb9c", "#efe4cf", "#d8c3a5", "#e2cfae", "#cfc0a8"];
const TRIMS = ["#3f6b5a", "#7a3b2e", "#34557a", "#6b5a2a", "#5a3f6b", "#2f5f6b", "#7a5a3b", "#4a6b3a"];   // doors and flower boxes
const ROOFS = ["#8a3b2b", "#6b3a2a", "#7b4a2f", "#5b3b2f", "#8f4a34", "#6e2f26", "#7a5130", "#5e4433"];
const PHASES = {
  "": ["Town of ACE", ""], night: ["Night", "The town sleeps."], dawn: ["Dawn", "The sun comes up on the town."],
  day: ["Day", "Talk it out, then vote someone onto trial."], defence: ["Trial", "The accused has a moment to speak."],
  judgement: ["Judgement", "Guilty or innocent?"], verdict: ["Verdict", ""], hunter: ["Last shot", "A Hunter raises their bow."],
  done: ["Game over", ""],
};
// Night power words (town.py ACT_WORDS) as the "-ing" form the HUD says ("Stunning Ana", not "Stuning Ana").
const ING = { Check: "Checking", Protect: "Protecting", Watch: "Watching", Stun: "Stunning", Kill: "Killing",
  Shoot: "Shooting", Guard: "Guarding", Follow: "Following" };
const ingOf = verb => ING[verb] || `${verb}ing`;
// Where the town stands to watch a trial: a ring round the gallows (stand-ins walk here from their doorsteps).
const CROWD_R = 5.4;
const WALK = 2.4;                                  // how fast stand-ins walk, metres a second
const CHAT_LINES = 5;                              // how many chat lines the HUD shows (3 on phones)
// "-ing" words for the HUD line ("Framing Bo"); verbs not listed just get "ing" added.
const DOING = { Frame: "Framing" };

// The avatar module main.js already loaded (same URL, so the character models are shared, not loaded twice).
const avatarUrl = (performance.getEntriesByType("resource").map(e => e.name).find(n => /\/hangout\/avatar\.js(\?|$)/.test(n)))
  || new URL("../avatar.js?v=20261227rf", import.meta.url).href;
const AV = await import(avatarUrl);

/** The address of a game's page: games live in category folders (shared/paths.js: town is /party/town/). */
function gameUrl(id, params) {
  let u;
  try { u = window.AcePaths && window.AcePaths.path ? new URL(window.AcePaths.path(id), location.href) : null; } catch { u = null; }
  if (!u) u = new URL(`../${id}/`, location.href);
  for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
  return u.href;
}

export default {
  id: "townsquare",
  name: "Town of ACE Square",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile, low = kit.quality === "low";
    const me = () => kit.me();
    let inside = false;
    const N = { sq: null, st: null, game: null, code: null, v: null, at: 0, err: "" };
    const stand = new Map();                     // player id -> stand-in avatar (people who aren't here in 3D: bots, the page, Discord)
    const ui = { phaseKey: "", trapOpen: 0, trapWant: 0, dropSeat: null, onGallows: false, todDay: 0.4 };

    // ---- The ground, the town wall and the land beyond it ------------------------------------------------------------
    kit.sky("#bfe0ff", [45, 170]);
    kit.room({ w: W, d: D, h: WALL_H, ceiling: false, shine: 0,
      floorMaterial: new THREE.MeshStandardMaterial({ map: grass(THREE, 14), roughness: 1 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: stone(THREE, 10, 1), roughness: 0.95 }) });
    kit.music("chill");
    kit.probe({ x: 0, y: 3, z: 4, intensity: 0.12 });   // outdoors the sky makes the probe bright: kept low so Medium/High match Low
    // chunky caps and battlements along the town wall (one merged model)
    const capParts = [];
    for (const [x, z, w, d] of [[0, -D / 2 - 0.2, W + 1, 0.7], [0, D / 2 + 0.2, W + 1, 0.7], [-W / 2 - 0.2, 0, 0.7, D + 1], [W / 2 + 0.2, 0, 0.7, D + 1]]) {
      capParts.push({ w: w + 0.1, h: 0.24, d: d + 0.1, x, z, y: WALL_H, r: 0.012, color: "#8c8577" });
      const along = w > d, len = along ? w : d, n = Math.floor(len / 2.4);
      for (let k = 0; k < n; k++) {
        const o = -len / 2 + (k + 0.5) * (len / n);
        if (Math.abs(z - D / 2 - 0.2) < 0.01 && Math.abs(o) < 3.4) continue;     // leave the gate clear
        capParts.push({ w: along ? 1.0 : 0.62, h: 0.5, d: along ? 0.62 : 1.0, x: along ? x + o : x, z: along ? z : z + o, y: WALL_H + 0.22, r: 0.012, color: "#9a9284" });
      }
    }
    kit.model({ parts: capParts, shadow: false });
    const LAWN = EXPORT ? 190 : 420;              // (export) just past the forest, so the room doesn't spill into its neighbours
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(LAWN, LAWN), new THREE.MeshStandardMaterial({ map: grass(THREE, 80), roughness: 1 }));
    outside.rotation.x = -Math.PI / 2; outside.position.y = -0.03; outside.receiveShadow = true;
    liveObj(outside);                              // 420 m of lawn: not cut up and baked (no lamps out there)
    kit.add(outside);
    forest(kit, low ? 60 : mobile ? 90 : 150);
    if (!EXPORT) hills(kit);

    // ---- Paths and the cobbled square ---------------------------------------------------------------------------------
    const cob = new THREE.Mesh(new THREE.CircleGeometry(12.5, 56), new THREE.MeshStandardMaterial({ map: cobbles(THREE, 5), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    cob.rotation.x = -Math.PI / 2; cob.position.y = 0.012; cob.receiveShadow = true;
    kit.add(cob);
    const pathMat = new THREE.MeshStandardMaterial({ map: cobbles(THREE, 1.2, 6), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const [x, z, w, d] of [[0, 20, 3.2, 16.5], [0, -14.5, 3.2, 4.5]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), pathMat);
      p.rotation.x = -Math.PI / 2; p.position.set(x, 0.01, z); p.receiveShadow = true;
      kit.add(p);
    }
    // a little ring path in front of the houses
    const ring = new THREE.Mesh(new THREE.RingGeometry(RING - 4.6, RING - 2.8, 96, 1, Math.PI * 0.62, Math.PI * 1.76),
      new THREE.MeshStandardMaterial({ color: "#9c8f78", roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));   // 2 mm under the paths: offsets keep them from flickering far away
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.008; ring.receiveShadow = true;
    kit.add(ring);

    // ---- The gate (way out) -------------------------------------------------------------------------------------------
    const hall = kit.engine.hasArea("hallway");
    kit.door({ to: hall ? "hallway" : "lounge", id: "townsquare.main", x: 0, z: D / 2, facing: Math.PI, color: "#f0b44c", style: "doors", wood: "#5a3a20" });
    for (const s of [-1, 1]) {
      kit.model({ x: s * 2.1, z: D / 2 - 0.1, block: { w: 1.1, d: 1.1, h: 4.4 }, parts: [
        { w: 1.3, h: 0.5, d: 1.3, r: 0.06, color: "#857c6e" },
        { w: 1.1, h: 3.9, d: 1.1, y: 0.4, r: 0.06, color: "#a39a8a" },
        { w: 1.3, h: 0.24, d: 1.3, y: 4.2, r: 0.05, color: "#857c6e" },
        { shape: "cyl", r: 0.86, rTop: 0.04, h: 1.4, sides: 4, ry: Math.PI / 4, y: 4.42, color: "#5a2f26" },
      ] });
    }
    kit.spawn({ x: 0, z: D / 2 - 4, facing: Math.PI });

    // ---- Sky: a dome that follows the time of day, sun, moon and stars ---------------------------------------------------
    const skyU = { top: { value: new THREE.Color("#3a86d6") }, hor: { value: new THREE.Color("#bfe0ff") }, glow: { value: new THREE.Color("#ffb36b") },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, glowK: { value: 0 } };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(190, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 glow; uniform vec3 sunDir; uniform float glowK; varying vec3 vP;
        void main(){ float h = clamp(vP.y, -0.1, 1.0); vec3 c = mix(hor, top, pow(max(h, 0.0), 0.55));
          float s = max(dot(normalize(vP), normalize(sunDir)), 0.0); c += glow * glowK * (pow(s, 6.0) * 0.9 + (1.0 - max(h, 0.0)) * 0.35);
          gl_FragColor = vec4(c, 1.0); }`,
    }));
    dome.renderOrder = -10;
    dome.userData.noShadow = true;
    liveObj(dome);
    if (!EXPORT) kit.add(dome);
    const stars = starField(THREE, low ? 300 : 900);
    if (!EXPORT) kit.add(stars);
    const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: discTex(THREE, "#fff6d8", "#ffcf6b"), transparent: true, depthWrite: false, fog: false }));
    sunSprite.scale.setScalar(26);
    const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex(THREE), transparent: true, depthWrite: false, fog: false }));
    moonSprite.scale.setScalar(16);
    if (!EXPORT) { kit.add(sunSprite); kit.add(moonSprite); }

    // ---- Light -------------------------------------------------------------------------------------------------------
    // The sky light and one sun stay live (the sun turns into the moon at night). The lanterns glow rather than light
    // the town, and the night gets two live lights only: a soft warm light over the square and the trial spotlight.
    const hemi = kit.light({ type: "hemi", color: "#cfe6ff", ground: "#5a4a2e", intensity: 1 });
    const sun = kit.light({ type: "sun", color: "#fff4e0", intensity: 2, x: 20, y: 30, z: 10, target: [0, 0, 0], shadow: true, shadowSize: 30 });
    const lampGlass = kit.mat("#ffe6bd", { flat: false, emissive: "#ffb347", emissiveIntensity: 0, roughness: 0.6 });
    for (const [x, z] of LAMPS) lampPost(kit, x, z, lampGlass);
    if (EXPORT) for (const [x, z] of LAMPS) kit.light({ type: "point", color: "#ffbd6b", intensity: 9, distance: 13, x, y: 3.6, z });   // Roblox/Minecraft light the lanterns themselves
    const nightLight = kit.light({ type: "point", color: "#ffbd6b", intensity: 0, distance: 26, decay: 1.1, x: 0, y: 7, z: 3, live: true, important: true });
    // the spotlight on the gallows during a trial
    const trialSpot = kit.light({ type: "spot", color: "#ffe3b0", intensity: 0, distance: 22, angle: 0.32, penumbra: 0.6, x: 0, y: 11, z: 7, target: [TRAP.x, GALLOWS.h, TRAP.z], live: true, important: true });

    // ---- The gallows in the middle --------------------------------------------------------------------------------------
    const G = gallows(kit);

    // ---- A well -------------------------------------------------------------------------------------------------------
    kit.model({ x: -8, z: 9.5, block: { w: 2, d: 2, h: 0.9 }, parts: [
      { shape: "cyl", r: 1.0, h: 0.2, sides: 24, color: "#7d766b" },
      { shape: "cyl", r: 0.92, h: 0.85, sides: 24, color: "#9a9284" },
      { shape: "cyl", r: 1.0, h: 0.16, sides: 24, y: 0.82, color: "#7d766b" },
      { shape: "cyl", r: 0.74, h: 0.02, sides: 24, y: 0.9, color: "#1f3a4a" },
      ...[-1, 1].map(s => ({ w: 0.16, h: 1.4, d: 0.16, x: s * 0.86, y: 0.9, r: 0.03, color: "#5a3c26" })),
      { shape: "cyl", r: 0.08, h: 1.62, rz: Math.PI / 2, y: 1.78, color: "#3f2b1c" },
      ...[-1, 1].map(s => ({ w: 2.3, h: 0.14, d: 0.86, y: 2.24 + 0.0, z: s * 0.36, rx: s * 0.5, r: 0.04, color: "#8a3b2b" })),
      { shape: "cyl", r: 0.2, rTop: 0.18, h: 0.3, sides: 12, y: 1.3, color: "#6b4a2e" },   // the bucket
    ] });

    // ---- The town hall, its notice board and the bell ---------------------------------------------------------------------
    townHall(kit);
    const board = kit.canvas({ w: 6.2, h: 3.4, px: 1024, x: HALL.x, y: 2.75, z: HALL.z + HALL.d / 2 + 0.06, draw: (g, w, h) => drawBoard(g, w, h) });
    const bellRig = bellPost(kit);
    if (EXPORT) kit.use({ x: BELL.x, z: BELL.z + 1.1, r: 2.2, label: "Play Town of ACE", onUse: () => kit.launch("town", "Town of ACE") });
    else kit.use({ x: BELL.x, z: BELL.z + 1.1, r: 2.2, label: "Ring the town bell", onUse: () => bellUse() });

    // ---- Houses round the square: house i belongs to seat i -------------------------------------------------------------
    const houses = [];
    const span = Math.PI * 0.64, start = Math.PI * 0.18;        // from about 40° off the gate, round to the hall on each side
    for (let i = 0; i < HOUSES; i++) {
      const side = i % 2 ? -1 : 1, k = Math.floor(i / 2);       // seat 0 east, 1 west, 2 east... so small games fill both sides
      const th = side * (start + (k / 7) * span);
      houses.push(house(kit, i, th));
    }

    // ---- Live state ---------------------------------------------------------------------------------------------------

    function connectSquare() {
      if (N.sq) return;
      const s = N.sq = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: SQUARE }, r => {
        if (r && r.error) { N.err = "The square isn't on this games server yet (it needs a restart)."; refresh(); }
      }));
      s.on("state", st => { N.st = st; N.err = ""; onSquare(); });
      s.on("connect_error", () => { N.err = "The games server is offline, so the town can't play right now."; refresh(); });
    }
    function sqAct(type, data = {}) {
      return new Promise(resolve => {
        if (!N.sq || !N.sq.connected) { kit.toast("The square isn't connected to the games server."); return resolve(false); }
        N.sq.timeout(6000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 4000); return resolve(false); }
          resolve(true);
        });
      });
    }
    function onSquare() {
      const g = N.st.game;
      if (!g) closeGame();
      else if (g.room !== N.code) openGame(g);
      refresh();
    }
    function openGame(g) {
      closeGame();
      N.code = g.room;
      const s = N.game = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: g.room, watch: true }, r => {
        if (r && r.error) {
          if (/no room|doesn't exist|not found/i.test(r.error)) sqAct("gone", { room: g.room });
          else kit.toast(r.error, 4000);
        }
      }));
      s.on("state", v => onGame(v));
    }
    function closeGame() {
      if (N.game) { N.game.disconnect(); N.game = null; }
      N.code = null; N.v = null;
      // a new game (or none) starts with an empty chat log and notebook
      chatLog.length = 0; chatTail = ""; notesSeen = -1; notesNew = false;
      if (notesP) notesP.close();
      refresh();
    }
    function act(type, data = {}) {
      return new Promise(resolve => {
        if (!N.game || !N.game.connected) { kit.toast("Not connected to the game yet."); return resolve(false); }
        N.game.timeout(6000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 3500); return resolve(false); }
          resolve(true);
        });
      });
    }

    // ---- What the game's state means for the village --------------------------------------------------------------------
    function phase() { return N.v && N.v.started ? N.v.phase || "" : ""; }
    function residents() {
      // who lives in each house: in the lobby the seated players in order, in a game the seats
      const v = N.v;
      if (!v) return [];
      if (v.started && v.people) return v.people.map(p => ({ ...p }));
      return (v.players || []).filter(p => p.role === "player").slice(0, HOUSES).map((p, i) => ({ seat: i, id: p.id, name: p.name, alive: true, bot: p.bot, online: p.online, lobby: true }));
    }
    function mySeat() {
      const v = N.v;
      if (!v) return null;
      if (v.started) return v.mySeat ?? null;
      const i = residents().findIndex(p => p.id === me().id);
      return i < 0 ? null : i;
    }

    function onGame(v) {
      const prev = N.v;
      N.v = v;
      N.at = performance.now();
      const ph = phase();
      chatIn(v, prev);
      notesIn(v, prev);
      const key = `${v.started ? 1 : 0}:${v.day || 0}:${ph}:${v.trials || 0}`;
      if (key !== ui.phaseKey) {
        const was = prev && prev.started ? prev.phase : "";
        ui.phaseKey = key;
        onPhase(ph, was, v, prev);
      }
      refresh();
    }

    function onPhase(ph, was, v, prev) {
      const seat = mySeat();
      const alive = !!v.alive;
      // The first state after walking in (or after the game changes) only sets the scene: no bells, no "night falls"
      // teleport home and no dawn news for a phase that started before you got here. Only someone who rejoins while
      // they're on trial is still put on the gallows.
      if (!prev) {
        if (ph === "defence" || ph === "judgement") {
          if (v.accused != null && v.accused === seat && inside) { kit.teleport({ x: TRAP.x, z: TRAP.z, facing: 0 }); ui.onGallows = true; }
        }
        ui.trapWant = 0; ui.dropSeat = null;
        return;
      }
      if (ph === "night" && inside) {
        bell(was ? 2 : 3);
        if (seat != null && alive) goHome(seat, "Night falls. You head home and bar the door.");
      }
      if (ph === "dawn" && inside) {
        bell(1);
        const dead = (v.lastNight || []).map(i => (v.people[i] || {}).name).filter(Boolean);
        kit.toast(dead.length ? `Dawn. ${dead.join(" and ")} didn't wake up.` : "Dawn. Everyone made it through the night.", 5000);
      }
      if (ph === "defence") {
        const acc = v.accused;
        if (inside) kit.toast(`${(v.people[acc] || {}).name || "Someone"} is on trial! To the gallows.`, 4000);
        if (acc != null && acc === seat && inside) {
          kit.teleport({ x: TRAP.x, z: TRAP.z, facing: 0 });
          ui.onGallows = true;
        }
      }
      if (ph === "verdict" && v.lastJudge) {
        const j = v.lastJudge;
        if (j.dead) {
          ui.dropSeat = j.seat; ui.dropT = 0;
          setTimeout(() => { ui.trapWant = 1; }, 1200);
          if (j.seat === seat && inside) setTimeout(() => { goHome(seat, "The town found you guilty. Your house goes dark."); ui.onGallows = false; }, 2600);
        } else if (j.seat === seat && inside && ui.onGallows) {
          setTimeout(() => { kit.teleport({ x: TRAP.x, z: GALLOWS.z + GALLOWS.d / 2 + 1.2, facing: 0 }); ui.onGallows = false; }, 2200);
        }
      }
      if (ph !== "verdict") { ui.trapWant = 0; ui.dropSeat = null; }
      if (ph === "done" && inside) {
        bell(4);
        kit.toast(v.result || "Game over.", 6000);
      }
      if (prev && !prev.started && v.started && inside) {
        bell(3);
        kit.toast(seat != null ? `The game is on. You live in house ${seat + 1}.` : "The game is on. You're watching from the square.", 5000);
      }
    }

    // ---- Town talk: the game's chat in the square -----------------------------------------------------------------------
    // The Town of ACE chat (town by day, the pack's at night, the graveyard's for the dead) shows in the HUD, and each
    // new line someone says pops up as a speech bubble over them: over their stand-in for bots and people on the page,
    // over their own avatar for people walking round the square. Bots claim roles and accuse people in the chat, so
    // without this the square hid half the game behind the Full game button.
    const chatLog = [];                          // the lines the HUD shows: { ch, text, kind, name }
    let chatTail = "";                           // the last line seen, so a new state only adds what's new
    const lineKey = m => `${m.ch}|${m.kind}|${m.seat}|${m.text}`;
    function chatIn(v, prev) {
      const list = Array.isArray(v.chat) ? v.chat : [];
      if (!list.length) return;
      // the new lines are the ones after the last line we saw (the list is the newest 150, so look from the end)
      let from = 0;
      if (prev && chatTail) {
        const at = list.map(lineKey).lastIndexOf(chatTail);
        from = at >= 0 ? at + 1 : Math.max(0, list.length - 3);
      } else {
        from = Math.max(0, list.length - CHAT_LINES);    // first state: fill the log, no bubbles for old lines
      }
      const fresh = list.slice(from);
      chatTail = lineKey(list[list.length - 1]);
      for (const m of fresh) chatLog.push(m);
      chatLog.splice(0, Math.max(0, chatLog.length - 30));
      if (!prev) return;
      for (const m of fresh) if (m.kind === "chat" && m.seat != null) bubbleFor(m);
    }
    function bubbleFor(m) {
      if (!inside) return;
      const r = residents()[m.seat];
      if (!r) return;
      const text = m.ch === "wolves" ? `🐺 ${m.text}` : m.text;
      const a = stand.get(r.id);
      if (a) { a.say(text); return; }
      const o = window.hangout && window.hangout.people && window.hangout.people.get(r.id);
      if (o && o.avatar && o.area === kit.area.id) o.avatar.say(text);      // someone walking round the square
    }
    /** Which chat your next line goes to, or null with the reason you can't talk now. */
    function sayChannel() {
      const v = N.v, ph = phase(), seat = mySeat();
      if (!v || !v.started || v.over) return [null, "The chat opens when the game starts."];
      if (seat == null) return [null, "Watchers can't talk in the town's chat."];
      if (!v.alive) return ["dead", "Talk with the dead"];
      if (ph === "night") return v.myTeam === "wolves" ? ["wolves", "Whisper to the pack"] : [null, "The town is asleep."];
      return ["town", "Talk to the town"];
    }
    function say(text) {
      const [ch] = sayChannel();
      text = String(text || "").trim();
      if (!ch || !text) return Promise.resolve(false);
      return act("chat", { text, ch });
    }

    // ---- Your notebook (night results) and last will ------------------------------------------------------------------
    let notesSeen = -1, notesNew = false;
    function notesIn(v, prev) {
      const n = Array.isArray(v.notes) ? v.notes.length : 0;
      if (prev && n > notesSeen && notesSeen >= 0 && inside) {
        const last = v.notes[n - 1];
        notesNew = true;
        if (last && last.text) kit.toast(`Notebook: ${last.text}`, 6000);
      }
      if (!prev && n < notesSeen) notesNew = false;
      notesSeen = n;
    }
    let notesP = null, willTimer = 0;
    function openNotes() {
      const v = N.v;
      if (!v || !v.started) { kit.toast("Your notebook starts when the game does."); return; }
      notesNew = false;
      const notes = [...(v.notes || [])].reverse();
      const alive = !!v.alive, seated = mySeat() != null;
      const p = notesP = kit.panel({ title: "Your notebook", html: `<div class="ts-notes">
        ${v.role ? `<p class="ts-n-role"><b>You're the ${esc(v.role.name)}.</b> ${esc(v.role.about || "")}<br><i>${esc(v.role.goal || "")}</i></p>` : ""}
        <ol class="ts-n-list">${notes.length ? notes.map(n => `<li class="${esc(n.kind || "")}"><small>Day ${n.day}</small> ${esc(n.text)}</li>`).join("") : "<li class=muted>Nothing yet.</li>"}</ol>
        ${seated ? `<label class="ts-n-will">Your last will <small>(read out to everyone when you die)</small>
          <textarea maxlength="400" rows="4" ${alive ? "" : "disabled"} placeholder="Who you are, what you found, who you suspect...">${esc(v.will || "")}</textarea></label>
          <p class="ts-n-saved muted">${alive ? "Saves as you type." : "Your will has been read."}</p>` : ""}
      </div>`, onClose: () => { if (notesP === p) notesP = null; refresh(); } });
      const box = p.el.querySelector("textarea");
      if (box && alive) box.addEventListener("input", () => {
        clearTimeout(willTimer);
        const note = p.el.querySelector(".ts-n-saved");
        note.textContent = "Saving...";
        willTimer = setTimeout(() => act("will", { text: box.value }).then(ok => { note.textContent = ok ? "Saved." : "Not saved."; }), 700);
      });
      refresh();
    }
    /** Walk up to a dead player's grave: who they were, how they died and their last will. */
    function openGrave(i) {
      const v = N.v, r = residents()[i];
      if (!v || !r) return;
      const role = r.role ? (v.roleNames || {})[r.role] : "";
      kit.panel({ title: `Here lies ${r.name}`, html: `<div class="ts-notes">
        <p>${role ? `The ${esc(role)}. ` : ""}${r.death ? `${esc(cap(howDied(r.death.how)))} on day ${r.death.day}.` : ""}</p>
        ${r.will ? `<p class="ts-n-label">Their last will</p><blockquote class="ts-n-q">${esc(r.will)}</blockquote>` : "<p class=muted>They left no will.</p>"}
      </div>` });
    }

    function goHome(seat, msg) {
      const h = houses[seat];
      if (!h || !inside) return;
      kit.teleport({ x: h.step.x, z: h.step.z, facing: h.facing });
      if (msg) kit.toast(msg, 4000);
    }

    // ---- Using things ----------------------------------------------------------------------------------------------------
    async function bellUse() {
      if (!N.sq || !N.sq.connected) { kit.toast(N.err || "The square isn't connected to the games server."); connectSquare(); return; }
      const v = N.v;
      if (!N.st || !N.st.game) return startGame();
      if (!v) { kit.toast("Joining the town's game…"); if (!N.game) openGame(N.st.game); return; }
      if (!v.started || v.over) {
        if (v.isHost) return openBellMenu();       // the host gets the menu: start, fill with bots, options
        if (mySeat() == null) return act("seat", { play: true }).then(ok => ok && kit.toast("You've moved in. Find your house round the square."));
        return kit.toast(`Waiting for ${N.st.game.by} to ring the bell and start.`);
      }
      openFull();
    }
    /** The host's bell menu in the lobby. Starting is a button here (not the first ring of the bell), so whoever made the
     *  game can wait for friends to move in, top the town up with bots and look at the options first. */
    function openBellMenu() {
      const n = residents().length, ready = n >= 4, mine = mySeat() != null;
      const p = kit.panel({ title: "The town bell", html: `<div class="ts-menu">
        <p>${n} of 16 houses taken${ready ? "." : ". At least 4 are needed to play."} Bots fill empty houses and play along.</p>
        <button class="btn primary ts-start" type="button" ${ready ? "" : "disabled"}>Ring for the game to start</button>
        ${n < 6 ? `<button class="btn ts-fill" type="button">Fill the town with bots (up to 6)</button>` : ""}
        <button class="btn ts-bot" type="button" ${n >= 16 ? "disabled" : ""}>Add one bot</button>
        ${mine ? "" : `<button class="btn ts-in" type="button">Move into a house myself</button>`}
        <button class="btn ts-opts" type="button">Roles and timers (full screen)</button>
        ${N.st && N.st.game && N.st.game.byId === me().id ? `<button class="btn ghost ts-close" type="button">Close this game</button>` : ""}
      </div>` });
      const on = (sel, fn) => { const b = p.el.querySelector(sel); if (b) b.addEventListener("click", fn); };
      on(".ts-start", () => { p.close(); bell(2); act("start"); });
      on(".ts-fill", () => { p.close(); act("fill_bots"); });
      on(".ts-bot", () => { p.close(); act("add_bot"); });
      on(".ts-in", () => { p.close(); act("seat", { play: true }); });
      on(".ts-opts", () => { p.close(); openFull(); });
      on(".ts-close", async () => { p.close(); await sqAct("end"); });
    }
    let starting = false;
    async function startGame() {
      if (starting) return;
      starting = true;
      kit.toast("Ringing the bell for a new game…");
      bell(2);
      try {
        const code = await new Promise((resolve, reject) => {
          const s = kit.live.connect();
          const t = setTimeout(() => { s.disconnect(); reject(new Error("The games server didn't answer.")); }, 9000);
          s.on("connect", () => s.emit("create", { game: "town", playerId: me().id, name: me().name || "Guest" }, r => {
            clearTimeout(t);
            s.disconnect();
            if (r && r.room) resolve(r.room); else reject(new Error((r && r.error) || "Couldn't start a game."));
          }));
        });
        if (await sqAct("game", { room: code, over: true })) kit.toast("A new game! Everyone who wants to play: ring the bell to move into a house.", 5000);
      } catch (e) {
        kit.toast(e.message || "Couldn't start a game.", 5000);
      } finally { starting = false; }
    }

    function houseAction(i) {
      // what walking up to house i lets you do right now: [label, fn] or null
      const v = N.v, ph = phase(), seat = mySeat(), res = residents(), r = res[i];
      if (!v) return null;
      if (!v.started || v.over) {
        if (v.started && v.over) return r && !r.alive ? [r.will ? `Read ${r.name}'s last will` : `Visit ${r.name}'s grave`, () => openGrave(i)] : null;
        if (!r && seat == null) return ["Move into this house", () => act("seat", { play: true }).then(ok => ok && kit.toast("Welcome home! The bell by the town hall starts the game."))];
        if (r && r.id === me().id) return ["Move out (just watch)", () => act("seat", { play: false })];
        return null;
      }
      if (!r) return null;
      if (!r.alive) return [r.will ? `Read ${r.name}'s last will` : `Visit ${r.name}'s grave`, () => openGrave(i)];
      if (ph === "hunter" && v.hunter === seat && seat != null) return [`Shoot ${r.name}`, () => act("hunt", { target: i })];
      if (seat == null || !v.alive || i === seat && ph !== "night") return null;
      if (ph === "night" && v.canAct && v.role) {
        if (v.myTarget === i) return [`Stop: don't ${v.role.verb.toLowerCase()} ${r.name}`, () => act("act", { target: null })];
        if ((v.targets || []).includes(i)) return [`${v.role.verb} ${i === seat ? "yourself" : r.name}`, () => act("act", { target: i })];
        return null;
      }
      if (ph === "day" && i !== seat) {
        if (v.myVote === i) return [`Take back your vote on ${r.name}`, () => act("vote", { target: null })];
        return [`Vote to put ${r.name} on trial`, () => act("vote", { target: i })];
      }
      return null;
    }

    function judge(j) { act("judge", { vote: N.v && N.v.myJudge === j ? null : j }); }

    // ---- Full screen: the Town of ACE page over the village ---------------------------------------------------------------
    let focusP = null;
    function openFull() {
      if (!N.code) { kit.toast("No game yet. Ring the bell by the town hall to start one."); return; }
      const src = gameUrl("town", { room: N.code, embed: "1" });
      const p = focusP = kit.panel({ title: "Town of ACE", wide: true,
        html: `<iframe src="${src}" title="Town of ACE" allow="autoplay; clipboard-write"
          style="display:block;width:100%;height:100%;border:0;background:#0b0d16"></iframe>
          <button type="button" class="ts-back">✕ Back to the square</button>`,
        onClose: () => { if (focusP === p) focusP = null; refresh(); } });
      const box = p.el.closest(".panel");
      if (box) {
        Object.assign(box.style, { width: "100vw", height: "100dvh", maxHeight: "100dvh", borderRadius: "0", overflow: "hidden", border: "0" });
        const head = box.querySelector("header");
        if (head) head.style.display = "none";
      }
      Object.assign(p.el.style, { padding: "0", flex: "1", overflow: "hidden", position: "relative" });
      p.el.querySelector(".ts-back").addEventListener("click", () => p.close());
      refresh();
    }

    // ---- The HUD card ----------------------------------------------------------------------------------------------------
    const hud = makeHud();
    function makeHud() {
      injectCss();
      const el = document.createElement("aside");
      el.className = "ts-hud";
      el.hidden = true;
      el.innerHTML = `<div class="ts-top"><i class="ts-ico"></i><b class="ts-title"></b><span class="ts-clock"></span></div>
        <p class="ts-role"></p><p class="ts-sub"></p>
        <ol class="ts-chat" aria-live="polite"></ol>
        <form class="ts-say"><input type="text" maxlength="300" autocomplete="off" enterkeyhint="send"><button type="submit">Say</button></form>
        <div class="ts-btns">
          <button type="button" class="ts-g">Guilty</button><button type="button" class="ts-i">Innocent</button>
          <button type="button" class="ts-skip">Skip the day</button><button type="button" class="ts-mayor">Reveal as Mayor</button>
          <button type="button" class="ts-home">Go home</button>
          <button type="button" class="ts-notes-b">Notebook<i class="ts-dot" hidden></i></button>
          <button type="button" class="ts-full">Full game <kbd>G</kbd></button></div>`;
      el.querySelector(".ts-g").addEventListener("click", () => judge("guilty"));
      el.querySelector(".ts-i").addEventListener("click", () => judge("innocent"));
      el.querySelector(".ts-skip").addEventListener("click", () => act("vote", { target: N.v && N.v.myVote === "skip" ? null : "skip" }));
      el.querySelector(".ts-mayor").addEventListener("click", () => act("reveal"));
      el.querySelector(".ts-home").addEventListener("click", () => { const s = mySeat(); if (s != null) goHome(s); });
      el.querySelector(".ts-full").addEventListener("click", () => openFull());
      el.querySelector(".ts-notes-b").addEventListener("click", () => openNotes());
      // the chat box: Enter sends, Esc gives the keys back to walking
      const form = el.querySelector(".ts-say"), input = form.querySelector("input");
      form.addEventListener("submit", e => {
        e.preventDefault();
        const t = input.value;
        if (!t.trim()) { input.blur(); return; }
        say(t).then(ok => { if (ok) input.value = ""; });
      });
      input.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") input.blur(); });
      input.addEventListener("keyup", e => e.stopPropagation());
      let last = "", chatSig = "";
      return {
        el,
        render() {
          if (!inside) { el.hidden = true; return; }
          el.hidden = !!focusP;
          const v = N.v, ph = phase(), seat = mySeat();
          const [title, blurb] = PHASES[v && v.over ? "done" : ph] || PHASES[""];
          const day = v && v.started && v.day ? ` · Day ${v.day}` : "";
          const left = v && v.started && !v.over ? Math.max(0, (v.remaining || 0) - (performance.now() - N.at) / 1000) : 0;
          const clock = left ? (left >= 60 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}` : String(Math.ceil(left))) : "";
          let role = "", sub = N.err;
          if (!sub) {
            if (!N.st) sub = "Connecting to the town…";
            else if (!N.st.game) sub = "No game yet. Ring the bell by the town hall to start one.";
            else if (!v) sub = "Joining the game…";
            else if (!v.started) {
              const n = residents().length;
              sub = seat != null ? `You live in house ${seat + 1}. ${n} of 4+ houses taken. ${v.isHost ? "Ring the bell to start." : `${N.st.game.by} rings the bell to start.`}`
                : "Ring the bell, or walk up to an empty house, to move in.";
            } else if (v.over) sub = v.result || "Game over.";
            else {
              const acc = v.accused != null ? (v.people[v.accused] || {}).name : "";
              if (seat == null) sub = "You're watching. " + (ph === "defence" || ph === "judgement" ? `${acc} is on trial.` : blurb);
              else if (!v.alive) sub = ph === "hunter" && v.hunter === seat ? "Take your last shot: walk up to a house." : "You're dead. Your house is dark, but you can watch, and talk with the other dead below.";
              else if (ph === "night") sub = v.canAct ? (v.myTarget != null ? `${ingOf(v.role.verb)} ${(v.people[v.myTarget] || {}).name}. Walk to another house to change.` : `Walk up to a house to ${v.role.verb.toLowerCase()} whoever lives there.`) : "Stay home and sleep. The night is for powers.";
              else if (ph === "day") sub = `${v.need} votes put someone on trial. Walk up to a house to vote.${v.myVote === "skip" ? " You voted to skip." : v.myVote != null ? ` You voted for ${(v.people[v.myVote] || {}).name}.` : ""}`;
              else if (ph === "defence") sub = v.accused === seat ? "You're on the gallows. Defend yourself!" : `${acc} is on the gallows. Hear them out.`;
              else if (ph === "judgement") sub = v.accused === seat ? "The town is judging you." : v.myJudge ? `You said ${v.myJudge}. ${v.judged} have judged.` : `Is ${acc} guilty or innocent?`;
              else if (ph === "verdict" && v.lastJudge) sub = `${(v.people[v.lastJudge.seat] || {}).name}: ${v.lastJudge.guilty} guilty, ${v.lastJudge.innocent} innocent. ${v.lastJudge.dead ? "Executed." : "Spared."}`;
              else if (ph === "hunter") sub = v.hunter === seat ? "Take your last shot: walk up to a house." : "A Hunter is taking their last shot.";
              else sub = blurb;
              if (v.role) role = `You're the ${v.role.name}${v.alive ? "" : " (dead)"}`;
            }
          }
          // the chat log (redrawn only when a line comes in)
          const lines = chatLog.slice(-(mobile ? 3 : CHAT_LINES));
          const cs = lines.map(lineKey).join("\n") + "|" + (lines.length ? 1 : 0);
          if (cs !== chatSig) {
            chatSig = cs;
            const ol = el.querySelector(".ts-chat");
            ol.innerHTML = lines.map(m => `<li class="ch-${esc(m.ch)} k-${esc(m.kind)}">${m.kind === "chat" && m.name ? `<b>${esc(m.name)}</b> ` : ""}${esc(m.text)}</li>`).join("");
            ol.hidden = !lines.length;
          }
          const [ch, hint] = sayChannel();
          const sayForm = el.querySelector(".ts-say"), sayIn = sayForm.querySelector("input");
          sayForm.hidden = !(v && v.started && !v.over && seat != null);
          sayIn.disabled = !ch;
          sayIn.placeholder = hint;
          sayForm.className = "ts-say" + (ch ? ` ch-${ch}` : "");
          if (!ch && document.activeElement === sayIn) sayIn.blur();
          const sig = [title + day, clock, role, sub, ph, v && v.myJudge, v && v.myVote, seat, v && v.alive, v && v.role && v.role.id, v && v.mayorSeat, !!focusP, N.code, notesNew, hint].join("|");
          if (sig === last) return;
          last = sig;
          el.querySelector(".ts-title").textContent = title + day;
          el.querySelector(".ts-clock").textContent = clock;
          el.querySelector(".ts-ico").className = "ts-ico " + (ph === "night" ? "moon" : ph === "defence" || ph === "judgement" || ph === "verdict" ? "scales" : "sun");
          el.querySelector(".ts-role").textContent = role;
          el.querySelector(".ts-role").hidden = !role;
          el.querySelector(".ts-sub").textContent = sub;
          const judging = !!(v && ph === "judgement" && v.alive && seat != null && v.accused !== seat);
          const g = el.querySelector(".ts-g"), i = el.querySelector(".ts-i");
          g.hidden = i.hidden = !judging;
          g.classList.toggle("on", !!(v && v.myJudge === "guilty"));
          i.classList.toggle("on", !!(v && v.myJudge === "innocent"));
          el.querySelector(".ts-skip").hidden = !(v && ph === "day" && v.alive && seat != null);
          el.querySelector(".ts-skip").textContent = v && v.myVote === "skip" ? "Unskip the day" : "Skip the day";
          el.querySelector(".ts-mayor").hidden = !(v && v.role && v.role.id === "mayor" && v.alive && v.mayorSeat !== seat && ["day", "defence", "judgement"].includes(ph));
          el.querySelector(".ts-home").hidden = seat == null || !(v && v.started && !v.over);
          el.querySelector(".ts-full").hidden = !N.code;
          el.querySelector(".ts-notes-b").hidden = !(v && v.started && seat != null);
          el.querySelector(".ts-dot").hidden = !notesNew;
        },
      };
    }

    // ---- Houses, the board and the stand-ins follow the state ----------------------------------------------------------
    function refresh() {
      const v = N.v, ph = phase(), res = residents(), seat = mySeat();
      const here = new Set([me().id, ...kit.people().map(p => p.id)]);
      const tally = {};
      if (v && v.started && ph === "day") for (const p of res) if (p.votes) tally[p.seat] = p.votes;
      houses.forEach((h, i) => {
        const r = res[i] || null;
        const a = houseAction(i);
        h.use.label = a ? a[0] : "";
        h.use.r = a ? 2.3 : 0;
        h.act = a ? a[1] : null;
        h.set({
          r, mine: seat === i, ph, votes: tally[i] || 0, need: v && v.need, accused: v && v.accused === i && ["defence", "judgement", "verdict"].includes(ph),
          role: r && r.role ? (v.roleNames || {})[r.role] || "" : "", mayor: r && r.mayor, over: !!(v && v.over),
          wolfMate: !!(r && r.role && v.myTeam === "wolves" && (v.roleTeams || {})[r.role] === "wolves"),
          target: !!(v && ph === "night" && v.myTarget === i && v.alive),
          pack: !!(v && ph === "night" && (v.pack || []).some(p => p.pick === i)),
        });
      });
      // stand-ins: residents not walking round the square themselves. They stand on their doorstep (by day turned to
      // look at the house they're voting for), walk to the ring round the gallows to watch a trial, and walk home again.
      const want = new Map();
      const trial = ["defence", "judgement", "verdict"].includes(ph);
      for (const r of res) {
        if (!r.id || here.has(r.id)) continue;
        const onTrial = v && v.accused === r.seat && trial;
        const dropping = ph === "verdict" && ui.dropSeat === r.seat;
        if (!r.alive && !dropping) continue;
        const h = houses[r.seat];
        let at;
        if (onTrial || dropping) at = { x: TRAP.x, z: TRAP.z, f: 0, y: GALLOWS.h };
        else if (trial && v && v.started && !v.over) at = { ...h.crowd, y: 0 };
        else {
          at = { x: h.step.x, z: h.step.z, f: h.facing, y: 0 };
          const t = ph === "day" && typeof r.voteFor === "number" ? houses[r.voteFor] : null;
          if (t) at.f = Math.atan2(t.step.x - h.step.x, t.step.z - h.step.z);
        }
        want.set(r.id, { r, at });
      }
      for (const [id, a] of stand) if (!want.has(id)) { a.group.removeFromParent(); a.dispose && a.dispose(); stand.delete(id); }
      for (const [id, w] of want) {
        let a = stand.get(id);
        if (!a) {
          a = new AV.Avatar(lookFor(w.r.name + id), w.r.name);
          kit.add(a.group);
          stand.set(id, a);
        }
        if (a.name !== w.r.name) a.setName(w.r.name);
        a.home = w.at;
        // new stand-ins, and anyone going onto or off the gallows, are put straight there; everyone else walks (onFrame)
        if (!a.placed || (w.at.y !== a.baseY && !(ph === "verdict" && ui.dropSeat === w.r.seat))) {
          a.group.position.set(w.at.x, w.at.y, w.at.z); a.group.rotation.y = w.at.f; a.group.visible = true;
          a.placed = true; a.baseY = w.at.y;
        }
      }
      board.redraw();
      hud.render();
    }
    function lookFor(seed) {
      let n = 7;
      for (const c of String(seed)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
      const pick = (a, k) => a[(n >>> k) % a.length];
      const styles = (AV.STYLES || []).map(s => s.id);
      return AV.cleanLook({ style: styles.length ? pick(styles, 0) : undefined, body: pick(AV.BODY_COLORS, 3), accent: pick(AV.ACCENT_COLORS, 7),
        skin: pick(AV.SKIN_COLORS.slice(0, 6), 11), hat: (n >>> 15) % 3 ? "none" : pick(AV.HATS, 17), face: "natural" });
    }

    function drawBoard(g, w, h) {
      // a parchment notice pinned to a wooden board
      g.fillStyle = "#3b2616"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#e9d9b4"; g.fillRect(18, 18, w - 36, h - 36);
      g.strokeStyle = "rgba(90,60,30,.35)"; g.lineWidth = 3; g.strokeRect(30, 30, w - 60, h - 60);
      const v = N.v, ph = phase(), res = residents();
      const [title] = PHASES[v && v.over ? "done" : ph] || PHASES[""];
      g.fillStyle = "#3a1f10"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "700 64px Rajdhani, Georgia, serif";
      g.fillText("TOWN OF ACE", w / 2, 78);
      g.font = "700 40px Rajdhani, Georgia, serif";
      g.fillStyle = "#7a2a1a";
      g.fillText(EXPORT ? "How to play" : v && v.started ? `${title}${v.day ? ` · Day ${v.day}` : ""}` : N.st && N.st.game ? "Moving in" : "No game yet", w / 2, 132);
      g.textAlign = "left"; g.fillStyle = "#2b1a0c"; g.font = "600 30px Rajdhani, Georgia, serif";
      const line = (t, y, c) => { g.fillStyle = c || "#2b1a0c"; g.fillText(t, 70, y); };
      if (EXPORT) {
        // (export) nothing redraws this in Roblox/Minecraft: how the game goes, and that the bell opens it
        line("Ring the bell in front of the town hall to open the game.", 205);
        line("Everyone gets a secret role. A few of you are wolves.", 252);
        line("Night: the wolves pick someone to kill, and the town's", 310);
        line("special roles use their powers.", 348);
        line("Day: talk it over, vote someone onto trial at the gallows,", 406);
        line("then judge them guilty or innocent. Find the wolves!", 444);
        return;
      }
      if (!N.st || !N.st.game || !v) {
        line("Ring the bell in front of the town hall to start a game.", 210);
        line("Everyone who wants to play moves into a house round the square.", 252);
        line("Night: knock on a house to use your power on whoever lives there.", 310);
        line("Day: walk up to a house to vote them onto trial at the gallows.", 352);
        line("Judge the accused guilty or innocent. Find the wolves!", 394);
        return;
      }
      if (!v.started) {
        line(`Houses taken: ${res.length} (4 to 16 can play)`, 210);
        res.slice(0, 16).forEach((r, i) => { g.fillText(`${i + 1}. ${r.name}${r.bot ? " (bot)" : ""}`, 70 + (i % 2) * 440, 258 + Math.floor(i / 2) * 36); });
        return;
      }
      if (ph === "day") {
        line(`${v.need} votes put someone on trial. Trials today: ${v.trials} of ${v.maxTrials}`, 200);
        const top = res.filter(r => r.alive && r.votes).sort((a, b) => b.votes - a.votes).slice(0, 5);
        top.forEach((r, i) => line(`${r.name}: ${r.votes} vote${r.votes === 1 ? "" : "s"}`, 248 + i * 38, "#7a2a1a"));
        if (v.skipVotes) line(`Skip the day: ${v.skipVotes}`, 248 + top.length * 38, "#4a5a2a");
        if (!top.length && !v.skipVotes) line("No votes yet.", 248);
      } else if (["defence", "judgement", "verdict"].includes(ph)) {
        const acc = res[v.lastJudge && ph === "verdict" ? v.lastJudge.seat : v.accused];
        g.textAlign = "center"; g.font = "700 54px Rajdhani, Georgia, serif"; g.fillStyle = "#7a2a1a";
        g.fillText(`${acc ? acc.name : "Someone"} is on trial`, w / 2, 230);
        g.font = "600 34px Rajdhani, Georgia, serif"; g.fillStyle = "#2b1a0c";
        if (ph === "judgement") g.fillText(`${v.judged} judged so far`, w / 2, 300);
        if (ph === "verdict" && v.lastJudge) g.fillText(`${v.lastJudge.guilty} guilty, ${v.lastJudge.innocent} innocent: ${v.lastJudge.dead ? "executed" : "spared"}`, w / 2, 300);
        g.textAlign = "left";
      } else if (v.over) {
        g.textAlign = "center"; g.font = "700 44px Rajdhani, Georgia, serif"; g.fillStyle = "#7a2a1a";
        g.fillText(v.result || "Game over", w / 2, 220);
        g.textAlign = "left"; g.font = "600 26px Rajdhani, Georgia, serif";
        res.slice(0, 16).forEach((r, i) => { g.fillStyle = r.alive ? "#2b1a0c" : "#8a6a4a"; g.fillText(`${r.name}: ${(v.roleNames || {})[r.role] || "?"}`, 70 + (i % 2) * 440, 280 + Math.floor(i / 2) * 32); });
        return;
      } else {
        const dead = res.filter(r => !r.alive);
        line(ph === "night" ? "The town sleeps. Powers are at work." : ph === "dawn" ? "The sun comes up..." : "A Hunter takes aim.", 200);
        line(`Alive: ${res.length - dead.length}   Dead: ${dead.length}`, 248);
        dead.slice(-4).forEach((r, i) => line(`† ${r.name}${r.role ? `, the ${(v.roleNames || {})[r.role]}` : ""}${r.death ? ` (${r.death.how}, day ${r.death.day})` : ""}`, 296 + i * 36, "#5a3a2a"));
      }
      // the setup along the bottom
      if (v.setup && v.setup.length) {
        g.font = "600 24px Rajdhani, Georgia, serif"; g.fillStyle = "#5a4a3a";
        g.fillText("In town: " + v.setup.map(([n, c]) => (c > 1 ? `${c} × ${n}` : n)).join(", "), 70, h - 64);
      }
    }

    // ---- Keys: G opens the full game ------------------------------------------------------------------------------------
    const onKey = e => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
      if (document.querySelector(".panel-wrap") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "g") { e.preventDefault(); openFull(); }
    };
    houses.forEach(h => { h.use.onUse = () => { if (h.act) h.act(); }; });

    // ---- Coming and going ---------------------------------------------------------------------------------------------
    let peopleSig = "";
    kit.onEnter(() => {
      inside = true;
      if (!hud.el.isConnected) document.body.appendChild(hud.el);
      addEventListener("keydown", onKey);
      connectSquare();
      refresh();
    });
    kit.onLeave(() => {
      inside = false;
      removeEventListener("keydown", onKey);
      hud.el.remove();
      if (focusP) focusP.close();
      closeGame();
      if (N.sq) { N.sq.disconnect(); N.sq = null; }
      N.st = null; ui.phaseKey = "";
      for (const [, a] of stand) { a.group.removeFromParent(); a.dispose && a.dispose(); }
      stand.clear();
      const sc = kit.root.parent || (window.hangout && window.hangout.scene);
      if (sc) sc.environmentIntensity = 0.45 * (window.hangout?.gfx?.envScale ?? 1);
    });

    // ---- Every frame: the time of day, the trapdoor, people ---------------------------------------------------------------
    let tod = 0.62, hudT = 0, shadowT = 0, lastSunKey = "", peopleT = 0;
    const cA = new THREE.Color(), cB = new THREE.Color(), cC = new THREE.Color();
    const C = k => cC.set(k);
    kit.onFrame((dt, t) => {
      const v = N.v, ph = phase();
      // where the sun should be: 0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset
      const left = v && v.started ? Math.max(0, (v.remaining || 0) - (performance.now() - N.at) / 1000) : 0;
      let want = 0.6;
      if (v && v.started && !v.over) {
        const opts = v.options || {};
        if (ph === "night") { const len = +opts.night || 40; want = 0.86 + 0.32 * (1 - Math.min(1, left / len)); }
        else if (ph === "dawn") want = 0.22 + 0.06 * (1 - Math.min(1, left / 8));
        else if (ph === "day") { const len = +opts.day || 120; want = ui.todDay = 0.3 + 0.45 * (1 - Math.min(1, left / len)); }
        else want = ui.todDay;                                      // trials and the hunter: the clock stops
      } else if (v && v.over) want = v.winner === "wolves" ? 0.02 : 0.42;
      want = ((want % 1) + 1) % 1;
      let d = want - tod;
      if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
      tod = (tod + Math.sign(d) * Math.min(Math.abs(d), dt * Math.max(0.02, Math.abs(d) * 1.4)) + 1) % 1;

      const ang = (tod - 0.25) * Math.PI * 2;
      const el = Math.sin(ang);
      const dayK = smooth(-0.1, 0.22, el), goldK = Math.max(0, 1 - Math.abs(el - 0.02) / 0.24) * smooth(-0.2, 0.0, el);
      const sx = Math.cos(ang), sy = el, sz = -0.38;
      // one light is the sun by day and the moon by night: it fades to nothing as they swap, so nothing jumps
      const sunK = 2.3 * dayK, moonK = 0.45 * (1 - dayK);
      if (sunK >= moonK) {
        sun.position.set(sx * 40, Math.max(3, sy * 40), sz * 40);
        sun.color.copy(cA.set("#ffac5e")).lerp(C("#fff4e0"), smooth(0.05, 0.45, el));
      } else {
        sun.position.set(-sx * 40, Math.max(6, -sy * 40), 14);
        sun.color.set("#9fb4ff");
      }
      sun.intensity = Math.abs(sunK - moonK);
      hemi.color.copy(cA.set("#24346a")).lerp(C("#cfe6ff"), dayK);
      hemi.groundColor.copy(cA.set("#17120d")).lerp(C("#5a4a2e"), dayK);
      hemi.intensity = 0.55 + 0.5 * dayK;
      skyU.top.value.copy(cA.set("#040715")).lerp(C("#2f7ad0"), dayK).lerp(C("#3b4f8a"), goldK * 0.5);
      skyU.hor.value.copy(cB.set("#141c3c")).lerp(C("#bfe0ff"), dayK).lerp(C("#ff9a5a"), goldK * 0.75);
      skyU.sunDir.value.set(sx, sy, sz);
      skyU.glowK.value = goldK;
      sunSprite.position.set(sx * 170, sy * 170, sz * 170);
      sunSprite.visible = sy > -0.12;
      moonSprite.position.set(-sx * 165, -sy * 165 + 10, 60);
      moonSprite.visible = -sy > -0.15;
      stars.material.opacity = Math.max(0, 1 - dayK * 1.6);
      stars.visible = stars.material.opacity > 0.01;
      stars.rotation.y = t * 0.004;
      const sc = kit.root.parent;
      if (sc) {
        if (sc.background && sc.background.isColor) sc.background.copy(skyU.hor.value);
        if (sc.fog) { sc.fog.color.copy(skyU.hor.value); sc.fog.near = 30 + 25 * dayK; sc.fog.far = 120 + 60 * dayK; }
        sc.environmentIntensity = (0.04 + 0.11 * dayK) * (window.hangout?.gfx?.envScale ?? 1);
      }
      const nightK = 1 - dayK;
      lampGlass.emissiveIntensity = 0.1 + 1.9 * nightK;
      if (nightLight) nightLight.intensity = 16 * nightK;
      houses.forEach(h => h.tick(dt, t, nightK));
      // shadows follow the sun (the graphics setting only redraws them when told to on Medium)
      shadowT += dt;
      const sk = Math.round(tod * 400);
      if (shadowT > 0.8 && String(sk) !== lastSunKey) { shadowT = 0; lastSunKey = String(sk); window.hangout && window.hangout.gfx && window.hangout.gfx.shadowsChanged && window.hangout.gfx.shadowsChanged(); }
      // trial spotlight and the trapdoor
      const trial = ["defence", "judgement", "verdict"].includes(ph);
      if (trialSpot) trialSpot.intensity += ((trial ? 60 : 0) - trialSpot.intensity) * Math.min(1, dt * 1.5);
      ui.trapOpen += (ui.trapWant - ui.trapOpen) * Math.min(1, dt * 7);
      G.hinge.rotation.x = ui.trapOpen * Math.PI * 0.5;
      // stand-ins: idle animation, and the one who's executed drops through the trap
      for (const [, a] of stand) {
        if (ph === "verdict" && N.v && N.v.lastJudge && N.v.lastJudge.dead && a.home && a.home.y > 0 && ui.trapWant) {
          a.group.position.y = Math.max(-2.4, a.group.position.y - dt * 4 * ui.trapOpen);
          a.group.visible = a.group.position.y > -2.3;
        }
        // walk to where they should be, then turn to face the right way
        const h = a.home, pos = a.group.position;
        let moving = 0;
        if (h && pos.y === h.y) {
          const dx = h.x - pos.x, dz = h.z - pos.z, dist = Math.hypot(dx, dz);
          let face = h.f;
          if (dist > 0.04) {
            const step = Math.min(dist, WALK * dt);
            pos.x += dx / dist * step; pos.z += dz / dist * step;
            face = Math.atan2(dx, dz);
            moving = dist > 0.25 ? 1 : dist * 4;
          }
          let df = face - a.group.rotation.y; df = Math.atan2(Math.sin(df), Math.cos(df));
          a.group.rotation.y += df * (1 - Math.exp(-8 * dt));
        }
        a.update(dt, moving, 0, { speed: moving * WALK });
      }
      // the HUD clock, and whether someone walked in or out (stand-ins)
      hudT += dt;
      if (hudT > 0.25) { hudT = 0; hud.render(); }
      peopleT += dt;
      if (peopleT > 1) {
        peopleT = 0;
        const sig = kit.people().map(p => p.id).sort().join(",");
        if (sig !== peopleSig) { peopleSig = sig; refresh(); }
      }
      bellRig.tick(dt);
    });

    // ---- The bell's sound (made live, soft) ---------------------------------------------------------------------------
    let actx = null;
    function bell(times = 1) {
      bellRig.swing(times);
      if (!inside) return;
      try {
        actx = actx || new (window.AudioContext || window.webkitAudioContext)();
        for (let k = 0; k < times; k++) {
          const t0 = actx.currentTime + k * 0.9;
          for (const [f, g] of [[392, 0.18], [784, 0.07], [1176, 0.04], [523, 0.05]]) {
            const o = actx.createOscillator(), a = actx.createGain();
            o.type = "sine"; o.frequency.value = f;
            a.gain.setValueAtTime(0, t0); a.gain.linearRampToValueAtTime(g, t0 + 0.01); a.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
            o.connect(a).connect(actx.destination); o.start(t0); o.stop(t0 + 2.7);
          }
        }
      } catch { /* no sound: fine */ }
    }
  },
};

/** Text made safe for the panels' HTML. */
function esc(t) { return String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
/** town.py's death text as a sentence: a night kill is just "the wolves", so it gets its "killed by". */
function howDied(how) { how = String(how || "died"); return /^(the|a|an) /i.test(how) ? `killed by ${how}` : how; }
function cap(t) { t = String(t || ""); return t ? t[0].toUpperCase() + t.slice(1) : t; }

/** Not baked into the room's light (STYLE.md): it moves, shows and hides, or changes colour. (kit.live is AceLive.) */
function liveObj(o) { if (o) o.userData.live = true; return o; }
function smooth(a, b, x) { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); }

// ---- A house ------------------------------------------------------------------------------------------------------------
function house(kit, i, th) {
  const { THREE } = kit;
  const x = Math.sin(th) * RING, z = Math.cos(th) * RING;
  const facing = th + Math.PI;                                       // the front looks at the middle of the square
  const fx = Math.sin(facing), fz = Math.cos(facing);
  const { w, d, h } = HOUSE;
  const PL = PLASTER[i % PLASTER.length], ROOF = ROOFS[(i * 3) % ROOFS.length], TRIM = TRIMS[i % TRIMS.length];
  const TIMBER = "#4a3222", FOOT = "#8a8276";
  // Chunky and clean (hangout/STYLE.md): a few rounded blocks per house, merged into one mesh per colour.
  const F = d / 2;                                                   // the front wall's z
  const WX = 1.18, WY = 1.25, WS = 0.74;                             // windows: x either side, bottom, size
  const parts = [
    { w: w + 0.14, h: 0.5, d: d + 0.14, r: 0.06, color: FOOT },       // stone footing
    { w, h: h - 0.45, d, y: 0.45, r: 0.05, color: PL },              // the walls
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz => ({ w: 0.2, h: h - 0.45, d: 0.2, x: sx * (w / 2 - 0.05), y: 0.45, z: sz * (F - 0.05), r: 0.04, color: TIMBER }))),
    { w: w + 0.06, h: 0.2, d: 0.22, y: h - 0.2, z: F - 0.04, r: 0.04, color: TIMBER },          // beam over the front
    { w: 0.56, h: 1.6, d: 0.56, x: w * 0.27, y: h + 0.75, z: -0.55, r: 0.05, color: "#7a6656" }, // chimney
    { w: 0.7, h: 0.14, d: 0.7, x: w * 0.27, y: h + 2.35, z: -0.55, r: 0.04, color: "#56473c" },
    // the door: frame, door, step and a brass knob
    { w: 1.22, h: 2.12, d: 0.12, y: 0.45, z: F + 0.02, r: 0.03, color: TIMBER },
    { w: 0.94, h: 1.94, d: 0.12, y: 0.47, z: F + 0.06, r: 0.03, color: TRIM },
    { w: 1.5, h: 0.22, d: 0.62, y: 0, z: F + 0.32, r: 0.05, color: FOOT },
    { shape: "ball", r: 0.055, sides: 10, x: 0.3, y: 1.42, z: F + 0.14, color: "#c89b3c", matOpts: { metalness: 0.5, roughness: 0.45 } },
  ];
  for (const sx of [-1, 1]) {
    parts.push(
      { w: WS + 0.18, h: WS + 0.18, d: 0.1, x: sx * WX, y: WY - 0.09, z: F + 0.02, r: 0.03, color: TIMBER },   // frame
      { w: 0.06, h: WS, d: 0.05, x: sx * WX, y: WY, z: F + 0.1, r: 0.015, color: TIMBER },                       // cross bars
      { w: WS, h: 0.06, d: 0.05, x: sx * WX, y: WY + WS / 2 - 0.03, z: F + 0.1, r: 0.015, color: TIMBER },
      { w: WS + 0.24, h: 0.22, d: 0.26, x: sx * WX, y: WY - 0.3, z: F + 0.14, r: 0.04, color: TRIM },            // flower box
    );
    for (const k of [-1, 0, 1]) parts.push({ shape: "ball", r: 0.13, sides: 8, x: sx * WX + k * 0.27, y: WY - 0.06, z: F + 0.15, color: k ? "#4f8a3a" : "#e7a3b8" });
  }
  const g = kit.model({ x, z, ry: facing, parts });
  // the gable: a plaster prism under the roof
  const gable = new THREE.Shape();
  gable.moveTo(-F, 0); gable.lineTo(0, 1.5); gable.lineTo(F, 0); gable.lineTo(-F, 0);
  const gGeo = new THREE.ExtrudeGeometry(gable, { depth: w - 0.02, bevelEnabled: false });
  gGeo.translate(0, 0, -(w - 0.02) / 2);
  const gm = new THREE.Mesh(gGeo, kit.mat(PL, { flat: false }));
  gm.position.y = h; gm.rotation.y = Math.PI / 2; gm.castShadow = gm.receiveShadow = true;
  g.add(gm);
  // the roof (it goes grey when the owner dies) and the windows (lit at night while they live): their own materials
  const RUN = F + 0.38, RISE = 1.6, ang = Math.atan2(RISE, RUN), SL = Math.hypot(RUN, RISE) + 0.08, T = 0.22;
  const live = kit.model({ x, z, ry: facing, parts: [
    ...[-1, 1].map(s => ({ w: w + 0.55, h: T, d: SL, z: s * RUN / 2, y: h + RISE / 2 + 0.06 - T / 2, rx: s * ang, r: 0.06, color: ROOF, matOpts: { name: "roof" + i, roughness: 0.8 } })),
    { w: w + 0.65, h: 0.24, d: 0.36, y: h + RISE + 0.02, r: 0.08, color: ROOF, matOpts: { name: "roof" + i, roughness: 0.8 } },
    ...[-1, 1].map(sx => ({ w: WS, h: WS, d: 0.06, x: sx * WX, y: WY, z: F + 0.06, r: 0.01, color: "#2a3340", matOpts: { name: "glass" + i, emissive: "#ffb347", emissiveIntensity: 0, roughness: 0.35 } })),
  ] });
  liveObj(live);
  let roofMat = null, glass = null;
  live.traverse(o => { if (o.isMesh) { if (o.material.name === "roof" + i) roofMat = o.material; else glass = o.material; } });
  // boards across the door when the owner is dead
  const box = (bw, bh, bd, r) => kit.pk.rbox(bw, bh, bd, r);
  const boards = new THREE.Group();
  for (const s of [-1, 1]) { const b = new THREE.Mesh(box(1.3, 0.16, 0.06, 0.02), kit.mat("#7a5c3e", { flat: false })); b.position.set(0, 1.4, F + 0.16); b.rotation.z = s * 0.75; boards.add(b); }
  boards.visible = false;
  g.add(liveObj(boards));
  // a grave in the front yard
  const grave = new THREE.Group();
  const stoneMat = kit.mat("#9a968e", { flat: false, roughness: 0.9 });
  const gs = new THREE.Mesh(box(0.62, 0.62, 0.18, 0.04), stoneMat); gs.position.set(0, 0.31, 0); gs.castShadow = true; grave.add(gs);
  const gt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.18, 20, 1, false, 0, Math.PI), stoneMat); gt.rotation.set(Math.PI / 2, 0, Math.PI / 2); gt.position.set(0, 0.62, 0); grave.add(gt);
  const mound = new THREE.Mesh(box(0.8, 0.2, 1.3, 0.09), kit.mat("#5a4430", { flat: false })); mound.position.set(0, 0.08, 0.8); grave.add(mound);
  grave.position.set(1.55, 0, F + 1.0);
  grave.visible = false;
  g.add(liveObj(grave));
  // the bits that are drawn in room space (so kit.canvas places them)
  const at = (dz, dx = 0) => ({ x: x + fx * dz + Math.cos(facing) * dx, z: z + fz * dz - Math.sin(facing) * dx });
  let st = {};
  const plate = kit.canvas({ w: 2.4, h: 0.62, px: 512, ...at(d / 2 + 0.07), y: h - 0.3, ry: facing, draw: (c, W, H) => drawPlate(c, W, H, i, st) });
  const gp = at(d / 2 + 1.0 + 0.09, 1.55);
  const graveName = kit.canvas({ w: 0.52, h: 0.3, px: 256, x: gp.x, z: gp.z, y: 0.5, ry: facing, transparent: true, lit: true,
    draw: (c, W, H) => { c.fillStyle = "#2a2622"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = "700 46px Rajdhani, Georgia, serif"; c.fillText("R.I.P.", W / 2, H * 0.3); c.font = "600 38px Rajdhani, Georgia, serif"; c.fillText(trimTo(c, st.r ? st.r.name : "", W - 16), W / 2, H * 0.72); } });
  graveName.mesh.visible = false;
  // the vote sign floating over the roof by day
  const signC = document.createElement("canvas"); signC.width = 256; signC.height = 128;
  const signT = new THREE.CanvasTexture(signC); signT.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signT, transparent: true, depthWrite: false }));
  sign.scale.set(1.8, 0.9, 1); sign.position.set(x, h + 2.7, z); sign.visible = false;
  kit.add(sign);
  // a ring on the ground for your own night target (only on your screen), and the pack's picks for wolves
  // (steady and matte: nothing in the town pulses or glows, STYLE.md)
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 40), new THREE.MeshBasicMaterial({ color: "#6f9fc8", transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  mark.rotation.x = -Math.PI / 2;
  const mp = at(d / 2 + 1.5); mark.position.set(mp.x, 0.03, mp.z);
  kit.add(liveObj(mark));
  // the floor blocks only come as squares lined up with the room, so a turned house is blocked by a grid of small ones
  for (const lx of [-1.4, -0.47, 0.47, 1.4]) for (const lz of [-1.15, 0, 1.15]) {
    const b = at(lz, lx);
    kit.block({ x: b.x, z: b.z, w: 1.05, d: 1.05, h: 6 });
  }
  const step = at(d / 2 + 1.6);
  // where this house's owner stands to watch a trial: on the ring round the gallows, on the way from their house
  const crowd = { x: Math.sin(th) * CROWD_R, z: Math.cos(th) * CROWD_R, f: th + Math.PI };
  const u = EXPORT ? { label: "" } : kit.use({ x: step.x, z: step.z, r: 0, label: "" });    // (export) no prompt: the bell's menu plays the game
  let glow = 0, sigKey = "";
  const H = {
    i, x, z, th, facing, step: { x: step.x, z: step.z }, crowd, use: u, act: null,
    set(s) {
      st = s;
      const key = JSON.stringify([s.r && [s.r.name, s.r.alive, s.r.bot], s.mine, s.ph, s.votes, s.need, s.accused, s.role, s.mayor, s.over, s.target, s.pack, s.wolfMate]);
      if (key === sigKey) return;
      sigKey = key;
      const dead = !!(s.r && !s.r.alive);
      boards.visible = dead;
      grave.visible = dead;
      graveName.mesh.visible = dead;
      if (dead) graveName.redraw();
      roofMat.color.set(dead ? "#3a3330" : ROOFS[(i * 3) % ROOFS.length]);
      plate.redraw();
      sign.visible = s.ph === "day" && s.votes > 0 && !dead;
      if (sign.visible) {
        const c = signC.getContext("2d");
        c.clearRect(0, 0, 256, 128);
        c.fillStyle = "rgba(122,42,26,.92)"; c.beginPath(); c.roundRect(8, 8, 240, 112, 22); c.fill();
        c.fillStyle = "#fff"; c.font = "700 64px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(`${s.votes} / ${s.need || "?"}`, 128, 66);
        signT.needsUpdate = true;
      }
      mark.material.color.set(s.target ? "#6f9fc8" : "#b5473f");
      mark.visible = !!(s.target || s.pack);
    },
    tick(dt, t, nightK) {
      const lit = st.r && st.r.alive && !st.over;
      const want = lit ? 0.15 + 2.2 * nightK : 0;
      glow += (want - glow) * Math.min(1, dt * 2);
      glass.emissiveIntensity = glow;
    },
  };
  return H;
}

function trimTo(c, text, max) {
  let s = String(text || "");
  while (s.length > 1 && c.measureText(s).width > max) s = s.slice(0, -1);
  return s;
}

function drawPlate(c, W, H, i, s) {
  const dead = s.r && !s.r.alive;
  c.fillStyle = dead ? "#2b2724" : s.accused ? "#7a2a1a" : s.mine ? "#2f4f7a" : "#4a2e1a";
  c.beginPath(); c.roundRect(4, 4, W - 8, H - 8, 18); c.fill();
  c.strokeStyle = dead ? "#555" : "#c89b3c"; c.lineWidth = 5; c.stroke();
  c.textAlign = "center"; c.textBaseline = "middle";
  c.fillStyle = dead ? "#9a948c" : "#fff2d8";
  c.font = "700 54px Rajdhani, Georgia, serif";
  const name = s.r ? s.r.name : EXPORT ? FAMILIES[i % FAMILIES.length] : "Empty house";
  c.fillText(trimTo(c, `${i + 1}. ${name}${s.mine ? " (you)" : ""}`, W - 40), W / 2, H * 0.4);
  c.font = "600 30px Rajdhani, Georgia, serif";
  c.fillStyle = dead ? "#8a847c" : "#e8c98a";
  let sub = "";
  if (EXPORT) sub = "Town of ACE";
  else if (!s.r) sub = s.ph ? "Nobody lives here" : "Walk up to move in";
  else if (dead) sub = `Dead${s.role ? `, the ${s.role}` : ""}${s.r.death ? ` · day ${s.r.death.day}` : ""}`;
  else if (s.accused) sub = "ON TRIAL";
  else if (s.mayor) sub = "The Mayor";
  // any role this screen is allowed to know (the server only sends those): your own, your pack's if you're a wolf,
  // everyone's once you're dead (if the game lets the dead see) or the game is over
  else if (s.role) sub = s.mine || s.over || !s.wolfMate ? `The ${s.role}` : `Pack: the ${s.role}`;
  else if (s.r.bot) sub = "A bot";
  else if (s.r.lobby) sub = "Moved in";
  c.fillText(sub, W / 2, H * 0.78);
}

// ---- A lantern post round the square (its glass glows at night) ------------------------------------------------------
function lampPost(kit, x, z, glass) {
  const IRON = "#2e2925";
  kit.model({ x, z, block: { w: 0.5, d: 0.5, h: 3.4 }, parts: [
    { w: 0.5, h: 0.3, d: 0.5, r: 0.05, color: "#7d766b" },
    { shape: "cyl", r: 0.09, h: 3.0, sides: 12, y: 0.3, color: IRON },
    { shape: "cyl", r: 0.16, rTop: 0.1, h: 0.2, sides: 12, y: 0.3, color: IRON },
    { w: 0.58, h: 0.1, d: 0.58, y: 3.2, r: 0.03, color: IRON },
    ...[-1, 1].flatMap(a => [-1, 1].map(b => ({ w: 0.06, h: 0.56, d: 0.06, x: a * 0.23, z: b * 0.23, y: 3.3, r: 0.015, color: IRON }))),
    { w: 0.62, h: 0.1, d: 0.62, y: 3.86, r: 0.03, color: IRON },
    { shape: "cyl", r: 0.4, rTop: 0.05, h: 0.34, sides: 4, ry: Math.PI / 4, y: 3.96, color: IRON },
  ] });
  liveObj(kit.rbox({ x, z, y: 3.3, w: 0.4, h: 0.56, d: 0.4, r: 0.03, material: glass }));
}

// ---- The gallows --------------------------------------------------------------------------------------------------------
function gallows(kit) {
  const { THREE } = kit;
  const { x, z, w, d, h } = GALLOWS;
  const DARK = "#3e2a1a", DECK = "#8a6440";
  kit.model({ x, z, parts: [
    { w, h: h - 0.06, d, r: 0.06, color: "#6b4c30" },
    // the deck as five wide planks
    ...[-2, -1, 0, 1, 2].map(k => ({ w: w - 0.02, h: 0.08, d: d / 5 - 0.04, y: h - 0.08, z: k * d / 5, r: 0.025, color: k % 2 ? DECK : "#94704a" })),
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz => ({ w: 0.3, h: h + 0.04, d: 0.3, x: sx * (w / 2 - 0.12), z: sz * (d / 2 - 0.12), r: 0.04, color: DARK }))),
    { w: 1.4, h: 0.2, d: 0.6, z: d / 2 + 0.3, r: 0.04, color: "#6b4c30" },                  // a step on the south side
  ] });
  kit.block({ x, z, w, d, h });
  // the frame: two uprights and a beam over the trapdoor
  kit.model({ x: TRAP.x, z: TRAP.z, y: h, parts: [
    ...[-1, 1].map(sx => ({ w: 0.28, h: 3.4, d: 0.28, x: sx * 1.25, r: 0.05, color: DARK })),
    { w: 3.0, h: 0.32, d: 0.32, y: 3.36, r: 0.06, color: DARK },
    ...[-1, 1].map(sx => ({ w: 0.75, h: 0.16, d: 0.16, x: sx * 0.95, y: 2.9, rz: sx * 0.75, r: 0.03, color: DARK })),
    { shape: "cyl", r: 0.035, h: 0.82, sides: 8, y: 2.6, color: "#c2a676" },               // the rope
  ] });
  kit.block({ x: TRAP.x - 1.25, z: TRAP.z, w: 0.3, d: 0.3, h: 4 });
  kit.block({ x: TRAP.x + 1.25, z: TRAP.z, w: 0.3, d: 0.3, h: 4 });
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 8, 20), kit.mat("#c2a676", { flat: false }));
  loop.position.set(TRAP.x, h + 2.45, TRAP.z);
  kit.add(loop);
  // the trapdoor, hinged on its north edge
  const hinge = new THREE.Group();
  hinge.position.set(TRAP.x, h + 0.005, TRAP.z - 0.6);
  const trap = new THREE.Mesh(kit.pk.rbox(1.2, 0.06, 1.2, 0.02), kit.mat("#5a3a20", { flat: false }));
  trap.position.set(0, 0.01, 0.6);
  hinge.add(trap);
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.18), new THREE.MeshBasicMaterial({ color: "#050403" }));
  pit.rotation.x = -Math.PI / 2; pit.position.set(TRAP.x, h + 0.003, TRAP.z);
  kit.add(pit);
  kit.add(liveObj(hinge));
  return { hinge };          // hinge.rotation.x > 0 swings the trapdoor down
}

// ---- The town hall ------------------------------------------------------------------------------------------------------
function townHall(kit) {
  const { THREE } = kit;
  const { x, z, w, d, h } = HALL;
  const STONE = "#b5a890", DARKSTONE = "#8f8574", ROOF = "#6b3528", WOOD = "#4a2e1a";
  const F = z + d / 2;
  kit.model({ x, z, parts: [
    { w: w + 0.3, h: 0.6, d: d + 0.3, r: 0.06, color: DARKSTONE },
    { w, h: h - 0.5, d, y: 0.5, r: 0.06, color: STONE },
    { w: w + 0.24, h: 0.3, d: d + 0.24, y: h - 0.3, r: 0.05, color: DARKSTONE },             // cornice
    ...[-1, 1].map(sx => ({ w: 0.5, h: h - 0.5, d: 0.3, x: sx * (w / 2 - 0.2), y: 0.5, z: d / 2 + 0.06, r: 0.05, color: DARKSTONE })),
  ] });
  kit.block({ x, z, w, d, h });
  kit.rbox({ x, z: F + 0.6, w: w - 2, d: 1.2, h: 0.24, r: 0.05, color: DARKSTONE });
  // the roof: two thick slabs and a ridge, with a stone gable under them
  const RUN = d / 2 + 0.45, RISE = 2.4, ang = Math.atan2(RISE, RUN), SL = Math.hypot(RUN, RISE) + 0.1;
  kit.model({ x, z, y: h, parts: [
    ...[-1, 1].map(s => ({ w: w + 0.7, h: 0.3, d: SL, z: s * RUN / 2, y: RISE / 2 - 0.05, rx: s * ang, r: 0.07, color: ROOF })),
    { w: w + 0.8, h: 0.3, d: 0.44, y: RISE - 0.04, r: 0.1, color: ROOF },
  ] });
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0); shape.lineTo(0, 2.25); shape.lineTo(d / 2, 0); shape.lineTo(-d / 2, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w - 0.04, bevelEnabled: false });
  geo.translate(0, 0, -(w - 0.04) / 2);
  const gable = new THREE.Mesh(geo, kit.mat(STONE, { flat: false }));
  gable.position.set(x, h, z); gable.rotation.y = Math.PI / 2; gable.castShadow = gable.receiveShadow = true;
  kit.add(gable);
  // the clock tower
  const TX = x + 3.4, TZ = z - 0.4;
  kit.model({ x: TX, z: TZ, parts: [
    { w: 2.6, h: 0.6, d: 2.6, r: 0.06, color: DARKSTONE },
    { w: 2.4, h: 8.1, d: 2.4, y: 0.5, r: 0.06, color: STONE },
    { w: 2.7, h: 0.3, d: 2.7, y: 6.2, r: 0.05, color: DARKSTONE },
    { w: 2.7, h: 0.3, d: 2.7, y: 8.4, r: 0.05, color: DARKSTONE },
    { shape: "cyl", r: 2.05, rTop: 0.05, h: 2.6, sides: 4, ry: Math.PI / 4, y: 8.65, color: ROOF },
    { shape: "ball", r: 0.14, sides: 10, y: 11.3, color: "#c89b3c", matOpts: { metalness: 0.5, roughness: 0.45 } },
    { shape: "cyl", r: 0.92, h: 0.12, sides: 32, rx: Math.PI / 2, y: 7.2 - 0.06, z: 1.2, color: WOOD },   // the clock's rim
  ] });
  kit.block({ x: TX, z: TZ, w: 2.4, d: 2.4, h: 8.6 });
  kit.canvas({ w: 1.6, h: 1.6, px: 256, x: TX, y: 7.2, z: TZ + 1.28, transparent: true, draw: (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = "#efe4cf"; g.beginPath(); g.arc(W / 2, H / 2, W / 2 - 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#3a2616"; g.lineWidth = 10; g.stroke();
    g.lineWidth = 6; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; g.beginPath(); g.moveTo(W / 2 + Math.sin(a) * 96, H / 2 - Math.cos(a) * 96); g.lineTo(W / 2 + Math.sin(a) * 110, H / 2 - Math.cos(a) * 110); g.stroke(); }
    g.lineCap = "round"; g.lineWidth = 9; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2, H / 2 - 70); g.stroke();
    g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + 50, H / 2 + 10); g.stroke();
  } });
  // door and windows on the front
  kit.model({ x, z: F, parts: [
    { w: 2.0, h: 2.9, d: 0.16, x: -3.2, y: 0.24, r: 0.04, color: DARKSTONE },
    { w: 1.6, h: 2.6, d: 0.14, x: -3.2, y: 0.26, z: 0.06, r: 0.04, color: WOOD },
    { shape: "ball", r: 0.06, sides: 10, x: -2.75, y: 1.5, z: 0.16, color: "#c89b3c", matOpts: { metalness: 0.5, roughness: 0.45 } },
    ...[-4.6, 4.4].flatMap(wx => [
      { w: 1.3, h: 1.7, d: 0.12, x: wx, y: 2.85, r: 0.04, color: DARKSTONE },
      { w: 1.0, h: 1.4, d: 0.12, x: wx, y: 3.0, z: 0.03, r: 0.02, color: "#2a3646" },
      { w: 0.06, h: 1.4, d: 0.06, x: wx, y: 3.0, z: 0.1, r: 0.015, color: WOOD },
      { w: 1.0, h: 0.06, d: 0.06, x: wx, y: 3.67, z: 0.1, r: 0.015, color: WOOD },
    ]),
  ] });
  kit.text({ text: "TOWN HALL", w: 3.6, h: 0.5, size: 80, color: "#f3e2b8", bg: "#3a2616", x, y: h - 0.4, z: F + 0.1 });
}

function bellPost(kit) {
  const { THREE } = kit;
  const { x, z } = BELL;
  const WOOD = "#4a2e1a";
  kit.model({ x, z, parts: [
    ...[-1, 1].map(s => ({ w: 0.5, h: 0.24, d: 0.5, x: s * 0.8, r: 0.05, color: "#7d766b" })),
    ...[-1, 1].map(s => ({ w: 0.24, h: 2.8, d: 0.24, x: s * 0.8, r: 0.04, color: WOOD })),
    { w: 2.1, h: 0.26, d: 0.3, y: 2.78, r: 0.05, color: WOOD },
    { shape: "cyl", r: 0.06, h: 0.3, sides: 8, y: 2.5, color: "#2e2925" },
  ] });
  kit.block({ x, z, w: 1.9, d: 0.4, h: 3 });
  const pivot = new THREE.Group();
  pivot.position.set(x, 2.6, z);
  const brass = kit.mat("#c89b3c", { flat: false, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide });
  const body = new THREE.Mesh(kit.pk.lathe([[0.05, 0], [0.2, 0], [0.26, -0.18], [0.32, -0.46], [0.46, -0.62], [0.46, -0.68], [0.4, -0.68]], 28), brass);
  body.castShadow = true;
  const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 8), kit.mat("#2e2925", { flat: false }));
  clapper.position.y = -0.62;
  pivot.add(body, clapper);
  kit.add(liveObj(pivot));
  kit.text({ text: "Ring to play", w: 1.6, h: 0.34, size: 60, color: "#fff2d8", bg: "#4a2e1a", x, y: 3.3, z: z + 0.17 });
  let left = 0, t = 0;
  return {
    swing(n) { left = Math.max(left, n * 0.9); },
    tick(dt) {
      if (left > 0) { left = Math.max(0, left - dt); t += dt; pivot.rotation.x = Math.sin(t * 7) * 0.45; }
      else pivot.rotation.x *= Math.max(0, 1 - dt * 4);
    },
  };
}

// ---- The land beyond the wall ---------------------------------------------------------------------------------------------
// Chunky toy trees: a few round-shouldered tiers of pine, and round leafy ones, instanced (one draw per part).
function forest(kit, n) {
  const { THREE } = kit;
  const pine = (r, h, y) => { const g = kit.pk.lathe([[0, 0], [r * 0.92, 0], [r, 0.08 * h], [r * 0.2, h * 0.92], [0, h]], 9); g.translate(0, y, 0); return g; };
  // (export: one plain cone per pine, which Roblox and Minecraft rebuild as a cone instead of thousands of little boxes)
  const pineGeo = EXPORT ? new THREE.ConeGeometry(1.6, 4.2, 9).translate(0, 3.5, 0)
    : kit.pk.merge([[pine(1.7, 2.4, 1.2), new THREE.Matrix4()], [pine(1.35, 2.1, 2.5), new THREE.Matrix4()], [pine(0.95, 1.8, 3.7), new THREE.Matrix4()]]);
  const roundGeo = new THREE.IcosahedronGeometry(1.7, 1); roundGeo.translate(0, 3.0, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.26, 0.34, 1.6, 8); trunkGeo.translate(0, 0.8, 0);
  const nP = Math.round(n * 0.65), nR = n - nP;
  const pines = new THREE.InstancedMesh(pineGeo, kit.mat("#3d6b34", { flat: false, roughness: 0.85 }), nP);
  const rounds = new THREE.InstancedMesh(roundGeo, kit.mat("#5c8a3c", { roughness: 0.85 }), nR);
  const trunks = new THREE.InstancedMesh(trunkGeo, kit.mat("#5a3c26", { flat: false }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = 34 + rnd() * 50;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(x) < 5 && z > 28) { i--; continue; }                // keep the view out of the gate clear-ish
    const k = 0.8 + rnd() * 0.9;
    q.setFromAxisAngle(up, rnd() * 6);
    m.compose(p.set(x, 0, z), q, s.set(k, k, k));
    (i < nP ? pines : rounds).setMatrixAt(i < nP ? i : i - nP, m);
    trunks.setMatrixAt(i, m);
  }
  for (const o of [pines, rounds, trunks]) { o.castShadow = false; o.receiveShadow = false; kit.add(o); }
}
function hills(kit) {
  const { THREE } = kit;
  const mat = kit.mat("#5f8a44", { flat: false, roughness: 1 });
  const spots = [[0, -140, 50, 14], [-110, -90, 45, 18], [120, -70, 55, 12], [-140, 40, 50, 16], [130, 90, 60, 20], [40, 150, 50, 12], [-70, 140, 45, 15]];
  for (const [x, z, r, h] of spots) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    m.scale.y = h / r; m.position.set(x, -0.5, z);
    liveObj(m);
    kit.add(m);
  }
}

// ---- Textures and sky bits ------------------------------------------------------------------------------------------------
function canvasTex(THREE, size, draw, rx = 1, ry = rx) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
}
function noise(g, size, n, colors, rmax) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) { g.fillStyle = colors[i % colors.length]; const r = 1 + rnd() * rmax; g.fillRect(rnd() * size, rnd() * size, r, r); }
}
// Clean surfaces (STYLE.md): one colour per field, a light speckle so it isn't plastic, and simple shapes.
function speckle(g, size, n, a) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${a * (0.4 + rnd() * 0.6)})`; const r = 1 + rnd() * 3; g.fillRect(rnd() * size, rnd() * size, r, r); }
}
function grass(THREE, rep) {
  return canvasTex(THREE, 256, (g, s) => { g.fillStyle = "#679a45"; g.fillRect(0, 0, s, s); speckle(g, s, 900, 0.06); }, rep);
}
function stone(THREE, rx, ry) {
  return canvasTex(THREE, 256, (g, s) => {
    g.fillStyle = "#6e675d"; g.fillRect(0, 0, s, s);
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let row = 0; row < 4; row++) for (let col = -1; col < 3; col++) {
      const v = 150 + Math.floor(rnd() * 16);
      g.fillStyle = `rgb(${v},${v - 6},${v - 18})`;
      g.beginPath(); g.roundRect(col * 128 + (row % 2) * 64 + 4, row * 64 + 4, 120, 56, 10); g.fill();
    }
    speckle(g, s, 500, 0.05);
  }, rx, ry);
}
function cobbles(THREE, rx, ry) {
  return canvasTex(THREE, 256, (g, s) => {
    g.fillStyle = "#6b6357"; g.fillRect(0, 0, s, s);
    let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < s; y += 32) for (let x = (y / 32) % 2 ? -16 : 0; x < s; x += 32) {
      const v = 150 + Math.floor(rnd() * 14);
      g.fillStyle = `rgb(${v},${v - 8},${v - 20})`;
      g.beginPath(); g.roundRect(x + 2.5, y + 2.5, 27, 27, 9); g.fill();
    }
  }, rx, ry ?? rx);
}
function discTex(THREE, inner, outer) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner); grd.addColorStop(0.28, inner); grd.addColorStop(0.36, outer + "aa"); grd.addColorStop(1, outer + "00");
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function moonTex(THREE) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 20, 64, 64, 64);
  grd.addColorStop(0, "#c9d4ff55"); grd.addColorStop(1, "#c9d4ff00");
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#e8ecff"; g.beginPath(); g.arc(64, 64, 26, 0, Math.PI * 2); g.fill();
  g.fillStyle = "rgba(160,170,200,.45)"; for (const [x, y, r] of [[56, 58, 6], [72, 70, 4], [66, 52, 3], [52, 74, 3]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function starField(THREE, n) {
  const pos = new Float32Array(n * 3);
  let seed = 9; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const u = rnd() * Math.PI * 2, v = Math.acos(0.05 + rnd() * 0.95), r = 175;
    pos[i * 3] = Math.sin(v) * Math.cos(u) * r; pos[i * 3 + 1] = Math.cos(v) * r; pos[i * 3 + 2] = Math.sin(v) * Math.sin(u) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#ffffff", size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
  pts.renderOrder = -9;
  return pts;
}

function injectCss() {
  if (document.getElementById("townsquare-css")) return;
  const s = document.createElement("style");
  s.id = "townsquare-css";
  s.textContent = `
  .ts-hud { position: fixed; right: max(14px, env(safe-area-inset-right)); top: 50%; transform: translateY(-50%); z-index: 17; width: 260px;
    padding: 12px 14px; border-radius: 16px; background: rgba(20, 14, 10, .86); border: 1px solid rgba(232, 176, 75, .5);
    box-shadow: 0 6px 18px rgba(0, 0, 0, .35); backdrop-filter: blur(8px); font-family: Rajdhani, system-ui, sans-serif; }
  .ts-hud[hidden] { display: none; }
  .ts-top { display: flex; align-items: center; gap: 8px; }
  .ts-title { font: 700 19px/1.1 Rajdhani, sans-serif; letter-spacing: .03em; text-transform: uppercase; color: #fff; flex: 1; }
  .ts-clock { font: 700 18px Rajdhani, sans-serif; color: #f0b44c; font-variant-numeric: tabular-nums; }
  .ts-ico { width: 18px; height: 18px; border-radius: 50%; flex: none; }
  .ts-ico.sun { background: radial-gradient(circle, #ffd56b 45%, #ffb34700 70%); }
  .ts-ico.moon { background: radial-gradient(circle at 35% 40%, #e8ecff 50%, #e8ecff00 52%); box-shadow: inset -5px -2px 0 0 rgba(20,14,10,.9); }
  .ts-ico.scales { background: #ff4655; border-radius: 4px; transform: rotate(45deg) scale(.7); }
  .ts-role { margin: 6px 0 0; font: 700 15px Rajdhani, sans-serif; color: #f0b44c; letter-spacing: .03em; }
  .ts-role[hidden] { display: none; }
  .ts-sub { margin: 4px 0 8px; font-size: 14px; line-height: 1.3; color: #eadfc8; font-family: system-ui, sans-serif; }
  .ts-btns { display: flex; flex-wrap: wrap; gap: 6px; }
  .ts-btns button { flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 10px; border-radius: 10px; cursor: pointer;
    border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff; font: 700 15px Rajdhani, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
  .ts-btns button:hover { background: rgba(232, 176, 75, .35); }
  .ts-btns button[hidden] { display: none; }
  .ts-btns .ts-g.on { background: #c92a2a; border-color: #ff8787; }
  .ts-btns .ts-i.on { background: #2f9e44; border-color: #8ce99a; }
  .ts-btns kbd { min-width: 20px; height: 20px; font-size: 12px; }
  .ts-chat { list-style: none; margin: 0 0 8px; padding: 6px 8px; max-height: 132px; overflow: hidden; border-radius: 10px;
    background: rgba(0, 0, 0, .28); font: 13px/1.3 system-ui, sans-serif; color: #eadfc8; display: flex; flex-direction: column; gap: 3px; }
  .ts-chat[hidden] { display: none; }
  .ts-chat li { overflow-wrap: anywhere; }
  .ts-chat li b { color: #f0b44c; font-weight: 700; }
  .ts-chat li:not(.k-chat) { color: #b9ad97; font-style: italic; }
  .ts-chat li.ch-wolves { color: #e7a39b; }
  .ts-chat li.ch-wolves b { color: #e0766b; }
  .ts-chat li.ch-dead { color: #a7b3c9; }
  .ts-say { display: flex; gap: 6px; margin: 0 0 8px; }
  .ts-say[hidden] { display: none; }
  .ts-say input { flex: 1; min-width: 0; padding: 7px 9px; border-radius: 9px; border: 1px solid rgba(255,255,255,.16);
    background: rgba(0,0,0,.3); color: #fff; font: 14px system-ui, sans-serif; }
  .ts-say input:disabled { opacity: .55; }
  .ts-say.ch-wolves input { border-color: rgba(224, 118, 107, .55); }
  .ts-say.ch-dead input { border-color: rgba(167, 179, 201, .5); }
  .ts-say button { padding: 6px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.08);
    color: #fff; font: 700 14px Rajdhani, sans-serif; text-transform: uppercase; cursor: pointer; }
  .ts-say input:disabled + button { display: none; }
  .ts-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #f0b44c; margin-left: 2px; }
  .ts-dot[hidden] { display: none; }
  .ts-notes { display: grid; gap: 10px; color: #eadfc8; line-height: 1.4; max-width: 560px; }
  .ts-notes p { margin: 0; }
  .ts-n-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; max-height: 40vh; overflow: auto; }
  .ts-n-list li { padding: 7px 10px; border-radius: 9px; background: rgba(255,255,255,.05); }
  .ts-n-list li.bad { background: rgba(181, 71, 63, .2); }
  .ts-n-list li.good { background: rgba(63, 125, 80, .22); }
  .ts-n-list small { color: #b9ad97; margin-right: 4px; }
  .ts-n-will { display: grid; gap: 6px; font-weight: 700; }
  .ts-n-will small { font-weight: 400; color: #b9ad97; }
  .ts-n-will textarea { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.16);
    background: rgba(0,0,0,.3); color: #fff; font: 14px/1.4 system-ui, sans-serif; resize: vertical; }
  .ts-n-label { font-weight: 700; color: #f0b44c; }
  .ts-n-q { margin: 0; padding: 10px 12px; border-left: 3px solid #c89b3c; background: rgba(255,255,255,.05); border-radius: 0 9px 9px 0; white-space: pre-wrap; }
  .ts-notes .muted, .ts-menu .muted { color: #b9ad97; }
  .ts-menu { display: grid; gap: 10px; }
  .ts-menu button[disabled] { opacity: .45; cursor: default; }
  .ts-menu p { margin: 0 0 4px; color: #eadfc8; line-height: 1.4; }
  .ts-back { position: absolute; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 2; padding: 9px 18px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,.22); background: rgba(11,10,18,.88); color: #fff; font: 700 15px Rajdhani, system-ui, sans-serif; letter-spacing: .05em;
    text-transform: uppercase; cursor: pointer; backdrop-filter: blur(6px); }
  .ts-back:hover { background: rgba(232, 176, 75, .6); }
  @media (max-width: 760px), (max-height: 500px) {
    .ts-hud { top: auto; bottom: calc(max(14px, env(safe-area-inset-bottom)) + 74px); width: 186px; padding: 8px 10px; border-radius: 12px; }
    .ts-title { font-size: 15px; }
    .ts-sub { font-size: 12px; margin: 4px 0 6px; }
    .ts-btns { gap: 4px; }
    .ts-btns button { padding: 6px 8px; font-size: 13px; border-radius: 8px; }
    .ts-chat { max-height: 64px; font-size: 11px; padding: 4px 6px; margin-bottom: 6px; }
    .ts-say { margin-bottom: 6px; }
    .ts-say input { font-size: 12px; padding: 5px 7px; }
  }
  body.touch .ts-btns kbd { display: none; }
  `;
  document.head.appendChild(s);
}
