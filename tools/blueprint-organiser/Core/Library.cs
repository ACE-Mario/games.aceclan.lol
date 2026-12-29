using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;

namespace AceBlueprints.Core
{
    /// <summary>Where the game keeps things, and file jobs on blueprints (copy, move, rename, delete, back up).</summary>
    public static class Library
    {
        public static string SaveGamesDir =>
            System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FactoryGame", "Saved", "SaveGames");
        public static string BlueprintsDir => System.IO.Path.Combine(SaveGamesDir, "blueprints");

        public static string AppDir
        {
            get
            {
                var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (string.IsNullOrEmpty(docs)) docs = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                var d = System.IO.Path.Combine(docs, "ACE Blueprint Organiser");
                Directory.CreateDirectory(d);
                return d;
            }
        }
        /// <summary>Cache files (3D view page, WebView2 data): LocalAppData, not Documents.</summary>
        public static string LocalDir { get { var d = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ACE Blueprint Organiser"); Directory.CreateDirectory(d); return d; } }
        public static string BackupsDir { get { var d = System.IO.Path.Combine(AppDir, "Backups"); Directory.CreateDirectory(d); return d; } }

        /// <summary>Blueprint folders, one per world (the folder name is the session name).</summary>
        public static List<string> Sessions(string root = null)
        {
            root ??= BlueprintsDir;
            if (!Directory.Exists(root)) return new List<string>();
            return Directory.GetDirectories(root).OrderBy(d => d, StringComparer.OrdinalIgnoreCase).ToList();
        }

        public static List<BlueprintInfo> LoadFolder(string folder)
        {
            if (!Directory.Exists(folder)) return new List<BlueprintInfo>();
            var files = Directory.GetFiles(folder, "*.sbp");
            var list = new BlueprintInfo[files.Length];
            Parallel.For(0, files.Length, i => list[i] = BlueprintInfo.Load(files[i]));
            return list.OrderBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToList();
        }

        /// <summary>Saves for a session, newest first. Saves live in SaveGames\&lt;player id&gt;\*.sav.</summary>
        public static List<SaveFile> SavesFor(string sessionName)
        {
            var result = new List<SaveFile>();
            if (!Directory.Exists(SaveGamesDir)) return result;
            foreach (var dir in Directory.GetDirectories(SaveGamesDir))
            {
                if (System.IO.Path.GetFileName(dir).Equals("blueprints", StringComparison.OrdinalIgnoreCase)) continue;
                foreach (var f in Directory.GetFiles(dir, "*.sav").OrderByDescending(File.GetLastWriteTimeUtc).Take(400))
                {
                    try
                    {
                        var h = SaveFile.ReadHeader(f);
                        if (sessionName == null || string.Equals(h.SessionName, sessionName, StringComparison.OrdinalIgnoreCase)) result.Add(h);
                    }
                    catch { }
                }
            }
            return result.OrderByDescending(s => File.GetLastWriteTimeUtc(s.Path)).ToList();
        }

        public static bool GameRunning()
        {
            try { return System.Diagnostics.Process.GetProcesses().Any(p => p.ProcessName.StartsWith("FactoryGame", StringComparison.OrdinalIgnoreCase)); }
            catch { return false; }
        }

        static readonly char[] Bad = System.IO.Path.GetInvalidFileNameChars().Concat(new[] { '\\', '/', ':', '*', '?', '"', '<', '>', '|' }).Distinct().ToArray();
        public static string CleanName(string name)
        {
            var s = new string((name ?? "").Where(c => !Bad.Contains(c)).ToArray()).Trim().TrimEnd('.');
            return s.Length > 64 ? s.Substring(0, 64) : s;
        }

        /// <summary>Copy a blueprint's two files into another folder. Returns the name it ended up with.</summary>
        public static string CopyTo(BlueprintInfo bp, string folder, bool overwrite)
        {
            Directory.CreateDirectory(folder);
            string name = bp.Name;
            string dest = System.IO.Path.Combine(folder, name + ".sbp");
            if (File.Exists(dest) && !overwrite)
            {
                int n = 2;
                while (File.Exists(System.IO.Path.Combine(folder, $"{bp.Name} ({n}).sbp"))) n++;
                name = $"{bp.Name} ({n})";
                dest = System.IO.Path.Combine(folder, name + ".sbp");
            }
            File.Copy(bp.SbpPath, dest, true);
            if (File.Exists(bp.CfgPath)) File.Copy(bp.CfgPath, System.IO.Path.ChangeExtension(dest, ".sbpcfg"), true);
            return name;
        }

        public static void Rename(BlueprintInfo bp, string newName)
        {
            newName = CleanName(newName);
            if (newName.Length == 0) throw new ArgumentException("That name has no usable letters.");
            string dir = System.IO.Path.GetDirectoryName(bp.SbpPath);
            string dest = System.IO.Path.Combine(dir, newName + ".sbp");
            if (File.Exists(dest) && !string.Equals(dest, bp.SbpPath, StringComparison.OrdinalIgnoreCase)) throw new IOException($"There's already a blueprint called {newName}.");
            File.Move(bp.SbpPath, dest);
            if (File.Exists(bp.CfgPath)) File.Move(bp.CfgPath, System.IO.Path.ChangeExtension(dest, ".sbpcfg"));
        }

        /// <summary>"Delete" moves the files into the app's Deleted folder, so nothing is ever lost.</summary>
        public static string Delete(BlueprintInfo bp)
        {
            var bin = System.IO.Path.Combine(AppDir, "Deleted", DateTime.Now.ToString("yyyy-MM-dd HHmmss"));
            Directory.CreateDirectory(bin);
            File.Move(bp.SbpPath, System.IO.Path.Combine(bin, System.IO.Path.GetFileName(bp.SbpPath)));
            if (File.Exists(bp.CfgPath)) File.Move(bp.CfgPath, System.IO.Path.Combine(bin, System.IO.Path.GetFileName(bp.CfgPath)));
            // remember where it came from, so Restore can put it back in the right world
            File.AppendAllText(System.IO.Path.Combine(bin, FromFile), bp.Name + "\t" + System.IO.Path.GetDirectoryName(bp.SbpPath) + Environment.NewLine);
            return bin;
        }

        const string FromFile = "from.txt";
        public static string DeletedDir { get { var d = System.IO.Path.Combine(AppDir, "Deleted"); Directory.CreateDirectory(d); return d; } }

        /// <summary>A blueprint sitting in the Deleted folder.</summary>
        public sealed class DeletedItem
        {
            public string Name, SbpPath, From;    // From = the world folder it was deleted from (null for deletes made before 1.1)
            public DateTime When;
            public string World => From == null ? "?" : System.IO.Path.GetFileName(From);
        }

        /// <summary>Everything in the Deleted folder, newest first.</summary>
        public static List<DeletedItem> DeletedItems()
        {
            var o = new List<DeletedItem>();
            foreach (var dir in Directory.GetDirectories(DeletedDir))
            {
                var from = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                var ff = System.IO.Path.Combine(dir, FromFile);
                if (File.Exists(ff))
                    foreach (var line in File.ReadAllLines(ff)) { var p = line.Split('\t'); if (p.Length == 2) from[p[0]] = p[1]; }
                foreach (var f in Directory.GetFiles(dir, "*.sbp"))
                {
                    string n = System.IO.Path.GetFileNameWithoutExtension(f);
                    o.Add(new DeletedItem { Name = n, SbpPath = f, From = from.GetValueOrDefault(n), When = Directory.GetCreationTime(dir) });
                }
            }
            return o.OrderByDescending(d => d.When).ToList();
        }

        /// <summary>
        /// Move a deleted blueprint back into a folder (its own world by default). If that name is taken now, a
        /// number is added. Returns the name it got back under.
        /// </summary>
        public static string RestoreDeleted(DeletedItem d, string folder = null)
        {
            folder ??= d.From;
            if (string.IsNullOrEmpty(folder)) throw new IOException("Don't know which world it came from; pick one.");
            Directory.CreateDirectory(folder);
            string name = d.Name; int n = 2;
            while (File.Exists(System.IO.Path.Combine(folder, name + ".sbp"))) name = $"{d.Name} ({n++})";
            string dest = System.IO.Path.Combine(folder, name + ".sbp");
            File.Move(d.SbpPath, dest);
            string cfg = System.IO.Path.ChangeExtension(d.SbpPath, ".sbpcfg");
            if (File.Exists(cfg)) File.Move(cfg, System.IO.Path.ChangeExtension(dest, ".sbpcfg"));
            // the dated folder goes once it only holds the note
            var dir = System.IO.Path.GetDirectoryName(d.SbpPath);
            try { if (!Directory.GetFiles(dir, "*.sbp").Any()) Directory.Delete(dir, true); } catch { }
            return name;
        }

        /// <summary>Put back the files that Delete moved (undo of a delete made this session).</summary>
        public static void UndoDelete(string bin, string name, string folder)
        {
            string src = System.IO.Path.Combine(bin, name + ".sbp");
            if (!File.Exists(src)) throw new IOException($"{name} is no longer in the Deleted folder.");
            if (File.Exists(System.IO.Path.Combine(folder, name + ".sbp"))) throw new IOException($"There's already a blueprint called {name} again.");
            RestoreDeleted(new DeletedItem { Name = name, SbpPath = src, From = folder });
        }

        // ---------------- backups ----------------

        /// <summary>Zip every blueprint folder plus the given saves. Returns the zip path.</summary>
        public static string Backup(IEnumerable<string> saves, string label = "backup", string blueprintsRoot = null)
        {
            blueprintsRoot ??= BlueprintsDir;
            string zip = System.IO.Path.Combine(BackupsDir, $"{DateTime.Now:yyyy-MM-dd HHmmss} {label}.zip");
            using (var z = ZipFile.Open(zip, ZipArchiveMode.Create))
            {
                if (Directory.Exists(blueprintsRoot))
                    foreach (var f in Directory.GetFiles(blueprintsRoot, "*", SearchOption.AllDirectories))
                        z.CreateEntryFromFile(f, "blueprints/" + System.IO.Path.GetRelativePath(blueprintsRoot, f).Replace('\\', '/'));
                foreach (var s in saves ?? Enumerable.Empty<string>())
                    if (File.Exists(s))
                        z.CreateEntryFromFile(s, "saves/" + System.IO.Path.GetFileName(System.IO.Path.GetDirectoryName(s)) + "/" + System.IO.Path.GetFileName(s));
                var info = z.CreateEntry("ACE backup.txt");
                using var w = new StreamWriter(info.Open());
                w.WriteLine($"ACE Blueprint Organiser backup, {DateTime.Now}");
                w.WriteLine($"Blueprints from: {blueprintsRoot}");
                w.WriteLine($"Saves from: {SaveGamesDir}");
            }
            return zip;
        }

        /// <summary>
        /// The backup made before each menu save: only this world's blueprint folder plus the save (not every world,
        /// which made a big zip every time). Zip paths match the full backup, so Restore treats both the same.
        /// Old automatic backups are pruned afterwards (see Prune).
        /// </summary>
        public static string BackupWorld(string worldFolder, IEnumerable<string> saves, string label, string blueprintsRoot = null)
        {
            blueprintsRoot ??= BlueprintsDir;
            string world = System.IO.Path.GetFileName(worldFolder.TrimEnd('\\', '/'));
            string zip = System.IO.Path.Combine(BackupsDir, $"{DateTime.Now:yyyy-MM-dd HHmmss} {label} ({CleanName(world)}).zip");
            // an outside folder (not under the game's blueprints) still goes under blueprints/<folder name>/
            bool inRoot = System.IO.Path.GetFullPath(worldFolder).StartsWith(System.IO.Path.GetFullPath(blueprintsRoot), StringComparison.OrdinalIgnoreCase);
            using (var z = ZipFile.Open(zip, ZipArchiveMode.Create))
            {
                if (Directory.Exists(worldFolder))
                    foreach (var f in Directory.GetFiles(worldFolder))
                    {
                        string rel = inRoot ? System.IO.Path.GetRelativePath(blueprintsRoot, f) : System.IO.Path.Combine(world, System.IO.Path.GetFileName(f));
                        z.CreateEntryFromFile(f, "blueprints/" + rel.Replace('\\', '/'));
                    }
                foreach (var s in saves ?? Enumerable.Empty<string>())
                    if (File.Exists(s))
                        z.CreateEntryFromFile(s, "saves/" + System.IO.Path.GetFileName(System.IO.Path.GetDirectoryName(s)) + "/" + System.IO.Path.GetFileName(s));
                var info = z.CreateEntry("ACE backup.txt");
                using var w = new StreamWriter(info.Open());
                w.WriteLine($"ACE Blueprint Organiser backup, {DateTime.Now}");
                w.WriteLine($"World: {worldFolder}");
                w.WriteLine($"Saves from: {SaveGamesDir}");
            }
            return zip;
        }

        /// <summary>
        /// Which automatic backups to delete: keep the newest <paramref name="keepLast"/>, plus the newest one of each
        /// day for <paramref name="days"/> days; anything older goes. Backups made by hand ("by hand" in the name)
        /// are never touched. Pure function on (path, time) so it can be tested.
        /// </summary>
        public static List<string> PrunePlan(IEnumerable<(string Path, DateTime When)> backups, DateTime now, int keepLast = 20, int days = 30)
        {
            var auto = backups.Where(b => !System.IO.Path.GetFileName(b.Path).Contains("by hand", StringComparison.OrdinalIgnoreCase))
                              .OrderByDescending(b => b.When).ToList();
            var keep = new HashSet<string>(auto.Take(keepLast).Select(b => b.Path), StringComparer.OrdinalIgnoreCase);
            foreach (var day in auto.Where(b => b.When >= now.AddDays(-days)).GroupBy(b => b.When.Date))
                keep.Add(day.First().Path);                 // newest of that day (list is newest first)
            return auto.Where(b => !keep.Contains(b.Path)).Select(b => b.Path).ToList();
        }

        /// <summary>Delete old automatic backups (see PrunePlan). Returns how many went.</summary>
        public static int Prune(int keepLast = 20, int days = 30)
        {
            int n = 0;
            foreach (var p in PrunePlan(Backups().Select(b => (b, File.GetLastWriteTime(b))), DateTime.Now, keepLast, days))
                try { File.Delete(p); n++; } catch { }
            return n;
        }

        public static List<string> Backups() =>
            Directory.GetFiles(BackupsDir, "*.zip").OrderByDescending(File.GetLastWriteTimeUtc).ToList();

        /// <summary>Put a backup back. Makes a fresh backup of how things are now first.</summary>
        public static void Restore(string zip, bool blueprints, bool saves, string blueprintsRoot = null)
        {
            blueprintsRoot ??= BlueprintsDir;
            using var z = ZipFile.OpenRead(zip);
            var saveEntries = z.Entries.Where(e => e.FullName.StartsWith("saves/") && e.Name.Length > 0).ToList();
            var current = saveEntries.Select(e => System.IO.Path.Combine(SaveGamesDir, e.FullName.Substring(6).Replace('/', System.IO.Path.DirectorySeparatorChar))).ToList();
            Backup(current, "before restore", blueprintsRoot);
            foreach (var e in z.Entries)
            {
                if (e.Name.Length == 0) continue;
                string target = null;
                if (blueprints && e.FullName.StartsWith("blueprints/")) target = System.IO.Path.Combine(blueprintsRoot, e.FullName.Substring(11).Replace('/', System.IO.Path.DirectorySeparatorChar));
                else if (saves && e.FullName.StartsWith("saves/")) target = System.IO.Path.Combine(SaveGamesDir, e.FullName.Substring(6).Replace('/', System.IO.Path.DirectorySeparatorChar));
                if (target == null) continue;
                var full = System.IO.Path.GetFullPath(target);
                var rootFull = System.IO.Path.GetFullPath(e.FullName.StartsWith("blueprints/") ? blueprintsRoot : SaveGamesDir);
                if (!full.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase)) continue;   // never write outside the game folders
                Directory.CreateDirectory(System.IO.Path.GetDirectoryName(full));
                e.ExtractToFile(full, true);
            }
        }

        // ---------------- duplicates ----------------

        public sealed class DupPair
        {
            public BlueprintInfo A, B;
            public double Similarity;   // 1 = identical buildings
            public bool Exact;
        }

        public static List<DupPair> FindDuplicates(IList<BlueprintInfo> bps, double threshold = 0.9)
        {
            var res = new List<DupPair>();
            var vecs = bps.Select(b => b.MachineCounts).ToList();
            for (int i = 0; i < bps.Count; i++)
                for (int j = i + 1; j < bps.Count; j++)
                {
                    var a = bps[i]; var b = bps[j];
                    if (a.Parts.Count == 0 || b.Parts.Count == 0) continue;
                    if (a.ContentHash != null && a.ContentHash == b.ContentHash) { res.Add(new DupPair { A = a, B = b, Similarity = 1, Exact = true }); continue; }
                    double sim = Similarity(vecs[i], vecs[j]);
                    if (sim >= threshold) res.Add(new DupPair { A = a, B = b, Similarity = sim });
                }
            return res.OrderByDescending(p => p.Exact).ThenByDescending(p => p.Similarity).ToList();
        }

        /// <summary>Shared buildings over all buildings (weighted Jaccard on building counts).</summary>
        public static double Similarity(Dictionary<string, int> a, Dictionary<string, int> b)
        {
            double inter = 0, union = 0;
            foreach (var k in a.Keys.Union(b.Keys))
            {
                int x = a.GetValueOrDefault(k), y = b.GetValueOrDefault(k);
                inter += Math.Min(x, y); union += Math.Max(x, y);
            }
            return union == 0 ? 0 : inter / union;
        }
    }

