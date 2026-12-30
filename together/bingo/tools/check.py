"""ACE Bingo rules check (no server, no browser): odds ratings, fair dealt cards, evened-out lines, the
"who read the show best" scores and saving/loading odds. Run: python together/bingo/tools/check.py

A fake room stands in for server.py's Room (players, host, is_host), and saved cards go to a temp folder."""
import math
import os
import random
import statistics
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
os.environ["ACE_BINGO_DIR"] = tempfile.mkdtemp(prefix="bingo-check-")
# Load server/games/bingo.py without the games package's __init__ (that pulls in every game and Flask):
# an empty "games" package pointing at the folder is enough for its "from . import util".
import importlib.util  # noqa: E402
import types  # noqa: E402
sys.path.insert(0, os.path.join(ROOT, "server"))
pkg = types.ModuleType("games")
pkg.__path__ = [os.path.join(ROOT, "server", "games")]
sys.modules["games"] = pkg
spec = importlib.util.spec_from_file_location("games.bingo", os.path.join(ROOT, "server", "games", "bingo.py"))
bingo = importlib.util.module_from_spec(spec)
sys.modules["games.bingo"] = bingo
spec.loader.exec_module(bingo)


class Room:
    """Just enough of server.py's Room for bingo.py."""
    def __init__(self, state):
        self.state = state
        self.players = {}
        self.host = None

    def is_host(self, pid):
        return pid == self.host

    def join(self, pid, name):
        self.players[pid] = {"name": name, "sids": {1}}
        self.host = self.host or pid


fails = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


random.seed(7)
g = bingo.Bingo()
room = Room(g.new_state({"name": "Check card"}))
for pid, name in (("a", "Ann"), ("b", "Bo"), ("c", "Cy")):
    room.join(pid, name)
s = room.state
lines = "\n".join(f"Prediction number {i}" for i in range(40))
check(g.handle(room, "a", "import", {"text": lines}) is None, "40 predictions pasted")
ids = g._all_predictions(s)
check(len(ids) == 40, "all 40 are on the card or the ideas list")

# Ratings: the first 13 likely (by two people), the next 13 maybe, the rest long shots.
for i, sid in enumerate(ids):
    v = 0 if i < 13 else 1 if i < 26 else 2
    g.handle(room, "a", "odds", {"id": sid, "v": v})
    g.handle(room, "b", "odds", {"id": sid, "v": v})
check(abs(g._chance(s, ids[0]) - bingo.CHANCE[0]) < 1e-9, "a likely prediction's chance is CHANCE[0]")
g.handle(room, "c", "odds", {"id": ids[0], "v": 2})
check(abs(g._chance(s, ids[0]) - (2 * bingo.CHANCE[0] + bingo.CHANCE[2]) / 3) < 1e-9, "the crowd chance is the average")
g.handle(room, "c", "odds", {"id": ids[0], "v": None})
check("c" not in s["odds"][ids[0]], "a rating can be taken back")
check(g.handle(room, "a", "odds", {"id": ids[0], "v": True}) is None and s["odds"][ids[0]]["a"] == 0,
      "True isn't taken as a rating of 1")
check(g.handle(room, "a", "odds", {"id": "nope000000", "v": 1}) is None and "nope000000" not in s["odds"],
      "rating a square that doesn't exist does nothing")

# Dealt cards: the same spread of odds every time, and lines about as hard as each other.
spreads, line_sd, rand_sd = [], [], []
for _ in range(40):
    check_deal = g.handle(room, "c", "deal", {})
    card = s["cards"]["c"]
    picks = [x for x in card["grid"] if x != bingo.FREE]
    spreads.append(sum(1 for x in picks if g._chance(s, x) == bingo.CHANCE[0]))
    logs = lambda grid: [sum(math.log(g._chance(s, grid[i])) if grid[i] != bingo.FREE else 0 for i in l)
                         for l in bingo.lines_of(5, False)]
    line_sd.append(statistics.pstdev(logs(card["grid"])))
    shuffled = list(picks)
    random.shuffle(shuffled)
    shuffled.insert(12, bingo.FREE)
    rand_sd.append(statistics.pstdev(logs(shuffled)))
check(check_deal is None, "deal works")
check(len(set(picks)) == 24 and card["grid"][12] == bingo.FREE, "a dealt 5x5 card has 24 different predictions and the free middle")
check(max(spreads) - min(spreads) <= 1, f"every dealt card gets the same number of likely ones (got {min(spreads)}-{max(spreads)})")
check(statistics.mean(line_sd) < statistics.mean(rand_sd) * 0.75,
      f"dealt cards' lines are more even than a random layout ({statistics.mean(line_sd):.2f} vs {statistics.mean(rand_sd):.2f})")

# Balance and pick on the shared card keep the same predictions and the free square.
before = sorted(x for x in s["grid"] if x != bingo.FREE)
check(g.handle(room, "a", "balance", {}) is None, "balance works")
check(sorted(x for x in s["grid"] if x != bingo.FREE) == before and s["grid"][12] == bingo.FREE, "balance only moves squares")
check(g.handle(room, "a", "pick", {}) is None, "pick works")
on_card = [x for x in s["grid"] if x != bingo.FREE]
check(len(set(on_card)) == 24 and not set(on_card) & set(s["ideas"]) and len(on_card) + len(s["ideas"]) == 40,
      "pick puts 24 on the card and the other 16 in the ideas list")

# Locked: no more ratings.
g.handle(room, "a", "lock", {"on": True})
check(bool(g.handle(room, "b", "odds", {"id": ids[1], "v": 2})), "ratings are refused once the card is locked")
check(g.handle(room, "b", "balance", {}) is not None, "balance is refused once locked")

# Who read the show best: the likely ones happen. Ann and Bo said so; Cy rated everything maybe.
g.handle(room, "a", "lock", {"on": False})          # Ann is the leader
for sid in ids:
    g.handle(room, "c", "odds", {"id": sid, "v": 1})
for sid in ids[:13]:
    g.stamp(room, "a", "Ann", sid, True)
reads = {r["pid"]: r["score"] for r in g._reads(s)}
check(reads["a"] > reads["c"] and reads["b"] > reads["c"], f"good readers beat the all-maybe one ({reads})")
check(70 <= reads["c"] <= 80, f"rating everything maybe lands about 75 ({reads['c']})")
view = g.view(room, "a")
check(view["reads"] and view["odds"] and view["chances"] == bingo.CHANCE, "the view carries odds, chances and reads")

# Saved and loaded again: the odds come back, bad ones are dropped.
s["odds"][ids[2]]["z"] = 7
g.tick(room, 10 ** 10)
import time
for _ in range(50):
    if not bingo._writes and os.path.exists(bingo._path(s["slug"])):
        break
    time.sleep(0.05)
time.sleep(0.2)
back = g.restore(bingo.PREFIX + s["slug"])
check(back is not None and back["odds"][ids[0]] == s["odds"][ids[0]], "odds are saved and come back")
check("z" not in back["odds"][ids[2]], "a broken rating in a save is dropped")

# Goals still work the same.
done = [True] * 5 + [False] * 20
check(bingo.goal_met("line", done, 5) and not bingo.goal_met("two", done, 5), "goal_met unchanged")

print(f"\n{len(fails)} failed" if fails else "\nall passed")
sys.exit(1 if fails else 0)
