"""ACE Dub Off rules for live rooms.

Everyone dubs the same scene, then the room watches every version and votes for the best.

A round: the scene card (intro), then everyone records their own dub of it at the same time (record): every line,
every character, in their own browser, with as many retakes as the clock allows. Each take is scored in the
player's browser for sync (talking when the line is on, quiet when it isn't) and tone (pitch and loudness that fit
how the line should be said, or that match the original voice on a clip). Then the premiere (show): every dub plays
on everyone's screen at the same time, anonymous, one after another. Then everyone votes for their favourite (not
their own), and the results show who made which. Points: the auto score (up to 1000) plus 400 a vote, plus 200 for
the crowd favourite.

Gag dub (the "Script" option): before recording, everyone gets a writing phase to put their own words on every
line (same timing, same characters). Each dub then plays with its own subtitles, so the room votes on the jokes as
much as the voices. Lines left blank keep the original words.

Scenes: ACE originals (dub/scenes.json, drawn live by dub/engine.js; written for ACE, no film or TV clips) and
clan clips: short videos people in the room upload themselves (their own League clips, say), saved on the PC in
server/saved/dub/clips/ (not git). The uploader marks the lines; the original voice on each line is what takes
are scored against.

YouTube clips: a part (up to 60 s) of a YouTube video, saved as just the video id, start and end. Nothing is
downloaded: every browser plays it in YouTube's own embedded player, with the volume turned down on dubbed lines.
Their lines carry a tone (how it's said) instead of a measured original voice.

Recordings (WAV) and clip videos reach the server over HTTP (server.py's /api/dub/upload), not the socket, and are
served back from /api/dub/asset/... . Takes are kept for 6 hours in server/saved/dub/takes/<room>/.

Phases (s["phase"]): per round "intro" -> ["write", gag dub only] -> "record" -> "show" (the premiere) -> "vote"
(skipped with fewer than 2 dubs) -> "results"; after the last round the game ends.

State, besides base.py's (players kept by player id: it's late-join):
    plan        [{"kind": orig|clip, "scene": id, "title", "lines": [line indexes], "from", "to" (seconds)}], a round each
    round       1-based round number now; cast = who dubs this round (seated when it started)
    takes       {pid: {"<line>": {"file", "at", "sync", "tone", "score"}}}: the newest take of each line
    done        pids who pressed Done recording; wrote = pids done writing (gag dub)
    scripts     gag dub: {pid: {"<line>": their words}}
    entries     the premiere's running order (pids with at least one take); show = {"start", "each", "count"}
    votes       {voter pid: pid voted for}; last = this round's results rows; history = every round, for the end
    scores      {pid: points}
    reacts      this round's reactions {"<entry>": {reaction: count}}; react_feed the newest few [{n, k, e}] for the
                floating emoji; given {"pid/entry": count} caps how many one person gives one dub
    stats       {pid: {sync, tone, lines, votes, takes, reacts}} over the whole game; awards = _awards() at the end

Reactions: during the premiere (and re-watching in the vote) anyone can tap an emoji on the dub on screen (react
{entry, e}); they float up on every screen (react_feed) and count towards the end-of-game awards (_awards: Golden
Mic, Lip Sync Legend, Best Delivery, Biggest Laughs, Crowd Pleaser, Perfectionist), worked out from "stats".

Page -> server (socket): script / written / unwritten (gag dub), done / undone (recording), vote ({entry}), react
({entry, e}, watchers too), and in
the lobby clip_get, clip_save, clip_save_yt, clip_delete; handoff / claim carry a seat from Discord to a browser.
Takes and clip videos come over HTTP (upload()). The view keeps the premiere anonymous: entries carry no id or
name until the results.
"""
import json
import os
import random
import re
import shutil
import string
import time

from .base import SeatedGame
from .util import clean, num as _num, write_json
from .paths import game_dir

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCENES_JSON = os.path.join(game_dir("dub"), "scenes.json")
SAVE_DIR = os.environ.get("ACE_DUB_DIR") or os.path.join(SITE, "server", "saved", "dub")
CLIP_DIR = os.path.join(SAVE_DIR, "clips")
TAKE_DIR = os.path.join(SAVE_DIR, "takes")

INTRO_SECONDS = 6
WRITE_PER_LINE = 25                # gag dub writing time: this much a line, between the two limits below
WRITE_MIN, WRITE_MAX = 40, 120
VOTE_SECONDS = 30
RESULTS_SECONDS = 14
SHOW_GAP = 1.6                     # seconds between dubs in the premiere
SHOW_LEAD = 4.0                    # the first dub starts this long after the premiere begins (time to download)
VOTE_POINTS = 400
FAV_POINTS = 200
MAX_TAKE_BYTES = 1_600_000         # a WAV of one line: up to 48 kHz mono 16-bit, 96 KB a second; the longest
                                   # take (a 10 s clip line plus 2.8 s around it) is about 1.25 MB
MAX_CLIP_BYTES = 40_000_000
MAX_CLIP_SECONDS = 60
MAX_CLIPS = 80
MAX_CLIP_LINES = 12
TAKE_KEEP_SECONDS = 6 * 3600
CLIP_EXT = {"mp4": "video/mp4", "webm": "video/webm", "mov": "video/quicktime", "m4v": "video/mp4"}
ID_OK = re.compile(r"^[a-z0-9]{6,16}$")
YT_OK = re.compile(r"^[A-Za-z0-9_-]{11}$")
TONE_OK = re.compile(r"^[a-z]{2,16}$")
LINE_BEFORE, LINE_AFTER = 1.6, 1.2  # quick fire rounds play this much of the scene before / after the line
SYNC_WEIGHT, TONE_WEIGHT = 0.55, 0.45  # a take's score out of 100 (the browser measures sync and tone)
PENDING_KEEP_SECONDS = 3600        # a clip upload whose lines were never saved is deleted after this
TIDY_EVERY = 600                   # seconds between clear-outs of old takes and uploads
HANDOFF_SECONDS = 600              # a Discord -> browser handoff link works this long
REACTIONS = ("laugh", "fire", "clap", "cringe")   # premiere reactions (the page draws them as emoji)
REACT_GAP = 0.3                    # one reaction per person this often, at most
REACT_CAP = 30                     # reactions one person can give one dub in a round
REACT_FEED = 24                    # recent reactions kept for the pages to float over the screen

