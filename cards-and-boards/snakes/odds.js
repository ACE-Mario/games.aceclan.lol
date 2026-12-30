// Snakes & Ladders odds: who is likely to win from here?
//
// The server sends the board, the rules and its expected-turns-left table (`values`, from turn_values() in
// server/games/snakes.py). This file plays the rest of the game out a few thousand times with exactly the
// server's rules (bounce/exact/any finish, extra-roll 6s, three 6s cancelling the turn, swap places, and
// "roll two, pick one" where everyone takes the die that leaves the fewest turns, as the bots do) and counts
// who reaches 100 first. A simulation rather than a formula because "swap places" ties the players together.
//
// Used by snakes.js (live chance to win, end-of-game story chart) and by tools/check.py through node, so it
// works both in the page (window.SnakesOdds) and as a node module.
(function (root) {
  "use strict";

  // One roll from `start`: the square it ends on. Mirrors step() in snakes.py.
  function step(rules, start, die) {
    let t = start + die;
    if (t > 100) t = rules.finish === "bounce" ? 200 - t : rules.finish === "exact" ? start : 100;
    if (rules.ladders[t] != null) return rules.ladders[t];
    if (rules.snakes[t] != null) return rules.snakes[t];
    return t;
  }

  // The server's state -> a compact rules object (number keys, flags) the simulation can use fast.
  function rulesOf(s) {
    const o = s.options || {};
    const num = m => { const out = {}; for (const [k, v] of Object.entries(m || {})) out[+k] = +v; return out; };
    return {
      ladders: num(s.ladders), snakes: num(s.snakes),
      finish: o.finish || "bounce",
      again: o.six === "again" || o.six === "three",
      three: o.six === "three",
      pick: o.dice === "pick",
      swap: o.bump === "swap",
      values: s.values || null,
    };
  }

  // "Roll two, pick one": which of the two dice the policy takes (lowest expected turns left, ties -> higher
  // square). Same sums as Snakes.die_cost / bot_move on the server.
  function choose(rules, from, a, b, run = 0, turnFrom = from) {
    const V = rules.values;
    const cost = d => {
      if (d === 6 && rules.three && run >= 2) return 1 + (V ? V[turnFrom] : 100 - turnFrom);   // a third 6 cancels
      const e = step(rules, from, d);
      if (e === 100) return 1;
      return (rules.again && d === 6 ? 0 : 1) + (V ? V[e] : 100 - e);
    };
    const ca = cost(a), cb = cost(b);
    if (Math.abs(ca - cb) < 1e-9) return step(rules, from, a) >= step(rules, from, b) ? a : b;
    return ca < cb ? a : b;
  }

  // Play one game to the end from a position. Returns the winning seat (or -1 if it runs absurdly long).
  // pos: squares; turn: who rolls next; run: 6s already rolled this turn; from: where this turn began;
  // dice: a pair already rolled and waiting to be picked (or null).
  function playOut(rules, pos, turn, run, from, dice, rnd) {
    const n = pos.length;
    pos = pos.slice();
    for (let rolls = 0; rolls < 20000; rolls++) {
      let die;
      if (dice) { die = choose(rules, pos[turn], dice[0], dice[1], run, from); dice = null; }
      else if (rules.pick) {
        const a = 1 + (rnd() * 6 | 0), b = 1 + (rnd() * 6 | 0);
        die = a === b ? a : choose(rules, pos[turn], a, b, run, from);
      } else die = 1 + (rnd() * 6 | 0);
      const start = pos[turn];
      let endTurn = true;
      if (die === 6 && rules.three && run >= 2) {
        pos[turn] = from;                         // three 6s: back to where the turn began, turn over
      } else {
        const end = step(rules, start, die);
        pos[turn] = end;
        if (end === 100) return turn;
        if (rules.swap && end > 0 && end !== start) {
          for (let j = 0; j < n; j++) if (j !== turn && pos[j] === end) pos[j] = start;
        }
        if (die === 6 && rules.again) { run++; endTurn = false; }
      }
      if (endTurn) { turn = (turn + 1) % n; run = 0; from = pos[turn]; }
    }
    return -1;
  }

  // Chance each seat wins from the state the server sent: an array of fractions (sums to 1), or null when
  // there's nothing to work out (lobby, game over, an old server that doesn't send `values`).
  function chances(s, sims = 3000, rnd = Math.random) {
    if (!s || !s.started || s.over || !s.pos || !s.pos.length || !s.values) return null;
    const rules = rulesOf(s);
    return chancesFrom(rules, s.pos, s.turn | 0, s.run | 0, s.turnFrom != null ? s.turnFrom : s.pos[s.turn | 0],
      s.phase === "pick" && s.dice ? s.dice : null, sims, rnd);
  }

  function chancesFrom(rules, pos, turn, run, from, dice, sims, rnd = Math.random) {
    const wins = new Array(pos.length).fill(0);
    let done = 0;
    for (let k = 0; k < sims; k++) {
      const w = playOut(rules, pos, turn, run, from, dice, rnd);
      if (w >= 0) { wins[w]++; done++; }
    }
    return wins.map(w => done ? w / done : 1 / pos.length);
  }

  // The story of a finished game: everyone's chance to win after every move (from s.history, whose rows are
  // [whose turn next, square of each seat...]). Worked out in small slices so the page never stalls;
  // onDone(points) gets [{turn, pos, odds}] (odds of the final row: 1 for the winner).
  function story(s, onDone, sims = 1500) {
    const rules = rulesOf(s);
    const rows = s.history || [];
    const out = [];
    let i = 0;
    const slice = () => {
      const t0 = Date.now();
      while (i < rows.length && Date.now() - t0 < 12) {
        const [turn, ...pos] = rows[i];
        const done = pos.indexOf(100);
        const odds = done >= 0 ? pos.map((_, j) => (j === done ? 1 : 0))
          : chancesFrom(rules, pos, turn, 0, pos[turn], null, sims);
        out.push({ turn, pos, odds });
        i++;
      }
      if (i < rows.length) setTimeout(slice, 0);
      else onDone(out);
    };
    slice();
  }

  const api = { step, rulesOf, choose, playOut, chances, chancesFrom, story };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SnakesOdds = api;
})(typeof window !== "undefined" ? window : globalThis);
