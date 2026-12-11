"""Corrections to the open SRD 5.1 data packs that build_srd.py reads. Each one was checked against the SRD 5.1
text and the 5e-bits/5e-database copy of it (Dec 11 2026). build_srd.py runs fix(data) before it writes
srd-5.1.json; running this file on its own fixes srd-5.1.json in place."""
import json, os

MONSTERS = {                                   # name -> fields to set (stat block "st" keys inside "st")
    "Bone Devil": {"cr": "9", "st": {"cr": "9"}},
    "Giant Elk": {"ac": 14},
    "Horned Devil": {"hp": 178},
}
SPELL_CLASSES = {
    "Animal Friendship": ["Bard", "Druid", "Ranger"],
    "Find the Path": ["Bard", "Cleric", "Druid"],
    "Guardian of Faith": ["Cleric"],
    "Hunter's Mark": ["Ranger"],
    "Poison Spray": ["Druid", "Sorcerer", "Warlock", "Wizard"],
}
# Typos in the open data's action text that stop a monster's attack (or its Multiattack) from being read
ACTION_TEXT = {
    "Pit Fiend": [("Tail: Melee Weapon Attack: +14 to hit, reach 10ft., one target. Hit: 24 (3d1O + 8) bludgeoning damage.",
                   "Tail +14 3d10+8 bludgeoning. reach 10 ft., one target. Hit: 24 (3d10 + 8) bludgeoning damage.")],
    "Tarrasque": [("one with its tai l.", "one with its tail.")],
}
MAGIC_RARITY = {"Staff of Swarming Insects": "very rare"}
# The gear pack prices ammunition by the piece but gave each piece the weight of a whole bundle.
AMMO = {
    "Arrow": (0.05, "sold 20 for 1 gp (1 lb)"),
    "Blowgun needle": (0.02, "sold 50 for 1 gp (1 lb)"),
    "Crossbow bolt": (0.075, "sold 20 for 1 gp (1.5 lb)"),
    "Sling bullet": (0.075, "sold 20 for 4 cp (1.5 lb)"),
}


def fix(data):
    for m in data["monsters"]:
        if m["type"] == "beasts":                  # swarms: "swarm of Tiny beasts" is still a beast
            m["type"] = "beast"
        for k, v in MONSTERS.get(m["n"], {}).items():
            if k == "st":
                m["st"].update(v)
            else:
                m[k] = v
        for old, new in ACTION_TEXT.get(m["n"], []):
            m["st"]["actions"] = m["st"]["actions"].replace(old, new)
    for s in data["spells"]:
        if s["n"] in SPELL_CLASSES:
            s["cls"] = SPELL_CLASSES[s["n"]]
    # a second, rarity-less "Oil of Sharpness" stub came from the "{base} +1"-style weapon items
    data["magic"] = [x for x in data["magic"] if not (x["n"] == "Oil of Sharpness" and not x["rar"])]
    for x in data["magic"]:
        x["rar"] = MAGIC_RARITY.get(x["n"], x["rar"])
    for g in data["gear"]:
        if g["n"] in AMMO:
            g["wt"], info = AMMO[g["n"]]
            g["info"] = "; ".join(filter(None, [g.get("info"), info]))
    return data


if __name__ == "__main__":
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "srd-5.1.json")
    with open(path, encoding="utf-8") as f:
        d = fix(json.load(f))
    with open(path, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
