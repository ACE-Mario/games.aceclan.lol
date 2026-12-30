// The History Hall: the clan's League history as a corridor you walk through month by month. You come in at "now" and
// walk back in time. Every month is a bay with its name hanging overhead, a board on the wall with that month's games,
// wins and hours, and plaques for what changed in it: debuts, milestones, busiest months, turnarounds, best months,
// games of the year, promotions and LP climbs. Each new year hangs a #yearinlol banner across the corridor.
//
// Along the walls run 3D ribbons, one per member: on the left their monthly win rate, all the way back; on the right
// their games played each month, until LP tracking starts (18 Nov 2026: Riot keeps no LP history, the clan PC saves
// it), where the right wall switches to real LP.
//
// The plaques focus on change over time, so they don't repeat the Trophy Room's single-game records and leaderboard.
//
// Finding your way (Dec 29 pass): a bar at the bottom says which month you're standing in, with Newer / Older buttons
// ([ and ] keys) to step a month at a time; "Follow" picks one player and dims everyone else's ribbons; hovering a
// ribbon reads out its number for that month; each year starts with name tags lined up with every ribbon; months
// with no games are short; each board and plaque has its own small picture lamp; LP months show net LP and end rank.
// Data: /api/hangout/lookup/history (server/history_hall.py), built from the clan stats API on the clan PC.

import { batch, BRASS, parquet, nameBoard, bench, pendant, sconce } from "./_clubhouse.js?v=20261223r";

const W = 9;               // corridor width
const H = 5.4;             // ceiling
const SLOT = 2.4;          // metres per plaque along a wall
const PY = 1.65;           // plaque centre height (above the wainscot rail)
const DAY_M = 0.8;         // metres per day in months with real LP (so the LP ribbons have room to show each game)
const ENTRY = 9;           // the entrance area: title, legend, "jump to a month"
const GATE = 3;            // a year gate between December and January
const MAX_PLAQUES = 8;     // per month on the walls (the month's board lists them all)
const QUIET = 3.8;         // length of a month nobody played (no need to walk 6 m past an empty board)
const NEAR = 24, FAR = 34; // plaque pictures are drawn when you're this close and freed past FAR
const RIB = { lo: 2.75, hi: 4.55 };   // ribbon band on the walls (plaques sit below at eye level)
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const TIERS = ["IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM", "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"];
const KIND = {
  archive: ["#ffd43b", "THE BEGINNING"], lpera: ["#ffd43b", "LP TRACKING"], debut: ["#4dabf7", "DEBUT"],
  milestone: ["#69db7c", "MILESTONE"], clanmilestone: ["#69db7c", "CLAN MILESTONE"], busiest: ["#ffa94d", "BUSIEST MONTH"],
  clanbusiest: ["#ffa94d", "CLAN'S BUSIEST"], turnaround: ["#38d9a9", "TURNAROUND"], slump: ["#ff8787", "ROUGH MONTH"],
  bestmonth: ["#ffd43b", "BEST MONTH"], goty: ["#da77f2", "#YEARINLOL"], promo: ["#f4d35e", "PROMOTED"], climb: ["#63e6be", "LP CLIMB"],
  lpmonth: ["#63e6be", "MOST LP"],
};
const WALL = "#4a2e2a";    // the hall's wall paint (wallTex): a ribbon that isn't followed fades most of the way into it

// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs): every plaque is drawn up front (not only
// the ones near you), and while the history is still being gathered the room tells the exporter to wait for it.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);

let cache = null;           // the last answer, kept between visits (the server keeps it for an hour too)
let polling = null;
let shown = null;           // what the "can't open" stub says now: "building" or "error"
const SAVED = "ace-hangout-history";   // the last full history this browser saw, so the hall still opens while the stats server is off
const FOLLOW = "ace-hangout-history-follow";   // the player whose ribbons stay bright (kept between visits)
let follow = null;
try { follow = localStorage.getItem(FOLLOW) || null; } catch { /* storage blocked: start with everyone */ }

function savedCopy() {
  try { const d = JSON.parse(localStorage.getItem(SAVED) || "null"); return d && d.months && d.months.length ? d : null; } catch { return null; }
}
function keep(d) {
  cache = d;
  try { localStorage.setItem(SAVED, JSON.stringify({ ...d, savedAt: Date.now() })); } catch { /* full or blocked: the hall just won't open offline */ }
}

async function fetchHistory() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch(window.AceLive.SERVER + "/api/hangout/lookup/history", { cache: "no-store", signal: ctl.signal });
    if (!r.ok) throw new Error("The games server is offline.");
    return await r.json();
  } finally { clearTimeout(timer); }
}

export default {
  id: "history",
  name: "History Hall",
  async build(kit) {
    let data = cache;
    if (!data || !data.months) {
      try { data = await fetchHistory(); } catch (e) { data = { error: e.name === "AbortError" ? "The games server took too long to answer." : e.message }; }
      if (data && data.months && data.months.length) keep(data);
    }
    if ((!data || !data.months || !data.months.length) && !EXPORT) {
      const old = savedCopy();                        // the stats server is off or still gathering: open from the last copy
      if (old) { data = { ...old, stale: true }; if (!polling) poll(60000); }
    }
    if (!data || !data.months || !data.months.length) return stub(kit, data || {});
    if (EXPORT) delete window.__aceRoomWaiting;
    hall(kit, data);
  },
};

// ---- While the history is being gathered, or when it can't be --------------------------------------------------------
function stub(kit, data) {
  const D = 18;
  kit.sky("#0d0b10");
  kit.room({ w: W, d: D, h: H, floor: "#2a2118", wall: "#231c26", ceiling: "#120e14", trim: "#c89b3c" });
  kit.light({ type: "hemi", color: "#ffe9c4", ground: "#20160e", intensity: 1.1 });
  kit.door({ to: kit.engine.hasArea("hallway") ? "hallway" : "lounge", id: "history.main", x: 0, z: D / 2, facing: Math.PI, color: "#ffd43b" });
  kit.spawn({ x: 0, z: D / 2 - 3, facing: Math.PI });
  kit.music("trophies");
  const msg = data.building ? "Gathering the clan's history…\nThe hall opens by itself in a moment"
    : data.error ? `${data.error}\nThe History Hall needs the clan stats server on the clan PC`
      : "No League history saved yet";
  kit.text({ text: "HISTORY HALL", color: "#e9c46a", x: 0, y: 4.1, z: -D / 2 + 0.06, w: 7, h: 1.1, size: 140, px: 1024, lit: true });
  kit.text({ text: msg, size: 46, w: 7.5, h: 1.3, x: 0, y: 2.4, z: -D / 2 + 0.25, color: "#ffe8c4", bg: "rgba(20,14,8,.85)", px: 1100 });
  // the exporter waits while this is set, so a "Gathering…" stub never ends up in Roblox or Minecraft
  if (EXPORT) window.__aceRoomWaiting = { room: "history", why: data.building ? "building" : data.error ? data.error : "empty" };
  shown = data.building ? "building" : data.error ? "error" : "empty";
  if (data.building) poll(4000);
  else if (data.error) poll(30000);
}

function poll(ms) {
  if (polling) return;
  polling = setTimeout(async () => {
    polling = null;
    try {
      const d = await fetchHistory();
      if (d && d.months && d.months.length) { keep(d); window.hangout && window.hangout.reload("history"); return; }
      // the gathering failed: swap "Gathering…" for the real reason, or it would say "a moment" forever
      if (d && d.error && shown === "building" && !(cache && cache.stale)) { shown = "error"; window.hangout && window.hangout.reload("history"); return; }
      poll(d && d.building ? 5000 : 30000);
    } catch { poll(30000); }
  }, ms);
}

