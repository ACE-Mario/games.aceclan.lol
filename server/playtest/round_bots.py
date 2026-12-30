"""Bots play a quick round of every game, through the real server code, with no network and no live data.

Don't run this on the live checkout: games save things under server/saved/. Run it through preflight.py,
which copies the committed code to a temporary folder first and runs this file there:

    python server/playtest/preflight.py            # what auto deploy runs before restarting the games server

What it does for every game in games/__init__.py (GAMES):
  1. Open: one person creates a room, two more join, and (where the game allows it) a spectator watches. Every
     one of them must get a room update. This goes through server.py's own socket events (Flask-SocketIO's test
     client), so the room, seat and view code is the same code players get.
  2. Fuzz: the three people press random buttons the game knows about (action names read from the game's own
     source) with odd data, while the clock runs on. Nothing may crash: a wrong move must be an error message.
  3. Bot round (games with bots): the leader steps out, fills the seats with bots and starts. The bots must play
     to the end without the game crashing or getting stuck.
  4. Away round (stand_in games): the leader and one more person sit down with bots, then never press anything
     and the second one leaves. The house must play their turns ("away" option) so the game still finishes.
  5. Kept-seat round (other games with bots, the "keepseat" option): the second person leaves mid-game, a bot must
     take their seat within the time picked, they come back on the same id and must be in their seat again, the
     bot gone, and the game must still finish.

A fake clock runs everything, so bot pauses and round timers take no real time. Every crash the server would
have logged (an action, a view, a tick) counts as a failure, with its traceback.

Prints a summary and writes a JSON report (--json). Exit code 0 when everything passed, 1 when something failed.
"""
import argparse
import io
import json
import os
import random
import re
import string
import sys
import threading
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
SERVER = os.path.dirname(HERE)
sys.path.insert(0, SERVER)


# ---- Fake clock: bot pauses (1.2 s a move), timers and countdowns pass at once -------------------------------
class Clock:
    def __init__(self):
        self.now = time.time()
        self._real = time.time

    def __call__(self):
        return self.now

    def run(self, seconds):
        self.now += seconds


CLOCK = Clock()
time.time = CLOCK                     # every module that calls time.time() sees the fake clock

STEP = 0.5                            # fake seconds per tick (the server ticks every 0.25 s; bots wait 1.2 s)
FUZZ_MOVES = 150
BOT_ROUND_MAX = 3 * 60 * 60           # fake seconds of a bot round; longer games stop here (not a failure)
STUCK_AFTER = 15 * 60                 # fake seconds with nothing happening in a bot round = stuck
ROOM_KEY_OPTIONS = {"name": "Preflight test", "instance": "preflight-test"}   # ACE Board / Bingo / Tabletop / ACEdle

failures = []                         # crashes the server logged while the current game was being tested


def pid():
    return "pf" + "".join(random.choice(string.ascii_letters + string.digits) for _ in range(14))


# ---- What each game knows: action names and data keys, read from its source ---------------------------------
ACTION_RE = [re.compile(r'\b(?:action|kind|typ|t|what|act)\s*==\s*"([A-Za-z_][\w-]{0,40})"'),
             re.compile(r'\b(?:action|kind|typ|t|what|act)\s+in\s*[\(\[\{]([^)\]\}]*)[\)\]\}]')]
KEY_RE = re.compile(r'\bdata(?:\.get\(|\[)\s*"([A-Za-z_]\w{0,30})"')
KIT_KEY_RE = re.compile(r'\b(?:num|text|pick_of)\(data,\s*"([A-Za-z_]\w{0,30})"')   # kit games: self.num(data, "value")
WORD_RE = re.compile(r'"([A-Za-z_][\w-]{0,40})"')


def source_of(game):
    import inspect
    out = []
    for cls in type(game).__mro__:
        if cls is object:
            continue
        try:
            out.append(inspect.getsource(sys.modules[cls.__module__]))
        except (OSError, TypeError, KeyError):
            pass
    return "\n".join(dict.fromkeys(out))


