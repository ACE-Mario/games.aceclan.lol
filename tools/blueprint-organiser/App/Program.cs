using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

namespace AceBlueprints.App
{
    static class Program
    {
        [STAThread]
        static int Main(string[] args)
        {
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
            Application.EnableVisualStyles();
            Native.AppDark();
            Application.SetCompatibleTextRenderingDefault(false);
            quiet = RenderJob.Wanted(args);             // a hidden render never shows a message box
            Application.ThreadException += (s, e) => Crash(e.Exception);
            AppDomain.CurrentDomain.UnhandledException += (s, e) => Crash(e.ExceptionObject as Exception);
            try { MainForm.AppIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            // game numbers for search words, power and the cost check (both files are built into the exe)
            try
            {
                var asm = typeof(Program).Assembly;
                using var g = asm.GetManifestResourceStream("viewer/satisfactory/blueprints/game.json");
                using var c = asm.GetManifestResourceStream("data/buildcosts.json");
                if (g != null) Core.GameData.Current = Core.GameData.Load(g, c);
            }
            catch { }   // without it those features just stay quiet
            // --render: hidden pictures of blueprints, no window (App/RenderJob.cs)
            if (RenderJob.Wanted(args)) { var job = new RenderJob(args); Application.Run(job); return job.ExitCode; }
            Application.Run(new MainForm());
            return 0;
        }

        static bool quiet;

        static void Crash(Exception e)
        {
            try
            {
                var log = Path.Combine(Core.Library.AppDir, "crash.log");
                File.AppendAllText(log, $"{DateTime.Now}\n{e}\n\n");
                if (quiet) Environment.Exit(99);
                MessageBox.Show("Something went wrong:\n\n" + e?.Message + "\n\nDetails were written to " + log, "ACE Blueprint Organiser", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch { }
        }
    }
}
