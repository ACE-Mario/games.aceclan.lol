"""ACE Tabletop treasure and shops: random loot by party level, and shop stock by town size.

Everything here is plain data in, plain data out, so other parts (the dungeon and town generators)
can use it too:

    roll(level, kind="hoard"|"pocket", rng=None) -> {"coins": {"gp": 12, ...}, "things": [thing, ...]}
    make_shop(kind, size, rng=None, name=None, keeper=None) -> shop dict (see below)
    COIN_CP, coins_cp(coins), coin_text(coins), price_text(cp)

A "thing" is {"name", "src" ("gem"|"art"|"magic"|"gear"), "value" (in copper), "rar", "att", "text"}.
Item stats and rules text come from srd_items.json: the System Reference Document 5.1 by Wizards of
the Coast, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), via 5e-bits/5e-database.
The treasure tables, gem and art lists, shop rules and names are our own.
"""
import json
import os
import random

_HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(_HERE, "srd_items.json"), encoding="utf-8") as _f:
    _DATA = json.load(_f)
GEAR = _DATA["gear"]
MAGIC = _DATA["magic"]
BY_NAME = {**{g["n"].lower(): g for g in GEAR}, **{m["n"].lower(): m for m in MAGIC}}

COIN_CP = {"pp": 1000, "gp": 100, "ep": 50, "sp": 10, "cp": 1}
COINS = ("pp", "gp", "ep", "sp", "cp")
RARITIES = ("common", "uncommon", "rare", "very rare", "legendary")
SHOP_KINDS = {"general": "General store", "smith": "Blacksmith and armourer", "alchemist": "Alchemist",
              "magic": "Magic shop", "stable": "Stable and wagons"}
TOWN_SIZES = ("hamlet", "village", "town", "city", "metropolis")


# ---- Money ----------------------------------------------------------------------------------
def coins_cp(coins):
    return sum(int((coins or {}).get(k) or 0) * v for k, v in COIN_CP.items())


def coin_text(coins):
    parts = [f'{int(coins[k]):,} {k}' for k in COINS if int((coins or {}).get(k) or 0) > 0]
    return " ".join(parts) or "no coins"


def price_text(cp):
    """1530 -> '15 gp 3 sp'. Prices are shown in gp/sp/cp like the rules do."""
    cp = int(cp)
    gp, rest = divmod(cp, 100)
    sp, cp = divmod(rest, 10)
    return " ".join(f"{v:,} {k}" for k, v in (("gp", gp), ("sp", sp), ("cp", cp)) if v) or "free"


def nice_price(cp):
    """Round a price to what a shopkeeper would ask."""
    cp = max(1, int(round(cp)))
    for over, step in ((100000, 1000), (10000, 500), (1000, 100), (100, 50)):
        if cp >= over:
            return int(round(cp / step) * step)
    return cp


