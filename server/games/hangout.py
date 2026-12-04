"""ACE Hangout: the shared 3D lobby (hangout/ on the site).

Everyone is in one room, "hangout": the website and every Discord call share the same world.

The 3D world is drawn on each player's own screen. This room only keeps and passes on:
  - who is here, their avatar look, which area (lounge, arcade, a plug-in room ...) they're in and where;
  - movement, emotes and room-module messages, as quick "live" messages (relay below);
  - WebRTC voice signalling, passed to one player only (the "_to" field, see server.py on_live);
  - chat lines, and the arcade "launch": someone started a game at a cabinet, so the others can follow.
"""
import json
import math
import os
import re
import threading
import time
import urllib.request

AREA = re.compile(r"^[a-z0-9-]{1,24}$")
GAME = re.compile(r"^[a-z]{2,16}$")
ROOM_CODE = re.compile(r"^[A-Za-z0-9_:.-]{4,80}$")
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
HATS = {"none", "cap", "crown", "beanie", "horns", "halo", "tophat", "headset", "party"}
FACES = {"natural", "smile", "grin", "cool", "wink", "sleepy", "angry"}
STYLES = {"curly", "beard", "spiky", "specs", "buzz", "buns", "beanie", "bob", "tied", "bunches"}   # hangout/avatar.js STYLES
EMOTES = {"wave", "dance", "cheer", "laugh", "gg", "sit", "jump", "point"}
SITE_WORLD = "hangout"              # the website's one room
MAX_SIGNAL = 12000                  # bytes: an SDP offer with its candidates fits easily
MAX_CUSTOM = 2000                   # bytes: a room module's own message (kit.net.send)
CLAN_API = os.environ.get("ACE_CLAN_API", "http://127.0.0.1:5080")   # the RIOT API on this PC (riot.aceclan.lol)
CLAN_SECONDS = 10 * 60              # the trophy room's records are asked for at most every 10 minutes


