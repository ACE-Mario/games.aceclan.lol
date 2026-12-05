"""ACE Cinema: the Hangout cinema's videos and live stream.

Videos: a folder on this PC (G:\\AceClan\\cinema by default, ACE_CINEMA_DIR to change it). Any video file put in it
(or in a folder inside it) shows up in the cinema's picker and is streamed from here with HTTP range requests, so
people can skip around without downloading the whole file. Only things you're allowed to share: your own clips
and recordings.

    /api/cinema/library            the videos: [{id, title, folder, size, dur, ext, added}]
    /api/cinema/video/<id>         one video (range requests)
    /api/cinema/live               is the OBS stream on? {on, configured}
    /api/cinema/hls/<file>         the live stream as HLS, passed through from MediaMTX on this PC
    /api/cinema/yt/<file>          YouTube played by this PC's own Chrome (cinema_chrome.py), as HLS the same way
    /api/cinema/admin/...          Jerry's list / rename / remove (this PC only, never through the tunnel)

Titles you give videos in Jerry, and lengths the players found out, are kept in <folder>/cinema.json. "Remove" moves
the file into <folder>/_removed (nothing is deleted).

Live: OBS streams (RTMP, with a private key) to MediaMTX, a small streaming program on this PC that server.py starts
when it finds it (tools/mediamtx/mediamtx.exe next to the games.aceclan.lol folder, or ACE_MEDIAMTX). MediaMTX only
listens on this PC; viewers get its HLS through this server, so it works through the tunnel and inside Discord.
The stream key is in server/saved/cinema/stream-key.txt. See hangout/CINEMA.md for the OBS settings.

YouTube through the PC: cinema_chrome.py plays a YouTube link in a hidden Chrome signed in to the clan PC's YouTube
(Premium: no ads) and sends that tab into MediaMTX over WebRTC (path "yt", this PC only).
"""
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request

from flask import Response, abort, jsonify, request, send_file

from cinema_chrome import player as yt_player

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
FOLDER = os.environ.get("ACE_CINEMA_DIR") or os.path.join(os.path.dirname(SITE), "cinema")
SAVE = os.path.join(HERE, "saved", "cinema")
TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
         ".ogv": "video/ogg", ".mkv": "video/x-matroska"}
SKIP_DIRS = {"_removed"}
MAX_DEPTH = 3
MAX_VIDEOS = 2000
MEDIAMTX = os.environ.get("ACE_MEDIAMTX") or os.path.join(os.path.dirname(SITE), "tools", "mediamtx",
                                                           "mediamtx.exe" if os.name == "nt" else "mediamtx")
MTX_API = "http://127.0.0.1:9997"
MTX_HLS = "http://127.0.0.1:8888"
LIVE_PATH = "cinema"
YT_PATH = "yt"                    # YouTube from this PC's own Chrome (cinema_chrome.py)
HLS_FILE = re.compile(r"^[A-Za-z0-9_.-]{1,80}$")

_lock = threading.Lock()
_scan = {"at": 0.0, "videos": [], "by_id": {}}
_live = {"on": False, "at": 0.0, "configured": False, "yt": False}
README = """ACE Cinema videos
=================

Put videos here (or in folders in here) and they show up in the Hangout cinema's picker.
Best: .mp4 (H.264 video + AAC sound). .webm works too. .mkv and .mov only play if the browser
understands what's inside them, so convert those to .mp4 if they don't play.

Only put things here you're allowed to share: your own clips, recordings and videos.

Rename or hide videos in Jerry's control panel (Cinema). Removed videos go to the _removed folder.
"""


# ---- The folder --------------------------------------------------------------------------------------------------
def _meta_path():
    return os.path.join(FOLDER, "cinema.json")


