// The Hallway: a long corridor off the Lounge (its south door) with a door for every other room, so the Hangout can
// hold as many rooms as people make. It grows by itself: each room in rooms.json and each room saved in build mode
// gets a numbered door with a name plate (and a count of who's inside), the Cinema gets the grand door at the far
// end, and there are always two free doors at the end that the world map (Jerry's /hangout_map) can wire to anything.
//
// Which rooms get a door here: every room except the Lounge's own (rooms.json "hall": false), and except rooms the
// world map has already linked to a door somewhere else (the boss placed them by hand). Door ids are
// "hallway.<room id>", plus "hallway.free1" and "hallway.free2", so the world map can relink any of them.
// A room's own way back should be kit.door({ to: "hallway", ... }): you arrive in front of it from here, and walking
// through it brings you back out in front of its door in this hallway.
const SEG = 6.4;          // metres between door pairs (a door, its name plate and a wall lamp each side)
const ENTRY = 9;          // the entrance area before the first doors (the room list and the "Make a room" sign)
const W = 8.4;            // corridor width
const H = 5.2;
// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs). Those worlds can't make rooms, so an
// unwired free door would just be a dark doorway saying "Coming soon": the export leaves free doors as plain wall with a
// painting, and the "Make a room" board (the hammer is a web button) becomes a how-to-get-around board.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);
const COLORS = ["#a78bfa", "#3bc9db", "#ffd43b", "#ff6b6b", "#69db7c", "#f783ac", "#ffa94d", "#748ffc"];

export function hallRooms(engine) {
  const all = engine.areas ? engine.areas() : [];
  const linked = engine.linkedDoors ? engine.linkedDoors() : [];
  const partner = id => engine.linkOf ? engine.linkOf(id) : null;
  return all.filter(a => {
    if (a.id === "hallway" || a.hall === false) return false;
    // The world map already wired one of its doors somewhere (elsewhere, or to a free door here): it has its place.
    return !linked.some(d => d.startsWith(a.id + ".") && (partner(d)?.door || "") !== "hallway." + a.id);
  });
}

