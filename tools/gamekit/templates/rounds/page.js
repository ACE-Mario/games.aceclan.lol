// __NAME__, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/__ID__.py) picks the questions, runs the clock and scores; this page draws the state.
// render() runs on every update and returns what to show.
(() => {
  "use strict";
  // 12000 -> "12,000", but 2011 stays "2011" (no comma under 10,000, so years read right).
  const fmt = n => (Math.abs(n) >= 10000 ? Number(n).toLocaleString("en-AU") : String(n));

  AceKit.start({
    game: "__ID__",
    render(s, ui) {
      const { h, pub } = ui;
      if (!s.started) return h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above.");

      const head = h("header", { class: "__ID__-q" },
        h("span", { class: "ace-eyebrow" }, `Question ${s.round} of ${pub.rounds}`),
        h("h2", {}, pub.question),
        ui.clock());

      // Guessing: a number box (it keeps what you typed while others answer), then "waiting for ...".
      if (s.phase === "guess") {
        const sent = s.myAnswer != null;
        return h("div", { class: "kit-board __ID__-board" }, head,
          ui.watching ? h("p", { class: "muted" }, "Watching. Answers show at the reveal.") :
            ui.field("guess-" + s.round, { move: "guess", type: "number", placeholder: "Your guess",
              button: sent ? "Change guess" : "Lock it in" }),
          sent ? h("p", { class: "__ID__-sent" }, `Your guess: ${fmt(s.myAnswer)}. You can change it until the clock runs out.`) : null,
          ui.waiting(),
          ui.scores());
      }

      // The reveal (and the end screen): every guess, closest first.
      const r = pub.reveal || { answer: "?", guesses: [] };
      return h("div", { class: "kit-board __ID__-board" }, head,
        h("div", { class: "__ID__-answer" }, h("small", {}, "The answer"), h("b", {}, fmt(r.answer))),
        h("ol", { class: "__ID__-guesses" }, r.guesses.map(g =>
          h("li", { class: g.seat === ui.seat ? "you" : "" },
            h("span", {}, ui.name(g.seat)), h("b", {}, fmt(g.guess)),
            h("small", { class: g.gain ? "good" : "muted" }, g.gain ? `+${g.gain}` : "0")))),
        r.guesses.length ? null : h("p", { class: "muted" }, "Nobody guessed this one."),
        ui.scores());
    },
  });
})();
