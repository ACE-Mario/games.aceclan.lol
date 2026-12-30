using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace AceBlueprints.Core
{
    /// <summary>
    /// Versions of one blueprint, two kinds:
    ///  1. Siblings: players save "Smelter", "Smelter 2", "Smelter v3", "Smelter (old)" and keep the lot. Names that
    ///     come down to the same stem are grouped, and Diff says what changed between two of them.
    ///  2. Older copies: every time the app sees a blueprint file change, it keeps the previous file in
    ///     Documents\ACE Blueprint Organiser\Versions\&lt;world&gt;\&lt;name&gt;\ (last 10 per blueprint), so a bad
    ///     re-save in game can be undone.
    /// </summary>
    public static class Versions
    {
        // trailing bits that mark a copy rather than a different build: (2), v2, _3, -old, copy, temp1, final, wip
        static readonly Regex Tail = new Regex(@"(\s*\(\d+\)|[\s_\-]*v\d+(\.\d+)?|[\s_\-]+\d+|[\s_\-]*(?<![A-Za-z])(old|new|copy|temp|tmp|test|final|wip|backup|alt)\d*)$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The part of a name that stays the same across its versions ("Smelter v2 (old)" -> "smelter").</summary>
        public static string Stem(string name)
        {
            string s = (name ?? "").Trim();
            for (int i = 0; i < 4; i++)
            {
                var t = Tail.Replace(s, "").Trim();
                if (t == s || t.Length == 0) break;     // never strip a name down to nothing ("temp1" stays "temp")
                s = t;
            }
            // "temp1"/"temp2" with no other words: the number is the version
            var m = Regex.Match(s, @"^([A-Za-z]+)\d+$");
            if (m.Success) s = m.Groups[1].Value;
            return s.ToLowerInvariant();
        }

        /// <summary>Groups of 2+ blueprints with the same stem, newest first inside each group.</summary>
        public static List<List<BlueprintInfo>> Groups(IEnumerable<BlueprintInfo> bps) =>
            bps.GroupBy(b => Stem(b.Name)).Where(g => g.Key.Length > 0 && g.Count() > 1)
               .Select(g => g.OrderByDescending(b => b.Modified).ToList()).ToList();

        /// <summary>What changed from a to b: buildings added/removed (by type), size, and cost.</summary>
        public static List<string> Diff(BlueprintInfo a, BlueprintInfo b)
        {
            var o = new List<string>();
            var ma = a.MachineCounts; var mb = b.MachineCounts;
            foreach (var k in ma.Keys.Union(mb.Keys).OrderBy(Names.Pretty))
            {
                int x = ma.GetValueOrDefault(k), y = mb.GetValueOrDefault(k);
                if (x != y) o.Add($"{(y > x ? "+" : "−")}{Math.Abs(y - x)} {Names.Pretty(k)}");
            }
            if (a.SizeX != b.SizeX || a.SizeY != b.SizeY || a.SizeZ != b.SizeZ) o.Add($"designer {a.SizeX}×{a.SizeY}×{a.SizeZ} → {b.SizeX}×{b.SizeY}×{b.SizeZ}");
            var ca = a.Cost.GroupBy(c => c.Item).ToDictionary(g => g.Key, g => g.Sum(c => c.Count));
            var cb = b.Cost.GroupBy(c => c.Item).ToDictionary(g => g.Key, g => g.Sum(c => c.Count));
            var cost = new List<string>();
            foreach (var k in ca.Keys.Union(cb.Keys))
            {
                int x = ca.GetValueOrDefault(k), y = cb.GetValueOrDefault(k);
                if (x != y) cost.Add($"{(y > x ? "+" : "−")}{Math.Abs(y - x):N0} {Names.Pretty(k)}");
            }
            if (cost.Count > 0) o.Add("cost " + string.Join(", ", cost));
            var ra = new HashSet<string>(a.MadeRecipes); var rb = new HashSet<string>(b.MadeRecipes);
            foreach (var r in rb.Except(ra)) o.Add("now makes " + Names.Pretty(r));
            foreach (var r in ra.Except(rb)) o.Add("no longer makes " + Names.Pretty(r));
            if (o.Count == 0) o.Add(a.ContentHash == b.ContentHash ? "identical" : "same buildings, moved around or re-set");
            return o;
        }

        // ---------------- older copies ----------------

        public static string Root { get { var d = Path.Combine(Library.AppDir, "Versions"); Directory.CreateDirectory(d); return d; } }
        public const int KeepPerBlueprint = 10;

        static string DirFor(string world, string name) => Path.Combine(Root, Library.CleanName(world), Library.CleanName(name));

        static string Hash(string sbp)
        {
            using var sha = SHA1.Create();
            var cfg = Path.ChangeExtension(sbp, ".sbpcfg");
            var bytes = File.ReadAllBytes(sbp).Concat(File.Exists(cfg) ? File.ReadAllBytes(cfg) : Array.Empty<byte>()).ToArray();
            return Convert.ToHexString(sha.ComputeHash(bytes));
        }

        /// <summary>A kept copy of one blueprint.</summary>
        public sealed class Copy { public string SbpPath; public DateTime When; public string Label => When.ToString("d MMM yyyy HH:mm"); }

        /// <summary>Kept copies, newest first.</summary>
        public static List<Copy> List(string world, string name)
        {
            var d = DirFor(world, name);
            if (!Directory.Exists(d)) return new List<Copy>();
            return Directory.GetFiles(d, "*.sbp").Select(f => new Copy { SbpPath = f, When = File.GetLastWriteTime(f) }).OrderByDescending(c => c.When).ToList();
        }

        /// <summary>
        /// Keep a copy of the blueprint as it is on disk now, unless the newest kept copy is the same.
        /// Returns true when a new copy was made. Old copies beyond KeepPerBlueprint are dropped.
        /// </summary>
        public static bool Keep(string world, BlueprintInfo bp)
        {
            if (!File.Exists(bp.SbpPath)) return false;
            var d = DirFor(world, bp.Name);
            Directory.CreateDirectory(d);
            var now = Hash(bp.SbpPath);
            var latest = List(world, bp.Name).FirstOrDefault();
            if (latest != null && Hash(latest.SbpPath) == now) return false;
            var stamp = File.GetLastWriteTime(bp.SbpPath);
            string dest = Path.Combine(d, stamp.ToString("yyyy-MM-dd HHmmss") + ".sbp");
            if (File.Exists(dest)) dest = Path.Combine(d, stamp.ToString("yyyy-MM-dd HHmmss") + "-" + now.Substring(0, 6) + ".sbp");
            File.Copy(bp.SbpPath, dest, true);
            File.SetLastWriteTime(dest, stamp);
            if (File.Exists(bp.CfgPath)) File.Copy(bp.CfgPath, Path.ChangeExtension(dest, ".sbpcfg"), true);
            foreach (var old in List(world, bp.Name).Skip(KeepPerBlueprint))
            {
                try { File.Delete(old.SbpPath); var c = Path.ChangeExtension(old.SbpPath, ".sbpcfg"); if (File.Exists(c)) File.Delete(c); } catch { }
            }
            return true;
        }

        /// <summary>Put a kept copy back over the blueprint (the current file is kept as a copy first).</summary>
        public static void Restore(string world, BlueprintInfo bp, Copy copy)
        {
            Keep(world, bp);
            File.Copy(copy.SbpPath, bp.SbpPath, true);
            var cfg = Path.ChangeExtension(copy.SbpPath, ".sbpcfg");
            if (File.Exists(cfg)) File.Copy(cfg, bp.CfgPath, true);
        }
    }
}
