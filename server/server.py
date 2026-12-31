"""ACE Games live server.

Runs the online rooms for games.aceclan.lol. The website itself stays on GitHub Pages; this
server only relays moves between players. It is reached at https://play.aceclan.lol through a
Cloudflare Tunnel, which this script starts and stops by itself (see cloudflared.yml).

Start it with "Games server.bat" in G:\\AceClan, or:
    python server.py            # server + tunnel (players can join from the internet)
    python server.py --local    # server only, for testing at http://localhost:5050

How it fits together:
  - A room is one game being played: a 4-letter code (or a game's own name, e.g. "bingo:<slug>"), the game object
    from games/ (GAMES), its state dict and the people in it (Room below). Everything that touches rooms holds `lock`.
  - Pages talk over Socket.IO: "create" / "join" put them in a room, "action" is a move (the game's handle() answers
    with an error, None, or a dict of data), "live" is a quick message passed on to the others without a full update
    (the game's relay() checks it), "call" is the Discord game picker. After any change, broadcast() sends each
    person their own view (the game's view(); spectator_view for watchers), so each game decides what's hidden.
  - Background loops: tick_loop (game clocks, 4 a second), empty_loop (close rooms everyone left), cleanup_loop
    (idle rooms, stale connections), plus the admin, wallet, cinema and worlds loops.
  - HTTP: /health, /api/live (the Watch buttons), /api/rejoin, per-game /api/<game>/list|lookup|upload|asset, the
    casino and Jerry's PC-only admin routes, and the website's own files for local testing.
"""
import atexit
import json
import logging
import mimetypes
import os
import random
import re
import subprocess
import sys
import threading
import time
import traceback

from flask import Flask, abort, jsonify, request, send_file, send_from_directory
from flask_socketio import SocketIO, join_room, leave_room

mimetypes.add_type("application/wasm", ".wasm")     # Windows may not know it (the Chess Room's Stockfish)
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")

import admin
import suite
import arcade_results
import bridge
import cinema
import howto_videos
import incremental_cloud
import cinema_bingo
import discord_auth
import error_report
import local_only
import mclink
import mcmap
import mcsave
import rbxlink
import satisfactory
import songbank
import wallet
import voicebooth
import worlds
from games import GAMES
from games.base import SeatedGame
from games.dub import register_admin as dub_admin
from games.paths import moved as moved_path

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)                      # the games.aceclan.lol folder
PORT = int(os.environ.get("ACE_GAMES_PORT", "5050"))
CLOUDFLARED = r"C:\Program Files (x86)\cloudflared\cloudflared.exe"
TUNNEL_CONFIG = os.path.join(HERE, "cloudflared.yml")

ALLOWED_ORIGINS = [
    "https://games.aceclan.lol", "http://games.aceclan.lol", "https://play.aceclan.lol",
    "https://satisfactory.aceclan.lol", "https://map.aceclan.lol", "https://incremental.aceclan.lol",
    # aceclan.lol/admin (the host's page for everything) calls /api/admin/... from the main site
    "https://aceclan.lol", "https://www.aceclan.lol", "https://hypixel.aceclan.lol",
    f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}",
]
DISCORD_APPS = discord_auth.load(HERE)             # ACEdle and ACE Games as Discord Activities (server/discord.env)
for _app_id in DISCORD_APPS:                       # pages inside Discord come from <app id>.discordsays.com
    ALLOWED_ORIGINS.append(f"https://{_app_id}.discordsays.com")
MAX_ROOMS = 60
MAX_PLAYERS = 30
MAX_SPECTATORS = 50                               # watchers have their own limit, so they never take a player's place
ROOM_IDLE_SECONDS = 6 * 60 * 60                   # rooms nobody has touched for 6 hours are removed
ROOM_EMPTY_SECONDS = int(os.environ.get("ACE_ROOM_EMPTY_SECONDS", "60"))  # a game room with nobody in it (bots don't count) closes after a minute
ROOM_EMPTY_INGAME_SECONDS = int(os.environ.get("ACE_ROOM_EMPTY_INGAME_SECONDS", "900"))  # ...or 15 minutes while a game is on, so people can get back in
CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"         # no I or O, so codes are easy to read out
PLAYER_ID = re.compile(r"^[A-Za-z0-9]{8,40}$")
CALL_ID = re.compile(r"^[A-Za-z0-9_:.-]{4,100}$")  # a Discord activity instance (everyone in one voice call)
TICK_SECONDS = 0.25                               # how often game clocks tick
EMPTY_CHECK_SECONDS = 10                          # how often empty rooms are looked for
IDLE_CHECK_SECONDS = 600                          # how often idle rooms and stale connections are cleared
HIDDEN_REREAD_SECONDS = 30                        # hidden.json is read again at most this often
JACKPOT_SEED = 2500                               # the slots jackpot when nobody has played yet (wallet.jackpot)

app = Flask(__name__, static_folder=None)
socketio = SocketIO(app, async_mode="threading", cors_allowed_origins=ALLOWED_ORIGINS)
lock = threading.RLock()
songbank.register(app, HERE)       # song.aceclan.lol's songs (/api/songs/...)


def log(msg):
    """A line in the server window, and in the admin page's log."""
    line = time.strftime("%H:%M:%S") + " " + str(msg)
    print(line, flush=True)
    admin.LOG_TAIL.append(line[:2000])                # the last lines, for the admin page (games.aceclan.lol/admin)


_seen_errors = {}


def log_error(what, e):
    """Log a bug with where it happened. The same bug is written out in full once, then counted, so a broken
    timer can't fill the window four times a second."""
    tb = traceback.extract_tb(e.__traceback__)
    where = f"{os.path.basename(tb[-1].filename)}:{tb[-1].lineno}" if tb else "?"
    key = (what.split(" ")[-1], where, type(e).__name__)
    n = _seen_errors.get(key, 0) + 1
    _seen_errors[key] = n
    error_report.server_error(what, e)            # Jerry's Errors tab (grouped and counted there)
    if n == 1:
        log(f"{what}: {e!r} at {where}\n" + "".join(traceback.format_exception(e)).rstrip())
    elif n in (10, 100, 1000) or n % 10000 == 0:
        log(f"{what}: {e!r} at {where} (happened {n} times)")


error_report.register(app, log)    # /api/errors: errors from the games pages and the Hangout, passed on to Jerry
discord_auth.register(app, log)    # /api/discord/token: Discord sign-in for the ACEdle and ACE Games activities
wallet.register(app, log)          # ACE Casino play money (/api/wallet, and Jerry's /api/wallet/admin/ routes)
dub_admin(app, log)                # Dub Off clip library for Jerry (/api/dub/admin/..., this PC only)
admin.register(app, sys.modules[__name__])   # games.aceclan.lol/admin: the ACE host's control panel (/api/admin/...)
suite.register(app, sys.modules[__name__])   # aceclan.lol/admin: who's on every site + every PC program (/api/presence, /api/admin/suite|pc)
voicebooth.register(app, log)      # games.aceclan.lol/voicebooth: the host records the games' voice lines (/api/voicebooth/...)
cinema.register(app, log)          # the Hangout cinema: videos from G:\AceClan\cinema, the OBS live stream (/api/cinema/...)
howto_videos.register(app, log)    # each game's narrated How to play video, from G:\AceClan\Downloads (/api/howto/...)
incremental_cloud.register(app, log)  # Critical Mass cloud saves by save code (/api/incremental/...)
arcade_results.register(app, log)  # finished games for the Hangout Arcade's results board (/api/arcade/results)


