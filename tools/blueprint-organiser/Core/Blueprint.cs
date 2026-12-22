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
        static readonly Regex RecipeRx = new Regex(@"/Recipes?/[^\x00]*?\.(Recipe_[A-Za-z0-9_]+_C)", RegexOptions.Compiled);

        void ReadCfg(byte[] file)
        {
            var r = new BinReader(file);
            r.I32();
            Description = r.Str();
            IconID = r.I32();
            R = r.F32(); G = r.F32(); B = r.F32(); A = r.F32();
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
