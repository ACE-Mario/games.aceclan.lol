"""Chapter 1 playtest: a scripted DM and three bot players run the Forgotten Realms Chapter 1 file in ACE Tabletop.

    python chapter1_bots.py --file "Forgotten Realms - Chapter 1.json"            # against http://localhost:5050
    python chapter1_bots.py --file ... --url http://localhost:5050 --pace 2 --fresh

It makes (or with --fresh, remakes) a separate campaign "Chapter 1 playtest" so the real campaigns are untouched,
imports the file, makes three characters, then plays the chapter session by session: the Lamplit Quill, the cellar
rats, that night, the well, making peace, the lost soldier, the dwarves' bet, the sea tower, the cove and Dessa's deal,
back at the Quill, Pell, the coast road, Beregost and Maud's favour, Thune, and the ride home. Everything goes through the same
socket actions the page sends, so anyone with the page open sees it happen live. --pace is seconds between steps
(slow it down to watch). Anything the server refuses is written to playtest-report.txt next to this script.

Needs: pip install "python-socketio[client]"
"""
import argparse
import json
import os
import random
import sys
import time

import socketio

HERE = os.path.dirname(os.path.abspath(__file__))
CAMPAIGN = "Chapter 1 playtest"
SLUG = "c:chapter-1-playtest"
DM_ID = "playtestDM0001"
HEROES = [
    {"id": "playtestP10001", "name": "Kira (bot)", "char": {
        "name": "Kira Ashdown", "race": "Half-elf", "bg": "Sage", "kind": "Half-elf wizard",
        "cls": [{"n": "Wizard", "sub": "", "lv": 1}], "abil": {"str": 8, "dex": 14, "con": 13, "int": 16, "wis": 12, "cha": 10},
        "hp": 7, "mhp": 7, "ac": 12, "speed": 30, "initb": 0, "saves": ["int", "wis"],
        "skills": ["arcana", "investigation", "history", "perception"],
        "attacks": [{"n": "Fire Bolt", "hit": "+5", "dmg": "1d10 fire"}, {"n": "Dagger", "hit": "+4", "dmg": "1d4+2 piercing"}],
        "slots": [[2, 0]] + [[0, 0]] * 8, "c": "#8e4ec6"}},
    {"id": "playtestP20001", "name": "Bram (bot)", "char": {
        "name": "Bram Stonefist", "race": "Hill dwarf", "bg": "Soldier", "kind": "Dwarf fighter",
        "cls": [{"n": "Fighter", "sub": "", "lv": 1}], "abil": {"str": 16, "dex": 12, "con": 15, "int": 10, "wis": 13, "cha": 8},
        "hp": 13, "mhp": 13, "ac": 16, "speed": 25, "initb": 0, "saves": ["str", "con"],
        "skills": ["athletics", "intimidation", "perception"],
        "attacks": [{"n": "Warhammer", "hit": "+5", "dmg": "1d8+3 bludgeoning"}, {"n": "Handaxe", "hit": "+5", "dmg": "1d6+3 slashing"}],
        "c": "#e5484d"}},
    {"id": "playtestP30001", "name": "Wren (bot)", "char": {
        "name": "Wren Tallow", "race": "Lightfoot halfling", "bg": "Urchin", "kind": "Halfling rogue",
        "cls": [{"n": "Rogue", "sub": "", "lv": 1}], "abil": {"str": 8, "dex": 16, "con": 12, "int": 13, "wis": 12, "cha": 14},
        "hp": 9, "mhp": 9, "ac": 14, "speed": 25, "initb": 0, "saves": ["dex", "int"],
        "skills": ["acrobatics", "sleight of hand", "stealth", "investigation", "perception"], "expert": ["stealth", "sleight of hand"],
        "attacks": [{"n": "Shortsword", "hit": "+5", "dmg": "1d6+3 piercing"}, {"n": "Shortbow", "hit": "+5", "dmg": "1d6+3 piercing"}],
        "c": "#30a46c"}},
]
ATTACK = {"playtestP10001": ("Fire Bolt", "1d20+5", "1d10"), "playtestP20001": ("Warhammer", "1d20+5", "1d8+3"),
          "playtestP30001": ("Shortsword", "1d20+5", "1d6+3")}

report = []
PACE = 1.5


def note(msg):
    stamp = time.strftime("%H:%M:%S")
    print(f"[{stamp}] {msg}", flush=True)