_scenes = {"mtime": None, "list": []}


def scenes():
    """The ACE original scenes (re-read when the file changes)."""
    try:
        mtime = os.path.getmtime(SCENES_JSON)
        if mtime != _scenes["mtime"]:
            with open(SCENES_JSON, encoding="utf-8") as f:
                _scenes["list"] = [x for x in json.load(f).get("scenes", []) if x.get("id") and x.get("lines")]
            _scenes["mtime"] = mtime
    except (OSError, ValueError) as e:
        print(time.strftime("%H:%M:%S"), f"dub: couldn't read scenes.json ({e!r})", flush=True)
    return _scenes["list"]


def new_id(n=10):
    """A random id of lower-case letters and digits (clips, takes, handoff tokens)."""
    return "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(n))


def num(v, lo, hi, default=0.0):
    """A number from the page, clamped to lo..hi (default if it isn't one). Dub Off has always clamped infinity
    to lo / hi rather than using the default, so it keeps doing that (util.num with inf_ok)."""
    return _num(v, lo, hi, default, inf_ok=True)


# ---- Clan clips (saved on the PC) -------------------------------------------------------------------------------
def _clip_meta_path(cid):
    """Where a clip's meta.json (title, lines, who uploaded it) lives."""
    return os.path.join(CLIP_DIR, cid, "meta.json")


def load_clip(cid):
    """A saved clip's meta.json, or None (bad id, not saved yet, or no lines)."""
    cid = str(cid or "")
    if not ID_OK.match(cid):
        return None
    try:
        with open(_clip_meta_path(cid), encoding="utf-8") as f:
            meta = json.load(f)
        return meta if meta.get("lines") else None
    except (OSError, ValueError):
        return None


def all_clips(include_hidden=True):
    """Every saved clip, newest first. Clips hidden in Jerry's clip library stay on the PC but leave the games."""
    out = []
    try:
        names = os.listdir(CLIP_DIR)
    except OSError:
        return out
    for cid in names:
        meta = load_clip(cid)
        if meta and (include_hidden or not meta.get("hidden")):
            out.append(meta)
    out.sort(key=lambda m: -m.get("added", 0))
    return out


def save_clip_meta(meta):
    """Write a clip's meta.json (via a temp file, so a crash never leaves half a file)."""
    path = _clip_meta_path(meta["id"])
    write_json(path, meta, ensure_ascii=False)


def clean_ref(ref, frames):
    """The original voice on one clip line, measured by the uploader's browser: loudness (0..1) and pitch
    (semitones, or None where nobody's voice is), 50 a second."""
    if not isinstance(ref, dict):
        return None
    env = ref.get("env") if isinstance(ref.get("env"), list) else []
    pitch = ref.get("pitch") if isinstance(ref.get("pitch"), list) else []
    env = [round(num(v, 0, 1), 3) for v in env[:frames]]
    pitch = [None if v is None else round(num(v, -48, 48), 2) for v in pitch[:frames]]
    if len(env) < 5:
        return None
    return {"env": env, "pitch": pitch[:len(env)] + [None] * (len(env) - len(pitch))}


def clean_clip_lines(lines, dur):
    """The lines the uploader marked on a clip: start t and length d in seconds (kept inside the clip), the words,
    and the measured original voice (ref) or, for YouTube clips, a tone. Sorted by start time."""
    out = []
    if not isinstance(lines, list):
        return out
    for ln in lines[:MAX_CLIP_LINES]:
        if not isinstance(ln, dict):
            continue
        t = round(num(ln.get("t"), 0, dur), 2)
        d = round(num(ln.get("d"), 0.4, 10), 2)
        if t + d > dur + 0.05:
            d = round(max(0.4, dur - t), 2)
        ref = clean_ref(ln.get("ref"), int((d + 1.2) * 50) + 10)    # 50 frames a second, the line plus a margin
        row = {"t": t, "d": d, "text": clean(ln.get("text"), 90), "ref": ref}
        tone = str(ln.get("tone") or "")
        if TONE_OK.match(tone):                 # YouTube clips: how the line is said (no original voice to measure)
            row["tone"] = tone
        out.append(row)
    out.sort(key=lambda x: x["t"])
    return out


def library_save(data):
    """Jerry's clip library: rename a clip, hide it from the games, or change its lines. Returns (meta, error)."""
    old = load_clip(data.get("id"))
    if not old:
        return None, "That clip has gone."
    meta = dict(old)
    if "title" in data:
        meta["title"] = clean(data.get("title"), 40) or "Untitled clip"
    if "hidden" in data:
        if data.get("hidden"):
            meta["hidden"] = True
        else:
            meta.pop("hidden", None)
    if "lines" in data:
        lines = clean_clip_lines(data.get("lines"), float(old.get("dur") or MAX_CLIP_SECONDS))
        if not lines:
            return None, "A clip needs at least one line."
        meta["lines"] = lines
    meta["edited"] = time.time()
    save_clip_meta(meta)
    return meta, None


def remove_clip(meta):
    """Delete a loaded clip's folder (meta.json, video, everything) for good."""
    shutil.rmtree(os.path.join(CLIP_DIR, meta["id"]), ignore_errors=True)


