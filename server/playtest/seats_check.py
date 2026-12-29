"""Checks the shared room rules for leaders, seats kept by bots, the next-game queue and bots making room.

    python server/playtest/seats_check.py

Runs the real server code in-process (Flask-SocketIO's test client, no network) with a fake clock, in ACE Kaboom
(seated, has bots, no saved files). What it checks:
  1. One leader: when the leader drops out, nobody else gets the leader's buttons straight away (a reload is
     quicker than LEADER_GRACE); after it, exactly one person leads, a seated player before a watcher, and the
     log says so. The old leader coming back doesn't take it back.
  2. Bots make room: a full lobby with bots in it still seats a new person (the newest bot leaves).
  3. Play next game: someone who joins mid-game is put down for the next game, and Start seats them.
  4. Kept seat: with "keepseat" on, a seated person who leaves gets a bot in their seat after the time picked,
     /api/rejoin lists that game for them, and joining again puts them straight back in their seat.
Exit code 0 = all fine, 1 = something failed (it says what).
"""
import os
import random
import string
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))


class Clock:
    """Fake time: grace periods and bot pauses pass at once."""
    def __init__(self):
        self.now = time.time()

    def __call__(self):
        return self.now


CLOCK = Clock()
time.time = CLOCK

import server as S       # noqa: E402  (after the clock is in place, so the server uses it)

GAME = "kaboom"
fails = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        fails.append(what)


def new_id():
    return "sc" + "".join(random.choice(string.ascii_letters) for _ in range(14))


class Person:
    def __init__(self, name, pid=None):
        self.name, self.id = name, pid or new_id()
        self.client = S.socketio.test_client(S.app)

    def create(self, options=None):
        return self.client.emit("create", {"playerId": self.id, "game": GAME, "name": self.name,
                                           "options": options or {}}, callback=True)

    def join(self, code, **extra):
        return self.client.emit("join", {"playerId": self.id, "room": code, "name": self.name, **extra}, callback=True)

    def act(self, kind, **data):
        return self.client.emit("action", {**data, "type": kind}, callback=True) or {}

    def last(self):
        got = [m["args"][0] for m in self.client.get_received() if m.get("name") == "state"]
        return got[-1] if got else None

    def bye(self):
        try:
            self.client.disconnect()
        except Exception:
            pass


def run(seconds, step=0.5):
    """Run the server's clock (what tick_loop does) for this many fake seconds."""
    end = CLOCK.now + seconds
    while CLOCK.now < end:
        CLOCK.now += step
        with S.lock:
            for room in list(S.rooms.values()):
                S.tick_room(room, CLOCK.now)


def leader_test():
    a, b, c = Person("Ann"), Person("Ben"), Person("Cat")
    code = a.create()["room"]
    b.join(code)
    c.join(code)
    room = S.rooms[code]
    c.act("seat", play=False)                      # Cat watches; Ann and Ben sit
    check(room.is_host(a.id) and not room.is_host(b.id), "the room maker is the only leader")
    a.bye()                                        # the leader drops out
    run(5)
    check(not room.is_host(b.id) and not room.is_host(c.id), "a quick drop-out doesn't hand leader to everyone")
    run(S.LEADER_GRACE)
    check(room.host == b.id, "after the grace the seated player (Ben) leads, not the watcher (Cat)")
    check(room.is_host(b.id) and not room.is_host(c.id), "exactly one leader")
    check(any("is the leader now" in e["text"] for e in room.state["log"]), "the log says who leads now")
    back = Person("Ann", a.id)
    back.join(code)
    run(2)
    check(room.host == b.id, "the old leader coming back doesn't take it back")
    for p in (b, c, back):
        p.bye()
    S.rooms.pop(code, None)


def bump_test():
    a = Person("Ann")
    code = a.create()["room"]
    room = S.rooms[code]
    game = room.game
    for _ in range(game.max_players - 1):
        a.act("add_bot")
    check(len(game.playing(room)) == game.max_players, "the lobby is full (Ann + bots)")
    d = Person("Dan")
    d.join(code)
    check(room.players[d.id].get("role") == "player", "a new person still gets a seat in a full lobby")
    check(sum(1 for p in room.players.values() if p.get("bot")) == game.max_players - 2, "one bot left to make room")
    a.bye()
    d.bye()
    S.rooms.pop(code, None)


def queue_test():
    a, b = Person("Ann"), Person("Ben")
    code = a.create()["room"]
    b.join(code)
    room = S.rooms[code]
    a.act("fill_bots")
    r = a.act("start")
    check(not r.get("error"), f"the game starts ({r.get('error')})")
    late = Person("Lou")
    late.join(code)
    check(room.players[late.id].get("role") is None and room.players[late.id].get("next"),
          "someone joining mid-game watches and is down for the next game")
    view = late.last() or {}
    check(view.get("playNext") is True, "their page is told they play next game")
    a.act("admin_end")
    r = a.act("start")
    check(not r.get("error") and late.id in room.state["seats"], "Start seats them in the next game")
    for p in (a, b, late):
        p.bye()
    S.rooms.pop(code, None)


def keep_test():
    a, b = Person("Ann"), Person("Ben")
    code = a.create({"keepseat": "60"})["room"]
    b.join(code)
    room = S.rooms[code]
    a.act("fill_bots")
    a.act("start", options={"keepseat": "60"})
    seat = room.state["seats"].index(b.id)
    b.bye()
    run(30)
    check(room.state["seats"][seat] == b.id, "no bot after 30 s (the option says 1 min)")
    run(40)
    bid = room.state["seats"][seat]
    check(room.players.get(bid, {}).get("bot") is True, "after 1 min a bot keeps Ben's seat")
    view = a.last() or {}
    check((view.get("seats") or [{}] * (seat + 1))[seat].get("keptFor") == "Ben", "the seat list says it's kept for Ben")
    with S.app.test_request_context():
        mine = S.my_games(b.id)
    check(any(g["room"] == code for g in mine), "the rejoin list offers Ben this game")
    back = Person("Ben", b.id)
    back.join(code)
    check(room.state["seats"][seat] == b.id and bid not in room.players, "joining again puts Ben back, the bot leaves")
    check(room.players[b.id].get("role") == "player", "Ben is a player again")
    a.bye()
    back.bye()
    S.rooms.pop(code, None)


if __name__ == "__main__":
    random.seed(7)
    for t in (leader_test, bump_test, queue_test, keep_test):
        try:
            t()
        except Exception as e:                       # a crash in one check shouldn't hide the others
            import traceback
            traceback.print_exc()
            fails.append(f"{t.__name__} crashed: {e!r}")
    print(f"\n{len(fails)} problem(s)" if fails else "\nAll seat and leader checks passed.")
    sys.exit(1 if fails else 0)
