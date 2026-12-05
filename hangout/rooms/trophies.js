// The Trophy Room: the clan's best ever League games, live from the clan stats API (riot.aceclan.lol/v1, asked for
// through the games server). A golden cup and a plaque for every record round the walls, a banner for every member
// hanging round the big ACE trophy, and leaderboard screens that cycle through the clan's headline stats.
// Walk up to a plaque and press E for the full story of that game.

const PCT = new Set(["winRate", "damageShare", "killParticipation", "firstBlood", "throwRate", "comebackRate", "dragon", "timeDeadShare"]);
const TIER_COLORS = { IRON: "#6b5e57", BRONZE: "#a0623a", SILVER: "#9aa7b5", GOLD: "#e0b64a", PLATINUM: "#3fb6a8", EMERALD: "#2fbf71",
  DIAMOND: "#5b8def", MASTER: "#b45be0", GRANDMASTER: "#e5484d", CHALLENGER: "#f4d35e" };

export default {
  id: "trophies",
  name: "Trophy Room",
  build(kit) {
    const { THREE } = kit;
    const W = 22, D = 26, H = 7;
    kit.sky("#0d0a08");
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: marble(THREE), roughness: 0.25, metalness: 0.1 }),
      wall: "#2a1f17", ceiling: "#140f0b", trim: "#c89b3c" });
    kit.light({ type: "hemi", color: "#ffe9c4", ground: "#2a1a0e", intensity: 0.8 });
    kit.light({ type: "sun", color: "#ffe2b0", intensity: 0.9, x: 3, y: 16, z: 5, target: [0, 0, 0], shadow: true, shadowSize: 15 });
    kit.light({ type: "point", color: "#ffd27a", intensity: 14, distance: 12, x: 0, y: 5, z: 0, important: true });

    kit.door({ to: "lounge", id: "trophies.east", x: W / 2, z: 0, facing: -Math.PI / 2, color: "#a78bfa" });
    kit.spawn({ x: 7, z: 0, facing: -Math.PI / 2 });
    // potted palms in the corners
    for (const [x, z] of [[10, 12], [10, -12], [-10, 12], [-10, -12]]) kit.prop("pottedPlant", { x, z, ry: x - z, scale: 4.4, colors: { wood: "#c89b3c", woodDark: "#7a5a1e", plant: "#2f9e44" }, block: { w: 0.8, d: 0.8, h: 2.6 } });
    kit.music("trophies");
    // gold pilasters and a carpet runner
    for (let i = -2; i <= 2; i++) for (const side of [-1, 1]) kit.box({ x: i * 4.4, z: side * (D / 2 - 0.08), w: 0.36, d: 0.16, h: H, color: "#8a6a2c", matOpts: { metalness: 0.6, roughness: 0.35 } });
    kit.rug({ x: 0, z: 0, w: W - 4, d: 3.2, color: "#7a1f2b" });
    kit.rug({ x: 0, z: 0, w: W - 4.3, d: 2.9, y: 0.008, color: "#9b2335" });
    kit.neon({ text: "HALL OF FAME", color: "#ffd43b", x: -W / 2 + 0.25, y: 5.4, z: 0, ry: Math.PI / 2, w: 8, h: 1.2, size: 150, intensity: 8, distance: 12 });

    // ---- The big trophy in the middle ----
    const cup = trophyMesh(THREE, 2.2);
    cup.position.set(0, 1.2, 0);
    kit.add(cup);
    kit.cyl({ x: 0, z: 0, r: 1.3, h: 0.6, sides: 8, color: "#1d1611", solid: true });
    kit.cyl({ x: 0, z: 0, y: 0.6, r: 1.05, rTop: 0.9, h: 0.6, sides: 8, color: "#2b2018" });
    const plate = kit.text({ text: "ACE CLAN", size: 96, w: 1.6, h: 0.32, color: "#ffd43b", glow: "#c89b3c", x: 0, y: 0.92, z: 1.02, px: 640 });
    plate.mesh.rotation.x = -0.25;
    const sparkle = new THREE.PointLight("#ffe08a", 6, 6, 1.6);
    sparkle.position.set(0, 3.6, 1.6);
    kit.add(sparkle);
    kit.onFrame((dt, t) => { cup.rotation.y = t * 0.35; });

    // ---- Records: a cup and a plaque each, round three walls ----
    const slots = [];
    for (let i = 0; i < 8; i++) slots.push({ x: -7.7 + i * 2.2, z: -D / 2 + 0.9, facing: 0 });
    for (let i = 0; i < 8; i++) slots.push({ x: 7.7 - i * 2.2, z: D / 2 - 0.9, facing: Math.PI });
    for (let i = 0; i < 6; i++) slots.push({ x: -W / 2 + 0.9, z: -7.5 + i * 3, facing: Math.PI / 2 });
    const shown = slots.map(s => {
      const f = { x: Math.sin(s.facing), z: Math.cos(s.facing) };
      kit.box({ x: s.x, z: s.z, w: 0.8, d: 0.8, h: 1.0, ry: s.facing, color: "#1d1611", solid: true });
      kit.box({ x: s.x, z: s.z, y: 1.0, w: 0.86, d: 0.86, h: 0.05, ry: s.facing, color: "#c89b3c", matOpts: { metalness: 0.8, roughness: 0.25 } });
      const c = trophyMesh(THREE, 0.62);
      c.position.set(s.x, 1.05, s.z);
      c.rotation.y = s.facing;
      c.visible = false;
      kit.add(c);
      const back = { x: s.x - f.x * 0.75, z: s.z - f.z * 0.75 };
      kit.box({ x: back.x, z: back.z, y: 1.6, w: 1.7, d: 0.08, h: 1.4, ry: s.facing, color: "#4a3420" });
      const board = { rec: null, i: slots.indexOf(s) };
      board.sign = kit.canvas({ w: 1.6, h: 1.25, px: 420, x: back.x + f.x * 0.05, y: 2.3, z: back.z + f.z * 0.05, ry: s.facing,
        draw: (ctx, w, h) => plaque(ctx, w, h, board.rec, board.names) });
      board.cup = c;
      kit.use({ x: s.x + f.x * 1.1, z: s.z + f.z * 1.1, r: 1.1, label: "Read the plaque", onUse: () => board.rec && openRecord(kit, board.rec, board.names) });
      return board;
    }).filter(Boolean);
    for (const [x, z] of [[-5, -10], [5, -10], [-5, 10], [5, 10], [-8.5, 0]]) kit.light({ type: "point", color: "#ffd9a0", intensity: 6, distance: 9, x, y: 4.5, z });

    // ---- Leaderboard screens and member banners ----
    const boards = [];
    for (const [x, z, ry] of [[-4.5, -4.5, Math.PI / 4], [4.5, -4.5, -Math.PI / 4], [-4.5, 4.5, Math.PI * 0.75], [4.5, 4.5, -Math.PI * 0.75]]) {
      kit.box({ x, z, w: 0.2, d: 0.2, h: 1.2, color: "#1d1611" });
      kit.box({ x, z, y: 1.1, w: 2.5, d: 0.16, h: 1.8, ry, color: "#120d09" });
      const f = { x: Math.sin(ry), z: Math.cos(ry) };
      const b = { k: boards.length, data: null };
      b.sign = kit.canvas({ w: 2.3, h: 1.6, px: 560, x: x + f.x * 0.09, y: 2.0, z: z + f.z * 0.09, ry, draw: (ctx, w, h) => leaderboard(ctx, w, h, b) });
      kit.block({ x, z, w: 1.6, d: 1.6 });
      boards.push(b);
    }
    let cycle = 0, next = 0;
    kit.onFrame((dt, t) => {
      if (t < next || !boards[0].data) return;
      next = t + 7;
      cycle++;
      boards.forEach(b => { b.n = cycle; b.sign.redraw(); });
    });
    const bannerRing = new THREE.Group();
    bannerRing.position.y = 0;
    kit.add(bannerRing);

    // ---- Fill it in from the clan stats API ----
    shown.forEach(b => b.sign.redraw());
    const loading = kit.text({ text: "Loading the clan's records…", size: 44, w: 5, h: 0.8, color: "#ffe8c4", bg: "rgba(20,14,8,.85)", x: 0, y: 4.5, z: -3, px: 900 });
    const loadBack = kit.box({ x: 0, z: -3.03, y: 4.08, w: 5.04, h: 0.84, d: 0.04, color: "#140e08", shadow: false });     // its back, from the far side
    const rods = [-2.2, 2.2].map(x => kit.cyl({ x, z: -3.03, y: 4.9, r: 0.015, h: H - 4.9, sides: 6, color: "#3a2c18", shadow: false }));
    kit.clan().then(data => {
      loading.mesh.visible = false; loadBack.visible = false; rods.forEach(r => { r.visible = false; });
      const names = Object.fromEntries((data.members || []).map(m => [m.id, (m.name || m.id).replace(/^ACE\s+/i, "")]));
      (data.records || []).slice(0, shown.length).forEach((rec, i) => {
        shown[i].rec = rec; shown[i].names = names; shown[i].cup.visible = true; shown[i].sign.redraw();
      });
      const lb = (data.leaderboard || []).filter(b => b.rows && b.rows.some(r => r.value != null));
      boards.forEach((b, i) => { b.data = lb; b.names = names; b.n = i; b.sign.redraw(); });
      banners(kit, bannerRing, data.members || []);
    }).catch(e => {
      void e;
      loading.set("The clan's records are offline right now\nThey'll be back when the clan stats server is on");
    });
  },
};

