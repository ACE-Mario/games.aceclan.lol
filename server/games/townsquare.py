"""ACE Hangout's Town of ACE Square (hangout/rooms/townsquare.js): which Town of ACE game the village is playing.

One room, "hangout-town", made the first time anyone walks into the square (like the Game Show Studio's room). It
doesn't run the game itself: the game is an ordinary Town of ACE room (server/games/town.py) that the first person to
ring the town bell creates, so the town page, Discord and the square all play the same game. This room only remembers

  game    {n, room, by, byId, at}: the Town of ACE room the village is playing (None: no game yet)

Everyone in the square joins that room too, as a watcher (server.py "join" with watch: true) unless they already
have a seat in it, so the village can show houses, votes, the trial and day and night. Taking a house = taking a seat.
"""
import re
import time

SQUARE = "hangout-town"
ROOM_CODE = re.compile(r"^[A-Za-z0-9_:.-]{4,80}$")


class TownSquare:
    id = "townsquare"
    name = "Town of ACE Square"

    def new_state(self, options=None, old=None):
        return {"game": None, "games": 0}

    def restore(self, code):
        """The square's room comes into being the first time anyone walks in (and after a restart)."""
        return self.new_state() if code == SQUARE else None

    def default_seat(self, room):
        return {"role": None, "team": None}

    def _log(self, s, text, kind=""):            # server.py's make_leader logs through this; nothing to log here
        pass

    def _can_change(self, room, pid):
        """Whoever rang the bell can swap the game. So can anyone once they've left the square."""
        game = room.state["game"]
        if not game or game["byId"] == pid:
            return True
        starter = room.players.get(game["byId"])
        return not starter or not starter.get("sids")

    def handle(self, room, pid, action, data):
        s = room.state
        me = room.players[pid]
        if action == "game":                     # someone's browser made a Town of ACE room: the village plays it
            code = str(data.get("room", ""))
            if not ROOM_CODE.match(code):
                return "That game can't be played in the square."
            if s["game"] and not self._can_change(room, pid) and not data.get("over"):
                return f"{s['game']['by']} already rang the bell for a game. Join that one at the town hall."
            s["games"] += 1
            s["game"] = {"n": s["games"], "room": code, "by": me["name"], "byId": pid, "at": time.time()}
            return None
        if action == "gone":                     # the game's room closed (everyone left it, or the server restarted)
            if s["game"] and s["game"]["room"] == str(data.get("room", "")):
                s["game"] = None
            return None
        if action == "end":
            if not s["game"]:
                return None
            if not self._can_change(room, pid):
                return f"Only {s['game']['by']} can close the game while they're here."
            s["game"] = None
            return None
        return "Unknown action."

    def view(self, room, pid):
        s = room.state
        game = dict(s["game"]) if s["game"] else None
        if game:
            game["ago"] = round(time.time() - game.pop("at"), 1)
        return {"game": game, "people": {q: p["name"] for q, p in room.players.items() if p.get("sids")}}
