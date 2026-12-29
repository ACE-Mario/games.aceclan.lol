// Naming a poker hand for the Card Room's "You have" line: the best hand in your two cards plus whatever is on the
// board so far, in the same words as the server's showdown (server/games/poker.py describe()), so "Pair of Kings" on
// your screen is exactly what the log says if it holds up. Works from two cards (before the flop) to seven.
// Checked against the server by hangout/rooms/cardroom/test.mjs (node, part of tools/test/run.py quick).

const RANKS = "23456789TJQKA";
const NAME = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King", "Ace"];
const PLURAL = NAME.map(n => n + "s");

/** The highest straight in a set of rank indexes (0 = 2 ... 12 = Ace), counting A-2-3-4-5 with 5 high; -1 if none. */
function straightHigh(set) {
  for (let hi = 12; hi >= 4; hi--) {
    let ok = true;
    for (let v = hi - 4; v <= hi && ok; v++) ok = set.has(v);
    if (ok) return hi;
  }
  return [12, 0, 1, 2, 3].every(v => set.has(v)) ? 3 : -1;
}

/**
 * The name of the best poker hand in `cards` (codes like "As", "Td"; face-down "??" are skipped), or "" with fewer
 * than two known cards. Straights and flushes only count once there are five cards to make them.
 */
export function pokerHandName(cards) {
  const known = (cards || []).filter(c => typeof c === "string" && c.length >= 2 && c !== "??");
  if (known.length < 2) return "";
  const vals = known.map(c => RANKS.indexOf(c[0]));
  // how many of each rank, and the ranks in each suit
  const count = new Map(), bySuit = {};
  known.forEach((c, i) => {
    count.set(vals[i], (count.get(vals[i]) || 0) + 1);
    (bySuit[c[1]] = bySuit[c[1]] || []).push(vals[i]);
  });
  const flush = Object.values(bySuit).find(list => list.length >= 5) || null;
  if (flush) {
    const sf = straightHigh(new Set(flush));
    if (sf >= 0) return sf === 12 ? "Royal flush" : `Straight flush, ${NAME[sf]} high`;
  }
  const ranksWith = n => [...count.entries()].filter(([, c]) => c === n).map(([v]) => v).sort((a, b) => b - a);
  const quads = ranksWith(4), trips = ranksWith(3), pairs = ranksWith(2);
  if (quads.length) return `Four ${PLURAL[quads[0]]}`;
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const full = Math.max(...trips.slice(1), ...pairs);            // the best pair to go with it (a second three counts)
    return `Full house, ${PLURAL[trips[0]]} full of ${PLURAL[full]}`;
  }
  if (flush) return `Flush, ${NAME[Math.max(...flush)]} high`;
  const st = straightHigh(new Set(vals));
  if (st >= 0) return `Straight, ${NAME[st]} high`;
  if (trips.length) return `Three ${PLURAL[trips[0]]}`;
  if (pairs.length >= 2) return `Two pair, ${PLURAL[pairs[0]]} and ${PLURAL[pairs[1]]}`;
  if (pairs.length) return `Pair of ${PLURAL[pairs[0]]}`;
  return `${NAME[Math.max(...vals)]} high`;
}

/**
 * Which of the cards on the felt make a winner's hand at a showdown: the server sends each live seat's best five
 * (view.results.best = { seat: [five cards] }). Returns a Set of card codes to lift a little off the felt.
 */
export function winningCards(view) {
  const res = view && view.results;
  const out = new Set();
  if (!res || !res.showdown || !res.best) return out;
  const winners = new Set((res.pots || []).flatMap(p => p.winners || []));
  for (const w of winners) for (const c of res.best[String(w)] || []) out.add(c);
  return out;
}
