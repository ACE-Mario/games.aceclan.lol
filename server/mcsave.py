"""Old Minecraft worlds, read straight from their save folders, for the browser viewer at /mcworld/.

ACE's Minecraft server is gone for good, but its world saves are still on the PC. This module finds them and hands
the page the raw chunk bytes it asks for; the page (mcworld/worker.js) unpacks and draws them itself. Nothing here
ever writes to a save: every route only reads.

Where it looks (environment, optional):
  ACE_MCSAVE_ROOTS   folders to search for worlds, separated by ";"
                     (default G:\\Old MC Server Save;G:\\Minecraft Servers;C:\\Users\\User\\Documents\\Minecraft world backups)
                     Drop any world folder (or a whole server folder) into G:\\Old MC Server Save and it shows up.
A world is any folder with a level.dat in it, up to four folders deep. Paper keeps the Nether and the End next to the
main world as <world>_nether/DIM-1 and <world>_the_end/DIM1; vanilla keeps them inside it as DIM-1 and DIM1. Both work.

server/saved/mcsave/worlds.json (optional) changes what the page lists, by world id:
  {"hide": ["some-id"], "names": {"some-id": "The old SMP"}}

Routes (all GET, all read-only):
  /api/mcsave/worlds                       every world: id, name, version, spawn, dimensions and where regions are
  /api/mcsave/<id>/players                 where each player was standing when they last logged off
  /api/mcsave/<id>/<dim>/chunks?c=x,z;...  up to 64 chunks in one go, as raw region-file bytes (format below)
  /api/mcsave/<id>/<dim>/map/r.<x>.<z>     the overview map of one region (made once, then cached; 202 = not ready)
  /api/mcsave/<id>/<dim>/signs             every sign with writing on it in that dimension, for the viewer's sign search.
                                           The first ask starts one background reader that goes through every region
                                           (only chunks with a sign in them are fully read), saving as it goes to
                                           saved/mcsave/signs/<id>/<dim>.json; until it finishes, the answer has
                                           "building": true and what's been found so far.

Chunk batch format (big-endian), one record per chunk asked for, in the order asked:
  int32 chunk x, int32 chunk z, uint8 compression (0 = no chunk there, 1 gzip, 2 zlib, 3 none, 4 lz4),
  uint32 byte length, then that many bytes (the chunk's NBT, still compressed as it is in the file)
"""
import gzip
import io
import json
import os
import re
import struct
import threading
import time
import zlib

ROOTS = [p for p in os.environ.get(
    "ACE_MCSAVE_ROOTS",
    r"G:\Old MC Server Save;G:\Minecraft Servers;C:\Users\User\Documents\Minecraft world backups").split(";") if p]
SETTINGS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "saved", "mcsave", "worlds.json")
MAX_DEPTH = 4                 # how deep under a root to look for level.dat
RESCAN_SECONDS = 300          # look for new or removed worlds this often (only when someone asks)
MAX_CHUNKS = 64               # chunks per batch request
MAP_WORKERS = 3               # region maps made at the same time
SKIP_DIRS = {"region", "entities", "poi", "data", "playerdata", "advancements", "stats", "datapacks", "plugins",
             "libraries", "logs", "cache", "versions", "players", "Distant_Horizons_server_data", "crash-reports", "config", "mods", "DIM-1", "DIM1", "dimensions"}
DIMS = {"overworld": "", "nether": "DIM-1", "end": "DIM1"}      # dimension -> its folder inside a vanilla world
NEW_DIMS = {"overworld": "overworld", "nether": "the_nether", "end": "the_end"}   # the same, in 26.x worlds