def library_delete(cid):
    """Delete a clip and its video for good (Jerry's clip library). Returns an error, or None."""
    meta = load_clip(cid)
    if not meta:
        return "That clip has gone already."
    remove_clip(meta)
    return None


def register_admin(app, log_fn):
    """Jerry's clip library routes (/api/dub/admin/...). Like the casino's admin routes, they only answer programs
    on this PC, never anything through the tunnel. Jerry (bot.py, /dub_clips) calls them and serves the page."""
    from flask import abort, jsonify, request

    import local_only                                   # server/local_only.py: Jerry's routes answer this PC only
    from_this_pc = local_only.from_this_pc

    @app.route("/api/dub/admin/clips")
    def dub_admin_clips():
        if not from_this_pc():
            abort(403)
        return jsonify(ok=True, clips=all_clips(), folder=CLIP_DIR)

    @app.route("/api/dub/admin/save", methods=["POST"])
    def dub_admin_save():
        if not from_this_pc():
            abort(403)
        d = request.get_json(force=True, silent=True) or {}
        try:
            meta, err = library_save(d)
        except OSError as e:
            meta, err = None, f"Couldn't save the clip ({e.strerror or e})."
        if err:
            return jsonify(ok=False, error=err), 400
        log_fn(f"dub: Jerry updated the clip {meta['title']} ({meta['id']}){' (hidden)' if meta.get('hidden') else ''}")
        return jsonify(ok=True, clip=meta)

    @app.route("/api/dub/admin/delete", methods=["POST"])
    def dub_admin_delete():
        if not from_this_pc():
            abort(403)
        d = request.get_json(force=True, silent=True) or {}
        err = library_delete(str(d.get("id", "")))
        if err:
            return jsonify(ok=False, error=err), 400
        log_fn(f"dub: Jerry deleted the clip {d.get('id')}")
        return jsonify(ok=True)


def tidy_files(now=None):
    """Delete takes older than 6 hours and clip uploads that were never saved (an hour)."""
    now = now or time.time()
    for base, keep, need_meta in ((TAKE_DIR, TAKE_KEEP_SECONDS, False), (CLIP_DIR, PENDING_KEEP_SECONDS, True)):
        try:
            names = os.listdir(base)
        except OSError:
            continue
        for name in names:
            path = os.path.join(base, name)
            try:
                if need_meta and os.path.exists(os.path.join(path, "meta.json")):
                    continue                            # a saved clip: kept until someone deletes it
                if now - os.path.getmtime(path) > keep:
                    shutil.rmtree(path, ignore_errors=True)
            except OSError:
                pass


