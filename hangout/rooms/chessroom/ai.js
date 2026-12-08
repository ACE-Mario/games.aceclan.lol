// ACE Engine: the Chess Room's own chess bot. Alpha-beta search with a transposition table, quiescence, null moves,
// killer and history ordering and late-move reductions. One search, many personalities: each bot in bots.js is the
// same engine with different weights (an attacker loves pieces near your king, a fortress loves its own pawn shield).
import { Position, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, BLACK, F_CAPTURE, mFrom, mTo, mPromo, mFlags, typeOf } from "./rules.js?v=20261208a";

const VAL = [0, 100, 320, 330, 500, 940, 0];
const MATE = 30000, INF = 32000;

// Piece-square tables from white's side, a1 first (index = rank * 8 + file). Small nudges, in centipawns.
const PST = [null,
  // pawn: push the centre, keep the king's pawns home
  [0, 0, 0, 0, 0, 0, 0, 0, 4, 8, 6, -12, -12, 8, 10, 4, 2, 0, 4, 6, 6, -2, 0, 2, 0, 0, 10, 22, 22, 4, -2, -4,
    6, 6, 14, 26, 26, 12, 4, 2, 12, 16, 24, 32, 32, 24, 16, 12, 40, 44, 48, 52, 52, 48, 44, 40, 0, 0, 0, 0, 0, 0, 0, 0],
  // knight: centre good, rim dim
  [-40, -24, -18, -14, -14, -18, -24, -40, -24, -10, 0, 4, 4, 0, -10, -24, -18, 2, 10, 14, 14, 10, 2, -18, -14, 4, 16, 20, 20, 16, 4, -14,
    -12, 6, 18, 22, 22, 18, 6, -12, -14, 8, 16, 18, 18, 16, 8, -14, -24, -8, 2, 6, 6, 2, -8, -24, -44, -26, -18, -14, -14, -18, -26, -44],
  // bishop: long diagonals
  [-14, -6, -10, -8, -8, -10, -6, -14, -4, 12, 4, 6, 6, 4, 12, -4, -2, 8, 10, 8, 8, 10, 8, -2, -4, 4, 12, 14, 14, 12, 4, -4,
    -4, 6, 10, 14, 14, 10, 6, -4, -4, 6, 8, 8, 8, 8, 6, -4, -8, 0, 0, 0, 0, 0, 0, -8, -16, -8, -10, -8, -8, -10, -8, -16],
  // rook: centre files, the seventh rank
  [-2, 0, 4, 8, 8, 6, 0, -2, -8, -4, 0, 2, 2, 0, -4, -8, -8, -4, 0, 2, 2, 0, -4, -8, -8, -4, 0, 2, 2, 0, -4, -8,
    -6, -2, 0, 2, 2, 0, -2, -6, -4, 0, 2, 4, 4, 2, 0, -4, 14, 18, 18, 20, 20, 18, 18, 14, 6, 6, 6, 8, 8, 6, 6, 6],
  // queen: stay out of trouble early
  [-12, -8, -4, 0, -2, -6, -8, -12, -8, 0, 4, 2, 2, 2, 0, -8, -6, 2, 4, 4, 4, 4, 2, -6, -2, 0, 4, 6, 6, 4, 0, -2,
    -2, 0, 4, 6, 6, 4, 0, -2, -6, 0, 4, 4, 4, 4, 0, -6, -8, -2, 0, 0, 0, 0, -2, -8, -14, -8, -6, -4, -4, -6, -8, -14],
];
// king: tucked away in the middlegame, central in the endgame
const KING_MID = [18, 28, 10, -6, 0, -4, 30, 20, 10, 10, -6, -16, -16, -8, 12, 12, -12, -18, -22, -28, -28, -22, -18, -12, -22, -28, -32, -40, -40, -32, -28, -22,
  -30, -36, -40, -48, -48, -40, -36, -30, -34, -40, -44, -52, -52, -44, -40, -34, -36, -42, -46, -54, -54, -46, -42, -36, -40, -46, -50, -58, -58, -50, -46, -40];
