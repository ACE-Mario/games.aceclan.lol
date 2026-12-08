"""Chapter 2 playtest: a scripted DM and three (or four) level 3 bot players run Forgotten Realms Chapter 2 in ACE Tabletop.

    python chapter2_bots.py --file "Forgotten Realms - Chapter 2.json"             # against http://localhost:5050
    python chapter2_bots.py --file ... --pace 2 --fresh --party 4

It makes (or with --fresh, remakes) a separate campaign "Chapter 2 playtest" so the real campaigns are untouched, imports
the file, makes level 3 characters, then plays the whole chapter: the summons, the gatehouse and its ledgers, the empty
cells and the other gatekeepers, asking around, the night watch, the coast road, Beregost, the chapel and its crypt,
Thune's men, the chase and the return. Everything goes through the same socket actions the page sends, so anyone with
the page open sees it happen live.

Unlike the Chapter 1 script, it finds people, props and triggers by name (so the file can change without breaking it),
and the monsters fight with their real attacks from their stat blocks (ghoul claws paralyse, wolves and thugs use pack
tactics), so the fights double as a balance check. Anything the server refuses, anything the script can't find, and a
short balance summary are written to playtest-report-ch2.txt next to this script.

Needs: pip install "python-socketio[client]" websocket-client
"""
import argparse
import os
import random
import re
import time

import chapter1_bots as c1
from chapter1_bots import Bot, Table, note, problem, pause, scene, scenes, camp, chars, tok_of, free_near, dist, last_roll

HERE = os.path.dirname(os.path.abspath(__file__))
c1.CAMPAIGN = CAMPAIGN = "Chapter 2 playtest"
c1.SLUG = SLUG = "c:chapter-2-playtest"
DM_ID = "playtestDM0002"
c1.DM_ID = DM_ID

LEVEL3 = [
    {"id": "playtestP10002", "name": "Kira (bot)", "char": {
        "name": "Kira Ashdown", "race": "Half-elf", "bg": "Sage", "kind": "Half-elf wizard",
        "cls": [{"n": "Wizard", "sub": "Evocation", "lv": 3}], "abil": {"str": 8, "dex": 14, "con": 13, "int": 16, "wis": 12, "cha": 10},
        "hp": 17, "mhp": 17, "ac": 12, "speed": 30, "initb": 0, "saves": ["int", "wis"],
        "skills": ["arcana", "investigation", "history", "perception"],
        "attacks": [{"n": "Fire Bolt", "hit": "+5", "dmg": "1d10 fire"}, {"n": "Magic Missile", "hit": "auto", "dmg": "3d4+3 force"}],
        "slots": [[4, 0], [2, 0]] + [[0, 0]] * 7, "c": "#8e4ec6"}},
    {"id": "playtestP20002", "name": "Bram (bot)", "char": {
        "name": "Bram Stonefist", "race": "Hill dwarf", "bg": "Soldier", "kind": "Dwarf fighter",
        "cls": [{"n": "Fighter", "sub": "Champion", "lv": 3}], "abil": {"str": 16, "dex": 12, "con": 15, "int": 10, "wis": 13, "cha": 8},
        "hp": 31, "mhp": 31, "ac": 18, "speed": 25, "initb": 0, "saves": ["str", "con"],
        "skills": ["athletics", "intimidation", "perception"],
        "attacks": [{"n": "Warhammer", "hit": "+5", "dmg": "1d8+3 bludgeoning"}],
        "c": "#e5484d"}},
    {"id": "playtestP30002", "name": "Wren (bot)", "char": {
        "name": "Wren Tallow", "race": "Lightfoot halfling", "bg": "Urchin", "kind": "Halfling rogue",
        "cls": [{"n": "Rogue", "sub": "Thief", "lv": 3}], "abil": {"str": 8, "dex": 16, "con": 12, "int": 13, "wis": 12, "cha": 14},
        "hp": 21, "mhp": 21, "ac": 14, "speed": 25, "initb": 0, "saves": ["dex", "int"],
        "skills": ["acrobatics", "sleight of hand", "stealth", "investigation", "perception", "insight"], "expert": ["stealth", "sleight of hand"],
        "attacks": [{"n": "Shortsword", "hit": "+5", "dmg": "1d6+3 piercing + 2d6 sneak"}],
        "c": "#30a46c"}},
    {"id": "playtestP40002", "name": "Tobin (bot)", "char": {
        "name": "Tobin Reed", "race": "Human", "bg": "Acolyte", "kind": "Human cleric",
        "cls": [{"n": "Cleric", "sub": "Life", "lv": 3}], "abil": {"str": 14, "dex": 10, "con": 14, "int": 10, "wis": 16, "cha": 12},
        "hp": 24, "mhp": 24, "ac": 18, "speed": 30, "initb": 0, "saves": ["wis", "cha"],
        "skills": ["medicine", "religion", "insight", "persuasion"],
        "attacks": [{"n": "Mace", "hit": "+4", "dmg": "1d6+2 bludgeoning"}],
        "slots": [[4, 0], [2, 0]] + [[0, 0]] * 7, "c": "#f5d90a"}},
]
# hit, damage, con save, and (for the wizard and cleric) what they do with slots
HERO_FIGHT = {
    "playtestP10002": dict(hit="1d20+5", dmg="1d10", con=1, missiles=3),
    "playtestP20002": dict(hit="1d20+5", dmg="1d8+3", con=4, crit19=True),
    "playtestP30002": dict(hit="1d20+5", dmg="1d6+3", sneak="2d6", con=1),
    "playtestP40002": dict(hit="1d20+4", dmg="1d6+2", con=2, heals=4),
}
SKILL = {  # rough level 3 bonuses for checks
    "Insight": "1d20+3", "Investigation": "1d20+5", "Religion": "1d20+5", "Athletics": "1d20+5", "Acrobatics": "1d20+5",
    "Sleight of Hand": "1d20+7", "Persuasion": "1d20+3", "Intimidation": "1d20+1", "Animal Handling": "1d20+1",
    "Dex save": "1d20+3", "Medicine": "1d20+5",
}
balance = []


