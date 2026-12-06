// The Lounge: where everyone arrives. Sofas round a holo table, a bar, a pool table, a night skyline,
// and doors to the Arcade (east), the Trophy Room (west), the Casino (north) and the Hallway (south), where every
// other room has its own door.
export default {
  id: "lounge",
  name: "Lounge",
  build(kit) {
    const { THREE } = kit;
    const W = 26, D = 22, H = 6;
    kit.sky("#0b0a12");

    // ---- Shell ----
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: planks(THREE), roughness: 0.55, metalness: 0.05 }),
      wall: "#2b2142", ceiling: "#140f1f", trim: "#c89b3c", shine: 0.16 });
    // wainscot and a gold rail
    for (const [x, z, w, d] of [[0, -D / 2 + 0.06, W, 0.12], [0, D / 2 - 0.06, W, 0.12], [-W / 2 + 0.06, 0, 0.12, D], [W / 2 - 0.06, 0, 0.12, D]]) {
      kit.box({ x, z, w, d, h: 1.2, color: "#1d1630" });
      kit.box({ x, z, w: w === 0.12 ? 0.16 : w, d: d === 0.12 ? 0.16 : d, y: 1.2, h: 0.06, color: "#c89b3c", matOpts: { metalness: 0.7, roughness: 0.3 } });
    }
    // ceiling light strips
    for (const z of [-6, 0, 6]) kit.box({ x: 0, z, y: H - 0.1, w: 16, d: 0.18, h: 0.08, material: kit.glow("#c4b5fd", 1.3), shadow: false });
    for (const x of [-9, 9]) kit.box({ x, z: 0, y: H - 0.1, w: 0.18, d: 14, h: 0.08, material: kit.glow("#c4b5fd", 1.3), shadow: false });

    // ---- Light ----
    kit.light({ type: "hemi", color: "#a5b4ff", ground: "#2a1838", intensity: 0.9 });
    kit.light({ type: "sun", color: "#ffe8cc", intensity: 1.1, x: 5, y: 14, z: 7, target: [0, 0, 0], shadow: true, shadowSize: 15 });
    kit.light({ type: "point", color: "#ffb366", intensity: 10, distance: 11, x: 0, y: 3.2, z: 0, important: true });

    // ---- Doors ----
    kit.door({ to: "arcade", id: "lounge.east", x: W / 2, z: 0, facing: -Math.PI / 2, color: "#ff4fd8" });
    kit.door({ to: "trophies", id: "lounge.west", x: -W / 2, z: 0, facing: Math.PI / 2, color: "#ffd43b" });
    kit.door({ to: "casino", id: "lounge.north", x: 0, z: -D / 2, facing: 0, color: "#40c057", label: "Casino" });
    kit.door({ to: "hallway", id: "lounge.south", x: 0, z: D / 2, facing: Math.PI, color: "#3bc9db", label: "Hallway" });
    kit.spawn({ x: 0, z: 6.5, facing: Math.PI });

    // ---- Big neon sign ----
    kit.neon({ text: "ACE HANGOUT", color: "#a78bfa", x: 0, y: 5.05, z: -D / 2 + 0.25, w: 8, h: 1.1, size: 150, intensity: 8 });

    // ---- Screens either side of the casino door ----
    const screenFrame = (x) => kit.box({ x, z: -D / 2 + 0.12, y: 1.45, w: 5.3, h: 3.1, d: 0.2, color: "#0d0b14" });
    screenFrame(-6.5); screenFrame(6.5);
    kit.canvas({ w: 5, h: 2.8, x: -6.5, y: 3.0, z: -D / 2 + 0.24, px: 800, fps: 1, draw(ctx, w, h) {
      bg(ctx, w, h, "#1b1340", "#3b1c6e");
      ctx.fillStyle = "#c4b5fd"; ctx.font = "700 54px Rajdhani, sans-serif"; ctx.fillText("IN THE HANGOUT", 40, 80);
      const me = kit.me();
      const all = [{ name: me.name || "You", here: "lounge" }, ...kit.engine && peopleAll(kit)];
      ctx.font = "600 38px Rajdhani, sans-serif";
      all.slice(0, 7).forEach((p, i) => {
        ctx.fillStyle = "#40c057"; ctx.beginPath(); ctx.arc(54, 140 + i * 50, 9, 0, 7); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillText(p.name, 80, 152 + i * 50);
      });
      if (all.length > 7) { ctx.fillStyle = "#9ca3af"; ctx.fillText(`+${all.length - 7} more`, 80, 152 + 7 * 50); }
    } });
    kit.canvas({ w: 5, h: 2.8, x: 6.5, y: 3.0, z: -D / 2 + 0.24, px: 800, fps: 1, draw(ctx, w, h, t) {
      bg(ctx, w, h, "#0f2a3a", "#123b52");
      const d = new Date();
      ctx.fillStyle = "#fff"; ctx.font = "700 150px Rajdhani, sans-serif";
      ctx.fillText(d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), 40, 180);
      ctx.fillStyle = "#7dd3fc"; ctx.font = "700 40px Rajdhani, sans-serif";
      ctx.fillText(d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }).toUpperCase(), 44, 240);
      const tips = ["Arcade is through the pink door: walk up to a cabinet to start a game for everyone",
        "The Trophy Room has the clan's best ever League games", "Turn on Voice and walk over to someone to talk",
        "Press 1-8 for emotes. Try dancing on the sofa", "Press Enter to chat. Your words float over your head",
        "The Hallway (south door) has a door for every room, and the Cinema at the far end"];
      ctx.fillStyle = "#e5e7eb"; ctx.font = "600 30px system-ui, sans-serif";
      wrap(ctx, tips[Math.floor(Date.now() / 8000) % tips.length], 44, 320, 720, 38);
    } });

    // ---- Centre: rug, sofas, holo table ----
    const rug = new THREE.Mesh(new THREE.CircleGeometry(4.6, 40), new THREE.MeshStandardMaterial({ map: rugTex(THREE), roughness: 0.95 }));
    rug.rotation.x = -Math.PI / 2; rug.position.y = 0.008; rug.receiveShadow = true; kit.add(rug);
    sofa(kit, 0, -3.1, 0, "#5b3fb5");
    sofa(kit, -3.2, 0, Math.PI / 2, "#5b3fb5");
    sofa(kit, 3.2, 0, -Math.PI / 2, "#5b3fb5");
    kit.music("lounge");
    kit.box({ x: 0, z: 0, w: 2.2, d: 1.3, h: 0.42, color: "#1a1626", solid: true });
    kit.box({ x: 0, z: 0, y: 0.42, w: 2.3, d: 1.4, h: 0.05, color: "#c89b3c", matOpts: { metalness: 0.8, roughness: 0.25 } });
    const holo = new THREE.Group();
    holo.position.set(0, 1.25, 0);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.03, 8, 40), kit.glow("#a78bfa", 1.6));
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 8, 40), kit.glow("#ff4fd8", 1.6));
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshStandardMaterial({ color: "#c4b5fd", emissive: "#7c3aed", emissiveIntensity: 1.4, flatShading: true }));
    holo.add(ring1, ring2, gem);
    kit.add(holo);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.75, 0.8, 24, 1, true), new THREE.MeshBasicMaterial({ color: "#a78bfa", transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    beam.position.set(0, 0.87, 0); kit.add(beam);
    kit.onFrame((dt, t) => {
      ring1.rotation.set(t * 0.9, t * 0.6, 0); ring2.rotation.set(-t * 0.7, 0, t * 1.1);
      gem.rotation.y = t * 1.5; gem.position.y = Math.sin(t * 2) * 0.08;
    });
    // floor lamps
    for (const [x, z] of [[-4.5, -3.8], [4.5, -3.8]]) lamp(kit, x, z);

    // ---- Bar (south-west) ----
    const bx = -9.5, bz = 7.5;
    kit.box({ x: bx, z: bz - 1.2, w: 5, d: 0.9, h: 1.1, color: "#3a2340", solid: true });
    kit.box({ x: bx, z: bz - 1.2, y: 1.1, w: 5.2, d: 1.1, h: 0.08, color: "#c89b3c", matOpts: { metalness: 0.8, roughness: 0.25 } });
    kit.box({ x: bx, z: bz - 0.74, y: 0.15, w: 5, d: 0.04, h: 0.06, material: kit.glow("#ff4fd8", 1.5), shadow: false });
    for (let i = 0; i < 4; i++) { kit.cyl({ x: bx - 1.8 + i * 1.2, z: bz - 2.1, r: 0.22, h: 0.75, color: "#c89b3c", sides: 8 }); kit.cyl({ x: bx - 1.8 + i * 1.2, z: bz - 2.1, y: 0.75, r: 0.3, h: 0.1, color: "#ff4fd8", sides: 12 }); }
    kit.box({ x: bx, z: D / 2 - 0.4, y: 1.3, w: 5, d: 0.5, h: 0.06, color: "#1c1628" });
    kit.box({ x: bx, z: D / 2 - 0.4, y: 2.1, w: 5, d: 0.5, h: 0.06, color: "#1c1628" });
    const bottles = ["#40c057", "#ff4fd8", "#3bc9db", "#ffd43b", "#ff6b6b", "#a78bfa"];
    for (let i = 0; i < 18; i++) {
      const row = i < 9 ? 1.36 : 2.16;
      kit.cyl({ x: bx - 2.1 + (i % 9) * 0.52, z: D / 2 - 0.4, y: row, r: 0.07, rTop: 0.04, h: 0.38, sides: 6, material: kit.glow(bottles[i % 6], 0.9), shadow: false });
    }
    kit.neon({ text: "BAR", color: "#ff4fd8", x: bx, y: 3.4, z: D / 2 - 0.25, ry: Math.PI, w: 2.4, h: 0.9, size: 170, intensity: 5 });

    // ---- Pool table (south-east) ----
    const px = 8.5, pz = 6;
    kit.box({ x: px, z: pz, w: 2.6, d: 1.5, h: 0.8, color: "#4a2a17", solid: true });
    kit.box({ x: px, z: pz, y: 0.8, w: 2.3, d: 1.2, h: 0.04, color: "#1f7a4a", matOpts: { roughness: 0.95 } });
    for (const [x, z] of [[-1.2, -0.68], [1.2, -0.68], [-1.2, 0.68], [1.2, 0.68]]) kit.box({ x: px + x, z: pz + z, y: 0.8, w: x ? 0.2 : 2.6, d: 0.14, h: 0.1, color: "#5c3a21" });
    kit.box({ x: px, z: pz - 0.68, y: 0.8, w: 2.6, d: 0.14, h: 0.1, color: "#5c3a21" });
    kit.box({ x: px, z: pz + 0.68, y: 0.8, w: 2.6, d: 0.14, h: 0.1, color: "#5c3a21" });
    kit.box({ x: px - 1.23, z: pz, y: 0.8, w: 0.14, d: 1.5, h: 0.1, color: "#5c3a21" });
    kit.box({ x: px + 1.23, z: pz, y: 0.8, w: 0.14, d: 1.5, h: 0.1, color: "#5c3a21" });
    const ballCols = ["#ffd43b", "#3e7bfa", "#e5484d", "#7c3aed", "#f59f00", "#2f9e44", "#7a1f1f", "#111", "#fff"];
    ballCols.forEach((c, i) => kit.ball({ x: px - 0.5 + (i % 4) * 0.13 + (i > 7 ? 0.9 : 0), z: pz - 0.2 + Math.floor(i / 4) * 0.13, y: 0.88, r: 0.05, detail: 1, color: c }));
    kit.box({ x: px, z: pz, y: 3.3, w: 1.8, d: 0.4, h: 0.12, color: "#1a1626" });
    kit.box({ x: px, z: pz, y: 3.25, w: 1.6, d: 0.3, h: 0.04, material: kit.glow("#fff3bf", 1.4), shadow: false });
    for (const sx of [-0.7, 0.7]) kit.cyl({ x: px + sx, z: pz, y: 3.42, r: 0.015, h: H - 3.42, sides: 6, color: "#3a3446", shadow: false });   // hung from the ceiling
    kit.light({ type: "point", color: "#fff3bf", intensity: 5, distance: 6, x: px, y: 3.0, z: pz });

    // ---- Night skyline windows on the south wall ----
    const sky = skyline(THREE);
    for (const x of [-4.9, 4.9]) {                       // either side of the hallway door
      kit.box({ x, z: D / 2 - 0.12, y: 1.5, w: 3.6, h: 3.0, d: 0.2, color: "#14101f" });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.6), new THREE.MeshBasicMaterial({ map: sky, toneMapped: false }));
      m.position.set(x, 3.0, D / 2 - 0.24); m.rotation.y = Math.PI; kit.add(m);
      kit.box({ x, z: D / 2 - 0.26, y: 2.97, w: 3.2, h: 0.06, d: 0.06, color: "#14101f" });
      kit.box({ x, z: D / 2 - 0.26, y: 1.7, w: 0.06, h: 2.6, d: 0.06, color: "#14101f" });
    }

    // ---- Plants, speakers, a reading corner, a jukebox and some bean bags ----
    for (const [x, z] of [[-11.8, -9.8], [11.8, -9.8], [11.8, 9.8], [-3.3, -9.8], [3.3, -9.8]]) plant(kit, x, z);
    for (const x of [-9.6, 9.6]) kit.prop("speaker", { x, z: -10.35, scale: 2.6, colors: { wood: "#1d1630" }, block: { w: 0.8, d: 0.8, h: 2 } });
    kit.prop("bookcaseOpen", { x: -12.6, z: -6.2, ry: Math.PI / 2, scale: 2.4, colors: { wood: "#3a2a4f" }, block: { w: 0.6, d: 1.9, h: 3 } });
    kit.prop("books", { x: -12.55, z: -6.2, y: 1.06, ry: Math.PI / 2, scale: 2.2 });
    kit.prop("loungeChairRelax", { x: -10.6, z: -3.6, ry: Math.PI * 0.75, scale: 2.4, colors: { carpet: "#c89b3c", wood: "#2a1f44" }, block: { w: 1.1, d: 1.1, h: 0.9 } });
    kit.prop("tableRound", { x: -11.2, z: -2.2, scale: 1.6, colors: { wood: "#3a2a4f" }, block: { w: 0.8, d: 0.8, h: 0.75 } });
    kit.prop("lampSquareTable", { x: -11.2, z: -2.2, y: 0.78, scale: 1.8 });
    kit.prop("rugRectangle", { x: -10.8, z: -3.2, ry: Math.PI / 2, scale: 2.4, colors: { carpet: "#4c2a7a" } });
    kit.prop("tableCoffee", { x: -6.6, z: -6.9, ry: 0.3, scale: 2.0, colors: { wood: "#3a2a4f" }, block: { w: 1.2, d: 0.7, h: 0.5 } });
    jukebox(kit, 11.9, -5.5);
    for (const [x, z, c] of [[-6, -6.5, "#e64980"], [-7.3, -5.6, "#3bc9db"], [6.6, -6.4, "#ffd43b"]]) {
      const bag = kit.ball({ x, z, y: 0.32, r: 0.55, detail: 1, color: c });
      bag.scale.set(1, 0.62, 1);
      kit.block({ x, z, w: 0.9, d: 0.9, h: 0.6 });
    }
  },
};

