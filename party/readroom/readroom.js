// Read the Room, the page. Made with the Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/readroom.py) picks the questions, runs the clock, keeps everyone's answers secret until
// the reveal and does the scoring. This page only draws the state it's sent: render() runs on every update and
// returns the whole view (no patching).
//
// Three kinds of round (pub.card.kind):
//   "crowd"  A question with four answers: pick the one most of the room will pick.
//   "hot"    One player answers about themselves (pub.card.hot); everyone else guesses which of four they picked.
//   "split"  A this-or-that: pick a side, then guess how many of the room pick the first side.
(() => {
  "use strict";

  // What you've picked so far in a Split, before you send it. The side is only sent together with the count, so
  // it lives here until then. Keyed by round so a new Split starts fresh.
  const splitSide = {};

  const KIND_NAMES = { crowd: "The Crowd", hot: "The Hot Seat", split: "The Split" };

  // ---- The host's voice (voice/voice.js; silent for lines nobody has recorded yet) ---------------------------
  // render() runs on every update, so each spoken moment is keyed ("3-answer") and only said the first time.
  const said = new Set();
  const lastLeft = {};                // round -> seconds left on the clock at the last update in the answer phase
  function once(key, fn) { if (!said.has(key) && window.RRVoice) { said.add(key); fn(); } }

  function voice(s) {
    const card = s.pub && s.pub.card;
    if (!s.started || !card) return;
    const r = s.round;
    if (s.over) {
      once("end", () => { RRVoice.say("end"); RRVoice.say("recap", true); });
      return;
    }
    if (s.phase === "answer") {
      if (r === 1) once("welcome", () => RRVoice.say("welcome"));
      once(r + "-intro", () => {
        RRVoice.say("intro_" + card.kind, r === 1);                // after the welcome on round 1
        if (card.double) RRVoice.say("double", true);
      });
      lastLeft[r] = s.remaining;                                    // seconds left when we last heard
      if (s.remaining != null && s.remaining <= 5.5 && s.remaining > 1) once(r + "-clock", () => RRVoice.say("clock_low"));
      return;
    }
    const rv = s.pub.reveal;
    if (s.phase !== "reveal" || !rv) return;
    // Everyone answered with time to spare (the phase ended early): a quick "everyone's in" first.
    once(r + "-reveal", () => {
      if (lastLeft[r] > 3) RRVoice.say("all_in");
      RRVoice.say(revealLine(rv, card), lastLeft[r] > 3);
    });
  }

  // Which reaction fits this reveal (the groups in voice/lines.json).
  function revealLine(rv, card) {
    if (rv.kind === "crowd") {
      const picks = rv.picks.length;
      if (!rv.tops.length) return picks ? "reveal_crowd_none" : "reveal_crowd";
      if (rv.tops.length > 1) return "reveal_crowd_tie";
      if (picks >= 3 && rv.counts[rv.tops[0]] >= picks - 1) return "reveal_crowd_landslide";
      return "reveal_crowd";
    }
    if (rv.kind === "hot") {
      if (rv.truth == null) return "reveal_hot_silent";
      const right = rv.picks.filter(p => p.right).length;
      if (rv.picks.length && right === rv.picks.length) return "reveal_hot_all";
      if (!right) return "reveal_hot_nobody";
      return "reveal_hot";
    }
    if (!rv.first || !rv.second) return "reveal_split_unanimous";
    if (rv.first === rv.second) return "reveal_split_even";
    return "reveal_split";
  }

  AceKit.start({
    game: "readroom",
    render(s, ui) {
      const { h, pub } = ui;
      voice(s);
      // Before the game: a button that plays the spoken how-to-play (if it's been recorded; silent otherwise).
      if (!s.started) return h("div", { class: "rr-lobby" },
        h("p", { class: "muted" }, "Take a seat (3 or more players). The leader starts the game from the bar above."),
        h("button", { type: "button", class: "btn", onclick: () => RRVoice.sequence("howto") }, "Hear how to play"));
      const card = pub.card;
      if (!card) return h("p", { class: "muted" }, "Getting the first question...");

      const board = h("div", { class: "kit-board rr-board rr-" + card.kind });
      board.append(header(s, ui, card));

      if (s.over) board.append(endScreen(s, ui));
      else if (s.phase === "answer") board.append(answering(s, ui, card));
      else board.append(revealView(s, ui, card, pub.reveal || {}));

      board.append(ui.scores());
      return board;
    },
  });

  // ---- The question card at the top ----------------------------------------------------------------------------
  function header(s, ui, card) {
    const { h, pub } = ui;
    return h("header", { class: "rr-q" },
      h("div", { class: "rr-meta" },
        h("span", { class: "ace-eyebrow" }, s.over ? "Game over" : `Round ${s.round} of ${pub.rounds}`),
        s.over ? null : h("span", { class: "rr-kind" }, KIND_NAMES[card.kind]),
        !s.over && card.double ? h("span", { class: "ace-chip gold" }, "Double points") : null),
      card.kind === "hot" && !s.over
        ? h("div", { class: "rr-seat" }, window.AceFX ? AceFX.avatar(ui.name(card.hot), card.hot) : null,
          h("span", {}, card.hot === ui.seat ? "You're in the hot seat" : ui.name(card.hot) + " is in the hot seat"))
        : null,
      h("h2", {}, s.over ? "That's the game. Here's how the room sees everyone." : card.text),
      s.over ? null : ui.clock());
  }

  // ---- Answering -----------------------------------------------------------------------------------------------
  function answering(s, ui, card) {
    const { h } = ui;
    const wrap = h("div", { class: "rr-answer" });
    if (ui.watching) {
      wrap.append(h("p", { class: "muted" }, "Watching. Everyone's answers show at the reveal."));
      wrap.append(ui.waiting() || "");
      return wrap;
    }
    const mine = s.myAnswer;                       // your own answer (null until you send one); you can change it

    if (card.kind === "crowd") {
      wrap.append(h("p", { class: "rr-ask" }, "Pick the answer you think MOST of the room will pick. It doesn't have to be yours."));
      wrap.append(ui.choices(card.options.map((text, i) => ({ label: text, value: i, on: mine === i })), "pick", "option"));
    } else if (card.kind === "hot") {
      const isHot = card.hot === ui.seat;
      wrap.append(h("p", { class: "rr-ask" }, isHot
        ? "Answer honestly. You score 1 for every player who reads you right."
        : `What did ${ui.name(card.hot)} pick? 2 points if you read them right.`));
      wrap.append(ui.choices(card.options.map((text, i) => ({ label: text, value: i, on: mine === i })), "pick", "option"));
    } else {
      wrap.append(splitPicker(s, ui, card, mine));
    }

    if (mine != null) wrap.append(h("p", { class: "rr-sent" }, "Answer in. You can change it until the clock runs out."));
    wrap.append(ui.waiting() || "");
    return wrap;
  }

  // The Split in two steps: tap a side, then tap how many of the room you think pick the first side.
  // The count buttons only show once you've picked a side, and skip counts that can't be right (if you picked the
  // first side it's at least 1; if you picked the second side it can't be everyone).
  function splitPicker(s, ui, card, mine) {
    const { h } = ui;
    if (splitSide[s.round] == null && mine) splitSide[s.round] = mine.side;   // after a reload, show what you sent
    const side = splitSide[s.round];
    const n = card.players;
    const sides = h("div", { class: "rr-sides" }, card.options.map((text, i) =>
      h("button", { type: "button", class: "rr-side" + (side === i ? " on" : ""),
        onclick: () => { splitSide[s.round] = i; redrawHere(ui, s, card, mine); } },
      h("small", {}, i === 0 ? "First side" : "Second side"), h("b", {}, text))));

    const out = h("div", { class: "rr-splitpick" },
      h("p", { class: "rr-ask" }, "1. Pick your side."), sides);
    if (side != null) {
      out.append(h("p", { class: "rr-ask" }, `2. How many of the ${n} players pick "${card.options[0]}"? Spot on scores 3, one out scores 1.`));
      const counts = [];
      for (let c = 0; c <= n; c++) {
        if (side === 0 && c === 0) continue;
        if (side === 1 && c === n) continue;
        counts.push({ label: String(c), value: c, on: mine && mine.side === side && mine.count === c });
      }
      // ui.choices sends one key; a count needs the side too, so these buttons are built here
      out.append(h("div", { class: "kit-choices rr-counts" }, counts.map(it =>
        h("button", { type: "button", class: "kit-choice" + (it.on ? " on" : ""),
          onclick: () => ui.send("split", { side, count: it.value }) }, h("b", {}, it.label)))));
    }
    return out;
  }

  // Picking a side changes nothing on the server, so nothing comes back to redraw the page. Swap the picker in
  // place instead (the rest of the screen stays as it is).
  function redrawHere(ui, s, card, mine) {
    const old = document.querySelector(".rr-splitpick");
    if (old) old.replaceWith(splitPicker(s, ui, card, mine));
  }

  // ---- The reveal ----------------------------------------------------------------------------------------------
  function revealView(s, ui, card, r) {
    const { h } = ui;
    const gains = r.gains || [];
    const gainOf = i => gains[i] ? h("small", { class: "good" }, "+" + gains[i]) : null;
    const box = h("div", { class: "rr-reveal" });

    if (r.kind === "crowd") {
      if (!r.picks || !r.picks.length) { box.append(h("p", { class: "muted" }, "Nobody answered.")); return box; }
      const most = Math.max(...r.counts) || 1;
      box.append(r.tops.length
        ? h("p", { class: "rr-verdict" }, "Most of the room said ", h("b", {}, r.tops.map(i => card.options[i]).join(" / ")), ".")
        : h("p", { class: "rr-verdict" }, "One pick each. The room can't agree, so nobody scores."));
      // One bar per answer, most picked first, with who picked it (the ones on a top answer score).
      const order = card.options.map((_, i) => i).sort((a, b) => r.counts[b] - r.counts[a] || a - b);
      box.append(h("ol", { class: "rr-bars" }, order.map(i => {
        const by = r.picks.filter(p => p.option === i);
        return h("li", { class: r.tops.includes(i) ? "top" : "" },
          h("span", { class: "rr-name" }, card.options[i]),
          h("span", { class: "rr-bar" }, h("i", { style: { width: (100 * r.counts[i] / most) + "%" } })),
          h("b", {}, r.counts[i]),
          h("div", { class: "rr-who rr-by" }, by.length ? by.map(p => h("span", { class: r.tops.includes(i) ? "right" : "" },
            ui.name(p.seat), gainOf(p.seat))) : h("small", { class: "muted" }, "nobody")));
      })));
    } else if (r.kind === "hot") {
      if (r.truth == null) {
        box.append(h("p", { class: "muted" }, `${ui.name(r.hot)} didn't answer, so nobody scores this one.`));
        return box;
      }
      box.append(h("p", { class: "rr-verdict" }, ui.name(r.hot), " picked ", h("b", {}, card.options[r.truth]),
        gainOf(r.hot)));
      // Every option with who guessed it; the true one is lit.
      box.append(h("ol", { class: "rr-options" }, card.options.map((text, i) => {
        const by = r.picks.filter(p => p.option === i);
        return h("li", { class: i === r.truth ? "true" : "" },
          h("b", {}, text),
          h("div", { class: "rr-who" }, by.length ? by.map(p => h("span", { class: p.right ? "right" : "" },
            ui.name(p.seat), gainOf(p.seat))) : h("small", { class: "muted" }, "nobody")));
      })));
    } else {
      box.append(h("p", { class: "rr-verdict" }, "The room split ", h("b", {}, `${r.first} to ${r.second}`), "."));
      // The split as one bar, then each player's side and their guess.
      box.append(h("div", { class: "rr-splitbar" },
        h("i", { class: "a", style: { flexGrow: r.first || 0.0001 } }, `${card.options[0]} · ${r.first}`),
        h("i", { class: "b", style: { flexGrow: r.second || 0.0001 } }, `${card.options[1]} · ${r.second}`)));
      box.append(h("ol", { class: "rr-guesses" }, r.picks.map(p =>
        h("li", { class: p.seat === ui.seat ? "you" : "" },
          h("span", {}, ui.name(p.seat)),
          h("small", { class: "muted" }, card.options[p.side]),
          h("b", {}, "guessed " + p.count),
          gainOf(p.seat) || h("small", { class: "muted" }, "0")))));
    }
    return box;
  }

  // ---- End screen: what the room said, round by round ----------------------------------------------------------
  function endScreen(s, ui) {
    const { h, pub } = ui;
    const recap = pub.recap || [];
    return h("section", { class: "rr-end" },
      h("h3", {}, "How the room answered"),
      recap.length ? h("ol", { class: "rr-recap" }, recap.map(r =>
        h("li", { class: "rr-k-" + r.kind },
          h("small", { class: "rr-kind" }, KIND_NAMES[r.kind]),
          h("span", {}, r.text),
          h("b", {}, r.said),
          r.kind === "hot" ? h("small", { class: "muted" }, `${r.right} of ${r.of} read ${ui.name(r.seat)} right`) : null)))
        : h("p", { class: "muted" }, "No answers this game."));
  }
})();
