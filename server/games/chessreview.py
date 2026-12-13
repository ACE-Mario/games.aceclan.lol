"""Chess Room game reviews (server/games/acechess.py): accuracy, blunders and missed best moves from Stockfish's evals.

Stockfish runs in a browser (hangout/rooms/chessroom/engines.js reviewGame): it scores every position of a finished
game and sends the scores here. This file turns them into the review, the same way for everyone:

  evals   one [cp, best] per position, from the start position to the final one (moves + 1 of them)
          cp    White's score in centipawns (mate is +-10000 minus the moves to mate), or None if unknown
          best  Stockfish's best move there ("e2e4"), "" when the game is over in that position

Win chance and accuracy follow Lichess's published formulas (lichess.org/page/accuracy), so the numbers feel like the
ones on Lichess. A move is an inaccuracy, mistake or blunder when it throws away 10, 20 or 30 points of win chance.
"""
import math
import re

UCI = re.compile(r"^[a-h][1-8][a-h][1-8][qrbn]?$")
MATE = 10000
CLASSES = ((30, "x"), (20, "m"), (10, "i"))       # blunder, mistake, inaccuracy (win-chance points thrown away)


def win_chance(cp):
    """White's chance of winning, 0-100, from White's score in centipawns (Lichess's curve)."""
    cp = max(-1000, min(1000, cp))
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def move_accuracy(loss):
    """How good a move was, 0-100, from the win-chance points it threw away (Lichess's curve)."""
    return max(0.0, min(100.0, 103.1668 * math.exp(-0.04354 * max(0.0, loss)) - 3.1669))


def clean_evals(evals, plies):
    """The browser's evals checked and tidied, or None if they don't fit the game."""
    if not isinstance(evals, list) or len(evals) != plies + 1:
        return None
    out = []
    for e in evals:
        if not isinstance(e, (list, tuple)) or len(e) != 2:
            return None
        cp, best = e
        if cp is not None:
            if isinstance(cp, bool) or not isinstance(cp, (int, float)) or not math.isfinite(cp):
                return None
            cp = int(max(-MATE, min(MATE, cp)))
        best = str(best or "").lower()
        if best and not UCI.match(best):
            return None
        out.append([cp, best])
    return out


def review(moves, fen0, evals):
    """The review of a game: per move [score after it, best move before it, class], and a summary per side.

    class: "b" Stockfish's own move, "i" inaccuracy, "m" mistake, "x" blunder, "" anything else."""
    black_first = str(fen0 or "").split(" ")[1:2] == ["b"]
    plies, side = [], {"w": [], "b": []}
    count = {c: {"i": 0, "m": 0, "x": 0, "best": 0} for c in "wb"}
    last = 0
    for k, uci in enumerate(moves):
        mover = "b" if (k % 2 == 1) != black_first else "w"
        before, after = evals[k][0], evals[k + 1][0]
        best = evals[k][1]
        if before is None:
            before = last
        if after is None:
            after = before
        last = after
        drop = win_chance(before) - win_chance(after)
        loss = max(0.0, drop if mover == "w" else -drop)
        if best and uci == best:
            loss, cls = 0.0, "b"
        else:
            cls = next((c for need, c in CLASSES if loss >= need), "")
            # already lost (or won) either way: a "blunder" from -9 to -12 isn't one
            if cls and abs(before) >= 800 and abs(after) >= 800 and (before > 0) == (after > 0) and abs(before) < MATE - 100:
                cls = ""
        if cls:
            count[mover]["best" if cls == "b" else cls] += 1
        side[mover].append(move_accuracy(loss))
        plies.append([after, best, cls])
    summary = {}
    for c in "wb":
        accs = side[c]
        if accs:
            mean = sum(accs) / len(accs)
            harmonic = len(accs) / sum(1 / max(a, 1.0) for a in accs)
            acc = round((mean + harmonic) / 2, 1)
        else:
            acc = None
        summary[c] = {"acc": acc, "n": len(accs), **count[c]}
    return {"plies": plies, "w": summary["w"], "b": summary["b"]}
