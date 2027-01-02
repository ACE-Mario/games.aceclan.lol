"""
Turns tier7-9/spec.json (from plan.py) into the mall generator's spec format
(the file build.js reads, see tools/satisfactory/mall/README.md).

Usage: python3 to_build_spec.py spec.json <mall data/recipes.json> <out tier7-9.json>

Why not the generator's own plan.js? Tier 7-9 has a recipe loop (the
alternates' rubber/plastic/diluted-fuel loop) and byproducts that must be
used up (heavy oil, silica, sulfuric acid, water), which plan.js's walk down
the recipe tree doesn't handle. plan.py solves it as one linear system, so
this script only renames things into the generator's ids.

Extra fields the generator may use:
  group.fluid        the item is a liquid or gas (goes in a fluid buffer, not a box)
  <variant>.mainOut  the output that group exists for. Usually the group's
                     own item, but e.g. heavy oil residue in the alternates
                     is made by the plain Rubber recipe (rubber is its other
                     output), so its group says which output is "its" one.
  <variant>.outs / .ins   per-minute flows for the whole group, game ids.
"""
import json, sys

spec = json.load(open(sys.argv[1]))
RD = json.load(open(sys.argv[2]))
RECIPES, ITEMS = RD["recipes"], RD["items"]

def item_id(i): return "Desc_%s_C" % i

def is_fluid(i):
    return ITEMS[item_id(i)]["form"] not in ("solid", "RF_SOLID")

def block(item, row):
    """One variant's machine row in the generator's shape."""
    if row["recipe"].startswith("sink:"):
        recipe, building = None, "Build_ResourceSink_C"
    else:
        recipe = "Recipe_%s_C" % row["recipe"]
        assert recipe in RECIPES, recipe
        building = RECIPES[recipe]["machine"].replace("Desc_", "Build_")
    # what the shop box gets: the shop's own rate (the rest feeds other groups)
    to_shop = next((s["rate"] for s in spec["shops"] if s["item"] == item), 0)
    return {
        "recipe": recipe, "name": row["name"], "building": building,
        "count": row["count"], "clock": round(row["clock"] / 100, 4),
        "mainOut": item_id(item) if recipe else None,
        "toShop": to_shop,
        "ins": [[item_id(k), v] for k, v in row["in"]],
        "outs": [[item_id(k), v] for k, v in row["out"]],
    }

groups = []
for g in spec["groups"]:
    out = {"item": item_id(g["item"]), "name": g["name"], "wing": g["wing"], "shop": True,
           "fluid": is_fluid(g["item"])}
    for v in ("standard", "alt"):
        if v in g: out[v] = block(g["item"], g[v])
    groups.append(out)

def inputs():
    """Inputs for both variants; rate = the bigger of the two (the wall is built once)."""
    by = {}
    for v in ("standard", "alt"):
        for i in spec[v]["inputs"]:
            e = by.setdefault(i["item"], {"item": item_id(i["item"]), "name": i["name"], "fluid": i["fluid"],
                                          "rate": 0, "lines": 0, "perVariant": {}})
            e["perVariant"][v] = i["rate"]
            e["rate"] = max(e["rate"], i["rate"]); e["lines"] = max(e["lines"], i["lines"])
    return sorted(by.values(), key=lambda e: -e["rate"])

build = {
    "name": "ACE Mall T7-9",
    "description": "Tier 7-9 parts mall: plug in the 13 raw resources on the plug-in wall, walk the street and "
                   "grab Supercomputers, Turbo Motors, Fused Frames, Ficsite Trigons, Time Crystals and more.",
    "tiers": {"belt": 6, "lift": 6, "input": 6, "pipe": 2},
    "streetLength": 16000,
    "wings": spec["wings"],
    "inputs": inputs(),
    "groups": groups,
    "standardPower": spec["standard"]["power_mw"],
    "altPower": spec["alt"]["power_mw"],
    "alternatesNeeded": spec["alt"]["alternates_needed"],
}
json.dump(build, open(sys.argv[3], "w"), indent=1)
print(len(groups), "groups,", len(build["inputs"]), "inputs")
