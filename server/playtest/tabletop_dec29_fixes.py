# Checks the Dec 29 Tabletop server fixes through a real games server (python server.py --local first):
# a player's new token can't land in the fog, cutscenes end for good when the party leaves, a character handed to
# another player takes its tokens, players can set their own initiative in a fight the DM added them to, players
# can't move by editing a token, DM rulers stay private unless shared, pings stay on their scene, others' sheet notes
# aren't sent, and deleted tokens leave the turn order with the turn passing on.
import os, sys, time, uuid
import socketio

URL = os.environ.get("ACE_BASE", "http://127.0.0.1:5050")
problems = []


def check(ok, what):
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok:
        problems.append(what)


def client(name):
    c = socketio.Client(); c.got = []; c.st = None
    c.on("live", lambda m: c.got.append(m)); c.on("state", lambda m: setattr(c, "st", m))
    c.connect(URL); c.pid = uuid.uuid4().hex[:16]; c.name = name
    return c


dm, p1, p2 = client("DM"), client("Pat"), client("Sam")
r = dm.call("create", {"playerId": dm.pid, "name": "DM", "game": "dnd", "options": {"name": "dec29 " + uuid.uuid4().hex[:5]}})
room = r["room"]; time.sleep(2)
for c in (p1, p2):
    c.call("join", {"playerId": c.pid, "name": c.name, "room": room})
time.sleep(.5)


def act(c, **d):
    out = c.call("action", {"type": d.pop("type"), **d}); time.sleep(.25)
    return out


sc1 = dm.st["active"]
act(dm, type="scene_add", name="Cellar", cols=10, rows=10)
sc2 = [s["id"] for s in dm.st["scenes"] if s["id"] != sc1][0]
act(dm, type="scene_edit", sc=sc1, fog=True, auto=True)
act(dm, type="fog", sc=sc1, cells=[v for y in range(3) for x in range(3) for v in (x, y)], show=True)

# 1. a player's token asked for deep in the fog lands where the party can see instead
act(p1, type="tok_add", sc=sc1, tok={"name": "Pat's hero", "x": 20, "y": 14})
t = next(t for t in dm.st["scenes"][0]["tokens"] if t["name"] == "Pat's hero")
check(t["x"] < 6 and t["y"] < 6, f"player token in the fog moved next to seen squares (at {t['x']},{t['y']})")

# 2. a cutscene ends for good when the party goes elsewhere
act(dm, type="cut_set", x=2, y=2, text="Look")
act(dm, type="scene_show", sc=sc2)
act(dm, type="scene_show", sc=sc1)
out = act(p1, type="tok_move", sc=sc1, id=t["id"], x=1, y=1)
check(not (isinstance(out, dict) and out.get("error")) and not dm.st.get("cut"), f"cutscene gone after leaving and coming back ({out})")

# 4. a character handed to Sam takes its token with it
act(p1, type="char_add", name="Bree", cid="bree0000000001")
ch = next(c for c in dm.st["chars"] if c["name"] == "Bree")
act(p1, type="tok_add", sc=sc1, tok={"name": "Bree", "char": ch["id"], "x": 1, "y": 0})
bt = next(t for t in dm.st["scenes"][0]["tokens"] if t["name"] == "Bree")
act(dm, type="char_edit", id=ch["id"], set={"owner": p2.pid})
out = act(p1, type="tok_move", sc=sc1, id=bt["id"], x=0, y=1)
moved = next(t for t in dm.st["scenes"][0]["tokens"] if t["id"] == bt["id"])
check(moved["x"] == 1 and moved["y"] == 0, f"old player can't move a handed-over token ({out})")

# 6. the DM adds Pat's token to the turn order; Pat can still type in their own roll
act(dm, type="init_add", sc=sc1, ids=[t["id"]])
e = next(e for e in dm.st["init"]["list"] if e.get("tok") == t["id"])
out = act(p1, type="init_set", id=e["id"], val=17)
e = next(e for e in dm.st["init"]["list"] if e.get("tok") == t["id"])
check(e["val"] == 17, f"player sets own initiative on a DM-made entry ({out})")

# 12. moving by tok_edit is ignored for players
before = next(t2 for t2 in dm.st["scenes"][0]["tokens"] if t2["id"] == t["id"])
act(p1, type="tok_edit", sc=sc1, id=t["id"], set={"x": 9, "y": 9})
after = next(t2 for t2 in dm.st["scenes"][0]["tokens"] if t2["id"] == t["id"])
check((after["x"], after["y"]) == (before["x"], before["y"]), "player can't jump a token by editing it")

# 13. DM rulers: private unless shared; pings only to that scene
for c in (p1, p2): c.got.clear()
dm.emit("live", {"k": "ruler", "sc": sc1, "p": [0, 0, 5, 5]}); time.sleep(.3)
check(not any(m.get("k") == "ruler" and "p" in m for m in p1.got), "DM ruler stays off players' screens")
dm.emit("live", {"k": "ruler", "sc": sc1, "p": [0, 0, 5, 5], "share": True}); time.sleep(.3)
check(any(m.get("k") == "ruler" for m in p1.got), "DM ruler shows when shared")
for c in (p1, p2): c.got.clear()
dm.emit("live", {"k": "ping", "sc": sc2, "x": 1, "y": 1}); time.sleep(.3)      # the DM pings the cellar, nobody's there
check(not p1.got and not p2.got, f"a ping on a scene players aren't on doesn't reach them ({p2.got})")
p1.emit("live", {"k": "ping", "sc": sc1, "x": 1, "y": 1}); time.sleep(.3)
check(any(m.get("k") == "ping" for m in p2.got), "a ping reaches players on the same scene")

# 7. someone else's sheet notes aren't sent
act(p1, type="char_edit", id=ch["id"], set={"notes": "secret plan"})
act(dm, type="char_edit", id=ch["id"], set={"notes": "secret plan"})
seen_by_p1 = next(c for c in p1.st["chars"] if c["id"] == ch["id"])
seen_by_p2 = next(c for c in p2.st["chars"] if c["id"] == ch["id"])
check("notes" not in seen_by_p1 and seen_by_p2.get("notes") == "secret plan", "sheet notes only for the owner and DM")

# 3/8. deleting the current turn's token passes the turn on and drops its triggers
act(dm, type="tok_add", sc=sc1, tok={"name": "Goblin", "x": 1, "y": 2})
g = next(t2 for t2 in dm.st["scenes"][0]["tokens"] if t2["name"] == "Goblin")
act(dm, type="init_add", sc=sc1, ids=[g["id"]])
ge = next(e for e in dm.st["init"]["list"] if e.get("tok") == g["id"])
act(dm, type="init_set", id=ge["id"], val=30)
act(dm, type="init_next")
while dm.st["init"]["cur"] != ge["id"]:
    act(dm, type="init_next")
act(dm, type="tok_del", sc=sc1, id=g["id"])
cur = dm.st["init"]["cur"]
check(cur and all(e.get("tok") != g["id"] for e in dm.st["init"]["list"]) and any(e["id"] == cur for e in dm.st["init"]["list"]),
      "deleted token leaves the turn order and the turn passes on")

for c in (dm, p1, p2):
    c.disconnect()
print("ALL PASS" if not problems else f"{len(problems)} PROBLEM(S)")
sys.exit(1 if problems else 0)