const KING_END = [-40, -26, -18, -12, -12, -18, -26, -40, -26, -10, 0, 6, 6, 0, -10, -26, -18, 0, 14, 20, 20, 14, 0, -18, -12, 6, 20, 28, 28, 20, 6, -12,
  -12, 6, 20, 28, 28, 20, 6, -12, -18, 0, 14, 20, 20, 14, 0, -18, -26, -10, 0, 6, 6, 0, -10, -26, -40, -26, -18, -12, -12, -18, -26, -40];
const PHASE = [0, 0, 1, 1, 2, 4, 0];
const PASSED = [0, 6, 10, 18, 32, 54, 90, 0];
const N_STEPS = [33, 31, 18, 14, -33, -31, -18, -14], B_STEPS = [17, 15, -17, -15], R_STEPS = [16, 1, -16, -1];

export const DEFAULT_STYLE = {
  material: 1, pst: 1, mobility: 1, kingAttack: 1, kingSafety: 1, pawns: 1, passed: 1, trade: 0, checks: 0,
  noise: 0, randomMove: 0, depth: 64, time: 1500, nodes: 0, quiesce: true,
};

/** Score the position for the side to move, in centipawns. */
export function evaluate(pos, S = DEFAULT_STYLE) {
  const b = pos.b;
  let mg = [0, 0], eg = [0, 0], mat = [0, 0], phase = 0, mob = [0, 0], att = [0, 0];
  const pawnFiles = [new Int8Array(8), new Int8Array(8)];
  const pawnMost = [new Int8Array(8).fill(-1), new Int8Array(8).fill(8)];   // white: most advanced rank, black: lowest rank
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = b[s];
    if (!p || typeOf(p) !== PAWN) continue;
    const c = p & BLACK ? 1 : 0, f = s & 7, r = s >> 4;
    pawnFiles[c][f]++;
    if (c === 0) pawnMost[0][f] = Math.max(pawnMost[0][f], r);
    else pawnMost[1][f] = Math.min(pawnMost[1][f], r);
  }
  const kz = [pos.kings[0], pos.kings[1]];
  for (let s = 0; s < 128; s++) {
    if (s & 0x88) { s += 7; continue; }
    const p = b[s];
    if (!p) continue;
    const c = p & BLACK ? 1 : 0, t = typeOf(p), f = s & 7, r = s >> 4;
    const idx = c ? (7 - r) * 8 + f : r * 8 + f;
    phase += PHASE[t];
    if (t === KING) { mg[c] += KING_MID[idx] * S.kingSafety; eg[c] += KING_END[idx]; continue; }
    mat[c] += VAL[t];
    const ps = PST[t][idx] * S.pst;
    mg[c] += ps; eg[c] += t === PAWN ? ps * 1.4 : ps * 0.6;
    const ek = kz[c ^ 1];
    if (t === PAWN) {
      // passed pawn: nothing of theirs in front on this file or the next ones
      let passed = true;
      for (let df = -1; df <= 1 && passed; df++) {
        const ff = f + df;
        if (ff < 0 || ff > 7) continue;
        if (c === 0 ? pawnMost[1][ff] > r && pawnMost[1][ff] < 8 : pawnMost[0][ff] < r && pawnMost[0][ff] >= 0) passed = false;
      }
      if (passed) { const adv = c ? 7 - r : r; mg[c] += PASSED[adv] * 0.6 * S.passed; eg[c] += PASSED[adv] * 1.3 * S.passed; }
      const iso = (f === 0 || !pawnFiles[c][f - 1]) && (f === 7 || !pawnFiles[c][f + 1]);
      if (iso) { mg[c] -= 10 * S.pawns; eg[c] -= 14 * S.pawns; }
      continue;
    }
    // mobility and pressure on the enemy king's surroundings
    let m = 0, near = 0;
    const kr = ek >> 4, kf = ek & 7;
    if (t === KNIGHT) {
      for (const d of N_STEPS) { const x = s + d; if (x & 0x88) continue; if (!b[x] || (b[x] & BLACK ? 1 : 0) !== c) m++; if (Math.abs((x >> 4) - kr) <= 1 && Math.abs((x & 7) - kf) <= 1) near++; }
    } else {
      const steps = t === BISHOP ? B_STEPS : t === ROOK ? R_STEPS : B_STEPS.concat(R_STEPS);
      for (const d of steps) for (let x = s + d; !(x & 0x88); x += d) {
        if (Math.abs((x >> 4) - kr) <= 1 && Math.abs((x & 7) - kf) <= 1) near++;
        if (b[x]) { if ((b[x] & BLACK ? 1 : 0) !== c) m++; break; }
        m++;
      }
      if (t === ROOK) { if (!pawnFiles[c][f]) mg[c] += pawnFiles[c ^ 1][f] ? 10 : 20; }
    }
    mob[c] += (t === QUEEN ? 1 : t === ROOK ? 2 : 3) * (m - 4);
    att[c] += near * (t === QUEEN ? 4 : t === ROOK ? 3 : 2);
    const dist = Math.max(Math.abs(r - kr), Math.abs(f - kf));
    att[c] += Math.max(0, 4 - dist) * (t === QUEEN ? 3 : 1);
  }
  // pawn shield in front of a castled king
  for (let c = 0; c < 2; c++) {
    const k = kz[c], kf = k & 7, up = c ? -16 : 16;
    if (kf > 2 && kf < 5) { mg[c] -= 12 * S.kingSafety; continue; }
    let shield = 0;
    for (let df = -1; df <= 1; df++) {
      const ff = kf + df; if (ff < 0 || ff > 7) continue;
      const a = k + up + df, a2 = a + up;
      if (!(a & 0x88) && b[a] === (PAWN | (c ? BLACK : 0))) shield += 2;
      else if (!(a2 & 0x88) && b[a2] === (PAWN | (c ? BLACK : 0))) shield += 1;
    }
    mg[c] += (shield - 4) * 7 * S.kingSafety;
  }
  if (phase > 24) phase = 24;
  const us = pos.turn, them = us ^ 1;
  const tw = (x, y) => (x * phase + y * (24 - phase)) / 24;
  let score = (mat[us] - mat[them]) * S.material
    + tw(mg[us] - mg[them], eg[us] - eg[them])
    + (mob[us] - mob[them]) * S.mobility
    + tw((att[us] * att[us] - att[them] * att[them]) / 12, 0) * S.kingAttack;
  if (S.trade && Math.abs(mat[us] - mat[them]) > 150) {
    // ahead: fewer pieces left is better; behind: keep them
    const total = mat[0] + mat[1];
    score += Math.sign(mat[us] - mat[them]) * (7800 - total) / 60 * S.trade;
  }
  // a bare king can't win: don't count material that can't mate
  if (mat[us] < 400 && !pawnFiles[us].some(Boolean) && score > 0) score /= 8;
  if (mat[them] < 400 && !pawnFiles[them].some(Boolean) && score < 0) score /= 8;
  return Math.round(score);
}

