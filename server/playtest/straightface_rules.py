"""Rules test for Straight Face (server/games/straightface.py). Runs in a second, no server or browser needed:

    python server/playtest/straightface_rules.py

Checks:
  1. Every line of party/straightface/questions.txt reads, has a ___ and enough house fibs, and no house fib is
     secretly the true answer.
  2. Writing the truth as a fake is refused (with the +250 bonus once), and close spellings are caught too.
  3. Two players writing the same fake share one choice and both score; the vote list always has 4+ choices.
  4. You can't vote for your own fake; the Bet works once a game; the points add up.
  5. A whole game of bots plus two "people" finishes, with awards (with and without topic picking).
  6. Topic picking: the picker gets three different topics, round the table; running out of time picks for them.
  7. Lie for me, hearts, the audience's guesses, one-letter slips, and facts played lately coming last.
Bots of every size (3..10 players) also play whole games through gamekit.py sim; this file checks the rules
those games can't prove by just finishing.
"""
import os
import random
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import straightface as sf                       # noqa: E402

# Keep the "played lately" list out of the real server/saved folder while testing.
sf.RECENT_FILE = os.path.join(tempfile.mkdtemp(), "recent.json")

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
    s = room.state = g.new_state({"rounds": "5", "topic": "random", **opts})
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
    g0 = sf.StraightFace()
    sneaky = [f"{q['fact'][:40]} / {f}" for q in qs for f in q["fibs"] if g0.is_truth(q, f)]
    check(not sneaky, "no house fib would be refused as the truth" + (f" ({sneaky})" if sneaky else ""))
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
        for n, topic in ((3, "random"), (6, "turns"), (10, "turns")):
            random.seed(n)
            g, room, s = new_game(n, bots=range(2, n), rounds="7", topic=topic)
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
            check(s["over"], f"{n} players ({topic}): the game finishes")
            check(isinstance(s["pub"].get("awards"), list), f"{n} players: awards are handed out")
            v = g.view(room, "p0")
            check("choice_rows" not in v and "deck" not in v, f"{n} players: the page is never sent who wrote what or the deck")
    finally:
        time.time = real

    print("6. Topic picking")
    g, room, s = new_game(4, topic="turns")
    check(s["phase"] == "pick" and s["turn"] == 0, "the first picker is seat 0")
    topics = s["pub"]["offer"]
    check(len(topics) == sf.TOPIC_CHOICES and len(set(topics)) == len(topics), f"three different topics: {topics}")
    v = g.view(room, "p1")
    check(v.get("pub", {}).get("fact") is None, "nobody sees the fact before it's picked")
    check(g.play(room, s, 1, "topic", {"pick": 0}) is not None, "only the picker can pick")
    g.play(room, s, 0, "topic", {"pick": 2})
    check(s["phase"] == "write" and s["pub"]["topic"] == topics[2], "the picked topic's fact comes up")
    g.end_phase(room, s); g.end_phase(room, s); g.end_phase(room, s)   # write, vote, reveal
    check(s["phase"] == "pick" and s["turn"] == 1, "round 2: the next seat picks")
    offered = list(s["pub"]["offer"])
    g.end_phase(room, s)                                               # the picker's clock runs out
    check(s["phase"] == "write" and s["pub"]["topic"] in offered, "out of time: one of the offered topics is picked")

    print("7. Lie for me, hearts, the audience, slips, recent facts")
    g, room, s = new_game(3)
    q = g.question(s)
    g.play(room, s, 0, "ideas", {})
    ideas = s["hidden"][0].get("ideas") or []
    check(len(ideas) == sf.IDEAS and all(i in q["fibs"] for i in ideas), f"Lie for me gives {sf.IDEAS} fakes from the bank")
    g.play(room, s, 0, "ideas", {})
    check(s["hidden"][0]["ideas"] == ideas, "asking again gives the same ones")
    check("ideas" not in (g.view(room, "p1").get("me") or {}), "the ideas are only on that player's screen")
    t = q["truth"]
    if len(sf.norm(t)) >= 5:
        check(g.play(room, s, 1, "fib", {"value": t[:-1] + "x"}) and s["hidden"][1].get("knew"),
              f"a one-letter slip of the truth is caught ({t[:-1] + 'x'!r})")
    check(sf.typo_close("flamboyance", "flamboyence"), "flamboyence = flamboyance")
    check(not sf.typo_close("moon", "mood"), "but moon is not mood (short words must match)")
    check(not sf.typo_close("12 hour", "13 hour"), "and numbers must match: 12 hours is not 13 hours")
    g.play(room, s, 0, "fib", {"value": ideas[0]})
    g.play(room, s, 1, "fib", {"value": "purple elephants"})
    g.play(room, s, 2, "fib", {"value": "purple elephamts"})         # a typo of seat 1's fake
    g.end_phase(room, s)
    rows = s["choice_rows"]
    check(any(r["by"] == [1, 2] for r in rows), "a fake with a one-letter slip merges with the same fake")
    check(not any(r["kind"] == "house" and sf.norm(r["text"]) == sf.norm(ideas[0]) for r in rows), "the house doesn't add a fake a player already used")
    fake1 = next(i for i, r in enumerate(rows) if 1 in r["by"])
    own0 = next(i for i, r in enumerate(rows) if 0 in r["by"])
    check(g.play(room, s, 0, "like", {"pick": own0}) is not None, "you can't heart your own fake")
    g.play(room, s, 0, "like", {"pick": fake1})
    check(s["pub"]["likes"][fake1] == 1 and s["hidden"][0]["liked"] == [fake1], "a heart counts and lights up")
    g.play(room, s, 0, "like", {"pick": fake1}); g.play(room, s, 0, "like", {"pick": fake1})
    check(s["pub"]["likes"][fake1] == 1, "tapping again takes it back (and again puts it back)")
    check(g.play(room, s, 0, "guess", {"pick": 0}) is not None, "players can't use the audience guess")
    truth = next(i for i, r in enumerate(rows) if r["kind"] == "truth")
    for w, pick in (("w1", truth), ("w2", fake1), ("w1", truth)):  # w1 guesses twice: counts once
        room.current_pid = w
        g.moves["guess"][0](room, s, None, {"pick": pick})          # a watcher's move: no seat
    room.current_pid = None
    check(s["pub"]["crowd"]["count"] == 2, "each watcher's guess counts once")
    g.play(room, s, 0, "vote", {"pick": fake1})
    g.end_phase(room, s)
    aud = s["pub"]["reveal"]["audience"]
    check(aud == {"found": 1, "total": 2}, f"the reveal shows the audience: {aud}")
    row = next(r for r in s["pub"]["reveal"]["rows"] if r["by"] == [1, 2])
    check(row["likes"] == 1 and row["crowd"] == 1, "the reveal shows hearts and audience picks per answer")
    check(s["stats"]["likes"][1] == 1 and s["stats"]["likes"][2] == 1, "hearts count for every writer of that fake")
    played = sf.recent_facts()
    check(played and played[-1] == q["fact"], "the fact is remembered as played")
    order = sf.fresh_first(g.questions())
    check(order[-1]["fact"] == q["fact"], "a fact played lately is dealt last next time")
    check("crowd" not in g.view(room, "p1") and "likes" not in g.view(room, "p1"), "who hearted / guessed what stays on the server")

    print()
    if FAILS:
        print(f"{len(FAILS)} check(s) failed.")
        sys.exit(1)
    print("All Straight Face rules checks passed.")


if __name__ == "__main__":
    main()
