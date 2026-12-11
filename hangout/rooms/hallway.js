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
    kit.sky("#0b0a12");

    // ---- Shell (Dec 9 rework: a proper old club corridor): parquet floor, green damask above oak panelling,
    // a coffered ceiling with drum lamps, framed paintings and wall lamps between the doors ----
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: parquet(THREE, D), roughness: 0.6, metalness: 0 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: wallpaper(THREE, D), roughness: 0.92 }), ceiling: "#4a3a2c", beams: false, shine: 0.08 });
    skirting(kit, W, D, "#3a2619", false);
    for (const [x, ry] of [[-W / 2, Math.PI / 2], [W / 2, -Math.PI / 2]])
      kit.panelling({ from: [x, south], to: [x, north], ry, h: 1.15, color: "#5a3a24", panelColor: "#62402a" });
    // A long runner down the middle
    kit.rug({ w: 2.6, d: D - 1.2, material: new THREE.MeshStandardMaterial({ map: runner(THREE, D), roughness: 0.95 }) });
    // Coffered ceiling: beams across and two along
    const beam = kit.mat("#3a2619", { roughness: 0.85 });
    const cb = kit.merged(), ceilG = new THREE.Group();
    for (let z = south - SEG / 4; z > north; z -= SEG / 2) cb.box(beam, W, 0.3, 0.26, 0, H - 0.15, z);
    for (const x of [-W / 2 + 0.3, -1.6, 1.6, W / 2 - 0.3]) cb.box(beam, 0.24, 0.24, D, x, H - 0.12, 0);
    cb.done(ceilG, { shadow: false });
    kit.add(ceilG);

    // ---- Light: soft all over, warm drum lamps down the middle ----
    kit.light({ type: "hemi", color: "#ffe2c0", ground: "#3a2618", intensity: 1.5 });
    kit.light({ type: "ambient", color: "#ffffff", intensity: 0.3 });
    kit.light({ type: "sun", color: "#ffe8cc", intensity: 0.6, x: 3, y: 16, z: south - 2, target: [0, 0, 0], shadow: true, shadowSize: Math.max(12, D * 0.6) });
    const lampEvery = Math.max(1, Math.round(pairs / 3));
    for (let i = 0; i < pairs; i++) {
      const z = south - ENTRY - i * SEG - SEG / 2;
      kit.pendant({ x: 0, z, kind: "drum", drop: 1.3, size: 1.1, light: i % lampEvery === 0, intensity: 9, distance: 13, important: i === 0 });
    }

    // ---- The way back to the Lounge, and the hall's name above it ----
    kit.door({ to: "lounge", id: "hallway.lounge", x: 0, z: south, facing: Math.PI, color: "#a78bfa", label: "Lounge", style: "doors" });
    kit.spawn({ x: 0, z: south - 3, facing: Math.PI });
    kit.sign({ text: "THE ACE HALLWAY", style: "brass", x: 0, y: 4.72, z: south, ry: Math.PI, w: 3.2, h: 0.42, depth: 0.04 });

    // ---- Doors down both sides, each with a name plate, a painting and a wall lamp ----
    const ARTS = ["landscape", "portrait", "sunset", "abstract", "map"];
    const plates = [];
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
      const d = kit.door({ to: s.to, id: s.id, x, z, facing, color, label: s.to ? s.name : "Free door", style: "doors" });
      const num = String(i + 1).padStart(2, "0");
      const toId = d.to;                                   // the world map may have pointed it elsewhere
      plates.push(namePlate(kit, { x, z: z + 2.3, ry: facing, num, color, get name() { return d.open ? (d.label || kit.engine.areaName(toId)) : "Free door"; }, id: toId, open: d.open }));
      kit.sconce({ x, z: z - 1.85, y: 2.45, ry: facing });
      kit.frame({ x, z: z - 3.0, y: 2.35, ry: facing, w: 0.95, h: 1.2, art: ARTS[i % ARTS.length], seed: i * 11 + 3, frame: i % 3 ? "gold" : "wood" });
    });
    // Down the middle: upholstered benches and round tables with flowers, in turn
    for (let p = 0; p < pairs; p++) {
      const z = south - ENTRY - p * SEG - SEG / 2;
      if (p % 2 === 0) kit.bench({ x: 0, z, ry: Math.PI / 2, len: 2.0 });
      else {
        kit.prop("tableRound", { x: 0, z, scale: 2.2, solid: true, block: { w: 1.1, d: 1.1, h: 0.8 }, colors: { wood: "#6b4a2f" } });
        kit.prop("plantSmall1", { x: 0, z, y: 0.78, scale: 3.6 });
      }
    }

    // ---- The far end: the Cinema's grand door, or a window over the city ----
    if (end) {
      kit.door({ to: "cinema", id: "hallway.cinema", x: 0, z: north, facing: 0, color: "#ff4655", label: end.name || "Cinema", style: "doors", wood: "#5c1020" });
      cinemaFront(kit, north);
    } else {
      kit.window({ x: 0, z: north, y: 2.6, ry: 0, w: 4.4, h: 2.8, panes: 3, view: "night" });
    }

    // ---- The entrance: a rug, a big lamp, plants, a directory and the "make a room" board ----
    kit.fancyRug({ x: 0, z: south - 4.6, w: 5.6, d: 6.4, color: "#5a1f2a", border: "#c89b3c" });
    kit.pendant({ x: 0, z: south - 4.6, kind: "drum", drop: 1.5, size: 1.6, light: true, intensity: 7, distance: 12, important: true });   // where you arrive: kept on Low too, so Low and Medium look the same here
    for (const sx of [-1, 1]) kit.plant({ x: sx * (W / 2 - 0.6), z: south - 0.7 });
    const list = [...(end ? [{ name: end.name || "Cinema", num: "END", id: "cinema", color: "#ff4655" }] : []),
      ...slots.filter(s => s.to).map((s, i) => ({ name: s.name, num: String(slots.indexOf(s) + 1).padStart(2, "0"), id: s.to, color: COLORS[slots.indexOf(s) % COLORS.length] }))];
    directory(kit, -W / 2, south - 4.2, Math.PI / 2, list);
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

    // Live plates: who's inside each room
    let tick = 0;
    kit.onFrame(dt => { tick += dt; if (tick > 1.5) { tick = 0; plates.forEach(p => p.redraw()); } });
  },
};

