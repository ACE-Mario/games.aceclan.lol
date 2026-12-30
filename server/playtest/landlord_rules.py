"""Rules test for ACE Landlord (server/games/landlord.py). Runs in a few seconds, no server or browser needed:

    python server/playtest/landlord_rules.py

Checks:
  1. The Rush die: numbers add steps, Rush moves on to the next place nobody owns only after the landing is sorted
     (a buy waits for it), Shortcut offers one die or both, triples warp anywhere, never in Jail.
  2. Landings and rent earned are counted per square (heat map / best buy).
  3. Finishing a colour set (buy, trade) is logged and flagged for the page.
  4. "Build on the set" builds evenly; "Raise it for me" covers a debt without paying it.
  5. A bot that turns down a person's trade says roughly how much more would swing it, and that amount works.
  6. Whole all-bot games end, with and without the Rush die, and the Rush die makes them shorter.
"""
import os
import random
import statistics
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import landlord as ll                           # noqa: E402

FAILS = []
REAL_RANDINT, REAL_CHOICE = random.randint, random.choice      # ll.random IS the random module: put these back


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the rules: players (some bots), state."""
    def __init__(self, n, bots=()):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"} if i not in bots else set(), "bot": i in bots,
                                  "role": "player", "team": None} for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=2, bots=(), **opts):
    g = ll.Landlord()
    room = Room(n, bots)
    s = room.state = g.new_state({"length": "last", "auction": "off", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    g.begin(room, s)
    return g, room, s


def rig(seq):
    """Make random.randint (the two dice) and random.choice (the Rush die) give these values in turn."""
    it_d, faces = iter(seq[0]), iter(seq[1])
    ll.random.randint = lambda a, b: next(it_d, None) or REAL_RANDINT(a, b)

    def choice(xs):
        if xs is ll.RUSH_FACES:
            return next(faces)
        return REAL_CHOICE(xs)
    ll.random.choice = choice


def unrig():
    ll.random.randint = REAL_RANDINT
    ll.random.choice = REAL_CHOICE


def bot_game(dice, seed):
    random.seed(seed)
    g, room, s = new_game(4, bots=(0, 1, 2, 3), dice=dice, auction="on")
    clock = [time.time()]
    real = time.time
    time.time = lambda: clock[0]          # the game reads time.time() for trade deadlines: run it on the sim clock
    try:
        for _ in range(200000):
            if s["over"]:
                break
            clock[0] += 1.3
            g.tick(room, clock[0])
    finally:
        time.time = real
    return s


def main():
    print("1. The Rush die")
    g, room, s = new_game(dice="rush")
    rig(([2, 3], [2]))                                    # 2 + 3 + 2 = 7 steps
    check(g.play(room, s, 0, "roll", {}) is None and s["pos"][0] == 7 and s["last"]["steps"] == 7,
          "a number face adds its steps (2 + 3 + 2 -> square 7)")
    unrig()

    g, room, s = new_game(dice="rush")
    rig(([1, 2], ["rush"]))
    s["pos"][0] = 2                                        # 2 + 3 = square 5, a property nobody owns
    g.play(room, s, 0, "roll", {})
    check(s["phase"] == "buy" and s["pos"][0] == 5 and s["rush_due"], "Rush waits while you decide on the place you landed on")
    g.play(room, s, 0, "buy", {})
    check(s["owner"][5] == 0 and s["pos"][0] == 7 and s["phase"] == "buy",
          "after buying, the Rush move dashes on to the next place nobody owns (7) and offers it")
    check(s["last"].get("dash") and s["last"]["chain"]["to"] == 5, "the Rush move carries the move before it, for the page")
    unrig()

    g, room, s = new_game(dice="rush")
    rig(([1, 4], ["shortcut"]))
    g.play(room, s, 0, "roll", {})
    check(s["phase"] == "shortcut" and s["shortcut"] == [1, 4, 5], "Shortcut offers one die or both")
    check(g.play(room, s, 0, "shortcut", {"steps": 2}) is not None, "a step count that isn't on the dice is refused")
    g.play(room, s, 0, "shortcut", {"steps": 4})
    check(s["pos"][0] == 4 and s["phase"] == "buy", "picking 4 moves 4 squares (OCE Server, up for sale)")
    unrig()

    g, room, s = new_game(dice="rush")
    rig(([2, 2], [2]))
    g.play(room, s, 0, "roll", {})
    check(s["phase"] == "warp" and not s["again"], "triples (2, 2 and a 2) let you warp, and don't roll again")
    check(g.play(room, s, 0, "warp", {"sq": 0}) is not None, "you can't warp onto the square you're on")
    g.play(room, s, 0, "warp", {"sq": 39})
    check(s["pos"][0] == 39 and s["phase"] == "buy", "warping to The Crown Vault offers it to buy")
    unrig()

    g, room, s = new_game(dice="rush")
    s["jail"][0], s["pos"][0] = 1, ll.TIMEOUT
    rig(([3, 3], ["rush"]))
    g.play(room, s, 0, "roll", {})
    check(s["pos"][0] == 16 and not s["rush_due"], "a roll in Jail never uses the Rush die (doubles out: 6 steps only)")
    unrig()

    g, room, s = new_game(dice="rush", )
    rig(([2, 3], ["rush"]))
    s["pos"][0] = 25                                       # 25 + 5 = Reported!
    g.play(room, s, 0, "roll", {})
    check(s["pos"][0] == ll.TIMEOUT and not s["rush_due"] and s["phase"] == "done", "Reported! cancels a pending Rush")
    unrig()

    g, room, s = new_game(dice="rush")
    for q in ll.OWNABLE:
        s["owner"][q] = 0                                  # everything is ours: nowhere to rush
    rig(([2, 3], ["rush"]))
    g.play(room, s, 0, "roll", {})
    check(s["phase"] in ("done", "roll") and s["pos"][0] == 5 and not s["rush_due"],
          "with nowhere to rush to, the turn just carries on")
    unrig()

    print("2. Landings and rent per square")
    g, room, s = new_game()
    s["owner"][5] = 1
    s["pos"][0] = 2
    rig(([1, 2], []))
    g.play(room, s, 0, "roll", {})
    check(s["landed"][5] == 1 and s["earned"][5] == ll.SPACES[5]["rent"][0], "a landing and its rent are counted on the square")
    unrig()

    print("3. Finishing a set")
    g, room, s = new_game()
    s["owner"][1] = 0
    s["pos"][0] = 0
    rig(([1, 1], []))
    g.play(room, s, 0, "roll", {})
    g.play(room, s, 0, "buy", {})
    check(s["set_last"] and s["set_last"]["group"] == "spawn" and "whole Spawn Point set" in s["log"][-1]["text"],
          "buying the last place of a set logs it and flags it for the page")
    unrig()
    g, room, s = new_game()
    s["owner"][5], s["owner"][7], s["owner"][9] = 0, 0, 1
    now = time.time()
    g.offer(room, s, 0, {"to": 1, "give": {"cash": 200}, "get": {"sq": [9]}}, now)
    g.respond(room, s, 1, True)
    check(s["set_last"]["group"] == "arcade" and s["set_last"]["seat"] == 0, "a trade that finishes a set flags it too")

    print("4. Build on the set, Raise it for me")
    g, room, s = new_game()
    for q in ll.GROUPS["arcade"]:
        s["owner"][q] = 0
    s["level"][5] = 1
    err = g.play(room, s, 0, "build_set", {"sq": 7})
    check(err is None and [s["level"][q] for q in ll.GROUPS["arcade"]] == [1, 1, 1], "Build on the set evens the set up first")
    g.play(room, s, 0, "build_set", {"sq": 7})
    check([s["level"][q] for q in ll.GROUPS["arcade"]] == [2, 2, 2], "then one more house on each")
    s["cash"][0] = 10
    check(g.play(room, s, 0, "build_set", {"sq": 7}) is not None, "with no cash it says why")
    s["turn"], s["phase"] = 0, "debt"
    s["owner"][39] = 0
    s["debt"] = {"amount": 150, "to": None, "why": "tax", "each": 0}
    g.play(room, s, 0, "raise", {})
    check(s["cash"][0] >= 150 and s["phase"] == "debt" and s["mort"][39], "Raise it for me mortgages the odd place first and doesn't pay")
    check(sum(s["level"][q] for q in ll.GROUPS["arcade"]) == 6, "...and leaves the houses alone when that's enough")
    check(g.play(room, s, 0, "pay", {}) is None and s["phase"] in ("done", "roll"), "then Pay works")

    print("5. Bots say what would swing a trade")
    random.seed(4)
    g, room, s = new_game(2, bots=(1,))
    s["owner"][37] = 1
    s["cash"][0] = 3000
    now = time.time()
    g.offer(room, s, 0, {"to": 1, "give": {"cash": 50}, "get": {"sq": [37]}}, now)
    g.bot_move(room, s, 1)
    line = s["log"][-1]["text"]
    check(s["owner"][37] == 1 and "Add about $" in line, "the bot turns down $50 for ACE Tower and names a price")
    extra = int(line.split("$")[1].split(" ")[0])
    g.offer(room, s, 0, {"to": 1, "give": {"cash": 50 + extra}, "get": {"sq": [37]}}, now)
    g.bot_move(room, s, 1)
    check(s["owner"][37] == 0, f"offering that much more (${50 + extra}) gets the deal")

    print("6. Whole bot games")
    rounds = {}
    for dice in ("classic", "rush"):
        rs = []
        for seed in range(12):
            st = bot_game(dice, seed)
            if not st["over"]:
                check(False, f"{dice} bot game {seed} ends")
            rs.append(st["round"])
        rounds[dice] = statistics.median(rs)
        print(f"        {dice}: rounds {sorted(rs)}")
        check(len(rs) == 12, f"{dice}: 12 bot games played, median {rounds[dice]} rounds")
    check(rounds["rush"] < rounds["classic"], f"the Rush die makes games shorter ({rounds['rush']} vs {rounds['classic']} rounds)")

    print()
    print("FAILED: " + "; ".join(FAILS) if FAILS else "all good")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