def problem(msg):
    note("!! " + msg)
    report.append(msg)


def pause(mult=1.0):
    time.sleep(PACE * mult)


class Bot:
    def __init__(self, url, pid, name):
        self.pid, self.name, self.url = pid, name, url
        self.state = None
        self.sio = socketio.Client(reconnection=True)
        self.sio.on("state", self._on_state)
        self.sio.connect(url, transports=["websocket", "polling"], wait_timeout=20)

    def _on_state(self, data):
        self.state = data

    def call(self, event, data):
        return self.sio.call(event, data, timeout=60) or {}

    def join(self, room):
        r = self.call("join", {"playerId": self.pid, "room": room, "name": self.name})
        if r.get("error"):
            raise SystemExit(f"{self.name} couldn't join: {r['error']}")
        return r

    def act(self, type_, quiet=False, **data):
        r = self.call("action", {"type": type_, **data})
        if r.get("error") and not quiet:
            problem(f"{self.name}: {type_} {json.dumps({k: v for k, v in data.items() if k != 'part'})[:140]} -> {r['error']}")
        return r

    def say(self, text):
        self.act("chat", text=text)
        pause(0.6)

    def roll(self, expr, label, to=None):
        r = self.act("roll", expr=expr, label=label, **({"to": to} if to else {}))
        pause(0.4)
        return r

    def wait_state(self, test, secs=8):
        end = time.time() + secs
        while time.time() < end:
            if self.state and test(self.state):
                return True
            time.sleep(0.1)
        return False

    def bye(self):
        try:
            self.sio.disconnect()
        except Exception:
            pass


# ---- reading the DM's view ------------------------------------------------------------------
def camp(dm):
    return dm.state or {}


def _by_id(v):
    return {o["id"]: o for o in v} if isinstance(v, list) else (v or {})


def scenes(dm):
    return {sc["id"]: sc for sc in camp(dm).get("scenes") or []}


def scene(dm, sid):
    sc = scenes(dm).get(sid)
    if not sc:
        return {}
    return {**sc, "tokens": _by_id(sc.get("tokens")), "props": _by_id(sc.get("props")), "trig": _by_id(sc.get("trig"))}


def chars(dm):
    return _by_id(camp(dm).get("chars"))


def hero_tokens(dm, sid):
    sc = scene(dm, sid)
    owners = {h["id"] for h in HEROES}
    return {t.get("owner"): t for t in (sc.get("tokens") or {}).values() if t.get("owner") in owners or t.get("char")}


def tok_of(dm, sid, hero):
    for t in (scene(dm, sid).get("tokens") or {}).values():
        if t.get("owner") == hero.pid:
            return t
    return None


def near_squares(dm, sid, x, y, skip=None, reach=6):
    """Open squares around (x, y), nearest first: on the map, not rock or wall, nobody standing there."""
    sc = scene(dm, sid)
    cols, rows, T = sc["cols"], sc["rows"], sc.get("tiles") or ""
    drawn = bool(T.strip("."))
    taken = {(int(t["x"]), int(t["y"])) for t in sc["tokens"].values() if t.get("id") != skip and not t.get("hidden")}
    out = []
    for r in range(0, reach + 1):
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if max(abs(dx), abs(dy)) != r:
                    continue
                cx, cy = x + dx, y + dy
                if 0 <= cx < cols and 0 <= cy < rows and (cx, cy) not in taken:
                    if not drawn or T[cy * cols + cx] in "fogdlt,_=~sp":
                        out.append((cx, cy))
    return out or [(x, y)]


def free_near(dm, sid, x, y, skip=None):
    return near_squares(dm, sid, x, y, skip)[0]


