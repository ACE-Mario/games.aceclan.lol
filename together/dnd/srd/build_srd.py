"""Build srd-5.1.json, ACE Tabletop's built-in rules library, from two open SRD 5.1 data packs.

The System Reference Document 5.1 by Wizards of the Coast is under CC BY 4.0 (see LICENSE.md next to this file).
Only SRD 5.1 material goes in here: monsters, spells, conditions, equipment and magic items.

    npm pack dnd5-srd @opencharacter/5e-srd-5.1     # then untar both
    python3 build_srd.py <dnd5-srd/package> <opencharacter-5e-srd-5.1/package> srd-5.1.json

dnd5-srd (MIT, a JSON copy of the SRD) gives monsters, spells, conditions and equipment.
@opencharacter/5e-srd-5.1 (CC BY 4.0) gives the magic items' names, rarity and text.
"""
import json, os, re, sys

import yaml
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from srd_fixes import fix

SRC, OCF, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
load = lambda n: json.load(open(os.path.join(SRC, n), encoding="utf-8"))

ATTRIBUTION = ("This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by "
               "Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. "
               "The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at "
               "https://creativecommons.org/licenses/by/4.0/legalcode.")


EXHAUSTION = """Some special abilities and environmental hazards, such as starvation and the long-term effects of freezing or scorching temperatures, can lead to a special condition called exhaustion. Exhaustion is measured in six levels. An effect can give a creature one or more levels of exhaustion, as specified in the effect's description.
Level 1: Disadvantage on ability checks.
Level 2: Speed halved.
Level 3: Disadvantage on attack rolls and saving throws.
Level 4: Hit point maximum halved.
Level 5: Speed reduced to 0.
Level 6: Death.
If an already exhausted creature suffers another effect that causes exhaustion, its current level of exhaustion increases by the amount specified in the effect's description. A creature suffers the effect of its current level of exhaustion as well as all lower levels.
An effect that removes exhaustion reduces its level as specified in the effect's description, with all exhaustion effects ending if a creature's exhaustion level is reduced below 1.
Finishing a long rest reduces a creature's exhaustion level by 1, provided that the creature has also had some food and drink."""


def cr_text(c):
    return {0.125: "1/8", 0.25: "1/4", 0.5: "1/2"}.get(c, str(int(c)) if c == int(c) else str(c))


def sign(n):
    return f"+{n}" if n >= 0 else str(n)


def clean(s):
    s = re.sub(r"\n+\s*-\s+", "; ", str(s or ""))           # spell lists ("- 1st level (4 slots): ...") on one line
    s = s.replace("Melf's acid arrow", "acid arrow")         # the SRD's own name for that spell
    return re.sub(r"\s+", " ", s).strip().replace(":; ", ": ")


