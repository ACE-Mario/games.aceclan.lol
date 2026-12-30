"""Stand-in for the ACE Stats mod's blueprint API (spec: satisfactory/blueprints/API.md), for testing the page and the
organiser app's Share button without the game server.

    python tools/satisfactory/blueprint_api_mock.py [folder-with-blueprints] [--port 5077]

Serves the repo at http://localhost:5077 (open /satisfactory/blueprints/) and the API under /api/blueprints, using the
given folder as the server's blueprints folder (default: a temp folder). /api/satisfactory returns a small fake
storage snapshot so the "We have" column shows.
"""
import json, os, re, sys, tempfile, time, shutil
from email.parser import BytesParser
from email.policy import HTTP
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
args = [a for a in sys.argv[1:] if not a.startswith("--")]
PORT = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 5077
FOLDER = os.path.abspath(args[0]) if args else tempfile.mkdtemp(prefix="ace-bp-")
META = os.path.join(FOLDER, "ace-blueprints.json")
BAD = re.compile(r'[\\/:*?"<>|\x00-\x1f]')
MAX_SBP, MAX_CFG, PER_HOUR, MAX_COUNT = 4 * 1024 * 1024, 64 * 1024, 20, 300
hits = {}


def meta():
    try:
        return json.load(open(META, encoding="utf-8"))
    except Exception:
        return {}


def save_meta(m):
    json.dump(m, open(META, "w", encoding="utf-8"), indent=1)


def listing():
    m = meta()
    out = []
    for f in sorted(os.listdir(FOLDER)):
        if not f.endswith(".sbp"):
            continue
        n = f[:-4]
        cfg = os.path.join(FOLDER, n + ".sbpcfg")
        if not os.path.exists(cfg):
            continue
        e = m.get(n, {})
        out.append({"name": n, "sbp": os.path.getsize(os.path.join(FOLDER, f)), "cfg": os.path.getsize(cfg),
                    "modified": int(os.path.getmtime(os.path.join(FOLDER, f))), "added": e.get("added"),
                    "by": e.get("by", ""), "tags": e.get("tags", []), "note": e.get("note", ""),
                    "versions": len(e.get("versions", []))})
    return out


def clean_tags(t):
    if isinstance(t, str):
        t = t.split(",")
    seen = []
    for x in t or []:
        x = str(x).strip().lower()[:24]
        if x and x not in seen:
            seen.append(x)
    return seen[:8]


