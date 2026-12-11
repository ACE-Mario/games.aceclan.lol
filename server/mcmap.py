"""The ACE Hangout as a Minecraft map: every Hangout room turned into blocks, for the ACE Link plugin to build in its
own world on the clan Minecraft server ("ace_hangout").

The rooms come from the shared export (hangout/export/<room>.json, made by tools/hangout_map_export.mjs, the same files
the Roblox experience builds from): boxes, cylinders, balls and bounding boxes of everything else, in Hangout metres,
with their colours. This fills a grid of blocks with them (SCALE blocks a metre) and picks the Minecraft block nearest
each colour, then lays the rooms out in a row with a gap between them. Doors, signs, seats, game cabinets / tables and
the spawn point come along in block units, so the plugin can make doors teleport, put up the words and turn cabinets
into game stations.

    GET /api/mcmap/plan   (header X-ACE-Key: the Minecraft link key)
    -> {scale, made, rooms: [{id, name, origin: [x, y, z], size: [sx, sy, sz], m0: [x, y, z], palette, rle,
                               doors: [{x, y, z, w, h, yaw, to, id, label, arrive: [x, y, z, yaw]}],
                               texts: [{x, y, z, yaw, w, h, text, c}], uses: [{x, y, z, game?, table?, label}],
                               seats: [{x, y, z, yaw}], spawn: [x, y, z, yaw], lights: [{x, y, z}]}]}

Block coordinates are inside the room's grid (add origin for the map world). A Hangout position (metres, room-local)
is block (m - m0) * scale. The grid's bottom layer (y = 0) is the floor: Hangout y = 0 (feet) is block y = 1.
"""
import base64
import hmac
import json
import math
import os
import threading
import time

from flask import jsonify, request

SCALE = 2                              # blocks a metre: a 2.5 m door is 5 blocks tall
GAP = 12                               # blocks between rooms in the row
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXPORT = os.environ.get("ACE_HANGOUT_EXPORT") or os.path.join(HERE, "hangout", "export")
ROOMS = os.path.join(HERE, "minecraft", "rooms")    # rooms built by hand for Minecraft (one file per room)
MAX_CELLS = 3_000_000                  # per room
LIMIT = 44                             # metres from the middle of a room that are built (the Town Square is huge)
HEIGHT = 24                            # metres up

