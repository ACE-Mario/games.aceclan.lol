// Sketch & Guess, online. The server (server/games/sketch.py) keeps the word secret, runs the clock
// and scores guesses. Lines travel as small "live" messages while they're drawn; the full room update
// also carries every stroke, so anyone joining mid-drawing sees the whole picture.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const W = 1000, H = 750;
  const COLOURS = ["#000000", "#ffffff", "#7f7f7f", "#c4c4c4", "#e5484d", "#f76b15", "#ffc53d", "#46a758",
                   "#12a594", "#3e63dd", "#8e4ec6", "#d6409f", "#8d5a3b", "#f5d0b5"];
  const SIZES = [4, 10, 22, 40];
  const TIER_NAME = { easy: "Easy", medium: "Medium", hard: "Hard" };

  let send = null, socket = null, state = null, api = null;
  let strokes = [], ink = -1, drawingKey = "";
  let tool = "pen", colour = "#000000", size = 10, solid = false;
  let galleryFor = "", gallery = [];
  const MAX_INK = 40000;                                  // the server keeps this many numbers per drawing...
  const MAX_STROKES = 600;                                // ...and this many strokes (server/games/drawing.py): past
                                                          // either, the server drops what's sent, so the page stops too
  let redoStack = [];                                     // strokes taken off by Undo, for Redo (emptied by any new mark)
  let deadline = 0, timer = 0, lastSecond = null, prevPhase = null, shownScores = {}, chatKey = "";
  let phaseKey = "", phaseTotal = 1, prevMask = "";
  const ICON = {
    pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
    eraser: '<path d="M8 20h12"/><path d="M4 16l9-9 6 6-6 6H8z"/><path d="M9 11l6 6"/>',
    fill: '<path d="M5 11l7-7 7 7-7 7z"/><path d="M19 15c1 1.5 2 2.6 2 3.6a2 2 0 0 1-4 0c0-1 1-2.1 2-3.6z"/>',
    line: '<path d="M5 19L19 5"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
    solid: '<rect x="4" y="6" width="16" height="12" rx="1" fill="currentColor"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    hint: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/>',
    clear: '<path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/>',
  };
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PENCIL = `<svg class="pencil" viewBox="0 0 64 64" aria-hidden="true"><path d="M14 50l4-14 28-28 10 10-28 28z" fill="#ffc53d"/><path d="M46 8l10 10 4-4a3 3 0 0 0 0-4l-6-6a3 3 0 0 0-4 0z" fill="#ff8fa3"/><path d="M42 12l10 10" stroke="#8d8d8d" stroke-width="4"/><path d="M14 50l4-14 10 10z" fill="#f5d0b5"/><path d="M14 50l1.6-5.6 4 4z" fill="#2a2140"/></svg>`;
  const pad = $("pad"), ctx = pad.getContext("2d");

  // ---- Drawing the strokes -----------------------------------------------------------------
  function paper() {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
  }
  // A freehand line, smoothed: each point is a control point and the curve runs through the midpoints between
  // them (so a quick scribble of a few points still comes out round instead of as a zig-zag of straight bits).
  // `from` = the first number not drawn yet, so a line being drawn live only adds its new end; the last little
  // straight piece to the newest point gets drawn over by the curve once the next point arrives.
  function line(st, from, c = ctx) {
    const ctx = c;
    const p = st.p, n = p.length / 2;                   // n points (x, y pairs)
    ctx.strokeStyle = st.c;
    ctx.fillStyle = st.c;
    ctx.lineWidth = st.w;
    ctx.lineCap = ctx.lineJoin = "round";
    if (n === 1) {                                        // a single tap: a dot
      ctx.beginPath();
      ctx.arc(p[0], p[1], st.w / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const X = i => p[i * 2], Y = i => p[i * 2 + 1];
    const mid = (i, j) => [(X(i) + X(j)) / 2, (Y(i) + Y(j)) / 2];
    const first = Math.max(1, from / 2 - 1);              // re-draw from the curve before the new points
    ctx.beginPath();
    if (first === 1) ctx.moveTo(X(0), Y(0));
    else ctx.moveTo(...mid(first - 1, first));
    for (let i = first; i < n - 1; i++) ctx.quadraticCurveTo(X(i), Y(i), ...mid(i, i + 1));
    ctx.lineTo(X(n - 1), Y(n - 1));
    ctx.stroke();
  }
  // Paint bucket: fill the area of (about) the same colour around the point.
  function fill(x, y, hex, c2 = ctx) {
    const ctx = c2;
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const at = (Math.min(H - 1, y) * W + Math.min(W - 1, x)) * 4;
    const t = [d[at], d[at + 1], d[at + 2]];
    const c = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    if (Math.abs(t[0] - c[0]) + Math.abs(t[1] - c[1]) + Math.abs(t[2] - c[2]) < 8) return;
    const same = i => Math.abs(d[i] - t[0]) + Math.abs(d[i + 1] - t[1]) + Math.abs(d[i + 2] - t[2]) < 90;
    const seen = new Uint8Array(W * H), stack = [Math.min(H - 1, y) * W + Math.min(W - 1, x)];
    while (stack.length) {
      const n = stack.pop();
      if (seen[n]) continue;
      seen[n] = 1;
      const i = n * 4;
      if (!same(i)) continue;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
      const px = n % W;
      if (px > 0) stack.push(n - 1);
      if (px < W - 1) stack.push(n + 1);
      if (n >= W) stack.push(n - W);
      if (n < W * (H - 1)) stack.push(n + W);
    }
    ctx.putImageData(img, 0, 0);
  }
  // Line, box or oval (outline, or solid for the "f" ones) from one corner to the other.
  function shape(st, c = ctx) {
    const [x1, y1, x2, y2] = st.p, solidShape = st.sh[0] === "f", kind = solidShape ? st.sh.slice(1) : st.sh;
    c.strokeStyle = c.fillStyle = st.c;
    c.lineWidth = st.w;
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    if (kind === "line") { c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); return; }
    if (kind === "rect") c.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    else c.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(1, Math.abs(x2 - x1) / 2), Math.max(1, Math.abs(y2 - y1) / 2), 0, 0, Math.PI * 2);
    if (solidShape) c.fill(); else c.stroke();
  }
  function drawOne(st, c = ctx) {
    if (st.fill) fill(st.p[0], st.p[1], st.c, c);
    else if (st.sh) shape(st, c);
    else line(st, 0, c);
  }
  const inkUsed = () => strokes.reduce((n, st) => n + st.p.length, 0);
  let inkWarned = false;
  function inkLeft(more, newStroke = false) {
    if (inkUsed() + more <= MAX_INK && (!newStroke || strokes.length < MAX_STROKES)) return true;
    if (!inkWarned) { inkWarned = true; api && api.hint("That's as much ink as one drawing can hold. Undo or clear to keep going."); }
    return false;
  }
  function redraw() {
    paper();
    strokes.forEach(st => drawOne(st));
  }
  // A message from the drawer, passed on by the server.
  function apply(m) {
    if (m.k === "start") { strokes.push({ c: m.c, w: m.w, p: [m.x, m.y] }); line(strokes[strokes.length - 1], 0); }
    else if (m.k === "pts" && strokes.length) {
      const st = strokes[strokes.length - 1], from = st.p.length;
      st.p.push(...m.p);
      line(st, from);
    } else if (m.k === "shape") { const st = { c: m.c, w: m.w, sh: m.sh, p: m.p }; strokes.push(st); drawOne(st); }
    else if (m.k === "fill") { const st = { c: m.c, fill: true, p: [m.x, m.y] }; strokes.push(st); drawOne(st); }
    else if (m.k === "undo") { strokes.pop(); redraw(); }
    else if (m.k === "clear") { strokes = []; redraw(); }
  }

  // ---- The drawer's pen ---------------------------------------------------------------------
  const iDraw = () => state && state.phase === "draw" && state.drawer === state.you && !state.over;
  let down = false, queue = [], flushTimer = 0;
  const live = m => socket && socket.emit("live", m);
  function point(e) {
    const r = pad.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(W, (e.clientX - r.left) * W / r.width))),
            Math.round(Math.max(0, Math.min(H, (e.clientY - r.top) * H / r.height)))];
  }
  function flush() {
    flushTimer = 0;
    if (queue.length) { live({ k: "pts", p: queue }); queue = []; }
  }
  let shapeFrom = null, shapeBase = null;
  const shapeStroke = (x, y) => ({ c: colour, w: size, sh: (solid && tool !== "line" ? "f" : "") + tool, p: [shapeFrom[0], shapeFrom[1], x, y] });
  pad.addEventListener("pointerdown", e => {
    if (!iDraw()) return;
    e.preventDefault();
    const [x, y] = point(e);
    if (!inkLeft(4, true)) return;
    redoStack = [];
    if (["line", "rect", "ellipse"].includes(tool)) {         // drag out a shape; it's sent when you let go
      shapeFrom = [x, y];
      shapeBase = ctx.getImageData(0, 0, W, H);
      pad.setPointerCapture(e.pointerId);
      return;
    }
    if (tool === "fill") {
      const st = { c: colour, fill: true, p: [x, y] };
      strokes.push(st);
      drawOne(st);
      live({ k: "fill", c: colour, x, y });
      return;
    }
    down = true;
    pad.setPointerCapture(e.pointerId);
    const st = { c: tool === "eraser" ? "#ffffff" : colour, w: size, p: [x, y] };
    strokes.push(st);
    line(st, 0);
    live({ k: "start", c: st.c, w: st.w, x, y });
  });
  pad.addEventListener("pointermove", e => {
    if (shapeFrom && iDraw()) {
      const [x, y] = point(e);
      ctx.putImageData(shapeBase, 0, 0);
      shape(shapeStroke(x, y));
      return;
    }
    if (!down || !iDraw()) return;
    const st = strokes[strokes.length - 1];
    const n = st.p.length;
    // A fast flick moves further between frames than the browser reports; the coalesced events are the
    // in-between positions it collected, so curves stay round instead of turning into corners.
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    for (const ev of evs) {
      const [x, y] = point(ev);
      if (!inkLeft(2)) break;
      const k = st.p.length;
      if (Math.abs(st.p[k - 2] - x) + Math.abs(st.p[k - 1] - y) < 3) continue;   // too close to the last point
      st.p.push(x, y);
      queue.push(x, y);
    }
    if (st.p.length === n) return;
    line(st, n);
    if (queue.length >= 300) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 40);
  });
  const lift = e => {
    if (shapeFrom) {
      const [x, y] = e && e.type === "pointerup" ? point(e) : shapeFrom;
      ctx.putImageData(shapeBase, 0, 0);
      const st = shapeStroke(x, y);
      shapeFrom = shapeBase = null;
      if (Math.abs(st.p[2] - st.p[0]) + Math.abs(st.p[3] - st.p[1]) < 4 || !iDraw()) return;
      if (!inkLeft(4, true)) return;
      strokes.push(st);
      shape(st);
      live({ k: "shape", c: st.c, w: st.w, sh: st.sh, p: st.p });
      return;
    }
    if (down) { down = false; flush(); }
  };
  pad.addEventListener("pointerup", lift);
  pad.addEventListener("pointercancel", lift);

  // Keys for the drawer: B pen, E eraser, F bucket, L line, R box, O circle, Ctrl+Z undo, 1-4 sizes.
  document.addEventListener("keydown", e => {
    if (!iDraw() || /INPUT|TEXTAREA/.test((document.activeElement || {}).tagName || "")) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === "y" || (k === "z" && e.shiftKey))) { e.preventDefault(); $("redoBtn").click(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); $("undoBtn").click(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const pick = { b: "pen", p: "pen", e: "eraser", f: "fill", g: "fill", l: "line", r: "rect", o: "ellipse", c: "ellipse" }[k];
    if (pick) { tool = pick; paintTools(); }
    else if (k === "h") $("hintBtn").click();
    else if (k.length === 1 && "1234".includes(k)) { size = SIZES[+k - 1]; paintTools(); }
  });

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
        <button type="button" class="tb" id="undoBtn" title="Undo (Ctrl+Z)" aria-label="Undo">${svg(ICON.undo)}</button>
        <button type="button" class="tb" id="redoBtn" title="Redo (Ctrl+Y)" aria-label="Redo">${svg(ICON.redo)}</button>
        <button type="button" class="tb" id="clearBtn" title="Clear" aria-label="Clear">${svg(ICON.clear)}</button>
      </div>
      <span class="tool-sep"></span>
      <button type="button" class="tb hint-btn" id="hintBtn" title="Show the guessers one more letter (H)" aria-label="Give a letter hint">${svg(ICON.hint)}<b></b></button>`;
    box.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b || !iDraw()) return;
      if (b.dataset.c) { colour = b.dataset.c; if (tool === "eraser") tool = "pen"; }
      else if (b.dataset.w) size = +b.dataset.w;
      else if (b.dataset.t) tool = b.dataset.t;
      else if (b.id === "solidBtn") { solid = !solid; if (!["rect", "ellipse"].includes(tool)) tool = "rect"; }
      else if (b.id === "undoBtn" && strokes.length) { redoStack.push(strokes.pop()); redraw(); live({ k: "undo" }); inkWarned = false; }
      else if (b.id === "redoBtn" && redoStack.length) redo();
      else if (b.id === "clearBtn" && strokes.length) { redoStack = []; strokes = []; redraw(); live({ k: "clear" }); inkWarned = false; }
      else if (b.id === "hintBtn" && state && state.hintsLeft > 0) send("hint");
      paintTools();
    });
    paintTools();
  }
  // Redo: put the last undone stroke back, and send it again the same way it was drawn the first time
  // (a freehand line as a start + its points in batches the server takes, a shape or a fill as one message).
  function redo() {
    const st = redoStack.pop();
    if (!st || !inkLeft(st.p.length, true)) { if (st) redoStack.push(st); return; }
    strokes.push(st);
    drawOne(st);
    if (st.fill) live({ k: "fill", c: st.c, x: st.p[0], y: st.p[1] });
    else if (st.sh) live({ k: "shape", c: st.c, w: st.w, sh: st.sh, p: st.p });
    else {
      live({ k: "start", c: st.c, w: st.w, x: st.p[0], y: st.p[1] });
      for (let i = 2; i < st.p.length; i += 300) live({ k: "pts", p: st.p.slice(i, i + 300) });
    }
  }
  function paintTools() {
    document.querySelectorAll(".sw").forEach(b => b.classList.toggle("on", b.dataset.c === colour && tool !== "eraser"));
    document.querySelectorAll(".sz").forEach(b => {
      b.classList.toggle("on", +b.dataset.w === size);
      b.style.setProperty("--dot", tool === "eraser" || colour === "#000000" ? "var(--text)" : colour);
    });
    document.querySelectorAll(".tb[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === tool));
    const rb = $("redoBtn");
    if (rb) rb.disabled = !redoStack.length;
    const hb = $("hintBtn"), left = state && iDraw() ? state.hintsLeft || 0 : 0;
    if (hb) { hb.disabled = !left; hb.querySelector("b").textContent = left ? String(left) : ""; hb.title = left ? `Show the guessers one more letter (H). ${left} left.` : "No more letter hints for this word"; }
    const sb = $("solidBtn");
    if (sb) { sb.classList.toggle("on", solid); sb.setAttribute("aria-pressed", String(solid)); }
    pad.style.cursor = iDraw() ? (tool === "fill" ? "cell" : "crosshair") : "default";
  }

  // ---- Likes, your own words, the gallery ----------------------------------------------------------
  function ask(type, extra = {}) {
    return new Promise(resolve => {
      if (!socket) return resolve(null);
      socket.timeout(8000).emit("action", { type, ...extra }, (err, res) => resolve(err || !res || res.error ? null : res));
    });
  }
  function likeButton(s) {
    const b = $("likeBtn");
    const can = s.started && !s.over && api.me.role === "player" && s.drawer !== s.you &&
      (s.phase === "reveal" || (s.phase === "draw" && s.iGuessed));
    const mineShown = s.started && !s.over && s.drawer === s.you && s.likes > 0 && ["draw", "reveal"].includes(s.phase);
    b.hidden = !can && !mineShown;
    b.disabled = !can || s.iLiked;
    b.classList.toggle("on", !!s.iLiked);
    b.querySelector("span").textContent = s.likes ? String(s.likes) : "";
    b.title = mineShown ? "People liked your drawing" : s.iLiked ? "You liked this drawing" : "Like this drawing (+25 for the artist)";
  }
  function customBox(s) {
    const box = $("skCustom");
    const show = !s.started && s.custom !== null && s.custom !== undefined;
    box.hidden = !show;
    if (!show || document.activeElement === $("customText")) return;
    const ticked = String((s.options || {}).words || "").split(",").includes("custom");
    box.innerHTML = `<label for="customText"><b>Your own words</b> <small>One per line or split with commas. Tick "Your own words" in Room → Leader to play with them${ticked ? " (ticked)" : ""}.</small></label>
      <textarea id="customText" rows="3" placeholder="e.g. Jerry the bot, Baron steal, Mario's cat"></textarea>
      <button id="customSave" class="btn" type="button">Save words (${s.custom.length})</button>`;
    $("customText").value = s.custom.join("\n");
    $("customSave").onclick = () => send("custom", { text: $("customText").value });
  }
  // The finished game's drawings, turned into pictures once.
  function render2img(st) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, W, H);
    st.forEach(x => drawOne(x, g));
    return c;
  }
  async function showGallery(s) {
    const box = $("gallery");
    if (!s.over || !s.drawings) { box.hidden = true; galleryFor = ""; return; }
    box.hidden = false;
    const key = s.result + "|" + s.drawings;
    if (galleryFor === key) return;
    galleryFor = key;
    box.innerHTML = `<h3>Gallery</h3><p class="small muted">Loading the drawings…</p>`;
    const res = await ask("gallery");
    if (galleryFor !== key) return;
    gallery = (res && res.gallery) || [];
    const best = s.best ? s.best.index : -1;
    box.innerHTML = `<h3>Gallery <small>${gallery.length} drawing${gallery.length === 1 ? "" : "s"} · click one to see it big</small>
      ${gallery.length ? '<button class="btn gal-all" type="button" title="Every drawing on one picture, to save or share">Save all as one picture</button>' : ""}</h3><div class="gal-grid"></div>`;
    const all = box.querySelector(".gal-all");
    if (all) all.addEventListener("click", poster);
    const grid = box.querySelector(".gal-grid");
    gallery.forEach((g, i) => {
      const fig = document.createElement("button");
      fig.type = "button";
      fig.className = "gal-item" + (i === best ? " best" : "");
      const img = new Image();
      img.alt = `${g.name} drew ${g.word}`;
      img.src = render2img(g.strokes).toDataURL("image/jpeg", .8);
      fig.appendChild(img);
      const cap = document.createElement("span");
      cap.className = "cap";
      cap.innerHTML = `<b></b><small></small>`;
      cap.querySelector("b").textContent = g.word;
      cap.querySelector("small").textContent = `${g.name} · ${g.got} got it${g.likes ? ` · ❤ ${g.likes}` : ""}`;
      fig.appendChild(cap);
      if (i === best) { const r = document.createElement("i"); r.className = "ribbon"; r.textContent = "Best drawing"; fig.appendChild(r); }
      fig.addEventListener("click", () => bigPicture(i));
      grid.appendChild(fig);
    });
  }
  // "Watch it drawn": the drawing again, stroke by stroke, over a few seconds (longer for busy drawings).
  let replayRaf = 0;
  function stopReplay() {
    cancelAnimationFrame(replayRaf);
    replayRaf = 0;
    const lb = $("galBig");
    if (!lb) return;
    lb.querySelector(".gal-replay").hidden = true;
    lb.querySelector("img").hidden = false;
    lb.querySelector("[data-replay]").textContent = "▶ Watch it drawn";
  }
  function replay(g) {
    const lb = $("galBig");
    if (!g || !lb) return;
    if (replayRaf) { stopReplay(); return; }
    const cv = lb.querySelector(".gal-replay"), c = cv.getContext("2d", { willReadFrequently: true });
    c.fillStyle = "#ffffff"; c.fillRect(0, 0, W, H);
    cv.hidden = false;
    lb.querySelector("img").hidden = true;
    lb.querySelector("[data-replay]").textContent = "■ Stop";
    // Every stroke costs its points (pairs); a shape or a fill counts as 12 so it lands with a little pause.
    const cost = st => (st.fill || st.sh) ? 12 : Math.max(1, st.p.length / 2);
    const total = g.strokes.reduce((n, st) => n + cost(st), 0);
    const ms = Math.max(2500, Math.min(9000, total * 6));
    let si = 0, done = 0, start = 0;          // si: stroke being drawn, done: points of it already on the canvas
    const step = now => {
      if (!start) start = now;
      let budget = total * Math.min(1, (now - start) / ms);
      let spent = 0;
      for (let k = 0; k < si; k++) spent += cost(g.strokes[k]);
      while (si < g.strokes.length) {
        const st = g.strokes[si], need = cost(st);
        if (st.fill || st.sh) {
          if (spent + need > budget) break;
          drawOne(st, c);
        } else {
          const upto = Math.min(st.p.length / 2, Math.floor(budget - spent));
          if (upto > done) { line({ ...st, p: st.p.slice(0, upto * 2) }, done * 2, c); done = upto; }
          if (upto < st.p.length / 2) break;
        }
        spent += need; si++; done = 0;
      }
      if (si >= g.strokes.length) { replayRaf = 0; setTimeout(() => { if (!replayRaf) lb.querySelector("[data-replay]").textContent = "▶ Watch again"; }, 0); return; }
      replayRaf = requestAnimationFrame(step);
    };
    replayRaf = requestAnimationFrame(step);
  }
  function bigPicture(i) {
    const g = gallery[i];
    if (!g) return;
    let lb = $("galBig");
    if (!lb) {
      lb = document.createElement("div");
      lb.id = "galBig";
      lb.className = "gal-big";
      lb.innerHTML = `<div class="gal-card"><div class="gal-pic"><img alt=""><canvas class="gal-replay" width="${W}" height="${H}" hidden aria-hidden="true"></canvas></div><div class="gal-row"><span class="t"><b></b><small></small></span>
        <button class="btn" type="button" data-replay title="Watch the drawing being drawn again">▶ Watch it drawn</button>
        <button class="btn" type="button" data-go="-1" aria-label="Previous">‹</button><button class="btn" type="button" data-go="1" aria-label="Next">›</button>
        <a class="btn primary" download>Save image</a><button class="btn" type="button" data-close>Close</button></div></div>`;
      lb.addEventListener("click", e => {
        if (e.target === lb || e.target.closest("[data-close]")) { lb.hidden = true; stopReplay(); }
        if (e.target.closest("[data-replay]")) replay(gallery[+lb.dataset.i]);
        const go = e.target.closest("[data-go]");
        if (go) bigPicture((+lb.dataset.i + +go.dataset.go + gallery.length) % gallery.length);
      });
      document.addEventListener("keydown", e => {
        if (lb.hidden) return;
        if (e.key === "Escape") { lb.hidden = true; stopReplay(); }
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") bigPicture((+lb.dataset.i + (e.key === "ArrowLeft" ? -1 : 1) + gallery.length) % gallery.length);
      });
      document.body.appendChild(lb);
    }
    lb.dataset.i = i;
    stopReplay();
    const url = render2img(g.strokes).toDataURL("image/png");
    lb.querySelector("img").src = url;
    lb.querySelector("img").alt = `${g.name} drew ${g.word}`;
    lb.querySelector(".t b").textContent = g.word;
    lb.querySelector(".t small").textContent = `by ${g.name} · ${g.got} got it${g.likes ? ` · ❤ ${g.likes}` : ""}`;
    const a = lb.querySelector("a");
    a.href = url;
    a.download = `ACE Sketch - ${g.name} - ${g.word}.png`.replace(/[\\/:*?"<>|]/g, "");
    lb.hidden = false;
  }
  $("likeBtn").addEventListener("click", () => { if (send) { send("like"); AceFX.sound("chime"); } });

  // ---- Clock --------------------------------------------------------------------------------
  function tickClock() {
    const s = state;
    if (!s || !s.started || s.over) { $("skClock").textContent = ""; return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const secs = s.phase === "reveal" ? "" : String(sec);
    if ($("skClock").textContent !== secs) $("skClock").textContent = secs;
    const clock = $("skClock").parentElement;
    clock.classList.toggle("low", s.phase === "draw" && left < 10);
    clock.classList.toggle("off", s.phase === "reveal");
    $("skRing").style.strokeDashoffset = String(119.4 * (1 - Math.min(1, left / phaseTotal)));
    if (s.phase === "draw" && left < 10 && left > 0 && sec !== lastSecond) AceFX.sound("tick");
    lastSecond = sec;
  }

  // ---- Page ---------------------------------------------------------------------------------
  function render(s) {
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    const pk = `${s.round}/${s.drawer}/${s.phase}`;
    if (pk !== phaseKey) { phaseKey = pk; phaseTotal = s.phase === "draw" ? (s.limit || s.remaining || 1) : Math.max(1, s.remaining || 1); }
    document.body.classList.toggle("sk-live", !!(s.started && !s.over));
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    const seated = api.me.role === "player";
    $("sketch").hidden = !!s.over;
    if (!s.started) {
      const ov = $("overlay");
      ov.hidden = false;
      ov.dataset.key = "";
      if (!ov.querySelector(".lobby-note")) {
        ov.innerHTML = `${PENCIL}<p class="lobby-note">Sketch &amp; Guess</p><p class="small"></p>`;
        strokes = []; paper(); drawingKey = "";
      }
      ov.querySelector(".small").textContent = s.isHost ? "Press Start game when everyone's in" : "Waiting for the leader to start";
      $("tools").hidden = true;
      $("sketch").classList.add("no-tools");
      $("skRound").textContent = "Lobby";
      $("skWho").textContent = "";
      tiles("", false);
      $("skClock").parentElement.classList.add("off");
    }

    if (s.started && !s.over) {
      // The picture: take the server's copy for a new drawing, a reconnect, or anything we missed.
      // The drawer keeps their own copy while drawing (theirs is ahead of the server's).
      const key = `${s.round}/${s.drawer}/${s.phase === "choose" ? "c" : "d"}`;
      if (key !== drawingKey || (!iDraw() && s.ink !== ink) || (iDraw() && !strokes.length && s.strokes.length)) {
        strokes = s.strokes.map(st => ({ ...st, p: st.p.slice() }));
        redraw();
      }
      if (key !== drawingKey) redoStack = [];
      drawingKey = key;
      ink = s.ink;

      $("skRound").textContent = `Round ${s.round} of ${s.rounds}`;
      const who = $("skWho");
      who.textContent = s.phase === "reveal" ? "Time's up" : s.drawer === s.you ? (s.phase === "choose" ? "Your turn to draw" : "You're drawing")
        : `${s.drawerName} is ${s.phase === "choose" ? "picking" : "drawing"}`;
      who.className = "sk-who" + (s.drawer === s.you ? " me" : "");
      tiles(s.phase === "draw" || s.phase === "reveal" ? (s.word || s.mask) : "", !!s.word);
      tierChip(s);

      // Overlay: picking a word, or the answer between drawings.
      const ov = $("overlay");
      ov.hidden = s.phase === "draw";
      const ovKey = s.phase === "choose" && s.picks.length ? `${s.round}/${s.drawer}/${s.picks.join("|")}` : "";
      if (s.phase === "choose" && s.picks.length) {
        // Built once per pick, so a tap isn't lost when an update lands mid-click.
        if (ov.dataset.key !== ovKey) {
          ov.innerHTML = `<p class="small">Your turn</p><p>Pick a word to draw</p><div class="picks">${s.picks.map((w, i) => `<button type="button" class="pick" data-i="${i}"><span class="w"></span><span class="meta"></span></button>`).join("")}</div>
            <p class="pick-note">Harder words score more, for you and the guessers.</p>`;
          ov.querySelectorAll("button").forEach(b => {
            const i = +b.dataset.i, w = s.picks[i], t = (s.pickTiers || [])[i];
            b.querySelector(".w").textContent = w;
            // Under the word: its letters, and how hard it is (with the real guess rate once enough people have seen it).
            const letters = w.replace(/[^\p{L}\p{N}]/gu, "").length;
            b.querySelector(".meta").textContent = `${letters} letters` + (t ? ` · ${TIER_NAME[t.tier]}${t.bonus > 1 ? ` ×${t.bonus}` : ""}` : "");
            if (t) { b.classList.add("t-" + t.tier); if (t.rate !== null && t.rate !== undefined) b.title = `${Math.round(t.rate * 100)}% of people have guessed this one`; }
            b.addEventListener("click", () => send("choose", { choice: i }));
          });
        }
      } else if (s.phase === "choose") {
        ov.innerHTML = `${PENCIL}<p></p><p class="small">Get ready to guess</p>`;
        ov.querySelector("p").textContent = `${s.drawerName} is picking a word…`;
      } else if (s.phase === "reveal") {
        // The reveal card: the word, then who got it in the order they got it, how long it took and what it scored.
        const revKey = `rev/${s.round}/${s.drawer}/${(s.got || []).length}/${s.drawerGain}`;
        if (ov.dataset.rev !== revKey) {
          ov.dataset.rev = revKey;
          ov.innerHTML = `<p class="small">The word was</p><p class="answer-word"></p><ol class="got-list"></ol><p class="got"></p>`;
          ov.querySelector(".answer-word").textContent = s.word;
          const list = ov.querySelector(".got-list");
          (s.got || []).forEach((r, i) => {
            const li = document.createElement("li");
            li.style.setProperty("--i", i);
            li.innerHTML = `<b></b><span class="t"></span><span class="p"></span>`;
            li.querySelector("b").textContent = (i === 0 ? "⚡ " : "") + r.name;
            li.querySelector(".t").textContent = r.secs !== null && r.secs !== undefined ? `${Number(r.secs).toFixed(1)}s` : "";
            li.querySelector(".p").textContent = `+${r.pts}`;
            list.appendChild(li);
          });
          ov.querySelector(".got").textContent = (s.got || []).length
            ? (s.drawerGain ? `${s.drawerName} earns +${s.drawerGain} for the drawing` : "")
            : "Nobody got it this time.";
        }
      }
      ov.dataset.key = ovKey;
      if (s.phase !== "reveal") ov.dataset.rev = "";
      $("tools").hidden = !iDraw();
      $("sketch").classList.toggle("no-tools", !iDraw());
      paintTools();
      const guessing = s.phase === "draw" && !s.iGuessed && s.drawer !== s.you;
      $("guess").placeholder = guessing ? "Type your guess…" : "Chat…";
      $("guess").disabled = !seated;

      if (prevPhase !== s.phase) {
        // A guesser on a computer can just start typing: the guess box gets the focus as the drawing starts.
        if (s.phase === "draw" && guessing && seated && matchMedia("(pointer: fine)").matches && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || "")) $("guess").focus({ preventScroll: true });
        if (s.phase === "draw") AceFX.sound("flip");
        if (s.phase === "reveal") AceFX.sound(s.iGuessed || s.drawer === s.you ? "chime" : "flip");
      }
    }
    chat(s);
    board(s);
    podium(s);
    awards(s);
    likeButton(s);
    customBox(s);
    showGallery(s);
    prevPhase = s.phase;

    if (!s.started) {
      api.status("Lobby", "Take turns drawing. Guess fast for more points.");
      api.hint(seated && s.isHost ? "" : seated ? "You've got a seat. Waiting for the leader to start." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Start game for another round." : "Waiting for the leader to start another game.");
    } else if (s.phase === "choose") {
      api.status(s.drawer === s.you ? "Your turn to draw" : `${s.drawerName} is up`, "Picking a word…", s.drawer === s.you ? "go" : "");
      api.hint(s.drawer === s.you ? "Pick one of the three words." : "");
    } else if (s.phase === "draw") {
      if (s.drawer === s.you) {
        api.status("Draw it!", s.tier === "hard" ? "A hard one: worth ×1.5. No letters or numbers." : "No letters or numbers. Let the picture do the talking.", "go");
        api.hint("");
      } else {
        api.status(`${s.drawerName} is drawing`, s.iGuessed ? "You got it! Chat stays between people who know the word." : "Type your guess below.", s.iGuessed ? "win" : "");
        api.hint(seated ? "" : "You're watching. Take a seat to join in.");
      }
    } else {
      api.status(`It was: ${s.word}`, "");
      api.hint("");
    }
    tickClock();
  }

  // How hard the word on the board is, next to who's drawing: a medium or hard word scores more for everyone.
  function tierChip(s) {
    const chip = $("skTier");
    const t = s.started && !s.over && (s.phase === "draw" || s.phase === "reveal") ? s.tier : "";
    chip.hidden = !t || t === "easy";
    if (chip.hidden) return;
    chip.className = "sk-tier t-" + t;
    chip.textContent = `${TIER_NAME[t]} ×${t === "hard" ? 1.5 : 1.25}`;
    chip.title = "Harder words are worth more points for the guessers and the drawer";
  }

  // ---- End of game: awards, and the whole gallery as one picture --------------------------------------
  let awardsKey = "";
  function awards(s) {
    const box = $("skAwards");
    const list = s.over ? s.awards || [] : [];
    box.hidden = !list.length;
    const key = JSON.stringify(list);
    if (!list.length || key === awardsKey) return;
    awardsKey = key;
    const ICONS = { fast: "⚡", sharp: "👁", artist: "🎨", hard: "🧠", liked: "❤" };
    box.innerHTML = `<h3>Awards</h3><div class="aw-row"></div>`;
    list.forEach((a, i) => {
      const card = document.createElement("div");
      card.className = "aw aw-" + a.key;
      card.style.setProperty("--i", i);
      card.innerHTML = `<i aria-hidden="true"></i><small></small><b></b><span></span>`;
      card.querySelector("i").textContent = ICONS[a.key] || "★";
      card.querySelector("small").textContent = a.title;
      card.querySelector("b").textContent = a.name;
      card.querySelector("span").textContent = a.detail;
      box.querySelector(".aw-row").appendChild(card);
    });
  }
  // Every drawing of the game on one sheet (a grid of polaroids with the word and the artist), to save and
  // drop in Discord. Built from the same strokes as the gallery, so it's sharp at any size.
  function poster() {
    if (!gallery.length) return;
    const cols = gallery.length <= 4 ? 2 : gallery.length <= 9 ? 3 : 4, rows = Math.ceil(gallery.length / cols);
    const tw = 480, th = 360, pad = 28, capH = 64, head = 110;
    const c = document.createElement("canvas");
    c.width = pad + cols * (tw + pad);
    c.height = head + rows * (th + capH + pad) + pad;
    const g = c.getContext("2d");
    g.fillStyle = "#1f1a17"; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#f3ead8"; g.font = "700 46px Rajdhani, sans-serif"; g.textBaseline = "middle";
    g.fillText("ACE Sketch & Guess", pad, head / 2 - 8);
    g.fillStyle = "#b9ad97"; g.font = "500 22px Manrope, sans-serif";
    g.fillText(`${new Date().toLocaleDateString()} · ${gallery.length} drawings`, pad, head / 2 + 30);
    gallery.forEach((d, i) => {
      const x = pad + (i % cols) * (tw + pad), y = head + Math.floor(i / cols) * (th + capH + pad);
      g.fillStyle = "#fbf8ef"; g.fillRect(x - 8, y - 8, tw + 16, th + capH + 8);
      g.drawImage(render2img(d.strokes), x, y, tw, th);
      g.fillStyle = "#1d1b24"; g.font = "700 26px Rajdhani, sans-serif";
      g.fillText(d.word, x + 4, y + th + 22, tw - 8);
      g.fillStyle = "#6b6380"; g.font = "500 17px Manrope, sans-serif";
      g.fillText(`${d.name} · ${d.got} got it${d.likes ? ` · ❤ ${d.likes}` : ""}`, x + 4, y + th + 48, tw - 8);
    });
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = `ACE Sketch - gallery ${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  }

  // The word as letter tiles: blanks for hidden letters, a pop when a hint letter turns up.
  function tiles(text, known) {
    const box = $("skWord");
    box.className = "sk-word" + (known ? " known" : "");
    if (box.dataset.text === text + known) return;
    const was = prevMask;
    box.dataset.text = text + known;
    prevMask = known ? "" : text;
    box.replaceChildren();
    [...text].forEach((c, i) => {
      const t = document.createElement("span");
      if (c === " ") t.className = "tile gap";
      else if (c === "_") t.className = "tile blank";
      else if (!/[\p{L}\p{N}]/u.test(c)) { t.className = "tile punct"; t.textContent = c; }
      else { t.className = "tile" + (!known && was[i] === "_" ? " hint" : ""); t.textContent = c; }
      box.appendChild(t);
    });
    box.setAttribute("aria-label", known ? text : `${text.replace(/[^_]/g, "").length} letters to guess`);
  }

  function chat(s) {
    const list = $("chat");
    const msgs = s.chat || [];
    const key = msgs.length + "|" + (msgs.length ? msgs[msgs.length - 1].text : "");
    if (key === chatKey) return;
    const fresh = chatKey !== "";
    chatKey = key;
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.innerHTML = "";
    msgs.forEach(m => {
      const li = document.createElement("li");
      li.className = "m-" + m.kind;
      if (m.name) { const b = document.createElement("b"); b.textContent = m.name + ": "; li.appendChild(b); }
      li.appendChild(document.createTextNode(m.text));
      list.appendChild(li);
    });
    if (atEnd || !fresh) list.scrollTop = list.scrollHeight;
    const last = msgs[msgs.length - 1];
    if (fresh && last && last.kind === "right") AceFX.sound("ding");
    if (fresh && last && last.kind === "close") AceFX.sound("flick");
  }

  function board(s) {
    const box = $("board");
    const before = AceFX.snap(box);
    box.innerHTML = "";
    const rows = s.started ? s.board : s.players.filter(p => p.role === "player").map(p => ({ id: p.id, name: p.name, score: 0, online: p.online }));
    if (!rows.length) box.innerHTML = '<li class="muted">Nobody has a seat yet.</li>';
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      li.className = (r.id === s.you ? "me " : "") + (r.online === false ? "away " : "") +
        ((s.winners || []).includes(r.id) ? "winner " : "") + (r.guessed ? "answered " : "") + (r.drawing ? "drawing " : "");
      li.dataset.key = r.id;
      li.innerHTML = `<span class="rank">${i + 1}</span><span class="who"><b></b><small></small></span><small class="gain"></small><span class="pts"></span>`;
      const seat = s.seats.findIndex(x => x.id === r.id);
      li.insertBefore(AceFX.avatar(r.name, seat >= 0 ? seat : 8, r.drawing ? "turn" : ""), li.querySelector(".who"));
      li.querySelector(".who b").textContent = r.name;
      li.querySelector(".who small").textContent = r.drawing ? "✏️ drawing" : r.guessed ? "✓ guessed it" : r.online === false ? "away" : (s.winners || []).includes(r.id) ? "🏆 winner" : "";
      li.querySelector(".gain").textContent = r.gained ? `+${r.gained}` : "";
      const was = shownScores[r.id] ?? r.score;
      if (was !== r.score) AceFX.countUp(li.querySelector(".pts"), was, r.score);
      else li.querySelector(".pts").textContent = r.score;
      shownScores[r.id] = r.score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shownScores = {};
  }

  function podium(s) {
    const box = $("podium");
    box.hidden = !s.over || !s.board;
    if (box.hidden) return;
    box.innerHTML = "";
    const top = s.board.slice(0, 3);
    [1, 0, 2].forEach(k => {
      const r = top[k];
      if (!r) return;
      const d = document.createElement("div");
      d.className = "step p" + (k + 1);
      d.appendChild(AceFX.avatar(r.name, s.seats.findIndex(x => x.id === r.id), "lg"));
      const name = document.createElement("b");
      name.textContent = r.name;
      const pts = document.createElement("span");
      pts.textContent = `${r.score} pts`;
      const block = document.createElement("div");
      block.className = "block";
      block.textContent = k + 1;
      d.append(name, pts, block);
      box.appendChild(d);
    });
  }

  // Guessers don't need to click the box first: typing a letter anywhere on the page starts a guess.
  document.addEventListener("keydown", e => {
    const s = state;
    if (!s || !s.started || s.over || s.phase !== "draw" || s.drawer === s.you || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length !== 1 || /INPUT|TEXTAREA|SELECT|BUTTON/.test((document.activeElement || {}).tagName || "")) return;
    if ($("galBig") && !$("galBig").hidden) return;
    const box = $("guess");
    if (box.disabled) return;
    box.focus({ preventScroll: true });              // the key itself lands in the box as it now has the focus
  });

  $("guessForm").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("guess").value.trim();
    if (!text || !send) return;
    send("guess", { text });
    $("guess").value = "";
  });

  paper();
  buildTools();
  AceRoom.start({
    game: "sketch",
    title: "Sketch & Guess",
    blurb: "Take turns drawing a secret word while everyone else races to guess it.",
    players: "2 to 16 players; late arrivals can jump in.",
    canSkip: true,
    options: [
      { key: "words", label: "Words (tick as many as you like)", multi: true,
        choices: [["everyday", "Everyday things"], ["gaming", "Gaming things"], ["actions", "Actions"], ["places", "Places"],
                  ["food", "Food and drink"], ["animals", "Animals"], ["minecraft", "Minecraft things"], ["aussie", "Aussie things"],
                  ["league", "League things"], ["champions", "League champions"], ["agents", "VALORANT agents"],
                  ["hard", "Hard mode"], ["custom", "Your own words"]] },
      { key: "rounds", label: "Rounds", choices: [["2", "2 rounds"], ["1", "1 round"], ["3", "3 rounds"], ["4", "4 rounds"]] },
      { key: "time", label: "Drawing time", choices: [["80", "80 seconds to draw"], ["60", "60 seconds"], ["100", "100 seconds"], ["120", "120 seconds"]] },
      { key: "hints", label: "Letter hints", choices: [["2", "2 letter hints"], ["0", "No letter hints"], ["lots", "Lots of hints"]] },
    ],
    myTurn: s => s.phase === "choose" && s.drawer === s.you,
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const id = s.seats[i] && s.seats[i].id, r = (s.board || []).find(x => x.id === id);
      return r ? `${r.score} pts` : "";
    },
    rules: `<ol>
      <li>Everyone takes a turn to draw. The drawer picks one of three words (usually one easy, one medium, one hard) and has a time limit to draw it.</li>
      <li>Medium words are worth ×1.25 and hard ones ×1.5, for the guessers and the drawer. How hard a word is comes from how often ACE has actually guessed it.</li>
      <li>Everyone else types guesses in the chat. A right guess isn't shown to the others; it scores up to 500 points, more the faster you are (and a bonus for being first).</li>
      <li>The drawer scores for every person who gets it.</li>
      <li>Blanks show how long the word is, and a letter or two appears as time runs down (the leader can turn these off or up). The drawer can also give a letter away with the bulb button. "Really close!" means you're one letter off, and the drawer hears about it too.</li>
      <li>Draw something! If the paper's still blank after 25 seconds, the turn is skipped.</li>
      <li>Once you've guessed it, your chat only goes to the drawer and others who know the word. No letters or numbers in drawings!</li>
      <li>Like a drawing with the heart once you've guessed it (or when the word is shown): +25 for the artist. The most liked one is the game's Best drawing.</li>
      <li>At the end: awards (quickest guess, sharpest eye, clearest artist and more) and the Gallery of every drawing. Click one to see it big, watch it being drawn or save it, or save them all as one picture.</li>
    </ol>
    <p class="muted small">Drawing tools: colours, four sizes, pen, eraser, paint bucket, straight line, box and circle (outline or solid), undo, redo, clear and a letter hint.
    Keys: B pen, E eraser, F bucket, L line, R box, O circle, 1 to 4 sizes, Ctrl+Z undo, Ctrl+Y redo, H hint. Guessers can just start typing. The leader can add your own words in the lobby.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      if (!socket && a.socket) { socket = a.socket; socket.on("live", m => { if (!iDraw()) { apply(m); ink = m.v; } }); }
      render(s);
    },
  });
})();
