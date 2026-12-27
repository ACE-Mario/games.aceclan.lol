"""Rules test for Straight Face (server/games/straightface.py). Runs in a second, no server or browser needed:

    python server/playtest/straightface_rules.py

Checks:
  1. Every line of party/straightface/questions.txt reads, has a ___ and enough house fibs, and no house fib is
     secretly the true answer.
  2. Writing the truth as a fake is refused (with the +250 bonus once), and close spellings are caught too.
  3. Two players writing the same fake share one choice and both score; the vote list always has 4+ choices.
  4. You can't vote for your own fake; the Bet works once a game; the points add up.
  5. A whole game of bots plus two "people" finishes, with awards.
Bots of every size (3..10 players) also play whole games through gamekit.py sim; this file checks the rules
those games can't prove by just finishing.
"""
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import straightface as sf                       # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the rules: players (some bots), state, who leads."""
    def __init__(self, n, bots=()):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"} if i not in bots else set(), "bot": i in bots,
                                  "role": "player", "team": None} for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=3, bots=(), **opts):
    g = sf.StraightFace()
    room = Room(n, bots)
    s = room.state = g.new_state({"rounds": "5", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def main():
    print("1. Question bank")
    lines = sf.StraightFace().lines("questions.txt")
    parsed = [sf.parse_question(ln) for ln in lines]
    bad = [ln[:60] for ln, q in zip(lines, parsed) if q is None]
    check(not bad, f"all {len(lines)} lines read" + (f" (bad: {bad})" if bad else ""))
    qs = [q for q in parsed if q]
    check(len(qs) >= 60, f"{len(qs)} questions (want 60+ so a night of games doesn't repeat)")
    short = [q["fact"][:50] for q in qs if len(q["fibs"]) < 4]
    check(not short, "every question has 4 house fibs" + (f" (short: {short})" if short else ""))
    facts = [q["fact"] for q in qs]
    check(len(set(facts)) == len(facts), "no fact is in the bank twice")

    print("2. Writing the truth")
    g, room, s = new_game()
    q = g.question(s)
    msg = g.play(room, s, 0, "fib", {"value": q["truth"]})
    check(msg and "real answer" in msg, "the truth is refused as a fake")
    check(s["scores"][0] == sf.KNOW_IT_ALL, "and earns the know-it-all bonus")
    g.play(room, s, 0, "fib", {"value": q["truth"].upper() + "!"})
    check(s["scores"][0] == sf.KNOW_IT_ALL, "only once a round")
    check(g.is_truth({"same": [sf.norm("lobster")]}, "a giant Lobster"), "close spellings of the truth are caught")
    check(not g.is_truth({"same": [sf.norm("moon")]}, "honeymoon"), "but a different word that contains it isn't")

    print("3. The vote list")
    g, room, s = new_game(3)
    g.play(room, s, 0, "fib", {"value": "tiny stars"})
    g.play(room, s, 1, "fib", {"value": "Tiny Stars."})          # the same fake, written differently
    g.play(room, s, 2, "fib", {"value": "something else"})
    g.end_phase(room, s)
    rows = s["choice_rows"]
    shared = [r for r in rows if r["by"] == [0, 1]]
    check(len(shared) == 1, "the same fake from two players is one choice")
    check(len(rows) >= sf.MIN_CHOICES, f"{len(rows)} choices (at least {sf.MIN_CHOICES})")
    check(sum(r["kind"] == "truth" for r in rows) == 1, "exactly one truth")
    check(s["hidden"][0]["own"] == rows.index(shared[0]), "each writer is told which choice is theirs")

    print("4. Voting and points")
    truth = next(i for i, r in enumerate(rows) if r["kind"] == "truth")
    own = rows.index(shared[0])
    other = next(i for i, r in enumerate(rows) if 2 in r["by"])
    check(g.play(room, s, 0, "vote", {"pick": own}) is not None, "you can't vote for your own fake")
    before = list(s["scores"])
    g.play(room, s, 0, "vote", {"pick": truth, "bet": True})     # right, with the bet: 2000
    g.play(room, s, 1, "vote", {"pick": other, "bet": True})     # fooled by seat 2, bet lost: -500
    g.play(room, s, 2, "vote", {"pick": own})                    # fooled by seats 0 + 1
    g.end_phase(room, s)
    gain = [a - b for a, b in zip(s["scores"], before)]
    check(gain[0] == 2 * sf.TRUTH + sf.FOOLED, f"bet on the truth + fooled one: {gain[0]}")
    check(gain[1] == sf.FOOLED - sf.BET_LOSS, f"lost bet + fooled one: {gain[1]}")
    check(gain[2] == sf.FOOLED, f"fooled one: {gain[2]}")
    check(s["bets_left"][0] == 0 and s["hidden"][0]["bets"] == 0, "the bet is used up")
    g.end_phase(room, s)                                          # reveal over -> round 2
    g.end_phase(room, s)                                          # nobody wrote: house fills the list
    rows = s["choice_rows"]
    check(all(r["kind"] != "fib" for r in rows) and len(rows) >= sf.MIN_CHOICES, "an empty round still has a full list")
    t2 = next(i for i, r in enumerate(rows) if r["kind"] == "truth")
    check(g.play(room, s, 0, "vote", {"pick": t2, "bet": True}) is not None, "a second bet is refused")
    check(g.play(room, s, 0, "vote", {"pick": 99}) is not None, "a made-up choice number is refused")

    print("5. Whole games")
    now = [1_000_000.0]
    real = time.time
    time.time = lambda: now[0]                                     # a pretend clock so clocks take no real time
    try:
        for n in (3, 6, 10):
            random.seed(n)
            g, room, s = new_game(n, bots=range(2, n), rounds="7")
            for _ in range(20000):
                if s["over"]:
                    break
                if s["phase"] in ("write", "vote") and s.get("everyone"):
                    for seat in (0, 1):                            # the two "people" play like bots do
                        if str(seat) not in s["answers"]:
                            want = g.bot(room, s, seat)
                            if want:
                                g.play(room, s, seat, *want)
                now[0] += 0.5
                g.tick(room, now[0])
            check(s["over"], f"{n} players: the game finishes")
            check(isinstance(s["pub"].get("awards"), list), f"{n} players: awards are handed out")
            v = g.view(room, "p0")
            check("choice_rows" not in v and "deck" not in v, f"{n} players: the page is never sent who wrote what or the deck")
    finally:
        time.time = real

    print()
    if FAILS:
        print(f"{len(FAILS)} check(s) failed.")
        sys.exit(1)
    print("All Straight Face rules checks passed.")


if __name__ == "__main__":
    main()
