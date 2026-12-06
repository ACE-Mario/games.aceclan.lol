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

    // ---- Shell: floor, walls, wainscot, ceiling coffers ----
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: tiles(THREE, D), roughness: 0.42, metalness: 0.08 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: wallpaper(THREE, D), roughness: 0.9 }), ceiling: "#120e1c" });
    skirting(kit, W, D, "#c89b3c", false);
    // The dado and its brass rail stop at each door frame (they used to run straight across the doorways, and showed
    // through the empty free doors).
    const doorZ = (i) => south - ENTRY - Math.floor(i / 2) * SEG;
    for (const [x, left] of [[-W / 2 + 0.06, true], [W / 2 - 0.06, false]]) {
      const gaps = slots.map((s, i) => i).filter(i => (i % 2 === 0) === left).map(doorZ).sort((a, b) => b - a);
      let from = south;
      for (const z of [...gaps, null]) {
        const to = z === null ? north : z + 1.5;
        if (from - to > 0.05) {
          const mid = (from + to) / 2, len = from - to;
          kit.box({ x, z: mid, w: 0.12, d: len, h: 1.1, color: "#1d1630" });
          kit.box({ x, z: mid, y: 1.1, w: 0.16, d: len, h: 0.06, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
        }
        if (z !== null) from = z - 1.5;
      }
    }
    // A long runner down the middle
    kit.rug({ w: 2.6, d: D - 1.2, material: new THREE.MeshStandardMaterial({ map: runner(THREE, D), roughness: 0.95 }) });
    // Ceiling: beams across and a glowing strip down each side
    for (let z = south - 3; z > north + 1; z -= SEG / 2) kit.box({ x: 0, z, y: H - 0.32, w: W, d: 0.28, h: 0.32, color: "#1c1628", shadow: false });
    // (the strips hang just under the beams: they used to run through them)
    for (const x of [-2.2, 2.2]) kit.box({ x, z: 0, y: H - 0.38, w: 0.16, d: D - 1, h: 0.05, material: kit.glow("#c4b5fd", 1.25), shadow: false });

    // ---- Light: soft all over, warm lamps by the doors ----
    kit.light({ type: "hemi", color: "#d4c9ff", ground: "#3a2448", intensity: 1.7 });
    kit.light({ type: "ambient", color: "#ffffff", intensity: 0.4 });
    kit.light({ type: "sun", color: "#ffe8cc", intensity: 0.7, x: 3, y: 16, z: south - 2, target: [0, 0, 0], shadow: true, shadowSize: Math.max(12, D * 0.6) });
    const lampEvery = Math.max(1, Math.round(pairs / 3));
    for (let i = 0; i < pairs; i += lampEvery) kit.light({ type: "point", color: "#ffcf8a", intensity: 10, distance: 13, x: 0, y: 3.6, z: south - ENTRY - i * SEG - SEG / 2, important: i === 0 });

    // ---- The way back to the Lounge ----
    kit.door({ to: "lounge", id: "hallway.lounge", x: 0, z: south, facing: Math.PI, color: "#a78bfa", label: "Lounge", style: "doors" });
    kit.spawn({ x: 0, z: south - 3, facing: Math.PI });
    kit.text({ text: "ACE HALLWAY", color: "#9be7f5", glow: "#3bc9db", x: 0, y: 4.55, z: south - 0.22, ry: Math.PI, w: 5.4, h: 0.8, size: 150, px: 1024, fit: true });
    kit.light({ type: "point", color: "#3bc9db", intensity: 1.5, distance: 6, x: 0, y: 4.55, z: south - 1 });

    // ---- Doors down both sides, each with a name plate ----
    const plates = [];
    slots.forEach((s, i) => {
      const pair = Math.floor(i / 2), left = i % 2 === 0;
      const z = south - ENTRY - pair * SEG;
      const x = left ? -W / 2 : W / 2;
      const facing = left ? Math.PI / 2 : -Math.PI / 2;
      const color = s.to ? COLORS[i % COLORS.length] : "#4b4560";
      const d = kit.door({ to: s.to, id: s.id, x, z, facing, color, label: s.to ? s.name : "Free door", style: "doors" });
      const num = String(i + 1).padStart(2, "0");
      const toId = d.to;                                   // the world map may have pointed it elsewhere
      const inward = left ? 1 : -1;
      plates.push(namePlate(kit, { x: x + inward * 0.08, z: z + 2.25, ry: facing, num, color, get name() { return d.open ? (d.label || kit.engine.areaName(toId)) : "Free door"; }, id: toId, open: d.open }));
      // Wall lamps between the doors
      sconce(kit, x + inward * 0.12, z - 3.2, facing);
    });
    // Benches and plants in the gaps along the middle
    for (let p = 0; p < pairs; p++) {
      const z = south - ENTRY - p * SEG - SEG / 2;
      if (p % 2 === 0) bench(kit, 0, z);
      else { plant(kit, -2.4, z); plant(kit, 2.4, z); }
    }

    // ---- The far end: the Cinema's grand door, or a window over the city ----
    if (end) {
      kit.door({ to: "cinema", id: "hallway.cinema", x: 0, z: north, facing: 0, color: "#ff4655", label: end.name || "Cinema", style: "doors", wood: "#5c1020" });
      cinemaFront(kit, north);
    } else {
      kit.box({ x: 0, z: north + 0.12, y: 0.9, w: 5.2, h: 3.2, d: 0.2, color: "#14101f" });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 2.9), new THREE.MeshBasicMaterial({ map: night(THREE), toneMapped: false }));
      m.position.set(0, 2.5, north + 0.24); kit.add(m);
    }

    // ---- A directory by the entrance ----
    const list = [...(end ? [{ name: end.name || "Cinema", num: "END", id: "cinema", color: "#ff4655" }] : []),
      ...slots.filter(s => s.to).map((s, i) => ({ name: s.name, num: String(slots.indexOf(s) + 1).padStart(2, "0"), id: s.to, color: COLORS[slots.indexOf(s) % COLORS.length] }))];
    directory(kit, -W / 2 + 0.11, south - 4.2, Math.PI / 2, list);
    // Signs sit above the dado rail on a board, so the rail no longer cuts across their bottom.
    kit.box({ x: W / 2 - 0.05, z: south - 4.2, y: 1.2, w: 0.1, d: 2.34, h: 2.74, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
    kit.canvas({ w: 2.2, h: 2.6, x: W / 2 - 0.11, y: 2.57, z: south - 4.2, ry: -Math.PI / 2, px: 440, draw(ctx, w, h) {
      ctx.fillStyle = "#120e1c"; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 8; ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = "#ffd43b"; ctx.font = "700 46px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText("MAKE A ROOM", w / 2, 90);
      ctx.fillStyle = "#e5e7eb"; ctx.font = "600 28px system-ui, sans-serif";
      wrap(ctx, "Tap the hammer at the top to build your own room. Save it and it gets a door in this hallway.", w / 2, 160, w - 70, 36);
      ctx.font = "64px system-ui"; ctx.fillText("🔨", w / 2, h - 70);
    } });

    // Live plates: who's inside each room
    let tick = 0;
    kit.onFrame(dt => { tick += dt; if (tick > 1.5) { tick = 0; plates.forEach(p => p.redraw()); } });
  },
};

