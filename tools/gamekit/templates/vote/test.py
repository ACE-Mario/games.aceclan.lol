"""__NAME__: rule tests. Made by the ACE Game Kit with the game (tools/gamekit/kittest.py explains the table).

    python server/playtest/__ID___rules.py        # prints "all fine" or the rule that broke

Each test sets up a pretend table, makes moves and checks what happened. Add one whenever you change a rule.
No server, no browser, no real time: a whole file runs in well under a second.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools", "gamekit"))
from kittest import Table   # noqa: E402  (after the path line on purpose)


def write_all(t, texts=("Gerald", "Mr Wet", "Bubbles the Third")):
    for seat in range(len(t.s["seats"])):
        t.move(seat, "write", {"value": texts[seat % len(texts)] + f" {seat}"})


def test_answers_are_secret_until_the_vote():
    t = Table("__ID__", players=3, seed=1)
    t.move(0, "write", {"value": "Sir Swims a Lot"})
    assert "Sir Swims a Lot" not in str(t.view(1)), "nobody else sees an answer while people are writing"
    t.refused(1, "write", {"value": "   "}, "write something")


def test_ballot_has_no_names():
    t = Table("__ID__", players=3, seed=2)
    write_all(t)
    assert t.s["phase"] == "vote"
    view = t.view(1)
    assert "slots" not in view and "written" not in view, "who wrote which answer stays on the server"
    assert view["me"]["mine"] in range(3), "you're told which answer is yours"


def test_no_voting_for_yourself():
    t = Table("__ID__", players=3, seed=3)
    write_all(t)
    mine = t.me(0)["mine"]
    t.refused(0, "vote", {"slot": mine}, "your own")
    t.refused(0, "vote", {"slot": 99}, "pick one")


def test_votes_score():
    t = Table("__ID__", players=3, seed=4)
    write_all(t)
    target = t.s["slots"][t.me(1)["mine"]]                  # everyone else votes for seat 1's answer
    for seat in (0, 2):
        t.move(seat, "vote", {"slot": t.me(1)["mine"]})
    t.move(1, "vote", {"slot": t.me(0)["mine"]})
    assert t.s["phase"] == "reveal"
    assert t.s["scores"][target] > t.s["scores"][0], "the answer with the most votes scores the most"
    assert t.pub["reveal"]["answers"][0]["seat"] == target


def test_bots_finish_a_game_with_awards():
    t = Table("__ID__", players=5, bots=True, seed=5)
    t.until(lambda t: t.over, seconds=3600)
    assert t.pub.get("awards"), "the end screen has awards"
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
