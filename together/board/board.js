// ACE Board: a shared live whiteboard with no edges. The server (server/games/board.py) keeps every item
// on the board (text boxes, sticky notes, pen and highlighter lines, shapes and pictures), saves the board to
// disk, and checks that people only change their own things (the leader can delete anyone's). Changes travel
// as small "live" messages, the same way Sketch & Guess sends lines, so typing and drawing show up straight
// away. The full room update carries the whole board only when this tab doesn't have it yet; otherwise it
// lists the item ids, so we can drop anything stale and ask again if we missed something.
//
// Frames are named areas (a div drawn behind everything) that carry what's inside them when moved. A line or
// arrow drawn from one thing to another keeps "a" and "b" (the ids of the things it joins) and is drawn
// between them wherever they go. On an open board anyone can change anything; "lk" marks a locked thing.
// Everyone's view is passed round too (never kept), so you can follow someone, or present to everyone.
//
// Each item is its own element (text and notes: a div, picture: a div with an img, lines and shapes: an svg)
// inside one "world" element that is moved and scaled to pan and zoom. Hiding a player's writing (the eye)
// just hides their elements, on this screen only. Undo (Ctrl+Z) keeps a list of your own changes and sends
// the reverse.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX;
  const LIM = { text: 3000, image: 700000, imageTotal: 30000000, stroke: 6000, chunk: 400 };
  const INK = ["#1f2328", "#e5484d", "#f76b15", "#d6a100", "#2f9e44", "#12a594", "#3e63dd", "#8e4ec6", "#d6409f", "#ffffff"];
  const HL = ["#ffe14d", "#7ee787", "#ff8ccf", "#79c0ff", "#ffa657"];
  const NOTES = ["#fff3a3", "#ffd6a5", "#ffc6d9", "#d7c6ff", "#bde0fe", "#c8f7c5", "#ffffff"];
  const PEN_SIZES = [3, 6, 12, 24];
  const HL_SIZES = [14, 24, 40];
  const SHAPE_SIZES = [2, 4, 8];
  const FILLABLE = ["rect", "ellipse", "diamond"];   // shapes that can be filled (lines and arrows can't)
  const TEXT_SIZES = [18, 24, 36, 56];
  const NOTE_SIZE = 20;
  const ZMIN = 0.1, ZMAX = 4;
  const IMG_MAX_SIDE = 1600;        // pictures are shrunk to this before sending
  const HISTORY = 100;              // how many of your changes Ctrl+Z remembers
  const CLIP_MARK = "[ACE Board items] ";
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const newId = () => {
    const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => abc[b % abc.length]).join("");
  };
  const SVGNS = "http://www.w3.org/2000/svg";
  const svgEl = (tag, cls) => { const e = document.createElementNS(SVGNS, tag); if (cls) e.setAttribute("class", cls); return e; };

  let socket = null, state = null, me = "", room = null;
  const items = new Map();          // id -> { d: item data, el }
  const pending = new Set();        // ids we added that the server hasn't confirmed yet
  const gone = new Map();           // id -> when we deleted it (so an older room update doesn't bring it back)
  const busy = new Set();           // ids being dragged, drawn or typed in right now
  const hidden = new Set();         // players whose writing is hidden on this screen
  const sel = new Set();            // selected item ids
  const links = new Map();          // item id -> ids of the arrows and lines joined to it
  const holds = new Map();          // text id -> who is typing in it (someone else)
  const views = new Map();          // player id -> the part of the board they're looking at
  let following = null;             // the player whose view we follow (or null)
  const FRAME_COLOURS = ["#3e63dd", "#8e4ec6", "#e5484d", "#f76b15", "#d6a100", "#2f9e44", "#12a594", "#6b7280"];
  let frameColour = FRAME_COLOURS[0];
  let tool = "select", ink = INK[0], hlColour = HL[0], noteColour = NOTES[0];
  let penSize = 6, hlSize = 24, shapeSize = 4, textSize = 24, shapeKind = "rect", shapeFill = false;
  let editing = null, editStart = null, lastResync = 0, noteTimer = 0, leaveBoard = null;
  const cam = { x: 0, y: 0, z: 1 };        // board point at the top-left of the screen, and the zoom

  const world = $("world"), viewport = $("viewport");
  const handle = document.createElement("div");       // the resize handle for one selected picture or shape
  handle.className = "bd-handle";
  handle.hidden = true;
  world.append(handle);

  // ---- Start screen: make a board, or open one from the list -------------------------------
  // Boards are named, and their link is board/?b=<slug>; the server's room name for one is "b:<slug>".
  const cleanSlug = v => String(v || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  const boardLink = slug => location.origin + location.pathname + "?b=" + slug;
  let pendingSlug = "", boards = [], listTimer = 0, serverUp = false;

  function startError(msg) {
    $("startError").textContent = msg || "";
    $("startError").hidden = !msg;
  }
  function showStart(slug, error) {
    $("gameView").hidden = true;
    $("startView").hidden = false;
    document.body.classList.remove("on-board", "bd-open");
    pendingSlug = slug || "";
    history.replaceState(null, "", location.pathname);
    document.title = "ACE Board";
    $("playerName").value = AceLive.name();
    startError(error);
    loadList();
  }
  function needName() {
    const n = $("playerName").value.trim();
    if (!n) {
      startError("Type your name first, so everyone knows whose writing is whose.");
      $("playerName").focus();
      return null;
    }
    AceLive.setName(n);
    return n;
  }
  function openBoard(slug) {
    if (!serverUp) return startError("The game server is offline right now, so boards can't be opened.");
    if (!needName()) { pendingSlug = slug; return; }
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
  const TINTS = ["#fff3a3", "#ffd6a5", "#ffc6d9", "#d7c6ff", "#bde0fe", "#c8f7c5"];
  const hashStr = t => [...String(t)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  function renderList() {
    const q = $("boardSearch").value.trim().toLowerCase();
    const list = $("boardList");
    list.innerHTML = "";
    const shown = boards.filter(b => !q || b.name.toLowerCase().includes(q));
    for (const b of shown) {
      const li = document.createElement("li");
      li.className = "board-row" + (b.slug === pendingSlug ? " wanted" : "") + (b.online ? " live" : "");
      li.style.setProperty("--tint", TINTS[hashStr(b.slug) % TINTS.length]);
      const a = document.createElement("a");
      a.className = "board-sheet";
      a.href = "?b=" + b.slug;
      a.addEventListener("click", e => { e.preventDefault(); openBoard(b.slug); });
      const name = document.createElement("b");
      name.textContent = b.name;
      const meta = document.createElement("span");
      meta.className = "board-meta";
      meta.textContent = `${b.items} thing${b.items === 1 ? "" : "s"} · changed ${ago(b.updated)}`;
      a.append(name, meta);
      if (b.online) {
        const live = document.createElement("span");
        live.className = "board-live";
        live.textContent = `${b.online} here now`;
        a.append(live);
      }
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "board-copy";
      copy.title = "Copy the link to " + b.name;
      copy.setAttribute("aria-label", copy.title);
      copy.innerHTML = '<svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>';
      copy.addEventListener("click", () => copyText(boardLink(b.slug), msg => { $("listNote").textContent = msg; }));
      li.append(a, copy);
      list.append(li);
    }
    $("boardCount").textContent = boards.length ? `(${boards.length})` : "";
    if (!serverUp) $("listNote").textContent = "The list shows while the game server is running.";
    else if (!boards.length) $("listNote").textContent = "No boards yet. Make the first one!";
    else if (!shown.length) $("listNote").textContent = "No boards match that search.";
    else if (!$("listNote").textContent.startsWith("Link") && !$("listNote").textContent.startsWith("Copy")) $("listNote").textContent = "";
  }
  async function loadList() {
    clearTimeout(listTimer);
    if ($("startView").hidden) return;
    try {
      const r = await fetch(AceLive.SERVER + "/api/board/list", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      boards = (await r.json()).boards || [];
      serverUp = true;
    } catch {
      serverUp = false;
    }
    const st = $("serverStatus");
    st.className = "server-status " + (serverUp ? "up" : "down");
    st.textContent = serverUp ? "Game server is online."
      : "Game server is offline right now. Boards open while it's running on the ACE host's PC.";
    $("createBtn").disabled = !serverUp;
    if (pendingSlug && serverUp && !boards.some(b => b.slug === pendingSlug) && !$("startError").textContent) {
      startError(`There's no board at that link any more. It may have been deleted.`);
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
      const name = $("boardName").value.trim();
      if (!name && pendingSlug) return openBoard(pendingSlug);
      if (!name) { startError("Give the board a name, like \"Biology revision\"."); $("boardName").focus(); return; }
      play({ create: name });
    });
    $("boardSearch").addEventListener("input", renderList);
    const slug = cleanSlug(new URLSearchParams(location.search).get("b"));
    if (slug && AceLive.name() && window.io) play({ slug });
    else {
      showStart(slug);
      if (slug) startError("Type your name, then press Open on the board (it's highlighted in the list).");
    }
  }

  // ---- Connection ----------------------------------------------------------------------------
  let playing = false;
  function play(opts) {
    if (playing) return;
    playing = true;
    clearTimeout(listTimer);
    room = opts.slug || null;                   // the board's slug
    let create = opts.create || "";
    $("startView").hidden = true;
    $("gameView").hidden = false;
    document.body.classList.add("on-board");
    setPanel(false);
    recentre();
    socket = AceLive.connect();
    const setConn = msg => { $("connNote").textContent = msg || ""; $("connNote").hidden = !msg; };
    const fail = msg => {
      socket.disconnect();
      socket = null;
      playing = false;
      state = null;
      firstState = true;
      clearBoard();
      undoList.length = redoList.length = 0;     // a different board next time: start afresh
      syncUndo();
      hidden.clear();
      showStart(room, msg);
    };
    leaveBoard = fail;
    function enter() {
      const base = { playerId: AceLive.playerId(), name: AceLive.name() };
      if (create) {
        socket.timeout(8000).emit("create", { ...base, game: "board", options: { name: create } }, (err, res) => {
          if (err) return fail("The game server didn't answer. Try again in a moment.");
          if (res.error) { room = null; return fail(res.error); }
          create = "";
          room = res.room.slice(2);
          history.replaceState(null, "", "?b=" + room);
        });
      } else {
        history.replaceState(null, "", "?b=" + room);
        socket.timeout(8000).emit("join", { ...base, room: "b:" + room }, (err, res) => {
          if (err) return setConn("Can't reach the game server. Retrying…");
          if (res.error) return fail("There's no board at that link. It may have been deleted.");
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
    socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => {
      if (err) note("The server didn't answer. Check your connection and try again.");
      else if (res && res.error) note(res.error);
    });
  }
  // The server may handle two quick messages at the same moment, so changes to something we've just
  // added wait until the server has said it got the add (otherwise it might not know the item yet).
  const waiting = new Map();          // id -> messages held back until its add is confirmed
  function live(msg) {
    if (msg.id && pending.has(msg.id)) {
      if (!waiting.has(msg.id)) waiting.set(msg.id, []);
      waiting.get(msg.id).push(msg);
      return;
    }
    if (socket) socket.emit("live", msg);
  }
  function note(msg) {
    const n = $("note");
    n.textContent = msg;
    n.hidden = !msg;
    clearTimeout(noteTimer);
    if (msg) noteTimer = setTimeout(() => { n.hidden = true; }, 5000);
  }

  // ---- Empty board hint (Dec 27) ---------------------------------------------------------------
  // A brand-new board used to be a blank sheet with no clue where to start. While there's nothing on it, a
  // hand-drawn hint sits in the middle (index.html #emptyHint): where the tools are, how to type, and a button
  // for the templates. It never blocks clicks on the board itself (pointer-events in style.css).
  const emptyHint = $("emptyHint");
  function syncEmpty() {
    const empty = !items.size;
    if (emptyHint.hidden !== !empty) emptyHint.hidden = !empty;
  }
  new MutationObserver(syncEmpty).observe(world, { childList: true });
  $("emptyTpl").addEventListener("click", () => $("tplBtn").click());
  syncEmpty();

  // ---- Room updates --------------------------------------------------------------------------
  let firstState = true;
  function onState(s) {
    const wasHost = state && state.isHost;
    state = s;
    me = s.you;
    if (s.board) room = s.board.slug;
    if (s.deleted) { leaveBoard && leaveBoard("That board was deleted."); return; }
    if (s.limits) Object.assign(LIM, s.limits);
    viewport.classList.toggle("host", !!s.isHost);
    const now = Date.now();
    for (const [id, t] of gone) if (now - t > 8000) gone.delete(id);
    const keep = new Set(s.ids);
    for (const id of [...items.keys()]) {
      const it = items.get(id);
      if (!keep.has(id) && !pending.has(id) && !it.draft && !busy.has(id)) removeItem(id);
    }
    if (s.items) {
      for (const d of s.items) if (!busy.has(d.id) && !gone.has(d.id)) applyItem(d);
      if (firstState && s.items.length) fitAll();
      firstState = false;
    } else if (s.ids.some(id => !items.has(id) && !gone.has(id)) && now - lastResync > 3000) {
      lastResync = now;                                   // we missed something: ask for the whole board
      action("resync");
    }
    syncOrder(s.ids);
    syncEmpty();                                          // a brand-new board has no children to watch change
    const wasOpen = prevOpen;
    prevOpen = s.open !== false;
    if (wasHost !== s.isHost || wasOpen !== prevOpen) for (const it of items.values()) draw(it);
    if (wasOpen !== null && wasOpen !== prevOpen) note(prevOpen ? "Everyone can change anything on this board now." : "Now you can only change your own things.");
    // Someone started presenting: follow them (unless it's us). When they stop, stop following them.
    if ((s.presenter || null) !== presenterSeen) {
      const old = presenterSeen;
      presenterSeen = s.presenter || null;
      if (presenterSeen && presenterSeen !== me) follow(presenterSeen, true);
      else if (old && following === old) follow(null);
    }
    if (presenting !== null && s.presenter !== me) stopPresenting(false);
    renderFrames();
    renderPanel();
    syncSelButtons();
    syncTimer(s.timer || null);
    syncVoteState(s);
    $("unclearBtn").hidden = !s.canUnclear;
    if (s.canUnclear && !canUnclearSeen) note("Board cleared. Changed your mind? \"Bring the board back\" is in the Board panel for 10 minutes.");
    canUnclearSeen = !!s.canUnclear;
  }
  let prevOpen = null, presenterSeen = null, canUnclearSeen = false;

  // Keep the elements in the server's order (what's drawn last is on top), after "bring to front" and the like.
  function syncOrder(ids) {
    const els = [];
    for (const id of ids) { const it = items.get(id); if (it) els.push(it.el); }
    const now = [...world.children].filter(el => el.classList.contains("bd-item") && items.get(el.dataset.id) && !pending.has(el.dataset.id));
    const inOrder = now.filter(el => els.includes(el));
    if (inOrder.length === els.length && inOrder.every((el, i) => el === els[i])) return;
    for (const el of els) world.insertBefore(el, handle);
    for (const el of now) if (!els.includes(el)) world.insertBefore(el, handle);   // ours, not confirmed yet: on top
  }
  function reorder(ids, to) {
    const els = ids.map(id => items.get(id)).filter(Boolean).map(it => it.el);
    if (to === "front") for (const el of els) world.insertBefore(el, handle);
    else { const first = world.firstChild; for (const el of els) world.insertBefore(el, first); }
  }

  function onLive(m) {
    if (m.k === "cur") return showCursor(m);
    if (m.k === "laser") { if (!hidden.has(m.by)) for (let i = 0; i + 1 < m.p.length; i += 2) laserPoint(m.by, m.p[i], m.p[i + 1]); return; }
    if (m.k === "view" || m.k === "summon") return gotView(m);
    if (m.k === "add") { if (!gone.has(m.item.id)) applyItem(m.item); renderPanel(); return; }
    if (m.k === "order") return reorder(m.ids, m.to);
    const it = items.get(m.id);
    if (!it) return;
    const d = it.d;
    if (m.k === "hold" || m.k === "free") {
      if (m.k === "hold") holds.set(m.id, m.by); else if (holds.get(m.id) === m.by) holds.delete(m.id);
      draw(it);
      return;
    }
    if (busy.has(m.id) && (m.k === "move" || m.k === "edit")) {
      // We're moving or typing in it right now: our version wins, so don't jump back.
      if (m.k === "edit" && editing !== m.id) for (const k of ["c", "s", "bg", "title"]) if (k in m) d[k] = m[k];
      if (editing !== m.id) draw(it);
      return;
    }
    if (m.k === "pts") d.p.push(...m.p);
    else if (m.k === "move") { d.x = m.x; d.y = m.y; if ("w" in m) { d.w = m.w; d.h = m.h; } }
    else if (m.k === "edit") { for (const k of ["text", "c", "s", "bg", "title"]) if (k in m) d[k] = m[k]; }
    else if (m.k === "lock") {
      if (m.on) d.lk = true; else delete d.lk;
      if (m.on && sel.has(m.id)) setSel([...sel]);
      syncSelButtons();
    }
    else if (m.k === "del") { removeItem(m.id); renderPanel(); return; }
    else if (m.k === "vote") { if (m.v.length) d.v = m.v; else delete d.v; paintVote(); }
    draw(it);
  }

  // ---- People --------------------------------------------------------------------------------
  function playerName(pid) {
    const p = state && state.players.find(x => x.id === pid);
    return p ? p.name : (state && state.authors && state.authors[pid]) || "Someone";
  }
  function colourIndex(pid) {
    if (!state) return 0;
    if (pid in state.colours) return state.colours[pid];
    const away = Object.keys(state.authors || {});
    return state.players.length + Math.max(0, away.indexOf(pid));
  }
  const playerColour = pid => FX.color(colourIndex(pid));
  // On an open board (the default) anyone can change anything; otherwise only your own. Locked things: nobody.
  const canChange = it => !!it && !it.d.lk && (it.d.by === me || !!(state && state.open !== false));
  const canDelete = it => !!it && !it.d.lk && (canChange(it) || !!(state && state.isHost));
  const canLock = it => !!it && (it.d.by === me || !!(state && (state.open !== false || state.isHost)));

  // ---- Drawing items -------------------------------------------------------------------------
  function applyItem(d) {
    let it = items.get(d.id);
    if (!it) {
      let el;
      if (d.kind === "text") el = document.createElement("div");
      else if (d.kind === "frame") {
        el = document.createElement("div");
        const tab = document.createElement("div");
        tab.className = "ft";
        el.append(tab);
      } else if (d.kind === "image") {
        el = document.createElement("div");
        const img = document.createElement("img");
        img.alt = "Picture";
        img.draggable = false;
        el.append(img);
      } else {
        el = svgEl("svg");
        el.append(svgEl("path", "hit"), svgEl("path", "line"));
      }
      el.dataset.id = d.id;
      el.classList.add("bd-item", "bd-" + d.kind);
      // Dec 27: a sticky note or picture that turns up after the board has loaded pops onto the board
      // (style.css .bd-born); the class goes once the little animation is over.
      if (!firstState && (d.bg || d.kind === "image")) {        // Dec 29 fix: notes are text with a bg, never kind "note"
        el.classList.add("bd-born");
        el.addEventListener("animationend", () => el.classList.remove("bd-born"), { once: true });
      }
      it = { d: { ...d, p: d.p ? [...d.p] : undefined }, el };
      items.set(d.id, it);
      world.insertBefore(el, handle);
    } else {
      if (!("lk" in d)) delete it.d.lk;
      Object.assign(it.d, d, d.p ? { p: [...d.p] } : {});
    }
    for (const end of [it.d.a, it.d.b]) if (end) { if (!links.has(end)) links.set(end, new Set()); links.get(end).add(it.d.id); }
    draw(it);
    return it;
  }

  // ---- Arrows and lines joined to things -----------------------------------------------------
  const isLink = d => d.kind === "shape" && (d.shape === "line" || d.shape === "arrow");
  const linkable = it => it && !isLink(it.d) && !it.draft;
  function edgePoint(b, tx, ty, gap = 8) {
    // Where a line from the middle of box b towards (tx, ty) leaves the box (plus a small gap).
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy;
    const len = Math.hypot(dx, dy) || 1;
    const t = Math.min(dx ? (b.w / 2) / Math.abs(dx) : Infinity, dy ? (b.h / 2) / Math.abs(dy) : Infinity);
    const k = isFinite(t) ? t : 0;
    return { x: Math.round(cx + dx * k + dx / len * gap), y: Math.round(cy + dy * k + dy / len * gap) };
  }
  function linkGeom(d) {
    // A joined line's ends, worked out from the things it joins (or its own ends when it isn't joined).
    const A = d.a && items.get(d.a), B = d.b && items.get(d.b);
    if (!A && !B) return d;
    const ba = A && itemBox(A), bb = B && itemBox(B);
    const s0 = ba ? { x: ba.x + ba.w / 2, y: ba.y + ba.h / 2 } : { x: d.x, y: d.y };
    const e0 = bb ? { x: bb.x + bb.w / 2, y: bb.y + bb.h / 2 } : { x: d.x + d.w, y: d.y + d.h };
    const st = ba ? edgePoint(ba, e0.x, e0.y) : s0, en = bb ? edgePoint(bb, s0.x, s0.y) : e0;
    return { ...d, x: st.x, y: st.y, w: en.x - st.x, h: en.y - st.y };
  }
  function drawLinks(id) {
    const set = links.get(id);
    if (set) for (const lid of set) { const l = items.get(lid); if (l) draw(l); }
  }

  // A shape's box with left/top first (w and h can be negative while it's drawn or resized).
  function shapeBox(d) {
    return { x: Math.min(d.x, d.x + d.w), y: Math.min(d.y, d.y + d.h), w: Math.abs(d.w), h: Math.abs(d.h) };
  }
  function arrowHead(d) {
    const x2 = d.x + d.w, y2 = d.y + d.h, a = Math.atan2(d.h, d.w), len = Math.max(14, d.sw * 4);
    return [[x2 - len * Math.cos(a - 0.45), y2 - len * Math.sin(a - 0.45)], [x2, y2],
            [x2 - len * Math.cos(a + 0.45), y2 - len * Math.sin(a + 0.45)]];
  }
  function shapePath(d) {
    const b = shapeBox(d);
    if (d.shape === "rect") return `M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}Z`;
    if (d.shape === "ellipse") {
      const rx = b.w / 2, ry = b.h / 2, cx = b.x + rx, cy = b.y + ry;
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${b.w} 0a${rx} ${ry} 0 1 0 ${-b.w} 0Z`;
    }
    if (d.shape === "diamond") {                         // Dec 29: the flowchart "decision" shape
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      return `M${cx} ${b.y}L${b.x + b.w} ${cy}L${cx} ${b.y + b.h}L${b.x} ${cy}Z`;
    }
    let path = `M${d.x} ${d.y}L${d.x + d.w} ${d.y + d.h}`;
    if (d.shape === "arrow" && (d.w || d.h)) {
      const [a, tip, c] = arrowHead(d);
      path += `M${a[0]} ${a[1]}L${tip[0]} ${tip[1]}L${c[0]} ${c[1]}`;
    }
    return path;
  }

  function draw(it) {
    const d = it.d, el = it.el;
    const mine = d.by === me;
    el.classList.toggle("mine", mine);
    el.classList.toggle("can-del", canDelete(it));
    el.classList.toggle("sel", sel.has(d.id));
    el.style.setProperty("--pc", playerColour(d.by));
    el.classList.toggle("can-edit", canChange(it));
    el.classList.toggle("locked", !!d.lk);
    const holder = holds.get(d.id);
    el.classList.toggle("held", !!holder && holder !== me);
    if (holder && holder !== me) { el.dataset.holder = playerName(holder) + " is typing"; el.style.setProperty("--hc", playerColour(holder)); }
    const what = { text: d.bg ? "Sticky note" : "Text", image: "Picture", pen: d.hl ? "Highlight" : "Drawing",
      shape: isLink(d) && (d.a || d.b) ? "Joined " + d.shape : "Shape", frame: "Frame" }[d.kind];
    const label = what + " by " + playerName(d.by) + (mine ? " (you)" : "") + (d.lk ? " · locked" : "");
    if (d.kind === "pen" || d.kind === "shape") el.setAttribute("aria-label", label);
    else el.title = label;
    el.style.display = hidden.has(d.by) ? "none" : "";
    if (d.kind === "frame") {
      Object.assign(el.style, { left: d.x + "px", top: d.y + "px", width: d.w + "px", height: d.h + "px" });
      el.style.setProperty("--fc", d.c);
      const tab = el.firstChild;
      if (!tab.isContentEditable && tab.textContent !== (d.title || "")) tab.textContent = d.title || "";
      tab.classList.toggle("empty", !d.title);
      tab.title = label + ". Drag to move it with everything inside, double-click to rename.";
    } else if (d.kind === "text") {
      el.style.left = d.x + "px";
      el.style.top = d.y + "px";
      el.style.color = d.c;
      el.style.fontSize = d.s + "px";
      el.classList.toggle("note", !!d.bg);
      el.style.background = d.bg || "";
      el.classList.toggle("light", !d.bg && isLight(d.c));
      if (editing !== d.id && el.textContent !== d.text) el.textContent = d.text;
    } else if (d.kind === "image") {
      Object.assign(el.style, { left: d.x + "px", top: d.y + "px", width: d.w + "px", height: d.h + "px" });
      const img = el.firstChild;
      if (img.getAttribute("src") !== d.src) img.src = d.src;
    } else {
      let x0, y0, x1, y1, path, pad, sw;
      if (d.kind === "pen") {
        const p = d.p;
        x0 = y0 = Infinity; x1 = y1 = -Infinity;
        for (let i = 0; i < p.length; i += 2) {
          x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
          y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
        }
        path = penPath(p);
        sw = d.w;
        x0 += d.x; x1 += d.x; y0 += d.y; y1 += d.y;          // a line's x, y is how far it was moved
      } else {
        const g = isLink(d) ? linkGeom(d) : d;
        const b = shapeBox(g);
        x0 = b.x; y0 = b.y; x1 = b.x + b.w; y1 = b.y + b.h;
        path = shapePath(g);
        sw = d.sw;
        el.classList.toggle("joined", g !== d);
        if (d.shape === "arrow") for (const [hx, hy] of arrowHead(g)) { x0 = Math.min(x0, hx); x1 = Math.max(x1, hx); y0 = Math.min(y0, hy); y1 = Math.max(y1, hy); }
      }
      pad = sw / 2 + 10;
      const bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2;
      const ox = d.kind === "pen" ? d.x : 0, oy = d.kind === "pen" ? d.y : 0;
      el.setAttribute("viewBox", `${x0 - pad - ox} ${y0 - pad - oy} ${bw} ${bh}`);
      el.setAttribute("width", bw);
      el.setAttribute("height", bh);
      el.style.left = (x0 - pad) + "px";
      el.style.top = (y0 - pad) + "px";
      el.classList.toggle("hl", !!d.hl);
      const [hit, line] = el.children;
      hit.setAttribute("d", path);
      hit.setAttribute("stroke-width", Math.max(sw, 16));
      line.setAttribute("d", path);
      line.setAttribute("stroke", d.c);
      line.setAttribute("stroke-width", sw);
      line.setAttribute("fill", d.fill ? d.c : "none");
      hit.classList.toggle("filled", !!d.fill);
    }
    if (sel.size === 1 && sel.has(d.id)) placeHandle();
    if (!isLink(d)) drawLinks(d.id);
    if (d.v || badges.has(d.id) || (state && state.vote)) syncBadge(it);
  }
  // Dec 29: pen lines are drawn as smooth curves through the middle of each pair of points (instead of
  // straight pieces corner to corner), so quick handwriting looks like ink, not a polygon. The points sent
  // and kept are unchanged; this is only how they're drawn (and the download reads the same path).
  function penPath(p) {
    const r = v => Math.round(v * 10) / 10;
    if (p.length <= 2) return `M${p[0]} ${p[1]}l0.01 0`;              // a single tap: a dot
    if (p.length <= 4) return `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`;
    let path = `M${p[0]} ${p[1]}`;
    for (let i = 2; i < p.length - 2; i += 2) path += `Q${p[i]} ${p[i + 1]} ${r((p[i] + p[i + 2]) / 2)} ${r((p[i + 1] + p[i + 3]) / 2)}`;
    return path + `L${p[p.length - 2]} ${p[p.length - 1]}`;
  }
  const isLight = c => {
    const n = parseInt(c.slice(1), 16);
    return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 200;
  };

  // Where an item sits on the board (for selecting with a box, fitting the view and downloading).
  function itemBox(it) {
    const d = it.d, el = it.el;
    if (d.kind === "frame") return { x: d.x, y: d.y, w: d.w, h: d.h };
    if (d.kind === "text" || d.kind === "image") return { x: d.x, y: d.y, w: el.offsetWidth || d.w || 0, h: el.offsetHeight || d.h || 0 };
    return { x: parseFloat(el.style.left), y: parseFloat(el.style.top), w: +el.getAttribute("width"), h: +el.getAttribute("height") };
  }

  function removeItem(id) {
    const it = items.get(id);
    if (!it) return;
    // Lines joined to it stay where they are now (their own ends take over).
    for (const lid of links.get(id) || []) {
      const l = items.get(lid);
      if (l) { Object.assign(l.d, (({ x, y, w, h }) => ({ x, y, w, h }))(linkGeom(l.d))); delete l.d[l.d.a === id ? "a" : "b"]; }
    }
    links.delete(id);
    for (const end of [it.d.a, it.d.b]) if (end && links.has(end)) links.get(end).delete(id);
    holds.delete(id);
    if (badges.has(id)) { badges.get(id).remove(); badges.delete(id); }
    it.el.remove();
    items.delete(id);
    if (sel.delete(id)) selChanged();
    if (editing === id) { editing = null; editStart = null; }
  }
  function clearBoard() {
    for (const id of [...items.keys()]) removeItem(id);
  }

  // Put one of our own items on the board and send it. Long pen lines go in pieces.
  function addItem(d) {
    const { by, ...data } = d;
    applyItem({ ...data, by: me });
    pending.add(data.id);
    let rest = [];
    if (data.kind === "pen" && data.p.length > LIM.chunk) {
      rest = data.p.slice(LIM.chunk);
      data.p = data.p.slice(0, LIM.chunk);
    }
    socket.emit("live", { k: "add", item: data }, () => {
      pending.delete(data.id);
      const held = waiting.get(data.id) || [];
      waiting.delete(data.id);
      held.forEach(live);
    });
    for (let i = 0; i < rest.length; i += LIM.chunk) live({ k: "pts", id: data.id, p: rest.slice(i, i + LIM.chunk) });
    renderPanel();
  }
  // Deletes one item. Returns an undo entry when it was ours (the leader can't undo deleting someone else's).
  function deleteItem(id) {
    const it = items.get(id);
    if (!canDelete(it)) return null;
    const snap = canChange(it) && !it.draft ? { t: "del", d: snapshot(it) } : null;
    if (!it.draft) live({ k: "del", id });
    gone.set(id, Date.now());
    removeItem(id);
    renderPanel();
    return snap;
  }
  function moveItem(id, to) {
    const it = items.get(id);
    if (!it) return;
    Object.assign(it.d, to);
    draw(it);
    sendMove(it.d);
  }
  function sendMove(d) {
    live(d.kind === "image" || d.kind === "shape" || d.kind === "frame" ? { k: "move", id: d.id, x: d.x, y: d.y, w: d.w, h: d.h } : { k: "move", id: d.id, x: d.x, y: d.y });
  }
  function editItem(id, vals) {
    const it = items.get(id);
    if (!it) return;
    Object.assign(it.d, vals);
    draw(it);
    if (!it.draft) live({ k: "edit", id, ...vals });
  }
  const snapshot = it => {
    const { by, ...d } = it.d;
    return { ...d, p: d.p ? [...d.p] : undefined };
  };

  // ---- Selection -----------------------------------------------------------------------------
  function setSel(ids) {
    const before = [...sel];
    sel.clear();
    for (const id of ids) if (items.has(id)) sel.add(id);
    for (const id of new Set([...before, ...sel])) if (items.has(id)) draw(items.get(id));
    selChanged();
  }
  const selItems = () => [...sel].map(id => items.get(id)).filter(Boolean);
  const ownSel = () => selItems().filter(canChange);         // the selected things you can change
  function selChanged() {
    placeHandle();
    syncSelButtons();
    syncToolbar();
  }
  function syncSelButtons() {
    const list = selItems();
    $("selBtns").hidden = !list.length;
    if (!list.length) return;
    $("dupBtn").hidden = false;
    const lockable = list.filter(canLock);
    const allLocked = lockable.length && lockable.every(it => it.d.lk);
    $("lockBtn").hidden = !lockable.length;
    $("lockBtn").classList.toggle("on", !!allLocked);
    $("lockBtn").title = allLocked ? "Unlock (Ctrl+L)" : "Lock in place, so nobody moves or changes it by mistake (Ctrl+L)";
    $("lockBtn").setAttribute("aria-label", allLocked ? "Unlock" : "Lock");
    const changeable = list.some(canChange);
    $("frontBtn").hidden = $("backBtn").hidden = !changeable;
    $("delBtn").hidden = !list.some(canDelete);
  }
  function placeHandle() {
    const [it] = sel.size === 1 ? selItems() : [];
    const ok = it && canChange(it) && (it.d.kind === "image" || it.d.kind === "frame" || (it.d.kind === "shape" && !it.d.b))
      && it.el.style.display !== "none";
    handle.hidden = !ok;
    if (!ok) return;
    const d = it.d;
    handle.style.left = d.x + d.w + "px";
    handle.style.top = d.y + d.h + "px";
  }
  // Lock or unlock the selection; bring it to the front or send it to the back.
  function lockSelected() {
    const list = selItems().filter(canLock);
    if (!list.length) return;
    const on = !list.every(it => it.d.lk);
    for (const it of list) {
      if (on) it.d.lk = true; else delete it.d.lk;
      live({ k: "lock", id: it.d.id, on });
      draw(it);
    }
    note(on ? `Locked ${list.length === 1 ? "it" : list.length + " things"}. Nobody can move, change or delete ${list.length === 1 ? "it" : "them"} until it's unlocked.` : "Unlocked.");
    syncSelButtons();
    syncToolbar();
  }
  function orderSelected(to) {
    const list = ownSel();
    if (!list.length) return;
    // Keep their order among themselves (what was on top stays on top).
    const ids = [...world.children].filter(el => el.classList.contains("bd-item") && list.some(it => it.el === el)).map(el => el.dataset.id);
    reorder(ids, to);
    live({ k: "order", ids, to });
  }
  function deleteSelected() {
    const undo = selItems().map(it => deleteItem(it.d.id)).filter(Boolean);
    if (undo.length) record(undo.length === 1 ? undo[0] : { t: "many", list: undo });
    setSel([]);
  }

  // Copies of your own things: Ctrl+C / Ctrl+V, Ctrl+X, Ctrl+D.
  let clip = null, clipToken = "", pasteCount = 0;
  function copySelected() {
    const own = selItems().filter(it => !it.draft);
    if (!own.length) return false;
    const ids = new Set(own.map(it => it.d.id));
    // Copies of joined lines stay joined only if what they join is copied too (the ids are swapped in placeCopies).
    clip = own.map(it => { const d = snapshot(it); delete d.lk; for (const e of ["a", "b"]) if (d[e] && !ids.has(d[e])) { Object.assign(d, (({ x, y, w, h }) => ({ x, y, w, h }))(linkGeom(it.d))); delete d[e]; } return d; });
    clipToken = newId();
    pasteCount = 0;
    return true;
  }
  function placeCopies(list, dx, dy) {
    const added = [], ids = [];
    const fresh = new Map(list.map(src => [src.id, newId()]));
    // Lines last, so the things they join are there first.
    const ordered = [...list.filter(x => !isLink(x)), ...list.filter(isLink)];
    for (const src of ordered) {
      if (!roomFor(src.kind, src.src ? src.src.length : 0)) break;
      const d = { ...src, id: fresh.get(src.id), x: src.x + dx, y: src.y + dy, p: src.p ? [...src.p] : undefined };
      for (const e of ["a", "b"]) if (d[e]) { if (fresh.has(d[e])) d[e] = fresh.get(d[e]); else delete d[e]; }
      addItem(d);
      added.push({ t: "add", d: { ...d, p: d.p ? [...d.p] : undefined } });
      ids.push(d.id);
    }
    if (added.length) record(added.length === 1 ? added[0] : { t: "many", list: added });
    setTool("select");
    setSel(ids);
  }
  function duplicateSelected() {
    if (copySelected()) placeCopies(clip, 30, 30);
  }

  // ---- Undo and redo (your own changes only) -------------------------------------------------
  // Entries: {t:"add", d}, {t:"del", d}, {t:"move", id, from, to}, {t:"edit", id, from, to}, {t:"many", list}.
  // Something brought back by undo gets a new id (the old one may still be remembered as deleted), so
  // later entries that point at the old id are moved over to the new one.
  const undoList = [], redoList = [];
  function record(entry) {
    undoList.push(entry);
    if (undoList.length > HISTORY) undoList.shift();
    redoList.length = 0;
    syncUndo();
  }
  function syncUndo() {
    $("undoBtn").disabled = !undoList.length;
    $("redoBtn").disabled = !redoList.length;
  }
  function renameInHistory(old, now) {
    const fix = e => {
      if (e.t === "many") e.list.forEach(fix);
      if (e.id === old) e.id = now;
      if (e.d && e.d.id === old) e.d.id = now;
    };
    undoList.forEach(fix);
    redoList.forEach(fix);
  }
  function bringBack(d) {
    if (!roomFor(d.kind, d.src ? d.src.length : 0)) return false;
    const id = newId();
    renameInHistory(d.id, id);
    addItem({ ...d, id, p: d.p ? [...d.p] : undefined });
    return true;
  }
  function run(e, back) {
    // back = true to undo the entry, false to do it again
    if (e.t === "many") return (back ? [...e.list].reverse() : e.list).every(x => run(x, back));
    if (e.t === "add" || e.t === "del") {
      const remove = (e.t === "add") === back;
      if (remove) { deleteItem(e.d.id); return true; }
      return bringBack(e.d);
    }
    if (!items.has(e.id)) return true;                // it's gone (the board was cleared): nothing to do
    if (e.t === "move") moveItem(e.id, back ? e.from : e.to);
    if (e.t === "edit") editItem(e.id, back ? e.from : e.to);
    return true;
  }
  function undo() {
    if (editing) finishEdit();
    const e = undoList.pop();
    if (!e) return;
    setSel([]);
    run(e, true);
    redoList.push(e);
    syncUndo();
  }
  function redo() {
    if (editing) finishEdit();
    const e = redoList.pop();
    if (!e) return;
    setSel([]);
    run(e, false);
    undoList.push(e);
    syncUndo();
  }
  $("undoBtn").addEventListener("click", undo);
  $("redoBtn").addEventListener("click", redo);

  // ---- Limits (the server checks them too; checking here gives a clear message) -------------
  function roomFor(kind, chars = 0) {
    if (kind === "image") {
      const pics = [...items.values()].filter(i => i.d.kind === "image");
      const total = pics.reduce((n, i) => n + i.d.src.length, 0);
      if (total + chars > LIM.imageTotal) { note("There are too many big pictures on this board. Delete some first."); return false; }
    }
    return true;
  }

  // ---- Camera: pan and zoom over a board with no edges ---------------------------------------
  function applyCam() {
    world.style.transform = `translate(${-cam.x * cam.z}px, ${-cam.y * cam.z}px) scale(${cam.z})`;
    world.style.setProperty("--iz", 1 / cam.z);          // cursors and handles stay the same size on screen
    let g = 40 * cam.z;
    while (g < 14) g *= 5;                               // keep the dots from getting too crowded
    viewport.style.backgroundSize = `${g}px ${g}px`;
    viewport.style.backgroundPosition = `${-cam.x * cam.z}px ${-cam.y * cam.z}px`;
    $("zoomLabel").textContent = Math.round(cam.z * 100) + "%";
    if (!viewTimer) viewTimer = setTimeout(sendView, 200);
  }
  let viewTimer = 0, viewSent = "";
  function sendView() {
    // Where we're looking, for anyone following us (passed on by the server, never kept).
    viewTimer = 0;
    if (!socket || !state) return;
    const v = viewRect();
    const key = [v.x, v.y, v.w, v.h].join(",");
    if (key === viewSent) return;
    viewSent = key;
    live({ k: "view", ...v });
  }
  const viewRect = () => ({ x: Math.round(cam.x), y: Math.round(cam.y), w: Math.max(1, Math.round(viewport.clientWidth / cam.z)), h: Math.max(1, Math.round(viewport.clientHeight / cam.z)) });
  function screenPt(e) {
    const r = viewport.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }
  function toBoard(e) {
    const { sx, sy } = screenPt(e);
    return { x: Math.round(cam.x + sx / cam.z), y: Math.round(cam.y + sy / cam.z) };
  }
  function viewCentre() {
    return { x: Math.round(cam.x + viewport.clientWidth / 2 / cam.z), y: Math.round(cam.y + viewport.clientHeight / 2 / cam.z) };
  }
  function zoomAt(z, sx = viewport.clientWidth / 2, sy = viewport.clientHeight / 2) {
    z = Math.max(ZMIN, Math.min(ZMAX, z));
    const wx = cam.x + sx / cam.z, wy = cam.y + sy / cam.z;
    cam.z = z;
    cam.x = wx - sx / z;
    cam.y = wy - sy / z;
    applyCam();
  }
  function visibleBounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of items.values()) {
      if (it.el.style.display === "none") continue;
      const b = itemBox(it);
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    return isFinite(x0) ? { x0, y0, x1, y1 } : null;
  }
  function fitAll() {
    // Show everything that's on the board (or go back to the middle if it's empty).
    const b = visibleBounds();
    if (!b) { recentre(); return; }
    const vw = viewport.clientWidth, vh = viewport.clientHeight, pad = 80;
    cam.z = Math.max(ZMIN, Math.min(1, Math.min(vw / (b.x1 - b.x0 + pad * 2), vh / (b.y1 - b.y0 + pad * 2))));
    cam.x = (b.x0 + b.x1) / 2 - vw / 2 / cam.z;
    cam.y = (b.y0 + b.y1) / 2 - vh / 2 / cam.z;
    applyCam();
  }
  function recentre() {
    // Back to the middle of the board (0, 0) at 100%.
    cam.z = 1;
    cam.x = -viewport.clientWidth / 2;
    cam.y = -viewport.clientHeight / 2;
    applyCam();
  }
  viewport.addEventListener("wheel", e => {
    // The scroll wheel zooms in and out around the pointer (middle-click drag or Space+drag to move around).
    e.preventDefault();
    userCam();
    const { sx, sy } = screenPt(e);
    const dy = Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 33 : 1)));
    zoomAt(cam.z * Math.exp(-dy * 0.0022), sx, sy);
  }, { passive: false });
  $("zoomIn").addEventListener("click", () => { userCam(); zoomAt(cam.z * 1.25); });
  $("zoomOut").addEventListener("click", () => { userCam(); zoomAt(cam.z / 1.25); });
  $("zoomLabel").addEventListener("click", () => { userCam(); fitAll(); });
  $("homeBtn").addEventListener("click", () => { userCam(); recentre(); });

  // ---- Pointer: select/move, text, notes, pen, highlighter, shapes, eraser, pan, pinch -------
  let drag = null;           // what the pointer is doing right now
  let sendTimer = 0, spaceDown = false;
  const touches = new Map(); // pointer id -> last position, for two-finger pan and pinch
  let pinch = null;
  const marquee = document.createElement("div");
  marquee.className = "bd-marquee";
  marquee.hidden = true;
  viewport.append(marquee);

  function itemAt(target) {
    const el = target && target.closest ? target.closest(".bd-item") : null;
    return el ? items.get(el.dataset.id) : null;
  }
  function startPan(e) {
    userCam();
    drag = { type: "pan", sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    viewport.classList.add("panning");
  }

  viewport.addEventListener("pointerdown", e => {
    if (!state) return;
    if (e.target.closest(".bd-drop")) return;
    if (e.pointerType === "touch") {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {                         // second finger: stop what the first was doing and pinch
        cancelDrag();
        userCam();
        const [a, b] = [...touches.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        return;
      }
      if (touches.size > 2) return;
    }
    const target = e.target;
    if (editing && target.closest(".bd-item")?.dataset.id === editing) return;     // clicking inside the text you're typing
    if (target.closest(".ft.editing")) return;                                      // or a frame title you're naming
    if (editing) finishEdit();
    viewport.focus({ preventScroll: true });
    try { viewport.setPointerCapture(e.pointerId); } catch { /* a pointer that's already gone */ }
    if (e.button === 1 || (e.button === 0 && spaceDown)) { e.preventDefault(); startPan(e); return; }
    if (e.button > 0) return;
    const pt = toBoard(e);
    const it = itemAt(target);

    if (target === handle) {                            // resize the one selected picture or shape
      e.preventDefault();
      const [s] = selItems();
      busy.add(s.d.id);
      drag = { type: "resize", id: s.d.id, from: pt, start: { x: s.d.x, y: s.d.y, w: s.d.w, h: s.d.h }, moved: false };
    } else if (tool === "pen" || tool === "hl") {
      e.preventDefault();
      if (!roomFor("pen")) return;
      const hl = tool === "hl";
      const d = { id: newId(), kind: "pen", x: 0, y: 0, c: hl ? hlColour : ink, w: hl ? hlSize : penSize, p: [pt.x, pt.y] };
      if (hl) d.hl = true;
      addItem(d);
      busy.add(d.id);
      drag = { type: "pen", id: d.id, queue: [], last: pt };
    } else if (tool === "shape") {
      e.preventDefault();
      if (!roomFor("shape")) return;
      const d = { id: newId(), kind: "shape", shape: shapeKind, x: pt.x, y: pt.y, w: 0, h: 0, c: ink, sw: shapeSize, fill: shapeFill && FILLABLE.includes(shapeKind) };
      // A line or arrow started on something is joined to it (and to whatever it ends on).
      const from = isLink(d) ? linkTarget(e) : null;
      if (from) { d.a = from.d.id; const b = itemBox(from); d.x = Math.round(b.x + b.w / 2); d.y = Math.round(b.y + b.h / 2); }
      addItem(d);
      busy.add(d.id);
      drag = { type: "shape", id: d.id, from: { x: d.x, y: d.y } };
    } else if (tool === "frame") {
      e.preventDefault();
      const d = { id: newId(), kind: "frame", x: pt.x, y: pt.y, w: 60, h: 40, title: "", c: frameColour };
      applyItem({ ...d, by: me });
      items.get(d.id).draft = true;              // sent when the pointer comes up (a frame starts at its real size)
      busy.add(d.id);
      drag = { type: "frame", id: d.id, from: pt };
    } else if (tool === "laser") {                  // Dec 29: a glowing trail everyone sees fade away, never kept
      e.preventDefault();
      drag = { type: "laser", queue: [pt.x, pt.y] };
      laserPoint(me, pt.x, pt.y);
      if (!sendTimer) sendTimer = setTimeout(flushLaser, 45);
    } else if (tool === "eraser") {
      e.preventDefault();
      drag = { type: "erase", erased: [] };
      if (it) erase(it);
    } else if (tool === "text" || tool === "note") {
      e.preventDefault();
      if (it && canChange(it) && it.d.kind === "text") startEdit(it.d.id);
      else newText(pt, tool === "note");
    } else {                                    // select
      if (it && (canChange(it) || canLock(it) || state.isHost)) {
        e.preventDefault();
        const id = it.d.id;
        if (e.shiftKey) {
          setSel(sel.has(id) ? [...sel].filter(x => x !== id) : [...sel, id]);
          if (!sel.has(id)) return;
        } else if (!sel.has(id)) setSel([id]);
        const moving = ownSel();
        if (!moving.length) {                          // locked, or someone else's: select only
          if (it.d.lk && !e.shiftKey) note("That's locked. Press the lock button (or Ctrl+L) to unlock it first.");
          return;
        }
        // A frame carries everything that's inside it (that you can move).
        const carried = new Set(moving.map(m => m.d.id));
        for (const f of moving.filter(m => m.d.kind === "frame")) for (const m of insideFrame(f)) carried.add(m.d.id);
        const all = [...carried].map(i => items.get(i)).filter(m => m && canChange(m));
        all.forEach(m => busy.add(m.d.id));
        drag = { type: "move", from: pt, moved: false, starts: new Map(all.map(m => [m.d.id, { x: m.d.x, y: m.d.y }])),
          snap: snapSetup(all) };
      } else if (e.pointerType === "touch") {
        if (!e.shiftKey) setSel([]);
        startPan(e);                            // one finger on empty space moves the board
      } else {
        const { sx, sy } = screenPt(e);
        drag = { type: "box", sx, sy, add: e.shiftKey ? [...sel] : [] };
        if (!e.shiftKey) setSel([]);
      }
    }
  });

  // ---- Smart guides (Dec 29) -------------------------------------------------------------------
  // While you move things, their edges and middles snap to the edges and middles of other things near
  // them (within 6 screen pixels), and a thin line shows what they lined up with, like Miro and Figma.
  // Hold Alt to move freely. Only things on screen count, so a huge board stays quick.
  const SNAP_PX = 6;
  const guideX = document.createElement("div"), guideY = document.createElement("div");
  guideX.className = "bd-guide gx"; guideY.className = "bd-guide gy";
  guideX.hidden = guideY.hidden = true;
  world.append(guideX, guideY);
  function snapSetup(moving) {
    const ids = new Set(moving.map(m => m.d.id));
    let box = null;                                          // the moving things' box together, where they started
    for (const m of moving) {
      const b = itemBox(m);
      box = box ? { x0: Math.min(box.x0, b.x), y0: Math.min(box.y0, b.y), x1: Math.max(box.x1, b.x + b.w), y1: Math.max(box.y1, b.y + b.h) }
        : { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h };
    }
    if (!box) return null;
    const v = viewRect(), xs = [], ys = [];
    for (const it of items.values()) {
      if (ids.has(it.d.id) || it.draft || it.el.style.display === "none" || isLink(it.d) || it.d.kind === "pen") continue;
      const b = itemBox(it);
      if (b.x > v.x + v.w || b.x + b.w < v.x || b.y > v.y + v.h || b.y + b.h < v.y) continue;
      xs.push([b.x, b], [b.x + b.w / 2, b], [b.x + b.w, b]);
      ys.push([b.y, b], [b.y + b.h / 2, b], [b.y + b.h, b]);
    }
    return { box, xs, ys };
  }
  function snapMove(sn, dx, dy, off) {
    if (!sn || off || (!sn.xs.length && !sn.ys.length)) { showGuides(null, null); return [dx, dy]; }
    const lim = SNAP_PX / cam.z, b = sn.box;
    const pick = (mine, list) => {
      let best = null;
      for (const m of mine) for (const [v, from] of list) {
        const gap = v - m;
        if (Math.abs(gap) <= lim && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { gap, v, from };
      }
      return best;
    };
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    const sx = pick([b.x0 + dx, b.x0 + dx + w / 2, b.x1 + dx], sn.xs);
    const sy = pick([b.y0 + dy, b.y0 + dy + h / 2, b.y1 + dy], sn.ys);
    if (sx) dx += sx.gap;
    if (sy) dy += sy.gap;
    // The guide runs from the moved things to the thing they lined up with.
    const mx = { y0: b.y0 + dy, y1: b.y1 + dy }, my = { x0: b.x0 + dx, x1: b.x1 + dx };
    showGuides(sx && { at: sx.v, from: Math.min(mx.y0, sx.from.y), to: Math.max(mx.y1, sx.from.y + sx.from.h) },
               sy && { at: sy.v, from: Math.min(my.x0, sy.from.x), to: Math.max(my.x1, sy.from.x + sy.from.w) });
    return [Math.round(dx), Math.round(dy)];
  }
  function showGuides(gx, gy) {
    guideX.hidden = !gx; guideY.hidden = !gy;
    if (gx) Object.assign(guideX.style, { left: gx.at + "px", top: gx.from - 20 + "px", height: gx.to - gx.from + 40 + "px" });
    if (gy) Object.assign(guideY.style, { top: gy.at + "px", left: gy.from - 20 + "px", width: gy.to - gy.from + 40 + "px" });
  }

  // ---- Nudge with the arrow keys (Dec 29) -------------------------------------------------------
  // Arrow keys move the selected things 1 point (Shift: 10), carrying what's inside a selected frame.
  // A run of presses is one undo step, finished half a second after the last press.
  let nudgeRun = null;
  function nudge(dx, dy) {
    const moving = ownSel();
    if (!moving.length) return false;
    const carried = new Set(moving.map(m => m.d.id));
    for (const f of moving.filter(m => m.d.kind === "frame")) for (const m of insideFrame(f)) carried.add(m.d.id);
    const all = [...carried].map(i => items.get(i)).filter(m => m && canChange(m) && !isLink(m.d));
    if (!nudgeRun) nudgeRun = { starts: new Map(), timer: 0 };
    for (const m of all) {
      if (!nudgeRun.starts.has(m.d.id)) nudgeRun.starts.set(m.d.id, { x: m.d.x, y: m.d.y });
      m.d.x += dx; m.d.y += dy;
      draw(m);
      sendMove(m.d);
    }
    clearTimeout(nudgeRun.timer);
    nudgeRun.timer = setTimeout(() => {
      const list = [];
      for (const [id, from] of nudgeRun.starts) { const m = items.get(id); if (m) list.push({ t: "move", id, from, to: { x: m.d.x, y: m.d.y } }); }
      nudgeRun = null;
      if (list.length) record(list.length === 1 ? list[0] : { t: "many", list });
    }, 500);
    return true;
  }

  // What's inside a frame: things whose box sits wholly inside it (lines joined at both ends follow by themselves).
  function insideFrame(f) {
    const fb = f.d, out = [];
    for (const m of items.values()) {
      if (m === f || m.draft || m.el.style.display === "none" || (isLink(m.d) && m.d.a && m.d.b)) continue;
      if (m.d.kind === "frame" && m.d.w * m.d.h >= fb.w * fb.h) continue;
      const b = m.d.kind === "pen" ? itemBox(m) : isLink(m.d) ? shapeBox(linkGeom(m.d)) : itemBox(m);
      if (b.x >= fb.x && b.y >= fb.y && b.x + b.w <= fb.x + fb.w && b.y + b.h <= fb.y + fb.h) out.push(m);
    }
    return out;
  }
  // The thing under the pointer that a line or arrow can be joined to (looking past the line being drawn).
  function linkTarget(e, not) {
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const it = itemAt(el);
      if (it && it.d.id !== not && linkable(it) && it.el.style.display !== "none") return it;
      if (el === viewport) break;
    }
    return null;
  }
  let linkHover = null;
  function showLinkHover(it) {
    if (linkHover === it) return;
    if (linkHover) linkHover.el.classList.remove("link-target");
    linkHover = it;
    if (it) it.el.classList.add("link-target");
  }

  function erase(it) {
    if (!canDelete(it)) return;
    const entry = deleteItem(it.d.id);
    if (entry && drag && drag.erased) drag.erased.push(entry);
  }

  viewport.addEventListener("pointermove", e => {
    if (e.pointerType === "touch" && touches.has(e.pointerId)) {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2) {
        const [a, b] = [...touches.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        cam.x -= (mx - pinch.mx) / cam.z;
        cam.y -= (my - pinch.my) / cam.z;
        const r = viewport.getBoundingClientRect();
        zoomAt(cam.z * d / (pinch.d || d), mx - r.left, my - r.top);
        pinch = { d, mx, my };
        return;
      }
    }
    if (!drag) return;
    if (drag.type === "pan") {
      cam.x = drag.cx - (e.clientX - drag.sx) / cam.z;
      cam.y = drag.cy - (e.clientY - drag.sy) / cam.z;
      applyCam();
      return;
    }
    if (drag.type === "erase") {
      erase(itemAt(document.elementFromPoint(e.clientX, e.clientY)));
      return;
    }
    if (drag.type === "laser") {
      for (const q of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).map(toBoard)) {
        drag.queue.push(q.x, q.y);
        laserPoint(me, q.x, q.y);
      }
      if (!sendTimer) sendTimer = setTimeout(flushLaser, 45);
      return;
    }
    if (drag.type === "box") {
      const { sx, sy } = screenPt(e);
      const x = Math.min(sx, drag.sx), y = Math.min(sy, drag.sy), w = Math.abs(sx - drag.sx), h = Math.abs(sy - drag.sy);
      Object.assign(marquee.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
      marquee.hidden = w < 3 && h < 3;
      drag.rect = { x0: cam.x + x / cam.z, y0: cam.y + y / cam.z, x1: cam.x + (x + w) / cam.z, y1: cam.y + (y + h) / cam.z };
      return;
    }
    const pt = toBoard(e);
    if (drag.type === "move") {
      let dx = pt.x - drag.from.x, dy = pt.y - drag.from.y;
      if (!drag.moved && Math.hypot(dx, dy) * cam.z < 3) return;
      drag.moved = true;
      [dx, dy] = snapMove(drag.snap, dx, dy, e.altKey);
      for (const [id, st] of drag.starts) {
        const it = items.get(id);
        if (!it) continue;
        it.d.x = st.x + dx;
        it.d.y = st.y + dy;
        draw(it);
      }
      if (!sendTimer) sendTimer = setTimeout(flushMove, 50);
      return;
    }
    const it = items.get(drag.id);
    if (!it) { drag = null; return; }
    if (drag.type === "pen") {
      const pts = (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).map(toBoard);
      for (const q of pts) {
        if (Math.hypot(q.x - drag.last.x, q.y - drag.last.y) < 2 / cam.z) continue;
        if (it.d.p.length >= LIM.stroke) break;
        drag.queue.push(q.x, q.y);
        it.d.p.push(q.x, q.y);
        drag.last = q;
      }
      draw(it);
      if (!sendTimer) sendTimer = setTimeout(flushPen, 40);
    } else if (drag.type === "frame") {
      it.d.x = Math.min(pt.x, drag.from.x); it.d.y = Math.min(pt.y, drag.from.y);
      it.d.w = Math.max(60, Math.abs(pt.x - drag.from.x)); it.d.h = Math.max(40, Math.abs(pt.y - drag.from.y));
      drag.moved = true;
      draw(it);
    } else if (drag.type === "shape") {
      let w = pt.x - drag.from.x, h = pt.y - drag.from.y;
      if (isLink(it.d)) {
        const to = linkTarget(e, it.d.a);
        showLinkHover(to && to.d.id !== it.d.a ? to : null);
      }
      if (e.shiftKey) {                         // Shift: a square or circle, or a line at 45° steps
        if (it.d.shape === "line" || it.d.shape === "arrow") {
          const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(w, h);
          w = Math.round(Math.cos(a) * len); h = Math.round(Math.sin(a) * len);
        } else {
          const m = Math.max(Math.abs(w), Math.abs(h));
          w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m;
        }
      }
      it.d.w = w;
      it.d.h = h;
      draw(it);
      if (!sendTimer) sendTimer = setTimeout(() => { sendTimer = 0; sendMove(it.d); }, 50);
    } else if (drag.type === "resize") {
      drag.moved = true;
      if (it.d.kind === "frame") {
        it.d.w = Math.max(60, Math.round(drag.start.w + (pt.x - drag.from.x)));
        it.d.h = Math.max(40, Math.round(drag.start.h + (pt.y - drag.from.y)));
      } else if (it.d.kind === "image") {
        const ratio = drag.start.h / drag.start.w;
        const w = Math.max(40, Math.min(8000, drag.start.w + (pt.x - drag.from.x)));
        it.d.w = Math.round(w);
        it.d.h = Math.max(16, Math.round(w * ratio));
      } else {
        it.d.w = drag.start.w + (pt.x - drag.from.x);
        it.d.h = drag.start.h + (pt.y - drag.from.y);
      }
      draw(it);
      if (!sendTimer) sendTimer = setTimeout(() => { sendTimer = 0; sendMove(it.d); }, 50);
    }
  });

  function flushLaser() {
    sendTimer = 0;
    if (!drag || drag.type !== "laser" || !drag.queue.length) return;
    while (drag.queue.length) live({ k: "laser", p: drag.queue.splice(0, 120) });
  }
  function flushPen() {
    sendTimer = 0;
    if (!drag || drag.type !== "pen" || !drag.queue.length) return;
    while (drag.queue.length) live({ k: "pts", id: drag.id, p: drag.queue.splice(0, LIM.chunk) });
  }
  function flushMove() {
    sendTimer = 0;
    if (!drag || drag.type !== "move" || !drag.moved) return;
    for (const id of drag.starts.keys()) { const it = items.get(id); if (it) sendMove(it.d); }
  }
  // Rectangles and circles are kept with left/top first once they're finished.
  function tidyShape(d) {
    if (!FILLABLE.includes(d.shape)) return;
    const b = shapeBox(d);
    Object.assign(d, b);
  }
  function endDrag() {
    if (!drag) return;
    clearTimeout(sendTimer);
    sendTimer = 0;
    const it = drag.id ? items.get(drag.id) : null;
    if (drag.type === "laser") {
      flushLaser();
    } else if (drag.type === "pen") {
      flushPen();
      if (it) record({ t: "add", d: snapshot(it) });
    } else if (drag.type === "shape" && it) {
      const to = linkHover;
      showLinkHover(null);
      if (to && isLink(it.d) && to.d.id !== it.d.a && items.has(to.d.id)) {
        // Ended on something: join it. The add can't carry it any more (it's been sent), so send it again joined.
        const b = itemBox(to);
        it.d.b = to.d.id;
        it.d.w = Math.round(b.x + b.w / 2) - it.d.x; it.d.h = Math.round(b.y + b.h / 2) - it.d.y;
        const d = snapshot(it);
        busy.delete(it.d.id);
        deleteItem(it.d.id);
        d.id = newId();
        Object.assign(d, (({ x, y, w, h }) => ({ x, y, w, h }))(linkGeom(d)));
        addItem(d);
        record({ t: "add", d: { ...d } });
        drag = null;
        viewport.classList.remove("panning");
        return;
      }
      if (Math.abs(it.d.w) < 4 && Math.abs(it.d.h) < 4) {              // a click, not a drag: make a default size
        const def = { rect: [160, 100], ellipse: [140, 100], diamond: [140, 110], line: [160, 0], arrow: [160, 0] }[it.d.shape];
        it.d.w = def[0]; it.d.h = def[1];
      }
      tidyShape(it.d);
      if (it.d.a) Object.assign(it.d, (({ x, y, w, h }) => ({ x, y, w, h }))(linkGeom(it.d)), { a: it.d.a });
      draw(it);
      sendMove(it.d);
      record({ t: "add", d: snapshot(it) });
    } else if (drag.type === "frame" && it) {
      if (!drag.moved || (it.d.w < 80 && it.d.h < 60)) {                // a click: a frame about the size of the screen
        const w = Math.round(Math.min(900, viewport.clientWidth * 0.6 / cam.z)), h = Math.round(Math.min(600, viewport.clientHeight * 0.55 / cam.z));
        Object.assign(it.d, { x: drag.from.x - Math.round(w / 2), y: drag.from.y - Math.round(h / 2), w, h });
      }
      it.draft = false;
      busy.delete(it.d.id);
      const d = snapshot(it);
      removeItem(it.d.id);
      addItem(d);
      record({ t: "add", d: { ...d } });
      setTool("select");
      setSel([d.id]);
      drag = null;
      setTimeout(() => editFrameTitle(d.id), 0);
      return;
    } else if (drag.type === "move") {
      showGuides(null, null);
      flushMove();
      if (drag.moved) {
        const list = [];
        for (const [id, st] of drag.starts) {
          const m = items.get(id);
          if (m) list.push({ t: "move", id, from: st, to: { x: m.d.x, y: m.d.y } });
        }
        if (list.length) record(list.length === 1 ? list[0] : { t: "many", list });
      }
      for (const id of drag.starts.keys()) busy.delete(id);
    } else if (drag.type === "resize" && it) {
      if (it.d.kind === "shape") tidyShape(it.d);
      draw(it);
      sendMove(it.d);
      if (drag.moved) {
        const pick = o => ({ x: o.x, y: o.y, w: o.w, h: o.h });
        record({ t: "move", id: it.d.id, from: pick(drag.start), to: pick(it.d) });
      }
    } else if (drag.type === "erase" && drag.erased.length) {
      record(drag.erased.length === 1 ? drag.erased[0] : { t: "many", list: drag.erased });
    } else if (drag.type === "box") {
      marquee.hidden = true;
      if (drag.rect) {
        const r = drag.rect, picked = [];
        for (const m of items.values()) {
          if (m.el.style.display === "none" || !(canChange(m) || state.isHost) || m.d.lk || m.draft) continue;
          const b = itemBox(m);
          if (m.d.kind === "frame") { if (b.x >= r.x0 && b.y >= r.y0 && b.x + b.w <= r.x1 && b.y + b.h <= r.y1) picked.push(m.d.id); }
          else if (b.x < r.x1 && b.x + b.w > r.x0 && b.y < r.y1 && b.y + b.h > r.y0) picked.push(m.d.id);
        }
        setSel([...new Set([...drag.add, ...picked])]);
      }
    }
    if (drag.id) busy.delete(drag.id);
    viewport.classList.remove("panning");
    drag = null;
  }
  function cancelDrag() {
    if (!drag) return;
    if (drag.type === "frame") { busy.delete(drag.id); removeItem(drag.id); drag = null; return; }
    if ((drag.type === "pen" && items.get(drag.id)?.d.p.length <= 4) || drag.type === "shape") {
      showLinkHover(null);
      busy.delete(drag.id);                             // a stroke or shape just begun by the first finger
      deleteItem(drag.id);
      drag = null;
      return;
    }
    if (drag.type === "box") { marquee.hidden = true; drag = null; return; }
    endDrag();
  }
  const pointerUp = e => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    endDrag();
  };
  viewport.addEventListener("pointerup", pointerUp);
  viewport.addEventListener("pointercancel", pointerUp);
  viewport.addEventListener("dblclick", e => {
    const it = itemAt(e.target);
    if (it && canChange(it) && it.d.kind === "text") startEdit(it.d.id);
    else if (it && canChange(it) && it.d.kind === "frame") editFrameTitle(it.d.id);
    else if ((!it || it.d.kind === "frame") && tool === "select") newText(toBoard(e), false);
  });

  // ---- Live cursors --------------------------------------------------------------------------
  // Everyone's pointer, as an arrow with their name. Sent about 15 times a second, never stored.
  const cursors = new Map();          // player id -> { el, timer }
  let curTimer = 0, curLast = null, curSent = "";
  function sendCursor() {
    curTimer = 0;
    if (!curLast) return;
    const key = curLast.off ? "off" : curLast.x + "," + curLast.y;
    if (key === curSent) return;
    curSent = key;
    live(curLast.off ? { k: "cur", off: true } : { k: "cur", x: curLast.x, y: curLast.y });
  }
  function trackCursor(e, off) {
    if (!state) return;
    curLast = off ? { off: true } : toBoard(e);
    if (!curTimer) curTimer = setTimeout(sendCursor, 66);
  }
  viewport.addEventListener("pointermove", e => { if (e.pointerType !== "touch" || drag) trackCursor(e); });
  viewport.addEventListener("pointerleave", e => trackCursor(e, true));
  function showCursor(m) {
    let c = cursors.get(m.by);
    if (m.off) { if (c) c.el.classList.add("idle"); return; }
    if (!c) {
      const el = document.createElement("div");
      el.className = "bd-cursor";
      el.innerHTML = '<svg viewBox="0 0 16 20" aria-hidden="true"><path d="M1 1l13 9-6 1.2L5 18z"/></svg><span></span>';
      world.append(el);
      c = { el, timer: 0 };
      cursors.set(m.by, c);
    }
    c.el.style.setProperty("--pc", playerColour(m.by));
    c.el.querySelector("span").textContent = playerName(m.by);
    c.el.style.left = m.x + "px";
    c.el.style.top = m.y + "px";
    c.el.style.display = hidden.has(m.by) ? "none" : "";
    c.el.classList.remove("idle");
    clearTimeout(c.timer);
    c.timer = setTimeout(() => c.el.classList.add("idle"), 4000);
  }
  function syncCursors() {
    // Called after each room update: drop people who left, hide the ones hidden with the eye.
    for (const [pid, c] of cursors) {
      const p = state.players.find(x => x.id === pid);
      if (!p || !p.online) { c.el.remove(); clearTimeout(c.timer); cursors.delete(pid); continue; }
      c.el.style.display = hidden.has(pid) ? "none" : "";
      c.el.querySelector("span").textContent = p.name;
    }
  }

  // ---- Text and sticky notes -----------------------------------------------------------------
  let editTimer = 0;
  function newText(pt, isNote) {
    if (!roomFor("text")) return;
    const id = newId();
    const d = isNote
      ? { id, by: me, kind: "text", x: pt.x - 110, y: pt.y - 30, text: "", c: "#1f2328", s: NOTE_SIZE, bg: noteColour }
      : { id, by: me, kind: "text", x: pt.x, y: Math.round(pt.y - textSize / 2), text: "", c: ink, s: textSize };
    const it = applyItem(d);
    it.draft = true;                    // not sent until there's something in it
    startEdit(id);
  }
  function readText(el) {
    return el.innerText.replace(/\n$/, "").slice(0, LIM.text);
  }
  function startEdit(id) {
    const it = items.get(id);
    if (!it) return;
    const holder = holds.get(id);
    if (holder && holder !== me) { note(`${playerName(holder)} is typing in that one.`); return; }
    if (editing && editing !== id) finishEdit();
    if (!it.draft) live({ k: "hold", id });
    editing = id;
    editStart = { id, text: it.d.text, isNew: !!it.draft };
    busy.add(id);
    setSel([id]);
    const el = it.el;
    el.contentEditable = "true";
    el.spellcheck = true;
    el.classList.add("editing");
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
  }
  function sendText(it) {
    clearTimeout(editTimer);
    editTimer = 0;
    const text = readText(it.el);
    if (!text.trim() || text === it.d.text) return;
    it.d.text = text;
    if (it.draft) {
      it.draft = false;
      addItem(snapshot(it));
    } else live({ k: "edit", id: it.d.id, text });
  }
  function finishEdit() {
    const id = editing;
    const it = items.get(id);
    const start = editStart;
    editing = null;
    editStart = null;
    if (!it) return;
    busy.delete(id);
    if (!it.draft) live({ k: "free", id });
    it.el.contentEditable = "false";
    it.el.classList.remove("editing");
    const text = readText(it.el);
    if (!text.trim()) {
      const entry = deleteItem(id);                   // an emptied text box goes away
      if (entry && start && !start.isNew) record({ t: "del", d: { ...entry.d, text: start.text } });
      return;
    }
    sendText(it);
    draw(it);
    if (start && start.id === id) {
      if (start.isNew) record({ t: "add", d: snapshot(it) });
      else if (start.text !== it.d.text) record({ t: "edit", id, from: { text: start.text }, to: { text: it.d.text } });
    }
  }
  viewport.addEventListener("input", e => {
    const it = itemAt(e.target);
    if (!it || it.d.id !== editing) return;
    if (it.el.innerText.length > LIM.text) note(`A text box holds ${LIM.text} characters at most.`);
    drawLinks(it.d.id);
    clearTimeout(editTimer);
    editTimer = setTimeout(() => sendText(it), it.draft ? 0 : 180);    // everyone sees it as you type
  });
  viewport.addEventListener("keydown", e => {
    if (!editing) return;
    if (e.key === "Escape") { e.preventDefault(); finishEdit(); viewport.focus({ preventScroll: true }); }
    e.stopPropagation();                // typing in a text box: no tool shortcuts (Ctrl+Z undoes the typing)
  });
  document.addEventListener("pointerdown", e => {
    if (editing && !viewport.contains(e.target) && !e.target.closest(".bd-dock, .bd-style")) finishEdit();
  });

  // ---- Frame titles --------------------------------------------------------------------------
  function editFrameTitle(id) {
    const it = items.get(id);
    if (!it || it.d.kind !== "frame" || !canChange(it)) return;
    const tab = it.el.firstChild, before = it.d.title || "";
    busy.add(id);
    tab.contentEditable = "true";
    tab.classList.remove("empty");
    tab.classList.add("editing");
    tab.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(tab);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    let done = false;
    const finish = keep => {
      if (done) return;
      done = true;
      busy.delete(id);
      tab.contentEditable = "false";
      tab.classList.remove("editing");
      const title = keep ? tab.textContent.replace(/\s+/g, " ").trim().slice(0, 80) : before;
      tab.textContent = title;
      if (items.has(id) && title !== before) {
        editItem(id, { title });
        record({ t: "edit", id, from: { title: before }, to: { title } });
      }
      draw(it);
      renderFrames();
      viewport.focus({ preventScroll: true });
    };
    tab.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    tab.addEventListener("blur", () => finish(true), { once: true });
  }

  // ---- Pictures ------------------------------------------------------------------------------
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
      img.src = url;
    });
  }
  function encode(img, scale, q = 0.82) {            // img: a picture or a canvas
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
    const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    const webp = c.toDataURL("image/webp", 0.8).startsWith("data:image/webp");
    if (!webp) { g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h); }        // jpeg has no see-through
    g.drawImage(img, 0, 0, w, h);
    return webp ? c.toDataURL("image/webp", q) : c.toDataURL("image/jpeg", q);
  }
  async function addImageFile(file, at) {
    if (!file || !/^image\//.test(file.type)) return;
    if (!roomFor("image")) return;
    if (file.size > 40e6) return note("That picture is too big to add.");
    note("Adding the picture…");
    let img;
    try { img = await loadImage(file); } catch { return note("That file couldn't be read as a picture."); }
    let scale = Math.min(1, IMG_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    let src = encode(img, scale);
    while (src.length > LIM.image - 1000 && scale > 0.05) {          // shrink until it fits the server's limit
      scale *= 0.75;
      src = encode(img, scale);
    }
    if (src.length > LIM.image) return note("That picture is too big to add.");
    if (!roomFor("image", src.length)) return;
    // First shown at up to about half the screen, at the current zoom.
    const show = Math.min(viewport.clientWidth, viewport.clientHeight) * 0.55 / cam.z;
    const fit = Math.min(1 / cam.z, show / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(40, Math.round(img.naturalWidth * fit)), h = Math.max(40, Math.round(img.naturalHeight * fit));
    const d = { id: newId(), kind: "image", x: Math.round(at.x - w / 2), y: Math.round(at.y - h / 2), w, h, src };
    addItem(d);
    record({ t: "add", d: { ...d } });
    note("");
    setTool("select");
    setSel([d.id]);
  }

  // ---- Documents: each page of a PDF or Word file becomes a picture everyone can write on ------
  // Done in the browser, so the server only ever sees pictures. The libraries load the first time.
  const DOC_MAX_PAGES = 30;
  const DOC_PAGE_PX = 1100;          // pages are drawn this many pixels wide (sharp enough to read when zoomed in)
  const DOC_SHOW_W = 600;            // how wide a page is on the board at 100% zoom
  const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  const LIBS = {
    pdf: [PDFJS + "pdf.min.js"],
    docx: ["https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
           "https://cdn.jsdelivr.net/npm/docx-preview@0.3.3/dist/docx-preview.min.js",
           "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"],
  };
  const scripts = {};
  function loadScript(src) {
    return scripts[src] || (scripts[src] = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = () => { delete scripts[src]; s.remove(); reject(new Error("couldn't load " + src)); };
      document.head.append(s);
    }));
  }
  async function loadLibs(kind) { for (const src of LIBS[kind]) await loadScript(src); }
  function docKind(f) {
    if (!f) return null;
    if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) return "pdf";
    if (/officedocument\.wordprocessingml/.test(f.type) || /\.docx$/i.test(f.name)) return "docx";
    if (f.type === "application/msword" || /\.doc$/i.test(f.name)) return "doc";
    return null;
  }
  const isAddable = f => f && (/^image\//.test(f.type) || docKind(f));
  function addFile(file, at) {
    if (docKind(file)) addDocFile(file, at);
    else addImageFile(file, at);
  }

  async function pdfPages(file, onPage) {
    await loadLibs("pdf");
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    try {
      const n = Math.min(pdf.numPages, DOC_MAX_PAGES);
      for (let i = 1; i <= n; i++) {
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: DOC_PAGE_PX / page.getViewport({ scale: 1 }).width });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        const g = c.getContext("2d");
        g.fillStyle = "#ffffff";
        g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp, intent: "print" }).promise;   // "print": keeps going in a background tab
        page.cleanup();
        if (!await onPage(c, i, n)) break;
      }
      return pdf.numPages;
    } finally {
      pdf.destroy();
    }
  }

  function blankPage(c) {                              // nothing but white (a page break can leave one)
    const s = document.createElement("canvas");
    s.width = 60; s.height = 85;
    const g = s.getContext("2d");
    g.drawImage(c, 0, 0, s.width, s.height);
    const px = g.getImageData(0, 0, s.width, s.height).data;
    for (let i = 0; i < px.length; i += 4) if (px[i] < 235 || px[i + 1] < 235 || px[i + 2] < 235) return false;
    return true;
  }
  async function docxPages(file, onPage) {
    await loadLibs("docx");
    const box = document.createElement("div");
    box.className = "bd-docx-render";
    document.body.append(box);
    try {
      await docx.renderAsync(await file.arrayBuffer(), box, null,
        { inWrapper: false, breakPages: true, ignoreLastRenderedPageBreak: false, experimental: true });
      await document.fonts.ready;
      const sections = [...box.querySelectorAll("section.docx")];
      let made = 0, total = 0;
      const shots = [];
      for (const sec of sections) {
        const c = await html2canvas(sec, { backgroundColor: "#ffffff", scale: DOC_PAGE_PX / Math.max(1, sec.offsetWidth),
                                          logging: false, windowWidth: sec.scrollWidth + 40 });
        // A part of the document with no page breaks in it can be very long: cut it into A4-shaped pages.
        const pageH = Math.round(c.width * 1.414);
        for (let y = 0; y < c.height; y += pageH) {
          const h = Math.min(pageH, c.height - y);
          if (y && h < 60) break;
          shots.push([c, y, h]);
        }
        total = shots.length;
        if (total >= DOC_MAX_PAGES) break;
      }
      const n = Math.min(total, DOC_MAX_PAGES);
      const pages = [];
      for (const [c, y, h] of shots.slice(0, n)) {
        const p = document.createElement("canvas");
        p.width = c.width;
        p.height = h;
        p.getContext("2d").drawImage(c, 0, y, c.width, h, 0, 0, c.width, h);
        if (!blankPage(p)) pages.push(p);
      }
      total -= n - pages.length;
      for (const p of pages) if (!await onPage(p, ++made, pages.length)) break;
      return total;
    } finally {
      box.remove();
    }
  }

  let docBusy = false;
  async function addDocFile(file, at) {
    const kind = docKind(file);
    if (kind === "doc") return note("Old .doc files can't be read. Open it in Word and save it as .docx or PDF, then add that.");
    if (docBusy) return note("Still adding the last document. Try again when it's done.");
    if (file.size > 60e6) return note("That document is too big to add.");
    if (!roomFor("image")) return;
    docBusy = true;
    note("Opening the document…");
    // Pages show about 600 px wide on screen (less on a phone), whatever the zoom.
    const w = Math.round(Math.max(100, Math.min(4000, Math.min(DOC_SHOW_W, viewport.clientWidth * 0.85) / cam.z)));
    const x = Math.round(at.x - w / 2);
    let y = Math.round(at.y - viewport.clientHeight * 0.35 / cam.z);
    const added = [], ids = [];
    // The file name goes above the first page, so everyone knows what it is.
    if (roomFor("text")) {
      const label = { id: newId(), kind: "text", x, y, text: file.name.slice(0, 120), c: ink, s: 24 };
      addItem(label);
      added.push({ t: "add", d: { ...label } });
      ids.push(label.id);
      y += 44;
    }
    let total = 0, full = false;
    const onPage = (c, i, n) => {
      note(`Adding page ${i} of ${n}…`);
      let scale = 1, src = encode(c, scale, 0.75);
      while (src.length > LIM.image - 1000 && scale > 0.2) {
        scale *= 0.8;
        src = encode(c, scale, 0.75);
      }
      if (src.length > LIM.image || !roomFor("image", src.length)) { full = true; return false; }
      const h = Math.round(w * c.height / c.width);
      const d = { id: newId(), kind: "image", x, y, w, h, src };
      addItem(d);
      added.push({ t: "add", d: { ...d } });
      ids.push(d.id);
      y += h + 24;
      return new Promise(r => setTimeout(() => r(true), 30));      // let the page breathe between pages
    };
    try {
      total = kind === "pdf" ? await pdfPages(file, onPage) : await docxPages(file, onPage);
      const pages = added.filter(a => a.d.kind === "image").length;
      if (!pages) note(full ? "There's no room left for pictures on this board. Delete some first." : "That document has no pages to show.");
      else if (full) note(`Added ${pages} page${pages === 1 ? "" : "s"}, then the board ran out of room for pictures.`);
      else if (total > pages) note(`Added the first ${pages} pages (of ${total}). A board takes ${DOC_MAX_PAGES} pages of one document at a time.`);
      else note(`Added ${pages} page${pages === 1 ? "" : "s"}. Everyone can write and draw on ${pages === 1 ? "it" : "them"}.`);
    } catch (e) {
      console.warn(e);
      note(/couldn't load/.test(e.message) ? "Couldn't load the document reader. Check your internet and try again."
        : /password/i.test(e.message || e.name) ? "That PDF has a password, so it can't be added."
        : "That document couldn't be read.");
    } finally {
      docBusy = false;
    }
    if (added.length) {
      record(added.length === 1 ? added[0] : { t: "many", list: added });
      setTool("select");
      setSel(ids);
    }
  }

  const typing = e => e.target.closest && e.target.closest("input, textarea, select, [contenteditable='true']");
  document.addEventListener("copy", e => {
    if (!state || $("gameView").hidden || editing || typing(e) || getSelection().toString()) return;
    if (!copySelected()) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", CLIP_MARK + clipToken);
  });
  document.addEventListener("cut", e => {
    if (!state || $("gameView").hidden || editing || typing(e) || getSelection().toString()) return;
    if (!copySelected()) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", CLIP_MARK + clipToken);
    const own = new Set(ownSel().map(it => it.d.id));
    setSel([...own]);
    deleteSelected();
  });
  document.addEventListener("paste", e => {
    if (!state || $("gameView").hidden) return;
    const files = [...(e.clipboardData?.files || [])].filter(isAddable);
    if (editing) {
      e.preventDefault();               // paste into a text box as plain text
      const text = e.clipboardData.getData("text/plain");
      if (text) document.execCommand("insertText", false, text);
      return;
    }
    if (e.target.closest && e.target.closest("input, textarea")) return;
    const text = e.clipboardData.getData("text/plain");
    if (clip && text === CLIP_MARK + clipToken) {      // our own copied things
      e.preventDefault();
      pasteCount++;
      placeCopies(clip, 30 * pasteCount, 30 * pasteCount);
      return;
    }
    if (files.length) {
      e.preventDefault();
      const c = viewCentre();
      files.forEach((f, i) => addFile(f, { x: c.x + i * 40, y: c.y + i * 40 }));
      return;
    }
    if (text && text.trim() && !text.startsWith(CLIP_MARK) && roomFor("text")) {
      e.preventDefault();
      const c = viewCentre();
      const d = { id: newId(), kind: "text", x: Math.round(c.x - 100 / cam.z), y: c.y, text: text.slice(0, LIM.text), c: ink, s: textSize };
      addItem(d);
      record({ t: "add", d: { ...d } });
    }
  });

  let dragDepth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes("Files");
  viewport.addEventListener("dragenter", e => {
    if (!hasFiles(e)) return;
    dragDepth++;
    $("dropHint").hidden = false;
  });
  viewport.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("dropHint").hidden = true; } });
  viewport.addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault(); });
  viewport.addEventListener("drop", e => {
    e.preventDefault();
    dragDepth = 0;
    $("dropHint").hidden = true;
    const at = toBoard(e);
    [...e.dataTransfer.files].filter(isAddable)
      .forEach((f, i) => addFile(f, { x: at.x + i * 40, y: at.y + i * 40 }));
  });
  $("addImage").addEventListener("click", () => $("imageFile").click());
  $("imageFile").addEventListener("change", () => {
    const f = $("imageFile").files[0];
    $("imageFile").value = "";
    if (f) addFile(f, viewCentre());
  });

  // ---- Download the board as a picture -------------------------------------------------------
  // Drawn again on a canvas from the items themselves (what you can see: hidden players are left out).
  function wrapLines(g, text, maxW) {
    const out = [];
    for (const para of text.split("\n")) {
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        if (g.measureText(line + word).width <= maxW || !line.trim()) {
          line += word;
          while (g.measureText(line).width > maxW && line.length > 1) {      // one very long word
            let cut = line.length - 1;
            while (cut > 1 && g.measureText(line.slice(0, cut)).width > maxW) cut--;
            out.push(line.slice(0, cut));
            line = line.slice(cut);
          }
        } else {
          out.push(line.trimEnd());
          line = word.trimStart();
        }
      }
      out.push(line);
    }
    return out;
  }
  function downloadPicture(frame) {
    const b = frame && frame.d ? { x0: frame.d.x, y0: frame.d.y - 44, x1: frame.d.x + frame.d.w, y1: frame.d.y + frame.d.h } : visibleBounds();
    if (!b) return note("There's nothing on the board to download yet.");
    const touches = it => { const r = itemBox(it); return r.x < b.x1 && r.x + r.w > b.x0 && r.y < b.y1 && r.y + r.h > b.y0; };
    const pad = 40, w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2;
    const scale = Math.min(2, 8000 / Math.max(w, h), Math.sqrt(40e6 / (w * h)));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const g = c.getContext("2d");
    g.fillStyle = "#fbfaf7";
    g.fillRect(0, 0, c.width, c.height);
    g.setTransform(scale, 0, 0, scale, (pad - b.x0) * scale, (pad - b.y0) * scale);
    const all = [...world.querySelectorAll(".bd-item")];
    for (const el of [...all.filter(e => e.classList.contains("bd-frame")), ...all.filter(e => !e.classList.contains("bd-frame"))]) {
      const it = items.get(el.dataset.id);
      if (!it || el.style.display === "none" || it.draft || (frame && !touches(it))) continue;
      const d = it.d;
      g.save();
      if (frame && frame.d) { g.beginPath(); g.rect(b.x0 - 1, b.y0 - 1, b.x1 - b.x0 + 2, b.y1 - b.y0 + 2); g.clip(); }
      if (d.kind === "frame") {
        g.fillStyle = d.c + "14";
        g.strokeStyle = d.c;
        g.lineWidth = 2;
        g.beginPath(); g.roundRect ? g.roundRect(d.x, d.y, d.w, d.h, 14) : g.rect(d.x, d.y, d.w, d.h);
        g.fill(); g.stroke();
        if (d.title) {
          g.font = `700 22px ${FONT}`;
          g.fillStyle = d.c;
          g.textBaseline = "bottom";
          g.fillText(d.title, d.x + 4, d.y - 10, d.w);
        }
        g.restore();
        continue;
      }
      if (d.kind === "image") {
        g.drawImage(el.firstChild, d.x, d.y, d.w, d.h);
      } else if (d.kind === "text") {
        const box = itemBox(it), note = !!d.bg, inset = note ? 16 : 4;
        if (note) {
          g.shadowColor = "rgba(0,0,0,.18)"; g.shadowBlur = 10; g.shadowOffsetY = 3;
          g.fillStyle = d.bg;
          g.fillRect(d.x, d.y, box.w, box.h);
          g.shadowColor = "transparent";
        }
        g.font = `500 ${d.s}px ${FONT}`;
        g.fillStyle = d.c;
        g.textBaseline = "top";
        const lh = d.s * 1.25;
        wrapLines(g, d.text, box.w - inset * 2).forEach((line, i) => g.fillText(line, d.x + inset, d.y + (note ? inset : 2) + i * lh + (lh - d.s) / 2));
      } else {
        const path = new Path2D(el.children[1].getAttribute("d"));
        g.lineCap = g.lineJoin = "round";
        g.strokeStyle = d.c;
        if (d.kind === "pen") {
          g.translate(d.x, d.y);
          g.lineWidth = d.w;
          if (d.hl) { g.globalAlpha = 0.4; g.globalCompositeOperation = "multiply"; g.lineCap = "butt"; }
        } else {
          g.lineWidth = d.sw;
          if (d.fill) { g.globalAlpha = 0.18; g.fillStyle = d.c; g.fill(path); g.globalAlpha = 1; }
        }
        g.stroke(path);
      }
      g.restore();
    }
    c.toBlob(blob => {
      if (!blob) return note("The picture couldn't be made. Try zooming in on part of the board.");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `ace-board-${room || "board"}` + (frame && frame.d && frame.d.title ? "-" + frame.d.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") : "") + ".png";
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, "image/png");
  }
  $("downloadBtn").addEventListener("click", () => downloadPicture());

  // ---- Following someone, presenting, and bringing everyone to you ---------------------------
  let camAnim = 0;
  function showRect(r, animate = true) {
    // Fit a part of the board (x, y, w, h) on the screen, gliding there.
    const vw = viewport.clientWidth, vh = viewport.clientHeight;
    const z = Math.max(ZMIN, Math.min(ZMAX, Math.min(vw / r.w, vh / r.h)));
    const to = { z, x: r.x + r.w / 2 - vw / 2 / z, y: r.y + r.h / 2 - vh / 2 / z };
    cancelAnimationFrame(camAnim);
    if (!animate || FX.still?.()) { Object.assign(cam, to); applyCam(); return; }
    const from = { ...cam }, t0 = performance.now(), T = 380;
    const step = now => {
      const k = Math.min(1, (now - t0) / T), e = 1 - Math.pow(1 - k, 3);
      // Zoom moves in log space so it feels even.
      cam.z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e);
      const cx = (from.x + viewport.clientWidth / 2 / from.z) + ((to.x + vw / 2 / to.z) - (from.x + vw / 2 / from.z)) * e;
      const cy = (from.y + viewport.clientHeight / 2 / from.z) + ((to.y + vh / 2 / to.z) - (from.y + vh / 2 / from.z)) * e;
      cam.x = cx - vw / 2 / cam.z;
      cam.y = cy - vh / 2 / cam.z;
      applyCam();
      if (k < 1) camAnim = requestAnimationFrame(step);
    };
    camAnim = requestAnimationFrame(step);
  }
  function gotView(m) {
    views.set(m.by, m);
    if (m.k === "summon") {
      if (presenting !== null) return;
      showRect(m);
      note(`${playerName(m.by)} brought everyone to what they're looking at.`);
      return;
    }
    if (following === m.by) showRect(m, true);
  }
  function follow(pid, quiet) {
    if (pid === me) pid = null;
    following = pid;
    $("followBar").hidden = !pid;
    if (pid) {
      $("followName").textContent = playerName(pid);
      $("followBar").style.setProperty("--pc", playerColour(pid));
      const v = views.get(pid);
      if (v) showRect(v);
      if (!quiet) note(`Following ${playerName(pid)}. Move around yourself to stop.`);
    }
    renderPanel();
  }
  function userCam() {
    // You moved the view yourself: stop following (and stop any glide).
    cancelAnimationFrame(camAnim);
    if (following) { const who = playerName(following); follow(null); note(`Stopped following ${who}.`); }
  }
  // Frames in reading order: top to bottom in rows, left to right along a row.
  function framesInOrder() {
    const list = [...items.values()].filter(it => it.d.kind === "frame" && !it.draft && it.el.style.display !== "none");
    const rowH = 240;
    return list.sort((a, b) => Math.floor(a.d.y / rowH) - Math.floor(b.d.y / rowH) || a.d.x - b.d.x || a.d.y - b.d.y);
  }
  const frameRect = f => ({ x: f.d.x - 30, y: f.d.y - 60, w: f.d.w + 60, h: f.d.h + 90 });
  function goFrame(f) {
    userCam();
    showRect(frameRect(f));
    setTimeout(sendView, 420);
  }
  let presenting = null;                       // which frame we're on while presenting (-1: no frames, just our view)
  function startPresenting() {
    setFramesPop(false);
    presenting = -1;
    action("present", { on: true });
    const frames = framesInOrder();
    if (frames.length) presentStep(0);
    renderFrames();
    note(frames.length ? "You're presenting: everyone follows your view. Use the arrows (or ← →) to go through the frames."
      : "You're presenting: everyone follows your view. Add frames to step through parts of the board.");
  }
  function presentStep(i) {
    const frames = framesInOrder();
    if (!frames.length) return;
    presenting = (i + frames.length) % frames.length;
    goFrame(frames[presenting]);
    renderFrames();
  }
  function stopPresenting(tell = true) {
    if (presenting === null) return;
    presenting = null;
    if (tell) action("present", { on: false });
    renderFrames();
  }
  function summon() {
    setFramesPop(false);
    live({ k: "summon", ...viewRect() });
    note("Everyone's view jumped to yours.");
  }
  function setFramesPop(open) {
    $("framesPop").hidden = !open;
    $("framesBtn").setAttribute("aria-expanded", String(open));
    if (open) { setTplPop(false); renderFrames(); }
  }
  function renderFrames() {
    if (!state) return;
    const frames = framesInOrder();
    const list = $("frameList");
    list.innerHTML = "";
    frames.forEach((f, i) => {
      const li = document.createElement("li");
      li.style.setProperty("--fc", f.d.c);
      const go = button("fr-go", "Go to " + (f.d.title || "this frame"), "", presenting === i, () => {
        if (presenting !== null) presentStep(i); else goFrame(f);
        setFramesPop(false);
      });
      const n = document.createElement("i");
      n.textContent = i + 1;
      const t = document.createElement("span");
      t.textContent = f.d.title || "Untitled frame";
      go.append(n, t);
      const dl = button("fr-dl", "Download " + (f.d.title || "this frame") + " as a picture",
        '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>', false, () => downloadPicture(f));
      li.append(go, dl);
      list.append(li);
    });
    $("framesEmpty").hidden = !!frames.length;
    $("framesCount").textContent = frames.length ? String(frames.length) : "";
    const presenter = state.presenter && state.presenter !== me ? state.presenter : null;
    $("presentBtn").textContent = presenting !== null ? "Stop presenting" : "Present";
    $("presentBtn").disabled = !!presenter;
    $("presentBtn").title = presenter ? `${playerName(presenter)} is presenting` : "Everyone follows your view while you step through the frames";
    $("presentBar").hidden = presenting === null;
    if (presenting !== null) {
      const f = frames[presenting];
      $("presentWhere").textContent = f ? `${presenting + 1} / ${frames.length} · ${f.d.title || "Untitled frame"}` : "Everyone is following your view";
      $("presentPrev").hidden = $("presentNext").hidden = frames.length < 2;
    }
  }
  $("framesBtn").addEventListener("click", () => setFramesPop($("framesPop").hidden));
  $("presentBtn").addEventListener("click", () => { if (presenting !== null) stopPresenting(); else startPresenting(); setFramesPop(false); });
  $("summonBtn").addEventListener("click", summon);
  $("presentPrev").addEventListener("click", () => presentStep(presenting - 1));
  $("presentNext").addEventListener("click", () => presentStep(presenting + 1));
  $("presentStop").addEventListener("click", () => stopPresenting());
  $("followStop").addEventListener("click", () => { const who = following; follow(null); if (who && state && state.presenter === who) note("You stopped following the presentation. Click their face to follow again."); });
  $("faces").addEventListener("click", e => {
    const a = e.target.closest("[data-pid]");
    if (a) follow(following === a.dataset.pid ? null : a.dataset.pid);
  });

  // ---- Templates: ready-made layouts of frames, notes and arrows ------------------------------
  const TEMPLATES = [
    { id: "kanban", name: "Task board", about: "To do, doing, done" },
    { id: "mindmap", name: "Mind map", about: "One idea in the middle, branches around it" },
    { id: "proscons", name: "Pros and cons", about: "Two sides and a verdict" },
    { id: "timeline", name: "Timeline", about: "Steps joined left to right" },
    { id: "week", name: "Week plan", about: "Monday to Sunday" },
    { id: "retro", name: "Look back", about: "Went well, didn't, try next time" },
    { id: "study", name: "Revision", about: "Topics, what I know, what to revise" },
    { id: "flow", name: "Flowchart", about: "Start, a choice, two outcomes" },
  ];
  function buildTemplate(kind, c) {
    // Returns items placed around c (the middle of the screen). Notes are 220 wide.
    const out = [];
    const id = () => newId();
    const frame = (x, y, w, h, title, col = "#3e63dd") => { const d = { id: id(), kind: "frame", x, y, w, h, title, c: col }; out.push(d); return d; };
    const noteAt = (x, y, text, bg = NOTES[0], s = NOTE_SIZE) => { const d = { id: id(), kind: "text", x, y, text, c: "#1f2328", s, bg }; out.push(d); return d; };
    const textAt = (x, y, text, s = 36, col = "#1f2328") => { const d = { id: id(), kind: "text", x, y, text, c: col, s }; out.push(d); return d; };
    const join = (a, b, shape = "arrow") => { out.push({ id: id(), kind: "shape", shape, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y, c: "#1f2328", sw: 4, fill: false, a: a.id, b: b.id }); };
    const X = c.x, Y = c.y;
    if (kind === "kanban") {
      [["To do", "#6b7280", NOTES[0]], ["Doing", "#f76b15", NOTES[1]], ["Done", "#2f9e44", NOTES[5]]].forEach(([t, col, bg], i) => {
        const fx = X - 600 + i * 400;
        frame(fx, Y - 300, 360, 640, t, col);
        noteAt(fx + 70, Y - 250, i === 0 ? "Something to do" : i === 1 ? "Being done now" : "Finished!", bg);
      });
    } else if (kind === "mindmap") {
      const mid = noteAt(X - 110, Y - 50, "Big idea", NOTES[3], 24);
      const spots = [[-480, -260], [260, -260], [-520, 40], [300, 40], [-380, 300], [160, 300]];
      spots.forEach(([dx, dy], i) => join(mid, noteAt(X + dx, Y + dy, "Branch " + (i + 1), NOTES[(i % 5) + 0]), "line"));
    } else if (kind === "proscons") {
      frame(X - 560, Y - 320, 520, 560, "Pros", "#2f9e44");
      frame(X + 40, Y - 320, 520, 560, "Cons", "#e5484d");
      textAt(X - 520, Y - 380, "Should we…?", 44);
      noteAt(X - 520, Y - 260, "A good thing", NOTES[5]);
      noteAt(X + 80, Y - 260, "A bad thing", NOTES[2]);
      frame(X - 560, Y + 280, 1120, 200, "Verdict", "#8e4ec6");
    } else if (kind === "timeline") {
      const steps = [];
      for (let i = 0; i < 5; i++) steps.push(noteAt(X - 760 + i * 320, Y - 50, ["First", "Then", "Next", "After that", "Finally"][i], NOTES[4]));
      for (let i = 0; i < 4; i++) join(steps[i], steps[i + 1]);
      textAt(X - 760, Y - 170, "Timeline", 44);
    } else if (kind === "week") {
      ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].forEach((day, i) => {
        frame(X - 980 + (i % 4) * 500, Y - 420 + Math.floor(i / 4) * 460, 460, 400, day, i >= 5 ? "#d6409f" : "#3e63dd");
      });
    } else if (kind === "retro") {
      [["Went well", "#2f9e44", NOTES[5]], ["Didn't go well", "#e5484d", NOTES[2]], ["Try next time", "#3e63dd", NOTES[4]]].forEach(([t, col, bg], i) => {
        const fx = X - 600 + i * 400;
        frame(fx, Y - 300, 360, 560, t, col);
        noteAt(fx + 70, Y - 250, "…", bg);
      });
    } else if (kind === "study") {
      frame(X - 700, Y - 340, 420, 680, "Topics", "#3e63dd");
      frame(X - 240, Y - 340, 460, 680, "I know this", "#2f9e44");
      frame(X + 260, Y - 340, 460, 680, "Revise again", "#e5484d");
      noteAt(X - 600, Y - 280, "Topic 1", NOTES[4]);
      noteAt(X - 600, Y - 120, "Topic 2", NOTES[4]);
    } else if (kind === "flow") {
      const a = noteAt(X - 110, Y - 360, "Start", NOTES[5]);
      const q = noteAt(X - 110, Y - 110, "A choice?", NOTES[0]);
      const y = noteAt(X - 460, Y + 160, "Yes: do this", NOTES[4]);
      const n = noteAt(X + 240, Y + 160, "No: do that", NOTES[2]);
      join(a, q); join(q, y); join(q, n);
    }
    return out;
  }
  function placeTemplate(kind) {
    setTplPop(false);
    const list = buildTemplate(kind, viewCentre());
    const added = [];
    for (const d of [...list.filter(d => !isLink(d)), ...list.filter(isLink)]) {
      addItem(d);
      if (isLink(d)) { const it = items.get(d.id); if (it) { Object.assign(it.d, (({ x, y, w, h }) => ({ x, y, w, h }))(linkGeom(it.d))); sendMove(it.d); } }
      added.push({ t: "add", d: { ...d } });
    }
    if (!added.length) return;
    record({ t: "many", list: added });
    setTool("select");
    setSel(list.filter(d => d.kind !== "shape").map(d => d.id));
    const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const d of list) { const it = items.get(d.id); if (!it) continue; const r = itemBox(it); b.x0 = Math.min(b.x0, r.x); b.y0 = Math.min(b.y0, r.y); b.x1 = Math.max(b.x1, r.x + r.w); b.y1 = Math.max(b.y1, r.y + r.h); }
    if (isFinite(b.x0)) { userCam(); showRect({ x: b.x0 - 60, y: b.y0 - 80, w: b.x1 - b.x0 + 120, h: b.y1 - b.y0 + 160 }); }
    note("Added. Double-click a note or frame title to change it.");
  }
  function setTplPop(open) {
    $("tplPop").hidden = !open;
    $("tplBtn").setAttribute("aria-expanded", String(open));
    if (open) setFramesPop(false);
  }
  (() => {
    const ul = $("tplList");
    for (const t of TEMPLATES) {
      const b = button("tpl", t.name, `<i class="tpl-art tpl-${t.id}"></i><b>${t.name}</b><span>${t.about}</span>`, false, () => placeTemplate(t.id));
      const li = document.createElement("li");
      li.append(b);
      ul.append(li);
    }
  })();
  $("tplBtn").addEventListener("click", () => setTplPop($("tplPop").hidden));
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest("#framesPop, #framesBtn")) setFramesPop(false);
    if (!e.target.closest("#tplPop, #tplBtn")) setTplPop(false);
  });

  // ---- Toolbar -------------------------------------------------------------------------------
  function setTool(t) {
    if (editing) finishEdit();
    tool = t;
    viewport.dataset.tool = t;
    document.querySelectorAll("#tools .tb").forEach(b => b.classList.toggle("on", b.dataset.tool === t));
    if (t !== "select" && sel.size) setSel([]);
    syncToolbar();
  }
  // What the colour buttons change: sticky notes' paper, highlighter, or ink (text, pen, shapes).
  function paletteMode() {
    const own = ownSel();
    if (tool === "frame" || (own.length && own.every(it => it.d.kind === "frame"))) return "frame";
    if (tool === "note" || (own.length && own.every(it => it.d.bg))) return "note";
    if (tool === "hl" || (own.length && own.every(it => it.d.hl))) return "hl";
    return "ink";
  }
  function button(cls, title, inner, on, click) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls + (on ? " on" : "");
    b.title = title;
    b.setAttribute("aria-label", title);
    if (inner instanceof Node) b.append(inner); else b.innerHTML = inner;
    b.addEventListener("click", click);
    return b;
  }
  const SHAPE_ICONS = {
    rect: ['Box', '<svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="1"/></svg>'],
    ellipse: ['Circle', '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="8" ry="6"/></svg>'],
    diamond: ['Diamond (a flowchart choice)', '<svg viewBox="0 0 24 24"><path d="M12 3l9 9-9 9-9-9z"/></svg>'],
    line: ['Line', '<svg viewBox="0 0 24 24"><path d="M5 19L19 5"/></svg>'],
    arrow: ['Arrow', '<svg viewBox="0 0 24 24"><path d="M5 19L19 5M10 5h9v9"/></svg>'],
  };
  function syncToolbar() {
    const own = ownSel();
    const one = own.length === 1 ? own[0] : null;
    const mode = paletteMode();
    // Colours
    const palette = mode === "frame" ? FRAME_COLOURS : mode === "note" ? NOTES : mode === "hl" ? HL : INK;
    const current = one ? (one.d.bg || one.d.c) : mode === "frame" ? frameColour : mode === "note" ? noteColour : mode === "hl" ? hlColour : ink;
    const sw = $("swatches");
    sw.innerHTML = "";
    sw.hidden = tool === "eraser" || (tool === "select" && sel.size && !own.some(it => it.d.kind !== "image"));
    for (const c of palette) {
      const b = button("sw", (mode === "note" ? "Note colour " : mode === "frame" ? "Frame colour " : "Colour ") + c, "", c === current, () => pickColour(c));
      b.style.setProperty("--c", c);
      sw.append(b);
    }
    // Sizes and shape options
    const box = $("sizes");
    box.innerHTML = "";
    const sizeButtons = (list, cur, label, dot, set) => list.forEach(v => {
      const i = document.createElement("i");
      dot(i, v);
      box.append(button("tb sz", `${label} ${v}`, i, v === cur, () => { set(v); syncToolbar(); }));
    });
    const textItem = one && one.d.kind === "text" ? one : null;
    if (tool === "pen") sizeButtons(PEN_SIZES, penSize, "Pen size", (i, v) => { i.style.width = i.style.height = Math.min(22, v + 2) + "px"; }, v => { penSize = v; });
    else if (tool === "hl") sizeButtons(HL_SIZES, hlSize, "Highlighter size", (i, v) => { i.className = "bar"; i.style.height = Math.round(v / 2.2) + "px"; }, v => { hlSize = v; });
    else if (tool === "shape") {
      for (const [k, [name, icon]] of Object.entries(SHAPE_ICONS)) box.append(button("tb", name, icon, k === shapeKind, () => { shapeKind = k; syncToolbar(); }));
      if (FILLABLE.includes(shapeKind)) {
        box.append(button("tb", shapeFill ? "Filled (click for outline only)" : "Outline only (click to fill)",
          `<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2" ${shapeFill ? 'fill="currentColor" fill-opacity=".35"' : ""}/></svg>`,
          shapeFill, () => { shapeFill = !shapeFill; syncToolbar(); }));
      }
      sizeButtons(SHAPE_SIZES, shapeSize, "Line thickness", (i, v) => { i.className = "bar"; i.style.height = v + 1 + "px"; }, v => { shapeSize = v; });
    } else if (tool === "text" || textItem) {
      const cur = textItem ? textItem.d.s : textSize;
      sizeButtons(TEXT_SIZES.concat(textItem && textItem.d.bg && !TEXT_SIZES.includes(cur) ? [cur] : []).sort((a, b) => a - b), cur, "Text size",
        (i, v) => { i.className = "t"; i.textContent = "A"; i.style.fontSize = Math.round(11 + (v - 18) / 3) + "px"; },
        v => {
          if (!textItem) { textSize = v; return; }
          if (textItem.d.s === v) return;
          if (!textItem.draft) record({ t: "edit", id: textItem.d.id, from: { s: textItem.d.s }, to: { s: v } });
          editItem(textItem.d.id, { s: v });
        });
    }
    box.hidden = !box.children.length;
    $("styleBar").hidden = sw.hidden && box.hidden;
  }
  function pickColour(c) {
    const mode = paletteMode();
    if (mode === "frame") frameColour = c; else if (mode === "note") noteColour = c; else if (mode === "hl") hlColour = c; else ink = c;
    // Change your selected things too (pictures have no colour).
    const changes = [];
    for (const it of ownSel()) {
      if (it.d.kind === "image" || (mode === "frame") !== (it.d.kind === "frame")) continue;
      const key = it.d.bg ? "bg" : "c";
      if ((mode === "note") !== !!it.d.bg || it.d[key] === c) continue;
      if ((mode === "hl") !== !!it.d.hl && it.d.kind === "pen") continue;
      if (!it.draft) changes.push({ t: "edit", id: it.d.id, from: { [key]: it.d[key] }, to: { [key]: c } });
      editItem(it.d.id, { [key]: c });
    }
    if (changes.length) record(changes.length === 1 ? changes[0] : { t: "many", list: changes });
    syncToolbar();
    if (editing) items.get(editing)?.el.focus({ preventScroll: true });
  }
  document.querySelectorAll("#tools .tb").forEach(b => b.addEventListener("click", () => setTool(b.dataset.tool)));
  $("dupBtn").addEventListener("click", duplicateSelected);
  $("delBtn").addEventListener("click", deleteSelected);
  $("lockBtn").addEventListener("click", lockSelected);
  $("frontBtn").addEventListener("click", () => orderSelected("front"));
  $("backBtn").addEventListener("click", () => orderSelected("back"));
  // Colour and size buttons shouldn't take focus away from a text box being typed in.
  $("styleBar").addEventListener("pointerdown", e => {
    if (editing && e.target.closest(".sw, .sz")) e.preventDefault();
  });

  document.addEventListener("keydown", e => {
    if (!state || $("gameView").hidden || editing) return;
    if (typing(e)) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
      else if (k === "d") { e.preventDefault(); duplicateSelected(); }
      else if (k === "a") { e.preventDefault(); setTool("select"); setSel([...items.values()].filter(it => canChange(it) && !it.draft && it.el.style.display !== "none").map(it => it.d.id)); }
      else if (k === "l") { e.preventDefault(); lockSelected(); }
      else if (k === "]" ) { e.preventDefault(); orderSelected("front"); }
      else if (k === "[") { e.preventDefault(); orderSelected("back"); }
      else if (k === "=" || k === "+") { e.preventDefault(); userCam(); zoomAt(cam.z * 1.25); }
      else if (k === "-") { e.preventDefault(); userCam(); zoomAt(cam.z / 1.25); }
      else if (k === "0") { e.preventDefault(); userCam(); fitAll(); }
      return;
    }
    if (e.altKey) return;
    if (e.key === " ") { spaceDown = true; viewport.classList.add("can-pan"); e.preventDefault(); return; }
    if (presenting !== null && ["ArrowRight", "ArrowDown", "PageDown"].includes(e.key)) { e.preventDefault(); presentStep(presenting + 1); return; }
    if (presenting !== null && ["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); presentStep(presenting - 1); return; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && sel.size) {
      const step = e.shiftKey ? 10 : 1;
      if (nudge(arrows[e.key][0] * step, arrows[e.key][1] * step)) e.preventDefault();
      return;
    }
    const keys = { v: "select", t: "text", n: "note", p: "pen", h: "hl", s: "shape", f: "frame", e: "eraser", l: "laser" };
    if (keys[k]) { setTool(keys[k]); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel.size) {
      e.preventDefault();
      deleteSelected();
    } else if (e.key === "Escape") { if (presenting !== null && !sel.size) stopPresenting(); setSel([]); }
    else if (e.key === "Home") { userCam(); recentre(); }
    else if (e.key === "Enter" && sel.size === 1) {
      const [it] = selItems();
      if (canChange(it) && it.d.kind === "text") { e.preventDefault(); startEdit(it.d.id); }
      else if (canChange(it) && it.d.kind === "frame") { e.preventDefault(); editFrameTitle(it.d.id); }
    }
  });
  document.addEventListener("keyup", e => {
    if (e.key === " ") { spaceDown = false; viewport.classList.remove("can-pan"); }
  });

  // ---- Floating panel, full screen -----------------------------------------------------------
  function setPanel(open) {
    document.body.classList.toggle("bd-open", open);
    $("panelBtn").setAttribute("aria-expanded", String(open));
    $("panelBtn").title = open ? "Close the board panel" : "Players and board options";
    if (!open && $("panel").contains(document.activeElement)) viewport.focus({ preventScroll: true });
  }
  $("panelBtn").addEventListener("click", () => setPanel(!document.body.classList.contains("bd-open")));
  $("panelShade").addEventListener("click", () => setPanel(false));
  $("panelClose").addEventListener("click", () => setPanel(false));
  document.addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("bd-open")) setPanel(false); });
  $("shareBtn").addEventListener("click", () => {
    if (state && state.board) copyText(boardLink(state.board.slug), note);
  });
  $("fullBtn").addEventListener("click", () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => note("Your browser didn't allow full screen."));
  });
  document.addEventListener("fullscreenchange", () => {
    $("fullBtn").classList.toggle("on", !!document.fullscreenElement);
    $("fullBtn").title = document.fullscreenElement ? "Leave full screen" : "Full screen";
  });
  if (!document.documentElement.requestFullscreen) $("fullBtn").hidden = true;    // e.g. iPhone Safari

  const EYE_OPEN = '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_SHUT = '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  function renderPanel() {
    if (!state) return;
    if (state.board) {
      $("roomCode").textContent = state.board.name;
      $("boardTitle").textContent = state.board.name;
      $("boardLink").value = boardLink(state.board.slug);
      document.title = state.board.name + " · ACE Board";
    }
    $("deleteBoard").hidden = !state.isOwner;
    const mine = state.players.find(p => p.id === me);
    $("myName").textContent = mine ? mine.name : AceLive.name();
    const counts = {};
    for (const it of items.values()) if (!it.draft) counts[it.d.by] = (counts[it.d.by] || 0) + 1;
    const list = $("players");
    list.innerHTML = "";
    // People in the room, then anyone whose things are on a saved board but who isn't here.
    const people = [...state.players].sort((a, b) => (b.id === me) - (a.id === me) || b.online - a.online)
      .concat(Object.entries(state.authors || {}).map(([id, name]) => ({ id, name, online: false, absent: true })));
    for (const p of people) {
      const li = document.createElement("li");
      li.className = "bd-player" + (p.online ? "" : " away") + (hidden.has(p.id) ? " off" : "");
      li.append(FX.avatar(p.name, colourIndex(p.id), "sm"));
      const name = document.createElement("span");
      name.className = "bd-pname";
      name.textContent = p.name + (p.id === me ? " (you)" : "") + (p.absent ? " · not here" : p.online ? "" : " · away");
      const n = document.createElement("span");
      n.className = "muted small";
      n.textContent = counts[p.id] ? String(counts[p.id]) : "";
      n.title = "Things on the board";
      const off = hidden.has(p.id);
      const eye = button("eye", (off ? "Show " : "Hide ") + (p.id === me ? "your" : p.name + "'s") + " writing", off ? EYE_SHUT : EYE_OPEN, false, () => {
        if (hidden.has(p.id)) hidden.delete(p.id); else hidden.add(p.id);
        setSel([...sel].filter(id => items.get(id)?.d.by !== p.id));
        for (const it of items.values()) if (it.d.by === p.id) draw(it);
        syncCursors();
        renderPanel();
      });
      eye.setAttribute("aria-pressed", String(!off));
      li.append(name, n);
      if (p.online && p.id !== me) {
        const on = following === p.id;
        const fb = button("eye follow" + (on ? " on" : ""), on ? `Stop following ${p.name}` : `Follow ${p.name}'s view`,
          '<svg viewBox="0 0 24 24"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>', on, () => { follow(on ? null : p.id); });
        fb.setAttribute("aria-pressed", String(on));
        li.append(fb);
      }
      li.append(eye);
      list.append(li);
    }
    const here = state.players.filter(p => p.online).length;
    const faces = $("faces");
    faces.innerHTML = "";
    const online = people.filter(p => p.online);
    for (const p of online.slice(0, 5)) {
      const a = FX.avatar(p.name, colourIndex(p.id));
      a.title = p.id === me ? p.name + " (you)" : (following === p.id ? `Following ${p.name}: click to stop` : `${p.name}: click to follow their view`)
        + (state.presenter === p.id ? " · presenting" : "");
      a.dataset.pid = p.id;
      a.classList.toggle("following", following === p.id);
      a.classList.toggle("presenting", state.presenter === p.id);
      faces.append(a);
    }
    if (online.length > 5) {
      const more = document.createElement("span");
      more.className = "avatar more";
      more.textContent = "+" + (online.length - 5);
      faces.append(more);
    }
    $("playerCount").textContent = `${here} here` + (hidden.size ? ` · ${hidden.size} hidden` : "");
    $("showAll").hidden = !hidden.size;
    $("clearAll").hidden = !state.isHost;
    const open = state.open !== false;
    $("openRow").hidden = !state.isOwner;
    $("openToggle").checked = open;
    $("openNote").textContent = open ? "Everyone can move, change and delete anything (locked things stay put)."
      : "People can only change their own things." + (state.isOwner ? "" : " The board's maker can change this.");
    syncCursors();
    const pics = [...items.values()].filter(i => i.d.kind === "image").length;
    const frames = [...items.values()].filter(i => i.d.kind === "frame").length;
    $("boardInfo").textContent = `${items.size} thing${items.size === 1 ? "" : "s"} on the board, ${pics} picture${pics === 1 ? "" : "s"}, ${frames} frame${frames === 1 ? "" : "s"}.`
      + (state.isHost && !open ? " As leader you can also select and delete anyone's things." : "");
  }

  function initPanel() {
    $("showAll").addEventListener("click", () => {
      hidden.clear();
      for (const it of items.values()) draw(it);
      syncCursors();
      renderPanel();
    });
    $("openToggle").addEventListener("change", () => action("set_open", { on: $("openToggle").checked }));
    $("clearMine").addEventListener("click", () => {
      if (!confirmTwice("clearMine", "Press again to delete all your things")) return;
      const list = [];
      for (const it of [...items.values()]) {
        if (it.d.by !== me || it.draft || it.d.lk) continue;
        list.push({ t: "del", d: snapshot(it) });
        gone.set(it.d.id, Date.now());
        removeItem(it.d.id);
      }
      if (list.length) record({ t: "many", list });
      action("clear_mine");
      renderPanel();
    });
    $("clearAll").addEventListener("click", () => {
      if (confirmTwice("clearAll", "Press again: clears it for everyone, for good")) action("clear_all");
    });
    $("renameForm").addEventListener("submit", e => {
      e.preventDefault();
      const n = $("renameInput").value.trim();
      if (!n) return;
      AceLive.setName(n);
      action("rename", { name: n });
      $("renameForm").hidden = true;
    });
    $("renameBtn").addEventListener("click", () => {
      $("renameForm").hidden = !$("renameForm").hidden;
      $("renameInput").value = AceLive.name();
      if (!$("renameForm").hidden) $("renameInput").focus();
    });
    $("copyInvite").addEventListener("click", () => {
      $("boardLink").select();
      copyText($("boardLink").value, msg => { $("inviteNote").textContent = msg; });
    });
    $("boardLink").addEventListener("focus", () => $("boardLink").select());
    $("deleteBoard").addEventListener("click", () => {
      if (confirmTwice("deleteBoard", "Press again to delete the board for good")) action("delete_board");
    });
  }
  // A second press within 4 seconds confirms. (No browser pop-ups: they're blocked inside Discord.)
  const armed = {};
  function confirmTwice(id, msg) {
    const b = $(id);
    if (armed[id]) { clearTimeout(armed[id].t); b.textContent = armed[id].text; b.classList.remove("armed"); delete armed[id]; return true; }
    armed[id] = { text: b.textContent, t: setTimeout(() => { b.textContent = armed[id].text; b.classList.remove("armed"); delete armed[id]; }, 4000) };
    b.textContent = msg;
    b.classList.add("armed");
    return false;
  }

  // ---- Laser pointer (Dec 29) ------------------------------------------------------------------
  // Each person's laser is a glowing line through their last few points; points older than LASER_MS fade
  // out and drop off, so the trail follows the pointer like a real laser on a screen. Pieces of the trail
  // come in as "laser" live messages (passed on by the server, never kept). One svg holds every trail.
  const LASER_MS = 900;
  const laserLayer = svgEl("svg", "bd-laser");
  laserLayer.setAttribute("width", "1"); laserLayer.setAttribute("height", "1");
  world.append(laserLayer);
  const lasers = new Map();            // player id -> { pts: [[x, y, time]], glow, core }
  let laserFrame = 0;
  function laserPoint(pid, x, y) {
    let L = lasers.get(pid);
    if (!L) {
      const glow = svgEl("path", "lz-glow"), core = svgEl("path", "lz-core"), dot = svgEl("circle", "lz-dot");
      laserLayer.append(glow, core, dot);
      L = { pts: [], glow, core, dot };
      lasers.set(pid, L);
    }
    const c = playerColour(pid);
    L.glow.setAttribute("stroke", c);
    L.dot.setAttribute("fill", c);
    L.pts.push([x, y, performance.now()]);
    if (!laserFrame) laserFrame = requestAnimationFrame(drawLasers);
  }
  function drawLasers(now) {
    laserFrame = 0;
    let any = false;
    for (const [pid, L] of lasers) {
      while (L.pts.length && now - L.pts[0][2] > LASER_MS) L.pts.shift();
      if (!L.pts.length) { L.glow.remove(); L.core.remove(); L.dot.remove(); lasers.delete(pid); continue; }
      any = true;
      const d = "M" + L.pts.map(p => p[0] + " " + p[1]).join("L");
      L.glow.setAttribute("d", d);
      L.core.setAttribute("d", d);
      const [x, y, t] = L.pts[L.pts.length - 1];
      L.dot.setAttribute("cx", x); L.dot.setAttribute("cy", y);
      L.dot.setAttribute("r", 7 / cam.z);
      L.dot.style.opacity = Math.max(0, 1 - (now - t) / LASER_MS);
      // Thinner towards the old end would need one path per piece; a fade of the whole trail reads fine.
      const age = (now - L.pts[0][2]) / LASER_MS;
      L.glow.style.opacity = L.core.style.opacity = String(Math.max(0.45, 1 - age * 0.5));
    }
    if (any) laserFrame = requestAnimationFrame(drawLasers);
  }

  // ---- Timer (Dec 29) ---------------------------------------------------------------------------
  // A countdown anyone can start (Timer chip, top left). The server keeps when it ends and sends each
  // browser the seconds left, so every screen counts down from its own clock. At zero everyone hears a
  // chime and sees "Time's up" for a few seconds.
  const TIMER_PRESETS = [1, 3, 5, 10, 15, 25];
  let timerEnd = 0, timerKey = "", timerTick = 0, timerUpUntil = 0;
  function syncTimer(t) {
    const key = t ? t.by + ":" + t.secs : "";
    if (!t) {
      if (timerEnd && Date.now() < timerEnd - 1000) note("The timer was stopped.");
      timerEnd = 0;
    } else {
      const end = Date.now() + t.left * 1000;
      if (key !== timerKey || Math.abs(end - timerEnd) > 1500) timerEnd = end;   // ignore small network wobble
      if (key !== timerKey && t.by !== me && t.left > 1) note(`${playerName(t.by)} started a ${fmtTime(t.secs)} timer.`);
    }
    timerKey = key;
    paintTimer();
    clearInterval(timerTick);
    if (timerEnd) timerTick = setInterval(paintTimer, 250);
  }
  const fmtTime = secs => {
    secs = Math.max(0, Math.ceil(secs));
    const h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = secs % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  };
  function paintTimer() {
    const b = $("timerBtn"), now = Date.now();
    if (timerEnd && now >= timerEnd) {                        // just ran out
      timerEnd = 0;
      clearInterval(timerTick);
      timerUpUntil = now + 6000;
      FX.sound("chime");
      note("Time's up!");
      setTimeout(paintTimer, 6100);
    }
    const up = now < timerUpUntil;
    const left = timerEnd ? (timerEnd - now) / 1000 : 0;
    $("timerText").textContent = up ? "Time's up" : timerEnd ? fmtTime(left) : "Timer";
    b.classList.toggle("running", !!timerEnd);
    b.classList.toggle("ending", !!timerEnd && left <= 10);
    b.classList.toggle("up", up);
    $("timerRunning").hidden = !timerEnd;
  }
  function startTimer(mins) {
    setTimerPop(false);
    action("timer", { secs: Math.round(mins * 60) });
  }
  function setTimerPop(open) {
    $("timerPop").hidden = !open;
    $("timerBtn").setAttribute("aria-expanded", String(open));
    if (open) { setFramesPop(false); setVotePop(false); }
  }
  for (const m of TIMER_PRESETS) $("timerPresets").append(button("btn small-btn", `Start a ${m} minute timer`, m + " min", false, () => startTimer(m)));
  $("timerForm").addEventListener("submit", e => {
    e.preventDefault();
    const m = Math.round(+$("timerMins").value);
    if (!(m >= 1 && m <= 120)) return note("Pick 1 to 120 minutes.");
    startTimer(m);
  });
  $("timerAdd").addEventListener("click", () => action("timer", { add: true }));
  $("timerStop").addEventListener("click", () => { setTimerPop(false); action("timer", { secs: 0 }); });
  $("timerBtn").addEventListener("click", () => setTimerPop($("timerPop").hidden));

  // ---- Dot voting (Dec 29) ----------------------------------------------------------------------
  // Someone starts a vote (Vote chip) with 1, 3, 5 or 10 dots each. While it's open every sticky note and
  // picture has a round + button on its corner: press it to put one of your dots there, the − takes one back.
  // You only see your own dots while voting (so nobody just follows the crowd; this is done in the page, the
  // dots themselves are on each item as "v"), and when the vote ends everyone sees the totals and a list of
  // the winners to jump to. Badges are their own elements in the world (a text box's element holds only its
  // text), kept on the item's top-right corner by draw().
  const badges = new Map();              // item id -> badge element
  let voteSeen = null, unvotedSeen = null;
  const votable = it => !!it && !it.draft && (it.d.kind === "image" || (it.d.kind === "text" && !!it.d.bg));
  const myDots = () => [...items.values()].reduce((n, it) => n + (it.d.v || []).filter(p => p === me).length, 0);
  function syncBadge(it) {
    const id = it.d.id, v = it.d.v || [], open = !!(state && state.vote);
    const show = votable(it) && it.el.style.display !== "none" && (open || v.length);
    let b = badges.get(id);
    if (!show) { if (b) { b.remove(); badges.delete(id); } return; }
    if (!b) {
      b = document.createElement("div");
      b.className = "bd-vote";
      b.innerHTML = '<button type="button" class="vt-minus" aria-label="Take back one of your dots">−</button><b></b><button type="button" class="vt-plus" aria-label="Put a dot here">+</button>';
      b.querySelector(".vt-plus").addEventListener("click", () => castVote(id, true));
      b.querySelector(".vt-minus").addEventListener("click", () => castVote(id, false));
      b.addEventListener("pointerdown", e => e.stopPropagation());     // pressing it mustn't start a drag
      b.addEventListener("dblclick", e => e.stopPropagation());
      world.insertBefore(b, handle);
      badges.set(id, b);
    }
    const box = itemBox(it);
    b.style.left = box.x + box.w + "px";
    b.style.top = box.y + "px";
    const mine = v.filter(p => p === me).length;
    b.classList.toggle("open", open);
    b.classList.toggle("mine", mine > 0);
    b.querySelector("b").textContent = open ? (mine ? "●".repeat(Math.min(mine, 5)) + (mine > 5 ? "+" : "") : "") : String(v.length);
    b.title = open ? (mine ? `Your dots here: ${mine}` : "Put one of your dots here") : `${v.length} dot${v.length === 1 ? "" : "s"}`;
    b.querySelector(".vt-minus").hidden = !open || !mine;
    b.querySelector(".vt-plus").hidden = !open;
  }
  function castVote(id, on) {
    const it = items.get(id);
    if (!it || !state || !state.vote) return;
    const v = it.d.v || (it.d.v = []);
    if (on) {
      if (myDots() >= state.vote.dots) return note(`You've used all ${state.vote.dots} of your dots. Take one back with − to move it.`);
      v.push(me);
      FX.sound("chip");
    } else {
      const i = v.indexOf(me);
      if (i < 0) return;
      v.splice(i, 1);
    }
    if (!v.length) delete it.d.v;
    live({ k: "vote", id, on: !!on });
    syncBadge(it);
    paintVote();
  }
  function syncVoteState(s) {
    const was = voteSeen;
    voteSeen = s.vote || null;
    const key = v => v ? v.by + ":" + v.started : "";
    if (key(was) !== key(voteSeen)) {
      if (voteSeen && voteSeen.fresh) for (const it of items.values()) delete it.d.v;      // a fresh vote: old dots off
      if (voteSeen && voteSeen.by !== me) note(`${playerName(voteSeen.by)} started a vote: you have ${voteSeen.dots} dot${voteSeen.dots === 1 ? "" : "s"}.`);
      if (!voteSeen && was) { setVotePop(true); FX.sound("ding"); }                         // the vote ended: show the winners
      for (const it of items.values()) syncBadge(it);
    }
    if (s.unvoted && s.unvoted !== unvotedSeen) {                                           // someone took the dots off
      if (unvotedSeen !== null) for (const it of items.values()) { delete it.d.v; syncBadge(it); }
      unvotedSeen = s.unvoted;
    } else if (unvotedSeen === null) unvotedSeen = s.unvoted || 0;
    paintVote();
  }
  function paintVote() {
    const v = state && state.vote;
    $("voteBar").hidden = !v;
    $("voteBtn").classList.toggle("on", !!v);
    if (v) {
      const left = Math.max(0, v.dots - myDots());
      $("voteLeft").innerHTML = "";
      for (let i = 0; i < v.dots; i++) { const d = document.createElement("i"); d.className = i < left ? "left" : ""; $("voteLeft").append(d); }
      $("voteLeft").title = `${left} of ${v.dots} dots left`;
      $("voteWho").textContent = left ? `${left} dot${left === 1 ? "" : "s"} left: press + on the notes you like` : "All your dots are down";
      $("voteEnd").hidden = !(v.by === me || state.isHost);
    }
    if (!$("votePop").hidden) renderVotePop();
  }
  function renderVotePop() {
    const v = state && state.vote;
    // While a vote is open the pop just says so (the bar has the controls); afterwards it lists the winners.
    const ranked = [...items.values()].filter(it => votable(it) && (it.d.v || []).length && it.el.style.display !== "none")
      .sort((a, b) => b.d.v.length - a.d.v.length);
    const after = !v && ranked.length > 0;
    $("voteSetup").hidden = after || !!v;
    $("voteAfter").hidden = !after && !v;
    const ol = $("voteList");
    ol.innerHTML = "";
    if (v) { $("voteNone").hidden = false; $("voteNone").textContent = "A vote is on. The totals show when it ends."; }
    else $("voteNone").hidden = true;
    if (!v) for (const it of ranked.slice(0, 10)) {
      const li = document.createElement("li");
      const what = it.d.kind === "image" ? "Picture" : (it.d.text || "").split("\n")[0].slice(0, 60) || "Note";
      const go = button("fr-go", "Go to it", "", false, () => {
        setVotePop(false);
        userCam();
        const b = itemBox(it);
        showRect({ x: b.x - 120, y: b.y - 120, w: b.w + 240, h: b.h + 240 });
        setTool("select");
        if (canChange(it)) setSel([it.d.id]);
      });
      const n = document.createElement("i");
      n.textContent = it.d.v.length;
      n.style.setProperty("--fc", it.d.bg ? "#5b5648" : "#6f5ce0");
      const t = document.createElement("span");
      t.textContent = what;
      go.append(n, t);
      li.append(go);
      ol.append(li);
    }
    $("voteClear").hidden = !!v;
    $("voteAgain").hidden = !!v;
  }
  function setVotePop(open) {
    $("votePop").hidden = !open;
    $("voteBtn").setAttribute("aria-expanded", String(open));
    if (open) { setFramesPop(false); setTimerPop(false); renderVotePop(); }
  }
  let voteDots = 3;
  for (const n of [1, 3, 5, 10]) {
    const b = button("btn small-btn" + (n === voteDots ? " on" : ""), `${n} dot${n === 1 ? "" : "s"} each`, String(n), false, () => {
      voteDots = n;
      $("voteDots").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    });
    $("voteDots").append(b);
  }
  $("voteStart").addEventListener("click", () => {
    const n = [...items.values()].filter(votable).length;
    if (!n) return note("Add some sticky notes (or pictures) to vote on first.");
    setVotePop(false);
    action("vote_start", { dots: voteDots, fresh: $("voteFresh").checked });
  });
  $("voteAgain").addEventListener("click", () => { $("voteSetup").hidden = false; $("voteAfter").hidden = true; });
  $("voteClear").addEventListener("click", () => {
    if (!confirmTwice("voteClear", "Press again to take every dot off")) return;
    for (const it of items.values()) { delete it.d.v; syncBadge(it); }
    action("vote_clear");
    renderVotePop();
  });
  $("voteEnd").addEventListener("click", () => action("vote_end"));
  $("voteBtn").addEventListener("click", () => setVotePop($("votePop").hidden));
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest("#timerPop, #timerBtn")) setTimerPop(false);
    if (!e.target.closest("#votePop, #voteBtn")) setVotePop(false);
  });

  // ---- Bring a cleared board back (Dec 29) --------------------------------------------------------
  // "Clear board" used to be for good. Now the server keeps what was there for 10 minutes and the leader
  // gets a button (in the Board panel, and in the note straight after) to put it all back.
  $("unclearBtn").addEventListener("click", () => action("unclear"));

  setTool("select");
  syncUndo();
  initPanel();
  initStart();
})();