const TT_BITS = 18, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;

/** One search: new Search(style).think(fen, ucis) -> { uci, score, depth, nodes, pv } */
export class Search {
  constructor(style = {}) {
    this.S = { ...DEFAULT_STYLE, ...style };
    this.ttKey = new Uint32Array(TT_SIZE); this.ttMove = new Int32Array(TT_SIZE); this.ttScore = new Int16Array(TT_SIZE);
    this.ttDepth = new Int8Array(TT_SIZE); this.ttFlag = new Int8Array(TT_SIZE);
    this.hist = new Int32Array(128 * 128);
    this.killers = [];
  }

  think(fen, ucis = [], opts = {}) {
    const S = { ...this.S, ...opts };
    const pos = new Position(fen);
    const before = [];
    for (const u of ucis) {
      const m = pos.legal().find(x => pos.uci(x) === u);
      if (!m) break;
      before.push([pos.hash, pos.hash2]);
      pos.make(m);
    }
    pos.hist = [];
    this.before = before.slice(-100);
    this.pos = pos;
    this.nodes = 0;
    this.stop = false;
    this.deadline = Date.now() + S.time;
    this.maxNodes = S.nodes || 0;
    this.Sx = S;
    this.hist.fill(0);
    this.killers = [];
    const legal = pos.legal();
    if (!legal.length) return { uci: null, score: 0, depth: 0, nodes: 0 };
    // A mate in one is always played (every bot would see it), except by the Rookie who sometimes doesn't look
    if (!(S.randomMove > 0.5)) for (const m of legal) {
      pos.make(m);
      const mate = pos.inCheck() && !pos.legal().length;
      pos.unmake();
      if (mate) return { uci: pos.uci(m), score: MATE, depth: 1, nodes: legal.length, pv: [pos.uci(m)] };
    }
    if (S.randomMove && Math.random() < S.randomMove) {
      let pool = legal;
      if (S.checks) {
        const loud = legal.filter(m => { pos.make(m); const c = pos.inCheck(); pos.unmake(); return c || mFlags(m) & F_CAPTURE; });
        if (loud.length && Math.random() < 0.7) pool = loud;
      }
      const m = pool[Math.floor(Math.random() * pool.length)];
      return { uci: pos.uci(m), score: 0, depth: 0, nodes: legal.length, pv: [pos.uci(m)], random: true };
    }
    let best = legal[0], bestScore = -INF, depthDone = 0;
    this.rootNoise = new Map();
    if (S.noise) for (const m of legal) this.rootNoise.set(m, Math.round((Math.random() * 2 - 1) * S.noise));
    for (let d = 1; d <= S.depth; d++) {
      const sc = this.root(d, legal, best);
      if (this.stop && d > 1) break;
      best = this.rootBest; bestScore = sc; depthDone = d;
      if (Math.abs(sc) > MATE - 200) break;
      if (Date.now() > this.deadline - S.time * 0.45) break;      // the next depth won't finish in time
    }
    return { uci: pos.uci(best), score: bestScore, depth: depthDone, nodes: this.nodes, pv: this.pv(best) };
  }

