"""
Tier 7-9 mall planner.

Works out, for every shop (a building part the mall stocks), how many of each
machine the mall needs, using one chosen recipe per item (the better
alternates), and which raw resources the plug-in wall has to bring in.

Usage:  python3 plan.py <satisfactory/recipe/data.json> <out spec.json>

The recipe data is the same file the recipe planner on map.aceclan.lol uses,
so names and rates always match the game version the site is built for.
"""
import json, math, sys
from collections import defaultdict

DATA = json.load(open(sys.argv[1]))
R = DATA["recipes"]

# ---------------------------------------------------------------- shops
# What the mall stocks and how fast (items per minute). Rates are picked so
# a storage container fills in a few hours of play: quick enough to keep up
# with building, small enough that the whole mall stays one blueprint.
SHOPS = [
    # Tier 7 parts
    ("AluminumCasing",            30),
    ("AluminumPlate",             20),   # Alclad Aluminum Sheet
    ("AluminumPlateReinforced",    6),   # Heat Sink
    ("ModularFrameLightweight",    2),   # Radio Control Unit
    ("Computer",                   4),
    ("ModularFrameHeavy",          3),
    ("Motor",                      6),
    ("Battery",                    6),
    ("SteelPlateReinforced",       6),   # Encased Industrial Beam
    # Tier 8 parts
    ("ComputerSuper",              1.5),
    ("CoolingSystem",              3),
    ("ModularFrameFused",          1.5),
    ("MotorLightweight",           1),   # Turbo Motor
    ("ElectromagneticControlRod",  3),
    ("NuclearFuelRod",             0.2),
    # Tier 9 parts
    ("SAMFluctuator",              3),
    ("FicsiteMesh",               15),   # Ficsite Trigon
    ("TimeCrystal",                3),
    # Everyday parts the Tier 7-9 buildings eat in bulk
    ("HighSpeedWire",             40),   # Quickwire
    ("Cable",                     40),
    ("Cement",                    40),   # Concrete
]

# ---------------------------------------------------------------- recipes
# One recipe per item. Alternates are chosen for fewer raw resources per
# part and shorter chains (no screws anywhere, water-based ingots, oil
# byproducts turned into Petroleum Coke instead of being sunk).
PICK = {
    # ores -> ingots: refinery "Pure" ingots get ~2x the ingots per ore
    "IronIngot":   "Alternate_PureIronIngot",
    "CopperIngot": "Alternate_PureCopperIngot",
    "GoldIngot":   "Alternate_PureCateriumIngot",
    "SteelIngot":  "Alternate_IngotSteel_1",          # Solid Steel Ingot
    # aluminium: Sloppy Alumina -> Electrode Scrap -> Pure Aluminum Ingot
    # (no silica or quartz needed, 1 bauxite per ingot)
    "AluminaSolution": "Alternate_SloppyAlumina",
    "AluminumScrap":   "Alternate_ElectroAluminumScrap",
    "AluminumIngot":   "PureAluminumIngot",
    "AluminumCasing":  "Alternate_AlcladCasing",
    "AluminumPlate":   "AluminumSheet",
    "AluminumPlateReinforced": "Alternate_HeatSink_1",  # Heat Exchanger
    # basic parts
    "IronPlate":   "Alternate_CoatedIronPlate",
    "IronPlateReinforced": "Alternate_AdheredIronPlate",
    "IronRod":     "Alternate_SteelRod",
    "Wire":        "Alternate_FusedWire",
    "Cable":       "Alternate_Cable_1",               # Insulated Cable
    "Cement":      "Alternate_WetConcrete",
    "SteelPipe":   "Alternate_SteelPipe_Molded",
    "CopperSheet": "Alternate_SteamedCopperSheet",
    "HighSpeedWire": "Alternate_Quickwire",           # Fused Quickwire
    "Rotor":       "Alternate_Rotor",                 # Steel Rotor
    "Stator":      "Alternate_Stator",                # Quickwire Stator
    "Motor":       "Motor",
    "ModularFrame": "Alternate_ModularFrame",         # Steeled Frame
    "ModularFrameHeavy": "Alternate_ModularFrameHeavy",  # Heavy Encased Frame
    "SteelPlateReinforced": "Alternate_EncasedIndustrialBeam",  # Encased Industrial Pipe
    # oil
    # The oil loop: crude oil only goes into Rubber (which also gives heavy
    # oil residue). Heavy oil -> Diluted Fuel (with water) -> Recycled Rubber
    # and Recycled Plastic. Roughly halves the crude oil a plain setup needs.
    "HeavyOilResidue": "Rubber",
    "LiquidFuel": "Alternate_DilutedFuel",
    "Rubber": "Alternate_RecycledRubber",
    "Plastic": "Alternate_Plastic_1",
    "PetroleumCoke": "PetroleumCoke",
    "SulfuricAcid": "SulfuricAcid",
    # electronics
    "CircuitBoard": "Alternate_CircuitBoard_2",          # Caterium Circuit Board (plastic + quickwire)
    "CircuitBoardHighSpeed": "Alternate_AILimiter_Plastic",
    "Computer": "Alternate_Computer_1",               # Caterium Computer
    "HighSpeedConnector": "HighSpeedConnector",
    "QuartzCrystal": "Alternate_PureQuartzCrystal",
    "CrystalOscillator": "Alternate_CrystalOscillator",   # Insulated
    "ModularFrameLightweight": "Alternate_RadioControlSystem",
    "Battery": "Alternate_ClassicBattery",
    "ElectromagneticControlRod": "ElectromagneticControlRod",
    "ComputerSuper": "Alternate_SuperStateComputer",
    "MotorLightweight": "Alternate_TurboMotor_1",     # Turbo Electric Motor
    "CoolingSystem": "CoolingSystem",
    "ModularFrameFused": "FusedModularFrame",
    "UraniumCell": "UraniumCell",
    "NuclearFuelRod": "NuclearFuelRod",
    # SAM
    "SAMIngot": "IngotSAM",
    "SAMFluctuator": "SAMFluctuator",
    "FicsiteIngot": "FicsiteIngot_AL",
    "FicsiteMesh": "FicsiteMesh",
    "Diamond": "Alternate_Diamond_Pink",
    "TimeCrystal": "TimeCrystal",
}