function peopleAll(kit) {
  // Everyone online in every room, for the lounge's "In the hangout" screen.
  const e = kit.engine;
  const out = [];
  for (const id of e.areas ? e.areas().map(a => a.id) : ["lounge", "arcade", "trophies"]) out.push(...e.peopleIn(id));
  return out;
}

function bg(ctx, w, h, a, b) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, a); g.addColorStop(1, b);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(255,255,255,.04)";
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 2);
}

function wrap(ctx, text, x, y, max, lh) {
  let line = "";
  for (const word of text.split(" ")) {
    const t = line ? line + " " + word : word;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = word; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
}

function planks(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  const cols = ["#4a3324", "#523a29", "#45301f", "#4e3626", "#563d2b"];
  for (let row = 0; row < 8; row++) {
    let x = -((row * 97) % 200);
    while (x < 512) {
      const len = 160 + ((row * 31 + x) % 3) * 60;
      g.fillStyle = cols[Math.abs((row * 7 + Math.floor(x / 50)) % cols.length)];
      g.fillRect(x, row * 64, len - 2, 62);
      g.fillStyle = "rgba(0,0,0,.08)";
      for (let k = 0; k < 4; k++) g.fillRect(x, row * 64 + 10 + k * 13, len - 2, 1);
      x += len;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 4);
  t.anisotropy = 8;
  return t;
}

function rugTex(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#2a1a4a"; g.fillRect(0, 0, 512, 512);
  for (let r = 250; r > 0; r -= 34) {
    g.strokeStyle = r % 68 ? "#7c3aed" : "#c89b3c"; g.lineWidth = 6;
    g.beginPath(); g.arc(256, 256, r, 0, 7); g.stroke();
  }
  g.fillStyle = "#c4b5fd"; g.font = "700 90px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("ACE", 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyline(THREE) {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 640;
  const g = c.getContext("2d");
  const s = g.createLinearGradient(0, 0, 0, 640);
  s.addColorStop(0, "#090726"); s.addColorStop(0.6, "#2a1155"); s.addColorStop(1, "#6b2a7a");
  g.fillStyle = s; g.fillRect(0, 0, 1024, 640);
  g.fillStyle = "#fff";
  for (let i = 0; i < 90; i++) g.fillRect((i * 173) % 1024, (i * 97) % 300, i % 7 ? 1.5 : 3, i % 7 ? 1.5 : 3);
  g.fillStyle = "#fff6d5"; g.beginPath(); g.arc(820, 120, 46, 0, 7); g.fill();
  for (let layer = 0; layer < 2; layer++) {
    let x = -20;
    while (x < 1024) {
      const w = 50 + ((x * 13 + layer * 50) % 70), h = (layer ? 220 : 160) + ((x * 7) % 230);
      g.fillStyle = layer ? "#0a0818" : "#1d1438";
      g.fillRect(x, 640 - h, w, h);
      if (layer) for (let wy = 640 - h + 12; wy < 630; wy += 18) for (let wx = x + 8; wx < x + w - 8; wx += 14) {
        if (((wx * 31 + wy * 17) % 11) < 4) { g.fillStyle = ((wx + wy) % 3) ? "#ffd27a" : "#9be7ff"; g.fillRect(wx, wy, 6, 8); }
      }
      x += w + 6;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function sofa(kit, x, z, facing, color) {
  const g = new kit.THREE.Group();
  const m = kit.mat(color), dark = kit.mat("#2a1f44");
  const add = (w, h, d, px, py, pz, mm = m) => { const o = new kit.THREE.Mesh(new kit.THREE.BoxGeometry(w, h, d), mm); o.position.set(px, py, pz); o.castShadow = !kit.mobile; o.receiveShadow = true; g.add(o); };
  add(2.96, 0.42, 0.96, 0, 0.21, 0, dark);         // a touch inside the arms and back, so no faces line up and flicker
  add(2.6, 0.2, 0.86, 0, 0.52, 0.04);
  add(3.0, 0.8, 0.3, 0, 0.62, -0.42);
  add(0.25, 0.62, 1.0, -1.38, 0.5, 0);
  add(0.25, 0.62, 1.0, 1.38, 0.5, 0);
  for (const cx of [-0.65, 0.65]) add(1.2, 0.12, 0.8, cx, 0.68, 0.06, kit.mat(color, { roughness: 0.95 }));
  g.position.set(x, 0, z);
  g.rotation.y = facing;
  kit.add(g);
  kit.block({ x, z, w: 3.0, d: 1.0, ry: facing, h: 0.7 });
}

function lamp(kit, x, z) {
  kit.cyl({ x, z, r: 0.22, h: 0.05, color: "#1a1626" });
  kit.cyl({ x, z, r: 0.03, h: 1.6, color: "#c89b3c", matOpts: { metalness: 0.8, roughness: 0.3 } });
  kit.cyl({ x, z, y: 1.55, r: 0.34, rTop: 0.2, h: 0.4, sides: 12, material: kit.glow("#ffe8b0", 1.1), shadow: false });
  kit.light({ type: "point", color: "#ffcf8a", intensity: 3.5, distance: 6, x, y: 1.7, z });
  kit.block({ x, z, w: 0.4, d: 0.4 });
}

function plant(kit, x, z) {
  kit.prop("pottedPlant", { x, z, ry: x * 1.7 + z, scale: 4.2, colors: { wood: "#2a1f44", woodDark: "#1a1626" }, block: { w: 0.8, d: 0.8, h: 2.4 } });
}

function jukebox(kit, x, z) {
  const g = new kit.THREE.Group();
  const body = kit.mat("#3a1d5c");
  const add = (geo, m, px, py, pz) => { const o = new kit.THREE.Mesh(geo, m); o.position.set(px, py, pz); o.castShadow = !kit.mobile; g.add(o); return o; };
  add(new kit.THREE.BoxGeometry(1.3, 1.5, 0.7), body, 0, 0.75, 0);
  const arch = add(new kit.THREE.CylinderGeometry(0.65, 0.65, 0.7, 16, 1, false, 0, Math.PI), body, 0, 1.5, 0);
  arch.rotation.set(Math.PI / 2, Math.PI / 2, 0);
  const tubes = ["#ff4fd8", "#ffd43b", "#3bc9db"];
  tubes.forEach((c, i) => { const t = add(new kit.THREE.TorusGeometry(0.55 - i * 0.1, 0.03, 6, 20, Math.PI), kit.glow(c, 1.5), 0, 1.5, 0.36); t.rotation.z = 0; });
  add(new kit.THREE.BoxGeometry(0.9, 0.5, 0.04), kit.glow("#ffe8b0", 0.9), 0, 1.0, 0.36);
  g.position.set(x, 0, z);
  g.rotation.y = -Math.PI / 2;
  kit.add(g);
  kit.block({ x, z, w: 0.7, d: 1.3 });
  kit.light({ type: "point", color: "#ff4fd8", intensity: 3, distance: 5, x: x - 0.8, y: 1.4, z });
  // Each song is one of the music moods in audio.js; the jukebox really switches the music (just for you).
  const songs = [["Lo-fi Beats to Lose LP To", "lounge"], ["ACE Anthem (Pentakill Remix)", "anthem"], ["Baron Steal (Extended)", "baron"],
    ["Queue Pop Funk", "funk"], ["Victory Screen Waltz", "waltz"]];
  let n = 0;
  kit.use({ x: x - 1.1, z, r: 1.4, label: "Change the song", onUse: () => {
    n = (n + 1) % songs.length;
    kit.music(songs[n][1], true);
    kit.toast(`🎵 Now playing: ${songs[n][0]}`);
  } });
}