// ---- The hall ------------------------------------------------------------------------------------------------------------
function hall(kit, data) {
  const { THREE } = kit;
  const members = data.members || [];
  const color = Object.fromEntries(members.map(m => [m.id, m.color]));
  const name = Object.fromEntries(members.map(m => [m.id, m.name]));
  const lpStart = data.lpStart || null;
  const lpYM = lpStart ? ym(lpStart) : null;
  const clean = n => String(n || "").toLowerCase().replace(/^ace\s+/, "").trim();   // "ACE Mario" and "Mario" are the same person
  const nowT = Date.now() / 1000;

  // Moments per month, the weightiest first
  const byMonth = new Map();
  for (const mo of data.moments || []) {
    const k = mo.y * 12 + mo.m - 1;
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k).push(mo);
  }
  byMonth.forEach(list => list.sort((a, b) => (b.w || 0) - (a.w || 0)));

  // ---- Lay the months out, newest (by the door) to oldest (the far end) ----
  const months = [...data.months].reverse();
  const segs = [];          // bays and gates in order from the door
  let z = 0;                // distance from the end of the entrance area, grows into the corridor
  months.forEach((mo, i) => {
    const k = mo.y * 12 + mo.m - 1;
    if (i === 0 || months[i - 1].y !== mo.y) {          // a year gate before each year's newest month
      segs.push({ type: "gate", y: mo.y, from: z, to: z + GATE });
      z += GATE;
    }
    const t0 = new Date(mo.y, mo.m - 1, 1).getTime() / 1000;
    const t1 = Math.min(new Date(mo.y, mo.m, 1).getTime() / 1000, nowT);
    const lpMonth = lpYM && k >= lpYM;
    const plaques = (byMonth.get(k) || []).slice(0, MAX_PLAQUES);
    const slots = Math.ceil((plaques.length + 1) / 2);   // +1: the month's own board on the left wall
    const quiet = !mo.games && !plaques.length;
    let len = quiet ? QUIET : Math.max(6, slots * SLOT + 1.4);
    if (lpMonth) len = Math.max(len, ((t1 - t0) / 86400) * DAY_M);
    segs.push({ type: "month", mo, k, t0, t1, from: z, to: z + len, lp: lpMonth, plaques, all: byMonth.get(k) || [] });
    z += len;
  });
  const L = ENTRY + z + 4;                                  // the entrance, every month, a little room at the far end
  const zDoor = L / 2, zStart = L / 2 - ENTRY;              // world z where the months begin
  const wz = d => zStart - d;                               // distance into the months -> world z
  const bays = segs.filter(s => s.type === "month");
  // A moment in time -> world z (inside its month's bay, newest end nearer the door)
  const zOfT = t => {
    const b = bays.find(b => t >= b.t0 && t < b.t1 + 1) || (t >= bays[0].t1 ? bays[0] : bays[bays.length - 1]);
    const f = Math.max(0, Math.min(1, (b.t1 - t) / Math.max(1, b.t1 - b.t0)));
    return wz(b.from + 0.4 + f * (b.to - b.from - 0.8));
  };
  const midOf = b => wz((b.from + b.to) / 2);

  // ---- Shell ----
  kit.sky("#0d0b10", [26, 80]);
  kit.room({ w: W, d: L, h: H, floorMaterial: new THREE.MeshStandardMaterial({ map: parquet(kit, W, L, "walnut"), roughness: 0.8 }),
    wallMaterial: new THREE.MeshStandardMaterial({ map: wallTex(THREE, L), roughness: 0.95 }), ceiling: "#2a1f17", shine: 0 });   // no kit trim: the panelling has its own skirting (two in one spot flickered)
  const B = batch(kit), Bn = batch(kit, { cast: false });
  kit.light({ type: "hemi", color: "#ffeacc", ground: "#25190f", intensity: 0.95 });
  kit.light({ type: "ambient", color: "#ffffff", intensity: 0.15 });
  kit.light({ type: "sun", color: "#ffe2b0", intensity: 0.6, x: 2, y: 20, z: zDoor - 6, target: [0, 0, zDoor - 12], shadow: false });
  kit.lamp({ color: "#ffd27a", intensity: 10, distance: 14, x: 0, y: 4.6, z: zDoor - 4 });
  kit.music("trophies");
  const out = kit.engine.hasArea("hallway") ? "hallway" : "lounge";
  kit.door({ to: out, id: "history.main", x: 0, z: zDoor, facing: Math.PI, color: "#ffd43b" });
  kit.spawn({ x: 0, z: zDoor - 3, facing: Math.PI });
  // a carpet runner down the middle and gold rails along both walls (under the plaques)
  kit.rug({ x: 0, z: 0, w: 2.6, d: L - 1, color: "#3a1418" });
  kit.rug({ x: 0, z: 0, y: 0.008, w: 2.2, d: L - 1.3, color: "#5a1f26" });
  for (const s of [-1, 1]) {
    Bn.box({ x: s * (W / 2 - 0.03), z: 0, w: 0.06, d: L, h: 0.85, color: "#33200f" });                 // dark oak panelling
    Bn.box({ x: s * (W / 2 - 0.07), z: 0, w: 0.04, d: L, h: 0.16, color: "#24160d" });                 // skirting
    Bn.box({ x: s * (W / 2 - 0.07), z: 0, y: 0.82, w: 0.1, d: L, h: 0.05, color: "#b08a40", matOpts: { metalness: 0.5, roughness: 0.4 } });
    Bn.box({ x: s * (W / 2 - 0.04), z: 0, y: RIB.lo - 0.25, w: 0.08, d: L, h: 0.04, color: "#b08a40", matOpts: { metalness: 0.5, roughness: 0.4 } });
  }
  // skirting on the two end walls (what kit trim gave them), fitted between the long walls' skirting
  for (const s of [-1, 1]) Bn.box({ x: 0, z: s * (L / 2 - 0.04), w: W - 0.18, d: 0.08, h: 0.16, color: "#24160d" });

  // ---- Entrance: title, legend, how it works, jump to a month ----
  nameBoard(kit, Bn, { x: 0, y: 4.75, z: zDoor, facing: Math.PI, text: "HISTORY HALL", w: 5.6, h: 0.85, size: 140 });
  const legendZ = zDoor - 4.2;
  for (const s of [-1, 1]) {
    const ry = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    kit.canvas({ w: 3.4, h: 1.6, px: 640, x: s * (W / 2 - 0.06), y: 1.65, z: legendZ, ry, lit: true,
      draw: (ctx, cw, ch) => legend(ctx, cw, ch, members, s < 0
        ? ["THE LEFT WALL", "Win rate each month", "Higher is better. A gap means fewer than 3 games that month. Hover a ribbon to read it."]
        : ["THE RIGHT WALL", lpStart ? "Games each month, then real LP" : "Games played each month",
          lpStart ? `Riot keeps no LP history. The clan PC has saved every rank since ${fmtDate(lpStart)}.` : "LP appears once the clan PC saves ranks."]) });
  }
  const jumps = bays.map(b => ({ label: `${MONTHS[b.mo.m - 1]} ${b.mo.y}`, p: [0, 0, +(midOf(b) + (b.to - b.from) / 2 - 1.2).toFixed(3)], yaw: Math.PI }));
  kiosk(kit, -2.6, zDoor - 6.8, "Jump to a month", () => jumpPanel(kit, bays, midOf), Math.PI, { jump: jumps });
  kiosk(kit, 2.6, zDoor - 6.8, "Follow one player", () => followPanel(), Math.PI);
  kit.text({ text: `${MONTHS[months[0].m - 1]} ${months[0].y}  →  ${MONTHS[months[months.length - 1].m - 1]} ${months[months.length - 1].y}`,
    size: 54, w: 5, h: 0.4, x: 0, y: 4.1, z: zDoor - 0.12, ry: Math.PI, color: "#e9c88a", px: 900, lit: true });
  if (data.stale && data.savedAt) {                     // opened from this browser's last copy while the stats server is off
    const d = new Date(data.savedAt);
    kit.text({ text: `As of ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}  ·  the clan stats server is off`,
      size: 40, w: 5, h: 0.3, x: 0, y: 3.7, z: zDoor - 0.12, ry: Math.PI, color: "#ffb38a", px: 900, lit: true });
  }

  // ---- Ribbons ----
  const lpPts = data.lp || {};
  const scores = Object.values(lpPts).flat().map(p => p[1]);
  const sLo = scores.length ? Math.floor(Math.min(...scores) / 100) * 100 - 50 : 0;
  const sHi = scores.length ? Math.ceil(Math.max(...scores) / 100) * 100 + 50 : 1;
  const maxGames = Math.max(1, ...data.months.map(mo => Math.max(0, ...Object.values(mo.by || {}).map(r => r.g))));
  const yRate = r => RIB.lo + Math.max(0, Math.min(1, (r - 0.25) / 0.5)) * (RIB.hi - RIB.lo);
  const yGames = g => RIB.lo + (g / maxGames) * (RIB.hi - RIB.lo);
  const yLp = s => RIB.lo + ((s - sLo) / Math.max(1, sHi - sLo)) * (RIB.hi - RIB.lo);
  const lpEdge = lpStart ? zOfT(lpStart) + 0.3 : null;      // the right wall's games ribbons stop here

  const ribs = [];                                          // every ribbon: { id, kind: "rate" | "games" | "lp", mesh, mat, col, lp }
  // Each player's runs on one wall are merged into one mesh (one draw call each, not one per run), and every shadow
  // strip into one. The map export (?export=1) keeps them separate: it reads each run's own shape.
  const sink = EXPORT ? null : { runs: new Map(), shadows: [] };
  const addRib = (id, kind, mesh, col, lp) => {
    if (sink) {                                             // collected now, merged below
      const k = id + "|" + kind;
      if (!sink.runs.has(k)) sink.runs.set(k, { id, kind, col, lp, geos: [], shadows: sink.shadows });
      return;
    }
    if (mesh) ribs.push({ id, kind, mesh, mat: mesh.material, col, lp });
  };
  const run = (id, kind, pts, x, into, col, smooth, lp) => { addRib(id, kind, null, col, lp); addRib(id, kind, ribbon(kit, pts, x, into, col, smooth, sink && sink.runs.get(id + "|" + kind)), col, lp); };
  members.forEach((m, i) => {
    const off = 0.06 + (i % 12) * 0.035;                    // each member a little further off the wall
    // Left wall: monthly win rate (3+ games), broken where there's a gap
    const left = [[]];
    for (const b of bays) {
      const r = b.mo.by && b.mo.by[m.id];
      if (r && r.g >= 3) left[left.length - 1].push([midOf(b), yRate(r.w / r.g)]);
      else if (left[left.length - 1].length) left.push([]);
    }
    left.forEach(pts => run(m.id, "rate", pts, -W / 2 + off, 1, m.color, true));
    // Right wall: games each month before LP tracking
    const right = [[]];
    for (const b of bays) {
      if (lpEdge !== null && midOf(b) > lpEdge) continue;
      const r = b.mo.by && b.mo.by[m.id];
      if (r && r.g) right[right.length - 1].push([midOf(b), yGames(r.g)]);
      else if (right[right.length - 1].length) right.push([]);
    }
    right.forEach(pts => run(m.id, "games", pts, W / 2 - off, -1, m.color, true));
    // Right wall: real LP, one point per saved rank change
    const lp = lpPts[m.id];
    if (lp && lp.length) {
      const pts = lp.map(p => [zOfT(p[0]), yLp(p[1])]);
      pts.push([zOfT(nowT), pts[pts.length - 1][1]]);       // carry on flat to today
      run(m.id, "lp", pts, W / 2 - off, -1, m.color, false, lp.map(p => ({ z: zOfT(p[0]), at: p[0], rank: p[2], lp: p[3] })));
    }
  });
  if (sink) {
    for (const r of sink.runs.values()) {
      if (!r.geos.length) continue;
      const mesh = new THREE.Mesh(kit.pk.merge(r.geos.map(g => [g, null])), ribbonMat(THREE, r.col));
      kit.moving(mesh);
      kit.add(mesh);
      ribs.push({ id: r.id, kind: r.kind, mesh, mat: mesh.material, col: r.col, lp: r.lp });
    }
    if (sink.shadows.length) {
      const sh = new THREE.Mesh(kit.pk.merge(sink.shadows.map(g => [g, null])), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
      kit.add(sh);
    }
  }
  // guide lines: 50% on the left; tier lines across the LP stretch on the right
  const mid50 = yRate(0.5);
  kit.box({ x: -W / 2 + 0.03, z: 0, y: mid50 - 0.006, w: 0.02, d: L - 2, h: 0.012, color: "#c89b3c", shadow: false });
  if (lpEdge !== null) {
    const zNew = wz(0), lpLen = zNew - lpEdge;
    for (let s = Math.ceil(sLo / 400) * 400; s <= sHi; s += 400) {
      const t = TIERS[Math.floor(s / 400)];
      if (!t) continue;
      const y = yLp(s);
      kit.box({ x: W / 2 - 0.03, z: lpEdge + lpLen / 2, y: y - 0.006, w: 0.02, d: lpLen, h: 0.012, color: "#c89b3c", shadow: false });
      kit.text({ text: t[0] + t.slice(1).toLowerCase(), size: 44, w: 1.2, h: 0.22, x: W / 2 - 0.05, y: y + 0.13, z: lpEdge + 0.8, ry: -Math.PI / 2, color: "#e9c46a", px: 300 });
    }
    // the moment LP tracking starts: a gold post on the right wall
    kit.rbox({ x: W / 2 - 0.1, z: lpEdge, y: RIB.lo - 0.35, w: 0.16, d: 0.16, h: RIB.hi - RIB.lo + 0.7, r: 0.05, ...BRASS, shadow: false });
    kit.text({ text: `← LP from ${fmtDate(lpStart)}`, size: 44, w: 2.4, h: 0.3, x: W / 2 - 0.06, y: RIB.hi + 0.42, z: lpEdge + 1.3, ry: -Math.PI / 2, color: "#ffd43b", px: 512 });
  }
  // wall headings at the start and after each gate
  for (const s of segs.filter(s => s.type === "gate")) {
    const zz = wz(s.from) - 0.8;
    kit.text({ text: "WIN RATE  ·  50% line", size: 40, w: 2.6, h: 0.28, x: -W / 2 + 0.05, y: RIB.hi + 0.42, z: zz - 1.3, ry: Math.PI / 2, color: "#e9c46a", px: 512 });
    if (!lpEdge || wz(s.to) < lpEdge) kit.text({ text: "GAMES PLAYED", size: 40, w: 2.2, h: 0.28, x: W / 2 - 0.05, y: RIB.hi + 0.42, z: zz - 1.1, ry: -Math.PI / 2, color: "#e9c46a", px: 512 });
    else kit.text({ text: "LP  ·  ranked solo", size: 40, w: 2.4, h: 0.28, x: W / 2 - 0.05, y: RIB.hi + 0.42, z: zz - 1.2, ry: -Math.PI / 2, color: "#e9c46a", px: 512 });
  }

  // ---- Months and gates ----
  const lazy = lazyCanvases(kit);

  // ---- Name tags at the start of each year, lined up with every ribbon (which colour is who, without the legend) ----
  // y of a member's ribbon on a wall at the newest month of a year (null: no ribbon there)
  const lpAt = (id, t) => { const l = lpPts[id]; if (!l || !l.length) return null; let v = null; for (const p of l) { if (p[0] <= t) v = p[1]; else break; } return v ?? l[0][1]; };
  const ribY = (id, b, wall) => {
    const r = b.mo.by && b.mo.by[id];
    if (wall < 0) return r && r.g >= 3 ? yRate(r.w / r.g) : null;
    if (lpEdge !== null && midOf(b) > lpEdge) { const v = lpAt(id, b.t1); return v === null ? null : yLp(v); }
    return r && r.g ? yGames(r.g) : null;
  };
  const tags = [];
  for (const g of segs.filter(s => s.type === "gate")) {
    const b = bays.find(b => b.from >= g.to);
    if (!b) continue;
    for (const wall of [-1, 1]) {
      const rows = members.map(m => ({ id: m.id, y: ribY(m.id, b, wall) })).filter(r => r.y !== null);
      if (!rows.length) continue;
      const tagH = RIB.hi - RIB.lo + 0.5, tagW = 2;
      const cz = wz(b.from) - 1.05;                          // just inside the year's newest month, past the gate
      // just in front of the outermost ribbon, so no ribbon runs across a name
      const standOff = 0.06 + Math.min(members.length - 1, 11) * 0.035 + 0.09 + 0.03;
      tags.push(lazy.add({ w: tagW, h: tagH, x: wall * (W / 2 - standOff), y: (RIB.lo + RIB.hi) / 2, z: cz, ry: wall < 0 ? Math.PI / 2 : -Math.PI / 2,
        px: 360, alpha: true, draw: (ctx, cw, ch) => ribbonTags(ctx, cw, ch, rows.map(r => ({ ...r, py: (1 - (r.y - (RIB.lo - 0.25)) / tagH) * ch })), name, color, follow) }));
    }
  }

  // ---- Follow one player: their ribbons stay in colour, everyone else's go a dull brown ----
  function setFollow(id) {
    follow = id && color[id] ? id : null;
    try { follow ? localStorage.setItem(FOLLOW, follow) : localStorage.removeItem(FOLLOW); } catch { /* fine */ }
    for (const r of ribs) {
      const on = !follow || r.id === follow;
      r.mat.color.set(r.col);
      if (!on) r.mat.color.lerp(new THREE.Color(WALL), 0.72);   // faded paint, not a black line
      r.mat.emissive.copy(r.mat.color);
      r.mat.emissiveIntensity = on ? 0.22 : 0.1;
    }
    for (const t of tags) t.redraw();
    hudUpdate(true);
  }
  function followPanel() {
    const me = kit.me && kit.me();
    const mine = me && members.find(m => clean(m.name) === clean(me.name));
    const panel = kit.panel({ title: "Follow one player", html: `
      <p class="muted" style="margin:0 0 10px">Their ribbons stay in colour all the way down the hall; everyone else's go quiet. Only on your screen.</p>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <button type="button" class="btn" data-f="" style="${!follow ? "outline:2px solid #c89b3c" : ""}">Everyone</button>
        ${mine ? `<button type="button" class="btn" data-f="${esc(mine.id)}">Just me</button>` : ""}
        ${members.map(m => `<button type="button" class="btn" data-f="${esc(m.id)}" style="${follow === m.id ? "outline:2px solid #c89b3c" : ""}">
          <span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(m.color)};margin-right:6px"></span>${esc(m.name)}</button>`).join("")}
      </div>` });
    panel.el.addEventListener("click", e => {
      const btn = e.target.closest("button[data-f]");
      if (!btn) return;
      panel.close();
      setFollow(btn.dataset.f || null);
    });
  }

  // ---- Hover a ribbon: what it says at that spot ----
  const bayAt = z => bays.find(b => z <= wz(b.from) && z >= wz(b.to)) || null;
  const label = b => `${MONTHS[b.mo.m - 1]} ${b.mo.y}`;
  for (const r of ribs) {
    kit.hover(r.mesh, hit => {
      if (!hit) { hudTip(""); return; }
      const z = hit.point.z, who = name[r.id] || r.id;
      if (r.kind === "lp") {
        let best = r.lp[0];
        for (const p of r.lp) if (Math.abs(p.z - z) < Math.abs(best.z - z)) best = p;
        hudTip(`${who}: ${best.rank} ${best.lp} LP · ${fmtDate(best.at)}`, color[r.id]);
        return;
      }
      const b = bayAt(z), row = b && b.mo.by && b.mo.by[r.id];
      if (!b || !row) { hudTip(""); return; }
      hudTip(r.kind === "rate" ? `${who} · ${label(b)}: ${Math.round(100 * row.w / row.g)}% won in ${row.g} games`
        : `${who} · ${label(b)}: ${row.g} games, ${row.h} hours`, color[r.id]);
    });
  }

  // ---- The bar at the bottom: which month you're in, Newer / Older, Follow ----
  let hud = null, hudBay = undefined, hudNext = 0;
  const goBay = b => b && kit.teleport({ x: 0, z: wz(b.from) - 1.2, facing: Math.PI });
  function hudMake() {
    hudCss();
    hud = document.createElement("div");
    hud.className = "hh-hud";
    hud.innerHTML = `
      <button type="button" class="hh-btn" data-a="newer" title="Newer month ([)"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg><span>Newer</span><kbd>[</kbd></button>
      <div class="hh-here"><small data-y>Entrance</small><b data-m>Now</b></div>
      <button type="button" class="hh-btn" data-a="older" title="Older month (])"><kbd>]</kbd><span>Older</span><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
      <button type="button" class="hh-btn" data-a="jump" title="Jump to any month"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg><span>Months</span></button>
      <button type="button" class="hh-btn" data-a="follow" title="Follow one player's ribbons"><i data-dot></i><span data-f>Everyone</span></button>
      <p class="hh-tip" data-tip></p>`;
    document.body.appendChild(hud);
    hud.addEventListener("click", e => {
      const a = e.target.closest("[data-a]");
      if (!a) return;
      a.blur();
      step(a.dataset.a);
    });
    hudBay = undefined;
    hudUpdate(true);
  }
  // newer / older from where you stand (from the entrance, "older" is the newest month)
  function step(a) {
    if (a === "jump") return jumpPanel(kit, bays, midOf);
    if (a === "follow") return followPanel();
    const i = hudBay ? bays.indexOf(hudBay) : -1;
    if (a === "older") goBay(bays[Math.min(bays.length - 1, i + 1)]);
    if (a === "newer") i > 0 ? goBay(bays[i - 1]) : kit.teleport({ x: 0, z: zDoor - 3, facing: Math.PI });
  }
  function hudUpdate(force) {
    if (!hud) return;
    const me = window.hangout && window.hangout.player;
    // the month you're in; a year gate counts as the month just past it, the entrance and the far end as none
    const b = me && me.z <= zStart ? bays.find(b => me.z >= wz(b.to)) || null : null;
    if (b !== hudBay || force) {
      if (b !== hudBay) hudTip("");                         // a number from somewhere else would be confusing
      hudBay = b;
      hud.querySelector("[data-y]").textContent = b ? (b.mo.games ? `${b.mo.games} games · ${Math.round(100 * b.mo.wins / b.mo.games)}% won` : "Nobody played") : (me && me.z < wz(bays[bays.length - 1].to) ? "The far end" : "Entrance");
      hud.querySelector("[data-m]").textContent = b ? label(b) : (me && me.z < wz(bays[bays.length - 1].to) ? "The beginning" : "Now");
      hud.querySelector('[data-a="newer"]').disabled = !b;
      hud.querySelector('[data-a="older"]').disabled = b === bays[bays.length - 1];
    }
    hud.querySelector("[data-f]").textContent = follow ? (name[follow] || follow) : "Everyone";
    const dot = hud.querySelector("[data-dot]");
    dot.style.background = follow ? color[follow] : "conic-gradient(" + members.slice(0, 6).map(m => m.color).join(",") + ")";
  }
  let tipTimer = 0;
  function hudTip(text, col) {
    if (!hud) return;
    const t = hud.querySelector("[data-tip]");
    t.textContent = text;
    t.style.borderColor = col || "transparent";
    clearTimeout(tipTimer);
    if (text) tipTimer = setTimeout(() => hudTip(""), 5000);   // the hover can end without a "left" (a teleport, a panel)
  }
  const onKey = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable)) return;   // typing in chat
    if (e.key === "[") step("newer");
    else if (e.key === "]") step("older");
  };
  kit.onEnter(() => {
    if (EXPORT) return;
    hudMake();
    addEventListener("keydown", onKey);
    if (follow) setFollow(follow);
  });
  kit.onLeave(() => {
    removeEventListener("keydown", onKey);
    clearTimeout(tipTimer);
    if (hud) { hud.remove(); hud = null; }
  });
  kit.onFrame((dt, t) => { if (hud && t >= hudNext) { hudNext = t + 0.25; hudUpdate(false); } });
  for (const s of segs) {
    if (s.type === "gate") yearGate(kit, lazy, s, wz, data.years && data.years[s.y], name, color, () => jumpPanel(kit, bays, midOf), jumps);
    else monthBay(kit, lazy, s, wz, name, color, data);
  }
  lazy.B.done();
  // the far end: the start of it all
  const zEnd = -L / 2;
  nameBoard(kit, Bn, { x: 0, y: 4.2, z: zEnd, facing: 0, text: "THE BEGINNING", w: 5, h: 0.8, size: 130 });
  kit.text({ text: `Every saved game starts here: ${MONTHS[months[months.length - 1].m - 1]} ${months[months.length - 1].y}`, size: 40, w: 6, h: 0.4, x: 0, y: 3.45, z: zEnd + 0.04, color: "#e9c88a", px: 1000, lit: true });
  kit.lamp({ color: "#ffcf8f", intensity: 5, distance: 9, x: 0, y: 4, z: zEnd + 2 });
  for (const x of [-2.9, 2.9]) sconce(kit, Bn, { x, y: 3.6, z: zEnd + 0.02, facing: 0 });
  kiosk(kit, 0, zEnd + 2.2, "Back to now", () => kit.teleport({ x: 0, z: zDoor - 3, facing: Math.PI }), 0, { teleport: { p: [0, 0, +(zDoor - 3).toFixed(3)], yaw: Math.PI } });

  // ---- Down the middle: a hanging lantern every few metres, and benches in every other month ----
  for (let zz = zDoor - 5; zz > zEnd + 3; zz -= 6.5) pendant(kit, Bn, { x: 0, z: zz, ceil: H, y: 3.9, r: 0.3, style: "drum", shade: "#4a3020", intensity: 3, distance: 8 });   // baked: free
  bays.forEach((b, i) => {
    if (i % 2 || b.to - b.from < 5.5) return;
    bench(kit, B, { x: i % 4 ? 2.3 : -2.3, z: midOf(b), facing: Math.PI / 2, len: 2.0, label: "Sit for a while" });
  });
  B.done(); Bn.done();
  if (follow) setFollow(follow);                            // the player followed last visit (a room can be built before you walk in)
}

// ---- A month: banner overhead, its board, its plaques --------------------------------------------------------------------
function monthBay(kit, lazy, s, wz, name, color, data) {
  const { THREE } = kit;
  const zNew = wz(s.from), zOld = wz(s.to), mid = (zNew + zOld) / 2;
  const mo = s.mo;
  // a gold line across the floor where the month starts, and the month hanging overhead (readable from both sides)
  const B = lazy.B;
  B.box({ x: 0, z: zNew - 0.02, y: 0.003, w: W - 0.4, d: 0.05, h: 0.008, color: "#b08a40", matOpts: { metalness: 0.5, roughness: 0.4 } });
  // a carved oak beam across the ceiling where the month starts, its name cut into both faces, on brackets at the walls
  const label = `${MONTHS[mo.m - 1].toUpperCase()} ${mo.y}`;
  const bz = zNew - 0.6, by = H - 0.62;
  B.box({ x: 0, z: bz, y: by, w: W, d: 0.34, h: 0.62, color: "#3a2416" });
  for (const sx of [-1, 1]) B.box({ x: sx * (W / 2 - 0.12), z: bz, y: by - 0.3, w: 0.24, d: 0.3, h: 0.3, color: "#2a1a10" });
  for (const ry of [0, Math.PI]) kit.text({ text: label, size: 92, w: 3.6, h: 0.46, x: 0, y: by + 0.31, z: bz + (ry ? -0.175 : 0.175), ry, color: "#e9c46a", px: 720, lit: true });

  // wall slots, from the newest end: the month's board first (left), then plaques alternating right, left
  const slots = [];
  const per = Math.ceil((s.plaques.length + 1) / 2);
  const span = zNew - zOld;
  for (let i = 0; i < per; i++) {
    const zz = zNew - 0.7 - (span - 1.4) * ((i + 0.5) / per);
    slots.push({ x: -1, z: zz }, { x: 1, z: zz });
  }
  // the month's board
  const boardSlot = slots.shift();
  plaqueAt(kit, lazy, boardSlot, 2.2, 1.6, (ctx, cw, ch) => monthBoard(ctx, cw, ch, mo, s, name, color),
    `${MONTHS[mo.m - 1]} ${mo.y}`, () => monthPanel(kit, s, name, color), true);
  s.plaques.forEach((p, i) => {
    const slot = slots[i];
    if (!slot) return;
    plaqueAt(kit, lazy, slot, 1.8, 1.25, (ctx, cw, ch) => plaque(ctx, cw, ch, p, color), "Read the plaque", () => momentPanel(kit, p, name));
  });
  void THREE; void data;
}

function plaqueAt(kit, lazy, slot, w, h, draw, label, onUse, big = false) {
  const x = slot.x * (W / 2 - 0.07), ry = slot.x < 0 ? Math.PI / 2 : -Math.PI / 2;   // 1 cm clear of the mat (its face is 0.06 off the wall)
  lazy.B.box({ x: slot.x * (W / 2 - 0.03), z: slot.z, y: PY - h / 2 - 0.08, w: 0.05, d: w + 0.16, h: h + 0.16, color: "#5a3e1a" });
  lazy.B.box({ x: slot.x * (W / 2 - 0.055), z: slot.z, y: PY - h / 2 - 0.025, w: 0.01, d: w + 0.05, h: h + 0.05, color: "#1a120c" });
  const mesh = lazy.add({ w, h, x, y: PY, z: slot.z, ry, px: Math.round(380 * w / 1.8), draw });
  pictureLamp(kit, lazy.B, slot, w, h, big);
  kit.use({ x: slot.x * (W / 2 - 1.1), z: slot.z, r: 1.15, label, onUse }).picture = mesh;   // the export shows it up close
}

// A brass picture light over a board or plaque: a bar on a short arm, and a small baked spot washing down the picture.
// Baked lamps cost nothing per frame but each one adds to the bake when the room is built, so the month boards always
// get one and the plaques only on High graphics.
function pictureLamp(kit, B, slot, w, h, big) {
  const sx = slot.x, top = PY + h / 2 + 0.12;
  B.box({ x: sx * (W / 2 - 0.09), z: slot.z, y: top, w: 0.12, d: 0.05, h: 0.05, color: "#8a6a32", matOpts: { metalness: 0.4, roughness: 0.55 } });   // arm
  B.box({ x: sx * (W / 2 - 0.17), z: slot.z, y: top + 0.01, w: 0.07, d: Math.min(1.1, w * 0.55), h: 0.06, color: "#a07c3a", matOpts: { metalness: 0.45, roughness: 0.55 } });   // bar
  if (!big && (kit.mobile || kit.quality !== "high")) return;
  kit.lamp({ color: "#ffd9a0", intensity: big ? 5 : 3.5, distance: 3.2, decay: 2, x: sx * (W / 2 - 0.3), y: top - 0.04, z: slot.z,
    cone: { target: [sx * (W / 2), PY - 0.1, slot.z], angle: 0.75, penumbra: 0.7 } });
}

// ---- A year gate: a banner across the corridor with that year's #yearinlol ------------------------------------------------
function yearGate(kit, lazy, s, wz, yr, name, color, jump, jumps) {
  const zNew = wz(s.from), zOld = wz(s.to), mid = (zNew + zOld) / 2;
  kit.box({ x: 0, z: mid, y: 0.004, w: W - 0.4, d: GATE - 0.4, h: 0.012, color: "#2b1d12", shadow: false });
  kit.text({ text: String(s.y), size: 300, w: 2.6, h: 1.2, x: 0, y: 0.02, z: mid, color: "#c89b3c", px: 512 }).mesh.rotation.set(-Math.PI / 2, 0, 0);
  // the banner faces the door (you walk into this year), its back says which year is behind you
  const rows = Object.entries(yr || {}).sort((a, b) => (b[1].games || 0) - (a[1].games || 0));
  const board = lazy.add({ w: 6.4, h: 2.1, x: 0, y: 4.2, z: zNew - 0.4, ry: 0, px: 1100, basic: true,
    draw: (ctx, cw, ch) => yearBoard(ctx, cw, ch, s.y, rows, name, color) });
  const backSign = kit.text({ text: `${s.y + 1 > new Date().getFullYear() ? "Now" : s.y + 1}  ahead`, size: 80, w: 3, h: 0.5, x: 0, y: 4.3, z: zNew - 0.48, color: "#e9c46a", px: 600, lit: true });
  backSign.mesh.rotation.y = Math.PI;
  const B = lazy.B, gz = zNew - 0.42;
  B.box({ x: 0, z: gz - 0.01, y: 3.05, w: 6.7, h: 2.3, d: 0.03, color: "#1a120c" });
  B.box({ x: 0, z: gz, y: 5.35 - 0.05, w: 7.6, h: H - 5.3, d: 0.4, color: "#3a2416" });                       // lintel
  for (const x of [-3.6, 3.6]) {
    B.box({ x, z: gz, w: 0.46, d: 0.46, h: 0.3, color: "#2a1a10" });
    B.box({ x, z: gz, y: 0.3, w: 0.38, d: 0.38, h: 5.0, color: "#3a2416" });
    B.box({ x, z: gz, y: 5.0, w: 0.46, d: 0.46, h: 0.3, color: "#2a1a10" });
    kit.block({ x, z: gz, w: 0.46, d: 0.46, h: H });
  }
  kiosk(kit, 3.1, mid - 0.3, "Jump to a month", jump, Math.PI, { jump: jumps });
  kit.use({ x: 0, z: zNew - 1.8, r: 1.6, label: `#yearinlol ${s.y}`, onUse: () => yearPanel(kit, s.y, rows, name) }).picture = board;
}

// more: what the use does, for the Roblox/Minecraft export (jump: a list of months to go to, teleport: one place)
function kiosk(kit, x, z, label, onUse, facing = Math.PI, more = {}) {
  // a reading lectern: a column, a sloping top with the label on it, readable from both sides
  kit.rbox({ x, z, w: 0.6, d: 0.6, h: 0.1, r: 0.03, color: "#2a1a10", solid: true });
  kit.rbox({ x, z, y: 0.08, w: 0.36, d: 0.36, h: 0.9, r: 0.05, color: "#3a2416" });
  kit.block({ x, z, w: 0.6, d: 0.6, h: 1.1 });
  for (const ry of [facing + Math.PI, facing]) {
    const f = { x: Math.sin(ry), z: Math.cos(ry) };
    const top = kit.rbox({ x: x + f.x * 0.14, z: z + f.z * 0.14, y: 0.98, w: 0.7, d: 0.32, h: 0.05, r: 0.015, ry, color: "#4a2e1c" });
    top.rotation.x = 0; top.rotateX(0.5);
    const t = kit.text({ text: label, size: 70, w: 0.62, h: 0.24, x: x + f.x * 0.154, y: 1.032, z: z + f.z * 0.154, ry, color: "#e9c46a", bg: "rgba(26,18,12,1)", px: 420, lit: true });
    t.mesh.rotateX(-(Math.PI / 2 - 0.5));
  }
  Object.assign(kit.use({ x, z: z + 0.9 * Math.cos(facing + Math.PI), r: 1.4, label, onUse }), more);
  Object.assign(kit.use({ x, z: z - 0.9 * Math.cos(facing + Math.PI), r: 1.4, label, onUse }), more);
}

// ---- 3D ribbons: a tilted glowing band standing off the wall -----------------------------------------------------------------
// sink: { geos, shadows }: hand the geometry back to be merged instead of adding meshes
function ribbon(kit, pts, x, into, col, smooth, sink) {
  const { THREE } = kit;
  if (pts.length < 2) {
    // a month on its own: a short level dash (not a ball), so it still reads as part of the ribbon
    if (pts.length === 1) pts = [[pts[0][0] + 0.25, pts[0][1]], [pts[0][0] - 0.25, pts[0][1]]];
    else return;
  }
  let samples = pts;
  if (smooth && pts.length > 2) {
    const curve = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(0, y, z)), false, "centripetal");
    const len = Math.abs(pts[0][0] - pts[pts.length - 1][0]);
    samples = curve.getPoints(Math.min(600, Math.max(8, Math.round(len / 0.35)))).map(v => [v.z, v.y]);
  }
  const hw = 0.055, depth = 0.09;
  const pos = [], idx = [];
  samples.forEach(([z, y], i) => {
    pos.push(x, y - hw, z, x + into * depth, y + hw, z);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // for the Roblox/Minecraft export: the band as a chain of straight pieces (it isn't a primitive, and cut into grid
  // boxes it came out as long blocky slabs), across the wall from x to x + into * depth, hw either side of each point
  g.userData.aceRibbon = { x, into, depth, hw, pts: samples };
  const mesh = sink ? null : new THREE.Mesh(g, ribbonMat(THREE, col));
  if (mesh) {
    kit.moving(mesh);                // not baked: Follow recolours it
    kit.add(mesh);
  } else sink.geos.push(g);
  // a dark shadow strip on the wall behind it, so it reads as standing off the wall
  const sp = [];
  samples.forEach(([z, y]) => sp.push(x - into * 0.015, y - hw - 0.05, z, x - into * 0.015, y + hw - 0.03, z));
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
  sg.setIndex(idx);
  if (sink) { sink.shadows.push(sg); return null; }
  const sh = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
  sh.userData.aceSkip = true;        // a soft shadow: left out of the export (it came out as solid black blocks)
  kit.add(sh);
  return mesh;
}

// A ribbon's paint: matte (no glow, no bloom), with a little of its own colour so it still reads in the dim hall
function ribbonMat(THREE, col) {
  return new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0, emissive: col, emissiveIntensity: 0.22, side: THREE.DoubleSide });
}

