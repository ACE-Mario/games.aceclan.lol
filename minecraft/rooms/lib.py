"""Build one ACE Hangout room for the Minecraft Hangout map. Read SPEC.md first.

    from lib import Room
    r = Room("arcade", "Arcade", w=40, h=14, d=44)        # x (east), y (up), z (south) in blocks
    r.floor("polished_blackstone_bricks")
    r.walls("dark_oak_planks", ceiling="dark_oak_planks")
    r.door("west", at=22, to="lounge")                     # a 3 x 4 opening in the west wall, 22 blocks from its north end
    r.fill(5, 1, 5, 6, 3, 6, "black_concrete")             # inclusive boxes; "minecraft:" is added for you
    r.set(5, 4, 5, "lantern[hanging=false]")
    r.use(5, 1, 5, game="poker")                           # right click this block: Ace Poker Night
    r.screen(5, 3, 4, facing="north", w=2, h=1, kind="screen", game="poker")   # live screen over the cabinet
    r.spawn(20, 1, 40, facing="north")
    r.save()                                               # -> minecraft/rooms/arcade.json (+ a preview PNG)

Coordinates are inside the room: x 0..w-1 west to east, z 0..d-1 north to south, y 0..h-1 (y = 0 is the floor layer,
people stand at y = 1). Block names are Minecraft (Paper 26.2) block states: "oak_stairs[facing=north,half=bottom]".
"""
import base64
import json
import os
import re

from blocks import fix as _fix_block

HERE = os.path.dirname(os.path.abspath(__file__))
AIR = "minecraft:air"
FACES = {"north": (0, -1), "south": (0, 1), "east": (1, 0), "west": (-1, 0)}
YAW = {"south": 0, "west": 90, "north": 180, "east": -90}            # Minecraft yaw looking that way
STATE = re.compile(r"^minecraft:[a-z0-9_]+(\[[a-z0-9_=,]+\])?$")
DOOR_W, DOOR_H = 3, 4
MAX_W, MAX_H = 64, 32
BIG_ROOMS = {"townsquare": 96, "studio": 72, "hallway": 96}       # a few rooms may be bigger on their long side


def _b(name):
    name = str(name).strip()
    return name if name.startswith("minecraft:") else "minecraft:" + name


_seen = {}


def _checked(state):
    """Check a block state against Minecraft 26.x (blocks.py), fixing renamed blocks like chain -> iron_chain."""
    if state not in _seen:
        fixed, note = _fix_block(state)
        if note:
            print(f"note: {note} (used {fixed})")
        _seen[state] = fixed
    return _seen[state]