class Dub(SeatedGame):
    id = "dub"
    name = "ACE Dub Off"
    min_players = 1
    max_players = 12
    late_join = True                 # sit down mid-game: you dub from the next round
    multi = ("pack",)
    upload_limit = MAX_CLIP_BYTES + 1_000_000
    lobby_text = "Take a seat to play. Everyone dubs the same scene, then the room votes for the best dub."

    def __init__(self):
        self._tidied = 0
        self._handoffs = {}          # token -> (room code, player id, expires): carry your seat to another browser
        self._react_at = {}          # (room code, player id) -> when they last reacted (the flood guard)

    def watcher_move(self, action):
        """Moves people watching through a Watch link may make too: reacting during the premiere."""
        return action == "react"

    @property
    def options(self):
        n = len(all_clips(False))
        return {
            "pack": [("originals", f"ACE originals ({len(scenes())} scenes)"),
                     ("clips", f"Clan clips ({n} uploaded)" if n else "Clan clips (none yet: upload one in the lobby)")],
            "rounds": [("3", "3 rounds"), ("2", "2 rounds"), ("4", "4 rounds"), ("5", "5 rounds"), ("1", "1 round")],
            "length": [("scene", "Whole scene (every line)"), ("line", "Quick fire (one line a round)")],
            "time": [("120", "2 minutes to record"), ("90", "90 seconds"), ("180", "3 minutes"), ("240", "4 minutes")],
            "script": [("orig", "Say the lines as written"), ("write", "Gag dub: write your own lines first")],
        }

    # ---- Rounds ------------------------------------------------------------------------------------------------
    def _rounds(self, s):
        """The game's rounds: shuffled scenes from the ticked packs. Quick fire picks one line of a scene a round
        (scenes may come round again); whole-scene games never repeat a scene, so they can be shorter."""
        opts = s["options"]
        packs = opts["pack"].split(",")
        pool = []
        if "originals" in packs:
            pool += [("orig", sc["id"], sc) for sc in scenes()]
        if "clips" in packs:
            pool += [("clip", c["id"], c) for c in all_clips(False)]
        random.shuffle(pool)
        out = []
        want = int(opts["rounds"])
        while pool and len(out) < want:
            kind, sid, sc = pool[len(out) % len(pool)]
            lines = sc["lines"]
            dur = float(sc.get("dur") or 0)
            if opts["length"] == "line":
                i = random.randrange(len(lines))
                ln = lines[i]
                frm = max(0.0, ln["t"] - LINE_BEFORE)
                to = min(dur, ln["t"] + ln["d"] + LINE_AFTER)
                out.append({"kind": kind, "scene": sid, "title": sc.get("title", "Clip"), "lines": [i],
                            "from": round(frm, 2), "to": round(to, 2)})
            else:
                out.append({"kind": kind, "scene": sid, "title": sc.get("title", "Clip"),
                            "lines": list(range(len(lines))), "from": 0, "to": round(dur, 2)})
            if len(out) >= len(pool) and opts["length"] != "line":
                break                                   # no scene twice in whole-scene games
        return out

    def begin(self, room, s):
        """Plan the rounds and start round 1."""
        plan = self._rounds(s)
        if not plan:
            return ("There are no clan clips yet. Upload one in the lobby, or tick ACE originals."
                    if s["options"]["pack"] == "clips" else "There are no scenes to play.")
        s.update({
            "plan": plan, "round": 0, "limit": int(s["options"]["time"]), "scores": {p: 0 for p in s["seats"]},
            "phase": "intro", "until": time.time() + INTRO_SECONDS, "takes": {}, "done": [], "show": None,
            "entries": [], "votes": {}, "last": [], "history": [], "scripts": {}, "wrote": [],
            "reacts": {}, "react_feed": [], "react_n": 0, "given": {}, "stats": {}, "awards": [],
        })
        self._log(s, f"ACE Dub Off: {len(plan)} round{'s' if len(plan) > 1 else ''}. Warm up those voices!", "go")
        self._start_round(room, s, time.time())
        return None

    def joined(self, room, s, pid):
        """Someone sat down mid-game: they start on 0 and dub from the next round."""
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            self._log(s, f"{room.players[pid]['name']} joined. They'll dub from the next round.")

    def _name(self, room, pid):
        """A player's name ("Someone" if they've gone)."""
        return room.players.get(pid, {}).get("name", "Someone")

    def _cur(self, s):
        """This round's plan entry, or None before the first round."""
        return s["plan"][s["round"] - 1] if 0 < s.get("round", 0) <= len(s.get("plan", [])) else None

    def _dubbers(self, room, s):
        """Seated players dubbing this round (people who sat down mid-round wait for the next one)."""
        return [p for p in s.get("cast", []) if room.players.get(p, {}).get("role") == "player"]

    def _start_round(self, room, s, now):
        """Next round: clear the last round's takes and votes, fix who's in the cast, show the scene card."""
        s["round"] += 1
        s["takes"], s["done"], s["votes"], s["entries"], s["show"] = {}, [], {}, [], None
        s["scripts"], s["wrote"] = {}, []
        s["reacts"], s["react_feed"], s["given"] = {}, [], {}
        s["cast"] = [p for p in s["seats"] if room.players.get(p, {}).get("role") == "player"]
        s["phase"] = "intro"
        s["until"] = now + INTRO_SECONDS
        r = self._cur(s)
        self._log(s, f"Round {s['round']}: {r['title']}.", "go")

    def _gag(self, s):
        """Gag dub: everyone writes their own lines first."""
        return s["options"].get("script") == "write"

    def _write(self, room, s, now):
        """Gag dub writing time: WRITE_PER_LINE a line (+15 s to read the scene), kept between WRITE_MIN and WRITE_MAX."""
        r = self._cur(s)
        s["phase"] = "write"
        s["until"] = now + max(WRITE_MIN, min(WRITE_MAX, WRITE_PER_LINE * len(r["lines"]) + 15))

    def _line_limit(self, s, i):
        """How many characters fit on line i: about what can be said in its time."""
        r = self._cur(s)
        sc = self._scene_def(r)
        try:
            d = float(sc["lines"][i]["d"])
        except (TypeError, KeyError, IndexError, ValueError):
            d = 2.5
        return max(18, min(90, int(d * 18)))          # about 18 characters a second of talking

    def _scene_def(self, r):
        """The full scene (or clip meta) behind a round."""
        if not r:
            return None
        if r["kind"] == "clip":
            return load_clip(r["scene"])
        return next((x for x in scenes() if x["id"] == r["scene"]), None)

    def _script_of(self, s, pid):
        """This player's gag dub words ({line: text}), or None."""
        return s.get("scripts", {}).get(pid) or None

    def _record(self, room, s, now):
        """Recording time: everyone dubs at once in their own browser."""
        s["phase"] = "record"
        s["until"] = now + s["limit"]

    def _premiere(self, room, s, now):
        """Every dub with at least one take, in a random order, one after another on everyone's screen."""
        r = self._cur(s)
        order = [p for p in s["cast"] if s["takes"].get(p)]
        random.shuffle(order)
        s["entries"] = order
        if not order:
            self._log(s, "Nobody recorded a line this round.", "bad")
            self._results(room, s, now)
            return
        # Every browser plays dub k at start + k * each by its own clock (the view sends the server's "now").
        each = (r["to"] - r["from"]) + SHOW_GAP
        start = now + SHOW_LEAD
        s["show"] = {"start": start, "each": each, "count": len(order)}
        s["phase"] = "show"
        s["until"] = start + each * len(order)
        self._log(s, f"Premiere time: {len(order)} dub{'s' if len(order) > 1 else ''} of {r['title']}.")

    def _vote(self, room, s, now):
        """Voting time, unless there's nothing to choose between (fewer than 2 dubs, or nobody who can vote)."""
        if len(s["entries"]) < 2 or not self._voters(room, s):
            self._results(room, s, now)
            return
        s["phase"] = "vote"
        s["until"] = now + VOTE_SECONDS

    def _voters(self, room, s):
        """Everyone here can vote (watchers too), as long as there's a dub that isn't theirs."""
        return [p for p, q in room.players.items() if not q.get("bot") and not q.get("spectator") and self.present(room, p)
                and any(e != p for e in s["entries"])]

    def _auto(self, s, pid):
        """The auto score, 0..1000: the average take score (0..100) over every line of the round, x10. A line with
        no take counts 0, so dubbing every line matters."""
        r = self._cur(s)
        takes = s["takes"].get(pid, {})
        vals = [takes.get(str(i), {}).get("score", 0) for i in r["lines"]]
        return round(sum(vals) / max(1, len(vals)) * 10)

    def _results(self, room, s, now):
        """Score the round (auto score + VOTE_POINTS a vote + FAV_POINTS for the outright favourite), save it to the
        history and show who made which dub."""
        r = self._cur(s)
        counts = {}
        for v in s["votes"].values():
            counts[v] = counts.get(v, 0) + 1
        top = max(counts.values()) if counts else 0
        if list(counts.values()).count(top) > 1:          # a tie: no crowd favourite
            top = 0
        rows = []
        for pid in s["cast"]:
            takes = s["takes"].get(pid, {})
            got = [takes[str(i)] for i in r["lines"] if str(i) in takes]
            auto = self._auto(s, pid)
            votes = counts.get(pid, 0)
            fav = bool(top) and votes == top
            pts = auto + votes * VOTE_POINTS + (FAV_POINTS if fav else 0)
            s["scores"][pid] = s["scores"].get(pid, 0) + pts
            avg = lambda k: round(sum(t.get(k, 0) for t in got) / len(got)) if got else 0
            got_reacts = self._reacts_for(s, pid)
            rows.append({"id": pid, "name": self._name(room, pid), "auto": auto, "sync": avg("sync"),
                         "tone": avg("tone"), "votes": votes, "fav": fav, "pts": pts, "lines": len(got),
                         "reacts": got_reacts})
            # The whole game's numbers for the end-of-game awards
            st = self._stats(s, pid)
            st["sync"] += sum(t.get("sync", 0) for t in got)
            st["tone"] += sum(t.get("tone", 0) for t in got)
            st["lines"] += len(got)
            st["votes"] += votes
            for e, n in got_reacts.items():
                st["reacts"][e] = st["reacts"].get(e, 0) + n
        rows.sort(key=lambda x: -x["pts"])
        s["last"] = rows
        s["history"].append({"round": s["round"], "def": r,
                             "entries": [{"id": p, "name": self._name(room, p), "takes": s["takes"].get(p, {})}
                                         for p in s["entries"]]})
        for h, p in zip(s["history"][-1]["entries"], s["entries"]):
            h["script"] = self._script_of(s, p)
            h["reacts"] = self._reacts_for(s, p)
        s["phase"] = "results"
        s["until"] = now + RESULTS_SECONDS
        if rows and rows[0]["pts"]:
            fav = [x["name"] for x in rows if x["fav"]]
            self._log(s, f"{rows[0]['name']} wins the round with {rows[0]['pts']} points." +
                      (f" Crowd favourite: {', '.join(fav)}." if fav else ""), "win")

    # ---- Reactions and awards ------------------------------------------------------------------------------------
    def _stats(self, s, pid):
        """A player's running numbers for the awards (made on first use; older saved games have no "stats")."""
        return s.setdefault("stats", {}).setdefault(pid, {"sync": 0, "tone": 0, "lines": 0, "votes": 0, "takes": 0, "reacts": {}})

    def _reacts_for(self, s, pid):
        """The reactions a player's dub got this round, {reaction: count} (by the dub's place in the running order)."""
        try:
            k = s["entries"].index(pid)
        except ValueError:
            return {}
        return dict(s.get("reacts", {}).get(str(k), {}))

    def _react(self, room, s, pid, data):
        """A reaction to a dub during the premiere or while re-watching in the vote. Counted for the awards, and kept
        in a short feed so every screen can float it over the dub. Your own dub's reactions from you don't count."""
        if s["phase"] not in ("show", "vote"):
            return "Reactions are for the premiere."
        e = str(data.get("e") or "")
        if e not in REACTIONS:
            return "Unknown reaction."
        try:
            k = int(data.get("entry"))
        except (TypeError, ValueError):
            return "Pick a dub."
        if not 0 <= k < len(s["entries"]):
            return "Pick a dub."
        now = time.time()
        key = (room.code, pid)
        if now - self._react_at.get(key, 0) < REACT_GAP:
            return {"slow": True}                        # too quick: dropped without a broadcast or an error
        self._react_at[key] = now
        if len(self._react_at) > 500:                    # forget people from long-gone rooms
            self._react_at = {x: t for x, t in self._react_at.items() if now - t < 60}
        mine = s.setdefault("given", {}).setdefault(f"{pid}/{k}", 0)
        if mine >= REACT_CAP:
            return {"slow": True}
        s["given"][f"{pid}/{k}"] = mine + 1
        s["react_n"] = s.get("react_n", 0) + 1
        s.setdefault("react_feed", []).append({"n": s["react_n"], "k": k, "e": e})
        del s["react_feed"][:-REACT_FEED]
        if s["entries"][k] != pid:
            row = s.setdefault("reacts", {}).setdefault(str(k), {})
            row[e] = row.get(e, 0) + 1
        return None

    def _awards(self, room, s):
        """End-of-game awards from the whole game's numbers: the most votes, the best sync and delivery, the biggest
        laughs, the most reactions and the most retakes. Joint winners share an award; awards nobody earned are left out."""
        st = {p: v for p, v in s.get("stats", {}).items() if p in s["seats"]}
        out = []

        def give(key, title, what, value, fmt, least=1):
            vals = {p: value(v) for p, v in st.items()}
            vals = {p: x for p, x in vals.items() if x is not None and x >= least}
            if not vals:
                return
            best = max(vals.values())
            who = [p for p, x in vals.items() if x == best]
            out.append({"key": key, "title": title, "what": what, "ids": who,
                        "names": [self._name(room, p) for p in who], "value": fmt(best)})

        avg = lambda k: (lambda v: round(v[k] / v["lines"]) if v["lines"] else None)
        give("votes", "Golden Mic", "Most votes", lambda v: v["votes"], lambda x: f"{x} vote{'s' if x != 1 else ''}")
        give("sync", "Lip Sync Legend", "Best average sync", avg("sync"), lambda x: f"{x} sync", least=1)
        give("tone", "Best Delivery", "Best average tone", avg("tone"), lambda x: f"{x} tone", least=1)
        give("laugh", "Biggest Laughs", "Most 😂 from the room", lambda v: v["reacts"].get("laugh", 0), lambda x: f"{x} 😂")
        give("crowd", "Crowd Pleaser", "Most reactions of any kind", lambda v: sum(v["reacts"].values()), lambda x: f"{x} reactions", least=3)
        # Perfectionist: the most takes beyond one a line (retakes), at least three of them
        give("retakes", "Perfectionist", "Most retakes", lambda v: v["takes"] - v["lines"], lambda x: f"{x} retakes", least=3)
        return out

    def _end(self, room, s):
        """Game over. The winner is a list of player ids here (joint winners are common), which the page expects."""
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        if not ranked:
            self.finish(s, None, "Game over.")
            return
        best = s["scores"].get(ranked[0], 0)
        if best <= 0:                                   # nobody recorded anything: no winners at 0 points
            self.finish(s, None, "That's a wrap. Nobody scored this time.", "go")
            return
        s["awards"] = self._awards(room, s)
        winners = [p for p in ranked if s["scores"].get(p, 0) == best]
        names = " and ".join(self._name(room, p) for p in winners)
        self.finish(s, winners, f"{names} {'win' if len(winners) > 1 else 'wins'} ACE Dub Off with {best} points!")

    def _advance(self, room, s, now):
        """Move on from the current phase (time's up, everyone's done, or the leader skipped)."""
        ph = s["phase"]
        if ph == "intro":
            if self._gag(s):
                self._write(room, s, now)
            else:
                self._record(room, s, now)
        elif ph == "write":
            self._record(room, s, now)
        elif ph == "record":
            self._premiere(room, s, now)
        elif ph == "show":
            self._vote(room, s, now)
        elif ph == "vote":
            self._results(room, s, now)
        elif ph == "results":
            if s["round"] >= len(s["plan"]):
                self._end(room, s)
            else:
                self._start_round(room, s, now)

    def skip(self, room, s):
        """Leader's Skip: move on from this phase now."""
        self._advance(room, s, time.time())
        return None

    def skip_label(self, room, s):
        return {"intro": "the scene card", "write": "the writing time", "record": "the rest of the recording time", "show": "the premiere",
                "vote": "the vote", "results": "the results"}.get(s.get("phase"), "ahead")

    def tick(self, room, now):
        """Tidies old files now and then, seats newcomers, and moves on when time's up or everyone here is done."""
        if now - self._tidied > TIDY_EVERY:
            self._tidied = now
            tidy_files(now)
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():          # people who sat down since the last tick
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        ph = s["phase"]
        done = False
        if ph == "record":
            here = [p for p in self._dubbers(room, s) if self.present(room, p)]
            done = bool(here) and all(p in s["done"] for p in here)
        elif ph == "write":
            here = [p for p in self._dubbers(room, s) if self.present(room, p)]
            done = bool(here) and all(p in s.get("wrote", []) for p in here)
        elif ph == "vote":
            voters = self._voters(room, s)
            done = bool(voters) and all(v in s["votes"] for v in voters)
        if now >= s["until"] or done:
            self._advance(room, s, now)
            return True
        return changed

    # ---- Actions -----------------------------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        """Lobby and seat-carrying messages that work for anyone at any time; the rest go through base.py."""
        s = room.state
        if action == "handoff":
            # Discord won't give the page the mic: the player opens the game in their browser with this token and
            # carries on in the same seat there (see claim).
            now = time.time()
            self._handoffs = {k: v for k, v in self._handoffs.items() if v[2] > now}
            token = new_id(16)
            self._handoffs[token] = (room.code, pid, now + HANDOFF_SECONDS)
            return {"token": token}
        if action == "claim":
            got = self._handoffs.pop(str(data.get("token") or ""), None)
            if not got or got[0] != room.code or got[2] < time.time() or got[1] not in room.players:
                return "That link has expired. Open it again from the game in Discord."
            old = got[1]
            if old != pid:                             # this browser now acts as the Discord player (server.py alias)
                room.alias[pid] = old
                if pid not in s.get("seats", []):
                    room.players.pop(pid, None)
            return {"rejoin": True, "name": room.players[old]["name"]}
        if action == "clip_get":                       # a clip's lines, for practising it in the lobby
            meta = load_clip(data.get("id"))
            return {"clip": meta} if meta else "That clip has gone."
        if action == "clip_save":
            return self._clip_save(room, pid, data)
        if action == "clip_save_yt":
            return self._clip_save_yt(room, pid, data)
        if action == "clip_delete":
            if self.in_game(s):
                return "Delete clips in the lobby, between games."
            meta = load_clip(data.get("id"))
            if not meta:
                return "That clip has gone already."
            if meta.get("by") != pid and not room.is_host(pid):
                return "Only whoever uploaded it (or the leader) can delete a clip."
            remove_clip(meta)
            self._log(s, f"{self._name(room, pid)} deleted the clip {meta.get('title', '')}.")
            return None
        return super().handle(room, pid, action, data)

    def play(self, room, s, pid, action, data):
        """In-game moves: gag dub writing, Done recording, and votes (watchers vote too, see below)."""
        if action in ("script", "written", "unwritten"):
            if s["phase"] not in ("write", "record") or not self._gag(s):
                return "It isn't time to write."
            if pid not in s.get("cast", []):
                return "You're not dubbing this round."
            if action == "written":
                if pid not in s["wrote"]:
                    s["wrote"].append(pid)
                return None
            if action == "unwritten":
                if pid in s["wrote"]:
                    s["wrote"].remove(pid)
                return None
            lines = data.get("lines")
            if not isinstance(lines, dict):
                return "Nothing to save."
            r = self._cur(s)
            mine = dict(s["scripts"].get(pid) or {})
            for k, v in list(lines.items())[:20]:
                try:
                    i = int(k)
                except (TypeError, ValueError):
                    continue
                if i not in r["lines"]:
                    continue
                text = clean(v, self._line_limit(s, i))
                if text:
                    mine[str(i)] = text
                else:
                    mine.pop(str(i), None)
            s["scripts"][pid] = mine
            return {"saved": len(mine)}
        if action == "done":
            if s["phase"] != "record":
                return "Recording time is over."
            if pid not in s.get("cast", []):
                return "You're not dubbing this round. You'll be in the next one."
            if not s["takes"].get(pid):
                return "Record at least one line first."
            if pid not in s["done"]:
                s["done"].append(pid)
            return None
        if action == "undone":
            if s["phase"] == "record" and pid in s["done"]:
                s["done"].remove(pid)
            return None
        if action == "react":
            return self._react(room, s, pid, data)
        if action == "vote":
            if s["phase"] != "vote":
                return "It isn't time to vote."
            try:
                pick = s["entries"][int(data.get("entry"))]
            except (TypeError, ValueError, IndexError):
                return "Pick a dub."
            if pick == pid:
                return "You can't vote for your own dub."
            s["votes"][pid] = pick
            return None
        return "Unknown action."

    # Watchers vote too: base.handle sends everyone's moves through play() (late_join), so nothing more is needed.

    # ---- Uploads (server.py /api/dub/upload) -------------------------------------------------------------------
    def upload(self, room, pid, args, body):
        """An HTTP upload (server.py /api/dub/upload): a recorded take or a clip video."""
        kind = args.get("kind")
        if kind == "take":
            return self._upload_take(room, pid, args, body)
        if kind == "clip":
            return self._upload_clip(room, pid, args, body)
        return {"error": "Unknown upload."}

    def _upload_take(self, room, pid, args, body):
        """Save one recorded line (a WAV) as this player's take, replacing their last take of that line. The browser
        sends its own sync / tone scores with it."""
        s = room.state
        if not self.in_game(s) or s.get("phase") != "record":
            return {"error": "Recording time is over."}
        if pid not in s.get("cast", []):
            return {"error": "You're not dubbing this round."}
        r = self._cur(s)
        try:
            line = int(args.get("line"))
            rnd = int(args.get("round"))
        except (TypeError, ValueError):
            return {"error": "Bad take."}
        if rnd != s["round"] or line not in r["lines"]:
            return {"error": "That line isn't in this round."}
        if len(body) > MAX_TAKE_BYTES or body[:4] != b"RIFF" or body[8:12] != b"WAVE":
            return {"error": "That recording didn't come through. Try the line again."}
        folder = os.path.join(TAKE_DIR, room.code)
        os.makedirs(folder, exist_ok=True)
        name = f"{rnd}-{line}-{new_id(12)}.wav"
        with open(os.path.join(folder, name), "wb") as f:
            f.write(body)
        mine = s["takes"].setdefault(pid, {})
        old = mine.get(str(line))
        if old:
            try:
                os.remove(os.path.join(folder, old["file"]))
            except OSError:
                pass
        sync = round(num(args.get("sync"), 0, 100))
        tone = round(num(args.get("tone"), 0, 100))
        self._stats(s, pid)["takes"] += 1                # every take counts towards the Perfectionist award
        mine[str(line)] = {"file": name, "at": round(num(args.get("at"), r["from"] - 2, r["to"] + 2), 3),
                           "sync": sync, "tone": tone, "score": round(SYNC_WEIGHT * sync + TONE_WEIGHT * tone)}
        if pid in s["done"]:                             # a retake after Done: they're recording again
            s["done"].remove(pid)
        return {"ok": True, "file": name, "changed": True}

    def _upload_clip(self, room, pid, args, body):
        """Step 1 of adding a clan clip: keep the video with a pending.json. It becomes a clip once the uploader
        marks its lines (clip_save); otherwise tidy_files deletes it after an hour."""
        if self.in_game(room.state):
            return {"error": "Upload clips in the lobby, between games."}
        ext = str(args.get("ext") or "").lower()
        if ext not in CLIP_EXT:
            return {"error": "Upload an MP4 or WebM video."}
        if len(body) > MAX_CLIP_BYTES:
            return {"error": f"That video is too big. Keep clips under {MAX_CLIP_BYTES // 1_000_000} MB."}
        if len(body) < 1000:
            return {"error": "That video is empty."}
        if len(all_clips()) >= MAX_CLIPS:
            return {"error": f"There are already {MAX_CLIPS} clips. Delete an old one first."}
        cid = new_id(10)
        folder = os.path.join(CLIP_DIR, cid)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "video." + ext), "wb") as f:
            f.write(body)
        with open(os.path.join(folder, "pending.json"), "w", encoding="utf-8") as f:
            json.dump({"by": pid, "ext": ext, "bytes": len(body)}, f)
        return {"ok": True, "id": cid, "src": f"c/{cid}/video.{ext}"}

    def _clip_save_yt(self, room, pid, data):
        """A part of a YouTube video: nothing is downloaded, the game plays it in YouTube's embedded player."""
        if self.in_game(room.state):
            return "Add clips in the lobby, between games."
        v = str(data.get("v") or "")
        if not YT_OK.match(v):
            return "That isn't a YouTube video."
        start = round(num(data.get("start"), 0, 86400), 2)
        end = round(num(data.get("end"), 0, 86400), 2)
        dur = round(end - start, 2)
        if dur < 1 or dur > MAX_CLIP_SECONDS + 0.5:
            return f"Pick between 1 and {MAX_CLIP_SECONDS} seconds of the video."
        lines = clean_clip_lines(data.get("lines"), dur)
        if not lines:
            return "Mark at least one line to dub."
        if len(all_clips()) >= MAX_CLIPS:
            return f"There are already {MAX_CLIPS} clips. Delete an old one first."
        cid = new_id(10)
        os.makedirs(os.path.join(CLIP_DIR, cid), exist_ok=True)
        title = clean(data.get("title"), 40) or "YouTube clip"
        meta = {"id": cid, "title": title, "by": pid, "byName": self._name(room, pid), "dur": dur, "ext": None,
                "src": "yt", "yt": {"v": v, "start": start, "end": end}, "added": time.time(), "lines": lines}
        try:
            save_clip_meta(meta)
        except OSError as e:
            return f"Couldn't save the clip ({e.strerror or e})."
        self._log(room.state, f"{self._name(room, pid)} added the YouTube clip {title}.")
        return None

    def _clip_save(self, room, pid, data):
        """Step 2: save a clip's title and lines (a new upload, or changes to an existing clip)."""
        cid = str(data.get("id") or "")
        if not ID_OK.match(cid) or not os.path.isdir(os.path.join(CLIP_DIR, cid)):
            return "That upload has gone. Upload the video again."
        old = load_clip(cid)
        try:
            with open(os.path.join(CLIP_DIR, cid, "pending.json"), encoding="utf-8") as f:
                pend = json.load(f)
        except (OSError, ValueError):
            pend = None
        owner = (old or pend or {}).get("by")
        if owner != pid and not room.is_host(pid):
            return "Only whoever uploaded it (or the leader) can change a clip."
        dur = round(num(data.get("dur"), 1, MAX_CLIP_SECONDS), 2)
        lines = clean_clip_lines(data.get("lines"), dur)
        if not lines:
            return "Mark at least one line to dub."
        title = clean(data.get("title"), 40) or "Untitled clip"
        ext = (old or pend or {}).get("ext", "mp4")
        meta = {"id": cid, "title": title, "by": owner, "byName": (old or {}).get("byName") or self._name(room, pid),
                "dur": dur, "ext": ext, "src": f"c/{cid}/video.{ext}", "added": (old or {}).get("added") or time.time(),
                "lines": lines}
        if (old or {}).get("yt"):
            meta.update(src="yt", yt=old["yt"], ext=None, dur=old["dur"])
        if (old or {}).get("hidden"):
            meta["hidden"] = True
        try:
            save_clip_meta(meta)
        except OSError as e:
            return f"Couldn't save the clip ({e.strerror or e})."
        self._log(room.state, f"{self._name(room, pid)} {'updated' if old else 'added'} the clip {title}.")
        return None

    def asset(self, key):
        """(file path, mime type) for /api/dub/asset/t/<room>/<take>.wav and /api/dub/asset/c/<clip>/video.<ext>."""
        m = re.fullmatch(r"t/([A-Z]{4})/(\d+-\d+-[a-z0-9]{12})\.wav", key)
        if m:
            path = os.path.join(TAKE_DIR, m.group(1), m.group(2) + ".wav")
            return (path, "audio/wav") if os.path.isfile(path) else None
        m = re.fullmatch(r"c/([a-z0-9]{6,16})/video\.(mp4|webm|mov|m4v)", key)
        if m:
            path = os.path.join(CLIP_DIR, m.group(1), "video." + m.group(2))
            return (path, CLIP_EXT[m.group(2)]) if os.path.isfile(path) else None
        return None

    # ---- View --------------------------------------------------------------------------------------------------
    def _clip_for(self, r):
        """The clip meta for a clip round (the page needs its video and lines), else None."""
        if r and r["kind"] == "clip":
            return load_clip(r["scene"])
        return None

    def game_view(self, room, s, pid):
        """The clip list (lobby), the round and phase, your own takes/script while recording, and the dubs for the
        premiere and vote without names (names come with the results)."""
        now = time.time()
        out = {"now": now * 1000,
               "clips": [{"id": c["id"], "title": c["title"], "byName": c.get("byName", ""), "dur": c["dur"],
                          "lines": len(c["lines"]), "mine": c.get("by") == pid, "src": c["src"], "yt": bool(c.get("yt"))}
                         for c in all_clips(False)]}
        if not s["started"]:
            return out
        r = self._cur(s)
        ph = s["phase"]
        out.update({"phase": ph, "round": s["round"], "rounds": len(s["plan"]), "until": s["until"] * 1000,
                    "limit": s["limit"], "def": r, "clip": self._clip_for(r),
                    "scores": {p: s["scores"].get(p, 0) for p in s["seats"]},
                    "inCast": pid in s.get("cast", []), "cast": s.get("cast", []), "done": s.get("done", []),
                    "taken": {p: len(t) for p, t in s.get("takes", {}).items()}})
        out["gag"] = self._gag(s)
        if ph in ("intro", "write", "record"):
            out["mine"] = s["takes"].get(pid, {})
            out["myScript"] = self._script_of(s, pid) or {}
            out["wrote"] = s.get("wrote", [])
            if ph == "write" and r:
                out["limits"] = {str(i): self._line_limit(s, i) for i in r["lines"]}
        if ph in ("show", "vote", "results"):
            reveal = ph == "results"
            out["entries"] = [{"takes": s["takes"].get(p, {}), "mine": p == pid, "script": self._script_of(s, p),
                               "id": p if reveal else None, "name": self._name(room, p) if reveal else None}
                              for p in s["entries"]]
            out["show"] = s["show"] and {"start": s["show"]["start"] * 1000, "each": s["show"]["each"],
                                         "count": s["show"]["count"]}
            out["myVote"] = s["entries"].index(s["votes"][pid]) if pid in s["votes"] and s["votes"][pid] in s["entries"] else None
            out["voted"] = len(s["votes"])
            out["voters"] = len(self._voters(room, s)) if ph == "vote" else 0
            out["reacts"] = s.get("reacts", {})
            out["reactFeed"] = s.get("react_feed", [])
        if ph == "results" or s["over"]:
            out["last"] = s.get("last", [])
        if s["over"]:
            out["awards"] = s.get("awards", [])
            out["history"] = s.get("history", [])
            out["clips_used"] = {h["def"]["scene"]: load_clip(h["def"]["scene"]) for h in s.get("history", [])
                                 if h["def"]["kind"] == "clip"}
        return out
