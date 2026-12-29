using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace AceBlueprints.Core
{
    /// <summary>
    /// Game numbers the app needs without the 3D page: item names, machine recipes (what goes in), machine power and
    /// what each building costs to place. Read from two small JSON files built into the exe:
    ///   satisfactory/blueprints/game.json            (shared with the website; tools/satisfactory/blueprint_gamedata.py)
    ///   tools/blueprint-organiser/data/buildcosts.json (tools/satisfactory/blueprint_buildcosts.py)
    /// Both come from SatisfactoryTools' data1.0.json (MIT). Keys are class names without Desc_/Build_/Recipe_ and _C.
    /// </summary>
    public sealed class GameData
    {
        public static GameData Current;      // set once at start-up by the app (null = no data, features hide)

        readonly Dictionary<string, string> itemNames = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, List<string>> recipeInputs = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
        readonly Dictionary<string, double> power = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);   // MW at 100%; negative = makes power
        readonly Dictionary<string, List<(string Item, double Count)>> buildCost = new Dictionary<string, List<(string, double)>>(StringComparer.OrdinalIgnoreCase);

        public static GameData Load(Stream gameJson, Stream buildCostsJson)
        {
            var g = new GameData();
            using (var doc = JsonDocument.Parse(gameJson))
            {
                var root = doc.RootElement;
                foreach (var it in root.GetProperty("items").EnumerateObject())
                    g.itemNames[it.Name] = it.Value[0].GetString();
                foreach (var r in root.GetProperty("recipes").EnumerateObject())
                    g.recipeInputs[r.Name] = r.Value.GetProperty("i").EnumerateArray().Select(x => x[0].GetString()).ToList();
                foreach (var b in root.GetProperty("buildings").EnumerateObject())
                    if (b.Value.GetArrayLength() >= 2) g.power[b.Name] = b.Value[1].GetDouble();
            }
            if (buildCostsJson != null)
                using (var doc = JsonDocument.Parse(buildCostsJson))
                    foreach (var b in doc.RootElement.GetProperty("b").EnumerateObject())
                        g.buildCost[b.Name] = b.Value.EnumerateArray().Select(x => (x[0].GetString(), x[1].GetDouble())).ToList();
            return g;
        }

        /// <summary>Build_ConstructorMk1_C / Desc_IronPlate_C / Recipe_Motor_C / a full path -> ConstructorMk1 / IronPlate / Motor.</summary>
        public static string Key(string cls)
        {
            var s = BlueprintInfo.ShortClass(cls ?? "");
            if (s.EndsWith("_C")) s = s.Substring(0, s.Length - 2);
            foreach (var p in new[] { "Build_", "Desc_", "Recipe_", "BP_" }) if (s.StartsWith(p)) { s = s.Substring(p.Length); break; }
            return s;
        }

        public string ItemName(string item) => itemNames.TryGetValue(Key(item), out var n) ? n : Names.Pretty(item);

        /// <summary>Items fed into the machines' set recipes, minus what the blueprint makes itself (a rough "needs").</summary>
        public List<string> Needs(BlueprintInfo bp)
        {
            var made = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var ins = new List<string>();
            foreach (var r in bp.MadeRecipes)
            {
                string k = Key(r);
                if (recipeInputs.TryGetValue(k, out var l)) ins.AddRange(l);
            }
            // products are named after the recipe for plain recipes; good enough to drop the in-between items
            foreach (var r in bp.MadeRecipes) made.Add(Key(r).Replace("Alternate_", ""));
            return ins.Where(i => !made.Contains(i)).Distinct(StringComparer.OrdinalIgnoreCase).Select(ItemName).ToList();
        }

        /// <summary>Power at 100% clock: (used by machines, made by generators), MW.</summary>
        public (double Used, double Made) Power(BlueprintInfo bp)
        {
            double used = 0, made = 0;
            foreach (var p in bp.Parts)
                if (power.TryGetValue(Key(p.Class), out var mw)) { if (mw > 0) used += mw; else made -= mw; }
            return (used, made);
        }

        /// <summary>Belts, pipes, rails, tubes and power lines cost by length, so a fixed price list can't count them.</summary>
        public static bool CostsByLength(string cls) => BlueprintInfo.IsSplinePart(cls) || (cls ?? "").Contains("PowerLine", StringComparison.OrdinalIgnoreCase) || (cls ?? "").Contains("Wire", StringComparison.OrdinalIgnoreCase);

        public sealed class CostCheck
        {
            public Dictionary<string, double> Fixed = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);   // item key -> count, from fixed-size buildings
            public int ByLength, Unknown;          // parts left out (priced by length / not in the data, e.g. mods)
            public List<(string Item, double Stored, double AtLeast)> Short = new List<(string, double, double)>();  // stored cost lower than the buildings alone need
            public bool LooksStale => Short.Count > 0;
        }

        /// <summary>
        /// Work the cost out from the buildings with today's recipes and compare it with the cost the game stored in
        /// the file when the blueprint was saved. Only fixed-size buildings are priced (belts etc. go by length), so the
        /// worked-out cost is a floor: if the stored cost is below it, the stored number is out of date.
        /// </summary>
        public CostCheck Check(BlueprintInfo bp)
        {
            var c = new CostCheck();
            foreach (var p in bp.Parts)
            {
                if (CostsByLength(p.Class)) { c.ByLength++; continue; }
                if (!buildCost.TryGetValue(Key(p.Class), out var cost)) { c.Unknown++; continue; }
                foreach (var (item, n) in cost) c.Fixed[item] = c.Fixed.GetValueOrDefault(item) + n;
            }
            var stored = bp.Cost.GroupBy(x => Key(x.Item), StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => (double)g.Sum(x => x.Count), StringComparer.OrdinalIgnoreCase);
            foreach (var kv in c.Fixed)
            {
                double have = stored.GetValueOrDefault(kv.Key);
                if (have + 0.001 < kv.Value) c.Short.Add((ItemName(kv.Key), have, kv.Value));
            }
            return c;
        }
    }
}
