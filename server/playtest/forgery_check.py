"""Bot + rules test for ACE Forgery (server/games/forgery.py). No server, no browser: runs the rules directly.

    python server/playtest/forgery_check.py

What it checks:
  1. Secrets: nobody but the artists is ever sent the title before the forger's guess (watchers, the forger),
     and no artist is told who the forger is.
  2. The forger's peek: halfway through drawing each forger gets ONE artist's drawing (the fullest one).
  3. Scoring: a caught forger, a forger who gets away (a tie counts as away), stars, the title guess.
  4. Two forgers from 7 players, and "Everyone forges once" gives each seat exactly one go.
  5. Junk from a broken page (bad strokes, bad votes) is refused or cleaned, never a crash.
  6. Whole games with bots only, at every player count, always finish.
It prints one line per check and exits 1 if any failed (so it can sit next to preflight.py).
"""
import json
import os
import random
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                 # server/ on the path, like server.py runs it

# A pretend clock, so the 75 second drawing clock takes no real time.
NOW = [1_000_000.0]
time.time = lambda: NOW[0]

from games.forgery import Forgery, clean_strokes  # noqa: E402  (after the clock swap on purpose)

FAILS = []


def check(ok, what):
    print(("ok    " if ok else "FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room: players (all bots here, or people for the hand-played rounds)."""
    def __init__(self, n, bots=True):
        self.players = {f"p{i}": {"name": f"P{i + 1}", "sids": {"x"}, "bot": bots, "role": "player", "team": None}
                        for i in range(n)}
        self.state = None
        self._standing_in = None

    def is_host(self, pid):
        return pid == "p0"


GAME = Forgery()


def new_game(n, bots=False, **options):
    room = Room(n, bots)
    s = room.state = GAME.new_state({k: str(v) for k, v in options.items()})
    s["seats"] = list(room.players)
    s["started"] = True
    err = GAME.begin(room, s)
    assert not err, err
    return room, s


def view(room, s, seat):
    """The JSON text one seat (or a watcher, None) would be sent."""
    return json.dumps(GAME.game_view(room, s, seat))


def run(room, seconds):
    """Let the game's clock run for `seconds` of pretend time."""
    end = NOW[0] + seconds
    while NOW[0] < end:
        NOW[0] += 0.25
        GAME.tick(room, NOW[0])


LINE = {"c": "#1b1b24", "w": 10, "p": [100, 100, 300, 300]}

# ---- 1. Secrets -----------------------------------------------------------------------------------------------
room, s = new_game(5, peek="on")
title, forger = s["title"], s["forgers"][0]
artists = [i for i in range(5) if i != forger]
check(all(title in view(room, s, a) for a in artists), "every artist is told the title")
check(title not in view(room, s, forger), "the forger is not told the title")
check(title not in view(room, s, None), "a watcher (the TV) is not told the title")
check(all('"forger"' not in view(room, s, a) for a in artists), "no artist is told who the forger is")

# ---- 2. The peek ------------------------------------------------------------------------------------------------
big = artists[2]
for a in artists:
    pts = [10, 10, 20, 20] * (10 if a == big else 1)
    GAME.play(room, s, a, "draft", {"strokes": [{"c": "#e5484d", "w": 8, "p": pts}]})
check(s["hidden"][forger]["peek"] is None, "no peek before halfway")
run(room, 40)                                            # 75 s clock: halfway is 37.5 s
peek = s["hidden"][forger]["peek"]
check(peek is not None and peek["seat"] == big, "at halfway the forger peeks at the fullest drawing")
check(all(s["hidden"][a].get("peek") is None for a in artists), "artists get no peek")
check(title not in view(room, s, forger), "the peek doesn't carry the title")

# Everyone hangs a picture: the phase ends early, the gallery goes up.
for i in range(5):
    GAME.play(room, s, i, "done", {"strokes": [LINE]})
GAME.tick(room, NOW[0])
check(s["phase"] == "vote" and len(s["pub"]["gallery"]) == 5, "everyone hung a picture: the gallery is up")
check(title not in view(room, s, None) and title not in view(room, s, forger), "still no title for watchers/forger while voting")

# ---- 3. Scoring: caught -----------------------------------------------------------------------------------------
check(GAME.play(room, s, artists[0], "vote", {"suspect": artists[0]}) is not None, "you can't vote for yourself")
check(GAME.play(room, s, artists[0], "vote", {"suspect": forger, "star": artists[0]}) is not None, "you can't star yourself")
check(GAME.play(room, s, artists[0], "vote", {"suspect": "x"}) is not None, "a junk vote is refused")
for a in artists:
    GAME.play(room, s, a, "vote", {"suspect": forger, "star": forger})
GAME.play(room, s, forger, "vote", {"suspect": artists[0], "star": artists[1]})
GAME.tick(room, NOW[0])
check(s["phase"] == "guess" and s["caught"] == [forger], "4 votes on the forger: caught")
check(all(s["scores"][a] == 1 + (1 if a == artists[1] else 0) for a in artists), "each artist +1 for the right vote (+1 star)")
check(s["scores"][forger] == 4, "the forger gets 4 stars and no escape points")
check(GAME.play(room, s, artists[0], "name", {"title": title}) is not None, "an artist can't name the title")
GAME.play(room, s, forger, "name", {"title": title})
GAME.tick(room, NOW[0])
check(s["phase"] == "reveal" and s["scores"][forger] == 6, "the forger names the title: +2")

# ---- 3b. Scoring: a tie means the forger got away ---------------------------------------------------------
run(room, 11)                                           # reveal -> round 2
check(s["phase"] == "draw" and s["round"] == 2, "the reveal moves on to round 2")
f2 = s["forgers"][0]
check(f2 != forger, "a different forger in round 2")
others = [i for i in range(5) if i != f2]
before = list(s["scores"])
for i in range(5):
    GAME.play(room, s, i, "done", {"strokes": [LINE]})
GAME.tick(room, NOW[0])
# 2 votes on the forger, 2 on one artist, 1 on another: a tie with an artist = got away.
targets = {others[0]: f2, others[1]: f2, others[2]: others[3], others[3]: others[2], f2: others[2]}
for voter, sus in targets.items():
    GAME.play(room, s, voter, "vote", {"suspect": sus})
GAME.tick(room, NOW[0])
check(s["caught"] == [] and s["scores"][f2] - before[f2] == 3, "a tie with an artist: the forger gets away, +3")
wrong = next(t for t in s["pub"]["titles"] if t != s["title"])
GAME.play(room, s, f2, "name", {"title": wrong})
check(GAME.play(room, s, f2, "name", {"title": s["title"]}) is not None, "the forger can't change their guess")
GAME.tick(room, NOW[0])
check(s["scores"][f2] - before[f2] == 3, "a wrong title scores nothing")
check(len(s["pub"]["titles"]) == 6 and s["title"] in s["pub"]["titles"], "six titles to pick from, the real one among them")

# ---- 4. Two forgers, and everyone forges once ------------------------------------------------------------------
room, s = new_game(7, rounds="lap")
check(len(s["forgers"]) == 2 and s["pub"]["rounds"] == 4, "7 players: 2 forgers a round, 4 rounds for everyone to forge once")
check(all(s["hidden"][f] == {"role": "forger", "peek": None} for f in s["forgers"]), "forgers aren't told about each other")
room, s = new_game(7, rounds="lap", forgers="one")
check(len(s["forgers"]) == 1 and s["pub"]["rounds"] == 7, "'Always 1 forger' with 7 players: 7 rounds")
forged = []
room, s = new_game(6, rounds="lap")
for _ in range(s["pub"]["rounds"]):
    forged += s["forgers"]
    if s["round"] < s["pub"]["rounds"]:
        s["round"] += 1
        GAME.start_round(room, s)
check(sorted(forged) == list(range(6)), "'Everyone forges once': each of 6 seats forges exactly once")

# ---- 5. Junk from a broken page ----------------------------------------------------------------------------------
check(clean_strokes("nope") is None and clean_strokes([]) == [], "a drawing that isn't a list is refused")
junk = [{"c": "red", "w": 5, "p": [1, 2]}, {"c": "#00ff00", "w": "x", "p": [1, 2]}, {"c": "#00FF00", "w": 999, "p": [-50, 9000, 1, 2]},
        {"c": "#000000", "w": 4, "p": [1, 2, 3]}, 7]
cleaned = clean_strokes(junk)
check(cleaned == [{"c": "#00ff00", "w": 60, "p": [0, 750, 1, 2]}], "bad strokes dropped, sizes and points clamped onto the sheet")
huge = [{"c": "#000000", "w": 4, "p": [5, 5] * 5000}] * 10
check(sum(len(st["p"]) for st in clean_strokes(huge)) <= 16000, "a huge drawing is cut to the size limit")
room, s = new_game(4)
check(GAME.play(room, s, 0, "done", {"strokes": []}) is not None, "an empty drawing can't be hung")
check(GAME.play(room, s, 0, "vote", {"suspect": 1}) is not None, "no voting while drawing")

# ---- 6. Whole bot games ------------------------------------------------------------------------------------------
random.seed(7)
stuck = 0
for n in range(4, 11):
    for opts in ({}, {"peek": "off", "rounds": "3"}, {"forgers": "one", "clock": "60"}):
        room, s = new_game(n, bots=True, **opts)
        start = NOW[0]
        while not s["over"] and NOW[0] - start < 3600:
            NOW[0] += 0.5
            GAME.tick(room, NOW[0])
        stuck += not s["over"]
        if s["over"]:
            h = json.loads(view(room, s, None)).get("history", [])
            if len(h) != s["pub"]["rounds"]:
                stuck += 1
check(stuck == 0, "bots finish every game (4-10 players, 3 option sets) and the end album has every round")

print()
print(f"{len(FAILS)} check(s) failed." if FAILS else "All Forgery checks passed.")
sys.exit(1 if FAILS else 0)