# ---- A small NBT reader (level.dat and player files) -----------------------------------------------------------------
def read_nbt(data):
    """Reads uncompressed NBT bytes into Python values: compounds are dicts, lists and arrays are lists."""
    p = 0

    def take(fmt):
        nonlocal p
        v = struct.unpack_from(fmt, data, p)
        p += struct.calcsize(fmt)
        return v[0]

    def text():
        nonlocal p
        n = take(">H")
        s = data[p:p + n].decode("utf-8", "replace")
        p += n
        return s

    def value(t):
        nonlocal p
        if t == 1: return take(">b")
        if t == 2: return take(">h")
        if t == 3: return take(">i")
        if t == 4: return take(">q")
        if t == 5: return take(">f")
        if t == 6: return take(">d")
        if t == 7:
            n = take(">i"); v = data[p:p + n]; p += n; return v
        if t == 8: return text()
        if t == 9:
            et = take(">b"); n = take(">i"); return [value(et) for _ in range(max(n, 0))]
        if t == 10:
            out = {}
            while True:
                ct = take(">b")
                if ct == 0: return out
                k = text()
                out[k] = value(ct)
        if t == 11:
            n = take(">i"); v = list(struct.unpack_from(f">{n}i", data, p)); p += 4 * n; return v
        if t == 12:
            n = take(">i"); v = list(struct.unpack_from(f">{n}q", data, p)); p += 8 * n; return v
        raise ValueError(f"unknown NBT tag {t}")

    if take(">b") != 10:
        raise ValueError("not NBT")
    text()
    return value(10)


def read_nbt_file(path):
    with open(path, "rb") as f:
        raw = f.read()
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    return read_nbt(raw)


# ---- Finding worlds ---------------------------------------------------------------------------------------------------
def _slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:48] or "world"


def _regions(folder):
    """[(rx, rz, bytes)] for every region file in a region folder."""
    out = []
    try:
        names = os.listdir(folder)
    except OSError:
        return out
    for n in names:
        m = re.fullmatch(r"r\.(-?\d+)\.(-?\d+)\.mca", n)
        if not m:
            continue
        try:
            size = os.path.getsize(os.path.join(folder, n))
        except OSError:
            continue
        if size > 8192:                       # 8 KB is just the empty header: no chunks inside
            out.append((int(m.group(1)), int(m.group(2)), size))
    return out


def _dimension_folders(world):
    """{dim: region folder} for the dimensions this world has, vanilla or Paper layout."""
    found = {}
    parent, base = os.path.split(world)
    for dim, sub in DIMS.items():
        options = [os.path.join(world, sub, "region") if sub else os.path.join(world, "region"),
                   # Minecraft 26.x keeps every dimension under dimensions/minecraft/<name>/region
                   os.path.join(world, "dimensions", "minecraft", NEW_DIMS[dim], "region")]
        if dim == "nether":
            options.append(os.path.join(parent, base + "_nether", "DIM-1", "region"))
        if dim == "end":
            options.append(os.path.join(parent, base + "_the_end", "DIM1", "region"))
        for folder in options:
            if os.path.isdir(folder) and _regions(folder):
                found[dim] = folder
                break
    return found


def _describe(world):
    """What the page needs to know about one world folder, or None if it has no chunks at all."""
    dims = _dimension_folders(world)
    if not dims:
        return None
    info = {"name": os.path.basename(world), "version": None, "data_version": None, "spawn": [0, 80, 0]}
    try:
        data = read_nbt_file(os.path.join(world, "level.dat")).get("Data", {})
        info["name"] = str(data.get("LevelName") or info["name"])
        info["data_version"] = data.get("DataVersion")
        ver = data.get("Version")
        if isinstance(ver, dict):
            info["version"] = ver.get("Name")
        spawn = data.get("spawn")                                   # 1.21.5+: {pos: [x, y, z], dimension, ...}
        if isinstance(spawn, dict) and isinstance(spawn.get("pos"), list) and len(spawn["pos"]) == 3:
            info["spawn"] = [int(v) for v in spawn["pos"]]
        elif "SpawnX" in data:
            info["spawn"] = [int(data.get("SpawnX", 0)), int(data.get("SpawnY", 80)), int(data.get("SpawnZ", 0))]
    except Exception:                                               # an unreadable level.dat still shows the world
        pass
    info["dims"] = {}
    for dim, folder in dims.items():
        regs = _regions(folder)
        info["dims"][dim] = {"regions": [[x, z] for x, z, _ in regs], "bytes": sum(s for _, _, s in regs)}
    return info


