# Checks the world map extras the Hangout's Campaign Map Room uses (server/games/tabletop.py):
#  - the party's route ("trail"): a stop goes on it each time the party arrives at a scene a place leads to, not twice in
#    a row, players only get the stops they can see, and only the DM can take stops off or wipe it
#  - a place's "look" (only the known looks) and "about" note (players get it only once the place is shown)
# Run against server.py --local, or by tools/test/run.py (ACE_BASE points at a throwaway server).
import os, time, uuid
import socketio

URL = os.environ.get("ACE_BASE", "http://127.0.0.1:5050")


def client(name):
    c = socketio.Client()
    c.st = None
    c.on("state", lambda m: setattr(c, "st", m))
    c.connect(URL)
    c.pid = uuid.uuid4().hex[:16]
    return c


dm, pl = client("DM"), client("Pat")
room = dm.call("create", {"playerId": dm.pid, "name": "DM", "game": "dnd", "options": {"name": "route test " + uuid.uuid4().hex[:5]}})["room"]
time.sleep(2.5)
assert not pl.call("join", {"playerId": pl.pid, "name": "Pat", "room": room}).get("error")
act = lambda c, t, **d: c.call("action", {"type": t, **d})
sc1 = dm.st["active"]
for n in ("Road", "Town"):
    assert act(dm, "scene_add", name=n, cols=10, rows=10).get("ok")
time.sleep(0.4)
scs = {s["name"]: s["id"] for s in dm.st["scenes"]}
# a picture so the map exists (a 1x1 png), opened to players
png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
assert act(dm, "world_img", src=png).get("ok"), "world picture"
act(dm, "world_open", open=True)
assert act(dm, "mark_add", x=0.2, y=0.2, name="Keep", sc=sc1, shown=True, look="castle", about="Home.").get("ok")
assert act(dm, "mark_add", x=0.5, y=0.5, name="Road", sc=scs["Road"], shown=False, look="spaceship").get("ok")
assert act(dm, "mark_add", x=0.8, y=0.8, name="Town", sc=scs["Town"], shown=False, about="Secret plans").get("ok")
time.sleep(0.4)
mk = {m["name"]: m for m in dm.st["world"]["marks"]}
assert mk["Keep"]["look"] == "castle" and "look" not in mk["Road"], "only known looks are kept"
assert all(m["name"] != "Town" for m in pl.st["world"]["marks"]), "hidden place reached a player"
for sc in (sc1, scs["Road"], scs["Road"], scs["Town"], scs["Road"]):
    assert act(dm, "mark_go", id=[m for m in mk.values() if m["sc"] == sc][0]["id"]).get("ok")
    time.sleep(0.2)
time.sleep(0.5)
names = {m["id"]: m["name"] for m in dm.st["world"]["marks"]}
route = [names[t] for t in dm.st["world"]["trail"]]
print("route", route)
assert route == ["Keep", "Road", "Town", "Road"], route
pm = {m["name"]: m for m in pl.st["world"]["marks"]}
assert pm["Town"].get("about") == "Secret plans" and pm["Keep"].get("look") == "castle", "player view of a found place"
# hiding Town: the player's route skips it and the two Roads side by side squash into one
assert act(dm, "mark_edit", id=mk["Town"]["id"], set={"shown": False}).get("ok")
time.sleep(0.4)
pn = {m["id"]: m["name"] for m in pl.st["world"]["marks"]}
proute = [pn[t] for t in pl.st["world"]["trail"]]
assert proute == ["Keep", "Road"], proute
assert act(pl, "trail_undo").get("error"), "a player took a stop off the route"
assert act(dm, "trail_undo").get("ok")
time.sleep(0.3)
assert len(dm.st["world"]["trail"]) == 3
assert act(dm, "mark_del", id=mk["Road"]["id"]).get("ok")
time.sleep(0.3)
assert [names[t] for t in dm.st["world"]["trail"]] == ["Keep", "Town"], "deleted place left on the route"
assert act(dm, "mark_edit", id=mk["Keep"]["id"], set={"about": "", "look": ""}).get("ok")
time.sleep(0.3)
keep = [m for m in dm.st["world"]["marks"] if m["name"] == "Keep"][0]
assert "about" not in keep and "look" not in keep, "clearing the note/look"
assert act(dm, "trail_clear").get("ok")
time.sleep(0.3)
assert dm.st["world"]["trail"] == []
act(dm, "delete_campaign", confirm=True)
for c in (dm, pl):
    c.disconnect()
print("ok")
