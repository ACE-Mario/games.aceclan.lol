// ACE Mini: the daily 5x5 crossword. From puzzle #47 on, each day's grid is a real, fully crossed crossword
// made ahead of time by tools/make.js into puzzles.json. Older days (and any day past the end of the bank)
// are still built from words.txt by build.js with the day's random numbers, so they never change.
// Everyone gets the same puzzle. Progress and time are saved in this browser.
(async () => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX || { sound() {}, confetti() {}, soundButton() {} };
  document.querySelector(".top")?.append(FX.soundButton?.() || "");

  const D = await AceDaily.day(() => AceDay.today());
  const DAY = D.day;
  $("dayNo").textContent = "#" + DAY;
  AceDaily.banner(document.querySelector(".mini"));
  let puzzle;
  try {
    const bank = await (await fetch("puzzles.json", { cache: "no-cache" })).json();
    puzzle = AceMini.pick(bank, DAY);
    if (!puzzle) {
      const text = await (await fetch("words.txt", { cache: "no-cache" })).text();
      puzzle = AceMini.build(AceMini.parse(text, DAY), AceDay.rng(DAY, 41));
    }
  } catch {
    AceDaily.failed($("play"), "Couldn't load today's puzzle. Check your connection and try again.");
    return;
  }
  const N = puzzle.size, answer = puzzle.cells;
  if (AceDay.LOCAL) window.miniAnswer = puzzle;                   // for testing on this PC

  const KEY = `mini-day-${DAY}`;
  const SIG = answer.map(r => r.map(ch => ch || "#").join("")).join("/");
  const fresh = () => ({ letters: answer.map(r => r.map(() => "")), secs: 0, checks: 0, reveals: 0, done: false, revealed: [], sig: SIG });
  let save = AceDay.store.get(KEY, null) || fresh();
  // A save from a different grid (words.txt changed after it was played): start this one fresh.
  const fits = s => s.letters?.length === N && s.letters.every((row, r) => row.every((ch, c) => !ch || !!answer[r][c]))
    && (!s.done || answer.every((row, r) => row.every((ch, c) => !ch || s.letters[r][c] === ch)));
  if (save.sig ? save.sig !== SIG : !fits(save)) save = fresh();
  save.sig = SIG;
  save.auto ??= AceDay.store.get("mini-auto", false);
  const persist = () => AceDay.store.set(KEY, save);
  const isCell = (r, c) => r >= 0 && c >= 0 && r < N && c < N && !!answer[r][c];
  const solved = () => answer.every((row, r) => row.every((ch, c) => !ch || save.letters[r][c] === ch));

  // Which entry a square belongs to in each direction.
  const entryAt = (r, c, dir) => puzzle.entries.find(e => e.dir === dir &&
    (dir === "a" ? e.row === r && c >= e.col && c < e.col + e.word.length : e.col === c && r >= e.row && r < e.row + e.word.length));
  const cellsOf = e => [...e.word].map((_, i) => e.dir === "a" ? [e.row, e.col + i] : [e.row + i, e.col]);

  let cur = { r: puzzle.entries[0].row, c: puzzle.entries[0].col, dir: puzzle.entries[0].dir };
  let wrong = new Set();

  // ---- Timer: counts while the page is open and the puzzle isn't finished ------------------------
  // Phones and tablets get an on-screen keyboard instead of the phone's own, so the grid stays in view.
  const KEYPAD = matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches;
  let started = 0;
  const elapsed = () => save.secs + (started ? Math.floor((Date.now() - started) / 1000) : 0);
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  function startClock() { if (!started && !save.done && !paused) started = Date.now(); }
  function stopClock() { if (started) { save.secs = elapsed(); started = 0; persist(); } }

  // Pause: the clock stops and the grid is covered (so you can't peek and think for free). Switching tabs or
  // apps pauses too, once the clock is going; Resume (or any key) picks up where you were.
  let paused = false;
  function pause() {
    if (paused || save.done || !$("grid")) return;
    const running = !!started || save.secs > 0;
    stopClock();
    if (!running) return;                     // nothing typed yet: no clock to stop, nothing to hide
    paused = true;
    $("play").classList.add("paused");
    $("pauseBtn")?.setAttribute("aria-pressed", "true");
    document.activeElement?.blur?.();
  }
  function resume() {
    if (!paused) return;
    paused = false;
    $("play").classList.remove("paused");
    $("pauseBtn")?.setAttribute("aria-pressed", "false");
    startClock();
    focus();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  document.addEventListener("keydown", e => { if (paused && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); resume(); } });
  setInterval(() => { const t = $("time"); if (t) t.textContent = clock(elapsed()); }, 500);

  // ---- Drawing -------------------------------------------------------------------------------------
  const nums = {};
  for (const e of puzzle.entries) nums[`${e.row},${e.col}`] = e.num;

  function draw() {
    if (save.done) return finish();
    $("play").innerHTML = `
      <div class="bar"><span class="muted">${puzzle.entries.length} words</span>
        <label class="auto" title="Wrong letters turn red as you type. Each one counts as a Check."><input type="checkbox" id="auto" ${save.auto ? "checked" : ""}> Auto-check</label>
        <button type="button" class="pause" id="pauseBtn" aria-pressed="false" aria-label="Pause" title="Pause (the grid is hidden while the clock is stopped)">❚❚</button>
        <b id="time">${clock(elapsed())}</b></div>
      <div class="clue-row"><button type="button" class="nav" id="prevClue" aria-label="Previous clue">‹</button><div class="clue-now" id="clueNow" role="button" tabindex="-1" title="Tap to switch across / down"></div><button type="button" class="nav" id="nextClue" aria-label="Next clue">›</button></div>
      <div class="grid" id="grid" style="--n:${N}">${answer.map((row, r) => row.map((ch, c) => ch
        ? `<label class="sq" data-r="${r}" data-c="${c}">${nums[`${r},${c}`] ? `<small>${nums[`${r},${c}`]}</small>` : ""}<input autocomplete="off" autocapitalize="characters" spellcheck="false"${KEYPAD ? ' inputmode="none"' : ""} aria-label="Row ${r + 1}, column ${c + 1}"></label>`
        : `<span class="sq block"></span>`).join("")).join("")}<div class="cover" id="cover" role="button" tabindex="0"><b>Paused</b><span>Tap to carry on</span></div></div>
      <p class="note muted" id="note" aria-live="polite"></p>
      <div class="actions"><button class="btn" type="button" id="check">Check</button><button class="btn" type="button" id="reveal">Reveal square</button><button class="btn" type="button" id="revealWord">Reveal word</button></div>
      ${KEYPAD ? `<div class="keypad" id="keypad">${["QWERTYUIOP", "ASDFGHJKL", "⇄ZXCVBNM⌫"].map(row => `<div>${[...row].map(k =>
        `<button type="button" data-k="${k}" class="${k === "⇄" || k === "⌫" ? "wide" : ""}" aria-label="${k === "⇄" ? "Switch across and down" : k === "⌫" ? "Delete" : k}">${k}</button>`).join("")}</div>`).join("")}</div>` : ""}
      <div class="clues">${[["a", "Across"], ["d", "Down"]].map(([d, label]) => `<div><h3>${label}</h3><ol>${puzzle.entries.filter(e => e.dir === d)
        .map(e => `<li data-num="${e.num}" data-dir="${e.dir}"><b>${e.num}</b><span></span></li>`).join("")}</ol></div>`).join("")}</div>`;
    // Clue text goes in as text, not HTML (words.txt is edited by hand).
    $("play").querySelectorAll(".clues li").forEach(li => {
      li.querySelector("span").textContent = puzzle.entries.find(e => e.num === +li.dataset.num && e.dir === li.dataset.dir).clue;
      li.addEventListener("click", () => {
        const e = puzzle.entries.find(x => x.num === +li.dataset.num && x.dir === li.dataset.dir);
        const empty = cellsOf(e).find(([r, c]) => !save.letters[r][c]) || [e.row, e.col];
        cur = { r: empty[0], c: empty[1], dir: e.dir };
        focus();
      });
    });
    const grid = $("grid");
    grid.querySelectorAll("input").forEach(inp => {
      const sq = inp.parentElement, r = +sq.dataset.r, c = +sq.dataset.c;
      inp.value = save.letters[r][c];
      inp.addEventListener("pointerdown", e => {
        e.preventDefault();
        // A second tap on the square you're already on switches between across and down.
        if (cur.r === r && cur.c === c && document.activeElement === inp) toggle();
        else { cur.r = r; cur.c = c; if (!entryAt(r, c, cur.dir)) toggle(); }
        focus();
      });
      inp.addEventListener("focus", () => { if (cur.r !== r || cur.c !== c) { cur.r = r; cur.c = c; if (!entryAt(r, c, cur.dir)) toggle(); } paint(); });
      inp.addEventListener("keydown", onKey);
      // Phone keyboards (and pasting) arrive here instead of as key presses.
      inp.addEventListener("input", () => {
        const typed = inp.value.toUpperCase().replace(/[^A-Z]/g, "");
        const had = save.letters[r][c];
        const fresh = typed.startsWith(had) && typed.length > had.length ? typed.slice(had.length) : typed;
        if (!fresh) return type("");
        for (const ch of fresh) type(ch);
      });
    });
    $("check").onclick = check;
    $("reveal").onclick = reveal;
    $("revealWord").onclick = revealWord;
    $("pauseBtn").onclick = () => paused ? resume() : pause();
    $("cover").onclick = resume;
    $("prevClue").onclick = () => jump(-1);
    $("nextClue").onclick = () => jump(1);
    $("clueNow").onclick = () => { toggle(); focus(); };
    $("auto").onchange = () => { save.auto = $("auto").checked; AceDay.store.set("mini-auto", save.auto); persist(); if (save.auto) autoMark(); focus(); };
    $("keypad")?.addEventListener("pointerdown", e => {
      const b = e.target.closest("[data-k]");
      if (!b) return;
      e.preventDefault();                                  // keep the square focused
      const k = b.dataset.k;
      if (k === "⇄") { toggle(); focus(); }
      else if (k === "⌫") onKey({ key: "Backspace", preventDefault() {} });
      else type(k);
    });
    paint();
    fitGrid();
  }

  // With the on-screen keyboard, the grid shrinks so its bottom row isn't hidden behind the keyboard.
  function fitGrid() {
    const grid = $("grid"), pad = $("keypad");
    if (!KEYPAD || !grid || !pad) return;
    const bar = document.querySelector(".sitebar")?.offsetHeight || 0;
    const above = grid.getBoundingClientRect().top - $("play").getBoundingClientRect().top;
    const room = innerHeight - bar - above - pad.offsetHeight - 20;
    // The panel's own width without its padding (clientWidth counts the padding, so the grid used to stick out).
    const cs = getComputedStyle(grid.parentElement), inner = grid.parentElement.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    grid.style.width = `${Math.round(Math.max(180, Math.min(400, inner, room)))}px`;
  }
  addEventListener("resize", () => fitGrid());

  // The next / previous clue, in order (all across, then all down), landing on its first empty square.
  function jump(d) {
    const e = entryAt(cur.r, cur.c, cur.dir);
    const list = puzzle.entries;
    const i = Math.max(0, list.indexOf(e));
    const n = list[(i + d + list.length) % list.length];
    const empty = cellsOf(n).find(([r, c]) => !save.letters[r][c]) || [n.row, n.col];
    cur = { r: empty[0], c: empty[1], dir: n.dir };
    focus();
  }
  // The next / previous clue that still has an empty square (Tab, and after you finish a word), like the
  // newspaper apps. If every square is filled, it's just the next clue.
  function jumpOpen(d, from = entryAt(cur.r, cur.c, cur.dir)) {
    const list = puzzle.entries, i = Math.max(0, list.indexOf(from));
    for (let k = 1; k <= list.length; k++) {
      const n = list[(i + d * k + list.length * k) % list.length];
      const empty = cellsOf(n).find(([r, c]) => !save.letters[r][c]);
      if (empty) { cur = { r: empty[0], c: empty[1], dir: n.dir }; return focus(); }
    }
    jump(d);
  }

  // Auto-check: wrong letters show at once. Each wrong letter it catches counts as one Check.
  function autoMark(k = null) {
    let caught = 0;
    answer.forEach((row, r) => row.forEach((ch, c) => {
      const key = `${r},${c}`;
      if ((k && key !== k) || !ch || !save.letters[r][c]) return;
      if (save.letters[r][c] !== ch) { if (!wrong.has(key)) caught++; wrong.add(key); }
    }));
    if (caught) { save.checks += caught; persist(); FX.sound("buzz"); }
    paint();
  }

  function toggle() {
    const other = cur.dir === "a" ? "d" : "a";
    if (entryAt(cur.r, cur.c, other)) cur.dir = other;
  }
  function inputAt(r, c) { return $("grid")?.querySelector(`.sq[data-r="${r}"][data-c="${c}"] input`); }
  function focus() { inputAt(cur.r, cur.c)?.focus({ preventScroll: true }); paint(); }

  function paint() {
    const e = entryAt(cur.r, cur.c, cur.dir) || entryAt(cur.r, cur.c, cur.dir === "a" ? "d" : "a");
    if (e) cur.dir = e.dir;
    const inWord = new Set(e ? cellsOf(e).map(([r, c]) => `${r},${c}`) : []);
    $("grid").querySelectorAll("label.sq").forEach(sq => {
      const k = `${sq.dataset.r},${sq.dataset.c}`;
      sq.classList.toggle("word", inWord.has(k));
      sq.classList.toggle("here", +sq.dataset.r === cur.r && +sq.dataset.c === cur.c);
      sq.classList.toggle("wrong", wrong.has(k));
      sq.classList.toggle("given", save.revealed.includes(k));
    });
    const cross = e && entryAt(cur.r, cur.c, e.dir === "a" ? "d" : "a");          // the word crossing this square
    $("play").querySelectorAll(".clues li").forEach(li => {
      li.classList.toggle("on", !!e && +li.dataset.num === e.num && li.dataset.dir === e.dir);
      li.classList.toggle("cross", !!cross && +li.dataset.num === cross.num && li.dataset.dir === cross.dir);
      const en = puzzle.entries.find(x => x.num === +li.dataset.num && x.dir === li.dataset.dir);
      li.classList.toggle("full", cellsOf(en).every(([r, c]) => save.letters[r][c]));     // filled in (not necessarily right)
    });
    if (e && $("clueNow").dataset.at !== `${e.num}${e.dir}`) {
      $("clueNow").dataset.at = `${e.num}${e.dir}`;
      $("clueNow").innerHTML = `<b>${e.num} ${e.dir === "a" ? "Across" : "Down"}</b> <span></span>`;
      $("clueNow").querySelector("span").textContent = e.clue;
      $("clueNow").classList.remove("swap"); void $("clueNow").offsetWidth; $("clueNow").classList.add("swap");
    }
  }

  function step(dr, dc) {
    let r = cur.r + dr, c = cur.c + dc;
    while (r >= 0 && c >= 0 && r < N && c < N) {
      if (isCell(r, c)) { cur.r = r; cur.c = c; return true; }
      r += dr; c += dc;
    }
    return false;
  }

  // A word you've just filled up gives a little ripple along its squares. It says nothing about whether
  // it's right (that would be a free Check): it's just the satisfying "that's a word" moment.
  const filled = e => cellsOf(e).every(([r, c]) => save.letters[r][c]);
  function settle(r, c, wasFull) {
    for (const e of puzzle.entries) {
      if (!cellsOf(e).some(([rr, cc]) => rr === r && cc === c) || wasFull.has(e) || !filled(e)) continue;
      cellsOf(e).forEach(([rr, cc], i) => {
        const sq = inputAt(rr, cc)?.parentElement;
        if (!sq) return;
        sq.style.setProperty("--wi", i);
        sq.classList.remove("settle"); void sq.offsetWidth; sq.classList.add("settle");
      });
    }
  }

  let fullNoted = false;                      // said "something's not right" for this full grid already
  const full = () => answer.every((row, r) => row.every((ch, c) => !ch || save.letters[r][c]));
  function type(ch) {
    if (paused) return;
    startClock();
    const k = `${cur.r},${cur.c}`;
    const wasFull = new Set(puzzle.entries.filter(filled));
    if (save.revealed.includes(k)) ch = answer[cur.r][cur.c];      // revealed squares stay right
    save.letters[cur.r][cur.c] = ch;
    wrong.delete(k);
    const inp = inputAt(cur.r, cur.c);
    if (inp) inp.value = ch;
    persist();
    if (ch && inp) { window.AceFX?.pulse?.(inp.parentElement, "pop"); settle(cur.r, cur.c, wasFull); }
    if (ch && save.auto && ch !== answer[cur.r][cur.c]) autoMark(k);
    if (ch) {
      FX.sound("flick");
      // Move on within the word, skipping squares already filled.
      const e = entryAt(cur.r, cur.c, cur.dir);
      if (e) {
        const cells = cellsOf(e), i = cells.findIndex(([r, c]) => r === cur.r && c === cur.c);
        const next = cells.slice(i + 1).find(([r, c]) => !save.letters[r][c]);
        if (next) { cur.r = next[0]; cur.c = next[1]; }
        else if (cells.some(([r, c]) => !save.letters[r][c])) {
          // The word's last squares are filled but an earlier one isn't: go back to it.
          const gap = cells.find(([r, c]) => !save.letters[r][c]); cur.r = gap[0]; cur.c = gap[1];
        } else if (!wasFull.has(e) && !full()) {
          // You just finished this word: on to the next clue that still has a gap.
          if (solved()) return win();
          return jumpOpen(1, e);
        } else if (cells[i + 1]) { cur.r = cells[i + 1][0]; cur.c = cells[i + 1][1]; }   // fixing a letter: next square
      }
    }
    if (solved()) return win();
    // Every square filled but it isn't right: say so once (without saying where; that's what Check is for).
    if (full() && !fullNoted) {
      fullNoted = true;
      $("note").textContent = "Every square is filled, but something isn't right yet. Keep at it!";
      $("grid").classList.remove("nope"); void $("grid").offsetWidth; $("grid").classList.add("nope");
      FX.sound("buzz");
      window.AceHost?.say("full-wrong");
    } else if (!full() && fullNoted) { fullNoted = false; $("note").textContent = ""; }
    focus();
  }

  function onKey(e) {
    const moves = { ArrowLeft: [0, -1, "a"], ArrowRight: [0, 1, "a"], ArrowUp: [-1, 0, "d"], ArrowDown: [1, 0, "d"] };
    if (moves[e.key]) {
      e.preventDefault();
      const [dr, dc, dir] = moves[e.key];
      if (cur.dir !== dir && entryAt(cur.r, cur.c, dir)) cur.dir = dir; else step(dr, dc);
      return focus();
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      if (save.letters[cur.r][cur.c] && !save.revealed.includes(`${cur.r},${cur.c}`)) { type(""); return; }
      const back = cur.dir === "a" ? [0, -1] : [-1, 0];
      if (step(...back) && !save.revealed.includes(`${cur.r},${cur.c}`)) { save.letters[cur.r][cur.c] = ""; inputAt(cur.r, cur.c).value = ""; persist(); }
      return focus();
    }
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); return focus(); }
    if (e.key === "Tab") { e.preventDefault(); return jumpOpen(e.shiftKey ? -1 : 1); }
    if (/^[a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); type(e.key.toUpperCase()); }
  }

  function check() {
    startClock();
    save.checks++;
    wrong = new Set();
    answer.forEach((row, r) => row.forEach((ch, c) => { if (ch && save.letters[r][c] && save.letters[r][c] !== ch) wrong.add(`${r},${c}`); }));
    persist();
    FX.sound(wrong.size ? "buzz" : "ding");
    window.AceHost?.say(wrong.size ? "check-wrong" : "check-clean");
    focus();
  }

  function reveal() {
    startClock();
    const k = `${cur.r},${cur.c}`;
    if (save.letters[cur.r][cur.c] === answer[cur.r][cur.c]) return focus();      // already right: no reveal used
    save.reveals = Math.min(25, save.reveals + 1);
    if (!save.revealed.includes(k)) save.revealed.push(k);
    type(answer[cur.r][cur.c]);
  }

  function revealWord() {
    startClock();
    const e = entryAt(cur.r, cur.c, cur.dir);
    if (!e) return;
    for (const [r, c] of cellsOf(e)) {
      const k = `${r},${c}`;
      if (save.letters[r][c] === answer[r][c]) continue;
      save.reveals++;
      if (!save.revealed.includes(k)) save.revealed.push(k);
      save.letters[r][c] = answer[r][c];
      wrong.delete(k);
      const inp = inputAt(r, c);
      if (inp) inp.value = answer[r][c];
    }
    save.reveals = Math.min(25, save.reveals);
    persist();
    FX.sound("flip");
    window.AceHost?.say("reveal");
    if (solved()) return win();
    jump(1);
  }

  function win() {
    stopClock();
    save.done = true;
    persist();
    FX.sound("win");
    if (!save.checks && !save.reveals) FX.confetti();
    // Host: no help at all, a quick one (a minute or less), or a plain solve.
    window.AceHost?.say(!save.checks && !save.reveals ? "perfect" : save.secs <= 60 ? "fast" : "win");
    justSolved = true;
    finish();
  }

  function shareText() {
    const extras = [save.checks ? `${save.checks} check${save.checks > 1 ? "s" : ""}` : "", save.reveals ? `${save.reveals} reveal${save.reveals > 1 ? "s" : ""}` : ""].filter(Boolean);
    return `ACE Mini #${DAY}${D.practice ? " (practice)" : ""}: solved in ${clock(save.secs)}${extras.length ? ` (${extras.join(", ")})` : " with no help ✨"}\nhttps://games.aceclan.lol/daily/crossword/`;
  }

  let justSolved = false;                     // true when finish() follows a solve just now (not a reload)
  function finish() {
    $("play").innerHTML = `
      <div class="end">
        <h2>${clock(save.secs)}</h2>
        <p class="muted">${save.checks || save.reveals ? `${save.checks} check${save.checks === 1 ? "" : "s"}, ${save.reveals} reveal${save.reveals === 1 ? "" : "s"}` : "Solved with no help ✨"}</p>
        <div class="grid done" style="--n:${N}">${answer.map(row => row.map(ch => ch ? `<span class="sq">${ch}</span>` : `<span class="sq block"></span>`).join("")).join("")}</div>
        <ol class="answers">${puzzle.entries.map(e => `<li><b>${e.num}${e.dir === "a" ? "A" : "D"} ${e.word}</b> <span></span></li>`).join("")}</ol>
        <div class="row"><button id="share" class="btn primary" type="button">Copy result</button><button id="statsBtn" class="btn" type="button">📊 Your stats</button></div>
        <p id="shareNote" class="muted small" aria-live="polite"></p>
        <div id="board"></div>
        <p class="muted small">Next puzzle in <b id="nextIn"></b>.</p>
        <div id="more"></div>
      </div>`;
    AceDaily.record("mini", DAY, result(save));
    // Just solved: the time counts up and the result is stamped on the card.
    const end = $("play").querySelector(".end");
    if (justSolved) {
      justSolved = false;
      window.AceScene?.count(end.querySelector("h2"), save.secs, clock, 900);
      window.AceScene?.stamp(end, save.checks || save.reveals ? "Solved" : "No help", save.checks || save.reveals ? "good" : "gold");
    }
    AceDaily.strip($("more"), "crossword");
    AceDaily.countdown($("nextIn"));
    $("statsBtn").onclick = () => AceDaily.showStats(STATS);
    $("play").querySelectorAll(".answers span").forEach((s, i) => { s.textContent = puzzle.entries[i].clue; });
    // Clan leaderboard: fastest time today (help adds time), and points added up for All time.
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    if (D.practice) $("board").innerHTML = `<p class="muted small">Practice run: past puzzles don't go on the leaderboard.</p>`;
    else window.AceBoard?.mount($("board"), {
      game: "mini", day: DAY,
      run: { secs: Math.max(1, save.secs), checks: Math.min(999, save.checks), reveals: save.reveals },
      today: [{ head: "Help", cls: "x", cell: r => r.detail.checks || r.detail.reveals
                  ? [r.detail.checks && plural(r.detail.checks, "check"), r.detail.reveals && plural(r.detail.reveals, "reveal")].filter(Boolean).join(", ") : "none" },
              { head: "Time", cls: "p", cell: r => clock(r.detail.time) }],
      all: [{ head: "Best", cell: r => clock(-r.best) }, { head: "Days", cell: r => r.days }, { head: "Points", cls: "p", cell: r => r.points }],
      how: "Leaderboard time adds 10 seconds for each Check and 30 for each revealed square. All time adds up points: 100 for a minute or less, then a point less every 6 seconds (never under 10).",
    });
    $("share").addEventListener("click", () => AceDaily.copy(shareText(), $("shareNote")));
  }

  // ---- Stats ---------------------------------------------------------------------------------------
  // Same points as the leaderboard: time + 10s a Check + 30s a reveal; 100 for a minute or less, a point less every 6s.
  function result(s) {
    const t = Math.max(1, s.secs) + 10 * s.checks + 30 * s.reveals;
    return { won: true, score: t <= 60 ? 100 : Math.max(10, 100 - Math.floor((t - 60) / 6)), label: `${clock(s.secs)}${s.checks || s.reveals ? " with help" : ""}`,
             bucket: t <= 60 ? "1" : t <= 120 ? "2" : t <= 180 ? "3" : t <= 300 ? "5" : "x" };
  }
  for (let i = 0; i < localStorage.length; i++) {
    const m = /^mini-day-(\d+)$/.exec(localStorage.key(i) || "");
    if (!m || +m[1] === DAY) continue;
    const s = AceDay.store.get(m[0], null);
    if (s?.done && !AceDaily.history("mini")[m[1]]) AceDaily.record("mini", +m[1], result(s));
  }
  const STATS = {
    game: "mini", title: "ACE Mini", scoreLabel: "points", bucketTitle: "Leaderboard time (with help added)", winWord: "solved", loseWord: "not finished", winLabel: "solved",
    buckets: [{ key: "1", label: "1 min or less" }, { key: "2", label: "1 to 2 min" }, { key: "3", label: "2 to 3 min" }, { key: "5", label: "3 to 5 min" }, { key: "x", label: "over 5 min" }],
    extra: "A streak is days in a row solved.",
  };
  AceDaily.tools(document.querySelector(".top h1"), STATS);

  draw();
  if (KEYPAD && !save.done) setTimeout(() => $("play").scrollIntoView({ block: "start" }), 50);    // grid and keyboard in view together
})();