def known_moves(game):
    src = source_of(game)
    actions = set(ACTION_RE[0].findall(src))
    for group in ACTION_RE[1].findall(src):
        actions.update(WORD_RE.findall(group))
    keys = set(KEY_RE.findall(src)) | set(KIT_KEY_RE.findall(src))
    actions.update(getattr(game, "moves", None) or {})   # kit games list their @move names (server/games/kit.py)
    actions.discard("admin_end")          # ending the game early hides everything after it
    actions.discard("delete")             # deleting a board / campaign closes the room
    return sorted(actions), sorted(keys) or ["value"]


ODD = [0, 1, 2, 3, 5, -1, 99, 10 ** 9, 0.5, "", "A", "a", "hello", "ACE", "1", "x" * 300, "<b>hi</b>", None,
       True, False, [], [0], [1, 2], ["a"], {}, {"x": 1}]


def odd_value(key):
    if random.random() < 0.45:            # mostly plausible values, so moves reach the game's deeper code
        k = key.lower()
        if k in ("seat", "index", "i", "card", "row", "col", "x", "y", "n", "slot", "pos", "target", "to", "from",
                 "pick", "choice", "option", "amount", "bet", "value", "die", "dice", "count", "level", "q", "a", "id"):
            return random.randint(0, 6)
        if k in ("text", "answer", "guess", "word", "name", "message", "msg", "clue", "line", "title", "note"):
            return random.choice(["ace", "hello there", "42", "PARIS", "teemo"])
        if k in ("cards", "indexes", "indices", "items", "list", "picks", "keep", "hold"):
            return random.sample(range(8), random.randint(0, 3))
    return random.choice(ODD)


# ---- One person in a room (a test client on the real socket events) ---------------------------------------
class Person:
    def __init__(self, S, name):
        self.S = S
        self.name = name
        self.id = pid()
        self.client = S.socketio.test_client(S.app)

    def emit(self, event, data):
        return self.client.emit(event, data, callback=True)

    def states(self):
        return [m for m in self.client.get_received() if m.get("name") == "state"]

    def act(self, kind, data=None):
        return self.emit("action", {**(data or {}), "type": kind}) or {}

    def bye(self):
        try:
            self.client.disconnect()
        except Exception:
            pass


def run_ticks(S, seconds):
    """Run the server's clock for this many fake seconds (what tick_loop does in the live server)."""
    end = CLOCK.now + seconds
    while CLOCK.now < end:
        CLOCK.run(STEP)
        with S.lock:
            now = time.time()
            if hasattr(S, "tick_room"):                # the server's own per-room tick (leader + kept seats too)
                for room in list(S.rooms.values()):
                    S.tick_room(room, now)
                continue
            for room in list(S.rooms.values()):        # an older server.py (preflight --baseline)
                tick = getattr(room.game, "tick", None)
                if tick:
                    try:
                        if tick(room, now):
                            S.broadcast(room)
                    except Exception as e:
                        S.log_error(f"room {room.code} tick error", e)


def close_room(S, code):
    with S.lock:
        room = S.rooms.pop(code, None)
        if room:
            S.forget_call_room(room)


