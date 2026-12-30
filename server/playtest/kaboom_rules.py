"""Rules test for ACE Kaboom (server/games/kaboom.py). Runs in a few seconds, no server or browser needed:

    python server/playtest/kaboom_rules.py

Checks:
  1. The dictionary loads, every tier has letters, and kaboom/extra.txt gaming words count (NERFED, RESPAWNING).
  2. Words are checked: letters must be in the word, no reuse, no made-up words, champion names only with "clan".
  3. Stuck letters: the letters that blew someone up come back on the next bomb (up to STICK_MAX), the answers stay
     hidden while they do, and a word that beats them unsticks them.
  4. Close shaves: a pass with the fuse nearly out is told at the next blast, never before.
  5. Bot skill options change how likely bots are to know a word.
  6. Whole games of bots + two "people" finish, with history for "How it went" and the record book saved
     (bots never in it).
"""
import os
import random
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs
os.environ["ACE_SHOWBOOK_DIR"] = tempfile.mkdtemp(prefix="kaboom-book-")   # never touch the real record book

from games import kaboom as kb                             # noqa: E402
from games import showbook                                 # noqa: E402

FAILS = []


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


def new_game(n=3, botseats=(), **opts):
    g = kb.Kaboom()
    room = Room(n, botseats)
    s = room.state = g.new_state(opts)
    s["seats"] = list(room.players)
    s["started"] = True
    err = g.begin(room, s)
    assert not err, err
    return g, room, s


def light(g, room, s):
    """Skip the "Get ready" pause: light the first bomb now."""
    s["until"] = 0
    g.tick(room, time.time())
    assert s["phase"] == "lit", s["phase"]


def word_for(s, avoid=()):
    _, common, _ = kb.words()
    return next(w for w in common if s["prompt"] in w and w not in s["used"] and w != s["prompt"]
                and len(w) >= 3 and w not in avoid)