// ---- Canvases drawn only when you're near (a long hall would otherwise hold hundreds of pictures) -----------------------------
function lazyCanvases(kit) {
  const { THREE } = kit;
  const list = [];
  const blank = new THREE.MeshStandardMaterial({ color: "#2b2018", roughness: 0.8 });
  let next = 0;
  const cam = kit.engine.camera;
  const draw = it => {
    const c = document.createElement("canvas");
    c.width = it.px; c.height = Math.round(it.px * it.h / it.w);
    it.draw(c.getContext("2d"), c.width, c.height);
    it.tex = new THREE.CanvasTexture(c);
    it.tex.colorSpace = THREE.SRGBColorSpace;
    it.tex.anisotropy = 4;
    it.mesh.material = it.alpha ? new THREE.MeshBasicMaterial({ map: it.tex, transparent: true, depthWrite: false })
      : it.basic ? new THREE.MeshBasicMaterial({ map: it.tex, toneMapped: false }) : new THREE.MeshStandardMaterial({ map: it.tex, roughness: 0.75 });
    it.mesh.visible = true;
  };
  // back to the blank board, hidden: the frame's dark backing reads the same from far off, and a long hall of hidden
  // pictures saves a draw call each
  const free = it => { it.mesh.material.dispose(); it.tex.dispose(); it.tex = null; it.mesh.material = blank; it.mesh.visible = false; };
  kit.onFrame((dt, t) => {
    if (EXPORT || t < next || !cam) return;          // the export draws every plaque once (see add) and keeps them
    next = t + 0.3;
    const p = cam.position;
    for (const it of list) {
      const d = Math.hypot(p.x - it.x, p.z - it.z);
      if (!it.tex && d < NEAR) draw(it);
      else if (it.tex && d > FAR) free(it);
    }
  });
  kit.onLeave(() => { if (EXPORT) return; for (const it of list) if (it.tex) free(it); next = 0; });
  return {
    B: batch(kit, { cast: false }),
    add(o) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.h), blank);
      mesh.position.set(o.x, o.y, o.z);
      mesh.rotation.y = o.ry || 0;
      mesh.visible = EXPORT;                                // shown once drawn (see free)
      if (o.alpha) mesh.userData.aceSkip = true;            // name tags: not in the Roblox/Minecraft export
      kit.add(mesh);
      const it = { ...o, mesh, tex: null };
      list.push(it);
      if (EXPORT && !o.alpha) draw(it);
      mesh.redraw = () => { if (it.tex) { free(it); draw(it); } };   // draw again (Follow changed) if it's showing
      return mesh;
    },
  };
}

