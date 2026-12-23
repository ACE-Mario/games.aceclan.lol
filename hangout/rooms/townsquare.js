// Town of ACE Square: Town of ACE (town/, server/games/town.py) played in a walkable 3D village. Every seat gets a house
// round the square, the sky follows the game (night, dawn, the day running down to dusk), the accused stands on the
// gallows in the middle while the town judges them, and a house goes dark (boarded door, a grave in the yard) when its
// owner dies. You play by walking about: knock on a house at night to use your power on them, walk up to one by day to
// vote them onto trial, and judge from the HUD. The town hall's notice board shows the state of the game, and the
// bell in front of it starts one. Full screen (G) opens the normal Town of ACE page (chat, notebook, will, options)
// over the village, in sync with the same room.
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
const ROOFS = ["#8a3b2b", "#6b3a2a", "#7b4a2f", "#5b3b2f", "#8f4a34", "#6e2f26", "#7a5130", "#5e4433"];
const PHASES = {
  "": ["Town of ACE", ""], night: ["Night", "The town sleeps."], dawn: ["Dawn", "The sun comes up on the town."],
  day: ["Day", "Talk it out, then vote someone onto trial."], defence: ["Trial", "The accused has a moment to speak."],
  judgement: ["Judgement", "Guilty or innocent?"], verdict: ["Verdict", ""], hunter: ["Last shot", "A Hunter raises their bow."],
  done: ["Game over", ""],
};
const ING = { Check: "Check", Protect: "Protect", Watch: "Watch", Stun: "Stun", Kill: "Kill" };

