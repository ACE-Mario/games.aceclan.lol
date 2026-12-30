"""games.aceclan.lol/admin: the ACE host's control panel for the games server.

Who may use it: only Discord accounts listed in server/discord.env as
    ADMIN_DISCORD_IDS=123456789012345678            # one or more ids, comma separated
They sign in on games.aceclan.lol/signin/ (the usual "Sign in with Discord" page, asked with ?admin=1). The games
server checks with Discord who they are and, for a listed id only, hands back an admin token: signed with the
Discord app's secret (which never leaves this PC), good for ADMIN_HOURS, and only kept in that browser tab
(sessionStorage). "Sign out everywhere" makes every token given out so far stop working. Every admin request
sends the token in its body (text/plain, so no CORS preflight), and every change is written to
server/saved/admin/actions.jsonl and the server log.

What it can do: see every room, player and watcher; close a room; remove a player (and let them back in early from
the list of removed people); make someone a room's leader; send everyone (or one room) a message, as a normal or a
warning banner; pause new games; switch single games off (no new rooms, optionally closing the open ones), or all
back on at once; restart or stop the games server. It also keeps a 24 hour graph of how many people were on (one
sample a minute, kept in memory only, so it starts again after a restart). Off games and the pause are kept in server/saved/admin/settings.json, so they survive a
restart.

Restart and stop never kill this process from inside: they hand the job to ACE Status
(G:\\AceClan\\tools\\ace_status.pyw --restart games / --stop games), the same path the PC tab in Jerry and the auto
deploy use. It's started through "cmd /c start", so it isn't a child of this server and lives on when ACE Status
ends this process; pythonw and CREATE_NO_WINDOW keep it hidden. Stop also tells ACE Status's Keep running not to
bring the server back; start it again from Jerry's PC tab or ACE Status.

Routes (all POST, all need the token): /api/admin/me (who am I), /api/admin/status (everything the panel shows),
/api/admin/log (the server log's tail) and /api/admin/action ({"op": notice | close_room | close_game | kick | unban |
leader | pause | game_off | all_on | restart | stop | cancel | signout_all, ...}; answers with the new status). server.py calls blocked() /
off_games() before making a room, and runs restart_loop() in the background.
"""
import base64
import collections
import hashlib
import hmac
import json
import os
import subprocess
import sys
import threading
import time

from flask import jsonify, request

import discord_auth
import local_only

