"""Chess rules for the server (the Hangout's Chess Room, acechess.py): is a move legal, and is the game over.

The same 0x88 board as hangout/rooms/chessroom/rules.js (the browser's copy), kept small: the server only checks
moves people send and spots the end of a game. Squares are rank * 16 + file (a1 = 0, h8 = 119).
Pieces are "PNBRQK" for white and "pnbrqk" for black; "" is empty.
"""
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"

N_STEPS = (33, 31, 18, 14, -33, -31, -18, -14)
B_STEPS = (17, 15, -17, -15)
R_STEPS = (16, 1, -16, -1)
K_STEPS = B_STEPS + R_STEPS
CASTLE_LOST = {0: "Q", 7: "K", 4: "KQ", 112: "q", 119: "k", 116: "kq"}


def sq_name(sq):
    return "abcdefgh"[sq & 7] + str((sq >> 4) + 1)


def sq_index(name):
    return (ord(name[1]) - 49) * 16 + ord(name[0]) - 97


def white(p):
    return p.isupper()


class Board:
    def __init__(self, fen=START):
        parts = str(fen).split()
        if len(parts) < 4:
            raise ValueError("bad fen")
        self.b = [""] * 128
        rows = parts[0].split("/")
        if len(rows) != 8:
            raise ValueError("bad fen")
        for r, row in enumerate(rows):
            f = 0
            for ch in row:
                if ch.isdigit():
                    f += int(ch)
                    continue
                if ch.lower() not in "pnbrqk" or f > 7:
                    raise ValueError("bad fen")
                self.b[(7 - r) * 16 + f] = ch
                f += 1
            if f != 8:
                raise ValueError("bad fen")
        if self.b.count("K") != 1 or self.b.count("k") != 1:
            raise ValueError("each side needs one king")
        self.turn = "b" if parts[1] == "b" else "w"
        self.castle = "".join(c for c in "KQkq" if c in parts[2])
        self.ep = sq_index(parts[3]) if parts[3] != "-" else -1
        self.half = int(parts[4]) if len(parts) > 4 and parts[4].isdigit() else 0
        self.full = int(parts[5]) if len(parts) > 5 and parts[5].isdigit() else 1
        self.seen = [self.key()]

    def key(self):
        return ("".join(p or "." for p in self.b), self.turn, self.castle, self.ep)

    def fen(self):
        rows = []
        for r in range(7, -1, -1):
            row, empty = "", 0
            for f in range(8):
                p = self.b[r * 16 + f]
                if not p:
                    empty += 1
                    continue
                if empty:
                    row += str(empty)
                    empty = 0
                row += p
            rows.append(row + (str(empty) if empty else ""))
        ep = sq_name(self.ep) if self.ep >= 0 else "-"
        return f"{'/'.join(rows)} {self.turn} {self.castle or '-'} {ep} {self.half} {self.full}"

    def king(self, side):
        return self.b.index("K" if side == "w" else "k")

    def attacked(self, sq, by):
        b = self.b
        up = by == "w"
        pawn, knight, king = ("P", "N", "K") if up else ("p", "n", "k")
        bq, rq = (("B", "Q"), ("R", "Q")) if up else (("b", "q"), ("r", "q"))
        for d in ((-15, -17) if up else (15, 17)):
            t = sq + d
            if not t & 0x88 and b[t] == pawn:
                return True
        for d in N_STEPS:
            t = sq + d
            if not t & 0x88 and b[t] == knight:
                return True
        for d in K_STEPS:
            t = sq + d
            if not t & 0x88 and b[t] == king:
                return True
        for steps, hits in ((B_STEPS, bq), (R_STEPS, rq)):
            for d in steps:
                t = sq + d
                while not t & 0x88:
                    if b[t]:
                        if b[t] in hits:
                            return True
                        break
                    t += d
        return False

    def in_check(self, side=None):
        side = side or self.turn
        return self.attacked(self.king(side), "b" if side == "w" else "w")

    def pseudo(self):
        """Moves as (from, to, promotion letter or "") that may leave the king in check."""
        b, us = self.b, self.turn
        them = "b" if us == "w" else "w"
        mine = (lambda p: p.isupper()) if us == "w" else (lambda p: p.islower())
        out = []
        for s in range(128):
            if s & 0x88 or not b[s] or not mine(b[s]):
                continue
            t = b[s].lower()
            if t == "p":
                up, start, last = (16, 1, 7) if us == "w" else (-16, 6, 0)
                one = s + up
                promos = "qrbn" if (one >> 4) == last else ""
                if not one & 0x88 and not b[one]:
                    out += [(s, one, q) for q in promos] if promos else [(s, one, "")]
                    if not promos and (s >> 4) == start and not b[one + up]:
                        out.append((s, one + up, ""))
                for x in (one - 1, one + 1):
                    if x & 0x88:
                        continue
                    if (b[x] and not mine(b[x])) or x == self.ep:
                        out += [(s, x, q) for q in promos] if promos else [(s, x, "")]
            elif t in "nk":
                for d in (N_STEPS if t == "n" else K_STEPS):
                    x = s + d
                    if not x & 0x88 and (not b[x] or not mine(b[x])):
                        out.append((s, x, ""))
                if t == "k" and s == (4 if us == "w" else 116) and not self.attacked(s, them):
                    k, q, rook = ("K", "Q", "R") if us == "w" else ("k", "q", "r")
                    if (k in self.castle and not b[s + 1] and not b[s + 2] and b[s + 3] == rook
                            and not self.attacked(s + 1, them) and not self.attacked(s + 2, them)):
                        out.append((s, s + 2, ""))
                    if (q in self.castle and not b[s - 1] and not b[s - 2] and not b[s - 3] and b[s - 4] == rook
                            and not self.attacked(s - 1, them) and not self.attacked(s - 2, them)):
                        out.append((s, s - 2, ""))
            else:
                steps = B_STEPS if t == "b" else R_STEPS if t == "r" else K_STEPS
                for d in steps:
                    x = s + d
                    while not x & 0x88:
                        if b[x]:
                            if not mine(b[x]):
                                out.append((s, x, ""))
                            break
                        out.append((s, x, ""))
                        x += d
        return out

    def _apply(self, mv):
        """Play a move without checking it. Returns what's needed to take it back."""
        s, x, promo = mv
        b = self.b
        p = b[s]
        undo = (list(b), self.turn, self.castle, self.ep, self.half, self.full)
        capture = bool(b[x])
        if p.lower() == "p" and x == self.ep:
            b[x + (-16 if self.turn == "w" else 16)] = ""
            capture = True
        b[x] = (promo.upper() if self.turn == "w" else promo) if promo else p
        b[s] = ""
        if p.lower() == "k" and abs(x - s) == 2:
            rf, rt = (x + 1, x - 1) if x > s else (x - 2, x + 1)
            b[rt], b[rf] = b[rf], ""
        for sq in (s, x):
            for c in CASTLE_LOST.get(sq, ""):
                self.castle = self.castle.replace(c, "")
        self.ep = (s + x) // 2 if p.lower() == "p" and abs(x - s) == 32 else -1
        self.half = 0 if p.lower() == "p" or capture else self.half + 1
        if self.turn == "b":
            self.full += 1
        self.turn = "b" if self.turn == "w" else "w"
        return undo

    def _undo(self, undo):
        self.b, self.turn, self.castle, self.ep, self.half, self.full = undo

    def legal(self):
        out = []
        for mv in self.pseudo():
            undo = self._apply(mv)
            if not self.in_check("b" if self.turn == "w" else "w"):
                out.append(mv)
            self._undo(undo)
        return out

    @staticmethod
    def uci(mv):
        return sq_name(mv[0]) + sq_name(mv[1]) + mv[2]

    def legal_ucis(self):
        return {self.uci(m) for m in self.legal()}

    def push(self, uci):
        """Play a move given as "e2e4" / "e7e8q". Returns False (and changes nothing) if it isn't legal."""
        uci = str(uci or "").lower()
        for mv in self.legal():
            if self.uci(mv) == uci:
                self._apply(mv)
                self.seen.append(self.key())
                return True
        return False

    def no_material(self):
        minors, colours = 0, set()
        for s in range(128):
            if s & 0x88 or not self.b[s]:
                continue
            t = self.b[s].lower()
            if t in "prq":
                return False
            if t in "nb":
                minors += 1
                colours.add(((s >> 4) + (s & 7)) % 2 if t == "b" else "n")
        if minors <= 1:
            return True
        return "n" not in colours and len(colours) == 1

    def status(self):
        """(result, reason): ("1-0" | "0-1" | "1/2-1/2", "checkmate" | ...) or (None, None) while the game goes on."""
        if not self.legal():
            if self.in_check():
                return ("0-1" if self.turn == "w" else "1-0"), "checkmate"
            return "1/2-1/2", "stalemate"
        if self.no_material():
            return "1/2-1/2", "material"
        if self.half >= 100:
            return "1/2-1/2", "fifty"
        if self.seen.count(self.key()) >= 3:
            return "1/2-1/2", "repetition"
        return None, None

    def can_mate(self, side):
        """Could this side still mate at all (for a flag fall: no mating material means a draw)?"""
        pieces = [p.lower() for p in self.b if p and (p.isupper() == (side == "w")) and p.lower() != "k"]
        if any(p in "prq" for p in pieces):
            return True
        return len(pieces) >= 2


def replay(fen, ucis):
    """The board after these moves, or None if one isn't legal."""
    try:
        bd = Board(fen or START)
    except (ValueError, IndexError):
        return None
    for u in ucis:
        if not bd.push(u):
            return None
    return bd
