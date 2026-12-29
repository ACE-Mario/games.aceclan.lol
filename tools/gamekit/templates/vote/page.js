// __NAME__, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/__ID__.py) deals the prompts, runs the clocks and counts the votes; this page draws
// the state. render() runs on every update and returns what to show.
(() => {
  "use strict";

  AceKit.start({
    game: "__ID__",
    render(s, ui) {
      const { h, pub, me } = ui;
      if (!s.started) return h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above.");

      const head = h("header", { class: "__ID__-q" },
        h("span", { class: "ace-eyebrow" }, `Prompt ${s.round} of ${pub.rounds}` + (pub.worth > 1 ? " · counts double" : "")),
        h("h2", {}, pub.prompt),
        ui.clock());

      // Writing: a text box that keeps what you typed while others answer (a new key each round = a fresh box).
      if (s.phase === "write") {
        const sent = s.myAnswer != null;
        return h("div", { class: "kit-board __ID__-board" }, head,
          ui.watching ? h("p", { class: "muted" }, "Watching. The answers go up when everyone's written.") :
            ui.field("write-" + s.round, { move: "write", placeholder: "Your answer", max: 80,
              button: sent ? "Change it" : "Send" }),
          sent ? h("p", { class: "__ID__-sent" }, `Your answer: "${s.myAnswer}". You can change it until the clock runs out.`) : null,
          ui.waiting(),
          ui.scores());
      }

      // Voting: the answers with no names. Your own one is greyed out. Number keys 1-9 pick too.
      if (s.phase === "vote" && pub.ballot) {
        return h("div", { class: "kit-board __ID__-board" }, head,
          h("p", { class: "muted" }, ui.watching ? "Everyone's voting." : "Vote for your favourite."),
          ui.choices(pub.ballot.map((text, slot) => ({
            label: text, value: slot,
            sub: slot === me.mine ? "Yours" : null,
            on: s.myAnswer === slot,
            off: ui.watching || slot === me.mine,
          })), "vote", "slot"),
          ui.waiting(),
          ui.scores());
      }

      // The reveal (and the end screen): who wrote what, most votes first.
      const r = pub.reveal || { answers: [] };
      ui.once("reveal-" + s.round, () => { if (window.AceFX && r.answers.some(a => a.top && a.seat === ui.seat)) AceFX.confetti(60); });
      return h("div", { class: "kit-board __ID__-board" }, head,
        h("ol", { class: "__ID__-answers" }, r.answers.map(a =>
          h("li", { class: [a.top && "top", a.seat === ui.seat && "you"].filter(Boolean).join(" ") },
            h("div", {}, h("q", {}, a.text), h("small", {}, " by " + ui.name(a.seat))),
            h("small", {}, `${a.votes} vote${a.votes === 1 ? "" : "s"}`),
            h("b", {}, a.gain ? "+" + a.gain : "")))),
        s.over ? ui.awards() : null,
        ui.scores());
    },
  });
})();