// ---- Drawing -----------------------------------------------------------------------------------------------------------------
function frame(ctx, cw, ch, accent) {
  const g = ctx.createLinearGradient(0, 0, 0, ch);
  g.addColorStop(0, "#3a2a1a"); g.addColorStop(1, "#1f160e");
  ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  ctx.strokeStyle = accent || "#c89b3c"; ctx.lineWidth = 7; ctx.strokeRect(7, 7, cw - 14, ch - 14);
}

function fitText(ctx, text, max, size, weight = 700, fam = "Rajdhani, sans-serif") {
  let s = size;
  do { ctx.font = `${weight} ${s}px ${fam}`; s -= 2; } while (ctx.measureText(text).width > max && s > 10);
}

function plaque(ctx, cw, ch, p, color) {
  const [accent, tag] = KIND[p.kind] || ["#c89b3c", ""];
  frame(ctx, cw, ch, accent);
  ctx.textAlign = "center";
  ctx.fillStyle = accent; fitText(ctx, tag, cw - 60, 26);
  ctx.fillText(tag, cw / 2, 46);
  ctx.fillStyle = "#ffe8c4"; fitText(ctx, p.title, cw - 50, 34);
  ctx.fillText(p.title, cw / 2, 92);
  ctx.fillStyle = "#fff"; fitText(ctx, p.big, cw - 50, 76);
  ctx.fillText(p.big, cw / 2, 170);
  ctx.fillStyle = "#c9b79c"; fitText(ctx, p.sub || "", cw - 50, 24, 600, "system-ui, sans-serif");
  ctx.fillText(p.sub || "", cw / 2, 214);
  if (p.member && color[p.member]) { ctx.fillStyle = color[p.member]; ctx.fillRect(cw / 2 - 60, ch - 34, 120, 8); }
}

