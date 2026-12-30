"""ACE Cinema: the Hangout cinema's videos and live stream.

Videos: a folder on this PC (G:\\AceClan\\cinema by default, ACE_CINEMA_DIR to change it). Any video file put in it
(or in a folder inside it) shows up in the cinema's picker and is streamed from here with HTTP range requests, so
people can skip around without downloading the whole file. Only things you're allowed to share: your own clips
and recordings.

    /api/cinema/library            the videos: [{id, title, folder, size, dur, ext, added}]
    /api/cinema/video/<id>         one video (range requests)
    /api/cinema/subs/<id>          a video's subtitles (a .srt or .vtt file next to it), as plain text
    /api/cinema/live               which OBS streams are on? {on, configured, streams: [{id, name}]}
    /api/cinema/hls/<file>         the host's live stream as HLS, passed through from MediaMTX on this PC
    /api/cinema/hls/<id>/<file>    a friend's live stream the same way (id is "live-<Discord id>")
    /api/cinema/stream/me          a signed-in friend's own OBS settings (WHIP link + personal stream key)
    /api/cinema/whip               where friends' OBS streams in from anywhere (WHIP, passed through to MediaMTX)
    /api/cinema/yt/<file>          YouTube played by this PC's own Chrome (cinema_chrome.py), as HLS the same way
    /api/cinema/admin/...          Jerry's list / rename / remove (this PC only, never through the tunnel)

Subtitles: put a .srt or .vtt file next to a video with the same name ("Movie.mp4" + "Movie.srt", or "Movie.en.srt")
and the cinema shows them under the picture (everyone can switch them off for themselves with the CC button).

Resume: when a video comes off the screen part way through (skipped, taken off, the queue cleared, paused, or the
games server restarted while it played), where it got to is kept, and the picker offers "Resume" for it next time.

Titles you give videos in Jerry, lengths the players found out and resume spots are kept in <folder>/cinema.json. "Remove" moves
the file into <folder>/_removed (nothing is deleted).

Live: OBS streams (RTMP, with a private key) to MediaMTX, a small streaming program on this PC that server.py starts
when it finds it (tools/mediamtx/mediamtx.exe next to the games.aceclan.lol folder, or ACE_MEDIAMTX). MediaMTX only
listens on this PC; viewers get its HLS through this server, so it works through the tunnel and inside Discord.
The stream key is in server/saved/cinema/stream-key.txt. See hangout/CINEMA.md for the OBS settings.

Friends stream from their own PCs with OBS's "WHIP" service (OBS 30.2 or newer): Server https://play.aceclan.lol/
api/cinema/whip, Bearer token = their own key, which the cinema's Live tab gives them once they've signed in with
Discord (saved in server/saved/cinema/streamers.json). Only the offer/answer goes through the tunnel; the picture and
sound go straight between their PC and MediaMTX over UDP (port 8189, found with STUN, no router change in most homes).
Each friend gets their own path ("live-<Discord id>"), so several people can be live and the cinema picks one.

YouTube through the PC: cinema_chrome.py plays a YouTube link in a hidden Chrome signed in to the clan PC's YouTube
(Premium: no ads) and sends that tab into MediaMTX over WebRTC (path "yt", this PC only).
"""
import base64
import hashlib
import json
import os
import re
import secrets
import subprocess
import threading
import time
import urllib.error
import urllib.request

from flask import Response, abort, jsonify, request, send_file
import local_only

from cinema_chrome import player as yt_player

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)
FOLDER = os.environ.get("ACE_CINEMA_DIR") or os.path.join(os.path.dirname(SITE), "cinema")
SAVE = os.path.join(HERE, "saved", "cinema")
TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
         ".ogv": "video/ogg", ".mkv": "video/x-matroska"}
SUB_TYPES = (".srt", ".vtt")       # subtitles next to a video (same name, maybe a language tag: "Movie.en.srt")
MAX_SUBS = 2 * 1024 * 1024         # bytes: a whole film's subtitles are well under this
SKIP_DIRS = {"_removed"}
MAX_DEPTH = 3
MAX_VIDEOS = 2000
MEDIAMTX = os.environ.get("ACE_MEDIAMTX") or os.path.join(os.path.dirname(SITE), "tools", "mediamtx",
                                                           "mediamtx.exe" if os.name == "nt" else "mediamtx")
