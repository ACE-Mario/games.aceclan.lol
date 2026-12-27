"""ACE Voice Booth (games.aceclan.lol/voicebooth): the ACE host records the voice lines the games play.

How it fits together
--------------------
* Every game that wants spoken lines keeps them in its own folder:
      <game folder>/voice/lines.json    lines written by the game's own thread: [{"id", "text", "context"}, ...]
      <game folder>/voice/howto.json    the "How to play" explainer, same format (ids start with "howto-")
      <game folder>/voice/<id>.ogg      the finished line. A game plays a line only when its file is there and stays
                                        silent otherwise (shared/voicelines.js does that for the pages).
* The booth page lists every game with a voice folder, shows one line at a time with its context, records the host's
  take in the browser (Dub Off's mic code), and sends it here as a WAV.
* Here the take is kept as it was recorded (server/saved/voicebooth/raw/<game>/<id>.wav, so it can be made again
  later) and run through ElevenLabs' voice changer with the Clammy voice, using exactly Jerry's settings (voice
  clammy1101, model eleven_multilingual_sts_v2, background noise removal off, the voice's own saved settings, peak
  raised to -1 dB). The person picked ElevenLabs for the booth (Dec 27: "use 11ai for it"). The result is written
  straight into the game's voice folder as <id>.ogg, so the games server serves it at once.
* "Publish" commits only the new or changed voice/*.ogg files and pushes them to main, so GitHub Pages
  (games.aceclan.lol) has them too. Nothing else in the folder is committed.

Who may use it: the ACE host only, the same way as games.aceclan.lol/admin: an admin token from
/signin/?admin=1 (see admin.py), sent in the request body or, for the WAV upload, in the address. On the PC itself
the page at http://localhost:5050/voicebooth/ works without signing in (see _from_pc_page).

Every program this starts (ffmpeg, git) runs hidden: CREATE_NO_WINDOW on Windows (PC rule, Dec 14).
"""
import io
import json
import os
import queue
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

from flask import Response, jsonify, request

import admin
import local_only

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(HERE)                                    # the games.aceclan.lol folder (a git checkout)
SAVE = os.path.join(HERE, "saved", "voicebooth")
RAW = os.path.join(SAVE, "raw")                                 # the host's own takes, as recorded
LOG = os.path.join(SAVE, "booth.jsonl")                         # one line per conversion and publish

# Jerry's ElevenLabs settings (G:\Discord\bot.py elevenlabs_voice_change, copied by voice_changer.py too).
VOICE_ID = "YKQjybxCO8snsj91jMuZ"                               # clammy1101
MODEL_ID = "eleven_multilingual_sts_v2"
CREDIT_FLOOR = 10000              # stop converting below this, so Jerry always has credits left (same as Voice Changer)
CREDITS_PER_SECOND = 17           # about 1,000 credits a minute of speech
KEY_FILES = [os.environ.get("ACE_ELEVENLABS_KEYS", ""), r"G:\Discord\keys.env",
             os.path.join(os.path.dirname(os.path.dirname(SITE)), "Discord", "keys.env")]
FFMPEG_PLACES = [os.environ.get("ACE_FFMPEG", ""), r"C:\Users\User\ffmpeg.exe", r"D:\VoiceClone\Applio\ffmpeg.exe"]

SKIP_TOP = {"server", "shared", "tools", "minecraft", "node_modules", "admin", "signin", "voicebooth", "sheet"}
LINE_FILES = (("howto", "How to play"), ("lines", "Game lines"))   # the order sets are shown in
GOOD_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
MAX_TAKE = 40_000_000             # bytes: about 7 minutes at 48 kHz, far more than one line needs
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

_jobs = {}                        # "game/id" -> {"state": "queued"|"working"|"error", "error": str, "at": time}
_work = queue.Queue()
_lock = threading.Lock()
_credits = {"n": None, "at": 0.0}
log = print                       # replaced by the server's log in register()