# Minecraft blocks with the average colour of their texture (sides): what each Hangout colour turns into.
BLOCKS = {
    "solid": [
        ("white_concrete", 0xcfd5d6), ("light_gray_concrete", 0x7d7d73), ("gray_concrete", 0x373a3e), ("black_concrete", 0x080a0f),
        ("brown_concrete", 0x603c20), ("red_concrete", 0x8e2121), ("orange_concrete", 0xe06101), ("yellow_concrete", 0xf1af15),
        ("lime_concrete", 0x5ea918), ("green_concrete", 0x495b24), ("cyan_concrete", 0x157788), ("light_blue_concrete", 0x2389c7),
        ("blue_concrete", 0x2c2e8f), ("purple_concrete", 0x64209c), ("magenta_concrete", 0xa9309f), ("pink_concrete", 0xd5658f),
        ("white_terracotta", 0xd1b2a1), ("light_gray_terracotta", 0x876b62), ("gray_terracotta", 0x392923), ("black_terracotta", 0x251610),
        ("brown_terracotta", 0x4d3323), ("red_terracotta", 0x8f3d2e), ("orange_terracotta", 0xa15325), ("yellow_terracotta", 0xba8523),
        ("lime_terracotta", 0x677534), ("green_terracotta", 0x4c532a), ("cyan_terracotta", 0x575b5b), ("light_blue_terracotta", 0x716c89),
        ("blue_terracotta", 0x4a3b5b), ("purple_terracotta", 0x764656), ("magenta_terracotta", 0x95576c), ("pink_terracotta", 0xa14e4e),
        ("terracotta", 0x985e43), ("white_wool", 0xe9ecec), ("light_gray_wool", 0x8e8e86), ("gray_wool", 0x3e4447),
        ("red_wool", 0xa12722), ("orange_wool", 0xf07613), ("yellow_wool", 0xf8c527), ("lime_wool", 0x70b919), ("green_wool", 0x546d1b),
        ("cyan_wool", 0x158991), ("light_blue_wool", 0x3aafd9), ("blue_wool", 0x35399d), ("purple_wool", 0x7a2aac),
        ("magenta_wool", 0xbd44b3), ("pink_wool", 0xed8dac), ("brown_wool", 0x724728),
        ("oak_planks", 0xa2834f), ("spruce_planks", 0x735531), ("birch_planks", 0xc0af79), ("jungle_planks", 0xa07351),
        ("acacia_planks", 0xa85a32), ("dark_oak_planks", 0x432b14), ("mangrove_planks", 0x763631), ("cherry_planks", 0xe2b2ac),
        ("crimson_planks", 0x653147), ("warped_planks", 0x2b6963), ("pale_oak_planks", 0xe3d9d6), ("stripped_dark_oak_log", 0x4a3b25),
        ("stone", 0x7e7e7e), ("smooth_stone", 0x9f9f9f), ("andesite", 0x888889), ("polished_andesite", 0x848685),
        ("diorite", 0xbcbcbc), ("granite", 0x956756), ("polished_granite", 0x9a6a59), ("deepslate_tiles", 0x363637),
        ("polished_deepslate", 0x484849), ("blackstone", 0x2a2328), ("polished_blackstone", 0x353038), ("tuff", 0x6c6d66),
        ("calcite", 0xdfe0dd), ("quartz_block", 0xece6df), ("smooth_sandstone", 0xe0d6aa), ("sandstone", 0xd8cb9b),
        ("red_sandstone", 0xb5621f), ("bricks", 0x976253), ("mud_bricks", 0x89694f), ("prismarine_bricks", 0x63ab9e),
        ("dark_prismarine", 0x335b4b), ("nether_bricks", 0x2c161a), ("iron_block", 0xdcdcdc), ("gold_block", 0xf6d03d),
        ("copper_block", 0xc06c50), ("oxidized_copper", 0x52a284), ("netherite_block", 0x433d40), ("lapis_block", 0x1f438c),
        ("emerald_block", 0x2acb57), ("diamond_block", 0x62ede4), ("redstone_block", 0xaf1805), ("amethyst_block", 0x8562be),
        ("packed_ice", 0x8db4fa), ("snow_block", 0xf9fefe), ("moss_block", 0x596d2d), ("hay_block", 0xa68b0c),
        ("bookshelf", 0x75613f), ("black_glazed_terracotta", 0x431e20),
    ],
    "glow": [
        ("sea_lantern", 0xacc7be), ("glowstone", 0xab8354), ("ochre_froglight", 0xf6e9a5), ("verdant_froglight", 0xe5f4e4),
        ("pearlescent_froglight", 0xf5f0ef), ("shroomlight", 0xf19347), ("redstone_lamp[lit=true]", 0xc6844c),
    ],
    "glass": [
        ("glass", 0xd9eff1), ("white_stained_glass", 0xffffff), ("light_gray_stained_glass", 0x999999), ("gray_stained_glass", 0x4c4c4c),
        ("black_stained_glass", 0x191919), ("brown_stained_glass", 0x664c33), ("red_stained_glass", 0x993333),
        ("orange_stained_glass", 0xd87f33), ("yellow_stained_glass", 0xe5e533), ("lime_stained_glass", 0x7fcc19),
        ("green_stained_glass", 0x667f33), ("cyan_stained_glass", 0x4c7f99), ("light_blue_stained_glass", 0x6699d8),
        ("blue_stained_glass", 0x334cb2), ("purple_stained_glass", 0x7f3fb2), ("magenta_stained_glass", 0xb24cd8),
        ("pink_stained_glass", 0xf27fa5), ("tinted_glass", 0x2c2730),
    ],
}
# what a material says about which blocks fit it
MT_PREFER = {
    "wood": ("planks", "log", "bookshelf"),
    "fabric": ("wool",),
    "stone": ("stone", "andesite", "diorite", "granite", "deepslate", "blackstone", "tuff", "calcite", "quartz", "sandstone", "bricks", "prismarine"),
    "metal": ("iron_block", "gold_block", "copper", "netherite", "concrete"),
    "plastic": ("concrete",),
}


def _rgb(c):
    try:
        v = int(str(c).lstrip("#"), 16)
        return (v >> 16) & 255, (v >> 8) & 255, v & 255
    except ValueError:
        return 200, 200, 200


def _dist(a, b):
    # weighted RGB ("redmean"): close enough for picking blocks
    rm = (a[0] + b[0]) / 2
    dr, dg, db = a[0] - b[0], a[1] - b[1], a[2] - b[2]
    return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db


