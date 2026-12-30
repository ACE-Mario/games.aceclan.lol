// ACE Casino blackjack coach: the "book" move (basic strategy) for this table's exact rules, in the browser.
// Rules it's worked out for (server/games/casino_blackjack.py): six decks, dealer stands on all 17s, double any first
// two cards and after a split, split up to four hands, split aces get one card, late surrender, insurance offered.
// The chart is the standard basic strategy for those rules (4-8 decks, S17, DAS, late surrender); the server never
// sees any of this, it only advises. Also runs in Node for the test (tools/test: casino-coach).
//
//   AceBJCoach.advise(cards, dealerUp, can) -> { move: "hit"|"stand"|"double"|"split"|"surrender", why: "..." }
//       cards = your hand ["As", "7d"], dealerUp = "Th", can = { double, split, surrender } (what the table allows now)
//   AceBJCoach.insurance() -> "noinsure"   (basic strategy never takes insurance or even money)
(function (root) {
  "use strict";
  // Card -> blackjack value (ace = 11 here, softened below). "Th" -> 10, "As" -> 11.
  const val = c => c[0] === "A" ? 11 : "TJQK".includes(c[0]) ? 10 : Number(c[0]);
  // Dealer's up card as the chart's column: 2..10, 11 = ace.
  const up = c => val(c);

  // Total and whether it's soft (an ace still counted as 11).
  function total(cards) {
    let t = 0, aces = 0;
    for (const c of cards) { t += val(c); if (c[0] === "A") aces++; }
    while (t > 21 && aces) { t -= 10; aces--; }
    return { t, soft: aces > 0 };
  }

  // The chart. Letters: H hit, S stand, D double (else hit), Ds double (else stand), P split, Rh surrender (else hit),
  // Rs surrender (else stand), Rp surrender (else split). Columns are dealer 2,3,4,5,6,7,8,9,10,A.
  const COLS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const row = s => s.split(" ");
  const HARD = {
    17: row("S S S S S S S S S S"),
    16: row("S S S S S H H Rh Rh Rh"),
    15: row("S S S S S H H H Rh H"),
    14: row("S S S S S H H H H H"),
    13: row("S S S S S H H H H H"),
    12: row("H H S S S H H H H H"),
    11: row("D D D D D D D D D H"),
    10: row("D D D D D D D D H H"),
    9: row("H D D D D H H H H H"),
    8: row("H H H H H H H H H H"),
  };
  const SOFT = {                          // the other card next to the ace (A,2 = 13 ... A,9 = 20)
    20: row("S S S S S S S S S S"),
    19: row("S S S S S S S S S S"),
    18: row("S Ds Ds Ds Ds S S H H H"),
    17: row("H D D D D H H H H H"),
    16: row("H H D D D H H H H H"),
    15: row("H H D D D H H H H H"),
    14: row("H H H D D H H H H H"),
    13: row("H H H D D H H H H H"),
  };
  const PAIRS = {                         // by the pair's card value (A = 11)
    11: row("P P P P P P P P P P"),
    10: row("S S S S S S S S S S"),
    9: row("P P P P P S P P S S"),
    8: row("P P P P P P P P P P"),
    7: row("P P P P P P H H H H"),
    6: row("P P P P P H H H H H"),
    5: row("D D D D D D D D H H"),     // a pair of fives is just a hard 10
    4: row("H H H P P H H H H H"),
    3: row("P P P P P P H H H H"),
    2: row("P P P P P P H H H H"),
  };

  const NAME = { hit: "Hit", stand: "Stand", double: "Double", split: "Split", surrender: "Surrender" };
  const UPNAME = n => n === 11 ? "an ace" : n === 8 ? "an 8" : "a " + n;

  function advise(cards, dealerUp, can) {
    can = can || {};
    if (!cards || cards.length < 2 || !dealerUp || dealerUp === "??") return null;
    const d = up(dealerUp), col = COLS.indexOf(d);
    const { t, soft } = total(cards);
    if (t >= 21) return { move: "stand", why: t === 21 ? "21 stands." : "Bust." };
    let cell, kind;
    // A pair you're allowed to split: split it if the chart says so. Every other pair plays as its total (the pair
    // rows that don't say split are the same as the totals: 10-10 = hard 20, 5-5 = hard 10, 7-7 = hard 14...).
    const pair = cards.length === 2 && val(cards[0]) === val(cards[1]);
    if (pair && can.split && PAIRS[val(cards[0])] && PAIRS[val(cards[0])][col] === "P") { cell = "P"; kind = "pair"; }
    else if (soft) { cell = (SOFT[t] || HARD[8])[col]; kind = "soft"; }        // soft 12 (two aces, no split) hits
    else { cell = HARD[Math.min(17, Math.max(8, t))][col]; kind = "hard"; }
    // What the letter means once you can't double / surrender / split any more.
    let move;
    switch (cell) {
      case "P": move = "split"; break;
      case "D": move = can.double ? "double" : "hit"; break;
      case "Ds": move = can.double ? "double" : "stand"; break;
      case "Rh": move = can.surrender ? "surrender" : "hit"; break;
      case "Rs": move = can.surrender ? "surrender" : "stand"; break;
      case "S": move = "stand"; break;
      default: move = "hit";
    }
    const hand = kind === "pair" ? `a pair of ${cards[0][0] === "A" ? "aces" : cards[0][0] === "T" || "JQK".includes(cards[0][0]) ? "tens" : val(cards[0]) + "s"}`
      : kind === "soft" ? `soft ${t}` : `${t}`;
    return { move, cell, kind, total: t, soft, why: `${NAME[move]}: ${hand} against ${UPNAME(d)}.` };
  }

  const api = { advise, total, insurance: () => "noinsure", NAME };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceBJCoach = api;
})(typeof window !== "undefined" ? window : globalThis);
