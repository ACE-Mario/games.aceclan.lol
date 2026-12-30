"""ACE Hangout build mode: friends build a room together, then save it as a new Hangout room.

A build session is an ordinary game room (a 4-letter code). Its state is a draft room: a floor size and a list
of items (walls, floors, furniture, lights, doors, game cabinets, decorations). Edits are small and frequent, so
they go through relay() ("live" messages): the server checks each one, keeps it, and passes it on to everyone
else in the session. Only joining, saving and undo send the whole draft.

Saved rooms are plain JSON files in server/saved/hangout/rooms/<id>.json. The Hangout loads them with its
data-room builder (hangout/rooms/_data.js). They are listed at /api/hangoutbuild/list, and one is read with
/api/hangoutbuild/lookup/room?id=<id>.

The Hangout's world layout (where rooms sit on the map, and which door leads to which) is
server/saved/hangout/world.json. Jerry's Hangout map page writes it; read it at /api/hangoutbuild/lookup/world.

Minecraft builds (the Minecraft Import Room): the page reads a .litematic, Create .nbt or .schem file itself
(hangout/build/schematic.js) and uploads the block model to /api/hangoutbuild/upload. It's checked here and kept as
server/saved/hangout/vox/<id>.json (the id is a hash of it, so the same build uploaded twice is one file). Items of
kind "mcbuild" point at it with props.src; the page loads it from /api/hangoutbuild/asset/vox/<id>.json.
"""
import base64
import hashlib
import json
import math
import os
import random
import re
import threading
import time

SAVE_ROOT = os.environ.get("ACE_HANGOUT_DIR") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved", "hangout")
ROOMS_DIR = os.path.join(SAVE_ROOT, "rooms")
DRAFTS_DIR = os.path.join(SAVE_ROOT, "drafts")
OLD_DIR = os.path.join(SAVE_ROOT, "old")          # the version a save replaced, so nothing is ever lost
WORLD_FILE = os.path.join(SAVE_ROOT, "world.json")
VOX_DIR = os.path.join(SAVE_ROOT, "vox")

FORMAT = 1
MAX_ITEMS = 900
MAX_ROOMS = 400
MAX_NAME = 40
MIN_SIZE, MAX_SIZE = 6, 160                       # metres across (big enough for a Minecraft build)
MAX_UNDO = 80
MAX_BATCH = 200                                    # things one edit may touch (a pasted or moved group)
DRAFT_SAVE_AFTER = 4                               # seconds after the last edit
DRAFT_KEEP_DAYS = 14

TYPES = ("wall", "floor", "furniture", "light", "door", "cabinet", "deco", "import")
KIND = re.compile(r"^[a-z0-9_-]{1,24}$")
ITEM_ID = re.compile(r"^[A-Za-z0-9_-]{4,24}$")
ROOM_ID = re.compile(r"^[a-z0-9][a-z0-9-]{1,23}$")         # the Hangout's area ids are at most 24 characters
DOOR_REF = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}(\.[A-Za-z0-9_-]{1,24})?$")   # a room, or room.door
COLOUR = re.compile(r"^#[0-9a-fA-F]{6}$")
VOX_ID = re.compile(r"^[a-f0-9]{16}$")
BLOCK_STATE = re.compile(r"^[a-z0-9_.-]{1,40}:[a-z0-9_./-]{1,80}(\[[a-z0-9_=,.-]{0,300}\])?$")
VOX_MAX_SIDE = 256
VOX_MAX_SOLID = 600_000
VOX_MAX_PALETTE = 4000
VOX_MAX_BYTES = 12_000_000
THEMES = ("lounge", "neon", "wood", "stone", "space", "grass", "white")

# Item settings (props) the builder may set, and how each is checked.
NUM_PROPS = {"w": (0.05, 60), "h": (0.05, 20), "d": (0.05, 60), "intensity": (0, 6), "range": (1, 60),
             "scale": (0.2, 6), "vw": (1, 256), "vh": (1, 256), "vd": (1, 256)}