// ---- Pieces ------------------------------------------------------------------------------------------------------------
function namePlate(kit, p) {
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
    const n = p.open ? kit.engine.peopleIn(p.id).length : 0;
    ctx.font = "600 30px system-ui, sans-serif";
    ctx.fillStyle = n ? "#8fd49a" : "#a8977a";
    ctx.fillText(p.open ? (n ? `● ${n} inside` : "Empty") : "Ready for a room", w / 2, h - 46);
  } });
}

function directory(kit, x, z, ry, list) {
  const rows = Math.max(6, list.length);
  const h = Math.min(3.2, 0.9 + rows * 0.24);       // (stays under the ceiling beams)
  kit.board({ w: 2.3, h, x, y: 1.32 + h / 2, z, ry, px: 520, draw(ctx, w, hh) {
    const g = ctx.createLinearGradient(0, 0, 0, hh); g.addColorStop(0, "#2c1d14"); g.addColorStop(1, "#1b110b");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, hh);
    ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 6; ctx.strokeRect(14, 14, w - 28, hh - 28);
    ctx.fillStyle = "#efe2c4"; ctx.font = "700 50px Rajdhani, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("ROOMS", w / 2, 74);
    ctx.fillStyle = "#c89b3c"; ctx.fillRect(w / 2 - 60, 98, 120, 4);
    const rh = Math.min(54, (hh - 130) / Math.max(1, list.length));
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    if (!list.length) { ctx.fillStyle = "#a8977a"; ctx.font = "600 28px system-ui"; ctx.fillText("No rooms yet: build one!", 40, 150); }
    list.forEach((r, i) => {
      const y = 134 + i * rh;
      ctx.fillStyle = "#c89b3c"; ctx.font = `700 ${Math.round(rh * 0.7)}px Rajdhani, sans-serif`; ctx.fillText(r.num, 40, y);
      ctx.fillStyle = r.color; ctx.fillRect(122, y - rh * 0.22, 5, rh * 0.44);
      ctx.fillStyle = "#efe2c4"; ctx.font = `600 ${Math.round(rh * 0.56)}px system-ui, sans-serif`;
      let t = r.name;
      while (ctx.measureText(t).width > w - 180 && t.length > 3) t = t.slice(0, -2);
      ctx.fillText(t === r.name ? t : t + "…", 142, y);
    });
  } });
}

