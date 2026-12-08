"""Build the numbered ACE Cryptic puzzles from the clue bank.

    python cryptic/tools/build_puzzles.py            # writes cryptic/puzzles.json
    python cryptic/tools/build_puzzles.py --add 10   # keeps every published puzzle, adds 10 new ones

With --add, published puzzles are never touched (their saved progress and finish times are tied
to their exact grid), and new puzzles only use answers no published puzzle has used, favouring
the hand-picked ones in best.txt.

Each puzzle is a 13 by 13 grid of crossing answers, packed as tightly as the bank allows. The
build is seeded, so it gives the same puzzles every time unless the bank changes. Words are
spread across puzzles: one is only used again once every other word has had a go, and never
in two puzzles close together. Puzzles that are already published keep their place: new clues
only change puzzles past the last one in puzzles.json unless you pass --rebuild.
"""
import json
import multiprocessing
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from clues import load  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "puzzles.json")
SIZE = 13
TRIES = 1200          # layouts tried per puzzle; the best one is kept
MIN_WORDS = 16
GAP = 12              # a word can't come back within this many puzzles


class Grid:
    def __init__(self, n):
        self.n = n
        self.cells = [[None] * n for _ in range(n)]
        self.words = []          # (word, row, col, dir)
        self.used_dirs = {}      # (r, c) -> set of dirs that pass through
        self.where = {}          # letter -> squares holding it

    def letter(self, r, c):
        if 0 <= r < self.n and 0 <= c < self.n:
            return self.cells[r][c]
        return None

    def fits(self, word, r, c, d):
        """Number of crossings if the word fits at (r, c) going d ("a" or "d"), else -1."""
        dr, dc = (0, 1) if d == "a" else (1, 0)
        n = self.n
        end_r, end_c = r + dr * (len(word) - 1), c + dc * (len(word) - 1)
        if r < 0 or c < 0 or end_r >= n or end_c >= n:
            return -1
        if self.letter(r - dr, c - dc) or self.letter(end_r + dr, end_c + dc):
            return -1
        cross = 0
        for i, ch in enumerate(word):
            rr, cc = r + dr * i, c + dc * i
            have = self.cells[rr][cc]
            if have:
                if have != ch or d in self.used_dirs.get((rr, cc), ()):
                    return -1
                cross += 1
            else:
                # a new letter must not touch letters beside it (that would make stray words)
                if self.letter(rr + dc, cc + dr) or self.letter(rr - dc, cc - dr):
                    return -1
        if cross == len(word):
            return -1
        return cross

    def place(self, word, r, c, d):
        dr, dc = (0, 1) if d == "a" else (1, 0)
        for i, ch in enumerate(word):
            rr, cc = r + dr * i, c + dc * i
            if not self.cells[rr][cc]:
                self.where.setdefault(ch, []).append((rr, cc))
            self.cells[rr][cc] = ch
            self.used_dirs.setdefault((rr, cc), set()).add(d)
        self.words.append((word, r, c, d))


BEST = set()          # hand-picked answers (best.txt): placed first when --add builds


def load_best():
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "best.txt")
    with open(path, encoding="utf-8") as f:
        return {w for line in f if not line.startswith("#") for w in line.split()}