# ---- finding things by name --------------------------------------------------------------------
def tok_named(dm, sid, name, quiet=False):
    for k, t in (scene(dm, sid).get("tokens") or {}).items():
        if t.get("name") == name:
            return k
    if not quiet:
        problem(f"can't find a token called '{name}' on {sid}")
    return None


def toks_starting(dm, sid, prefix):
    return [k for k, t in (scene(dm, sid).get("tokens") or {}).items() if (t.get("name") or "").startswith(prefix)]


def prop_to(dm, sid, target):
    for k, p in (scene(dm, sid).get("props") or {}).items():
        if p.get("to") == target:
            return k
    problem(f"no stairs or doorway from {sid} to {target}")
    return None


def trig_named(dm, sid, name):
    for k, t in (scene(dm, sid).get("trig") or {}).items():
        if t.get("name") == name:
            return k, t
    problem(f"can't find a trigger called '{name}' on {sid}")
    return None, None


def door_at(dm, sid, x, y):
    for w in (scenes(dm).get(sid) or {}).get("walls") or []:
        if w.get("tile") == f"{x},{y}":
            return w
    return None


def item_given(dm, key):
    it = (camp(dm).get("items") or {})
    it = {i["id"]: i for i in it} if isinstance(it, list) else it
    return bool((it.get(key) or {}).get("given"))


def hero_hp(table, h):
    ch = chars(table.dm).get(table.cids.get(h.pid)) or {}
    return ch.get("hp"), ch.get("mhp")


def roll(bot, expr, label, dm):
    bot.roll(expr, label)
    return last_roll(dm, bot) or 0


