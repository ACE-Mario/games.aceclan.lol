// ACE blueprint library (blueprint.aceclan.lol): Satisfactory blueprints from ACE's server, Loser Inc.
// The ACE Stats mod on the server keeps the files and serves /api/blueprints (see API.md). Files dropped on the page
// are read in the browser first, so the page also works as a plain .sbp viewer when the server is off.
import { createViewer } from "./view3d.js";
import { cacheKey, getCard, putCard, prune } from "./cache.js";
import { thumb3d } from "./thumbs.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n, d = 1) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
const ago = (s) => { s = Math.max(0, Date.now() / 1000 - s); return s < 90 ? "just now" : s < 5400 ? Math.round(s / 60) + " min ago" : s < 172800 ? Math.round(s / 3600) + " h ago" : Math.round(s / 86400) + " days ago"; };
const q = new URLSearchParams(location.search);
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const API = (q.get("api") ?? (LOCAL ? "" : "https://map.aceclan.lol")).replace(/\/$/, "");
const NAME_KEY = "ace-blueprints-name";
// the recipe planner (same origin, so its "My recipes" ticks are readable here)
const RECIPE_URL = location.hostname === "map.aceclan.lol" ? "/recipe" : new URL("../recipe/", import.meta.url).href;
const MAP_URL = location.hostname === "map.aceclan.lol" ? "/" : new URL("../", import.meta.url).href;   // the live map page
let pendingVersion = null;                                       // server blueprint the next picked files replace
const BAD_NAME = /[\\/:*?"<>|\x00-\x1f]/;

let game = { items: {}, recipes: {}, buildings: {} };
let server = { ok: false, reason: "", session: "", list: [] };   // blueprints on the server
const local = new Map();                                         // name -> { sbp, cfg, added } dropped on this page, not uploaded
const parsed = new Map();                                        // key -> analysis (or { error })
let stock = null;                                                // item name -> count in the server's storage
const sums = new Map();                                          // key -> summary (analyze.js summary()), from cache or a fresh read
let filter = { text: "", tag: "", mk: 0, sort: "new", makes: "", uses: "", afford: false, canbuild: false };
let binOk = false;                                               // the server's mod answers /api/blueprints/deleted
let shownNow = [];                                               // the list as filtered on screen (Download shown)
const FOLDER = "%LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints";
// Alternates you've unlocked: the recipe planner's "My recipes" ticks (same site, same browser). null = none ticked.
function myAlts() {
  try { const st = JSON.parse(localStorage.getItem("ace-recipe-settings")) || {}; return Array.isArray(st.mine) && st.mine.length ? new Set(st.mine) : null; }
  catch (e) { return null; }
}
let viewer = null, viewerFailed = false;   // one 3D preview for the whole visit (blueprints/view3d.js)

// ---------------- data ----------------
async function getJSON(url, opts) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
  try { const r = await fetch(url, { cache: "no-store", ...opts, signal: ctl.signal }); if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status }); return await r.json(); }
  finally { clearTimeout(t); }
}
async function loadServer() {
  try {
    const r = await getJSON(API + "/api/blueprints");
    server = { ok: true, reason: "", session: r.session || "", restartNeeded: r.restartNeeded !== false, list: Array.isArray(r.blueprints) ? r.blueprints : [] };
  } catch (e) {
    server = { ok: false, reason: e.status === 404 ? "old-mod" : "offline", session: "", list: [] };
  }
}
async function loadStock() {
  try {
    const r = await getJSON(API + "/api/satisfactory");
    const s = new Map();
    const add = (k, v) => s.set(k, (s.get(k) || 0) + (+v || 0));
    const depot = r.storage && (r.storage.items || r.storage.Items || r.storage);
    if (depot && typeof depot === "object" && !Array.isArray(depot)) Object.entries(depot).forEach(([k, v]) => add(k, v));
    const boxes = Array.isArray(r.containers) ? r.containers : (r.containers && r.containers.containers) || [];
    boxes.forEach((c) => (c.items || []).forEach((i) => add(i.item, i.count)));
    stock = r && r.at ? s : null;            // server answered: an empty store counts as "we have 0"
  } catch (e) { stock = null; }
}
const fileUrl = (name, ext, ver) => `${API}/api/blueprints/file?name=${encodeURIComponent(name)}&ext=${ext}${ver ? "&version=" + ver : ""}`;
// keys: "local:<name>", "server:<name>", "version:<at>:<name>" (an older upload of a server blueprint)
async function files(key) {
  if (key.startsWith("local:")) return local.get(key.slice(6));
  const v = /^version:(\d+):(.*)$/.exec(key);
  const name = v ? v[2] : key.slice(7), ver = v ? v[1] : "";
  const [sbp, cfg] = await Promise.all(["sbp", "sbpcfg"].map(async (ext) => {
    const r = await fetch(fileUrl(name, ext, ver)); if (!r.ok) throw new Error("Couldn't download " + ext); return r.arrayBuffer();
  }));
  return { sbp, cfg };
}
async function analysis(key) {
  if (parsed.has(key)) return parsed.get(key);
  let a;
  try {
    const f = await files(key);
    const bp = window.AceSFP.parseBlueprint(key.replace(/^(version:\d+:|\w+:)/, ""), f.sbp.slice(0), f.cfg.slice(0));
    a = window.AceBlueprint.analyze(bp, game);
  } catch (e) { a = { error: e.message || String(e) }; }
  parsed.set(key, a);
  return a;
}
function entries() {
  const out = [];
  local.forEach((v, name) => out.push({ key: "local:" + name, name, local: true, added: v.added, tags: v.tags || [], note: v.note || "", by: v.by || "" }));
  server.list.forEach((b) => out.push({ key: "server:" + b.name, name: b.name, local: false, added: b.added || b.modified || 0, modified: b.modified, tags: b.tags || [], note: b.note || "", by: b.by || "", size: (b.sbp || 0) + (b.cfg || 0), versions: b.versions || 0 }));
  return out;
}

// Summary of one blueprint for the list. Server blueprints come from the browser cache when the file hasn't changed
// since last time (no download at all); otherwise the files are read once and the summary saved for next time.
const reading = new Map();                                       // key -> promise, so two cards never read one file twice
function getSummary(e) {
  if (sums.has(e.key)) return Promise.resolve(sums.get(e.key));
  if (reading.has(e.key)) return reading.get(e.key);
  const p = (async () => {
    if (!e.local) {
      const hit = await getCard(cacheKey(e));
      if (hit && hit.summary && hit.summary.v === 2) { sums.set(e.key, hit.summary); return hit.summary; }
    }
    const a = await analysis(e.key);
    const sm = a.error ? { error: a.error } : window.AceBlueprint.summary(a);
    sums.set(e.key, sm);
    if (!e.local && !a.error) putCard(cacheKey(e), { summary: sm });
    return sm;
  })().finally(() => reading.delete(e.key));
  reading.set(e.key, p);
  return p;
}
// Read every blueprint's summary (3 at a time) so the filters and sorts that need them work on the whole library.
let readAllRun = null;
function readAll() {
  if (readAllRun) return readAllRun;
  const todo = entries().filter((e) => !sums.has(e.key));
  if (!todo.length) return Promise.resolve();
  const total = todo.length;
  let done = 0;
  const show = () => { $("reading").textContent = done < total ? `Reading blueprints ${done} of ${total}…` : ""; };
  show();
  const worker = async () => { while (todo.length) { const e = todo.shift(); await getSummary(e).catch(() => {}); done++; show(); } };
  readAllRun = Promise.all([worker(), worker(), worker()]).then(() => { readAllRun = null; $("reading").textContent = ""; if (!$("list").hidden) renderList(); });
  return readAllRun;
}
const needsAll = () => !!(filter.mk || filter.makes || filter.uses || filter.afford || filter.canbuild || !["new", "name"].includes(filter.sort));
const affordable = (sm) => !!stock && sm.cost.every((c) => (stock.get(c.name) || 0) >= c.count);

