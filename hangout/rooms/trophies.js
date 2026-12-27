// The Trophy Room: the clan's best ever League games, live from the clan stats API (riot.aceclan.lol/v1, asked for
// through the games server). A golden cup and a plaque for every record round the walls, a banner for every member
// hanging round the big ACE trophy, and leaderboard screens that cycle through the clan's headline stats.
// Walk up to a plaque and press E for the full story of that game.

import { batch, BRASS, parquet, wallpaper, wainscot, chandelier, frame, bench, ropes, rug, plant, nameBoard } from "./_clubhouse.js?v=20261223r";

const PCT = new Set(["winRate", "damageShare", "killParticipation", "firstBlood", "throwRate", "comebackRate", "dragon", "timeDeadShare"]);
const TIER_COLORS = { IRON: "#6b5e57", BRONZE: "#a0623a", SILVER: "#9aa7b5", GOLD: "#e0b64a", PLATINUM: "#3fb6a8", EMERALD: "#2fbf71",
  DIAMOND: "#5b8def", MASTER: "#b45be0", GRANDMASTER: "#e5484d", CHALLENGER: "#f4d35e" };

export default {
  id: "trophies",
  name: "Trophy Room",
  build(kit) {
    const { THREE } = kit;
    const W = 22, D = 26, H = 7;
    const B = batch(kit), Bn = batch(kit, { cast: false });
    kit.sky("#0d0a08");
    // A club trophy room: walnut parquet, green paper over dark panelling, gilt frames, chandeliers
    kit.room({ w: W, d: D, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: parquet(kit, W, D, "walnut"), roughness: 0.8 }),
      wallMaterial: new THREE.MeshStandardMaterial({ map: wallpaper(kit, "#2f4536"), roughness: 0.95 }),
      ceiling: "#2a1f17", shine: 0 });   // no kit trim: the wainscot has its own skirting (two in one spot flickered)
    wainscot(kit, Bn, { W, D, h: 1.3, color: "#33200f", panel: "#3e2814", rail: "#b08a40", gaps: [{ wall: "e", at: 0, half: 1.55 }] });
    kit.light({ type: "hemi", color: "#ffe9c4", ground: "#2a1a0e", intensity: 0.5 });
    kit.light({ type: "sun", color: "#ffe2b0", intensity: 0.6, x: 3, y: 16, z: 5, target: [0, 0, 0], shadow: true, shadowSize: 15 });

    kit.door({ to: "lounge", id: "trophies.east", x: W / 2, z: 0, facing: -Math.PI / 2, color: "#a78bfa" });
    kit.spawn({ x: 7, z: 0, facing: -Math.PI / 2 });
    for (const [x, z] of [[10, 12], [10, -12], [-10, 12], [-10, -12]]) plant(kit, { x, z, scale: 4.2 });
    kit.music("trophies");
    // wooden pilasters between the bays, and a long patterned runner
    for (let i = -2; i <= 2; i++) for (const side of [-1, 1]) Bn.box({ x: i * 4.4, z: side * (D / 2 - 0.1), w: 0.3, d: 0.2, h: H - 0.25, color: "#3a2614" });
    rug(kit, { x: 0, z: 0, w: 3.4, d: D - 3, ry: 0, field: "#5a1f28", border: "#2a1014", accent: "#b08a40", inner: "#6e2632" });
    nameBoard(kit, Bn, { x: -W / 2, y: 5.6, z: 0, facing: Math.PI / 2, text: "HALL OF FAME", w: 7, h: 1.0, size: 150 });
    chandelier(kit, Bn, { x: 0, z: -6.5, ceil: H, y: 4.6, r: 0.8, n: 10 });
    chandelier(kit, Bn, { x: 0, z: 6.5, ceil: H, y: 4.6, r: 0.8, n: 10 });

    // ---- The big trophy in the middle, on a stepped plinth inside a velvet rope ----
    const cup = kit.moving(trophyMesh(kit, 2.2));     // it turns slowly: not baked
    cup.position.set(0, 1.32 + 2.2 * 0.08, 0);         // its base stands on the plinth's brass top (y 1.32)
    kit.add(cup);
    B.cyl({ x: 0, z: 0, r: 1.45, h: 0.18, sides: 8, color: "#2a1c12" });
    B.cyl({ x: 0, z: 0, y: 0.18, r: 1.2, h: 0.5, sides: 8, color: "#3a2616" });
    B.cyl({ x: 0, z: 0, y: 0.68, r: 1.0, rTop: 0.85, h: 0.6, sides: 8, color: "#2a1c12" });
    Bn.cyl({ x: 0, z: 0, y: 1.25, r: 0.9, h: 0.07, sides: 8, ...BRASS });
    kit.block({ x: 0, z: 0, w: 2.9, d: 2.9, h: 0.7 });
    const plate = kit.text({ text: "ACE CLAN", size: 96, w: 1.3, h: 0.28, color: "#e9c46a", x: 0, y: 0.98, z: 0.93, px: 640, lit: true });
    plate.mesh.rotation.x = -0.25;
    const ring = [];
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; ring.push([Math.sin(a) * 2.5, Math.cos(a) * 2.5]); }
    ropes(kit, Bn, ring, { closed: true });
    kit.block({ x: 0, z: 0, w: 4.6, d: 4.6, h: 0.9 });
    kit.light({ type: "spot", color: "#ffe2b0", intensity: 30, x: 0, y: H - 0.3, z: 0, target: [0, 1.6, 0], distance: 10, angle: 0.32, penumbra: 0.7, important: true });
    kit.onFrame((dt, t) => { cup.rotation.y = t * 0.25; });

    // ---- Records: a framed plaque on the wall and a cup in a glass case under it, round three walls ----
    const slots = [];
    for (let i = 0; i < 8; i++) slots.push({ x: -7.7 + i * 2.2, z: -D / 2 + 0.9, facing: 0 });
    for (let i = 0; i < 8; i++) slots.push({ x: 7.7 - i * 2.2, z: D / 2 - 0.9, facing: Math.PI });
    for (let i = 0; i < 6; i++) slots.push({ x: -W / 2 + 0.9, z: -7.5 + i * 3, facing: Math.PI / 2 });
    // real glass (smooth, a touch of reflection), so the map export calls it glass and not a glowing panel
    const glass = new THREE.MeshStandardMaterial({ color: "#fff4e0", transparent: true, opacity: 0.1, roughness: 0.3, metalness: 0, depthWrite: false });
    const brass = BRASS;
    const shown = slots.map((s, i) => {
      const f = { x: Math.sin(s.facing), z: Math.cos(s.facing) };
      B.box({ x: s.x, z: s.z, w: 0.8, d: 0.8, h: 0.95, ry: s.facing, color: "#2a1c12" });
      Bn.box({ x: s.x, z: s.z, y: 0.95, w: 0.86, d: 0.86, h: 0.05, ry: s.facing, ...brass });
      Bn.box({ x: s.x, z: s.z, y: 1.0, w: 0.74, d: 0.74, h: 0.82, ry: s.facing, material: glass });
      Bn.box({ x: s.x, z: s.z, y: 1.82, w: 0.8, d: 0.8, h: 0.04, ry: s.facing, ...brass });
      kit.block({ x: s.x, z: s.z, w: 0.86, d: 0.86, ry: s.facing, h: 1.86 });
      // every case holds a cup, record or not (an empty case looked broken, in Roblox and Minecraft too)
      const c = trophyMesh(kit, 0.85);
      c.position.set(s.x, 1.0 + 0.85 * 0.08, s.z);   // its base stands on the case's brass floor (y 1.0)
      c.rotation.y = s.facing;
      kit.add(c);
      const wall = { x: s.x - f.x * 0.9, z: s.z - f.z * 0.9 };
      const board = { rec: null, i };
      board.sign = frame(kit, Bn, { x: wall.x, y: 3.0, z: wall.z, facing: s.facing, w: 1.5, h: 1.18, px: 420, wood: "#5a3e1a", mat: "#2a1c12", light: true,
        draw: (ctx, w, h) => plaque(ctx, w, h, board.rec, board.names) });
      board.cup = c;
      kit.use({ x: s.x + f.x * 1.1, z: s.z + f.z * 1.1, r: 1.1, label: "Read the plaque", onUse: () => board.rec && openRecord(kit, board.rec, board.names) });
      kit.click(board.sign.mesh, () => board.rec && openRecord(kit, board.rec, board.names));
      return board;
    });
    for (const [x, z] of [[-6, -10], [6, -10], [-6, 10], [6, 10], [-8.5, 0]]) kit.light({ type: "point", color: "#ffd9a0", intensity: 4, distance: 8, x, y: 4.2, z });

    // ---- Leaderboards: two big framed screens on the east wall, either side of the door ----
    const boards = [];
    for (const z of [-6.2, 6.2]) {
      const b = { k: boards.length, data: null, status: "Loading the clan's records…" };
      b.sign = frame(kit, Bn, { x: W / 2, y: 3.0, z, facing: -Math.PI / 2, w: 3.6, h: 2.5, px: 760, lit: false, wood: "#5a3e1a", mat: "#1a120c",
        draw: (ctx, w, h) => leaderboard(ctx, w, h, b) });
      boards.push(b);
      bench(kit, B, { x: W / 2 - 3.6, z, facing: Math.PI / 2, len: 2.2, sides: 1, label: "Sit and read the leaderboard" });
    }
    let cycle = 0, next = 0;
    kit.onFrame((dt, t) => {
      if (t < next || !boards[0].data) return;
      next = t + 8;
      cycle++;
      boards.forEach(b => { b.n = cycle * 2 + b.k; b.sign.redraw(); });
    });
    // museum benches facing the long walls
    for (const z of [-7, 7]) bench(kit, B, { x: -1.5, z, facing: z < 0 ? Math.PI : 0, len: 3.2 });

    // ---- Fill it in from the clan stats API ----
    shown.forEach(b => b.sign.redraw());
    kit.clan().then(data => {
      const names = Object.fromEntries((data.members || []).map(m => [m.id, (m.name || m.id).replace(/^ACE\s+/i, "")]));
      (data.records || []).slice(0, shown.length).forEach((rec, i) => {
        shown[i].rec = rec; shown[i].names = names; shown[i].sign.redraw();
      });
      const lb = (data.leaderboard || []).filter(b => b.rows && b.rows.some(r => r.value != null));
      boards.forEach((b, i) => { b.data = lb; b.names = names; b.n = i; b.status = lb.length ? "" : "No leaderboards yet"; b.sign.redraw(); });
      banners(kit, data.members || [], W, D);
    }).catch(e => {
      void e;
      boards.forEach(b => { b.status = "The clan's records are offline right now. They'll be back when the clan stats server is on."; b.sign.redraw(); });
    });
    B.done(); Bn.done();
  },
};

