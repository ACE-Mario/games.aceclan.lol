"""Build tools/blueprint-organiser/data/buildcosts.json: what each building costs to place.

Used by the ACE Blueprint Organiser's cost check (Core/GameData.cs): it adds up the cost of every fixed-size
building in a blueprint and compares that with the cost the game stored in the .sbp when it was saved.

Usage: python blueprint_buildcosts.py <SatisfactoryTools data1.0.json> <out.json>
Source: https://github.com/greeny/SatisfactoryTools data/data1.0.json (MIT). Names and numbers (c) Coffee Stain Studios.
Output: {"src": "...", "b": {"ConstructorMk1": [["IronPlateReinforced", 2], ["Cable", 8]], ...}}
Keys are class names without the Desc_/Build_ prefix and _C suffix, like the rest of game.json.
"""
import json, sys

d = json.load(open(sys.argv[1], encoding="utf-8"))

def short(cls, prefix):
    # Desc_ConstructorMk1_C -> ConstructorMk1
    if cls.endswith("_C"): cls = cls[:-2]
    return cls[len(prefix):] if cls.startswith(prefix) else cls

costs = {}
for r in d["recipes"].values():
    if not r.get("forBuilding"): continue
    for p in r["products"]:
        key = short(p["item"], "Desc_")
        # first recipe wins: the plain one comes before any alternate building recipe in the data
        costs.setdefault(key, [[short(x["item"], "Desc_"), x["amount"]] for x in r["ingredients"]])

json.dump({"src": "Game data via SatisfactoryTools data1.0.json (MIT); names and numbers (c) Coffee Stain Studios", "b": costs},
          open(sys.argv[2], "w", encoding="utf-8"), separators=(",", ":"), sort_keys=True)
print(len(costs), "buildings")
