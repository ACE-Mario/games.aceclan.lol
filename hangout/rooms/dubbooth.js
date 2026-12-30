// The Dub Off Booth: a soundproof recording booth behind a wall of glass, with ACE Dub Off played in it. Inside the
// booth: six mics on boom stands facing a big screen, foam on every wall. Outside: three rows of tiered seats, a
// producer's mixing desk and the status board over the glass, so the crowd watches the dubbers (and the scene on the
// booth's screen) through the glass, and everyone hears the premiere together.
//
// How it works: the Dub Off on in the booth is an ordinary Dub Off room on the games server (so the website and Discord
// can join the same game). Which room it is gets passed round the people in here with kit.net (like the Tabletop's
// campaign): walk in and you ask, anyone in here answers. Your browser joins that room twice, as you:
//   - a watcher connection (server.py join {watch: true}), for the status board, the mic name plates and the HUD;
//   - the real Dub Off page in a hidden frame (dub/?room=X&embed=1). Its scene canvas is copied onto the booth's
//     screen and its sound (the premiere) plays through the room. To record, vote or host, the same frame goes full
//     screen (G); Back or Esc returns to the booth. When it's your turn to record you're walked to your mic and the
//     page opens by itself, and once you've pressed "I'm done" you're back outside the glass watching the others.
// Lights in here are steady: the tally lamps and ON AIR sign switch on and off, nothing flashes.

const W = 24, D = 26, H = 7.5;
const NORTH = -D / 2, SOUTH = D / 2;
const BX = 8;                       // the booth's half width
const GZ = -5;                      // the glass front of the booth
const BH = 4.9;                     // the booth's ceiling
const GLASS_TOP = 4.55;
const DOOR = { x0: 5.4, x1: 7.0 };  // the doorway into the booth (a sliding glass door, parked open)
const SCREEN = { w: 7.6, h: 4.275, y: 2.62, z: NORTH + 0.22 };
const MICS = [-5.5, -3.3, -1.1, 1.1, 3.3, 5.5].map(x => ({ x, z: -8.3 }));
const STAND_Z = -7.35;              // where a dubber stands, facing the screen
const ROWS = [{ z: 1.2, h: 0 }, { z: 3.5, h: 0.4 }, { z: 5.8, h: 0.8 }];
const CONSOLE = { x: -9.2, z: -1.6, ry: -0.42 };
const RED = "#ff3b4f", GREEN = "#40c057", GOLD = "#ffc94d", PURPLE = "#a78bfa";
// The Roblox / Minecraft map export (?export=1): those worlds can't record a dub (no browser mic), so the booth is
// scenery there. No dead "Step up" / "Producer desk" / headphones prompts, and the screens and plates don't ask anyone
// to step up to a mic; they say what the room is for instead.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);
const PHASE = { intro: "Next scene", write: "Writing", record: "Recording", show: "Premiere", vote: "Vote", results: "Results" };
// The phases where the cast works on the Dub Off page itself: writing a gag dub script, then recording.
const WORK = ["write", "record"];