# ---- the table ------------------------------------------------------------------------------
class Table:
    def __init__(self, dm, heroes):
        self.dm, self.heroes = dm, heroes
        self.cids = {}

    @property
    def at(self):
        return camp(self.dm).get("active")

    def heroes_say(self, *lines):
        for h, line in zip(self.heroes, lines):
            if line:
                h.say(line)

    def walk(self, h, x, y, label=None, doors=True):
        sid = self.at
        t = tok_of(self.dm, sid, h)
        if not t:
            problem(f"{h.name} has no token on {sid}")
            return
        err = None
        for n, (fx, fy) in enumerate(near_squares(self.dm, sid, x, y, skip=t["id"])[:30]):
            if doors and n == 3:                  # the nearest squares are refused: open the shut doors on the way first
                if self.open_doors(h, t, x, y):
                    return self.walk(h, x, y, label, doors=False)
            r = h.act("tok_move", sc=sid, id=t["id"], x=fx, y=fy, quiet=True)
            err = r.get("error")
            if not err:
                if n >= 12:
                    problem(f"{h.name}: {label or (x, y)} on {sid} is hard to reach, got to ({fx},{fy}) on try {n + 1}")
                break
        if err and doors and self.open_doors(h, t, x, y):
            return self.walk(h, x, y, label, doors=False)
        if err:
            problem(f"{h.name} couldn't walk anywhere near {label or (x, y)} on {sid}: {err}")
        pause(0.5)

    def open_doors(self, h, t, x, y):
        """Like a player clicking the shut doors between them and where they're going (one try per walk)."""
        sid = self.at
        sc = scenes(self.dm).get(sid) or {}
        opened = 0
        for w in sc.get("walls") or []:
            if not w.get("door") or w.get("open") or w.get("locked") or w.get("secret"):
                continue
            wx, wy = w["p"][0], w["p"][1]
            if min(dist({"x": wx, "y": wy}, t), dist({"x": wx, "y": wy}, {"x": x, "y": y})) <= 14:
                r = h.act("door", sc=sid, id=w["id"], quiet=True)
                if not r.get("error"):
                    opened += 1
        if opened:
            note(f"{h.name} opened {opened} door(s)")
            pause(0.4)
        return opened

    def party_to(self, x, y, label=None):
        for h in self.heroes:
            self.walk(h, x, y, label)

    def use(self, h, x=None, y=None, tok=None, via=()):
        sid = self.at
        for vx, vy in via:                         # through a doorway first, like a player would
            self.walk(h, vx, vy, f"the way in ({vx},{vy})")
        if tok:
            t = scene(self.dm, sid)["tokens"].get(tok)
            if t:
                self.walk(h, int(t["x"]), int(t["y"]), t.get("name"))
            h.act("interact", sc=sid, tok=tok)
        else:
            self.walk(h, x, y)
            h.act("interact", sc=sid, x=x, y=y)
        pause()

    def pending(self):
        out = []
        for tid, tr in (scene(self.dm, self.at).get("trig") or {}).items():
            if tr.get("pending"):
                out.append((tid, tr))
        return out

    def dm_calls(self, roller=None, skill=None, dc=None, expr="1d20+3"):
        """The DM answers any ask-first trigger: the player rolls, the DM sets it off or skips it."""
        for tid, tr in self.pending():
            who = roller or self.heroes[0]
            if dc:
                r = who.roll(expr, skill or tr["name"])
                total = ((r.get("roll") or {}).get("total")) if isinstance(r, dict) else None
                total = total if total is not None else last_roll(self.dm, who)
                ok = total is None or total >= dc
                self.dm.say(f"{tr['name']}: {'that works' if ok else 'not quite'}." if total is not None else tr["name"])
            else:
                ok = True
            self.dm.act("trig_go", sc=self.at, id=tid, **({} if ok else {"skip": True}))
            note(f"DM {'set off' if ok else 'skipped'} trigger '{tr['name']}'")
            pause()

    def go(self, prop_id, why=""):
        sid = self.at
        pr = (scene(self.dm, sid).get("props") or {}).get(prop_id)
        if pr:
            for h in self.heroes:                  # everyone walks up to the stairs first, like a real table
                self.walk(h, pr["x"], pr["y"])
        r = self.dm.act("link_go", sc=sid, id=prop_id)
        if not r.get("error"):
            self.dm.wait_state(lambda s: camp(self.dm).get("active") != sid)
            note(f"== party moves to {scene(self.dm, self.at).get('name')} {why}")
        pause(1.5)

    def show(self, sid):
        self.dm.act("scene_show", sc=sid)
        self.dm.wait_state(lambda s: camp(self.dm).get("active") == sid)
        note(f"== DM shows {scene(self.dm, sid).get('name')}")
        pause(1.5)

    def reveal(self, *tok_ids):
        for tid in tok_ids:
            self.dm.act("tok_edit", sc=self.at, id=tid, set={"hidden": False})
        pause(0.5)

    def turn_moved(self, was, wait=3.0):
        """Wait until the DM's copy of the turn order has moved on, so the next turn isn't read from stale state."""
        end = time.time() + wait
        while time.time() < end:
            if (camp(self.dm).get("init") or {}).get("cur") != was:
                return True
            time.sleep(0.1)
        return False

    def fight(self, monster_ids, rounds=4):
        sid = self.at
        sc = scene(self.dm, sid)
        mons = [m for m in monster_ids if m in sc["tokens"]]
        self.reveal(*[m for m in mons if sc["tokens"][m].get("hidden")])
        self.dm.say("Roll initiative!")
        self.dm.act("init_add", sc=sid, ids=mons, roll=True)
        for h in self.heroes:
            t = tok_of(self.dm, sid, h)
            if t:
                h.act("init_add", sc=sid, ids=[t["id"]], roll=True)
                pause(0.4)
        self.dm.act("init_next")
        pause()
        alive = lambda: [m for m in mons if m in scene(self.dm, sid).get("tokens", {}) and not dead(scene(self.dm, sid)["tokens"][m])]
        turns = 0
        while alive() and turns < rounds * (len(mons) + 3):
            turns += 1
            init = camp(self.dm).get("init") or {}
            cur = next((e for e in init.get("list", []) if e["id"] == init.get("cur")), None)
            if not cur:
                break
            hero = next((h for h in self.heroes if tok_of(self.dm, sid, h) and tok_of(self.dm, sid, h)["id"] == cur.get("tok")), None)
            if hero:
                target = min(alive(), key=lambda m: dist(scene(self.dm, sid)["tokens"][m], tok_of(self.dm, sid, hero)))
                mt = scene(self.dm, sid)["tokens"][target]
                if hero.pid != "playtestP10001":   # the wizard stays back and casts
                    self.walk(hero, int(mt["x"]), int(mt["y"]), mt["name"])
                name, hit, dmg = ATTACK[hero.pid]
                r = hero.roll(hit, f"{name} at {mt['name']}")
                total = last_roll(self.dm, hero)
                if total is not None and total >= (mt.get("ac") or 10):
                    hero.roll(dmg, f"{name} damage")
                    d = last_roll(self.dm, hero) or 4
                    self.dm.act("tok_edit", sc=sid, id=target, set={"hpd": -d})
                    left = scene(self.dm, sid)["tokens"].get(target, {})
                    if dead(left):
                        self.dm.say(f"{mt['name']} goes down.")
                        self.dm.act("tok_edit", sc=sid, id=target, set={"conds": ["unconscious"]}, quiet=True)
                else:
                    self.dm.say("Miss.")
                hero.act("init_next")
                self.turn_moved(cur["id"])
            else:
                mt = scene(self.dm, sid)["tokens"].get(cur.get("tok") or "")
                if mt and not dead(mt) and not mt.get("hidden"):
                    victim = random.choice(self.heroes)
                    vt = tok_of(self.dm, sid, victim)
                    if vt:
                        x, y = free_near(self.dm, sid, int(vt["x"]), int(vt["y"]), skip=mt["id"])
                        self.dm.act("tok_move", sc=sid, id=mt["id"], x=x, y=y)
                        pause(0.4)
                        self.dm.act("roll", expr="1d20+4", label=f"{mt['name']} attacks {vt['name']}")
                        total = last_roll(self.dm, self.dm)
                        if total is not None and total >= (vt.get("ac") or 12):
                            self.dm.act("roll", expr="1d4+1", label=f"{mt['name']} damage")
                            d = last_roll(self.dm, self.dm) or 3
                            self.dm.act("tok_edit", sc=sid, id=vt["id"], set={"hpd": -d})
                self.dm.act("init_next")
                self.turn_moved(cur["id"])
            pause()
        for m in mons:
            t = scene(self.dm, sid).get("tokens", {}).get(m)
            if t and not dead(t):
                self.dm.say(f"{t['name']} flees into the dark.")
                self.dm.act("tok_edit", sc=sid, id=m, set={"hidden": True})
        self.dm.act("init_clear")
        note(f"fight over after {turns} turns")
        pause()

    # ---- looking things up by name, so the script survives the file being rebuilt ----
    def tid(self, name, sid=None):
        sid = sid or self.at
        for k, t in (scene(self.dm, sid).get("tokens") or {}).items():
            if t.get("name") == name:
                return k
        problem(f"no token called {name!r} on {sid}")
        return None

    def link(self, to):
        for k, p in (scene(self.dm, self.at).get("props") or {}).items():
            if p.get("to") == to:
                return k
        problem(f"no way from {self.at} to {to}")
        return None

    def to(self, sid, why=""):
        k = self.link(sid)
        if k:
            self.go(k, why)
        if self.at != sid:
            problem(f"party didn't reach {sid} (still on {self.at})")

    def decide(self, part, go=True, roller=None, skill=None, dc=None, expr="1d20+3"):
        """The DM answers the ask-first trigger(s) with `part` in the name: roll if asked, then set it off or skip it."""
        hits = [(k, t) for k, t in self.pending() if part in t["name"]]
        if not hits:
            problem(f"expected a 'your call' pop-up for {part!r} on {self.at}, there wasn't one")
            return False
        for k, tr in hits:
            ok = go
            if go and dc:
                who = roller or self.heroes[0]
                who.roll(expr, skill or tr["name"])
                total = last_roll(self.dm, who)
                ok = total is None or total >= dc
                self.dm.say(f"{tr['name']}: {'that works' if ok else 'not quite'}.")
            self.dm.act("trig_go", sc=self.at, id=k, **({} if ok else {"skip": True}))
            note(f"DM {'set off' if ok else 'skipped'} trigger '{tr['name']}'")
            pause()
        return True

    def skip_all(self, why=""):
        for k, tr in self.pending():
            self.dm.act("trig_go", sc=self.at, id=k, skip=True)
            note(f"DM skipped trigger '{tr['name']}' {why}")
        pause(0.5)

    def has_item(self, name):
        items = _by_id(camp(self.dm).get("items"))
        it = next((i for i in items.values() if i.get("name") == name), None)
        if not it:
            problem(f"item {name!r} isn't in the file")
        elif not it.get("given"):
            problem(f"the party should have {name!r} by now, but it wasn't given")
        else:
            note(f"party has: {name}")

    def short_rest(self):
        for h in self.heroes:
            cid = self.cids.get(h.pid)
            if cid:
                h.act("char_rest", id=cid, quiet=True)
        pause()