# ---- the table, Chapter 2 style -----------------------------------------------------------------
class Table2(Table):
    def walk(self, h, x, y, label=None, need=2):
        """Walk to a square within `need` of (x, y), opening shut doors on the way like a player would.
        Reports a problem if they can't get that close."""
        sid = self.at
        for attempt in range(3):
            t = tok_of(self.dm, sid, h)
            if not t:
                problem(f"{h.name} has no token on {sid}")
                return False
            if max(abs(t["x"] - x), abs(t["y"] - y)) <= need:
                return True
            spots = [p for p in c1.near_squares(self.dm, sid, x, y, skip=t["id"], reach=need) if max(abs(p[0] - x), abs(p[1] - y)) <= need]
            for fx, fy in spots[:30]:
                r = h.act("tok_move", sc=sid, id=t["id"], x=fx, y=fy, quiet=True)
                if not r.get("error"):
                    pause(0.4)
                    t = tok_of(self.dm, sid, h)
                    if t and max(abs(t["x"] - x), abs(t["y"] - y)) <= need:
                        return True
                    break                                  # stopped on the way (a trigger): try again from here
            if not self.open_doors(h, t, x, y) and attempt:
                break
        t = tok_of(self.dm, sid, h) or {}
        problem(f"{h.name} couldn't get within {need} of {label or (x, y)} on {sid} (stuck at {t.get('x')},{t.get('y')})")
        return False

    def party_to(self, x, y, label=None):
        for h in self.heroes:
            self.walk(h, x, y, label, need=3)

    def use(self, h, x=None, y=None, tok=None):
        sid = self.at
        if tok:
            t = scene(self.dm, sid)["tokens"].get(tok)
            if t:
                self.walk(h, int(t["x"]), int(t["y"]), t.get("name"), need=1)
            h.act("interact", sc=sid, tok=tok)
        else:
            self.walk(h, x, y, need=1)
            h.act("interact", sc=sid, x=x, y=y)
        pause()

    def long_rest(self):
        for h in self.heroes:
            cid = self.cids.get(h.pid)
            if cid:
                h.act("char_rest", id=cid, long=True, quiet=True)
        note("long rest")
        pause()

    def use_named(self, h, name):
        tid = tok_named(self.dm, self.at, name)
        if tid:
            self.use(h, tok=tid)
        return tid

    def check(self, h, skill, dc, name=None):
        """The DM answers waiting ask-first triggers: the player rolls the skill, the DM sets it off or skips it."""
        if not self.pending():
            problem(f"expected a 'your call' for {name or skill} on {self.at}, but nothing is waiting")
            return False
        expr = SKILL.get(skill, "1d20+3")
        ok = True
        for tid, tr in self.pending():
            if dc:
                total = roll(h, expr, f"{skill} ({tr['name']})", self.dm)
                ok = total >= dc
                self.dm.say(f"{tr['name']}: {total}, {'that works' if ok else 'not this time'}.")
                if not ok and h is not self.heroes[-1]:              # a friend helps, like at a real table
                    helper = self.heroes[-1]
                    total = roll(helper, expr, f"{skill}, helping", self.dm)
                    ok = total >= dc
            self.dm.act("trig_go", sc=self.at, id=tid, **({} if ok else {"skip": True}))
            note(f"DM {'set off' if ok else 'skipped'} '{tr['name']}'")
            pause()
        return ok

    def skip_all(self, why=""):
        for tid, tr in self.pending():
            self.dm.act("trig_go", sc=self.at, id=tid, skip=True)
            note(f"DM skipped '{tr['name']}' {why}")

    def go_to(self, target, why=""):
        pid = prop_to(self.dm, self.at, target)
        if pid:
            self.go(pid, why)
            if self.at != target:
                problem(f"party didn't arrive on {target} (still on {self.at})")

    def ensure_tokens(self):
        """After the DM switches scenes by hand, players put their tokens back down (like at a real table)."""
        sid = self.at
        sp = scene(self.dm, sid).get("spawn") or {"x": 2, "y": 2}
        for i, h in enumerate(self.heroes):
            if tok_of(self.dm, sid, h):
                continue
            ch = chars(self.dm).get(self.cids[h.pid])
            x, y = free_near(self.dm, sid, sp["x"] + i, sp["y"])
            h.act("tok_add", sc=sid, tok={"name": ch["name"], "char": ch["id"], "c": ch.get("c"), "x": x, "y": y})
            pause(0.4)

    def show_named(self, *names):
        for n in names:
            tid = tok_named(self.dm, self.at, n)
            if tid:
                self.dm.act("tok_edit", sc=self.at, id=tid, set={"hidden": False})
        pause(0.6)

    def hide_named(self, *names):
        for n in names:
            tid = tok_named(self.dm, self.at, n, quiet=True)
            if tid:
                self.dm.act("tok_edit", sc=self.at, id=tid, set={"hidden": True})

    def popped(self, title, since=0):
        """Did the players get a pop-up with this title (after log length `since`)?"""
        for h in self.heroes[:1]:
            for p in (h.state or {}).get("pops") or []:
                if p.get("title") == title:
                    return True
        return False

    # -- a fight with real monster attacks ------------------------------------------------------
    def fight2(self, names, label, flee_at=None, rounds=8):
        sid = self.at
        sc = scene(self.dm, sid)
        mons = [k for k, t in sc["tokens"].items() if t.get("name") in names]
        if len(mons) != len(names):
            problem(f"{label}: wanted {names}, found {[sc['tokens'][m]['name'] for m in mons]}")
        self.reveal(*[m for m in mons if sc["tokens"][m].get("hidden")])
        start = {h.pid: hero_hp(self, h)[0] for h in self.heroes}
        self.dm.say(f"{label}! Roll initiative!")
        self.dm.act("init_add", sc=sid, ids=mons, roll=True)
        for h in self.heroes:
            t = tok_of(self.dm, sid, h)
            if t:
                h.act("init_add", sc=sid, ids=[t["id"]], roll=True)
                pause(0.3)
        self.dm.act("init_next")
        pause()
        para, downs, lowest, turns, fled = set(), set(), {}, 0, False
        heals = {h.pid: HERO_FIGHT[h.pid].get("heals", 0) for h in self.heroes}
        missiles = {h.pid: HERO_FIGHT[h.pid].get("missiles", 0) for h in self.heroes}

        def alive():
            cur = scene(self.dm, sid).get("tokens", {})
            return [m for m in mons if m in cur and not c1.dead(cur[m]) and not cur[m].get("hidden")]

        while alive() and turns < rounds * (len(mons) + len(self.heroes)):
            turns += 1
            if flee_at and len(alive()) <= flee_at:
                fled = True
                break
            init = camp(self.dm).get("init") or {}
            cur = next((e for e in init.get("list", []) if e["id"] == init.get("cur")), None)
            if not cur:
                problem(f"{label}: the turn order lost track of whose turn it is")
                break
            hero = next((h for h in self.heroes if (tok_of(self.dm, sid, h) or {}).get("id") == cur.get("tok")), None)
            if hero:
                hp, mhp = hero_hp(self, hero)
                if hero.pid in downs or (hp is not None and hp <= 0):
                    downs.add(hero.pid)
                    self.dm.say(f"{hero.name} is down. Death save.")
                    self.dm.act("init_next")
                    pause(0.5)
                    continue
                if hero.pid in para:
                    s = roll(hero, f"1d20+{HERO_FIGHT[hero.pid]['con']}", "Con save vs paralysis (DC 10)", self.dm)
                    if s >= 10:
                        para.discard(hero.pid)
                        self.dm.say(f"{hero.name} can move again.")
                    self.dm.act("init_next")
                    pause(0.5)
                    continue
                spec = HERO_FIGHT[hero.pid]
                hurt = [h for h in self.heroes if h.pid in downs or ((hero_hp(self, h)[0] or 99) < (hero_hp(self, h)[1] or 1) * 0.35)]
                if heals[hero.pid] and hurt:
                    who = hurt[0]
                    heals[hero.pid] -= 1
                    amt = roll(hero, "1d8+3+3", f"Cure Wounds on {who.name}", self.dm)
                    wt = tok_of(self.dm, sid, who)
                    hp_now = hero_hp(self, who)[0] or 0
                    if hp_now < 0:
                        amt += -hp_now
                    self.dm.act("tok_edit", sc=sid, id=wt["id"], set={"hpd": amt})
                    downs.discard(who.pid)
                    if hero.act("init_next", quiet=True).get("error"):
                        self.dm.act("init_next")
                    pause()
                    continue
                target = min(alive(), key=lambda m: dist(scene(self.dm, sid)["tokens"][m], tok_of(self.dm, sid, hero)))
                mt = scene(self.dm, sid)["tokens"][target]
                if missiles[hero.pid] and (mt.get("hp") or mt.get("mhp") or 0) > 8:
                    missiles[hero.pid] -= 1
                    d = roll(hero, "3d4+3", f"Magic Missile at {mt['name']}", self.dm)
                    self.dm.act("tok_edit", sc=sid, id=target, set={"hpd": -d})
                else:
                    if hero.pid != "playtestP10002":
                        self.walk(hero, int(mt["x"]), int(mt["y"]), mt["name"])
                    total = roll(hero, spec["hit"], f"Attack {mt['name']}", self.dm)
                    if total >= (mt.get("ac") or 10):
                        d = roll(hero, spec["dmg"] + ("+" + spec["sneak"] if spec.get("sneak") else ""), "Damage", self.dm)
                        self.dm.act("tok_edit", sc=sid, id=target, set={"hpd": -d})
                    else:
                        self.dm.say("Miss.")
                left = scene(self.dm, sid)["tokens"].get(target, {})
                if c1.dead(left):
                    self.dm.say(f"{mt['name']} goes down.")
                    self.dm.act("tok_edit", sc=sid, id=target, set={"conds": ["unconscious"]}, quiet=True)
                if hero.act("init_next", quiet=True).get("error"):
                    self.dm.act("init_next")
            else:
                mt = scene(self.dm, sid)["tokens"].get(cur.get("tok") or "")
                if mt and not c1.dead(mt) and not mt.get("hidden"):
                    up = [h for h in self.heroes if h.pid not in downs and tok_of(self.dm, sid, h)]
                    if not up:
                        problem(f"BALANCE: {label}: the whole party went down")
                        break
                    victim = random.choice(up)
                    vt = tok_of(self.dm, sid, victim)
                    x, y = free_near(self.dm, sid, int(vt["x"]), int(vt["y"]), skip=mt["id"])
                    self.dm.act("tok_move", sc=sid, id=mt["id"], x=x, y=y)
                    pause(0.3)
                    att = best_attack(mt)
                    n = att["n"]
                    for _ in range(n):
                        adv = victim.pid in para or (att["pack"] and len(alive()) > 1)
                        expr = f"2d20kh1+{att['hit']}" if adv else f"1d20+{att['hit']}"
                        self.dm.act("roll", expr=expr, label=f"{mt['name']}: {att['name']} at {vt['name']}")
                        total = last_roll(self.dm, self.dm) or 0
                        if total >= (vt.get("ac") or chars(self.dm).get(self.cids[victim.pid], {}).get("ac") or 12):
                            dmg = att["dmg"]
                            if victim.pid in para:                     # hits on a paralysed hero are crits
                                dmg = re.sub(r"^(\d+)d", lambda m_: f"{int(m_.group(1)) * 2}d", dmg)
                            self.dm.act("roll", expr=dmg, label=f"{att['name']} damage")
                            d = last_roll(self.dm, self.dm) or 3
                            self.dm.act("tok_edit", sc=sid, id=vt["id"], set={"hpd": -d})
                            if att["para"] and victim.pid not in para and "elf" not in (chars(self.dm).get(self.cids[victim.pid], {}).get("race") or "").lower().replace("half-elf", "x"):
                                s = roll(victim, f"1d20+{HERO_FIGHT[victim.pid]['con']}", "Con save vs paralysis (DC 10)", self.dm)
                                if s < 10:
                                    para.add(victim.pid)
                                    self.dm.say(f"{victim.name} is paralysed!")
                            hp_now = hero_hp(self, victim)[0]
                            if hp_now is not None and hp_now <= 0:
                                downs.add(victim.pid)
                                self.dm.say(f"{victim.name} drops!")
                                break
                self.dm.act("init_next")
            pause(0.6)
            for h in self.heroes:
                hp = hero_hp(self, h)[0]
                if hp is not None:
                    lowest[h.name] = min(lowest.get(h.name, 999), hp)
        for m in mons:
            t = scene(self.dm, sid).get("tokens", {}).get(m)
            if t and not c1.dead(t):
                self.dm.say(f"{t['name']} runs for it.")
                self.dm.act("tok_edit", sc=sid, id=m, set={"hidden": True})
        self.dm.act("init_clear")
        rounds_ = round(turns / max(1, len(mons) + len(self.heroes)), 1)
        worst = min(lowest, key=lowest.get) if lowest else "-"
        line = (f"{label}: {len(mons)} monsters vs {len(self.heroes)} level 3 heroes, about {rounds_} rounds"
                f"{', the rest fled' if fled else ''}. Heroes who dropped: {len(downs)}. Lowest HP: "
                + ", ".join(f"{n} {v}" for n, v in lowest.items())
                + f". Party HP before: {sum(v or 0 for v in start.values())}, after: {sum((hero_hp(self, h)[0] or 0) for h in self.heroes)}.")
        balance.append(line)
        note("BALANCE " + line)
        for h in self.heroes:                    # anyone down gets stabilised at 1 HP after the fight
            hp = hero_hp(self, h)[0]
            t = tok_of(self.dm, sid, h)
            if hp is not None and hp <= 0 and t:
                self.dm.act("tok_edit", sc=sid, id=t["id"], set={"hpd": 1 - hp})
        pause()
        return len(downs)