def layout(pool, rng):
    g = Grid(SIZE)
    longs = [w for w in pool if 8 <= len(w) <= SIZE]
    first = rng.choice(longs or pool)
    if rng.random() < .5:
        g.place(first, SIZE // 2 - rng.randint(0, 2) * 2, (SIZE - len(first)) // 2, "a")
    else:
        g.place(first, (SIZE - len(first)) // 2, SIZE // 2 - rng.randint(0, 2) * 2, "d")
    have = {first}
    stale = 0
    order = rng.sample(pool, min(len(pool), 320))
    order.sort(key=lambda w: -len(w) - (4 if w in BEST else 0) + rng.random() * 6)
    while stale < 2 and len(g.words) < 40:
        placed = False
        for w in order:
            if w in have:
                continue
            best = None
            for i, wc in enumerate(w):
                for (r, c) in g.where.get(wc, ()):
                    for d in "ad":
                        sr, sc = (r, c - i) if d == "a" else (r - i, c)
                        x = g.fits(w, sr, sc, d)
                        if x > 0:
                            score = x * 3 + len(w) * .25 + rng.random()
                            if not best or score > best[0]:
                                best = (score, sr, sc, d)
            if best:
                g.place(w, best[1], best[2], best[3])
                have.add(w)
                placed = True
        stale = 0 if placed else stale + 1
    return g


def rate(g):
    filled = sum(1 for row in g.cells for ch in row if ch)
    crossed = sum(1 for k, v in g.used_dirs.items() if len(v) == 2)
    best = sum(1 for w, *_ in g.words if w in BEST)
    return len(g.words) * 4 + filled * .5 + crossed * 2 + best * 3


def _try(args):
    pool, seed, best = args
    BEST.clear()
    BEST.update(best)
    g = layout(pool, random.Random(seed))
    return g, rate(g)


def number(g, bank_by_word):
    starts = {}
    for word, r, c, d in g.words:
        starts.setdefault((r, c), []).append((word, d))
    entries, num = [], 0
    for r in range(SIZE):
        for c in range(SIZE):
            if (r, c) in starts:
                num += 1
                for word, d in sorted(starts[(r, c)], key=lambda x: x[1]):
                    clue = bank_by_word[word]
                    entries.append({"num": num, "dir": d, "row": r, "col": c, "answer": word,
                                    "clue": clue["clue"], "enum": clue["enum"], "how": clue["how"]})
    return entries


def build(bank, count, seed=2026):
    by_word = {c["word"]: c for c in bank}
    words = [c["word"] for c in bank if 3 <= len(c["word"]) <= SIZE]
    uses = {w: 0 for w in words}
    last = {w: -999 for w in words}
    puzzles = []
    for p in range(count):
        rng = random.Random(seed * 1000 + p)
        low = min(uses.values())
        pool = [w for w in words if uses[w] <= low + (1 if p % 2 else 0) and p - last[w] > GAP]
        if len(pool) < 120:
            pool = [w for w in words if p - last[w] > GAP]
        seeds = [(pool, rng.random(), BEST) for _ in range(TRIES)]
        with multiprocessing.Pool() as workers:
            tried = workers.map(_try, seeds, chunksize=20)
        best, best_score = None, -1
        for g, s in tried:
            if len(g.words) >= MIN_WORDS and s > best_score:
                best, best_score = g, s
        if not best:
            print(f"puzzle {p + 1}: couldn't reach {MIN_WORDS} words, stopping")
            break
        for word, *_ in best.words:
            uses[word] += 1
            last[word] = p
        cells = ["".join(ch or "." for ch in row) for row in best.cells]
        entries = number(best, by_word)
        puzzles.append({"no": p + 1, "size": SIZE, "grid": cells, "entries": entries})
        filled = sum(row.count(".") for row in cells)
        print(f"puzzle {p + 1}: {len(entries)} clues, {SIZE * SIZE - filled} squares, "
              f"{sum(1 for v in best.used_dirs.values() if len(v) == 2)} crossings")
    return puzzles


def add(bank, count, published, seed=2026):
    """New puzzles after the published ones, each answer used once across all puzzles."""
    by_word = {c["word"]: c for c in bank}
    used = {e["answer"] for p in published for e in p["entries"]}
    free = [c["word"] for c in bank if 3 <= len(c["word"]) <= SIZE and c["word"] not in used]
    out = []
    for k in range(count):
        no = len(published) + k + 1
        rng = random.Random(seed * 1000 + no)
        seeds = [(free, rng.random(), BEST) for _ in range(TRIES)]
        with multiprocessing.Pool() as workers:
            tried = workers.map(_try, seeds, chunksize=20)
        good = [(s, g) for g, s in tried if len(g.words) >= MIN_WORDS]
        if not good:
            print(f"puzzle {no}: couldn't reach {MIN_WORDS} words, stopping")
            break
        best = max(good, key=lambda x: x[0])[1]
        words = {w for w, *_ in best.words}
        free = [w for w in free if w not in words]
        cells = ["".join(ch or "." for ch in row) for row in best.cells]
        out.append({"no": no, "size": SIZE, "grid": cells, "entries": number(best, by_word)})
        print(f"puzzle {no}: {len(words)} clues, {sum(1 for w in words if w in BEST)} hand-picked, {len(free)} answers left")
    return out


if __name__ == "__main__":
    bank, problems = load()
    if problems:
        sys.exit("Fix the clue bank first.")
    if "--add" in sys.argv:
        BEST.update(load_best())
        n = int(sys.argv[sys.argv.index("--add") + 1])
        with open(OUT, encoding="utf-8") as f:
            published = json.load(f)["puzzles"]
        new = add(bank, n, published)
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump({"puzzles": published + new}, f, separators=(",", ":"))
        print(f"wrote {len(published) + len(new)} puzzles ({len(new)} new) to {OUT}")
        sys.exit(0)
    count = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 50
    puzzles = build(bank, count)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"puzzles": puzzles}, f, separators=(",", ":"))
    print(f"wrote {len(puzzles)} puzzles to {OUT}")
