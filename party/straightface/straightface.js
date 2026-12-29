// Straight Face, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
//
// The server (server/games/straightface.py) picks the facts, runs the clocks, builds the vote list and scores;
// this page only draws what it sends. render() runs on every update and returns the whole view.
//
// Screens:  pick   -> this round's picker chooses one of three topics (everyone else watches them choose)
//           write  -> the fact with a blank, a box for your fake answer, and "Lie for me" for two ready-made ones
//           vote   -> every fake + the truth as big buttons, a heart on each for fakes you liked, the Bet switch.
//                     People watching the room get the same buttons as an audience guess (no points).
//           reveal -> each answer in turn with who wrote it and who fell for it, the truth last
//           over   -> awards, final scores and the last reveal
//
// The host voice (voice/voice.js) speaks at those moments once the lines are recorded in the Voice Booth.
(() => {
  "use strict";
  const V = window.StraightVoice;
  let betting = false;          // the Bet switch on the vote screen (only sent with a vote)
  let heard = "";               // the last moment the host spoke for, so each moment is said once
  let hurryTimer = null;        // "ten seconds left!" is said by a timer, since no update arrives at that point
  let shownReveal = "";         // the reveal already animated in, so later redraws don't replay the animation

  // ---- Small helpers ----------------------------------------------------------------------------------------
  // The fact with its ___ drawn as a gap (or filled in with an answer, highlighted).
  function fact(h, text, fill, cls) {
    const [a, b] = String(text || "").split("___");
    return h("p", { class: "sf-fact" }, a,
      h("span", { class: "sf-gap " + (fill ? "filled " + (cls || "") : "") }, fill || "\u00a0".repeat(10)), b || "");
  }

  const names = (ui, seats) => window.AceKit.list((seats || []).map(ui.name));

  // ---- The host voice: one line per moment ------------------------------------------------------------------
  function host(s, ui) {
    if (!V) return;
    const pub = ui.pub;
    const key = s.over ? "over" : `${s.round}:${s.phase}`;
    if (key !== heard && s.started) {
      heard = key;
      if (s.over) V.say(Array.isArray(s.winner) && s.winner.length > 1 ? "tie" : "game_over");
      else if (s.phase === "pick") V.say(s.round === 1 ? "start" : "pick");
      else if (s.phase === "write" && pub.picking && s.round === 1) V.say("write");   // "start" was said at the pick
      else if (s.phase === "write") {
        V.say(s.round === 1 ? "start" : pub.last ? (pub.double ? "last_double" : "last_same")
          : Math.random() < .5 ? "round" : "write");
      } else if (s.phase === "vote") V.say("vote");
      else if (s.phase === "reveal") V.say(revealMoment(s, ui));
      // "Ten seconds left" for the write and vote clocks.
      clearTimeout(hurryTimer);
      if ((s.phase === "write" || s.phase === "vote") && s.remaining > 12) {
        const at = key;
        hurryTimer = setTimeout(() => { if (heard === at && ui.myTurn) V.say("hurry_" + s.phase); }, (s.remaining - 10) * 1000);
      }
    }
    // Only this phone hears it: you typed the real answer.
    if (ui.me.knew && heard !== key + ":knew" && s.phase === "write") { heard = key + ":knew"; V.say("knew"); }
  }

  // Which line suits this reveal best (the most dramatic thing that happened).
  function revealMoment(s, ui) {
    const r = ui.pub.reveal;
    if (!r) return "reveal";
    const truth = r.rows.find(x => x.kind === "truth");
    const voters = r.rows.reduce((n, x) => n + x.picked.length, 0);
    const lostBet = r.bets.some(seat => !truth.picked.includes(seat));
    const wonBet = r.bets.some(seat => truth.picked.includes(seat));
    if (lostBet) return "bet_lost";
    if (voters && !truth.picked.length) return "nobody_found";
    if (voters > 1 && truth.picked.length === voters) return "all_found";
    if (r.rows.some(x => x.kind === "fib" && x.picked.length >= 3)) return "fooled_many";
    if (r.rows.some(x => x.kind === "house" && x.picked.length)) return "house_fooled";
    if (wonBet) return "bet_won";
    return "reveal";
  }

  // The host voice on/off button. Empty until a line is recorded; the voice checks for recordings a moment after
  // the page opens, so the "straightface-voice" event fills any empty bar then. (The spoken How to play is the
  // Listen button that shared/room.js adds to the How to play box.)
  function voiceBar(h) {
    const bar = h("div", { class: "sf-voice" });
    fillVoiceBar(bar);
    return bar;
  }

  function fillVoiceBar(bar) {
    const h = window.AceKit.h;
    bar.textContent = "";
    if (!V || !V.has) return;
    bar.append(h("button", { type: "button", class: "btn ghost",
      onclick: e => { V.set(!V.on); e.target.textContent = !V.on ? "Host voice: on" : "Host voice: off"; } },
      V.on ? "Host voice: on" : "Host voice: off"));
  }
  window.addEventListener("straightface-voice", () => document.querySelectorAll(".sf-voice").forEach(fillVoiceBar));

  // ---- Screens ----------------------------------------------------------------------------------------------
  function header(s, ui) {
    const { h, pub } = ui;
    return h("header", { class: "sf-head" },
      h("div", { class: "sf-meta" },
        h("span", { class: "ace-eyebrow" }, `Fact ${s.round} of ${pub.rounds}` + (pub.topic ? ` · ${pub.topic}` : "")),
        pub.worth > 1 ? h("span", { class: "ace-chip gold" }, "Double points") : null),
      ui.clock());
  }

  // The picker taps one of three topics; everyone else sees the same three, waiting on them.
  function pickScreen(s, ui) {
    const { h, pub } = ui;
    const mine = !ui.watching && pub.chooser === s.mySeat;
    return [
      h("section", { class: "sf-card" }, header(s, ui),
        h("p", { class: "sf-fact sf-pickhead" }, mine ? "Your pick! Choose the topic for this fact." : `${ui.name(pub.chooser)} is picking the topic...`),
        h("div", { class: "sf-topics" }, (pub.offer || []).map((topic, i) => h("button", {
          type: "button", class: "sf-topic", disabled: !mine, onclick: () => ui.send("topic", { pick: i }),
        }, topic)))),
    ];
  }

  // "Lie for me": two ready-made fakes, only on this phone. Tapping one locks it in as your fake.
  function ideasBox(s, ui) {
    const { h, me } = ui;
    if (!me.ideas) {
      return h("button", { type: "button", class: "btn ghost sf-ideas-btn", onclick: () => ui.send("ideas", {}) }, "Stuck? Lie for me");
    }
    return h("div", { class: "sf-ideas" },
      h("small", { class: "muted" }, "Ready-made fakes (only you can see these). Tap one to use it:"),
      me.ideas.map(text => h("button", { type: "button", class: "sf-idea" + (s.myAnswer === text ? " on" : ""),
        onclick: () => ui.send("fib", { value: text }) }, text)));
  }

  function writeScreen(s, ui) {
    const { h, pub } = ui;
    const sent = s.myAnswer != null;
    return [
      h("section", { class: "sf-card" }, header(s, ui), fact(h, pub.fact, sent ? s.myAnswer : null, "mine")),
      ui.watching ? h("p", { class: "muted" }, "Watching. Everyone's writing a fake answer.") :
        h("div", { class: "sf-write" },
          h("label", { class: "sf-label" }, sent ? "Your fake (you can change it until the clock runs out)" : "Write a fake answer that sounds true"),
          ui.field("fib-" + s.round, { move: "fib", placeholder: "Something believable...", max: 60,
            button: sent ? "Change it" : "Lock in my lie" }),
          ui.me.knew ? h("p", { class: "sf-knew" }, "You knew the real answer (+250). Now fool everyone with a fake one.") : null,
          ideasBox(s, ui)),
      ui.waiting(),
    ];
  }

  function voteScreen(s, ui) {
    const { h, pub, me } = ui;
    const mine = s.myAnswer;                                   // {pick, bet} once you've voted
    const canBet = !ui.watching && (me && me.bets || 0) > 0;
    const liked = (me && me.liked) || [];
    const hearts = pub.likes || [];
    const cards = (pub.choices || []).map((text, i) => {
      const own = !ui.watching && me.own === i;
      // Players vote; watchers make an audience guess with the same buttons (it scores nothing).
      const picked = ui.watching ? s.myGuess === i : mine && mine.pick === i;
      const note = own ? "Your fake" : !picked ? null : ui.watching ? "Your guess"
        : mine.bet ? "Your pick · Bet on it" : "Your pick";
      return h("div", { class: "sf-choice" + (picked ? " on" : "") + (own ? " own" : "") },
        h("button", {
          type: "button", class: "sf-pick", disabled: own,
          "data-spectate-ok": ui.watching ? "1" : null,       // the audience guess is open to watchers (room.css)
          onclick: () => ui.watching ? ui.send("guess", { pick: i }) : ui.send("vote", { pick: i, bet: canBet && betting }),
        }, h("b", {}, text), note ? h("small", {}, note) : null),
        // The heart: for fakes that made you laugh. Not on your own (and watchers can't heart).
        own || ui.watching ? null : h("button", {
          type: "button", class: "sf-heart" + (liked.includes(i) ? " on" : ""),
          "aria-label": liked.includes(i) ? "Take your heart back" : "Heart this one (it made me laugh)",
          title: "Made me laugh", onclick: () => ui.send("like", { pick: i }),
        }, "\u2665", hearts[i] ? h("span", {}, String(hearts[i])) : null));
    });
    const crowd = pub.crowd && pub.crowd.count;
    return [
      h("section", { class: "sf-card" }, header(s, ui), fact(h, pub.fact, null)),
      h("p", { class: "sf-label" }, ui.watching ? "Which one is true? Your guess counts for the audience." : mine ? "Locked in. You can change your pick until the clock runs out." : "Which one is the truth?"),
      h("div", { class: "sf-choices" }, cards),
      canBet ? h("label", { class: "sf-bet" + (betting ? " on" : "") },
        h("input", { type: "checkbox", checked: betting, onchange: e => {
          betting = e.target.checked;
          if (mine) ui.send("vote", { pick: mine.pick, bet: betting });     // flip the bet on the pick you made
        } }),
        h("span", {}, h("b", {}, "Bet on it"), " (once a game): right = double, wrong = -500")) : null,
      crowd ? h("p", { class: "sf-crowd muted" }, `${crowd} watching ${crowd === 1 ? "has" : "have"} guessed`) : null,
      ui.waiting(),
    ];
  }

  function revealScreen(s, ui) {
    const { h, pub } = ui;
    const r = pub.reveal;
    if (!r) return [];
    const truth = r.rows.find(x => x.kind === "truth");
    const key = s.round + (s.over ? ":end" : "");
    const fresh = key !== shownReveal;                         // animate the rows in only the first time
    shownReveal = key;
    return [
      h("section", { class: "sf-card" }, header(s, ui), fact(h, pub.fact, truth && truth.text, "truth")),
      h("ol", { class: "sf-reveal" + (fresh ? "" : " still") }, r.rows.map((row, i) =>
        h("li", { class: "sf-row " + row.kind, style: { animationDelay: (i * 0.9) + "s" } },
          h("div", { class: "sf-row-top" },
            h("b", {}, row.text),
            h("span", { class: "sf-tag" }, row.kind === "truth" ? "The truth" : row.kind === "house" ? "House fake" :
              "Fake by " + names(ui, row.by))),
          h("small", { class: "sf-picked" }, row.picked.length
            ? (row.kind === "truth" ? "Found by " : "Fooled ") + names(ui, row.picked)
              + (row.picked.some(p => r.bets.includes(p)) ? " (bet!)" : "")
            : row.kind === "truth" ? "Nobody found it" : "Nobody fell for it"),
          (row.likes || row.crowd) ? h("small", { class: "sf-extra" },
            row.likes ? h("span", { class: "sf-hearts" }, "\u2665 " + row.likes) : null,
            row.crowd ? h("span", {}, `${row.crowd} in the audience ${row.kind === "truth" ? "found it" : "fell for it"}`) : null) : null))),
      r.audience ? h("p", { class: "sf-crowd" }, `The audience: ${r.audience.found} of ${r.audience.total} found the truth.`) : null,
    ];
  }

  function endScreen(s, ui) {
    const { h, pub } = ui;
    return [
      h("section", { class: "sf-card sf-end" },
        h("span", { class: "ace-eyebrow" }, "Game over"),
        h("h2", {}, s.result || "That's the game!"),
        (pub.awards || []).length ? h("ul", { class: "sf-awards" }, pub.awards.map(a =>
          h("li", {}, h("b", {}, a.title), h("span", {}, names(ui, a.seats)),
            a.quote ? h("q", { class: "sf-quote" }, a.quote) : null, h("small", {}, a.text)))) : null),
      ...revealScreen(s, ui).slice(1),
    ];
  }

  AceKit.start({
    game: "straightface",
    render(s, ui) {
      const { h } = ui;
      host(s, ui);
      if (!s.started) {
        return h("div", { class: "kit-board sf-board" },
          h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above."), voiceBar(h));
      }
      if (s.phase !== "vote") betting = false;                 // the switch starts off on every vote
      const body = s.over ? endScreen(s, ui) : s.phase === "pick" ? pickScreen(s, ui) : s.phase === "write" ? writeScreen(s, ui)
        : s.phase === "vote" ? voteScreen(s, ui) : revealScreen(s, ui);
      const gains = (ui.pub.reveal && (s.phase === "reveal" || s.over)) ? ui.pub.reveal.gains : null;
      return h("div", { class: "kit-board sf-board" }, ...body,
        ui.scores({ extra: gains ? (i => (gains[i] ? (gains[i] > 0 ? "+" : "") + gains[i] : "")) : null }),
        voiceBar(h));
    },
  });
})();
