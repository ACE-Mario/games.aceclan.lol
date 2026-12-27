// __NAME__, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/__ID__.py) rolls the die and keeps score; this page only draws the state and sends
// button presses. render() runs on every update and returns what to show: no need to clear or patch anything.
(() => {
  "use strict";
  let lastRoll = null;                   // the roll the die last spun for, so it only spins on a new one

  AceKit.start({
    game: "__ID__",
    render(s, ui) {
      const { h, pub } = ui;
      if (!s.started) return h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above.");

      // The die: spins when there's a new roll.
      const roll = pub.last;
      const fresh = roll && roll.id !== lastRoll;
      lastRoll = roll && roll.id;
      if (fresh && window.AceFX) AceFX.sound("tick");

      const mine = ui.myTurn;
      return h("div", { class: "kit-board __ID__-board" },
        ui.scores({ extra: i => (i === s.turn && !s.over ? `+${pub.total} this turn` : "") }),
        h("section", { class: "__ID__-table" },
          // Before this turn's first roll the die shows the last player's roll, faded.
          roll ? ui.die(roll.n, { rolling: fresh, dim: !pub.rolls.length }) : ui.die(0),
          h("div", { class: "__ID__-pile" },
            h("span", { class: "ace-eyebrow" }, "This turn"),
            h("b", {}, pub.total),
            h("small", { class: "muted" }, pub.rolls.length ? pub.rolls.join(" + ") : "No rolls yet")),
          h("p", { class: "muted" }, `First to ${pub.target} wins.` +
            (pub.headStart ? ` Later seats started ${pub.headStart} points apart to make up for going later.` : ""))),
        s.over ? null : h("div", { class: "__ID__-actions" },
          ui.button("Roll", "roll", {}, { primary: true, big: true, off: !mine }),
          ui.button(`Bank ${pub.total}`, "bank", {}, { big: true, off: !mine || !pub.rolls.length })));
    },
  });
})();
