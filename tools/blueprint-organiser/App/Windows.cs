using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using AceBlueprints.Core;

namespace AceBlueprints.App
{
    sealed class AutoSortDialog : DarkDialog
    {
        readonly ListView lv = new ListView { Dock = DockStyle.Fill, View = View.Details, CheckBoxes = true, FullRowSelect = true };
        readonly CheckBox onlyUnsorted = new CheckBox { Text = "Only blueprints that aren't sorted yet", Checked = true, AutoSize = true, Dock = DockStyle.Top };
        readonly List<BlueprintInfo> all; readonly Func<string, string> where;
        readonly List<SortRule> rules;
        public List<(BlueprintInfo bp, string cat, string sub)> Chosen = new List<(BlueprintInfo, string, string)>();

        public AutoSortDialog(List<BlueprintInfo> bps, Func<string, string> whereIs, List<SortRule> sortRules = null)
            : base("Auto-sort", "Suggested places: your own sort rules first, then a guess from what each blueprint makes and holds. Untick any you don't want; double-click a row to change its place.", new Size(960, 600))
        {
            all = bps; where = whereIs; rules = sortRules ?? new List<SortRule>();
            lv.Columns.Add("Blueprint", 260); lv.Columns.Add("Now in", 170); lv.Columns.Add("Category", 150); lv.Columns.Add("Sub-category", 200); lv.Columns.Add("Why", 110);
            Body.Controls.Add(lv); Body.Controls.Add(onlyUnsorted);
            onlyUnsorted.CheckedChanged += (s, e) => Fill();
            lv.DoubleClick += (s, e) =>
            {
                if (lv.SelectedItems.Count == 0) return;
                var it = lv.SelectedItems[0];
                var c = Ask.Text(this, "Category", "Category:", it.SubItems[2].Text); if (string.IsNullOrWhiteSpace(c)) return;
                var sb = Ask.Text(this, "Sub-category", "Sub-category:", it.SubItems[3].Text); if (string.IsNullOrWhiteSpace(sb)) return;
                it.SubItems[2].Text = c; it.SubItems[3].Text = sb; it.Checked = true;
            };
            var ok = Theme.Btn("Put them there", (s, e) =>
            {
                foreach (ListViewItem it in lv.Items) if (it.Checked) Chosen.Add(((BlueprintInfo)it.Tag, it.SubItems[2].Text, it.SubItems[3].Text));
                DialogResult = DialogResult.OK;
            }, true);
            Buttons.Controls.Add(ok);
            Buttons.Controls.Add(Theme.Btn("Cancel", (s, e) => DialogResult = DialogResult.Cancel));
            Buttons.Controls.Add(Theme.Btn("Tick none", (s, e) => { foreach (ListViewItem it in lv.Items) it.Checked = false; }));
            Buttons.Controls.Add(Theme.Btn("Tick all", (s, e) => { foreach (ListViewItem it in lv.Items) it.Checked = true; }));
            Fill();
        }

        void Fill()
        {
            lv.BeginUpdate(); lv.Items.Clear();
            var placed = all.Select(b => (b, p: SortRule.Place(b, rules))).OrderBy(x => x.p.Category).ThenBy(x => x.b.Name);
            foreach (var (b, p) in placed)
            {
                var now = where(b.Name);
                if (onlyUnsorted.Checked && now != "Undefined" && now != "") continue;
                var it = new ListViewItem(b.Name) { Tag = b, Checked = true };
                it.SubItems.Add(now); it.SubItems.Add(p.Category); it.SubItems.Add(p.Sub);
                it.SubItems.Add(p.Rule != null ? "your rule" : "guess");
                lv.Items.Add(it);
            }
            lv.EndUpdate();
        }
    }

    sealed class DuplicatesDialog : DarkDialog
    {
        readonly ListView lv = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, MultiSelect = false };
        readonly PreviewBox a = new PreviewBox { Dock = DockStyle.Fill }, b = new PreviewBox { Dock = DockStyle.Fill };
        public List<string> ToDelete = new List<string>();

