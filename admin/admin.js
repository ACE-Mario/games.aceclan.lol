// games.aceclan.lol/admin: the ACE host's control panel (server side: server/admin.py).
// Sign-in: /signin/?admin=1 asks Discord who you are; the games server gives a token only to the Discord ids in
// ADMIN_DISCORD_IDS (server/discord.env). The token is kept in this tab only (sessionStorage) and sent with
// every request as text/plain JSON, so there's no CORS preflight.
//
// How the page works: refresh() asks /api/admin/status every 4 seconds (only while the tab is showing) and draw()
// rebuilds the panels from it. Everything the server sends is put on the page with textContent (never as HTML).
// Things that must survive a redraw are kept outside the DOM: "Sure?" buttons (armedUntil), half-written room
// messages (drafts) and which room has its message box open (openMsg).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const SERVER = AceLive.SERVER;
  const ss = {          // this tab only: the admin token
    get: k => { try { return sessionStorage.getItem(k) || ""; } catch { return ""; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* storage blocked */ } },
  };
  const ls = {          // kept between visits: the page's own switches (filters, "problems only" ...)
    get: (k, d) => { try { const v = localStorage.getItem("ace-admin-" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem("ace-admin-" + k, JSON.stringify(v)); } catch { /* storage blocked */ } },
  };
  let token = ss.get("ace-admin-token");
  let expires = 0;              // when this sign-in stops working (seconds since 1970), from /api/admin/me
  let last = null;              // the last status from the server
  let lastAt = 0;               // when it came (ms), for "updated 3s ago" and the restart countdown
  let failing = false;          // the last status request failed
  let timer = 0, logTimer = 0, tick = 0;
  const armedUntil = new Map(); // "Sure?" buttons by key -> until when (ms): a redraw keeps them armed
  const drafts = new Map();     // room code -> the message being written to that room
  let openMsg = "";             // the room whose message box is open
  let logLines = [];            // the last log tail, filtered again on every keypress in the log search

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const ago = s => s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h`;
  const gamePath = id => (window.AcePaths ? AcePaths.path(id) : "/" + id + "/");
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

  function toast(text, bad) {
    const t = $("toast");
    t.textContent = text;
    t.className = "toast" + (bad ? " bad" : "");
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3500);
  }

  async function call(path, body) {
    const r = await fetch(SERVER + "/api/admin/" + path, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ ...(body || {}), token }),
    });
    const d = await r.json().catch(() => ({ error: `The games server answered ${r.status}.` }));
    if (r.status === 401) { gate(d.why); throw new Error("signed out"); }
    if (!r.ok && !d.status) throw new Error(d.error || `The games server answered ${r.status}.`);
    return d;
  }

  function gate(why) {
    clearInterval(timer);
    clearInterval(logTimer);
    clearInterval(tick);
    token = "";
    ss.set("ace-admin-token", "");
    $("app").hidden = true;
    $("signout").hidden = true;
    $("alerts").hidden = true;
    $("who").textContent = "";
    $("gate").hidden = false;
    const denied = ss.get("ace-admin-denied");
    $("gate-text").textContent =
      why === "not_setup" ? "Admin sign-in isn't set up on the games server yet: add ADMIN_DISCORD_IDS to server/discord.env on the PC." :
      denied ? `You're signed in to Discord as ${denied}, and that account isn't the ACE host's. This page is only for the host.` :
      why === "offline" ? "The games server isn't answering. It runs on the ACE host's PC: start it from Jerry's PC tab or ACE Status." :
      "Only the ACE host can open this page. Sign in with Discord to carry on.";
    $("gate-btn").textContent = why === "offline" ? "Try again" : "Sign in with Discord";
    $("gate-btn").href = why === "offline" ? "/admin/" : "/signin/?admin=1&back=%2Fadmin%2F";
  }

  // ---- "Sure?" buttons ------------------------------------------------------------------------
  // Buttons that do something big need a second press within 4 seconds (no confirm() boxes: they don't open in
  // Discord). The armed state is kept by key, so the 4-second redraw doesn't quietly undo the first press.
  function armed(btn, key, run) {
    const label = btn.textContent;
    const look = on => {
      btn.classList.toggle("armed", on);
      btn.textContent = on ? (label === "×" ? "×?" : "Sure?") : label;
    };
    const left = (armedUntil.get(key) || 0) - Date.now();
    if (left > 0) {                                   // pressed once before this redraw: still waiting for the second
      look(true);
      setTimeout(() => { if (btn.isConnected) look(false); }, left);
    }
    btn.addEventListener("click", () => {
      if ((armedUntil.get(key) || 0) > Date.now()) {
        armedUntil.delete(key);
        look(false);
        run();
        return;
      }
      armedUntil.set(key, Date.now() + 4000);
      look(true);
      if (btn.dataset.confirm) toast(btn.dataset.confirm);
      setTimeout(() => { if ((armedUntil.get(key) || 0) <= Date.now()) look(false); }, 4000);
    });
  }

  // ---- Drawing -------------------------------------------------------------------------------
  function stat(label, value, cls) {
    const d = el("div", "ace-stat " + (cls || ""));
    d.append(el("b", "", String(value)), el("small", "", label));
    return d;
  }

  function draw(s) {
    last = s;
    lastAt = Date.now();
    failing = false;
    const t = s.totals, sv = s.server;
    $("stats").replaceChildren(
      stat("server", "Online", "up"), stat("people on", t.online), stat("games being played", t.playing),
      stat("rooms open", `${t.rooms} / ${sv.maxRooms}`), stat("watching", t.watching), stat("up for", ago(sv.uptime)));

    const kv = el("dl", "kv");
    const add = (k, v) => { kv.append(el("dt", "", k), el("dd", "", v)); };
    add("Running", sv.commit || "(commit unknown)");
    add("Started", new Date(sv.started * 1000).toLocaleString());
    add("Memory", sv.memoryMB != null ? `${sv.memoryMB} MB` : "unknown");
    add("Connections", `${sv.sockets} sockets, ${sv.threads} threads, Python ${sv.python}, pid ${sv.pid}`);
    const ad = s.autoDeploy && s.autoDeploy.games;
    if (ad) add("Auto deploy", Object.entries(ad).map(([k, v]) => `${k}: ${v}`).join(" · ").slice(0, 240));
    $("server").replaceChildren(...kv.childNodes);
    $("server").className = "kv";

    drawPending();
    $("restart-note").textContent = sv.canRestart
      ? "Restarts go through ACE Status on the PC, like Jerry's PC tab. Rooms come back in a few seconds; saved games (Board, Tabletop, casino money) are kept."
      : sv.restartNote || "";

    // The pause message is only filled in from the server while you're not writing in it (see wiring below).
    if (document.activeElement !== $("pause-text") && !$("pause-text").dataset.dirty) $("pause-text").value = s.pauseText || "";
    $("pause").checked = !!s.paused;

    drawGraph(s.graph || [], t.online);
    drawRecentNotices(s.actions || []);
    drawRooms();
    drawGames();
    drawActions(s.actions || []);
    drawAlerts();
    everySecond();
  }

  // The planned restart / stop, with a countdown that ticks every second between status calls.
  function drawPending() {
    if (!last) return;
    const p = last.pending, box = $("pending"), sv = last.server;
    box.hidden = !p;
    if (p) {
      const what = p.verb === "stop" ? "Stop" : "Restart";
      const left = p.in != null ? Math.max(0, p.in - Math.floor((Date.now() - lastAt) / 1000)) : null;
      const txt = p.handed ? `${what}: ACE Status is on it now…` :
        p.mode === "empty" ? `${what} waiting until nobody is on (asked by ${p.by}). ${plural(last.totals.online, "person")} on, ${plural(last.totals.playing, "game")} going.` :
        `${what} in ${left}s (asked by ${p.by}).`;
      const cancel = el("button", "btn sm", "Cancel");
      cancel.hidden = p.handed;
      cancel.onclick = () => act({ op: "cancel" }, "Cancelled.").catch(() => {});
      box.replaceChildren(el("span", "", txt), cancel);
    }
    document.querySelectorAll("[data-op=restart],[data-op=stop]").forEach(b => { b.disabled = !sv.canRestart || !!p; });
  }

  // The strip under the top bar: anything that's "not normal" right now, so it's never missed further down.
  function drawAlerts() {
    const box = $("alerts");
    const items = [];
    if (failing) items.push(["bad", last ? `The games server stopped answering (last heard ${ago(Math.round((Date.now() - lastAt) / 1000))} ago).` : "The games server isn't answering."]);
    if (last) {
      if (last.paused) items.push(["warn", "New games are paused." + (last.pauseText ? ` People see: "${last.pauseText}"` : "")]);
      const off = last.games.filter(g => g.off);
      if (off.length) items.push(["warn", `Switched off: ${off.map(g => g.name).join(", ")}.`]);
      if (last.pending) items.push(["warn", $("pending").textContent.replace(/Cancel$/, "").trim()]);
      if (last.totals.rooms >= last.server.maxRooms * 0.9) items.push(["warn", `Rooms are nearly full (${last.totals.rooms} of ${last.server.maxRooms}).`]);
    }
    if (expires) {
      const left = expires - Date.now() / 1000;
      if (left < 15 * 60) {
        const a = el("a", "", "Sign in again");
        a.href = "/signin/?admin=1&back=%2Fadmin%2F";
        items.push(["warn", `This sign-in stops working in ${ago(Math.max(0, Math.round(left)))}. `, a]);
      }
    }
    box.hidden = !items.length;
    box.replaceChildren(...items.map(([kind, text, extra]) => {
      const d = el("div", "alert " + kind, text);
      if (extra) d.append(extra);
      return d;
    }));
  }

  // "People on, last 24 h": a small SVG line of the busiest minute in each 5 minutes (server/admin.py _graph).
  function drawGraph(points, now) {
    const box = $("graph");
    const NS = "http://www.w3.org/2000/svg";
    const W = 600, H = 90, PAD = 4;
    if (points.length < 2) {
      box.replaceChildren(el("p", "note", "The graph fills in over the next few minutes (it starts again whenever the server restarts)."));
      $("graph-peak").textContent = "";
      return;
    }
    const t0 = points[0][0], t1 = points[points.length - 1][0] || t0 + 1;
    const peak = Math.max(1, ...points.map(p => p[1]));
    const x = t => PAD + (W - PAD * 2) * (t - t0) / Math.max(1, t1 - t0);
    const y = v => H - PAD - (H - PAD * 2) * v / peak;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("role", "img");
    const busiest = points.reduce((a, b) => (b[1] > a[1] ? b : a));
    svg.setAttribute("aria-label", `People on over the last ${ago(t1 - t0)}: busiest ${busiest[1]}, now ${now}.`);
    const line = points.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
    const area = document.createElementNS(NS, "polygon");
    area.setAttribute("points", `${x(t0)},${H - PAD} ${line} ${x(t1)},${H - PAD}`);
    area.setAttribute("class", "area");
    const pl = document.createElementNS(NS, "polyline");
    pl.setAttribute("points", line);
    pl.setAttribute("class", "line");
    svg.append(area, pl);
    // Hover: which time and how many, from the nearest point.
    const tip = $("graph-tip");
    svg.onmousemove = e => {
      const r = svg.getBoundingClientRect();
      const at = t0 + (t1 - t0) * Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      const p = points.reduce((a, b) => (Math.abs(b[0] - at) < Math.abs(a[0] - at) ? b : a));
      tip.textContent = `${new Date(p[0] * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}: ${plural(p[1], "person")} on, ${plural(p[2], "room")}, ${plural(p[3], "game")} going`;
    };
    svg.onmouseleave = () => { tip.textContent = ""; };
    box.replaceChildren(svg);
    $("graph-peak").textContent = `busiest ${busiest[1]} at ${new Date(busiest[0] * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · since ${new Date(t0 * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }

  // The last few messages sent, as buttons that put the text back in the box (for "back in 5" type repeats).
  function drawRecentNotices(actions) {
    const seen = new Set();
    const texts = actions.filter(a => a.op === "notice" && a.text && !seen.has(a.text) && seen.add(a.text)).slice(0, 4);
    $("recent-notices").replaceChildren(...texts.map(a => {
      const b = el("button", "chip", a.text.length > 40 ? a.text.slice(0, 38) + "…" : a.text);
      b.title = "Use this message again";
      b.onclick = () => { $("notice").value = a.text; $("notice-kind").value = a.kind === "warn" ? "warn" : "info"; $("notice").focus(); };
      return b;
    }));
  }

  function drawRooms() {
    if (!last) return;
    // Don't rebuild under someone typing a room message: the next status redraws once they've left the box.
    if ($("rooms").contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
    const f = $("room-filter").value.trim().toLowerCase();
    const list = last.rooms.filter(r => !f || [r.room, r.title, r.game, ...r.people.map(p => p.name)].join(" ").toLowerCase().includes(f));
    $("rooms-count").textContent = last.rooms.length ? `${list.length} of ${last.rooms.length}` : "";
    if (!list.length) return $("rooms").replaceChildren(el("div", "empty", last.rooms.length ? "No room matches." : "No rooms open."));
    $("rooms").replaceChildren(...list.map(roomCard));
  }

  function roomCard(r) {
    const card = el("div", "room" + (r.online ? " live" : ""));
    const h = el("h3", "", r.title);
    h.append(el("code", "", r.room));
    const meta = el("div", "meta");
    meta.append(el("span", "tag" + (r.inGame ? " on" : ""), r.inGame ? "game on" : r.phase || "lobby"));
    if (r.discord) meta.append(el("span", "tag", "Discord call"));
    if (r.keeps) meta.append(el("span", "tag", "kept room"));
    meta.append(el("span", "", `${r.online} on · idle ${ago(r.idle)}`));
    const people = el("div", "people");
    for (const p of r.people) people.append(personChip(r, p));
    if (!r.people.length) people.append(el("span", "empty", "Nobody in it."));
    card.append(h, meta, people);

    // People removed from this room who are still waiting out their 10 minutes: let them back in early.
    if (r.bans && r.bans.length) {
      const bans = el("div", "bans");
      bans.append(el("small", "", "Removed:"));
      for (const b of r.bans) {
        const chip = el("span", "ban", `${b.name} · ${ago(b.left)} left`);
        const undo = el("button", "", "Let back in");
        undo.onclick = () => act({ op: "unban", room: r.room, player: b.player }, `${b.name} can come back in now.`).catch(() => {});
        chip.append(undo);
        bans.append(chip);
      }
      card.append(bans);
    }

    const btns = el("div", "buttons");
    const open = el("a", "btn ghost sm", "Watch");
    open.href = gamePath(r.game) + "?room=" + encodeURIComponent(r.room) + "&watch=1";
    open.target = "_blank";
    open.rel = "noopener";
    const msg = el("button", "btn ghost sm" + (openMsg === r.room ? " on" : ""), "Message");
    msg.onclick = () => { openMsg = openMsg === r.room ? "" : r.room; drawRooms(); if (openMsg) { const i = document.querySelector(`[data-msg="${CSS.escape(r.room)}"]`); if (i) i.focus(); } };
    const close = el("button", "btn danger sm", "Close room");
    armed(close, "close:" + r.room, () => act({ op: "close_room", room: r.room }, `Room ${r.room} closed.`).catch(() => {}));
    btns.append(open, msg, close);
    card.append(btns);

    // This room's own message box (opened with Message): only the people in this room see it.
    if (openMsg === r.room) {
      const row = el("form", "msgrow");
      const input = el("input");
      input.maxLength = 300;
      input.placeholder = `Message to ${r.room} only`;
      input.dataset.msg = r.room;
      input.value = drafts.get(r.room) || "";
      input.oninput = () => drafts.set(r.room, input.value);
      const warn = el("label", "inline");
      const wbox = el("input");
      wbox.type = "checkbox";
      warn.append(wbox, document.createTextNode("warning"));
      const send = el("button", "btn primary sm", "Send");
      row.onsubmit = e => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return input.focus();
        act({ op: "notice", room: r.room, text, kind: wbox.checked ? "warn" : "info" }, `Sent to ${r.room}.`)
          .then(() => { drafts.delete(r.room); openMsg = ""; input.blur(); drawRooms(); }).catch(() => {});
      };
      row.append(input, warn, send);
      card.append(row);
    }
    return card;
  }

  function personChip(r, p) {
    const chip = el("span", "person" + (p.online ? " online" : " off") + (p.bot ? " bot" : "") + (p.watching ? " watch" : "") + (p.kicked ? " kicked" : ""));
    chip.append(el("span", "dot"));
    const bits = [p.name];
    if (p.host) bits.push("★ leader");
    if (p.seat != null) bits.push(`seat ${p.seat + 1}`);
    if (p.watching) bits.push("watching");
    if (p.bot) bits.push("bot");
    if (p.kicked) bits.push("removed");
    else if (!p.online && !p.bot && p.away) bits.push(`away ${ago(p.away)}`);
    if (p.outside) bits.push("MC/Roblox");
    if (p.discord) bits.push("Discord");
    chip.append(el("span", "", bits.join(" · ")));
    chip.title = p.id;
    // ★ = make leader (only for real people with a place in the room, and not the leader already).
    if (!p.bot && !p.watching && !p.kicked && !p.host) {
      const star = el("button", "lead", "★");
      star.title = `Make ${p.name} the leader of ${r.room}`;
      star.setAttribute("aria-label", star.title);
      armed(star, `lead:${r.room}:${p.id}`, () => act({ op: "leader", room: r.room, player: p.id }, `${p.name} is the leader now.`).catch(() => {}));
      chip.append(star);
    }
    if (!p.bot && !p.kicked) {
      const x = el("button", "", "×");
      x.title = `Remove ${p.name} (10 min ban from this room)`;
      x.setAttribute("aria-label", x.title);
      armed(x, `kick:${r.room}:${p.id}`, () => act({ op: "kick", room: r.room, player: p.id }, `${p.name} removed.`).catch(() => {}));
      chip.append(x);
    }
    return chip;
  }

  function drawGames() {
    if (!last) return;
    const only = $("only-active").checked;
    const f = $("game-filter").value.trim().toLowerCase();
    // Off games first (so they're easy to find again), then busiest, then A-Z.
    const list = last.games.filter(g => (!only || g.rooms) && (!f || (g.name + " " + g.id).toLowerCase().includes(f)))
      .sort((a, b) => b.off - a.off || b.rooms - a.rooms || a.name.localeCompare(b.name));
    const offCount = last.games.filter(g => g.off).length;
    $("all-on").hidden = !offCount;
    $("all-on").textContent = `Turn all ${offCount} back on`;
    $("games-count").textContent = `${last.games.length} games · ${offCount} off`;
    if (!list.length) return $("games").replaceChildren(el("div", "empty", "No game matches."));
    $("games").replaceChildren(...list.map(g => {
      const row = el("div", "game" + (g.off ? " isoff" : ""));
      const name = el("span", "name", g.name);
      name.append(el("br"), el("small", "", `${g.id} · ${plural(g.rooms, "room")}, ${g.online} on` + (g.hidden ? " · hidden" : "")));
      const sw = el("label", "switch small");
      const box = el("input");
      box.type = "checkbox";
      box.checked = g.off;
      box.onchange = () => act({ op: "game_off", game: g.id, on: box.checked }, `${g.name} ${box.checked ? "switched off" : "back on"}.`).catch(() => {});
      sw.append(box, document.createTextNode("Off"));
      row.append(name, sw);
      if (g.rooms) {
        const close = el("button", "btn danger sm", "Close all");
        close.title = `Close every ${g.name} room now`;
        armed(close, "closegame:" + g.id, () => act({ op: "close_game", game: g.id }, `Every ${g.name} room closed.`).catch(() => {}));
        row.append(close);
      }
      return row;
    }));
  }

  // The admin action log in plain words ("Mario removed Sam from KQZT").
  function describe(a) {
    const who = a.name || "someone";
    const room = a.room ? ` in ${a.room}` : "";
    switch (a.op) {
      case "notice": return `${a.kind === "warn" ? "warned" : "messaged"} ${a.room ? a.room : "everyone"}: "${a.text}"`;
      case "close_room": return `closed room ${a.room}`;
      case "close_game": return `closed every ${a.game} room${a.rooms && a.rooms.length ? ` (${a.rooms.join(", ")})` : " (none were open)"}`;
      case "kick": return `removed ${who}${room}`;
      case "unban": return `let ${who} back into ${a.room}`;
      case "leader": return `made ${who} the leader${room}`;
      case "pause": return a.on ? `paused new games${a.text ? ` ("${a.text}")` : ""}` : "allowed new games again";
      case "game_off": return `switched ${a.game} ${a.off ? "off" : "back on"}`;
      case "all_on": return `switched every game back on (${(a.games || []).join(", ")})`;
      case "restart": return a.when === "empty" ? "planned a restart for when nobody's on" : `restarted the server${a.seconds ? ` with a ${a.seconds}s warning` : ""}`;
      case "stop": return a.when === "empty" ? "planned a stop for when nobody's on" : "stopped the server";
      case "cancel": return "cancelled the planned restart / stop";
      case "signout_all": return "signed every admin out";
      default: {
        const rest = Object.entries(a).filter(([k]) => !["at", "by", "id", "op"].includes(k)).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ");
        return `${String(a.op).replace(/_/g, " ")}${rest ? " (" + rest + ")" : ""}`;
      }
    }
  }

  function drawActions(list) {
    $("actions").replaceChildren(...(list.length ? list.map(a => {
      const li = el("li");
      li.append(el("time", "", new Date(a.at * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })));
      li.append(el("b", "", a.by + " "), document.createTextNode(describe(a)));
      return li;
    }) : [el("li", "", "Nothing yet.")]));
  }

  async function act(body, ok) {
    try {
      const d = await call("action", body);
      if (d.status) draw(d.status);
      if (d.error) toast(d.error, true);
      else if (ok) toast(ok);
      return d;
    } catch (e) {
      if (e.message !== "signed out") toast(e.message === "Failed to fetch" ? "The games server didn't answer." : e.message, true);
      throw e;
    }
  }

  async function refresh() {
    try {
      draw(await call("status"));
    } catch (e) {
      if (e.message === "signed out") return;
      failing = true;
      $("stats").replaceChildren(stat("server", e.message === "Failed to fetch" ? "Not answering" : "Error", "down"));
      const p = last && last.pending;
      if (p && p.handed) $("stats").append(stat("", p.verb === "stop" ? "Stopped (as asked)" : "Restarting…"));
      drawAlerts();
    }
  }

  // ---- Server log ------------------------------------------------------------------------------
  const BAD = /error|traceback|exception|failed|crash/i;
  async function loadLog() {
    try {
      const d = await call("log", { n: 500 });
      logLines = d.lines || [];
      drawLog();
    } catch { /* shown by refresh */ }
  }

  function drawLog() {
    const only = $("log-problems").checked;
    const q = $("log-search").value.trim().toLowerCase();
    const pre = $("log");
    const atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
    const shown = logLines.filter(l => (!only || BAD.test(l)) && (!q || l.toLowerCase().includes(q)));
    pre.replaceChildren(...(shown.length ? shown.map(l => el("span", BAD.test(l) ? "bad" : "", l + "\n"))
      : [el("span", "", logLines.length ? "No line matches." : "Nothing in the log yet.")]));
    $("log-count").textContent = logLines.length ? `${shown.length} of ${logLines.length} lines` : "";
    if (atEnd) pre.scrollTop = pre.scrollHeight;
  }

  function startLogTimer() {
    clearInterval(logTimer);
    if ($("log-live").checked) logTimer = setInterval(() => { if (!document.hidden && token) loadLog(); }, 12000);
  }

  // ---- Wiring --------------------------------------------------------------------------------
  document.querySelectorAll("[data-op]").forEach(b => {
    const body = () => ({ op: b.dataset.op, when: b.dataset.when, seconds: Number($("warn").value) });
    const msg = { restart: b.dataset.when === "empty" ? "Restart planned for when nobody's on." : "Restart planned.", stop: "Stop planned.", signout_all: "Every admin sign-in stopped working." }[b.dataset.op];
    if (b.dataset.op === "restart" && b.dataset.when === "empty") b.onclick = () => act(body(), msg).catch(() => {});
    else armed(b, "op:" + b.dataset.op, () => act(body(), msg).then(() => { if (b.dataset.op === "signout_all") gate(); }).catch(() => {}));
  });
  $("notice-form").onsubmit = e => {
    e.preventDefault();
    const text = $("notice").value.trim();
    if (!text) return $("notice").focus();
    act({ op: "notice", text, kind: $("notice-kind").value }, "Sent to everyone.").then(() => { $("notice").value = ""; }).catch(() => {});
  };
  // Ctrl+Enter in the message box sends it.
  $("notice").onkeydown = e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("notice-form").requestSubmit(); } };
  $("pause").onchange = () => act({ op: "pause", on: $("pause").checked, text: $("pause-text").value }, $("pause").checked ? "New games paused." : "New games allowed again.")
    .then(() => { delete $("pause-text").dataset.dirty; }).catch(() => {});
  // The pause message is saved when you leave the box, paused or not, so it's there for next time (before, it was
  // lost unless new games were already paused).
  $("pause-text").oninput = () => { $("pause-text").dataset.dirty = "1"; };
  $("pause-text").onchange = () => act({ op: "pause", on: $("pause").checked, text: $("pause-text").value }, "Message saved.")
    .then(() => { delete $("pause-text").dataset.dirty; }).catch(() => {});
  $("all-on").onclick = () => act({ op: "all_on" }, "Every game is back on.").catch(() => {});

  // Filters and switches, remembered between visits.
  for (const [id, key] of [["only-active", "onlyActive"], ["log-problems", "logProblems"], ["log-live", "logLive"]]) {
    $(id).checked = ls.get(key, id === "log-live");
    $(id).addEventListener("change", () => ls.set(key, $(id).checked));
  }
  $("room-filter").oninput = drawRooms;
  $("game-filter").oninput = drawGames;
  $("only-active").onchange = drawGames;
  $("log-refresh").onclick = loadLog;
  $("log-problems").onchange = drawLog;
  $("log-search").oninput = drawLog;
  $("log-live").onchange = startLogTimer;
  $("log-copy").onclick = async () => {
    const text = [...$("log").childNodes].map(n => n.textContent).join("");
    try { await navigator.clipboard.writeText(text); toast("Log copied."); } catch { toast("Couldn't copy (the browser said no).", true); }
  };
  $("signout").onclick = () => { ss.set("ace-admin-denied", ""); gate(); };

  // "/" jumps to the room filter (unless you're typing somewhere), Esc clears it.
  document.addEventListener("keydown", e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === "/" && !typing && !$("app").hidden) { e.preventDefault(); $("room-filter").focus(); }
    if (e.key === "Escape" && document.activeElement === $("room-filter")) { $("room-filter").value = ""; drawRooms(); $("room-filter").blur(); }
  });
  // Coming back to the tab: catch up straight away instead of waiting for the next 4-second tick.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && token && !$("app").hidden) { refresh(); if ($("log-live").checked) loadLog(); } });

  // Once a second: the restart countdown, "updated Xs ago", and the time left on this sign-in.
  function everySecond() {
    if (!last) return;
    drawPending();
    const age = Math.round((Date.now() - lastAt) / 1000);
    $("updated").textContent = failing ? "not answering" : age > 6 ? `updated ${ago(age)} ago` : "live";
    $("updated").className = "updated" + (failing ? " bad" : age > 6 ? " stale" : "");
    if (expires) $("who-left").textContent = `· ${ago(Math.max(0, Math.round(expires - Date.now() / 1000)))} left`;
    if (Date.now() / 1000 > expires - 15 * 60 && Math.round(Date.now() / 1000) % 15 === 0) drawAlerts();
  }

  async function start() {
    if (!token) return gate();
    try {
      const me = await call("me");
      ss.set("ace-admin-denied", "");
      expires = me.expires || 0;
      $("who").replaceChildren(el("span", "", `Signed in as ${me.user.name}`), Object.assign(el("small", ""), { id: "who-left" }));
      $("signout").hidden = false;
      $("gate").hidden = true;
      $("app").hidden = false;
      await refresh();
      loadLog();
      timer = setInterval(() => { if (!document.hidden) refresh(); }, 4000);
      startLogTimer();
      tick = setInterval(everySecond, 1000);
    } catch (e) {
      if (e.message !== "signed out") gate(e.message === "Failed to fetch" ? "offline" : "");
    }
  }
  start();
})();
