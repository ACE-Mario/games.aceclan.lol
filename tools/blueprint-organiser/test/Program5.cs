using System; using System.Collections.Generic; using System.IO; using System.IO.Compression; using System.Linq; using AceBlueprints.Core;
/// <summary>
/// Checks for the Dec 29 features (no Windows needed): .sbpcfg writer, designer Mk, cost check, search words,
/// sort rules, versions + kept copies, undo history, Deleted restore, world backups and pruning.
/// Run: dotnet run -c Release -- features <folder with sample .sbp/.sbpcfg files> <repo root>
/// </summary>
static class T5 {
  static int fails;
  static void Check(bool ok, string what) { Console.WriteLine((ok ? "OK   " : "FAIL ") + what); if (!ok) fails++; }
  public static int Run(string samples, string repo) {
    // 1. .sbpcfg: same values = same bytes; new values read back; everything after the colour kept
    foreach (var cfg in Directory.GetFiles(samples, "*.sbpcfg")) {
      var bytes = File.ReadAllBytes(cfg);
      var b = BlueprintInfo.Load(Path.ChangeExtension(cfg, ".sbp"));
      var same = BlueprintInfo.EditCfg(bytes, b.Description, b.R, b.G, b.B, b.A);
      Check(same.SequenceEqual(bytes), $"cfg unchanged edit is byte-identical: {Path.GetFileName(cfg)}");
      var tmp = Path.Combine(Path.GetTempPath(), "cfg_" + Guid.NewGuid().ToString("N"));
      Directory.CreateDirectory(tmp);
      var sbp = Path.Combine(tmp, "x.sbp"); File.Copy(Path.ChangeExtension(cfg, ".sbp"), sbp); File.WriteAllBytes(Path.Combine(tmp, "x.sbpcfg"), bytes);
      var x = BlueprintInfo.Load(sbp);
      x.SaveCfg("Ünïcode description ✓\nline two", 0.25f, 0.5f, 0.75f, 1f);
      var y = BlueprintInfo.Load(sbp);
      int oldTail = bytes.Length - TailStart(bytes), newTail = File.ReadAllBytes(y.CfgPath).Length - TailStart(File.ReadAllBytes(y.CfgPath));
      bool tailSame = bytes.Skip(TailStart(bytes)).SequenceEqual(File.ReadAllBytes(y.CfgPath).Skip(TailStart(File.ReadAllBytes(y.CfgPath))));
      Check(y.Description == "Ünïcode description ✓\nline two" && Math.Abs(y.G - 0.5f) < 1e-6 && y.IconID == b.IconID && tailSame && y.Error == null,
        $"cfg edit reads back (desc, colour, icon {y.IconID}, {newTail}-byte tail kept={tailSame}): {Path.GetFileName(cfg)}");
      Directory.Delete(tmp, true);
    }
    var fresh = BlueprintInfo.EditCfg(null, "new", 1, 0, 0, 1);
    Check(fresh.Length == 4 + 8 + 4 + 16, "cfg made from nothing is a version 0 file");

    // 2. designer Mk
    var mk2 = BlueprintInfo.Load(Path.Combine(samples, "release-storage-mk2-blueprintmk2.sbp"));
    var mk1 = BlueprintInfo.Load(Path.Combine(samples, "release-storage-mk1.sbp"));
    Check(mk2.DesignerMk == 2 && mk1.DesignerMk == 1, $"designer Mk: {mk2.SizeX}x{mk2.SizeY}x{mk2.SizeZ} -> Mk.{mk2.DesignerMk}, {mk1.SizeX} -> Mk.{mk1.DesignerMk}");
    Check(new BlueprintInfo { SizeX = 6, SizeY = 6, SizeZ = 6 }.DesignerMk == 3, "6x6x6 is Mk.3");

    // 3. game data: cost check, power, needs
    GameData gd;
    using (var g = File.OpenRead(Path.Combine(repo, "satisfactory/blueprints/game.json")))
    using (var c = File.OpenRead(Path.Combine(repo, "tools/blueprint-organiser/data/buildcosts.json")))
      gd = GameData.Load(g, c);
    GameData.Current = gd;
    var chk = gd.Check(mk2);
    Check(!chk.LooksStale && chk.Fixed.Count == 2, "stored cost of the Mk.2 storage matches today's recipe: " + string.Join(", ", chk.Fixed.Select(kv => $"{kv.Value} {kv.Key}")));
    var stale = BlueprintInfo.Load(mk2.SbpPath); stale.Cost = stale.Cost.Select(c2 => (c2.Item, c2.Count / 2)).ToList();
    Check(gd.Check(stale).LooksStale, "a halved stored cost is flagged as out of date: " + string.Join("; ", gd.Check(stale).Short.Select(s => $"{s.Item} {s.Stored}<{s.AtLeast}")));
    var fake = new BlueprintInfo(); fake.Parts.Add(new BpPart { Class = "Build_ConstructorMk1_C" }); fake.Parts.Add(new BpPart { Class = "Build_GeneratorCoal_C" }); fake.Parts.Add(new BpPart { Class = "Build_ConveyorBeltMk1_C" });
    fake.MadeRecipes.Add("Recipe_IronPlate_C");
    var (used, made) = gd.Power(fake);
    Check(used == 4 && made == 75, $"power at 100%: constructor uses {used} MW, coal generator makes {made} MW");
    Check(gd.Check(fake).ByLength == 1, "belts are left out of the fixed cost (priced by length)");
    Check(gd.Needs(fake).Contains("Iron Ingot"), "needs: iron plate recipe needs " + string.Join(", ", gd.Needs(fake)));

    // 4. search words
    var ctx = new Query.Context { Data = gd, Where = n => n.Contains("mk2") ? "Storage › Big" : "Undefined", IsNew = n => n.EndsWith("mk1") };
    bool Q(string q, BlueprintInfo b) => Query.Parse(q).Matches(b, ctx);
    Check(Q("mk2", mk2) && !Q("mk2", mk1) && Q("-mk2", mk1), "mk2 / -mk2");
    Check(Q("costs:steel", mk2) && !Q("costs:steel", mk1) == !mk1.Cost.Any(c2 => Names.Pretty(c2.Item).ToLower().Contains("steel")), "costs:steel");
    Check(Q("machine:storage parts>0 parts<2", mk2), "machine:storage parts>0 parts<2");
    Check(Q("in:storage", mk2) && Q("is:unsorted", mk1) && Q("is:new", mk1) && !Q("is:new", mk2), "in:/is:unsorted/is:new");
    Check(Q("\"storage container\"", mk2), "quoted phrase");
    Check(Q("makes:iron needs:ingot power>50", fake) && !Q("power>100", fake), "makes:/needs:/power>");
    Check(Q("makes:", mk2), "half-typed key is ignored");

    // 5. sort rules
    var rules = new List<SortRule> { new SortRule { When = "name starts with", Value = "release-storage", Category = "Storage", Sub = "Containers" }, new SortRule { When = "search", Value = "mk2", Category = "Never", Sub = "x" } };
    var p1 = SortRule.Place(mk2, rules);
    Check(p1.Category == "Storage" && p1.Sub == "Containers" && p1.Rule == rules[0], "first matching rule wins");
    var p2 = SortRule.Place(BlueprintInfo.Load(Path.Combine(samples, "release-two-foundations.sbp")), rules);
    Check(p2.Rule == null && p2.Category == "Building", "no rule: built-in guess (" + p2.Category + " › " + p2.Sub + ")");

    // 6. versions
    string[][] stems = { new[] { "Smelter", "Smelter 2", "Smelter v3", "smelter (2)", "Smelter_old", "Smelter - copy" }, new[] { "temp1", "temp2" }, new[] { "Motor Mk2 line", "Motor Mk2 line v2" } };
    foreach (var grp in stems) Check(grp.Select(Versions.Stem).Distinct().Count() == 1, "same stem: " + string.Join(" / ", grp) + " -> " + Versions.Stem(grp[0]));
    Check(Versions.Stem("Rail 2") == "rail" && Versions.Stem("Coal") != Versions.Stem("Coal Power"), "different builds stay apart");
    var diff = Versions.Diff(mk1, mk2);
    Check(diff.Any(l => l.Contains("Industrial Storage")) && diff.Any(l => l.StartsWith("designer")), "diff: " + string.Join("; ", diff));
    var wtmp = Path.Combine(Path.GetTempPath(), "ver_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(wtmp);
    var vb = Path.Combine(wtmp, "Thing.sbp"); File.Copy(mk1.SbpPath, vb); File.Copy(mk1.CfgPath, Path.ChangeExtension(vb, ".sbpcfg"));
    string world = "ver-test-" + Guid.NewGuid().ToString("N").Substring(0, 6);
    var thing = BlueprintInfo.Load(vb);
    Check(Versions.Keep(world, thing) && !Versions.Keep(world, thing), "kept copy made once, not again while unchanged");
    File.Copy(mk2.SbpPath, vb, true); File.SetLastWriteTime(vb, DateTime.Now.AddMinutes(5));
    thing = BlueprintInfo.Load(vb);
    Check(Versions.Keep(world, thing) && Versions.List(world, "Thing").Count == 2, "changed file gets a second copy");
    var older = Versions.List(world, "Thing")[1];
    Versions.Restore(world, thing, older);
    Check(File.ReadAllBytes(vb).SequenceEqual(File.ReadAllBytes(mk1.SbpPath)), "older copy put back");
    Directory.Delete(Path.Combine(Versions.Root, world), true);

    // 7. undo history
    var h = new History(); int filesUndone = 0, filesRedone = 0;
    var m0 = new List<BpCategory> { new BpCategory { Name = "A" } }; m0[0].Subs.Add(BpCategory.NewSub("General"));
    var m1 = BpCategory.CopyMenu(m0); m1[0].Subs[0].Blueprints.Add("x");
    var m2 = BpCategory.CopyMenu(m1); m2[0].Name = "B";
    h.Push("add x", m0, m1); h.Push("rename A", m1, m2, () => filesUndone++, () => filesRedone++);
    Check(h.Unsaved().Count == 2, "two unsaved changes listed");
    var u = h.Undo(); Check(u[0].Name == "A" && u[0].Subs[0].Blueprints.Contains("x") && filesUndone == 1, "undo puts the menu and files back");
    var r = h.Redo(); Check(r[0].Name == "B" && filesRedone == 1, "redo does it again");
    h.MarkSaved(); Check(h.Unsaved().Count == 0, "nothing unsaved after a save");
    h.Undo(); Check(h.Unsaved().Count == 1 && h.Unsaved()[0].StartsWith("Undid"), "undoing past a save says so");
    m1[0].Name = "changed after push"; h.Undo(); Check(h.Redo()[0].Name == "A", "history keeps its own copies");

    // 8. delete -> Deleted list -> undo / restore (with a name clash)
    var dtmp = Path.Combine(Path.GetTempPath(), "del_" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(dtmp);
    var db = Path.Combine(dtmp, "Gone.sbp"); File.Copy(mk1.SbpPath, db); File.Copy(mk1.CfgPath, Path.ChangeExtension(db, ".sbpcfg"));
    var bin = Library.Delete(BlueprintInfo.Load(db));
    var item = Library.DeletedItems().FirstOrDefault(d => d.SbpPath.StartsWith(bin));
    Check(item != null && item.From == dtmp && !File.Exists(db), "deleted file is listed with the world it came from");
    Library.UndoDelete(bin, "Gone", dtmp);
    Check(File.Exists(db) && File.Exists(Path.ChangeExtension(db, ".sbpcfg")), "undo delete puts both files back");
    bin = Library.Delete(BlueprintInfo.Load(db)); File.Copy(mk2.SbpPath, db);
    item = Library.DeletedItems().First(d => d.SbpPath.StartsWith(bin));
    var back = Library.RestoreDeleted(item);
    Check(back == "Gone (2)" && File.Exists(Path.Combine(dtmp, "Gone (2).sbp")) && !Directory.Exists(bin), $"restore with the name taken comes back as {back}, empty bin folder removed");

    // 9. world backup + pruning
    var zip = Library.BackupWorld(dtmp, new string[0], "test", Path.GetDirectoryName(dtmp));
    using (var z = ZipFile.OpenRead(zip)) Check(z.Entries.Any(e => e.FullName == $"blueprints/{Path.GetFileName(dtmp)}/Gone.sbp"), "world backup holds only that world, same paths as a full backup");
    File.Delete(zip);
    var now = new DateTime(2026, 12, 29, 12, 0, 0);
    var fakeZips = new List<(string, DateTime)>();
    for (int i = 0; i < 200; i++) fakeZips.Add(($"z{i} before menu change.zip", now.AddHours(-i * 6)));   // 4 a day for 50 days
    fakeZips.Add(("old by hand.zip", now.AddDays(-400)));
    var drop = Library.PrunePlan(fakeZips, now);
    var kept = fakeZips.Select(f => f.Item1).Except(drop).ToList();
    Check(!drop.Contains("old by hand.zip") && kept.Contains("z0 before menu change.zip") && kept.Contains("z19 before menu change.zip"), "keeps hand-made backups and the newest 20");
    Check(kept.Count < 60 && kept.Count >= 20 + 25, $"keeps one a day for a month: {kept.Count} of {fakeZips.Count} kept");
    Check(!kept.Contains("z199 before menu change.zip"), "drops automatic backups older than a month");
    Directory.Delete(dtmp, true); Directory.Delete(wtmp, true);

    Console.WriteLine(fails == 0 ? "ALL OK" : $"{fails} FAILED");
    return fails;
  }
  // first byte after config version, description, icon id and colour
  static int TailStart(byte[] cfg) { var r = new BinReader(cfg); r.I32(); r.Str(); r.I32(); r.Skip(16); return r.Pos; }
}
