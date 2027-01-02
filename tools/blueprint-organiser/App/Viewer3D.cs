using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json;
using System.Threading.Tasks;
using System.Windows.Forms;
using AceBlueprints.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AceBlueprints.App
{
    /// <summary>What the 3D page worked out about a blueprint (items per minute, power).</summary>
    sealed class BpStats
    {
        public string Name, Error;
        public double Power, Generates;
        public int Machines, Belts, Pipes;
        public List<(string Name, double PerMin, bool Liquid)> Ins = new List<(string, double, bool)>(), Outs = new List<(string, double, bool)>();
    }

    /// <summary>
    /// The spinnable 3D view: a WebView2 page running the same renderer and ACE's own machine models as the
    /// 3D view on map.aceclan.lol (satisfactory/3d/), fed the blueprint's own files. The page's files are built
    /// into the exe and unpacked to LocalAppData. If WebView2 isn't installed, Failed fires and the app keeps
    /// its flat preview.
    /// </summary>
    sealed class Viewer3D : Control
    {
        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(20, 22, 27) };
        bool ready;
        BlueprintInfo pending;
        public bool Ok { get; private set; }
        public event Action<string> Failed;
        public event Action<BpStats> Stats;
        public event Action<string, string> Picture;    // name, data: URL
        public event Action BigWanted;
        public event Action<string, string> ThumbDone;  // key, data: URL (null if it failed)
        public bool ThumbMode;
        /// <summary>Headless pictures (RenderJob): the page keeps its last frame and answers "render" messages.</summary>
        public bool RenderMode;
        public event Action<JsonElement> Rendered;
        public void Render(object message) => web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(message));

        static Task<CoreWebView2Environment> env;
        static string folder;

        // Real game models (read from the person's own install into a local cache by Models/GameModels.cs).
        // Every live view gets them; null folder = ACE's own models.
        static string modelsFolder, modelsManifest;
        string mappedModelsRoot;
        static readonly List<Viewer3D> live = new List<Viewer3D>();
        // picture cache names: which build, and which set of models (new models = new pictures)
        public static string ModelsTag => modelsFolder == null ? "" : "-real-" + Path.GetFileName(modelsFolder.TrimEnd('\\', '/')) + "-" +
            Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(modelsManifest ?? ""))).Substring(0, 8).ToLowerInvariant();
        public static event Action ModelsChanged;
        public static void UseModels(string cacheFolder, string manifestJson)
        {
            modelsFolder = cacheFolder; modelsManifest = manifestJson;
            foreach (var v in live.ToList()) v.SendModels(true);
            ModelsChanged?.Invoke();
        }
        void SendModels(bool reshow)
        {
            var core = web.CoreWebView2;
            if (core == null || !ready) return;
            try
            {
                if (modelsFolder == null || modelsManifest == null) { core.PostWebMessageAsJson("{\"type\":\"models\"}"); }
                else
                {
                    // models.ace is mapped to the cache root before the page loads (a mapping added later isn't
                    // seen by a page that's already open), so the build's folder is a path under it
                    string base_ = "https://models.ace/";
                    string root = mappedModelsRoot != null ? Path.GetFullPath(mappedModelsRoot).TrimEnd('\\') + "\\" : null;
                    string full = Path.GetFullPath(modelsFolder).TrimEnd('\\') + "\\";
                    if (root != null && full.StartsWith(root, StringComparison.OrdinalIgnoreCase))
                        base_ += string.Join("/", full.Substring(root.Length).TrimEnd('\\').Split('\\').Select(Uri.EscapeDataString)) + "/";
                    else core.SetVirtualHostNameToFolderMapping("models.ace", modelsFolder, CoreWebView2HostResourceAccessKind.Allow);
                    core.PostWebMessageAsJson("{\"type\":\"models\",\"base\":" + JsonSerializer.Serialize(base_) + ",\"manifest\":" + modelsManifest + "}");
                }
                if (reshow && pending != null && !ThumbMode && !RenderMode) Show(pending);
            }
            catch { }
        }

        public Viewer3D()
        {
            BackColor = Color.FromArgb(20, 22, 27);
            Controls.Add(web);
            HandleCreated += async (s, e) => { live.Add(this); await Init(); };
            HandleDestroyed += (s, e) => live.Remove(this);
        }

        static string Unpack()
        {
            if (folder != null) return folder;
            var asm = Assembly.GetExecutingAssembly();
            var names = asm.GetManifestResourceNames().Where(n => n.StartsWith("viewer/")).ToList();
            string stamp = File.GetLastWriteTimeUtc(Environment.ProcessPath ?? AppContext.BaseDirectory).Ticks.ToString("x");
            string dir = Path.Combine(Library.LocalDir, "viewer");
            string mark = Path.Combine(dir, ".stamp");
            if (!File.Exists(mark) || File.ReadAllText(mark) != stamp || names.Any(n => !File.Exists(Path.Combine(dir, n.Substring(7)))))
            {
                foreach (var n in names)
                {
                    string dest = Path.Combine(dir, n.Substring(7).Replace('/', Path.DirectorySeparatorChar));
                    Directory.CreateDirectory(Path.GetDirectoryName(dest));
                    using var src = asm.GetManifestResourceStream(n);
                    using var fs = File.Create(dest);
                    src.CopyTo(fs);
                }
                File.WriteAllText(mark, stamp);
            }
            return folder = dir;
        }

        async Task Init()
        {
            try
            {
                string dir = Unpack();
                env ??= CoreWebView2Environment.CreateAsync(null, Path.Combine(Library.LocalDir, "WebView2"));
                await web.EnsureCoreWebView2Async(await env);
                var core = web.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.SetVirtualHostNameToFolderMapping("viewer.ace", dir, CoreWebView2HostResourceAccessKind.Allow);
                try
                {
                    string mr = AceBlueprints.Models.GameModels.CacheRoot;
                    Directory.CreateDirectory(mr);
                    core.SetVirtualHostNameToFolderMapping("models.ace", mr, CoreWebView2HostResourceAccessKind.Allow);
                    mappedModelsRoot = mr;
                }
                catch { mappedModelsRoot = null; }
                core.NewWindowRequested += (s, e) => e.Handled = true;
                core.WebMessageReceived += OnMessage;
                core.ProcessFailed += (s, e) => { ready = false; Ok = false; Failed?.Invoke("The 3D view stopped (" + e.ProcessFailedKind + ")."); };
                core.Navigate("https://viewer.ace/viewer.html" + (RenderMode ? "?render" : ThumbMode ? "?thumb" : ""));
            }
            catch (Exception ex)
            {
                Ok = false;
                Failed?.Invoke(ex is WebView2RuntimeNotFoundException
                    ? "The 3D view needs Microsoft Edge WebView2 (it comes with Windows 11). Showing the flat picture instead."
                    : "The 3D view couldn't start: " + ex.Message);
            }
        }

        void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                using var doc = JsonDocument.Parse(e.WebMessageAsJson);
                var m = doc.RootElement;
                string type = m.GetProperty("type").GetString();
                switch (type)
                {
                    case "ready":
                        ready = true; Ok = m.TryGetProperty("ok", out var ok) && ok.GetBoolean();
                        if (!Ok) { Failed?.Invoke("This PC's graphics can't draw the 3D view. Showing the flat picture instead."); return; }
                        SendModels(false);
                        if (pending != null) Show(pending);
                        ReadyNow?.Invoke();
                        break;
                    case "error": Failed?.Invoke(m.GetProperty("message").GetString()); break;
                    case "stats": Stats?.Invoke(ReadStats(m)); break;
                    case "picture": Picture?.Invoke(m.GetProperty("name").GetString(), m.GetProperty("data").GetString()); break;
                    case "big": BigWanted?.Invoke(); break;
                    case "rendered": Rendered?.Invoke(m.Clone()); break;
                    case "thumb":
                        ThumbDone?.Invoke(m.GetProperty("key").GetString(), m.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.String ? d.GetString() : null);
                        break;
                }
            }
            catch { }
        }

        static BpStats ReadStats(JsonElement m)
        {
            var s = new BpStats { Name = m.GetProperty("name").GetString() };
            if (m.TryGetProperty("error", out var err)) { s.Error = err.GetString(); return s; }
            double D(string k) => m.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
            s.Power = D("power"); s.Generates = D("generates");
            s.Machines = (int)D("machines"); s.Belts = (int)D("belts"); s.Pipes = (int)D("pipes");
            void List(string k, List<(string, double, bool)> into)
            {
                if (!m.TryGetProperty(k, out var a) || a.ValueKind != JsonValueKind.Array) return;
                foreach (var x in a.EnumerateArray())
                    into.Add((x.GetProperty("name").GetString(), x.GetProperty("perMin").GetDouble(), x.TryGetProperty("liquid", out var l) && l.ValueKind == JsonValueKind.True));
            }
            List("ins", s.Ins); List("outs", s.Outs);
            return s;
        }

        public bool Ready => ready && Ok && web.CoreWebView2 != null;
        public void Thumb(string key, BlueprintInfo bp)
        {
            string sbp = Convert.ToBase64String(File.ReadAllBytes(bp.SbpPath));
            string cfg = File.Exists(bp.CfgPath) ? Convert.ToBase64String(File.ReadAllBytes(bp.CfgPath)) : "";
            web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "thumb", key, name = bp.Name, sbp, cfg }));
        }
        public event Action ReadyNow;

        public void Show(BlueprintInfo bp)
        {
            pending = bp;
            if (!ready || web.CoreWebView2 == null) return;
            if (bp == null) { web.CoreWebView2.PostWebMessageAsJson("{\"type\":\"clear\"}"); return; }
            try
            {
                string sbp = Convert.ToBase64String(File.ReadAllBytes(bp.SbpPath));
                string cfg = File.Exists(bp.CfgPath) ? Convert.ToBase64String(File.ReadAllBytes(bp.CfgPath)) : "";
                web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "show", name = bp.Name, sbp, cfg }));
            }
            catch (Exception ex) { Stats?.Invoke(new BpStats { Name = bp.Name, Error = ex.Message }); }
        }
    }

    /// <summary>
    /// Makes the picture-tile thumbnails with the real 3D models: a small window kept off screen (never in the
    /// taskbar, never takes focus), one blueprint at a time, cached by the blueprint's content hash.
    /// </summary>
    sealed class ThumbMaker : Form
    {
        readonly Viewer3D view = new Viewer3D { Dock = DockStyle.Fill, ThumbMode = true };
        readonly Queue<BlueprintInfo> queue = new Queue<BlueprintInfo>();
        BlueprintInfo busy;
        public event Action<BlueprintInfo, Image> Made;
        public static string CacheDir { get { var d = Path.Combine(Library.LocalDir, "thumbs"); Directory.CreateDirectory(d); return d; } }
        public static string CachePath(BlueprintInfo b) => b.ContentHash == null ? null : Path.Combine(CacheDir, b.ContentHash + Viewer3D.ModelsTag + ".jpg");

        public ThumbMaker()
        {
            FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
            Location = new Point(-6000, -6000); ClientSize = new Size(360, 360);
            Controls.Add(view);
            view.ReadyNow += Next;
            view.Failed += msg => { queue.Clear(); busy = null; };
            view.ThumbDone += (key, data) =>
            {
                var b = busy; busy = null;
                if (b != null && data != null)
                {
                    try
                    {
                        var bytes = Convert.FromBase64String(data.Substring(data.IndexOf(',') + 1));
                        var path = CachePath(b);
                        if (path != null) File.WriteAllBytes(path, bytes);
                        using var ms = new MemoryStream(bytes);
                        Made?.Invoke(b, Square(Image.FromStream(ms)));
                    }
                    catch { }
                }
                Next();
            };
        }
        protected override bool ShowWithoutActivation => true;
        protected override CreateParams CreateParams { get { var cp = base.CreateParams; cp.ExStyle |= 0x08000000 | 0x80; return cp; } }   // no-activate, tool window

        public static Image Square(Image src)
        {
            int s = Math.Min(src.Width, src.Height);
            var bmp = new Bitmap(160, 160);
            using var g = Graphics.FromImage(bmp);
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using var clip = Draw.Round(new RectangleF(0, 0, 160, 160), 10);
            g.SetClip(clip);
            g.DrawImage(src, new Rectangle(0, 0, 160, 160), new Rectangle((src.Width - s) / 2, (src.Height - s) / 2, s, s), GraphicsUnit.Pixel);
            src.Dispose();
            return bmp;
        }

        public void Make(IEnumerable<BlueprintInfo> list)
        {
            queue.Clear();
            foreach (var b in list) queue.Enqueue(b);
            if (!Visible) Show();
            Next();
        }
        void Next()
        {
            if (busy != null || !view.Ready) return;
            while (queue.Count > 0)
            {
                var b = queue.Dequeue();
                if (!File.Exists(b.SbpPath)) continue;
                busy = b;
                try { view.Thumb(b.Name, b); return; } catch { busy = null; }
            }
        }
    }

    /// <summary>The 3D view in its own big window.</summary>
    sealed class BigViewer : Form
    {
        public readonly Viewer3D View = new Viewer3D { Dock = DockStyle.Fill };
        public BigViewer(BlueprintInfo bp)
        {
            Text = bp.Name + "  ·  ACE Blueprint Organiser";
            Icon = MainForm.AppIcon;
            Size = new Size(1400, 900);
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Theme.Bg;
            Controls.Add(View);
            Native.DarkTitle(this);
            View.Show(bp);
            View.BigWanted += () => WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
            View.Failed += msg => Ask.Error(this, msg);
        }
    }
}
