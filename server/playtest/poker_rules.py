"""Rules test for Ace Poker Night (server/games/poker.py). Runs in a few seconds, no server or browser needed:

    python server/playtest/poker_rules.py

Checks:
  1. Points are never made or lost: after every hand of hundreds of all-bot games (every option mix:
     bomb pots, run it twice, 7-2 bounty, rebuys) the chips on the table equal the starting stacks
     plus the rebuys.
  2. Run it twice: with everyone all in before the river, two boards are dealt, they share the cards
     that were already out, no card shows up twice, and each pot is split in two halves.
  3. Bomb pots: the right hands are bombs, everyone puts in two big blinds, the hand starts on the flop.
  4. 7-2 bounty: a 7-2 win at a showdown pays straight away; after an uncontested win it pays only
     once the winner shows; it's never paid twice.
  5. Rebuys: someone out can buy back in (up to the limit), the game waits for them when only one
     player is left, and is called once the wait runs out.
  6. Rabbit hunt: only after a hand everyone folded, and its cards are exactly what the deck would
     have dealt.
"""
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import poker as pk                              # noqa: E402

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
    g = pk.Poker()
    room = Room(n, bots)
    s = room.state = g.new_state(opts)
    s["seats"] = list(room.players)
    s["started"] = True
    g.begin(room, s)
    return g, room, s


def total(s):
    return sum(s["chips"]) + sum(s["put"]) if s["phase"] == "betting" else sum(s["chips"])


def bot_game(opts, n, seed, max_hands=60):
    """All seats are played by the bot logic (the rebuy seats are 'people' who always rebuy)."""
    random.seed(seed)
    people = (0, 1) if opts.get("rebuy", "0") != "0" else ()
    g, room, s = new_game(n, bots=[i for i in range(n) if i not in people], **opts)
    # Bots normally deal a few hundred random boards per move to judge their hand; 30 is plenty here
    # (this checks the bookkeeping, not how well they play) and keeps the test quick.
    real = g._equity
    g._equity = lambda hole, board, opponents, sims=30: real(hole, board, opponents, sims=30)
    start = int(s["options"]["stack"]) * n
    bad = None
    for _ in range(5000):
        if s["over"] or s["hand"] > max_hands:
            break
        if s["phase"] == "betting":
            i = s["turn"]
            err = g.bot_move(room, s, i)            # people are played by the same logic here
            if err:
                return f"bot error: {err}"
        else:
            for i in people:
                if g._can_rebuy(room, s, i):
                    g.play(room, s, i, "rebuy", {})
            g._next_hand(room, s) if s["phase"] == "between" and not s["over"] else None
        want = start + sum(s["rebuys"]) * int(s["options"]["stack"])
        if total(s) != want:
            bad = f"hand {s['hand']}: {total(s)} points on the table, expected {want}"
            break
    return bad


def rig(g, room, s, hands, deck_tail):
    """Re-deal the current hand: these hole cards, and the deck pops `deck_tail` in order next."""
    used = set(c for h in hands for c in h) | set(deck_tail)
    rest = [r + u for r in pk.RANKS for u in pk.SUITS if r + u not in used]
    s["deck"] = rest + list(reversed(deck_tail))
    for i, h in enumerate(hands):
        s["hands"][i] = list(h)
        s["rec"]["hole"][str(i)] = list(h)