def best_attack(t):
    """The monster's best attack from its stat block: 'Claws +4 2d4+2 slashing (...)'. Multiattack 'two' counts."""
    st = t.get("stats") or {}
    acts = st.get("actions") or ""
    best = None
    for ln in acts.split("\n"):
        m = re.search(r"^(.*?)\s*\+(\d+)\s+(\d+d\d+(?:\s*[+-]\s*\d+)?)", ln)
        if m:
            a = {"name": m.group(1).strip() or "Attack", "hit": int(m.group(2)), "dmg": m.group(3).replace(" ", ""),
                 "para": "paraly" in ln.lower(), "n": 1}
            if not best or a["hit"] > best["hit"]:
                best = a
    if not best:
        best = {"name": "Attack", "hit": 3, "dmg": "1d6+1", "para": False, "n": 1}
    if re.search(r"multiattack[^\n]*two", acts, re.I):
        best["n"] = 2
    best["pack"] = "pack tactics" in (st.get("traits") or "").lower()
    return best


# ---- the session ------------------------------------------------------------------------------
def play(T, n):
    dm = T.dm
    kira, bram, wren = T.heroes[:3]
    face = T.heroes[-1]
    size = len(T.heroes)
    extra = max(0, size - 3)

    # Part 1: the summons -------------------------------------------------------------------------
    if T.at != "lamplitquill":
        T.show("lamplitquill")
    dm.say("Chapter 2. You're level 3 now. A grey morning at the Lamplit Quill...")
    T.party_to(7, 5, "the hearth")
    if not T.popped("Read aloud: a grey morning"):
        problem("the grey-morning read-aloud didn't pop up at the hearth")
    T.use_named(kira, "Novice with a message")
    T.use_named(wren, "Pip")
    T.use_named(bram, "Orrin Vale")
    T.heroes_say("The gate. That'll be about the monks?", "Let's go see this Anselm.", "Pip, you're a gem.")
    T.go_to("candlekeep", "(out into the courtyard)")
    gate = door_at(dm, "candlekeep", 24, 10)
    if gate:
        r = kira.act("door", sc="candlekeep", id=gate["id"], quiet=True)
        if not r.get("error"):
            problem("the inner gate opened before the party had the brass token")
        dm.act("door", sc="candlekeep", id=gate["id"])               # the DM opens it the first time
        pause()
    else:
        problem("no inner gate door at 24,10 on Candlekeep")
    T.party_to(24, 9, "the inner gate")
    T.go_to("innerward", "(through the second gate)")
    for h in T.heroes:
        T.walk(h, 20, 18, "the lawns", need=1)
    if not T.popped("Read aloud: the inner ward"):
        problem("the inner-ward read-aloud didn't pop up")
    T.party_to(14, 16, "Anselm's door")
    T.use_named(face, "Brother Anselm")
    if not item_given(dm, "keybrass"):
        problem("Anselm didn't hand over the brass token")
    T.go_to("candlekeep", "(back to the courtyard)")
    if gate:
        dm.act("door", sc="candlekeep", id=gate["id"], quiet=True)    # shut it again behind them
        r = bram.act("door", sc="candlekeep", id=gate["id"], quiet=True)
        if r.get("error"):
            problem(f"the brass token didn't open the inner gate: {r['error']}")

    # Part 2: the gatehouse -----------------------------------------------------------------------
    T.party_to(21, 28, "the lectern room")
    T.use_named(wren, "Sister Ilvra")
    T.check(wren, "Insight", 12, "Ilvra")
    T.use(kira, x=20, y=29)                                    # the duty board
    T.use(bram, x=28, y=29)                                    # the box of sealed pages
    T.use(kira, x=27, y=27)                                    # the ledgers
    T.check(kira, "Investigation", 12, "the gate ledgers")
    if not item_given(dm, "itmledger"):
        note("(the ledger check failed: Ilvra helps)")
        T.use(kira, x=27, y=27)
        if T.pending():
            T.check(kira, "Investigation", 0)

    # Part 3: the empty rooms ---------------------------------------------------------------------
    T.go_to("dormitory", "(into the gatekeepers' dormitory)")
    T.party_to(6, 6, "the corridor")
    T.walk(kira, 9, 2, "Edric's cell")
    T.use(kira, x=10, y=1)                                     # the letters
    T.walk(wren, 21, 2, "Oona's cell")
    T.use(wren, x=22, y=3)                                     # the poem
    T.walk(bram, 17, 10, "Tavish's cell")
    T.use(bram, x=18, y=11)                                    # the birds
    T.use(wren, x=9, y=4)                                      # the latch on Edric's door
    if not T.pending():
        T.use(bram, x=9, y=4)
    T.check(wren, "Investigation", 10, "the latches")
    for who, name in ((kira, "Sister Maelis"), (bram, "Brother Aldwin"), (face, "Brother Wystan"), (wren, "Sister Perrin")):
        T.use_named(who, name)
    for k in ("hndletters", "hndpoem", "itmwren"):
        if not item_given(dm, k):
            problem(f"item {k} wasn't handed out in the dormitory")
    T.heroes_say("Third bell. That's when to watch.", "And south, if Perrin's right.", "Somebody's walking them out.")
    T.go_to("candlekeep", "(back out)")

    # Part 4: asking around -----------------------------------------------------------------------
    T.party_to(12, 16, "the pilgrims' hostel")
    T.use_named(bram, "Master Quellan Dask")
    T.use_named(kira, "Merrow")
    T.party_to(24, 32, "the gate")
    T.skip_all("(it's daytime: no night watch yet)")
    T.use_named(face, "Old Fenn")
    T.check(face, "Insight", 12, "Fenn's secret")
    dm.say("Fenn's tea. You decide to sort it out quietly: a chair by the stove, and Pip for company. (Mercy tally +1.)")

    # Part 5: the night watch ---------------------------------------------------------------------
    dm.say("That night...")
    for h in T.heroes:                                          # step off and back on so the watch asks again
        T.walk(h, 24, 35, need=0)
    for h in T.heroes:
        T.walk(h, 24, 32, need=1)
    if not T.check(face, "", 0, "the night watch"):
        pass
    T.show_named("Pip (sneaking out)")
    if not T.popped("First bell: a shape by the wall"):
        problem("showing Pip by the wall didn't pop up the first-bell read-aloud for the players")
    T.heroes_say("Pip! You scared the life out of me.", "", "We won't tell Marta.")
    T.hide_named("Pip (sneaking out)")
    dm.say("Second bell: Old Fenn, wide awake, passing round a flask of tea that's only tea. Third bell: nothing. Ilvra breathes out.")
    T.show_named("Hooded traveller")
    if not T.popped("Near dawn: the figure below"):
        problem("showing the traveller on the cliff road didn't pop up the dawn read-aloud")
    T.heroes_say("There! On the road!", "After him!", "")
    T.hide_named("Hooded traveller")
    T.party_to(16, 35, "where he stood")
    T.check(wren, "", 0, "where he stood")

    # Part 6: the coast road ----------------------------------------------------------------------
    T.go_to("coastroad", "(south, on Anselm's horses)")
    T.party_to(20, 4, "the busy road")
    T.use_named(kira, "Hobb the carter")
    T.party_to(14, 11, "the pilgrims")
    T.skip_all("(pilgrims: not this time)")
    T.party_to(22, 17, "the bend")
    T.check(face, "Intimidation", 10, "the toll")
    dm.say("Corlin takes one look at Bram's hammer and sits down in the road. You give him some bread. (Mercy tally +1.)")
    T.hide_named("Lone bandit")
    T.party_to(19, 22, "the woods at dusk")
    if T.pending():
        T.check(face, "", 0, "wolves")
    else:
        problem("no 'your call' for the wolves at dusk")
    T.fight2([f"Wolf {i}" for i in range(1, size + 1)], "Wolves at dusk")
    T.short_rest()
    T.party_to(30, 9, "the Two Oxen")
    T.use_named(face, "Farmer's wife (Tilda)")
    T.long_rest()                                              # a night at the Two Oxen

    # Part 7: Beregost again ----------------------------------------------------------------------
    T.go_to("beregost", "(on to Beregost)")
    T.party_to(10, 12, "the Burnt Anvil door")
    T.party_to(10, 9, "the common room")
    T.use_named(bram, "Burnt Anvil innkeeper")
    T.check(bram, "", 0, "the rumours")
    T.use_named(kira, "Old Wil the baker")
    T.party_to(39, 26, "the weaver's door")
    T.check(face, "", 0, "Hanna")
    T.use_named(kira, "Hanna")
    T.heroes_say("We'll find him.", "", "Bram's kite. We'll remember.")
    dm.say("That night, crossing the yard behind the inn...")
    T.party_to(11, 1, "the inn yard")                   # the first one in stops at the yard's edge (14,2): the DM's call
    if T.pending():
        T.check(face, "", 0, "Thune's men")
    else:
        problem("no 'your call' for Thune's men in the inn yard")
    T.fight2([f"Thune's man {i}" for i in range(1, size)], "Thune's men", flee_at=max(1, (size - 1) // 2))
    T.long_rest()                                              # a night at the Burnt Anvil before the chapel

    # Part 8: the ruined chapel -------------------------------------------------------------------
    T.go_to("chapelruin", "(east, to the old chapel)")
    T.party_to(6, 21, "the track")
    T.party_to(15, 16, "the doorway")
    T.walk(wren, 23, 7, "the east window")
    T.use(wren, x=25, y=4)                                     # the cold campfire
    T.use(face, x=16, y=4)                                     # the cracked sunrise
    T.check(face, "Religion", 12, "the sunrise")
    T.use(kira, x=14, y=6)                                     # the pile of leaves
    T.use_named(bram, "Brother Edric")
    T.go_to("chapelcrypt", "(down into the crypt)")
    T.party_to(4, 6, "the foot of the steps")
    ghouls = [f"Ghoul {i}" for i in range(1, 3 + extra)]
    if extra:
        T.show_named(*[f"Ghoul {i}" for i in range(3, 3 + extra)])
    T.fight2(ghouls, "Ghouls in the crypt")
    T.use(wren, x=19, y=3)                                     # the coffin left whole
    T.use(face, x=11, y=2)                                     # lay the dead to rest
    T.check(face, "", 0, "lay them to rest")
    T.short_rest()
    T.go_to("chapelruin", "(up into the daylight)")
    T.go_to("beregost", "(back to town with Edric)")

    # Part 9: Edric, Thune's men, the doorway -----------------------------------------------------
    dm.say("Edric: 'Please. Please don't tell the abbot.' You agree to keep it quiet. (Mercy tally +1.)")
    T.party_to(10, 13, "outside the Burnt Anvil")
    T.show_named("Hooded traveller")
    if T.pending():
        T.check(wren, "", 0, "the chase")
    else:
        problem("showing the traveller in the doorway didn't ask about the chase")
    dm.wait_state(lambda st: camp(dm).get("active") == "rooftops" or any(
        tok_of(dm, "rooftops", h) for h in T.heroes), 6)
    if not any(tok_of(dm, "rooftops", h) for h in T.heroes):
        problem(f"the chase didn't move the party (still on {T.at})")
        T.show("rooftops")
        T.ensure_tokens()

    # Part 10: the chase --------------------------------------------------------------------------
    T.party_to(6, 12, "the roof")
    for (x, y, skill, dc) in ((9, 8, "Athletics", 12), (15, 6, "Acrobatics", 12), (23, 10, "Dex save", 11)):
        T.walk(bram, x, y)
        if T.pending():
            T.check(bram, skill, dc)
        T.skip_all("(the other spots on the way)")
    T.walk(bram, 41, 2, "the dead end", need=1)
    if not item_given(dm, "itmcoin2"):
        problem("the dead end didn't give the second coin")

    # Part 11: the return -------------------------------------------------------------------------
    T.show("innerward")
    T.ensure_tokens()
    T.party_to(14, 18, "Anselm's office")
    T.show_named("Brother Edric (home again)")
    dm.say("Anselm writes 'found on the road, unwell' on his tablet and doesn't ask again. 50 gp each. You're level 4.")
    T.show("lamplitquill")
    T.ensure_tokens()
    T.use_named(bram, "Orrin Vale")
    dm.say("End of Chapter 2. Thanks for playing!")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:5050")
    ap.add_argument("--file", required=True)
    ap.add_argument("--pace", type=float, default=1.0)
    ap.add_argument("--party", type=int, default=3, choices=(3, 4))
    ap.add_argument("--fresh", action="store_true", help="delete the playtest campaign first and start over")
    ap.add_argument("--seed", type=int, default=8)
    a = ap.parse_args()
    c1.PACE = a.pace
    c1.HEROES = LEVEL3[:a.party]
    random.seed(a.seed)
    dm, heroes = c1.setup(a.url, a.file, a.fresh)
    T = Table2(dm, heroes)
    c1.make_characters(T)
    note(f"DM code (to watch as the DM): {camp(dm).get('dmcode')}")
    note("watch at https://games.aceclan.lol/together/dnd/?c=chapter-2-playtest")
    try:
        play(T, a.party)
    except Exception as e:
        problem(f"script stopped: {e!r}")
        raise
    finally:
        out = os.path.join(HERE, "playtest-report-ch2.txt")
        with open(out, "w", encoding="utf-8") as f:
            f.write("Problems:\n" + ("\n".join(c1.report) or "None.") + "\n\nFights:\n" + "\n".join(balance) + "\n")
        note(f"done: {len(c1.report)} problem(s), see {out}")
        for b in [dm] + heroes:
            b.bye()


if __name__ == "__main__":
    main()
