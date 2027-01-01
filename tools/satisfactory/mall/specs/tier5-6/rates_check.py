"""Works out how many machines a mall spec needs.

Reads a tier spec (products per minute + which recipe makes each item) and the
SatisfactoryTools game data, then walks the recipe tree from the finished parts
down to raw resources. Byproducts (Heavy Oil Residue from plastic and rubber)
are counted against anything that uses them, so the coke refinery only gets
sized for what the plastic/rubber refineries don't already cover.

Usage: python3 solve.py <spec.json> <data1.0.json> [out.json]
"""
import json, math, sys
from collections import defaultdict

spec = json.load(open(sys.argv[1]))
data = json.load(open(sys.argv[2]))
I, R, B = data["items"], data["recipes"], data["buildings"]
by_name = {v["name"]: k for k, v in I.items()}

def per_min(recipe, entry):
    """Amount per minute at 100% clock. Fluids are stored in litres x1000."""
    f = 60.0 / recipe["time"]
    liquid = I[entry["item"]]["liquid"]
    return entry["amount"] * f * (0.001 if liquid else 1.0)

# need[item] = how much per minute the factory must make of it
need = defaultdict(float)
for item, rate in spec["products"].items():
    need[item] += rate

# Iterate until stable: every recipe's inputs become new needs, and its
# byproducts reduce whatever else asks for them.
made = defaultdict(float)   # how much each recipe line is sized for (key = item or item#2)

# Split items: [["recipe", "limiting byproduct"], "fallback recipe"]. Used for steel:
# Coke Steel runs on the petroleum coke we can make from the Heavy Oil Residue the
# plastic + rubber refineries give off; whatever steel is still missing comes from
# Solid Steel (iron ingot + coal). That keeps the residue loop from ever backing up.
splits = {k: v for k, v in spec["recipes"].items() if isinstance(v, list)}
recipe_of = {}
for k, v in spec["recipes"].items():
    if isinstance(v, list):
        recipe_of[k] = v[0][0]; recipe_of[k + "#2"] = v[1]
    else:
        recipe_of[k] = v
def item_of(key):
    return key.split("#")[0]
for _ in range(60):
    changed = False
    # demand from the current line sizes + final products
    demand = defaultdict(float)
    supply_bp = defaultdict(float)
    for item, rate in spec["products"].items():
        demand[item] += rate
    for item, amount in made.items():
        r = R[recipe_of[item]]
        main = next(p for p in r["products"] if I[p["item"]]["name"] == item_of(item))
        runs = amount / per_min(r, main)          # machines at 100%
        for ing in r["ingredients"]:
            demand[I[ing["item"]]["name"]] += runs * per_min(r, ing)
        for p in r["products"]:
            n = I[p["item"]]["name"]
            if n != item_of(item):
                supply_bp[n] += runs * per_min(r, p)
    targets = {}
    for item in list(demand):
        if item not in spec["recipes"]:
            continue
        want = max(0.0, demand[item] - supply_bp.get(item, 0.0))
        if item in splits:
            # how much of the preferred recipe the limiting input allows
            r = R[splits[item][0][0]]; lim = splits[item][0][1]
            main = next(p for p in r["products"] if I[p["item"]]["name"] == item)
            lim_in = next(i for i in r["ingredients"] if I[i["item"]]["name"] == lim)
            lim_chain = spec["recipes"][lim]            # e.g. coke from residue
            lr = R[lim_chain]
            src = lr["ingredients"][0]; src_name = I[src["item"]]["name"]
            lim_out = next(p for p in lr["products"] if I[p["item"]]["name"] == lim)
            avail = supply_bp.get(src_name, 0.0) / per_min(lr, src) * per_min(lr, lim_out)
            first = min(want, avail / per_min(r, lim_in) * per_min(r, main))
            targets[item] = first; targets[item + "#2"] = want - first
        else:
            targets[item] = want
    for item, want in targets.items():
        if abs(want - made.get(item, 0.0)) > 1e-9:
            made[item] = want
            changed = True
    if not changed:
        break

raw = {k: v - supply_bp.get(k, 0) for k, v in demand.items() if k not in spec["recipes"] and v - supply_bp.get(k, 0) > 1e-6}
# Byproducts nobody uses (or more than used) end up in the sink overflow.
spare = {k: v - demand.get(k, 0) for k, v in supply_bp.items() if v - demand.get(k, 0) > 1e-6}

lines = []
power = 0.0
for item, amount in sorted(made.items()):
    if amount < 1e-6:
        continue
    r = R[recipe_of[item]]
    main = next(p for p in r["products"] if I[p["item"]]["name"] == item_of(item))
    full = amount / per_min(r, main)
    count = max(1, math.ceil(full - 1e-9))
    clock = full / count
    bld = r["producedIn"][0]
    p = B[bld]["metadata"].get("powerConsumption", 0)
    power += count * p * clock ** 1.321929
    lines.append({
        "item": item_of(item), "recipe": recipe_of[item], "recipeName": r["name"],
        "building": bld, "buildingName": B[bld]["name"], "perMinute": round(amount, 4),
        "machines": count, "clock": round(clock, 6),
        "inputs": {I[i["item"]]["name"]: round(full * per_min(r, i) / count, 4) for i in r["ingredients"]},
        "outputs": {I[o["item"]]["name"]: round(full * per_min(r, o) / count, 4) for o in r["products"]},
    })

out = {"name": spec["name"], "lines": lines,
       "raw": {k: round(v, 3) for k, v in sorted(raw.items())},
       "spare": {k: round(v, 3) for k, v in spare.items()},
       "powerMW": round(power, 1),
       "machines": sum(l["machines"] for l in lines)}
if len(sys.argv) > 3:
    json.dump(out, open(sys.argv[3], "w"), indent=1)
for l in lines:
    print(f'{l["item"]:24} {l["machines"]:2} x {l["buildingName"]:12} @ {l["clock"]*100:6.1f}%  {l["recipeName"]}')
print("raw", out["raw"]); print("spare", out["spare"]); print("power", out["powerMW"], "MW", "machines", out["machines"])