export default {
  id: "hallway",
  name: "Hallway",
  build(kit) {
    const { THREE } = kit;
    const rooms = hallRooms(kit.engine);
    const end = rooms.find(r => r.id === "cinema");
    const side = rooms.filter(r => r !== end);
    const slots = [...side.map(r => ({ id: "hallway." + r.id, to: r.id, name: r.name })),
      { id: "hallway.free1", to: "", name: "Free door" }, { id: "hallway.free2", to: "", name: "Free door" }];
    const pairs = Math.max(3, Math.ceil(slots.length / 2));
    const D = ENTRY + pairs * SEG + 1;                     // entrance area, the door pairs, a bit before the end wall
    const south = D / 2, north = -D / 2;
    // The haze starts far off (Dec 29): the "calm" look's default haze (14-45 m) swallowed both ends of this 45 m+
    // corridor, so from the entrance the Cinema was a black void and from the Cinema the Lounge door was too. Now you
    // can see the marquee from the moment you walk in, with only a light haze over the far end.
    kit.sky("#0b0a12", [40, 110]);

    // ---- Shell (Dec 23 restyle, the Senseless look: chunky, clean, baked lamp light): wide oak boards, painted
    // green walls above chunky rounded panelling, a coffered ceiling of rounded beams with a drum lamp over every
    // pair of doors, framed paintings and a wall lamp by each door ----
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: planks(THREE, D), roughness: 0.78, metalness: 0 }),
      wallMaterial: new THREE.MeshStandardMaterial({ color: "#2c4335", roughness: 0.95 }), ceiling: "#4a3a2c", beams: false, shine: 0.04 });
    skirting(kit, W, D, "#3a2619", false);
    for (const [x, ry] of [[-W / 2, Math.PI / 2], [W / 2, -Math.PI / 2]])
      kit.panelling({ from: [x, south], to: [x, north], ry, h: 1.15, color: "#5a3a24", panelColor: "#62402a" });
    // A long runner down the middle
    kit.rug({ w: 2.6, d: D - 1.2, material: new THREE.MeshStandardMaterial({ map: runner(THREE, D), roughness: 0.95 }) });
    // Coffered ceiling: beams across and two along
    const beam = kit.mat("#3a2619", { roughness: 0.85 });
    const cb = kit.merged(), ceilG = new THREE.Group();
    for (let z = south - SEG / 4; z > north; z -= SEG / 2) cb.box(beam, W, 0.34, 0.32, 0, H - 0.17, z);
    for (const x of [-W / 2 + 0.3, -1.6, 1.6, W / 2 - 0.3]) cb.box(beam, 0.3, 0.3, D, x, H - 0.15, 0);
    cb.done(ceilG, { shadow: false });
    kit.add(ceilG);

    // ---- Light: soft all over, warm drum lamps down the middle ----
    kit.light({ type: "hemi", color: "#ffe2c0", ground: "#3a2618", intensity: 1.5 });
    kit.light({ type: "ambient", color: "#ffffff", intensity: 0.3 });
    kit.light({ type: "sun", color: "#ffe8cc", intensity: 0.6, x: 3, y: 16, z: south - 2, target: [0, 0, 0], shadow: true, shadowSize: Math.max(12, D * 0.6) });
    // every lamp is baked (bake.js), so each one can really light its stretch of the corridor
    for (let i = 0; i < pairs; i++) {
      const z = south - ENTRY - i * SEG - SEG / 2;
      kit.pendant({ x: 0, z, kind: "drum", drop: 1.3, size: 1.1, light: true, intensity: 7, distance: 11 });
    }

    // ---- The way back to the Lounge, and the hall's name above it ----
    kit.door({ to: "lounge", id: "hallway.lounge", x: 0, z: south, facing: Math.PI, color: "#a78bfa", label: "Lounge", style: "doors" });
    kit.spawn({ x: 0, z: south - 3, facing: Math.PI });
    kit.sign({ text: "THE ACE HALLWAY", style: "brass", x: 0, y: 4.72, z: south, ry: Math.PI, w: 3.2, h: 0.42, depth: 0.04 });

    // ---- Doors down both sides, each with a name plate, a painting and a wall lamp ----
    const ARTS = ["landscape", "portrait", "sunset", "abstract", "map"];
    const plates = [];
    const doorSpots = new Map();                           // room id -> where to stand in front of its door (directory clicks)
    slots.forEach((s, i) => {
      const pair = Math.floor(i / 2), left = i % 2 === 0;
      const z = south - ENTRY - pair * SEG;
      const x = left ? -W / 2 : W / 2;
      const facing = left ? Math.PI / 2 : -Math.PI / 2;
      const color = s.to ? COLORS[i % COLORS.length] : "#6b6258";
      if (EXPORT && !kit.engine.hasArea(kit.engine.linkOf?.(s.id)?.to || s.to)) {
        // (export) no room behind it: wall, with a big painting where the door would be
        kit.frame({ x, z, y: 2.3, ry: facing, w: 1.7, h: 1.3, art: ARTS[(i + 2) % ARTS.length], seed: i * 7 + 5, frame: "gold" });
        kit.sconce({ x, z: z - 1.85, y: 2.45, ry: facing });
        kit.frame({ x, z: z - 3.0, y: 2.35, ry: facing, w: 0.95, h: 1.2, art: ARTS[i % ARTS.length], seed: i * 11 + 3, frame: i % 3 ? "gold" : "wood" });
        return;
      }
      const d = kit.door({ to: s.to, id: s.id, x, z, facing, color, label: s.to ? s.name : "Free door", sub: "Build a room", style: "doors" });
      const num = String(i + 1).padStart(2, "0");
      const toId = d.to;                                   // the world map may have pointed it elsewhere
      const info = { x, z: z + 2.3, ry: facing, num, color, get name() { return d.open ? (d.label || kit.engine.areaName(toId)) : "Free door"; }, id: toId, open: d.open };
      plates.push(namePlate(kit, info));
      // A flag sign sticking out of the wall above the plate (Dec 29), like room numbers in a hotel corridor: the plates
      // and door signs are flat on the wall, so from down the hall you saw them edge on and couldn't read any of them.
      // This one faces up and down the corridor, so you can spot a room's number and name (and whether anyone's in)
      // from the far end.
      if (!kit.mobile || d.open) plates.push(flagSign(kit, { ...info, get name() { return info.name; }, left }));
      doorSpots.set(toId || s.id, { x: x + Math.sin(facing) * 2.6, z, facing: facing + Math.PI });
      kit.sconce({ x, z: z - 1.85, y: 2.45, ry: facing });
      kit.frame({ x, z: z - 3.0, y: 2.35, ry: facing, w: 0.95, h: 1.2, art: ARTS[i % ARTS.length], seed: i * 11 + 3, frame: i % 3 ? "gold" : "wood" });
    });
    // Down the middle: upholstered benches and round tables with flowers, in turn
    for (let p = 0; p < pairs; p++) {
      const z = south - ENTRY - p * SEG - SEG / 2;
      if (p % 2 === 0) {
        kit.bench({ x: 0, z, ry: Math.PI / 2, len: 2.0 });
        // Somewhere to sit while you wait for the others (Dec 29): two places a side, facing the doors.
        for (const dz of [-0.48, 0.48]) for (const sx of [-1, 1])
          kit.seat({ x: sx * 0.14, z: z + dz, h: 0.52, facing: sx * Math.PI / 2, r: 0.7, label: "Sit on the bench" });
      }
      else {
        kit.model({ x: 0, z, block: { w: 1.1, d: 1.1, h: 0.8 }, parts: [
          { shape: "lathe", points: [[0, 0], [0.34, 0], [0.34, 0.06], [0.1, 0.12], [0.08, 0.66], [0, 0.66]], color: "#3a2619" },
          { shape: "lathe", points: [[0, 0.66], [0.5, 0.66], [0.54, 0.7], [0.54, 0.74], [0.5, 0.78], [0, 0.78]], sides: 32, color: "#6b4a2f" },
        ] });
        kit.plant({ x: 0, z, y: 0.78, size: "small", scale: 3.2 });
      }
    }

    // ---- The far end: the Cinema's grand door, or a window over the city ----
    const cinemaSpot = { x: 0, z: north + 2.6, facing: Math.PI };
    if (end) {
      kit.door({ to: "cinema", id: "hallway.cinema", x: 0, z: north, facing: 0, color: "#ff4655", label: end.name || "Cinema", style: "doors", wood: "#5c1020" });
      cinemaFront(kit, north);
    } else {
      kit.window({ x: 0, z: north, y: 2.6, ry: 0, w: 4.4, h: 2.8, panes: 3, view: "night" });
    }

    // ---- The entrance: a rug, a big lamp, plants, a directory and the "make a room" board ----
    kit.fancyRug({ x: 0, z: south - 4.6, w: 5.6, d: 6.4, color: "#5a1f2a", border: "#c89b3c" });
    kit.pendant({ x: 0, z: south - 4.6, kind: "drum", drop: 0.9, size: 1.4, light: true, intensity: 7, distance: 12 });
    for (const sx of [-1, 1]) kit.plant({ x: sx * (W / 2 - 0.6), z: south - 0.7 });
    const list = [...(end ? [{ name: end.name || "Cinema", num: "END", id: "cinema", color: "#ff4655" }] : []),
      ...slots.filter(s => s.to).map((s, i) => ({ name: s.name, num: String(slots.indexOf(s) + 1).padStart(2, "0"), id: s.to, color: COLORS[slots.indexOf(s) % COLORS.length] }))];
    const dir = directory(kit, -W / 2, south - 4.2, Math.PI / 2, list);
    // Tap a room on the directory to walk straight to its door (you land in front of it, facing it): the corridor
    // is long, and this is quicker than the map when you're already standing here.
    if (!EXPORT) kit.click(dir.mesh, hit => {
      const r = dir.rowAt(hit.uv);
      const spot = r && (r.id === "cinema" ? cinemaSpot : doorSpots.get(r.id));
      if (spot) kit.teleport(spot);
    });
    kit.board({ w: 2.1, h: 2.4, x: W / 2, y: 2.55, z: south - 4.2, ry: -Math.PI / 2, px: 440, draw(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#2c1d14"); g.addColorStop(1, "#1b110b");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 6; ctx.strokeRect(14, 14, w - 28, h - 28);
      ctx.fillStyle = "#efe2c4"; ctx.font = "700 46px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText(EXPORT ? "GETTING AROUND" : "MAKE A ROOM", w / 2, 92);
      ctx.fillStyle = "#c89b3c"; ctx.fillRect(w / 2 - 60, 112, 120, 4);
      ctx.fillStyle = "#d9ccb0"; ctx.font = "600 27px system-ui, sans-serif";
      if (EXPORT) {
        wrap(ctx, "Walk through any door to go to that room. The number board beside each door shows who's inside.", w / 2, 170, w - 80, 36);
        if (end) wrap(ctx, `The ${end.name || "Cinema"} is the big door at the far end.`, w / 2, h - 150, w - 80, 36);
        return;
      }
      wrap(ctx, "Tap the hammer at the top to build your own room. Save it and it gets a door in this hallway.", w / 2, 170, w - 80, 36);
      ctx.font = "64px system-ui"; ctx.fillText("🔨", w / 2, h - 80);
    } });

    // everything here stands still once built (doors, signs and the live plates are left alone), so the engine merges
    // it into one mesh per material: ~550 draw calls down to ~150
    kit.batchStatic();

    // Live plates: who's inside each room
    let tick = 0;
    // (only the plates whose count or name changed: redrawing all 14 canvases every 1.5 s re-sent every texture to the GPU)
    const said = new Map();
    kit.onFrame(dt => {
      tick += dt; if (tick < 1.5) return; tick = 0;
      // (the key includes who's inside, so a plate redraws when someone walks in or out, not every tick)
      const who = id => kit.engine.peopleIn(id).map(o => o.name || "Someone").join(",");
      [...plates, dir].forEach(p => {
        const key = p.info.open ? `${p.info.name}|${p.info.list ? p.info.list.map(r => who(r.id)).join("|") : who(p.info.id)}` : "free";
        if (said.get(p) !== key) { said.set(p, key); p.redraw(); }
      });
    });
  },
};

