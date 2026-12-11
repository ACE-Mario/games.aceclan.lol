"""ACE Hangout's Minecraft World room (hangout/rooms/mcworld.js): a piece of the clan's Minecraft server, live.

A small plugin on the Minecraft server (minecraft/ace-link in this repo) sends the games server a box of the world
(a "region", e.g. 64 x 40 x 64 blocks) and then every block that changes in it. The Hangout draws the same box as a
walkable room. Blocks placed or broken in the Hangout go back to the Minecraft server, so either side changes it for
everyone. Players are shown both ways: Minecraft players walk around the Hangout room, and Hangout people stand in
Minecraft as name-tagged armour stands.

One room, "hangout-mc", made the first time anyone walks in (like the Town Square). Everyone in the Minecraft
World joins it on a second socket. Its quick "live" messages:

    page -> server   {t: "set", x, y, z, s}       place block state s (or "minecraft:air" to break) at x, y, z
                     {t: "pos", x, y, z, f}       where I am, in region block units (shown in Minecraft)
    server -> page   {t: "blocks", c: [[x, y, z, s], ...], by}   blocks changed (by Minecraft or someone here)
                     {t: "mc", p: [{n, x, y, z, f}], on}           Minecraft players in or near the region
                     {t: "reload", epoch}                        the plugin sent a whole new region: fetch it again

The Minecraft plugin talks to POST /api/mclink/sync (server/mclink.py) a few times a second with the key in
server/saved/mclink/key.txt. The region the Hangout draws is GET /api/mcworld/lookup/world (the same "vox" model
as the Minecraft Import Room: palette + run-length cells, x then z then y).

Coordinates: x, y, z are block positions inside the region (0 .. size-1). The region's bottom layer (y = 0) is the
ground: in the Hangout its top is the floor.
"""
import base64
import json
import math
import os
import re
import secrets
import threading
import time

from games import mcskin

ROOM = "hangout-mc"
SAVE_DIR = os.environ.get("ACE_MCLINK_DIR") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved", "mclink")
WORLD_FILE = os.path.join(SAVE_DIR, "world.json")
KEY_FILE = os.path.join(SAVE_DIR, "key.txt")

AIR = "minecraft:air"
MAX_SIDE = 256
MAX_HEIGHT = 192
MAX_CELLS = 256 * 256 * 128
MAX_PALETTE = 8000
MAX_CHANGES = 6000                  # per sync (a big explosion, a WorldEdit paste is sent in a few syncs)
MAX_PLAYERS = 60
OFFLINE_AFTER = 8                   # seconds without a sync before the Hangout says the server is offline
PEOPLE_FRESH = 6                    # seconds a Hangout person's position stays shown in Minecraft
EDITS_PER_SEC = 12                  # how fast one person can place or break blocks from the Hangout
PENDING_MAX = 4000
BLOCK_STATE = re.compile(r"^[a-z0-9_.-]{1,40}:[a-z0-9_./-]{1,80}(\[[a-z0-9_=,.-]{0,300}\])?$")
NAME = re.compile(r"[^A-Za-z0-9_ .()-]")
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")