// ---------------- list ----------------
const io = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); fillCard(e.target); } }), { rootMargin: "300px" });

function renderList() {
  const all = entries();
  const tags = [...new Set(all.flatMap((e) => e.tags))].sort();
  $("tags").innerHTML = tags.length ? [`<button class="chip ${filter.tag ? "" : "on"}" data-tag="">All</button>`].concat(tags.map((t) => `<button class="chip ${filter.tag === t ? "on" : ""}" data-tag="${esc(t)}">${esc(t)}</button>`)).join("") : "";
  fillItemPickers();
  const f = filter.text.toLowerCase();
  const mine = myAlts();
  const want = needsAll();
  // a blueprint not read yet is left out while a filter that needs its contents is on (readAll() brings it back)
  const test = (e) => {
    const sm = sums.get(e.key);
    if (filter.tag && !e.tags.includes(filter.tag)) return false;
    if (f && ![e.name, e.note, e.by, ...e.tags, sm?.description || "", ...(sm?.outs || []).map((o) => o.name)].join(" ").toLowerCase().includes(f)) return false;
    if (!want) return true;
    if (!sm || sm.error) return false;
    if (filter.mk && sm.designer.mk !== filter.mk) return false;
    if (filter.makes && !sm.outs.some((o) => o.name === filter.makes)) return false;
    if (filter.uses && !sm.ins.some((o) => o.name === filter.uses)) return false;
    if (filter.afford && stock && !affordable(sm)) return false;
    if (filter.canbuild && mine && window.AceBlueprint.altCheck(sm, game, mine).missing.length) return false;
    return true;
  };
  const shown = all.filter(test);
  const S = (e) => sums.get(e.key) || {};
  const outOf = (e) => { const sm = S(e); if (!sm.outs) return 0; return filter.makes ? (sm.outs.find((o) => o.name === filter.makes) || { net: 0 }).net : sm.outs.reduce((t, o) => t + o.net, 0); };
  const netPower = (e) => { const sm = S(e); return sm.power == null ? 1e12 : sm.power - (sm.generates || 0); };
  const SORTS = {
    name: (a, b) => a.name.localeCompare(b.name),
    out: (a, b) => outOf(b) - outOf(a),
    machines: (a, b) => (S(b).machines || 0) - (S(a).machines || 0),
    cheap: (a, b) => (S(a).costTotal ?? 1e12) - (S(b).costTotal ?? 1e12),
    power: (a, b) => netPower(a) - netPower(b),
    new: (a, b) => (b.local - a.local) || (b.added || 0) - (a.added || 0),
  };
  shown.sort((a, b) => (SORTS[filter.sort] || SORTS.new)(a, b) || a.name.localeCompare(b.name));
  if (want) readAll();
  shownNow = shown;
  // the two check chips: on/off look, and dimmed when they can't work yet (no storage reading / no alternates ticked)
  $("afford-l").classList.toggle("on", filter.afford); $("canbuild-l").classList.toggle("on", filter.canbuild);
  $("afford-l").classList.toggle("dim", !stock); $("canbuild-l").classList.toggle("dim", !mine);
  $("bin").hidden = !binOk;
  $("dlall").disabled = !shown.length;

  const st = $("serverstate");
  st.className = "serverstate " + (server.ok ? "ok" : "off");
  st.innerHTML = server.ok
    ? `<i></i><span>${num(server.list.length, 0)} blueprint${server.list.length === 1 ? "" : "s"} on ${esc(server.session || "the server")}</span>`
    : `<i></i><span>${server.reason === "old-mod" ? "The server's ACE Stats mod doesn't share blueprints yet (needs 1.3.0)." : "Can't reach the server right now."} You can still open blueprint files on this page.</span>`;

  const grid = $("grid");
  if (!shown.length) {
    grid.innerHTML = `<div class="empty">${all.length ? (readAllRun ? "Reading the blueprints…" : "Nothing matches." + (filter.canbuild && !mine ? " Tick the alternates you have on the Recipes page (My recipes) first." : "") + (filter.afford && !stock ? " The server's storage isn't readable right now." : "")) : server.ok ? "No blueprints on the server yet. Drop your .sbp and .sbpcfg files here to add the first one." : "Drop a blueprint's .sbp and .sbpcfg files here to look at it."}</div>`;
    return;
  }
  grid.innerHTML = shown.map((e) => `
    <a class="card" href="#bp=${encodeURIComponent(e.key)}" data-key="${esc(e.key)}">
      <div class="thumb"><canvas width="320" height="200"></canvas></div>
      <div class="cbody">
        <div class="ctitle"><span class="swatch"></span><b>${esc(e.name)}</b></div>
        <div class="cmeta">${e.local ? `<span class="tag warn">Only on this computer</span>` : ""}<span class="mk"></span>${e.by ? `<span>by ${esc(e.by)}</span>` : ""}${e.added ? `<span>${ago(e.added)}</span>` : ""}</div>
        <div class="ccost">Reading…</div>
        <div class="cflags"></div>
        ${e.tags.length ? `<div class="ctags">${e.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}
      </div>
    </a>`).join("");
  grid.querySelectorAll(".card").forEach((c) => io.observe(c));
}

async function fillCard(card) {
  const e = entries().find((x) => x.key === card.dataset.key);
  if (!e) return;
  const sm = await getSummary(e);
  if (!card.isConnected) return;
  if (sm.error) { card.querySelector(".ccost").textContent = "Couldn't read this file: " + sm.error; card.classList.add("bad"); return; }
  card.querySelector(".mk").textContent = `Mk.${sm.designer.mk}`;
  card.querySelector(".mk").className = "tag";
  if (sm.color) card.querySelector(".swatch").style.background = rgb(sm.color);
  card.querySelector(".ccost").innerHTML = [
    sm.machines ? `${sm.machines} machine${sm.machines === 1 ? "" : "s"}` : `${num(sm.objectCount, 0)} parts`,
    sm.outs.length ? `makes ${sm.outs.slice(0, 2).map((o) => `${num(o.net)} ${esc(o.name)}`).join(", ")}/min` : "",
  ].filter(Boolean).join(" · ");
  card.querySelector(".cflags").innerHTML = cardFlags(sm);
  // picture: the cached 3D one if there is one; else the quick 2D sketch now and the 3D one once it's drawn
  const box = card.querySelector(".thumb");
  const hit = e.local ? null : await getCard(cacheKey(e));
  if (hit && hit.thumb) { setThumb(box, hit.thumb); return; }
  const a = await analysis(e.key);
  if (!card.isConnected || a.error) return;
  drawThumb(box.querySelector("canvas"), a);
  const url = await thumb3d(a);
  if (!url) return;
  if (!e.local) putCard(cacheKey(e), { thumb: url });
  if (card.isConnected) setThumb(box, url);
}
function setThumb(box, url) {
  const img = new Image(); img.alt = ""; img.decoding = "async";
  img.onload = () => { box.innerHTML = ""; box.appendChild(img); };
  img.src = url;
}
// little notes on a card: what to know before placing it
function cardFlags(sm) {
  const f = [];
  const alts = window.AceBlueprint.altCheck(sm, game, myAlts());
  if (alts.missing.length) f.push(`<span class="flag warn" title="${esc(alts.missing.map((x) => x.name).join(", "))}">needs ${alts.missing.length} alt${alts.missing.length === 1 ? "" : "s"} you don't have</span>`);
  else if (alts.alts.length) f.push(`<span class="flag" title="${esc(alts.alts.map((x) => x.name).join(", "))}">${alts.alts.length} alternate${alts.alts.length === 1 ? "" : "s"}</span>`);
  if (sm.shards) f.push(`<span class="flag">${sm.shards} Power Shard${sm.shards === 1 ? "" : "s"}</span>`);
  if (sm.sloops) f.push(`<span class="flag">${sm.sloops} Somersloop${sm.sloops === 1 ? "" : "s"}</span>`);
  if (sm.belts) f.push(`<span class="flag warn">${sm.belts} slow belt${sm.belts === 1 ? "" : "s"}</span>`);
  if (stock && sm.cost.length && affordable(sm)) f.push(`<span class="flag good">we can afford it</span>`);
  return f.join("");
}

// "Makes" / "Uses" pickers list what the blueprints read so far make and need
let pickerItems = "";
function fillItemPickers() {
  const made = new Set(), used = new Set();
  sums.forEach((sm) => { if (!sm || sm.error) return; sm.outs.forEach((o) => made.add(o.name)); sm.ins.forEach((o) => used.add(o.name)); });
  if (filter.makes) made.add(filter.makes);
  if (filter.uses) used.add(filter.uses);
  const sig = [...made].sort().join("|") + "#" + [...used].sort().join("|");
  if (sig === pickerItems) return;
  pickerItems = sig;
  const opts = (set, none, cur) => `<option value="">${none}</option>` + [...set].sort().map((n) => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("");
  $("makes").innerHTML = opts(made, "Makes anything", filter.makes);
  $("uses").innerHTML = opts(used, "Uses anything", filter.uses);
}

function rgb(c) { const f = (v) => Math.round(Math.max(0, Math.min(1, v)) ** (1 / 2.2) * 255); return `rgb(${f(c.r)},${f(c.g)},${f(c.b)})`; }

// Top-down sketch for the card, drawn on a 2D canvas (no WebGL per card).
const KIND_FILL = { machine: "#e0b354", extractor: "#d98a4a", power: "#8b7bff", pole: "#8b7bff", storage: "#4ea8ff", logistics: "#45c58a", structure: "#3a3b48", other: "#9a98aa" };
const BELT_FILL = ["", "#c9c7d6", "#8fd16a", "#5aa9ff", "#b48cff", "#ff8a5c", "#ff5c8a"];
function drawThumb(cv, a) {
  const g = cv.getContext("2d"), W = cv.width, H = cv.height;
  g.fillStyle = "#101119"; g.fillRect(0, 0, W, H);
  const half = (a.designer.metres || 32) * 50;   // cm
  const s = Math.min(W, H) / (half * 2) * 0.92;
  const X = (x) => W / 2 + x * s, Y = (y) => H / 2 + y * s;
  g.strokeStyle = "rgba(255,255,255,.06)"; g.lineWidth = 1;
  for (let i = -half; i <= half; i += 800) { g.beginPath(); g.moveTo(X(i), Y(-half)); g.lineTo(X(i), Y(half)); g.stroke(); g.beginPath(); g.moveTo(X(-half), Y(i)); g.lineTo(X(half), Y(i)); g.stroke(); }
  const order = ["structure", "other", "pole", "storage", "logistics", "power", "extractor", "machine"];
  [...a.blocks].sort((p, q2) => order.indexOf(p.kind) - order.indexOf(q2.kind) || p.z - q2.z).forEach((b) => {
    g.save(); g.translate(X(b.x), Y(b.y)); g.rotate(b.yaw * Math.PI / 180);
    g.fillStyle = KIND_FILL[b.kind] || KIND_FILL.other;
    const w = b.s[0] * 100 * s, h = b.s[1] * 100 * s;
    g.fillRect(-w / 2, -h / 2, w, h);
    if (b.kind !== "structure") { g.strokeStyle = "rgba(0,0,0,.45)"; g.strokeRect(-w / 2, -h / 2, w, h); }
    g.restore();
  });
  g.lineCap = "round"; g.lineJoin = "round";
  a.belts.concat(a.pipes).forEach((l) => {
    g.strokeStyle = /Pipe/.test(l.cls) ? "#ff9b3d" : BELT_FILL[l.mk] || BELT_FILL[1];
    g.lineWidth = Math.max(1.5, 90 * s);
    g.beginPath(); l.pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.stroke();
  });
}

// ---------------- one blueprint ----------------
async function openDetail(key) {
  let e = entries().find((x) => x.key === key);
  if (!e && key.startsWith("server:")) { await loadServer(); e = entries().find((x) => x.key === key); }   // added since the page loaded
  $("list").hidden = true; $("detail").hidden = false;
  document.title = (e ? e.name : "Blueprint") + " · ACE blueprints";
  $("info").innerHTML = `<div class="empty">Reading the blueprint…</div>`;
  // a browser without WebGL (or with it switched off) can't draw the 3D preview: say so in the picture's place and
  // keep the rest of the page (costs, items/min, download) working, instead of stopping at "Reading the blueprint…"
  if (!viewer && !viewerFailed) {
    try { viewer = createViewer($("stage"), { onPick: showPick }); }
    catch (err) {
      viewerFailed = true; console.error(err);
      $("stage").innerHTML = `<div class="empty">This browser can't show the 3D preview (WebGL is off or not supported). Everything else on this page still works.</div>`;
    }
  }
  if (!e) { $("info").innerHTML = `<div class="empty">That blueprint isn't here any more. <a href="#">Back to the library</a></div>`; return; }
  const a = await analysis(key);
  if (location.hash !== "#bp=" + encodeURIComponent(key)) return;
  if (a.error) { $("info").innerHTML = `<div class="empty">Couldn't read this blueprint: ${esc(a.error)}</div>`; return; }
  if (viewer) viewer.show(a);
  setupCut(a);
  $("pick").hidden = true;
  renderInfo(e, a);
}

function renderInfo(e, a) {
  const have = (name) => (stock ? stock.get(name) || 0 : null);
  const costRows = a.cost.map((c) => {
    const h = have(c.name);
    const okc = h == null ? "" : h >= c.count ? "good" : "short";
    return `<tr><td>${esc(c.name)}</td><td class="n">${num(c.count, 0)}</td>${stock ? `<td class="n ${okc}">${num(h, 0)}</td>` : ""}</tr>`;
  }).join("");
  const enough = stock ? a.cost.every((c) => (have(c.name) || 0) >= c.count) : null;
  const flowRows = (l, sign) => l.map((x) => `<div class="row"><span>${esc(x.name)}</span><span class="r ${sign}">${sign === "neg" ? "" : "+"}${num(x.net)} ${x.liquid ? "m³" : ""}/min</span></div>`).join("");
  const mach = a.machines.map((m, i) => `<div class="row click" data-m="${i}"><span>${esc(m.name)}<div class="note" style="margin:0">${m.recipe ? esc(m.recipe) : "No recipe set"}</div></span><span class="r">${num(m.clock * 100, 1)}%${m.boost > 1 ? " ✦" : ""}</span></div>`).join("");
  $("info").innerHTML = `
    <div class="dhead">
      <span class="swatch big" style="${a.color ? "background:" + rgb(a.color) : ""}"></span>
      <div><h2>${esc(e.name)}</h2>
      <div class="cmeta"><span class="tag">Mk.${a.designer.mk} designer · ${a.designer.metres} m</span>${e.local ? `<span class="tag warn">Only on this computer</span>` : ""}${e.by ? `<span>by ${esc(e.by)}</span>` : a.by.length ? `<span>last edited by ${esc(a.by.join(", "))}</span>` : ""}${e.added ? `<span>${ago(e.added)}</span>` : ""}</div></div>
    </div>
    ${a.description ? `<p class="desc">${esc(a.description)}</p>` : ""}
    ${e.note ? `<p class="desc note2">${esc(e.note)}</p>` : ""}
    ${e.tags.length ? `<div class="ctags">${e.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}
    <div class="actions">
      <button class="btn primary" id="dl">Download</button>
      ${e.local ? `<button class="btn" id="up" ${server.ok ? "" : "disabled title=\"The server isn't sharing blueprints right now\""}>Put on the server</button><button class="btn ghost" id="forget">Remove from this page</button>`
        : `<button class="btn" id="fit">Will it fit?</button><button class="btn ghost" id="link">Copy link</button><button class="btn" id="edit">Edit tags and note</button><button class="btn ghost" id="newver">Upload new version</button><button class="btn ghost danger" id="del">Delete</button>`}
      <button class="btn ghost" id="cmp">Compare with…</button>
    </div>
    ${placeCheck(a)}
    <div class="kpis">
      <div class="kpi"><b>${num(a.buildings.filter((b) => b.kind === "machine").reduce((s, b) => s + b.count, 0), 0)}</b><span>Machines</span></div>
      <div class="kpi"><b>${a.power ? num(a.power) + " MW" : a.generates ? "+" + num(a.generates) + " MW" : "–"}</b><span>${a.generates && !a.power ? "Makes power" : "Power at these clocks"}</span></div>
    </div>
    <h3>Costs to place</h3>
    ${a.cost.length ? `<table class="t"><tr><th>Item</th><th class="n">Needs</th>${stock ? `<th class="n">We have</th>` : ""}</tr>${costRows}</table>
      ${stock ? `<p class="note">${enough ? "The server's storage has enough to place this." : "Not enough in the server's storage yet (Dimensional Depot + boxes)."}</p>` : ""}` : `<div class="empty">No cost saved in the file.</div>`}
    <h3>Feed it</h3>${a.ins.length ? flowRows(a.ins, "neg") : `<div class="empty">Nothing goes in${a.machines.length ? "" : " (no machines)"}.</div>`}
    <h3>Get out</h3>${a.outs.length ? flowRows(a.outs, "pos") : `<div class="empty">Nothing comes out.</div>`}
    ${a.inside.length ? `<p class="note">Made and used up inside: ${a.inside.map((x) => `${num(x.made)} ${esc(x.name)}`).join(", ")} per minute.</p>` : ""}
    <p class="note">Per minute at each machine's clock speed.</p>
    <h3>Belts and pipes</h3>${beltCheck(a)}
    ${a.machines.length ? `<h3>Machines</h3>${mach}` : ""}
    <h3>Everything in it</h3>${a.buildings.map((b) => `<div class="row"><span>${esc(b.name)}</span><span class="r">${num(b.count, 0)}</span></div>`).join("")}
    ${e.versions ? `<h3>Older versions</h3><div id="vers"><div class="note">Loading…</div></div>` : ""}
    ${e.local ? "" : `<p class="note">${server.restartNeeded ? "New blueprints show in the game's build menu after the server restarts, under Undefined until someone files them in a category." : ""}</p>`}`;
  $("dl").onclick = () => download(e);
  if ($("up")) $("up").onclick = () => openUpload(e.name);
  if ($("forget")) $("forget").onclick = () => { local.delete(e.name); parsed.delete(e.key); location.hash = ""; };
  if ($("edit")) $("edit").onclick = () => openMeta(e);
  if ($("del")) $("del").onclick = () => removeServer(e);
  if ($("fit")) $("fit").onclick = () => { location.href = MAP_URL + "?fit=" + encodeURIComponent(e.name); };
  if ($("link")) $("link").onclick = () => copy(location.href.split("#")[0] + "#bp=" + encodeURIComponent(e.key), "Link copied. Anyone with it opens this blueprint.");
  $("cmp").onclick = () => openCompare(e.key);
  if ($("newver")) $("newver").onclick = () => { pendingVersion = e; $("file").click(); };
  if (e.versions) loadVersions(e, a);
  $("info").querySelectorAll("[data-m]").forEach((r) => (r.onclick = () => showPick({ ...a.machines[+r.dataset.m], kind: "machine", machine: a.machines[+r.dataset.m] })));
}

// floor cut slider: only for builds taller than one floor; 100 = no cut
let cutRange = null;
function setupCut(a) {
  const lo = a.bounds ? a.bounds.min[2] : 0, hi = a.bounds ? a.bounds.max[2] + 400 : 0;
  cutRange = hi - lo > 900 ? [lo, hi] : null;
  $("vcut-l").hidden = !cutRange;
  $("vcut").value = 100;
  setCut();
}
function setCut() {
  const v = +$("vcut").value;
  if (!cutRange || v >= 100) { $("vcut-v").textContent = "off"; viewer && viewer.setCut(null); return; }
  const cm = cutRange[0] + (cutRange[1] - cutRange[0]) * v / 100;
  $("vcut-v").textContent = num(cm / 100, 0) + " m";
  viewer && viewer.setCut(cm);
}

function showPick(d) {
  const p = $("pick");
  if (!d) { p.hidden = true; return; }
  const a = parsed.get(decodeURIComponent(location.hash.slice(4)));
  const m = d.machine || (a && a.machines.find((x) => Math.abs(x.x - d.x) < 1 && Math.abs(x.y - d.y) < 1 && Math.abs(x.z - d.z) < 1));
  const name = m ? m.name : d.pts ? (/Pipe/.test(d.cls) ? "Pipeline" : `Belt Mk.${d.mk}`) : (game.buildings[d.cls] || [d.cls])[0];
  p.hidden = false;
  p.innerHTML = `<b>${esc(name)}</b>` + (m && m.recipe ? `<div>${esc(m.recipe)} at ${num(m.clock * 100, 1)}%</div>
      <div class="note" style="margin:4px 0 0">In: ${m.ins.map((x) => `${num(x.perMin)} ${esc(x.item)}`).join(", ") || "–"}<br>Out: ${m.outs.map((x) => `${num(x.perMin)} ${esc(x.item)}`).join(", ")}</div>`
    : d.rate ? `<div>${d.rate} items/min</div>` : "");
}

// ---------------- chains: how many of each blueprint for a target rate ----------------
// Each blueprint is a vector of net items/min. Start with "need <rate> of <item>", then keep covering the biggest
// shortfall with the blueprint that makes most of it, until only things no blueprint makes are left (you feed those).
function planChain(targetName, rate, list) {
  const bal = new Map([[targetName, -rate]]), copies = new Map();
  const vec = (a) => a.outs.map((o) => [o.name, o.net]).concat(a.ins.map((o) => [o.name, o.net]));
  const makers = (item) => list.filter((x) => x.a.outs.some((o) => o.name === item)).sort((p, q2) => q2.a.outs.find((o) => o.name === item).net - p.a.outs.find((o) => o.name === item).net);
  for (let i = 0; i < 200; i++) {
    const short = [...bal.entries()].filter(([it, v]) => v < -1e-6 && makers(it).length).sort((p, q2) => p[1] - q2[1])[0];
    if (!short) break;
    const [item, v] = short, m = makers(item)[0], out = m.a.outs.find((o) => o.name === item).net;
    const k = -v / out;
    copies.set(m.name, (copies.get(m.name) || 0) + k);
    vec(m.a).forEach(([it, n]) => bal.set(it, (bal.get(it) || 0) + n * k));
  }
  const feed = [...bal.entries()].filter(([, v]) => v < -1e-6).map(([n, v]) => ({ name: n, perMin: -v })).sort((p, q2) => q2.perMin - p.perMin);
  const extra = [...bal.entries()].filter(([n, v]) => v > 1e-6 && n !== targetName).map(([n, v]) => ({ name: n, perMin: v })).sort((p, q2) => q2.perMin - p.perMin);
  return { copies: [...copies.entries()].map(([name, k]) => ({ name, k })), feed, extra, ok: (bal.get(targetName) || 0) > -1e-6 };
}
async function openChain() {
  const d = $("dlg");
  d.innerHTML = `<form method="dialog" class="form wide"><h2>Plan a chain</h2><div class="note">Reading every blueprint…</div></form>`;
  d.showModal();
  const list = [];
  for (const e of entries()) { const a = await analysis(e.key); if (!a.error && (a.outs.length || a.ins.length)) list.push({ name: e.name, a }); }
  const items = [...new Set(list.flatMap((x) => x.a.outs.map((o) => o.name)))].sort();
  if (!items.length) { d.querySelector(".note").textContent = "None of the blueprints make anything yet (no machines with recipes)."; return; }
  const pickSet = new Set(list.map((x) => x.name));
  d.innerHTML = `<form method="dialog" class="form wide">
    <h2>Plan a chain</h2>
    <p class="note">Pick what you want and how fast. It links blueprints that feed each other and says how many of each to place.</p>
    <div class="bar"><select id="c-item">${items.map((i) => `<option>${esc(i)}</option>`).join("")}</select>
      <input id="c-rate" class="q" type="number" min="1" step="1" value="60" style="flex:0 0 110px"> <span class="note">per minute</span></div>
    <details><summary class="note">Blueprints to use (${list.length})</summary><div class="chips">${list.map((x) => `<label class="chip on"><input type="checkbox" data-c="${esc(x.name)}" checked hidden>${esc(x.name)}</label>`).join("")}</div></details>
    <div id="c-out"></div>
    <div class="actions"><button class="btn ghost" value="close">Close</button></div>
  </form>`;
  const run = () => {
    const use = list.filter((x) => pickSet.has(x.name));
    const r = planChain($("c-item").value, Math.max(0, +$("c-rate").value || 0), use);
    $("c-out").innerHTML = `<h3>Place</h3>` + (r.copies.length ? `<table class="t"><tr><th>Blueprint</th><th class="n">Exactly</th><th class="n">Place</th></tr>${r.copies.map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${num(c.k, 2)}</td><td class="n"><b>${Math.ceil(c.k - 1e-6)}</b></td></tr>`).join("")}</table>
      <p class="note">"Exactly" is the copies at full speed; underclock the last one to match.</p>` : `<div class="note">No blueprint makes that.</div>`)
      + `<h3>You feed in</h3>` + (r.feed.length ? r.feed.map((x) => `<div class="row"><span>${esc(x.name)}</span><span class="r neg">${num(x.perMin)}/min</span></div>`).join("") : `<div class="note">Nothing.</div>`)
      + (r.extra.length ? `<h3>Left over</h3>` + r.extra.map((x) => `<div class="row"><span>${esc(x.name)}</span><span class="r pos">+${num(x.perMin)}/min</span></div>`).join("") : "");
  };
  $("c-item").onchange = run; $("c-rate").oninput = run;
  d.querySelectorAll("[data-c]").forEach((c) => (c.onchange = () => { c.parentElement.classList.toggle("on", c.checked); c.checked ? pickSet.add(c.dataset.c) : pickSet.delete(c.dataset.c); run(); }));
  run();
}

// ---------------- download (both files in one zip) ----------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {               // stored (no compression): .sbp is already compressed
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  files.forEach(({ name, data }) => {
    const n = enc.encode(name), d = new Uint8Array(data), crc = crc32(d);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true);
    h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    parts.push(h, n, d);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true);
    c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, off, true);
    central.push(c, n);
    off += 30 + n.length + d.length;
  });
  const size = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}
