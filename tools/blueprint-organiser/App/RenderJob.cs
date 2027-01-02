using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using System.Windows.Forms;
using AceBlueprints.Core;
using AceBlueprints.Models;

namespace AceBlueprints.App
{
    /// <summary>
    /// Headless pictures of blueprints, for checking generated .sbp files before they go to the server:
    ///
    ///   "ACE Blueprint Organiser.exe" --render &lt;file.sbp | folder&gt; [...] --out &lt;folder&gt;
    ///        [--views iso,top,front,side,back,left,iso2,iso3,iso4,low] [--size 1600x1000] [--jpeg]
    ///        [--slots &lt;slots.json&gt;] [--no-models]
    ///
    /// Runs fully hidden (no window on screen, nothing in the taskbar, no console): the 3D page sits in an off-screen
    /// window, the real game models come from this PC's own model cache (read from the installed game, as in the app),
    /// and every blueprint gives "&lt;name&gt; - &lt;view&gt;.png" plus "&lt;name&gt;.json" (part counts, paint used, checks).
    /// "render.log" in the out folder says what happened; "done.txt" appears last, so a script can wait for it.
    /// The exit code is the number of blueprints that failed.
    /// </summary>
    sealed class RenderJob : Form
    {
        readonly Viewer3D view = new Viewer3D { Dock = DockStyle.Fill, RenderMode = true };
        readonly List<string> files = new List<string>();
        string outDir;
        string[] views = { "iso", "top", "front", "iso2" };
        int w = 1600, h = 1000, failed;
        bool jpeg, models = true;
        JsonNode slots;
        StreamWriter log;
        TaskCompletionSource<JsonElement> waiting;
        public int ExitCode => failed;

        /// <summary>true when the command line asks for a render (Program runs this instead of the window).</summary>
        public static bool Wanted(string[] args) => args.Any(a => a.Equals("--render", StringComparison.OrdinalIgnoreCase));

        public RenderJob(string[] args)
        {
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                string Next() => i + 1 < args.Length ? args[++i] : "";
                switch (a.ToLowerInvariant())
                {
                    case "--render": break;
                    case "--out": outDir = Next(); break;
                    case "--views": views = Next().Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(v => v == "side" ? "right" : v).ToArray(); break;
                    case "--size": { var p = Next().Split('x'); if (p.Length == 2 && int.TryParse(p[0], out var pw) && int.TryParse(p[1], out var ph)) { w = pw; h = ph; } break; }
                    case "--jpeg": jpeg = true; break;
                    case "--no-models": models = false; break;
                    case "--slots": try { slots = JsonNode.Parse(File.ReadAllText(Next())); } catch { } break;
                    default:
                        if (Directory.Exists(a)) files.AddRange(Directory.GetFiles(a, "*.sbp").OrderBy(x => x));
                        else if (File.Exists(a)) files.Add(a);
                        break;
                }
            }
            outDir ??= Path.Combine(Environment.CurrentDirectory, "renders");
            Directory.CreateDirectory(outDir);
            try { File.Delete(Path.Combine(outDir, "done.txt")); } catch { }
            log = new StreamWriter(Path.Combine(outDir, "render.log"), false) { AutoFlush = true };
            Log($"{files.Count} blueprint(s), views {string.Join(",", views)}, {w}x{h}");

            // a window that never shows: off screen, no taskbar button, never takes focus
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
            Location = new Point(-20000, -20000); ClientSize = new Size(w, h);
            Controls.Add(view);
            view.Failed += msg => { Log("3D view failed: " + msg); failed = Math.Max(1, files.Count); Finish(); };
            view.Rendered += m => waiting?.TrySetResult(m);
            bool started = false;
            view.ReadyNow += async () => { if (started) return; started = true; await Run(); };
        }
        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= 0x08000000 | 0x80; return cp; } }   // no-activate, tool window

        void Log(string s) { try { log?.WriteLine($"{DateTime.Now:HH:mm:ss} {s}"); } catch { } }

        async Task Run()
        {
            try
            {
                if (files.Count == 0) { Log("no .sbp files given"); Finish(); return; }
                // the real models every blueprint here needs (read from the installed game into the local cache)
                if (models)
                {
                    var classes = files.SelectMany(f => { try { return BlueprintInfo.Load(f).Parts.Select(p => p.Class); } catch { return Enumerable.Empty<string>(); } })
                        .Where(c => c != null && c.StartsWith("Build_")).Distinct().ToList();
                    string dir = null;
                    try { dir = await GameModels.EnsureAsync(classes, null, default); } catch (Exception e) { Log("game models: " + e.Message); }
                    if (dir != null) { Viewer3D.UseModels(dir, File.ReadAllText(Path.Combine(dir, "manifest.json"))); Log("game models: " + dir); }
                    else Log("game models: not available, drawing ACE's own models");
                }
                int n = 0;
                foreach (var f in files)
                {
                    string name = Path.GetFileNameWithoutExtension(f);
                    var t0 = DateTime.Now;
                    try
                    {
                        waiting = new TaskCompletionSource<JsonElement>();
                        view.Render(new
                        {
                            type = "render", key = (++n).ToString(), name, views, w, h, slots,
                            sbp = Convert.ToBase64String(File.ReadAllBytes(f)),
                            cfg = File.Exists(Path.ChangeExtension(f, ".sbpcfg")) ? Convert.ToBase64String(File.ReadAllBytes(Path.ChangeExtension(f, ".sbpcfg"))) : "",
                            format = jpeg ? "jpeg" : "png",
                        });
                        var done = await Task.WhenAny(waiting.Task, Task.Delay(TimeSpan.FromMinutes(3)));
                        if (done != waiting.Task) throw new TimeoutException("no picture after 3 minutes");
                        var r = waiting.Task.Result;
                        if (r.TryGetProperty("error", out var err)) throw new Exception(err.GetString());
                        int pics = 0;
                        foreach (var im in r.GetProperty("images").EnumerateArray())
                        {
                            string data = im.GetProperty("data").GetString();
                            File.WriteAllBytes(Path.Combine(outDir, $"{Safe(name)} - {im.GetProperty("view").GetString()}.{(jpeg ? "jpg" : "png")}"), Convert.FromBase64String(data.Substring(data.IndexOf(',') + 1)));
                            pics++;
                        }
                        // the report without the pictures
                        var rep = JsonNode.Parse(r.GetRawText()).AsObject(); rep.Remove("images"); rep.Remove("type"); rep.Remove("key");
                        File.WriteAllText(Path.Combine(outDir, Safe(name) + ".json"), rep.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
                        Log($"{name}: {pics} pictures in {(DateTime.Now - t0).TotalSeconds:0.0} s");
                    }
                    catch (Exception e) { failed++; Log($"{name}: FAILED {e.Message}"); }
                }
            }
            catch (Exception e) { failed = Math.Max(failed, 1); Log("render: " + e); }
            Finish();
        }

        static string Safe(string s) => string.Concat(s.Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '_' : c));

        bool finished;
        void Finish()
        {
            if (finished) return; finished = true;
            Log($"done, {failed} failed");
            try { File.WriteAllText(Path.Combine(outDir, "done.txt"), failed.ToString()); } catch { }
            try { log?.Dispose(); } catch { }
            BeginInvoke(new Action(Close));
        }
    }
}
