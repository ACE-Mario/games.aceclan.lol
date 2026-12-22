using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;
using AceBlueprints.Core;

namespace AceBlueprints.App
{
    enum NodeKind { Category, Sub, Blueprint }
    sealed class NodeTag
    {
        public NodeKind Kind; public BpCategory Cat; public BpSubCategory Sub; public string Bp;
    }

    sealed class MainForm : Form
    {
        public static Icon AppIcon;
        readonly Settings settings = Settings.Load();
        ShareClient share;

        // state
        string sessionDir;                        // current blueprint folder
        List<BlueprintInfo> blueprints = new List<BlueprintInfo>();
        Dictionary<string, BlueprintInfo> byName = new Dictionary<string, BlueprintInfo>(StringComparer.OrdinalIgnoreCase);
        SaveFile save;                            // save the menu comes from (may be null)
        List<BpCategory> menu = new List<BpCategory>();
        bool dirty;

        // controls
        readonly ComboBox sessionBox = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 230 };
        readonly ComboBox saveBox = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 330 };
        readonly Button saveMenuBtn;
        readonly TreeView tree = new TreeView { Dock = DockStyle.Fill, AllowDrop = true, HideSelection = false, LabelEdit = false, ShowLines = false, FullRowSelect = true, ItemHeight = 24, Indent = 18 };
        readonly ListBox worlds = new ListBox { Dock = DockStyle.Fill, AllowDrop = true, IntegralHeight = false };
        readonly ListView list = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, AllowDrop = true, HideSelection = false, MultiSelect = true };
        readonly TextBox search = new TextBox { Dock = DockStyle.Fill, PlaceholderText = "Search names, machines, items, what it makes…" };
        readonly ComboBox filter = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 150 };
        readonly ImageList thumbs = new ImageList { ImageSize = new Size(96, 96), ColorDepth = ColorDepth.Depth32Bit };
        readonly PreviewBox preview = new PreviewBox { Dock = DockStyle.Fill };
        readonly RichTextBox details = new RichTextBox { Dock = DockStyle.Fill, ReadOnly = true, DetectUrls = false, ScrollBars = RichTextBoxScrollBars.Vertical };
        readonly Label menuNote = new Label { Dock = DockStyle.Top, AutoSize = false, Height = 40, Font = Theme.Small, ForeColor = Theme.Dim, Padding = new Padding(4, 2, 4, 2) };
        readonly ToolStripStatusLabel status = new ToolStripStatusLabel { Spring = true, TextAlign = ContentAlignment.MiddleLeft };
        readonly Label title = new Label { Text = "ACE Blueprint Organiser", Font = Theme.Title, AutoSize = true, ForeColor = Theme.Accent, Margin = new Padding(6, 6, 16, 3) };

        public MainForm()
        {
            Text = "ACE Blueprint Organiser";
            Icon = AppIcon;
            Size = new Size(1380, 860);
            MinimumSize = new Size(1000, 620);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Bg; ForeColor = Theme.Text; Font = Theme.Body;
            KeyPreview = true;
            AutoScaleDimensions = new SizeF(96F, 96F);
            AutoScaleMode = AutoScaleMode.Dpi;
            share = new ShareClient { BaseUrl = string.IsNullOrWhiteSpace(settings.LibraryUrl) ? "https://map.aceclan.lol" : settings.LibraryUrl };

            // ---- top bar ----
            var top = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(6, 6, 6, 2), WrapContents = true, BackColor = Theme.Panel };
            saveMenuBtn = Theme.Btn("Save menu to game", (s, e) => SaveMenu(), true);
            top.Controls.Add(title);
            top.Controls.Add(Theme.Lbl("World", Theme.Small, Theme.Dim));
            top.Controls.Add(sessionBox);
            top.Controls.Add(Theme.Lbl("Menu from save", Theme.Small, Theme.Dim));
            top.Controls.Add(saveBox);
            top.Controls.Add(Theme.Btn("Browse…", (s, e) => BrowseSave()));
            top.Controls.Add(saveMenuBtn);
            var top2 = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(6, 0, 6, 6), BackColor = Theme.Panel };
            top2.Controls.Add(Theme.Btn("Auto-sort…", (s, e) => AutoSort()));
            top2.Controls.Add(Theme.Btn("Find duplicates…", (s, e) => Duplicates()));
            top2.Controls.Add(Theme.Btn("Backups…", (s, e) => new BackupsDialog(this, CurrentSavePaths()).ShowDialog(this)));
            top2.Controls.Add(Theme.Btn("Clan library…", (s, e) => Library_()));
            top2.Controls.Add(Theme.Btn("Sync shared now", async (s, e) => await SyncShared(true)));
            top2.Controls.Add(Theme.Btn("Open blueprint folder", (s, e) => { if (sessionDir != null) Process.Start("explorer.exe", sessionDir); }));
            top2.Controls.Add(Theme.Btn("Other folder…", (s, e) => PickFolder()));
            top2.Controls.Add(Theme.Btn("Help", (s, e) => Help()));

            // ---- left: the in-game menu ----
            var left = new Panel { Dock = DockStyle.Fill, Padding = new Padding(6) };
            var menuTools = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true };
            menuTools.Controls.Add(Theme.Btn("+ Category", (s, e) => NewCategory()));
            menuTools.Controls.Add(Theme.Btn("+ Sub-category", (s, e) => NewSub()));
            menuTools.Controls.Add(Theme.Btn("Rename", (s, e) => RenameNode()));
            menuTools.Controls.Add(Theme.Btn("Delete", (s, e) => DeleteNode()));
            menuTools.Controls.Add(Theme.Btn("A–Z", (s, e) => SortNode()));
            menuTools.Controls.Add(Theme.Btn("▲", (s, e) => MoveNode(-1)));
            menuTools.Controls.Add(Theme.Btn("▼", (s, e) => MoveNode(1)));
            var worldsPanel = new Panel { Dock = DockStyle.Bottom, Height = 150, Padding = new Padding(0, 6, 0, 0) };
            worldsPanel.Controls.Add(worlds);
            worldsPanel.Controls.Add(new Label { Text = "Other worlds: drop blueprints here to copy them in", Dock = DockStyle.Top, Height = 20, Font = Theme.Small, ForeColor = Theme.Dim });
            left.Controls.Add(tree);
            left.Controls.Add(menuNote);
            left.Controls.Add(menuTools);
            left.Controls.Add(new Label { Text = "In-game menu", Dock = DockStyle.Top, Height = 24, Font = Theme.Bold });
            left.Controls.Add(worldsPanel);

            // ---- middle: blueprint list ----
            var mid = new Panel { Dock = DockStyle.Fill, Padding = new Padding(6) };
            var searchRow = new TableLayoutPanel { Dock = DockStyle.Top, Height = 32, ColumnCount = 3 };
            searchRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            searchRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            searchRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            searchRow.Controls.Add(search, 0, 0);
            searchRow.Controls.Add(filter, 1, 0);
            var viewBtn = Theme.Btn("Pictures", null);
            viewBtn.Click += (s, e) => { list.View = list.View == View.Details ? View.LargeIcon : View.Details; viewBtn.Text = list.View == View.Details ? "Pictures" : "List"; };
            searchRow.Controls.Add(viewBtn, 2, 0);
            filter.Items.AddRange(new object[] { "All blueprints", "Not sorted yet", "Shared to library", "Production", "Power", "Logistics", "Building" });
            filter.SelectedIndex = 0;
            list.Columns.Add("Name", 230);
            list.Columns.Add("In menu", 170);
            list.Columns.Add("Buildings", 70, HorizontalAlignment.Right);
            list.Columns.Add("Size", 60);
            list.Columns.Add("Changed", 110);
            list.LargeImageList = thumbs;
            mid.Controls.Add(list);
            mid.Controls.Add(searchRow);
            mid.Controls.Add(new Label { Text = "Blueprints in this world (drag onto the menu)", Dock = DockStyle.Top, Height = 24, Font = Theme.Bold });

            // ---- right: preview + details ----
            var right = new Panel { Dock = DockStyle.Fill, Padding = new Padding(6) };
            var rightSplit = new SplitContainer { Dock = DockStyle.Fill, Orientation = Orientation.Horizontal, BackColor = Theme.Bg };
            rightSplit.Panel1.Controls.Add(preview);
            var actions = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true };
            actions.Controls.Add(Theme.Btn("Share to library", async (s, e) => await ShareSelected(), true));
            actions.Controls.Add(Theme.Btn("Copy to world…", (s, e) => CopySelectedTo(null)));
            actions.Controls.Add(Theme.Btn("Rename", (s, e) => RenameBlueprint()));
            actions.Controls.Add(Theme.Btn("Delete", (s, e) => DeleteBlueprints()));
            rightSplit.Panel2.Controls.Add(details);
            rightSplit.Panel2.Controls.Add(actions);
            right.Controls.Add(rightSplit);

            var split1 = new SplitContainer { Dock = DockStyle.Fill, BackColor = Theme.Line, SplitterWidth = 3 };
            var split2 = new SplitContainer { Dock = DockStyle.Fill, BackColor = Theme.Line, SplitterWidth = 3 };
            split1.Panel1.Controls.Add(left);
            split1.Panel2.Controls.Add(split2);
            split2.Panel1.Controls.Add(mid);
            split2.Panel2.Controls.Add(right);
            split1.Panel1.BackColor = split1.Panel2.BackColor = split2.Panel1.BackColor = split2.Panel2.BackColor = Theme.Bg;

            var strip = new StatusStrip { Renderer = new DarkRenderer(), BackColor = Theme.Panel, ForeColor = Theme.Text, SizingGrip = false };
            strip.Items.Add(status);

            Controls.Add(split1);
            Controls.Add(top2);
            Controls.Add(top);
            Controls.Add(strip);
            Theme.Apply(this);
            menuNote.ForeColor = Theme.Dim;
            title.ForeColor = Theme.Accent;

            Load += (s, e) =>
            {
                try
                {
                    split1.SplitterDistance = Math.Min(420, split1.Width / 3);
                    split2.SplitterDistance = Math.Max(300, split2.Width - 440);
                    rightSplit.SplitterDistance = Math.Min(330, rightSplit.Height / 2);
                }
                catch { }
                LoadSessions();
            };
            FormClosing += (s, e) =>
            {
                if (dirty && !Ask.YesNo(this, "You've changed the menu but haven't saved it to the game. Close anyway?")) e.Cancel = true;
                settings.Save();
            };

            sessionBox.SelectedIndexChanged += (s, e) => { if (sessionBox.SelectedItem is SessionItem si) OpenSession(si.Path); };
            saveBox.SelectedIndexChanged += (s, e) => { if (saveBox.SelectedItem is SaveItem sv) OpenSave(sv.Path); };
            search.TextChanged += (s, e) => FillList();
            filter.SelectedIndexChanged += (s, e) => FillList();
            list.SelectedIndexChanged += (s, e) => ShowDetails();
            list.ItemDrag += (s, e) => DoDragDrop(new DragNames(SelectedNames()), DragDropEffects.Move | DragDropEffects.Copy);
            list.DragEnter += (s, e) => e.Effect = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
            list.DragDrop += (s, e) => DropFiles(e);
            list.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right && list.SelectedItems.Count > 0) ListMenu().Show(list, e.Location); };
            list.KeyDown += (s, e) => { if (e.KeyCode == Keys.Delete) DeleteBlueprints(); if (e.KeyCode == Keys.F2) RenameBlueprint(); };
            list.ColumnClick += (s, e) => { sortColumn = e.Column == sortColumn ? -e.Column - 1 : e.Column; FillList(); };

            tree.ItemDrag += (s, e) => { if (e.Item is TreeNode n) DoDragDrop(n, DragDropEffects.Move); };
            tree.DragOver += TreeDragOver;
            tree.DragDrop += TreeDragDrop;
            tree.AfterSelect += (s, e) =>
            {
                if (tree.SelectedNode?.Tag is NodeTag t && t.Kind == NodeKind.Blueprint && byName.TryGetValue(t.Bp, out var bp)) ShowBlueprint(bp);
            };
            tree.NodeMouseClick += (s, e) => { if (e.Button == MouseButtons.Right) { tree.SelectedNode = e.Node; TreeMenu().Show(tree, e.Location); } };
            tree.KeyDown += (s, e) => { if (e.KeyCode == Keys.F2) RenameNode(); if (e.KeyCode == Keys.Delete) DeleteNode(); };
            tree.DrawMode = TreeViewDrawMode.OwnerDrawText;
            tree.DrawNode += DrawTreeNode;

            worlds.DragOver += (s, e) => e.Effect = (e.Data.GetDataPresent(typeof(DragNames)) || e.Data.GetDataPresent(typeof(TreeNode))) ? DragDropEffects.Copy : DragDropEffects.None;
            worlds.DragDrop += (s, e) =>
            {
                var p = worlds.PointToClient(new Point(e.X, e.Y));
                int i = worlds.IndexFromPoint(p);
                if (i < 0 || !(worlds.Items[i] is SessionItem si)) return;
                var names = e.Data.GetData(typeof(DragNames)) is DragNames dn ? dn.Names : NamesUnder(e.Data.GetData(typeof(TreeNode)) as TreeNode);
                CopyTo(names, si.Path);
            };
            worlds.DoubleClick += (s, e) => { if (worlds.SelectedItem is SessionItem si) SelectSession(si.Path); };
        }

        int sortColumn;
        bool reselecting, busy;

        sealed class SessionItem { public string Path; public string Label; public override string ToString() => Label; }
        sealed class SaveItem { public string Path; public string Label; public override string ToString() => Label; }
        sealed class DragNames { public List<string> Names; public DragNames(List<string> n) { Names = n; } }

        // ================= loading =================

        string Root => string.IsNullOrWhiteSpace(settings.BlueprintsRoot) ? Library.BlueprintsDir : settings.BlueprintsRoot;

        void LoadSessions(string select = null)
        {
            var sessions = Library.Sessions(Root);
            sessionBox.Items.Clear();
            foreach (var d in sessions)
            {
                int n = Directory.GetFiles(d, "*.sbp").Length;
                sessionBox.Items.Add(new SessionItem { Path = d, Label = $"{Path.GetFileName(d)}  ({n})" });
            }
            if (sessionDir != null && !sessions.Contains(sessionDir)) sessionBox.Items.Add(new SessionItem { Path = sessionDir, Label = Path.GetFileName(sessionDir) + "  (other folder)" });
            if (sessionBox.Items.Count == 0)
            {
                status.Text = $"No blueprint folders found in {Root}. Make a blueprint in game first, or use Other folder…";
                return;
            }
            select ??= sessionDir;
            var pick = sessionBox.Items.Cast<SessionItem>().FirstOrDefault(s => s.Path == select)
                ?? sessionBox.Items.Cast<SessionItem>().OrderByDescending(s => Directory.GetLastWriteTimeUtc(s.Path)).First();
            sessionBox.SelectedItem = pick;
        }

        void SelectSession(string path)
        {
            var it = sessionBox.Items.Cast<SessionItem>().FirstOrDefault(s => s.Path == path);
            if (it != null) sessionBox.SelectedItem = it;
        }

        void OpenSession(string dir)
        {
            if (dir == sessionDir && blueprints.Count > 0 && reselecting) return;
            if (dirty && dir != sessionDir && !Ask.YesNo(this, "You have menu changes that aren't saved to the game. Switch world and lose them?"))
            {
                reselecting = true;
                try { SelectSession(sessionDir); } finally { reselecting = false; }
                return;
            }
            sessionDir = dir;
            dirty = false;
            UseWaitCursor = true;
            try
            {
                blueprints = Library.LoadFolder(dir);
                byName = blueprints.GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
                thumbs.Images.Clear();
                foreach (var b in blueprints) thumbs.Images.Add(b.Name, PreviewPainter.Thumb(b, 96));

                worlds.Items.Clear();
                foreach (SessionItem s in sessionBox.Items) if (s.Path != dir) worlds.Items.Add(s);

                // saves for this world
                saveBox.Items.Clear();
                string session = Path.GetFileName(dir);
                var saves = Library.SavesFor(session);
                foreach (var sv in saves)
                    saveBox.Items.Add(new SaveItem { Path = sv.Path, Label = $"{Path.GetFileNameWithoutExtension(sv.Path)}  ·  {File.GetLastWriteTime(sv.Path):d MMM HH:mm}" });
                if (settings.SaveForSession.TryGetValue(dir, out var chosen) && File.Exists(chosen) && !saves.Any(s => s.Path == chosen))
                    saveBox.Items.Insert(0, new SaveItem { Path = chosen, Label = Path.GetFileName(chosen) + "  (picked by you)" });
                save = null; menu = new List<BpCategory>();
                if (saveBox.Items.Count > 0)
                {
                    var keep = saveBox.Items.Cast<SaveItem>().FirstOrDefault(s => s.Path == chosen);
                    saveBox.SelectedItem = keep ?? saveBox.Items[0];   // newest save first
                }
                else
                {
                    menuNote.Text = $"No save found for the world \"{session}\". Use Browse… to pick one (for a server, download its save first).";
                    BuildTree();
                }
            }
            finally { UseWaitCursor = false; }
            FillList();
            UpdateStatus();
            _ = SyncShared(false);
        }

        async void OpenSave(string path)
        {
            if (busy) return;
            if (dirty && save != null && save.Path != path && !Ask.YesNo(this, "You have menu changes that aren't saved. Load the menu from a different save and lose them?")) return;
            try
            {
                busy = true;
                UseWaitCursor = true;
                menuNote.Text = $"Reading {Path.GetFileName(path)}…";
                tree.Enabled = false; saveMenuBtn.Enabled = false; saveBox.Enabled = false;
                save = await Task.Run(() => SaveFile.Open(path));
                if (sessionDir != null) settings.SaveForSession[sessionDir] = path;
                if (save.HasCategories)
                {
                    menu = save.ReadCategories();
                    AddLooseBlueprints();
                    menuNote.Text = $"Menu from {Path.GetFileName(path)} (saved {File.GetLastWriteTime(path):d MMM HH:mm}). Changes go into this save when you press Save menu to game.";
                }
                else
                {
                    menu = new List<BpCategory>();
                    menuNote.Text = save.Problem ?? "This save has no blueprint menu.";
                }
                dirty = false;
            }
            catch (Exception e)
            {
                save = null; menu = new List<BpCategory>();
                menuNote.Text = "Couldn't read that save: " + e.Message;
            }
            finally { UseWaitCursor = false; busy = false; saveBox.Enabled = true; }
            BuildTree();
            FillList();
            UpdateStatus();
        }

        /// <summary>Blueprints in the folder that the menu doesn't list yet go under Undefined (that's where the game shows them).</summary>
        void AddLooseBlueprints()
        {
            var listed = new HashSet<string>(menu.SelectMany(c => c.AllBlueprints), StringComparer.OrdinalIgnoreCase);
            var loose = blueprints.Where(b => !listed.Contains(b.Name)).Select(b => b.Name).ToList();
            if (loose.Count == 0) return;
            UndefinedSub().Blueprints.AddRange(loose);
        }

        BpSubCategory UndefinedSub()
        {
            var cat = menu.FirstOrDefault(c => c.IsUndefined);
            if (cat == null)
            {
                cat = new BpCategory { Name = "Undefined", IsUndefined = true, MenuPriority = float.MaxValue };
                menu.Add(cat);
            }
            var sub = cat.Subs.FirstOrDefault(s => s.IsUndefined) ?? cat.Subs.FirstOrDefault();
            if (sub == null) { sub = BpCategory.NewSub("Undefined", true); cat.Subs.Add(sub); }
            return sub;
        }

        void BrowseSave()
        {
            using var d = new OpenFileDialog { Filter = "Satisfactory saves (*.sav)|*.sav", InitialDirectory = Directory.Exists(Library.SaveGamesDir) ? Library.SaveGamesDir : null, Title = "Pick the save that has this world's blueprint menu" };
            if (d.ShowDialog(this) != DialogResult.OK) return;
            var it = new SaveItem { Path = d.FileName, Label = Path.GetFileName(d.FileName) + "  (picked by you)" };
            saveBox.Items.Insert(0, it);
            saveBox.SelectedItem = it;
        }

        void PickFolder()
        {
            if (dirty && !Ask.YesNo(this, "You have menu changes that aren't saved to the game. Open another folder and lose them?")) return;
            using var d = new FolderBrowserDialog { Description = "Pick a folder of blueprints (.sbp files), for example one downloaded from a server", UseDescriptionForTitle = true };
            if (d.ShowDialog(this) != DialogResult.OK) return;
            sessionDir = null;
            var it = new SessionItem { Path = d.SelectedPath, Label = Path.GetFileName(d.SelectedPath) + "  (other folder)" };
            sessionBox.Items.Add(it);
            sessionBox.SelectedItem = it;
        }

        List<string> CurrentSavePaths() => save != null ? new List<string> { save.Path } : new List<string>();

        // ================= the menu tree =================

        void BuildTree()
        {
            var expanded = new HashSet<string>();
            foreach (TreeNode c in tree.Nodes) { if (c.IsExpanded) expanded.Add("c:" + c.Text); foreach (TreeNode s in c.Nodes) if (s.IsExpanded) expanded.Add("s:" + c.Text + "/" + s.Text); }
            var selTag = tree.SelectedNode?.Tag as NodeTag;
            bool first = tree.Nodes.Count == 0;

            tree.BeginUpdate();
            tree.Nodes.Clear();
            TreeNode toSelect = null;
            foreach (var cat in Ordered(menu))
            {
                var cn = new TreeNode(cat.Name) { Tag = new NodeTag { Kind = NodeKind.Category, Cat = cat } };
                foreach (var sub in OrderedSubs(cat))
                {
                    var sn = new TreeNode(sub.Name) { Tag = new NodeTag { Kind = NodeKind.Sub, Cat = cat, Sub = sub } };
                    foreach (var b in sub.Blueprints)
                    {
                        var bn = new TreeNode(b) { Tag = new NodeTag { Kind = NodeKind.Blueprint, Cat = cat, Sub = sub, Bp = b } };
                        sn.Nodes.Add(bn);
                        if (selTag != null && selTag.Kind == NodeKind.Blueprint && selTag.Bp == b) toSelect = bn;
                    }
                    cn.Nodes.Add(sn);
                    if (expanded.Contains("s:" + cat.Name + "/" + sub.Name) || (first && !cat.IsUndefined)) sn.Expand();
                    if (selTag != null && selTag.Kind == NodeKind.Sub && selTag.Sub == sub) toSelect ??= sn;
                }
                tree.Nodes.Add(cn);
                if (expanded.Contains("c:" + cat.Name) || first) cn.Expand();
                if (selTag != null && selTag.Kind == NodeKind.Category && selTag.Cat == cat) toSelect ??= cn;
            }
            tree.EndUpdate();
            if (toSelect != null) { tree.SelectedNode = toSelect; toSelect.EnsureVisible(); }
            tree.Enabled = save != null && save.HasCategories;
            saveMenuBtn.Enabled = tree.Enabled;
            saveMenuBtn.Text = dirty ? "Save menu to game  ●" : "Save menu to game";
        }

        static IEnumerable<BpCategory> Ordered(List<BpCategory> cats) => cats.Where(c => !c.IsUndefined).Concat(cats.Where(c => c.IsUndefined));
        static IEnumerable<BpSubCategory> OrderedSubs(BpCategory cat) => cat.Subs.Where(s => !s.IsUndefined).Concat(cat.Subs.Where(s => s.IsUndefined));

        void DrawTreeNode(object sender, DrawTreeNodeEventArgs e)
        {
            if (e.Node.Bounds.IsEmpty) return;
            var t = e.Node.Tag as NodeTag;
            bool sel = (e.State & TreeNodeStates.Selected) != 0;
            var r = new Rectangle(e.Bounds.X, e.Bounds.Y, tree.ClientSize.Width - e.Bounds.X, e.Bounds.Height);
            using (var b = new SolidBrush(sel ? Theme.Panel2 : Theme.Panel)) e.Graphics.FillRectangle(b, r);
            if (sel) using (var b = new SolidBrush(Theme.Accent)) e.Graphics.FillRectangle(b, r.X, r.Y, 3, r.Height);
            Font f = t?.Kind == NodeKind.Blueprint ? Theme.Body : Theme.Bold;
            Color c = Theme.Text;
            string text = e.Node.Text;
            string extra = "";
            if (t?.Kind == NodeKind.Category) { c = t.Cat.IsUndefined ? Theme.Dim : Theme.Accent; extra = $"  {t.Cat.AllBlueprints.Count()}"; }
            else if (t?.Kind == NodeKind.Sub) { c = t.Sub.IsUndefined ? Theme.Dim : Theme.Text; extra = $"  {t.Sub.Blueprints.Count}"; }
            else if (t?.Kind == NodeKind.Blueprint && !byName.ContainsKey(t.Bp)) { c = Theme.Dim; extra = "  (no file in this folder)"; }
            else if (t?.Kind == NodeKind.Blueprint && SyncedSet().ContainsKey(t.Bp)) extra = "  ⇅ shared";
            TextRenderer.DrawText(e.Graphics, text, f, new Point(r.X + 6, r.Y + 3), c);
            if (extra.Length > 0)
            {
                int w = TextRenderer.MeasureText(text, f).Width;
                TextRenderer.DrawText(e.Graphics, extra, Theme.Small, new Point(r.X + 6 + w, r.Y + 4), Theme.Dim);
            }
        }

        NodeTag Sel => tree.SelectedNode?.Tag as NodeTag;

        void Changed()
        {
            dirty = true;
            BuildTree();
            FillList();
            UpdateStatus();
        }

        bool CanEditMenu()
        {
            if (save != null && save.HasCategories) return true;
            Ask.Info(this, "Pick a save with this world's blueprint menu first (top bar).");
            return false;
        }

        void NewCategory()
        {
            if (!CanEditMenu()) return;
            var name = Ask.Text(this, "New category", "Name of the new category:");
            if (string.IsNullOrWhiteSpace(name)) return;
            if (menu.Any(c => c.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) { Ask.Error(this, "There's already a category with that name."); return; }
            var cat = new BpCategory { Name = name, IconID = -1 };
            cat.Subs.Add(BpCategory.NewSub("General"));
            menu.Insert(menu.Count(c => !c.IsUndefined), cat);
            Changed();
            SelectNode(n => n.Kind == NodeKind.Category && n.Cat == cat);
        }

        void NewSub()
        {
            if (!CanEditMenu()) return;
            var cat = Sel?.Cat;
            if (cat == null || cat.IsUndefined) { Ask.Info(this, "Select a category first (not Undefined)."); return; }
            var name = Ask.Text(this, "New sub-category", $"Name of the new sub-category in {cat.Name}:");
            if (string.IsNullOrWhiteSpace(name)) return;
            if (cat.Subs.Any(s => s.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) { Ask.Error(this, "That category already has a sub-category with that name."); return; }
            var sub = BpCategory.NewSub(name);
            cat.Subs.Insert(cat.Subs.Count(s => !s.IsUndefined), sub);
            Changed();
            SelectNode(n => n.Kind == NodeKind.Sub && n.Sub == sub);
        }

        void RenameNode()
        {
            var t = Sel;
            if (t == null || !CanEditMenu()) return;
            if (t.Kind == NodeKind.Blueprint) { RenameBlueprint(t.Bp); return; }
            if ((t.Kind == NodeKind.Category && t.Cat.IsUndefined) || (t.Kind == NodeKind.Sub && t.Sub.IsUndefined)) { Ask.Info(this, "The game's Undefined group can't be renamed."); return; }
            string old = t.Kind == NodeKind.Category ? t.Cat.Name : t.Sub.Name;
            var name = Ask.Text(this, "Rename", "New name:", old);
            if (string.IsNullOrWhiteSpace(name) || name == old) return;
            if (t.Kind == NodeKind.Category) t.Cat.Name = name; else t.Sub.Name = name;
            Changed();
        }

        void DeleteNode()
        {
            var t = Sel;
            if (t == null || !CanEditMenu()) return;
            if (t.Kind == NodeKind.Blueprint) { DeleteBlueprints(new List<string> { t.Bp }); return; }
            if ((t.Kind == NodeKind.Category && t.Cat.IsUndefined) || (t.Kind == NodeKind.Sub && t.Sub.IsUndefined)) { Ask.Info(this, "The game's Undefined group can't be deleted."); return; }
            var names = t.Kind == NodeKind.Category ? t.Cat.AllBlueprints.ToList() : t.Sub.Blueprints.ToList();
            string what = t.Kind == NodeKind.Category ? $"the category {t.Cat.Name}" : $"the sub-category {t.Sub.Name}";
            if (names.Count > 0 && !Ask.YesNo(this, $"Delete {what}? Its {names.Count} blueprint(s) move to Undefined; no blueprint files are deleted.")) return;
            if (t.Kind == NodeKind.Category) menu.Remove(t.Cat); else t.Cat.Subs.Remove(t.Sub);
            if (t.Kind == NodeKind.Sub && t.Cat.Subs.Count == 0) t.Cat.Subs.Add(BpCategory.NewSub("General"));
            UndefinedSub().Blueprints.AddRange(names);
            Changed();
        }

        void SortNode()
        {
            if (!CanEditMenu()) return;
            var t = Sel;
            var cmp = StringComparer.CurrentCultureIgnoreCase;
            if (t == null)
            {
                var defined = menu.Where(c => !c.IsUndefined).OrderBy(c => c.Name, cmp).ToList();
                menu = defined.Concat(menu.Where(c => c.IsUndefined)).ToList();
            }
            else if (t.Kind == NodeKind.Category)
            {
                if (Ask.YesNo(this, $"Sort the sub-categories of {t.Cat.Name} A–Z too? (No = only the blueprints inside each)"))
                    t.Cat.Subs = t.Cat.Subs.Where(s => !s.IsUndefined).OrderBy(s => s.Name, cmp).Concat(t.Cat.Subs.Where(s => s.IsUndefined)).ToList();
                foreach (var s in t.Cat.Subs) s.Blueprints.Sort(cmp);
            }
            else t.Sub.Blueprints.Sort(cmp);
            Changed();
        }

        void SortAllCategories()
        {
            tree.SelectedNode = null;
            SortNode();
        }

        void MoveNode(int dir)
        {
            var t = Sel;
            if (t == null || !CanEditMenu()) return;
            if (t.Kind == NodeKind.Category && !t.Cat.IsUndefined) Shift(menu, t.Cat, dir, c => c.IsUndefined);
            else if (t.Kind == NodeKind.Sub && !t.Sub.IsUndefined) Shift(t.Cat.Subs, t.Sub, dir, s => s.IsUndefined);
            else if (t.Kind == NodeKind.Blueprint) Shift(t.Sub.Blueprints, t.Bp, dir, _ => false);
            else return;
            Changed();
        }

        static void Shift<T>(List<T> l, T item, int dir, Func<T, bool> pinned)
        {
            var movable = l.Where(x => !pinned(x)).ToList();
            int i = movable.IndexOf(item), j = i + dir;
            if (i < 0 || j < 0 || j >= movable.Count) return;
            (movable[i], movable[j]) = (movable[j], movable[i]);
            var rest = l.Where(pinned).ToList();
            l.Clear(); l.AddRange(movable); l.AddRange(rest);
        }

        void SelectNode(Func<NodeTag, bool> match)
        {
            foreach (TreeNode c in tree.Nodes)
            {
                if (match((NodeTag)c.Tag)) { tree.SelectedNode = c; return; }
                foreach (TreeNode s in c.Nodes)
                {
                    if (match((NodeTag)s.Tag)) { tree.SelectedNode = s; s.EnsureVisible(); return; }
                    foreach (TreeNode b in s.Nodes) if (match((NodeTag)b.Tag)) { tree.SelectedNode = b; b.EnsureVisible(); return; }
                }
            }
        }

        /// <summary>Move blueprints into a sub-category (at a position, or the end).</summary>
        void MoveInto(IEnumerable<string> names, BpSubCategory target, int index = -1)
        {
            var list = names.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
            if (index >= 0)
            {
                // keep the drop position steady when items above it are taken out
                int before = target.Blueprints.Take(index).Count(b => list.Contains(b, StringComparer.OrdinalIgnoreCase));
                index -= before;
            }
            foreach (var c in menu) foreach (var s in c.Subs) s.Blueprints.RemoveAll(b => list.Contains(b, StringComparer.OrdinalIgnoreCase));
            if (index < 0 || index > target.Blueprints.Count) target.Blueprints.AddRange(list);
            else target.Blueprints.InsertRange(index, list);
        }

        static BpSubCategory DropSubOf(BpCategory cat)
        {
            var sub = cat.Subs.FirstOrDefault(s => !s.IsUndefined) ?? cat.Subs.FirstOrDefault();
            if (sub == null) { sub = BpCategory.NewSub("General"); cat.Subs.Add(sub); }
            return sub;
        }

        void TreeDragOver(object sender, DragEventArgs e)
        {
            e.Effect = DragDropEffects.None;
            if (!(save?.HasCategories ?? false)) return;
            var target = tree.GetNodeAt(tree.PointToClient(new Point(e.X, e.Y)));
            var tt = target?.Tag as NodeTag;
            // scroll when near the edges
            var p = tree.PointToClient(new Point(e.X, e.Y));
            if (p.Y < 20 && tree.TopNode?.PrevVisibleNode != null) tree.TopNode = tree.TopNode.PrevVisibleNode;
            if (p.Y > tree.ClientSize.Height - 20 && tree.TopNode?.NextVisibleNode != null) tree.TopNode = tree.TopNode.NextVisibleNode;
            if (tt == null) return;
            if (e.Data.GetDataPresent(typeof(DragNames))) { e.Effect = DragDropEffects.Move; tree.SelectedNode = target; return; }
            if (e.Data.GetData(typeof(TreeNode)) is TreeNode src && src.Tag is NodeTag st && src != target)
            {
                bool ok = st.Kind switch
                {
                    NodeKind.Blueprint => true,
                    NodeKind.Sub => !st.Sub.IsUndefined && tt.Kind != NodeKind.Blueprint,
                    NodeKind.Category => !st.Cat.IsUndefined && tt.Kind == NodeKind.Category,
                    _ => false
                };
                if (ok) { e.Effect = DragDropEffects.Move; tree.SelectedNode = target; }
            }
        }

        void TreeDragDrop(object sender, DragEventArgs e)
        {
            var target = tree.GetNodeAt(tree.PointToClient(new Point(e.X, e.Y)));
            if (!(target?.Tag is NodeTag tt)) return;
            if (e.Data.GetData(typeof(DragNames)) is DragNames dn)
            {
                DropBlueprints(dn.Names, tt);
                return;
            }
            if (!(e.Data.GetData(typeof(TreeNode)) is TreeNode src) || !(src.Tag is NodeTag st)) return;
            switch (st.Kind)
            {
                case NodeKind.Blueprint:
                    DropBlueprints(new List<string> { st.Bp }, tt);
                    break;
                case NodeKind.Sub:
                    {
                        if (st.Sub.IsUndefined) return;
                        st.Cat.Subs.Remove(st.Sub);
                        if (st.Cat.Subs.Count == 0 && !st.Cat.IsUndefined) st.Cat.Subs.Add(BpCategory.NewSub("General"));
                        if (tt.Kind == NodeKind.Category) tt.Cat.Subs.Insert(tt.Cat.Subs.Count(s => !s.IsUndefined), st.Sub);
                        else tt.Cat.Subs.Insert(Math.Max(0, tt.Cat.Subs.IndexOf(tt.Sub)), st.Sub);
                        Changed();
                        break;
                    }
                case NodeKind.Category:
                    {
                        if (st.Cat.IsUndefined || tt.Kind != NodeKind.Category) return;
                        menu.Remove(st.Cat);
                        int i = tt.Cat.IsUndefined ? menu.Count(c => !c.IsUndefined) : menu.IndexOf(tt.Cat);
                        menu.Insert(Math.Max(0, i), st.Cat);
                        Changed();
                        break;
                    }
            }
        }

        void DropBlueprints(List<string> names, NodeTag tt)
        {
            switch (tt.Kind)
            {
                case NodeKind.Category: MoveInto(names, DropSubOf(tt.Cat)); break;
                case NodeKind.Sub: MoveInto(names, tt.Sub); break;
                case NodeKind.Blueprint: MoveInto(names, tt.Sub, tt.Sub.Blueprints.IndexOf(tt.Bp)); break;
            }
            Changed();
            if (names.Count == 1) SelectNode(n => n.Kind == NodeKind.Blueprint && n.Bp == names[0]);
        }

        List<string> NamesUnder(TreeNode n)
        {
            if (!(n?.Tag is NodeTag t)) return new List<string>();
            return t.Kind switch
            {
                NodeKind.Blueprint => new List<string> { t.Bp },
                NodeKind.Sub => t.Sub.Blueprints.ToList(),
                _ => t.Cat.AllBlueprints.ToList()
            };
        }

        ContextMenuStrip TreeMenu()
        {
            var m = new ContextMenuStrip { Renderer = new DarkRenderer() };
            var t = Sel;
            m.Items.Add("New category", null, (s, e) => NewCategory());
            if (t != null && !t.Cat.IsUndefined) m.Items.Add("New sub-category here", null, (s, e) => NewSub());
            if (t != null) { m.Items.Add("Rename", null, (s, e) => RenameNode()); m.Items.Add("Delete", null, (s, e) => DeleteNode()); }
            m.Items.Add("Sort A–Z", null, (s, e) => SortNode());
            m.Items.Add("Sort all categories A–Z", null, (s, e) => SortAllCategories());
            if (t?.Kind == NodeKind.Blueprint && byName.ContainsKey(t.Bp))
            {
                m.Items.Add(new ToolStripSeparator());
                m.Items.Add("Share to library", null, async (s, e) => await Share(new List<string> { t.Bp }));
                m.Items.Add("Copy to world…", null, (s, e) => CopySelectedTo(new List<string> { t.Bp }));
            }
            return m;
        }

        // ================= saving the menu =================

        async void SaveMenu()
        {
            if (save == null || !save.HasCategories || busy) return;
            bool failed = false;
            bool inGameFolder = save.Path.StartsWith(Library.SaveGamesDir, StringComparison.OrdinalIgnoreCase);
            if (inGameFolder && Library.GameRunning())
            {
                Ask.Error(this, "Satisfactory is running. Close the game first: it keeps its own copy of the menu and would overwrite this when it next saves.");
                return;
            }
            try
            {
                busy = true;
                UseWaitCursor = true;
                saveMenuBtn.Enabled = false;
                status.Text = "Backing up and writing the save…";
                // never touch a save without a backup
                var sv = save; var root = Root;
                var zip = await Task.Run(() => Library.Backup(new[] { sv.Path }, "before menu change", root));
                // menu order: the game sorts by MenuPriority; Undefined stays last
                int i = 0;
                foreach (var c in Ordered(menu).ToList())
                {
                    if (!c.IsUndefined) c.MenuPriority = i++;
                    int j = 0;
                    foreach (var s in OrderedSubs(c)) if (!s.IsUndefined) s.MenuPriority = j++;
                }
                var ordered = Ordered(menu).ToList();
                foreach (var c in ordered) c.Subs = OrderedSubs(c).ToList();
                await Task.Run(() => { sv.WriteCategories(ordered); sv.SaveTo(sv.Path); });
                menu = ordered;
                dirty = false;
                BuildTree();
                status.Text = $"Saved the menu into {Path.GetFileName(save.Path)}. Backup: {Path.GetFileName(zip)}";
                Ask.Info(this, $"Saved. Load {Path.GetFileNameWithoutExtension(save.Path)} in Satisfactory to see the new menu.\n\nA backup of the save from before the change is in:\n{zip}");
            }
            catch (Exception e)
            {
                Ask.Error(this, "Couldn't save the menu. The save file on disk was not changed.\n\n" + e.Message);
                failed = true;
            }
            finally { UseWaitCursor = false; busy = false; saveMenuBtn.Enabled = save?.HasCategories == true; }
            if (failed)
            {
                // the copy in memory may be half changed: read the save again from disk (the menu edits stay lost)
                dirty = false;
                OpenSave(save.Path);
            }
        }

        // ================= blueprint list =================

        string WhereIs(string name)
        {
            foreach (var c in menu) foreach (var s in c.Subs) if (s.Blueprints.Contains(name, StringComparer.OrdinalIgnoreCase))
                        return c.IsUndefined ? "Undefined" : (c.Subs.Count == 1 && s.Name == "General" ? c.Name : $"{c.Name} › {s.Name}");
            return save?.HasCategories == true ? "Undefined" : "";
        }

        void FillList()
        {
            var q = search.Text.Trim().ToLowerInvariant();
            var words = q.Split(' ', StringSplitOptions.RemoveEmptyEntries);
            var synced = SyncedSet();
            IEnumerable<BlueprintInfo> items = blueprints.Where(b => words.All(w => b.SearchText().Contains(w)));
            switch (filter.SelectedIndex)
            {
                case 1: items = items.Where(b => WhereIs(b.Name) == "Undefined"); break;
                case 2: items = items.Where(b => synced.ContainsKey(b.Name)); break;
                case 3: items = items.Where(b => b.Parts.Any(p => Names.Kind(p.Class) == PartKind.Production)); break;
                case 4: items = items.Where(b => b.Parts.Any(p => Names.Kind(p.Class) == PartKind.Power && p.Class.Contains("Generator"))); break;
                case 5: items = items.Where(b => b.Parts.Count > 0 && b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Logistics) * 2 >= b.Parts.Count); break;
                case 6: items = items.Where(b => b.Parts.Count > 0 && b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Structure) * 2 >= b.Parts.Count); break;
            }
            int col = sortColumn < 0 ? -sortColumn - 1 : sortColumn;
            Func<BlueprintInfo, IComparable> key = col switch
            {
                1 => b => WhereIs(b.Name), 2 => b => b.Parts.Count, 3 => b => b.SizeX * 100 + b.SizeY, 4 => b => b.Modified, _ => b => b.Name.ToLowerInvariant()
            };
            items = sortColumn < 0 ? items.OrderByDescending(key) : items.OrderBy(key);

            var selected = new HashSet<string>(SelectedNames());
            list.BeginUpdate();
            list.Items.Clear();
            foreach (var b in items)
            {
                var it = new ListViewItem(b.Name, b.Name) { Tag = b };
                it.SubItems.Add(WhereIs(b.Name));
                it.SubItems.Add(b.Error != null && b.Parts.Count == 0 ? "?" : b.Parts.Count.ToString());
                it.SubItems.Add($"{b.SizeX}×{b.SizeY}");
                it.SubItems.Add(b.Modified.ToString("d MMM yy HH:mm"));
                if (synced.ContainsKey(b.Name)) it.ForeColor = Theme.Good;
                if (b.Error != null) it.ForeColor = Theme.Bad;
                it.Selected = selected.Contains(b.Name);
                list.Items.Add(it);
            }
            list.EndUpdate();
            UpdateStatus();
        }

        List<string> SelectedNames() => list.SelectedItems.Cast<ListViewItem>().Select(i => ((BlueprintInfo)i.Tag).Name).ToList();
        List<BlueprintInfo> SelectedBlueprints()
        {
            var l = list.SelectedItems.Cast<ListViewItem>().Select(i => (BlueprintInfo)i.Tag).ToList();
            if (l.Count == 0 && Sel?.Kind == NodeKind.Blueprint && byName.TryGetValue(Sel.Bp, out var b)) l.Add(b);
            return l;
        }

        void ShowDetails()
        {
            var sel = SelectedBlueprints();
            if (sel.Count == 1) ShowBlueprint(sel[0]);
        }

        BlueprintInfo shown;
        void ShowBlueprint(BlueprintInfo b)
        {
            shown = b;
            preview.Blueprint = b;
            details.Clear();
            void H(string s) { details.SelectionFont = Theme.Bold; details.SelectionColor = Theme.Accent; details.AppendText(s + "\n"); }
            void P(string s, Color? c = null) { details.SelectionFont = Theme.Body; details.SelectionColor = c ?? Theme.Text; details.AppendText(s + "\n"); }
            details.SelectionFont = Theme.Title; details.SelectionColor = Theme.Text; details.AppendText(b.Name + "\n");
            P($"{WhereIs(b.Name)}   ·   designer {b.SizeX}×{b.SizeY}×{b.SizeZ} ({b.SizeX * 8}×{b.SizeY * 8} m)   ·   {b.Parts.Count} buildings", Theme.Dim);
            if (SyncedSet().ContainsKey(b.Name)) P("Shared to the clan library and kept in sync", Theme.Good);
            if (b.Error != null) P("Couldn't read all of it: " + b.Error, Theme.Bad);
            if (!string.IsNullOrWhiteSpace(b.Description)) { P(""); P(b.Description.Trim()); }
            if (b.MadeRecipes.Count > 0) { P(""); H("Makes"); P(string.Join(", ", b.MadeRecipes.Select(Names.Pretty))); }
            var machines = b.MachineCounts.Where(kv => Names.Kind(kv.Key) != PartKind.Structure).OrderByDescending(kv => kv.Value).ToList();
            if (machines.Count > 0) { P(""); H("Machines and logistics"); P(string.Join(", ", machines.Select(kv => $"{kv.Value}× {Names.Pretty(kv.Key)}"))); }
            int structure = b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Structure);
            if (structure > 0) P($"{structure} foundations, walls and other building pieces", Theme.Dim);
            if (b.Cost.Count > 0) { P(""); H("Cost to build"); P(string.Join(", ", b.Cost.OrderByDescending(c => c.Count).Select(c => $"{c.Count:N0} {Names.Pretty(c.Item)}"))); }
            var sug = Names.Suggest(b);
            P(""); P($"Auto-sort would put it in {sug.Category} › {sug.Sub}", Theme.Dim);
            P($"File changed {b.Modified:d MMM yyyy HH:mm}   ·   {b.Bytes / 1024.0:N0} KB", Theme.Dim);
            details.SelectionStart = 0; details.ScrollToCaret();
        }

        ContextMenuStrip ListMenu()
        {
            var m = new ContextMenuStrip { Renderer = new DarkRenderer() };
            var names = SelectedNames();
            if (save?.HasCategories == true)
            {
                var move = new ToolStripMenuItem("Move to menu");
                foreach (var c in Ordered(menu))
                {
                    var ci = new ToolStripMenuItem(c.Name);
                    foreach (var s in OrderedSubs(c)) { var sub = s; ci.DropDownItems.Add(s.Name, null, (o, e) => { MoveInto(names, sub); Changed(); }); }
                    move.DropDownItems.Add(ci);
                }
                move.DropDownItems.Add(new ToolStripSeparator());
                move.DropDownItems.Add("New category…", null, (o, e) =>
                {
                    var n = Ask.Text(this, "New category", "Name of the new category:");
                    if (string.IsNullOrWhiteSpace(n)) return;
                    var cat = menu.FirstOrDefault(c => c.Name.Equals(n, StringComparison.OrdinalIgnoreCase));
                    if (cat == null) { cat = new BpCategory { Name = n }; cat.Subs.Add(BpCategory.NewSub("General")); menu.Insert(menu.Count(c => !c.IsUndefined), cat); }
                    MoveInto(names, DropSubOf(cat)); Changed();
                });
                m.Items.Add(move);
            }
            var copy = new ToolStripMenuItem("Copy to world");
            foreach (SessionItem s in worlds.Items) { var si = s; copy.DropDownItems.Add(si.Label, null, (o, e) => CopyTo(names, si.Path)); }
            if (copy.DropDownItems.Count == 0) copy.Enabled = false;
            m.Items.Add(copy);
            m.Items.Add("Share to library", null, async (o, e) => await Share(names));
            if (names.Count == 1) m.Items.Add("Rename", null, (o, e) => RenameBlueprint());
            m.Items.Add("Delete", null, (o, e) => DeleteBlueprints());
            m.Items.Add("Show in folder", null, (o, e) => { if (byName.TryGetValue(names[0], out var b)) Process.Start("explorer.exe", $"/select,\"{b.SbpPath}\""); });
            return m;
        }

        // ================= file jobs =================

        void CopySelectedTo(List<string> names)
        {
            names ??= SelectedBlueprints().Select(b => b.Name).ToList();
            if (names.Count == 0) { Ask.Info(this, "Select one or more blueprints first."); return; }
            var m = new ContextMenuStrip { Renderer = new DarkRenderer() };
            foreach (SessionItem s in worlds.Items) { var si = s; m.Items.Add(si.Label, null, (o, e) => CopyTo(names, si.Path)); }
            m.Items.Add(new ToolStripSeparator());
            m.Items.Add("Another folder…", null, (o, e) =>
            {
                using var d = new FolderBrowserDialog { Description = "Copy the blueprints into which folder?", UseDescriptionForTitle = true };
                if (d.ShowDialog(this) == DialogResult.OK) CopyTo(names, d.SelectedPath);
            });
            m.Show(Cursor.Position);
        }

        void CopyTo(List<string> names, string folder)
        {
            if (names == null || names.Count == 0 || folder == sessionDir) return;
            var existing = names.Where(n => File.Exists(Path.Combine(folder, n + ".sbp"))).ToList();
            bool overwrite = false;
            if (existing.Count > 0)
            {
                var r = MessageBox.Show(this, $"{existing.Count} of these already exist in {Path.GetFileName(folder)} ({string.Join(", ", existing.Take(5))}{(existing.Count > 5 ? "…" : "")}).\n\nYes = replace them\nNo = keep both (adds a number)\nCancel = stop",
                    "Copy blueprints", MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                if (r == DialogResult.Cancel) return;
                overwrite = r == DialogResult.Yes;
            }
            int done = 0;
            foreach (var n in names)
                if (byName.TryGetValue(n, out var b)) { try { Library.CopyTo(b, folder, overwrite); done++; } catch (Exception e) { Ask.Error(this, $"Couldn't copy {n}: {e.Message}"); } }
            status.Text = $"Copied {done} blueprint(s) to {Path.GetFileName(folder)}. They'll show under Undefined in that world until you sort them.";
            LoadSessionsKeep();
        }

        void LoadSessionsKeep()
        {
            // refresh the counts without reloading the current world
            foreach (var it in sessionBox.Items.Cast<SessionItem>().Concat(worlds.Items.Cast<SessionItem>()))
                if (Directory.Exists(it.Path)) it.Label = $"{Path.GetFileName(it.Path)}  ({Directory.GetFiles(it.Path, "*.sbp").Length})";
            worlds.Refresh();
            typeof(ListBox).GetMethod("RefreshItems", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance)?.Invoke(worlds, null);
        }

        void DropFiles(DragEventArgs e)
        {
            if (!(e.Data.GetData(DataFormats.FileDrop) is string[] files) || sessionDir == null) return;
            int n = 0;
            foreach (var f in files.Where(f => f.EndsWith(".sbp", StringComparison.OrdinalIgnoreCase)))
            {
                var b = BlueprintInfo.Load(f);
                Library.CopyTo(b, sessionDir, File.Exists(Path.Combine(sessionDir, b.Name + ".sbp")) && Ask.YesNo(this, $"{b.Name} already exists here. Replace it?"));
                n++;
            }
            if (n > 0) Reload($"Added {n} blueprint(s).");
        }

        void Reload(string msg)
        {
            var keepMenu = menu; bool keepDirty = dirty; var keepSave = save;
            blueprints = Library.LoadFolder(sessionDir);
            byName = blueprints.GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
            thumbs.Images.Clear();
            foreach (var b in blueprints) thumbs.Images.Add(b.Name, PreviewPainter.Thumb(b, 96));
            if (keepSave?.HasCategories == true) AddLooseBlueprints();
            BuildTree();
            FillList();
            status.Text = msg;
        }

        void RenameBlueprint(string name = null)
        {
            name ??= SelectedBlueprints().FirstOrDefault()?.Name;
            if (name == null || !byName.TryGetValue(name, out var b)) return;
            var nn = Ask.Text(this, "Rename blueprint", "New name (this is the name the game shows):", b.Name);
            if (string.IsNullOrWhiteSpace(nn) || nn == b.Name) return;
            try
            {
                if (Library.GameRunning() && !Ask.YesNo(this, "Satisfactory is running. Renaming blueprint files while the game is open can confuse its menu until you reload. Rename anyway?")) return;
                Library.Rename(b, nn);
                var clean = Library.CleanName(nn);
                foreach (var c in menu) foreach (var s in c.Subs) for (int i = 0; i < s.Blueprints.Count; i++) if (s.Blueprints[i].Equals(b.Name, StringComparison.OrdinalIgnoreCase)) s.Blueprints[i] = clean;
                var syn = SyncedSet();
                if (syn.Remove(b.Name, out var h)) syn[clean] = h;
                if (save?.HasCategories == true) dirty = true;
                Reload($"Renamed to {clean}." + (dirty ? " Save the menu to keep its place in the menu." : ""));
            }
            catch (Exception e) { Ask.Error(this, "Couldn't rename: " + e.Message); }
        }

        void DeleteBlueprints(List<string> names = null)
        {
            names ??= SelectedBlueprints().Select(b => b.Name).ToList();
            var bps = names.Where(byName.ContainsKey).Select(n => byName[n]).ToList();
            if (bps.Count == 0) return;
            if (!Ask.YesNo(this, $"Delete {(bps.Count == 1 ? bps[0].Name : bps.Count + " blueprints")}?\n\nThe files are moved to Documents\\ACE Blueprint Organiser\\Deleted, so you can get them back.")) return;
            string bin = null;
            foreach (var b in bps)
            {
                try { bin = Library.Delete(b); foreach (var c in menu) foreach (var s in c.Subs) s.Blueprints.RemoveAll(x => x.Equals(b.Name, StringComparison.OrdinalIgnoreCase)); }
                catch (Exception e) { Ask.Error(this, $"Couldn't delete {b.Name}: {e.Message}"); }
            }
            if (save?.HasCategories == true) dirty = true;
            Reload($"Deleted {bps.Count}. Moved to {bin}");
        }

        // ================= auto-sort, duplicates =================

        void AutoSort()
        {
            if (!CanEditMenu()) return;
            using var d = new AutoSortDialog(blueprints, WhereIs);
            if (d.ShowDialog(this) != DialogResult.OK) return;
            foreach (var (bp, cat, sub) in d.Chosen)
            {
                var c = menu.FirstOrDefault(x => !x.IsUndefined && x.Name.Equals(cat, StringComparison.OrdinalIgnoreCase));
                if (c == null)
                {
                    c = new BpCategory { Name = cat, IconID = bp.IconID };
                    menu.Insert(menu.Count(x => !x.IsUndefined), c);
                }
                var s = c.Subs.FirstOrDefault(x => x.Name.Equals(sub, StringComparison.OrdinalIgnoreCase));
                if (s == null) { s = BpCategory.NewSub(sub); c.Subs.Insert(c.Subs.Count(x => !x.IsUndefined), s); }
                MoveInto(new[] { bp.Name }, s);
            }
            // a category made only for auto-sort may have been created with no subs
            foreach (var c in menu) if (c.Subs.Count == 0) c.Subs.Add(BpCategory.NewSub("General"));
            Changed();
            status.Text = $"Auto-sorted {d.Chosen.Count} blueprint(s). Check the menu, then press Save menu to game.";
        }

        void Duplicates()
        {
            var pairs = Library.FindDuplicates(blueprints);
            if (pairs.Count == 0) { Ask.Info(this, "No duplicates or near-copies found in this world."); return; }
            using var d = new DuplicatesDialog(pairs);
            d.ShowDialog(this);
            if (d.ToDelete.Count > 0) DeleteBlueprints(d.ToDelete);
        }

        // ================= sharing =================

        Dictionary<string, string> SyncedSet() => sessionDir == null ? new Dictionary<string, string>() : settings.SyncedFor(sessionDir);

        static string FileHash(BlueprintInfo b)
        {
            using var sha = SHA1.Create();
            var bytes = File.ReadAllBytes(b.SbpPath).Concat(File.Exists(b.CfgPath) ? File.ReadAllBytes(b.CfgPath) : Array.Empty<byte>()).ToArray();
            return Convert.ToHexString(sha.ComputeHash(bytes));
        }

        async Task ShareSelected() => await Share(SelectedBlueprints().Select(b => b.Name).ToList());

        async Task Share(List<string> names)
        {
            var bps = names.Where(byName.ContainsKey).Select(n => byName[n]).ToList();
            if (bps.Count == 0) { Ask.Info(this, "Select one or more blueprints to share."); return; }
            using var d = new ShareDialog(bps, settings.UploaderName, share.PageUrl);
            if (d.ShowDialog(this) != DialogResult.OK) return;
            settings.UploaderName = d.By;
            settings.Save();
            int ok = 0; var errors = new List<string>();
            foreach (var b in bps)
            {
                status.Text = $"Sharing {b.Name}…";
                var tags = string.IsNullOrWhiteSpace(d.Tags) ? $"{Names.Suggest(b).Category}" : d.Tags;
                var r = await share.Upload(b, d.By, tags, string.IsNullOrWhiteSpace(d.Note) ? FirstLine(b.Description) : d.Note, false);
                if (!r.Ok && r.Status == 409 && Ask.YesNo(this, $"{b.Name} is already in the library. Replace it with yours?"))
                    r = await share.Upload(b, d.By, tags, string.IsNullOrWhiteSpace(d.Note) ? FirstLine(b.Description) : d.Note, true);
                if (r.Ok)
                {
                    ok++;
                    if (d.KeepInSync) SyncedSet()[b.Name] = FileHash(b);
                }
                else errors.Add($"{b.Name}: {r.Error}");
            }
            settings.Save();
            FillList(); tree.Invalidate();
            if (errors.Count > 0) Ask.Error(this, $"Shared {ok} of {bps.Count}.\n\n" + string.Join("\n", errors));
            else if (Ask.YesNo(this, $"Shared {ok} blueprint(s) to the clan library. Open it in your browser?"))
                Process.Start(new ProcessStartInfo(bps.Count == 1 ? share.LinkFor(bps[0].Name) : share.PageUrl) { UseShellExecute = true });
            status.Text = $"Shared {ok} blueprint(s).";
        }

        static string FirstLine(string s) => (s ?? "").Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.Length > 0) ?? "";

        /// <summary>Re-upload shared blueprints that changed since they were last uploaded.</summary>
        async Task SyncShared(bool loud)
        {
            var syn = SyncedSet();
            if (syn.Count == 0) { if (loud) Ask.Info(this, "No blueprints in this world are set to stay in sync yet. Use Share to library and tick Keep in sync."); return; }
            int up = 0, gone = 0; var errors = new List<string>();
            foreach (var kv in syn.ToList())
            {
                if (!byName.TryGetValue(kv.Key, out var b)) { gone++; continue; }
                string h;
                try { h = FileHash(b); } catch { continue; }
                if (h == kv.Value) continue;
                var r = await share.Upload(b, settings.UploaderName, Names.Suggest(b).Category, FirstLine(b.Description), true);
                if (r.Ok) { syn[kv.Key] = h; up++; } else errors.Add($"{b.Name}: {r.Error}");
            }
            settings.Save();
            if (up > 0 || errors.Count > 0 || loud)
                status.Text = $"Sync: {up} updated in the library" + (errors.Count > 0 ? $", {errors.Count} failed ({errors[0]})" : "") + (gone > 0 ? $", {gone} no longer in this folder" : "") + ".";
            if (loud && errors.Count > 0) Ask.Error(this, string.Join("\n", errors));
        }

        void Library_()
        {
            if (sessionDir == null) return;
            using var d = new LibraryDialog(share, sessionDir);
            d.ShowDialog(this);
            if (d.Downloaded > 0) Reload($"Downloaded {d.Downloaded} blueprint(s) from the clan library.");
        }

        // ================= misc =================

        void UpdateStatus()
        {
            if (sessionDir == null) return;
            int unsorted = blueprints.Count(b => WhereIs(b.Name) == "Undefined");
            status.Text = $"{Path.GetFileName(sessionDir)}: {blueprints.Count} blueprints, {list.Items.Count} shown" +
                (save?.HasCategories == true ? $", {menu.Count(c => !c.IsUndefined)} categories, {unsorted} not sorted" : "") +
                (dirty ? "   ·   menu changed, not saved yet" : "");
            saveMenuBtn.Text = dirty ? "Save menu to game  ●" : "Save menu to game";
        }

        void Help()
        {
            Ask.Info(this,
                "How it works\n\n" +
                "• Blueprints are the .sbp/.sbpcfg files in your blueprints folder, one folder per world.\n" +
                "• The in-game menu (categories, sub-categories and their order) is stored in the world's SAVE, not in the blueprint files. " +
                "So pick the newest save for the world, sort things here, then press Save menu to game with Satisfactory closed. " +
                "A backup of the save is made every time, in Documents\\ACE Blueprint Organiser\\Backups.\n" +
                "• Drag blueprints from the list (or the menu) onto categories, sub-categories or between blueprints to set the order. " +
                "Drag categories onto categories to reorder them.\n" +
                "• Drop blueprints on Other worlds to copy them there. Drop .sbp files from Explorer onto the list to add them.\n" +
                "• Playing on a dedicated server: the server keeps its own blueprints and menu. Download its save and blueprints folder, " +
                "open them here (Browse… and Other folder…), sort, then upload them back while the server is stopped.\n" +
                "• Share to library puts a blueprint on map.aceclan.lol/blueprints. Tick Keep in sync and later changes are uploaded when you open this world or press Sync shared now.");
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == (Keys.Control | Keys.S)) { if (dirty) SaveMenu(); return true; }
            if (keyData == (Keys.Control | Keys.F)) { search.Focus(); search.SelectAll(); return true; }
            return base.ProcessCmdKey(ref msg, keyData);
        }
    }
}
