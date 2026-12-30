using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace AceBlueprints.Core
{
    /// <summary>One building in a blueprint: its class and where it sits (cm, blueprint space).</summary>
    public struct BpPart
    {
        public string Class;         // e.g. Build_ConstructorMk1_C
        public float X, Y, Z;        // translation
        public float Yaw;            // degrees, from the rotation quaternion
        public float[] Spline;       // belts, pipes, tubes, rails: points in the part's own space, 9 floats each (pos, arrive tangent, leave tangent), cm
    }

    /// <summary>A blueprint on disk: the .sbp (header + buildings) and its .sbpcfg (description, icon, colour).</summary>
    public sealed class BlueprintInfo
    {
        public string Name;              // file name without extension = the name the game shows
        public string SbpPath, CfgPath;
        public DateTime Modified;
        public long Bytes;
        public int HeaderVersion, SaveVersion, BuildVersion;
        public int SizeX = 4, SizeY = 4, SizeZ = 4;          // designer size in foundations (8 m)
        public List<(string Item, int Count)> Cost = new List<(string, int)>();
        public List<string> BuildRecipes = new List<string>();     // recipes of the buildings placed
        public List<string> MadeRecipes = new List<string>();      // recipes set on machines in it
        public List<BpPart> Parts = new List<BpPart>();
        public string Description = "";
        public int IconID = -1;
        public float R = 1, G = 1, B = 1, A = 1;
        public string Error;                                       // couldn't read it fully
        public string ContentHash;                                 // of the unpacked body, for exact duplicates

        public Dictionary<string, int> MachineCounts =>
            Parts.GroupBy(p => p.Class).ToDictionary(g => g.Key, g => g.Count());

        public static BlueprintInfo Load(string sbpPath)
        {
            var bp = new BlueprintInfo
            {
                SbpPath = sbpPath,
                Name = System.IO.Path.GetFileNameWithoutExtension(sbpPath),
                CfgPath = System.IO.Path.ChangeExtension(sbpPath, ".sbpcfg")
            };
            try
            {
                var fi = new FileInfo(sbpPath);
                bp.Modified = fi.LastWriteTime; bp.Bytes = fi.Length;
                bp.ReadSbp(File.ReadAllBytes(sbpPath));
            }
            catch (Exception e) { bp.Error = e.Message; }
            try { if (File.Exists(bp.CfgPath)) bp.ReadCfg(File.ReadAllBytes(bp.CfgPath)); }
            catch (Exception e) { bp.Error ??= "Settings file: " + e.Message; }
            return bp;
        }

        void ReadSbp(byte[] file)
        {
            var r = new BinReader(file);
            HeaderVersion = r.I32(); SaveVersion = r.I32(); BuildVersion = r.I32();
            SizeX = r.I32(); SizeY = r.I32(); SizeZ = r.I32();
            int n = r.I32();
            if (n < 0 || n > 10000) throw new InvalidDataException("Bad cost list.");
            for (int i = 0; i < n; i++) { r.Str(); string item = r.Str(); int c = r.I32(); Cost.Add((item, c)); }
            n = r.I32();
            if (n < 0 || n > 10000) throw new InvalidDataException("Bad recipe list.");
            for (int i = 0; i < n; i++) { r.Str(); BuildRecipes.Add(r.Str()); }
            if (SaveVersion >= 53)
            {
                r.U32(); r.I32(); r.I32(); r.I32();
                r.U16(); r.U16(); r.U16(); r.U32(); r.Str();
                int cv = r.I32(); r.Skip(cv * 20);
            }
            var body = Chunks.Inflate(file, r.Pos, out _);
            using (var sha = SHA1.Create()) ContentHash = Convert.ToHexString(sha.ComputeHash(body));
            var b = new BinReader(body);
            b.I32();          // body size
            b.I32();          // size of the object header block
            int count = b.I32();
            if (count < 0 || count > 1_000_000) throw new InvalidDataException("Bad building count.");
            for (int i = 0; i < count; i++)
            {
                int kind = b.I32();
                string type = b.Str(); b.Str(); b.Str();
                if (SaveVersion >= 49) b.U32();
                if (kind == 1)
                {
                    b.I32();
                    float qx = b.F32(), qy = b.F32(), qz = b.F32(), qw = b.F32();
                    float x = b.F32(), y = b.F32(), z = b.F32();
                    b.Skip(12);
                    b.I32();
                    double yaw = Math.Atan2(2.0 * (qw * qz + qx * qy), 1.0 - 2.0 * (qy * qy + qz * qz)) * 180.0 / Math.PI;
                    Parts.Add(new BpPart { Class = ShortClass(type), X = x, Y = y, Z = z, Yaw = (float)yaw });
                }
                else b.Str();
            }
            try { ReadSplines(body, b.Pos); } catch { }
            // recipes chosen on machines are stored as object references in the building data
            var seen = new HashSet<string>();
            foreach (Match m in RecipeRx.Matches(Encoding.Latin1.GetString(body, b.Pos, body.Length - b.Pos)))
            {
                var rec = m.Groups[1].Value;
                if (seen.Add(rec)) MadeRecipes.Add(rec);
            }
            var built = new HashSet<string>(BuildRecipes.Select(ShortClass));
            MadeRecipes.RemoveAll(x => built.Contains(x));
        }
        /// <summary>A part that is drawn along a spline (and stores mSplineData).</summary>
        public static bool IsSplinePart(string cls)
        {
            string c = cls ?? "";
            bool Has(string k) => c.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0;
            if (Has("ConveyorBelt")) return true;
            if (Has("Pipeline") && !Has("Junction") && !Has("Pump") && !Has("Support") && !Has("Valve") && !Has("Attachment") && !Has("Wall") && !Has("Floor") && !Has("Hole") && !Has("FlowIndicator") && !Has("Passthrough")) return true;
            if ((Has("Hypertube") || Has("PipeHyper")) && !Has("Support") && !Has("Entrance") && !Has("Start") && !Has("Junction") && !Has("Wall") && !Has("Floor") && !Has("Hole") && !Has("Passthrough")) return true;
            if (Has("RailroadTrack") && !Has("Integrated")) return true;
            return false;
        }

        /// <summary>
        /// Belts, pipes, tubes and rails keep their shape in mSplineData. Objects come in the same order as the
        /// building list, so the n-th spline found belongs to the n-th spline part. If the counts don't match we
        /// leave the shapes out rather than guess.
        /// </summary>
        void ReadSplines(byte[] body, int from)
        {
            var found = ScanSplines(body, from);
            var idx = new List<int>();
            for (int k = 0; k < Parts.Count; k++) if (IsSplinePart(Parts[k].Class)) idx.Add(k);
            SplinesFound = found.Count; SplineParts = idx.Count;
            if (found.Count != idx.Count) return;
            for (int k = 0; k < idx.Count; k++) { var part = Parts[idx[k]]; part.Spline = found[k]; Parts[idx[k]] = part; }
        }

        /// <summary>Every mSplineData property in the data, in order (null where it couldn't be read).</summary>
        public static List<float[]> ScanSplines(byte[] body, int from)
        {
            var key = new byte[] { 12, 0, 0, 0, (byte)'m', (byte)'S', (byte)'p', (byte)'l', (byte)'i', (byte)'n', (byte)'e', (byte)'D', (byte)'a', (byte)'t', (byte)'a', 0 };
            var found = new List<float[]>();
            int pos = from;
            var span = new ReadOnlySpan<byte>(body);
            while (true)
            {
                int i = span.Slice(pos).IndexOf(key);
                if (i < 0) break;
                int at = pos + i;
                pos = at + key.Length;
                float[] pts = null;
                foreach (var ctx in new[] { new PropContext { CompleteTags = true, ObjectVersion = 60 }, new PropContext { CompleteTags = false, ObjectVersion = 46 } })
                {
                    try
                    {
                        var r = new BinReader(body) { Pos = at };
                        var p = PropList.ReadOne(r, ctx);
                        if (p?.Value is List<object> l && l.Count > 0) { pts = Points(l); if (pts != null) break; }
                    }
                    catch { }
                }
                if (pts != null) found.Add(pts);   // the name also turns up where it isn't the property itself
            }
            return found;
        }
        public int SplinesFound, SplineParts;

        static float[] Points(List<object> l)
        {
            var o = new List<float>();
            foreach (var e in l)
            {
                if (!(e is PropList pl)) return null;
                float[] V(string n)
                {
                    var p = pl.Items.FirstOrDefault(x => x.Name == n);
                    if (p?.Value is byte[] b)
                    {
                        if (b.Length == 24) return new[] { (float)BitConverter.ToDouble(b, 0), (float)BitConverter.ToDouble(b, 8), (float)BitConverter.ToDouble(b, 16) };
                        if (b.Length == 12) return new[] { BitConverter.ToSingle(b, 0), BitConverter.ToSingle(b, 4), BitConverter.ToSingle(b, 8) };
                    }
                    return null;
                }
                var loc = V("Location");
                if (loc == null || loc.Any(f => float.IsNaN(f) || Math.Abs(f) > 2_000_000)) return null;
                var a = V("ArriveTangent") ?? new float[3];
                var lv = V("LeaveTangent") ?? new float[3];
                o.AddRange(loc); o.AddRange(a); o.AddRange(lv);
            }
            return o.Count >= 18 ? o.ToArray() : null;
        }

        static readonly Regex RecipeRx = new Regex(@"/Recipes?/[^\x00]*?\.(Recipe_[A-Za-z0-9_]+_C)", RegexOptions.Compiled);

        void ReadCfg(byte[] file)
        {
            var r = new BinReader(file);
            r.I32();
            Description = r.Str();
            IconID = r.I32();
            R = r.F32(); G = r.F32(); B = r.F32(); A = r.F32();
        }

        /// <summary>
        /// Write a new description and colour into the .sbpcfg (the same things the game's Blueprint Designer edits).
        /// Layout: config version, description, icon id, colour RGBA (4 floats), then the icon library path and
        /// "last edited by" (newer versions). Only the first four are rewritten; every byte after the colour is copied
        /// as it was, so the icon and the editor history survive. No .sbpcfg yet: a version 0 file is made
        /// (description, icon, colour only), which the game reads too.
        /// </summary>
        public static byte[] EditCfg(byte[] file, string description, float r, float g, float b, float a, int? iconId = null)
        {
            int version = 0, icon = -1; byte[] rest = Array.Empty<byte>();
            if (file != null && file.Length >= 4)
            {
                var rd = new BinReader(file);
                version = rd.I32();
                string oldDesc = rd.Str();         // old description
                icon = rd.I32();
                float r0 = rd.F32(), g0 = rd.F32(), b0 = rd.F32(), a0 = rd.F32();   // old colour
                rest = rd.Bytes(file.Length - rd.Pos);
                // nothing changed: hand back the file exactly as it was (some old files end their text oddly)
                if (oldDesc == (description ?? "") && r0 == r && g0 == g && b0 == b && a0 == a && (iconId == null || iconId == icon)) return file;
            }
            var w = new BinWriter();
            w.I32(version);
            w.Str(description ?? "");
            w.I32(iconId ?? icon);
            w.F32(r); w.F32(g); w.F32(b); w.F32(a);
            w.Bytes(rest);
            return w.ToArray();
        }

        /// <summary>Save a new description and colour for this blueprint (writes the .sbpcfg next to the .sbp).</summary>
        public void SaveCfg(string description, float r, float g, float b, float a)
        {
            byte[] old = File.Exists(CfgPath) ? File.ReadAllBytes(CfgPath) : null;
            var bytes = EditCfg(old, description, r, g, b, a);
            // write beside it first, then swap, so a half-written file never replaces a good one
            string tmp = CfgPath + ".tmp";
            File.WriteAllBytes(tmp, bytes);
            File.Move(tmp, CfgPath, true);
            Description = description ?? ""; R = r; G = g; B = b; A = a;
        }

        /// <summary>Which Blueprint Designer the blueprint opens in: Mk.1 is 4x4x4 foundations, Mk.2 5x5x5, Mk.3 6x6x6.</summary>
        public int DesignerMk
        {
            get
            {
                int m = Math.Max(SizeX, Math.Max(SizeY, SizeZ));
                return m <= 4 ? 1 : m == 5 ? 2 : 3;
            }
        }

        public static string ShortClass(string path)
        {
            if (string.IsNullOrEmpty(path)) return "";
            int dot = path.LastIndexOf('.');
            return dot >= 0 ? path.Substring(dot + 1) : path;
        }

        /// <summary>Every word someone might search for: name, description, machines, items, recipes.</summary>
        public string SearchText()
        {
            var sb = new StringBuilder();
            sb.Append(Name).Append(' ').Append(Description).Append(' ');
            foreach (var c in MachineCounts.Keys) sb.Append(Names.Pretty(c)).Append(' ');
            foreach (var c in Cost) sb.Append(Names.Pretty(c.Item)).Append(' ');
            foreach (var c in MadeRecipes) sb.Append(Names.Pretty(c)).Append(' ');
            return sb.ToString().ToLowerInvariant();
        }
    }
}