class Saves:
    def __init__(self, roots=None, log=None):
        self.roots = roots if roots is not None else ROOTS
        self.log = log
        self.lock = threading.Lock()
        self.worlds = {}           # id -> {"path", "info", "folders"}
        self.scanned = 0.0
        self.map_queue = []        # (region file, cache file) waiting to be turned into an overview map
        self.building = set()
        self.map_threads = []
        self.sign_jobs = {}        # (world id, dim) -> {"done", "total"} while its sign reader runs

    def _settings(self):
        try:
            with open(SETTINGS, encoding="utf-8") as f:
                s = json.load(f)
            return s if isinstance(s, dict) else {}
        except (OSError, ValueError):
            return {}

    def scan(self, force=False):
        with self.lock:
            if not force and time.time() - self.scanned < RESCAN_SECONDS:
                return self.worlds
            settings = self._settings()
            hide = set(settings.get("hide") or [])
            names = settings.get("names") or {}
            found = {}
            for root in self.roots:
                for world in self._walk(root):
                    info = _describe(world)
                    if not info:
                        continue
                    # id: the world's folder name, plus its parent (the server folder) when two would clash
                    wid = _slug(os.path.basename(world))
                    if wid in found:
                        wid = _slug(os.path.basename(os.path.dirname(world)) + "-" + os.path.basename(world))
                    n = 2
                    while wid in found:
                        wid = f"{wid}-{n}"; n += 1
                    if wid in hide:
                        continue
                    if isinstance(names.get(wid), str):
                        info["name"] = names[wid]
                    info["server"] = os.path.basename(os.path.dirname(world))
                    found[wid] = {"path": world, "info": info, "folders": _dimension_folders(world)}
            self.worlds = found
            self.scanned = time.time()
            if self.log:
                self.log(f"Minecraft saves: {len(found)} world(s) found")
            return found

    def _walk(self, root, depth=0):
        """Folders under root that hold a level.dat (a world). Doesn't look inside a world for more worlds."""
        try:
            entries = list(os.scandir(root))
        except OSError:
            return
        if any(e.name == "level.dat" and e.is_file() for e in entries):
            yield root
            return
        if depth >= MAX_DEPTH:
            return
        for e in entries:
            if e.is_dir() and e.name not in SKIP_DIRS and not e.name.startswith("."):
                yield from self._walk(e.path, depth + 1)

    # ---- What the routes hand out --------------------------------------------------------------------------------
    def listing(self):
        worlds = self.scan()
        out = [dict(id=wid, **w["info"]) for wid, w in worlds.items()]
        out.sort(key=lambda w: -sum(d["bytes"] for d in w["dims"].values()))     # the biggest (most played) first
        return out

    def players(self, wid):
        """Each player's last position. Names from the server's usercache.json when it has one."""
        w = self.scan().get(wid)
        if not w:
            return None
        names = {}
        for folder in (os.path.dirname(w["path"]), w["path"]):
            try:
                with open(os.path.join(folder, "usercache.json"), encoding="utf-8") as f:
                    for u in json.load(f):
                        names[str(u.get("uuid", "")).lower()] = u.get("name")
            except (OSError, ValueError, TypeError):
                pass
        out = []
        files = []
        for pdir in (os.path.join(w["path"], "playerdata"), os.path.join(w["path"], "players", "data")):  # old, 26.x
            try:
                files += [(pdir, f) for f in os.listdir(pdir) if f.endswith(".dat")]
            except OSError:
                pass
        for pdir, f in files:
            uuid = f[:-4].lower()
            try:
                d = read_nbt_file(os.path.join(pdir, f))
                pos = d.get("Pos") or []
                if len(pos) != 3:
                    continue
                dim = d.get("Dimension", "minecraft:overworld")
                dim = {0: "overworld", -1: "nether", 1: "end"}.get(dim, str(dim).split(":")[-1].replace("the_", ""))
                rot = d.get("Rotation") or [0, 0]
                when = os.path.getmtime(os.path.join(pdir, f))
                # no usercache.json: show a short id ("Bedrock 1a2b" for Geyser/Floodgate players, whose ids start 0000...)
                fallback = ("Bedrock " + uuid[-4:]) if uuid.startswith("00000000-0000-0000-") else uuid[:8]
                out.append({"name": names.get(uuid) or fallback, "pos": [round(float(v), 1) for v in pos],
                            "yaw": float(rot[0]), "dim": dim if dim in DIMS else "overworld", "seen": int(when)})
            except Exception:
                continue
        out.sort(key=lambda p: -p["seen"])
        return out

    def chunks(self, wid, dim, coords):
        """The batch body for these (cx, cz) chunks (see the module docstring)."""
        w = self.scan().get(wid)
        if not w or dim not in w["folders"]:
            return None
        folder = w["folders"][dim]
        out = io.BytesIO()
        opened = {}                 # region file -> open handle, for this batch only
        try:
            for cx, cz in coords:
                rx, rz = cx >> 5, cz >> 5
                path = os.path.join(folder, f"r.{rx}.{rz}.mca")
                comp, body = 0, b""
                try:
                    if path not in opened:
                        opened[path] = open(path, "rb") if os.path.exists(path) else None
                    f = opened[path]
                    if f is not None:
                        comp, body = self._chunk(f, cx & 31, cz & 31, folder)
                except (OSError, struct.error):
                    comp, body = 0, b""
                out.write(struct.pack(">iiBI", cx, cz, comp, len(body)))
                out.write(body)
        finally:
            for f in opened.values():
                if f:
                    f.close()
        return out.getvalue()

    def region_map(self, wid, dim, rx, rz):
        """(status, bytes): 200 with the map file, 202 while it's being made (ask again soon), 404 if no region."""
        w = self.scan().get(wid)
        if not w or dim not in w["folders"]:
            return 404, b""
        src = os.path.join(w["folders"][dim], f"r.{rx}.{rz}.mca")
        if not os.path.exists(src):
            return 404, b""
        cache = os.path.join(MAPS, wid, dim, f"r.{rx}.{rz}.bin")
        try:
            if os.path.getmtime(cache) >= os.path.getmtime(src):
                with open(cache, "rb") as f:
                    return 200, f.read()
        except OSError:
            pass
        with self.lock:
            if cache not in self.building:
                self.building.add(cache)
                self.map_queue.append((src, cache))
                self.map_threads = [t for t in self.map_threads if t.is_alive()]
                if len(self.map_threads) < MAP_WORKERS:
                    t = threading.Thread(target=self._build_maps, daemon=True, name="mcsave-maps")
                    self.map_threads.append(t)
                    t.start()
        return 202, b""

    def _build_maps(self):
        """Makes queued region maps in the order they were asked for (the page asks nearest first). A few run at
        once; a big region takes 5-20 seconds."""
        while True:
            with self.lock:
                if not self.map_queue:
                    return
                src, cache = self.map_queue.pop(0)
            try:
                data = build_region_map(src)
                os.makedirs(os.path.dirname(cache), exist_ok=True)
                tmp = cache + ".tmp"
                with open(tmp, "wb") as f:
                    f.write(data)
                os.replace(tmp, cache)
            except Exception as e:
                if self.log:
                    self.log(f"Minecraft saves: map of {src} failed: {e}")
            finally:
                with self.lock:
                    self.building.discard(cache)

    def signs(self, wid, dim):
        """{"signs": [...], "building": bool, "done": n, "total": n} for the sign search, or None if no such world."""
        w = self.scan().get(wid)
        if not w or dim not in w["folders"]:
            return None
        folder = w["folders"][dim]
        cache_path = os.path.join(SIGNS, wid, dim + ".json")
        cache = _read_json(cache_path, {"regions": {}})
        regions = sorted(f for f in os.listdir(folder) if REGION_FILE.match(f)) if os.path.isdir(folder) else []
        stale = [f for f in regions if (cache["regions"].get(f) or {}).get("mtime") != int(os.path.getmtime(os.path.join(folder, f)))]
        key = (wid, dim)
        with self.lock:
            job = self.sign_jobs.get(key)
            if stale and not job:
                job = self.sign_jobs[key] = {"done": len(regions) - len(stale), "total": len(regions)}
                threading.Thread(target=self._read_signs, args=(key, folder, stale, cache, cache_path), daemon=True,
                                 name="mcsave-signs").start()
        found = [sg for f in regions for sg in (cache["regions"].get(f) or {}).get("signs", [])]
        out = {"signs": found, "building": bool(job), "done": job["done"] if job else len(regions), "total": len(regions)}
        return out

    def _read_signs(self, key, folder, todo, cache, cache_path):
        """Background: reads the signs out of each region in todo, saving the cache every few regions."""
        try:
            for n, name in enumerate(todo, 1):
                path = os.path.join(folder, name)
                try:
                    cache["regions"][name] = {"mtime": int(os.path.getmtime(path)), "signs": region_signs(path)}
                except OSError:
                    continue
                with self.lock:
                    self.sign_jobs[key]["done"] += 1
                if n % 10 == 0 or n == len(todo):
                    _write_json(cache_path, cache)
        except Exception as e:
            if self.log:
                self.log(f"Minecraft saves: reading signs in {folder} failed: {e}")
        finally:
            _write_json(cache_path, cache)
            with self.lock:
                self.sign_jobs.pop(key, None)

    @staticmethod
    def _chunk(f, lx, lz, folder):
        """(compression, compressed bytes) of one chunk in an open region file. (0, b"") if it isn't there."""
        f.seek(4 * (lx + lz * 32))
        entry = f.read(4)
        if len(entry) < 4:
            return 0, b""
        offset = int.from_bytes(entry[:3], "big")
        if offset < 2:
            return 0, b""
        f.seek(offset * 4096)
        head = f.read(5)
        if len(head) < 5:
            return 0, b""
        length, comp = struct.unpack(">IB", head)
        if comp & 128:            # too big for the region file: it's in its own c.<x>.<z>.mcc next to it
            comp &= 127
            x = (int(os.path.basename(f.name).split(".")[1]) << 5) + lx
            z = (int(os.path.basename(f.name).split(".")[2]) << 5) + lz
            try:
                with open(os.path.join(folder, f"c.{x}.{z}.mcc"), "rb") as big:
                    return comp, big.read()
            except OSError:
                return 0, b""
        if length < 1 or length > 16 * 1024 * 1024 or comp not in (1, 2, 3, 4):
            return 0, b""
        return comp, f.read(length - 1)