# What the Hangout can place: plain building blocks only (no TNT, lava, redstone, command blocks, spawners ...).
# The page shows these in its block picker, in this order.
PLACEABLE = [
    "grass_block", "dirt", "coarse_dirt", "sand", "gravel", "clay", "stone", "cobblestone", "mossy_cobblestone",
    "stone_bricks", "mossy_stone_bricks", "smooth_stone", "andesite", "polished_andesite", "diorite", "granite",
    "deepslate_bricks", "deepslate_tiles", "tuff_bricks", "bricks", "mud_bricks", "sandstone", "smooth_sandstone",
    "red_sandstone", "terracotta", "quartz_block", "quartz_bricks", "calcite", "blackstone", "polished_blackstone_bricks",
    "oak_planks", "spruce_planks", "birch_planks", "jungle_planks", "acacia_planks", "dark_oak_planks", "mangrove_planks",
    "cherry_planks", "bamboo_planks", "crimson_planks", "warped_planks", "pale_oak_planks",
    "oak_log", "spruce_log", "birch_log", "dark_oak_log", "stripped_oak_log", "stripped_spruce_log",
    "oak_leaves", "spruce_leaves", "birch_leaves", "cherry_leaves", "azalea_leaves",
    "glass", "white_stained_glass", "light_blue_stained_glass", "tinted_glass",
    "white_wool", "light_gray_wool", "gray_wool", "black_wool", "brown_wool", "red_wool", "orange_wool", "yellow_wool",
    "lime_wool", "green_wool", "cyan_wool", "light_blue_wool", "blue_wool", "purple_wool", "magenta_wool", "pink_wool",
    "white_concrete", "light_gray_concrete", "gray_concrete", "black_concrete", "red_concrete", "orange_concrete",
    "yellow_concrete", "lime_concrete", "green_concrete", "cyan_concrete", "light_blue_concrete", "blue_concrete",
    "purple_concrete", "magenta_concrete", "pink_concrete", "brown_concrete",
    "bookshelf", "hay_block", "pumpkin", "melon", "moss_block", "snow_block", "packed_ice", "obsidian",
    "iron_block", "gold_block", "diamond_block", "emerald_block", "lapis_block", "copper_block", "amethyst_block",
    "glowstone", "sea_lantern", "shroomlight", "ochre_froglight", "crafting_table",
]
PLACE_SET = {"minecraft:" + b for b in PLACEABLE}
# Logs are placed standing up; leaves are placed by hand so they never decay.
PLACE_FIX = {**{f"minecraft:{b}": f"minecraft:{b}[axis=y]" for b in PLACEABLE if b.endswith("_log")},
             **{f"minecraft:{b}": f"minecraft:{b}[persistent=true]" for b in PLACEABLE if b.endswith("_leaves")}}
# What the Hangout can't break: the world's floor, and anything holding items or with a mind of its own (the
# Minecraft plugin checks for containers too, and puts the block back if it says no).
UNBREAKABLE = re.compile(r"^minecraft:(bedrock|barrier|end_portal_frame|end_portal|nether_portal|command_block|chain_command_block|"
                         r"repeating_command_block|structure_block|jigsaw|spawner|trial_spawner|vault|.*chest|barrel|.*shulker_box|"
                         r"furnace|blast_furnace|smoker|hopper|dispenser|dropper|brewing_stand|lectern|chiseled_bookshelf|"
                         r"decorated_pot|crafter|beacon|conduit|respawn_anchor|.*bed|jukebox|.*sign|.*banner|player_head|player_wall_head)(\[.*)?$")
# What a placed block may replace: air, and the things Minecraft lets you build straight into (water, grass, snow ...).
REPLACEABLE = re.compile(r"^minecraft:(air|cave_air|void_air|water|short_grass|grass|tall_grass|fern|large_fern|snow|dead_bush|seagrass|tall_seagrass)(\[.*)?$")


def _list(v):
    """A list from a request body, or an empty one if it sent anything else."""
    return v if isinstance(v, list) else []


def _num(v, lo, hi, default=0.0):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return max(lo, min(hi, f))


def _int(v, lo, hi):
    try:
        i = int(v)
    except (TypeError, ValueError):
        return None
    return i if lo <= i <= hi else None


def clean_name(v, n=24):
    return NAME.sub("", str(v or ""))[:n].strip() or "Someone"


def link_key():
    """The key the Minecraft plugin sends (made the first time it's asked for). ACE_MCLINK_KEY overrides it."""
    env = os.environ.get("ACE_MCLINK_KEY")
    if env:
        return env.strip()
    try:
        with open(KEY_FILE, encoding="utf-8") as f:
            key = f.read().strip()
        if len(key) >= 16:
            return key
    except OSError:
        pass
    key = secrets.token_urlsafe(24)
    os.makedirs(SAVE_DIR, exist_ok=True)
    with open(KEY_FILE, "w", encoding="utf-8") as f:
        f.write(key + "\n")
    return key


# ---- The region model: the same run-length "vox" format as the Minecraft Import Room ---------------------------------
def rle_encode(cells):
    out = bytearray()

    def varint(v):
        while True:
            b = v & 127
            v >>= 7
            if v:
                out.append(b | 128)
            else:
                out.append(b)
                return

    n = len(cells)
    i = 0
    while i < n:
        v = cells[i]
        j = i + 1
        while j < n and cells[j] == v:
            j += 1
        varint(v)
        varint(j - i)
        i = j
    return base64.b64encode(bytes(out)).decode("ascii")


