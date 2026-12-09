// ACE Casino video poker: hand ranking and the exact best hold, in the browser.
// The server (server/games/casino_videopoker.py) deals, draws and pays; this file only advises. It ranks a hand the
// same way the server does, and works out what every one of the 32 ways to hold is worth on average, by trying
// every possible draw from the 47 cards left (about 2.6 million hands). It runs in a worker (vp-worker.js) so the
// page doesn't stall. Cards are "Ts", "2h" style strings outside, small numbers inside (rank * 4 + suit).
(function (root) {
  "use strict";
  const RANKS = "23456789TJQKA", SUITS = "shdc";
  const JACKS = ["royal", "sflush", "four", "full", "flush", "straight", "three", "twopair", "jacks"];
  const DEUCES = ["royal", "deuces", "wroyal", "five", "sflush", "four", "full", "flush", "straight", "three"];
  const PAYS = {
    jacks: { royal: 250, sflush: 50, four: 25, full: 9, flush: 6, straight: 4, three: 3, twopair: 2, jacks: 1 },
    deuces: { royal: 250, deuces: 200, wroyal: 25, five: 16, sflush: 10, four: 4, full: 4, flush: 3, straight: 2, three: 1 },
  };
  const toNum = c => RANKS.indexOf(c[0]) * 4 + SUITS.indexOf(c[1]);
  const cnt = new Int8Array(13);

  // Ranks present (0..12, 12 = ace) fit in one run of five? `bits` is a bitmask of the ranks.
  function fits(bits) {
    if (!bits) return true;
    const lo = 31 - Math.clz32(bits & -bits), hi = 31 - Math.clz32(bits);
    if (hi - lo <= 4) return true;
    if (bits & 4096) {                                   // ace low: put the ace just under the 2
      const b = ((bits & ~4096) << 1) | 1;
      return (31 - Math.clz32(b)) - (31 - Math.clz32(b & -b)) <= 4;
    }
    return false;
  }

  function rankJacks(h) {
    cnt.fill(0);
    let suit = h[0] & 3, flush = true, bits = 0;
    for (let i = 0; i < 5; i++) { const r = h[i] >> 2; cnt[r]++; bits |= 1 << r; if ((h[i] & 3) !== suit) flush = false; }
    let a = 0, b = 0, hiPair = false;
    for (let r = 0; r < 13; r++) {
      const n = cnt[r];
      if (n > a) { b = a; a = n; } else if (n > b) b = n;
      if (n === 2 && r >= 9) hiPair = true;
    }
    const straight = a === 1 && fits(bits);
    if (straight && flush) return bits === 0x1F00 ? "royal" : "sflush";
    if (a === 4) return "four";
    if (a === 3 && b === 2) return "full";
    if (flush) return "flush";
    if (straight) return "straight";
    if (a === 3) return "three";
    if (a === 2 && b === 2) return "twopair";
    if (a === 2 && hiPair) return "jacks";
    return null;
  }

  function rankDeuces(h) {
    cnt.fill(0);
    let w = 0, suit = -1, flush = true, bits = 0, n = 0, high = true;
    for (let i = 0; i < 5; i++) {
      const r = h[i] >> 2;
      if (r === 0) { w++; continue; }
      n++;
      cnt[r]++;
      bits |= 1 << r;
      if (r < 8) high = false;                           // below a ten
      const s = h[i] & 3;
      if (suit < 0) suit = s; else if (s !== suit) flush = false;
    }
    let a = 0, b = 0;
    for (let r = 1; r < 13; r++) { const c = cnt[r]; if (c > a) { b = a; a = c; } else if (c > b) b = c; }
    const distinct = a <= 1;
    const straight = distinct && fits(bits);
    if (w === 0 && flush && straight && bits === 0x1F00) return "royal";
    if (w === 4) return "deuces";
    if (w && flush && distinct && high) return "wroyal";
    if (a + w >= 5) return "five";
    if (flush && straight) return "sflush";
    if (a + w >= 4) return "four";
    if ((w === 0 && a === 3 && b === 2) || (w === 1 && a === 2 && b === 2)) return "full";
    if (flush) return "flush";
    if (straight) return "straight";
    if (a + w >= 3) return "three";
    return null;
  }

  const rankers = { jacks: rankJacks, deuces: rankDeuces };
  const rank = (game, cards) => rankers[game](cards.map(toNum));

  // What each of the 32 holds is worth, in coins back per coin bet (1.0 = your money back).
  // hold mask bit i = keep card i.
  function analyse(game, cards, coins) {
    const hand = cards.map(toNum), rk = rankers[game], pays = PAYS[game];
    const value = {};
    for (const k in pays) value[k] = pays[k];
    if (coins === 5) value.royal = 800;
    const deck = [];
    for (let c = 0; c < 52; c++) if (!hand.includes(c)) deck.push(c);
    const evs = new Float64Array(32), h = new Int8Array(5);
    for (let mask = 0; mask < 32; mask++) {
      const kept = [];
      for (let i = 0; i < 5; i++) if (mask & (1 << i)) kept.push(hand[i]);
      const need = 5 - kept.length;
      for (let i = 0; i < kept.length; i++) h[i] = kept[i];
      let total = 0, count = 0;
      const k0 = kept.length;
      // every way to draw `need` cards from the 47
      const rec = (start, depth) => {
        if (depth === need) {
          const r = rk(h);
          if (r) total += value[r];
          count++;
          return;
        }
        for (let j = start; j <= 47 - (need - depth); j++) { h[k0 + depth] = deck[j]; rec(j + 1, depth + 1); }
      };
      rec(0, 0);
      evs[mask] = total / count;
    }
    let best = 0;
    for (let m = 1; m < 32; m++) if (evs[m] > evs[best] + 1e-12) best = m;
    return { evs: Array.from(evs), best };
  }

  const api = { RANKS, SUITS, JACKS, DEUCES, PAYS, rank, analyse, toNum };
  root.VPRules = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
