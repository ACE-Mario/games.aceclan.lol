// ACE Cryptic, online. Everyone in the room types into one shared grid. The server
// (server/games/cryptic.py) keeps the answers; this page draws the newspaper grid and the clue
// lists, sends each letter as it's typed (and shows it straight away), and shows where everyone
// else's cursor is, in their colour.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FX = window.AceFX;
  const coarse = matchMedia("(pointer: coarse)").matches;

  let S = null, api = null;
  let builtKey = "";
  let N = 0, white = new Set(), entries = [], at = {}, numAt = {};
  let sel = null;                     // { key: "r,c", dir: "a" | "d" }
  const pending = {};                 // key -> { ch, t }: letters typed here the server hasn't echoed yet
  const peers = {};                   // player id -> { cell, dir }
  let recvAt = 0, elapsedAt = 0, running = false;
  let doneShownFor = "", liveHooked = false, sureTimer = 0;
  // Dec 29: pencil mode (letters go in as guesses, grey for everyone), the clue note being
  // written (so a redraw doesn't wipe it), and each clue's scratch pad (only you see it).
  let pencilOn = false, pencilSet = new Set(), noteEditing = null;
  const scratch = {};                 // entry index -> { pool: "LETTERS", slots: ["", "A", ...] }

  // ---- Helpers --------------------------------------------------------------------------
  const K = (r, c) => r + "," + c;
  const rc = key => key.split(",").map(Number);
  const cellsOf = e => Array.from({ length: e.len }, (_, i) => e.dir === "a" ? K(e.row, e.col + i) : K(e.row + i, e.col));
  const label = e => `${e.num} ${e.dir === "a" ? "across" : "down"}`;
  const seatIndex = pid => { const i = S ? S.players.findIndex(x => x.id === pid) : -1; return i < 0 ? 8 : i; };
  const colorOf = pid => FX.color(seatIndex(pid));
  const nameOf = pid => (S && S.names && S.names[pid]) || (S && (S.players.find(p => p.id === pid) || {}).name) || "Someone";
  const solvedCount = () => entries.filter(e => e.solved).length;
  const clock = secs => {
    secs = Math.max(0, Math.floor(secs));
    const h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = secs % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  };

  function letter(key) {
    const p = pending[key];
    if (p && Date.now() - p.t < 4000) {
      if ((S.fill[key] || "") === p.ch) delete pending[key];
      else return p.ch;
    } else if (p) delete pending[key];
    return S.fill[key] || "";
  }
  // A square's letter is pencilled (a guess) if it went in with the pencil on. Letters typed
  // here that the server hasn't echoed yet use the mode they were typed in.
  function pencilled(key) {
    const p = pending[key];
    if (p && Date.now() - p.t < 4000) return !!p.p;
    return pencilSet.has(key);
  }
  // Where a multi-word answer breaks: (5,4) gets a thick bar after the 5th letter, (3-4) a dash.
  function breaks(e) {
    const out = {};
    let n = 0;
    for (const part of String(e.enum || "").split(/([,-])/)) {
      if (part === ",") out[n - 1] = "bar";
      else if (part === "-") out[n - 1] = "dash";
      else n += parseInt(part, 10) || 0;
    }
    delete out[e.len - 1];
    return out;
  }
  function locked(key) {
    if (!S) return true;
    if (S.revealed.includes(key)) return true;
    if (!S.ticks) return false;
    const hit = at[key] || {};
    return ["a", "d"].some(d => hit[d] != null && entries[hit[d]].solved);
  }
  const entryOf = (key, dir) => { const i = (at[key] || {})[dir]; return i == null ? null : entries[i]; };
  const indexOf = e => entries.indexOf(e);

  // ---- Building the grid (once per puzzle) ----------------------------------------------
  function build(s) {
    N = s.size;
    white = new Set(s.cells);
    at = {}; numAt = {};
    entries.forEach(e => cellsOf(e).forEach(k => { (at[k] = at[k] || {})[e.dir] = indexOf(e); }));
    entries.forEach(e => { numAt[K(e.row, e.col)] = e.num; });
    const grid = $("grid");
    grid.style.setProperty("--n", N);
    grid.innerHTML = "";
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const key = K(r, c);
        const d = document.createElement("div");
        if (!white.has(key)) { d.className = "cx-sq block"; grid.appendChild(d); continue; }
        d.className = "cx-sq";
        d.dataset.k = key;
        d.setAttribute("role", "gridcell");
        d.innerHTML = (numAt[key] ? `<small>${numAt[key]}</small>` : "") + `<b></b><i class="own"></i><em class="tag"></em>`;
        grid.appendChild(d);
      }
    }
    // Dec 29: word breaks drawn on the grid (bar or dash on the right of / under the square)
    for (const e of entries) {
      const cells = cellsOf(e);
      for (const [i, kind] of Object.entries(breaks(e))) {
        const d = grid.querySelector(`.cx-sq[data-k="${cells[+i]}"]`);
        if (d) d.insertAdjacentHTML("beforeend", `<s class="brk ${kind}-${e.dir === "a" ? "r" : "b"}"></s>`);
      }
    }
    sel = null;
    const first = entries[0];
    if (first) select(K(first.row, first.col), first.dir, false);
  }

  // ---- Drawing --------------------------------------------------------------------------
  function draw() {
    if (!S || !S.cells) return;
    const cur = sel ? entryOf(sel.key, sel.dir) : null;
    const curCells = new Set(cur ? cellsOf(cur) : []);
    const peerCells = {}, peerWords = {};
    for (const [pid, p] of Object.entries(peers)) {
      if (pid === S.you || !white.has(p.cell)) continue;
      const online = S.players.find(x => x.id === pid && x.online);
      if (!online) continue;
      peerCells[p.cell] = pid;
      const e = entryOf(p.cell, p.dir) || entryOf(p.cell, p.dir === "a" ? "d" : "a");
      if (e) cellsOf(e).forEach(k => { if (!peerWords[k]) peerWords[k] = pid; });
    }
    const wrong = new Set(S.wrong), revealed = new Set(S.revealed);
    for (const d of $("grid").children) {
      const key = d.dataset.k;
      if (!key) continue;
      const ch = letter(key);
      d.querySelector("b").textContent = ch;
      const by = S.by[key];
      const own = d.querySelector(".own");
      own.style.background = ch && by && !revealed.has(key) ? colorOf(by) : "transparent";
      d.classList.toggle("on", !!sel && sel.key === key);
      d.classList.toggle("word", curCells.has(key));
      d.classList.toggle("wrong", wrong.has(key) && !!ch);
      d.classList.toggle("revealed", revealed.has(key));
      d.classList.toggle("locked", locked(key) && !revealed.has(key));
      d.classList.toggle("pending", !!pending[key]);
      d.classList.toggle("pencil", !!ch && pencilled(key));
      const pw = peerWords[key], pc = peerCells[key];
      d.classList.toggle("peer-word", !!pw && !curCells.has(key));
      d.classList.toggle("peer", !!pc);
      if (pw || pc) d.style.setProperty("--pc", colorOf(pc || pw)); else d.style.removeProperty("--pc");
      const tag = d.querySelector(".tag");
      tag.textContent = pc ? nameOf(pc) : "";
    }
    drawCurrent(cur);
    drawNote(cur);
    drawLists(cur);
    drawBar();
    drawTools(cur);
  }

  // Who else is on a clue right now (online people whose cursor is in it).
  function peersOn(e) {
    return Object.entries(peers).filter(([pid, p]) => pid !== S.you && entryOf(p.cell, p.dir) === e
      && S.players.some(x => x.id === pid && x.online)).map(([pid]) => pid);
  }
  const noteOf = e => (S.notes || {})[indexOf(e)] || null;

  function clueHTML(e) {
    let html = "", pos = 0;
    const text = e.clue;
    const marks = [];
    for (const d of e.defs || []) {
      const i = text.indexOf(d, pos);
      if (i >= 0) { marks.push([i, i + d.length]); pos = i + d.length; }
    }
    pos = 0;
    for (const [a, b] of marks) {
      html += esc(text.slice(pos, a)) + `<u class="def" title="The definition">${esc(text.slice(a, b))}</u>`;
      pos = b;
    }
    return html + esc(text.slice(pos)) + ` <span class="enum">(${esc(e.enum)})</span>`;
  }

  function drawCurrent(cur) {
    const box = $("current");
    if (!cur) { box.innerHTML = ""; return; }
    const others = peersOn(cur);
    // Dec 29: back / next arrows either side, so phones can step through clues without the lists
    box.innerHTML = `<button type="button" class="cx-go" data-go="-1" aria-label="Previous clue">‹</button>`
      + `<button type="button" class="cx-go next" data-go="1" aria-label="Next clue">›</button>`
      + `<span class="cx-num">${esc(label(cur))}</span><span class="cx-clue">${clueHTML(cur)}</span>`
      + (others.length ? `<span class="cx-with">${others.map(pid => `<i style="--pc:${colorOf(pid)}">${esc(nameOf(pid))}</i>`).join("")} here too</span>` : "")
      + (cur.solved ? `<span class="cx-how"><b>${esc(cur.answer)}</b> ${esc(cur.how)}${cur.by ? ` <small>Solved by ${esc(cur.by)}</small>` : ""}</span>` : "");
  }

  // The shared note on the clue you're on: shown to everyone, anyone can write or change it.
  function drawNote(cur) {
    const box = $("noteRow");
    if (!cur || S.phase !== "solving" && !noteOf(cur)) { box.hidden = true; noteEditing = null; return; }
    box.hidden = false;
    const i = indexOf(cur);
    if (noteEditing === i) return;                      // you're typing: leave the box alone
    noteEditing = null;
    const n = noteOf(cur);
    const can = S.phase === "solving";
    box.innerHTML = n
      ? `<span class="cx-note" style="--pc:${colorOf(n.by)}"><b>${esc(nameOf(n.by))}:</b> ${esc(n.text)}</span>`
        + (can ? `<button type="button" class="cx-link" data-note="edit">Change</button><button type="button" class="cx-link" data-note="clear">Clear</button>` : "")
      : (can ? `<button type="button" class="cx-link" data-note="edit">+ Note for everyone on ${esc(label(cur))}</button>` : "");
  }
  function editNote() {
    const cur = sel && entryOf(sel.key, sel.dir);
    if (!cur) return;
    noteEditing = indexOf(cur);
    const n = noteOf(cur);
    const box = $("noteRow");
    box.innerHTML = `<form class="cx-note-form"><input maxlength="90" placeholder="e.g. anagram of TEACHERS? or: definition is 'bird'" value="${esc(n ? n.text : "")}">`
      + `<button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-note="cancel">Cancel</button></form>`;
    const input = box.querySelector("input");
    input.focus();
    input.addEventListener("keydown", ev => { if (ev.key === "Escape") { noteEditing = null; draw(); } });
  }
  $("noteRow").addEventListener("click", ev => {
    const b = ev.target.closest("[data-note]");
    if (!b) return;
    const cur = sel && entryOf(sel.key, sel.dir);
    if (b.dataset.note === "edit") editNote();
    else if (b.dataset.note === "clear" && cur) api.send("note", { entry: indexOf(cur), text: "" });
    else if (b.dataset.note === "cancel") { noteEditing = null; draw(); }
  });
  $("noteRow").addEventListener("submit", ev => {
    ev.preventDefault();
    const input = ev.target.querySelector("input");
    if (noteEditing != null && input) api.send("note", { entry: noteEditing, text: input.value });
    noteEditing = null;
    draw();
  });

  function drawLists(cur) {
    const crossing = sel ? entryOf(sel.key, sel.dir === "a" ? "d" : "a") : null;
    for (const [dir, id] of [["a", "across"], ["d", "down"]]) {
      const ol = $(id);
      const list = entries.filter(e => e.dir === dir);
      if (ol.childElementCount !== list.length || ol.dataset.no !== S.no) {
        ol.dataset.no = S.no;
        ol.innerHTML = "";
        for (const e of list) {
          const li = document.createElement("li");
          li.dataset.i = indexOf(e);
          li.addEventListener("click", () => select(K(e.row, e.col), e.dir, true));
          ol.appendChild(li);
        }
      }
      for (const li of ol.children) {
        const e = entries[+li.dataset.i];
        const filled = cellsOf(e).every(k => letter(k));
        const note = noteOf(e), here = peersOn(e);
        const sig = [e.clue, (e.defs || []).join("|"), e.solved, e.by, filled, note && note.text, note && note.by, here.join(",")].join("~");
        if (li.dataset.sig !== sig) {
          li.dataset.sig = sig;
          li.innerHTML = `<b class="n">${e.num}</b><span class="t">${clueHTML(e)}`
            + (e.solved ? `<span class="how"><b>${esc(e.answer)}</b> ${esc(e.how)}${e.by ? ` · ${esc(e.by)}` : ""}</span>` : "")
            + (note ? `<span class="note" style="--pc:${colorOf(note.by)}">${esc(note.text)}</span>` : "") + `</span>`
            + `<span class="end">${here.map(pid => `<i class="dot" style="--pc:${colorOf(pid)}" title="${esc(nameOf(pid))} is here"></i>`).join("")}`
            + (e.solved ? `<span class="tick" aria-label="Solved">✓</span>` : "") + `</span>`;
        }
        li.classList.toggle("solved", !!e.solved);
        li.classList.toggle("filled", filled && !e.solved);
        li.classList.toggle("on", e === cur);
        li.classList.toggle("cross", e === crossing);
      }
    }
    const on = document.querySelector(".cx-list li.on");
    if (on && on.dataset.i !== drawLists.last) {
      drawLists.last = on.dataset.i;
      const box = on.closest(".cx-lists");
      const top = on.offsetTop - box.offsetTop, h = on.offsetHeight;
      if (top < box.scrollTop || top + h > box.scrollTop + box.clientHeight) box.scrollTo({ top: Math.max(0, top - 40), behavior: "smooth" });
    }
  }

  function drawBar() {
    $("title").textContent = `Cryptic No. ${S.no}`;
    $("progress").textContent = `${solvedCount()}/${entries.length} answers` + (S.ticks || S.phase === "done" ? "" : " ticked");
    if (!S.ticks && S.phase !== "done") {
      const full = entries.filter(e => cellsOf(e).every(k => letter(k))).length;
      $("progress").textContent = `${full}/${entries.length} filled`;
    }
    const ul = $("people");
    ul.innerHTML = "";
    for (const p of S.players.filter(p => p.online && !p.bot)) {
      const li = document.createElement("li");
      li.style.setProperty("--pc", colorOf(p.id));
      li.title = p.name + (p.id === S.you ? " (you)" : "");
      li.textContent = p.name.slice(0, 1).toUpperCase();
      ul.appendChild(li);
    }
  }

  function drawTools(cur) {
    // Check, reveal and hint only exist when they've been switched on (through Jerry).
    const allow = S.allow || {};
    const can = S.phase === "solving" && (S.mySeat !== null || S.lateJoin);
    for (const b of $("tools").querySelectorAll("[data-do]")) {
      if (b.dataset.do === "wheel") continue;
      if (b.dataset.do === "pencil") { b.classList.toggle("on", pencilOn); b.setAttribute("aria-pressed", pencilOn); continue; }
      const kind = b.dataset.do.split("-")[0];
      b.hidden = !allow[kind];
      b.disabled = !can || !cur || (kind === "hint" && (cur.defs || cur.solved));
    }
  }

  setInterval(() => {
    if (!S || !S.cells) return;
    const secs = running ? elapsedAt + (Date.now() - recvAt) / 1000 : elapsedAt;
    $("timer").textContent = clock(secs);
  }, 500);

  // ---- Selecting and typing -------------------------------------------------------------
  function select(key, dir, focusList) {
    if (!white.has(key)) return;
    const hit = at[key] || {};
    if (hit[dir] == null) dir = dir === "a" ? "d" : "a";
    const changed = !sel || sel.key !== key || sel.dir !== dir;
    sel = { key, dir };
    if (changed && api && api.socket) api.socket.emit("live", { type: "cursor", cell: key, dir });
    draw();
    if (focusList === true && coarse) $("grid").scrollIntoView({ block: "nearest" });
  }

  function step(delta, skipLocked) {
    const e = entryOf(sel.key, sel.dir);
    if (!e) return;
    const cells = cellsOf(e);
    let i = cells.indexOf(sel.key);
    for (let n = 0; n < cells.length; n++) {
      const j = i + delta;
      if (j < 0 || j >= cells.length) return;
      i = j;
      if (!skipLocked || !locked(cells[i])) break;
    }
    select(cells[i], sel.dir);
  }

  // Typing over a square that's locked (ticked or revealed) just moves past it, so typing a
  // whole answer always lines up with the squares.
  function put(ch) {
    if (!sel || S.phase !== "solving") return;
    const key = sel.key;
    if (!locked(key)) {
      pending[key] = { ch, t: Date.now(), p: pencilOn && !!ch };
      api.send("fill", { cells: [pencilOn && ch ? [key, ch, "p"] : [key, ch]] });
    }
    if (ch) step(1, false);
    else draw();
  }

  function backspace() {
    if (!sel || S.phase !== "solving") return;
    if (letter(sel.key) && !locked(sel.key)) { put(""); return; }
    const e = entryOf(sel.key, sel.dir);
    if (!e) return;
    const cells = cellsOf(e);
    let i = cells.indexOf(sel.key);
    while (i > 0) {
      i--;
      if (!locked(cells[i])) { select(cells[i], sel.dir); put(""); return; }
    }
  }

  function move(dr, dc) {
    if (!sel) return;
    const want = dr ? "d" : "a";
    if (sel.dir !== want && (at[sel.key] || {})[want] != null) { select(sel.key, want); return; }
    let [r, c] = rc(sel.key);
    for (let n = 0; n < N; n++) {
      r += dr; c += dc;
      if (r < 0 || c < 0 || r >= N || c >= N) return;
      if (white.has(K(r, c))) { select(K(r, c), want); return; }
    }
  }

  function nextEntry(back) {
    const cur = sel && entryOf(sel.key, sel.dir);
    const order = [...entries.filter(e => e.dir === "a"), ...entries.filter(e => e.dir === "d")];
    let j = cur ? order.indexOf(cur) : back ? 0 : -1;    // nothing picked yet: start at the first (or, going back, the last)
    for (let n = 0; n < order.length; n++) {
      j = (j + (back ? -1 : 1) + order.length) % order.length;
      if (!order[j].solved || n === order.length - 1) break;
    }
    const e = order[j];
    const cells = cellsOf(e);
    select(cells.find(k => !letter(k)) || cells[0], e.dir, true);
  }

  document.addEventListener("keydown", ev => {
    if (!S || !S.cells || $("play").hidden || !$("wheel").hidden) return;
    const t = ev.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (document.body.classList.contains("stage-open")) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = ev.key;
    if (/^[a-z]$/i.test(k)) { put(k.toUpperCase()); ev.preventDefault(); }
    else if (k === "Backspace") { backspace(); ev.preventDefault(); }
    else if (k === "Delete") { if (sel && !locked(sel.key)) put(""); ev.preventDefault(); }
    else if (k === ".") { togglePencil(); ev.preventDefault(); }
    else if (k === "ArrowLeft") { move(0, -1); ev.preventDefault(); }
    else if (k === "ArrowRight") { move(0, 1); ev.preventDefault(); }
    else if (k === "ArrowUp") { move(-1, 0); ev.preventDefault(); }
    else if (k === "ArrowDown") { move(1, 0); ev.preventDefault(); }
    else if (k === "Tab" || k === "Enter") { nextEntry(ev.shiftKey); ev.preventDefault(); }
    else if (k === " ") { if (sel) select(sel.key, sel.dir === "a" ? "d" : "a"); ev.preventDefault(); }
  });

  function togglePencil() {
    pencilOn = !pencilOn;
    document.body.classList.toggle("cx-pencil-on", pencilOn);
    if (S && S.cells) draw();
  }
  $("current").addEventListener("click", ev => {
    const b = ev.target.closest("[data-go]");
    if (b) nextEntry(b.dataset.go === "-1");
  });

  $("grid").addEventListener("click", ev => {
    const d = ev.target.closest(".cx-sq");
    if (!d || !d.dataset.k) return;
    const key = d.dataset.k;
    if (sel && sel.key === key) select(key, sel.dir === "a" ? "d" : "a");
    else select(key, sel && (at[key] || {})[sel.dir] != null ? sel.dir : ((at[key] || {}).a != null ? "a" : "d"));
  });

  // On-screen keyboard for phones and tablets (Discord on mobile has no reliable way to raise
  // the system keyboard for a grid).
  function buildKeys() {
    const rows = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
    const box = $("keys");
    box.innerHTML = rows.map((row, i) => `<div class="kr">${i === 2 ? `<button type="button" data-key="dir" class="wide" aria-label="Switch direction">⇄</button>` : ""}`
      + (i === 1 ? `<button type="button" data-key="pencil" class="wide pencil-key" aria-label="Pencil">✎</button>` : "")
      + [...row].map(ch => `<button type="button" data-key="${ch}">${ch}</button>`).join("")
      + (i === 2 ? `<button type="button" data-key="back" class="wide" aria-label="Delete">⌫</button>` : "") + `</div>`).join("");
    box.addEventListener("click", ev => {
      const b = ev.target.closest("button");
      if (!b) return;
      const k = b.dataset.key;
      if (k === "back") backspace();
      else if (k === "dir") { if (sel) select(sel.key, sel.dir === "a" ? "d" : "a"); }
      else if (k === "pencil") togglePencil();
      else put(k);
    });
    box.hidden = false;
    document.body.classList.add("cx-touch");
  }
  if (coarse) buildKeys();

  // ---- Help buttons ---------------------------------------------------------------------
  $("tools").addEventListener("click", ev => {
    const b = ev.target.closest("[data-do]");
    if (!b || b.disabled) return;
    const what = b.dataset.do;
    if (what === "wheel") { openWheel(); return; }
    if (what === "pencil") { togglePencil(); return; }
    const cur = sel && entryOf(sel.key, sel.dir);
    if (!cur) return;
    const entry = indexOf(cur);
    if (what === "reveal-word" || what === "check-all") {
      if (!b.classList.contains("sure")) {             // two taps, so nobody spoils a word by accident
        document.querySelectorAll(".cx-tool.sure").forEach(x => { x.classList.remove("sure"); x.textContent = x.dataset.txt; });
        b.dataset.txt = b.textContent;
        b.classList.add("sure");
        b.textContent = "Tap again";
        clearTimeout(sureTimer);
        sureTimer = setTimeout(() => { b.classList.remove("sure"); b.textContent = b.dataset.txt; }, 2500);
        return;
      }
      b.classList.remove("sure");
      b.textContent = b.dataset.txt;
    }
    if (what === "check-word") api.send("check", { entry });
    else if (what === "check-all") api.send("check", { all: true });
    else if (what === "reveal-letter") api.send("reveal", { cell: sel.key });
    else if (what === "reveal-word") api.send("reveal", { entry });
    else if (what === "hint") api.send("hint", { entry });
  });

  // ---- Scratch pad: the letter wheel plus the clue's squares, just for you (Dec 29) ------------
  // Type the letters you think are being mixed up; they sit round the wheel. Tap one to drop it
  // into the next empty square of the answer (squares already in the grid stay fixed), tap a
  // square to take it back out, then "Write in pencil" puts your try into the grid as a guess.
  // Each clue keeps its own pad until you close the page.
  let padFor = null;
  const count = str => [...str].reduce((m, ch) => (m[ch] = (m[ch] || 0) + 1, m), {});
  function pad() {
    if (padFor == null) return null;
    const e = entries[padFor];
    return scratch[padFor] = scratch[padFor] || { pool: "", slots: Array(e.len).fill("") };
  }
  function openWheel() {
    const cur = sel && entryOf(sel.key, sel.dir);
    padFor = cur ? indexOf(cur) : null;
    $("wheel").hidden = false;
    $("wheelFor").textContent = cur ? `${label(cur)} (${cur.enum}). Only you can see this.` : "Only you can see this.";
    $("wheelIn").value = cur ? pad().pool : "";
    $("wheelIn").focus();
    ring();
  }
  // The letters still to place: what's typed, minus the ones already dropped into squares.
  function leftover(p) {
    const used = count(p.slots.join(""));
    return [...p.pool].filter(ch => used[ch] ? (used[ch]--, false) : true);
  }
  function ring() {
    const p = pad();
    const letters = p ? leftover(p) : [...$("wheelIn").value.toUpperCase().replace(/[^A-Z]/g, "")];
    $("wheelRing").innerHTML = letters.map((ch, i) => {
      const a = (i / Math.max(1, letters.length)) * Math.PI * 2 - Math.PI / 2;
      return `<button type="button" data-ch="${ch}" style="left:${50 + 38 * Math.cos(a)}%;top:${50 + 38 * Math.sin(a)}%">${ch}</button>`;
    }).join("");
    const box = $("wheelSlots"), write = $("wheelWrite");
    if (!p) { box.innerHTML = ""; write.hidden = true; return; }
    const e = entries[padFor], cells = cellsOf(e), brk = breaks(e);
    box.innerHTML = cells.map((k, i) => {
      const fixed = letter(k);
      const ch = fixed || p.slots[i];
      return `<button type="button" data-slot="${i}" class="${fixed ? "fixed" : p.slots[i] ? "mine" : ""}${brk[i] ? " brk-" + brk[i] : ""}"${fixed ? " disabled" : ""}>${esc(ch)}</button>`;
    }).join("");
    write.hidden = false;
    write.disabled = S.phase !== "solving" || !p.slots.some((ch, i) => ch && !letter(cells[i]) && !locked(cells[i]));
  }
  $("wheelIn").addEventListener("input", () => {
    const p = pad();
    const pool = $("wheelIn").value.toUpperCase().replace(/[^A-Z]/g, "");
    if (p) {
      p.pool = pool;
      const have = count(pool);                       // a letter taken out of the box comes out of its square too
      p.slots = p.slots.map(ch => ch && have[ch] ? (have[ch]--, ch) : "");
    }
    ring();
  });
  $("wheelRing").addEventListener("click", ev => {
    const b = ev.target.closest("[data-ch]"), p = pad();
    if (!b || !p) return;
    const cells = cellsOf(entries[padFor]);
    const i = p.slots.findIndex((ch, n) => !ch && !letter(cells[n]));
    if (i < 0) return;
    p.slots[i] = b.dataset.ch;
    ring();
  });
  $("wheelSlots").addEventListener("click", ev => {
    const b = ev.target.closest("[data-slot]"), p = pad();
    if (!b || !p || b.disabled) return;
    p.slots[+b.dataset.slot] = "";
    ring();
  });
  $("wheelMix").addEventListener("click", () => {
    const p = pad();
    const letters = [...(p ? p.pool : $("wheelIn").value.toUpperCase().replace(/[^A-Z]/g, ""))];
    for (let i = letters.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [letters[i], letters[j]] = [letters[j], letters[i]]; }
    if (p) p.pool = letters.join("");
    $("wheelIn").value = letters.join("");
    ring();
  });
  $("wheelClear").addEventListener("click", () => { const p = pad(); if (p) p.slots = p.slots.map(() => ""); ring(); });
  $("wheelWrite").addEventListener("click", () => {
    const p = pad();
    if (!p || S.phase !== "solving") return;
    const cells = cellsOf(entries[padFor]);
    const out = [];
    p.slots.forEach((ch, i) => {
      const k = cells[i];
      if (ch && !letter(k) && !locked(k)) { out.push([k, ch, "p"]); pending[k] = { ch, t: Date.now(), p: true }; }
    });
    if (out.length) api.send("fill", { cells: out });
    p.slots = p.slots.map(() => "");
    $("wheel").hidden = true;
    draw();
  });
  $("wheelClose").addEventListener("click", () => { $("wheel").hidden = true; });
  $("wheel").addEventListener("click", ev => { if (ev.target === $("wheel")) $("wheel").hidden = true; });
  $("wheel").addEventListener("keydown", ev => { if (ev.key === "Escape") $("wheel").hidden = true; });

  // ---- The shelf: pick a puzzle (before a game, and after one) --------------------------
  function drawShelf(s) {
    const box = $("shelf");
    const shelf = s.shelf || [];
    const done = shelf.filter(p => p.done != null).length;
    const leader = s.isHost;
    if (box.dataset.sig === JSON.stringify([shelf, leader])) return;
    box.dataset.sig = JSON.stringify([shelf, leader]);
    box.innerHTML = `
      <div class="cx-shelf-head">
        <h1>ACE <span>Cryptic</span></h1>
        <p>${shelf.length === 1 ? "One proper cryptic crossword" : `${shelf.length} proper cryptic crosswords`}, solved together. ${done ? `You've finished ${done}.` : "Pick one to start."}
        ${done === shelf.length ? "That's all of them for now: new ones are on the way." : leader ? "Tap a puzzle to start it for everyone." : "The leader picks the puzzle."}</p>
      </div>
      <ol class="cx-tiles">${shelf.map(p => `
        <li><button type="button" data-no="${p.no}" class="cx-tile${p.done != null ? " done" : p.half != null ? " half" : ""}"${leader && p.done == null ? "" : " disabled"}${p.done != null ? ` title="Finished in ${clock(p.done)}"` : ""}>
          <b>${p.no}</b>
          <span>${p.done != null ? `Done ${clock(p.done)}` : p.half != null ? `${p.half}/${p.clues} in` : `${p.clues} clues`}</span>
        </button></li>`).join("")}</ol>`;
  }
  $("shelf").addEventListener("click", ev => {
    const tile = ev.target.closest("[data-no]");
    if (tile && !tile.disabled) api.send("start", { options: { puzzle: tile.dataset.no } });
  });

  // ---- A clue ticked (ticks on): a soft ding and its squares light up for a moment, for whoever is looking ----
  let solvedSeen = null, solvedFor = "";
  function cheerSolved(key) {
    const now = new Set(entries.map((e, i) => (e.solved ? i : -1)).filter(i => i >= 0));
    if (solvedFor !== key || !solvedSeen) { solvedFor = key; solvedSeen = now; return; }   // a new grid: no fanfare for old answers
    const fresh = [...now].filter(i => !solvedSeen.has(i));
    solvedSeen = now;
    if (!fresh.length || S.over) return;
    if (window.AceFX) AceFX.sound("ding");
    if (window.AceTableVoice) AceTableVoice.say(solvedCount() === entries.length ? "last-clue" : "clue-solved");   // Dec 27
    for (const i of fresh) cellsOf(entries[i]).forEach((k, n) => {
      const d = document.querySelector(`#grid .cx-sq[data-k="${k}"]`);
      if (!d) return;
      d.classList.remove("cx-glow");
      d.style.animationDelay = n * 45 + "ms";
      void d.offsetWidth;
      d.classList.add("cx-glow");
      setTimeout(() => d.classList.remove("cx-glow"), 1200 + n * 45);
    });
  }

  // ---- The finish card ------------------------------------------------------------------
  function drawDone(s) {
    const box = $("done");
    if (!(s.over && s.cells)) { box.hidden = true; return; }
    const sig = s.no + s.result;
    if (doneShownFor === sig && box.dataset.closed) return;
    if (doneShownFor !== sig) { doneShownFor = sig; delete box.dataset.closed; }
    // Dec 29: letters each person wrote in the finished grid (revealed squares don't count)
    const counts = {};
    for (const [k, pid] of Object.entries(s.by || {})) {
      if (!pid || (s.revealed || []).includes(k)) continue;
      const n = nameOf(pid);
      counts[n] = (counts[n] || 0) + 1;
    }
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const top = ranked.length ? ranked[0][1] : 1;
    box.innerHTML = `<div class="cx-done-card">
      <h2>${s.finalSecs != null ? "Solved!" : "Puzzle over"}</h2>
      <p class="big">${s.finalSecs != null ? clock(s.finalSecs) : ""}</p>
      <p>${esc(s.result)}</p>
      ${ranked.length ? `<p class="muted small">Letters each of you wrote</p><ul class="cx-who">${ranked.map(([n, c]) => `<li><span>${esc(n)}</span><i style="width:${Math.round(c / top * 100)}%"></i><b>${c}</b></li>`).join("")}</ul>` : ""}
      ${s.finalSecs != null ? `<p class="muted small">Every clue now shows how it works in the lists.</p>` : ""}
      <div class="row">
        <button type="button" class="btn" data-act="look">Look at the grid</button>
        ${!s.left ? `<span class="muted small">That was the last one for now. New crosswords are on the way.</span>`
          : s.isHost ? `<button type="button" class="btn" data-act="shelf">Pick another</button><button type="button" class="btn primary" data-act="next">Next crossword</button>` : `<span class="muted small">The leader can start the next one.</span>`}
      </div></div>`;
    box.hidden = false;
  }
  $("done").addEventListener("click", ev => {
    const b = ev.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "look") { $("done").hidden = true; $("done").dataset.closed = "1"; }
    if (b.dataset.act === "next") api.send("start", { options: { puzzle: "next" } });
    if (b.dataset.act === "shelf") api.send("new_game", { options: { puzzle: "next" } });
  });

  // ---- Render from the room -------------------------------------------------------------
  function render(s, a) {
    S = s; api = a;
    if (!liveHooked && a.socket) {
      liveHooked = true;
      a.socket.on("live", m => {
        if (!m || m.type !== "cursor") return;
        peers[m.id] = { cell: m.cell, dir: m.dir };
        draw();
      });
    }
    recvAt = Date.now();
    elapsedAt = s.elapsed || 0;
    running = !!s.running;

    const showShelf = !s.started || !s.cells;
    const playing = !showShelf;
    if (window.AceTableVoice) {                       // Dec 27: the setter's lines when a grid opens and when it's done
      AceTableVoice.cue("grid", playing ? "g:" + s.no : "-", playing ? "grid-start" : null);
      AceTableVoice.cue("over", s.over ? "over" : "on", s.over ? "puzzle-done" : null);
    }
    $("shelf").hidden = !showShelf;
    $("play").hidden = !playing;
    document.body.classList.toggle("cx-playing", playing);
    if (showShelf) {
      drawShelf(s);
      a.status("ACE Cryptic", "Proper cryptic crosswords, solved together");
      a.hint("");
      return;
    }
    entries = s.entries;
    pencilSet = new Set(s.pencil || []);
    const key = s.no + "|" + s.cells.join(";");
    if (key !== builtKey) { builtKey = key; build(s); }
    else {
      at = {};
      entries.forEach((e, i) => cellsOf(e).forEach(k => { (at[k] = at[k] || {})[e.dir] = i; }));
    }
    for (const pid of Object.keys(peers)) if (!s.players.some(p => p.id === pid && p.online)) delete peers[pid];
    draw();
    cheerSolved(key);
    drawDone(s);
    if (s.over) a.status(`Cryptic No. ${s.no}`, s.result, "win");
    else if (s.ticks) a.status(`Cryptic No. ${s.no}`, `${solvedCount()} of ${entries.length} answers`, "");
    else a.status(`Cryptic No. ${s.no}`, `${entries.filter(e => cellsOf(e).every(k => letter(k))).length} of ${entries.length} filled in`, "");   // no ticks: don't say which are right
    a.hint("");
  }

  AceRoom.start({
    game: "cryptic",
    title: "ACE Cryptic",
    blurb: "Proper cryptic crosswords that the whole group solves together on one grid. Everyone types at once and sees each other's letters and cursors live.",
    players: "Any number of solvers.",
    options: [
      { key: "puzzle", label: "Puzzle", choices: [["next", "Next one we haven't finished"], ["random", "A random unfinished one"]] },
    ],
    lobbyText: (s, text) => s.over ? (s.isHost ? "Press Next crossword, or Pick another to see the shelf." : "Waiting for the leader to pick the next crossword.")
      : s.left === 0 ? "You've finished every crossword. New ones are on the way."
      : s.isHost ? "Pick a puzzle from the shelf to start it for everyone." : text,
    myTurn: () => false,
    iWon: s => s.finalSecs != null,
    rules: `<ol>
      <li>Everyone in the room fills in <b>the same grid</b>. Your letters get a stripe in your colour, and you can see where everyone else is working.</li>
      <li>Tap a square (tap again to switch between across and down), or tap a clue. Type to fill in. Arrow keys move, Tab jumps to the next clue, Space switches direction.</li>
      <li>Every clue has two parts: a straight <b>definition</b> at the start or the end, and <b>wordplay</b> that builds the same answer: anagrams (words "broken", "upset" or "wild"), hidden words, words reversed, one word inside another, or bits joined up. Some clues are two definitions side by side, and a few with a question mark are cryptic definitions.</li>
      <li>Common crossword shorthand: <i>a</i>, <i>one</i> = A or I; <i>ring</i>, <i>love</i>, <i>nothing</i> = O; <i>quiet</i> = P or SH; <i>loud</i> = F; <i>sailor</i> = AB or TAR; <i>about</i> = C, CA or RE; <i>the Queen</i> = ER; <i>the French</i> = LE; <i>doctor</i> = DR or MO; <i>street</i> or <i>saint</i> = ST.</li>
      <li><b>Pencil</b> (the ✎ button, or the full stop key) writes letters in grey as a guess, for everyone to see. Type over them in pen when you're sure.</li>
      <li><b>+ Note</b> under the clue leaves a short note on it for everyone ("anagram of TEACHERS?"). Notes are saved with the puzzle.</li>
      <li>No help by default: you find out when the whole grid is right. The <b>scratch pad</b> mixes up letters for anagrams and lets you try them in the answer's squares before pencilling them in (only you see it). Progress is saved: stop any time and pick the same puzzle later to carry on.</li>
    </ol>`,
    render,
  });
})();