// ---- Pieces ------------------------------------------------------------------------------------------------------------
function namePlate(kit, p) {
  const plate = namePlateBoard(kit, p);
  plate.info = p;
  return plate;
}
function namePlateBoard(kit, p) {
  // live: tells Roblox/Minecraft this plate is a door's "who's inside" count, so they can redraw it with their own people
  return kit.board({ w: 0.9, h: 1.2, x: p.x, y: 1.95, z: p.z, ry: p.ry, px: 300, live: p.open ? { hallway: "door", room: p.id, num: p.num } : undefined, draw(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#2c1d14"); g.addColorStop(1, "#1b110b");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#c89b3c"; ctx.font = "700 104px Rajdhani, sans-serif"; ctx.fillText(p.num, w / 2, 92);
    ctx.fillStyle = p.color; ctx.fillRect(w / 2 - 50, 150, 100, 6);
    ctx.fillStyle = "#efe2c4"; ctx.font = "700 40px Rajdhani, sans-serif";
    const name = p.name.toUpperCase();
    const words = name.split(" "), lines = [];
    let line = "";
    for (const word of words) { const t = line ? line + " " + word : word; if (ctx.measureText(t).width > w - 40 && line) { lines.push(line); line = word; } else line = t; }
    if (line) lines.push(line);
    const shown = lines.slice(0, 3);
    const widest = Math.max(...shown.map(l => ctx.measureText(l).width));
    if (widest > w - 30) ctx.font = `700 ${Math.floor(40 * (w - 30) / widest)}px Rajdhani, sans-serif`;   // a long word: smaller, never cut off
    shown.forEach((l, i) => ctx.fillText(l, w / 2, 200 + i * 42));
    // Who's inside, by name (Dec 29: it used to be just a count): up to two names, then "+3 more".
    const inside = p.open ? kit.engine.peopleIn(p.id).map(o => o.name || "Someone") : [];
    ctx.font = "600 30px system-ui, sans-serif";
    ctx.fillStyle = inside.length ? "#8fd49a" : "#a8977a";
    if (!p.open) ctx.fillText("Ready for a room", w / 2, h - 46);
    else if (!inside.length) ctx.fillText("Empty", w / 2, h - 46);
    else {
      const shown = inside.slice(0, 2).map(n => fitText(ctx, n, w - 40));
      if (inside.length > 2) shown.push(`+${inside.length - 2} more`);
      shown.forEach((t, k) => ctx.fillText((k ? "" : "● ") + t, w / 2, h - 46 - (shown.length - 1 - k) * 36));
    }
  } });
}