_pick_cache = {}


def pick_block(colour, kind="solid", mt=None):
    key = (colour, kind, mt)
    if key in _pick_cache:
        return _pick_cache[key]
    rgb = _rgb(colour)
    opts = BLOCKS[kind]
    if kind == "solid" and mt in MT_PREFER:
        pref = [o for o in opts if any(w in o[0] for w in MT_PREFER[mt])]
        best = min(pref, key=lambda o: _dist(rgb, _rgb("%06x" % o[1])))
        # the material's own blocks unless they're way off the colour
        anyb = min(opts, key=lambda o: _dist(rgb, _rgb("%06x" % o[1])))
        if _dist(rgb, _rgb("%06x" % best[1])) > 3 * _dist(rgb, _rgb("%06x" % anyb[1])) + 6000:
            best = anyb
    else:
        best = min(opts, key=lambda o: _dist(rgb, _rgb("%06x" % o[1])))
    name = "minecraft:" + best[0]
    _pick_cache[key] = name
    return name


# ---- Shapes to blocks ------------------------------------------------------------------------------------------------
def _rot(q):
    """quaternion (x, y, z, w) -> rows of the rotation matrix"""
    x, y, z, w = q
    return ((1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)),
            (2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)),
            (2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)))


def _block_for(s):
    colour = s.get("tc") or s.get("c") or "#c8c8c8"
    r, g, b = _rgb(colour)
    if (s.get("e") or s.get("mt") == "neon") and 0.3 * r + 0.59 * g + 0.11 * b > 90:
        return pick_block(colour, "glow")            # a dark glowing thing (a screen that's off) is just dark
    if s.get("o", 1) < 0.85 or s.get("mt") == "glass":
        return pick_block(colour, "glass")
    return pick_block(colour, "solid", s.get("mt"))


def voxelize(room, scale=SCALE):
    b = room["bounds"]
    # outdoor rooms have a sky dome and far hills: keep to the part you walk round
    b = {"min": [max(b["min"][0], -LIMIT), b["min"][1], max(b["min"][2], -LIMIT)],
         "max": [min(b["max"][0], LIMIT), min(b["max"][1], HEIGHT), min(b["max"][2], LIMIT)]}
    x0, z0 = b["min"][0], b["min"][2]
    y0 = -1.0 / scale                              # one layer under the floor: the floor itself
    sx = max(1, math.ceil((b["max"][0] - x0) * scale))
    sz = max(1, math.ceil((b["max"][2] - z0) * scale))
    sy = max(2, math.ceil((b["max"][1] - y0) * scale) + 1)
    if sx * sy * sz > MAX_CELLS:
        raise ValueError(f"{room['id']} is too big for a Minecraft room")
    palette, index = ["minecraft:air"], {"minecraft:air": 0}
    cells = bytearray(sx * sy * sz)
    big = []                                     # palette indexes above 255 don't fit a bytearray: rare, kept apart
    vox = 1.0 / scale
    for s in room.get("shapes", []):
        if s.get("o", 1) < 0.12 or max(s["s"]) > 150:
            continue                               # see-through helpers (hit boxes, glows), sky domes
        state = _block_for(s)
        i = index.get(state)
        if i is None:
            i = index[state] = len(palette)
            palette.append(state)
        k = s.get("k", "box")
        px, py, pz = s["p"]
        hx, hy, hz = (max(v, vox) / 2 for v in s["s"])
        R = _rot(s.get("q") or (0, 0, 0, 1))
        # the shape's reach on each world axis
        ex = abs(R[0][0]) * hx + abs(R[0][1]) * hy + abs(R[0][2]) * hz
        ey = abs(R[1][0]) * hx + abs(R[1][1]) * hy + abs(R[1][2]) * hz
        ez = abs(R[2][0]) * hx + abs(R[2][1]) * hy + abs(R[2][2]) * hz
        ia, ib = max(0, math.floor((px - ex - x0) * scale)), min(sx - 1, math.floor((px + ex - x0) * scale))
        ja, jb = max(0, math.floor((py - ey - y0) * scale)), min(sy - 1, math.floor((py + ey - y0) * scale))
        ka, kb = max(0, math.floor((pz - ez - z0) * scale)), min(sz - 1, math.floor((pz + ez - z0) * scale))
        if ia > ib or ja > jb or ka > kb:
            continue
        rt = s.get("rt", 1) or 1
        for j in range(ja, jb + 1):
            cy = y0 + (j + 0.5) * vox - py
            for kk in range(ka, kb + 1):
                cz = z0 + (kk + 0.5) * vox - pz
                row = (j * sz + kk) * sx
                for ii in range(ia, ib + 1):
                    cx = x0 + (ii + 0.5) * vox - px
                    # into the shape's own frame (R transposed)
                    lx = R[0][0] * cx + R[1][0] * cy + R[2][0] * cz
                    ly = R[0][1] * cx + R[1][1] * cy + R[2][1] * cz
                    lz = R[0][2] * cx + R[1][2] * cy + R[2][2] * cz
                    # half-open, so a thin floor fills one layer, not two
                    if not (-hx <= lx < hx and -hy <= ly < hy and -hz <= lz < hz):
                        continue
                    if k == "cyl":
                        t = (ly + hy) / (2 * hy)               # 0 bottom .. 1 top
                        r = (1 + (rt - 1) * t) / max(1.0, rt)  # rt = top / bottom radius
                        if (lx / hx) ** 2 + (lz / hz) ** 2 > max(r, 0.15) ** 2 + 0.25 / max(hx * scale, 1) ** 2:
                            continue
                    elif k == "ball":
                        if (lx / hx) ** 2 + (ly / hy) ** 2 + (lz / hz) ** 2 > 1.0 + 0.3 / max(hx * scale, 1) ** 2:
                            continue
                    if i < 256:
                        cells[row + ii] = i
                    else:
                        big.append((row + ii, i))
    # outdoors (the Town Square): the ground stops where the Hangout's grass does; carry it on under the trees
    floor = sx * sz
    if sum(1 for c in range(floor) if not cells[c]) > floor * 0.3:
        g = index.get("minecraft:grass_block")
        if g is None:
            g = index["minecraft:grass_block"] = len(palette)
            palette.append("minecraft:grass_block")
        for c in range(floor):
            if not cells[c] and g < 256:
                cells[c] = g
    out = list(cells)
    for c, i in big:
        out[c] = i
    return {"size": [sx, sy, sz], "m0": [x0, y0, z0], "palette": palette, "cells": out}