def dead(t):
    hp = t.get("hp")
    return hp is not None and hp <= 0


def dist(a, b):
    if not a or not b:
        return 99
    return max(abs(a["x"] - b["x"]), abs(a["y"] - b["y"]))


def last_roll(dm, who):
    log = (camp(dm).get("log") or [])[::-1]
    for e in log:
        if e.get("kind") == "roll" and e.get("by") in (who.pid,):
            return (e.get("roll") or {}).get("total")
    return None


# ---- the session ----------------------------------------------------------------------------
def setup(url, path, fresh):
    dm = Bot(url, DM_ID, "DM (bot)")
    r = dm.call("join", {"playerId": DM_ID, "room": SLUG, "name": "DM (bot)"})
    if not r.get("error") and fresh:
        dm.act("delete_campaign", confirm=True, quiet=True)
        time.sleep(1.5)
        dm.bye()
        dm = Bot(url, DM_ID, "DM (bot)")
        r = {"error": "gone"}
    if r.get("error"):
        r = dm.call("create", {"playerId": DM_ID, "game": "dnd", "name": "DM (bot)", "options": {"name": CAMPAIGN}})
        if r.get("error"):
            raise SystemExit("Couldn't make the playtest campaign: " + r["error"])
        note("made campaign " + CAMPAIGN)
        dm.wait_state(lambda s: (s.get("camp") or s).get("owner") == DM_ID or s.get("dm"), 6)
        time.sleep(2.5)                              # the owner is set on the server's next tick
        text = open(path, encoding="utf-8").read()
        up, size = "pt" + str(random.randint(10000, 99999)), 300000
        n = max(1, -(-len(text) // size))
        for i in range(n):
            r = dm.act("import_part", up=up, i=i, n=n, part=text[i * size:(i + 1) * size])
        if r.get("error"):
            raise SystemExit("Import failed: " + r["error"])
        dm.wait_state(lambda s: len(scenes(dm)) > 5, 10)
        note(f"imported {len(scenes(dm))} scenes")
    else:
        note("joined the existing playtest campaign (use --fresh to start over)")
    heroes = []
    for h in HEROES:
        b = Bot(url, h["id"], h["name"])
        b.join(SLUG)
        heroes.append(b)
    time.sleep(1)
    return dm, heroes


def make_characters(table):
    dm = table.dm
    have = {c.get("owner"): cid for cid, c in chars(dm).items()}
    for spec, h in zip(HEROES, table.heroes):
        if h.pid in have:
            table.cids[h.pid] = have[h.pid]
            continue
        cid = "pt" + h.pid[-6:] + "c"
        h.act("char_add", name=spec["char"]["name"], cid=cid, set=spec["char"])
        table.cids[h.pid] = cid
        note(f"{h.name} made {spec['char']['name']}")
        pause(0.6)
    sid = table.at
    sp = scene(dm, sid).get("spawn") or {"x": 2, "y": 2}
    for i, h in enumerate(table.heroes):
        if tok_of(dm, sid, h):
            continue
        ch = chars(dm).get(table.cids[h.pid])
        if not ch:
            problem(f"{h.name}'s character didn't show up")
            continue
        x, y = free_near(dm, sid, sp["x"] + i, sp["y"])
        h.act("tok_add", sc=sid, tok={"name": ch["name"], "char": ch["id"], "c": ch.get("c"), "x": x, "y": y})
        pause(0.5)


def play(table):
    dm, (kira, bram, wren) = table.dm, table.heroes
    T = table

    # ======== Session 1: the Lamplit Quill, the rats, that night ========
    if T.at != "lamplitquill":
        T.show("lamplitquill")
    dm.say("Welcome to Candlekeep. Brother Edric wrote down your regrets at the gate. Now: the Lamplit Quill, rain on the windows.")
    T.party_to(8, 3, "the bar")
    T.heroes_say("I'll take a seat near the fire and listen.", "Ale. A big one.", "*eyes the coin purses*")
    T.use(kira, x=8, y=1)                                       # the brass candle
    T.use(bram, tok=T.tid("Orrin Vale"))                        # talk to Orrin
    T.use(wren, x=14, y=13)                                     # the traveller's table (coin + note)
    T.use(kira, tok=T.tid("Dwarf cartographer (Odo)"))          # the bet isn't on yet
    T.decide("Settle the dwarves' bet", go=False)
    T.use(wren, tok=T.tid("Pip"))
    dm.say("Orrin: 'Something's in my cellar. Free meals for a tenday and ten gold each.'")
    T.to("quillcellar", "(down to the cellar)")
    T.party_to(3, 4, "the cellar foot")
    T.use(bram, x=5, y=3)                                       # the lantern
    T.use(wren, x=10, y=3)                                      # leaning on the casks (ask)
    T.decide("Leaning on the casks", roller=wren, skill="Dex save", dc=10, expr="1d20+3")
    T.use(kira, x=3, y=8)                                       # search the shelves
    T.decide("Search the shelves", roller=kira, skill="Investigation", dc=12, expr="1d20+5")
    T.fight([T.tid("Giant rat 1"), T.tid("Giant rat 2"), T.tid("Giant rat 3")])
    T.use(wren, x=4, y=11)                                      # the nest
    T.has_item("A child's carved wooden soldier")
    T.use(bram, x=15, y=8)                                      # listen at the old wall
    T.decide("Listen at the old wall", roller=bram, skill="Perception", dc=10)
    T.use(kira, x=15, y=5)                                      # the old wall
    T.decide("The old wall", roller=kira, skill="Investigation", dc=13, expr="1d20+5")
    T.fight([T.tid("Giant rat 4"), T.tid("Giant rat 5")])
    T.use(wren, x=17, y=6)                                      # the dusty niche
    T.use(bram, x=15, y=9)                                      # seal the crack
    T.decide("Seal the crack", roller=bram, skill="Athletics", dc=10, expr="1d20+5")
    T.short_rest()
    T.to("lamplitquill", "(back up to the Quill)")
    T.use(kira, x=2, y=1)                                       # the stairs to the guest rooms
    T.decide("That night")
    wren.say("There's a little J cut under this soldier's foot.")

    # ======== Session 2: the well, making peace, the lost soldier, the evening ========
    T.to("candlekeep", "(out into the courtyard)")
    T.party_to(23, 21, "the courtyard")
    T.decide("Morning read-aloud")
    T.use(bram, tok=T.tid("Horse"), via=[(32, 16), (33, 16), (35, 15)])
    T.decide("The horses", roller=bram, skill="Animal Handling", dc=12, expr="1d20+1")
    T.use(wren, tok=T.tid("Tam"), via=[(34, 16)])
    T.use(kira, x=24, y=19)                                     # the old well
    T.skip_all("(it's morning: the evening read-aloud waits)")
    T.to("wellshaft", "(down the well)")
    T.party_to(4, 6, "the rope")
    T.decide("The rope frays", roller=bram, skill="Dex save", dc=12, expr="1d20+1")
    T.party_to(8, 7, "the side tunnel")
    T.fight([T.tid("Stirge 1"), T.tid("Stirge 2")])
    T.use(wren, tok=T.tid("Goat carcass"))
    T.has_item("Small brass goat bell")
    T.to("candlekeep", "(back up)")
    dm.say("Brenna pays up and hands you Biscuit. Merrow and Dunn are glaring at each other across the yard.")
    T.use(kira, tok=T.tid("Merrow"), via=[(16, 15), (15, 15), (14, 15)])
    T.decide("Merrow (Insight 12)", roller=kira, skill="Insight", dc=12, expr="1d20+1")
    T.heroes_say("He's not angry. He misses that goat.", "Dunn. Over here. Now.", "Her name was Parsnip, wasn't it?")
    T.use(wren, tok=T.tid("Sister Hesk (letters)"))
    T.use(wren, tok=T.tid("Jory Haddon"), via=[(16, 15), (15, 15), (13, 15)])
    T.decide("Give Jory back his soldier")
    T.party_to(24, 20, "the well at dusk")
    T.decide("Evening in the courtyard")
    dm.say("Level 2!")

    # ======== Session 3: the bet, the ask, the sea tower ========
    T.reveal(T.tid("Brother Callum"))
    T.use(bram, tok=T.tid("Brother Callum"))
    T.to("lamplitquill", "(Captain Marr is shouting in the Quill)")
    T.reveal(T.tid("Captain Ysolde Marr"))
    T.use(kira, tok=T.tid("Captain Ysolde Marr"))
    T.decide("Back at the Quill", go=False)                     # not yet: that's after the cove
    T.use(wren, tok=T.tid("Dwarf cartographer (Odo)"))
    T.decide("Settle the dwarves' bet", go=False)               # they take the bet; pay-off later
    T.to("candlekeep", "(back out)")
    T.to("seatower", "(up to the wall walkway)")
    T.party_to(26, 6, "the walkway")
    T.use(kira, tok=T.tid("Sister Oona"))
    T.party_to(11, 5, "the parapet by the tower")
    T.decide("Look down the coast", roller=wren, skill="Perception", dc=12, expr="1d20+3")
    T.to("towerbase", "(into the sea tower)")
    T.to("towerkeeper", "(up to the keeper's room)")
    T.to("towerlamp", "(up to the lamp room)")
    T.use(bram, tok=T.tid("Aldous"))
    T.use(kira, x=7, y=6)                                       # light the lamp
    T.decide("Light the lamp", roller=kira, skill="Intelligence", dc=10, expr="1d20+3")
    T.to("towerkeeper", "(back down to keep watch)")
    T.use(kira, x=11, y=9)                                      # the window over the cove
    T.decide("The window over the cove")

    # ======== Session 4: the cove, back at the Quill, Pell, setting out ========
    T.to("towerbase", "(down to the storeroom)")
    T.to("smugglerscove", "(down the cliff path)")
    T.party_to(5, 6, "the slick path")
    T.decide("Slick path (Acrobatics", roller=wren, skill="Acrobatics", dc=12, expr="1d20+5")
    T.party_to(8, 12, "the lower path")
    T.decide("Slick path, lower", roller=wren, skill="Acrobatics", dc=12, expr="1d20+5")
    T.party_to(19, 14, "the cave mouth")
    dm.say("Dessa Rook: 'Friend. You're a long way from the tavern.'")
    T.fight([T.tid("Smuggler 1"), T.tid("Smuggler 2")], rounds=4)
    T.use(bram, tok=T.tid("Dessa Rook"))
    T.decide("Dessa offers a deal")
    T.has_item("Dessa's slip (Thune's tally)")
    T.heroes_say("You're coming with us.", "Drop the blade.", "")
    T.use(bram, x=29, y=7)                                      # the crates
    T.short_rest()
    T.to("towerbase", "(back up into the tower)")
    T.to("seatower", "(out to the walkway)")
    T.to("candlekeep", "(back to Candlekeep)")
    T.reveal(T.tid("Brother Anselm"))
    T.use(kira, tok=T.tid("Brother Anselm"))
    T.to("lamplitquill", "(the Quill, the night after the cove)")
    T.use(wren, tok=T.tid("Captain Ysolde Marr"))
    T.decide("Back at the Quill")
    T.use(kira, tok=T.tid("Dwarf cartographer (Odo)"))
    T.decide("Settle the dwarves' bet")
    T.has_item("Brindle and Odo's road map")
    T.reveal(T.tid("Pell"))
    T.use(kira, tok=T.tid("Pell"))
    T.to("candlekeep", "(to the wall, to look at the camp)")
    T.reveal(T.tid("Garrick"), T.tid("Thune's tough 1"), T.tid("Thune's tough 2"))
    dm.say("Garrick: 'A hundred by the end of the tenday. Or his hands.'")
    T.reveal(T.tid("Sister Ilvra"))
    T.use(wren, tok=T.tid("Brother Edric (gatekeeper)"), via=[(24, 25), (24, 26), (24, 27)])
    T.to("coastroad", "(down the cliff road)")
    T.party_to(21, 4, "the road")
    T.party_to(14, 7, "the waystone")
    T.decide("Ride home: Thune's men", go=False)                # that's for the way back
    T.party_to(29, 8, "the Two Oxen")
    T.decide("Ride home: the Two Oxen", go=False)
    T.party_to(22, 11, "the bend")
    T.decide("broken cart", go=False)
    T.party_to(9, 18, "the roadside camp")
    T.decide("wolves")
    T.fight([T.tid("Wolf 1"), T.tid("Wolf 2")])

    # ======== Session 5: Beregost, Maud's favour, Thune, the ride home ========
    T.to("beregost", "(on to Beregost)")
    T.party_to(24, 5, "the square")
    T.party_to(16, 26, "Ilsa's door")
    T.use(kira, tok=T.tid("Harl Brask (smith)"), via=[(30, 19), (30, 20), (30, 21)])
    T.decide("The rush order")                                # (a failed roll still gets it, for 6 gp)
    T.has_item("Maud's father's anvil")
    T.reveal(T.tid("Guild clerk (Maud Ferrow)"))
    T.use(wren, tok=T.tid("Guild clerk (Maud Ferrow)"))
    T.decide("Maud's favour done")
    T.has_item("Guild loan record (copy)")
    T.has_item("Guild office key")
    T.to("guildoffice", "(a look at the originals)")
    T.party_to(4, 9, "the street door")
    T.skip_all("(they have a key)")
    T.to("beregost", "(back out)")
    T.to("countinghouse", "(Thune's counting house)")
    T.party_to(4, 6, "the front desk")
    dm.say("Varro Thune looks up from his ledgers and smiles.")
    T.heroes_say("We have the guild's loan book.", "And your tally from a smuggler's boat.", "Tear it up.")
    dm.say("Thune folds. He tears up Pell's debt, and he is not smiling now.")
    T.to("beregost", "(out)")
    T.to("coastroad", "(the ride home)")
    T.party_to(15, 8, "the waystone")
    T.decide("Ride home: Thune's men")
    T.fight([T.tid("Thune's tough 1"), T.tid("Thune's tough 2")])
    T.party_to(29, 8, "the Two Oxen")
    T.decide("Ride home: the Two Oxen")
    T.to("candlekeep", "(home, after dark)")
    T.reveal(T.tid("Old Fenn"))
    T.to("lamplitquill", "(the Quill)")
    T.reveal(T.tid("Pell (home again)"))
    T.use(bram, tok=T.tid("Pell (home again)"))
    dm.say("Level 3. End of Chapter 1. Thanks for playing!")


def main():
    global PACE
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:5050")
    ap.add_argument("--file", required=True)
    ap.add_argument("--pace", type=float, default=1.5)
    ap.add_argument("--fresh", action="store_true", help="delete the playtest campaign first and start over")
    ap.add_argument("--setup-only", action="store_true")
    a = ap.parse_args()
    PACE = a.pace
    random.seed(8)
    dm, heroes = setup(a.url, a.file, a.fresh)
    table = Table(dm, heroes)
    make_characters(table)
    note(f"DM code (to watch as the DM): {camp(dm).get('dmcode')}")
    note("watch at https://games.aceclan.lol/together/dnd/?c=chapter-1-playtest")
    if not a.setup_only:
        try:
            play(table)
        except Exception as e:
            problem(f"script stopped: {e!r}")
            raise
        finally:
            with open(os.path.join(HERE, "playtest-report.txt"), "w", encoding="utf-8") as f:
                f.write("\n".join(report) or "No problems.")
            note(f"done: {len(report)} problem(s), see playtest-report.txt")
    for b in [dm] + heroes:
        b.bye()


if __name__ == "__main__":
    main()
