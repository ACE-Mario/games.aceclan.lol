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
    if (s.phase === "question" || s.phase === "wager") {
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
      pts.textContent = `${fmtNum(r.score)} pts`;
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

  // The lobby's two pack cards. ACE Clan: is the live stats pack ready (it's built on the clan PC from the
  // stats API). ACE Custom: the leader types questions in (one per line, questions.js format) and they're
  // saved on the server for every game; everyone else just sees how many there are.
  let ownKey = null, ownWired = false;
  function lobbyPacks(s) {
    const c = s.clan || {};
    const note = $("clanNote");
    note.textContent = c.status === "ready" ? `${c.count} questions ready. Tick "ACE Clan (live stats)" in the Leader box to play them.`
      : c.status === "loading" ? "Fetching the clan's stats…" : "The clan PC's stats aren't answering right now, so this pack is resting.";
    note.className = "clan-note " + (c.status || "");
    const mine = Array.isArray(s.own);
    const ticked = String((s.options || {}).pack || "").split(",").includes("own");
    $("ownNote").textContent = mine
      ? `Your own questions, saved for every game (${s.ownCount || 0}). Tick "ACE Custom" in the Leader box to play them.${ticked ? " It's ticked." : ""}`
      : `${s.ownCount || 0} saved question${s.ownCount === 1 ? "" : "s"}${ticked ? ", in play this game" : ""}. The leader can add more.`;
    $("ownForm").hidden = !mine;
    $("ownWrap").hidden = !mine || !s.own.length;
    if (!ownWired) {
      ownWired = true;
      $("ownForm").addEventListener("submit", e => {
        e.preventDefault();
        const text = $("ownText").value.trim();
        if (!text) return;
        send("pack_add", { text });
        $("ownText").value = "";
      });
    }
    const key = mine ? JSON.stringify(s.own) : "-";
    if (key === ownKey) return;                      // only redraw when the pack changed
    ownKey = key;
    const list = $("ownList");
    list.innerHTML = "";
    (s.own || []).slice().reverse().forEach(q => {
      const li = document.createElement("li");
      li.innerHTML = '<span class="oq"></span><small class="oa"></small><button class="link-btn" type="button">Remove</button>';
      li.querySelector(".oq").textContent = q.q;
      li.querySelector(".oa").textContent = (q.num ? "Number: " : "") + q.a;
      li.querySelector("button").addEventListener("click", () => send("pack_remove", { id: q.id }));
      list.appendChild(li);
    });
  }

  // The end screen: the awards (fastest fingers, sharpshooter...) and every question with how the room did.
  let endKey = null;
  function endShow(s) {
    const box = $("endShow");
    box.hidden = !s.over || !(s.awards || []).length && !(s.recap || []).length;
    if (box.hidden) { endKey = null; return; }
    const key = JSON.stringify([s.awards, s.recap]);
    if (key === endKey) return;
    endKey = key;
    const aw = $("awards");
    aw.innerHTML = "";
    (s.awards || []).forEach((a, i) => {
      const d = document.createElement("div");
      d.className = "award";
      d.style.setProperty("--d", i * 120 + "ms");
      d.innerHTML = "<small></small><b></b><span></span>";
      d.querySelector("small").textContent = a.title;
      d.querySelector("b").textContent = a.name;
      d.querySelector("span").textContent = a.detail;
      aw.appendChild(d);
    });
    const ol = $("recapList");
    ol.innerHTML = "";
    (s.recap || []).forEach(r => {
      const li = document.createElement("li");
      li.innerHTML = '<span class="rq"></span><span class="ra"></span><small class="rs"></small>';
      li.querySelector(".rq").textContent = r.q;
      li.querySelector(".ra").textContent = r.answer;
      li.querySelector(".rs").textContent = r.kind === "number"
        ? (r.fastest ? `Closest: ${r.fastest}` : "Nobody guessed")
        : `${r.right} of ${r.of} right` + (r.fastest ? ` · fastest ${r.fastest} (${Number(r.secs).toFixed(1)}s)` : "");
      ol.appendChild(li);
    });
  }

  // Under the answer at a reveal: who was fastest, and how ACE has done on this question before.
  function facts(s) {
    const box = $("qFacts");
    const bits = [];
    if (s.fastest) bits.push(`⚡ Fastest: <b></b> in ${Number(s.fastest.secs).toFixed(1)}s`);
    if (s.hist && s.hist.asked) {
      const pct = Math.round(100 * s.hist.right / s.hist.asked);
      bits.push(`Before tonight ACE got this right ${s.hist.right} of ${s.hist.asked} times (${pct}%)` + (pct <= 25 ? ". A tough one!" : ""));
    }
    box.hidden = !bits.length;
    box.innerHTML = bits.map(b => `<span>${b}</span>`).join("");
    const nm = box.querySelector("b");
    if (nm) nm.textContent = s.fastest.name;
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
      const g = li.querySelector(".desk-gain");
      g.textContent = r.gained ? `${r.gained > 0 ? "+" : ""}${fmtNum(r.gained)}${r.bonus && s.kind === "choice" ? " 🔥" : ""}` : "";
      g.classList.toggle("neg", r.gained < 0);
      const pts = li.querySelector(".desk-pts");
      const was = shownScores[r.id] ?? r.score;
      if (was !== r.score) AceFX.countUp(pts, was, r.score, fmtNum);
      else pts.textContent = fmtNum(r.score);
      shownScores[r.id] = r.score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shownScores = {};
  }

  const fmtNum = v => Number(v).toLocaleString("en-GB", { maximumFractionDigits: 3 });

  // A closest-number question: a number box while it's open, then the answer and everyone's guesses.
  function numberQuestion(s, seated, phaseChanged) {
    const box = $("answers");
    const q = s.question;
    if (s.phase === "question") {
      if (s.myGuess != null) {
        box.innerHTML = `<div class="num-locked">Your guess: <b></b>${q.unit ? ` <small></small>` : ""}</div>`;
        box.querySelector("b").textContent = fmtNum(s.myGuess);
        if (q.unit) box.querySelector("small").textContent = q.unit;
        return;
      }
      if (!seated) { box.innerHTML = '<p class="num-watch">Everyone is typing a number. Closest wins.</p>'; return; }
      if (!phaseChanged && box.querySelector(".num-form")) return;
      box.innerHTML = `<form class="num-form" autocomplete="off">
        <label class="sr" for="numInput">Your guess</label>
        <input id="numInput" type="text" inputmode="decimal" placeholder="Type a number" maxlength="16">
        ${q.unit ? '<span class="num-unit"></span>' : ""}
        <button class="btn primary" type="submit">Lock in</button></form>`;
      if (q.unit) box.querySelector(".num-unit").textContent = q.unit;
      const form = box.querySelector("form"), inp = form.querySelector("input");
      form.addEventListener("submit", e => {
        e.preventDefault();
        const v = inp.value.replace(/[,\s]/g, "");
        if (v === "" || isNaN(Number(v))) { AceFX.pulse(inp, "shake"); return; }
        AceFX.sound("flip");
        send("answer", { value: v });
      });
      if (!matchMedia("(pointer: coarse)").matches) setTimeout(() => inp.focus(), 60);
      return;
    }
    // Reveal: the answer, then every guess, closest first.
    const ans = s.answer;
    const rows = s.board.filter(r => r.guess != null).sort((a, b) => Math.abs(a.guess - ans) - Math.abs(b.guess - ans));
    box.innerHTML = `<div class="num-answer"><small>The answer</small><b></b>${q.unit ? "<span></span>" : ""}</div><div class="num-line" aria-hidden="true"></div><ol class="num-guesses"></ol>`;
    numberLine(box.querySelector(".num-line"), s, rows, ans);
    box.querySelector(".num-answer b").textContent = fmtNum(ans);
    if (q.unit) box.querySelector(".num-answer span").textContent = q.unit;
    const ol = box.querySelector(".num-guesses");
    if (!rows.length) ol.innerHTML = '<li class="muted">Nobody guessed.</li>';
    rows.forEach((r, k) => {
      const li = document.createElement("li");
      li.className = (k === 0 ? "closest" : "") + (r.id === s.you ? " me" : "") + (Math.abs(r.guess - ans) < 1e-9 ? " exact" : "");
      li.style.setProperty("--d", k * 90 + "ms");
      li.appendChild(AceFX.avatar(r.name, seatOf(s, r.id)));
      li.insertAdjacentHTML("beforeend", '<span class="nm"></span><span class="gs"></span><span class="pt"></span>');
      li.querySelector(".nm").textContent = r.name;
      li.querySelector(".gs").textContent = fmtNum(r.guess);
      li.querySelector(".pt").textContent = `+${r.gained || 0}`;
      ol.appendChild(li);
    });
  }

  // A number line under the answer: the answer in the middle as a gold pin and everyone's guess as an avatar
  // dropped where it landed, so you can see at a glance who was close (and who was miles off).
  function numberLine(el, s, rows, ans) {
    if (!rows.length) { el.remove(); return; }
    const far = Math.max(...rows.map(r => Math.abs(r.guess - ans)), Math.abs(ans) * 0.05, 1);
    // % across, answer at 50. Square-root scale: one wild guess doesn't squash the close ones onto the pin.
    const at = v => 50 + 46 * Math.sign(v - ans) * Math.sqrt(Math.min(1, Math.abs(v - ans) / far));
    el.innerHTML = '<i class="nl-axis"></i><i class="nl-pin" style="left:50%"></i>';
    rows.forEach((r, k) => {
      const av = AceFX.avatar(r.name, seatOf(s, r.id));
      av.classList.add("nl-dot");
      if (r.id === s.you) av.classList.add("me");
      av.title = `${r.name}: ${fmtNum(r.guess)}`;
      av.style.left = at(r.guess) + "%";
      av.style.setProperty("--row", k % 3);
      av.style.setProperty("--d", 300 + k * 90 + "ms");
      el.appendChild(av);
    });
  }

  // Before the Final: everyone bets some or all of their points on a question they haven't seen yet.
  function wagerScreen(s, seated, phaseChanged) {
    const box = $("answers");
    const w = s.wager || {};
    const qText = $("qText");
    qText.innerHTML = '<small class="kicker">The Final · category</small><span></span>';
    qText.querySelector("span").textContent = w.pack;
    delete qText.dataset.n;
    if (!seated || !w.have) {
      box.innerHTML = `<p class="num-watch">${!seated ? "Everyone is placing their bets…" : "You've got no points to bet, so a right answer is worth 500. Nothing to lose!"}</p>`;
      return;
    }
    const key = "w|" + w.have + "|" + w.mine;
    if (!phaseChanged && box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = `<div class="wager"><p>You have <b>${fmtNum(w.have)}</b> points. How many will you bet?</p>
      <div class="wager-picks"></div>
      <form class="wager-form" autocomplete="off"><input type="text" inputmode="numeric" maxlength="9" placeholder="Or type an amount"><button class="btn" type="submit">Bet</button></form>
      <p class="wager-mine"></p></div>`;
    const picks = box.querySelector(".wager-picks");
    [["Nothing", 0], ["A quarter", 0.25], ["Half", 0.5], ["Three quarters", 0.75], ["All in", 1]].forEach(([label, f]) => {
      const amt = Math.floor(w.have * f);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "wager-btn" + (w.mine === amt ? " on" : "") + (f === 1 ? " all" : "");
      b.innerHTML = "<b></b><small></small>";
      b.querySelector("b").textContent = label;
      b.querySelector("small").textContent = fmtNum(amt);
      b.addEventListener("click", () => { AceFX.sound("chip"); send("wager", { bet: amt }); });
      picks.appendChild(b);
    });
    box.querySelector(".wager-form").addEventListener("submit", e => {
      e.preventDefault();
      const v = parseInt(e.target.querySelector("input").value.replace(/\D/g, ""), 10);
      if (!isNaN(v)) send("wager", { bet: v });
    });
    box.querySelector(".wager-mine").textContent = w.mine != null ? `Bet placed: ${fmtNum(w.mine)}. You can change it until the clock runs out.` : "";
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
    if (!s.started) { lobbyCard(s); lobbyPacks(s); }
    const ans = $("answers");
    if (s.started) {
      const q = s.question;
      const kind = s.phase === "wager" ? "wager" : s.kind;
      $("quiz").dataset.kind = kind || "";
      $("qNum").textContent = s.phase === "ready" ? `${s.total} questions`
        : kind === "wager" || kind === "final" ? "The Final"
        : `Question ${s.index + 1} of ${s.total}${kind === "number" ? " · Closest wins" : ""}`;
      const qPack = $("qPack");
      qPack.hidden = !(q && q.pack) || kind === "wager";
      if (q && q.pack) qPack.textContent = q.pack;
      const qText = $("qText");
      if (kind !== "wager" && (q || s.phase !== "ready")) { qText.textContent = q ? q.q : ""; delete qText.dataset.n; }
      qText.classList.toggle("ready", !q && kind !== "wager");
      if (phaseChanged && s.phase === "question") AceFX.pulse(qText, "fresh");
      $("timerBar").parentElement.hidden = s.phase !== "question" && s.phase !== "wager";
      ans.classList.toggle("numeric", kind === "number" || kind === "wager");
      if (kind === "wager") wagerScreen(s, seated, phaseChanged);
      else if (kind === "number" && q) numberQuestion(s, seated, phaseChanged);
      else { ans.innerHTML = ""; delete ans.dataset.key; }
      ans.classList.toggle("locked", s.myChoice != null);
      if (q && kind !== "number" && kind !== "wager") {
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
      if (kind === "wager") {
        const w = s.wager || {};
        note = `${w.in || 0} of ${w.of || 0} bets in`;
      } else if (kind === "number") {
        if (s.phase === "question") note = `${answered} of ${playing} guessed`;
        else if (s.myGuess != null) { note = `You were ${fmtNum(Math.abs(s.myGuess - s.answer))} out. +${s.myGained || 0} points`; tone = " good"; }
        else note = seated ? "You didn't guess that one." : "";
      } else if (s.phase === "question") {
        note = s.myChoice != null ? `Locked in ${LETTERS[s.myChoice]}. ` : "";
        if (kind === "final" && s.myWager != null) note += `You bet ${fmtNum(s.myWager)}. `;
        note += `${answered} of ${playing} answered`;
      } else if (kind === "final" && (s.phase === "reveal" || s.over)) {
        if (s.myChoice == null) { note = seated ? (s.myGained ? `No answer: ${fmtNum(s.myGained)}` : "You didn't answer the Final.") : ""; tone = s.myGained < 0 ? " bad" : ""; }
        else if (s.myChoice === s.right) { note = `Right! +${fmtNum(s.myGained || 0)}`; tone = " good"; }
        else { note = `Wrong. ${fmtNum(s.myGained || 0)}`; tone = " bad"; }
      } else if (s.phase === "reveal" || s.over) {
        if (s.myChoice == null) note = seated ? "You didn't answer that one." : "";
        else if (s.myChoice === s.right) {
          // Show where the points came from: 500 for being right, the rest for speed (and a streak).
          const p = s.myParts || {};
          const extra = [p.speed ? `${fmtNum(p.speed)} speed` : "", p.streak ? `${fmtNum(p.streak)} streak` : ""].filter(Boolean);
          note = `Right! +${fmtNum(s.myGained)} points${extra.length ? ` (500 + ${extra.join(" + ")})` : ""}`; tone = " good";
        }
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
      if (phaseChanged && s.phase === "reveal" && prevPhase === "question" && kind === "number") {
        AceFX.sound(s.board.some(r => r.id === s.you && r.guess != null) ? "chime" : "flip");
      } else if (phaseChanged && s.phase === "reveal" && prevPhase === "question") {
        if (s.myChoice === s.right) AceFX.sound("chime");
        else if (s.myChoice != null) AceFX.sound("buzz");
        else AceFX.sound("flip");
      }
      if (phaseChanged && s.phase === "question") AceFX.sound("flip");
      if (phaseChanged && s.phase === "wager") AceFX.sound("win");
    }

    if (s.started) facts(s.phase === "reveal" || s.over ? s : {});
    desks(s);
    podium(s);
    endShow(s);
    prevPhase = s.phase;
    prevIndex = s.index;

    if (!s.started) {
      api.status("Lobby", "Answer fast: 500 points for a right answer, up to 500 more for speed.");
      api.hint(seated ? "You've got a seat. Waiting for the quiz to start." : "Take a seat in the Players panel to play.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another round." : "Waiting for the leader to start another round.");
    } else if (s.phase === "wager") {
      api.status("The Final", "Bet some or all of your points", "go");
      api.hint(seated ? "Pick a bet before the clock runs out. Right: you win it. Wrong: you lose it." : "");
    } else if (s.phase === "question" && s.kind === "number") {
      api.status(`Question ${s.index + 1}`, "Closest number wins", "go");
      api.hint(!seated ? "You're watching." : s.myGuess == null ? "Type your best guess. Closer = more points." : "Guess locked in.", s.myGuess == null && seated ? "go" : "");
    } else if (s.phase === "question") {
      api.status(s.kind === "final" ? "The Final" : `Question ${s.index + 1}`, `${Math.round(s.limit)} seconds`, "go");
      api.hint(!seated ? "You're watching. Take a seat to join in; you'll start on 0 points."
        : s.myChoice == null ? "Pick an answer before time runs out." : "Answer locked in. Waiting for the others…", s.myChoice == null && seated ? "go" : "");
    } else {
      api.status(s.phase === "ready" ? "Get ready" : s.kind === "number" ? `Answer: ${s.answer != null ? fmtNum(s.answer) : ""}` : `Answer: ${LETTERS[s.right] ?? ""}`, s.phase === "ready" ? "First question coming up." : "");
      api.hint(seated ? "" : "You're watching. Take a seat to join in.");
    }
    tickClock();
  }

  // Keys: 1-4 or A-D pick an answer (not while typing in a box). Number questions have their own box + Enter.
  document.addEventListener("keydown", e => {
    const s = state;
    if (!s || !s.started || s.over || s.phase !== "question" || s.kind === "number" || s.myChoice != null) return;
    if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "")) return;
    const k = e.key.toLowerCase();
    const i = /^[1-4]$/.test(k) ? Number(k) - 1 : /^[a-d]$/.test(k) ? "abcd".indexOf(k) : -1;
    const btn = i >= 0 ? document.querySelectorAll("#answers .answer")[i] : null;
    if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
  });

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
      { key: "format", label: "Format", choices: [["show", "Show: streaks, closest-number questions, a Final wager"], ["classic", "Classic: multiple choice only"]] },
    ],
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      if (!s.board) return "";
      const id = s.seats[i] && s.seats[i].id;
      const r = s.board.find(x => x.id === id);
      return r ? `${Number(r.score).toLocaleString("en-GB")} pts` : "";
    },
    rules: `<ol>
      <li>Each question has up to four answers and a timer. Tap the one you think is right; you can't change it.</li>
      <li>A right answer scores 500 points, plus up to 500 more the faster you answer. Wrong or no answer scores 0.</li>
      <li>When time runs out, or everyone has answered, the right answer is shown and the next question follows.</li>
      <li>Most points after the last question wins. You can join mid-quiz from the Players panel.</li>
      <li>On a keyboard, press 1 to 4 (or A to D) to answer.</li>
    </ol>
    <p><b>Show format</b> (the default) adds:</p>
    <ul>
      <li><b>Streaks:</b> your 3rd right answer in a row is worth +100 more, the 4th +200, then +300 for every one after.</li>
      <li><b>Closest number:</b> every 4th question you type a number. Up to 1,000 points for being close (years: 10 points off for every year out), +250 for the closest guess, +500 for spot on.</li>
      <li><b>The Final:</b> before the last question you see its category and bet some or all of your points. Right: you win the bet. Wrong: you lose it. No points? A right answer is worth 500.</li>
    </ul>
    <p><b>ACE Clan (live stats)</b> asks about the clan itself, written from ACE's League stats: records, who's best and worst at what, mains, ranks and bans. <b>ACE Custom</b> is your own pack: the leader adds questions in the lobby and they're kept for every game.</p>
    <p class="muted small">The leader picks the categories (any mix), the number of questions and the time limit. At the end there are awards and a recap of every question.</p>`,
    render(s, api) {
      send = api.send;
      render(s, api);
    },
  });
})();