# Default ("standard") recipes only. A blueprint lists every recipe it uses
# and can't be placed until all of them are unlocked, so the mall is also
# written in a version that needs no alternates at all. Leftover solids
# (extra silica, petroleum coke made from spare heavy oil) go to an AWESOME
# Sink at the plug-in wall: "sink:<item>" is that sink, eating the surplus.
STD_PICK = {
    "IronIngot": "IngotIron", "CopperIngot": "IngotCopper", "GoldIngot": "IngotCaterium",
    "SteelIngot": "IngotSteel", "IronPlate": "IronPlate", "IronRod": "IronRod", "IronScrew": "Screw",
    "IronPlateReinforced": "IronPlateReinforced", "ModularFrame": "ModularFrame",
    "SteelPlate": "SteelBeam", "SteelPipe": "SteelPipe", "Cement": "Concrete", "Wire": "Wire",
    "Cable": "Cable", "CopperSheet": "CopperSheet", "HighSpeedWire": "Quickwire", "Rotor": "Rotor",
    "Stator": "Stator", "Motor": "Motor", "ModularFrameHeavy": "ModularFrameHeavy",
    "SteelPlateReinforced": "EncasedIndustrialBeam",
    "Plastic": "Plastic", "Rubber": "Rubber",
    "HeavyOilResidue": "PetroleumCoke",          # spare heavy oil -> coke ...
    "PetroleumCoke": "sink:PetroleumCoke",       # ... -> AWESOME Sink
    "CircuitBoard": "CircuitBoard", "CircuitBoardHighSpeed": "AILimiter", "Computer": "Computer",
    "HighSpeedConnector": "HighSpeedConnector", "QuartzCrystal": "QuartzCrystal",
    "CrystalOscillator": "CrystalOscillator",
    "AluminaSolution": "AluminaSolution", "AluminumScrap": "AluminumScrap",
    "AluminumIngot": "IngotAluminum", "Silica": "Silica",
    "AluminumCasing": "AluminumCasing", "AluminumPlate": "AluminumSheet",
    "AluminumPlateReinforced": "HeatSink", "ModularFrameLightweight": "RadioControlUnit",
    "Battery": "Battery", "SulfuricAcid": "SulfuricAcid",
    "ElectromagneticControlRod": "ElectromagneticControlRod", "ComputerSuper": "ComputerSuper",
    "MotorLightweight": "MotorTurbo", "CoolingSystem": "CoolingSystem",
    "ModularFrameFused": "FusedModularFrame", "UraniumCell": "UraniumCell",
    "NuclearFuelRod": "NuclearFuelRod", "SAMIngot": "IngotSAM", "SAMFluctuator": "SAMFluctuator",
    "FicsiteIngot": "FicsiteIngot_AL", "FicsiteMesh": "FicsiteMesh", "Diamond": "Diamond",
    "TimeCrystal": "TimeCrystal",
}