MTX_API = "http://127.0.0.1:9997"
MTX_HLS = "http://127.0.0.1:8888"
MTX_WEBRTC = "http://127.0.0.1:8889"
WHIP_PORT = int(os.environ.get("ACE_WHIP_UDP_PORT") or 8189)   # the UDP port friends' OBS sends picture and sound to
STUN = ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"]
LIVE_PATH = "cinema"
FRIEND_PATH = re.compile(r"^live-\d{5,25}$")   # a friend's stream: "live-" + their Discord id
YT_PATH = "yt"                    # YouTube from this PC's own Chrome (cinema_chrome.py)
HLS_FILE = re.compile(r"^[A-Za-z0-9_.-]{1,80}$")

_lock = threading.Lock()
_scan = {"at": 0.0, "videos": [], "by_id": {}}
_live = {"on": False, "at": 0.0, "configured": False, "yt": False, "friends": []}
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
        titles, durs, resume = meta.get("titles") or {}, meta.get("dur") or {}, meta.get("resume") or {}
        out = []
        base = os.path.abspath(FOLDER)
        for dirpath, dirs, files in os.walk(base):
            if len(out) >= MAX_VIDEOS:
                break
            rel_dir = os.path.relpath(dirpath, base)
            depth = 0 if rel_dir == "." else rel_dir.count(os.sep) + 1
            dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS and depth < MAX_DEPTH)
            # Subtitle files in this folder, by their name without the extension (and without a language tag)
            subs = {}
            for name in files:
                stem, ext = os.path.splitext(name)
                if ext.lower() in SUB_TYPES and not name.startswith("."):
                    subs.setdefault(stem.lower(), name)
                    subs.setdefault(re.sub(r"\.[A-Za-z]{2,3}(-[A-Za-z]{2,4})?$", "", stem).lower(), name)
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
                d = durs.get(vid)
                if isinstance(d, dict):            # {"d": seconds, "s": file size}: a new file with the same name is re-measured
                    d = d.get("d") if d.get("s") == st.st_size else 0
                try:
                    d = float(d or 0)
                except (TypeError, ValueError):
                    d = 0.0
                r = resume.get(vid)                # {"p": seconds, "s": file size}: only for this exact file
                r = float(r.get("p") or 0) if isinstance(r, dict) and r.get("s") == st.st_size else 0.0
                sub = subs.get(os.path.splitext(name)[0].lower())
                out.append({"id": vid, "title": str(titles.get(vid) or _nice(name))[:90],
                            "folder": "" if rel_dir == "." else rel_dir.replace("\\", "/"),
                            "file": rel, "size": st.st_size, "ext": ext[1:], "added": int(st.st_mtime),
                            "dur": d, "resume": round(r, 1), "subs": bool(sub),
                            "_path": full, "_subs": os.path.join(dirpath, sub) if sub else ""})
                if len(out) >= MAX_VIDEOS:
                    break
        _scan.update(at=time.time(), videos=out, by_id={v["id"]: v for v in out})
        return out


def find(vid):
    """One video by id, or None."""
    scan()
    return _scan["by_id"].get(vid)


def learn(vid, dur):
    """A player found out how long a video is: remember it for the picker. Kept with the file's size, so a different
    video saved under the same name gets measured again instead of keeping the old length."""
    v = find(vid)
    try:
        dur = round(float(dur or 0), 2)
    except (TypeError, ValueError):
        return
    if not v or dur <= 0 or abs(float(v.get("dur") or 0) - dur) < 1:
        return
    with _lock:
        try:
            m = _load_meta()
            m.setdefault("dur", {})[vid] = {"d": dur, "s": v["size"]}
            _save_meta(m)
            v["dur"] = dur
        except OSError:
            pass


RESUME_MIN = 60          # seconds: a video stopped before this just starts again from the top
RESUME_TAIL = 120        # seconds: one stopped this close to the end counts as watched


def remember(vid, pos, dur=0):
    """A video came off the screen (or paused) at pos seconds: keep the spot for "Resume", or forget it when it
    was barely started or nearly over. Writes cinema.json only when the spot really changed."""
    v = find(vid)
    if not v:
        return
    try:
        pos = float(pos or 0)
        dur = float(dur or v.get("dur") or 0)
    except (TypeError, ValueError):
        return
    keep = pos >= RESUME_MIN and not (dur and pos > dur - RESUME_TAIL)
    want = round(pos, 1) if keep else 0.0
    if abs(float(v.get("resume") or 0) - want) < 5:
        return                                  # about the same spot as last time: don't rewrite the file
    with _lock:
        try:
            m = _load_meta()
            r = m.setdefault("resume", {})
            if keep:
                r[vid] = {"p": want, "s": v["size"], "at": int(time.time())}
            else:
                r.pop(vid, None)
            if len(r) > 300:                    # keep the newest 300
                for k in sorted(r, key=lambda k: r[k].get("at", 0) if isinstance(r[k], dict) else 0)[:len(r) - 300]:
                    r.pop(k, None)
            _save_meta(m)
            v["resume"] = want
        except OSError:
            pass