// The avatar module main.js already loaded (same URL, so the character models are shared, not loaded twice).
const avatarUrl = (performance.getEntriesByType("resource").map(e => e.name).find(n => /\/hangout\/avatar\.js(\?|$)/.test(n)))
  || new URL("../avatar.js?v=20261223ss2", import.meta.url).href;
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
    // wall caps
    for (const [x, z, w, d] of [[0, -D / 2 - 0.2, W + 1, 0.7], [0, D / 2 + 0.2, W + 1, 0.7], [-W / 2 - 0.2, 0, 0.7, D + 1], [W / 2 + 0.2, 0, 0.7, D + 1]]) {
      kit.box({ x, z, y: WALL_H, w, d, h: 0.22, color: "#8c8577", shadow: false });
    }
    const LAWN = EXPORT ? 190 : 420;              // (export) just past the forest, so the room doesn't spill into its neighbours
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(LAWN, LAWN), new THREE.MeshStandardMaterial({ map: grass(THREE, 80), roughness: 1 }));
    outside.rotation.x = -Math.PI / 2; outside.position.y = -0.03; outside.receiveShadow = true;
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
      kit.box({ x: s * 2.1, z: D / 2 - 0.1, w: 1.1, d: 1.1, h: 4.4, color: "#8c8577", material: new THREE.MeshStandardMaterial({ map: stone(THREE, 1, 4), roughness: 0.95 }), solid: true });
      kit.cyl({ x: s * 2.1, z: D / 2 - 0.1, y: 4.4, r: 0.78, rTop: 0, h: 1.4, sides: 4, ry: Math.PI / 4, color: "#5b3b2f" });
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
    if (!EXPORT) kit.add(dome);
    const stars = starField(THREE, low ? 300 : 900);
    if (!EXPORT) kit.add(stars);
    const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: discTex(THREE, "#fff6d8", "#ffcf6b"), transparent: true, depthWrite: false, fog: false }));
    sunSprite.scale.setScalar(26);
    const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex(THREE), transparent: true, depthWrite: false, fog: false }));
    moonSprite.scale.setScalar(16);
    if (!EXPORT) { kit.add(sunSprite); kit.add(moonSprite); }

    // ---- Light -------------------------------------------------------------------------------------------------------
    const hemi = kit.light({ type: "hemi", color: "#cfe6ff", ground: "#5a4a2e", intensity: 1 });
    const sun = kit.light({ type: "sun", color: "#fff4e0", intensity: 2, x: 20, y: 30, z: 10, target: [0, 0, 0], shadow: true, shadowSize: 30 });
    const moon = kit.light({ type: "sun", color: "#9fb4ff", intensity: 0, x: -20, y: 30, z: -10, target: [0, 0, 0] });
    const lampLights = [];
    const lampGlass = kit.mat("#ffd9a0", { emissive: "#ffb347", emissiveIntensity: 0 });
    for (const [x, z] of LAMPS) {
      kit.cyl({ x, z, r: 0.08, h: 3.2, color: "#2b2622", solid: true });
      kit.box({ x, z, y: 3.2, w: 0.42, d: 0.42, h: 0.5, material: lampGlass });
      kit.cyl({ x, z, y: 3.7, r: 0.34, rTop: 0, h: 0.35, sides: 4, ry: Math.PI / 4, color: "#2b2622" });
      const l = kit.light({ type: "point", color: "#ffbd6b", intensity: 0, distance: 13, x, y: 3.4, z });
      if (l) lampLights.push(l);
    }
    // the spotlight on the gallows during a trial
    const trialSpot = kit.light({ type: "spot", color: "#ffe3b0", intensity: 0, distance: 22, angle: 0.32, penumbra: 0.6, x: 0, y: 11, z: 7, target: [TRAP.x, GALLOWS.h, TRAP.z] });

    // ---- The gallows in the middle --------------------------------------------------------------------------------------
    const G = gallows(kit);

    // ---- A well -------------------------------------------------------------------------------------------------------
    kit.cyl({ x: -8, z: 9.5, r: 0.95, h: 0.85, sides: 16, material: new THREE.MeshStandardMaterial({ map: stone(THREE, 3, 1), roughness: 0.95 }), solid: true });
    kit.cyl({ x: -8, z: 9.5, y: 0.84, r: 0.78, h: 0.03, sides: 16, color: "#10202a" });
    for (const s of [-1, 1]) kit.box({ x: -8 + s * 0.85, z: 9.5, y: 0.85, w: 0.12, d: 0.12, h: 1.3, color: "#4a3220" });
    kit.box({ x: -8, z: 9.5, y: 2.1, w: 2.1, d: 1.4, h: 0.1, ry: 0, color: "#6b3a2a" });
    kit.cyl({ x: -8, z: 9.5, y: 1.8, r: 0.07, h: 1.6, rz: Math.PI / 2, color: "#3a2a1c" });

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
        if (v.isHost) {
          const n = residents().length;
          if (n < 4) return openBellMenu();
          bell(2);
          return act("start");
        }
        if (mySeat() == null) return act("seat", { play: true }).then(ok => ok && kit.toast("You've moved in. Find your house round the square."));
        return kit.toast(`Waiting for ${N.st.game.by} to ring the bell and start.`);
      }
      openFull();
    }
    function openBellMenu() {
      const v = N.v, n = residents().length;
      const p = kit.panel({ title: "The town bell", html: `<div class="ts-menu">
        <p>${n} of at least 4 houses taken. Add bots to fill the town, or wait for more people to move in.</p>
        <button class="btn primary ts-bot" type="button">Add a bot</button>
        <button class="btn ts-opts" type="button">Game options (full screen)</button>
        ${N.st && N.st.game && N.st.game.byId === me().id ? `<button class="btn ghost ts-close" type="button">Close this game</button>` : ""}
      </div>` });
      p.el.querySelector(".ts-bot").addEventListener("click", () => act("add_bot"));
      p.el.querySelector(".ts-opts").addEventListener("click", () => { p.close(); openFull(); });
      const c = p.el.querySelector(".ts-close");
      if (c) c.addEventListener("click", async () => { p.close(); await sqAct("end"); });
      void v;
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
        if (v.started && v.over) return null;
        if (!r && seat == null) return ["Move into this house", () => act("seat", { play: true }).then(ok => ok && kit.toast("Welcome home! The bell by the town hall starts the game."))];
        if (r && r.id === me().id) return ["Move out (just watch)", () => act("seat", { play: false })];
        return null;
      }
      if (!r || !r.alive) return null;
      if (ph === "hunter" && v.hunter === seat && seat != null) return [`Shoot ${r.name}`, () => act("hunt", { target: i })];
      if (seat == null || !v.alive || i === seat && ph !== "night") return null;
      if (ph === "night" && v.canAct && v.role) {
        if (v.myTarget === i) return [`Stop: don't ${v.role.verb.toLowerCase()} ${r.name}`, () => act("act", { target: null })];
        if ((v.targets || []).includes(i)) return [`${ING[v.role.verb] || v.role.verb} ${i === seat ? "yourself" : r.name}`, () => act("act", { target: i })];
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
        <div class="ts-btns">
          <button type="button" class="ts-g">Guilty</button><button type="button" class="ts-i">Innocent</button>
          <button type="button" class="ts-skip">Skip the day</button><button type="button" class="ts-mayor">Reveal as Mayor</button>
          <button type="button" class="ts-home">Go home</button>
          <button type="button" class="ts-full">Full game <kbd>G</kbd></button></div>`;
      el.querySelector(".ts-g").addEventListener("click", () => judge("guilty"));
      el.querySelector(".ts-i").addEventListener("click", () => judge("innocent"));
      el.querySelector(".ts-skip").addEventListener("click", () => act("vote", { target: N.v && N.v.myVote === "skip" ? null : "skip" }));
      el.querySelector(".ts-mayor").addEventListener("click", () => act("reveal"));
      el.querySelector(".ts-home").addEventListener("click", () => { const s = mySeat(); if (s != null) goHome(s); });
      el.querySelector(".ts-full").addEventListener("click", () => openFull());
      let last = "";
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
              else if (!v.alive) sub = ph === "hunter" && v.hunter === seat ? "Take your last shot: walk up to a house." : "You're dead. Your house is dark, but you can still watch (and chat with the dead in the full game).";
              else if (ph === "night") sub = v.canAct ? (v.myTarget != null ? `${ING[v.role.verb] || v.role.verb}ing ${(v.people[v.myTarget] || {}).name}. Walk to another house to change.` : `Walk up to a house to ${v.role.verb.toLowerCase()} whoever lives there.`) : "Stay home and sleep. The night is for powers.";
              else if (ph === "day") sub = `${v.need} votes put someone on trial. Walk up to a house to vote.${v.myVote === "skip" ? " You voted to skip." : v.myVote != null ? ` You voted for ${(v.people[v.myVote] || {}).name}.` : ""}`;
              else if (ph === "defence") sub = v.accused === seat ? "You're on the gallows. Defend yourself!" : `${acc} is on the gallows. Hear them out.`;
              else if (ph === "judgement") sub = v.accused === seat ? "The town is judging you." : v.myJudge ? `You said ${v.myJudge}. ${v.judged} have judged.` : `Is ${acc} guilty or innocent?`;
              else if (ph === "verdict" && v.lastJudge) sub = `${(v.people[v.lastJudge.seat] || {}).name}: ${v.lastJudge.guilty} guilty, ${v.lastJudge.innocent} innocent. ${v.lastJudge.dead ? "Executed." : "Spared."}`;
              else if (ph === "hunter") sub = v.hunter === seat ? "Take your last shot: walk up to a house." : "A Hunter is taking their last shot.";
              else sub = blurb;
              if (v.role) role = `You're the ${v.role.name}${v.alive ? "" : " (dead)"}`;
            }
          }
          const sig = [title + day, clock, role, sub, ph, v && v.myJudge, v && v.myVote, seat, v && v.alive, v && v.role && v.role.id, v && v.mayorSeat, !!focusP, N.code].join("|");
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
          target: !!(v && ph === "night" && v.myTarget === i && v.alive),
          pack: !!(v && ph === "night" && (v.pack || []).some(p => p.pick === i)),
        });
      });
      // stand-ins: residents not walking round the square themselves
      const want = new Map();
      for (const r of res) {
        if (!r.id || here.has(r.id)) continue;
        const onTrial = v && v.accused === r.seat && ["defence", "judgement", "verdict"].includes(ph);
        const dropping = ph === "verdict" && ui.dropSeat === r.seat;
        if (!r.alive && !dropping) continue;
        want.set(r.id, { r, at: onTrial || dropping ? { x: TRAP.x, z: TRAP.z, f: 0, y: GALLOWS.h } : { x: houses[r.seat].step.x, z: houses[r.seat].step.z, f: houses[r.seat].facing, y: 0 } });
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
        if (!a.placed || ph !== "verdict") { a.group.position.set(w.at.x, w.at.y, w.at.z); a.group.rotation.y = w.at.f; a.placed = true; }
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
      sun.position.set(sx * 40, Math.max(3, sy * 40), sz * 40);
      sun.intensity = 2.3 * dayK;
      sun.color.copy(cA.set("#ffac5e")).lerp(C("#fff4e0"), smooth(0.05, 0.45, el));
      moon.position.set(-sx * 40, Math.max(6, -sy * 40), 14);
      moon.intensity = 0.45 * (1 - dayK);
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
      lampGlass.emissiveIntensity = 2.4 * nightK;
      lampLights.forEach(l => { l.intensity = 9 * nightK; });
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
        a.update(dt, 0, 0, {});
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

function smooth(a, b, x) { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); }