# ---- Rooms ---------------------------------------------------------------------------------
class Room:
    """One open room: a game being played (or its lobby), and everyone who has been in it."""

    def __init__(self, code, game, options):
        self.code = code
        self.game = game
        self.state = game.new_state(options)
        self.players = {}          # player id -> {"name", "team", "role", "sids": set()}
        self.host = None
        self.touched = time.time()
        self.call = None           # the Discord call (activity instance) this room was made in, if any
        self.empty_since = None    # when the last person left (see empty_loop)
        self.alias = {}            # player id -> the id they had before (they came back on a new device, see reclaim)
        self.banned = {}           # player id -> until when they can't come back in (the leader kicked them, see kick)

    def is_host(self, pid):
        """The leader (host) runs the room. There is always exactly one: if the leader leaves, check_leader hands it
        to someone still here after LEADER_GRACE (before, every page left behind got the leader's buttons at once
        and two people could press Start or kick each other). Bots and spectators are never the leader.
        Only while nobody holds the room (the leader isn't in it at all) can anyone here act as leader."""
        me = self.players.get(pid, {})
        if me.get("bot") or me.get("spectator"):
            return False
        return pid == self.host or self.host not in self.players

    def public_players(self):
        """The people in the room as every page may see them (names, roles, online or away)."""
        now = time.time()
        return [{"id": pid, "name": p["name"], "team": p.get("team"), "role": p.get("role"),
                 "online": bool(p["sids"]) or bool(p.get("bot")), "bot": bool(p.get("bot")),
                 "spectator": bool(p.get("spectator")), "kicked": bool(p.get("kicked")),
                 "next": bool(p.get("next")),       # down to play in the next game (base.queue_for_next)
                 # how long someone has been gone (the leader's "dropped out" notice waits out a quick reload)
                 "away": int(now - p.get("left_at", now)) if not p["sids"] and not p.get("bot") else 0}
                for pid, p in self.players.items()]


def in_progress(room):
    """Is a game on in this room (dealt and not finished)? Seated games say with in_game, ACE Agents with locked."""
    s, g = room.state, room.game
    try:
        if hasattr(g, "in_game"):
            return isinstance(s, dict) and bool(g.in_game(s))
        if hasattr(g, "locked"):
            return bool(g.locked(s))
    except Exception:                                    # an odd state must never stop anyone joining
        return False
    return False


def holds_place(room, pid):
    """Has this player got something to come back to: a seat (cards, letters, a role, a score) in the game."""
    p = room.players.get(pid)
    if not p or p.get("bot"):
        return False
    s = room.state
    if isinstance(s, dict) and pid in (s.get("seats") or []):
        return True
    if isinstance(s, dict) and pid in (s.get("covering") or {}).values():
        return True                                  # a bot is keeping their seat warm (base.came_back)
    return bool(p.get("role")) or bool(p.get("team"))


def members(room):
    """Everyone in the room who counts towards its size: players and bots, not people who are only watching."""
    return sum(1 for p in room.players.values() if not p.get("spectator"))


LEADER_GRACE = 30              # seconds the leader can be gone (a reload, Discord reopening) before someone else leads


def leader_candidates(room):
    """Who could lead this room, best first: people here now (not bots, spectators or kicked), players with a seat
    in the game first (in seat order), then everyone else in the order they came in."""
    here = [pid for pid, p in room.players.items()
            if p["sids"] and not p.get("bot") and not p.get("spectator") and not p.get("kicked")]
    s = room.state if isinstance(room.state, dict) else {}
    seats = [q for q in (s.get("seats") or []) if isinstance(q, str)]
    return [q for q in seats if q in here] + [q for q in here if q not in seats]


def check_leader(room, now):
    """The leader has been gone for LEADER_GRACE: the next person in line (leader_candidates) leads now, and the
    log says so. The old leader doesn't get it back by returning (the new one can hand it back in Leader tools).
    Returns True when the leader changed (everyone needs a fresh view: their buttons change)."""
    host = room.players.get(room.host)
    if host and not host.get("spectator") and not host.get("bot") and not host.get("kicked") and (
            host["sids"] or now - host.get("left_at", now) < LEADER_GRACE):
        return False
    nxt = next(iter(leader_candidates(room)), None)
    if not nxt or nxt == room.host:
        return False
    room.host = nxt
    who = room.players[nxt]["name"]
    note_leader(room, f"{host['name']} left, so {who} is the leader now." if host else f"{who} is the leader now.")
    return True


def can_spectate(game):
    """Can people watch this game live without a seat (the Watch buttons)? Games say so with spectate = True
    (every SeatedGame does unless it turns it off); games hidden on the home page (hidden.json) can't be watched."""
    return bool(getattr(game, "spectate", False)) and game.id not in hidden_games()


_hidden = {"at": 0.0, "ids": set()}


def hidden_games():
    """Folder names in hidden.json (Jerry's Games tab hides them), read at most every 30 seconds."""
    if time.time() - _hidden["at"] > HIDDEN_REREAD_SECONDS:
        _hidden["at"] = time.time()
        try:
            with open(os.path.join(SITE, "hidden.json"), encoding="utf-8") as f:
                _hidden["ids"] = set(json.load(f).get("hidden", []))
        except Exception:
            pass
    return _hidden["ids"]


def reclaim(room, pid, name):
    """Someone new to the room with the same name as a player who dropped out mid-game is taken to be that
    player on another device (or after their browser forgot them): they get that seat back instead of watching.
    Two different Discord accounts ("d" ids) are never mixed up."""
    if not in_progress(room) or name == "Agent":     # "Agent": no name given
        return pid
    if pid in room.players and not room.players[pid].get("spectator"):
        return pid                                   # already a player here (a spectator pressing Play can still be them)
    want = name.casefold()
    for old, p in room.players.items():
        if (p["name"].casefold() == want and not p["sids"] and holds_place(room, old) and not p.get("kicked")
                and not (old.startswith("d") and pid.startswith("d"))):
            if room.players.get(pid, {}).get("spectator"):
                del room.players[pid]                # they watched first on the new device: that was them
            room.alias[pid] = old
            log(f"room {room.code}: {name} came back on a new device and has their seat again")
            return old
    return pid


rooms = {}
sid_index = {}                     # socket id -> (room code, player id)
calls = {}                         # Discord call -> {game id: room code}: the ACE Games activity's rooms per call
call_sent = {}                     # Discord call -> the last summary sent to its game picker


def call_summary(call):
    """The rooms open in one Discord call, for the ACE Games picker (discord/index.html)."""
    out = []
    for gid, code in list(calls.get(call, {}).items()):
        room = rooms.get(code)
        if not room:
            calls[call].pop(gid, None)
            continue
        host = room.players.get(room.host) or {}
        out.append({"game": gid, "room": code, "by": host.get("name", ""),
                    "players": [p["name"] for p in room.players.values()
                                if p["sids"] and not p.get("bot") and not p.get("spectator")],
                    "watchers": sum(1 for p in room.players.values() if p["sids"] and p.get("spectator")),
                    "inGame": in_progress(room), "canWatch": can_spectate(room.game),
                    "phase": room.state.get("phase", "") if isinstance(room.state, dict) else ""})
    return out


