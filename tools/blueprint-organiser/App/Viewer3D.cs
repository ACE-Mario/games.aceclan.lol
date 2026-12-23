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

        static Task<CoreWebView2Environment> env;
        static string folder;

        public Viewer3D()
        {
            BackColor = Color.FromArgb(20, 22, 27);
            Controls.Add(web);
            HandleCreated += async (s, e) => await Init();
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
                core.NewWindowRequested += (s, e) => e.Handled = true;
                core.WebMessageReceived += OnMessage;
                core.ProcessFailed += (s, e) => { ready = false; Ok = false; Failed?.Invoke("The 3D view stopped (" + e.ProcessFailedKind + ")."); };
                core.Navigate("https://viewer.ace/viewer.html");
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
                        if (pending != null) Show(pending);
                        break;
                    case "error": Failed?.Invoke(m.GetProperty("message").GetString()); break;
                    case "stats": Stats?.Invoke(ReadStats(m)); break;
                    case "picture": Picture?.Invoke(m.GetProperty("name").GetString(), m.GetProperty("data").GetString()); break;
                    case "big": BigWanted?.Invoke(); break;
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