# ---- Region overview maps ---------------------------------------------------------------------------------------------
# The page's map shows the whole world, not just where you've been: for each region this works out the top block of
# every column (and how deep any water over it is) and caches it, since old worlds never change. The page colours it
# with the same block table it draws the world with (mcworld/blocks.js), so the colours live in one place.
#
# Map file format (what /map/r.<x>.<z> returns): b"ACEMAP1\n", uint32 palette JSON length, the palette JSON
# (a list of block names), then zlib-compressed 512 x 512 cells, row by row from the north-west corner, each
# uint16 palette index (0 = nothing saved there), int16 height, uint8 water depth (big-endian).

MAP_SKIP = re.compile(r"(^|:)(air|cave_air|void_air|light|barrier|structure_void|short_grass|grass|tall_grass|fern|large_fern|"
                      r"dead_bush|seagrass|tall_seagrass|kelp|kelp_plant|vine|glow_lichen|cobweb|torch|wall_torch|.*_button|"
                      r"redstone_wire|tripwire|string|snow|dandelion|poppy|blue_orchid|allium|azure_bluet|.*_tulip|oxeye_daisy|cornflower|"
                      r"lily_of_the_valley|.*_sapling|sunflower|lilac|rose_bush|peony|.*_mushroom|pink_petals|.*_carpet|.*_rail|rail)$")
