using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;
using AceBlueprints.Core;

namespace AceBlueprints.App
{
    /// <summary>
    /// Picture view of the blueprint list: tiles that fill the width, names that fit (two lines), its own scrolling.
    /// Selection lives in the main list (the ListView), so both views always agree.
    /// </summary>
    sealed class TileGrid : Control
    {
        public Func<IList<BlueprintInfo>> Items;         // in list order
        public Func<BlueprintInfo, bool> IsSelected;
        public Func<string, Image> Thumb;
        public Func<BlueprintInfo, string> Where;
        public Func<BlueprintInfo, bool> Shared;
        public event Action<BlueprintInfo, Keys> Clicked;    // with modifier keys
        public event Action<BlueprintInfo> DragStart;
        public event Action<BlueprintInfo, Point> RightClicked;
        public event Action<BlueprintInfo> Opened;

        int scroll, hot = -1;
        Point downAt; BlueprintInfo downItem;
        bool thumbDrag; int thumbGrab;
        const int MinTile = 150, TextH = 40, Gap = 10;

        public TileGrid()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw | ControlStyles.Selectable, true);
            BackColor = Theme.Card;
            AllowDrop = true;
        }

        (int cols, int tw, int th) Grid()
        {
            int w = Math.Max(MinTile, Width - 14);
            int cols = Math.Max(1, (w + Gap) / (MinTile + Gap));
            int tw = (w - Gap * (cols - 1)) / cols;
            return (cols, tw, tw - 10 + TextH);
        }
        int ContentHeight { get { var (cols, _, th) = Grid(); int n = Items?.Invoke().Count ?? 0; return (n + cols - 1) / cols * (th + Gap); } }
        int MaxScroll => Math.Max(0, ContentHeight - Height + 6);

        Rectangle TileRect(int i)
        {
            var (cols, tw, th) = Grid();
            return new Rectangle((i % cols) * (tw + Gap), (i / cols) * (th + Gap) - scroll + 4, tw, th);
        }
        int HitTest(Point p)
        {
            var items = Items?.Invoke(); if (items == null) return -1;
            for (int i = 0; i < items.Count; i++) if (TileRect(i).Contains(p)) return i;
            return -1;
        }

        public void ScrollTo(BlueprintInfo b)
        {
            var items = Items?.Invoke(); int i = items?.IndexOf(b) ?? -1; if (i < 0) return;
            var r = TileRect(i);
            if (r.Top < 0) scroll += r.Top - 6; else if (r.Bottom > Height) scroll += r.Bottom - Height + 6;
            scroll = Math.Max(0, Math.Min(MaxScroll, scroll)); Invalidate();
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            scroll = Math.Max(0, Math.Min(MaxScroll, scroll - e.Delta * 3 / 4)); Invalidate(); base.OnMouseWheel(e);
        }
        protected override void OnResize(EventArgs e) { scroll = Math.Min(scroll, MaxScroll); base.OnResize(e); }

        Rectangle ScrollThumb()
        {
            int ch = ContentHeight; if (ch <= Height) return Rectangle.Empty;
            int h = Math.Max(30, Height * Height / ch);
            int y = (int)((Height - h) * (scroll / (float)Math.Max(1, MaxScroll)));
            return new Rectangle(Width - 8, y, 6, h);
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            Focus();
            var t = ScrollThumb();
            if (!t.IsEmpty && e.X >= Width - 12) { thumbDrag = true; thumbGrab = e.Y - t.Y; return; }
            var items = Items?.Invoke(); int i = HitTest(e.Location);
            downItem = i >= 0 ? items[i] : null; downAt = e.Location;
            if (downItem == null) return;
            if (e.Button == MouseButtons.Left) Clicked?.Invoke(downItem, ModifierKeys);
            if (e.Button == MouseButtons.Right) { if (!IsSelected(downItem)) Clicked?.Invoke(downItem, Keys.None); RightClicked?.Invoke(downItem, e.Location); }
            base.OnMouseDown(e);
        }
        protected override void OnMouseMove(MouseEventArgs e)
        {
            if (thumbDrag)
            {
                var t = ScrollThumb();
                float frac = (e.Y - thumbGrab) / (float)Math.Max(1, Height - t.Height);
                scroll = (int)Math.Max(0, Math.Min(MaxScroll, frac * MaxScroll)); Invalidate(); return;
            }
            if (e.Button == MouseButtons.Left && downItem != null && (Math.Abs(e.X - downAt.X) > 6 || Math.Abs(e.Y - downAt.Y) > 6))
            { var d = downItem; downItem = null; DragStart?.Invoke(d); return; }
            int i = HitTest(e.Location);
            if (i != hot) { hot = i; Invalidate(); }
            base.OnMouseMove(e);
        }
        protected override void OnMouseUp(MouseEventArgs e) { thumbDrag = false; downItem = null; base.OnMouseUp(e); }
        protected override void OnMouseLeave(EventArgs e) { hot = -1; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDoubleClick(MouseEventArgs e)
        {
            var items = Items?.Invoke(); int i = HitTest(e.Location);
            if (i >= 0) Opened?.Invoke(items[i]);
            base.OnMouseDoubleClick(e);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            using (var bg = new SolidBrush(Theme.Card)) g.FillRectangle(bg, ClientRectangle);
            var items = Items?.Invoke();
            if (items == null || items.Count == 0)
            {
                TextRenderer.DrawText(g, "No blueprints match", Theme.Body, ClientRectangle, Theme.Soft, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
                return;
            }
            for (int i = 0; i < items.Count; i++)
            {
                var r = TileRect(i);
                if (r.Bottom < 0) continue;
                if (r.Top > Height) break;
                var b = items[i];
                bool sel = IsSelected(b), isHot = i == hot;
                Draw.Fill(g, r, 12, sel ? Theme.Sel : isHot ? Theme.Raised : Draw.Mix(Theme.Card, Theme.Raised, .45f));
                if (sel) Draw.Stroke(g, r, 12, Theme.Accent, 1.5f);
                var pic = new Rectangle(r.X + 5, r.Y + 5, r.Width - 10, r.Width - 10);
                var img = Thumb(b.Name);
                if (img != null) g.DrawImage(img, pic);
                // small badges on the picture: how many buildings, shared
                string n = b.Parts.Count.ToString();
                var nw = TextRenderer.MeasureText(g, n, Theme.Caps, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width + 12;
                Draw.Fill(g, new Rectangle(pic.Right - nw - 5, pic.Y + 5, nw, 18), 9, Color.FromArgb(200, 16, 18, 22));
                TextRenderer.DrawText(g, n, Theme.Caps, new Rectangle(pic.Right - nw - 5, pic.Y + 5, nw, 18), Theme.Text, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                if (Shared(b))
                {
                    Draw.Fill(g, new Rectangle(pic.X + 5, pic.Y + 5, 22, 18), 9, Color.FromArgb(200, 20, 46, 32));
                    TextRenderer.DrawText(g, Glyph.Sync, Glyph.Get(7.5f), new Rectangle(pic.X + 5, pic.Y + 5, 22, 18), Theme.Good, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                }
                var where = Where(b);
                bool undef = where == "Undefined" || where == "";
                var tr = new Rectangle(r.X + 9, pic.Bottom + 5, r.Width - 18, 18);
                TextRenderer.DrawText(g, b.Name, sel ? Theme.Bold : Theme.Body, tr, Theme.Text, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine);
                TextRenderer.DrawText(g, undef ? "Not sorted" : where, Theme.Small, new Rectangle(tr.X, tr.Bottom + 1, tr.Width, 16), undef ? Theme.Faint : Theme.AccentHi, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.SingleLine);
            }
            var t = ScrollThumb();
            if (!t.IsEmpty) Draw.Fill(g, t, 3, Color.FromArgb(90, 255, 255, 255));
        }
    }
}
