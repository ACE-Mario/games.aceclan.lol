using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace AceBlueprints.App
{
    /// <summary>Windows calls for a dark title bar and dark scroll bars.</summary>
    static class Native
    {
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
        [DllImport("uxtheme.dll", CharSet = CharSet.Unicode)] static extern int SetWindowTheme(IntPtr hwnd, string app, string idList);
        [DllImport("uxtheme.dll", EntryPoint = "#135")] static extern int SetPreferredAppMode(int mode);
        [DllImport("uxtheme.dll", EntryPoint = "#133")] static extern bool AllowDarkModeForWindow(IntPtr hwnd, bool allow);

        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        /// <summary>Room between picture tiles in the list's picture view.</summary>
        public static void IconSpacing(ListView lv, int w, int h)
        {
            try { SendMessage(lv.Handle, 0x1035, IntPtr.Zero, (IntPtr)((h << 16) | (w & 0xFFFF))); } catch { }
        }

        public static void AppDark() { try { SetPreferredAppMode(2); } catch { } }   // 2 = always dark

        static int Rgb(Color c) => c.R | (c.G << 8) | (c.B << 16);

        public static void DarkTitle(Form f)
        {
            void Go()
            {
                try
                {
                    int on = 1;
                    if (DwmSetWindowAttribute(f.Handle, 20, ref on, 4) != 0) DwmSetWindowAttribute(f.Handle, 19, ref on, 4);
                    int cap = Rgb(Theme.Bar), border = Rgb(Theme.Bar), text = Rgb(Theme.Text);
                    DwmSetWindowAttribute(f.Handle, 35, ref cap, 4);      // caption colour (Windows 11)
                    DwmSetWindowAttribute(f.Handle, 34, ref border, 4);   // border colour
                    DwmSetWindowAttribute(f.Handle, 36, ref text, 4);     // caption text
                }
                catch { }
            }
            if (f.IsHandleCreated) Go(); else f.HandleCreated += (s, e) => Go();
        }

        /// <summary>Dark scroll bars on lists, trees and text boxes.</summary>
        public static void DarkScroll(Control c)
        {
            void Go() { try { AllowDarkModeForWindow(c.Handle, true); SetWindowTheme(c.Handle, "DarkMode_Explorer", null); } catch { } }
            if (c.IsHandleCreated) Go(); else c.HandleCreated += (s, e) => Go();
        }
    }

    /// <summary>Segoe Fluent Icons (Windows 11) / Segoe MDL2 Assets (Windows 10) glyphs.</summary>
    static class Glyph
    {
        public const string Add = "\uE710", NewFolder = "\uE8F4", Rename = "\uE8AC", Delete = "\uE74D", Sort = "\uE8CB",
            Up = "\uE70E", Down = "\uE70D", Right = "\uE76C", Search = "\uE721", Sync = "\uE895", Folder = "\uE8B7",
            FolderOpen = "\uE838", Help = "\uE897", Save = "\uE74E", Library = "\uE8F1", Copy = "\uE8C8", Share = "\uE72D",
            Bolt = "\uE945", History = "\uE81C", Grid = "\uE80A", List = "\uE8FD", Move = "\uE8DE", Globe = "\uE774",
            Chevron = "\uE70D", Check = "\uE73E", Warning = "\uE7BA", Edit = "\uE70F", Open = "\uE8E5", Cube = "\uF158",
            Undo = "\uE7A7", Redo = "\uE7A6", Filter = "\uE71C", Palette = "\uE790", Restore = "\uE777";

        static Font cache; static float cacheSize;
        public static Font Font(float size)
        {
            if (cache != null && cacheSize == size) return cache;
            string fam = FontFamily.Families.Any(f => f.Name == "Segoe Fluent Icons") ? "Segoe Fluent Icons" : "Segoe MDL2 Assets";
            cacheSize = size;
            return cache = new Font(fam, size, GraphicsUnit.Point);
        }
        static readonly Dictionary<float, Font> fonts = new Dictionary<float, Font>();
        public static Font Get(float size) { if (!fonts.TryGetValue(size, out var f)) fonts[size] = f = Font(size); return f; }
    }

    static class Draw
    {
        public static GraphicsPath Round(RectangleF r, float rad)
        {
            var p = new GraphicsPath();
            float d = Math.Min(rad * 2, Math.Min(r.Width, r.Height));
            if (d <= 1) { p.AddRectangle(r); return p; }
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
        public static void Fill(Graphics g, RectangleF r, float rad, Color c)
        {
            using var p = Round(r, rad); using var b = new SolidBrush(c);
            var m = g.SmoothingMode; g.SmoothingMode = SmoothingMode.AntiAlias; g.FillPath(b, p); g.SmoothingMode = m;
        }
        public static void Stroke(Graphics g, RectangleF r, float rad, Color c, float w = 1)
        {
            using var p = Round(r, rad); using var pen = new Pen(c, w);
            var m = g.SmoothingMode; g.SmoothingMode = SmoothingMode.AntiAlias; g.DrawPath(pen, p); g.SmoothingMode = m;
        }
        public static Color Mix(Color a, Color b, float t) =>
            Color.FromArgb((int)(a.A + (b.A - a.A) * t), (int)(a.R + (b.R - a.R) * t), (int)(a.G + (b.G - a.G) * t), (int)(a.B + (b.B - a.B) * t));

        /// <summary>A small rounded label ("Undefined", "Power › Coal").</summary>
        public static int Pill(Graphics g, string text, Font f, Point at, Color fg, Color bg, int height = 20)
        {
            var sz = TextRenderer.MeasureText(g, text, f, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            var r = new Rectangle(at.X, at.Y, sz.Width + 14, height);
            Fill(g, r, height / 2f, bg);
            TextRenderer.DrawText(g, text, f, r, fg, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine);
            return r.Width;
        }
    }

    enum BtnStyle { Ghost, Primary, Subtle, Danger, Icon }

    /// <summary>A flat rounded button with an optional icon, drawn by hand so it looks the same everywhere.</summary>
    class FlatButton : Control
    {
        public BtnStyle Style;
        string glyph;
        bool hover, down;
        bool dot;
        public bool Dot { get => dot; set { dot = value; Invalidate(); } }
        public string IconGlyph { get => glyph; set { glyph = value; Size = GetPreferredSize(Size.Empty); Invalidate(); } }
        static readonly ToolTip tips = new ToolTip { InitialDelay = 350 };

        public FlatButton(string text, string glyph = null, BtnStyle style = BtnStyle.Ghost, EventHandler click = null, string tip = null)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            SetStyle(ControlStyles.Selectable, false);
            Text = text; this.glyph = glyph; Style = style;
            Font = style == BtnStyle.Primary ? Theme.Bold : Theme.Body;
            Cursor = Cursors.Hand;
            Margin = new Padding(3);
            BackColor = Color.Transparent;
            if (click != null) Click += click;
            if (tip != null || (style == BtnStyle.Icon && !string.IsNullOrEmpty(text))) tips.SetToolTip(this, tip ?? text);
            Size = GetPreferredSize(Size.Empty);
        }

        protected override void OnTextChanged(EventArgs e) { base.OnTextChanged(e); Size = GetPreferredSize(Size.Empty); Invalidate(); }
        // size comes from the text and the screen's DPI already, so the form's auto-scaling must only move it
        protected override void ScaleControl(SizeF factor, BoundsSpecified specified) { base.ScaleControl(factor, specified & ~BoundsSpecified.Size); Size = GetPreferredSize(Size.Empty); }
        protected override void OnDpiChangedAfterParent(EventArgs e) { base.OnDpiChangedAfterParent(e); Size = GetPreferredSize(Size.Empty); }
        protected override void OnEnabledChanged(EventArgs e) { base.OnEnabledChanged(e); Invalidate(); }
        public void PerformClickSafe() => OnClick(EventArgs.Empty);

        public override Size GetPreferredSize(Size proposed)
        {
            int h = Style == BtnStyle.Primary ? 36 : 32;
            h = (int)(h * DeviceDpi / 96f);
            if (Style == BtnStyle.Icon) return new Size(h, h);
            int w = TextRenderer.MeasureText(Text ?? "", Font).Width + (int)(20 * DeviceDpi / 96f);
            if (!string.IsNullOrEmpty(glyph)) w += (int)(22 * DeviceDpi / 96f);
            if (dot) w += 10;
            return new Size(w, h);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { down = true; Invalidate(); } base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            var r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            float rad = 8 * DeviceDpi / 96f;
            Color bg, fg, line = Color.Empty;
            switch (Style)
            {
                case BtnStyle.Primary:
                    bg = down ? Theme.AccentDown : hover ? Theme.AccentHi : Theme.Accent; fg = Theme.OnAccent; break;
                case BtnStyle.Danger:
                    bg = down ? Draw.Mix(Theme.Card, Theme.Bad, .35f) : hover ? Draw.Mix(Theme.Card, Theme.Bad, .22f) : Theme.Raised; fg = hover ? Theme.Text : Theme.BadText; break;
                case BtnStyle.Subtle:
                case BtnStyle.Icon:
                    bg = down ? Theme.Press : hover ? Theme.Raised : Color.Transparent; fg = hover ? Theme.Text : Theme.Soft; break;
                default:
                    bg = down ? Theme.Press : hover ? Theme.Hover : Theme.Raised; fg = Theme.Text; line = Theme.Edge; break;
            }
            if (!Enabled) { bg = Style == BtnStyle.Primary ? Theme.Raised : (bg.A == 0 ? bg : Theme.Raised); fg = Theme.Faint; line = Color.Empty; }
            if (bg.A > 0) Draw.Fill(g, r, rad, bg);
            if (!line.IsEmpty) Draw.Stroke(g, r, rad, line);

            int pad = (int)(10 * DeviceDpi / 96f);
            if (Style == BtnStyle.Icon)
            {
                TextRenderer.DrawText(g, glyph ?? "", Glyph.Get(10.5f), ClientRectangle, fg, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                return;
            }
            int x = pad;
            if (!string.IsNullOrEmpty(glyph))
            {
                var gr = new Rectangle(x, 0, (int)(18 * DeviceDpi / 96f), Height);
                TextRenderer.DrawText(g, glyph, Glyph.Get(10.5f), gr, Style == BtnStyle.Primary || !Enabled ? fg : (hover ? Theme.Accent : Theme.Soft), TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                x += gr.Width + (int)(4 * DeviceDpi / 96f);
            }
            var tr = new Rectangle(x, 0, Width - x - pad, Height);
            TextRenderer.DrawText(g, Text, Font, tr, fg, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis);
            if (dot)
            {
                int tw = TextRenderer.MeasureText(Text, Font).Width;
                float dx = x + tw + 2, dy = Height / 2f - 4;
                using var b = new SolidBrush(Style == BtnStyle.Primary ? Theme.OnAccent : Theme.Accent);
                g.FillEllipse(b, dx, dy, 8, 8);
            }
        }
    }

    /// <summary>A rounded card on the window background, with a title line.</summary>
    class Card : Panel
    {
        public string Title, Subtitle;
        public Card(string title, string subtitle = null)
        {
            Title = title; Subtitle = subtitle;
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Card;
            Padding = new Padding(14, string.IsNullOrEmpty(title) ? 12 : 48, 14, 12);
            Dock = DockStyle.Fill;
        }
        public void SetSubtitle(string s) { Subtitle = s; Invalidate(new Rectangle(0, 0, Width, 48)); }
        protected override void OnPaintBackground(PaintEventArgs e)
        {
            var g = e.Graphics;
            using (var b = new SolidBrush(Theme.Bg)) g.FillRectangle(b, ClientRectangle);
            var r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            Draw.Fill(g, r, 12, Theme.Card);
            Draw.Stroke(g, r, 12, Theme.CardEdge);
            if (!string.IsNullOrEmpty(Title))
            {
                TextRenderer.DrawText(g, Title, Theme.H2, new Point(14, 13), Theme.Text, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                if (!string.IsNullOrEmpty(Subtitle))
                {
                    int w = TextRenderer.MeasureText(g, Title, Theme.H2, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width;
                    var sr = new Rectangle(14 + w + 10, 13, Width - w - 40, 22);
                    TextRenderer.DrawText(g, Subtitle, Theme.Small, sr, Theme.Soft, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine);
                }
            }
        }
    }

    /// <summary>A dark drop-down picker (replaces the white-edged ComboBox).</summary>
    class Picker : Control
    {
        public readonly List<object> Items = new List<object>();
        object selected;
        bool hover;
        public string Caption;           // small label drawn inside, left
        public event EventHandler SelectedIndexChanged;
        public Picker(string caption = null, int width = 220)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
            Caption = caption; Width = width; Height = 36; Cursor = Cursors.Hand; Font = Theme.Body; Margin = new Padding(3); BackColor = Color.Transparent;
        }
        /// <summary>Empty the list and the choice (without firing SelectedIndexChanged).</summary>
        public void Clear() { Items.Clear(); selected = null; Invalidate(); }
        public object SelectedItem
        {
            get => selected;
            set { if (Equals(selected, value)) return; selected = value; Invalidate(); SelectedIndexChanged?.Invoke(this, EventArgs.Empty); }
        }
        public int SelectedIndex { get => selected == null ? -1 : Items.IndexOf(selected); set => SelectedItem = value >= 0 && value < Items.Count ? Items[value] : null; }
        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); }
        protected override void OnEnabledChanged(EventArgs e) { base.OnEnabledChanged(e); Invalidate(); }
        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            if (Items.Count == 0) return;
            var m = new ContextMenuStrip { Renderer = new DarkRenderer(), ShowImageMargin = false, ShowCheckMargin = true, Font = Theme.Body, MaximumSize = new Size(800, 600) };
            foreach (var it in Items)
            {
                var item = it;
                var mi = new ToolStripMenuItem(it.ToString()) { Checked = Equals(it, selected), Padding = new Padding(0, 4, 0, 4) };
                mi.Click += (s, a) => SelectedItem = item;
                m.Items.Add(mi);
            }
            m.MinimumSize = new Size(Width, 0);
            m.Show(this, new Point(0, Height + 2));
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            var r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            Draw.Fill(g, r, 8, hover && Enabled ? Theme.Hover : Theme.Raised);
            Draw.Stroke(g, r, 8, Theme.Edge);
            int x = 12;
            if (!string.IsNullOrEmpty(Caption))
            {
                TextRenderer.DrawText(g, Caption, Theme.Small, new Rectangle(x, 0, 200, Height), Theme.Soft, TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                x += TextRenderer.MeasureText(g, Caption, Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width + 8;
            }
            TextRenderer.DrawText(g, selected?.ToString() ?? "—", Theme.Bold, new Rectangle(x, 0, Width - x - 30, Height), Enabled ? Theme.Text : Theme.Faint, TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine);
            TextRenderer.DrawText(g, Glyph.Chevron, Glyph.Get(8f), new Rectangle(Width - 28, 0, 20, Height), Theme.Soft, TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        }
    }

    /// <summary>A rounded search field with a magnifier.</summary>
    class SearchField : Panel
    {
        public readonly TextBox Box = new TextBox { BorderStyle = BorderStyle.None, BackColor = Theme.Raised, ForeColor = Theme.Text, Font = Theme.Body };
        public SearchField(string hint)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Height = 36; BackColor = Theme.Card; Box.PlaceholderText = hint;
            Controls.Add(Box);
            Box.GotFocus += (s, e) => Invalidate(); Box.LostFocus += (s, e) => Invalidate();
            Click += (s, e) => Box.Focus();
        }
        protected override void OnLayout(LayoutEventArgs e)
        {
            base.OnLayout(e);
            Box.Location = new Point(36, (Height - Box.Height) / 2);
            Box.Width = Math.Max(10, Width - 48);
        }
        protected override void OnPaintBackground(PaintEventArgs e)
        {
            var g = e.Graphics;
            using (var b = new SolidBrush(Parent?.BackColor ?? Theme.Card)) g.FillRectangle(b, ClientRectangle);
            var r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
            Draw.Fill(g, r, 8, Theme.Raised);
            Draw.Stroke(g, r, 8, Box.Focused ? Theme.Accent : Theme.Edge, Box.Focused ? 1.5f : 1);
            TextRenderer.DrawText(g, Glyph.Search, Glyph.Get(10f), new Rectangle(8, 0, 24, Height), Theme.Soft, TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        }
    }

    /// <summary>The column header above the blueprint list (the ListView's own header can't be made dark).</summary>
    class ListHeader : Control
    {
        public readonly List<(string Name, int Width, bool Right)> Columns = new List<(string, int, bool)>();
        public int SortColumn; public bool Descending;
        public event Action<int> ColumnClick;
        public Func<int, int> WidthOf;
        public ListHeader()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Height = 30; Dock = DockStyle.Top; Cursor = Cursors.Hand; BackColor = Theme.Card;
        }
        protected override void OnMouseClick(MouseEventArgs e)
        {
            int x = 0;
            for (int i = 0; i < Columns.Count; i++) { int w = WidthOf(i); if (e.X >= x && e.X < x + w) { ColumnClick?.Invoke(i); return; } x += w; }
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            using (var b = new SolidBrush(Theme.Card)) g.FillRectangle(b, ClientRectangle);
            using (var p = new Pen(Theme.CardEdge)) g.DrawLine(p, 0, Height - 1, Width, Height - 1);
            int x = 0;
            for (int i = 0; i < Columns.Count; i++)
            {
                int w = WidthOf(i);
                if (w <= 0) continue;
                var c = Columns[i];
                string t = c.Name.ToUpperInvariant();
                bool on = i == SortColumn;
                var r = new Rectangle(x + 10, 0, w - 20, Height);
                var flags = TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | (c.Right ? TextFormatFlags.Right : TextFormatFlags.Left);
                TextRenderer.DrawText(g, t + (on ? (Descending ? "  ↓" : "  ↑") : ""), Theme.Caps, r, on ? Theme.Text : Theme.Soft, flags);
                x += w;
            }
        }
    }

    enum BarLine { None, Top, Bottom }

    /// <summary>The header / tool bar / status bar strip.</summary>
    class BarPanel : Panel
    {
        public BarLine Line;
        public BarPanel()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Bar;
        }
        protected override void OnPaintBackground(PaintEventArgs e)
        {
            using (var b = new SolidBrush(Theme.Bar)) e.Graphics.FillRectangle(b, ClientRectangle);
            using var p = new Pen(Theme.CardEdge);
            if (Line == BarLine.Bottom) e.Graphics.DrawLine(p, 0, Height - 1, Width, Height - 1);
            if (Line == BarLine.Top) e.Graphics.DrawLine(p, 0, 0, Width, 0);
        }
    }

    /// <summary>Logo + app name in the header.</summary>
    class BrandMark : Control
    {
        Bitmap logo;
        public BrandMark()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            BackColor = Theme.Bar;
            try { if (MainForm.AppIcon != null) logo = new Icon(MainForm.AppIcon, 64, 64).ToBitmap(); } catch { }
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var b = new SolidBrush(Theme.Bar)) g.FillRectangle(b, ClientRectangle);
            int s = 38, y = (Height - s) / 2;
            if (logo != null)
            {
                using var path = Draw.Round(new RectangleF(0, y, s, s), 9);
                g.SetClip(path);
                g.DrawImage(logo, new Rectangle(0, y, s, s));
                g.ResetClip();
            }
            else Draw.Fill(g, new RectangleF(0, y, s, s), 9, Theme.Accent);
            int x = s + 12;
            TextRenderer.DrawText(g, "ACE CLAN  ·  SATISFACTORY", Theme.Caps, new Point(x, y + 1), Theme.Accent, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            TextRenderer.DrawText(g, "Blueprint Organiser", Theme.Big, new Point(x - 1, y + 14), Theme.Text, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
        }
    }

    /// <summary>A thin vertical line between tool bar groups.</summary>
    class Divider : Control
    {
        public Divider() { Size = new Size(13, 32); Margin = new Padding(3); BackColor = Theme.Bar; }
        protected override void OnPaint(PaintEventArgs e)
        {
            using (var b = new SolidBrush(Theme.Bar)) e.Graphics.FillRectangle(b, ClientRectangle);
            using var p = new Pen(Theme.Edge); e.Graphics.DrawLine(p, Width / 2, 7, Width / 2, Height - 7);
        }
    }

    /// <summary>Small capitals section label with an optional dim hint after it.</summary>
    class CapsLabel : Control
    {
        readonly string hint;
        public CapsLabel(string text, string hint = null)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Text = text; this.hint = hint; BackColor = Theme.Card; Height = 24;
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            using (var b = new SolidBrush(BackColor)) g.FillRectangle(b, ClientRectangle);
            TextRenderer.DrawText(g, Text, Theme.Caps, new Point(0, 4), Theme.Soft, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            if (!string.IsNullOrEmpty(hint))
            {
                int w = TextRenderer.MeasureText(g, Text, Theme.Caps, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width;
                TextRenderer.DrawText(g, "·  " + hint, Theme.Small, new Point(w + 8, 2), Theme.Faint, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            }
        }
    }

    /// <summary>The blueprint details (or the world overview), painted, with its own slim scroll bar.</summary>
    class DetailsView : Control
    {
        public sealed class Doc
        {
            public string Title, Kicker;
            public List<(string Text, Color Fg, Color Bg)> Chips = new List<(string, Color, Color)>();
            public List<(string Value, string Label)> Stats = new List<(string, string)>();
            public List<(string Head, string Body, Color Color)> Sections = new List<(string, string, Color)>();
            public List<(string Head, List<(string Name, string Value, Color Bar, float Frac)> Rows)> Tables = new List<(string, List<(string, string, Color, float)>)>();
            public float? Progress; public string ProgressLabel;
            public string Footer;
            public bool Empty;   // the "pick a blueprint" hint
        }

        Doc doc; int scroll, contentH; bool drag; int grab;
        const TextFormatFlags Wrap = TextFormatFlags.WordBreak | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.TextBoxControl | TextFormatFlags.NoPrefix;
        const TextFormatFlags One = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine;

        public DetailsView()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true);
            BackColor = Theme.Card;
        }
        public void Show(Doc d) { doc = d; scroll = 0; Invalidate(); }
        int Max => Math.Max(0, contentH - Height + 8);
        protected override void OnMouseWheel(MouseEventArgs e) { scroll = Math.Max(0, Math.Min(Max, scroll - e.Delta / 2)); Invalidate(); }
        protected override void OnMouseEnter(EventArgs e) { Focus(); base.OnMouseEnter(e); }
        Rectangle Thumb()
        {
            if (contentH <= Height) return Rectangle.Empty;
            int h = Math.Max(30, Height * Height / contentH);
            return new Rectangle(Width - 6, (int)((Height - h) * (scroll / (float)Math.Max(1, Max))), 5, h);
        }
        protected override void OnMouseDown(MouseEventArgs e) { var t = Thumb(); if (!t.IsEmpty && e.X > Width - 12) { drag = true; grab = e.Y - t.Y; } }
        protected override void OnMouseMove(MouseEventArgs e)
        {
            if (!drag) return;
            var t = Thumb(); scroll = (int)Math.Max(0, Math.Min(Max, (e.Y - grab) / (float)Math.Max(1, Height - t.Height) * Max)); Invalidate();
        }
        protected override void OnMouseUp(MouseEventArgs e) { drag = false; }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var b = new SolidBrush(Theme.Card)) g.FillRectangle(b, ClientRectangle);
            if (doc == null) return;
            int w = Width - 12;
            if (doc.Empty)
            {
                int cy = Math.Max(10, Height / 2 - 60);
                TextRenderer.DrawText(g, Glyph.Open, Glyph.Get(20f), new Rectangle(0, cy, w, 40), Theme.Faint, TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                TextRenderer.DrawText(g, doc.Title, Theme.H2, new Rectangle(0, cy + 46, w, 26), Theme.Text, TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                TextRenderer.DrawText(g, doc.Footer ?? "", Theme.Body, new Rectangle(20, cy + 76, w - 40, 90), Theme.Soft, Wrap | TextFormatFlags.HorizontalCenter);
                contentH = 0; return;
            }
            // TextRenderer ignores Graphics transforms, so scrolling is done by starting higher up
            int y = 2 - scroll;
            if (!string.IsNullOrEmpty(doc.Kicker)) { TextRenderer.DrawText(g, doc.Kicker, Theme.Caps, new Point(0, y), Theme.Accent, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix); y += 18; }
            var th = TextRenderer.MeasureText(g, doc.Title, Theme.Title, new Size(w, 0), Wrap).Height;
            TextRenderer.DrawText(g, doc.Title, Theme.Title, new Rectangle(0, y, w, th), Theme.Text, Wrap);
            y += th + 8;
            if (doc.Chips.Count > 0)
            {
                int x = 0;
                foreach (var c in doc.Chips)
                {
                    int cw = TextRenderer.MeasureText(g, c.Text, Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width + 14;
                    if (x > 0 && x + cw > w) { x = 0; y += 26; }
                    Draw.Pill(g, c.Text, Theme.Small, new Point(x, y), c.Fg, c.Bg, 22);
                    x += cw + 6;
                }
                y += 34;
            }
            if (doc.Stats.Count > 0)
            {
                int perRow = w < 300 ? 2 : Math.Min(doc.Stats.Count, w < 420 ? 3 : 4);
                int gap = 8, sw = (w - gap * (perRow - 1)) / perRow;
                for (int i = 0; i < doc.Stats.Count; i++)
                {
                    int col = i % perRow, row = i / perRow;
                    var r = new Rectangle(col * (sw + gap), y + row * 66, sw, 58);
                    Draw.Fill(g, r, 9, Theme.Raised);
                    TextRenderer.DrawText(g, doc.Stats[i].Value, Theme.Big, new Rectangle(r.X + 12, r.Y + 8, r.Width - 16, 24), Theme.Text, One);
                    TextRenderer.DrawText(g, doc.Stats[i].Label, Theme.Small, new Rectangle(r.X + 12, r.Y + 34, r.Width - 16, 18), Theme.Soft, One);
                }
                y += (doc.Stats.Count + perRow - 1) / perRow * 66 + 10;
            }
            if (doc.Progress.HasValue)
            {
                TextRenderer.DrawText(g, doc.ProgressLabel ?? "", Theme.Small, new Rectangle(0, y, w, 18), Theme.Soft, One);
                y += 20;
                Draw.Fill(g, new RectangleF(0, y, w, 8), 4, Theme.Raised);
                Draw.Fill(g, new RectangleF(0, y, Math.Max(8, w * Math.Min(1, doc.Progress.Value)), 8), 4, Theme.Accent);
                y += 22;
            }
            foreach (var t in doc.Tables)
            {
                TextRenderer.DrawText(g, t.Head, Theme.Caps, new Point(0, y), Theme.Accent, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                y += 20;
                foreach (var row in t.Rows)
                {
                    var vw = TextRenderer.MeasureText(g, row.Value, Theme.Bold, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width;
                    if (row.Frac > 0) Draw.Fill(g, new RectangleF(0, y + 1, Math.Max(4, (w) * Math.Min(1, row.Frac)), 22), 5, Color.FromArgb(40, row.Bar));
                    using (var b = new SolidBrush(row.Bar)) g.FillRectangle(b, 0, y + 5, 3, 14);
                    TextRenderer.DrawText(g, row.Name, Theme.Body, new Rectangle(10, y, w - vw - 24, 24), Theme.Text, One | TextFormatFlags.VerticalCenter);
                    TextRenderer.DrawText(g, row.Value, Theme.Bold, new Rectangle(w - vw - 8, y, vw + 4, 24), Theme.Text, One | TextFormatFlags.VerticalCenter);
                    y += 26;
                }
                y += 12;
            }
            foreach (var sct in doc.Sections)
            {
                TextRenderer.DrawText(g, sct.Head, Theme.Caps, new Point(0, y), Theme.Accent, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                y += 18;
                var bh = TextRenderer.MeasureText(g, sct.Body, Theme.Body, new Size(w, 0), Wrap).Height;
                TextRenderer.DrawText(g, sct.Body, Theme.Body, new Rectangle(0, y, w, bh), sct.Color, Wrap);
                y += bh + 14;
            }
            if (!string.IsNullOrEmpty(doc.Footer))
            {
                using (var p = new Pen(Theme.CardEdge)) g.DrawLine(p, 0, y, w, y);
                y += 10;
                var fh = TextRenderer.MeasureText(g, doc.Footer, Theme.Small, new Size(w, 0), Wrap).Height;
                TextRenderer.DrawText(g, doc.Footer, Theme.Small, new Rectangle(0, y, w, fh), Theme.Faint, Wrap);
                y += fh + 6;
            }
            int old = contentH; contentH = y + scroll;
            if (scroll > Max) { scroll = Max; Invalidate(); }
            else if (old != contentH) Invalidate(new Rectangle(Width - 8, 0, 8, Height));
            var tb = Thumb();
            if (!tb.IsEmpty) Draw.Fill(g, tb, 2.5f, Color.FromArgb(80, 255, 255, 255));
        }
    }
}
