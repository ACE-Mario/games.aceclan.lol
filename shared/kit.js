// ACE Game Kit, page side: draws a kit game (server/games/kit.py) with a few ready-made pieces.
// GAMEKIT.md in the repo root explains the whole kit. In short, a game's page script is:
//
//   AceKit.start({
//     game: "mygame",                    // the folder name / game id
//     render(s, ui) {                    // called on every update from the server; return what to show
//       return ui.h("div", { class: "my-board" },
//         ui.scores(),                   // everyone's points, whose turn it is
//         ui.clock(),                    // the phase's countdown (nothing when there's no clock)
//         ui.button("Roll", "roll", {}, { primary: true, off: !ui.myTurn }));
//     },
//   });
//
// The title, blurb, player count, options and rules come from the game's game.json (the same file the server
// reads), so they're written once. AceRoom (shared/room.js) still does the start screen, lobby, seats, Leader
// tools and log; the kit only adds the parts in between.
//
// What `s` holds for a kit game (see kit.py): s.phase, s.turn, s.round, s.remaining (seconds left, or null),
// s.everyone (everyone answers at once now), s.answered (seats that have answered), s.waiting (seats still to
// answer, worked out by the server), s.hurried (the clock was cut for the last one), s.myAnswer, s.scores, s.out,
// s.pub (the game's public state), s.me (your own hidden state), plus room.js's s.seats, s.mySeat, s.over ...
//
// Building a game? Add ?kitdebug to the page's address: a panel shows exactly what the server sent this browser.
window.AceKit = (() => {
  "use strict";

  // ---- Tiny DOM builder: ui.h("div", { class: "x", onclick: fn }, "text", child, [more]) ----------------------
  // Text is always set as text (never HTML), so a player's name or answer can't break the page.
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
      else if (k === "class") e.className = v;
      else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
      else if (k === "text") e.textContent = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    add(e, kids);
    return e;
  }
  function add(parent, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false || k === "") continue;
      parent.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  }

  // ---- Countdown clocks ----------------------------------------------------------------------------------------
  // One timer updates every .kit-clock on the page from its data-ends (a Date.now() time), so clocks keep ticking
  // between server updates without the game doing anything.
  setInterval(() => {
    for (const c of document.querySelectorAll(".kit-clock[data-ends]")) {
      const left = Math.max(0, (+c.dataset.ends - Date.now()) / 1000);
      const total = +c.dataset.total || 1;
      c.querySelector("b").textContent = left >= 10 ? Math.ceil(left) : left.toFixed(1);
      c.querySelector("i").style.width = Math.min(100, (left / total) * 100) + "%";
      c.classList.toggle("low", left <= 5);
    }
  }, 100);

  // ---- Text boxes that survive re-renders --------------------------------------------------------------------
  // The page is redrawn on every server update. A plain <input> made inside render() would lose what the player
  // was typing each time someone else moved. ui.field(key) hands back the SAME box for the same key, so the text
  // and the cursor stay put. Use a new key (e.g. "guess-" + s.round) when you want a fresh, empty box.
  const fields = new Map();

  // ---- Drawing pads that survive re-renders (ui.pad) -----------------------------------------------------------
  // Same idea as ui.field: one canvas per key, handed back on every render, so a drawing isn't wiped when someone
  // else moves. Strokes are AcePad strokes (party/relay/pad.js, which the game's index.html must load).
  const pads = new Map();
  const PAD_COLOURS = ["#1b1b24", "#ffffff", "#8b8d98", "#e5484d", "#f76b15", "#ffc53d", "#46a758", "#12a594",
                       "#0090ff", "#8e4ec6", "#d6409f", "#a18072", "#f4d9b8", "#6b3e26"];
  const PAD_SIZES = [5, 12, 24, 44];
  const PAD_MIN_STEP = 3;            // pen points closer than this (paper units) are skipped: smaller drawings, same look

  // ---- Things that should happen once, not on every render (ui.once / ui.voice) --------------------------------
  const onceDone = new Set();

  // ---- Number keys pick choices (1 = the first choice of the first ui.choices grid on screen) -------------------
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable]")) return;   // typing, not picking
    if (!/^[1-9]$/.test(e.key)) return;
    const grid = [...document.querySelectorAll("#kitBoard .kit-choices")].find(g => g.offsetParent !== null);
    const btn = grid && grid.querySelectorAll(".kit-choice")[+e.key - 1];
    if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
  });

  // Auto-send for pads (opts.autoSend): just before the phase's clock runs out, a drawing that changed since it
  // was last sent goes in by itself, so nobody loses a drawing to the clock.
  setInterval(() => {
    for (const p of pads.values()) {
      if (!p.autoSend || !p.endsAt || !p.box.isConnected || p.locked) continue;
      if (p.endsAt - Date.now() < 1500 && p.changedAt > p.sentAt && p.strokes.length) p.sendNow();
    }
  }, 250);

  function start(cfg) {
    // game.json sits next to the page. no-cache: an edited file shows up on the next reload.
    fetch("game.json", { cache: "no-cache" })
      .then(r => { if (!r.ok) throw new Error("game.json: HTTP " + r.status); return r.json(); })
      .then(man => boot(cfg, man))
      .catch(err => {
        document.body.prepend(h("p", { class: "kit-broken" }, "This game's settings file (game.json) didn't load: " + err.message));
        throw err;                                  // shared/errors.js sends it to Jerry's Errors tab
      });
  }

  function boot(cfg, man) {
    const [low, high] = man.players || [2, 6];
    const options = (man.options || []).map(o => ({ key: o.key, label: o.label, choices: o.choices.map(([v, l]) => [String(v), l]) }));
    if (man.stand_in) {                             // the same "away" choices as server/games/base.py
      options.push({ key: "away", label: "Someone away", choices: [["120", "The house plays their go after 2 min"],
        ["60", "After 1 minute"], ["300", "After 5 minutes"], ["off", "Always wait for everyone"]] });
    }
    const phaseNames = man.phases || {};
    // Where the game is drawn: #kitBoard in the page (the template has one). Never the whole .board-col, because
    // room.js keeps its banner and lobby bar at the top of that.
    let host = document.getElementById("kitBoard");
    if (!host) {
      host = h("div", { id: "kitBoard", class: "kit-board" });
      document.querySelector("#gameView .board-col").appendChild(host);
    }

    AceRoom.start({
      game: cfg.game || man.id,
      title: man.name,
      blurb: man.blurb || "",
      players: man.playersText || `${low} to ${high} players.`,
      options,
      rules: "<ol>" + (man.rules || []).map(r => `<li>${r}</li>`).join("") + "</ol>",   // trusted: our own file
      canSkip: cfg.canSkip !== false,
      seatTag: cfg.seatTag || ((i, s) => (s.started && s.scores ? s.scores[i] + " pts" : "")),
      myTurn: cfg.myTurn || (s => (s.everyone ? s.mySeat != null && !s.answered.includes(s.mySeat) && !s.out.includes(s.mySeat)
        : s.turn != null && s.turn === s.mySeat)),
      iWon: s => (Array.isArray(s.winner) ? s.winner.includes(s.mySeat) : s.winner === s.mySeat),
      render(s, api) {
        const ui = makeUi(s, api, man, phaseNames);
        if (s.started && cfg.status !== false) defaultStatus(s, ui, api, phaseNames, cfg);
        // Note where the cursor is first: building the new view moves a kept text box (ui.field) into the new
        // elements, which takes the focus off it, so it's put back below. Any text box counts, not only ui.field
        // (Mic Drop keeps its own line boxes the same way), or every server update would kick you out mid-word.
        const keep = document.activeElement;
        const typing = keep && keep.matches && keep.matches(".kit-field input, input[type=text], textarea") ? [keep, keep.selectionStart, keep.selectionEnd] : null;
        let out = null;
        try {
          out = cfg.render(s, ui);
        } finally {
          host.replaceChildren();
          if (out != null) add(host, [out]);
          if (typing && typing[0].isConnected) {      // put the cursor back where it was
            typing[0].focus();
            try { typing[0].setSelectionRange(typing[1], typing[2]); } catch { /* number boxes can't */ }
          }
          if (DEBUG) debugPanel(s);
        }
      },
    });
  }

  // The banner at the top, unless the game draws its own (status: false) or sets it in render with ui.status().
  function defaultStatus(s, ui, api, phaseNames, cfg) {
    if (s.over) { api.status("Game over", s.result || "", "over"); return; }
    const label = phaseNames[s.phase] || "";
    if (s.everyone) {
      const left = waitingFor(s).length;
      const mine = s.mySeat != null && waitingFor(s).includes(s.mySeat);
      let sub = s.mySeat == null ? `${s.answered.length} answered` :
        !mine ? `Answer in. Waiting for ${left} more.` : "Your answer is wanted.";
      if (s.hurried && left === 1) sub = mine ? "Everyone else is in. Quick!" : `Last one in: ${ui.name(waitingFor(s)[0])}.`;
      api.status(label || "Everyone's turn", sub, mine ? "mine" : "");
      return;
    }
    if (s.turn != null) {
      const mine = s.turn === s.mySeat;
      api.status(mine ? "Your turn" : `${ui.name(s.turn)}'s turn`, label, mine ? "mine" : "");
      return;
    }
    api.status(label, "");
  }

  // Seats still to answer in an everyone-phase. The server works it out (s.waiting: people who are here and still
  // in, and a game's own waiting_on rules); older servers didn't send it, so fall back to "not answered, not out".
  function waitingFor(s) {
    if (!s.everyone) return [];
    if (Array.isArray(s.waiting)) return s.waiting;
    return s.seats.map((x, i) => i).filter(i => !s.answered.includes(i) && !(s.out || []).includes(i));
  }

  // ---- ?kitdebug: what the server sent this browser --------------------------------------------------------------
  // Only this browser's own view (the same thing the page draws from), so it shows nothing a player couldn't
  // already see. For building and fixing games.
  const DEBUG = /[?&]kitdebug\b/.test(location.search);
  let debugBox = null;
  function debugPanel(s) {
    if (!debugBox) {                                  // starts folded: click "Kit debug" to open it
      debugBox = h("details", { class: "kit-debug" }, h("summary", {}, "Kit debug"), h("pre"));
      document.body.appendChild(debugBox);
    }
    // The kit's own fields first (the ones a game's render() reads), then the rest of what room.js got.
    // The log, option lists and player list are long and shown elsewhere on the page.
    const first = ["phase", "turn", "round", "remaining", "everyone", "answered", "waiting", "hurried", "myAnswer",
                   "scores", "out", "pub", "me", "mySeat", "over", "winner"];
    const skip = new Set(["log", "choices", "players", "seats"]);
    const out = {};
    for (const k of first) if (k in s) out[k] = s[k];
    for (const k of Object.keys(s)) if (!(k in out) && !skip.has(k)) out[k] = s[k];
    debugBox.querySelector("summary").textContent = `Kit debug · ${s.phase || "lobby"}` + (s.remaining != null ? ` · ${Math.ceil(s.remaining)} s` : "");
    debugBox.querySelector("pre").textContent = JSON.stringify(out, null, 1);
  }

  // ---- The `ui` a game's render() gets ------------------------------------------------------------------------
  function makeUi(s, api, man, phaseNames) {
    const seat = s.mySeat;
    const ui = {
      s, h, send: api.send, api,
      seat,                                                       // your seat number, or null if you're watching
      watching: seat == null,
      me: s.me || {},                                             // your hidden state (s.hidden[seat] on the server)
      pub: s.pub || {},                                           // everyone's state (s.pub on the server)
      manifest: man,
      get myTurn() {                                              // your move now (your turn, or you still have to answer)
        if (!s.started || s.over || seat == null) return false;
        if (s.everyone) return !s.answered.includes(seat) && !s.out.includes(seat);
        return s.turn === seat;
      },
      name: i => api.seatName(i),
      isOut: i => (s.out || []).includes(i),
      phaseName: () => phaseNames[s.phase] || s.phase || "",
      status: (main, sub, cls) => api.status(main, sub, cls),    // replaces the kit's banner for this update
      hint: (text, cls) => api.hint(text, cls),                  // the line under the banner

      // A button that sends a move. opts: { primary, off (disabled), danger, big, title, class }
      button(label, moveName, data, opts = {}) {
        const cls = ["btn", opts.primary && "primary", opts.danger && "danger", opts.big && "big", opts.class].filter(Boolean).join(" ");
        return h("button", { type: "button", class: cls, disabled: !!opts.off, title: opts.title,
          onclick: () => api.send(moveName, data || {}) }, label);
      },

      // A row of choices, one button each. items: [{ label, value, sub, off, on }]. Sends move with { [key]: value }.
      choices(items, moveName, key = "value") {
        // Number keys 1-9 pick them too (see the keydown listener at the top); data-key shows the number.
        return h("div", { class: "kit-choices" }, items.map((it, n) =>
          h("button", { type: "button", class: "kit-choice" + (it.on ? " on" : ""), disabled: !!it.off,
            "data-key": n < 9 ? n + 1 : null,
            onclick: () => api.send(moveName, { [key]: it.value }) },
          h("b", {}, it.label), it.sub ? h("small", {}, it.sub) : null)));
      },

      // A text (or number) box with a Send button that keeps its text across updates (see `fields` above).
      // opts: { move, dataKey ("value"), placeholder, button ("Send"), type ("text" | "number"), max, clear }
      field(key, opts = {}) {
        let f = fields.get(key);
        if (!f) {
          for (const k of [...fields.keys()]) if (!document.body.contains(fields.get(k).box)) fields.delete(k);   // old rounds' boxes
          const input = h("input", { type: opts.type || "text", placeholder: opts.placeholder || "", maxlength: opts.max || 120,
            inputmode: opts.type === "number" ? "numeric" : null, autocomplete: "off" });
          const btn = h("button", { type: "submit", class: "btn primary" }, opts.button || "Send");
          const box = h("form", { class: "kit-field" }, input, btn);
          f = { box, input, btn, opts };
          box.addEventListener("submit", e => {
            e.preventDefault();
            const raw = input.value.trim();
            if (!raw) return;
            const value = (f.opts.type === "number") ? Number(raw) : raw;
            api.send(f.opts.move, { [f.opts.dataKey || "value"]: value });
            if (f.opts.clear) input.value = "";
          });
          fields.set(key, f);
        }
        f.opts = opts;                                            // the newest move name / labels win
        f.input.disabled = f.btn.disabled = !!opts.off;
        return f.box;
      },

      // The phase's countdown bar (empty when the phase has no clock).
      clock() {
        if (s.remaining == null || s.over) return null;
        const total = s.clock || s.remaining;                    // the phase's full length, for the bar
        return h("div", { class: "kit-clock", "data-ends": Date.now() + s.remaining * 1000, "data-total": total },
          h("b", {}, Math.ceil(s.remaining)), h("span", { class: "kit-bar" }, h("i", { style: { width: "100%" } })));
      },

      // Everyone's scores, highest first. opts: { label ("pts"), extra: i => text shown under a name }
      scores(opts = {}) {
        if (!s.started || !s.scores) return null;
        const order = s.scores.map((v, i) => i).sort((a, b) => s.scores[b] - s.scores[a] || a - b);
        const winners = Array.isArray(s.winner) ? s.winner : s.winner != null ? [s.winner] : [];
        return h("ol", { class: "kit-scores" }, order.map(i => h("li", {
          class: ["kit-score", i === s.turn && "turn", i === seat && "you", ui.isOut(i) && "out",
            s.over && winners.includes(i) && "won", s.everyone && s.answered.includes(i) && "done"].filter(Boolean).join(" "),
        }, window.AceFX ? AceFX.avatar(ui.name(i), i, "sm") : null,
        h("span", { class: "who" }, ui.name(i), opts.extra ? h("small", {}, opts.extra(i)) : null),
        h("b", {}, s.scores[i], h("small", {}, " " + (opts.label || "pts"))))));
      },

      // "Waiting for Ana and Bot 2" during an everyone-phase (null when nobody's being waited for).
      waiting() {
        const left = waitingFor(s);
        if (!left.length) return null;
        return h("p", { class: "kit-waiting muted" }, "Waiting for " + list(left.map(ui.name)));
      },

      // Run fn once for this key, however many times the page is redrawn: a sound when the reveal starts, a
      // scroll, confetti. Use a key that changes when it should happen again: ui.once("reveal-" + s.round, fn).
      once(key, fn) {
        if (onceDone.has(key)) return;
        onceDone.add(key);
        try { fn(); } catch (err) { setTimeout(() => { throw err; }); }   // a broken effect mustn't break the page
      },

      // Say a recorded host line once (shared/voicelines.js, <game folder>/voice/<id>.ogg). Silent when the page
      // doesn't load voicelines.js, the line isn't recorded yet, or the player turned voices off.
      // key: when to say it again (default: once per round), e.g. ui.voice("reveal", "reveal-" + s.round).
      voice(id, key) {
        if (!window.AceVoice) return;
        ui.once("voice:" + (key || id + "-" + s.round), () => AceVoice.play(man.id, id).catch(() => {}));
      },

      // "Vote for a player": one big button per player (with their avatar). Sends move with { [key]: seat }, the
      // shape kit.py's self.vote() reads. Your current vote (s.myAnswer) is lit up.
      // opts: { move ("vote"), key ("seat"), allowSelf, seats (who's on the ballot; default everyone still in),
      //         sub: i => small text under a name, off: disabled }
      vote(opts = {}) {
        const pool = opts.seats || s.seats.map((x, i) => i).filter(i => !ui.isOut(i));
        const items = pool.filter(i => opts.allowSelf || i !== seat).map(i => ({
          label: ui.name(i), value: i, sub: opts.sub ? opts.sub(i) : null,
          on: s.myAnswer === i, off: opts.off || seat == null,
        }));
        const grid = ui.choices(items, opts.move || "vote", opts.key || "seat");
        grid.classList.add("kit-vote");
        if (window.AceFX) grid.querySelectorAll(".kit-choice").forEach((b, n) => b.prepend(AceFX.avatar(items[n].label, items[n].value, "sm")));
        return grid;
      },

      // The end-of-game awards kit.py's self.award() put in s.pub.awards (or a list you pass).
      awards(items = (s.pub && s.pub.awards) || []) {
        if (!items.length) return null;
        return h("ul", { class: "kit-awards" }, items.map(a => h("li", { class: "kit-award" + (a.seats.includes(seat) ? " you" : "") },
          h("small", {}, a.title), h("b", {}, list(a.seats.map(ui.name))), a.text ? h("span", {}, a.text) : null)));
      },

      // A drawing pad (pen, eraser, fill, colours, sizes, undo, clear) that keeps the drawing across redraws and
      // reloads (a draft per key in sessionStorage). Needs party/relay/pad.js on the page. Use a new key for a
      // fresh sheet ("draw-" + s.round). opts:
      //   move: "draw"      the Send button sends move with { strokes } (no move = no button; read ui.strokes(key))
      //   button: "Send"    its label
      //   autoSend: true    send by itself just before the clock runs out, if it changed since the last send
      //   off: true         locked (shown, but can't be drawn on): e.g. after sending, or when watching
      //   onChange(strokes) called after every stroke
      pad(key, opts = {}) {
        if (!window.AcePad) return h("p", { class: "kit-broken" }, "ui.pad needs party/relay/pad.js on the page (a <script> in index.html).");
        let p = pads.get(key);
        if (!p) {
          for (const k of [...pads.keys()]) if (!pads.get(k).box.isConnected) pads.delete(k);   // old rounds' pads
          p = makePad(key);
          pads.set(key, p);
        }
        p.opts = opts;
        p.locked = !!opts.off;
        p.box.classList.toggle("locked", p.locked);
        p.autoSend = !!(opts.autoSend && opts.move);
        p.endsAt = s.remaining != null ? Date.now() + s.remaining * 1000 : null;
        p.send = opts.move ? () => api.send(opts.move, { strokes: p.strokes }) : null;
        p.sendBtn.hidden = !opts.move;
        p.sendBtn.textContent = opts.button || "Send";
        p.sendBtn.disabled = p.locked;
        return p.box;
      },
      // The strokes on a pad (for a game that sends them itself, e.g. along with a title).
      strokes: key => (pads.get(key) ? pads.get(key).strokes : []),

      // A die face showing 1-6 (pips drawn with CSS; 0 = blank). opts: { rolling (spin in), small, dim (an old roll) }
      die(n, opts = {}) {
        const cls = ["kit-die", opts.small && "small", opts.rolling && "rolling", opts.dim && "dim"].filter(Boolean).join(" ");
        const d = h("div", { class: cls, "aria-label": n ? "Die showing " + n : "Die" });
        for (let i = 0; i < (n || 0); i++) d.appendChild(h("span"));
        d.dataset.n = n || 0;
        return d;
      },
    };
    return ui;
  }

  // One drawing pad's DOM and pen handling (see ui.pad). Built once per key.
  function makePad(key) {
    const canvas = h("canvas", { class: "kit-canvas", width: AcePad.W, height: AcePad.H, "aria-label": "Drawing paper" });
    const draw = AcePad.make(canvas);
    const p = { key, strokes: loadDraft(key), tool: "pen", colour: PAD_COLOURS[0], size: 12, changedAt: 0, sentAt: -1,
                locked: false, opts: {} };
    if (p.strokes.length) { p.changedAt = Date.now(); draw.set(p.strokes); }
    const changed = () => {
      p.changedAt = Date.now();
      try { sessionStorage.setItem("kitpad:" + key, JSON.stringify(p.strokes)); } catch { /* storage full: fine */ }
      if (p.opts.onChange) p.opts.onChange(p.strokes);
    };
    const paint = () => {                                  // light up the tool, colour and size in use
      p.box.querySelectorAll(".kit-sw").forEach(b => b.classList.toggle("on", b.dataset.c === p.colour && p.tool !== "eraser"));
      p.box.querySelectorAll(".kit-sz").forEach(b => b.classList.toggle("on", +b.dataset.w === p.size));
      p.box.querySelectorAll("[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === p.tool));
    };
    const tool = (id, label) => h("button", { type: "button", class: "btn kit-tool", "data-t": id, onclick: () => { p.tool = id; paint(); } }, label);
    const act = (label, fn) => h("button", { type: "button", class: "btn kit-tool", onclick: () => { if (!p.locked) fn(); } }, label);
    p.sendBtn = h("button", { type: "button", class: "btn primary", onclick: () => p.sendNow() }, "Send");
    p.sendNow = () => {
      if (!p.send || !p.strokes.length || p.locked) return;
      p.sentAt = Date.now();
      p.send();
    };
    p.box = h("div", { class: "kit-pad" },
      h("div", { class: "kit-paper" }, canvas),
      h("div", { class: "kit-tools" },
        h("div", { class: "kit-swatches" }, PAD_COLOURS.map(c => h("button", { type: "button", class: "kit-sw", style: `--c:${c}`,
          "data-c": c, "aria-label": "Colour " + c, onclick: () => { p.colour = c; if (p.tool === "eraser") p.tool = "pen"; paint(); } }))),
        h("div", { class: "kit-sizes" }, PAD_SIZES.map(w => h("button", { type: "button", class: "kit-sz", "data-w": w,
          "aria-label": "Size " + w, onclick: () => { p.size = w; paint(); } }, h("i", { style: `--w:${Math.max(5, w * 0.6)}px` })))),
        h("div", { class: "kit-row" }, tool("pen", "Pen"), tool("eraser", "Eraser"), tool("fill", "Fill"),
          act("Undo", () => { p.strokes.pop(); draw.set(p.strokes); changed(); }),
          act("Clear", () => { p.strokes = []; draw.set(p.strokes); changed(); }),
          p.sendBtn)));
    paint();

    // Pen input, in paper units (1000 x 750) whatever size the canvas is shown at.
    let live = null;
    const at = e => {
      const r = canvas.getBoundingClientRect();
      return [Math.round(Math.max(0, Math.min(AcePad.W, (e.clientX - r.left) * AcePad.W / r.width))),
              Math.round(Math.max(0, Math.min(AcePad.H, (e.clientY - r.top) * AcePad.H / r.height)))];
    };
    canvas.addEventListener("pointerdown", e => {
      if (p.locked) return;
      e.preventDefault();
      const [x, y] = at(e);
      if (p.tool === "fill") {
        const st = { c: p.colour, fill: true, p: [x, y] };
        p.strokes.push(st);
        draw.add(st);
        changed();
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      live = { c: p.tool === "eraser" ? "#ffffff" : p.colour, w: p.tool === "eraser" ? Math.max(p.size, 24) : p.size, p: [x, y] };
      p.strokes.push(live);
      draw.add(live);
    });
    canvas.addEventListener("pointermove", e => {
      if (!live) return;
      const [x, y] = at(e), pts = live.p;
      if (Math.hypot(x - pts[pts.length - 2], y - pts[pts.length - 1]) < PAD_MIN_STEP) return;
      const from = pts.length;
      pts.push(x, y);
      draw.extend(live, from);
    });
    const lift = () => { if (live) { live = null; changed(); } };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
    return p;
  }
  function loadDraft(key) {
    try { return JSON.parse(sessionStorage.getItem("kitpad:" + key) || "[]"); } catch { return []; }
  }

  // "a", "a and b", "a, b and c"
  function list(names) {
    return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  }

  return { start, h, list, pads };
})();