        public DuplicatesDialog(List<Library.DupPair> pairs)
            : base("Find duplicates", $"{pairs.Count} pair(s) of blueprints that are the same or nearly the same (90%+ of the same buildings).", new Size(980, 640))
        {
            lv.Columns.Add("Blueprint", 280); lv.Columns.Add("Looks like", 280); lv.Columns.Add("Match", 120); lv.Columns.Add("Buildings", 120);
            foreach (var p in pairs)
            {
                var it = new ListViewItem(p.A.Name) { Tag = p };
                it.SubItems.Add(p.B.Name);
                it.SubItems.Add(p.Exact ? "identical" : $"{p.Similarity:P0}");
                it.SubItems.Add($"{p.A.Parts.Count} / {p.B.Parts.Count}");
                lv.Items.Add(it);
            }
            var pics = new TableLayoutPanel { Dock = DockStyle.Bottom, Height = 250, ColumnCount = 2 };
            pics.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50)); pics.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 50));
            pics.Controls.Add(a, 0, 0); pics.Controls.Add(b, 1, 0);
            Body.Controls.Add(lv); Body.Controls.Add(pics);
            lv.SelectedIndexChanged += (s, e) => { if (Pair is Library.DupPair p) { a.Blueprint = p.A; b.Blueprint = p.B; } };
            Buttons.Controls.Add(Theme.Btn("Close", (s, e) => DialogResult = DialogResult.OK, true));
            Buttons.Controls.Add(Theme.Btn("Delete right one", (s, e) => Mark(false)));
            Buttons.Controls.Add(Theme.Btn("Delete left one", (s, e) => Mark(true)));
            if (lv.Items.Count > 0) lv.Items[0].Selected = true;
        }
        Library.DupPair Pair => lv.SelectedItems.Count > 0 ? lv.SelectedItems[0].Tag as Library.DupPair : null;
        void Mark(bool left)
        {
            var p = Pair; if (p == null) return;
            var name = left ? p.A.Name : p.B.Name;
            if (!ToDelete.Contains(name)) ToDelete.Add(name);
            foreach (ListViewItem it in lv.Items.Cast<ListViewItem>().ToList())
                if (it.Tag is Library.DupPair q && (q.A.Name == name || q.B.Name == name)) lv.Items.Remove(it);
            Header.Text = $"{ToDelete.Count} marked to delete (moved to the Deleted folder when you close this).";
        }
    }

    sealed class BackupsDialog : DarkDialog
    {
        readonly ListBox lb = new ListBox { Dock = DockStyle.Fill, IntegralHeight = false };
        readonly List<string> saves;
        public BackupsDialog(IWin32Window owner, List<string> currentSaves)
            : base("Backups", "Back up now saves every world's blueprints (kept until you delete it). Before each menu save the app also backs up that world and its save; of those it keeps the last 20 plus one a day for a month.", new Size(760, 480))
        {
            saves = currentSaves;
            Body.Controls.Add(lb);
            Buttons.Controls.Add(Theme.Btn("Close", (s, e) => Close()));
            Buttons.Controls.Add(Theme.Btn("Open folder", (s, e) => Process.Start("explorer.exe", Library.BackupsDir)));
            Buttons.Controls.Add(Theme.Btn("Restore saves", (s, e) => Restore(false, true)));
            Buttons.Controls.Add(Theme.Btn("Restore blueprints", (s, e) => Restore(true, false)));
            Buttons.Controls.Add(Theme.Btn("Back up now", (s, e) =>
            {
                try { var z = Library.Backup(saves, "by hand"); Fill(); Ask.Info(this, "Backed up to\n" + z); }
                catch (Exception ex) { Ask.Error(this, "Backup failed: " + ex.Message); }
            }, true));
            Fill();
        }
        void Fill()
        {
            lb.Items.Clear();
            foreach (var z in Library.Backups()) lb.Items.Add(new Item { Path = z });
        }
        sealed class Item { public string Path; public override string ToString() => $"{System.IO.Path.GetFileNameWithoutExtension(Path)}   ({new FileInfo(Path).Length / 1024:N0} KB)"; }
        void Restore(bool bps, bool sv)
        {
            if (!(lb.SelectedItem is Item it)) { Ask.Info(this, "Pick a backup first."); return; }
            if (Library.GameRunning()) { Ask.Error(this, "Close Satisfactory before restoring."); return; }
            string what = bps ? "all blueprint folders" : "the saves in this backup";
            if (!Ask.YesNo(this, $"Put back {what} from {System.IO.Path.GetFileNameWithoutExtension(it.Path)}?\n\nFiles in the backup replace the ones on disk. Files that aren't in the backup are left alone. A backup of how things are now is made first.")) return;
            try { Library.Restore(it.Path, bps, sv); Fill(); Ask.Info(this, "Restored. Pick the world again in the main window to see it."); }
            catch (Exception ex) { Ask.Error(this, "Restore failed: " + ex.Message); }
        }
    }

    sealed class ShareDialog : DarkDialog
    {
        readonly TextBox by = new TextBox { Width = 420 }, tags = new TextBox { Width = 420 }, note = new TextBox { Width = 420, Multiline = true, Height = 70 };
        readonly CheckBox sync = new CheckBox { Text = "Keep in sync: upload my changes to it later", Checked = true, AutoSize = true };
        public string By => by.Text.Trim(); public string Tags => tags.Text.Trim(); public string Note => note.Text.Trim(); public bool KeepInSync => sync.Checked;
        public ShareDialog(List<BlueprintInfo> bps, string lastBy, string page)
            : base("Share to the clan library", $"Upload {(bps.Count == 1 ? bps[0].Name : bps.Count + " blueprints")} to {page.Replace("https://", "")}. Anyone in the clan can then download it.", new Size(520, 400))
        {
            var t = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false };
            by.Text = lastBy ?? "";
            if (bps.Count == 1) { var s = Names.Suggest(bps[0]); tags.Text = $"{s.Category}, {s.Sub}"; }
            t.Controls.Add(Theme.Lbl("Your name")); t.Controls.Add(by);
            t.Controls.Add(Theme.Lbl("Tags (comma separated; blank = auto)")); t.Controls.Add(tags);
            t.Controls.Add(Theme.Lbl("Note (blank = first line of its description)")); t.Controls.Add(note);
            t.Controls.Add(sync);
            Body.Controls.Add(t);
            var ok = Theme.Btn("Share", (s, e) => DialogResult = DialogResult.OK, true);
            Buttons.Controls.Add(ok); Buttons.Controls.Add(Theme.Btn("Cancel", (s, e) => DialogResult = DialogResult.Cancel));
            AcceptButton = ok;
        }
    }

    sealed class LibraryDialog : DarkDialog
    {
        readonly ListView lv = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, CheckBoxes = true };
        readonly ShareClient client; readonly string folder;
        public int Downloaded;
        public LibraryDialog(ShareClient c, string sessionFolder)
            : base("Clan library", $"Blueprints on {c.PageUrl.Replace("https://", "")}. Tick the ones you want and download them into {Path.GetFileName(sessionFolder)}.", new Size(860, 560))
        {
            client = c; folder = sessionFolder;
            lv.Columns.Add("Blueprint", 280); lv.Columns.Add("By", 120); lv.Columns.Add("Tags", 180); lv.Columns.Add("Changed", 120); lv.Columns.Add("Here?", 80);
            Body.Controls.Add(lv);
            Buttons.Controls.Add(Theme.Btn("Close", (s, e) => Close()));
            Buttons.Controls.Add(Theme.Btn("Open the library page", (s, e) => Process.Start(new ProcessStartInfo(client.PageUrl) { UseShellExecute = true })));
            Buttons.Controls.Add(Theme.Btn("Download ticked", async (s, e) =>
            {
                var names = lv.Items.Cast<ListViewItem>().Where(i => i.Checked).Select(i => i.Text).ToList();
                if (names.Count == 0) return;
                var exists = names.Where(n => File.Exists(Path.Combine(folder, Library.CleanName(n) + ".sbp"))).ToList();
                if (exists.Count > 0 && !Ask.YesNo(this, $"{exists.Count} of these are already in this world and will be replaced ({string.Join(", ", exists.Take(4))}). Go on?")) return;
                foreach (var n in names)
                {
                    try { await client.Download(n, folder); Downloaded++; }
                    catch (Exception ex) { Ask.Error(this, $"{n}: {ex.Message}"); }
                }
                Header.Text = $"Downloaded {Downloaded}. They'll show under Undefined until you sort them.";
                await Fill();
            }, true));
            Shown += async (s, e) => await Fill();
        }
        async System.Threading.Tasks.Task Fill()
        {
            lv.Items.Clear();
            try
            {
                var items = await client.List();
                foreach (var r in items.OrderBy(r => r.Name))
                {
                    var it = new ListViewItem(r.Name);
                    it.SubItems.Add(r.By); it.SubItems.Add(r.Tags);
                    it.SubItems.Add(r.Modified == default ? "" : r.Modified.ToString("d MMM yy HH:mm"));
                    it.SubItems.Add(File.Exists(Path.Combine(folder, Library.CleanName(r.Name) + ".sbp")) ? "yes" : "");
                    lv.Items.Add(it);
                }
                if (items.Count == 0) Header.Text = "The library is empty so far.";
            }
            catch (Exception ex)
            {
                Header.Text = "Couldn't reach the library (the server or its mod may be off): " + ex.Message;
            }
        }
    }
}
