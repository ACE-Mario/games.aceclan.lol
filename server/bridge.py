"""Players from outside game servers in the normal game rooms (the ACE Roblox experience, the Minecraft plugin).

An outside server can't hold a Socket.IO connection (Roblox only has HttpService), so it polls:

    POST /api/bridge/poll        header X-ACE-Key: the link key (server/saved/mclink/key.txt, shared with the
                                 Minecraft link so the person has one key)
    {"source": "rbx", "server": "<its own id, e.g. Roblox JobId>",
     "players": [{"id": "12345", "name": "Bob"}, ...],      everyone on that server who has a games menu open
     "ops": [{"p": "12345", "op": "create", "game": "poker", "options": {}},
             {"p": "12345", "op": "join", "room": "ABCD", "spectate": false},
             {"p": "12345", "op": "action", "data": {"type": "call"}},
             {"p": "12345", "op": "leave"}],
     "have": {"12345": 7},                                   the menu version it already has, per player
     "lobby": true}                                          also send the list of rooms it can join

    -> {"results": [{"ok": true, "room": "ABCD"} | {"error": "..."} per op],
        "states": {"12345": {"v": 8, "room": "ABCD", "game": "poker", "menu": {...}}},   only what changed
        "lobby": {"games": [...], "rooms": [...], "tables": [...]}}

Each outside player is seated like anyone else (same game code, same rules, same wallet for the casino), under the
player id "<source><their id>" and a connection id "ext:<source>:<player id>". server.py's broadcast() hands their
view to deliver() instead of a socket; bridge_menus turns it into a simple menu (text, cards, buttons) that the
outside server draws. A player the outside server stops listing (or a server that stops polling) leaves the room.
"""
import hmac
import os
import re
import threading
import time

import bridge_menus

SOURCES = {"rbx": "Roblox", "mc": "Minecraft"}
GONE_SECONDS = 25            # an outside server that hasn't polled for this long has lost its players
EXT_ID = re.compile(r"^[A-Za-z0-9-]{1,36}$")
KEY_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "saved", "mclink", "key.txt")

_out = {}                    # connection id -> {"v", "room", "game", "menu", "raw"}
_seen = {}                   # connection id -> (server id, last poll time)
_lock = threading.Lock()     # guards _out (deliver runs inside the server's lock, poll reads outside it)
_srv = None                  # the server module (rooms, seat_player, broadcast ...), set by register()

def _list(v):
    """A list from a request body, or an empty one if it sent anything else."""
    return v if isinstance(v, list) else []



def is_ext(sid):
    return isinstance(sid, str) and sid.startswith("ext:")


def link_key():
    """The shared link key. The Minecraft link (games.mcworld) owns the file; make one if neither has yet."""
    try:
        from games.mcworld import link_key as mc_key       # the Minecraft link thread's helper, when it's there
        return mc_key()
    except Exception:
        pass
    try:
        with open(KEY_FILE, encoding="utf-8") as f:
            key = f.read().strip()
        if key:
            return key
    except OSError:
        pass
    import secrets
    key = secrets.token_urlsafe(24)
    os.makedirs(os.path.dirname(KEY_FILE), exist_ok=True)
    with open(KEY_FILE, "w", encoding="utf-8") as f:
        f.write(key)
    return key


def deliver(sid, payload):
    """broadcast() calls this (holding the server lock) for outside players instead of a socket emit."""
    try:
        menu = bridge_menus.build(payload)
    except Exception as e:                       # a menu bug must not stop the room's broadcast
        if _srv:
            _srv.log_error(f"bridge menu {payload.get('game')}", e)
        menu = {"title": str(payload.get("game", "")), "sections": [
            {"kind": "text", "text": "This game's menu hit a problem. Try again in a moment.", "tone": "bad"}]}
    with _lock:
        old = _out.get(sid) or {}
        _out[sid] = {"v": old.get("v", 0) + 1, "room": payload.get("room"), "game": payload.get("game"),
                     "menu": menu, "raw": payload}


def pid_of(source, ext_id):
    ext_id = str(ext_id).replace("-", "")
    return source + ext_id.zfill(8) if ext_id.isalnum() else None


def _where(sid):
    return _srv.sid_index.get(sid)