MAP_STATUS_OK = {"full", "postprocessed", "spawn", "heightmaps", "light", "features", "fullchunk", "minecraft:full",
                 "minecraft:spawn", "minecraft:heightmaps", "minecraft:light", "minecraft:features"}
MAPS = os.path.join(os.path.dirname(SETTINGS), "maps", "v2")   # bump when the map format or reader changes


def _section_values(palette_len, data, spanning):
    """Unpacks a section's 4096 palette indices from its long array (Python ints, signed)."""
    if not data or palette_len <= 1:
        return None
    bits = max(4, (palette_len - 1).bit_length())
    mask = (1 << bits) - 1
    longs = [v & 0xFFFFFFFFFFFFFFFF for v in data]
    if spanning:                        # 1.13-1.15: values run across long boundaries
        big = 0
        for i, v in enumerate(longs):
            big |= v << (64 * i)
        return [(big >> (i * bits)) & mask for i in range(4096)]
    per = 64 // bits
    out = []
    for v in longs:
        for j in range(per):
            out.append((v >> (j * bits)) & mask)
            if len(out) == 4096:
                return out
    return out + [0] * (4096 - len(out))


def _entry_name(e):
    """A palette entry's block name: {"Name": ...} up to 26.2; a plain string, {"id": ...} or {"": ...} from 26.3."""
    if isinstance(e, str):
        return e
    if isinstance(e, dict):
        return str(e.get("Name") or e.get("id") or e.get("") or "minecraft:air")
    return "minecraft:air"


