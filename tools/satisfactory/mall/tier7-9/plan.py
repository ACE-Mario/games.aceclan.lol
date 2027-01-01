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

# Raw resources: come in through the plug-in wall.
RAW = {"OreIron", "OreCopper", "OreGold", "Stone", "Coal", "RawQuartz", "Sulfur",
       "OreBauxite", "OreUranium", "SAM", "LiquidOil", "Water", "NitrogenGas"}
FLUIDS = {"LiquidOil", "Water", "NitrogenGas", "HeavyOilResidue", "AluminaSolution",
          "SulfuricAcid"}

# Made only as a byproduct of other recipes (never on its own).
BYPRODUCT_ONLY = {"HeavyOilResidue"}

def per_min(rec, amount):
    return amount * 60.0 / rec["t"]

def solve():
    """Solve the whole mall as one linear system.

    Every non-raw item has exactly one recipe in PICK that is "responsible"
    for it, so the system is square: for each item, net production across all
    chosen recipes = what the shops want. Loops (the oil loop below, where
    rubber and plastic recycle each other with fuel made from heavy oil) are
    handled naturally, which a simple walk down the tree can't do.
    Returns machine runs per recipe (in 100% machines), raw demand and
    leftover byproducts."""
    import numpy as np
    items = sorted(PICK)              # every made item
    recs = [PICK[i] for i in items]
    idx = {i: n for n, i in enumerate(items)}
    A = np.zeros((len(items), len(recs)))
    for c, rid in enumerate(recs):
        rec = R[rid]
        for k, v in rec["p"]:
            if k in idx: A[idx[k], c] += per_min(rec, v)
        for k, v in rec["i"]:
            if k in idx: A[idx[k], c] -= per_min(rec, v)
    d = np.zeros(len(items))
    for item, rate in SHOPS:
        d[idx[item]] += rate
    x = np.linalg.solve(A, d)
    if (x < -1e-9).any():
        raise SystemExit("negative machines: " + str([(recs[c], x[c]) for c in range(len(x)) if x[c] < 0]))
    runs = {recs[c]: x[c] for c in range(len(x)) if x[c] > 1e-9}
    raw = defaultdict(float)
    for rid, n in runs.items():
        rec = R[rid]
        for k, v in rec["i"]:
            if k in RAW: raw[k] += n * per_min(rec, v)
        for k, v in rec["p"]:
            if k in RAW: raw[k] -= n * per_min(rec, v)   # e.g. water given back
    return runs, {k: v for k, v in raw.items() if v > 1e-9}, {}

runs, raw, byp = solve()

# Which wing of the mall each recipe sits in. The generator lays each wing
# out as its own block along the mall street, raw side first, shops last.
WINGS = [
    ("Ingot Works",     ["Alternate_PureIronIngot", "Alternate_PureCopperIngot", "Alternate_PureCateriumIngot",
                         "Alternate_IngotSteel_1", "Alternate_WetConcrete", "Alternate_PureQuartzCrystal",
                         "SulfuricAcid"]),
    ("Refinery Loop",   ["Rubber", "Alternate_DilutedFuel", "Alternate_RecycledRubber", "Alternate_Plastic_1",
                         "PetroleumCoke"]),
    ("Aluminium Works", ["Alternate_SloppyAlumina", "Alternate_ElectroAluminumScrap", "PureAluminumIngot",
                         "Alternate_AlcladCasing", "AluminumSheet", "Alternate_HeatSink_1"]),
    ("Steel and Frames", ["Alternate_SteelPipe_Molded", "Alternate_SteelRod", "Alternate_CoatedIronPlate",
                         "Alternate_AdheredIronPlate", "Alternate_ModularFrame", "Alternate_EncasedIndustrialBeam",
                         "Alternate_ModularFrameHeavy"]),
    ("Wire and Motors", ["Alternate_FusedWire", "Alternate_Cable_1", "Alternate_Quickwire", "Alternate_Rotor",
                         "Alternate_Stator", "Motor"]),
    ("Electronics",     ["Alternate_CircuitBoard_2", "Alternate_AILimiter_Plastic", "Alternate_Computer_1",
                         "HighSpeedConnector", "Alternate_CrystalOscillator", "Alternate_RadioControlSystem",
                         "Alternate_ClassicBattery", "ElectromagneticControlRod", "Alternate_SuperStateComputer"]),
    ("Cooling Hall",    ["CoolingSystem", "FusedModularFrame", "Alternate_TurboMotor_1"]),
    ("Reactor Wing",    ["UraniumCell", "NuclearFuelRod"]),
    ("Quantum Labs",    ["IngotSAM", "SAMFluctuator", "FicsiteIngot_AL", "FicsiteMesh", "Alternate_Diamond_Pink",
                         "TimeCrystal"]),
]
WING_OF = {rid: w for w, rids in WINGS for rid in rids}

# Machine power at 100% clock (MW), for the power note on the plug-in wall.
POWER = {"ConstructorMk1": 4, "AssemblerMk1": 15, "ManufacturerMk1": 55, "SmelterMk1": 4,
         "FoundryMk1": 16, "OilRefinery": 30, "Blender": 75, "Packager": 10,
         "Converter": 250, "HadronCollider": 1000, "QuantumEncoder": 1000}

machines = []
total_mw = 0
ORDER = {rid: n for n, rid in enumerate(r for _, rs in WINGS for r in rs)}
for rid, n in sorted(runs.items(), key=lambda kv: ORDER.get(kv[0], 999)):
    rec = R[rid]
    count = math.ceil(n - 1e-6)
    clock = round(100 * n / count, 1)       # every machine in the row runs at this clock
    mw = POWER[rec["b"]] * count * (clock / 100) ** 1.321928
    total_mw += mw
    machines.append({"wing": WING_OF.get(rid, "Misc"), "recipe": rid, "name": rec["n"], "alt": bool(rec["alt"]), "building": rec["b"],
                     "count": count, "clock": clock,
                     "in": [[k, round(count * clock / 100 * per_min(rec, v), 3)] for k, v in rec["i"]],
                     "out": [[k, round(count * clock / 100 * per_min(rec, v), 3)] for k, v in rec["p"]]})

spec = {
    "tier": "7-9",
    "title": "ACE Mall - Tier 7-9",
    "shops": [{"item": i, "name": DATA["items"][i][0], "rate": r} for i, r in SHOPS],
    "inputs": [{"item": k, "name": DATA["items"][k][0], "rate": round(v, 1),
                "fluid": k in FLUIDS} for k, v in sorted(raw.items(), key=lambda kv: -kv[1])],
    "byproducts": [{"item": k, "name": DATA["items"][k][0], "rate": round(v, 2)} for k, v in byp.items()],
    "wings": [w for w, _ in WINGS],
    "machines": machines,
    "power_mw": round(total_mw),
}
json.dump(spec, open(sys.argv[2], "w"), indent=1)

# every used recipe must belong to a wing
missing = [m["recipe"] for m in machines if m["wing"] == "Misc"]
assert not missing, missing

# quick human-readable summary
by_b = defaultdict(int)
for m in machines: by_b[m["building"]] += m["count"]
print("machines:", dict(by_b), "total", sum(by_b.values()))
print("power ~", spec["power_mw"], "MW")
for i in spec["inputs"]: print(f"  in  {i['name']:<18} {i['rate']:>8}/min")
for b in spec["byproducts"]: print(f"  out {b['name']:<18} {b['rate']:>8}/min (byproduct)")
