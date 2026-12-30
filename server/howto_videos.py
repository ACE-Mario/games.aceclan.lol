"""How-to-play videos: the narrated "how to play" film of each game, streamed from a folder on this PC.

The videos are big (15-130 MB each), so they are not in git or on GitHub Pages. They sit in a folder on the clan PC
(G:\\AceClan\\Downloads by default, ACE_HOWTO_DIR to change it) and this server streams them with HTTP range
requests, so a player can skip around without downloading the whole file. Pages reach them through
play.aceclan.lol (or Discord's proxy inside the ACE Games activity), the same way as the Hangout cinema's videos.

Which game a file belongs to comes from its name: "Town of ACE - how to play (narrated).mp4" is Town of ACE (see
NAMES below), or a file can simply be called "<game id>.mp4" ("town.mp4"). Every other file in the folder is ignored
and never served, so the folder can hold other downloads too. Replace a file with a new take and the pages pick it up
within a minute (the link carries the file's modified time, so browsers don't keep the old one).

    /api/howto/videos           which games have a video: {videos: {<game id>: {v: <modified time>, size}}}
    /api/howto/video/<game id>  the video itself (range requests)

No file for a game = that game shows no "Watch" button (shared/howto-video.js asks /api/howto/videos first).
"""
import os
import re
import threading
import time

from flask import abort, jsonify, send_file

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
# G:\AceClan\games.aceclan.lol\server -> G:\AceClan\Downloads, where the videos were first put on the PC.
FOLDER = os.environ.get("ACE_HOWTO_DIR") or os.path.join(os.path.dirname(SITE), "Downloads")
TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm"}
RESCAN_SECONDS = 60          # the folder is looked at again at most once a minute
GAME_ID = re.compile(r"^[a-z0-9]{2,20}$")
# Games that were rebuilt so much that older videos show the wrong game: a video made before this time is ignored.
# (Senseless became the machine rounds on Dec 29 2026; the Dec 27 video shows the old walk-around levels.)
REMADE = {"senseless": 1798502400}    # 2026-12-29 00:00 UTC

# The game names used in the video file names -> game ids (the folder names in shared/paths.js). Lower case, with a
# leading "ACE " dropped, so "ACE Cryptic" and "Cryptic" both work. New video for a game not listed here: add its
# name, or just name the file "<game id>.mp4".
NAMES = {
    "agents": "agents",
    "back of the napkin": "napkin",
    "bomb squad": "bomb",
    "canasta": "canasta",
    "case files": "case",
    "crown quest": "crown",
    "cryptic": "cryptic",
    "dead air": "deadair",
    "forgery": "forgery",
    "ink brawl": "inkbrawl",
    "kaboom": "kaboom",
    "kangaroo court": "court",
    "mic drop": "micdrop",
    "out of context": "context",
    "senseless": "senseless",
    "town of ace": "town",
    "town": "town",
    "winging it": "wingit",
    "yearbook": "yearbook",
}

_lock = threading.Lock()
_scan = {"at": 0.0, "by_game": {}}


def game_of(filename):
    """The game id a file in the folder is the video of, or None when it isn't a how-to-play video.
    "Bomb Squad - how to play (narrated).mp4" -> "bomb", "bomb.mp4" -> "bomb", "holiday.mp4" -> None."""
    stem, ext = os.path.splitext(filename)
    if ext.lower() not in TYPES:
        return None
    low = stem.strip().lower()
    if GAME_ID.match(low) and low in NAMES.values():          # "town.mp4"
        return low
    m = re.match(r"^(.+?)\s*-\s*how to play\b", low)         # "<Game name> - how to play ..."
    if not m:
        return None
    name = re.sub(r"^ace\s+", "", m.group(1).strip())
    return NAMES.get(name) or NAMES.get(m.group(1).strip())


def scan(force=False):
    """{game id: {"path", "v", "size"}} for the videos in the folder (cached for RESCAN_SECONDS). When two files are
    for the same game, the newest one wins, so dropping in a new take is enough."""
    now = time.time()
    with _lock:
        if not force and now - _scan["at"] < RESCAN_SECONDS:
            return _scan["by_game"]
    found = {}
    try:
        names = os.listdir(FOLDER)
    except OSError:
        names = []                                            # no folder = no videos, the pages just show no button
    for name in names:
        game = game_of(name)
        path = os.path.join(FOLDER, name)
        if not game or not os.path.isfile(path):
            continue
        st = os.stat(path)
        if st.st_mtime < REMADE.get(game, 0):
            continue
        if game not in found or st.st_mtime > found[game]["v"]:
            found[game] = {"path": path, "v": int(st.st_mtime), "size": st.st_size}
    with _lock:
        _scan.update(at=now, by_game=found)
    return found


def register(app, log):
    """Adds the two routes. Both are public: the videos are made to be watched by anyone who opens a game."""
    n = len(scan(force=True))
    log(f"how-to-play videos: {n} found in {FOLDER}")

    @app.route("/api/howto/videos")
    def howto_videos():
        vids = scan()
        resp = jsonify(videos={g: {"v": v["v"], "size": v["size"]} for g, v in sorted(vids.items())})
        resp.headers["Cache-Control"] = "no-cache"            # a new take should show up on the next page load
        return resp

    @app.route("/api/howto/video/<game>")
    def howto_video(game):
        v = scan().get(game) if GAME_ID.match(game or "") else None
        if not v or not os.path.isfile(v["path"]):
            abort(404)
        ext = os.path.splitext(v["path"])[1].lower()
        # conditional=True answers Range requests with 206 + just those bytes, which is what lets the player seek.
        # The page's link has ?v=<modified time>, so a long cache is safe: a new file gets a new link.
        resp = send_file(v["path"], mimetype=TYPES.get(ext, "video/mp4"), conditional=True, max_age=86400)
        resp.headers["Accept-Ranges"] = "bytes"
        return resp
