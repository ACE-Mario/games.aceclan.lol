"""Rules test for the Hangout Chess Room server (server/games/acechess.py). Runs in a second, no server or browser:

    python server/playtest/chessroom_rules.py

Checks:
  1. Sitting at a second table gets you up from the first (no ghost left in a chair).
  2. Between two people, Rematch is an offer: one press doesn't start a game, the other player's press does, and
     the colours swap. "norematch" turns it down. Against a bot, Rematch starts at once.
  3. Claiming a game when your opponent leaves: refused while they're here, refused before 30 s, then the win (or a
     draw) goes in the record book. Too early in the game (under 2 moves) it's aborted instead.
  4. A game where everyone at the table has been gone an hour is aborted by the tick.
  5. Tables saved before the "rematch" key existed still load after a restart.
"""
import json
import os
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                  # server/ on the path, like server.py runs
os.environ["ACE_CHESS_DIR"] = tempfile.mkdtemp(prefix="chess-test-")   # never touch the real saved games

from games import acechess as ac                           # noqa: E402

FAILS = []


def check(ok, what):
    print(("  ok    " if ok else "  FAIL  ") + what)
    if not ok:
        FAILS.append(what)


class Room:
    """Just enough of server.py's Room for the Chess Room: players (with socket ids while connected) and state."""
    def __init__(self, game):
        self.players = {}
        self.host = None
        self.state = game.new_state()

    def join(self, pid, name):
        self.players[pid] = {"name": name, "sids": {pid + "-sid"}}

    def leave(self, pid, ago=0):
        p = self.players[pid]
        p["sids"] = set()
        p["left_at"] = time.time() - ago


def fresh():
    for f in (ac.TABLES_FILE, ac.RECORDS_FILE):           # each part starts with an empty record book
        if os.path.exists(f):
            os.remove(f)
    g = ac.AceChess()
    r = Room(g)
    r.join("ann", "Ann")
    r.join("bob", "Bob")
    return g, r


def play(g, r, i, pid, uci):
    t = r.state["tables"][i]
    return g.handle(r, pid, "move", {"t": i, "uci": uci, "n": t["n"], "ply": len(t["moves"])})


print("1. one chair at a time")
g, r = fresh()
check(g.handle(r, "ann", "sit", {"t": 0, "side": "w"}) is None, "Ann sits at table 1")
check(g.handle(r, "ann", "sit", {"t": 1, "side": "b"}) is None, "Ann sits at table 2")
check(r.state["tables"][0]["white"] is None, "her chair at table 1 is empty again")
check(r.state["tables"][1]["black"]["id"] == "ann", "and she's at table 2")

print("2. rematch is an offer between two people")
g, r = fresh()
g.handle(r, "ann", "sit", {"t": 0, "side": "w"})
g.handle(r, "bob", "sit", {"t": 0, "side": "b"})
check(g.handle(r, "ann", "start", {"t": 0}) is None, "game starts")
for u, who in (("e2e4", "ann"), ("e7e5", "bob")):
    play(g, r, 0, who, u)
check(g.handle(r, "bob", "resign", {"t": 0}) is None and r.state["tables"][0]["result"] == "1-0", "Bob resigns, 1-0")
t = r.state["tables"][0]
check(g.handle(r, "ann", "rematch", {"t": 0}) is None and t["status"] == "over" and t["rematch"] == "w", "Ann's Rematch is only an offer")
check(g.handle(r, "bob", "norematch", {"t": 0}) is None and t["rematch"] is None, "Bob can turn it down")
g.handle(r, "ann", "rematch", {"t": 0})
check(g.handle(r, "bob", "rematch", {"t": 0}) is None and t["status"] == "playing", "Bob says yes: the game starts")
check(t["white"]["id"] == "bob" and t["black"]["id"] == "ann", "colours swapped")
g.handle(r, "bob", "resign", {"t": 0})
g.handle(r, "bob", "stand", {"t": 0})
g.handle(r, "ann", "bot", {"t": 0, "side": "w", "bot": "ace-engine", "name": "ACE Engine"})
check(g.handle(r, "ann", "rematch", {"t": 0}) is None and t["status"] == "playing", "against a bot, Rematch starts at once")

print("3. claim the game when your opponent leaves")
g, r = fresh()
g.handle(r, "ann", "sit", {"t": 0, "side": "w"})
g.handle(r, "bob", "sit", {"t": 0, "side": "b"})
g.handle(r, "ann", "start", {"t": 0})
t = r.state["tables"][0]
check(g.handle(r, "ann", "claim", {"t": 0}) is not None, "refused while Bob is here")
play(g, r, 0, "ann", "e2e4")
r.leave("bob", ago=5)
check("more seconds" in (g.handle(r, "ann", "claim", {"t": 0}) or ""), "refused 5 s after he left")
v = g.view(r, "ann")["tables"][0]["black"]
check(v.get("away", 0) >= 5 and not v["online"], "the page sees how long he's been gone")
r.leave("bob", ago=40)
check(g.handle(r, "ann", "claim", {"t": 0}) is None and t["reason"] == "aborted", "under 2 moves: aborted, not a win")
g.handle(r, "ann", "sit", {"t": 0, "side": "w"})
r.join("bob", "Bob")
g.handle(r, "ann", "start", {"t": 0})
play(g, r, 0, "ann", "e2e4"); play(g, r, 0, "bob", "e7e5")
r.leave("bob", ago=40)
check(g.handle(r, "bob", "claim", {"t": 0}) is not None, "Bob (gone) can't claim")
check(g.handle(r, "ann", "claim", {"t": 0}) is None and t["result"] == "1-0" and t["reason"] == "left", "Ann claims the win")
rec = r.state["records"]["players"]
check(rec["ann"]["w"] == 1 and rec["bob"]["l"] == 1, "it's in the record book")
r.join("bob", "Bob")
g.handle(r, "ann", "reset", {"t": 0})
g.handle(r, "ann", "start", {"t": 0})
play(g, r, 0, "ann", "e2e4"); play(g, r, 0, "bob", "e7e5")
r.leave("bob", ago=40)
check(g.handle(r, "ann", "claim", {"t": 0, "kind": "draw"}) is None and t["result"] == "1/2-1/2" and t["reason"] == "leftdraw", "or calls it a draw")

print("4. games everyone walked away from")
g, r = fresh()
g.handle(r, "ann", "sit", {"t": 2, "side": "w"})
g.handle(r, "bob", "sit", {"t": 2, "side": "b"})
g.handle(r, "ann", "start", {"t": 2})
t = r.state["tables"][2]
r.leave("ann", ago=600)
r.leave("bob", ago=4000)
g.tick(r, time.time())
check(t["status"] == "playing", "not after 10 minutes")
r.leave("ann", ago=3700)
check(g.tick(r, time.time()) and t["status"] == "over" and t["reason"] == "aborted", "aborted after an hour")

print("5. old saved tables still load")
old = ac.new_table()
del old["rematch"]
old.update({"white": {"kind": "human", "id": "ann", "name": "Ann"}, "status": "idle"})
with open(ac.TABLES_FILE, "w", encoding="utf-8") as f:
    json.dump({"tables": [old]}, f)
s = ac.AceChess().restore(ac.ROOM)
check(s["tables"][0]["white"]["name"] == "Ann" and s["tables"][0]["rematch"] is None, "a table saved without 'rematch' comes back")

print("\n" + ("ALL OK" if not FAILS else f"{len(FAILS)} FAILED"))
sys.exit(1 if FAILS else 0)
