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
* AI voice (Dec 27 evening the person switched: "use ai for all of the voices"): instead of a mic take, a line can be
  made straight from its text with ElevenLabs text to speech (model eleven_v3 by default, with [tags] like [shouts]
  or [laughs] for the delivery). The voice id is a setting kept on the PC only (server/saved/voicebooth/settings.json
  or ELEVENLABS_BOOTH_VOICE in keys.env), never in the repo. What the voice actually says can differ from the caption:
  <game folder>/voice/say.json = {"<id>": "the spoken text, with [tags]"}; games never read it, so the captions
  stay clean. Nothing spends credits until the host presses Make (one line) or Make all (a whole game, with the
  cost shown first).
* Every finished line, mic or AI, goes through the same last step: loudness evened out to one level for all games
  (EBU R128, -16 LUFS, true peak -1.5 dB, two passes so it's a plain volume change), then Opus .ogg.
* <game folder>/voice/made.json = {"<id>": {"text": hash, "say": hash, "how": "ai"|"mic", "at": date}}: what each
  .ogg was made from. When a game's thread rewrites a line later, the booth sees the hash no longer matches and
  marks the line "changed since it was made" so it gets made again.
* Each time a line is made again, the old .ogg is kept in server/saved/voicebooth/versions/<game>/<id>/ (newest 6),
  so an earlier version can be put back from the booth.
* "Publish" commits only the new or changed voice/*.ogg, voice/say.json and voice/made.json files and pushes them
  to main, so GitHub Pages (games.aceclan.lol) has them too. Nothing else in the folder is committed.

Who may use it: the ACE host only, the same way as games.aceclan.lol/admin: an admin token from
/signin/?admin=1 (see admin.py), sent in the request body or, for the WAV upload, in the address. On the PC itself
the page at http://localhost:5050/voicebooth/ works without signing in (see _from_pc_page).

Every program this starts (ffmpeg, git) runs hidden: CREATE_NO_WINDOW on Windows (PC rule, Dec 14).
"""
import hashlib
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
VERSIONS = os.path.join(SAVE, "versions")                       # older .ogg of each line, newest KEEP_VERSIONS
SETTINGS = os.path.join(SAVE, "settings.json")                  # AI voice settings (voice id stays on the PC)
KEEP_VERSIONS = 6

# Jerry's ElevenLabs settings (G:\Discord\bot.py elevenlabs_voice_change, copied by voice_changer.py too).
VOICE_ID = "YKQjybxCO8snsj91jMuZ"                               # clammy1101
MODEL_ID = "eleven_multilingual_sts_v2"
CREDIT_FLOOR = 10000              # stop converting below this, so Jerry always has credits left (same as Voice Changer)
CREDITS_PER_SECOND = 17           # voice changer: about 1,000 credits a minute of speech
CREDITS_PER_CHAR = 1.0            # text to speech: about one credit a character (eleven_v3 on the person's plan)

# AI voice (text to speech). The models the booth offers; eleven_v3 is the one the person picked (Dec 27).
TTS_MODELS = {"eleven_v3": "Eleven v3 (tags, most expressive)", "eleven_v4": "Eleven v4 (newer, test first)",
              "eleven_multilingual_v2": "Multilingual v2 (steady, no tags)"}
# v3 only takes these three stability values (ElevenLabs calls them Creative / Natural / Robust).
STABILITY = {0.0: "Creative", 0.5: "Natural", 1.0: "Robust"}
TTS_DEFAULTS = {"mode": "ai", "voice_id": "", "model": "eleven_v3", "stability": 0.5}
TTS_PAD = 0.4                     # seconds of quiet added after an AI line (v3 sometimes clips the last word)
GOOD_VOICE = re.compile(r"^[A-Za-z0-9]{10,40}$")
TRAILING_TAGS = re.compile(r"(\s*\[[^\[\]]{1,40}\])+\s*$")   # "...the jury. [laughs]" -> the [laughs] goes
LOUD = {"I": -16.0, "TP": -1.5, "LRA": 11.0}                    # one loudness for every game's lines
KEY_FILES = [os.environ.get("ACE_ELEVENLABS_KEYS", ""), r"G:\Discord\keys.env",
             os.path.join(os.path.dirname(os.path.dirname(SITE)), "Discord", "keys.env")]
FFMPEG_PLACES = [os.environ.get("ACE_FFMPEG", ""), r"C:\Users\User\ffmpeg.exe", r"D:\VoiceClone\Applio\ffmpeg.exe"]

# Not game folders. (sheet/ used to be here too, which hid the character sheet's own voice lines: it has a voice/.)
SKIP_TOP = {"server", "shared", "tools", "minecraft", "node_modules", "admin", "signin", "voicebooth"}
LINE_FILES = (("howto", "How to play"), ("lines", "Game lines"))   # the order sets are shown in
GOOD_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")
MAX_TAKE = 40_000_000             # bytes: about 7 minutes at 48 kHz, far more than one line needs
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

_jobs = {}                        # "game/id" -> {"state": "queued"|"working"|"error", "error": str, "at": time,
#                                                 "warn": str (made, but worth a listen)}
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


# ---- Small files next to the lines: say.json, made.json, and the booth's own settings ---------------------------
def text_hash(text):
    """Short fingerprint of a line's text, to notice when a game's thread rewrites a line after it was made."""
    return hashlib.sha1(re.sub(r"\s+", " ", str(text)).strip().encode("utf-8")).hexdigest()[:10]


def _read_map(path):
    """A {id: value} JSON file, or {} when it's missing or broken (a broken one is never fatal here)."""
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_map(path, data):
    """Writes a {id: value} file sorted and indented, so git diffs stay small and readable. Empty = file removed."""
    if not data:
        if os.path.exists(path):
            os.remove(path)
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "w", encoding="utf-8", newline="\n") as f:
        json.dump(dict(sorted(data.items())), f, indent=1, ensure_ascii=False)
        f.write("\n")
    os.replace(path + ".part", path)


_files_lock = threading.Lock()    # say.json / made.json are read-modify-write from the worker and the routes


def _update_map(path, lid, value):
    """Sets (or with value None removes) one id in a say.json / made.json."""
    with _files_lock:
        d = _read_map(path)
        if value is None:
            d.pop(lid, None)
        else:
            d[lid] = value
        _write_map(path, d)


def spoken(line, say):
    """What the AI voice should read for a line: the host's direction from say.json, else the caption itself."""
    return (say.get(line["id"]) or line["text"]).strip()


def clean_for_tts(text):
    """Text as sent to ElevenLabs: no tag at the very end (v3 clipped the word before a closing tag, Dec 27) and
    tidy spaces. Raises when nothing but tags is left."""
    t = TRAILING_TAGS.sub("", re.sub(r"[ \t]+", " ", str(text))).strip()
    if not re.sub(r"\[[^\[\]]*\]", "", t).strip():
        raise RuntimeError("There's nothing to say once the [tags] are taken out.")
    return t


def settings():
    """The AI voice settings: settings.json on the PC, then ELEVENLABS_BOOTH_VOICE from keys.env for the voice."""
    s = dict(TTS_DEFAULTS)
    s.update({k: v for k, v in _read_map(SETTINGS).items() if k in TTS_DEFAULTS})
    if not s["voice_id"]:
        s["voice_id"] = _key_value("ELEVENLABS_BOOTH_VOICE")
    if s["model"] not in TTS_MODELS:
        s["model"] = TTS_DEFAULTS["model"]
    try:
        s["stability"] = min(STABILITY, key=lambda v: abs(v - float(s["stability"])))
    except (TypeError, ValueError):
        s["stability"] = TTS_DEFAULTS["stability"]
    if s["mode"] not in ("ai", "mic"):
        s["mode"] = "ai"
    return s


def save_settings(changes):
    """Saves the settings the booth page changed (only known keys, checked). Returns the new settings or raises."""
    cur = _read_map(SETTINGS)
    if "voice_id" in changes:
        v = str(changes["voice_id"]).strip()
        if v and not GOOD_VOICE.match(v):
            raise ValueError("That doesn't look like an ElevenLabs voice id (letters and numbers, from the voice's page).")
        cur["voice_id"] = v
    if "model" in changes:
        if changes["model"] not in TTS_MODELS:
            raise ValueError("Unknown model.")
        cur["model"] = changes["model"]
    if "stability" in changes:
        cur["stability"] = float(changes["stability"])
    if "mode" in changes:
        cur["mode"] = "mic" if changes["mode"] == "mic" else "ai"
    os.makedirs(SAVE, exist_ok=True)
    _write_map(SETTINGS, cur)
    return settings()


def public_settings():
    """Settings for the page: the voice id itself never leaves the PC, only whether it's set and its last 4."""
    s = settings()
    return {"mode": s["mode"], "model": s["model"], "stability": s["stability"], "voice_set": bool(s["voice_id"]),
            "voice_end": s["voice_id"][-4:] if s["voice_id"] else "", "models": TTS_MODELS,
            "stabilities": {str(k): v for k, v in STABILITY.items()}}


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


# What Publish may commit: the finished lines and the booth's own two notes files. Never lines.json/howto.json
# (those belong to each game's thread) or anything else.
PUBLISHED = (":(glob)**/voice/*.ogg", ":(glob)**/voice/say.json", ":(glob)**/voice/made.json")


def _unpublished():
    """Voice files on disk that main doesn't have yet (new or changed), as site-relative paths with / slashes."""
    code, out = _git("status", "--porcelain", "--untracked-files=all", "--", *PUBLISHED)
    if code:
        return None
    files = []
    for line in out.splitlines():
        path = line[3:].strip().strip('"')
        if line[:2] != " D" and (path.endswith(".ogg") or path.endswith(("/say.json", "/made.json"))):
            files.append(path)
    return files


def unpublished_lines(files):
    """How many of the unpublished files are lines (.ogg), for the Publish button."""
    return sum(1 for f in files if f.endswith(".ogg"))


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
            say = _read_map(os.path.join(folder, "voice", "say.json"))
            made = _read_map(os.path.join(folder, "voice", "made.json"))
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
                if job.get("warn"):
                    ln["warn"] = job["warn"]
                ln["raw"] = os.path.exists(os.path.join(RAW, gid, ln["id"] + ".wav"))
                if say.get(ln["id"]):
                    ln["say"] = str(say[ln["id"]])
                ln["chars"] = len(spoken(ln, say))
                m = made.get(ln["id"])
                if isinstance(m, dict) and has:
                    ln["made"] = {k: m.get(k) for k in ("how", "at", "model")}
                    # Changed since it was made: the caption was rewritten, or (AI lines) the direction was.
                    ln["stale"] = (m.get("text") != text_hash(ln["text"]) or
                                   (m.get("how") == "ai" and m.get("say") != text_hash(spoken(ln, say))))
                ln["versions"] = len(_versions(gid, ln["id"]))
            sets.append({"name": name, "label": label, "lines": lines})
        if sets or errors:
            games.append({"id": gid, "name": _title(folder, gid), "cat": cat,
                          "path": "/" + os.path.relpath(folder, SITE).replace(os.sep, "/") + "/",
                          "sets": sets, "errors": errors})
    with _lock:
        busy = sum(1 for j in _jobs.values() if j.get("state") in ("queued", "working"))
    return {"games": games, "unpublished": unpublished_lines(pending) if pending is not None else None,
            "unpublished_files": len(pending) if pending is not None else None,
            "credits": _credits_left(), "busy": busy, "settings": public_settings(),
            "credits_per_char": CREDITS_PER_CHAR,
            "ready": {"key": bool(_api_key()), "ffmpeg": bool(_ffmpeg()), "voice": bool(settings()["voice_id"])}}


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
def _key_value(name):
    """NAME=value from the environment or Jerry's keys.env (first file that has it)."""
    val = os.environ.get(name, "")
    for path in KEY_FILES:
        if val or not path:
            continue
        try:
            with open(path, encoding="utf-8") as f:
                for ln in f:
                    if ln.strip().startswith(name + "="):
                        val = ln.split("=", 1)[1].strip().strip('"').strip("'")
        except OSError:
            pass
    return val


def _api_key():
    return _key_value("ELEVENLABS_API_KEY")


def _credits_left(fresh=False):
    """ElevenLabs credits left this month (asked at most once a minute), or None when it can't be asked.
    Without fresh=True it never waits: an old number is answered at once and a new one is asked for in the
    background (the list used to wait up to 15 s for ElevenLabs whenever the internet was slow)."""
    if not fresh:
        if time.time() - _credits["at"] >= 60 and not _credits.get("asking"):
            _credits.update(asking=True, at=time.time())
            threading.Thread(target=lambda: (_credits_left(fresh=True), _credits.update(asking=False)),
                             daemon=True).start()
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


def _text_to_speech(text, sett):
    """One line through ElevenLabs text to speech with the booth's AI voice settings: mp3 bytes back."""
    body = {"text": text, "model_id": sett["model"], "voice_settings": {"stability": sett["stability"]}}
    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{sett['voice_id']}?output_format=mp3_44100_128",
        data=json.dumps(body).encode("utf-8"), method="POST",
        headers={"xi-api-key": _api_key(), "Content-Type": "application/json", "Accept": "audio/mpeg"})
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
    """Turns the saved take into the Clammy line: ElevenLabs' voice changer piece by piece, joined, then the shared
    last step (_finish: even loudness, Opus .ogg next to the game's lines). Until Dec 29 this only raised the peak
    to -1 dB like Jerry does, which left lines from different games up to 5 LU apart in loudness."""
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
        _finish(ffmpeg, joined, gid, folder, line, {"how": "mic"}, pad=0)
        _credits["at"] = 0                                                # ask again next time
        _note({"op": "convert", "game": gid, "line": lid, "seconds": round(seconds, 1), "pieces": len(pieces)})
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _loudnorm(ffmpeg, src):
    """The loudnorm filter for one file, measured first (two passes), so the change is one steady volume shift
    rather than a pumping compressor. Short or odd files fall back to the one-pass filter."""
    base = f"I={LOUD['I']}:TP={LOUD['TP']}:LRA={LOUD['LRA']}"
    code, err = _run([ffmpeg, "-hide_banner", "-i", src, "-af", f"loudnorm={base}:print_format=json", "-f", "null", "-"])
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err)
    try:
        d = json.loads(m.group(0))
        if float(d["input_i"]) < -70:                                     # silence: nothing to measure
            raise ValueError
        return (f"loudnorm={base}:measured_I={d['input_i']}:measured_TP={d['input_tp']}:"
                f"measured_LRA={d['input_lra']}:measured_thresh={d['input_thresh']}:offset={d['target_offset']}:linear=true")
    except (AttributeError, KeyError, TypeError, ValueError):
        return f"loudnorm={base}"