    /// <summary>Talks to the clan blueprint library at map.aceclan.lol/blueprints.</summary>
    public sealed class ShareClient
    {
        public string BaseUrl = "https://map.aceclan.lol";
        public string PageUrl => BaseUrl.TrimEnd('/') + "/blueprints";
        static readonly HttpClient Http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };

        public sealed class Result { public bool Ok; public string Error; public string Name; public int Status; }
        public sealed class Remote { public string Name; public string By; public string Note; public string Tags; public DateTime Modified; }

        public async Task<Result> Upload(BlueprintInfo bp, string by, string tags, string note, bool overwrite)
        {
            using var form = new MultipartFormDataContent();
            var sbp = new ByteArrayContent(await File.ReadAllBytesAsync(bp.SbpPath));
            form.Add(sbp, "sbp", System.IO.Path.GetFileName(bp.SbpPath));
            if (File.Exists(bp.CfgPath)) form.Add(new ByteArrayContent(await File.ReadAllBytesAsync(bp.CfgPath)), "sbpcfg", System.IO.Path.GetFileName(bp.CfgPath));
            form.Add(new StringContent(bp.Name), "name");
            if (!string.IsNullOrWhiteSpace(by)) form.Add(new StringContent(by), "by");
            if (!string.IsNullOrWhiteSpace(tags)) form.Add(new StringContent(tags), "tags");
            if (!string.IsNullOrWhiteSpace(note)) form.Add(new StringContent(note), "note");
            if (overwrite) form.Add(new StringContent("1"), "overwrite");
            try
            {
                var resp = await Http.PostAsync(BaseUrl.TrimEnd('/') + "/api/blueprints/upload", form);
                var text = await resp.Content.ReadAsStringAsync();
                var r = new Result { Status = (int)resp.StatusCode, Ok = resp.IsSuccessStatusCode };
                try
                {
                    using var doc = JsonDocument.Parse(text);
                    if (doc.RootElement.TryGetProperty("ok", out var ok)) r.Ok = ok.ValueKind == JsonValueKind.True;
                    if (doc.RootElement.TryGetProperty("error", out var er)) r.Error = er.GetString();
                    if (doc.RootElement.TryGetProperty("name", out var nm)) r.Name = nm.GetString();
                }
                catch { if (!r.Ok) r.Error = $"The library answered {(int)resp.StatusCode}."; }
                if (!r.Ok && r.Error == null) r.Error = resp.StatusCode switch
                {
                    System.Net.HttpStatusCode.Conflict => "A blueprint with that name is already in the library.",
                    System.Net.HttpStatusCode.TooManyRequests => "Too many uploads for now; try again in a bit.",
                    System.Net.HttpStatusCode.NotFound => "The library isn't switched on yet on the server.",
                    _ => $"The library answered {(int)resp.StatusCode}."
                };
                return r;
            }
            catch (Exception e) { return new Result { Ok = false, Error = "Couldn't reach the library: " + e.Message }; }
        }

