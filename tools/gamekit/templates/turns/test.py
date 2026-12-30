"""__NAME__: rule tests. Made by the ACE Game Kit with the game (tools/gamekit/kittest.py explains the table).

    python server/playtest/__ID___rules.py        # prints "all fine" or the rule that broke

Each test sets up a pretend table, makes moves and checks what happened. Add one whenever you change a rule.
No server, no browser, no real time: a whole file runs in well under a second.
"""
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools", "gamekit"))
from kittest import Table   # noqa: E402  (after the path line on purpose)


def test_only_your_turn():
    t = Table("__ID__", players=3, seed=1)
    t.refused(1, "roll", "not your turn")                   # seat 0 goes first
    t.refused(0, "bank", "roll at least once")              # can't bank an empty pile


def test_a_one_ends_the_turn():
    t = Table("__ID__", players=3, seed=1)
    random.seed(7)
    for _ in range(50):                                     # roll until a 1 comes up and the turn moves on
        t.move(0, "roll")
        if t.s["turn"] != 0:
            break
    assert t.s["turn"] == 1, "after a 1 it's the next seat's turn"
    assert t.pub["total"] == 0, "the new turn starts with an empty pile"


def test_bank_keeps_points():
    t = Table("__ID__", players=2, seed=3)
    while not t.pub["rolls"]:                                # roll until something's on the pile
        t.move(t.s["turn"], "roll")
    seat, pile = t.s["turn"], t.pub["total"]
    before = t.s["scores"][seat]
    t.move(seat, "bank")
    assert t.s["scores"][seat] == before + pile


def test_bots_finish_a_game():
    t = Table("__ID__", players=4, bots=True, seed=5)
    t.until(lambda t: t.over, seconds=3600)
    assert t.s["winner"] is not None
    assert not t.problems(), f"bots asked for moves the rules refused: {t.problems()[:3]}"


if __name__ == "__main__":
    tests = [(name, fn) for name, fn in sorted(globals().items()) if name.startswith("test_")]
    bad = 0
    for name, fn in tests:
        try:
            fn()
            print("ok   " + name)
        except AssertionError as e:
            bad += 1
            print(f"FAIL {name}: {e}")
    print("all fine" if not bad else f"{bad} test(s) failed")
    sys.exit(1 if bad else 0)
