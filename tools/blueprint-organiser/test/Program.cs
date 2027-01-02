using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using AceBlueprints.Core;
static class T {
  static int Main(string[] a) {
    if (a.Length > 0 && a[0].EndsWith(".sbp")) { T2.Run(a); return 0; }
    if (a.Length > 0 && a[0] == "models") return T4.Run(a);
    if (a.Length > 2 && a[0] == "dump") { AceBlueprints.Models.GameModels.Dump(a[1], a.Skip(2)); return 0; }
    if (a.Length > 0 && a[0] == "lib") return T3.Run().GetAwaiter().GetResult();
    if (a.Length > 2 && a[0] == "features") return T5.Run(a[1], a[2]);
    if (a.Length > 0 && a[0] == "splines") { foreach (var f in a.Skip(1)) { var s = SaveFile.Open(f); var l = BlueprintInfo.ScanSplines(s.Body, 0); Console.WriteLine($"{Path.GetFileName(f)}: {l.Count} splines, {l.Count(x => x != null)} read" + (l.FirstOrDefault(x => x != null) is float[] p ? $", first {p.Length / 9} pts: ({p[0]:0},{p[1]:0},{p[2]:0}) .. ({p[p.Length-9]:0},{p[p.Length-8]:0},{p[p.Length-7]:0}) tan ({p[6]:0},{p[7]:0},{p[8]:0})" : "")); } return 0; }
    int fails = 0;
    foreach (var f in a) {
      try {
        var s = SaveFile.Open(f);
        if (!s.HasCategories) { Console.WriteLine($"-- {Path.GetFileName(f)}: {s.Problem}"); continue; }
        var orig = (byte[])s.Body.Clone();
        var cats = s.ReadCategories();
        s.WriteCategories(cats);
        bool same = orig.SequenceEqual(s.Body);
        // change: new category with a blueprint moved into it, rename, reorder
        var all = cats.SelectMany(c => c.AllBlueprints).ToList();
        var nc = new BpCategory { Name = "ACE Test ✓", IconID = 5, MenuPriority = 0 };
        var sub = BpCategory.NewSub("Smelting");
        nc.Subs.Add(sub);
        if (all.Count > 0) { var bp = all[0]; foreach (var c in cats) foreach (var su in c.Subs) su.Blueprints.Remove(bp); sub.Blueprints.Add(bp); }
        cats.Insert(0, nc);
        s.WriteCategories(cats);
        var tmp = Path.Combine(Path.GetTempPath(), "t_" + Path.GetFileName(f));
        File.Copy(f, tmp, true);
        s.SaveTo(tmp);
        var back = SaveFile.Open(tmp);
        var bc = back.ReadCategories();
        bool ok = BpCategory.SameMenu(bc, cats) && bc[0].Name == "ACE Test ✓";
        // everything outside the menu must be untouched: compare body with the change cut out
        Console.WriteLine($"{(same && ok ? "OK  " : "FAIL")} {Path.GetFileName(f)} v{s.SaveVersion}: unchanged round trip identical={same}, edited reads back={ok}, cats {string.Join(" | ", bc.Select(c => c.Name + ":" + c.Subs.Sum(x => x.Blueprints.Count)))}");
        if (!(same && ok)) fails++;
        File.Delete(tmp);
      } catch (Exception e) { Console.WriteLine($"FAIL {Path.GetFileName(f)} {e}"); fails++; }
    }
    return fails;
  }
}