def rle_decode(text, total, palette_len):
    """-> a list of palette indexes, or raises ValueError."""
    raw = base64.b64decode(text, validate=True)
    cells = [0] * total
    p = i = 0
    n = len(raw)

    def varint():
        nonlocal p
        v = s = 0
        while True:
            if p >= n:
                raise ValueError("cut short")
            b = raw[p]
            p += 1
            v |= (b & 127) << s
            s += 7
            if not b & 128:
                return v
            if s > 35:
                raise ValueError("bad number")

    while p < n and i < total:
        v, k = varint(), varint()
        if v >= palette_len:
            raise ValueError("palette index out of range")
        if v:
            for q in range(i, min(total, i + k)):
                cells[q] = v
        i += k
    if i < total:
        raise ValueError("not enough blocks")
    return cells


class Region:
    def __init__(self, size, palette, cells):
        self.sx, self.sy, self.sz = size
        self.palette = list(palette)
        if not self.palette or self.palette[0] != AIR:
            # index 0 is always air (the page skips 0 when drawing)
            self.palette = [AIR] + [p for p in self.palette if p != AIR]
            remap = {i: self.palette.index(s) for i, s in enumerate(palette)}
            cells = [remap[c] for c in cells]
        self.index = {s: i for i, s in enumerate(self.palette)}
        self.cells = cells
        self._rle = None

    def idx(self, x, y, z):
        return (y * self.sz + z) * self.sx + x

    def inside(self, x, y, z):
        return 0 <= x < self.sx and 0 <= y < self.sy and 0 <= z < self.sz

    def get(self, x, y, z):
        return self.palette[self.cells[self.idx(x, y, z)]]

    def set(self, x, y, z, state):
        i = self.index.get(state)
        if i is None:
            if len(self.palette) >= MAX_PALETTE:
                return False
            i = len(self.palette)
            self.palette.append(state)
            self.index[state] = i
        k = self.idx(x, y, z)
        if self.cells[k] == i:
            return False
        self.cells[k] = i
        self._rle = None
        return True

    def vox(self):
        if self._rle is None:
            self._rle = rle_encode(self.cells)
        return {"size": [self.sx, self.sy, self.sz], "palette": list(self.palette), "rle": self._rle}


