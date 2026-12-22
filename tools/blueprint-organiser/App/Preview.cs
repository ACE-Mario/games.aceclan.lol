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
        public static Color KindColor(PartKind k) => k switch
        {
            PartKind.Structure => Color.FromArgb(96, 102, 114),
            PartKind.Production => Color.FromArgb(240, 160, 75),
            PartKind.Extraction => Color.FromArgb(205, 120, 70),
            PartKind.Power => Color.FromArgb(238, 210, 90),
            PartKind.Logistics => Color.FromArgb(90, 160, 230),
            PartKind.Storage => Color.FromArgb(120, 200, 140),
            _ => Color.FromArgb(170, 140, 220),
        };

        public static void Paint(Graphics g, Rectangle area, BlueprintInfo bp, bool side, bool labels)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var bg = new SolidBrush(Theme.Panel)) g.FillRectangle(bg, area);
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
            var inner = Rectangle.Inflate(area, -10, -10);
            float scale = Math.Min(inner.Width / spanX, inner.Height / spanY);
            float ox = inner.Left + (inner.Width - spanX * scale) / 2f - minX * scale;
            float oy = inner.Top + (inner.Height - spanY * scale) / 2f - minY * scale;

            // 8 m grid
            using (var grid = new Pen(Color.FromArgb(40, 255, 255, 255)))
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
                using (var b = new SolidBrush(Color.FromArgb(alpha, col))) g.FillRectangle(b, rect);
                if (rect.Width > 5 && kind != PartKind.Structure)
                    using (var pen = new Pen(Color.FromArgb(200, ControlPaint.Dark(col)), 1)) g.DrawRectangle(pen, rect.X, rect.Y, rect.Width, rect.Height);
                g.Restore(state);
                if (labels && kind == PartKind.Production && w * scale > 34)
                {
                    var name = Names.Pretty(p.Class);
                    var sz = TextRenderer.MeasureText(name, Theme.Small);
                    if (sz.Width < w * scale + 20)
                        TextRenderer.DrawText(g, name, Theme.Small, new Point((int)(cx - sz.Width / 2), (int)(cy - sz.Height / 2)), Color.FromArgb(30, 30, 30));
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
            DoubleBuffered = true; ResizeRedraw = true; Cursor = Cursors.Hand;
            Click += (s, e) => { Side = !Side; Invalidate(); };
        }
        public BlueprintInfo Blueprint { get => bp; set { bp = value; Invalidate(); } }
        protected override void OnPaint(PaintEventArgs e)
        {
            PreviewPainter.Paint(e.Graphics, ClientRectangle, bp, Side, true);
            if (bp != null)
                TextRenderer.DrawText(e.Graphics, Side ? "Side view (click for top)" : "Top view (click for side)", Theme.Small, new Point(8, Height - 20), Theme.Dim);
        }
    }
}