// The room list by the entrance. Each row shows how many people are in that room right now (green), and tapping a row
// takes you to that room's door (see build). Returns the board with .info (for the live loop) and .rowAt(uv).
function directory(kit, x, z, ry, list) {
  const rows = Math.max(6, list.length);
  const h = Math.min(3.2, 0.9 + rows * 0.24);       // (stays under the ceiling beams)
  const PX = 520, HP = Math.round(PX * h / 2.3);
  const rh = Math.min(54, (HP - 130) / Math.max(1, list.length));
  const b = kit.board({ w: 2.3, h, x, y: 1.32 + h / 2, z, ry, px: PX, draw(ctx, w, hh) {
    const g = ctx.createLinearGradient(0, 0, 0, hh); g.addColorStop(0, "#2c1d14"); g.addColorStop(1, "#1b110b");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, hh);
    ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 6; ctx.strokeRect(14, 14, w - 28, hh - 28);
    ctx.fillStyle = "#efe2c4"; ctx.font = "700 50px Rajdhani, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("ROOMS", w / 2, 74);
    ctx.fillStyle = "#c89b3c"; ctx.fillRect(w / 2 - 60, 98, 120, 4);
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    if (!list.length) { ctx.fillStyle = "#a8977a"; ctx.font = "600 28px system-ui"; ctx.fillText("No rooms yet: build one!", 40, 150); }
    list.forEach((r, i) => {
      const y = 134 + i * rh;
      ctx.fillStyle = "#c89b3c"; ctx.font = `700 ${Math.round(rh * 0.7)}px Rajdhani, sans-serif`; ctx.fillText(r.num, 40, y);
      ctx.fillStyle = r.color; ctx.fillRect(122, y - rh * 0.22, 5, rh * 0.44);
      ctx.fillStyle = "#efe2c4"; ctx.font = `600 ${Math.round(rh * 0.56)}px system-ui, sans-serif`;
      const n = kit.engine.peopleIn(r.id).length;
      ctx.fillText(fitText(ctx, r.name, w - (n ? 250 : 180)), 142, y);
      if (n) {                                         // people in there now
        ctx.textAlign = "right"; ctx.fillStyle = "#8fd49a"; ctx.fillText(`● ${n}`, w - 40, y); ctx.textAlign = "left";
      }
    });
    if (list.length && !EXPORT) {
      ctx.fillStyle = "#a8977a"; ctx.font = "600 20px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(kit.mobile ? "Tap a room to go to its door" : "Click a room to go to its door", w / 2, hh - 30);
    }
  } });
  b.info = { open: true, name: "directory", list };
  // uv is 0..1 from the bottom left: turn it back into a row (rows start 134 px down, rh apart, centred on y)
  b.rowAt = uv => {
    const py = (1 - uv.y) * HP;
    const i = Math.round((py - 134) / rh);
    return i >= 0 && i < list.length && Math.abs(py - (134 + i * rh)) < rh / 2 + 2 ? list[i] : null;
  };
  return b;
}