def send_call(call, force=False):
    """Tell everyone on the call's game picker what's open, when it changed."""
    if not call:
        return
    summary = call_summary(call)
    key = repr(summary)
    if force or call_sent.get(call) != key:
        call_sent[call] = key
        socketio.emit("call", {"rooms": summary}, to="call:" + call)


def new_code():
    """A free 4-letter room code (not open, and not one a game keeps for itself, like the casino tables)."""
    while True:
        code = "".join(random.choice(CODE_LETTERS) for _ in range(4))
        if code not in rooms and not any(getattr(g, "reserved", lambda c: False)(code) for g in GAMES.values()):
            return code


def restore_room(code):
    """A game that saves its rooms (ACE Board) can bring one back after a restart or once it closed
    when idle: its restore(code) returns the saved state, or None."""
    if len(rooms) >= MAX_ROOMS:
        return None
    for game in GAMES.values():
        if game.id in admin.off_games():
            continue                                     # switched off on the admin page
        restore = getattr(game, "restore", None)
        state = restore(code) if restore else None
        if state:
            room = Room(code, game, {})
            room.state = state
            rooms[code] = room
            log(f"room {code} brought back from disk ({game.name})")
            return room
    return None


def as_dict(data):
    """What a page sent with an event: a dict, or an empty one if it sent anything else."""
    return data if isinstance(data, dict) else {}


def clean_name(value):
    """A player's name: one line, 20 characters at most ("Agent" if they gave none)."""
    name = re.sub(r"\s+", " ", str(value or "")).strip()[:20]
    return name or "Agent"


def broadcast(room):
    """Send every connected player their own view (spymasters see the key, others don't)."""
    shared = {"room": room.code, "game": room.game.id, "host": room.host,
              "players": room.public_players()}
    for pid, p in list(room.players.items()):
        if not p["sids"]:
            continue                                     # nobody to send it to (bots, people who left)
        try:
            view = room.game.view(room, pid)
        except Exception as e:                           # a bug in one game's view must not stop the others
            log_error(f"room {room.code} view error", e)
            continue
        if p.get("spectator"):
            hide = getattr(room.game, "spectator_view", None)     # a game can take out more for spectators
            if hide:
                try:
                    view = hide(room, view)
                except Exception as e:
                    log_error(f"room {room.code} spectator view error", e)
                    continue
        payload = {**shared, **view, "you": pid, "isHost": room.is_host(pid), "spectating": bool(p.get("spectator"))}
        if p.get("spectator") and hasattr(room.game, "watcher_moves"):
            payload["watcherMoves"] = room.game.watcher_moves()     # audience moves room.js lets a spectator send
        for sid in list(p["sids"]):
            if bridge.is_ext(sid):                       # a Roblox / Minecraft player: their server polls for it
                bridge.deliver(sid, payload)
            else:
                socketio.emit("state", payload, to=sid)
    send_call(room.call)
    try:
        arcade_results.note(room)                        # the first time a game here is over: keep a line for the Arcade
    except Exception as e:                               # the results board must never break a game
        log_error(f"room {room.code} arcade results", e)


def seat_player(room, pid, name, sid, watch=False, spectate=False):
    """Put a player in the room. Someone already in it (a reload, a dropped connection, Discord reopening the
    activity) keeps everything: the game keeps players by id, so they are simply back in their seat.
    watch: someone new comes in watching instead of taking a free seat (ACE Hangout's studio audience).
    spectate: the Watch buttons. A spectator sees what someone without a seat sees (never anyone's cards, the
    bomb manual, a secret word), can't do anything in the game and never becomes the leader. Someone who
    already plays in the room just gets their own seat back. Joining again without spectate makes a
    spectator a normal member of the room (the "Play" button)."""
    pid = room.alias.get(pid, pid)
    wait = room.banned.get(pid, 0) - time.time()
    if wait > 0:
        return f"You were removed from this room. You can come back in {max(1, round(wait / 60))} min."
    room.banned.pop(pid, None)
    if not spectate:
        pid = reclaim(room, pid, name)
    p = room.players.get(pid)
    arrived = p is None or (bool(p.get("spectator")) and not spectate)   # new here, or a watcher pressing Play
    if p is not None and p.pop("kicked", None):          # kicked earlier and the wait is over: back as a watcher
        if pid not in ((room.state.get("seats") or []) if isinstance(room.state, dict) else []):
            p.update({"role": None, "team": None})
    if p is None:
        if spectate and not can_spectate(room.game):
            return "This game can't be watched."
        if spectate and sum(1 for q in room.players.values() if q.get("spectator")) >= MAX_SPECTATORS:
            return "Too many people are watching this room right now."
        if not spectate and members(room) >= MAX_PLAYERS:
            make_space(room)
        if not spectate and members(room) >= MAX_PLAYERS:
            return "This room is full."
        p = {"name": name, "sids": set()}
        if spectate:
            p.update({"role": None, "team": None, "spectator": True})
        else:
            p.update(room.game.default_seat(room))
            if watch and "role" in p:
                p.update({"role": None, "team": None})
        room.players[pid] = p
    else:
        if name != "Spectator" or p.get("spectator"):   # a player opening Watch with no name keeps theirs
            p["name"] = name
        if p.get("spectator") and not spectate:          # stopped watching: a normal member now
            p.pop("spectator", None)
            p.update(room.game.default_seat(room))
            if watch and "role" in p:
                p.update({"role": None, "team": None})
    old = sid_index.get(sid)
    if old and old[0] == room.code and old[1] not in room.players:
        old = None                                       # their spectator entry was just swapped for their seat (reclaim)
    if old and old != (room.code, pid):                  # this connection was in another room (or seat): leave it,
        detach(sid, old)                                 # or that room would think they never went
    p["sids"].add(sid)
    if (room.host is None or room.host not in room.players) and not p.get("spectator"):
        room.host = pid
    if not p.get("spectator"):
        try:
            back = getattr(room.game, "came_back", None)
            if back and not back(room, pid) and arrived and not watch and not p.get("role"):
                queue = getattr(room.game, "queue_for_next", None)
                if queue and in_progress(room):          # came to play while a game is on: in the next one
                    queue(room, pid)
        except Exception as e:                           # a bug here must never stop someone joining
            log_error(f"room {room.code} came back error", e)
    sid_index[sid] = (room.code, pid)
    if not bridge.is_ext(sid):                           # outside players (bridge.py) have no socket to put in the room
        join_room(room.code)
    room.touched = time.time()
    return None


def make_space(room):
    """A room that never closes (the Hangout, the casino tables, the Card Room) keeps everyone who ever came in, so
    after 30 visitors it would say "This room is full." to the next one. Forget the person who left longest ago
    and has nothing to come back to: no seat, role or team in a game, no money out on a casino table, not the
    leader and not a bot."""
    try:
        money = room.game.on_table(room.state) if getattr(room.game, "casino", False) else {}
    except Exception:
        return                                           # can't tell whose money is out: forget nobody
    gone = [(p.get("left_at", 0), pid) for pid, p in room.players.items()
            if not p["sids"] and not p.get("bot") and pid != room.host and not holds_place(room, pid)
            and not money.get(pid)]
    if gone:
        _, pid = min(gone)
        del room.players[pid]
        for new, old in list(room.alias.items()):
            if old == pid:
                room.alias.pop(new, None)