// ---- Pieces ------------------------------------------------------------------------------------------------------------
function namePlate(kit, p) {
  // a brass-edged backing so the plate sits on the wall instead of floating
  kit.box({ x: p.x - Math.sin(p.ry) * 0.03, z: p.z - Math.cos(p.ry) * 0.03, y: 1.85 - 0.68, w: 1.0, d: 0.05, h: 1.36, ry: p.ry, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
  const s = kit.canvas({ w: 0.92, h: 1.25, x: p.x + Math.sin(p.ry) * 0.01, y: 1.85, z: p.z + Math.cos(p.ry) * 0.01, ry: p.ry, px: 300, draw(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#1d1630"); g.addColorStop(1, "#0f0b18");
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(0, 0, w, h, 18); ctx.fill();
    ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 6; ctx.beginPath(); ctx.roundRect(5, 5, w - 10, h - 10, 14); ctx.stroke();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 16;
    ctx.font = "700 108px Rajdhani, sans-serif"; ctx.fillText(p.num, w / 2, 92);
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff"; ctx.font = "700 40px Rajdhani, sans-serif";
    const name = p.name.toUpperCase();
    const words = name.split(" "), lines = [];
    let line = "";
    for (const word of words) { const t = line ? line + " " + word : word; if (ctx.measureText(t).width > w - 40 && line) { lines.push(line); line = word; } else line = t; }
    if (line) lines.push(line);
    const shown = lines.slice(0, 3);
    const widest = Math.max(...shown.map(l => ctx.measureText(l).width));
    if (widest > w - 30) ctx.font = `700 ${Math.floor(40 * (w - 30) / widest)}px Rajdhani, sans-serif`;   // a long word: smaller, never cut off
    shown.forEach((l, i) => ctx.fillText(l, w / 2, 190 + i * 42));
    const n = p.open ? kit.engine.peopleIn(p.id).length : 0;
    ctx.font = "600 30px system-ui, sans-serif";
    ctx.fillStyle = n ? "#69db7c" : "#8b84a3";
    ctx.fillText(p.open ? (n ? `● ${n} inside` : "Empty") : "Ready for a room", w / 2, h - 46);
  } });
  return s;
}

function sconce(kit, x, z, ry) {
  const f = { x: Math.sin(ry), z: Math.cos(ry) };
  kit.box({ x, z, y: 2.6, w: 0.34, d: 0.12, h: 0.5, ry, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
  kit.box({ x: x + f.x * 0.1, z: z + f.z * 0.1, y: 2.66, w: 0.24, d: 0.12, h: 0.38, ry, material: kit.glow("#ffe8b0", 1.2), shadow: false });
}

function bench(kit, x, z) {
  kit.box({ x, z, w: 0.7, d: 2.0, h: 0.42, color: "#3a2340", solid: true });
  kit.box({ x, z, y: 0.42, w: 0.76, d: 2.06, h: 0.08, color: "#5b3fb5" });
}

function plant(kit, x, z) {
  kit.cyl({ x, z, r: 0.3, rTop: 0.36, h: 0.5, sides: 8, color: "#c2410c", solid: true });
  const greens = ["#2f9e44", "#37b24d", "#2b8a3e"];
  for (let i = 0; i < 3; i++) kit.cyl({ x, z, y: 0.5 + i * 0.4, r: 0.5 - i * 0.13, rTop: 0, h: 0.8, sides: 6, color: greens[i] });
}

function directory(kit, x, z, ry, list) {
  const rows = Math.max(6, list.length);
  const h = Math.min(3.4, 0.9 + rows * 0.24);       // (stays under the ceiling beams)
  // above the dado rail (it used to hide the bottom of a long list), on a brass-edged board
  kit.box({ x: x - Math.sin(ry) * 0.06, z, y: 1.2, w: 2.54, d: 0.1, h: h + 0.14, ry, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
  kit.canvas({ w: 2.4, h, x, y: 1.27 + h / 2, z, ry, px: 520, draw(ctx, w, hh) {
    ctx.fillStyle = "#120e1c"; ctx.fillRect(0, 0, w, hh);
    ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 8; ctx.strokeRect(10, 10, w - 20, hh - 20);
    ctx.fillStyle = "#c4b5fd"; ctx.font = "700 50px Rajdhani, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("ROOMS", w / 2, 74);
    const rh = Math.min(54, (hh - 120) / Math.max(1, list.length));
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    if (!list.length) { ctx.fillStyle = "#8b84a3"; ctx.font = "600 28px system-ui"; ctx.fillText("No rooms yet: build one!", 40, 140); }
    list.forEach((r, i) => {
      const y = 124 + i * rh;
      ctx.fillStyle = r.color; ctx.font = `700 ${Math.round(rh * 0.7)}px Rajdhani, sans-serif`; ctx.fillText(r.num, 36, y);
      ctx.fillStyle = "#fff"; ctx.font = `600 ${Math.round(rh * 0.56)}px system-ui, sans-serif`;
      let t = r.name;
      while (ctx.measureText(t).width > w - 170 && t.length > 3) t = t.slice(0, -2);
      ctx.fillText(t === r.name ? t : t + "…", 140, y);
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

function tiles(THREE, D) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    g.fillStyle = (x + y) % 2 ? "#2a2238" : "#1f1a2b";
    g.fillRect(x * 64, y * 64, 64, 64);
    g.fillStyle = "rgba(255,255,255,.035)"; g.fillRect(x * 64 + 4, y * 64 + 4, 56, 2);
  }
  g.strokeStyle = "rgba(200,155,60,.35)"; g.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(W / 2, D / 2);
  t.anisotropy = 8;
  return t;
}

function wallpaper(THREE, D) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#2b2142"; g.fillRect(0, 0, 128, 256);
  g.fillStyle = "#33284f";
  for (let y = 0; y < 256; y += 64) { g.beginPath(); g.moveTo(64, y + 8); g.lineTo(96, y + 32); g.lineTo(64, y + 56); g.lineTo(32, y + 32); g.closePath(); g.fill(); }
  g.fillStyle = "rgba(200,155,60,.25)"; g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(Math.max(4, D / 1.2), 3);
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
