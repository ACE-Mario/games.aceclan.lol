"""One clan world across the web Hangout, the clan Minecraft server and the ACE Roblox experience.

Three things are shared, whichever world someone is in:

  chat     One channel: the Hangout room's chat (room "hangout", state["chat"]). Lines from outside carry
           src "mc" / "rbx" and id "<src>:<their id>"; web lines carry src "web". Each world reads back the lines
           that didn't come from it, after the last line number it has (chatAck).
  people   Everyone and where they are: area (the Hangout room id, lounge / arcade / casino ...), position in Hangout
           metres in that room [x, z, facing], walking speed, last emote. Outside people show in the web Hangout as
           avatars with a tag, in their area; a world draws the others in its own copy of each room. Going through a
           door is just an area change. Emotes: a counter "en" goes up with each emote, so the same emote twice
           still plays twice. Emote names are the Hangout's (wave dance cheer laugh gg sit jump point).
  tables   Every game table that's live: the Card Room felts, the casino tables and any other game room being
           played (Crown Quest, Dice ...), with who's sitting, how many watch and a one-line status. "area" says
           which Hangout room has the matching table (None for games with no table in the Hangout). Watching or
           sitting down from Minecraft / Roblox is the bridge's join op (/api/bridge/poll, spectate true/false).

Outside worlds use it in one of two ways (both need the shared link key, header X-ACE-Key):
  - their own sync endpoint (server/mclink.py, server/rbxlink.py) calls the functions below, HOLDING the server lock;
  - or POST /api/worlds/sync:
        {"source": "rbx", "server": "<JobId>", "chatAck": 12,
         "chat": [{"id": "123", "name": "Bob", "text": "hi", "area": "lounge"}],
         "people": [{"id": "123", "name": "Bob", "look": {"body": "#..", "accent": "#..", "skin": "#.."},
                     "area": "lounge", "pos": [x, z, f], "y": 0, "m": 1, "e": "wave", "en": 3}]}
        -> {"chat": [{"n", "src", "id", "by", "text", "area"}], "chatAck": 14,
            "people": [{"src", "id", "n", "a", "pos", "y", "m", "look", "e", "en"}],
            "tables": [...as tables() below...], "casino": {...as casino() below...}, "now": <server time>}
    "people" replaces that world's whole list each time (someone missing has left). A world that stops calling
    loses its people after GONE_SECONDS.

Text from outside is cut to 140 characters here; Roblox filters it with TextService on its side (Roblox rules).
Everything sent to Roblox (chat, names, table signs, bridge menus) also has links taken out here first (for_roblox):
Roblox moderation counts a web address or an invite as an off-platform link, whoever typed it.
"""
import hmac
import json
import re
import threading
import time

SOURCES = {"web": "Hangout", "mc": "Minecraft", "rbx": "Roblox"}
OUTSIDE = ("mc", "rbx")
HANGOUT = "hangout"                  # the website's one Hangout room (server/games/hangout.py)
CARDS = "hangout-cards"              # the Card Room (server/games/cardroom.py)
GONE_SECONDS = 20                    # a world that hasn't synced for this long has no people in it any more
MAX_TEXT = 140                       # characters in one chat line from outside
MAX_LINES = 20                       # chat lines taken from one sync
MAX_PEOPLE = 80                      # people taken from one sync
CHAT_KEEP = 30                       # Hangout chat lines kept
TABLES_EVERY = 1.0                   # tables() is worked out at most this often
LOOP_SECONDS = 3                     # the background loop's beat
EXT_ID = re.compile(r"^[A-Za-z0-9_.-]{1,40}$")
AREA = re.compile(r"^[a-z0-9-]{1,24}$")
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
EMOTES = {"wave", "dance", "cheer", "laugh", "gg", "sit", "jump", "point"}
MAX_BODY = 200_000
FIXED_TABLE_GAMES = {"poker", "canasta"}      # live rooms of these go on a free Card Room felt by themselves

_srv = None
_seen = {}                           # source -> last time it sent its people
_tables_cache = (0.0, None)          # (when, (tables, as JSON, version number)): see tables_cached
_tables_lock = threading.Lock()


