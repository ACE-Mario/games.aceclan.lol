"""Send crashes and errors to Jerry's error inbox (the Errors tab on the Jerry dashboard).

- server_error(what, e): a bug in the games server (server.log_error calls it)
- POST /api/errors: errors from the games pages and the Hangout in people's browsers (shared/errors.js).
  The page sends them here rather than straight to Jerry because inside Discord a page can only reach
  the games server (Discord's /play proxy), not other sites.

Everything is passed on to Jerry on this PC (http://127.0.0.1:5000/errors/report) from a background thread,
so a slow or stopped Jerry never holds up a game. When Jerry isn't running, reports are dropped.
The same server bug happening over and over is sent once, then as a count every 15 seconds.
"""
import json
import os
import queue
import re
import threading
import time
import traceback
import urllib.request
from collections import deque

JERRY = os.environ.get("ACE_JERRY_ERRORS", "http://127.0.0.1:5000/errors/report")
BROWSER_PER_IP_PER_MIN = 30
FLUSH_SECONDS = 15
SOURCE_OK = re.compile(r"^(games-site|hangout|casino)$")

_q = queue.Queue(maxsize=500)
_lock = threading.Lock()
_pending = {}            # key -> report waiting to be sent with a count
_last_sent = {}          # key -> time
_ip_hits = {}
_started = False


def _start():
    global _started
    if not _started:
        _started = True
        threading.Thread(target=_sender, name="error-report", daemon=True).start()


def _post(items, ip=None):
    headers = {"Content-Type": "application/json"}
    if ip:
        headers["X-Report-IP"] = ip
    req = urllib.request.Request(JERRY, data=json.dumps(items).encode("utf-8"), headers=headers, method="POST")
    try:
        urllib.request.urlopen(req, timeout=5).read()
    except Exception:
        pass                                          # Jerry not running: nothing to do


def _sender():
    last_flush = time.time()
    while True:
        try:
            items, ip = _q.get(timeout=2)
            _post(items, ip)
        except queue.Empty:
            pass
        if time.time() - last_flush >= FLUSH_SECONDS:
            last_flush = time.time()
            with _lock:
                batch = [dict(r) for r in _pending.values() if r["times"]]
                for r in _pending.values():
                    r["times"] = 0
                for k in [k for k, r in _pending.items() if not r["times"] and time.time() - _last_sent.get(k, 0) > 600]:
                    _pending.pop(k, None)
                now = time.time()
                for r in batch:
                    _last_sent[r["_key"]] = now
                for k in [k for k, at in _last_sent.items() if now - at > 3600 and k not in _pending]:
                    _last_sent.pop(k, None)              # bugs not seen for an hour: forget them (no slow growth)
            if batch:
                _post([{k: v for k, v in r.items() if k != "_key"} for r in batch][:20])


def _queue(items, ip=None):
    _start()
    try:
        _q.put_nowait((items, ip))
    except queue.Full:
        pass


def server_error(what, e):
    """A bug in the games server. Never raises."""
    try:
        tb = traceback.extract_tb(e.__traceback__)
        where = f"{os.path.basename(tb[-1].filename)}:{tb[-1].lineno} {tb[-1].name}" if tb else ""
        # "room ABCD poker action 'bet' error" -> the room code changes every time; the rest is the bug
        context = re.sub(r"\broom [A-Z]{4}\b ?", "", what).strip()
        message = f"{type(e).__name__}: {e}"[:300]
        key = (where, type(e).__name__, context)
        report = {"source": "games-server", "kind": "crash", "message": message, "where": where,
                  "stack": "".join(traceback.format_exception(e))[-4000:], "extra": what[:200], "times": 1}
        now = time.time()
        with _lock:
            if now - _last_sent.get(key, 0) < FLUSH_SECONDS:
                p = _pending.setdefault(key, dict(report, times=0, _key=key))
                p["times"] += 1
                p.update({k: report[k] for k in ("message", "stack", "extra")})
                _start()
                return
            _last_sent[key] = now
            _pending.setdefault(key, dict(report, times=0, _key=key))
        _queue([report])
    except Exception:
        pass


def _ip_ok(ip):
    now = time.time()
    with _lock:
        q = _ip_hits.setdefault(ip, deque())
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= BROWSER_PER_IP_PER_MIN:
            return False
        q.append(now)
        if len(_ip_hits) > 5000:
            _ip_hits.clear()
    return True


def _clean(r):
    if not isinstance(r, dict) or not SOURCE_OK.match(str(r.get("source", ""))):
        return None
    out = {"source": r["source"], "kind": str(r.get("kind") or "error")[:30]}
    for k, n in (("message", 400), ("where", 200), ("stack", 4000), ("page", 200), ("version", 40),
                 ("who", 60), ("extra", 600)):
        v = r.get(k)
        if v is not None:
            out[k] = (v if isinstance(v, str) else json.dumps(v))[:n]
    try:
        out["times"] = min(1000, max(1, int(r.get("times") or 1)))
    except (TypeError, ValueError):
        out["times"] = 1
    return out if out.get("message") else None


def register(app, log):
    from flask import jsonify, request

    @app.route("/api/errors", methods=["POST", "OPTIONS"])
    def browser_errors():
        if request.method == "OPTIONS":
            return "", 204
        if (request.content_length or 0) > 32000:
            return jsonify(ok=False), 413
        ip = request.headers.get("Cf-Connecting-Ip") or request.remote_addr or "?"
        if not _ip_ok(ip):
            return jsonify(ok=False, error="slow down"), 429
        try:
            body = json.loads(request.get_data(as_text=True)[:32000] or "null")
        except ValueError:
            return jsonify(ok=False), 400
        items = [c for c in (_clean(r) for r in (body if isinstance(body, list) else [body])[:10]) if c]
        if items:
            _queue(items, ip)
        return jsonify(ok=True, took=len(items))