export default {
  id: "dubbooth",
  name: "Dub Off Booth",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile, low = kit.quality === "low";
    const me = () => kit.me();
    const engine = () => window.hangout;

    // ---- State ---------------------------------------------------------------------------------------------------
    const dm0 = new THREE.Object3D();
    const N = {
      inside: false, code: null, by: "", sock: null, v: null, err: "",
      frame: null, ready: false, full: false, auto: false, autoKey: "", tainted: false,
      mics: {},                      // player id -> the mic they stepped up to (shared with kit.net)
      an: null, anData: null, level: 0, levels: [0, 0],
      hush: null,                    // while room voice is paused for the booth: how your mic was before
      dim: 0,                        // house lights: 0 = up, 1 = down for the premiere (eased every frame)
    };

    // ---- The shell ---------------------------------------------------------------------------------------------------
    kit.sky("#140e0b");
    if (kit.music) kit.music("off");                      // the dubs are the sound in here
    // Dec 23 restyle (hangout/STYLE.md): chunky rounded furniture from kit.rbox / kit.model, matte colour in big
    // fields, and lamps whose light is baked (each one has a fitting you can see). One live light: the screen's glow,
    // which takes on the colour of the scene playing.
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: planks(THREE), roughness: 0.78, metalness: 0 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: fabric(THREE, "#5a4337", "#634a3d"), roughness: 0.92 }), ceiling: "#2e221c", trim: "#3a2418", shine: 0.04, beams: false });
    const hemiK = mobile ? 1.7 : 1.2;
    const hemi = kit.light({ type: "hemi", color: "#ffe2c8", ground: "#3a2618", intensity: hemiK });
    kit.light({ type: "sun", color: "#ffe2c4", intensity: 0.4, x: 7, y: 16, z: 12, target: [0, 0, -2], shadow: true, shadowSize: 16 });
    // baked lamps, each under a fitting drawn below: booth ceiling panels, pendants over the crowd, the spots on the
    // booth's header, the green room's floor lamp and the listening bar's shelf light
    for (const x of [-4, 0, 4]) kit.lamp({ color: "#fff0dc", intensity: 7, distance: 9, x, y: BH - 0.35, z: -8.4 });
    for (const x of [-4.2, 4.2]) for (const z of [1.6, 5.4]) kit.lamp({ color: "#ffc98a", intensity: 9, distance: 9, x, y: H - 2.1, z });
    for (const x of [-5, 0, 5]) kit.lamp({ color: "#ffd2a0", intensity: 10, distance: 9, x, y: GLASS_TOP - 0.2, z: GZ + 0.7, cone: { target: [x, 0, GZ - 2.5], angle: 0.75, penumbra: 0.8 } });
    kit.lamp({ color: "#ffc98a", intensity: 5, distance: 6, x: 11.3, y: 1.75, z: 7.1 });
    kit.lamp({ color: "#ffc98a", intensity: 4, distance: 5, x: -6.4, y: 2.55, z: SOUTH - 0.6 });
    kit.lamp({ color: "#ffc98a", intensity: 5, distance: 6, x: -9.4, y: 2.45, z: -1.4 });
    const glowL = kit.light({ type: "point", color: "#8899ff", intensity: 4, distance: 10, x: 0, y: SCREEN.y, z: SCREEN.z + 2.4, live: true });
    kit.probe({ x: 0, y: 1.7, z: 2, intensity: 0.4 });
    pendants(kit, [-4.2, 4.2].flatMap(x => [1.6, 5.4].map(z => [x, z])), H - 2.1, 0.42);
    pendants(kit, [[-9.4, -1.4]], 2.45, 0.3);

    const back = kit.engine.hasArea && kit.engine.hasArea("hallway") ? "hallway" : "lounge";
    kit.door({ to: back, id: "dubbooth.main", x: 0, z: SOUTH, facing: Math.PI, color: RED, label: back === "hallway" ? "Hallway" : "Lounge" });
    kit.spawn({ x: 0, z: SOUTH - 3, facing: Math.PI });

    // Wooden slat acoustic panels down the left wall of the room (the right wall has the posters): a dark felt back
    // with oak slats over it, all the slats one instanced mesh
    const slats = [];
    for (let i = 0; i < 4; i++) {
      const z = -1 + i * 3.6;
      kit.rbox({ x: -(W / 2 - 0.08), z, y: 1.1, w: 0.1, d: 2.9, h: 3.6, r: 0.03, color: "#2a1e18", shadow: false });
      for (let k = 0; k < 14; k++) slats.push([-(W / 2 - 0.15), 2.9, z - 1.3 + k * 0.2]);
    }
    const slatMesh = instanced(THREE, rb(kit, 0.07, 3.6, 0.12, 0.025, 1), kit.mat("#b07a4a", { flat: false, roughness: 0.8 }), slats.length);
    slats.forEach(([x, y, z], i) => { dm0.position.set(x, y, z); dm0.updateMatrix(); slatMesh.setMatrixAt(i, dm0.matrix); });
    slatMesh.computeBoundingSphere();
    kit.add(slatMesh);

    // A wooden wainscot along both side walls with a rail on top, and three chunky beams across the ceiling
    for (const sx of [-1, 1]) kit.model({ x: sx * (W / 2 - 0.04), z: 0, parts: [
      { w: 0.08, h: 1.0, d: D, r: 0.03, color: "#4a3226" },
      { w: 0.14, h: 0.07, d: D, r: 0.03, y: 1.0, color: "#8a5a36" },
    ] });
    for (const z of [-1, 4.5, 10]) kit.rbox({ x: 0, z, y: H - 0.36, w: W, d: 0.36, h: 0.36, r: 0.05, color: "#3a2619", shadow: false });

    // ---- The booth -------------------------------------------------------------------------------------------------
    const boothWall = kit.mat("#6a4a3a", { flat: false, roughness: 0.88 });
    const boothTrim = kit.mat("#2e221c", { flat: false, roughness: 0.8 });
    const steel = kit.mat("#3a3a42", { flat: false, metalness: 0.45, roughness: 0.55 });
    const depth = GZ - NORTH;                              // 8 m deep
    const midZ = (GZ + NORTH) / 2;
    // side walls (0.3 thick), roof slab, floor carpet
    for (const s of [-1, 1]) kit.rbox({ x: s * (BX + 0.15), z: midZ, w: 0.36, d: depth, h: BH + 0.3, r: 0.06, material: boothWall, solid: true, camera: true });
    kit.rbox({ x: 0, z: midZ + 0.08, y: BH, w: BX * 2 + 0.7, d: depth + 0.2, h: 0.34, r: 0.06, material: boothTrim });
    kit.rug({ x: 0, z: midZ, w: BX * 2 - 0.1, d: depth - 0.1, color: "#3a2c34", matOpts: { roughness: 1 } });
    kit.rug({ x: 0, z: (MICS[0].z + STAND_Z) / 2 + 0.1, y: 0.004, w: 13.4, d: 2.6, color: "#7a3a2c", matOpts: { roughness: 1 } });
    // ceiling light panels inside (soft, steady): a rounded housing with a warm diffuser under it
    for (const x of [-4, 0, 4]) kit.model({ x, z: -8.4, y: BH - 0.14, parts: [
      { w: 2.5, h: 0.1, d: 1.0, r: 0.03, y: 0.04, color: "#2e221c" },
      { w: 2.3, h: 0.05, d: 0.8, r: 0.02, y: 0, color: "#ffe6c8", glow: 0.55 },
    ] });

    // Foam: pyramids on the inside of the side walls and either side of the screen (one instanced mesh)
    const foam = [];
    const T = 0.5;                                          // tile size
    for (const s of [-1, 1]) {
      for (let z = NORTH + 0.25 + T / 2; z < GZ - 0.3; z += T) for (let y = 0.35 + T / 2; y < BH - 0.15; y += T) foam.push({ x: s * (BX - 0.02), y, z, ry: -s * Math.PI / 2 });
      for (let x = SCREEN.w / 2 + 0.55 + T / 2; x < BX - 0.1; x += T) for (let y = 0.35 + T / 2; y < BH - 0.15; y += T) foam.push({ x: s * x, y, z: NORTH + 0.02, ry: 0 });
    }
    const foamGeo = new THREE.ConeGeometry(T * 0.7, 0.16, 4, 1);
    foamGeo.rotateY(Math.PI / 4);
    foamGeo.rotateX(Math.PI / 2);
    foamGeo.translate(0, 0, 0.08);
    const foamMesh = new THREE.InstancedMesh(foamGeo, new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1, flatShading: true }), foam.length);
    const dm = new THREE.Object3D(), fc = new THREE.Color();
    foam.forEach((f, i) => {
      dm.position.set(f.x, f.y, f.z); dm.rotation.set(0, f.ry, 0); dm.updateMatrix();
      foamMesh.setMatrixAt(i, dm.matrix);
      const alt = (Math.round(f.y / T) + Math.round((f.z + f.x) / T)) % 2;
      foamMesh.setColorAt(i, fc.set(alt ? "#4a3a40" : "#3e3137"));
    });
    foamMesh.receiveShadow = true;
    kit.add(foamMesh);

    // The glass front: kick plate, posts, panes, a header with the ON AIR light, and the sliding door parked open
    const glassMat = new THREE.MeshStandardMaterial({ color: "#bfe3ff", transparent: true, opacity: 0.1, roughness: 0.3, metalness: 0,
      depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
    const streakMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.045, depthWrite: false, side: THREE.DoubleSide });
    const panes = [[-BX, -2.75], [-2.75, 2.75], [2.75, DOOR.x0], [DOOR.x1, BX]];
    const pane = (x0, x1, z) => {
      const w = x1 - x0, cx = (x0 + x1) / 2, h = GLASS_TOP - 0.42;
      const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
      g.position.set(cx, 0.42 + h / 2, z);
      g.renderOrder = 2;
      kit.add(g);
      if (w > 1.2) for (const [o, sw] of [[-0.18, 0.28], [0.12, 0.12]]) {          // two soft diagonal streaks so it reads as glass
        const st = new THREE.Mesh(new THREE.PlaneGeometry(sw, h * 0.9), streakMat);
        st.position.set(cx + o * w, 0.42 + h / 2, z + 0.01);
        st.rotation.z = -0.5;
        st.scale.y = 0.9;
        st.renderOrder = 3;
        kit.add(st);
      }
    };
    for (const [x0, x1] of panes) {
      pane(x0, x1, GZ);
      kit.rbox({ x: (x0 + x1) / 2, z: GZ, w: x1 - x0, d: 0.34, h: 0.42, r: 0.04, material: boothTrim });       // kick plate
      kit.block({ x: (x0 + x1) / 2, z: GZ, w: x1 - x0, d: 0.3, h: 5 });
    }
    for (const x of [-BX, -2.75, 2.75, DOOR.x0, DOOR.x1, BX]) kit.rbox({ x, z: GZ, w: 0.16, d: 0.36, h: GLASS_TOP, r: 0.04, material: boothTrim, shadow: false });
    // header over the glass
    kit.rbox({ x: 0, z: GZ + 0.02, y: GLASS_TOP, w: BX * 2 + 0.7, d: 0.44, h: BH + 0.3 - GLASS_TOP, r: 0.06, material: boothTrim });
    // three spot cans under the header, lighting the dubbers through the glass (their light is baked, see the top)
    for (const x of [-5, 0, 5]) kit.model({ x, z: GZ + 0.45, y: GLASS_TOP - 0.42, parts: [
      { w: 0.08, h: 0.1, d: 0.5, r: 0.02, y: 0.34, z: 0, color: "#1e1612" },
      { shape: "cyl", r: 0.13, rTop: 0.15, h: 0.3, sides: 18, y: 0.06, z: 0.22, rx: -0.5, color: "#1e1612" },
      { shape: "cyl", r: 0.11, h: 0.02, sides: 18, y: 0.02, z: 0.15, rx: -0.5, color: "#ffe2bc", glow: 0.7 },
    ] });
    // LED strip under the header and along the kick plates (steady)
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffb46a").multiplyScalar(0.7), toneMapped: false });
    kit.box({ x: 0, z: GZ + 0.235, y: GLASS_TOP - 0.03, w: BX * 2 + 0.5, d: 0.03, h: 0.03, material: strip, shadow: false });
    // the sliding door, parked behind the right-hand pane
    const doorLeaf = new THREE.Group();
    const dl = new THREE.Mesh(new THREE.PlaneGeometry(DOOR.x1 - DOOR.x0 + 0.1, GLASS_TOP - 0.1), glassMat);
    dl.position.set(0, (GLASS_TOP - 0.1) / 2 + 0.05, 0);
    dl.renderOrder = 2;
    doorLeaf.add(dl);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.06), steel);
    handle.position.set(-(DOOR.x1 - DOOR.x0) / 2 + 0.12, 1.1, 0.03);           // on the glass
    doorLeaf.add(handle);
    for (const yy of [0.05, GLASS_TOP - 0.05]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(DOOR.x1 - DOOR.x0 + 0.1, 0.06, 0.06), steel);
      rail.position.y = yy;
      doorLeaf.add(rail);
    }
    doorLeaf.position.set((DOOR.x1 + BX) / 2 - 0.1, 0, GZ - 0.22);
    kit.add(doorLeaf);
    kit.box({ x: (DOOR.x0 + BX) / 2, z: GZ - 0.22, y: GLASS_TOP - 0.02, w: BX - DOOR.x0 + 0.2, d: 0.08, h: 0.08, material: steel, shadow: false });   // the track
    kit.text({ text: "BOOTH", w: 1.4, h: 0.32, x: (DOOR.x0 + DOOR.x1) / 2, y: GLASS_TOP + 0.3, z: GZ + 0.25, size: 90, color: "#f3e6d4", bg: "#3a2a22" });

    // ON AIR light on the header: lit a steady red while people are recording or the premiere is on, dark otherwise
    let airOn = false;
    const onAir = kit.canvas({ w: 1.9, h: 0.5, px: 480, transparent: true, x: -4.6, y: GLASS_TOP + 0.37, z: GZ + 0.24, draw: (g, w, h) => {
      g.fillStyle = airOn ? "#b3121f" : "#1c0e12";
      g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 26); g.fill();
      g.lineWidth = 5; g.strokeStyle = airOn ? "#ff8787" : "#3a1b20"; g.stroke();
      g.font = "700 84px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = airOn ? "#fff5f5" : "#4a2a30";
      g.fillText(airOn ? "ON AIR" : "OFF AIR", w / 2, h / 2 + 3);
    } });

    // ---- The big screen inside the booth -----------------------------------------------------------------------------
    kit.rbox({ x: 0, z: NORTH + 0.08, y: SCREEN.y - SCREEN.h / 2 - 0.2, w: SCREEN.w + 0.4, d: 0.18, h: SCREEN.h + 0.4, r: 0.06, color: "#1e1612" });
    const SPX = mobile ? 960 : 1280;
    const screen = kit.canvas({ w: SCREEN.w, h: SCREEN.h, px: SPX, x: 0, y: SCREEN.y, z: SCREEN.z, draw: (g, w, h, t) => drawScreen(g, w, h, t) });
    screen.mesh.material.toneMapped = true;                // a bright scene stays readable instead of blooming out

    // ---- The mics ----------------------------------------------------------------------------------------------------
    const mics = MICS.map((m, i) => micStand(kit, m.x, m.z, i, steel));
    mics.forEach((m, i) => {
      if (EXPORT) { m.use = { x: MICS[i].x, z: STAND_Z, r: 0.95, label: "" }; return; }   // nothing to press in the export
      m.use = kit.use({ x: MICS[i].x, z: STAND_Z, r: 0.95, label: `Step up to mic ${i + 1}`, onUse: () => stepUp(i) });
      kit.click(m.hit, () => stepUp(i));
    });
    // a little table of water bottles by the left wall
    kit.model({ x: -7.2, z: -11.6, solid: true, parts: [
      { shape: "cyl", r: 0.42, h: 0.06, sides: 24, y: 0.66, color: "#8a5a36" },
      { shape: "cyl", r: 0.06, h: 0.66, sides: 12, y: 0, color: "#2e221c" },
      { shape: "cyl", r: 0.26, rTop: 0.2, h: 0.05, sides: 20, y: 0, color: "#2e221c" },
    ] });
    for (let i = 0; i < 4; i++) {
      const b = kit.cyl({ x: -7.32 + (i % 2) * 0.22, z: -11.72 + Math.floor(i / 2) * 0.22, y: 0.72, r: 0.045, h: 0.24, sides: 12,
        material: kit.mat("#8ac6e8", { flat: false, roughness: 0.6 }) });
      b.castShadow = false;
      kit.cyl({ x: -7.32 + (i % 2) * 0.22, z: -11.72 + Math.floor(i / 2) * 0.22, y: 0.96, r: 0.022, h: 0.04, color: "#4dabf7", shadow: false });
    }

    // ---- The status board over the glass, facing the crowd ------------------------------------------------------------
    const SB = { w: 9.6, h: 1.62, y: 6.25 };
    kit.rbox({ x: 0, z: GZ - 0.08, y: BH + 0.3, w: SB.w + 0.4, d: 0.22, h: SB.h + 0.6, r: 0.06, color: "#1e1612" });      // stands on the booth's roof
    const board = kit.canvas({ w: SB.w, h: SB.h, px: mobile ? 1100 : 1700, x: 0, y: SB.y, z: GZ + 0.03, draw: (g, w, h, t) => drawBoard(g, w, h, t) });
    board.mesh.material.toneMapped = true;

    // ---- The producer's desk (mixing console) -------------------------------------------------------------------------
    const desk = mixingDesk(kit, CONSOLE.x, CONSOLE.z, CONSOLE.ry, steel, (g, w, h) => drawMeters(g, w, h), (g, w, h) => drawMonitor(g, w, h));
    if (!EXPORT) kit.use({ x: desk.stand.x, z: desk.stand.z, r: 1.5, label: "Producer desk", onUse: () => openDesk() });
    kit.click(desk.hit, () => openDesk());

    // ---- Speakers either side of the glass ----------------------------------------------------------------------------
    for (const s of [-1, 1]) {
      const x = s * 10.4, z = -4.4;
      // a stage monitor tower: a plinth and a cabinet with two drivers, turned towards the seats
      kit.model({ x, z, ry: s * -0.35, block: { w: 0.9, d: 0.8, h: 1.9 }, parts: [
        { w: 0.9, h: 0.5, d: 0.8, r: 0.05, color: "#2e221c" },
        { w: 0.8, h: 1.4, d: 0.66, r: 0.06, y: 0.5, color: "#3a2c24" },
        { w: 0.7, h: 1.3, d: 0.04, r: 0.015, y: 0.55, z: 0.33, color: "#1a1412" },
        { shape: "cyl", r: 0.25, h: 0.06, sides: 24, y: 0.92, z: 0.36, rx: Math.PI / 2, color: "#2b2b33" },
        { shape: "cyl", r: 0.1, h: 0.08, sides: 18, y: 0.92, z: 0.38, rx: Math.PI / 2, color: "#5a4a44" },
        { shape: "cyl", r: 0.12, h: 0.06, sides: 20, y: 1.5, z: 0.36, rx: Math.PI / 2, color: "#2b2b33" },
        { w: 0.18, h: 0.04, d: 0.03, r: 0.01, y: 1.76, z: 0.36, color: "#c89b3c", matOpts: { metalness: 0.4, roughness: 0.5 } },
      ] });
    }

    // ---- The crowd: three tiers of seats facing the glass -------------------------------------------------------------
    const seatMat = kit.mat("#a8402e", { flat: false, roughness: 0.88 }), seatFrame = kit.mat("#3a2a22", { flat: false, roughness: 0.8 }), riserMat = kit.mat("#5a4034", { flat: false, roughness: 0.85 });
    const spots = [];
    ROWS.forEach((r, ri) => {
      if (r.h > 0) {
        kit.rbox({ x: 0, z: r.z + 0.05, w: 12.4, d: 2.3, h: r.h, r: 0.04, material: riserMat, solid: true });
        kit.box({ x: 0, z: r.z - 1.105, y: r.h - 0.08, w: 12.2, d: 0.03, h: 0.04, material: kit.glow("#ffb46a", 0.5), shadow: false });   // step edge light
      }
      const n = 10;
      for (let i = 0; i < n; i++) spots.push({ x: -4.5 + i, z: r.z, y: r.h, ri });
      kit.block({ x: 0, z: r.z + 0.44, w: n + 0.1, d: 0.22, h: r.h + 1.05 });          // the backs of the row
    });
    crowdSeats(kit, spots, seatMat, seatFrame);
    for (const sp of spots) kit.seat({ x: sp.x, z: sp.z - 0.05, h: sp.y + 0.47, facing: Math.PI, label: "Take a seat" });
    // a rail along the back of the top tier: a bar on posts
    const RZ = ROWS[2].z + 1.12;
    kit.model({ x: 0, z: RZ, y: 0.8, parts: [
      { w: 12.4, h: 0.09, d: 0.12, r: 0.04, y: 0.9, color: "#8a5a36" },
      ...Array.from({ length: 9 }, (_, i) => ({ shape: "cyl", r: 0.035, h: 0.92, sides: 10, x: -6.1 + i * 12.2 / 8, color: "#3a3a42", matOpts: { metalness: 0.45, roughness: 0.55 } })),
    ] });
    kit.block({ x: 0, z: RZ, w: 12.4, d: 0.12, h: 1.8 });

    // ---- The green room corner (right) and a records wall (left) ------------------------------------------------------
    kit.rug({ x: 9.8, z: 4.2, w: 3.6, d: 5.2, color: "#6a4a2e" });
    greenRoom(kit);
    // posters of the ACE original scenes on the right wall
    scenePosters(kit, boothTrim);
    // the neon over the room door, on the inside
    kit.sign({ text: "DUB OFF", sub: "Quiet please while we record", x: 0, y: 5.3, z: SOUTH, ry: Math.PI, w: 3.6, h: 0.9, accent: RED, style: "plaque" });
    // Dec 9: a listening bar by the door (stools, headphones, a record player) and gold records on the wall
    listeningBar(kit, -6.4, SOUTH - 0.5);
    goldRecords(kit, 6.2, SOUTH - 0.1);

    // ---- The HUD ------------------------------------------------------------------------------------------------------
    css();
    const hud = makeHud();

    // ---- Who's who -----------------------------------------------------------------------------------------------------
    const v = () => N.v;
    const started = () => !!(N.v && N.v.started && !N.v.over);
    const players = () => {
      const s = N.v;
      if (!s) return [];
      if (s.started) return s.seats || [];
      return (s.players || []).filter(p => p.role === "player");
    };
    const isSeated = () => players().some(p => p.id === me().id);
    const isHost = () => !!(N.v && N.v.isHost);
    // Who stands at which mic: the mic people stepped up to, then everyone else in the free ones.
    function micSlots() {
      const out = Array(MICS.length).fill(null), rest = [];
      for (const p of players()) {
        const i = N.mics[p.id];
        if (Number.isInteger(i) && i >= 0 && i < out.length && !out[i]) out[i] = p; else rest.push(p);
      }
      for (const p of rest) { const i = out.indexOf(null); if (i < 0) break; out[i] = p; }
      return out;
    }
    const myMic = () => micSlots().findIndex(p => p && p.id === me().id);

    // ---- The Dub Off room in the booth -----------------------------------------------------------------------------------
    function setRoom(code, by, at) {
      if (code === N.code) { if (by) N.by = by; if (at) N.at = Math.min(N.at || at, at); return; }
      clearRoom();
      if (!code) { refresh(); return; }
      N.code = code; N.by = by || ""; N.err = ""; N.at = at || Date.now();
      const s = N.sock = kit.live.connect();
      s.on("connect", () => s.emit("join", { playerId: me().id, name: me().name || "Guest", room: code, watch: true }, r => {
        if (r && r.error) {
          if (/no room|doesn't exist|not found|closed/i.test(r.error)) { kit.toast("That Dub Off has finished. Start a new one at a mic or the producer desk."); clearRoom(); refresh(); }
          else { N.err = r.error; refresh(); }
          return;
        }
        if (!N.frame) openFrame();
      }));
      s.on("state", st => onView(st));
      s.on("connect_error", () => { N.err = "The games server is offline, so the booth can't run a Dub Off right now."; refresh(); });
      refresh();
    }
    function clearRoom() {
      if (N.full) closeFull();
      if (N.sock) { N.sock.disconnect(); N.sock = null; }
      if (N.frame) N.frame.remove();
      N.frame = null; N.ready = false; N.an = null; N.code = null; N.at = 0; N.v = null; N.tainted = false; N.autoKey = "";
    }
    function act(type, data = {}) {
      return new Promise(resolve => {
        if (!N.sock || !N.sock.connected) { kit.toast("Not connected to the Dub Off yet."); return resolve(false); }
        N.sock.timeout(6000).emit("action", { type, ...data }, (err, r) => {
          if (err) { kit.toast("The games server didn't answer."); return resolve(false); }
          if (r && r.error) { kit.toast(r.error, 4000); return resolve(false); }
          resolve(true);
        });
      });
    }
    let starting = null;
    function startDub() {
      if (starting) return starting;
      kit.toast("Setting up a Dub Off in the booth…");
      starting = (async () => {
        // ask once more first: someone may have one going that we haven't heard about yet
        kit.net.send("db-ask", {});
        await waitFor(() => N.code, 1500);
        if (N.code) return N.code;
        return new Promise((resolve, reject) => {
        const s = kit.live.connect();
        const t = setTimeout(() => { s.disconnect(); reject(new Error("The games server didn't answer.")); }, 9000);
        s.on("connect", () => s.emit("create", { game: "dub", playerId: me().id, name: me().name || "Guest" }, r => {
          clearTimeout(t);
          s.disconnect();
          if (r && r.room) resolve(r.room); else reject(new Error((r && r.error) || "Couldn't start a Dub Off."));
        }));
        s.on("connect_error", () => { clearTimeout(t); s.disconnect(); reject(new Error("The games server is offline.")); });
        }).then(code => {
          setRoom(code, me().name || "", Date.now());
          kit.net.send("db-room", { code, by: me().name || "", at: N.at, mics: N.mics });
          return code;
        });
      })().catch(e => { kit.toast(e.message || "Couldn't start a Dub Off.", 5000); return null; })
        .finally(() => { starting = null; });
      return starting;
    }
    function endDub() {
      const was = N.code;
      clearRoom();
      kit.net.send("db-room", { code: null, was });
      refresh();
      kit.toast("The booth is free again.");
    }

    const announce = () => kit.net.send("db-room", { code: N.code, by: N.by, at: N.at, mics: N.mics });
    kit.net.on("db-ask", () => { if (N.code && N.inside) announce(); });
    kit.net.on("db-room", d => {
      if (!d) return;
      if (d.mics && typeof d.mics === "object") for (const [k, i] of Object.entries(d.mics)) if (!(k in N.mics)) N.mics[k] = i;
      if (d.code && N.code && d.code !== N.code) {
        // two Dub Offs got set up at once: everyone keeps the older one (one that has finished gives way)
        const mineOver = !!(N.v && N.v.over);
        if (!mineOver && (N.at || 0) <= (d.at || Infinity)) { announce(); return; }
      }
      if (d.code) setRoom(String(d.code), d.by, d.at);
      else if (d.was && d.was === N.code) { clearRoom(); refresh(); kit.toast("The Dub Off in the booth has ended."); }
    });
    kit.net.on("db-mic", (d, from) => { if (d && from) { N.mics[from] = d.i; refresh(); } });

    async function stepUp(i) {
      const here = micSlots()[i];
      if (here && here.id !== me().id && N.mics[here.id] === i) { kit.toast(`${here.name} is at mic ${i + 1}.`); return; }
      if (!N.code) { const code = await startDub(); if (!code) return; await waitFor(() => N.v, 5000); }
      if (!N.v) { kit.toast("Still joining the Dub Off…"); return; }
      N.mics[me().id] = i;
      kit.net.send("db-mic", { i });
      kit.teleport({ x: MICS[i].x, z: STAND_Z, facing: Math.PI });
      if (!isSeated()) {
        const ok = await act("seat", { play: true });
        if (!ok) return;
        kit.toast(started() ? `You're at mic ${i + 1}. You'll dub from the next round.` : `You're at mic ${i + 1}. Press G to open Dub Off (mic check, and the leader starts it from there).`, 5000);
      } else kit.toast(`You're at mic ${i + 1}.`);
      refresh();
    }
    async function leaveMic() {
      delete N.mics[me().id];
      kit.net.send("db-mic", { i: null });
      if (isSeated() && !started()) await act("seat", { play: false });
      refresh();
    }

    // ---- Each update of the Dub Off ------------------------------------------------------------------------------------
    function onView(s) {
      const prev = N.v;
      N.v = s; N.err = "";
      if (s.now) N.clockOff = s.now - Date.now();
      // your turn in the booth: walk to your mic and open the page. That's the recording, and with the gag dub
      // option the writing time before it too (the page stays open from writing straight into recording).
      const mine = me().id;
      const myTurn = s.started && !s.over && s.inCast && WORK.includes(s.phase) && !(s.phase === "record" && (s.done || []).includes(mine));
      const key = `${s.round}`;
      if (myTurn && N.autoKey !== key && N.inside) {
        N.autoKey = key;
        const i = myMic();
        if (i >= 0) kit.teleport({ x: MICS[i].x, z: STAND_Z, facing: Math.PI });
        if (!N.full) { openFull(true); kit.toast(s.phase === "write" ? "Your turn in the booth: write your gag dub, then record it!" : "Your turn in the booth: dub the scene!"); }
      }
      // done recording (or the recording is over): back outside the glass if the page opened by itself
      const stillWorking = st => st && st.started && !st.over && st.inCast && WORK.includes(st.phase) && !(st.phase === "record" && (st.done || []).includes(mine));
      if (N.full && N.auto && !stillWorking(s)) {
        const was = prev && prev.phase;
        setTimeout(() => {
          if (!N.full || !N.auto) return;
          const now = N.v;
          if (stillWorking(now)) return;                    // a retake after Done: they're recording again
          closeFull();
          kit.toast(was === "record" && now && now.phase === "record" ? "Nice take! Watch the others through the glass." : "The premiere's on the booth's screen. Watch it with the crowd.", 4500);
        }, 1400);
      }
      const recording = !!(s.started && !s.over && (s.phase === "record" || s.phase === "show"));
      if (airOn !== recording) { airOn = recording; onAir.redraw(); }
      hush();
      refresh();
    }

    // ---- The booth is soundproof: room voice pauses while you write, record or do a mic check -------------------------
    // The Hangout's proximity voice would otherwise play everyone's chatter into your take, and send your dub live to
    // the crowd before the premiere. While the Dub Off page is open for that, your Hangout mic is muted and other
    // people's voices are paused; both come back as they were when you close it.
    function needHush() {
      const s = N.v;
      if (!N.full || !s) return false;
      if (!s.started) return isSeated();                   // the lobby: the mic check
      return !s.over && !!s.inCast && WORK.includes(s.phase);
    }
    function hush() {
      const vc = engine()?.voice;
      const want = !!(vc && vc.on && needHush());
      if (want === !!N.hush) return;
      if (want) {
        N.hush = { muted: vc.muted };
        vc.setMuted(true);
        try { if (vc.ctx && vc.ctx.state === "running") vc.ctx.suspend(); } catch { /* not started */ }
        kit.toast("Room voice is paused while you're in the booth.", 3000);
      } else {
        const was = N.hush;
        N.hush = null;
        if (!vc) return;
        vc.setMuted(!!(was && was.muted));
        try { if (vc.ctx && vc.ctx.state === "suspended") vc.ctx.resume(); } catch { /* gone */ }
      }
    }

    function refresh() {
      const slots = micSlots(), s = N.v, mine = me().id;
      mics.forEach((m, i) => {
        const p = slots[i];
        let state = "free";
        if (p) {
          state = "in";
          const cast = s && s.started && !s.over && (s.cast || []).includes(p.id);
          if (cast && s.phase === "record") state = (s.done || []).includes(p.id) ? "done" : "rec";
          else if (cast && s.phase === "write") state = (s.wrote || []).includes(p.id) ? "wrote" : "write";
          if (p.online === false) state = "away";
        }
        const lines = s && s.taken ? s.taken[p && p.id] || 0 : 0;
        const total = s && s.def ? s.def.lines.length : 0;
        m.set(p ? { name: p.name, state, lines, total, me: p.id === mine } : null);
        m.use.label = p && p.id === mine ? `Mic ${i + 1}: you` : p ? `Mic ${i + 1}: ${p.name}` : `Step up to mic ${i + 1}`;
      });
      // the engine only writes the E prompt when you walk up to something: keep it right while you stand there
      const pl = engine()?.player, lab = document.getElementById("useLabel");
      if (pl && lab) for (const m of mics) if (Math.hypot(m.use.x - pl.x, m.use.z - pl.z) < m.use.r && lab.textContent !== m.use.label && /^(Mic|Step up to mic) /.test(lab.textContent)) lab.textContent = m.use.label;
      board.redraw();
      hud.render();
    }

    // ---- The Dub Off page in a frame --------------------------------------------------------------------------------------
    function frameStyle(full) {
      const f = N.frame;
      if (!f) return;
      if (full) Object.assign(f.style, { left: "0", top: "0", width: "100vw", height: "100dvh", opacity: "1", pointerEvents: "auto", zIndex: "80" });
      else Object.assign(f.style, { left: "0", top: "0", width: "100vw", height: "100dvh", opacity: "0", pointerEvents: "none", zIndex: "-1" });
    }
    function openFrame() {
      if (N.frame || !N.code) return;
      const f = document.createElement("iframe");
      f.className = "db-frame";
      f.title = "ACE Dub Off";
      f.setAttribute("allow", "autoplay; microphone; clipboard-write");
      f.tabIndex = -1;
      f.src = `../party/dub/?room=${encodeURIComponent(N.code)}&embed=1`;
      N.frame = f; N.ready = false;
      frameStyle(false);
      f.addEventListener("load", () => {
        try {
          f.contentWindow.addEventListener("keydown", e => {
            if (e.key !== "Escape" || !N.full) return;
            const modal = f.contentDocument.getElementById("modal");
            if (modal && !modal.hidden) return;                  // the page's own window closes first
            e.preventDefault();
            closeFull();
          });
        } catch { /* not ours */ }
      });
      document.body.appendChild(f);
    }
    function frameBits() {
      const f = N.frame;
      try {
        const w = f && f.contentWindow, d = f && f.contentDocument;
        if (!w || !d) return null;
        return { w, d, canvas: d.getElementById("screen"), yt: d.getElementById("ytHost"), E: w.DubEngine };
      } catch { return null; }
    }
    function openFull(auto = false) {
      if (!N.code) { kit.toast("Nothing's on in the booth. Step up to a mic to start a Dub Off."); return; }
      if (!N.frame) openFrame();
      N.full = true; N.auto = auto;
      frameStyle(true);
      document.body.classList.add("db-playing");
      engine()?.pause(true);
      backBtn.hidden = false;
      setVolume();
      hush();
      requestAnimationFrame(() => { try { N.frame.focus(); N.frame.contentWindow.focus(); } catch { /* gone */ } });
      hud.render();
    }
    function closeFull() {
      if (!N.full) return;
      N.full = false; N.auto = false;
      frameStyle(false);
      document.body.classList.remove("db-playing");
      engine()?.pause(false);
      backBtn.hidden = true;
      hush();
      try { N.frame && N.frame.blur(); } catch { /* gone */ }
      window.focus();
      hud.render();
    }
    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "db-back";
    backBtn.innerHTML = "✕ Back to the booth <kbd>Esc</kbd>";
    backBtn.hidden = true;
    backBtn.addEventListener("click", () => closeFull());

    // Sound: the page's own volume, by how far you are from the booth (full volume with the page open).
    function setVolume() {
      const b = frameBits();
      if (!b || !b.E) return;
      let vol = 1;
      if (!N.full) {
        const p = engine()?.player;
        const d = p ? Math.hypot(p.x, (p.z - GZ) * 0.8) : 0;
        vol = Math.max(0.35, Math.min(1, 1.15 - d / 22));
      }
      try { const m = b.E.master; if (m && Math.abs(m.gain.value - vol) > 0.01) m.gain.setTargetAtTime(vol, m.context.currentTime, 0.2); } catch { /* not yet */ }
    }
    function soundOff() {
      const b = frameBits();
      try { return !!(b && b.E && b.E.audio().state !== "running"); } catch { return false; }
    }
    function soundOn() {
      const b = frameBits();
      try { b.E.audio().resume().then(() => hud.render()); } catch { /* not yet */ }
      try { const u = b.d.getElementById("unmute"); if (u && !u.hidden) u.click(); } catch { /* gone */ }
      setTimeout(() => hud.render(), 400);
    }
    // VU meters on the desk listen to the page's sound
    function analyser() {
      if (N.an) return N.an;
      const b = frameBits();
      try {
        if (!b || !b.E) return null;
        const m = b.E.master;
        const an = m.context.createAnalyser();
        an.fftSize = 512;
        m.connect(an);
        N.an = an; N.anData = new Float32Array(an.fftSize);
      } catch { return null; }
      return N.an;
    }

    // ---- Drawing ---------------------------------------------------------------------------------------------------------
    const tmpC = document.createElement("canvas");
    tmpC.width = tmpC.height = 4;
    const tmpG = tmpC.getContext("2d", { willReadFrequently: true });
    let colourAt = 0;
    function drawScreen(g, w, h, t) {
      g.fillStyle = "#05060c"; g.fillRect(0, 0, w, h);
      const b = N.code && !N.tainted ? frameBits() : null;
      const s = N.v;
      const ytOn = b && b.yt && !b.yt.hidden;
      if (b && b.canvas && !ytOn && s) {
        try {
          g.drawImage(b.canvas, 0, 0, w, h);
          const now = performance.now();
          if (now - colourAt > 600) {                       // a light the colour of the scene, and a check the picture can be used
            colourAt = now;
            tmpG.drawImage(b.canvas, 0, 0, 4, 4);
            const px = tmpG.getImageData(0, 0, 4, 4).data;
            let r = 0, gg = 0, bb = 0;
            for (let i = 0; i < px.length; i += 4) { r += px[i]; gg += px[i + 1]; bb += px[i + 2]; }
            glowTarget.setRGB(r / 16 / 255, gg / 16 / 255, bb / 16 / 255);
          }
        } catch (e) {
          if (e && e.name === "SecurityError") { N.tainted = true; return drawScreen(g, w, h, t); }
        }
        overlay(g, w, h, s);
        return;
      }
      idleCard(g, w, h, t, ytOn);
    }
    function idleCard(g, w, h, t, yt) {
      // a flat, dark warm card (no bright radial glow): the room's walnut with a thin brass line round it
      g.fillStyle = "#120c09"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "rgba(200,155,60,.35)"; g.lineWidth = w * 0.004; g.strokeRect(w * 0.03, h * 0.05, w * 0.94, h * 0.9);
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = RED; g.font = `700 ${w * 0.024}px Rajdhani, sans-serif`;
      g.fillText("● ACE", w / 2, h * 0.3);
      g.fillStyle = "#fff"; g.font = `700 ${w * 0.09}px Rajdhani, sans-serif`;
      g.fillText("DUB OFF", w / 2, h * 0.42);
      g.fillStyle = "#e0c9a6"; g.font = `600 ${w * 0.03}px Rajdhani, sans-serif`;
      const msg = N.err ? N.err
        : yt ? "This round is a YouTube clip. Press G to watch it full screen."
        : N.tainted ? "This clip can't be shown on the booth's screen. Press G to watch it."
        : N.code ? (N.v ? "Getting the scene ready…" : "Joining the Dub Off…")
        : EXPORT ? "Everyone dubs the same scene. The crowd picks the best one."
        : "Step up to a mic to start a Dub Off.";
      wrap(g, msg, w / 2, h * 0.6, w * 0.8, w * 0.04);
      // a slow wave under it (moves smoothly, never flashes)
      g.strokeStyle = "rgba(255,59,79,.5)"; g.lineWidth = w * 0.004;
      g.beginPath();
      for (let x = 0; x <= w * 0.5; x += 6) {
        const y = h * 0.78 + Math.sin(x / 26 + t * 1.4) * Math.sin(x / 90 + t * 0.4) * h * 0.035;
        x ? g.lineTo(w * 0.25 + x, y) : g.moveTo(w * 0.25 + x, y);
      }
      g.stroke();
    }
    // A bar along the bottom of the booth's screen saying what's happening (the page's own words are HTML, not canvas)
    function overlay(g, w, h, s) {
      if (!s.started) return;
      let text = "";
      if (s.over) text = s.result || "That's a wrap!";
      else if (s.phase === "intro") text = `Round ${s.round} of ${s.rounds}: ${s.def ? s.def.title : ""}`;
      else if (s.phase === "write") text = `Writing gag dubs · ${clock(s)} left · ${(s.wrote || []).length} of ${(s.cast || []).length} written`;
      else if (s.phase === "record") text = `Recording · ${clock(s)} left · ${(s.done || []).length} of ${(s.cast || []).length} done`;
      else if (s.phase === "show") text = premiere(s);
      else if (s.phase === "vote") text = `Vote for your favourite dub · ${s.voted || 0} of ${s.voters || 0} voted`;
      else if (s.phase === "results") text = s.last && s.last[0] ? `${s.last[0].name} wins the round with ${s.last[0].pts} points` : "Results";
      if (!text) return;
      // along the top, so the scene's own subtitles at the bottom stay clear
      const bh = h * 0.085;
      g.fillStyle = "rgba(5,4,12,.8)"; g.fillRect(0, 0, w, bh);
      g.fillStyle = RED; g.fillRect(0, 0, w * 0.008, bh);
      g.fillStyle = "#fff"; g.textAlign = "left"; g.textBaseline = "middle";
      fit(g, text, w * 0.03, bh / 2, w * 0.94, bh * 0.55);
    }
    // Which dub of the premiere is playing: every browser plays dub k at show.start + k * show.each (server time).
    function premiere(s) {
      const sh = s.show;
      if (!sh || !sh.count) return "Premiere";
      const at = Date.now() + (N.clockOff || 0) - sh.start;
      if (at < 0) return `Premiere in ${Math.ceil(-at / 1000)} · ${sh.count} dub${sh.count > 1 ? "s" : ""} of ${s.def ? s.def.title : "this scene"}`;
      const k = Math.min(sh.count, Math.floor(at / (sh.each * 1000)) + 1);
      return `Premiere · dub ${k} of ${sh.count}`;
    }
    function clock(s) {
      const left = Math.max(0, (s.until - (Date.now() + (N.clockOff || 0))) / 1000);
      const sec = Math.ceil(left);
      return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    }
    function drawBoard(g, w, h, t) {
      // matte warm board (Dec 29): flat dark walnut with a thin brass edge, like the room's wood and fittings
      g.fillStyle = "#150e0b"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "rgba(200,155,60,.4)"; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
      const s = N.v;
      // left: the logo and what's on
      const L = h * 1.55;
      g.fillStyle = "#2a1c16"; g.fillRect(12, 12, L, h - 24);
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = RED; g.font = `700 ${h * 0.14}px Rajdhani, sans-serif`;
      g.fillText("● ACE", 12 + L / 2, h * 0.24);
      g.fillStyle = "#fff"; g.font = `700 ${h * 0.3}px Rajdhani, sans-serif`;
      g.fillText("DUB OFF", 12 + L / 2, h * 0.47);
      g.fillStyle = GOLD; g.font = `700 ${h * 0.15}px Rajdhani, sans-serif`;
      const ph = !N.code ? "BOOTH FREE" : !s ? "JOINING" : s.over ? "FINAL CUT" : !s.started ? "LOBBY" : (PHASE[s.phase] || "").toUpperCase();
      g.fillText(ph, 12 + L / 2, h * 0.73);
      const x0 = 12 + L + h * 0.18;
      g.textAlign = "left";
      if (!N.code || !s) {
        g.fillStyle = "#f3e6d4"; g.font = `700 ${h * 0.2}px Rajdhani, sans-serif`;
        g.fillText(N.code ? "Joining the Dub Off…" : EXPORT ? "The Dub Off Booth" : "Nobody's dubbing yet", x0, h * 0.38);
        g.fillStyle = "#c9b49a"; g.font = `600 ${h * 0.13}px Rajdhani, sans-serif`;
        fit(g, EXPORT ? "Six mics, one scene, and the crowd watching the premiere from out here."
          : "Step up to a mic in the booth to start one. The crowd watches from out here.", x0, h * 0.64, w - x0 - 30, h * 0.13);
        return;
      }
      // the clock on the right
      const R0 = w - h * 1.25;
      if (s.started && !s.over && (WORK.includes(s.phase) || s.phase === "vote")) {
        g.textAlign = "center";
        g.fillStyle = "#2a1c16"; g.fillRect(R0, 12, w - R0 - 12, h - 24);
        g.fillStyle = "#c9b49a"; g.font = `700 ${h * 0.12}px Rajdhani, sans-serif`;
        g.fillText(s.phase === "vote" ? "VOTING" : s.phase === "write" ? "WRITING" : "TIME LEFT", R0 + (w - R0 - 12) / 2, h * 0.27);
        g.fillStyle = "#fff"; g.font = `700 ${h * 0.34}px Rajdhani, sans-serif`;
        g.fillText(clock(s), R0 + (w - R0 - 12) / 2, h * 0.6);
      }
      const right = (s.started && !s.over && (WORK.includes(s.phase) || s.phase === "vote")) ? R0 - h * 0.15 : w - 24;
      g.textAlign = "left";
      // the headline
      g.fillStyle = "#fff"; g.font = `700 ${h * 0.19}px Rajdhani, sans-serif`;
      let head = "";
      if (!s.started) head = `Lobby · ${players().length} at the mics`;
      else if (s.over) head = s.result || "That's a wrap!";
      else if (s.phase === "show") head = premiere(s);
      else head = `Round ${s.round} of ${s.rounds}${s.def ? ": " + s.def.title : ""}`;
      fit(g, head, x0, h * 0.25, right - x0, h * 0.19);
      // chips: one per dubber
      const list = players();
      const chipY = h * 0.47, chipH = h * 0.36;
      if (!list.length) {
        g.fillStyle = "#c9b49a"; g.font = `600 ${h * 0.13}px Rajdhani, sans-serif`;
        g.fillText("Step up to a mic in the booth to play.", x0, chipY + chipH / 2);
        return;
      }
      // at most 8 chips (they'd be too small to read past that); the rest are counted in a last "+N" chip
      const MAXC = 8, more = Math.max(0, list.length - MAXC), shown = more ? list.slice(0, MAXC - 1) : list;
      const n = shown.length + (more ? 1 : 0), gap = h * 0.06;
      const cw = Math.min(h * 1.5, (right - x0 - gap * (n - 1)) / n);
      // in a game the chips go in score order, so the board doubles as the leaderboard
      if (s.started && s.scores) shown.sort((a, b) => (s.scores[b.id] || 0) - (s.scores[a.id] || 0));
      shown.forEach((p, i) => {
        const x = x0 + i * (cw + gap);
        let st = "", col = "#4a3328", sub = "";
        const pts = s.scores ? s.scores[p.id] || 0 : 0;
        const inCast = (s.cast || []).includes(p.id);
        if (s.started && !s.over && s.phase === "write" && inCast) {
          const wrote = (s.wrote || []).includes(p.id);
          col = wrote ? "#1f6b35" : "#7a5418";
          st = wrote ? "SCRIPT ✓" : "✎ WRITING";
          sub = `${pts} pts`;
        } else if (s.started && !s.over && s.phase === "record" && inCast) {
          const done = (s.done || []).includes(p.id);
          col = done ? "#1f6b35" : "#8a1726";
          st = done ? "DONE" : "● REC";
          sub = `${(s.taken || {})[p.id] || 0}/${s.def ? s.def.lines.length : 0} lines`;
        } else if (s.started) { sub = `${pts} pts`; st = ""; }
        else sub = p.id === s.host ? "leader" : "ready";
        if (p.online === false) { col = "#2a2220"; sub = "away"; }
        g.fillStyle = col;
        g.beginPath(); g.roundRect(x, chipY, cw, chipH, chipH * 0.18); g.fill();
        g.fillStyle = "#fff"; g.font = `700 ${chipH * 0.36}px Rajdhani, sans-serif`;
        fit(g, p.name, x + chipH * 0.15, chipY + chipH * 0.33, cw - chipH * 0.3, chipH * 0.36);
        g.fillStyle = "rgba(255,255,255,.75)"; g.font = `600 ${chipH * 0.28}px Rajdhani, sans-serif`;
        g.fillText(st ? `${st} · ${sub}` : sub, x + chipH * 0.15, chipY + chipH * 0.72);
      });
      if (more) {
        const x = x0 + shown.length * (cw + gap);
        g.fillStyle = "#2a1c16";
        g.beginPath(); g.roundRect(x, chipY, cw, chipH, chipH * 0.18); g.fill();
        g.fillStyle = "#f3e6d4"; g.textAlign = "center"; g.font = `700 ${chipH * 0.42}px Rajdhani, sans-serif`;
        g.fillText(`+${more}`, x + cw / 2, chipY + chipH / 2);
        g.textAlign = "left";
      }
    }
    // the producer's monitor: the round, the clock and who's done
    function drawMonitor(g, w, h) {
      g.fillStyle = "#120c09"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#2a1c16"; g.fillRect(0, 0, w, h * 0.2);
      g.textBaseline = "middle"; g.textAlign = "left";
      g.fillStyle = RED; g.font = `700 ${h * 0.12}px Rajdhani, sans-serif`;
      g.fillText(airOn ? "● ON AIR" : "○ OFF AIR", w * 0.05, h * 0.1);
      g.textAlign = "right"; g.fillStyle = "#e0c9a6";
      g.fillText("BOOTH CONTROL", w * 0.95, h * 0.1);
      const s = N.v;
      g.textAlign = "left"; g.fillStyle = "#fff"; g.font = `700 ${h * 0.16}px Rajdhani, sans-serif`;
      if (!N.code || !s) { g.fillText(N.code ? "Joining…" : "Booth free", w * 0.05, h * 0.36); g.fillStyle = "#c9b49a"; g.font = `600 ${h * 0.1}px Rajdhani, sans-serif`; g.fillText("E here to start a Dub Off", w * 0.05, h * 0.55); return; }
      const head = s.over ? "Final cut" : !s.started ? "Lobby" : `Round ${s.round}/${s.rounds} · ${PHASE[s.phase] || ""}`;
      fit(g, head, w * 0.05, h * 0.36, w * 0.68, h * 0.16);
      if (s.started && !s.over && (s.phase === "record" || s.phase === "vote")) { g.textAlign = "right"; g.fillStyle = GOLD; g.fillText(clock(s), w * 0.95, h * 0.36); g.textAlign = "left"; }
      players().slice(0, 6).forEach((p, i) => {
        const y = h * 0.52 + (i % 3) * h * 0.15, x = w * (i < 3 ? 0.05 : 0.52);
        const rec = s.started && !s.over && s.phase === "record" && (s.cast || []).includes(p.id);
        const done = rec && (s.done || []).includes(p.id);
        g.fillStyle = done ? GREEN : rec ? RED : "#c89b3c";
        g.beginPath(); g.arc(x + h * 0.04, y, h * 0.035, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#f3e6d4"; g.font = `600 ${h * 0.1}px Rajdhani, sans-serif`;
        fit(g, p.name, x + h * 0.1, y, w * 0.38, h * 0.1);
      });
    }
    function drawMeters(g, w, h) {
      g.fillStyle = "#100b09"; g.fillRect(0, 0, w, h);
      const lv = N.levels;
      for (let k = 0; k < 2; k++) {
        const x = 18 + k * (w / 2), bw = w / 2 - 36, y = h * 0.28, bh = h * 0.4;
        g.fillStyle = "#1c1410"; g.fillRect(x, y, bw, bh);
        const segs = 18, sw = bw / segs;
        const on = Math.round(lv[k] * segs);
        for (let i = 0; i < segs; i++) {
          g.fillStyle = i >= on ? "#2a201a" : i > segs * 0.85 ? RED : i > segs * 0.65 ? GOLD : GREEN;
          g.fillRect(x + i * sw + 2, y + 3, sw - 4, bh - 6);
        }
        g.fillStyle = "#c9b49a"; g.font = `700 ${h * 0.17}px Rajdhani, sans-serif`; g.textAlign = "left"; g.textBaseline = "alphabetic";
        g.fillText(k ? "R" : "L", x, h * 0.2);
      }
      g.fillStyle = "#9a8670"; g.font = `600 ${h * 0.15}px Rajdhani, sans-serif`; g.textAlign = "center";
      g.fillText(N.code ? "BOOTH MIX" : "NO SIGNAL", w / 2, h * 0.92);
    }

    // ---- Producer desk -------------------------------------------------------------------------------------------------
    function openDesk() {
      if (!N.code) {
        const p = kit.panel({ title: "Producer desk", html: `<div class="db-desk"><p>The booth is free. Start a Dub Off: everyone steps up to a mic inside the booth, dubs the same scene, then the whole room watches the premiere and votes.</p>
          <button class="btn primary db-start" type="button">Start a Dub Off</button></div>` });
        p.el.querySelector(".db-start").addEventListener("click", async () => { p.close(); const c = await startDub(); if (c) kit.toast("A Dub Off is set up. Step up to a mic in the booth to play, or open it here (G) to change the options.", 6000); });
        return;
      }
      const s = N.v;
      const canEnd = isHost() || (s && s.over) || !(s && (s.players || []).some(q => q.id === (s.host || "") && q.online));
      const p = kit.panel({ title: "Producer desk", html: `<div class="db-desk">
        <p>${isHost() ? "You're the leader: the options, Start, bots and the admin panel are on the Dub Off page." : `${N.by ? `<b></b> set this Dub Off up. ` : ""}Open it to play, vote or watch from your own screen.`}</p>
        <button class="btn primary db-open" type="button">${isHost() ? "Open the leader's controls" : "Open Dub Off"}</button>
        ${canEnd ? `<button class="btn ghost db-end" type="button">${s && s.over ? "Clear the booth" : "End it and free the booth"}</button>` : ""}
      </div>` });
      const b = p.el.querySelector("b");
      if (b) b.textContent = N.by;
      p.el.querySelector(".db-open").addEventListener("click", () => { p.close(); openFull(); });
      const e = p.el.querySelector(".db-end");
      if (e) e.addEventListener("click", () => { p.close(); endDub(); });
    }

    // ---- HUD -----------------------------------------------------------------------------------------------------------
    function makeHud() {
      const el = document.createElement("aside");
      el.className = "db-hud";
      el.hidden = true;
      el.innerHTML = `<div class="db-top"><i class="db-dot"></i><b>Dub Off Booth</b></div><p class="db-sub"></p>
        <div class="db-votes" hidden></div>
        <div class="db-btns">
          <button type="button" class="db-go primary"></button>
          <button type="button" class="db-full">Open Dub Off <kbd>G</kbd></button>
          <button type="button" class="db-sound">🔊 Sound on</button>
          <button type="button" class="db-leave">Leave the mic</button>
        </div>`;
      el.querySelector(".db-full").addEventListener("click", () => openFull());
      el.querySelector(".db-sound").addEventListener("click", () => soundOn());
      el.querySelector(".db-leave").addEventListener("click", () => leaveMic());
      el.querySelector(".db-go").addEventListener("click", () => {
        if (!N.code) { stepUp(freeMic()); return; }
        if (!isSeated()) stepUp(freeMic());
        else { const i = myMic(); if (i >= 0) kit.teleport({ x: MICS[i].x, z: STAND_Z, facing: Math.PI }); else openFull(); }
      });
      el.querySelector(".db-votes").addEventListener("click", e => {
        const b = e.target.closest("button[data-k]");
        if (b && !b.disabled) act("vote", { entry: Number(b.dataset.k) }).then(ok => ok && kit.toast(`You voted for dub ${Number(b.dataset.k) + 1}.`));
      });
      let sig = "";
      return {
        el,
        render() {
          if (!N.inside) { el.hidden = true; return; }
          el.hidden = N.full;
          const s = N.v, seated = isSeated();
          let sub = N.err;
          if (!sub) {
            if (!N.code) sub = "Nobody's dubbing. Step up to a mic in the booth (or use the producer desk) to start a Dub Off.";
            else if (!s) sub = "Joining the Dub Off…";
            else if (s.over) sub = s.result || "That's a wrap!";
            else if (!s.started) sub = seated ? `${myMic() >= 0 ? `You're at mic ${myMic() + 1}.` : "You're in (all six mics are taken, so you dub from the glass)."} Open Dub Off to do a mic check; the leader starts it from there.` : "A Dub Off is getting ready. Step up to a mic to play, or sit and watch.";
            else if (s.phase === "write") sub = s.inCast ? ((s.wrote || []).includes(me().id) ? "Script done. Recording starts when everyone's written (or the clock runs out)." : "Gag dub: open Dub Off and write your own lines.") : "They're writing their own lines. Recording's next.";
            else if (s.phase === "record") sub = s.inCast ? ((s.done || []).includes(me().id) ? "You're done. Watch the others through the glass." : "Your turn: open Dub Off and dub the scene.") : "They're recording. Watch through the glass.";
            else if (s.phase === "show") sub = `${premiere(s).replace(/[.!?]?$/, ".")} The house lights are down: sit back and watch the booth's screen.`;
            else if (s.phase === "vote") sub = s.myVote != null ? `You voted for dub ${s.myVote + 1}.` : "Vote for your favourite dub.";
            else if (s.phase === "results") sub = "Results are in. Open Dub Off for the scores.";
            else sub = `Round ${s.round} of ${s.rounds}.`;
          }
          el.querySelector(".db-sub").textContent = sub;
          el.querySelector(".db-dot").classList.toggle("on", airOn);
          const go = el.querySelector(".db-go");
          const canJoin = !s || !s.started || s.lateJoin;
          // "Go to my mic" only while there's something to do at it (the lobby, writing, recording)
          const atWork = !s || !s.started || WORK.includes(s.phase);
          go.hidden = !!(seated && myMic() < 0) || (!!N.code && !canJoin) || !!(s && s.over) || (seated && !atWork);
          go.textContent = !N.code ? "Start a Dub Off" : seated ? "Go to my mic" : "Step up to a mic";
          el.querySelector(".db-full").hidden = !N.code;
          el.querySelector(".db-sound").hidden = !N.code || !soundOff();
          el.querySelector(".db-leave").hidden = !seated || started();
          // vote buttons
          const vb = el.querySelector(".db-votes");
          const voting = s && s.started && s.phase === "vote" && (s.entries || []).length > 1;
          const vs = voting ? `${s.round}/${s.myVote}/${s.entries.length}` : "";
          if (vs !== sig) {
            sig = vs;
            vb.hidden = !voting;
            vb.innerHTML = voting ? `<small>Vote</small>` + s.entries.map((e, k) => `<button type="button" data-k="${k}" ${e.mine ? "disabled title=\"Yours\"" : ""} class="${s.myVote === k ? "on" : ""}">${k + 1}${e.mine ? " (you)" : ""}</button>`).join("") : "";
          }
        },
      };
    }
    function freeMic() {
      const slots = micSlots();
      const i = slots.findIndex(p => !p);
      return i < 0 ? 0 : i;
    }

    // ---- Keys -----------------------------------------------------------------------------------------------------------
    const onKey = e => {
      const a = document.activeElement;
      if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
      if (N.full || document.querySelector(".panel-wrap") || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() === "g" && N.code) { e.preventDefault(); openFull(); }
    };

    // ---- Coming and going ---------------------------------------------------------------------------------------------------
    kit.onEnter(() => {
      N.inside = true;
      if (!hud.el.isConnected) document.body.appendChild(hud.el);
      if (!backBtn.isConnected) document.body.appendChild(backBtn);
      addEventListener("keydown", onKey);
      // ask who has a Dub Off going (again a moment later: the server may not have us in this room yet)
      kit.net.send("db-ask", {});
      for (const ms of [1200, 3500]) setTimeout(() => { if (N.inside && !N.code) kit.net.send("db-ask", {}); }, ms);
      refresh();
    });
    kit.onLeave(() => {
      // walking out mid-round drops you from the dub (the page closes): say so, your seat waits if you come back
      const s = N.v;
      if (s && s.started && !s.over && s.inCast && WORK.includes(s.phase)) kit.toast("You left the booth mid-round. Come back in to carry on dubbing.", 5000);
      N.inside = false;
      removeEventListener("keydown", onKey);
      clearRoom();
      hush();
      N.dim = 0;
      kit.bakeScale(1);
      hud.el.remove();
      backBtn.remove();
      document.body.classList.remove("db-playing");
    });

    // ---- Every frame ----------------------------------------------------------------------------------------------------
    let scrT = 0, boardT = 0, meterT = 0, volT = 0, hudT = 0, askT = 0, monT = 0;
    const glowTarget = new THREE.Color("#8899ff");
    kit.onFrame((dt, t) => {
      scrT += dt; boardT += dt; meterT += dt; volT += dt; hudT += dt;
      if (!N.full) {
        if (scrT > (mobile || low ? 1 / 10 : 1 / 24)) { scrT = 0; if (kit.inView(screen.mesh, 40)) { screen.t = t; screen.redraw(); } }
        if (boardT > (N.v && N.v.started ? 0.5 : 2)) { boardT = 0; board.redraw(); }
        if (glowL) glowL.color.lerp(glowTarget, Math.min(1, dt * 1.5));
        // meters: the booth's sound, smoothed (rises quick, falls slowly)
        if (meterT > 1 / 15) {
          meterT = 0;
          const an = N.code ? analyser() : null;
          let lvl = 0;
          if (an) { an.getFloatTimeDomainData(N.anData); let sum = 0; for (const x of N.anData) sum += x * x; lvl = Math.min(1, Math.sqrt(sum / N.anData.length) * 4.5); }
          for (let k = 0; k < 2; k++) {
            const target = lvl * (k ? 0.93 + Math.sin(t * 3.1) * 0.05 : 1);
            N.levels[k] = target > N.levels[k] ? N.levels[k] + (target - N.levels[k]) * 0.7 : N.levels[k] * 0.86;
          }
          desk.meters.redraw();
          if ((monT += 1 / 15) > 0.5) { monT = 0; desk.monitor.redraw(); }
        }
      }
      if (volT > 0.3) { volT = 0; setVolume(); }
      // House lights: they fade down slowly for the premiere so the booth's screen is the brightest thing in the room,
      // and back up for the vote. A slow, steady fade (about 2.5 s), never a flash.
      const s = N.v, dimTo = s && s.started && !s.over && s.phase === "show" ? 1 : 0;
      if (N.dim !== dimTo) {
        N.dim = dimTo > N.dim ? Math.min(dimTo, N.dim + dt * 0.4) : Math.max(dimTo, N.dim - dt * 0.4);
        kit.bakeScale(1 - N.dim * 0.55);
        if (hemi) hemi.intensity = hemiK * (1 - N.dim * 0.45);
      }
      if (hudT > 1) { hudT = 0; hud.render(); }
      askT += dt;
      if (askT > 10) { askT = 0; if (!N.code && !starting) kit.net.send("db-ask", {}); }   // in case an answer went missing
      mics.forEach(m => m.tick(dt, t));
    });
  },
};

