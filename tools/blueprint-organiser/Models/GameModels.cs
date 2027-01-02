using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using CUE4Parse.Compression;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Assets.Exports.Material;
using CUE4Parse.UE4.Assets.Exports.StaticMesh;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse.UE4.Assets.Objects;
using CUE4Parse.UE4.Objects.Core.Math;
using CUE4Parse.UE4.Objects.Core.Misc;
using CUE4Parse.UE4.Objects.Engine;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion.Meshes;
using CUE4Parse_Conversion.Options;
using CUE4Parse_Conversion.Textures;
using Microsoft.Win32;
using SkiaSharp;

namespace AceBlueprints.Models
{
    /// <summary>
    /// The real Satisfactory models, read from the person's own installed game (the way FModel does it) and
    /// cached as one .glb per building class on this PC. Nothing read here is ever copied anywhere else.
    ///
    /// Each .glb: metres, glTF Y-up, origin = the actor pivot. A vertex at Unreal (x, y, z) cm (actor-local)
    /// is written as (x/100, z/100, y/100), so placing the glb at (X/100, Z/100, Y/100) with rotation.y = -yaw
    /// matches the game.
    /// </summary>
    public static partial class GameModels
    {
        const string SteamAppId = "526870";
        /// <summary>Cache format: bump when the .glb contents change so every cached model is exported again.</summary>
        public const int Format = 2;

        // ================= where things are =================

        /// <summary>The Satisfactory install folder (Steam or Epic), or null.</summary>
        public static string FindGame()
        {
            foreach (var dir in Candidates())
            {
                try { if (File.Exists(Path.Combine(dir, "FactoryGame", "Content", "Paks", "FactoryGame-Windows.utoc"))) return dir; }
                catch { }
            }
            return null;
        }

        static IEnumerable<string> Candidates()
        {
            var env = Environment.GetEnvironmentVariable("ACE_SATISFACTORY_DIR");
            if (!string.IsNullOrEmpty(env)) yield return env;
            // Steam: every library in libraryfolders.vdf
            var steams = new List<string>();
            try { var s = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string; if (s != null) steams.Add(s.Replace('/', '\\')); } catch { }
            try { var s = Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath", null) as string; if (s != null) steams.Add(s); } catch { }
            steams.Add(@"C:\Program Files (x86)\Steam");
            var libs = new List<string>();
            foreach (var st in steams.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                libs.Add(st);
                string vdf = Path.Combine(st, "steamapps", "libraryfolders.vdf");
                string text = null;
                try { if (File.Exists(vdf)) text = File.ReadAllText(vdf); } catch { }
                if (text == null) continue;
                foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(text, "\"path\"\\s+\"([^\"]+)\""))
                    libs.Add(m.Groups[1].Value.Replace("\\\\", "\\"));
            }
            foreach (var lib in libs.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                string acf = Path.Combine(lib, "steamapps", "appmanifest_" + SteamAppId + ".acf");
                string inst = "Satisfactory";
                try
                {
                    if (File.Exists(acf))
                    {
                        var m = System.Text.RegularExpressions.Regex.Match(File.ReadAllText(acf), "\"installdir\"\\s+\"([^\"]+)\"");
                        if (m.Success) inst = m.Groups[1].Value;
                    }
                }
                catch { }
                yield return Path.Combine(lib, "steamapps", "common", inst);
            }
            // Epic
            string epic = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Epic", "EpicGamesLauncher", "Data", "Manifests");
            string[] items = Array.Empty<string>();
            try { if (Directory.Exists(epic)) items = Directory.GetFiles(epic, "*.item"); } catch { }
            foreach (var it in items)
            {
                string loc = null;
                try
                {
                    var j = JsonNode.Parse(File.ReadAllText(it));
                    if ((j?["DisplayName"]?.ToString() ?? "").Contains("Satisfactory", StringComparison.OrdinalIgnoreCase)) loc = j["InstallLocation"]?.ToString();
                }
                catch { }
                if (loc != null) yield return loc;
            }
        }