def detach(sid, where):
    """Take a connection out of the room it was in."""
    room = rooms.get(where[0])
    if room and where[1] in room.players:
        p = room.players[where[1]]
        p["sids"].discard(sid)
        if not p["sids"]:
            p["left_at"] = time.time()               # timed games wait a little for them (base.present)
            drop_spectator(room, where[1])
        broadcast(room)
    try:
        leave_room(where[0], sid=sid)
    except Exception:                                # outside a socket event (nothing to leave)
        pass


def drop_spectator(room, pid):
    """A spectator with no connection left is simply gone: nothing of theirs is kept."""
    p = room.players.get(pid)
    if p and p.get("spectator") and not p["sids"]:
        del room.players[pid]


def forget_call_room(room):
    """A room closed: take it off its Discord call's game picker, and forget the call once nothing is left in it."""
    call = room.call
    if not call:
        return
    if calls.get(call, {}).get(room.game.id) == room.code:
        calls[call].pop(room.game.id, None)
    send_call(call)
    if not calls.get(call):
        calls.pop(call, None)
        call_sent.pop(call, None)


def tick_room(room, now):
    """One clock tick for one room: hand over leader if the leader left, let a bot keep a gone player's seat
    (base.keep_seat_tick), then the game's own tick. Sends everyone a fresh view if anything changed."""
    changed = False
    try:
        changed = check_leader(room, now)                # the leader left: someone else leads
        keep = getattr(room.game, "keep_seat_tick", None)
        if keep and keep(room, now):                     # someone left: a bot keeps their seat (base.py)
            changed = True
    except Exception as e:
        log_error(f"room {room.code} leader/seat check error", e)
    tick = getattr(room.game, "tick", None)
    if tick:
        try:
            if tick(room, now):
                changed = True
        except Exception as e:                           # a bug in one game must not stop the clock
            log_error(f"room {room.code} tick error", e)
    if changed:
        broadcast(room)


def tick_loop():
    """Games with a clock (trivia timers, the pause between poker hands) get a tick a few
    times a second. A game's tick returns True when something changed and everyone needs
    a fresh view. Every room also gets the leader and kept-seat checks (tick_room)."""
    while True:
        socketio.sleep(TICK_SECONDS)
        with lock:
            now = time.time()
            for room in list(rooms.values()):
                tick_room(room, now)


def closes_when_empty(room):
    """Party game rooms close once everyone has left. Rooms a game keeps by name (ACE Board, ACE Tabletop, ACEdle's
    call rooms) stay: they're saved or come back by their name."""
    return not getattr(room.game, "room_key", None) and not getattr(room.game, "restore", None)


def empty_loop():
    """Close game rooms nobody is in any more, a minute after the last person left (time to reload or reconnect)."""
    while True:
        socketio.sleep(EMPTY_CHECK_SECONDS)
        try:
            with lock:
                close_empty_rooms(time.time())
        except Exception as e:                           # keep the loop alive whatever happens
            log_error("empty-room check error", e)


def close_empty_rooms(now):
    """Close the rooms that have been empty long enough."""
    for code, room in list(rooms.items()):
        if not closes_when_empty(room):
            continue
        if any(p["sids"] and not p.get("bot") and not p.get("spectator") for p in room.players.values()):
            room.empty_since = None
        elif room.empty_since is None:
            room.empty_since = now
        elif now - room.empty_since >= (ROOM_EMPTY_INGAME_SECONDS if in_progress(room) else ROOM_EMPTY_SECONDS):
            log(f"room {code} closed (everyone left)")
            del rooms[code]
            forget_call_room(room)


def cleanup_loop():
    """Every 10 minutes: close rooms nobody has touched for ROOM_IDLE_SECONDS and forget connections to closed rooms."""
    while True:
        socketio.sleep(IDLE_CHECK_SECONDS)
        try:
            with lock:
                now = time.time()
                for code in [c for c, r in rooms.items() if now - r.touched > ROOM_IDLE_SECONDS
                             and not getattr(r.game, "casino", False)]:      # casino tables can hold people's money
                    log(f"room {code} closed (idle)")
                    forget_call_room(rooms.pop(code))
                for sid in [s for s, w in sid_index.items() if w[0] not in rooms]:
                    sid_index.pop(sid, None)                 # connections still open to rooms that closed
                for call in [c for c in call_sent if not calls.get(c)]:
                    call_sent.pop(call, None)
        except Exception as e:
            log_error("idle-room check error", e)


# ---- Socket events -------------------------------------------------------------------------
@socketio.on("create")
def on_create(data):
    """A page makes a new room for a game ({playerId, game, name, options, call}) and is seated in it as leader.
    In a Discord call there's one room per game: someone else's is joined instead."""
    data = as_dict(data)
    pid = str(data.get("playerId", ""))
    game = GAMES.get(data.get("game"))
    if not PLAYER_ID.match(pid) or not game:
        return {"error": "Couldn't create a room. Reload the page and try again."}
    call = str(data.get("call") or "")
    call = call if CALL_ID.match(call) else None
    with lock:
        if call:                                         # ACE Games in Discord: one room per game per call
            same = rooms.get(calls.get(call, {}).get(game.id, ""))
            if same:                                     # someone in the call already made one: join theirs
                err = seat_player(same, pid, clean_name(data.get("name")), request.sid)
                if err:
                    return {"error": err}
                broadcast(same)
                return {"room": same.code, "joined": True}
        if len(rooms) >= MAX_ROOMS:
            return {"error": "The server has too many rooms open right now."}
        stop = admin.blocked(game.id)                   # the host paused new games or switched this one off
        if stop:
            return {"error": stop}
        options = data.get("options")
        options = options if isinstance(options, dict) else {}
        room_key = getattr(game, "room_key", None)       # a game can name its own rooms (ACE Board: the board's name)
        if room_key:
            code, err = room_key(options)
            if err:
                return {"error": err}
            if code in rooms or getattr(game, "reserved", lambda c: False)(code):
                return {"error": "That name is already taken. Pick another name, or open that one from the list."}
        else:
            code = new_code()
        try:
            room = Room(code, game, options)
        except Exception as e:
            log_error(f"{game.id} new room error", e)
            return {"error": "The server couldn't set that game up. Try other options."}
        rooms[room.code] = room
        room.host = pid
        seat_player(room, pid, clean_name(data.get("name")), request.sid)
        if call:
            room.call = call
            calls.setdefault(call, {})[game.id] = room.code
        log(f"room {room.code} created ({game.name}) by {room.players[pid]['name']}" + (" in a Discord call" if call else ""))
        broadcast(room)
        return {"room": room.code}


def my_games(pid, game=None, call=None):
    """The games on right now where this player has a seat, newest first: what "rejoin" takes them back to."""
    out = []
    for room in rooms.values():
        real = room.alias.get(pid, pid)
        if (game and room.game.id != game) or (call and room.call != call):
            continue
        if in_progress(room) and holds_place(room, real) and not room.players[real].get("kicked"):
            out.append((room.touched, {"room": room.code, "game": room.game.id, "title": room.game.name,
                                       "away": not room.players[real]["sids"]}))
    return [r for _, r in sorted(out, key=lambda x: -x[0])]


@app.route("/api/rejoin", methods=["POST"])
def api_rejoin():
    """A game page (or the home page) asks if this browser has a game to get back to after it was closed."""
    data = local_only.json_body()     # sent as text/plain: no CORS preflight
    pid = str(data.get("playerId", ""))
    if not PLAYER_ID.match(pid):
        return jsonify(games=[])
    game = str(data.get("game") or "") or None
    with lock:
        return jsonify(games=my_games(pid, game))


