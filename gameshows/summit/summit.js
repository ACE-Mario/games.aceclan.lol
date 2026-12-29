// ACE Summit, online: a fifteen-question money ladder with lifelines, climbed by the whole room as one team.
// The server (server/games/summit.py) runs the show: the questions, the clock, the team's votes (an answer
// locks in when everyone agrees, or the most popular pick when time runs out), the lifelines and every cue
// (sound, lights, the host's lines). This page draws the studio and sends votes and lifeline calls.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const LETTERS = "ABCD";
  const money = AceShow.money;
  const ICONS = {
    split: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21v-7M12 14 6 4M12 14l6-10M4 7l2-3 3 1M20 7l-2-3-3 1"/></svg>',
    camp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20 12 5l9 15zM12 20v-6M9 20l3-6 3 6"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
    radio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="13" rx="2"/><path d="M9 3l3 5M12 13a2 2 0 1 0 0 .01M8 18h8"/></svg>',
  };
  const NAMES = { split: "Split the Path", camp: "Ask the Camp", radio: "Radio a Climber", swap: "Swap the Question" };
  let send = null, state = null, api = null, deadline = 0, timer = 0, built = false;
  let radioPicking = false, radioConf = "think", qKey = "";

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const seated = s => !!(s.climbers || []).find(c => c.id === s.you && c.playing);

  function tickClock() {
    const s = state;
    if (!s || !s.started || s.over || s.remaining == null || !["question", "poll", "radio"].includes(s.phase)) { AceShow.clock($("qClock"), null); return; }
    AceShow.clock($("qClock"), Math.max(0, (deadline - Date.now()) / 1000), s.limit);
  }

  // ---- The ladder -----------------------------------------------------------------------------
  function ladder(s) {
    const box = $("ladder");
    const L = s.ladder || [];
    const playing = s.started && !s.over && s.rung > 0;
    const key = [s.rung, s.phase, s.outcome, s.climb].join("|");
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

  // Little avatars of the climbers who picked this. Each avatar drops in once, when that climber picks it: the
  // answers are redrawn on every update (every vote), and replaying the drop each time made them flicker away.
  let pickShown = new Set(), pickQ = "";
  function pickers(s, choice) {
    const who = el("span", "pickers");
    const qk = `${s.climb}|${s.rung}|${s.question ? s.question.q : ""}`;
    if (qk !== pickQ) { pickQ = qk; pickShown = new Set(); }
    const list = (s.climbers || []).filter(c => c.vote === choice);
    let fresh = 0;
    list.slice(0, 8).forEach(c => {
      const av = AceFX.avatar(c.name, c.seat);
      const k = c.id + ":" + choice;
      if (pickShown.has(k)) av.style.animation = "none";
      else { pickShown.add(k); av.style.animationDelay = (s.phase === "question" ? 0 : 400) + 70 * fresh++ + "ms"; }
      av.title = c.name;
      who.appendChild(av);
    });
    if (list.length > 8) who.insertAdjacentHTML("beforeend", `<small>+${list.length - 8}</small>`);
    return list.length ? who : null;
  }

  // ---- Answers --------------------------------------------------------------------------------
  function answers(s) {
    const box = $("answers");
    box.innerHTML = "";
    const q = s.question;
    if (!q) return;
    const me = seated(s);
    const reveal = s.right != null;
    const radioMe = s.phase === "radio" && s.radio && s.radio.pid === s.you;
    const campMe = s.phase === "poll" && !me;
    const fresh = box.dataset.q !== q.q;
    box.dataset.q = q.q;
    box.classList.toggle("agreeing", !!s.agreeing);
    q.answers.forEach((a, i) => {
      const b = el("button", `answer a${i}` + (fresh ? " pop-in" : ""));
      b.type = "button";
      b.style.setProperty("--d", i * 110 + "ms");
      const gone = (s.hidden || []).includes(i);
      b.innerHTML = `<b><i>${LETTERS[i]}</i></b><span class="txt"></span>`;
      b.querySelector(".txt").textContent = gone ? "" : a;
      if (gone) b.classList.add("gone");
      if (s.pick === i) b.classList.add("final");
      if (s.phase === "question" && s.myVote === i) b.classList.add("final", "choosing");
      if (campMe && s.poll && s.poll.mine === i) b.classList.add("guess");
      if (reveal) b.classList.add(...(i === s.right ? ["right"] : s.pick === i ? ["wrong", "mine"] : ["wrong"]));
      // Ask the Camp's result sits on the answers themselves (a fill bar and a percentage), so the screen
      // keeps its size: a separate chart pushed everything around and made the zoomed-to-fit show jump.
      const pct = s.poll && s.poll.result && !gone ? s.poll.result[i] : null;
      if (pct != null) {
        b.style.setProperty("--share", pct / 100);
        const bar = el("span", "bar");
        bar.setAttribute("aria-hidden", "true");
        if (pollDrawn === pollKey(s)) bar.style.animation = "none";
        b.prepend(bar);
        b.appendChild(el("small", "sm-pct", pct + "%"));
      }
      if (!gone && ["question", "suspense", "reveal", "result"].includes(s.phase)) {
        const who = pickers(s, i);
        if (who) b.appendChild(who);
      }
      let can = false;
      if (gone) can = false;
      else if (radioMe) can = true;
      else if (campMe) can = !s.poll || s.poll.mine == null;
      else if (me) can = s.phase === "question";
      b.disabled = !can;
      b.addEventListener("click", () => {
        if (radioMe) { send("radio_reply", { choice: i, conf: radioConf }); return; }
        if (campMe) { send("camp_vote", { choice: i }); AceShow.sound("lockin"); return; }
        if (s.myVote === i) { send("unvote"); return; }
        send("vote", { choice: i });
        AceShow.sound("tick");
      });
      box.appendChild(b);
    });
    if (s.poll && s.poll.result) pollDrawn = pollKey(s);
  }
  let pollDrawn = "";
  const pollKey = s => `${s.climb}|${s.rung}|${s.question ? s.question.q : ""}`;

  // ---- Team status, poll bars, radio call, end-of-climb card -----------------------------------
  function team(s) {
    const box = $("climber");
    box.innerHTML = "";
    if (!s.started || s.over) return;
    const voted = (s.climbers || []).filter(c => c.here && c.vote != null).length;
    const t = el("span", "sm-team");
    t.innerHTML = `<small></small><b></b>`;
    t.querySelector("small").textContent = s.climbsTotal > 1 ? `Team bank · climb ${s.climb} of ${s.climbsTotal}` : "Team bank";
    t.querySelector("b").textContent = `${money(s.banked + (s.phase !== "result" ? (s.outcome === "right" ? s.ladder[s.rung - 1] : s.rung >= 2 ? s.ladder[s.rung - 2] : 0) : 0))} pts`;
    box.appendChild(t);
    if (s.phase === "question" && s.teamSize > 1) {
      const v = el("span", "sm-votes" + (s.agreeing ? " agree" : s.deciding ? " split" : ""));
      v.textContent = s.agreeing ? "Everyone agrees!" : s.deciding ? "Split decision: agree before time runs out" : `${voted} of ${s.teamSize} voted`;
      box.appendChild(v);
    }
  }

  function extra(s) {
    const box = $("extra");
    const p = s.poll;
    // Rebuilt only when something on it changes, so the poll bars don't re-grow on every update.
    const key = JSON.stringify([s.phase, p, s.radio, s.hidden, s.kept, s.how, s.climb, radioConf, seated(s), s.question && s.question.q]);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    if (p && p.result && s.question && s.phase === "question") {
      const top = p.result.indexOf(Math.max(...p.result));
      box.appendChild(el("p", "sm-callout", `⛺ The Camp says ${LETTERS[top]} (${p.result[top]}%).`));
    } else if (s.phase === "poll") {
      box.appendChild(el("p", "sm-callout", seated(s) ? `The Camp is voting… ${p ? p.voted : 0} in so far.`
        : p && p.mine != null ? `Vote in: ${LETTERS[p.mine]}. Waiting for the rest of the Camp…` : "Ask the Camp! Tap the answer you think is right."));
    }
    const r = s.radio;
    if (r && s.phase === "radio") {
      if (r.pid === s.you) {
        const call = el("div", "sm-radio me");
        call.innerHTML = `<p class="sm-callout">The climbers are radioing you! Tap the answer you'd go for.</p><div class="sm-conf"></div>`;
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
      const card = el("div", "sm-result " + (s.how || ""));
      card.innerHTML = `<small>${s.climbsTotal > 1 ? `Climb ${s.climb}` : "The team"}</small><b>${money(s.kept)}</b><span>points banked</span>`;
      box.appendChild(card);
    }
  }

  // ---- Lifelines and the walk-away vote ----------------------------------------------------------
  function tools(s) {
    const box = $("tools");
    box.innerHTML = "";
    if (!s.started || s.over) return;
    const me = seated(s);
    const live = me && s.phase === "question";
    const row = el("div", "lifelines");
    ["split", "camp", "radio", "swap"].forEach(k => {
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
    if (live && radioPicking) {
      const pick = el("div", "sm-friends");
      pick.appendChild(el("p", "small", (s.watchers || []).length ? "Who's watching that you want to radio?" : "Nobody's watching, so Base Camp will answer."));
      (s.watchers || []).forEach(p => {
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
    if (s.question) {
      const W = s.walk;
      const act = el("div", "sm-actions");
      const won = s.rung >= 2 ? s.ladder[s.rung - 2] : 0;
      const walk = el("button", "btn sm-walk" + (s.myVote === W ? " on" : " ghost"));
      walk.type = "button";
      walk.disabled = !me || s.phase !== "question" || (!won && s.myVote !== W);      // nothing to walk away with on Q1
      if (s.phase !== "question") act.classList.add("held");      // keeps its space so the show doesn't jump
      walk.innerHTML = `<span></span>`;
      walk.querySelector("span").textContent = !won && s.myVote !== W ? "Nothing banked to walk away with yet"
        : s.myVote === W ? `Voting to walk away with ${money(won)}` : `Vote to walk away with ${money(won)}`;
      const who = pickers(s, W);
      if (who) walk.appendChild(who);
      walk.addEventListener("click", () => send(s.myVote === W ? "unvote" : "vote", { choice: W }));
      act.appendChild(walk);
      box.appendChild(act);
    }
  }

  function desks(s) {
    const reveal = s.right != null;
    const rows = s.started ? (s.climbers || []).filter(c => c.playing).map(c => ({
      id: c.id, seat: c.seat, name: c.name, score: c.spot, me: c.id === s.you, away: !c.here,
      lamp: s.over ? (s.banked ? "winner" : "") : reveal && c.vote != null ? (c.vote === s.right ? "right" : "wrong")
        : s.phase === "question" && c.vote != null ? "locked" : "",
    })) : state.players.filter(p => p.role === "player").map((p, i) => ({ id: p.id, seat: i, name: p.name, score: null, me: p.id === s.you, away: p.online === false }));
    AceShow.desks($("desks"), rows, { format: v => `${v} right` });
  }

  function finale(s) {
    const box = $("podium");
    box.hidden = !s.over;
    if (!s.over) return;
    const key = `${s.banked}|${(s.history || []).length}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    const card = el("div", "sm-result sm-final" + (s.banked >= 1000000 ? " summit" : ""));
    card.innerHTML = `<small>The team banked</small><b>${money(s.banked)}</b><span>points</span>`;
    if ((s.history || []).length > 1) {
      const climbs = el("span", "sm-climbs");
      climbs.textContent = s.history.map((h, i) => `Climb ${i + 1}: ${money(h.points)}`).join(" · ");
      card.appendChild(climbs);
    }
    box.appendChild(card);
  }

  function lobbyInfo(s) {
    const o = s.options || {};
    const box = $("lobbyInfo");
    const key = o.climbs + "|" + o.clock;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    [o.climbs === "1" ? "One climb" : `${o.climbs} climbs`, o.clock === "off" ? "No clock" : "Clock on", "4 lifelines", "Whole team climbs"].forEach(t => box.appendChild(el("span", "", t)));
  }

  function render(s, a) {
    if (window.AceShowbook) AceShowbook.update(s);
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

    const key = `${s.climb}|${s.rung}`;
    if (key !== qKey) { qKey = key; radioPicking = false; radioConf = "think"; }
    if (s.phase !== "question") radioPicking = false;

    $("lobbyShow").hidden = s.started;
    $("quiz").hidden = !s.started || s.over;
    if (!s.started) lobbyInfo(s);
    const me = seated(s);
    if (s.started && !s.over) {
      const L = s.ladder;
      $("qNum").textContent = s.rung ? `Q${s.rung} · ${money(L[s.rung - 1])}` : s.climbsTotal > 1 ? `Climb ${s.climb || 1} of ${s.climbsTotal}` : "The climb";
      team(s);
      const qt = $("qText");
      const text = s.question ? s.question.q : s.phase === "opening" ? "Welcome to the Summit" : "Get ready to climb…";
      if (qt.textContent !== text) { qt.textContent = text; AceFX.pulse(qt, "fresh"); }
      qt.classList.toggle("ready", !s.question);
      answers(s);
      extra(s);
      tools(s);
      let note = "", tone = "";
      if (s.phase === "question" && me) note = s.myVote == null ? "Tap the answer you'd go for. It locks in when the whole team agrees." : "Tap your pick again to take it back, or tap another to change.";
      if (s.phase === "question" && !me) note = "You're watching. Take a seat in the Players panel to join the climb.";
      if (s.phase === "suspense") note = "Final answer…";
      if (s.phase === "reveal" || s.phase === "result") {
        if (s.outcome === "right") { note = "Correct!"; tone = " good"; }
        else if (s.outcome === "wrong") { note = "Wrong answer."; tone = " bad"; }
        else if (s.outcome === "walk") note = s.how === "time" ? "Out of time." : "The team walked away.";
      }
      $("qNote").textContent = note;
      $("qNote").className = "q-note" + tone;
    }
    finale(s);
    ladder(s);
    desks(s);
    document.body.classList.toggle("sm-climbing", s.started && !s.over && me);

    if (!s.started) {
      a.status("Lobby", "Fifteen questions to a million points. The whole team climbs together.");
      a.hint(me ? (s.isHost ? "You've got a seat. Press Start game when everyone's in." : "You've got a seat. Waiting for the leader to start the show.") : "Take a seat to join the climb.");
    } else if (s.over) {
      a.status("That's the show!", s.result, s.banked ? "win" : "");
      a.hint(s.isHost ? "Press Play again for another climb." : "Waiting for the leader to start another show.");
    } else {
      a.status(s.rung ? `Question ${s.rung} for ${money(s.ladder[s.rung - 1])}` : "ACE Summit", s.teamSize > 1 ? `${s.teamSize} climbers` : "", s.phase === "question" && me && s.myVote == null ? "go" : "");
      a.hint(s.phase === "radio" && s.radio && s.radio.pid === s.you ? "You're on the radio! Pick an answer to send back." :
        s.phase === "poll" && !me ? "Ask the Camp: tap the answer you think is right." :
        me ? "Agree on an answer together. Lifelines and the walk-away vote are under the screen." : "Take a seat in the Players panel to join the climb.");
    }
    tickClock();
  }

  // The end banner: one team climbs, so a fall back to Base Camp isn't "You win!" and nobody gets "Game over".
  const roomBanner = AceFX.banner;
  AceFX.banner = (title, sub, good) => roomBanner(state && state.over && (title === "You win!" || title === "Game over")
    ? (state.banked >= 1000000 ? "Summit!" : state.banked ? "Banked!" : "The mountain wins") : title, sub, good);

  // Big screens: zoom the show to fit the window with no scrolling. Phones scroll instead (zooming makes the text tiny).
  if (matchMedia("(min-width: 641px)").matches) document.body.classList.add("stage-fit");
  AceRoom.start({
    game: "summit",
    title: "ACE Summit",
    blurb: "Fifteen questions to a million points, climbed together. Agree on every answer, use your lifelines wisely, and know when to walk away.",
    players: "Any number of climbers, all on one team. Late arrivals can join the climb.",
    canSkip: true,
    options: [
      { key: "climbs", label: "Climbs", choices: [["1", "One climb"], ["2", "Two climbs (scores add up)"], ["3", "Three climbs (scores add up)"]] },
      { key: "clock", label: "Clock", choices: [["on", "Clock on (30 / 45 / 60 seconds)"], ["off", "No clock (decide together)"]] },
    ],
    myTurn: s => s.phase === "question" && seated(s) && s.myVote == null,
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const c = s.climbers && s.climbers[i];
      return c ? `${c.spot} right` : "";
    },
    rules: `<ol>
      <li>Everyone with a seat climbs together as one team: fifteen questions, from 100 points up to 1,000,000 at the Summit.</li>
      <li>Each question, tap the answer you'd go for. Everyone sees who picked what, and you can change your mind. When the whole team agrees, it locks in.</li>
      <li>Can't agree? When time runs out the most popular pick goes in (with no clock, you get 20 seconds once everyone has voted).</li>
      <li>Right: up a rung. Wrong: the team drops to its last Base Camp (1,000 at Q5, 32,000 at Q10) and the climb ends. Vote <b>Walk away</b> to keep what you've won.</li>
      <li>Four lifelines, once each per climb, that anyone can call: <b>Split the Path</b> removes two wrong answers, <b>Ask the Camp</b> lets everyone watching vote, <b>Radio a Climber</b> asks someone watching privately, and <b>Swap the Question</b> throws the question away for a fresh one just as hard (with a full clock).</li>
      <li>Your desk counts how many times you backed the right answer.</li>
    </ol>`,
    render(s, a) {
      send = a.send;
      render(s, a);
    },
  });
})();