def subtitles(vid):
    """A video's subtitle file as text (.srt or .vtt: the browser reads both), or None."""
    v = find(vid)
    if not v or not v.get("_subs"):
        return None
    try:
        with open(v["_subs"], "rb") as f:
            raw = f.read(MAX_SUBS)
    except OSError:
        return None
    for enc in ("utf-8-sig", "cp1252", "latin-1"):    # most are UTF-8; old .srt files are often Windows-1252
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return None


def public(v, admin=False):
    out = {k: v[k] for k in ("id", "title", "folder", "size", "ext", "added", "dur", "resume", "subs")}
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
    # A plain rename (_removed is inside the same folder, so it's on the same drive). shutil.move used to fall back to
    # copying when Windows refused the rename because the video was playing, then failed to delete the original: a
    # second full-size copy in _removed every time someone pressed Remove.
    try:
        os.rename(v["_path"], dest)
    except PermissionError:
        return "That video is open right now (someone is watching it). Try again once it's off the screen."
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


# ---- Friends' streams --------------------------------------------------------------------------------------------
def _streamers_path():
    return os.path.join(SAVE, "streamers.json")


def _load_streamers():
    try:
        with open(_streamers_path(), encoding="utf-8") as f:
            d = json.load(f)
            return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_streamers(d):
    os.makedirs(SAVE, exist_ok=True)
    tmp = _streamers_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, indent=1)
    os.replace(tmp, _streamers_path())


def streamer_for(user, reset=False):
    """A signed-in Discord user's own stream: {path, name, key}. Made the first time they ask; reset gives a new key
    (the old one stops working)."""
    uid = str(user.get("id", ""))
    if not re.match(r"^\d{5,25}$", uid):
        return None
    with _lock:
        d = _load_streamers()
        row = d.get(uid) if isinstance(d.get(uid), dict) else {}
        if reset or not re.match(r"^[A-Za-z0-9]{20,80}$", str(row.get("key", ""))):
            row["key"] = "ace" + secrets.token_hex(16)
        row["name"] = re.sub(r"\s+", " ", str(user.get("name") or row.get("name") or "Friend")).strip()[:32]
        row.setdefault("since", int(time.time()))
        d[uid] = row
        _save_streamers(d)
    return {"path": "live-" + uid, "name": row["name"], "key": row["key"]}


def path_for_key(key):
    """Which MediaMTX path a stream key may publish to: the host's own key -> the cinema stream, a friend's key ->
    their stream. None for anything else."""
    key = str(key or "").strip()
    if not key or len(key) > 100:
        return None, ""
    if secrets.compare_digest(key, stream_key()):
        return LIVE_PATH, "ACE host"
    for uid, row in _load_streamers().items():
        if isinstance(row, dict) and row.get("key") and secrets.compare_digest(key, str(row["key"])):
            return "live-" + uid, row.get("name") or "Friend"
    return None, ""


def friend_name(path):
    row = _load_streamers().get(path[5:]) if FRIEND_PATH.match(path or "") else None
    return (row or {}).get("name") or "Friend"


def public_ip():
    """This PC's internet address, put in WHIP answers next to what STUN finds, so friends' OBS has somewhere to send
    the picture even if STUN comes back empty. ACE_PUBLIC_IP overrides it."""
    ip = os.environ.get("ACE_PUBLIC_IP", "").strip()
    if ip:
        return ip
    for url in ("https://api.ipify.org", "https://ipv4.icanhazip.com"):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "ACE-Cinema"}), timeout=4) as r:
                ip = r.read().decode().strip()
                if re.match(r"^\d{1,3}(\.\d{1,3}){3}$", ip):
                    return ip
        except (OSError, ValueError):
            pass
    return ""