@socketio.on("call")
def on_call(data):
    """The ACE Games picker in a Discord call listens for the rooms people in that call open."""
    call = str(as_dict(data).get("call") or "")
    if not CALL_ID.match(call):
        return {"error": "This only works inside Discord."}
    pid = str(as_dict(data).get("playerId") or "")
    with lock:
        join_room("call:" + call)
        mine = my_games(pid, call=call) if PLAYER_ID.match(pid) else []
        return {"rooms": call_summary(call), "mine": mine}


@socketio.on("join")
def on_join(data):
    """A page joins a room by code ({playerId, room, name, watch, spectate}); a saved room comes back from disk."""
    data = as_dict(data)
    pid = str(data.get("playerId", ""))
    raw = str(data.get("room", "")).strip()
    code = raw.upper() if re.fullmatch(r"[A-Za-z]{4}", raw) else raw[:80]   # 4-letter codes, or a game's own room names
    if not PLAYER_ID.match(pid):
        return {"error": "Couldn't join. Reload the page and try again."}
    with lock:
        room = rooms.get(code) or restore_room(code)
        if not room:
            return {"error": f"There's no room {code}. Check the code, or create a new room."}
        spectate = bool(data.get("spectate"))
        name = clean_name(data.get("name")) if data.get("name") or not spectate else "Spectator"
        err = seat_player(room, pid, name, request.sid, watch=bool(data.get("watch")), spectate=spectate)
        if err:
            return {"error": err}
        broadcast(room)
        return {"room": room.code, "game": room.game.id}


@socketio.on("action")
def on_action(data):
    """A move or command ({type, ...}) from whoever this connection is in its room. Answers {ok}, {error} or
    {ok, ...data}; any change goes out to everyone in the room."""
    data = as_dict(data)
    with lock:
        where = sid_index.get(request.sid)
        room = rooms.get(where[0]) if where else None
        if not room:
            return {"error": "You're not in a room. Reload the page to rejoin."}
        pid = where[1]
        if pid not in room.players:                      # removed from the room, or the room was made again
            sid_index.pop(request.sid, None)
            return {"error": "You're not in this room any more. Reload the page to rejoin."}
        try:
            err = room_action(room, pid, data)
        except Exception as e:                           # a bug in a game: say so instead of leaving the page waiting
            log_error(f"room {room.code} {room.game.id} action {str(data.get('type', ''))[:30]!r} error", e)
            return {"error": "Something went wrong on the server. Try again, or reload the page."}
        room.touched = time.time()
        if isinstance(err, dict):                        # an answer with data that changes nothing (ACE Tabletop's export)
            return {"ok": True, **err}
        if not err:
            broadcast(room)
            closed = getattr(room.game, "closed", None)
            if closed and closed(room):                  # e.g. an ACE Board that was deleted
                rooms.pop(room.code, None)
                log(f"room {room.code} closed ({room.game.name})")
                forget_call_room(room)
        return {"error": err} if err else {"ok": True}


def note_leader(room, text):
    """Put a leader change in the game's log, for the games that keep one in the usual shape (some don't:
    ACE Tabletop's log takes entries, ACEdle has none)."""
    note = getattr(room.game, "_log", None)
    if not note or not isinstance(room.state, dict) or not isinstance(room.state.get("log"), list):
        return
    try:
        note(room.state, text, "admin")
    except TypeError:
        pass


SPECTATOR_NOTE = "You're only watching. Press Play to join the room."


def room_action(room, pid, data):
    """One move or command from a player. Returns an error message, None, or a dict of data to answer with."""
    if data.get("type") == "watch_ask":                  # a question only watchers may ask (Poker Night's hand replays)
        ask = getattr(room.game, "spectator_ask", None)
        if not room.players[pid].get("spectator"):
            return "Only people watching can see this. Players at the table don't get it."
        if not ask:
            return "This game has nothing extra for watchers."
        return ask(room, pid, data)                      # a dict answers with data, a string is an error
    if room.players[pid].get("spectator") and data.get("type") != "rename":
        # Spectators watch: no moves, votes, seats or leader tools. The one exception is a move the game marks as
        # open to watchers (Game Kit @move(watchers=True), e.g. Ink Brawl's Cheer): someone who came in through a
        # Watch link is exactly who those moves are for.
        open_to_watchers = getattr(room.game, "watcher_move", None)
        if open_to_watchers and open_to_watchers(str(data.get("type", ""))):
            return room.game.handle(room, pid, str(data.get("type", "")), data)
        return SPECTATOR_NOTE
    target = room.players.get(str(data.get("player", "")))
    if data.get("type") == "admin_kick":
        return kick(room, pid, str(data.get("player", "")))
    if (target and target.get("spectator") and data.get("type") in ("admin_seat", "admin_give_seat")
            and room.is_host(pid) and (data.get("play") or data.get("type") == "admin_give_seat")):
        return seat_spectator(room, pid, str(data.get("player", "")), data)
    if target and target.get("spectator") and data.get("type") != "rename":
        return f"{target['name']} is only watching. They can press Play to join in."
    if data.get("type") == "rename":
        room.players[pid]["name"] = clean_name(data.get("name"))
        err = None
    elif data.get("type") == "make_leader":
        target = str(data.get("player", ""))
        if not room.is_host(pid):
            err = "Only the leader can hand over leader."
        elif target not in room.players:
            err = "That player isn't in this room any more."
        elif room.players[target].get("bot"):
            err = "A bot can't be the leader."
        else:
            room.host = target
            err = None
            note_leader(room, f"[Admin] {room.players[pid]['name']} made {room.players[target]['name']} the leader.")
    else:
        err = room.game.handle(room, pid, str(data.get("type", "")), data)
    return err


KICK_SECONDS = 10 * 60          # how long someone the leader kicked has to wait before they can come back in


def ban(room, tid):
    """Keep someone out of the room for KICK_SECONDS, under every id they've used here (see reclaim)."""
    until = time.time() + KICK_SECONDS
    room.banned[tid] = until
    for new, old in list(room.alias.items()):
        if old == tid:
            room.banned[new] = until


def kick(room, pid, tid, admin=None):
    """The leader takes someone out of the room: their page goes back to the start screen and they can't come
    back in for KICK_SECONDS. Someone with a seat in a game that's on keeps it on paper (the game counts seats),
    so it goes to a bot where the game has bots, or waits for the leader to give it to someone else.
    admin: the ACE host's name when it comes from the admin page (pid is None then, and any game can do it)."""
    game = room.game
    target = room.players.get(tid)
    # A team game (ACE Agents) first, for the admin page too: remove_anywhere would keep them on their team as an
    # empty, offline place nobody could fill (holds_place counts a team), so they leave the team properly instead.
    if getattr(game, "team_kick", False) and isinstance(room.state, dict):
        return kick_from_team(room, pid, tid, admin=admin)
    if admin and target and (not isinstance(game, SeatedGame) or not isinstance(room.state, dict)):
        return remove_anywhere(room, tid, admin)
    if not isinstance(game, SeatedGame) or not isinstance(room.state, dict):
        return "This game has no kick."
    if not admin and not room.is_host(pid):
        return "Only the leader can kick people."
    if not target:
        return "That player isn't in this room any more."
    if tid == pid:
        return "You can't kick yourself. Hand over leader first if you want to go."
    s = room.state
    me = admin or room.players[pid]["name"]
    in_game = game.in_game(s)
    seat = s["seats"].index(tid) if in_game and tid in s["seats"] else None
    if target.get("bot"):
        if seat is not None:
            return "Give the bot's seat to someone instead."
        del room.players[tid]
        note_leader(room, f"[Admin] {me} removed {target['name']}.")
        return None
    send_out(room, target, "The ACE host removed you from this room." if admin
             else "The leader removed you from this room.")
    ban(room, tid)
    if room.host == tid:
        room.host = pid if pid else next((q for q, p in room.players.items() if q != tid and p["sids"]
                                          and not p.get("bot") and not p.get("spectator")), None)
    note_leader(room, f"[Admin] {me} kicked {target['name']} out of the room.")
    if seat is None:
        del room.players[tid]
        for new, old in list(room.alias.items()):
            if old == tid:
                room.alias.pop(new, None)
        return None
    target["kicked"] = True                              # keeps the seat on paper until it's given to someone
    if game.bots:
        err = game.add_bot(room, s, me, {"seat": seat})
        if not err:
            return None
    target["role"] = None
    return None


