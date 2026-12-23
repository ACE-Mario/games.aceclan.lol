import json, sys
d = json.load(open(sys.argv[1]))
strip = lambda c: c[:-2] if c.endswith("_C") else c
items = {strip(k)[5:]: [v["name"], 1 if v["liquid"] else 0] for k, v in d["items"].items()}
recipes = {}
for k, r in d["recipes"].items():
    if not r["inMachine"]: continue
    recipes[strip(k)[7:]] = {"n": r["name"], "t": r["time"],
        "i": [[strip(x["item"])[5:], x["amount"]] for x in r["ingredients"]],
        "p": [[strip(x["item"])[5:], x["amount"]] for x in r["products"]],
        "b": [strip(b)[5:] for b in r["producedIn"]]}
bld = {}
for k, b in d["buildings"].items():
    m = b.get("metadata", {})
    bld[strip(k)[5:]] = [b["name"]] + ([m["powerConsumption"], m.get("powerConsumptionExponent", 1.6)] if m.get("powerConsumption") else [])
for k, g in d["generators"].items():
    c = strip(k)[5:]
    if c in bld: bld[c] = [bld[c][0], -g["powerProduction"], 1]
json.dump({"src": "Game data via SatisfactoryTools data1.0.json (MIT); names and numbers (c) Coffee Stain Studios",
           "items": items, "recipes": recipes, "buildings": bld}, open(sys.argv[2], "w"), separators=(",", ":"))
print(len(items), len(recipes), len(bld))
