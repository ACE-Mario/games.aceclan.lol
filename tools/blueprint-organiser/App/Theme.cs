using System.Drawing;
using System.Linq;
using System.Windows.Forms;

namespace AceBlueprints.App
{
    /// <summary>Dark "matte game night" colours shared by every window.</summary>
    static class Theme
    {
        public static readonly Color Bg = Color.FromArgb(16, 18, 22);
        public static readonly Color Bar = Color.FromArgb(21, 23, 28);
        public static readonly Color Card = Color.FromArgb(27, 30, 36);
        public static readonly Color CardEdge = Color.FromArgb(39, 43, 51);
        public static readonly Color Raised = Color.FromArgb(36, 40, 48);
        public static readonly Color Hover = Color.FromArgb(46, 51, 61);
        public static readonly Color Press = Color.FromArgb(56, 62, 74);
        public static readonly Color Edge = Color.FromArgb(52, 57, 68);
        public static readonly Color Text = Color.FromArgb(238, 235, 230);
        public static readonly Color Soft = Color.FromArgb(158, 163, 174);
        public static readonly Color Faint = Color.FromArgb(104, 109, 120);
        public static readonly Color Accent = Color.FromArgb(242, 163, 72);
        public static readonly Color AccentHi = Color.FromArgb(250, 182, 98);
        public static readonly Color AccentDown = Color.FromArgb(222, 142, 56);
        public static readonly Color OnAccent = Color.FromArgb(32, 22, 10);
        public static readonly Color Good = Color.FromArgb(112, 206, 142);
        public static readonly Color Bad = Color.FromArgb(232, 102, 92);
        public static readonly Color BadText = Color.FromArgb(240, 140, 130);
        public static readonly Color Sel = Color.FromArgb(58, 46, 34);
        public static readonly Color SelEdge = Color.FromArgb(120, 84, 44);
        // older names still used by the dialogs
        public static readonly Color Panel = Card;
        public static readonly Color Panel2 = Raised;
        public static readonly Color Line = Edge;
        public static readonly Color Dim = Soft;

        static readonly string Face = FontFamily.Families.Any(f => f.Name == "Segoe UI Variable Text") ? "Segoe UI Variable Text" : "Segoe UI";
        static readonly string FaceBold = FontFamily.Families.Any(f => f.Name == "Segoe UI Variable Text") ? "Segoe UI Variable Text Semibold" : "Segoe UI Semibold";
        static readonly string FaceDisplay = FontFamily.Families.Any(f => f.Name == "Segoe UI Variable Display") ? "Segoe UI Variable Display Semibold" : "Segoe UI Semibold";
        public static readonly Font Body = new Font(Face, 9.5f);
        public static readonly Font Bold = new Font(FaceBold, 9.5f);
        public static readonly Font Title = new Font(FaceDisplay, 15f);
        public static readonly Font H2 = new Font(FaceDisplay, 11.5f);
        public static readonly Font Small = new Font(Face, 8.5f);
        public static readonly Font Caps = new Font(FaceBold, 7.5f);
        public static readonly Font Big = new Font(FaceDisplay, 13f);

        public static void Apply(Control root)
        {
            if (root is Form f) Native.DarkTitle(f);
            Style(root);
            foreach (Control c in root.Controls) Apply(c);
        }

        static void Style(Control c)
        {
            switch (c)
            {
                case Button b:
                    b.FlatStyle = FlatStyle.Flat;
                    b.FlatAppearance.BorderColor = b.Tag as string == "accent" ? Accent : Edge;
                    b.FlatAppearance.MouseOverBackColor = b.Tag as string == "accent" ? AccentHi : Hover;
                    b.FlatAppearance.MouseDownBackColor = b.Tag as string == "accent" ? AccentDown : Press;
                    b.MinimumSize = new Size(0, 34);
                    b.BackColor = b.Tag as string == "accent" ? Accent : Raised;
                    b.ForeColor = b.Tag as string == "accent" ? OnAccent : Text;
                    b.Font = b.Tag as string == "accent" ? Bold : Body;
                    b.UseVisualStyleBackColor = false;
                    b.Cursor = Cursors.Hand;
                    break;
                case TextBox t when t.Parent is SearchField: break;
                case TextBox t: t.BackColor = Panel2; t.ForeColor = Text; t.BorderStyle = BorderStyle.FixedSingle; t.Font = Body; break;
                case ComboBox cb: cb.BackColor = Panel2; cb.ForeColor = Text; cb.FlatStyle = FlatStyle.Flat; cb.Font = Body; break;
                case TreeView tv: Native.DarkScroll(tv); tv.BackColor = Panel; tv.ForeColor = Text; tv.BorderStyle = BorderStyle.None; tv.LineColor = Line; tv.Font = Body; break;
                case ListView lv: Native.DarkScroll(lv); lv.BackColor = Panel; lv.ForeColor = Text; lv.BorderStyle = BorderStyle.None; lv.Font = Body; break;
                case ListBox lb: Native.DarkScroll(lb); lb.BackColor = Panel; lb.ForeColor = Text; lb.BorderStyle = BorderStyle.None; lb.Font = Body; break;
                case CheckBox ch: ch.ForeColor = Text; ch.Font = Body; break;
                case Label l: if (l.ForeColor == SystemColors.ControlText) l.ForeColor = Text; break;
                case FlatButton: case AceBlueprints.App.Card: case Picker: case SearchField: case ListHeader: break;
                case RichTextBox r: Native.DarkScroll(r); r.BackColor = Panel; r.ForeColor = Text; r.BorderStyle = BorderStyle.None; break;
                default:
                    if (c is Form || (c is Panel && !(c is AceBlueprints.App.Card)) || c is SplitContainer || c is TableLayoutPanel || c is FlowLayoutPanel || c is SplitterPanel)
                    { if (c.BackColor == SystemColors.Control) c.BackColor = Bg; c.ForeColor = Text; }
                    break;
            }
        }

        public static Button Btn(string text, System.EventHandler click, bool accent = false)
        {
            var b = new Button { Text = text, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, Padding = new Padding(12, 4, 12, 4), Margin = new Padding(4), Tag = accent ? "accent" : null };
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
