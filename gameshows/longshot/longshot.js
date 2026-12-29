// ACE Long Shot, online. The server (server/games/longshot.py) keeps the survey to itself, marks
// everyone's answers and paces the reveal; this page shows the question, takes your answer, and
// plays each answer down the column from 100 to its score.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX, SHOW = window.AceShow;
  let send = null, state = null, deadline = 0, timer = 0;
  let prevKey = "", animKey = "", anim = 0, shownSteps = -1, holding = null;   // holding: the answer still on its way down

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);
  const nameOf = (s, id) => ((s.board || []).find(r => r.id === id) || {}).name || "?";
  const fallSeconds = score => 0.8 + (100 - score) * 0.022;      // matches the server's pacing

  // ---- The clock ---------------------------------------------------------------------------
  function tickClock() {
    const s = state;
    if (!s || !s.started || s.over) { SHOW.clock($("qClock"), null); return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    if (s.phase === "question") SHOW.clock($("qClock"), left, s.limit);
    else if (s.phase === "jp_pick" || s.phase === "jp_answer") SHOW.clock($("qClock"), left, s.phase === "jp_pick" ? 20 : 45);
    else if (s.phase === "best") SHOW.clock($("qClock"), left, null, { text: left > 0.3 ? `Next in ${Math.ceil(left)}` : "" });
    else SHOW.clock($("qClock"), null);
    if (s.phase === "ready") {
      const n = left > 0.2 ? String(Math.ceil(left)) : "Go!", q = $("qText");
      if (q.dataset.n !== n) {
        q.dataset.n = n;
        q.innerHTML = '<small class="kicker">Get ready</small><span></span>';
        q.querySelector("span").textContent = n;
        FX.pulse(q, "tick");
      }
    }
  }

  // ---- The column ----------------------------------------------------------------------------
  function setTower(v, mode) {
    $("towerNum").textContent = Math.round(v);
    $("towerFill").style.setProperty("--v", v + "%");
    $("tower").className = "ls-tower" + (mode ? " " + mode : "");
  }

  // Play one answer down the column. `elapsed` is how far into it the server is, so someone
  // joining (or rejoining) half way through sees the right moment and no stale sound.
  function playGroup(s, g, elapsed) {
    cancelAnimationFrame(anim);
    const card = $("answerCard");
    card.className = "ls-card " + g.kind + (g.allowed ? " allowed" : "");
    card.innerHTML = "";
    const who = document.createElement("div");
    who.className = "ls-who";
    g.pids.slice(0, 8).forEach((p, k) => {
      const av = FX.avatar(nameOf(s, p), seatOf(s, p));
      av.style.setProperty("--i", k);
      who.appendChild(av);
    });
    const names = document.createElement("span");
    const list = g.pids.map(p => nameOf(s, p));
    names.textContent = list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(" and ");
    who.appendChild(names);
    const ans = document.createElement("p");
    ans.className = "ls-answer";
    ans.textContent = g.kind === "blank" ? "No answer" : g.show;
    const sub = document.createElement("p");
    sub.className = "ls-sub";
    if (g.kind === "right" && g.typed.length && g.typed.some(t => t.toLowerCase() !== g.show.toLowerCase())) sub.textContent = `typed: ${g.typed.join(", ")}`;
    const verdict = document.createElement("p");
    verdict.className = "ls-verdict";
    card.append(who, ans, sub, verdict);
    if (g.kind === "wrong" && s.isHost && !s.over) {
      const allow = document.createElement("button");
      allow.type = "button";
      allow.className = "btn small ls-allow";
      allow.textContent = "Allow it (counts as a Long Shot)";
      allow.title = "If this really is a right answer the list is missing, count it. Nobody in the survey gave it, so it scores 0.";
      allow.addEventListener("click", () => send("allow", { group: g.i }));
      card.appendChild(allow);
    }

    holding = g;
    const finish = quiet => {
      holding = null;
      if (state) desks(state);
      if (g.kind !== "right") {
        setTower(100, "miss");
        verdict.textContent = g.kind === "blank" ? "100 points" : "Not on our list · 100 points";
        if (!quiet) { SHOW.sound("wrong"); SHOW.lights("wrong", 2200); }
        return;
      }
      setTower(g.score, g.score === 0 ? "zero" : g.score <= 10 ? "low" : "done");
      verdict.textContent = g.score === 0 ? "LONG SHOT! 0 points" : `${g.score} ${g.score === 1 ? "person" : "people"} said it`;
      if (g.score === 0) {
        card.classList.add("zero");
        if (!quiet) { SHOW.sound("fanfare"); SHOW.lights("win", 3000); FX.confetti(90); }
      } else if (!quiet) {
        SHOW.sound(g.score <= 10 ? "correct" : "chime");
        if (g.score <= 10) SHOW.lights("right", 2000);
        else SHOW.lights("idle");
      }
    };

    if (g.kind !== "right") {
      setTower(100, "");
      if (elapsed > 0.6) { finish(true); return; }
      SHOW.lights("tension");
      setTimeout(() => finish(false), Math.max(0, 600 - elapsed * 1000));
      return;
    }
    const fall = fallSeconds(g.score);
    if (elapsed >= fall || matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(elapsed >= fall); return; }
    SHOW.lights("tension");
    setTower(100, "falling");
    const start = performance.now() - elapsed * 1000;
    let lastTick = 100;
    const step = now => {
      const t = (now - start) / 1000;
      if (t < 0.8) { anim = requestAnimationFrame(step); return; }      // a beat before it moves
      const v = Math.max(g.score, 100 - (t - 0.8) / 0.022);
      setTower(v, "falling");
      if (lastTick - v >= 4) { lastTick = v; SHOW.sound("tick"); }
      if (v <= g.score) { finish(false); return; }
      anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  // The answers already shown, best (lowest) at the top.
  function soFar(s, upto) {
    const box = $("sofar");
    box.innerHTML = "";
    const done = s.groups.filter(g => g.i < upto).sort((a, b) => a.score - b.score || a.show.localeCompare(b.show));
    box.hidden = !done.length;
    done.forEach(g => {
      const li = document.createElement("li");
      li.className = g.kind + (g.score === 0 && g.kind === "right" ? " zero" : "");
      li.innerHTML = '<b class="pts"></b><span class="txt"></span><span class="who"></span>';
      li.querySelector(".pts").textContent = g.score;
      li.querySelector(".txt").textContent = g.kind === "blank" ? "No answer" : g.show;
      li.querySelector(".who").textContent = g.pids.map(p => nameOf(s, p)).join(", ");
      if (g.kind === "wrong" && s.isHost && !s.over) {
        const allow = document.createElement("button");
        allow.type = "button";
        allow.className = "ls-allow-mini";
        allow.textContent = "Allow";
        allow.title = "Count it as a right answer (scores 0)";
        allow.addEventListener("click", () => send("allow", { group: g.i }));
        li.appendChild(allow);
      }
      box.appendChild(li);
    });
  }

  function bestTiles(s) {
    const box = $("bestTiles");
    box.innerHTML = "";
    // Only call them Long Shots when there's a 0 among them; otherwise they're just the lowest scorers.
    const kick = $("bestBoard").querySelector(".kicker");
    if (kick) kick.textContent = (s.best || []).some(a => a.score === 0) ? "Long shots you could have given" : "The lowest answers you could have given";
    (s.best || []).forEach((a, k) => {
      const d = document.createElement("div");
      d.className = "ls-tile" + (a.score === 0 ? " zero" : "");
      d.style.setProperty("--d", k * 120 + "ms");
      d.innerHTML = '<span class="txt"></span><b></b>';
      d.querySelector(".txt").textContent = a.show;
      d.querySelector("b").textContent = a.score;
      box.appendChild(d);
    });
  }

  // ---- Lobby, desks and the end ------------------------------------------------------------
  function lobbyCard(s) {
    const box = $("lobbyPacks");
    const o = s.options || {};
    const picked = String(o.pack || "").split(",").filter(Boolean);
    const key = picked.join(",") + "|" + o.count + "|" + o.time + "|" + o.jackpot + "|" + s.jackpotNow;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    picked.forEach(k => {
      const t = document.createElement("span");
      t.textContent = (s.packs || {})[k] || k;
      box.appendChild(t);
    });
    const t = document.createElement("span");
    t.className = "info";
    t.textContent = `${o.count} questions · ${o.time}s to answer`;
    box.appendChild(t);
    if (o.jackpot !== "off" && s.jackpotNow) {
      const j = document.createElement("span");
      j.className = "jp-tag";
      j.textContent = `Jackpot ${s.jackpotNow.toLocaleString("en-GB")}`;
      box.appendChild(j);
    }
  }

  function desks(s) {
    const cur = s.phase === "reveal" && s.step != null ? s.groups[s.step] : null;
    const wait = id => holding && cur && holding.i === cur.i && cur.pids.includes(id);   // don't give the score away early
    const rows = s.started
      ? s.board.map((r, i) => ({
        id: r.id, name: r.name, score: wait(r.id) ? r.total - cur.score : r.total, seat: seatOf(s, r.id), me: r.id === s.you, away: r.online === false,
        rank: i + 1,
        lamp: (s.winners || []).includes(r.id) ? "winner"
          : s.phase === "question" && r.locked ? "locked"
          : cur && cur.pids.includes(r.id) ? "spot" : "",
        tag: r.longshots ? "★".repeat(Math.min(3, r.longshots)) + (r.longshots > 3 ? r.longshots : "") : "",
        gain: r.round != null && !s.over && !wait(r.id) ? `+${r.round}` : "",
      }))
      : s.players.filter(p => p.role === "player").map((p, i) => ({ id: p.id, name: p.name, score: 0, seat: i, me: p.id === s.you, away: !p.online }));
    SHOW.desks($("board"), rows, { ranks: s.started });
    $("board").hidden = !!(s.over && rows.length <= 3);
  }

  function podium(s) {
    const box = $("podium");
    box.hidden = !s.over;
    if (!s.over) return;
    SHOW.podium(box, s.board.map(r => ({ name: r.name, score: r.total, seat: seatOf(s, r.id) })), v => `${v} pts`);
  }

  // ---- The Jackpot ---------------------------------------------------------------------------
  let jpTypingTimer = 0, jpKey = "";
  const num = n => Number(n || 0).toLocaleString("en-GB");
  function jackpot(s) {
    const box = $("jpPanel"), jp = s.jp, ph = s.phase;
    const on = !!jp && ph.startsWith("jp_");
    box.hidden = !on || ph === "jp_reveal";
    if (!on) { jpKey = ""; return; }
    const key = ph + "|" + jp.pick + "|" + jp.locked + "|" + jp.won + "|" + jp.mine;
    const fresh = key !== jpKey;
    jpKey = key;
    const plate = `<div class="jp-plate"><small>The Jackpot</small><b>${num(jp.value)}</b></div>`;
    if (ph === "jp_intro" && fresh) {
      box.innerHTML = `${plate}<p class="jp-line"><span class="jp-name"></span> for it. Pick one of three categories, give up to three answers.
        Find one <b>Long Shot</b> (a right answer nobody in the survey gave) and the Jackpot is yours.</p>`;
      box.querySelector(".jp-name").textContent = jp.mine ? "You go" : jp.name + " goes";
      SHOW.sound("fanfare"); SHOW.lights("win", 2600);
    } else if (ph === "jp_pick" && fresh) {
      box.innerHTML = `${plate}<p class="jp-line">${jp.mine ? "Pick your category." : ""}</p><div class="jp-cats"></div>`;
      if (!jp.mine) box.querySelector(".jp-line").textContent = `${jp.name} is picking a category…`;
      jp.cats.forEach((c, i) => {
        const b = document.createElement(jp.mine ? "button" : "div");
        b.className = "jp-cat";
        if (jp.mine) { b.type = "button"; b.addEventListener("click", () => { SHOW.sound("lockin"); send("jp_pick", { i }); }); }
        b.innerHTML = "<small></small><b></b><span></span>";
        b.querySelector("small").textContent = c.pack;
        b.querySelector("b").textContent = c.title;
        b.querySelector("span").textContent = c.prompt;
        box.querySelector(".jp-cats").appendChild(b);
      });
      SHOW.sound("sting"); SHOW.lights("tension");
    } else if (ph === "jp_answer") {
      if (fresh) {
        box.innerHTML = `${plate}<p class="jp-line"></p><form class="jp-form" autocomplete="off">
          ${[1, 2, 3].map(n => `<label class="jp-slot"><b>${n}</b><input maxlength="60" placeholder="Answer ${n}…" autocapitalize="words" spellcheck="false" ${jp.mine ? "" : "readonly tabindex=-1"}></label>`).join("")}
          ${jp.mine ? '<button class="btn primary" type="submit">Lock in my answers</button>' : ""}</form>`;
        box.querySelector(".jp-line").textContent = jp.mine
          ? "Three different answers. Only one has to be a Long Shot."
          : `${jp.name} is writing three answers. Shout your own at the screen!`;
        const form = box.querySelector("form"), inputs = [...form.querySelectorAll("input")];
        if (jp.mine) {
          const texts = () => inputs.map(i => i.value.trim());
          inputs.forEach((inp, k) => {
            inp.addEventListener("input", () => {
              clearTimeout(jpTypingTimer);
              jpTypingTimer = setTimeout(() => send("jp_typing", { texts: texts() }), 250);
            });
            inp.addEventListener("keydown", e => {
              if (e.key === "Enter" && k < 2) { e.preventDefault(); inputs[k + 1].focus(); }
            });
          });
          form.addEventListener("submit", e => {
            e.preventDefault();
            if (!texts().some(Boolean)) return;
            SHOW.sound("lockin");
            send("jp_answer", { texts: texts() });
          });
          if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => inputs[0].focus(), 60);
        }
        SHOW.sound("sting");
      }
      if (!jp.mine && jp.typing) {
        box.querySelectorAll("input").forEach((inp, k) => { inp.value = jp.typing[k] || ""; });
      }
    } else if (ph === "jp_end" && fresh) {
      box.innerHTML = jp.won
        ? `<div class="jp-plate won"><small>Jackpot won</small><b>${num(jp.value)}</b></div><p class="jp-line"><span class="jp-name"></span> found a Long Shot!</p>`
        : `<div class="jp-plate"><small>No Long Shot</small><b>${num(jp.next)}</b></div><p class="jp-line">The Jackpot rolls over to <b>${num(jp.next)}</b> for the next show.</p>`;
      const n = box.querySelector(".jp-name");
      if (n) n.textContent = jp.mine ? "You" : jp.name;
      if (jp.won) { SHOW.sound("fanfare"); SHOW.lights("win", 4000); FX.confetti(140); }
      else { SHOW.sound("wrong"); SHOW.lights("idle"); }
    }
  }

  // ---- Render --------------------------------------------------------------------------------
  function render(s, api) {
    if (window.AceShowbook) AceShowbook.update(s);
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 200);
    const me = api.me, seated = me.role === "player";
    $("quiz").hidden = !s.started || s.over;
    $("lobbyShow").hidden = s.started;
    if (!s.started) { lobbyCard(s); SHOW.lights("idle"); }

    if (s.started && !s.over) {
      const key = `${s.index}|${s.phase}`;
      const fresh = key !== prevKey;
      const q = s.question;
      const jpOn = s.phase.startsWith("jp_");
      $("qNum").textContent = jpOn ? "The Jackpot" : s.phase === "ready" ? `${s.total} questions` : `Question ${s.index + 1} of ${s.total}`;
      $("quiz").classList.toggle("jp-mode", jpOn);
      $("qPack").textContent = q ? q.pack : "";
      const qText = $("qText");
      if (q) { qText.textContent = q.title; delete qText.dataset.n; }
      else if (jpOn) { qText.textContent = ""; }
      qText.classList.toggle("ready", !q && !jpOn);
      $("qPrompt").textContent = q ? q.prompt : "";
      $("qHead").classList.toggle("small", ["reveal", "best", "jp_reveal", "jp_end", "jp_answer"].includes(s.phase));
      $("qHead").hidden = jpOn && !q;

      // Answering
      const asking = s.phase === "question";
      const canAnswer = asking && seated && s.myAnswer == null;
      $("answerForm").hidden = !canAnswer;
      if (fresh && canAnswer) {
        $("answerInput").value = "";
        $("lockBtn").disabled = false;
        if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => $("answerInput").focus(), 60);
      }
      $("myLock").hidden = !(s.myAnswer != null && (asking || s.phase === "reveal"));
      $("myLock").textContent = s.myAnswer != null ? `Locked in: ${s.myAnswer}` : "";
      const locked = s.board.filter(r => r.locked).length, playing = s.board.filter(r => r.playing && r.online).length;
      const note = $("qNote");
      note.textContent = asking ? `${locked} of ${playing} locked in` : "";
      note.className = "q-note";
      if (fresh && asking) { SHOW.sound("sting"); SHOW.lights("idle"); FX.pulse(qText, "fresh"); }

      // Revealing
      const revealing = ["reveal", "best", "jp_reveal", "jp_end"].includes(s.phase);
      $("reveal").hidden = !revealing;
      if ((s.phase === "reveal" || s.phase === "jp_reveal") && s.step != null) {
        const g = s.groups[s.step];
        const k = `${s.phase}|${s.index}|${s.step}|${g.kind}`;
        if (k !== animKey) {
          animKey = k;
          if (shownSteps === -1 || s.step === 0) SHOW.sound("reveal");
          playGroup(s, g, s.stepElapsed || 0);
        } else if (g.allowed && !$("answerCard").classList.contains("allowed")) {
          playGroup(s, g, 99);
        }
        soFar(s, s.step);
        shownSteps = s.step;
      } else if (s.phase === "best" || s.phase === "jp_end") {
        cancelAnimationFrame(anim);
        animKey = "";
        shownSteps = -1;
        const groups = s.groups;
        const right = groups.filter(g => g.kind === "right");
        const top = right.length ? right.reduce((a, b) => (b.score < a.score ? b : a)) : null;
        if (top) {
          playGroup(s, top, 99);
          const card = $("answerCard");
          card.insertAdjacentHTML("afterbegin", `<p class="kicker ls-top">${s.phase === "jp_end" ? "Best Jackpot answer" : "Best answer this round"}</p>`);
        } else {
          setTower(100, "miss");
          $("answerCard").className = "ls-card none";
          $("answerCard").innerHTML = '<p class="kicker ls-top">Best answer this round</p><p class="ls-answer">Nobody found one!</p>';
        }
        soFar(s, groups.length);
        if (fresh && s.phase === "best") SHOW.lights("idle");
      }
      jackpot(s);
      $("bestBoard").hidden = s.phase !== "best";
      if (s.phase === "best") bestTiles(s);
      prevKey = key;
    } else {
      cancelAnimationFrame(anim);
      animKey = "";
      prevKey = "";
    }

    desks(s);
    podium(s);
    if (s.over && !podium.done) { podium.done = true; SHOW.lights("win", 4000); }
    if (!s.over) podium.done = false;

    if (!s.started) {
      api.status("Lobby", "Find the answer nobody else would think of.");
      api.hint(seated ? (s.isHost ? "You've got a seat. Press Start game when everyone's in." : "You've got a seat. Waiting for the show to start.") : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another show." : "Waiting for the leader to start another show.");
    } else if (s.phase === "question") {
      api.status(`Question ${s.index + 1}`, "Lowest score wins", "go");
      api.hint(!seated ? "You're watching. Take a seat to join in." : s.myAnswer == null ? "Type a right answer that hardly anyone would think of." : "Locked in. Waiting for the others…", s.myAnswer == null && seated ? "go" : "");
    } else if (s.phase.startsWith("jp_")) {
      const jp = s.jp || {};
      api.status("The Jackpot", `${jp.mine ? "You play" : (jp.name || "?") + " plays"} for ${num(jp.value)} points`, "go");
      api.hint(s.phase === "jp_reveal" && s.isHost ? "Spot a right answer we marked wrong? Press Allow it." : "");
    } else if (s.phase === "reveal") {
      api.status("The column", "How many of the 100 said it?");
      api.hint(s.isHost ? "Spot a right answer we marked wrong? Press Allow it." : "");
    } else {
      api.status(s.phase === "ready" ? "Get ready" : "Round over", s.phase === "ready" ? "First question coming up." : "Lowest total is winning.");
      api.hint("");
    }
    tickClock();
  }

  $("answerForm").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("answerInput").value.trim();
    if (!text || !send) return;
    $("lockBtn").disabled = true;
    SHOW.sound("lockin");
    send("answer", { text });
    setTimeout(() => { $("lockBtn").disabled = false; }, 1500);   // if the server said no, try again
  });

  // The categories for the start screen come from the same file the server reads.
  function packChoices(text) {
    const out = [];
    let cur = null;
    text.split("\n").forEach(raw => {
      const line = raw.trim();
      const m = line.match(/^\[(\w+)\]\s*(.+)$/);
      if (m) { cur = [m[1], m[2], 0]; out.push(cur); }
      else if (line.startsWith("?") && cur) cur[2]++;
    });
    return out.map(([k, n, c]) => [k, `${n} (${c})`]);
  }

  function go(packs) {
    AceRoom.start({
      game: "longshot",
      title: "ACE Long Shot",
      blurb: "We asked 100 people. Give the right answer hardly any of them thought of. Lowest score wins.",
      players: "Any number of players; late arrivals can jump in.",
      canSkip: true,
      options: [
        { key: "pack", label: "Categories (tick as many as you like)", choices: packs, multi: true },
        { key: "count", label: "How many", choices: [["8", "8 questions"], ["5", "5 questions"], ["10", "10 questions"], ["12", "12 questions"], ["15", "15 questions"]] },
        { key: "time", label: "Time to answer", choices: [["30", "30 seconds to answer"], ["20", "20 seconds"], ["45", "45 seconds"], ["60", "60 seconds"]] },
        { key: "jackpot", label: "Jackpot", choices: [["on", "Jackpot round for the winner"], ["off", "No Jackpot round"]] },
      ],
      iWon: s => (s.winners || []).includes(s.you),
      seatTag: (i, s) => {
        const id = s.seats[i] && s.seats[i].id;
        const r = (s.board || []).find(x => x.id === id);
        return r ? `${r.total} pts` : "";
      },
      rules: `<ol>
        <li>Each question has lots of right answers, like "Name a country beginning with B". Before the show we asked 100 people the same thing.</li>
        <li>Everyone types one answer in secret and locks it in. You want a <b>right</b> answer that <b>hardly anyone</b> in the survey gave.</li>
        <li>On the reveal, the column starts at 100 and drops to the number of people who gave your answer. That's your score.</li>
        <li>A wrong answer, or no answer, scores the full 100. A right answer nobody gave scores 0: a <b>Long Shot</b>.</li>
        <li>Scores add up over the show. The <b>lowest total wins</b> (most Long Shots breaks a tie).</li>
        <li><b>The Jackpot:</b> the best-placed player picks one of three new categories and gives up to three answers. One Long Shot wins the Jackpot. Nobody wins it? It grows by 1,000 for the next show.</li>
      </ol>
      <p class="muted small">Spelling slips are forgiven. If we've marked a right answer wrong, the leader can press <b>Allow it</b> and it counts as a Long Shot. Questions live in <code>longshot/questions.txt</code>.</p>`,
      render(s, api) {
        send = api.send;
        render(s, api);
      },
    });
  }

  SHOW.studio($("gameView"));
  fetch("questions.txt?v=20261209").then(r => (r.ok ? r.text() : "")).catch(() => "")
    .then(t => go(packChoices(t || "").length ? packChoices(t) : [["geo", "Geography"]]));
})();