ADMIN_HOURS = 8                                                       # an admin token works this long
MAX_TOKEN = 600                                                       # longer than any real token: refused unread
MAX_PLANNED = 600                                                     # a timed restart is at most 10 minutes off
COMMIT_EVERY = 60                                                     # seconds between git log calls for the panel
HERE = os.path.dirname(os.path.abspath(__file__))
SAVE_DIR = os.path.join(HERE, "saved", "admin")
SETTINGS_FILE = os.path.join(SAVE_DIR, "settings.json")
ACTIONS_FILE = os.path.join(SAVE_DIR, "actions.jsonl")
ACE_STATUS = os.environ.get("ACE_STATUS") or os.path.join(os.path.dirname(os.path.dirname(HERE)), "tools", "ace_status.pyw")
ACE_STATUS_KEY = os.environ.get("ACE_STATUS_KEY", "games")           # the games server's row in ACE Status
AUTO_DEPLOY_STATE = os.path.join(os.path.dirname(ACE_STATUS), "logs", "auto-deploy.json")
LOG_TAIL = collections.deque(maxlen=500)                              # the server log's last lines (server.log adds them)
STARTED = time.time()
SAMPLE_EVERY = 60                                                     # seconds between samples for the "people on" graph
HISTORY = collections.deque(maxlen=24 * 3600 // SAMPLE_EVERY)         # (time, people on, rooms open, games played)
GRAPH_STEP = 5 * 60                                                   # the panel gets one point per 5 minutes (the busiest)
_ban_names = {}                                                       # player id -> name, for the "removed" list

_settings = {"epoch": 1, "paused": False, "pause_text": "", "off": []}
_restart = {"mode": None, "at": 0.0, "by": "", "verb": "restart", "handed": False}
_lock = threading.Lock()
srv = None                                                          # the server module (set by register)


# ---- Who's allowed -------------------------------------------------------------------------
def admin_ids():
    """The Discord ids allowed in (ADMIN_DISCORD_IDS in discord.env, or the environment)."""
    raw = discord_auth.CONFIG.get("ADMIN_DISCORD_IDS", "") or os.environ.get("ADMIN_DISCORD_IDS", "")
    return {x.strip() for x in raw.replace(";", ",").split(",") if x.strip().isdigit()}


def _key():
    """The key admin tokens are signed with: made from the Discord app secret, so it never needs storing ("" = none)."""
    secret = discord_auth._secret()
    return hashlib.sha256(b"ace-admin-token:" + secret.encode()).digest() if secret else b""


def make_token(user):
    """An admin token for a Discord user who signed in just now, or None if they aren't the host."""
    if str(user.get("id")) not in admin_ids() or not _key():
        return None
    body = base64.urlsafe_b64encode(json.dumps({
        "id": str(user["id"]), "name": str(user.get("name", ""))[:32], "epoch": _settings["epoch"],
        "exp": int(time.time()) + ADMIN_HOURS * 3600}, separators=(",", ":")).encode()).decode().rstrip("=")
    return body + "." + hmac.new(_key(), body.encode(), hashlib.sha256).hexdigest()


def read_token(token):
    """The admin a token belongs to, or None: fake, old, signed out everywhere, or no longer on the list."""
    key = _key()
    if not key or not isinstance(token, str) or "." not in token or len(token) > MAX_TOKEN:
        return None
    body, _, sig = token.rpartition(".")
    # Compared as bytes: compare_digest raises on str with non-ASCII characters, which a made-up token could have.
    if not hmac.compare_digest(sig.encode(), hmac.new(key, body.encode(), hashlib.sha256).hexdigest().encode()):
        return None
    try:
        who = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    except ValueError:
        return None
    # "epoch" goes up with Sign out everywhere, so every older token stops working at once.
    if (not isinstance(who, dict) or who.get("exp", 0) < time.time() or who.get("epoch") != _settings["epoch"]
            or str(who.get("id")) not in admin_ids()):
        return None
    return who


def _origin_ok():
    """Admin requests come from the admin page (games.aceclan.lol, or localhost when testing) and nowhere else."""
    origin = request.headers.get("Origin")
    return origin is None or origin in srv.ALLOWED_ORIGINS and not origin.endswith(".discordsays.com")


def _guard():
    """(admin, body) for a good admin request, or (None, error response)."""
    if not _origin_ok():
        return None, (jsonify(error="Not from here."), 403)
    body = local_only.json_body()
    who = read_token(body.get("token"))
    if not who:
        why = "not_setup" if not admin_ids() or not _key() else "signin"
        return None, (jsonify(error="Sign in again.", why=why), 401)
    return who, body


# ---- Saved settings and the action log -----------------------------------------------------
def _load():
    """Read the saved settings (off games, pause, sign-out epoch) at start-up."""
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            _settings.update({k: data[k] for k in _settings if k in data})
    except (OSError, ValueError):
        pass


def _save():
    """Save the settings (via a temp file, so a crash never leaves half a file)."""
    from games.util import write_json          # imported here so loading admin.py doesn't load every game early
    os.makedirs(SAVE_DIR, exist_ok=True)
    write_json(SETTINGS_FILE, _settings, indent=1)


def _record(who, op, detail):
    """Write one admin action to the server log and the action log file."""
    line = {"at": int(time.time()), "by": who.get("name", ""), "id": who.get("id", ""), "op": op, **detail}
    srv.log(f"admin: {who.get('name', '?')} {op} " + json.dumps(detail, ensure_ascii=False)[:200])
    try:
        os.makedirs(SAVE_DIR, exist_ok=True)
        with open(ACTIONS_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")
    except OSError:
        pass


def _recent_actions(n=30):
    """The last n admin actions, newest first."""
    try:
        with open(ACTIONS_FILE, encoding="utf-8") as f:
            lines = collections.deque(f, maxlen=n)
        return [json.loads(x) for x in reversed(lines) if x.strip()]
    except (OSError, ValueError):
        return []


# ---- What the server lets in (called by server.py) -----------------------------------------
def blocked(game_id):
    """Why a new room of this game can't be made right now, or None."""
    if game_id in _settings["off"]:
        return "The ACE host has switched this game off for now."
    if _settings["paused"]:
        return _settings["pause_text"] or "The ACE host has paused new games for a moment. Try again soon."
    return None


def off_games():
    """The ids of the games switched off."""
    return set(_settings["off"])


# ---- Reading the server --------------------------------------------------------------------
_commit = {"at": 0.0, "text": ""}


def _git_commit():
    """The commit the server's files are on ("hash date subject"), asked of git at most once a minute."""
    if time.time() - _commit["at"] > COMMIT_EVERY:
        _commit["at"] = time.time()
        try:
            out = subprocess.run(["git", "log", "-1", "--format=%h %cI %s"], cwd=srv.SITE, capture_output=True,
                                 text=True, timeout=5, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            _commit["text"] = out.stdout.strip()[:140]
        except (OSError, subprocess.SubprocessError):
            _commit["text"] = ""
    return _commit["text"]


def _memory_mb():
    """This process's memory in MB: psutil if it's installed, else Windows' own counters, else Linux's peak; None if
    none of those work."""
    try:
        import psutil                                            # not required: shown when it's installed
        return round(psutil.Process().memory_info().rss / 1e6)
    except Exception:
        pass
    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes

            class Counters(ctypes.Structure):
                _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD)] + \
                           [(n, ctypes.c_size_t) for n in ("Peak", "WorkingSet", "QPPeak", "QP", "QNPPeak", "QNP",
                                                          "Pagefile", "PeakPagefile")]
            c = Counters()
            c.cb = ctypes.sizeof(c)
            k32, psapi = ctypes.windll.kernel32, ctypes.windll.psapi
            k32.GetCurrentProcess.restype = wintypes.HANDLE
            psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
            if psapi.GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(c), c.cb):
                return round(c.WorkingSet / 1e6)
        except Exception:
            return None
    try:
        import resource
        return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e3)   # Linux: kB (peak)
    except Exception:
        return None