# ---- The three checks ----------------------------------------------------------------------------------------
def open_room(S, gid, notes):
    """Create, join, spectate. Returns (room code, people) or raises AssertionError."""
    game = S.GAMES[gid]
    host = Person(S, "Preflight Host")
    opts = {}
    if getattr(game, "room_key", None):          # a fresh name each time (an earlier run may have saved one)
        opts = dict(ROOM_KEY_OPTIONS, name=f"Preflight test {''.join(random.choice(string.ascii_lowercase) for _ in range(6))}")
    ack = host.emit("create", {"playerId": host.id, "game": gid, "name": host.name, "options": opts})
    if not ack or ack.get("error"):
        raise AssertionError(f"couldn't create a room: {ack}")
    code = ack["room"]
    people = [host]
    for n in ("Preflight Two", "Preflight Three"):
        p = Person(S, n)
        a = p.emit("join", {"playerId": p.id, "room": code, "name": n})
        if not a or a.get("error"):
            raise AssertionError(f"{n} couldn't join room {code}: {a}")
        people.append(p)
    if S.can_spectate(game):
        spec = Person(S, "Spectator")
        a = spec.emit("join", {"playerId": spec.id, "room": code, "spectate": True})
        if not a or a.get("error"):
            raise AssertionError(f"a spectator couldn't watch room {code}: {a}")
        people.append(spec)
    for p in people:
        got = p.states()
        if not got:
            raise AssertionError(f"{p.name} got no room update after joining")
        if got[-1]["args"][0].get("room") != code:
            raise AssertionError(f"{p.name} got an update for the wrong room")
    notes.append(f"{len(people)} people in the room")
    return code, people


def fuzz(S, gid, code, people, notes):
    game = S.GAMES[gid]
    actions, keys = known_moves(game)
    players = [p for p in people if p.name != "Spectator"]
    seated = hasattr(game, "check_start")
    if seated:                               # play a real game with three people, not just the lobby
        a = players[0].act("start")
        if a.get("error") and getattr(game, "bots", False):      # Town needs 4+: top up with bots
            players[0].act("fill_bots")
            a = players[0].act("start")
        if a.get("error"):
            notes.append(f"couldn't start with 3 people: {a['error']}")
    crashed = 0
    for i in range(FUZZ_MOVES):
        who = random.choice(players)
        kind = random.choice(actions) if actions and random.random() < 0.9 else random.choice(["seat", "start", "nope", ""])
        data = {k: odd_value(k) for k in random.sample(keys, min(len(keys), random.randint(0, 4)))}
        a = who.act(kind, data)
        if "Something went wrong on the server" in str(a.get("error", "")):
            crashed += 1
        if i % 5 == 0:
            run_ticks(S, random.choice([1, 3, 10, 30]))
        if code not in S.rooms:               # a move closed the room (fine): open it again and carry on
            code, people = open_room(S, gid, [])
            players = [p for p in people if p.name != "Spectator"]
    run_ticks(S, 60)
    notes.append(f"{FUZZ_MOVES} random moves from {len(actions)} known actions")
    for p in people:
        p.states()                           # drain
    return code, people


def random_options(game):
    """Another pick for each of the game's options (the leader's settings), so other modes get played too."""
    out = {}
    for key, choices in (getattr(game, "options", None) or {}).items():
        vals = [str(v) for v, _ in choices]
        if key in getattr(game, "multi", ()):
            out[key] = ",".join(random.sample(vals, random.randint(1, len(vals))))
        else:
            out[key] = random.choice(vals)
    return out


