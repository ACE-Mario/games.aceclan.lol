"""Stand-in for the ACE Stats mod's admin API, for testing satisfactory/admin/ (including "Take down a build")
without the game server.

    python tools/satisfactory/admin_api_mock.py [--port 5078] [--old]

Serves the repo at http://localhost:5078 (open /satisfactory/admin/, key: testkey-testkey-1) plus:
  /api/admin/check|players|items|log, give + teleport (they just say ok, and are logged),
  /api/admin/noclip + /api/admin/collectall (1.5 routes; collectall with dryRun only counts, then the real one empties it),
  /api/satisfactory (a tiny live snapshot: session name, players, tick rate, tier, for the admin page's server line),
  /api/admin/area/preview|delete|history|undo (same shapes as AceStatsArea.cpp in the mod),
  /api/satisfactory/world (a made-up base: a 10 x 10 foundation grid, machines, belts, a pole and wires),
  /api/admin/ground + /api/admin/spawn|spawn/history|spawn/undo (1.8 routes for "Place the city": made-up rolling
  hills with a lake in the south-west, same as tools/satisfactory/test_cityfit.js; spawn just counts and keeps lists).
--old answers the area, noclip and collect routes like a 1.4 mod (404 "Unknown admin route"), to test the "needs the update" note.
Deleting really removes the fake buildings, and undo puts them back, so the page can be tested end to end.
"""
import copy, json, math, os, sys, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
PORT = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 5078
OLD = "--old" in sys.argv
KEY = "testkey-testkey-1"

# ---- a made-up base round (0, 0): class path -> (name, kind, refund per building)
T = {
    "/Game/Foundation8x4.Build_Foundation_8x4_01_C": ("Foundation 8m x 4m", "structure", {"Concrete": 6, "Iron Plate": 3}),
    "/Game/Smelter.Build_SmelterMk1_C": ("Smelter", "machine", {"Iron Rod": 5, "Wire": 8}),
    "/Game/Constructor.Build_ConstructorMk1_C": ("Constructor", "machine", {"Reinforced Iron Plate": 2, "Cable": 8}),
    "/Game/Belt1.Build_ConveyorBeltMk1_C": ("Conveyor Belt Mk.1", "logistics", {"Iron Plate": 1}),
    "/Game/Pole.Build_PowerPoleMk1_C": ("Power Pole Mk.1", "power", {"Wire": 3, "Iron Rod": 1, "Concrete": 1}),
    "/Game/Wire.Build_PowerLine_C": ("Power Line", "power", {"Cable": 1}),
}
STAYS = ("Space Elevator",)

# items the give list offers (a few of each shelf, with real class paths so items.js finds their stack sizes)
ITEMS = [{"name": n, "path": "/Game/FactoryGame/%s.%s" % (c[:-2], c)} for n, c in [
    ("Iron Plate", "Desc_IronPlate_C"), ("Iron Rod", "Desc_IronRod_C"), ("Screws", "Desc_IronScrew_C"), ("Wire", "Desc_Wire_C"),
    ("Cable", "Desc_Cable_C"), ("Concrete", "Desc_Cement_C"), ("Iron Ore", "Desc_OreIron_C"), ("Iron Ingot", "Desc_IronIngot_C"),
    ("Smart Plating", "Desc_SpaceElevatorPart_1_C"), ("Packaged Fuel", "Desc_Fuel_C"), ("Jetpack", "BP_EquipmentDescriptorJetPack_C"),
    ("Blade Runners", "BP_EquipmentDescriptorJumpingStilts_C"), ("Object Scanner", "BP_EquipmentDescriptorObjectScanner_C"),
    ("Medicinal Inhaler", "Desc_Medkit_C"), ("Rifle Ammo", "Desc_CartridgeStandard_C"), ("Water", "Desc_Water_C"), ("Wood", "Desc_Wood_C")]]
ITEMS.append({"name": "Blue Power Slug", "path": "/Game/FactoryGame/Resource/Environment/Crystal/Desc_Crystal.Desc_Crystal_C"})
left = {"powerSlugs": 41, "hardDrives": 6, "somersloops": 12, "mercerSpheres": 30}   # what collect everything would find   # can't be dismantled, like the real one


