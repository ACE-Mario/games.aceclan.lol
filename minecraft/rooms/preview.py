"""A quick look at a built room without Minecraft: minecraft/rooms/preview/<id>.png with the floor plan (seen from
above with the ceiling off), and the four walls seen from inside. Doors are green, stations yellow, screens cyan,
spawn red. Colours are rough guesses from the block names."""
import base64
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "server"))

COLOURS = {"white": 0xe9ecec, "orange": 0xf07613, "magenta": 0xbd44b3, "light_blue": 0x3aafd9, "yellow": 0xf8c527,
           "lime": 0x70b919, "pink": 0xed8dac, "gray": 0x3e4447, "light_gray": 0x8e8e86, "cyan": 0x158991,
           "purple": 0x7a2aac, "blue": 0x35399d, "brown": 0x724728, "green": 0x546d1b, "red": 0xa12722, "black": 0x141519}
WOODS = {"oak": 0xa2834f, "spruce": 0x735531, "birch": 0xc0af79, "jungle": 0xa07351, "acacia": 0xa85a32, "dark_oak": 0x432b14,
         "mangrove": 0x763631, "cherry": 0xe2b2ac, "crimson": 0x653147, "warped": 0x2b6963, "pale_oak": 0xe3d9d6, "bamboo": 0xc2ad51}
MISC = {"stone": 0x7e7e7e, "deepslate": 0x484849, "blackstone": 0x2a2328, "quartz": 0xece6df, "sandstone": 0xd8cb9b,
        "brick": 0x976253, "nether_brick": 0x2c161a, "glass": 0xc0e0f0, "gold": 0xf6d03d, "iron": 0xdcdcdc, "copper": 0xc06c50,
        "lantern": 0xf2c162, "glowstone": 0xe0b060, "sea_lantern": 0xc8e0d8, "froglight": 0xf0ead0, "bookshelf": 0x75613f,
        "andesite": 0x888889, "diorite": 0xbcbcbc, "granite": 0x956756, "tuff": 0x6c6d66, "calcite": 0xdfe0dd, "mud": 0x89694f,
        "prismarine": 0x63ab9e, "obsidian": 0x0f0b19, "grass": 0x6a9a3a, "dirt": 0x86603f, "moss": 0x596d2d, "snow": 0xf9fefe,
        "terracotta": 0x985e43, "amethyst": 0x8562be, "emerald": 0x2acb57, "diamond": 0x62ede4, "lapis": 0x1f438c,
        "redstone": 0xaf1805, "netherite": 0x433d40, "hay": 0xa68b0c, "leaves": 0x3f7a28, "log": 0x6b5436}


def colour(block):
    n = block.replace("minecraft:", "").split("[")[0]
    for c in sorted(COLOURS, key=len, reverse=True):
        if n.startswith(c + "_") and any(k in n for k in ("wool", "concrete", "terracotta", "glass", "carpet", "bed", "banner", "candle")):
            return COLOURS[c]
    for w in sorted(WOODS, key=len, reverse=True):
        if n.startswith(w + "_") or n.startswith("stripped_" + w):
            return WOODS[w]
    for k in sorted(MISC, key=len, reverse=True):
        if k in n:
            return MISC[k]
    return 0x9a9a9a


def decode(data):
    raw = base64.b64decode(data["rle"])
    out, i = [], 0

    def vi():
        nonlocal i
        v = s = 0
        while True:
            b = raw[i]; i += 1; v |= (b & 127) << s; s += 7
            if not b & 128:
                return v
    while i < len(raw):
        v, k = vi(), vi()
        out += [v] * k
    return out


