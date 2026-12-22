using System.Drawing;
using System.Windows.Forms;

namespace AceBlueprints.App
{
    /// <summary>Dark "matte game night" colours shared by every window.</summary>
    static class Theme
    {
        public static readonly Color Bg = Color.FromArgb(24, 26, 31);
        public static readonly Color Panel = Color.FromArgb(33, 36, 43);
        public static readonly Color Panel2 = Color.FromArgb(42, 46, 55);
        public static readonly Color Line = Color.FromArgb(58, 63, 74);
        public static readonly Color Text = Color.FromArgb(232, 230, 227);
        public static readonly Color Dim = Color.FromArgb(150, 154, 164);
        public static readonly Color Accent = Color.FromArgb(240, 160, 75);
        public static readonly Color Good = Color.FromArgb(120, 200, 140);
        public static readonly Color Bad = Color.FromArgb(235, 110, 100);
        public static readonly Font Body = new Font("Segoe UI", 9.5f);
        public static readonly Font Bold = new Font("Segoe UI Semibold", 9.5f);
        public static readonly Font Title = new Font("Segoe UI Semibold", 13f);
        public static readonly Font Small = new Font("Segoe UI", 8.5f);

        public static void Apply(Control root)
        {
            Style(root);
            foreach (Control c in root.Controls) Apply(c);
        }

        static void Style(Control c)
        {
            switch (c)
            {
                case Button b:
                    b.FlatStyle = FlatStyle.Flat;
                    b.FlatAppearance.BorderColor = Line;
                    b.FlatAppearance.MouseOverBackColor = Panel2;
                    b.BackColor = b.Tag as string == "accent" ? Accent : Panel;
                    b.ForeColor = b.Tag as string == "accent" ? Bg : Text;
                    b.Font = b.Tag as string == "accent" ? Bold : Body;
                    b.UseVisualStyleBackColor = false;
                    b.Cursor = Cursors.Hand;
                    break;
                case TextBox t: t.BackColor = Panel2; t.ForeColor = Text; t.BorderStyle = BorderStyle.FixedSingle; t.Font = Body; break;
                case ComboBox cb: cb.BackColor = Panel2; cb.ForeColor = Text; cb.FlatStyle = FlatStyle.Flat; cb.Font = Body; break;
                case TreeView tv: tv.BackColor = Panel; tv.ForeColor = Text; tv.BorderStyle = BorderStyle.None; tv.LineColor = Line; tv.Font = Body; break;
                case ListView lv: lv.BackColor = Panel; lv.ForeColor = Text; lv.BorderStyle = BorderStyle.None; lv.Font = Body; break;
                case ListBox lb: lb.BackColor = Panel; lb.ForeColor = Text; lb.BorderStyle = BorderStyle.None; lb.Font = Body; break;
                case CheckBox ch: ch.ForeColor = Text; ch.Font = Body; break;
                case Label l: if (l.ForeColor == SystemColors.ControlText) l.ForeColor = Text; break;
                case RichTextBox r: r.BackColor = Panel; r.ForeColor = Text; r.BorderStyle = BorderStyle.None; break;
                default:
                    if (c is Form || c is Panel || c is SplitContainer || c is TableLayoutPanel || c is FlowLayoutPanel || c is SplitterPanel)
                    { if (c.BackColor == SystemColors.Control) c.BackColor = Bg; c.ForeColor = Text; }
                    break;
            }
        }

        public static Button Btn(string text, System.EventHandler click, bool accent = false)
        {
            var b = new Button { Text = text, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(8, 3, 8, 3), Margin = new Padding(3), Tag = accent ? "accent" : null };
            if (click != null) b.Click += click;
            return b;
        }

        public static Label Lbl(string text, Font f = null, Color? color = null) =>
            new Label { Text = text, AutoSize = true, Font = f ?? Body, ForeColor = color ?? Text, Margin = new Padding(3, 8, 3, 3) };
    }

    /// <summary>Dark context menus and tool strips.</summary>
    sealed class DarkRenderer : ToolStripProfessionalRenderer
    {
        public DarkRenderer() : base(new DarkColors()) { RoundedEdges = false; }
        protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) { e.TextColor = e.Item.Enabled ? Theme.Text : Theme.Dim; base.OnRenderItemText(e); }
        protected override void OnRenderArrow(ToolStripArrowRenderEventArgs e) { e.ArrowColor = Theme.Text; base.OnRenderArrow(e); }
        sealed class DarkColors : ProfessionalColorTable
        {
            public override Color ToolStripDropDownBackground => Theme.Panel;
            public override Color ImageMarginGradientBegin => Theme.Panel;
            public override Color ImageMarginGradientMiddle => Theme.Panel;
            public override Color ImageMarginGradientEnd => Theme.Panel;
            public override Color MenuBorder => Theme.Line;
            public override Color MenuItemBorder => Theme.Line;
            public override Color MenuItemSelected => Theme.Panel2;
            public override Color MenuItemSelectedGradientBegin => Theme.Panel2;
            public override Color MenuItemSelectedGradientEnd => Theme.Panel2;
            public override Color SeparatorDark => Theme.Line;
            public override Color SeparatorLight => Theme.Line;
            public override Color StatusStripGradientBegin => Theme.Panel;
            public override Color StatusStripGradientEnd => Theme.Panel;
        }
    }
}
