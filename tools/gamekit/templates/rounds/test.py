"""__NAME__: rule tests. Made by the ACE Game Kit with the game (tools/gamekit/kittest.py explains the table).

    python server/playtest/__ID___rules.py        # prints "all fine" or the rule that broke

Each test sets up a pretend table, makes moves and checks what happened. Add one whenever you change a rule.
No server, no browser, no real time: a whole file runs in well under a second.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools", "gamekit"))
from kittest import Table   # noqa: E402  (after the path line on purpose)


def test_guesses_are_secret():
    t = Table("__ID__", players=3, seed=1)
    t.move(0, "guess", {"value": 1234567})
    assert t.view(0)["myAnswer"] == 1234567, "you see your own guess"
    assert "1234567" not in str(t.view(1)), "nobody else sees it before the reveal"
    t.refused(1, "guess", {"value": "lots"}, "whole number")


def test_everyone_answered_ends_the_round():
    t = Table("__ID__", players=3, seed=2)
    for seat in range(3):
        t.move(seat, "guess", {"value": 10 + seat})
    assert t.s["phase"] == "reveal", "the reveal starts as soon as everyone has guessed"


def test_closest_scores_most():
    t = Table("__ID__", players=3, seed=3)
    right = t.s["deck"][0][1]
    t.move(0, "guess", {"value": round(right)})             # spot on
    t.move(1, "guess", {"value": round(right) + 1000})
    t.move(2, "guess", {"value": round(right) + 5000})
    assert t.s["scores"] == [5, 1, 0], f"spot on 5, second closest 1, the rest 0 (got {t.s['scores']})"


def test_bots_finish_a_game():
    t = Table("__ID__", players=4, bots=True, seed=5)
    t.until(lambda t: t.over, seconds=3600)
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
