"""Minecraft players' looks for the Hangout: the colours of their real Minecraft skin.

The ACE Link plugin sends each player's skin texture id (the hash at the end of their textures.minecraft.net URL).
This fetches that skin once (in the background, only from textures.minecraft.net), reads the PNG and picks three
colours the Hangout avatar uses: shirt (body), trousers (accent) and face (skin). Looks are kept in
saved/mclink/skins.json so a skin is only fetched the first time it's seen.

No Pillow: a skin is a small 8-bit RGB(A) PNG, decoded here.
"""
import json
import os
import re
import struct
import threading
import urllib.request
import zlib

HASH = re.compile(r"^[0-9a-f]{32,80}$")
URL = "https://textures.minecraft.net/texture/{}"
MAX_BYTES = 200_000
_lock = threading.Lock()
_looks = {}          # hash -> look dict, or None when the skin couldn't be read
_pending = set()
_loaded = False


def _file():
    from games.mcworld import SAVE_DIR
    return os.path.join(SAVE_DIR, "skins.json")


def _load():
    global _loaded
    _loaded = True
    try:
        with open(_file(), encoding="utf-8") as f:
            d = json.load(f)
        if isinstance(d, dict):
            _looks.update({k: v for k, v in d.items() if HASH.match(k) and isinstance(v, dict)})
    except (OSError, ValueError):
        pass


def _save():
    try:
        path = _file()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with _lock:
            data = {k: v for k, v in _looks.items() if v}
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))
        os.replace(tmp, path)
    except OSError:
        pass


def look_for(skin_hash):
    """The look for this skin if it's known; otherwise starts fetching it and returns None for now."""
    h = str(skin_hash or "").lower()
    if not HASH.match(h):
        return None
    with _lock:
        if not _loaded:
            _load()
        if h in _looks:
            return _looks[h]
        if h in _pending or len(_pending) > 4:
            return None
        _pending.add(h)
    threading.Thread(target=_fetch, args=(h,), daemon=True).start()
    return None


def _fetch(h):
    look = None
    try:
        req = urllib.request.Request(URL.format(h), headers={"User-Agent": "ACE-Games"})
        with urllib.request.urlopen(req, timeout=10) as r:
            png = r.read(MAX_BYTES + 1)
        if len(png) <= MAX_BYTES:
            look = look_from_png(png)
    except Exception:      # noqa: BLE001 - a bad skin or no internet just means the default look
        look = None
    with _lock:
        _pending.discard(h)
        _looks[h] = look
    if look:
        _save()


# ---- Reading the skin ------------------------------------------------------------------------------------------------
def decode_png(data):
    """-> (width, height, rows of (r, g, b, a) tuples). 8-bit RGB / RGBA / palette, not interlaced."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    p, idat, plte, trns = 8, b"", None, None
    w = h = depth = ctype = inter = None
    while p + 8 <= len(data):
        n, kind = struct.unpack(">I4s", data[p:p + 8])
        body = data[p + 8:p + 8 + n]
        p += 12 + n
        if kind == b"IHDR":
            w, h, depth, ctype, _, _, inter = struct.unpack(">IIBBBBB", body)
        elif kind == b"PLTE":
            plte = body
        elif kind == b"tRNS":
            trns = body
        elif kind == b"IDAT":
            idat += body
        elif kind == b"IEND":
            break
    if not w or w > 128 or h > 128 or depth != 8 or inter or ctype not in (2, 3, 6):
        raise ValueError("unsupported PNG")
    bpp = {2: 3, 3: 1, 6: 4}[ctype]
    raw = zlib.decompress(idat)
    stride = w * bpp
    rows, prev = [], bytearray(stride)
    q = 0
    for _ in range(h):
        f = raw[q]
        line = bytearray(raw[q + 1:q + 1 + stride])
        q += 1 + stride
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b = prev[i]
            c = prev[i - bpp] if i >= bpp else 0
            if f == 1:
                line[i] = (line[i] + a) & 255
            elif f == 2:
                line[i] = (line[i] + b) & 255
            elif f == 3:
                line[i] = (line[i] + ((a + b) >> 1)) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        prev = line
        px = []
        for x in range(w):
            if ctype == 6:
                px.append(tuple(line[x * 4:x * 4 + 4]))
            elif ctype == 2:
                px.append(tuple(line[x * 3:x * 3 + 3]) + (255,))
            else:
                k = line[x]
                rgb = tuple(plte[k * 3:k * 3 + 3]) if plte and k * 3 + 3 <= len(plte) else (0, 0, 0)
                px.append(rgb + ((trns[k] if trns and k < len(trns) else 255),))
        rows.append(px)
    return w, h, rows


def _main_colour(rows, boxes):
    """The most common colour (in coarse buckets) of the solid pixels in these boxes, averaged inside its bucket."""
    buckets = {}
    for x0, y0, x1, y1 in boxes:
        for y in range(y0, y1):
            if y >= len(rows):
                continue
            for x in range(x0, x1):
                if x >= len(rows[y]):
                    continue
                r, g, b, a = rows[y][x]
                if a < 128:
                    continue
                k = (r >> 5, g >> 5, b >> 5)
                e = buckets.setdefault(k, [0, 0, 0, 0])
                e[0] += 1; e[1] += r; e[2] += g; e[3] += b
    if not buckets:
        return None
    n, r, g, b = max(buckets.values(), key=lambda e: e[0])
    return "#%02x%02x%02x" % (r // n, g // n, b // n)


def look_from_png(png):
    w, h, rows = decode_png(png)
    if w != 64 or h not in (32, 64):
        return None
    # front faces in the standard skin layout
    face = _main_colour(rows, [(9, 11, 15, 16)])                 # lower face: cheeks, chin
    shirt = _main_colour(rows, [(20, 20, 28, 32), (44, 20, 48, 32)])   # body front + right arm front
    legs = _main_colour(rows, [(4, 20, 8, 32)] + ([(20, 52, 24, 64)] if h == 64 else []))
    if not (face and shirt and legs):
        return None
    return {"body": shirt, "accent": legs, "skin": face}