TEXT_PROPS = {"text": 48, "label": 32, "mat": 20}
COLOUR_PROPS = ("color", "color2")
BOOL_PROPS = ("solid", "window", "hidden")


def clean_text(value, limit):
    text = re.sub(r"[\x00-\x1f\x7f<>]", " ", str(value or ""))
    return re.sub(r" {2,}", " ", text).strip()[:limit]


def slug_of(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40].strip("-")


def new_id(n=8):
    abc = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(random.choice(abc) for _ in range(n))


def num(value, lo, hi, default=0.0):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return default
    if math.isnan(v) or math.isinf(v):
        return default
    return round(max(lo, min(hi, v)), 3)


def clean_item(raw, size):
    """A builder's item, checked and trimmed. Returns None if it isn't a usable item."""
    if not isinstance(raw, dict):
        return None
    iid, typ, kind = str(raw.get("id", "")), str(raw.get("type", "")), str(raw.get("kind", ""))
    if not ITEM_ID.match(iid) or typ not in TYPES or not KIND.match(kind):
        return None
    half_w, half_d = size[0] / 2 + 2, size[1] / 2 + 2
    item = {"id": iid, "type": typ, "kind": kind,
            "x": num(raw.get("x"), -half_w, half_w), "y": num(raw.get("y"), -260 if typ == "import" else -2, 30),
            "z": num(raw.get("z"), -half_d, half_d),
            "rot": num(raw.get("rot"), -math.tau * 4, math.tau * 4) % math.tau}
    item["rot"] = round(item["rot"], 4)
    props = raw.get("props") if isinstance(raw.get("props"), dict) else {}
    out = {}
    for k, (lo, hi) in NUM_PROPS.items():
        if k in props:
            out[k] = num(props[k], lo, hi, lo)
    for k, limit in TEXT_PROPS.items():
        if k in props:
            t = clean_text(props[k], limit)
            if t:
                out[k] = t
    for k in COLOUR_PROPS:
        if isinstance(props.get(k), str) and COLOUR.match(props[k]):
            out[k] = props[k].lower()
    for k in BOOL_PROPS:
        if k in props:
            out[k] = bool(props[k])
    if typ == "door":
        to = str(props.get("to", "")).strip()
        if to and DOOR_REF.match(to):
            out["to"] = to
    if typ == "import":
        src = str(props.get("src", ""))
        if VOX_ID.match(src):
            out["src"] = src
    if typ == "cabinet":
        game = str(props.get("game", "")).strip().lower()
        if re.fullmatch(r"[a-z0-9_-]{1,30}", game):
            out["game"] = game
    if out:
        item["props"] = out
    return item


def clean_spawn(raw, size):
    raw = raw if isinstance(raw, dict) else {}
    return {"x": num(raw.get("x"), -size[0] / 2, size[0] / 2), "z": num(raw.get("z"), -size[1] / 2, size[1] / 2),
            "facing": num(raw.get("facing"), -math.tau, math.tau) % math.tau}


def clean_size(raw, default=(16, 16)):
    try:
        w, d = raw
    except (TypeError, ValueError):
        return list(default)
    return [int(num(w, MIN_SIZE, MAX_SIZE, default[0])), int(num(d, MIN_SIZE, MAX_SIZE, default[1]))]


# ---- Files ---------------------------------------------------------------------------------
_file_lock = threading.Lock()


def _write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, separators=(",", ":"))
    os.replace(tmp, path)


def _read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def room_path(rid):
    return os.path.join(ROOMS_DIR, rid + ".json")


def saved_rooms():
    """Every saved room's summary, newest first."""
    out = []
    try:
        files = sorted(f for f in os.listdir(ROOMS_DIR) if f.endswith(".json"))
    except OSError:
        files = []
    for f in files:
        data = _read_json(os.path.join(ROOMS_DIR, f))
        if not isinstance(data, dict) or data.get("id") != f[:-5]:
            continue
        out.append({"id": data["id"], "name": data.get("name") or data["id"], "author": data.get("author", ""),
                    "file": "_data.js", "data": "/api/hangoutbuild/lookup/room?id=" + data["id"],
                    "builders": data.get("builders", []), "size": data.get("size"), "theme": data.get("theme"),
                    "items": len(data.get("items") or []), "updated": data.get("updated", 0),
                    "doors": [{"id": i["id"], "label": (i.get("props") or {}).get("label", ""),
                               "x": i["x"], "z": i["z"], "rot": i["rot"]}
                              for i in data.get("items") or [] if i.get("type") == "door"]})
    out.sort(key=lambda r: -r["updated"])
    return out


