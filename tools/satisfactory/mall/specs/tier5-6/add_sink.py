"""Adds the Heavy Oil Residue clean-up to the planned Tier 5-6 spec.

Plastic and Rubber refineries give off Heavy Oil Residue. If nothing uses it
the pipes fill and the refineries stop, so this adds:
  * a Petroleum Coke group (refineries, residue -> coke), no shop, and
  * an AWESOME Sink group that eats the coke.
The residue rate is read from the planned Plastic and Rubber groups, so it
stays right if the shop rates in tier5-6.targets.json change.

Run after plan.js:  python3 specs/tier5-6/add_sink.py specs/tier5-6.json
"""
import json, math, sys

path = sys.argv[1]
spec = json.load(open(path))
groups = [g for g in spec["groups"] if g["item"] not in ("Desc_PetroleumCoke_C", "ace:sink")]

# Heavy Oil Residue per minute (m3) at 100% clock, per machine.
RESIDUE = {"Recipe_Plastic_C": 10, "Recipe_Rubber_C": 20}
COKE_PER_RESIDUE = 3   # Petroleum Coke recipe: 40 m3 residue -> 120 coke a minute

coke, sink = {"item": "Desc_PetroleumCoke_C", "name": "Petroleum Coke", "shop": False}, {
    "item": "ace:sink", "name": "AWESOME Sink", "shop": False}
for variant in ("standard", "alt"):
    residue = sum(RESIDUE.get(g[variant]["recipe"], 0) * g[variant]["count"] * g[variant]["clock"]
                  for g in groups if g.get(variant))
    if residue < 1e-6:
        continue
    count = math.ceil(residue / 40 - 1e-9)
    coke[variant] = {"recipe": "Recipe_PetroleumCoke_C", "name": "Petroleum Coke",
                     "building": "Build_OilRefinery_C", "count": count,
                     "clock": round(residue / 40 / count, 4), "perMin": round(residue * COKE_PER_RESIDUE, 2), "toShop": 0}
    sink[variant] = {"building": "Build_ResourceSink_C", "count": 1,
                     "ins": [["Desc_PetroleumCoke_C", round(residue * COKE_PER_RESIDUE, 2)]]}
    print(f"{variant}: {residue:.1f} m3/min residue -> {count} coke refineries -> sink")
spec["groups"] = groups + [coke, sink]
json.dump(spec, open(path, "w"), indent=1)
