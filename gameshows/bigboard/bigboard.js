// ACE Big Board, online. The server (server/games/bigboard.py) runs the show: the board, the
// clock, who buzzed first, the judging and the scores. This page draws the board, zooms a clue
// out of its tile, and gives you a buzzer, an answer box or a betting slip when it's your go.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = n => (n < 0 ? "−" : "") + Math.abs(n).toLocaleString("en-GB");

  let send = null, state = null, api = null;
  let deadline = 0, total = null, lastSecond = null, timer = 0;
  let prev = { phase: null, n: null, round: null, responses: 0, step: null, buzzer: null };
  let openedAt = 0, earlyUntil = 0, consoleKey = "", shownScores = {};
  let typingTimer = 0, finalTimer = 0;

  const nameOf = id => ((state && state.seats || []).find(x => x.id === id) || {}).name || "Someone";
  const seatOf = id => Math.max(0, (state && state.seats || []).findIndex(x => x.id === id));
  const me = () => state && state.you;
  const seated = () => api && api.me && api.me.role === "player";

  // ---- The clock --------------------------------------------------------------------------------
  function tickClock() {
    const s = state, clock = $("clock");
    if (!s || !s.started || s.over || s.remaining == null || !total) { setClock("", null); return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    const sec = Math.ceil(left);
    setClock(String(sec), Math.min(1, left / total));
    const low = left < 4 && left > 0 && ["buzz", "answer", "final_answer", "dd_wager", "final_wager"].includes(s.phase);
    clock.classList.toggle("low", low);
    if (low && sec !== lastSecond) AceFX.sound("tick");
    lastSecond = sec;
  }
  function setClock(text, frac) {
    const clock = $("clock");
    clock.classList.toggle("off", !text);
    if (!clock.querySelector("svg")) {
      clock.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="ring-bg" cx="22" cy="22" r="19"/><circle class="ring-fg" cx="22" cy="22" r="19"/></svg><span></span>';
    }
    const span = clock.querySelector("span");
    if (span.textContent !== text) span.textContent = text;
    const c = 2 * Math.PI * 19, fg = clock.querySelector(".ring-fg");
    fg.style.strokeDasharray = c;
    fg.style.strokeDashoffset = String(c * (1 - Math.max(0, Math.min(1, frac || 0))));
  }

  // ---- The board --------------------------------------------------------------------------------
  function grid(s) {
    const g = $("grid");
    if (!s.started) { lobbyBoard(g, s); return; }
    const canPick = s.phase === "pick" && s.control === me() && seated();
    g.classList.toggle("can-pick", canPick);
    g.classList.toggle("double", s.round === 1);
    const key = JSON.stringify([s.round, s.board.map(c => c.name)]);
    if (g.dataset.key !== key) {
      g.dataset.key = key;
      g.innerHTML = "";
      s.board.forEach((col, c) => {
        const h = document.createElement("div");
        h.className = "bb-cat";
        h.style.setProperty("--c", c);
        h.innerHTML = "<span></span>";
        h.querySelector("span").textContent = col.name;
        g.appendChild(h);
      });
      for (let r = 0; r < 5; r++) {
        s.board.forEach((col, c) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "bb-tile deal";
          b.style.setProperty("--d", (r * 6 + c) * 22 + "ms");
          b.dataset.c = c;
          b.dataset.r = r;
          b.innerHTML = "<span></span>";
          b.addEventListener("click", () => {
            if (!$("grid").classList.contains("can-pick") || b.classList.contains("used")) return;
            AceFX.sound("flick");
            send("pick", { c, r });
          });
          g.appendChild(b);
        });
      }
      if (s.phase === "intro") AceFX.sound("deal");
    }
    g.querySelectorAll(".bb-tile").forEach(b => {
      const cl = s.board[+b.dataset.c].clues[+b.dataset.r];
      b.classList.toggle("used", cl.used);
      b.querySelector("span").textContent = cl.used ? "" : fmt(cl.value);
      b.disabled = cl.used || !canPick;
      b.setAttribute("aria-label", cl.used ? "Played" : `${s.board[+b.dataset.c].name} for ${fmt(cl.value)}`);
      b.classList.toggle("live", !!(s.clue && s.clue.c === +b.dataset.c && s.clue.r === +b.dataset.r && s.phase !== "pick"));
    });
  }

  function lobbyBoard(g, s) {
    if (g.dataset.key === "lobby") return;
    g.dataset.key = "lobby";
    g.classList.remove("can-pick", "double");
    g.innerHTML = "";
    const words = ["ACE", "BIG", "BOARD", "BUZZ", "IN", "FAST"];
    words.forEach((w, c) => {
      const h = document.createElement("div");
      h.className = "bb-cat";
      h.innerHTML = "<span></span>";
      h.querySelector("span").textContent = "?";
      g.appendChild(h);
    });
    for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
      const t = document.createElement("div");
      t.className = "bb-tile idle";
      t.style.setProperty("--d", ((r + c) % 6) * 160 + "ms");
      t.innerHTML = `<span>${200 * (r + 1)}</span>`;
      g.appendChild(t);
    }
  }

  // Grow the clue card out of the tile it came from.
  function zoomFrom(c, r) {
    const card = $("card"), tile = $("grid").querySelector(`.bb-tile[data-c="${c}"][data-r="${r}"]`);
    if (!tile || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a = tile.getBoundingClientRect(), b = card.getBoundingClientRect();
    if (!b.width || !b.height) return;
    card.animate([
      { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, opacity: .6 },
      { transform: "none", opacity: 1 },
    ], { duration: 520, easing: "cubic-bezier(.2,.9,.3,1)" });
  }

  // ---- The big card over the board (clues, Double Down, round titles, Final Board) ------------
  function card(s) {
    const box = $("card");
    const phase = s.phase;
    let html = "", cls = "bb-card";
    if (!s.started) {
      cls += " title";
      const n = s.bank || {};
      html = `<p class="bb-neon"><small>ACE Clan presents</small>Big Board</p>
        <p class="bb-tag">Six categories. Thirty clues. Buzz in first and reply with the question.</p>
        <p class="bb-meta">${n.cats ? `${n.cats} categories · ${n.cats * 10} clues in the bank` : ""}</p>`;
    } else if (phase === "intro") {
      cls += " title";
      const dbl = s.round === 1;
      html = `<p class="bb-neon${dbl ? " dbl" : ""}"><small>${dbl ? "Round two" : "Round one"}</small>${dbl ? "Double Board" : "Big Board"}</p>
        <p class="bb-tag">${dbl ? "Every value is doubled, and two Double Downs are hiding." : "One Double Down is hiding somewhere on the board."}</p>`;
    } else if (["dd_wager", "read", "buzz", "answer", "reveal"].includes(phase) && s.clue) {
      cls += " clue" + (s.clue.dd ? " dd" : "");
      const head = `<div class="bb-card-head"><span>${esc(s.clue.cat)}</span><b>${s.clue.dd && s.wager != null ? `Bet ${fmt(s.wager)}` : fmt(s.clue.value)}</b></div>`;
      if (phase === "dd_wager") {
        html = `${head}<div class="bb-burst"><span><small>It's a</small>Double Down!</span></div>
          <p class="bb-foot">${s.control === me() ? "Only you can answer this one. How much will you bet?"
            : `${esc(nameOf(s.control))} found it and is placing a bet…`}</p>`;
      } else {
        let foot = "";
        if (phase === "read") foot = `<p class="bb-foot wait">${s.clue.dd ? "" : "Read the clue. Buzzers open in a moment…"}</p>`;
        if (phase === "buzz") foot = `<p class="bb-foot go">${s.locked.length ? "Buzzers are open again!" : "Buzzers are open!"}</p>`;
        if (phase === "answer") {
          foot = `<p class="bb-foot spot"><b>${esc(nameOf(s.buzzer))}</b> ${s.buzzer === me() ? "(you)" : ""} is answering: <q>${esc(s.typing || "…")}</q></p>`;
        }
        if (phase === "reveal" && s.clue.answer) foot = `<p class="bb-answer">${esc(s.clue.answer)}</p>`;
        html = `${head}<h2 class="bb-q">${esc(s.clue.q || "")}</h2>${foot}${responses(s)}`;
      }
    } else if (phase === "final_wager" || phase === "final_answer") {
      const f = s.final;
      cls += " final";
      const who = f.players.map(p => {
        const done = phase === "final_wager" ? f.bet.includes(p) : f.locked.includes(p);
        return `<span class="bb-chip${done ? " ok" : ""}">${esc(nameOf(p))}${done ? " ✓" : ""}</span>`;
      }).join("");
      html = `<div class="bb-card-head"><span>Final Board</span><b>${esc(f.cat)}</b></div>
        ${phase === "final_wager" ? `<p class="bb-neon small"><small>The category is</small>${esc(f.cat)}</p>
          <p class="bb-foot">Everyone with points bets some or all of them, in secret.</p>`
          : `<h2 class="bb-q">${esc(f.q)}</h2><p class="bb-foot">Write your response. Everyone answers at once.</p>`}
        <div class="bb-chips">${who}</div>`;
    } else if ((phase === "final_reveal" || phase === "done") && s.final) {
      const f = s.final;
      cls += " final";
      const rows = (f.shown || []).map(r => `<li class="${r.right ? "right" : "wrong"}">
          <span class="who">${esc(nameOf(r.pid))}</span><q>${esc(r.text || "(nothing)")}</q>
          <span class="bet">${r.right ? "+" : "−"}${fmt(r.wager)}</span>
          ${phase === "final_reveal" ? fixBtn(s, r.pid, !r.right) : ""}</li>`).join("");
      html = `<div class="bb-card-head"><span>Final Board</span><b>${esc(f.cat)}</b></div>
        <h2 class="bb-q small">${esc(f.q || "")}</h2>
        <ol class="bb-finals">${rows || "<li class='muted'>Opening the answers…</li>"}</ol>
        ${f.answer ? `<p class="bb-answer">${esc(f.answer)}</p>` : ""}`;
    } else if (phase === "done") {
      cls += " title";
      html = `<p class="bb-neon"><small>That's the show</small>Final scores</p><p class="bb-tag">${esc(s.result || "")}</p>`;
    }
    box.className = cls;
    box.hidden = !html;
    const key = html;
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = html;
      box.querySelectorAll("[data-fix]").forEach(b => b.addEventListener("click", () => send("override", { player: b.dataset.fix })));
    }
  }

  function fixBtn(s, pid, wrong) {
    return s.isHost && wrong ? `<button class="bb-fix" type="button" data-fix="${esc(pid)}" title="The judge got it wrong: count it as right">Count it</button>` : "";
  }

  function responses(s) {
    if (!s.responses || !s.responses.length) return "";
    const canFix = s.phase === "reveal";
    return `<ul class="bb-resp">${s.responses.map(r => `<li class="${r.right ? "right" : "wrong"}">
        <b>${esc(nameOf(r.pid))}</b> <q>${esc(r.text || "(nothing)")}</q>
        <span>${r.delta > 0 ? "+" : "−"}${fmt(Math.abs(r.delta))}</span>${r.fixed ? '<em>ruled right</em>' : ""}
        ${canFix ? fixBtn(s, r.pid, !r.right) : ""}</li>`).join("")}</ul>`;
  }

  // ---- The console under the board: buzzer, answer box or betting slip ---------------------------
  function consoleFor(s) {
    const box = $("console");
    const you = me(), phase = s.phase;
    let mode = "note", note = "";
    if (!s.started) note = seated() ? (s.isHost ? "You're the leader: press Start game when everyone's in." : "You're in! Waiting for the leader to start the show.") : "Take a seat in the Room panel to play.";
    else if (s.over) note = "";
    else if (!seated()) note = "You're watching. Take a seat from the Room panel to join in (you start on 0).";
    else if (phase === "pick") note = s.control === you ? "Your pick! Choose a clue from the board." : `${nameOf(s.control)} is picking a clue…`;
    else if (phase === "intro") note = "Get your finger on the buzzer…";
    else if (phase === "dd_wager") mode = s.control === you ? "bet" : "note", note = `${nameOf(s.control)} is betting…`;
    else if (phase === "answer" && s.buzzer === you) mode = "answer";
    else if (phase === "read" || phase === "buzz" || phase === "answer" || phase === "reveal") mode = s.clue && s.clue.dd ? "note" : "buzzer";
    else if (phase === "final_wager") {
      const f = s.final;
      if (!f.players.includes(you)) note = "You need points above zero for the Final Board. Sit back and enjoy it!";
      else if (f.myWager != null) note = `Bet locked in: ${fmt(f.myWager)}. Waiting for the others…`;
      else mode = "fbet";
    } else if (phase === "final_answer") {
      const f = s.final;
      if (!f.players.includes(you)) note = "The others are writing their responses…";
      else if (f.locked.includes(you)) note = `Locked in: "${f.myAnswer || ""}". Waiting for the others…`;
      else mode = "fanswer";
    } else if (phase === "final_reveal") note = "Here come the Final Board responses…";
    if (s.clue && s.clue.dd && phase === "answer" && s.buzzer !== you) note = `${nameOf(s.buzzer)} is answering the Double Down…`;

    const key = mode + "|" + (mode === "note" ? note : (s.n || 0) + phase.slice(0, 5));
    if (key !== consoleKey) {
      consoleKey = key;
      box.innerHTML = "";
      box.className = "bb-console mode-" + mode;
      if (mode === "note") box.innerHTML = note ? `<p class="bb-note">${esc(note)}</p>` : "";
      if (mode === "buzzer") buildBuzzer(box);
      if (mode === "answer") buildInput(box, "What is…", "Answer", text => send("respond", { text }),
        text => { clearTimeout(typingTimer); typingTimer = setTimeout(() => send("typing", { text }), 200); });
      if (mode === "fanswer") buildInput(box, "What is…", "Lock in", text => send("final", { text, lock: true }),
        text => { clearTimeout(finalTimer); finalTimer = setTimeout(() => send("final", { text }), 600); });
      if (mode === "bet") buildBet(box, 5, s.maxWager, s.clue ? s.clue.value : 5, "Bet");
      if (mode === "fbet") buildBet(box, 0, s.scores[you] || 0, Math.floor((s.scores[you] || 0) / 2), "Lock bet");
    }
    if (mode === "buzzer") paintBuzzer(s);
  }

  function buildBuzzer(box) {
    box.innerHTML = `<button id="buzz" class="bb-buzz" type="button"><span>Buzz</span></button>
      <p id="buzzNote" class="bb-note small"></p>`;
    $("buzz").addEventListener("pointerdown", e => { e.preventDefault(); pressBuzz(); });
    $("buzz").addEventListener("keydown", e => { if (e.key === "Enter") pressBuzz(); });
  }
  function pressBuzz() {
    const s = state;
    if (!s || !seated() || (s.locked || []).includes(me())) return;
    const now = performance.now();
    if (s.phase === "read") {                      // too early: locked for half a second, like a real buzzer
      earlyUntil = now + 500;
      AceFX.sound("buzz");
      const b = $("buzz");
      if (b) AceFX.pulse(b, "early");
      $("buzzNote") && ($("buzzNote").textContent = "Too early! Wait for the lights.");
      return;
    }
    if (s.phase !== "buzz" || now < earlyUntil) return;
    AceFX.sound("chip");
    $("buzz") && $("buzz").classList.add("pressed");
    send("buzz", { reaction: Math.max(0, (now - openedAt) / 1000) });
  }
  function paintBuzzer(s) {
    const b = $("buzz"), note = $("buzzNote");
    if (!b) return;
    const you = me(), out = (s.locked || []).includes(you);
    let st = "wait", text = "";
    if (!seated()) { st = "off"; text = "Take a seat to play."; }
    else if (out) { st = "out"; text = "You've had your go at this one."; }
    else if (s.phase === "read") { st = "wait"; text = "Get ready… Press when the lights come on (or Space)."; }
    else if (s.phase === "buzz") { st = (s.buzzed || []).includes(you) ? "pressed" : "open"; text = st === "pressed" ? "Buzzed!" : "Buzz in now! (Space)"; }
    else if (s.phase === "answer") { st = "off"; text = `${nameOf(s.buzzer)} got there first.`; }
    else if (s.phase === "reveal") { st = "off"; text = ""; }
    b.className = "bb-buzz " + st;
    b.disabled = st === "off" || st === "out";
    if (note && !(note.textContent.startsWith("Too early") && performance.now() < earlyUntil + 800)) note.textContent = text;
  }

  function buildInput(box, placeholder, label, submit, typing) {
    box.innerHTML = `<form class="bb-form" autocomplete="off">
        <label class="sr" for="reply">Your response</label>
        <input id="reply" maxlength="80" placeholder="${esc(placeholder)}" enterkeyhint="send" autocapitalize="off" spellcheck="false">
        <button class="btn primary" type="submit">${esc(label)}</button>
      </form>
      <p class="bb-note small">Just the answer is fine. Spelling slips are OK.</p>`;
    const input = box.querySelector("input");
    input.addEventListener("input", () => typing(input.value));
    box.querySelector("form").addEventListener("submit", e => {
      e.preventDefault();
      clearTimeout(typingTimer);
      clearTimeout(finalTimer);
      submit(input.value.trim());
    });
    setTimeout(() => input.focus({ preventScroll: true }), 30);
  }

  function buildBet(box, min, max, start, label) {
    start = Math.max(min, Math.min(max, start));
    box.innerHTML = `<form class="bb-form bet" autocomplete="off">
        <label class="sr" for="bet">Your bet</label>
        <input id="bet" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${start}">
        <div class="bb-quick">
          <button type="button" data-v="${min}">Min</button>
          <button type="button" data-v="${Math.floor(max / 2)}">Half</button>
          <button type="button" data-v="${max}">All in</button>
        </div>
        <button class="btn primary" type="submit">${esc(label)}</button>
      </form>
      <p class="bb-note small">Bet from ${fmt(min)} to ${fmt(max)}.</p>`;
    const input = box.querySelector("input");
    box.querySelectorAll("[data-v]").forEach(b => b.addEventListener("click", () => { input.value = b.dataset.v; }));
    box.querySelector("form").addEventListener("submit", e => {
      e.preventDefault();
      const v = Math.round(Number(input.value));
      send("wager", { amount: v });
    });
    setTimeout(() => input.focus({ preventScroll: true }), 30);
  }

  // ---- Contestant desks -----------------------------------------------------------------------------
  function desks(s) {
    const box = $("desks");
    const before = AceFX.snap(box);
    box.innerHTML = "";
    const ids = s.started ? (s.contestants || []) : s.players.filter(p => p.role === "player").map(p => p.id);
    if (!ids.length) box.innerHTML = '<li class="muted">Nobody has a seat yet.</li>';
    const lastResp = s.responses && s.responses.length ? s.responses[s.responses.length - 1] : null;
    ids.forEach((id, k) => {
      const seatNo = (s.seats || []).findIndex(x => x.id === id);
      const seatInfo = (s.seats || []).find(x => x.id === id) || (s.players || []).find(p => p.id === id) || {};
      const li = document.createElement("li");
      const score = s.started ? (s.scores[id] || 0) : 0;
      let lamp = "";
      if (s.started && !s.over) {
        if (s.buzzer === id) lamp = " spot";
        else if ((s.locked || []).includes(id)) lamp = " out";
        else if (s.phase === "buzz" && !(s.clue && s.clue.dd)) lamp = " ready";
        if (s.phase === "reveal" && lastResp && lastResp.pid === id) lamp = lastResp.right ? " right" : " out";
      }
      li.className = "bb-desk" + (id === s.you ? " me" : "") + (seatInfo.online === false ? " away" : "") +
        (s.started && s.control === id && !s.over ? " control" : "") + ((s.winners || []).includes(id) ? " winner" : "") + lamp;
      li.dataset.key = id;
      li.innerHTML = `<span class="bb-pick" title="Picks next">▼</span><div class="bb-lamp"></div>
        <div class="bb-desk-front"><span class="bb-name"></span><span class="bb-pts"></span></div>`;
      li.insertBefore(AceFX.avatar(seatInfo.name || nameOf(id), seatNo >= 0 ? seatNo : k), li.firstChild.nextSibling);
      li.querySelector(".bb-name").textContent = seatInfo.name || nameOf(id);
      const pts = li.querySelector(".bb-pts");
      pts.classList.toggle("neg", score < 0);
      const was = shownScores[id] ?? score;
      if (was !== score) AceFX.countUp(pts, was, score, fmt);
      else pts.textContent = fmt(score);
      shownScores[id] = score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shownScores = {};
  }

  // ---- Sounds and moments ---------------------------------------------------------------------------
  function moments(s) {
    const newClue = s.n !== prev.n && (s.phase === "read" || s.phase === "dd_wager");
    if (newClue && s.clue) {
      requestAnimationFrame(() => zoomFrom(s.clue.c, s.clue.r));
      AceFX.sound(s.phase === "dd_wager" ? "win" : "flip");
    }
    if (s.phase === "buzz" && prev.phase !== "buzz") { openedAt = performance.now(); AceFX.sound("ding"); }
    if (s.phase === "answer" && prev.phase !== "answer" && s.buzzer) AceFX.sound(s.buzzer === me() ? "chime" : "hop");
    const n = (s.responses || []).length;
    if (n > prev.responses && s.started) {
      const r = s.responses[n - 1];
      AceFX.sound(r.right ? "chime" : "buzz");
    }
    if (s.phase === "reveal" && prev.phase !== "reveal" && !(s.responses || []).some(r => r.right)) AceFX.sound("lose");
    if (s.phase === "intro" && prev.round !== s.round && prev.phase) AceFX.sound("climb");
    if (s.phase === "final_wager" && prev.phase !== "final_wager") AceFX.sound("slide");
    const step = s.final && s.final.shown ? s.final.shown.length : null;
    if (step != null && step !== prev.step && step > 0) AceFX.sound(s.final.shown[step - 1].right ? "chime" : "buzz");
    prev = { phase: s.phase, n: s.n, round: s.round, responses: n, step, buzzer: s.buzzer };
  }

  function status(s) {
    const r = s.rounds === 1 ? "" : s.round === 1 ? "Double Board" : "Big Board";
    $("roundTag").textContent = !s.started ? "Lobby" : s.phase && s.phase.startsWith("final") || (s.over && s.final) ? "Final Board" : r || "Big Board";
    if (!s.started) {
      api.status("Lobby", "Buzz in first and reply with the question.");
      api.hint("");
      return;
    }
    if (s.over) { api.status("That's the show", s.result, "win"); api.hint(s.isHost ? "Press Play again for another show." : ""); return; }
    const p = s.phase;
    const lines = {
      intro: ["Get ready", "The board is coming up"],
      pick: [s.control === me() ? "Your pick" : `${nameOf(s.control)} picks`, "Choose a category and a value"],
      dd_wager: ["Double Down!", `${nameOf(s.control)} bets`],
      read: ["Read the clue", "Buzzers open soon"],
      buzz: ["Buzz in!", "First to buzz answers"],
      answer: [`${nameOf(s.buzzer)} answers`, "Reply with the question"],
      reveal: ["The answer", ""],
      final_wager: ["Final Board", "Place your bets"],
      final_answer: ["Final Board", "Write your response"],
      final_reveal: ["Final Board", "The big reveal"],
    }[p] || ["", ""];
    api.status(lines[0], lines[1], p === "buzz" || (p === "pick" && s.control === me()) ? "go" : "");
    api.hint("");
  }

  function render(s, a) {
    if (window.AceShowbook) AceShowbook.update(s);
    state = s;
    api = a;
    send = a.send;
    if (s.remaining != null) {
      deadline = Date.now() + s.remaining * 1000;
      total = s.limit || null;
      if (s.phase === "answer" && s.clue && s.clue.dd) total = Math.max(s.remaining, s.limit || 0);
    } else total = null;
    clearInterval(timer);
    timer = setInterval(tickClock, 200);
    status(s);
    grid(s);
    card(s);
    desks(s);
    consoleFor(s);
    moments(s);
    tickClock();
  }

  document.addEventListener("keydown", e => {
    if (e.code !== "Space" || e.repeat) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
    if (!$("buzz")) return;
    e.preventDefault();
    pressBuzz();
  });

  AceRoom.start({
    game: "bigboard",
    title: "ACE Big Board",
    blurb: "The buzzer quiz show where the board gives you the answer and you reply with the question. Two boards, hidden Double Downs and a Final Board bet.",
    players: "1 to 8 players; late arrivals can jump in.",
    canSkip: true,
    options: [
      { key: "length", label: "Show length", choices: [["full", "Full show: two boards + Final"], ["single", "Quick show: one board + Final"]] },
      { key: "buzz", label: "Buzz-in time", choices: [["7", "7 seconds to buzz in"], ["5", "5 seconds"], ["10", "10 seconds"]] },
      { key: "answer", label: "Answer time", choices: [["15", "15 seconds to answer"], ["10", "10 seconds"], ["20", "20 seconds"], ["30", "30 seconds"]] },
    ],
    myTurn: s => (s.phase === "pick" || s.phase === "dd_wager") ? s.control === s.you : s.phase === "answer" && s.buzzer === s.you,
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const id = s.seats[i] && s.seats[i].id;
      return s.scores && id in s.scores ? fmt(s.scores[id]) : "";
    },
    rules: `<ol>
      <li>The board has six categories with five clues each. The player in control picks one.</li>
      <li>Each clue is an <b>answer</b>. Once you've had time to read it, the buzzers light up: buzz first and reply with the <b>question</b> ("What is Mars?"). Just typing "Mars" is fine, and small spelling slips are OK.</li>
      <li>Right: you win the clue's value and pick next. Wrong: you lose it and everyone else can buzz in.</li>
      <li>Buzz before the lights and you're locked out for half a second. Buzzes that land together go to the quickest reaction.</li>
      <li><b>Double Down</b>: a hidden clue only the finder answers, for a bet of up to their score (or the board's top value).</li>
      <li>The <b>Double Board</b> doubles every value and hides two Double Downs.</li>
      <li><b>Final Board</b>: everyone with points sees the category, bets in secret, then answers one last clue. Most points wins.</li>
    </ol>
    <p class="muted small">The leader can press <b>Count it</b> if the judge marked a right answer wrong.</p>`,
    render,
  });
})();