// A long name cut to fit a width with "…" (canvas font already set).
function fitText(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 2 && ctx.measureText(t + "…").width > max) t = t.slice(0, -1);
  return t + "…";
}

// The flag sign: a small double-sided board on a brass bracket, sticking 0.95 m out of the wall above a door's plate,
// so it faces along the corridor. Number and name on both faces, and a green "● 2" when people are inside. It hangs at
// 2.77-3.35 m: well over everyone's head, under the door's own sign and the ceiling beams.
function flagSign(kit, p) {
  const { THREE } = kit;
  const out = 0.96, w = 0.86, h = 0.58, y = 3.06;
  const inward = p.left ? 1 : -1;                      // which way "into the corridor" is along x
  const cx = p.x + inward * (0.1 + out / 2);
  // the bracket: a brass arm out from the wall with a small round wall plate
  kit.box({ x: p.x + inward * (0.1 + out / 2), y: y + h / 2 + 0.03, z: p.z, w: out + 0.1, d: 0.04, h: 0.04, color: "#c89b3c", shadow: false });
  kit.box({ x: p.x + inward * 0.03, y: y + h / 2 - 0.08, z: p.z, w: 0.06, d: 0.16, h: 0.26, color: "#3a2619", shadow: false });
  const draw = (ctx, W, H) => {
    ctx.fillStyle = "#2a1c13"; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 5; ctx.strokeRect(5, 5, W - 10, H - 10);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#c89b3c"; ctx.font = "700 64px Rajdhani, sans-serif"; ctx.fillText(p.num, W / 2, 52);
    ctx.fillStyle = p.color; ctx.fillRect(W / 2 - 34, 90, 68, 4);
    ctx.fillStyle = "#efe2c4"; ctx.font = "700 30px Rajdhani, sans-serif";
    ctx.fillText(fitText(ctx, p.name.toUpperCase(), W - 24), W / 2, 124);
    const n = p.open ? kit.engine.peopleIn(p.id).length : 0;
    ctx.font = "600 22px system-ui, sans-serif"; ctx.fillStyle = n ? "#8fd49a" : "#8a7a62";
    ctx.fillText(p.open ? (n ? `● ${n} inside` : "Empty") : "Free", W / 2, H - 26);
  };
  // two faces back to back (one canvas each way, so neither reads mirrored); one redraw does both
  const faces = [1, -1].map(dir => {
    const s = kit.board({ w, h, x: cx, y: y, z: p.z + dir * 0.001, ry: dir > 0 ? 0 : Math.PI, px: 240, depth: 0.01, draw });
    s.group.userData.keep = true;                     // redraws: never merged into the static batch
    return s;
  });
  return { info: p, redraw() { faces.forEach(f => f.redraw()); } };
}

