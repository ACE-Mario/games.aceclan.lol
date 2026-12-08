"""Chapter 3 playtest: a scripted DM and three level 4 bot players run the Forgotten Realms Chapter 3 file in ACE Tabletop.

    python chapter3_bots.py --file "Forgotten Realms - Chapter 3.json"            # against http://localhost:5050
    python chapter3_bots.py --file ... --url http://localhost:5050 --pace 2 --fresh

Same table as chapter1_bots.py (it borrows its Bot and Table), in its own campaign "Chapter 3 playtest" so the real
campaigns are untouched. Plays the whole chapter: the Quill, the infirmary and Anselm, Ilvra at the gate, the coast road,
Beregost (Hanna, Merek, Wren), both Cloakwood maps (trapline, spider nest, ravine, camp, wolves, the stones, Corin, the
silence, the prints), the temple (bowls, murals, the rotten floor and its cellar, the dart plates, the sealed door, the
sanctum fight with Tavish), the traveller, the road home, and the silent Candlekeep. Anything the server refuses, and
anything the file doesn't do that the chapter says it should, goes in playtest-report-ch3.txt next to this script.

Needs: pip install "python-socketio[client]" websocket-client
"""
import argparse
import os
import random
import time

import chapter1_bots as base
from chapter1_bots import note, problem, pause, camp, scene, scenes, chars, tok_of

HERE = os.path.dirname(os.path.abspath(__file__))
base.CAMPAIGN = "Chapter 3 playtest"
base.SLUG = "c:chapter-3-playtest"
base.DM_ID = "playtestDM0003"
base.HEROES = [
    {"id": "playtestP10003", "name": "Kira (bot)", "char": {
        "name": "Kira Ashdown", "race": "Half-elf", "bg": "Sage", "kind": "Half-elf wizard",
        "cls": [{"n": "Wizard", "sub": "Evocation", "lv": 4}], "abil": {"str": 8, "dex": 14, "con": 13, "int": 18, "wis": 12, "cha": 10},
        "hp": 22, "mhp": 22, "ac": 12, "speed": 30, "initb": 0, "saves": ["int", "wis"],
        "skills": ["arcana", "investigation", "history", "perception"],
        "attacks": [{"n": "Fire Bolt", "hit": "+6", "dmg": "1d10 fire"}, {"n": "Dagger", "hit": "+4", "dmg": "1d4+2 piercing"}],
        "slots": [[4, 0], [3, 0]] + [[0, 0]] * 7, "c": "#8e4ec6"}},
    {"id": "playtestP20003", "name": "Bram (bot)", "char": {
        "name": "Bram Stonefist", "race": "Hill dwarf", "bg": "Soldier", "kind": "Dwarf fighter",
        "cls": [{"n": "Fighter", "sub": "Champion", "lv": 4}], "abil": {"str": 18, "dex": 12, "con": 16, "int": 10, "wis": 13, "cha": 8},
        "hp": 44, "mhp": 44, "ac": 18, "speed": 25, "initb": 0, "saves": ["str", "con"],
        "skills": ["athletics", "intimidation", "perception", "survival"],
        "attacks": [{"n": "Warhammer", "hit": "+6", "dmg": "1d8+4 bludgeoning"}, {"n": "Handaxe", "hit": "+6", "dmg": "1d6+4 slashing"}],
        "c": "#e5484d"}},
    {"id": "playtestP30003", "name": "Sable (bot)", "char": {
        "name": "Sable Tallow", "race": "Lightfoot halfling", "bg": "Urchin", "kind": "Halfling rogue",
        "cls": [{"n": "Rogue", "sub": "Thief", "lv": 4}], "abil": {"str": 8, "dex": 18, "con": 12, "int": 13, "wis": 12, "cha": 14},
        "hp": 27, "mhp": 27, "ac": 15, "speed": 25, "initb": 0, "saves": ["dex", "int"],
        "skills": ["acrobatics", "sleight of hand", "stealth", "investigation", "perception", "athletics"], "expert": ["stealth", "sleight of hand"],
        "attacks": [{"n": "Shortsword", "hit": "+6", "dmg": "1d6+4 piercing"}, {"n": "Shortbow", "hit": "+6", "dmg": "1d6+4 piercing"}],
        "c": "#30a46c"}},
]
base.ATTACK = {"playtestP10003": ("Fire Bolt", "1d20+6", "1d10"), "playtestP20003": ("Warhammer", "1d20+6", "1d8+4"),
               "playtestP30003": ("Shortsword", "1d20+6", "2d6+4")}


