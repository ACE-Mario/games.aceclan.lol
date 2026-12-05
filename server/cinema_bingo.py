"""The Hangout cinema's bingo board: an ACE Bingo card (bingo/) on the cinema's side wall, switched on from Jerry.

Jerry (the Discord bot on this PC) picks which card hangs there and turns the board on or off with the
/api/cinema/admin/bingo route (this PC only, like the cinema's other admin routes). The choice is saved to
server/saved/cinema/bingo.json, so it survives a restart.

People in the cinema read the card with GET /api/cinema/bingo (a small snapshot of the live card, asked for every
few seconds while they're in the room) and stamp squares with POST /api/cinema/bingo/mark. Stamps go into the
card's own room, exactly like a stamp on the bingo page, so everyone on bingo/?c=<card> sees them too (and the
server calls out a BINGO the same way). The people in the cinema aren't seated in the card's room: that room holds
30 players at most, and everyone who ever walked past the board would fill it.
"""
import json
import os
import re
import threading
import time

from flask import abort, jsonify, request

HERE = os.path.dirname(os.path.abspath(__file__))
SAVE = os.environ.get("ACE_CINEMA_BINGO") or os.path.join(HERE, "saved", "cinema", "bingo.json")
PLAYER_ID = re.compile(r"^[A-Za-z0-9]{8,40}$")
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
PEEK_SECONDS = 5                                 # a card nobody has open is read from disk at most this often

_setting = None
_peek = {}                                       # slug -> (time, state) for cards that aren't open
_save_lock = threading.Lock()


def setting():
    global _setting
    if _setting is None:
        _setting = {"on": False, "card": ""}
        try:
            with open(SAVE, encoding="utf-8") as f:
                d = json.load(f)
            _setting = {"on": bool(d.get("on")), "card": str(d.get("card") or "")[:40]}
        except (OSError, ValueError, AttributeError):
            pass
    return _setting


def _save():
    with _save_lock:
        try:
            os.makedirs(os.path.dirname(SAVE), exist_ok=True)
            tmp = SAVE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(_setting, f)
            os.replace(tmp, SAVE)
        except OSError:
            pass


def snapshot(s):
    """What the board draws: the shared card (not people's own dealt cards), its stamps and the latest BINGO calls."""
    squares, marks, names = s.get("squares", {}), s.get("marks", {}), s.get("names", {})
    grid = []
    for g in s.get("grid", []):
        if g == "free":
            grid.append({"free": True})
            continue
        sq = squares.get(g) or {}
        cell = {"id": g, "text": (sq.get("text") or "").strip()}
        if g in marks:
            cell["by"] = names.get(marks[g]) or "Someone"
            cell["pid"] = marks[g]
        grid.append(cell)
    return {"name": s.get("card") or "", "slug": s.get("slug") or "", "title": s.get("title") or s.get("card") or "",
            "size": s.get("size", 5), "grid": grid, "lines": (s.get("made") or {}).get("", 0),
            "locked": bool(s.get("locked")), "calls": [{"seq": c["seq"], "name": c["name"], "lines": c["lines"]}
                                                       for c in (s.get("calls") or [])[-3:] if c.get("who") == ""]}


def register(app, log, lock, rooms, restore_room, broadcast, game):
    """game: the ACE Bingo game object (server/games/bingo.py)."""
    setting()

    def from_this_pc():
        return (request.remote_addr == "127.0.0.1" and not request.headers.get("Cf-Ray")
                and not request.headers.get("Cf-Connecting-Ip") and not request.headers.get("Origin"))

    def card_state(slug):
        """The card's live state if its room is open, else the saved one (read from disk at most every few seconds)."""
        room = rooms.get("bingo:" + slug)
        if room and room.game is game:
            return room.state
        hit = _peek.get(slug)
        if hit and time.time() - hit[0] < PEEK_SECONDS:
            return hit[1]
        st = game.restore("bingo:" + slug)
        _peek.clear()
        _peek[slug] = (time.time(), st)
        return st

    @app.route("/api/cinema/bingo")
    def cinema_bingo():
        st = setting()
        if not st["on"] or not st["card"]:
            return jsonify(on=False)
        with lock:
            s = card_state(st["card"])
            if not s or s.get("deleted"):
                return jsonify(on=False, missing=True)
            return jsonify(on=True, card=snapshot(s))

    @app.route("/api/cinema/bingo/mark", methods=["POST"])
    def cinema_bingo_mark():
        d = request.get_json(force=True, silent=True) or {}          # text/plain: no CORS preflight
        pid = str(d.get("playerId", ""))
        if not PLAYER_ID.match(pid):
            return jsonify(error="Reload the page and try again."), 400
        name = re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\x7f]", "", str(d.get("name") or ""))).strip()[:20] or "Someone"
        st = setting()
        if not st["on"] or not st["card"]:
            return jsonify(error="The bingo board is switched off."), 409
        with lock:
            code = "bingo:" + st["card"]
            room = rooms.get(code) or restore_room(code)
            if not room or room.game is not game or room.state.get("deleted"):
                return jsonify(error="That bingo card isn't there any more."), 404
            room.touched = time.time()
            s = room.state
            s["names"].setdefault(pid, name)
            if game.stamp(room, pid, name, str(d.get("id", "")), bool(d.get("on"))):
                s["names"][pid] = name
                game._changed(s)
                broadcast(room)
            return jsonify(ok=True, card=snapshot(s))

    @app.route("/api/cinema/admin/bingo", methods=["GET", "POST"])
    def cinema_admin_bingo():
        """Jerry: GET the board's setting and every card; POST {on, card} to change it."""
        if not from_this_pc():
            abort(403)
        st = setting()
        if request.method == "POST":
            d = request.get_json(force=True, silent=True) or {}
            if "card" in d:
                slug = str(d.get("card") or "")
                if slug and (not SLUG.match(slug) or len(slug) > 40):
                    return jsonify(ok=False, error="That isn't a card name."), 400
                st["card"] = slug
            if "on" in d:
                st["on"] = bool(d.get("on"))
            if st["on"] and not st["card"]:
                st["on"] = False
                _save()
                return jsonify(ok=False, error="Pick a card first."), 400
            _save()
            log(f"cinema: Jerry turned the bingo board {'on' if st['on'] else 'off'} ({st['card'] or 'no card'})")
        with lock:
            cards = game.listing({})["cards"]
        return jsonify(ok=True, on=st["on"], card=st["card"],
                       cards=[{"slug": c["slug"], "name": c["name"], "title": c["title"], "size": c["size"],
                               "filled": c["filled"], "marks": c["marks"], "updated": c["updated"]} for c in cards])
