"""Rules test for Read the Room (server/games/readroom.py). Runs in about a second, no server or browser needed:

    python server/playtest/readroom_rules.py

Checks:
  1. Every line of party/readroom/prompts.txt reads, there are enough of each kind for the longest game, and no
     question is in the bank twice.
  2. Fresh questions: two games in a row don't repeat a question while unseen ones are left.
  3. The lobby view works before a game starts. The Split: a side counts the moment it's tapped, the phase waits for the count, a side-only player is in the
     split but scores nothing, and a count that no longer fits your side is dropped.
  4. The Stray: the one lone picker takes it, two lone pickers = nobody, no Stray when the room didn't agree, and
     the top score holding the Stray doesn't win.
  5. Hot seats go to people before bots; "Everyone gets a hot seat" makes one lap per person.
  6. Whole games of bots + people at 3..10 players finish, with awards that name real seats.
"""
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import readroom as rr                            # noqa: E402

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
    g = rr.ReadTheRoom()
    room = Room(n, bots)
    s = room.state = g.new_state({"rounds": "9", "clock": "30", "stray": "on", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def goto(g, room, s, kind):
    """Skip rounds (nobody answers) until a round of this kind is being answered."""
    for _ in range(40):
        if s["phase"] == "answer" and s["pub"]["card"]["kind"] == kind:
            return True
        g.end_phase(room, s)
    return False


def main():
    print("1. Question bank")
    bank = rr.ReadTheRoom().bank()
    lines = [ln for ln in rr.ReadTheRoom().lines("prompts.txt") if not ln.startswith("[")]
    total = sum(len(v) for v in bank.values())
    check(total == len(lines), f"all {len(lines)} question lines read ({total} parsed)")
    for kind in rr.KINDS:
        texts = [q[0] for q in bank[kind]]
        check(len(texts) >= rr.EACH_HOT_ROUNDS_CAP // 3 * 2, f"[{kind}] has {len(texts)} questions")
        check(len(set(texts)) == len(texts), f"[{kind}] has no question twice")
    check(all("{name}" in q[0] for q in bank["hot"]), "every Hot Seat question names the hot seat")

    print("2. Fresh questions")
    for k in rr.KINDS:
        rr.RECENT[k].clear()
    new_game(rounds="12")
    new_game(rounds="12")
    dealt = [q[0] for k in rr.KINDS for q in rr.RECENT[k]]
    check(len(dealt) == 24 and len(set(dealt)) == 24, "the second game shares no question with the first")

    print("3. The Split")
    lobby = rr.ReadTheRoom()
    ls = lobby.new_state({})
    try:
        lobby.game_view(Room(3), ls, None)
        lobby.waiting_on(Room(3), ls)
        check(True, "the lobby (no game yet) can be viewed")
    except Exception as e:                                      # noqa: BLE001 - any crash here is the failure
        check(False, f"the lobby view crashed: {e!r}")
    g, room, s = new_game(4)
    check(goto(g, room, s, "split"), "reached a Split round")
    check(g.play(room, s, 0, "split", {"side": 0}) is None, "tapping a side is accepted on its own")
    check(0 not in g.game_view(room, s, 0)["answered"], "a side alone doesn't show as done")
    for i in (1, 2, 3):
        g.play(room, s, i, "split", {"side": 1, "count": 1})
    check(0 in g.waiting_on(room, s), "the phase still waits for the count")
    check(g.play(room, s, 0, "split", {"count": 0}) is not None, "count 0 refused when you're on the first side")
    g.play(room, s, 0, "split", {"count": 2})
    check(g.answers(s)[0] == {"side": 0, "count": 2}, "the count joins the side already sent")
    g.play(room, s, 0, "split", {"side": 1})
    check(g.answers(s)[0] == {"side": 1, "count": 2}, "switching side keeps a count that still fits")
    g.play(room, s, 3, "split", {"side": 0, "count": 4})
    g.play(room, s, 3, "split", {"side": 1})
    check(g.answers(s)[3]["count"] is None, "switching side drops a count that no longer fits")
    before = list(s["scores"])
    g.end_phase(room, s)
    rv = s["pub"]["reveal"]
    check(rv["first"] == 0 and rv["second"] == 4, "side-only player still counts in the split")
    check(s["scores"][3] == before[3], "but scores nothing")

    print("4. The Stray")
    g, room, s = new_game(5)
    check(goto(g, room, s, "crowd"), "reached a Crowd round")
    for i, opt in enumerate([0, 0, 0, 1, 2]):                    # 3 agree; seats 3 and 4 both alone
        g.play(room, s, i, "pick", {"option": opt})
    g.end_phase(room, s)
    check(s["pub"]["stray"] is None, "two lone pickers: nobody takes the Stray")
    g.end_phase(room, s)
    check(goto(g, room, s, "crowd"), "next Crowd round")
    for i, opt in enumerate([1, 1, 1, 1, 3]):
        g.play(room, s, i, "pick", {"option": opt})
    g.end_phase(room, s)
    check(s["pub"]["stray"] == 4 and s["pub"]["reveal"].get("stray") == 4, "one lone picker takes the Stray")
    g.end_phase(room, s)
    check(goto(g, room, s, "crowd"), "another Crowd round")
    for i, opt in enumerate([0, 1, 2, 3, 0]):                    # only one pair: room agreed on 0
        g.play(room, s, i, "pick", {"option": opt})
    g.end_phase(room, s)
    check(s["pub"]["stray"] == 4, "three lone pickers: the Stray stays where it was")
    # The top score holding the Stray doesn't win
    g, room, s = new_game(3)
    s["pub"]["stray"] = 0
    s["scores"] = [20, 15, 12]
    g.finish_game(room, s)
    check(s["over"] and s["winner"] == 1 and "Stray" in s["result"], "top score with the Stray loses to the next best")
    g, room, s = new_game(3, stray="off")
    check(goto(g, room, s, "crowd"), "Stray off: reached a Crowd round")
    for i, opt in enumerate([0, 0, 1]):
        g.play(room, s, i, "pick", {"option": opt})
    g.end_phase(room, s)
    check(s["pub"]["stray"] is None, "Stray off: nobody takes it")

    print("5. Hot seats")
    g, room, s = new_game(6, bots=(0, 2, 4))
    check(s["hot_order"][:3] and set(s["hot_order"][:3]) == {1, 3, 5}, "people get the hot seat before bots")
    g, room, s = new_game(5, bots=(4,), rounds="each")
    check(s["pub"]["rounds"] == 12 and s["kinds"].count("hot") == 4, "one lap each for 4 people = 12 rounds, 4 hot seats")

    print("6. Whole games")
    now = [1_000_000.0]
    real = time.time
    time.time = lambda: now[0]                                     # a pretend clock so clocks take no real time
    try:
        awards_seen = set()
        for n in range(3, 11):
            for rounds in ("6", "9", "each"):
                g, room, s = new_game(n, bots=tuple(range(1, n)), rounds=rounds)
                for _ in range(20000):
                    if s["over"]:
                        break
                    if s["phase"] == "answer" and str(0) not in s["answers"]:   # the one "person" answers too
                        card = s["pub"]["card"]
                        if card["kind"] == "split":
                            g.play(room, s, 0, "split", {"side": 1, "count": random.randint(0, n - 1)})
                        else:
                            g.play(room, s, 0, "pick", {"option": random.randrange(4)})
                    now[0] += 0.5
                    g.tick(room, now[0])
                ok_awards = all(all(0 <= x < n for x in a["seats"]) and a["why"] for a in s["pub"]["awards"] or [])
                check(s["over"] and ok_awards, f"{n} players, rounds {rounds}: finished, "
                                               f"{len(s['pub']['awards'] or [])} awards")
                awards_seen |= {a["id"] for a in s["pub"]["awards"] or []}
        check({"mind", "open", "herd", "poll", "duo"} <= awards_seen, f"awards seen: {sorted(awards_seen)}")
    finally:
        time.time = real

    print()
    print("FAILED: " + "; ".join(FAILS) if FAILS else "All Read the Room rules checks passed.")
    sys.exit(1 if FAILS else 0)


if __name__ == "__main__":
    main()