def _finish(ffmpeg, src, gid, folder, line, meta, pad=0.0):
    """The last step for every line, mic or AI: even loudness, optional quiet at the end, Opus .ogg written over
    the game's voice/<id>.ogg in one go (the old one kept as a version first), and made.json updated."""
    lid = line["id"]
    tmp = tempfile.mkdtemp(prefix="voicebooth-fin-")
    try:
        chain = _loudnorm(ffmpeg, src) + (f",apad=pad_dur={pad}" if pad else "")
        part = os.path.join(tmp, "line.ogg")
        code, err = 1, ""
        for codec in (["-c:a", "libopus", "-b:a", "64k"], ["-c:a", "libvorbis", "-q:a", "5"],
                      ["-c:a", "vorbis", "-strict", "-2"]):           # whichever this ffmpeg build has
            code, err = _run([ffmpeg, "-hide_banner", "-y", "-i", src, "-af", chain, "-ac", "1", "-ar", "48000",
                              *codec, part])
            if not code:
                break
        if code:
            raise RuntimeError("ffmpeg couldn't make the ogg: " + err[-300:])
        out_dir = os.path.join(folder, "voice")
        final = os.path.join(out_dir, lid + ".ogg")
        os.makedirs(out_dir, exist_ok=True)
        _keep_version(gid, folder, lid)
        shutil.copyfile(part, final + ".part")                           # the temp folder may be on another drive,
        os.replace(final + ".part", final)                                # and a retake replaces the old file in one go
        _update_map(os.path.join(out_dir, "made.json"), lid,
                    {"text": text_hash(line["text"]), "at": time.strftime("%Y-%m-%d %H:%M"), **meta})
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def seconds_of(ffmpeg, path):
    """Length of an audio file in seconds (ffmpeg prints it while reading), or 0."""
    code, err = _run([ffmpeg, "-hide_banner", "-i", path, "-f", "null", "-"])
    t = re.findall(r"time=(\d+):(\d+):([\d.]+)", err)
    return int(t[-1][0]) * 3600 + int(t[-1][1]) * 60 + float(t[-1][2]) if t else 0.0