def load_room(rid):
    if not ROOM_ID.match(rid or ""):
        return None
    data = _read_json(room_path(rid))
    return data if isinstance(data, dict) and data.get("id") == rid else None


def read_world():
    data = _read_json(WORLD_FILE)
    if not isinstance(data, dict):
        return {"rooms": {}, "links": [], "updated": 0}
    try:
        data["updated"] = int(os.path.getmtime(WORLD_FILE))
    except OSError:
        pass
    return data


def code_rooms():
    """The Hangout's built-in rooms (hangout/rooms/*.js): saved rooms can't take their names."""
    folder = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "hangout", "rooms")
    try:
        names = {f[:-3] for f in os.listdir(folder) if f.endswith(".js")}
    except OSError:
        names = set()
    return names | {"lounge", "arcade", "trophies", "casino"}


def free_room_id(name):
    base = (slug_of(name) or "room")[:18].strip("-") or "room"
    if len(base) < 2:                              # room ids are at least 2 characters ("A" would save but never load)
        base = "room-" + base
    if base.startswith("build") or base.startswith("_"):
        base = "my-" + base
    taken = code_rooms()
    rid, n = base, 2
    while os.path.exists(room_path(rid)) or rid in taken:
        rid = f"{base}-{n}"
        n += 1
    return rid


def prune_drafts():
    cutoff = time.time() - DRAFT_KEEP_DAYS * 86400
    try:
        for f in os.listdir(DRAFTS_DIR):
            p = os.path.join(DRAFTS_DIR, f)
            if os.path.getmtime(p) < cutoff:
                os.remove(p)
    except OSError:
        pass


def check_vox(raw):
    """A block model from the page (see hangout/build/schematic.js), checked and tidied. Returns (model, None) or
    (None, a reason). Decodes the runs to be sure they fill the build exactly and only use its own palette."""
    if not isinstance(raw, dict) or raw.get("v") != 1:
        return None, "That isn't a Minecraft build."
    size = raw.get("size")
    if not (isinstance(size, list) and len(size) == 3 and all(isinstance(n, int) and 1 <= n <= VOX_MAX_SIDE for n in size)):
        return None, f"A Minecraft build can be at most {VOX_MAX_SIDE} blocks along each side."
    palette = raw.get("palette")
    if not (isinstance(palette, list) and 2 <= len(palette) <= VOX_MAX_PALETTE and palette[0] == "minecraft:air"
            and all(isinstance(p, str) and BLOCK_STATE.match(p) for p in palette)):
        return None, "That build's block list doesn't look right."
    try:
        data = base64.b64decode(str(raw.get("rle", "")), validate=True)
    except (ValueError, TypeError):
        return None, "That build's blocks don't look right."
    volume = size[0] * size[1] * size[2]
    pos, filled, solid, n = 0, 0, 0, len(data)

    def varint():
        nonlocal pos
        v = shift = 0
        while True:
            if pos >= n or shift > 28:
                raise ValueError("short")
            b = data[pos]
            pos += 1
            v |= (b & 127) << shift
            shift += 7
            if not b & 128:
                return v
    try:
        while pos < n:
            idx, run = varint(), varint()
            if idx >= len(palette) or run < 1:
                raise ValueError("bad run")
            filled += run
            if idx:
                solid += run
            if filled > volume:
                raise ValueError("too long")
    except ValueError:
        return None, "That build's blocks don't look right."
    if filled != volume:
        return None, "That build's blocks don't look right."
    if not solid:
        return None, "That build is empty."
    if solid > VOX_MAX_SOLID:
        return None, f"That build has {solid:,} blocks. The most is {VOX_MAX_SOLID:,}."
    name = clean_text(raw.get("name"), MAX_NAME) or "Minecraft build"
    source = raw.get("from") if raw.get("from") in ("litematic", "create", "sponge") else "litematic"
    return {"v": 1, "name": name, "from": source, "size": size, "palette": palette, "rle": base64.b64encode(data).decode(),
            "count": solid}, None


