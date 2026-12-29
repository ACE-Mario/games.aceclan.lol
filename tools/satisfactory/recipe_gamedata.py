"""Builds satisfactory/recipe/data.json for the factory planner (map.aceclan.lol/recipe).

Usage: python tools/satisfactory/recipe_gamedata.py <SatisfactoryTools data1.0.json> satisfactory/recipe/data.json

Source: https://github.com/greeny/SatisfactoryTools data/data1.0.json (MIT). Only names and numbers are copied,
never the item pictures (those belong to Coffee Stain Studios and may not be reused).

Output shape (short keys keep the file small, the page reads it once):
  items:     { id: [name, isFluid 0/1, sinkPoints] }
  recipes:   { id: { n: name, alt: 0/1, t: seconds per cycle, b: building id,
                     i: [[item id, amount per cycle], ...], p: [[item id, amount], ...],
                     mw: average power in MW (only for machines whose power swings, like the Particle Accelerator),
                     gen: MW made (power plants only: they burn fuel and leave waste, see below) } }
  buildings: { id: [name, MW at 100%, [[item id, amount], ...] to build one] }
  resources: { id: about how much the whole map can give per minute }  (used to weigh how rare each resource is)
Fluid amounts are in cubic metres (m³), the same unit the game shows.
"""
import json, sys

d = json.load(open(sys.argv[1], encoding="utf-8"))


def short(cls, prefix):
    """Desc_IronPlate_C -> IronPlate, Recipe_Alternate_Wire_1_C -> Alternate_Wire_1."""
    if cls.endswith("_C"):
        cls = cls[:-2]
    return cls[len(prefix):] if cls.startswith(prefix) else cls


# Rough most-per-minute for each resource on the whole map with every node tapped by Mk.3 miners at 250 %
# (the numbers planners like SatisfactoryTools use for the 1.0 map). Water is endless, so it gets a huge number.
WORLD = {"OreIron": 92100, "OreCopper": 36900, "Stone": 69900, "Coal": 42300, "OreGold": 15000, "LiquidOil": 12600,
         "RawQuartz": 13500, "Sulfur": 10800, "OreBauxite": 12300, "OreUranium": 2100, "NitrogenGas": 12000,
         "SAM": 10200, "Water": 9007199254740991}

items = {}
for k, v in d["items"].items():
    items[short(k, "Desc_")] = [v["name"], 1 if v["liquid"] else 0, v.get("sinkPoints") or 0]

recipes = {}
for k, r in d["recipes"].items():
    if not r["inMachine"] or not r["producedIn"]:
        continue  # hand-only, workshop and building recipes don't belong in a factory plan
    rec = {"n": r["name"].replace("Alternate: ", ""), "alt": 1 if r["alternate"] else 0, "t": r["time"],
           "b": short(r["producedIn"][0], "Desc_"),
           "i": [[short(x["item"], "Desc_"), x["amount"]] for x in r["ingredients"]],
           "p": [[short(x["item"], "Desc_"), x["amount"]] for x in r["products"]]}
    if r.get("isVariablePower"):
        rec["mw"] = (r["minPower"] + r["maxPower"]) / 2
    recipes[short(k, "Recipe_")] = rec

# Nuclear Power Plants as "recipes": a fuel rod (plus cooling water) goes in, waste comes out, and the plant makes
# power instead of using it. Without these the planner can't make Plutonium Fuel Rods (they need Uranium Waste, which
# only a running plant gives) and has no way to show what to do with the waste. Burn time = fuel energy / plant MW;
# waste per rod is the game's 50 (uranium) and 10 (plutonium). Ficsonium rods leave no waste, so they need no entry.
WASTE = {"NuclearFuelRod": ("NuclearWaste", 50), "PlutoniumFuelRod": ("PlutoniumWaste", 10)}
for k, g in d.get("generators", {}).items():
    if "Nuclear" not in k:
        continue
    mw, water = g["powerProduction"], g["powerProduction"] * g["waterToPowerRatio"] * 60 / 1000   # m³ a minute
    for fuel_cls in g["fuel"]:
        fuel = short(fuel_cls, "Desc_")
        if fuel not in WASTE:
            continue
        secs = d["items"][fuel_cls]["energyValue"] / mw
        waste, n = WASTE[fuel]
        recipes["Power_" + fuel] = {"n": "Nuclear Power (" + items[fuel][0] + ")", "alt": 0, "t": secs,
                                    "b": short(k, "Desc_"), "i": [[fuel, 1], ["Water", water * secs / 60]],
                                    "p": [[waste, n]], "mw": 0, "gen": mw}

used = {r["b"] for r in recipes.values()}
buildings = {}
for k, b in d["buildings"].items():
    s = short(k, "Desc_")
    if s in used:
        buildings[s] = [b["name"], b.get("metadata", {}).get("powerConsumption", 0)]

# what it costs to build each machine (from the build gun recipes), for the plan's shopping list
cost = {}
for r in d["recipes"].values():
    if r.get("forBuilding") and r["products"]:
        b = short(r["products"][0]["item"], "Desc_")
        if b in buildings and b not in cost:
            cost[b] = [[short(x["item"], "Desc_"), x["amount"]] for x in r["ingredients"]]
for b in buildings:
    buildings[b].append(cost.get(b, []))

resources = {short(k, "Desc_"): WORLD.get(short(k, "Desc_"), 1000) for k in d["resources"]}

json.dump({"src": "Game data via SatisfactoryTools data1.0.json (MIT); names and numbers (c) Coffee Stain Studios",
           "items": items, "recipes": recipes, "buildings": buildings, "resources": resources},
          open(sys.argv[2], "w", encoding="utf-8"), separators=(",", ":"), ensure_ascii=False)
print(len(items), "items,", len(recipes), "recipes,", len(buildings), "buildings,", len(resources), "resources")
