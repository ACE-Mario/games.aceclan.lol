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
// s.everyone (everyone answers at once now), s.answered (seats that have answered), s.myAnswer, s.scores, s.out,
// s.pub (the game's public state), s.me (your own hidden state), plus room.js's s.seats, s.mySeat, s.over ...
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
        }
      },
    });
  }

  // The banner at the top, unless the game draws its own (status: false) or sets it in render with ui.status().
  function defaultStatus(s, ui, api, phaseNames, cfg) {
    if (s.over) { api.status("Game over", s.result || "", "over"); return; }
    const label = phaseNames[s.phase] || "";
    if (s.everyone) {
      const left = s.seats.length - s.out.length - s.answered.length;
      const sub = s.mySeat == null ? `${s.answered.length} answered` :
        s.answered.includes(s.mySeat) ? `Answer in. Waiting for ${left} more.` : "Your answer is wanted.";
      api.status(label || "Everyone's turn", sub, s.answered.includes(s.mySeat) ? "" : "mine");
      return;
    }
    if (s.turn != null) {
      const mine = s.turn === s.mySeat;
      api.status(mine ? "Your turn" : `${ui.name(s.turn)}'s turn`, label, mine ? "mine" : "");
      return;
    }
    api.status(label, "");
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
        return h("div", { class: "kit-choices" }, items.map(it =>
          h("button", { type: "button", class: "kit-choice" + (it.on ? " on" : ""), disabled: !!it.off,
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
        if (!s.everyone) return null;
        const left = s.seats.map((x, i) => i).filter(i => !s.answered.includes(i) && !ui.isOut(i));
        if (!left.length) return null;
        return h("p", { class: "kit-waiting muted" }, "Waiting for " + list(left.map(ui.name)));
      },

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

  // "a", "a and b", "a, b and c"
  function list(names) {
    return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  }

  return { start, h, list };
})();