// ---- A house ------------------------------------------------------------------------------------------------------------
function house(kit, i, th) {
  const { THREE } = kit;
  const x = Math.sin(th) * RING, z = Math.cos(th) * RING;
  const facing = th + Math.PI;                                       // the front looks at the middle of the square
  const fx = Math.sin(facing), fz = Math.cos(facing);
  const g = new THREE.Group();
  g.position.set(x, 0, z); g.rotation.y = facing;
  const plaster = kit.mat(PLASTER[i % PLASTER.length], { roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ color: ROOFS[(i * 3) % ROOFS.length], roughness: 0.85, flatShading: true });
  const timber = kit.mat("#3d2a1c");
  const add = (geo, m, px, py, pz, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.y = ry; o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  const { w, d, h } = HOUSE;
  add(new THREE.BoxGeometry(w, h, d), plaster, 0, h / 2, 0);
  add(new THREE.BoxGeometry(w + 0.08, 0.5, d + 0.08), kit.mat("#7d7466"), 0, 0.25, 0);        // stone footing
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.16, h, 0.16), timber, sx * (w / 2 - 0.02), h / 2, d / 2 - 0.02);
  add(new THREE.BoxGeometry(w, 0.14, 0.14), timber, 0, h - 0.05, d / 2 - 0.02);
  // the roof: a triangular prism along x
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2 - 0.35, 0); shape.lineTo(0, 1.7); shape.lineTo(d / 2 + 0.35, 0); shape.lineTo(-d / 2 - 0.35, 0);
  const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: w + 0.5, bevelEnabled: false });
  roofGeo.translate(0, 0, -(w + 0.5) / 2);
  const roof = add(roofGeo, roofMat, 0, h, 0, Math.PI / 2);
  // gable ends
  const gable = new THREE.Shape(); gable.moveTo(-d / 2, 0); gable.lineTo(0, 1.55); gable.lineTo(d / 2, 0); gable.lineTo(-d / 2, 0);
  const gableMat = new THREE.MeshStandardMaterial({ color: PLASTER[i % PLASTER.length], roughness: 0.95, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) add(new THREE.ShapeGeometry(gable), gableMat, sx * (w / 2 + 0.001), h, 0, sx * Math.PI / 2);
  add(new THREE.BoxGeometry(0.5, 1.3, 0.5), kit.mat("#6e5a4a"), w * 0.28, h + 1.2, -0.5);       // chimney
  // the door and windows (their glass lights up at night when someone lives here and is alive)
  const door = add(new THREE.BoxGeometry(0.95, 1.9, 0.08), kit.mat("#4a2e1a"), 0, 0.95 + 0.25, d / 2 + 0.03);
  void door;
  add(new THREE.BoxGeometry(0.06, 0.06, 0.06), kit.mat("#c89b3c", { metalness: 0.8, roughness: 0.3 }), 0.32, 1.15, d / 2 + 0.08);
  const glass = new THREE.MeshStandardMaterial({ color: "#2a3340", emissive: "#ffb347", emissiveIntensity: 0, roughness: 0.3 });
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.85, 0.8, 0.06), glass, sx * 1.25, 1.75, d / 2 + 0.02);
    add(new THREE.BoxGeometry(0.95, 0.08, 0.1), timber, sx * 1.25, 2.18, d / 2 + 0.04);
    add(new THREE.BoxGeometry(0.95, 0.08, 0.14), timber, sx * 1.25, 1.33, d / 2 + 0.05);
    add(new THREE.BoxGeometry(0.05, 0.8, 0.08), timber, sx * 1.25, 1.75, d / 2 + 0.05);
  }
  // boards across the door when the owner is dead
  const boards = new THREE.Group();
  for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 0.05), kit.mat("#6b5238")); b.position.set(0, 1.2, d / 2 + 0.1); b.rotation.z = s * 0.75; boards.add(b); }
  boards.visible = false;
  g.add(boards);
  // a grave in the front yard
  const grave = new THREE.Group();
  const stoneMat = kit.mat("#8d8a84", { roughness: 0.95 });
  const gs = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.7, 0.16), stoneMat); gs.position.set(0, 0.35, 0); gs.castShadow = true; grave.add(gs);
  const gt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 16, 1, false, 0, Math.PI), stoneMat); gt.rotation.set(Math.PI / 2, 0, Math.PI / 2); gt.position.set(0, 0.7, 0); grave.add(gt);
  const mound = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), kit.mat("#4b3a28")); mound.scale.set(0.9, 0.25, 1.6); mound.position.set(0, 0, 0.75); grave.add(mound);
  grave.position.set(1.55, 0, d / 2 + 1.0);
  grave.visible = false;
  g.add(grave);
  kit.add(g);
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
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 40), new THREE.MeshBasicMaterial({ color: "#7cc4ff", transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  mark.rotation.x = -Math.PI / 2;
  const mp = at(d / 2 + 1.5); mark.position.set(mp.x, 0.03, mp.z);
  kit.add(mark);
  // the floor blocks only come as squares lined up with the room, so a turned house is blocked by a grid of small ones
  for (const lx of [-1.4, -0.47, 0.47, 1.4]) for (const lz of [-1.15, 0, 1.15]) {
    const b = at(lz, lx);
    kit.block({ x: b.x, z: b.z, w: 1.05, d: 1.05, h: 6 });
  }
  const step = at(d / 2 + 1.6);
  const u = EXPORT ? { label: "" } : kit.use({ x: step.x, z: step.z, r: 0, label: "" });    // (export) no prompt: the bell's menu plays the game
  let glow = 0, sigKey = "";
  const H = {
    i, x, z, facing, step: { x: step.x, z: step.z }, use: u, act: null,
    set(s) {
      st = s;
      const key = JSON.stringify([s.r && [s.r.name, s.r.alive, s.r.bot], s.mine, s.ph, s.votes, s.need, s.accused, s.role, s.mayor, s.over, s.target, s.pack]);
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
      mark.material.color.set(s.target ? "#7cc4ff" : "#ff4655");
      mark.visible = !!(s.target || s.pack);
    },
    tick(dt, t, nightK) {
      const lit = st.r && st.r.alive && !st.over;
      const want = lit ? 0.15 + 2.2 * nightK : 0;
      glow += (want - glow) * Math.min(1, dt * 2);
      glass.emissiveIntensity = glow;
      if (mark.visible) mark.material.opacity = 0.55 + 0.2 * Math.sin(t * 2);
      void roof;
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
  else if (s.role && (s.mine || s.over)) sub = `The ${s.role}`;
  else if (s.r.bot) sub = "A bot";
  else if (s.r.lobby) sub = "Moved in";
  c.fillText(sub, W / 2, H * 0.78);
}

// ---- The gallows --------------------------------------------------------------------------------------------------------
function gallows(kit) {
  const { THREE } = kit;
  const wood = new THREE.MeshStandardMaterial({ map: planks(THREE), roughness: 0.8 });
  const dark = kit.mat("#3a2616");
  const { x, z, w, d, h } = GALLOWS;
  kit.box({ x, z, w, d, h, material: wood });
  kit.block({ x, z, w, d, h });
  // posts under the corners and a little step on the south side
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box({ x: x + sx * (w / 2 - 0.12), z: z + sz * (d / 2 - 0.12), w: 0.24, d: 0.24, h: h + 0.02, color: "#2e1d10" });
  // the frame: two uprights and a beam over the trapdoor
  for (const sx of [-1, 1]) kit.box({ x: TRAP.x + sx * 1.25, z: TRAP.z, y: h, w: 0.24, d: 0.24, h: 3.4, material: dark, solid: false });
  kit.box({ x: TRAP.x, z: TRAP.z, y: h + 3.4, w: 2.9, d: 0.28, h: 0.28, material: dark });
  for (const sx of [-1, 1]) {
    const brace = kit.box({ x: TRAP.x + sx * 0.95, z: TRAP.z, y: h + 2.95, w: 0.7, d: 0.14, h: 0.14, material: dark });
    brace.rotation.z = sx * 0.75;
  }
  kit.block({ x: TRAP.x - 1.25, z: TRAP.z, w: 0.3, d: 0.3, h: 4 });
  kit.block({ x: TRAP.x + 1.25, z: TRAP.z, w: 0.3, d: 0.3, h: 4 });
  // the rope
  kit.cyl({ x: TRAP.x, z: TRAP.z, y: h + 2.6, r: 0.03, h: 0.82, sides: 6, color: "#b59a6a" });
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 6, 16), kit.mat("#b59a6a"));
  loop.position.set(TRAP.x, h + 2.45, TRAP.z);
  kit.add(loop);
  // the trapdoor, hinged on its north edge
  const hinge = new THREE.Group();
  hinge.position.set(TRAP.x, h + 0.005, TRAP.z - 0.6);
  const trap = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 1.2), kit.mat("#5a3a20"));
  trap.position.set(0, 0, 0.6);
  hinge.add(trap);
  const pit = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.18), new THREE.MeshBasicMaterial({ color: "#050403" }));
  pit.rotation.x = -Math.PI / 2; pit.position.set(TRAP.x, h + 0.003, TRAP.z);
  kit.add(pit);
  kit.add(hinge);
  return { hinge };          // hinge.rotation.x > 0 swings the trapdoor down
}