def _num(v, lo, hi, default=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return max(lo, min(hi, f))


def _size(obj):
    try:
        return len(json.dumps(obj, separators=(",", ":")))
    except (TypeError, ValueError):
        return 10 ** 9


class Hangout:
    id = "hangout"
    name = "ACE Hangout"

    def __init__(self):
        self._clan = (0, None)
        self._clan_lock = threading.Lock()

    def new_state(self, options=None, old=None):
        return {"launch": None, "launches": 0, "chat": [], "chats": 0, "created": int(time.time())}

    def restore(self, code):
        """The website's room comes into being the first time anyone joins it (and after a restart)."""
        return self.new_state() if code == SITE_WORLD else None

    def default_seat(self, room):
        return {"look": {}, "area": "lounge", "pos": None, "voice": False}

    def _log(self, s, text, kind=""):            # server.py's make_leader logs through this; nothing to log here
        pass

    # ---- Actions (change the room for everyone) ---------------------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        me = room.players[pid]
        if action == "look":
            look = data.get("look") or {}
            me["look"] = {
                "body": look.get("body") if COLOR.match(str(look.get("body", ""))) else "#7c3aed",
                "accent": look.get("accent") if COLOR.match(str(look.get("accent", ""))) else "#f4f1ea",
                "skin": look.get("skin") if COLOR.match(str(look.get("skin", ""))) else "#f1c27d",
                "hat": look.get("hat") if look.get("hat") in HATS else "none",
                "face": look.get("face") if look.get("face") in FACES else "smile",
                **({"style": look.get("style")} if look.get("style") in STYLES else {}),
            }
            return None
        if action == "area":
            area = str(data.get("area", ""))
            if not AREA.match(area):
                return "That room doesn't exist."
            me["area"] = area
            me["pos"] = self._pos(data.get("p"))
            return None
        if action == "voice":
            me["voice"] = bool(data.get("on"))
            return None
        if action == "chat":
            text = re.sub(r"\s+", " ", str(data.get("text", ""))).strip()[:140]
            if not text:
                return "Type something first."
            s["chats"] += 1
            s["chat"].append({"n": s["chats"], "id": pid, "by": me["name"], "text": text, "area": me.get("area"), "at": time.time()})
            del s["chat"][:-30]
            return None
        if action == "launch":
            game, code = str(data.get("game", "")), str(data.get("room", ""))
            if not GAME.match(game) or not ROOM_CODE.match(code):
                return "That game can't be started from here."
            s["launches"] += 1
            s["launch"] = {"n": s["launches"], "game": game, "room": code, "by": me["name"], "byId": pid,
                           "title": str(data.get("title", ""))[:40] or game, "area": me.get("area"), "at": time.time()}
            return None
        return "Unknown action."

    @staticmethod
    def _pos(p):
        if not isinstance(p, (list, tuple)) or len(p) < 3:
            return None
        return [round(_num(p[0], -500, 500), 2), round(_num(p[1], -500, 500), 2), round(_num(p[2], -10, 10), 3)]

    # ---- Live messages (passed on without a full update) ------------------------------------------------
    def relay(self, room, pid, data):
        me = room.players.get(pid)
        if not me:
            return None
        t = data.get("t")
        if t == "mv":                                     # where I am: [x, z, facing], and what I'm doing
            pos = self._pos(data.get("p"))
            if not pos:
                return None
            area = str(data.get("a", me.get("area") or ""))
            if AREA.match(area):
                me["area"] = area
            me["pos"] = pos
            # m: 0 still, 1 walking, up to 2.5 running. k: 1 in the air, 2 crouching, 4 going up (for the animations)
            return {"t": "mv", "id": pid, "p": pos, "a": me["area"], "m": round(_num(data.get("m"), 0, 2.5), 1) if data.get("m") else 0,
                    "k": int(_num(data.get("k"), 0, 7)), "y": round(_num(data.get("y"), 0, 5), 2)}
        if t == "emo":
            e = str(data.get("e", ""))
            return {"t": "emo", "id": pid, "e": e} if e in EMOTES else None
        if t == "sig":                                    # WebRTC offer/answer/candidate for one other player
            to = str(data.get("to", ""))
            if to == pid or to not in room.players or _size(data.get("d")) > MAX_SIGNAL:
                return None
            return {"t": "sig", "from": pid, "d": data.get("d"), "_to": to}
        if t == "x":                                      # a room module's own message, for people in that room
            k = str(data.get("k", ""))[:32]
            if not k or _size(data.get("d")) > MAX_CUSTOM:
                return None
            return {"t": "x", "id": pid, "a": me.get("area"), "k": k, "d": data.get("d")}
        return None

    # ---- What each player sees ----------------------------------------------------------------------------
    def view(self, room, pid):
        s = room.state
        now = time.time()
        launch = dict(s["launch"]) if s["launch"] else None
        if launch:
            launch["ago"] = round(now - launch.pop("at"), 1)
        return {
            "people": [{"id": q, "name": p["name"], "online": bool(p["sids"]), "look": p.get("look") or {},
                        "area": p.get("area") or "lounge", "pos": p.get("pos"), "voice": bool(p.get("voice"))}
                       for q, p in room.players.items() if not p.get("bot")],
            "launch": launch,
            "chat": [{k: v for k, v in c.items() if k != "at"} | {"ago": round(now - c["at"], 1)} for c in s["chat"][-20:]],
        }

    # ---- The trophy room's data: /api/hangout/lookup/clan --------------------------------------------------
    def lookup(self, kind, args):
        """Clan records, leaderboard and members from the clan stats API (/v1 on the RIOT API), trimmed to what
        the trophy room shows. Asked for on this PC, so it works inside Discord too (no extra URL mapping)."""
        if kind != "clan":
            return {"error": "Unknown lookup."}
        with self._clan_lock:
            at, data = self._clan
            if data and time.time() - at < CLAN_SECONDS:
                return data
            try:
                stats = self._get("/v1/stats")
                members = self._get("/v1/members")
            except Exception as e:                       # the RIOT API is off: keep the last answer if there is one
                return data or {"error": f"The clan stats API isn't answering ({type(e).__name__})."}
            roster = members if isinstance(members, list) else members.get("members", [])
            data = {
                "records": [{k: r.get(k) for k in ("key", "label", "value", "member", "riotId", "line", "queue", "win", "at")}
                            | {"champ": (r.get("champ") or {}).get("name", "")} for r in stats.get("records", [])],
                "leaderboard": [{"key": b.get("key"), "label": b.get("label"), "high": b.get("higherIsBetter", True),
                                 "rows": [{"member": r.get("member"), "riotId": r.get("riotId"), "value": r.get("value"),
                                           "games": r.get("games")} for r in b.get("rows", [])]}
                                for b in stats.get("leaderboard", [])],
                "multikills": stats.get("multikills") or {},
                "members": [{"id": m.get("id"), "name": m.get("name"), "riotId": m.get("riotId"),
                             "rank": ((m.get("league") or {}).get("solo") or {}).get("rank") if isinstance(m.get("league"), dict) else None,
                             "tier": ((m.get("league") or {}).get("solo") or {}).get("tier") if isinstance(m.get("league"), dict) else None,
                             "level": (m.get("league") or {}).get("level") if isinstance(m.get("league"), dict) else None,
                             "main": (((m.get("league") or {}).get("topChamps") or [{}])[0] or {}).get("name") if isinstance(m.get("league"), dict) else None,
                             "valorant": (m.get("valorant") or {}).get("rank") if isinstance(m.get("valorant"), dict) else None}
                            for m in roster],
                "updated": int(time.time()),
            }
            self._clan = (time.time(), data)
            return data

    @staticmethod
    def _get(path):
        req = urllib.request.Request(CLAN_API + path, headers={"User-Agent": "ACE-Hangout"})
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))