        public async Task<List<Remote>> List()
        {
            var text = await Http.GetStringAsync(BaseUrl.TrimEnd('/') + "/api/blueprints");
            using var doc = JsonDocument.Parse(text);
            var list = new List<Remote>();
            if (doc.RootElement.TryGetProperty("blueprints", out var arr) && arr.ValueKind == JsonValueKind.Array)
                foreach (var e in arr.EnumerateArray())
                {
                    var r = new Remote
                    {
                        Name = S(e, "name"), By = S(e, "by"), Note = S(e, "note"),
                        Tags = e.TryGetProperty("tags", out var t) ? (t.ValueKind == JsonValueKind.Array ? string.Join(", ", t.EnumerateArray().Select(x => x.ToString())) : t.ToString()) : ""
                    };
                    if (e.TryGetProperty("modified", out var m))
                    {
                        if (m.ValueKind == JsonValueKind.Number) r.Modified = DateTimeOffset.FromUnixTimeMilliseconds((long)(m.GetDouble() > 1e11 ? m.GetDouble() : m.GetDouble() * 1000)).LocalDateTime;
                        else if (DateTime.TryParse(m.ToString(), out var dt)) r.Modified = dt;
                    }
                    if (!string.IsNullOrEmpty(r.Name)) list.Add(r);
                }
            return list;
        }
        static string S(JsonElement e, string k) => e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : "";

