// The Campaign Map Room: an ACE Tabletop campaign's world map on a big war table, with every place on it standing up as a
// little 3D model. Places the party hasn't found yet aren't there; the moment the DM reveals one in Tabletop (or the party
// reaches its scene, or a quest trigger shows it) it rises up out of the table for everyone in the room.
//
// How it works: the room opens its own games-server connection and joins the campaign ("c:<slug>") with your usual player
// id, exactly like the Tabletop page does, so the server decides what you get. Players only ever receive the places that
// are shown (and only once the DM has opened the world map to them); the DM gets every place, and sees the hidden ones as
// pale ghosts that only the DM's screen draws. Places you haven't seen rise yet rise when you walk in, so coming back
// after a session shows you what was found.
//
// The campaign on the table is shared by everyone in the room (kit.net "mr-ask"/"mr-camp"), like the Tabletop room.
//
// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs): there's no campaign out there, so the table
// shows a made-up chart with a few places standing on it, the board shows that chart's key, and the furniture models
// that would come out as blocks (potted plants, the floor lamp) are built from plain shapes instead.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);

const W = 20, D = 18, H = 6.4;
const TW = 6.8, TD = 5.0, TH = 0.95;            // the war table (x by z) and its height
const MAXW = 6.1, MAXD = 4.3;                   // the most map that fits inside the table's frame
const TOP = TH + 0.014;                         // the map's surface
const WOOD = "#6a4428", WOOD_DARK = "#33200f", BRASS = "#c89b3c", INK = "#2b1a0c";
const WALL = "#33413c", PANEL = "#4a2e1a", BEAM = "#2a1a0e", IRON = "#2b2622", LEATHER = "#7a3e22", CLOTH = "#7a2630", NAVY = "#2c3e5e";
const RISE = 2.6;                               // seconds a place takes to rise out of the table
const PIECE = 1.8;                              // landmark models are built ~0.2-0.4 m tall, then scaled up by this
const ZOOM_MAX = 3.5;                            // table view: how far in you can zoom (1 = the whole map)
const TILT = 0.3;                               // table view: how far the camera leans back from straight down (radians)
// The looks a DM can pick for a place (the same list as MARK_LOOKS in server/games/tabletop.py), with their names
const LOOKS = [["village", "Village"], ["city", "City"], ["castle", "Castle"], ["tower", "Tower or keep"], ["inn", "Inn"],
  ["temple", "Temple"], ["ruin", "Ruins"], ["cave", "Cave or lair"], ["forest", "Forest"], ["port", "Port"], ["mountain", "Mountain"], ["road", "Road or crossing"]];
const LOOK_IDS = new Set(LOOKS.map(l => l[0]));
// what a place looks like: the DM's pick if there is one, else a guess from its name
const lookOf = m => LOOK_IDS.has(m.look) ? m.look : kindOf(m.name);

