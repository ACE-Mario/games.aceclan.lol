// Loser Inc admin page: give items and teleport pioneers on ACE's Satisfactory server.
//
// Served by the server's ACE Stats mod at map.aceclan.lol/admin (it fetches admin/shell.html from games.aceclan.lol),
// and also works at games.aceclan.lol/satisfactory/admin/, talking to map.aceclan.lol across sites.
//
// Server routes (ACE Stats 1.4, all need the header X-Ace-Key: <admin key>):
//   GET  /api/admin/check     -> {ok}
//   GET  /api/admin/players   -> {ok, players:[{name, online, x, y, z}]}
//   GET  /api/admin/items     -> {ok, items:[{name, path}]}            (unsorted)
//   POST /api/admin/give      {player | "*", item: path, amount 1..1000}
//                             -> {ok, player, item, toInventory, toCrate} or for "*" {ok, item, results:[{player, ok, toInventory, toCrate, error}]}
//   POST /api/admin/teleport  {player | "*", x, y[, z]} or {player | "*", to: name} -> {ok, msg | error}
//   GET  /api/admin/log       -> {ok, log:[{at, action, player, item, count, result}]}   (newest first, last 100)
//   /api/admin/area/*         -> 1.7.1: take down a build by drawing a box (area.js has the details)
// A refused key is a 401 {ok:false, error}. There is no lockout: a wrong key just says so.
//
// Kept in this browser only (localStorage): the key ("aceAdminKey", same name as the 1.3 page so nobody signs in
// again), kits ("aceAdminKits"), saved teleport spots ("aceAdminSpots") and recently given items ("aceAdminRecent").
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

  // ---------------- state ----------------
  let key = localStorage.getItem("aceAdminKey") || "";
  let players = [];               // [{name, online, x, y, z}] from the server
  let items = [];                 // [{name, path}] sorted by name
  let who = load("aceAdminWho", "");   // picked player name, or "*" for everyone online
  let basket = [];                // [{name, path, amount}] what the Give button sends
  let kits = load("aceAdminKits", []);       // [{name, items:[{name, path, amount}]}]
  let spots = load("aceAdminSpots", []);     // [{name, x, y}]
  let recent = load("aceAdminRecent", []);   // item paths, newest first
  let target = null;              // teleport target: {x, y, label} or {to: playerName, label}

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
    if (!j) throw new Error(`The server answered ${r.status}`);
    return j;
  }
  function toast(text, bad) {
    const t = $("toast"); t.textContent = text; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 5000);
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
  async function signedIn() {
    $("signin").hidden = true; $("app").hidden = false; $("signout").hidden = false;
    status("Signed in", true);
    mapSetup();
    await Promise.all([loadPlayers(), loadItems(), loadLog()]);
    drawBasket(); drawKits(); drawSpots();
    // Plug-ins (area.js: take down a build) get the same helpers, so they talk to the server the same way.
    (window.AceAdminPlugins || []).forEach((start) => { try { start(ctx); } catch (e) { console.error(e); } });
  }
  // What plug-ins can use. players() is a function because the list is replaced on every refresh.
  const ctx = { api, toast, esc, num, ASSETS, API, players: () => players, loadLog, onPlayers: [] };

  // ---------------- pioneers ----------------
  async function loadPlayers() {
    try { const j = await api("/api/admin/players"); players = j.players || []; } catch (e) { if (e.message !== "key") toast("Couldn't load pioneers: " + e.message, true); }
    const on = players.filter((p) => p.online);
    if (who !== "*" && !on.some((p) => p.name === who)) who = on.length === 1 ? on[0].name : on[0]?.name || "";   // only one online: they're picked
    drawPlayers(); drawMapPlayers(); drawSpots(); updateButtons();
    ctx.onPlayers.forEach((f) => f(players));
  }
  function drawPlayers() {
    const on = players.filter((p) => p.online), off = players.filter((p) => !p.online);
    $("players").innerHTML = (on.length > 1 ? `<button class="chip ${who === "*" ? "on" : ""}" data-who="*">Everyone online (${on.length})</button>` : "")
      + on.map((p) => `<button class="chip ${who === p.name ? "on" : ""}" data-who="${esc(p.name)}"><i class="dot"></i>${esc(p.name)}</button>`).join("")
      + off.map((p) => `<span class="chip off" title="Offline">${esc(p.name)}</span>`).join("")
      + (players.length ? "" : `<span class="note">Nobody has joined the server yet.</span>`)
      + (players.length && !on.length ? `<span class="note">Nobody's online. Gives and teleports need the pioneer in the game.</span>` : "");
    $("players").querySelectorAll("[data-who]").forEach((b) => (b.onclick = () => { who = b.dataset.who; save("aceAdminWho", who); drawPlayers(); drawSpots(); updateButtons(); }));
  }
  $("refresh").onclick = () => { loadPlayers(); loadLog(); };
  const whoName = () => (who === "*" ? "everyone online" : who);

  // ---------------- items: search + basket ----------------
  async function loadItems() {
    try { const j = await api("/api/admin/items"); items = (j.items || []).sort((a, b) => a.name.localeCompare(b.name)); }
    catch (e) { if (e.message !== "key") toast("Couldn't load the item list: " + e.message, true); }
    search();
  }
  // Search: every word must appear in the name ("mk2 belt" finds "Conveyor Belt Mk.2"). Empty search = recent items.
  function search() {
    // Not in the list? Paste a class path (/Game/FactoryGame/.../Desc_X.Desc_X_C) and it can be added as is
    const raw = $("q").value.trim();
    if (raw.startsWith("/Game/")) {
      const it = { name: raw.split(".").pop().replace(/_C$/, "").replace(/^Desc_/, ""), path: raw };
      $("results").innerHTML = `<button class="item" id="addpath">${esc(it.name)}<span>+ add class path</span></button>`;
      $("addpath").onclick = () => addToBasket(it);
      return;
    }
    const words = $("q").value.toLowerCase().replace(/\./g, "").split(/\s+/).filter(Boolean);
    const list = words.length ? items.filter((i) => { const n = i.name.toLowerCase().replace(/\./g, ""); return words.every((w) => n.includes(w)); }).slice(0, 40)
      : recent.map((p) => items.find((i) => i.path === p)).filter(Boolean);
    $("results").innerHTML = (!words.length && list.length ? `<div class="note">Recent</div>` : "")
      + list.map((i) => `<button class="item" data-path="${esc(i.path)}">${esc(i.name)}<span>+ add</span></button>`).join("")
      + (words.length && !list.length ? `<div class="note">No item called that.</div>` : "");
    $("results").querySelectorAll("[data-path]").forEach((b) => (b.onclick = () => addToBasket(items.find((i) => i.path === b.dataset.path))));
  }
  $("q").addEventListener("input", search);
  // Enter adds the first match, so "blade" + Enter + Give is three key presses
  $("q").addEventListener("keydown", (e) => { if (e.key === "Enter") { const b = $("results").querySelector("[data-path]"); if (b) b.click(); } });

  function addToBasket(it, amount = 1) {
    if (!it) return;
    const have = basket.find((b) => b.path === it.path);
    if (have) have.amount = Math.min(1000, have.amount + amount); else basket.push({ name: it.name, path: it.path, amount });
    drawBasket();
  }
  function drawBasket() {
    $("basket").innerHTML = basket.length ? basket.map((b, i) => `<div class="bline">
        <span class="bn">${esc(b.name)}</span>
        <span class="amt">${[1, 10, 50, 100].map((n) => `<button class="mini" data-i="${i}" data-set="${n}">${n}</button>`).join("")}
          <input type="number" min="1" max="1000" value="${b.amount}" data-i="${i}" aria-label="Amount of ${esc(b.name)}">
          <button class="mini x" data-del="${i}" title="Remove">×</button></span></div>`).join("")
      : `<div class="note">Search above and press an item to add it. Several items can go in one give.</div>`;
    $("basket").querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => { basket[+b.dataset.i].amount = +b.dataset.set; drawBasket(); }));
    $("basket").querySelectorAll("input[data-i]").forEach((n) => (n.onchange = () => { basket[+n.dataset.i].amount = Math.max(1, Math.min(1000, Math.round(+n.value) || 1)); drawBasket(); }));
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

  // ---------------- kits: named baskets kept in this browser ----------------
  function drawKits() {
    $("kits").innerHTML = kits.length ? kits.map((k, i) => `<div class="kit">
        <button class="kgo" data-kit="${i}" title="Put this kit in the basket"><b>${esc(k.name)}</b><span>${esc(k.items.map((x) => `${x.amount} ${x.name}`).join(", "))}</span></button>
        <button class="mini x" data-delkit="${i}" title="Delete kit">×</button></div>`).join("")
      : `<div class="note">Fill the basket and press Save as kit to give the same set again with one press.</div>`;
    $("kits").querySelectorAll("[data-kit]").forEach((b) => (b.onclick = () => { basket = kits[+b.dataset.kit].items.map((x) => ({ ...x })); drawBasket(); toast(`"${kits[+b.dataset.kit].name}" is in the basket. Press Give.`); }));
    $("kits").querySelectorAll("[data-delkit]").forEach((b) => (b.onclick = () => { kits.splice(+b.dataset.delkit, 1); save("aceAdminKits", kits); drawKits(); }));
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
  }
  function drawMapPlayers() {
    if (!map) return;
    playerLayer.clearLayers();
    players.filter((p) => p.online && p.x != null).forEach((p) =>
      L.marker(LL(p), { icon: L.divIcon({ className: "", html: `<div class="pin"><div class="dot"></div><div class="lbl">${esc(p.name)}</div></div>`, iconSize: [12, 12], iconAnchor: [6, 6] }) })
        .on("click", () => setTarget({ to: p.name, label: p.name })).addTo(playerLayer));
    spotLayer.clearLayers();
    spots.forEach((s) => L.circleMarker(LL(s), { radius: 5, color: "#0b0b10", weight: 1, fillColor: "#ffb347", fillOpacity: 1 }).bindTooltip(s.name).on("click", () => setTarget({ ...s, label: s.name })).addTo(spotLayer));
  }
  function setTarget(t) {
    target = t;
    if (pin) pin.remove(); pin = null;
    if (t.x != null) pin = L.marker(LL(t), { icon: L.divIcon({ className: "", html: '<div class="target-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(map);
    $("target").innerHTML = t.to ? `Send ${esc(whoName() || "…")} to <b>${esc(t.to)}</b>` : `Send ${esc(whoName() || "…")} to <b>${esc(t.label)}</b> <span class="note">X ${num(Math.round(t.x / 100))} · Y ${num(Math.round(t.y / 100))} m</span>`;
    updateButtons();
  }
  function drawSpots() {
    const on = players.filter((p) => p.online && p.name !== who);
    $("spots").innerHTML = on.map((p) => `<button class="chip" data-to="${esc(p.name)}"><i class="dot"></i>${esc(p.name)}</button>`).join("")
      + spots.map((s, i) => `<span class="chip spot"><button data-spot="${i}">${esc(s.name)}</button><button class="x" data-delspot="${i}" title="Forget spot">×</button></span>`).join("")
      + (!on.length && !spots.length ? `<span class="note">Other pioneers and your saved spots show here.</span>` : "");
    $("spots").querySelectorAll("[data-to]").forEach((b) => (b.onclick = () => setTarget({ to: b.dataset.to, label: b.dataset.to })));
    $("spots").querySelectorAll("[data-spot]").forEach((b) => (b.onclick = () => { const s = spots[+b.dataset.spot]; setTarget({ ...s, label: s.name }); map.flyTo(LL(s), Math.max(map.getZoom(), -1)); }));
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
  async function loadLog() {
    let log = [];
    try { const j = await api("/api/admin/log"); log = j.log || []; } catch (e) { if (e.message === "key") return; }
    // the server logs item class paths and "*" for everyone: show names instead
    const itemName = (p) => items.find((i) => i.path === p)?.name || String(p ?? "").split(".").pop().replace(/_C$/, "").replace(/^Desc_/, "");
    const person = (n) => (n === "*" ? "everyone online" : n);
    $("log").innerHTML = log.length ? log.map((l) => `<div class="lline">
        <span class="when">${new Date(l.at * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
        <span>${esc(l.action === "give" ? `Gave ${l.count ?? ""} × ${itemName(l.item)} to ${person(l.player)}` : l.action === "teleport" ? `Teleported ${person(l.player)}${l.item ? " to " + l.item : ""}`
          : l.action === "areadelete" ? `Took down ${num(l.count)} buildings (${l.item}), refund: ${l.player === "area" ? "crates there" : l.player === "none" ? "none" : l.player}`
          : l.action === "areaundo" ? `Undid an area delete: loaded ${l.item}` : `${l.action} ${person(l.player || "")}`)}</span>
        <span class="res ${/fail|error|not|no /i.test(l.result || "") ? "bad" : ""}">${esc(l.result || "")}</span></div>`).join("")
      : `<div class="note">Nothing yet. Gives and teleports show here (needs ACE Stats 1.4 on the server).</div>`;
  }

  // ---------------- buttons on/off ----------------
  function updateButtons() {
    const online = !!who && (who === "*" ? players.some((p) => p.online) : players.some((p) => p.online && p.name === who));
    $("give").disabled = !online || !basket.length;
    $("give").textContent = basket.length && who ? `Give to ${whoName()}` : "Give";
    $("savekit").disabled = $("clear").disabled = !basket.length;
    $("tp").disabled = !online || !target || (target.to && target.to === who);
    $("savespot").disabled = !target || target.x == null;
  }

  // ---------------- start: sign straight in if this browser has the key ----------------
  if (key) { $("key").value = key; api("/api/admin/check").then(signedIn).catch((e) => { if (e.message !== "key") { signedOut("Can't reach the server. Is it running?"); } }); }
  else signedOut();
})();