// ---- The town hall ------------------------------------------------------------------------------------------------------
function townHall(kit) {
  const { THREE } = kit;
  const { x, z, w, d, h } = HALL;
  const stoneMat = new THREE.MeshStandardMaterial({ map: stone(THREE, 4, 2), roughness: 0.92 });
  kit.box({ x, z, w, d, h, material: stoneMat, solid: true, camera: true });
  kit.box({ x, z: z + d / 2 + 0.6, w: w - 2, d: 1.2, h: 0.24, color: "#8c8577", solid: false });
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2 - 0.4, 0); shape.lineTo(0, 2.4); shape.lineTo(d / 2 + 0.4, 0); shape.lineTo(-d / 2 - 0.4, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w + 0.6, bevelEnabled: false });
  geo.translate(0, 0, -(w + 0.6) / 2);
  const roof = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: "#4a2a22", roughness: 0.85, flatShading: true }));
  roof.position.set(x, h, z); roof.rotation.y = Math.PI / 2; roof.castShadow = true; roof.receiveShadow = true;
  kit.add(roof);
  // the clock tower
  kit.box({ x: x + 3.4, z: z - 0.4, w: 2.4, d: 2.4, h: 8.6, material: stoneMat, solid: true });
  kit.cyl({ x: x + 3.4, z: z - 0.4, y: 8.6, r: 2.0, rTop: 0, h: 2.6, sides: 4, ry: Math.PI / 4, color: "#4a2a22" });
  const face = kit.canvas({ w: 1.6, h: 1.6, px: 256, x: x + 3.4, y: 7.2, z: z - 0.4 + 1.22, draw: (g, W, H) => {
    g.fillStyle = "#efe4cf"; g.beginPath(); g.arc(W / 2, H / 2, W / 2 - 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#3a2616"; g.lineWidth = 10; g.stroke();
    g.lineWidth = 6; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; g.beginPath(); g.moveTo(W / 2 + Math.sin(a) * 96, H / 2 - Math.cos(a) * 96); g.lineTo(W / 2 + Math.sin(a) * 110, H / 2 - Math.cos(a) * 110); g.stroke(); }
    g.lineWidth = 9; g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2, H / 2 - 70); g.stroke();
    g.beginPath(); g.moveTo(W / 2, H / 2); g.lineTo(W / 2 + 50, H / 2 + 10); g.stroke();
  } });
  void face;
  // door and windows on the front
  kit.box({ x: x - 3.2, z: z + d / 2 + 0.02, y: 0.2, w: 1.6, d: 0.1, h: 2.6, color: "#3d2414" });
  for (const wx of [-4.6, 4.4]) kit.box({ x: x + wx, z: z + d / 2 + 0.02, y: 3.0, w: 1.0, d: 0.08, h: 1.4, color: "#22303e" });
  kit.text({ text: "TOWN HALL", w: 3.6, h: 0.5, size: 80, color: "#f3e2b8", bg: "#3a2616", x, y: h - 0.4, z: z + d / 2 + 0.06 });
}

