// Dead Air, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
//
// The server (server/games/deadair.py) runs everything: questions, the Static Room minigames, who's a ghost, the
// Sign-Off race. This page only draws the state it's sent and turns taps into moves. render() runs on every
// update and builds the whole view again (no patching), so each draw* function below just returns elements.
//
// Two extra bits on top of the kit:
//   Host  - the radio host's lines. Each line is shown as a caption, and spoken once it has been recorded in the
//           Voice Booth (games.aceclan.lol/voicebooth writes voice/<id>.ogg). Played through shared/voicelines.js
//           (AceVoice, which also has the player's voice on/off switch) when that's on the page, else straight
//           from the file. No recordings = captions only, the game works the same.
//           Scripts: voice/lines.json (game moments) and voice/howto.json (the spoken How to play, howto-1...).
//   cues  - the page notices what changed since the last update (a new question, someone ghosted...) and asks the
//           host to say the matching line. Only on a change, so redraws never repeat a line.
(() => {
  "use strict";
  const { h } = AceKit;
  const LETTERS = ["A", "B", "C", "D"];

  // ===================================================================================================
  // The host: captions + optional recorded voice
  // ===================================================================================================
  const Host = (() => {
    const lines = {};               // id -> text, from voice/lines.json + voice/howto.json
    const missing = new Set();      // ids with no recording (only used without AceVoice, which keeps its own list)
    const queue = [];
    let busy = false;               // a line is being spoken (or its caption read) right now
    let gen = 0;                    // bumps when the queue is cut off, so a line that was cut can't restart it
    let own = null;                 // our own <audio>, when AceVoice isn't on the page
    let caption = { text: "", until: 0 };
    let onCaption = () => {};

    // Both scripts, for the captions. A missing file just means fewer captions.
    for (const file of ["voice/lines.json", "voice/howto.json"]) {
      fetch(file + "?v=20261227b").then(r => r.json()).then(list => {
        for (const l of list) lines[l.id] = l.text;
      }).catch(() => { /* no script: the host just stays quiet */ });
    }

    // Play one recorded line; resolves true if it played, false if there's no recording (or sound is off).
    function speak(id) {
      if (window.AceVoice) return AceVoice.play("deadair", id);
      if (missing.has(id)) return Promise.resolve(false);
      return new Promise(done => {                       // no shared player on the page: try the file ourselves
        const a = own = new Audio(`voice/${id}.ogg`);
        a.onended = () => done(true);
        a.onpause = () => { if (!a.ended) done(false); };
        a.onerror = () => { missing.add(id); done(false); };
        a.play().catch(() => done(false));               // the browser blocked sound until a tap: stay silent
      });
    }

    function next() {
      if (busy || !queue.length) return;
      const id = queue.shift();
      const text = lines[id];
      if (!text) return next();
      // The caption stays up about as long as the line takes to say (14 characters a second, at least 3 s).
      caption = { text, until: Date.now() + Math.max(3000, text.length * 70) };
      onCaption();
      busy = true;
      const my = gen;
      const done = () => { if (my === gen) { busy = false; next(); } };
      const read = () => setTimeout(done, Math.max(1500, text.length * 55));   // no recording: time to read it
      if (window.AceFX && AceFX.muted) read();
      else speak(id).then(ok => (ok ? done() : read()));
    }

    // Drop whatever is queued or being said.
    function cut() {
      gen++;
      queue.length = 0;
      busy = false;
      if (window.AceVoice) AceVoice.stop();
      if (own) { own.pause(); own = null; }
    }

    return {
      /** Say one line, or a random one of several ids. `now` cuts off anything still queued or playing first. */
      say(ids, now = false) {
        const list = Array.isArray(ids) ? ids : [ids];
        if (now) cut();
        queue.push(list[Math.floor(Math.random() * list.length)]);
        next();
      },
      /** Several lines in order (the how-to-play explainer). */
      run(ids) { cut(); queue.push(...ids); next(); },
      busy() { return busy || queue.length > 0; },
      stop() { cut(); caption.until = 0; onCaption(); },
      caption() { return Date.now() < caption.until ? caption.text : ""; },
      onCaption(fn) { onCaption = fn; },
    };
  })();

  // The caption box lives outside render's tree, so it can change between server updates.
  const captionBox = h("div", { class: "da-caption", "aria-live": "polite" });
  function showCaption() {
    const t = Host.caption();
    captionBox.textContent = t;
    captionBox.classList.toggle("on", !!t);
  }
  Host.onCaption(showCaption);
  setInterval(showCaption, 500);

  // The how-to-play explainer, read by the host (seven lines in voice/howto.json).
  const HOWTO = ["howto-1", "howto-2", "howto-3", "howto-4", "howto-5", "howto-6", "howto-7"];
  const howtoButton = () => h("button", { type: "button", class: "btn da-howto", onclick: () => Host.run(HOWTO) }, "▶ How to play (the host explains)");

  // ===================================================================================================
  // Cues: say the right line when something new happens
  // ===================================================================================================
  let last = null;                  // a few facts from the previous update, to compare with
  function cues(s) {
    const pub = s.pub || {};
    const now = {
      started: s.started, over: s.over, phase: s.phase, qno: pub.qno, ghosts: (pub.ghosts || []).length,
      finalN: pub.final ? pub.final.n : 0,
    };
    const was = last;
    last = now;
    if (!was || !s.started) return;
    if (!was.started && now.started) Host.say(["welcome_1", "welcome_2", "welcome_3"]);
    if (now.phase === was.phase && now.qno === was.qno && now.finalN === was.finalN && now.over === was.over) return;

    if (now.over && !was.over) {
      const winners = [].concat(s.winner == null ? [] : s.winner);
      const ghostWon = winners.length && winners.every(i => (pub.ghosts || []).includes(i));
      Host.say(ghostWon ? "win_ghost" : "win_alive", true);
      Host.say("goodnight");
      return;
    }
    if (now.phase === "question" && now.qno !== was.qno) {
      // now=true: a new question cuts off anything left over from the last one, so captions never lag behind
      Host.say(pub.qno === pub.rounds ? "question_last" : ["question_1", "question_2", "question_3", "question_4", "question_5"], true);
      const kinds = Object.values(pub.curses || {}).map(c => c.type);
      if (kinds.length) Host.say("curse_" + kinds[0]);
    }
    if (now.phase === "reveal" && was.phase === "question" && pub.reveal) {
      const n = pub.reveal.sent.length;
      Host.say(n === 0 ? ["allright_1", "allright_2", "allright_3"] : n > 1 ? "static_4" : ["static_1", "static_2", "static_3"], true);
      if (Object.keys(pub.reveal.curses || {}).length) Host.say(["haunt_1", "haunt_2"]);
    }
    if (now.phase === "static" && was.phase !== "static" && pub.static) {
      const k = pub.static.kind;
      Host.say("mini_" + k, true);
      if (pub.static.ghosts.length) Host.say(k === "dial" ? "mini_dial_ghosts" : k === "lines" ? "mini_lines_ghosts" : "mini_bet");
    }
    if (now.phase === "aftermath" && was.phase === "static" && pub.static && pub.static.result) {
      const lost = pub.static.result.lost.length;
      if (!lost) Host.say(["escaped_1", "escaped_2"], true);
      else if (was.ghosts === 0) Host.say("first_ghost", true);
      else Host.say(lost > 1 ? "ghosted_4" : ["ghosted_1", "ghosted_2", "ghosted_3"], true);
    }
    if (now.phase === "final" && was.phase !== "final" && was.phase !== "finalshow") {
      const alive = s.seats.length - (pub.ghosts || []).length;
      Host.say(alive === 0 ? "signoff_dead" : alive === 1 ? "signoff_alone" : "signoff_1", true);
      Host.say("signoff_2");
    } else if (now.phase === "final" && now.finalN !== was.finalN) {
      const close = Object.values(pub.final.pos).some(p => p === 1);
      // Between Sign-Off questions only say something if the last line has finished (they come fast)
      if (!Host.busy()) Host.say(close ? "near_exit" : ["final_q_1", "final_q_2"]);
    }
  }

  // ===================================================================================================
  // Small drawing helpers
  // ===================================================================================================
  const isGhost = (s, i) => ((s.pub && s.pub.ghosts) || []).includes(i);

  /** Everyone, alive first: name, points, and what's going on with them right now. */
  function roster(s, ui) {
    const pub = s.pub;
    const order = s.seats.map((x, i) => i).sort((a, b) => isGhost(s, a) - isGhost(s, b) || s.scores[b] - s.scores[a]);
    const inStatic = (pub.static && (s.phase === "static" || s.phase === "aftermath")) ? pub.static.players : [];
    return h("ol", { class: "da-roster" }, order.map(i => {
      const tags = [];
      if (isGhost(s, i)) tags.push(h("span", { class: "da-tag ghost" }, "Ghost"));
      if (inStatic.includes(i)) tags.push(h("span", { class: "da-tag static" }, "Static Room"));
      const curse = (pub.curses || {})[i];
      if (curse && s.phase === "question") tags.push(h("span", { class: "da-tag curse" }, "Haunted"));
      const waiting = s.everyone && (s.waitingOn || []).includes(i);
      const done = s.everyone && s.answered.includes(i);
      return h("li", { class: ["da-who", isGhost(s, i) && "ghost", i === ui.seat && "you", done && "done", waiting && "waiting"].filter(Boolean).join(" ") },
        window.AceFX ? AceFX.avatar(ui.name(i), i, "sm") : null,
        h("span", { class: "n" }, ui.name(i), h("small", {}, tags)),
        h("b", {}, s.scores[i]));
    }));
  }

  /** "Waiting for Ana and Bot 2", counting only the people who have a move in this phase. */
  function waiting(s, ui) {
    const left = s.waitingOn || [];
    if (!s.everyone || !left.length) return null;
    return h("p", { class: "kit-waiting muted" }, "Waiting for " + AceKit.list(left.map(ui.name)));
  }

  // ===================================================================================================
  // The main question
  // ===================================================================================================
  let haunt = null;                 // the living player this ghost means to haunt (kept between redraws)

  function drawQuestion(s, ui) {
    const pub = s.pub, me = ui.seat, ghost = me != null && isGhost(s, me);
    const q = ui.watching ? s.watchQ : (ui.me && ui.me.q);
    if (!q) return h("p", { class: "muted" }, "Tuning in...");
    const curse = me != null ? (pub.curses || {})[me] : null;
    const mine = s.myAnswer;
    const locked = mine != null;
    const rushDead = s.rushLeft === 0;

    const parts = [];
    parts.push(h("span", { class: "ace-eyebrow" }, `Question ${pub.qno} of ${pub.rounds}`));
    parts.push(q.text ? h("h2", { class: "da-qtext" }, q.text)
      : h("h2", { class: "da-qtext blackout" }, "▒▒▒▒ ▒▒▒▒▒ ▒▒ ▒▒▒ ▒▒▒▒▒▒▒▒ ▒▒▒▒"));
    parts.push(ui.clock());
    if (curse) {
      const by = ui.name(curse.by);
      const say = { blackout: "blacked out your question", garble: "garbled your answers", rush: "cut your clock short" }[curse.type];
      parts.push(h("p", { class: "da-cursed" }, `👻 ${by} ${say}.`,
        s.rushLeft != null && !locked ? h("b", {}, rushDead ? " Your line is dead." : ` ${Math.ceil(s.rushLeft)} s left.`) : null));
    }

    // A ghost picks who to haunt before answering (only counts if their answer is right).
    if (ghost && !locked) {
      const alive = s.seats.map((x, i) => i).filter(i => !isGhost(s, i));
      if (haunt == null || !alive.includes(haunt)) haunt = alive.length ? alive.reduce((a, b) => (s.scores[b] > s.scores[a] ? b : a)) : null;
      if (alive.length) {
        parts.push(h("div", { class: "da-haunt" }, h("span", {}, "Haunt if you're right:"),
          alive.map(i => h("button", { type: "button", class: "da-chip" + (haunt === i ? " on" : ""),
            onclick: () => { haunt = i; document.querySelectorAll(".da-haunt .da-chip").forEach(b => b.classList.toggle("on", b.dataset.seat == i)); },
            "data-seat": i }, ui.name(i)))));
      }
    }

    parts.push(h("div", { class: "da-answers" }, q.choices.map((c, i) =>
      h("button", { type: "button", class: "da-answer" + (locked && mine.pick === i ? " on" : ""),
        disabled: ui.watching || locked || rushDead,
        onclick: () => ui.send("answer", ghost ? { pick: i, target: haunt } : { pick: i }) },
      h("i", {}, LETTERS[i]), h("span", {}, c)))));

    if (locked) parts.push(h("p", { class: "da-sent" }, `Locked in: ${LETTERS[mine.pick]}.` +
      (ghost && mine.target != null ? ` Haunting ${ui.name(mine.target)} if you're right.` : "")));
    else if (ghost) parts.push(h("p", { class: "muted" }, "You're a ghost: right answers score 300 and haunt someone next question."));
    parts.push(waiting(s, ui));
    return h("section", { class: "da-card" }, parts);
  }

  function drawReveal(s, ui) {
    const r = s.pub.reveal;
    if (!r) return null;
    const by = i => r.picks.filter(p => p.pick === i);
    return h("section", { class: "da-card" },
      h("span", { class: "ace-eyebrow" }, `Question ${s.pub.qno} of ${s.pub.rounds}`),
      h("h2", { class: "da-qtext" }, r.text),
      h("div", { class: "da-answers reveal" }, r.choices.map((c, i) =>
        h("div", { class: "da-answer" + (i === r.right ? " right" : "") },
          h("i", {}, LETTERS[i]), h("span", {}, c),
          h("small", {}, by(i).map(p => (p.ghost ? "👻 " : "") + ui.name(p.seat) + (p.gain ? ` +${p.gain}` : "")).join(", "))))),
      r.picks.some(p => p.pick == null) ? h("p", { class: "muted" }, "No answer: " +
        AceKit.list(r.picks.filter(p => p.pick == null).map(p => ui.name(p.seat)))) : null,
      r.sent.length ? h("p", { class: "da-bad" }, "Into the Static Room: " + AceKit.list(r.sent.map(ui.name)))
        : h("p", { class: "da-good" }, "Every living player got it."),
      Object.entries(r.curses || {}).map(([t, c]) =>
        h("p", { class: "da-cursed" }, `👻 ${ui.name(c.by)} will haunt ${ui.name(+t)} next question.`)));
  }

  // ===================================================================================================
  // The Static Room
  // ===================================================================================================
  const HOW = {
    dial: "Pick a dial. One is dead, and the ghosts chose which.",
    lines: "Pick a channel. Jammed by a ghost, or picked by someone else too, and you're gone.",
    count: "Count the symbol and type how many. Exactly right or you're gone.",
    odd: "One cell is different. Tap it.",
  };

  function drawStatic(s, ui) {
    const b = s.pub.static;
    if (!b) return null;
    const me = ui.seat;
    const playing = me != null && b.players.includes(me);
    const rigging = me != null && b.ghosts.includes(me);
    const done = s.myAnswer != null;
    const res = s.phase === "aftermath" ? b.result : null;
    const parts = [h("span", { class: "ace-eyebrow" }, "The Static Room"), h("h2", { class: "da-qtext" }, b.name),
      h("p", { class: "muted" }, HOW[b.kind]), res ? null : ui.clock()];
    parts.push(h("p", {}, "In the room: " + AceKit.list(b.players.map(ui.name))));

    // The board itself: buttons for the player in the room, rig buttons for ghosts, a look for everyone else.
    if (b.kind === "dial" || b.kind === "lines") {
      const n = b.kind === "dial" ? b.dials : b.channels;
      const name = i => (b.kind === "dial" ? "Dial " + LETTERS[i] : "Ch " + (i + 1));
      const plays = res ? res.plays : {};
      const bad = res ? (b.kind === "dial" ? [b.dead] : b.jammed) : [];
      parts.push(h("div", { class: "da-dials " + b.kind }, Array.from({ length: n }, (x, i) => {
        const who = Object.entries(plays).filter(([, v]) => v === i).map(([k]) => ui.name(+k));
        const mine = done && s.myAnswer.value === i;
        const move = playing ? "play" : rigging ? "rig" : null;
        return h("button", { type: "button", class: ["da-dial", mine && "on", bad.includes(i) && "dead"].filter(Boolean).join(" "),
          disabled: !move || done || !!res, onclick: () => ui.send(move, { value: i }) },
        h("b", {}, name(i)), h("small", {}, res ? (bad.includes(i) ? (b.kind === "dial" ? "DEAD" : "JAMMED") + (who.length ? ": " : "") : "") + who.join(", ")
          : rigging ? (b.kind === "dial" ? "Kill this one" : "Jam this one") : ""));
      })));
    } else if (b.kind === "count") {
      parts.push(h("p", { class: "da-count-ask" }, "How many ", h("b", {}, b.symbol), " ?"));
      parts.push(h("div", { class: "da-burst" }, b.row.map(c => h("span", {}, c))));
      if (playing && !res) {
        parts.push(done ? h("p", { class: "da-sent" }, `Locked in: ${s.myAnswer.value}`)
          : ui.field("count-" + s.round + "-" + b.row.length, { move: "play", type: "number", placeholder: "How many?", button: "Lock it in" }));
      }
      if (res) parts.push(h("p", {}, "There were ", h("b", {}, String(b.answer)), "."));
    } else if (b.kind === "odd") {
      parts.push(h("div", { class: "da-grid" }, b.grid.map((c, i) =>
        h("button", { type: "button", class: ["da-cell", done && s.myAnswer.value === i && "on", res && i === b.answer && "right"].filter(Boolean).join(" "),
          disabled: !playing || done || !!res, onclick: () => ui.send("play", { value: i }) }, c))));
    }

    // Ghosts bet on who drops in the two skill games.
    if (rigging && !res && (b.kind === "count" || b.kind === "odd")) {
      parts.push(h("div", { class: "da-haunt" }, h("span", {}, "Bet on who drops (+300):"),
        b.players.map(i => h("button", { type: "button", class: "da-chip" + (done && s.myAnswer.target === i ? " on" : ""),
          disabled: done, onclick: () => ui.send("rig", { target: i }) }, ui.name(i)))));
    }
    if (!playing && !rigging && !res) parts.push(h("p", { class: "muted" }, "You're safe this time. Watch them sweat."));

    if (res) {
      const why = { froze: "froze", "dead dial": "picked the dead dial", jammed: "got jammed", "crossed lines": "crossed lines", wrong: "got it wrong" };
      parts.push(res.lost.length
        ? h("p", { class: "da-bad" }, res.lost.map(i => `${ui.name(i)} ${why[res.why[i]] || "lost"}`).join(". ") + ". Ghosts now.")
        : h("p", { class: "da-good" }, "Everyone made it out."));
    } else parts.push(waiting(s, ui));
    return h("section", { class: "da-card static" }, parts);
  }

  // ===================================================================================================
  // The Sign-Off race
  // ===================================================================================================
  function drawFinal(s, ui) {
    const f = s.pub.final;
    if (!f) return null;
    const far = Math.max(...Object.values(f.start));
    const order = s.seats.map((x, i) => i).sort((a, b) => f.pos[a] - f.pos[b] || isGhost(s, a) - isGhost(s, b));
    const moved = f.last ? f.last.moved : [];
    const track = h("ol", { class: "da-track" }, order.map(i =>
      h("li", { class: ["da-lane", isGhost(s, i) && "ghost", i === ui.seat && "you"].filter(Boolean).join(" ") },
        h("span", { class: "n" }, (isGhost(s, i) ? "👻 " : "") + ui.name(i)),
        // Steps run left to right towards the EXIT on the right (step far ... step 0). The custom property goes in
        // as a style string: Object.assign on element.style can't set "--n".
        h("span", { class: "steps", style: "--n:" + (far + 1) },
          Array.from({ length: far + 1 }, (x, k) => far - k).map(step => h("i", {
            class: [step === 0 && "exit", step === f.pos[i] && "here", step === f.pos[i] && moved.includes(i) && "moved",
              step === f.pos[i] && f.last && (f.last.slipped || []).includes(i) && "slipped"].filter(Boolean).join(" "),
          }, step === 0 ? "EXIT" : step === f.pos[i] ? "●" : ""))))));

    const parts = [h("span", { class: "ace-eyebrow" }, `Sign-Off · question ${f.n} of up to ${f.max}`), track];
    if (f.q && !s.over) {
      parts.push(h("h2", { class: "da-qtext" }, f.q.text));
      if (s.phase === "final") parts.push(ui.clock());
      const mine = s.myAnswer;
      parts.push(h("div", { class: "da-answers two" }, f.q.choices.map((c, i) =>
        h("button", { type: "button", class: ["da-answer", mine && mine.pick === i && "on", s.phase === "finalshow" && f.last && f.last.right === i && "right"].filter(Boolean).join(" "),
          disabled: ui.watching || s.phase !== "final" || mine != null, onclick: () => ui.send("final", { pick: i }) },
        h("i", {}, LETTERS[i]), h("span", {}, c)))));
      if (s.phase === "final") parts.push(waiting(s, ui));
      if (s.phase === "finalshow") parts.push(h("p", { class: moved.length ? "da-good" : "muted" },
        (moved.length ? "A step closer: " + AceKit.list(moved.map(ui.name)) + ". " : "Nobody moved forward. ") +
        ((f.last && f.last.slipped || []).length ? "Slipped back: " + AceKit.list(f.last.slipped.map(ui.name)) + "." : "")));
    }
    return h("section", { class: "da-card final" }, parts);
  }

  // ===================================================================================================
  // The top banner: says what YOU should be doing
  // ===================================================================================================
  function banner(s, ui) {
    if (s.over) return;
    const me = ui.seat, ghost = me != null && isGhost(s, me), pub = s.pub;
    const yours = me != null && (s.must || []).includes(me) && s.myAnswer == null && (s.waitingOn || []).includes(me);
    const sub = ghost ? "You're a ghost" : me == null ? "Watching" : "Alive";
    const T = {
      question: [yours ? (ghost ? "Answer and haunt" : "Answer now") : "Answers are in", sub],
      reveal: ["The answer", sub],
      static: [yours ? (ghost ? "Rig the Static Room" : "Survive the Static Room") : "The Static Room", pub.static ? pub.static.name : ""],
      aftermath: ["Out of the static", sub],
      final: [yours ? "Sign-Off: answer" : "Sign-Off", "First to the exit wins"],
      finalshow: ["Sign-Off", "First to the exit wins"],
    }[s.phase];
    if (T) ui.status(T[0], T[1], yours ? "mine" : "");
  }

  // ===================================================================================================
  // Start
  // ===================================================================================================
  AceKit.start({
    game: "deadair",
    seatTag: (i, s) => (s.started && s.scores ? (isGhost(s, i) ? "👻 " : "") + s.scores[i] + " pts" : ""),
    // "Your move" lights up only when this phase actually wants something from you.
    myTurn: s => !!(s.started && !s.over && s.mySeat != null && (s.waitingOn || []).includes(s.mySeat)),
    render(s, ui) {
      cues(s);
      const head = h("header", { class: "da-head" },
        h("span", { class: "da-onair" }, h("i"), "ON AIR"), h("b", {}, "Dead Air"), h("small", {}, "the late, late quiz"));
      if (!s.started) {
        return h("div", { class: "kit-board da-board" }, head, captionBox,
          h("p", { class: "muted" }, "Take a seat. The leader starts the show from the bar above. Three or more is best: the more of you there are, the more ghosts."),
          howtoButton());
      }
      banner(s, ui);
      let main = null;
      if (s.phase === "question") main = drawQuestion(s, ui);
      else if (s.phase === "reveal") main = drawReveal(s, ui);
      else if (s.phase === "static" || s.phase === "aftermath") main = drawStatic(s, ui);
      else if (s.phase === "final" || s.phase === "finalshow" || s.over) main = drawFinal(s, ui);
      return h("div", { class: "kit-board da-board" + (ui.seat != null && isGhost(s, ui.seat) ? " me-ghost" : "") },
        head, captionBox, main, roster(s, ui));
    },
  });
})();
