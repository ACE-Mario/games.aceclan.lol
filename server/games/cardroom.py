"""ACE Hangout's Card Room (hangout/rooms/cardroom.js): which game each felt table is playing.

One room, "hangout-cards", made the first time anyone walks into the Card Room (like the Town of ACE Square's room).
It doesn't run any cards itself: each table plays an ordinary Ace Poker Night or Canasta room (server/games/poker.py,
canasta.py) that the first person to sit down creates, so the poker and canasta pages, Discord and the 3D table all
play the same game. This room only remembers, per table,

  tables[t]   {n, game, room, by, byId, at}: the game room table t is playing (None: an empty table)

Everyone in the Card Room joins every table's room as a watcher (server.py "join" with watch: true) unless they already
have a seat there, so the whole room can see every table. Sitting in a chair = taking a seat in that game.
"""
import re
import time

CARDS = "hangout-cards"
ROOM_CODE = re.compile(r"^[A-Za-z0-9_:.-]{4,80}$")
TABLES = {"p1": "poker", "p2": "poker", "c1": "canasta", "c2": "canasta"}


class CardRoom:
    id = "cardroom"
    name = "Card Room"

    def new_state(self, options=None, old=None):
        return {"tables": {t: None for t in TABLES}, "games": 0}

    def restore(self, code):
        """The Card Room's room comes into being the first time anyone walks in (and after a restart)."""
        return self.new_state() if code == CARDS else None

    def default_seat(self, room):
        return {"role": None, "team": None}

    def _log(self, s, text, kind=""):            # server.py's make_leader logs through this; nothing to log here
        pass

    def _can_change(self, room, pid, table):
        """Whoever opened the table can swap its game. So can anyone once they've left the Card Room."""
        if not table or table["byId"] == pid:
            return True
        opener = room.players.get(table["byId"])
        return not opener or not opener.get("sids")

    def handle(self, room, pid, action, data):
        s = room.state
        me = room.players[pid]
        t = str(data.get("t", ""))
        if t not in TABLES:
            return "There's no table like that."
        table = s["tables"].get(t)
        if action == "table":                    # someone's browser made a poker/canasta room: this table plays it
            code = str(data.get("room", ""))
            if not ROOM_CODE.match(code):
                return "That game can't be played on this table."
            if table and not data.get("over") and not self._can_change(room, pid, table):
                return f"{table['by']} already opened this table. Sit down to join their game."
            s["games"] += 1
            s["tables"][t] = {"n": s["games"], "game": TABLES[t], "room": code, "by": me["name"], "byId": pid,
                              "at": time.time()}
            return None
        if action == "gone":                     # the game's room closed (everyone left it, or the server restarted)
            if table and table["room"] == str(data.get("room", "")):
                s["tables"][t] = None
            return None
        if action == "end":
            if not table:
                return None
            if not self._can_change(room, pid, table) and not data.get("over"):
                return f"Only {table['by']} can clear this table while they're here."
            s["tables"][t] = None
            return None
        return "Unknown action."

    def view(self, room, pid):
        s = room.state
        tables = {}
        for t, table in s["tables"].items():
            if table:
                table = dict(table)
                table["ago"] = round(time.time() - table.pop("at"), 1)
            tables[t] = table
        return {"tables": tables, "kinds": TABLES,
                "people": {q: p["name"] for q, p in room.players.items() if p.get("sids")}}