def make_base():
    b = []
    for i in range(10):
        for j in range(10):
            b.append({"cls": "/Game/Foundation8x4.Build_Foundation_8x4_01_C", "x": i * 800, "y": j * 800, "z": 0})
    for i in range(4):
        b.append({"cls": "/Game/Smelter.Build_SmelterMk1_C", "x": 1200 + i * 1000, "y": 2000, "z": 100})
        b.append({"cls": "/Game/Constructor.Build_ConstructorMk1_C", "x": 1200 + i * 1000, "y": 4500, "z": 100})
        b.append({"cls": "/Game/Belt1.Build_ConveyorBeltMk1_C", "x": 1200 + i * 1000, "y": 3250, "z": 150})
    b.append({"cls": "/Game/Pole.Build_PowerPoleMk1_C", "x": 6000, "y": 6000, "z": 100})
    b.append({"cls": "/Game/Wire.Build_PowerLine_C", "x": 7000, "y": 6500, "z": 600})
    b.append({"cls": "SpaceElevator", "name": "Space Elevator", "x": 3000, "y": 6500, "z": 100})
    return b


base = make_base()
history, saves, log = [], {}, []


def inside(b, a):
    if not (a["x1"] <= b["x"] <= a["x2"] and a["y1"] <= b["y"] <= a["y2"]):
        return False
    return a.get("zMin", -1e9) <= b["z"] <= a.get("zMax", 1e9)


def find(a):
    skip = set(a.get("skip") or [])
    take, cannot = [], {}
    for b in base:
        if not inside(b, a) or b["cls"] in skip:
            continue
        if b["cls"] not in T:
            cannot[b.get("name", b["cls"])] = cannot.get(b.get("name", b["cls"]), 0) + 1
        else:
            take.append(b)
    return take, cannot


def refund(take):
    items = {}
    for b in take:
        for k, v in T[b["cls"]][2].items():
            items[k] = items.get(k, 0) + v
    return [{"name": k, "amount": v} for k, v in sorted(items.items(), key=lambda kv: -kv[1])]


def preview(a):
    take, cannot = find(a)
    keys = list(dict.fromkeys(b["cls"] for b in take))
    return {"ok": True, "area": a, "total": len(take), "cut": False, "max": 20000,
            "types": [{"key": k, "name": T[k][0], "kind": T[k][1], "count": sum(1 for b in take if b["cls"] == k)} for k in keys],
            "cannot": [{"name": k, "count": v} for k, v in cannot.items()], "refund": refund(take),
            "points": [[b["x"], b["y"], keys.index(b["cls"])] for b in take], "pointsCut": False,
            "players": ["Mario"] if inside({"x": 400, "y": 400, "z": 0}, a) else []}


spawns = {}   # tag -> {"at", "count", "save"}


def ground_z(x, y):
    """Made-up ground (cm): rolling hills, a cliff at x = 150 km, a lake round (-150 km, -150 km)."""
    z = 2000 * math.sin(x / 90000) * math.cos(y / 70000) + 600 * math.sin(x / 13000 + y / 17000) + (3000 if x > 150000 else 0)
    return int(round(z)), (3 if math.hypot(x + 150000, y + 150000) < 60000 else 1)