function monthBoard(ctx, cw, ch, mo, s, name, color) {
  frame(ctx, cw, ch, "#ffd43b");
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 46px Rajdhani, sans-serif";
  ctx.fillText(`${MONTHS[mo.m - 1].toUpperCase()} ${mo.y}`, 30, 62);
  ctx.fillStyle = "#ffe8c4"; ctx.font = "600 24px system-ui, sans-serif";
  ctx.fillText(mo.games ? `${mo.games} games · ${Math.round(100 * mo.wins / mo.games)}% won · ${mo.hours} hours` : "Nobody played this month", 30, 100);
  const foot = s.lp || s.all.length > s.plaques.length ? 44 : 14;
  const step = 31, fit = Math.max(1, Math.floor((ch - 128 - foot) / step));
  let rows = Object.entries(mo.by || {}).sort((a, b) => b[1].g - a[1].g);
  const more = rows.length - fit;
  rows = rows.slice(0, more > 0 ? fit - 1 : fit);
  const max = Math.max(1, ...rows.map(r => r[1].g));
  if (more > 0) { ctx.fillStyle = "#8a7a66"; ctx.font = "600 20px system-ui, sans-serif"; ctx.fillText(`+${more + 1} more players`, 50, 138 + rows.length * step); }
  rows.forEach(([id, r], i) => {
    const y = 138 + i * step;
    ctx.fillStyle = color[id] || "#fff"; ctx.fillRect(30, y - 17, 10, 21);
    ctx.fillStyle = "#fff"; ctx.font = "700 24px Rajdhani, sans-serif"; ctx.textAlign = "left";
    ctx.fillText((name[id] || id).slice(0, 14), 50, y);
    const bw = r.lp != null ? cw - 490 : cw - 400;     // narrower bars when there's an LP column
    ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.fillRect(230, y - 16, bw, 18);
    ctx.fillStyle = color[id] || "#c89b3c"; ctx.fillRect(230, y - 16, bw * r.g / max, 18);
    ctx.fillStyle = "#ffe8c4"; ctx.textAlign = "right"; ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText(`${r.g} · ${Math.round(100 * r.w / Math.max(1, r.g))}%`, r.lp != null ? cw - 120 : cw - 30, y);
    if (r.lp != null) {                                 // LP months: the month's net LP
      ctx.fillStyle = r.lp > 0 ? "#63e6be" : r.lp < 0 ? "#ff8787" : "#c9b79c";
      ctx.fillText(`${r.lp > 0 ? "+" : ""}${r.lp} LP`, cw - 30, y);
    }
  });
  if (s.lp) { ctx.fillStyle = "#63e6be"; ctx.textAlign = "left"; ctx.font = "600 20px system-ui, sans-serif"; ctx.fillText("Real LP on the right wall this month", 30, ch - 28); }
  else if (s.all.length > s.plaques.length) { ctx.fillStyle = "#8a7a66"; ctx.textAlign = "left"; ctx.font = "600 20px system-ui, sans-serif"; ctx.fillText(`+${s.all.length - s.plaques.length} more: press E`, 30, ch - 28); }
}

