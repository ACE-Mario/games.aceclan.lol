"""ACE Hangout: the shared 3D lobby (hangout/ on the site).

Everyone is in one room, "hangout": the website and every Discord call share the same world.

The 3D world is drawn on each player's own screen. This room only keeps and passes on:
  - who is here, their avatar look, which area (lounge, arcade, a plug-in room ...) they're in and where;
  - movement, emotes and room-module messages, as quick "live" messages (relay below);
  - WebRTC voice signalling, passed to one player only (the "_to" field, see server.py on_live);
  - chat lines, and the arcade "launch": someone started a game at a cabinet, so the others can follow;
  - shared screens (the cinema): what's on, the queue, playing or paused and where, so everyone in a room watches the
    same moment. A screen keeps the position it was at and the server time it was there ("at"); players work out
    where it is now from the server clock ("now" in every update). "ytpc" videos (YouTube played by the clan PC's
    own Chrome, server/cinema_chrome.py) are driven from tick(): the PC's player follows the screen, and the screen
    follows the PC's player back (its real position, the title and length, the end).
"""
import json
import os
import re
import threading
import time
import urllib.request

from .util import num as _num     # a number from the page, clamped (default if not finite)

try:
    from history_hall import HistoryHall           # server/history_hall.py: the History Hall's month-by-month data
except ImportError:                               # pragma: no cover
    HistoryHall = None
try:
    import cinema as cinema_lib                   # server/cinema.py: the cinema's video folder (absent in some tests)
except ImportError:                               # pragma: no cover
    cinema_lib = None
try:
    from cinema_chrome import player as pc_player  # server/cinema_chrome.py: YouTube played by this PC's own Chrome
except ImportError:                               # pragma: no cover
    pc_player = None

try:
    from worlds import outside_people as worlds_people   # server/worlds.py: Minecraft / Roblox people in the Hangout