def rle(cells):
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


def _yaw_deg(yaw):
    """Hangout facing (radians, 0 looks to +z) -> Minecraft yaw (degrees, 0 looks to +z, clockwise from above)."""
    return round(-math.degrees(yaw or 0) % 360, 1)


def room_plan(room, scale=SCALE):
    v = voxelize(room, scale)
    x0, y0, z0 = v["m0"]

    def at(p):
        return [round((p[0] - x0) * scale, 2), round((p[1] - y0) * scale, 2), round((p[2] - z0) * scale, 2)]

    doors = []
    for d in room.get("doors", []):
        a = d.get("arrive") or {}
        doors.append(dict(zip("xyz", at(d["p"])), w=round((d.get("w") or 1.6) * scale, 2), h=round((d.get("h") or 2.4) * scale, 2),
                          yaw=_yaw_deg(d.get("yaw")), to=d.get("to"), id=d.get("id"), label=d.get("label") or "",
                          open=d.get("open", True), arrive=at(a["p"]) + [_yaw_deg(a.get("yaw"))] if a.get("p") else None))
    screens = frames(room, v, scale)
    pictured = {id(sc["_src"]) for sc in screens}
    for sc in screens:
        del sc["_src"]
    texts = []
    for t in room.get("texts", []):
        lines = t.get("text") or []
        if not lines or not any(str(x).strip() for x in lines) or id(t) in pictured:
            continue                                 # words that come as a picture are drawn on the wall instead
        q = t.get("q") or (0, 0, 0, 1)
        R = _rot(q)
        yaw = math.atan2(R[0][2], R[2][2])          # where the face's +z points
        texts.append(dict(zip("xyz", at(t["p"])), yaw=_yaw_deg(yaw), nx=round(R[0][2], 3), ny=round(R[1][2], 3), nz=round(R[2][2], 3),
                          w=round((t.get("w") or 1) * scale, 2),
                          h=round((t.get("h") or 0.5) * scale, 2), text=[str(x)[:60] for x in lines[:4]], c=t.get("c") or "#ffffff"))
    uses = [dict(zip("xyz", at(u["p"])), label=u.get("label") or "", **{k: u[k] for k in ("game", "table") if u.get(k)})
            for u in room.get("uses", []) if u.get("game") or u.get("table")]
    seats = [dict(zip("xyz", at(s["p"])), yaw=_yaw_deg(s.get("yaw"))) for s in room.get("seats", [])]
    sp = room.get("spawn") or {"p": [0, 0, 0], "yaw": 0}
    return {"id": room["id"], "name": room.get("name") or room["id"], "size": v["size"], "m0": v["m0"], "scale": scale,
            "palette": v["palette"], "rle": rle(v["cells"]), "doors": doors, "texts": texts, "uses": uses, "seats": seats,
            "spawn": at(sp["p"]) + [_yaw_deg(sp.get("yaw"))],
            "lights": [dict(zip("xyz", at(l["p"]))) for l in room.get("lights", [])[:40]], "screens": screens}


