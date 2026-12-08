// ACE Bingo: a prediction bingo card everyone makes together, live (made for The Game Awards).
// The server (server/games/bingo.py) keeps the card: its squares (each a prediction with an id), the ideas
// list beside it, the stamps, and each player's own dealt card. Typing goes out as small "live" messages,
// so everyone sees every letter; the square you're typing in is "held" and shows your name to the others.
// Everything else (moving squares, size, shuffle, stamps) is an action, and the server sends a fresh view.
//
// The grid is a fixed set of cell elements, one per place; a room update changes what each cell shows, but
// never touches the textarea you're typing in, so nobody else's changes interrupt you.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX;
  const LIM = { text: 140, title: 80, ideas: 200 };
  const FREE = "free";

  let socket = null, state = null, me = "", room = null;
  let mode = "make";              // make: type and move squares; play: tap to stamp
  let view = "";                  // whose card is shown: "" the shared card, or a player id
  let holds = {};                 // square id (or "title") -> who is typing in it
  let editing = null;             // { id, el (textarea), cell, last } while you type in a square or idea
  let lastSeq = null, noteTimer = 0, leaveCard = null;

  // ---- Start screen: make a card, or open one from the list --------------------------------
  const cleanSlug = v => String(v || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  const cardLink = slug => location.origin + location.pathname + "?c=" + slug;
  let pendingSlug = "", cards = [], listTimer = 0, serverUp = false;

  function startError(msg) {
    $("startError").textContent = msg || "";
    $("startError").hidden = !msg;
  }
  function showStart(slug, error) {
    $("gameView").hidden = true;
    $("startView").hidden = false;
    document.body.classList.remove("on-card", "bg-open");
    pendingSlug = slug || "";
    history.replaceState(null, "", location.pathname);
    document.title = "ACE Bingo";
    $("playerName").value = AceLive.name();
    startError(error);
    loadList();
  }
  function needName() {
    const n = $("playerName").value.trim();
    if (!n) {
      startError("Type your name first, so everyone knows who wrote what.");
      $("playerName").focus();
      return null;
    }
    AceLive.setName(n);
    return n;
  }
  function openCard(slug) {
    if (!serverUp) return startError("The game server is offline right now, so cards can't be opened.");
    if (!needName()) { pendingSlug = slug; renderList(); return; }
    play({ slug });
  }
  function ago(t) {
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400 * 2) return Math.round(s / 3600) + " h ago";
    return Math.round(s / 86400) + " days ago";
  }
  async function copyText(text, note) {
    try { await navigator.clipboard.writeText(text); note("Link copied. Paste it anywhere, like Discord."); }
    catch { note("Copy this link: " + text); }
  }
  const hashStr = t => [...String(t)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  function renderList() {
    const q = $("cardSearch").value.trim().toLowerCase();
    const list = $("cardList");
    list.innerHTML = "";
    const shown = cards.filter(c => !q || c.name.toLowerCase().includes(q) || (c.title || "").toLowerCase().includes(q));
    for (const c of shown) {
      const li = document.createElement("li");
      li.className = "card-row" + (c.slug === pendingSlug ? " wanted" : "") + (c.online ? " live" : "");
      const a = document.createElement("a");
      a.className = "card-tile";
      a.href = "?c=" + c.slug;
      a.addEventListener("click", e => { e.preventDefault(); openCard(c.slug); });
      const mini = document.createElement("span");
      mini.className = "mini";
      mini.style.setProperty("--n", c.size);
      const h = hashStr(c.slug);
      for (let i = 0; i < c.size * c.size; i++) {
        const dot = document.createElement("i");
        if (c.marks && (h >> (i % 24)) % 3 === 0 && i % 2 === h % 2) dot.className = "on";
        mini.append(dot);
      }
      const name = document.createElement("b");
      name.textContent = c.name;
      const meta = document.createElement("span");
      meta.className = "card-meta";
      meta.textContent = `${c.size}×${c.size} · ${c.filled} prediction${c.filled === 1 ? "" : "s"}` +
        (c.marks ? ` · ${c.marks} stamped` : "") + ` · ${ago(c.updated)}`;
      a.append(mini, name, meta);
      if (c.online) {
        const live = document.createElement("span");
        live.className = "card-live";
        live.textContent = `${c.online} here now`;
        a.append(live);
      } else if (c.locked) {
        const lk = document.createElement("span");
        lk.className = "card-locked";
        lk.textContent = "Locked";
        a.append(lk);
      }
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "card-copy";
      copy.title = "Copy the link to " + c.name;
      copy.setAttribute("aria-label", copy.title);
      copy.innerHTML = '<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>';
      copy.addEventListener("click", () => copyText(cardLink(c.slug), msg => { $("listNote").textContent = msg; }));
      li.append(a, copy);
      list.append(li);
    }
    $("cardCount").textContent = cards.length ? `(${cards.length})` : "";
    if (!serverUp) $("listNote").textContent = "The list shows while the game server is running.";
    else if (!cards.length) $("listNote").textContent = "No cards yet. Make the first one!";
    else if (!shown.length) $("listNote").textContent = "No cards match that search.";
    else if (!/^(Link|Copy)/.test($("listNote").textContent)) $("listNote").textContent = "";
  }
  async function loadList() {
    clearTimeout(listTimer);
    if ($("startView").hidden) return;
    try {
      const r = await fetch(AceLive.SERVER + "/api/bingo/list", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      cards = (await r.json()).cards || [];
      serverUp = true;
    } catch {
      serverUp = false;
    }
    const st = $("serverStatus");
    st.className = "server-status " + (serverUp ? "up" : "down");
    st.textContent = serverUp ? "Game server is online."
      : "Game server is offline right now. Cards open while it's running on the ACE host's PC.";
    $("createBtn").disabled = !serverUp;
    if (pendingSlug && serverUp && !cards.some(c => c.slug === pendingSlug) && !$("startError").textContent) {
      startError("There's no card at that link any more. It may have been deleted.");
      pendingSlug = "";
    }
    renderList();
    listTimer = setTimeout(loadList, 20000);
  }
  function initStart() {
    FX.soundButton();
    $("onlineForm").addEventListener("submit", e => {
      e.preventDefault();
      if (!needName()) return;
      const name = $("cardName").value.trim();
      if (!name && pendingSlug) return openCard(pendingSlug);
      if (!name) { startError('Give the card a name, like "Game Awards 2026".'); $("cardName").focus(); return; }
      play({ create: name });
    });
    $("cardSearch").addEventListener("input", renderList);
    const slug = cleanSlug(new URLSearchParams(location.search).get("c"));
    if (slug && AceLive.name() && window.io) play({ slug });
    else {
      showStart(slug);
      if (slug) startError("Type your name, then press the card (it's highlighted in the list).");
    }
  }

  // ---- Connection ----------------------------------------------------------------------------
  let playing = false;
  function play(opts) {
    if (playing) return;
    playing = true;
    clearTimeout(listTimer);
    room = opts.slug || null;
    let create = opts.create || "";
    $("startView").hidden = true;
    $("gameView").hidden = false;
    document.body.classList.add("on-card");
    setPanel(false);
    socket = AceLive.connect();
    const setConn = msg => { $("connNote").textContent = msg || ""; $("connNote").hidden = !msg; };
    const fail = msg => {
      stopEdit(false);
      if (socket) socket.disconnect();
      socket = null;
      playing = false;
      state = null;
      lastSeq = null;
      view = "";
      showStart(room, msg);
    };
    leaveCard = fail;
    function enter() {
      const base = { playerId: AceLive.playerId(), name: AceLive.name() };
      if (create) {
        socket.timeout(8000).emit("create", { ...base, game: "bingo", options: { name: create } }, (err, res) => {
          if (err) return fail("The game server didn't answer. Try again in a moment.");
          if (res.error) { room = null; return fail(res.error); }
          create = "";
          room = res.room.slice(6);
          history.replaceState(null, "", "?c=" + room);
        });
      } else {
        history.replaceState(null, "", "?c=" + room);
        socket.timeout(8000).emit("join", { ...base, room: "bingo:" + room }, (err, res) => {
          if (err) return setConn("Can't reach the game server. Retrying…");
          if (res.error) return fail("There's no card at that link. It may have been deleted.");
        });
      }
    }
    socket.on("connect", () => { setConn(""); enter(); });
    socket.on("disconnect", () => setConn("Connection lost. Reconnecting…"));
    socket.on("connect_error", () => setConn(state ? "Connection lost. Reconnecting…"
      : "Can't reach the game server. It may be switched off. Retrying…"));
    socket.on("state", onState);
    socket.on("live", onLive);
  }

  function action(type, extra = {}) {
    if (!socket) return;
    socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => {
      if (err) note("The server didn't answer. Check your connection and try again.");
      else if (res && res.error) note(res.error);
    });
  }
  const live = msg => { if (socket) socket.emit("live", msg); };
  function note(msg) {
    const n = $("note");
    n.textContent = msg;
    n.hidden = !msg;
    clearTimeout(noteTimer);
    if (msg) noteTimer = setTimeout(() => { n.hidden = true; }, 5000);
  }

  // ---- People --------------------------------------------------------------------------------
  function nameOf(pid) {
    const p = state && state.players.find(x => x.id === pid);
    return p ? p.name : (state && state.names && state.names[pid]) || "Someone";
  }
  function colourOf(pid) {
    if (!state) return FX.color(0);
    if (pid in state.colours) return FX.color(state.colours[pid]);
    return FX.color(state.players.length + (hashStr(pid) % 5));
  }

  // ---- Room updates --------------------------------------------------------------------------
  function onState(s) {
    const first = !state;
    state = s;
    me = s.you;
    if (s.card) room = s.card.slug;
    if (s.deleted) { leaveCard && leaveCard("That card was deleted."); return; }
    if (s.limits) Object.assign(LIM, s.limits);
    holds = { ...s.holds };
    if (first) {
      let saved = null;
      try { saved = localStorage.getItem("ace-bingo-mode:" + room); } catch { /* blocked storage */ }
      mode = saved === "play" || saved === "make" ? saved : (s.locked || Object.keys(s.marks).length ? "play" : "make");
      document.title = s.card.name + " · ACE Bingo";
    }
    if (view && !s.cards[view]) view = "";
    if (s.locked && editing) stopEdit(false);
    // BINGO calls the server made since the last update (not the old ones from before we arrived).
    const calls = s.calls || [];
    if (lastSeq === null) lastSeq = calls.length ? calls[calls.length - 1].seq : 0;
    for (const c of calls) {
      if (c.seq <= lastSeq) continue;
      lastSeq = c.seq;
      const mine = c.who === me;
      FX.banner("BINGO!", `${mine ? "You have" : c.name + " has"} ${c.lines} line${c.lines === 1 ? "" : "s"}${c.who === "" ? "" : " on their own card"}.`, true);
      FX.confetti(mine || c.who === "" ? 220 : 120);
      FX.sound("win");
    }
    render();
  }

  function onLive(m) {
    if (!state) return;
    if (m.k === "hold") { for (const k of Object.keys(holds)) if (holds[k] === m.by) delete holds[k]; holds[m.id] = m.by; }
    else if (m.k === "free") { if (holds[m.id] === m.by) delete holds[m.id]; }
    else if (m.k === "text") {
      if (m.id === "title") state.title = m.text;
      else if (state.squares[m.id]) {
        state.squares[m.id].text = m.text;
        state.squares[m.id].by = m.by;
        if (!m.text.trim()) delete state.marks[m.id];
      }
    }
    render();
  }

  // ---- Drawing the card ------------------------------------------------------------------------
  const filled = id => !!(state.squares[id] && state.squares[id].text.trim());
  function shown() {                       // the grid and size on screen
    if (view && state.cards[view]) return { grid: state.cards[view].grid, size: state.cards[view].size, own: true };
    return { grid: state.grid, size: state.size, own: false };
  }
  const canEdit = () => mode === "make" && !view && !state.locked;
  function winLines(grid, size) {
    const done = grid.map(g => g === FREE || (g in state.marks));
    const lines = [];
    for (let r = 0; r < size; r++) lines.push([...Array(size)].map((_, c) => r * size + c));
    for (let c = 0; c < size; c++) lines.push([...Array(size)].map((_, r) => r * size + c));
    lines.push([...Array(size)].map((_, i) => i * size + i), [...Array(size)].map((_, i) => i * size + size - 1 - i));
    const win = new Set();
    let n = 0;
    for (const l of lines) if (l.every(i => done[i])) { n++; l.forEach(i => win.add(i)); }
    return { n, win };
  }
  function lenClass(text) {
    const n = text.length;
    return n <= 10 ? "l1" : n <= 22 ? "l2" : n <= 40 ? "l3" : n <= 70 ? "l4" : "l5";
  }
  function stampStyle(el, id) {
    const h = hashStr(id);
    el.style.setProperty("--rot", ((h % 50) - 25) + "deg");
    el.style.setProperty("--dx", ((h >> 3) % 9 - 4) + "%");
    el.style.setProperty("--dy", ((h >> 6) % 9 - 4) + "%");
    el.style.setProperty("--stamp", colourOf(state.marks[id]));
  }

  function render() {
    if (!state) return;
    document.body.dataset.mode = mode;
    $("gameView").classList.toggle("locked", !!state.locked);
    $("roomCode").textContent = state.card.name;
    const online = state.players.filter(p => p.online && !p.bot);
    $("playerCount").textContent = `${online.length} here`;
    renderBar();
    renderGrid();
    renderIdeas();
    renderDock();
    renderPanel();
  }

  function renderBar() {
    for (const b of $("modeSeg").querySelectorAll("button")) {
      const on = b.dataset.mode === mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    }
    const views = $("views");
    const want = [["", "Shared card", null]];
    if (state.cards[me]) want.push([me, "My card", state.cards[me].lines]);
    for (const [pid, c] of Object.entries(state.cards)) if (pid !== me) want.push([pid, c.name, c.lines]);
    views.hidden = want.length < 2;
    views.innerHTML = "";
    for (const [pid, label, lines] of want) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "bg-view" + (pid === view ? " on" : "");
      if (pid) b.style.setProperty("--pc", colourOf(pid));
      b.textContent = label;
      if (lines) {
        const n = document.createElement("i");
        n.textContent = lines;
        n.title = `${lines} line${lines === 1 ? "" : "s"}`;
        b.append(n);
      }
      b.addEventListener("click", () => { if (editing) stopEdit(true); view = pid; render(); });
      views.append(b);
    }
  }

  function renderGrid() {
    const { grid, size, own } = shown();
    const g = $("grid");
    g.style.setProperty("--n", size);
    $("card").dataset.size = size;
    $("card").classList.toggle("own", own);
    const letters = $("letters");
    letters.hidden = size !== 5;
    if (size === 5 && !letters.children.length) for (const ch of "BINGO") { const b = document.createElement("b"); b.textContent = ch; letters.append(b); }
    // Title: the shared one, or whose card this is.
    const t = $("titleInput");
    if (document.activeElement !== t) t.value = own ? `${state.cards[view].name}'s card` : state.title;
    t.readOnly = own || !!state.locked;
    const th = holds.title && holds.title !== me ? holds.title : null;
    $("titleHold").hidden = !th;
    if (th) { $("titleHold").textContent = nameOf(th) + " is typing"; $("titleHold").style.setProperty("--pc", colourOf(th)); }
    const preds = state.grid.filter(id => id !== FREE && filled(id)).length + state.ideas.length;
    $("cardOwner").textContent = own ? `Picked at random from ${preds} predictions · ${state.title}` : `${state.card.name}`;

    while (g.children.length > grid.length) g.lastChild.remove();
    while (g.children.length < grid.length) {
      const cell = document.createElement("div");
      cell.className = "sq";
      cell.setAttribute("role", "gridcell");
      cell.innerHTML = '<span class="sq-text"></span><span class="sq-hold"></span><span class="stamp" aria-hidden="true"></span>' +
        '<button class="sq-del" type="button" tabindex="-1" title="Rub this square out" aria-label="Rub out">×</button>';
      g.append(cell);
    }
    const { n, win } = winLines(grid, size);
    grid.forEach((id, i) => {
      const cell = g.children[i];
      cell.dataset.place = "g:" + i;
      cell.dataset.id = id;
      const isFree = id === FREE;
      const sq = state.squares[id];
      const text = isFree ? "" : (sq ? sq.text : "");
      cell.classList.toggle("free", isFree);
      cell.classList.toggle("blank", !isFree && !text.trim());
      cell.classList.toggle("gone", !isFree && !sq);
      cell.classList.toggle("marked", !isFree && id in state.marks);
      cell.classList.toggle("win", win.has(i));
      const holder = !isFree && holds[id] && holds[id] !== me ? holds[id] : null;
      cell.classList.toggle("held", !!holder);
      const ht = cell.querySelector(".sq-hold");
      ht.textContent = holder ? nameOf(holder) : "";
      if (holder) cell.style.setProperty("--pc", colourOf(holder));
      if (!isFree && id in state.marks) stampStyle(cell, id);
      if (editing && editing.cell === cell) {
        if (editing.id !== id) stopEdit(true);          // someone moved the square away while we typed
        else return;
      }
      const span = cell.querySelector(".sq-text");
      if (isFree) {
        span.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.2 6.6.8-4.9 4.5 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.5 6.6-.8z"/></svg><b>FREE</b>';
        cell.setAttribute("aria-label", "Free square");
      } else {
        span.textContent = text.trim() ? text : (sq ? (canEdit() ? "Type a prediction" : "") : "Taken off the list");
        cell.className = cell.className.replace(/\bl[1-5]\b/g, "").trim() + " " + lenClass(text);
        cell.setAttribute("aria-label", (text || "Empty square") + (id in state.marks ? ", stamped" : ""));
      }
    });
    $("lineCount").textContent = mode === "play" || own
      ? (n ? `${n} line${n === 1 ? "" : "s"}!` : `${grid.filter(id => id !== FREE && id in state.marks).length} stamped`)
      : `${grid.filter(id => id !== FREE && filled(id)).length} of ${grid.filter(id => id !== FREE).length} squares filled`;
    $("lineCount").classList.toggle("hot", !!n && (mode === "play" || own));
    $("lockNote").hidden = !state.locked;
    $("grid").classList.toggle("can-edit", canEdit());
  }

  function renderIdeas() {
    const list = $("ideas");
    const playList = mode === "play" || !!view;
    $("ideasTitle").textContent = playList ? "Predictions" : "Ideas";
    const ids = playList ? [...state.grid.filter(id => id !== FREE && filled(id)), ...state.ideas] : state.ideas;
    $("ideasCount").textContent = playList
      ? `${ids.filter(id => id in state.marks).length} of ${ids.length} happened`
      : `${state.ideas.length}`;
    $("ideasHelp").textContent = playList
      ? "Tap one when it happens. The stamp shows on every card that has it."
      : state.locked ? "The predictions are locked." : "Predictions that aren't on the card yet. Drag one onto a square to swap it in.";
    $("addForm").hidden = playList || !!state.locked;
    $("addToCard").parentElement.hidden = playList || !!state.locked;
    const keepEditing = editing && editing.cell && list.contains(editing.cell) ? editing : null;
    if (keepEditing && !ids.includes(keepEditing.id)) stopEdit(true);
    // Rebuild the list, but keep the item being typed in.
    const old = new Map([...list.children].map(li => [li.dataset.id, li]));
    const frag = [];
    ids.forEach((id, i) => {
      let li = old.get(id);
      if (!li) {
        li = document.createElement("li");
        li.className = "idea";
        li.innerHTML = '<span class="idea-stamp" aria-hidden="true"></span><span class="sq-text"></span><span class="sq-hold"></span>' +
          '<button class="idea-del" type="button" title="Take it off the list" aria-label="Take it off the list">×</button>';
      }
      li.dataset.id = id;
      li.dataset.place = playList ? "" : "i:" + i;
      const sq = state.squares[id];
      const holder = holds[id] && holds[id] !== me ? holds[id] : null;
      li.classList.toggle("held", !!holder);
      li.classList.toggle("marked", id in state.marks);
      li.classList.toggle("oncard", playList && state.grid.includes(id));
      li.querySelector(".sq-hold").textContent = holder ? nameOf(holder) : "";
      if (holder) li.style.setProperty("--pc", colourOf(holder));
      if (id in state.marks) li.style.setProperty("--stamp", colourOf(state.marks[id]));
      if (!(editing && editing.cell === li)) li.querySelector(".sq-text").textContent = sq ? sq.text : "";
      frag.push(li);
    });
    for (const [id, li] of old) if (!ids.includes(id) && !(editing && editing.cell === li)) li.remove();
    frag.forEach((li, i) => { if (list.children[i] !== li) list.insertBefore(li, list.children[i] || null); });
    list.classList.toggle("play", playList);
    list.classList.toggle("can-edit", !playList && !state.locked);
    if (!ids.length) {
      const li = document.createElement("li");
      li.className = "idea-empty";
      li.textContent = playList ? "No predictions yet." : "No spare ideas. Add some below, or type straight into the card.";
      list.append(li);
    } else list.querySelectorAll(".idea-empty").forEach(e => e.remove());
  }

  function renderDock() {
    const own = !!view;
    $("makeTools").hidden = mode !== "make" || own;
    $("playTools").hidden = mode !== "play" && !own;
    for (const b of $("sizes").querySelectorAll("button")) {
      const on = +b.dataset.size === state.size;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", String(on));
      b.disabled = !!state.locked;
    }
    const free = $("freeBtn");
    free.setAttribute("aria-pressed", String(!!state.free));
    free.classList.toggle("on", !!state.free);
    free.disabled = state.size % 2 === 0 || !!state.locked;
    for (const id of ["shuffleBtn", "pickBtn", "pasteBtn"]) $(id).disabled = !!state.locked;
    const mine = state.cards[me];
    $("dealBtn").querySelector("span").textContent = mine ? "New card for me" : "My own card";
    $("dealBtn").disabled = !!state.locked && !!mine;
  }

  function renderPanel() {
    $("cardTitle").textContent = state.card.name;
    $("cardLink").value = cardLink(state.card.slug);
    $("myName").textContent = nameOf(me);
    const ul = $("players");
    ul.innerHTML = "";
    const people = state.players.filter(p => !p.bot).sort((a, b) => (b.online - a.online));
    for (const p of people) {
      const li = document.createElement("li");
      li.className = p.online ? "" : "away";
      const av = FX.avatar(p.name, state.colours[p.id] || 0);
      const nm = document.createElement("span");
      nm.className = "pl-name";
      nm.textContent = p.name + (p.id === me ? " (you)" : "");
      li.append(av, nm);
      const tags = document.createElement("span");
      tags.className = "pl-tags";
      if (p.id === state.host) tags.insertAdjacentHTML("beforeend", '<i class="t-lead">Leader</i>');
      if (Object.values(holds).includes(p.id)) tags.insertAdjacentHTML("beforeend", '<i class="t-type">typing…</i>');
      if (state.cards[p.id]) tags.insertAdjacentHTML("beforeend", `<i class="t-card">${state.cards[p.id].lines} line${state.cards[p.id].lines === 1 ? "" : "s"}</i>`);
      if (!p.online) tags.insertAdjacentHTML("beforeend", '<i>away</i>');
      li.append(tags);
      ul.append(li);
    }
    const faces = $("faces");
    faces.innerHTML = "";
    const on = people.filter(p => p.online);
    on.slice(0, 5).forEach(p => { const a = FX.avatar(p.name, state.colours[p.id] || 0); a.title = p.name; faces.append(a); });
    if (on.length > 5) { const m = FX.avatar("+", 0, "more"); m.textContent = "+" + (on.length - 5); faces.append(m); }

    const boss = state.isOwner || state.isHost;
    $("lockBtn").hidden = !boss;
    $("lockBtn").textContent = state.locked ? "Unlock predictions" : "Lock predictions";
    $("clearMarks").hidden = !boss || !Object.keys(state.marks).length;
    $("clearCard").hidden = !boss || !!state.locked;
    $("deleteCard").hidden = !state.isOwner;
    $("dropCard").hidden = !state.cards[me];
    $("pasteSec").hidden = !!state.locked;
    const preds = state.grid.filter(id => id !== FREE && filled(id)).length + state.ideas.length;
    $("cardInfo").textContent = `${preds} prediction${preds === 1 ? "" : "s"}, ${Object.keys(state.marks).length} stamped.` +
      (state.locked ? " The predictions are locked." : "") + (state.isOwner ? " You made this card." : "");
    const log = $("log");
    log.innerHTML = "";
    for (const l of [...(state.log || [])].reverse()) {
      const li = document.createElement("li");
      li.className = l.kind || "";
      li.textContent = l.text;
      log.append(li);
    }
    if (!log.children.length) log.innerHTML = '<li class="muted">Nothing yet.</li>';
  }

  // ---- Typing in squares and ideas -------------------------------------------------------------
  function startEdit(cell, caretEnd = true) {
    const id = cell.dataset.id;
    if (!state || !canEditIdea(cell) || !state.squares[id]) return;
    if (holds[id] && holds[id] !== me) { note(`${nameOf(holds[id])} is typing in that one.`); return; }
    if (editing) stopEdit(true);
    const span = cell.querySelector(".sq-text");
    const ta = document.createElement("textarea");
    ta.className = "sq-edit";
    ta.maxLength = LIM.text;
    ta.value = state.squares[id].text;
    ta.setAttribute("aria-label", "Prediction");
    ta.spellcheck = true;
    span.replaceWith(ta);
    cell.classList.add("editing");
    editing = { id, el: ta, cell, last: ta.value, timer: 0 };
    holds[id] = me;
    live({ k: "hold", id });
    ta.focus();
    if (caretEnd) ta.setSelectionRange(ta.value.length, ta.value.length);
    else ta.select();
    ta.addEventListener("input", () => {
      const v = ta.value.replace(/\n/g, " ");
      if (v !== ta.value) ta.value = v;
      state.squares[id] && (state.squares[id].text = v);
      cell.className = cell.className.replace(/\bl[1-5]\b/g, "").trim() + " " + lenClass(v);
      cell.classList.toggle("blank", !v.trim());
      if (!editing.timer) editing.timer = setTimeout(sendText, 90);
    });
    ta.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); stopEdit(true); }
      else if (e.key === "Tab" && cell.classList.contains("sq")) {
        e.preventDefault();
        const cells = [...$("grid").children].filter(c => c.dataset.id !== FREE);
        const at = cells.indexOf(cell);
        const next = cells[(at + (e.shiftKey ? -1 : 1) + cells.length) % cells.length];
        stopEdit(true);
        startEdit(next, false);
      }
    });
    ta.addEventListener("blur", () => setTimeout(() => { if (editing && editing.el === ta) stopEdit(true); }, 0));
  }
  function canEditIdea(cell) {
    if (cell.classList.contains("sq")) return canEdit() && cell.dataset.id !== FREE;
    return mode === "make" && !view && !state.locked;
  }
  function sendText() {
    if (!editing) return;
    clearTimeout(editing.timer);
    editing.timer = 0;
    const v = editing.el.value;
    if (v !== editing.last) { editing.last = v; live({ k: "text", id: editing.id, text: v }); }
  }
  function stopEdit(send) {
    if (!editing) return;
    const ed = editing;
    if (send) sendText();
    clearTimeout(ed.timer);
    editing = null;
    if (holds[ed.id] === me) delete holds[ed.id];
    live({ k: "free", id: ed.id });
    const span = document.createElement("span");
    span.className = "sq-text";
    ed.cell.classList.remove("editing");
    if (ed.el.isConnected) ed.el.replaceWith(span);
    if (state) render();
  }

  // ---- Clicks: edit (Make), stamp (Play) -------------------------------------------------------
  let suppressClick = false;
  function onCellClick(e) {
    if (suppressClick) { suppressClick = false; return; }
    const cell = e.target.closest(".sq, .idea");
    if (!cell || !state || cell.classList.contains("editing")) return;
    const id = cell.dataset.id;
    if (e.target.closest(".sq-del, .idea-del")) {
      if (!state.locked) action("delete", { id });
      return;
    }
    if (id === FREE) return;
    const stamping = cell.classList.contains("sq") ? (mode === "play" || !!view) : $("ideas").classList.contains("play");
    if (stamping) {
      if (!filled(id)) return note(view ? "That prediction was taken off the list." : "There's no prediction in that square yet. Switch to Make to write one.");
      const on = !(id in state.marks);
      action("mark", { id, on });
      FX.sound(on ? "chip" : "flick");
      if (on) { state.marks[id] = me; render(); cell.classList.add("splat"); setTimeout(() => cell.classList.remove("splat"), 500); }
      return;
    }
    if (state.locked) return note("The predictions are locked. Switch to Play to stamp them.");
    startEdit(cell);
  }

  // ---- Dragging squares and ideas around (Make mode) -------------------------------------------
  let drag = null;
  function placeOf(el) {
    const t = el && el.closest("[data-place]");
    if (t && t.dataset.place) return t;
    if (el && el.closest("#ideasBox") && !$("ideas").classList.contains("play")) return $("ideas");
    return null;
  }
  function onDown(e) {
    if (!state || !canEditIdea(e.target.closest(".sq, .idea") || document.body) || e.button > 0) return;
    const el = e.target.closest(".sq, .idea");
    if (!el || !el.dataset.place || el.classList.contains("editing") || e.target.closest("button, textarea")) return;
    if (el.dataset.id === FREE || !filled(el.dataset.id)) return;
    drag = { el, from: el.dataset.place, x0: e.clientX, y0: e.clientY, started: false, armed: e.pointerType === "mouse", pid: e.pointerId };
    if (e.pointerType !== "mouse") drag.timer = setTimeout(() => { if (drag) { drag.armed = true; el.classList.add("lift"); navigator.vibrate && navigator.vibrate(15); } }, 320);
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.started) {
      if (!drag.armed) { if (dist > 8) cancelDrag(); return; }
      if (dist < 6) return;
      drag.started = true;
      const r = drag.el.getBoundingClientRect();
      const ghost = drag.el.cloneNode(true);
      ghost.classList.add("ghost");
      ghost.classList.remove("lift", "held", "marked", "win");
      ghost.style.width = r.width + "px";
      ghost.style.height = r.height + "px";
      document.body.append(ghost);
      drag.ghost = ghost;
      drag.dx = drag.x0 - r.left;
      drag.dy = drag.y0 - r.top;
      drag.el.classList.add("dragging");
      document.body.classList.add("bg-dragging");
    }
    drag.ghost.style.transform = `translate(${e.clientX - drag.dx}px, ${e.clientY - drag.dy}px) rotate(-3deg)`;
    const over = placeOf(document.elementFromPoint(e.clientX, e.clientY));
    if (drag.over !== over) {
      if (drag.over) drag.over.classList.remove("drop-on");
      drag.over = over && over !== drag.el ? over : null;
      if (drag.over) drag.over.classList.add("drop-on");
    }
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag;
    cancelDrag();
    if (!d.started) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 50);
    if (!d.over) return;
    const ref = p => { const [k, i] = p.split(":"); return { [k]: +i }; };
    const to = d.over.id === "ideas" ? { i: state.ideas.length } : ref(d.over.dataset.place);
    action("move", { from: ref(d.from), to });
    FX.sound("flick");
  }
  function cancelDrag() {
    if (!drag) return;
    clearTimeout(drag.timer);
    drag.el.classList.remove("lift", "dragging");
    if (drag.over) drag.over.classList.remove("drop-on");
    if (drag.ghost) drag.ghost.remove();
    document.body.classList.remove("bg-dragging");
    drag = null;
  }

  // ---- Download the card as a picture ---------------------------------------------------------
  function wrap(ctx, text, maxW) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = "";
    for (const w of words) {
      const t = line ? line + " " + w : w;
      if (ctx.measureText(t).width <= maxW || !line) line = t;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines;
  }
  function download() {
    if (!state) return;
    const { grid, size, own } = shown();
    const W = 1200, pad = 60, cell = (W - pad * 2) / size;
    const head = size === 5 ? 250 : 170;
    const H = head + cell * size + pad + 50;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#1b1530"); bg.addColorStop(1, "#0a0912");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#e3b341"; ctx.lineWidth = 8; ctx.strokeRect(20, 20, W - 40, H - 40);
    const display = '"Rajdhani", "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = "#f5d77a"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `700 64px ${display}`;
    const title = own ? `${state.cards[view].name}'s card` : (state.title || state.card.name);
    ctx.fillText(wrap(ctx, title, W - 160)[0] || "", W / 2, 95);
    if (size === 5) {
      ctx.font = `700 84px ${display}`;
      "BINGO".split("").forEach((ch, i) => ctx.fillText(ch, pad + cell * i + cell / 2, 190));
    }
    grid.forEach((id, i) => {
      const x = pad + (i % size) * cell, y = head + Math.floor(i / size) * cell;
      ctx.fillStyle = id === FREE ? "#e3b341" : "#fbf7ee";
      ctx.fillRect(x + 4, y + 4, cell - 8, cell - 8);
      if (id === FREE) {
        ctx.fillStyle = "#2a1f05"; ctx.font = `700 ${cell / 4}px ${display}`;
        ctx.fillText("FREE", x + cell / 2, y + cell / 2);
        return;
      }
      const text = (state.squares[id] && state.squares[id].text) || "";
      if (id in state.marks) {
        ctx.save();
        ctx.globalAlpha = .55; ctx.fillStyle = colourOf(state.marks[id]);
        ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, cell * .4, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      let fs = Math.round(cell / 6.2);
      let lines;
      for (; fs > 12; fs -= 2) {
        ctx.font = `600 ${fs}px system-ui, "Segoe UI", sans-serif`;
        lines = wrap(ctx, text, cell - 26);
        if (lines.length * fs * 1.15 <= cell - 24 && lines.every(l => ctx.measureText(l).width <= cell - 20)) break;
      }
      ctx.fillStyle = "#1d1a24";
      const lh = fs * 1.15, top = y + cell / 2 - (lines.length - 1) * lh / 2;
      lines.forEach((l, k) => ctx.fillText(l, x + cell / 2, top + k * lh));
    });
    ctx.fillStyle = "#9d93b8"; ctx.font = `600 26px ${display}`;
    ctx.fillText("games.aceclan.lol/together/bingo", W / 2, H - 48);
    cv.toBlob(blob => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (state.card.slug || "bingo") + (own ? "-" + cleanSlug(state.cards[view].name.toLowerCase().replace(/\s+/g, "-")) : "") + ".png";
      document.body.append(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }, "image/png");
  }

  // ---- Panel ----------------------------------------------------------------------------------
  function setPanel(open) {
    document.body.classList.toggle("bg-open", open);
    $("panelBtn").setAttribute("aria-expanded", String(open));
  }

  function init() {
    initStart();
    $("panelBtn").addEventListener("click", () => setPanel(!document.body.classList.contains("bg-open")));
    $("panelClose").addEventListener("click", () => setPanel(false));
    $("panelShade").addEventListener("click", () => setPanel(false));
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !editing) setPanel(false); });
    const share = () => copyText(cardLink(room), msg => { $("inviteNote").textContent = msg; note(msg); });
    $("shareBtn").addEventListener("click", share);
    $("copyInvite").addEventListener("click", share);
    $("renameBtn").addEventListener("click", () => { $("renameForm").hidden = false; $("renameInput").value = nameOf(me); $("renameInput").focus(); });
    $("renameForm").addEventListener("submit", e => {
      e.preventDefault();
      const n = $("renameInput").value.trim();
      if (!n) return;
      AceLive.setName(n);
      action("rename", { name: n });
      $("renameForm").hidden = true;
    });
    for (const b of $("modeSeg").querySelectorAll("button")) b.addEventListener("click", () => {
      if (editing) stopEdit(true);
      mode = b.dataset.mode;
      try { localStorage.setItem("ace-bingo-mode:" + room, mode); } catch { /* blocked storage */ }
      if (mode === "make" && view) view = "";
      render();
    });
    $("grid").addEventListener("click", onCellClick);
    $("ideas").addEventListener("click", onCellClick);
    for (const box of [$("grid"), $("ideas")]) box.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", () => cancelDrag());
    document.addEventListener("touchmove", e => { if (drag && (drag.armed || drag.started)) e.preventDefault(); }, { passive: false });
    document.addEventListener("contextmenu", e => { if (drag && drag.armed) e.preventDefault(); });

    const t = $("titleInput");
    let titleTimer = 0;
    t.addEventListener("focus", () => { if (!t.readOnly) { holds.title = me; live({ k: "hold", id: "title" }); } });
    t.addEventListener("input", () => {
      if (t.readOnly) return;
      state.title = t.value;
      clearTimeout(titleTimer);
      titleTimer = setTimeout(() => live({ k: "text", id: "title", text: t.value }), 90);
    });
    t.addEventListener("blur", () => {
      if (t.readOnly) return;
      clearTimeout(titleTimer);
      live({ k: "text", id: "title", text: t.value });
      live({ k: "free", id: "title" });
    });
    t.addEventListener("keydown", e => { if (e.key === "Enter") t.blur(); });

    $("addForm").addEventListener("submit", e => {
      e.preventDefault();
      const v = $("addInput").value.trim();
      if (!v) return;
      action("add", { text: v, card: $("addToCard").checked });
      $("addInput").value = "";
      FX.sound("flick");
    });
    for (const b of $("sizes").querySelectorAll("button")) b.addEventListener("click", () => action("size", { size: +b.dataset.size }));
    $("freeBtn").addEventListener("click", () => action("free", { on: !state.free }));
    $("shuffleBtn").addEventListener("click", () => { action("shuffle"); FX.sound("deal"); });
    $("pickBtn").addEventListener("click", () => { action("pick"); FX.sound("roll"); });
    $("pasteBtn").addEventListener("click", () => { setPanel(true); setTimeout(() => $("pasteText").focus(), 250); });
    $("pasteGo").addEventListener("click", () => {
      const v = $("pasteText").value;
      if (!v.trim()) return note("Paste some predictions first, one on each line.");
      action("import", { text: v });
      $("pasteText").value = "";
      setPanel(false);
    });
    $("dealBtn").addEventListener("click", () => {
      if (state.cards[me] && !confirmTwice("dealBtn", "Press again for a new card (your stamps stay)")) return;
      action("deal");
      view = me;
      FX.sound("deal");
    });
    $("downloadBtn").addEventListener("click", download);
    $("lockBtn").addEventListener("click", () => action("lock", { on: !state.locked }));
    $("clearMarks").addEventListener("click", () => { if (confirmTwice("clearMarks", "Press again to take every stamp off")) action("clear_marks"); });
    $("clearCard").addEventListener("click", () => { if (confirmTwice("clearCard", "Press again to empty the card")) action("clear_card"); });
    $("dropCard").addEventListener("click", () => { action("drop_card"); view = ""; });
    $("deleteCard").addEventListener("click", () => { if (confirmTwice("deleteCard", "Press again to delete the card for good")) action("delete_card"); });
  }

  // A second press within 4 seconds confirms (no browser pop-ups).
  const armed = {};
  function confirmTwice(id, msg) {
    const b = $(id);
    if (armed[id]) { clearTimeout(armed[id].t); b.innerHTML = armed[id].html; delete armed[id]; return true; }
    armed[id] = { html: b.innerHTML, t: setTimeout(() => { b.innerHTML = armed[id].html; delete armed[id]; }, 4000) };
    if (b.querySelector("span")) b.querySelector("span").textContent = msg; else b.textContent = msg;
    return false;
  }

  init();
})();