def mediamtx_config(pub=""):
    """MediaMTX's settings: everything on this PC only, except the UDP port friends' OBS sends media to (WebRTC, found
    with STUN). OBS needs a key to publish; HLS for the games server."""
    key = stream_key()
    stun = "".join(f"\n- url: {u}" for u in STUN)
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
# Friends' OBS (WHIP through the games server) sends picture and sound to this UDP port from the internet. STUN finds
# this PC's public address; the offer/answer itself only ever goes through the games server.
webrtcLocalUDPAddress: 0.0.0.0:{WHIP_PORT}
webrtcLocalTCPAddress: ""
webrtcIPsFromInterfaces: no
webrtcAdditionalHosts: [127.0.0.1{", " + pub if pub else ""}]
webrtcICEServers2:{stun}
webrtcHandshakeTimeout: 15s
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
- user: friends              # the games server, passing friends' OBS through after it checked their own key
  pass: "{key}"
  ips: ['127.0.0.1', '::1']
  permissions:
  - action: publish
    path: '~^live-\\d{{5,25}}$'
paths:
  {LIVE_PATH}: {{}}
  '~^live-\\d{{5,25}}$': {{}}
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
    pub = public_ip()
    log(f"cinema: friends' OBS sends to {pub or '(public address unknown: STUN only)'}:{WHIP_PORT} UDP")
    with open(conf, "w", encoding="utf-8") as f:
        f.write(mediamtx_config(pub))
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
        friends = []
        if _live["configured"]:
            try:
                with urllib.request.urlopen(f"{MTX_API}/v3/paths/list", timeout=2) as r:
                    items = json.loads(r.read().decode("utf-8")).get("items") or []
                    on = any(i.get("name") == LIVE_PATH and i.get("ready") for i in items)
                    yt = any(i.get("name") == YT_PATH and i.get("ready") for i in items)
                    friends = sorted(i["name"] for i in items if FRIEND_PATH.match(str(i.get("name"))) and i.get("ready"))
            except (OSError, ValueError, urllib.error.URLError):
                on = yt = False
                friends = []
        else:
            friends = []
        _live.update(on=on, yt=yt, friends=[{"id": p, "name": friend_name(p)} for p in friends], at=time.time())
        sleep(3)


def live_status():
    streams = ([{"id": "live", "name": "ACE host"}] if _live["on"] else []) + list(_live.get("friends") or [])
    return {"on": bool(_live["on"]), "configured": bool(_live["configured"]), "yt": yt_player.public(_live["yt"]),
            "streams": streams}