  pv(first) {
    const pos = this.pos, line = [pos.uci(first)];
    pos.make(first);
    let n = 1;
    for (; n < 8; n++) {
      const i = pos.hash & TT_MASK;
      if (this.ttKey[i] !== pos.hash2 || !this.ttMove[i]) break;
      const m = pos.legal().find(x => x === this.ttMove[i]);
      if (!m) break;
      line.push(pos.uci(m));
      pos.make(m);
    }
    for (let k = 0; k < n; k++) pos.unmake();
    return line;
  }

  root(depth, legal, prev) {
    const pos = this.pos;
    let alpha = -INF, beta = INF, best = prev;
    const ordered = legal.slice().sort((a, b) => (b === prev) - (a === prev) || this.order(b, 0) - this.order(a, 0));
    for (const m of ordered) {
      // with noise or a taste for checks, a move a little below the best can still win, so search those exactly too
      const margin = (this.Sx.noise || 0) + 25 * (this.Sx.checks || 0);
      const lo = alpha <= -INF + 1 ? alpha : alpha - margin - 1;
      pos.make(m);
      let sc = -this.search(depth - 1, -beta, -lo, 1, true);
      pos.unmake();
      if (this.stop) break;
      sc += this.rootNoise.get(m) || 0;
      if (this.Sx.checks) { pos.make(m); if (pos.inCheck()) sc += 25 * this.Sx.checks; pos.unmake(); }
      if (sc > alpha) { alpha = sc; best = m; }
    }
    this.rootBest = best;
    return alpha;
  }

  order(m, ply, ttm = 0) {
    if (m === ttm) return 1e7;
    const b = this.pos.b;
    if (mFlags(m) & F_CAPTURE) return 1e6 + VAL[typeOf(b[mTo(m)]) || PAWN] * 10 - VAL[typeOf(b[mFrom(m)])] / 10;
    if (mPromo(m)) return 9e5;
    const k = this.killers[ply];
    if (k && (k[0] === m || k[1] === m)) return 8e5;
    return this.hist[(mFrom(m) << 7) | mTo(m)];
  }

  timeUp() {
    if ((this.nodes & 2047) === 0 && (Date.now() > this.deadline || (this.maxNodes && this.nodes > this.maxNodes))) this.stop = true;
    return this.stop;
  }

