"""ACE Hangout's Game Show Studio (hangout/rooms/studio.js): which show is on in the studio, and who stands where.

One room, "hangout-studio", made the first time anyone walks into the studio (like the Hangout's own room).
It doesn't run a show itself: the show is an ordinary room of one of the Game shows shelf games (Big Board, ACE
Summit, Spin & Solve, Long Shot, Spotlight, Hunted, Clan Trivia, ACE Punchline), which the host's browser creates. This room only remembers:

  show    {game, room, title, by, byId, at}: the show on stage now (None: the studio is free)
  spots   {player id: podium number}: who asked for which podium, so their name lights up there
  cue     {n, name, by}: the last sound someone played from the sound desk (everyone hears it, the crowd reacts)
  house   "up" / "show" / "down": the house lights, set from the sound desk

The Hall of Fame cabinet asks for every show's records with the "hall" action (an answer, not a state change).

Everyone in the studio also joins the show's room as a watcher (server.py "join" with watch: true), so the studio's
screens can draw the show, and stepping up to a podium takes a seat in it.
"""
import re
import time

from . import showbook

STUDIO = "hangout-studio"
SHOWS = {"bigboard", "summit", "spin", "longshot", "spotlight", "hunted", "trivia", "punchline"}
ROOM_CODE = re.compile(r"^[A-Za-z0-9_:.-]{4,80}$")
PODIUMS = 6
CUES = {"applause", "fanfare", "drumroll", "rimshot", "correct", "wrong", "suspense", "reveal"}
HOUSE = {"up", "show", "down"}
CUE_GAP = 1.2                                # seconds between sound desk cues, so nobody can spam the room


class Studio:
    id = "studio"
    name = "Game Show Studio"

    def new_state(self, options=None, old=None):
        return {"show": None, "spots": {}, "shows": 0, "cue": None, "cues": 0, "cue_at": 0, "house": "show"}

    def restore(self, code):
        """The studio's room comes into being the first time anyone walks in (and after a restart)."""
        return self.new_state() if code == STUDIO else None

    def default_seat(self, room):
        return {"role": None, "team": None}

    def _log(self, s, text, kind=""):            # server.py's make_leader logs through this; nothing to log here
        pass

    def _can_change(self, room, pid):
        """The person who started the show can switch or end it. So can anyone once they've left the studio."""
        show = room.state["show"]
        if not show or show["byId"] == pid:
            return True
        starter = room.players.get(show["byId"])
        return not starter or not starter.get("sids")

    def handle(self, room, pid, action, data):
        s = room.state
        me = room.players[pid]
        if action == "show":                     # the host's browser made a show room: put it on stage
            game, code = str(data.get("game", "")), str(data.get("room", ""))
            if game not in SHOWS or not ROOM_CODE.match(code):
                return "That show can't go on in the studio."
            if not self._can_change(room, pid):
                return f"{s['show']['by']} is running {s['show']['title']}. They can switch shows from the host desk."
            s["shows"] += 1
            s["show"] = {"n": s["shows"], "game": game, "room": code, "title": str(data.get("title", ""))[:40] or game,
                         "by": me["name"], "byId": pid, "at": time.time()}
            s["spots"] = {q: i for q, i in s["spots"].items() if q in room.players and room.players[q].get("sids")}
            return None
        if action == "end":
            if not s["show"]:
                return None
            if not self._can_change(room, pid):
                return f"Only {s['show']['by']} can end the show while they're here."
            s["show"] = None
            return None
        if action == "gone":                     # the show's room closed (everyone left it, or the server restarted)
            if s["show"] and s["show"]["room"] == str(data.get("room", "")):
                s["show"] = None
            return None
        if action == "sfx":                      # the sound desk: everyone in the studio hears it
            name = str(data.get("name", ""))
            if name not in CUES:
                return "That sound isn't on the desk."
            now = time.time()
            if now - s.get("cue_at", 0) < CUE_GAP:
                return "One sound at a time."
            s["cue_at"] = now
            s["cues"] = s.get("cues", 0) + 1
            s["cue"] = {"n": s["cues"], "name": name, "by": me["name"]}
            return None
        if action == "house":                    # the house lights
            mode = str(data.get("mode", ""))
            if mode not in HOUSE:
                return "The house lights go up, down or to show."
            s["house"] = mode
            return None
        if action == "hall":                     # the Hall of Fame cabinet: every show's records (changes nothing)
            hall = {}
            for g in sorted(SHOWS):
                try:
                    hall[g] = showbook.records_view(g)
                except Exception:
                    hall[g] = None
            return {"hall": hall}
        if action == "podium":
            i = data.get("i")
            if i is None:
                s["spots"].pop(pid, None)
                return None
            if not isinstance(i, int) or not 0 <= i < PODIUMS:
                return "There's no podium there."
            for q, j in list(s["spots"].items()):
                if j == i and q != pid:
                    other = room.players.get(q)
                    if other and other.get("sids"):
                        return f"{other['name']} is standing at that podium."
                    del s["spots"][q]
            s["spots"][pid] = i
            return None
        return "Unknown action."

    def view(self, room, pid):
        s = room.state
        show = dict(s["show"]) if s["show"] else None
        if show:
            show["ago"] = round(time.time() - show.pop("at"), 1)
        return {"show": show, "spots": s["spots"], "cue": s.get("cue"), "house": s.get("house", "show"),
                "people": {q: p["name"] for q, p in room.players.items() if p.get("sids")}}