        /// <summary>D:\ACE Blueprint Organiser\models if there's a D: drive, else G:, else LocalAppData.</summary>
        public static string CacheRoot
        {
            get
            {
                foreach (var d in new[] { @"D:\", @"G:\" })
                    try { if (new DriveInfo(d).IsReady) return Path.Combine(d, "ACE Blueprint Organiser", "models"); } catch { }
                return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ACE Blueprint Organiser", "models");
            }
        }

        /// <summary>The game's build number (from its .modules file), used to name the cache folder.</summary>
        public static string GameBuild(string game)
        {
            try
            {
                foreach (var f in Directory.GetFiles(Path.Combine(game, "FactoryGame", "Binaries", "Win64"), "*.modules"))
                {
                    var j = JsonNode.Parse(File.ReadAllText(f));
                    var b = j?["BuildId"]?.ToString();
                    if (!string.IsNullOrEmpty(b)) return b;
                }
            }
            catch { }
            try { return "t" + File.GetLastWriteTimeUtc(Path.Combine(game, "FactoryGame", "Content", "Paks", "FactoryGame-Windows.utoc")).Ticks.ToString("x"); }
            catch { return "unknown"; }
        }

        /// <summary>Oodle (the game's compression) is a separate Epic library. Use a copy that's already on this PC.</summary>
        public static string FindOodle(string game)
        {
            const string name = "oo2core_9_win64.dll";
            var tries = new List<string>
            {
                Path.Combine(AppContext.BaseDirectory, name),
                Path.Combine(CacheRoot, name),
            };
            var env = Environment.GetEnvironmentVariable("ACE_OODLE_DLL");
            if (!string.IsNullOrEmpty(env)) tries.Insert(0, env);
            // Unreal Engine installs (the Satisfactory modding engine, Epic launcher engines) ship it
            var roots = new List<string>();
            foreach (var drive in DriveInfo.GetDrives())
            {
                try
                {
                    if (!drive.IsReady || drive.DriveType != DriveType.Fixed) continue;
                    foreach (var top in Directory.GetDirectories(drive.RootDirectory.FullName))
                    {
                        string n = Path.GetFileName(top);
                        if (n.StartsWith("UnrealEngine", StringComparison.OrdinalIgnoreCase) || n.StartsWith("UE_", StringComparison.OrdinalIgnoreCase)) roots.Add(top);
                        if (n.Equals("SatisfactoryModding", StringComparison.OrdinalIgnoreCase)) roots.Add(top);
                        if (n.Equals("Program Files", StringComparison.OrdinalIgnoreCase) || n.Equals("Epic Games", StringComparison.OrdinalIgnoreCase))
                        {
                            string eg = n.Equals("Epic Games", StringComparison.OrdinalIgnoreCase) ? top : Path.Combine(top, "Epic Games");
                            if (Directory.Exists(eg)) foreach (var ue in Directory.GetDirectories(eg, "UE_*")) roots.Add(ue);
                        }
                    }
                }
                catch { }
            }
            foreach (var r in roots)
            {
                tries.Add(Path.Combine(r, "Engine", "Source", "Programs", "Shared", "EpicGames.Oodle", "Sdk", "2.9.10", "win", "redist", name));
                tries.Add(Path.Combine(r, "Engine", "Binaries", "DotNET", "UnrealBuildTool", name));
                tries.Add(Path.Combine(r, "Engine", "Binaries", "DotNET", "AutomationTool", name));
                tries.Add(Path.Combine(r, "SatisfactoryModLoader", "Mods", "Alpakit", "Binaries", "DotNET", "net8.0", name));
            }
            if (game != null) tries.Add(Path.Combine(game, "Engine", "Binaries", "Win64", name));
            foreach (var t in tries) try { if (File.Exists(t)) return t; } catch { }
            return null;
        }

        // ================= the reader =================

        static readonly SemaphoreSlim gate = new SemaphoreSlim(1, 1);
        static DefaultFileProvider provider;
        static string providerGame;
        static Dictionary<string, string> assetByName;

        static readonly EGame[] Versions = { EGame.GAME_UE5_6, EGame.GAME_UE5_7, EGame.GAME_UE5_5, EGame.GAME_UE5_4, EGame.GAME_UE5_3 };

        static DefaultFileProvider Open(string game, IProgress<string> progress)
        {
            if (provider != null && providerGame == game) return provider;
            string oodle = FindOodle(game) ?? throw new InvalidOperationException("The Oodle library the game's files need wasn't found on this PC.");
            try { OodleHelper.Initialize(oodle); } catch { }
            string paks = Path.Combine(game, "FactoryGame", "Content", "Paks");
            Exception last = null;
            foreach (var v in Versions)
            {
                progress?.Report("Opening the game's files…");
                var p = new DefaultFileProvider(paks, SearchOption.TopDirectoryOnly, new VersionContainer(v), StringComparer.OrdinalIgnoreCase);
                p.Initialize();
                p.SubmitKey(new FGuid(), new FAesKey(new byte[32]));
                p.PostMount();
                var names = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var k in p.Files.Keys)
                {
                    if (!k.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase)) continue;
                    string n = Path.GetFileNameWithoutExtension(k);
                    if (!names.ContainsKey(n) || k.Contains("/Buildable/")) names[n] = k;
                }
                // check this engine version can read a known building
                try
                {
                    if (names.TryGetValue("Build_ConstructorMk1", out var probe)) { p.LoadPackage(probe).GetExports().ToList(); }
                    provider = p; providerGame = game; assetByName = names;
                    return p;
                }
                catch (Exception e) { last = e; p.Dispose(); }
            }
            throw new InvalidOperationException("This version of the game's files can't be read yet: " + last?.Message);
        }

