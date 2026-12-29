// Ace Agents, online mode. Everyone plays from their own device; the live server
// (server/games/agents.py) keeps the game and only sends the key to spymasters.
// Started by main.js with either { room: "KQTZ" } to join or { create: { pack } } to make a room.
window.startOnlineGame = function (opts, onFail) {
  "use strict";
  const $ = id => document.getElementById(id);
  const TEAMS = { red: "Red", purple: "Purple" };
  const ROWS = "ABCDE";
  const coord = i => ROWS[Math.floor(i / 5)] + (i % 5 + 1);

  let room = opts.room || null;
  let pendingCreate = opts.create || null;
  let watching = !!opts.watch;                      // ?watch=1: a spectator sees the board like an operative, never the key
  let state = null;
  let lastAnimated = null, drawnOnce = false, wasOver = null;
  let wasStarted = null;
  let errTimer = 0;

  // ---- Board cards (built once, updated on every state) ----
  const grid = $("grid");
  grid.innerHTML = "";
  const cards = Array.from({ length: 25 }, (_, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "card";
    b.innerHTML = `<span class="coord">${coord(i)}</span><span class="word"></span><span class="marks"></span>` +
      `<span class="mark-btn" role="button" tabindex="-1" title="Mark it for your team (right-click)" aria-label="Mark">📌</span>`;
    b.style.setProperty("--i", String((i % 5) + Math.floor(i / 5)));   // diagonal light-up order
    b.addEventListener("click", e => {
      if (e.target.closest(".mark-btn") || e.shiftKey) { e.preventDefault(); send("mark", { index: i }); return; }
      if (planning()) { togglePlan(i); return; }       // spymaster: tick it as one this clue is for
      if (AgentsPick.tap(i)) send("reveal", { index: i });   // first tap only picks it out (pick.js)
    });
    b.addEventListener("contextmenu", e => {
      if (!b.classList.contains("markable")) return;
      e.preventDefault();
      send("mark", { index: i });
    });
    grid.appendChild(b);
    return b;
  });
  AgentsPick.attach(cards, i => send("reveal", { index: i }));
  AgentsPick.enabled = () => !!(state && canRevealNow(state));

  // ---- Spymaster planning: tap your own cards to tick the ones a clue is meant for. Only on this
  // screen (nobody else sees the ticks); the clue number fills itself in. Cleared when the clue is given.
  const planned = new Set();
  const planning = () => {
    if (!state || !state.started || state.winner || state.spectating) return false;
    const me = state.players.find(p => p.id === state.you) || {};
    return me.role === "spymaster" && !!me.team;
  };
  function togglePlan(i) {
    if (planned.has(i)) planned.delete(i); else planned.add(i);
    const n = [...planned].filter(j => state.cards[j] && state.cards[j].role === myTeam()).length;
    if (n && $("clueNum")) $("clueNum").value = String(Math.min(9, n));
    render();
  }
  const myTeam = () => ((state && state.players.find(p => p.id === state.you)) || {}).team;
  function canRevealNow(s) {
    const me = s.players.find(p => p.id === s.you) || {};
    return s.started && !s.winner && !s.spectating && me.team === s.turn && me.role === "operative" && !!s.clue;
  }
  let lastTurnKey = "";

  // ---- Talking to the server ----
  const socket = AceLive.connect();

  function showError(msg) {
    const el = $("actionError");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(errTimer);
    errTimer = setTimeout(() => { el.hidden = true; }, 5000);
  }

  function send(type, extra = {}) {
    if (state && state.spectating && type !== "rename") return showError("You're only watching. Press Play to join the room.");
    socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => {
      if (err) showError("The server didn't answer. Check your connection and try again.");
      else if (res && res.error) showError(res.error);
    });
  }

  function fail(msg) {
    socket.disconnect();
    onFail(msg, room);
  }

  function enter() {
    const base = { playerId: AceLive.playerId(), name: AceLive.name() };
    if (pendingCreate) {
      socket.timeout(8000).emit("create", { ...base, game: "agents", options: pendingCreate }, (err, res) => {
        if (err) return fail("The game server didn't answer. Try again in a moment.");
        if (res.error) return fail(res.error);
        pendingCreate = null;
        room = res.room;
        history.replaceState(null, "", "?room=" + room);
      });
    } else {
      if (watching) { base.spectate = true; if (!base.name) delete base.name; }
      socket.timeout(8000).emit("join", { ...base, room }, (err, res) => {
        if (err) return setConn("Can't reach the game server. Retrying…");
        if (res.error) return fail(res.error);
      });
    }
  }

  function setConn(msg) {
    $("connNote").textContent = msg || "";
    $("connNote").hidden = !msg;
  }

  socket.on("connect", () => { setConn(""); enter(); });     // also rejoins after a dropout
  socket.on("disconnect", () => setConn("Connection lost. Reconnecting…"));
  socket.on("connect_error", () => setConn(state
    ? "Connection lost. Reconnecting…"
    : "Can't reach the game server. It may be switched off. Retrying…"));
  socket.on("state", s => { state = s; render(); });
  socket.on("kicked", m => fail((m && m.message) || "The leader removed you from this room."));

  // ---- Spectating: a bar over the board with a Play button ----
  const specBar = document.createElement("div");
  specBar.className = "spectate-bar";
  specBar.hidden = true;
  specBar.setAttribute("role", "status");
  specBar.innerHTML = `<span class="eye" aria-hidden="true">👀</span><span class="t"><b>Watching live</b>` +
    `<small>You see the board like an operative. Never the spymasters' key.</small></span><button class="btn primary" type="button">Play</button>`;
  document.querySelector("#boardView .board-col").prepend(specBar);
  specBar.querySelector("button").addEventListener("click", () => {
    if (!AceLive.name()) { location.href = "?room=" + encodeURIComponent(room); return; }
    watching = false;
    history.replaceState(null, "", "?room=" + room);
    enter();
  });

  // ---- Controls ----
  $("clueForm").addEventListener("submit", e => {
    e.preventDefault();
    const word = $("clueWord").value.trim();
    if (!word) return showError("Type a clue word first.");
    // Same rule as the server (words.js / agents.py), checked here first so the spymaster sees it straight away.
    const w = word.toLowerCase(), clash = state && state.cards.find(c => !c.revealed && c.word && AGENTS_CLUE_CLASH(w, c.word));
    if (/\s/.test(w)) return showError("Clues are one word.");
    if (clash) return showError(`"${w.toUpperCase()}" is too close to ${clash.word.toUpperCase()} on the board.`);
    send("clue", { word, num: $("clueNum").value });
    $("clueWord").value = "";
    planned.clear();
  });
  $("endTurn").addEventListener("click", () => send("end_turn"));
  $("undo").addEventListener("click", () => send("undo"));
  $("newGame").addEventListener("click", () => send("new_game", { pack: $("roomPack").value, timer: $("roomTimer").value }));
  // Rematch: same teams, words and clock; on each team the next person takes the spymaster's seat.
  const rematch = () => send("new_game", { pack: $("roomPack").value, timer: $("roomTimer").value, rotate: true });
  $("rematch").addEventListener("click", rematch);
  // The leader's own words (inside jokes, names...). Counted as they type; dealt with "Deal with these words".
  const countCustom = () => {
    const n = new Set($("customWords").value.toLowerCase().split(/[\s,;]+/).filter(w => /^[a-z][a-z'-]{1,19}$/.test(w))).size;
    $("customCount").textContent = `${n} word${n === 1 ? "" : "s"}${n < 25 ? ` (need ${25 - n} more)` : ""}`;
  };
  $("customWords").addEventListener("input", countCustom);
  $("useCustom").addEventListener("click", () =>
    send("new_game", { pack: "custom", custom_words: $("customWords").value, timer: $("roomTimer").value }));
  $("shuffleTeams").addEventListener("click", () => send("shuffle"));
  $("startGame").addEventListener("click", () => send("start"));
  document.querySelectorAll("[data-seat]").forEach(b => b.addEventListener("click", () => {
    const [team, role] = b.dataset.seat.split(":");
    send("seat", team === "watch" ? { team: null } : { team, role });
  }));
  $("renameForm").addEventListener("submit", e => {
    e.preventDefault();
    const n = $("renameInput").value.trim();
    if (!n) return;
    AceLive.setName(n);
    send("rename", { name: n });
    $("renameForm").hidden = true;
  });
  $("renameBtn").addEventListener("click", () => {
    $("renameForm").hidden = !$("renameForm").hidden;
    $("renameInput").value = AceLive.name();
    if (!$("renameForm").hidden) $("renameInput").focus();
  });
  $("copyInvite").addEventListener("click", async () => {
    const link = inviteLink();
    try {
      await navigator.clipboard.writeText(link);
      $("inviteNote").textContent = "Invite link copied. Paste it in Discord.";
    } catch {
      $("inviteNote").textContent = link;
    }
  });

  function inviteLink() {
    const u = new URL(location.href);
    u.search = "?room=" + (room || "");
    u.hash = "";
    return u.toString();
  }

  // ---- Rendering ----
  function render() {
    const s = state;
    const me = s.players.find(p => p.id === s.you) || {};
    const lobby = !s.started;
    const over = !!s.winner;
    specBar.hidden = !s.spectating;
    document.body.classList.toggle("ace-spectating", !!s.spectating);
    const myTurn = !lobby && !over && me.team === s.turn;
    const canReveal = myTurn && me.role === "operative" && !!s.clue;
    const spy = team => s.players.find(p => p.team === team && p.role === "spymaster");
    const plan = planning();
    // A new turn (or a new game) lets go of a picked-out card and the spymaster's plan.
    const turnKey = [s.started, s.turn, (s.clues || []).length, s.winner].join("|");
    if (turnKey !== lastTurnKey) { lastTurnKey = turnKey; AgentsPick.clear(); if (!plan || s.clue && me.team === s.turn) planned.clear(); }
    for (const i of [...planned]) if (!s.cards[i] || s.cards[i].revealed) planned.delete(i);
    grid.classList.toggle("can-plan", plan);

    // Board stays dark until the host presses Start game, then lights up.
    grid.classList.toggle("unlit", lobby);
    if (wasStarted === false && !lobby) {
      grid.classList.remove("light-up");
      void grid.offsetWidth;                       // restart the animation
      grid.classList.add("light-up");
      setTimeout(() => grid.classList.remove("light-up"), 1400);
    }
    wasStarted = !lobby;
    $("lobbyBar").hidden = !lobby || !!s.spectating;
    $("startGame").hidden = !(lobby && s.isHost);
    if (lobby) {
      const hostName = (s.players.find(p => p.id === s.host) || {}).name || "The leader";
      const missing = Object.keys(TEAMS).flatMap(t => {
        const m = s.players.filter(p => p.team === t);
        const need = [];
        if (!m.some(p => p.role === "spymaster")) need.push(`${TEAMS[t]} needs a spymaster`);
        if (!m.some(p => p.role === "operative")) need.push(`${TEAMS[t]} needs an operative`);
        return need;
      });
      $("lobbyText").textContent = missing.length
        ? missing.join(" · ") + "."
        : (s.isHost ? "Teams are ready. Press Start game when everyone's in." : `Teams are ready. Waiting for ${hostName} to start.`);
    }

    grid.classList.toggle("show-key", !!s.showKey);
    grid.classList.toggle("can-pick", canReveal);
    s.cards.forEach((c, i) => {
      const b = cards[i];
      b.querySelector(".word").textContent = c.word;
      const animate = i === s.lastRevealed && s.lastRevealed !== lastAnimated;
      b.className = "card" + (c.role ? " " + c.role : "") + (c.revealed ? " revealed" : "") + (animate ? " just" : "") +
        (c.word.length >= 11 ? " xlong" : c.word.length >= 9 ? " long" : "");
      b.dataset.word = c.word;
      if (animate && drawnOnce) AceFX.sound(c.role === "bomb" ? "buzz" : "flip");
      b.disabled = c.revealed || !(canReveal || plan);
      if (plan && planned.has(i) && !c.revealed) b.classList.add("planned");
      b.setAttribute("aria-label", `${coord(i)} ${c.word}${c.role ? ", " + c.role : ""}${c.revealed ? ", revealed" : ""}`);
    });
    lastAnimated = s.lastRevealed;
    drawnOnce = true;
    AgentsPick.paint();
    // Marks: who's thinking which card (operatives on the clock can mark with the pin, right-click or Shift+click).
    const canMark = myTurn && me.role === "operative" && !!s.clue;
    s.cards.forEach((c, i) => {
      const b = cards[i], names = (s.marks || {})[i] || [];
      b.classList.toggle("markable", canMark && !c.revealed);
      b.classList.toggle("marked", names.length > 0 && !c.revealed);
      b.classList.toggle("my-mark", (s.myMarks || []).includes(i));
      const m = b.querySelector(".marks");
      const text = names.map(n => n.slice(0, 10)).join(", ");
      if (m.textContent !== text) m.textContent = text;
    });
    // Turn clock
    clockEnd = s.timeLeft == null ? 0 : performance.now() + s.timeLeft * 1000;
    clockTotal = s.timer || 0;
    paintClock();
    // Clue history: every clue so far and what it turned up (recap.js). Then the recap when it's over.
    AgentsRecap.history($("clueHistory"), s.clues || [], lobby);
    $("recap").hidden = !over;
    if (over) {
      const acts = [];
      if (s.isHost) {
        const again = document.createElement("button");
        again.type = "button"; again.className = "btn primary"; again.textContent = "Rematch, swap spymasters";
        again.addEventListener("click", rematch);
        const same = document.createElement("button");
        same.type = "button"; same.className = "btn"; same.textContent = "New game, same spymasters";
        same.addEventListener("click", () => $("newGame").click());
        acts.push(again, same);
      }
      AgentsRecap.render($("recap"), { clues: s.clues || [], winner: s.winner, reason: s.reason, series: s.series, actions: acts });
    }
    const ser = s.series || {};
    $("series").hidden = !(ser.red || ser.purple);
    $("series").textContent = `Tonight ${ser.red || 0}–${ser.purple || 0}`;
    // Confetti for the winning team.
    if (wasOver === false && over) {
      if (me.team === s.winner) { AceFX.confetti(); AceFX.sound("win"); }
      else AceFX.sound(me.team ? "lose" : "chime");
    }
    wasOver = over;

    // Turn banner
    $("status").className = "status " + (over ? s.winner : s.turn);
    $("turnText").textContent = lobby ? "Lobby" : over ? `${TEAMS[s.winner]} wins` : `${TEAMS[s.turn]}'s turn`;
    if (lobby) $("status").className = "status";
    const clue = $("clueText");
    clue.textContent = "";
    if (lobby) {
      clue.innerHTML = '<span class="muted">Pick your teams. The board lights up when the game starts.</span>';
    } else if (over) {
      clue.innerHTML = '<span class="muted"></span>';
      clue.firstChild.textContent = s.reason + (s.isHost ? " Deal a new game from the Leader panel." : " Waiting for the leader to deal a new game.");
    } else if (s.clue) {
      clue.innerHTML = 'Clue: <b></b> <span></span> <span class="muted"></span>';
      clue.children[0].textContent = s.clue.word;
      clue.children[1].textContent = s.clue.num;
      clue.children[2].textContent = s.left == null ? "· guess as many as you like" : `· ${s.left} guess${s.left === 1 ? "" : "es"} left`;
    } else {
      const sm = spy(s.turn);
      clue.innerHTML = '<span class="muted"></span>';
      clue.firstChild.textContent = sm ? `Waiting for ${sm.name} to give a clue` : `${TEAMS[s.turn]} needs a spymaster`;
    }

    // What should I do?
    let hint;
    if (lobby) hint = me.team
      ? `You're ${me.role === "spymaster" ? "the spymaster" : "an operative"} on ${TEAMS[me.team]}. ${s.isHost ? "You start the game." : "Waiting for the game to start."}`
      : "Pick a team in the panel, or press Random team.";
    else if (!me.team) hint = s.locked ? "You're watching. Teams are locked mid-game; ask the leader to put you on a team." : "You're watching. Join a team in the panel to play.";
    else if (over) hint = `You're ${me.role === "spymaster" ? "the spymaster" : "an operative"} on ${TEAMS[me.team]}.`;
    else if (me.role === "spymaster") hint = myTurn && !s.clue ? "Your turn: give your team a clue below." : `You're ${TEAMS[me.team]}'s spymaster. You can see the key.`;
    else if (canReveal) hint = "Your turn: pick a card your spymaster is hinting at.";
    else if (myTurn) hint = "Your turn. Waiting for your spymaster's clue.";
    else hint = `You're a ${TEAMS[me.team]} operative. Waiting for ${TEAMS[s.turn]}.`;
    $("youText").textContent = hint;
    $("youText").className = "you-text " + (me.team || "");

    $("redLeft").textContent = s.remaining.red;
    $("purpleLeft").textContent = s.remaining.purple;
    $("endTurn").disabled = !(myTurn && s.clue);
    $("endTurn").hidden = lobby || over;
    $("undo").hidden = !s.isHost || lobby;
    $("undo").disabled = !s.canUndo;
    $("clueForm").hidden = !(myTurn && me.role === "spymaster" && !s.clue);

    // Room box
    $("roomCode").textContent = s.room;
    $("myName").textContent = me.name || "";
    $("hostBox").hidden = !s.isHost;
    $("adminBox").hidden = !s.isHost;
    $("shuffleTeams").disabled = !!s.locked;
    $("rematch").hidden = !over;
    if (s.customWords && !$("customWords").value && document.activeElement !== $("customWords")) {
      $("customWords").value = s.customWords;
      countCustom();
    }
    $("lockNote").hidden = !s.locked;
    document.querySelectorAll("[data-seat]").forEach(b => { b.disabled = !!s.locked || !!s.spectating; });
    if (s.isHost) leaderTools(s); else dropNote([]);
    const packSel = $("roomPack");
    if (packSel.options.length !== Object.keys(s.packs).length) {
      packSel.innerHTML = "";
      for (const [id, name] of Object.entries(s.packs)) packSel.add(new Option(name, id));
    }
    if (document.activeElement !== packSel) packSel.value = s.pack;
    if (document.activeElement !== $("roomTimer")) $("roomTimer").value = String(s.timer || 0);

    // Teams
    for (const team of Object.keys(TEAMS)) {
      const ul = $("team-" + team);
      ul.innerHTML = "";
      const members = s.players.filter(p => p.team === team)
        .sort((a, b) => (a.role === "spymaster" ? -1 : 0) - (b.role === "spymaster" ? -1 : 0));
      if (!members.length) ul.innerHTML = '<li class="muted">Nobody yet</li>';
      for (const p of members) ul.appendChild(playerItem(p, s));
      const sm = spy(team);
      const smBtn = document.querySelector(`[data-seat="${team}:spymaster"]`);
      smBtn.disabled = !!s.locked || (!!sm && sm.id !== s.you);
      smBtn.classList.toggle("on", me.team === team && me.role === "spymaster");
      document.querySelector(`[data-seat="${team}:operative"]`).classList.toggle("on", me.team === team && me.role === "operative");
    }
    const watchers = s.players.filter(p => !p.team);
    const wl = $("watchers");
    wl.innerHTML = "";
    if (!watchers.length) wl.innerHTML = '<li class="muted">Nobody</li>';
    for (const p of watchers) wl.appendChild(playerItem(p, s));
    document.querySelector('[data-seat="watch"]').classList.toggle("on", !me.team);

    // Log
    const log = $("log");
    log.innerHTML = "";
    for (const e of [...s.log].reverse()) {
      const li = document.createElement("li");
      li.className = e.kind || "";
      li.textContent = e.text;
      log.appendChild(li);
    }
  }

  let clockEnd = 0, clockTotal = 0, clockTimer = 0, lastBeep = 0;
  function paintClock() {
    const el = $("turnClock");
    if (!el) return;
    clearTimeout(clockTimer);
    if (!clockEnd || !clockTotal) { el.hidden = true; return; }
    const left = Math.max(0, (clockEnd - performance.now()) / 1000), sec = Math.ceil(left);
    el.hidden = false;
    el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    el.classList.toggle("low", left <= 10);
    el.style.setProperty("--p", String(Math.min(1, left / clockTotal)));
    if (left <= 5 && left > 0 && sec !== lastBeep) { lastBeep = sec; AceFX.sound("tick"); }
    if (left > 0) clockTimer = setTimeout(paintClock, 250);
  }

  // ---- Leader tools: the same panel as every other seated game (shared/room.js): a row per person with
  // the moves that make sense now, and a card for anyone who has dropped out of a team mid-game.
  const AWAY_AFTER = 8;                 // seconds gone before it counts as dropped out (a reload is quicker)
  const PLACES = [["red:spymaster", "Red spymaster"], ["red:operative", "Red operative"],
    ["purple:spymaster", "Purple spymaster"], ["purple:operative", "Purple operative"], ["watch", "Watching"]];
  const goneSince = {};
  let toolsKey = "", noted = new Set(), awayTimer = 0;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function pill(text, cls, title, fn) {
    const b = el("button", "pill" + (cls ? " " + cls : ""), text);
    b.type = "button";
    if (title) b.title = title;
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  function menu(text, title, entries, fn) {
    const sel = el("select", "pill menu");
    sel.title = title;
    sel.setAttribute("aria-label", title);
    sel.add(new Option(text, ""));
    for (const [v, label] of entries) sel.add(new Option(label, v));
    sel.addEventListener("change", () => { const v = sel.value; sel.value = ""; if (v) fn(v); });
    return sel;
  }
  // A button that asks once more before it acts (confirm() boxes don't open inside Discord).
  function sure(btn, ask, act) {
    let timer = 0, label = "";
    btn.addEventListener("click", () => {
      if (btn.classList.contains("sure")) { clearTimeout(timer); btn.classList.remove("sure"); btn.textContent = label; act(); return; }
      label = btn.textContent;
      btn.classList.add("sure");
      btn.textContent = ask;
      timer = setTimeout(() => { btn.classList.remove("sure"); btn.textContent = label; if (state) render(); }, 4000);
    });
  }
  const placeOf = p => p.team ? `${TEAMS[p.team]} ${p.role}` : p.spectator ? "watching (link)" : "watching";
  function moveTo(p, value, replace) {
    const [team, role] = value.split(":");
    send("admin_seat", team === "watch" ? { player: p.id, team: null } : { player: p.id, team, role, replace });
  }
  function watchAway(s) {
    const now = Date.now();
    let soonest = Infinity;
    for (const p of s.players) {
      if (p.online) { delete goneSince[p.id]; continue; }
      if (!goneSince[p.id]) goneSince[p.id] = now - (p.away || 0) * 1000;
      const left = goneSince[p.id] + AWAY_AFTER * 1000 - now;
      if (left > 0) soonest = Math.min(soonest, left);
    }
    clearTimeout(awayTimer);
    if (soonest < Infinity) awayTimer = setTimeout(() => { if (state) render(); }, soonest + 150);
  }
  function leaderTools(s) {
    watchAway(s);
    const live = s.started && !s.winner;
    const people = s.players.filter(p => !p.spectator || p.online);
    const gone = live ? people.filter(p => p.team && !p.online && Date.now() - goneSince[p.id] >= AWAY_AFTER * 1000) : [];
    const free = people.filter(p => !p.team && p.online && !p.spectator);
    const key = JSON.stringify([s.you, s.host, live, people.map(p => [p.id, p.name, p.team, p.role, p.online, p.spectator]), gone.map(p => p.id)]);
    dropNote(gone);
    const box = $("adminBox");
    // Not while a menu is open or a "Sure?" button waits for its second tap: a redraw would undo it.
      if (key === toolsKey || box.contains(document.activeElement) && document.activeElement.tagName === "SELECT" || box.querySelector(".pill.sure")) return;
    toolsKey = key;

    const alerts = $("adminAlerts");
    alerts.innerHTML = "";
    for (const p of gone) {
      const card = el("div", "admin-alert");
      const line = el("p");
      line.append(el("b", "", p.name), ` dropped out · ${placeOf(p)}`);
      card.appendChild(line);
      const row = el("div", "pills");
      free.slice(0, 4).forEach(q => row.appendChild(pill(`Put ${q.name} in`, "go", `${q.name} takes over as ${placeOf(p)}`,
        () => moveTo(q, `${p.team}:${p.role}`, p.id))));
      if (free.length > 4) row.appendChild(menu("Someone else…", "Give this place to someone else watching",
        free.slice(4).map(q => [q.id, q.name]), v => moveTo(people.find(q => q.id === v), `${p.team}:${p.role}`, p.id)));
      // No one watching? A teammate can step up as spymaster.
      const mates = people.filter(q => q.team === p.team && q.role === "operative" && q.online);
      if (p.role === "spymaster" && !free.length)
        mates.slice(0, 3).forEach(q => row.appendChild(pill(`${q.name} gives clues`, "go", `Make ${q.name} ${TEAMS[p.team]}'s spymaster`,
          () => moveTo(q, `${p.team}:spymaster`, p.id))));
      if (!free.length && !(p.role === "spymaster" && mates.length))
        row.appendChild(el("small", "muted", p.role === "spymaster" ? "Nobody can take over yet. They can come back by reopening the game."
          : "Their team can keep playing without them. They can come back by reopening the game."));
      card.appendChild(row);
      alerts.appendChild(card);
    }

    const ul = $("adminPeople");
    ul.innerHTML = "";
    const order = p => p.team ? (p.team === "red" ? 0 : 2) + (p.role === "spymaster" ? 0 : 1) : 5;
    for (const p of people.slice().sort((a, b) => order(a) - order(b))) {
      const li = el("li");
      const who = el("div", "who");
      const where = el("small");
      const place = el("span", p.team || "", placeOf(p));
      where.append(place, (p.online ? "" : " · away") + (p.id === s.host ? " · leader" : ""));
      who.append(el("b", "", p.name + (p.id === s.you ? " (you)" : "")), where);
      li.appendChild(who);
      const acts = el("div", "pills");
      const here = p.team ? `${p.team}:${p.role}` : "watch";
      if (!p.spectator || p.online)
        acts.appendChild(menu("Move", `Move ${p.name}`, PLACES.filter(([v]) => v !== here).map(([v, label]) => {
          const [t, r] = v.split(":");
          const sm = r === "spymaster" && s.players.find(q => q.team === t && q.role === "spymaster");
          return [v, sm ? `${label} (swap ${sm.name} to operative)` : label];
        }), v => moveTo(p, v)));
      if (p.id !== s.you && !p.spectator && p.id !== s.host)
        acts.appendChild(pill("Leader", "", `Make ${p.name} the leader`, () => send("make_leader", { player: p.id })));
      if (p.id !== s.you) {
        const k = pill("Kick", "danger", `Send ${p.name} out of the room`);
        sure(k, "Sure? Kick", () => send("admin_kick", { player: p.id }));
        acts.appendChild(k);
      }
      li.appendChild(acts);
      ul.appendChild(li);
    }
  }
  // Mid-game the panel is a drawer: tell the leader on the stage when someone drops out, and mark the Room button.
  function dropNote(gone) {
    const btn = document.querySelector(".stage-drawer-btn");
    if (btn) btn.classList.toggle("alert", !!gone.length);
    const now = new Set(gone.map(p => p.id));
    for (const p of gone) {
      if (noted.has(p.id)) continue;
      if (window.AceStage && document.body.classList.contains("in-stage"))
        AceStage.toast(`${p.name} dropped out (${placeOf(p)}). Open Teams > Leader tools to put someone in.`, "admin");
    }
    noted = now;
  }

  function playerItem(p, s) {
    const li = document.createElement("li");
    li.className = "player" + (p.online ? "" : " away");
    const name = document.createElement("span");
    name.textContent = p.name;
    li.appendChild(name);
    const tags = [];
    if (p.role === "spymaster") tags.push("spymaster");
    if (p.id === s.host) tags.push("leader");
    if (p.id === s.you) tags.push("you");
    if (!p.online) tags.push("away");
    for (const t of tags) {
      const tag = document.createElement("small");
      tag.className = "tag " + t;
      tag.textContent = t;
      li.appendChild(tag);
    }
    return li;
  }
};