def main():
    print("1. No points made or lost (all-bot games, every option mix)")
    mixes = [{}, {"bomb": "5"}, {"rit": "on"}, {"seventwo": "3"}, {"rebuy": "3"},
             {"bomb": "5", "rit": "on", "seventwo": "1", "rebuy": "1", "blinds": "100", "stack": "500"}]
    for k, opts in enumerate(mixes):
        errs = [e for e in (bot_game(opts, n, seed=100 * k + n) for n in (2, 4, 7)) if e]
        check(not errs, f"options {opts or 'default'}: " + (errs[0] if errs else "every hand adds up"))

    print("2. Run it twice")
    random.seed(7)
    g, room, s = new_game(2, rit="on")
    # Heads-up: seat 1 is the button / small blind and acts first. Rig AA vs KK, then all in pre-flop.
    deck_tail = ["2c", "3d", "8h", "9s", "Jc", "4h", "5d", "6c", "Qs", "Th", "7s", "4c", "5s"]
    rig(g, room, s, [["Ah", "Ad"], ["Kh", "Kd"]], deck_tail)
    g.play(room, s, s["turn"], "allin", {})
    g.play(room, s, s["turn"], "call", {})
    res = s["results"] or {}
    b1, b2 = s["board"], res.get("board2") or []
    check(len(b1) == 5 and len(b2) == 5, "two full boards dealt")
    check(len(set(b1) | set(b2)) == 10, "the second board is all new cards (all in before the flop)")
    seen = b1 + b2 + s["hands"][0] + s["hands"][1]
    check(len(seen) == len(set(seen)), "no card shows up twice")
    pots = res.get("pots") or []
    check(len(pots) == 2 and {p.get("run") for p in pots} == {1, 2}, "one result per board")
    check(sum(p["amount"] for p in pots) == 2000 and abs(pots[0]["amount"] - pots[1]["amount"]) <= 1,
          "the pot is split in two halves")
    check(sum(s["chips"]) == 2000, "chips add up after two runs")
    # All in on the flop: the second board keeps the flop
    random.seed(8)
    g, room, s = new_game(2, rit="on")
    g.play(room, s, s["turn"], "call", {})
    g.play(room, s, s["turn"], "check", {})
    check(s["street"] == "flop", "flop dealt")
    flop = list(s["board"])
    g.play(room, s, s["turn"], "allin", {})
    g.play(room, s, s["turn"], "call", {})
    b2 = (s["results"] or {}).get("board2") or []
    check(b2[:3] == flop and s["board"][:3] == flop and len(b2) == 5, "both boards keep the flop that was out")
    # Off: one board as before
    random.seed(9)
    g, room, s = new_game(2)
    g.play(room, s, s["turn"], "allin", {})
    g.play(room, s, s["turn"], "call", {})
    check("board2" not in (s["results"] or {}), "run it twice off: one board")

    print("3. Bomb pots")
    random.seed(10)
    g, room, s = new_game(3, bomb="5")
    hands_seen = []
    for _ in range(12):
        if s["over"]:
            break
        if s["phase"] == "betting":
            hands_seen.append((s["hand"], s["bomb"], s["street"], len(s["board"]), sum(s["put"]), s["big"]))
            while s["phase"] == "betting":
                i = s["turn"]
                g.play(room, s, i, "check" if s["to_call"] - s["bet"][i] <= 0 else "fold", {})
        g._next_hand(room, s)
    bombs = [h for h in hands_seen if h[1]]
    check(bombs and all(h[0] % 5 == 0 for h in bombs), "bomb pots on hands 5, 10 ...")
    check(all(h[2] == "flop" and h[3] == 3 for h in bombs), "bomb pots start on the flop")
    check(all(h[4] == 3 * 2 * h[5] for h in bombs), "everyone puts in two big blinds")
    check(all(not h[1] for h in hands_seen if h[0] % 5), "other hands are normal")

    print("4. 7-2 bounty")
    random.seed(11)
    g, room, s = new_game(3, seventwo="3")
    # Seat holding 7-2 vs two weak hands, check it down; board helps the 7.
    rig(g, room, s, [["7h", "2c"], ["4d", "5s"], ["3h", "6c"]],
        ["Ks", "7d", "9c", "Qh", "As", "Jd", "Kc", "Td", "9h"])
    while s["phase"] == "betting":
        i = s["turn"]
        g.play(room, s, i, "check" if s["to_call"] - s["bet"][i] <= 0 else "call", {})
    res = s["results"] or {}
    won = {w for p in res.get("pots", []) for w in p["winners"]}
    check(won == {0}, "the 7-2 wins the showdown (rigged)")
    check((res.get("bounty") or {}).get("amount") == 2 * 3 * s["big"], "bounty paid at the showdown: 3 BB from each")
    check(sum(s["chips"]) == 3000, "chips add up with the bounty")
    g.play(room, s, 0, "show", {})
    check(s["pstats"][0]["bounties"] == 1, "not paid twice")
    # Uncontested: needs Show
    random.seed(12)
    g, room, s = new_game(3, seventwo="1")
    rig(g, room, s, [["7h", "2c"], ["4d", "5s"], ["3h", "8d"]], ["Ks", "7d", "9c", "Qh", "As"])
    while s["phase"] == "betting":
        i = s["turn"]
        if i == 0:
            g.play(room, s, i, "raise", {"to": s["to_call"] * 3})
        else:
            g.play(room, s, i, "fold", {})
    check(not (s["results"] or {}).get("bounty"), "no bounty until the winner shows")
    v = g.game_view(room, s, 0)
    check(v["canClaim72"], "the winner is offered the claim")
    chips = s["chips"][0]
    g.play(room, s, 0, "show", {})
    check(s["chips"][0] == chips + 2 * s["big"], "showing 7-2 collects 1 BB from each")
    check(not g.game_view(room, s, 0)["canClaim72"], "the claim goes away once paid")

    print("5. Rebuys")
    random.seed(13)
    g, room, s = new_game(2, rebuy="1")
    g.play(room, s, s["turn"], "allin", {})
    g.play(room, s, s["turn"], "call", {})
    loser = next((i for i in range(2) if s["out"][i]), None)
    if loser is None:                                      # a split: try again until someone busts
        for seed in range(14, 40):
            random.seed(seed)
            g, room, s = new_game(2, rebuy="1")
            g.play(room, s, s["turn"], "allin", {})
            g.play(room, s, s["turn"], "call", {})
            loser = next((i for i in range(2) if s["out"][i]), None)
            if loser is not None:
                break
    check(loser is not None and not s["over"] and s["rebuy_wait"], "heads-up bust with a rebuy left: the table waits")
    check(g.game_view(room, s, loser)["myRebuy"]["can"], "the busted player is offered a rebuy")
    check(g.play(room, s, 1 - loser, "rebuy", {}) is not None, "someone with points can't rebuy")
    check(g.play(room, s, loser, "rebuy", {}) is None and not s["out"][loser], "rebuy works")
    check(s["chips"][loser] == 1000 and not s["rebuy_wait"], "fresh stack, the game goes on")
    g._next_hand(room, s)
    check(s["phase"] == "betting" and not s["over"], "next hand dealt to both")
    check(g.play(room, s, loser, "rebuy", {}) is not None, "can't rebuy while still in")
    # Out again with no rebuys left: the game ends at once
    while not s["over"]:
        if s["phase"] == "betting":
            g.play(room, s, s["turn"], "allin" if s["to_call"] - s["bet"][s["turn"]] < s["chips"][s["turn"]] else "call", {})
        else:
            if any(g._can_rebuy(room, s, i) for i in range(2)):
                # the other player busted with their rebuy left: let the wait run out
                g._next_hand(room, s)
                break
            g._next_hand(room, s)
    check(s["over"], "the game is called once nobody can rebuy (or the wait runs out)")

    print("6. Rabbit hunt")
    random.seed(20)
    g, room, s = new_game(3)
    check(g.play(room, s, 0, "rabbit", {}) is not None, "not during a hand")
    deck = list(s["deck"])
    while s["phase"] == "betting":
        g.play(room, s, s["turn"], "fold", {})
    want = [deck[-2], deck[-3], deck[-4], deck[-6], deck[-8]]     # burn, flop x3, burn, turn, burn, river
    check(g.game_view(room, s, 1)["canRabbit"], "offered after everyone folded")
    g.play(room, s, 1, "rabbit", {})
    check(s["rabbit"] == want, "the cards the deck would have dealt")
    check(not g.game_view(room, s, 1)["canRabbit"], "only once a hand")
    g._next_hand(room, s)
    check(s["rabbit"] is None, "cleared on the next deal")

    print()
    if FAILS:
        print(f"{len(FAILS)} check(s) failed")
        sys.exit(1)
    print("All poker rules checks passed")


if __name__ == "__main__":
    main()
