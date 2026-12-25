// ACE Who Am I?, online. The server (server/games/whoami.py) deals the cards and never sends you your
// own. This page draws everyone round the table with their card stuck to their forehead, the asker's
// spotlight in the middle (question, live Yes/No/Maybe answers, what they've learned so far), and the
// dock: answer buttons for everyone else, question and guess boxes for the asker.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FX = window.AceFX;
  const LABEL = { yes: "Yes", no: "No", maybe: "Maybe" };
  let api = null, st = null, timerEnd = 0, timerLimit = 0, frame = 0, dockKey = "", soundKey = "", lastTick = -1;

  const nameOf = id => (st.players || []).find(p => p.id === id)?.name || "Someone";

  // ---- Heads round the table ---------------------------------------------------------------
  function note(card, mine) {
    if (!card) return `<div class="wa-note blank"><b>No card</b></div>`;
    const c = card.color || "#a78bfa";
    if (!card.name) {
      return `<div class="wa-note back" style="--c:${esc(c)}"><b>?</b>${card.pack ? `<small>${esc(card.pack)}</small>` : ""}${mine ? "<em>Who am I?</em>" : ""}</div>`;
    }
    const longest = Math.max(...String(card.name).split(/\s+/).map(w => w.length));
    const fit = longest >= 11 ? " xlong" : longest >= 8 ? " long" : "";   // long words shrink instead of breaking mid-word
    return `<div class="wa-note${card.solved ? " solved" : ""}${fit}" style="--c:${esc(c)}"><small>${esc(card.pack || "")}</small><b>${esc(card.name)}</b></div>`;
  }

  function drawHeads(s) {
    const box = $("heads");
    box.className = "wa-heads n" + s.seats.length;
    box.innerHTML = s.seats.map((seat, i) => {
      const p = s.hands[i];
      const card = p.cards.find(c => c.current) || p.cards[p.cards.length - 1];
      const mine = i === s.mySeat;
      const asking = i === s.turn && !s.over;
      const ans = s.phase === "ask" && s.answers[seat.id];
      const waiting = s.phase === "ask" && s.waiting.includes(seat.id);
      const pips = s.each > 1 ? `<div class="wa-pips">${Array.from({ length: s.each }, (_, j) => {
        const c = p.cards[j];
        return `<i class="${c && c.solved ? "ok" : j < p.idx ? "miss" : j === p.idx && !p.done ? "now" : ""}"></i>`;
      }).join("")}</div>` : "";
      const tag = p.done ? (p.out === "solved" ? "Got it!" : p.out === "turns" ? "Out of turns" : p.out === "left" ? "Left" : "Gave up") : "";
      return `<div class="wa-head${asking ? " asking" : ""}${mine ? " me" : ""}${p.done ? " done" : ""}${seat.online ? "" : " away"}" style="--av:${FX.color(i)}">
        ${note(card, mine && !p.done)}
        <div class="wa-face">${esc((seat.name || "?").trim()[0] || "?").toUpperCase()}${ans ? `<span class="wa-said ${ans}">${LABEL[ans]}</span>` : waiting ? `<span class="wa-said wait">…</span>` : ""}</div>
        <div class="wa-name">${esc(seat.name)}${mine ? " <small>(you)</small>" : ""}</div>
        <div class="wa-stats"><b>${p.score}</b> pts · ${p.qs} Q${p.wrong ? ` · ${p.wrong} wrong` : ""}</div>
        ${pips}${tag ? `<div class="wa-tag">${tag}</div>` : ""}
      </div>`;
    }).join("");
  }

  // ---- The spotlight in the middle -----------------------------------------------------------
  const QUICK = ["Am I a person?", "Am I real?", "Am I alive?", "Am I famous?", "Am I from a game?", "Am I from a film or show?", "Am I an animal?", "Am I food?", "Am I a place?", "Am I a sport or game?", "Am I bigger than a car?", "Am I a man?", "Am I a woman?", "Can I talk?", "Am I a League champion?", "Am I a hero?", "Am I a villain?", "Do I have a job?", "Can you hold me?", "Am I older than 100 years?", "Am I Australian?", "Am I American?", "Am I a cartoon?", "Can I fly?"];
  function notesList(list) {
    if (!list.length) return `<p class="wa-empty">No questions yet.</p>`;
    return `<ol class="wa-notes">${list.slice().reverse().map(n =>
      `<li class="${n.a}${n.guess ? " guess" : ""}"><span>${esc(n.q)}</span><b>${n.guess ? "Wrong" : n.a === "hint" ? "Hint" : LABEL[n.a]}</b></li>`).join("")}</ol>`;
  }

  function drawDesk(s) {
    const d = $("desk");
    if (!s.started) {
      if (document.activeElement && document.activeElement.id === "customText") return;
      const chosen = (s.options.packs || "").split(",").filter(Boolean);
      const chips = chosen.map(k => {
        const p = s.packInfo[k] || { name: k, color: "#a78bfa" };
        const size = k === "custom" ? s.customCount : k === "room" ? null : p.size;
        return `<span class="wa-chip" style="--c:${esc(p.color)}">${esc(p.name)}${size != null ? ` <small>${size}</small>` : ""}</span>`;
      }).join("");
      const custom = s.custom ? `<div class="wa-custom">
          <label for="customText"><b>Your own list</b> <small>(one name per line or split with commas; tick "Your own list" in Room → Leader to use it)</small></label>
          <textarea id="customText" rows="4" placeholder="e.g. Jerry the bot, Mario's cat, The ACE logo">${esc(s.custom.join("\n"))}</textarea>
          <button id="customSave" class="btn" type="button">Save list (${s.custom.length})</button>
        </div>` : "";
      d.innerHTML = `<div class="wa-lobby">
          <div class="wa-logo">${note({ name: null, pack: "Who am I?", color: "#f2b632" }, false)}<h2>Who Am I?</h2></div>
          <p>Everyone gets a card stuck to their head. You can see everyone's but your own. On your turn, ask yes or no questions on the call and work out who you are.</p>
          <div class="wa-chips"><span class="muted small">Packs:</span> ${chips}</div>
          ${custom}
        </div>`;
      const save = $("customSave");
      if (save) save.onclick = () => api.send("custom", { text: $("customText").value });
      return;
    }
    const t = s.turn, asker = s.seats[t], p = s.hands[t], mine = t === s.mySeat;
    const card = p.cards.find(c => c.current) || p.cards[p.cards.length - 1];
    let middle = "";
    if (s.over) {
      const order = s.seats.map((x, i) => i).sort((a, b) => s.hands[b].score - s.hands[a].score || s.hands[a].qsTotal - s.hands[b].qsTotal);
      middle = `<div class="wa-final"><h3>Final scores</h3><ol>${order.map(i => `<li><span>${esc(s.seats[i].name)}</span>
        <span class="muted small">${s.hands[i].cards.map(c => esc(c.name)).join(", ")}</span><b>${s.hands[i].score}</b></li>`).join("")}</ol></div>`;
    } else if (s.phase === "result" && s.last) {
      const l = s.last;
      middle = `<div class="wa-stamp ${l.a}">${LABEL[l.a]}!</div>
        <p class="wa-q">${esc(l.q)}</p>
        <p class="wa-tally">${["yes", "no", "maybe"].map(a => `<span class="${a}">${LABEL[a]} ${l.tally[a]}${l.who[a].length ? ` <small>${esc(l.who[a].join(", "))}</small>` : ""}</span>`).join("")}</p>`;
    } else if (s.phase === "judge" && s.guess) {
      middle = `<p class="wa-guess">${esc(asker.name)} guessed <b>${esc(s.guess.text)}</b></p>
        <div class="wa-stamp no">Not quite…</div>
        <p class="muted">${mine ? "Wait a moment: if the others think it's close enough they can still count it." : `Close enough? ${s.counts}/${s.countNeed} say count it.`}</p>`;
    } else if (s.phase === "solved" && s.guess) {
      const g = s.guess;
      middle = g.gaveUp ? `<p class="wa-guess">${esc(asker.name)} gave up. They were</p><div class="wa-reveal">${note({ name: g.card, pack: card?.pack, color: card?.color }, false)}</div>`
        : `<p class="wa-guess">${mine ? "You got it! You're" : `${esc(asker.name)} got it!`}</p>
           <div class="wa-reveal">${note({ name: g.card, pack: card?.pack, color: card?.color }, false)}</div>
           <p class="wa-points">+${g.points} points</p>`;
    } else {
      const answered = Object.keys(s.answers).length;
      middle = `<p class="wa-q${s.question ? "" : " muted"}">${s.question ? esc(s.question) : mine ? "Ask a yes or no question on the call." : `Listen for ${esc(asker.name)}'s question…`}</p>
        <p class="wa-tally live">${["yes", "no", "maybe"].map(a => {
          const n = Object.values(s.answers).filter(v => v === a).length;
          return `<span class="${a}">${LABEL[a]} ${n}</span>`;
        }).join("")}<span class="wait">${s.waiting.length ? `Waiting for ${esc(s.waiting.map(nameOf).join(", "))}` : answered ? "" : ""}</span></p>`;
    }
    d.innerHTML = `<div class="wa-spot">
        <div class="wa-asker">
          ${note(card, mine && !s.over)}
          <div class="wa-who"><b>${esc(asker.name)}</b><span>${s.over ? "" : mine ? "Your turn to ask" : "is asking"}</span>
            ${s.over ? "" : `<span class="muted small">Question ${p.qs + (s.phase === "ask" ? 1 : 0)} for this card${s.rule !== "classic" ? ` · ${s.rule} a turn` : ""}</span>`}</div>
        </div>
        <div class="wa-mid">${middle}</div>
        ${s.over ? "" : `<div class="wa-learned"><h4>${mine ? "What you know" : `What ${esc(asker.name)} knows`}</h4>${notesList(p.notes)}</div>`}
      </div>
      <div class="wa-timer" ${s.remaining == null || s.over ? "hidden" : ""}><i id="timerBar"></i><span id="timerText"></span></div>`;
  }

  // ---- The dock: answer buttons, or the asker's question and guess boxes ----------------------
  function drawDock(s) {
    const dock = $("dock");
    const mine = s.turn === s.mySeat, seated = s.mySeat != null;
    let key = "", html = "";
    if (!s.started || s.over) { key = "none"; }
    else if (!seated) { key = "watch"; html = `<p class="wa-hint">You're watching. You can see every card.</p>`; }
    else if (mine && s.phase === "ask") {
      key = "ask" + s.turnN + ":" + s.hands[s.mySeat].hintsLeft;
      html = `<form id="qForm" class="wa-row" autocomplete="off">
          <input id="qText" maxlength="120" placeholder="Type your question too (optional), e.g. Am I a person?">
          <button class="btn" type="submit">Show</button>
        </form>
        <div class="wa-quick" aria-label="Quick questions">${QUICK.map(q => `<button type="button" class="chip">${esc(q)}</button>`).join("")}</div>
        <form id="gForm" class="wa-row" autocomplete="off">
          <input id="gText" maxlength="60" placeholder="Think you know? Type who you are">
          <button class="btn primary" type="submit">Guess</button>
        </form>
        <div class="wa-row small-row">
          <button id="nextQ" class="btn" type="button">Use the answers so far</button>
          <button id="hintBtn" class="btn" type="button" ${s.hands[s.mySeat].hintsLeft ? "" : "disabled"} title="Costs 3 points">Hint (−3) · ${s.hands[s.mySeat].hintsLeft} left</button>
          <button id="giveUp" class="btn ghost" type="button">Give up</button>
        </div>`;
    } else if (!mine && s.phase === "ask") {
      const me = s.seats[s.mySeat].id, my = s.answers[me];
      key = "ans" + s.turnN + ":" + s.hands[s.turn].qs + ":" + (my || "");
      html = `<p class="wa-hint">Answer ${esc(s.seats[s.turn].name)}'s question <small>(Y / N / M keys)</small></p>
        <div class="wa-answers">${["yes", "no", "maybe"].map(a =>
          `<button class="wa-ans ${a}${my === a ? " on" : ""}" type="button" data-a="${a}">${LABEL[a]}</button>`).join("")}</div>`;
    } else if (!mine && s.phase === "judge") {
      key = "judge" + s.turnN + (s.iCounted ? "y" : "");
      html = `<p class="wa-hint">Was "${esc(s.guess?.text)}" close enough?</p>
        <div class="wa-answers"><button id="countIt" class="wa-ans yes${s.iCounted ? " on" : ""}" type="button" ${s.iCounted ? "disabled" : ""}>Count it</button></div>`;
    } else {
      key = "wait" + s.phase + s.turnN;
      html = `<p class="wa-hint">${s.phase === "result" ? "Next question coming up…" : mine && s.phase === "judge" ? "The others are checking your guess…" : ""}</p>`;
    }
    if (key === dockKey) return;
    dockKey = key;
    dock.innerHTML = html;
    dock.querySelectorAll(".wa-ans[data-a]").forEach(b => b.onclick = () => api.send("answer", { a: b.dataset.a }));
    if ($("countIt")) $("countIt").onclick = () => api.send("count");
    if ($("qForm")) {
      $("qForm").onsubmit = e => { e.preventDefault(); api.send("question", { text: $("qText").value }); $("qText").value = ""; };
      $("gForm").onsubmit = e => {
        e.preventDefault();
        const g = $("gText").value.trim();
        if (g) api.send("guess", { text: g });
      };
      $("nextQ").onclick = () => api.send("next");
      $("hintBtn").onclick = () => api.send("hint");
      dock.querySelectorAll(".wa-quick .chip").forEach(b => b.onclick = () => { api.send("question", { text: b.textContent }); FX.sound("flick"); });
      $("giveUp").onclick = () => { if (confirm("Give up and see your card? You get 0 points for it.")) api.send("giveup"); };
    }
  }

  addEventListener("keydown", e => {
    if (!st || !st.started || st.over || st.phase !== "ask" || st.mySeat == null || st.turn === st.mySeat) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = { y: "yes", n: "no", m: "maybe" }[e.key.toLowerCase()];
    if (a) api.send("answer", { a });
  });

  // ---- Timer ----------------------------------------------------------------------------------
  function runTimer() {
    cancelAnimationFrame(frame);
    const bar = $("timerBar"), text = $("timerText");
    if (!bar || !timerEnd) return;
    const step = () => {
      const left = Math.max(0, (timerEnd - performance.now()) / 1000);
      bar.style.width = (100 * left / timerLimit) + "%";
      bar.className = left < 10 ? "low" : "";
      text.textContent = Math.ceil(left) + "s";
      const whole = Math.ceil(left);
      if (whole <= 5 && whole > 0 && whole !== lastTick && st.turn === st.mySeat) { lastTick = whole; FX.sound("tick"); }
      if (left > 0) frame = requestAnimationFrame(step);
    };
    step();
  }

  function sounds(s) {
    const key = s.started ? `${s.turnN}:${s.phase}` : "";
    if (key === soundKey) return;
    soundKey = key;
    if (s.phase === "result" && s.last) FX.sound(s.last.a === "yes" ? "chime" : s.last.a === "no" ? "buzz" : "flip");
    else if (s.phase === "solved") FX.sound(s.guess && !s.guess.gaveUp ? "win" : "flip");
    else if (s.phase === "judge") FX.sound("buzz");
  }

  function render(s, a) {
    api = a; st = s;
    if (!s.started) {
      api.status("Who Am I?", s.isHost ? "Press Start game when everyone's in" : "Waiting for the leader to start", "go");
      $("heads").innerHTML = "";
      $("dock").innerHTML = ""; dockKey = "";
      drawDesk(s);
      return;
    }
    const asker = s.seats[s.turn]?.name || "Someone", mine = s.turn === s.mySeat;
    if (s.over) api.status("Game over", s.result, "win");
    else api.status(mine ? "Your turn" : `${asker}'s turn`, mine ? "Ask yes or no questions, then guess who you are" : `Answer ${asker}'s questions`, mine ? "go" : "");
    drawHeads(s);
    drawDesk(s);
    drawDock(s);
    sounds(s);
    if (s.remaining != null && !s.over) {
      timerLimit = s.limit || 60;
      timerEnd = performance.now() + s.remaining * 1000;
    } else timerEnd = 0;
    runTimer();
  }

  AceRoom.start({
    game: "whoami",
    title: "ACE Who Am I?",
    blurb: "A card stuck to your head that everyone else can see. Ask yes or no questions on the call, the others answer with buttons, and work out who you are before your friends do.",
    players: "2 to 12 players. Best on a Discord call.",
    canSkip: true,
    options: [
      { key: "packs", label: "Card packs", multi: true, choices: [["famous", "Famous people"], ["characters", "Film, TV & book characters"], ["gaming", "Video game characters"],
        ["league", "League champions"], ["animals", "Animals"], ["food", "Food & drink"], ["things", "Everyday things"], ["jobs", "Jobs"],
        ["places", "Places & landmarks"], ["sport", "Sports & games"], ["minecraft", "Minecraft"],
        ["valorant", "VALORANT agents"], ["room", "ACE Clan (people in this room)"], ["custom", "Your own list"]] },
      { key: "rule", label: "Turns", choices: [["classic", "Keep asking until you hear No"], ["3", "3 questions a turn"], ["1", "1 question a turn"]] },
      { key: "time", label: "Turn timer", choices: [["90", "90 seconds a turn"], ["60", "60 seconds"], ["120", "2 minutes"], ["0", "No turn timer"]] },
      { key: "cards", label: "Cards", choices: [["1", "1 card each"], ["2", "2 cards each"], ["3", "3 cards each"]] },
      { key: "length", label: "Game length", choices: [["0", "Until everyone gets theirs"], ["10", "10 turns each at most"], ["6", "6 turns each at most"]] },
      { key: "hint", label: "Pack hint", choices: [["yes", "Tell you which pack your card is from"], ["no", "Keep the pack secret"]] },
    ],
    myTurn: s => s.turn === s.mySeat && s.phase === "ask",
    seatTag: (i, s) => s.started && s.hands ? `${s.hands[i].score} pts` : "",
    rules: `<ol>
      <li>Everyone gets a secret card <b>stuck to their head</b>. You see everyone else's card, never your own.</li>
      <li>On your turn, ask <b>yes or no questions</b> out loud on the call ("Am I a person?", "Am I in a film?"). You can type them too so they show on screen.</li>
      <li>Everyone else answers with <b>Yes</b>, <b>No</b> or <b>Maybe</b>. The majority answer counts. With the classic rule you keep asking until you hear No.</li>
      <li>Think you know? <b>Type your guess</b> any time on your turn. Small typos are fine, and if the checker says no but it was close enough, the others can press <b>Count it</b>.</li>
      <li><b>Scoring:</b> 10 points for getting your card, plus 10 minus the questions you needed (never below 0). The first three cards solved get +5, +3 and +1. A wrong guess costs 2 points and ends your turn.</li>
      <li><b>Stuck?</b> Buy a hint on your turn for 3 points: the shape of the name (words and letters), then the first letters (and the pack, if the leader keeps packs secret). Tap a quick question to put it on screen without typing.</li>
      <li>The leader picks the packs (famous people, characters, gaming, League champions, animals, food, everyday things, jobs, places, sports and games, Minecraft, VALORANT agents, the people in the room, or your own list), the turn timer, cards each and game length.</li>
    </ol>`,
    render,
  });
})();
