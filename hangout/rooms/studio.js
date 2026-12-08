// The ACE Game Show Studio: the Game shows shelf (Big Board, ACE Summit, Spin & Solve, Hunted, Long Shot, Spotlight)
// played live on a 3D stage. Whoever walks up to the host desk puts a show on; it's an ordinary room of that game on
// the games server, so the website, Discord and the studio all play the same show. Everyone in the studio watches it
// on the LED wall; stepping up to a podium takes a seat. From the studio floor you can buzz in (B, the podium's button
// or the Buzz button), type answers when it's your go, click clues and answers on the wall, and spin the wheel. Full
// screen (G) opens the show's normal page over the studio, in sync with the same room.
//
// Shared state: server/games/studio.py (room "hangout-studio": which show is on, who asked for which podium). The show
// itself: the game's own room, joined as a watcher (server.py join {watch: true}) so walking in doesn't take a seat.

const V = new URL(import.meta.url).search;
const { SHOWS, ORDER, drawIdle, drawLobby, hexA } = await import("./studio/screens.js" + V);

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
  idle: { a: "#7048e8", b: "#22b8cf", speed: 0.05, beam: 0.05, led: "#9775fa" },
  tension: { a: "#c92a2a", b: "#5f3dc4", speed: 0.03, beam: 0.045, led: "#e03131" },
  reveal: { a: "#fff3bf", b: "#ffd43b", speed: 0.06, beam: 0.07, led: "#fff3bf" },
  right: { a: "#40c057", b: "#b2f2bb", speed: 0.06, beam: 0.07, led: "#40c057" },
  wrong: { a: "#e03131", b: "#862e9c", speed: 0.04, beam: 0.06, led: "#fa5252" },
  win: { a: "#ffd43b", b: "#ff922b", speed: 0.08, beam: 0.08, led: "#ffd43b" },
  dark: { a: "#1c1c3a", b: "#101020", speed: 0.03, beam: 0.02, led: "#343a60" },
};
// Each show's own colours (its idle lighting) and stage dressing (see dress() below).
const SETS = {
  bigboard: { a: "#1c3fd8", b: "#f6c453", led: "#4c6ef5" },
  summit: { a: "#1c3fa8", b: "#ff9f2e", led: "#ff9f2e" },
  spin: { a: "#4fa3ff", b: "#f783ac", led: "#ffd43b" },
  hunted: { a: "#c92a2a", b: "#1b2a6b", led: "#ff3b4f" },
  longshot: { a: "#0b7285", b: "#2ee6c8", led: "#2ee6c8" },
  spotlight: { a: "#5f3dc4", b: "#ffc56b", led: "#ffc56b" },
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
    const N = { studio: null, show: null, code: null, game: null, st: null, v: null, at: 0, cueSeen: null, err: "" };
    let mood = "idle", moodUntil = 0, baseMood = "idle", cheer = 0, lastSlots = [];
    const mix = { a: new THREE.Color(MOODS.idle.a), b: new THREE.Color(MOODS.idle.b), led: new THREE.Color(MOODS.idle.led), beam: 0.07, speed: 0.35 };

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
    kit.sky("#04030a");
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ color: "#0b0b16", roughness: 0.32, metalness: 0.35 }),
      wall: "#0c0a17", ceiling: "#050409", trim: "#7048e8" });
    const hemi = kit.light({ type: "hemi", color: "#9fb0ff", ground: "#140a1e", intensity: mobile ? 1.8 : 1.15 });
    kit.light({ type: "sun", color: "#c8d2ff", intensity: 0.45, x: -6, y: 18, z: 10, target: [0, 0, -4], shadow: true, shadowSize: 18 });
    const wallGlow = kit.light({ type: "point", color: "#7048e8", intensity: 14, distance: 16, x: 0, y: 4, z: -D / 2 + 3, important: true });
    kit.light({ type: "point", color: "#ffe8cc", intensity: 7, distance: 12, x: DESK.x + 1, y: 4.2, z: DESK.z + 1.5 });
    kit.light({ type: "point", color: "#ffe8cc", intensity: 12, distance: 14, x: 3.5, y: 4.5, z: -4, important: true });
    kit.light({ type: "point", color: "#b197fc", intensity: 6, distance: 16, x: 0, y: 6, z: 8 });

    const hall = kit.engine.hasArea && kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.door({ to: hall, id: "studio.main", x: 0, z: D / 2, facing: Math.PI, color: "#a78bfa" });
    kit.spawn({ x: 0, z: D / 2 - 3, facing: Math.PI });

    // Acoustic panels on the side walls and an ON AIR sign over the door
    for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
      kit.box({ x: side * (W / 2 - 0.12), z: -10 + i * 4, y: 1.2, w: 0.12, d: 3.2, h: 5.6, color: i % 2 ? "#15122a" : "#1b1733" });
    }
    // lit a steady red while a show is on (no blinking), dark when it's off
    let airOn = false;
    const onAir = kit.canvas({ w: 2.4, h: 0.7, px: 600, transparent: true, x: 0, y: 4.6, z: D / 2 - 0.25, ry: Math.PI, draw: (g, w, h) => {
      g.fillStyle = airOn ? "#b3121f" : "#1a0d10";
      g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 30); g.fill();
      g.lineWidth = 6; g.strokeStyle = airOn ? "#ff8787" : "#3a1b20"; g.stroke();
      g.font = "700 120px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      if (airOn) { g.shadowColor = "#ffc9c9"; g.shadowBlur = 16; }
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
    const stageFloor = kit.canvas({ w: 17, h: 17, px: mobile ? 512 : 1024, x: CENTRE.x + 1.5, y: 0, z: CENTRE.z + 0.6, draw: (g, w, h, t) => drawFloor(g, w, h, t, floorMood) });
    stageFloor.mesh.rotation.set(-Math.PI / 2, 0, 0);
    stageFloor.mesh.position.y = 0.012;
    stageFloor.mesh.material.transparent = true;
    stageFloor.mesh.material.depthWrite = false;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(8.2, 0.05, 6, 96), new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(CENTRE.x + 1.5, 0.03, CENTRE.z + 0.6);
    kit.add(ring);
    ledMats.push(ring.material);

    // ---- The LED wall ------------------------------------------------------------------------------------------------
    kit.box({ x: 0, z: WALL.z - 0.22, y: WALL.y - WALL.h / 2 - 0.35, w: WALL.w + 0.7, d: 0.3, h: WALL.h + 0.7, color: "#07060d" });
    led(WALL.w + 0.7, 0.06, 0.06, 0, WALL.y + WALL.h / 2 + 0.35, WALL.z - 0.05);
    led(WALL.w + 0.7, 0.06, 0.06, 0, WALL.y - WALL.h / 2 - 0.35, WALL.z - 0.05);
    const ui = { me: me().id, zones: [], hover: null, since: 0, name: pid => nameOf(pid), hostName: () => hostName(), clockLeft: v => clockLeft(v) };
    let zones = [];
    const PX = mobile ? 960 : 1440;
    const wall = kit.canvas({ w: WALL.w, h: WALL.h, px: PX, x: 0, y: WALL.y, z: WALL.z, draw: (g, w, h, t) => drawWall(g, w, h, t) });
    wall.mesh.material.toneMapped = true;                    // bright tiles stay readable instead of blooming out
    // over the wall, in front of its frame (the frame's top is at 9.23 m, the ceiling at 10 m)
    kit.neon({ text: "ACE STUDIO", color: "#b197fc", x: 0, y: 9.6, z: WALL.z + 0.08, w: 4.2, h: 0.62, size: 150, intensity: 4, distance: 8 });

    // The side screens: everyone's scores on the left, the host's line on the right
    const sideL = kit.canvas({ w: 5.2, h: 2.9, px: 760, x: -11.6, y: 4.6, z: -10.6, ry: 0.55, draw: (g, w, h) => drawScores(g, w, h) });
    const sideR = kit.canvas({ w: 5.2, h: 2.9, px: 760, x: 11.6, y: 4.6, z: -10.6, ry: -0.55, draw: (g, w, h) => drawHostScreen(g, w, h) });
    for (const s of [sideL, sideR]) {
      const fr = new THREE.Mesh(new THREE.BoxGeometry(5.5, 3.2, 0.2), kit.mat("#07060d"));
      fr.position.copy(s.mesh.position); fr.rotation.y = s.mesh.rotation.y; fr.translateZ(-0.12);
      kit.add(fr);
    }

    // ---- Truss, moving heads and beams ---------------------------------------------------------------------------------
    const truss = kit.mat("#2b2b38", { metalness: 0.7, roughness: 0.4 });
    for (const z of [TRUSS_BACK, TRUSS_FRONT]) kit.box({ x: 0, z, y: TRUSS_Y, w: 26, d: 0.35, h: 0.35, material: truss, shadow: false });
    for (const x of [-12.8, 12.8]) kit.box({ x, z: (TRUSS_BACK + TRUSS_FRONT) / 2, y: TRUSS_Y, w: 0.35, d: TRUSS_FRONT - TRUSS_BACK + 0.35, h: 0.35, material: truss, shadow: false });
    const HEAD_Y = TRUSS_Y - 0.1 - 0.25;                    // the lamp body's centre: it hangs from a clamp under the truss
    const LENS_Y = HEAD_Y - 0.26;
    const heads = [];
    const DOWN = new THREE.Vector3(0, -1, 0);
    const beamGeo = new THREE.ConeGeometry(1.1, 8, 24, 1, true);
    beamGeo.translate(0, -4, 0);
    const headSpots = [-9, -3, 3, 9].map(x => [x, TRUSS_BACK]).concat([-9, -3, 3, 9].map(x => [x, TRUSS_FRONT]));
    const spotN = mobile ? 2 : 4;
    headSpots.forEach(([x, z], i) => {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.5, 10), kit.mat("#16161f", { metalness: 0.5 }));
      body.position.set(x, HEAD_Y, z);
      kit.add(body);
      const clamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 8), truss);
      clamp.position.set(x, HEAD_Y + 0.29, z);
      kit.add(clamp);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.2, 14), new THREE.MeshBasicMaterial({ color: "#fff", toneMapped: false }));
      lens.rotation.x = Math.PI / 2; lens.position.set(x, LENS_Y, z);
      kit.add(lens);
      const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: "#9775fa", transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      beam.position.set(x, LENS_Y, z);
      kit.add(beam);
      const h = { x, z, beam, lens, phase: i * 0.9, aim: new THREE.Vector3(), spot: null, odd: i % 2 };
      if (i % 2 === 0 && heads.filter(q => q.spot).length < spotN) {
        h.spot = kit.light({ type: "spot", color: "#9775fa", intensity: mobile ? 30 : 45, distance: 21, angle: 0.32, penumbra: 0.6, decay: 1.2, x, y: LENS_Y, z, target: [x, 0, z + 3] });
      }
      heads.push(h);
    });

    // ---- The podiums ---------------------------------------------------------------------------------------------------
    const podiums = PODIUMS.map(([x, z], i) => podium(kit, x, z, i, led));
    podiums.forEach((p, i) => {
      p.take = kit.use({ x: p.stand.x, z: p.stand.z, r: 1.25, label: `Step up to podium ${i + 1}`, onUse: () => takePodium(i) });
      p.buzzUse = kit.use({ x: p.stand.x, z: p.stand.z, r: 0, label: "BUZZ IN!", onUse: () => buzz() });
      kit.click(p.button, () => { if (mySlot() === i) buzz(); else takePodium(i); });
    });

    // ---- The host desk -------------------------------------------------------------------------------------------------
    const desk = hostDesk(kit, DESK.x, DESK.z);
    kit.use({ x: desk.stand.x, z: desk.stand.z, r: 1.6, label: "Host desk", onUse: () => openDesk() });

    // ---- The centrepiece: the wheel (Spin & Solve) or the ACE hologram ---------------------------------------------------
    kit.cyl({ x: CENTRE.x, z: CENTRE.z, r: DAIS.r, rTop: DAIS.r - 0.08, h: DAIS.h, sides: 48, color: "#15121f", matOpts: { metalness: 0.4, roughness: 0.4 } });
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
        kit.add(g);
        sets[game] = g;
      }
      for (const [k, g] of Object.entries(sets)) {
        g.visible = k === game;
        for (const b of g.userData.blocks) b.h = g.visible ? 4 : -1;     // a hidden set piece doesn't block anyone
      }
    }

    // ---- The audience ----------------------------------------------------------------------------------------------------
    const crowd = audience(kit, mobile);

    // ---- The studio HUD (a small card on the right while you're in here) ---------------------------------------------------
    const hud = makeHud();

    function connectStudio() {
      if (N.studio) return;
      loadShowtime();
      const s = N.studio = kit.live.connect();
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
      // Sounds and lights for what just happened
      if (prev && prev.started && v.started && inside && !focusP) {
        for (const e of S.events(prev, v, ui) || []) fire(e);
      }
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
      if (!inside || focusP) return;
      if (window.AceShow) window.AceShow.sound(name); else window.AceFX?.sound?.(name);
    }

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
      holo.group.visible = !N.code || (N.game !== "spin" && N.game !== "spotlight");
      dress(N.game);
      hemi.intensity = (mobile ? 1.8 : 1.15) * (N.game === "spotlight" ? 0.6 : 1);
      wall.redraw();
      sideL.redraw();
      sideR.redraw();
      hud.render();
      maybeAnswer();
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
      if (!S) line = "No show on right now. The host desk (on the left of the stage) puts one on for everyone here.";
      else if (!v) line = "Connecting to the show…";
      else if (!v.started) line = v.result || `${S.title}: take a podium, then the host starts the show from the desk.`;
      else line = S.line(v) || "";
      g.font = "600 40px Rajdhani, sans-serif";
      const words = String(line).split(/\s+/);
      const lines = [];
      let cur = "";
      for (const wd of words) { const tt = cur ? cur + " " + wd : wd; if (g.measureText(tt).width > w - 60 && cur) { lines.push(cur); cur = wd; } else cur = tt; }
      if (cur) lines.push(cur);
      g.fillStyle = "#fff"; g.textAlign = "center";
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
    let answerP = null, answerKey = "";
    function maybeAnswer() {
      const S = showDef(), v = N.v;
      const a = S && v && v.started ? S.answer(v, ui) : null;
      const key = a ? `${N.code}:${a.title}:${a.hint}` : "";
      if (!a) { if (answerP) answerP.close(); answerKey = ""; return; }
      if (answerP && answerKey === key) return;
      if (answerP && a.keep) { answerKey = key; const hint = answerP.el.querySelector(".st-hint"); if (hint) hint.textContent = a.hint || ""; return; }
      if (!inside || focusP || document.querySelector(".panel-wrap")) return;
      answerKey = key;
      openAnswer(a);
    }
    function openAnswer(a) {
      let typingTimer = 0;
      const p = answerP = kit.panel({ title: a.title, html: `
        <form class="st-answer" autocomplete="off">
          <p class="st-hint"></p>
          <input maxlength="80" placeholder="Type your answer and press Enter" aria-label="Your answer">
          <div class="st-row"><button class="btn primary" type="submit">Answer</button>${a.pass ? '<button class="btn ghost st-pass" type="button">Pass</button>' : ""}</div>
        </form>`, onClose: () => { if (answerP === p) answerP = null; clearTimeout(typingTimer); } });
      p.el.querySelector(".st-hint").textContent = a.hint || "";
      const input = p.el.querySelector("input");
      setTimeout(() => input.focus(), 30);
      const current = () => { const S = showDef(); return S && N.v ? S.answer(N.v, ui) : null; };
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
      const pass = p.el.querySelector(".st-pass");
      if (pass) pass.addEventListener("click", () => { const cur = current(); if (cur && cur.pass) { const [type, data] = cur.pass(); showAct(type, data); } input.focus(); });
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
      el.innerHTML = `<div class="st-top"><i class="st-dot"></i><b class="st-title"></b></div><p class="st-sub"></p>
        <div class="st-btns"><button type="button" class="st-buzz">Buzz <kbd>B</kbd></button><button type="button" class="st-ans">Answer</button>
        <button type="button" class="st-full">Full screen <kbd>G</kbd></button><button type="button" class="st-leave">Step down</button></div>`;
      el.querySelector(".st-buzz").addEventListener("click", () => buzz());
      el.querySelector(".st-full").addEventListener("click", () => openFocus());
      el.querySelector(".st-leave").addEventListener("click", () => leavePodium());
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
          const canBuzz = !!(S && v && v.started && S.buzz(v, ui));
          const ans = !!(S && v && v.started && S.answer(v, ui));
          el.querySelector(".st-buzz").hidden = !canBuzz;
          el.querySelector(".st-buzz").classList.toggle("hot", canBuzz);
          el.querySelector(".st-ans").hidden = !ans || !!answerP;
          el.querySelector(".st-full").hidden = !N.code;
          el.querySelector(".st-leave").hidden = slot < 0 || !!(v && v.started);
        },
      };
    }

    // ---- Keys: B buzzes, G opens the show full screen ----------------------------------------------------------------------
    const onKey = e => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
      if (document.querySelector(".panel-wrap") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "b") { e.preventDefault(); buzz(); }
      if (k === "g") { e.preventDefault(); openFocus(); }
    };

    // ---- Coming and going ----------------------------------------------------------------------------------------------
    kit.onEnter(() => {
      inside = true;
      if (!hud.el.isConnected) document.body.appendChild(hud.el);
      addEventListener("keydown", onKey);
      connectStudio();
      refresh();
    });
    kit.onLeave(() => {
      inside = false;
      removeEventListener("keydown", onKey);
      hud.el.remove();
      if (answerP) answerP.close();
      if (focusP) focusP.close();
      closeShow();
      if (N.studio) { N.studio.disconnect(); N.studio = null; }
      N.st = null;
    });

    // ---- Every frame -----------------------------------------------------------------------------------------------------
    let wallT = 0, sideT = 0, floorT = 0, floorSpin = 0;
    const tmpA = new THREE.Color(), tmpB = new THREE.Color(), tmpL = new THREE.Color();
    kit.onFrame((dt, t) => {
      const now = performance.now();
      ui.since = N.v ? (now - N.at) / 1000 : 0;
      if (mood !== baseMood && now > moodUntil && ["right", "wrong", "win", "reveal"].includes(mood)) mood = baseMood;
      if (!["right", "wrong", "win", "reveal"].includes(mood)) mood = baseMood;
      let M = MOODS[mood] || MOODS.idle;
      if (mood === "idle" && N.game && SETS[N.game]) M = { ...MOODS.idle, ...SETS[N.game] };
      if (mood === "idle" && N.game === "spotlight") M = { ...M, beam: 0.03 };
      const k = Math.min(1, dt * 0.9);                   // a slow fade, never a snap
      mix.a.lerp(tmpA.set(M.a), k); mix.b.lerp(tmpB.set(M.b), k); mix.led.lerp(tmpL.set(M.led), k);
      mix.beam += (M.beam - mix.beam) * k; mix.speed += (M.speed - mix.speed) * k;
      floorMood = { a: "#" + mix.a.getHexString(), b: "#" + mix.b.getHexString(), speed: mix.speed };
      for (const m of ledMats) m.color.copy(mix.led);
      // moving heads sweep over the stage
      heads.forEach((h, i) => {
        const s = t * mix.speed + h.phase;
        const tx = CENTRE.x + 1.5 + Math.sin(s + i * 1.1) * 4, tz = CENTRE.z + 1 + Math.cos(s * 0.8 + i * 1.7) * 3;
        h.aim.set(tx - h.x, -LENS_Y, tz - h.z).normalize();
        h.beam.quaternion.setFromUnitVectors(DOWN, h.aim);
        h.beam.material.color.copy(h.odd ? mix.b : mix.a);
        h.beam.material.opacity = mix.beam;
        h.lens.material.color.copy(h.odd ? mix.b : mix.a);
        if (h.spot) { h.spot.color.copy(h.odd ? mix.b : mix.a); h.spot.target.position.set(tx, 0, tz); }
      });
      // the crowd and the podiums
      cheer = Math.max(0, cheer - dt * 0.35);
      crowd.tick(t, cheer, mood === "tension");
      podiums.forEach(p => p.tick(dt, t));
      holo.tick(t);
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
      if (wallT > (mobile ? 1 / 6 : live_ ? 1 / 12 : 1 / 10)) { wallT = 0; if (kit.inView(wall.mesh, 40)) { wall.t = t; wall.redraw(); } }
      if (sideT > 1.5) { sideT = 0; sideL.redraw(); sideR.redraw(); }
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
  const grd = g.createRadialGradient(cx, cy, 10, cx, cy, R);
  grd.addColorStop(0, hexA(m.a, 0.35));
  grd.addColorStop(0.7, hexA(m.b, 0.12));
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  g.save();
  g.translate(cx, cy);                                     // (the rays turn with the floor mesh, not here: see onFrame)
  for (let i = 0; i < 24; i++) {
    g.rotate(Math.PI / 12);
    g.fillStyle = i % 2 ? hexA(m.a, 0.10) : hexA(m.b, 0.06);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(-R * 0.13, -R); g.lineTo(R * 0.13, -R); g.fill();
  }
  g.restore();
  for (let i = 1; i <= 5; i++) {
    const r = ((i / 5 + t * 0.05 * (m.speed || 0.3)) % 1) * R;
    g.strokeStyle = hexA(m.a, 0.25 * (1 - r / R));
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
  const body = kit.mat("#171527", { metalness: 0.3, roughness: 0.5 });
  add(new THREE.BoxGeometry(1.2, 1.12, 0.8), body, 0, 0.56, 0);
  add(new THREE.BoxGeometry(1.34, 0.08, 0.94), kit.mat("#2a2740", { metalness: 0.6, roughness: 0.3 }), 0, 1.16, 0);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.07, 0.02), new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
  strip.position.set(0, 0.08, 0.41);
  g.add(strip);
  const strip2 = strip.clone(); strip2.material = strip.material; strip2.position.y = 1.08; g.add(strip2);
  const btnMat = new THREE.MeshBasicMaterial({ color: "#c92a2a", toneMapped: false });
  const button = add(new THREE.CylinderGeometry(0.13, 0.15, 0.09, 18), btnMat, 0.36, 1.24, -0.18);
  add(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 18), kit.mat("#111"), 0.36, 1.21, -0.18);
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
  front.mesh.position.set(0, 0.62, 0.405);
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
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.05), body);
  housing.position.z = -0.03;
  topG.add(housing);
  g.add(topG);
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
      button.position.y = 1.24 - P.press * 0.04;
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
    const sh = new THREE.Shape();
    const N = 24;
    for (let i = 0; i <= N; i++) { const a = -A + (2 * A * i) / N; const px = Math.sin(a) * R, py = -Math.cos(a) * R; i ? sh.lineTo(px, py) : sh.moveTo(px, py); }
    for (let i = N; i >= 0; i--) { const a = -A + (2 * A * i) / N; sh.lineTo(Math.sin(a) * r, -Math.cos(a) * r); }
    sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 1 });
    geo.rotateX(-Math.PI / 2);
    const o = new THREE.Mesh(geo, m);
    o.position.set(0, y, CZ);
    o.castShadow = !kit.mobile; o.receiveShadow = true;
    g.add(o);
    return o;
  };
  const body = kit.mat("#1d1830", { metalness: 0.35, roughness: 0.45 });
  const goldM = kit.mat("#d4a64a", { metalness: 0.7, roughness: 0.3 });
  sector(1.5, 0.95, 1.06, 0, body);
  sector(1.6, 0.88, 0.07, 1.06, goldM);
  sector(1.52, 1.48, 0.05, 0.12, new THREE.MeshBasicMaterial({ color: "#9775fa", toneMapped: false }));
  const stripMat = g.children[g.children.length - 1].material;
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
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.3, 0.04), body);
  back.position.z = -0.025;
  mon.add(back);
  g.add(mon);
  kit.add(g);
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
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.9, 2.4, 32, 1, true), new THREE.MeshBasicMaterial({ color: "#9775fa", transparent: true, opacity: 0.08,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  cone.position.y = 1.2;
  group.add(cone);
  const sign = kit.canvas({ w: 1.9, h: 0.95, px: 512, transparent: true, draw: (g, W, H) => {
    g.clearRect(0, 0, W, H);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 210px Rajdhani, sans-serif"; g.shadowColor = "#b197fc"; g.shadowBlur = 30;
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
  return { group, tick(t) { spin.rotation.y = t * 0.6; spin.position.y = 1.7 + Math.sin(t * 1.0) * 0.1; cone.material.opacity = 0.06 + Math.sin(t * 0.8) * 0.015; } };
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

  const gold = new THREE.MeshStandardMaterial({ color: "#d4a64a", metalness: 0.75, roughness: 0.28 });
  const dark = kit.mat("#16121f", { metalness: 0.4, roughness: 0.4 });
  const group = new THREE.Group();
  group.position.set(x, DAIS.h, z);
  group.rotation.y = Math.PI;                              // the pointer (the top of the drawing) faces the audience
  const add = (parent, geo, m, px, py, pz) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; parent.add(o); return o; };
  // the base and hub it turns on
  add(group, new THREE.CylinderGeometry(1.25, 1.45, 0.28, 40), dark, 0, 0.14, 0);
  add(group, new THREE.CylinderGeometry(0.95, 1.18, 0.44, 40), dark, 0, 0.28 + 0.22, 0);      // a solid drum under the wheel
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
  const face = new THREE.Mesh(new THREE.CircleGeometry(R - 0.04, 96), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4, metalness: 0.05 }));
  face.rotation.x = -Math.PI / 2;                          // canvas top -> -z (the pointer)
  face.position.y = 0.102;
  face.receiveShadow = true;
  spinner.add(face);
  add(spinner, new THREE.TorusGeometry(R, 0.06, 8, 96), gold, 0, 0.1, 0).rotation.x = Math.PI / 2;
  const pegMat = kit.mat("#f1f3f5", { metalness: 0.85, roughness: 0.2 });
  const pegGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.16, 8);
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
  const flap = add(tilt, new THREE.ConeGeometry(0.12, 0.5, 3), kit.mat("#ff4655", { metalness: 0.2, roughness: 0.4 }), 0, 0.4, -(R - 0.05));
  flap.rotation.x = Math.PI / 2;                           // points in towards the hub
  tilt.updateMatrix();
  const tip = new THREE.Vector3(0, 0.4, -(R + 0.2)).applyMatrix4(tilt.matrix);   // the flapper's outer end, in the base's space
  const postH = tip.y + 0.06;
  add(group, new THREE.CylinderGeometry(0.06, 0.06, postH, 10), gold, 0, postH / 2, tip.z - 0.02);
  add(group, new THREE.CylinderGeometry(0.16, 0.18, 0.05, 16), dark, 0, 0.025, tip.z - 0.02);
  add(tilt, new THREE.BoxGeometry(0.08, 0.08, 0.3), gold, 0, 0.4, -(R + 0.12));     // the arm from the post to the flapper
  kit.add(group);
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
    const leather = kit.mat("#141418", { roughness: 0.35, metalness: 0.1, flat: false });
    const chair = new THREE.Group();
    chair.position.set(CENTRE.x, DAIS.h, CENTRE.z);
    chair.rotation.y = 0.35;
    const add = (geo, px, py, pz) => { const m = new THREE.Mesh(geo, leather); m.position.set(px, py, pz); m.castShadow = !kit.mobile; chair.add(m); return m; };
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.45, 10), 0, 0.22, 0);
    add(new THREE.CylinderGeometry(0.45, 0.5, 0.06, 20), 0, 0.03, 0);
    add(new THREE.BoxGeometry(0.9, 0.22, 0.85), 0, 0.55, 0);
    add(new THREE.BoxGeometry(0.9, 1.15, 0.2), 0, 1.15, -0.38);
    for (const sx of [-0.5, 0.5]) add(new THREE.BoxGeometry(0.12, 0.25, 0.8), sx, 0.78, 0);
    g.add(chair);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(2.4, 48), new THREE.MeshBasicMaterial({ color: "#ffe8b0", transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(CENTRE.x, DAIS.h + 0.015, CENTRE.z);
    g.add(pool);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 2.4, 7.6, 32, 1, true), new THREE.MeshBasicMaterial({ color: "#ffe8b0", transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    cone.position.set(CENTRE.x, DAIS.h + 3.8, CENTRE.z); g.add(cone);
  },
};
function boxIn(g, kit, w, h, d, x, y, z, m) {
  const o = new kit.THREE.Mesh(new kit.THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y + h / 2, z);
  o.castShadow = !kit.mobile; o.receiveShadow = true;
  g.add(o);
  return o;
}

function audience(kit, mobile) {
  const { THREE } = kit;
  const rows = 4, step = mobile ? 1.1 : 0.78;
  const people = [];
  for (const side of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      const z = 6.4 + r * 1.55, y = 0.42 * (r + 1);
      kit.box({ x: side * 8.4, z, w: 11.8, d: 1.55, h: y, color: r % 2 ? "#1a1630" : "#211c3c", solid: true, camera: false });
      kit.box({ x: side * 8.4, z: z - 0.72, y: y - 0.04, w: 11.8, d: 0.1, h: 0.05, material: new THREE.MeshBasicMaterial({ color: "#5f3dc4", toneMapped: false }), shadow: false });
      for (let px = 3.0; px < 14.0; px += step) people.push({ x: side * px + (Math.random() - 0.5) * 0.15, y, z: z + 0.2, seed: Math.random() * 10, side });
    }
  }
  kit.text({ text: "STUDIO AUDIENCE", size: 70, w: 4.2, h: 0.5, color: "#e5dbff", glow: "#7048e8", x: -8.4, y: 3.2, z: 12.9, ry: Math.PI, px: 760 });
  kit.text({ text: "STUDIO AUDIENCE", size: 70, w: 4.2, h: 0.5, color: "#e5dbff", glow: "#7048e8", x: 8.4, y: 3.2, z: 12.9, ry: Math.PI, px: 760 });
  const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.42, 3, 8);
  const headGeo = new THREE.IcosahedronGeometry(0.15, 1);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), people.length);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), people.length);
  const shirts = ["#e03131", "#1971c2", "#2f9e44", "#f08c00", "#9c36b5", "#0c8599", "#868e96", "#f783ac", "#fab005", "#495057"];
  const skins = ["#f1c27d", "#e0ac69", "#c68642", "#8d5524", "#ffdbac"];
  const col = new THREE.Color();
  people.forEach((p, i) => {
    bodies.setColorAt(i, col.set(shirts[Math.floor(p.seed * 7) % shirts.length]));
    heads.setColorAt(i, col.set(skins[Math.floor(p.seed * 13) % skins.length]));
  });
  bodies.castShadow = false; heads.castShadow = false;
  kit.add(bodies); kit.add(heads);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  const face = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);   // facing the stage (-z)
  let last = -1;
  return {
    tick(t, cheer, tense) {
      if (mobile && Math.floor(t * 15) === last) return;
      last = Math.floor(t * 15);
      people.forEach((p, i) => {
        const hop = cheer > 0.05 ? Math.max(0, Math.sin(t * 9 + p.seed * 5)) * 0.22 * Math.min(1, cheer) : 0;
        const sway = Math.sin(t * (tense ? 0.6 : 1.3) + p.seed) * 0.04;
        pos.set(p.x + sway, p.y + 0.41 + hop, p.z);
        q.copy(face);
        m.compose(pos, q, s);
        bodies.setMatrixAt(i, m);
        pos.y += 0.5;
        m.compose(pos, q, s);
        heads.setMatrixAt(i, m);
      });
      bodies.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
    },
  };
}

