"""aceclan.lol/admin: the ACE host's one page for everything (server side).

The games server is the only always-on program of ours that the public can reach AND that sits on the clan PC, so it
does two jobs for that page:

1. Who's on the sites right now ("presence").
   Every page on aceclan.lol, hypixel.aceclan.lol and games.aceclan.lol (and map/incremental/play) loads a small
   script, shared/presence.js, that sends POST /api/presence about every 30 seconds while the page is open:
       {"k": "on" | "off", "tab": <random id for this tab>, "v": <random id for this browser>,
        "path": "/stats/#mario", "title": "ACE Stats", "name": "Mario" (games site name, if they picked one),
        "phone": true, "away": false (tab in the background), "ref": "google.com" (where they came from)}
   It's sent with navigator.sendBeacon as text/plain, so there's no CORS preflight and nothing waits for an answer.
   Nothing is written to disk: people are kept in memory and dropped PRESENCE_TTL seconds after their last ping.
   No IP addresses are kept or shown; the country comes from Cloudflare's CF-IPCountry header. The site is worked out
   from the request's Origin (pages can't fake that), never from the body.
   A 24 hour graph (one sample a minute, per site) and today's count of different browsers per site are kept in
   memory too, so they start again when the games server restarts.

2. Everything else on the PC, in one answer (POST /api/admin/suite, admin token from admin.py needed):
   - the games server's own status (admin.status(): rooms, players, games, planned restart),
   - every program ACE Status knows (`ace_status.pyw --json`: games server, RIOT API, Jerry, Hypixel tracker,
     tunnels, overlay, auto deploy, data watch) and its website checks, refreshed in the background at most every
     PC_EVERY seconds (it takes a few seconds, so the page gets the last copy straight away),
   - the state files the PC's helpers write: auto deploy, preflight (bot test of every game), maintenance (backups,
     disks, keys), the daily stats copy, the Hypixel data watch,
   - each repo folder in G:\\AceClan: branch, last commit, uncommitted files, commits not pulled yet,
   - the open items of G:\\AceClan\\TODO.txt.
   POST /api/admin/pc {"key": "riot", "verb": "start" | "restart" | "stop"} starts/restarts/stops one program
   through ACE Status, the same way Jerry's PC tab does (detached with "cmd /c start" and hidden).

Every subprocess here is hidden (CREATE_NO_WINDOW): the PC rule is that nothing ever flashes a window.
"""
import collections
import json
import os
import re
import subprocess
import sys
import threading
import time

from flask import jsonify, request

import admin
import local_only

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
NEW_GROUP = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)

# ---- Presence settings -----------------------------------------------------------------------
PRESENCE_TTL = 75                  # seconds without a ping before someone counts as gone (pages ping every 30 s)
MAX_PEOPLE = 3000                  # most tabs kept at once; past this the oldest are dropped
MAX_PINGS_PER_MINUTE = 40          # per IP: more than this and the extra pings are ignored (one person, many tabs)
MAX_BODY = 2000                    # bytes: a real ping is ~300
SAMPLE_EVERY = 60                  # seconds between graph samples
GRAPH_STEP = 5 * 60                # the page gets one point per 5 minutes (the busiest minute in it)
MAX_DAY_VISITORS = 20000           # different browsers remembered per site per day (just for the count)

# Which site a ping is from, by the page's Origin. Anything else is turned away.
SITES = {
    "https://aceclan.lol": "aceclan.lol", "https://www.aceclan.lol": "aceclan.lol",
    "https://hypixel.aceclan.lol": "hypixel", "https://games.aceclan.lol": "games",
    "http://games.aceclan.lol": "games", "https://play.aceclan.lol": "games",
    "https://map.aceclan.lol": "satisfactory", "https://satisfactory.aceclan.lol": "satisfactory",
    "https://incremental.aceclan.lol": "incremental",
}
SITE_ORDER = ["aceclan.lol", "hypixel", "games", "satisfactory", "incremental", "local"]
ID_RE = re.compile(r"^[A-Za-z0-9]{8,40}$")