def convert_ai(gid, lid):
    """Makes one line with the AI voice (text to speech) and saves it like a mic line. Returns a warning to show
    when the result may be cut short (much shorter than the words need), else ""."""
    folder, line = _find_line(gid, lid)
    if not folder:
        raise RuntimeError("That line isn't in the game's lines any more.")
    ffmpeg = _ffmpeg()
    if not ffmpeg:
        raise RuntimeError("ffmpeg wasn't found on the PC (looked for C:\\Users\\User\\ffmpeg.exe).")
    if not _api_key():
        raise RuntimeError("No ElevenLabs key: Jerry's G:\\Discord\\keys.env wasn't found.")
    sett = settings()
    if not sett["voice_id"]:
        raise RuntimeError("No AI voice picked yet: open Voice settings and paste the voice id.")
    say_text = spoken(line, _read_map(os.path.join(folder, "voice", "say.json")))
    text = clean_for_tts(say_text)
    left = _credits_left(fresh=True)
    if left is not None and left - len(text) * CREDITS_PER_CHAR < CREDIT_FLOOR:
        raise RuntimeError(f"ElevenLabs has {left:,} credits left; the booth stops at {CREDIT_FLOOR:,} so Jerry keeps some.")
    tmp = tempfile.mkdtemp(prefix="voicebooth-ai-")
    try:
        mp3 = os.path.join(tmp, "tts.mp3")
        with open(mp3, "wb") as f:
            f.write(_text_to_speech(text, sett))
        _finish(ffmpeg, mp3, gid, folder, line, {"how": "ai", "say": text_hash(say_text), "model": sett["model"]},
                pad=TTS_PAD)
        _credits["at"] = 0
        # Words without the tags, at a brisk ~16 characters a second: far shorter than half that = probably cut.
        words = re.sub(r"\[[^\[\]]*\]", "", text)
        got = seconds_of(ffmpeg, os.path.join(folder, "voice", lid + ".ogg")) - TTS_PAD
        _note({"op": "ai", "game": gid, "line": lid, "chars": len(text), "seconds": round(got, 1), "model": sett["model"]})
        if len(words) > 40 and got < len(words) / 16 * 0.5:
            return "This came out much shorter than the words need. Listen: it may be cut off (Try again)."
        return ""
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---- Older versions of a line --------------------------------------------------------------------------------
def _versions(gid, lid):
    """Saved older versions of a line, newest first: [{"v": stamp, "at": "2026-12-29 18:04", "how": ...}]."""
    d = os.path.join(VERSIONS, gid, lid)
    try:
        names = sorted((n for n in os.listdir(d) if n.endswith(".ogg")), reverse=True)
    except OSError:
        return []
    out = []
    for n in names:
        meta = _read_map(os.path.join(d, n[:-4] + ".json"))
        v = n[:-4]
        out.append({"v": v, "at": f"{v[:4]}-{v[4:6]}-{v[6:8]} {v[9:11]}:{v[11:13]}", "how": meta.get("how", "")})
    return out