        public async Task Download(string name, string folder)
        {
            string clean = Library.CleanName(name);
            if (clean.Length == 0) throw new IOException("Bad blueprint name from the library.");
            Directory.CreateDirectory(folder);
            foreach (var ext in new[] { "sbp", "sbpcfg" })
            {
                var url = $"{BaseUrl.TrimEnd('/')}/api/blueprints/file?name={Uri.EscapeDataString(name)}&ext={ext}";
                var resp = await Http.GetAsync(url);
                if (!resp.IsSuccessStatusCode) { if (ext == "sbpcfg") continue; throw new IOException($"The library answered {(int)resp.StatusCode} for {name}."); }
                var bytes = await resp.Content.ReadAsByteArrayAsync();
                await File.WriteAllBytesAsync(System.IO.Path.Combine(folder, clean + "." + ext), bytes);
            }
        }

        public string LinkFor(string name) => PageUrl + "#bp=server:" + Uri.EscapeDataString(name);
    }

    /// <summary>The app's own settings: blueprints kept in sync with the library, uploader name, folders.</summary>
    public sealed class Settings
    {
        public string UploaderName { get; set; } = "";
        public string LibraryUrl { get; set; } = "https://map.aceclan.lol";
        public string BlueprintsRoot { get; set; } = "";
        /// <summary>world folder open when the app was last closed</summary>
        public string LastSession { get; set; } = "";
        public bool PictureView { get; set; }
        /// <summary>use the real models read from the player's own installed game (cached on this PC)</summary>
        public bool RealModels { get; set; } = true;
        public Dictionary<string, string> SaveForSession { get; set; } = new Dictionary<string, string>();
        /// <summary>session folder -> blueprint name -> content hash last uploaded</summary>
        public Dictionary<string, Dictionary<string, string>> Synced { get; set; } = new Dictionary<string, Dictionary<string, string>>();

