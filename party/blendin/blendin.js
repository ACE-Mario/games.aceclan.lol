// Blend In, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/blendin.py) picks the imposter, hands out the questions, counts the votes and scores.
// This page only draws what it's sent. render() runs on every update and returns the whole view.
//
// What the server sends (besides the kit's usual s.phase / s.round / s.scores ...):
//   s.me     your own card: { question } (or, in "The imposter knows" mode, { imposter: true, topic } for the
//            imposter and { question, imposter: false } for the crew). Nobody else's card is ever sent.
//   s.pub    topic, rounds, mode, answers (after the answer phase: [{seat, text}]), question (the crew's, shown
//            from the vote on), talk ([{seat, text}] comments during the vote), result (the round's reveal),
//            history (every round so far, for the end screen).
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
    return h("div", { class: "bi-stack" },
      card(ui, me),
      ui.field("answer-" + s.round, { move: "answer", dataKey: "text", max: 40, placeholder: "Your answer (keep it short)",
        button: sent ? "Change" : "Lock it in" }),
      sent ? h("p", { class: "bi-sent" }, `Your answer: "${s.myAnswer}". You can change it until the clock runs out.`) :
        h("p", { class: "muted bi-note" }, me.imposter ? "Blend in: answer something that would fit any question on this topic." :
          "Answer honestly, but not so obviously that the imposter can copy you."));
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

  // ---- 2. Vote: every answer with its name, the crew's question, comments, one vote each ---------------------------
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
      h("b", { class: a.text ? "" : "muted" }, a.text || "(no answer)"),
      s.answered.includes(a.seat) ? h("small", { class: "bi-voted" }, "voted") : null);
    }));

    // In "secret" mode, this is the moment the imposter can work out their card was different.
    const mineDiffers = me.question && pub.question && me.question !== pub.question;
    return h("div", { class: "bi-stack" },
      h("div", { class: "bi-real" }, h("small", {}, "The crew's question was"), h("h2", {}, pub.question)),
      mineDiffers ? h("p", { class: "bi-alert" }, `Your question was "${me.question}". That's you: talk your way out of it!`) : null,
      h("p", { class: "muted bi-note" }, ui.watching ? "Players are voting for who doesn't fit." :
        voted != null ? `You voted for ${ui.name(voted)}. Tap someone else to change it.` : "Tap who you think got the other question."),
      grid,
      talkBox(s, ui));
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

  // ---- 3. Result: who it was, their question, the votes and the points ---------------------------------------------
  function resultPhase(s, ui) {
    const { h, pub } = ui;
    const r = pub.result;
    if (!r) return null;
    const byVoter = {};
    for (const v of r.votes) (byVoter[v.target] = byVoter[v.target] || []).push(v.voter);
    const rows = (pub.answers || []).map(a => h("li", { class: a.seat === r.imposter ? "imp" : "" },
      h("span", { class: "who" }, ui.name(a.seat), a.seat === r.imposter ? h("em", {}, " imposter") : null),
      h("span", { class: "said" }, a.text || "(no answer)"),
      h("small", { class: "muted" }, (byVoter[a.seat] || []).length ? (byVoter[a.seat].length + " vote" + (byVoter[a.seat].length > 1 ? "s" : "")) : ""),
      h("b", { class: r.gains[a.seat] ? "good" : "muted" }, r.gains[a.seat] ? "+" + r.gains[a.seat] : "0")));
    return h("div", { class: "bi-stack" },
      h("div", { class: "bi-verdict " + (r.caught ? "caught" : "escaped") },
        h("small", {}, r.caught ? "Caught!" : "Slipped away!"),
        h("h2", {}, ui.name(r.imposter) + " was the imposter"),
        h("p", {}, "Their question: ", h("b", {}, r.decoy)),
        h("p", { class: "muted" }, "Everyone else's: " + r.crew)),
      h("ol", { class: "bi-results" }, rows));
  }

  // ---- End screen: every round in one list -------------------------------------------------------------------------
  function ending(s, ui) {
    const { h, pub } = ui;
    return h("div", { class: "bi-stack" },
      h("h2", { class: "bi-end" }, s.result || "Game over"),
      h("ol", { class: "bi-history" }, (pub.history || []).map(r => h("li", {},
        h("span", { class: "ace-eyebrow" }, "Round " + r.round),
        h("span", {}, h("b", {}, ui.name(r.imposter)), r.caught ? " was caught" : " slipped away"),
        h("small", { class: "muted" }, `"${r.decoy}" vs "${r.crew}"`)))));
  }
})();