// ---- Helpers ------------------------------------------------------------------------------------------------------------
// Pendant lamps: a cord from the ceiling and a rounded shade with a warm glowing bulb under it. The light itself is a
// baked kit.lamp at the same spot (set up at the top of build()).
// An instanced mesh whose geometry the map export reads as what it was made from (rb() boxes, not the 1 m box inside).
function instanced(THREE, geo, mat, n) {
  const im = new THREE.InstancedMesh(geo, mat, n);
  if (geo.userData.aceSrc) im.userData.aceSrc = geo.userData.aceSrc;
  return im;
}
// Keep something out of the light bake (it moves or changes colour). kit.live(o) does the same, but kit.live is also
// the games-server helper (AceLive), so set the flag directly.
function noBake(o) { o.userData.live = true; return o; }
// Merge a group's still child meshes into one mesh per material (leaves out `keep` and instanced meshes).
function mergeGroup(kit, g, keep = []) {
  const { THREE } = kit;
  const bins = new Map();
  for (const o of [...g.children]) {
    if (!o.isMesh || o.isInstancedMesh || keep.includes(o) || o.userData.live || o.material.transparent || !o.material.visible) continue;
    o.updateMatrix();
    if (!bins.has(o.material)) bins.set(o.material, []);
    bins.get(o.material).push([o.geometry, o.matrix.clone()]);
    g.remove(o);
  }
  for (const [mat, parts] of bins) {
    const m = new THREE.Mesh(kit.pk.merge(parts), mat);
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
  }
}
function pendants(kit, spots, y, size) {
  for (const [x, z] of spots) kit.model({ x, z, y: y - 0.06, parts: [
    { shape: "cyl", r: 0.012, h: H - y, sides: 6, y: 0.2, color: "#1e1612" },
    { shape: "lathe", sides: 24, color: "#2e3a34", points: [[size, 0], [size * 0.96, 0.05], [size * 0.55, size * 0.55], [size * 0.18, size * 0.62], [0.02, size * 0.64]] },
    { shape: "ball", r: size * 0.26, y: size * 0.12, color: "#ffe2bc", glow: 0.9 },
  ] });
}
// The green room corner: a chunky sofa, a coffee table with a little plant, a floor lamp, plants and a record shelf.
function greenRoom(kit) {
  const frame = "#5a3a26", cushion = "#c0783e", wood = "#7a5236", pot = "#b8643a", leaf = "#5e8c42", leaf2 = "#4f7a3a";
  // sofa against the right wall, facing into the room (-x)
  kit.model({ x: 11.2, z: 4.2, ry: -Math.PI / 2, parts: [
    { w: 3.0, h: 0.3, d: 0.95, r: 0.05, y: 0.08, color: frame },
    ...[-1.35, 1.35].flatMap(x => [-0.38, 0.38].map(z => ({ shape: "cyl", r: 0.045, h: 0.08, sides: 10, x, z, color: "#2e221c" }))),
    ...[-0.93, 0, 0.93].map(x => ({ w: 0.9, h: 0.18, d: 0.74, r: 0.07, x, y: 0.38, z: 0.08, color: cushion })),
    { w: 2.6, h: 0.52, d: 0.26, r: 0.08, y: 0.38, z: -0.34, color: cushion },
    ...[-1.39, 1.39].map(x => ({ w: 0.24, h: 0.6, d: 0.95, r: 0.08, x, y: 0.08, color: frame })),
  ] });
  kit.block({ x: 11.2, z: 4.2, w: 1.0, d: 3.1, h: 0.9 });
  // coffee table and a small plant on it
  kit.model({ x: 9.6, z: 4.2, parts: [
    { w: 0.95, h: 0.07, d: 1.6, r: 0.03, y: 0.38, color: wood },
    { w: 0.8, h: 0.04, d: 1.4, r: 0.015, y: 0.14, color: "#5a3a26" },
    ...[-0.4, 0.4].flatMap(x => [-0.7, 0.7].map(z => ({ w: 0.07, h: 0.38, d: 0.07, r: 0.02, x, z, color: "#5a3a26" }))),
    { shape: "lathe", sides: 16, x: 0, z: -0.45, y: 0.45, color: pot, points: [[0.07, 0], [0.09, 0.13], [0.1, 0.14], [0.001, 0.14]] },
    { shape: "ball", r: 0.11, x: 0, z: -0.45, y: 0.66, color: leaf },
  ] });
  kit.block({ x: 9.6, z: 4.2, w: 1.0, d: 1.6, h: 0.5 });
  // big potted plants: a round pot and three chunky leaf balls
  for (const [x, z] of [[11.2, 1.3], [-11.2, 9.5]]) {
    kit.model({ x, z, parts: [
      { shape: "lathe", sides: 20, color: pot, points: [[0.22, 0], [0.3, 0.5], [0.33, 0.52], [0.33, 0.58], [0.001, 0.58]] },
      { shape: "cyl", r: 0.03, h: 0.5, sides: 8, y: 0.55, color: "#5a3a26" },
      { shape: "ball", r: 0.36, y: 1.05, color: leaf },
      { shape: "ball", r: 0.26, x: 0.2, y: 1.3, z: 0.1, color: leaf2 },
      { shape: "ball", r: 0.24, x: -0.18, y: 1.32, z: -0.1, color: leaf2 },
    ] });
    kit.block({ x, z, w: 0.7, d: 0.7, h: 1.4 });
  }
  // floor lamp by the sofa (its light is a baked kit.lamp at the shade)
  kit.model({ x: 11.3, z: 7.1, parts: [
    { shape: "cyl", r: 0.22, rTop: 0.18, h: 0.05, sides: 20, color: "#2e221c" },
    { shape: "cyl", r: 0.025, h: 1.55, sides: 8, y: 0.05, color: "#c89b3c", matOpts: { metalness: 0.4, roughness: 0.5 } },
    { shape: "cyl", r: 0.3, rTop: 0.22, h: 0.36, sides: 24, y: 1.55, color: "#efd9b4", glow: 0.75 },
  ] });
  kit.block({ x: 11.3, z: 7.1, w: 0.6, d: 0.6, h: 2 });
  // a record shelf on the left wall: three shelves of coloured sleeves
  const sleeveCols = ["#c0392b", "#e0b04a", "#2f6b8a", "#efe3c8", "#3a6b3a", "#7a2e24"];
  const sl = [];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 9; i++) sl.push({ w: 0.24, h: 0.3, d: 0.16, r: 0.01, x: 0.04, y: 0.36 + k * 0.62, z: -0.84 + i * 0.19 + (k % 2) * 0.04, color: sleeveCols[(i * 5 + k * 2) % 6] });
  kit.model({ x: -11.45, z: 4.2, parts: [
    { w: 0.06, h: 2.2, d: 2.0, x: -0.2, r: 0.02, color: "#5a3a26" },
    ...[-1, 1].map(s => ({ w: 0.42, h: 2.2, d: 0.08, r: 0.02, z: s * 0.96, color: wood })),
    ...[0, 0.32, 0.94, 1.56, 2.14].map(y => ({ w: 0.42, h: 0.06, d: 2.0, r: 0.02, y, color: wood })),
    ...sl,
  ] });
  kit.block({ x: -11.45, z: 4.2, w: 0.5, d: 2.0, h: 2.2 });
}
// A rounded box geometry (for instanced and grouped parts) that the map export still reads as a plain box.
function rb(kit, w, h, d, r, seg = 2) {
  const g = kit.pk.rbox(w, h, d, r, seg, 2);
  g.userData.aceSrc = { type: "BoxGeometry", params: { width: w, height: h, depth: d } };
  return g;
}
function waitFor(test, ms) {
  return new Promise(resolve => {
    const t0 = performance.now();
    const go = () => (test() || performance.now() - t0 > ms ? resolve(test()) : setTimeout(go, 100));
    go();
  });
}
function wrap(g, text, x, y, maxW, lh) {
  const words = String(text).split(" ");
  const lines = [];
  let line = "";
  for (const wd of words) {
    const tryL = line ? line + " " + wd : wd;
    if (g.measureText(tryL).width > maxW && line) { lines.push(line); line = wd; } else line = tryL;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => g.fillText(l, x, y + (i - (lines.length - 1) / 2) * lh));
}
// Text that shrinks to fit a width.
function fit(g, text, x, y, maxW, px) {
  let size = px;
  const fam = g.font.replace(/^.*?(\d+(\.\d+)?)px/, "");
  const weight = /^(\d{3})/.exec(g.font) ? /^(\d{3})/.exec(g.font)[1] : "700";
  g.font = `${weight} ${size}px${fam}`;
  while (g.measureText(text).width > maxW && size > px * 0.5) { size *= 0.92; g.font = `${weight} ${size}px${fam}`; }
  let t = String(text);
  if (g.measureText(t).width > maxW) { while (t.length > 1 && g.measureText(t + "…").width > maxW) t = t.slice(0, -1); t += "…"; }
  g.fillText(t, x, y);
}