# Raw resources: come in through the plug-in wall.
RAW = {"OreIron", "OreCopper", "OreGold", "Stone", "Coal", "RawQuartz", "Sulfur",
       "OreBauxite", "OreUranium", "SAM", "LiquidOil", "Water", "NitrogenGas"}
FLUIDS = {"LiquidOil", "Water", "NitrogenGas", "HeavyOilResidue", "AluminaSolution",
          "SulfuricAcid"}

def per_min(rec, amount):
    return amount * 60.0 / rec["t"]

def recipe(rid):
    """The game recipe, or a made-up AWESOME Sink recipe for "sink:<item>"
    (takes 1 of the item per minute, gives nothing)."""
    if rid.startswith("sink:"):
        return {"n": "AWESOME Sink", "alt": 0, "t": 60.0, "b": "ResourceSink",
                "i": [[rid[5:], 1.0]], "p": []}
    return R[rid]

def solve(pick):
    """Solve the whole mall as one linear system.

    Every made item has exactly one recipe in `pick` that is "responsible"
    for it, so the system is square: for each item, net production across all
    chosen recipes = what the shops want. Loops (the alternates' oil loop,
    where rubber and plastic recycle each other with fuel made from heavy
    oil) are handled naturally, which a walk down the recipe tree can't do.
    If a byproduct already covers more than is needed (standard silica), the
    responsible recipe would come out negative: that item is switched to the
    sink and the system solved again.
    Returns {recipe: machines at 100%} and {raw item: per minute}."""
    import numpy as np
    pick = dict(pick)
    while True:
        items = sorted(pick)
        recs = [pick[i] for i in items]
        idx = {i: n for n, i in enumerate(items)}
        A = np.zeros((len(items), len(recs)))
        for c, rid in enumerate(recs):
            rec = recipe(rid)
            for k, v in rec["p"]:
                if k in idx: A[idx[k], c] += per_min(rec, v)
            for k, v in rec["i"]:
                if k in idx: A[idx[k], c] -= per_min(rec, v)
        d = np.zeros(len(items))
        for item, rate in SHOPS:
            d[idx[item]] += rate
        x = np.linalg.solve(A, d)
        neg = [items[c] for c in range(len(x)) if x[c] < -1e-9]
        if not neg:
            break
        for item in neg:
            if pick[item].startswith("sink:"):
                raise SystemExit(f"can't balance {item}")
            pick[item] = "sink:" + item
    runs = {recs[c]: x[c] for c in range(len(x)) if x[c] > 1e-9}
    raw = defaultdict(float)
    for rid, n in runs.items():
        rec = recipe(rid)
        for k, v in rec["i"]:
            if k in RAW: raw[k] += n * per_min(rec, v)
        for k, v in rec["p"]:
            if k in RAW: raw[k] -= n * per_min(rec, v)   # e.g. water given back to the main
    made_by = {item: rid for item, rid in pick.items()}
    return runs, {k: v for k, v in raw.items() if v > 1e-9}, made_by

# Which wing of the mall each made item sits in. The generator lays each
# wing out as its own block along the mall street, raw side first, shops
# last. Keyed by item (not recipe) so a standard and an alternate recipe for
# the same item land in the same spot.
WINGS = [
    ("Ingot Works",      ["IronIngot", "CopperIngot", "GoldIngot", "SteelIngot", "Cement", "QuartzCrystal",
                          "Silica", "SulfuricAcid"]),
    ("Refinery Loop",    ["HeavyOilResidue", "LiquidFuel", "Rubber", "Plastic", "PetroleumCoke"]),
    ("Aluminium Works",  ["AluminaSolution", "AluminumScrap", "AluminumIngot", "AluminumCasing",
                          "AluminumPlate", "AluminumPlateReinforced"]),
    ("Steel and Frames", ["SteelPipe", "SteelPlate", "IronRod", "IronScrew", "IronPlate", "IronPlateReinforced",
                          "ModularFrame", "SteelPlateReinforced", "ModularFrameHeavy"]),
    ("Wire and Motors",  ["Wire", "Cable", "CopperSheet", "HighSpeedWire", "Rotor", "Stator", "Motor"]),
    ("Electronics",      ["CircuitBoard", "CircuitBoardHighSpeed", "Computer", "HighSpeedConnector",
                          "CrystalOscillator", "ModularFrameLightweight", "Battery",
                          "ElectromagneticControlRod", "ComputerSuper"]),
    ("Cooling Hall",     ["CoolingSystem", "ModularFrameFused", "MotorLightweight"]),
    ("Reactor Wing",     ["UraniumCell", "NuclearFuelRod"]),
    ("Quantum Labs",     ["SAMIngot", "SAMFluctuator", "FicsiteIngot", "FicsiteMesh", "Diamond", "TimeCrystal"]),
]
WING_OF = {item: w for w, its in WINGS for item in its}
ITEM_ORDER = {item: n for n, item in enumerate(i for _, its in WINGS for i in its)}

