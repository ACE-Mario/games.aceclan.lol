using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using AceBlueprints.Core;
using AceBlueprints.Models;
// models <Build_X_C ...>        export these classes
// models --all-from <folder>    every class used in the .sbp files under folder
// models --fresh ...            delete those classes from the cache first
static class T4 {
  public static int Run(string[] a) {
    var args = a.Skip(1).ToList();
    if (args.Count == 2 && args[0] == "--parts") { var b = BlueprintInfo.Load(args[1]); Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(b.Parts.Select(p => new { c = p.Class, x = p.X, y = p.Y, z = p.Z, yaw = p.Yaw }))); return 0; }
    bool fresh = args.Remove("--fresh");
    var classes = new List<string>();
    for (int i = 0; i < args.Count; i++) {
      if (args[i] == "--all-from" && i + 1 < args.Count) {
        foreach (var f in Directory.GetFiles(args[++i], "*.sbp", SearchOption.AllDirectories)) {
          try { var b = BlueprintInfo.Load(f); classes.AddRange(b.Parts.Select(p => p.Class)); } catch (Exception e) { Console.WriteLine($"skip {Path.GetFileName(f)}: {e.Message}"); }
        }
      } else classes.Add(args[i]);
    }
    classes = classes.Where(c => c != null && c.StartsWith("Build_")).Distinct().OrderBy(c => c).ToList();
    string game = GameModels.FindGame();
    Console.WriteLine($"game: {game ?? "(not found)"}  build {(game != null ? GameModels.GameBuild(game) : "-")}  oodle: {GameModels.FindOodle(game) ?? "(not found)"}");
    Console.WriteLine($"cache: {GameModels.CacheRoot}  classes asked: {classes.Count}");
    if (game == null) return 1;
    if (fresh) {
      string d = Path.Combine(GameModels.CacheRoot, GameModels.GameBuild(game));
      foreach (var c in classes) { try { File.Delete(Path.Combine(d, c + ".glb")); } catch { } }
      try { File.Delete(Path.Combine(d, "manifest.json")); } catch { }
    }
    var sw = Stopwatch.StartNew();
    string last = null;
    var dir = GameModels.EnsureAsync(classes, new Progress<string>(s => { if (s != last) { last = s; } }), default).GetAwaiter().GetResult();
    sw.Stop();
    var man = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(Path.Combine(dir, "manifest.json")));
    var have = man["classes"].AsObject().Select(kv => kv.Key).ToHashSet();
    var miss = man["missing"].AsArray().Select(x => x.ToString()).ToHashSet();
    long bytes = Directory.GetFiles(dir, "*.glb").Sum(f => new FileInfo(f).Length);
    Console.WriteLine($"done in {sw.Elapsed.TotalSeconds:0.0} s -> {dir}");
    Console.WriteLine($"exported {classes.Count(have.Contains)}, missed {classes.Count(miss.Contains)} of {classes.Count}; cache {Directory.GetFiles(dir, "*.glb").Length} files, {bytes / 1048576.0:0.0} MB");
    foreach (var c in classes.Where(miss.Contains)) Console.WriteLine("  missing " + c);
    return 0;
  }
}