CARDINAL = {(0, 1): "SOUTH", (0, -1): "NORTH", (1, 0): "EAST", (-1, 0): "WEST"}


def frames(room, v, scale):
    """Signs, pictures and screens with a picture in the export -> a grid of item frames on the wall in front of them
    (each frame holds one 128 x 128 map of the picture). Only ones on walls (facing sideways), at least a block big.
    Each: {x, y, z (top-left frame's block), rx, rz (one frame to the right), facing, w, h (frames), img, kind, game?}"""
    x0, y0, z0 = v["m0"]
    out = []
    uses = [u for u in room.get("uses", []) if u.get("game") or u.get("table")]
    seen = set()
    for src in list(room.get("texts", [])) + list(room.get("shapes", [])):
        img, n = src.get("img"), src.get("face")
        key = (img, round(src["p"][0], 1), round(src["p"][1], 1), round(src["p"][2], 1))
        if not img or key in seen:
            continue                                 # a sign's words and its board share one picture: hang it once
        seen.add(key)
        if not img or not isinstance(n, list) or len(n) != 3 or abs(n[1]) > 0.6:
            continue
        nx, nz = (round(n[0]), 0) if abs(n[0]) >= abs(n[2]) else (0, round(n[2]))
        if (nx, nz) not in CARDINAL:
            continue
        if "s" in src:                                # a shape: its size on the wall
            hx, hy, hz = (d / 2 for d in src["s"])
            R = _rot(src.get("q") or (0, 0, 0, 1))
            ex = abs(R[0][0]) * hx + abs(R[0][1]) * hy + abs(R[0][2]) * hz
            ey = abs(R[1][0]) * hx + abs(R[1][1]) * hy + abs(R[1][2]) * hz
            ez = abs(R[2][0]) * hx + abs(R[2][1]) * hy + abs(R[2][2]) * hz
            wm, hm = (2 * ez if nx else 2 * ex), 2 * ey
        else:
            wm, hm = src.get("w") or 1, src.get("h") or 0.5
        tw, th = round(wm * scale), round(hm * scale)
        if tw < 1 or th < 1 or tw * th > 120:
            continue                                 # too small to see as a picture (stays as words / blocks), or a whole wall
        # the picture's middle, in blocks, half a block out from its face: the layer of air the frames hang in
        cx = (src["p"][0] - x0) * scale + nx * 0.75
        cy = (src["p"][1] - y0) * scale
        cz = (src["p"][2] - z0) * scale + nz * 0.75
        rx, rz = nz, -nx                             # to the right, for someone looking at it (Minecraft is x east, z south)
        left = (cx - rx * tw / 2 + rx * 0.5, cz - rz * tw / 2 + rz * 0.5)
        top = cy + th / 2 - 0.5
        sc = {"x": math.floor(left[0]), "y": math.floor(top), "z": math.floor(left[1]), "rx": rx, "rz": rz,
              "facing": CARDINAL[(nx, nz)], "w": tw, "h": th, "img": img, "kind": src.get("kind") or ("sign" if "text" in src else "picture"),
              "_src": src}
        if sc["kind"] == "screen" and uses:          # a cabinet's screen: that game's live table
            u = min(uses, key=lambda u: (u["p"][0] - src["p"][0]) ** 2 + (u["p"][2] - src["p"][2]) ** 2)
            if (u["p"][0] - src["p"][0]) ** 2 + (u["p"][2] - src["p"][2]) ** 2 < 2.5 ** 2:
                sc["game"] = u.get("table") or u.get("game")
        out.append(sc)
    return out


