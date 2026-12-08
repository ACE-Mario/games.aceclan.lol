// ACE Chess rules: the board, legal moves, check, mate, draws, SAN and FEN. Written for the Hangout's Chess Room.
// No DOM: the room, the bot worker and the node tests (chessroom/test.mjs) all use this same file.
//
// The board is "0x88": 128 squares, square = rank * 16 + file (a1 = 0, h1 = 7, a8 = 112). A square is off the board
// when (sq & 0x88) != 0, which makes sliding moves cheap to stop at the edge.
// Pieces: 1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen, 6 king; black pieces have 8 added (9 to 14). 0 is empty.
// A move is one integer: from | to << 7 | promotion piece type << 14 | flags << 17.

export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6, BLACK = 8;
export const F_CAPTURE = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;
export const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const LETTERS = " pnbrqk";
const N_STEPS = [33, 31, 18, 14, -33, -31, -18, -14];
const B_STEPS = [17, 15, -17, -15];
const R_STEPS = [16, 1, -16, -1];
const K_STEPS = [17, 16, 15, 1, -1, -15, -16, -17];
// Castling rights lost when a piece leaves or lands on these squares (KQkq = 1 2 4 8)
const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14; CASTLE_MASK[4] = 12;
CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11; CASTLE_MASK[116] = 3;

export const mFrom = m => m & 127;
export const mTo = m => (m >> 7) & 127;
export const mPromo = m => (m >> 14) & 7;
export const mFlags = m => (m >> 17) & 15;
const mk = (from, to, promo = 0, flags = 0) => from | (to << 7) | (promo << 14) | (flags << 17);

export const sqName = sq => "abcdefgh"[sq & 7] + ((sq >> 4) + 1);
export const sqIndex = name => (name.charCodeAt(1) - 49) * 16 + (name.charCodeAt(0) - 97);
export const colorOf = p => (p & BLACK ? 1 : 0);     // 0 white, 1 black
export const typeOf = p => p & 7;

// ---- Zobrist keys (two 32-bit halves, so repetitions and the bot's table rarely mix positions up) -------------------
let seed = 0x9e3779b9;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
const Z = { pc: [], pc2: [], side: rnd(), side2: rnd(), castle: [], castle2: [], ep: [], ep2: [] };
for (let p = 0; p < 16; p++) { Z.pc.push(new Uint32Array(128)); Z.pc2.push(new Uint32Array(128)); for (let s = 0; s < 128; s++) { Z.pc[p][s] = rnd(); Z.pc2[p][s] = rnd(); } }
for (let i = 0; i < 16; i++) { Z.castle.push(rnd()); Z.castle2.push(rnd()); }
for (let i = 0; i < 8; i++) { Z.ep.push(rnd()); Z.ep2.push(rnd()); }

/** A position you can make and unmake moves on. The bot searches with this directly; games use Chess below. */
export class Position {
  constructor(fen = START) { this.load(fen); }