def _list(v):
    """A list from a request body, or an empty one if it sent anything else."""
    return v if isinstance(v, list) else []


# Web addresses, invites and handles that must never reach Roblox: "https://...", "www...", "discord.gg/...",
# "games.aceclan.lol", "bit.ly/x". A name.tld with a common top-level domain counts; "e.g." or "3.5" don't.
TLDS = ("com|net|org|lol|gg|io|co|me|tv|xyz|app|dev|ly|be|uk|au|us|ca|de|gl|site|online|link|live|fun|info|biz|club|"
        "shop|store|gay|to|cc|ru|fm|nz|edu|gov|ai|so|sh|tk|ml|ga|cf|gq|top|page|zip|mov|games|game|chat|social|stream")
LINK = re.compile(r"(?i)(?:\b(?:https?|ftp)\s*:\s*/\s*/\S*|\bwww\s*\.\s*\S+|\bdiscord(?:app)?\s*\.\s*(?:gg|com|me|io)\S*"
                  r"|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:" + TLDS + r")\b(?:/\S*)?)")
ROBLOX_KEEP = {"act", "id", "room", "game", "table", "area", "src", "key", "prefix", "look", "e", "c", "tone", "kind",
               "world", "edits", "refused", "placeable", "pick"}       # codes and data, not text people read


def no_links(text):
    """Text with every web address / invite swapped for "[link removed]" (anything that isn't text is left alone)."""
    return LINK.sub("[link removed]", text) if isinstance(text, str) else text