// ---- Pieces ----------------------------------------------------------------------------------------------------------------
function trophyMesh(THREE, size) {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: "#e8b931", metalness: 0.9, roughness: 0.22, flatShading: true });
  const pts = [[0.0, 0], [0.42, 0], [0.42, 0.06], [0.22, 0.12], [0.1, 0.2], [0.08, 0.42], [0.14, 0.5], [0.42, 0.62], [0.5, 0.9], [0.52, 1.1], [0.47, 1.1], [0.44, 0.92], [0.36, 0.7], [0.0, 0.64]]
    .map(([x, y]) => new THREE.Vector2(x * size * 0.5, y * size * 0.5));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 10), gold);
  body.castShadow = true;
  g.add(body);
  for (const s of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.TorusGeometry(size * 0.11, size * 0.022, 6, 10, Math.PI * 1.2), gold);
    h.position.set(s * size * 0.26, size * 0.42, 0);
    h.rotation.z = s > 0 ? -Math.PI * 0.6 : Math.PI * 0.6 + Math.PI * 0.6;
    if (s < 0) h.rotation.y = Math.PI;
    g.add(h);
  }
  const base = new THREE.Mesh(new THREE.BoxGeometry(size * 0.46, size * 0.08, size * 0.46), new THREE.MeshStandardMaterial({ color: "#1d1611", roughness: 0.5 }));
  base.position.y = -size * 0.04;
  g.add(base);
  return g;
}