def _auto_deploy():
    """The auto deploy's last word on the games server (tools/logs/auto-deploy.json), when it's on this PC."""
    try:
        with open(AUTO_DEPLOY_STATE, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(data, dict):
        return None
    # The games server's part of the file, wherever the auto deploy keeps it (its layout has changed over time).
    games = None
    for key in ("programs", "services", "restart", "restarts"):
        part = data.get(key)
        if isinstance(part, dict) and isinstance(part.get("games"), dict):
            games = part["games"]
            break
    if games is None and isinstance(data.get("games"), dict):
        games = data["games"]
    small = {k: v for k, v in (games or {}).items() if isinstance(v, (str, int, float, bool)) or v is None}
    return {"games": small or None, "at": data.get("at") or data.get("updated")}


def _sample():
    """One point for the "people on" graph: people connected (not bots), rooms open, games being played."""
    with srv.lock:
        online = sum(1 for room in srv.rooms.values() for p in room.players.values()
                     if p["sids"] and not p.get("bot"))
        playing = sum(1 for room in srv.rooms.values() if srv.closes_when_empty(room) and srv.in_progress(room))
        HISTORY.append((int(time.time()), online, len(srv.rooms), playing))


def _graph():
    """The last 24 hours for the panel, squeezed to one point per GRAPH_STEP: the busiest minute in each step (so a
    short game night still shows), as [time, people on, rooms open, games played]."""
    out = []
    for t, online, rooms, playing in list(HISTORY):
        slot = t - t % GRAPH_STEP
        if out and out[-1][0] == slot:
            last = out[-1]
            last[1], last[2], last[3] = max(last[1], online), max(last[2], rooms), max(last[3], playing)
        else:
            out.append([slot, online, rooms, playing])
    return out


def _bans(room):
    """People removed from a room who still have to wait to get back in: [{player, name, left (seconds)}]. Several
    ids of one person (a new device, see server.reclaim) show once, under the name we know."""
    now = time.time()
    seen, out = set(), []
    for pid, until in sorted(room.banned.items(), key=lambda kv: -kv[1]):
        if until <= now:
            continue
        p = room.players.get(pid)
        name = (p or {}).get("name") or _ban_names.get(pid) or ""
        key = name or pid
        if key in seen:
            continue
        seen.add(key)
        out.append({"player": pid, "name": name or "Someone", "left": int(until - now)})
    return out


def _room_row(room):
    """One room for the panel: its game, phase and everyone in it (call holding srv.lock)."""
    s = room.state if isinstance(room.state, dict) else {}
    seats = s.get("seats") or []
    people = []
    for pid, p in room.players.items():
        people.append({"id": pid, "name": p["name"], "online": bool(p["sids"]), "bot": bool(p.get("bot")),
                       "watching": bool(p.get("spectator")), "seat": seats.index(pid) if pid in seats else None,
                       "host": pid == room.host, "discord": pid.startswith("d") and pid[1:].isdigit(),
                       "outside": any(srv.bridge.is_ext(sid) for sid in p["sids"]), "kicked": bool(p.get("kicked")),
                       # seconds since they dropped out (0 while they're on): "away 3m" on their chip
                       "away": int(time.time() - p.get("left_at", time.time())) if not p["sids"] else 0})
    people.sort(key=lambda x: (x["watching"], x["bot"], not x["online"], x["name"].casefold()))
    return {"room": room.code, "game": room.game.id, "title": room.game.name, "phase": str(s.get("phase") or ""),
            "inGame": srv.in_progress(room), "people": people, "discord": bool(room.call),
            "keeps": not srv.closes_when_empty(room), "idle": int(time.time() - room.touched),
            "online": sum(1 for p in people if p["online"] and not p["bot"]), "bans": _bans(room)}


def status():
    """Everything the admin panel shows: the server, totals, every game and room, the planned restart, the log of
    admin actions."""
    with srv.lock:
        rooms = [_room_row(r) for r in srv.rooms.values()]
        playing = sum(1 for r in srv.rooms.values() if srv.closes_when_empty(r) and srv.in_progress(r))
        sockets = len(srv.sid_index)
    hidden = srv.hidden_games()
    per = collections.Counter(r["game"] for r in rooms)
    online = collections.Counter()
    for r in rooms:
        online[r["game"]] += r["online"]
    games = [{"id": g.id, "name": g.name, "hidden": g.id in hidden, "off": g.id in _settings["off"],
              "rooms": per[g.id], "online": online[g.id]} for g in srv.GAMES.values()]
    rooms.sort(key=lambda r: (-r["online"], not r["inGame"], r["idle"]))
    pending = None
    if _restart["mode"]:
        pending = {"mode": _restart["mode"], "verb": _restart["verb"], "by": _restart["by"],
                   "in": max(0, int(_restart["at"] - time.time())) if _restart["mode"] == "timer" else None,
                   "handed": _restart["handed"]}
    return {
        "server": {"started": int(STARTED), "uptime": int(time.time() - STARTED), "pid": os.getpid(),
                   "python": sys.version.split()[0], "commit": _git_commit(), "memoryMB": _memory_mb(),
                   "threads": threading.active_count(), "sockets": sockets, "maxRooms": srv.MAX_ROOMS,
                   "canRestart": _can_hand_off() is None, "restartNote": _can_hand_off()},
        "totals": {"rooms": len(rooms), "online": sum(r["online"] for r in rooms), "playing": playing,
                   "watching": sum(1 for r in rooms for p in r["people"] if p["watching"] and p["online"])},
        "paused": _settings["paused"], "pauseText": _settings["pause_text"], "pending": pending,
        "games": games, "rooms": rooms, "autoDeploy": _auto_deploy(), "actions": _recent_actions(),
        "graph": _graph(), "now": int(time.time()),
    }


# ---- Doing things --------------------------------------------------------------------------
def notice(text, to=None, kind="info"):
    """A message banner on every page connected to the server (shared/live.js shows it), or one room's."""
    payload = {"text": str(text)[:300], "kind": kind, "from": "ACE host"}
    if to:
        srv.socketio.emit("ace-notice", payload, to=to)
    else:
        srv.socketio.emit("ace-notice", payload)


def close_room(code, message):
    """Send everyone in a room back to the start screen and close it (holding srv.lock). Rooms a game keeps on
    disk (ACE Board, Tabletop) come back from their save the next time someone opens them."""
    room = srv.rooms.get(code)
    if not room:
        return "That room has already closed."
    msg = message or "The ACE host closed this room."
    notice(msg, to=room.code, kind="warn")
    for p in room.players.values():
        for sid in list(p["sids"]):
            srv.sid_index.pop(sid, None)
            if srv.bridge.is_ext(sid):
                continue
            srv.socketio.emit("kicked", {"message": msg}, to=sid)
            try:
                srv.leave_room(room.code, sid=sid)
            except Exception:
                pass
        p["sids"] = set()
    srv.rooms.pop(code, None)
    srv.forget_call_room(room)
    return None


def remove_player(code, pid, who):
    """Kick someone from a room (server.py's kick: 10 minute ban). Call holding srv.lock."""
    room = srv.rooms.get(code)
    if not room:
        return "That room has closed."
    if pid not in room.players:
        return "That player has already gone."
    return srv.kick(room, None, pid, admin=who.get("name") or "ACE host")


def _pythonw():
    """pythonw.exe next to this Python (no console window), or this Python if there isn't one."""
    exe = sys.executable or "python"
    w = os.path.join(os.path.dirname(exe), "pythonw.exe")
    return w if os.path.exists(w) else exe


def _can_hand_off():
    """Why a restart can't be handed to ACE Status from here, or None when it can."""
    if os.name != "nt":
        return "Restarts go through ACE Status on the clan PC (not available on this machine)."
    if not os.path.exists(ACE_STATUS):
        return f"ACE Status isn't at {ACE_STATUS}."
    return None


def hand_off(verb):
    """Ask ACE Status to restart or stop the games server. Started through "cmd /c start" so it's not our child
    (ACE Status ends this server with its whole process tree), hidden (CREATE_NO_WINDOW, pythonw)."""
    why = _can_hand_off()
    if why:
        return why
    try:
        srv.wallet._save()                               # casino money out on the tables is saved with the wallets
    except Exception as e:
        srv.log(f"admin: wallets not saved before {verb}: {e!r}")
    cmd = f'cmd /d /c start "" /b "{_pythonw()}" "{ACE_STATUS}" --{verb} {ACE_STATUS_KEY}'
    try:
        subprocess.Popen(cmd, cwd=os.path.dirname(ACE_STATUS), close_fds=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)
                         | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    except OSError as e:
        return f"Couldn't start ACE Status: {e}"
    srv.log(f"admin: handed '{verb}' to ACE Status")
    return None


def _quiet():
    """Nobody's connected and no game is running."""
    with srv.lock:
        players = sum(1 for room in srv.rooms.values() for p in room.players.values()
                      if p["sids"] and not p.get("bot"))
        playing = sum(1 for room in srv.rooms.values() if srv.closes_when_empty(room) and srv.in_progress(room))
    return players == 0 and playing == 0


def restart_loop(sleep):
    """Carries out a planned restart or stop: at its time, or once nobody is on (like the auto deploy waits)."""
    next_sample = time.time()
    while True:
        sleep(1)
        if time.time() >= next_sample:                   # the "people on" graph: one sample a minute
            next_sample = time.time() + SAMPLE_EVERY
            try:
                _sample()
            except Exception as e:                       # never let the graph stop a planned restart
                srv.log(f"admin: graph sample failed: {e!r}")
        with _lock:
            mode, verb, at = _restart["mode"], _restart["verb"], _restart["at"]
            if not mode or _restart["handed"]:
                continue
        go = (mode == "timer" and time.time() >= at) or (mode == "empty" and _quiet())
        if not go:
            continue
        with _lock:
            if _restart["mode"] != mode or _restart["handed"]:
                continue                                 # cancelled meanwhile
            _restart["handed"] = True
        if verb == "restart":
            notice("The games server is restarting now. Your game picks up again in a few seconds.", kind="warn")
        else:
            notice("The games server is shutting down for now.", kind="warn")
        sleep(1.5)                                       # let that message go out first
        err = hand_off(verb)
        if err:
            srv.log(f"admin: {verb} failed: {err}")
            with _lock:
                _restart.update(mode=None, handed=False)


def plan(verb, mode, seconds, who):
    """Plan a restart / stop: mode "timer" (in `seconds`, max MAX_PLANNED) or "empty" (once nobody's on).
    restart_loop carries it out. Warns everyone when there's time to."""
    if _can_hand_off():
        return _can_hand_off()
    with _lock:
        if _restart["handed"]:
            return "ACE Status is already on it."
        if _restart["mode"]:
            return "A restart or stop is already planned. Cancel it first."
        _restart.update(verb=verb, mode=mode, by=who.get("name", ""), handed=False,
                        at=time.time() + max(0, min(int(seconds or 0), MAX_PLANNED)))
    if mode == "timer" and seconds >= 5:
        word = "restarts" if verb == "restart" else "shuts down"
        notice(f"Heads up: the games server {word} in {_say(seconds)}." +
               (" You'll be put back in your game." if verb == "restart" else ""), kind="warn")
    return None


def _say(s):
    """Seconds in words: "45 seconds", "1 minute", "5 minutes"."""
    s = int(s)
    return f"{s} seconds" if s < 60 else f"{s // 60} minute{'s' if s >= 120 else ''}"


def cancel(who):
    """Call off a planned restart / stop, unless ACE Status already has it."""
    with _lock:
        if not _restart["mode"]:
            return "Nothing is planned."
        if _restart["handed"]:
            return "Too late: ACE Status is already restarting it."
        was_timer = _restart["mode"] == "timer"
        _restart.update(mode=None)
    if was_timer:
        notice("Never mind: the games server isn't restarting after all.")
    return None


def action(who, body):
    """Carry out one admin action ({"op": ...}). Returns an error, or None; every change is recorded."""
    op = str(body.get("op") or "")
    if op == "notice":
        text = str(body.get("text") or "").strip()
        if not text:
            return "Write a message first."
        code = str(body.get("room") or "")
        if code and code not in srv.rooms:
            return "That room has closed."
        kind = "warn" if body.get("kind") == "warn" else "info"     # warn = the orange banner
        notice(text, to=code or None, kind=kind)
        _record(who, op, {"text": text[:300], "room": code, "kind": kind})
        return None
    if op == "close_room":
        code = str(body.get("room") or "")
        with srv.lock:
            err = close_room(code, str(body.get("message") or "")[:200])
        if not err:
            _record(who, op, {"room": code})
        return err
    if op == "close_game":
        gid = str(body.get("game") or "")
        with srv.lock:
            codes = [c for c, r in srv.rooms.items() if r.game.id == gid]
            for c in codes:
                close_room(c, "The ACE host closed this game for now.")
        _record(who, op, {"game": gid, "rooms": codes})
        return None
    if op == "kick":
        code, pid = str(body.get("room") or ""), str(body.get("player") or "")
        with srv.lock:
            room = srv.rooms.get(code)
            name = room.players[pid]["name"] if room and pid in room.players else ""
            err = remove_player(code, pid, who)
            if not err and room:
                if name:
                    _ban_names[pid] = name                # so the "removed" list can still name them
                srv.broadcast(room)
        if not err:
            _record(who, op, {"room": code, "player": pid, "name": name})
        return err
    if op == "unban":
        # Let someone removed from a room back in now instead of after the 10 minutes (every id they used there).
        code, pid = str(body.get("room") or ""), str(body.get("player") or "")
        with srv.lock:
            room = srv.rooms.get(code)
            if not room:
                return "That room has closed."
            if pid not in room.banned:
                return "They can already come back in."
            name = _ban_names.get(pid) or (room.players.get(pid) or {}).get("name") or ""
            ids = {pid} | {new for new, old in room.alias.items() if old == pid} | \
                  {old for new, old in room.alias.items() if new == pid}
            for i in ids:
                room.banned.pop(i, None)
        _record(who, op, {"room": code, "player": pid, "name": name})
        return None
    if op == "leader":
        # Make someone the room's leader (the person who runs Leader tools), e.g. when the leader has gone quiet.
        code, pid = str(body.get("room") or ""), str(body.get("player") or "")
        with srv.lock:
            room = srv.rooms.get(code)
            if not room:
                return "That room has closed."
            p = room.players.get(pid)
            if not p:
                return "That player has already gone."
            if p.get("bot") or p.get("spectator"):
                return "Bots and people only watching can't be the leader."
            if room.host == pid:
                return f"{p['name']} is already the leader."
            room.host = pid
            srv.note_leader(room, f"[Admin] The ACE host made {p['name']} the leader.")
            srv.broadcast(room)
            name = p["name"]
        _record(who, op, {"room": code, "player": pid, "name": name})
        return None
    if op == "pause":
        with _lock:
            _settings["paused"] = bool(body.get("on"))
            _settings["pause_text"] = str(body.get("text") or "").strip()[:200]
            _save()
        _record(who, op, {"on": _settings["paused"], "text": _settings["pause_text"]})
        return None
    if op == "game_off":
        gid = str(body.get("game") or "")
        if gid not in srv.GAMES:
            return "There's no game called that."
        with _lock:
            off = set(_settings["off"])
            if body.get("on"):
                off.add(gid)
            else:
                off.discard(gid)
            _settings["off"] = sorted(off)
            _save()
        _record(who, op, {"game": gid, "off": bool(body.get("on"))})
        return None
    if op == "all_on":
        # Every game that was switched off goes back on in one press.
        with _lock:
            was = list(_settings["off"])
            _settings["off"] = []
            _save()
        if not was:
            return "No game is switched off."
        _record(who, op, {"games": was})
        return None
    if op in ("restart", "stop"):
        mode = str(body.get("when") or "now")
        if mode not in ("now", "empty"):
            return "Restart when?"
        seconds = int(body.get("seconds") or 0) if str(body.get("seconds") or "0").isdigit() else 0
        err = plan(op, "timer" if mode == "now" else "empty", seconds, who)
        if not err:
            _record(who, op, {"when": mode, "seconds": seconds})
        return err
    if op == "cancel":
        err = cancel(who)
        if not err:
            _record(who, op, {})
        return err
    if op == "signout_all":
        with _lock:
            _settings["epoch"] = int(_settings["epoch"]) + 1
            _save()
        _record(who, op, {})
        return None
    return "The server doesn't know that one."


def register(app, server):
    """Add the /api/admin routes to the Flask app. `server` is server.py itself (rooms, lock, socketio, log ...)."""
    global srv
    srv = server
    _load()

    @app.route("/api/admin/me", methods=["POST"])
    def admin_me():
        who, body = _guard()
        if not who:
            return body
        return jsonify(user={"id": who["id"], "name": who["name"]}, expires=who["exp"])

    @app.route("/api/admin/status", methods=["POST"])
    def admin_status():
        who, body = _guard()
        if not who:
            return body
        return jsonify(status())

    @app.route("/api/admin/log", methods=["POST"])
    def admin_log():
        who, body = _guard()
        if not who:
            return body
        n = body.get("n") if isinstance(body.get("n"), int) else 200
        return jsonify(lines=list(LOG_TAIL)[-min(500, max(10, n)):])

    @app.route("/api/admin/action", methods=["POST"])
    def admin_action():
        who, body = _guard()
        if not who:
            return body
        err = action(who, body)
        out = {"ok": not err, "status": status()}
        if err:
            out["error"] = err
        return jsonify(out), (400 if err else 200)
