// The Trophy Room: the clan's best ever League games, live from the clan stats API (riot.aceclan.lol/v1, asked for
// through the games server). A golden cup and a plaque for every record round the walls, a banner for every member
// hanging round the big ACE trophy, and leaderboard screens that cycle through the clan's headline stats.
// Walk up to a plaque and press E for the full story of that game.
//
// Dec 29 deep pass:
//  - Records that changed since your last visit get a small "NEW" ribbon on their plaque and a note when you walk in
//    (remembered in this browser, see seenRecords()).
//  - Click a leaderboard (or walk up to it) for every leaderboard at once; click a member's banner for their own
//    trophy card; press E at the big cup for the trophy table (who holds the most records).
//  - A multikills board and a clan milestones board (totals and the next round number) above the leaderboards.
//  - Plaque text shrinks to fit, "shame" records (most deaths, biggest throw, longest dead) get a pewter cup, and the
//    record window links straight to that game on aceclan.lol/stats.

import { batch, BRASS, parquet, wallpaper, wainscot, chandelier, frame, bench, ropes, rug, plant, nameBoard } from "./_clubhouse.js?v=20261223r";

const PCT = new Set(["winRate", "damageShare", "killParticipation", "firstBlood", "throwRate", "comebackRate", "dragon", "timeDeadShare"]);
// Records nobody wants to hold: their case gets a dull pewter cup instead of a gold one
const SHAME = new Set(["deaths", "throw", "timeDead"]);
const SEEN_KEY = "ace.trophies.seen";          // localStorage: the records as they were on your last visit
const STATS_URL = "https://aceclan.lol/stats/";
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
    // A second brass plate on the plinth's east face (the side you see coming in from the Lounge): who holds the most
    // records right now. Redrawn when the clan's data arrives.
    const top = { name: "", n: 0 };
    const leader = kit.canvas({ w: 1.3, h: 0.28, px: 640, x: 0.93, y: 0.98, z: 0, ry: Math.PI / 2, lit: true,
      draw: (ctx, w, h) => leaderPlate(ctx, w, h, top) });
    leader.mesh.rotation.order = "YXZ";            // turn to face east first, then lean back like the ACE CLAN plate
    leader.mesh.rotation.x = -0.25;
    // the trophy table: press E at the rope, or click the cup / either plate
    let clanData = null;
    const table = () => clanData && trophyTable(kit, clanData);
    kit.use({ x: 3.1, z: 0, r: 1.3, label: "See the trophy table", onUse: table });
    kit.click(plate.mesh, table);
    kit.click(leader.mesh, table);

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
      const c = trophyMesh(kit, 0.85, true);        // its own gold, turned pewter if a "shame" record lands here
      c.position.set(s.x, 1.0 + 0.85 * 0.08, s.z);   // its base stands on the case's brass floor (y 1.0)
      c.rotation.y = s.facing;
      kit.add(c);
      const wall = { x: s.x - f.x * 0.9, z: s.z - f.z * 0.9 };
      const board = { rec: null, i, state: "loading" };
      board.sign = frame(kit, Bn, { x: wall.x, y: 3.0, z: wall.z, facing: s.facing, w: 1.5, h: 1.18, px: 420, wood: "#5a3e1a", mat: "#2a1c12", light: true,
        draw: (ctx, w, h) => plaque(ctx, w, h, board) });
      board.cup = c;
      const read = () => board.rec && clanData && openRecord(kit, board.rec, clanData);
      kit.use({ x: s.x + f.x * 1.1, z: s.z + f.z * 1.1, r: 1.1, label: "Read the plaque", onUse: read });
      kit.click(board.sign.mesh, read);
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
      // every leaderboard at once, opened on the one this screen is showing
      const all = () => b.data && b.data.length && clanData && allBoards(kit, clanData, (b.n || 0) % b.data.length);
      kit.click(b.sign.mesh, all);
      kit.use({ x: W / 2 - 1.4, z, r: 1.3, label: "See every leaderboard", onUse: all });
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

    // ---- Two smaller boards above the leaderboards: the clan's multikills, and its milestones ----
    const extra = { data: null, state: "loading" };
    const multi = frame(kit, Bn, { x: W / 2, y: 5.3, z: -6.2, facing: -Math.PI / 2, w: 3.6, h: 1.25, px: 760, lit: false, wood: "#5a3e1a", mat: "#1a120c",
      draw: (ctx, w, h) => multikillBoard(ctx, w, h, extra) });
    const miles = frame(kit, Bn, { x: W / 2, y: 5.3, z: 6.2, facing: -Math.PI / 2, w: 3.6, h: 1.25, px: 760, lit: false, wood: "#5a3e1a", mat: "#1a120c",
      draw: (ctx, w, h) => milestoneBoard(ctx, w, h, extra) });

    // ---- Fill it in from the clan stats API ----
    shown.forEach(b => b.sign.redraw());
    // Loaded once per build. If the stats server was off, walking back in tries again (the room stays built, so
    // without this it said "offline" until the page was reloaded).
    let loading = false;
    const load = () => { if (loading || clanData) return; loading = true; kit.clan().then(data => {
      clanData = prepare(data);
      const names = clanData.names;
      // what changed since this browser last saw the room (first visit: nothing is "new", it's all new)
      const fresh = seenRecords(clanData.records);
      (clanData.records || []).slice(0, shown.length).forEach((rec, i) => {
        const sb = shown[i];
        sb.rec = rec; sb.names = names; sb.state = "ok"; sb.fresh = fresh.get(rec.key) || null;
        if (SHAME.has(rec.key)) {                    // a dull pewter cup for the records nobody wants
          const m = sb.cup.userData.cupMat;
          m.color.set("#8f8a80"); m.metalness = 0.3; m.roughness = 0.6;
        }
        sb.sign.redraw();
      });
      shown.forEach(sb => { if (!sb.rec) { sb.state = "empty"; sb.sign.redraw(); } });
      if (fresh.size) {
        const list = [...fresh.keys()].map(k => clanData.records.find(r => r.key === k)).filter(Boolean);
        const first = list.slice(0, 2).map(r => `${r.label} (${names[r.member] || r.member})`).join(", ");
        kit.toast(`${list.length === 1 ? "A record changed" : `${list.length} records changed`} since you were last here: ${first}${list.length > 2 ? ` and ${list.length - 2} more` : ""}. Look for the NEW ribbons.`, 7000);
      }
      const lb = clanData.leaderboard;
      boards.forEach((b, i) => { b.data = lb; b.names = names; b.n = i; b.status = lb.length ? "" : "No leaderboards yet"; b.sign.redraw(); });
      extra.data = clanData; extra.state = "ok"; multi.redraw(); miles.redraw();
      const king = clanData.table[0];
      if (king && king.records) { top.name = king.name; top.n = king.records; leader.redraw(); }
      banners(kit, clanData, W, D);
    }).catch(e => {
      void e;
      boards.forEach(b => { b.status = "The clan's records are offline right now. They'll be back when the clan stats server is on."; b.sign.redraw(); });
      shown.forEach(sb => { sb.state = "offline"; sb.sign.redraw(); });
      extra.state = "offline"; multi.redraw(); miles.redraw();
    }).finally(() => { loading = false; }); };
    load();
    kit.onEnter(load);
    B.done(); Bn.done();
  },
};

