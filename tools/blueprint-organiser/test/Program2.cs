using System; using System.IO; using System.Linq; using AceBlueprints.Core;
static class T2 { public static void Run(string[] files) {
  foreach (var f in files) { var b = BlueprintInfo.Load(f);
    Console.WriteLine($"{b.Name}: v{b.SaveVersion} {b.SizeX}x{b.SizeY}x{b.SizeZ} parts={b.Parts.Count} err={b.Error} desc='{b.Description}' icon={b.IconID}");
    Console.WriteLine("  cost: " + string.Join(", ", b.Cost.Select(c => $"{c.Count} {Names.Pretty(c.Item)}")));
    Console.WriteLine("  machines: " + string.Join(", ", b.MachineCounts.Select(kv => $"{kv.Value}x {Names.Pretty(kv.Key)} [{Names.Kind(kv.Key)}]")));
    Console.WriteLine($"  splines: {b.SplinesFound} read / {b.SplineParts} spline parts, drawn: {b.Parts.Count(p => p.Spline != null)}");
    Console.WriteLine("  makes: " + string.Join(", ", b.MadeRecipes.Select(Names.Pretty)) + "  -> suggest " + Names.Suggest(b));
  } } }