function marble(THREE) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d");
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    g.fillStyle = (i + j) % 2 ? "#e8e1d6" : "#2a221c";
    g.fillRect(i * 128, j * 128, 128, 128);
  }
  g.globalAlpha = 0.18;
  g.strokeStyle = "#8a7a66";
  for (let k = 0; k < 40; k++) {
    g.lineWidth = 1 + (k % 3);
    g.beginPath();
    let x = (k * 131) % 512, y = (k * 71) % 512;
    g.moveTo(x, y);
    for (let s = 0; s < 6; s++) { x += 30 + ((k * s) % 40); y += ((k + s) % 2 ? 20 : -20); g.lineTo(x, y); }
    g.stroke();
  }
  g.globalAlpha = 1;
  g.strokeStyle = "#c89b3c"; g.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4.4, 5.2);
  t.anisotropy = 8;
  return t;
}

export function fmt(key, v) {
  if (v == null) return "–";
  if (key === "longest" || key === "shortestWin" || key === "timeDead") return `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}`;
  if (PCT.has(key)) return `${Math.round(v <= 1 ? v * 100 : v)}%`;
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(v < 10 ? 2 : 1);
  return String(v);
}

function plaque(ctx, w, h, rec, names) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#3a2a1a"); g.addColorStop(1, "#22180f");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 8; ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.textAlign = "center";
  if (!rec) {
    ctx.fillStyle = "rgba(255,232,196,.4)"; ctx.font = "700 30px Rajdhani, sans-serif";
    ctx.fillText("Record pending", w / 2, h / 2);
    return;
  }
  ctx.fillStyle = "#ffd43b"; ctx.font = `700 ${rec.label.length > 24 ? 26 : 32}px Rajdhani, sans-serif`;
  ctx.fillText(rec.label.toUpperCase(), w / 2, 56);
  ctx.fillStyle = "#fff"; ctx.font = "700 70px Rajdhani, sans-serif";
  ctx.fillText(fmt(rec.key, rec.value), w / 2, 140);
  ctx.fillStyle = "#ffe8c4"; ctx.font = "700 40px Rajdhani, sans-serif";
  ctx.fillText((names && names[rec.member]) || rec.member || "", w / 2, 200);
  ctx.fillStyle = "#c9b79c"; ctx.font = "600 24px system-ui, sans-serif";
  ctx.fillText([rec.champ, rec.line].filter(Boolean).join("  ·  "), w / 2, 246);
  const d = rec.at ? new Date(rec.at * (rec.at < 2e10 ? 1000 : 1)) : null;
  ctx.fillText([d ? d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "", rec.win === false ? "Loss" : rec.win ? "Win" : ""].filter(Boolean).join("  ·  "), w / 2, 284);
}