# Machine power at 100% clock (MW), for the power note on the plug-in wall.
# Particle Accelerator / Converter / Quantum Encoder use variable power;
# these are their averages.
POWER = {"ConstructorMk1": 4, "AssemblerMk1": 15, "ManufacturerMk1": 55, "SmelterMk1": 4,
         "FoundryMk1": 16, "OilRefinery": 30, "Blender": 75, "Packager": 10,
         "Converter": 250, "HadronCollider": 1000, "QuantumEncoder": 1000, "ResourceSink": 30}

def build(pick):
    """One mode's machine rows, inputs and power: {item: row}, inputs, MW."""
    runs, raw, made_by = solve(pick)
    rows, mw = {}, 0.0
    for item, rid in made_by.items():
        if rid not in runs:
            continue
        rec, n = recipe(rid), runs[rid]
        count = math.ceil(n - 1e-6)
        clock = round(100 * n / count, 1)   # every machine in the row runs at this clock
        if rid.startswith("sink:"):         # the sink eats the surplus at any speed
            count, clock = 1, 100.0
        mw += POWER[rec["b"]] * count * (clock / 100) ** 1.321928
        f = n / count if not rid.startswith("sink:") else 1.0
        rows[item] = {"recipe": rid, "name": rec["n"], "building": rec["b"], "count": count, "clock": clock,
                      "in": [[k, round(n * per_min(rec, v), 3)] for k, v in rec["i"]],
                      "out": [[k, round(n * per_min(rec, v), 3)] for k, v in rec["p"]]}
    # lines = how many Mk6 belts (1200/min) or Mk2 pipes (600/min) that input needs
    inputs = [{"item": k, "name": DATA["items"][k][0], "rate": round(v, 1), "fluid": k in FLUIDS,
               "lines": math.ceil(v / (600 if k in FLUIDS else 1200) - 1e-9)}
              for k, v in sorted(raw.items(), key=lambda kv: -kv[1])]
    return rows, inputs, round(mw)

std_rows, std_in, std_mw = build(STD_PICK)
alt_rows, alt_in, alt_mw = build(PICK)

# Machine groups: one per made item. "standard" is the default-recipe row,
# "alt" the better-alternate row; either can be missing when that version of
# the mall doesn't need the item at all (e.g. screws only in standard).
groups = []
for item in sorted(set(std_rows) | set(alt_rows), key=lambda i: ITEM_ORDER.get(i, 999)):
    assert item in WING_OF, f"{item} has no wing"
    g = {"item": item, "name": DATA["items"][item][0], "wing": WING_OF[item]}
    if item in std_rows: g["standard"] = std_rows[item]
    if item in alt_rows: g["alt"] = alt_rows[item]
    groups.append(g)

# The alternates this version needs (so the plug-in wall sign can list them).
alts_used = sorted({r["name"] for r in alt_rows.values() if not r["recipe"].startswith("sink:") and R[r["recipe"]]["alt"]})

spec = {
    "tier": "7-9",
    "title": "ACE Mall - Tier 7-9",
    "belts": {"solid": "Mk6", "lift": "Mk6", "pipe": "Mk2"},
    "shops": [{"item": i, "name": DATA["items"][i][0], "rate": r} for i, r in SHOPS],
    "wings": [w for w, _ in WINGS],
    "groups": groups,
    "standard": {"inputs": std_in, "power_mw": std_mw},
    "alt": {"inputs": alt_in, "power_mw": alt_mw, "alternates_needed": alts_used},
}
json.dump(spec, open(sys.argv[2], "w"), indent=1)

# quick human-readable summary of both versions
for mode, rows, ins, mw in (("standard", std_rows, std_in, std_mw), ("alt", alt_rows, alt_in, alt_mw)):
    by_b = defaultdict(int)
    for r in rows.values(): by_b[r["building"]] += r["count"]
    sinks = [r["in"] for r in rows.values() if r["building"] == "ResourceSink"]
    print(f"== {mode}: sink gets {sinks}")
    print(f"== {mode}: {sum(by_b.values())} machines, ~{mw} MW", dict(by_b))
    for i in ins: print(f"  in  {i['name']:<18} {i['rate']:>8}/min  x{i['lines']}")
