using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;
using AceBlueprints.Core;

namespace AceBlueprints.App
{
    enum PreviewMode { View3D, Top, Side }

    /// <summary>
    /// Draws a blueprint: a 3D (isometric) block view, from above, or from the side. Every building is a box of
    /// its rough size; belts, pipes, tubes and rails follow their real curves when the file has them.
    /// </summary>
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
            PartKind.Structure => Color.FromArgb(92, 99, 112),
            PartKind.Production => Color.FromArgb(242, 163, 72),
            PartKind.Extraction => Color.FromArgb(214, 112, 78),
            PartKind.Power => Color.FromArgb(232, 200, 84),
            PartKind.Logistics => Color.FromArgb(92, 160, 232),
            PartKind.Storage => Color.FromArgb(112, 200, 140),
            _ => Color.FromArgb(172, 142, 224),
        };

        static Color SplineColor(string cls)
        {
            if (cls.Contains("Hypertube") || cls.Contains("PipeHyper")) return Color.FromArgb(150, 205, 235);
            if (cls.Contains("Pipe")) return Color.FromArgb(92, 160, 232);
            if (cls.Contains("Railroad")) return Color.FromArgb(178, 140, 104);
            return Color.FromArgb(128, 134, 148);   // belts
        }
        static float SplineWidth(string cls)
        {
            if (cls.Contains("Hypertube") || cls.Contains("PipeHyper")) return 2.2f;
            if (cls.Contains("Railroad")) return 3.2f;
            if (cls.Contains("Pipe")) return cls.Contains("MK2") || cls.Contains("Mk2") ? 1.3f : 1.0f;
            return 1.4f;
        }

        public static float HeightOf(string cls)
        {
            string c = cls ?? "";
            bool Has(string k) => c.IndexOf(k, StringComparison.OrdinalIgnoreCase) >= 0;
            if (Has("Foundation")) return Has("8x4") ? 4 : Has("8x2") ? 2 : 1;
            if (Has("Ramp")) return Has("8x4") ? 4 : Has("8x2") ? 2 : 1;
            if (Has("Wall")) return 4;
            if (Has("Fence") || Has("Railing")) return 1;
            if (Has("Pillar")) return 4;
            if (Has("Walkway") || Has("Catwalk")) return 0.4f;
            if (Has("Roof")) return 0.5f;
            if (Has("Stair")) return 4;
            if (Has("PowerPole") || Has("PowerTower")) return Has("Tower") ? 30 : 6;
            if (Has("Smelter")) return 9; if (Has("Constructor")) return 8; if (Has("Assembler")) return 9; if (Has("Manufacturer")) return 12;
            if (Has("Foundry")) return 9; if (Has("Refinery")) return 22; if (Has("Packager")) return 8; if (Has("Blender")) return 15;
            if (Has("HadronCollider")) return 24; if (Has("QuantumEncoder")) return 20; if (Has("Converter")) return 16;
            if (Has("GeneratorCoal")) return 28; if (Has("GeneratorFuel")) return 26; if (Has("GeneratorNuclear")) return 40;
            if (Has("GeneratorBiomass")) return 8; if (Has("GeneratorGeoThermal")) return 22; if (Has("PowerStorage")) return 10;
            if (Has("Miner")) return 12; if (Has("WaterPump")) return 15; if (Has("OilPump")) return 15; if (Has("Fracking")) return 10;
            if (Has("StorageContainer")) return 5; if (Has("IndustrialTank")) return 16; if (Has("PipeStorageTank")) return 10;
            if (Has("TrainStation") || Has("TrainDocking")) return 12; if (Has("TruckStation")) return 12; if (Has("DroneStation")) return 8;
            if (Has("ConveyorLift")) return 4;
            if (Has("ConveyorAttachment") || Has("Splitter") || Has("Merger")) return 3;
            if (Has("ConveyorPole") || Has("PipeSupport") || Has("PipelineSupport")) return 2.5f;
            if (Has("Junction") || Has("Pump") || Has("Valve")) return 2;
            return Names.Kind(c) == PartKind.Structure ? 1 : 2;
        }

        // ---------------- 3D (isometric) ----------------

        const float C = 0.8660254f, S = 0.5f;
        static PointF Iso(float x, float y, float z) => new PointF((x - y) * C, (x + y) * S - z);

        sealed class Item
        {
            public float Depth;
            public PointF[] Top;                 // box top
            public List<(PointF[] Face, float Shade)> Sides;
            public Color Col; public PartKind Kind;
            public PointF[] Line; public float Width;   // spline segment (projected)
        }

        static void Rot(float yawDeg, float lx, float ly, out float x, out float y)
        {
            double a = yawDeg * Math.PI / 180.0;
            float c = (float)Math.Cos(a), s = (float)Math.Sin(a);
            x = lx * c - ly * s; y = lx * s + ly * c;
        }

        /// <summary>Points along a part's spline in world metres (Hermite curve through the saved points).</summary>
        public static List<(float X, float Y, float Z)> SplinePoints(BpPart p)
        {
            var o = new List<(float, float, float)>();
            var s = p.Spline;
            int n = s.Length / 9;
            for (int i = 0; i < n - 1; i++)
            {
                float[] P0 = { s[i * 9], s[i * 9 + 1], s[i * 9 + 2] }, T0 = { s[i * 9 + 6], s[i * 9 + 7], s[i * 9 + 8] };
                float[] P1 = { s[(i + 1) * 9], s[(i + 1) * 9 + 1], s[(i + 1) * 9 + 2] }, T1 = { s[(i + 1) * 9 + 3], s[(i + 1) * 9 + 4], s[(i + 1) * 9 + 5] };
                float len = (float)Math.Sqrt(Sq(P1[0] - P0[0]) + Sq(P1[1] - P0[1]) + Sq(P1[2] - P0[2]));
                int steps = Math.Max(1, Math.Min(16, (int)(len / 150)));
                for (int k = (i == 0 ? 0 : 1); k <= steps; k++)
                {
                    float t = k / (float)steps, t2 = t * t, t3 = t2 * t;
                    float h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
                    float lx = h00 * P0[0] + h10 * T0[0] + h01 * P1[0] + h11 * T1[0];
                    float ly = h00 * P0[1] + h10 * T0[1] + h01 * P1[1] + h11 * T1[1];
                    float lz = h00 * P0[2] + h10 * T0[2] + h01 * P1[2] + h11 * T1[2];
                    Rot(p.Yaw, lx, ly, out float wx, out float wy);
                    o.Add(((p.X + wx) / 100f, (p.Y + wy) / 100f, (p.Z + lz) / 100f));
                }
            }
            return o;
        }
        static float Sq(float v) => v * v;

        static List<Item> Build3D(BlueprintInfo bp, bool detail)
        {
            var items = new List<Item>();
            foreach (var p in bp.Parts)
            {
                var kind = Names.Kind(p.Class);
                if (p.Spline != null)
                {
                    var pts = SplinePoints(p);
                    float lift = p.Class.Contains("Pipe") || p.Class.Contains("Hypertube") ? 1.0f : 0.4f;
                    for (int i = 0; i < pts.Count - 1; i++)
                    {
                        var a = pts[i]; var b = pts[i + 1];
                        items.Add(new Item
                        {
                            Depth = (a.X + b.X) / 2 + (a.Y + b.Y) / 2 + 0.2f,
                            Line = new[] { Iso(a.X, a.Y, a.Z + lift), Iso(b.X, b.Y, b.Z + lift) },
                            Width = SplineWidth(p.Class), Col = SplineColor(p.Class), Kind = PartKind.Logistics
                        });
                    }
                    continue;
                }
                var (w, d) = Names.Footprint(p.Class);
                if (Blueprint_IsSpline(p.Class)) { w = d = 1.2f; }   // spline part we couldn't read: a small marker
                float h = HeightOf(p.Class);
                float cx = p.X / 100f, cy = p.Y / 100f, z0 = p.Z / 100f;
                bool foundation = p.Class.Contains("Foundation") || p.Class.Contains("Ramp");
                if (foundation) z0 -= h;
                var corners = new (float X, float Y)[4];
                var loc = new[] { (-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2) };
                for (int i = 0; i < 4; i++) { Rot(p.Yaw, loc[i].Item1, loc[i].Item2, out float rx, out float ry); corners[i] = (cx + rx, cy + ry); }
                var it = new Item { Depth = cx + cy + (foundation ? -0.5f : 0) + z0 * 0.02f, Col = KindColor(kind), Kind = kind, Sides = new List<(PointF[], float)>() };
                it.Top = corners.Select(c => Iso(c.X, c.Y, z0 + h)).ToArray();
                for (int i = 0; i < 4; i++)
                {
                    var a = corners[i]; var b = corners[(i + 1) % 4];
                    // outward normal of this edge (corners go round anticlockwise in local space)
                    float ex = b.X - a.X, ey = b.Y - a.Y;
                    float nx = ey, ny = -ex;
                    float mx = (a.X + b.X) / 2 - cx, my = (a.Y + b.Y) / 2 - cy;
                    if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
                    if (nx + ny <= 0) continue;   // faces away from the viewer
                    float len = (float)Math.Sqrt(nx * nx + ny * ny);
                    float shade = 0.62f + 0.22f * (nx - ny) / len;   // light from the left
                    it.Sides.Add((new[] { Iso(a.X, a.Y, z0), Iso(b.X, b.Y, z0), Iso(b.X, b.Y, z0 + h), Iso(a.X, a.Y, z0 + h) }, shade));
                }
                items.Add(it);
            }
            return items.OrderBy(i => i.Depth).ToList();
        }
        static bool Blueprint_IsSpline(string cls) => BlueprintInfo.IsSplinePart(cls);

        static Color Shade(Color c, float f) => Color.FromArgb(c.A, Math.Min(255, (int)(c.R * f)), Math.Min(255, (int)(c.G * f)), Math.Min(255, (int)(c.B * f)));

        static void Paint3D(Graphics g, Rectangle area, BlueprintInfo bp, bool detail)
        {
            var items = Build3D(bp, detail);
            if (items.Count == 0) return;
            // fit to the area
            float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
            void Grow(PointF p) { if (p.X < minX) minX = p.X; if (p.X > maxX) maxX = p.X; if (p.Y < minY) minY = p.Y; if (p.Y > maxY) maxY = p.Y; }
            foreach (var it in items)
            {
                if (it.Line != null) { Grow(it.Line[0]); Grow(it.Line[1]); continue; }
                foreach (var p in it.Top) Grow(p);
                foreach (var s in it.Sides) foreach (var p in s.Face) Grow(p);
            }
            float spanX = Math.Max(6, maxX - minX), spanY = Math.Max(6, maxY - minY);
            int pad = detail ? 26 : 8;
            var inner = Rectangle.Inflate(area, -pad, -pad);
            if (detail) { inner.Y += 16; inner.Height -= 34; }
            float scale = Math.Min(inner.Width / spanX, inner.Height / spanY);
            if (!detail) scale = Math.Min(scale, 9f);      // keep tiny blueprints from turning into giant blocks
            float ox = inner.Left + (inner.Width - spanX * scale) / 2f - minX * scale;
            float oy = inner.Top + (inner.Height - spanY * scale) / 2f - minY * scale;
            PointF T(PointF p) => new PointF(ox + p.X * scale, oy + p.Y * scale);
            PointF[] TA(PointF[] a) => a.Select(T).ToArray();

            // ground grid (8 m) under everything
            var floor = bp.Parts.Count > 0 ? bp.Parts.Min(p => p.Z) / 100f - (bp.Parts.Any(p => p.Class.Contains("Foundation")) ? 1 : 0) : 0;
            float gx0 = (float)Math.Floor(bp.Parts.Min(p => p.X) / 800f) * 8 - 8, gx1 = (float)Math.Ceiling(bp.Parts.Max(p => p.X) / 800f) * 8 + 8;
            float gy0 = (float)Math.Floor(bp.Parts.Min(p => p.Y) / 800f) * 8 - 8, gy1 = (float)Math.Ceiling(bp.Parts.Max(p => p.Y) / 800f) * 8 + 8;
            if (8 * scale >= 5)
                using (var grid = new Pen(Color.FromArgb(detail ? 22 : 16, 255, 255, 255)))
                {
                    for (float x = gx0; x <= gx1; x += 8) g.DrawLine(grid, T(Iso(x, gy0, floor)), T(Iso(x, gy1, floor)));
                    for (float y = gy0; y <= gy1; y += 8) g.DrawLine(grid, T(Iso(gx0, y, floor)), T(Iso(gx1, y, floor)));
                }

            bool edges = scale > 2.2f;
            foreach (var it in items)
            {
                if (it.Line != null)
                {
                    float w = Math.Max(1.2f, it.Width * scale);
                    using (var shadow = new Pen(Color.FromArgb(120, 0, 0, 0), w + 2) { StartCap = LineCap.Round, EndCap = LineCap.Round }) g.DrawLine(shadow, T(it.Line[0]), T(it.Line[1]));
                    using (var pen = new Pen(it.Col, w) { StartCap = LineCap.Round, EndCap = LineCap.Round }) g.DrawLine(pen, T(it.Line[0]), T(it.Line[1]));
                    if (w > 4) using (var hi = new Pen(Color.FromArgb(90, 255, 255, 255), Math.Max(1, w / 4)) { StartCap = LineCap.Round, EndCap = LineCap.Round }) g.DrawLine(hi, T(it.Line[0]), T(it.Line[1]));
                    continue;
                }
                bool structure = it.Kind == PartKind.Structure;
                var col = structure ? it.Col : it.Col;
                foreach (var (face, shade) in it.Sides)
                {
                    var pts = TA(face);
                    using (var b = new SolidBrush(Shade(col, shade * (structure ? 0.85f : 1f)))) g.FillPolygon(b, pts);
                    if (edges) using (var pen = new Pen(Color.FromArgb(70, 0, 0, 0))) g.DrawPolygon(pen, pts);
                }
                var top = TA(it.Top);
                using (var b = new SolidBrush(structure ? Shade(col, 1.08f) : Shade(col, 1.12f))) g.FillPolygon(b, top);
                if (edges) using (var pen = new Pen(structure ? Color.FromArgb(60, 255, 255, 255) : Color.FromArgb(120, 255, 255, 255))) g.DrawPolygon(pen, top);
                // machines get a roof panel so they read as machines, not flat blocks
                if (!structure && it.Kind != PartKind.Logistics && scale * 3 > 6)
                {
                    float mx = top.Average(p => p.X), my = top.Average(p => p.Y);
                    var inset = top.Select(p => new PointF(mx + (p.X - mx) * 0.62f, my + (p.Y - my) * 0.62f)).ToArray();
                    using (var b = new SolidBrush(Shade(col, 0.78f))) g.FillPolygon(b, inset);
                    var vent = top.Select(p => new PointF(mx + (p.X - mx) * 0.28f, my + (p.Y - my) * 0.28f)).ToArray();
                    using (var b = new SolidBrush(Color.FromArgb(150, 30, 26, 20))) g.FillPolygon(b, vent);
                }
            }
        }

        // ---------------- flat views ----------------

        public static void Paint(Graphics g, Rectangle area, BlueprintInfo bp, PreviewMode mode, bool detail)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using (var bg = new SolidBrush(Back)) g.FillRectangle(bg, area);
            if (bp == null) return;
            if (bp.Parts.Count == 0)
            {
                TextRenderer.DrawText(g, bp.Error ?? "No buildings", Theme.Small, area, Theme.Soft, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak);
                return;
            }
            if (mode == PreviewMode.View3D) { Paint3D(g, area, bp, detail); return; }
            bool side = mode == PreviewMode.Side;

            // bounds in metres
            float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
            void Grow(float px, float py, float rx, float ry) { minX = Math.Min(minX, px - rx); maxX = Math.Max(maxX, px + rx); minY = Math.Min(minY, py - ry); maxY = Math.Max(maxY, py + ry); }
            foreach (var p in bp.Parts)
            {
                if (p.Spline != null) { foreach (var q in SplinePoints(p)) Grow(q.X, side ? -q.Z : q.Y, 1, 1); continue; }
                var (w, d) = Names.Footprint(p.Class);
                float r = Math.Max(w, d) / 2f;
                float px = p.X / 100f, py = side ? -p.Z / 100f : p.Y / 100f;
                Grow(px, py, r, side ? HeightOf(p.Class) : r);
            }
            float spanX = Math.Max(8, maxX - minX), spanY = Math.Max(8, maxY - minY);
            int pad = detail ? 22 : 8;
            var inner = Rectangle.Inflate(area, -pad, -pad);
            if (detail) { inner.Y += 14; inner.Height -= 30; }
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
                if (p.Spline != null)
                {
                    var pts = SplinePoints(p).Select(q => new PointF(ox + q.X * scale, oy + (side ? -q.Z : q.Y) * scale)).ToArray();
                    if (pts.Length >= 2)
                        using (var pen = new Pen(SplineColor(p.Class), Math.Max(1.2f, SplineWidth(p.Class) * scale)) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round })
                            g.DrawLines(pen, pts);
                    continue;
                }
                var kind = Names.Kind(p.Class);
                var (w, d) = Names.Footprint(p.Class);
                if (BlueprintInfo.IsSplinePart(p.Class)) w = d = 1.2f;
                float h = side ? HeightOf(p.Class) : d;
                var col = KindColor(kind);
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
                if (detail && kind != PartKind.Structure && kind != PartKind.Logistics && w * scale > 40)
                {
                    var name = Names.Pretty(p.Class);
                    var sz = TextRenderer.MeasureText(name, Theme.Small);
                    if (sz.Width < w * scale + 20)
                        TextRenderer.DrawText(g, name, Theme.Small, new Point((int)(cx - sz.Width / 2), (int)(cy - sz.Height / 2)), Color.FromArgb(28, 22, 14));
                }
            }
        }

        public static Bitmap Thumb(BlueprintInfo bp, int size)
        {
            var bmp = new Bitmap(size, size);
            using var g = Graphics.FromImage(bmp);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            using var clip = Draw.Round(new RectangleF(0, 0, size, size), 10);
            g.SetClip(clip);
            try { Paint(g, new Rectangle(0, 0, size, size), bp, PreviewMode.View3D, false); }
            catch { using var b = new SolidBrush(Back); g.FillRectangle(b, 0, 0, size, size); }
            return bmp;
        }
    }

    /// <summary>A panel that shows one blueprint's picture, with a 3D / Top / Side switch.</summary>
    sealed class PreviewBox : Control
    {
        BlueprintInfo bp;
        public PreviewMode Mode = PreviewMode.View3D;
        static readonly string[] ModeNames = { "3D", "Top", "Side" };
        Rectangle seg;
        public PreviewBox()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Cursor = Cursors.Hand;
        }
        public BlueprintInfo Blueprint { get => bp; set { bp = value; Invalidate(); } }
        protected override void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            if (seg.Contains(e.Location)) Mode = (PreviewMode)Math.Min(2, (e.X - seg.X) * 3 / seg.Width);
            else Mode = (PreviewMode)(((int)Mode + 1) % 3);
            Invalidate();
        }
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
            else
            {
                try { PreviewPainter.Paint(g, area, bp, Mode, true); }
                catch (Exception ex) { TextRenderer.DrawText(g, "Couldn't draw this one: " + ex.Message, Theme.Small, area, Theme.Soft, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.WordBreak); }
            }
            g.ResetClip();
            Draw.Stroke(g, area, 10, Theme.CardEdge);
            if (bp == null) return;

            // 3D / Top / Side switch
            int sw = 46;
            seg = new Rectangle(Width - sw * 3 - 12, 10, sw * 3, 26);
            Draw.Fill(g, seg, 13, Color.FromArgb(220, Theme.Raised));
            var half = new Rectangle(seg.X + sw * (int)Mode, seg.Y, sw, seg.Height);
            Draw.Fill(g, Rectangle.Inflate(half, -2, -2), 11, Theme.Hover);
            for (int i = 0; i < 3; i++)
                TextRenderer.DrawText(g, ModeNames[i], Theme.Small, new Rectangle(seg.X + sw * i, seg.Y, sw, seg.Height), i == (int)Mode ? Theme.Text : Theme.Soft, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
            TextRenderer.DrawText(g, $"{bp.SizeX * 8} × {bp.SizeY * 8} m", Theme.Caps, new Point(14, 17), Theme.Soft, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);

            // legend: only kinds that are in this blueprint
            var kinds = bp.Parts.Select(p => Names.Kind(p.Class)).ToHashSet();
            int x = 12, y = Height - 26;
            foreach (var (k, name) in PreviewPainter.Legend)
            {
                if (!kinds.Contains(k)) continue;
                int tw = TextRenderer.MeasureText(g, name, Theme.Small, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix).Width;
                if (x + tw + 20 > Width - 10) break;
                Draw.Fill(g, new RectangleF(x, y + 4, 9, 9), 2.5f, PreviewPainter.KindColor(k));
                TextRenderer.DrawText(g, name, Theme.Small, new Point(x + 14, y + 1), Theme.Soft, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix);
                x += tw + 28;
            }
        }
    }
}