// ---- Pieces ----------------------------------------------------------------------------------------------------------------
function trophyMesh(kit, size) {
  // a chunky, smooth cup in satin gold (not mirror-shiny) on a rounded dark base
  const { THREE } = kit;
  const g = new THREE.Group();
  const gold = kit.mat("#e2b23a", { flat: false, metalness: 0.45, roughness: 0.45 });
  const pts = [[0.0, 0], [0.44, 0], [0.44, 0.08], [0.24, 0.14], [0.13, 0.22], [0.11, 0.42], [0.18, 0.5], [0.44, 0.6], [0.53, 0.86], [0.55, 1.1], [0.47, 1.12], [0.44, 0.92], [0.36, 0.72], [0.0, 0.66]]
    .map(([x, y]) => new THREE.Vector2(x * size * 0.5, y * size * 0.5));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), gold);
  body.castShadow = true;
  g.add(body);
  for (const s of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.TorusGeometry(size * 0.11, size * 0.032, 10, 16, Math.PI * 1.2), gold);
    h.position.set(s * size * 0.26, size * 0.42, 0);
    h.rotation.z = s > 0 ? -Math.PI * 0.6 : Math.PI * 0.6 + Math.PI * 0.6;
    if (s < 0) h.rotation.y = Math.PI;
    g.add(h);
  }
  const bg = kit.pk.rbox(size * 0.46, size * 0.08, size * 0.46, size * 0.015);
  bg.userData.aceSrc = { type: "BoxGeometry", params: { width: size * 0.46, height: size * 0.08, depth: size * 0.46 } };
  const base = new THREE.Mesh(bg, kit.mat("#2a1d14", { flat: false, roughness: 0.7 }));
  base.position.y = -size * 0.04;
  g.add(base);
  return g;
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
    ctx.fillStyle = "#c9a45a"; ctx.font = "700 44px Rajdhani, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("LEADERBOARD", w / 2, h / 2 - 30);
    ctx.fillStyle = "#a8957a"; ctx.font = "600 24px system-ui, sans-serif";
    wrapC(ctx, b.status || "", w / 2, h / 2 + 20, w - 80, 32);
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