def _chunk_tops(root, names, name_ids):
    """256 (palette index, height, water depth) for one chunk, top block of each column."""
    level = root.get("Level", root)
    status = str(root.get("Status", level.get("Status", "full")))
    sections = root.get("sections", level.get("sections", level.get("Sections")))
    if not isinstance(sections, list) or (status and status not in MAP_STATUS_OK):
        return None
    spanning = 0 < int(root.get("DataVersion", 0) or 0) < 2529
    secs = []
    for sec in sections:
        bs = sec.get("block_states")
        pal = bs.get("palette") if isinstance(bs, dict) else sec.get("Palette")
        data = bs.get("data") if isinstance(bs, dict) else sec.get("BlockStates")
        if isinstance(pal, list) and pal:
            secs.append((int(sec.get("Y", 0)), pal, data))
    secs.sort(key=lambda t: -t[0])
    out = [None] * 256
    left = 256
    water = [0] * 256
    for sy, pal, data in secs:
        pnames = [_entry_name(e) for e in pal]
        if all(MAP_SKIP.search(n) for n in pnames):
            continue
        vals = _section_values(len(pal), data, spanning)
        for ly in range(15, -1, -1):
            base = ly * 256
            for c in range(256):
                if out[c] is not None:
                    continue
                n = pnames[vals[base + c] if vals else 0] if (not vals or vals[base + c] < len(pnames)) else "minecraft:air"
                if MAP_SKIP.search(n):
                    continue
                if n in ("minecraft:water", "minecraft:bubble_column"):
                    water[c] += 1
                    if water[c] < 12:
                        continue
                if n not in name_ids:
                    name_ids[n] = len(names)
                    names.append(n)
                out[c] = (name_ids[n], sy * 16 + ly, min(water[c], 255))
                left -= 1
            if not left:
                return out
    return [o if o else (0, -9999, 0) for o in out]