// A boom mic stand: round base, pole, an arm out to the mic, a pop filter, headphones on a hook, and a name plate hung
// above it (facing out through the glass) with a tally lamp: steady red while its dubber records, green once done.
// ---- Dec 9 set dressing -----------------------------------------------------------------------------------------------
// A counter along the south wall with three stools, headphones on stands, a record player and a shelf of records.
function listeningBar(kit, x, z) {
  const { THREE } = kit;
  const wood = "#8a5a36", dark = "#3a2a22", top = "#5a3a26", brass = "#c89b3c", metal = { metalness: 0.4, roughness: 0.5 };
  // the counter: a panelled front, a rounded top, a brass foot rail; the record player and three headphone stands on it
  const phones = [-0.4, 0.4, 1.2];
  kit.model({ x, z, parts: [
    { w: 4.2, h: 1.0, d: 0.6, r: 0.05, color: wood },
    ...[-1.4, 0, 1.4].map(dx => ({ w: 1.2, h: 0.7, d: 0.04, r: 0.015, x: dx, y: 0.15, z: -0.31, color: top })),
    { w: 4.4, h: 0.08, d: 0.78, r: 0.035, y: 1.0, z: -0.05, color: top },
    { shape: "cyl", r: 0.025, h: 4.1, sides: 10, y: 0.18, z: -0.42, rz: Math.PI / 2, color: brass, matOpts: metal },
    // record player
    { w: 0.56, h: 0.1, d: 0.44, r: 0.03, x: -1.5, y: 1.08, color: "#6a3e26" },
    { shape: "cyl", r: 0.16, h: 0.016, sides: 28, x: -1.55, y: 1.18, color: "#151215" },
    { shape: "cyl", r: 0.05, h: 0.006, sides: 18, x: -1.55, y: 1.196, color: "#ff3b4f" },
    { w: 0.03, h: 0.03, d: 0.22, r: 0.01, x: -1.33, y: 1.19, z: 0.02, ry: 0.3, color: "#c8c2b8" },
    // headphone stands: a base, a post and the headphones resting on top
    ...phones.flatMap(dx => [
      { shape: "cyl", r: 0.07, h: 0.025, sides: 16, x: dx, y: 1.08, z: -0.05, color: dark },
      { shape: "cyl", r: 0.016, h: 0.33, sides: 8, x: dx, y: 1.1, z: -0.05, color: dark },
      { shape: "cyl", r: 0.065, h: 0.05, sides: 18, x: dx - 0.085, y: 1.25, z: -0.05, rz: Math.PI / 2, color: "#a8402e" },
      { shape: "cyl", r: 0.065, h: 0.05, sides: 18, x: dx + 0.085, y: 1.25, z: -0.05, rz: Math.PI / 2, color: "#a8402e" },
      { w: 0.03, h: 0.13, d: 0.04, r: 0.012, x: dx - 0.1, y: 1.31, z: -0.05, color: "#2b2b33" },
      { w: 0.03, h: 0.13, d: 0.04, r: 0.012, x: dx + 0.1, y: 1.31, z: -0.05, color: "#2b2b33" },
      { w: 0.23, h: 0.04, d: 0.05, r: 0.018, x: dx, y: 1.42, z: -0.05, color: "#2b2b33" },
    ]),
  ] });
  kit.block({ x, z, w: 4.2, d: 0.7, h: 1.08 });
  // a shelf of records on the wall above, with a little brass picture light over it (a baked kit.lamp at the top)
  const sleeves = [], cols = ["#c0392b", "#e0b04a", "#2f6b8a", "#efe3c8", "#3a6b3a", "#7a2e24"].map(c => new THREE.Color(c));
  for (let i = 0; i < 40; i++) sleeves.push(i);
  kit.model({ x, z: SOUTH - 0.14, parts: [
    { w: 3.7, h: 0.05, d: 0.3, r: 0.02, y: 1.88, color: top },
    ...[-1.7, 1.7].map(dx => ({ w: 0.06, h: 0.18, d: 0.26, r: 0.015, x: dx, y: 1.72, color: top })),
    { w: 0.6, h: 0.05, d: 0.18, r: 0.02, y: 2.6, z: -0.12, color: brass, matOpts: metal },
    { w: 0.5, h: 0.02, d: 0.1, r: 0.008, y: 2.585, z: -0.15, color: "#ffe2bc", glow: 0.8 },
  ] });
  const im = instanced(THREE, rb(kit, 0.032, 0.31, 0.26, 0.008, 1), kit.mat("#ffffff", { flat: false, roughness: 0.8 }), sleeves.length), o = new THREE.Object3D();
  sleeves.forEach(i => { o.position.set(x - 1.7 + i * 0.085, 2.09, SOUTH - 0.15); o.rotation.z = (i % 7 === 3) ? 0.25 : 0; o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, cols[(i * 5) % cols.length]); });
  im.computeBoundingSphere();
  kit.add(im);
  // stools facing the counter
  for (const dx of [-1.1, 0, 1.1]) {
    kit.model({ x: x + dx, z: z - 0.95, parts: [
      { shape: "cyl", r: 0.22, rTop: 0.18, h: 0.04, sides: 20, color: "#2e221c" },
      { shape: "cyl", r: 0.035, h: 0.66, sides: 10, y: 0.04, color: "#3a3a42", matOpts: metal },
      { shape: "cyl", r: 0.16, h: 0.025, sides: 18, y: 0.3, color: brass, matOpts: metal },
      { shape: "cyl", r: 0.21, rTop: 0.2, h: 0.09, sides: 22, y: 0.69, color: "#a8402e" },
    ] });
    kit.seat({ x: x + dx, z: z - 0.95, h: 0.78, facing: 0, label: "Sit at the listening bar" });
  }
  if (!EXPORT) kit.use({ x: x + 0.4, z: z - 1.7, r: 1.0, label: "Put on headphones", onUse: () => { kit.emote("dance"); kit.toast("🎧 Warming up your ears for the premiere."); } });
}
// Three framed gold records on the wall, for the clan's best dubs.
function goldRecords(kit, x, z) {
  const labels = ["BEST DUB", "MOST LAUGHS", "CROWD FAVOURITE"];
  labels.forEach((t, i) => {
    const fx = x - 1.6 + i * 1.6;
    kit.rbox({ x: fx, z: z - 0.03, y: 1.7, w: 1.24, d: 0.08, h: 1.54, r: 0.03, color: "#3a2a22", shadow: false });
    kit.canvas({ w: 1.06, h: 1.36, x: fx, y: 2.45, z: z - 0.06, ry: Math.PI, px: 280, lit: true, draw(c, w, h) {
      c.fillStyle = "#2a1c14"; c.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h * 0.42, r = w * 0.38;
      const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 4, cx, cy, r);
      g.addColorStop(0, "#f6e0a0"); g.addColorStop(0.6, "#c89b3c"); g.addColorStop(1, "#8a6420");
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill();
      c.strokeStyle = "rgba(90,60,20,.35)"; c.lineWidth = 1;
      for (let k = 0.45; k < 1; k += 0.06) { c.beginPath(); c.arc(cx, cy, r * k, 0, 7); c.stroke(); }
      c.fillStyle = "#ff3b4f"; c.beginPath(); c.arc(cx, cy, r * 0.3, 0, 7); c.fill();
      c.fillStyle = "#1e1410"; c.beginPath(); c.arc(cx, cy, 5, 0, 7); c.fill();
      c.fillStyle = "#f3d9a4"; c.font = "700 26px Rajdhani, sans-serif"; c.textAlign = "center"; c.fillText(t, cx, h * 0.86);
      c.font = "600 15px system-ui"; c.fillStyle = "#c9a15a"; c.fillText("ACE DUB OFF", cx, h * 0.94);
    } });
  });
}

