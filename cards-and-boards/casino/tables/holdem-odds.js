// ACE Casino hold'em: name your best hand and (Odds on) your chance of winning, in the browser.
// The same hand reading and odds as Poker Night (cards-and-boards/poker/poker.js), so both tables say the same thing:
// your best five of seven, and a few hundred deals of the cards still to come against everyone still in. The server
// never sees it; it only advises. Cards are "Ts", "2h" style strings.
//
//   AceHoldemOdds.handName(hole, board)      "Pocket Kings", "Two pair, Jacks and Fours"...
//   AceHoldemOdds.equity(hole, board, opps)  0..1, chance of winning (a tie counts half), cached per spot
(function (root) {
  "use strict";
  const RANKS = "23456789TJQKA";
  const RN = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King", "Ace"];
  const PL = r => (r === 4 ? "Sixes" : RN[r] + "s");
  function rank5(cards) {
    const v = cards.map(c => RANKS.indexOf(c[0])).sort((a, b) => b - a);
    const flush = new Set(cards.map(c => c[1])).size === 1;
    const u = [...new Set(v)];
    let sh = -1;
    if (u.length === 5) { if (u[0] - u[4] === 4) sh = u[0]; else if (u.join() === "12,3,2,1,0") sh = 3; }
    const cnt = u.map(x => [v.filter(y => y === x).length, x]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    if (sh >= 0 && flush) return [8, sh];
    if (cnt[0][0] === 4) return [7, cnt[0][1], cnt[1][1]];
    if (cnt[0][0] === 3 && cnt[1][0] === 2) return [6, cnt[0][1], cnt[1][1]];
    if (flush) return [5, ...v];
    if (sh >= 0) return [4, sh];
    if (cnt[0][0] === 3) return [3, cnt[0][1], ...cnt.slice(1).map(x => x[1])];
    if (cnt[0][0] === 2 && cnt[1][0] === 2) return [2, cnt[0][1], cnt[1][1], cnt[2][1]];
    if (cnt[0][0] === 2) return [1, cnt[0][1], ...cnt.slice(1).map(x => x[1])];
    return [0, ...v];
  }
  const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };
  const COMBOS = {};
  function combos(n) {
    if (COMBOS[n]) return COMBOS[n];
    const out = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) for (let e = d + 1; e < n; e++) out.push([a, b, c, d, e]);
    return (COMBOS[n] = out);
  }
  function best(cards) {
    let top = null;
    for (const ix of combos(cards.length)) { const r = rank5(ix.map(i => cards[i])); if (!top || cmp(r, top) > 0) top = r; }
    return top;
  }
  function describe(r) {
    switch (r[0]) {
      case 8: return r[1] === 12 ? "Royal flush" : `Straight flush, ${RN[r[1]]} high`;
      case 7: return `Four ${PL(r[1])}`;
      case 6: return `Full house, ${PL(r[1])} full of ${PL(r[2])}`;
      case 5: return `Flush, ${RN[r[1]]} high`;
      case 4: return `Straight, ${RN[r[1]]} high`;
      case 3: return `Three ${PL(r[1])}`;
      case 2: return `Two pair, ${PL(r[1])} and ${PL(r[2])}`;
      case 1: return `Pair of ${PL(r[1])}`;
    }
    return `${RN[r[1]]} high`;
  }
  function holeName(h) {
    const a = RANKS.indexOf(h[0][0]), b = RANKS.indexOf(h[1][0]);
    if (a === b) return `Pocket ${PL(a)}`;
    const [hi, lo] = a > b ? [a, b] : [b, a];
    return `${RN[hi]}-${RN[lo]}${h[0][1] === h[1][1] ? " suited" : ""}`;
  }
  function handName(hole, board) {
    return board.length >= 3 ? describe(best(hole.concat(board))) : holeName(hole);
  }
  let eqKey = "", eqVal = null;
  function equity(hole, board, opps) {
    const key = hole.join() + "|" + board.join() + "|" + opps;
    if (key === eqKey) return eqVal;
    const known = new Set(hole.concat(board));
    const rest = [];
    for (const r of RANKS) for (const u of "shdc") if (!known.has(r + u)) rest.push(r + u);
    const need = 5 - board.length, sims = opps > 4 ? 500 : 900;
    let win = 0;
    for (let k = 0; k < sims; k++) {
      for (let i = 0; i < need + 2 * opps; i++) { const j = i + Math.floor(Math.random() * (rest.length - i)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      const full = board.concat(rest.slice(0, need));
      const mine = best(hole.concat(full));
      let res = 1;
      for (let o = 0; o < opps && res > 0; o++) {
        const c = cmp(mine, best(rest.slice(need + 2 * o, need + 2 * o + 2).concat(full)));
        if (c < 0) res = 0; else if (c === 0) res = Math.min(res, .5);
      }
      win += res;
    }
    eqKey = key;
    eqVal = win / sims;
    return eqVal;
  }

  const api = { handName, equity, best, describe };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AceHoldemOdds = api;
})(typeof window !== "undefined" ? window : globalThis);
