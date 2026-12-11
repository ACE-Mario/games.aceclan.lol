"""Finale playtest: a scripted DM and three level 5 bot players run the Forgotten Realms Finale file in ACE Tabletop.

    python finale_bots.py --file "Forgotten Realms - Finale.json"                    # against http://localhost:5050
    python finale_bots.py --file ... --ending talk --pace 2 --fresh

Same table as chapter1_bots.py (it borrows its Bot and Table), in its own campaign "Finale playtest" so the real
campaigns are untouched. Plays the whole Finale: the silent inner ward and the archive door, the archive stair, the upper
archive (desk, sealed box, satchel, reading room), the old stacks, the whispering shelves (the save and the shades), the
looping passage (it loops, then a truth opens the secret door), their own pages, the kneeling hall (the rows, Orrin, the
candle, the temptation), the ending (--ending fight: Orrin then Vaelthar, the candle goes out; --ending talk: he fades),
the climb up, Candlekeep the morning after and the last scene in the Quill. Anything the server refuses, and anything the
file doesn't do that the Finale says it should, goes in playtest-report-finale.txt next to this script.

Needs: pip install "python-socketio[client]" websocket-client
"""
import argparse
import os
import random
import time

import chapter1_bots as base
from chapter1_bots import note, problem, pause, camp, scene, scenes, tok_of
from chapter3_bots import tok_id, link, wall_at, shown, given, expect, go

HERE = os.path.dirname(os.path.abspath(__file__))
base.CAMPAIGN = "Finale playtest"
base.SLUG = "c:finale-playtest"
base.DM_ID = "playtestDM0005"
base.HEROES = [
    {"id": "playtestP10005", "name": "Kira (bot)", "char": {
        "name": "Kira Ashdown", "race": "Half-elf", "bg": "Sage", "kind": "Half-elf wizard",
        "cls": [{"n": "Wizard", "sub": "Evocation", "lv": 5}], "abil": {"str": 8, "dex": 14, "con": 13, "int": 18, "wis": 12, "cha": 10},
        "hp": 27, "mhp": 27, "ac": 12, "speed": 30, "initb": 0, "saves": ["int", "wis"],
        "skills": ["arcana", "investigation", "history", "perception"],
        "attacks": [{"n": "Fire Bolt", "hit": "+7", "dmg": "2d10 fire"}, {"n": "Dagger", "hit": "+5", "dmg": "1d4+2 piercing"}],
        "slots": [[4, 0], [3, 0], [2, 0]] + [[0, 0]] * 6, "c": "#8e4ec6"}},
    {"id": "playtestP20005", "name": "Bram (bot)", "char": {
        "name": "Bram Stonefist", "race": "Hill dwarf", "bg": "Soldier", "kind": "Dwarf fighter",
        "cls": [{"n": "Fighter", "sub": "Champion", "lv": 5}], "abil": {"str": 18, "dex": 12, "con": 16, "int": 10, "wis": 13, "cha": 8},
        "hp": 54, "mhp": 54, "ac": 18, "speed": 25, "initb": 0, "saves": ["str", "con"],
        "skills": ["athletics", "intimidation", "perception", "survival"],
        "attacks": [{"n": "Warhammer (x2)", "hit": "+7", "dmg": "1d8+4 bludgeoning"}, {"n": "Handaxe", "hit": "+7", "dmg": "1d6+4 slashing"}],
        "c": "#e5484d"}},
    {"id": "playtestP30005", "name": "Sable (bot)", "char": {
        "name": "Sable Tallow", "race": "Lightfoot halfling", "bg": "Urchin", "kind": "Halfling rogue",
        "cls": [{"n": "Rogue", "sub": "Thief", "lv": 5}], "abil": {"str": 8, "dex": 18, "con": 12, "int": 13, "wis": 12, "cha": 14},
        "hp": 33, "mhp": 33, "ac": 15, "speed": 25, "initb": 0, "saves": ["dex", "int"],
        "skills": ["acrobatics", "sleight of hand", "stealth", "investigation", "perception", "persuasion"], "expert": ["stealth", "persuasion"],
        "attacks": [{"n": "Shortsword", "hit": "+7", "dmg": "1d6+4 piercing"}, {"n": "Shortbow", "hit": "+7", "dmg": "1d6+4 piercing"}],
        "c": "#30a46c"}},
]
base.ATTACK = {"playtestP10005": ("Fire Bolt", "1d20+7", "2d10"), "playtestP20005": ("Warhammer", "1d20+7", "2d8+8"),
               "playtestP30005": ("Shortsword", "1d20+7", "4d6+4")}


def at_scene(T, sid, what, wait=4.0):
    expect(lambda: T.at == sid, what, wait)


