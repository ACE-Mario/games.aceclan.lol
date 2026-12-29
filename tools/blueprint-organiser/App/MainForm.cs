using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using AceBlueprints.Core;
using AceBlueprints.Models;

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

        // undo / redo (Core/History.cs): lastMenu is the menu as of the last recorded step, savedMenu as last saved
        readonly History history = new History();
        List<BpCategory> lastMenu = new List<BpCategory>(), savedMenu = new List<BpCategory>();

        // folder watch: blueprints saved in game while the app is open show up by themselves
        FileSystemWatcher watcher;
        readonly System.Windows.Forms.Timer watchTimer = new System.Windows.Forms.Timer { Interval = 1500 };
        DateTime quietUntil;                       // the app's own file jobs don't count as outside changes
        HashSet<string> newNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);   // new since this world was last opened
        Dictionary<string, List<BlueprintInfo>> siblings = new Dictionary<string, List<BlueprintInfo>>(StringComparer.OrdinalIgnoreCase);  // name -> other versions
        readonly Picker kindFilter = new Picker("Kind", 150);
        readonly Picker mkFilter = new Picker("Designer", 150);
        bool closingAfterSave;                     // set once the menu was saved on the way out

        // controls
        readonly Picker sessionBox = new Picker("World", 250);
        readonly Picker saveBox = new Picker("Menu from", 360);
        readonly FlatButton saveMenuBtn;
        readonly TreeView tree = new TreeView { Dock = DockStyle.Fill, AllowDrop = true, HideSelection = false, LabelEdit = false, ShowLines = false, ShowPlusMinus = false, ShowRootLines = false, FullRowSelect = true, ItemHeight = 32, Indent = 18, BorderStyle = BorderStyle.None };
        readonly ListBox worlds = new ListBox { Dock = DockStyle.Fill, AllowDrop = true, IntegralHeight = false, DrawMode = DrawMode.OwnerDrawFixed, ItemHeight = 40, BorderStyle = BorderStyle.None };
        readonly ListView list = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, AllowDrop = true, HideSelection = false, MultiSelect = true, OwnerDraw = true, HeaderStyle = ColumnHeaderStyle.None, BorderStyle = BorderStyle.None };
        readonly ListHeader header = new ListHeader();
        readonly SearchField searchField = new SearchField("Search… try makes:motor needs:coal mk2 parts>100 is:new") { Dock = DockStyle.Fill };
        TextBox search => searchField.Box;
        readonly Picker filter = new Picker("Show", 200);
        readonly ImageList thumbs = new ImageList { ImageSize = new Size(160, 160), ColorDepth = ColorDepth.Depth32Bit };
        readonly ImageList rowHeight = new ImageList { ImageSize = new Size(1, 36) };
        readonly PreviewBox preview = new PreviewBox { Dock = DockStyle.Fill };
        readonly DetailsView details = new DetailsView { Dock = DockStyle.Fill };
        readonly Label menuNote = new Label { Dock = DockStyle.Top, AutoSize = false, Height = 40, Font = Theme.Small, ForeColor = Theme.Soft, BackColor = Theme.Card, Padding = new Padding(2, 0, 2, 6) };
        readonly Label status = new Label { Dock = DockStyle.Fill, AutoSize = false, TextAlign = ContentAlignment.MiddleLeft, Font = Theme.Small, ForeColor = Theme.Soft, BackColor = Theme.Bar, Padding = new Padding(14, 0, 0, 0) };
        readonly Label dirtyNote = new Label { Dock = DockStyle.Right, AutoSize = true, TextAlign = ContentAlignment.MiddleRight, Font = Theme.Bold, ForeColor = Theme.Accent, BackColor = Theme.Bar, Padding = new Padding(0, 7, 14, 0) };
        readonly Card menuCard = new Card("In-game menu");
        readonly Card listCard = new Card("Blueprints");
        FlatButton viewBtn;
        readonly TileGrid grid = new TileGrid { Dock = DockStyle.Fill, Visible = false };
        readonly Viewer3D viewer3d = new Viewer3D { Dock = DockStyle.Fill };
        readonly Panel previewHost = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Card };
        readonly Dictionary<string, BpStats> stats = new Dictionary<string, BpStats>(StringComparer.OrdinalIgnoreCase);
        List<BlueprintInfo> shownItems = new List<BlueprintInfo>();
        Dictionary<string, List<(string World, bool Same)>> elsewhere = new Dictionary<string, List<(string, bool)>>(StringComparer.OrdinalIgnoreCase);
        bool syncing;
        SplitContainer rightSplit;
        FlowLayoutPanel actions;
        ThumbMaker thumbMaker;
        int hotRow = -1, dropWorld = -1;

        public MainForm()
        {
            Text = "ACE Blueprint Organiser";
            Icon = AppIcon;
            Size = new Size(1440, 900);
            MinimumSize = new Size(1100, 680);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Theme.Bg; ForeColor = Theme.Text; Font = Theme.Body;
            KeyPreview = true;
            AutoScaleDimensions = new SizeF(96F, 96F);
            AutoScaleMode = AutoScaleMode.Dpi;
            DoubleBuffered = true;
            share = new ShareClient { BaseUrl = string.IsNullOrWhiteSpace(settings.LibraryUrl) ? "https://map.aceclan.lol" : settings.LibraryUrl };

            // ---- header: logo + title, world and save pickers, the big save button ----
            var head = new BarPanel { Dock = DockStyle.Top, Height = 68, Padding = new Padding(16, 0, 16, 0), Line = BarLine.Bottom };
            var brand = new BrandMark { Dock = DockStyle.Left, Width = 290 };
            saveMenuBtn = new FlatButton("Save menu to game", Glyph.Save, BtnStyle.Primary, (s, e) => SaveMenu(), "Write the menu into the save (Ctrl+S). A backup is made first.");
            var saveHost = new Panel { Dock = DockStyle.Right, Width = saveMenuBtn.Width + 20, BackColor = Theme.Bar };
            saveHost.Controls.Add(saveMenuBtn);
            saveHost.Resize += (s, e) => saveMenuBtn.Location = new Point(saveHost.Width - saveMenuBtn.Width, (saveHost.Height - saveMenuBtn.Height) / 2);
            saveMenuBtn.SizeChanged += (s, e) => { saveHost.Width = saveMenuBtn.Width + 20; saveMenuBtn.Location = new Point(saveHost.Width - saveMenuBtn.Width, (saveHost.Height - saveMenuBtn.Height) / 2); };
            var pickers = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, BackColor = Theme.Bar, Padding = new Padding(0, 15, 0, 0) };
            pickers.Controls.Add(sessionBox);
            pickers.Controls.Add(saveBox);
            pickers.Controls.Add(new FlatButton("Pick save…", Glyph.FolderOpen, BtnStyle.Ghost, (s, e) => BrowseSave(), "Use a save from somewhere else, e.g. one downloaded from a server") { Margin = new Padding(3, 5, 3, 3) });
            head.Controls.Add(pickers);
            head.Controls.Add(saveHost);
            head.Controls.Add(brand);

            // ---- tool bar ----
            var tools = new BarPanel { Dock = DockStyle.Top, Height = 48, Padding = new Padding(12, 0, 12, 0), Line = BarLine.Bottom };
            var toolFlow = new FlowLayoutPanel { Dock = DockStyle.Fill, WrapContents = false, BackColor = Theme.Bar, Padding = new Padding(0, 7, 0, 0) };
            toolFlow.Controls.Add(new FlatButton("Auto-sort", Glyph.Bolt, BtnStyle.Subtle, (s, e) => AutoSort(), "Suggest a category for every blueprint from what it makes"));
            toolFlow.Controls.Add(new FlatButton("Sort rules", Glyph.Filter, BtnStyle.Subtle, (s, e) => EditRules(), "Your own rules for Auto-sort, e.g. name starts with RAIL goes to Trains"));
            toolFlow.Controls.Add(new FlatButton("Find duplicates", Glyph.Copy, BtnStyle.Subtle, (s, e) => Duplicates(), "Same or nearly the same blueprints"));
            toolFlow.Controls.Add(new FlatButton("Backups", Glyph.History, BtnStyle.Subtle, (s, e) => new BackupsDialog(this, CurrentSavePaths()).ShowDialog(this), "Back up or restore blueprints and saves"));
            toolFlow.Controls.Add(new FlatButton("Deleted", Glyph.Restore, BtnStyle.Subtle, (s, e) => ShowDeleted(), "Blueprints you deleted here, with Restore"));
            toolFlow.Controls.Add(new Divider());
            toolFlow.Controls.Add(new FlatButton("Clan library", Glyph.Library, BtnStyle.Subtle, (s, e) => Library_(), "Browse and download blueprints from map.aceclan.lol/blueprints"));
            toolFlow.Controls.Add(new FlatButton("Sync shared", Glyph.Sync, BtnStyle.Subtle, async (s, e) => await SyncShared(true), "Upload changes to blueprints you've shared"));
            toolFlow.Controls.Add(new Divider());
            toolFlow.Controls.Add(new FlatButton("Open folder", Glyph.Folder, BtnStyle.Subtle, (s, e) => { if (sessionDir != null) Process.Start("explorer.exe", sessionDir); }, "Open this world's blueprint folder in Explorer"));
            toolFlow.Controls.Add(new FlatButton("Other folder…", Glyph.Open, BtnStyle.Subtle, (s, e) => PickFolder(), "Open a folder of blueprints from anywhere"));
            toolFlow.Controls.Add(new Divider());
            modelsBtn = new FlatButton(ModelsLabel, Glyph.Cube, BtnStyle.Subtle, (s, e) => ToggleRealModels(), "Show buildings with the real models from your installed Satisfactory (read on this PC, never shared)");
            toolFlow.Controls.Add(modelsBtn);
            var helpHost = new FlowLayoutPanel { Dock = DockStyle.Right, AutoSize = true, BackColor = Theme.Bar, Padding = new Padding(0, 7, 0, 0) };
            helpHost.Controls.Add(new FlatButton("Help", Glyph.Help, BtnStyle.Subtle, (s, e) => Help()));
            tools.Controls.Add(toolFlow);
            tools.Controls.Add(helpHost);

            // ---- left card: the in-game menu ----
            var menuTools = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 40, WrapContents = false, BackColor = Theme.Card, Padding = new Padding(0, 0, 0, 4) };
            menuTools.Controls.Add(new FlatButton("Category", Glyph.NewFolder, BtnStyle.Ghost, (s, e) => NewCategory(), "New category") { Margin = new Padding(0, 0, 6, 0) });
            menuTools.Controls.Add(new FlatButton("Sub", Glyph.Add, BtnStyle.Ghost, (s, e) => NewSub(), "New sub-category in the selected category") { Margin = new Padding(0, 0, 10, 0) });
            menuTools.Controls.Add(new FlatButton("Rename (F2)", Glyph.Rename, BtnStyle.Icon, (s, e) => RenameNode()));
            menuTools.Controls.Add(new FlatButton("Sort A–Z", Glyph.Sort, BtnStyle.Icon, (s, e) => SortNode()));
            menuTools.Controls.Add(new FlatButton("Move up", Glyph.Up, BtnStyle.Icon, (s, e) => MoveNode(-1)));
            menuTools.Controls.Add(new FlatButton("Move down", Glyph.Down, BtnStyle.Icon, (s, e) => MoveNode(1)));
            menuTools.Controls.Add(new FlatButton("Delete (Del)", Glyph.Delete, BtnStyle.Icon, (s, e) => DeleteNode()));
            menuTools.Controls.Add(new FlatButton("Undo (Ctrl+Z)", Glyph.Undo, BtnStyle.Icon, (s, e) => Undo()));
            menuTools.Controls.Add(new FlatButton("Redo (Ctrl+Y)", Glyph.Redo, BtnStyle.Icon, (s, e) => Redo()));
            var worldsPanel = new Panel { Dock = DockStyle.Bottom, Height = 190, BackColor = Theme.Card, Padding = new Padding(0, 10, 0, 0) };
            worldsPanel.Controls.Add(worlds);
            worldsPanel.Controls.Add(new CapsLabel("COPY TO ANOTHER WORLD", "drop blueprints on one") { Dock = DockStyle.Top, Height = 26 });
            menuCard.Controls.Add(tree);
            menuCard.Controls.Add(menuNote);
            menuCard.Controls.Add(menuTools);
            menuCard.Controls.Add(worldsPanel);

            // ---- middle card: blueprint list ----
            // search box, then three filters that stack (e.g. Not sorted yet + Production + Mk.2)
            // (filters on their own row below, so the search box keeps its width on small windows)
            var searchRow = new TableLayoutPanel { Dock = DockStyle.Top, Height = 46, ColumnCount = 2, BackColor = Theme.Card, Padding = new Padding(0, 0, 0, 8) };
            searchRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            searchRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            searchField.Margin = new Padding(0, 0, 6, 0);
            searchRow.Controls.Add(searchField, 0, 0);
            var filterRow = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 46, WrapContents = false, BackColor = Theme.Card, Padding = new Padding(0, 0, 0, 8) };
            filter.Margin = kindFilter.Margin = mkFilter.Margin = new Padding(0, 0, 6, 0);
            filter.Width = 230; kindFilter.Width = 160; mkFilter.Width = 150;
            filterRow.Controls.Add(filter);
            filterRow.Controls.Add(kindFilter);
            filterRow.Controls.Add(mkFilter);
            viewBtn = new FlatButton("Pictures", Glyph.Grid, BtnStyle.Icon, null, "Switch between list and pictures") { Margin = new Padding(0, 2, 0, 0) };
            viewBtn.Click += (s, e) =>
            {
                grid.Visible = !grid.Visible;
                list.Visible = header.Visible = !grid.Visible;
                viewBtn.IconGlyph = grid.Visible ? Glyph.List : Glyph.Grid;
                settings.PictureView = grid.Visible;
                if (grid.Visible) { grid.Invalidate(); var f = SelectedBlueprints().FirstOrDefault(); if (f != null) grid.ScrollTo(f); }
                FitColumns();
            };
            searchRow.Controls.Add(viewBtn, 1, 0);
            filter.Items.AddRange(new object[] { "All blueprints", "Not sorted yet", "Shared to library", "New since last time", "Has other versions", "Cost out of date" });
            filter.SelectedIndex = 0;
            kindFilter.Items.AddRange(new object[] { "Any", "Production", "Power", "Logistics", "Building" });
            kindFilter.SelectedIndex = 0;
            mkFilter.Items.AddRange(new object[] { "Any", "Mk.1", "Mk.2", "Mk.3" });
            mkFilter.SelectedIndex = 0;
            list.Columns.Add("Name", 230);
            list.Columns.Add("In menu", 150);
            list.Columns.Add("Parts", 64, HorizontalAlignment.Right);
            list.Columns.Add("Size", 62);
            list.Columns.Add("Changed", 96);
            foreach (ColumnHeader c in list.Columns) header.Columns.Add((c.Text, c.Width, c.TextAlign == HorizontalAlignment.Right));
            header.WidthOf = i => list.Columns[i].Width;
            list.SmallImageList = rowHeight;
            list.BackColor = Theme.Card;
            listCard.Controls.Add(grid);
            listCard.Controls.Add(list);
            listCard.Controls.Add(header);
            listCard.Controls.Add(filterRow);
            listCard.Controls.Add(searchRow);

            // ---- right card: preview + details ----
            var detailCard = new Card(null) { Padding = new Padding(12) };
            rightSplit = new SplitContainer { Dock = DockStyle.Fill, Orientation = Orientation.Horizontal, BackColor = Theme.Card, SplitterWidth = 10, FixedPanel = FixedPanel.Panel1 };
            rightSplit.Panel1.BackColor = rightSplit.Panel2.BackColor = Theme.Card;
            previewHost.Controls.Add(viewer3d);
            previewHost.Controls.Add(preview);
            preview.Visible = false;
            rightSplit.Panel1.Controls.Add(previewHost);
            actions = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 50, WrapContents = false, BackColor = Theme.Card, Padding = new Padding(0, 10, 0, 0) };
            actions.Controls.Add(new FlatButton("Share", Glyph.Share, BtnStyle.Primary, async (s, e) => await ShareSelected(), "Put it on map.aceclan.lol/blueprints") { Margin = new Padding(0, 0, 6, 0) });
            actions.Controls.Add(new FlatButton("Copy to world…", Glyph.Move, BtnStyle.Ghost, (s, e) => CopySelectedTo(null)) { Margin = new Padding(0, 2, 6, 0) });
            actions.Controls.Add(new FlatButton("Rename (F2)", Glyph.Rename, BtnStyle.Icon, (s, e) => RenameBlueprint()) { Margin = new Padding(0, 2, 2, 0) });
            actions.Controls.Add(new FlatButton("Description and colour", Glyph.Palette, BtnStyle.Icon, (s, e) => EditCfg()) { Margin = new Padding(0, 2, 2, 0) });
            actions.Controls.Add(new FlatButton("Big 3D view", Glyph.Open, BtnStyle.Icon, (s, e) => BigView()) { Margin = new Padding(0, 2, 2, 0) });
            actions.Controls.Add(new FlatButton("Delete (Del)", Glyph.Delete, BtnStyle.Icon, (s, e) => DeleteBlueprints()) { Margin = new Padding(0, 2, 0, 0) });
            rightSplit.Panel2.Controls.Add(details);
            rightSplit.Panel2.Controls.Add(actions);
            detailCard.Controls.Add(rightSplit);

            var split1 = new SplitContainer { Dock = DockStyle.Fill, BackColor = Theme.Bg, SplitterWidth = 12 };
            var split2 = new SplitContainer { Dock = DockStyle.Fill, BackColor = Theme.Bg, SplitterWidth = 12 };
            split1.Panel1.Controls.Add(menuCard);
            split1.Panel2.Controls.Add(split2);
            split2.Panel1.Controls.Add(listCard);
            split2.Panel2.Controls.Add(detailCard);
            split1.Panel1.BackColor = split1.Panel2.BackColor = split2.Panel1.BackColor = split2.Panel2.BackColor = Theme.Bg;
            var body = new Panel { Dock = DockStyle.Fill, Padding = new Padding(12), BackColor = Theme.Bg };
            body.Controls.Add(split1);

            var foot = new BarPanel { Dock = DockStyle.Bottom, Height = 30, Line = BarLine.Top };
            foot.Controls.Add(status);
            foot.Controls.Add(dirtyNote);

            Controls.Add(body);
            Controls.Add(tools);
            Controls.Add(head);
            Controls.Add(foot);
            Theme.Apply(this);
            menuNote.ForeColor = Theme.Soft; menuNote.BackColor = Theme.Card;
            status.ForeColor = Theme.Soft;
            tree.BackColor = list.BackColor = worlds.BackColor = Theme.Card;
            tree.Font = Theme.Body;

            // panel sizes: set once the window has its real size (not while it starts minimised)
            bool laidOut = false;
            void LayOut()
            {
                if (laidOut || WindowState == FormWindowState.Minimized || split1.Width < 600) return;
                laidOut = true;
                try
                {
                    split1.SplitterDistance = Math.Max(300, Math.Min(380, split1.Width * 26 / 100));
                    split2.SplitterDistance = Math.Max(420, split2.Width - Math.Max(400, Math.Min(560, split2.Width * 42 / 100)));
                    rightSplit.SplitterDistance = Math.Max(220, Math.Min(420, rightSplit.Height * 40 / 100));
                }
                catch { }
            }
            Resize += (s, e) => LayOut();
            Load += (s, e) =>
            {
                LayOut();
                if (settings.PictureView) viewBtn.PerformClickSafe();
                LoadSessions();
            };
            FormClosed += (s, e) => { try { modelsCts?.Cancel(); } catch { } };
            FormClosing += (s, e) =>
            {
                if (dirty && !closingAfterSave)
                {
                    // renames and deletes already changed the files, so leaving the menu unsaved drops them to Undefined
                    var r = MessageBox.Show(this, "The menu has changes that aren't in the game's save yet:\n\n" + string.Join("\n", history.Unsaved().TakeLast(8)) +
                        "\n\nSave them into the game now?\n\nYes = save, then close\nNo = close without saving\nCancel = keep working", "ACE Blueprint Organiser",
                        MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
                    if (r == DialogResult.Cancel) { e.Cancel = true; return; }
                    if (r == DialogResult.Yes)
                    {
                        e.Cancel = true;
                        BeginInvoke(new Action(async () => { if (await SaveMenuAsync(quiet: true)) { closingAfterSave = true; Close(); } }));
                        return;
                    }
                }
                RememberSeen();
                if (sessionDir != null) settings.LastSession = sessionDir;
                settings.Save();
            };

            sessionBox.SelectedIndexChanged += (s, e) => { if (sessionBox.SelectedItem is SessionItem si) OpenSession(si.Path); };
            saveBox.SelectedIndexChanged += (s, e) => { if (saveBox.SelectedItem is SaveItem sv) OpenSave(sv.Path); };
            search.TextChanged += (s, e) => FillList();
            filter.SelectedIndexChanged += (s, e) => FillList();
            kindFilter.SelectedIndexChanged += (s, e) => FillList();
            mkFilter.SelectedIndexChanged += (s, e) => FillList();
            dirtyNote.Cursor = Cursors.Hand;
            dirtyNote.Click += (s, e) => ShowUnsaved();
            watchTimer.Tick += (s, e) => { watchTimer.Stop(); FolderChanged(); };
            list.SelectedIndexChanged += (s, e) => { ShowDetails(); grid.Invalidate(); };
            list.ItemDrag += (s, e) => DoDragDrop(new DragNames(SelectedNames()), DragDropEffects.Move | DragDropEffects.Copy);
            list.DragEnter += (s, e) => e.Effect = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
            list.DragDrop += (s, e) => DropFiles(e);
            list.MouseUp += (s, e) => { if (e.Button == MouseButtons.Right && list.SelectedItems.Count > 0) ListMenu().Show(list, e.Location); };
            list.KeyDown += (s, e) =>
            {
                if (e.KeyCode == Keys.Delete) DeleteBlueprints();
                if (e.KeyCode == Keys.F2) RenameBlueprint();
                if (e.KeyCode == Keys.A && e.Control) { list.BeginUpdate(); foreach (ListViewItem it in list.Items) it.Selected = true; list.EndUpdate(); e.Handled = true; }
            };
            // picture view
            grid.Items = () => shownItems;
            grid.IsSelected = b => list.Items.Cast<ListViewItem>().Any(i => i.Selected && i.Tag == b);
            grid.Thumb = n => thumbs.Images.ContainsKey(n) ? thumbs.Images[n] : null;
            grid.Where = WhereOf;
            grid.Shared = b => SyncedSet().ContainsKey(b.Name);
            grid.Clicked += (b, keys) => SelectInList(b, keys);
            grid.DragStart += b => DoDragDrop(new DragNames(SelectedNames()), DragDropEffects.Move | DragDropEffects.Copy);
            grid.RightClicked += (b, p) => ListMenu().Show(grid, p);
            grid.Opened += b => BigView();
            grid.KeyDown += (s, e) => { if (e.KeyCode == Keys.Delete) DeleteBlueprints(); if (e.KeyCode == Keys.F2) RenameBlueprint(); };
            grid.DragEnter += (s, e) => e.Effect = e.Data.GetDataPresent(DataFormats.FileDrop) ? DragDropEffects.Copy : DragDropEffects.None;
            grid.DragDrop += (s, e) => DropFiles(e);
            // 3D view
            viewer3d.Failed += msg => { viewer3d.Visible = false; preview.Visible = true; preview.Blueprint = shown; status.Text = msg; };
            viewer3d.Stats += st => { stats[st.Name] = st; if (shown != null && shown.Name.Equals(st.Name, StringComparison.OrdinalIgnoreCase)) RenderDetails(shown); };
            viewer3d.Picture += SavePicture;
            viewer3d.BigWanted += BigView;
            header.ColumnClick += c => { sortColumn = c == sortColumn ? -c - 1 : c; FillList(); };
            list.DrawColumnHeader += (s, e) => e.DrawDefault = false;
            list.DrawItem += DrawListItem;
            list.DrawSubItem += (s, e) => { };
            list.MouseMove += (s, e) =>
            {
                var it = list.GetItemAt(e.X, e.Y);
                int i = it?.Index ?? -1;
                if (i == hotRow) return;
                int old = hotRow; hotRow = i;
                if (old >= 0 && old < list.Items.Count) list.Invalidate(list.Items[old].Bounds);
                if (i >= 0) list.Invalidate(it.Bounds);
            };
            list.MouseLeave += (s, e) => { int old = hotRow; hotRow = -1; if (old >= 0 && old < list.Items.Count) list.Invalidate(list.Items[old].Bounds); };
            list.Resize += (s, e) => FitColumns();
            list.ClientSizeChanged += (s, e) => FitColumns();
            list.HandleCreated += (s, e) => Native.IconSpacing(list, 150, 168);

            tree.ItemDrag += (s, e) => { if (e.Item is TreeNode n) DoDragDrop(n, DragDropEffects.Move); };
            tree.DragOver += TreeDragOver;
            tree.DragDrop += TreeDragDrop;
            tree.AfterSelect += (s, e) =>
            {
                if (syncing) return;
                if (tree.SelectedNode?.Tag is NodeTag t && t.Kind == NodeKind.Blueprint && byName.TryGetValue(t.Bp, out var bp))
                {
                    // one selection: the list follows the menu
                    syncing = true;
                    try
                    {
                        list.BeginUpdate();
                        foreach (ListViewItem it in list.Items) it.Selected = it.Tag == bp;
                        list.EndUpdate();
                        var row = list.Items.Cast<ListViewItem>().FirstOrDefault(i => i.Tag == bp);
                        row?.EnsureVisible();
                        if (grid.Visible) grid.ScrollTo(bp);
                    }
                    finally { syncing = false; }
                    ShowBlueprint(bp);
                    grid.Invalidate();
                }
            };
            tree.NodeMouseClick += (s, e) =>
            {
                if (e.Button == MouseButtons.Right) { tree.SelectedNode = e.Node; TreeMenu().Show(tree, e.Location); return; }
                if (e.Button == MouseButtons.Left && e.Node.Nodes.Count > 0 && e.X < 34 + e.Node.Level * 18) e.Node.Toggle();
            };
            tree.KeyDown += (s, e) =>
            {
                if (e.KeyCode == Keys.F2) RenameNode();
                if (e.KeyCode == Keys.Delete) DeleteNode();
                // Alt+Up / Alt+Down: move the selected category, sub-category or blueprint
                if (e.Alt && (e.KeyCode == Keys.Up || e.KeyCode == Keys.Down)) { MoveNode(e.KeyCode == Keys.Up ? -1 : 1); e.Handled = e.SuppressKeyPress = true; }
            };
            tree.DrawMode = TreeViewDrawMode.OwnerDrawAll;
            tree.DrawNode += DrawTreeNode;

            worlds.DrawItem += DrawWorld;
            worlds.DragOver += (s, e) =>
            {
                bool ok = e.Data.GetDataPresent(typeof(DragNames)) || e.Data.GetDataPresent(typeof(TreeNode));
                e.Effect = ok ? DragDropEffects.Copy : DragDropEffects.None;
                int i = ok ? worlds.IndexFromPoint(worlds.PointToClient(new Point(e.X, e.Y))) : -1;
                if (i != dropWorld) { dropWorld = i; worlds.Invalidate(); }
            };
            worlds.DragLeave += (s, e) => { dropWorld = -1; worlds.Invalidate(); };
            worlds.DragDrop += (s, e) =>
            {
                dropWorld = -1; worlds.Invalidate();
                var p = worlds.PointToClient(new Point(e.X, e.Y));
                int i = worlds.IndexFromPoint(p);
                if (i < 0 || !(worlds.Items[i] is SessionItem si)) return;
                var names = e.Data.GetData(typeof(DragNames)) is DragNames dn ? dn.Names : NamesUnder(e.Data.GetData(typeof(TreeNode)) as TreeNode);
                CopyTo(names, si.Path);
            };
            worlds.DoubleClick += (s, e) => { if (worlds.SelectedItem is SessionItem si) SelectSession(si.Path); };
        }

        /// <summary>Blueprints with the same name in the user's other worlds (same file or another version).</summary>
        Dictionary<string, List<(string World, bool Same)>> FindElsewhere(string dir)
        {
            var o = new Dictionary<string, List<(string, bool)>>(StringComparer.OrdinalIgnoreCase);
            try
            {
                foreach (var si in sessionBox.Items.Cast<SessionItem>())
                {
                    if (si.Path == dir || !Directory.Exists(si.Path)) continue;
                    foreach (var f in Directory.GetFiles(si.Path, "*.sbp"))
                    {
                        string n = Path.GetFileNameWithoutExtension(f);
                        if (!byName.TryGetValue(n, out var mine)) continue;
                        bool same;
                        try { var fi = new FileInfo(f); same = fi.Length == mine.Bytes && File.ReadAllBytes(f).AsSpan().SequenceEqual(File.ReadAllBytes(mine.SbpPath)); }
                        catch { same = false; }
                        if (!o.TryGetValue(n, out var l)) o[n] = l = new List<(string, bool)>();
                        l.Add((Path.GetFileName(si.Path), same));
                    }
                }
            }
            catch { }
            return o;
        }

        /// <summary>Tile pictures: the flat drawing at once, then the real 3D models (cached) as they're made.</summary>
        void MakeThumbs()
        {
            var todo = new List<BlueprintInfo>();
            foreach (var b in blueprints)
            {
                Image img = null;
                var cached = ThumbMaker.CachePath(b);
                if (cached != null && File.Exists(cached))
                    try { using var fs = File.OpenRead(cached); img = ThumbMaker.Square(Image.FromStream(fs)); } catch { img = null; }
                if (img == null) { img = PreviewPainter.Thumb(b, 160); if (cached != null && b.Parts.Count > 0) todo.Add(b); }
                if (thumbs.Images.ContainsKey(b.Name)) thumbs.Images.RemoveByKey(b.Name);
                thumbs.Images.Add(b.Name, img);
            }
            if (todo.Count == 0) return;
            if (thumbMaker == null || thumbMaker.IsDisposed)
            {
                thumbMaker = new ThumbMaker();
                thumbMaker.Made += (b, img) =>
                {
                    if (!byName.TryGetValue(b.Name, out var cur) || cur != b) return;
                    if (thumbs.Images.ContainsKey(b.Name)) thumbs.Images.RemoveByKey(b.Name);
                    thumbs.Images.Add(b.Name, img);
                    grid.Invalidate();
                };
                FormClosed += (s2, e2) => { try { thumbMaker.Close(); } catch { } };
            }
            thumbMaker.Make(todo);
        }

        /// <summary>Nothing picked: the 3D area folds away and the overview gets the room.</summary>
        void SetPicked(bool picked)
        {
            if (rightSplit.Panel1Collapsed == !picked) return;
            rightSplit.Panel1Collapsed = !picked;
            foreach (Control c in actions.Controls) c.Enabled = picked;
        }

        static int SafeCount(string dir) { try { return Directory.GetFiles(dir, "*.sbp").Length; } catch { return 0; } }

        /// <summary>Name column takes what's left so there's never a sideways scroll bar or a gap.</summary>
        void FitColumns()
        {
            if (list.Columns.Count < 5) return;
            // drop the least useful columns first when it's narrow, so names always get room
            int avail = list.ClientSize.Width - 2;
            int[] want = { 0, 150, 64, 62, 96 };
            int[] order = { 3, 4 };      // Size, then Changed
            var w = (int[])want.Clone();
            foreach (int c in order) if (avail - w.Skip(1).Sum() < 190) w[c] = 0;
            if (avail - w.Skip(1).Sum() < 170) w[1] = 120;
            w[0] = Math.Max(120, avail - w.Skip(1).Sum());
            for (int i = 0; i < 5; i++) if (list.Columns[i].Width != w[i]) list.Columns[i].Width = w[i];
            header.Invalidate();
        }

        void DrawListItem(object sender, DrawListViewItemEventArgs e)
        {
            var g = e.Graphics;
            var b = (BlueprintInfo)e.Item.Tag;
            bool sel = e.Item.Selected, hot = e.ItemIndex == hotRow;
            bool synced = SyncedSet().ContainsKey(b.Name);
            if (list.View != View.Details)
            {
                // picture tiles
                using (var bg = new SolidBrush(Theme.Card)) g.FillRectangle(bg, e.Bounds);
                var tile = Rectangle.Inflate(e.Bounds, -4, -3);
                Draw.Fill(g, tile, 10, sel ? Theme.Sel : hot ? Theme.Raised : Theme.Card);
                if (sel) Draw.Stroke(g, tile, 10, Theme.SelEdge, 1.5f);
                var img = thumbs.Images[b.Name];
                if (img != null) g.DrawImage(img, tile.X + (tile.Width - img.Width) / 2, tile.Y + 6);
                var tr = new Rectangle(tile.X + 4, tile.Y + 6 + thumbs.ImageSize.Height + 2, tile.Width - 8, tile.Bottom - (tile.Y + thumbs.ImageSize.Height + 8));
                TextRenderer.DrawText(g, b.Name, Theme.Small, tr, Theme.Text, TextFormatFlags.HorizontalCenter | TextFormatFlags.Top | TextFormatFlags.WordBreak | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                return;
            }
            var row = e.Bounds;
            using (var bg = new SolidBrush(Theme.Card)) g.FillRectangle(bg, row);
            var inset = new Rectangle(row.X + 2, row.Y + 2, list.ClientSize.Width - 4, row.Height - 4);
            if (sel) { Draw.Fill(g, inset, 7, Theme.Sel); Draw.Fill(g, new Rectangle(inset.X, inset.Y + 7, 3, inset.Height - 14), 1.5f, Theme.Accent); }
            else if (hot) Draw.Fill(g, inset, 7, Theme.Raised);

            int x = row.X;
            var flagsL = TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
            // name, with a dot for what kind of blueprint it is
            int w0 = list.Columns[0].Width;
            using (var dot = new SolidBrush(b.Error != null ? Theme.Bad : PreviewPainter.KindColor(MainKind(b))))
                { var m = g.SmoothingMode; g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; g.FillEllipse(dot, x + 14, row.Y + row.Height / 2 - 4, 8, 8); g.SmoothingMode = m; }
            int nameRight = x + w0 - 10;
            if (synced)
            {
                TextRenderer.DrawText(g, Glyph.Sync, Glyph.Get(8.5f), new Rectangle(nameRight - 16, row.Y, 16, row.Height), Theme.Good, TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                nameRight -= 22;
            }
            if (newNames.Contains(b.Name))
            {
                // saved in game since this world was last opened here
                int pw = TextRenderer.MeasureText(g, "new", Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width + 14;
                Draw.Pill(g, "new", Theme.Small, new Point(nameRight - pw, row.Y + (row.Height - 20) / 2), Theme.AccentHi, Color.FromArgb(58, 44, 28));
                nameRight -= pw + 6;
            }
            TextRenderer.DrawText(g, b.Name, sel ? Theme.Bold : Theme.Body, new Rectangle(x + 30, row.Y, nameRight - x - 30, row.Height), b.Error != null ? Theme.BadText : Theme.Text, flagsL);
            x += w0;
            // where it is in the menu, as a pill
            string where = e.Item.SubItems[1].Text;
            if (where.Length > 0)
            {
                bool undef = where == "Undefined";
                var pr = new Rectangle(x + 8, row.Y + (row.Height - 22) / 2, list.Columns[1].Width - 16, 22);
                var sz = TextRenderer.MeasureText(g, where, Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                pr.Width = Math.Min(pr.Width, sz.Width + 16);
                Draw.Fill(g, pr, 11, undef ? Theme.Raised : Color.FromArgb(52, 42, 30));
                TextRenderer.DrawText(g, where, Theme.Small, new Rectangle(pr.X + 8, pr.Y, pr.Width - 14, pr.Height), undef ? Theme.Soft : Theme.AccentHi, flagsL);
            }
            x += list.Columns[1].Width;
            TextRenderer.DrawText(g, e.Item.SubItems[2].Text, Theme.Bold, new Rectangle(x, row.Y, list.Columns[2].Width - 12, row.Height), Theme.Text, flagsL | TextFormatFlags.Right);
            x += list.Columns[2].Width;
            TextRenderer.DrawText(g, e.Item.SubItems[3].Text, Theme.Small, new Rectangle(x + 12, row.Y, list.Columns[3].Width - 14, row.Height), Theme.Soft, flagsL);
            x += list.Columns[3].Width;
            TextRenderer.DrawText(g, e.Item.SubItems[4].Text, Theme.Small, new Rectangle(x + 6, row.Y, list.Columns[4].Width - 10, row.Height), Theme.Soft, flagsL);
        }

        static PartKind MainKind(BlueprintInfo b)
        {
            var k = b.Parts.Where(p => Names.Kind(p.Class) != PartKind.Structure).GroupBy(p => Names.Kind(p.Class)).OrderByDescending(gr => gr.Count()).FirstOrDefault();
            if (b.Parts.Any(p => Names.Kind(p.Class) == PartKind.Production)) return PartKind.Production;
            return k?.Key ?? PartKind.Structure;
        }

        void DrawWorld(object sender, DrawItemEventArgs e)
        {
            var g = e.Graphics;
            using (var bg = new SolidBrush(Theme.Card)) g.FillRectangle(bg, e.Bounds);
            if (e.Index < 0 || e.Index >= worlds.Items.Count) return;
            var si = worlds.Items[e.Index] as SessionItem;
            bool drop = e.Index == dropWorld;
            var r = new Rectangle(e.Bounds.X, e.Bounds.Y + 3, e.Bounds.Width - 2, e.Bounds.Height - 6);
            Draw.Fill(g, r, 8, drop ? Theme.Sel : Theme.Raised);
            Draw.Stroke(g, r, 8, drop ? Theme.Accent : Theme.CardEdge, drop ? 1.5f : 1);
            TextRenderer.DrawText(g, Glyph.Globe, Glyph.Get(10f), new Rectangle(r.X + 8, r.Y, 22, r.Height), drop ? Theme.Accent : Theme.Soft, TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            string name = si != null ? Path.GetFileName(si.Path) : worlds.Items[e.Index].ToString();
            int n = si?.Count ?? 0;
            string right = drop ? "Drop to copy here" : $"{n} blueprint{(n == 1 ? "" : "s")}";
            var rw = TextRenderer.MeasureText(g, right, Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width;
            TextRenderer.DrawText(g, name, Theme.Bold, new Rectangle(r.X + 36, r.Y, r.Width - 50 - rw, r.Height), Theme.Text, TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine);
            TextRenderer.DrawText(g, right, Theme.Small, new Rectangle(r.Right - rw - 12, r.Y, rw + 4, r.Height), drop ? Theme.Accent : Theme.Soft, TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        }
        int sortColumn;
        bool reselecting, busy;

        sealed class SessionItem { public string Path; public string Label; public int Count; public override string ToString() => Label; }
        sealed class SaveItem { public string Path; public string Label; public override string ToString() => Label; }
        sealed class DragNames { public List<string> Names; public DragNames(List<string> n) { Names = n; } }

        // ================= loading =================

        string Root => string.IsNullOrWhiteSpace(settings.BlueprintsRoot) ? Library.BlueprintsDir : settings.BlueprintsRoot;

        void LoadSessions(string select = null)
        {
            var sessions = Library.Sessions(Root);
            sessionBox.Clear();
            foreach (var d in sessions)
            {
                int n = Directory.GetFiles(d, "*.sbp").Length;
                sessionBox.Items.Add(new SessionItem { Path = d, Label = $"{Path.GetFileName(d)}  ·  {n}", Count = n });
            }
            if (sessionDir != null && !sessions.Contains(sessionDir)) sessionBox.Items.Add(new SessionItem { Path = sessionDir, Label = Path.GetFileName(sessionDir) + "  (other folder)", Count = SafeCount(sessionDir) });
            if (sessionBox.Items.Count == 0)
            {
                status.Text = $"No blueprint folders found in {Root}. Make a blueprint in game first, or use Other folder…";
                return;
            }
            select ??= sessionDir;
            if (select == null && !string.IsNullOrEmpty(settings.LastSession)) select = settings.LastSession;
            var pick = sessionBox.Items.Cast<SessionItem>().FirstOrDefault(s => s.Path == select) ?? NewestPlayedWorld()
                ?? sessionBox.Items.Cast<SessionItem>().OrderByDescending(s => Directory.GetLastWriteTimeUtc(s.Path)).First();
            sessionBox.SelectedItem = pick;
        }

        /// <summary>The world whose save was written last (that's the one being played), not just the newest blueprint folder.</summary>
        SessionItem NewestPlayedWorld()
        {
            try
            {
                foreach (var sv in Library.SavesFor(null))
                {
                    var it = sessionBox.Items.Cast<SessionItem>().FirstOrDefault(s => string.Equals(Path.GetFileName(s.Path), sv.SessionName, StringComparison.OrdinalIgnoreCase));
                    if (it != null) return it;
                }
            }
            catch { }
            return null;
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
            RememberSeen();              // the world being left: what's there now is no longer "new" next time
            sessionDir = dir;
            dirty = false;
            history.Clear();
            UseWaitCursor = true;
            try
            {
                blueprints = Library.LoadFolder(dir);
                byName = blueprints.GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
                // new = not here when this world was last open in the app (first time: nothing is new)
                newNames = settings.Seen.TryGetValue(dir, out var seen)
                    ? new HashSet<string>(blueprints.Select(b => b.Name).Except(seen, StringComparer.OrdinalIgnoreCase), StringComparer.OrdinalIgnoreCase)
                    : new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                FindSiblings();
                thumbs.Images.Clear();
                MakeThumbs();
                shown = null;
                elsewhere = FindElsewhere(dir);
                Watch(dir);
                KeepCopies(blueprints);

                worlds.Items.Clear();
                foreach (SessionItem s in sessionBox.Items) if (s.Path != dir) worlds.Items.Add(s);

                // saves for this world
                saveBox.Clear();
                string session = Path.GetFileName(dir);
                var saves = Library.SavesFor(session);
                foreach (var sv in saves)
                    saveBox.Items.Add(new SaveItem { Path = sv.Path, Label = $"{Path.GetFileNameWithoutExtension(sv.Path)}  ·  {File.GetLastWriteTime(sv.Path):d MMM HH:mm}" });
                if (settings.SaveForSession.TryGetValue(dir, out var chosen) && File.Exists(chosen) && !saves.Any(s => s.Path == chosen))
                    saveBox.Items.Insert(0, new SaveItem { Path = chosen, Label = Path.GetFileName(chosen) + "  (picked by you)" });
                save = null; menu = new List<BpCategory>();
                ResetHistory();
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
            StartRealModels();
            if (newNames.Count > 0) status.Text = $"{newNames.Count} new blueprint(s) since you last opened {Path.GetFileName(dir)}. Show › New since last time lists them; Auto-sort files them.";
        }

        // ================= real game models =================

        FlatButton modelsBtn;
        CancellationTokenSource modelsCts;
        string ModelsLabel => settings.RealModels ? "Game models: on" : "Game models: off";

        /// <summary>
        /// Reads the real models of every building in this world's blueprints from the installed game (Models/GameModels.cs),
        /// in the background, then hands them to every 3D view and remakes the tile pictures. No game: ACE's own models, no message.
        /// </summary>
        async void StartRealModels()
        {
            try { modelsCts?.Cancel(); } catch { }
            if (!settings.RealModels) return;
            var cts = modelsCts = new CancellationTokenSource();
            var classes = blueprints.SelectMany(b => b.Parts).Select(p => p.Class).Where(c => c != null && c.StartsWith("Build_")).Distinct().ToList();
            if (classes.Count == 0) return;
            var progress = new Progress<string>(msg => { if (!cts.IsCancellationRequested && !IsDisposed) status.Text = msg; });
            string dir = null;
            try { dir = await GameModels.EnsureAsync(classes, progress, cts.Token); }
            catch (OperationCanceledException) { return; }
            catch (Exception ex) { GameModels.Log("app: " + ex.GetType().Name + " " + ex.Message); }
            if (cts.IsCancellationRequested || IsDisposed || !settings.RealModels) return;
            UpdateStatus();
            if (dir == null) return;
            string manifest;
            try { manifest = File.ReadAllText(Path.Combine(dir, "manifest.json")); } catch { return; }
            if (manifest == lastManifest) return;
            lastManifest = manifest;
            Viewer3D.UseModels(dir, manifest);
            MakeThumbs();
            grid.Invalidate();
        }
        string lastManifest;

        void ToggleRealModels()
        {
            settings.RealModels = !settings.RealModels;
            settings.Save();
            modelsBtn.Text = ModelsLabel;
            if (settings.RealModels) StartRealModels();
            else
            {
                try { modelsCts?.Cancel(); } catch { }
                lastManifest = null;
                Viewer3D.UseModels(null, null);
                MakeThumbs();
                grid.Invalidate();
                UpdateStatus();
            }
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
                ResetHistory();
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
        void AddLooseBlueprints(List<BpCategory> into = null)
        {
            into ??= menu;
            var listed = new HashSet<string>(into.SelectMany(c => c.AllBlueprints), StringComparer.OrdinalIgnoreCase);
            var loose = blueprints.Where(b => !listed.Contains(b.Name)).Select(b => b.Name).ToList();
            if (loose.Count == 0) return;
            UndefinedSub(into).Blueprints.AddRange(loose);
        }

        BpSubCategory UndefinedSub(List<BpCategory> menu = null)
        {
            menu ??= this.menu;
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
            var it = new SessionItem { Path = d.SelectedPath, Label = Path.GetFileName(d.SelectedPath) + "  (other folder)", Count = SafeCount(d.SelectedPath) };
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
                bool flat = cat.IsUndefined && cat.Subs.Count == 1;   // "Undefined > Undefined": show its blueprints straight under it
                if (flat)
                {
                    var sub = cat.Subs[0];
                    foreach (var bpn in sub.Blueprints.OrderBy(x => x, StringComparer.CurrentCultureIgnoreCase))
                    {
                        var bn = new TreeNode(bpn) { Tag = new NodeTag { Kind = NodeKind.Blueprint, Cat = cat, Sub = sub, Bp = bpn } };
                        cn.Nodes.Add(bn);
                        if (selTag != null && selTag.Kind == NodeKind.Blueprint && selTag.Bp == bpn) toSelect = bn;
                    }
                }
                foreach (var sub in flat ? Enumerable.Empty<BpSubCategory>() : OrderedSubs(cat))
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
                if (expanded.Contains("c:" + cat.Name) || (first && !cat.IsUndefined)) cn.Expand();
                if (selTag != null && selTag.Kind == NodeKind.Category && selTag.Cat == cat) toSelect ??= cn;
            }
            tree.EndUpdate();
            if (toSelect != null) { tree.SelectedNode = toSelect; toSelect.EnsureVisible(); }
            tree.Enabled = save != null && save.HasCategories;
            saveMenuBtn.Enabled = tree.Enabled;
            saveMenuBtn.Dot = dirty; dirtyNote.Text = dirty ? "● Menu changed, not saved to the game yet" : "";
        }

        static IEnumerable<BpCategory> Ordered(List<BpCategory> cats) => cats.Where(c => !c.IsUndefined).Concat(cats.Where(c => c.IsUndefined));
        static IEnumerable<BpSubCategory> OrderedSubs(BpCategory cat) => cat.Subs.Where(s => !s.IsUndefined).Concat(cat.Subs.Where(s => s.IsUndefined));

        void DrawTreeNode(object sender, DrawTreeNodeEventArgs e)
        {
            if (e.Bounds.IsEmpty || e.Bounds.Height <= 0) return;
            var g = e.Graphics;
            var t = e.Node.Tag as NodeTag;
            bool sel = (e.State & TreeNodeStates.Selected) != 0 || e.Node.IsSelected;
            var row = new Rectangle(0, e.Bounds.Y, tree.ClientSize.Width, e.Bounds.Height);
            using (var bg = new SolidBrush(Theme.Card)) g.FillRectangle(bg, row);
            var inset = new Rectangle(row.X + 2, row.Y + 2, row.Width - 4, row.Height - 4);
            if (sel) { Draw.Fill(g, inset, 7, Theme.Sel); Draw.Fill(g, new Rectangle(inset.X, inset.Y + 7, 3, inset.Height - 14), 1.5f, Theme.Accent); }

            int x = 10 + e.Node.Level * 18;
            var mid = TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis;
            if (e.Node.Nodes.Count > 0)
                TextRenderer.DrawText(g, e.Node.IsExpanded ? Glyph.Down : Glyph.Right, Glyph.Get(7.5f), new Rectangle(x, row.Y, 16, row.Height), Theme.Soft, mid | TextFormatFlags.HorizontalCenter);
            x += 20;

            string badge = null; Color fg = Theme.Text; Font f = Theme.Body; Color badgeBg = Theme.Raised, badgeFg = Theme.Soft;
            switch (t?.Kind)
            {
                case NodeKind.Category:
                    {
                        bool u = t.Cat.IsUndefined;
                        var box = new Rectangle(x, row.Y + (row.Height - 22) / 2, 22, 22);
                        Draw.Fill(g, box, 6, u ? Theme.Raised : Color.FromArgb(58, 44, 28));
                        TextRenderer.DrawText(g, u ? Glyph.Warning : Glyph.Folder, Glyph.Get(8.5f), box, u ? Theme.Soft : Theme.Accent, mid | TextFormatFlags.HorizontalCenter);
                        x += 30;
                        f = Theme.Bold; fg = u ? Theme.Soft : Theme.Text;
                        int n = t.Cat.AllBlueprints.Count();
                        badge = n.ToString();
                        if (u && n > 0) { badgeBg = Color.FromArgb(58, 44, 28); badgeFg = Theme.AccentHi; badge = $"{n} to sort"; }
                        break;
                    }
                case NodeKind.Sub:
                    f = Theme.Bold; fg = t.Sub.IsUndefined ? Theme.Soft : Draw.Mix(Theme.Text, Theme.Soft, .25f);
                    badge = t.Sub.Blueprints.Count.ToString();
                    break;
                case NodeKind.Blueprint:
                    {
                        bool have = byName.TryGetValue(t.Bp, out var bp);
                        using (var dot = new SolidBrush(have ? PreviewPainter.KindColor(MainKind(bp)) : Theme.Faint))
                        { var m = g.SmoothingMode; g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias; g.FillEllipse(dot, x + 1, row.Y + row.Height / 2 - 3, 7, 7); g.SmoothingMode = m; }
                        x += 16;
                        if (!have) { fg = Theme.Faint; badge = "no file here"; }
                        else if (newNames.Contains(t.Bp)) { badge = "new"; badgeFg = Theme.AccentHi; badgeBg = Color.FromArgb(58, 44, 28); }
                        else if (SyncedSet().ContainsKey(t.Bp)) { badge = "shared"; badgeFg = Theme.Good; badgeBg = Color.FromArgb(30, 52, 40); }
                        break;
                    }
            }
            int right = row.Right - 10;
            if (badge != null)
            {
                var bw = TextRenderer.MeasureText(g, badge, Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width + 14;
                Draw.Pill(g, badge, Theme.Small, new Point(right - bw, row.Y + (row.Height - 20) / 2), badgeFg, badgeBg);
                right -= bw + 8;
            }
            TextRenderer.DrawText(g, e.Node.Text, f, new Rectangle(x, row.Y, Math.Max(10, right - x), row.Height), fg, mid);
        }

        NodeTag Sel => tree.SelectedNode?.Tag as NodeTag;

        /// <summary>
        /// Call after any change to the menu (and/or files): records it for undo, works out whether the menu now
        /// differs from the save, and redraws. undoFiles/redoFiles carry the file side of renames, deletes and edits.
        /// </summary>
        void Changed(string label, Action undoFiles = null, Action redoFiles = null)
        {
            history.Push(label, lastMenu, menu, undoFiles, redoFiles);
            lastMenu = BpCategory.CopyMenu(menu);
            Refresh_();
        }

        /// <summary>Redraw everything that shows the menu.</summary>
        void Refresh_()
        {
            dirty = save?.HasCategories == true && !BpCategory.SameMenu(Ordered(menu).ToList(), Ordered(savedMenu).ToList());
            BuildTree();
            FillList();
            UpdateStatus();
        }

        /// <summary>A new menu was read (or written): undo starts again from here.</summary>
        void ResetHistory()
        {
            history.Clear();
            lastMenu = BpCategory.CopyMenu(menu);
            savedMenu = BpCategory.CopyMenu(menu);
        }

        void Undo()
        {
            if (!history.CanUndo) { status.Text = "Nothing to undo."; return; }
            string what = history.UndoLabel;
            try { quietUntil = DateTime.Now.AddSeconds(3); menu = history.Undo(); }
            catch (Exception e) { Ask.Error(this, $"Couldn't undo \"{what}\" fully: {e.Message}"); }
            AfterUndoRedo("Undid: " + what);
        }

        void Redo()
        {
            if (!history.CanRedo) { status.Text = "Nothing to redo."; return; }
            string what = history.RedoLabel;
            try { quietUntil = DateTime.Now.AddSeconds(3); menu = history.Redo(); }
            catch (Exception e) { Ask.Error(this, $"Couldn't redo \"{what}\" fully: {e.Message}"); }
            AfterUndoRedo("Redid: " + what);
        }

        void AfterUndoRedo(string msg)
        {
            // files may have moved back: read the folder again, keeping the menu we just put back
            menu ??= BpCategory.CopyMenu(lastMenu);
            lastMenu = BpCategory.CopyMenu(menu);
            ReloadFiles();
            Refresh_();
            status.Text = msg;
        }

        void ShowUnsaved()
        {
            if (!dirty) return;
            new LinesDialog("Not saved yet", "These changes are in the app but not in the game's save yet. Save menu to game (Ctrl+S) writes them; Ctrl+Z undoes the last one.", history.Unsaved()).ShowDialog(this);
        }

        static string MovedLabel(List<string> names, NodeTag tt)
        {
            string what = names.Count == 1 ? names[0] : names.Count + " blueprints";
            string to = tt.Kind == NodeKind.Category ? tt.Cat.Name : $"{tt.Cat.Name} › {tt.Sub.Name}";
            return $"Moved {what} to {to}";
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
            Changed($"New category {cat.Name}");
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
            Changed($"New sub-category {cat.Name} › {sub.Name}");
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
            Changed($"Renamed {old} to {name}");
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
            Changed($"Deleted {what}");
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
            Changed("Sorted A–Z");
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
            Changed("Moved up/down");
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
                        Changed($"Moved {st.Sub.Name}");
                        break;
                    }
                case NodeKind.Category:
                    {
                        if (st.Cat.IsUndefined || tt.Kind != NodeKind.Category) return;
                        menu.Remove(st.Cat);
                        int i = tt.Cat.IsUndefined ? menu.Count(c => !c.IsUndefined) : menu.IndexOf(tt.Cat);
                        menu.Insert(Math.Max(0, i), st.Cat);
                        Changed($"Moved category {st.Cat.Name}");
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
            Changed(MovedLabel(names, tt));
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

        async void SaveMenu() => await SaveMenuAsync();

        /// <summary>Write the menu into the save. Returns true when it was saved. quiet = no "Saved" box (used when closing).</summary>
        async Task<bool> SaveMenuAsync(bool quiet = false)
        {
            if (save == null || !save.HasCategories || busy) return false;
            bool failed = false, ok = false;
            bool inGameFolder = save.Path.StartsWith(Library.SaveGamesDir, StringComparison.OrdinalIgnoreCase);
            if (inGameFolder && Library.GameRunning())
            {
                Ask.Error(this, "Satisfactory is running. Close the game first: it keeps its own copy of the menu and would overwrite this when it next saves.");
                return false;
            }
            try
            {
                busy = true;
                UseWaitCursor = true;
                saveMenuBtn.Enabled = false;
                status.Text = "Backing up and writing the save…";
                // never touch a save without a backup
                var sv = save; var root = Root; var world = sessionDir;
                int keep = settings.BackupKeep, days = settings.BackupDays;
                // this world's blueprints + the save only, then drop old automatic backups (see Library.PrunePlan)
                var zip = await Task.Run(() =>
                {
                    var z = world != null ? Library.BackupWorld(world, new[] { sv.Path }, "before menu change", root) : Library.Backup(new[] { sv.Path }, "before menu change", root);
                    try { Library.Prune(keep, days); } catch { }
                    return z;
                });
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
                ok = true;
                // undo still works after saving; the "not saved yet" list starts again
                lastMenu = BpCategory.CopyMenu(menu);
                savedMenu = BpCategory.CopyMenu(menu);
                history.MarkSaved();
                BuildTree();
                UpdateStatus();
                status.Text = $"Saved the menu into {Path.GetFileName(save.Path)}. Backup: {Path.GetFileName(zip)}";
                if (!quiet) Ask.Info(this, $"Saved. Load {Path.GetFileNameWithoutExtension(save.Path)} in Satisfactory to see the new menu.\n\nA backup of the save from before the change is in:\n{zip}");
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
            return ok;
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
            var synced = SyncedSet();
            var query = Query.Parse(search.Text);
            var ctx = QueryContext();
            IEnumerable<BlueprintInfo> items = blueprints.Where(b => query.Matches(b, ctx));
            // the three pickers stack: Show, then Kind, then Designer
            switch (filter.SelectedIndex)
            {
                case 1: items = items.Where(b => WhereIs(b.Name) == "Undefined"); break;
                case 2: items = items.Where(b => synced.ContainsKey(b.Name)); break;
                case 3: items = items.Where(b => newNames.Contains(b.Name)); break;
                case 4: items = items.Where(b => siblings.ContainsKey(b.Name)); break;
                case 5: items = items.Where(b => GameData.Current?.Check(b).LooksStale == true); break;
            }
            switch (kindFilter.SelectedIndex)
            {
                case 1: items = items.Where(b => b.Parts.Any(p => Names.Kind(p.Class) == PartKind.Production)); break;
                case 2: items = items.Where(b => b.Parts.Any(p => Names.Kind(p.Class) == PartKind.Power && p.Class.Contains("Generator"))); break;
                case 3: items = items.Where(b => b.Parts.Count > 0 && b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Logistics) * 2 >= b.Parts.Count); break;
                case 4: items = items.Where(b => b.Parts.Count > 0 && b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Structure) * 2 >= b.Parts.Count); break;
            }
            if (mkFilter.SelectedIndex > 0) items = items.Where(b => b.DesignerMk == mkFilter.SelectedIndex);
            int col = sortColumn < 0 ? -sortColumn - 1 : sortColumn;
            Func<BlueprintInfo, IComparable> key = col switch
            {
                1 => b => WhereIs(b.Name), 2 => b => b.Parts.Count, 3 => b => b.SizeX * 100 + b.SizeY, 4 => b => b.Modified, _ => b => b.Name.ToLowerInvariant()
            };
            items = sortColumn < 0 ? items.OrderByDescending(key) : items.OrderBy(key);
            header.SortColumn = col; header.Descending = sortColumn < 0; header.Invalidate();

            var selected = new HashSet<string>(SelectedNames());
            shownItems = items.ToList();
            list.BeginUpdate();
            list.Items.Clear();
            foreach (var b in shownItems)
            {
                var it = new ListViewItem(b.Name, b.Name) { Tag = b };
                it.SubItems.Add(WhereIs(b.Name));
                it.SubItems.Add(b.Error != null && b.Parts.Count == 0 ? "?" : b.Parts.Count.ToString());
                it.SubItems.Add($"{b.SizeX}×{b.SizeY}");
                it.SubItems.Add(b.Modified.ToString("d MMM yy"));
                if (synced.ContainsKey(b.Name)) it.ForeColor = Theme.Good;
                if (b.Error != null) it.ForeColor = Theme.Bad;
                it.Selected = selected.Contains(b.Name);
                list.Items.Add(it);
            }
            list.EndUpdate();
            FitColumns();
            grid.Invalidate();
            UpdateStatus();
            if (list.SelectedItems.Count == 0 && shown == null) ShowOverview();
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
            if (syncing) return;
            var sel = list.SelectedItems.Cast<ListViewItem>().Select(i => (BlueprintInfo)i.Tag).ToList();
            if (sel.Count == 1)
            {
                // one selection: the menu follows the list
                syncing = true;
                try
                {
                    if (!(Sel?.Kind == NodeKind.Blueprint && Sel.Bp.Equals(sel[0].Name, StringComparison.OrdinalIgnoreCase)))
                    {
                        var node = FindNode(tree.Nodes, t => t.Kind == NodeKind.Blueprint && t.Bp.Equals(sel[0].Name, StringComparison.OrdinalIgnoreCase));
                        if (node != null) { tree.SelectedNode = node; node.EnsureVisible(); }
                        else tree.SelectedNode = null;
                    }
                }
                finally { syncing = false; }
                ShowBlueprint(sel[0]);
            }
            else if (sel.Count > 1) ShowMany(sel);
        }

        static TreeNode FindNode(TreeNodeCollection nodes, Func<NodeTag, bool> match)
        {
            foreach (TreeNode n in nodes)
            {
                if (n.Tag is NodeTag t && match(t)) return n;
                var f = FindNode(n.Nodes, match);
                if (f != null) return f;
            }
            return null;
        }

        void SelectInList(BlueprintInfo b, Keys keys)
        {
            list.BeginUpdate();
            var items = list.Items.Cast<ListViewItem>().ToList();
            var me = items.FirstOrDefault(i => i.Tag == b);
            if (me == null) { list.EndUpdate(); return; }
            if ((keys & Keys.Control) != 0) me.Selected = !me.Selected;
            else if ((keys & Keys.Shift) != 0 && list.FocusedItem != null)
            {
                int a = list.FocusedItem.Index, z = me.Index;
                for (int i = Math.Min(a, z); i <= Math.Max(a, z); i++) items[i].Selected = true;
            }
            else foreach (var i in items) i.Selected = i == me;
            me.Focused = true;
            list.EndUpdate();
            grid.Invalidate();
        }

        string WhereOf(BlueprintInfo b) => WhereIs(b.Name);

        void ShowMany(List<BlueprintInfo> sel)
        {
            shown = null;
            SetPicked(true);
            viewer3d.Show(sel[0]); preview.Blueprint = sel[0];
            var d = new DetailsView.Doc { Kicker = "SELECTED", Title = $"{sel.Count} blueprints" };
            d.Stats.Add((sel.Sum(b => b.Parts.Count).ToString("N0"), "parts in all"));
            d.Stats.Add((sel.Count(b => WhereIs(b.Name) == "Undefined").ToString(), "not sorted yet"));
            var cost = sel.SelectMany(b => b.Cost).GroupBy(c => c.Item).Select(gr => (Item: gr.Key, Count: gr.Sum(x => x.Count))).OrderByDescending(c => c.Count).ToList();
            if (cost.Count > 0) d.Sections.Add(("COST TO BUILD ALL OF THEM", string.Join(",  ", cost.Select(c => $"{c.Count:N0} {Names.Pretty(c.Item)}")), Theme.Text));
            d.Sections.Add(("WHAT YOU CAN DO", "Drag them onto a category on the left to file them all at once, drop them on another world to copy them, or right-click for Move, Share and Delete.", Theme.Soft));
            d.Footer = string.Join(",  ", sel.Select(b => b.Name).Take(40)) + (sel.Count > 40 ? "…" : "");
            details.Show(d);
        }

        void ShowOverview()
        {
            shown = null;
            viewer3d.Show(null); preview.Blueprint = null;
            SetPicked(false);
            if (sessionDir == null || blueprints.Count == 0)
            {
                details.Show(new DetailsView.Doc { Empty = true, Title = "Pick a blueprint", Footer = "Click one in the list to see it in 3D, what it makes and what it costs. Drag it onto a category on the left to sort it." });
                return;
            }
            int unsorted = blueprints.Count(b => WhereIs(b.Name) == "Undefined");
            var d = new DetailsView.Doc { Kicker = "THIS WORLD", Title = Path.GetFileName(sessionDir) };
            d.Stats.Add((blueprints.Count.ToString(), Plural(blueprints.Count, "blueprint")));
            d.Stats.Add((unsorted.ToString(), "not sorted yet"));
            int cats = menu.Count(c => !c.IsUndefined);
            d.Stats.Add((cats.ToString(), Plural(cats, "category", "categories")));
            d.Stats.Add((SyncedSet().Count.ToString(), "shared to the library"));
            if (save?.HasCategories == true && blueprints.Count > 0)
            {
                d.Progress = (blueprints.Count - unsorted) / (float)blueprints.Count;
                d.ProgressLabel = unsorted == 0 ? "Everything is sorted." : $"{blueprints.Count - unsorted} of {blueprints.Count} sorted. Try Auto-sort to file the rest in one go.";
            }
            var big = blueprints.OrderByDescending(b => b.Parts.Count).Take(5).ToList();
            int max = Math.Max(1, big.FirstOrDefault()?.Parts.Count ?? 1);
            d.Tables.Add(("BIGGEST", big.Select(b => (b.Name, b.Parts.Count.ToString("N0"), PreviewPainter.KindColor(MainKind(b)), b.Parts.Count / (float)max)).ToList()));
            var recent = blueprints.OrderByDescending(b => b.Modified).Take(5).ToList();
            d.Tables.Add(("CHANGED LATELY", recent.Select(b => (b.Name, b.Modified.ToString("d MMM"), Theme.Soft, 0f)).ToList()));
            int copies = blueprints.Count(b => elsewhere.ContainsKey(b.Name));
            if (copies > 0) d.Sections.Add(("IN YOUR OTHER WORLDS TOO", $"{copies} of these are also in another world. Pick one to see where.", Theme.Soft));
            d.Footer = "Click a blueprint to see it in 3D. Drag to turn it, right-drag to move, wheel to zoom.";
            details.Show(d);
        }

        static string Plural(int n, string one, string many = null) => n == 1 ? one : (many ?? one + "s");

        void BigView()
        {
            var b = shown ?? SelectedBlueprints().FirstOrDefault();
            if (b == null) { Ask.Info(this, "Pick a blueprint first."); return; }
            var f = new BigViewer(b);
            f.View.Picture += SavePicture;
            f.Show(this);
        }

        void SavePicture(string name, string dataUrl)
        {
            try
            {
                int comma = dataUrl.IndexOf(',');
                var bytes = Convert.FromBase64String(dataUrl.Substring(comma + 1));
                using var d = new SaveFileDialog { Filter = "Picture (*.jpg)|*.jpg", FileName = Library.CleanName(name) + ".jpg", InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyPictures) };
                if (d.ShowDialog(this) != DialogResult.OK) return;
                File.WriteAllBytes(d.FileName, bytes);
                status.Text = "Saved the picture to " + d.FileName;
            }
            catch (Exception ex) { Ask.Error(this, "Couldn't save the picture: " + ex.Message); }
        }

        BlueprintInfo shown;
        void ShowBlueprint(BlueprintInfo b)
        {
            bool same = shown == b;
            shown = b;
            SetPicked(true);
            preview.Blueprint = b;
            if (!same) viewer3d.Show(b);
            RenderDetails(b);
        }

        void RenderDetails(BlueprintInfo b)
        {
            stats.TryGetValue(b.Name, out var st);
            if (st?.Error != null) st = null;
            var sug = Names.Suggest(b);
            var d = new DetailsView.Doc { Title = b.Name, Kicker = sug.Category.ToUpperInvariant() + "  ·  " + sug.Sub.ToUpperInvariant() };
            string where = WhereIs(b.Name);
            if (where.Length > 0) d.Chips.Add((where == "Undefined" ? "Not sorted yet" : where, where == "Undefined" ? Theme.Soft : Theme.AccentHi, where == "Undefined" ? Theme.Raised : Color.FromArgb(52, 42, 30)));
            if (SyncedSet().ContainsKey(b.Name)) d.Chips.Add(("Shared · in sync", Theme.Good, Color.FromArgb(30, 52, 40)));
            if (elsewhere.TryGetValue(b.Name, out var other))
                foreach (var o in other) d.Chips.Add(((o.Same ? "Same in " : "Other version in ") + o.World, Theme.Text, Color.FromArgb(40, 48, 62)));
            if (b.Error != null) d.Chips.Add(("Couldn't read all of it", Theme.BadText, Color.FromArgb(60, 32, 30)));
            if (newNames.Contains(b.Name)) d.Chips.Add(("New since last time", Theme.AccentHi, Color.FromArgb(58, 44, 28)));
            // which Blueprint Designer it opens in, and the colour set for it in game
            d.Chips.Add(($"Designer Mk.{b.DesignerMk}", Theme.Text, Color.FromArgb(40, 48, 62)));
            var swatch = Color.FromArgb(255, Math.Clamp((int)(b.R * 255), 0, 255), Math.Clamp((int)(b.G * 255), 0, 255), Math.Clamp((int)(b.B * 255), 0, 255));
            if (File.Exists(b.CfgPath)) d.Chips.Add(("Colour", swatch.GetBrightness() > 0.55f ? Color.Black : Color.White, swatch));
            int machinesN = b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Production || Names.Kind(p.Class) == PartKind.Extraction || (Names.Kind(p.Class) == PartKind.Power && p.Class.Contains("Generator")));
            d.Stats.Add((b.Parts.Count.ToString("N0"), "parts"));
            int logiN = b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Logistics);
            if (machinesN > 0 || logiN == 0) d.Stats.Add((machinesN.ToString("N0"), Plural(machinesN, "machine")));
            else d.Stats.Add((logiN.ToString("N0"), "belts, pipes & rails"));
            d.Stats.Add(($"{b.SizeX * 8}×{b.SizeY * 8} m", $"designer {b.SizeX}×{b.SizeY}×{b.SizeZ}"));
            if (st != null && (st.Power > 0 || st.Generates > 0))
                d.Stats.Add((st.Generates > st.Power ? $"+{st.Generates - st.Power:N0} MW" : $"{st.Power:N0} MW", st.Generates > st.Power ? "power made" : "power used"));
            else if (st == null && GameData.Current != null)
            {
                // before the 3D page has worked the rates out: machines at 100% from the game data
                var (used, made) = GameData.Current.Power(b);
                if (used > 0 || made > 0) d.Stats.Add((made > used ? $"+{made - used:N0} MW" : $"{used:N0} MW", made > used ? "power made (100%)" : "power at 100%"));
            }
            if (b.Error != null) d.Sections.Add(("PROBLEM", b.Error, Theme.BadText));
            if (!string.IsNullOrWhiteSpace(b.Description)) d.Sections.Add(("DESCRIPTION", b.Description.Trim(), Theme.Text));
            string Rate(double v, bool liquid) => (v >= 100 ? v.ToString("N0") : v.ToString("0.#")) + (liquid ? " m³/min" : " /min");
            if (st != null && st.Outs.Count > 0)
            {
                double top = st.Outs.Max(x => x.PerMin);
                d.Tables.Add(("MAKES", st.Outs.Select(x => (x.Name, Rate(x.PerMin, x.Liquid), Theme.Good, (float)(x.PerMin / top))).ToList()));
            }
            if (st != null && st.Ins.Count > 0)
            {
                double top = st.Ins.Max(x => x.PerMin);
                d.Tables.Add(("NEEDS FED IN", st.Ins.Select(x => (x.Name, Rate(x.PerMin, x.Liquid), Theme.Accent, (float)(x.PerMin / top))).ToList()));
            }
            // generators: blueprints don't say which fuel is loaded, so show what they burn at full speed
            int coalGen = b.Parts.Count(p => p.Class.Contains("GeneratorCoal")), fuelGen = b.Parts.Count(p => p.Class.Contains("GeneratorFuel"));
            if ((coalGen > 0 || fuelGen > 0) && (st == null || st.Ins.Count == 0))
            {
                var rows = new List<(string, string, Color, float)>();
                if (coalGen > 0) { rows.Add(("Coal (or Compacted Coal / Petroleum Coke)", $"{coalGen * 15} /min", Theme.Accent, 1f)); rows.Add(("Water", $"{coalGen * 45} m³/min", Theme.Accent, 1f)); }
                if (fuelGen > 0) rows.Add(("Fuel (or Turbofuel / Rocket Fuel, less of it)", $"{fuelGen * 20} m³/min", Theme.Accent, 1f));
                d.Tables.Add(("NEEDS FED IN (GENERATORS AT 100%)", rows));
            }
            if (st == null && b.MadeRecipes.Count > 0) d.Sections.Add(("MAKES", string.Join(", ", b.MadeRecipes.Select(Names.Pretty)), Theme.Text));
            var machines = b.MachineCounts.Where(kv => Names.Kind(kv.Key) != PartKind.Structure).OrderByDescending(kv => kv.Value).ToList();
            if (machines.Count > 0)
            {
                int top = machines[0].Value;
                d.Tables.Add(("MACHINES AND LOGISTICS", machines.Take(10).Select(kv => (Names.Pretty(kv.Key), "× " + kv.Value, PreviewPainter.KindColor(Names.Kind(kv.Key)), kv.Value / (float)top)).ToList()));
            }
            int structure = b.Parts.Count(p => Names.Kind(p.Class) == PartKind.Structure);
            if (structure > 0) d.Sections.Add(("BUILDING PIECES", $"{structure:N0} foundations, walls and other pieces", Theme.Soft));
            if (b.Cost.Count > 0) d.Sections.Add(("COST TO BUILD", string.Join(",  ", b.Cost.OrderByDescending(c => c.Count).Select(c => $"{c.Count:N0} {Names.Pretty(c.Item)}")), Theme.Text));
            // the cost above is what the game stored when the blueprint was saved; check it against today's recipes
            if (GameData.Current != null && b.Parts.Count > 0)
            {
                var chk = GameData.Current.Check(b);
                string notCounted = (chk.ByLength > 0 ? $" {chk.ByLength} belts, pipes, rails or wires (priced by length) aren't counted." : "") + (chk.Unknown > 0 ? $" {chk.Unknown} part(s) aren't in the game data (mods?)." : "");
                if (chk.LooksStale)
                    d.Sections.Add(("COST LOOKS OUT OF DATE", "The buildings in it need more than the cost saved in the file: " +
                        string.Join(",  ", chk.Short.Select(x => $"{x.Item} saved {x.Stored:N0}, needs at least {x.AtLeast:N0}")) +
                        ". Open it at a Blueprint Designer and save it again to update the number." + notCounted, Theme.BadText));
                else if (chk.Fixed.Count > 0)
                    d.Sections.Add(("COST CHECK", "The saved cost covers its buildings at today's recipes." + notCounted, Theme.Soft));
            }
            // other versions of it (same name stem) and older copies kept by the app
            if (siblings.TryGetValue(b.Name, out var sibs))
                d.Sections.Add(("OTHER VERSIONS", string.Join("\n", sibs.Select(o => $"{o.Name} ({o.Modified:d MMM}): " + string.Join(", ", Versions.Diff(b, o).Take(6)))) +
                    "\nRight-click › Compare with to see all of it.", Theme.Text));
            var copies = sessionDir != null ? Versions.List(Path.GetFileName(sessionDir), b.Name) : new List<Versions.Copy>();
            if (copies.Count > 1) d.Sections.Add(("OLDER COPIES", $"{copies.Count - 1} older file(s) kept, newest {copies[1].Label}. Right-click › Older copies to put one back.", Theme.Soft));
            d.Footer = $"Auto-sort would file it under {sug.Category} › {sug.Sub}\nFile changed {b.Modified:d MMM yyyy HH:mm}  ·  {b.Bytes / 1024.0:N0} KB";
            details.Show(d);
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
                    foreach (var s in OrderedSubs(c)) { var sub = s; ci.DropDownItems.Add(s.Name, null, (o, e) => { MoveInto(names, sub); Changed($"Moved {names.Count} to {c.Name} › {sub.Name}"); }); }
                    move.DropDownItems.Add(ci);
                }
                move.DropDownItems.Add(new ToolStripSeparator());
                move.DropDownItems.Add("Type a place… (Ctrl+M)", null, (o, e) => MoveToPrompt(names));
                move.DropDownItems.Add("New category…", null, (o, e) =>
                {
                    var n = Ask.Text(this, "New category", "Name of the new category:");
                    if (string.IsNullOrWhiteSpace(n)) return;
                    var cat = menu.FirstOrDefault(c => c.Name.Equals(n, StringComparison.OrdinalIgnoreCase));
                    if (cat == null) { cat = new BpCategory { Name = n }; cat.Subs.Add(BpCategory.NewSub("General")); menu.Insert(menu.Count(c => !c.IsUndefined), cat); }
                    MoveInto(names, DropSubOf(cat)); Changed($"Moved {names.Count} to {cat.Name}");
                });
                m.Items.Add(move);
            }
            var copy = new ToolStripMenuItem("Copy to world");
            foreach (SessionItem s in worlds.Items) { var si = s; copy.DropDownItems.Add(si.Label, null, (o, e) => CopyTo(names, si.Path)); }
            if (copy.DropDownItems.Count == 0) copy.Enabled = false;
            m.Items.Add(copy);
            m.Items.Add("Share to library", null, async (o, e) => await Share(names));
            if (names.Count == 1) m.Items.Add("Rename", null, (o, e) => RenameBlueprint());
            if (names.Count == 1 && byName.TryGetValue(names[0], out var one))
            {
                m.Items.Add("Description and colour…", null, (o, e) => EditCfg(one));
                // compare with its other versions
                if (siblings.TryGetValue(one.Name, out var sibs))
                {
                    var cmp = new ToolStripMenuItem("Compare with");
                    foreach (var o2 in sibs) { var other = o2; cmp.DropDownItems.Add(other.Name, null, (o, e) => Compare(one, other)); }
                    m.Items.Add(cmp);
                }
                // older copies of the file
                var copies = sessionDir != null ? Versions.List(Path.GetFileName(sessionDir), one.Name).Skip(1).ToList() : new List<Versions.Copy>();
                if (copies.Count > 0)
                {
                    var old = new ToolStripMenuItem("Older copies");
                    foreach (var c in copies) { var kept = c; old.DropDownItems.Add("Put back the copy from " + kept.Label, null, (o, e) => RestoreCopy(one, kept)); }
                    m.Items.Add(old);
                }
            }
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
            ReloadFiles();
            Refresh_();
            status.Text = msg;
        }

        /// <summary>Read the world folder again (the menu stays as it is; blueprints it doesn't list go to Undefined).</summary>
        void ReloadFiles(bool absorbLoose = true)
        {
            if (sessionDir == null) return;
            var old = byName;
            blueprints = Library.LoadFolder(sessionDir);
            byName = blueprints.GroupBy(b => b.Name, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.First(), StringComparer.OrdinalIgnoreCase);
            if (shown != null) shown = byName.GetValueOrDefault(shown.Name);
            FindSiblings();
            thumbs.Images.Clear();
            MakeThumbs();
            if (save?.HasCategories == true)
            {
                AddLooseBlueprints();
                if (absorbLoose)
                {
                    // the game files loose ones under Undefined by itself: not a change to undo or to save
                    lastMenu = BpCategory.CopyMenu(menu);
                    AddLooseBlueprints(savedMenu);
                }
            }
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
                quietUntil = DateTime.Now.AddSeconds(3);
                Library.Rename(b, nn);
                var clean = Library.CleanName(nn);
                string oldName = b.Name, dir = sessionDir;
                foreach (var c in menu) foreach (var s in c.Subs) for (int i = 0; i < s.Blueprints.Count; i++) if (s.Blueprints[i].Equals(oldName, StringComparison.OrdinalIgnoreCase)) s.Blueprints[i] = clean;
                var syn = SyncedSet();
                if (syn.Remove(oldName, out var h)) syn[clean] = h;
                if (newNames.Remove(oldName)) newNames.Add(clean);
                // undo renames the files back (the menu entry comes back with the menu copy)
                void Move(string from, string to) => Library.Rename(BlueprintInfo.Load(Path.Combine(dir, from + ".sbp")), to);
                ReloadFiles(false);
                Changed($"Renamed {oldName} to {clean}", () => Move(clean, oldName), () => Move(oldName, clean));
                status.Text = $"Renamed to {clean}." + (dirty ? " Save the menu to keep its place in the menu (Ctrl+S)." : "");
            }
            catch (Exception e) { Ask.Error(this, "Couldn't rename: " + e.Message); }
        }

        void DeleteBlueprints(List<string> names = null)
        {
            names ??= SelectedBlueprints().Select(b => b.Name).ToList();
            var bps = names.Where(byName.ContainsKey).Select(n => byName[n]).ToList();
            if (bps.Count == 0) return;
            if (!Ask.YesNo(this, $"Delete {(bps.Count == 1 ? bps[0].Name : bps.Count + " blueprints")}?\n\nThe files are moved to Documents\\ACE Blueprint Organiser\\Deleted, so you can get them back.")) return;
            string bin = null, dir = sessionDir;
            var gone = new List<(string Name, string Bin)>();
            quietUntil = DateTime.Now.AddSeconds(3);
            foreach (var b in bps)
            {
                try
                {
                    bin = Library.Delete(b); gone.Add((b.Name, bin));
                    foreach (var c in menu) foreach (var s in c.Subs) s.Blueprints.RemoveAll(x => x.Equals(b.Name, StringComparison.OrdinalIgnoreCase));
                }
                catch (Exception e) { Ask.Error(this, $"Couldn't delete {b.Name}: {e.Message}"); }
            }
            if (gone.Count == 0) return;
            ReloadFiles(false);
            // undo moves the files back out of the Deleted folder; redo deletes them again (into a new dated folder)
            Changed(gone.Count == 1 ? $"Deleted {gone[0].Name}" : $"Deleted {gone.Count} blueprints",
                () => { for (int i = 0; i < gone.Count; i++) Library.UndoDelete(gone[i].Bin, gone[i].Name, dir); },
                () => { for (int i = 0; i < gone.Count; i++) gone[i] = (gone[i].Name, Library.Delete(BlueprintInfo.Load(Path.Combine(dir, gone[i].Name + ".sbp")))); });
            status.Text = $"Deleted {gone.Count}. Moved to {bin} (Ctrl+Z puts them back; Deleted in the tool bar has the rest).";
        }

        // ================= auto-sort, duplicates =================

        void AutoSort()
        {
            if (!CanEditMenu()) return;
            using var d = new AutoSortDialog(blueprints, WhereIs, settings.Rules);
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
            Changed($"Auto-sorted {d.Chosen.Count}");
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

        // ================= search, versions, folder watch =================

        /// <summary>What the search words need from the window (menu places, new, shared, versions, game data).</summary>
        Query.Context QueryContext()
        {
            var synced = SyncedSet();
            return new Query.Context { Where = WhereIs, IsNew = newNames.Contains, IsShared = synced.ContainsKey, HasVersions = siblings.ContainsKey, Data = GameData.Current };
        }

        /// <summary>Group "Smelter", "Smelter 2", "Smelter v3"… (Core/Versions.cs): name -> the others.</summary>
        void FindSiblings()
        {
            siblings = new Dictionary<string, List<BlueprintInfo>>(StringComparer.OrdinalIgnoreCase);
            foreach (var g in Versions.Groups(blueprints))
                foreach (var b in g) siblings[b.Name] = g.Where(x => x != b).ToList();
        }

        void Compare(BlueprintInfo a, BlueprintInfo b)
        {
            var lines = new List<string> { $"From {a.Name} ({a.Modified:d MMM yyyy}, {a.Parts.Count} parts) to {b.Name} ({b.Modified:d MMM yyyy}, {b.Parts.Count} parts):", "" };
            lines.AddRange(Versions.Diff(a, b));
            new LinesDialog("Compare versions", $"{a.Name}  →  {b.Name}", lines).ShowDialog(this);
        }

        /// <summary>
        /// Keep a copy of each blueprint file as it is now (only if it changed since the last copy), in the background.
        /// That way, when the game re-saves a blueprint, the version from before is still there.
        /// </summary>
        void KeepCopies(IEnumerable<BlueprintInfo> bps)
        {
            if (!settings.KeepCopies || sessionDir == null) return;
            var list = bps.ToList(); string world = Path.GetFileName(sessionDir);
            Task.Run(() => { foreach (var b in list) try { Versions.Keep(world, b); } catch { } });
        }

        void RestoreCopy(BlueprintInfo b, Versions.Copy copy)
        {
            if (!Ask.YesNo(this, $"Put back the copy of {b.Name} from {copy.Label}? The file as it is now is kept as a copy too.")) return;
            try { quietUntil = DateTime.Now.AddSeconds(3); Versions.Restore(Path.GetFileName(sessionDir), b, copy); Reload($"Put back {b.Name} from {copy.Label}."); }
            catch (Exception e) { Ask.Error(this, "Couldn't put it back: " + e.Message); }
        }

        /// <summary>Watch the world folder for blueprints saved, changed or removed in game while the app is open.</summary>
        void Watch(string dir)
        {
            try { watcher?.Dispose(); } catch { }
            watcher = null;
            if (dir == null || !Directory.Exists(dir)) return;
            try
            {
                watcher = new FileSystemWatcher(dir) { Filter = "*.sbp*", NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size, SynchronizingObject = this };
                FileSystemEventHandler poke = (s, e) => { if (DateTime.Now > quietUntil) { watchTimer.Stop(); watchTimer.Start(); } };
                watcher.Created += poke; watcher.Changed += poke; watcher.Deleted += poke;
                watcher.Renamed += (s, e) => poke(s, e);
                watcher.EnableRaisingEvents = true;
            }
            catch { watcher = null; }   // network folders may not support it; Reload still works
        }

        /// <summary>The folder changed outside the app (the game saved a blueprint): read it again, mark new ones.</summary>
        void FolderChanged()
        {
            if (sessionDir == null || busy) return;
            var before = new HashSet<string>(byName.Keys, StringComparer.OrdinalIgnoreCase);
            var oldFiles = byName.Values.ToDictionary(b => b.Name, b => (b.Modified, b.Bytes), StringComparer.OrdinalIgnoreCase);
            ReloadFiles();
            var added = byName.Keys.Where(n => !before.Contains(n)).ToList();
            var changed = byName.Values.Where(b => oldFiles.TryGetValue(b.Name, out var o) && (o.Modified != b.Modified || o.Bytes != b.Bytes)).ToList();
            int removed = before.Count(n => !byName.ContainsKey(n));
            foreach (var n in added) newNames.Add(n);
            KeepCopies(added.Select(n => byName[n]).Concat(changed));
            Refresh_();
            if (added.Count + changed.Count + removed == 0) return;
            var bits = new List<string>();
            if (added.Count > 0) bits.Add($"{added.Count} new ({string.Join(", ", added.Take(3))}{(added.Count > 3 ? "…" : "")})");
            if (changed.Count > 0) bits.Add($"{changed.Count} changed");
            if (removed > 0) bits.Add($"{removed} gone");
            status.Text = "Blueprint folder changed: " + string.Join(", ", bits) + "." + (added.Count > 0 && save?.HasCategories == true ? " Auto-sort files new ones by your rules." : "");
        }

        /// <summary>Remember which blueprints are in the open world, so next time only newer ones are marked new.</summary>
        void RememberSeen()
        {
            if (sessionDir == null) return;
            settings.Seen[sessionDir] = blueprints.Select(b => b.Name).ToList();
        }

        // ================= dialogs: deleted, rules, move box, description =================

        void ShowDeleted()
        {
            using var d = new DeletedDialog(sessionDir);
            quietUntil = DateTime.MaxValue;     // restores are the app's own doing; reload once at the end
            try { d.ShowDialog(this); } finally { quietUntil = DateTime.Now.AddSeconds(2); }
            if (d.Restored > 0) { ReloadFiles(); Refresh_(); status.Text = $"Restored {d.Restored} blueprint(s). They're under Undefined until you sort them."; LoadSessionsKeep(); }
        }

        void EditRules()
        {
            using var d = new RulesDialog(settings.Rules, blueprints);
            if (d.ShowDialog(this) != DialogResult.OK) return;
            settings.Rules = d.Rules;
            settings.Save();
            status.Text = $"{d.Rules.Count} sort rule(s) saved. Auto-sort uses them first.";
            if (shown != null) RenderDetails(shown);
        }

        /// <summary>Ctrl+M: move the selected blueprints by typing where to.</summary>
        void MoveToPrompt(List<string> names)
        {
            names ??= SelectedBlueprints().Select(b => b.Name).ToList();
            if (names.Count == 0) { status.Text = "Select blueprints first, then Ctrl+M to move them."; return; }
            if (!CanEditMenu()) return;
            var places = new List<(string, string)>();
            foreach (var c in Ordered(menu)) foreach (var sb in OrderedSubs(c)) places.Add((c.Name, sb.Name));
            using var d = new MoveToBox(places, names.Count);
            if (d.ShowDialog(this) != DialogResult.OK || d.Picked == null) return;
            var (catName, subName, _) = d.Picked.Value;
            var cat = menu.FirstOrDefault(c => c.Name.Equals(catName, StringComparison.OrdinalIgnoreCase));
            if (cat == null) { cat = new BpCategory { Name = catName }; menu.Insert(menu.Count(c => !c.IsUndefined), cat); }
            var sub = cat.Subs.FirstOrDefault(x => x.Name.Equals(subName ?? "General", StringComparison.OrdinalIgnoreCase));
            if (sub == null) { sub = BpCategory.NewSub(subName ?? "General"); cat.Subs.Insert(cat.Subs.Count(x => !x.IsUndefined), sub); }
            MoveInto(names, sub);
            Changed($"Moved {(names.Count == 1 ? names[0] : names.Count + " blueprints")} to {cat.Name} › {sub.Name}");
            if (names.Count == 1) SelectNode(n => n.Kind == NodeKind.Blueprint && n.Bp == names[0]);
        }

        /// <summary>Edit a blueprint's description and colour (its .sbpcfg). Undo puts the old file back.</summary>
        void EditCfg(BlueprintInfo b = null)
        {
            b ??= shown ?? SelectedBlueprints().FirstOrDefault();
            if (b == null) { Ask.Info(this, "Pick a blueprint first."); return; }
            using var d = new EditCfgDialog(b);
            if (d.ShowDialog(this) != DialogResult.OK) return;
            if (Library.GameRunning() && !Ask.YesNo(this, "Satisfactory is running. The game only reads blueprint files when a world loads, so you'll see this after reloading. Go on?")) return;
            try
            {
                quietUntil = DateTime.Now.AddSeconds(3);
                string cfg = b.CfgPath;
                byte[] oldBytes = File.Exists(cfg) ? File.ReadAllBytes(cfg) : null;
                b.SaveCfg(d.Description, d.Colour.R / 255f, d.Colour.G / 255f, d.Colour.B / 255f, b.A <= 0 ? 1 : b.A);
                byte[] newBytes = File.ReadAllBytes(cfg);
                void Put(byte[] bytes) { if (bytes == null) File.Delete(cfg); else File.WriteAllBytes(cfg, bytes); }
                ReloadFiles(false);
                Changed($"Edited {b.Name}'s description/colour", () => Put(oldBytes), () => Put(newBytes));
                status.Text = $"Saved {b.Name}'s description and colour. The game shows them after the world is loaded again.";
                if (byName.TryGetValue(b.Name, out var nb)) ShowBlueprint(nb);
            }
            catch (Exception e) { Ask.Error(this, "Couldn't save it: " + e.Message); }
        }

        // ================= misc =================

        void UpdateStatus()
        {
            if (sessionDir == null) return;
            int unsorted = blueprints.Count(b => WhereIs(b.Name) == "Undefined");
            string world = Path.GetFileName(sessionDir);
            int cats = menu.Count(c => !c.IsUndefined);
            status.Text = $"{world}  ·  {blueprints.Count} {Plural(blueprints.Count, "blueprint")}" +
                (save?.HasCategories == true ? $"  ·  {cats} {Plural(cats, "category", "categories")}  ·  {unsorted} not sorted yet" : "") +
                (save != null ? $"  ·  menu from {Path.GetFileName(save.Path)}" : "");
            listCard.SetSubtitle(list.Items.Count == blueprints.Count ? $"{blueprints.Count} in {world}  ·  drag onto the menu to sort" : $"{list.Items.Count} of {blueprints.Count} shown");
            menuCard.SetSubtitle(save?.HasCategories == true ? $"{cats} {Plural(cats, "category", "categories")}, plus Undefined" : "");
            saveMenuBtn.Dot = dirty; dirtyNote.Text = dirty ? "● Menu changed, not saved to the game yet" : "";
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
                "• Share to library puts a blueprint on map.aceclan.lol/blueprints. Tick Keep in sync and later changes are uploaded when you open this world or press Sync shared now.\n\n" +
                "Keys and tricks\n\n" +
                "• Ctrl+Z / Ctrl+Y undo and redo anything: moves, renames, deletes, description edits. Click \"Menu changed\" at the bottom to see what isn't saved yet.\n" +
                "• Ctrl+M: type part of a category name and press Enter to move the selected blueprints there. Alt+Up/Down moves things in the menu.\n" +
                "• Search words: makes:motor  needs:coal  costs:concrete  machine:refinery  in:production  mk2  parts>100  power>50  is:new  is:unsorted  is:stale  -word  \"two words\".\n" +
                "• Blueprints you save in game while this is open show up by themselves, marked new. Sort rules teach Auto-sort where they go.\n" +
                "• Each time a blueprint file changes the app keeps the old one (right-click › Older copies). Deleted has everything you've deleted, with Restore.");
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == (Keys.Control | Keys.S)) { if (dirty) SaveMenu(); return true; }
            if (keyData == (Keys.Control | Keys.F)) { search.Focus(); search.SelectAll(); return true; }
            // undo / redo, but leave Ctrl+Z to a text box that has the focus
            bool typing = ActiveControl is TextBox || (ActiveControl is ContainerControl cc && cc.ActiveControl is TextBox) || search.Focused;
            if (!typing && keyData == (Keys.Control | Keys.Z)) { Undo(); return true; }
            if (!typing && (keyData == (Keys.Control | Keys.Y) || keyData == (Keys.Control | Keys.Shift | Keys.Z))) { Redo(); return true; }
            if (keyData == (Keys.Control | Keys.M)) { MoveToPrompt(null); return true; }
            return base.ProcessCmdKey(ref msg, keyData);
        }
    }
}
