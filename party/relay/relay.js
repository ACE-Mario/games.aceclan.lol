// ACE Relay, online. The server (server/games/relay.py) runs the chains: everyone writes a prompt, then each
// step everyone draws the text they were handed, or guesses the drawing they were handed, at the same time.
// Pen strokes and typed answers go to the server as small "live" messages and are kept there as your draft,
// so a reload puts your half-done drawing back, and whatever you have when the clock runs out counts.
// After the last step the chains are played back one by one, drawings redrawn stroke by stroke.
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
  const SHAPE_TOOLS = ["line", "rect", "ellipse"];
  let solid = false;
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PENCIL = `<svg class="pencil" viewBox="0 0 64 64" aria-hidden="true"><path d="M14 50l4-14 28-28 10 10-28 28z" fill="#ffc53d"/><path d="M46 8l10 10 4-4a3 3 0 0 0 0-4l-6-6a3 3 0 0 0-4 0z" fill="#ff8fa3"/><path d="M42 12l10 10" stroke="#8d8d8d" stroke-width="4"/><path d="M14 50l4-14 10 10z" fill="#f5d0b5"/><path d="M14 50l1.6-5.6 4 4z" fill="#2a2140"/></svg>`;

  let api = null, send = null, socket = null, state = null;
  const pad = AcePad.make($("pad"));
  let strokes = [], tool = "pen", colour = "#000000", size = 10;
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
  const iDraw = () => !!(state && state.phase === "play" && state.kind === "draw" && state.task && !state.task.done && !state.over);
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
    const [x, y] = point(e);
    const n = st.p.length;
    if (Math.abs(st.p[n - 2] - x) + Math.abs(st.p[n - 1] - y) < 3) return;
    st.p.push(x, y);
    pad.extend(st, n);
    queue.push(x, y);
    if (queue.length >= 300) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 60);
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
      <div class="swatches">${COLOURS.map(c => `<button type="button" class="sw" data-c="${c}" style="--c:${c}" aria-label="Colour ${c}"></button>`).join("")}</div>
      <span class="tool-sep"></span>
      <div class="sizes">${SIZES.map(w => `<button type="button" class="sz" data-w="${w}" aria-label="Size ${w}"><i style="--w:${Math.max(5, Math.min(26, w * .65))}px"></i></button>`).join("")}</div>
      <span class="tool-sep"></span>
      <div class="tool-btns">
        <button type="button" class="tb" data-t="pen" title="Pen (B)" aria-label="Pen">${svg(ICON.pen)}</button>
        <button type="button" class="tb" data-t="eraser" title="Eraser (E)" aria-label="Eraser">${svg(ICON.eraser)}</button>
        <button type="button" class="tb" data-t="fill" title="Paint bucket (F)" aria-label="Paint bucket">${svg(ICON.fill)}</button>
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
        <button type="button" class="tb" id="undoBtn" title="Undo" aria-label="Undo">${svg(ICON.undo)}</button>
        <button type="button" class="tb" id="clearBtn" title="Clear" aria-label="Clear">${svg(ICON.clear)}</button>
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
      else if (b.id === "undoBtn" && strokes.length) { strokes.pop(); pad.set(strokes); live({ k: "undo" }); }
      else if (b.id === "clearBtn" && strokes.length) { strokes = []; pad.set(strokes); live({ k: "clear" }); }
      paintTools();
    });
    paintTools();
  }
  function paintTools() {
    document.querySelectorAll(".sw").forEach(b => b.classList.toggle("on", b.dataset.c === colour && tool !== "eraser"));
    document.querySelectorAll(".sz").forEach(b => {
      b.classList.toggle("on", +b.dataset.w === size);
      b.style.setProperty("--dot", tool === "eraser" || colour === "#000000" ? "var(--text)" : colour);
    });
    document.querySelectorAll(".tb[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === tool));
    const sb = $("solidBtn");
    if (sb) { sb.classList.toggle("on", solid); sb.setAttribute("aria-pressed", String(solid)); }
    canvas.style.cursor = iDraw() ? (tool === "fill" ? "cell" : "crosshair") : "default";
  }

  // Keyboard while drawing: Ctrl+Z undo, B pen, E eraser, F bucket, L line, R box, O circle, 1-4 sizes.
  document.addEventListener("keydown", e => {
    if (!iDraw() || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") {
      e.preventDefault();
      if (strokes.length) { strokes.pop(); pad.set(strokes); live({ k: "undo" }); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const pick = { b: "pen", p: "pen", e: "eraser", f: "fill", g: "fill", l: "line", r: "rect", o: "ellipse", c: "ellipse" }[k];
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
      api.status("", "");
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

  // ---- Play: write, draw or guess -------------------------------------------------------------------
  function play(s) {
    const kind = s.kind, task = s.task;
    $("rlKicker").textContent = `Step ${s.k + 1} of ${s.len || s.n}`;
    $("rlTitle").textContent = !task ? (kind === "draw" ? "Everyone is drawing" : kind === "guess" ? "Everyone is guessing" : "Everyone is writing")
      : task.done ? "Done! Waiting for the others" : kind === "write" ? "Write a prompt" : kind === "draw" ? "Draw it" : "Guess it";
    $("rlTitle").className = "rl-title " + (task && !task.done ? kind : "");

    const wk = `${s.k}/${task ? task.chain : "w"}`;
    const fresh = wk !== workKey;
    if (fresh) {
      workKey = wk;
      strokes = [];
      pad.set([]);
      tool = "pen";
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
      if (fresh) setTimeout(() => $("writeInput").focus(), 60);
      return;
    }
    view("workView");
    const card = $("taskCard");
    if (kind === "draw") {
      card.className = "task-card draw";
      card.innerHTML = `<span class="tc-kicker">Draw this</span><span class="tc-text"></span>`;
      card.querySelector(".tc-text").textContent = task.prompt;
      if (task.passed) card.insertAdjacentHTML("beforeend", `<span class="tc-note">The player before you left, so this comes from earlier in the chain</span>`);
      $("tools").hidden = false;
      $("guessForm").hidden = true;
      $("padNote").hidden = true;
      if (fresh) paintTools();
    } else {
      card.className = "task-card guess";
      card.innerHTML = `<span class="tc-kicker">Guess it</span><span class="tc-text">What is this a drawing of?</span>`;
      $("tools").hidden = true;
      $("guessForm").hidden = false;
      if (task.passed) card.insertAdjacentHTML("beforeend", `<span class="tc-note">The player before you left, so this drawing comes from earlier in the chain</span>`);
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

  async function restoreDraft(k) {
    const res = await ask("mine");
    const d = res && res.draft;
    if (!d || d.k !== k || !state || state.k !== k) return;
    if (state.kind === "draw" && d.strokes && d.strokes.length && !strokes.length) {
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
    let mine = "";
    if (task && s.kind === "draw") mine = `<div class="wait-pic"><img alt="Your drawing" src="${AcePad.picture(strokes.length ? strokes : [], 360)}"></div>`;
    else if (task && task.text) mine = `<div class="mini-card wait-text"></div>`;
    box.innerHTML = `
      <div class="wait-card">
        ${watcher ? PENCIL : `<div class="wait-tick">${svg(ICON.check)}</div>`}
        <h2>${watcher ? (s.kind === "draw" ? "The players are drawing" : s.kind === "guess" ? "The players are guessing" : "The players are writing prompts")
          : "Handed in!"}</h2>
        ${mine}
        <p class="wait-count">${doneN} of ${s.n} done</p>
        <p class="wait-who"></p>
        ${task ? `<button id="editBtn" class="btn" type="button">Change my ${s.kind === "draw" ? "drawing" : s.kind === "write" ? "prompt" : "guess"}</button>` : ""}
      </div>`;
    if (task && task.text) box.querySelector(".wait-text").textContent = task.text;
    box.querySelector(".wait-who").textContent = left.length ? "Waiting for " + left.map(p => p.name).join(", ") : "Passing everything along…";
    const edit = $("editBtn");
    if (edit) edit.addEventListener("click", () => send("edit"));
  }

  // ---- Playback -----------------------------------------------------------------------------------------
  function card(step, big) {
    const d = document.createElement("div");
    if (step.kind === "draw") {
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
    label.textContent = step.kind === "write" ? (step.auto ? `A random idea for ${step.name}` : `${step.name} wrote`)
      : step.kind === "draw" ? `${step.name} drew` : `${step.name} guessed`;
    who.appendChild(label);
    d.prepend(who);
    return d;
  }

  function show(s) {
    view("showView");
    const sh = s.show;
    $("rlKicker").textContent = `Chain ${sh.chain + 1} of ${s.n}`;
    $("rlTitle").textContent = `${sh.owner}'s chain`;
    $("rlTitle").className = "rl-title";
    const k = `${sh.chain}/${sh.step}/${sh.end}`;
    const fresh = k !== showKey;
    showKey = k;
    const cur = sh.steps[sh.step];

    if (fresh) {
      const before = $("showBefore"), now = $("showNow");
      before.innerHTML = ""; now.innerHTML = "";
      $("showView").classList.toggle("ending", !!sh.end);
      if (sh.end) {
        const v = sh.verdict || {};
        const first = sh.steps[0], final = sh.steps[sh.steps.length - 1];
        const head = card(first, false);
        head.querySelector(".sw-label").textContent = "Started as";
        before.appendChild(head);
        const tail = card(final, true);
        tail.querySelector(".sw-label").textContent = `Ended as · ${final.name} ${final.kind === "draw" ? "drew" : "guessed"}`;
        now.appendChild(tail);
        if (final.kind === "draw") AcePad.make(tail.querySelector("canvas")).set(final.strokes);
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
          if (prev.kind === "draw") AcePad.make(b.querySelector("canvas")).set(prev.strokes);
        }
        const c = card(cur, true);
        now.appendChild(c);
        if (cur.kind === "draw") {
          const p = AcePad.make(c.querySelector("canvas"));
          p.replay(cur.strokes, Math.min(4500, 1200 + (cur.strokes || []).length * 60));
        } else {
          typewriter(c.querySelector(".st-text"), cur.text);
        }
        AceFX.sound(cur.kind === "draw" ? "flip" : "deal");
      }
      $("showArrow").hidden = !sh.end && !sh.step;
    }
    strip(sh);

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
      if (step.kind === "draw") li.innerHTML = `<img alt="" src="${AcePad.picture(step.strokes, 200)}">`;
      else { const t = document.createElement("span"); t.textContent = step.text; li.appendChild(t); }
      li.title = `${step.name}: ${step.kind === "draw" ? "drawing" : step.text}`;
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
  document.addEventListener("keydown", e => {
    if (!state || state.phase !== "show" || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if ((e.key === "ArrowRight" || e.key === " ") && state.show && state.show.canNext) { e.preventDefault(); send("next"); }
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
      const icons = { artist: "🎨", guesser: "💡" };
      (sum.awards || []).forEach(a => {
        const d = document.createElement("div");
        d.className = "award " + a.key;
        d.innerHTML = `<span class="aw-icon">${icons[a.key] || "★"}</span><div><small></small><b></b><em></em></div>`;
        d.querySelector("small").textContent = a.title;
        d.querySelector("b").textContent = a.names.join(" & ");
        d.querySelector("em").textContent = `${a.count} heart${a.count === 1 ? "" : "s"} ${a.unit}`;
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

  async function openAlbum(c) {
    albumChain = c;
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
      if (step.kind === "draw") {
        const img = document.createElement("img");
        img.alt = `${step.name}'s drawing`;
        img.src = AcePad.picture(step.strokes, 400);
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
  }

  // Save the open chain as one tall picture.
  $("saveBtn").addEventListener("click", () => {
    if (!albumSteps || !state || !state.summary) return;
    const owner = state.summary.chains[albumChain].owner;
    const W = 800, PAD = 28, PIC = 600;
    const heights = albumSteps.map(st => (st.kind === "draw" ? PIC : 96) + 46);
    const H = 110 + heights.reduce((a, b) => a + b, 0) + PAD;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1c1733"); g.addColorStop(1, "#0d0b16");
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = "#a78bfa"; x.font = "700 22px Rajdhani, sans-serif"; x.fillText("ACE RELAY", PAD, 44);
    x.fillStyle = "#ffffff"; x.font = "700 34px Rajdhani, sans-serif"; x.fillText(`${owner}'s chain`, PAD, 84);
    let y = 110;
    const big = document.createElement("canvas"); big.width = 1000; big.height = 750;
    const bctx = big.getContext("2d", { willReadFrequently: true });
    albumSteps.forEach(st => {
      x.fillStyle = "#c9bbff"; x.font = "600 18px system-ui, sans-serif";
      x.fillText(`${st.name} ${st.kind === "draw" ? "drew" : st.kind === "write" ? "wrote" : "guessed"}${st.hearts ? `  ♥ ${st.hearts}` : ""}`, PAD, y + 26);
      y += 40;
      if (st.kind === "draw") {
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

  buildTools();
  AceRoom.start({
    game: "relay",
    title: "ACE Relay",
    blurb: "Write a prompt, then drawings and guesses pass down the line. At the end, watch how every chain fell apart.",
    players: "3 to 12 players.",
    canSkip: true,
    options: [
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
      <li>Then every chain plays back, drawings redrawn stroke by stroke. Heart the best drawings and guesses. Most hearts wins.</li>
    </ol>
    <p class="muted small">Drawing tools: colours, four sizes, pen, eraser, paint bucket, straight line, box and circle (outline or solid), undo and clear. Keys: B pen, E eraser, F bucket, L line, R box, O circle, 1 to 4 sizes, Ctrl+Z undo.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      if (!socket && a.socket) socket = a.socket;
      render(s);
    },
  });
})();
