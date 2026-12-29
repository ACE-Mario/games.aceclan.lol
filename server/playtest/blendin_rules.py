"""Rules test for Blend In (server/games/blendin.py). Runs in a second, no server or browser needed:

    python server/playtest/blendin_rules.py

Checks:
  1. Every line of party/blendin/prompts.txt reads (five parts; point questions have "@" in both lists).
  2. Deck: no topic twice in a row when it can be helped, at most one point question in every three rounds.
  3. Twist plan: never round 1, never back to back, one twist in 5 rounds and two in 8.
  4. Scoring: a normal catch, a tie that lets the imposter slip away, a no-imposter round ("Nobody" pays +2),
     a two-imposter round (each caught or not on their own), "Nobody" refused while twists are off.
  5. Told mode: the crew's question stays off the shared screen during the vote, a caught imposter gets a
     last-chance guess out of four (right = +3, wrong = 0), and a watcher still sees the question.
  6. Point questions take a player, not text.
  7. Whole games of bots (3..10 players, both modes, twists on/off) finish.
"""
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import blendin as bi                            # noqa: E402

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


def new_game(n=4, bots=(), **opts):
    g = bi.BlendIn()
    room = Room(n, bots)
    s = room.state = g.new_state({"rounds": "5", "twists": "off", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def force_round(g, room, s, kind="normal", imposters=(1,), point=False):
    """Re-deal the current round as a chosen kind with chosen imposters (the rules pick at random)."""
    bank = g.prompts()
    p = next(b for b in bank if (b["kind"] == "point") == point)
    s["deck"][s["round"] - 1] = p
    s["kinds"][s["round"] - 1] = kind
    real = g.pick_imposters
    g.pick_imposters = lambda s_, count: list(imposters)[:count]
    g.deal(room, s)
    g.pick_imposters = real
    return p


def answer_all(g, room, s, text="x"):
    for seat in g.in_seats(s):
        if s["pub"]["kind"] == "point":
            g.play(room, s, seat, "answer", {"seat": 0})
        else:
            g.play(room, s, seat, "answer", {"text": f"{text}{seat}"})
    g.end_phase(room, s)


def vote_all(g, room, s, votes):
    for voter, target in votes.items():
        msg = g.play(room, s, voter, "vote", {"seat": target})
        assert msg is None, (voter, target, msg)
    g.end_phase(room, s)


def main():
    print("1. Prompt bank")
    bank = bi.BlendIn().prompts()
    raw = [ln for ln in bi.BlendIn().lines("prompts.txt")]
    check(len(bank) == len(raw), f"every prompt line parses ({len(bank)} of {len(raw)})")
    check(len(bank) >= 100, f"at least 100 prompts ({len(bank)})")
    check(all(b["crew"] != b["decoy"] for b in bank), "no prompt has the same crew and decoy question")
    points = [b for b in bank if b["kind"] == "point"]
    check(len(points) >= 8, f"point questions in the bank ({len(points)})")
    check(all(b["crew"].lower().startswith("who") for b in points), "point questions all ask 'Who...'")
    check(all(b["crew_words"] and b["decoy_words"] for b in bank if b["kind"] == "text"),
          "every text prompt has bot answers for both questions")

    print("2. Deck")
    rng = random.Random(4)
    ok_topics = ok_points = True
    for _ in range(300):
        deck = bi.deal_deck(bank, 8, rng)
        if any(a["topic"] == b["topic"] for a, b in zip(deck, deck[1:])):
            ok_topics = False
        if sum(1 for d in deck if d["kind"] == "point") > 8 // 3:
            ok_points = False
    check(ok_topics, "no topic twice in a row (300 decks of 8)")
    check(ok_points, "at most one point question per three rounds")

    print("3. Twist plan")
    good = True
    for _ in range(300):
        for rounds, want in ((3, 1), (5, 1), (8, 2)):
            k = bi.twist_plan(rounds, rng)
            spots = [i for i, x in enumerate(k) if x != "normal"]
            if k[0] != "normal" or len(spots) != want or any(b - a == 1 for a, b in zip(spots, spots[1:])):
                good = False
    check(good, "twists: never round 1, never back to back, 1 in 3/5 rounds, 2 in 8")

    print("4. Scoring")
    g, room, s = new_game(4)
    force_round(g, room, s, imposters=(1,))
    answer_all(g, room, s)
    check(s["pub"]["question"] is not None, "secret mode: the crew's question is on the shared screen")
    check(g.play(room, s, 0, "vote", {"seat": -1}) is not None, "'Nobody' is refused while twists are off")
    vote_all(g, room, s, {0: 1, 2: 1, 3: 1, 1: 0})
    r = s["pub"]["result"]
    check(r["caught"] == [1] and r["gains"] == [2, 0, 2, 2], f"a clean catch: crew +2 each, imposter 0 ({r['gains']})")

    g, room, s = new_game(4)
    force_round(g, room, s, imposters=(1,))
    answer_all(g, room, s)
    vote_all(g, room, s, {0: 1, 2: 3, 3: 2, 1: 0})            # 1, 1, 1, 1: a tie at the top
    r = s["pub"]["result"]
    check(r["caught"] == [] and r["gains"][1] == 3 + 2, f"a tie: imposter slips away, +3 +1 per wrong vote ({r['gains']})")

    g, room, s = new_game(4, twists="on")
    force_round(g, room, s, kind="none")
    check(s["imposters"] == [] and len({h.get("question") for h in s["hidden"]}) == 1,
          "no-imposter twist: everyone has the same question")
    answer_all(g, room, s)
    vote_all(g, room, s, {0: -1, 1: -1, 2: 0, 3: 0})
    r = s["pub"]["result"]
    check(r["imposters"] == [] and r["gains"] == [2, 2, 0, 0], f"'Nobody' pays +2 in a no-imposter round ({r['gains']})")

    g, room, s = new_game(6, twists="on")
    force_round(g, room, s, kind="double", imposters=(1, 2))
    check(sorted(s["imposters"]) == [1, 2], "double twist: two imposters")
    answer_all(g, room, s)
    # 1 gets 3 votes (caught), 2 gets 1, crew seat 3 gets 1, Nobody 1: 2 ties with crew, slips away
    vote_all(g, room, s, {0: 1, 3: 1, 4: 1, 5: 2, 1: 3, 2: -1})
    r = s["pub"]["result"]
    check(r["caught"] == [1], f"double: the one with most votes is caught, the tied one isn't ({r['caught']})")
    # wrong crew votes: none (all 4 crew votes went to imposters) -> imposter 2 gets +3
    check(r["gains"] == [2, 0, 3, 2, 2, 2], f"double: points ({r['gains']})")

    g, room, s = new_game(4, twists="on")
    force_round(g, room, s, imposters=(1,))
    answer_all(g, room, s)
    vote_all(g, room, s, {0: -1, 2: -1, 3: 1, 1: 0})
    r = s["pub"]["result"]
    check(r["caught"] == [] and r["gains"][1] == 3 + 2, f"'Nobody' in a normal round counts as a wrong vote ({r['gains']})")

    print("5. Told mode: hidden question + last chance")
    for right in (True, False):
        g, room, s = new_game(4, mode="told")
        p = force_round(g, room, s, imposters=(1,))
        check(s["hidden"][1] == {"imposter": True, "topic": p["topic"]}, "the told imposter only sees the topic")
        answer_all(g, room, s)
        check(s["pub"]["question"] is None, "told mode: the crew's question is NOT on the shared screen")
        check(g.extra_view(room, s, None).get("watchQuestion") == p["crew"], "a watcher still sees the crew's question")
        check(g.extra_view(room, s, 1) == {}, "the imposter's own view has no question")
        vote_all(g, room, s, {0: 1, 2: 1, 3: 1, 1: 0})
        check(s["phase"] == "guess" and s["turn"] == 1, "a caught told imposter gets the last-chance guess")
        ch = s["pub"]["guess"]["choices"]
        check(len(ch) == 4 and p["crew"] in ch and p["decoy"] in ch and len(set(ch)) == 4,
              "four different choices, with the real question and the decoy")
        check(g.play(room, s, 0, "guess", {"pick": 0}) is not None, "only the caught imposter may guess")
        pick = ch.index(p["crew"]) if right else ch.index(p["decoy"])
        before = s["scores"][1]
        g.play(room, s, 1, "guess", {"pick": pick})
        r = s["pub"]["result"]
        check(s["phase"] == "result" and s["pub"]["question"] == p["crew"], "then the result, question revealed")
        want = 3 if right else 0
        check(s["scores"][1] - before == want and r["gains"][1] == want and (r["stole"] == [1]) == right,
              f"{'right' if right else 'wrong'} guess: {want:+d}")

    g, room, s = new_game(4, mode="told")
    force_round(g, room, s, imposters=(1,))
    answer_all(g, room, s)
    vote_all(g, room, s, {0: 1, 2: 1, 3: 1, 1: 0})
    s["until"] = 1                                             # the guess clock runs out (long ago)
    g.tick(room, time.time())
    check(s["phase"] == "result" and s["pub"]["result"]["stole"] == [], "the guess clock running out = no steal")

    print("6. Point questions")
    g, room, s = new_game(4)
    force_round(g, room, s, imposters=(1,), point=True)
    check(s["pub"]["kind"] == "point", "the round is a point round")
    check(g.play(room, s, 0, "answer", {"text": "Bob"}) is not None, "a typed answer is refused")
    check(g.play(room, s, 0, "answer", {"seat": 9}) is not None, "a seat that isn't there is refused")
    check(g.play(room, s, 0, "answer", {"seat": 0}) is None and s["answers"]["0"] == "@0", "you can point at yourself")

    print("7. Whole games")
    now = [1000.0]
    real = time.time
    time.time = lambda: now[0]                                 # a pretend clock so clocks take no real time
    bi.time = time
    try:
        done = 0
        for n in range(3, 11):
            for mode in ("secret", "told"):
                for tw in ("on", "off"):
                    g, room, s = new_game(n, bots=range(1, n), mode=mode, twists=tw, rounds="8")
                    for _ in range(4000):
                        if s["over"]:
                            break
                        if s["phase"] in ("answer", "vote") and str(0) not in s["answers"]:
                            want = g.bot(room, s, 0)
                            if want:
                                g.play(room, s, 0, *want)
                        if s["phase"] == "guess" and s["turn"] == 0:
                            g.play(room, s, 0, *g.bot(room, s, 0))
                        now[0] += 0.5
                        g.tick(room, now[0])
                        s = room.state
                    done += s["over"]
                    if not s["over"]:
                        print(f"  stuck: {n} players, {mode}, twists {tw}, phase {s['phase']}")
        check(done == 8 * 4, f"every game finished ({done} of 32)")
    finally:
        time.time = real

    print("\nPASS" if not FAILS else f"\nFAIL ({len(FAILS)})")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