# ---- finding things by name, so the script doesn't care about ids ------------------------------
def tok_id(T, name, sid=None):
    for k, t in (scene(T.dm, sid or T.at).get("tokens") or {}).items():
        if t.get("name") == name:
            return k
    problem(f"no token called {name!r} on {sid or T.at}")
    return None


def link(T, to, sid=None):
    for k, p in (scene(T.dm, sid or T.at).get("props") or {}).items():
        if p.get("to") == to:
            return k
    problem(f"no way from {sid or T.at} to {to}")
    return None


def wall_at(T, x, y):
    for w in scenes(T.dm).get(T.at, {}).get("walls") or []:
        if w.get("tile") == f"{x},{y}":
            return w
    return None


def door(T, h, x, y, by_dm=False):
    w = wall_at(T, x, y)
    if not w:
        problem(f"no door at {x},{y} on {T.at}")
        return
    if not w.get("open"):
        (T.dm if by_dm else h).act("door", sc=T.at, id=w["id"])
        pause(0.4)


def shown(T, name, sid=None):
    tid = tok_id(T, name, sid)
    t = (scene(T.dm, sid or T.at).get("tokens") or {}).get(tid) or {}
    return not t.get("hidden")


def given(T, item_name):
    for it in (camp(T.dm).get("items") or []):
        it = it if isinstance(it, dict) else {}
        if it.get("name") == item_name:
            return bool(it.get("given"))
    its = camp(T.dm).get("items")
    if isinstance(its, dict):
        for it in its.values():
            if it.get("name") == item_name:
                return bool(it.get("given"))
    return None


def expect(cond, what, wait=3.0):
    """cond can be a function: it's asked again for a few seconds, as the server may still be catching up."""
    if callable(cond):
        end = time.time() + wait
        while True:
            ok = cond()
            if ok or time.time() > end:
                break
            time.sleep(0.25)
        cond = ok
    if not cond:
        problem("expected: " + what)
    else:
        note("ok: " + what)


def pops_since(T, n0):
    return [p for p in (camp(T.dm).get("pops") or [])[n0:]]


def long_rest(T):
    for h in T.heroes:
        cid = T.cids.get(h.pid)
        if cid:
            h.act("char_rest", id=cid, long=True, quiet=True)
    note("long rest")
    pause()


def go(T, to, why=""):
    pid = link(T, to)
    if pid:
        T.go(pid, why)
    if T.at != to:
        problem(f"party didn't get to {to} (on {T.at})")
        T.show(to)