  load(fen) {
    const parts = String(fen).trim().split(/\s+/);
    if (parts.length < 4) throw new Error("Bad FEN");
    const b = this.b = new Int8Array(128);
    this.kings = [-1, -1];
    const rows = parts[0].split("/");
    if (rows.length !== 8) throw new Error("Bad FEN");
    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (/\d/.test(ch)) { f += +ch; continue; }
        const t = LETTERS.indexOf(ch.toLowerCase());
        if (t < 1 || f > 7) throw new Error("Bad FEN");
        const sq = (7 - r) * 16 + f;
        b[sq] = t | (ch === ch.toLowerCase() ? BLACK : 0);
        if (t === KING) this.kings[colorOf(b[sq])] = sq;
        f++;
      }
      if (f !== 8) throw new Error("Bad FEN");
    }
    if (this.kings[0] < 0 || this.kings[1] < 0) throw new Error("Both sides need a king");
    this.turn = parts[1] === "b" ? 1 : 0;
    this.castle = 0;
    if (parts[2] !== "-") for (const ch of parts[2]) this.castle |= { K: 1, Q: 2, k: 4, q: 8 }[ch] || 0;
    // Drop rights the pieces can't have (a rook or king off its square)
    if (b[4] !== KING) this.castle &= ~3;
    if (b[116] !== (KING | BLACK)) this.castle &= ~12;
    if (b[7] !== ROOK) this.castle &= ~1;
    if (b[0] !== ROOK) this.castle &= ~2;
    if (b[119] !== (ROOK | BLACK)) this.castle &= ~4;
    if (b[112] !== (ROOK | BLACK)) this.castle &= ~8;
    this.ep = parts[3] !== "-" ? sqIndex(parts[3]) : -1;
    this.half = +parts[4] || 0;
    this.full = +parts[5] || 1;
    this.hist = [];
    this.rehash();
  }

  rehash() {
    let h = 0, h2 = 0;
    for (let s = 0; s < 128; s++) if (!(s & 0x88) && this.b[s]) { h ^= Z.pc[this.b[s]][s]; h2 ^= Z.pc2[this.b[s]][s]; }
    if (this.turn) { h ^= Z.side; h2 ^= Z.side2; }
    h ^= Z.castle[this.castle]; h2 ^= Z.castle2[this.castle];
    if (this.ep >= 0) { h ^= Z.ep[this.ep & 7]; h2 ^= Z.ep2[this.ep & 7]; }
    this.hash = h >>> 0; this.hash2 = h2 >>> 0;
  }

  fen() {
    let out = "";
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const p = this.b[r * 16 + f];
        if (!p) { empty++; continue; }
        if (empty) { out += empty; empty = 0; }
        const ch = LETTERS[typeOf(p)];
        out += p & BLACK ? ch : ch.toUpperCase();
      }
      if (empty) out += empty;
      if (r) out += "/";
    }
    let c = "";
    if (this.castle & 1) c += "K"; if (this.castle & 2) c += "Q"; if (this.castle & 4) c += "k"; if (this.castle & 8) c += "q";
    return `${out} ${this.turn ? "b" : "w"} ${c || "-"} ${this.ep >= 0 ? sqName(this.ep) : "-"} ${this.half} ${this.full}`;
  }

  /** Is square sq attacked by side `by` (0 white, 1 black)? */
  attacked(sq, by) {
    const b = this.b, add = by ? BLACK : 0;
    // pawns: a white pawn attacks up the board, so look down from sq for it
    const pawn = PAWN | add;
    if (by === 0) { if (!((sq - 15) & 0x88) && b[sq - 15] === pawn) return true; if (!((sq - 17) & 0x88) && b[sq - 17] === pawn) return true; }
    else { if (!((sq + 15) & 0x88) && b[sq + 15] === pawn) return true; if (!((sq + 17) & 0x88) && b[sq + 17] === pawn) return true; }
    const knight = KNIGHT | add, king = KING | add;
    for (const d of N_STEPS) { const t = sq + d; if (!(t & 0x88) && b[t] === knight) return true; }
    for (const d of K_STEPS) { const t = sq + d; if (!(t & 0x88) && b[t] === king) return true; }
    const bishop = BISHOP | add, rook = ROOK | add, queen = QUEEN | add;
    for (const d of B_STEPS) {
      for (let t = sq + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === bishop || p === queen) return true; break; } }
    }
    for (const d of R_STEPS) {
      for (let t = sq + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === rook || p === queen) return true; break; } }
    }
    return false;
  }

  inCheck(side = this.turn) { return this.attacked(this.kings[side], side ^ 1); }

  /** Pseudo-legal moves (may leave the king in check) into out. captures: only captures and queen promotions. */
  gen(out = [], captures = false) {
    const b = this.b, us = this.turn, them = us ^ 1, add = us ? BLACK : 0;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s];
      if (!p || colorOf(p) !== us) continue;
      const t = typeOf(p);
      if (t === PAWN) {
        const up = us ? -16 : 16, startRank = us ? 6 : 1, lastRank = us ? 0 : 7;
        const one = s + up;
        if (!(one & 0x88) && !b[one]) {
          if (one >> 4 === lastRank) { out.push(mk(s, one, QUEEN)); if (!captures) { out.push(mk(s, one, KNIGHT)); out.push(mk(s, one, ROOK)); out.push(mk(s, one, BISHOP)); } }
          else if (!captures) {
            out.push(mk(s, one));
            const two = one + up;
            if (s >> 4 === startRank && !b[two]) out.push(mk(s, two, 0, F_DOUBLE));
          }
        }
        for (const d of [up - 1, up + 1]) {
          const x = s + d;
          if (x & 0x88) continue;
          if (b[x] && colorOf(b[x]) === them) {
            if (x >> 4 === lastRank) { out.push(mk(s, x, QUEEN, F_CAPTURE)); if (!captures) { out.push(mk(s, x, KNIGHT, F_CAPTURE)); out.push(mk(s, x, ROOK, F_CAPTURE)); out.push(mk(s, x, BISHOP, F_CAPTURE)); } }
            else out.push(mk(s, x, 0, F_CAPTURE));
          } else if (x === this.ep) out.push(mk(s, x, 0, F_CAPTURE | F_EP));
        }
        continue;
      }
      if (t === KNIGHT || t === KING) {
        for (const d of t === KNIGHT ? N_STEPS : K_STEPS) {
          const x = s + d;
          if (x & 0x88) continue;
          const q = b[x];
          if (!q) { if (!captures) out.push(mk(s, x)); }
          else if (colorOf(q) === them) out.push(mk(s, x, 0, F_CAPTURE));
        }
        if (t === KING && !captures) {
          const home = us ? 116 : 4;
          if (s === home && !this.attacked(s, them)) {
            if ((this.castle & (us ? 4 : 1)) && !b[s + 1] && !b[s + 2] && b[s + 3] === (ROOK | add) && !this.attacked(s + 1, them) && !this.attacked(s + 2, them))
              out.push(mk(s, s + 2, 0, F_CASTLE));
            if ((this.castle & (us ? 8 : 2)) && !b[s - 1] && !b[s - 2] && !b[s - 3] && b[s - 4] === (ROOK | add) && !this.attacked(s - 1, them) && !this.attacked(s - 2, them))
              out.push(mk(s, s - 2, 0, F_CASTLE));
          }
        }
        continue;
      }
      const steps = t === BISHOP ? B_STEPS : t === ROOK ? R_STEPS : K_STEPS;
      for (const d of steps) {
        for (let x = s + d; !(x & 0x88); x += d) {
          const q = b[x];
          if (!q) { if (!captures) out.push(mk(s, x)); continue; }
          if (colorOf(q) === them) out.push(mk(s, x, 0, F_CAPTURE));
          break;
        }
      }
    }
    return out;
  }

  /** Play a pseudo-legal move. Returns false (and takes it back) if it leaves your own king in check. */
  make(m) {
    const b = this.b, from = mFrom(m), to = mTo(m), fl = mFlags(m), promo = mPromo(m);
    const p = b[from], us = this.turn;
    const undo = { m, cap: b[to], castle: this.castle, ep: this.ep, half: this.half, hash: this.hash, hash2: this.hash2, capSq: to };
    let h = this.hash ^ Z.castle[this.castle], h2 = this.hash2 ^ Z.castle2[this.castle];
    if (this.ep >= 0) { h ^= Z.ep[this.ep & 7]; h2 ^= Z.ep2[this.ep & 7]; }
    if (fl & F_EP) {
      const cs = to + (us ? 16 : -16);
      undo.cap = b[cs]; undo.capSq = cs;
      h ^= Z.pc[b[cs]][cs]; h2 ^= Z.pc2[b[cs]][cs];
      b[cs] = 0;
    } else if (undo.cap) { h ^= Z.pc[undo.cap][to]; h2 ^= Z.pc2[undo.cap][to]; }
    h ^= Z.pc[p][from]; h2 ^= Z.pc2[p][from];
    const np = promo ? promo | (us ? BLACK : 0) : p;
    b[to] = np; b[from] = 0;
    h ^= Z.pc[np][to]; h2 ^= Z.pc2[np][to];
    if (fl & F_CASTLE) {
      const rf = to > from ? to + 1 : to - 2, rt = to > from ? to - 1 : to + 1, r = b[rf];
      b[rt] = r; b[rf] = 0;
      h ^= Z.pc[r][rf] ^ Z.pc[r][rt]; h2 ^= Z.pc2[r][rf] ^ Z.pc2[r][rt];
    }
    if (typeOf(p) === KING) this.kings[us] = to;
    this.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
    h ^= Z.castle[this.castle]; h2 ^= Z.castle2[this.castle];
    this.ep = fl & F_DOUBLE ? (from + to) >> 1 : -1;
    if (this.ep >= 0) { h ^= Z.ep[this.ep & 7]; h2 ^= Z.ep2[this.ep & 7]; }
    this.half = typeOf(p) === PAWN || undo.cap ? 0 : this.half + 1;
    if (us) this.full++;
    this.turn ^= 1;
    h ^= Z.side; h2 ^= Z.side2;
    this.hash = h >>> 0; this.hash2 = h2 >>> 0;
    this.hist.push(undo);
    if (this.attacked(this.kings[us], us ^ 1)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const u = this.hist.pop();
    const b = this.b, m = u.m, from = mFrom(m), to = mTo(m), fl = mFlags(m);
    this.turn ^= 1;
    const us = this.turn;
    let p = b[to];
    if (mPromo(m)) p = PAWN | (us ? BLACK : 0);
    b[from] = p; b[to] = 0;
    if (u.cap) b[u.capSq] = u.cap;
    if (fl & F_CASTLE) {
      const rf = to > from ? to + 1 : to - 2, rt = to > from ? to - 1 : to + 1;
      b[rf] = b[rt]; b[rt] = 0;
    }
    if (typeOf(p) === KING) this.kings[us] = from;
    this.castle = u.castle; this.ep = u.ep; this.half = u.half; this.hash = u.hash; this.hash2 = u.hash2;
    if (us) this.full--;
  }

  /** A pass, for the bot's null-move search. */
  makeNull() {
    this.hist.push({ m: 0, cap: 0, castle: this.castle, ep: this.ep, half: this.half, hash: this.hash, hash2: this.hash2, nul: true });
    let h = this.hash ^ Z.side, h2 = this.hash2 ^ Z.side2;
    if (this.ep >= 0) { h ^= Z.ep[this.ep & 7]; h2 ^= Z.ep2[this.ep & 7]; }
    this.ep = -1; this.turn ^= 1; this.hash = h >>> 0; this.hash2 = h2 >>> 0;
  }
  unmakeNull() { const u = this.hist.pop(); this.turn ^= 1; this.ep = u.ep; this.hash = u.hash; this.hash2 = u.hash2; }

  legal() {
    const out = [];
    for (const m of this.gen()) if (this.make(m)) { this.unmake(); out.push(m); }
    return out;
  }

  /** Has this exact position been seen n times (counting now), going back to the last pawn move or capture? */
  repeats(n = 3, before = []) {
    let c = 1;
    const all = before.concat(this.hist.map(u => [u.hash, u.hash2]));
    for (let i = all.length - 2, k = 2; i >= 0 && k <= this.half; i -= 2, k += 2) {
      if (all[i][0] === this.hash && all[i][1] === this.hash2 && ++c >= n) return true;
    }
    return false;
  }

  /** Not enough pieces left for anyone to mate (K v K, K+minor v K, bishops all on one colour). */
  noMaterial() {
    let minors = 0, bishops = [0, 0];
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const t = typeOf(this.b[s]);
      if (!t || t === KING) continue;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      minors++;
      if (t === BISHOP) bishops[((s >> 4) + (s & 7)) & 1]++;
      else bishops = null;
      if (!bishops && minors > 1) return false;
    }
    if (minors <= 1) return true;
    return !!bishops && (bishops[0] === 0 || bishops[1] === 0);
  }

  uci(m) { return sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? LETTERS[mPromo(m)] : ""); }
}

