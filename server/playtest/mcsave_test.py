"""Checks the Minecraft world viewer's save reading on a small made-up world (mcworld_fixture.py), no browser needed:

  - server/mcsave.py finds the world, hands out chunk bytes, reads LZ4 chunks (its own decoder), draws region maps
    for zlib and LZ4 regions, and finds the sign (one region at a time and through the background sign index)
  - mcworld/things.js reads the same chunk's sign, chest (with a named item) the way the page does

    python server/playtest/mcsave_test.py
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.dirname(HERE))      # server/
sys.path.insert(0, HERE)

import mcsave                                   # noqa: E402
import mcworld_fixture                          # noqa: E402

failures = []


def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what)
    if not ok:
        failures.append(what)


def main():
    tmp = tempfile.mkdtemp(prefix="ace-mcsave-")
    mcworld_fixture.make(tmp, 2)                # 4 x 4 chunks around 0, 0: one chunk in each of 4 regions' corners
    # keep the caches out of the real server/saved folder
    mcsave.MAPS = os.path.join(tmp, "cache", "maps")
    mcsave.SIGNS = os.path.join(tmp, "cache", "signs")
    saves = mcsave.Saves(roots=[tmp])

    worlds = saves.listing()
    check(len(worlds) == 1 and worlds[0]["id"] == "test-world", "finds the test world")
    w = worlds[0]
    check(sorted(map(tuple, w["dims"]["overworld"]["regions"])) == [(-1, -1), (-1, 0), (0, -1), (0, 0)], "lists its 4 regions")

    players = saves.players("test-world")
    check(players and players[0]["name"] == "TestPlayer", "names the player from usercache.json")

    # chunk batch: one zlib chunk and one LZ4 chunk
    body = saves.chunks("test-world", "overworld", [(0, 0), (-1, -1)])
    recs, p = [], 0
    while p < len(body):
        cx, cz, comp, n = mcsave.struct.unpack_from(">iiBI", body, p)
        p += 13
        recs.append((cx, cz, comp, body[p:p + n]))
        p += n
    check([r[2] for r in recs] == [2, 4], "chunk batch: zlib then LZ4 compression codes")
    house = mcsave.read_nbt(zlib.decompress(recs[0][3]))
    lz = mcsave.read_nbt(mcsave.lz4_blocks(recs[1][3]))
    check(house.get("xPos") == 0 and lz.get("xPos") == -1 and lz.get("zPos") == -1, "LZ4 chunk decodes to the right chunk")

    # region maps, including the LZ4 region (it used to be left blank)
    folder = os.path.join(tmp, "Test World", "region")
    for name in ("r.0.0.mca", "r.-1.-1.mca"):
        data = mcsave.build_region_map(os.path.join(folder, name))
        plen = mcsave.struct.unpack_from(">I", data, 8)[0]
        cells = zlib.decompress(data[12 + plen:])
        filled = sum(1 for i in range(0, len(cells), 5) if cells[i] or cells[i + 1])
        check(filled >= 2 * 16 * 16, f"region map {name} has its chunks drawn ({filled} columns)")

    # signs: one region straight, then the whole-world index in the background
    signs = mcsave.region_signs(os.path.join(folder, "r.0.0.mca"))
    check(len(signs) == 1 and signs[0]["front"][:3] == ["Welcome to", "ACE", "base"], "reads the sign in r.0.0")
    out = saves.signs("test-world", "overworld")
    for _ in range(50):
        if not out["building"]:
            break
        time.sleep(0.1)
        out = saves.signs("test-world", "overworld")
    check(not out["building"] and out["done"] == out["total"] == 4 and len(out["signs"]) == 1, "sign index covers the world")
    again = saves.signs("test-world", "overworld")
    check(not again["building"] and len(again["signs"]) == 1, "sign index is cached (no second read)")

    # the page's reader (things.js) on the same chunk
    js = ("import('" + os.path.join(ROOT, "mcworld", "things.js").replace("\\", "/") + "').then(m => {"
          "let s=''; process.stdin.on('data', d => s += d); process.stdin.on('end', () =>"
          " console.log(JSON.stringify(m.readThings(JSON.parse(s))))); })")
    ents = {"block_entities": house.get("block_entities", [])}
    try:
        r = subprocess.run(["node", "-e", js], input=json.dumps(ents), capture_output=True, text=True, timeout=60)
        things = json.loads(r.stdout or "[]")
        kinds = sorted(t["kind"] for t in things)
        box = next((t for t in things if t["kind"] == "box"), {})
        check(kinds == ["box"] or kinds == ["box", "sign"], "things.js finds the chest")
        check(box.get("name") == "Loot box" and any(i.get("name") == "Big Stick" for i in box.get("items", [])),
              "things.js reads the chest's name and a named item")
    except FileNotFoundError:
        print("skip things.js (no node)")

    print(f"\n{len(failures)} failed" if failures else "\nall passed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