# ---- the chapter ----------------------------------------------------------------------------
def play(T):
    dm, (kira, bram, sable) = T.dm, T.heroes

    # Part 1. The Quill: breakfast and the novice.
    if T.at != "lamplitquill":
        T.show("lamplitquill")
    dm.say("Chapter 3. A few quiet days after you brought Edric home. Breakfast at the Quill.")
    T.party_to(8, 4, "the hearth")
    T.use(bram, tok=tok_id(T, "Orrin Vale"))
    T.use(kira, tok=tok_id(T, "Novice with a message"))
    T.heroes_say("Edric remembered something?", "Finish your porridge first.", "")
    T.party_to(8, 14, "the front door")
    door(T, sable, 8, 15)
    go(T, "candlekeep", "(out into the courtyard)")

    # Candlekeep > the inner ward. The brass token opens the inner gate; the DM opens it for the bots.
    T.party_to(24, 11, "the inner gate")
    door(T, bram, 24, 10, by_dm=True)
    go(T, "innerward", "(through the second gate)")
    T.party_to(27, 15, "the infirmary door")
    door(T, kira, 27, 17)
    T.party_to(26, 20, "the infirmary")
    T.use(kira, tok=tok_id(T, "Brother Edric (infirmary)"))
    expect(lambda: given(T, "Edric's letter for Hanna"), "Edric gives the letter for Hanna")
    world = camp(dm).get("world") or {}
    marks = {m.get("name"): m for m in (world.get("marks") if isinstance(world.get("marks"), list) else (world.get("marks") or {}).values())}
    expect(lambda: (marks.get("The Cloakwood") or {}).get("shown"), "the Cloakwood shows on the world map after Edric")
    T.party_to(14, 15, "Anselm's door")
    door(T, bram, 14, 17)
    T.party_to(14, 19, "Anselm's office")
    T.use(bram, tok=tok_id(T, "Brother Anselm"))
    expect(lambda: given(T, "Two potions of healing (infirmary)"), "Anselm gives the potions and the sealed letter")
    go(T, "candlekeep", "(back to the courtyard)")

    # Ilvra at the gate, then out onto the cliff road.
    T.party_to(24, 28, "the gatehouse")
    door(T, sable, 24, 30)
    T.party_to(24, 31, "past Ilvra")
    dm.say("Sister Ilvra, without looking up: 'Bring them home.' ... 'Please.'")
    T.heroes_say("We will.", "We'll bring them.", "*nods*")
    go(T, "coastroad", "(down the cliff road)")

    # Part 2. The coast road and Beregost.
    T.party_to(20, 5, "the road south")
    go(T, "beregost", "(on to Beregost)")
    T.party_to(24, 6, "the square")
    T.party_to(39, 26, "the weaver's door")
    expect(lambda: shown(T, "Hanna"), "knocking at the weaver's shows Hanna and her family")
    door(T, kira, 39, 27)
    T.use(kira, tok=tok_id(T, "Hanna"))
    T.dm_calls(None)
    T.use(bram, tok=tok_id(T, "Merek"))
    expect(lambda: given(T, "Merek's track sketch"), "Merek gives his track sketch")
    T.party_to(19, 16, "Wren's stall")
    T.use(sable, tok=tok_id(T, "Wren"))
    dm.say("Wren: 'Ten gold, and no.' ... 'Fine. Clear my trapline and I'll tell you the way as far as the stones.'")
    go(T, "cloakedge", "(south to the Cloakwood)")

    # Part 3. Day one.
    T.party_to(24, 26, "the treeline")
    bram.roll("1d20+3", "Survival (advantage with Merek's sketch)")
    T.party_to(9, 23, "the trapline")
    T.dm_calls(sable, "Investigation", 12, "1d20+3")
    T.party_to(35, 20, "the edge of the webs")
    T.dm_calls(kira, "Perception", 13, "1d20+3")
    sc = scene(dm, T.at)
    spiders = [k for k, t in sc["tokens"].items() if t["name"] in ("Giant spider 1", "Giant spider 2", "Giant spider 3")]
    expect(lambda: len(spiders) == 3, "three spiders in the nest for four players")
    T.fight(spiders, rounds=9)                            # three bots swing (the fourth player talks), so give them time
    expect(lambda: all((scene(dm, T.at)["tokens"][k].get("hp") or 0) <= 0 for k in spiders), "the spiders are beaten")
    T.use(sable, x=43, y=23)
    expect(lambda: given(T, "A dog's collar: MOSS"), "the bundle gives the pack and Moss's collar")
    T.short_rest()
    T.party_to(26, 15, "the ravine")
    for h in T.heroes:
        T.walk(h, 26, 12, "the fallen oak")
        T.dm_calls(h, "Acrobatics", 12, "1d20+4")
    T.party_to(26, 7, "across the ravine")
    T.party_to(39, 4, "the night camp")
    dm.say("Around the fire: what is each of you thinking about after the last few weeks?")
    T.heroes_say("About Edric's sister.", "About whether we're walking into a trap.", "About Wren's dog.")
    dm.act("roll", expr="1d4", label="Night random encounter")
    wolves = [k for k, t in scene(dm, T.at)["tokens"].items() if t["name"] in ("Wolf 1", "Wolf 2", "Wolf 3")]
    dm.say("Eyes at the edge of the firelight.")
    T.fight(wolves, rounds=5)
    long_rest(T)
    go(T, "cloakdeep", "(on into the deep wood)")

    # Part 4. Day two.
    T.party_to(12, 27, "the deep wood")
    bram.roll("1d20+3", "Survival")
    T.party_to(12, 21, "toward the stones")
    T.party_to(8, 18, "the standing stones")
    T.use(kira, x=4, y=18)
    T.dm_calls(kira, "Religion", 12, "1d20+4")
    T.party_to(18, 17, "on north")
    T.party_to(29, 15, "the gully's edge")
    T.dm_calls(None)
    expect(lambda: shown(T, "Corin"), "Corin appears when they hear him")
    T.use(bram, tok=tok_id(T, "Corin"))
    bram.roll("1d20+1", "Medicine (splint)")
    dm.say("Corin's leg is splinted. Bram carries him: half a day lost.")
    T.party_to(30, 11, "the silence")
    T.party_to(24, 4, "the muddy hollow")
    prop = next((p for p in (scene(dm, T.at).get("props") or {}).values() if p.get("to") == "temple"), None)
    expect(lambda: prop and not prop.get("hidden"), "the prints show the way to the temple")
    go(T, "temple", "(down into the hollow)")

    # Part 5. The temple.
    T.party_to(20, 37, "the hollow")
    T.use(kira, x=17, y=32)
    dm.say("Kira drops her own no-kingdom coin into the bowl.")
    T.party_to(20, 29, "the hall of murals")
    T.use(kira, x=16, y=24)
    T.use(bram, x=24, y=26)
    T.use(sable, x=20, y=28)
    T.use(kira, x=14, y=27)
    T.dm_calls(kira, "Investigation", 12, "1d20+6")
    door(T, sable, 12, 27)
    T.walk(sable, 11, 27, "the washing room")
    T.walk(sable, 7, 27, "the rotten floor")
    dm.say("Sable, Dex save.")
    r = sable.roll("1d20+4", "Dex save (rotten floor)")
    for tid, tr in T.pending():
        dm.act("trig_go", sc=T.at, id=tid)                  # say she fails, to test the cellar
    pause()
    in_cellar = tok_of(dm, "templecellar", sable)
    expect(lambda: in_cellar, "a failed save drops Sable into the flooded cellar")
    if in_cellar:
        T.show("templecellar")
        for _ in range(4):                                   # a failed check just means try again (or break it open)
            T.use(sable, x=2, y=2)
            T.dm_calls(sable, "Athletics", 12, "1d20+3")
            if given(T, "The temple offering box"):
                break
        expect(given(T, "The temple offering box"), "the offering box gives the censer, coins and potion")
        go(T, "temple", "(Sable climbs back up)")
    T.party_to(20, 25, "the long corridor")
    dm.say("Sable: 'Shoes off. All of them. The cubbyholes, the prints... nobody here wore shoes.'")
    for h in T.heroes:
        T.walk(h, 20, 20, "the dart plates")
        for tid, tr in T.pending():
            dm.act("trig_go", sc=T.at, id=tid, skip=True)     # barefoot: the plates don't catch
            note(f"DM skipped '{tr['name']}' (barefoot)")
    T.party_to(20, 18, "the sealed door")
    T.use(bram, x=20, y=17)
    bram.say("When I was a boy I let my brother take the blame for the barn fire. He never told anyone.")
    T.dm_calls(None)
    w = wall_at(T, 20, 16)
    expect(lambda: w and w.get("open"), "a true regret opens the round door")
    lit = [p for p in (scene(dm, T.at).get("props") or {}).values() if p["k"] == "torch" and 17 <= p["y"] <= 23 and not p.get("hidden")]
    expect(lambda: len(lit) == 8, "the corridor's candle niches light up")
    T.party_to(20, 15, "the antechamber")
    T.short_rest()
    door(T, bram, 20, 13)
    T.party_to(20, 11, "the sanctum")

    # Part 6. The sanctum.
    dm.say("He turns slowly. 'You came all this way.' He says each of your names.")
    T.heroes_say("Tavish? Brother Tavish!", "That's not his voice.", "Who are you?")
    dm.say("'Someone you've already met.'")
    sc = scene(dm, T.at)
    foes = [k for k, t in sc["tokens"].items() if t["name"] in ("Brother Tavish", "Candle-warden 1", "Candle-warden 2")]
    expect(lambda: len(foes) == 3, "Tavish and two candle-wardens are on the map")
    kira.say("I speak my regret to the armour: I never answered my mother's last letter.")
    T.fight(foes, rounds=8)
    left = [t["name"] for k, t in scene(dm, T.at)["tokens"].items() if k in foes and (t.get("hp") or 0) > 0 and not t.get("hidden")]
    expect(lambda: not left, "the sanctum fight ends with Tavish and the wardens down")
    dm.say("The voice goes out of Tavish like a held breath let go. Oona blinks, and starts to shiver.")
    T.use(kira, tok=tok_id(T, "Sister Oona"))
    T.use(kira, x=20, y=6)
    expect(lambda: given(T, "The inscription above the altar"), "the altar gives the inscription")

    # Part 7. The traveller on the steps.
    T.party_to(20, 30, "back to the hall")
    T.party_to(20, 34, "the steps")
    trav = tok_id(T, "Hooded traveller")
    T.reveal(trav)
    dm.say("'You've already given him what he needs.' You blink. The bowl is just a bowl.")
    dm.act("tok_edit", sc=T.at, id=trav, set={"hidden": True})

    # Part 8. The road home.
    go(T, "cloakdeep", "(out of the hollow)")
    go(T, "cloakedge", "(back through the deep wood)")
    T.party_to(24, 26, "the treeline")
    T.use(bram, tok=tok_id(T, "Wren"))
    dm.say("Wren sees Corin and says nothing for a long time.")
    go(T, "beregost", "(back to Beregost)")
    go(T, "coastroad", "(north on the coast road)")
    T.party_to(27, 8, "the Two Oxen's door")
    door(T, kira, 28, 8)
    T.party_to(31, 9, "the Two Oxen")
    T.dm_calls(None)
    long_rest(T)
    go(T, "candlesilent", "(up the cliff road, home)")

    # Part 9. The candle goes out.
    T.party_to(24, 32, "the gate")
    T.party_to(24, 28, "the gatehouse")
    T.use(sable, x=21, y=28)
    T.party_to(24, 20, "the courtyard")
    go(T, "quilldark", "(into the Quill)")
    T.party_to(8, 8, "the common room")
    T.use(kira, x=8, y=1)
    door(T, bram, 16, 4)
    T.walk(bram, 17, 4, "the kitchen")
    expect(lambda: shown(T, "Marta (hiding)") and shown(T, "Pip (hiding)"), "Marta and Pip appear in the kitchen")
    T.use(bram, tok=tok_id(T, "Marta (hiding)"))
    T.use(sable, tok=tok_id(T, "Pip (hiding)"))
    door(T, kira, 16, 11)
    T.walk(kira, 19, 11, "Orrin's room")
    go(T, "candlesilent", "(back out)")
    T.party_to(24, 11, "the open inner gate")
    go(T, "innersilent", "(into the silent ward)")
    T.party_to(20, 21, "the ward")
    T.party_to(6, 10, "the archive door")
    w = wall_at(T, 6, 8)
    expect(lambda: w and w.get("open"), "the archive door stands open")
    dm.say("You reach level 5. Below you, very faintly, something like a crowd murmuring. End of Chapter 3.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:5050")
    ap.add_argument("--file", required=True)
    ap.add_argument("--pace", type=float, default=1.5)
    ap.add_argument("--fresh", action="store_true", help="delete the playtest campaign first and start over")
    a = ap.parse_args()
    base.PACE = a.pace
    random.seed(9)
    dm, heroes = base.setup(a.url, a.file, a.fresh)
    table = base.Table(dm, heroes)
    base.make_characters(table)
    note(f"DM code (to watch as the DM): {camp(dm).get('dmcode')}")
    note("watch at https://games.aceclan.lol/together/dnd/?c=chapter-3-playtest")
    t0 = time.time()
    try:
        play(table)
    except Exception as e:
        problem(f"script stopped: {e!r}")
        raise
    finally:
        with open(os.path.join(HERE, "playtest-report-ch3.txt"), "w", encoding="utf-8") as f:
            f.write("\n".join(base.report) or "No problems.")
        note(f"done in {(time.time() - t0) / 60:.1f} min: {len(base.report)} problem(s), see playtest-report-ch3.txt")
        for b in [dm] + heroes:
            b.bye()


if __name__ == "__main__":
    main()
