"""ACE Dice checks (Dec 29): the perfect-play table, the Coach, the review, the bot levels and Same dice.

    python server/playtest/dice_check.py            # about a minute, no server or browser needed

What it proves:
  1. The table loads and the empty card is worth 254.59 (the known best average for these rules).
  2. Perfect bots average about 254 and beat the "good" bots, which beat the casual ones.
  3. Perfect bots score 100% accuracy and give away 0 points in the review; other levels give some away.
  4. Same dice: two perfect bots in the same game always finish on the same score (same holds, same rolls).
  5. The Coach only shows advice to the player whose turn it is, only with their switch on, and a hold it suggests
     really is the best one.
  6. The joker rule is respected (five of a kind with the ACE box filled can only go where the rules allow).
"""
import os
import random
import statistics
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ["ACE_DICE_RECORDS"] = os.path.join(tempfile.mkdtemp(), "dice_records.json")   # never the real board

from games import dice as rules            # noqa: E402
from games import dice_solver as S         # noqa: E402

fails = []


def check(ok, what):
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        fails.append(what)


class Room:
    """Just enough of server.py's Room for the rules (same idea as the Game Kit's sim)."""
    def __init__(self, n, bots=True):
        self.players = {f"p{i}": {"name": f"P{i + 1}", "sids": set(), "bot": bots, "role": "player", "team": None}
                        for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def play_bots(n, options, games, seed):
    """Whole games with only bots, moved straight through bot_move (no clock). Returns the finished states."""
    random.seed(seed)
    g = rules.Dice()
    out = []
    for _ in range(games):
        room = Room(n)
        s = room.state = g.new_state(options)
        s["seats"] = list(room.players)
        s["started"] = True
        g.begin(room, s)
        for _ in range(2000):
            if s["over"] or s["phase"] == "done":
                break
            err = g.bot_move(room, s, s["turn"])
            assert not err, err
        assert s["phase"] == "done", "game didn't finish"
        out.append(s)
    return out


def scores(states):
    return [rules.totals(c, a)["total"] for s in states for c, a in zip(s["cards"], s["aces"])]


print("1. Perfect-play table")
check(abs(S.future(0, 0, 0) - 254.59) < 0.02, f"empty card worth {S.future(0, 0, 0):.2f} (want 254.59)")

print("2-3. Bot levels and the review")
t = time.time()
by = {}
for level in ("perfect", "good", "easy"):
    st = play_bots(3, {"bots": level}, 25, seed=7)
    by[level] = statistics.mean(scores(st))
    loss = [r["loss"] for s in st for r in s["review"]]
    acc = [r["acc"] for s in st for r in s["review"]]
    print(f"     {level:8s} average {by[level]:.1f}, review: {statistics.mean(loss):.1f} points left on the table,"
          f" {statistics.mean(acc):.0f}% accuracy")
    if level == "perfect":
        check(max(loss) < 0.01 and min(acc) == 100, "perfect bots: 0 points lost, 100% accuracy")
    else:
        check(statistics.mean(loss) > 1, f"{level} bots give some points away")
check(by["perfect"] > by["good"] > by["easy"], "perfect beats good beats casual")
check(230 < by["perfect"] < 280, "perfect average is in the right area (75 player-games)")
print(f"     ({time.time() - t:.0f} s)")

print("4. Same dice")
st = play_bots(2, {"bots": "perfect", "dice": "same"}, 15, seed=3)
check(all(len(set(scores([s]))) == 1 for s in st), "two perfect bots on Same dice always tie")
st = play_bots(2, {"bots": "perfect", "dice": "own"}, 15, seed=3)
check(any(len(set(scores([s]))) > 1 for s in st), "with their own dice they don't always tie")

print("5. The Coach")
g = rules.Dice()
room = Room(2, bots=False)
s = room.state = g.new_state({})
s["seats"] = list(room.players)
s["started"] = True
g.begin(room, s)
check("coach" not in g._coach_view(s, 0, 0), "switch off: no advice")
g.play(room, s, 0, "coach", {"on": True})
g.play(room, s, 1, "coach", {"on": False})
v = g._coach_view(s, 0, 0)
check("expect" in v.get("coach", {}) and "best" not in v["coach"], "before rolling: just the expected score")
g.play(room, s, 0, "roll", {})
v0, v1 = g._coach_view(s, 0, 0), g._coach_view(s, 1, 0)
check("best" in v0.get("coach", {}), "your turn with dice out: the best pick is shown")
check("coach" not in v1, "the other player never gets your advice")
c = v0["coach"]
if c["best"]["kind"] == "hold":
    check(sum(c["held"]) == len(c["best"]["keep"]), "suggested holds match the suggested dice")
    check(all(h["loss"] >= -0.01 for h in c["holds"]), "every other hold costs something or the same")
check(min(c["boxes"].values()) >= -0.01, "no box is better than the best pick")
# Follow the coach for a whole game: the review should then say 0 points lost
while s["phase"] != "done":
    turn = s["turn"]
    if not s["dice"]:
        g.play(room, s, turn, "roll", {})
        continue
    adv = S.advise(s["cards"][turn], s["dice"], s["rollsLeft"])
    if adv["best"]["kind"] == "score":
        g.play(room, s, turn, "score", {"cat": adv["best"]["cat"]})
    else:
        g.play(room, s, turn, "roll", {"held": S.keep_to_held(s["dice"], adv["best"]["keep"])})
check(all(r["loss"] < 0.01 for r in s["review"]), "following the coach all game: 0 points left on the table")
check(all(r["luck"] is not None for r in s["review"]), "luck worked out for everyone")

print("6. Joker rule")
card = {k: None for k in rules.CATS}
card["ace"] = 50
a = S.advise(card, [4, 4, 4, 4, 4], 0)
check(list(a["boxes"]) == ["fours"], "five 4s with the ACE box filled and Fours empty: Fours only")
card["fours"] = 12
a = S.advise(card, [4, 4, 4, 4, 4], 0)
check("large" in a["boxes"] and "ones" not in a["boxes"], "Fours filled too: any bottom box, no top box")

print()
print("ALL OK" if not fails else f"{len(fails)} FAILED")
sys.exit(1 if fails else 0)
