"""Live stats for ACE's Satisfactory server ("Loser Inc" on Apex), for the page at /satisfactory/.

The server runs ACE Stats, our own server-only mod (no SML, so vanilla players can still join). It adds functions to
the game's official HTTPS API on port 25600: AceStats_GetPower, _GetStorage, _GetSink, _GetTrains, _GetPlayers.
That API needs an admin token, and an admin token can do anything to the server, so it must never reach a browser:
this module asks the server from the PC and hands the page only the finished numbers at /api/satisfactory.

Settings (environment, all optional):
  ACE_SATISFACTORY_HOST        host:port of the dedicated server (default the Apex box)
  ACE_SATISFACTORY_TOKEN_FILE  file holding the admin token (default D:\\SatisfactoryModding\\acestats_token.txt;
                               made in game with Server Manager > Console > server.GenerateAPIToken)

It only polls while someone has the page open (asked in the last two minutes), every POLL_SECONDS.
"""
import json
import os
import ssl
import threading
import time
import urllib.request

HOST = os.environ.get("ACE_SATISFACTORY_HOST", "37.10.104.11:25600")
TOKEN_FILE = os.environ.get("ACE_SATISFACTORY_TOKEN_FILE", r"D:\SatisfactoryModding\acestats_token.txt")
POLL_SECONDS = 10
WATCH_SECONDS = 120                  # keep polling this long after the page last asked
HISTORY = 360                        # power samples kept (an hour at 10 s)
FUNCS = {
    "state": "QueryServerState",
    "power": "AceStats_GetPower",
    "storage": "AceStats_GetStorage",
    "sink": "AceStats_GetSink",
    "trains": "AceStats_GetTrains",
    "players": "AceStats_GetPlayers",
    "factory": "AceStats_GetFactory",        # 1.1.0 and up: missing on an older mod, the rest still works
    "generators": "AceStats_GetGenerators",
    "extractors": "AceStats_GetExtractors",
    "containers": "AceStats_GetStorage2",
    "logistics": "AceStats_GetLogistics",
    "vehicles": "AceStats_GetVehicles",
}
OPTIONAL = {"factory", "generators", "extractors", "containers", "logistics", "vehicles"}
SLOW = {"logistics"}                 # belts, pipes, rails and building counts barely change: ask once a minute

_ctx = ssl.create_default_context()
_ctx.check_hostname = False          # the dedicated server makes its own self-signed certificate
_ctx.verify_mode = ssl.CERT_NONE


