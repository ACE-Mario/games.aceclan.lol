// Blackjack coach check (tools/test: casino-coach): the chart in bj-coach.js against well-known basic strategy
// cells for this table's rules, every hand gets a legal move, and a quick simulation of the table's rules played by
// the book comes out near the textbook house edge (about 0.4% for six decks, S17, DAS, late surrender).
//   node cards-and-boards/casino/tables/test_coach.js
"use strict";
const C = require("./bj-coach.js");
const ALL = { double: true, split: true, surrender: true };
let fails = 0;
const eq = (got, want, what) => { if (got !== want) { fails++; console.log(`FAIL ${what}: got ${got}, want ${want}`); } };

// [your cards, dealer up card, what's allowed, the book move]
const CELLS = [
  [["Ts", "6d"], "Th", ALL, "surrender"], [["Ts", "6d"], "9h", ALL, "surrender"], [["Ts", "6d"], "7h", ALL, "hit"],
  [["Ts", "6d"], "6h", ALL, "stand"], [["9s", "6d"], "Th", ALL, "surrender"], [["9s", "6d"], "Ah", ALL, "hit"],
  [["Ts", "6d"], "Th", {}, "hit"], [["Ts", "7d"], "Ah", ALL, "stand"], [["Ts", "2d"], "3h", ALL, "hit"],
  [["Ts", "2d"], "4h", ALL, "stand"], [["6s", "5d"], "Th", ALL, "double"], [["6s", "5d"], "Ah", ALL, "hit"],
  [["6s", "4d"], "9h", ALL, "double"], [["6s", "4d"], "Th", ALL, "hit"], [["5s", "4d"], "2h", ALL, "hit"],
  [["5s", "4d"], "3h", ALL, "double"], [["5s", "3d"], "6h", ALL, "hit"],
  [["As", "7d"], "2h", ALL, "stand"], [["As", "7d"], "3h", ALL, "double"], [["As", "7d"], "3h", {}, "stand"],
  [["As", "7d"], "8h", ALL, "stand"], [["As", "7d"], "9h", ALL, "hit"], [["As", "6d"], "3h", ALL, "double"],
  [["As", "6d"], "2h", ALL, "hit"], [["As", "2d"], "5h", ALL, "double"], [["As", "2d"], "4h", ALL, "hit"],
  [["As", "4d"], "4h", ALL, "double"], [["As", "8d"], "6h", ALL, "stand"], [["As", "2d", "3c"], "5h", {}, "hit"],
  [["As", "As"], "Ah", ALL, "split"], [["As", "As"], "Ah", {}, "hit"], [["8s", "8d"], "Th", ALL, "split"],
  [["8s", "8d"], "Th", { double: true }, "hit"], [["Ts", "Kd"], "6h", ALL, "stand"],
  [["9s", "9d"], "7h", ALL, "stand"], [["9s", "9d"], "8h", ALL, "split"], [["9s", "9d"], "Ah", ALL, "stand"],
  [["7s", "7d"], "7h", ALL, "split"], [["7s", "7d"], "8h", ALL, "hit"], [["6s", "6d"], "2h", ALL, "split"],
  [["5s", "5d"], "9h", ALL, "double"], [["4s", "4d"], "5h", ALL, "split"], [["4s", "4d"], "4h", ALL, "hit"],
  [["2s", "2d"], "7h", ALL, "split"], [["3s", "3d"], "8h", ALL, "hit"], [["Ts", "5d", "6c"], "Th", ALL, "stand"],
];
for (const [h, d, can, want] of CELLS) eq(C.advise(h, d, can).move, want, `${h.join(" ")} vs ${d}`);

// Every two-card hand against every up card gets a move the table would allow.
const R = "23456789TJQKA";
for (const a of R) for (const b of R) for (const d of R) {
  const m = C.advise([a + "s", b + "d"], d + "h", ALL);
  if (!m || !["hit", "stand", "double", "split", "surrender"].includes(m.move)) { fails++; console.log("FAIL no move", a, b, d); }
}

// A quick simulation of the table's rules (6 decks, S17, 3:2, DAS, split to 4, split aces one card, late surrender,
// no insurance) played by the book. The textbook edge is about -0.4%; this checks it's in a sane band.
function shoe() { const s = []; for (let k = 0; k < 6; k++) for (const r of R) for (const u of "shdc") s.push(r + u); for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; } return s; }
let deck = shoe();
const draw = () => { if (deck.length < 60) deck = shoe(); return deck.pop(); };
const ten = c => "TJQK".includes(c[0]);
const bj = h => h.length === 2 && C.total(h).t === 21;
function playHand(hands, k, up) {
  const h = hands[k];
  for (;;) {
    const t = C.total(h.cards).t;
    if (t >= 21 || h.aces) return;
    const first = h.cards.length === 2;
    const pair = first && (h.cards[0][0] === h.cards[1][0] || (ten(h.cards[0]) && ten(h.cards[1])));
    const can = { double: first, split: pair && hands.length < 4, surrender: first && hands.length === 1 };
    const m = C.advise(h.cards, up, can).move;
    if (m === "stand") return;
    if (m === "surrender") { h.sur = true; return; }
    if (m === "double") { h.bet = 2; h.cards.push(draw()); return; }
    if (m === "split") {
      const second = { cards: [h.cards.pop()], bet: 1, split: true };
      h.split = true;
      hands.splice(k + 1, 0, second);
      for (const x of [h, second]) { x.cards.push(draw()); if (x.cards[0][0] === "A") x.aces = true; }
      continue;
    }
    h.cards.push(draw());
  }
}
let net = 0, bet = 0;
const N = 2000000;
for (let n = 0; n < N; n++) {
  const dealer = [draw(), draw()], hands = [{ cards: [draw(), draw()], bet: 1 }];
  bet += 1;
  if (bj(dealer)) { net += bj(hands[0].cards) ? 0 : -1; continue; }
  if (bj(hands[0].cards)) { net += 1.5; continue; }
  for (let k = 0; k < hands.length; k++) playHand(hands, k, dealer[0]);
  while (C.total(dealer).t < 17) dealer.push(draw());
  const d = C.total(dealer).t;
  for (const h of hands) {
    const t = C.total(h.cards).t;
    if (h.sur) net -= 0.5;
    else if (t > 21) net -= h.bet;
    else if (d > 21 || t > d) net += h.bet;
    else if (t < d) net -= h.bet;
  }
}
const edge = net / bet * 100;
console.log(`book play over ${N.toLocaleString()} hands: ${edge.toFixed(2)}% (textbook about -0.4%)`);
if (edge < -0.85 || edge > -0.05) { fails++; console.log("FAIL the book's edge is out of range"); }

if (fails) { console.log(`${fails} coach check(s) failed`); process.exit(1); }
console.log("blackjack coach: all good");
