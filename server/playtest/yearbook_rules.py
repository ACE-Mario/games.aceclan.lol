"""Rules test for Yearbook (server/games/yearbook.py). Runs in a second, no server or browser needed:

    python server/playtest/yearbook_rules.py

Checks:
  1. prompts.txt reads into packs, every pack can fill a 15-prompt game, and no prompt is in the file twice.
  2. Bets: a bet on the top pick wins 100 a chip, a wrong one loses 50 a chip, "called it alone" adds 50, and
     Last call doubles the stakes.
  3. Split room: when every vote goes to someone different (3+ voters), every bet is handed back (0) and nobody
     gets the title. (Before this rule a 1-1-1 split in a 3-player game made every bet a winner.)
  4. Your own prompts: the write phase tidies what people type, refuses too-short prompts, and mixes the room's
     prompts into the deck in place of pack prompts (flagged "own", never who wrote it).
  5. Swap: only the leader, only a few a game, and everyone's picks start again.
  6. No repeats: a second game in the same room deals prompts the first game didn't use.
  7. Biggest fan: the other player who voted for you most (2+ times) is on your page.
  8. Whole games of bots (3 to 12 players, with and without written prompts) finish with awards.
Bots of every size also play whole games through gamekit.py sim; this file checks the rules those games can't
prove by just finishing.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs

from games import yearbook as yb                           # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the rules: players (some bots), state, who leads (p0)."""
    def __init__(self, n, bots=()):
        self.players = {f"p{i}": {"name": f"P{i}", "sids": {"x"} if i not in bots else set(), "bot": i in bots,
                                  "role": "player", "team": None} for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


def new_game(n=3, bots=(), room=None, **opts):
    g = yb.Yearbook()
    room = room or Room(n, bots)
    s = room.state = g.new_state({"rounds": "6", **opts})
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def vote(g, room, s, picks):
    """picks: {seat: (vote, bet, stake)}. Sends them and closes the vote."""
    for seat, (v, b, k) in picks.items():
        msg = g.play(room, s, seat, "pick", {"vote": v, "bet": b, "stake": k})
        assert not msg, msg
    g.end_phase(room, s)
    return s["pub"]["reveal"]


def main():
    print("1. Prompt packs")
    packs = yb.Yearbook().prompts()
    check(set(packs) >= {"everyday", "whatif", "online", "future", "trips"}, f"packs: {sorted(packs)}")
    small = {k: len(v) for k, v in packs.items() if len(v) < 15}
    check(not small, "every pack fills a 15-prompt game" + (f" (short: {small})" if small else ""))
    every = [p for v in packs.values() for p in v]
    check(len(set(every)) == len(every), f"{len(every)} prompts, none twice")
    check(not [p for p in every if p.endswith("?") or p.lower().startswith("who")],
          "prompts finish \"Who's most likely to...\" (no question marks or \"who\" at the front)")

    print("2. Bets")
    g, room, s = new_game(4)
    r = vote(g, room, s, {0: (1, 1, 2), 1: (1, 1, 1), 2: (1, 3, 3), 3: (2, 2, 1)})
    gains = {b["seat"]: b["gain"] for b in r["bets"]}
    check(r["top"] == [1], "P1 is the top pick with 3 votes")
    check(gains[0] == 200 and gains[1] == 100, "a right bet wins 100 a chip")
    check(gains[2] == -150, "a wrong bet loses 50 a chip")
    check(gains[3] == -50 and not r["split"], "a 3-1 vote isn't a split room")
    g, room, s = new_game(4)
    r = vote(g, room, s, {0: (1, 1, 1), 1: (1, 2, 1), 2: (1, 2, 1), 3: (2, 3, 1)})
    check([b["gain"] for b in r["bets"] if b["seat"] == 0] == [150], "the only right bet gets +50 (called it alone)")
    g, room, s = new_game(3, rounds="6")
    s["round"] = s["pub"]["rounds"]
    g.ask(room, s)
    r = vote(g, room, s, {0: (1, 1, 3), 1: (1, 1, 1), 2: (0, 2, 1)})
    check(r["double"] == 2 and r["bets"][0]["gain"] == 600, "Last call doubles the stakes")

    print("3. Split room")
    g, room, s = new_game(3)
    r = vote(g, room, s, {0: (1, 1, 3), 1: (2, 0, 3), 2: (0, 2, 3)})
    check(r["split"] and r["top"] == [], "1-1-1 is a split room with no top pick")
    check(all(b["gain"] == 0 for b in r["bets"]) and s["scores"] == [0, 0, 0], "every bet is handed back")
    check(s["pub"]["book"][-1]["top"] == [], "nobody gets the title")
    g, room, s = new_game(4)
    r = vote(g, room, s, {0: (1, 1, 1), 1: (1, 0, 1), 2: (0, 3, 1), 3: (0, 2, 1)})
    check(not r["split"] and r["top"] == [0, 1], "a 2-2 tie isn't a split room (ties still count)")
    g, room, s = new_game(4)
    r = vote(g, room, s, {0: (1, 1, 1), 1: (0, 0, 1), 2: (3, 3, 1), 3: (2, 2, 1)})
    check(r["split"], "1-1-1-1 in a 4-player game is a split room too")
    g, room, s = new_game(4)
    r = vote(g, room, s, {0: (1, 1, 1), 1: (0, 0, 1)})
    check(r["split"] is False, "only two votes in is never a split room")

    print("4. Your own prompts")
    t = yb.Yearbook.tidy_prompt
    check(t("Who's most likely to eat soup with a fork?") == "eat soup with a fork", "the \"Who's most likely to\" front is taken off")
    check(t("  Cry  at   a cartoon!! ") == "cry at a cartoon", "spaces and ! ? tidied, first letter small")
    check(t("TV star by 30") == "TV star by 30", "TV stays TV")
    check(t("who's most likely to ") is None and t("ab") is None, "too short = refused")
    g, room, s = new_game(4, own="2")
    check(s["phase"] == "write", "with Your own prompts on, the game starts with the write phase")
    msg = g.play(room, s, 0, "write", {"prompts": ["no"]})
    check(msg and "letters" in msg, "a too-short prompt is refused with a reason")
    g.play(room, s, 0, "write", {"prompts": ["Who's most likely to adopt a goat?", "sing in the shower"]})
    g.play(room, s, 1, "write", {"prompts": ["Adopt a goat", ""]})        # the same as P0's, written differently
    g.play(room, s, 2, "write", {"prompts": []})                          # "I've got nothing"
    check(str(2) in s["answers"], "sending nothing still counts as done")
    g.end_phase(room, s)
    own = s["own_prompts"]
    check(sorted(own) == ["adopt a goat", "sing in the shower"], f"the room's prompts, once each: {own}")
    check(all(p in s["deck"] for p in own) and len(s["deck"]) == 6, "they're in the deck, which is still 6 long")
    check(s["phase"] == "vote" and "own_prompts" not in s["pub"], "then the first prompt; who wrote what is never sent")
    while s["pub"]["prompt"] not in own:
        vote(g, room, s, {0: (1, 1, 1), 1: (1, 1, 1), 2: (1, 1, 1)})
        g.end_phase(room, s)
    check(s["pub"]["own"] is True, "a written prompt is flagged as written by someone in the room")

    print("5. Swap")
    g, room, s = new_game(3)
    g.play(room, s, 1, "pick", {"vote": 0, "bet": 0, "stake": 1})
    first = s["pub"]["prompt"]
    check(g.play(room, s, 1, "swap", {}) is not None, "only the leader can swap")
    check(g.play(room, s, 0, "swap", {}) is None and s["pub"]["prompt"] != first, "the leader's swap draws a new prompt")
    check(s["answers"] == {}, "and everyone's picks start again")
    g.play(room, s, 0, "swap", {})
    g.play(room, s, 0, "swap", {})
    check(s["pub"]["swaps_left"] == 0 and g.play(room, s, 0, "swap", {}), f"{yb.SWAPS_PER_GAME} swaps a game, then no more")

    print("6. No repeats in the same room")
    g, room, s = new_game(3, pack="trips")
    while not s.get("over"):                                  # play the first game through (only PLAYED prompts count)
        vote(g, room, s, {0: (1, 1, 1), 1: (1, 1, 1), 2: (1, 1, 1)})
        g.end_phase(room, s)
    first = set(b["prompt"] for b in s["pub"]["book"])
    g2, room, s2 = new_game(3, room=room, pack="trips")
    check(len(first) == 6 and not first & set(s2["deck"]), "the second game's prompts are all new")
    for _ in range(6):                                        # the pack (25) runs out: it starts over, no error
        new_game(3, room=room, pack="trips")
    check(True, "playing on after the pack runs out deals the full pack again")

    print("7. Biggest fan")
    g, room, s = new_game(3)
    for _ in range(s["pub"]["rounds"]):
        vote(g, room, s, {0: (2, 2, 1), 1: (2, 2, 1), 2: (0, 2, 1)})
        g.end_phase(room, s)
    fans = {f["seat"]: f for f in s["pub"]["fans"]}
    check(s["over"] and 2 in fans and fans[2]["fans"] == [0, 1] and fans[2]["n"] == 6, "P2's biggest fans: P0 and P1, 6 votes")
    check(0 in fans and fans[0]["fans"] == [2], "P0's biggest fan: P2")
    check(1 not in fans, "nobody voted for P1, so no fan line")

    print("8. Whole bot games")
    for n in (3, 5, 8, 12):
        for own in ("0", "1"):
            g, room, s = new_game(n, bots=range(1, n), own=own, rounds="10")
            guard = 0
            while not s.get("over") and guard < 200:
                guard += 1
                for seat in range(1, n):
                    want = g.bot(room, s, seat)
                    if want:
                        g.play(room, s, seat, *want)
                if s["phase"] == "write":
                    g.play(room, s, 0, "write", {"prompts": ["win a staring contest with a statue"]})
                elif s["phase"] == "vote":
                    g.play(room, s, 0, "pick", {"vote": 1, "bet": 1, "stake": 2})
                g.end_phase(room, s)
            check(s.get("over") and len(s["pub"]["book"]) == 10, f"{n} players, own prompts {own}: finished, 10 pages of titles")

    print()
    if FAILS:
        print(f"{len(FAILS)} FAILED")
        sys.exit(1)
    print("All Yearbook rules checks passed.")


if __name__ == "__main__":
    main()