  search(depth, alpha, beta, ply, nullOk) {
    const pos = this.pos;
    this.nodes++;
    if (this.timeUp()) return 0;
    if (pos.half >= 100 || pos.repeats(2, this.before)) return 0;
    const check = pos.inCheck();
    if (check) depth++;
    if (depth <= 0) return this.Sx.quiesce ? this.quiesce(alpha, beta, ply) : evaluate(pos, this.Sx);
    const i = pos.hash & TT_MASK;
    let ttm = 0;
    if (this.ttKey[i] === pos.hash2) {
      ttm = this.ttMove[i];
      if (this.ttDepth[i] >= depth) {
        let s = this.ttScore[i];
        if (s > MATE - 500) s -= ply; else if (s < -MATE + 500) s += ply;
        const f = this.ttFlag[i];
        if (f === 0 || (f === 1 && s >= beta) || (f === 2 && s <= alpha)) return s;
      }
    }
    // null move: if passing still beats beta, this line is good enough
    if (nullOk && !check && depth >= 3 && this.hasPieces(pos.turn) && evaluate(pos, this.Sx) >= beta) {
      pos.makeNull();
      const s = -this.search(depth - 3, -beta, -beta + 1, ply + 1, false);
      pos.unmakeNull();
      if (this.stop) return 0;
      if (s >= beta) return beta;
    }
    const moves = pos.gen();
    const keys = moves.map(m => this.order(m, ply, ttm));
    let best = -INF, bestM = 0, legal = 0, a0 = alpha;
    for (let n = 0; n < moves.length; n++) {
      let bi = n;
      for (let j = n + 1; j < moves.length; j++) if (keys[j] > keys[bi]) bi = j;
      const m = moves[bi]; moves[bi] = moves[n]; moves[n] = m; const kk = keys[bi]; keys[bi] = keys[n]; keys[n] = kk;
      if (!pos.make(m)) continue;
      legal++;
      let s;
      const quiet = !(mFlags(m) & F_CAPTURE) && !mPromo(m);
      if (legal > 4 && depth >= 3 && quiet && !check && !pos.inCheck()) {
        s = -this.search(depth - 2, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha) s = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      } else s = -this.search(depth - 1, -beta, -alpha, ply + 1, true);
      pos.unmake();
      if (this.stop) return 0;
      if (s > best) { best = s; bestM = m; }
      if (s > alpha) alpha = s;
      if (alpha >= beta) {
        if (quiet) {
          const k = this.killers[ply] || (this.killers[ply] = [0, 0]);
          if (k[0] !== m) { k[1] = k[0]; k[0] = m; }
          this.hist[(mFrom(m) << 7) | mTo(m)] += depth * depth;
        }
        break;
      }
    }
    if (!legal) return check ? -MATE + ply : 0;
    let store = best;
    if (store > MATE - 500) store += ply; else if (store < -MATE + 500) store -= ply;
    this.ttKey[i] = pos.hash2; this.ttMove[i] = bestM; this.ttScore[i] = Math.max(-32000, Math.min(32000, store));
    this.ttDepth[i] = depth; this.ttFlag[i] = best >= beta ? 1 : best <= a0 ? 2 : 0;
    return best;
  }

  hasPieces(side) {
    const b = this.pos.b;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s];
      if (p && (p & BLACK ? 1 : 0) === side && typeOf(p) > PAWN && typeOf(p) < KING) return true;
    }
    return false;
  }

  quiesce(alpha, beta, ply) {
    const pos = this.pos;
    this.nodes++;
    if (this.timeUp()) return 0;
    const stand = evaluate(pos, this.Sx);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply > 40) return stand;
    const moves = pos.gen([], true);
    const keys = moves.map(m => this.order(m, ply));
    for (let n = 0; n < moves.length; n++) {
      let bi = n;
      for (let j = n + 1; j < moves.length; j++) if (keys[j] > keys[bi]) bi = j;
      const m = moves[bi]; moves[bi] = moves[n]; moves[n] = m; const kk = keys[bi]; keys[bi] = keys[n]; keys[n] = kk;
      // delta pruning: even winning this piece can't lift us to alpha
      if (!mPromo(m) && stand + VAL[typeOf(pos.b[mTo(m)]) || PAWN] + 200 < alpha) continue;
      if (!pos.make(m)) continue;
      const s = -this.quiesce(-beta, -alpha, ply + 1);
      pos.unmake();
      if (this.stop) return 0;
      if (s >= beta) return s;
      if (s > alpha) alpha = s;
    }
    return alpha;
  }
}

export { MATE, VAL, ROOK, QUEEN, KNIGHT, BISHOP };