def bot_round(S, gid, notes, options=None):
    """The leader steps out, fills the seats with bots and starts; the bots play to the end."""
    game = S.GAMES[gid]
    host = Person(S, "Preflight Host")
    label = "bot round (other options)" if options else "bot round"
    ack = host.emit("create", {"playerId": host.id, "game": gid, "name": host.name, "options": options or {}})
    if not ack or ack.get("error"):
        raise AssertionError(f"{label}: couldn't create a room: {ack}")
    code = ack["room"]
    try:
        for kind, data in (("seat", {"play": False}), ("fill_bots", {}), ("start", {"options": options or {}})):
            a = host.act(kind, data)
            if a.get("error") and options and kind == "start" and "went wrong" not in a["error"]:
                notes.append(f"other options not playable by bots alone ({a['error']})")
                return                             # a mode that needs a person (Hunted's player Hunter): fine
            if a.get("error"):
                raise AssertionError(f"{label}: {kind} failed: {a['error']}")
        room = S.rooms[code]
        started = CLOCK.now
        last_sig, last_change, moves = None, CLOCK.now, 0
        while not room.state.get("over"):
            run_ticks(S, 5)
            if code not in S.rooms or S.rooms[code] is not room:
                raise AssertionError(f"{label}: the room closed mid-game")
            s = room.state
            log = s.get("log") or []
            sig = (len(log), log[-1].get("text") if log else "", s.get("phase"), s.get("turn"), s.get("round"),
                   s.get("stage"), s.get("q"), s.get("hand"))
            if sig != last_sig:
                last_sig, last_change, moves = sig, CLOCK.now, moves + 1
            elif CLOCK.now - last_change > STUCK_AFTER:
                tail = " | ".join(str(e.get("text", ""))[:80] for e in log[-3:])
                raise AssertionError(f"{label}: stuck for {STUCK_AFTER // 60} minutes (phase {s.get('phase')!r}, "
                                     f"turn {s.get('turn')!r}). Last log: {tail}")
            stuck = [e.get("text", "") for e in log if "is stuck (" in str(e.get("text", ""))]
            if len(stuck) >= 3:                    # base.tick skips a bot whose move fails; it should never happen
                raise AssertionError(f"{label}: bots keep getting stuck and skipped: {stuck[-1][:160]}")
            if CLOCK.now - started > BOT_ROUND_MAX:   # still moving, just long (Poker with no rising blinds): fine
                notes.append(f"{label}: bots were still playing after {BOT_ROUND_MAX // 3600} hours of game time "
                             f"({moves} changes, never stuck)")
                return
        took = int(CLOCK.now - started)
        result = str(room.state.get("result") or "")[:90]
        opts = " with " + ", ".join(f"{k}={v}" for k, v in room.state.get("options", {}).items()) if options else ""
        notes.append(f"bots finished a game{opts} in {took // 60}m{took % 60:02d}s of game time ({result})")
        stuck = [e.get("text", "") for e in room.state.get("log") or [] if "is stuck (" in str(e.get("text", ""))]
        if stuck:
            raise AssertionError(f"{label}: a bot got stuck and was skipped: {stuck[0][:160]}")
        if not host.states():
            raise AssertionError(f"{label}: the watching leader got no updates")
    finally:
        host.bye()
        close_room(S, code)


def away_round(S, gid, notes):
    """Two people sit down with bots and then do nothing (one leaves the room): the house plays for them."""
    host, other = Person(S, "Away Host"), Person(S, "Away Two")
    ack = host.emit("create", {"playerId": host.id, "game": gid, "name": host.name, "options": {"away": "60"}})
    if not ack or ack.get("error"):
        raise AssertionError(f"away round: couldn't create a room: {ack}")
    code = ack["room"]
    try:
        a = other.emit("join", {"playerId": other.id, "room": code, "name": other.name})
        if not a or a.get("error"):
            raise AssertionError(f"away round: couldn't join: {a}")
        for kind, data in (("fill_bots", {}), ("start", {"options": {"away": "60"}})):
            a = host.act(kind, data)
            if a.get("error"):
                raise AssertionError(f"away round: {kind} failed: {a['error']}")
        room = S.rooms[code]
        run_ticks(S, 30)
        other.bye()                                # left the room for good
        started, last_sig, last_change = CLOCK.now, None, CLOCK.now
        while not room.state.get("over"):
            run_ticks(S, 5)
            s = room.state
            log = s.get("log") or []
            sig = (len(log), log[-1].get("text") if log else "", s.get("phase"), s.get("turn"))
            if sig != last_sig:
                last_sig, last_change = sig, CLOCK.now
            elif CLOCK.now - last_change > STUCK_AFTER:
                tail = " | ".join(str(e.get("text", ""))[:80] for e in log[-3:])
                raise AssertionError(f"away round: stuck for {STUCK_AFTER // 60} minutes waiting on someone away "
                                     f"(phase {s.get('phase')!r}). Last log: {tail}")
            if CLOCK.now - started > BOT_ROUND_MAX:
                notes.append(f"away round: still playing after {BOT_ROUND_MAX // 3600} hours, never stuck")
                break
        played = sum(1 for e in room.state.get("log") or [] if "the house is playing" in str(e.get("text", "")))
        if not played and room.state.get("over") is False:
            raise AssertionError("away round: the house never played for the away players")
        took = int(CLOCK.now - started)
        notes.append(f"away round: the house stood in, game {'finished' if room.state.get('over') else 'ran'} in "
                     f"{took // 60}m of game time")
    finally:
        host.bye()
        other.bye()
        close_room(S, code)