def main():
    random.seed(7)
    print("1. Dictionary")
    every, common, tiers = kb.words()
    check(len(every) > 100000, f"{len(every)} words")
    check(all(len(t) > 50 for t in tiers), "every difficulty tier has plenty of letter groups")
    for w in ("nerfed", "respawning", "skillshot", "teleported", "gank"):
        check(w in every, f"{w.upper()} counts (extra.txt)")
    names = kb.clan_names()
    for w in ("kaisa", "drmundo", "mundo", "jinx", "kayo", "reyna"):
        check(w in names, f"{w.upper()} is a clan name")

    print("2. Checking words")
    g, room, s = new_game(dict="english")
    light(g, room, s)
    holder = s["turn"]
    other = (holder + 1) % 3
    check(g.play(room, s, other, "word", {"word": "anything"}) is not None, "only the holder can throw")
    bad = "zz" if "zz" not in s["prompt"] else "qq"
    check("needs" in (g.play(room, s, holder, "word", {"word": "x" + bad + "x"}) or ""), "letters must be in the word")
    fake = s["prompt"] + "qxjv"
    check("dictionary" in (g.play(room, s, holder, "word", {"word": fake}) or ""), "made-up words are refused")
    w = word_for(s)
    check(g.play(room, s, holder, "word", {"word": w}) is None, f"a real word passes the bomb ({w.upper()})")
    check(s["turn"] != holder, "and it moves to the next player")
    s["prompt"] = w[:2]
    check("used already" in (g.play(room, s, s["turn"], "word", {"word": w}) or ""), "a word can't be used twice")
    # champion names: refused in English, fine with clan words
    s["prompt"] = "ais"
    msg = g.play(room, s, s["turn"], "word", {"word": "kaisa"})
    check(msg and "clan words" in msg, "KAISA is refused in English, with a hint about the option")
    g2, room2, s2 = new_game(dict="clan")
    light(g2, room2, s2)
    s2["prompt"] = "ais"
    check(g2.play(room2, s2, s2["turn"], "word", {"word": "kaisa"}) is None, "and counts with clan words")

    print("3. Stuck letters")
    g, room, s = new_game(stick="stick")
    light(g, room, s)
    first = s["prompt"]
    s["blow_at"] = 0
    g.tick(room, time.time())
    ev = s["event"]
    check(s["phase"] == "boom" and ev["sticks"], "the blast says the letters stick")
    check(ev["could"] == [], "and keeps the answers hidden")
    s["until"] = 0
    g.tick(room, time.time())
    check(s["prompt"] == first and s["event"].get("stuck") == 1, f"next bomb has the same letters ({first.upper()})")
    s["blow_at"] = 0
    g.tick(room, time.time())
    check(not s["event"]["sticks"] and s["event"]["could"], f"after {kb.STICK_MAX} blasts they don't stick, answers shown")
    s["until"] = 0
    g.tick(room, time.time())
    check(s["event"].get("stuck") == 0, "the bomb after that has new letters")
    # a word that beats the letters unsticks them
    s["blow_at"] = 0
    g.tick(room, time.time())
    s["until"] = 0
    g.tick(room, time.time())
    check(s["event"].get("stuck") == 1, "stuck again after a fresh blast")
    g.play(room, s, s["turn"], "word", {"word": word_for(s)})
    check(s["stuck"] == 0, "a word that beats them unsticks them")
    g, room, s = new_game(stick="new")
    light(g, room, s)
    first = s["prompt"]
    s["blow_at"] = 0
    g.tick(room, time.time())
    check(not s["event"]["sticks"] and s["event"]["could"], "with new letters (default) the answers show")

    print("4. Close shaves")
    g, room, s = new_game()
    light(g, room, s)
    holder = s["turn"]
    s["blow_at"] = time.time() + 0.4                   # nearly out
    g.play(room, s, holder, "word", {"word": word_for(s)})
    ev = s["event"]
    check("left" not in ev and "escaped" not in ev, "the pass itself gives nothing away")
    check("lastPass" not in g.game_view(room, s, 0), "nor does the view")
    s["blow_at"] = 0
    g.tick(room, time.time())
    esc = s["event"].get("escaped")
    check(esc and esc["seat"] == holder and esc["left"] < 1, "the blast tells who got rid of it just in time")

    print("5. Bot skill")
    def stumped(level):
        n = 0
        for _ in range(300):
            g, room, s = new_game(2, (0, 1), **{"bots": level})
            light(g, room, s)
            n += not s["bot"]["word"]
        return n
    easy, sharp = stumped("easy"), stumped("sharp")
    check(easy > sharp, f"easy bots get stumped more ({easy}/300) than sharp ones ({sharp}/300)")

    print("6. Whole games and the record book")
    showbook._reset_for_tests()
    finished = 0
    for game_no in range(6):
        g, room, s = new_game(n=4, botseats=(2, 3), lives="2", fuse="short", stick=random.choice(["new", "stick"]))
        clock = time.time()
        for _ in range(20000):
            if s["over"]:
                break
            clock += 0.25
            if s["phase"] in ("ready", "boom"):
                s["until"] = min(s["until"], clock)
            if s["phase"] == "lit" and s["turn"] in (0, 1) and random.random() < 0.35:
                w = word_for(s) if random.random() < 0.8 else None
                if w:
                    g.play(room, s, s["turn"], "word", {"word": w})
            # let fuses run on our clock
            g.tick(room, clock)
        finished += s["over"]
        if game_no == 0:
            v = g.game_view(room, s, 0)
            check(v["history"] and all("chain" in b and "boom" in b for b in v["history"]), "game over view has the bombs")
            check(v["results"] and len(v["results"]) == 4, "and the standings")
    check(finished == 6, f"{finished}/6 games finished")
    rec = showbook.records_view("kaboom")
    check(rec and rec["shows"] == 6, "six games in the record book")
    check(rec and not any(p["name"] in ("P2", "P3") for p in rec["top"]), "no bots in the top words")
    feats = {f["title"]: f for f in (rec or {}).get("feats", [])}
    check({"Longest word", "Quickest throw"} <= set(feats), f"feats saved: {', '.join(feats)}")
    check(all("P2" not in f["name"] and "P3" not in f["name"] for f in feats.values()), "no bot holds a feat")

    print()
    if FAILS:
        print(f"{len(FAILS)} check(s) failed")
        sys.exit(1)
    print("All Kaboom rules checks passed")


if __name__ == "__main__":
    main()
