using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;
using AceBlueprints.Core;

namespace AceBlueprints.App
{
    /// <summary>Draws a blueprint from above (or from the side): every building as its rough footprint.</summary>
    static class PreviewPainter
    {
        public static readonly Color Back = Color.FromArgb(20, 22, 27);
        public static readonly (PartKind Kind, string Name)[] Legend =
        {
            (PartKind.Production, "Production"), (PartKind.Power, "Power"), (PartKind.Extraction, "Mining"),
            (PartKind.Logistics, "Logistics"), (PartKind.Storage, "Storage"), (PartKind.Structure, "Building"),
        };
        public static Color KindColor(PartKind k) => k switch
        {
            PartKind.Structure => Color.FromArgb(82, 89, 102),
            PartKind.Production => Color.FromArgb(242, 163, 72),
            PartKind.Extraction => Color.FromArgb(214, 112, 78),
            PartKind.Power => Color.FromArgb(232, 200, 84),
            PartKind.Logistics => Color.FromArgb(92, 160, 232),
            PartKind.Storage => Color.FromArgb(112, 200, 140),
            _ => Color.FromArgb(172, 142, 224),
        };

        public static void Paint(Graphics g, Rectangle area, BlueprintInfo bp, bool side, bool labels)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var bg = new SolidBrush(Back)) g.FillRectangle(bg, area);
            if (bp == null) return;
            if (bp.Parts.Count == 0)
            {
                TextRenderer.DrawText(g, bp.Error ?? "No buildings", Theme.Small, area, Theme.Dim, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak);
                return;
            }
            // bounds in metres
            float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
            foreach (var p in bp.Parts)
            {
                var (w, d) = Names.Footprint(p.Class);
                float r = Math.Max(w, d) / 2f;
                float px = p.X / 100f, py = side ? -p.Z / 100f : p.Y / 100f;
                float ry = side ? 2f : r;
                minX = Math.Min(minX, px - r); maxX = Math.Max(maxX, px + r);
                minY = Math.Min(minY, py - ry); maxY = Math.Max(maxY, py + ry);
            }
            float spanX = Math.Max(8, maxX - minX), spanY = Math.Max(8, maxY - minY);
            var inner = Rectangle.Inflate(area, labels ? -22 : -8, labels ? -22 : -8);
            if (labels) { inner.Y += 14; inner.Height -= 30; }
            float scale = Math.Min(inner.Width / spanX, inner.Height / spanY);
            float ox = inner.Left + (inner.Width - spanX * scale) / 2f - minX * scale;
            float oy = inner.Top + (inner.Height - spanY * scale) / 2f - minY * scale;

            // 8 m grid
            using (var grid = new Pen(Color.FromArgb(18, 255, 255, 255)))
            {
                float step = 8 * scale;
                if (step >= 6)
                {
                    float gx0 = (float)Math.Floor(minX / 8) * 8, gy0 = (float)Math.Floor(minY / 8) * 8;
                    for (float x = gx0; x <= maxX + 8; x += 8) g.DrawLine(grid, ox + x * scale, inner.Top, ox + x * scale, inner.Bottom);
                    for (float y = gy0; y <= maxY + 8; y += 8) g.DrawLine(grid, inner.Left, oy + y * scale, inner.Right, oy + y * scale);
                }
            }