/** A game: legal moves by name, SAN, history, results and PGN. */
export class Chess {
  constructor(fen = START) {
    this.pos = new Position(fen);
    this.startFen = this.pos.fen();
    this.sans = [];
    this.ucis = [];
  }
  fen() { return this.pos.fen(); }
  turn() { return this.pos.turn ? "b" : "w"; }
  inCheck() { return this.pos.inCheck(); }

  /** The legal moves: [{uci, san, from, to, promo, capture, castle, piece}] */
  moves() {
    const ms = this.pos.legal();
    return ms.map(m => ({ uci: this.pos.uci(m), san: this.san(m, ms), from: sqName(mFrom(m)), to: sqName(mTo(m)),
      promo: mPromo(m) ? LETTERS[mPromo(m)] : null, capture: !!(mFlags(m) & F_CAPTURE), castle: !!(mFlags(m) & F_CASTLE),
      piece: LETTERS[typeOf(this.pos.b[mFrom(m)])], m }));
  }

  san(m, legal = this.pos.legal()) {
    const p = this.pos, from = mFrom(m), to = mTo(m), fl = mFlags(m), t = typeOf(p.b[from]);
    let s;
    if (fl & F_CASTLE) s = to > from ? "O-O" : "O-O-O";
    else {
      s = "";
      if (t === PAWN) { if (fl & F_CAPTURE) s = "abcdefgh"[from & 7]; }
      else {
        s = LETTERS[t].toUpperCase();
        const twins = legal.filter(o => o !== m && mTo(o) === to && typeOf(p.b[mFrom(o)]) === t);
        if (twins.length) {
          const sameFile = twins.some(o => (mFrom(o) & 7) === (from & 7)), sameRank = twins.some(o => (mFrom(o) >> 4) === (from >> 4));
          if (!sameFile) s += "abcdefgh"[from & 7];
          else if (!sameRank) s += (from >> 4) + 1;
          else s += sqName(from);
        }
      }
      if (fl & F_CAPTURE) s += "x";
      s += sqName(to);
      if (mPromo(m)) s += "=" + LETTERS[mPromo(m)].toUpperCase();
    }
    p.make(m);
    if (p.inCheck()) s += p.legal().length ? "+" : "#";
    p.unmake();
    return s;
  }