// ---- Pieces ----------------------------------------------------------------------------------------------------------------
function trophyMesh(kit, size, own = false) {
  // a chunky, smooth cup in satin gold (not mirror-shiny) on a rounded dark base. own = a material of its own (not the
  // shared gold), so the cup can turn pewter later; the bake patches materials in place, so a colour change keeps it
  const { THREE } = kit;
  const g = new THREE.Group();
  let gold = kit.mat("#e2b23a", { flat: false, metalness: 0.45, roughness: 0.45 });
  if (own) gold = gold.clone();
  g.userData.cupMat = gold;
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


// ---- Numbers and text ----------------------------------------------------------------------------------------------------------
/** A record or leaderboard value as people read it: game times as m:ss, rates as %, lane gold signed. */
export function fmt(key, v) {
  if (v == null) return "–";
  if (key === "longest" || key === "shortestWin" || key === "timeDead") return `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, "0")}`;
  if (PCT.has(key)) return `${Math.round(v <= 1 ? v * 100 : v)}%`;
  if (key === "laneGold15") return `${v > 0 ? "+" : ""}${Math.round(v).toLocaleString()}`;
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(v < 10 ? 2 : 1);
  return String(v);
}

/** fillText that shrinks the font until the text fits in max px (long labels like "Most healing and shielding..."
 *  used to run off the plaque). font is a template with {s} for the size. */
function fitText(ctx, text, x, y, max, font, size, min = 14) {
  text = String(text ?? "");
  let s = size;
  ctx.font = font.replace("{s}", s);
  while (s > min && ctx.measureText(text).width > max) { s -= 2; ctx.font = font.replace("{s}", s); }
  ctx.fillText(text, x, y, max);              // the max width is a last resort squeeze below the smallest size
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const when = at => at ? new Date(at * (at < 2e10 ? 1000 : 1)) : null;   // the API sends seconds; older copies sent ms

// ---- The clan's data, worked out once -------------------------------------------------------------------------------------------
/** Adds what the room's panels and boards share: short names, the leaderboards that have numbers, every member's
 *  records and top-3 places, and the trophy table (most records first). */
function prepare(data) {
  const members = (data.members || []).filter(m => m && m.id);
  const names = Object.fromEntries(members.map(m => [m.id, (m.name || m.id).replace(/^ACE\s+/i, "")]));
  const records = (data.records || []).filter(r => r && r.key);
  const leaderboard = (data.leaderboard || []).filter(b => b.rows && b.rows.some(r => r.value != null));
  const ranked = leaderboard.map(b => ({ ...b, sorted: rankRows(b) }));
  const people = members.map(m => {
    const held = records.filter(r => r.member === m.id);
    const places = [];
    for (const b of ranked) {
      const i = b.sorted.findIndex(r => r.member === m.id);
      if (i >= 0 && i < 3) places.push({ board: b, place: i + 1, value: b.sorted[i].value });
    }
    return { id: m.id, name: names[m.id], m, held, places, records: held.length, firsts: places.filter(p => p.place === 1).length,
      played: (data.played || {})[m.id] || null };
  });
  const table = [...people].sort((a, b) => b.records - a.records || b.firsts - a.firsts || a.name.localeCompare(b.name));
  return { ...data, members, names, records, leaderboard, ranked, people, table };
}

/** A leaderboard's rows best first, only people with 5+ games (one lucky game shouldn't top a rate). */
function rankRows(board) {
  return board.rows.filter(r => r.value != null && (r.games || 0) >= 5)
    .sort((a, c) => (board.high ? c.value - a.value : a.value - c.value));
}

/** Which records changed since this browser last saw the room: Map key -> { value, member } as it was before. Saves
 *  the new state straight away, so a ribbon shows for this visit only. First visit: an empty map (nothing to compare). */
function seenRecords(records) {
  const fresh = new Map();
  let before = null;
  try { before = JSON.parse(localStorage.getItem(SEEN_KEY) || "null"); } catch { before = null; }
  const now = {};
  for (const r of records) {
    now[r.key] = { value: r.value, member: r.member };
    const was = before && before[r.key];
    if (before && (!was || was.value !== r.value || was.member !== r.member)) fresh.set(r.key, was || {});
  }
  try { localStorage.setItem(SEEN_KEY, JSON.stringify(now)); } catch { /* private mode: no memory, no ribbons */ }
  return fresh;
}

// ---- Canvases ---------------------------------------------------------------------------------------------------------------
function plaque(ctx, w, h, board) {
  const rec = board.rec, names = board.names;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#3a2a1a"); g.addColorStop(1, "#22180f");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 8; ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.textAlign = "center";
  if (!rec) {
    ctx.fillStyle = "rgba(255,232,196,.4)"; ctx.font = "700 30px Rajdhani, sans-serif";
    ctx.fillText(board.state === "offline" ? "Records offline" : board.state === "empty" ? "No record yet" : "Loading…", w / 2, h / 2);
    return;
  }
  const shame = SHAME.has(rec.key);
  ctx.fillStyle = shame ? "#c9c2b4" : "#ffd43b";
  fitText(ctx, rec.label.toUpperCase(), w / 2, 56, w - 60, "700 {s}px Rajdhani, sans-serif", 32, 18);
  ctx.fillStyle = "#fff";
  fitText(ctx, fmt(rec.key, rec.value), w / 2, 140, w - 60, "700 {s}px Rajdhani, sans-serif", 70, 40);
  ctx.fillStyle = "#ffe8c4";
  fitText(ctx, (names && names[rec.member]) || rec.member || "", w / 2, 200, w - 60, "700 {s}px Rajdhani, sans-serif", 40, 24);
  ctx.fillStyle = "#c9b79c";
  fitText(ctx, [rec.champ, rec.line].filter(Boolean).join("  ·  "), w / 2, 246, w - 60, "600 {s}px system-ui, sans-serif", 24, 16);
  const d = when(rec.at);
  fitText(ctx, [d ? d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "", rec.win === false ? "Loss" : rec.win ? "Win" : ""].filter(Boolean).join("  ·  "),
    w / 2, 284, w - 60, "600 {s}px system-ui, sans-serif", 24, 16);
  if (board.fresh) {
    // a small purple corner ribbon (static: nothing in the room blinks)
    ctx.save();
    ctx.translate(w - 8, 8); ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#6f5fd6"; ctx.fillRect(-70, 22, 140, 30);
    ctx.fillStyle = "#f3efff"; ctx.font = "700 22px Rajdhani, sans-serif"; ctx.textAlign = "center";
    ctx.fillText("NEW", 0, 45);
    ctx.restore();
  }
}

/** The brass plate on the plinth's east face: who holds the most records. */
function leaderPlate(ctx, w, h, top) {
  ctx.fillStyle = "#3a2616"; ctx.fillRect(0, 0, w, h);
  ctx.textAlign = "center"; ctx.fillStyle = "#e9c46a";
  if (!top.name) { ctx.font = "700 64px Rajdhani, sans-serif"; ctx.fillText("HALL OF FAME", w / 2, h / 2 + 22); return; }
  ctx.font = "700 30px Rajdhani, sans-serif"; ctx.fillStyle = "#c9a45a";
  ctx.fillText(`MOST RECORDS · ${top.n}`, w / 2, 40);
  ctx.fillStyle = "#e9c46a";
  fitText(ctx, top.name.toUpperCase(), w / 2, 112, w - 40, "700 {s}px Rajdhani, sans-serif", 70, 30);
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
  const k = (b.n || 0) % b.data.length, board = b.data[k];
  const rows = rankRows(board).slice(0, 8);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffd43b";
  fitText(ctx, board.label.toUpperCase(), 30, 60, w - 150, "700 {s}px Rajdhani, sans-serif", 40, 24);
  ctx.textAlign = "right"; ctx.fillStyle = "#8a7a66"; ctx.font = "600 20px system-ui, sans-serif";
  ctx.fillText(`${k + 1} of ${b.data.length}`, w - 30, 58);
  ctx.textAlign = "left";
  ctx.fillText(board.high ? "Highest first" : "Lowest first", 30, 90);
  // a faint bar behind each row, as long as its share of the range, so the gaps read at a glance
  const vals = rows.map(r => r.value), lo = Math.min(...vals), hi = Math.max(...vals);
  const medal = ["#ffd43b", "#ced4da", "#d08c4f"];
  rows.forEach((r, i) => {
    const y = 136 + i * 46;
    const share = hi === lo ? 1 : board.high ? (r.value - lo) / (hi - lo) : (hi - r.value) / (hi - lo);
    ctx.fillStyle = "rgba(200,155,60,.13)";
    ctx.fillRect(72, y - 30, (w - 102) * (0.15 + 0.85 * share), 38);
    ctx.fillStyle = medal[i] || "#5c4d3d";
    ctx.beginPath(); ctx.arc(48, y - 11, 16, 0, 7); ctx.fill();
    ctx.fillStyle = "#120d09"; ctx.font = "700 22px Rajdhani, sans-serif"; ctx.textAlign = "center"; ctx.fillText(String(i + 1), 48, y - 3);
    ctx.textAlign = "left"; ctx.fillStyle = "#fff"; ctx.font = "700 30px Rajdhani, sans-serif";
    ctx.fillText((b.names && b.names[r.member]) || r.member, 84, y);
    ctx.textAlign = "right"; ctx.fillStyle = "#ffe8c4";
    ctx.fillText(fmt(board.key, r.value), w - 40, y);
  });
  if (!rows.length) { ctx.fillStyle = "#8a7a66"; ctx.font = "600 24px system-ui"; ctx.textAlign = "left"; ctx.fillText("Not enough games yet (5 needed)", 30, 150); }
  ctx.textAlign = "center"; ctx.fillStyle = "#6f6152"; ctx.font = "600 18px system-ui, sans-serif";
  ctx.fillText("Click the board for every leaderboard", w / 2, h - 16);
}

function boardFrame(ctx, w, h, title) {
  ctx.fillStyle = "#0e0a07"; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 4; ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.textAlign = "left"; ctx.fillStyle = "#ffd43b"; ctx.font = "700 30px Rajdhani, sans-serif";
  ctx.fillText(title, 26, 44);
}

/** Clan multikill totals: four tiles (double, triple, quadra, penta). */
function multikillBoard(ctx, w, h, x) {
  boardFrame(ctx, w, h, "MULTIKILLS, ALL OF US");
  const mk = (x.data && x.data.multikills) || {};
  if (x.state !== "ok" || !Object.keys(mk).length) {
    ctx.fillStyle = "#8a7a66"; ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText(x.state === "loading" ? "Loading…" : x.state === "offline" ? "Offline right now" : "None counted yet", 26, 120);
    return;
  }
  const tiles = [["Double", mk.double], ["Triple", mk.triple], ["Quadra", mk.quadra], ["Penta", mk.penta]];
  const tw = (w - 52 - 3 * 14) / 4;
  tiles.forEach(([label, v], i) => {
    const tx = 26 + i * (tw + 14);
    ctx.fillStyle = i === 3 ? "rgba(200,155,60,.2)" : "rgba(255,232,196,.06)";
    ctx.fillRect(tx, 66, tw, h - 92);
    ctx.textAlign = "center"; ctx.fillStyle = i === 3 ? "#ffd43b" : "#fff"; ctx.font = "700 54px Rajdhani, sans-serif";
    ctx.fillText((v || 0).toLocaleString(), tx + tw / 2, 140);
    ctx.fillStyle = "#c9b79c"; ctx.font = "600 20px system-ui, sans-serif";
    ctx.fillText(label + " kills", tx + tw / 2, 176);
  });
}

/** Clan totals with a bar to the next round number (from the stats API's milestones). */
function milestoneBoard(ctx, w, h, x) {
  boardFrame(ctx, w, h, "CLAN MILESTONES");
  const ms = (x.data && x.data.milestones) || {};
  const rows = [["games", "games"], ["wins", "wins"], ["hours", "hours played"], ["kills", "kills"]].filter(([k]) => ms[k] != null);
  if (x.state !== "ok" || !rows.length) {
    ctx.fillStyle = "#8a7a66"; ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText(x.state === "loading" ? "Loading…" : x.state === "offline" ? "Offline right now" : "Not counted yet", 26, 120);
    return;
  }
  const colW = (w - 52 - 20) / 2;
  rows.forEach(([k, label], i) => {
    const cx = 26 + (i % 2) * (colW + 20), cy = 96 + Math.floor(i / 2) * 84;
    const v = ms[k], goal = ms.next && ms.next[k];
    ctx.textAlign = "left"; ctx.fillStyle = "#fff";
    fitText(ctx, `${v.toLocaleString()} ${label}`, cx, cy + 10, colW - 110, "700 {s}px Rajdhani, sans-serif", 36, 22);
    if (goal) {
      ctx.textAlign = "right"; ctx.fillStyle = "#8a7a66"; ctx.font = "600 20px system-ui, sans-serif";
      ctx.fillText(`next ${goal.toLocaleString()}`, cx + colW, cy + 8);
      ctx.fillStyle = "rgba(255,232,196,.1)"; ctx.fillRect(cx, cy + 24, colW, 12);
      ctx.fillStyle = "#c89b3c"; ctx.fillRect(cx, cy + 24, colW * Math.max(0, Math.min(1, v / goal)), 12);
    }
  });
}

// ---- Member banners ---------------------------------------------------------------------------------------------------------
function banners(kit, data, W, D) {
  const { THREE } = kit;
  const list = data.people.filter(p => p.m.name).slice(0, 16);
  const rod = kit.mat("#b8913f", { flat: false, metalness: 0.45, roughness: 0.55 });
  list.forEach((p, i) => {
    const m = p.m;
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
    g.fillStyle = "#f6ead6";
    fitText(g, p.name, 128, 170, 210, "700 {s}px Rajdhani, sans-serif", 38, 20);
    g.fillStyle = col; g.font = "700 32px Rajdhani, sans-serif";
    g.fillText(m.rank || "Unranked", 128, 240);
    g.fillStyle = "#c9b79c"; g.font = "600 24px system-ui, sans-serif";
    const lines = [m.main && `Main: ${m.main}`, p.records && `${p.records} record${p.records === 1 ? "" : "s"}`,
      m.level && `Level ${m.level}`, m.valorant && `VAL: ${m.valorant}`].filter(Boolean).slice(0, 3);
    lines.forEach((t, j) => fitText(g, t, 128, 300 + j * 40, 210, "600 {s}px system-ui, sans-serif", 24, 16));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.0), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    b.position.set(x, 4.85, z + (north ? 0.04 : -0.04));
    b.rotation.y = ry;
    kit.add(b);
    kit.click(b, () => memberCard(kit, data, p.id));     // their own trophy card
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

// ---- Panels (2D windows) --------------------------------------------------------------------------------------------------------
// One small style block shared by the room's panels (the Hangout's .panel styles cover the frame, these the insides).
const CSS = `<style>
  .tr-t { width: 100%; border-collapse: collapse; font-size: 15px; }
  .tr-t th, .tr-t td { padding: 7px 8px; border-bottom: 1px solid rgba(255,255,255,.07); text-align: left; }
  .tr-t th { font: 700 13px/1 Rajdhani, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: #a8957a; }
  .tr-t td.n { text-align: right; font-variant-numeric: tabular-nums; }
  .tr-t tr.on td { background: rgba(200,155,60,.12); }
  .tr-t td.best { color: #ffd43b; font-weight: 700; }
  .tr-link { background: none; border: 0; padding: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; text-decoration: underline dotted rgba(255,232,196,.35); }
  .tr-link:hover { color: #ffd43b; }
  .tr-pick { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; }
  .tr-pick button { border: 1px solid rgba(232,200,140,.2); background: rgba(255,255,255,.04); color: inherit; border-radius: 999px; padding: 5px 11px; font: 600 13px system-ui, sans-serif; cursor: pointer; }
  .tr-pick button.on { background: #6f5fd6; border-color: #6f5fd6; color: #fff; }
  .tr-new { display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 6px; background: #6f5fd6; color: #fff; font: 700 12px Rajdhani, sans-serif; vertical-align: middle; }
  .tr-muted { color: #a8957a; }
</style>`;

/** Wire the panel's member/record buttons (data-member / data-rec) to open those cards. */
function wire(kit, data, panel) {
  if (!panel || !panel.el) return;
  panel.el.addEventListener("click", e => {
    const t = e.target.closest && e.target.closest("[data-member],[data-rec]");
    if (!t) return;
    if (t.dataset.member) memberCard(kit, data, t.dataset.member);
    else { const r = data.records.find(x => x.key === t.dataset.rec); if (r) openRecord(kit, r, data); }
  });
}
const who = (data, id) => `<button type="button" class="tr-link" data-member="${esc(id)}">${esc(data.names[id] || id)}</button>`;

/** One record: the number, who, the game, how long it has stood, and a link to that game on the stats site. */
function openRecord(kit, rec, data) {
  const d = when(rec.at);
  const days = d ? Math.max(0, Math.floor((Date.now() - d.getTime()) / 864e5)) : null;
  const others = data.records.filter(r => r.member === rec.member && r.key !== rec.key);
  const game = rec.match ? `${STATS_URL}#replay/${encodeURIComponent(rec.match)}` : null;
  const p = kit.panel({ title: rec.label, html: `${CSS}
    <div style="text-align:center;padding:6px 0 4px">
      <div style="font:700 64px/1 Rajdhani,sans-serif;color:${SHAME.has(rec.key) ? "#c9c2b4" : "#ffd43b"}">${esc(fmt(rec.key, rec.value))}</div>
      <div style="font:700 28px/1.3 Rajdhani,sans-serif;margin-top:8px">${who(data, rec.member)}</div>
      <p class="muted tr-muted" style="margin:10px 0 0">${esc([rec.champ, rec.line && `KDA ${rec.line}`, rec.queue].filter(Boolean).join(" · "))}</p>
      <p class="muted tr-muted" style="margin:4px 0 0">${esc([d && d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "long", year: "numeric" }), rec.win === false ? "Lost" : rec.win ? "Won" : ""].filter(Boolean).join(" · "))}</p>
      ${days != null ? `<p style="margin:10px 0 0">${days === 0 ? "Set today." : `Has stood for ${days.toLocaleString()} day${days === 1 ? "" : "s"}.`}</p>` : ""}
      ${others.length ? `<p class="tr-muted" style="margin:10px 0 0">${esc(data.names[rec.member] || rec.member)} also holds: ${others.map(r => `<button type="button" class="tr-link" data-rec="${esc(r.key)}">${esc(r.label)}</button>`).join(", ")}</p>` : ""}
      <p style="margin:16px 0 0;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        ${game ? `<a class="btn" href="${esc(game)}" target="_blank" rel="noopener">See this game</a>` : ""}
        <a class="btn" href="${STATS_URL}#clan" target="_blank" rel="noopener">All the clan's stats</a></p>
    </div>` });
  wire(kit, data, p);
}

/** Every leaderboard: a row of buttons to pick one, and the whole clan ranked on it (not just the top 8). */
function allBoards(kit, data, start = 0) {
  const ranked = data.ranked;
  if (!ranked.length) return;
  const body = k => {
    const b = ranked[k], rows = b.sorted, short = b.rows.filter(r => r.value != null && (r.games || 0) < 5);
    return `<div class="tr-pick">${ranked.map((x, i) => `<button type="button" data-k="${i}" class="${i === k ? "on" : ""}">${esc(x.label)}</button>`).join("")}</div>
      <p class="tr-muted" style="margin:0 0 8px">${b.high ? "Highest first" : "Lowest first"} · players with 5+ games</p>
      <table class="tr-t"><thead><tr><th>#</th><th>Player</th><th style="text-align:right">${esc(b.label)}</th><th style="text-align:right">Games</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${who(data, r.member)}</td><td class="n ${i === 0 ? "best" : ""}">${esc(fmt(b.key, r.value))}</td><td class="n">${(r.games || 0).toLocaleString()}</td></tr>`).join("")}
      </tbody></table>
      ${short.length ? `<p class="tr-muted" style="margin:10px 0 0">Not enough games yet: ${short.map(r => esc(data.names[r.member] || r.member)).join(", ")}</p>` : ""}`;
  };
  const p = kit.panel({ title: "Every leaderboard", wide: true, html: `${CSS}<div class="tr-all">${body(start)}</div>` });
  if (!p || !p.el) return;
  const box = p.el.querySelector(".tr-all");
  box.addEventListener("click", e => {
    const t = e.target.closest && e.target.closest("button[data-k]");
    if (t) box.innerHTML = body(+t.dataset.k);
  });
  wire(kit, data, p);
}

/** Who holds the most records, then who tops the most leaderboards. */
function trophyTable(kit, data) {
  const rows = data.table;
  const p = kit.panel({ title: "The trophy table", wide: true, html: `${CSS}
    <p class="tr-muted" style="margin:0 0 10px">${data.records.length} clan records and ${data.ranked.length} leaderboards. Click a name for their trophy card.</p>
    <table class="tr-t"><thead><tr><th>#</th><th>Player</th><th style="text-align:right">Records</th><th style="text-align:right">Leaderboards topped</th><th style="text-align:right">Top 3 spots</th><th style="text-align:right">Games</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr class="${i === 0 && r.records ? "on" : ""}"><td>${i + 1}</td><td>${who(data, r.id)}</td>
      <td class="n ${i === 0 && r.records ? "best" : ""}">${r.records}</td><td class="n">${r.firsts}</td><td class="n">${r.places.length}</td>
      <td class="n">${r.played && r.played.games != null ? r.played.games.toLocaleString() : "–"}</td></tr>`).join("")}
    </tbody></table>` });
  wire(kit, data, p);
}

/** One member's trophy card: rank and main, the records they hold, and where they place on the leaderboards. */
function memberCard(kit, data, id) {
  const p0 = data.people.find(p => p.id === id);
  if (!p0) return;
  const m = p0.m, pl = p0.played;
  const facts = [m.rank || "Unranked", m.main && `Main: ${m.main}`, m.level && `Level ${m.level}`, m.valorant && `VALORANT ${m.valorant}`,
    pl && pl.games != null && `${pl.games.toLocaleString()} games`, pl && pl.winRate != null && `${fmt("winRate", pl.winRate)} wins`].filter(Boolean);
  const place = ["", "1st", "2nd", "3rd"];
  const p = kit.panel({ title: `${p0.name}'s trophies`, html: `${CSS}
    <p class="tr-muted" style="margin:0 0 12px">${facts.map(esc).join(" · ")}</p>
    <h3 style="margin:0 0 6px;font:700 16px Rajdhani,sans-serif;letter-spacing:.06em">RECORDS HELD (${p0.held.length})</h3>
    ${p0.held.length ? `<table class="tr-t"><tbody>${p0.held.map(r => `<tr><td><button type="button" class="tr-link" data-rec="${esc(r.key)}">${esc(r.label)}</button></td>
      <td class="n">${esc(fmt(r.key, r.value))}</td><td class="tr-muted">${esc(r.champ || "")}</td></tr>`).join("")}</tbody></table>`
      : `<p class="tr-muted" style="margin:0">No clan records yet.</p>`}
    <h3 style="margin:16px 0 6px;font:700 16px Rajdhani,sans-serif;letter-spacing:.06em">LEADERBOARD SPOTS</h3>
    ${p0.places.length ? `<table class="tr-t"><tbody>${p0.places.sort((a, b) => a.place - b.place).map(x => `<tr><td>${place[x.place]}</td>
      <td>${esc(x.board.label)}</td><td class="n">${esc(fmt(x.board.key, x.value))}</td></tr>`).join("")}</tbody></table>`
      : `<p class="tr-muted" style="margin:0">Not in a top 3 yet.</p>`}
    <p style="margin:16px 0 0;text-align:center"><a class="btn" href="${STATS_URL}#${encodeURIComponent(id)}/overview" target="_blank" rel="noopener">Their full stats</a></p>` });
  wire(kit, data, p);
}
