"""Cloud saves for Critical Mass (incremental/), so progress survives a wiped browser, a new PC or a phone.

No accounts: the game makes a private save code (32 random hex characters = 128 bits) the first time it syncs and
shows it in its Logbook. Anyone with the code can load that save, so it's treated like a password: only a SHA-256 of
it is used as the folder name, and the code itself is never stored or logged here.

    POST /api/incremental/save   body (text/plain, so browsers send it without a CORS preflight):
                                 {"code", "base": <rev the page last saw or 0>, "score", "save": <envelope text>}
                                 -> {"ok": true, "rev"}  or 409 {"conflict": true, "rev", "score"} when another device
                                 saved since `base` (the page then decides, never this server)
    POST /api/incremental/load   body {"code"} -> {"rev", "score", "t", "save"} or 404
    POST /api/incremental/revs   body {"code"} -> {"revs": [{"rev", "score", "t"}...]} newest first
    POST /api/incremental/rev    body {"code", "rev"} -> that revision (to roll back)

Every revision is kept (the last KEEP of them), in server/saved/incremental/<sha256 of code>/<rev>.json, so a
bad save can always be rolled back. Saves are capped at MAX_BYTES. The game works fully without this server (it's
a static page); syncing just pauses while the PC is off.
"""
import hashlib
import json
import os
import re
import threading
import time

from flask import jsonify, request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get("ACE_INCREMENTAL_DIR") or os.path.join(HERE, "saved", "incremental")   # env: tests
CODE = re.compile(r"^[0-9a-f]{32}$")
MAX_BYTES = 256 * 1024      # a save is ~5-20 KB; this is plenty
KEEP = 200                  # revisions kept per save code
_lock = threading.Lock()


def _folder(code):
    return os.path.join(ROOT, hashlib.sha256(code.encode()).hexdigest())


def _body():
    """JSON from a text/plain (or application/json) body; {} when it isn't JSON."""
    try:
        return json.loads(request.get_data(as_text=True) or "{}")
    except ValueError:
        return {}


def _revs(folder):
    """Revision numbers stored in a folder, oldest first."""
    if not os.path.isdir(folder):
        return []
    return sorted(int(n[:-5]) for n in os.listdir(folder) if n.endswith(".json") and n[:-5].isdigit())


def _read(folder, rev):
    with open(os.path.join(folder, f"{rev}.json"), encoding="utf-8") as f:
        return json.load(f)


def register(app, log):
    @app.route("/api/incremental/save", methods=["POST"])
    def incremental_save():
        d = _body()
        code, save = str(d.get("code", "")), d.get("save")
        if not CODE.match(code) or not isinstance(save, str) or not save:
            return jsonify(error="bad request"), 400
        if len(save.encode("utf-8")) > MAX_BYTES:
            return jsonify(error="save too big"), 413
        folder = _folder(code)
        with _lock:
            revs = _revs(folder)
            cur = revs[-1] if revs else 0
            base = int(d.get("base") or 0)
            if cur and base != cur:
                # Someone else (another device or tab) saved since this page last synced: let the page choose.
                top = _read(folder, cur)
                return jsonify(conflict=True, rev=cur, score=top.get("score", 0), t=top.get("t", 0)), 409
            rev = cur + 1
            os.makedirs(folder, exist_ok=True)
            tmp = os.path.join(folder, f"{rev}.json.tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"rev": rev, "t": time.time(), "score": float(d.get("score") or 0), "save": save}, f)
            os.replace(tmp, os.path.join(folder, f"{rev}.json"))      # never a half-written file
            for old in revs[:max(0, len(revs) + 1 - KEEP)]:
                try:
                    os.remove(os.path.join(folder, f"{old}.json"))
                except OSError:
                    pass
        return jsonify(ok=True, rev=rev)

    @app.route("/api/incremental/load", methods=["POST"])
    def incremental_load():
        code = str(_body().get("code", ""))
        if not CODE.match(code):
            return jsonify(error="bad request"), 400
        folder = _folder(code)
        revs = _revs(folder)
        if not revs:
            return jsonify(error="no save for that code"), 404
        return jsonify(_read(folder, revs[-1]))

    @app.route("/api/incremental/revs", methods=["POST"])
    def incremental_revs():
        code = str(_body().get("code", ""))
        if not CODE.match(code):
            return jsonify(error="bad request"), 400
        folder = _folder(code)
        out = []
        for rev in reversed(_revs(folder)[-50:]):
            r = _read(folder, rev)
            out.append({"rev": rev, "t": r.get("t", 0), "score": r.get("score", 0)})
        return jsonify(revs=out)

    @app.route("/api/incremental/rev", methods=["POST"])
    def incremental_rev():
        d = _body()
        code = str(d.get("code", ""))
        try:
            rev = int(d.get("rev"))
        except (TypeError, ValueError):
            return jsonify(error="bad request"), 400
        if not CODE.match(code) or rev not in _revs(_folder(code)):
            return jsonify(error="not found"), 404
        return jsonify(_read(_folder(code), rev))