def build_region_map(region_path):
    """The map file bytes for one region file (see the format above)."""
    names, name_ids = ["minecraft:air"], {"minecraft:air": 0}
    cells = bytearray(512 * 512 * 5)
    with open(region_path, "rb") as f:
        head = f.read(4096)
        for i in range(1024):
            entry = head[4 * i:4 * i + 4]
            if len(entry) < 4 or int.from_bytes(entry[:3], "big") < 2:
                continue
            lx, lz = i % 32, i // 32
            try:
                comp, body = Saves._chunk(f, lx, lz, os.path.dirname(region_path))
                if comp == 1: raw = gzip.decompress(body)
                elif comp == 2: raw = zlib.decompress(body)
                elif comp == 3: raw = body
                elif comp == 4: raw = lz4_blocks(body)
                else: continue
                tops = _chunk_tops(read_nbt(raw), names, name_ids)
            except Exception:
                continue
            if not tops:
                continue
            for c, (pid, h, w) in enumerate(tops):
                x, z = lx * 16 + (c & 15), lz * 16 + (c >> 4)
                struct.pack_into(">HhB", cells, (z * 512 + x) * 5, pid, max(-32768, min(32767, h)), w)
    pal = json.dumps(names).encode()
    return b"ACEMAP1\n" + struct.pack(">I", len(pal)) + pal + zlib.compress(bytes(cells), 6)


# ---- LZ4 ---------------------------------------------------------------------------------------------------------------
# Servers from 1.20.5 can store chunks LZ4-compressed (region-file-compression=lz4). Minecraft writes them with
# lz4-java's LZ4BlockOutputStream: "LZ4Block" frames, each holding a stored or LZ4-compressed block. Plain Python, so
# nothing extra needs installing (mcworld/anvil.js does the same in the browser).