def _keep_version(gid, folder, lid):
    """Before a line's .ogg is replaced: copy it (and what made.json said about it) into versions/, keep 6."""
    final = os.path.join(folder, "voice", lid + ".ogg")
    if not os.path.exists(final):
        return
    d = os.path.join(VERSIONS, gid, lid)
    os.makedirs(d, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    while os.path.exists(os.path.join(d, stamp + ".ogg")):           # two in the same second
        stamp += "x"
    shutil.copyfile(final, os.path.join(d, stamp + ".ogg"))
    meta = _read_map(os.path.join(folder, "voice", "made.json")).get(lid)
    if isinstance(meta, dict):
        with open(os.path.join(d, stamp + ".json"), "w", encoding="utf-8") as f:
            json.dump(meta, f)
    for old in _versions(gid, lid)[KEEP_VERSIONS:]:
        for ext in (".ogg", ".json"):
            try:
                os.remove(os.path.join(d, old["v"] + ext))
            except OSError:
                pass


def restore_version(gid, lid, v):
    """Puts an older version back as the line (the current one becomes a version itself, so it's undoable)."""
    folder, line = _find_line(gid, lid)
    if not folder or not re.match(r"^\d{8}-\d{6}x*$", str(v)):
        raise ValueError("No such version.")
    src = os.path.join(VERSIONS, gid, lid, v + ".ogg")
    if not os.path.exists(src):
        raise ValueError("That version is gone.")
    meta = _read_map(src[:-4] + ".json")
    tmp = src + ".restoring"
    shutil.copyfile(src, tmp)                                         # _keep_version may prune src itself
    _keep_version(gid, folder, lid)
    final = os.path.join(folder, "voice", lid + ".ogg")
    os.replace(tmp, final + ".part")
    os.replace(final + ".part", final)
    made = os.path.join(folder, "voice", "made.json")
    _update_map(made, lid, meta or None)
    _note({"op": "restore", "game": gid, "line": lid, "version": v})


def _note(entry):
    try:
        os.makedirs(SAVE, exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps({"at": time.strftime("%Y-%m-%d %H:%M:%S"), **entry}) + "\n")
    except OSError:
        pass


def _worker():
    """Makes lines one at a time, in the order they were asked for: mic takes (kind "mic") through the voice
    changer, AI lines (kind "ai") through text to speech."""
    while True:
        kind, gid, lid, cuts = _work.get()
        key = f"{gid}/{lid}"
        with _lock:
            if _jobs.get(key, {}).get("state") != "queued":               # stopped while it waited
                continue
            _jobs[key] = {"state": "working", "at": time.time()}
        try:
            warn = convert_ai(gid, lid) if kind == "ai" else (convert(gid, lid, cuts) or "")
            with _lock:
                if warn:
                    _jobs[key] = {"state": "", "warn": warn, "at": time.time()}
                else:
                    _jobs.pop(key, None)
        except Exception as e:                                            # shown on the line in the booth
            log(f"voice booth: {key} failed: {e!r}")
            with _lock:
                _jobs[key] = {"state": "error", "error": str(e)[:400], "at": time.time()}
            if "credits left" in str(e):                                  # out of credits: don't try the rest
                stop_queue()


def _queue(gid, lid, cuts, kind="mic"):
    with _lock:
        _jobs[f"{gid}/{lid}"] = {"state": "queued", "at": time.time()}
    _work.put((kind, gid, lid, cuts))


def stop_queue():
    """Forgets every line still waiting (the one being made right now finishes). Returns how many were dropped."""
    n = 0
    with _lock:
        for k, j in list(_jobs.items()):
            if j.get("state") == "queued":
                _jobs.pop(k)
                n += 1
    return n


def todo_lines(gid, set_name=None, redo_changed=True):
    """The lines of a game (or one set) that still need making: never made, failed, or changed since made."""
    cat = next((g for g in catalogue()["games"] if g["id"] == gid), None)
    if not cat:
        return []
    out = []
    for st in cat["sets"]:
        if set_name and st["name"] != set_name:
            continue
        for ln in st["lines"]:
            if ln["state"] in ("queued", "working"):
                continue
            if ln["state"] in ("", "error") or (redo_changed and ln.get("stale")):
                out.append(ln)
    return out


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
        n = unpublished_lines(files)
        msg = (f"Voice lines: {n} line{'s' if n != 1 else ''} for {', '.join(games[:6])}"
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
        return {"ok": True, "count": n, "files": len(files)}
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

    @app.route("/api/voicebooth/make", methods=["POST"])
    def booth_make():
        """Makes lines with the AI voice. {game, line} = one line (again, if it's made already);
        {game, all: true, set?: "howto"|"lines", dry?: true} = every line of the game still to make, and with dry
        only the count and the credits it would take, so the page can ask first."""
        ok, body = _guard()
        if not ok:
            return body
        gid = str(body.get("game", ""))
        if body.get("all"):
            lines = todo_lines(gid, body.get("set") or None)
        else:
            folder, ln = _find_line(gid, str(body.get("line", "")))
            if not folder:
                return jsonify(error="That line isn't in the game's lines."), 404
            lines = [{"id": ln["id"], "chars": len(spoken(ln, _read_map(os.path.join(folder, "voice", "say.json"))))}]
        cost = round(sum(ln["chars"] for ln in lines) * CREDITS_PER_CHAR)
        if body.get("dry"):
            return jsonify(ok=True, count=len(lines), credits=cost, left=_credits_left())
        if not settings()["voice_id"]:
            return jsonify(error="No AI voice picked yet: open Voice settings and paste the voice id."), 400
        left = _credits_left(fresh=True)
        if left is not None and left - cost < CREDIT_FLOOR:
            return jsonify(error=f"That needs about {cost:,} credits and ElevenLabs has {left:,}; the booth keeps "
                                 f"{CREDIT_FLOOR:,} for Jerry. Make fewer lines (one set at a time)."), 400
        for ln in lines:
            _queue(gid, ln["id"], [], kind="ai")
        return jsonify(ok=True, count=len(lines), credits=cost)

    @app.route("/api/voicebooth/stop", methods=["POST"])
    def booth_stop():
        """Stops the lines still waiting to be made (the one being made right now finishes)."""
        ok, body = _guard()
        if not ok:
            return body
        return jsonify(ok=True, dropped=stop_queue())

    @app.route("/api/voicebooth/say", methods=["POST"])
    def booth_say():
        """Saves what the AI voice says for one line (with [tags]); empty = say the caption as written."""
        ok, body = _guard()
        if not ok:
            return body
        gid, lid = str(body.get("game", "")), str(body.get("line", ""))
        folder, ln = _find_line(gid, lid)
        if not folder:
            return jsonify(error="That line isn't in the game's lines."), 404
        text = re.sub(r"\s+", " ", str(body.get("say", ""))).strip()[:1200]
        _update_map(os.path.join(folder, "voice", "say.json"), lid, text if text and text != ln["text"].strip() else None)
        return jsonify(ok=True)

    @app.route("/api/voicebooth/settings", methods=["POST"])
    def booth_settings():
        """Reads ({}) or changes the AI voice settings (voice_id, model, stability, mode)."""
        ok, body = _guard()
        if not ok:
            return body
        changes = {k: body[k] for k in ("voice_id", "model", "stability", "mode") if k in body}
        if changes:
            try:
                save_settings(changes)
            except (TypeError, ValueError) as e:
                return jsonify(error=str(e)), 400
        return jsonify(public_settings())

    @app.route("/api/voicebooth/versions", methods=["POST"])
    def booth_versions():
        """{game, line} = its older versions; with v = play that version; with v and restore = put it back."""
        ok, body = _guard()
        if not ok:
            return body
        gid, lid, v = str(body.get("game", "")), str(body.get("line", "")), str(body.get("v", ""))
        folder, _ = _find_line(gid, lid)
        if not folder:
            return jsonify(error="No such line."), 404
        if not v:
            return jsonify(versions=_versions(gid, lid))
        if body.get("restore"):
            try:
                restore_version(gid, lid, v)
            except ValueError as e:
                return jsonify(error=str(e)), 404
            return jsonify(ok=True)
        path = os.path.join(VERSIONS, gid, lid, v + ".ogg")
        if not re.match(r"^\d{8}-\d{6}x*$", v) or not os.path.exists(path):
            return jsonify(error="That version is gone."), 404
        with open(path, "rb") as f:
            return Response(f.read(), mimetype="audio/ogg", headers={"Cache-Control": "no-store"})

    @app.route("/api/voicebooth/publish", methods=["POST"])
    def booth_publish():
        ok, body = _guard()
        if not ok:
            return body
        out = publish()
        return jsonify(out), (400 if out.get("error") else 200)