except ImportError:                               # pragma: no cover
    def worlds_people(room):
        return []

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
YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
FILE_ID = re.compile(r"^[A-Za-z0-9_-]{1,120}$")
LIVE_SRC = re.compile(r"^live(-\d{5,25})?$")
MAX_QUEUE = 40
CHAT_BURST = 5          # chat lines one person may send ...
CHAT_WINDOW = 6.0       # ... in this many seconds
MAX_SCREENS = 12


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
        self._history = HistoryHall(self._get) if HistoryHall else None
        self._chat_times = {}                     # player id -> times of their last few chat lines (flood check)

    def new_state(self, options=None, old=None):
        return {"launch": None, "launches": 0, "chat": [], "chats": 0, "created": int(time.time()), "screens": {}}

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
            look = data.get("look")
            look = look if isinstance(look, dict) else {}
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
            # Flood check: at most CHAT_BURST lines in CHAT_WINDOW seconds per person (a held Enter key, a spam script).
            now = time.time()
            times = [t for t in self._chat_times.get(pid, []) if now - t < CHAT_WINDOW]
            if len(times) >= CHAT_BURST:
                return "Slow down a little: wait a moment before the next message."
            times.append(now)
            self._chat_times[pid] = times
            if len(self._chat_times) > 500:                # forget people who haven't typed in a while
                self._chat_times = {k: v for k, v in self._chat_times.items() if v and now - v[-1] < CHAT_WINDOW}
            # "/me waves" is an action line: shown as "* Name waves" without the command.
            line = {"n": s["chats"] + 1, "id": pid, "by": me["name"], "text": text, "area": me.get("area"), "src": "web", "at": now}
            if text.lower().startswith("/me "):
                line["text"], line["me"] = text[4:].strip()[:140] or "…", True
            s["chats"] += 1
            s["chat"].append(line)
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
        if action == "screen":
            return self._screen(s, pid, me, data)
        return "Unknown action."

    # ---- Shared screens (the cinema) ---------------------------------------------------------------------
    @staticmethod
    def _where(sc, now):
        """Where the screen's video is now, in seconds."""
        if sc["playing"] and sc["queue"]:
            return max(0.0, sc["pos"] + (now - sc["at"]))
        return sc["pos"]

    def _screen(self, s, pid, me, data):
        area = str(data.get("area", ""))
        if not AREA.match(area) or me.get("area") != area:
            return "Walk into that room first."
        screens = s.setdefault("screens", {})
        if area not in screens:
            if len(screens) >= MAX_SCREENS:
                return "Too many screens."
            screens[area] = {"queue": [], "playing": False, "pos": 0.0, "at": time.time(), "n": 0, "v": 0, "last": ""}
        sc = screens[area]
        now = time.time()
        op = str(data.get("op", ""))
        who = me["name"]
        cur = sc["queue"][0] if sc["queue"] else None

        def start(pos=0.0, playing=True):
            sc["pos"], sc["at"], sc["playing"] = float(pos), now, playing
            sc["cmd"] = sc.get("cmd", 0) + 1     # someone moved it: the PC's YouTube player goes there too

        def front(playing=True):
            """A new video is at the front of the queue: start it where it was left (a film that "Play now" pushed
            back, or one picked with Resume), or from the top."""
            start(sc["queue"][0].pop("from", 0.0) if sc["queue"] else 0.0, playing)

        def bump(item):
            """The video on now is being pushed back down the queue: it picks up from here when it comes round again."""
            if item and item["kind"] != "live":
                where = self._where(sc, now)
                if where > 5 and not (item["dur"] and where > item["dur"] - 5):
                    item["from"] = round(where, 2)

        if op == "add":
            if len(sc["queue"]) >= MAX_QUEUE:
                return f"The queue is full ({MAX_QUEUE})."
            kind, src = str(data.get("kind", "")), str(data.get("src", ""))
            subs = False
            title = re.sub(r"\s+", " ", str(data.get("title", ""))).strip()[:90]
            dur = _num(data.get("dur"), 0, 24 * 3600)
            if kind in ("yt", "ytpc"):
                if not YOUTUBE_ID.match(src):
                    return "That doesn't look like a YouTube link."
            elif kind == "file":
                info = cinema_lib.find(src) if cinema_lib and FILE_ID.match(src) else None
                if not info:
                    return "That video isn't in the cinema folder any more."
                title, dur = title or info["title"], dur or info.get("dur", 0)
                subs = bool(info.get("subs"))
            elif kind == "live":                 # "live" = the host's OBS, "live-<Discord id>" = a friend's OBS
                src = src if LIVE_SRC.match(src) else "live"
                if src != "live" and cinema_lib:
                    title = f"{cinema_lib.friend_name(src)}'s stream"
                title = title or "Live stream"
            else:
                return "Unknown video."
            sc["n"] += 1
            item = {"n": sc["n"], "kind": kind, "src": src, "title": title or ("YouTube video" if kind in ("yt", "ytpc") else src),
                    "dur": round(dur, 2), "by": who}
            if subs:
                item["subs"] = True              # a subtitle file sits next to it (browsers fetch /api/cinema/subs/<src>)
            resume = _num(data.get("pos"), 0, 24 * 3600) if kind == "file" and data.get("pos") is not None else 0
            if resume and not (item["dur"] and resume > item["dur"] - 5):
                item["from"] = round(resume, 2)  # "Resume" in the picker: start where it was left last time
            if data.get("now") and cur:          # play it now: the one that was on goes after it (and carries on from
                bump(cur)                        # where it was when it comes back round)
                self._keep_spot(sc, now)
                sc["queue"].insert(0, item)
                front()
            else:
                sc["queue"].append(item)
                if len(sc["queue"]) == 1:
                    front()
            sc["last"] = f"{who} {'put on' if sc['queue'][0] is item else 'queued'} {item['title']}"
        elif op in ("play", "pause"):
            if not cur:
                return "Nothing's on. Add a video first."
            pos = _num(data.get("pos"), 0, 24 * 3600, self._where(sc, now)) if data.get("pos") is not None else self._where(sc, now)
            start(pos, op == "play")
            if op == "pause":
                self._keep_spot(sc, now)         # paused for the night: the picker offers Resume even after a restart
            sc["last"] = f"{who} {'pressed play' if op == 'play' else 'paused'}"
        elif op == "seek":
            if not cur or cur["kind"] == "live":
                return "You can't skip around in this one."
            pos = _num(data.get("pos"), 0, 24 * 3600)
            if cur["dur"]:
                pos = min(pos, max(0.0, cur["dur"] - 0.5))
            start(pos, sc["playing"])
            sc["last"] = f"{who} skipped to {int(pos // 60)}:{int(pos % 60):02d}"
        elif op in ("next", "ended"):
            n = data.get("n")
            if not cur or (n is not None and n != cur["n"]):
                return None                      # someone else already moved it on
            if op == "ended" and cur["dur"] and self._where(sc, now) < cur["dur"] - 8:
                return None                      # one browser finished early (a stall): the rest are still watching
            if op == "ended" and cur["kind"] == "ytpc":
                return None                      # the PC's player says when it's over (tick)
            self._keep_spot(sc, now, done=op == "ended")
            sc["queue"].pop(0)
            front(bool(sc["queue"]))
            sc["last"] = (f"{who} skipped {cur['title']}" if op == "next" else f"{cur['title']} finished")
        elif op == "remove":
            n = data.get("n")
            idx = next((i for i, q in enumerate(sc["queue"]) if q["n"] == n), -1)
            if idx < 0:
                return None
            if idx == 0:
                self._keep_spot(sc, now)
            gone = sc["queue"].pop(idx)
            if idx == 0:
                front(bool(sc["queue"]) and sc["playing"])
            sc["last"] = f"{who} took {gone['title']} off"
        elif op == "move":                       # play this one next (or now: to the front)
            n = data.get("n")
            idx = next((i for i, q in enumerate(sc["queue"]) if q["n"] == n), -1)
            if idx <= 0:
                return None
            item = sc["queue"].pop(idx)
            if data.get("now"):
                bump(cur)
                self._keep_spot(sc, now)
                sc["queue"].insert(0, item)
                front()
                sc["last"] = f"{who} put on {item['title']}"
            else:
                sc["queue"].insert(1, item)
                sc["last"] = f"{who} moved {item['title']} up next"
        elif op == "meta":                       # a browser found out the title or length (YouTube, a file without one)
            n = data.get("n")
            item = next((q for q in sc["queue"] if q["n"] == n), None)
            if not item:
                return None
            if data.get("title") and item["kind"] in ("yt", "ytpc") and item["title"] in ("", "YouTube video"):
                item["title"] = re.sub(r"\s+", " ", str(data["title"])).strip()[:90]
            dur = round(_num(data.get("dur"), 0, 24 * 3600), 2)
            # A file's real length (from the browser) also corrects a stale one: a different video saved under the same
            # name kept the old length, so "ended" was refused and the screen sat on the last frame for good.
            if dur and (not item["dur"] or (item["kind"] == "file" and abs(dur - item["dur"]) > 2)):
                item["dur"] = dur
                if item["kind"] == "file" and cinema_lib:
                    cinema_lib.learn(item["src"], dur)
        elif op == "clear":
            self._keep_spot(sc, now)
            sc["queue"] = []
            start(0, False)
            sc["last"] = f"{who} cleared the queue"
        else:
            return "Unknown screen action."
        sc["v"] += 1
        return None

    def _keep_spot(self, sc, now, done=False):
        """Remember where the cinema-folder video at the front of the queue got to (cinema.json), so the picker can
        offer "Resume" later. done: it played to the end, so there's nothing to resume."""
        cur = sc["queue"][0] if sc["queue"] else None
        if not cur or cur["kind"] != "file" or not cinema_lib or not hasattr(cinema_lib, "remember"):
            return
        try:
            cinema_lib.remember(cur["src"], 0 if done else self._where(sc, now), cur["dur"])
        except Exception:                         # a full disk or a locked file must never break the cinema
            pass

    # ---- YouTube through the clan PC (server/cinema_chrome.py) ---------------------------------------------
    def tick(self, room, now):
        """Point the PC's YouTube player at what's on, and follow it back. True when everyone needs an update.
        Also, every 30 s, notes where a playing cinema-folder video is, so a games server restart mid-film
        leaves a Resume spot behind."""
        if now - getattr(self, "_spot_at", 0) > 30:
            self._spot_at = now
            for sc in (room.state.get("screens") or {}).values():
                if sc["playing"]:
                    self._keep_spot(sc, now)
        if not pc_player:
            return False
        s = room.state
        on = next(((a, sc) for a, sc in (s.get("screens") or {}).items()
                   if sc["queue"] and sc["queue"][0]["kind"] == "ytpc"), None)
        if not on:
            pc_player.release(room.code)
            return False
        area, sc = on
        cur = sc["queue"][0]
        sc.setdefault("cmd", 0)
        st = pc_player.status()
        started = st.get("n") == cur["n"] and st.get("st") == 1 and st.get("vid") == cur["src"]
        if started:
            self._pc_started = (room.code, cur["n"])
        elif sc["playing"] and getattr(self, "_pc_started", None) != (room.code, cur["n"]):
            sc["at"] = now                       # the PC's Chrome is still starting it: the clock waits (from the start)
        pc_player.want(room.code, cur["n"], cur["src"], sc["playing"], self._where(sc, now), sc["cmd"])
        if st.get("n") != cur["n"]:
            return False
        changed = False
        if st.get("vid") == cur["src"]:
            title, dur = st.get("title") or "", round(float(st.get("dur") or 0), 2)
            if title and cur["title"] in ("", "YouTube video"):
                cur["title"] = re.sub(r"\s+", " ", title).strip()[:90]
                changed = True
            if dur > 1 and abs(dur - cur["dur"]) > 1:
                cur["dur"] = dur
                changed = True
        if st.get("ended_n") == cur["n"] or st.get("error_n") == cur["n"]:
            sc["queue"].pop(0)
            nxt = sc["queue"][0].pop("from", 0.0) if sc["queue"] else 0.0   # the next one may carry on from a spot
            sc["pos"], sc["at"], sc["playing"] = float(nxt), now, bool(sc["queue"])
            sc["cmd"] += 1
            sc["last"] = (f"{cur['title']} finished" if st.get("ended_n") == cur["n"]
                          else f"The clan PC couldn't play {cur['title']}: {st.get('problem') or 'YouTube said no'}")
            sc["v"] += 1
            return True
        # The PC's player is the clock: after buffering (or a slow start) the screen's time follows it.
        if (sc["playing"] and st.get("st") == 1 and not st.get("ad") and st.get("cmd") == sc["cmd"]
                and now - float(st.get("applied_at") or now) > 3 and st.get("vid") == cur["src"]):
            real = float(st.get("t") or 0) + max(0.0, now - float(st.get("at") or now))
            if abs(real - self._where(sc, now)) > 1.5:
                sc["pos"], sc["at"] = real, now
                changed = True
        if changed:
            sc["v"] += 1
            sc["last"] = ""                      # nothing to announce
        return changed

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
            me["m"] = round(_num(data.get("m"), 0, 2.5), 1) if data.get("m") else 0
            me["y"] = round(_num(data.get("y"), 0, 5), 2)
            # m: 0 still, 1 walking, up to 2.5 running. k: 1 in the air, 2 crouching, 4 going up (for the animations)
            out = {"t": "mv", "id": pid, "p": pos, "a": me["area"], "m": round(_num(data.get("m"), 0, 2.5), 1) if data.get("m") else 0,
                   "k": int(_num(data.get("k"), 0, 7)), "y": round(_num(data.get("y"), 0, 5), 2)}
            # c: the sender's own clock when it sent this (ms, wraps at 10 million). Other pages use it to space the
            # replayed movement exactly as it was sent, whatever the network did to the gaps (hangout/main.js addSnap).
            if data.get("c") is not None:
                out["c"] = int(_num(data.get("c"), 0, 9999999))
            return out
        if t == "emo":
            e = str(data.get("e", ""))
            if e not in EMOTES:
                return None
            me["emo"] = [e, (me.get("emo") or [None, 0])[1] + 1]      # for Minecraft / Roblox (server/worlds.py)
            return {"t": "emo", "id": pid, "e": e}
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
                       for q, p in room.players.items() if not p.get("bot")] + worlds_people(room),
            "launch": launch,
            "chat": [{k: v for k, v in c.items() if k != "at"} | {"ago": round(now - c["at"], 1)} for c in s["chat"][-30:]],   # all kept lines: the chat history panel shows them
            "screens": {a: {"queue": sc["queue"], "playing": sc["playing"], "pos": round(sc["pos"], 3), "at": sc["at"],
                            "v": sc["v"], "last": sc["last"]} for a, sc in s.get("screens", {}).items()},
            "now": now,
        }

    # ---- The trophy room's data: /api/hangout/lookup/clan --------------------------------------------------
    def lookup(self, kind, args):
        """Clan records, leaderboard and members from the clan stats API (/v1 on the RIOT API), trimmed to what
        the trophy room shows. Asked for on this PC, so it works inside Discord too (no extra URL mapping)."""
        if kind == "history":                        # the History Hall (hangout/rooms/history.js)
            return self._history.lookup() if self._history else {"error": "The History Hall isn't installed."}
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
                # "match" lets a plaque link straight to that game on aceclan.lol/stats
                "records": [{k: r.get(k) for k in ("key", "label", "value", "member", "riotId", "line", "queue", "win", "at", "match")}
                            | {"champ": (r.get("champ") or {}).get("name", "")} for r in stats.get("records", [])],
                "leaderboard": [{"key": b.get("key"), "label": b.get("label"), "high": b.get("higherIsBetter", True),
                                 "rows": [{"member": r.get("member"), "riotId": r.get("riotId"), "value": r.get("value"),
                                           "games": r.get("games")} for r in b.get("rows", [])]}
                                for b in stats.get("leaderboard", [])],
                "multikills": stats.get("multikills") or {},
                # clan totals and the next round number for each (the milestones board over the leaderboards)
                "milestones": ((stats.get("more") or {}).get("milestones") or {}) if isinstance(stats.get("more"), dict) else {},
                "members": [{"id": m.get("id"), "name": m.get("name"), "riotId": m.get("riotId"),
                             "rank": ((m.get("league") or {}).get("solo") or {}).get("rank") if isinstance(m.get("league"), dict) else None,
                             "tier": ((m.get("league") or {}).get("solo") or {}).get("tier") if isinstance(m.get("league"), dict) else None,
                             "level": (m.get("league") or {}).get("level") if isinstance(m.get("league"), dict) else None,
                             "main": (((m.get("league") or {}).get("topChamps") or [{}])[0] or {}).get("name") if isinstance(m.get("league"), dict) else None,
                             "valorant": (m.get("valorant") or {}).get("rank") if isinstance(m.get("valorant"), dict) else None}
                            for m in roster],
                # games and win rate per member from the stats answer (their banner and their trophy card)
                "played": {r.get("member"): {"games": r.get("games"), "winRate": r.get("winRate")}
                           for r in stats.get("members") or [] if isinstance(r, dict) and r.get("member")},
                "updated": int(time.time()),
            }
            self._clan = (time.time(), data)
            return data

    @staticmethod
    def _get(path):
        req = urllib.request.Request(CLAN_API + path, headers={"User-Agent": "ACE-Hangout"})
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode("utf-8"))
