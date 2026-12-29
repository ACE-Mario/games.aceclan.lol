// Blend In, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/blendin.py) picks the imposter, hands out the questions, counts the votes and scores.
// This page only draws what it's sent. render() runs on every update and returns the whole view.
//
// What the server sends (besides the kit's usual s.phase / s.round / s.scores ...):
//   s.me     your own card: { question } (or, in "The imposter knows" mode, { imposter: true, topic } for the
//            imposter and { question, imposter: false } for the crew). Nobody else's card is ever sent.
//   s.pub    topic, rounds, mode, answers (after the answer phase: [{seat, text}]), question (the crew's, shown
//            from the vote on), talk ([{seat, text}] comments during the vote), result (the round's reveal),
//            history (every round so far, for the end screen), kind ("text" | "point": answer by picking a player),
//            twists (true: the vote has a "Nobody" button), guess (a caught told imposter's last chance:
//            {choices, seats, picks}), stats (per-seat totals for the end-screen awards).
//   s.watchQuestion  told mode only, for watchers: the crew's question while it's hidden from the shared screen.
// A point answer arrives as "@<seat>"; say() turns it into that player's name.
(() => {
  "use strict";

  AceKit.start({
    game: "blendin",
    render(s, ui) {
      const { h, pub } = ui;
      BlendHost.update(s);                                   // the host's voice lines (host.js)
      if (!s.started) {
        return h("div", { class: "bi-stack" },
          h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above."),
          h("div", { class: "bi-tools" },
            h("button", { type: "button", class: "btn", onclick: () => BlendHost.howTo() }, "Hear how to play"),
            h("button", { type: "button", class: "btn", onclick: () => BlendHost.stop() }, "Stop"),
            BlendHost.toggle(h)));
      }

      const head = h("div", { class: "bi-head" },
        h("span", { class: "ace-eyebrow" }, `Round ${s.round} of ${pub.rounds}`),
        h("span", { class: "bi-topic" }, "Topic: ", h("b", {}, pub.topic || "")),
        ui.clock(),
        BlendHost.toggle(h));

      if (s.over) return h("div", { class: "kit-board bi-board" }, ending(s, ui), ui.scores());
      if (s.phase === "answer") return h("div", { class: "kit-board bi-board" }, head, answerPhase(s, ui), ui.waiting(), ui.scores());
      if (s.phase === "vote") return h("div", { class: "kit-board bi-board" }, head, votePhase(s, ui), ui.scores());
      if (s.phase === "guess") return h("div", { class: "kit-board bi-board" }, head, guessPhase(s, ui), ui.scores());
      return h("div", { class: "kit-board bi-board" }, head, resultPhase(s, ui), ui.scores());
    },
  });

  // ---- 1. Answer: your secret card + a short answer box ----------------------------------------------------------
  function answerPhase(s, ui) {
    const { h, me } = ui;
    if (ui.watching) {
      return h("p", { class: "muted bi-note" }, "Watching. Everyone has a secret question; one of them got a different one. Answers show in a moment.");
    }
    const sent = s.myAnswer != null;
    if (ui.pub.kind === "point") return pointAnswer(s, ui);
    return h("div", { class: "bi-stack" },
      card(ui, me),
      ui.field("answer-" + s.round, { move: "answer", dataKey: "text", max: 40, placeholder: "Your answer (keep it short)",
        button: sent ? "Change" : "Lock it in" }),
      sent ? h("p", { class: "bi-sent" }, `Your answer: "${say(ui, s.myAnswer)}". You can change it until the clock runs out.`) :
        h("p", { class: "muted bi-note" }, me.imposter ? "Blend in: answer something that would fit any question on this topic." :
          "Answer honestly, but not so obviously that the imposter can copy you."));
  }

  // A point question ("Who here would...?"): tap a player instead of typing. You can pick yourself.
  function pointAnswer(s, ui) {
    const { h, me } = ui;
    const picked = typeof s.myAnswer === "string" && s.myAnswer.startsWith("@") ? +s.myAnswer.slice(1) : null;
    return h("div", { class: "bi-stack" },
      card(ui, me),
      h("div", { class: "bi-point" }, (s.seats || []).map((_, i) => (s.out || []).includes(i) ? null :
        h("button", { type: "button", class: "bi-pick" + (picked === i ? " on" : ""), onclick: () => ui.send("answer", { seat: i }) },
          window.AceFX ? AceFX.avatar(ui.name(i), i, "sm") : null,
          h("span", {}, ui.name(i) + (i === ui.seat ? " (you)" : ""))))),
      h("p", { class: picked != null ? "bi-sent" : "muted bi-note" }, picked != null ?
        `You picked ${ui.name(picked)}. Tap someone else to change it.` :
        me.imposter ? "Point at someone who'd fit any question about this group." : "Point at a player. Your question decides who."));
  }

  // An answer as people should read it: a point answer ("@3") becomes "points at <name>".
  function say(ui, text) {
    if (typeof text === "string" && /^@\d+$/.test(text)) return "→ " + ui.name(+text.slice(1));
    return text;
  }

  // Your secret card. The imposter (when they're told) gets a red card with only the topic.
  function card(ui, me) {
    const { h } = ui;
    if (me.imposter) {
      return h("div", { class: "bi-card imposter" },
        h("small", {}, "You're the imposter"),
        h("h2", {}, "Everyone else has a question about ", h("b", {}, me.topic), "."),
        h("p", {}, "You don't know it. Answer something that blends in."));
    }
    return h("div", { class: "bi-card" },
      h("small", {}, "Your secret question"),
      h("h2", {}, me.question || "..."),
      me.imposter === false ? h("p", { class: "bi-crew" }, "You're crew. One player got a different question.") : null);
  }

  // ---- 2. Vote: every answer with its name, the question, comments, one vote each -------------------------------
  // Secret mode: the crew's question is on the shared screen. Told mode: it stays on the crew's own cards (and a
  // watcher's screen), so the imposter has to keep bluffing without it.
  function votePhase(s, ui) {
    const { h, pub, me } = ui;
    const voted = s.myAnswer;                                    // the seat I voted for (votes are the phase's answers)
    const list = pub.answers || [];
    const grid = h("div", { class: "bi-answers" }, list.map(a => {
      const mine = a.seat === ui.seat;
      const can = !ui.watching && !mine;
      return h("button", { type: "button", class: "bi-answer" + (voted === a.seat ? " on" : "") + (mine ? " you" : ""),
        disabled: !can, onclick: () => ui.send("vote", { seat: a.seat }) },
      window.AceFX ? AceFX.avatar(ui.name(a.seat), a.seat, "sm") : null,
      h("span", { class: "who" }, ui.name(a.seat) + (mine ? " (you)" : "")),
      h("b", { class: a.text ? "" : "muted" }, a.text ? say(ui, a.text) : "(no answer)"),
      s.answered.includes(a.seat) ? h("small", { class: "bi-voted" }, "voted") : null);
    }));
    // While twists are on there's always a "Nobody" button, so its being there gives nothing away.
    const nobody = pub.twists ? h("button", { type: "button", class: "bi-answer bi-nobody" + (voted === -1 ? " on" : ""),
      disabled: ui.watching, onclick: () => ui.send("vote", { seat: -1 }) },
    h("span", { class: "who" }, "Twist?"), h("b", {}, "Nobody. We all fit.")) : null;

    // In "secret" mode, this is the moment the imposter can work out their card was different.
    const mineDiffers = me && me.question && pub.question && me.question !== pub.question;
    return h("div", { class: "bi-stack" },
      questionBox(s, ui),
      mineDiffers ? h("p", { class: "bi-alert" }, `Your question was "${me.question}". That's you: talk your way out of it!`) : null,
      h("p", { class: "muted bi-note" }, ui.watching ? "Players are voting for who doesn't fit." :
        voted === -1 ? "You voted Nobody. Tap a player to change it." :
          voted != null ? `You voted for ${ui.name(voted)}. Tap someone else to change it.` : "Tap who you think got the other question."),
      grid, nobody,
      talkBox(s, ui));
  }

  // The question panel on the vote screen. Told mode hides it from the imposter, so each screen shows what it may.
  function questionBox(s, ui) {
    const { h, pub, me } = ui;
    if (pub.question) return h("div", { class: "bi-real" }, h("small", {}, "The crew's question was"), h("h2", {}, pub.question));
    if (ui.watching && s.watchQuestion) {
      return h("div", { class: "bi-real" }, h("small", {}, "The crew's question (hidden from the imposter)"), h("h2", {}, s.watchQuestion));
    }
    if (me && me.imposter) {
      return h("div", { class: "bi-real bluff" }, h("small", {}, "You still don't know the question"),
        h("h2", {}, "Keep bluffing about ", h("b", {}, me.topic), "."),
        h("p", {}, "Listen to the crew for clues. If you're caught you get one guess at the question."));
    }
    if (me && me.question) {
      return h("div", { class: "bi-real" }, h("small", {}, "Your question (the imposter can't see it)"), h("h2", {}, me.question),
        h("p", { class: "muted" }, "Careful what you say out loud: a caught imposter gets one guess at it."));
    }
    return null;
  }

  // Comments, for players who aren't on voice. Shown oldest first; four each per round (the server counts).
  function talkBox(s, ui) {
    const { h, pub } = ui;
    const talk = pub.talk || [];
    return h("div", { class: "bi-talk" },
      talk.length ? h("ul", {}, talk.map(t => h("li", {}, h("b", {}, ui.name(t.seat) + ": "), t.text))) :
        h("p", { class: "muted" }, "No comments yet. Defend your answer, or point a finger."),
      ui.watching ? null : ui.field("talk-" + s.round, { move: "talk", dataKey: "text", max: 90, clear: true,
        placeholder: "Say something...", button: "Post" }));
  }

  // ---- 3. Last chance (told mode): a caught imposter picks the crew's question out of four ------------------------
  function guessPhase(s, ui) {
    const { h, pub } = ui;
    const g = pub.guess || { choices: [], seats: [], picks: {} };
    const mine = s.turn === ui.seat;
    return h("div", { class: "bi-stack" },
      h("div", { class: "bi-verdict caught" },
        h("small", {}, "Caught! Last chance"),
        h("h2", {}, mine ? "Which one was the crew's question?" : `${ui.name(s.turn)} is guessing the question`),
        h("p", { class: "muted" }, mine ? "Get it right and you steal +3 back." : "Right steals +3 back. No hints out loud!")),
      h("div", { class: "bi-guess" }, g.choices.map((q, i) => h("button", { type: "button", class: "bi-choice",
        disabled: !mine, onclick: () => ui.send("guess", { pick: i }) }, q))));
  }

  // ---- 4. Result: who it was, their question, the votes (counted up one by one) and the points --------------------
  function resultPhase(s, ui) {
    const { h, pub } = ui;
    const r = pub.result;
    if (!r) return null;
    const imps = r.imposters || (r.imposter != null ? [r.imposter] : []);
    const byTarget = {};
    for (const v of r.votes) (byTarget[v.target] = byTarget[v.target] || []).push(v.voter);
    // Rows go up one after another (CSS animation-delay), so the room watches the votes land.
    const rows = (pub.answers || []).map((a, n) => {
      const imp = imps.includes(a.seat);
      const voters = byTarget[a.seat] || [];
      return h("li", { class: imp ? "imp" : "", style: { animationDelay: (n * 0.35) + "s" } },
        h("span", { class: "who" }, ui.name(a.seat), imp ? h("em", {}, " imposter") : null),
        h("span", { class: "said" }, a.text ? say(ui, a.text) : "(no answer)"),
        h("small", { class: "muted bi-voters" }, voters.length ? "voted by " + voters.map(v => ui.name(v)).join(", ") : ""),
        h("b", { class: r.gains[a.seat] ? "good" : "muted" }, r.gains[a.seat] ? "+" + r.gains[a.seat] : "0"));
    });
    const nobodyVotes = byTarget[-1] || [];
    if (pub.twists && nobodyVotes.length) {
      rows.push(h("li", { class: "bi-nobody-row" + (imps.length ? "" : " imp"), style: { animationDelay: (rows.length * 0.35) + "s" } },
        h("span", { class: "who" }, "Nobody"), h("span", { class: "said muted" }, "\"We all fit\""),
        h("small", { class: "muted bi-voters" }, "voted by " + nobodyVotes.map(v => ui.name(v)).join(", ")), h("b", {}, "")));
    }
    return h("div", { class: "bi-stack" }, verdict(ui, r, imps), h("ol", { class: "bi-results" }, rows));
  }

  // The big card at the top of the result: caught / slipped away / a twist.
  function verdict(ui, r, imps) {
    const { h } = ui;
    if (!imps.length) {
      return h("div", { class: "bi-verdict twist" },
        h("small", {}, "Twist!"), h("h2", {}, "There was no imposter this round"),
        h("p", {}, "Everyone had: ", h("b", {}, r.crew)), h("p", { class: "muted" }, "Everyone who voted Nobody scores +2."));
    }
    const caught = r.caught || [];
    const all = caught.length === imps.length;
    const names = imps.map(i => ui.name(i)).join(" and ");
    const stole = (r.stole || []).map(i => ui.name(i));
    return h("div", { class: "bi-verdict " + (all ? "caught" : "escaped") + (imps.length > 1 ? " twist" : "") },
      h("small", {}, imps.length > 1 ? "Twist! Two imposters" : all ? "Caught!" : "Slipped away!"),
      h("h2", {}, names + (imps.length > 1 ? " were the imposters" : " was the imposter")),
      imps.length > 1 ? h("p", {}, imps.map(i => ui.name(i) + (caught.includes(i) ? " caught" : " slipped away")).join(", ")) : null,
      h("p", {}, "Their question: ", h("b", {}, r.decoy)),
      h("p", { class: "muted" }, "Everyone else's: " + r.crew),
      stole.length ? h("p", { class: "bi-stole" }, stole.join(" and ") + " guessed the question and stole +3 back!") : null);
  }

  // ---- End screen: awards, then every round in one list -------------------------------------------------------------
  function ending(s, ui) {
    const { h, pub } = ui;
    return h("div", { class: "bi-stack" },
      h("h2", { class: "bi-end" }, s.result || "Game over"),
      awards(s, ui),
      h("ol", { class: "bi-history" }, (pub.history || []).map(r => {
        const imps = r.imposters || (r.imposter != null ? [r.imposter] : []);
        const caught = Array.isArray(r.caught) ? r.caught : (r.caught ? imps : []);
        const what = !imps.length ? "No imposter (twist)" :
          imps.map(i => ui.name(i) + (caught.includes(i) ? " was caught" : " slipped away")).join(", ");
        return h("li", {},
          h("span", { class: "ace-eyebrow" }, "Round " + r.round),
          h("span", {}, h("b", {}, what), (r.stole || []).length ? " (then guessed it)" : ""),
          h("small", { class: "muted" }, imps.length ? `"${r.decoy}" vs "${r.crew}"` : `"${r.crew}"`));
      })));
  }

  // A few awards from the game's running totals. Each goes to the top seat for that number (ties share it), and
  // an award nobody earned (all zeros) is left out.
  function awards(s, ui) {
    const { h, pub } = ui;
    const st = pub.stats;
    if (!st) return null;
    const list = [
      ["spotted", "Sharpest eye", "most imposters spotted"],
      ["escaped", "Master of disguise", "most escapes as the imposter"],
      ["suspected", "Most suspicious", "most votes while innocent"],
      ["stole", "Mind reader", "guessed the question when caught"],
    ];
    const out = [];
    for (const [key, title, why] of list) {
      const nums = st[key] || [];
      const best = Math.max(0, ...nums);
      if (!best) continue;
      const who = nums.map((n, i) => n === best ? ui.name(i) : null).filter(Boolean);
      out.push(h("li", {}, h("small", {}, title), h("b", {}, who.join(" & ")), h("span", { class: "muted" }, `${why} (${best})`)));
    }
    return out.length ? h("ul", { class: "bi-awards" }, out) : null;
  }
})();