def _lz4_raw(src, size):
    """Decodes one raw LZ4 block (sequences of literals + back-references) into size bytes."""
    dst = bytearray()
    s, n = 0, len(src)
    while s < n:
        token = src[s]; s += 1
        lit = token >> 4
        if lit == 15:
            while True:
                b = src[s]; s += 1; lit += b
                if b != 255:
                    break
        dst += src[s:s + lit]; s += lit
        if s >= n:                                  # the last sequence has literals only
            break
        off = src[s] | (src[s + 1] << 8); s += 2
        length = token & 15
        if length == 15:
            while True:
                b = src[s]; s += 1; length += b
                if b != 255:
                    break
        length += 4
        start = len(dst) - off
        if off >= length:                           # no overlap: one slice copy
            dst += dst[start:start + length]
        else:                                       # overlapping copy (a repeating run): repeat the pattern
            pat = dst[start:]
            dst += (pat * (length // off + 1))[:length]
    return bytes(dst[:size])


def lz4_blocks(data):
    """A chunk stored as LZ4 (compression type 4) -> its NBT bytes."""
    out, p = [], 0
    while p + 21 <= len(data) and data[p:p + 8] == b"LZ4Block":
        method = data[p + 8] & 0xF0
        clen, dlen = struct.unpack_from("<ii", data, p + 9)
        p += 21
        if dlen == 0:
            break
        block = data[p:p + clen]; p += clen
        out.append(bytes(block) if method == 0x10 else _lz4_raw(block, dlen))
    return b"".join(out)


# ---- Signs ------------------------------------------------------------------------------------------------------------
SIGNS = os.path.join(os.path.dirname(SETTINGS), "signs")
REGION_FILE = re.compile(r"^r\.(-?\d+)\.(-?\d+)\.mca$")
SIGN_ID = re.compile(r"(^|:)(.*_)?(sign|hanging_sign)$|^Sign$")


def _read_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            v = json.load(f)
        return v if isinstance(v, type(default)) else default
    except (OSError, ValueError):
        return default


def _write_json(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(value, f, separators=(",", ":"))
    os.replace(tmp, path)


def plain_text(v):
    """Any Minecraft text value (JSON string, NBT text component, plain string) -> plain text. Same as things.js."""
    if v is None:
        return ""
    if isinstance(v, str):
        t = v.strip()
        if t[:1] in ("{", "[", '"'):
            try:
                return plain_text(json.loads(t))
            except ValueError:
                pass
        return v
    if isinstance(v, list):
        return "".join(plain_text(x) for x in v)
    if isinstance(v, dict):
        out = ""
        if "text" in v:
            out += plain_text(v["text"])
        elif "" in v:
            out += plain_text(v[""])
        if isinstance(v.get("extra"), list):
            out += "".join(plain_text(x) for x in v["extra"])
        return out
    return str(v)


def chunk_signs(root):
    """The signs with writing on them in one chunk's NBT: [{"x", "y", "z", "front": [4 lines], "back": [...] or None}]."""
    level = root.get("Level", root)
    ents = root.get("block_entities", level.get("block_entities", level.get("TileEntities")))
    out = []
    for be in ents if isinstance(ents, list) else []:
        if not isinstance(be, dict) or not SIGN_ID.search(str(be.get("id", ""))):
            continue
        def side(s):
            m = s.get("messages") if isinstance(s, dict) else None
            return [plain_text(x).strip() for x in m] if isinstance(m, list) else None
        front = side(be.get("front_text")) or [plain_text(be.get(k)).strip() for k in ("Text1", "Text2", "Text3", "Text4")]
        back = side(be.get("back_text")) or []
        if not any(front) and not any(back):
            continue
        out.append({"x": int(be.get("x", 0)), "y": int(be.get("y", 0)), "z": int(be.get("z", 0)),
                    "front": front, "back": back if any(back) else None})
    return out


def region_signs(region_path):
    """Every sign in one region file. Chunks without the word "sign" anywhere in them are skipped unread."""
    found = []
    with open(region_path, "rb") as f:
        head = f.read(4096)
        for i in range(1024):
            entry = head[4 * i:4 * i + 4]
            if len(entry) < 4 or int.from_bytes(entry[:3], "big") < 2:
                continue
            try:
                comp, body = Saves._chunk(f, i % 32, i // 32, os.path.dirname(region_path))
                raw = (gzip.decompress(body) if comp == 1 else zlib.decompress(body) if comp == 2 else
                       body if comp == 3 else lz4_blocks(body) if comp == 4 else b"")
                if b"sign" not in raw and b"Sign" not in raw:
                    continue
                found += chunk_signs(read_nbt(raw))
            except Exception:
                continue
    return found


def parse_coords(text):
    """'1,2;-3,4' -> [(1, 2), (-3, 4)], at most MAX_CHUNKS of them. Bad pairs are dropped."""
    out = []
    for part in (text or "").split(";"):
        m = re.fullmatch(r"\s*(-?\d{1,7}),(-?\d{1,7})\s*", part)
        if m:
            out.append((int(m.group(1)), int(m.group(2))))
        if len(out) >= MAX_CHUNKS:
            break
    return out


def register(app, log=None):
    from flask import Response, abort, jsonify, request

    saves = Saves(log=log)

    @app.route("/api/mcsave/worlds")
    def mcsave_worlds():
        resp = jsonify({"worlds": saves.listing()})
        resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.route("/api/mcsave/<wid>/players")
    def mcsave_players(wid):
        players = saves.players(wid)
        if players is None:
            abort(404)
        return jsonify({"players": players})

    @app.route("/api/mcsave/<wid>/<dim>/chunks")
    def mcsave_chunks(wid, dim):
        if dim not in DIMS:
            abort(404)
        coords = parse_coords(request.args.get("c", ""))
        if not coords:
            abort(400)
        body = saves.chunks(wid, dim, coords)
        if body is None:
            abort(404)
        resp = Response(body, mimetype="application/octet-stream")
        resp.headers["Cache-Control"] = "public, max-age=3600"      # old worlds don't change
        return resp

    @app.route("/api/mcsave/<wid>/<dim>/signs")
    def mcsave_signs(wid, dim):
        if dim not in DIMS:
            abort(404)
        out = saves.signs(wid, dim)
        if out is None:
            abort(404)
        resp = jsonify(out)
        resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.route("/api/mcsave/<wid>/<dim>/map/r.<int(signed=True):rx>.<int(signed=True):rz>")
    def mcsave_map(wid, dim, rx, rz):
        if dim not in DIMS:
            abort(404)
        code, body = saves.region_map(wid, dim, rx, rz)
        if code == 404:
            abort(404)
        resp = Response(body, status=code, mimetype="application/octet-stream")
        resp.headers["Cache-Control"] = "public, max-age=3600" if code == 200 else "no-store"
        return resp

    return saves