function cinemaFront(kit, north) {
  // A marquee over the cinema door, with chasing bulbs
  const { THREE } = kit;
  kit.rbox({ x: 0, z: north + 0.35, y: 3.55, w: 5.6, d: 0.7, h: 1.2, r: 0.08, color: "#2a1218" });
  const sign = kit.text({ text: "CINEMA", w: 4.6, h: 0.8, x: 0, y: 4.15, z: north + 0.72, size: 140, color: "#fff", glow: "#ff4655", px: 1024 });
  void sign;
  const bulbs = [];
  for (let i = 0; i < 22; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: "#ffe066", toneMapped: false }));
    b.position.set(-2.7 + (i / 21) * 5.4, 3.58, north + 0.72);
    b.userData.noBatch = true;                       // each bulb glows on its own
    kit.add(b); bulbs.push(b);
  }
  // The bulbs burn steady (Dec 29). They used to run a rolling wave of light along the marquee, which from down the
  // corridor read as a chase light: nothing in the Hangout blinks or flashes. Each bulb gets a slightly different warm
  // tone instead, like real old bulbs, so the row still looks alive without moving.
  const hot = new THREE.Color("#ffe9a8"), dim = new THREE.Color("#d9a441");
  bulbs.forEach((b, i) => b.material.color.lerpColors(dim, hot, 0.55 + 0.45 * ((i * 37) % 11) / 10));
  kit.light({ type: "point", color: "#ff4655", intensity: 6, distance: 8, x: 0, y: 3.2, z: north + 1.6, important: true });
  // Film posters either side (original art: shapes, not real films)
  const posters = [["ACE NIGHT", "#7c3aed", "#ff4fd8"], ["BARON STEAL", "#0f766e", "#ffd43b"], ["THE THROW", "#9f1239", "#fda4af"], ["PENTAKILL", "#1d4ed8", "#93c5fd"]];
  [[-3.2, 0], [3.2, 1]].forEach(([x, k]) => {
    const [title, a, b] = posters[k];
    kit.rbox({ x, z: north + 0.1, y: 0.9, w: 1.5, d: 0.14, h: 2.2, r: 0.04, color: "#c89b3c", matOpts: { metalness: 0.45, roughness: 0.45 } });
    kit.canvas({ w: 1.3, h: 2.0, x, y: 2.0, z: north + 0.18, px: 260, draw(ctx, w, h) {
      const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, a); g.addColorStop(1, "#0b0a12");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = b; ctx.beginPath(); ctx.arc(w / 2, h * 0.38, w * 0.26, 0, 7); ctx.fill();
      ctx.fillStyle = "#0b0a12"; ctx.beginPath(); ctx.arc(w / 2 + 18, h * 0.36, w * 0.2, 0, 7); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = "700 34px Rajdhani, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(title, w / 2, h * 0.72);
      ctx.fillStyle = b; ctx.font = "600 16px system-ui"; ctx.fillText("NOW SHOWING", w / 2, h * 0.8);
    } });
  });
}