function banners(kit, members, W, D) {
  const { THREE } = kit;
  const list = members.filter(m => m && m.name).slice(0, 16);
  const rod = kit.mat("#b8913f", { flat: false, metalness: 0.45, roughness: 0.55 });
  list.forEach((m, i) => {
    // alternate walls: north, south, north... each hangs over a record bay, flat against the wall above the frames
    const north = i % 2 === 0, k = Math.floor(i / 2);
    const x = -7.7 + k * 2.2, z = north ? -D / 2 + 0.12 : D / 2 - 0.12, ry = north ? 0 : Math.PI;
    const c = document.createElement("canvas");
    c.width = 256; c.height = 512;
    const g = c.getContext("2d");
    const col = TIER_COLORS[m.tier] || "#7c3aed";
    g.fillStyle = "#1e1610"; g.fillRect(0, 0, 256, 512);
    g.fillStyle = col; g.fillRect(0, 0, 256, 18); g.fillRect(0, 0, 14, 512); g.fillRect(242, 0, 14, 512);
    g.beginPath(); g.moveTo(0, 430); g.lineTo(128, 512); g.lineTo(256, 430); g.lineTo(256, 512); g.lineTo(0, 512); g.fill();
    g.fillStyle = "#0b0805"; g.beginPath(); g.moveTo(14, 430); g.lineTo(128, 498); g.lineTo(242, 430); g.lineTo(242, 512); g.lineTo(14, 512); g.fill();
    g.fillStyle = col; g.font = "700 46px Rajdhani, sans-serif"; g.textAlign = "center";
    g.fillText("ACE", 128, 90);
    g.fillStyle = "#f6ead6"; g.font = `700 ${m.name.length > 14 ? 30 : 38}px Rajdhani, sans-serif`;
    g.fillText(m.name.replace(/^ACE\s+/i, ""), 128, 170);
    g.fillStyle = col; g.font = "700 32px Rajdhani, sans-serif";
    g.fillText(m.rank || "Unranked", 128, 240);
    g.fillStyle = "#c9b79c"; g.font = "600 24px system-ui, sans-serif";
    if (m.main) g.fillText(`Main: ${m.main}`, 128, 300);
    if (m.level) g.fillText(`Level ${m.level}`, 128, 340);
    if (m.valorant) g.fillText(`VAL: ${m.valorant}`, 128, 380);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.0), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    b.position.set(x, 4.85, z + (north ? 0.04 : -0.04));
    b.rotation.y = ry;
    kit.add(b);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.2, 12), rod);
    r.rotation.z = Math.PI / 2;
    r.position.set(x, 5.88, z + (north ? 0.06 : -0.06));
    kit.add(r);
    for (const s of [-1, 1]) {
      const k2 = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), rod);
      k2.position.set(x + s * 0.62, 5.88, z + (north ? 0.06 : -0.06));
      kit.add(k2);
    }
  });
}

function wrapC(ctx, text, x, y, max, lh) {
  let line = "";
  for (const word of String(text).split(" ")) {
    const t = line ? line + " " + word : word;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y); y += lh; line = word; } else line = t;
  }
  if (line) ctx.fillText(line, x, y);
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
