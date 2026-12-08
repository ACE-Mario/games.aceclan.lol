// Clan Trivia, online. The server (server/games/trivia.py) runs the clock, keeps the right
// answer secret until time is up, and scores everyone. This page shows the question, a timer
// and the leaderboard.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const LETTERS = "ABCD";
  let send = null, state = null, deadline = 0, timer = 0;
  let lastSecond = null, prevPhase = null, prevIndex = null, shownScores = {};

  const packChoices = Object.entries(window.TRIVIA_PACKS || {}).map(([k, p]) => {
    const n = p.questions.split("\n").filter(l => l.includes("|") && !l.trim().startsWith("#")).length;
    return [k, `${p.name} (${n})`];
  });

  function tickClock() {
    const s = state;
    const clock = $("qClock");
    if (!s || !s.started || s.over) { setClock("", null); return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    if (s.phase === "question") {
      const sec = Math.ceil(left);
      setClock(String(sec), left / s.limit);
      $("timerBar").style.width = (100 * left / s.limit) + "%";
      $("timerBar").className = left < 5 ? "low" : "";
      clock.classList.toggle("low", left < 5 && left > 0);
      if (left < 5 && left > 0 && sec !== lastSecond) {
        AceFX.sound("tick");
        AceFX.pulse(clock, "beat");
      }
      lastSecond = sec;
    } else if (s.phase === "ready") {
      setClock("", null);
      const n = left > 0.2 ? String(Math.ceil(left)) : "Go!", q = $("qText");
      if (q.dataset.n !== n) {
        q.dataset.n = n;
        q.innerHTML = '<small class="kicker">Get ready</small><span></span>';
        q.querySelector("span").textContent = n;
        AceFX.pulse(q, "tick");
      }
    } else if (s.phase === "reveal") {
      setClock(left > 0.3 ? `Next in ${Math.ceil(left)}` : "", null);
    }
  }

  // The clock: a number inside a ring that empties as time runs out (text only between questions).
  function setClock(text, frac) {
    const clock = $("qClock");
    clock.classList.toggle("off", !text);
    if (!clock.querySelector("svg")) {
      clock.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="ring-bg" cx="22" cy="22" r="19"/><circle class="ring-fg" cx="22" cy="22" r="19"/></svg><span></span>';
    }
    const span = clock.querySelector("span");
    if (span.textContent !== text) span.textContent = text;
    clock.classList.toggle("ringed", frac != null);
    if (frac == null) clock.classList.remove("low");
    const c = 2 * Math.PI * 19;
    const fg = clock.querySelector(".ring-fg");
    fg.style.strokeDasharray = c;
    fg.style.strokeDashoffset = String(c * (1 - Math.max(0, Math.min(1, frac || 0))));
  }

  // The top three on steps, shown when the quiz ends.
  function podium(s) {
    const box = $("podium");
    box.hidden = !s.over;
    if (!s.over) return;
    box.innerHTML = "";
    const top = s.board.slice(0, 3);
    [1, 0, 2].forEach(k => {
      const r = top[k];
      if (!r) return;
      const d = document.createElement("div");
      d.className = "step p" + (k + 1);
      d.appendChild(AceFX.avatar(r.name, seatOf(s, r.id), "lg"));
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

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);

  // The lobby's title card lists the categories the leader has ticked.
  function lobbyCard(s) {
    const box = $("lobbyPacks");
    const picked = String((s.options || {}).pack || "").split(",").filter(Boolean);
    const names = s.packs || Object.fromEntries(Object.entries(window.TRIVIA_PACKS || {}).map(([k, p]) => [k, p.name]));
    const key = picked.join(",") + "|" + ((s.options || {}).count || "") + "|" + ((s.options || {}).time || "");
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    picked.forEach(k => {
      const t = document.createElement("span");
      t.textContent = names[k] || k;
      box.appendChild(t);
    });
    const o = s.options || {};
    if (o.count || o.time) {
      const t = document.createElement("span");
      t.className = "info";
      t.textContent = [o.count && `${o.count} questions`, o.time && `${o.time}s each`].filter(Boolean).join(" · ");
      box.appendChild(t);
    }
  }

  // The contestants' desks: avatar, name, a lamp (green once locked in; on the reveal green for
  // right and red for wrong), a streak flame and the score on a lit display.
  function desks(s) {
    const box = $("board");
    box.hidden = !!(s.over && s.board && s.board.length <= 3);   // the podium already shows everyone
    const before = AceFX.snap(box);
    box.innerHTML = "";
    const rows = s.started ? s.board : s.players.filter(p => p.role === "player").map(p => ({ id: p.id, name: p.name, score: 0, online: p.online }));
    if (!rows.length) box.innerHTML = '<li class="muted">Nobody has a seat yet.</li>';
    const reveal = s.phase === "reveal" || s.phase === "done";
    const lead = s.started && rows.length && rows[0].score > 0 ? rows[0].score : null;
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      let lamp = "";
      if (s.started && s.phase === "question" && r.answered) lamp = " locked";
      if (s.started && reveal && s.right != null && r.playing) lamp = r.choice === s.right ? " right" : r.choice != null ? " wrong" : "";
      li.className = "desk" + (r.id === s.you ? " me" : "") + (r.online === false ? " away" : "") +
        ((s.winners || []).includes(r.id) ? " winner" : "") + lamp + (lead != null && r.score === lead ? " lead" : "");
      li.dataset.key = r.id;
      li.innerHTML = `<span class="desk-streak"></span><span class="desk-rank"></span><span class="desk-gain"></span><div class="desk-top"></div>
        <div class="desk-front"><span class="desk-name"></span><span class="desk-pts"></span></div>`;
      const seat = seatOf(s, r.id);
      li.insertBefore(AceFX.avatar(r.name, seat >= 0 ? seat : i), li.querySelector(".desk-top"));
      if (s.started) li.querySelector(".desk-rank").textContent = i + 1;
      else li.querySelector(".desk-rank").remove();
      li.querySelector(".desk-streak").textContent = r.streak >= 3 ? `🔥${r.streak}` : "";
      li.querySelector(".desk-name").textContent = r.name;
      li.querySelector(".desk-gain").textContent = r.gained ? `+${r.gained}` : "";
      const pts = li.querySelector(".desk-pts");
      const was = shownScores[r.id] ?? r.score;
      if (was !== r.score) AceFX.countUp(pts, was, r.score);
      else pts.textContent = r.score;
      shownScores[r.id] = r.score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shownScores = {};
  }

  function render(s, api) {
    if (window.AceShowbook) AceShowbook.update(s);
    state = s;
    const phaseChanged = s.phase !== prevPhase || s.index !== prevIndex;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 200);
    const me = api.me;
    const seated = me.role === "player";

    $("quiz").hidden = !s.started || s.over;            // the podium takes its place at the end
    $("lobbyShow").hidden = s.started;
    if (!s.started) lobbyCard(s);
    const ans = $("answers");
    if (s.started) {
      const q = s.question;
      $("qNum").textContent = s.phase === "ready" ? `${s.total} questions` : `Question ${s.index + 1} of ${s.total}`;
      const qText = $("qText");
      if (q || s.phase !== "ready") { qText.textContent = q ? q.q : ""; delete qText.dataset.n; }
      qText.classList.toggle("ready", !q);
      if (phaseChanged && s.phase === "question") AceFX.pulse(qText, "fresh");
      $("timerBar").parentElement.hidden = s.phase !== "question";
      ans.innerHTML = "";
      ans.classList.toggle("locked", s.myChoice != null);
      if (q) {
        const reveal = s.right != null;
        const total = reveal && s.counts ? s.counts.reduce((a, b) => a + b, 0) : 0;
        q.answers.forEach((a, i) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = `answer a${i}` + (phaseChanged && s.phase === "question" ? " pop-in" : "");
          b.style.setProperty("--d", i * 80 + "ms");
          if (s.myChoice === i) b.classList.add("mine");
          if (reveal) b.classList.add(i === s.right ? "right" : "wrong");
          b.disabled = !(s.phase === "question" && seated && s.myChoice == null && !s.over);
          b.innerHTML = `<b><i>${LETTERS[i]}</i></b><span class="txt"></span>`;
          b.querySelector(".txt").textContent = a;
          if (s.myChoice === i && !reveal) b.insertAdjacentHTML("beforeend", '<span class="lock">Locked in</span>');
          if (reveal && s.counts) {
            b.style.setProperty("--share", total ? s.counts[i] / total : 0);
            b.insertAdjacentHTML("afterbegin", '<span class="bar" aria-hidden="true"></span>');
            const who = document.createElement("span");
            who.className = "pickers";
            s.board.filter(r => r.choice === i).slice(0, 6).forEach((r, k) => {
              const av = AceFX.avatar(r.name, seatOf(s, r.id));
              av.style.setProperty("--i", k);
              av.title = r.name;
              who.appendChild(av);
            });
            who.insertAdjacentHTML("beforeend", `<small>${s.counts[i]}</small>`);
            who.setAttribute("aria-label", `${s.counts[i]} picked this`);
            b.appendChild(who);
          }
          b.addEventListener("click", () => send("answer", { choice: i }));
          ans.appendChild(b);
        });
      }
      const answered = s.board.filter(r => r.answered).length;
      const playing = s.board.filter(r => r.playing && r.online).length;
      let note = "", tone = "";
      if (s.phase === "question") {
        note = s.myChoice != null ? `Locked in ${LETTERS[s.myChoice]}. ` : "";
        note += `${answered} of ${playing} answered`;
      } else if (s.phase === "reveal" || s.over) {
        if (s.myChoice == null) note = seated ? "You didn't answer that one." : "";
        else if (s.myChoice === s.right) { note = `Right! +${s.myGained} points`; tone = " good"; }
        else { note = "Not this time."; tone = " bad"; }
      }
      const qNote = $("qNote");
      qNote.textContent = note;
      qNote.className = "q-note" + tone;
      if (s.phase === "question" && playing) {
        const dots = document.createElement("span");
        dots.className = "answer-dots";
        dots.setAttribute("aria-hidden", "true");
        for (let k = 0; k < playing; k++) dots.insertAdjacentHTML("beforeend", `<i class="${k < answered ? "on" : ""}"></i>`);
        qNote.appendChild(dots);
      }
      if (phaseChanged && s.phase === "reveal" && prevPhase === "question") {
        if (s.myChoice === s.right) AceFX.sound("chime");
        else if (s.myChoice != null) AceFX.sound("buzz");
        else AceFX.sound("flip");
      }
      if (phaseChanged && s.phase === "question") AceFX.sound("flip");
    }

    desks(s);
    podium(s);
    prevPhase = s.phase;
    prevIndex = s.index;

    if (!s.started) {
      api.status("Lobby", "Answer fast: 500 points for a right answer, up to 500 more for speed.");
      api.hint(seated ? "You've got a seat. Waiting for the quiz to start." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another round." : "Waiting for the leader to start another round.");
    } else if (s.phase === "question") {
      api.status(`Question ${s.index + 1}`, `${s.limit} seconds`, "go");
      api.hint(!seated ? "You're watching. Take a seat to join in; you'll start on 0 points."
        : s.myChoice == null ? "Pick an answer before time runs out." : "Answer locked in. Waiting for the others…", s.myChoice == null && seated ? "go" : "");
    } else {
      api.status(s.phase === "ready" ? "Get ready" : `Answer: ${LETTERS[s.right] ?? ""}`, s.phase === "ready" ? "First question coming up." : "");
      api.hint(seated ? "" : "You're watching. Take a seat to join in.");
    }
    tickClock();
  }

  // Big screens: zoom the show to fit the window with no scrolling. Phones scroll instead (zooming makes the text tiny).
  if (matchMedia("(min-width: 641px)").matches) document.body.classList.add("stage-fit");
  AceRoom.start({
    game: "trivia",
    title: "Clan Trivia",
    blurb: "Quick-fire multiple-choice questions. Be right, be fast, top the leaderboard.",
    players: "Any number of players; late arrivals can jump in mid-quiz.",
    canSkip: true,
    options: [
      { key: "pack", label: "Question categories (tick as many as you like)", choices: packChoices, multi: true },
      { key: "count", label: "How many", choices: [["10", "10 questions"], ["5", "5 questions"], ["15", "15 questions"], ["20", "20 questions"], ["30", "30 questions"]] },
      { key: "time", label: "Time limit", choices: [["20", "20 seconds each"], ["10", "10 seconds each"], ["15", "15 seconds each"], ["30", "30 seconds each"]] },
    ],
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      if (!s.board) return "";
      const id = s.seats[i] && s.seats[i].id;
      const r = s.board.find(x => x.id === id);
      return r ? `${r.score} pts` : "";
    },
    rules: `<ol>
      <li>Each question has up to four answers and a timer. Tap the one you think is right; you can't change it.</li>
      <li>A right answer scores 500 points, plus up to 500 more the faster you answer. Wrong or no answer scores 0.</li>
      <li>When time runs out, or everyone has answered, the right answer is shown and the next question follows.</li>
      <li>Most points after the last question wins. You can join mid-quiz from the Players panel.</li>
    </ol>
    <p class="muted small">The leader picks the categories (any mix), the number of questions and the time limit. Add your own clan questions to <code>trivia/questions.js</code>.</p>`,
    render(s, api) {
      send = api.send;
      render(s, api);
    },
  });
})();