  /** Find a legal move from "e2e4", "e7e8q" or SAN ("Nf3", "exd5", "O-O", "e8=Q+"). */
  find(text) {
    const want = String(text || "").trim();
    const legal = this.pos.legal();
    const u = want.toLowerCase();
    for (const m of legal) if (this.pos.uci(m) === u) return m;
    const clean = want.replace(/[+#!?]+$/, "").replace(/^0-0-0$/, "O-O-O").replace(/^0-0$/, "O-O");
    for (const m of legal) if (this.san(m, legal).replace(/[+#]$/, "") === clean) return m;
    return 0;
  }

  /** Play a move (uci or SAN). Returns its SAN, or null if it isn't legal. */
  move(text) {
    const m = typeof text === "number" ? text : this.find(text);
    if (!m) return null;
    const san = this.san(m);
    const uci = this.pos.uci(m);
    if (!this.pos.make(m)) return null;
    this.sans.push(san); this.ucis.push(uci);
    return san;
  }

  undo() {
    if (!this.pos.hist.length) return null;
    this.pos.unmake();
    this.ucis.pop();
    return this.sans.pop();
  }

  /** { over, result ("1-0", "0-1", "1/2-1/2" or null), reason } */
  status() {
    const p = this.pos;
    if (!p.legal().length) {
      if (p.inCheck()) return { over: true, result: p.turn ? "1-0" : "0-1", reason: "checkmate" };
      return { over: true, result: "1/2-1/2", reason: "stalemate" };
    }
    if (p.noMaterial()) return { over: true, result: "1/2-1/2", reason: "material" };
    if (p.half >= 100) return { over: true, result: "1/2-1/2", reason: "fifty" };
    if (p.repeats(3)) return { over: true, result: "1/2-1/2", reason: "repetition" };
    return { over: false, result: null, reason: null };
  }

  /** The board as 8 rows from rank 8 down: [{type: "p", color: "w", square: "e2"} | null] */
  board() {
    const rows = [];
    for (let r = 7; r >= 0; r--) {
      const row = [];
      for (let f = 0; f < 8; f++) {
        const p = this.pos.b[r * 16 + f];
        row.push(p ? { type: LETTERS[typeOf(p)], color: p & BLACK ? "b" : "w", square: sqName(r * 16 + f) } : null);
      }
      rows.push(row);
    }
    return rows;
  }

  pgn(headers = {}) {
    const h = { Event: "ACE Hangout Chess Room", Site: "games.aceclan.lol", Date: new Date().toISOString().slice(0, 10).replace(/-/g, "."), ...headers };
    if (this.startFen !== START) { h.SetUp = "1"; h.FEN = this.startFen; }
    let out = Object.entries(h).map(([k, v]) => `[${k} "${String(v).replace(/"/g, "'")}"]`).join("\n") + "\n\n";
    const black = this.startFen.split(" ")[1] === "b";
    let n = +this.startFen.split(" ")[5] || 1, line = "";
    this.sans.forEach((s, i) => {
      const blackMove = (i + (black ? 1 : 0)) % 2 === 1;
      if (!blackMove) line += `${n}. `;
      else if (i === 0) line += `${n}... `;
      line += s + " ";
      if (blackMove) n++;
    });
    return out + (line + (h.Result || "*")).trim() + "\n";
  }
}

/** Play out a list of uci moves from a start FEN. Returns the game, or null if a move is illegal. */
export function replay(fen, ucis) {
  const g = new Chess(fen || START);
  for (const u of ucis || []) if (!g.move(u)) return null;
  return g;
}