def keepseat_round(S, gid, notes):
    """Someone leaves mid-game: a bot keeps their seat; they come back and get it again; the game still finishes."""
    host, other = Person(S, "Keep Host"), Person(S, "Keep Two")
    opts = {"keepseat": "60"}
    ack = host.emit("create", {"playerId": host.id, "game": gid, "name": host.name, "options": opts})
    if not ack or ack.get("error"):
        raise AssertionError(f"kept-seat round: couldn't create a room: {ack}")
    code = ack["room"]
    back = None
    try:
        a = other.emit("join", {"playerId": other.id, "room": code, "name": other.name})
        if not a or a.get("error"):
            raise AssertionError(f"kept-seat round: couldn't join: {a}")
        for kind, data in (("fill_bots", {}), ("start", {"options": opts})):
            a = host.act(kind, data)
            if a.get("error"):
                raise AssertionError(f"kept-seat round: {kind} failed: {a['error']}")
        room = S.rooms[code]
        if other.id not in room.state["seats"]:
            raise AssertionError("kept-seat round: the second person didn't get a seat")
        seat = room.state["seats"].index(other.id)
        run_ticks(S, 10)
        other.bye()                                    # gone: a bot should sit in within a minute
        run_ticks(S, 75)
        if room.state.get("over"):
            notes.append("kept-seat round: the game ended before the bot could sit in")
            return
        bid = room.state["seats"][seat]
        if not room.players.get(bid, {}).get("bot"):
            raise AssertionError("kept-seat round: no bot took the seat of someone who left 75 s ago")
        if (room.state.get("covering") or {}).get(str(seat)) != other.id:
            raise AssertionError("kept-seat round: the seat isn't marked as kept for the person who left")
        run_ticks(S, 30)                               # the bot plays a bit
        back = Person(S, other.name)
        back.id = other.id                             # the same browser coming back
        a = back.emit("join", {"playerId": back.id, "room": code, "name": back.name})
        if not a or a.get("error"):
            raise AssertionError(f"kept-seat round: couldn't come back: {a}")
        if room.state.get("over"):
            notes.append("kept-seat round: the game ended while they were away")
            return
        if room.state["seats"][seat] != other.id:
            raise AssertionError("kept-seat round: coming back didn't give them their seat again")
        if bid in room.players:
            raise AssertionError("kept-seat round: the bot that kept the seat didn't leave")
        back.bye()                                     # leave again for good: the game must still finish
        started = CLOCK.now
        while not room.state.get("over") and CLOCK.now - started < BOT_ROUND_MAX:
            run_ticks(S, 10)
            if code not in S.rooms:
                raise AssertionError("kept-seat round: the room closed mid-game")
        notes.append(f"kept-seat round: a bot kept the seat, they got it back, game "
                     f"{'finished' if room.state.get('over') else 'still running'}")
    finally:
        host.bye()
        other.bye()
        if back:
            back.bye()
        close_room(S, code)