# --- Which 3D creature the Hangout's Walk-in Dungeon shows (hangout/rooms/dungeon/creatures.js kinds) ---
BY_NAME = [
    (r"mimic", "mimic"),
    (r"dragon turtle|pseudodragon|wyvern|dragon|wyrmling|drake|hydra|behir", "dragon"),
    (r"swarm of (bats|ravens)", "bat"), (r"swarm of rats", "rat"), (r"swarm of (poisonous )?snakes", "snake"),
    (r"swarm of (insects|beetles|centipedes|spiders|wasps)|swarm of quippers", "beetle"),
    (r"spider|ettercap|drider", "spider"),
    (r"\brat\b|weasel", "rat"),
    (r"wolf|worg|mastiff|dog|hound|jackal|hyena|blink dog|death dog", "wolf"),
    (r"\bbat\b|stirge|darkmantle|cloaker", "bat"),
    (r"snake|serpent|naga|couatl|constrictor|crocodile|lizard|purple worm|remorhaz|carrion crawler", "snake"),
    (r"owlbear|bear\b|ape\b|gorilla", "bear"),
    (r"basilisk|boar|\bpig\b|elephant|mammoth|rhinoceros|triceratops|ankylosaurus|gorgon|bulette|giant goat|elk|\bgoat\b|deer|\bcow\b|\box\b|camel|hippopotamus|giant badger|badger", "boar"),
    (r"horse|pony|mule|draft|warhorse|centaur|pegasus|unicorn|nightmare|hippogriff", "horse"),
    (r"\bcat\b|lion|tiger|panther|leopard|sphinx|manticore|chimera|displacer|cheetah|saber-toothed|griffon|lamia", "cat"),
    (r"eagle|hawk|owl\b|raven|vulture|blood hawk|\broc\b|harpy|cockatrice|peryton|axe beak|vrock|giant owl|\bbird", "bird"),
    (r"crab|beetle|centipede|scorpion|ankheg|wasp|rust monster|otyugh|chuul|\bfly\b|frog|toad|clam", "beetle"),
    (r"shark|fish|quipper|whale|killer whale|eel|plesiosaurus|octopus|squid|aboleth", "fish"),
    (r"jelly|pudding|ooze|cube|slime", "ooze"),
    (r"shrieker|violet fungus|myconid|gas spore|fungus", "shroom"),
    (r"treant|tree|shrub|shambling mound|blight", "tree"),
    (r"ghost|specter|wraith|banshee|will-o'-wisp|shadow\b|poltergeist|allip", "ghost"),
    (r"elemental|mephit|magmin|azer|salamander|invisible stalker|djinni|efreeti|fire snake|water weird", "elemental"),
    (r"golem|animated armor|flying sword|shield guardian|helmed horror|gargoyle|xorn|homunculus|clay|stone giant golem", "golem"),
    (r"skeleton|lich|demilich|bones", "skeleton"),
    (r"zombie|ghoul|ghast|wight|mummy|corpse|mohrg", "zombie"),
    (r"vampire", "vampire"),
    (r"goblin|kobold|gnome|halfling|svirfneblin|sprite|pixie|imp\b|quasit|homunculus", "goblin"),
    (r"hobgoblin|bugbear|gnoll|\borc\b|half-orc|orog|grimlock|troglodyte", "orc"),
    (r"lizardfolk|kuo-toa|sahuagin|yuan-ti|bullywug|merfolk|triton", "lizard"),
    (r"\bhag\b|night hag|sea hag|green hag|medusa", "hag"),
    (r"merrow|ogre|oni|troll|ettin|minotaur|giant\b|cyclops|fomorian|tarrasque", "ogre"),
    (r"dwarf|duergar", "dwarf"),
    (r"devil|demon|balor|marilith|glabrezu|hezrou|nalfeshnee|dretch|lemure|pit fiend|erinyes|rakshasa|succubus|incubus|barbed|bearded|horned|chain|bone|ice devil|cambion", "demon"),
    (r"deva|planetar|solar|angel", "angel"),
    (r"kraken|gibbering mouther|grick|roper|beholder|mind flayer|nothic|intellect", "aberration"),
]
BY_TYPE = {"beast": "boar", "dragon": "dragon", "humanoid": "person", "monstrosity": "person", "fiend": "demon",
           "undead": "zombie", "elemental": "elemental", "giant": "ogre", "construct": "golem", "plant": "tree",
           "fey": "person", "celestial": "angel", "aberration": "aberration", "ooze": "ooze"}
COLOURS = {"red": "#b3261e", "blue": "#2563eb", "green": "#2f8a3a", "black": "#2b2b2b", "white": "#e2e8f0",
           "gold": "#d4a017", "silver": "#a8b3c2", "bronze": "#a16207", "brass": "#c08a2e", "copper": "#b45f2a"}
TYPE_C = {"beast": "#8a6a46", "dragon": "#7a2323", "humanoid": "#c2410c", "monstrosity": "#7c5a2e", "fiend": "#9f1239",
          "undead": "#6b7280", "elemental": "#0e7490", "giant": "#78716c", "construct": "#57534e", "plant": "#3f6212",
          "fey": "#a21caf", "celestial": "#ca8a04", "aberration": "#6d28d9", "ooze": "#4d7c0f"}
SIZES = {"Tiny": 0.5, "Small": 1, "Medium": 1, "Large": 2, "Huge": 3, "Gargantuan": 4}


def model_of(name, typ):
    n = name.lower()
    for rx, k in BY_NAME:
        if re.search(rx, n):
            return k
    t = typ.lower()
    for k, v in BY_TYPE.items():
        if k in t:
            return v
    return "person"


def colour_of(name, typ):
    n = name.lower()
    for word, c in COLOURS.items():
        if re.search(rf"\b{word}\b", n) and re.search(r"dragon|wyrmling", n):
            return c
    if "fire" in n or "magma" in n or "efreeti" in n or "salamander" in n:
        return "#c2410c"
    if "water" in n or "ice" in n or "frost" in n:
        return "#0369a1"
    t = typ.lower()
    return next((c for k, c in TYPE_C.items() if k in t), "#e5484d")


