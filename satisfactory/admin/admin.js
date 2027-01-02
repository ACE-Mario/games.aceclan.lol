// Loser Inc admin page: give items, teleport pioneers, noclip / collect everything, take down builds, and the admin log,
// for ACE's Satisfactory server.
//
// Served by the server's ACE Stats mod at map.aceclan.lol/admin (it fetches admin/shell.html from games.aceclan.lol),
// and also works at games.aceclan.lol/satisfactory/admin/, talking to map.aceclan.lol across sites.
//
// Layout: a Pioneers bar that stays on top (refreshes itself every 10 s; picking one pioneer opens their card with
// where they are + noclip + collect everything), then four tabs: Give items, Teleport, Take down a build, Admin log.
//
// Server routes (all need the header X-Ace-Key: <admin key>):
//   ACE Stats 1.4:
//   GET  /api/admin/check     -> {ok}
//   GET  /api/admin/players   -> {ok, players:[{name, online, x, y, z}]}
//   GET  /api/admin/items     -> {ok, items:[{name, path}]}            (unsorted)
//   POST /api/admin/give      {player | "*", item: path, amount 1..1000}
//                             -> {ok, player, item, toInventory, toCrate} or for "*" {ok, item, results:[{player, ok, toInventory, toCrate, error}]}
//   POST /api/admin/teleport  {player | "*", x, y[, z]} or {player | "*", to: name} -> {ok, msg | error}
//   GET  /api/admin/log       -> {ok, log:[{at, action, player, item, count, result}]}   (newest first, last 100)
//   ACE Stats 1.5 (used by the PC's Insert / F9 keys until now; CHECK the body shapes against ROUTES.md on the PC):
//   POST /api/admin/noclip     {player, on: true|false}  -> {ok, msg | error}
//   POST /api/admin/collectall {player, dryRun: true}    -> {ok, msg, ...counts}   what it WOULD pick up
//                              {player}                  -> {ok, msg, ...counts}   picks it all up (saves first)
//   ACE Stats 1.7.1:
//   /api/admin/area/*         -> take down a build by drawing a box (area.js has the details)
// A refused key is a 401 {ok:false, error}. There is no lockout: a wrong key just says so (owner's rule, Dec 26).
// A route the installed mod doesn't have answers 404 "Unknown admin route"; the page then says which update it needs.
//
// Also read (no key, public): GET /api/satisfactory -> the live map's snapshot, for the server line in the header.
//
// Kept in this browser only (localStorage): the key ("aceAdminKey", same name as the 1.3 page so nobody signs in
// again), kits ("aceAdminKits"), saved teleport spots ("aceAdminSpots"), recently given items ("aceAdminRecent"),
// the picked pioneer ("aceAdminWho") and the open tab ("aceAdminTab").
(() => {
  "use strict";

  // ---------------- where things are ----------------
  const HOST = location.hostname;
  const q = new URLSearchParams(location.search);
  // API: same site when the mod serves the page, otherwise map.aceclan.lol (?api= overrides, for testing)
  const API = (q.get("api") || (HOST === "map.aceclan.lol" || HOST === "localhost" || HOST === "127.0.0.1" ? "" : "https://map.aceclan.lol")).replace(/\/+$/, "");
  // map art and the shared look come from games.aceclan.lol unless we're already there (or testing locally)
  const ASSETS = HOST === "games.aceclan.lol" || HOST === "localhost" || HOST === "127.0.0.1" ? "../" : "https://games.aceclan.lol/satisfactory/";

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (n) => Number(n || 0).toLocaleString();
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") ?? d; } catch (e) { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const metres = (cm) => num(Math.round((cm || 0) / 100));
  const MAX_GIVE = 1000;          // the server's cap for one give of one item

  // ---------------- state ----------------
  let key = localStorage.getItem("aceAdminKey") || "";
  let players = [];               // [{name, online, x, y, z}] from the server
  let playersAt = 0;              // when the list last came back (ms), for "updated 5 s ago"
  let items = [];                 // [{name, path, cls, stack, shelf}] sorted by name
  let who = load("aceAdminWho", "");   // picked player name, or "*" for everyone online
  let basket = [];                // [{name, path, amount}] what the Give button sends
  let kits = load("aceAdminKits", []);       // [{name, items:[{name, path, amount}]}]
  let spots = load("aceAdminSpots", []);     // [{name, x, y}]
  let recent = load("aceAdminRecent", []);   // item paths, newest first
  let target = null;              // teleport target: {x, y, label} or {to: playerName, label}
  let shelf = "";                 // the shelf being browsed in Give ("" = recent items)
  let logRows = [];               // the last admin log answer
  let logKind = "all";            // log filter
  let collectAsk = null;          // {player, text} while "collect everything" is waiting for a yes

  // ---------------- talking to the server ----------------
  // Every call sends the key. Answers are JSON; a 401 means the key is wrong, so we go back to the sign-in box.
  async function api(path, body) {
    const r = await fetch(API + path, {
      method: body ? "POST" : "GET", cache: "no-store",
      headers: { "X-Ace-Key": key, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = null; try { j = await r.json(); } catch (e) {}
    if (r.status === 401) { signedOut(j?.error || "Wrong admin key"); throw new Error("key"); }
    if (r.status === 404 && (!j || /unknown/i.test(j.error || ""))) return { ok: false, missing: true, error: j?.error || "Not on this server" };
    if (!j) throw new Error(`The server answered ${r.status}`);
    return j;
  }
  function toast(text, bad) {
    const t = $("toast"); t.textContent = text; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 6000);
  }
  function status(text, ok) { $("who").className = "status " + (ok ? "ok" : "off"); $("who").querySelector("span").textContent = text; }

  // ---------------- sign in / out ----------------
  // Trim what copy-paste tends to add (spaces, line breaks, quotes); the server trims too.
  const clean = (k) => k.replace(/^[\s"'`<>]+|[\s"'`<>]+$/g, "");
  $("keyform").addEventListener("submit", async (e) => {
    e.preventDefault();
    key = clean($("key").value); $("keymsg").textContent = "Checking…"; $("keymsg").className = "msg";
    try { await api("/api/admin/check"); localStorage.setItem("aceAdminKey", key); signedIn(); }
    catch (err) { if (err.message !== "key") { $("keymsg").textContent = "Can't reach the server. Is it running?"; $("keymsg").className = "msg bad"; } }
  });
  function signedOut(why) {
    $("app").hidden = true; $("signin").hidden = false; $("signout").hidden = true;
    status("Not signed in", false);
    if (why) { $("keymsg").textContent = why; $("keymsg").className = "msg bad"; }
  }
  $("signout").onclick = () => { localStorage.removeItem("aceAdminKey"); key = ""; $("key").value = ""; signedOut(); };
  let started = false;
  async function signedIn() {
    $("signin").hidden = true; $("app").hidden = false; $("signout").hidden = false;
    status("Signed in", true);
    await Promise.all([loadPlayers(), loadItems(), loadLog()]);
    drawBasket(); drawKits(); drawSpots(); loadHealth();
    if (!started) {
      started = true;
      // Plug-ins (area.js: take down a build) get the same helpers, so they talk to the server the same way.
      (window.AceAdminPlugins || []).forEach((start) => { try { start(ctx); } catch (e) { console.error(e); } });
      showTab(pickTab());
      setInterval(tick, 1000);
    }
  }
  // What plug-ins can use. players() is a function because the list is replaced on every refresh.
  const ctx = { api, toast, esc, num, ASSETS, API, players: () => players, loadLog, onPlayers: [] };

  // ---------------- tabs ----------------
  // One tab open at a time, so the page isn't 2,300 px of scrolling on a phone. Maps are only sized when their
  // tab first shows (Leaflet can't measure a hidden box).
  const TABS = ["give", "teleport", "area", "place", "log"];
  const pickTab = () => { const h = location.hash.slice(1); return TABS.includes(h) ? h : TABS.includes(load("aceAdminTab", "")) ? load("aceAdminTab", "") : "give"; };
  function showTab(name) {
    document.querySelectorAll("[data-tab]").forEach((b) => { b.classList.toggle("on", b.dataset.tab === name); b.setAttribute("aria-selected", b.dataset.tab === name); });
    document.querySelectorAll("[data-pane]").forEach((p) => (p.hidden = p.dataset.pane !== name));
    save("aceAdminTab", name);
    if (location.hash.slice(1) !== name) history.replaceState(null, "", "#" + name);
    if (name === "teleport") { mapSetup(); map.invalidateSize(); }
    if (name === "area") {
      const m = $("amap")?.aceMap;   // area.js's map, made while the tab was hidden: size it and show the whole world once
      if (m) { m.invalidateSize(); if (!m.aceFitted) { m.fitBounds(L.latLngBounds([[-3750, -3246.98832], [3750, 4253.01832]])); m.aceFitted = true; } }
    }
    if (name === "log") loadLog();
  }
  document.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
  window.addEventListener("hashchange", () => { if ($("app").hidden === false) showTab(pickTab()); });

  // ---------------- every second: live pioneers + the "updated" line ----------------
  // Pioneers every 10 s, the log every 30 s while its tab is open, the server line every 30 s. Nothing while the
  // browser tab is in the background, so a forgotten page doesn't keep asking the server.
  let n = 0;
  function tick() {
    if (document.hidden || $("app").hidden) return;
    n++;
    if (n % 10 === 0) loadPlayers();
    if (n % 30 === 0) { loadHealth(); if (!$("app").querySelector('[data-pane="log"]').hidden) loadLog(); }
    const s = playersAt ? Math.round((Date.now() - playersAt) / 1000) : null;
    $("live").textContent = s == null ? "" : s < 3 ? "Live · just updated" : `Live · updated ${s} s ago`;
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("app").hidden) { loadPlayers(); loadHealth(); } });

  // ---------------- server line in the header ----------------
  // From the public live-map snapshot: session, who's on, tick rate (30 = healthy, under 20 = struggling), tier.
  // Plus which admin tools the installed ACE Stats has, so "untested since 1.5" is visible at a glance.
  let features = null;   // {area: true|false}
  async function loadHealth() {
    let st = null, at = null;
    try {
      const r = await fetch(API + "/api/satisfactory", { cache: "no-store" });
      const j = await r.json();
      st = j.server || j.state?.serverGameState || j.state || null; at = j.at;
    } catch (e) {}
    if (features == null && key && !$("app").hidden) {   // only once signed in: a wrong key would sign us out
      try { const j = await api("/api/admin/area/history"); features = { area: !!j.ok }; } catch (e) { features = { area: null }; }
    }
    if (!st) { $("health").hidden = true; return; }
    const g = (k) => st[k] ?? st[k[0].toUpperCase() + k.slice(1)];
    const tick = Number(g("tickRate") ?? g("averageTickRate"));
    const on = g("players") ?? g("numConnectedPlayers");
    const age = at ? Math.round(Date.now() / 1000 - at) : null;
    const bits = [
      `<b>${esc(g("name") || g("activeSessionName") || "Server")}</b>`,
      on != null ? `${num(on)} online` : "",
      Number.isFinite(tick) && tick > 0 ? `<span class="${tick >= 25 ? "good" : tick >= 15 ? "warn" : "bad"}" title="Server ticks per second. 30 is the cap and healthy; under 20 the factory runs slow.">${tick.toFixed(0)} tick</span>` : "",
      g("techTier") != null ? `Tier ${esc(g("techTier"))}` : "",
      age != null && age > 120 ? `<span class="warn">data ${Math.round(age / 60)} min old</span>` : "",
      features?.area === true ? `<span title="The installed ACE Stats answers the 1.7.1 routes (take down a build), so noclip and collect everything (1.5) are there too">ACE Stats 1.7.1+</span>`
        : features?.area === false ? `<span class="warn" title="Take down a build needs ACE Stats 1.7.1">ACE Stats older than 1.7.1</span>` : "",
    ].filter(Boolean);
    $("health").innerHTML = bits.join('<i class="sep"></i>');
    $("health").hidden = false;
  }

  // ---------------- pioneers ----------------
  async function loadPlayers() {
    try { const j = await api("/api/admin/players"); players = j.players || []; playersAt = Date.now(); }
    catch (e) { if (e.message !== "key") toast("Couldn't load pioneers: " + e.message, true); }
    const on = players.filter((p) => p.online);
    if (who !== "*" && !on.some((p) => p.name === who)) who = on.length === 1 ? on[0].name : on[0]?.name || "";   // only one online: they're picked
    drawPlayers(); drawMapPlayers(); drawSpots(); drawCard(); updateButtons();
    ctx.onPlayers.forEach((f) => f(players));
  }
  function drawPlayers() {
    const on = players.filter((p) => p.online), off = players.filter((p) => !p.online);
    $("players").innerHTML = (on.length > 1 ? `<button class="chip ${who === "*" ? "on" : ""}" data-who="*">Everyone online (${on.length})</button>` : "")
      + on.map((p) => `<button class="chip ${who === p.name ? "on" : ""}" data-who="${esc(p.name)}"><i class="dot"></i>${esc(p.name)}</button>`).join("")
      + off.map((p) => `<span class="chip off" title="Offline">${esc(p.name)}</span>`).join("")
      + (players.length ? "" : `<span class="note">Nobody has joined the server yet.</span>`)
      + (players.length && !on.length ? `<span class="note">Nobody's online. Gives and teleports need the pioneer in the game.</span>` : "");
    $("players").querySelectorAll("[data-who]").forEach((b) => (b.onclick = () => {
      who = b.dataset.who; save("aceAdminWho", who); collectAsk = null;
      drawPlayers(); drawSpots(); drawCard(); updateButtons();
    }));
  }
  $("refresh").onclick = () => { loadPlayers(); loadLog(); loadHealth(); };
  const whoName = () => (who === "*" ? "everyone online" : who);

  // ---------------- the picked pioneer's card ----------------
  // Where they are, and what can be done to just them: find on the map, teleport, give, noclip, collect everything.
  function drawCard() {
    const p = players.find((x) => x.name === who && x.online);
    if (!p) { $("pcard").hidden = true; return; }
    $("pcard").hidden = false;
    const where = p.x != null ? `X ${metres(p.x)} · Y ${metres(p.y)} m` + (p.z != null ? ` · ${metres(p.z)} m up` : "") : "Position not known yet";
    $("pcard").innerHTML = `
      <div class="pc-who"><b>${esc(p.name)}</b><span class="note">${where}</span></div>
      <div class="pc-acts">
        ${p.x != null ? `<button class="ghost" data-act="find">Find on map</button>` : ""}
        <button class="ghost" data-act="give">Give…</button>
        <span class="pc-group"><span class="note">Noclip</span><button class="mini" data-act="noclip-on">On</button><button class="mini" data-act="noclip-off">Off</button></span>
        <button class="ghost" data-act="collect" title="Picks up every power slug, hard drive, Somersloop and Mercer Sphere left in the world for ${esc(p.name)}">Collect everything…</button>
      </div>
      ${collectAsk && collectAsk.player === p.name ? `<div class="pc-ask"><span>${esc(collectAsk.text)}</span>
        <button class="go" data-act="collect-yes" ${collectAsk.nothing ? "disabled" : ""}>Yes, collect</button><button class="ghost" data-act="collect-no">Cancel</button></div>` : ""}`;
    const act = (a) => $("pcard").querySelector(`[data-act="${a}"]`);
    if (act("find")) act("find").onclick = () => { showTab("teleport"); map.flyTo(LL(p), 0); };
    act("give").onclick = () => { showTab("give"); $("q").focus(); };
    act("noclip-on").onclick = () => noclip(p.name, true);
    act("noclip-off").onclick = () => noclip(p.name, false);
    act("collect").onclick = () => collect(p.name, true);
    if (act("collect-yes")) act("collect-yes").onclick = () => collect(p.name, false);
    if (act("collect-no")) act("collect-no").onclick = () => { collectAsk = null; drawCard(); };
  }
  // Noclip: walk and fly through anything. The mod does it on the server, so the pioneer doesn't snap back.
  async function noclip(name, on) {
    try {
      const j = await api("/api/admin/noclip", { player: name, on });
      if (j.missing) return toast("Noclip needs ACE Stats 1.5 on the server.", true);
      toast(j.ok ? j.msg || `Noclip ${on ? "on" : "off"} for ${name}` : j.error || "Noclip didn't work", !j.ok);
    } catch (e) { if (e.message !== "key") toast("Couldn't reach the server: " + e.message, true); }
    loadLog();
  }
  // Collect everything: first a dry run that only counts, then a yes. The server saves before it picks anything up.
  // The answer's numbers (slugs, drives, ...) are shown as they come, whatever the mod calls them.
  const counts = (j) => Object.entries(j).filter(([k, v]) => typeof v === "number" && !/^(at|ok)$/i.test(k) && v)
    .map(([k, v]) => `${num(v)} ${k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}`).join(", ");
  async function collect(name, dry) {
    let j;
    try { j = await api("/api/admin/collectall", dry ? { player: name, dryRun: true } : { player: name }); }
    catch (e) { if (e.message !== "key") toast("Couldn't reach the server: " + e.message, true); return; }
    if (j.missing) { collectAsk = null; drawCard(); return toast("Collect everything needs ACE Stats 1.5 on the server.", true); }
    if (!j.ok) { collectAsk = null; drawCard(); return toast(j.error || "Collect everything didn't work", true); }
    if (dry) {
      const c = counts(j);
      const nothing = c === "" && !j.msg;
      collectAsk = { player: name, nothing, text: nothing ? "Nothing left to collect." : `This would give ${name}: ${c || j.msg}. The server saves first.` };
    } else {
      collectAsk = null;
      toast(j.msg || `Collected for ${name}: ${counts(j) || "done"}`);
      loadLog();
    }
    drawCard();
  }

  // ---------------- items: shelves, search, basket ----------------
  // Shelves and stack sizes come from items.js (built from the game data). Items it doesn't know get a shelf from
  // their path ("/Equipment/" -> Equipment) and no stack size.
  const SHELVES = [["recent", "Recent"], ["raw", "Ores"], ["ingot", "Ingots"], ["parts", "Parts"], ["elevator", "Space Elevator"],
    ["fuel", "Fuel & power"], ["equip", "Equipment"], ["ammo", "Ammo"], ["other", "Other"]];
  function shelfOf(path) {
    const p = path.toLowerCase();
    return /\/equipment\//.test(p) ? "equip" : /rawresources/.test(p) ? "raw" : /ammo|cartridge|nobelisk|rebar/.test(p) ? "ammo" : /\/parts\//.test(p) ? "parts" : "other";
  }
  async function loadItems() {
    try {
      const j = await api("/api/admin/items");
      const info = window.AceItemInfo || {};
      items = (j.items || []).map((i) => {
        const cls = String(i.path || "").split(".").pop();   // ".../Desc_IronPlate.Desc_IronPlate_C" -> "Desc_IronPlate_C"
        const k = info[cls];
        return { ...i, cls, stack: k ? k[0] : 0, shelf: k ? k[1] : shelfOf(i.path || "") };
      }).filter((i) => i.shelf !== "fluid")   // water, oil, gases: can't be carried, the packaged ones can
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (e) { if (e.message !== "key") toast("Couldn't load the item list: " + e.message, true); }
    drawShelves(); search(); drawReadyKits();
  }
  function drawShelves() {
    const have = new Set(items.map((i) => i.shelf));
    $("shelves").innerHTML = SHELVES.filter(([k]) => k === "recent" || have.has(k))
      .map(([k, label]) => `<button class="mini ${(shelf || "recent") === k ? "on" : ""}" data-shelf="${k}">${label}</button>`).join("");
    $("shelves").querySelectorAll("[data-shelf]").forEach((b) => (b.onclick = () => { shelf = b.dataset.shelf === "recent" ? "" : b.dataset.shelf; $("q").value = ""; drawShelves(); search(); }));
  }
  const stackNote = (i) => (i.stack > 1 ? `stack ${num(i.stack)}` : i.stack === 1 ? "1 per slot" : "");
  // Search: every word must appear in the name ("mk2 belt" finds "Conveyor Belt Mk.2"). Empty search = the shelf.
  function search() {
    // Not in the list? Paste a class path (/Game/FactoryGame/.../Desc_X.Desc_X_C) and it can be added as is
    const raw = $("q").value.trim();
    if (raw.startsWith("/Game/")) {
      const it = { name: raw.split(".").pop().replace(/_C$/, "").replace(/^Desc_/, ""), path: raw };
      $("results").innerHTML = `<button class="item" id="addpath">${esc(it.name)}<span>+ add class path</span></button>`;
      $("addpath").onclick = () => addToBasket(it);
      return;
    }
    const words = raw.toLowerCase().replace(/\./g, "").split(/\s+/).filter(Boolean);
    let list, title = "";
    if (words.length) list = items.filter((i) => { const n = i.name.toLowerCase().replace(/\./g, ""); return words.every((w) => n.includes(w)); }).slice(0, 60);
    else if (shelf) list = items.filter((i) => i.shelf === shelf);
    else { list = recent.map((p) => items.find((i) => i.path === p)).filter(Boolean); title = list.length ? "Recent" : ""; }
    $("results").innerHTML = (title ? `<div class="note">${title}</div>` : "")
      + list.map((i) => `<button class="item" data-path="${esc(i.path)}">${esc(i.name)}<span><em>${stackNote(i)}</em>+ add</span></button>`).join("")
      + (words.length && !list.length ? `<div class="note">No item called that.</div>` : "")
      + (!words.length && !shelf && !list.length ? `<div class="note">Search, or pick a shelf above to browse.</div>` : "");
    $("results").querySelectorAll("[data-path]").forEach((b) => (b.onclick = () => addToBasket(items.find((i) => i.path === b.dataset.path))));
  }
  $("q").addEventListener("input", search);
  // Enter adds the first match, so "blade" + Enter + Give is three key presses
  $("q").addEventListener("keydown", (e) => { if (e.key === "Enter") { const b = $("results").querySelector("[data-path]"); if (b) b.click(); } });

  const stackOf = (path) => items.find((i) => i.path === path)?.stack || 0;
  function addToBasket(it, amount = 1) {
    if (!it) return;
    const have = basket.find((b) => b.path === it.path);
    if (have) have.amount = Math.min(MAX_GIVE, have.amount + amount); else basket.push({ name: it.name, path: it.path, amount });
    drawBasket();
  }
  // Amount buttons: 1 and 10, then "1 stack" / "5 stacks" from the item's real stack size (iron plate 200, screws 500,
  // a jetpack 1), or 50 / 100 when the stack size isn't known. 1,000 is the most one give can send.
  function amountButtons(b, i) {
    const st = stackOf(b.path);
    const opts = st > 1 ? [[1, "1"], [10, "10"], [st, "1 stack"], [st * 5, "5 stacks"]] : st === 1 ? [[1, "1"], [5, "5"]] : [[1, "1"], [10, "10"], [50, "50"], [100, "100"]];
    return opts.filter(([n]) => n <= MAX_GIVE && !(n === 10 && st > 1 && st <= 10))
      .map(([n, label]) => `<button class="mini ${b.amount === n ? "on" : ""}" data-i="${i}" data-set="${n}" title="${num(n)}">${label}</button>`).join("");
  }
  function drawBasket() {
    $("basket").innerHTML = basket.length ? basket.map((b, i) => `<div class="bline">
        <span class="bn">${esc(b.name)}${stackOf(b.path) > 1 && b.amount >= stackOf(b.path) ? `<em>${+(b.amount / stackOf(b.path)).toFixed(1)} stack${b.amount === stackOf(b.path) ? "" : "s"}</em>` : ""}</span>
        <span class="amt">${amountButtons(b, i)}
          <input type="number" min="1" max="${MAX_GIVE}" value="${b.amount}" data-i="${i}" aria-label="Amount of ${esc(b.name)}">
          <button class="mini x" data-del="${i}" title="Remove">×</button></span></div>`).join("")
      : `<div class="note">Find an item and press it to add it. Several items can go in one give.</div>`;
    $("basket").querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => { basket[+b.dataset.i].amount = +b.dataset.set; drawBasket(); }));
    $("basket").querySelectorAll("input[data-i]").forEach((n) => (n.onchange = () => { basket[+n.dataset.i].amount = Math.max(1, Math.min(MAX_GIVE, Math.round(+n.value) || 1)); drawBasket(); }));
    $("basket").querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { basket.splice(+b.dataset.del, 1); drawBasket(); }));
    $("basketnote").textContent = basket.length ? `${basket.length} item${basket.length > 1 ? "s" : ""}` : "";
    updateButtons();
  }
  $("clear").onclick = () => { basket = []; drawBasket(); };

  // Give: one request per basket line (the server gives one item type at a time), results summed up in one toast
  $("give").onclick = async () => {
    if (!who || !basket.length) return;
    $("give").disabled = true;
    const lines = [];
    for (const b of basket) {
      try {
        const j = await api("/api/admin/give", { player: who, item: b.path, amount: b.amount });
        if (j.results) {                       // everyone online: one result per pioneer
          const good = j.results.filter((r) => r.ok), bad = j.results.filter((r) => !r.ok);
          lines.push(`${b.amount} × ${b.name} to ${good.length} pioneer${good.length === 1 ? "" : "s"}` + (bad.length ? ` (failed for ${bad.map((r) => r.player).join(", ")})` : ""));
        } else if (j.ok) lines.push(`${b.amount} × ${b.name}` + (j.toCrate ? ` (${num(j.toCrate)} in a crate at their feet)` : ""));
        else { toast(j.error || "The give didn't work", true); break; }
        recent = [b.path, ...recent.filter((p) => p !== b.path)].slice(0, 12); save("aceAdminRecent", recent);
      } catch (e) { if (e.message !== "key") toast("Couldn't reach the server: " + e.message, true); break; }
    }
    if (lines.length) toast(`Gave ${whoName()}: ${lines.join(", ")}`);
    updateButtons(); search(); loadLog();
  };

  // ---------------- kits ----------------
  // Your kits: named baskets kept in this browser.
  function drawKits() {
    $("kits").innerHTML = kits.length ? kits.map((k, i) => `<div class="kit">
        <button class="kgo" data-kit="${i}" title="Put this kit in the basket"><b>${esc(k.name)}</b><span>${esc(k.items.map((x) => `${x.amount} ${x.name}`).join(", "))}</span></button>
        <button class="mini x" data-delkit="${i}" title="Delete kit">×</button></div>`).join("")
      : `<div class="note">Fill the basket and press Save as kit to give the same set again with one press.</div>`;
    $("kits").querySelectorAll("[data-kit]").forEach((b) => (b.onclick = () => { basket = kits[+b.dataset.kit].items.map((x) => ({ ...x })); drawBasket(); toast(`"${kits[+b.dataset.kit].name}" is in the basket. Press Give.`); }));
    $("kits").querySelectorAll("[data-delkit]").forEach((b) => (b.onclick = () => { kits.splice(+b.dataset.delkit, 1); save("aceAdminKits", kits); drawKits(); }));
  }
  // Ready-made kits: by class name; amounts in stacks (s) or pieces (n). Anything this server doesn't list is skipped.
  const READY = [
    { name: "Explorer", items: [["BP_EquipmentDescriptorJetPack_C", 1], ["Desc_Fuel_C", "1s"], ["BP_EquipmentDescriptorJumpingStilts_C", 1],
      ["BP_EquipmentDescriptorObjectScanner_C", 1], ["BP_EquipmentDescriptorShockShank_C", 1], ["Desc_Medkit_C", "1s"], ["Desc_Parachute_C", 1]] },
    { name: "Gas and radiation", items: [["BP_EquipmentDescriptorGasmask_C", 1], ["Desc_Filter_C", "1s"], ["BP_EquipmentDescriptorHazmatSuit_C", 1], ["Desc_HazmatFilter_C", "1s"]] },
    { name: "Fighting", items: [["BP_EquipmentDescriptorRifle_C", 1], ["Desc_CartridgeStandard_C", "1s"], ["BP_EquipmentDescriptorNobeliskDetonator_C", 1],
      ["Desc_NobeliskExplosive_C", "1s"], ["Desc_RebarGunProjectile_C", 1], ["Desc_SpikedRebar_C", "1s"], ["Desc_Medkit_C", "1s"]] },
    { name: "Early building", items: [["Desc_IronPlate_C", "5s"], ["Desc_IronRod_C", "5s"], ["Desc_Wire_C", "2s"], ["Desc_Cable_C", "5s"], ["Desc_Cement_C", "2s"], ["Desc_IronScrew_C", "2s"]] },
  ];
  function readyItems(k) {
    return k.items.map(([cls, amt]) => {
      const it = items.find((i) => i.cls === cls);
      if (!it) return null;
      const n = typeof amt === "string" ? (it.stack || 100) * parseInt(amt, 10) : amt;
      return { name: it.name, path: it.path, amount: Math.min(MAX_GIVE, n) };
    }).filter(Boolean);
  }
  function drawReadyKits() {
    const list = READY.map((k) => ({ name: k.name, items: readyItems(k) })).filter((k) => k.items.length);
    $("readykits").innerHTML = list.length ? list.map((k, i) => `<div class="kit">
        <button class="kgo" data-ready="${i}"><b>${esc(k.name)}</b><span>${esc(k.items.map((x) => `${num(x.amount)} ${x.name}`).join(", "))}</span></button></div>`).join("")
      : `<div class="note">Shows once the item list loads.</div>`;
    $("readykits").querySelectorAll("[data-ready]").forEach((b) => (b.onclick = () => { basket = list[+b.dataset.ready].items.map((x) => ({ ...x })); drawBasket(); toast(`"${list[+b.dataset.ready].name}" is in the basket. Change any amount, then press Give.`); }));
  }
  // Naming happens in place (a small input in the kit list), since prompt() boxes are blocked in some browsers
  $("savekit").onclick = () => askName($("kits"), "Kit name, e.g. Starter tools", (name) => { kits.push({ name, items: basket.map((b) => ({ ...b })) }); save("aceAdminKits", kits); drawKits(); });
  function askName(where, placeholder, done) {
    if (where.querySelector(".ask")) return;
    const f = document.createElement("form"); f.className = "ask";
    f.innerHTML = `<input placeholder="${esc(placeholder)}" maxlength="40"><button class="go">Save</button><button type="button" class="ghost">Cancel</button>`;
    where.prepend(f); f.querySelector("input").focus();
    f.onsubmit = (e) => { e.preventDefault(); const v = f.querySelector("input").value.trim(); if (v) { f.remove(); done(v); } };
    f.querySelector(".ghost").onclick = () => f.remove();
  }

  // ---------------- teleport map ----------------
  // Same world bounds and art as the live map (app.js): game cm -> metres, north up (lat = -y).
  // Made the first time the Teleport tab opens.
  let map = null, pin = null, playerLayer = null, spotLayer = null;
  const LL = (p) => L.latLng(-p.y / 100, p.x / 100);
  function mapSetup() {
    if (map) return;
    const WORLD = L.latLngBounds([[-3750, -3246.98832], [3750, 4253.01832]]);
    map = L.map("tpmap", { crs: L.CRS.Simple, minZoom: -4, maxZoom: 2, zoomSnap: 0.25, attributionControl: false, maxBounds: WORLD.pad(0.2) });
    L.imageOverlay(ASSETS + "map.jpg", WORLD, { interactive: false }).addTo(map);
    map.fitBounds(WORLD);
    playerLayer = L.layerGroup().addTo(map); spotLayer = L.layerGroup().addTo(map);
    map.on("click", (e) => setTarget({ x: Math.round(e.latlng.lng * 100), y: Math.round(-e.latlng.lat * 100), label: "the spot you clicked" }));
    drawMapPlayers();
  }
  function drawMapPlayers() {
    if (!map) return;
    playerLayer.clearLayers();
    players.filter((p) => p.online && p.x != null).forEach((p) =>
      L.marker(LL(p), { icon: L.divIcon({ className: "", html: `<div class="pin ${p.name === who ? "me" : ""}"><div class="dot"></div><div class="lbl">${esc(p.name)}</div></div>`, iconSize: [12, 12], iconAnchor: [6, 6] }) })
        .on("click", () => setTarget({ to: p.name, label: p.name })).addTo(playerLayer));
    spotLayer.clearLayers();
    spots.forEach((s) => L.circleMarker(LL(s), { radius: 5, color: "#0b0b10", weight: 1, fillColor: "#ffb347", fillOpacity: 1 }).bindTooltip(s.name).on("click", () => setTarget({ ...s, label: s.name })).addTo(spotLayer));
  }
  function setTarget(t) {
    target = t;
    if (pin) pin.remove(); pin = null;
    if (t.x != null && map) pin = L.marker(LL(t), { icon: L.divIcon({ className: "", html: '<div class="target-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(map);
    $("target").innerHTML = t.to ? `Send ${esc(whoName() || "…")} to <b>${esc(t.to)}</b>` : `Send ${esc(whoName() || "…")} to <b>${esc(t.label)}</b> <span class="note">X ${metres(t.x)} · Y ${metres(t.y)} m</span>`;
    updateButtons();
  }
  function drawSpots() {
    const on = players.filter((p) => p.online && p.name !== who);
    $("spots").innerHTML = on.map((p) => `<button class="chip" data-to="${esc(p.name)}"><i class="dot"></i>${esc(p.name)}</button>`).join("")
      + spots.map((s, i) => `<span class="chip spot"><button data-spot="${i}">${esc(s.name)}</button><button class="x" data-delspot="${i}" title="Forget spot">×</button></span>`).join("")
      + (!on.length && !spots.length ? `<span class="note">Other pioneers and your saved spots show here.</span>` : "");
    $("spots").querySelectorAll("[data-to]").forEach((b) => (b.onclick = () => setTarget({ to: b.dataset.to, label: b.dataset.to })));
    $("spots").querySelectorAll("[data-spot]").forEach((b) => (b.onclick = () => { const s = spots[+b.dataset.spot]; setTarget({ ...s, label: s.name }); if (map) map.flyTo(LL(s), Math.max(map.getZoom(), -1)); }));
    $("spots").querySelectorAll("[data-delspot]").forEach((b) => (b.onclick = () => { spots.splice(+b.dataset.delspot, 1); save("aceAdminSpots", spots); drawSpots(); drawMapPlayers(); }));
    if (target) setTarget(target);   // the "Send X to" line names the picked pioneer
  }
  $("savespot").onclick = () => askName($("spots"), "Spot name, e.g. Main base", (name) => { spots.push({ name, x: target.x, y: target.y }); save("aceAdminSpots", spots); drawSpots(); drawMapPlayers(); });
  $("tp").onclick = async () => {
    if (!who || !target) return;
    $("tp").disabled = true;
    const body = target.to ? { player: who, to: target.to } : { player: who, x: target.x, y: target.y };
    try {
      const j = await api("/api/admin/teleport", body);
      // e.g. someone driving can't be moved until they get out: the server's error says so
      toast(j.ok ? (j.msg || `Sent ${whoName()} to ${target.label}`) : (j.error || j.msg || "The teleport didn't work"), !j.ok);
      if (j.ok) setTimeout(loadPlayers, 1500);   // show them at their new spot
    } catch (e) { if (e.message !== "key") toast("Couldn't reach the server: " + e.message, true); }
    updateButtons(); loadLog();
  };

  // ---------------- admin log ----------------
  // Every action the server logged (gives, teleports, noclip, collect everything, area deletes and undos, hard drives),
  // with a kind filter and a text filter (pioneer or item name).
  const LOGKINDS = [["all", "All"], ["give", "Gives"], ["teleport", "Teleports"], ["area", "Take downs"], ["powers", "Noclip & collect"], ["other", "Other"]];
  const kindOf = (a) => (a === "give" ? "give" : a === "teleport" ? "teleport" : /^area/.test(a) ? "area" : /noclip|collect/i.test(a) ? "powers" : "other");
  async function loadLog() {
    try { const j = await api("/api/admin/log"); logRows = j.log || []; } catch (e) { if (e.message === "key") return; }
    drawLog();
  }
  function logText(l) {
    // the server logs item class paths and "*" for everyone: show names instead
    const itemName = (p) => items.find((i) => i.path === p)?.name || String(p ?? "").split(".").pop().replace(/_C$/, "").replace(/^Desc_/, "");
    const person = (n) => (n === "*" ? "everyone online" : n);
    const a = String(l.action || "");
    return a === "give" ? `Gave ${l.count ?? ""} × ${itemName(l.item)} to ${person(l.player)}`
      : a === "teleport" ? `Teleported ${person(l.player)}${l.item ? " to " + l.item : ""}`
      : a === "areadelete" ? `Took down ${num(l.count)} buildings (${l.item}), refund: ${l.player === "area" ? "crates there" : l.player === "none" ? "none" : l.player}`
      : a === "areaundo" ? `Undid an area delete: loaded ${l.item}`
      : /noclip/i.test(a) ? `Noclip ${/off|false|0/i.test(String(l.item ?? l.count)) ? "off" : "on"} for ${person(l.player)}`
      : /collect/i.test(a) ? `Collected everything for ${person(l.player)}${l.count ? ` (${num(l.count)} pickups)` : ""}`
      : /drive/i.test(a) ? `Hard drives: ${l.count ?? ""} extra for ${person(l.player)}`
      : `${a} ${person(l.player || "")} ${l.item ? itemName(l.item) : ""}`.trim();
  }
  function drawLog() {
    $("logkinds").innerHTML = LOGKINDS.map(([k, label]) => {
      const c = k === "all" ? logRows.length : logRows.filter((l) => kindOf(l.action) === k).length;
      return c || k === "all" ? `<button class="mini ${logKind === k ? "on" : ""}" data-kind="${k}">${label} <span>${c}</span></button>` : "";
    }).join("");
    $("logkinds").querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { logKind = b.dataset.kind; drawLog(); }));
    const words = $("logq").value.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = logRows.map((l) => ({ l, text: logText(l) }))
      .filter(({ l, text }) => (logKind === "all" || kindOf(l.action) === logKind) && words.every((w) => (text + " " + (l.result || "")).toLowerCase().includes(w)));
    $("log").innerHTML = rows.length ? rows.map(({ l, text }) => `<div class="lline">
        <span class="when">${new Date(l.at * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
        <span>${esc(text)}</span>
        <span class="res ${/fail|error|not|no /i.test(l.result || "") ? "bad" : ""}">${esc(l.result || "")}</span></div>`).join("")
      : `<div class="note">${logRows.length ? "Nothing matches that filter." : "Nothing yet. Gives, teleports and the rest show here."}</div>`;
  }
  $("logq").addEventListener("input", drawLog);

  // ---------------- buttons on/off ----------------
  function updateButtons() {
    const online = !!who && (who === "*" ? players.some((p) => p.online) : players.some((p) => p.online && p.name === who));
    $("give").disabled = !online || !basket.length;
    $("give").textContent = basket.length && who ? `Give to ${whoName()}` : "Give";
    $("savekit").disabled = $("clear").disabled = !basket.length;
    $("tp").disabled = !online || !target || (target.to && target.to === who);
    $("tp").textContent = who && target ? `Teleport ${whoName()}` : "Teleport";
    $("savespot").disabled = !target || target.x == null;
  }

  // ---------------- start: sign straight in if this browser has the key ----------------
  loadHealth();
  if (key) { $("key").value = key; api("/api/admin/check").then(signedIn).catch((e) => { if (e.message !== "key") { signedOut("Can't reach the server. Is it running?"); } }); }
  else signedOut();
})();
