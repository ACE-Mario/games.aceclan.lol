"""ACE Casino rules check (quick set, no server, no browser): the round tables' moves and payouts, straight on the
table classes with a made-up room and a throwaway wallet file.

    python server/playtest/casino_rules.py

Checks: every roulette bet pays its price; Undo takes back one chip, or a whole Repeat / called bet / layout;
a saved layout goes down all or nothing (no money taken when it can't); bets lock once the ball's spinning;
baccarat's Banker commission comes to exactly 5% over many $1 wins (the leftover cents are carried, Dec 29);
and over a few thousand random rounds every table hands back exactly what it says (balance before - staked + back).
"""
import os
import random
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import wallet  # noqa: E402

# A throwaway wallet file, so the check never touches real saved wallets.
TMP = tempfile.mkdtemp(prefix="ace-casino-test-")
wallet.SAVE_DIR, wallet.SAVE_FILE = TMP, os.path.join(TMP, "wallets.json")

from games.casino_rounds import Roulette, MoneyWheel, Baccarat, ANNOUNCED, WHEEL_PAYS  # noqa: E402

FAILS = []


def check(ok, what):
    if not ok:
        FAILS.append(what)
        print("FAIL", what)


class Room:
    """Just enough of a games-server room for a casino table."""
    def __init__(self, game, code, pids):
        self.players = {p: {"name": p[:6], "sids": ["x"]} for p in pids}
        self.state = game.new_state({"table": code})


def fund(pid, amount):
    wallet.touch(pid, pid[:6])
    wallet.admin("set", pid, amount)


def move(game, room, pid, action, **data):
    return game.handle(room, pid, action, data)


def spin(game, room, forced=None):
    """Play the round out now: start it (optionally with a fixed outcome) and settle it."""
    s = room.state
    game._start(room, s)
    if forced is not None:
        s["outcome"] = forced
    game._settle(room, s)
    s["phase"], s["ends"], s["outcome"] = "open", 0, None


def test_roulette_prices():
    r = Roulette()
    o = {"n": 17, "colour": "black", "pocket": 0}
    check(r.pays("n:17", o) == 36, "straight up pays 35 to 1")
    check(r.pays("n:16-17", o) == 18, "split pays 17 to 1")
    check(r.pays("n:16-17-18", o) == 12, "street pays 11 to 1")
    check(r.pays("n:13-14-16-17", o) == 9, "corner pays 8 to 1")
    check(r.pays("n:13-14-15-16-17-18", o) == 6, "six line pays 5 to 1")
    check(r.pays("black", o) == 2 and r.pays("red", o) == 0, "colours pay even money")
    zero = {"n": 0, "colour": "green", "pocket": 0}
    check(all(r.pays(k, zero) == 0 for k in ("red", "black", "odd", "even", "low", "high")), "zero loses every even-money bet")


def test_undo_and_layouts():
    r, p = Roulette(), "testplayer01"
    room = Room(r, "casino-roulette-1", [p])
    fund(p, 1000)
    for key in ("n:7", "n:7", "red"):
        check(move(r, room, p, "bet", key=key, amount=10) is None, f"bet {key}")
    check(wallet.balance(p) == 970, "three $10 chips taken")
    check(move(r, room, p, "undo") is None and room.state["bets"][p] == {"n:7": 20}, "undo takes back the last chip only")
    check(move(r, room, p, "undo") is None and room.state["bets"][p] == {"n:7": 10}, "undo again: one chip at a time")
    check(move(r, room, p, "undo") is None and p not in room.state["bets"] and room.state["phase"] == "open",
          "undo the last chip: table back to open")
    check(wallet.balance(p) == 1000, "every undo refunded")
    check(move(r, room, p, "undo") == "Nothing to take back.", "undo with nothing down says so")
    # A called bet (neighbours of 0 = 17 chips) goes back in one Undo
    check(move(r, room, p, "announce", bet="voisins", amount=1) is None, "voisins called")
    vo = sum(c for _, c in ANNOUNCED["voisins"])
    check(wallet.balance(p) == 1000 - vo, "voisins took its chips")
    check(move(r, room, p, "undo") is None and wallet.balance(p) == 1000, "one undo takes the whole called bet back")
    # Layouts: all or nothing
    lay = {"n:17": 5, "red": 20, "dozen2": 15}
    check(move(r, room, p, "layout", bets=lay) is None and room.state["bets"][p] == lay, "a layout goes down whole")
    check(move(r, room, p, "undo") is None and wallet.balance(p) == 1000, "one undo takes the whole layout back")
    check(move(r, room, p, "layout", bets={"n:17": 5000}) and wallet.balance(p) == 1000, "too dear: refused, nothing taken")
    check(move(r, room, p, "layout", bets={"n:99": 5}) and wallet.balance(p) == 1000, "a key this table doesn't take: refused")
    check(move(r, room, p, "layout", bets={"red": -5}) and wallet.balance(p) == 1000, "a negative amount: refused")
    check(move(r, room, p, "layout", bets="red") and move(r, room, p, "layout", bets={}), "not a layout: refused")
    # Locked while the ball spins
    move(r, room, p, "bet", key="red", amount=10)
    r._start(room, room.state)
    check(move(r, room, p, "undo") and move(r, room, p, "layout", bets=lay), "no undo or layout once it's spinning")
    r._settle(room, room.state)
    check(not room.state["order"], "the chip list is cleared after each round")
    # Repeat then Undo: the whole repeat comes back
    room.state["phase"] = "open"
    before = wallet.balance(p)
    check(move(r, room, p, "repeat") is None and move(r, room, p, "undo") is None and wallet.balance(p) == before,
          "one undo takes back a whole Repeat")


