// ACE Forgery, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
//
// The server (server/games/forgery.py) deals the theme and title, picks the forger, runs the clocks and scores.
// This page draws what it sends: render() runs on every update and returns the whole view for that moment.
//
// Each player's phone is their easel. No TV is needed: when the drawing ends, the whole gallery goes up on every
// player's own screen (vote, unmasking, reveal), and any drawing can be tapped to see it full size. A TV or laptop
// that joins without a seat (a watcher) is an optional shared gallery wall: it sees the theme, how many pictures are
// hung, the gallery, the unmasking and the scores, but never the title until the reveal.
// Nobody sees anyone else's drawing WHILE drawing (that would hand the forger the title); the forger's halfway peek
// is the only exception, by design.
//
// Drawings use the same stroke format and renderer as ACE Relay (../relay/pad.js, window.AcePad):
//   a stroke = { c: "#rrggbb", w: width, p: [x, y, x, y, ...] } on a 1000 x 750 sheet.
(() => {
  "use strict";

  // ---- Pen colours and sizes -------------------------------------------------------------------------------------
  const COLOURS = ["#1b1b24", "#ffffff", "#e5484d", "#f5a524", "#ffe066", "#30a46c", "#3e63dd", "#8e4ec6", "#d6409f", "#8d5b3f"];
  const SIZES = [[6, "Fine"], [14, "Pen"], [30, "Marker"]];
  const DRAFT_EVERY = 3000;          // ms between "drawing so far" uploads (the forger's peek and time-up use them)
  const PLAQUE_LIMIT = 40;           // characters on a gallery plaque (the server cuts anything longer)
  const MAX_FILLS = 40;              // paint-bucket fills a picture can have (the server drops any past this)
  const REPLAY_MS = 6000;            // how long "Watch it drawn" takes to draw a picture again
  // The tools. Icons are simple line drawings (same style as ACE Relay's toolbar).
  const TOOLS = [
    ["pen", "Pen (B)", '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>'],
    ["eraser", "Eraser (E)", '<path d="M8 20h12"/><path d="M4 16l9-9 6 6-6 6H8z"/><path d="M9 11l6 6"/>'],
    ["fill", "Paint bucket (F)", '<path d="M5 11l7-7 7 7-7 7z"/><path d="M19 15c1 1.5 2 2.6 2 3.6a2 2 0 0 1-4 0c0-1 1-2.1 2-3.6z"/>'],
  ];
  const svg = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

  // The newest state from the server, for the timers below (they run between updates).
  let last = null;

  // ==================================================================================================================
  // The host's voice. voice/lines.json lists the host's lines and voice/howto.json the spoken "How to play"
  // ({id, text, context}, the Voice Booth's format: games.aceclan.lol/voicebooth); recordings land next to them as
  // voice/<id>.ogg. A line whose recording isn't there yet is simply skipped, so the game works (silently) before
  // anything is recorded. Line ids are "<group>_<nn>" (draw_03): the page picks a random line from a group.
  // ==================================================================================================================
  const voice = (() => {
    let groups = {};                                   // group -> [ids], filled once lines.json loads
    const KEY = "ace-forgery-voice";
    let on = localStorage.getItem(KEY) !== "off";     // on unless you've switched it off
    let queue = [], playing = null;
    const load = file => fetch("voice/" + file, { cache: "no-cache" }).then(r => (r.ok ? r.json() : [])).catch(() => []);
    load("lines.json").then(lines => {
      for (const l of lines) (groups[l.id.replace(/_\d+$/, "")] ||= []).push(l.id);
    });
    load("howto.json").then(lines => { groups.howto = lines.map(l => l.id); });   // howto-1, howto-2 ... in order

    function next() {
      playing = null;
      const id = queue.shift();
      if (!id || !on) { queue = []; return; }
      const a = new Audio(`voice/${id}.ogg`);
      playing = a;
      a.addEventListener("ended", next);
      a.addEventListener("error", next);              // not recorded yet: skip it
      a.play().catch(next);                           // the browser blocked sound (no tap yet): skip it
    }
    return {
      get on() { return on; },
      toggle() {
        on = !on;
        localStorage.setItem(KEY, on ? "on" : "off");
        if (!on) { queue = []; if (playing) playing.pause(); playing = null; }
      },
      // Say one random line from each group, in order (say("caught", "guess")).
      say(...names) {
        if (!on) return;
        for (const n of names) {
          const ids = groups[n];
          if (ids && ids.length) queue.push(ids[Math.floor(Math.random() * ids.length)]);
        }
        if (!playing) next();
      },
      // The whole how-to-play explainer, every line in order (it stops anything already playing).
      howTo() {
        if (playing) playing.pause();
        queue = [...(groups.howto || [])];
        playing = null;
        if (!on) { on = true; localStorage.setItem(KEY, "on"); }
        next();
      },
    };
  })();

  // Which moment of the game we're in, so each host line is said once (when the moment starts, not on every update).
  let lastMoment = null;
  const saidThisRound = new Set();                    // "peek" / "hurry" are said once per round
  function hostFor(s) {
    const pub = s.pub || {};
    const moment = !s.started ? "lobby" : s.over ? "over" : `${s.round}:${s.phase}`;
    if (moment === lastMoment) return;
    const first = lastMoment === null;
    lastMoment = moment;
    if (moment === "lobby") { if (first) voice.say("welcome"); return; }
    if (first && s.started && !s.over) return;        // opened the page mid-game: don't talk over people
    if (s.over) { voice.say("over", "awards"); return; }
    if (s.phase === "draw") {
      saidThisRound.clear();
      voice.say(s.round === 1 ? "start" : s.round === pub.rounds ? "last" : "next", "draw");
    } else if (s.phase === "vote") voice.say("vote");
    else if (s.phase === "guess") {
      const u = pub.unmask || { caught: [] };
      voice.say(u.caught.length ? "caught" : "escaped", "guess");
    } else if (s.phase === "reveal") {
      const r = pub.reveal || { picks: [] };
      voice.say(r.picks.some(p => p.right) ? "right" : "wrong");
    }
  }

  // ==================================================================================================================
  // The easel: ONE canvas and toolbar for the whole game.
  // kit.js rebuilds the page on every update. A canvas made inside render() would be wiped each time someone else
  // moved, so the easel is made once here and the same element is handed back every time (like ui.field).
  // ==================================================================================================================
  const easel = (() => {
    const canvas = document.createElement("canvas");
    canvas.width = AcePad.W;
    canvas.height = AcePad.H;
    canvas.className = "fg-canvas";
    canvas.setAttribute("aria-label", "Your drawing");
    const pad = AcePad.make(canvas);

    let strokes = [];                // the drawing, as strokes
    let redo = [];                   // strokes taken off by Undo, for Redo (any new stroke clears it)
    let roundKey = null;             // which round this drawing belongs to (a new round = a clean sheet)
    let colour = COLOURS[0], width = SIZES[1][0];
    let tool = "pen";                // "pen" | "eraser" (a white pen: the paper is white) | "fill" (paint bucket)
    let current = null;              // the stroke being drawn right now
    let changed = false;             // drawn since the last draft upload
    let changedSinceDone = false;    // drawn since the last "Hang it"
    let enabled = false;             // only while it's the draw phase and you have a seat

    // Screen position -> sheet position (the canvas is shown smaller than 1000 x 750).
    function point(e) {
      const r = canvas.getBoundingClientRect();
      return [Math.round((e.clientX - r.left) / r.width * AcePad.W), Math.round((e.clientY - r.top) / r.height * AcePad.H)];
    }
    canvas.addEventListener("pointerdown", e => {
      if (!enabled || e.button > 0) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const [x, y] = point(e);
      redo = [];
      if (tool === "fill") {
        // The bucket floods the area under the tap. Past the limit it does nothing (the server would drop it).
        if (strokes.filter(st => st.fill).length >= MAX_FILLS) return;
        const st = { c: colour, fill: true, p: [Math.min(x, AcePad.W - 1), Math.min(y, AcePad.H - 1)] };
        strokes.push(st);
        pad.add(st);
        changed = changedSinceDone = true;
        return;
      }
      current = { c: tool === "eraser" ? "#ffffff" : colour, w: tool === "eraser" ? Math.max(width, 24) : width, p: [x, y] };
      strokes.push(current);
      pad.add(current);                                  // a tap on its own is a dot
      changed = changedSinceDone = true;
    });
    canvas.addEventListener("pointermove", e => {
      if (!current) return;
      const [x, y] = point(e);
      const p = current.p, lx = p[p.length - 2], ly = p[p.length - 1];
      if (Math.abs(x - lx) + Math.abs(y - ly) < 3) return;   // skip tiny moves: smaller drawings, same look
      const from = p.length;
      p.push(x, y);
      pad.extend(current, from);
    });
    const lift = () => { current = null; };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);

    // The toolbar: pen / eraser / bucket, colours, pen sizes, undo, redo, clear.
    const h = AceKit.h;
    const tools = TOOLS.map(([t, label, icon]) => {
      const b = h("button", { type: "button", class: "fg-tool", title: label, "aria-label": label, onclick: () => { tool = t; paint(); } });
      b.innerHTML = svg(icon);
      return b;
    });
    const swatches = COLOURS.map(c => h("button", { type: "button", class: "fg-swatch", title: c, style: { background: c },
      onclick: () => { colour = c; if (tool === "eraser") tool = "pen"; paint(); } }));
    const sizes = SIZES.map(([w, label]) => h("button", { type: "button", class: "fg-size", title: label,
      onclick: () => { width = w; paint(); } }, h("i", { style: { width: Math.max(6, w / 1.6) + "px", height: Math.max(6, w / 1.6) + "px" } })));
    function doUndo() {
      if (!enabled || !strokes.length) return;
      redo.push(strokes.pop()); pad.set(strokes); changed = changedSinceDone = true;
    }
    function doRedo() {
      if (!enabled || !redo.length) return;
      strokes.push(redo.pop()); pad.set(strokes); changed = changedSinceDone = true;
    }
    const undo = h("button", { type: "button", class: "btn", title: "Undo (Ctrl+Z)", onclick: doUndo }, "Undo");
    const redoBtn = h("button", { type: "button", class: "btn", title: "Redo (Ctrl+Y)", onclick: doRedo }, "Redo");
    const clear = h("button", { type: "button", class: "btn", onclick: () => {
      if (!enabled || !strokes.length) return;
      // Clear can't be undone, so on a drawing of any size the button asks "Sure?" first (tap again within 2.5 s).
      if (strokes.length > 8 && !clear.dataset.sure) {
        clear.dataset.sure = "1";
        clear.textContent = "Sure?";
        setTimeout(() => { delete clear.dataset.sure; clear.textContent = "Clear"; }, 2500);
        return;
      }
      delete clear.dataset.sure; clear.textContent = "Clear";
      strokes = []; redo = []; pad.set(strokes); changed = changedSinceDone = true;
    } }, "Clear");
    function paint() {                                    // show which tool, colour and size are picked
      tools.forEach((b, i) => b.classList.toggle("on", TOOLS[i][0] === tool));
      swatches.forEach((b, i) => b.classList.toggle("on", COLOURS[i] === colour && tool !== "eraser"));
      sizes.forEach((b, i) => b.classList.toggle("on", SIZES[i][0] === width));
      canvas.style.cursor = tool === "fill" ? "cell" : "crosshair";
    }
    paint();

    // Keyboard while drawing (not while typing the plaque): Ctrl+Z undo, Ctrl+Y / Ctrl+Shift+Z redo,
    // B pen, E eraser, F bucket, 1-3 pen sizes.
    document.addEventListener("keydown", e => {
      if (!enabled || e.target.closest && e.target.closest("input, textarea, [contenteditable]")) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); doRedo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); doUndo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = { b: "pen", p: "pen", e: "eraser", f: "fill", g: "fill" }[k];
      if (t) { tool = t; paint(); return; }
      if (k >= "1" && k <= String(SIZES.length)) { width = SIZES[+k - 1][0]; if (tool === "fill") tool = "pen"; paint(); }
    });

    // The plaque: a short line that hangs under your picture. Sent a moment after you stop typing (and when the
    // box loses focus). The server says what's actually on it (me.plaque), shown next to the box.
    const plaqueInput = h("input", { type: "text", class: "fg-plaque-input", maxlength: PLAQUE_LIMIT,
      placeholder: "Plaque (optional): Study in blue", "aria-label": "The plaque under your picture", autocomplete: "off" });
    const plaqueNote = h("small", { class: "muted fg-plaque-note" });
    let plaqueTimer = 0, plaqueSent = "";
    function sendPlaque() {
      clearTimeout(plaqueTimer);
      const text = plaqueInput.value.trim();
      if (!enabled || text === plaqueSent || !last) return;
      plaqueSent = text;
      last.ui.send("plaque", { text });
    }
    plaqueInput.addEventListener("input", () => { clearTimeout(plaqueTimer); plaqueTimer = setTimeout(sendPlaque, 800); });
    plaqueInput.addEventListener("change", sendPlaque);
    plaqueInput.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); sendPlaque(); plaqueInput.blur(); } });
    const plaqueRow = h("label", { class: "fg-plaque-row" }, plaqueInput, plaqueNote);

    const box = h("div", { class: "fg-easel" },
      h("div", { class: "fg-sheet" }, canvas),
      h("div", { class: "fg-tools" },
        h("div", { class: "fg-toolset" }, tools),
        h("div", { class: "fg-swatches" }, swatches), h("div", { class: "fg-sizes" }, sizes), undo, redoBtn, clear),
      plaqueRow);

    return {
      box,
      get strokes() { return strokes; },
      // Called by render(): a new round (or a new game) gets a clean sheet; drawing only works while it's allowed.
      use(key, on, plaques = false, mine = null) {
        if (key !== roundKey) {
          roundKey = key;
          strokes = []; redo = []; current = null; changed = changedSinceDone = false;
          pad.set(strokes);
          plaqueInput.value = ""; plaqueSent = "";
        }
        enabled = on;
        box.classList.toggle("off", !on);
        // The plaque row: only when plaques are on. The note says what the server has hung (it may have refused).
        plaqueRow.hidden = !plaques;
        plaqueNote.textContent = mine ? `On your plaque: "${mine}"` : "";
      },
      // Send the plaque now if it was typed but not sent yet (called just before the drawing is hung).
      flushPlaque: sendPlaque,
      // The timers below ask these, then reset them once they've sent the drawing.
      takeChanged() { const c = changed; changed = false; return c; },
      takeChangedSinceDone() { const c = changedSinceDone; changedSinceDone = false; changed = false; return c; },
      get changedSinceDone() { return changedSinceDone; },
    };
  })();

  // ---- Uploads between server updates ------------------------------------------------------------------------
  // Every few seconds: send the drawing so far (a "draft"). It's what the forger's peek shows, and what gets hung if
  // the clock runs out before you press "Hang it". In the last two seconds, hang it for you if you've drawn more.
  let lastDraftAt = 0;
  setInterval(() => {
    if (!last) return;
    const { s, ui } = last;
    if (!s.started || s.over || s.phase !== "draw") return;
    const left = s.remaining == null ? 99 : s.remaining - (Date.now() - last.at) / 1000;
    // The host's timed lines: the forger's peek at halfway, and a hurry-up near the end.
    if (s.pub.peek && s.clock && left <= s.clock / 2 && left > 12 && !saidThisRound.has("peek")) { saidThisRound.add("peek"); voice.say("peek"); }
    if (left <= 10 && left > 3 && !saidThisRound.has("hurry")) { saidThisRound.add("hurry"); voice.say("hurry"); }
    if (ui.watching) return;
    if (left < 3) easel.flushPlaque();
    if (left < 2 && easel.strokes.length && easel.changedSinceDone) {
      easel.takeChangedSinceDone();
      ui.send("done", { strokes: easel.strokes });
      return;
    }
    if (Date.now() - lastDraftAt > DRAFT_EVERY && easel.takeChanged()) {
      lastDraftAt = Date.now();
      ui.send("draft", { strokes: easel.strokes });
    }
  }, 500);

  // ==================================================================================================================
  // Full-size view: tap any framed drawing to see it big (the gallery is small on a phone, and "look closely" is the
  // whole game when there's no shared TV). It lives on <body>, outside the board kit.js rebuilds, so updates from
  // other players don't close it; it closes itself when the game moves to a new moment (see render()).
  // ==================================================================================================================
  const zoom = (() => {
    let box = null;
    function close() {
      if (box) box.remove();
      box = null;
      document.removeEventListener("keydown", onKey);
    }
    function onKey(e) { if (e.key === "Escape") close(); }
    // open(strokes, caption, plaque, file): caption = "Drawing by Sam", file = the name a saved picture gets.
    // "Watch it drawn" draws it again stroke by stroke (handy for spotting a forger who copied the peek, or
    // drew the first thing that fit the theme and then changed their mind). "Save picture" downloads a PNG.
    function open(strokes, caption, plaque, file) {
      close();
      const h = AceKit.h;
      const canvas = h("canvas", { width: AcePad.W, height: AcePad.H, "aria-label": caption });
      const pad = AcePad.make(canvas);
      pad.set(strokes);
      const stop = e => e.stopPropagation();           // buttons don't close the view
      const watch = h("button", { type: "button", class: "btn", onclick: e => {
        stop(e);
        watch.disabled = true;
        pad.replay(strokes, REPLAY_MS, () => { watch.disabled = false; });
      } }, "Watch it drawn");
      const save = h("button", { type: "button", class: "btn", onclick: e => {
        stop(e);
        const a = document.createElement("a");
        a.href = AcePad.picture(strokes, AcePad.W);
        a.download = (file || "forgery") + ".png";
        document.body.appendChild(a); a.click(); a.remove();
      } }, "Save picture");
      box = h("div", { class: "fg-zoom", role: "dialog", "aria-label": caption, onclick: () => { pad.stop(); close(); } },
        h("figure", {},
          h("div", { class: "fg-paper" }, canvas),
          h("figcaption", {},
            h("span", {}, caption, plaque ? h("i", { class: "fg-zoom-plaque" }, ` "${plaque}"`) : null),
            h("span", { class: "fg-zoom-tools" }, watch, save, h("small", {}, "Tap anywhere else to close")))));
      document.body.appendChild(box);
      document.addEventListener("keydown", onKey);
    }
    return { open, close };
  })();
  let zoomMoment = null;           // the moment the zoom was opened in; a new moment closes it

  // ---- Your vote in this round (picked on the page, sent with "Lock in") --------------------------------------
  // Kept outside render() so a redraw doesn't forget what you tapped. A new round starts with no picks.
  let pick = { key: null, suspect: null, star: null };

  // ==================================================================================================================
  // render(): the whole view for one moment
  // ==================================================================================================================
  AceKit.start({
    game: "forgery",
    render(s, ui) {
      const { h, pub } = ui;
      last = { s, ui, at: Date.now() };
      hostFor(s);
      // A new phase or round closes any drawing that's open full size (it would cover the new buttons).
      const moment = !s.started ? "lobby" : s.over ? "over" : `${s.round}:${s.phase}`;
      if (moment !== zoomMoment) { zoomMoment = moment; zoom.close(); }
      const voiceBtn = h("button", { type: "button", class: "btn fg-voice", title: "The host's voice",
        onclick: e => { voice.toggle(); e.currentTarget.textContent = voice.on ? "Host voice: on" : "Host voice: off"; } },
      voice.on ? "Host voice: on" : "Host voice: off");
      if (!s.started) {
        easel.use(null, false);
        return h("div", { class: "fg-lobby" },
          h("p", { class: "muted" }, "Take a seat (4 or more, or fill with bots). Everyone plays on their own screen, so it works over Discord "
            + "with no TV: the gallery goes up on every screen at the vote. A shared TV can join without a seat as an "
            + "extra gallery wall if you're in one room."),
          h("div", { class: "fg-actions" },
            h("button", { type: "button", class: "btn primary", onclick: () => voice.howTo() }, "Hear how to play"), voiceBtn));
      }
      const roundKey = (s.over ? "over" : "r") + s.round + "-" + (s.seats || []).join(",");
      easel.use(roundKey, s.phase === "draw" && !ui.watching && !s.over, !!pub.plaques && !ui.watching, (ui.me || {}).plaque);
      if (pick.key !== roundKey) pick = { key: roundKey, suspect: null, star: null };

      // Top of every screen: the round, the theme and the clock.
      const head = h("header", { class: "fg-head" },
        h("span", { class: "ace-eyebrow" }, s.over ? "The show is over" : `Round ${s.round} of ${pub.rounds}`),
        h("h2", {}, h("small", {}, "Theme"), pub.theme || ""),
        ui.clock(),
        voiceBtn);

      if (s.over) return h("div", { class: "kit-board fg-board" }, ui.scores(), album(s, ui));
      if (s.phase === "draw") return h("div", { class: "kit-board fg-board" }, head, drawView(s, ui), ui.waiting(), ui.scores());
      if (s.phase === "vote") return h("div", { class: "kit-board fg-board" }, head, voteView(s, ui), ui.waiting(), ui.scores());
      if (s.phase === "guess") return h("div", { class: "kit-board fg-board" }, head, unmaskView(s, ui), guessView(s, ui), ui.scores());
      return h("div", { class: "kit-board fg-board" }, head, revealView(s, ui), ui.scores());
    },
  });

  // ---- Drawing ---------------------------------------------------------------------------------------------------
  function drawView(s, ui) {
    const { h, me, pub } = ui;
    if (ui.watching) {
      // The gallery wall while everyone draws: only who's done. Nothing about the title.
      const done = s.answered.length, total = s.seats.length - s.out.length;
      return h("section", { class: "fg-wall" },
        h("p", { class: "fg-big" }, `${done} of ${total} pictures hung`),
        h("p", { class: "muted" }, pub.forgers_each > 1
          ? "Two of the artists are forgers. They only know the theme."
          : "One of the artists is a forger. They only know the theme."));
    }
    const forger = me.role === "forger";
    const card = forger
      ? h("div", { class: "fg-role forger" },
        h("small", {}, "You're the forger"),
        h("b", {}, "You don't know the title."),
        h("p", {}, `Fake a picture that fits "${pub.theme}" and blend in.`),
        pub.peek ? h("p", { class: "muted" }, me.peek ? "" : "Halfway through you'll get a peek at someone's drawing.") : null)
      : h("div", { class: "fg-role" },
        h("small", {}, "The title"),
        h("b", {}, me.title || "?"),
        h("p", { class: "muted" }, "Prove you know it, but don't make it easy for the forger."));
    // The forger's peek: one artist's drawing as it was halfway through.
    const peek = forger && me.peek
      ? h("figure", { class: "fg-peek" },
        h("img", { alt: "", src: AcePad.picture(me.peek.strokes, 320) }),
        h("figcaption", {}, me.peek.strokes.length ? `Peek: ${ui.name(me.peek.seat)}'s drawing so far` : `${ui.name(me.peek.seat)} hadn't drawn anything yet`))
      : null;
    const hung = s.myAnswer != null;
    // How many are hung (a count only: nobody sees another drawing until the vote, apart from the forger's peek).
    const count = s.answered.length, total = s.seats.length - s.out.length;
    return h("section", { class: "fg-draw" },
      h("div", { class: "fg-side" }, card, peek),
      h("div", { class: "fg-main" },
        easel.box,
        h("div", { class: "fg-actions" },
          h("button", { type: "button", class: "btn primary big", onclick: () => {
            if (!easel.strokes.length) return;
            easel.takeChangedSinceDone();
            ui.send("done", { strokes: easel.strokes });
          } }, hung ? "Hang it again" : "Hang it"),
          hung ? h("span", { class: "fg-ok" }, "Hung on the wall. You can keep drawing and hang it again.") : null,
          h("span", { class: "muted fg-count" }, `${count} of ${total} hung. The drawings go up when everyone's done or the clock runs out.`))));
  }

  // ---- One framed drawing ---------------------------------------------------------------------------------------
  // opts: { size, tags: [elements under the name], cls, children: [buttons ...] }
  function frame(ui, g, opts = {}) {
    const { h } = ui;
    return h("figure", { class: "fg-frame " + (opts.cls || "") },
      // The paper is a button: tap it to see the drawing full size.
      h("button", { type: "button", class: "fg-paper", title: "See it full size",
        onclick: () => zoom.open(g.strokes, "Drawing by " + ui.name(g.seat), g.plaque,
          "forgery " + (opts.file || "") + ui.name(g.seat)) },
      h("img", { alt: "Drawing by " + ui.name(g.seat), src: AcePad.picture(g.strokes, opts.size || 360) })),
      g.plaque ? h("p", { class: "fg-plaque" }, g.plaque) : null,
      h("figcaption", {}, h("b", {}, ui.name(g.seat)), opts.tags || null),
      opts.children || null);
  }

  // ---- Voting ----------------------------------------------------------------------------------------------------
  function voteView(s, ui) {
    const { h, pub } = ui;
    const gallery = pub.gallery || [];
    const voted = s.myAnswer && typeof s.myAnswer === "object";
    if (voted && pick.suspect == null) { pick.suspect = s.myAnswer.suspect; pick.star = s.myAnswer.star; }
    const wall = h("div", { class: "fg-gallery" }, gallery.map(g => {
      const mine = g.seat === ui.seat;
      const cls = [mine && "mine", pick.suspect === g.seat && "accused", pick.star === g.seat && "starred"].filter(Boolean).join(" ");
      const el = frame(ui, g, {
        cls,
        tags: mine ? h("small", {}, "Yours") : null,
        children: ui.watching || mine ? null : h("div", { class: "fg-picks" },
          h("button", { type: "button", class: "fg-pick accuse", onclick: () => { pick.suspect = g.seat; mark(); } }, "Forger?"),
          h("button", { type: "button", class: "fg-pick star", title: "Star it", onclick: () => {
            pick.star = pick.star === g.seat ? null : g.seat; mark();
          } }, "★")),
      });
      el.dataset.seat = g.seat;
      return el;
    }));
    // Taps only change the classes here; nothing is sent until "Lock in".
    function mark() {
      for (const f of wall.children) {
        const seat = +f.dataset.seat;
        f.classList.toggle("accused", pick.suspect === seat);
        f.classList.toggle("starred", pick.star === seat);
      }
      lock.disabled = pick.suspect == null;
    }
    const lock = h("button", { type: "button", class: "btn primary big", disabled: pick.suspect == null,
      onclick: () => ui.send("vote", { suspect: pick.suspect, star: pick.star }) }, voted ? "Change my vote" : "Lock in");
    return h("section", { class: "fg-vote" },
      h("p", { class: "fg-hint" }, ui.watching
        ? "Everyone's looking for the forger."
        : "Tap a drawing to see it full size. Tap Forger? on the one you suspect, and ★ your favourite. Then lock it in."),
      wall,
      ui.watching ? null : h("div", { class: "fg-actions" }, lock,
        voted ? h("span", { class: "fg-ok" }, "Vote in. You can change it until the clock runs out.") : null));
  }

  // ---- The unmasking (shown during the forger's guess) ------------------------------------------------------
  function unmaskView(s, ui) {
    const { h, pub } = ui;
    const u = pub.unmask;
    if (!u) return null;
    const peekOf = f => (u.peeked || []).find(p => p.forger === f);
    const banner = u.forgers.map(f => {
      const caught = u.caught.includes(f);
      const pk = peekOf(f);
      return h("div", { class: "fg-unmask " + (caught ? "caught" : "free") },
        h("b", {}, f === ui.seat ? "You were the forger" : `${ui.name(f)} was the forger`),
        h("span", {}, caught ? `Caught with ${u.accused[f]} vote${u.accused[f] === 1 ? "" : "s"}.` : "Got away with it. +3"),
        pk && pk.seat != null ? h("small", { class: "fg-peeked" }, `Peeked at ${pk.seat === ui.seat ? "your" : ui.name(pk.seat) + "'s"} drawing`) : null);
    });
    // Who voted for who: under each picture, the names of the people who called it the forgery.
    const votersOf = {};
    for (const v of u.votes || []) (votersOf[v.suspect] ||= []).push(v.voter === ui.seat ? "you" : ui.name(v.voter));
    const gallery = h("div", { class: "fg-gallery small" }, (pub.gallery || []).map(g => frame(ui, g, {
      size: 240,
      file: `round ${s.round} `,
      cls: u.forgers.includes(g.seat) ? "fake" : "",
      tags: h("small", {}, `${u.accused[g.seat]} vote${u.accused[g.seat] === 1 ? "" : "s"}` + (u.stars[g.seat] ? ` · ${"★".repeat(u.stars[g.seat])}` : "")),
      children: votersOf[g.seat] ? h("p", { class: "fg-voters" }, "Called it: " + votersOf[g.seat].join(", ")) : null,
    })));
    return h("section", { class: "fg-unmasked" }, banner, gallery);
  }

  // ---- The forger names the title -------------------------------------------------------------------------
  function guessView(s, ui) {
    const { h, pub } = ui;
    const forgers = (pub.unmask && pub.unmask.forgers) || [];
    const titles = pub.titles || [];
    const iForge = forgers.includes(ui.seat);
    if (iForge && s.myAnswer == null) {
      return h("section", { class: "fg-guess" },
        h("p", { class: "fg-hint" }, "Which title was everyone drawing? +2 if you're right."),
        ui.choices(titles.map(t => ({ label: t, value: t })), "name", "title"));
    }
    return h("section", { class: "fg-guess" },
      h("p", { class: "fg-hint" }, iForge ? `You picked "${s.myAnswer}". Waiting for the other forger.`
        : `${forgers.map(ui.name).join(" and ")} ${forgers.length > 1 ? "are" : "is"} trying to name the title.`),
      h("ul", { class: "fg-titles" }, titles.map(t => h("li", {}, t))));
  }

  // ---- The reveal -----------------------------------------------------------------------------------------------
  function revealView(s, ui) {
    const { h, pub } = ui;
    const r = pub.reveal;
    if (!r) return null;
    const gains = r.gain.map((g, i) => [i, g]).filter(([, g]) => g > 0).sort((a, b) => b[1] - a[1]);
    return h("section", { class: "fg-reveal" },
      h("div", { class: "fg-title" }, h("small", {}, "The title was"), h("b", {}, r.title)),
      h("ul", { class: "fg-forger-picks" }, r.picks.map(p => h("li", { class: p.right ? "right" : "wrong" },
        h("b", {}, ui.name(p.seat)),
        p.pick ? ` guessed "${p.pick}"` : " didn't guess",
        h("span", {}, p.right ? "Right! +2" : "Wrong")))),
      gains.length ? h("ul", { class: "fg-gains" }, gains.map(([i, g]) => h("li", {}, h("span", {}, ui.name(i)), h("b", {}, "+" + g)))) : null,
      unmaskView(s, ui));
  }

  // ---- End of the game: every round's gallery -------------------------------------------------------------------
  function album(s, ui) {
    const { h } = ui;
    const history = s.history || [];
    if (!history.length) return null;
    // The awards: Master Forger, Sharpest Eye, Gallery Favourite (only the ones somebody earned).
    const awards = (ui.pub.awards || []).map(a => h("div", { class: "fg-award " + a.key },
      h("small", {}, a.title),
      h("b", {}, a.seats.map(ui.name).join(" & ")),
      h("span", {}, `${a.value} ${a.what}`)));
    return h("section", { class: "fg-album" },
      awards.length ? h("div", { class: "fg-awards" }, awards) : null,
      h("h3", {}, "The whole show"),
      history.map(r => h("article", { class: "fg-room" },
        h("header", {},
          h("span", { class: "ace-eyebrow" }, `Round ${r.round} · ${r.theme}`),
          h("b", {}, r.title),
          h("small", {}, r.forgers.map(f => `${ui.name(f)} forged it (${r.caught.includes(f) ? "caught" : "got away"}`
            + `${(r.picks.find(p => p.seat === f) || {}).right ? ", named the title" : ""})`).join(" · "))),
        h("div", { class: "fg-gallery small" }, r.gallery.map(g => frame(ui, g, {
          size: 240,
          file: `${r.title} `,
          cls: r.forgers.includes(g.seat) ? "fake" : "",
          tags: r.stars[g.seat] ? h("small", {}, "★".repeat(r.stars[g.seat])) : null,
        }))))));
  }
})();
