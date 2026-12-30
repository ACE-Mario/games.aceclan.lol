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
    /// <summary>
    /// Ctrl+M: type a few letters of a category or sub-category and press Enter, instead of dragging or walking the
    /// long Move to menu. Typing "Trains > Freight" (or "Trains › Freight") makes that place if it isn't there yet.
    /// </summary>
    sealed class MoveToBox : DarkDialog
    {
        readonly TextBox box = new TextBox { Dock = DockStyle.Top };
        readonly ListBox lb = new ListBox { Dock = DockStyle.Fill, IntegralHeight = false };
        readonly List<(string Cat, string Sub)> places;
        /// <summary>The place picked; IsNew = it has to be made first.</summary>
        public (string Cat, string Sub, bool IsNew)? Picked;

        sealed class Row
        {
            public string Cat, Sub; public bool IsNew;
            public override string ToString() => IsNew ? $"New:  {Cat} › {Sub}" : (Sub == null ? Cat : $"{Cat} › {Sub}");
        }

        public MoveToBox(List<(string Cat, string Sub)> menuPlaces, int count)
            : base("Move to", $"Move {(count == 1 ? "this blueprint" : count + " blueprints")} to… (type to filter, Enter to move, Esc to cancel)", new Size(520, 460))
        {
            places = menuPlaces;
            Body.Controls.Add(lb); Body.Controls.Add(new Panel { Dock = DockStyle.Top, Height = 8 }); Body.Controls.Add(box);
            box.TextChanged += (s, e) => Fill();
            box.KeyDown += (s, e) =>
            {
                // arrow keys move the highlight while typing
                if (e.KeyCode == Keys.Down && lb.Items.Count > 0) { lb.SelectedIndex = Math.Min(lb.Items.Count - 1, lb.SelectedIndex + 1); e.Handled = true; }
                if (e.KeyCode == Keys.Up && lb.Items.Count > 0) { lb.SelectedIndex = Math.Max(0, lb.SelectedIndex - 1); e.Handled = true; }
                if (e.KeyCode == Keys.Enter) { Pick(); e.Handled = e.SuppressKeyPress = true; }
            };
            lb.DoubleClick += (s, e) => Pick();
            Buttons.Controls.Add(Theme.Btn("Move", (s, e) => Pick(), true));
            Buttons.Controls.Add(Theme.Btn("Cancel", (s, e) => DialogResult = DialogResult.Cancel));
            CancelButton = (IButtonControl)Buttons.Controls[1];
            Shown += (s, e) => box.Focus();
            Fill();
        }

        void Fill()
        {
            var q = box.Text.Trim();
            var words = q.ToLowerInvariant().Replace('›', ' ').Replace('>', ' ').Split(' ', StringSplitOptions.RemoveEmptyEntries);
            lb.BeginUpdate(); lb.Items.Clear();
            foreach (var p in places)
            {
                string text = (p.Cat + " " + (p.Sub ?? "")).ToLowerInvariant();
                if (words.All(w => text.Contains(w))) lb.Items.Add(new Row { Cat = p.Cat, Sub = p.Sub });
            }
            // "Cat > Sub" or just "Cat" typed that isn't there: offer to make it
            if (q.Length > 0)
            {
                var parts = q.Split(new[] { '>', '›' }, 2);
                string cat = parts[0].Trim(), sub = parts.Length > 1 ? parts[1].Trim() : "General";
                if (sub.Length == 0) sub = "General";
                bool exists = places.Any(p => p.Cat.Equals(cat, StringComparison.OrdinalIgnoreCase) && (p.Sub ?? "General").Equals(sub, StringComparison.OrdinalIgnoreCase));
                if (cat.Length > 0 && !exists) lb.Items.Add(new Row { Cat = cat, Sub = sub, IsNew = true });
            }
            if (lb.Items.Count > 0) lb.SelectedIndex = 0;
            lb.EndUpdate();
        }

        void Pick()
        {
            if (!(lb.SelectedItem is Row r)) return;
            Picked = (r.Cat, r.Sub, r.IsNew);
            DialogResult = DialogResult.OK;
        }
    }

    /// <summary>The Deleted folder: every blueprint the app has deleted, with Restore (back to the world it came from).</summary>
    sealed class DeletedDialog : DarkDialog
    {
        readonly ListView lv = new ListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true, MultiSelect = true };
        readonly string currentWorld;
        public int Restored;

        public DeletedDialog(string currentWorldFolder)
            : base("Deleted blueprints", "Blueprints deleted with this app. Restore puts them back in the world they came from (Undefined in the menu until you sort them).", new Size(820, 520))
        {
            currentWorld = currentWorldFolder;
            lv.Columns.Add("Blueprint", 300); lv.Columns.Add("From world", 200); lv.Columns.Add("Deleted", 160);
            Body.Controls.Add(lv);
            Buttons.Controls.Add(Theme.Btn("Close", (s, e) => Close()));
            Buttons.Controls.Add(Theme.Btn("Open folder", (s, e) => Process.Start("explorer.exe", Library.DeletedDir)));
            Buttons.Controls.Add(Theme.Btn("Restore into this world", (s, e) => Restore(currentWorld)));
            Buttons.Controls.Add(Theme.Btn("Restore", (s, e) => Restore(null), true));
            lv.DoubleClick += (s, e) => Restore(null);
            Fill();
        }

        void Fill()
        {
            lv.BeginUpdate(); lv.Items.Clear();
            foreach (var d in Library.DeletedItems())
            {
                var it = new ListViewItem(d.Name) { Tag = d };
                it.SubItems.Add(d.World); it.SubItems.Add(d.When.ToString("d MMM yyyy HH:mm"));
                lv.Items.Add(it);
            }
            lv.EndUpdate();
            if (lv.Items.Count == 0) Header.Text = "Nothing in the Deleted folder.";
        }

        void Restore(string into)
        {
            var picked = lv.SelectedItems.Cast<ListViewItem>().Select(i => (Library.DeletedItem)i.Tag).ToList();
            if (picked.Count == 0) { Ask.Info(this, "Pick one or more first."); return; }
            var done = new List<string>();
            foreach (var d in picked)
            {
                try
                {
                    // deletes from before this version didn't note their world: use the open one
                    string folder = into ?? d.From ?? currentWorld;
                    done.Add(Library.RestoreDeleted(d, folder)); Restored++;
                }
                catch (Exception ex) { Ask.Error(this, $"{d.Name}: {ex.Message}"); }
            }
            Fill();
            if (done.Count > 0) Header.Text = $"Restored {string.Join(", ", done.Take(6))}{(done.Count > 6 ? "…" : "")}.";
        }
    }

    /// <summary>The player's own sorting rules (Core/SortRules.cs). Order matters: the first rule that matches wins.</summary>
    sealed class RulesDialog : DarkDialog
    {
        readonly ListBox lb = new ListBox { Dock = DockStyle.Fill, IntegralHeight = false };
        public readonly List<SortRule> Rules;
        readonly List<BlueprintInfo> bps;

        public RulesDialog(List<SortRule> rules, List<BlueprintInfo> blueprints)
            : base("Sort rules", "Your own rules for Auto-sort, checked top to bottom (the first match wins). Blueprints no rule matches get the usual guess.", new Size(760, 480))
        {
            Rules = rules.Select(r => new SortRule { When = r.When, Value = r.Value, Category = r.Category, Sub = r.Sub }).ToList();
            bps = blueprints;
            Body.Controls.Add(lb);
            Buttons.Controls.Add(Theme.Btn("Done", (s, e) => DialogResult = DialogResult.OK, true));
            Buttons.Controls.Add(Theme.Btn("Cancel", (s, e) => DialogResult = DialogResult.Cancel));
            Buttons.Controls.Add(Theme.Btn("Down", (s, e) => Shift(1)));
            Buttons.Controls.Add(Theme.Btn("Up", (s, e) => Shift(-1)));
            Buttons.Controls.Add(Theme.Btn("Remove", (s, e) => { if (lb.SelectedIndex >= 0) { Rules.RemoveAt(lb.SelectedIndex); Fill(); } }));
            Buttons.Controls.Add(Theme.Btn("Edit", (s, e) => Edit(lb.SelectedIndex)));
            Buttons.Controls.Add(Theme.Btn("Add rule", (s, e) => Edit(-1)));
            lb.DoubleClick += (s, e) => Edit(lb.SelectedIndex);
            Fill();
        }

        void Fill(int select = -1)
        {
            lb.Items.Clear();
            foreach (var r in Rules)
            {
                int n = bps.Count(b => r.Matches(b));
                lb.Items.Add($"{r}     ({n} blueprint{(n == 1 ? "" : "s")} here)");
            }
            if (Rules.Count == 0) lb.Items.Add("No rules yet. Add rule, e.g. name starts with RAIL → Trains › General.");
            if (select >= 0 && select < Rules.Count) lb.SelectedIndex = select;
        }

        void Shift(int d)
        {
            int i = lb.SelectedIndex, j = i + d;
            if (i < 0 || i >= Rules.Count || j < 0 || j >= Rules.Count) return;
            (Rules[i], Rules[j]) = (Rules[j], Rules[i]);
            Fill(j);
        }

        void Edit(int index)
        {
            bool adding = index < 0 || index >= Rules.Count;
            var r = adding ? new SortRule() : Rules[index];
            using var f = new DarkDialog(adding ? "Add rule" : "Edit rule", "When a blueprint matches, put it here.", new Size(520, 360));
            var t = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 2 };
            t.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 130)); t.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
            var when = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 300 };
            when.Items.AddRange(SortRule.Kinds); when.SelectedItem = r.When; if (when.SelectedIndex < 0) when.SelectedIndex = 0;
            var value = new TextBox { Text = r.Value, Width = 300 };
            var cat = new TextBox { Text = r.Category, Width = 300 };
            var sub = new TextBox { Text = string.IsNullOrEmpty(r.Sub) ? "General" : r.Sub, Width = 300 };
            var hint = Theme.Lbl("\"search\" takes the same words as the search box, e.g. makes:motor mk2", Theme.Small, Theme.Soft);
            hint.MaximumSize = new Size(360, 0);
            t.Controls.Add(Theme.Lbl("When"), 0, 0); t.Controls.Add(when, 1, 0);
            t.Controls.Add(Theme.Lbl("is / has"), 0, 1); t.Controls.Add(value, 1, 1);
            t.Controls.Add(Theme.Lbl("Category"), 0, 2); t.Controls.Add(cat, 1, 2);
            t.Controls.Add(Theme.Lbl("Sub-category"), 0, 3); t.Controls.Add(sub, 1, 3);
            t.Controls.Add(new Label(), 0, 4); t.Controls.Add(hint, 1, 4);
            f.Controls[0].Controls.Add(t);
            var ok = Theme.Btn("OK", (s, e) => f.DialogResult = DialogResult.OK, true);
            ((FlowLayoutPanel)f.Controls[1]).Controls.Add(ok);
            ((FlowLayoutPanel)f.Controls[1]).Controls.Add(Theme.Btn("Cancel", (s, e) => f.DialogResult = DialogResult.Cancel));
            f.AcceptButton = ok;
            if (f.ShowDialog(this) != DialogResult.OK) return;
            if (string.IsNullOrWhiteSpace(value.Text) || string.IsNullOrWhiteSpace(cat.Text)) { Ask.Info(this, "A rule needs something to match and a category."); return; }
            r.When = (string)when.SelectedItem; r.Value = value.Text.Trim(); r.Category = cat.Text.Trim(); r.Sub = string.IsNullOrWhiteSpace(sub.Text) ? "General" : sub.Text.Trim();
            if (adding) Rules.Add(r);
            Fill(adding ? Rules.Count - 1 : index);
        }
    }

    /// <summary>
    /// Edit what the game's Blueprint Designer edits: the description and the colour (written to the .sbpcfg).
    /// The icon stays as it is.
    /// </summary>
    sealed class EditCfgDialog : DarkDialog
    {
        readonly TextBox desc = new TextBox { Dock = DockStyle.Fill, Multiline = true, ScrollBars = ScrollBars.Vertical, AcceptsReturn = true };
        readonly Button colourBtn;
        public string Description => desc.Text.Replace("\r\n", "\n");
        public Color Colour;

        public EditCfgDialog(BlueprintInfo b)
            : base("Edit " + b.Name, "Description and colour, as set at a Blueprint Designer in game. The game reads them from the blueprint's .sbpcfg file.", new Size(560, 420))
        {
            desc.Text = (b.Description ?? "").Replace("\n", "\r\n");
            Colour = Color.FromArgb(255, C(b.R), C(b.G), C(b.B));
            colourBtn = Theme.Btn("Colour…", (s, e) => PickColour());
            ShowColour();
            var row = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 44, Padding = new Padding(0, 8, 0, 0) };
            row.Controls.Add(colourBtn);
            Body.Controls.Add(desc); Body.Controls.Add(row);
            var ok = Theme.Btn("Save", (s, e) => DialogResult = DialogResult.OK, true);
            Buttons.Controls.Add(ok); Buttons.Controls.Add(Theme.Btn("Cancel", (s, e) => DialogResult = DialogResult.Cancel));
        }

        // the game keeps colours as linear 0..1 floats; shown here as plain RGB
        static int C(float v) => Math.Max(0, Math.Min(255, (int)Math.Round(v * 255)));

        void ShowColour() { colourBtn.BackColor = Colour; colourBtn.ForeColor = Colour.GetBrightness() > 0.55f ? Color.Black : Color.White; }

        void PickColour()
        {
            using var d = new ColorDialog { Color = Colour, FullOpen = true };
            if (d.ShowDialog(this) == DialogResult.OK) { Colour = d.Color; ShowColour(); }
        }
    }

    /// <summary>A read-only list of lines in a dialog (unsaved changes, version differences).</summary>
    sealed class LinesDialog : DarkDialog
    {
        public LinesDialog(string title, string header, IEnumerable<string> lines)
            : base(title, header, new Size(640, 440))
        {
            var lb = new ListBox { Dock = DockStyle.Fill, IntegralHeight = false };
            foreach (var l in lines) lb.Items.Add(l);
            Body.Controls.Add(lb);
            Buttons.Controls.Add(Theme.Btn("Close", (s, e) => Close(), true));
        }
    }
}
