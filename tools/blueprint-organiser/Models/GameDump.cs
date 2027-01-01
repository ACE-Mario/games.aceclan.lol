using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Assets.Exports.Material;
using CUE4Parse.UE4.Assets.Exports.StaticMesh;
using Newtonsoft.Json;

namespace AceBlueprints.Models
{
    /// <summary>
    /// Research helper (run from the test tool: <c>dotnet run -- dump &lt;out folder&gt; Build_X_C ...</c>): writes what the game's
    /// own files say about paint, materials and building classes, so the viewer can copy how the game draws them.
    /// Everything goes to a local folder on this PC and is only read by a person; none of it is committed or uploaded.
    /// </summary>
    public static partial class GameModels
    {
        public static void Dump(string outDir, IEnumerable<string> classes)
        {
            string game = FindGame() ?? throw new InvalidOperationException("Satisfactory isn't installed");
            var p = Open(game, null);
            Directory.CreateDirectory(outDir);
            var js = new JsonSerializerSettings { Formatting = Formatting.Indented, ReferenceLoopHandling = ReferenceLoopHandling.Ignore, Error = (s, e) => e.ErrorContext.Handled = true };
            string Ser(object o, int max = 60000) { try { var s = JsonConvert.SerializeObject(o, js); return s.Length > max ? s.Substring(0, max) + "\n…cut" : s; } catch (Exception e) { return "!" + e.Message; } }

            // 1) every asset name that matters for building blueprints (names only)
            File.WriteAllLines(Path.Combine(outDir, "assets.txt"), assetByName.Where(kv =>
                kv.Key.StartsWith("Build_", StringComparison.OrdinalIgnoreCase) || kv.Key.StartsWith("Recipe_", StringComparison.OrdinalIgnoreCase) ||
                kv.Key.StartsWith("SwatchDesc", StringComparison.OrdinalIgnoreCase) || kv.Key.StartsWith("PaintFinishDesc", StringComparison.OrdinalIgnoreCase) ||
                kv.Key.StartsWith("PatternDesc", StringComparison.OrdinalIgnoreCase) || kv.Key.StartsWith("MaterialDesc", StringComparison.OrdinalIgnoreCase) ||
                kv.Key.StartsWith("SkinDesc", StringComparison.OrdinalIgnoreCase)).Select(kv => kv.Value).OrderBy(x => x));

            // 2) the default objects of every swatch / finish / pattern / material desc + the buildable subsystem (slot colours)
            using (var w = new StreamWriter(Path.Combine(outDir, "customization.txt")))
            {
                foreach (var kv in assetByName.Where(kv => kv.Key.StartsWith("SwatchDesc") || kv.Key.StartsWith("PaintFinishDesc") || kv.Key.StartsWith("MaterialDesc") || kv.Key == "BP_BuildableSubsystem" || kv.Key == "BP_GameState" || kv.Key.StartsWith("PatternDesc_Dotted")).OrderBy(kv => kv.Key))
                {
                    try
                    {
                        var ex = p.LoadPackage(kv.Value).GetExports().ToList();
                        var cdo = ex.FirstOrDefault(e => e.Name.StartsWith("Default__"));
                        w.WriteLine("===== " + kv.Value);
                        w.WriteLine(Ser(cdo?.Properties, 20000));
                    }
                    catch (Exception e) { w.WriteLine("===== " + kv.Value + " ! " + e.Message); }
                }
            }

            // 3) per building: its default object and every material its meshes use, with the parent chain
            var md = Path.Combine(outDir, "materials"); Directory.CreateDirectory(md);
            foreach (var cls in classes)
            {
                string asset = cls.EndsWith("_C") ? cls[..^2] : cls;
                using var w = new StreamWriter(Path.Combine(md, asset + ".txt"));
                if (!assetByName.TryGetValue(asset, out var path)) { w.WriteLine("no asset"); continue; }
                try
                {
                    var ex = p.LoadPackage(path).GetExports().ToList();
                    var cdo = ex.FirstOrDefault(e => e.Name == "Default__" + asset + "_C");
                    w.WriteLine("===== CDO " + path); w.WriteLine(Ser(cdo?.Properties, 30000));
                    var parts = new List<Part>();
                    CollectClass(p, path, asset, parts, 0);
                    var seen = new HashSet<string>();
                    foreach (var part in parts.Where(x => x.Mesh != null))
                    {
                        w.WriteLine($"===== mesh {part.Mesh.GetPathName()} from {part.From}");
                        foreach (var sm in part.Mesh.Materials ?? Array.Empty<CUE4Parse.UE4.Objects.UObject.FPackageIndex>())
                        {
                            UObject mo = null; try { if (sm != null && !sm.IsNull) sm.TryLoad(out mo); } catch { }
                            var chain = mo;
                            int d = 0;
                            while (chain != null && d++ < 8)
                            {
                                string key = chain.GetPathName();
                                w.WriteLine($"  material[{d}] {key} ({chain.ExportType})");
                                if (seen.Add(key))
                                {
                                    if (chain is UMaterialInterface mi)
                                    {
                                        var prm = new CMaterialParams2();
                                        try { mi.GetParams(prm, EMaterialDepth.AllLayers); } catch { }
                                        w.WriteLine("    textures: " + string.Join(", ", prm.Textures.Select(t => t.Key + "=" + (t.Value as UObject)?.GetPathName())));
                                        w.WriteLine("    colors: " + string.Join(", ", prm.Colors.Select(t => t.Key + "=" + t.Value)));
                                        w.WriteLine("    scalars: " + string.Join(", ", prm.Scalars.Select(t => t.Key + "=" + t.Value)));
                                        w.WriteLine("    switches: " + string.Join(", ", prm.Switches.Select(t => t.Key + "=" + t.Value)));
                                        w.WriteLine("    blend " + prm.BlendMode + " translucent " + prm.IsTranslucent);
                                    }
                                    if (d == 1) w.WriteLine(Ser(chain.Properties, 12000));
                                }
                                UObject next = null;
                                if (chain is UMaterialInstance inst && inst.Parent != null && !inst.Parent.IsNull) inst.Parent.TryLoad(out next);
                                chain = next;
                            }
                        }
                    }
                }
                catch (Exception e) { w.WriteLine("! " + e); }
            }
        }
    }
}
