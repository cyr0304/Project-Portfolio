using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Windows.Forms;

namespace CodexTokenMeter
{
    // Native adaptation of UI Moments, Leaf Tabs and its bar panel.
    // Copyright (c) 2026 guanmo-ai. MIT license embedded in the executable.
    // https://github.com/guanmo-ai/ui-moments/blob/bfdb5d9/gallery/originals/index.html
    internal sealed class UsageNavigation : Control
    {
        private static readonly string[] Labels = { "每日历史", "周消耗量", "月消耗量", "会话用量" };
        private const double DurationMs = 460;
        private readonly Timer timer = new Timer { Interval = 16 };
        private readonly Stopwatch clock = new Stopwatch();
        private int selected, from, hovered = -1;
        public event EventHandler ScopeChanged;
        public UsageScope Scope { get { return (UsageScope)selected; } }

        public UsageNavigation()
        {
            SetStyle(ControlStyles.Selectable | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
            TabStop = true;
            AccessibleRole = AccessibleRole.PageTabList;
            AccessibleName = "统计范围，每日历史";
            Cursor = Cursors.Hand;
            BackColor = Style.Background;
            timer.Tick += delegate
            {
                if (clock.Elapsed.TotalMilliseconds >= DurationMs) { timer.Stop(); clock.Stop(); }
                Invalidate();
            };
        }

        public void SelectScope(UsageScope scope)
        {
            int next = (int)scope;
            if (next == selected) return;
            from = selected;
            selected = next;
            AccessibleName = "统计范围，" + Labels[selected];
            if (Visible && SystemInformation.IsMenuAnimationEnabled)
            {
                clock.Restart();
                timer.Start();
            }
            Invalidate();
            if (ScopeChanged != null) ScopeChanged(this, EventArgs.Empty);
        }

        protected override bool IsInputKey(Keys keyData)
        {
            Keys key = keyData & Keys.KeyCode;
            return key == Keys.Left || key == Keys.Right || key == Keys.Home || key == Keys.End || base.IsInputKey(keyData);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            switch (e.KeyCode)
            {
                case Keys.Left: SelectScope((UsageScope)((selected + 3) % 4)); break;
                case Keys.Right: SelectScope((UsageScope)((selected + 1) % 4)); break;
                case Keys.Home: SelectScope(UsageScope.Day); break;
                case Keys.End: SelectScope(UsageScope.Session); break;
                default: return;
            }
            e.Handled = true;
        }

        private int Hit(int x) { return Math.Max(0, Math.Min(3, 4 * Math.Max(0, x - 4) / Math.Max(1, Width - 8))); }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left) { Focus(); SelectScope((UsageScope)Hit(e.X)); }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int position = Hit(e.X);
            if (position != hovered) { hovered = position; Invalidate(); }
        }

        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hovered = -1; Invalidate(); }
        protected override void OnGotFocus(EventArgs e) { base.OnGotFocus(e); Invalidate(); }
        protected override void OnLostFocus(EventArgs e) { base.OnLostFocus(e); Invalidate(); }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var graphics = e.Graphics;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var rail = new RectangleF(0.5f, 0.5f, Width - 1f, Height - 1f);
            DashboardDrawing.Box(graphics, rail, 12, Style.Panel, Focused ? Style.Muted : Style.Border);
            float segment = (Width - 8f) / 4;
            var hoveredBounds = new RectangleF(4 + hovered * segment, 4, segment, Height - 8);
            if (hovered >= 0 && hovered != selected)
                DashboardDrawing.Box(graphics, hoveredBounds, 8, Style.Raised, Color.Empty);

            double progress = timer.Enabled ? Ease(Math.Min(1, clock.Elapsed.TotalMilliseconds / DurationMs)) : 1;
            float flip = (float)Math.Abs(Math.Cos(progress * Math.PI));
            float position = (float)(from + (selected - from) * progress);
            float center = 4 + (position + 0.5f) * segment;
            float width = segment * (0.12f + 0.88f * flip) - 2;
            float lift = (float)Math.Sin(progress * Math.PI);
            var leaf = new RectangleF(center - width / 2, 4 - lift, width, Height - 8 + 2 * lift);
            DashboardDrawing.Box(graphics, leaf, Math.Min(8, width / 2), Style.Raised, Style.Border);
            for (int index = 0; index < Labels.Length; index++)
            {
                var text = new Rectangle((int)(4 + index * segment), 0, (int)segment, Height);
                TextRenderer.DrawText(graphics, Labels[index], Style.Emphasis, text,
                    index == selected ? Style.Text : Style.Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine);
            }
        }

        private static double Ease(double progress)
        {
            // The Leaf Tabs sample uses cubic-bezier(.45,.05,.25,1).
            double low = 0, high = 1;
            for (int step = 0; step < 10; step++)
            {
                double parameter = (low + high) / 2;
                if (Bezier(parameter, .45, .25) < progress) low = parameter;
                else high = parameter;
            }
            return Bezier((low + high) / 2, .05, 1);
        }

        private static double Bezier(double t, double a, double b)
        {
            double rest = 1 - t;
            return 3 * rest * rest * t * a + 3 * rest * t * t * b + t * t * t;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) timer.Dispose();
            base.Dispose(disposing);
        }
    }

    internal sealed class MetricCard : Control
    {
        private static readonly Font Number = new Font("Consolas", 22f, FontStyle.Bold);
        private readonly string label;
        private readonly ToolTip toolTip = new ToolTip();
        private string value = "—", subtitle = "";

        public MetricCard(string label)
        {
            this.label = label;
            DoubleBuffered = true;
            ResizeRedraw = true;
            BackColor = Style.Background;
            AccessibleName = label;
            Dock = DockStyle.Fill;
        }

        public void SetValue(string main, string detail, string exact)
        {
            if (main == value && detail == subtitle && toolTip.GetToolTip(this) == exact) return;
            value = main;
            subtitle = detail;
            AccessibleName = label + " " + exact + " " + detail;
            toolTip.SetToolTip(this, exact);
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var graphics = e.Graphics;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            DashboardDrawing.Box(graphics, new RectangleF(.5f, .5f, Width - 1, Height - 1), 13, Style.Panel, Style.Border);
            int y = Math.Max(8, (Height - 71) / 2);
            var flags = TextFormatFlags.Left | TextFormatFlags.VerticalCenter | TextFormatFlags.SingleLine |
                TextFormatFlags.NoPadding | TextFormatFlags.EndEllipsis;
            TextRenderer.DrawText(graphics, label, Style.Emphasis, new Rectangle(15, y, Width - 30, 18), Style.Muted, flags);
            TextRenderer.DrawText(graphics, value, Number, new Rectangle(15, y + 17, Width - 30, 35), Style.Text, flags);
            TextRenderer.DrawText(graphics, subtitle, Style.Body, new Rectangle(15, y + 52, Width - 30, 19), Style.Muted, flags);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) toolTip.Dispose();
            base.Dispose(disposing);
        }
    }

    internal sealed class UsageChart : Control
    {
        private DailyUsage[] points = new DailyUsage[0];
        private UsageScope scope;
        private DateTime? selected;
        private int hovered = -1;
        private readonly ToolTip toolTip = new ToolTip();
        public event Action<DateTime> PeriodSelected;

        public UsageChart()
        {
            DoubleBuffered = true;
            ResizeRedraw = true;
            BackColor = Style.Background;
            AccessibleName = "最近用量趋势";
        }

        public void SetData(DailyUsage[] values, UsageScope interval, DateTime? current)
        {
            if (current == selected && interval == scope && points.SequenceEqual(values)) return;
            points = values;
            scope = interval;
            selected = current;
            hovered = -1;
            toolTip.SetToolTip(this, "");
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            var graphics = e.Graphics;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            DashboardDrawing.Box(graphics, new RectangleF(.5f, .5f, Width - 1, Height - 1), 13, Style.Panel, Style.Border);
            TextRenderer.DrawText(graphics, "最近用量趋势", Style.Emphasis, new Point(14, 11), Style.Text);
            if (points.Length == 0 || Width <= 34) return;
            long peak = points.Max(p => p.Usage.Total);
            if (peak > 0)
                TextRenderer.DrawText(graphics, "峰值 " + Style.Count(peak) + " tok", Style.Body,
                    new Rectangle(Width / 2, 9, Width / 2 - 14, 20), Style.Muted,
                    TextFormatFlags.Right | TextFormatFlags.VerticalCenter);
            int baseline = Height - 26;
            using (var line = new Pen(Style.Border)) graphics.DrawLine(line, 14, baseline, Width - 14, baseline);
            float pitch = (Width - 32f) / points.Length;
            for (int i = 0; i < points.Length; i++)
            {
                var point = points[i];
                float x = 16 + pitch * (i + .5f);
                float barWidth = Math.Min(pitch * .55f, 65);
                float barHeight = Math.Max(2, (baseline - 35) * (float)((double)point.Usage.Total / Math.Max(peak, 1)));
                Color fill = point.Date == selected ? Style.Blue : point.Usage.Total == peak ? Style.Text
                    : i == hovered ? Style.Muted : Color.FromArgb(85, 85, 91);
                if (point.Usage.Total == 0) fill = Style.Border;
                DashboardDrawing.Box(graphics, new RectangleF(x - barWidth / 2, baseline - barHeight, barWidth, barHeight),
                    Math.Min(4, barHeight / 2), fill, Color.Empty);
                string label = point.Date.ToString(scope == UsageScope.Month ? "yyyy-MM" : "MM-dd");
                TextRenderer.DrawText(graphics, label, Style.Body,
                    new Rectangle((int)(x - pitch / 2), baseline + 3, (int)pitch, 18), Style.Muted,
                    TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
            }
        }

        private int Hit(Point point)
        {
            if (points.Length == 0 || Width <= 32 || point.X < 16 || point.X >= Width - 16 || point.Y < 30) return -1;
            return (point.X - 16) * points.Length / (Width - 32);
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            int index = Hit(e.Location);
            if (index == hovered) return;
            hovered = index;
            Cursor = index < 0 ? Cursors.Default : Cursors.Hand;
            if (index < 0) toolTip.SetToolTip(this, "");
            else
            {
                var point = points[index];
                toolTip.SetToolTip(this, UsagePeriods.Label(point.Date, scope) + Environment.NewLine +
                    (point.Usage.Total == 0 ? "无本机用量记录" : point.Usage.Total.ToString("N0") + " tok"));
            }
            Invalidate();
        }

        protected override void OnMouseLeave(EventArgs e)
        {
            base.OnMouseLeave(e);
            hovered = -1;
            toolTip.SetToolTip(this, "");
            Invalidate();
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            int index = Hit(e.Location);
            if (index >= 0 && e.Button == MouseButtons.Left && PeriodSelected != null) PeriodSelected(points[index].Date);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) toolTip.Dispose();
            base.Dispose(disposing);
        }
    }

    internal static class DashboardDrawing
    {
        public static void Box(Graphics graphics, RectangleF bounds, float radius, Color fill, Color border)
        {
            if (bounds.Width <= 0 || bounds.Height <= 0) return;
            float size = Math.Min(2 * radius, Math.Min(bounds.Height, bounds.Width));
            using (var path = new GraphicsPath())
            using (var brush = new SolidBrush(fill))
            {
                path.AddArc(bounds.Left, bounds.Top, size, size, 180, 90);
                path.AddArc(bounds.Right - size, bounds.Top, size, size, 270, 90);
                path.AddArc(bounds.Right - size, bounds.Bottom - size, size, size, 0, 90);
                path.AddArc(bounds.Left, bounds.Bottom - size, size, size, 90, 90);
                path.CloseFigure();
                graphics.FillPath(brush, path);
                if (!border.IsEmpty)
                    using (var pen = new Pen(border)) graphics.DrawPath(pen, path);
            }
        }
    }
}
