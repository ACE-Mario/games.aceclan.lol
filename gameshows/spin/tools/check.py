"""Check spin/puzzles.txt: every phrase fits the board, no repeats, enough short ones for toss-ups.
Run from the repo root: python spin/tools/check.py"""
import collections
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "..", "server"))
from games.spin import PUZZLES, layout, load_bank  # noqa: E402

bank = load_bank()
kept = {p["phrase"] for p in bank}
bad = []
with open(PUZZLES, encoding="utf-8") as f:
    for n, line in enumerate(f, 1):
        line = line.strip()
        if line and not line.startswith("#") and " ".join(line.upper().split()) not in kept:
            bad.append(f"line {n}: {line} (doesn't fit, too short or has odd characters)")
dupes = [p for p, c in collections.Counter(p["phrase"] for p in bank).items() if c > 1]
cats = collections.Counter((p["pack"], p["cat"]) for p in bank)
short = sum(1 for p in bank if len(layout(p["phrase"])) <= 2 and len(p["phrase"]) <= 22)
for (pack, cat), c in sorted(cats.items()):
    print(f"  {pack:8} {cat:24} {c}")
print(f"{len(bank)} puzzles, {short} short enough for toss-ups and bonus rounds.")
for b in bad:
    print("SKIPPED", b)
for d in dupes:
    print("TWICE", d)
sys.exit(1 if bad or dupes else 0)