def _leave(sid):
    """Take an outside player out of whatever room they're in (called holding the server lock)."""
    where = _srv.sid_index.pop(sid, None)
    if where:
        _srv.detach(sid, where)
    with _lock:
        _out.pop(sid, None)


def _create(pid, name, sid, game_id, options):
    srv = _srv
    game = srv.GAMES.get(game_id)
    if not game or game_id not in bridge_menus.MENU_GAMES:
        return {"error": "That game can't be played from here."}
    if getattr(game, "casino", False):
        return {"error": "Casino tables are always open: join one from the list."}
    if len(srv.rooms) >= srv.MAX_ROOMS:
        return {"error": "The server has too many rooms open right now."}
    options = options if isinstance(options, dict) else {}
    code = srv.new_code()
    room_key = getattr(game, "room_key", None)      # a game that names its rooms (ACE Bingo: the card's name)
    if room_key:
        code, err = room_key(options)
        if err:
            return {"error": err}
        if code in srv.rooms or getattr(game, "reserved", lambda c: False)(code):
            return {"error": "That name is already taken. Pick another name, or open that one from the list."}
    try:
        room = srv.Room(code, game, options)
    except Exception as e:
        srv.log_error(f"{game_id} new room error (bridge)", e)
        return {"error": "The server couldn't set that game up."}
    srv.rooms[room.code] = room
    room.host = pid
    srv.seat_player(room, pid, name, sid)
    srv.log(f"room {room.code} created ({game.name}) by {name} from {SOURCES.get(sid.split(':')[1], 'outside')}")
    srv.broadcast(room)
    return {"ok": True, "room": room.code}


def _join(pid, name, sid, raw, spectate):
    srv = _srv
    raw = str(raw or "").strip()
    code = raw.upper() if re.fullmatch(r"[A-Za-z]{4}", raw) else raw[:80]
    room = srv.rooms.get(code) or srv.restore_room(code)
    if not room:
        return {"error": f"There's no room {code}."}
    if room.game.id not in bridge_menus.MENU_GAMES:
        return {"error": f"{room.game.name} can't be played from here."}
    err = srv.seat_player(room, pid, name, sid, spectate=bool(spectate))
    if err:
        return {"error": err}
    srv.broadcast(room)
    return {"ok": True, "room": room.code}


def _action(pid, sid, data):
    srv = _srv
    where = _where(sid)
    room = srv.rooms.get(where[0]) if where else None
    if not room or where[1] not in room.players:
        return {"error": "You're not in a room."}
    if not isinstance(data, dict):
        return {"error": "That isn't a move."}
    data, err = bridge_menus.translate(room.game.id, data)     # picked cards, typed answers -> the game's own move
    if err:
        return {"error": err}
    try:
        err = srv.room_action(room, where[1], data)
    except Exception as e:
        srv.log_error(f"room {room.code} {room.game.id} bridge action {str(data.get('type', ''))[:30]!r} error", e)
        return {"error": "Something went wrong on the server. Try again."}
    room.touched = time.time()
    if isinstance(err, dict):
        return {"ok": True}
    if err:
        return {"error": err}
    srv.broadcast(room)
    return {"ok": True}


def lobby():
    """What an outside player can join: open rooms of the games that have menus, and the casino tables."""
    srv = _srv
    games, rooms, tables = [], [], []
    for gid in bridge_menus.MENU_GAMES:
        g = srv.GAMES.get(gid)
        if not g:
            continue
        if getattr(g, "casino", False):
            for code, label in g.tables.items():
                r = srv.rooms.get(code)
                tables.append({"room": code, "game": gid, "label": label,
                               "people": [p["name"] for p in r.players.values() if p["sids"]] if r else []})
        else:
            entry = {"game": gid, "name": g.name, "blurb": bridge_menus.BLURB.get(gid, "")}
            if getattr(g, "room_key", None):              # ACE Bingo: a new card needs a name
                entry["ask"] = {"key": "name", "label": "Name the card", "kind": "text"}
            games.append(entry)
    for code, r in srv.rooms.items():
        if r.game.id in bridge_menus.MENU_GAMES and not getattr(r.game, "casino", False) and r.game.id != "bingo":
            people = [p["name"] for p in r.players.values() if p["sids"] and not p.get("spectator")]
            if not people:
                continue
            rooms.append({"room": code, "game": r.game.id, "name": r.game.name, "people": people,
                          "inGame": srv.in_progress(r)})
    bingo = srv.GAMES.get("bingo")
    cards = []
    if bingo and hasattr(bingo, "listing"):
        online = {c: sum(1 for p in r.players.values() if p["sids"]) for c, r in srv.rooms.items() if r.game is bingo}
        cards = [{"room": "bingo:" + c["slug"], "name": c["name"], "online": c["online"], "locked": c["locked"]}
                 for c in bingo.listing(online).get("cards", [])[:30]]
    return {"games": games, "rooms": rooms, "tables": tables, "cards": cards}


