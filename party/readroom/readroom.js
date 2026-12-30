// Read the Room, the page. Made with the Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/readroom.py) picks the questions, runs the clock, keeps everyone's answers secret until
// the reveal and does the scoring. This page only draws the state it's sent: render() runs on every update and
// returns the whole view (no patching).
//
// Three kinds of round (pub.card.kind):
//   "crowd"  A question with four answers: pick the one most of the room will pick.
//   "hot"    One player answers about themselves (pub.card.hot); everyone else guesses which of four they picked.
//   "split"  A this-or-that: pick a side, then guess how many of the room pick the first side.
//
// Also drawn here: the Stray (pub.stray = the seat holding it, pub.stray_on = the leader left it on), which goes to
// the one player alone on an answer in a Crowd round and stops them winning; and the end screen's awards
// (pub.awards, worked out by the server from the whole game's answers).
(() => {
  "use strict";

  // What you've picked so far in a Split, before you send it. The side is only sent together with the count, so
  // it lives here until then. Keyed by round so a new Split starts fresh.
  const splitSide = {};

  const KIND_NAMES = { crowd: "The Crowd", hot: "The Hot Seat", split: "The Split" };

  // ---- The host's voice (voice/voice.js on shared/voicelines.js; silent for lines nobody has recorded yet) ---------------------------
  // render() runs on every update, so each spoken moment is keyed ("3-answer") and only said the first time.
  const said = new Set();
  const lastLeft = {};                // round -> seconds left on the clock at the last update in the answer phase
  function once(key, fn) { if (!said.has(key) && window.RRVoice) { said.add(key); fn(); } }

  function voice(s) {
    const card = s.pub && s.pub.card;
    if (!s.started || !card) return;
    const r = s.round;
    if (s.over) {
      once("end", () => {
        // The top score held the Stray and lost the game to it: that's the moment to call out first.
        if (/Stray/.test(s.result || "")) RRVoice.say("stray_end"); else RRVoice.say("end");
        RRVoice.say((s.pub.awards || []).length ? "awards" : "recap", true);
      });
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
      if (rv.stray != null) RRVoice.say("stray", true);           // someone strayed: a little jab after the reveal
    });
  }

  // The set's phase card (shared/scene.js), once per round: the round's kind in big letters and what to do in
  // small ones. The set's automatic cards are off (data-cards="none"): "Everyone answers" every round says nothing.
  const carded = new Set();
  function roundCard(s, ui) {
    const card = s.pub && s.pub.card;
    if (!window.AceScene || !s.started || s.over || s.phase !== "answer" || !card || carded.has(s.round)) return;
    carded.add(s.round);
    const sub = card.kind === "hot" ? (card.hot === ui.seat ? "You're in the hot seat" : ui.name(card.hot) + " is in the hot seat")
      : card.kind === "crowd" ? "Pick what most of the room picks" : "Pick a side, guess the split";
    AceScene.card(KIND_NAMES[card.kind], (card.double ? "Double points · " : "") + sub);
    AceScene.sting();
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
      roundCard(s, ui);
      // (The spoken How to play, once recorded, gets a Listen button in the How to play box from room.js.)
      if (!s.started) return h("p", { class: "muted" }, "Take a seat (3 or more players). The leader starts the game from the bar above.");
      const card = pub.card;
      if (!card) return h("p", { class: "muted" }, "Getting the first question...");

      const board = h("div", { class: "kit-board rr-board rr-" + card.kind });
      board.append(header(s, ui, card));

      if (s.over) board.append(endScreen(s, ui));
      else if (s.phase === "answer") board.append(answering(s, ui, card));
      else board.append(revealView(s, ui, card, pub.reveal || {}));

      // Under each name on the scoreboard: who's holding the Stray (and that it stops them winning).
      board.append(ui.scores({ extra: i => (pub.stray_on && pub.stray === i ? "holding the Stray" : "") }));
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
        !s.over && card.double ? h("span", { class: "ace-chip gold" }, "Double points") : null,
        strayChip(s, ui)),
      card.kind === "hot" && !s.over
        ? h("div", { class: "rr-seat" }, window.AceFX ? AceFX.avatar(ui.name(card.hot), card.hot) : null,
          h("span", {}, card.hot === ui.seat ? "You're in the hot seat" : ui.name(card.hot) + " is in the hot seat"))
        : null,
      h("h2", {}, s.over ? "That's the game. Here's how the room sees everyone." : card.text),
      s.over ? null : ui.clock());
  }

  // The Stray, as a chip on the question card: who holds it right now ("You" if it's you). Nothing when it's off
  // or nobody has strayed yet.
  function strayChip(s, ui) {
    const { h, pub } = ui;
    if (!pub.stray_on || pub.stray == null) return null;
    const you = pub.stray === ui.seat;
    return h("span", { class: "rr-stray-chip" + (you ? " you" : ""), title: "Alone on a Crowd answer. Can't win while holding it." },
      strayIcon(h), you ? "You hold the Stray" : ui.name(pub.stray) + " holds the Stray");
  }

  // A little lost sheep, drawn in SVG (the Stray's mark everywhere it shows).
  function strayIcon(h) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 32 24");
    svg.setAttribute("class", "rr-sheep");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = `<g fill="currentColor"><circle cx="11" cy="11" r="6"/><circle cx="17" cy="9" r="6"/><circle cx="21" cy="13" r="5"/>
      <circle cx="14" cy="15" r="5"/></g><ellipse cx="26" cy="10" rx="4" ry="3.2" fill="#2a2420"/>
      <path d="M11 18v5M19 18v5" stroke="#2a2420" stroke-width="2.4" stroke-linecap="round"/>`;
    return svg;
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

    const done = card.kind === "split" ? mine && mine.count != null : mine != null;
    if (done) wrap.append(h("p", { class: "rr-sent" }, "Answer in. You can change it until the clock runs out."));
    wrap.append(ui.waiting() || "");
    return wrap;
  }

  // The Split in two steps: tap a side, then tap how many of the room you think pick the first side.
  // The side is sent the moment you tap it, so it counts in the split even if the clock runs out before you guess
  // the count (you just don't score for the count). The count buttons skip counts that can't be right: if you
  // picked the first side it's at least 1; if you picked the second side it can't be everyone.
  function splitPicker(s, ui, card, mine) {
    const { h } = ui;
    // Your side: the last one you tapped (shown at once), else what the server has for you (after a reload).
    const side = splitSide[s.round] != null ? splitSide[s.round] : mine ? mine.side : null;
    const n = card.players;
    const sides = h("div", { class: "rr-sides" }, card.options.map((text, i) =>
      h("button", { type: "button", class: "rr-side" + (side === i ? " on" : ""),
        onclick: () => {
          splitSide[s.round] = i;
          ui.send("split", { side: i });
          redrawHere(ui, s, card, mine);          // light it now; the server's update follows a moment later
        } },
      h("small", {}, i === 0 ? "First side" : "Second side"), h("b", {}, text))));

    const out = h("div", { class: "rr-splitpick" },
      h("p", { class: "rr-ask" }, "1. Pick your side."), sides);
    if (side != null) {
      const counted = mine && mine.side === side && mine.count != null ? mine.count : null;
      out.append(h("p", { class: "rr-ask" }, `2. How many of the ${n} players pick "${card.options[0]}"? Spot on scores 3, one out scores 1.`));
      const counts = [];
      for (let c = 0; c <= n; c++) {
        if (side === 0 && c === 0) continue;
        if (side === 1 && c === n) continue;
        counts.push({ label: String(c), value: c, on: counted === c });
      }
      // ui.choices sends one key; a count goes with the side, so these buttons are built here
      out.append(h("div", { class: "kit-choices rr-counts" }, counts.map(it =>
        h("button", { type: "button", class: "kit-choice" + (it.on ? " on" : ""),
          onclick: () => ui.send("split", { side, count: it.value }) }, h("b", {}, it.label)))));
      if (counted == null) out.append(h("p", { class: "rr-sent muted" }, "Your side is in. Now guess the count."));
    }
    return out;
  }

  // Tapping a side redraws the picker straight away, before the server's update arrives, so the tap feels
  // instant. Only the picker is swapped; the rest of the screen stays as it is.
  function redrawHere(ui, s, card, mine) {
    const old = document.querySelector(".rr-splitpick");
    if (old) old.replaceWith(splitPicker(s, ui, card, mine));
  }

  // ---- The reveal ----------------------------------------------------------------------------------------------
  // The reveal plays out in a beat: rows land one after another (CSS reads each row's --i), least picked first so
  // the room's answer lands last. Your own row is outlined, and a line under the verdict says how YOU did.
  function revealView(s, ui, card, r) {
    const { h } = ui;
    const gains = r.gains || [];
    const gainOf = i => gains[i] ? h("small", { class: "good" }, "+" + gains[i]) : null;
    const box = h("div", { class: "rr-reveal" + firstTime("r" + s.round) });
    const me = ui.seat;

    if (r.kind === "crowd") {
      if (!r.picks || !r.picks.length) { box.append(h("p", { class: "muted" }, "Nobody answered.")); return box; }
      const most = Math.max(...r.counts) || 1;
      box.append(r.tops.length
        ? h("p", { class: "rr-verdict" }, "Most of the room said ", h("b", {}, r.tops.map(i => card.options[i]).join(" / ")), ".")
        : h("p", { class: "rr-verdict" }, "One pick each. The room can't agree, so nobody scores."));
      // One bar per answer, most picked at the top, with who picked it (the ones on a top answer score).
      const order = card.options.map((_, i) => i).sort((a, b) => r.counts[b] - r.counts[a] || a - b);
      const mine = r.picks.find(p => p.seat === me);
      box.append(h("ol", { class: "rr-bars" }, order.map((i, row) => {
        const by = r.picks.filter(p => p.option === i);
        return h("li", { class: (r.tops.includes(i) ? "top" : "") + (mine && mine.option === i ? " mine" : ""),
            style: "--i:" + (order.length - 1 - row) },
          h("span", { class: "rr-name" }, card.options[i]),
          h("span", { class: "rr-bar" }, h("i", { style: { width: (100 * r.counts[i] / most) + "%" } })),
          h("b", {}, r.counts[i]),
          h("div", { class: "rr-who rr-by" }, by.length ? by.map(p => h("span", { class: (r.tops.includes(i) ? "right" : "") + (p.seat === r.stray ? " stray" : "") },
            p.seat === r.stray ? strayIcon(h) : null, ui.name(p.seat), gainOf(p.seat))) : h("small", { class: "muted" }, "nobody")));
      })));
      if (r.stray != null) {
        box.append(h("p", { class: "rr-stray-note" }, strayIcon(h),
          h("span", {}, r.stray === me ? "You were the only one on your answer. You take the Stray, and you can't win while you hold it."
            : `${ui.name(r.stray)} was the only one on their answer and takes the Stray.`)));
      }
      box.append(myLine(ui, mine ? (gains[me] ? `You went with the room. +${gains[me]}` : "You didn't match the room this time.") : null));
    } else if (r.kind === "hot") {
      if (r.truth == null) {
        box.append(h("p", { class: "muted" }, `${ui.name(r.hot)} didn't answer, so nobody scores this one.`));
        return box;
      }
      box.append(h("p", { class: "rr-verdict" }, ui.name(r.hot), " picked ", h("b", {}, card.options[r.truth]),
        gainOf(r.hot)));
      // Every option with who guessed it; the true one is lit (after a beat, so the room has a second to look).
      const mine = r.picks.find(p => p.seat === me);
      box.append(h("ol", { class: "rr-options" }, card.options.map((text, i) => {
        const by = r.picks.filter(p => p.option === i);
        return h("li", { class: (i === r.truth ? "true" : "") + (mine && mine.option === i ? " mine" : ""), style: "--i:" + (i) },
          h("b", {}, text),
          h("div", { class: "rr-who" }, by.length ? by.map(p => h("span", { class: p.right ? "right" : "" },
            ui.name(p.seat), gainOf(p.seat))) : h("small", { class: "muted" }, "nobody")));
      })));
      const right = r.picks.filter(p => p.right).length;
      box.append(myLine(ui, me === r.hot
        ? (right ? `${right} of ${r.picks.length} read you right. +${gains[me]}` : "Nobody read you. A mystery!")
        : mine ? (mine.right ? `You read ${ui.name(r.hot)} right. +${gains[me]}` : `${ui.name(r.hot)} fooled you.`) : null));
    } else {
      box.append(h("p", { class: "rr-verdict" }, "The room split ", h("b", {}, `${r.first} to ${r.second}`), "."));
      // The split as one bar, then each player's side and their guess (closest guess first).
      box.append(h("div", { class: "rr-splitbar" },
        h("i", { class: "a", style: { flexGrow: r.first || 0.0001 } }, `${card.options[0]} · ${r.first}`),
        h("i", { class: "b", style: { flexGrow: r.second || 0.0001 } }, `${card.options[1]} · ${r.second}`)));
      const off = p => p.count == null ? 99 : Math.abs(p.count - r.first);
      const rows = r.picks.slice().sort((a, b) => off(a) - off(b) || a.seat - b.seat);
      box.append(h("ol", { class: "rr-guesses" }, rows.map((p, row) =>
        h("li", { class: p.seat === me ? "you" : "", style: "--i:" + (rows.length - 1 - row) },
          h("span", {}, ui.name(p.seat)),
          h("small", { class: "muted" }, card.options[p.side]),
          h("b", {}, p.count == null ? "no guess" : "guessed " + p.count),
          gainOf(p.seat) || h("small", { class: "muted" }, "0")))));
      const mine = r.picks.find(p => p.seat === me);
      box.append(myLine(ui, mine ? (mine.count == null ? "You picked a side but ran out of time for the count."
        : off(mine) === 0 ? `Spot on! +${gains[me]}` : off(mine) === 1 ? `One out. +${gains[me]}` : `You were ${off(mine)} out.`) : null));
    }
    return box;
  }

  // The page is redrawn on every update (someone joins, a chat line...). The reveal's "rows land one by one" motion
  // should only play the first time a reveal is drawn, so this hands out the "rr-anim" class once per key.
  const animated = new Set();
  function firstTime(key) {
    if (animated.has(key)) return "";
    animated.add(key);
    return " rr-anim";
  }

  // One line just for you under a reveal ("You read Ana right. +2"). Watchers and anyone who didn't answer get none.
  function myLine(ui, text) {
    return text ? ui.h("p", { class: "rr-mine" }, text) : "";
  }

  // ---- End screen: awards, then what the room said, round by round ---------------------------------------------
  // Awards come from the server (pub.awards): each names its player(s) and the numbers behind it.
  // Small line icons drawn in SVG (same stroke weight as the rest of the game's marks), one per award.
  const AWARD_ICONS = {
    mind: '<circle cx="12" cy="12" r="3.2"/><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/>',
    open: '<path d="M12 6.5C9.5 5 6 4.6 3 5.2v13c3-.6 6.5-.2 9 1.3 2.5-1.5 6-1.9 9-1.3v-13c-3-.6-6.5-.2-9 1.3zM12 6.5v13"/>',
    mystery: '<path d="M8.6 8.4a3.6 3.6 0 1 1 5.2 3.2c-1.1.6-1.8 1.4-1.8 2.7v.6"/><circle cx="12" cy="18.4" r=".6"/>',
    herd: '<circle cx="9" cy="11" r="3.5"/><circle cx="14" cy="9.5" r="3.5"/><circle cx="15.5" cy="13.5" r="3"/><path d="M9 16v4M15 16v4"/>',
    poll: '<path d="M4 20h16M7 20v-6M12 20V6M17 20v-9"/>',
    wolf: '<path d="M15.5 3.5a8.5 8.5 0 1 0 5 12.5 7 7 0 0 1-5-12.5z"/>',
    duo: '<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>',
  };
  function awardIcon(id) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = AWARD_ICONS[id] || AWARD_ICONS.duo;
    return svg;
  }

  function endScreen(s, ui) {
    const { h, pub } = ui;
    const recap = pub.recap || [];
    const awards = pub.awards || [];
    const names = seats => seats.map(i => ui.name(i)).join(seats.length === 2 ? " & " : ", ");
    return h("section", { class: "rr-end" + firstTime("end") },
      awards.length ? h("h3", {}, "The room's awards") : null,
      awards.length ? h("ol", { class: "rr-awards" }, awards.map((a, i) =>
        h("li", { class: "rr-award rr-a-" + a.id + (a.seats.includes(ui.seat) ? " you" : ""), style: "--i:" + (i) },
          h("span", { class: "rr-award-icon" }, awardIcon(a.id)),
          h("small", {}, a.title),
          h("b", {}, names(a.seats)),
          h("span", { class: "muted" }, a.why)))) : null,
      h("h3", {}, "How the room answered"),
      recap.length ? h("ol", { class: "rr-recap" }, recap.map(r =>
        h("li", { class: "rr-k-" + r.kind },
          h("small", { class: "rr-kind" }, KIND_NAMES[r.kind]),
          h("span", {}, r.text),
          h("b", {}, r.said),
          r.kind === "hot" ? h("small", { class: "muted" }, `${r.right} of ${r.of} read ${ui.name(r.seat)} right`) : null,
          r.stray != null ? h("small", { class: "rr-recap-stray" }, strayIcon(h), `${ui.name(r.stray)} strayed`) : null)))
        : h("p", { class: "muted" }, "No answers this game."));
  }
})();
