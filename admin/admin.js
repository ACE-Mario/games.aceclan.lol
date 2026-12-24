// games.aceclan.lol/admin: the ACE host's control panel (server side: server/admin.py).
// Sign-in: /signin/?admin=1 asks Discord who you are; the games server gives a token only to the Discord ids in
// ADMIN_DISCORD_IDS (server/discord.env). The token is kept in this tab only (sessionStorage) and sent with
// every request as text/plain JSON, so there's no CORS preflight.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const SERVER = AceLive.SERVER;
  const ss = {
    get: k => { try { return sessionStorage.getItem(k) || ""; } catch { return ""; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* storage blocked */ } },
  };
  let token = ss.get("ace-admin-token");
  let last = null;              // the last status from the server
  let timer = 0;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const ago = s => s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h`;
  const gamePath = id => (window.AcePaths ? AcePaths.path(id) : "/" + id + "/");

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
    token = "";
    ss.set("ace-admin-token", "");
    $("app").hidden = true;
    $("signout").hidden = true;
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

  // ---- Drawing -------------------------------------------------------------------------------
  function stat(label, value, cls) {
    const d = el("div", "ace-stat " + (cls || ""));
    d.append(el("b", "", String(value)), el("small", "", label));
    return d;
  }

  function draw(s) {
    last = s;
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

    const p = s.pending, box = $("pending");
    box.hidden = !p;
    if (p) {
      const what = p.verb === "stop" ? "Stop" : "Restart";
      const txt = p.handed ? `${what}: ACE Status is on it now…` :
        p.mode === "empty" ? `${what} waiting until nobody is on (asked by ${p.by}).` :
        `${what} in ${p.in}s (asked by ${p.by}).`;
      const cancel = el("button", "btn sm", "Cancel");
      cancel.hidden = p.handed;
      cancel.onclick = () => act({ op: "cancel" }, "Cancelled.");
      box.replaceChildren(el("span", "", txt), cancel);
    }
    document.querySelectorAll("[data-op=restart],[data-op=stop]").forEach(b => { b.disabled = !sv.canRestart || !!p; });
    $("restart-note").textContent = sv.canRestart
      ? "Restarts go through ACE Status on the PC, like Jerry's PC tab. Rooms come back in a few seconds; saved games (Board, Tabletop, casino money) are kept."
      : sv.restartNote || "";

    if (document.activeElement !== $("pause-text")) $("pause-text").value = s.pauseText || "";
    $("pause").checked = !!s.paused;

    drawRooms();
    drawGames();
    drawActions(s.actions || []);
  }

  function drawRooms() {
    if (!last) return;
    const f = $("room-filter").value.trim().toLowerCase();
    const list = last.rooms.filter(r => !f || [r.room, r.title, r.game, ...r.people.map(p => p.name)].join(" ").toLowerCase().includes(f));
    if (!list.length) return $("rooms").replaceChildren(el("div", "empty", last.rooms.length ? "No room matches." : "No rooms open."));
    $("rooms").replaceChildren(...list.map(r => {
      const card = el("div", "room" + (r.online ? " live" : ""));
      const h = el("h3", "", r.title);
      h.append(el("code", "", r.room));
      const meta = el("div", "meta");
      meta.append(el("span", "tag" + (r.inGame ? " on" : ""), r.inGame ? "game on" : r.phase || "lobby"));
      if (r.discord) meta.append(el("span", "tag", "Discord call"));
      if (r.keeps) meta.append(el("span", "tag", "kept room"));
      meta.append(el("span", "", `${r.online} on · idle ${ago(r.idle)}`));
      const people = el("div", "people");
      for (const p of r.people) {
        const chip = el("span", "person" + (p.online ? " online" : " off") + (p.bot ? " bot" : "") + (p.watching ? " watch" : ""));
        chip.append(el("span", "dot"));
        const bits = [p.name];
        if (p.host) bits.push("★");
        if (p.seat != null) bits.push(`seat ${p.seat + 1}`);
        if (p.watching) bits.push("watching");
        if (p.bot) bits.push("bot");
        if (p.outside) bits.push("MC/Roblox");
        if (p.discord) bits.push("Discord");
        chip.append(el("span", "", bits.join(" · ")));
        chip.title = p.id;
        if (!p.bot) {
          const x = el("button", "", "×");
          x.title = `Remove ${p.name} (10 min ban from this room)`;
          armed(x, () => act({ op: "kick", room: r.room, player: p.id }, `${p.name} removed.`));
          chip.append(x);
        }
        people.append(chip);
      }
      if (!r.people.length) people.append(el("span", "empty", "Nobody in it."));
      const btns = el("div", "buttons");
      const open = el("a", "btn ghost sm", "Watch");
      open.href = gamePath(r.game) + "?room=" + encodeURIComponent(r.room) + "&watch=1";
      open.target = "_blank";
      open.rel = "noopener";
      const msg = el("button", "btn ghost sm", "Message room");
      msg.onclick = () => {
        const text = $("notice").value.trim();
        if (!text) { $("notice").focus(); return toast("Write the message in \"Message everyone\" first, then press Message room."); }
        act({ op: "notice", room: r.room, text }, `Sent to ${r.room}.`).then(() => { $("notice").value = ""; });
      };
      const close = el("button", "btn danger sm", "Close room");
      armed(close, () => act({ op: "close_room", room: r.room }, `Room ${r.room} closed.`));
      btns.append(open, msg, close);
      card.append(h, meta, people, btns);
      return card;
    }));
  }

  function drawGames() {
    if (!last) return;
    const only = $("only-active").checked;
    const list = last.games.filter(g => !only || g.rooms).sort((a, b) => b.rooms - a.rooms || a.name.localeCompare(b.name));
    $("games").replaceChildren(...list.map(g => {
      const row = el("div", "game" + (g.off ? " isoff" : ""));
      const name = el("span", "name", g.name);
      name.append(el("br"), el("small", "", `${g.id} · ${g.rooms} room${g.rooms === 1 ? "" : "s"}, ${g.online} on` + (g.hidden ? " · hidden" : "")));
      const sw = el("label", "switch small");
      const box = el("input");
      box.type = "checkbox";
      box.checked = g.off;
      box.onchange = () => act({ op: "game_off", game: g.id, on: box.checked }, `${g.name} ${box.checked ? "switched off" : "back on"}.`);
      sw.append(box, document.createTextNode("Off"));
      row.append(name, sw);
      if (g.rooms) {
        const close = el("button", "btn danger sm", "Close all");
        close.title = `Close every ${g.name} room now`;
        armed(close, () => act({ op: "close_game", game: g.id }, `Every ${g.name} room closed.`));
        row.append(close);
      }
      return row;
    }));
  }

  function drawActions(list) {
    $("actions").replaceChildren(...(list.length ? list.map(a => {
      const li = el("li");
      li.append(el("time", "", new Date(a.at * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })));
      const rest = Object.entries(a).filter(([k]) => !["at", "by", "id", "op"].includes(k)).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ");
      li.append(document.createTextNode(`${a.by}: ${a.op.replace(/_/g, " ")}${rest ? " (" + rest + ")" : ""}`));
      return li;
    }) : [el("li", "", "Nothing yet.")]));
  }

  // Buttons that do something big need a second press within 4 seconds (no confirm() boxes).
  function armed(btn, run) {
    btn.addEventListener("click", () => {
      if (btn.classList.contains("armed")) {
        btn.classList.remove("armed");
        clearTimeout(btn._t);
        btn.textContent = btn._label;
        run();
        return;
      }
      btn._label = btn.textContent;
      btn.classList.add("armed");
      btn.textContent = btn.textContent === "×" ? "×?" : "Sure?";
      if (btn.dataset.confirm) toast(btn.dataset.confirm);
      btn._t = setTimeout(() => { btn.classList.remove("armed"); btn.textContent = btn._label; }, 4000);
    });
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
      $("stats").replaceChildren(stat("server", e.message === "Failed to fetch" ? "Not answering" : "Error", "down"));
      const p = last && last.pending;
      if (p && p.handed) $("stats").append(stat("", p.verb === "stop" ? "Stopped (as asked)" : "Restarting…"));
    }
  }

  async function loadLog() {
    try {
      const d = await call("log", { n: 300 });
      const bad = /error|traceback|exception|failed|crash/i;
      const only = $("log-problems").checked;
      const pre = $("log");
      const atEnd = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
      pre.replaceChildren(...d.lines.filter(l => !only || bad.test(l)).map(l => {
        const s = el("span", bad.test(l) ? "bad" : "", l + "\n");
        return s;
      }));
      if (atEnd) pre.scrollTop = pre.scrollHeight;
    } catch { /* shown by refresh */ }
  }

  // ---- Wiring --------------------------------------------------------------------------------
  document.querySelectorAll("[data-op]").forEach(b => {
    const body = () => ({ op: b.dataset.op, when: b.dataset.when, seconds: Number($("warn").value) });
    const msg = { restart: b.dataset.when === "empty" ? "Restart planned for when nobody's on." : "Restart planned.", stop: "Stop planned.", signout_all: "Every admin sign-in stopped working." }[b.dataset.op];
    if (b.dataset.op === "restart" && b.dataset.when === "empty") b.onclick = () => act(body(), msg);
    else armed(b, () => act(body(), msg).then(() => { if (b.dataset.op === "signout_all") gate(); }).catch(() => {}));
  });
  $("send-notice").onclick = () => {
    const text = $("notice").value.trim();
    if (!text) return $("notice").focus();
    act({ op: "notice", text }, "Sent to everyone.").then(() => { $("notice").value = ""; }).catch(() => {});
  };
  $("pause").onchange = () => act({ op: "pause", on: $("pause").checked, text: $("pause-text").value }, $("pause").checked ? "New games paused." : "New games allowed again.").catch(() => {});
  $("pause-text").onchange = () => { if ($("pause").checked) act({ op: "pause", on: true, text: $("pause-text").value }, "Message saved.").catch(() => {}); };
  $("room-filter").oninput = drawRooms;
  $("only-active").onchange = drawGames;
  $("log-refresh").onclick = loadLog;
  $("log-problems").onchange = loadLog;
  $("signout").onclick = () => { ss.set("ace-admin-denied", ""); gate(); };

  async function start() {
    if (!token) return gate();
    try {
      const me = await call("me");
      ss.set("ace-admin-denied", "");
      $("who").textContent = `Signed in as ${me.user.name}`;
      $("signout").hidden = false;
      $("gate").hidden = true;
      $("app").hidden = false;
      await refresh();
      loadLog();
      timer = setInterval(() => { if (!document.hidden) refresh(); }, 4000);
      setInterval(() => { if (!document.hidden && token) loadLog(); }, 12000);
    } catch (e) {
      if (e.message !== "signed out") gate(e.message === "Failed to fetch" ? "offline" : "");
    }
  }
  start();
})();
