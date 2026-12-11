"""A stand-in for the ACE Link plugin, for testing the Hangout's Minecraft World without a Minecraft server.

    python minecraft/fake_plugin.py [--url http://localhost:5050] [--key KEY] [--seconds 60]

It sends a small made-up region (grass, a path, a little house), then every 250 ms: a player called "TestSteve" walking
round the house, a block added to a tower now and then, and it does whatever the Hangout asks (placing and breaking
blocks), printing each one. It also runs a fast Minecraft day (--day-seconds, with rain now and then), says a chat line
every 15 seconds and prints the Hangout's chat. The key defaults to server/saved/mclink/key.txt (or ACE_MCLINK_DIR/key.txt).
"""
import argparse
import base64
import json
import math
import os
import sys
import time
import urllib.request

SX, SY, SZ = 48, 24, 48


def rle(cells):
    out = bytearray()

    def varint(v):
        while True:
            b = v & 127
            v >>= 7
            out.append(b | 128 if v else b)
            if not v:
                return

    i = 0
    while i < len(cells):
        j = i + 1
        while j < len(cells) and cells[j] == cells[i]:
            j += 1
        varint(cells[i])
        varint(j - i)
        i = j
    return base64.b64encode(bytes(out)).decode()


class World:
    def __init__(self):
        self.palette = ["minecraft:air"]
        self.cells = [0] * (SX * SY * SZ)
        for x in range(SX):
            for z in range(SZ):
                self.set(x, 0, z, "minecraft:grass_block[snowy=false]")
        for z in range(SZ):
            for x in (23, 24):
                self.set(x, 0, z, "minecraft:dirt_path")
        # a little house
        for x in range(28, 36):
            for z in range(10, 18):
                for y in range(1, 5):
                    edge = x in (28, 35) or z in (10, 17)
                    if edge:
                        self.set(x, y, z, "minecraft:oak_log[axis=y]" if (x in (28, 35) and z in (10, 17)) else "minecraft:oak_planks")
                self.set(x, 5, z, "minecraft:spruce_planks")
        self.set(31, 1, 10, "minecraft:air")
        self.set(31, 2, 10, "minecraft:air")
        self.set(32, 3, 17, "minecraft:glass_pane[east=true,north=false,south=false,waterlogged=false,west=true]")
        self.set(29, 1, 11, "minecraft:chest[facing=south,type=single,waterlogged=false]")
        self.set(30, 3, 11, "minecraft:wall_torch[facing=south]")
        self.tower = 1

    def idx(self, state):
        if state not in self.palette:
            self.palette.append(state)
        return self.palette.index(state)

    def set(self, x, y, z, state):
        self.cells[(y * SZ + z) * SX + x] = self.idx(state)

    def get(self, x, y, z):
        return self.palette[self.cells[(y * SZ + z) * SX + x]]


def post(url, key, body):
    req = urllib.request.Request(url + "/api/mclink/sync", data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "X-ACE-Key": key})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return json.loads(e.read() or b"{}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:5050")
    ap.add_argument("--key")
    ap.add_argument("--seconds", type=float, default=60)
    ap.add_argument("--no-tower", action="store_true")
    ap.add_argument("--day-seconds", type=float, default=120, help="how long a whole Minecraft day takes here")
    ap.add_argument("--skin", default="", help="a textures.minecraft.net skin id for TestSteve (needs internet on the games server)")
    a = ap.parse_args()
    key = a.key
    if not key:
        d = os.environ.get("ACE_MCLINK_DIR") or os.path.join(os.path.dirname(__file__), "..", "server", "saved", "mclink")
        key = open(os.path.join(d, "key.txt")).read().strip()
    w = World()
    ack, hello, changes, t0, n, chat_ack, said = 0, True, [], time.time(), 0, -1, []
    while time.time() - t0 < a.seconds:
        n += 1
        body = {"ack": ack, "changes": changes, "players": []}
        changes = []
        if hello:
            body["hello"] = {"size": [SX, SY, SZ], "origin": [100, 63, -200], "world": "world", "server": "Fake ACE MC",
                             "version": "Paper 26.2 (fake)"}
            body["snapshot"] = {"palette": w.palette, "rle": rle(w.cells)}
        t = time.time() - t0
        body["players"] = [{"n": "TestSteve", "x": 32 + math.cos(t * 0.6) * 9, "y": 1, "z": 14 + math.sin(t * 0.6) * 9,
                            "f": (-math.degrees(t * 0.6) + 180) % 360, "s": False, **({"skin": a.skin} if a.skin else {})}]
        day = (t / a.day_seconds) % 1
        body["sky"] = {"t": int(day * 24000), "rain": 0.55 < day < 0.7, "thunder": False}
        if n % 60 == 0:
            said = [{"n": "TestSteve", "text": f"hello from Minecraft #{n // 60}"}]
        body["chat"], body["chatAck"] = said, chat_ack
        if not a.no_tower and n % 8 == 0 and w.tower < SY - 1:          # a tower grows by the path every 2 seconds
            w.set(20, w.tower, 30, "minecraft:stone_bricks")
            body["changes"].append([20, w.tower, 30, "minecraft:stone_bricks"])
            w.tower += 1
        try:
            ans = post(a.url, key, body)
        except OSError as e:                     # the games server is restarting: try again, like the plugin does
            print("games server not answering:", e, file=sys.stderr, flush=True)
            changes = body["changes"] + changes
            time.sleep(1)
            continue
        if ans.get("need"):
            hello = True
            continue
        if ans.get("error"):
            print("error:", ans["error"], file=sys.stderr)
            time.sleep(1)
            continue
        hello = False
        said = []
        for c in ans.get("chat") or []:
            print(f"chat from {c.get('src')}: {c.get('by')}: {c.get('text')}", flush=True)
        chat_ack = ans.get("chatAck", chat_ack)
        for seq, x, y, z, s, by in ans.get("edits", []):
            if seq <= ack:
                continue
            ack = seq
            cur = w.get(x, y, z)
            if s == "minecraft:air" and "chest" in cur:
                print(f"refused: {by} tried to break a chest at {x} {y} {z}")
                changes.append([x, y, z, cur])
                continue
            w.set(x, y, z, s)
            print(f"hangout edit #{seq}: {by} set {s} at {x} {y} {z}", flush=True)
        if ans.get("people"):
            if n % 20 == 0:
                print("hangout people:", [(p["n"], round(p["x"], 1), round(p["y"], 1), round(p["z"], 1)) for p in ans["people"]], flush=True)
        time.sleep(0.25)


if __name__ == "__main__":
    main()