def pay(purse, cost):
    """Take cost (copper) out of purse (a coin dict, changed in place), smallest coins first,
    giving change back in gp/sp/cp. Returns False (and changes nothing) if they can't afford it."""
    if coins_cp(purse) < cost:
        return False
    left = cost
    for k in ("cp", "sp", "ep", "gp", "pp"):
        if left <= 0:
            break
        have, val = int(purse.get(k) or 0), COIN_CP[k]
        use = min(have, -(-left // val))
        purse[k] = have - use
        left -= use * val
    change = -left                          # paid a bit over: change comes back
    for k in ("gp", "sp", "cp"):
        n, change = divmod(change, COIN_CP[k])
        purse[k] = int(purse.get(k) or 0) + n
    return True


# ---- Dice -----------------------------------------------------------------------------------
def _d(rng, n, sides, times=1):
    return sum(rng.randint(1, sides) for _ in range(n)) * times


def band(level):
    level = max(1, min(20, int(level or 1)))
    return 0 if level <= 4 else 1 if level <= 10 else 2 if level <= 16 else 3


# ---- Gems and art (our own lists) -----------------------------------------------------------
GEMS = {
    10: ["Chip of blue quartz", "Banded onyx bead", "Polished river agate", "Sliver of obsidian", "Rough garnet",
         "Malachite pebble", "Speckled jasper", "Smoky quartz shard", "Hematite stone", "Tiger's eye bead"],
    50: ["Moonstone", "Bloodstone", "Clear rock crystal", "Carnelian", "Chrysoprase", "Citrine",
         "Star rose quartz", "Zircon", "Onyx cameo blank", "Sardonyx"],
    100: ["Amber with a trapped beetle", "Amethyst", "Coral branch", "Jade", "Red spinel", "Pearl",
          "Tourmaline", "Chrysoberyl", "Garnet, deep red", "Jet"],
    500: ["Alexandrite", "Aquamarine", "Black pearl", "Blue spinel", "Golden topaz", "Peridot"],
    1000: ["Black opal", "Blue sapphire", "Emerald", "Fire opal", "Star ruby", "Yellow sapphire"],
    5000: ["Black sapphire", "Flawless diamond", "Jacinth", "Pigeon's blood ruby"],
}
ART = {
    25: ["Silver ewer", "Carved bone dice set", "Small gold bracelet", "Embroidered silk handkerchief",
         "Copper chalice with silver filigree", "Painted wooden icon", "Brass mug with jade inlay", "Cloth-of-gold scarf"],
    250: ["Gold ring set with bloodstones", "Carved ivory statuette", "Silver comb with moonstones",
          "Large gold bracelet", "Bronze crown", "Silk robe with gold embroidery", "Framed portrait of a forgotten noble",
          "Silver-plated longsword hilt (no blade)"],
    750: ["Silver chalice set with moonstones", "Gold music box", "Jeweled ivory drinking horn",
          "Obsidian statuette with gold inlay", "Painted gold war mask", "Fine tapestry of a royal hunt"],
    2500: ["Gold-and-sapphire pendant", "Jeweled gold crown", "Old masterpiece painting", "Platinum bracelet set with a sapphire",
           "Embroidered silk and velvet mantle set with moonstones", "Jeweled anklet"],
    7500: ["Jeweled platinum ring", "Gold cup set with emeralds", "Small mithral statuette of a dragon",
           "Jeweled gold egg", "Painted gold child's sarcophagus"],
}


def _gem(rng, value):
    return {"name": rng.choice(GEMS[value]), "src": "gem", "value": value * 100, "rar": "", "att": False,
            "text": f"A gemstone worth about {value:,} gp. Gems sell for their full value."}


def _art(rng, value):
    return {"name": rng.choice(ART[value]), "src": "art", "value": value * 100, "rar": "", "att": False,
            "text": f"An art object worth about {value:,} gp. Art sells for its full value."}


# ---- SRD items ------------------------------------------------------------------------------
MAGIC_BASE = {"common": 75, "uncommon": 300, "rare": 2500, "very rare": 20000, "legendary": 80000}   # SRD value ranges, mid-ish
CONSUMABLE = ("potion", "scroll")
_PLUS_BASE = {"Weapon, ": lambda g: g["cat"] == "weapon",
              "Armor, ": lambda g: g["cat"] == "armor" and g["sub"] != "Shield",
              "Ammunition, ": lambda g: g["sub"] == "ammunition"}


def magic_value(m, rng=None):
    if m["n"] == "Potion of Healing":
        return 5000                             # the SRD's own price for it
    cp = MAGIC_BASE[m["rar"]] * 100
    if m["cat"] in CONSUMABLE:
        cp //= 2
    if rng:
        cp *= rng.uniform(0.75, 1.3)
    return nice_price(cp)


def magic_thing(m, rng):
    name, text = m["n"], m["txt"]
    for pre, ok in _PLUS_BASE.items():        # "Weapon, +1" -> "Longsword, +1"
        if name.startswith(pre):
            base = rng.choice([g for g in GEAR if ok(g)])
            name = base["n"].split(" (")[0] + ", " + name[len(pre):]
            text = text + "\n\n" + base["n"] + ": " + base["txt"]
    return {"name": name[:40], "src": "magic", "value": magic_value(m, rng), "rar": m["rar"], "att": bool(m["att"]), "text": text}


def gear_thing(g):
    return {"name": g["n"][:40], "src": "gear", "value": g["cp"], "rar": "", "att": False, "text": g["txt"]}


def thing(name):
    """An SRD item by name (or None): what loot and shops hand out."""
    x = BY_NAME.get(str(name).lower())
    if not x:
        return None
    return gear_thing(x) if "cp" in x else {**magic_thing(x, random.Random(0)), "name": x["n"][:40], "value": magic_value(x)}


def _pick_rarity(rng, weights):
    r, tot = rng.random() * sum(weights.values()), 0
    for k, w in weights.items():
        tot += w
        if r < tot:
            return k
    return next(iter(weights))


def random_magic(rng, rarity, cats=None, skip_cats=()):
    pool = [m for m in MAGIC if m["rar"] == rarity and (not cats or m["cat"] in cats) and m["cat"] not in skip_cats]
    if not pool:
        pool = [m for m in MAGIC if m["rar"] == rarity] or MAGIC
    return magic_thing(rng.choice(pool), rng)


# ---- Loot tables (our own) ------------------------------------------------------------------
#  per band (levels 1-4, 5-10, 11-16, 17-20)
POCKET = [
    {"cp": (0.6, 4, 6, 1), "sp": (0.6, 3, 6, 1), "gp": (0.4, 1, 6, 1), "gem": (0.08, (10,)), "magic": (0.04, {"common": 1})},
    {"sp": (0.5, 4, 6, 10), "gp": (0.7, 2, 6, 10), "pp": (0.2, 1, 6, 1), "gem": (0.15, (50, 100)), "magic": (0.07, {"common": 2, "uncommon": 1})},
    {"gp": (0.8, 4, 6, 10), "pp": (0.4, 2, 6, 1), "gem": (0.2, (100, 500)), "magic": (0.1, {"uncommon": 2, "rare": 1})},
    {"gp": (0.8, 2, 6, 100), "pp": (0.5, 2, 6, 10), "gem": (0.25, (500, 1000)), "magic": (0.12, {"rare": 2, "very rare": 1})},
]
HOARD = [
    {"coins": {"cp": (6, 6, 10), "sp": (4, 6, 10), "gp": (2, 6, 10)}, "gems": (0.5, (2, 4), (10, 50)), "art": (0.35, (1, 4), (25,)),
     "magic": ((1, 3), {"common": 6, "uncommon": 4, "rare": 0.2}), "gear": (0.7, (1, 3))},
    {"coins": {"sp": (2, 6, 100), "gp": (6, 6, 10), "pp": (3, 6, 1)}, "gems": (0.55, (2, 6), (50, 100)), "art": (0.4, (2, 4), (25, 250)),
     "magic": ((1, 4), {"common": 2, "uncommon": 5, "rare": 2.5, "very rare": 0.4}), "gear": (0.5, (1, 2))},
    {"coins": {"gp": (4, 6, 100), "pp": (5, 6, 10)}, "gems": (0.6, (3, 6), (500, 1000)), "art": (0.45, (2, 4), (250, 750)),
     "magic": ((2, 5), {"uncommon": 2, "rare": 4.5, "very rare": 3, "legendary": 0.4}), "gear": (0.3, (1, 2))},
    {"coins": {"gp": (12, 6, 1000), "pp": (8, 6, 100)}, "gems": (0.65, (3, 6), (1000, 5000)), "art": (0.5, (2, 4), (2500, 7500)),
     "magic": ((3, 6), {"rare": 3, "very rare": 4.5, "legendary": 2.5}), "gear": (0.2, (1, 1))},
]
_LOOT_GEAR = [g for g in GEAR if g["cat"] in ("weapon", "armor") or g["sub"] in ("standard-gear", "kits", "arcane-foci") and g["cp"] >= 100]


def roll(level=1, kind="hoard", rng=None):
    """Random treasure for a party of this level. kind: "hoard" (a chest, a lair) or "pocket" (one monster's purse)."""
    rng = rng or random.Random()
    b = band(level)
    coins, things = {k: 0 for k in COINS}, []
    if kind == "pocket":
        t = POCKET[b]
        for k in COINS:
            if k in t and rng.random() < t[k][0]:
                coins[k] += _d(rng, t[k][1], t[k][2], t[k][3])
        if rng.random() < t["gem"][0]:
            things.append(_gem(rng, rng.choice(t["gem"][1])))
        if rng.random() < t["magic"][0]:
            things.append(random_magic(rng, _pick_rarity(rng, t["magic"][1])))
        if not any(coins.values()) and not things:
            k = next(k for k in ("cp", "sp", "gp", "pp") if k in t)
            coins[k] = _d(rng, 2, 6, t[k][3])       # never quite empty
    else:
        t = HOARD[b]
        for k, (n, s, x) in t["coins"].items():
            coins[k] += _d(rng, n, s, x)
        for key, make, src in (("gems", _gem, GEMS), ("art", _art, ART)):
            p, (lo, hi), values = t[key]
            if rng.random() < p:
                v = rng.choice(values)
                things += [make(rng, v) for _ in range(rng.randint(lo, hi))]
        (lo, hi), w = t["magic"]
        for _ in range(rng.randint(lo, hi)):
            things.append(random_magic(rng, _pick_rarity(rng, w)))
        p, (lo, hi) = t["gear"]
        if rng.random() < p:
            things += [gear_thing(rng.choice(_LOOT_GEAR)) for _ in range(rng.randint(lo, hi))]
    return {"coins": {k: v for k, v in coins.items() if v}, "things": _stack(things), "level": int(level or 1), "kind": kind}


def _stack(things):
    """Same gems in a pile become one line with a count."""
    out = {}
    for t in things:
        key = (t["name"], t["src"])
        if key in out:
            out[key]["qty"] += 1
        else:
            out[key] = {**t, "qty": 1}
    return list(out.values())


# ---- Shops ----------------------------------------------------------------------------------
SIZE = {   # share of the shop's list in stock, how many of each, price change, magic items (count range, rarity weights)
    "hamlet": {"share": 0.35, "qty": (1, 3), "mark": 1.15, "magic": (0, 1), "rar": {"common": 1}},
    "village": {"share": 0.55, "qty": (1, 5), "mark": 1.05, "magic": (1, 3), "rar": {"common": 3, "uncommon": 1}},
    "town": {"share": 0.8, "qty": (2, 8), "mark": 1.0, "magic": (3, 6), "rar": {"common": 3, "uncommon": 4, "rare": 0.6}},
    "city": {"share": 1.0, "qty": (3, 12), "mark": 1.0, "magic": (6, 10), "rar": {"common": 2, "uncommon": 5, "rare": 2.5, "very rare": 0.3}},
    "metropolis": {"share": 1.0, "qty": (5, 20), "mark": 1.05, "magic": (10, 16), "rar": {"common": 2, "uncommon": 5, "rare": 4, "very rare": 1.2, "legendary": 0.1}},
}
ALCH_GEAR = {"Acid (vial)", "Alchemist's fire (flask)", "Antitoxin (vial)", "Holy water (flask)", "Poison, basic (vial)",
             "Oil (flask)", "Perfume (vial)", "Vial", "Bottle, glass", "Healer's Kit", "Herbalism Kit", "Poisoner's Kit",
             "Alchemist's Supplies", "Component pouch", "Soap", "Block of incense"}
ALWAYS = {"general": {"Rations (1 day)", "Torch", "Rope, hempen (50 feet)", "Backpack", "Waterskin", "Bedroll", "Tinderbox"},
          "smith": {"Dagger", "Club", "Shield", "Leather Armor"}, "alchemist": {"Healer's Kit"},
          "stable": {"Animal Feed (1 day)", "Stabling (1 day)"}, "magic": set()}
CHEAP = 200     # things under 2 gp: a city never runs out


def _shop_gear(kind, size):
    return [g for g in _shop_gear_all(kind, size) if g["cp"] > 0]     # (a few SRD pack items have no price)


def _shop_gear_all(kind, size):
    big = size in ("city", "metropolis")
    if kind == "general":
        return [g for g in GEAR if g["cat"] in ("adventuring-gear", "tools") and g["n"] not in ALCH_GEAR]
    if kind == "smith":
        return [g for g in GEAR if g["cat"] in ("weapon", "armor") or g["sub"] == "ammunition" or g["n"] in ("Smith's Tools", "Whetstone")]
    if kind == "alchemist":
        return [g for g in GEAR if g["n"] in ALCH_GEAR]
    if kind == "stable":
        return [g for g in GEAR if g["cat"] == "mounts-and-vehicles" and (big or g["sub"] != "Waterborne Vehicles")
                and not (size == "hamlet" and g["cp"] > 10000)]
    return []


_FIRST = ["Brindle", "Copper", "Gilded", "Crooked", "Wandering", "Silver", "Rusty", "Sleeping", "Golden", "Lucky",
          "Old", "Merry", "Thrifty", "Three", "Iron", "Honest", "Lantern", "Green", "Salty", "Humble"]
_LAST = {"general": ["Satchel", "Pack", "Barrow", "Larder", "Lantern", "Hook", "Crate", "Pantry"],
         "smith": ["Anvil", "Hammer", "Forge", "Bellows", "Tongs", "Blade", "Hearth", "Shield"],
         "alchemist": ["Cauldron", "Phial", "Mortar", "Alembic", "Bottle", "Root", "Toad", "Kettle"],
         "magic": ["Wand", "Owl", "Star", "Lens", "Grimoire", "Comet", "Candle", "Key"],
         "stable": ["Horseshoe", "Saddle", "Bridle", "Mare", "Wagon Wheel", "Haybale", "Stallion", "Yoke"]}
_KEEPERS = ["Agatha Brindlemoss", "Torvin Ashhand", "Mirela Quell", "Old Hobb", "Sefa Danthorn", "Gorrik Stonebelly",
            "Pell Varrow", "Ysolde Marsh", "Duncan Firth", "Wenna Crake", "Ilyan Sorrel", "Bracken Tull",
            "Marta Kettleby", "Osric Vane", "Lissa Penhallow", "Kettle-Jon", "Dagny Holt", "Fennick Ober"]


def make_shop(kind="general", size="town", rng=None, name=None, keeper=None):
    """A shop with stock and prices for a settlement of this size.
    Returns {"name", "kind", "size", "keeper", "open": False, "stock": [{"id", "n", "cp", "qty", "rar", "src"}]}
    (qty -1 = plenty). The text of each line is looked up with thing(n) when it's bought."""
    rng = rng or random.Random()
    kind = kind if kind in SHOP_KINDS else "general"
    size = size if size in SIZE else "town"
    z = SIZE[size]
    stock = []
    for g in _shop_gear(kind, size):
        if g["n"] not in ALWAYS.get(kind, ()) and rng.random() > z["share"]:
            continue
        qty = -1 if (size in ("city", "metropolis") and g["cp"] < CHEAP) or "(1 day)" in g["n"] \
            else rng.randint(*z["qty"])
        if g["cat"] == "mounts-and-vehicles" and g["cp"] >= 5000 and qty > 0:
            qty = max(1, qty // 3)
        cp = g["cp"] if g["cp"] < 100 else nice_price(g["cp"] * z["mark"] * rng.uniform(0.92, 1.1))   # pennies stay as the SRD has them
        stock.append({"n": g["n"], "cp": cp, "qty": qty, "rar": "", "src": "gear"})
    lo, hi = z["magic"]
    if kind == "alchemist":
        pots = [m for m in MAGIC if m["cat"] == "potion" and m["n"] != "Potion of Poison"]
        heal = next(m for m in MAGIC if m["n"] == "Potion of Healing")
        stock.append({"n": heal["n"], "cp": nice_price(5000 * z["mark"]), "qty": -1 if size in ("city", "metropolis") else rng.randint(1, 4) + lo, "rar": "common", "src": "magic"})
        for _ in range(rng.randint(lo, hi)):
            r = _pick_rarity(rng, z["rar"])
            pool = [m for m in pots if m["rar"] == r and m is not heal] or [heal]
            m = rng.choice(pool)
            stock.append({"n": m["n"], "cp": magic_value(m, rng), "qty": rng.randint(1, 3), "rar": m["rar"], "src": "magic"})
    elif kind == "magic":
        n = rng.randint(lo + 1, hi + 2)
        scroll = [m for m in MAGIC if m["cat"] == "scroll"]
        for _ in range(n):
            r = _pick_rarity(rng, z["rar"])
            pool = [m for m in MAGIC if m["rar"] == r and m["cat"] != "potion"]
            if rng.random() < 0.25:
                pool = [m for m in scroll if m["rar"] == r] or pool
            m = rng.choice(pool)
            t = magic_thing(m, rng)
            stock.append({"n": t["name"], "base": m["n"], "cp": nice_price(t["value"] * z["mark"]), "qty": 1, "rar": m["rar"], "src": "magic"})
    elif kind in ("general", "smith") and size in ("town", "city", "metropolis"):
        if kind == "general":                         # a few scrolls or potions behind the counter
            for _ in range(rng.randint(0, 2)):
                m = rng.choice([m for m in MAGIC if m["cat"] in CONSUMABLE and m["rar"] == "common"])
                stock.append({"n": m["n"], "cp": magic_value(m, rng), "qty": rng.randint(1, 3), "rar": m["rar"], "src": "magic"})
        elif rng.random() < 0.5:                      # a +1 weapon or bit of armour in the back
            m = rng.choice([m for m in MAGIC if m["n"] in ("Weapon, +1", "Ammunition, +1", "Shield, +1")] or MAGIC)
            t = magic_thing(m, rng)
            stock.append({"n": t["name"], "base": m["n"], "cp": nice_price(t["value"]), "qty": 1, "rar": m["rar"], "src": "magic"})
    seen, out = set(), []
    for line_ in stock:                            # one line per thing
        if line_["n"] in seen:
            continue
        seen.add(line_["n"])
        out.append({"id": f"{len(out):x}{rng.randrange(16**6):06x}", **line_})
    order = {"gear": 0, "magic": 1}
    out.sort(key=lambda x: (order.get(x["src"], 2), RARITIES.index(x["rar"]) if x["rar"] in RARITIES else -1, x["cp"]))
    return {"name": (name or f'The {rng.choice(_FIRST)} {rng.choice(_LAST[kind])}')[:40], "kind": kind, "size": size,
            "keeper": (keeper or rng.choice(_KEEPERS))[:40], "open": False, "stock": out}


def line_text(line_):
    """The rules text for a shop line, from the SRD (magic +1 gear keeps its base item's text)."""
    x = BY_NAME.get(str(line_.get("base") or line_.get("n")).lower())
    if not x:
        return line_.get("txt", "")
    return x["txt"]