async function download(e) {
  try {
    const f = await files(e.key);
    const blob = zip([{ name: e.name + ".sbp", data: f.sbp }, { name: e.name + ".sbpcfg", data: f.cfg }]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = e.name + ".zip";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Unzip both files into %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\<your world>, then load the world.");
  } catch (err) { toast("Download failed: " + err.message, true); }
}

// ---------------- adding files ----------------
async function addFiles(list) {
  const byBase = new Map();
  [...list].forEach((f) => {
    const m = /^(.*)\.(sbp|sbpcfg)$/i.exec(f.name);
    if (!m) return;
    const k = m[1]; if (!byBase.has(k)) byBase.set(k, {});
    byBase.get(k)[m[2].toLowerCase()] = f;
  });
  if (!byBase.size) { toast("Pick a blueprint's .sbp and .sbpcfg files.", true); pendingVersion = null; return; }
  if (pendingVersion) {
    const target = pendingVersion; pendingVersion = null;
    const p = [...byBase.values()][0];
    if (byBase.size !== 1 || !p.sbp || !p.sbpcfg) { toast("Pick one blueprint: its .sbp and .sbpcfg together.", true); return; }
    const [sbp, cfg] = await Promise.all([p.sbp.arrayBuffer(), p.sbpcfg.arrayBuffer()]);
    try { window.AceSFP.parseBlueprint(target.name, sbp.slice(0), cfg.slice(0)); } catch (err) { toast("That isn't a blueprint the page can read.", true); return; }
    try {
      await sendUpload({ name: target.name, by: target.by, tags: target.tags.join(","), note: target.note, sbp, cfg, overwrite: true });
      parsed.delete(target.key); await loadServer(); route();
      toast("New version uploaded. The old one is kept under Older versions.");
    } catch (err) { toast("Upload failed: " + err.message, true); }
    return;
  }
  const added = [];
  for (const [name, p] of byBase) {
    if (!p.sbp || !p.sbpcfg) { toast(`${name}: needs both ${name}.sbp and ${name}.sbpcfg (they sit side by side in the blueprints folder).`, true); continue; }
    if (p.sbp.size > 4 * 1024 * 1024 || p.sbpcfg.size > 65536) { toast(`${name} is too big to share (4 MB max).`, true); continue; }
    const [sbp, cfg] = await Promise.all([p.sbp.arrayBuffer(), p.sbpcfg.arrayBuffer()]);
    local.set(name, { sbp, cfg, added: Date.now() / 1000 });
    parsed.delete("local:" + name);
    const a = await analysis("local:" + name);
    if (a.error) { local.delete(name); parsed.delete("local:" + name); toast(`${name} isn't a blueprint the page can read (${a.error}).`, true); continue; }
    added.push(name);
  }
  if (added.length === 1) location.hash = "#bp=" + encodeURIComponent("local:" + added[0]);
  else { location.hash = ""; route(); }
  if (added.length) toast(added.length === 1 ? `Opened ${added[0]}. Press "Put on the server" to share it.` : `Opened ${added.length} blueprints.`);
}

function tagList(s) { return [...new Set(String(s || "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 8).map((t) => t.slice(0, 24)); }

function openUpload(name) {
  const f = local.get(name);
  const d = $("dlg");
  d.innerHTML = `<form method="dialog" class="form">
    <h2>Put on the server</h2>
    <p class="note">Everyone on ${esc(server.session || "the server")} can place it once the server restarts. It lands under Undefined in the build menu.</p>
    <label>Name<input id="f-name" maxlength="64" value="${esc(name)}" required></label>
    <label>Your name<input id="f-by" maxlength="32" value="${esc(localStorage.getItem(NAME_KEY) || "")}" placeholder="So people know who made it"></label>
    <label>Tags<input id="f-tags" maxlength="200" placeholder="screws, starter, tier 2"></label>
    <label>Note<textarea id="f-note" maxlength="500" rows="3" placeholder="What it needs, how to hook it up"></textarea></label>
    <div class="err" id="f-err"></div>
    <div class="actions"><button class="btn primary" id="f-go" value="go">Upload</button><button class="btn ghost" value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  d.showModal();
  $("f-go").onclick = async (ev) => {
    ev.preventDefault();
    const nn = $("f-name").value.trim();
    if (!nn || BAD_NAME.test(nn)) { $("f-err").textContent = "Names can't be empty or use \\ / : * ? \" < > |"; return; }
    localStorage.setItem(NAME_KEY, $("f-by").value.trim());
    $("f-go").disabled = true; $("f-err").textContent = "";
    try {
      const j = await sendUpload({ name: nn, by: $("f-by").value.trim(), tags: tagList($("f-tags").value).join(","), note: $("f-note").value.trim(),
        sbp: f.sbp, cfg: f.cfg, overwrite: $("f-over") && $("f-over").checked });
      local.delete(name); parsed.delete("local:" + name); parsed.delete("server:" + (j.name || nn));
      d.close();
      await loadServer();
      location.hash = "#bp=" + encodeURIComponent("server:" + (j.name || nn));
      toast("Uploaded. It shows in game after the next server restart.");
    } catch (err) {
      $("f-err").innerHTML = esc(err.message) + (err.status === 409 ? `<label class="inline"><input type="checkbox" id="f-over"> Replace it (the old one is kept as an older version)</label>` : "");
      $("f-go").disabled = false;
    }
  };
}

async function sendUpload({ name, by, tags, note, sbp, cfg, overwrite }) {
  const fd = new FormData();
  fd.append("name", name); fd.append("by", by || ""); fd.append("tags", tags || ""); fd.append("note", note || "");
  if (overwrite) fd.append("overwrite", "1");
  fd.append("sbp", new Blob([sbp]), name + ".sbp"); fd.append("sbpcfg", new Blob([cfg]), name + ".sbpcfg");
  const r = await fetch(API + "/api/blueprints/upload", { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw Object.assign(new Error(j.error || (r.status === 429 ? "Too many uploads, try again in a bit." : r.status === 409 ? "A blueprint with that name is already on the server." : "HTTP " + r.status)), { status: r.status });
  return j;
}

// ---------------- versions ----------------
async function loadVersions(e, now) {
  let list = [];
  try { list = (await getJSON(`${API}/api/blueprints/versions?name=${encodeURIComponent(e.name)}`)).versions || []; } catch (err) { /* old mod */ }
  const box = $("vers"); if (!box) return;
  box.innerHTML = list.length ? list.map((v, i) => `<div class="row click" data-v="${v.at}"><span>Version from ${new Date(v.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}${v.by ? ` <span class="note">by ${esc(v.by)}</span>` : ""}</span><span class="r">What changed ›</span></div>`).join("")
    : `<div class="note">No older versions kept.</div>`;
  box.querySelectorAll("[data-v]").forEach((r) => (r.onclick = async () => {
    const old = await analysis(`version:${r.dataset.v}:${e.name}`);
    if (old.error) { toast("Couldn't read that version: " + old.error, true); return; }
    showDiff(e, old, now, +r.dataset.v);
  }));
}
function diffRows(a, b, key, label, heads = ["Then", "Now"]) {   // a = old list, b = new list of {name, [key]}
  const m = new Map();
  a.forEach((x) => m.set(x.name, [x[key], 0]));
  b.forEach((x) => m.set(x.name, [(m.get(x.name) || [0])[0], x[key]]));
  const rows = [...m.entries()].filter(([, [o, n]]) => Math.abs((n || 0) - (o || 0)) > 1e-6)
    .map(([name, [o, n]]) => `<tr><td>${esc(name)}</td><td class="n">${num(o || 0)}</td><td class="n">${num(n || 0)}</td><td class="n ${(n || 0) > (o || 0) ? "good" : "short"}">${(n || 0) > (o || 0) ? "+" : ""}${num((n || 0) - (o || 0))}</td></tr>`);
  return `<h3>${label}</h3>` + (rows.length ? `<table class="t"><tr><th></th><th class="n">${esc(heads[0])}</th><th class="n">${esc(heads[1])}</th><th class="n">Change</th></tr>${rows.join("")}</table>` : `<div class="note">No change.</div>`);
}
function showDiff(e, old, now, at) {
  const d = $("dlg");
  const flows = (x) => x.outs.map((o) => ({ name: o.name, net: o.net })).concat(x.ins.map((o) => ({ name: o.name + " (in)", net: -o.net })));
  d.innerHTML = `<form method="dialog" class="form wide">
    <h2>${esc(e.name)}: what changed</h2>
    <p class="note">From the version of ${new Date(at * 1000).toLocaleString()} to the one on the server now.</p>
    ${diffRows(old.buildings, now.buildings, "count", "Buildings")}
    ${diffRows(flows(old), flows(now), "net", "Per minute")}
    ${diffRows(old.cost, now.cost, "count", "Cost")}
    <div class="actions"><a class="btn" href="${fileUrl(e.name, "sbp", at)}" download="${esc(e.name)}.sbp">Old .sbp</a><a class="btn" href="${fileUrl(e.name, "sbpcfg", at)}" download="${esc(e.name)}.sbpcfg">Old .sbpcfg</a><button class="btn ghost" value="close">Close</button></div>
  </form>`;
  d.showModal();
}

function openMeta(e) {
  const d = $("dlg");
  d.innerHTML = `<form method="dialog" class="form">
    <h2>${esc(e.name)}</h2>
    <label>Made by<input id="m-by" maxlength="32" value="${esc(e.by)}"></label>
    <label>Tags<input id="m-tags" maxlength="200" value="${esc(e.tags.join(", "))}"></label>
    <label>Note<textarea id="m-note" maxlength="500" rows="3">${esc(e.note)}</textarea></label>
    <div class="err" id="m-err"></div>
    <div class="actions"><button class="btn primary" id="m-go" value="go">Save</button><button class="btn ghost" value="cancel" formnovalidate>Cancel</button></div>
  </form>`;
  d.showModal();
  $("m-go").onclick = async (ev) => {
    ev.preventDefault();
    try {
      const r = await fetch(API + "/api/blueprints/meta", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: e.name, by: $("m-by").value.trim(), tags: tagList($("m-tags").value), note: $("m-note").value.trim() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "HTTP " + r.status);
      d.close(); await loadServer(); route();
    } catch (err) { $("m-err").textContent = err.message; }
  };
}

async function removeServer(e) {
  if (!confirm(`Delete ${e.name} from the server? It's kept in a deleted folder on the server, so it can be brought back.`)) return;
  try {
    const r = await fetch(API + "/api/blueprints/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: e.name }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || "HTTP " + r.status);
    parsed.delete(e.key); await loadServer(); location.hash = "";
    toast("Deleted.");
  } catch (err) { toast("Couldn't delete: " + err.message, true); }
}

// ---------------- before you place it: alternates, shards, Somersloops ----------------
function placeCheck(a) {
  const mine = myAlts();
  const alts = window.AceBlueprint.altCheck(a, game, mine);
  const rows = [];
  if (alts.alts.length) {
    rows.push(`<div class="row"><span>Alternate recipes</span><span class="r">${alts.alts.map((x) => `<span class="tag ${x.have === false ? "warn" : x.have ? "okt" : ""}" title="${x.have === false ? "You haven't ticked this one as unlocked" : x.have ? "You have it" : ""}">${esc(x.name)}</span>`).join(" ")}</span></div>`);
  }
  if (a.shards) rows.push(`<div class="row"><span>Power Shards to put in</span><span class="r">${a.shards}</span></div>`);
  if (a.sloops) rows.push(`<div class="row"><span>Somersloops to put in</span><span class="r">${a.sloops}</span></div>`);
  const noRecipe = a.machines.filter((m) => m.noRecipe).length;
  if (noRecipe) rows.push(`<div class="row"><span>Machines with no recipe set</span><span class="r">${noRecipe}</span></div>`);
  if (!rows.length) return "";
  const notes = [];
  if (alts.alts.length && !mine) notes.push(`Tick the alternates you've unlocked on the <a href="${RECIPE_URL}">Recipes</a> page (My recipes) and this says which ones you're missing.`);
  else if (alts.missing.length) notes.push(`You haven't unlocked ${alts.missing.length === 1 ? "that alternate" : `${alts.missing.length} of these`} yet (going by your ticks on the Recipes page), so those machines will sit idle.`);
  if (a.shards || a.sloops) notes.push("Shards and Somersloops aren't in the build cost: the game places the machines at 100 % and empty, so slot them in by hand.");
  return `<h3>Before you place it</h3>${rows.join("")}${notes.map((n) => `<p class="note">${n}</p>`).join("")}`;
}

// ---------------- belts and pipes that can't keep up ----------------
function beltCheck(a) {
  const list = window.AceBlueprint.flowChecks(a);
  const fastest = a.belts.filter((b) => !/Lift|Railroad|Hypertube/.test(b.cls)).reduce((m, b) => Math.max(m, b.mk || 0), 0);
  if (!a.belts.length && !a.pipes.length) return `<div class="note">No belts or pipes in it.</div>`;
  if (!list.length) return `<p class="note">Every belt and pipe next to a machine is fast enough for it${fastest ? ` (fastest belt Mk.${fastest})` : ""}. Splitters, mergers and belt-to-belt joins aren't followed, so check long shared lines by eye.</p>`;
  return list.map((x) => `<div class="row warnrow"><span>${x.kind === "pipe" ? `Pipe Mk.${x.mk || 1} (${num(x.rate, 0)} m³/min)` : `Belt Mk.${x.mk} (${num(x.rate, 0)}/min)`}
      <div class="note" style="margin:0">${x.side === "in" ? `feeds ${esc(x.machine)}, which needs ${num(x.need)}${x.item ? " " + esc(x.item) : ""}/min${x.item ? "" : " on its slowest input"}` : `${x.kind === "pipe" ? "at" : "out of"} ${esc(x.machine)}: ${num(x.need)} ${esc(x.item)}/min`}</div></span>
      <span class="r neg">${num(x.need - x.rate)} short</span></div>`).join("")
    + `<p class="note">Going by where each belt starts and ends: an upgrade to the next mark fixes most of these. Splitters and mergers aren't followed.</p>`;
}

// ---------------- compare any two ----------------
async function openCompare(firstKey) {
  const all = entries();
  if (all.length < 2) { toast("Add a second blueprint to compare with.", true); return; }
  const d = $("dlg");
  const opt = (sel) => all.map((e) => `<option value="${esc(e.key)}" ${e.key === sel ? "selected" : ""}>${esc(e.name)}</option>`).join("");
  const second = (all.find((e) => e.key !== firstKey) || all[0]).key;
  d.innerHTML = `<form method="dialog" class="form wide">
    <h2>Compare two blueprints</h2>
    <div class="bar"><select id="cA">${opt(firstKey || all[0].key)}</select><span class="note">with</span><select id="cB">${opt(second)}</select></div>
    <div id="cOut"><div class="note">Reading…</div></div>
    <div class="actions"><button class="btn ghost" value="close">Close</button></div>
  </form>`;
  d.showModal();
  const run = async () => {
    const ka = $("cA").value, kb = $("cB").value;
    const [A, B] = await Promise.all([analysis(ka), analysis(kb)]);
    if (!d.open || ka !== $("cA").value || kb !== $("cB").value) return;
    if (A.error || B.error) { $("cOut").innerHTML = `<div class="note">Couldn't read ${esc(A.error ? ka : kb)}.</div>`; return; }
    const nA = all.find((e) => e.key === ka).name, nB = all.find((e) => e.key === kb).name;
    const mach = (x) => x.buildings.filter((b) => b.kind === "machine").reduce((s, b) => s + b.count, 0);
    const kp = [
      { name: "Machines", A: mach(A), B: mach(B) }, { name: "Power (MW)", A: A.power - A.generates, B: B.power - B.generates },
      { name: "Designer (m)", A: A.designer.metres, B: B.designer.metres }, { name: "Power Shards", A: A.shards, B: B.shards },
      { name: "Somersloops", A: A.sloops, B: B.sloops }, { name: "Items to place", A: A.cost.reduce((s, c) => s + c.count, 0), B: B.cost.reduce((s, c) => s + c.count, 0) },
    ];
    const flows = (x) => x.outs.map((o) => ({ name: o.name, net: o.net })).concat(x.ins.map((o) => ({ name: o.name + " (in)", net: -o.net })));
    const heads = [nA.length > 18 ? nA.slice(0, 17) + "…" : nA, nB.length > 18 ? nB.slice(0, 17) + "…" : nB];
    $("cOut").innerHTML = `<h3>At a glance</h3><table class="t"><tr><th></th><th class="n">${esc(heads[0])}</th><th class="n">${esc(heads[1])}</th></tr>
      ${kp.map((k) => `<tr><td>${k.name}</td><td class="n">${num(k.A)}</td><td class="n">${num(k.B)}</td></tr>`).join("")}</table>
      ${diffRows(flows(A), flows(B), "net", "Per minute", heads)}${diffRows(A.cost, B.cost, "count", "Cost", heads)}${diffRows(A.buildings, B.buildings, "count", "Buildings", heads)}`;
  };
  $("cA").onchange = run; $("cB").onchange = run;
  run();
}

// ---------------- download everything shown (a tag = a set) ----------------
async function downloadShown() {
  const list = shownNow.slice();
  if (!list.length) return;
  if (list.length > 40 && !confirm(`Download all ${list.length} blueprints in one zip?`)) return;
  $("dlall").disabled = true;
  const out = [];
  try {
    for (const e of list) {
      $("reading").textContent = `Packing ${out.length / 2 + 1} of ${list.length}…`;
      const f = await files(e.key);
      out.push({ name: e.name + ".sbp", data: f.sbp }, { name: e.name + ".sbpcfg", data: f.cfg });
    }
    const label = filter.tag ? filter.tag : filter.makes ? filter.makes : "ACE blueprints";
    const url = URL.createObjectURL(zip(out));
    const link = Object.assign(document.createElement("a"), { href: url, download: label.replace(/[\\/:*?"<>|]/g, "") + ".zip" });
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast(`Unzip into ${FOLDER}\\<your world> (both files of each blueprint side by side).`);
  } catch (err) { toast("Couldn't pack them: " + err.message, true); }
  finally { $("reading").textContent = ""; $("dlall").disabled = false; }
}

// ---------------- Bin: deleted blueprints, with Restore (needs the mod's /deleted + /restore routes) ----------------
async function probeBin() {
  try { const r = await fetch(API + "/api/blueprints/deleted", { cache: "no-store" }); binOk = r.ok; } catch (e) { binOk = false; }
}
async function openBin() {
  const d = $("dlg");
  d.innerHTML = `<form method="dialog" class="form wide"><h2>Bin</h2><div id="binOut" class="note">Loading…</div>
    <div class="actions"><button class="btn ghost" value="close">Close</button></div></form>`;
  d.showModal();
  let list = [];
  try { list = (await getJSON(API + "/api/blueprints/deleted")).deleted || []; } catch (e) { $("binOut").textContent = "Couldn't load the bin."; return; }
  $("binOut").outerHTML = list.length ? `<p class="note">Deleted blueprints are never really removed. Restore puts one back in the library (and in the game after the next restart).</p>
    <div>${list.map((x) => `<div class="row"><span>${esc(x.name)}<div class="note" style="margin:0">deleted ${ago(x.at)}${x.by ? " · made by " + esc(x.by) : ""}</div></span><span class="r"><button class="btn small" data-r="${esc(x.name)}" data-at="${x.at}">Restore</button></span></div>`).join("")}</div>`
    : `<div class="note">Nothing in the bin.</div>`;
  d.querySelectorAll("[data-r]").forEach((b) => (b.onclick = async (ev) => {
    ev.preventDefault(); b.disabled = true;
    try {
      const r = await fetch(API + "/api/blueprints/restore", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: b.dataset.r, at: +b.dataset.at }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || "HTTP " + r.status);
      b.closest(".row").remove();
      await loadServer(); renderList();
      toast(`${j.name || b.dataset.r} is back.`);
    } catch (err) { b.disabled = false; toast("Couldn't restore: " + err.message, true); }
  }));
}

async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch (e) { prompt("Copy this:", text); }
}

let toastT = 0;
function toast(msg, bad) {
  const t = $("toast"); t.textContent = msg; t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = "toast"), bad ? 7000 : 5000);
}

// ---------------- routing + events ----------------
function route() {
  const h = location.hash;
  if (h.startsWith("#bp=")) { openDetail(decodeURIComponent(h.slice(4))); return; }
  $("detail").hidden = true; $("list").hidden = false;
  document.title = "Blueprints · ACE Satisfactory";
  renderList();
}
addEventListener("hashchange", route);
$("q").oninput = () => { filter.text = $("q").value.trim(); renderList(); };
$("sort").onchange = () => { filter.sort = $("sort").value; renderList(); };
$("makes").onchange = () => { filter.makes = $("makes").value; renderList(); };
$("uses").onchange = () => { filter.uses = $("uses").value; renderList(); };
$("afford").onchange = () => { filter.afford = $("afford").checked; renderList(); };
$("canbuild").onchange = () => {
  filter.canbuild = $("canbuild").checked;
  if (filter.canbuild && !myAlts()) toast("Tick the alternates you have on the Recipes page (My recipes) first.", true);
  renderList();
};
$("compare").onclick = () => openCompare("");
$("dlall").onclick = () => downloadShown();
$("bin").onclick = () => openBin();
$("copypath").onclick = () => copy(FOLDER, "Folder path copied. Paste it in File Explorer's address bar, then open your world's folder.");
$("vframe").onclick = () => { const on = !$("vframe").classList.contains("on"); $("vframe").classList.toggle("on", on); viewer && viewer.setFrame(on); };
$("vcut").oninput = () => setCut();
$("mk").onchange = () => { filter.mk = +$("mk").value; renderList(); };
$("tags").onclick = (e) => { const b = e.target.closest("[data-tag]"); if (b) { filter.tag = b.dataset.tag; renderList(); } };
$("add").onclick = () => { pendingVersion = null; $("file").click(); };
$("chain").onclick = () => openChain();
$("file").onchange = () => { addFiles($("file").files); $("file").value = ""; };
$("back").onclick = (e) => { e.preventDefault(); location.hash = ""; };
$("v3d").onclick = () => { viewer && viewer.setTop(false); $("v3d").classList.add("on"); $("vtop").classList.remove("on"); };
$("vtop").onclick = () => { viewer && viewer.setTop(true); $("vtop").classList.add("on"); $("v3d").classList.remove("on"); };
$("vreset").onclick = () => { const a = parsed.get(decodeURIComponent(location.hash.slice(4))); viewer && a && viewer.reset(a); };
let dragDepth = 0;
addEventListener("dragenter", (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { dragDepth++; $("drop").hidden = false; } });
addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("drop").hidden = true; } });
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => { e.preventDefault(); dragDepth = 0; $("drop").hidden = true; if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files); });

(async () => {
  try { game = await getJSON(new URL("game.json", import.meta.url).href); } catch (e) { /* names fall back to class names */ }
  await loadServer();
  route();
  // forget cached cards of blueprints that are gone or were replaced, and see if the mod has the Bin routes
  if (server.ok) prune(new Set(entries().filter((e) => !e.local).map(cacheKey)));
  probeBin().then(() => { if (binOk && !$("list").hidden) renderList(); });
  loadStock().then(() => { if (stock) route(); });
})();
