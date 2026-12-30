"""Builds satisfactory/admin/items.js: stack size + shelf (category) for every item the admin page can give.

The server's /api/admin/items only sends {name, path}, so the page can't know an item's stack size or what kind of
thing it is. This bakes both in from the same game data the factory planner uses (SatisfactoryTools data1.0.json, MIT;
names and numbers (c) Coffee Stain Studios), keyed by the class name at the end of the item's path
(".../Desc_IronPlate.Desc_IronPlate_C" -> "Desc_IronPlate_C").

Run again after a game update:
    curl -sSL -o /tmp/sf.json https://raw.githubusercontent.com/greeny/SatisfactoryTools/master/data/data1.0.json
    python3 tools/satisfactory/build_admin_items.py /tmp/sf.json
Items the file doesn't know (the server lists ~410, the data ~175) fall back to a shelf guessed from their path in
admin.js (shelfOf), with no stack size.
"""
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "satisfactory" / "admin" / "items.js"

# Space Elevator project parts (their own shelf, since people give them in sets for a phase)
ELEVATOR = {
    "Smart Plating", "Versatile Framework", "Automated Wiring", "Modular Engine", "Adaptive Control Unit",
    "Magnetic Field Generator", "Assembly Director System", "Thermal Propulsion Rocket", "Nuclear Pasta",
    "Biochemical Sculptor", "Ballistic Warp Drive", "AI Expansion Server",
}
AMMO = re.compile(r"Ammo|Cartridge|Rebar$|Rebar |Nobelisk$", re.I)       # "Iron Rebar", "Nobelisk", "Rifle Ammo"...
FUEL = re.compile(r"Fuel|Battery|Biomass|Biofuel|Fuel Rod|Turbofuel", re.I)


def main(src):
    d = json.load(open(src, encoding="utf-8"))
    items, recipes = d["items"], d["recipes"]
    raw = set(d["resources"])
    made_in = {}          # item class -> set of machines that make it
    workshop = set()      # made in the Equipment Workshop (tools, armour, ammo)
    for r in recipes.values():
        for p in r["products"]:
            made_in.setdefault(p["item"], set()).update(r["producedIn"])
            if r.get("inWorkshop"):
                workshop.add(p["item"])

    out = {}
    for cls, it in items.items():
        name, stack = it["name"], it["stackSize"]
        if it.get("liquid"):
            shelf = "fluid"                                  # can't be carried; packaged versions are normal items
        elif cls in raw:
            shelf = "raw"
        elif name in ELEVATOR:
            shelf = "elevator"
        elif AMMO.search(name) and stack > 1:
            shelf = "ammo"
        elif cls in workshop or stack == 1:
            shelf = "equip"
        elif FUEL.search(name):
            shelf = "fuel"
        elif name.endswith("Ingot"):                         # iron, copper, steel, aluminum, ficsite...
            shelf = "ingot"
        elif made_in.get(cls):
            shelf = "parts"
        else:
            shelf = "other"                                  # organic bits, collectibles, slugs, alien remains...
        out[cls] = [stack, shelf]

    body = ",\n".join(f'  "{k}": [{v[0]}, "{v[1]}"]' for k, v in sorted(out.items()))
    OUT.write_text(
        "// Stack size + shelf for each item, keyed by class name. Made by tools/satisfactory/build_admin_items.py\n"
        "// from SatisfactoryTools data1.0.json (MIT); names and numbers (c) Coffee Stain Studios. Don't edit by hand.\n"
        "// Shelves: raw, ingot, parts, elevator, fuel, equip, ammo, other, fluid.\n"
        f"window.AceItemInfo = {{\n{body}\n}};\n",
        encoding="utf-8",
    )
    print(f"{len(out)} items -> {OUT}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "/tmp/sf.json")