def render(data, path=None, px=6):
    from PIL import Image, ImageDraw
    sx, sy, sz = data["size"]
    cells, pal = decode(data), data["palette"]
    cols = [colour(b) for b in pal]
    at = lambda x, y, z: cells[(y * sz + z) * sx + x]

    def rgb(h, shade=1.0):
        return tuple(min(255, int(((h >> s) & 255) * shade)) for s in (16, 8, 0))

    # plan: the highest block from just under the ceiling down, shaded by height
    plan = Image.new("RGB", (sx * px, sz * px), (20, 20, 24))
    d = ImageDraw.Draw(plan)
    top = sy - 2
    for z in range(sz):
        for x in range(sx):
            for y in range(top, -1, -1):
                v = at(x, y, z)
                if v:
                    d.rectangle([x * px, z * px, x * px + px - 1, z * px + px - 1], fill=rgb(cols[v], 0.55 + 0.45 * y / max(1, top)))
                    break
    def mark(x, z, c, r=px):
        d.rectangle([x * px - r // 2, z * px - r // 2, x * px + r // 2, z * px + r // 2], outline=c, width=2)
    for dr in data.get("doors", []):
        mark(dr["x"], dr["z"], (60, 220, 90), px * 3)
    for u in data.get("uses", []):
        mark(u["x"], u["z"], (250, 210, 50))
    for s in data.get("screens", []):
        mark(s["x"] + 0.5, s["z"] + 0.5, (60, 220, 230))
    if data.get("spawn"):
        mark(data["spawn"][0], data["spawn"][2], (230, 60, 60), px * 2)

    # the four walls from inside: the first block you'd see looking at each wall from the middle
    def wall(view):
        if view in ("north", "south"):
            W = sx
            img = Image.new("RGB", (W * px, sy * px), (20, 20, 24))
            dd = ImageDraw.Draw(img)
            for y in range(sy):
                for i in range(W):
                    x = i if view == "north" else sx - 1 - i
                    rng = range(sz // 2, -1, -1) if view == "north" else range(sz // 2, sz)
                    for z in rng:
                        v = at(x, y, z)
                        if v:
                            dd.rectangle([i * px, (sy - 1 - y) * px, i * px + px - 1, (sy - y) * px - 1], fill=rgb(cols[v]))
                            break
        else:
            W = sz
            img = Image.new("RGB", (W * px, sy * px), (20, 20, 24))
            dd = ImageDraw.Draw(img)
            for y in range(sy):
                for i in range(W):
                    z = sz - 1 - i if view == "west" else i
                    rng = range(sx // 2, -1, -1) if view == "west" else range(sx // 2, sx)
                    for x in rng:
                        v = at(x, y, z)
                        if v:
                            dd.rectangle([i * px, (sy - 1 - y) * px, i * px + px - 1, (sy - y) * px - 1], fill=rgb(cols[v]))
                            break
        return img

    walls = [wall(v) for v in ("north", "east", "south", "west")]
    W = max(640, plan.width, sum(w.width for w in walls[:2]) + 8, sum(w.width for w in walls[2:]) + 8)
    H = plan.height + 2 * (max(w.height for w in walls) + 24) + 24
    sheet = Image.new("RGB", (W, H), (40, 40, 46))
    sd = ImageDraw.Draw(sheet)
    sd.text((4, 4), f"{data['id']} {sx}x{sy}x{sz}: plan (north up). Doors green, stations yellow, screens cyan, spawn red", fill=(230, 230, 230))
    sheet.paste(plan, (0, 20))
    y = plan.height + 28
    x = 0
    for name, w in zip(("north wall", "east wall", "south wall", "west wall"), walls):
        if x + w.width > W:
            x = 0
            y += max(ww.height for ww in walls) + 24
        sd.text((x + 2, y), name + " (from inside)", fill=(230, 230, 230))
        sheet.paste(w, (x, y + 14))
        x += w.width + 8
    path = path or os.path.join(HERE, "preview", f"{data['id']}.png")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sheet.save(path)
    return path


if __name__ == "__main__":
    import json
    for rid in sys.argv[1:]:
        with open(os.path.join(HERE, f"{rid}.json"), encoding="utf-8") as f:
            print(render(json.load(f)))