def send_out(room, target, message, notice=False):
    """Disconnect someone from the room: each of their pages goes back to the start screen with `message` (and a
    banner too, with notice=True). Outside players (bridge.py) just lose their place; their server notices."""
    for sid in list(target["sids"]):
        sid_index.pop(sid, None)
        if bridge.is_ext(sid):
            continue
        socketio.emit("kicked", {"message": message}, to=sid)
        if notice:
            socketio.emit("ace-notice", {"text": message, "kind": "warn", "from": "ACE host"}, to=sid)
        try:
            leave_room(room.code, sid=sid)
        except Exception:
            pass
    target["sids"] = set()
    target["left_at"] = time.time()


def kick_from_team(room, pid, tid, admin=None):
    """Kick in a team game with no seats (ACE Agents): they leave the room and their team; a spymaster's place
    stays empty for the leader to fill from Leader tools.
    admin: the ACE host's name when it comes from the admin page (pid is None then: no leader check)."""
    if not admin and not room.is_host(pid):
        return "Only the leader can kick people."
    target = room.players.get(tid)
    if not target:
        return "That player isn't in this room any more."
    if tid == pid:
        return "You can't kick yourself. Hand over leader first if you want to go."
    send_out(room, target, "The ACE host removed you from this room." if admin
             else "The leader removed you from this room.")
    ban(room, tid)
    for new, old in list(room.alias.items()):
        if old == tid:
            room.alias.pop(new, None)
    del room.players[tid]
    if room.host == tid:
        # the leader stays the leader; when the admin page removes the leader, the next person still here takes over
        room.host = pid if pid else next((q for q, p in room.players.items() if p["sids"] and not p.get("bot")
                                          and not p.get("spectator")), None)
    me = admin or room.players[pid]["name"]
    note_leader(room, f"[Admin] {me} kicked {target['name']} out of the room.")
    return None


def remove_anywhere(room, tid, admin):
    """The ACE host takes someone out of a room that has no seats (the Hangout, a casino table, ACE Board):
    their page is told, and they can't come back in for KICK_SECONDS."""
    target = room.players[tid]
    send_out(room, target, "The ACE host removed you from this room.", notice=True)
    room.banned[tid] = time.time() + KICK_SECONDS
    try:
        money = room.game.on_table(room.state) if getattr(room.game, "casino", False) else {}
    except Exception:
        money = {"?": 1}                                   # can't tell whose money is out: keep them, to be safe
    if not money.get(tid) and not holds_place(room, tid):   # money on a casino table stays theirs until it's settled
        del room.players[tid]
    if room.host == tid:
        room.host = next((q for q, p in room.players.items() if p["sids"] and not p.get("bot")
                          and not p.get("spectator")), None)
    log(f"room {room.code}: {admin} (admin page) removed {target['name']}")
    return None


def seat_spectator(room, pid, tid, data):
    """The leader puts someone who is only watching (the Watch buttons) into a seat: they become a member of the
    room first, then the game seats them as it would anyone else."""
    target = room.players[tid]
    if members(room) >= MAX_PLAYERS:
        return "This room is full."
    if target["name"] == "Spectator" and not target["sids"]:
        return "They've stopped watching."
    target.pop("spectator", None)
    target.update({"role": None, "team": None})
    err = room.game.handle(room, pid, str(data.get("type")), data)
    if err:
        target["spectator"] = True
    return err


@socketio.on("live")
def on_live(data):
    """Quick messages that don't change the whole room (lines being drawn in Sketch & Guess). The game's
    relay() checks them and says what to pass on; it goes to everyone else in the room, without the
    full update every player gets for a move."""
    with lock:
        where = sid_index.get(request.sid)
        room = rooms.get(where[0]) if where else None
        relay = getattr(room.game, "relay", None) if room else None
        if not relay or not isinstance(data, dict):
            return
        if where[1] not in room.players or room.players[where[1]].get("spectator"):
            return
        try:
            out = relay(room, where[1], data)
        except Exception as e:                           # a bad quick message is dropped, not a crash
            log_error(f"room {room.code} {room.game.id} live error", e)
            return
        if out is not None:
            room.touched = time.time()
            to = out.pop("_to", None) if isinstance(out, dict) else None
            each = out.pop("_each", None) if isinstance(out, dict) else None
            if isinstance(each, dict):                   # each player their own copy (ACE Senseless: only what they can sense)
                for q, msg in each.items():
                    _live_to(room, q, msg, skip=request.sid)
            elif isinstance(to, (list, tuple)):            # for some players only (Tabletop drags: that scene's players)
                for q in to:
                    _live_to(room, q, out, skip=request.sid)
            elif to:                                     # for one player only (ACE Hangout's voice set-up)
                _live_to(room, to, out)
            else:
                socketio.emit("live", out, to=room.code, skip_sid=request.sid)


def _live_to(room, pid, msg, skip=None):
    """A "live" message to every connection of one player (but not `skip`, the sender's own)."""
    for sid in list(room.players.get(pid, {}).get("sids", ())):
        if sid != skip:
            socketio.emit("live", msg, to=sid)


@socketio.on("disconnect")
def on_disconnect(*_):
    """A page closed or lost its connection: the player stays in the room (they may come back), just offline."""
    with lock:
        where = sid_index.pop(request.sid, None)
        room = rooms.get(where[0]) if where else None
        if room and where[1] in room.players:
            p = room.players[where[1]]
            p["sids"].discard(request.sid)
            if not p["sids"]:
                p["left_at"] = time.time()               # timed games wait a little for them (base.present)
                drop_spectator(room, where[1])
            broadcast(room)


# ---- HTTP: health check and (for local testing) the website files --------------------------
@app.after_request
def cors(resp):
    """Let the site's own pages (ALLOWED_ORIGINS) read /health and /api answers."""
    origin = request.headers.get("Origin")
    if origin in ALLOWED_ORIGINS and (request.path == "/health" or request.path.startswith("/api/")):
        resp.headers["Access-Control-Allow-Origin"] = origin
    return resp


@app.route("/health")
def health():
    """Also says how many people are connected and how many games are mid-play, so the PC's
    auto deploy (G:\\AceClan\\tools\\auto_deploy.py) waits for a quiet moment before restarting."""
    with lock:
        players = sum(1 for room in rooms.values() for p in room.players.values() if p["sids"] and not p.get("bot"))
        playing = sum(1 for room in rooms.values() if closes_when_empty(room) and in_progress(room))
    return jsonify(ok=True, games=list(GAMES), rooms=len(rooms), players=players, playing=playing)


