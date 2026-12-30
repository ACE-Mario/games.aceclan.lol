"""ACE Dice perfect play: the Coach, the perfect bots and the end-of-game review all ask this file.

How it works. tools/dice_solver/solve.c worked out, once, how many points perfect play still scores on average
from the start of any turn (which boxes are filled, the top-half total so far, and whether the ACE box holds 50).
That table ships as dice_table.bin.gz next to this file (about 650 KB, loaded the first time it's needed). The
empty card is worth 254.59: the best average anyone can get in the long run.

Inside one turn this file does the rest live, in a few milliseconds:
  * last roll: every box's value = its score now + what the card is worth afterwards (from the table)
  * one or two rolls left: every way of holding dice is worth the average of the best you can do after rolling
    the rest, worked backwards from the last roll.
So for the dice in front of you, every hold and every box gets an "expected final points from here" number, and
the gap between your pick and the best pick is the points you left on the table.

Everything here plays for the highest average score (solo optimal). In a race against other players that's
almost always the right call too, but late in a close game a gamble can be worth more than the average says.
"""
import array
import gzip
import itertools
import math
import os
import sys
import threading
from collections import Counter
from functools import lru_cache

from . import dice as rules       # the one copy of the scoring rules (choices(), raw_score(), bonuses)

TABLE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dice_table.bin.gz")
ACE_INDEX = rules.CATS.index("ace")
_table = None
_table_lock = threading.Lock()


def _load():
    """The perfect-play table: uint16 points x 100, index (mask * 64 + up) * 2 + y (see solve.c)."""
    global _table
    if _table is None:
        with _table_lock:
            if _table is None:
                t = array.array("H")
                with gzip.open(TABLE, "rb") as f:
                    t.frombytes(f.read())
                if sys.byteorder != "little":
                    t.byteswap()
                _table = t
    return _table


def state_of(card):
    """(mask, up, y) for a scorecard dict: filled boxes, top total capped at 63, ACE box holds 50."""
    mask = 0
    for i, k in enumerate(rules.CATS):
        if card.get(k) is not None:
            mask |= 1 << i
    up = min(63, sum(card.get(k) or 0 for k in rules.UPPER))
    return mask, up, int(card.get("ace") == 50)


def future(mask, up, y):
    """Average points perfect play still scores from the start of a turn in this state (bonus included)."""
    if mask == (1 << len(rules.CATS)) - 1:
        return 0.0
    return _load()[(mask * 64 + up) * 2 + y] / 100.0


# ---- Dice bookkeeping: every hold ("keep") and every roll, as sorted tuples --------------------------
KEEPS = [k for n in range(6) for k in itertools.combinations_with_replacement(range(1, 7), n)]   # 462
ROLLS = [k for k in KEEPS if len(k) == 5]                                                       # 252


def _outcomes(n):
    out = []
    for combo in itertools.combinations_with_replacement(range(1, 7), n):
        ways = math.factorial(n)
        for c in Counter(combo).values():
            ways //= math.factorial(c)
        out.append((combo, ways / 6 ** n))
    return out


_OUT = {n: _outcomes(n) for n in range(6)}
# keep -> [(roll it can become, chance)]
GROW = {k: [(tuple(sorted(k + o)), p) for o, p in _OUT[5 - len(k)]] for k in KEEPS}
# roll -> every keep you can pick from it
SUBS = {r: sorted({tuple(sorted(d for i, d in enumerate(r) if m >> i & 1)) for m in range(32)}) for r in ROLLS}


def _card_from_state(mask, up, y):
    """A stand-in scorecard with the same rules state, for rules.choices() (only filled/empty + ACE 50 matter)."""
    card = {}
    for i, k in enumerate(rules.CATS):
        card[k] = (0 if mask >> i & 1 else None)
    if y:
        card["ace"] = 50
    return card


def _box_values(mask, up, y, roll):
    """{box: points now + extras + future value} for every box this roll may legally go in."""
    card = _card_from_state(mask, up, y)
    five = len(set(roll)) == 1
    extra = rules.ACE_BONUS if five and y else 0
    out = {}
    for cat, pts in rules.choices(card, list(roll)).items():
        i = rules.CATS.index(cat)
        nup, bonus = up, 0
        if cat in rules.UPPER:
            nup = min(63, up + pts)
            if up < rules.BONUS_AT <= up + pts:
                bonus = rules.BONUS
        ny = 1 if (y or (cat == "ace" and pts == 50)) else 0
        out[cat] = pts + extra + bonus + future(mask | 1 << i, nup, ny)
    return out


@lru_cache(maxsize=96)
def _turn(mask, up, y):
    """The whole turn worked backwards. Returns (E, EK): E[L][roll] = best value holding `roll` with L rolls left
    (L=0: must score), EK[L][keep] = value of holding `keep` and rolling the rest with L rolls left after it."""
    E = [{r: max(_box_values(mask, up, y, r).values()) for r in ROLLS}]
    EK = []
    for level in range(2):
        ek = {k: sum(p * E[level][r] for r, p in GROW[k]) for k in KEEPS}
        EK.append(ek)
        E.append({r: max(ek[k] for k in SUBS[r]) for r in ROLLS})
    return E, EK


def advise(card, dice, rolls_left):
    """Every option for these dice, valued in expected final points from the start of this turn's card.

    Returns {"best": {"kind": "score", "cat": c} | {"kind": "hold", "keep": [..]},
             "bestValue": v, "boxes": {cat: v}, "holds": [{"keep": [..], "value": v}, ...best first, top 6]}.
    A hold of all five dice isn't offered (the game won't roll nothing): stopping is the "score" option."""
    mask, up, y = state_of(card)
    roll = tuple(sorted(dice))
    boxes = _box_values(mask, up, y, roll)
    holds = []
    if rolls_left > 0:
        E, EK = _turn(mask, up, y)
        ek = EK[rolls_left - 1]
        holds = sorted(({"keep": list(k), "value": ek[k]} for k in SUBS[roll] if len(k) < 5),
                       key=lambda h: -h["value"])[:6]
    cat = max(boxes, key=lambda c: boxes[c])
    best = {"kind": "score", "cat": cat}
    best_v = boxes[cat]
    if holds and holds[0]["value"] > best_v + 1e-9:
        best, best_v = {"kind": "hold", "keep": holds[0]["keep"]}, holds[0]["value"]
    return {"best": best, "bestValue": best_v, "boxes": boxes, "holds": holds}


def hold_value(card, dice, rolls_left, keep):
    """Value of holding `keep` (sorted list of faces) and rolling the rest, with rolls_left rolls left before it."""
    mask, up, y = state_of(card)
    E, EK = _turn(mask, up, y)
    return EK[rolls_left - 1][tuple(sorted(keep))]


def start_value(card):
    """What perfect play would average from here, before this turn's first roll (for the luck number)."""
    return future(*state_of(card))


def keep_to_held(dice, keep, held=None):
    """Turn a keep (faces) into hold flags for these five dice, preferring dice already held."""
    want = Counter(keep)
    flags = [False] * 5
    order = sorted(range(5), key=lambda i: not (held and held[i]))      # already-held dice first
    for i in order:
        if want[dice[i]] > 0:
            flags[i] = True
            want[dice[i]] -= 1
    return flags