function yearBoard(ctx, cw, ch, y, rows, name, color) {
  ctx.fillStyle = "#16100b"; ctx.fillRect(0, 0, cw, ch);
  ctx.strokeStyle = "#c89b3c"; ctx.lineWidth = 8; ctx.strokeRect(8, 8, cw - 16, ch - 16);
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffd43b"; ctx.font = "700 120px Rajdhani, sans-serif";
  ctx.fillText(String(y), 40, 130);
  ctx.fillStyle = "#da77f2"; ctx.font = "700 40px Rajdhani, sans-serif";
  ctx.fillText("#YEARINLOL", 46, 180);
  ctx.fillStyle = "#c9b79c"; ctx.font = "600 22px system-ui, sans-serif";
  ctx.fillText("Press E below for the full year", 46, 216);
  const list = rows.slice(0, 10);
  const cols = list.length > 5 ? 2 : 1, colW = (cw - 380) / cols;
  list.forEach(([id, r], i) => {
    const x = 360 + Math.floor(i / 5) * colW, yy = 60 + (i % 5) * 68;
    ctx.fillStyle = color[id] || "#fff"; ctx.fillRect(x, yy - 4, 8, 52);
    ctx.fillStyle = "#fff"; ctx.font = "700 28px Rajdhani, sans-serif";
    ctx.fillText(`${(name[id] || id).slice(0, 14)}  ·  ${r.games} games`, x + 18, yy + 18);
    ctx.fillStyle = "#c9b79c"; ctx.font = "600 19px system-ui, sans-serif";
    const bits = [r.champ && `${r.champ}${r.champWr != null ? ` ${Math.round(r.champWr)}%` : ""}`, r.newChamps ? `${r.newChamps} new champs` : "", r.peak ? `peak ${r.peak}` : "", r.hours ? `${r.hours} h` : ""].filter(Boolean);
    let line = bits.join(" · ");
    while (ctx.measureText(line).width > colW - 30 && bits.length > 1) { bits.pop(); line = bits.join(" · "); }
    ctx.fillText(line, x + 18, yy + 44);
  });
  if (!list.length) { ctx.fillStyle = "#8a7a66"; ctx.font = "600 26px system-ui"; ctx.fillText("No recap for this year", 380, 140); }
}