@app.route("/api/live")
def api_live():
    """Games being played right now that anyone can watch (the Watch buttons on the home page, in the Hangout
    and in Discord). Only what everyone can see: the game, the room code, who is playing, how far in it is."""
    out = []
    with lock:
        for room in rooms.values():
            if not can_spectate(room.game):
                continue
            s = room.state if isinstance(room.state, dict) else {}
            seats = s.get("seats") or []
            people = [p for pid, p in room.players.items()      # the players: a seat, a role or a team (not watchers)
                      if not p.get("spectator") and (pid in seats or p.get("role") or p.get("team"))]
            playing = [p["name"] for p in people if p["sids"] and not p.get("bot")]
            if not playing:
                continue                                 # a room nobody is playing in (yet, or any more) isn't worth watching
            out.append({
                "room": room.code, "game": room.game.id, "title": room.game.name,
                "players": playing, "bots": sum(1 for p in people if p.get("bot")),
                "watchers": sum(1 for p in room.players.values() if p.get("spectator") and p["sids"]),
                "inGame": in_progress(room), "phase": str(s.get("phase") or ""),
                "discord": bool(room.call), "touched": room.touched,
            })
    out.sort(key=lambda r: (not r["inGame"], -r["touched"]))
    for r in out:
        r.pop("touched")
    return jsonify(games=out)


@app.route("/api/casino/tables")
def casino_tables():
    """The ACE Casino lobby: every table, who's at it and what it's doing."""
    out = []
    with lock:
        for game in GAMES.values():
            if not getattr(game, "casino", False):
                continue
            for code, label in game.tables.items():
                room = rooms.get(code)
                people = [p["name"] for p in room.players.values() if p["sids"]] if room else []
                phase = room.state.get("phase", "") if room and isinstance(room.state, dict) else ""
                out.append({"table": code, "game": game.id, "label": label, "people": people, "phase": phase})
    return jsonify(tables=out, jackpot=wallet.jackpot(JACKPOT_SEED))


def casino_refresh(pid):
    """Jerry changed someone's money: show them their new balance at any casino table they're at."""
    with lock:
        for room in list(rooms.values()):
            if getattr(room.game, "casino", False) and pid in room.players:
                broadcast(room)


wallet.on_change(casino_refresh)


def casino_escrow():
    """Everyone's money out on the casino tables right now, {player id: {table type: amount}} (called holding
    `lock`): saved with the wallets, so a restart mid-hand hands it back."""
    out = {}
    for room in rooms.values():
        if getattr(room.game, "casino", False):
            for pid, amount in room.game.on_table(room.state).items():
                per = out.setdefault(pid, {})
                per[room.game.id] = per.get(room.game.id, 0) + amount
    return out


wallet.escrow_from(casino_escrow, lock)


# The cinema's bingo board (an ACE Bingo card on the wall, switched on from Jerry): /api/cinema/bingo...
cinema_bingo.register(app, log, lock, rooms, restore_room, broadcast, GAMES["bingo"])
# The Minecraft link: the ACE Link plugin on the clan's Minecraft server <-> the Hangout's Minecraft World (/api/mclink/sync)
mclink.register(app, log, lock, rooms, restore_room, broadcast, socketio, GAMES["mcworld"])
# The Hangout's rooms as Minecraft blocks, for ACE Link's Hangout map world: /api/mcmap/plan
from games.mcworld import link_key as _mc_key  # noqa: E402
mcmap.register(app, log, _mc_key)

# Old Minecraft worlds from their save folders on this PC, for the browser viewer at /mcworld/ (read-only)
mcsave.register(app, log)

# Live stats from ACE's Satisfactory server (ACE Stats mod), the admin token stays on this PC: /api/satisfactory
satisfactory.register(app, log)
SATISFACTORY_HOSTS = ("map.aceclan.lol", "satisfactory.aceclan.lol")
# incremental.aceclan.lol is the Critical Mass incremental game (incremental/), a plain static page
INCREMENTAL_HOSTS = ("incremental.aceclan.lol",)

# Players from the ACE Roblox experience and the Minecraft plugin, seated in normal rooms: /api/bridge/poll
bridge.register(app, sys.modules[__name__])
# The ACE Roblox experience in the same shared build room (/api/rbxlink/sync)
rbxlink.register(app, log, lock, rooms, broadcast, socketio, GAMES)
# One chat, everyone's people (emotes, doors) and the live tables across the Hangout, Minecraft and Roblox (/api/worlds/sync)
worlds.register(app, sys.modules[__name__])


@app.route("/api/<game_id>/list")
def game_list(game_id):
    """Rooms a game keeps and lists for everyone (ACE Board's named boards)."""
    game = GAMES.get(game_id)
    listing = getattr(game, "listing", None)
    if not listing:
        abort(404)
    with lock:
        online = {c: sum(1 for p in r.players.values() if p["sids"]) for c, r in rooms.items() if r.game is game}
        return jsonify(listing(online))


@app.route("/api/dnd/admin/delete", methods=["POST"])
def dnd_admin_delete():
    """Jerry's admin panel deletes an ACE Tabletop campaign, with its pictures. This PC only. Anyone at the
    table is sent back to the campaign list."""
    if not local_only.from_this_pc():
        abort(403)
    slug = str(local_only.json_body().get("slug") or "")
    if not re.fullmatch(r"[a-z0-9-]{1,60}", slug):
        return jsonify(error="That isn't a campaign name."), 400
    game = GAMES["dnd"]
    with lock:
        room = rooms.get("c:" + slug)
        if room and room.game is not game:
            room = None
        if not game.delete_saved(slug, room):
            return jsonify(error="There's no campaign called that."), 404
        if room:
            broadcast(room)
            rooms.pop(room.code, None)
            forget_call_room(room)
    log(f"campaign {slug} deleted from Jerry ({game.name})")
    return jsonify(ok=True)


@app.route("/api/dnd/admin/party")
def dnd_admin_party():
    """Jerry's DM party screen: every character in one ACE Tabletop campaign (HP, AC, passive Perception, spell
    slots, conditions). This PC only. A campaign nobody has open is read from disk without opening it."""
    if not local_only.from_this_pc():
        abort(403)
    slug = str(request.args.get("slug") or "")
    if not re.fullmatch(r"[a-z0-9-]{1,60}", slug):
        return jsonify(error="That isn't a campaign name."), 400
    game = GAMES["dnd"]
    with lock:
        room = rooms.get("c:" + slug)
        if room and room.game is game and not room.state.get("deleted"):
            online = {pid for pid, p in room.players.items() if p["sids"]}
            return jsonify(open=True, **game.party(room.state, online))
        state = game.restore("c:" + slug)
    if not state:
        return jsonify(error="There's no campaign called that."), 404
    return jsonify(open=False, **game.party(state, set()))


@app.route("/api/<game_id>/lookup/<kind>")
def game_lookup(game_id, kind):
    """A game looks something up on the internet for the page (ACE Tabletop: a D&D Beyond character). Runs
    outside the lock: it can take a few seconds."""
    game = GAMES.get(game_id)
    lookup = getattr(game, "lookup", None)
    if not lookup:
        abort(404)
    return jsonify(lookup(kind, request.args))