        /// <summary>
        /// Makes sure every class has a cached .glb. Safe to call again and again; returns the cache folder
        /// (&lt;CacheRoot&gt;\&lt;build&gt;) holding manifest.json, or null if the game isn't installed.
        /// </summary>
        public static Task<string> EnsureAsync(IEnumerable<string> buildClasses, IProgress<string> progress, CancellationToken ct)
        {
            var classes = (buildClasses ?? Enumerable.Empty<string>()).Where(c => !string.IsNullOrWhiteSpace(c)).Select(c => c.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            return Task.Run(async () =>
            {
                string game = FindGame();
                if (game == null) return null;
                await gate.WaitAsync(ct).ConfigureAwait(false);
                try
                {
                    string dir = Path.Combine(CacheRoot, GameBuild(game));
                    Directory.CreateDirectory(dir);
                    string manPath = Path.Combine(dir, "manifest.json");
                    var man = ReadManifest(manPath);
                    // format 2 (Jan 2027) adds paint/glass flags and the paint mask to each material: older files are redone
                    if ((man["format"]?.GetValue<int>() ?? 1) < Format) { man["classes"] = new JsonObject(); man["missing"] = new JsonArray(); }
                    man["format"] = Format;
                    man["build"] = Path.GetFileName(dir);
                    var done = (JsonObject)man["classes"];
                    var missing = new HashSet<string>(((JsonArray)man["missing"]).Select(x => x?.ToString()).Where(x => x != null), StringComparer.OrdinalIgnoreCase);
                    foreach (var k in done.Select(kv => kv.Key).Where(Stretched).ToList()) { done.Remove(k); missing.Add(k); try { File.Delete(Path.Combine(dir, k + ".glb")); } catch { } }
                    var todo = classes.Where(c => !(done.ContainsKey(c) && File.Exists(Path.Combine(dir, done[c]?["file"]?.ToString() ?? "-"))) && !missing.Contains(c)).ToList();
                    if (todo.Count == 0) { WriteManifest(manPath, man, missing); return dir; }
                    var p = Open(game, progress);
                    int i = 0;
                    foreach (var cls in todo)
                    {
                        ct.ThrowIfCancellationRequested();
                        progress?.Report($"Reading game models… {++i}/{todo.Count}");
                        string file = cls + ".glb";
                        bool ok = false;
                        try { ok = ExportClass(p, cls, Path.Combine(dir, file), ct); }
                        catch (OperationCanceledException) { throw; }
                        catch (Exception e) { Log($"{cls}: {e.GetType().Name} {e.Message}"); }
                        if (ok) { done[cls] = new JsonObject { ["file"] = file }; missing.Remove(cls); }
                        else missing.Add(cls);
                        if (i % 10 == 0) WriteManifest(manPath, man, missing);
                    }
                    WriteManifest(manPath, man, missing);
                    progress?.Report($"Game models ready ({done.Count} buildings).");
                    return dir;
                }
                finally { gate.Release(); }
            }, ct);
        }

        static JsonObject ReadManifest(string path)
        {
            JsonObject o = null;
            try { if (File.Exists(path)) o = JsonNode.Parse(File.ReadAllText(path)) as JsonObject; } catch { }
            o ??= new JsonObject();
            if (o["classes"] is not JsonObject) o["classes"] = new JsonObject();
            if (o["missing"] is not JsonArray) o["missing"] = new JsonArray();
            return o;
        }

        static void WriteManifest(string path, JsonObject man, HashSet<string> missing)
        {
            man["missing"] = new JsonArray(missing.OrderBy(x => x, StringComparer.OrdinalIgnoreCase).Select(x => (JsonNode)x).ToArray());
            string tmp = path + ".tmp";
            File.WriteAllText(tmp, man.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            File.Move(tmp, path, true);
        }

        internal static void Log(string line)
        {
            try { File.AppendAllText(Path.Combine(CacheRoot, "models.log"), $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {line}\r\n"); } catch { }
        }

        // ================= finding the meshes of a building =================

        sealed class Part { public UStaticMesh Mesh; public FTransform Xf; public string From; }

        /// <summary>Writes the .glb for one class; false if it has no meshes we can draw (belts, pipes, rails are drawn by the viewer).</summary>
        public static bool ExportClass(DefaultFileProvider p, string cls, string outPath, CancellationToken ct)
        {
            if (Stretched(cls)) { Log($"{cls}: drawn by the viewer (stretches to fit)"); return false; }
            string asset = cls.EndsWith("_C", StringComparison.OrdinalIgnoreCase) ? cls.Substring(0, cls.Length - 2) : cls;
            if (!assetByName.TryGetValue(asset, out var path)) { Log($"{cls}: no asset"); return false; }
            var parts = new List<Part>();
            CollectClass(p, path, asset, parts, 0);
            parts = parts.Where(x => x.Mesh != null).ToList();
            if (parts.Count == 0) { Log($"{cls}: no meshes"); return false; }
            var glb = new GlbWriter();
            foreach (var part in parts) { ct.ThrowIfCancellationRequested(); glb.Add(part.Mesh, part.Xf); }
            if (glb.Triangles == 0) { Log($"{cls}: meshes empty"); return false; }
            string tmp = outPath + ".tmp";
            File.WriteAllBytes(tmp, glb.Build());
            File.Move(tmp, outPath, true);
            Log($"{cls}: {parts.Count} meshes, {glb.Triangles} tris, {glb.Textures} textures, {new FileInfo(outPath).Length / 1024} KB  [{string.Join(", ", parts.Select(x => x.Mesh.Name + "@" + x.From).Distinct())}]");
            return true;
        }

        /// <summary>Belts, lifts, pipes, tubes, rails and wires change shape with each placement, so the viewer draws them itself.</summary>
        public static bool Stretched(string cls)
        {
            bool Has(string s) => cls.Contains(s, StringComparison.OrdinalIgnoreCase);
            if (Has("ConveyorBelt") || Has("ConveyorLift")) return true;
            if (Has("PowerLine") || Has("Wire")) return true;
            if (Has("Pipeline") && !Has("Junction") && !Has("Pump") && !Has("Support") && !Has("Valve") && !Has("Attachment") && !Has("FlowIndicator") && !Has("Wall") && !Has("Floor") && !Has("Hole") && !Has("Passthrough")) return true;
            if ((Has("Hypertube") || Has("PipeHyper")) && !Has("Support") && !Has("Entrance") && !Has("Start") && !Has("Junction") && !Has("Wall") && !Has("Floor") && !Has("Hole") && !Has("Passthrough")) return true;
            if (Has("RailroadTrack") && !Has("Integrated")) return true;
            return false;
        }

        static void CollectClass(DefaultFileProvider p, string path, string asset, List<Part> parts, int depth)
        {
            if (depth > 4) return;
            var exports = p.LoadPackage(path).GetExports().ToList();
            var cdo = exports.FirstOrDefault(e => e.Name == "Default__" + asset + "_C");
            var bgc = exports.FirstOrDefault(e => e.Name == asset + "_C");
            var comps = new Dictionary<string, FTransform>(StringComparer.OrdinalIgnoreCase);

            // 1) components from the construction script (and native components on the default object)
            var scs = exports.FirstOrDefault(e => e.ExportType == "SimpleConstructionScript");
            if (scs != null)
            {
                var roots = Arr(scs, "RootNodes");
                foreach (var r in roots) WalkNode(r, FTransform.Identity, parts, 0);
            }
            if (cdo != null)
            {
                foreach (var e in exports)
                {
                    if (e.Outer?.Name != cdo.Name) continue;
                    var mesh = MeshOf(e);
                    if (mesh == null || Hidden(e)) continue;
                    parts.Add(new Part { Mesh = mesh, Xf = Rel(e), From = e.Name });
                }
                // 2) mesh + transform pairs on the default object (1.0 abstract instances, supports, poles)
                int before = parts.Count;
                foreach (var prop in cdo.Properties) ScanValue(prop.Name.Text, prop.Tag?.GenericValue, parts, 0);
                // supports sit on top of their pole: lift them by the drawn pole's height
                if (cdo.TryGetValue(out UScriptArray poles, "mPoleVariations") && poles.Properties.Count > 0 && poles.Properties[0]?.GenericValue is FScriptStruct ps && ps.StructType is FStructFallback pf && pf.TryGetValue(out float h, "Height"))
                    foreach (var part in parts.Skip(before).Where(x => x.From == "mSupportMeshInstanceData"))
                        part.Xf = new FTransform(part.Xf.Rotation, part.Xf.Translation + new FVector(0, 0, h), part.Xf.Scale3D);
            }
            // 3) parent blueprint classes add their own components
            if (bgc is UStruct st && st.SuperStruct != null && !st.SuperStruct.IsNull)
            {
                var sup = st.SuperStruct.ResolvedObject;
                string supPath = sup?.Package?.Name;
                if (supPath != null && supPath.StartsWith("/Game/"))
                {
                    string supAsset = sup.Name.Text.EndsWith("_C") ? sup.Name.Text[..^2] : sup.Name.Text;
                    if (assetByName.TryGetValue(supAsset, out var sp)) CollectClass(p, sp, supAsset, parts, depth + 1);
                }
            }
        }

        static void WalkNode(UObject node, FTransform parent, List<Part> parts, int depth)
        {
            if (node == null || depth > 20) return;
            UObject tpl = null;
            if (node.TryGetValue(out FPackageIndex t, "ComponentTemplate")) t.TryLoad(out tpl);
            var xf = parent;
            if (tpl != null)
            {
                xf = Combine(Rel(tpl), parent);
                var mesh = MeshOf(tpl);
                if (mesh != null && !Hidden(tpl)) parts.Add(new Part { Mesh = mesh, Xf = xf, From = tpl.Name });
            }
            foreach (var c in Arr(node, "ChildNodes")) WalkNode(c, xf, parts, depth + 1);
        }

        static List<UObject> Arr(UObject o, string name)
        {
            var list = new List<UObject>();
            if (o.TryGetValue(out FPackageIndex[] arr, name))
                foreach (var a in arr) if (a != null && !a.IsNull && a.TryLoad(out var x)) list.Add(x);
            return list;
        }

        static UStaticMesh MeshOf(UObject o)
        {
            if (!o.TryGetValue(out FPackageIndex m, "StaticMesh") || m == null || m.IsNull) return null;
            try { return m.Load() as UStaticMesh; } catch { return null; }
        }

        static bool Hidden(UObject o)
        {
            if (o.TryGetValue(out bool vis, "bVisible") && !vis) return true;
            if (o.TryGetValue(out bool hid, "bHiddenInGame") && hid) return true;
            return false;
        }

        static FTransform Rel(UObject o)
        {
            var loc = o.GetOrDefault("RelativeLocation", FVector.ZeroVector);
            var rot = o.GetOrDefault("RelativeRotation", FRotator.ZeroRotator);
            var scl = o.GetOrDefault("RelativeScale3D", FVector.OneVector);
            return new FTransform(rot.Quaternion(), loc, scl);
        }

        /// <summary>child (relative to parent) then parent: the child's transform in the actor's frame.</summary>
        static FTransform Combine(FTransform child, FTransform parent)
        {
            var rot = parent.Rotation * child.Rotation;
            var pos = parent.TransformPosition(child.Translation);
            var scl = new FVector(parent.Scale3D.X * child.Scale3D.X, parent.Scale3D.Y * child.Scale3D.Y, parent.Scale3D.Z * child.Scale3D.Z);
            return new FTransform(rot, pos, scl);
        }

        static readonly string[] SkipProps = { "mHologram", "Clearance", "mDecorator", "mBuildEffect", "Widget", "Sparse", "mDismantle" };

        static void ScanValue(string name, object v, List<Part> parts, int depth)
        {
            if (v == null || depth > 6) return;
            if (SkipProps.Any(s => name.Contains(s, StringComparison.OrdinalIgnoreCase))) return;
            switch (v)
            {
                case FPackageIndex pi when name == "mInstanceDataCDO" && !pi.IsNull:
                    if (pi.TryLoad(out var data)) foreach (var pr in data.Properties) ScanValue(pr.Name.Text, pr.Tag?.GenericValue, parts, depth + 1);
                    break;
                case FScriptStruct ss: ScanValue(name, ss.StructType, parts, depth); break;
                case FStructFallback sf:
                {
                    if (sf.TryGetValue(out FPackageIndex m, "StaticMesh") && m != null && !m.IsNull)
                    {
                        UStaticMesh mesh = null;
                        try { mesh = m.Load() as UStaticMesh; } catch { }
                        var xf = FTransform.Identity;
                        if (sf.TryGetValue(out FStructFallback rt, "RelativeTransform")) xf = FromStruct(rt);
                        else if (sf.TryGetValue(out FTransform t2, "RelativeTransform")) xf = t2;
                        if (mesh != null) parts.Add(new Part { Mesh = mesh, Xf = xf, From = name });
                        return;
                    }
                    foreach (var pr in sf.Properties) ScanValue(pr.Name.Text, pr.Tag?.GenericValue, parts, depth + 1);
                    break;
                }
                case UScriptArray arr:
                {
                    // pole variations: draw the first (shortest) one only
                    var items = name.Contains("Variation", StringComparison.OrdinalIgnoreCase) ? arr.Properties.Take(1) : arr.Properties;
                    foreach (var it in items) ScanValue(name, it?.GenericValue, parts, depth + 1);
                    break;
                }
            }
        }

        static FTransform FromStruct(FStructFallback s)
        {
            var q = s.GetOrDefault("Rotation", FQuat.Identity);
            var t = s.GetOrDefault("Translation", FVector.ZeroVector);
            var sc = s.GetOrDefault("Scale3D", FVector.OneVector);
            return new FTransform(q, t, sc);
        }
    }
}