function bellPost(kit) {
  const { THREE } = kit;
  const { x, z } = BELL;
  const wood = kit.mat("#3a2616");
  for (const s of [-1, 1]) kit.box({ x: x + s * 0.8, z, w: 0.2, d: 0.2, h: 2.8, material: wood });
  kit.box({ x, z, y: 2.8, w: 1.9, d: 0.24, h: 0.2, material: wood });
  kit.block({ x, z, w: 1.9, d: 0.4, h: 3 });
  const pivot = new THREE.Group();
  pivot.position.set(x, 2.78, z);
  const brass = kit.mat("#c89b3c", { metalness: 0.85, roughness: 0.3 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, 0.7, 20, 1, true), brass);
  body.material = brass.clone(); body.material.side = THREE.DoubleSide;
  body.position.y = -0.42; body.castShadow = true;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), brass);
  cap.position.y = -0.07;
  pivot.add(body, cap);
  kit.add(pivot);
  kit.text({ text: "Ring to play", w: 1.6, h: 0.34, size: 60, color: "#fff2d8", bg: "#4a2e1a", x, y: 3.25, z: z + 0.14 });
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
function forest(kit, n) {
  const { THREE } = kit;
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(1.6, 4.2, 7), kit.mat("#2f5a2a", { roughness: 0.9 }), n);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.28, 1.4, 6), kit.mat("#4a3220"), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = 34 + rnd() * 50;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    if (Math.abs(x) < 5 && z > 28) { i--; continue; }                // keep the view out of the gate clear-ish
    const k = 0.8 + rnd() * 0.9;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6);
    m.compose(p.set(x, 1.4 * k + 2.1 * k, z), q, s.set(k, k, k)); leaves.setMatrixAt(i, m);
    m.compose(p.set(x, 0.7 * k, z), q, s.set(k, k, k)); trunks.setMatrixAt(i, m);
  }
  leaves.castShadow = false; trunks.castShadow = false;
  kit.add(leaves); kit.add(trunks);
}
function hills(kit) {
  const { THREE } = kit;
  const mat = kit.mat("#4f7a3a", { roughness: 1 });
  const spots = [[0, -140, 50, 14], [-110, -90, 45, 18], [120, -70, 55, 12], [-140, 40, 50, 16], [130, 90, 60, 20], [40, 150, 50, 12], [-70, 140, 45, 15]];
  for (const [x, z, r, h] of spots) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    m.scale.y = h / r; m.position.set(x, -0.5, z);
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
function grass(THREE, rep) {
  return canvasTex(THREE, 256, (g, s) => { g.fillStyle = "#5b8a3c"; g.fillRect(0, 0, s, s); noise(g, s, 2600, ["#4f7d33", "#679a45", "#557f38", "#6fa04c"], 3); }, rep);
}
function stone(THREE, rx, ry) {
  return canvasTex(THREE, 256, (g, s) => {
    g.fillStyle = "#6f6a60"; g.fillRect(0, 0, s, s);
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let row = 0; row < 8; row++) for (let col = 0; col < 5; col++) {
      const v = 100 + Math.floor(rnd() * 40);
      g.fillStyle = `rgb(${v + 10},${v + 6},${v - 4})`;
      g.fillRect(col * 52 + (row % 2) * 26 + 2, row * 32 + 2, 48, 28);
    }
  }, rx, ry);
}
function cobbles(THREE, rx, ry) {
  return canvasTex(THREE, 256, (g, s) => {
    g.fillStyle = "#5e574d"; g.fillRect(0, 0, s, s);
    let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < s; y += 22) for (let x = (y / 22) % 2 ? -11 : 0; x < s; x += 22) {
      const v = 120 + Math.floor(rnd() * 45);
      g.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
      g.beginPath(); g.roundRect(x + 2, y + 2, 18 + rnd() * 2, 18, 6); g.fill();
    }
  }, rx, ry ?? rx);
}
function planks(THREE) {
  return canvasTex(THREE, 256, (g, s) => {
    for (let i = 0; i < 8; i++) { const v = 90 + (i * 37) % 30; g.fillStyle = `rgb(${v},${v * 0.66 | 0},${v * 0.4 | 0})`; g.fillRect(0, i * 32, s, 30); g.fillStyle = "#2a1a0c"; g.fillRect(0, i * 32 + 30, s, 2); }
  }, 1.5);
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
    box-shadow: 0 0 26px rgba(232, 176, 75, .18); backdrop-filter: blur(8px); font-family: Rajdhani, system-ui, sans-serif; }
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
  .ts-menu { display: grid; gap: 10px; }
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
  }
  body.touch .ts-btns kbd { display: none; }
  `;
  document.head.appendChild(s);
}