class McWorld:
    id = "mcworld"
    name = "Minecraft World"

    def __init__(self):
        self.lock = threading.RLock()        # the sync route and /lookup run outside server.py's lock
        self.region = None
        self.info = {}                       # what the plugin said about itself: server, world, origin, version
        self.epoch = 0                       # +1 each time the plugin sends a whole region
        self.seq = int(time.time() * 1000)   # every block change is numbered, so each outside server asks for what it missed
        self.log = []                        # [seq, x, y, z, state, by, source]: source "hangout", "mc", "rbx" ...
        self.mc_seen = 0.0
        self.mc_players = []                 # Minecraft's players (also kept in self.outside["mc"])
        self.outside = {}                    # source -> {"players": [...], "seen": time}: Minecraft, Roblox (server/rbxlink.py)
        self.people_map = {}                 # pid -> {n, x, y, z, f, c, at}: Hangout people, for Minecraft
        self.buckets = {}                    # pid -> [tokens, at]: edit rate limit
        self.dirty = False
        self.saved_at = 0.0
        self.was_online = False
        self.fresh = True                    # just started: ask the plugin for the whole region once, in case blocks
                                             # changed in Minecraft while this server was off (or since the last save)
        self.sky = None                      # Minecraft's time and weather: {"t": 0..24000, "rain", "thunder"}
        self._load()

    # ---- Saving: the Hangout still shows the last region while the Minecraft server is off ---------------------------
    def _load(self):
        try:
            with open(WORLD_FILE, encoding="utf-8") as f:
                d = json.load(f)
            size = d["size"]
            cells = rle_decode(d["rle"], size[0] * size[1] * size[2], len(d["palette"]))
            self.region = Region(size, d["palette"], cells)
            self.info = d.get("info") or {}
            self.epoch = int(d.get("epoch") or 1)
        except (OSError, ValueError, KeyError, TypeError):
            self.region = None

    def save(self, force=False):
        """Write the region to disk (called from the tick, at most every 20 seconds, outside server.py's lock)."""
        with self.lock:
            if not self.region or not (self.dirty or force):
                return
            data = dict(self.region.vox(), info=self.info, epoch=self.epoch, saved=int(time.time()))
            self.dirty = False
            self.saved_at = time.time()
        try:
            os.makedirs(SAVE_DIR, exist_ok=True)
            tmp = WORLD_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, separators=(",", ":"))
            os.replace(tmp, WORLD_FILE)
        except OSError:
            self.dirty = True

    # ---- Room rules (server.py) ----------------------------------------------------------------------------------
    def new_state(self, options=None, old=None):
        return {"v": 0}

    def restore(self, code):
        return self.new_state() if code == ROOM else None

    def default_seat(self, room):
        return {"role": None, "team": None}

    def _log(self, s, text, kind=""):
        pass

    def handle(self, room, pid, action, data):
        return "Unknown action."

    def online(self, now=None):
        return (now or time.time()) - self.mc_seen < OFFLINE_AFTER

    def tick(self, room, now):
        """Tell everyone when the Minecraft server comes or goes; save now and then."""
        on = self.online(now)
        changed = on != self.was_online
        self.was_online = on
        if self.dirty and now - self.saved_at > 20:
            threading.Thread(target=self.save, daemon=True).start()
            self.saved_at = now
        with self.lock:                      # the sync route reads people_map from its own thread
            for pid in [p for p, v in self.people_map.items() if now - v["at"] > 60]:
                self.people_map.pop(pid, None)
        return changed

    def outside_players(self):
        """Everyone on an outside server, for the Hangout room: [{n, x, y, z, f, s, src}]."""
        now = time.time()
        with self.lock:
            return [dict(p, src=src) for src, o in self.outside.items() if now - o["seen"] < OFFLINE_AFTER for p in o["players"]]

    def status(self):
        r = self.region
        return {"online": self.online(), "epoch": self.epoch, "size": [r.sx, r.sy, r.sz] if r else None,
                "server": self.info.get("server") or "", "world": self.info.get("world") or "",
                "origin": self.info.get("origin"), "version": self.info.get("version") or "",
                "sky": self.sky if self.online() else None}

    def view(self, room, pid):
        return {"link": self.status(), "mc": self.outside_players(),
                "placeable": PLACEABLE, "now": time.time()}

    def lookup(self, kind, args):
        if kind != "world":
            return {"error": "Unknown lookup."}
        with self.lock:
            if not self.region:
                return {"error": "The Minecraft server hasn't sent its world yet.", "link": self.status()}
            return dict(self.region.vox(), epoch=self.epoch, link=self.status(), name="Minecraft World")

    # ---- The Hangout side --------------------------------------------------------------------------------------
    def _allowed(self, pid, now):
        b = self.buckets.get(pid) or [EDITS_PER_SEC, now]
        b[0] = min(EDITS_PER_SEC * 2, b[0] + (now - b[1]) * EDITS_PER_SEC)
        b[1] = now
        self.buckets[pid] = b
        if b[0] < 1:
            return False
        b[0] -= 1
        return True

    def relay(self, room, pid, data):
        me = room.players.get(pid) or {}
        t = data.get("t")
        now = time.time()
        if t == "pos":
            with self.lock:
                look = data.get("c")
                self.people_map[pid] = {"n": clean_name(me.get("name"), 20),
                                    "x": round(_num(data.get("x"), -64, MAX_SIDE + 64), 2),
                                    "y": round(_num(data.get("y"), -16, MAX_HEIGHT + 16), 2),
                                    "z": round(_num(data.get("z"), -64, MAX_SIDE + 64), 2),
                                    "f": round(_num(data.get("f"), -720, 720), 1),
                                    "c": look if COLOR.match(str(look or "")) else "#7c3aed",
                                    "c2": data.get("c2") if COLOR.match(str(data.get("c2") or "")) else "#2a2433", "at": now}
            return None
        if t == "gone":
            with self.lock:
                self.people_map.pop(pid, None)
            return None
        if t != "set":
            return None
        with self.lock:
            r = self.region
            x, y, z = (_int(data.get(k), 0, 4096) for k in "xyz")
            state = str(data.get("s", ""))
            if r is None or x is None or y is None or z is None or not r.inside(x, y, z):
                return None
            cur = r.get(x, y, z)
            back = {"t": "blocks", "c": [[x, y, z, cur]], "_to": pid}      # undo the page's guess
            if not self.online(now):
                return dict(back, err="The Minecraft server is offline, so building is paused.")
            if not self._allowed(pid, now):
                return dict(back, err="Slow down a little.")
            if state == AIR:
                if cur == AIR:
                    return None
                if UNBREAKABLE.match(cur) or (y == 0 and cur.startswith("minecraft:bedrock")):
                    return dict(back, err="That block can't be broken from the Hangout.")
            else:
                if state not in PLACE_SET:
                    return dict(back, err="That block can't be placed from the Hangout.")
                state = PLACE_FIX.get(state, state)
                if not REPLACEABLE.match(cur):
                    return dict(back, err="There's already a block there.")
            if not r.set(x, y, z, state):
                return None
            self.dirty = True
            by = clean_name(me.get("name"), 20)
            self._logged(x, y, z, state, by, "hangout")
            return {"t": "blocks", "c": [[x, y, z, state]], "by": by}

    def _logged(self, x, y, z, state, by, source):
        self.seq += 1
        self.log.append([self.seq, x, y, z, state, by, source])
        del self.log[:-PENDING_MAX]

    # ---- For other outside servers (Roblox, server/rbxlink.py). Minecraft owns the world: they only add to it. ---------
    def apply_changes(self, changes, by, source):
        """Blocks changed by an outside server other than Minecraft. Same rules as the Hangout (placeable blocks only,
        nothing protected broken, Minecraft must be online). Returns (applied [[x, y, z, s]], refused [[x, y, z, real]])."""
        applied, refused = [], []
        with self.lock:
            r = self.region
            if r is None:
                return applied, refused
            online = self.online()
            for ch in _list(changes)[:500]:
                if not (isinstance(ch, list) and len(ch) == 4):
                    continue
                x, y, z = (_int(v, 0, 4096) for v in ch[:3])
                state = str(ch[3])
                if x is None or y is None or z is None or not r.inside(x, y, z):
                    continue
                cur = r.get(x, y, z)
                if state != AIR:
                    # only the plain block (any [states] sent are dropped: logs stand up, leaves never decay)
                    base = state.split("[")[0]
                    state = PLACE_FIX.get(base, base)
                ok = online and ((state == AIR and cur != AIR and not UNBREAKABLE.match(cur))
                                 or (state != AIR and state.split("[")[0] in PLACE_SET and REPLACEABLE.match(cur)))
                if ok and r.set(x, y, z, state):
                    self.dirty = True
                    self._logged(x, y, z, state, clean_name(by, 20), source)
                    applied.append([x, y, z, state])
                else:
                    refused.append([x, y, z, cur])
        return applied, refused

    def edits_since(self, seq, source):
        """Block changes after seq that didn't come from this source: [[seq, x, y, z, state, by], ...]."""
        with self.lock:
            return [e[:6] for e in self.log if e[0] > seq and e[6] != source][:2000]

    def set_outside_players(self, source, players):
        """Players on an outside server, [{n, x, y, z, f}] in region block units; shown in the Hangout room."""
        with self.lock:
            self.outside[source] = {"players": players[:MAX_PLAYERS], "seen": time.time()}

    def people(self, source=None):
        """Who to show on an outside server: the Hangout's people, plus every other outside server's players."""
        now = time.time()
        with self.lock:
            out = [dict({k: v for k, v in q.items() if k != "at"}, src="hangout") for q in self.people_map.values() if now - q["at"] < PEOPLE_FRESH]
            for src, o in self.outside.items():
                if src != source and now - o["seen"] < PEOPLE_FRESH:
                    out += [dict(p, src=src) for p in o["players"]]
            return out

    # ---- The Minecraft side (server/mclink.py) -------------------------------------------------------------------
    def sync(self, body):
        """One call from the Minecraft plugin. Returns (answer, live messages for the Hangout room, status changed)."""
        now = time.time()
        events = []
        with self.lock:
            was_on = self.online(now)
            hello = body.get("hello")
            if isinstance(hello, dict):
                size = hello.get("size")
                if not (isinstance(size, list) and len(size) == 3):
                    return {"error": "The region needs a size."}, [], False
                sx, sy, sz = (_int(v, 1, MAX_SIDE) for v in size)
                if not sx or not sy or not sz or sy > MAX_HEIGHT or sx * sy * sz > MAX_CELLS:
                    return {"error": f"The region is too big (at most {MAX_SIDE} x {MAX_HEIGHT} x {MAX_SIDE})."}, [], False
                origin = hello.get("origin")
                self.info = {"server": clean_name(hello.get("server"), 40), "world": clean_name(hello.get("world"), 40),
                             "version": clean_name(hello.get("version"), 40),
                             "origin": [int(_num(v, -30_000_000, 30_000_000)) for v in origin][:3] if isinstance(origin, list) else None,
                             "size": [sx, sy, sz]}
                snap = body.get("snapshot")
                if not isinstance(snap, dict):
                    return {"need": "snapshot"}, [], False
                pal = snap.get("palette")
                if not (isinstance(pal, list) and 0 < len(pal) <= MAX_PALETTE and all(isinstance(p, str) and BLOCK_STATE.match(p) for p in pal)):
                    return {"error": "The region's block list is broken."}, [], False
                try:
                    cells = rle_decode(str(snap.get("rle", "")), sx * sy * sz, len(pal))
                except (ValueError, TypeError) as e:
                    return {"error": f"The region's blocks are broken ({e})."}, [], False
                self.region = Region([sx, sy, sz], pal, cells)
                self.fresh = False
                self.epoch += 1
                self.log.clear()
                self.dirty = True
                events.append({"t": "reload", "epoch": self.epoch})
            elif self.region is None or self.info.get("size") is None or self.fresh:
                return {"need": "snapshot"}, [], False
            r = self.region
            # Blocks that changed in Minecraft
            applied = []
            for ch in _list(body.get("changes"))[:MAX_CHANGES]:
                if not (isinstance(ch, list) and len(ch) == 4):
                    continue
                x, y, z = (_int(v, 0, 4096) for v in ch[:3])
                s = str(ch[3])
                if x is None or y is None or z is None or not r.inside(x, y, z) or not BLOCK_STATE.match(s):
                    continue
                if r.set(x, y, z, s):
                    applied.append([x, y, z, s])
                    self._logged(x, y, z, s, "Minecraft", "mc")
            if applied:
                self.dirty = True
                for i in range(0, len(applied), 1500):
                    events.append({"t": "blocks", "c": applied[i:i + 1500], "by": "Minecraft"})
            ack = _int(body.get("ack"), 0, 2 ** 62) or 0
            # Minecraft players
            players = []
            for p in _list(body.get("players"))[:MAX_PLAYERS]:
                if not isinstance(p, dict):
                    continue
                q = {"n": clean_name(p.get("n"), 16), "x": round(_num(p.get("x"), -64, MAX_SIDE + 64), 2),
                     "y": round(_num(p.get("y"), -64, MAX_HEIGHT + 64), 2), "z": round(_num(p.get("z"), -64, MAX_SIDE + 64), 2),
                     "f": round(_num(p.get("f"), -720, 720), 1), "s": bool(p.get("s"))}
                look = mcskin.look_for(p.get("skin"))        # their real skin's colours, once it's been fetched
                if look:
                    q["look"] = look
                players.append(q)
            self.mc_players = players
            self.mc_seen = now
            sky = body.get("sky")
            if isinstance(sky, dict):
                self.sky = {"t": int(_num(sky.get("t"), 0, 24000)), "rain": bool(sky.get("rain")), "thunder": bool(sky.get("thunder"))}
            self.outside["mc"] = {"players": players, "seen": now}
            events.append({"t": "mc", "p": self.outside_players(), "on": True, "sky": self.sky})
            if hello:
                ack = self.seq                           # a fresh region already has everything in it
            answer = {"ok": True, "epoch": self.epoch, "edits": self.edits_since(ack, "mc"), "people": self.people("mc"),
                      "seq": self.seq}
            return answer, events, not was_on
