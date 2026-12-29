"""Tests of server/games/kit.py's helpers and plumbing, on tiny made-up games (no server, no browser).

    python tools/gamekit/test_kit_helpers.py

test_gamekit.py runs this too. Each tiny game borrows an existing kit game's game.json (Read the Room's) for its
settings, and writes its own setup / moves / bot, so a test only has the rules it's about.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kittest                                    # noqa: E402  (sets up the import path for server/games)
from kittest import CLOCK, SimRoom, Table         # noqa: E402
from games.kit import KitGame, move               # noqa: E402

BORROW = "readroom"                               # whose game.json the tiny games read (players, options)


class Timed(KitGame):
    """A turn game with a 10 second turn clock and NO end_play: the kit should pass the turn when time's up."""
    id = BORROW
    bots = False

    def setup(self, room, s):
        self.start_turn(room, s, 0, seconds=10)

    @move("go", turn=True)
    def go(self, room, s, seat, data):
        self.next_turn(room, s, seconds=10)


class Everyone(KitGame):
    """An everyone-phase with a 60 s clock that hurries to 5 s, and a bot that's wrong the first two times."""
    id = BORROW
    bots = True

    def setup(self, room, s):
        s["tries"] = [0] * len(s["seats"])
        self.phase(s, "pick", seconds=60, everyone=True, hurry=5)

    @move("pick", phase="pick")
    def pick(self, room, s, seat, data):
        return self.vote(s, seat, data)

    def end_pick(self, room, s):
        s["pub"]["result"] = self.tally(s)
        self.win(room, s, self.most_voted(s))

    def bot(self, room, s, seat):
        s["tries"][seat] += 1
        if s["tries"][seat] < 3:
            return "pick", {"seat": seat}            # voting for yourself: refused, so the kit asks again
        return "pick", {"seat": (seat + 1) % len(s["seats"])}


def test_timed_turn_passes_on():
    t = Table(BORROW, players=3, game=Timed())
    assert t.s["turn"] == 0
    t.wait(11)
    assert t.s["turn"] == 1, "a turn clock with no end_play passes the turn when it runs out"
    t.skip()
    assert t.s["turn"] == 2, "the leader's Skip passes a timed turn on too"


def test_refused_bot_answers_are_retried():
    t = Table(BORROW, players=3, bots=True, game=Everyone())
    t.until(lambda t: t.over, seconds=30)
    assert t.s["tries"] == [3, 3, 3], f"each bot was asked until its answer was taken (asked {t.s['tries']})"
    assert len(t.problems()) == 6, "both refusals of each bot were noted for gamekit.py sim"
    assert sorted(len(v) for _, v in t.pub["result"]) == [1, 1, 1]


def test_hurry_cuts_the_clock_for_the_last_one():
    g = Everyone()
    g.bots = False
    t = Table(BORROW, players=4, game=g)
    t.move(0, "pick", {"seat": 1}).move(1, "pick", {"seat": 2})
    assert t.s["until"] - CLOCK.now > 50, "two still to answer: the full clock"
    t.move(2, "pick", {"seat": 3})
    assert t.s["hurried"] and t.s["until"] - CLOCK.now <= 5, "one left: at most 5 seconds"
    assert t.view(3)["waiting"] == [3] and t.view(0)["hurried"]
    t.wait(6)
    assert t.over


def test_vote_rules():
    g = Everyone()
    g.bots = False
    t = Table(BORROW, players=3, game=g)
    t.refused(0, "pick", {"seat": 0}, "yourself")
    t.refused(0, "pick", {"seat": 7}, "pick one")
    t.refused(0, "pick", {"seat": "two"}, "pick one")
    t.move(0, "pick", {"seat": 1}).move(1, "pick", {"seat": 0}).move(2, "pick", {"seat": 1})
    assert t.s["winner"] == 1 and list(t.pub["result"][0]) == [1, [0, 2]]


def test_draw_no_repeats_and_fresh_rematches():
    g = Timed()
    room = SimRoom(3)
    s = {"pub": {}, "out": []}
    items = [f"q{i}" for i in range(10)]
    first = g.draw(room, s, "q", items, 10)
    assert sorted(first) == items, "the whole deck before any repeat"
    s2 = {"pub": {}, "out": []}                              # a rematch in the same room
    g.draw(room, s2, "q", items[:5] + ["new1", "new2"], 1)
    assert s2["decks_last"]["q"] in ("new1", "new2"), "a rematch gets the things the room hasn't seen first"
    rows = g.draw(room, {"pub": {}, "out": []}, "rows", [["a", 1], ["b", 2]], 3)
    assert len(rows) == 3 and rows[0] != rows[1], "lists work as items, and no item twice in a row on a reshuffle"
    assert g.draw(room, s, "empty", []) is None


def test_norm_and_same():
    g = Timed()
    assert g.norm("  The Peanut-Butters! ") == "peanut butter"
    assert g.same("Cats & Dogs", "cat and dog")
    assert not g.same("", "")
    assert g.norm("The") == "the", "a filler word on its own is still an answer"


def test_award():
    s = {"pub": {}, "out": []}
    g = Timed()
    assert g.award(s, "Most", [0, 3, 3], "{n} thing{s}")["seats"] == [1, 2]
    assert g.award(s, "None", [0, 0, 0]) is None, "nobody gets an award for 0"
    assert g.award(s, "One", {0: 1}, "{n} thing{s}")["text"] == "1 thing"
    assert len(s["pub"]["awards"]) == 2


def test_rows():
    g = Timed()
    rows = g.rows("questions.txt", 2)                       # readroom has no questions.txt: empty, not a crash
    assert rows == [] or all(len(r) >= 2 for r in rows)


def test_leak_finder():
    class Leaky(Everyone):
        def setup(self, room, s):
            super().setup(room, s)
            s["hidden"][0]["word"] = "pineapple secret"

        def extra_view(self, room, s, seat):
            return {"oops": s["hidden"][0]["word"]} if seat == 1 else {}
    g = Leaky()
    g.bots = False
    t = Table(BORROW, players=3, game=g)
    found = kittest.leaks(t)
    assert found == [(1, 0, "pineapple secret")], found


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
    print("Kit helper tests: " + ("all fine." if not bad else f"{bad} failed."))
    sys.exit(1 if bad else 0)