def damage_from(desc):
    m = re.search(r"Hit:\s*\d+\s*\((\d+d\d+(?:\s*[+-]\s*\d+)?)\)\s*([a-z]+) damage", desc)
    if not m:
        m = re.search(r"\((\d+d\d+(?:\s*[+-]\s*\d+)?)\)\s*([a-z]+) damage", desc)
    return (m.group(1).replace(" ", ""), m.group(2)) if m else (None, None)


def action_line(a):
    name, desc = clean(a.get("name")), clean(a.get("desc"))
    hit = a.get("attack_bonus")
    if hit is None:
        m = re.search(r"([+-]\d+) to hit", desc)
        hit = int(m.group(1)) if m else None
    dice, typ = damage_from(desc)
    if hit is not None and dice:
        rest = re.sub(r"^(Melee|Ranged|Melee or Ranged) (Weapon|Spell) Attack:\s*[+-]\d+ to hit,\s*", "", desc)
        return f"{name} {sign(int(hit))} {dice} {typ}. {rest}"
    return f"{name}: {desc}"


def monster(m):
    typ = m["type"] + (f" ({m['subtype']})" if m.get("subtype") else "")
    profs = m.get("proficiencies") or []
    saves = ", ".join(f"{p['name'].split(': ')[1].title()} {sign(p['value'])}" for p in profs if p["name"].startswith("Saving Throw"))
    skills = ", ".join(f"{p['name'].split(': ')[1]} {sign(p['value'])}" for p in profs if p["name"].startswith("Skill"))
    sp = m.get("speed") or {}
    speed = ", ".join((v if k == "walk" else f"{k} {v}").replace(" ft.", " ft") for k, v in sp.items() if k != "hover")
    if sp.get("hover"):
        speed += " (hover)"
    senses = ", ".join((f"{k.replace('_', ' ')} {v}" if k != "passive_perception" else f"passive Perception {v}").replace(" ft.", " ft")
                       for k, v in (m.get("senses") or {}).items())
    traits = []
    for k, label in (("damage_vulnerabilities", "Vulnerable to"), ("damage_resistances", "Resists"), ("damage_immunities", "Immune to")):
        if m.get(k):
            traits.append(f"{label}: {', '.join(m[k])}.")
    ci = [c["name"] if isinstance(c, dict) else str(c) for c in m.get("condition_immunities") or []]
    if ci:
        traits.append(f"Can't be: {', '.join(ci).lower()}.")
    for a in m.get("special_abilities") or []:
        traits.append(f"{clean(a['name'])}: {clean(a['desc'])}")
    for a in m.get("reactions") or []:
        traits.append(f"Reaction, {clean(a['name'])}: {clean(a['desc'])}")
    for a in m.get("legendary_actions") or []:
        traits.append(f"Legendary action, {clean(a['name'])}: {clean(a['desc'])}")
    actions = [action_line(a) for a in m.get("actions") or []]
    abil = [m[k] for k in ("strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma")]
    cr = cr_text(m["challenge_rating"])
    return {"n": m["name"], "t": f"{m['size']} {typ}, {m.get('alignment', '')}".strip(", "), "type": m["type"].split()[-1].rstrip("s") if m["type"].startswith("swarm") else m["type"],
            "cr": cr, "ac": m["armor_class"], "hp": m["hit_points"], "hd": m.get("hit_dice", ""),
            "size": SIZES.get(m["size"], 1), "model": model_of(m["name"], m["type"]), "c": colour_of(m["name"], m["type"]),
            "st": {"speed": speed, "abil": abil, "skills": skills, "saves": saves, "senses": senses, "langs": m.get("languages") or "",
                   "cr": cr, "traits": "\n".join(traits), "actions": "\n".join(actions)}}


def spell(s):
    comp = ", ".join(s.get("components") or []) + (f" ({clean(s['material'])})" if s.get("material") else "")
    return {"n": s["name"], "lv": s["level"], "sch": s["school"]["name"], "time": s["casting_time"], "range": s["range"],
            "comp": comp, "dur": s["duration"], "conc": bool(s.get("concentration")), "rit": bool(s.get("ritual")),
            "cls": [c["name"] for c in s.get("classes") or []],
            "txt": "\n\n".join(clean(x) for x in s.get("desc") or []), "hl": "\n\n".join(clean(x) for x in s.get("higher_level") or [])}


