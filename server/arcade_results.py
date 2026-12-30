"""Arcade results: a short memory of the games people finished, for the Hangout Arcade's "Tonight at the Arcade" board.

Every seated game ends with SeatedGame.finish(s, winner, result): the state gets over=True, the winning seat (an index
into s["seats"], a list of them for a tie, or None for co-op games and shows nobody "wins") and the result line the
game shows at the end. server.py's broadcast() calls note(room) after each change; the first time a room's game is
over this keeps one line about it. Nothing is changed in the games themselves.

Only games with at least one real person in a seat are kept (a room of bots testing itself isn't news), and only what
the game already shows everyone: its name, who played, who won and the result line. Saved to
server/saved/arcade/results.json (not in git), the last MAX_KEEP games.

    /api/arcade/results   {results: [{game, title, room, at, players, winners, bots, result}], now}
                          newest first; "at" and "now" are unix seconds, so a page can say "12 min ago"
                          and count this week's wins itself.
"""
import json
import os
import threading
import time

from flask import jsonify

SAVE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "saved", "arcade")
SAVE_FILE = os.path.join(SAVE_DIR, "results.json")
MAX_KEEP = 300                 # about a month of busy game nights; the board only shows the last week anyway
SKIP = {"hangout", "casino", "cardroom", "studio", "tabletop", "dnd", "board", "bingo", "townsquare", "mcworld"}
FLAG = "_arcadeNoted"          # put in a game's state once its finish has been kept (cleared when a new game starts)

_lock = threading.Lock()
_results = []
_log = print


def _load():
    """Read the saved results when the server starts (a missing or broken file just means an empty board)."""
    global _results
    try:
        with open(SAVE_FILE, encoding="utf-8") as f:
            data = json.load(f)
        _results = [r for r in data.get("results", []) if isinstance(r, dict)][:MAX_KEEP]
    except FileNotFoundError:
        _results = []
    except Exception as e:                               # a half-written file must not stop the server starting
        _log(f"arcade results.json could not be read: {e}")
        _results = []


def _save():
    """Write the list out (a temp file first, so a crash mid-write never leaves a broken file)."""
    try:
        os.makedirs(SAVE_DIR, exist_ok=True)
        tmp = SAVE_FILE + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"results": _results}, f, ensure_ascii=False)
        os.replace(tmp, SAVE_FILE)
    except Exception as e:
        _log(f"arcade results.json could not be saved: {e}")


def note(room):
    """Called after every state change of a room: keep one line the first time its game is over.

    Cheap when nothing happened (two dict lookups), so it's fine to call from broadcast()."""
    s = room.state
    if not isinstance(s, dict) or "over" not in s:
        return                                           # not a seated game (Ace Agents, the Hangout, tables...)
    if not s.get("over"):
        s.pop(FLAG, None)                                # a new game in the same room: its finish counts again
        return
    if s.get(FLAG):
        return
    s[FLAG] = True
    game = room.game
    if getattr(game, "id", "") in SKIP:
        return
    seats = s.get("seats") or []
    people = room.players

    def name_of(pid):
        return (people.get(pid) or {}).get("name") or "Someone"

    def is_bot(pid):
        return bool((people.get(pid) or {}).get("bot"))

    humans = [name_of(pid) for pid in seats if not is_bot(pid)]
    if not humans:
        return                                           # bots only: nobody played
    win = s.get("winner")
    idx = win if isinstance(win, list) else ([win] if isinstance(win, int) else [])
    winners = []
    for i in idx:
        if isinstance(i, int) and 0 <= i < len(seats):
            winners.append({"name": name_of(seats[i]), "bot": is_bot(seats[i])})
    entry = {
        "game": getattr(game, "id", ""), "title": getattr(game, "name", "") or getattr(game, "id", ""),
        "room": room.code, "at": int(time.time()), "players": humans[:12],
        "bots": sum(1 for pid in seats if is_bot(pid)), "winners": winners[:6],
        "result": str(s.get("result") or "")[:160],
    }
    with _lock:
        _results.insert(0, entry)
        del _results[MAX_KEEP:]
        _save()


def results():
    """The kept results, newest first (a copy)."""
    with _lock:
        return list(_results)


def register(app, log=print):
    """Load the saved list and add /api/arcade/results."""
    global _log
    _log = log
    _load()

    @app.route("/api/arcade/results")
    def arcade_results():
        """What finished lately (the Hangout Arcade's board and the cabinets' "last winner" line)."""
        return jsonify(results=results()[:120], now=int(time.time()))
