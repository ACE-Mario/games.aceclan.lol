// Online rooms for the seated games (poker, trivia, canasta, snakes & ladders).
// Builds the start screen, the lobby bar and the side panel (room, players, leader, admin, log,
// rules), talks to the live server, and hands every state update to the game's own render().
//
//   AceRoom.start({
//     game: "snakes", title: "Snakes & Ladders", blurb: "...",
//     options: [{ key, label, choices: [[value, label], ...], multi }],   // start screen; the server checks them
//                                          // multi: true shows tick boxes and sends "a,b" (first ticked by default)
//     rules: "<ol>...</ol>",                // trusted HTML written in the game's own file
//     canSkip: true,                        // show the leader's Skip turn button
//     seatTag: (seat, s) => "120 pts",      // optional extra text after each player's name
//     myTurn: s => bool,                    // optional: is it my move? (default: s.turn === s.mySeat)
//     iWon: s => bool,                      // optional: did I win? (default: s.winner === s.mySeat)
//     render: (s, api) => { ... },          // draw the game; api.send(type, extra) makes a move
//   });
//
// ?room=CODE&watch=1 opens the room as a spectator (the Watch buttons on the home page, in the Hangout and in
// Discord): you see the game like someone without a seat (never anyone's hidden cards), can't make moves, and a
// "Play" button joins the room properly. The server sends s.spectating while you're watching.
//
// The page needs <main id="startView">, and <main id="gameView"> with a .board-col section
// (the game's board goes in it) and an <aside id="panel">. It also needs shared/fx.js, which
// plays a ding when your turn comes round and shows the banner (and confetti) at the end.
window.AceRoom = (() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const cleanRoom = v => String(v || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  const FX = window.AceFX;            // shared/fx.js (live.js stands in with no-ops if it's missing)
  let live = null;                    // the newest room update (AceRoom.__state(), for tests)
  const ROOM_SRC = (document.currentScript && document.currentScript.src) || location.href;

  // ---- Spoken "How to play" ----------------------------------------------------------------------
  // The ACE host records each game's rules in the Voice Booth (voicebooth/), as <game>/voice/howto.json lines with
  // an .ogg each. Once the first one exists, the How to play box gets a Listen button that plays them in order
  // and shows the line being read. No recording = no button, so games without one look as before.
  let voiceLoad = null;
  function voice() {
    if (window.AceVoice) return Promise.resolve(window.AceVoice);
    if (!voiceLoad) voiceLoad = new Promise(resolve => {
      const s = document.createElement("script");
      s.src = new URL("voicelines.js?v=20261227demo", ROOM_SRC).href;
      s.onload = () => resolve(window.AceVoice || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
    return voiceLoad;
  }
  // One shared "what's being read" state, so a Listen button that gets rebuilt (lobbies redraw their HTML on every
  // update) picks up where the reading is: still "■ Stop", still showing the line. Every mounted button is in `howto.ui`.
  const howto = { on: false, game: null, text: "", ui: [] };
  function paintHowto() {
    howto.ui = howto.ui.filter(u => u.b.isConnected);           // forget buttons whose HTML was replaced
    for (const u of howto.ui) {
      const mine = howto.on && howto.game === u.game;
      u.b.textContent = mine ? "■ Stop" : "▶ Listen";
      u.now.hidden = !mine || !howto.text;
      u.now.textContent = mine ? howto.text : "";
    }
  }

  // Adds the Listen button to a How to play box. `box` is either the shared <details class="rules"> (button goes in
  // its <summary>) or any element a game draws itself, like Kangaroo Court's lobby steps (button goes at the top).
  // Safe to call again and again: a box that already has one is left alone. Games call it as AceRoom.listen(game, el).
  const hasListen = box => !!box.querySelector(".listen") ||
    !!(box.previousElementSibling && box.previousElementSibling.classList.contains("listen-bar") &&
       box.previousElementSibling.querySelector(".listen"));
  // Where the How to play buttons (Listen, and Watch video) go: the <h2> of a <details class="rules"> box's
  // <summary>, or a "listen-bar" row at the top of a game's own steps (just above a bare <ol>/<ul>). The bar is made
  // the first time and found again after, so both buttons share it.
  function howtoSpot(box) {
    const summary = box.tagName === "DETAILS" && box.querySelector("summary");
    if (summary) return summary.querySelector("h2") || summary;
    const bare = /^[OU]L$/.test(box.tagName);
    const near = bare ? box.previousElementSibling : box.firstElementChild;
    if (near && near.classList.contains("listen-bar")) return near;
    const bar = el("div", "listen-bar");
    if (bare) box.before(bar);
    else box.prepend(bar);
    return bar;
  }
  function listen(game, box) {
    if (!box || !game) return;
    watchButton(game, box);
    voice().then(async V => {
      if (!V) return;
      const list = await V.lines(game, "howto");
      if (!list.length || !(await V.has(game, list[0].id)) || !box.isConnected || hasListen(box)) return;
      const b = el("button", "btn sm listen", "▶ Listen");
      b.type = "button";
      b.title = "Hear the rules read out";
      const now = el("p", "listen-now");
      now.hidden = true;
      b.addEventListener("click", e => {
        e.preventDefault();                       // in a <summary> the click would fold the box
        e.stopPropagation();
        if (howto.on && howto.game === game) { stopHowto(); return; }
        if (box.tagName === "DETAILS") box.open = true;
        playHowto(game);
      });
      const spot = howtoSpot(box);
      spot.appendChild(b);
      if (spot.classList.contains("listen-bar")) spot.appendChild(now);   // the line being read sits beside it
      else box.querySelector("summary").after(now);                        // ...or under the box's title
      howto.ui.push({ b, now, game });
      paintHowto();
    });
  }
  const listenButton = (cfg, box) => listen(cfg.game, box);

  // ---- "Watch video" -------------------------------------------------------------------------------------------
  // The narrated How to play video, when the games server has one for this game (shared/howto-video.js, streamed from
  // the host's PC by server/howto_videos.py). Loaded on first use like voicelines.js; no video = no button.
  let videoLoad = null;
  function howtoVideo() {
    if (window.AceHowtoVideo) return Promise.resolve(window.AceHowtoVideo);
    if (!videoLoad) videoLoad = new Promise(resolve => {
      const s = document.createElement("script");
      s.src = new URL("howto-video.js?v=20261228", ROOM_SRC).href;
      s.onload = () => resolve(window.AceHowtoVideo || null);
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
    return videoLoad;
  }
  function watchButton(game, box) {
    howtoVideo().then(async HV => {
      if (!HV || !box.isConnected || !(await HV.videos())[game] || !box.isConnected) return;
      HV.button(game, howtoSpot(box));
    });
  }

  // Reads a game's How to play out loud from line `from` (0 = the start), through the same shared state as the Listen
  // buttons, so they show "■ Stop" and the line. Kangaroo Court's animated demo uses this for Play and its chapter
  // buttons. Resolves to how many lines were played (0 = nothing recorded, or voice lines are off).
  async function playHowto(game, from = 0) {
    const V = await voice();
    if (!V || !V.enabled) return 0;
    const list = (await V.lines(game, "howto")).slice(Math.max(0, from));
    if (!list.length) return 0;
    V.stop();
    Object.assign(howto, { on: true, game, text: "" });
    paintHowto();
    return V.sequence(game, list, {
      onLine: ln => { howto.text = ln.text; paintHowto(); },
      onEnd: () => { howto.on = false; howto.text = ""; paintHowto(); },
    });
  }
  function stopHowto() {
    if (window.AceVoice) AceVoice.stop();
    howto.on = false; howto.text = "";
    paintHowto();
  }

  function start(cfg) {
    FX.soundButton();
    const params = new URLSearchParams(location.search);
    const room = cleanRoom(params.get("room"));
    if (room && params.get("watch") === "1" && window.io) play(cfg, { room, watch: true });
    else if (room && AceLive.name() && window.io) play(cfg, { room });
    else {
      showStart(cfg, room);
      if (!room) rejoin(cfg);
    }
  }

  // Closed the page (or Discord reloaded) in the middle of a game? Go straight back to your seat.
  function rejoin(cfg) {
    if (!AceLive.mine || !AceLive.name()) return;
    AceLive.mine(cfg.game).then(list => {
      const back = list[0];
      if (!back || playing || !$("startView") || $("startView").hidden) return;
      history.replaceState(null, "", "?room=" + back.room);
      play(cfg, { room: back.room, back: true });
    });
  }

  // ---- Start screen -----------------------------------------------------------------------
  // One option on the start screen or in the leader box: a drop-down, or tick boxes when multi.
  function optField(key, label, choices, multi) {
    if (!multi) {
      return `<label class="field">${esc(label)}
          <select data-opt="${esc(key)}">${choices.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select>
        </label>`;
    }
    return `<fieldset class="field multi" data-opt="${esc(key)}" data-multi="1"><legend>${esc(label)}</legend>
        ${choices.map(([v, l], i) => `<label class="tick"><input type="checkbox" value="${esc(v)}"${i ? "" : " checked"}> ${esc(l)}</label>`).join("")}
      </fieldset>`;
  }
  function optValue(el) {
    if (!el.dataset.multi) return el.value;
    return [...el.querySelectorAll("input:checked")].map(b => b.value).join(",");
  }
  function setOptValue(el, value) {
    if (!el.dataset.multi) { el.value = value; return; }
    const on = String(value || "").split(",");
    el.querySelectorAll("input").forEach(b => { b.checked = on.includes(b.value); });
  }

  // The title screen borrows the game's art and colours from its card on the home page (one source of art).
  function startArt() {
    const hero = document.querySelector(".start-hero"), slot = hero && hero.querySelector(".start-art");
    const css = document.querySelector('link[href*="shared/site.css"]');
    if (!slot || !css || !window.fetch || !window.DOMParser) return;
    const root = new URL(css.getAttribute("href").replace(/shared\/site\.css.*$/, ""), location.href);
    const here = location.pathname.replace(/index\.html$/, "");
    fetch(new URL("index.html", root)).then(r => (r.ok ? r.text() : "")).then(html => {
      if (!html) return;
      const doc = new DOMParser().parseFromString(html, "text/html");
      const card = [...doc.querySelectorAll("a.game")].find(a => new URL(a.getAttribute("href"), root).pathname === here);
      const art = card && card.querySelector(".art svg, .art img");
      if (!card || !art) return;
      ["--g1", "--g2", "--glow"].forEach(k => {
        const v = card.style.getPropertyValue(k);
        if (v) hero.parentNode.style.setProperty(k, v.trim());   // on #startView, so a game's own .start-hero values win
      });
      if (art.tagName === "IMG") art.setAttribute("src", new URL(art.getAttribute("src"), root).href);
      slot.appendChild(document.importNode(art, true));
    }).catch(() => {});
  }

  let startBuilt = false;
  function showStart(cfg, room, error) {
    $("gameView").hidden = true;
    $("startView").hidden = false;
    if (window.AceStage) AceStage.unmount();
    history.replaceState(null, "", room ? "?room=" + room : location.pathname);
    if (!startBuilt) {
      startBuilt = true;
      const opts = (cfg.options || []).map(o => optField(o.key, o.label, o.choices, o.multi)).join("");
      $("startView").innerHTML = `
        <section class="start-hero">
          <div class="start-text">
            <span class="ace-eyebrow">ACE Games</span>
            <h1>${esc(cfg.title)}</h1>
            <p>${esc(cfg.blurb)}</p>
            ${cfg.players ? `<div class="start-chips"><span class="ace-chip">${esc(String(cfg.players).replace(/[;.].*$/, ""))}</span></div>` : ""}
          </div>
          <div class="start-art" aria-hidden="true"></div>
        </section>
        <div class="start-grid">
          <form id="onlineForm" class="box mode" autocomplete="off">
            <h2>Play online</h2>
            <p class="muted small">Everyone joins from their own phone or PC. ${esc(cfg.players || "")}</p>
            <p id="serverStatus" class="server-status">Checking the game server…</p>
            <label class="field" for="playerName">Your name
              <input id="playerName" maxlength="20" placeholder="Name the others will see">
            </label>
            ${opts ? `<div class="opt-grid">${opts}</div>` : ""}
            <button id="createBtn" class="btn primary" type="submit">Create room</button>
            <div class="divider"><span>or join a room</span></div>
            <div class="row">
              <label class="sr" for="roomInput">Room code</label>
              <input id="roomInput" maxlength="4" placeholder="Room code, e.g. KQTZ" autocapitalize="characters">
              <button id="joinBtn" class="btn" type="button">Join</button>
            </div>
            <p id="startError" class="error" hidden></p>
          </form>
          <details class="box rules" open>
            <summary><h2>How to play</h2></summary>
            ${cfg.rules || ""}
          </details>
        </div>`;
      startArt();
      listenButton(cfg, $("startView").querySelector(".rules"));
      const status = $("serverStatus");
      AceLive.watchOnline(status, up => {
        status.className = "server-status " + (up ? "up" : "down");
        status.textContent = up ? "Game server is online."
          : "Game server is offline right now. Online rooms work while it's running on the ACE host's PC.";
        $("createBtn").disabled = !up;
        $("joinBtn").disabled = !up;
      });
      const needName = () => {
        const n = $("playerName").value.trim();
        if (!n) {
          startError("Type your name first, so everyone knows who you are.");
          $("playerName").focus();
          return null;
        }
        AceLive.setName(n);
        return n;
      };
      $("onlineForm").addEventListener("submit", e => {
        e.preventDefault();
        if (!needName()) return;
        const options = {};
        document.querySelectorAll("#startView [data-opt]").forEach(s => { options[s.dataset.opt] = optValue(s); });
        play(cfg, { create: options });
      });
      $("joinBtn").addEventListener("click", () => {
        const code = cleanRoom($("roomInput").value);
        if (code.length !== 4) return startError("Room codes are 4 letters, like KQTZ.");
        if (!needName()) return;
        history.replaceState(null, "", "?room=" + code);
        play(cfg, { room: code });
      });
      $("roomInput").addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); $("joinBtn").click(); }
      });
    }
    $("roomInput").value = room || "";
    $("playerName").value = AceLive.name();
    startError(error);
    (room && !AceLive.name() ? $("playerName") : $("createBtn")).focus({ preventScroll: !room });
  }

  function startError(msg) {
    $("startError").textContent = msg || "";
    $("startError").hidden = !msg;
  }

  // ---- Online room ------------------------------------------------------------------------
  let playing = false;
  function play(cfg, opts) {
    if (playing) return;
    playing = true;
    $("startView").hidden = true;
    $("gameView").hidden = false;

    let room = opts.room || null;
    let pendingCreate = opts.create || null;
    let watching = !!opts.watch;                     // a spectator (see the top of this file)
    let state = null;
    let errTimer = 0;
    let wasMyTurn = null, wasOver = null;
    const socket = AceLive.connect();

    // Top of the board column: status banner, your hint, connection note, lobby bar.
    const col = document.querySelector("#gameView .board-col");
    const top = el("div", "room-top");
    top.innerHTML = `
      <div id="spectateBar" class="spectate-bar" hidden role="status">
        <span class="eye" aria-hidden="true">👀</span>
        <span class="t"><b>Watching live</b><small>You see what the table sees. Nobody's hidden cards, answers or manuals.</small></span>
        <button id="spectatePlay" class="btn primary" type="button">Play</button>
      </div>
      <div id="status" class="status"><div id="statusMain" class="status-main"></div><div id="statusSub" class="status-sub"></div></div>
      <p id="youText" class="you-text"></p>
      <p id="connNote" class="conn-note" hidden></p>
      <div id="lobbyBar" class="lobby-bar" hidden>
        <p id="lobbyText" class="small"></p>
        <div class="actions">
          <button class="btn stage-seats" type="button" onclick="window.AceStage && AceStage.open()">Players &amp; seats</button>
          <button id="fillBots" class="btn" type="button" hidden title="Bots take the empty seats so you can play a full game">Fill with bots</button>
          <button id="addBot" class="btn" type="button" hidden>Add bot</button>
          <button id="startGame" class="btn primary start-btn" type="button" hidden>Start game</button>
        </div>
      </div>
      <p id="actionError" class="error" role="alert" hidden></p>`;
    col.prepend(top);

    $("panel").innerHTML = `
      <div class="box">
        <h2>Room</h2>
        <div class="code-row"><span class="muted small">Room code</span><b id="roomCode" class="code"></b></div>
        <button id="copyInvite" class="btn primary" type="button">Copy invite link</button>
        <span id="inviteNote" class="muted small invite-note" aria-live="polite"></span>
        <div class="row me-row">
          <span class="small muted">You're playing as <b id="myName"></b></span>
          <button id="renameBtn" class="link-btn" type="button">Change name</button>
        </div>
        <form id="renameForm" class="row" hidden>
          <label class="sr" for="renameInput">New name</label>
          <input id="renameInput" maxlength="20">
          <button class="btn" type="submit">Save</button>
        </form>
      </div>
      <div class="box">
        <h2>Players <small id="seatCount" class="muted"></small></h2>
        <div id="seatList"></div>
        <div id="seatBtns" class="row"></div>
        <p id="lockNote" class="lock-note small" hidden></p>
        <div class="watching">
          <span class="small muted">Watching</span>
          <ul id="watchers" class="players inline"></ul>
        </div>
      </div>
      <div id="hostBox" class="box" hidden>
        <h2>Leader</h2>
        <div id="hostOpts" class="opt-grid"></div>
        <button id="newGame" class="btn" type="button">New game with these settings</button>
        <p class="muted small">New game goes back to the lobby and keeps everyone's seats. Press Start game when you're ready.</p>
      </div>
      <div id="adminBox" class="box admin-box" hidden>
        <h2>Leader tools</h2>
        <div id="adminAlerts" class="admin-alerts"></div>
        <ul id="adminPeople" class="admin-people"></ul>
        <div class="row" id="adminGameBtns">
          <button id="adminSkip" class="btn" type="button" hidden>Skip turn</button>
          <button id="adminEnd" class="btn danger" type="button">End game</button>
        </div>
        <p class="muted small">Seat moves, kicks and leader changes show in the log for everyone. Someone you kick can't come back in for 10 minutes.</p>
      </div>
      <div class="box"><h2>Log</h2><ol id="log" class="log"></ol></div>
      <details class="box rules"><summary><h2>How to play</h2></summary>${cfg.rules || ""}</details>`;
    listenButton(cfg, $("panel").querySelector(".rules"));
    if (window.AceStage) AceStage.mount({ root: $("gameView"), panel: $("panel"), log: $("log") });

    function showError(msg) {
      const e = $("actionError");
      e.textContent = msg;
      e.hidden = false;
      clearTimeout(errTimer);
      errTimer = setTimeout(() => { e.hidden = true; }, 6000);
    }
    function send(type, extra = {}) {
      // Spectators only watch, except for the audience moves the game opens to them (state.watcherMoves, e.g. a Cheer).
      if (state && state.spectating && type !== "rename" && !(state.watcherMoves || []).includes(type)) {
        showError("You're only watching. Press Play to join the room.");
        return Promise.resolve(false);
      }
      return new Promise(resolve => {
        socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => {
          if (err) showError("The server didn't answer. Check your connection and try again.");
          else if (res && res.error) showError(res.error);
          else $("actionError").hidden = true;
          resolve(!err && !(res && res.error));
        });
      });
    }
    function fail(msg) {
      socket.disconnect();
      playing = false;
      top.remove();
      showStart(cfg, room, msg);
    }
    function setConn(msg) {
      $("connNote").textContent = msg || "";
      $("connNote").hidden = !msg;
    }
    function enter() {
      const base = { playerId: AceLive.playerId(), name: AceLive.name() };
      if (pendingCreate) {
        socket.timeout(8000).emit("create", { ...base, game: cfg.game, options: pendingCreate }, (err, res) => {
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
          if (res.game && res.game !== cfg.game) {
            socket.disconnect();
            location.href = (window.AcePaths ? AcePaths.path(res.game) : `../${res.game}/`) + `?room=${res.room}`;     // that code belongs to another game
          }
        });
      }
    }
    let welcome = !!opts.back;
    socket.on("connect", () => { setConn(""); enter(); });
    socket.on("disconnect", () => setConn("Connection lost. Reconnecting…"));
    socket.on("connect_error", () => setConn(state ? "Connection lost. Reconnecting…"
      : "Can't reach the game server. It may be switched off. Retrying…"));
    socket.on("kicked", m => fail((m && m.message) || "The leader removed you from this room."));
    socket.on("state", s => {
      state = live = s;
      render();
      if (welcome) {                                  // came back from the start screen: say so for a moment
        welcome = false;
        setConn("You're back in your game.");
        setTimeout(() => { if ($("connNote").textContent === "You're back in your game.") setConn(""); }, 5000);
      }
    });

    // ---- Spectating: Play joins the room for real (with a name: no name yet goes to the start screen) ----
    $("spectatePlay").addEventListener("click", () => {
      if (!AceLive.name()) { location.href = "?room=" + encodeURIComponent(room); return; }
      watching = false;
      history.replaceState(null, "", "?room=" + room);
      enter();
    });

    // ---- Panel controls ----
    $("startGame").addEventListener("click", () => send("start", { options: hostOptions() }));
    $("addBot").addEventListener("click", () => send("add_bot"));
    $("fillBots").addEventListener("click", () => send("fill_bots"));
    $("newGame").addEventListener("click", () => send("new_game", { options: hostOptions() }));
    $("adminSkip").addEventListener("click", () => send("admin_skip"));
    sure($("adminEnd"), "End it for everyone?", () => send("admin_end"));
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
      const u = new URL(location.href);
      u.search = "?room=" + (room || "");
      u.hash = "";
      try {
        await navigator.clipboard.writeText(u.toString());
        $("inviteNote").textContent = "Invite link copied. Paste it in Discord.";
      } catch {
        $("inviteNote").textContent = u.toString();
      }
    });

    function hostOptions() {
      const out = {};
      document.querySelectorAll("#hostOpts [data-opt]").forEach(s => { out[s.dataset.opt] = optValue(s); });
      return out;
    }

    const api = {
      send, error: showError, esc, el, socket,      // socket: for games with their own live messages (sketch)
      status(main, sub, cls) {
        $("statusMain").textContent = main || "";
        const subEl = $("statusSub");
        if (sub instanceof Node) { subEl.replaceChildren(sub); } else { subEl.textContent = sub || ""; }
        $("status").className = "status " + (cls || "");
      },
      hint(text, cls) {
        $("youText").textContent = text || "";
        $("youText").hidden = !text;
        $("youText").className = "you-text " + (cls || "");
      },
      seatName: i => (state && state.seats[i] ? state.seats[i].name : "Someone"),
      get state() { return state; },
    };

    // ---- Rendering ----
    function render() {
      const s = state;
      const me = s.players.find(p => p.id === s.you) || {};
      const inGame = s.started && !s.over;
      api.me = me;
      api.inGame = inGame;
      api.spectating = !!s.spectating;
      $("spectateBar").hidden = !s.spectating;
      document.body.classList.toggle("ace-spectating", !!s.spectating);
      $("myName").parentElement.firstChild.textContent = s.spectating ? "You're watching as " : "You're playing as ";

      // Lobby bar (before a game, and after one ends)
      const hostName = (s.players.find(p => p.id === s.host) || {}).name || "the leader";
      const seated = s.players.filter(p => p.role === "player");
      $("lobbyBar").hidden = inGame || !!s.spectating;
      $("startGame").hidden = !s.isHost;
      $("addBot").hidden = !(s.isHost && s.botsAllowed && seated.length < s.maxPlayers);
      $("fillBots").hidden = !(s.isHost && s.botsAllowed && s.botFill && seated.length < s.botFill);
      $("startGame").textContent = s.over ? "Play again" : "Start game";
      if (!inGame) {
        const need = s.minPlayers - seated.length;
        let text = need > 0 ? `Waiting for ${need} more player${need === 1 ? "" : "s"} to take a seat (${s.minPlayers}–${s.maxPlayers} players).`
          : s.isHost ? `${seated.length} player${seated.length === 1 ? "" : "s"} ready. Press ${s.over ? "Play again" : "Start game"} when everyone's in.`
          : `${seated.length} players ready. Waiting for ${hostName} to start.`;
        if (cfg.lobbyText) text = cfg.lobbyText(s, text) || text;
        $("lobbyText").textContent = text;
      }

      // Room box
      $("roomCode").textContent = s.room;
      $("myName").textContent = me.name || "";

      // Players
      const list = $("seatList");
      list.innerHTML = "";
      const locked = inGame && !s.lateJoin;
      const seatedIds = new Set(inGame ? s.seats.map(x => x.id) : seated.map(p => p.id));
      if (s.teams && !inGame) {
        const wrap = el("div", "teams");
        for (const [t, label] of Object.entries(s.teams)) {
          const box = el("div", "team team-" + t);
          box.appendChild(el("h3", "", label));
          const ul = el("ul", "players");
          const members = seated.filter(p => p.team === t);
          if (!members.length) ul.appendChild(el("li", "muted", "Nobody yet"));
          members.forEach(p => ul.appendChild(playerItem(p, s)));
          box.appendChild(ul);
          const b = el("button", "seat" + (me.role === "player" && me.team === t ? " on" : ""), "Join " + label);
          b.type = "button";
          b.addEventListener("click", () => send("seat", { play: true, team: t }));
          box.appendChild(b);
          wrap.appendChild(box);
        }
        list.appendChild(wrap);
      } else {
        const ul = el("ol", "players seats");
        // During a game (and on its end screen) the seats are the game's; after a game, anyone who has
        // sat down since (a new player, an added bot) is listed under them so the count matches.
        const rows = inGame || s.over && s.seats.length
          ? s.seats.map((x, i) => ({ ...(s.players.find(p => p.id === x.id) || { id: x.id, name: x.name }), seat: i, team: x.team }))
            .concat(inGame ? [] : seated.filter(p => !s.seats.some(x => x.id === p.id)))
          : seated;
        if (!rows.length) ul.appendChild(el("li", "muted", "Nobody has a seat yet"));
        rows.forEach(p => ul.appendChild(playerItem(p, s, p.seat)));
        list.appendChild(ul);
      }
      $("seatCount").textContent = inGame ? "" : `${seated.length}/${s.maxPlayers}`;
      const btns = $("seatBtns");
      btns.innerHTML = "";
      // Mid-game, someone without a seat can put themselves down for the next game (the server seats them at Start).
      if (locked && !s.spectating && !s.lateJoin && !seatedIds.has(s.you)) {
        const b = el("button", "seat" + (s.playNext ? " on" : ""), s.playNext ? "You're in the next game ✓" : "Play next game");
        b.type = "button";
        b.title = s.playNext ? "Press again if you'd rather keep watching" : "You'll get a seat when the next game starts";
        b.addEventListener("click", () => send("seat", { play: !s.playNext }));
        btns.appendChild(b);
      }
      if (!locked && !s.spectating) {
        if (!s.teams && me.role !== "player") {
          const b = el("button", "seat", "Take a seat");
          b.type = "button";
          b.addEventListener("click", () => send("seat", { play: true }));
          btns.appendChild(b);
        }
        if (me.role === "player") {
          const b = el("button", "seat", "Just watch");
          b.type = "button";
          b.addEventListener("click", () => send("seat", { play: false }));
          btns.appendChild(b);
        }
      }
      $("lockNote").hidden = !locked;
      $("lockNote").textContent = "Seats are locked while the game is on. Press Play next game to get a seat when it ends, "
        + "or the leader can put someone watching into a seat now from Leader tools.";
      const watchers = s.players.filter(p => !seatedIds.has(p.id) && !p.kicked && (inGame || p.role !== "player") && (!p.spectator || p.online));
      const wl = $("watchers");
      wl.innerHTML = "";
      if (!watchers.length) wl.appendChild(el("li", "muted", "Nobody"));
      watchers.forEach(p => wl.appendChild(playerItem(p, s)));

      // Leader box: options from the server
      $("hostBox").hidden = !s.isHost;
      $("adminBox").hidden = !s.isHost;
      if (s.isHost) {
        const ho = $("hostOpts");
        const keys = Object.keys(s.choices);
        if (ho.dataset.built !== keys.join(",")) {
          ho.dataset.built = keys.join(",");
          ho.innerHTML = keys.map(k => {
            const label = ((cfg.options || []).find(o => o.key === k) || {}).label || SHARED_OPTION_LABELS[k] || k;
            return optField(k, label, s.choices[k], (s.multi || []).includes(k));
          }).join("");
        }
        ho.querySelectorAll("[data-opt]").forEach(sel => {
          if (!sel.contains(document.activeElement) && !sel.dataset.touched) setOptValue(sel, s.options[sel.dataset.opt]);
          sel.onchange = () => { sel.dataset.touched = "1"; };
        });
        $("newGame").hidden = inGame;

        leaderTools(s, inGame, locked);
        $("adminSkip").hidden = !(cfg.canSkip && inGame);
        $("adminEnd").hidden = !inGame;
        $("adminGameBtns").hidden = !inGame;
      } else {
        dropNote(null);
      }

      // Log
      const log = $("log");
      log.innerHTML = "";
      for (const e of [...s.log].reverse()) log.appendChild(el("li", e.kind || "", e.text));

      cfg.render(s, api);
      cheer(s, inGame);
      houseClock(s, inGame);
    }

    // Board and card games: when someone's go has sat untouched for a while (the leader's "away" option), the
    // house plays it for them. The last 30 seconds show as a countdown at the top of the screen.
    let houseEnds = 0, houseTimer = 0, houseKey = "";
    function houseClock(s, inGame) {
      let box = document.getElementById("aceHouse");
      const on = inGame && s.awayIn != null && s.awaySeat != null && s.seats[s.awaySeat];
      if (!on) { if (box) box.hidden = true; clearInterval(houseTimer); houseTimer = 0; houseKey = ""; return; }
      const key = s.awaySeat + "|" + s.awayIn;
      if (key !== houseKey) { houseKey = key; houseEnds = Date.now() + s.awayIn * 1000; }
      if (!box) {
        box = el("div", "ace-house");
        box.id = "aceHouse";
        box.setAttribute("role", "status");
        document.body.appendChild(box);
      }
      const mine = s.awaySeat === s.mySeat;
      const who = mine ? "you" : (s.seats[s.awaySeat].name || "them");
      const tickNow = () => {
        const left = Math.ceil((houseEnds - Date.now()) / 1000);
        box.hidden = left > 30 || left < 0;
        if (box.hidden) return;
        box.classList.toggle("mine", mine);
        box.textContent = (mine ? "Still there? " : "") + `The house plays for ${who} in ${left}s`;
      };
      tickNow();
      if (!houseTimer) houseTimer = setInterval(tickNow, 500);
    }

    // A ding when it becomes your move, and a banner when a game you watched finish ends.
    function cheer(s, inGame) {
      const mine = inGame && s.mySeat != null && (cfg.myTurn ? !!cfg.myTurn(s) : s.turn != null && s.turn === s.mySeat);
      if (wasMyTurn === false && mine) FX.sound("ding");
      wasMyTurn = mine;
      if (wasOver === false && s.over && s.started) {
        const played = s.mySeat != null;
        const won = played && (cfg.iWon ? !!cfg.iWon(s) : s.winner === s.mySeat);
        if (won) {
          FX.confetti();
          FX.sound("win");
          FX.banner("You win!", s.result, true);
        } else {
          FX.sound(played ? "lose" : "chime");
          FX.banner("Game over", s.result, false);
        }
      }
      wasOver = !!s.over;
    }

    // ---- Leader tools: one row per person with the moves that make sense for them right now, and a card for
    // every seat whose player has dropped out mid-game (put someone watching in, give it to a bot, or kick them).
    const AWAY_AFTER = 8;               // seconds gone before a seat counts as dropped out (a reload is quicker)
    let toolsKey = "", noted = new Set(), awayTimer = 0;
    const goneSince = {};               // player id -> when this page first saw them gone (server's away count, our clock)

    // A button that asks once more before it acts (confirm() boxes don't open inside Discord).
    function sure(btn, ask, act) {
      let timer = 0, label = "";
      btn.addEventListener("click", () => {
        if (btn.classList.contains("sure")) {
          clearTimeout(timer);
          btn.classList.remove("sure");
          btn.textContent = label;
          act();
          return;
        }
        label = btn.textContent;
        btn.classList.add("sure");
        btn.textContent = ask;
        timer = setTimeout(() => { btn.classList.remove("sure"); btn.textContent = label; if (state) render(); }, 4000);
      });
    }
    function pill(text, cls, title, fn) {
      const b = el("button", "pill" + (cls ? " " + cls : ""), text);
      b.type = "button";
      if (title) b.title = title;
      if (fn) b.addEventListener("click", fn);
      return b;
    }
    // A small menu that looks like a button: picking an entry does it.
    function menu(text, title, entries, fn) {
      const sel = el("select", "pill menu");
      sel.title = title;
      sel.setAttribute("aria-label", title);
      sel.add(new Option(text, ""));
      for (const [v, label] of entries) sel.add(new Option(label, v));
      sel.addEventListener("change", () => { const v = sel.value; sel.value = ""; if (v !== "") fn(v); });
      return sel;
    }

    function seatLabel(s, i) {
      const extra = cfg.seatTag ? cfg.seatTag(i, s) : "";
      return `Seat ${i + 1}${extra ? " · " + String(extra).split(" · ")[0] : ""}`;
    }
    function dropped(s, x) {
      const p = s.players.find(q => q.id === x.id) || {};
      return !x.bot && (p.kicked || (!x.online && Date.now() - (goneSince[x.id] || Date.now()) >= AWAY_AFTER * 1000));
    }
    // Updates only come when something changes, so the page itself notices when someone has been gone long enough.
    function watchAway(s) {
      const now = Date.now();
      let soonest = Infinity;
      for (const p of s.players) {
        if (p.online || p.bot) { delete goneSince[p.id]; continue; }
        if (!goneSince[p.id]) goneSince[p.id] = now - (p.away || 0) * 1000;
        const left = goneSince[p.id] + AWAY_AFTER * 1000 - now;
        if (left > 0) soonest = Math.min(soonest, left);
      }
      clearTimeout(awayTimer);
      if (soonest < Infinity) awayTimer = setTimeout(() => { if (state) render(); }, soonest + 150);
    }

    function leaderTools(s, inGame, locked) {
      const seatOf = id => s.seats.findIndex(x => x.id === id);
      watchAway(s);
      const people = s.players.filter(p => (!p.kicked || (inGame && seatOf(p.id) >= 0)) && (!p.spectator || p.online));
      const gone = inGame ? s.seats.map((x, i) => ({ ...x, i })).filter(x => dropped(s, x)) : [];
      const free = inGame ? people.filter(p => seatOf(p.id) < 0 && !p.bot && !p.kicked && p.online) : [];
      const key = JSON.stringify([s.you, s.host, inGame, locked, s.teams, s.botsAllowed,
        people.map(p => [p.id, p.name, p.role, p.team, p.online, p.bot, p.spectator, p.kicked, seatOf(p.id)]),
        s.seats.map((x, i) => [x.id, x.online, seatLabel(s, i)]), gone.map(x => x.i)]);
      dropNote(gone);
      const box = $("adminBox");
      // Not while a menu is open or a "Sure?" button waits for its second tap: a redraw would undo it.
      if (key === toolsKey || box.contains(document.activeElement) && document.activeElement.tagName === "SELECT" || box.querySelector(".pill.sure")) return;
      toolsKey = key;

      // Dropped-out seats first: the thing a leader opens this for mid-game.
      const alerts = $("adminAlerts");
      alerts.innerHTML = "";
      for (const x of gone) {
        const p = s.players.find(q => q.id === x.id) || { name: x.name };
        const card = el("div", "admin-alert");
        card.appendChild(el("p", "", ""));
        card.firstChild.append(el("b", "", p.name), ` ${p.kicked ? "was kicked" : "dropped out"} · ${seatLabel(s, x.i)}`);
        const row = el("div", "pills");
        free.slice(0, 4).forEach(q => row.appendChild(pill(`Put ${q.name} in`, "go", `Give seat ${x.i + 1} to ${q.name}`,
          () => send("admin_give_seat", { player: q.id, seat: x.i }))));
        if (free.length > 4) row.appendChild(menu("Someone else…", "Give this seat to someone else watching",
          free.slice(4).map(q => [q.id, q.name]), v => send("admin_give_seat", { player: v, seat: x.i })));
        if (s.botsAllowed) row.appendChild(pill("Bot takes over", "", "A bot keeps this seat warm: it's theirs again if they come back", () => send("add_bot", { seat: x.i })));
        if (!free.length && !s.botsAllowed) row.appendChild(el("small", "muted", "Nobody is watching to take over. They can come back by reopening the game."));
        card.appendChild(row);
        alerts.appendChild(card);
      }

      const ul = $("adminPeople");
      ul.innerHTML = "";
      const rows = people.slice().sort((a, b) => {
        const sa = inGame ? seatOf(a.id) : a.role === "player" ? 0 : -1, sb = inGame ? seatOf(b.id) : b.role === "player" ? 0 : -1;
        return (sa < 0) - (sb < 0) || sa - sb;
      });
      for (const p of rows) {
        const li = el("li", "");
        const seat = inGame ? seatOf(p.id) : -1;
        const seated = inGame ? seat >= 0 : p.role === "player";
        const where = inGame ? (seat >= 0 ? seatLabel(s, seat) : p.spectator ? "watching (link)" : "watching")
          : seated ? (s.teams && p.team ? s.teams[p.team] : "has a seat") : p.spectator ? "watching (link)" : "watching";
        const state = p.bot ? "bot" : p.kicked ? "kicked" : !p.online ? "away" : "";
        const who = el("div", "who");
        who.append(el("b", "", p.name + (p.id === s.you ? " (you)" : "")), el("small", "", where + (state ? " · " + state : "") + (p.id === s.host ? " · leader" : "")));
        li.appendChild(who);
        const acts = el("div", "pills");
        if (inGame && locked) {
          const others = s.seats.map((x, i) => [i, x]).filter(([i]) => i !== seat);
          if (seated && !p.kicked && others.length)
            acts.appendChild(menu("Move", `Swap ${p.name} with another seat`, others.map(([i, x]) => [i, `Swap with ${seatLabel(s, i)}: ${x.name}${dropped(s, x) ? " (gone)" : x.bot ? " (bot)" : ""}`]),
              v => send("admin_give_seat", { player: p.id, seat: v })));
          if (!seated && !p.bot && p.online)
            acts.appendChild(menu("Give seat", `Put ${p.name} into a seat`, s.seats.map((x, i) => [i, `${seatLabel(s, i)}: ${x.name}${dropped(s, x) ? " (gone)" : x.bot ? " (bot)" : ""}`]),
              v => send("admin_give_seat", { player: p.id, seat: v })));
          if (seated && !p.bot && s.botsAllowed)
            acts.appendChild(pill("Bot", "", `A bot takes over ${p.name}'s seat`, () => send("add_bot", { seat })));
        } else if (inGame) {                      // late-join games: seats stay open
          if (!seated && !p.bot && p.online) acts.appendChild(pill("Give seat", "go", "", () => send("admin_seat", { player: p.id, play: true })));
        } else if (p.bot) {
          acts.appendChild(pill("Remove", "", "Take this bot out", () => send("admin_seat", { player: p.id, play: false })));
        } else {
          if (s.teams) {
            for (const [t, label] of Object.entries(s.teams))
              if (!(seated && p.team === t)) acts.appendChild(pill(label, "go", `Put ${p.name} in ${label}`, () => send("admin_seat", { player: p.id, play: true, team: t })));
          } else if (!seated) acts.appendChild(pill("Give seat", "go", "", () => send("admin_seat", { player: p.id, play: true })));
          if (seated) acts.appendChild(pill("To watching", "", "", () => send("admin_seat", { player: p.id, play: false })));
        }
        if (p.id !== s.you && !p.bot && !p.spectator && !p.kicked && p.id !== s.host)
          acts.appendChild(pill("Leader", "", `Make ${p.name} the leader`, () => send("make_leader", { player: p.id })));
        if (p.id !== s.you && !p.kicked && !(p.bot && seated && inGame)) {
          const k = pill("Kick", "danger", p.bot ? "Take this bot out" : `Send ${p.name} out of the room`);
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
      if (btn) btn.classList.toggle("alert", !!(gone && gone.length));
      const now = new Set((gone || []).map(x => x.id + ":" + x.i));
      for (const x of gone || []) {
        if (noted.has(x.id + ":" + x.i)) continue;
        if (window.AceStage && document.body.classList.contains("in-stage"))
          AceStage.toast(`${x.name} dropped out. Open Room > Leader tools to give their seat to someone.`, "admin");
      }
      noted = now;
    }

    // Labels for the options every game gets from server/games/base.py (a game's own cfg.options label wins).
    const SHARED_OPTION_LABELS = { away: "Someone away", keepseat: "Someone leaves" };

    function playerItem(p, s, seat) {
      const li = el("li", "player" + (p.online === false ? " away" : ""));
      if (p.team && s.teams) li.classList.add("team-" + p.team);
      const turn = seat != null && s.started && !s.over && s.turn === seat;
      li.appendChild(FX.avatar(p.name, seat != null ? seat : 8, "sm" + (turn ? " turn" : "")));
      li.appendChild(el("span", "", p.name));
      const tags = [];
      if (seat != null && s.teams && p.team) tags.push([s.teams[p.team], "teamtag"]);
      if (p.id === s.host) tags.push(["leader", "leader"]);
      if (p.id === s.you) tags.push(["you", "you"]);
      if (p.spectator) tags.push(["👀", "spectator"]);
      if (p.bot) tags.push(["bot", "bot"]);
      else if (p.kicked) tags.push(["kicked", "away"]);
      else if (p.online === false) tags.push(["away", "away"]);
      // A bot keeping someone's seat warm (they get it back when they return), and who's down for the next game.
      const kept = p.bot && seat != null && s.seats && s.seats[seat] && s.seats[seat].keptFor;
      if (kept) tags.push([`keeping ${kept}'s seat`, "away"]);
      if (p.next && seat == null) tags.push(["next game", "go"]);
      for (const [t, c] of tags) li.appendChild(el("small", "tag " + c, t));
      if (seat != null && cfg.seatTag) {
        const extra = cfg.seatTag(seat, s);
        if (extra) li.appendChild(el("small", "seat-extra", extra));
      }
      // (Handing over leader lives in Leader tools, just below, with the other moves.)
      return li;
    }
  }

  return { start, listen, playHowto, stopHowto, esc, el, __state: () => live };
})();