def gear(e):
    cat = e.get("equipment_category")
    cat = cat if isinstance(cat, str) else (cat or {}).get("name", "")
    sub = e.get("category_range") or e.get("armor_category") and f"{e['armor_category']} armor" or e.get("gear_category") or e.get("tool_category") or e.get("vehicle_category") or ""
    sub = sub if isinstance(sub, str) else sub.get("name", "")
    bits = []
    if e.get("damage"):
        d = e["damage"]
        bits.append(f"Damage {d['damage_dice']} {d['damage_type']['name'].lower()}")
    if e.get("2h_damage"):
        bits.append(f"two-handed {e['2h_damage']['damage_dice']}")
    if e.get("range") and (e["range"].get("long") or e.get("weapon_range") == "Ranged"):
        bits.append(f"range {e['range']['normal']}/{e['range'].get('long') or e['range']['normal']} ft")
    if e.get("properties"):
        bits.append(", ".join(p["name"] for p in e["properties"]))
    if e.get("armor_class"):
        a = e["armor_class"]
        bits.append(f"AC {a['base']}" + (" + Dex" if a.get("dex_bonus") else "") + (f" (max {a['max_bonus']})" if a.get("max_bonus") else ""))
    if e.get("str_minimum"):
        bits.append(f"Str {e['str_minimum']} needed")
    if e.get("stealth_disadvantage"):
        bits.append("disadvantage on Stealth")
    if e.get("speed"):
        bits.append(f"speed {e['speed'].get('quantity')} {e['speed'].get('unit')}")
    if e.get("capacity"):
        bits.append(f"carries {e['capacity']}")
    cost = e.get("cost") or {}
    txt = " ".join(clean(x) for x in e.get("desc") or []) if isinstance(e.get("desc"), list) else clean(e.get("desc"))
    return {"n": e["name"], "cat": sub or cat, "cost": f"{cost.get('quantity')} {cost.get('unit')}" if cost else "",
            "wt": e.get("weight"), "info": "; ".join(bits), "txt": txt}


def magic_items():
    words = yaml.safe_load(open(os.path.join(OCF, "i18n", "en.yaml"), encoding="utf-8"))
    out = []
    folder = os.path.join(OCF, "content", "magic-items")
    for f in sorted(os.listdir(folder)):
        if not f.endswith(".yaml"):
            continue
        d = yaml.safe_load(open(os.path.join(folder, f), encoding="utf-8"))
        key = d["id"]
        name, desc = words.get(f"{key}.name"), words.get(f"{key}.description")
        if not name or not desc:
            continue
        fl = d.get("fields") or {}
        rar = fl.get("rarity", "")
        rar = rar if isinstance(rar, str) else "varies"
        cat = (fl.get("category") or d.get("appliesTo", {}).get("type") or ("weapon" if "weapon" in str(d.get("appliesTo")) else "")).replace("-", " ")
        txt = re.sub(r"\*([^*]+)\*", r"\1", desc).strip()
        if "{base}" in name:                              # "{base} +1" items are made from any weapon, armour...
            app = d.get("appliesTo") or {}
            w, ty = str(app.get("where", "")), str(app.get("type", ""))
            base = ("Ammunition" if "ammunition" in w else "Shield" if "== 'shield'" in w else "Sword" if "sword" in w
                    else "Armor" if ty == "armor" else "Weapon")
            name = "Oil of Sharpness" if "Oil of Sharpness" in name else name.replace("{base}", base)
            cat = cat or base.lower()
        out.append({"n": name, "rar": rar.replace("-", " "), "cat": cat, "att": bool(fl.get("attunement") or re.search(r"requires attunement", txt, re.I)), "txt": txt})
    return out


data = {
    "source": "System Reference Document 5.1 (SRD 5.1)", "license": "CC BY 4.0", "attribution": ATTRIBUTION,
    "monsters": sorted((monster(m) for m in load("monsters.json")), key=lambda x: x["n"]),
    "spells": sorted((spell(s) for s in load("spells.json")), key=lambda x: x["n"]),
    "conditions": [{"n": c["name"], "txt": EXHAUSTION if c["name"] == "Exhaustion" else "\n".join(re.sub(r"^-\s*", "", clean(x)) for x in c["desc"])}
                   for c in load("conditions.json")],
    "gear": sorted((gear(e) for e in load("equipment.json")), key=lambda x: x["n"]),
    "magic": magic_items(),
}
fix(data)
with open(OUT, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
print({k: len(v) for k, v in data.items() if isinstance(v, list)}, os.path.getsize(OUT) // 1024, "KB")