def test_baccarat_commission():
    b, p = Baccarat(), "testplayer02"
    room = Room(b, "casino-baccarat-1", [p])
    fund(p, 1000)
    banker = {"player": ["2s", "3h"], "banker": ["9s", "Th"], "pt": 5, "bt": 9, "winner": "banker", "order": [],
              "ppair": False, "bpair": False}
    for _ in range(100):
        move(b, room, p, "bet", key="banker", amount=1)
        spin(b, room, dict(banker))
    check(wallet.balance(p) == 1000 + 95, f"100 x $1 Banker wins pay exactly $95 profit (got {wallet.balance(p) - 1000})")
    check(room.state["carry"].get(p) == 0, "no cents left over after 100 wins")
    move(b, room, p, "bet", key="banker", amount=1)
    spin(b, room, dict(banker))
    check(room.state["carry"].get(p) == 95, "one more: 95 cents carried")
    move(b, room, p, "bet", key="banker", amount=10)
    spin(b, room, dict(banker))
    check(room.state["carry"].get(p) == 45, "carried cents join the next win (1095 + 95 = 19.90 + 0.45)")


def test_money_adds_up():
    rnd = random.Random(29)
    for game, code in ((Roulette(), "casino-roulette-1"), (MoneyWheel(), "casino-wheel-1"), (Baccarat(), "casino-baccarat-1")):
        pids = [f"testsum{game.id}{i}"[:20] for i in range(3)]
        room = Room(game, code, pids)
        keys = {"roulette": ["red", "black", "n:0", "n:17", "dozen1", "col3", "n:1-2", "odd"],
                "wheel": list(WHEEL_PAYS), "baccarat": ["player", "banker", "tie", "ppair", "bpair"]}[game.id]
        for p in pids:
            fund(p, 100000)
        for _ in range(1500):
            before = {p: wallet.balance(p) for p in pids}
            for p in pids:
                for _ in range(rnd.randint(0, 3)):
                    move(game, room, p, "bet", key=rnd.choice(keys), amount=rnd.choice((1, 5, 25)))
                if rnd.random() < 0.2:
                    move(game, room, p, "undo")
            if not room.state["bets"]:
                continue
            staked = {p: sum(room.state["bets"].get(p, {}).values()) for p in pids}
            spin(game, room)
            for p in pids:
                res = room.state["results"].get(p, {"staked": 0, "back": 0})
                want = before[p] - staked[p] + res["back"]
                if wallet.balance(p) != want:
                    check(False, f"{game.id}: {p} has {wallet.balance(p)}, should have {want}")
                    return
    check(True, "money adds up")


if __name__ == "__main__":
    for t in (test_roulette_prices, test_undo_and_layouts, test_baccarat_commission, test_money_adds_up):
        t()
    if FAILS:
        print(f"{len(FAILS)} casino check(s) failed")
        sys.exit(1)
    print("casino rules: all good")