def poll(body):
    srv = _srv
    source = str(body.get("source") or "")
    if source not in SOURCES:
        return {"error": "Unknown source."}, 400
    server_id = str(body.get("server") or "")[:80] or "default"
    now = time.time()
    players = {}
    for p in _list(body.get("players"))[:100]:
        if not isinstance(p, dict) or not EXT_ID.match(str(p.get("id", ""))):
            continue
        pid = pid_of(source, p["id"])
        if pid and srv.PLAYER_ID.match(pid):
            players[str(p["id"])] = (pid, srv.clean_name(p.get("name")))
    results, states = [], {}
    with srv.lock:
        mine = {sid for sid, (srv_id, _) in _seen.items() if srv_id == (source, server_id)}
        listed = set()
        for ext, (pid, name) in players.items():
            sid = f"ext:{source}:{pid}"
            _seen[sid] = ((source, server_id), now)
            listed.add(sid)
        for sid in mine - listed:                       # closed their menu, or left the Roblox server
            _seen.pop(sid, None)
            _leave(sid)
        for op in _list(body.get("ops"))[:50]:
            op = op if isinstance(op, dict) else {}
            who = players.get(str(op.get("p", "")))
            if not who:
                results.append({"error": "That player isn't listed."})
                continue
            pid, name = who
            sid = f"ext:{source}:{pid}"
            kind = op.get("op")
            if kind == "create":
                results.append(_create(pid, name, sid, str(op.get("game", "")), op.get("options")))
            elif kind == "join":
                results.append(_join(pid, name, sid, op.get("room"), op.get("spectate")))
            elif kind == "action":
                results.append(_action(pid, sid, op.get("data")))
            elif kind == "leave":
                _leave(sid)
                results.append({"ok": True})
            else:
                results.append({"error": "Unknown op."})
        have = body.get("have") if isinstance(body.get("have"), dict) else {}
        raw = bool(body.get("raw"))
        with _lock:
            for ext, (pid, _) in players.items():
                sid = f"ext:{source}:{pid}"
                cur = _out.get(sid) if _where(sid) else None
                v = cur["v"] if cur else 0
                if have.get(ext) == v:
                    continue
                st = {"v": v, "room": cur["room"] if cur else None, "game": cur["game"] if cur else None,
                      "menu": cur["menu"] if cur else None}
                if raw and cur:
                    st["raw"] = cur["raw"]
                states[ext] = st
        out = {"results": results, "states": states, "now": round(now, 2)}
        if body.get("lobby"):
            out["lobby"] = lobby()
    if source == "rbx":                                 # no links in anything Roblox shows (worlds.for_roblox)
        import worlds
        out = worlds.for_roblox(out)
    return out, 200


def sweep_loop():
    """Outside servers that stopped polling (shut down, crashed, lost the internet) lose their players."""
    while True:
        _srv.socketio.sleep(5)
        try:
            with _srv.lock:
                cut = time.time() - GONE_SECONDS
                for sid in [s for s, (_, t) in _seen.items() if t < cut]:
                    _seen.pop(sid, None)
                    _leave(sid)
        except Exception as e:
            _srv.log_error("bridge sweep error", e)


def register(app, srv):
    """srv: the server module (server.py), for its rooms and helpers."""
    global _srv
    _srv = srv
    from flask import jsonify, request

    @app.route("/api/bridge/poll", methods=["POST"])
    def bridge_poll():
        given = request.headers.get("X-ACE-Key", "")
        if not given or not hmac.compare_digest(given.encode(), link_key().encode()):   # bytes: odd characters can't crash it
            return jsonify(error="Wrong link key."), 403
        body = request.get_json(force=True, silent=True)
        out, code = poll(body if isinstance(body, dict) else {})
        return jsonify(out), code

    srv.socketio.start_background_task(sweep_loop)
