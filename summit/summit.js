// ACE Summit, online: a fifteen-question money ladder with lifelines. The server (server/games/summit.py)
// runs the show: whose climb it is, the questions, the clock, the lifelines and every cue (sound,
// lights, the host's lines). This page draws the studio and sends the Climber's moves, the room's
// play-along guesses, Ask the Camp votes and Radio a Climber answers.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const LETTERS = "ABCD";
  const money = AceShow.money;
  const ICONS = {
    split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-7M12 14 6 4M12 14l6-10M4 7l2-3 3 1M20 7l-2-3-3 1"/></svg>',
    camp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20 12 5l9 15zM12 20v-6M9 20l3-6 3 6"/></svg>',
    radio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="13" rx="2"/><path d="M9 3l3 5M12 13a2 2 0 1 0 0 .01M8 18h8"/></svg>',
  };
  const NAMES = { split: "Split the Path", camp: "Ask the Camp", radio: "Radio a Climber" };
  let send = null, state = null, deadline = 0, timer = 0, built = false;
  let selected = null, selKey = "", radioPicking = false, radioConf = "think";

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  function tickClock() {
    const s = state;
    if (!s || !s.started || s.over) { AceShow.clock($("qClock"), null); return; }
    if (s.remaining == null) { AceShow.clock($("qClock"), null); return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    if (s.phase === "question" || s.phase === "poll" || s.phase === "radio") AceShow.clock($("qClock"), left, s.limit);
    else AceShow.clock($("qClock"), null);
  }

  // ---- The ladder -----------------------------------------------------------------------------
  function ladder(s) {
    const box = $("ladder");
    const L = s.ladder || [];
    const playing = s.started && !s.over && s.rung > 0;
    const key = [s.rung, s.phase, s.outcome, s.turn].join("|");
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = "";
      L.forEach((amt, i) => {
        const r = i + 1;
        const li = el("li");
        if ((s.safe || []).includes(r)) li.classList.add("safe");
        if (playing && r < s.rung) li.classList.add("done");
        if (playing && r === s.rung) li.classList.add(s.outcome === "wrong" ? "lost" : "at");
        li.innerHTML = `<b>${r}</b><span>${money(amt)}</span>`;
        box.appendChild(li);
      });
    }
    const mini = $("miniLadder");
    if (!playing) { mini.textContent = ""; return; }
    const won = s.rung >= 2 ? L[s.rung - 2] : 0;
    const safe = (s.safe || []).filter(r => r < s.rung).map(r => L[r - 1]).pop() || 0;
    mini.innerHTML = `<span>Q${s.rung} for <b>${money(L[s.rung - 1])}</b></span><span>Banked ${money(won)}</span><span>Safe ${money(safe)}</span>`;
  }

  // ---- Answers --------------------------------------------------------------------------------
  function answers(s, me) {
    const box = $("answers");
    box.innerHTML = "";
    const q = s.question;
    if (!q) return;
    const iClimb = s.climber === s.you;
    const reveal = s.right != null;
    const radioMe = s.phase === "radio" && s.radio && s.radio.pid === s.you;
    const fresh = box.dataset.q !== q.q;
    box.dataset.q = q.q;
    q.answers.forEach((a, i) => {
      const b = el("button", `answer a${i}` + (fresh ? " pop-in" : ""));
      b.type = "button";
      b.style.setProperty("--d", i * 110 + "ms");
      const gone = (s.hidden || []).includes(i);
      b.innerHTML = `<b><i>${LETTERS[i]}</i></b><span class="txt"></span>`;
      b.querySelector(".txt").textContent = gone ? "" : a;
      if (gone) b.classList.add("gone");
      if (s.pick === i) b.classList.add("final");
      if (iClimb && s.phase === "question" && selected === i) b.classList.add("final", "choosing");
      if (!iClimb && s.myAlong === i && s.phase !== "poll") b.classList.add("guess");
      if (s.phase === "poll" && s.myVote === i) b.classList.add("guess");
      if (reveal) b.classList.add(...(i === s.right ? ["right"] : s.pick === i ? ["wrong", "mine"] : ["wrong"]));
      let can = false;
      if (gone) can = false;
      else if (iClimb) can = s.phase === "question";
      else if (radioMe) can = true;
      else if (s.phase === "poll") can = s.myVote == null;
      else if (s.phase === "question") can = s.myAlong == null;
      b.disabled = !can;
      b.addEventListener("click", () => {
        if (iClimb) { selected = i; AceShow.sound("tick"); render(state, api); return; }
        if (radioMe) { send("radio_reply", { choice: i, conf: radioConf }); return; }
        if (s.phase === "poll") { send("vote", { choice: i }); AceShow.sound("lockin"); return; }
        send("along", { choice: i });
        AceShow.sound("lockin");
      });
      box.appendChild(b);
    });
  }

  // ---- Poll bars, radio call, climb result ------------------------------------------------------
  function extra(s) {
    const box = $("extra");
    box.innerHTML = "";
    const p = s.poll;
    if (p && p.result && s.question) {
      const bars = el("div", "sm-poll");
      p.result.forEach((pct, i) => {
        if ((s.hidden || []).includes(i)) return;
        const c = el("div", "sm-bar");
        c.style.setProperty("--p", pct / 100);
        c.innerHTML = `<span class="pct">${pct}%</span><i></i><b>${LETTERS[i]}</b>`;
        bars.appendChild(c);
      });
      box.appendChild(bars);
    } else if (s.phase === "poll") {
      box.appendChild(el("p", "sm-callout", s.climber === s.you ? `The Camp is voting… ${p ? p.voted : 0} in so far.`
        : p && p.mine != null ? `Vote in: ${LETTERS[p.mine]}. Waiting for the rest of the Camp…` : "Ask the Camp! Tap the answer you think is right."));
    }
    const r = s.radio;
    if (r && s.phase === "radio") {
      if (r.pid === s.you) {
        const call = el("div", "sm-radio me");
        call.innerHTML = `<p class="sm-callout"><b></b> is radioing you! Tap the answer you'd go for.</p><div class="sm-conf"></div>`;
        call.querySelector("b").textContent = state.contestants.find(c => c.id === s.climber)?.name || "The climber";
        const conf = call.querySelector(".sm-conf");
        [["sure", "I'm sure"], ["think", "I think"], ["guess", "Total guess"]].forEach(([k, label]) => {
          const b = el("button", "btn" + (radioConf === k ? " primary" : ""), label);
          b.type = "button";
          b.addEventListener("click", () => { radioConf = k; render(state, api); });
          conf.appendChild(b);
        });
        const no = el("button", "btn ghost", "No idea, sorry");
        no.type = "button";
        no.addEventListener("click", () => send("radio_reply", { choice: null }));
        conf.appendChild(no);
        box.appendChild(call);
      } else {
        box.appendChild(el("p", "sm-callout sm-radio", `📻 Radioing ${r.name}…`));
      }
    } else if (r && r.choice != null && s.phase === "question") {
      box.appendChild(el("p", "sm-callout sm-radio done", `📻 ${r.name}: "${r.confText} it's ${LETTERS[r.choice]}."`));
    }
    if (s.phase === "result" && s.kept != null) {
      const who = s.contestants.find(c => c.id === s.climber);
      const card = el("div", "sm-result " + (s.how || ""));
      card.innerHTML = `<small></small><b>${money(s.kept)}</b><span>points banked</span>`;
      card.querySelector("small").textContent = who ? who.name : "";
      box.appendChild(card);
    }
  }

  // ---- The Climber's controls ------------------------------------------------------------------
  function tools(s) {
    const box = $("tools");
    box.innerHTML = "";
    if (!s.started || s.over || !s.climber) return;
    const iClimb = s.climber === s.you;
    const live = iClimb && s.phase === "question";
    const row = el("div", "lifelines");
    ["split", "camp", "radio"].forEach(k => {
      const used = s.lifelines && s.lifelines[k];
      const b = el("button", "lifeline" + (used ? " used" : "") + (live && !used ? " live" : ""));
      b.type = "button";
      b.disabled = !live || used;
      b.title = NAMES[k];
      b.innerHTML = `<span class="ll-icon">${ICONS[k]}</span><span>${NAMES[k]}</span>`;
      b.addEventListener("click", () => {
        if (k === "radio") { radioPicking = !radioPicking; render(state, api); return; }
        send("lifeline", { which: k });
        AceShow.sound("whoosh");
      });
      row.appendChild(b);
    });
    box.appendChild(row);
    if (!iClimb) return;
    if (live && radioPicking) {
      const pick = el("div", "sm-friends");
      pick.appendChild(el("p", "small", "Who do you want to radio?"));
      const others = state.players.filter(p => p.id !== s.you && p.online !== false);
      others.forEach(p => {
        const b = el("button", "btn", p.name);
        b.type = "button";
        b.addEventListener("click", () => { radioPicking = false; send("lifeline", { which: "radio", friend: p.id }); });
        pick.appendChild(b);
      });
      const base = el("button", "btn ghost", "Base Camp (computer)");
      base.type = "button";
      base.addEventListener("click", () => { radioPicking = false; send("lifeline", { which: "radio", friend: "" }); });
      pick.appendChild(base);
      box.appendChild(pick);
    }
    if (live) {
      const act = el("div", "sm-actions");
      const walk = el("button", "btn ghost sm-walk", s.rung >= 2 ? `Walk away with ${money(s.ladder[s.rung - 2])}` : "Walk away with 0");
      walk.type = "button";
      walk.addEventListener("click", () => {
        if (walk.dataset.sure) { send("walk"); return; }
        walk.dataset.sure = "1";
        walk.textContent = "Sure? Tap again to walk";
        setTimeout(() => { if (walk.isConnected) { delete walk.dataset.sure; walk.textContent = `Walk away with ${money(s.rung >= 2 ? s.ladder[s.rung - 2] : 0)}`; } }, 3000);
      });
      const lock = el("button", "btn primary sm-lock", selected == null ? "Pick an answer" : `Final answer: ${LETTERS[selected]}`);
      lock.type = "button";
      lock.disabled = selected == null;
      lock.addEventListener("click", () => { send("lock", { choice: selected }); selected = null; });
      act.append(walk, lock);
      box.appendChild(act);
    }
  }

  function climberCard(s) {
    const box = $("climber");
    box.innerHTML = "";
    const c = s.contestants && s.contestants.find(x => x.id === s.climber);
    if (!c) return;
    box.appendChild(AceFX.avatar(c.name, c.seat));
    const t = el("span");
    t.innerHTML = `<small>${s.climber === s.you ? "You're climbing" : "Climbing"}</small><b></b>`;
    t.querySelector("b").textContent = c.name;
    box.appendChild(t);
  }

  function desks(s) {
    // The Climber's desk shows what they'd walk away with right now.
    const L = s.ladder || [];
    const climbing = s.started && !s.over && s.rung > 0 && s.phase !== "result";
    const now = !climbing ? 0 : s.outcome === "right" ? L[s.rung - 1] : s.rung >= 2 ? L[s.rung - 2] : 0;
    const rows = s.started ? s.contestants.map(c => ({
      id: c.id, seat: c.seat, name: c.name, score: c.banked + (c.id === s.climber ? now : 0), me: c.id === s.you, away: !c.online,
      lamp: c.id === s.climber && !s.over ? "spot" : (s.winners || []).includes(c.id) ? "winner" : (c.climbs.length ? "done" : ""),
      tag: c.camp ? `⛺ ${c.camp}` : "",
    })) : state.players.filter(p => p.role === "player").map((p, i) => ({ id: p.id, seat: i, name: p.name, score: null, me: p.id === s.you, away: p.online === false }));
    AceShow.desks($("desks"), rows, { format: v => money(v) });
  }

  function lobbyInfo(s) {
    const o = s.options || {};
    const box = $("lobbyInfo");
    const key = o.climbs + "|" + o.clock;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    [o.climbs === "2" ? "Two climbs each" : "One climb each", o.clock === "off" ? "No clock" : "Clock on", "3 lifelines"].forEach(t => box.appendChild(el("span", "", t)));
  }

  let api = null;
  function render(s, a) {
    api = a;
    state = s;
    if (!built) {
      built = true;
      AceShow.studio($("gameView"));
      AceShow.hostBox($("host"));
    }
    AceShow.play(s);
    if (s.started && s.host) AceShow.host($("host"), s.host);
    if (!s.started) $("host").hidden = true;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 200);

    const key = `${s.turn}|${s.rung}`;
    if (key !== selKey) { selKey = key; selected = null; radioPicking = false; radioConf = "think"; }
    if (s.phase !== "question") { selected = null; radioPicking = false; }

    $("lobbyShow").hidden = s.started;
    $("quiz").hidden = !s.started || s.over;
    $("podium").hidden = !s.over;
    if (!s.started) lobbyInfo(s);
    if (s.started && !s.over) {
      const L = s.ladder;
      $("qNum").textContent = s.rung ? `Q${s.rung} · ${money(L[s.rung - 1])}` : `Climb ${s.climbNo} of ${s.climbTotal}`;
      climberCard(s);
      const qt = $("qText");
      const text = s.question ? s.question.q : s.phase === "opening" ? "Welcome to the Summit" : "Get ready to climb…";
      if (qt.textContent !== text) { qt.textContent = text; AceFX.pulse && AceFX.pulse(qt, "fresh"); }
      qt.classList.toggle("ready", !s.question);
      answers(s, a.me);
      extra(s);
      tools(s);
      let note = "", tone = "";
      const iClimb = s.climber === s.you;
      if (s.phase === "question" && !iClimb) note = s.myAlong != null ? `Your guess: ${LETTERS[s.myAlong]}. ${s.alongCount} playing along.` : "Play along: tap your guess for a Camp point.";
      if (s.phase === "suspense") note = "Final answer…";
      if (s.phase === "reveal" || s.phase === "result") {
        if (s.outcome === "right") { note = "Correct!"; tone = " good"; }
        else if (s.outcome === "wrong") { note = "Wrong answer."; tone = " bad"; }
        else if (s.outcome === "walk") note = s.how === "time" ? "Out of time." : "Walked away.";
        if (!iClimb && s.myAlong != null && s.right != null) note += s.myAlong === s.right ? " You had it: +1 Camp point." : " Your guess was wrong.";
      }
      $("qNote").textContent = note;
      $("qNote").className = "q-note" + tone;
    }
    if (s.over) AceShow.podium($("podium"), [...s.contestants].sort((x, y) => y.banked - x.banked).map(c => ({ name: c.name, seat: c.seat, score: c.banked })), v => `${money(v)} pts`);
    ladder(s);
    desks(s);
    document.body.classList.toggle("sm-climbing", s.started && !s.over && s.climber === s.you);

    const seated = a.me.role === "player";
    const cname = s.contestants && (s.contestants.find(c => c.id === s.climber) || {}).name;
    if (!s.started) {
      a.status("Lobby", "Fifteen questions to a million points. Everyone gets a climb.");
      a.hint(seated ? "You've got a seat. Waiting for the leader to start the show." : "Take a seat to get a climb, or just watch and play along.");
    } else if (s.over) {
      a.status("That's the show!", s.result, "win");
      a.hint(s.isHost ? "Press Play again for another show." : "Waiting for the leader to start another show.");
    } else if (s.climber === s.you) {
      a.status(s.rung ? `Question ${s.rung} for ${money(s.ladder[s.rung - 1])}` : "Your climb", "You're in the Climber's chair", "go");
      a.hint(s.phase === "question" ? "Tap an answer, then Final answer to lock it in. Lifelines and Walk away are under the screen." : "", s.phase === "question" ? "go" : "");
    } else {
      a.status(cname ? `${cname} is climbing` : "ACE Summit", s.rung ? `Question ${s.rung} for ${money(s.ladder[s.rung - 1])}` : "");
      a.hint(s.phase === "radio" && s.radio && s.radio.pid === s.you ? "You're on the radio! Pick an answer to send back." :
        s.phase === "poll" ? "Ask the Camp: tap the answer you think is right." : "Play along: tap your guess each question to earn Camp points.");
    }
    tickClock();
  }

  AceRoom.start({
    game: "summit",
    title: "ACE Summit",
    blurb: "Fifteen questions to a million points. Take your turn in the Climber's chair, use your lifelines wisely, and know when to walk away.",
    players: "1 to 12 climbers; anyone else can watch and play along.",
    canSkip: true,
    options: [
      { key: "climbs", label: "Climbs", choices: [["1", "One climb each"], ["2", "Two climbs each"]] },
      { key: "clock", label: "Clock", choices: [["on", "Clock on (30 / 45 / 60 seconds)"], ["off", "No clock (classic)"]] },
    ],
    myTurn: s => s.climber === s.you && s.phase === "question",
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const c = s.contestants && s.contestants[i];
      return c ? `${money(c.banked)} pts` : "";
    },
    rules: `<ol>
      <li>Players take turns in the Climber's chair. Each climb is up to fifteen questions, from 100 points up to 1,000,000 at the Summit.</li>
      <li>Tap an answer, then <b>Final answer</b> to lock it in. Right: up a rung. Wrong: you drop to your last Base Camp (1,000 at Q5, 32,000 at Q10) and the climb ends.</li>
      <li>Not sure? <b>Walk away</b> before you lock in and keep everything you've won so far. With the clock on, running out of time counts as walking away.</li>
      <li>Three lifelines, once each per climb: <b>Split the Path</b> removes two wrong answers, <b>Ask the Camp</b> lets everyone else vote, and <b>Radio a Climber</b> asks someone in the room privately.</li>
      <li>Everyone else plays along: tap a secret guess on each question for a Camp point (⛺) if you're right.</li>
      <li>Most points banked after every climb wins.</li>
    </ol>`,
    render(s, a) {
      send = a.send;
      render(s, a);
    },
  });
})();