@app.route("/api/<game_id>/upload", methods=["POST"])
def game_upload(game_id):
    """A file a player sends a game (ACE Dub Off: a recorded line, or a clip to dub). The page sends it as
    text/plain with the room and player in the address, so there's no CORS preflight (Discord's proxy too).
    The body is read before taking the lock: a video can take a while to arrive."""
    game = GAMES.get(game_id)
    upload = getattr(game, "upload", None)
    if not upload:
        abort(404)
    limit = getattr(game, "upload_limit", 50_000_000)
    if (request.content_length or 0) > limit:
        return jsonify(error="That file is too big."), 413
    body = request.get_data(cache=False)
    if len(body) > limit:
        return jsonify(error="That file is too big."), 413
    pid = str(request.args.get("player", ""))
    code = str(request.args.get("room", "")).upper()
    with lock:
        room = rooms.get(code)
        if not room or room.game is not game:
            return jsonify(error="That room has closed."), 404
        pid = room.alias.get(pid, pid)
        if not PLAYER_ID.match(pid) or pid not in room.players:
            return jsonify(error="You're not in that room. Reload the page."), 403
        try:
            out = upload(room, pid, request.args, body) or {}
        except OSError as e:
            log(f"room {code} upload failed: {e!r}")
            return jsonify(error="The server couldn't save that file."), 500
        room.touched = time.time()
        if out.pop("changed", False):
            broadcast(room)
        return jsonify(out), (400 if out.get("error") else 200)


@app.route("/api/<game_id>/asset/<path:key>")
def game_asset(game_id, key):
    """Pictures a game keeps as files (ACE Tabletop's maps and tokens). Their names never change, so browsers
    can keep them."""
    game = GAMES.get(game_id)
    asset = getattr(game, "asset", None)
    found = asset(key) if asset else None
    if not found:
        abort(404)
    return send_file(found[0], mimetype=found[1], max_age=365 * 24 * 3600)


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def site(path):
    """The website's own files (GitHub Pages serves the real site; this is for local testing, Discord and the
    Satisfactory and incremental addresses). Never anything under server/."""
    if request.host.split(":")[0] in SATISFACTORY_HOSTS and not path.startswith(("shared/", "satisfactory/")):
        path = "satisfactory/" + path              # those addresses are only the Satisfactory dashboard
    if request.host.split(":")[0] in INCREMENTAL_HOSTS and not path.startswith(("shared/", "incremental/")):
        path = "incremental/" + path               # same idea: that address is only the incremental game
    parts = path.split("/")
    if any(p.startswith(".") for p in parts):
        abort(404)
    full = os.path.join(SITE, path)
    # Never hand out the server's own files (discord.env, saved wallets, keys). Windows doesn't care about case and
    # drops dots and spaces at the end of a folder name, so "Server/" or "server./" is the same folder: compare
    # the real paths, not the text.
    real = os.path.normcase(os.path.realpath(full))
    if real == os.path.normcase(HERE) or real.startswith(os.path.normcase(HERE) + os.sep) or \
            parts[0].rstrip(". ").casefold() == "server":
        abort(404)
    if not os.path.exists(full):               # an old link from before the games moved into category folders
        new = moved_path(path)
        if new:
            query = request.query_string.decode("latin-1")
            return app.redirect("/" + new + ("?" + query if query else ""))
    if os.path.isdir(full):
        if path and not path.endswith("/"):
            return app.redirect("/" + path + "/")
        path = path + "index.html"
    return send_from_directory(SITE, path)


# ---- Tunnel --------------------------------------------------------------------------------
def close_with_us(proc):
    """Put the tunnel in a Windows job object, so closing this window also closes the tunnel."""
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes

    class IoCounters(ctypes.Structure):
        _fields_ = [(n, ctypes.c_ulonglong) for n in ("r", "w", "o", "rb", "wb", "ob")]

    class Basic(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                    ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                    ("SchedulingClass", wintypes.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("BasicLimitInformation", Basic), ("IoInfo", IoCounters),
                    ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                    ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]

    k32 = ctypes.windll.kernel32
    k32.CreateJobObjectW.restype = wintypes.HANDLE
    k32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    job = k32.CreateJobObjectW(None, None)
    info = Extended()
    info.BasicLimitInformation.LimitFlags = 0x2000          # kill the tunnel when this process ends
    k32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info))
    k32.AssignProcessToJobObject(job, int(proc._handle))
    globals().setdefault("_jobs", []).append(job)            # keep the handle open while we run


def start_tunnel():
    """Start the Cloudflare Tunnel (play.aceclan.lol -> this server); it closes with this window."""
    if not os.path.exists(TUNNEL_CONFIG) or not os.path.exists(CLOUDFLARED):
        log("tunnel not started: cloudflared or cloudflared.yml is missing")
        return
    proc = subprocess.Popen([CLOUDFLARED, "tunnel", "--config", TUNNEL_CONFIG, "run"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    close_with_us(proc)
    atexit.register(proc.terminate)
    log("tunnel started: https://play.aceclan.lol")


@app.errorhandler(Exception)
def http_error(e):
    """A crash in an HTTP route: log it (and send it to Jerry) and answer 500 as Flask would."""
    from werkzeug.exceptions import HTTPException
    if isinstance(e, HTTPException):
        return e
    log_error(f"http {request.method} {request.path[:60]} error", e)
    return jsonify(error="Something went wrong on the server."), 500


def _thread_crash(args):
    """A background thread died: log it like any other server error."""
    if args.exc_value is not None and not isinstance(args.exc_value, SystemExit):
        log_error(f"thread {getattr(args.thread, 'name', '?')} crashed", args.exc_value)


threading.excepthook = _thread_crash


class QuietHealth(logging.Filter):
    """ACE Status checks /health every 20 seconds, and every open page on the sites pings /api/presence every 30
    (aceclan.lol/admin's "who's on"); leave those out of the log."""
    def filter(self, record):
        msg = record.getMessage()
        return "/health" not in msg and "/api/presence" not in msg


if __name__ == "__main__":
    local = "--local" in sys.argv
    logging.getLogger("werkzeug").addFilter(QuietHealth())
    if not local:
        start_tunnel()
    mtx = cinema.start_mediamtx(log, close_with_us)         # OBS live streams into the Hangout cinema (if installed)
    if mtx:
        atexit.register(mtx.terminate)
    socketio.start_background_task(cinema.live_loop, socketio.sleep)
    socketio.start_background_task(cleanup_loop)
    socketio.start_background_task(empty_loop)
    socketio.start_background_task(tick_loop)
    socketio.start_background_task(wallet.uptime_loop, socketio.sleep)
    socketio.start_background_task(suite.sample_loop, socketio.sleep)    # the "people on the sites" graph
    socketio.start_background_task(admin.restart_loop, socketio.sleep)   # restarts planned on the admin page
    # Send each update the moment it's ready. With Nagle's algorithm on, a move's answer waited behind the room
    # update sent just before it until the other end acknowledged that (about 40 ms on every move, more on Windows).
    import werkzeug.serving
    werkzeug.serving.WSGIRequestHandler.disable_nagle_algorithm = True
    log(f"ACE Games server on http://localhost:{PORT}  (games: {', '.join(g.name for g in GAMES.values())})")
    log("Close this window to stop the server" + ("" if local else " and the tunnel") + ".")
    socketio.run(app, host="127.0.0.1", port=PORT, debug=False, use_reloader=False,
                 allow_unsafe_werkzeug=True)