function wrap(ctx, text, x, y, max, lh) {
  let line = "";
  for (const word of text.split(" ")) {
    const t = line ? line + " " + word : word;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = word; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
}

function planks(THREE, D) {
  // wide oak boards, a few calm tones (clean, not busy)
  const c = document.createElement("canvas");
  c.width = 256; c.height = 512;
  const g = c.getContext("2d");
  const tones = ["#74512f", "#6b4a2c", "#7b5733", "#6f4d2d"];
  for (let i = 0; i < 4; i++) {
    g.fillStyle = tones[i]; g.fillRect(i * 64, 0, 64, 512);
    const cut = (i * 173) % 512;
    g.fillStyle = "rgba(30,18,10,.45)"; g.fillRect(i * 64, cut, 64, 2);
    g.fillRect(i * 64, 0, 2, 512);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(W / 2.4, D / 4.8);
  t.anisotropy = 8;
  return t;
}

function runner(THREE, D) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#5b1a2e"; g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#c89b3c"; g.fillRect(8, 0, 6, 256); g.fillRect(114, 0, 6, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, Math.max(2, D / 2.6));
  return t;
}

// The skirting board, with a gap at each door in the middle of an end wall: kit.room's own skirting ran straight
// through the doorways, level with the door's glowing panel, and flickered against it.
function skirting(kit, w, d, color, sides) {
  const m = kit.mat(color);
  for (const z of [-d / 2 + 0.04, d / 2 - 0.04]) for (const s of [-1, 1]) {
    const len = w / 2 - 1.5;
    kit.box({ x: s * (1.5 + len / 2), z, w: len, d: 0.08, h: 0.16, material: m, shadow: false });
  }
  if (sides) for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) kit.box({ x, z: 0, w: 0.08, d, h: 0.16, material: m, shadow: false });
}