// ---- Styles for the studio's HUD and windows -------------------------------------------------------------------------------
function injectCss() {
  if (document.getElementById("studio-css")) return;
  const s = document.createElement("style");
  s.id = "studio-css";
  s.textContent = `
  .st-hud { position: fixed; right: max(14px, env(safe-area-inset-right)); top: 50%; transform: translateY(-50%); z-index: 17; width: 250px;
    padding: 12px 14px; border-radius: 16px; background: rgba(12, 10, 24, .86); border: 1px solid color-mix(in srgb, var(--c, #9775fa) 55%, transparent);
    box-shadow: 0 0 26px color-mix(in srgb, var(--c, #9775fa) 25%, transparent); backdrop-filter: blur(8px); font-family: Rajdhani, system-ui, sans-serif; }
  .st-hud[hidden] { display: none; }
  .st-top { display: flex; align-items: center; gap: 8px; }
  .st-title { font: 700 19px/1.1 Rajdhani, sans-serif; letter-spacing: .03em; text-transform: uppercase; color: #fff; }
  .st-dot { width: 10px; height: 10px; border-radius: 50%; background: #495057; flex: none; }
  .st-dot.on { background: #ff4655; box-shadow: 0 0 10px #ff4655;  }
  @keyframes stBlink { 50% { opacity: .35; } }
  .st-sub { margin: 6px 0 8px; font-size: 14px; line-height: 1.3; color: #c9cff5; font-family: system-ui, sans-serif; }
  .st-btns { display: flex; flex-wrap: wrap; gap: 6px; }
  .st-btns button { flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 10px; border-radius: 10px; cursor: pointer;
    border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff; font: 700 15px Rajdhani, sans-serif; letter-spacing: .04em; text-transform: uppercase; }
  .st-btns button:hover { background: color-mix(in srgb, var(--c, #9775fa) 45%, transparent); }
  .st-btns button[hidden] { display: none; }
  .st-btns kbd { min-width: 20px; height: 20px; font-size: 12px; }
  .st-buzz.hot { background: #e03131 !important; border-color: #ff8787 !important; box-shadow: 0 0 18px rgba(255, 70, 85, .6); animation: stPulse 1.4s ease-in-out infinite alternate; }
  @keyframes stPulse { to { transform: scale(1.03); } }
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
  .st-answer .st-hint { margin: 0; color: #c9cff5; font-size: 16px; line-height: 1.35; }
  .st-answer input { font: 600 20px system-ui, sans-serif; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(255,255,255,.2); background: #0d0b18; color: #fff; }
  .st-row { display: flex; gap: 8px; }
  .st-desk { display: grid; gap: 10px; }
  .st-desk p { margin: 0 0 4px; color: #c9cff5; line-height: 1.4; }
  .st-picker { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; }
  .st-show { text-align: left; display: grid; gap: 6px; padding: 16px; border-radius: 16px; cursor: pointer; color: #fff;
    border: 1px solid color-mix(in srgb, var(--c) 60%, transparent); background: linear-gradient(160deg, color-mix(in srgb, var(--c) 30%, #0d0b18), #0d0b18 70%); }
  .st-show:hover { box-shadow: 0 0 24px color-mix(in srgb, var(--c) 45%, transparent); transform: translateY(-2px); }
  .st-show b { font: 700 22px Rajdhani, sans-serif; letter-spacing: .03em; text-transform: uppercase; color: var(--c); }
  .st-show span { font-size: 14px; color: #dfe3ff; line-height: 1.35; }
  .st-note { margin: 12px 0 0; color: #aab3e8; font-size: 14px; }
  .st-back { position: absolute; left: 50%; top: max(12px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 2; padding: 9px 18px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,.22); background: rgba(11,10,18,.88); color: #fff; font: 700 15px Rajdhani, system-ui, sans-serif; letter-spacing: .05em;
    text-transform: uppercase; cursor: pointer; backdrop-filter: blur(6px); }
  .st-back:hover { background: rgba(112, 72, 232, .7); }
  `;
  document.head.appendChild(s);
}
