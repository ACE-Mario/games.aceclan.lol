using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace AceBlueprints.Core
{
    public enum PartKind { Structure, Production, Extraction, Power, Logistics, Storage, Other }

    /// <summary>Readable names, building groups and rough footprints for Satisfactory class names.</summary>
    public static class Names
    {
        static readonly Dictionary<string, string> Fixed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["SmelterMk1"] = "Smelter", ["ConstructorMk1"] = "Constructor", ["AssemblerMk1"] = "Assembler",
            ["ManufacturerMk1"] = "Manufacturer", ["FoundryMk1"] = "Foundry", ["OilRefinery"] = "Refinery",
            ["Packager"] = "Packager", ["Blender"] = "Blender", ["HadronCollider"] = "Particle Accelerator",
            ["QuantumEncoder"] = "Quantum Encoder", ["Converter"] = "Converter",
            ["GeneratorCoal"] = "Coal-Powered Generator", ["GeneratorFuel"] = "Fuel-Powered Generator",
            ["GeneratorNuclear"] = "Nuclear Power Plant", ["GeneratorBiomass"] = "Biomass Burner",
            ["GeneratorBiomass_Automated"] = "Biomass Burner", ["GeneratorGeoThermal"] = "Geothermal Generator",
            ["AlienPowerBuilding"] = "Alien Power Augmenter",
            ["ConveyorAttachmentSplitter"] = "Splitter", ["ConveyorAttachmentMerger"] = "Merger",
            ["ConveyorAttachmentSplitterSmart"] = "Smart Splitter", ["ConveyorAttachmentSplitterProgrammable"] = "Programmable Splitter",
            ["ConveyorAttachmentMergerPriority"] = "Priority Merger",
            ["StorageContainerMk1"] = "Storage Container", ["StorageContainerMk2"] = "Industrial Storage Container",
            ["PipeStorageTank"] = "Fluid Buffer", ["IndustrialTank"] = "Industrial Fluid Buffer",
            ["WaterPump"] = "Water Extractor", ["OilPump"] = "Oil Extractor", ["FrackingExtractor"] = "Resource Well Extractor",
            ["FrackingSmasher"] = "Resource Well Pressurizer",
            ["TrainStation"] = "Train Station", ["TrainDockingStation"] = "Freight Platform", ["TrainDockingStationLiquid"] = "Fluid Freight Platform",
            ["TruckStation"] = "Truck Station", ["DroneStation"] = "Drone Port",
            // items whose class names differ from what the game shows
            ["Cement"] = "Concrete", ["SteelPlate"] = "Steel Beam", ["IronPlateReinforced"] = "Reinforced Iron Plate",
            ["IronScrew"] = "Screw", ["HighSpeedWire"] = "Quickwire", ["HighSpeedConnector"] = "High-Speed Connector",
            ["ModularFrameHeavy"] = "Heavy Modular Frame", ["ModularFrameFused"] = "Fused Modular Frame",
            ["ModularFrameLightweight"] = "Radio Control Unit", ["AluminumPlate"] = "Alclad Aluminum Sheet",
            ["AluminumPlateReinforced"] = "Heat Sink", ["CopperSheet"] = "Copper Sheet", ["QuartzCrystal"] = "Quartz Crystal",
            ["SpaceElevatorPart_1"] = "Smart Plating", ["SpaceElevatorPart_2"] = "Versatile Framework",
            ["SpaceElevatorPart_3"] = "Automated Wiring", ["SpaceElevatorPart_4"] = "Modular Engine",
            ["SpaceElevatorPart_5"] = "Adaptive Control Unit", ["SpaceElevatorPart_6"] = "Magnetic Field Generator",
            ["SpaceElevatorPart_7"] = "Assembly Director System", ["SpaceElevatorPart_8"] = "Thermal Propulsion Rocket",
            ["SpaceElevatorPart_9"] = "Nuclear Pasta", ["SpaceElevatorPart_10"] = "Biochemical Sculptor",
            ["SpaceElevatorPart_11"] = "Ballistic Warp Drive", ["SpaceElevatorPart_12"] = "AI Expansion Server",
            ["CircuitBoardHighSpeed"] = "AI Limiter", ["ComputerSuper"] = "Supercomputer", ["MotorLightweight"] = "Turbo Motor",
            ["CoolingSystem"] = "Cooling System", ["PetroleumCoke"] = "Petroleum Coke", ["LiquidFuel"] = "Fuel",
            ["SteelPlateReinforced"] = "Encased Industrial Beam", ["IngotIron"] = "Iron Ingot", ["IngotCopper"] = "Copper Ingot",
            ["IngotSteel"] = "Steel Ingot", ["IngotCaterium"] = "Caterium Ingot", ["IngotAluminum"] = "Aluminum Ingot",
            ["Rubber"] = "Rubber", ["Plastic"] = "Plastic", ["OreIron"] = "Iron Ore", ["OreCopper"] = "Copper Ore",
            ["OreGold"] = "Caterium Ore", ["GoldIngot"] = "Caterium Ingot", ["OreBauxite"] = "Bauxite", ["OreUranium"] = "Uranium",
            ["RawQuartz"] = "Raw Quartz", ["Stone"] = "Limestone", ["Sulfur"] = "Sulfur", ["CrystalOscillator"] = "Crystal Oscillator",
        };

        static readonly Regex Camel = new Regex(@"(?<=[a-z])(?=[A-Z0-9])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[0-9])(?=[A-Z])", RegexOptions.Compiled);

        /// <summary>"/Game/.../Desc_IronPlate.Desc_IronPlate_C" or "Build_SmelterMk1_C" -> "Iron Plate" / "Smelter".</summary>
        public static string Pretty(string cls)
        {
            if (string.IsNullOrEmpty(cls)) return "";
            string s = BlueprintInfo.ShortClass(cls);
            bool alt = false;
            foreach (var pre in new[] { "Build_", "Desc_", "BP_", "Recipe_", "Schematic_" })
                if (s.StartsWith(pre, StringComparison.OrdinalIgnoreCase)) { s = s.Substring(pre.Length); break; }
            if (s.EndsWith("_C")) s = s.Substring(0, s.Length - 2);
            if (s.StartsWith("Alternate_", StringComparison.OrdinalIgnoreCase)) { alt = true; s = s.Substring(10); }
            if (Fixed.TryGetValue(s, out var f)) return alt ? "Alt: " + f : f;
            s = Regex.Replace(s, @"Mk(\d)", " Mk.$1", RegexOptions.IgnoreCase);
            s = s.Replace('_', ' ');
            s = Camel.Replace(s, " ");
            s = Regex.Replace(s, @"\s+", " ").Trim();
            s = Regex.Replace(s, @"Mk\. (\d)", "Mk.$1");
            s = Regex.Replace(s, @"(\d)x (\d)", "$1x$2");
            s = Regex.Replace(s, @"\s0(\d)$", " $1");
            return alt ? "Alt: " + s : s;
        }

        public static PartKind Kind(string cls)
        {
            string c = cls ?? "";
            if (Has(c, "Foundation", "Wall", "Ramp", "Roof", "Pillar", "Beam", "Stair", "Walkway", "Catwalk", "Fence", "Railing", "Window", "Door", "Frame", "QuarterPipe", "Ladder", "Barrier", "Gate", "Sign", "Light", "Flood", "Wall_")) return PartKind.Structure;
            if (Has(c, "Generator", "PowerStorage", "PowerSwitch", "PowerPole", "PowerLine", "PowerTower", "Wire", "AlienPower", "PriorityPowerSwitch")) return PartKind.Power;
            if (Has(c, "Miner", "WaterPump", "OilPump", "Fracking")) return PartKind.Extraction;
            if (Has(c, "Smelter", "Constructor", "Assembler", "Manufacturer", "Foundry", "Refinery", "Packager", "Blender", "HadronCollider", "QuantumEncoder", "Converter")) return PartKind.Production;
            if (Has(c, "Storage", "Tank", "Container")) return PartKind.Storage;
            if (Has(c, "Conveyor", "Pipe", "Pipeline", "Valve", "Pump", "Train", "Rail", "Truck", "Drone", "Hypertube", "Lift", "Splitter", "Merger")) return PartKind.Logistics;
            return PartKind.Other;
        }
        static bool Has(string s, params string[] keys) => keys.Any(k => s.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0);

        /// <summary>Rough top-down size in metres (width along X, depth along Y) for the preview.</summary>
        public static (float W, float D) Footprint(string cls)
        {
            string c = cls ?? "";
            (string key, float w, float d)[] table =
            {
                ("SmelterMk1", 6, 9), ("ConstructorMk1", 8, 10), ("AssemblerMk1", 10, 15), ("ManufacturerMk1", 18, 20),
                ("FoundryMk1", 10, 9), ("OilRefinery", 10, 20), ("Packager", 8, 8), ("Blender", 18, 16),
                ("HadronCollider", 24, 38), ("QuantumEncoder", 22, 48), ("Converter", 16, 16),
                ("GeneratorCoal", 10, 26), ("GeneratorFuel", 20, 20), ("GeneratorNuclear", 36, 43), ("GeneratorBiomass", 8, 8),
                ("GeneratorGeoThermal", 20, 20), ("PowerStorage", 6, 6),
                ("MinerMk", 6, 14), ("WaterPump", 20, 20), ("OilPump", 8, 14), ("FrackingSmasher", 20, 20), ("FrackingExtractor", 4, 4),
                ("StorageContainerMk1", 5, 10), ("StorageContainerMk2", 6, 12), ("IndustrialTank", 12, 12), ("PipeStorageTank", 8, 8),
                ("TrainStation", 16, 32), ("TrainDockingStation", 16, 32), ("TruckStation", 18, 22), ("DroneStation", 24, 24),
                ("ConveyorAttachment", 4, 4), ("ConveyorLift", 2, 2), ("ConveyorPole", 1, 1), ("PipeSupport", 1, 1),
                ("PowerPole", 1, 1), ("PowerTower", 2, 2), ("PipelineJunction", 2, 2), ("PipelinePump", 2, 2),
                ("Foundation_8x", 8, 8), ("Foundation_Quarter", 8, 8), ("FoundationGlass", 8, 8), ("Foundation", 8, 8),
                ("Ramp", 8, 8), ("Roof", 8, 8), ("QuarterPipe", 8, 8), ("Walkway", 4, 4), ("Catwalk", 4, 4),
                ("Wall", 8, 0.5f), ("Fence", 8, 0.3f), ("Railing", 4, 0.3f), ("Pillar", 1, 1), ("Beam", 4, 0.5f), ("Stair", 4, 8),
            };
            foreach (var t in table) if (c.IndexOf(t.key, StringComparison.OrdinalIgnoreCase) >= 0) return (t.w, t.d);
            if (c.IndexOf("Half", StringComparison.OrdinalIgnoreCase) >= 0) return (8, 4);
            return (2, 2);
        }

        // ---------------- auto-sort ----------------

        static readonly (string Family, string[] Keys)[] Families =
        {
            ("Nuclear", new[] { "Uranium", "Plutonium", "Nuclear", "Ficsonium", "Encased Uranium", "Non-fissile" }),
            ("Quantum", new[] { "SAM", "Ficsite", "Dark Matter", "Time Crystal", "Diamond", "Excited Photonic", "Singularity", "Superposition", "Neural", "Quantum" }),
            ("Aluminum", new[] { "Aluminum", "Aluminium", "Bauxite", "Alumina", "Alclad", "Heat Sink", "Radio Control", "Battery" }),
            ("Oil", new[] { "Plastic", "Rubber", "Fuel", "Resin", "Petroleum", "Heavy Oil", "Polymer", "Packaged", "Turbofuel", "Rocket Fuel", "Fabric" }),
            ("Caterium", new[] { "Caterium", "Quickwire", "High-Speed", "AI Limiter" }),
            ("Quartz", new[] { "Quartz", "Silica", "Crystal Oscillator" }),
            ("Steel", new[] { "Steel", "Encased Industrial", "Versatile Framework", "Stator", "Motor" }),
            ("Copper", new[] { "Copper", "Wire", "Cable" }),
            ("Concrete", new[] { "Concrete", "Limestone" }),
            ("Coal", new[] { "Coal", "Compacted" }),
            ("Iron", new[] { "Iron", "Screw", "Reinforced", "Rotor", "Modular Frame", "Smart Plating" }),
            ("Computers", new[] { "Circuit", "Computer", "Supercomputer", "Adaptive Control" }),
        };

        /// <summary>Suggest a (category, sub-category) for a blueprint from what it makes and holds.</summary>
        public static (string Category, string Sub) Suggest(BlueprintInfo bp)
        {
            var kinds = bp.Parts.GroupBy(p => Kind(p.Class)).ToDictionary(g => g.Key, g => g.Count());
            int prod = kinds.GetValueOrDefault(PartKind.Production) + kinds.GetValueOrDefault(PartKind.Extraction);
            var products = bp.MadeRecipes.Select(Pretty).Select(p => p.StartsWith("Alt: ") ? p.Substring(5) : p).ToList();
            if (products.Count > 0 && prod > 0)
            {
                // the last stage usually names the product: pick the product the most families agree on
                foreach (var fam in Families)
                    foreach (var p in products)
                        if (fam.Keys.Any(k => p.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0))
                            return (fam.Family, MainProduct(products, fam.Keys));
                return ("Production", products[0]);
            }
            // machines with no recipe set yet: sort by the machine (e.g. Production > Refinery), not by its belts and pipes
            if (kinds.GetValueOrDefault(PartKind.Production) > 0) return ("Production", MostCommon(bp, PartKind.Production));
            if (kinds.GetValueOrDefault(PartKind.Power) > 0 && bp.Parts.Any(p => p.Class.Contains("Generator") || p.Class.Contains("PowerStorage"))) return ("Power", MostCommon(bp, PartKind.Power));
            if (kinds.GetValueOrDefault(PartKind.Extraction) > 0) return ("Mining", MostCommon(bp, PartKind.Extraction));
            if (kinds.GetValueOrDefault(PartKind.Storage) > 0) return ("Storage", MostCommon(bp, PartKind.Storage));
            int logi = kinds.GetValueOrDefault(PartKind.Logistics);
            if (bp.Parts.Any(p => p.Class.Contains("Train") || p.Class.Contains("Rail"))) return ("Logistics", "Trains");
            if (bp.Parts.Any(p => p.Class.Contains("Truck") || p.Class.Contains("Drone"))) return ("Logistics", "Vehicles");
            if (logi > kinds.GetValueOrDefault(PartKind.Structure)) return ("Logistics", bp.Parts.Any(p => p.Class.Contains("Pipe")) ? "Pipes" : "Belts");
            if (kinds.GetValueOrDefault(PartKind.Structure) > 0) return ("Building", MostCommon(bp, PartKind.Structure));
            return ("Other", "General");
        }

        static string MainProduct(List<string> products, string[] keys)
        {
            var match = products.Where(p => keys.Any(k => p.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0)).ToList();
            return match.Count > 0 ? match[match.Count - 1] : products[0];
        }

        static string MostCommon(BlueprintInfo bp, PartKind kind)
        {
            var top = bp.Parts.Where(p => Kind(p.Class) == kind).GroupBy(p => GroupName(p.Class)).OrderByDescending(g => g.Count()).FirstOrDefault();
            return top?.Key ?? "General";
        }

        static string GroupName(string cls)
        {
            var p = Pretty(cls);
            p = Regex.Replace(p, @"\s*Mk\.\d+$", "");
            p = Regex.Replace(p, @"\s*\d+x\d+.*$", "");
            if (p.StartsWith("Foundation")) return "Foundations";
            if (p.Contains("Wall")) return "Walls";
            return p;
        }
    }
}