export default {
  id: "maproom",
  name: "Campaign Map Room",
  build(kit) {
    const { THREE } = kit;
    const mobile = kit.mobile, low = kit.quality === "low";
    const engine = window.hangout || null;
    const store = kit.live.store;
    const st = {
      here: false, slug: "", camps: [], online: null, socket: null, S: null, error: "", loading: false, askT: 0,
      viewing: null, ghosts: store.get("ace-map-ghosts") !== "0", first: true, img: "", mw: MAXW, md: MAXD, open: null,
      route: store.get("ace-map-route") !== "0",      // draw the party's route on the map (your own choice, kept)
      tv: { cx: 0, cz: 0, k: 1 },                     // table view camera: the map point in the middle, and the zoom
      moving: null,                                   // DM: the place waiting for "click where it goes"
    };
    // the map's surface clips everything under it, so places come up through the table rather than out of its side
    if (engine && engine.renderer) engine.renderer.localClippingEnabled = true;
    const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOP + 0.001)];

    // ---- The hall ----------------------------------------------------------------------------------------------
    // Dec 23 restyle (hangout/STYLE.md): chunky rounded furniture, matte paint and wood in big flat colours, plain walls,
    // broad planks, and light from visible lamps that the engine bakes onto the room (no live lights here).
    kit.sky("#070b10", [18, 44]);
    kit.room({ w: W, d: D, h: H,
      floorMaterial: new THREE.MeshStandardMaterial({ map: planks(THREE), roughness: 0.78, metalness: 0 }),
      wall: WALL, ceiling: "#1a1410", trim: WOOD_DARK, shine: 0.05, beams: false });
    kit.music("trophies");
    kit.probe({ x: 0, y: 2.2, z: 2, intensity: 0.4 });

    // wood panelling round the walls (the south wall has the door in it): a rounded dado and a chunky rail on top
    const DOOR_HALF = 1.6, southW = W / 2 - DOOR_HALF;
    {
      const parts = [];
      for (const [x, z, w, d] of [[0, -D / 2 + 0.07, W - 0.02, 0.14], [-(DOOR_HALF + southW / 2), D / 2 - 0.07, southW, 0.14], [DOOR_HALF + southW / 2, D / 2 - 0.07, southW, 0.14],
        [-W / 2 + 0.07, 0, 0.14, D - 0.3], [W / 2 - 0.07, 0, 0.14, D - 0.3]]) {
        parts.push({ x, z, w, d, h: 1.15, r: 0.03, color: PANEL });
        parts.push({ x, z, y: 1.15, w: w < 0.2 ? 0.22 : w, d: d < 0.2 ? 0.22 : d, h: 0.09, r: 0.035, color: WOOD });
        parts.push({ x, z, w: w < 0.2 ? 0.2 : w, d: d < 0.2 ? 0.2 : d, h: 0.12, r: 0.02, color: WOOD_DARK });     // skirting
      }
      kit.model({ parts });
    }
    // posts and ceiling beams: big rounded timbers
    {
      const parts = [];
      for (const i of [-1, 1]) {
        for (const s of [-1, 1]) parts.push({ x: i * 6.6, z: s * (D / 2 - 0.16), w: 0.4, d: 0.32, h: H, r: 0.05, color: WOOD_DARK });
        parts.push({ x: i * (W / 2 - 0.16), z: 0, w: 0.32, d: 0.4, h: H, r: 0.05, color: WOOD_DARK });
      }
      for (const x of [-6.6, -2.2, 2.2, 6.6]) parts.push({ x, z: 0, y: H - 0.44, w: 0.34, d: D - 0.1, h: 0.38, r: 0.05, color: BEAM });
      for (const s of [-1, 1]) {
        parts.push({ x: 0, z: s * (D / 2 - 0.12), y: H - 0.52, w: W - 0.1, d: 0.24, h: 0.32, r: 0.04, color: WOOD_DARK });
        parts.push({ x: s * (W / 2 - 0.12), z: 0, y: H - 0.52, w: 0.24, d: D - 0.1, h: 0.32, r: 0.04, color: WOOD_DARK });
      }
      kit.model({ parts });
    }

    // ---- Light: one soft fill and moonlight, the rest from lamps you can see (baked: nothing here moves or blinks) ---
    kit.light({ type: "hemi", color: "#ffe2bd", ground: "#1c130c", intensity: mobile ? 1.5 : 1.1 });
    kit.light({ type: "sun", color: "#b9ccff", intensity: 0.45, x: 9, y: 13, z: -3, target: [0, 0, 0], shadow: true, shadowSize: 11 });
    kit.lamp({ color: "#ffcf8a", intensity: 20, distance: 11, x: 0, y: 4.2, z: 0 });               // the lantern ring over the table

    // ---- Door and arrival ---------------------------------------------------------------------------------------
    const hall = kit.engine.hasArea("hallway");
    kit.door({ to: hall ? "hallway" : "lounge", id: "maproom.main", x: 0, z: D / 2, facing: Math.PI, color: BRASS });
    kit.spawn({ x: 0, z: D / 2 - 2.4, facing: Math.PI });

    // ---- The war table -------------------------------------------------------------------------------------------
    const wood = kit.mat(WOOD, { flat: false, roughness: 0.72, metalness: 0 });
    const brass = kit.mat(BRASS, { metalness: 0.45, roughness: 0.45, flat: false });
    {
      const parts = [
        { w: TW, d: TD, y: TH - 0.12, h: 0.12, r: 0.05, color: WOOD },                       // the thick top
        { w: TW - 0.4, d: TD - 0.4, y: TH - 0.3, h: 0.18, r: 0.04, color: WOOD_DARK },       // the apron under it
      ];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const lx = sx * (TW / 2 - 0.45), lz = sz * (TD / 2 - 0.45);
        parts.push({ shape: "lathe", x: lx, z: lz, sides: 16, color: WOOD_DARK,
          points: [[0, 0], [0.19, 0], [0.19, 0.08], [0.13, 0.12], [0.12, 0.3], [0.19, 0.42], [0.12, 0.54], [0.1, TH - 0.3], [0, TH - 0.3]] });
      }
      for (const sz of [-1, 1]) parts.push({ z: sz * (TD / 2 - 0.45), y: 0.2, w: TW - 0.9, d: 0.14, h: 0.14, r: 0.03, color: WOOD_DARK });
      parts.push({ y: 0.2, w: 0.14, d: TD - 0.9, h: 0.14, r: 0.03, color: WOOD_DARK });
      kit.model({ x: 0, z: 0, parts });
      kit.block({ x: 0, z: 0, w: TW, d: TD, h: TH });
    }
    // a raised frame round the map, brass corners (rebuilt to fit the map's shape)
    const frameAt = [];
    function frame(mw, md) {
      for (const g of frameAt) { kit.root.remove(g); g.traverse(o => o.geometry && o.geometry.dispose()); }
      frameAt.length = 0;
      const parts = [
        { z: -(md / 2 + 0.08), w: mw + 0.32, d: 0.16, h: 0.06, r: 0.025, color: WOOD },
        { z: md / 2 + 0.08, w: mw + 0.32, d: 0.16, h: 0.06, r: 0.025, color: WOOD },
        { x: -(mw / 2 + 0.08), w: 0.16, d: md, h: 0.06, r: 0.025, color: WOOD },
        { x: mw / 2 + 0.08, w: 0.16, d: md, h: 0.06, r: 0.025, color: WOOD },
      ];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push({ x: sx * (mw / 2 + 0.08), z: sz * (md / 2 + 0.08), y: 0.055, w: 0.2, d: 0.2, h: 0.025, r: 0.01, color: BRASS, matOpts: { metalness: 0.45, roughness: 0.45 } });
      const g = kit.model({ x: 0, y: TH, z: 0, parts });
      frameAt.push(g);
      kit.rebake();
    }

    // the map itself: the campaign's world picture, or a parchment card saying what's going on
    const placeholder = document.createElement("canvas");
    placeholder.width = 1024; placeholder.height = 720;
    const phTex = new THREE.CanvasTexture(placeholder);
    phTex.colorSpace = THREE.SRGBColorSpace;
    const mapMat = new THREE.MeshStandardMaterial({ map: phTex, color: "#b0aaa0", emissive: "#ffffff", emissiveMap: phTex, emissiveIntensity: 0.2, roughness: 0.92 });
    const mapMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mapMat);
    mapMesh.rotation.x = -Math.PI / 2;
    mapMesh.position.set(0, TOP, 0);
    mapMesh.receiveShadow = true;
    kit.add(mapMesh);
    // under the map: parchment-coloured felt, so a narrow map still sits on something
    kit.box({ x: 0, z: 0, y: TH, w: TW - 0.3, d: TD - 0.3, h: 0.008, color: "#3b2716", shadow: false });
    let mapTex = null;
    function fitMap(aspect) {
      let mw = MAXW, md = MAXW / aspect;
      if (md > MAXD) { md = MAXD; mw = MAXD * aspect; }
      st.mw = mw; st.md = md;
      mapMesh.scale.set(mw, md, 1);
      frame(mw, md);
      for (const p of places.values()) placeAt(p);
      drawRoute();
    }
    function paintPlaceholder() {
      const c = placeholder.getContext("2d"), w = placeholder.width, h = placeholder.height;
      if (EXPORT) { drawChart(c, w, h); phTex.needsUpdate = true; return; }
      c.fillStyle = "#e6d3ac"; c.fillRect(0, 0, w, h);
      parchment(c, w, h);
      compassRose(c, w * 0.5, h * 0.36, 120, "rgba(90,55,25,.55)");
      c.textAlign = "center"; c.fillStyle = INK;
      c.font = `700 ${w * 0.058}px Rajdhani, Georgia, serif`;
      c.fillText(st.S ? st.S.camp.name : "THE MAP ROOM", w / 2, h * 0.64);
      c.font = `600 ${w * 0.03}px Georgia, serif`; c.fillStyle = "#5a3618";
      wrapText(c, status(), w / 2, h * 0.73, w * 0.8, w * 0.04);
      phTex.needsUpdate = true;
    }
    function status() {
      const S = st.S;
      if (st.online === false) return "The game server is off right now.";
      if (st.error) return st.error;
      if (st.imgErr) return st.imgErr;
      if (!st.slug) return st.camps.length ? "Pick a campaign with the button at the bottom." : "No campaigns yet. A DM can start one from the D&D page in Together.";
      if (!S) return "Unrolling the map…";
      if (!S.world) return "The DM hasn't opened the world map yet. Once they do, the places you've found stand up here.";
      if (!S.world.img) return S.dm ? "This campaign has no world map yet. In Tabletop, open the World map and add a picture of your world." : "The DM hasn't drawn the world map yet.";
      return "Loading the map…";
    }
    function showPicture(name) {
      if (name === st.img) return;
      st.img = name;
      st.imgErr = "";
      if (!name) { useTexture(null); return; }
      const url = `${kit.live.SERVER}/api/dnd/asset/${st.slug}/${encodeURIComponent(name)}`;
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      loader.load(url, t => {
        if (st.img !== name) { t.dispose(); return; }
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = mobile ? 4 : 8;
        useTexture(t);
      }, undefined, () => {
        if (st.img !== name) return;
        st.imgErr = "The world map's picture didn't load.";       // (st.error is cleared by every update; this stays till the picture changes)
        useTexture(null);
      });
    }
    function useTexture(t) {
      if (mapTex && mapTex !== t) mapTex.dispose();
      mapTex = t;
      const tex = t || phTex;
      mapMat.map = mapMat.emissiveMap = tex;
      mapMat.needsUpdate = true;
      if (t) fitMap(t.image.width / t.image.height || 4 / 3);
      else { paintPlaceholder(); fitMap(placeholder.width / placeholder.height); }
    }

    // ---- The room round the table ---------------------------------------------------------------------------------
    // a compass rose inlaid in the floor under the table
    const roseTex = canvasTex(THREE, 1024, 1024, (c, w, h) => {
      c.fillStyle = "#3a2414"; c.fillRect(0, 0, w, h);
      const g = c.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, w * 0.5);
      g.addColorStop(0, "#5a3a20"); g.addColorStop(1, "#2e1c0e");
      c.fillStyle = g; c.beginPath(); c.arc(w / 2, h / 2, w * 0.48, 0, 7); c.fill();
      c.strokeStyle = "#c89b3c"; c.lineWidth = 10; c.beginPath(); c.arc(w / 2, h / 2, w * 0.47, 0, 7); c.stroke();
      c.lineWidth = 4; c.beginPath(); c.arc(w / 2, h / 2, w * 0.43, 0, 7); c.stroke();
      for (let i = 0; i < 64; i++) {                        // degree ticks
        const a = i / 64 * Math.PI * 2, r1 = w * 0.43, r2 = w * (i % 8 ? 0.415 : 0.395);
        c.beginPath(); c.moveTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1); c.lineTo(w / 2 + Math.cos(a) * r2, h / 2 + Math.sin(a) * r2); c.stroke();
      }
      compassRose(c, w / 2, h / 2, w * 0.38, "#c89b3c", "#8a6420");
      c.fillStyle = "#e6c77a"; c.font = "700 64px Georgia, serif"; c.textAlign = "center"; c.textBaseline = "middle";
      [["N", 0, -1], ["E", 1, 0], ["S", 0, 1], ["W", -1, 0]].forEach(([t, x, y]) => c.fillText(t, w / 2 + x * w * 0.455, h / 2 + y * h * 0.455));
    });
    const rose = new THREE.Mesh(new THREE.CircleGeometry(4.4, 64), new THREE.MeshStandardMaterial({ map: roseTex, roughness: 0.75, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    rose.rotation.x = -Math.PI / 2;
    rose.position.y = 0.006;
    rose.receiveShadow = true;
    kit.add(rose);

    // the lamp over the table: a chunky iron ring of lanterns hung on chains (steady light, no flicker)
    const lampY = 4.6;
    const iron = kit.mat(IRON, { metalness: 0.3, roughness: 0.6, flat: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.07, 10, 48), iron);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = lampY;
    kit.add(ring);
    // Everything hanging over the table. In table view the camera looks down from above it, so on your own screen it's
    // hidden while you look (its light is baked onto the room, so nothing gets darker); everyone else still sees it.
    const chandelier = [ring];
    {
      const parts = [{ shape: "cyl", y: H - 0.16, r: 0.2, rTop: 0.14, h: 0.16, sides: 16, color: IRON, matOpts: { metalness: 0.3, roughness: 0.6 } }];
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2 + Math.PI / 4;
        const from = new THREE.Vector3(Math.cos(a) * 1.35, lampY, Math.sin(a) * 1.35), to = new THREE.Vector3(0, H - 0.1, 0);
        const len = from.distanceTo(to), mid = from.clone().add(to).multiplyScalar(0.5);
        const tilt = Math.atan2(Math.hypot(to.x - from.x, to.z - from.z), to.y - from.y);
        // a rod from the ring up to the ceiling rose (cylinder along y, tipped towards the middle)
        parts.push({ shape: "cyl", x: mid.x, y: mid.y - len / 2, z: mid.z, r: 0.025, h: len, sides: 6, color: IRON, matOpts: { metalness: 0.3, roughness: 0.6 },
          rx: 0, rz: 0, _a: a, _tilt: tilt });
      }
      // tip each rod about its own middle: done by hand since model parts turn about their centre
      for (const q of parts) if (q._tilt !== undefined) {
        const dir = new THREE.Vector3(-Math.cos(q._a), 0, -Math.sin(q._a));       // towards the middle
        const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(dir.x * Math.sin(q._tilt), Math.cos(q._tilt), dir.z * Math.sin(q._tilt))));
        q.rx = e.x; q.ry = e.y; q.rz = e.z;
      }
      chandelier.push(kit.model({ parts }));
    }
    const lanternGlow = kit.glow("#ffd08a", 1.1);
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      chandelier.push(lantern(kit, Math.cos(a) * 1.35, lampY - 0.42, Math.sin(a) * 1.35, lanternGlow));
    }
    // wall lanterns on iron brackets, each with its own (baked) warm light
    for (const [x, z, ry] of [[-W / 2 + 0.14, -4.2, Math.PI / 2], [-W / 2 + 0.14, 4.2, Math.PI / 2], [W / 2 - 0.14, -7.2, -Math.PI / 2], [W / 2 - 0.14, 7.2, -Math.PI / 2]]) {
      const f = { x: Math.sin(ry), z: Math.cos(ry) };
      kit.model({ x, z, ry, parts: [
        { y: 2.2, z: 0.03, w: 0.18, d: 0.06, h: 0.5, r: 0.02, color: IRON, matOpts: { metalness: 0.3, roughness: 0.6 } },
        { y: 2.58, z: 0.2, w: 0.06, d: 0.36, h: 0.06, r: 0.02, color: IRON, matOpts: { metalness: 0.3, roughness: 0.6 } },
      ] });
      lantern(kit, x + f.x * 0.36, 2.12, z + f.z * 0.36, lanternGlow);
      kit.lamp({ color: "#ffb766", intensity: 6, distance: 7, x: x + f.x * 0.45, y: 2.3, z: z + f.z * 0.45 });
    }

    // the sign and the legend board on the north wall
    kit.model({ x: 0, z: -D / 2 + 0.14, parts: [
      { y: 4.52, w: 5.5, d: 0.14, h: 0.96, r: 0.05, color: WOOD_DARK },          // the name board
      { y: 4.58, z: 0.06, w: 5.3, d: 0.06, h: 0.84, r: 0.025, color: "#5a1f24" },
      { y: 1.32, w: 4.8, d: 0.16, h: 2.92, r: 0.05, color: WOOD_DARK },          // the legend board's frame
      { y: 1.24, z: 0.08, w: 5.0, d: 0.3, h: 0.1, r: 0.04, color: WOOD },        // its chalk ledge
    ] });
    kit.text({ text: "THE MAP ROOM", x: 0, y: 5.0, z: -D / 2 + 0.255, w: 5.0, h: 0.72, px: 1024, size: 150, color: "#e9c46a" });
    const legend = kit.canvas({ w: 4.4, h: 2.5, px: 1200, x: 0, y: 2.78, z: -D / 2 + 0.23, draw: (c, w, h) => drawLegend(c, w, h) });
    // scroll racks either side of the board
    scrollRack(kit, -4.4, -D / 2 + 0.42, 0, wood);
    scrollRack(kit, 4.4, -D / 2 + 0.42, 0, wood);

    // west wall: more map racks, a writing desk with a half-drawn map, and a globe
    scrollRack(kit, -W / 2 + 0.42, -2.6, Math.PI / 2, wood);
    scrollRack(kit, -W / 2 + 0.42, 2.6, Math.PI / 2, wood);
    desk(kit, -W / 2 + 1.0, -6.4, wood);
    globe(kit, -W / 2 + 1.6, 6.3, iron);

    // east wall: two tall windows onto a moonlit night (stars don't twinkle: nothing in here blinks)
    const nightTex = canvasTex(THREE, 512, 1024, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#0b1430"); g.addColorStop(0.7, "#1c2c55"); g.addColorStop(1, "#33466e");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
      for (let i = 0; i < 220; i++) { c.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.6})`; const r = Math.random() * 1.8 + 0.4; c.beginPath(); c.arc(Math.random() * w, Math.random() * h * 0.75, r, 0, 7); c.fill(); }
      c.fillStyle = "#0a0f1c";                               // far hills
      c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 16) c.lineTo(x, h * 0.86 - Math.sin(x / 60) * 30 - Math.sin(x / 23) * 10); c.lineTo(w, h); c.fill();
    });
    for (const z of [-3.0, 3.0]) arch(kit, W / 2 - 0.05, z, nightTex, wood, z < 0);
    for (const z of [-5.3, 5.3]) banner(kit, W / 2 - 0.09, z, z < 0 ? "#6b1f2a" : "#1f3a5e");
    // south corners: barrels of rolled maps and a sea chest
    mapBarrel(kit, -W / 2 + 1.0, D / 2 - 1.0, wood);
    mapBarrel(kit, W / 2 - 1.0, D / 2 - 1.0, wood);
    for (const x of [-3.2, 3.2]) plant(kit, x, D / 2 - 0.6);
    kit.rug({ x: 0, z: D / 2 - 1.6, w: 2.6, d: 1.8, color: "#4a1d1d" });

    // Dec 9 rework: the south half of the room was bare floor. Now: flat map chests with framed maps over them either
    // side of the door, a chart table with brass instruments (south-west), a leather sofa corner (south-east) and
    // cushioned seats in the window bays.
    for (const s of [-1, 1]) {
      mapChest(kit, s * 5.0, D / 2 - 0.5, wood, brass);
      framedMap(kit, s * 5.0, D / 2 - 0.12, s, wood);
    }
    shipModel(kit, -5.0, D / 2 - 0.5, 1.05);
    chartTable(kit, -6.2, 4.6, wood, brass, iron);
    sofaCorner(kit, 6.4, 5.2);
    for (const z of [-3.0, 3.0]) windowSeat(kit, W / 2 - 0.5, z, wood);

    // ---- Places --------------------------------------------------------------------------------------------------
    const placeRoot = unbaked(new THREE.Group());        // places rise and sink: never baked
    kit.add(placeRoot);
    const places = new Map();                // mark id -> { m, g, solid, ghost, label, kind, rise, sink }
    const M = landmarkMats(THREE, clip);
    const ghostMat = new THREE.MeshStandardMaterial({ color: "#a8c2ff", transparent: true, opacity: 0.32, depthWrite: false, roughness: 0.6,
      emissive: "#5577cc", emissiveIntensity: 0.25, clippingPlanes: clip });
    const ghostM = new Proxy({}, { get: () => ghostMat });
    const dust = [];
    const seenKey = () => "ace-map-seen:" + st.slug;
    let seen = new Set();
    function loadSeen() { try { seen = new Set(JSON.parse(store.get(seenKey()) || "[]")); } catch { seen = new Set(); } }
    function saveSeen() { store.set(seenKey(), JSON.stringify([...seen].slice(-200))); }

    function placeAt(p) {
      p.g.position.x = (p.m.x - 0.5) * st.mw;
      p.g.position.z = (p.m.y - 0.5) * st.md;
    }
    function makePlace(m, ghost) {
      const kind = lookOf(m);
      const g = new THREE.Group();
      const model = buildLandmark(THREE, kind, ghost ? ghostM : M, hashOf(m.id));
      model.scale.setScalar(PIECE);
      model.position.y *= PIECE;
      g.add(model);
      // the round brass-edged base it stands on
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * PIECE, 0.14 * PIECE, 0.025, 28), ghost ? ghostMat : M.base);
      base.position.y = 0.0125;
      g.add(base);
      // the name on a little flag above it, always turned to you. Its width follows the name, so a short name isn't on a
      // wide board and a long one isn't squashed into tiny letters.
      const lw = Math.max(0.42, Math.min(1.5, 0.16 + m.name.length * 0.034));
      const label = kit.text({ text: m.name + (ghost ? "\n(hidden)" : ""), w: lw, h: ghost ? 0.3 : 0.19, px: Math.round(512 * lw), size: 56, color: ghost ? "#dfe8ff" : "#2b1a0c",
        bg: ghost ? "rgba(30,40,70,.78)" : "rgba(240,226,196,.95)", radius: 14 });
      label.mesh.material.transparent = true;
      label.mesh.material.depthWrite = false;
      label.mesh.material.clippingPlanes = clip;
      label.mesh.renderOrder = 2;
      g.add(label.mesh);
      const top = (model.userData.h || 0.25) * PIECE;
      label.mesh.position.set(0, top + 0.2, 0);
      g.traverse(o => { if (o.isMesh) { o.castShadow = !mobile && !ghost; o.receiveShadow = !ghost; } });
      label.mesh.castShadow = false;
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * PIECE, 0.15 * PIECE, top + 0.3, 8), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = (top + 0.3) / 2;
      g.add(hit);
      const p = { m, g, ghost, label, kind, h: top + 0.4, rise: null, sink: null, hit, lw, lh: ghost ? 0.3 : 0.19, hover: false, crowded: false, risenAt: 0 };
      // in table view a press might be the start of a drag across the map, so there the click is worked out on release
      // (tablePointer below); standing in the room it opens straight away
      kit.click(hit, () => { if (!st.viewing) openPlace(p.m.id); });
      kit.hover(hit, h => { p.hover = !!h; });
      placeAt(p);
      placeRoot.add(g);
      return p;
    }
    function dropPlace(p) {
      placeRoot.remove(p.g);
      const R = engine && engine.room;
      if (R) { R.clicks = R.clicks.filter(c => c.mesh !== p.hit); R.hovers = R.hovers.filter(c => c.mesh !== p.hit); }
      p.g.traverse(o => {
        if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
        if (o === p.label.mesh || o === p.hit) { o.material.map && o.material.map.dispose(); o.material.dispose(); }
      });
    }
    function clearPlaces() { for (const p of places.values()) dropPlace(p); places.clear(); for (const d of dust.splice(0)) dropDust(d); }

    // Bring the table in line with the campaign: new places rise, revealed ghosts become real, gone ones sink.
    function syncPlaces() {
      const S = st.S, w = S && S.world;
      const marks = w && w.img ? w.marks || [] : [];
      const dm = !!(S && S.dm);
      const want = new Map();
      for (const m of marks) {
        const shown = dm ? !!m.shown : true;
        if (!shown && !(dm && st.ghosts)) continue;
        want.set(m.id, { m, ghost: !shown });
      }
      let delay = 0;
      for (const [id, p] of places) {
        const w2 = want.get(id);
        if (!w2) { if (!p.sink) { p.sink = { t: 0 }; p.rise = null; } continue; }
        const kindNow = lookOf(w2.m);
        if (p.ghost !== w2.ghost || kindNow !== p.kind || p.m.name !== w2.m.name) {
          const becameReal = p.ghost && !w2.ghost;
          dropPlace(p);
          const np = makePlace(w2.m, w2.ghost);
          places.set(id, np);
          if (becameReal) { startRise(np, 0); seen.add(id); }
        } else { p.m = w2.m; placeAt(p); if (p.sink) { p.sink = null; p.g.position.y = 0; } }
      }
      for (const [id, w2] of want) {
        if (places.has(id) && !places.get(id).sink) continue;
        if (places.has(id)) dropPlace(places.get(id));
        const p = makePlace(w2.m, w2.ghost);
        places.set(id, p);
        if (!w2.ghost && !seen.has(id)) {                   // a place you haven't seen rise yet
          startRise(p, delay);
          delay += st.first ? 0.45 : 0.25;
          seen.add(id);
        }
      }
      saveSeen();
      st.first = false;
      updateHere();
      drawRoute();
      legend.redraw();
    }
    function startRise(p, delay) {
      p.rise = { t: -delay, dusted: false };
      p.risenAt = performance.now() / 1000 + delay;       // just-found places win when names crowd each other
      p.g.position.y = -p.h;
      p.label.mesh.visible = false;
    }
    function updateHere() {
      const S = st.S;
      const marks = (S && S.world && S.world.marks) || [];
      let here = marks.find(m => S.dm ? m.sc && m.sc === S.active : m.here);
      // the party is somewhere that isn't on the world map (a side scene): the banner stays at the last place they were
      const trail = (S && S.world && S.world.trail) || [];
      if (!here && trail.length) here = marks.find(m => m.id === trail[trail.length - 1]);
      const p = here && places.get(here.id);
      partyFlag.visible = !!p && !p.ghost;
      if (p) partyFlag.userData.target = p;
    }

    // the party's banner: a gold pennant beside the place the party is at
    const partyFlag = new THREE.Group();
    {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.95, 6), M.gold);
      pole.position.y = 0.475;
      partyFlag.add(pole);
      const cloth = new THREE.Mesh(pennantGeo(THREE), new THREE.MeshStandardMaterial({ color: "#d8a630", side: THREE.DoubleSide, roughness: 0.7, emissive: "#6b4a10", emissiveIntensity: 0.25 }));
      cloth.position.set(0.006, 0.93, 0);
      cloth.scale.setScalar(1.7);
      partyFlag.add(cloth);
      partyFlag.userData.cloth = cloth;
      const ringM = new THREE.Mesh(new THREE.RingGeometry(0.15 * PIECE, 0.17 * PIECE, 48), new THREE.MeshBasicMaterial({ color: "#ffd36a", transparent: true, opacity: 0.75, depthWrite: false }));
      ringM.rotation.x = -Math.PI / 2;
      ringM.position.y = 0.004;
      partyFlag.add(ringM);
      partyFlag.userData.ring = ringM;
      partyFlag.visible = false;
      kit.add(unbaked(partyFlag));
    }

    // ---- The party's route ------------------------------------------------------------------------------------------
    // The server keeps the places the party has been to, in order (world.trail; players only get the stops they can see).
    // It's inked on a see-through sheet lying on the map: a dashed line from stop to stop, bent a little like a hand drawn
    // one, with a small arrowhead halfway along each leg so you can read which way they went. Nothing on it moves.
    const routeCanvas = document.createElement("canvas");
    const routeTex = new THREE.CanvasTexture(routeCanvas);
    routeTex.colorSpace = THREE.SRGBColorSpace;
    routeTex.anisotropy = mobile ? 2 : 4;
    // lit the same way as the map under it, so the ink doesn't stand out brighter or darker than the drawing it's on
    const routeMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({
      map: routeTex, color: "#b0aaa0", emissive: "#ffffff", emissiveMap: routeTex, emissiveIntensity: 0.2, roughness: 0.92,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    routeMesh.rotation.x = -Math.PI / 2;
    routeMesh.position.set(0, TOP + 0.002, 0);
    routeMesh.renderOrder = 1;
    routeMesh.visible = false;
    kit.add(unbaked(routeMesh));
    function routeStops() {
      const w = st.S && st.S.world;
      if (!w || !w.img) return [];
      const byId = new Map((w.marks || []).map(m => [m.id, m]));
      return (w.trail || []).map(id => byId.get(id)).filter(Boolean);
    }
    function drawRoute() {
      const stops = routeStops();
      routeMesh.visible = st.route && stops.length > 1;
      if (!routeMesh.visible) return;
      routeMesh.scale.set(st.mw, st.md, 1);
      const W = 2048, H = Math.max(256, Math.round(W * st.md / st.mw));
      if (routeCanvas.width !== W || routeCanvas.height !== H) { routeCanvas.width = W; routeCanvas.height = H; }
      const c = routeCanvas.getContext("2d");
      c.clearRect(0, 0, W, H);
      const px = W / st.mw;                                   // canvas pixels per metre of table
      const gap = 0.15 * PIECE * px;                          // stop the line at the edge of each place's round base
      c.lineCap = "round";
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1], b = stops[i];
        const ax = a.x * W, ay = a.y * H, bx = b.x * W, by = b.y * H;
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
        if (len < gap * 2.2) continue;                        // two stops on top of each other: no room for a line
        // bend each leg a little to one side; there and back again bend opposite ways, so the two lines don't overlap
        const nx = -dy / len, ny = dx / len, bend = len * 0.12 * (hashOf(a.id + b.id) % 2 ? 1 : -1) * (a.id < b.id ? 1 : -1);
        const qx = (ax + bx) / 2 + nx * bend, qy = (ay + by) / 2 + ny * bend;
        // where the curve leaves a's base and reaches b's (worked out along the curve, close enough for short gaps)
        const t0 = gap / len, t1 = 1 - gap / len;
        const at = t => [(1 - t) * (1 - t) * ax + 2 * (1 - t) * t * qx + t * t * bx, (1 - t) * (1 - t) * ay + 2 * (1 - t) * t * qy + t * t * by];
        const recent = i >= stops.length - 3;                 // the last few legs are inked darker than the old ones
        c.strokeStyle = recent ? "rgba(88,38,14,.92)" : "rgba(88,38,14,.55)";
        c.lineWidth = W * 0.0042;
        c.setLineDash([W * 0.011, W * 0.008]);
        c.beginPath();
        const steps = 32;
        for (let k = 0; k <= steps; k++) { const [x, y] = at(t0 + (t1 - t0) * k / steps); k ? c.lineTo(x, y) : c.moveTo(x, y); }
        c.stroke();
        // the arrowhead, halfway, pointing along the curve
        c.setLineDash([]);
        const [mx, my] = at(0.5), [fx, fy] = at(0.53), ang = Math.atan2(fy - my, fx - mx), s2 = W * 0.011;
        c.fillStyle = c.strokeStyle;
        c.beginPath();
        c.moveTo(mx + Math.cos(ang) * s2, my + Math.sin(ang) * s2);
        c.lineTo(mx + Math.cos(ang + 2.5) * s2, my + Math.sin(ang + 2.5) * s2);
        c.lineTo(mx + Math.cos(ang - 2.5) * s2, my + Math.sin(ang - 2.5) * s2);
        c.closePath(); c.fill();
      }
      routeTex.needsUpdate = true;
    }

    // dust puffing out round a place as it comes up through the table
    const dustTex = softDot(THREE);
    function puff(x, z) {
      const n = mobile || low ? 10 : 22;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3), vel = [];
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, s = 0.12 + Math.random() * 0.2;
        pos.set([x, TOP + 0.01, z], i * 3);
        vel.push([Math.cos(a) * s, 0.05 + Math.random() * 0.12, Math.sin(a) * s]);
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      const mat = new THREE.PointsMaterial({ map: dustTex, size: 0.09, color: "#d9c19a", transparent: true, opacity: 0.7, depthWrite: false });
      const pts = new THREE.Points(geo, mat);
      kit.add(unbaked(pts));
      dust.push({ pts, vel, t: 0 });
    }
    function dropDust(d) { kit.root.remove(d.pts); d.pts.geometry.dispose(); d.pts.material.dispose(); }

    // ---- Clicking a place -------------------------------------------------------------------------------------------
    // Players: the place's name, whether the party is there or has been, and the DM's note about it.
    // The DM: everything about the place in one window: reveal or hide it, send the party there, and change it (its
    // name, the scene it leads to, what it looks like on the table, the note players read, where it sits).
    const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
    function openPlace(id) {
      const S = st.S;
      const m = S && S.world && (S.world.marks || []).find(x => x.id === id);
      if (!m) return;
      const dm = !!S.dm;
      const here = dm ? m.sc && m.sc === S.active : m.here;
      const trail = S.world.trail || [];
      const visits = trail.filter(t => t === id).length;
      const beenText = here ? (visits > 1 ? `This is the party's visit number ${visits} here.` : "")
        : visits ? `The party has been here${visits > 1 ? ` ${visits} times` : ""}.` : "";
      const been = beenText ? `<p class="muted small" style="margin:0 0 8px">${beenText}</p>` : "";
      const about = m.about ? `<p class="mr-about">${esc(m.about).replace(/\n/g, "<br>")}</p>` : "";
      if (!dm) {
        // (the panel puts its title through esc itself: passing an escaped name showed "&#39;" for an apostrophe)
        kit.panel({ title: m.name, html: (here ? `<p class="mr-here">The party is here.</p>` : "") + about + (about ? "" : `<p class="muted" style="margin:0 0 6px">Your party has found this place.</p>`) + been });
        return;
      }
      const sc = m.sc ? (S.scenes || []).find(x => x.id === m.sc) : null;
      const guess = kindOf(m.name);
      const lookOpts = `<option value="">Guess from the name (${esc((LOOKS.find(l => l[0] === guess) || [, guess])[1].toLowerCase())})</option>` +
        LOOKS.map(([k, n]) => `<option value="${k}"${m.look === k ? " selected" : ""}>${n}</option>`).join("");
      const scOpts = `<option value="">No scene</option>` + (S.scenes || []).map(x => `<option value="${esc(x.id)}"${x.id === m.sc ? " selected" : ""}>${esc(x.name)}</option>`).join("");
      const html = `
        ${here ? `<p class="mr-here">The party is here.</p>` : ""}${been}
        <p class="muted" style="margin:0 0 10px">${m.shown ? "The players can see this place." : "Hidden: only you can see it. Revealing it makes it rise out of the table for everyone, and it shows up on their world map in Tabletop."}</p>
        <div class="mr-acts" style="margin-bottom:12px">
          ${m.shown ? `<button type="button" class="btn ghost" data-do="hide">Hide it again</button>` : `<button type="button" class="btn primary" data-do="show">Reveal to the players</button>`}
          ${sc && !here ? `<button type="button" class="btn" data-do="go">Take the party there</button>` : ""}
          <button type="button" class="btn ghost" data-do="move">Move it</button>
        </div>
        <form class="mr-form" data-form>
          <label>Name<input name="name" maxlength="40" value="${esc(m.name)}" required></label>
          <label>Leads to the scene<select name="sc">${scOpts}</select></label>
          <label>Looks like<select name="look">${lookOpts}</select></label>
          <label>What the players read when they click it <small>(optional, up to 300 letters)</small>
            <textarea name="about" rows="3" maxlength="300" placeholder="A walled library-fortress on a cliff above the sea.">${esc(m.about || "")}</textarea></label>
          ${m.text ? `<details class="mr-notes"><summary>Your notes (only you see these)</summary><p>${esc(m.text).replace(/\n/g, "<br>")}</p></details>` : ""}
          <div class="mr-acts"><button type="submit" class="btn primary">Save</button><span style="flex:1"></span>
            <button type="button" class="btn danger" data-do="del">Remove from the map</button></div>
        </form>`;
      const pnl = kit.panel({ title: m.name, html });
      pnl.el.addEventListener("click", e => {
        const b = e.target.closest("[data-do]");
        if (!b) return;
        const d = b.dataset.do;
        // two steps for the ones that change things for everyone at once
        if ((d === "go" || d === "del") && !b.dataset.sure) {
          b.dataset.sure = "1";
          b.textContent = d === "go" ? `Yes, everyone goes to ${sc.name}` : "Yes, remove it";
          return;
        }
        if (d === "move") { startMove(id); pnl.close(); return; }
        if (d === "go") send("mark_go", { id });
        else if (d === "del") send("mark_del", { id });
        else send("mark_edit", { id, set: { shown: d === "show" } });
        pnl.close();
      });
      pnl.el.querySelector("[data-form]").addEventListener("submit", e => {
        e.preventDefault();
        const f = new FormData(e.target);
        const name = String(f.get("name") || "").trim() || m.name;
        send("mark_edit", { id, set: { name, sc: f.get("sc") || "", look: f.get("look") || "", about: String(f.get("about") || "") } });
        pnl.close();
      });
    }
    // DM: click an empty spot on the map (table view) to put a new place there. It starts hidden, like in Tabletop.
    function addPlaceAt(x, y) {
      const S = st.S;
      const scOpts = `<option value="">No scene</option>` + (S.scenes || []).map(v => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join("");
      const pnl = kit.panel({ title: "A new place", html: `
        <form class="mr-form" data-form>
          <label>Name<input name="name" maxlength="40" required placeholder="What is it called?"></label>
          <label>Leads to the scene<select name="sc">${scOpts}</select></label>
          <label>Looks like<select name="look"><option value="">Guess from the name</option>${LOOKS.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></label>
          <label class="mr-check"><input type="checkbox" name="hidden" checked> Hidden from the players for now</label>
          <div class="mr-acts"><button type="submit" class="btn primary">Put it on the map</button></div>
        </form>` });
      const form = pnl.el.querySelector("[data-form]");
      setTimeout(() => form.elements.name.focus(), 50);
      form.addEventListener("submit", e => {
        e.preventDefault();
        const f = new FormData(form);
        const name = String(f.get("name") || "").trim();
        if (!name) return;
        send("mark_add", { x, y, name, sc: f.get("sc") || "", look: f.get("look") || "", shown: !f.get("hidden") });
        pnl.close();
      });
    }
    // DM: "Move it" waits for the next click on the map
    function startMove(id) {
      st.moving = id;
      if (!st.viewing) tableView();
      const m = st.S.world.marks.find(x => x.id === id);
      kit.toast(`Click the map where ${m ? m.name : "it"} goes. Esc to stop.`, 5000);
      updateHud();
    }

    // ---- The connection to the campaign --------------------------------------------------------------------------
    function connect() {
      disconnect();
      if (!st.slug || !st.here) return;
      st.loading = true; st.error = ""; st.S = null; st.first = true;
      loadSeen();
      paintPlaceholder();
      const sock = kit.live.connect();
      st.socket = sock;
      const slug = st.slug;
      sock.on("connect", () => {
        sock.timeout(8000).emit("join", { playerId: kit.live.playerId(), name: kit.live.name() || kit.me().name || "Player", room: "c:" + slug }, (err, res) => {
          if (st.socket !== sock) return;
          if (err) { st.error = "Can't reach the game server. Retrying…"; paintPlaceholder(); return; }
          if (res && res.error) { st.error = "That campaign couldn't be opened. It may have been deleted."; st.loading = false; paintPlaceholder(); updateHud(); }
        });
      });
      sock.on("connect_error", () => { if (st.socket === sock && !st.S) { st.error = "Can't reach the game server. Retrying…"; paintPlaceholder(); } });
      sock.on("state", s => { if (st.socket === sock) onState(s); });
    }
    function disconnect() {
      if (st.socket) { try { st.socket.disconnect(); } catch { /* gone */ } }
      st.socket = null;
      st.S = null;
      st.img = ""; st.imgErr = "";
      clearPlaces();
      partyFlag.visible = false;
      useTexture(null);
    }
    function send(type, data) {
      if (!st.socket) return;
      st.socket.timeout(10000).emit("action", { type, ...data }, (err, res) => {
        if (err) kit.toast("The game server didn't answer.");
        else if (res && res.error) kit.toast(res.error, 4000);
      });
    }
    function onState(s) {
      const was = st.S;
      st.S = s;
      st.loading = false; st.error = "";
      if (s.deleted) { st.error = "This campaign was deleted."; }
      const w = s.world;
      if (was && was.world && !w && !s.dm) kit.toast("The DM closed the world map.");
      // tell people when a place they're seeing for the first time comes up (not on the first look)
      if (was && w) {
        const before = new Set(((was.world && was.world.marks) || []).filter(m => s.dm ? m.shown : true).map(m => m.id));
        const fresh = (w.marks || []).filter(m => (s.dm ? m.shown : true) && !before.has(m.id));
        if (fresh.length === 1) kit.toast(`${fresh[0].name} rises on the map.`, 4000);
        else if (fresh.length > 1) kit.toast(`${fresh.length} new places rise on the map.`, 4000);
        if (fresh.length) window.AceFX?.sound?.("chime");
      }
      showPicture(w && w.img ? w.img : "");
      if (!w || !w.img) paintPlaceholder();
      syncPlaces();
      updateHud();
    }

    // ---- Picking the campaign (shared by everyone in the room) ------------------------------------------------------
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
      store.set("ace-map-camp", slug);
      if (announce) kit.net.send("mr-camp", { slug, by: kit.me().name || "" });
      if (st.here) connect();
      updateHud();
    }
    function defaultCamp() {
      if (!st.camps.length) return "";
      for (const k of ["ace-map-camp", "ace-tt3-camp"]) {
        const saved = store.get(k);
        if (saved && st.camps.some(c => c.slug === saved)) return saved;
      }
      return [...st.camps].sort((a, b) => (b.online || 0) - (a.online || 0) || (b.updated || 0) - (a.updated || 0))[0].slug;
    }
    async function pickCampaign() {
      await loadCamps();
      const rows = st.camps.map(c => `<li${c.slug === st.slug ? ' class="on"' : ""}><div><b>${esc(c.name)}</b><small>${c.scenes} scene${c.scenes === 1 ? "" : "s"}${c.online ? ` · ${c.online} playing now` : ""}</small></div>
        <button type="button" class="btn ${c.slug === st.slug ? "ghost" : "primary"}" data-slug="${esc(c.slug)}">${c.slug === st.slug ? "On the table" : "Put on the table"}</button></li>`).join("");
      const p = kit.panel({ title: "Campaign on the table",
        html: `<p class="muted" style="margin:0 0 10px">Everyone in this room sees the world map of the campaign you put on the table. You see it as you would in Tabletop: players see the places they've found, the DM sees everything.</p>
          ${st.online === false ? `<p>The game server is off right now, so campaigns can't be opened.</p>`
          : st.camps.length ? `<ul class="mr-camps">${rows}</ul>` : `<p>No campaigns yet.</p>`}` });
      p.el.addEventListener("click", e => {
        const b = e.target.closest("[data-slug]");
        if (b) { setCamp(b.dataset.slug, true); p.close(); }
      });
    }
    kit.net.on("mr-ask", () => { if (st.slug && st.here) kit.net.send("mr-camp", { slug: st.slug }); });
    kit.net.on("mr-camp", d => {
      if (!d || !d.slug || d.slug === st.slug) return;
      const had = !!st.slug;
      setCamp(d.slug, false);
      if (had && d.by) kit.toast(`${d.by} put ${campName()} on the table.`, 4000);
    });

    // ---- Table view ------------------------------------------------------------------------------------------------
    // Looking down at the map. It starts framed so the whole map fits between the top bar and the bar at the bottom;
    // scroll (or pinch) to zoom in on a corner of the world, drag to slide across it, double-click to zoom in on a spot.
    // Keys: + and - zoom, the arrow keys slide, 0 shows the whole map again. A click (not a drag) on a place opens it; the
    // DM can click an empty spot to put a new place there.
    const FOV = 50, upY = new THREE.Vector3(0, 1, 0);
    const tablePlane = new THREE.Plane(upY, -TOP), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    // the part of the screen the map can use: under the top bar, above the bar at the bottom (on phones the bar is at the top)
    function freeArea() {
      let top = 64, bottom = innerHeight - 12;
      if (hud) {
        const r = hud.getBoundingClientRect();
        if (r.top > innerHeight / 2) bottom = Math.min(bottom, r.top - 8); else top = Math.max(top, r.bottom + 8);
      }
      return { top, bottom, h: Math.max(120, bottom - top) };
    }
    // How far up the camera goes to fit the whole map, and with what field of view. It stays under the ceiling beams
    // (a tall narrow window would otherwise put it up in the roof): when it can't go higher it widens its view instead.
    const CAM_TOP = H - 0.9;
    function fit() {
      const fa = freeArea(), aspect = innerWidth / innerHeight;
      const needH = (st.md / 2 + 0.12) / (fa.h / innerHeight), needW = (st.mw / 2 + 0.12) / (aspect * (innerWidth - 24) / innerWidth);
      const need = Math.max(needH, needW) * 1.06;            // a little extra: the near edge looks bigger with the camera leaning back
      let d = need / Math.tan(FOV * Math.PI / 360), fov = FOV;
      const dMax = (CAM_TOP - TOP) / Math.cos(TILT);
      if (d > dMax) { d = dMax; fov = Math.min(115, 2 * Math.atan(need / d) * 180 / Math.PI); }
      return { d, fov };
    }
    const fitDist = () => fit().d;
    const perPx = d => 2 * d * Math.tan(fit().fov * Math.PI / 360) / innerHeight;
    function clampView() {
      const tv = st.tv;
      tv.k = Math.max(1, Math.min(ZOOM_MAX, tv.k));
      const sx = st.mw / 2 * (1 - 1 / tv.k) + 0.1, sz = st.md / 2 * (1 - 1 / tv.k) + 0.1;   // don't slide off the map
      tv.cx = Math.max(-sx, Math.min(sx, tv.cx));
      tv.cz = Math.max(-sz, Math.min(sz, tv.cz));
    }
    function viewSpot() {
      clampView();
      const tv = st.tv, d = fitDist() / tv.k, fa = freeArea();
      // put the middle of the map view in the middle of the free part of the screen, not the middle of the whole screen
      const off = ((fa.top + fa.bottom) / 2 - innerHeight / 2) * perPx(d);
      const lz = tv.cz - off;
      return { x: tv.cx, y: TOP + d * Math.cos(TILT), z: lz + d * Math.sin(TILT), look: [tv.cx, TOP, lz], fov: fit().fov };
    }
    function showChandelier(on) { for (const o of chandelier) if (o) o.visible = on; }
    function applyView() {
      if (!st.viewing) return;
      if (st.viewing.move) st.viewing.move(viewSpot());
      updateHud();
    }
    function tableView() {
      if (st.viewing) { st.viewing.release(); st.viewing = null; st.moving = null; showChandelier(true); updateHud(); return; }
      st.tv = { cx: 0, cz: 0, k: 1 };
      st.viewing = kit.focus({ ...viewSpot(), onExit: () => { st.viewing = null; st.moving = null; showChandelier(true); updateHud(); } });
      showChandelier(false);
      updateHud();
    }
    function zoomAt(factor, px, py) {
      const tv = st.tv, k0 = tv.k, k1 = Math.max(1, Math.min(ZOOM_MAX, k0 * factor));
      if (k1 === k0) return;
      const p = px === undefined ? null : tablePoint(px, py);
      if (p) {                                           // keep the spot under the pointer where it is
        tv.cx = p.x + (tv.cx - p.x) * k0 / k1;
        tv.cz = p.z + (tv.cz - p.z) * k0 / k1;
      }
      tv.k = k1;
      applyView();
    }
    function slide(dxPx, dyPx) {
      const d = fitDist() / st.tv.k, m = perPx(d);
      st.tv.cx -= dxPx * m;
      st.tv.cz -= dyPx * m / Math.cos(TILT);
      applyView();
    }
    // the point on the table under a screen position (null if it's off the table)
    function tablePoint(px, py) {
      const cam = engine && engine.camera;
      if (!cam) return null;
      const r = engine.renderer.domElement.getBoundingClientRect();
      ndc.set((px - r.left) / r.width * 2 - 1, -(py - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const v = ray.ray.intersectPlane(tablePlane, new THREE.Vector3());
      return v && Math.abs(v.x) <= st.mw / 2 + 0.3 && Math.abs(v.z) <= st.md / 2 + 0.3 ? v : null;
    }
    // what a click in table view landed on: a place (the nearest one under the pointer), else a spot on the map
    function tableClick(px, py) {
      const cam = engine && engine.camera;
      if (!cam) return;
      const r = engine.renderer.domElement.getBoundingClientRect();
      ndc.set((px - r.left) / r.width * 2 - 1, -(py - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ndc, cam);
      let best = null;
      for (const p of places.values()) {
        if (p.sink || (p.rise && p.rise.t < RISE * 0.6)) continue;
        const h = ray.intersectObject(p.hit, false)[0];
        if (h && (!best || h.distance < best.d)) best = { p, d: h.distance };
      }
      const S = st.S, dm = !!(S && S.dm);
      const v = tablePoint(px, py);
      const onMap = v && Math.abs(v.x) <= st.mw / 2 && Math.abs(v.z) <= st.md / 2;
      const spot = onMap ? { x: +(v.x / st.mw + 0.5).toFixed(4), y: +(v.z / st.md + 0.5).toFixed(4) } : null;
      if (st.moving) {                                  // DM moving a place: this click is where it goes
        const id = st.moving;
        if (spot) { st.moving = null; send("mark_edit", { id, set: spot }); updateHud(); }
        else kit.toast("That's off the map. Click on the map where it goes.");
        return;
      }
      if (best) { openPlace(best.p.m.id); return; }
      if (dm && spot && S.world && S.world.img) addPlaceAt(spot.x, spot.y);
    }
    // the pointer in table view: drags slide the map, two fingers pinch-zoom, a press that doesn't move is a click
    const ptrs = new Map();
    let gesture = null;
    function onPtrDown(e) {
      if (!st.viewing || !st.here || (e.pointerType === "mouse" && e.button !== 0)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) gesture = { x0: e.clientX, y0: e.clientY, moved: false, pinch: false };
      else if (gesture) { gesture.pinch = true; gesture.moved = true; }
    }
    function onPtrMove(e) {
      const q = ptrs.get(e.pointerId);
      if (!q || !st.viewing || !gesture) return;
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], before = Math.hypot(a.x - b.x, a.y - b.y);
        q.x = e.clientX; q.y = e.clientY;
        const [a2, b2] = [...ptrs.values()], after = Math.hypot(a2.x - b2.x, a2.y - b2.y);
        if (before > 10) zoomAt(after / before, (a2.x + b2.x) / 2, (a2.y + b2.y) / 2);
        return;
      }
      const dx = e.clientX - q.x, dy = e.clientY - q.y;
      q.x = e.clientX; q.y = e.clientY;
      if (!gesture.moved && Math.hypot(e.clientX - gesture.x0, e.clientY - gesture.y0) < 6) return;
      gesture.moved = true;
      if (!gesture.pinch) slide(dx, dy);
    }
    function onPtrUp(e) {
      if (!ptrs.delete(e.pointerId)) return;
      if (ptrs.size || !gesture) return;
      const g = gesture;
      gesture = null;
      if (!g.moved && st.viewing && !document.querySelector(".panel-wrap")) tableClick(e.clientX, e.clientY);
    }
    function onWheel(e) {
      if (!st.viewing || !st.here) return;
      e.preventDefault();
      e.stopImmediatePropagation();                       // the Hangout's own wheel zooms the walking camera
      zoomAt(Math.pow(1.0018, -e.deltaY), e.clientX, e.clientY);
    }
    function onDbl(e) { if (st.viewing && st.here) zoomAt(2, e.clientX, e.clientY); }
    function onResize() { if (st.viewing) applyView(); }
    function listen(on) {
      const el = engine && engine.renderer && engine.renderer.domElement;
      if (!el) return;
      const f = on ? "addEventListener" : "removeEventListener";
      el[f]("pointerdown", onPtrDown);
      window[f]("pointermove", onPtrMove);
      window[f]("pointerup", onPtrUp);
      window[f]("pointercancel", onPtrUp);
      el[f]("wheel", onWheel, { capture: true, passive: false });
      el[f]("dblclick", onDbl);
      window[f]("resize", onResize);
    }
    function onKey(e) {
      if (!st.here || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = document.activeElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (document.querySelector(".panel-wrap:not([hidden])")) return;
      const k = e.key.toLowerCase();
      if (k === "v") { e.preventDefault(); tableView(); return; }
      if (!st.viewing) return;
      if (k === "escape" && st.moving) { st.moving = null; updateHud(); kit.toast("Not moving it."); e.stopImmediatePropagation(); return; }
      if (k === "+" || k === "=") zoomAt(1.4);
      else if (k === "-" || k === "_") zoomAt(1 / 1.4);
      else if (k === "0") { st.tv = { cx: 0, cz: 0, k: 1 }; applyView(); }
      else if (k.startsWith("arrow")) slide(k === "arrowleft" ? 90 : k === "arrowright" ? -90 : 0, k === "arrowup" ? 90 : k === "arrowdown" ? -90 : 0);
      else return;
      e.preventDefault();
    }
    kit.click(mapMesh, () => { if (!st.viewing) tableView(); });

    // ---- The route window: show or hide the line; the DM can take the last stop off or start the route again --------
    function openRoute() {
      const S = st.S, dm = !!(S && S.dm);
      const stops = routeStops();
      const list = stops.length ? `<ol class="mr-route">${stops.map((m, i) => `<li${i === stops.length - 1 ? ' class="on"' : ""}>${esc(m.name)}</li>`).join("")}</ol>`
        : `<p class="muted">No route yet. Each time the party arrives at a scene that a place on the map leads to, that place goes on the route.</p>`;
      const pnl = kit.panel({ title: "The party's route", html: `
        <label class="mr-check" style="margin-bottom:10px"><input type="checkbox" data-show ${st.route ? "checked" : ""}> Draw the route on the map</label>
        ${list}
        ${dm && stops.length ? `<div class="mr-acts" style="margin-top:12px"><button type="button" class="btn ghost" data-do="undo">Take off the last stop</button>
          <button type="button" class="btn danger" data-do="clear">Start the route again</button></div>` : ""}` });
      pnl.el.addEventListener("change", e => {
        if (!e.target.matches("[data-show]")) return;
        st.route = e.target.checked;
        store.set("ace-map-route", st.route ? "1" : "0");
        drawRoute();
        updateHud();
      });
      pnl.el.addEventListener("click", e => {
        const b = e.target.closest("[data-do]");
        if (!b) return;
        if (b.dataset.do === "clear" && !b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Yes, wipe the whole route"; return; }
        send(b.dataset.do === "undo" ? "trail_undo" : "trail_clear", {});
        pnl.close();
      });
    }

    // ---- The bar at the bottom ---------------------------------------------------------------------------------------
    let hud = null;
    function makeHud() {
      css();
      hud = document.createElement("div");
      hud.className = "mr-hud";
      hud.innerHTML = `
        <button type="button" class="mr-camp" data-a="camp" title="Change the campaign on the table"><small>Campaign</small><b data-name>…</b></button>
        <button type="button" class="mr-btn" data-a="view" title="Look down at the map (V)"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><span>Table view</span><kbd>V</kbd></button>
        <button type="button" class="mr-btn" data-a="whole" hidden title="Show the whole map again (0)"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span>Whole map</span></button>
        <button type="button" class="mr-btn" data-a="route" hidden title="The party's route across the map"><svg viewBox="0 0 24 24"><circle cx="5" cy="18" r="2"/><circle cx="19" cy="6" r="2"/><path d="M7 17c4-1 2-6 6-7s3-3 4-3" stroke-dasharray="2.5 2.5"/></svg><span>Route</span></button>
        <button type="button" class="mr-btn" data-a="ghosts" data-dm hidden title="Show the places the players haven't found (only on your screen)"><svg viewBox="0 0 24 24"><path d="M5 21V10a7 7 0 0 1 14 0v11l-2.5-2-2.3 2-2.2-2-2.2 2-2.3-2z"/><circle cx="9.5" cy="10" r="1"/><circle cx="14.5" cy="10" r="1"/></svg><span>Hidden places</span></button>
        <button type="button" class="mr-btn primary" data-a="open" data-dm hidden title="Let the players see the world map (here and in Tabletop)"><svg viewBox="0 0 24 24"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg><span>Open the map to players</span></button>
        <p class="mr-tip" data-tip></p>`;
      document.body.appendChild(hud);
      hud.addEventListener("click", e => {
        const a = e.target.closest("[data-a]");
        if (!a) return;
        if (a.dataset.a === "camp") pickCampaign();
        if (a.dataset.a === "view") tableView();
        if (a.dataset.a === "whole") { st.tv = { cx: 0, cz: 0, k: 1 }; applyView(); }
        if (a.dataset.a === "route") openRoute();
        if (a.dataset.a === "ghosts") { st.ghosts = !st.ghosts; store.set("ace-map-ghosts", st.ghosts ? "1" : "0"); syncPlaces(); updateHud(); }
        if (a.dataset.a === "open") send("world_open", { open: true });
        a.blur();
      });
      updateHud();
    }
    function updateHud() {
      if (!hud) return;
      const S = st.S, dm = !!(S && S.dm);
      hud.querySelector("[data-name]").textContent = st.slug ? campName() : st.online === false ? "Server off" : "Pick one";
      hud.querySelector('[data-a="view"]').classList.toggle("on", !!st.viewing);
      const gb = hud.querySelector('[data-a="ghosts"]');
      gb.hidden = !dm || !(S.world && S.world.img);
      gb.classList.toggle("on", st.ghosts);
      hud.querySelector('[data-a="open"]').hidden = !dm || !S.world || S.world.open || !S.world.img;
      hud.querySelector('[data-a="whole"]').hidden = !st.viewing || st.tv.k < 1.05;
      const rb = hud.querySelector('[data-a="route"]');
      rb.hidden = !(S && S.world && S.world.img && (dm || (S.world.trail || []).length));
      rb.classList.toggle("on", st.route && routeStops().length > 1);
      const marks = (S && S.world && S.world.marks) || [];
      const found = dm ? marks.filter(m => m.shown).length : marks.length;
      const tip = !S || !S.world || !S.world.img ? ""
        : st.moving ? "Click the map where it goes"
        : st.viewing ? (dm ? "Scroll to zoom, drag to move. Click a place to change it, or an empty spot to add one." : "Scroll to zoom, drag to move. Click a place to read about it.")
        : dm ? `${found} of ${marks.length} place${marks.length === 1 ? "" : "s"} found. Click a place to reveal it.`
        : `${found} place${found === 1 ? "" : "s"} found`;
      const t = hud.querySelector("[data-tip]");
      t.textContent = tip;
      t.hidden = !tip;
    }
    // ---- The legend board ------------------------------------------------------------------------------------------
    function drawLegend(c, w, h) {
      c.fillStyle = "#e6d3ac"; c.fillRect(0, 0, w, h);
      parchment(c, w, h);
      if (EXPORT) { chartKey(c, w, h); return; }
      const S = st.S, dm = !!(S && S.dm);
      c.textAlign = "left"; c.fillStyle = INK;
      c.font = "700 92px Rajdhani, Georgia, serif";
      c.fillText(S ? S.camp.name.slice(0, 26) : "The Map Room", 60, 112);
      c.font = "italic 600 42px Georgia, serif"; c.fillStyle = "#6b4423";
      const marks = (S && S.world && S.world.img && S.world.marks) || [];
      const found = marks.filter(m => !dm || m.shown);
      c.fillText(!S ? (st.slug ? "Unrolling the map…" : "No campaign on the table yet") : !S.world ? "The world map is still closed." : `Places found: ${found.length}${dm ? ` of ${marks.length}` : ""}`, 62, 172);
      c.strokeStyle = "rgba(90,50,20,.45)"; c.lineWidth = 3; c.beginPath(); c.moveTo(60, 200); c.lineTo(w - 60, 200); c.stroke();
      const list = dm ? [...marks].sort((a, b) => (b.shown ? 1 : 0) - (a.shown ? 1 : 0)) : found;
      const stops = routeStops();
      const rows = stops.length > 1 ? 5 : 6, cols = list.length > rows ? 2 : 1, colW = (w - 120) / cols;
      list.slice(0, rows * cols).forEach((m, i) => {
        const x = 64 + Math.floor(i / rows) * colW, y = 272 + (i % rows) * 64;
        const here = dm ? m.sc && m.sc === S.active : m.here;
        const hid = dm && !m.shown;
        c.fillStyle = hid ? "rgba(70,90,140,.55)" : here ? "#b8860b" : "#5c3a1e";
        c.beginPath(); c.arc(x + 14, y - 15, 13, 0, 7); c.fill();
        c.font = `${hid ? "italic " : ""}600 48px Georgia, serif`;
        c.fillStyle = hid ? "rgba(60,70,100,.7)" : INK;
        const name = m.name.length > (cols > 1 ? 18 : 34) ? m.name.slice(0, cols > 1 ? 17 : 33) + "…" : m.name;
        c.fillText(name + (here ? "  ★" : ""), x + 42, y);
        if (hid) { const nw = c.measureText(name).width; c.font = "italic 32px Georgia, serif"; c.fillText("hidden", x + 56 + nw, y); }
      });
      if (list.length > rows * cols) { c.font = "italic 30px Georgia, serif"; c.fillStyle = "#6b4423"; c.fillText(`…and ${list.length - rows * cols} more`, 64, h - 40); }
      if (S && S.world && !list.length) { c.font = "italic 36px Georgia, serif"; c.fillStyle = "#6b4423"; c.fillText(dm ? "No places on the world map yet." : "Nothing found yet. Go explore!", 64, 260); }
      // the route, newest at the right; older stops drop off the left when it doesn't fit
      if (stops.length > 1) {
        c.font = "italic 600 34px Georgia, serif"; c.fillStyle = "#5c3a1e"; c.textAlign = "left";
        const names = stops.map(m => m.name.length > 22 ? m.name.slice(0, 21) + "…" : m.name);
        let from = 0, text = "";
        for (; from < names.length - 1; from++) {
          text = (from ? "… → " : "") + names.slice(from).join(" → ");
          if (c.measureText("Route: " + text).width < w - 128) break;
        }
        if (from === names.length - 1) text = "… → " + names[names.length - 1];
        c.fillText("Route: " + text, 64, h - 96);
      }
      c.textAlign = "right"; c.font = "600 28px Georgia, serif"; c.fillStyle = "rgba(90,55,25,.8)";
      c.fillText("★ the party is here", w - 64, h - 40);
    }

    // ---- Coming and going ----------------------------------------------------------------------------------------------
    kit.onEnter(async () => {
      if (EXPORT) return;                          // the export's table keeps its made-up chart (no campaign, no bar)
      st.here = true;
      window.addEventListener("keydown", onKey);
      listen(true);
      makeHud();
      paintPlaceholder();
      fitMap(placeholder.width / placeholder.height);
      const asked = st.askT = Date.now();
      kit.net.send("mr-ask", {});
      await loadCamps();
      paintPlaceholder();
      updateHud();
      setTimeout(() => {                              // nobody here said which campaign: pick the likeliest
        if (!st.here || st.askT !== asked) return;
        if (!st.slug) setCamp(defaultCamp(), false);
        else if (!st.socket) connect();
        paintPlaceholder();
        updateHud();
      }, 1200);
    });
    kit.onLeave(() => {
      st.here = false;
      window.removeEventListener("keydown", onKey);
      listen(false);
      ptrs.clear(); gesture = null; st.moving = null;
      if (st.viewing) { st.viewing.release(); st.viewing = null; }
      showChandelier(true);
      disconnect();
      if (hud) { hud.remove(); hud = null; }
    });

    const camPos = new THREE.Vector3(), camQ = new THREE.Quaternion(), lp = new THREE.Vector3();
    // Names that would sit on top of each other on screen: the most important one shows and the rest wait for hover.
    // Most important: the party's place, then places found most recently, then real places before the DM's ghosts.
    let declutterT = 0;
    function declutter(cam) {
      const here = partyFlag.visible ? partyFlag.userData.target : null;
      const list = [...places.values()].filter(p => !p.sink && (!p.rise || p.rise.t / RISE > 0.6));
      list.sort((a, b) => (b === here) - (a === here) || (a.ghost - b.ghost) || (b.risenAt - a.risenAt));
      const boxes = [], halfH = innerHeight / 2, halfW = innerWidth / 2;
      const t = Math.tan(cam.fov * Math.PI / 360);
      for (const p of list) {
        p.label.mesh.getWorldPosition(lp);
        const d = lp.distanceTo(camPos);
        lp.project(cam);
        if (lp.z > 1) { p.crowded = false; continue; }      // behind the camera: nothing to compare
        const k = p.labelK || 1, ppm = halfH / (d * t);          // screen pixels per metre at that distance
        const b = { x: (lp.x + 1) * halfW, y: (1 - lp.y) * halfH, w: p.lw * k * ppm / 2, h: p.lh * k * ppm / 2 };
        p.crowded = boxes.some(o => Math.abs(o.x - b.x) < o.w + b.w && Math.abs(o.y - b.y) < o.h + b.h);
        if (!p.crowded) boxes.push(b);
      }
    }
    kit.onFrame((dt, t) => {
      const cam = engine && engine.camera;
      if (cam) { cam.getWorldPosition(camPos); cam.getWorldQuaternion(camQ); }
      for (const [id, p] of places) {
        if (p.rise) {
          p.rise.t += dt;
          const k = Math.max(0, Math.min(1, p.rise.t / RISE));
          if (p.rise.t > 0 && !p.rise.dusted) { p.rise.dusted = true; puff(p.g.position.x, p.g.position.z); }
          p.g.position.y = -p.h * (1 - easeOut(k));
          if (k >= 1) { p.rise = null; p.g.position.y = 0; }
        } else if (p.sink) {
          p.sink.t += dt;
          const k = Math.min(1, p.sink.t / 1.4);
          p.g.position.y = -p.h * easeIn(k);
          if (k >= 1) { dropPlace(p); places.delete(id); }
        }
        // the name shows once the place is most of the way up, unless it's crowded out by a nearer name (hover shows it)
        const up = !p.rise || p.rise.t / RISE > 0.6;
        p.label.mesh.visible = up && (!p.crowded || p.hover);
        if (cam) {
          // the same size on screen from near or far: zoomed right in, a name the size of a hand would cover the map
          // (worked out for hidden names too: the crowding check below needs their size)
          p.label.mesh.getWorldPosition(lp);
          p.labelK = Math.max(0.15, Math.min(1.15, lp.distanceTo(camPos) / 5.5)) * (p.hover ? 1.25 : 1);
          if (p.label.mesh.visible) {
            p.label.mesh.quaternion.copy(camQ);   // turned to the screen, the right way up
            p.label.mesh.scale.setScalar(p.labelK);
          }
        }
      }
      declutterT -= dt;
      if (declutterT <= 0 && cam) { declutterT = 0.15; declutter(cam); }
      // dust settles slowly
      for (const d of [...dust]) {
        d.t += dt;
        const a = d.pts.geometry.attributes.position;
        for (let i = 0; i < d.vel.length; i++) {
          const v = d.vel[i];
          a.array[i * 3] += v[0] * dt; a.array[i * 3 + 1] += v[1] * dt; a.array[i * 3 + 2] += v[2] * dt;
          v[0] *= 1 - dt * 1.8; v[2] *= 1 - dt * 1.8; v[1] -= dt * 0.05;
        }
        a.needsUpdate = true;
        d.pts.material.opacity = 0.7 * Math.max(0, 1 - d.t / 2.2);
        if (d.t > 2.2) { dropDust(d); dust.splice(dust.indexOf(d), 1); }
      }
      // the party flag glides to where they are; its ring turns slowly
      if (partyFlag.visible && partyFlag.userData.target) {
        const p = partyFlag.userData.target, tx = p.g.position.x + 0.2 * PIECE, tz = p.g.position.z - 0.05;
        const k = Math.min(1, dt * 4);
        partyFlag.position.x += (tx - partyFlag.position.x) * k;
        partyFlag.position.z += (tz - partyFlag.position.z) * k;
        partyFlag.position.y = TOP + Math.min(0, p.g.position.y);
        partyFlag.userData.ring.position.x = -0.2 * PIECE; partyFlag.userData.ring.position.z = 0.05;
        partyFlag.userData.ring.rotation.z = t * 0.3;
        partyFlag.userData.cloth.rotation.y = Math.sin(t * 1.3) * 0.12;
      }
    });
    placeRoot.position.y = TOP;
    paintPlaceholder();
    fitMap(placeholder.width / placeholder.height);
    if (EXPORT) chartPieces();
    else kit.use({ x: 0, z: TD / 2 + 0.7, r: 1.4, label: "Look down at the map", onUse: () => tableView() });

    // the export's made-up chart: a few places standing on it where the chart draws them (CHART, see drawChart)
    function chartPieces() {
      const solidM = landmarkMats(THREE, null);
      for (const [kind, u, v, seed] of CHART.pieces) {
        const model = buildLandmark(THREE, kind, solidM, seed);
        // a rocky crag (a dodecahedron) would come out as a ball: a squat cone instead
        model.traverse(o => { if (o.isMesh && o.geometry.type === "DodecahedronGeometry") { o.geometry = new THREE.ConeGeometry(0.11, 0.07, 7); } });
        model.scale.setScalar(PIECE);
        model.position.y *= PIECE;
        const g = new THREE.Group();
        g.add(model);
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.13 * PIECE, 0.14 * PIECE, 0.025, 28), solidM.base);
        base.position.y = 0.0125;
        g.add(base);
        g.position.set((u - 0.5) * st.mw, 0, (v - 0.5) * st.md);
        placeRoot.add(g);
      }
    }

    // ---- Styles for the bar (once) -----------------------------------------------------------------------------------------
    function css() {
      if (document.getElementById("mr-css")) return;
      const s = document.createElement("style");
      s.id = "mr-css";
      s.textContent = `
.mr-hud{position:fixed;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;
  padding:7px;border-radius:16px;background:rgba(14,12,10,.86);border:1px solid rgba(200,155,60,.45);box-shadow:0 10px 30px rgba(0,0,0,.45);
  backdrop-filter:blur(8px);color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;width:max-content;max-width:calc(100vw - 20px);box-sizing:border-box}
.mr-hud button{font:inherit;color:inherit;cursor:pointer}
.mr-hud [hidden]{display:none}
.mr-camp{display:flex;flex-direction:column;align-items:flex-start;line-height:1.05;padding:5px 12px;border-radius:11px;border:1px solid rgba(200,155,60,.35);background:rgba(255,255,255,.04);max-width:200px}
.mr-camp small{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#c89b3c}
.mr-camp b{font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:176px}
.mr-btn{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;height:40px;padding:0 13px;border-radius:11px;border:1px solid rgba(200,155,60,.35);background:rgba(255,255,255,.05);font-size:16px;letter-spacing:.03em}
.mr-btn.primary{background:linear-gradient(#d9a843,#a8761f);color:#1d1006;border-color:#f0c463}
.mr-btn.on{background:rgba(200,155,60,.3)}
.mr-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.mr-btn kbd{font:700 11px system-ui;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.25);color:inherit;box-shadow:none;opacity:.8}
.mr-camp:hover,.mr-btn:hover{border-color:#f0c463}
.mr-tip{margin:0;padding:0 8px 0 4px;font-size:15px;color:#e0c48a;white-space:nowrap}
.mr-camps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;max-height:55vh;overflow:auto}
.mr-camps li{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08)}
.mr-camps li.on{border-color:#c89b3c}
.mr-camps li div{flex:1;display:flex;flex-direction:column;min-width:0}
.mr-camps small{opacity:.7}
.mr-here{margin:0 0 8px;color:#e9c46a;font-weight:700}
.mr-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.mr-about{margin:0 0 10px;padding:10px 12px;border-radius:10px;background:rgba(230,211,172,.08);border-left:3px solid #c89b3c;line-height:1.45}
.mr-form{display:flex;flex-direction:column;gap:10px}
.mr-form label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#d9c49a}
.mr-form label small{opacity:.7}
.mr-form input:not([type=checkbox]),.mr-form select,.mr-form textarea{font:inherit;font-size:15px;color:#f1e2c4;background:rgba(0,0,0,.3);border:1px solid rgba(200,155,60,.35);border-radius:9px;padding:8px 10px}
.mr-form textarea{resize:vertical}
.mr-check{display:flex !important;flex-direction:row !important;align-items:center;gap:8px}
.mr-notes{font-size:13px;opacity:.85}.mr-notes summary{cursor:pointer}
.mr-route{margin:0;padding-left:24px;display:flex;flex-direction:column;gap:4px;max-height:45vh;overflow:auto}
.mr-route li.on{color:#e9c46a;font-weight:700}
body.touch .mr-hud{bottom:auto;top:58px;flex-wrap:wrap;justify-content:center;gap:5px;padding:5px}
body.touch .mr-btn kbd,body.touch .mr-btn span{display:none}
body.touch .mr-btn{width:40px;padding:0;justify-content:center}
@media (max-width:860px){.mr-btn kbd,.mr-tip{display:none}.mr-hud{flex-wrap:wrap;justify-content:center}}`;
      document.head.appendChild(s);
    }
  },
};

// ---- Landmarks: a little model for each kind of place ------------------------------------------------------------------

function kindOf(name) {
  const n = String(name || "").toLowerCase();
  if (/\b(inn|tavern|alehouse|oxen|lodge|rest)\b/.test(n)) return "inn";
  if (/keep|tower|spire|lighthouse|candle|beacon|observatory/.test(n)) return "tower";
  if (/castle|fort|citadel|stronghold|palace|bastion|garrison/.test(n)) return "castle";
  if (/temple|shrine|abbey|church|monastery|cathedral|chapel|sanctum/.test(n)) return "temple";
  if (/ruin|crypt|tomb|barrow|grave|catacomb|ancient/.test(n)) return "ruin";
  if (/cave|mine|cavern|grotto|lair|depths|pit|hollow|den\b/.test(n)) return "cave";
  if (/forest|wood|grove|glade|thicket|jungle|weald/.test(n)) return "forest";
  if (/port|harbou?r|bay|dock|wharf|isle|island|sea\b|coast(?!.*road)/.test(n)) return "port";
  if (/mountain|peak|\bmount\b|crag|summit|cliff|spine|range/.test(n)) return "mountain";
  if (/road|path|crossing|bridge|pass\b|trail|way\b|crossroad|ford/.test(n)) return "road";
  if (/city|capital|gate\b|waterdeep|baldur|neverwinter|luskan/.test(n)) return "city";
  return "village";
}
function hashOf(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

function landmarkMats(THREE, clip) {
  const m = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.02, flatShading: true, clippingPlanes: clip, clipShadows: true, ...o });
  return {
    stone: m("#c9bfac"), stoneDark: m("#8a8072"), rock: m("#6f665a"), roof: m("#9a3426"), roofBlue: m("#2f5577"), roofDark: m("#4a3a30"),
    wood: m("#7a5030"), plaster: m("#e8dcc2"), leaf: m("#3f7a3a"), leafDark: m("#2c5a2b"), snow: m("#eef2f5"), water: m("#3d6f96", { roughness: 0.3 }),
    gold: m("#d4a640", { metalness: 0.7, roughness: 0.35, flatShading: false }), window: m("#ffcf7a", { emissive: "#ffb347", emissiveIntensity: 0.8 }),
    cave: m("#151110"), base: m("#3a2616", { flatShading: false }), sail: m("#efe6d2", { side: THREE.DoubleSide }),
  };
}

// Every landmark is about 0.18 to 0.36 m tall, centred on 0,0 and standing on y = 0. userData.h = its height.
function buildLandmark(THREE, kind, M, seed) {
  const g = new THREE.Group();
  let rnd = seed || 1;
  const r = () => ((rnd = Math.imul(rnd ^ (rnd >>> 15), 2246822507) >>> 0), (rnd % 1000) / 1000);
  const box = (w, h, d, mat, x, y, z, ry = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y + h / 2, z); o.rotation.y = ry; g.add(o); return o; };
  const cyl = (rb, rt, h, mat, x, y, z, sides = 10) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, sides), mat); o.position.set(x, y + h / 2, z); g.add(o); return o; };
  const cone = (rad, h, mat, x, y, z, sides = 8) => cyl(rad, 0, h, mat, x, y, z, sides);
  const rock = (rad, mat, x, y, z, sy = 0.6) => { const o = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 0), mat); o.scale.set(1, sy, 1); o.position.set(x, y, z); o.rotation.y = r() * 6; g.add(o); return o; };
  const house = (x, z, w, d, h, ry, roofMat) => {
    const o = new THREE.Group();
    const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M.plaster); walls.position.y = h / 2; o.add(walls);
    const rr = d * 0.62, roof = new THREE.Mesh(prism(THREE, w * 1.08, rr), roofMat || M.roof);
    roof.position.y = h + rr * 0.5; o.add(roof);
    const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.22, h * 0.3, 0.004), M.window); win.position.set(w * 0.2, h * 0.5, d / 2 + 0.002); o.add(win);
    o.position.set(x, 0, z); o.rotation.y = ry; g.add(o); return o;
  };
  const tree = (x, z, s = 1) => { cyl(0.008 * s, 0.006 * s, 0.04 * s, M.wood, x, 0, z, 5); cone(0.04 * s, 0.1 * s, r() > 0.5 ? M.leaf : M.leafDark, x, 0.03 * s, z, 7); cone(0.03 * s, 0.07 * s, M.leaf, x, 0.08 * s, z, 7); };
  let h = 0.25;
  switch (kind) {
    case "tower": {                                    // a tall keep on a crag
      rock(0.11, M.rock, 0, 0.03, 0, 0.5);
      cyl(0.065, 0.06, 0.26, M.stone, 0, 0.04, 0, 12);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; box(0.022, 0.025, 0.022, M.stone, Math.cos(a) * 0.058, 0.3, Math.sin(a) * 0.058, -a); }
      cone(0.055, 0.1, M.roofBlue, 0, 0.3, 0, 12);
      box(0.012, 0.03, 0.004, M.window, 0, 0.2, 0.06);
      box(0.012, 0.03, 0.004, M.window, 0, 0.13, 0.062);
      cyl(0.03, 0.03, 0.1, M.stoneDark, 0.07, 0.04, -0.03, 8); cone(0.034, 0.05, M.roofBlue, 0.07, 0.14, -0.03, 8);
      h = 0.4; break;
    }
    case "castle": {
      box(0.2, 0.08, 0.16, M.stoneDark, 0, 0, 0);
      box(0.1, 0.16, 0.08, M.stone, 0, 0, -0.01);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { cyl(0.026, 0.026, 0.13, M.stone, sx * 0.1, 0, sz * 0.08, 8); cone(0.032, 0.06, M.roof, sx * 0.1, 0.13, sz * 0.08, 8); }
      cone(0.06, 0.08, M.roof, 0, 0.16, -0.01, 4);
      box(0.03, 0.04, 0.004, M.wood, 0, 0, 0.082);
      h = 0.26; break;
    }
    case "inn": {                                      // a roadside inn with its sign and a cart
      house(0, -0.01, 0.14, 0.09, 0.08, 0.1, M.roof);
      house(-0.08, 0.05, 0.07, 0.06, 0.05, 1.4, M.roofDark);
      cyl(0.004, 0.004, 0.1, M.wood, 0.09, 0, 0.06, 5);
      box(0.004, 0.035, 0.04, M.gold, 0.09, 0.06, 0.08);
      box(0.05, 0.02, 0.03, M.wood, 0.06, 0.012, -0.08, 0.3);
      for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 10), M.wood); w.rotation.x = Math.PI / 2; w.position.set(0.06 + s * 0.02, 0.012, -0.08 + 0.018); g.add(w); }
      tree(-0.1, -0.06, 0.9);
      h = 0.2; break;
    }
    case "temple": {
      box(0.18, 0.02, 0.14, M.stoneDark, 0, 0, 0); box(0.16, 0.02, 0.12, M.stone, 0, 0.02, 0);
      for (let i = 0; i < 4; i++) for (const sz of [-1, 1]) cyl(0.008, 0.008, 0.09, M.plaster, -0.06 + i * 0.04, 0.04, sz * 0.045, 8);
      box(0.17, 0.015, 0.13, M.stone, 0, 0.13, 0);
      const ped = new THREE.Mesh(prism(THREE, 0.17, 0.085), M.stone); ped.scale.set(1, 0.5, 1); ped.position.set(0, 0.145 + 0.085 * 0.25, 0); g.add(ped);
      h = 0.22; break;
    }
    case "ruin": {
      box(0.16, 0.012, 0.12, M.stoneDark, 0, 0, 0);
      [[-0.05, -0.03, 0.12], [0.05, -0.03, 0.07], [-0.05, 0.03, 0.04], [0.05, 0.03, 0.1]].forEach(([x, z, hh]) => cyl(0.012, 0.011, hh, M.stone, x, 0.012, z, 8));
      box(0.12, 0.014, 0.022, M.stone, 0, 0.13, -0.03, 0.05);
      rock(0.025, M.stoneDark, 0.06, 0.012, 0.07, 0.6); rock(0.02, M.stone, -0.08, 0.01, 0.06, 0.6);
      h = 0.18; break;
    }
    case "cave": {
      rock(0.12, M.rock, 0, 0.05, -0.02, 0.85); rock(0.07, M.stoneDark, 0.08, 0.03, 0.04, 0.7); rock(0.06, M.rock, -0.09, 0.025, 0.04, 0.7);
      const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.04, 12, 0, Math.PI), M.cave); mouth.position.set(0, 0.005, 0.085); g.add(mouth);
      h = 0.16; break;
    }
    case "forest": {
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2 + r(), d = i ? 0.05 + r() * 0.05 : 0; tree(Math.cos(a) * d, Math.sin(a) * d, 1.1 + r() * 0.6); }
      h = 0.22; break;
    }
    case "port": {
      house(-0.04, -0.04, 0.09, 0.07, 0.07, 0, M.roofBlue); house(0.06, -0.06, 0.07, 0.06, 0.05, 0.3, M.roof);
      box(0.03, 0.006, 0.12, M.wood, 0.02, 0.01, 0.06);
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.012, 0.09, 6, 1), M.wood); hull.rotation.x = Math.PI / 2; hull.scale.set(1, 1, 0.6); hull.position.set(0.075, 0.015, 0.07); g.add(hull);
      cyl(0.003, 0.003, 0.09, M.wood, 0.075, 0.02, 0.07, 4);
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.05), M.sail); sail.position.set(0.075, 0.07, 0.072); sail.rotation.y = Math.PI / 2; g.add(sail);
      h = 0.18; break;
    }
    case "mountain": {
      cone(0.13, 0.22, M.rock, 0, 0, 0, 7); cone(0.05, 0.08, M.snow, 0, 0.15, 0, 7);
      cone(0.08, 0.13, M.stoneDark, 0.1, 0, 0.04, 6);
      h = 0.26; break;
    }
    case "road": {                                     // a signpost and a milestone
      cyl(0.006, 0.006, 0.17, M.wood, 0, 0, 0, 6);
      box(0.09, 0.02, 0.006, M.wood, 0.03, 0.13, 0, 0.3); box(0.08, 0.02, 0.006, M.wood, -0.025, 0.1, 0, 2.6);
      box(0.03, 0.05, 0.022, M.stone, 0.06, 0, 0.05); cone(0.02, 0.02, M.stone, 0.06, 0.05, 0.05, 6);
      tree(-0.07, -0.05, 0.9);
      h = 0.2; break;
    }
    case "city": {
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; cyl(0.016, 0.016, 0.07, M.stone, Math.cos(a) * 0.11, 0, Math.sin(a) * 0.11, 6); }
      for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * Math.PI * 2; box(0.11, 0.05, 0.012, M.stoneDark, Math.cos(a) * 0.098, 0, Math.sin(a) * 0.098, -a + Math.PI / 2); }
      house(-0.03, -0.02, 0.06, 0.05, 0.08, 0.2, M.roof); house(0.04, 0.03, 0.05, 0.05, 0.06, 1.0, M.roofBlue); house(0.02, -0.05, 0.05, 0.04, 0.1, 0.6, M.roofDark);
      cyl(0.02, 0.018, 0.16, M.stone, -0.03, 0, 0.05, 8); cone(0.026, 0.06, M.roofBlue, -0.03, 0.16, 0.05, 8);
      h = 0.26; break;
    }
    default: {                                         // a village: a few houses round a green
      const n = 3 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + r() * 0.5, d = 0.06 + r() * 0.02;
        house(Math.cos(a) * d, Math.sin(a) * d, 0.055 + r() * 0.02, 0.045, 0.045 + r() * 0.02, -a + Math.PI / 2, r() > 0.6 ? M.roofDark : M.roof);
      }
      tree(0, 0, 0.8);
      box(0.02, 0.07, 0.02, M.stone, 0.0, 0, -0.11);       // a little chapel tower at the back
      cone(0.018, 0.04, M.roofDark, 0.0, 0.07, -0.11, 4);
      h = 0.18;
    }
  }
  g.position.y = 0.02;                                 // on top of the base
  g.userData.h = h + 0.02;
  return g;
}

// A three-sided bar along x with one edge straight up: a gable roof or a pediment. r = its corner radius; the flat
// underside is r / 2 below the middle.
function prism(THREE, len, r) {
  const geo = new THREE.CylinderGeometry(r, r, len, 3);
  geo.rotateY(Math.PI / 2);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
function pennantGeo(THREE) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(0.13, -0.04); s.lineTo(0, -0.08); s.lineTo(0, 0);
  return new THREE.ShapeGeometry(s);
}

// ---- Room props --------------------------------------------------------------------------------------------------------

// Not baked (it moves): kit.live(o) does this too, but kit.live is also the AceLive connection helper, so set it here.
const unbaked = o => { o.userData.live = true; return o; };
const MET = { metalness: 0.3, roughness: 0.6 }, BR = { metalness: 0.45, roughness: 0.45 };
// a chunky square lantern: iron frame, warm glowing glass, a pyramid cap
function lantern(kit, x, y, z, glowMat) {
  const g = kit.model({ x, y, z, parts: [
    { w: 0.26, d: 0.26, h: 0.05, r: 0.015, color: IRON, matOpts: MET },
    { y: 0.05, w: 0.19, d: 0.19, h: 0.26, r: 0.02, color: "#ffd08a", glow: 1.1 },
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sx, sz]) => ({ x: sx * 0.11, z: sz * 0.11, y: 0.05, w: 0.045, d: 0.045, h: 0.26, r: 0.012, color: IRON, matOpts: MET })),
    { y: 0.31, w: 0.28, d: 0.28, h: 0.05, r: 0.015, color: IRON, matOpts: MET },
    { shape: "cyl", y: 0.36, r: 0.16, rTop: 0.03, h: 0.12, sides: 4, ry: Math.PI / 4, color: IRON, matOpts: MET },
    { shape: "cyl", y: 0.47, r: 0.035, h: 0.06, sides: 8, color: IRON, matOpts: MET },
  ] });
  void glowMat;
  return g;
}
// a tall pigeonhole rack full of rolled maps
function scrollRack(kit, x, z, ry, wood) {
  const { THREE } = kit;
  void wood;
  const w = 2.4, h = 2.6, d = 0.55;
  const rows = 6, cols = 7, cw = (w - 0.2) / cols, ch = (h - 0.22) / rows;
  const parts = [
    { x: -(w / 2 - 0.05), w: 0.1, d, h, r: 0.03, color: WOOD },
    { x: w / 2 - 0.05, w: 0.1, d, h, r: 0.03, color: WOOD },
    { y: h - 0.1, w: w + 0.06, d: d + 0.04, h: 0.1, r: 0.03, color: WOOD },             // a top that overhangs a little
    { y: 0, w: w - 0.2, d: d - 0.02, h: 0.1, r: 0.02, color: WOOD },
    { z: -d / 2 + 0.025, y: 0.1, w: w - 0.2, d: 0.03, h: h - 0.2, r: 0.01, color: BEAM },
  ];
  for (let i = 1; i < rows; i++) parts.push({ y: 0.1 + i * ch - 0.015, z: 0.01, w: w - 0.2, d: d - 0.06, h: 0.03, r: 0.012, color: WOOD_DARK });
  for (let i = 1; i < cols; i++) parts.push({ x: -w / 2 + 0.1 + i * cw, z: 0.01, y: 0.1, w: 0.03, d: d - 0.06, h: h - 0.2, r: 0.012, color: WOOD_DARK });
  kit.model({ x, z, ry, parts });
  // rolled maps: one instanced mesh per paper colour (never baked; they're tiny)
  const geo = kit.pk.cyl(0.05, d - 0.12, 10, 0.012);
  geo.rotateX(Math.PI / 2);
  const papers = ["#e8d9b5", "#d9c49a", "#efe3c6", "#cdb489"].map(c => kit.mat(c, { flat: false, roughness: 0.9 }));
  const per = papers.map(() => []);
  let rnd = 7;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const px = -w / 2 + 0.1 + col * cw + cw / 2 + (k - (n - 1) / 2) * 0.1, py = 0.1 + row * ch + 0.065 + (k === 1 && n === 3 ? 0.08 : 0);
      per[Math.floor(r() * papers.length)].push([px, py, 0.02 + r() * 0.05]);
    }
  }
  const g = new THREE.Group();
  per.forEach((list, i) => {
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, papers[i], list.length);
    const m4 = new THREE.Matrix4();
    list.forEach(([px, py, pz], k) => { m4.makeTranslation(px, py, pz); inst.setMatrixAt(k, m4); });
    inst.receiveShadow = true;
    g.add(inst);
  });
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  kit.add(g);
  kit.block({ x, z, w, d, h, ry });
}
// a writing desk with a half-drawn map, an inkpot, a quill, a little desk lamp and a stool
function desk(kit, x, z, wood) {
  const { THREE } = kit;
  void wood;
  const parts = [
    { y: 0.72, w: 1.1, d: 2.0, h: 0.08, r: 0.03, color: WOOD },
    { y: 0.56, x: 0.05, w: 0.95, d: 1.8, h: 0.16, r: 0.02, color: WOOD_DARK },
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push({ x: sx * 0.44, z: sz * 0.86, w: 0.1, d: 0.1, h: 0.72, r: 0.025, color: WOOD_DARK });
  // inkpot, inkwell tray, the lamp (foot, stem, shade)
  parts.push({ shape: "lathe", x: -0.2, z: -0.6, y: 0.8, sides: 14, color: "#1c1c22", points: [[0, 0], [0.055, 0], [0.06, 0.04], [0.03, 0.07], [0.025, 0.09], [0, 0.09]] });
  parts.push({ shape: "cyl", x: -0.2, z: 0.75, y: 0.8, r: 0.09, h: 0.03, sides: 16, color: BRASS, matOpts: BR });
  parts.push({ shape: "cyl", x: -0.2, z: 0.75, y: 0.83, r: 0.018, h: 0.36, sides: 8, color: BRASS, matOpts: BR });
  parts.push({ shape: "cyl", x: -0.2, z: 0.75, y: 1.12, r: 0.16, rTop: 0.08, h: 0.14, sides: 16, color: "#3a6a4a" });
  parts.push({ shape: "ball", x: -0.2, z: 0.75, y: 1.12, r: 0.045, sides: 10, color: "#ffe0a0", glow: 1.1 });
  kit.model({ x, z, parts });
  kit.block({ x, z, w: 1.1, d: 2.0, h: 0.8 });
  kit.lamp({ color: "#ffd9a0", intensity: 3, distance: 5, x: x - 0.2, y: 1.05, z: z + 0.75 });
  const tex = canvasTex(THREE, 512, 360, (c, w, h) => {
    c.fillStyle = "#e6d3ac"; c.fillRect(0, 0, w, h); parchment(c, w, h);
    c.strokeStyle = "rgba(60,35,15,.75)"; c.lineWidth = 3;
    c.beginPath(); c.moveTo(40, 300); for (let i = 0; i < 12; i++) c.lineTo(40 + i * 30 + Math.sin(i) * 10, 300 - i * 18 + Math.cos(i * 1.7) * 14); c.stroke();
    for (let i = 0; i < 6; i++) { const mx = 280 + i * 30, my = 110 + (i % 2) * 14; c.beginPath(); c.moveTo(mx - 16, my + 14); c.lineTo(mx, my - 8); c.lineTo(mx + 16, my + 14); c.stroke(); }
    compassRose(c, 420, 280, 40, "rgba(90,55,25,.7)");
  });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.86), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  paper.rotation.x = -Math.PI / 2; paper.rotation.z = Math.PI / 2 + 0.08; paper.position.set(x, 0.803, z + 0.05);
  kit.add(paper);
  const quill = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.3, 6), kit.mat("#f2ede0", { flat: false }));
  quill.position.set(x - 0.2, 0.95, z - 0.58); quill.rotation.z = 0.35;
  kit.add(quill);
  // a round stool
  kit.model({ x: x + 0.85, z, parts: [
    { shape: "cyl", r: 0.2, rTop: 0.17, h: 0.42, sides: 14, color: WOOD_DARK },
    { shape: "lathe", y: 0.42, sides: 18, color: LEATHER, points: [[0, 0], [0.23, 0], [0.24, 0.04], [0.2, 0.08], [0, 0.09]] },
  ] });
}
// a globe on an iron stand that turns slowly (so it's a live, unbaked mesh)
function globe(kit, x, z, iron) {
  const { THREE } = kit;
  void iron;
  kit.model({ x, z, parts: [
    { shape: "lathe", sides: 16, color: WOOD_DARK, points: [[0, 0], [0.34, 0], [0.34, 0.06], [0.2, 0.1], [0.08, 0.2], [0.06, 0.6], [0.1, 0.66], [0, 0.68]] },
  ] });
  const tex = canvasTex(THREE, 1024, 512, (c, w, h) => {
    c.fillStyle = "#3a6a86"; c.fillRect(0, 0, w, h);
    let s = 3;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 9; k++) {                              // made-up continents
      const cx = r() * w, cy = h * 0.2 + r() * h * 0.6, rad = 40 + r() * 90;
      c.fillStyle = k % 2 ? "#c8b07a" : "#a89a62";
      c.beginPath();
      for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, rr = rad * (0.6 + r() * 0.5); c.lineTo(cx + Math.cos(a) * rr * 1.4, cy + Math.sin(a) * rr * 0.8); }
      c.fill();
    }
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.38, 32, 20), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0 }));
  ball.position.set(x, 1.12, z);
  ball.rotation.z = 0.4;
  ball.castShadow = true;
  kit.add(unbaked(ball));
  const meridian = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.03, 8, 48), kit.mat(BRASS, { ...BR, flat: false }));
  meridian.position.copy(ball.position);
  meridian.rotation.z = 0.4;
  kit.add(meridian);
  kit.block({ x, z, w: 0.8, d: 0.8, h: 1.5 });
  const UP = new THREE.Vector3(0, 1, 0);
  kit.onFrame(dt => { ball.rotateOnAxis(UP, dt * 0.08); });
}
// a tall arched window onto a moonlit night: chunky frame, glazing bars and a deep sill
function arch(kit, x, z, nightTex, wood, left) {
  const { THREE } = kit;
  void wood; void left;
  const w = 1.7, h = 3.4, y = 1.35;
  const win = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: nightTex, toneMapped: false, color: "#c8d0e0" }));
  win.position.set(x - 0.02, y + h / 2, z);
  win.rotation.y = -Math.PI / 2;
  kit.add(win);
  const parts = [
    { y: y - 0.16, w: 0.16, d: w + 0.3, h: 0.16, r: 0.04, color: WOOD },
    { y: y + h, w: 0.16, d: w + 0.3, h: 0.18, r: 0.04, color: WOOD },
    { z: -w / 2 - 0.07, y: y - 0.02, w: 0.16, d: 0.16, h: h + 0.04, r: 0.04, color: WOOD },
    { z: w / 2 + 0.07, y: y - 0.02, w: 0.16, d: 0.16, h: h + 0.04, r: 0.04, color: WOOD },
    { y, w: 0.06, d: 0.06, h, r: 0.02, color: WOOD_DARK, x: 0.02 },
  ];
  for (let i = 1; i < 4; i++) parts.push({ x: 0.02, y: y + i * h / 4 - 0.025, w: 0.06, d: w, h: 0.05, r: 0.02, color: WOOD_DARK });
  kit.model({ x: x - 0.08, z, parts });
}
// a hanging cloth banner with a brass medallion, on a rounded pole
function banner(kit, x, z, color) {
  kit.model({ x, z, parts: [
    { shape: "cyl", x: -0.04, y: 3.9, r: 0.04, h: 1.3, sides: 10, rx: Math.PI / 2, color: WOOD_DARK },
    { y: 2.3, w: 0.04, d: 1.0, h: 2.2, r: 0.015, color },
    { shape: "cyl", x: -0.03, y: 3.45, z: 0, r: 0.2, h: 0.04, sides: 20, rz: Math.PI / 2, color: BRASS, matOpts: BR },
  ] });
}
// ---- Dec 9 set dressing (Dec 23: chunky versions) -----------------------------------------------------------------------
// a wide, low chest of shallow drawers for flat maps
function mapChest(kit, x, z, wood, brass) {
  void wood; void brass;
  const parts = [
    { w: 2.6, d: 0.85, h: 0.08, r: 0.02, color: WOOD_DARK },
    { y: 0.06, w: 2.55, d: 0.8, h: 0.94, r: 0.03, color: WOOD },
    { y: 1.0, w: 2.72, d: 0.94, h: 0.07, r: 0.03, color: WOOD_DARK },
  ];
  for (let r = 0; r < 4; r++) for (const dx of [-0.64, 0.64]) {
    const y = 0.12 + r * 0.22;
    parts.push({ x: dx, z: -0.41, y, w: 1.18, d: 0.04, h: 0.19, r: 0.015, color: "#7a5030" });
    parts.push({ x: dx, z: -0.44, y: y + 0.075, w: 0.24, d: 0.04, h: 0.04, r: 0.015, color: BRASS, matOpts: BR });
  }
  kit.model({ x, z, parts, block: { w: 2.72, d: 0.94, h: 1.07 } });
}
// a hand-drawn chart in a frame on the wall (made up coasts, nothing real)
function framedMap(kit, x, z, seed, wood) {
  void wood;
  kit.model({ x, z: z + 0.04, parts: [{ y: 1.62, w: 2.06, d: 0.08, h: 1.5, r: 0.03, color: WOOD_DARK }] });
  kit.canvas({ w: 1.8, h: 1.25, x, y: 2.37, z: z - 0.005, ry: Math.PI, px: 540, lit: true, draw(c, w, h) {
    c.fillStyle = "#e3cfa2"; c.fillRect(0, 0, w, h);
    parchment(c, w, h);
    let r = seed > 0 ? 7 : 3;
    const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    c.fillStyle = "rgba(120,150,160,.35)"; c.fillRect(0, 0, w, h);
    c.fillStyle = "#d8c08c"; c.strokeStyle = "#5a3618"; c.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      const cx = w * (0.2 + rnd() * 0.6), cy = h * (0.25 + rnd() * 0.5), R = 60 + rnd() * 90;
      c.beginPath();
      for (let a = 0; a <= 24; a++) { const t = a / 24 * Math.PI * 2, rr = R * (0.7 + rnd() * 0.45); c.lineTo(cx + Math.cos(t) * rr * 1.3, cy + Math.sin(t) * rr * 0.8); }
      c.closePath(); c.fill(); c.stroke();
    }
    c.strokeStyle = "rgba(90,54,24,.5)"; c.setLineDash([8, 8]); c.lineWidth = 2;
    c.beginPath(); c.moveTo(w * 0.1, h * 0.85); c.bezierCurveTo(w * 0.4, h * 0.5, w * 0.6, h * 0.9, w * 0.9, h * 0.2); c.stroke(); c.setLineDash([]);
    compassRose(c, w * 0.86, h * 0.78, 48, "rgba(90,55,25,.7)");
  } });
}
// a model sailing ship on a stand, on top of a map chest
function shipModel(kit, x, z, y) {
  const HULL = "#6a3e1e", SAIL = "#efe3c8";
  kit.model({ x, z, y, parts: [
    { w: 0.34, d: 0.24, h: 0.04, r: 0.012, color: WOOD_DARK },
    { shape: "cyl", y: 0.04, r: 0.02, h: 0.06, sides: 8, color: BRASS, matOpts: BR },
    { y: 0.1, w: 0.86, d: 0.24, h: 0.15, r: 0.06, color: HULL },
    { y: 0.08, w: 0.6, d: 0.16, h: 0.06, r: 0.03, color: HULL },
    { x: 0.36, y: 0.22, w: 0.2, d: 0.22, h: 0.12, r: 0.03, color: HULL },
    { shape: "cyl", x: -0.18, y: 0.25, r: 0.014, h: 0.6, sides: 6, color: WOOD_DARK },
    { shape: "cyl", x: 0.1, y: 0.25, r: 0.016, h: 0.74, sides: 6, color: WOOD_DARK },
    { x: -0.18, z: 0.02, y: 0.38, w: 0.3, d: 0.02, h: 0.36, r: 0.008, color: SAIL },
    { x: 0.1, z: 0.02, y: 0.4, w: 0.34, d: 0.02, h: 0.46, r: 0.008, color: SAIL },
    { x: -0.5, y: 0.2, w: 0.2, d: 0.02, h: 0.02, r: 0.008, color: WOOD_DARK, rz: 0.2 },
  ] });
}
// a round chart table with a half-plotted route, dividers, a brass compass and two stools
function chartTable(kit, x, z, wood, brass, iron) {
  void wood; void brass; void iron;
  kit.rug({ x, z, w: 3.2, d: 3.2, color: "#2e4a3a" });
  kit.model({ x, z, parts: [
    { shape: "lathe", sides: 20, color: WOOD_DARK, points: [[0, 0], [0.52, 0], [0.52, 0.07], [0.3, 0.12], [0.15, 0.2], [0.11, 0.7], [0.16, 0.82], [0, 0.82]] },
    { shape: "lathe", y: 0.82, sides: 32, color: WOOD, points: [[0, 0], [0.82, 0], [0.88, 0.03], [0.88, 0.07], [0.84, 0.1], [0, 0.1]] },
    { shape: "cyl", x: 0.45, z: -0.3, y: 0.92, r: 0.11, h: 0.04, sides: 18, color: BRASS, matOpts: BR },          // compass
    { x: -0.3, z: 0.35, y: 0.92, w: 0.5, d: 0.05, h: 0.015, r: 0.006, ry: 0.5, color: BRASS, matOpts: BR },       // ruler
    { x: 0.1, z: 0.15, y: 0.92, w: 0.025, d: 0.25, h: 0.015, r: 0.006, ry: 0.3, color: IRON, matOpts: MET },      // dividers
    { x: 0.16, z: 0.15, y: 0.92, w: 0.025, d: 0.25, h: 0.015, r: 0.006, ry: -0.2, color: IRON, matOpts: MET },
  ] });
  kit.block({ x, z, w: 1.0, d: 1.0, h: 0.92 });
  kit.canvas({ w: 1.25, h: 0.86, x, y: 0.922, z, rx: -Math.PI / 2, rz: 0.3, px: 400, lit: true, draw(c, w, h) {
    c.fillStyle = "#e3cfa2"; c.fillRect(0, 0, w, h);
    parchment(c, w, h);
    c.strokeStyle = "rgba(90,54,24,.7)"; c.lineWidth = 3;
    c.beginPath(); c.moveTo(20, h * 0.7); c.bezierCurveTo(w * 0.3, h * 0.2, w * 0.6, h * 0.9, w - 30, h * 0.3); c.stroke();
    c.fillStyle = "#8a1f1f"; c.beginPath(); c.arc(w - 30, h * 0.3, 8, 0, 7); c.fill();
    compassRose(c, 70, 70, 42, "rgba(90,55,25,.6)");
  } });
  for (const [dx, dz] of [[1.15, 0.4], [-0.6, 1.05]]) {
    kit.model({ x: x + dx, z: z + dz, parts: [
      { shape: "cyl", r: 0.21, rTop: 0.18, h: 0.52, sides: 14, color: WOOD_DARK },
      { shape: "lathe", y: 0.52, sides: 18, color: CLOTH, points: [[0, 0], [0.24, 0], [0.25, 0.04], [0.21, 0.08], [0, 0.09]] },
    ] });
    kit.seat({ x: x + dx, z: z + dz, h: 0.6, facing: Math.atan2(-dx, -dz), label: "Sit at the chart table" });
  }
}
// a chunky leather sofa, facing -x when ry = -PI/2 (made along x: seat 2.4 m wide)
function sofaParts(w, color, wood) {
  const d = 1.0;
  return [
    { w, d, h: 0.12, r: 0.03, color: wood, y: 0.02 },                                            // plinth
    ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([sx, sz]) => ({ shape: "cyl", x: sx * (w / 2 - 0.12), z: sz * (d / 2 - 0.12), r: 0.05, rTop: 0.04, h: 0.04, sides: 10, color: wood })),
    { y: 0.14, w: w - 0.04, d: d - 0.04, h: 0.2, r: 0.06, color },                                // base
    ...(w > 1.4 ? [-1, 1].map(s => ({ x: s * (w / 4 - 0.1), y: 0.32, z: 0.06, w: w / 2 - 0.26, d: d - 0.28, h: 0.16, r: 0.07, color })) // two seat cushions
      : [{ y: 0.32, z: 0.06, w: w - 0.42, d: d - 0.28, h: 0.16, r: 0.07, color }]),
    { y: 0.3, z: -(d / 2 - 0.13), w: w - 0.04, d: 0.26, h: 0.62, r: 0.09, color },               // back
    { x: -(w / 2 - 0.11), y: 0.3, w: 0.22, d, h: 0.38, r: 0.09, color },                          // arms
    { x: w / 2 - 0.11, y: 0.3, w: 0.22, d, h: 0.38, r: 0.09, color },
  ];
}
// a leather sofa and an armchair round a travel trunk, with a floor lamp
function sofaCorner(kit, x, z) {
  kit.rug({ x, z, w: 4.0, d: 3.2, color: "#4a2418" });
  kit.rug({ x, z, w: 3.7, d: 2.9, y: 0.004, color: "#6a3a22" });
  kit.model({ x: x + 1.2, z, ry: -Math.PI / 2, parts: sofaParts(2.4, LEATHER, WOOD_DARK), block: { w: 1.0, d: 2.4, h: 0.9 } });
  for (const dz of [-0.55, 0.55]) kit.seat({ x: x + 1.05, z: z + dz, h: 0.47, facing: -Math.PI / 2, label: "Sit on the sofa" });
  kit.model({ x: x - 1.2, z: z - 0.6, ry: Math.PI / 2 + 0.4, parts: sofaParts(1.05, LEATHER, WOOD_DARK), block: { w: 1.0, d: 1.0, h: 0.9 } });
  kit.seat({ x: x - 1.15, z: z - 0.55, h: 0.45, facing: Math.PI / 2 + 0.4, label: "Sit in the armchair" });
  // the travel trunk as a coffee table, with a blue book on it
  kit.model({ x, z, parts: [
    { w: 1.1, d: 0.7, h: 0.44, r: 0.04, color: "#5a3420" },
    { y: 0.4, w: 1.14, d: 0.74, h: 0.08, r: 0.035, color: "#4a2a18" },
    ...[-0.38, 0.38].map(dx => ({ x: dx, w: 0.08, d: 0.74, h: 0.49, r: 0.02, color: IRON, matOpts: MET })),
    { x: 0, z: -0.37, y: 0.3, w: 0.12, d: 0.03, h: 0.1, r: 0.01, color: BRASS, matOpts: BR },
    { x: -0.1, z: 0.05, y: 0.48, w: 0.3, d: 0.22, h: 0.06, r: 0.015, ry: 0.3, color: NAVY },
  ], block: { w: 1.14, d: 0.74, h: 0.5 } });
  floorLamp(kit, x + 1.5, z + 1.4);
}
// a cushioned seat in a window bay
function windowSeat(kit, x, z, wood) {
  void wood;
  kit.model({ x, z, parts: [
    { w: 0.72, d: 1.92, h: 0.42, r: 0.03, color: WOOD },
    { y: 0.42, w: 0.68, d: 1.86, h: 0.12, r: 0.05, color: NAVY },
    ...[-0.6, 0.6].map(dz => ({ x: 0.2, z: dz, y: 0.5, w: 0.18, d: 0.44, h: 0.36, r: 0.07, ry: dz * 0.2, color: CLOTH })),
  ], block: { w: 0.72, d: 1.92, h: 0.42 } });
  kit.seat({ x: x - 0.05, z, h: 0.54, facing: -Math.PI / 2, label: "Sit in the window" });
}
// a barrel of rolled maps
function mapBarrel(kit, x, z, wood) {
  const { THREE } = kit;
  void wood;
  kit.model({ x, z, parts: [
    { shape: "lathe", sides: 20, color: "#6a4428", points: [[0, 0], [0.38, 0], [0.43, 0.3], [0.44, 0.45], [0.43, 0.6], [0.4, 0.9], [0, 0.9]] },
    { shape: "cyl", y: 0.1, r: 0.41, rTop: 0.425, h: 0.07, sides: 20, color: IRON, matOpts: MET },
    { shape: "cyl", y: 0.72, r: 0.425, rTop: 0.405, h: 0.07, sides: 20, color: IRON, matOpts: MET },
  ], block: { w: 0.86, d: 0.86, h: 0.9 } });
  const geo = kit.pk.cyl(0.045, 0.9, 10, 0.012);
  const mat = kit.mat("#e2d2ad", { flat: false, roughness: 0.9 });
  const n = 9, inst = new THREE.InstancedMesh(geo, mat, n);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, d = i ? 0.22 : 0;
    e.set(Math.sin(a) * 0.18, 0, -Math.cos(a) * 0.18);
    q.setFromEuler(e);
    m4.compose(new THREE.Vector3(x + Math.cos(a) * d, 0.95 + (i % 3) * 0.04, z + Math.sin(a) * d), q, new THREE.Vector3(1, 1, 1));
    inst.setMatrixAt(i, m4);
  }
  kit.add(inst);
}
// a chunky potted plant: a round clay pot and a few big rounded leaf clumps
function plant(kit, x, z) {
  kit.model({ x, z, parts: [
    { shape: "lathe", sides: 18, color: "#a8674a", points: [[0, 0], [0.2, 0], [0.26, 0.46], [0.29, 0.48], [0.29, 0.55], [0, 0.55]] },
    { shape: "cyl", y: 0.5, r: 0.25, h: 0.04, sides: 18, color: "#3a2616" },
    { shape: "ball", y: 0.85, r: 0.3, sides: 12, color: "#2f5a2a" },
    { shape: "ball", x: 0.16, y: 1.12, z: 0.05, r: 0.22, sides: 12, color: "#3f7a3a" },
    { shape: "ball", x: -0.14, y: 1.05, z: -0.08, r: 0.23, sides: 12, color: "#36692f" },
    { shape: "ball", x: 0.02, y: 1.32, z: -0.04, r: 0.17, sides: 12, color: "#3f7a3a" },
  ], block: { w: 0.55, d: 0.55, h: 1.2 } });
}
// a floor lamp: round foot, a pole, a cloth shade that glows, and its baked warm light
function floorLamp(kit, x, z) {
  kit.model({ x, z, parts: [
    { shape: "lathe", sides: 18, color: IRON, matOpts: MET, points: [[0, 0], [0.22, 0], [0.22, 0.03], [0.1, 0.07], [0, 0.07]] },
    { shape: "cyl", y: 0.06, r: 0.028, h: 1.4, sides: 8, color: IRON, matOpts: MET },
    { shape: "cyl", y: 1.42, r: 0.3, rTop: 0.19, h: 0.38, sides: 20, color: "#f3dfb0", glow: 0.95 },
    { shape: "cyl", y: 1.8, r: 0.195, h: 0.02, sides: 20, color: "#c8b48a" },
  ], block: { w: 0.5, d: 0.5, h: 2 } });
  kit.lamp({ color: "#ffd09a", intensity: 5, distance: 6, x, y: 1.6, z });
}

// ---- Drawing ---------------------------------------------------------------------------------------------------------------

const easeOut = k => 1 - Math.pow(1 - k, 3);
const easeIn = k => k * k * k;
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
  const g = c.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, "rgba(255,248,225,.5)"); g.addColorStop(1, "rgba(120,80,30,.45)");
  c.fillStyle = g; c.fillRect(0, 0, w, h);
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(110,70,30,${r() * 0.05})`; c.fillRect(r() * w, r() * h, 2 + r() * 30, 1 + r() * 3); }
  c.strokeStyle = "rgba(90,50,20,.55)"; c.lineWidth = 8; c.strokeRect(14, 14, w - 28, h - 28);
}
function compassRose(c, x, y, r, color, dark) {
  c.save();
  c.translate(x, y);
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0, len = long ? r : r * 0.6, wd = long ? r * 0.13 : r * 0.09;
    c.rotate(Math.PI / 4);
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0, -len); c.lineTo(wd, 0); c.lineTo(0, 0); c.fill();
    c.fillStyle = dark || "rgba(0,0,0,.25)";
    c.beginPath(); c.moveTo(0, -len); c.lineTo(-wd, 0); c.lineTo(0, 0); c.fill();
  }
  c.fillStyle = color; c.beginPath(); c.arc(0, 0, r * 0.08, 0, 7); c.fill();
  c.restore();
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
// ---- The export's made-up chart (Roblox / Minecraft have no campaign to show) -------------------------------------------
// u, v across the chart (0..1, v = 0 is the north edge). pieces stand on the table; names are only drawn on the chart.
const CHART = {
  pieces: [["castle", 0.33, 0.42, 11], ["tower", 0.64, 0.2, 5], ["mountain", 0.75, 0.55, 3], ["mountain", 0.86, 0.43, 8], ["forest", 0.44, 0.73, 21]],
  names: [["Highcrown", 0.33, 0.53], ["Gull Tower", 0.64, 0.31], ["The Grey Teeth", 0.8, 0.68], ["Thornwood", 0.44, 0.85],
    ["Saltmere", 0.2, 0.67], ["Ferry Hollow", 0.56, 0.5], ["Sea of Lanterns", 0.1, 0.32]],
  villages: [[0.2, 0.62], [0.56, 0.45]],
  camp: [0.24, 0.6],
};
function drawChart(c, w, h) {
  let s = 29;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  c.fillStyle = "#e6d3ac"; c.fillRect(0, 0, w, h);
  parchment(c, w, h);
  c.fillStyle = "rgba(96,132,150,.42)"; c.fillRect(0, 0, w, h);          // the sea
  const coast = (pts, fill, line) => {
    c.beginPath();
    pts.forEach(([u, v], i) => (i ? c.lineTo(u * w, v * h) : c.moveTo(u * w, v * h)));
    c.closePath(); c.fillStyle = fill; c.fill(); c.strokeStyle = line; c.lineWidth = 3; c.stroke();
  };
  const ragged = (pts, k) => {                                            // a hand-drawn coast between the corners
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      for (let j = 0; j < 8; j++) { const t = j / 8; out.push([a[0] + (b[0] - a[0]) * t + (r() - 0.5) * k, a[1] + (b[1] - a[1]) * t + (r() - 0.5) * k]); }
    }
    return out;
  };
  const land = ragged([[0.3, -0.05], [1.05, -0.05], [1.05, 1.05], [0.14, 1.05], [0.12, 0.78], [0.18, 0.56], [0.27, 0.36], [0.36, 0.28], [0.5, 0.22], [0.55, 0.12], [0.62, 0.13], [0.6, 0.04]], 0.025);
  coast(land, "#dcc596", "#5a3618");
  coast(ragged([[0.05, 0.5], [0.1, 0.46], [0.12, 0.54], [0.07, 0.58]], 0.02), "#dcc596", "#5a3618");
  coast(ragged([[0.07, 0.8], [0.1, 0.77], [0.11, 0.84], [0.06, 0.86]], 0.015), "#dcc596", "#5a3618");
  // shallows: a soft line round the coast
  c.save(); c.globalAlpha = 0.35; c.strokeStyle = "#3d6f96"; c.lineWidth = 10;
  c.beginPath(); land.forEach(([u, v], i) => (i ? c.lineTo(u * w, v * h) : c.moveTo(u * w, v * h))); c.closePath(); c.stroke(); c.restore();
  // a river from the mountains to the sea at Saltmere
  c.strokeStyle = "#3d6f96"; c.lineWidth = 5; c.beginPath();
  c.moveTo(0.78 * w, 0.6 * h); c.bezierCurveTo(0.62 * w, 0.62 * h, 0.5 * w, 0.5 * h, 0.4 * w, 0.6 * h); c.bezierCurveTo(0.32 * w, 0.66 * h, 0.24 * w, 0.62 * h, 0.17 * w, 0.64 * h); c.stroke();
  // little hills and trees drawn in ink round the standing pieces
  c.strokeStyle = "rgba(90,54,24,.75)"; c.lineWidth = 3;
  for (let i = 0; i < 14; i++) {
    const u = 0.68 + r() * 0.3, v = 0.3 + r() * 0.5, sz = 14 + r() * 12;
    if (Math.hypot(u - 0.75, v - 0.55) < 0.07 || Math.hypot(u - 0.86, v - 0.43) < 0.07) continue;
    c.beginPath(); c.moveTo(u * w - sz, v * h); c.lineTo(u * w, v * h - sz * 1.1); c.lineTo(u * w + sz, v * h); c.stroke();
  }
  c.fillStyle = "rgba(55,90,45,.7)";
  for (let i = 0; i < 26; i++) {
    const u = 0.34 + r() * 0.22, v = 0.66 + r() * 0.24;
    if (Math.hypot(u - 0.44, v - 0.73) < 0.06) continue;
    c.beginPath(); c.arc(u * w, v * h, 7 + r() * 5, 0, 7); c.fill();
  }
  // the road: Saltmere - Highcrown - Ferry Hollow - Gull Tower
  c.strokeStyle = "rgba(90,54,24,.8)"; c.lineWidth = 4; c.setLineDash([12, 10]);
  c.beginPath(); c.moveTo(0.2 * w, 0.62 * h); c.quadraticCurveTo(0.26 * w, 0.46 * h, 0.33 * w, 0.42 * h);
  c.quadraticCurveTo(0.46 * w, 0.4 * h, 0.56 * w, 0.45 * h); c.quadraticCurveTo(0.66 * w, 0.4 * h, 0.64 * w, 0.2 * h); c.stroke();
  c.setLineDash([]);
  // villages
  for (const [u, v] of CHART.villages) {
    c.fillStyle = "#7a3a22"; c.strokeStyle = "#2b1a0c"; c.lineWidth = 2;
    for (const [dx, dy] of [[-10, 2], [8, -4], [2, 10]]) { c.fillRect(u * w + dx - 6, v * h + dy - 6, 12, 12); c.strokeRect(u * w + dx - 6, v * h + dy - 6, 12, 12); }
  }
  // the party's camp
  star(c, CHART.camp[0] * w, CHART.camp[1] * h, 16, "#b8860b");
  // names
  c.textAlign = "center"; c.textBaseline = "middle";
  for (const [name, u, v] of CHART.names) {
    const sea = /Sea/.test(name);
    c.font = `${sea ? "italic " : ""}700 ${sea ? 30 : 26}px Georgia, serif`;
    c.lineWidth = 6; c.strokeStyle = "rgba(236,222,190,.85)";
    if (!sea) c.strokeText(name, u * w, v * h);
    c.fillStyle = sea ? "rgba(30,60,85,.85)" : INK; c.fillText(name, u * w, v * h);
  }
  // the cartouche and a compass rose out at sea
  c.fillStyle = "rgba(236,222,190,.92)"; c.strokeStyle = "#5a3618"; c.lineWidth = 4;
  c.fillRect(36, 34, 360, 92); c.strokeRect(36, 34, 360, 92); c.strokeRect(44, 42, 344, 76);
  c.fillStyle = INK; c.font = "700 40px Rajdhani, Georgia, serif"; c.fillText("THE KNOWN LANDS", 216, 72);
  c.font = "italic 600 20px Georgia, serif"; c.fillStyle = "#5a3618"; c.fillText("as far as the party has walked", 216, 102);
  compassRose(c, 0.09 * w, 0.88 * h, 60, "rgba(90,55,25,.8)");
  c.strokeStyle = "#5a3618"; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10);
}
// the legend board's key for that chart
function chartKey(c, w, h) {
  c.textAlign = "left"; c.textBaseline = "alphabetic"; c.fillStyle = INK;
  c.font = "700 92px Rajdhani, Georgia, serif";
  c.fillText("The Known Lands", 60, 112);
  c.font = "italic 600 42px Georgia, serif"; c.fillStyle = "#6b4423";
  c.fillText("Key to the chart on the table", 62, 172);
  c.strokeStyle = "rgba(90,50,20,.45)"; c.lineWidth = 3; c.beginPath(); c.moveTo(60, 200); c.lineTo(w - 60, 200); c.stroke();
  const ink = "#5c3a1e", colW = (w - 120) / 2;
  const rows = [
    ["Castle", (x, y) => { c.fillStyle = ink; c.fillRect(x, y - 30, 36, 26); c.fillRect(x - 4, y - 44, 10, 40); c.fillRect(x + 30, y - 44, 10, 40); }],
    ["Tower", (x, y) => { c.fillStyle = ink; c.fillRect(x + 10, y - 40, 16, 36); c.beginPath(); c.moveTo(x + 4, y - 40); c.lineTo(x + 18, y - 58); c.lineTo(x + 32, y - 40); c.fill(); }],
    ["Mountains", (x, y) => { c.strokeStyle = ink; c.lineWidth = 5; c.beginPath(); c.moveTo(x - 4, y - 4); c.lineTo(x + 12, y - 40); c.lineTo(x + 26, y - 14); c.lineTo(x + 34, y - 28); c.lineTo(x + 44, y - 4); c.stroke(); }],
    ["Forest", (x, y) => { c.fillStyle = "rgba(55,90,45,.85)"; for (const [dx, dy] of [[8, -20], [26, -26], [18, -8]]) { c.beginPath(); c.arc(x + dx, y + dy, 13, 0, 7); c.fill(); } }],
    ["Village", (x, y) => { c.fillStyle = "#7a3a22"; c.strokeStyle = INK; c.lineWidth = 2; for (const [dx, dy] of [[0, -22], [20, -30], [12, -10]]) { c.fillRect(x + dx, y + dy, 16, 16); c.strokeRect(x + dx, y + dy, 16, 16); } }],
    ["Road", (x, y) => { c.strokeStyle = ink; c.lineWidth = 5; c.setLineDash([12, 9]); c.beginPath(); c.moveTo(x - 4, y - 16); c.lineTo(x + 48, y - 16); c.stroke(); c.setLineDash([]); }],
    ["River", (x, y) => { c.strokeStyle = "#3d6f96"; c.lineWidth = 6; c.beginPath(); c.moveTo(x - 4, y - 8); c.bezierCurveTo(x + 12, y - 34, x + 28, y + 2, x + 48, y - 24); c.stroke(); }],
    ["The party's camp", (x, y) => star(c, x + 20, y - 18, 20, "#b8860b")],
  ];
  rows.forEach(([name, icon], i) => {
    const x = 70 + Math.floor(i / 4) * colW, y = 290 + (i % 4) * 92;
    icon(x, y);
    c.font = "600 50px Georgia, serif"; c.fillStyle = INK;
    c.fillText(name, x + 76, y);
  });
}
function star(c, x, y, r, color) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  c.closePath(); c.fillStyle = color; c.fill(); c.strokeStyle = "#2b1a0c"; c.lineWidth = 2; c.stroke();
}
// a potted plant from plain shapes (the furniture-kit model comes out of the export as a stack of blocks)
function softDot(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
// broad boards in two close browns with thin dark seams (no grain noise: STYLE.md wants big calm fields)
function planks(THREE) {
  return canvasTex(THREE, 512, 512, (g, w, h) => {
    let s = 5;
    const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const rows = 4;
    for (let i = 0; i < rows; i++) {
      const y = i * h / rows;
      let x = -r() * 200;
      while (x < w) {
        const len = 220 + r() * 200, l = 27 + r() * 4;
        g.fillStyle = `hsl(26, 36%, ${l}%)`; g.fillRect(x, y, len, h / rows);
        g.fillStyle = "rgba(10,5,2,.45)"; g.fillRect(x, y, 3, h / rows);
        x += len;
      }
      g.fillStyle = "rgba(10,5,2,.55)"; g.fillRect(0, y, w, 3);
      g.fillStyle = "rgba(255,230,200,.05)"; g.fillRect(0, y + 3, w, 3);       // a soft bevel highlight on each board
    }
  }, [5, 5]);
}