function cinemaFront(kit, north) {
  // A marquee over the cinema door, with chasing bulbs
  const { THREE } = kit;
  kit.box({ x: 0, z: north + 0.35, y: 3.55, w: 5.6, d: 0.7, h: 1.2, color: "#1a0d12" });
  const sign = kit.text({ text: "CINEMA", w: 4.6, h: 0.8, x: 0, y: 4.15, z: north + 0.72, size: 140, color: "#fff", glow: "#ff4655", px: 1024 });
  void sign;
  const bulbs = [];
  for (let i = 0; i < 22; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: "#ffe066", toneMapped: false }));
    b.position.set(-2.7 + (i / 21) * 5.4, 3.58, north + 0.72);
    kit.add(b); bulbs.push(b);
  }
  // A soft wave of light rolls along the bulbs (smooth, never an on/off chase).
  const hot = new THREE.Color("#fff3bf"), dim = new THREE.Color("#7a5c00");
  kit.onFrame((dt, t) => bulbs.forEach((b, i) => b.material.color.lerpColors(dim, hot, (Math.sin(t * 1.6 - i * 0.55) + 1) / 2)));
  kit.light({ type: "point", color: "#ff4655", intensity: 6, distance: 8, x: 0, y: 3.2, z: north + 1.6, important: true });
  // Film posters either side (original art: shapes, not real films)
  const posters = [["ACE NIGHT", "#7c3aed", "#ff4fd8"], ["BARON STEAL", "#0f766e", "#ffd43b"], ["THE THROW", "#9f1239", "#fda4af"], ["PENTAKILL", "#1d4ed8", "#93c5fd"]];
  [[-3.2, 0], [3.2, 1]].forEach(([x, k]) => {
    const [title, a, b] = posters[k];
    kit.box({ x, z: north + 0.1, y: 0.9, w: 1.5, d: 0.12, h: 2.2, color: "#c89b3c", matOpts: { metalness: 0.6, roughness: 0.35 } });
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

function parquet(THREE, D) {
  // herringbone oak
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#6b4a2f"; g.fillRect(0, 0, 256, 256);
  const tones = ["#7a5636", "#6a4a2e", "#83603c", "#5f4229", "#74522f"];
  let k = 0;
  for (let y = -64; y < 320; y += 32) for (let x = -64; x < 320; x += 64) {
    for (const dir of [1, -1]) {
      g.save(); g.translate(x + (dir < 0 ? 32 : 0), y); g.rotate(dir * Math.PI / 4);
      g.fillStyle = tones[(k++ * 7) % tones.length]; g.fillRect(0, 0, 64, 16);
      g.strokeStyle = "rgba(30,18,10,.55)"; g.lineWidth = 1.5; g.strokeRect(0, 0, 64, 16);
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(W / 2.4, D / 2.4);
  t.anisotropy = 8;
  return t;
}

function wallpaper(THREE, D) {
  // deep green damask
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#24382c"; g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#2c4434";
  for (let y = 0; y < 256; y += 128) for (const x of [0, 64, 128]) {
    const yy = y + (x === 64 ? 64 : 0);
    g.beginPath(); g.ellipse(x, yy + 64, 18, 34, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(x, yy + 64, 30, 12, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(x, yy + 22, 6, 0, 7); g.arc(x, yy + 106, 6, 0, 7); g.fill();
  }
  g.fillStyle = "rgba(200,155,60,.10)"; g.fillRect(0, 0, 1, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(Math.max(4, D / 1.1), 3.4);
  return t;
}

function runner(THREE, D) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#5b1a2e"; g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#c89b3c"; g.fillRect(8, 0, 6, 256); g.fillRect(114, 0, 6, 256);
  g.fillStyle = "#7a2440";
  for (let y = 0; y < 256; y += 64) { g.beginPath(); g.moveTo(64, y + 10); g.lineTo(90, y + 32); g.lineTo(64, y + 54); g.lineTo(38, y + 32); g.closePath(); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, Math.max(2, D / 2.6));
  return t;
}

function night(THREE) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 300;
  const g = c.getContext("2d");
  const s = g.createLinearGradient(0, 0, 0, 300);
  s.addColorStop(0, "#090726"); s.addColorStop(1, "#5b2a7a");
  g.fillStyle = s; g.fillRect(0, 0, 512, 300);
  g.fillStyle = "#fff";
  for (let i = 0; i < 40; i++) g.fillRect((i * 131) % 512, (i * 71) % 150, 1.5, 1.5);
  let x = 0;
  while (x < 512) { const w = 30 + (x * 7) % 40, h = 80 + (x * 13) % 120; g.fillStyle = "#0a0818"; g.fillRect(x, 300 - h, w, h); x += w + 4; }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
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