# ---- PC settings ----------------------------------------------------------------------------
PC_EVERY = 30                                  # seconds: ACE Status --json is asked again at most this often
REPOS_EVERY = 120                              # seconds between git checks of the repo folders
ACE_TOOLS = os.path.dirname(admin.ACE_STATUS)  # G:\AceClan\tools
ACE_ROOT = os.path.dirname(ACE_TOOLS)          # G:\AceClan
LOGS = os.path.join(ACE_TOOLS, "logs")
TODO_FILE = os.path.join(ACE_ROOT, "TODO.txt")
# ACE Status program keys this page may start/restart/stop. "games" goes through admin.py's own restart (it plans
# around people playing), so it's left out here.
PC_CONTROL = {"riot", "jerry", "hypixel", "overlay", "deploy", "datawatch"}
PC_VERBS = {"start", "restart", "stop"}
# The PC's repo folders (local-only ones too: they're ours and the page should show them).
REPOS = ["aceclan.lol", "games.aceclan.lol", "hypixel.aceclan.lol", "riot.aceclan.lol", "overlay", "tools"]

_lock = threading.Lock()
_people = {}                                   # tab id -> one row (see ping())
_rate = {}                                     # ip -> (minute, pings that minute)
_history = collections.deque(maxlen=24 * 3600 // SAMPLE_EVERY)   # (time, {site: people on})
_day = {"date": "", "seen": collections.defaultdict(set), "peak": collections.Counter()}
_pc = {"data": None, "at": 0.0, "error": "", "busy": False}
_repos = {"rows": [], "at": 0.0, "busy": False}
srv = None                                     # the server module (set by register)


# ---- Presence ---------------------------------------------------------------------------------
def _clean(text, n):
    """A short single line of text from a ping (anything that isn't a string becomes "")."""
    return re.sub(r"[\x00-\x1f\x7f]", " ", text)[:n].strip() if isinstance(text, str) else ""


def _ip():
    """The visitor's address, only to rate limit pings (never kept with their row)."""
    return request.headers.get("CF-Connecting-IP") or request.remote_addr or "?"


def _too_many(ip, now):
    minute = int(now // 60)
    with _lock:
        if len(_rate) > 5000:                  # forget last minute's visitors so this can't grow forever
            for k in [k for k, (m, _) in _rate.items() if m != minute]:
                del _rate[k]
        m, n = _rate.get(ip, (minute, 0))
        n = n + 1 if m == minute else 1
        _rate[ip] = (minute, n)
    return n > MAX_PINGS_PER_MINUTE


def _site_of(origin):
    """The site a ping came from, or None. Pages opened from the games server itself (localhost, when testing on
    the PC) count as "local"."""
    if origin in SITES:
        return SITES[origin]
    if origin and re.match(r"^http://(localhost|127\.0\.0\.1)(:\d+)?$", origin):
        return "local"
    return None


def ping():
    """One page saying "I'm still here" (or "off": the tab closed). Always answers 204: the page never reads it."""
    now = time.time()
    site = _site_of(request.headers.get("Origin"))
    if not site or (request.content_length or 0) > MAX_BODY or _too_many(_ip(), now):
        return "", 204
    body = local_only.json_body()
    tab, visitor = str(body.get("tab", "")), str(body.get("v", ""))
    if not ID_RE.match(tab) or not ID_RE.match(visitor):
        return "", 204
    if body.get("k") == "off":                 # the tab closed or went to another page: gone in a few seconds,
        with _lock:                            # unless the next page (same tab) pings, which keeps "on for"
            row = _people.get(tab)
            if row:
                row["last"] = min(row["last"], now - PRESENCE_TTL + 8)
        return "", 204
    path = _clean(body.get("path"), 160) or "/"
    with _lock:
        row = _people.get(tab)
        if row is None or row["site"] != site:
            row = {"tab": tab, "visitor": visitor, "site": site, "since": now, "pageSince": now, "path": path,
                   "pages": 1, "country": _clean(request.headers.get("CF-IPCountry"), 2).upper()}
            _people[tab] = row
        elif row["path"] != path:              # same tab, new page or #route: count it, restart "on this page"
            row["pages"] += 1
            row["pageSince"] = now
        row.update(path=path, last=now, title=_clean(body.get("title"), 80), name=_clean(body.get("name"), 24),
                   phone=bool(body.get("phone")), away=bool(body.get("away")), ref=_clean(body.get("ref"), 60))
        if len(_people) > MAX_PEOPLE:          # keep the newest
            for k, _ in sorted(_people.items(), key=lambda kv: kv[1]["last"])[:len(_people) - MAX_PEOPLE]:
                del _people[k]
        _count_day(site, visitor, now)
    return "", 204


def _count_day(site, visitor, now):
    """Today's different browsers per site (call holding _lock). "Today" is the PC's own date."""
    date = time.strftime("%Y-%m-%d", time.localtime(now))
    if _day["date"] != date:
        _day.update(date=date, seen=collections.defaultdict(set), peak=collections.Counter())
    seen = _day["seen"][site]
    if len(seen) < MAX_DAY_VISITORS:
        seen.add(visitor)


def _prune(now):
    """Drop tabs that stopped pinging (call holding _lock)."""
    for k in [k for k, r in _people.items() if now - r["last"] > PRESENCE_TTL]:
        del _people[k]


def _counts():
    """People on right now, per site (call holding _lock)."""
    c = collections.Counter(r["site"] for r in _people.values())
    return {s: c[s] for s in SITE_ORDER if c[s]}


def sample_loop(sleep):
    """Background: once a minute, drop gone tabs and add a point to the 24 hour graph."""
    while True:
        sleep(SAMPLE_EVERY)
        now = time.time()
        with _lock:
            _prune(now)
            counts = _counts()
            _history.append((int(now), counts))
            for s, n in counts.items():
                _day["peak"][s] = max(_day["peak"][s], n)


def _graph():
    """The last 24 hours as one point per GRAPH_STEP: [time, {site: busiest count in that step}] (holding _lock)."""
    out = {}
    for t, counts in _history:
        step = t - t % GRAPH_STEP
        cur = out.setdefault(step, {})
        for s, n in counts.items():
            cur[s] = max(cur.get(s, 0), n)
    return [[t, out[t]] for t in sorted(out)]


def presence():
    """Everyone on the sites right now, plus the graph and today's numbers, for the admin page."""
    now = time.time()
    with _lock:
        _prune(now)
        rows = [{"site": r["site"], "path": r["path"], "title": r["title"], "name": r["name"], "phone": r["phone"],
                 "away": r["away"], "ref": r["ref"], "country": r["country"], "pages": r["pages"],
                 # a short, stable label for one browser (several tabs from one browser share it); not its id
                 "who": "visitor " + r["visitor"][-4:],
                 "on": int(now - r["since"]), "onPage": int(now - r["pageSince"]), "seen": int(now - r["last"])}
                for r in _people.values()]
        counts = _counts()
        today = {s: len(v) for s, v in _day["seen"].items()}
        peak = dict(_day["peak"])
        graph = _graph()
    rows.sort(key=lambda r: (SITE_ORDER.index(r["site"]) if r["site"] in SITE_ORDER else 99, r["away"], -r["on"]))
    browsers = len({r["who"] for r in rows})
    return {"people": rows, "counts": counts, "total": len(rows), "browsers": browsers, "today": today,
            "peak": peak, "date": _day["date"], "graph": graph, "ttl": PRESENCE_TTL}


# ---- The PC: ACE Status, helper state files, repos, TODO --------------------------------------
def _python():
    """python.exe next to this Python (ACE Status --json prints, so it can't be pythonw)."""
    exe = sys.executable or "python"
    p = os.path.join(os.path.dirname(exe), "python.exe")
    return p if os.path.exists(p) else exe


def _refresh_pc():
    """Ask ACE Status what's running (background thread)."""
    try:
        out = subprocess.run([_python(), admin.ACE_STATUS, "--json"], cwd=ACE_TOOLS, capture_output=True, text=True,
                             timeout=60, creationflags=NO_WINDOW)
        lines = (out.stdout or "").strip().splitlines()
        data = json.loads(lines[-1]) if lines else None
        if not isinstance(data, dict):
            raise ValueError((out.stderr or "no answer").strip()[-300:])
        with _lock:
            _pc.update(data=data, at=time.time(), error="")
    except Exception as e:                     # a missing file, a timeout, odd output: the page says why
        with _lock:
            _pc["error"] = f"ACE Status didn't answer: {e.__class__.__name__}: {str(e)[:200]}"
            _pc["at"] = time.time()
    finally:
        with _lock:
            _pc["busy"] = False


def _pc_soon(force=False):
    """Start a background refresh when the copy is old (the caller gets the old copy now)."""
    if not os.path.exists(admin.ACE_STATUS):
        with _lock:
            _pc["error"] = "ACE Status isn't on this machine (the games server isn't running on the clan PC)."
        return
    with _lock:
        if _pc["busy"] or (not force and time.time() - _pc["at"] < PC_EVERY):
            return
        _pc["busy"] = True
    threading.Thread(target=_refresh_pc, daemon=True).start()


def _git(cwd, *args):
    out = subprocess.run(["git", "--no-optional-locks", *args], cwd=cwd, capture_output=True, text=True, timeout=10,
                         creationflags=NO_WINDOW)
    return out.stdout.strip()


def _refresh_repos():
    """Branch, last commit, uncommitted files and commits waiting to be pulled, per repo folder (no fetch: auto
    deploy fetches every minute, so origin/<branch> is fresh enough)."""
    rows = []
    for name in REPOS:
        path = os.path.join(ACE_ROOT, name)
        if not os.path.isdir(os.path.join(path, ".git")):
            continue
        row = {"name": name}
        try:
            row["branch"] = _git(path, "rev-parse", "--abbrev-ref", "HEAD")
            last = _git(path, "log", "-1", "--format=%h%x09%ct%x09%s").split("\t")
            if len(last) == 3:
                row.update(commit=last[0], when=int(last[1]), subject=last[2][:120])
            row["dirty"] = len([x for x in _git(path, "status", "--porcelain").splitlines() if x.strip()])
            remote = _git(path, "remote")
            row["remote"] = bool(remote)
            if remote:
                counts = _git(path, "rev-list", "--left-right", "--count", f"HEAD...origin/{row['branch']}").split()
                if len(counts) == 2:
                    row["ahead"], row["behind"] = int(counts[0]), int(counts[1])
        except (OSError, subprocess.SubprocessError, ValueError) as e:
            row["error"] = str(e)[:120]
        rows.append(row)
    with _lock:
        _repos.update(rows=rows, at=time.time(), busy=False)


def _repos_soon():
    with _lock:
        if _repos["busy"] or time.time() - _repos["at"] < REPOS_EVERY:
            return
        _repos["busy"] = True
    threading.Thread(target=_refresh_repos, daemon=True).start()


def _read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def _helpers():
    """What the PC's helper programs last wrote, cut down to what the page shows."""
    out = {}
    pre = _read_json(os.path.join(LOGS, "preflight.json"))
    if isinstance(pre, dict):
        games = pre.get("games") or []
        out["preflight"] = {"ok": bool(pre.get("ok")), "at": pre.get("started"), "commit": str(pre.get("commit", ""))[:7],
                            "games": len(games),
                            "failed": [{"name": g.get("name") or g.get("game"), "problems": (g.get("problems") or [])[:3]}
                                       for g in games if isinstance(g, dict) and not g.get("ok")][:20]}
    m = _read_json(os.path.join(LOGS, "maintenance.json"))
    if isinstance(m, dict):
        out["maintenance"] = {"at": m.get("at"), "problems": (m.get("problems") or [])[:10], "disks": m.get("disks"),
                              "sizes": m.get("sizes"), "lastBackup": m.get("last_backup"),
                              "riotKey": (m.get("riot_key") or {}).get("http"),
                              "hypixelKey": (m.get("hypixel") or {}).get("http")}
    sc = _read_json(os.path.join(LOGS, "stats-copy.json"))
    if isinstance(sc, dict):
        out["statsCopy"] = {k: sc.get(k) for k in ("last_ok", "last_try", "files", "bytes", "error", "skipped")}
    dw = _read_json(os.path.join(ACE_TOOLS, "data-watch", "status.json"))
    if isinstance(dw, dict):
        out["dataWatch"] = {"state": dw.get("state"), "updated": dw.get("updated"), "result": dw.get("result"),
                            "problems": (dw.get("problems") or [])[:10], "changed": (dw.get("changed") or [])[:20],
                            "review": len(dw.get("review") or [])}
    return out


def _todo():
    """The open items of G:\\AceClan\\TODO.txt: [{"text", "needs", "who"}] ("[ ] text" + "Needs:"/"Who:" lines)."""
    try:
        with open(TODO_FILE, encoding="utf-8", errors="replace") as f:
            lines = f.read().splitlines()
    except OSError:
        return None
    items, cur = [], None
    for line in lines:
        s = line.strip()
        if s.startswith("[ ]"):
            cur = {"text": s[3:].strip()[:200], "needs": "", "who": ""}
            items.append(cur)
        elif s.startswith("[x]") or s.startswith("[X]") or s.startswith("---"):
            cur = None
        elif cur and s.lower().startswith("needs:"):
            cur["needs"] = s[6:].strip()[:300]
        elif cur and s.lower().startswith("who:"):
            cur["who"] = s[4:].strip()[:120]
    return items[:80]


def suite():
    """The whole answer for aceclan.lol/admin."""
    _pc_soon()
    _repos_soon()
    with _lock:
        pc = {"data": _pc["data"], "age": int(time.time() - _pc["at"]) if _pc["at"] else None, "error": _pc["error"],
              "busy": _pc["busy"]}
        repos = list(_repos["rows"])
    return {"now": int(time.time()), "presence": presence(), "games": admin.status(), "pc": pc,
            "helpers": _helpers(), "repos": repos, "todo": _todo(), "control": sorted(PC_CONTROL)}


def pc_action(who, body):
    """Start/restart/stop one PC program through ACE Status. Returns an error text or None."""
    key, verb = body.get("key"), body.get("verb")
    if key not in PC_CONTROL or verb not in PC_VERBS:
        return "That program can't be changed from here."
    why = admin._can_hand_off()
    if why:
        return why
    cmd = f'cmd /d /c start "" /b "{admin._pythonw()}" "{admin.ACE_STATUS}" --{verb} {key}'
    try:
        subprocess.Popen(cmd, cwd=ACE_TOOLS, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, creationflags=NO_WINDOW | NEW_GROUP)
    except OSError as e:
        return f"Couldn't start ACE Status: {e}"
    admin._record(who, "pc", {"key": key, "verb": verb})   # also writes it to the server log
    threading.Timer(8, _pc_soon, kwargs={"force": True}).start()   # show the change on the page soon after
    return None


def register(app, server):
    """Add /api/presence and /api/admin/suite + /api/admin/pc. `server` is server.py itself."""
    global srv
    srv = server

    @app.route("/api/presence", methods=["POST"])
    def presence_ping():
        return ping()

    @app.route("/api/admin/suite", methods=["POST"])
    def admin_suite():
        who, body = admin._guard()
        if not who:
            return body
        if body.get("refresh"):
            _pc_soon(force=True)
        return jsonify(suite())

    @app.route("/api/admin/pc", methods=["POST"])
    def admin_pc():
        who, body = admin._guard()
        if not who:
            return body
        err = pc_action(who, body)
        return jsonify(ok=not err, error=err), (400 if err else 200)