function micStand(kit, x, z, i, steel) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  kit.add(g);
  const add = (geo, m, px, py, pz, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.set(rx, ry, rz); o.castShadow = true; g.add(o); return o;
  };
  const black = kit.mat("#24202a", { flat: false, roughness: 0.65 }), metal = kit.mat("#5a5a64", { flat: false, metalness: 0.4, roughness: 0.5 });
  add(kit.pk.lathe([[0.001, 0], [0.26, 0], [0.27, 0.02], [0.24, 0.06], [0.06, 0.08], [0.001, 0.08]], 24), black, 0, 0, 0);   // a rounded base
  add(new THREE.CylinderGeometry(0.024, 0.024, 1.4, 10), metal, 0, 0.76, 0);
  add(new THREE.CylinderGeometry(0.042, 0.042, 0.1, 14), black, 0, 1.46, 0);                    // the clutch
  // the boom: from the clutch out towards the dubber (+z) and up a little
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 10), metal, 0, 1.56, 0.26, Math.PI / 2 - 0.42);
  add(new THREE.SphereGeometry(0.05, 14, 10), black, 0, 1.43, -0.04);                           // counterweight, on the boom's back end
  // the mic, hanging in a chunky shock mount, grille towards the dubber
  add(new THREE.TorusGeometry(0.075, 0.014, 8, 22), metal, 0, 1.68, 0.48, Math.PI / 2);
  add(rb(kit, 0.09, 0.2, 0.09, 0.035), kit.mat("#3a3a46", { flat: false, roughness: 0.55 }), 0, 1.65, 0.48);
  add(new THREE.SphereGeometry(0.05, 16, 12), kit.mat("#b8b2a8", { flat: false, roughness: 0.6 }), 0, 1.77, 0.48);
  // pop filter: a ring with a dark mesh, on a little gooseneck
  add(new THREE.TorusGeometry(0.1, 0.013, 8, 24), black, 0, 1.73, 0.63);
  const pop = add(new THREE.CircleGeometry(0.095, 24), new THREE.MeshStandardMaterial({ color: "#0a0a0f", transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }), 0, 1.73, 0.63);
  add(new THREE.CylinderGeometry(0.009, 0.009, 0.2, 6), black, 0, 1.6, 0.58, 0.5);
  // headphones on a hook on the pole: a padded band and two round ear cups
  add(rb(kit, 0.04, 0.03, 0.09, 0.01), metal, 0, 1.18, 0.05);
  add(new THREE.TorusGeometry(0.09, 0.02, 8, 16, Math.PI), black, 0, 1.12, 0.08, 0, Math.PI / 2, 0);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 16), kit.mat("#a8402e", { flat: false, roughness: 0.85 }), 0, 1.06, 0.08 + s * 0.09, Math.PI / 2);
  // a floor mark where the dubber stands
  const mark = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.33, 32), new THREE.MeshBasicMaterial({ color: "#ffb46a", transparent: true, opacity: 0.45, toneMapped: false, depthWrite: false }));
  mark.rotation.x = -Math.PI / 2;
  mark.position.set(0, 0.012, STAND_Z - z);
  g.add(noBake(mark));                       // it takes the tally lamp's colour
  kit.block({ x, z, w: 0.5, d: 0.5, h: 1.8 });
  // the hanging name plate (two-sided: the dubber sees it from the mic, the crowd through the glass)
  const plateY = 4.3;                         // high enough that the crowd sees the screen under it
  const rod = BH - (plateY + 0.16);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.01, 0.01, rod, 6), metal, s * 0.42, plateY + 0.16 + rod / 2, 0.3);
  mergeGroup(kit, g, [pop]);                   // the stand's still parts: one mesh per colour
  const plate = noBake(new THREE.Group());   // its writing and tally lamp change
  plate.position.set(0, plateY, 0.3);
  g.add(plate);
  const PW = 1.0, PH = 0.32;
  const canvas = document.createElement("canvas");
  canvas.width = 420; canvas.height = 144;
  const ctx = canvas.getContext("2d");
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const back = new THREE.Mesh(rb(kit, PW + 0.07, PH + 0.07, 0.05, 0.02), kit.mat("#2e221c", { flat: false, roughness: 0.8 }));
  plate.add(back);
  for (const s of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), pm);
    f.position.z = s * 0.026;                   // clear of the backing (its faces are at 0.02)
    if (s < 0) f.rotation.y = Math.PI;
    plate.add(f);
  }
  // an invisible box round the stand to click
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.9, 1.2), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, 0.95, 0.4);
  g.add(hit);
  let cur = "";
  function draw(p) {
    const W = canvas.width, H = canvas.height;
    const col = !p ? "#241a16" : p.state === "rec" ? "#9b1222" : p.state === "done" || p.state === "wrote" ? "#1f6b35" : p.state === "write" ? "#7a5418" : p.state === "away" ? "#2a2220" : "#4a3328";
    ctx.fillStyle = col; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.fillRect(0, 0, W, 6);
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    if (EXPORT && !p) {                         // the map export: just the mic's number, nothing asking you to step up
      ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,255,255,.8)"; ctx.font = "700 72px Rajdhani, sans-serif";
      ctx.fillText(`MIC ${i + 1}`, W / 2, H / 2 + 4);
      tex.needsUpdate = true;
      return;
    }
    ctx.fillStyle = "rgba(255,255,255,.6)"; ctx.font = "700 30px Rajdhani, sans-serif";
    ctx.fillText(`MIC ${i + 1}`, 16, 30);
    ctx.textAlign = "right";
    const tag = !p ? "FREE" : p.state === "rec" ? `● REC ${p.lines}/${p.total}` : p.state === "done" ? "DONE ✓" : p.state === "write" ? "✎ WRITING"
      : p.state === "wrote" ? "SCRIPT ✓" : p.state === "away" ? "AWAY" : "READY";
    ctx.fillStyle = p && p.state === "rec" ? "#ffd6da" : "rgba(255,255,255,.75)";
    ctx.fillText(tag, W - 16, 30);
    ctx.textAlign = "center";
    ctx.fillStyle = p ? "#fff" : "rgba(255,255,255,.35)";
    const name = p ? p.name : "Step up";
    let size = 62;
    ctx.font = `700 ${size}px Rajdhani, sans-serif`;
    while (ctx.measureText(name).width > W - 30 && size > 30) { size -= 3; ctx.font = `700 ${size}px Rajdhani, sans-serif`; }
    ctx.fillText(name, W / 2, 94);
    if (p && p.me) { ctx.strokeStyle = GOLD; ctx.lineWidth = 6; ctx.strokeRect(3, 3, W - 6, H - 6); }
    tex.needsUpdate = true;
  }
  draw(null);
  // the tally lamp on top of the plate: steady, it only changes colour
  const lampMat = new THREE.MeshBasicMaterial({ color: "#2a2230", toneMapped: false });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.07, 14), lampMat);
  lamp.position.set(0, PH / 2 + 0.06, 0);
  plate.add(lamp);
  const want = new THREE.Color("#2a2230"), idleMark = new THREE.Color("#ffb46a");
  return {
    hit,
    use: null,
    set(p) {
      const k = p ? `${p.name}|${p.state}|${p.lines}|${p.total}|${p.me}` : "";
      if (k === cur) return;
      cur = k;
      draw(p);
      want.set(!p ? "#2a2230" : p.state === "rec" ? RED : p.state === "done" || p.state === "wrote" ? GREEN : p.state === "write" ? GOLD : p.state === "away" ? "#2a2230" : "#d9c3a0");
    },
    tick(dt) { lampMat.color.lerp(want, Math.min(1, dt * 3)); mark.material.color.copy(lampMat.color.r + lampMat.color.g + lampMat.color.b < 0.4 ? idleMark : lampMat.color); },
  };
}