def _token():
    try:
        with open(TOKEN_FILE, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return ""


def call(func, token, timeout=6):
    """One function on the server's API. Returns its "data", or raises."""
    req = urllib.request.Request(
        f"https://{HOST}/api/v1", data=json.dumps({"function": func}).encode(),
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    with urllib.request.urlopen(req, timeout=timeout, context=_ctx) as r:
        body = json.loads(r.read() or b"{}")
    if isinstance(body, dict) and "errorCode" in body:
        raise RuntimeError(body.get("errorMessage") or body["errorCode"])
    return body.get("data", body) if isinstance(body, dict) else body


def _g(d, key):
    """A field whichever case UE wrote it in (powerProduced / PowerProduced)."""
    return d.get(key, d.get(key[0].upper() + key[1:]))


def _list(data, key):
    """Our USTRUCT arrays come back either bare or wrapped as {"<key>": [...]}"""
    if isinstance(data, dict):
        data = data.get(key, data.get(key[0].upper() + key[1:], []))
    return data if isinstance(data, list) else []


def shape(raw):
    """Turn the raw answers into what the page draws."""
    st = (raw.get("state") or {}).get("serverGameState", {}) if isinstance(raw.get("state"), dict) else {}
    circuits = []
    for c in _list(raw.get("power"), "circuits"):
        circuits.append({"id": _g(c, "id"), "produced": _g(c, "powerProduced"), "consumed": _g(c, "powerConsumed"),
                         "capacity": _g(c, "powerProductionCapacity"), "maxUse": _g(c, "maximumPowerConsumption"),
                         "battery": _g(c, "batteryPowerInput")})
    storage = raw.get("storage") or {}
    items = storage.get("items", storage.get("Items", storage)) if isinstance(storage, dict) else {}
    sink = raw.get("sink") or {}
    sink = sink.get("sink", sink.get("Sink", sink)) if isinstance(sink, dict) else {}
    players = []
    for p in _list(raw.get("players"), "players"):
        players.append({"name": p.get("name", p.get("Name", "")), "online": bool(p.get("bOnline", p.get("online"))),
                        "x": p.get("x", p.get("X")), "y": p.get("y", p.get("Y")), "z": p.get("z", p.get("Z"))})
    trains = [{"name": _g(t, "name"), "x": _g(t, "x"), "y": _g(t, "y"), "speed": _g(t, "speed"),
               "selfDriving": _g(t, "selfDriving"), "status": _g(t, "status"), "yaw": _g(t, "yaw"),
               "stops": _g(t, "stops") or [], "currentStop": _g(t, "currentStop"), "cargo": _g(t, "cargo") or []}
              for t in _list(raw.get("trains"), "trains")]
    veh = raw.get("vehicles") if isinstance(raw.get("vehicles"), dict) else {}
    containers = [{k: c.get(k) for k in ("name", "x", "y", "slots", "used", "items")}
                  for c in _list(raw.get("containers"), "containers")]
    log = raw.get("logistics") if isinstance(raw.get("logistics"), dict) else None
    buildings = [{
        "type": b.get("type", ""), "name": b.get("name", ""), "recipe": b.get("recipe", ""),
        "x": b.get("x"), "y": b.get("y"), "producing": bool(b.get("producing")), "paused": bool(b.get("paused")),
        "productivity": b.get("productivity"), "potential": b.get("potential"),
        "inputs": b.get("inputs") or [], "outputs": b.get("outputs") or []}
        for b in _list(raw.get("factory"), "buildings")]
    generators = [{k: g.get(k) for k in ("type", "name", "x", "y", "powerMW", "maxMW", "fuel", "producing")}
                  for g in _list(raw.get("generators"), "generators")]
    extractors = [{k: e.get(k) for k in ("type", "name", "resource", "purity", "perMin", "producing", "x", "y")}
                  for e in _list(raw.get("extractors"), "extractors")]
    return {
        "production": production(buildings, extractors),
        "containers": containers if raw.get("containers") is not None else None,
        "vehicles": [{k: v.get(k) for k in ("name", "x", "y", "speed", "selfDriving", "fuel")} for v in veh.get("vehicles", [])],
        "drones": [{k: d.get(k) for k in ("x", "y", "state", "home", "destination", "cargo")} for d in veh.get("drones", [])],
        "stations": [{k: st_.get(k) for k in ("kind", "name", "x", "y", "cargo")} for st_ in veh.get("stations", [])],
        "logistics": log,
        "buildings": buildings,
        "generators": generators,
        "extractors": extractors,
        "server": {
            "name": st.get("activeSessionName", ""),
            "players": st.get("numConnectedPlayers"),
            "playerLimit": st.get("playerLimit"),
            "techTier": st.get("techTier"),
            "tickRate": st.get("averageTickRate"),
            "playedSeconds": st.get("totalGameDuration"),
            "running": st.get("isGameRunning"),
            "paused": st.get("isGamePaused"),
            "phase": st.get("gamePhase", ""),
            "schematic": st.get("activeSchematic", ""),
        },
        "power": circuits,
        "storage": {k: v for k, v in sorted(items.items(), key=lambda kv: -kv[1])} if isinstance(items, dict) else {},
        "sink": {"coupons": sink.get("coupons", sink.get("Coupons")),
                 "pointsToNextCoupon": sink.get("pointsToNextCoupon", sink.get("PointsToNextCoupon"))},
        "players": players,
        "trains": trains,
    }


def production(buildings, extractors):
    """Items per minute made and used across the whole factory, from every machine's current rates."""
    rows = {}

    def row(item):
        return rows.setdefault(item, {"item": item, "made": 0.0, "used": 0.0})

    for b in buildings:
        if not b["producing"]:
            continue
        for i in b["outputs"]:
            row(i.get("item", "?"))["made"] += i.get("perMin") or 0
        for i in b["inputs"]:
            row(i.get("item", "?"))["used"] += i.get("perMin") or 0
    for e in extractors:
        if e.get("producing") and e.get("resource"):
            row(e["resource"])["made"] += e.get("perMin") or 0
    out = []
    for r in rows.values():
        r["made"], r["used"] = round(r["made"], 2), round(r["used"], 2)
        r["net"] = round(r["made"] - r["used"], 2)
        out.append(r)
    return sorted(out, key=lambda r: -max(r["made"], r["used"]))


class Satisfactory:
    def __init__(self, log=None):
        self._log = log
        self._lock = threading.Lock()
        self._data = None
        self._at = 0.0
        self._error = None
        self._asked = 0.0
        self._history = []           # [time, total production MW, total consumption MW, players online]
        self._thread = None

    def lookup(self):
        """The newest stats. Wakes the poller; never waits on the game server."""
        with self._lock:
            self._asked = time.time()
            if not self._thread or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._run, name="satisfactory", daemon=True)
                self._thread.start()
            out = {"at": self._at, "error": self._error, "history": self._history[-HISTORY:]}
            if self._data:
                out.update(self._data)
            return out

    def _run(self):
        while time.time() - self._asked < WATCH_SECONDS:
            self.poll()
            time.sleep(POLL_SECONDS)

    def poll(self):
        self._n = getattr(self, "_n", 0) + 1
        token = _token()
        if not token:
            with self._lock:
                self._error = "no API token on the PC"
            return
        raw, errors = {}, []
        for key, func in FUNCS.items():
            if key in SLOW and self._n % 6 != 1 and self._data and self._data.get(key) is not None:
                raw[key] = self._data[key]              # reuse last minute's copy
                continue
            try:
                raw[key] = call(func, token)
            except Exception as e:                 # server restarting, or the mod missing: keep the rest
                if key not in OPTIONAL:
                    errors.append(f"{func}: {e}")
        if not raw:
            with self._lock:
                self._error = "the Satisfactory server didn't answer"
            return
        data = shape(raw)
        prod = sum(c["produced"] or 0 for c in data["power"])
        use = sum(c["consumed"] or 0 for c in data["power"])
        online = sum(1 for p in data["players"] if p["online"])
        with self._lock:
            self._data, self._at = data, time.time()
            self._error = "; ".join(errors) if errors else None
            self._history.append([round(self._at), round(prod, 1), round(use, 1), online])
            del self._history[:-HISTORY]
        if errors and self._log:
            self._log(f"satisfactory: {self._error}")     # server.py passes its plain log(msg) function


def register(app, log=None):
    from flask import jsonify
    stats = Satisfactory(log)

    @app.route("/api/satisfactory")
    def satisfactory_stats():
        resp = jsonify(stats.lookup())
        resp.headers["Cache-Control"] = "no-store"
        return resp

    return stats
