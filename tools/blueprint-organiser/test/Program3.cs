using System; using System.IO; using System.Linq; using System.Threading.Tasks; using AceBlueprints.Core;
static class T3 { public static async Task<int> Run() {
  int fails = 0; void Check(bool ok, string what) { Console.WriteLine((ok ? "OK   " : "FAIL ") + what); if (!ok) fails++; }
  var c = new ShareClient { BaseUrl = "http://localhost:5077" };
  var bp = BlueprintInfo.Load("/tmp/samples/U1-1-Single-Container-2.sbp");
  var r = await c.Upload(bp, "Tester", "Storage, Test", "a note", false);
  Check(r.Ok, $"upload ok={r.Ok} err={r.Error} name={r.Name}");
  r = await c.Upload(bp, "Tester", "Storage", "", false);
  Check(!r.Ok && r.Status == 409, $"second upload conflicts: status {r.Status} err={r.Error}");
  r = await c.Upload(bp, "Tester", "Storage", "", true);
  Check(r.Ok, $"overwrite ok={r.Ok} {r.Error}");
  var list = await c.List();
  Check(list.Any(x => x.Name == bp.Name && x.By == "Tester"), "list has it: " + string.Join(";", list.Select(x => $"{x.Name}/{x.By}/{x.Tags}/{x.Modified}")));
  var dir = Path.Combine(Path.GetTempPath(), "dl_" + Guid.NewGuid().ToString("N")); 
  await c.Download(bp.Name, dir);
  Check(File.ReadAllBytes(Path.Combine(dir, bp.Name + ".sbp")).SequenceEqual(File.ReadAllBytes(bp.SbpPath)), "download matches sbp");
  Check(File.ReadAllBytes(Path.Combine(dir, bp.Name + ".sbpcfg")).SequenceEqual(File.ReadAllBytes(bp.CfgPath)), "download matches sbpcfg");
  Check(c.LinkFor("A b") == "http://localhost:5077/blueprints#bp=server:A%20b", "link " + c.LinkFor("A b"));
  // library jobs
  var src = Path.Combine(Path.GetTempPath(), "w1_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(src);
  foreach (var f in Directory.GetFiles("/tmp/samples", "*.sbp*")) File.Copy(f, Path.Combine(src, Path.GetFileName(f)));
  var bps = Library.LoadFolder(src);
  Check(bps.Count == 9 && bps.All(b => b.Error == null), $"load folder {bps.Count}");
  var dest = Path.Combine(Path.GetTempPath(), "w2_" + Guid.NewGuid().ToString("N"));
  Library.CopyTo(bps[0], dest, false); var n2 = Library.CopyTo(bps[0], dest, false);
  Check(n2.EndsWith("(2)") && File.Exists(Path.Combine(dest, n2 + ".sbpcfg")), "copy twice keeps both: " + n2);
  var one = BlueprintInfo.Load(Path.Combine(dest, n2 + ".sbp"));
  Library.Rename(one, "Renamed: bp*?");
  Check(File.Exists(Path.Combine(dest, "Renamed bp.sbp")) && File.Exists(Path.Combine(dest, "Renamed bp.sbpcfg")), "rename cleans name");
  var dups = Library.FindDuplicates(Library.LoadFolder(dest));
  Check(dups.Count == 1 && dups[0].Exact, $"duplicates found {dups.Count}");
  var allDups = Library.FindDuplicates(bps);
  Console.WriteLine("  sample dups: " + string.Join("; ", allDups.Select(d => $"{d.A.Name}~{d.B.Name} {d.Similarity:P0}{(d.Exact ? " exact" : "")}")));
  var zip = Library.Backup(new[] { "/tmp/samples/Dunarr-076.sav" }, "test", src);
  Check(File.Exists(zip), "backup " + zip);
  File.Delete(Path.Combine(src, bps[1].Name + ".sbp"));
  Library.Restore(zip, true, false, src);
  Check(File.Exists(Path.Combine(src, bps[1].Name + ".sbp")), "restore puts deleted file back");
  var del = Library.Delete(BlueprintInfo.Load(Path.Combine(dest, "Renamed bp.sbp")));
  Check(File.Exists(Path.Combine(del, "Renamed bp.sbp")) && !File.Exists(Path.Combine(dest, "Renamed bp.sbp")), "delete moves to bin");
  return fails;
} }