# ---- the Finale ---------------------------------------------------------------------------
def play(T, ending):
    dm, (kira, bram, sable) = T.dm, T.heroes

    # Part 1. The silent inner ward.
    if T.at != "innersilent":
        T.show("innersilent")
    dm.say("The Finale. You're level 5. The inner ward is silent. Somewhere below, a crowd is murmuring.")
    T.heroes_say("Everyone check your gear.", "I'm scared, and I'm saying so.", "Me too.")
    T.party_to(6, 10, "the archive door")
    T.use(kira, x=6, y=8)
    w = wall_at(T, 6, 8)
    expect(lambda: w and w.get("open"), "the archive door stands open")
    go(T, "archivestair", "(through the archive door and down)")

    # Part 2, areas 1 and 2. The stair, the upper archive, the old stacks.
    T.party_to(5, 3, "the first steps")
    T.party_to(10, 9, "the upper archive")
    T.use(kira, x=12, y=9)
    T.use(sable, x=14, y=9)
    T.use(bram, x=20, y=9)
    expect(lambda: given(T, "The archivists' satchel (two potions)"), "the satchel gives two potions")
    T.party_to(24, 12, "the reading room")
    T.short_rest()
    T.party_to(10, 19, "the old stacks")
    T.use(kira, x=11, y=20)
    T.use(sable, x=31, y=22)
    T.decide("Names they know")
    T.use(kira, x=35, y=20)
    go(T, "whispershelves", "(down to the whispering shelves)")

    # Area 3. The whispering shelves.
    T.party_to(4, 20, "into the whispering")
    for h, b in ((kira, "1d20+4"), (bram, "1d20+1"), (sable, "1d20+1")):
        h.roll(b, "Wisdom save (the whispering)")
    T.decide("The whispering")
    T.party_to(12, 12, "among the shelves")
    T.decide("Among the shelves")
    shades = [k for k, t in scene(dm, T.at)["tokens"].items() if t["name"] in ("Regret shade 1", "Regret shade 2",
                                                                                   "Regret shade 3", "Regret shade 4")]
    expect(lambda: len(shades) == 4 and all(shown(T, scene(dm, T.at)["tokens"][k]["name"]) for k in shades),
           "four regret shades come out for four players")
    expect(lambda: not shown(T, "Regret shade 5"), "shade 5 stays hidden (five players only)")
    kira.say("I hold the lantern up high!")
    T.use(kira, x=16, y=4)
    T.fight(shades, rounds=6)
    go(T, "loopingpassage", "(into the passage between the shelves)")

    # Area 4. The looping passage.
    T.walk(bram, 23, 7, "the last bend")                  # Bram walks ahead; the loop takes everyone
    at_scene(T, "whispershelves", "the last bend loops the party back to the whispering shelves")
    mouth = link(T, "loopingpassage")
    near = lambda: [h for h in T.heroes if tok_of(dm, T.at, h) and mouth and
                    base.dist(tok_of(dm, T.at, h), scene(dm, T.at)["props"][mouth]) <= 4]
    expect(lambda: len(near()) == 3, "everyone lands by the passage mouth")
    dm.say("The second time round there are footprints in the dust coming the other way. They're yours.")
    go(T, "loopingpassage", "(into the passage again)")
    T.party_to(19, 8, "a blank stretch of wall")
    sable.say("Fine. I never had a sister. I made her up so you'd feel sorry for me.")
    bram.say("I can't read. I've never been able to.")
    T.use(kira, x=19, y=8)
    T.decide("Something true")
    w = wall_at(T, 19, 9)
    expect(lambda: (wall_at(T, 19, 9) or {}).get("open") or (wall_at(T, 19, 9) and not wall_at(T, 19, 9).get("secret")),
           "something true opens the secret door")
    door_open = wall_at(T, 19, 9)
    if door_open and not door_open.get("open"):
        kira.act("door", sc=T.at, id=door_open["id"])
        pause(0.4)

    # Area 5. Their own pages.
    T.party_to(20, 14, "the reading stand")
    T.use(kira, x=20, y=13)
    expect(lambda: given(T, "Your pages from the first night"), "the reading stand gives their pages")
    T.short_rest()
    go(T, "kneelinghall", "(down the last stair)")

    # Part 3. The kneeling hall.
    T.party_to(18, 25, "the foot of the stair")
    for name in ("Sister Ilvra (kneeling)", "Brother Tavish (kneeling)", "Tam (kneeling)"):
        T.use(random.choice(T.heroes), tok=tok_id(T, name))
    T.heroes_say("Ilvra's barefoot. They all are.", "The lantern in Orrin's cellar. It was already lit.", "...the candle.")
    # Part 4. Orrin.
    T.party_to(18, 17, "toward the altar")
    T.decide("there you are")
    T.use(bram, x=18, y=12)
    expect(lambda: shown(T, "Orrin Vale"), "Orrin is at the altar")
    expect(lambda: not shown(T, "Vaelthar, true form"), "Vaelthar's true form starts hidden")
    dm.say("'Do you know what it is to be forgotten? Not killed. Forgotten. It's slower.'")
    # Part 5. The temptation.
    dm.say("(The DM passes each of you a note.)")
    kira.say("(No.)")
    bram.say("(...yes.)")
    sable.say("(No.)")

    orrin = tok_id(T, "Orrin Vale")
    vael = tok_id(T, "Vaelthar, true form")
    if ending == "talk":
        # Part 6, high tally: understand, offer, convince.
        kira.say("You're scared of dying. That's all this is.")
        sable.roll("1d20+8", "Persuasion (the offer: the gate rite, kept knowingly)")
        bram.roll("1d20+3", "Insight")
        dm.say("He nods, the way Orrin nods when someone's paid their tab.")
        T.use(kira, x=18, y=13)
        T.decide("he fades into the stones")
        T.decide("the candle goes out", go=False)
    else:
        dm.say("Roll initiative. Bram fights for him for the first two rounds... Kira talks him round.")
        T.fight([orrin], rounds=8)
        expect(lambda: base.dead(scene(dm, T.at)["tokens"][orrin]), "Orrin is knocked out (the anchor breaks)")
        dm.act("roll", expr="1d6", label="Flicker (4-6 now Orrin is out)")
        T.fight([vael], rounds=12)
        expect(lambda: base.dead(scene(dm, T.at)["tokens"][vael]), "Vaelthar's true form drops to 0")
        T.use(kira, x=18, y=13)
        T.decide("the candle goes out")
        T.decide("he fades into the stones", go=False)

    # Part 7. The climb up and the morning after.
    go(T, "candlekeep", "(the long climb up)")
    T.party_to(23, 14, "the courtyard")
    T.use(bram, tok=tok_id(T, "Brother Anselm"))
    expect(lambda: given(T, "The rest of Anselm's reward"), "Anselm pays the rest of the reward")
    T.use(kira, tok=tok_id(T, "Tam"))
    T.party_to(24, 25, "the gatehouse")
    T.use(sable, tok=tok_id(T, "Brother Tavish"))
    expect(lambda: given(T, "Tavish's wooden birds"), "Tavish gives his birds")
    T.use(kira, tok=tok_id(T, "Brother Edric"))
    T.walk(bram, 24, 29, "through the gatehouse")
    T.decide("All of them")
    if ending == "talk":
        T.decide("the shrine")
        T.decide("the frightened pilgrim", go=False)
        lit = lambda: [p for p in (scene(dm, T.at).get("props") or {}).values() if p["x"] == 21 and p["y"] == 29 and not p.get("hidden")]
        expect(lambda: len(lit()) == 1, "the shrine (a candle) shows in the gatehouse")
        expect(lambda: not shown(T, "A frightened pilgrim"), "the pilgrim stays hidden")
    else:
        T.decide("the shrine", go=False)
        T.decide("the frightened pilgrim")
        expect(lambda: shown(T, "A frightened pilgrim"), "the frightened pilgrim shows at the gate")
    T.party_to(12, 22, "the Quill's door")
    go(T, "lamplitquill", "(into the Quill)")
    T.party_to(8, 8, "the common room")
    T.use(sable, tok=tok_id(T, "Marta"))
    T.use(kira, tok=tok_id(T, "Pip"))
    T.use(bram, tok=tok_id(T, "Sister Oona"))
    T.decide("Oona's poem")
    T.use(kira, x=8, y=1)
    if ending == "talk":
        T.decide("the candle burns")
        T.decide("the candle is dark", go=False)
    else:
        T.decide("the candle is dark")
        T.decide("the candle burns", go=False)
    T.heroes_say("To Candlekeep.", "To the ones who came home.", "Same again, Orrin.")
    dm.say("End of the campaign.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:5050")
    ap.add_argument("--file", required=True)
    ap.add_argument("--pace", type=float, default=1.5)
    ap.add_argument("--ending", choices=("fight", "talk"), default="fight")
    ap.add_argument("--fresh", action="store_true", help="delete the playtest campaign first and start over")
    a = ap.parse_args()
    base.PACE = a.pace
    random.seed(11)
    dm, heroes = base.setup(a.url, a.file, a.fresh)
    table = base.Table(dm, heroes)
    base.make_characters(table)
    note(f"DM code (to watch as the DM): {camp(dm).get('dmcode')}")
    note("watch at https://games.aceclan.lol/together/dnd/?c=finale-playtest")
    t0 = time.time()
    try:
        play(table, a.ending)
    except Exception as e:
        problem(f"script stopped: {e!r}")
        raise
    finally:
        with open(os.path.join(HERE, "playtest-report-finale.txt"), "w", encoding="utf-8") as f:
            f.write("\n".join(base.report) or "No problems.")
        note(f"done in {(time.time() - t0) / 60:.1f} min ({a.ending} ending): {len(base.report)} problem(s), "
             "see playtest-report-finale.txt")
        for b in [dm] + heroes:
            b.bye()


if __name__ == "__main__":
    main()
