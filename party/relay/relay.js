// ACE Relay, online. The server (server/games/relay.py) runs the chains: everyone writes a prompt, then each
// step everyone draws the text they were handed, or guesses the drawing they were handed, at the same time.
// Pen strokes and typed answers go to the server as small "live" messages and are kept there as your draft,
// so a reload puts your half-done drawing back, and whatever you have when the clock runs out counts.
// After the last step the chains are played back one by one, drawings redrawn stroke by stroke.
//
// Modes (state.mode, picked in the lobby) change the steps (the server decides; see kind_of in relay.py):
//   classic    write, draw, guess, draw...
//   secret     the same, but your own lines and letters are hidden while you work (body.rl-secret, page only)
//   animation  Flipbook: write a theme, then each step draws the next frame over a faint copy of the last one
//              (the #onion canvas); the playback and album play the frames as a looping animation
//   copycat    after the first drawing, each step sees the drawing for a few seconds ("peek"), then copies it
//              from memory; the last step guesses
// During the playback everyone can heart the step on screen and send emoji reactions that float up on every
// screen. The end has awards, the moment of the game, and the album (Save as image / Save GIF).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const COLOURS = ["#000000", "#ffffff", "#7f7f7f", "#c4c4c4", "#e5484d", "#f76b15", "#ffc53d", "#46a758",
                   "#12a594", "#3e63dd", "#8e4ec6", "#d6409f", "#8d5a3b", "#f5d0b5"];
  const SIZES = [4, 10, 22, 40];
  const ICON = {
    pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
    eraser: '<path d="M8 20h12"/><path d="M4 16l9-9 6 6-6 6H8z"/><path d="M9 11l6 6"/>',
    fill: '<path d="M5 11l7-7 7 7-7 7z"/><path d="M19 15c1 1.5 2 2.6 2 3.6a2 2 0 0 1-4 0c0-1 1-2.1 2-3.6z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    clear: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    line: '<path d="M5 19L19 5"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
    solid: '<rect x="4" y="6" width="16" height="12" rx="1" fill="currentColor"/>',
  };
  ICON.redo = '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>';
  ICON.pick = '<path d="M14 4l6 6-2 2-6-6z"/><path d="M13 7l-8 8v4h4l8-8"/>';
  ICON.onion = '<rect x="3" y="7" width="12" height="12" rx="1"/><rect x="9" y="3" width="12" height="12" rx="1" stroke-dasharray="2 2"/>';
  const SHAPE_TOOLS = ["line", "rect", "ellipse"];
  const REACTS = ["😂", "😮", "🔥", "💀", "👏", "😭"];   // same list as REACTS in relay.py
  const FLIP_MS = 220;                                   // Flipbook: how long each frame shows in the animation
  let solid = false;
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PENCIL = `<svg class="pencil" viewBox="0 0 64 64" aria-hidden="true"><path d="M14 50l4-14 28-28 10 10-28 28z" fill="#ffc53d"/><path d="M46 8l10 10 4-4a3 3 0 0 0 0-4l-6-6a3 3 0 0 0-4 0z" fill="#ff8fa3"/><path d="M42 12l10 10" stroke="#8d8d8d" stroke-width="4"/><path d="M14 50l4-14 10 10z" fill="#f5d0b5"/><path d="M14 50l1.6-5.6 4 4z" fill="#2a2140"/></svg>`;

  let api = null, send = null, socket = null, state = null;
  const pad = AcePad.make($("pad"));
  let strokes = [], tool = "pen", colour = "#000000", size = 10;
  let undone = [];                      // strokes taken back with Undo, newest last (Redo puts them back)
  let onionOn = true;                   // Flipbook: show the frame before (button / N key)
  let workKey = "", deadline = 0, phaseTotal = 1, timer = 0, lastSecond = null, prevPhase = null, prevKey = "";
  let showKey = "", albumChain = 0, albumSteps = null, albumFor = "";

  // Ask the server something that doesn't change the room (my draft, an idea, the album).
  function ask(type, extra = {}) {
    return new Promise(resolve => {
      if (!socket) return resolve(null);
      socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => resolve(err || !res || res.error ? null : res));
    });
  }
  const live = m => socket && socket.connected && socket.emit("live", m);

  // ---- The pen (only while it's my turn to draw) ---------------------------------------------------
  const DRAWING = ["draw", "copy", "frame"];          // steps that are a drawing (the rest are typed)
  const isDrawing = kind => DRAWING.includes(kind);
  // Copycat: while the drawing to copy is still on screen, the pen is off.
  let peekUntil = 0;
  const peeking = () => Date.now() < peekUntil;
  const iDraw = () => !!(state && state.phase === "play" && isDrawing(state.kind) && state.task && !state.task.done &&
    !state.over && !peeking());
  let down = false, queue = [], flushTimer = 0;
  const canvas = $("pad");
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(1000, (e.clientX - r.left) * 1000 / r.width))),
            Math.round(Math.max(0, Math.min(750, (e.clientY - r.top) * 750 / r.height)))];
  }
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    if (queue.length) { live({ k: "pts", p: queue }); queue = []; }
  }
  let shapeFrom = null, shapeBase = null;
  const shapeStroke = (x, y) => ({ c: colour, w: size, sh: (solid && tool !== "line" ? "f" : "") + tool, p: [shapeFrom[0], shapeFrom[1], x, y] });
  canvas.addEventListener("pointerdown", e => {
    if (!iDraw()) return;
    e.preventDefault();
    const [x, y] = point(e);
    if (tool === "pick" || e.altKey) {                // eyedropper: take the colour under the pen
      const d = pad.ctx.getImageData(Math.min(999, x), Math.min(749, y), 1, 1).data;
      colour = "#" + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, "0")).join("");
      if (tool === "pick" || tool === "eraser") tool = "pen";
      paintTools();
      return;
    }
    undone = [];                                      // a new line: nothing left to redo
    if (SHAPE_TOOLS.includes(tool)) {                 // drag out a shape; it's saved when you let go
      shapeFrom = [x, y];
      shapeBase = pad.ctx.getImageData(0, 0, 1000, 750);
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (tool === "fill") {
      const st = { c: colour, fill: true, p: [x, y] };
      strokes.push(st);
      pad.add(st);
      live({ k: "fill", c: colour, x, y });
      return;
    }
    down = true;
    canvas.setPointerCapture(e.pointerId);
    const st = { c: tool === "eraser" ? "#ffffff" : colour, w: size, p: [x, y] };
    strokes.push(st);
    pad.add(st);
    live({ k: "start", c: st.c, w: st.w, x, y });
  });
  canvas.addEventListener("pointermove", e => {
    if (shapeFrom && iDraw()) {
      const [x, y] = point(e);
      pad.ctx.putImageData(shapeBase, 0, 0);
      pad.shape(shapeStroke(x, y));
      return;
    }
    if (!down || !iDraw()) return;
    const st = strokes[strokes.length - 1];
    const n = st.p.length;
    // The browser groups fast pen movement into one event; getCoalescedEvents gives every point in between, so
    // quick curves stay round instead of turning into a few straight bits.
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    for (const ev of evs) {
      const [x, y] = point(ev);
      const m = st.p.length;
      if (Math.abs(st.p[m - 2] - x) + Math.abs(st.p[m - 1] - y) < 3) continue;
      st.p.push(x, y);
      queue.push(x, y);
    }
    if (st.p.length === n) return;
    pad.extend(st, n);
    if (queue.length >= 300) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 60);
  });
  // Invisible ink: the lines are hidden, so show a dot where the pen is (or you'd be drawing blind and lost).
  canvas.addEventListener("pointermove", e => {
    const dot = $("inkDot");
    if (dot.hidden) return;
    const r = canvas.getBoundingClientRect();
    dot.style.left = (e.clientX - r.left) + "px";
    dot.style.top = (e.clientY - r.top) + "px";
  });
  const lift = e => {
    if (shapeFrom) {
      const [x, y] = e && e.type === "pointerup" ? point(e) : shapeFrom;
      pad.ctx.putImageData(shapeBase, 0, 0);
      const st = shapeStroke(x, y);
      shapeFrom = shapeBase = null;
      if (Math.abs(st.p[2] - st.p[0]) + Math.abs(st.p[3] - st.p[1]) < 4 || !iDraw()) return;
      strokes.push(st);
      pad.shape(st);
      live({ k: "shape", c: st.c, w: st.w, sh: st.sh, p: st.p });
      return;
    }
    if (down) { down = false; flush(); }
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);

  function buildTools() {
    const box = $("tools");
    box.innerHTML = `
      <div class="swatches">${COLOURS.map(c => `<button type="button" class="sw" data-c="${c}" style="--c:${c}" aria-label="Colour ${c}"></button>`).join("")}
        <label class="sw any" title="Any colour" aria-label="Any colour"><input id="anyColour" type="color" value="#3e63dd"></label></div>
      <span class="tool-sep"></span>
      <div class="sizes">${SIZES.map(w => `<button type="button" class="sz" data-w="${w}" aria-label="Size ${w}"><i style="--w:${Math.max(5, Math.min(26, w * .65))}px"></i></button>`).join("")}</div>
      <span class="tool-sep"></span>
      <div class="tool-btns">
        <button type="button" class="tb" data-t="pen" title="Pen (B)" aria-label="Pen">${svg(ICON.pen)}</button>
        <button type="button" class="tb" data-t="eraser" title="Eraser (E)" aria-label="Eraser">${svg(ICON.eraser)}</button>
        <button type="button" class="tb" data-t="fill" title="Paint bucket (F)" aria-label="Paint bucket">${svg(ICON.fill)}</button>
        <button type="button" class="tb" data-t="pick" title="Pick a colour from the drawing (I, or Alt+click)" aria-label="Pick a colour">${svg(ICON.pick)}</button>
      </div>
      <span class="tool-sep"></span>
      <div class="tool-btns">
        <button type="button" class="tb" data-t="line" title="Straight line (L)" aria-label="Straight line">${svg(ICON.line)}</button>
        <button type="button" class="tb" data-t="rect" title="Box (R)" aria-label="Box">${svg(ICON.rect)}</button>
        <button type="button" class="tb" data-t="ellipse" title="Circle (O)" aria-label="Circle">${svg(ICON.ellipse)}</button>
        <button type="button" class="tb" id="solidBtn" title="Solid boxes and circles" aria-label="Solid boxes and circles" aria-pressed="false">${svg(ICON.solid)}</button>
      </div>
      <span class="tool-sep"></span>
      <div class="tool-btns">
        <button type="button" class="tb" id="undoBtn" title="Undo (Ctrl+Z)" aria-label="Undo">${svg(ICON.undo)}</button>
        <button type="button" class="tb" id="redoBtn" title="Redo (Ctrl+Y)" aria-label="Redo">${svg(ICON.redo)}</button>
        <button type="button" class="tb" id="clearBtn" title="Clear" aria-label="Clear">${svg(ICON.clear)}</button>
        <button type="button" class="tb" id="onionBtn" title="Show the frame before (N)" aria-label="Show the frame before" aria-pressed="true" hidden>${svg(ICON.onion)}</button>
      </div>
      <button type="button" class="btn primary done-draw" id="drawDone">${svg(ICON.check)} Done</button>`;
    box.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b || !iDraw()) return;
      if (b.id === "drawDone") {
        if (!strokes.length) { api.error("Draw something first."); return; }
        flush();
        send("submit");
        return;
      }
      if (b.dataset.c) { colour = b.dataset.c; if (tool === "eraser") tool = "pen"; }
      else if (b.dataset.w) size = +b.dataset.w;
      else if (b.dataset.t) tool = b.dataset.t;
      else if (b.id === "solidBtn") { solid = !solid; if (!["rect", "ellipse"].includes(tool)) tool = "rect"; }
      else if (b.id === "undoBtn") undo();
      else if (b.id === "redoBtn") redo();
      else if (b.id === "clearBtn" && strokes.length) { undone = []; strokes = []; pad.set(strokes); live({ k: "clear" }); }
      else if (b.id === "onionBtn") { onionOn = !onionOn; $("onion").hidden = !onionOn; }
      paintTools();
    });
    $("anyColour").addEventListener("input", e => { colour = e.target.value.toLowerCase(); if (tool === "eraser" || tool === "pick") tool = "pen"; paintTools(); });
    paintTools();
  }

  // Undo / redo. Undo is the server's own "undo" (drops the last stroke); redo sends the stroke again the way it
  // was drawn (pen down + its points in batches, a shape, or a fill), so the server's copy stays the same as ours.
  function undo() {
    if (!strokes.length) return;
    undone.push(strokes.pop());
    pad.set(strokes);
    live({ k: "undo" });
  }
  function redo() {
    const st = undone.pop();
    if (!st) return;
    strokes.push(st);
    pad.set(strokes);
    if (st.fill) live({ k: "fill", c: st.c, x: st.p[0], y: st.p[1] });
    else if (st.sh) live({ k: "shape", c: st.c, w: st.w, sh: st.sh, p: st.p });
    else {
      live({ k: "start", c: st.c, w: st.w, x: st.p[0], y: st.p[1] });
      for (let i = 2; i < st.p.length; i += 300) live({ k: "pts", p: st.p.slice(i, i + 300) });
    }
  }
  function paintTools() {
    document.querySelectorAll(".sw[data-c]").forEach(b => b.classList.toggle("on", b.dataset.c === colour && tool !== "eraser"));
    const any = document.querySelector(".sw.any");      // a colour that isn't a swatch: the "any colour" button shows it
    if (any) {
      const custom = !COLOURS.includes(colour);
      any.classList.toggle("on", custom && tool !== "eraser");
      if (custom) any.style.setProperty("--c", colour);
    }
    const ob = $("onionBtn");
    if (ob) { ob.classList.toggle("on", onionOn); ob.setAttribute("aria-pressed", String(onionOn)); }
    document.querySelectorAll(".sz").forEach(b => {
      b.classList.toggle("on", +b.dataset.w === size);
      b.style.setProperty("--dot", tool === "eraser" || colour === "#000000" ? "var(--text)" : colour);
    });
    document.querySelectorAll(".tb[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === tool));
    const sb = $("solidBtn");
    if (sb) { sb.classList.toggle("on", solid); sb.setAttribute("aria-pressed", String(solid)); }
    canvas.style.cursor = iDraw() ? (tool === "fill" || tool === "pick" ? "cell" : "crosshair") : "default";
  }

  // Keyboard while drawing: Ctrl+Z undo, Ctrl+Y / Ctrl+Shift+Z redo, B pen, E eraser, F bucket, I pick a colour,
  // L line, R box, O circle, 1-4 sizes, N the frame before (Flipbook).
  document.addEventListener("keydown", e => {
    if (!iDraw() || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); redo(); paintTools(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); undo(); paintTools(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === "n" && state.kind === "frame") { onionOn = !onionOn; $("onion").hidden = !onionOn; paintTools(); return; }
    const pick = { b: "pen", p: "pen", e: "eraser", f: "fill", g: "fill", i: "pick", l: "line", r: "rect", o: "ellipse", c: "ellipse" }[k];
    if (pick) { tool = pick; paintTools(); }
    else if (k.length === 1 && "1234".includes(k)) { size = SIZES[+k - 1]; paintTools(); }
  });

  // ---- Typed answers: saved as drafts as you type -------------------------------------------------------
  let typeTimer = 0;
  function typed(input) {
    clearTimeout(typeTimer);
    typeTimer = setTimeout(() => live({ k: "txt", t: input.value }), 250);
  }
  $("writeInput").addEventListener("input", e => typed(e.target));
  $("guessInput").addEventListener("input", e => typed(e.target));
  $("ideaBtn").addEventListener("click", async () => {
    const res = await ask("idea");
    if (!res || !res.idea) return;
    const input = $("writeInput");
    input.value = res.idea;
    input.classList.remove("pop"); void input.offsetWidth; input.classList.add("pop");
    typed(input);
    AceFX.sound("roll");
  });
  $("writeForm").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("writeInput").value.trim();
    if (!text) { api.error("Write something first, or roll an idea."); return; }
    clearTimeout(typeTimer);
    send("submit", { text });
  });
  $("guessForm").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("guessInput").value.trim();
    if (!text) { api.error("Have a guess first. Anything goes!"); return; }
    clearTimeout(typeTimer);
    send("submit", { text });
  });

  // ---- Clock ----------------------------------------------------------------------------------------
  function tickClock() {
    tickPeek();                                        // Copycat's countdown runs on the same 4-a-second timer
    const s = state, clock = $("rlClock");
    const on = s && s.started && !s.over && (s.phase === "play" || (s.phase === "show" && !s.manual && s.remaining));
    clock.classList.toggle("off", !on);
    if (!on) return;
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const secs = s.phase === "play" ? String(sec) : "";
    if ($("rlSecs").textContent !== secs) $("rlSecs").textContent = secs;
    clock.classList.toggle("low", s.phase === "play" && left < 10);
    clock.classList.toggle("mini", s.phase === "show");
    $("rlRing").style.strokeDashoffset = String(119.4 * (1 - Math.min(1, left / phaseTotal)));
    const mine = s.phase === "play" && s.task && !s.task.done;
    if (mine && left < 10 && left > 0 && sec !== lastSecond) AceFX.sound("tick");
    lastSecond = sec;
  }

  // ---- The relay line: everyone in seat order, ticked when done --------------------------------------
  function drawLine(s) {
    const box = $("rlLine");
    const people = s.started ? (s.people || []) : (s.players || []).filter(p => p.role === "player").map((p, i) => ({ seat: i, name: p.name, online: p.online }));
    const showing = s.phase === "show" && s.show ? s.show.steps[s.show.step] : null;
    const key = JSON.stringify([people, showing && showing.seat, s.mySeat]);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    people.forEach(p => {
      const li = document.createElement("li");
      li.className = (p.done ? "done " : "") + (p.online === false ? "away " : "") + (p.seat === s.mySeat && s.started ? "me " : "") +
        (showing && showing.seat === p.seat ? "on " : "");
      li.title = p.name + (p.done ? " is done" : p.online === false ? " is away" : "");
      const av = AceFX.avatar(p.name, p.seat, "sm");
      li.appendChild(av);
      if (p.done) { const t = document.createElement("i"); t.className = "tick"; t.innerHTML = svg(ICON.check); li.appendChild(t); }
      box.appendChild(li);
    });
  }

  // ---- Views ----------------------------------------------------------------------------------------
  const VIEWS = ["lobbyView", "writeView", "workView", "waitView", "showView", "doneView"];
  function view(id) { VIEWS.forEach(v => { $(v).hidden = v !== id; }); document.body.dataset.view = id; }

  function render(s) {
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    const key = `${s.started}/${s.phase}/${s.k}/${s.show ? s.show.chain + "." + s.show.step + (s.show.end ? "e" : "") : ""}`;
    if (key !== prevKey) {
      phaseTotal = s.phase === "play" ? (s.limit || s.remaining || 1) : Math.max(1, s.remaining || 1);
      prevKey = key;
    }
    document.body.classList.toggle("rl-live", !!(s.started && !s.over));
    document.body.classList.toggle("rl-over", !!(s.started && s.over));
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    drawLine(s);
    if (s.phase !== "play" || s.over) {               // only the play steps use these
      document.body.classList.remove("rl-secret");
      $("inkDot").hidden = true;
    }
    if (s.phase !== "show" || s.over) stopFlip();

    if (!s.started) lobby(s);
    else if (s.over) done(s);
    else if (s.phase === "play") play(s);
    else if (s.phase === "show") show(s);

    if (prevPhase !== s.phase && s.started && !s.over) {
      if (s.phase === "show") AceFX.sound("chime");
    }
    prevPhase = s.over ? "over" : s.phase;
    status(s);
    tickClock();
  }

  function status(s) {
    const seated = api.me.role === "player";
    if (!s.started) {
      api.status("Lobby", "Write it, draw it, guess it, pass it on.");
      api.hint(seated && s.isHost ? "" : seated ? "You've got a seat. Waiting for the leader to start." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status("That's a wrap", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another game." : "Waiting for the leader to start another game.");
    } else {
      // The plaque is hidden while playing (the head shows the step), but its words still drive the host's voice
      // lines (shared/hostlines.js, voice/lines.json "on" patterns) and the "Playback" title card.
      let main = "";
      if (s.phase === "play") main = kindTitle(s, s.kind);
      else if (s.phase === "show" && s.show) {
        const v = s.show.end && s.show.verdict && s.show.verdict.result;
        main = s.show.end ? (s.mode === "animation" ? "Flipbook time" : v === "made" ? "Made it!" : v === "close" ? "So close" : v === "lost" ? "Lost in the relay" : "")
          : s.show.chain === 0 && s.show.step === 0 ? "Playback" : "";
      }
      if (main) api.status(main, "");
      api.hint("");
    }
  }

  // Lobby: a little chain showing how it works.
  function lobby(s) {
    view("lobbyView");
    $("rlKicker").textContent = "Lobby";
    $("rlTitle").textContent = "ACE Relay";
    const box = $("lobbyView");
    if (box.dataset.built) return;
    box.dataset.built = "1";
    box.innerHTML = `
      <div class="how">
        <div class="how-step"><div class="mini-card">A goose robbing a bank</div><b>Write</b><small>Everyone writes a prompt</small></div>
        <div class="how-arrow">${svg('<path d="M4 12h14M13 6l6 6-6 6"/>')}</div>
        <div class="how-step"><div class="mini-paper"><canvas width="1000" height="750"></canvas></div><b>Draw</b><small>The next player draws it</small></div>
        <div class="how-arrow">${svg('<path d="M4 12h14M13 6l6 6-6 6"/>')}</div>
        <div class="how-step"><div class="mini-card guess">A duck at the post office?</div><b>Guess</b><small>The next one guesses it</small></div>
        <div class="how-arrow">${svg('<path d="M4 12h14M13 6l6 6-6 6"/>')}</div>
        <div class="how-step"><div class="mini-paper reel">${PENCIL}</div><b>Repeat</b><small>Draw the guess, and so on</small></div>
      </div>
      <p class="how-end">At the end, watch every chain play back and heart your favourites.</p>`;
    const demo = AcePad.make(box.querySelector("canvas"));
    demo.replay(GOOSE, 4500);
    setInterval(() => { if (!$("lobbyView").hidden) demo.replay(GOOSE, 4500); }, 9000);
  }

  // A doodle for the lobby: a goose with a bag of money.
  const GOOSE = (() => {
    const circle = (cx, cy, r, n = 24) => { const p = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; p.push(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r * .8)); } return p; };
    return [
      { c: "#000000", w: 10, p: circle(430, 470, 170, 36) },
      { c: "#ffffff", fill: true, p: [430, 470] },
      { c: "#000000", w: 10, p: [520, 360, 560, 260, 580, 170, 610, 140, 660, 140, 690, 170] },
      { c: "#000000", w: 10, p: [540, 380, 590, 280, 610, 200, 640, 185, 690, 170] },
      { c: "#f76b15", w: 14, p: [690, 170, 760, 180, 690, 195] },
      { c: "#000000", w: 14, p: [640, 160] },
      { c: "#f76b15", w: 10, p: [380, 600, 370, 680, 330, 690, 400, 690] },
      { c: "#f76b15", w: 10, p: [470, 600, 470, 680, 430, 690, 500, 690] },
      { c: "#46a758", w: 10, p: circle(780, 520, 90, 28) },
      { c: "#46a758", fill: true, p: [780, 520] },
      { c: "#ffc53d", w: 16, p: [760, 470, 800, 470, 760, 520, 800, 520, 760, 570, 800, 570] },
      { c: "#000000", w: 10, p: [250, 420, 330, 380, 300, 470] },
    ];
  })();

  // ---- Play: write, draw, guess, copy or the next frame ------------------------------------------------
  // What each step is called, in the head and in the waiting screen.
  const TITLES = {
    write: "Write a prompt", draw: "Draw it", guess: "Guess it", copy: "Copy it from memory", frame: "Draw the next frame",
  };
  const EVERYONE = {
    write: "The players are writing prompts", draw: "The players are drawing", guess: "The players are guessing",
    copy: "The players are copying from memory", frame: "The players are drawing the next frames",
  };
  const kindTitle = (s, kind) => s.mode === "animation" && kind === "write" ? "Pick a flipbook theme"
    : s.mode === "animation" && kind === "draw" ? "Draw the first frame" : TITLES[kind];

  function play(s) {
    const kind = s.kind, task = s.task;
    $("rlKicker").textContent = s.mode === "animation" && s.k ? `Frame ${s.k} of ${(s.len || s.n) - 1}` : `Step ${s.k + 1} of ${s.len || s.n}`;
    $("rlTitle").textContent = !task ? EVERYONE[kind].replace("The players are", "Everyone is")
      : task.done ? "Done! Waiting for the others" : kindTitle(s, kind);
    $("rlTitle").className = "rl-title " + (task && !task.done ? kind : "");
    // Invisible ink: hide my own lines and letters while I work (the CSS does the hiding).
    const secret = s.mode === "secret" && !!task && !task.done;
    document.body.classList.toggle("rl-secret", secret);
    $("inkDot").hidden = !(secret && isDrawing(kind));

    const wk = `${s.k}/${task ? task.chain : "w"}`;
    const fresh = wk !== workKey;
    if (fresh) {
      workKey = wk;
      strokes = [];
      undone = [];
      pad.set([]);
      tool = "pen";
      peekUntil = 0;
      $("peekNote").hidden = true;
      $("onion").hidden = true;
      $("writeInput").value = "";
      $("guessInput").value = "";
      if (task) {
        AceFX.sound("flip");
        restoreDraft(s.k);
      }
    }

    if (!task) { waiting(s, true); return; }
    if (task.done) { waiting(s, false); return; }

    if (kind === "write") {
      view("writeView");
      const form = $("writeForm");
      form.querySelector("h2").textContent = s.mode === "animation" ? "Pick something for a flipbook to show"
        : "Write something for the next person to draw";
      form.querySelector(".card-sub").textContent = s.mode === "animation"
        ? "Something that moves: a cat chasing a laser, a rocket taking off, a goose doing a backflip."
        : "Funny, weird, specific. The sillier, the better the chain.";
      if (fresh) setTimeout(() => $("writeInput").focus(), 60);
      return;
    }
    view("workView");
    const card = $("taskCard");
    const passed = what => { if (task.passed) card.insertAdjacentHTML("beforeend", `<span class="tc-note">The player before you left, so this ${what} comes from earlier in the chain</span>`); };
    $("onionBtn").hidden = kind !== "frame";
    if (isDrawing(kind)) {
      card.className = "task-card " + kind;
      if (kind === "copy") {
        card.innerHTML = `<span class="tc-kicker">Copy this</span><span class="tc-text">Remember it, then draw it again from memory</span>`;
        passed("drawing");
      } else {
        const kicker = kind === "frame" ? `Frame ${s.k} · the flipbook` : s.mode === "animation" ? "Frame 1 · the flipbook" : "Draw this";
        card.innerHTML = `<span class="tc-kicker"></span><span class="tc-text"></span>`;
        card.querySelector(".tc-kicker").textContent = kicker;
        card.querySelector(".tc-text").textContent = task.prompt;
        if (kind === "frame") card.insertAdjacentHTML("beforeend", `<span class="tc-note">The faint lines are the frame before: change it a little</span>`);
        passed(kind === "frame" ? "frame" : "prompt");
      }
      $("tools").hidden = false;
      $("guessForm").hidden = true;
      const note = $("padNote");
      note.hidden = true;
      if (fresh && kind === "frame") {                  // the frame before, faint on top
        AcePad.make($("onion")).set(task.strokes || []);
        $("onion").hidden = !onionOn;
      }
      if (fresh && kind === "copy") startPeek(task);
      if (fresh) paintTools();
    } else {
      card.className = "task-card guess";
      card.innerHTML = `<span class="tc-kicker">Guess it</span><span class="tc-text">What is this a drawing of?</span>`;
      $("tools").hidden = true;
      $("guessForm").hidden = false;
      passed("drawing");
      const note = $("padNote");
      note.hidden = !task.blank;
      note.innerHTML = task.blank ? `${PENCIL}<p>They didn't draw anything!</p><p class="small">Make something up</p>` : "";
      if (fresh) {
        pad.replay(task.strokes || [], 1600);
        setTimeout(() => $("guessInput").focus(), 60);
      }
    }
    paintTools();
  }

  // Copycat: show the drawing to copy for the peek (the server only sends it then), with a countdown, then wipe
  // the paper and hand over the pen. A reload after the peek gets nothing to look at, by design.
  function startPeek(task) {
    const card = $("taskCard");
    if (!(task.peek > 0)) return;
    peekUntil = Date.now() + task.peek * 1000;
    card.classList.add("peeking");
    if (task.blank) {
      const note = $("padNote");
      note.hidden = false;
      note.innerHTML = `${PENCIL}<p>They didn't draw anything!</p><p class="small">Make something up</p>`;
    } else {
      pad.set(task.strokes || []);
    }
    $("peekNote").hidden = false;
    tickPeek();
  }
  function tickPeek() {
    if (!peekUntil) return;
    const left = Math.ceil((peekUntil - Date.now()) / 1000);
    if (left > 0) { $("peekSecs").textContent = String(left); return; }
    peekUntil = 0;                                     // time's up: wipe it and draw
    $("peekNote").hidden = true;
    $("padNote").hidden = true;
    $("taskCard").classList.remove("peeking");
    pad.set(strokes);
    AceFX.sound("flip");
    paintTools();
  }

  async function restoreDraft(k) {
    const res = await ask("mine");
    const d = res && res.draft;
    if (!d || d.k !== k || !state || state.k !== k) return;
    if (isDrawing(state.kind) && d.strokes && d.strokes.length && !strokes.length && !peeking()) {
      strokes = d.strokes.map(st => ({ ...st, p: st.p.slice() }));
      pad.set(strokes);
    }
    if (d.text) {
      const input = state.kind === "write" ? $("writeInput") : $("guessInput");
      if (!input.value) input.value = d.text;
    }
    if (state.task && state.task.done) waiting(state, false);
  }

  // Waiting: after handing in, or watching.
  function waiting(s, watcher) {
    view("waitView");
    const box = $("waitView");
    const left = (s.people || []).filter(p => !p.done && p.online !== false);
    const doneN = (s.people || []).filter(p => p.done).length;
    const task = s.task;
    const sealed = s.mode === "secret";                // Invisible ink: your own work stays hidden till the playback
    let mine = "";
    if (task && sealed) mine = `<div class="mini-card wait-sealed">Sealed in invisible ink until the playback</div>`;
    else if (task && isDrawing(s.kind)) mine = `<div class="wait-pic"><img alt="Your drawing" src="${AcePad.picture(strokes.length ? strokes : [], 360)}"></div>`;
    else if (task && task.text) mine = `<div class="mini-card wait-text"></div>`;
    const what = isDrawing(s.kind) ? (s.kind === "frame" ? "frame" : "drawing") : s.kind === "write" ? "prompt" : "guess";
    box.innerHTML = `
      <div class="wait-card">
        ${watcher ? PENCIL : `<div class="wait-tick">${svg(ICON.check)}</div>`}
        <h2>${watcher ? EVERYONE[s.kind] : "Handed in!"}</h2>
        ${mine}
        <p class="wait-count">${doneN} of ${s.n} done</p>
        <p class="wait-who"></p>
        ${task ? `<button id="editBtn" class="btn" type="button">Change my ${what}</button>` : ""}
      </div>`;
    if (task && task.text && !sealed) box.querySelector(".wait-text").textContent = task.text;
    box.querySelector(".wait-who").textContent = left.length ? "Waiting for " + left.map(p => p.name).join(", ") : "Passing everything along…";
    const edit = $("editBtn");
    if (edit) edit.addEventListener("click", () => send("edit"));
  }

  // ---- Playback -----------------------------------------------------------------------------------------
  const VERB = { write: "wrote", draw: "drew", guess: "guessed", copy: "copied it", frame: "drew the next frame" };
  function card(step, big) {
    const d = document.createElement("div");
    if (isDrawing(step.kind)) {
      d.className = "show-pic" + (big ? " big" : "");
      d.innerHTML = `<div class="sheet"><canvas width="1000" height="750"></canvas>${step.skipped ? `<div class="pad-note"><p>${step.gone ? "Left the game" : "Nothing drawn"}</p></div>` : ""}</div>`;
    } else {
      d.className = "show-text " + step.kind + (big ? " big" : "") + (step.skipped ? " skipped" : "");
      d.innerHTML = `<span class="st-text"></span>`;
      d.querySelector(".st-text").textContent = step.gone ? "Left the game" : step.text;
    }
    const who = document.createElement("div");
    who.className = "show-who";
    who.appendChild(AceFX.avatar(step.name, step.seat, "sm"));
    const label = document.createElement("span");
    label.className = "sw-label";
    label.textContent = step.kind === "write" && step.auto ? `A random idea for ${step.name}` : `${step.name} ${VERB[step.kind] || "drew"}`;
    who.appendChild(label);
    d.prepend(who);
    return d;
  }

  // A Flipbook playing on a canvas: every frame in turn, looping, until stopFlip() (or another flipbook starts).
  // Blank frames (nobody drew) are left out so the animation doesn't blink white.
  let flipTimer = 0;
  function stopFlip() { clearInterval(flipTimer); flipTimer = 0; }
  function flipbook(canvas, steps) {
    stopFlip();
    const frames = steps.filter(st => isDrawing(st.kind) && !st.skipped);
    const p = AcePad.make(canvas);
    if (!frames.length) return;
    const pics = frames.map(st => AcePad.picture(st.strokes, 1000));   // cached PNGs: quick to swap
    const imgs = pics.map(src => { const i = new Image(); i.src = src; return i; });
    let n = 0;
    const show = () => {
      const img = imgs[n % imgs.length];
      if (img.complete) p.ctx.drawImage(img, 0, 0, 1000, 750); else p.set(frames[n % frames.length].strokes);
      n++;
    };
    show();
    flipTimer = setInterval(show, FLIP_MS);
  }

  function show(s) {
    view("showView");
    const sh = s.show;
    $("rlKicker").textContent = `Chain ${sh.chain + 1} of ${s.n}`;
    $("rlTitle").textContent = s.mode === "animation" ? `${sh.owner}'s flipbook` : `${sh.owner}'s chain`;
    $("rlTitle").className = "rl-title";
    const k = `${sh.chain}/${sh.step}/${sh.end}`;
    const fresh = k !== showKey;
    showKey = k;
    const cur = sh.steps[sh.step];

    if (fresh) {
      stopFlip();
      const before = $("showBefore"), now = $("showNow");
      before.innerHTML = ""; now.innerHTML = "";
      $("showView").classList.toggle("ending", !!sh.end);
      if (sh.end && s.mode === "animation") {
        // A Flipbook's ending: the theme, then every frame played as a looping animation.
        const head = card(sh.steps[0], false);
        head.querySelector(".sw-label").textContent = "The theme";
        before.appendChild(head);
        const tail = card({ ...sh.steps[sh.steps.length - 1], kind: "frame", skipped: false }, true);
        const frames = sh.steps.filter(st => isDrawing(st.kind) && !st.skipped).length;
        tail.querySelector(".sw-label").textContent = `The flipbook · ${frames} frame${frames === 1 ? "" : "s"} by ${new Set(sh.steps.slice(1).map(st => st.name)).size} artists`;
        tail.querySelector(".show-who .avatar").remove();
        now.appendChild(tail);
        flipbook(tail.querySelector("canvas"), sh.steps);
        AceFX.sound("win");
      } else if (sh.end) {
        const v = sh.verdict || {};
        const first = sh.steps[0], final = sh.steps[sh.steps.length - 1];
        const head = card(first, false);
        head.querySelector(".sw-label").textContent = "Started as";
        before.appendChild(head);
        const tail = card(final, true);
        tail.querySelector(".sw-label").textContent = `Ended as · ${final.name} ${VERB[final.kind] || "drew"}`;
        now.appendChild(tail);
        if (isDrawing(final.kind)) AcePad.make(tail.querySelector("canvas")).set(final.strokes);
        if (v.result) {
          const stamp = document.createElement("div");
          stamp.className = "stamp " + v.result;
          stamp.textContent = { made: "Made it!", close: "So close", lost: "Lost in the relay" }[v.result];
          now.appendChild(stamp);
          AceFX.sound(v.result === "made" ? "win" : v.result === "close" ? "chime" : "lose");
          if (v.result === "made") AceFX.confetti();
        }
      } else {
        const prev = sh.step ? sh.steps[sh.step - 1] : null;
        $("showArrow").hidden = !prev;
        if (prev) {
          const b = card(prev, false);
          before.appendChild(b);
          if (isDrawing(prev.kind)) AcePad.make(b.querySelector("canvas")).set(prev.strokes);
        }
        const c = card(cur, true);
        now.appendChild(c);
        if (isDrawing(cur.kind)) {
          const p = AcePad.make(c.querySelector("canvas"));
          // Flipbook frames come quick (a few seconds each), so they draw quicker too
          const ms = cur.kind === "frame" ? 1400 : Math.min(4500, 1200 + (cur.strokes || []).length * 60);
          p.replay(cur.strokes, ms);
        } else {
          typewriter(c.querySelector(".st-text"), cur.text);
        }
        AceFX.sound(isDrawing(cur.kind) ? "flip" : "deal");
      }
      $("showArrow").hidden = !sh.end && !sh.step;
    }
    strip(sh);
    reactions(s);

    // Hearts: for whatever is big on screen now (not your own).
    const target = sh.end ? null : cur;
    const hb = $("heartBtn");
    hb.hidden = !target || s.mySeat == null || target.seat === s.mySeat || target.auto || target.skipped;
    if (target) {
      hb.classList.toggle("on", !!target.iHeart);
      hb.querySelector("b").textContent = target.hearts;
      hb.dataset.step = target.i;
      hb.title = target.iHeart ? "Take your heart back" : "Heart this";
    }
    $("nextBtn").hidden = !sh.canNext;
    $("nextBtn").textContent = sh.end ? (sh.chain + 1 < s.n ? "Next chain" : "Finish") : "Next";
    // Back: click pace only (the auto pace would just move on again), and not before the very first step.
    $("backBtn").hidden = !(sh.canNext && s.manual && (sh.chain > 0 || sh.step > 0 || sh.end));
  }

  // ---- Reactions: a bar of emoji under the playback, and everyone's reactions floating up -------------------------
  const seenReacts = new Set();
  let reactRoom = "";
  function reactions(s) {
    const bar = $("reactBar");
    if (!bar.childElementCount) {
      REACTS.forEach(e => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "react-btn";
        b.textContent = e;
        b.setAttribute("aria-label", "React " + e);
        b.addEventListener("click", () => {
          send("react", { e });
          b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
        });
        bar.appendChild(b);
      });
    }
    bar.hidden = s.mySeat == null;                   // reacting is for the players (watchers still see them)
    if (reactRoom !== s.room) { reactRoom = s.room; seenReacts.clear(); (s.reacts || []).forEach(r => seenReacts.add(r.id)); return; }
    (s.reacts || []).forEach(r => {
      if (seenReacts.has(r.id)) return;
      seenReacts.add(r.id);
      floatReact(r, s);
    });
  }
  function floatReact(r, s) {
    const box = $("reactFloat");
    const el = document.createElement("div");
    el.className = "react-float";
    el.style.left = (8 + Math.random() * 84) + "%";
    el.style.setProperty("--drift", (Math.random() * 60 - 30).toFixed(0) + "px");
    const e = document.createElement("span"); e.className = "rf-e"; e.textContent = r.e;
    const who = (s.people || []).find(p => p.seat === r.seat);
    const n = document.createElement("small"); n.textContent = who ? who.name : "";
    el.append(e, n);
    box.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function typewriter(el, text) {
    el.textContent = "";
    el.classList.add("typing");
    let i = 0;
    const t = setInterval(() => {
      i++;
      el.textContent = text.slice(0, i);
      if (i >= text.length) { clearInterval(t); el.classList.remove("typing"); }
    }, Math.max(18, Math.min(55, 1200 / Math.max(1, text.length))));
  }

  function strip(sh) {
    const box = $("strip");
    const key = sh.chain + "/" + sh.len;
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = "";
      for (let i = 0; i < sh.len; i++) {
        const li = document.createElement("li");
        li.className = "slot";
        li.dataset.i = i;
        box.appendChild(li);
      }
    }
    [...box.children].forEach((li, i) => {
      const step = sh.steps[i];
      li.classList.toggle("now", i === sh.step && !sh.end);
      if (!step || li.dataset.filled) return;
      li.dataset.filled = "1";
      li.classList.add("filled", step.kind);
      if (isDrawing(step.kind)) li.innerHTML = `<img alt="" src="${AcePad.picture(step.strokes, 200)}">`;
      else { const t = document.createElement("span"); t.textContent = step.text; li.appendChild(t); }
      li.title = `${step.name}: ${isDrawing(step.kind) ? "drawing" : step.text}`;
    });
  }

  $("heartBtn").addEventListener("click", () => {
    const sh = state && state.show;
    if (!sh) return;
    AceFX.sound("chip");
    const b = $("heartBtn");
    b.classList.remove("burst"); void b.offsetWidth; b.classList.add("burst");
    send("heart", { chain: sh.chain, step: +b.dataset.step });
  });
  $("nextBtn").addEventListener("click", () => send("next"));
  $("backBtn").addEventListener("click", () => send("back"));
  // Playback keys: Right / Space next, Left back (click pace), H heart, 1-6 the reactions.
  document.addEventListener("keydown", e => {
    if (!state || state.phase !== "show" || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const sh = state.show;
    if ((e.key === "ArrowRight" || e.key === " ") && sh && sh.canNext) { e.preventDefault(); send("next"); }
    else if (e.key === "ArrowLeft" && !$("backBtn").hidden) { e.preventDefault(); send("back"); }
    else if (e.key.toLowerCase() === "h" && !$("heartBtn").hidden) $("heartBtn").click();
    else if (/^[1-6]$/.test(e.key) && !$("reactBar").hidden) $("reactBar").children[+e.key - 1].click();
  });

  // ---- The end: awards and the album ---------------------------------------------------------------------
  function done(s) {
    view("doneView");
    const sum = s.summary;
    $("rlKicker").textContent = "Game over";
    $("rlTitle").textContent = "The results";
    $("rlTitle").className = "rl-title";
    if (!sum) return;
    const key = JSON.stringify([sum.awards, sum.made, sum.hearts]);
    const aw = $("awards");
    if (aw.dataset.key !== key) {
      aw.dataset.key = key;
      aw.innerHTML = "";
      const made = document.createElement("div");
      made.className = "award made";
      made.innerHTML = `<span class="aw-icon">🏁</span><div><small>Chains that made it</small><b>${sum.made} of ${sum.chains.length}</b></div>`;
      aw.appendChild(made);
      if (s.mode === "animation") made.hidden = true;     // flipbooks aren't judged
      const icons = { artist: "🎨", guesser: "💡", eye: "🔍", clear: "✏️" };
      (sum.awards || []).forEach(a => {
        const d = document.createElement("div");
        d.className = "award " + a.key;
        d.innerHTML = `<span class="aw-icon">${icons[a.key] || "★"}</span><div><small></small><b></b><em></em></div>`;
        d.querySelector("small").textContent = a.title;
        d.querySelector("b").textContent = a.names.join(" & ");
        // Heart awards say "3 hearts on drawings"; skill awards say "2 spot-on guesses" (a.plain)
        const one = { eye: "spot-on guess", clear: "drawing guessed right" }[a.key];
        d.querySelector("em").textContent = a.plain ? `${a.count} ${a.count === 1 && one ? one : a.unit}`
          : `${a.count} heart${a.count === 1 ? "" : "s"} ${a.unit}`;
        aw.appendChild(d);
      });
      const board = document.createElement("ol");
      board.className = "hearts-board";
      [...sum.hearts].sort((a, b) => b.hearts - a.hearts).forEach(h => {
        const li = document.createElement("li");
        if ((sum.winners || []).includes(h.seat)) li.className = "winner";
        li.appendChild(AceFX.avatar(h.name, h.seat, "sm"));
        const n = document.createElement("span"); n.className = "hb-name"; n.textContent = h.name;
        const c = document.createElement("b"); c.textContent = `♥ ${h.hearts}`;
        li.append(n, c);
        board.appendChild(li);
      });
      aw.appendChild(board);
      bestMoment(sum.best);
    }
    // Album tabs
    const tabs = $("albumTabs");
    const tkey = sum.chains.map(c => c.owner + c.result).join("|");
    if (tabs.dataset.key !== tkey) {
      tabs.dataset.key = tkey;
      tabs.innerHTML = "";
      sum.chains.forEach(c => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tab " + (c.result || "");
        b.setAttribute("role", "tab");
        b.dataset.c = c.chain;
        b.appendChild(AceFX.avatar(c.owner, c.chain, "sm"));
        const t = document.createElement("span"); t.textContent = c.owner;
        b.appendChild(t);
        b.title = c.prompt;
        b.addEventListener("click", () => openAlbum(c.chain));
        tabs.appendChild(b);
      });
      albumFor = "";
    }
    const gameKey = s.room + "/" + tkey;
    if (albumFor !== gameKey) { albumFor = gameKey; openAlbum(0); }
  }

  // The moment of the game: the single most-hearted drawing, prompt or guess, big, with who made it.
  function bestMoment(b) {
    const box = $("bestMoment");
    box.hidden = !b;
    if (!b) return;
    box.innerHTML = `<p class="bm-kicker">Moment of the game</p>`;
    const c = card(b, false);
    const who = c.querySelector(".show-who");          // who made it goes above the card, not on it
    who.querySelector(".sw-label").textContent = `${b.name} ${VERB[b.kind] || "drew"} · ${b.owner}'s chain`;
    box.append(who, c);
    if (isDrawing(b.kind)) {
      const p = AcePad.make(c.querySelector("canvas"));
      p.replay(b.strokes, 2500);
      c.title = "Watch it drawn again";
      c.addEventListener("click", () => p.replay(b.strokes, 2500));
    }
    const h = document.createElement("b");
    h.className = "bm-hearts";
    h.textContent = `♥ ${b.hearts}`;
    box.appendChild(h);
  }

  async function openAlbum(c) {
    albumChain = c;
    stopFlip();
    document.querySelectorAll("#albumTabs .tab").forEach(b => b.classList.toggle("on", +b.dataset.c === c));
    const row = $("albumRow");
    row.innerHTML = `<li class="muted">Loading…</li>`;
    const res = await ask("album", { chain: c });
    if (albumChain !== c) return;
    albumSteps = res ? res.steps : null;
    row.innerHTML = "";
    if (!albumSteps) { row.innerHTML = `<li class="muted">Couldn't load this chain.</li>`; return; }
    albumSteps.forEach(step => {
      const li = document.createElement("li");
      li.className = "al-step " + step.kind;
      const who = document.createElement("div");
      who.className = "show-who";
      who.appendChild(AceFX.avatar(step.name, step.seat, "sm"));
      const n = document.createElement("span"); n.textContent = step.name; who.appendChild(n);
      if (step.hearts) { const h = document.createElement("b"); h.className = "al-hearts"; h.textContent = `♥ ${step.hearts}`; who.appendChild(h); }
      li.appendChild(who);
      if (isDrawing(step.kind)) {
        // A picture; tap it to watch it drawn again (swapped for a canvas while it replays)
        const img = document.createElement("img");
        img.alt = `${step.name}'s drawing`;
        img.src = AcePad.picture(step.strokes, 400);
        img.title = "Watch it drawn";
        img.addEventListener("click", () => {
          const cv = document.createElement("canvas");
          cv.width = 1000; cv.height = 750; cv.className = "al-replay";
          img.replaceWith(cv);
          AcePad.make(cv).replay(step.strokes, Math.min(4000, 1000 + step.strokes.length * 50), () => setTimeout(() => cv.replaceWith(img), 900));
        });
        li.appendChild(img);
      } else {
        const t = document.createElement("div");
        t.className = "al-text";
        t.textContent = step.text;
        li.appendChild(t);
      }
      row.appendChild(li);
    });
    row.scrollLeft = 0;
    // Flipbook: the chain as an animation above its frames
    const flip = $("albumFlip");
    flip.hidden = state.mode !== "animation";
    if (!flip.hidden) flipbook(flip.querySelector("canvas"), albumSteps);
  }

  // Save the open chain as one tall picture.
  $("saveBtn").addEventListener("click", () => {
    if (!albumSteps || !state || !state.summary) return;
    const owner = state.summary.chains[albumChain].owner;
    const W = 800, PAD = 28, PIC = 600;
    const heights = albumSteps.map(st => (isDrawing(st.kind) ? PIC : 96) + 46);
    const H = 110 + heights.reduce((a, b) => a + b, 0) + PAD;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1c1733"); g.addColorStop(1, "#0d0b16");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = "#a78bfa"; x.font = "700 22px Rajdhani, sans-serif"; x.fillText("ACE RELAY", PAD, 44);
    x.fillStyle = "#ffffff"; x.font = "700 34px Rajdhani, sans-serif"; x.fillText(`${owner}'s ${state.mode === "animation" ? "flipbook" : "chain"}`, PAD, 84);
    let y = 110;
    const big = document.createElement("canvas"); big.width = 1000; big.height = 750;
    const bctx = big.getContext("2d", { willReadFrequently: true });
    albumSteps.forEach(st => {
      x.fillStyle = "#c9bbff"; x.font = "600 18px system-ui, sans-serif";
      x.fillText(`${st.name} ${VERB[st.kind] || "drew"}${st.hearts ? `  ♥ ${st.hearts}` : ""}`, PAD, y + 26);
      y += 40;
      if (isDrawing(st.kind)) {
        AcePad.draw(bctx, st.strokes);
        x.drawImage(big, PAD, y, W - PAD * 2, PIC);
        y += PIC + 6;
      } else {
        x.fillStyle = st.kind === "write" ? "#fffdf5" : "#e8e1ff";
        x.beginPath(); x.roundRect(PAD, y, W - PAD * 2, 84, 14); x.fill();
        x.fillStyle = "#2a2140"; x.font = "700 30px Rajdhani, sans-serif";
        x.fillText(st.text.length > 46 ? st.text.slice(0, 45) + "…" : st.text, PAD + 22, y + 53);
        y += 90;
      }
    });
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `ACE Relay - ${owner}'s chain.png`.replace(/[\\/:*?"<>|]/g, "");
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  // Save GIF: the open chain as an animated GIF to share (Discord plays them). A normal chain is a slideshow, each
  // step with who made it; a Flipbook is its frames as the animation, then the theme card. Made in the page by
  // gif.js (AceGif), 600 x 500.
  function wrapText(x, text, maxW) {
    const words = String(text).split(/\s+/), lines = [];
    let line = "";
    for (const w of words) {
      const t = line ? line + " " + w : w;
      if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines.slice(0, 4);
  }
  function gifFrame(st, label, W, H) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d");
    x.fillStyle = "#14121f"; x.fillRect(0, 0, W, H);
    x.fillStyle = "#c9bbff"; x.font = "600 22px system-ui, sans-serif";
    x.fillText(label, 18, 34);
    const top = 50, ph = H - top;
    if (st && isDrawing(st.kind)) {
      const big = document.createElement("canvas"); big.width = 1000; big.height = 750;
      AcePad.draw(big.getContext("2d", { willReadFrequently: true }), st.strokes);
      x.drawImage(big, 0, top, W, ph);
    } else if (st) {
      x.fillStyle = st.kind === "write" ? "#fffdf5" : "#e8e1ff";
      x.fillRect(0, top, W, ph);
      x.fillStyle = "#2a2140"; x.font = "700 40px Rajdhani, system-ui, sans-serif"; x.textAlign = "center";
      const lines = wrapText(x, st.text, W - 60);
      lines.forEach((l, i) => x.fillText(l, W / 2, top + ph / 2 - (lines.length - 1) * 24 + i * 48 + 14));
    }
    return x.getImageData(0, 0, W, H);
  }
  $("gifBtn").addEventListener("click", () => {
    if (!albumSteps || !state || !state.summary) return;
    const owner = state.summary.chains[albumChain].owner, W = 600, H = 500;
    const btn = $("gifBtn");
    btn.disabled = true; btn.textContent = "Making GIF…";
    setTimeout(() => {                                // let the button repaint before the work
      try {
        const frames = [];
        if (state.mode === "animation") {
          frames.push({ data: gifFrame(albumSteps[0], `${owner}'s flipbook`, W, H).data, delay: 1500 });
          albumSteps.filter(st => isDrawing(st.kind) && !st.skipped).forEach((st, i) =>
            frames.push({ data: gifFrame(st, `Frame ${i + 1} · ${st.name}`, W, H).data, delay: FLIP_MS }));
        } else {
          albumSteps.forEach(st => frames.push({
            data: gifFrame(st, `${st.name} ${VERB[st.kind] || "drew"}`, W, H).data,
            delay: isDrawing(st.kind) ? 2600 : 1900,
          }));
          const v = state.summary.chains[albumChain];
          if (v.result) {                              // and the verdict to finish
            const end = gifFrame({ kind: "write", text: { made: "Made it!", close: "So close", lost: "Lost in the relay" }[v.result] }, "ACE Relay", W, H);
            frames.push({ data: end.data, delay: 2400 });
          }
        }
        AceGif.download(AceGif.encode(frames, W, H), `ACE Relay - ${owner}'s ${state.mode === "animation" ? "flipbook" : "chain"}.gif`);
      } catch (err) {
        api.error("Couldn't make the GIF on this device.");
      }
      btn.disabled = false; btn.textContent = "Save GIF";
    }, 30);
  });

  buildTools();
  AceRoom.start({
    game: "relay",
    title: "ACE Relay",
    blurb: "Write a prompt, then drawings and guesses pass down the line. At the end, watch how every chain fell apart.",
    players: "3 to 12 players.",
    canSkip: true,
    options: [
      { key: "mode", label: "Mode", choices: [["classic", "Classic: draw, guess, repeat"], ["secret", "Invisible ink: you can't see your own work"],
        ["animation", "Flipbook: every step draws the next frame"], ["copycat", "Copycat: copy the drawing from memory"]] },
      { key: "time", label: "Drawing time", choices: [["80", "80 seconds to draw"], ["60", "60 seconds"], ["100", "100 seconds"], ["120", "120 seconds"], ["150", "150 seconds"]] },
      { key: "prompts", label: "Prompts", choices: [["own", "Everyone writes their own"], ["ideas", "Random ideas (no writing)"]] },
      { key: "pace", label: "Playback", choices: [["auto", "Playback plays itself"], ["click", "Press Next for each step"]] },
      { key: "length", label: "Chain length", choices: [["0", "Chains go all the way round"], ["5", "Chains of 5 steps at most"],
        ["7", "Chains of 7 steps at most"], ["9", "Chains of 9 steps at most"]] },
    ],
    myTurn: s => s.phase === "play" && !!s.task && !s.task.done,
    iWon: s => (s.summary && s.summary.winners || []).includes(s.mySeat),
    seatTag: (i, s) => {
      const h = s.summary && s.summary.hearts.find(x => x.seat === i);
      return h ? `♥ ${h.hearts}` : "";
    },
    rules: `<ol>
      <li>Everyone writes a prompt: something for someone else to draw. Stuck? Roll an idea.</li>
      <li>Your prompt goes to the next player, who draws it. The player after them only sees the drawing and guesses what it is.</li>
      <li>That guess gets drawn, that drawing gets guessed, and so on down the line, until everyone has added one step to every chain.</li>
      <li>Everyone plays at the same time. When the clock runs out, whatever you've got is passed on.</li>
      <li>Then every chain plays back, drawings redrawn stroke by stroke. Heart the best drawings and guesses, and throw in reactions. Most hearts wins.</li>
    </ol>
    <p><b>Modes</b></p>
    <ul>
      <li><b>Classic:</b> draw, guess, draw, guess.</li>
      <li><b>Invisible ink:</b> the same, but you can't see your own lines or letters while you work. Everyone sees them in the playback.</li>
      <li><b>Flipbook:</b> pick a theme, then each player draws the next frame over a faint copy of the frame before. The playback ends with the whole thing animated.</li>
      <li><b>Copycat:</b> after the first drawing, you see the drawing for 6 seconds, then copy it from memory. The last player guesses what it was.</li>
    </ul>
    <p class="muted small">Drawing tools: colours (or any colour), four sizes, pen, eraser, paint bucket, colour picker, straight line, box and circle (outline or solid), undo, redo and clear. Keys: B pen, E eraser, F bucket, I pick a colour (or Alt+click), L line, R box, O circle, 1 to 4 sizes, Ctrl+Z undo, Ctrl+Y redo, N the frame before (Flipbook). Playback: Right/Space next, Left back, H heart, 1 to 6 reactions.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      if (!socket && a.socket) socket = a.socket;
      render(s);
    },
  });
})();