def for_roblox(obj, key=None):
    """A copy of an answer for Roblox with every link taken out of the text in it (ids and codes left alone)."""
    if key in ROBLOX_KEEP:
        return obj
    if isinstance(obj, str):
        return no_links(obj)
    if isinstance(obj, dict):
        return {k: for_roblox(v, k) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [for_roblox(v, key) for v in obj]
    return obj


def _num(v, lo, hi, default=0.0):
    """A number from a world, clamped to lo..hi (default if it isn't a finite number)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if f != f or f in (float("inf"), float("-inf")):
        return default
    return max(lo, min(hi, f))


def _hangout():
    """The Hangout room, made if nobody is in it yet (call holding the lock)."""
    room = _srv.rooms.get(HANGOUT) or _srv.restore_room(HANGOUT)
    return room if room is not None and room.game.id == "hangout" else None


def _emit(event, data):
    """A socket message to everyone in the web Hangout."""
    _srv.socketio.emit(event, data, to=HANGOUT)


# ---- Chat -----------------------------------------------------------------------------------------------------------
def clean_text(text):
    """Chat text from outside: one line, no control characters, MAX_TEXT long at most."""
    return re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\x7f]", " ", str(text or ""))).strip()[:MAX_TEXT]


def _area(src, value):
    """The Hangout area someone from outside is in; one we don't know becomes their world's own name."""
    area = str(value or "")
    return area if AREA.match(area) else ("minecraft" if src == "mc" else "roblox")


def chat_in(src, lines):
    """Lines said in Minecraft / Roblox: [{"id", "name", "text", "area"}]. Returns how many went in."""
    if src not in OUTSIDE:
        return 0
    room = _hangout()
    if room is None:
        return 0
    s = room.state
    added = 0
    for line in _list(lines)[:MAX_LINES]:
        if not isinstance(line, dict):
            continue
        text = clean_text(line.get("text"))
        ext = str(line.get("id") or line.get("name") or "")[:40]
        if not text or not EXT_ID.match(ext):
            continue
        s["chats"] += 1                          # every line gets the next number, so worlds can ask "since n"
        s["chat"].append({"n": s["chats"], "id": f"{src}:{ext}", "by": _srv.clean_name(line.get("name")),
                          "text": text, "area": _area(src, line.get("area")), "src": src, "at": time.time()})
        added += 1
    if added:
        del s["chat"][:-CHAT_KEEP]
        room.touched = time.time()               # only Minecraft / Roblox chatting still counts as the room in use
        _srv.broadcast(room)
    return added


def chat_since(src, ack):
    """The lines a world hasn't had yet (not its own), and the number to send back next time."""
    room = _hangout()
    if room is None:
        return [], 0
    s = room.state
    try:
        ack = int(ack)
    except (TypeError, ValueError):
        ack = -1
    if ack < 0 or ack > s["chats"]:          # first call (or the games server restarted): nothing old
        return [], s["chats"]
    out = [{"n": c["n"], "src": c.get("src", "web"), "id": c["id"], "by": c["by"], "text": c["text"],
            "area": c.get("area")} for c in s["chat"] if c["n"] > ack and c.get("src", "web") != src]
    return out, s["chats"]


# ---- People ---------------------------------------------------------------------------------------------------------
def _look(v):
    """An avatar's colours from outside: only #rrggbb body / accent / skin are kept."""
    v = v if isinstance(v, dict) else {}
    out = {}
    for k in ("body", "accent", "skin"):
        if COLOR.match(str(v.get(k, ""))):
            out[k] = v[k]
    return out


def set_outside(src, people):
    """Everyone in one outside world right now (replaces that world's list). Tells the web Hangout: new people and
    people who left get a full update, moves and emotes go out as quick live messages."""
    if src not in OUTSIDE:
        return
    room = _hangout()
    if room is None:
        return
    _seen[src] = time.time()
    if people:
        room.touched = _seen[src]                # people in Minecraft / Roblox keep the Hangout room from closing as idle
    s = room.state
    old = s.setdefault("outside", {}).get(src, {})
    new = {}
    changed = False
    for p in _list(people)[:MAX_PEOPLE]:
        if not isinstance(p, dict):
            continue
        ext = str(p.get("id") or "")[:40]
        if not EXT_ID.match(ext) or ext in new:
            continue
        pos = p.get("pos") if isinstance(p.get("pos"), (list, tuple)) and len(p.get("pos")) >= 3 else None
        e = str(p.get("e") or "")
        q = {"name": _srv.clean_name(p.get("name")), "look": _look(p.get("look")),
             "area": _area(src, p.get("area")),
             "pos": [round(_num(pos[0], -500, 500), 2), round(_num(pos[1], -500, 500), 2), round(_num(pos[2], -10, 10), 3)] if pos else None,
             "y": round(_num(p.get("y"), 0, 5), 2), "m": round(_num(p.get("m"), 0, 2.5), 1),
             "e": e if e in EMOTES else None, "en": int(_num(p.get("en"), 0, 1e9))}
        new[ext] = q
        was = old.get(ext)
        pid = f"{src}:{ext}"
        # Someone new (or renamed / restyled) needs a full room update; moving and emoting only a quick live message.
        if not was or was["name"] != q["name"] or was["look"] != q["look"]:
            changed = True
        elif q["pos"] and (was["pos"] != q["pos"] or was["area"] != q["area"] or was["m"] != q["m"] or was["y"] != q["y"]):
            _emit("live", {"t": "mv", "id": pid, "p": q["pos"], "a": q["area"], "m": q["m"], "k": 0, "y": q["y"]})
        elif was["area"] != q["area"]:
            _emit("live", {"t": "mv", "id": pid, "p": q["pos"] or [0, 0, 0], "a": q["area"], "m": 0, "k": 0, "y": 0})
        if q["e"] and was and q["en"] != was["en"]:
            _emit("live", {"t": "emo", "id": pid, "e": q["e"]})
    if set(old) - set(new):
        changed = True
    s["outside"][src] = new
    if changed:
        _srv.broadcast(room)


def drop_stale():
    """A world that stopped sending (its server shut down) loses its people."""
    room = _srv.rooms.get(HANGOUT)
    if room is None:
        return
    cut = time.time() - GONE_SECONDS
    for src, t in list(_seen.items()):
        if t < cut and room.state.get("outside", {}).get(src):
            room.state["outside"][src] = {}
            _seen.pop(src, None)
            _srv.broadcast(room)


def outside_people(room):
    """For the Hangout's view: the outside people as Hangout people (server/games/hangout.py)."""
    out = []
    for src, ppl in (room.state.get("outside") or {}).items():
        for ext, q in ppl.items():
            out.append({"id": f"{src}:{ext}", "name": q["name"], "online": True, "look": q["look"], "area": q["area"],
                        "pos": q["pos"], "voice": False, "src": src})
    return out


def people(exclude_src=None):
    """Everyone in every world except exclude_src's own people: for a world to draw the others."""
    room = _hangout()
    if room is None:
        return []
    out = []
    if exclude_src != "web":
        for pid, p in room.players.items():
            if not p.get("sids") or p.get("bot") or p.get("spectator"):
                continue
            emo = p.get("emo") or [None, 0]
            out.append({"src": "web", "id": pid, "n": p["name"], "a": p.get("area") or "lounge", "pos": p.get("pos"),
                        "y": p.get("y", 0), "m": p.get("m", 0), "look": _look(p.get("look")), "e": emo[0], "en": emo[1]})
    for src, ppl in (room.state.get("outside") or {}).items():
        if src == exclude_src:
            continue
        for ext, q in ppl.items():
            out.append({"src": src, "id": ext, "n": q["name"], "a": q["area"], "pos": q["pos"], "y": q["y"],
                        "m": q["m"], "look": q["look"], "e": q["e"], "en": q["en"]})
    return out


# ---- Tables ---------------------------------------------------------------------------------------------------------
def _status(room):
    """One short line about how a game is going, for a sign over its table."""
    s = room.state if isinstance(room.state, dict) else {}
    if not _srv.in_progress(room):
        return "Waiting to start" if room.players else "Free table"
    bits = []
    phase = str(s.get("phase") or "").replace("_", " ")
    if phase and phase not in ("play", "playing", "game"):
        bits.append(phase[:1].upper() + phase[1:])
    for key in ("round", "hand", "handNo", "turnNo"):
        if isinstance(s.get(key), int) and s.get(key) > 0:
            bits.append(f"{key.replace('No', '').capitalize()} {s[key]}")
            break
    turn = s.get("turn")
    seats = s.get("seats") or []
    pid = seats[turn] if isinstance(turn, int) and isinstance(seats, list) and 0 <= turn < len(seats) else turn
    if isinstance(pid, str) and pid in room.players:
        bits.append(f"{room.players[pid]['name']}'s turn")
    return " · ".join(bits[:3]) or "Playing"


def _table(room, table_id, area, label, game_id=None):
    """One table for the list: which game, who's sitting (people from `room`, if a room is on it), watchers, status."""
    g = room.game if room else _srv.GAMES.get(game_id)
    entry = {"table": table_id, "area": area, "room": room.code if room else None, "game": g.id if g else game_id,
             "name": g.name if g else game_id, "label": label, "seats": [], "watchers": 0, "inGame": False,
             "status": "Free table"}
    if room:
        s = room.state if isinstance(room.state, dict) else {}
        seats = s.get("seats") if isinstance(s.get("seats"), list) else None
        # Who counts as sitting: everyone in a game with no seat list, else the seated (or with a role / team);
        # at a casino table everyone in the room is playing.
        people = [(pid, p) for pid, p in room.players.items() if not p.get("spectator")
                  and (seats is None or pid in seats or p.get("role") or p.get("team") or getattr(g, "casino", False))]
        entry["seats"] = [p["name"] + (" (bot)" if p.get("bot") else "") for _, p in people if p["sids"] or p.get("bot")]
        entry["watchers"] = sum(1 for p in room.players.values() if p.get("spectator") and p["sids"])
        entry["inGame"] = _srv.in_progress(room)
        entry["status"] = _status(room)
    return entry


def _place_on_felts():
    """Live poker / canasta rooms that aren't on a Card Room felt go on a free one, so a game started anywhere
    (a Minecraft chest menu, Roblox, the poker page) shows on a real table in every world."""
    cards = _srv.rooms.get(CARDS) or _srv.restore_room(CARDS)
    if cards is None or cards.game.id != "cardroom":
        return
    tables = cards.state["tables"]
    from games.cardroom import TABLES as kinds
    on = {t["room"] for t in tables.values() if t}
    changed = False
    for code, room in list(_srv.rooms.items()):
        if room.game.id not in FIXED_TABLE_GAMES or code in on or not _srv.in_progress(room):
            continue
        if not any(p["sids"] for p in room.players.values() if not p.get("bot")):
            continue
        free = [t for t, kind in kinds.items() if kind == room.game.id and not tables.get(t)]
        if not free:
            continue
        cards.state["games"] += 1
        tables[free[0]] = {"n": cards.state["games"], "game": room.game.id, "room": code, "by": "ACE",
                           "byId": "worlds", "at": time.time()}
        on.add(code)
        changed = True
    for t, table in tables.items():                  # a room that closed frees its felt
        if table and table["room"] not in _srv.rooms and not _srv.restore_room(table["room"]):
            tables[t] = None
            changed = True
    if changed:
        _srv.broadcast(cards)


def tables():
    """Every table in the Hangout (Card Room felts, casino tables) and every other game being played now."""
    srv = _srv
    out = []
    done = set()
    cards = srv.rooms.get(CARDS)
    try:
        from games.cardroom import TABLES as FELTS
    except Exception:
        FELTS = {}
    for t, kind in FELTS.items():
        bound = cards.state["tables"].get(t) if cards else None
        room = srv.rooms.get(bound["room"]) if bound else None
        out.append(_table(room, t, "cardroom", f"{'Poker' if kind == 'poker' else 'Canasta'} table {t[1:]}", kind))
        if room:
            done.add(room.code)
    for game in srv.GAMES.values():
        if not getattr(game, "casino", False):
            continue
        for code, label in game.tables.items():  # the casino games: fixed room names, one per table
            room = srv.rooms.get(code)
            e = _table(room, code, "casino", label, game.id)
            e["room"] = code                        # casino tables are always open, with or without a room yet
            out.append(e)
            done.add(code)
    out += _chess_tables()
    for code, room in srv.rooms.items():
        if code in done or room.game.id in ("hangout", "cardroom", "mcworld", "townsquare", "studio", "hangoutbuild",
                                            "acechess"):
            continue
        if not srv.can_spectate(room.game):
            continue
        e = _table(room, None, None, room.game.name)
        if not any(not n.endswith("(bot)") for n in e["seats"]):
            continue                                # nobody is playing (yet, or any more)
        out.append(e)
    return out


CHESS_NAMES = ("The Grand Table", "West Table", "East Table")    # hangout/rooms/chessroom.js TABLE_DEFS


def _chess_tables():
    """The Chess Room's three tables (server/games/acechess.py, one room "hangout-chess" holds all three)."""
    try:
        from games.acechess import ROOM, TABLES
    except Exception:
        return []
    room = _srv.rooms.get(ROOM)
    s = room.state if room is not None and room.game.id == "acechess" and isinstance(room.state, dict) else {}
    boards = s.get("tables") if isinstance(s.get("tables"), list) else []
    out = []
    for i in range(TABLES):
        t = boards[i] if i < len(boards) and isinstance(boards[i], dict) else {}
        seats = []
        for key, side in (("white", "White"), ("black", "Black")):
            seat = t.get(key)
            if isinstance(seat, dict):
                seats.append(f"{side}: {seat.get('name') or '?'}{' (bot)' if seat.get('kind') == 'bot' else ''}")
        status = t.get("status")
        moves = t.get("moves") if isinstance(t.get("moves"), list) else []
        black_first = str(t.get("fen0") or "").split(" ")[1:2] == ["b"]        # a set-up position, black to start
        if status == "playing":
            text = f"Move {(len(moves) + black_first) // 2 + 1} · {'White' if (len(moves) + black_first) % 2 == 0 else 'Black'} to move"
        elif status == "over" and t.get("result"):
            text = f"Finished {t['result']}" + (f" ({t['reason']})" if t.get("reason") else "")
        else:
            text = "Setting up" if seats else "Free table"
        out.append({"table": f"chess-{i + 1}", "area": "chessroom", "room": ROOM, "game": "acechess",
                    "name": "Chess", "label": CHESS_NAMES[i] if i < len(CHESS_NAMES) else f"Chess table {i + 1}",
                    "seats": seats, "watchers": 0, "inGame": status == "playing", "status": text})
    return out


def tables_cached():
    """tables() at most once a second, however many worlds ask (call holding the lock)."""
    # Each table carries a version number "v" that goes up only when the list really changed, so a world can skip
    # redrawing its signs when nothing did.
    global _tables_cache
    now = time.time()
    with _tables_lock:
        at, cached = _tables_cache
        if cached is None or now - at > TABLES_EVERY:
            out = tables()
            as_json = json.dumps(out, sort_keys=True)
            version = cached[2] + (as_json != cached[1]) if cached else 1
            cached = (out, as_json, version)
            _tables_cache = (now, cached)
        return [dict(t, v=cached[2]) for t in cached[0]]


# ---- The endpoint and the background loop ---------------------------------------------------------------------------
def sync(body):
    """POST /api/worlds/sync (see the top of the file): take in a world's people and chat, answer with everything
    else. Returns (answer, HTTP status)."""
    src = str(body.get("source") or "")
    if src not in OUTSIDE:
        return {"error": "Unknown source."}, 400
    with _srv.lock:
        if isinstance(body.get("people"), list):
            set_outside(src, body["people"])
        if isinstance(body.get("chat"), list):
            chat_in(src, body["chat"])
        lines, ack = chat_since(src, body.get("chatAck"))
        out = {"ok": True, "chat": lines, "chatAck": ack, "people": people(src), "tables": tables_cached(),
               "casino": casino(src), "now": round(time.time(), 2)}
        return (for_roblox(out) if src == "rbx" else out), 200


def casino(src):
    """What the casino's live screens show: the slots jackpot, the High Rollers board, the big wins, and the wallet
    of everyone from this world who is in the casino right now (their own "YOUR WALLET" screen), keyed by their id.
    Wallet ids are the bridge's (source + id padded to 8), the same wallet they play with at the tables."""
    import wallet
    room = _hangout()
    mine = (room.state.get("outside", {}).get(src, {}) if room else {})
    wallets = {}
    for ext, q in mine.items():
        if q.get("area") != "casino" or not ext.isalnum():
            continue
        pid = src + ext.zfill(8)
        bal = wallet.touch(pid, q.get("name"))
        wallets[ext] = {"balance": int(bal), "nextPayIn": int(wallet.next_pay_in(pid)), "hourly": wallet.HOURLY}
    return {"jackpot": wallet.jackpot(2500),
            "leaders": [{"name": x["name"], "balance": int(x["balance"])} for x in wallet.leaders(6)],
            "feed": [{"name": f["name"], "game": f.get("game") or "", "amount": int(f["amount"])} for f in wallet.feed(6)],
            "wallets": wallets}


def loop():
    """Background: every few seconds drop worlds that went quiet and put live card games on Card Room felts."""
    while True:
        _srv.socketio.sleep(LOOP_SECONDS)
        try:
            with _srv.lock:
                drop_stale()
                _place_on_felts()
        except Exception as e:
            _srv.log_error("worlds loop error", e)


def register(app, srv):
    """Add /api/worlds/sync and /api/worlds/tables and start the background loop. srv: the server module (server.py)."""
    global _srv
    _srv = srv
    from flask import jsonify, request
    import bridge

    @app.route("/api/worlds/sync", methods=["POST"])
    def worlds_sync():
        given = request.headers.get("X-ACE-Key", "")
        if not given or not hmac.compare_digest(given.encode(), bridge.link_key().encode()):
            return jsonify(error="Wrong link key."), 403
        if (request.content_length or 0) > MAX_BODY:
            return jsonify(error="Too much at once."), 413
        body = request.get_json(force=True, silent=True)
        out, code = sync(body if isinstance(body, dict) else {})
        return jsonify(out), code

    @app.route("/api/worlds/tables")
    def worlds_tables():
        """The live tables, for anyone (no key: it's only what the Watch buttons already show)."""
        with srv.lock:
            return jsonify(tables=tables_cached())

    srv.socketio.start_background_task(loop)