function legend(ctx, cw, ch, members, [head, title, note]) {
  frame(ctx, cw, ch, "#c89b3c");
  ctx.textAlign = "left";
  ctx.fillStyle = "#c89b3c"; ctx.font = "700 26px Rajdhani, sans-serif"; ctx.fillText(head, 30, 50);
  ctx.fillStyle = "#ffd43b"; fitText(ctx, title, cw - 60, 40); ctx.fillText(title, 30, 92);
  ctx.fillStyle = "#c9b79c"; ctx.font = "600 19px system-ui, sans-serif";
  wrap(ctx, note, 30, 124, cw - 60, 24);
  members.slice(0, 16).forEach((m, i) => {
    const colW = (cw - 60) / 3, x = 30 + (i % 3) * colW, y = 196 + Math.floor(i / 3) * 30;
    ctx.fillStyle = m.color; ctx.fillRect(x, y - 16, 22, 10);
    ctx.fillStyle = "#fff"; fitText(ctx, m.name, colW - 40, 22); ctx.fillText(m.name, x + 28, y - 6);
  });
}

// Name tags for the ribbons at the start of a year: each name sits just above its ribbon (pushed apart when two are
// close, with a short line back to the ribbon). rows: [{ id, py }] (py = the ribbon's height on this canvas).
function ribbonTags(ctx, cw, ch, rows, name, color, follow) {
  ctx.clearRect(0, 0, cw, ch);
  const gap = 46, top = 40, bottom = ch - 8;
  // each tag just above its ribbon, then pushed apart top to bottom, then the whole stack moved up if it ran off
  const list = rows.map(r => ({ ...r, ty: Math.max(top, r.py - 14) })).sort((a, b) => a.ty - b.ty);
  for (let i = 1; i < list.length; i++) list[i].ty = Math.max(list[i].ty, list[i - 1].ty + gap);
  const over = list.length ? list[list.length - 1].ty - bottom : 0;
  if (over > 0) for (const r of list) r.ty = Math.max(top, r.ty - over);
  ctx.textAlign = "left";
  for (const r of list) {
    const on = !follow || r.id === follow;
    ctx.globalAlpha = on ? 1 : 0.35;
    ctx.font = "700 40px Rajdhani, sans-serif";
    const txt = (name[r.id] || r.id).slice(0, 12), tw = Math.min(cw - 60, ctx.measureText(txt).width);
    if (Math.abs(r.ty + 14 - r.py) > 6) {                // pushed away: a thin line back to the ribbon
      ctx.strokeStyle = color[r.id] || "#c89b3c"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(14, r.py); ctx.lineTo(14, r.ty - 10); ctx.stroke();
    }
    ctx.fillStyle = "rgba(20,14,9,.85)";
    ctx.fillRect(20, r.ty - 34, tw + 30, 42);
    ctx.fillStyle = color[r.id] || "#c89b3c"; ctx.fillRect(20, r.ty - 34, 7, 42);
    ctx.fillStyle = "#f1e2c4"; ctx.fillText(txt, 36, r.ty + 1, cw - 60);
  }
  ctx.globalAlpha = 1;
}