// The producer's desk: a mixing console with faders and knobs, a meter bridge (the booth's sound) and a chair.
function mixingDesk(kit, x, z, ry, steel, drawMeters, drawMonitor) {
  const { THREE } = kit;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  kit.add(g);
  const add = (geo, m, px, py, pz, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.x = rx; o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  const body = kit.mat("#6a4430", { flat: false, roughness: 0.8 }), top = kit.mat("#2b2830", { flat: false, roughness: 0.7 });
  const DW = 2.8;
  add(rb(kit, DW, 0.78, 1.0, 0.05), body, 0, 0.39, 0);
  // sloped work surface (front low, back high), front faces +z (towards the producer)
  add(rb(kit, DW + 0.04, 0.07, 1.02, 0.03), top, 0, 0.86, 0, 0.16);
  add(rb(kit, DW, 0.36, 0.24, 0.04), body, 0, 0.98, -0.44);                                         // meter bridge
  // faders: 16 channels (one instanced mesh for caps, one for slots)
  const caps = [], slots = [], knobs = [];
  for (let c = 0; c < 16; c++) {
    const cx = -DW / 2 + 0.2 + c * ((DW - 0.4) / 15);
    const pos = 0.1 + ((c * 37) % 10) / 30;
    caps.push([cx, 0.93 - 0.0 + 0.012, 0.28 - pos * 0.3]);
    slots.push([cx, 0.905, 0.18]);
    for (let k = 0; k < 3; k++) knobs.push([cx, 0.905 + 0.02 - k * 0.0, -0.08 - k * 0.11]);
  }
  const inst = (geo, m, list) => {
    const im = instanced(THREE, geo, m, list.length);
    const o = new THREE.Object3D();
    list.forEach(([px, py, pz], i) => { o.position.set(px, py, pz); o.rotation.x = 0.16; o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    g.add(im);
    return im;
  };
  inst(new THREE.BoxGeometry(0.018, 0.01, 0.3), kit.mat("#09080c"), slots);
  inst(rb(kit, 0.06, 0.035, 0.04, 0.012), kit.mat("#e8e0d0", { flat: false, roughness: 0.6 }), caps);
  inst(new THREE.CylinderGeometry(0.02, 0.022, 0.035, 12), kit.mat("#c89b3c", { flat: false, roughness: 0.55 }), knobs);
  // meter bridge screen
  const meters = kit.canvas({ w: DW - 0.3, h: 0.3, px: 700, x: 0, y: 0, z: 0, draw: (c, w, h) => drawMeters(c, w, h) });
  meters.mesh.removeFromParent();
  meters.mesh.position.set(0, 1.0, -0.325);
  g.add(meters.mesh);
  // a monitor on the left of the desk
  add(rb(kit, 0.08, 0.3, 0.08, 0.02), steel, -1.05, 1.2, -0.38);
  add(rb(kit, 0.9, 0.56, 0.06, 0.025), kit.mat("#1e1a20", { flat: false, roughness: 0.7 }), -1.05, 1.55, -0.39);
  const monitor = kit.canvas({ w: 0.8, h: 0.46, px: 400, x: 0, y: 0, z: 0, draw: (c, w, h) => drawMonitor(c, w, h) });
  monitor.mesh.removeFromParent();
  monitor.mesh.position.set(-1.05, 1.55, -0.35);
  g.add(monitor.mesh);
  // the producer's chair
  const chair = kit.mat("#a8402e", { flat: false, roughness: 0.88 });
  add(new THREE.CylinderGeometry(0.28, 0.3, 0.06, 20), kit.mat("#2e221c", { flat: false }), 0, 0.03, 1.0);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 10), steel, 0, 0.27, 1.0);
  add(rb(kit, 0.56, 0.12, 0.52, 0.05), chair, 0, 0.52, 1.0);
  add(rb(kit, 0.52, 0.56, 0.12, 0.05), chair, 0, 0.86, 1.27);
  // what you can't walk through: the desk (as a rotated block isn't supported, a box round it)
  const c = Math.cos(ry), s = Math.sin(ry);
  const corners = [[-DW / 2, -0.5], [DW / 2, -0.5], [-DW / 2, 0.5], [DW / 2, 0.5]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
  const xs = corners.map(p => p[0]), zs = corners.map(p => p[1]);
  // two blocks along the desk (a single box round a turned desk would block a lot of floor)
  for (const f of [-0.25, 0.25]) {
    const px = x + (f * DW) * c, pz = z - (f * DW) * s;
    kit.block({ x: px, z: pz, w: DW * 0.55, d: 1.0, h: 1.1 });
  }
  void xs; void zs;
  const hit = new THREE.Mesh(new THREE.BoxGeometry(DW, 1.3, 1.1), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0, 0.65, 0);
  g.add(hit);
  const stand = { x: x + 1.5 * s, z: z + 1.5 * c };
  mergeGroup(kit, g, [meters.mesh, monitor.mesh, hit]);
  return { meters, monitor, hit, stand };
}

// Rows of seats as a few instanced meshes: a rounded base, a cushion, a padded back and two arm rests per seat.
function crowdSeats(kit, spots, seatMat, frame) {
  const { THREE } = kit;
  const parts = [[0.7, 0.34, 0.58, 0, 0.17, 0, frame, 0.04], [0.64, 0.16, 0.6, 0, 0.42, -0.03, seatMat, 0.06], [0.66, 0.68, 0.18, 0, 0.8, 0.3, seatMat, 0.07],
    [0.09, 0.24, 0.56, -0.38, 0.56, 0, frame, 0.04], [0.09, 0.24, 0.56, 0.38, 0.56, 0, frame, 0.04]];
  const o = new THREE.Object3D();
  for (const [w, h, d, px, py, pz, m, r] of parts) {
    const im = instanced(THREE, rb(kit, w, h, d, r, 1), m, spots.length);
    spots.forEach((sp, i) => { o.position.set(sp.x + px, sp.y + py, sp.z + pz); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = !kit.mobile; im.receiveShadow = true;
    im.computeBoundingSphere();
    kit.add(im);
  }
}

// Posters for three of the ACE original scenes on the right wall (titles from dub/scenes.json).
function scenePosters(kit, frameMat) {
  const spots = [-2.2, 1.6, 5.4];
  const posters = spots.map((z, k) => {
    kit.rbox({ x: W / 2 - 0.06, z, y: 1.55, w: 0.1, d: 1.54, h: 2.14, r: 0.03, material: frameMat, shadow: false });
    let title = ["", "", ""][k];
    const cv = kit.canvas({ w: 1.36, h: 1.96, px: 340, x: W / 2 - 0.11, y: 2.6, z, ry: -Math.PI / 2, lit: true, draw: (g, w, h) => poster(g, w, h, title, k) });
    return { set(t) { title = t; cv.redraw(); } };
  });
  fetch("../party/dub/scenes.json?v=20261229a").then(r => r.json()).then(d => {
    // three different ACE original scenes each visit (there are 26), so the wall isn't always the same three
    const all = (d.scenes || []).filter(x => x && x.title), list = [];
    while (all.length && list.length < 3) list.push(all.splice(Math.floor(Math.random() * all.length), 1)[0]);
    list.forEach((s, k) => posters[k].set(s.title || ""));
  }).catch(() => {});
}
function poster(g, w, h, title, k) {
  const pal = [["#ff3b4f", "#3b0d1a"], ["#4dabf7", "#0b1f3a"], ["#ffc94d", "#3a2508"]][k % 3];
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, pal[1]); gr.addColorStop(1, "#07050c");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // a big round "speech bubble" motif
  g.fillStyle = pal[0]; g.globalAlpha = 0.85;
  g.beginPath(); g.ellipse(w / 2, h * 0.36, w * 0.34, h * 0.17, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(w * 0.4, h * 0.5); g.lineTo(w * 0.33, h * 0.6); g.lineTo(w * 0.5, h * 0.52); g.fill();
  g.globalAlpha = 1;
  g.fillStyle = "#100b09"; g.font = `700 ${w * 0.16}px Rajdhani, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(["...", "?!", "!!"][k % 3], w / 2, h * 0.36);
  g.fillStyle = "#fff"; g.font = `700 ${w * 0.09}px Rajdhani, sans-serif`;
  wrap(g, (title || "ACE Original").toUpperCase(), w / 2, h * 0.75, w * 0.86, w * 0.1);
  g.fillStyle = "rgba(255,255,255,.55)"; g.font = `600 ${w * 0.055}px Rajdhani, sans-serif`;
  g.fillText("AN ACE DUB OFF ORIGINAL", w / 2, h * 0.93);
}

// A warm oak plank floor, drawn once: plain boards with soft seams (no grain noise).
function planks(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#6e4a32"; g.fillRect(0, 0, 512, 512);
  for (let r = 0; r < 8; r++) {
    for (let k = 0; k < 3; k++) {
      const x = ((r * 137 + k * 181) % 512);
      g.fillStyle = `hsl(24, 34%, ${30 + ((r * 7 + k * 3) % 4)}%)`;
      g.fillRect(x, r * 64, 190, 62);
      g.fillRect(x - 512, r * 64, 190, 62);
      g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(x + 189, r * 64, 2, 62); g.fillRect(x - 512 + 189, r * 64, 2, 62);
    }
    g.fillStyle = "rgba(0,0,0,.3)"; g.fillRect(0, r * 64 + 62, 512, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return t;
}
// Padded fabric wall panels, drawn once.
function fabric(THREE, a, b) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = a; g.fillRect(0, 0, 256, 256);
  g.fillStyle = b;
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.beginPath(); g.roundRect(x * 128 + 5, y * 128 + 5, 118, 118, 14); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 3);
  return t;
}

// ---- Styles for the HUD and the frame (once) -----------------------------------------------------------------------------
function css() {
  if (document.getElementById("db-css")) return;
  const s = document.createElement("style");
  s.id = "db-css";
  s.textContent = `
.db-frame{position:fixed;border:0;background:#08060d;transition:opacity .25s}
body.db-playing .hud-top,body.db-playing .dock,body.db-playing .touch-ui,body.db-playing .chat-log{visibility:hidden}
.db-back{position:fixed;z-index:81;top:max(10px,env(safe-area-inset-top));right:max(10px,env(safe-area-inset-right));display:inline-flex;align-items:center;gap:8px;
  padding:8px 14px;border-radius:12px;border:1px solid rgba(200,155,60,.45);background:rgba(22,15,12,.92);color:#fff;font:700 15px Rajdhani,system-ui,sans-serif;
  letter-spacing:.04em;text-transform:uppercase;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.45)}
.db-back:hover{background:#3a2620}
.db-back[hidden]{display:none}
.db-back kbd{font:700 11px system-ui;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.12);color:inherit;box-shadow:none}
.db-hud{position:fixed;right:max(14px,env(safe-area-inset-right));top:50%;transform:translateY(-50%);z-index:17;width:256px;padding:12px 14px;border-radius:16px;
  background:rgba(22,15,12,.92);border:1px solid rgba(200,155,60,.35);box-shadow:0 8px 24px rgba(0,0,0,.35);backdrop-filter:blur(8px);font-family:Rajdhani,system-ui,sans-serif;color:#fff}
.db-hud[hidden]{display:none}
.db-top{display:flex;align-items:center;gap:8px}
.db-top b{font:700 19px/1.1 Rajdhani,sans-serif;letter-spacing:.03em;text-transform:uppercase}
.db-dot{width:10px;height:10px;border-radius:50%;background:#495057;flex:none;transition:background .6s,box-shadow .6s}
.db-dot.on{background:#e03445}
.db-sub{margin:6px 0 8px;font-size:14px;line-height:1.3;color:#eadcc6;font-family:system-ui,sans-serif}
.db-votes{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:0 0 8px}
.db-votes[hidden]{display:none}
.db-votes small{font:700 12px Rajdhani,sans-serif;letter-spacing:.1em;text-transform:uppercase;color:#ffc94d;margin-right:2px}
.db-votes button{min-width:38px;height:34px;padding:0 9px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:700 16px Rajdhani,sans-serif;cursor:pointer}
.db-votes button.on{background:#ffc94d;color:#1b1206;border-color:#ffe08a}
.db-votes button:disabled{opacity:.45;cursor:default}
.db-btns{display:flex;flex-wrap:wrap;gap:6px}
.db-btns button{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:8px 10px;border-radius:10px;cursor:pointer;
  border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff;font:700 15px Rajdhani,sans-serif;letter-spacing:.04em;text-transform:uppercase}
.db-btns button:hover{background:rgba(255,255,255,.12)}
.db-btns button.primary{background:#b8323f;border-color:#d4636d}
.db-btns button.primary:hover{background:#c63f4c}
.db-btns button[hidden]{display:none}
.db-btns kbd{min-width:20px;height:20px;font-size:12px}
.db-desk{display:flex;flex-direction:column;gap:10px;min-width:min(380px,80vw)}
.db-desk p{margin:0;line-height:1.4}
@media (max-width:760px),(max-height:500px){
  .db-hud{top:auto;transform:none;bottom:calc(max(14px,env(safe-area-inset-bottom)) + 74px);width:184px;padding:8px 10px;border-radius:12px}
  .db-top b{font-size:15px}
  .db-sub{font-size:12px;margin:4px 0 6px}
  .db-btns{gap:4px}
  .db-btns button{padding:6px 8px;font-size:13px;border-radius:8px}
}`;
  document.head.appendChild(s);
}