            // lower buildings first, so what's on top is drawn on top
            var parts = side ? bp.Parts.OrderBy(p => p.Y).ToList() : bp.Parts.OrderBy(p => p.Z).ThenBy(p => Names.Kind(p.Class) == PartKind.Structure ? 0 : 1).ToList();
            foreach (var p in parts)
            {
                var kind = Names.Kind(p.Class);
                var (w, d) = Names.Footprint(p.Class);
                float h = side ? HeightOf(p.Class) : d;
                var col = KindColor(kind);
                int alpha = kind == PartKind.Structure ? 150 : 225;
                var state = g.Save();
                float cx = ox + p.X / 100f * scale;
                float cy = side ? oy + (-p.Z / 100f - h / 2f) * scale : oy + p.Y / 100f * scale;
                g.TranslateTransform(cx, cy);
                if (!side) g.RotateTransform(p.Yaw);
                var rect = new RectangleF(-w * scale / 2f, -h * scale / 2f, Math.Max(1.5f, w * scale), Math.Max(1.5f, h * scale));
                if (kind == PartKind.Structure)
                {
                    using (var b = new SolidBrush(Color.FromArgb(110, col))) g.FillRectangle(b, rect);
                    if (rect.Width > 8) using (var pen = new Pen(Color.FromArgb(60, 150, 160, 175), 1)) g.DrawRectangle(pen, rect.X, rect.Y, rect.Width, rect.Height);
                }
                else
                {
                    float rad = Math.Min(4, Math.Min(rect.Width, rect.Height) / 4);
                    if (rect.Width > 6) Draw.Fill(g, new RectangleF(rect.X + 1.5f, rect.Y + 2f, rect.Width, rect.Height), rad, Color.FromArgb(90, 0, 0, 0));
                    Draw.Fill(g, rect, rad, Color.FromArgb(235, col));
                    if (rect.Width > 6) Draw.Stroke(g, rect, rad, Color.FromArgb(150, Draw.Mix(col, Color.White, .45f)), 1);
                }
                g.Restore(state);
                if (labels && kind != PartKind.Structure && kind != PartKind.Logistics && w * scale > 40)
                {
                    var name = Names.Pretty(p.Class);
                    var sz = TextRenderer.MeasureText(name, Theme.Small);
                    if (sz.Width < w * scale + 20)
                        TextRenderer.DrawText(g, name, Theme.Small, new Point((int)(cx - sz.Width / 2), (int)(cy - sz.Height / 2)), Color.FromArgb(28, 22, 14));
                }
            }
        }

        static float HeightOf(string cls)
        {
            var k = Names.Kind(cls);
            if (cls.Contains("Foundation")) return 1;
            if (cls.Contains("Wall")) return 4;
            return k switch { PartKind.Production => 8, PartKind.Power => 12, PartKind.Storage => 5, PartKind.Extraction => 10, _ => 1.5f };
        }

        public static Bitmap Thumb(BlueprintInfo bp, int size)
        {
            var bmp = new Bitmap(size, size);
            using var g = Graphics.FromImage(bmp);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using var clip = Draw.Round(new RectangleF(0, 0, size, size), 10);
            g.SetClip(clip);
            Paint(g, new Rectangle(0, 0, size, size), bp, false, false);
            return bmp;
        }
    }

    /// <summary>A panel that shows one blueprint's picture. Click to switch top / side view.</summary>
    sealed class PreviewBox : Control
    {
        BlueprintInfo bp;
        public bool Side;
        public PreviewBox()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Cursor = Cursors.Hand;
            Click += (s, e) => { Side = !Side; Invalidate(); };
        }
        public BlueprintInfo Blueprint { get => bp; set { bp = value; Invalidate(); } }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            using (var b = new SolidBrush(Theme.Card)) g.FillRectangle(b, ClientRectangle);
            var area = new Rectangle(0, 0, Width - 1, Height - 1);
            using var clip = Draw.Round(area, 10);
            g.SetClip(clip);
            if (bp == null)
            {
                using (var bg = new SolidBrush(PreviewPainter.Back)) g.FillRectangle(bg, area);
                TextRenderer.DrawText(g, "The layout shows here", Theme.Small, area, Theme.Faint, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
            }
            else PreviewPainter.Paint(g, area, bp, Side, true);
            g.ResetClip();
            Draw.Stroke(g, area, 10, Theme.CardEdge);
            if (bp == null) return;

            // top / side switch
            var seg = new Rectangle(Width - 128, 10, 116, 26);
            Draw.Fill(g, seg, 13, Color.FromArgb(200, Theme.Raised));
            var half = new Rectangle(Side ? seg.X + 58 : seg.X, seg.Y, 58, seg.Height);
            Draw.Fill(g, Rectangle.Inflate(half, -2, -2), 11, Theme.Hover);
            TextRenderer.DrawText(g, "Top", Theme.Small, new Rectangle(seg.X, seg.Y, 58, seg.Height), Side ? Theme.Soft : Theme.Text, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, "Side", Theme.Small, new Rectangle(seg.X + 58, seg.Y, 58, seg.Height), Side ? Theme.Text : Theme.Soft, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            TextRenderer.DrawText(g, $"{bp.SizeX * 8} × {bp.SizeY * 8} m", Theme.Caps, new Point(14, 17), Theme.Soft, TextFormatFlags.NoPadding);

            // legend: only kinds that are in this blueprint
            var kinds = bp.Parts.Select(p => Names.Kind(p.Class)).ToHashSet();
            int x = 12, y = Height - 26;
            foreach (var (k, name) in PreviewPainter.Legend)
            {
                if (!kinds.Contains(k)) continue;
                int tw = TextRenderer.MeasureText(g, name, Theme.Small, Size.Empty, TextFormatFlags.NoPadding).Width;
                if (x + tw + 20 > Width - 10) break;
                Draw.Fill(g, new RectangleF(x, y + 4, 9, 9), 2.5f, PreviewPainter.KindColor(k));
                TextRenderer.DrawText(g, name, Theme.Small, new Point(x + 14, y + 1), Theme.Soft, TextFormatFlags.NoPadding);
                x += tw + 28;
            }
        }
    }
}