# ---- Who may use it ------------------------------------------------------------------------------
def _from_pc_page():
    """The booth page opened on the PC itself (http://localhost:5050/voicebooth/): the request comes from this
    machine, to a localhost name (so not a DNS-rebinding trick), not through the tunnel, and from the games server's
    own page. Same idea as local_only.from_this_pc, which turns away anything with an Origin."""
    host = (request.host or "").lower().rsplit(":", 1)[0]
    origin = request.headers.get("Origin") or ""
    return (request.remote_addr in ("127.0.0.1", "::1") and host in local_only.LOCAL_HOSTS
            and not request.headers.get("Cf-Ray") and not request.headers.get("Cf-Connecting-Ip")
            and re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$", origin) is not None)


def _guard(token=None):
    """(True, body) when the host is allowed in, else (False, error response)."""
    body = local_only.json_body() if token is None else {}
    if _from_pc_page():
        return True, body
    origin = request.headers.get("Origin")
    if origin is not None and (origin not in admin.srv.ALLOWED_ORIGINS or origin.endswith(".discordsays.com")):
        return False, (jsonify(error="Not from here."), 403)
    if not admin.read_token(token if token is not None else body.get("token")):
        why = "not_setup" if not admin.admin_ids() or not admin._key() else "signin"
        return False, (jsonify(error="Sign in again.", why=why), 401)
    return True, body


# ---- Finding the lines -----------------------------------------------------------------------------
def _title(folder, gid):
    """A game's name from its page title ("ACE Spin & Solve · ACE Games" -> "ACE Spin & Solve")."""
    try:
        with open(os.path.join(folder, "index.html"), encoding="utf-8", errors="replace") as f:
            m = re.search(r"<title>(.*?)</title>", f.read(6000), re.S | re.I)
        if m:
            t = re.split(r"\s+[·|–-]\s+", re.sub(r"\s+", " ", m.group(1)).strip())[0]
            return t.replace("&amp;", "&") or gid
    except OSError:
        pass
    return gid


def game_folders():
    """{game id: (folder, category)} for every folder on the site with a voice/ folder inside.
    Looks one level down (hangout/) and two levels down (party/sketch/), the same layout as shared/paths.js."""
    found = {}
    for top in sorted(os.listdir(SITE)):
        path = os.path.join(SITE, top)
        if top.startswith(".") or top in SKIP_TOP or not os.path.isdir(path):
            continue
        if os.path.isdir(os.path.join(path, "voice")):
            found[top] = (path, "")
        for sub in sorted(os.listdir(path)):
            p = os.path.join(path, sub)
            if not sub.startswith(".") and os.path.isdir(os.path.join(p, "voice")):
                found.setdefault(sub, (p, top))
    return found


def _read_lines(path):
    """The good lines of one lines.json / howto.json: dicts with an id, text and (optional) context. A broken file
    gives an error string instead, so the booth can say which file to fix."""
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return None, None
    except (OSError, ValueError) as e:
        return [], f"{os.path.basename(path)} can't be read: {e}"
    if isinstance(data, dict):                     # also allow {"lines": [...]}
        data = data.get("lines", [])
    out = []
    for ln in data if isinstance(data, list) else []:
        if isinstance(ln, dict) and GOOD_ID.match(str(ln.get("id", ""))) and str(ln.get("text", "")).strip():
            extra = {k: v for k, v in ln.items() if k not in ("id", "text", "context") and isinstance(v, (str, int, float))}
            out.append({"id": str(ln["id"]), "text": str(ln["text"]), "context": str(ln.get("context", "")), "extra": extra})
    return out, None


def _git(*args, timeout=60):
    """Runs git in the site folder, hidden. (returncode, output)."""
    try:
        p = subprocess.run(["git", *args], cwd=SITE, capture_output=True, text=True, timeout=timeout,
                           creationflags=NO_WINDOW, encoding="utf-8", errors="replace")
        return p.returncode, (p.stdout + p.stderr).strip()
    except (OSError, subprocess.TimeoutExpired) as e:
        return 1, str(e)


def _unpublished():
    """Voice files on disk that main doesn't have yet (new or changed), as site-relative paths with / slashes."""
    code, out = _git("status", "--porcelain", "--untracked-files=all", "--", ":(glob)**/voice/*.ogg")
    if code:
        return None
    files = []
    for line in out.splitlines():
        path = line[3:].strip().strip('"')
        if path.endswith(".ogg") and line[:2] != " D":
            files.append(path)
    return files


def catalogue():
    """Everything the booth page shows: every game, its line sets and each line's state."""
    pending = _unpublished()
    waiting = set(pending or [])
    games = []
    for gid, (folder, cat) in sorted(game_folders().items()):
        sets, errors = [], []
        for name, label in LINE_FILES:
            lines, err = _read_lines(os.path.join(folder, "voice", name + ".json"))
            if err:
                errors.append(err)
            if not lines:
                continue
            for ln in lines:
                rel = os.path.relpath(os.path.join(folder, "voice", ln["id"] + ".ogg"), SITE).replace(os.sep, "/")
                with _lock:
                    job = dict(_jobs.get(f"{gid}/{ln['id']}", {}))
                has = os.path.exists(os.path.join(SITE, rel))
                ln["state"] = (job.get("state") if job.get("state") in ("queued", "working")
                               else "error" if job.get("state") == "error"
                               else ("waiting" if rel in waiting else "live") if has else "")
                if job.get("error"):
                    ln["error"] = job["error"]
                ln["raw"] = os.path.exists(os.path.join(RAW, gid, ln["id"] + ".wav"))
            sets.append({"name": name, "label": label, "lines": lines})
        if sets or errors:
            games.append({"id": gid, "name": _title(folder, gid), "cat": cat,
                          "path": "/" + os.path.relpath(folder, SITE).replace(os.sep, "/") + "/",
                          "sets": sets, "errors": errors})
    return {"games": games, "unpublished": len(pending) if pending is not None else None,
            "credits": _credits_left(), "ready": {"key": bool(_api_key()), "ffmpeg": bool(_ffmpeg())}}


def _find_line(gid, lid):
    """(folder, line) for a real game and line id, else (None, None). Ids only ever come from the files."""
    folder = game_folders().get(str(gid), (None,))[0]
    if not folder or not GOOD_ID.match(str(lid)):
        return None, None
    for name, _ in LINE_FILES:
        lines, _ = _read_lines(os.path.join(folder, "voice", name + ".json"))
        for ln in lines or []:
            if ln["id"] == lid:
                return folder, ln
    return None, None


# ---- ElevenLabs and ffmpeg -------------------------------------------------------------------------
def _api_key():
    key = os.environ.get("ELEVENLABS_API_KEY", "")
    for path in KEY_FILES:
        if key or not path:
            continue
        try:
            with open(path, encoding="utf-8") as f:
                for ln in f:
                    if ln.strip().startswith("ELEVENLABS_API_KEY="):
                        key = ln.split("=", 1)[1].strip().strip('"').strip("'")
        except OSError:
            pass
    return key


def _credits_left(fresh=False):
    """ElevenLabs credits left this month (asked at most once a minute), or None when it can't be asked."""
    if not fresh and time.time() - _credits["at"] < 60:
        return _credits["n"]
    key = _api_key()
    if not key:
        return None
    try:
        req = urllib.request.Request("https://api.elevenlabs.io/v1/user/subscription", headers={"xi-api-key": key})
        with urllib.request.urlopen(req, timeout=15) as r:
            d = json.loads(r.read().decode())
        _credits.update(n=int(d.get("character_limit", 0)) - int(d.get("character_count", 0)), at=time.time())
    except (OSError, ValueError):
        _credits["at"] = time.time()
    return _credits["n"]


def _ffmpeg():
    for p in [shutil.which("ffmpeg"), *FFMPEG_PLACES]:
        if p and os.path.exists(p):
            return p
    return None


def _run(cmd, timeout=180):
    p = subprocess.run(cmd, capture_output=True, timeout=timeout, creationflags=NO_WINDOW)
    return p.returncode, p.stderr.decode("utf-8", "replace")


def _voice_change(wav_bytes):
    """One piece of the take through ElevenLabs' voice changer with Jerry's settings: mp3 bytes back."""
    boundary = "----booth" + uuid.uuid4().hex
    fields = {"model_id": MODEL_ID, "remove_background_noise": "false"}
    body = bytearray()
    for k, v in fields.items():
        body += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="take.wav"\r\n'
             f'Content-Type: audio/wav\r\n\r\n').encode() + wav_bytes + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(f"https://api.elevenlabs.io/v1/speech-to-speech/{VOICE_ID}", data=bytes(body),
                                 method="POST", headers={"xi-api-key": _api_key(),
                                                         "Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"ElevenLabs said {e.code}: {detail}") from None


def _wav_split(path, cuts):
    """Splits a 16-bit mono WAV at the given sample numbers (the page picks quiet moments) into WAV bytes, because
    the voice changer works best on pieces under a minute."""
    import wave  # noqa: E401  (only needed here)
    with wave.open(path, "rb") as w:
        rate, n, frames = w.getframerate(), w.getnframes(), w.readframes(w.getnframes())
    width = 2
    points = [0] + sorted(c for c in cuts if 0 < c < n) + [n]
    pieces = []
    for a, b in zip(points, points[1:]):
        if b - a < rate * 0.1:
            continue
        buf = io.BytesIO()
        with wave.open(buf, "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(width)
            out.setframerate(rate)
            out.writeframes(frames[a * width:b * width])
        pieces.append(buf.getvalue())
    return pieces, n / rate


def convert(gid, lid, cuts):
    """Turns the saved take into the Clammy line: ElevenLabs piece by piece, then one ogg (Opus) with its loudest
    point raised to -1 dB, like Jerry does. Written next to the game's lines."""
    folder, line = _find_line(gid, lid)
    if not folder:
        raise RuntimeError("That line isn't in the game's lines any more.")
    ffmpeg = _ffmpeg()
    if not ffmpeg:
        raise RuntimeError("ffmpeg wasn't found on the PC (looked for C:\\Users\\User\\ffmpeg.exe).")
    if not _api_key():
        raise RuntimeError("No ElevenLabs key: Jerry's G:\\Discord\\keys.env wasn't found.")
    raw = os.path.join(RAW, gid, lid + ".wav")
    pieces, seconds = _wav_split(raw, cuts)
    if not pieces:
        raise RuntimeError("The take is empty.")
    left = _credits_left(fresh=True)
    if left is not None and left - seconds * CREDITS_PER_SECOND < CREDIT_FLOOR:
        raise RuntimeError(f"ElevenLabs has {left:,} credits left; the booth stops at {CREDIT_FLOOR:,} so Jerry keeps some.")
    tmp = tempfile.mkdtemp(prefix="voicebooth-")
    try:
        names = []
        for i, piece in enumerate(pieces):
            mp3 = os.path.join(tmp, f"part{i}.mp3")
            with open(mp3, "wb") as f:
                f.write(_voice_change(piece))
            names.append(mp3)
        listing = os.path.join(tmp, "parts.txt")
        with open(listing, "w", encoding="utf-8") as f:
            f.writelines(f"file '{n.replace(os.sep, '/')}'\n" for n in names)
        joined = os.path.join(tmp, "joined.wav")
        code, err = _run([ffmpeg, "-hide_banner", "-y", "-f", "concat", "-safe", "0", "-i", listing,
                          "-ac", "1", "-ar", "48000", joined])
        if code:
            raise RuntimeError("ffmpeg couldn't join the pieces: " + err[-300:])
        code, err = _run([ffmpeg, "-hide_banner", "-i", joined, "-af", "volumedetect", "-f", "null", "-"])
        m = re.search(r"max_volume:\s*(-?[\d.]+) dB", err)
        gain = min(40.0, -1.0 - float(m.group(1))) if m else 0.0          # peak to -1 dB
        out_dir = os.path.join(folder, "voice")
        final = os.path.join(out_dir, lid + ".ogg")
        part = os.path.join(tmp, "line.ogg")
        for codec in (["-c:a", "libopus", "-b:a", "64k"], ["-c:a", "libvorbis", "-q:a", "5"],
                      ["-c:a", "vorbis", "-strict", "-2"]):           # whichever this ffmpeg build has
            code, err = _run([ffmpeg, "-hide_banner", "-y", "-i", joined, "-af", f"volume={gain:.2f}dB",
                              *codec, part])
            if not code:
                break
        if code:
            raise RuntimeError("ffmpeg couldn't make the ogg: " + err[-300:])
        os.makedirs(out_dir, exist_ok=True)
        shutil.copyfile(part, final + ".part")                           # the temp folder may be on another drive,
        os.replace(final + ".part", final)                                # and a retake replaces the old file in one go
        _credits["at"] = 0                                                # ask again next time
        _note({"op": "convert", "game": gid, "line": lid, "seconds": round(seconds, 1), "pieces": len(pieces)})
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _note(entry):
    try:
        os.makedirs(SAVE, exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps({"at": time.strftime("%Y-%m-%d %H:%M:%S"), **entry}) + "\n")
    except OSError:
        pass


def _worker():
    """Converts takes one at a time, in the order they were kept."""
    while True:
        gid, lid, cuts = _work.get()
        key = f"{gid}/{lid}"
        with _lock:
            _jobs[key] = {"state": "working", "at": time.time()}
        try:
            convert(gid, lid, cuts)
            with _lock:
                _jobs.pop(key, None)
        except Exception as e:                                            # shown on the line in the booth
            log(f"voice booth: {key} failed: {e!r}")
            with _lock:
                _jobs[key] = {"state": "error", "error": str(e)[:400], "at": time.time()}


def _queue(gid, lid, cuts):
    with _lock:
        _jobs[f"{gid}/{lid}"] = {"state": "queued", "at": time.time()}
    _work.put((gid, lid, cuts))


# ---- Publishing ------------------------------------------------------------------------------------
_publish_lock = threading.Lock()


def publish():
    """Commits the new or changed voice files (and nothing else) and pushes them to main."""
    if not _publish_lock.acquire(blocking=False):
        return {"error": "Already publishing."}
    try:
        files = _unpublished()
        if files is None:
            return {"error": "git didn't answer in the games folder."}
        if not files:
            return {"ok": True, "count": 0}
        code, branch = _git("rev-parse", "--abbrev-ref", "HEAD")
        if code or branch.strip() != "main":
            return {"error": f"The games folder is on '{branch.strip()}', not main, so nothing was pushed."}
        games = sorted({f.split("/voice/")[0].rsplit("/", 1)[-1] for f in files})
        msg = (f"Voice lines: {len(files)} line{'s' if len(files) != 1 else ''} for {', '.join(games[:6])}"
               f"{' and more' if len(games) > 6 else ''}\n\nRecorded in the ACE Voice Booth (games.aceclan.lol/voicebooth).")
        for attempt in range(3):                       # the auto deploy may be pulling at the same moment
            code, out = _git("add", "--", *files)
            if not code:
                code, out = _git("commit", "-m", msg, "--", *files)
            if not code or "nothing to commit" in out:
                break
            time.sleep(2)
        if code and "nothing to commit" not in out:
            return {"error": "git commit failed: " + out[-300:]}
        code, out = _git("push", "origin", "HEAD:main", timeout=120)
        if code:                                       # someone else pushed first: take their work, then push again
            code, out = _git("pull", "--rebase", "--autostash", "origin", "main", timeout=120)
            if not code:
                code, out = _git("push", "origin", "HEAD:main", timeout=120)
        if code:
            return {"error": "git push failed (the lines are committed on the PC and go up with the next push): " + out[-300:]}
        _note({"op": "publish", "files": len(files), "games": games})
        return {"ok": True, "count": len(files)}
    finally:
        _publish_lock.release()


# ---- Routes ----------------------------------------------------------------------------------------
def register(app, server_log):
    global log
    log = server_log
    threading.Thread(target=_worker, name="voicebooth", daemon=True).start()

    @app.route("/api/voicebooth/list", methods=["POST"])
    def booth_list():
        ok, body = _guard()
        if not ok:
            return body
        return jsonify(catalogue())

    @app.route("/api/voicebooth/take", methods=["POST"])
    def booth_take():
        """A take as a 16-bit mono WAV (sent as text/plain so there's no CORS preflight). The address carries the
        game, line, token and the quiet moments to cut it at (cuts=123,456 in samples)."""
        ok, err = _guard(token=str(request.args.get("t", "")))
        if not ok:
            return err
        gid, lid = str(request.args.get("game", "")), str(request.args.get("line", ""))
        folder, line = _find_line(gid, lid)
        if not folder:
            return jsonify(error="That line isn't in the game's lines."), 404
        if (request.content_length or 0) > MAX_TAKE:
            return jsonify(error="That take is too long."), 413
        data = request.get_data(cache=False)
        if len(data) > MAX_TAKE or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
            return jsonify(error="That isn't a WAV take."), 400
        cuts = [int(c) for c in str(request.args.get("cuts", "")).split(",") if c.isdigit()][:40]
        os.makedirs(os.path.join(RAW, gid), exist_ok=True)
        with open(os.path.join(RAW, gid, lid + ".wav"), "wb") as f:
            f.write(data)
        with open(os.path.join(RAW, gid, lid + ".cuts"), "w", encoding="utf-8") as f:
            f.write(",".join(map(str, cuts)))
        _queue(gid, lid, cuts)
        return jsonify(ok=True, state="queued")

    @app.route("/api/voicebooth/redo", methods=["POST"])
    def booth_redo():
        """Makes the Clammy version again from the saved take (after an ElevenLabs hiccup, say)."""
        ok, body = _guard()
        if not ok:
            return body
        gid, lid = str(body.get("game", "")), str(body.get("line", ""))
        folder, _ = _find_line(gid, lid)
        raw = os.path.join(RAW, gid, lid + ".wav")
        if not folder or not os.path.exists(raw):
            return jsonify(error="There's no saved take for that line."), 404
        try:
            with open(raw[:-4] + ".cuts", encoding="utf-8") as f:
                cuts = [int(c) for c in f.read().split(",") if c.isdigit()]
        except OSError:
            cuts = []
        _queue(gid, lid, cuts)
        return jsonify(ok=True, state="queued")

    @app.route("/api/voicebooth/audio", methods=["POST"])
    def booth_audio():
        """The host's own take (kind "raw") or the finished Clammy line (kind "clammy"), for playing back."""
        ok, body = _guard()
        if not ok:
            return body
        gid, lid = str(body.get("game", "")), str(body.get("line", ""))
        folder, _ = _find_line(gid, lid)
        if not folder:
            return jsonify(error="No such line."), 404
        path = (os.path.join(RAW, gid, lid + ".wav") if body.get("kind") == "raw"
                else os.path.join(folder, "voice", lid + ".ogg"))
        if not os.path.exists(path):
            return jsonify(error="Not recorded yet."), 404
        with open(path, "rb") as f:
            data = f.read()
        return Response(data, mimetype="audio/wav" if path.endswith(".wav") else "audio/ogg",
                        headers={"Cache-Control": "no-store"})

    @app.route("/api/voicebooth/publish", methods=["POST"])
    def booth_publish():
        ok, body = _guard()
        if not ok:
            return body
        out = publish()
        return jsonify(out), (400 if out.get("error") else 200)
