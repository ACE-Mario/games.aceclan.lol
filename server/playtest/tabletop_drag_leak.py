# Checks live Tabletop drags never tell players where a hidden or fogged monster is. Run against server.py --local.
import socketio, time, uuid
import os
# ACE_BASE (set by tools/test/run.py) points at a throwaway test server; otherwise the usual local one.
URL = os.environ.get("ACE_BASE", "http://127.0.0.1:5050")
def client(name):
    c = socketio.Client(); c.got = []; c.st = None
    c.on("live", lambda m: c.got.append(m)); c.on("state", lambda m: setattr(c, "st", m))
    c.connect(URL); c.pid = uuid.uuid4().hex[:16]; c.name = name; return c
dm, p1, p2 = client("DM"), client("Pat"), client("Sam")
r = dm.call("create", {"playerId": dm.pid, "name": "DM", "game": "dnd", "options": {"name": "leak test " + uuid.uuid4().hex[:5]}})
room = r["room"]; time.sleep(2.5)
for c in (p1, p2): print(c.name, c.call("join", {"playerId": c.pid, "name": c.name, "room": room}))
time.sleep(0.5)
act = lambda c, **d: c.call("action", {"type": d.pop("type"), **d})
sc1 = dm.st["active"]
print(act(dm, type="scene_add", name="Cellar", cols=10, rows=10))
time.sleep(.3); sc2 = [s["id"] for s in dm.st["scenes"] if s["id"] != sc1][0]
# fog on scene 1, reveal left half only
print(act(dm, type="scene_edit", sc=sc1, fog=True))
cells = [v for y in range(16) for x in range(12) for v in (x, y)]
print(act(dm, type="fog", sc=sc1, cells=cells, show=True))
print(act(dm, type="tok_add", sc=sc1, tok={"name": "Goblin"}))
print(act(dm, type="tok_add", sc=sc1, tok={"name": "Lurker", "hidden": True}))
print(act(dm, type="tok_add", sc=sc2, tok={"name": "Rat"}))
time.sleep(.5)
toks = {t["name"]: t["id"] for s in dm.st["scenes"] for t in s["tokens"]}
# Sam takes the stairs to scene 2 (DM moves them there via 'at')
from_room = None
print("p1 sees", [t["name"] for t in p1.st["scenes"][0]["tokens"]])
def drag(id, sc, x, y): dm.emit("live", {"k": "drag", "sc": sc, "id": id, "x": x, "y": y}); time.sleep(.25)
for c in (p1, p2): c.got.clear()
drag(toks["Lurker"], sc1, 3, 3)
print("hidden drag ->", p1.got, p2.got); assert not p1.got and not p2.got
drag(toks["Goblin"], sc1, 4, 4)
print("visible drag ->", p1.got); assert p1.got[-1]["x"] == 4 and "off" not in p1.got[-1]
p1.got.clear()
drag(toks["Goblin"], sc1, 18, 9)
print("into fog ->", p1.got); assert p1.got[-1].get("off") and "x" not in p1.got[-1]
p1.got.clear(); p2.got.clear()
drag(toks["Rat"], sc2, 5, 5)
print("other scene ->", p1.got, p2.got); assert not p1.got and not p2.got
print("ALL PASS")