def _load_meta():
    try:
        with open(_meta_path(), encoding="utf-8") as f:
            m = json.load(f)
        return m if isinstance(m, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_meta(m):
    tmp = _meta_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(m, f, ensure_ascii=False, indent=1)
    os.replace(tmp, _meta_path())


def _vid(rel):
    return hashlib.sha1(rel.replace("\\", "/").lower().encode("utf-8")).hexdigest()[:16]


def _nice(name):
    t = os.path.splitext(name)[0]
    t = re.sub(r"[._]+", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return (t[:1].upper() + t[1:])[:90] or name


def ensure_folder():
    try:
        os.makedirs(FOLDER, exist_ok=True)
        readme = os.path.join(FOLDER, "README.txt")
        if not os.path.exists(readme):
            with open(readme, "w", encoding="utf-8") as f:
                f.write(README)
    except OSError:
        pass


def scan(force=False):
    """Every video in the folder (looked at again at most every 5 seconds)."""
    with _lock:
        if not force and time.time() - _scan["at"] < 5:
            return _scan["videos"]
        meta = _load_meta()
        titles, durs = meta.get("titles") or {}, meta.get("dur") or {}
        out = []
        base = os.path.abspath(FOLDER)
        for dirpath, dirs, files in os.walk(base):
            rel_dir = os.path.relpath(dirpath, base)
            depth = 0 if rel_dir == "." else rel_dir.count(os.sep) + 1
            dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS and depth < MAX_DEPTH)
            for name in sorted(files, key=str.lower):
                ext = os.path.splitext(name)[1].lower()
                if ext not in TYPES or name.startswith("."):
                    continue
                full = os.path.join(dirpath, name)
                try:
                    st = os.stat(full)
                except OSError:
                    continue
                rel = os.path.relpath(full, base).replace("\\", "/")
                vid = _vid(rel)
                out.append({"id": vid, "title": str(titles.get(vid) or _nice(name))[:90],
                            "folder": "" if rel_dir == "." else rel_dir.replace("\\", "/"),
                            "file": rel, "size": st.st_size, "ext": ext[1:], "added": int(st.st_mtime),
                            "dur": float(durs.get(vid) or 0), "_path": full})
                if len(out) >= MAX_VIDEOS:
                    break
        _scan.update(at=time.time(), videos=out, by_id={v["id"]: v for v in out})
        return out


def find(vid):
    """One video by id, or None."""
    scan()
    return _scan["by_id"].get(vid)


def learn(vid, dur):
    """A player found out how long a video is: remember it for the picker."""
    v = find(vid)
    if not v or v.get("dur") or not dur:
        return
    with _lock:
        try:
            m = _load_meta()
            m.setdefault("dur", {})[vid] = round(float(dur), 2)
            _save_meta(m)
            v["dur"] = round(float(dur), 2)
        except (OSError, ValueError):
            pass


def public(v, admin=False):
    out = {k: v[k] for k in ("id", "title", "folder", "size", "ext", "added", "dur")}
    if admin:
        out["file"] = v["file"]
    return out


def rename(vid, title):
    v = find(vid)
    if not v:
        return "That video isn't in the folder any more."
    title = re.sub(r"\s+", " ", str(title or "")).strip()[:90]
    with _lock:
        m = _load_meta()
        t = m.setdefault("titles", {})
        if title:
            t[vid] = title
        else:
            t.pop(vid, None)
        _save_meta(m)
    scan(force=True)
    return None


def remove(vid):
    v = find(vid)
    if not v:
        return "That video isn't in the folder any more."
    dest_dir = os.path.join(FOLDER, "_removed")
    os.makedirs(dest_dir, exist_ok=True)
    name = os.path.basename(v["_path"])
    dest = os.path.join(dest_dir, name)
    if os.path.exists(dest):
        stem, ext = os.path.splitext(name)
        dest = os.path.join(dest_dir, f"{stem} ({int(time.time())}){ext}")
    shutil.move(v["_path"], dest)
    scan(force=True)
    return None


# ---- Live (OBS -> MediaMTX on this PC) ------------------------------------------------------------------------------
def stream_key():
    path = os.path.join(SAVE, "stream-key.txt")
    try:
        with open(path, encoding="utf-8") as f:
            k = f.read().strip()
            if re.match(r"^[A-Za-z0-9_-]{16,80}$", k):
                return k
    except OSError:
        pass
    os.makedirs(SAVE, exist_ok=True)
    k = secrets.token_urlsafe(18).replace("-", "x").replace("_", "y")
    with open(path, "w", encoding="utf-8") as f:
        f.write(k)
    return k


def mediamtx_config():
    """MediaMTX's settings: everything on this PC only; OBS needs the key to publish; HLS for the games server."""
    key = stream_key()
    return f"""# Written by the ACE games server (server/cinema.py) each time it starts. Don't edit: change cinema.py.
logLevel: warn
udpReadBufferSize: 4194304
api: yes
apiAddress: 127.0.0.1:9997
rtsp: no
rtmp: yes
rtmpAddress: 127.0.0.1:1935
hls: yes
hlsAddress: 127.0.0.1:8888
hlsAlwaysRemux: yes
hlsVariant: fmp4
hlsSegmentCount: 7
hlsSegmentDuration: 1s
webrtc: yes
webrtcAddress: 127.0.0.1:8889
webrtcLocalUDPAddress: 127.0.0.1:8189
webrtcLocalTCPAddress: ""
webrtcIPsFromInterfaces: no
webrtcAdditionalHosts: [127.0.0.1]
srt: no
moq: no
playback: no
authMethod: internal
authInternalUsers:
- user: any
  pass:
  ips: ['127.0.0.1', '::1']
  permissions:
  - action: read
  - action: api
- user: obs
  pass: "{key}"
  ips: ['127.0.0.1', '::1']
  permissions:
  - action: publish
    path: {LIVE_PATH}
- user: chrome
  pass: "{key}"
  ips: ['127.0.0.1', '::1']
  permissions:
  - action: publish
    path: {YT_PATH}
paths:
  {LIVE_PATH}: {{}}
  {YT_PATH}:
    # Keep Chrome's own timestamps (from its RTCP reports) instead of the time each packet arrived: smooth sound
    # without crackle, and the picture and sound stay lined up.
    useAbsoluteTimestamp: yes
"""


def start_mediamtx(log, keep_with_us=None):
    """Start MediaMTX (if it's installed) for OBS live streams into the cinema."""
    if not os.path.exists(MEDIAMTX):
        _live["configured"] = False
        log(f"cinema live streams off: MediaMTX isn't installed ({MEDIAMTX})")
        return None
    os.makedirs(SAVE, exist_ok=True)
    conf = os.path.join(SAVE, "mediamtx.yml")
    with open(conf, "w", encoding="utf-8") as f:
        f.write(mediamtx_config())
    try:
        proc = subprocess.Popen([MEDIAMTX, conf], cwd=SAVE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError as e:
        log(f"cinema live streams off: MediaMTX didn't start ({e})")
        return None
    if keep_with_us:
        keep_with_us(proc)
    _live["configured"] = True
    yt_player.configure(stream_key(), log, keep_with_us)
    log("cinema live streams on: OBS -> rtmp://127.0.0.1:1935 (key in server/saved/cinema/stream-key.txt)")
    return proc


def live_loop(sleep):
    """Ask MediaMTX every few seconds whether OBS is streaming."""
    while True:
        on = yt = False
        if _live["configured"]:
            try:
                with urllib.request.urlopen(f"{MTX_API}/v3/paths/list", timeout=2) as r:
                    items = json.loads(r.read().decode("utf-8")).get("items") or []
                    on = any(i.get("name") == LIVE_PATH and i.get("ready") for i in items)
                    yt = any(i.get("name") == YT_PATH and i.get("ready") for i in items)
            except (OSError, ValueError, urllib.error.URLError):
                on = yt = False
        _live.update(on=on, yt=yt, at=time.time())
        sleep(3)


def live_status():
    return {"on": bool(_live["on"]), "configured": bool(_live["configured"]), "yt": yt_player.public(_live["yt"])}


# ---- Routes ---------------------------------------------------------------------------------------------------------
def register(app, log):
    ensure_folder()

    def from_this_pc():
        return (request.remote_addr == "127.0.0.1" and not request.headers.get("Cf-Ray")
                and not request.headers.get("Cf-Connecting-Ip") and not request.headers.get("Origin"))

    @app.route("/api/cinema/library")
    def cinema_library():
        vids = scan()
        return jsonify(videos=[public(v) for v in vids], live=live_status())

    @app.route("/api/cinema/video/<vid>")
    def cinema_video(vid):
        v = find(vid) if re.match(r"^[0-9a-f]{16}$", vid) else None
        if not v or not os.path.isfile(v["_path"]):
            abort(404)
        resp = send_file(v["_path"], mimetype=TYPES.get("." + v["ext"], "video/mp4"), conditional=True, max_age=3600)
        resp.headers["Accept-Ranges"] = "bytes"
        return resp

    @app.route("/api/cinema/live")
    def cinema_live():
        return jsonify(live_status())

    @app.route("/api/cinema/hls/<name>")
    def cinema_hls(name):
        """The live stream's playlists and pieces, passed through from MediaMTX."""
        return hls(LIVE_PATH, name)

    @app.route("/api/cinema/yt/<name>")
    def cinema_yt(name):
        """YouTube from this PC's Chrome, the same way."""
        return hls(YT_PATH, name)

    @app.route("/api/cinema/admin/youtube/close", methods=["POST"])
    def cinema_admin_youtube_close():
        """Close the cinema's Chrome, so the sign-in window can open its profile (cinema_chrome.py --sign-in)."""
        if not from_this_pc():
            abort(403)
        yt_player.close()
        log("cinema youtube: closed its Chrome for signing in")
        return jsonify(ok=True)

    def hls(path, name):
        if not HLS_FILE.match(name) or not _live["configured"]:
            abort(404)
        url = f"{MTX_HLS}/{path}/{name}"
        if request.query_string:
            url += "?" + request.query_string.decode("latin-1")
        try:
            up = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "ACE-Cinema"}), timeout=15)
        except urllib.error.HTTPError as e:
            return Response(e.read() or b"", status=e.code, content_type=e.headers.get("Content-Type", "text/plain"))
        except OSError:
            return jsonify(error="The live stream isn't on."), 404
        def body():
            try:
                while True:
                    chunk = up.read(64 * 1024)
                    if not chunk:
                        break
                    yield chunk
            finally:
                up.close()
        resp = Response(body(), status=up.status, content_type=up.headers.get("Content-Type", "application/octet-stream"))
        resp.headers["Cache-Control"] = "no-cache" if name.endswith(".m3u8") else "max-age=60"
        if up.headers.get("Content-Length"):
            resp.headers["Content-Length"] = up.headers["Content-Length"]
        return resp

    @app.route("/api/cinema/admin/list")
    def cinema_admin_list():
        if not from_this_pc():
            abort(403)
        return jsonify(ok=True, folder=os.path.abspath(FOLDER), videos=[public(v, True) for v in scan(force=True)],
                       live=live_status(), key=stream_key())

    @app.route("/api/cinema/admin/rename", methods=["POST"])
    def cinema_admin_rename():
        if not from_this_pc():
            abort(403)
        d = request.get_json(force=True, silent=True) or {}
        err = rename(str(d.get("id", "")), d.get("title"))
        if err:
            return jsonify(ok=False, error=err), 400
        log(f"cinema: Jerry renamed {d.get('id')} to {d.get('title')!r}")
        return jsonify(ok=True)

    @app.route("/api/cinema/admin/remove", methods=["POST"])
    def cinema_admin_remove():
        if not from_this_pc():
            abort(403)
        d = request.get_json(force=True, silent=True) or {}
        try:
            err = remove(str(d.get("id", "")))
        except OSError as e:
            err = f"Couldn't move it ({e.strerror or e})."
        if err:
            return jsonify(ok=False, error=err), 400
        log(f"cinema: Jerry moved {d.get('id')} to the _removed folder")
        return jsonify(ok=True)