// The bottom bar's look (same family as the Map Room's bar)
function hudCss() {
  if (document.getElementById("hh-css")) return;
  const s = document.createElement("style");
  s.id = "hh-css";
  s.textContent = `
.hh-hud{position:fixed;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:30;display:flex;align-items:center;gap:8px;
  padding:7px;border-radius:16px;background:rgba(14,12,10,.86);border:1px solid rgba(200,155,60,.45);box-shadow:0 10px 30px rgba(0,0,0,.45);
  backdrop-filter:blur(8px);color:#f1e2c4;font:600 14px Rajdhani,system-ui,sans-serif;width:max-content;max-width:calc(100vw - 20px);box-sizing:border-box}
.hh-hud button{font:inherit;color:inherit;cursor:pointer}
.hh-btn{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;height:40px;padding:0 12px;border-radius:11px;border:1px solid rgba(200,155,60,.35);background:rgba(255,255,255,.05);font-size:16px;letter-spacing:.03em}
.hh-btn:hover:not(:disabled){border-color:#f0c463}
.hh-btn:disabled{opacity:.35;cursor:default}
.hh-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.hh-btn kbd{font:700 11px system-ui;padding:2px 6px;border-radius:5px;background:rgba(0,0,0,.25);color:inherit;box-shadow:none;opacity:.8}
.hh-btn i{display:inline-block;width:12px;height:12px;border-radius:50%}
.hh-here{display:flex;flex-direction:column;align-items:center;line-height:1.05;min-width:150px;padding:0 6px}
.hh-here small{font-size:12px;letter-spacing:.06em;color:#c89b3c;white-space:nowrap}
.hh-here b{font-size:19px;white-space:nowrap}
.hh-tip{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);margin:0;padding:5px 12px;border-radius:10px;background:rgba(14,12,10,.88);
  border:1px solid transparent;border-left-width:5px;font-size:15px;white-space:nowrap;pointer-events:none}
.hh-tip:empty{display:none}
body.touch .hh-hud{bottom:auto;top:58px;gap:5px;padding:5px}
body.touch .hh-btn kbd,body.touch .hh-btn span{display:none}
body.touch .hh-btn{width:40px;padding:0;justify-content:center}
@media (max-width:860px){.hh-btn kbd{display:none}.hh-btn span{display:none}.hh-btn{width:40px;padding:0;justify-content:center}}`;
  document.head.appendChild(s);
}

function wrap(ctx, text, x, y, max, lh) {
  let line = "";
  for (const w of text.split(" ")) {
    if (ctx.measureText(line + w).width > max && line) { ctx.fillText(line.trim(), x, y); y += lh; line = ""; }
    line += w + " ";
  }
  ctx.fillText(line.trim(), x, y);
}

// ---- Panels -------------------------------------------------------------------------------------------------------------------
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function monthPanel(kit, s, name, color) {
  const mo = s.mo;
  const rows = Object.entries(mo.by || {}).sort((a, b) => b[1].g - a[1].g);
  const hasLp = rows.some(([, r]) => r.lp != null);
  const lpCells = r => !hasLp ? "" : r.lp == null ? "<td></td><td></td>"
    : `<td style="color:${r.lp > 0 ? "#63e6be" : r.lp < 0 ? "#ff8787" : "inherit"}">${r.lp > 0 ? "+" : ""}${r.lp}</td><td>${esc(r.rank || "")}${r.rankLp != null ? ` <span class="muted">${r.rankLp} LP</span>` : ""}</td>`;
  kit.panel({ title: `${MONTHS[mo.m - 1]} ${mo.y}`, wide: true, html: `
    <p class="muted" style="margin:0 0 10px">${mo.games ? `${mo.games} games between everyone, ${Math.round(100 * mo.wins / mo.games)}% won, ${mo.hours} hours` : "Nobody played this month."}</p>
    ${rows.length ? `<table style="width:100%;border-collapse:collapse">
      <tr style="text-align:left;opacity:.7"><th></th><th>Games</th><th>Won</th><th>Win rate</th><th>Hours</th>${hasLp ? "<th>LP</th><th>Ended on</th>" : ""}</tr>
      ${rows.map(([id, r]) => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${esc(color[id])};margin-right:8px"></span>${esc(name[id] || id)}</td>
        <td>${r.g}</td><td>${r.w}</td><td>${Math.round(100 * r.w / Math.max(1, r.g))}%</td><td>${r.h}</td>${lpCells(r)}</tr>`).join("")}
    </table>` : ""}
    ${s.all.length ? `<h3 style="margin:16px 0 6px">What changed</h3><ul style="margin:0;padding-left:18px">${s.all.map(p =>
      `<li><b>${esc(p.title)}</b>: ${esc(p.big)}${p.sub ? ` <span class="muted">(${esc(p.sub)})</span>` : ""}</li>`).join("")}</ul>` : ""}
    ${s.lp ? `<p class="muted" style="margin-top:12px">The right wall shows real LP this month (ranked solo, every change the clan PC saved).</p>` : ""}` });
}

function momentPanel(kit, p, name) {
  const d = p.at ? new Date(p.at * 1000) : null;
  kit.panel({ title: p.title, html: `
    <div style="text-align:center;padding:6px 0 4px">
      <div style="font:700 15px/1 Rajdhani,sans-serif;letter-spacing:.12em;color:${esc((KIND[p.kind] || ["#c89b3c"])[0])}">${esc((KIND[p.kind] || ["", ""])[1])}</div>
      <div style="font:700 56px/1.1 Rajdhani,sans-serif;color:#ffd43b;margin-top:8px">${esc(p.big)}</div>
      ${p.sub ? `<p style="margin:10px 0 0">${esc(p.sub)}</p>` : ""}
      <p class="muted" style="margin:8px 0 0">${esc([p.member && name[p.member], d ? d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" }) : `${MONTHS[p.m - 1]} ${p.y}`].filter(Boolean).join(" · "))}</p>
      <p style="margin:16px 0 0"><a class="btn" href="https://aceclan.lol/stats" target="_blank" rel="noopener">The clan's stats page</a></p>
    </div>` });
}

function yearPanel(kit, y, rows, name) {
  kit.panel({ title: `#yearinlol ${y}`, wide: true, html: rows.length ? `<table style="width:100%;border-collapse:collapse">
    <tr style="text-align:left;opacity:.7"><th></th><th>Games</th><th>Hours</th><th>Champion of the year</th><th>New champs</th><th>Peak</th></tr>
    ${rows.map(([id, r]) => `<tr><td>${esc(name[id] || id)}</td><td>${r.games ?? ""}</td><td>${r.hours ?? ""}</td>
      <td>${esc(r.champ || "")}${r.champWr != null ? ` <span class="muted">${Math.round(r.champWr)}% in ${r.champGames}</span>` : ""}</td>
      <td>${r.newChamps ?? ""}</td><td>${esc(r.peak || "")}</td></tr>`).join("")}
  </table><p style="margin:14px 0 0"><a class="btn" href="https://aceclan.lol/stats" target="_blank" rel="noopener">Everyone's full #yearinlol</a></p>`
    : `<p class="muted">No recap for ${y}.</p>` });
}

function jumpPanel(kit, bays, midOf) {
  const years = [...new Set(bays.map(b => b.mo.y))];
  const panel = kit.panel({ title: "Jump to a month", wide: true, html: years.map(y => `
    <h3 style="margin:10px 0 6px">${y}</h3>
    <div style="display:flex;flex-wrap:wrap;gap:6px">${bays.filter(b => b.mo.y === y).sort((a, b) => a.mo.m - b.mo.m).map(b =>
      `<button type="button" class="btn" data-k="${b.k}" style="min-width:64px;${b.mo.games ? "" : "opacity:.5"}">${MONTHS[b.mo.m - 1].slice(0, 3)}${b.lp ? " ·LP" : ""}</button>`).join("")}</div>`).join("") });
  panel.el.addEventListener("click", e => {
    const btn = e.target.closest("button[data-k]");
    if (!btn) return;
    const b = bays.find(b => String(b.k) === btn.dataset.k);
    if (!b) return;
    panel.close();
    kit.teleport({ x: 0, z: midOf(b) + (b.to - b.from) / 2 - 1.2, facing: Math.PI });
  });
}

// ---- Textures and helpers -----------------------------------------------------------------------------------------------------
function floorTex(THREE, L) {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#2a2018"; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = (i + j) % 2 ? "#3a2c20" : "#30241a";
    g.fillRect(i * 128 + 2, j * 128 + 2, 124, 124);
  }
  g.strokeStyle = "rgba(200,155,60,.35)"; g.lineWidth = 2; g.strokeRect(1, 1, 254, 254);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(W / 2.4, L / 2.4);
  t.anisotropy = 8;
  return t;
}

function wallTex(THREE, L) {
  const c = document.createElement("canvas");
  c.width = 128; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#4a2e2a"; g.fillRect(0, 0, 128, 256);      // plain warm paint (no stripes: calm, like Senseless)
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(L / 2, 1);
  return t;
}

function ym(t) { const d = new Date(t * 1000); return d.getFullYear() * 12 + d.getMonth(); }
function fmtDate(t) { return new Date(t * 1000).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }); }
