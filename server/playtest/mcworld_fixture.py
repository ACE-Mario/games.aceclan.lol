"""Makes a small made-up Minecraft (1.21-style) world for testing the world viewer (mcworld/ + server/mcsave.py).

    python server/playtest/mcworld_fixture.py <folder> [radius in chunks, default 20]

It writes <folder>/Test World: rolling hills with a sea, a small house buried in a hill (a named chest with items
inside, a torch, a glass window), a sign outside it, a cave tunnel under it, a player file and usercache.json.
Region r.-1.-1 is stored LZ4-compressed (like a server with region-file-compression=lz4), the rest zlib. Point the
games server at it with ACE_MCSAVE_ROOTS=<folder> to try the viewer without the real saves.
"""
import gzip, io, json, math, os, struct, sys, zlib
try:
    import lz4.block              # optional: without it, LZ4 chunks are written as one run of literals (still valid LZ4)
except ImportError:
    lz4 = None

# ---- NBT writer -------------------------------------------------------------------------------------------------------
class Byte(int): pass
class Short(int): pass
class Long(int): pass
class LongArray(list): pass
class Float(float): pass

def tag_of(v):
    if isinstance(v, Byte): return 1
    if isinstance(v, Short): return 2
    if isinstance(v, Long): return 4
    if isinstance(v, bool): return 1
    if isinstance(v, int): return 3
    if isinstance(v, Float): return 5
    if isinstance(v, float): return 6
    if isinstance(v, str): return 8
    if isinstance(v, LongArray): return 12
    if isinstance(v, list): return 9
    if isinstance(v, dict): return 10
    raise TypeError(type(v))

def w_str(out, s):
    b = s.encode(); out.write(struct.pack(">H", len(b))); out.write(b)

def w_val(out, t, v):
    if t == 1: out.write(struct.pack(">b", int(v)))
    elif t == 2: out.write(struct.pack(">h", v))
    elif t == 3: out.write(struct.pack(">i", v))
    elif t == 4: out.write(struct.pack(">q", v))
    elif t == 5: out.write(struct.pack(">f", v))
    elif t == 6: out.write(struct.pack(">d", v))
    elif t == 8: w_str(out, v)
    elif t == 12: out.write(struct.pack(">i", len(v))); [out.write(struct.pack(">q", x)) for x in v]
    elif t == 9:
        et = tag_of(v[0]) if v else 0
        out.write(struct.pack(">bi", et, len(v)))
        for x in v: w_val(out, et, x)
    elif t == 10:
        for k, x in v.items():
            tt = tag_of(x); out.write(struct.pack(">b", tt)); w_str(out, k); w_val(out, tt, x)
        out.write(b"\0")

def nbt(root):
    out = io.BytesIO(); out.write(b"\x0a"); w_str(out, ""); w_val(out, 10, root); return out.getvalue()

# ---- Terrain ----------------------------------------------------------------------------------------------------------
def height(x, z):
    return int(64 + 10 * math.sin(x / 37.0) + 8 * math.cos(z / 29.0) + 4 * math.sin((x + z) / 11.0))

HOUSE = (8, 8)       # house corner (world x, z)

def block(x, y, z, h):
    hx, hz = HOUSE
    # a small cobblestone house with a glass window on flat ground at y = 70..74
    if hx <= x < hx + 7 and hz <= z < hz + 7 and 70 <= y <= 75:
        edge = x in (hx, hx + 6) or z in (hz, hz + 6)
        if y == 75: return "minecraft:oak_planks"
        if edge:
            if y == 72 and x == hx + 3: return "minecraft:glass"
            if z == hz and x == hx + 3 and y in (70, 71): return "minecraft:air"
            return "minecraft:cobblestone"
        if y == 70 and x == hx + 1 and z == hz + 1: return "minecraft:chest"
        if y == 70 and x == hx + 5 and z == hz + 5: return "minecraft:torch"
        return "minecraft:air"
    if hx - 1 <= x < hx + 8 and hz - 1 <= z < hz + 8 and y == 69: return "minecraft:stone_bricks"
    if hx - 1 <= x < hx + 8 and hz - 1 <= z < hz + 8 and y > 69: return "minecraft:air"
    if x == hx + 3 and z == hz - 2 and y == 70: return "minecraft:oak_sign[rotation=8]"
    if y == -64: return "minecraft:bedrock"
    # a cave tunnel under the house at y = 30..33
    if 28 <= y <= 31 and abs(z - 10) <= 1 and -20 < x < 40: return "minecraft:air" if y > 28 else "minecraft:torch" if x % 8 == 0 else "minecraft:air"
    if y > h:
        return "minecraft:water" if y <= 60 else "minecraft:air"
    if y == h: return "minecraft:sand" if h <= 61 else "minecraft:grass_block[snowy=false]"
    if y > h - 4: return "minecraft:dirt"
    if y < 0: return "minecraft:deepslate"
    if (x * 7 + y * 13 + z * 3) % 97 == 0: return "minecraft:diamond_ore"
    return "minecraft:stone"

def pack(indices, n):
    bits = max(4, (n - 1).bit_length()); per = 64 // bits; out = []
    for i in range(0, 4096, per):
        v = 0
        for j, idx in enumerate(indices[i:i + per]): v |= idx << (j * bits)
        if v >= 1 << 63: v -= 1 << 64
        out.append(v)
    return LongArray(out)