        /// <summary>the player's own sorting rules, first match wins (Core/SortRules.cs)</summary>
        public List<SortRule> Rules { get; set; } = new List<SortRule>();
        /// <summary>session folder -> blueprint names already seen there, so new ones can be marked</summary>
        public Dictionary<string, List<string>> Seen { get; set; } = new Dictionary<string, List<string>>();
        /// <summary>keep an older copy of a blueprint each time its file changes (Core/Versions.cs)</summary>
        public bool KeepCopies { get; set; } = true;
        /// <summary>automatic backups kept: the newest N, plus one a day for BackupDays days</summary>
        public int BackupKeep { get; set; } = 20;
        public int BackupDays { get; set; } = 30;

        static string FilePath => System.IO.Path.Combine(Library.AppDir, "settings.json");
        public static Settings Load()
        {
            try { if (File.Exists(FilePath)) return JsonSerializer.Deserialize<Settings>(File.ReadAllText(FilePath)) ?? new Settings(); }
            catch { }
            return new Settings();
        }
        public void Save()
        {
            try { File.WriteAllText(FilePath, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true })); } catch { }
        }
        public Dictionary<string, string> SyncedFor(string session)
        {
            if (!Synced.TryGetValue(session, out var d)) Synced[session] = d = new Dictionary<string, string>();
            return d;
        }
    }
}