def sane_sbp(b):
    # headerVersion, saveVersion, buildVersion, designer x/y/z (4..8 cells)
    if len(b) < 24:
        return False
    v = [int.from_bytes(b[i:i + 4], "little", signed=True) for i in range(0, 24, 4)]
    return 0 < v[0] < 100 and 0 < v[1] < 1000 and all(3 <= d <= 16 for d in v[3:6])


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/blueprints":
            return self.send_json(200, {"session": "Loser Inc", "restartNeeded": True, "blueprints": listing()})
        if u.path == "/api/blueprints/versions":
            n = parse_qs(u.query).get("name", [""])[0]
            return self.send_json(200, {"name": n, "versions": list(reversed(meta().get(n, {}).get("versions", [])))})
        if u.path == "/api/blueprints/file":
            q = parse_qs(u.query)
            n, ext, ver = q.get("name", [""])[0], q.get("ext", [""])[0], q.get("version", [""])[0]
            p = os.path.join(FOLDER, "_versions", n, ver + "." + ext) if ver.isdigit() else os.path.join(FOLDER, n + "." + ext)
            if BAD.search(n) or ext not in ("sbp", "sbpcfg") or not os.path.exists(p):
                return self.send_json(404, {"ok": False, "error": "No such blueprint"})
            b = open(p, "rb").read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            return self.wfile.write(b)
        if u.path == "/api/blueprints/deleted":
            return self.send_json(200, {"deleted": bin_list()})
        if u.path == "/api/satisfactory":
            return self.send_json(200, {"at": int(time.time()), "storage": {"Concrete": 500, "Iron Plate": 60, "Iron Rod": 300},
                                        "factory": {"buildings": [{"name": "Constructor", "recipe": "Screw", "x": 1000 * i, "y": -200, "inputs": [], "outputs": [], "producing": True} for i in range(-3, 4)]},
                                        "players": [], "power": [], "state": {"activeSessionName": "Loser Inc"},
                                        "containers": [{"name": "Box", "items": [{"item": "Wire", "count": 100}, {"item": "Iron Plate", "count": 20}]}]})
        return super().do_GET()

    def do_POST(self):
        u = urlparse(self.path)
        n = int(self.headers.get("Content-Length") or 0)
        if n > MAX_SBP + MAX_CFG + 16384:
            return self.send_json(413, {"ok": False, "error": "Too big (4 MB max)"})
        body = self.rfile.read(n)
        ip = self.client_address[0]
        if u.path == "/api/blueprints/upload":
            now = time.time()
            hits[ip] = [t for t in hits.get(ip, []) if now - t < 3600]
            if len(hits[ip]) >= PER_HOUR:
                return self.send_json(429, {"ok": False, "error": "Too many uploads, try again in a bit."})
            msg = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + self.headers["Content-Type"].encode() + b"\r\n\r\n" + body)
            f = {}
            for part in msg.iter_parts():
                f[part.get_param("name", header="content-disposition")] = (part.get_filename(), part.get_payload(decode=True) or b"")
            sbp, cfg = f.get("sbp", (None, b""))[1], f.get("sbpcfg", (None, b""))[1]
            name = (f.get("name", (None, b""))[1].decode("utf-8", "replace").strip() or (f.get("sbp", ("",))[0] or "")[:-4]).strip()
            if not name or len(name) > 64 or BAD.search(name) or name.startswith("."):
                return self.send_json(400, {"ok": False, "error": "Bad name"})
            if not sbp or not cfg or len(sbp) > MAX_SBP or len(cfg) > MAX_CFG or not sane_sbp(sbp):
                return self.send_json(400, {"ok": False, "error": "Needs a real .sbp and .sbpcfg"})
            exists = os.path.exists(os.path.join(FOLDER, name + ".sbp"))
            overwrite = f.get("overwrite", (None, b""))[1] == b"1"
            if exists and not overwrite:
                return self.send_json(409, {"ok": False, "error": "A blueprint with that name is already on the server."})
            if not exists and len(listing()) >= MAX_COUNT:
                return self.send_json(400, {"ok": False, "error": "The server's blueprint folder is full."})
            m = meta()
            e = m.get(name, {})
            if exists:  # keep the old files as a version
                vdir = os.path.join(FOLDER, "_versions", name)
                os.makedirs(vdir, exist_ok=True)
                stamp = str(int(os.path.getmtime(os.path.join(FOLDER, name + ".sbp"))))
                for ext in ("sbp", "sbpcfg"):
                    shutil.copy2(os.path.join(FOLDER, name + "." + ext), os.path.join(vdir, stamp + "." + ext))
                e.setdefault("versions", []).append({"at": int(stamp), "by": e.get("by", "")})
            open(os.path.join(FOLDER, name + ".sbp"), "wb").write(sbp)
            open(os.path.join(FOLDER, name + ".sbpcfg"), "wb").write(cfg)
            text = lambda k, lim: f.get(k, (None, b""))[1].decode("utf-8", "replace").strip()[:lim]
            e.update({"by": text("by", 32) or e.get("by", ""), "tags": clean_tags(text("tags", 200)) or e.get("tags", []),
                      "note": text("note", 500) or e.get("note", "")})
            e.setdefault("added", int(time.time()))
            m[name] = e
            save_meta(m)
            hits[ip].append(now)
            return self.send_json(200, {"ok": True, "name": name})
        try:
            j = json.loads(body or b"{}")
        except Exception:
            return self.send_json(400, {"ok": False, "error": "Bad JSON"})
        name = str(j.get("name", ""))
        if u.path == "/api/blueprints/restore":
            return self.restore(name, j)
        if BAD.search(name) or not os.path.exists(os.path.join(FOLDER, name + ".sbp")):
            return self.send_json(404, {"ok": False, "error": "No such blueprint"})
        m = meta()
        if u.path == "/api/blueprints/meta":
            e = m.setdefault(name, {})
            e.update({"by": str(j.get("by", ""))[:32], "tags": clean_tags(j.get("tags")), "note": str(j.get("note", ""))[:500]})
            save_meta(m)
            return self.send_json(200, {"ok": True})
        if u.path == "/api/blueprints/delete":
            d = os.path.join(FOLDER, "_deleted")
            os.makedirs(d, exist_ok=True)
            at = int(time.time())
            for ext in ("sbp", "sbpcfg"):
                shutil.move(os.path.join(FOLDER, name + "." + ext), os.path.join(d, f"{name}.{at}.{ext}"))
            # keep its library entry (maker, tags, note, versions) next to the files so Restore can bring it back
            json.dump(m.pop(name, {}), open(os.path.join(d, f"{name}.{at}.json"), "w", encoding="utf-8"))
            save_meta(m)
            return self.send_json(200, {"ok": True})
        return self.send_json(404, {"ok": False, "error": "Unknown route"})

    def restore(self, name, j):
        """POST /api/blueprints/restore {name, at}: move a deleted blueprint back (409 if that name is taken again)."""
        at = str(int(j.get("at") or 0))
        d = os.path.join(FOLDER, "_deleted")
        src = {ext: os.path.join(d, f"{name}.{at}.{ext}") for ext in ("sbp", "sbpcfg")}
        if BAD.search(name) or not all(os.path.exists(x) for x in src.values()):
            return self.send_json(404, {"ok": False, "error": "That one isn't in the bin"})
        if os.path.exists(os.path.join(FOLDER, name + ".sbp")):
            return self.send_json(409, {"ok": False, "error": "A blueprint with that name is on the server again. Rename or delete it first."})
        for ext, x in src.items():
            shutil.move(x, os.path.join(FOLDER, name + "." + ext))
        m = meta()
        side = os.path.join(d, f"{name}.{at}.json")
        try:
            m[name] = json.load(open(side, encoding="utf-8"))
            os.remove(side)
        except Exception:
            m.setdefault(name, {"added": int(time.time())})
        save_meta(m)
        return self.send_json(200, {"ok": True, "name": name})


def bin_list():
    """Deleted blueprints, newest first: [{name, at, by}] from _deleted/<name>.<unix>.sbp (+ .json with its entry)."""
    d = os.path.join(FOLDER, "_deleted")
    out = []
    for f in os.listdir(d) if os.path.isdir(d) else []:
        mm = re.match(r"^(.*)\.(\d+)\.sbp$", f)
        if not mm or not os.path.exists(os.path.join(d, f"{mm[1]}.{mm[2]}.sbpcfg")):
            continue
        try:
            e = json.load(open(os.path.join(d, f"{mm[1]}.{mm[2]}.json"), encoding="utf-8"))
        except Exception:
            e = {}
        out.append({"name": mm[1], "at": int(mm[2]), "by": e.get("by", "")})
    return sorted(out, key=lambda x: -x["at"])


if __name__ == "__main__":
    print(f"Blueprints folder: {FOLDER}\nhttp://localhost:{PORT}/satisfactory/blueprints/")
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