def entry(state):
    if "[" in state:
        n, p = state[:-1].split("[")
        return {"Name": n, "Properties": dict(kv.split("=") for kv in p.split(","))}
    return {"Name": state}

def chunk(cx, cz):
    secs = []
    hs = [[height(cx * 16 + x, cz * 16 + z) for x in range(16)] for z in range(16)]
    for sy in range(-4, 20):
        states = []
        for ly in range(16):
            y = sy * 16 + ly
            for z in range(16):
                for x in range(16):
                    states.append(block(cx * 16 + x, y, cz * 16 + z, hs[z][x]))
        pal = list(dict.fromkeys(states))
        sec = {"Y": Byte(sy), "block_states": {"palette": [entry(s) for s in pal]}}
        if len(pal) > 1:
            ix = {s: i for i, s in enumerate(pal)}
            sec["block_states"]["data"] = pack([ix[s] for s in states], len(pal))
        secs.append(sec)
    be = []
    hx, hz = HOUSE
    if cx == hx >> 4 and cz == hz >> 4:
        be.append({"id": "minecraft:chest", "x": hx + 1, "y": 70, "z": hz + 1, "keepPacked": Byte(0), "CustomName": '"Loot box"',
                   "Items": [{"Slot": Byte(0), "id": "minecraft:diamond", "count": 12},
                             {"Slot": Byte(1), "id": "minecraft:oak_log", "count": 64},
                             {"Slot": Byte(13), "id": "minecraft:netherite_sword", "count": 1, "components": {"minecraft:custom_name": '"Big Stick"'}}]})
    if cx == (hx + 3) >> 4 and cz == (hz - 2) >> 4:
        be.append({"id": "minecraft:sign", "x": hx + 3, "y": 70, "z": hz - 2, "is_waxed": Byte(0),
                   "front_text": {"messages": ['"Welcome to"', '{"text":"ACE","bold":true}', '"base"', '""'], "color": "black", "has_glowing_text": Byte(0)},
                   "back_text": {"messages": ['""', '""', '""', '""'], "color": "black", "has_glowing_text": Byte(0)}})
    return {"DataVersion": 3953, "xPos": cx, "zPos": cz, "yPos": -4, "Status": "minecraft:full", "sections": secs,
            "block_entities": be}

def write_region(path, chunks, use_lz4=False):
    offs = bytearray(8192); body = io.BytesIO(); sector = 2
    for (lx, lz), root in chunks.items():
        raw = nbt(root)
        if use_lz4:
            comp, data = 4, lz4_frame(raw)
        else:
            comp, data = 2, zlib.compress(raw)
        rec = struct.pack(">IB", len(data) + 1, comp) + data
        n = (len(rec) + 4095) // 4096
        rec += b"\0" * (n * 4096 - len(rec))
        struct.pack_into(">I", offs, 4 * (lx + lz * 32), (sector << 8) | n)
        body.write(rec); sector += n
    with open(path, "wb") as f: f.write(bytes(offs)); f.write(body.getvalue())

def lz4_literals(part):
    """A valid raw LZ4 block holding the bytes as literals only (no compression), for when lz4 isn't installed."""
    n = len(part)
    head = bytearray([min(n, 15) << 4])
    if n >= 15:
        rest = n - 15
        while rest >= 255:
            head.append(255); rest -= 255
        head.append(rest)
    return bytes(head) + part

def lz4_frame(raw):
    """lz4-java's LZ4BlockOutputStream framing: magic, token (method 0x20), clen, dlen, checksum (unchecked), data, end."""
    out = io.BytesIO()
    for i in range(0, len(raw), 65536):
        part = raw[i:i + 65536]
        c = lz4.block.compress(part, store_size=False) if lz4 else lz4_literals(part)
        out.write(b"LZ4Block" + bytes([0x20 | 6]) + struct.pack("<iii", len(c), len(part), 0) + c)
    out.write(b"LZ4Block" + bytes([0x10]) + struct.pack("<iii", 0, 0, 0))
    return out.getvalue()

def make(root, R=20):
    """Writes the test world under root; returns its folder."""
    w = os.path.join(root, "Test World")
    os.makedirs(os.path.join(w, "region"), exist_ok=True)
    os.makedirs(os.path.join(w, "playerdata"), exist_ok=True)
    regions = {}
    for cx in range(-R, R):
        for cz in range(-R, R):
            regions.setdefault((cx >> 5, cz >> 5), {})[(cx & 31, cz & 31)] = chunk(cx, cz)
    for (rx, rz), ch in regions.items():
        write_region(os.path.join(w, "region", f"r.{rx}.{rz}.mca"), ch, use_lz4=(rx == -1 and rz == -1))
    level = {"Data": {"LevelName": "Test World", "Version": {"Name": "1.21.1"}, "SpawnX": 11, "SpawnY": 70, "SpawnZ": 4, "DataVersion": 3953}}
    open(os.path.join(w, "level.dat"), "wb").write(gzip.compress(nbt(level)))
    uid = "11111111-2222-3333-4444-555555555555"
    p = {"Pos": [12.5, 70.0, 3.5], "Rotation": [Float(180.0), Float(0.0)], "Dimension": "minecraft:overworld"}
    open(os.path.join(w, "playerdata", uid + ".dat"), "wb").write(gzip.compress(nbt(p)))
    json.dump([{"uuid": uid, "name": "TestPlayer"}], open(os.path.join(root, "usercache.json"), "w"))
    return w

if __name__ == "__main__":
    out = make(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 20)
    print("made", out)