# ---- Routes ---------------------------------------------------------------------------------------------------------
def register(app, log):
    ensure_folder()

    from_this_pc = local_only.from_this_pc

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

    @app.route("/api/cinema/subs/<vid>")
    def cinema_subs(vid):
        text = subtitles(vid) if re.match(r"^[0-9a-f]{16}$", vid) else None
        if text is None:
            abort(404)
        return Response(text, mimetype="text/plain; charset=utf-8", headers={"Cache-Control": "max-age=300"})

    @app.route("/api/cinema/live")
    def cinema_live():
        return jsonify(live_status())

    @app.route("/api/cinema/hls/<name>")
    def cinema_hls(name):
        """The live stream's playlists and pieces, passed through from MediaMTX."""
        return hls(LIVE_PATH, name)

    @app.route("/api/cinema/hls/<path>/<name>")
    def cinema_hls_friend(path, name):
        """A friend's live stream (path "live-<Discord id>"), the same way."""
        if not FRIEND_PATH.match(path):
            abort(404)
        return hls(path, name)

    # ---- Friends streaming with OBS (WHIP) ----
    @app.route("/api/cinema/stream/me", methods=["POST"])
    def cinema_stream_me():
        """A friend signed in with Discord asks for their own OBS settings (their key is made the first time)."""
        import discord_auth
        body = local_only.json_body()
        user = discord_auth.read_ticket(body.get("ticket"))
        if not user:
            return jsonify(error="Sign in with Discord first (or again: sign-ins last 12 hours)."), 401
        if not _live["configured"]:
            return jsonify(error="Live streaming isn't set up on the clan PC yet."), 503
        me = streamer_for(user, reset=bool(body.get("reset")))
        if not me:
            return jsonify(error="That Discord account looks odd. Sign in again."), 400
        if body.get("reset"):
            log(f"cinema: {me['name']} got a new OBS stream key")
        base = request.host_url.rstrip("/")
        if request.headers.get("Cf-Ray"):          # through the tunnel: the address people use is https
            base = base.replace("http://", "https://", 1)
        return jsonify(name=me["name"], id=me["path"], key=me["key"], server=base + "/api/cinema/whip")

    def whip_pass(method, mtx_path, body=None, extra=None):
        """Send a WHIP request on to MediaMTX as the games server's "friends" (or "obs") user, and hand its answer
        back with the Location rewritten to come through here."""
        user = "obs" if mtx_path.split("/")[0] == LIVE_PATH else "friends"
        auth = base64.b64encode(f"{user}:{stream_key()}".encode()).decode()
        headers = {"Authorization": "Basic " + auth, "User-Agent": "ACE-Cinema"}
        headers.update(extra or {})
        req = urllib.request.Request(f"{MTX_WEBRTC}/{mtx_path}", data=body, headers=headers, method=method)
        try:
            up = urllib.request.urlopen(req, timeout=20)
            status, data, h = up.status, up.read(), up.headers
        except urllib.error.HTTPError as e:
            status, data, h = e.code, e.read() or b"", e.headers
        except OSError:
            resp = jsonify(error="The clan PC's streaming program isn't answering.")
            resp.status_code = 503
            return resp
        resp = Response(data, status=status, content_type=h.get("Content-Type", "text/plain"))
        for name in ("ETag", "Accept-Patch"):
            if h.get(name):
                resp.headers[name] = h[name]
        for link in h.get_all("Link") or []:
            resp.headers.add("Link", link)
        loc = h.get("Location")
        if loc:                                   # "/live-123/whip/<session>" -> ours
            m = re.match(r"^/?([A-Za-z0-9_-]{1,40})/whip/([A-Za-z0-9_-]{1,80})$", loc)
            if m:
                resp.headers["Location"] = f"/api/cinema/whip/{m.group(1)}/{m.group(2)}"
        resp.headers["Access-Control-Expose-Headers"] = "Location, Link, ETag, Accept-Patch"
        return resp

    def whip_key():
        auth = request.headers.get("Authorization", "").strip()
        key = request.args.get("key", "")
        while auth[:7].lower() == "bearer ":       # people paste "Bearer <key>" into OBS's Bearer Token box too
            auth = key = auth[7:].strip()
        key = key.strip().strip('"\'').strip()
        m = re.search(r"pass=([A-Za-z0-9_-]+)", key)   # the host's RTMP key ("cinema?user=obs&pass=...") pasted whole
        return path_for_key(m.group(1) if m else key)

    @app.route("/api/cinema/whip", methods=["POST", "OPTIONS"])
    def cinema_whip():
        """A friend's OBS starts streaming: check their key, then pass the offer to MediaMTX for their own path."""
        if not _live["configured"]:
            return jsonify(error="Live streaming isn't set up on the clan PC yet."), 503
        if request.method == "OPTIONS":
            return whip_pass("OPTIONS", f"{LIVE_PATH}/whip")
        path, who = whip_key()
        if not path:
            auth = request.headers.get("Authorization", "")
            log(f"cinema: OBS sent a stream key that isn't one of ours (Authorization: {auth[:10]!r}..., "
                f"{len(auth)} characters; a friend's key is 35 characters and starts with 'ace')")
            return jsonify(error="That stream key isn't one of ours. Get yours from the cinema's Live tab."), 401
        if len(request.data or b"") > 64 * 1024:
            return jsonify(error="Too big."), 413
        resp = whip_pass("POST", f"{path}/whip", request.get_data(),
                         {"Content-Type": request.headers.get("Content-Type", "application/sdp")})
        if resp.status_code < 300:
            cands = re.findall(r"a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (\w+)", resp.get_data(as_text=True))
            log(f"cinema: {who} went live with OBS ({path}); this PC offered "
                + (", ".join(f"{t} {ip}:{port}" for ip, port, t in cands) or "no addresses"))
        return resp

    @app.route("/api/cinema/whip/<path>/<session>", methods=["PATCH", "DELETE"])
    def cinema_whip_session(path, session):
        """OBS adds network candidates (PATCH) or stops streaming (DELETE)."""
        mine, _ = whip_key()
        if not mine or mine != path or not re.match(r"^[A-Za-z0-9_-]{1,80}$", session):
            return jsonify(error="That isn't your stream."), 403
        extra = {"Content-Type": request.headers.get("Content-Type", "application/trickle-ice-sdpfrag")}
        if request.headers.get("If-Match"):
            extra["If-Match"] = request.headers["If-Match"]
        return whip_pass(request.method, f"{path}/whip/{session}", request.get_data() if request.method == "PATCH" else None, extra)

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
            try:
                return Response(e.read() or b"", status=e.code, content_type=e.headers.get("Content-Type", "text/plain"))
            finally:
                e.close()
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