class Room:
    def __init__(self, room_id, name, w, h, d):
        cap = BIG_ROOMS.get(room_id, MAX_W)
        if not (8 <= w <= cap and 8 <= d <= cap and 6 <= h <= MAX_H):
            raise ValueError(f"{room_id}: size {w} x {h} x {d} is outside 8..{cap} wide/deep and 6..{MAX_H} high")
        self.id, self.name, self.w, self.h, self.d = room_id, name, w, h, d
        self.cells = {}                                   # (x, y, z) -> block state; anything missing is air
        self.doors, self.uses, self.screens, self.texts, self.seats = [], [], [], [], []
        self._spawn = None

    # ---- Blocks ---------------------------------------------------------------------------------------------------
    def inside(self, x, y, z):
        return 0 <= x < self.w and 0 <= y < self.h and 0 <= z < self.d

    def set(self, x, y, z, block):
        if not self.inside(x, y, z):
            return
        b = _b(block)
        if b == AIR:
            self.cells.pop((x, y, z), None)
        else:
            if not STATE.match(b):
                raise ValueError(f"not a block state: {block!r}")
            b = _checked(b)
            self.cells[(x, y, z)] = b

    def get(self, x, y, z):
        return self.cells.get((x, y, z), AIR)

    def fill(self, x1, y1, z1, x2, y2, z2, block):
        for x in range(min(x1, x2), max(x1, x2) + 1):
            for y in range(min(y1, y2), max(y1, y2) + 1):
                for z in range(min(z1, z2), max(z1, z2) + 1):
                    self.set(x, y, z, block)

    def clear(self, x1, y1, z1, x2, y2, z2):
        self.fill(x1, y1, z1, x2, y2, z2, AIR)

    def floor(self, block, y=0):
        self.fill(0, y, 0, self.w - 1, y, self.d - 1, block)

    def walls(self, block, ceiling=None, height=None):
        """Four walls round the edge (x = 0, x = w-1, z = 0, z = d-1) from y = 1, and a ceiling if given."""
        top = (height or self.h) - 1
        for y in range(1, top + (0 if ceiling else 1)):
            for x in range(self.w):
                self.set(x, y, 0, block); self.set(x, y, self.d - 1, block)
            for z in range(self.d):
                self.set(0, y, z, block); self.set(self.w - 1, y, z, block)
        if ceiling:
            self.fill(0, top, 0, self.w - 1, top, self.d - 1, ceiling)

    def box(self, x1, y1, z1, x2, y2, z2, block, hollow=False):
        if not hollow:
            return self.fill(x1, y1, z1, x2, y2, z2, block)
        for x in range(min(x1, x2), max(x1, x2) + 1):
            for y in range(min(y1, y2), max(y1, y2) + 1):
                for z in range(min(z1, z2), max(z1, z2) + 1):
                    if x in (x1, x2) or y in (y1, y2) or z in (z1, z2):
                        self.set(x, y, z, block)

    # ---- Markers ---------------------------------------------------------------------------------------------------
    def door(self, wall, at, to, frame=None):
        """A 3 wide x 4 tall opening in a wall, centred `at` blocks along it (from the north end of an east/west wall,
        from the west end of a north/south wall), leading to the Hangout room `to`. Walking into it takes you there.
        frame: a block to put round the opening (optional)."""
        if wall not in FACES:
            raise ValueError("wall is north, south, east or west")
        dx, dz = FACES[wall]
        if wall in ("east", "west"):
            x = self.w - 1 if wall == "east" else 0
            cells = [(x, z) for z in range(at - 1, at + 2)]
            ix, iz = x - dx * 2, at
            cx, cz = x + 0.5, at + 0.5
        else:
            z = self.d - 1 if wall == "south" else 0
            cells = [(x, z) for x in range(at - 1, at + 2)]
            ix, iz = at, z - dz * 2
            cx, cz = at + 0.5, z + 0.5
        for (x, z) in cells:
            if not self.inside(x, 1, z):
                raise ValueError(f"door to {to} doesn't fit on the {wall} wall at {at}")
            for y in range(1, DOOR_H + 1):
                self.set(x, y, z, AIR)
        if frame:
            ax, az = (0, 1) if wall in ("east", "west") else (1, 0)    # along the wall
            for (x, z) in cells:
                self.set(x, DOOR_H + 1, z, frame)
            for (x, z) in ((cells[0][0] - ax, cells[0][1] - az), (cells[-1][0] + ax, cells[-1][1] + az)):
                for y in range(1, DOOR_H + 2):
                    self.set(x, y, z, frame)
        inward = {"north": "south", "south": "north", "east": "west", "west": "east"}[wall]
        self.doors.append({"x": cx, "y": 1, "z": cz, "w": DOOR_W, "h": DOOR_H, "yaw": YAW[inward], "wall": wall, "to": to,
                           "id": f"{self.id}.{wall}.{at}", "label": "", "arrive": [ix + 0.5, 1, iz + 0.5, YAW[inward]]})

    def use(self, x, y, z, game=None, table=None, label=""):
        """Right clicking this block opens a game (game id, e.g. "poker") or a casino table (room code, e.g.
        "casino-blackjack-1"). A live label floats over it."""
        if not (game or table):
            raise ValueError("use() needs game= or table=")
        if self.get(x, y, z) == AIR:
            raise ValueError(f"use() at {x} {y} {z}: put a block there first (that's what people click)")
        self.uses.append({"x": x + 0.5, "y": y, "z": z + 0.5, "label": label, **({"game": game} if game else {}), **({"table": table} if table else {})})

    def screen(self, x, y, z, facing, w, h, kind="screen", game=None, img=None):
        """A wall screen of w x h item frames with maps on them. (x, y, z) is the TOP-LEFT frame as you look at it, in
        the air in front of the wall; the frames go right and down from there. facing: the way the screen looks (out
        of the wall). kind "screen": live (game= shows that game's / table's live seats, without game= it shows who's
        in this room and its tables). kind "picture": a fixed picture, img = a file in hangout/export/img/."""
        if facing not in FACES:
            raise ValueError("facing is north, south, east or west")
        dx, dz = FACES[facing]
        rx, rz = dz, -dx                             # to the right, for someone looking at the screen
        for j in range(h):
            for i in range(w):
                cx, cy, cz = x + rx * i, y - j, z + rz * i
                if self.get(cx, cy, cz) != AIR:
                    raise ValueError(f"screen frame at {cx} {cy} {cz} isn't air")
                if self.get(cx - dx, cy, cz - dz) == AIR:
                    self.set(cx - dx, cy, cz - dz, "black_concrete")      # frames hang on a block
        self.screens.append({"x": x, "y": y, "z": z, "rx": rx, "rz": rz, "facing": facing.upper(), "w": w, "h": h, "kind": kind,
                             **({"game": game} if game else {}), **({"img": img} if img else {})})

    def text(self, x, y, z, text, facing, size=1.0, colour="#ffffff"):
        """Words floating flat against a wall (for small labels; use screen() for anything big)."""
        dx, dz = FACES[facing]
        self.texts.append({"x": x + 0.5, "y": y, "z": z + 0.5, "nx": dx, "ny": 0, "nz": dz, "yaw": YAW[facing],
                           "w": size * 4, "h": size, "text": [text] if isinstance(text, str) else list(text), "c": colour})

    def seat(self, x, y, z, facing):
        self.seats.append({"x": x + 0.5, "y": y, "z": z + 0.5, "yaw": YAW[facing]})

    def spawn(self, x, y, z, facing):
        self._spawn = [x + 0.5, y, z + 0.5, YAW[facing]]

    # ---- Output ----------------------------------------------------------------------------------------------------
    def check(self):
        problems = []
        if not self.doors:
            problems.append("no doors")
        if not self._spawn:
            problems.append("no spawn()")
        for d in self.doors:
            ax, _, az, _ = d["arrive"]
            for y in (1, 2):
                if self.get(int(ax), y, int(az)) not in (AIR,) and "carpet" not in self.get(int(ax), y, int(az)):
                    problems.append(f"door to {d['to']}: the spot inside it ({int(ax)} {y} {int(az)}) is blocked")
        if self._spawn and self.get(int(self._spawn[0]), 1, int(self._spawn[2])) != AIR \
                and "carpet" not in self.get(int(self._spawn[0]), 1, int(self._spawn[2])):
            problems.append("spawn is inside a block")
        return problems

    def save(self, preview=True):
        problems = self.check()
        if problems:
            raise ValueError(f"{self.id}: " + "; ".join(problems))
        palette, index = [AIR], {AIR: 0}
        cells = []
        for y in range(self.h):
            for z in range(self.d):
                for x in range(self.w):
                    b = self.cells.get((x, y, z), AIR)
                    i = index.get(b)
                    if i is None:
                        i = index[b] = len(palette)
                        palette.append(b)
                    cells.append(i)
        data = {"id": self.id, "name": self.name, "built": "hand", "size": [self.w, self.h, self.d], "palette": palette,
                "rle": _rle(cells), "doors": self.doors, "uses": self.uses, "screens": self.screens, "texts": self.texts,
                "seats": self.seats, "spawn": self._spawn, "lights": []}
        path = os.path.join(HERE, f"{self.id}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))
        print(f"{self.id}: {self.w} x {self.h} x {self.d}, {len(self.cells)} blocks, {len(palette) - 1} kinds, "
              f"{len(self.doors)} doors, {len(self.uses)} stations, {len(self.screens)} screens -> {path}")
        if preview:
            try:
                import preview as pv
                print("preview:", pv.render(data))
            except ImportError as e:
                print("(no preview:", e, ")")
        return path


def _rle(cells):
    out = bytearray()

    def varint(v):
        while True:
            b = v & 127
            v >>= 7
            out.append(b | 128 if v else b)
            if not v:
                return

    i, n = 0, len(cells)
    while i < n:
        j = i + 1
        while j < n and cells[j] == cells[i]:
            j += 1
        varint(cells[i])
        varint(j - i)
        i = j
    return base64.b64encode(bytes(out)).decode("ascii")