def test_game(S, gid):
    failures.clear()
    notes, problems = [], []
    t0 = CLOCK._real()
    code, people = None, []
    try:
        code, people = open_room(S, gid, notes)
        code, people = fuzz(S, gid, code, people, notes)
    except AssertionError as e:
        problems.append(str(e))
    except Exception as e:                    # a crash in the test itself is still worth showing
        problems.append(f"test error: {e!r}\n{traceback.format_exc()[-1500:]}")
    finally:
        for p in people:
            p.bye()
        if code:
            close_room(S, code)
    game = S.GAMES[gid]
    if getattr(game, "bots", False) and hasattr(game, "fill_bots"):
        rounds = [None]
        if getattr(game, "options", None):
            rounds.append(random_options(game))
        for opts in rounds:
            try:
                bot_round(S, gid, notes, opts)
            except AssertionError as e:
                problems.append(str(e) + (f" (options {opts})" if opts else ""))
            except Exception as e:
                problems.append(f"bot round test error: {e!r}\n{traceback.format_exc()[-1500:]}")
    if getattr(game, "stand_in", False):
        try:
            away_round(S, gid, notes)
        except AssertionError as e:
            problems.append(str(e))
        except Exception as e:
            problems.append(f"away round test error: {e!r}\n{traceback.format_exc()[-1500:]}")
    keeps = getattr(game, "keeps_seats", None)
    if keeps and keeps():
        try:
            keepseat_round(S, gid, notes)
        except AssertionError as e:
            problems.append(str(e))
        except Exception as e:
            problems.append(f"kept-seat round test error: {e!r}\n{traceback.format_exc()[-1500:]}")
    crashes = {}
    for what, tb in failures:                 # the same crash many times = one entry with a count
        where = tb.strip().splitlines()[-1][:200] if tb else ""
        key = (re.sub(r"room \S+ ", "", what), where)
        crashes.setdefault(key, [0, tb])[0] += 1
    for (what, where), (n, tb) in crashes.items():
        problems.append(f"server crash ({what}, {n}x): {where}\n{tb[-2500:]}")
    return {"game": gid, "name": getattr(game, "name", gid), "ok": not problems, "notes": notes,
            "problems": problems, "seconds": round(CLOCK._real() - t0, 2)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--games", help="only these game ids, comma-separated")
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--json", help="write the report here")
    args = ap.parse_args()
    seed = args.seed if args.seed is not None else random.randrange(1, 10 ** 6)
    random.seed(seed)

    quiet = io.StringIO()
    real_stdout = sys.stdout
    sys.stdout = quiet                        # the server's own "room created" lines
    try:
        import server as S
    except Exception:
        sys.stdout = real_stdout
        report = {"ok": False, "seed": seed, "import_error": traceback.format_exc(), "games": []}
        print("FAILED: the games server doesn't start (import error):\n" + report["import_error"])
        if args.json:
            with open(args.json, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=1)
        return 1

    def record(what, e):
        failures.append((what, "".join(traceback.format_exception(type(e), e, e.__traceback__))))
    S.log_error = record                      # every crash the server would log is a failure here
    S.error_report.server_error = lambda *a, **k: None
    S.log = lambda msg: None

    ids = [g for g in (args.games.split(",") if args.games else S.GAMES) if g]
    results = []
    for gid in ids:
        if gid not in S.GAMES:
            results.append({"game": gid, "name": gid, "ok": False, "notes": [], "problems": ["no such game"], "seconds": 0})
            continue
        r = test_game(S, gid)
        results.append(r)
        print(("ok   " if r["ok"] else "FAIL ") + f"{gid:<12} " + "; ".join(r["notes"]), file=real_stdout, flush=True)
        for p in r["problems"]:
            print("       " + p.replace("\n", "\n       "), file=real_stdout, flush=True)
    sys.stdout = real_stdout
    bad = [r for r in results if not r["ok"]]
    report = {"ok": not bad, "seed": seed, "games": results, "failed": [r["game"] for r in bad]}
    print(f"\n{len(results) - len(bad)} of {len(results)} games passed (seed {seed})."
          + (f" Failed: {', '.join(report['failed'])}" if bad else ""))
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)
    sys.stdout.flush()
    os._exit(0 if not bad else 1)             # don't wait for the server's background threads


if __name__ == "__main__":
    sys.exit(main())