def ground(q):
    x0, y0, x1, y1, step = (float(q.get(k, ["0"])[0]) for k in ("x0", "y0", "x1", "y1", "step"))
    if step < 100:
        return {"ok": False, "error": "step must be at least 100"}, 400
    nx, ny = int((x1 - x0) // step) + 1, int((y1 - y0) // step) + 1
    if nx * ny > 65536:
        return {"ok": False, "error": "too many points (%d, at most 65536)" % (nx * ny)}, 400
    zs, ks = [], []
    for j in range(ny):
        for i in range(nx):
            z, k = ground_z(x0 + i * step, y0 + j * step)
            zs.append(z); ks.append(k)
    return {"ok": True, "x0": x0, "y0": y0, "step": step, "nx": nx, "ny": ny, "z": zs, "k": ks, "byActorClass": {"Landscape": nx * ny}}, 200


def world():
    out = []
    for i, b in enumerate(base):
        big = b["cls"] in T and T[b["cls"]][1] == "machine"
        out.append({"id": i, "cls": b["cls"].split(".")[-1], "x": b["x"], "y": b["y"], "z": b["z"], "w": 1000 if big else 800, "l": 800 if big else 400, "h": 100, "yaw": 0, "sw": 0})
    return {"v": len(base), "at": time.time(), "colors": [["#5a5f6a", "#33363d"]], "buildings": out, "belts": [], "pipes": [], "rails": []}


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def send_json(self, obj, status=200):
        data = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        try:
            return json.loads(self.rfile.read(n) or b"{}")
        except Exception:
            return {}

    def admin(self, method):
        global base
        p = self.path.split("?")[0].rstrip("/")
        if (self.headers.get("X-Ace-Key") or "").strip() != KEY:
            return self.send_json({"ok": False, "error": "Wrong admin key"}, 401)
        if p == "/api/admin/check":
            return self.send_json({"ok": True})
        if p == "/api/admin/players":
            return self.send_json({"ok": True, "players": [{"name": "Mario", "online": True, "x": 400, "y": 400, "z": 0},
                                                           {"name": "Peach", "online": True, "x": -152000, "y": 98000, "z": 4200},
                                                           {"name": "Luigi", "online": False}]})
        if p == "/api/admin/items":
            return self.send_json({"ok": True, "items": ITEMS})
        if p == "/api/admin/log":
            return self.send_json({"ok": True, "log": log[::-1]})
        if p in ("/api/admin/give", "/api/admin/teleport"):
            b = self.body()
            log.append({"at": time.time(), "action": p.rsplit("/", 1)[1], "player": b.get("player"), "item": b.get("item") or b.get("to") or "",
                        "count": b.get("amount", 0), "result": "ok"})
            return self.send_json({"ok": True, "msg": "ok"})
        if p in ("/api/admin/noclip", "/api/admin/collectall"):
            if OLD:
                return self.send_json({"ok": False, "error": "Unknown admin route"}, 404)
            b = self.body()
            if p.endswith("noclip"):
                log.append({"at": time.time(), "action": "noclip", "player": b.get("player"), "item": "on" if b.get("on") else "off", "count": 0, "result": "ok"})
                return self.send_json({"ok": True, "msg": "Noclip %s for %s" % ("on" if b.get("on") else "off", b.get("player"))})
            if b.get("dryRun"):
                return self.send_json({"ok": True, **left})
            got = dict(left)
            for k in left:
                left[k] = 0
            log.append({"at": time.time(), "action": "collectall", "player": b.get("player"), "item": "", "count": sum(got.values()), "result": "ok"})
            return self.send_json({"ok": True, **got})
        if p.startswith("/api/admin/area"):
            if OLD:
                return self.send_json({"ok": False, "error": "Unknown admin route"}, 404)
            if p == "/api/admin/area/history":
                return self.send_json({"ok": True, "list": history[::-1]})
            b = self.body()
            if p == "/api/admin/area/undo":
                h = next((h for h in history if h["save"] == b.get("save")), None)
                if not h:
                    return self.send_json({"ok": False, "error": "That isn't one of the area delete safety saves"}, 400)
                now = "BeforeUndo_%d" % time.time()
                saves[now] = copy.deepcopy(base)
                base = copy.deepcopy(saves[h["save"]])
                h["undone"] = True
                log.append({"at": time.time(), "action": "areaundo", "player": "", "item": h["save"], "count": 0, "result": "loading"})
                return self.send_json({"ok": True, "save": h["save"], "nowSave": now, "msg": "Loading"})
            if not all(k in b for k in ("x1", "y1", "x2", "y2")):
                return self.send_json({"ok": False, "error": "Send the box"}, 400)
            a = {**b, "x1": min(b["x1"], b["x2"]), "x2": max(b["x1"], b["x2"]), "y1": min(b["y1"], b["y2"]), "y2": max(b["y1"], b["y2"])}
            if p == "/api/admin/area/preview":
                return self.send_json(preview(a))
            if p == "/api/admin/area/delete":
                take, _ = find(a)
                if len(take) != b.get("expect"):
                    return self.send_json({"ok": False, "error": "The area changed since the preview (%s then, %d now). Look again before deleting." % (b.get("expect"), len(take))})
                save = "BeforeAreaDelete_%d" % (time.time() * 1000)
                saves[save] = copy.deepcopy(base)
                ref = refund(take) if b.get("refundTo") != "none" else []
                base = [x for x in base if x not in take]
                history.append({"at": time.time(), "save": save, "removed": len(take), "refundTo": b.get("refundTo"), "area": a, "undone": False})
                log.append({"at": time.time(), "action": "areadelete", "player": b.get("refundTo"), "item": "box", "count": len(take), "result": "ok, undo save " + save})
                total = sum(r["amount"] for r in ref)
                to_inv = min(total, 200) if b.get("refundTo") not in ("area", "none") else 0
                return self.send_json({"ok": True, "removed": len(take), "save": save, "refundTo": b.get("refundTo"), "refund": ref,
                                       "toInventory": to_inv, "toCrates": total - to_inv, "crates": math.ceil((total - to_inv) / 1500) if total - to_inv else 0})
        if p.startswith("/api/admin/ground") or p.startswith("/api/admin/spawn"):
            if OLD:
                return self.send_json({"ok": False, "error": "Unknown admin route"}, 404)
            if p == "/api/admin/ground":
                from urllib.parse import parse_qs, urlparse
                obj, status = ground(parse_qs(urlparse(self.path).query))
                return self.send_json(obj, status)
            if p == "/api/admin/spawn/history":
                return self.send_json({"ok": True, "list": [{"tag": t, **v} for t, v in spawns.items()][::-1]})
            b = self.body()
            if p == "/api/admin/spawn/undo":
                h = spawns.pop(b.get("tag"), None)
                if not h:
                    return self.send_json({"ok": False, "error": "No such tag"}, 400)
                log.append({"at": time.time(), "action": "spawnundo", "player": "", "item": b.get("tag"), "count": h["count"], "result": "ok"})
                return self.send_json({"ok": True, "removed": h["count"], "missing": 0})
            if p == "/api/admin/spawn":
                pieces = b.get("pieces") or []
                bad = [{"i": i, "c": q.get("c", ""), "why": "no class"} for i, q in enumerate(pieces) if not str(q.get("c", "")).startswith("/Game/") or len(q.get("t") or []) != 7]
                if b.get("dryRun"):
                    return self.send_json({"ok": True, "spawned": 0, "checked": len(pieces), "failed": bad[:50]})
                tag = b.get("tag") or "untagged"
                h = spawns.setdefault(tag, {"at": time.time(), "count": 0, "save": "BeforeSpawn_%s" % tag})
                h["count"] += len(pieces) - len(bad)
                log.append({"at": time.time(), "action": "spawn", "player": "", "item": tag, "count": len(pieces) - len(bad), "result": "ok"})
                return self.send_json({"ok": True, "spawned": len(pieces) - len(bad), "failed": bad[:50], "save": h["save"]})
        return self.send_json({"ok": False, "error": "Unknown admin route"}, 404)

    def do_GET(self):
        if self.path.startswith("/api/admin"):
            return self.admin("GET")
        if self.path.split("?")[0] == "/api/satisfactory":
            return self.send_json({"at": time.time(), "state": {"serverGameState": {"activeSessionName": "Losers Inc", "numConnectedPlayers": 2,
                                   "averageTickRate": 28.6, "techTier": 4}}})
        if self.path.startswith("/api/satisfactory/world"):
            return self.send_json(world())
        if self.path.startswith("/api/satisfactory/nodes"):
            return self.send_json({"v": 1, "nodes": [{"id": 1, "kind": "ore", "res": "Iron Ore", "purity": "pure", "x": 60000, "y": 90000, "z": 0, "taken": False}]})
        return super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/admin"):
            return self.admin("POST")
        self.send_json({"ok": False}, 404)


if __name__ == "__main__":
    print("admin mock on http://localhost:%d/satisfactory/admin/  key %s%s" % (PORT, KEY, "  (old mod: no area routes)" if OLD else ""))
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