def save_vox(model):
    """Keep a checked model. The id is a hash of its blocks, so the same build twice is one file."""
    key = json.dumps([model["size"], model["palette"], model["rle"]], separators=(",", ":"))
    vid = hashlib.sha1(key.encode()).hexdigest()[:16]
    path = os.path.join(VOX_DIR, vid + ".json")
    if not os.path.exists(path):
        _write_json(path, {**model, "id": vid, "created": int(time.time())})
    return vid


ACTIVE = {}          # build session code -> {"name", "base", "builders"}: what /list shows as "building now"


# ---- The game --------------------------------------------------------------------------------
class HangoutBuild:
    id = "hangoutbuild"
    name = "ACE Hangout build mode"

    def new_state(self, options=None):
        options = options or {}
        s = {"name": "New room", "base": None, "size": [16, 16], "theme": "lounge", "spawn": {"x": 0, "z": 4, "facing": math.pi},
             "items": {}, "order": [], "undo": [], "redo": [], "holds": {}, "names": {}, "builders": [], "author": "",
             "log": [], "rev": 0, "saved": None, "dirty": False, "changed": 0.0, "draft": None}
        base = str(options.get("edit") or "")
        draft = str(options.get("draft") or "")
        src = None
        if base:
            src = load_room(base)
            if src:
                s["base"] = base
        elif re.fullmatch(r"[A-Za-z0-9]{6,12}", draft):
            src = _read_json(os.path.join(DRAFTS_DIR, draft + ".json"))
            if isinstance(src, dict):
                s["base"] = src.get("base") if ROOM_ID.match(str(src.get("base") or "")) else None
                s["draft"] = draft
        if isinstance(src, dict):
            s["size"] = clean_size(src.get("size"))
            s["name"] = clean_text(src.get("name"), MAX_NAME) or s["name"]
            s["theme"] = src.get("theme") if src.get("theme") in THEMES else "lounge"
            s["spawn"] = clean_spawn(src.get("spawn"), s["size"])
            s["author"] = clean_text(src.get("author"), 20)
            s["builders"] = [clean_text(b, 20) for b in (src.get("builders") or [])][:30]
            for raw in (src.get("items") or [])[:MAX_ITEMS]:
                item = clean_item(raw, s["size"])
                if item and item["id"] not in s["items"]:
                    s["items"][item["id"]] = item
                    s["order"].append(item["id"])
        else:
            if options.get("name"):
                s["name"] = clean_text(options.get("name"), MAX_NAME) or s["name"]
            if options.get("size"):
                s["size"] = clean_size(options.get("size"))
            if options.get("theme") in THEMES:
                s["theme"] = options["theme"]
            s["spawn"] = {"x": 0, "z": s["size"][1] / 2 - 2, "facing": math.pi}
        if not s["draft"]:
            s["draft"] = new_id(8)
        return s

    def default_seat(self, room):
        return {}

    def _log(self, s, text):
        s["log"].append({"text": text, "t": int(time.time())})
        del s["log"][:-30]

    def _changed(self, s):
        s["rev"] += 1
        s["dirty"] = True
        s["changed"] = time.time()

    def _builder(self, room, s, pid):
        name = room.players[pid]["name"]
        s["names"][pid] = name
        if name not in s["builders"]:
            s["builders"].append(name)
            del s["builders"][:-30]
        return name

    # One edit, used by live edits, undo and redo. Returns (message for everyone else, the edit that undoes it).
    # Every edit hands back its own inverse, so undo and redo are the same thing run the other way: undoing pushes
    # the inverse onto that builder's redo list, redoing pushes it back onto their undo list.
    def _apply(self, s, op, pid):
        kind = op.get("k")
        if kind == "put":
            item = clean_item(op.get("item"), s["size"])
            if not item:
                return None, None
            old = s["items"].get(item["id"])
            if not old and len(s["items"]) >= MAX_ITEMS:
                return None, None
            s["items"][item["id"]] = item
            if not old:
                s["order"].append(item["id"])
            self._changed(s)
            return {"k": "put", "item": item}, ({"k": "put", "item": old} if old else {"k": "del", "ids": [item["id"]]})
        if kind == "del":
            ids = op.get("ids") if isinstance(op.get("ids"), list) else [op.get("id")]
            gone = []
            for iid in ids[:MAX_BATCH]:
                old = s["items"].pop(str(iid), None)
                if old:
                    s["order"].remove(old["id"])
                    s["holds"].pop(old["id"], None)
                    gone.append(old)
            if not gone:
                return None, None
            self._changed(s)
            return {"k": "del", "ids": [g["id"] for g in gone]}, {"k": "putmany", "items": gone}
        if kind == "putmany":                      # moving, turning or pasting several things at once (one undo step)
            done, olds, new_ids = [], [], []
            for raw in (op.get("items") or [])[:MAX_BATCH]:
                item = clean_item(raw, s["size"])
                if not item or (item["id"] not in s["items"] and len(s["items"]) >= MAX_ITEMS):
                    continue
                old = s["items"].get(item["id"])
                if old:
                    olds.append(old)
                else:
                    s["order"].append(item["id"])
                    new_ids.append(item["id"])
                s["items"][item["id"]] = item
                done.append(item)
            if not done:
                return None, None
            self._changed(s)
            # Undo: take away the new ones and put the old versions of the moved ones back.
            inv = [op_ for op_ in ({"k": "del", "ids": new_ids} if new_ids else None,
                                   {"k": "putmany", "items": olds} if olds else None) if op_]
            return {"k": "putmany", "items": done}, (inv[0] if len(inv) == 1 else {"k": "batch", "ops": inv})
        if kind == "batch":                        # several of the above as one step (only made by the server)
            outs, invs = [], []
            for sub in (op.get("ops") or [])[:4]:
                if isinstance(sub, dict) and sub.get("k") in ("put", "del", "putmany", "meta"):
                    out, inv = self._apply(s, sub, pid)
                    if out:
                        outs.append(out)
                        invs.insert(0, inv)        # undo in the opposite order
            if not outs:
                return None, None
            return {"k": "batch", "ops": outs}, {"k": "batch", "ops": invs}
        if kind == "meta":
            before = {"name": s["name"], "size": list(s["size"]), "theme": s["theme"], "spawn": dict(s["spawn"])}
            if "name" in op:
                s["name"] = clean_text(op.get("name"), MAX_NAME) or s["name"]
            if "size" in op:
                s["size"] = clean_size(op.get("size"), s["size"])
            if op.get("theme") in THEMES:
                s["theme"] = op["theme"]
            if "spawn" in op:
                s["spawn"] = clean_spawn(op.get("spawn"), s["size"])
            after = {"name": s["name"], "size": s["size"], "theme": s["theme"], "spawn": s["spawn"]}
            if after == before:
                return None, None
            self._changed(s)
            return {"k": "meta", **after}, {"k": "meta", **before}
        return None, None

    def _remember(self, s, pid, inv, redo=False):
        """Keep the edit that undoes (or, for redo=True, redoes) what pid just did."""
        if not inv:
            return
        key = "redo" if redo else "undo"
        s.setdefault(key, []).append({"by": pid, "op": inv})
        del s[key][:-MAX_UNDO]

    # ---- Live edits ----------------------------------------------------------------------------
    def relay(self, room, pid, data):
        s = room.state
        kind = data.get("k")
        if kind in ("put", "del", "putmany", "meta"):
            self._builder(room, s, pid)
            out, inv = self._apply(s, data, pid)
            if out:
                self._remember(s, pid, inv)
                s["redo"] = [u for u in s.setdefault("redo", []) if u["by"] != pid]     # a new edit ends what you could redo
                out["by"] = pid
                out["rev"] = s["rev"]
            return out
        if kind == "drag":                         # someone is moving an item: show it moving, don't keep it
            iid = str(data.get("id", ""))
            if iid not in s["items"]:
                return None
            s["holds"][iid] = pid
            return {"k": "drag", "id": iid, "by": pid, "x": num(data.get("x"), -99, 99), "y": num(data.get("y"), -260, 30),
                    "z": num(data.get("z"), -99, 99), "rot": num(data.get("rot"), -99, 99)}
        if kind == "free":
            iid = str(data.get("id", ""))
            if s["holds"].get(iid) == pid:
                del s["holds"][iid]
            return {"k": "free", "id": iid, "by": pid}
        if kind == "ghost":                        # what someone is about to place, and where
            g = data.get("g")
            if g is None:
                return {"k": "ghost", "by": pid, "g": None}
            item = clean_item({**g, "id": "ghost" + pid[:10]}, s["size"]) if isinstance(g, dict) else None
            return {"k": "ghost", "by": pid, "g": item} if item else None
        return None

    # ---- Actions (answered or sent to everyone) ----------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        name = self._builder(room, s, pid)
        if action == "sync":                       # a fresh copy of the whole draft, just for whoever asked
            return {"draft": self._draft(s)}
        if action in ("undo", "redo"):
            # Each builder undoes (and redoes) only their own edits, newest first.
            from_key = action
            mine = [i for i, u in enumerate(s.setdefault(from_key, [])) if u["by"] == pid]
            if not mine:
                return f"Nothing of yours to {action}."
            u = s[from_key].pop(mine[-1])
            _, inv = self._apply(s, u["op"], pid)
            self._remember(s, pid, inv, redo=action == "undo")
            return None
        if action == "clear":
            if not room.is_host(pid):
                return "Only the session's leader can clear the whole room."
            gone = [s["items"][i] for i in s["order"]]
            if not gone:
                return None
            s["items"], s["order"], s["holds"] = {}, [], {}
            self._remember(s, pid, {"k": "putmany", "items": gone})
            self._log(s, f"{name} cleared the room.")
            self._changed(s)
            return None
        if action == "save":
            return self._save(room, s, pid, name, as_new=bool(data.get("asNew")))
        return "Unknown action."

    def _save(self, room, s, pid, name, as_new):
        if not s["items"]:
            return "Place something first."
        rid = s["base"] if s["base"] and not as_new else None
        with _file_lock:
            if not rid:
                try:
                    count = len([f for f in os.listdir(ROOMS_DIR) if f.endswith(".json")])
                except OSError:
                    count = 0
                if count >= MAX_ROOMS:
                    return f"There are {MAX_ROOMS} saved rooms already. Delete one in Jerry first."
                rid = free_room_id(s["name"])
            old = load_room(rid)
            if old:
                _write_json(os.path.join(OLD_DIR, f"{rid}.{int(time.time())}.json"), old)
            data = {"format": FORMAT, "id": rid, "name": s["name"], "author": (old or {}).get("author") or s["author"] or name,
                    "builders": s["builders"], "created": (old or {}).get("created") or int(time.time()),
                    "updated": int(time.time()), "size": s["size"], "theme": s["theme"], "spawn": s["spawn"],
                    "items": [s["items"][i] for i in s["order"]]}
            _write_json(room_path(rid), data)
        s["base"] = rid
        s["author"] = data["author"]
        s["saved"] = {"id": rid, "name": s["name"], "at": data["updated"], "by": name, "rev": s["rev"]}
        self._log(s, f"{name} saved the room as \"{s['name']}\".")
        print(time.strftime("%H:%M:%S"), f"hangout room {rid} saved by {name} ({len(data['items'])} items)", flush=True)
        return None

    # ---- Keeping drafts, so a build survives everyone leaving or a restart ---------------------
    def tick(self, room, now):
        s = room.state
        if s["dirty"] and now - s["changed"] >= DRAFT_SAVE_AFTER:
            s["dirty"] = False
            data = {"id": s["draft"], "base": s["base"], "name": s["name"], "size": s["size"], "theme": s["theme"],
                    "spawn": s["spawn"], "author": s["author"], "builders": s["builders"],
                    "items": [s["items"][i] for i in s["order"]], "updated": int(now)}
            try:
                _write_json(os.path.join(DRAFTS_DIR, s["draft"] + ".json"), data)
            except OSError as e:
                print(time.strftime("%H:%M:%S"), f"hangout draft {s['draft']} not saved: {e!r}", flush=True)
            if random.random() < 0.02:
                prune_drafts()
        return False

    # ---- What the page sees ----------------------------------------------------------------------
    def _draft(self, s):
        return {"name": s["name"], "size": s["size"], "theme": s["theme"], "spawn": s["spawn"], "base": s["base"],
                "items": [s["items"][i] for i in s["order"]], "rev": s["rev"], "draftId": s["draft"]}

    def view(self, room, pid):
        s = room.state
        ACTIVE[room.code] = {"name": s["name"], "base": s["base"], "builders": s["builders"][-6:]}
        online = {p for p, v in room.players.items() if v["sids"]}
        return {"draft": self._draft(s), "holds": {k: v for k, v in s["holds"].items() if v in online},
                "saved": s["saved"], "builders": s["builders"], "log": s["log"][-8:],
                "canUndo": any(u["by"] == pid for u in s["undo"]),
                "canRedo": any(u["by"] == pid for u in s.get("redo", [])), "limits": {"items": MAX_ITEMS, "size": [MIN_SIZE, MAX_SIZE]}}

    # ---- Minecraft builds (server.py's /api/hangoutbuild/upload and /asset) ----------------------
    upload_limit = VOX_MAX_BYTES

    def upload(self, room, pid, args, body):
        if args.get("kind") != "vox":
            return {"error": "Unknown upload."}
        try:
            raw = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            return {"error": "That isn't a Minecraft build."}
        model, why = check_vox(raw)
        if why:
            return {"error": why}
        try:
            vid = save_vox(model)
        except OSError as e:
            print(time.strftime("%H:%M:%S"), f"hangout minecraft build not saved: {e!r}", flush=True)
            return {"error": "The games server couldn't save that build."}
        name = room.players.get(pid, {}).get("name", "someone")
        self._log(room.state, f"{name} imported the Minecraft build \"{model['name']}\".")
        print(time.strftime("%H:%M:%S"), f"hangout minecraft build {vid} from {name}: {model['size']} {model['count']} blocks",
              flush=True)
        return {"id": vid, "name": model["name"], "size": model["size"], "count": model["count"], "changed": True}

    def asset(self, key):
        m = re.fullmatch(r"vox/([a-f0-9]{16})\.json", key or "")
        if not m:
            return None
        path = os.path.join(VOX_DIR, m.group(1) + ".json")
        return (path, "application/json") if os.path.isfile(path) else None

    # ---- Saved rooms for the Hangout and Jerry (server.py's /api/hangoutbuild/list and /lookup) --
    def listing(self, online):
        for code in [c for c in ACTIVE if c not in online]:
            ACTIVE.pop(code, None)                 # the session closed
        live = [{"code": c, "people": n, **ACTIVE[c]} for c, n in online.items() if n and c in ACTIVE]
        return {"rooms": saved_rooms(), "max": MAX_ROOMS, "world": read_world(), "live": live}

    def lookup(self, kind, args):
        if kind == "room":
            room = load_room(str(args.get("id", "")))
            return {"room": room} if room else {"error": "No saved room with that id."}
        if kind == "world":
            return read_world()
        if kind == "draft":
            draft = str(args.get("id", ""))
            if not re.fullmatch(r"[A-Za-z0-9]{6,12}", draft):
                return {"error": "No such draft."}
            data = _read_json(os.path.join(DRAFTS_DIR, draft + ".json"))
            return {"draft": {k: data.get(k) for k in ("id", "name", "base", "updated")} if isinstance(data, dict) else None}
        return {"error": "Unknown lookup."}