def _rename_block(state):
    """Fix blocks Minecraft renamed (chain -> iron_chain) in hand-built rooms; the plugin pastes unknown blocks as white
    concrete. minecraft/rooms/blocks.py holds the list."""
    global _renames
    if _renames is None:
        try:
            import importlib.util
            spec = importlib.util.spec_from_file_location("ace_room_blocks", os.path.join(ROOMS, "blocks.py"))
            mod = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(mod)
            _renames = mod.rename
        except Exception:
            _renames = lambda s: s
    return _renames(state)


_renames = None


def hand_plan(built, room):
    """A room built by hand (minecraft/rooms/<id>.json, see SPEC.md) plus how Hangout positions map onto it: the Hangout
    room's floor is stretched over the built room's floor, so people stand in about the same part of the room."""
    b = room["bounds"]
    sx, sy, sz = built["size"]
    hw, hd = max(1.0, b["max"][0] - b["min"][0]), max(1.0, b["max"][2] - b["min"][2])
    if room["id"] == "townsquare":                   # its bounds are the sky; the square itself is about 90 m across
        hw = hd = 90.0
        b = {"min": [-45.0, 0, -45.0]}
    kx, kz = (sx - 2) / hw, (sz - 2) / hd
    plan = {k: built[k] for k in ("id", "name", "size", "palette", "rle", "doors", "uses", "screens", "texts", "seats", "spawn", "lights")
            if k in built}
    plan["palette"] = [_rename_block(b) for b in plan.get("palette", [])]
    plan["id"] = room["id"]
    plan.setdefault("name", room.get("name") or room["id"])
    plan["m0"] = [b["min"][0] - 1 / kx, -0.5, b["min"][2] - 1 / kz]
    plan["k"] = [round(kx, 4), 2, round(kz, 4)]
    plan["hand"] = True
    return plan


def build_plan(export_dir=EXPORT, scale=SCALE):
    with open(os.path.join(export_dir, "index.json"), encoding="utf-8") as f:
        index = json.load(f)
    rooms, cursor = [], 0
    for r in index.get("rooms", []):
        rid = r.get("id")
        path = os.path.join(export_dir, f"{rid}.json")
        if not rid or not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            room = json.load(f)
        hand = os.path.join(ROOMS, f"{rid}.json")
        if os.path.isfile(hand):                    # built by hand for Minecraft (minecraft/rooms/): use that instead
            with open(hand, encoding="utf-8") as f:
                plan = hand_plan(json.load(f), room)
        else:
            plan = room_plan(room, scale)
            plan["k"] = [scale, scale, scale]
        plan["origin"] = [cursor, 0, 0]
        cursor += plan["size"][0] + GAP
        rooms.append(plan)
    return {"scale": scale, "start": index.get("start") or "lounge", "made": index.get("made"), "rooms": rooms}


# ---- The route ---------------------------------------------------------------------------------------------------------
_cache = {"key": None, "json": None}
_lock = threading.Lock()


def _export_stamp():
    try:
        stamp = max(os.path.getmtime(os.path.join(EXPORT, f)) for f in os.listdir(EXPORT) if f.endswith(".json"))
    except (OSError, ValueError):
        return None
    try:
        hand = [os.path.getmtime(os.path.join(ROOMS, f)) for f in os.listdir(ROOMS) if f.endswith(".json")]
        return (stamp, max(hand, default=0), len(hand))
    except OSError:
        return stamp


def register(app, log, link_key):
    @app.route("/api/mcmap/plan")
    def mcmap_plan():
        given = request.headers.get("X-ACE-Key", "")
        key = link_key()
        if not given or not hmac.compare_digest(given.encode(), key.encode()):
            return jsonify(error="Wrong key."), 403
        stamp = _export_stamp()
        if stamp is None:
            return jsonify(error="The games server has no Hangout map export (hangout/export). Pull the games repo."), 404
        with _lock:
            if _cache["key"] != stamp:
                t = time.time()
                try:
                    _cache["json"] = json.dumps(build_plan(), separators=(",", ":"))
                except (OSError, ValueError, KeyError) as e:
                    return jsonify(error=f"The Hangout map export couldn't be read ({e})."), 500
                _cache["key"] = stamp
                log(f"Minecraft map: built the Hangout's rooms as blocks in {time.time() - t:.1f}s")
            body = _cache["json"]
        return app.response_class(body, mimetype="application/json")