function leaderboard(ctx, w, h, b) {
  ctx.fillStyle = "#0e0a07"; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
  if (!b.data || !b.data.length) {
    ctx.fillStyle = "#8a7a66"; ctx.font = "700 34px Rajdhani, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("LEADERBOARD", w / 2, h / 2);
    return;
  }
  const board = b.data[(b.n || 0) % b.data.length];
  const rows = board.rows.filter(r => r.value != null && (r.games || 0) >= 5).sort((a, c) => (board.high ? c.value - a.value : a.value - c.value)).slice(0, 5);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 40px Rajdhani, sans-serif";
  ctx.fillText(board.label.toUpperCase(), 30, 62);
  ctx.fillStyle = "#8a7a66"; ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText(board.high ? "Highest first" : "Lowest first", 30, 92);
  const medal = ["#ffd43b", "#ced4da", "#d08c4f"];
  rows.forEach((r, i) => {
    const y = 140 + i * 50;
    ctx.fillStyle = medal[i] || "#5c4d3d";
    ctx.beginPath(); ctx.arc(48, y - 12, 17, 0, 7); ctx.fill();
    ctx.fillStyle = "#120d09"; ctx.font = "700 22px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText(String(i + 1), 48, y - 4);
    ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "700 32px Rajdhani, sans-serif";
    ctx.fillText((b.names && b.names[r.member]) || r.member, 80, y);
    ctx.textAlign = "right"; ctx.fillStyle = "#ffe8c4";
    ctx.fillText(fmt(board.key, r.value), w - 30, y);
  });
  if (!rows.length) { ctx.fillStyle = "#8a7a66"; ctx.font = "600 24px system-ui"; ctx.textAlign = "left"; ctx.fillText("Not enough games yet", 30, 150); }
}

function banners(kit, group, members) {
  const { THREE } = kit;
  const list = members.filter(m => m && m.name).slice(0, 16);
  const R = 5.2;
  list.forEach((m, i) => {
    const a = (i / list.length) * Math.PI * 2;
    const c = document.createElement("canvas");
    c.width = 256; c.height = 512;
    const g = c.getContext("2d");
    const col = TIER_COLORS[m.tier] || "#7c3aed";
    g.fillStyle = "#16110c"; g.fillRect(0, 0, 256, 512);
    g.fillStyle = col; g.fillRect(0, 0, 256, 18); g.fillRect(0, 0, 14, 512); g.fillRect(242, 0, 14, 512);
    g.beginPath(); g.moveTo(0, 430); g.lineTo(128, 512); g.lineTo(256, 430); g.lineTo(256, 512); g.lineTo(0, 512); g.fill();
    g.fillStyle = "#0b0805"; g.beginPath(); g.moveTo(14, 430); g.lineTo(128, 498); g.lineTo(242, 430); g.lineTo(242, 512); g.lineTo(14, 512); g.fill();
    g.fillStyle = col; g.font = "700 46px Rajdhani, sans-serif"; g.textAlign = "center";
    g.fillText("ACE", 128, 90);
    g.fillStyle = "#fff"; g.font = `700 ${m.name.length > 14 ? 30 : 38}px Rajdhani, sans-serif`;
    g.fillText(m.name.replace(/^ACE\s+/i, ""), 128, 170);
    g.fillStyle = col; g.font = "700 32px Rajdhani, sans-serif";
    g.fillText(m.rank || "Unranked", 128, 240);
    g.fillStyle = "#c9b79c"; g.font = "600 24px system-ui, sans-serif";
    if (m.main) g.fillText(`Main: ${m.main}`, 128, 300);
    if (m.level) g.fillText(`Level ${m.level}`, 128, 340);
    if (m.valorant) g.fillText(`VAL: ${m.valorant}`, 128, 380);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.2), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
    b.position.set(Math.sin(a) * R, 4.6, Math.cos(a) * R);
    b.rotation.y = a;
    group.add(b);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.3, 6), kit.mat("#c89b3c", { metalness: 0.8, roughness: 0.3 }));
    rod.rotation.z = Math.PI / 2; rod.rotation.y = a;
    rod.position.set(Math.sin(a) * R, 5.72, Math.cos(a) * R);
    group.add(rod);
  });
}

function openRecord(kit, rec, names) {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const d = rec.at ? new Date(rec.at * (rec.at < 2e10 ? 1000 : 1)) : null;
  kit.panel({ title: rec.label, html: `
    <div style="text-align:center;padding:6px 0 4px">
      <div style="font:700 64px/1 Rajdhani,sans-serif;color:#ffd43b">${esc(fmt(rec.key, rec.value))}</div>
      <div style="font:700 28px/1.3 Rajdhani,sans-serif;margin-top:8px">${esc((names && names[rec.member]) || rec.member)}</div>
      <p class="muted" style="margin:10px 0 0">${esc([rec.champ, rec.line && `KDA ${rec.line}`, rec.queue].filter(Boolean).join(" · "))}</p>
      <p class="muted" style="margin:4px 0 0">${esc([d && d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "long", year: "numeric" }), rec.win === false ? "Lost" : rec.win ? "Won" : ""].filter(Boolean).join(" · "))}</p>
      <p style="margin:16px 0 0"><a class="btn" href="https://aceclan.lol/stats" target="_blank" rel="noopener">All the clan's stats</a></p>
    </div>` });
}
