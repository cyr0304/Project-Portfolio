using System;
using System.Data;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace CodexTokenMeter
{
    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            bool first;
            bool openDetails = args.Contains("--details", StringComparer.OrdinalIgnoreCase);
            bool automatic = args.Contains("--codex-startup", StringComparer.OrdinalIgnoreCase);
            using (var instance = new Mutex(true, @"Local\CodexTokenMeter.v1", out first))
            {
                if (!first)
                {
                    if (!automatic)
                        NativeMethods.PostMessage(new IntPtr(0xffff), NativeMethods.ShowMeter,
                            openDetails ? new IntPtr(1) : IntPtr.Zero, IntPtr.Zero);
                    return;
                }
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                string root = Environment.GetEnvironmentVariable("CODEX_HOME");
                if (String.IsNullOrWhiteSpace(root))
                    root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".codex");
                Application.Run(new MeterApplication(new UsageMonitor(root), openDetails));
                instance.ReleaseMutex();
            }
        }
    }

    internal static class NativeMethods
    {
        public static readonly int ShowMeter = RegisterWindowMessage("CodexTokenMeter.Show.v1");
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int RegisterWindowMessage(string name);
        [DllImport("user32.dll")]
        public static extern bool PostMessage(IntPtr handle, int message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")]
        public static extern bool DestroyIcon(IntPtr icon);
    }

    internal static class Style
    {
        // Surface and text colors from the UI Moments dark theme.
        public static readonly Color Panel = Color.FromArgb(22, 22, 24);
        public static readonly Color Raised = Color.FromArgb(35, 35, 38);
        public static readonly Color Background = Color.FromArgb(11, 11, 12);
        public static readonly Color Border = Color.FromArgb(41, 41, 44);
        public static readonly Color Text = Color.FromArgb(250, 250, 250);
        public static readonly Color Muted = Color.FromArgb(173, 173, 181);
        public static readonly Color Blue = Color.FromArgb(166, 195, 242);
        public static readonly Color Green = Color.FromArgb(169, 218, 187);
        public static readonly Font Body = new Font("Microsoft YaHei UI", 9f);
        public static readonly Font Emphasis = new Font("Microsoft YaHei UI", 9f, FontStyle.Bold);

        public static string Count(double value)
        {
            if (value >= 1000000000) return (value / 1000000000).ToString("0.##", CultureInfo.InvariantCulture) + "B";
            if (value >= 1000000) return (value / 1000000).ToString("0.##", CultureInfo.InvariantCulture) + "M";
            if (value >= 1000) return (value / 1000).ToString("0.##", CultureInfo.InvariantCulture) + "K";
            return value.ToString("0", CultureInfo.InvariantCulture);
        }

        public static string Cache(Tokens tokens)
        {
            return tokens.Input == 0 ? "—" : ((double)tokens.Cached / tokens.Input).ToString("P0", CultureInfo.InvariantCulture).Replace(" ", "");
        }

        public static string Rate(Tokens tokens)
        {
            double rate = UsageMonitor.OutputRate(tokens);
            return rate < 1000 ? rate.ToString("0.##", CultureInfo.InvariantCulture) : Count(rate);
        }

        public static string Usd(decimal dollars)
        {
            if (dollars > 0 && dollars < 0.01m) return "<$0.01";
            return "$" + dollars.ToString("N2", CultureInfo.InvariantCulture);
        }

        public static string UsdEstimate(ApiCost cost, long tokens)
        {
            if (cost.UnpricedTokens > 0 && cost.UnpricedTokens == tokens) return "—";
            return Usd(cost.Dollars) + (cost.UnpricedTokens > 0 ? "*" : "");
        }
    }

    internal sealed class MeterApplication : ApplicationContext
    {
        private readonly UsageMonitor monitor;
        private readonly MeterBar bar;
        private readonly NotifyIcon tray;
        private readonly Icon icon;
        private readonly ContextMenuStrip menu;
        private readonly ToolStripMenuItem toggle;
        private readonly System.Windows.Forms.Timer timer;
        private readonly string settingsPath = Path.Combine(Environment.GetFolderPath(
            Environment.SpecialFolder.LocalApplicationData), "CodexTokenMeter", "window.txt");
        private UsageSnapshot snapshot;
        private Details details;
        private bool scanning;

        public MeterApplication(UsageMonitor monitor, bool openDetails)
        {
            this.monitor = monitor;
            icon = CreateIcon();
            menu = new ContextMenuStrip { Font = Style.Body };
            menu.Items.Add("每日历史", null, delegate { OpenDetails(); });
            menu.Items.Add("周消耗量", null, delegate { OpenDetails(UsageScope.Week); });
            menu.Items.Add("月消耗量", null, delegate { OpenDetails(UsageScope.Month); });
            menu.Items.Add("会话用量", null, delegate { OpenDetails(UsageScope.Session); });
            toggle = new ToolStripMenuItem("隐藏状态条", null, delegate { SetBarVisible(!bar.Visible); });
            menu.Items.Add(toggle);
            menu.Items.Add("状态条移回任务栏上方", null, delegate { bar.DockAboveTaskbar(); SetBarVisible(true); });
            menu.Items.Add("API 估算口径", null, delegate { ShowPricing(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, delegate { ExitThread(); });
            bar = new MeterBar { ContextMenuStrip = menu, Icon = icon };
            bar.ActivatedByClick += delegate { OpenDetails(); };
            bar.ReopenRequested += delegate { SetBarVisible(true); };
            bar.PositionChangedByDrag += delegate { SaveSettings(); };
            bar.DockAboveTaskbar();
            bool startVisible = RestoreSettings();
            var handle = bar.Handle;
            if (startVisible) bar.Show();
            toggle.Text = startVisible ? "隐藏状态条" : "显示状态条";
            tray = new NotifyIcon { Icon = icon, Visible = true, ContextMenuStrip = menu, Text = "Codex Token · 正在读取" };
            tray.MouseClick += delegate(object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) OpenDetails(); };
            timer = new System.Windows.Forms.Timer { Interval = 1000 };
            timer.Tick += async delegate { await Refresh(); };
            timer.Start();
            if (openDetails) OpenDetails();
        }

        private async Task Refresh()
        {
            if (scanning) return;
            scanning = true;
            try
            {
                snapshot = await Task.Run(() => monitor.Scan(DateTimeOffset.Now));
                Present();
            }
            catch (Exception)
            {
                snapshot = new UsageSnapshot { ReadIssues = 1 };
                Present();
            }
            finally { scanning = false; }
        }

        private void Present()
        {
            if (bar.IsDisposed) return;
            bar.SetSnapshot(snapshot);
            tray.Text = snapshot.Sessions.Length > 0
                ? "Codex · 今日 " + Style.Count(snapshot.Today.Total) + " tok · API " +
                    Style.UsdEstimate(snapshot.TodayCost, snapshot.Today.Total)
                : "Codex Token · " + StatusText(snapshot);
            if (details != null && !details.IsDisposed) details.SetSnapshot(snapshot);
        }

        internal static string StatusText(UsageSnapshot snapshot)
        {
            if (snapshot == null) return "正在读取本机日志…";
            if (snapshot.ReadIssues > 0) return "部分日志读取失败";
            if (!snapshot.SourceExists) return "等待本机 Codex 日志";
            if (snapshot.Sessions.Length == 0) return "等待 Codex 上报用量";
            return "";
        }

        private void OpenDetails(UsageScope scope = UsageScope.Day)
        {
            if (details == null || details.IsDisposed) details = new Details { Icon = icon };
            details.SetSnapshot(snapshot);
            details.SelectScope(scope);
            details.Show();
            if (details.WindowState == FormWindowState.Minimized) details.WindowState = FormWindowState.Normal;
            details.Activate();
        }

        private static void ShowPricing()
        {
            MessageBox.Show(
                "按 OpenAI Standard 全球 API 标价估算本机日志中的模型 token 用量。价目核对日期 " + ApiPricing.CheckedOn + "。\n\n" +
                "按每次请求分别计算普通输入、缓存命中、缓存写入和输出。已记录的缓存写入按 30 分钟默认计价。输入超过 272,000 token 时按模型的长上下文费率计算。\n\n" +
                "估算金额与 Codex 账单及订阅额度独立。估算范围为日志中的模型 token。* 表示金额只覆盖部分可计价 token，— 表示没有可计价数据。",
                "Codex · API 估算口径", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        private void SetBarVisible(bool visible)
        {
            if (visible)
            {
                bar.ConstrainPosition();
                bar.Show();
            }
            else bar.Hide();
            toggle.Text = visible ? "隐藏状态条" : "显示状态条";
            SaveSettings();
        }

        private void SaveSettings()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(settingsPath));
                File.WriteAllLines(settingsPath, new[] { bar.Left.ToString(CultureInfo.InvariantCulture),
                    bar.Top.ToString(CultureInfo.InvariantCulture), bar.Visible ? "1" : "0" });
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        private bool RestoreSettings()
        {
            try
            {
                if (!File.Exists(settingsPath)) return true;
                string[] lines = File.ReadAllLines(settingsPath);
                int x, y;
                if (lines.Length == 3 && Int32.TryParse(lines[0], NumberStyles.Integer, CultureInfo.InvariantCulture, out x) &&
                    Int32.TryParse(lines[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out y))
                {
                    bar.Location = new Point(x, y);
                    bar.ConstrainPosition();
                    return lines[2] != "0";
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            return true;
        }

        protected override void ExitThreadCore()
        {
            timer.Stop();
            timer.Dispose();
            tray.Dispose();
            if (details != null) details.Dispose();
            bar.Dispose();
            menu.Dispose();
            icon.Dispose();
            base.ExitThreadCore();
        }

        private static Icon CreateIcon()
        {
            using (var image = new Bitmap(32, 32))
            using (Graphics graphics = Graphics.FromImage(image))
            using (var background = new SolidBrush(Color.FromArgb(46, 71, 126)))
            using (var pen = new Pen(Color.FromArgb(224, 236, 255), 2.7f))
            {
                graphics.SmoothingMode = SmoothingMode.AntiAlias;
                graphics.FillEllipse(background, 1, 1, 30, 30);
                pen.StartCap = pen.EndCap = LineCap.Round;
                graphics.DrawArc(pen, 7, 8, 18, 18, 156, 228);
                graphics.DrawLine(pen, 16, 17, 21, 12);
                graphics.FillEllipse(Brushes.White, 14, 15, 4, 4);
                IntPtr handle = image.GetHicon();
                try
                {
                    using (Icon original = Icon.FromHandle(handle)) return (Icon)original.Clone();
                }
                finally { NativeMethods.DestroyIcon(handle); }
            }
        }
    }

    internal sealed class MeterBar : Form
    {
        private readonly float scale;
        private Point down, origin;
        private bool dragging;
        private UsageSnapshot snapshot;
        public event EventHandler ActivatedByClick, ReopenRequested, PositionChangedByDrag;

        public MeterBar()
        {
            Text = "Codex Token";
            BackColor = Style.Panel;
            FormBorderStyle = FormBorderStyle.None;
            AutoScaleMode = AutoScaleMode.None;
            StartPosition = FormStartPosition.Manual;
            ShowInTaskbar = false;
            TopMost = true;
            DoubleBuffered = true;
            using (Graphics graphics = Graphics.FromHwnd(IntPtr.Zero)) scale = graphics.DpiX / 96f;
            ClientSize = new Size(Px(585), Px(38));
            using (GraphicsPath path = Outline(new Rectangle(0, 0, Width, Height), Px(10)))
                Region = new Region(path);
        }

        private int Px(int value) { return (int)Math.Round(value * scale); }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                var parameters = base.CreateParams;
                parameters.ExStyle |= 0x08000080; // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
                return parameters;
            }
        }

        protected override void WndProc(ref Message message)
        {
            if (message.Msg == NativeMethods.ShowMeter)
            {
                EventHandler action = message.WParam == new IntPtr(1) ? ActivatedByClick : ReopenRequested;
                if (action != null) action(this, EventArgs.Empty);
            }
            base.WndProc(ref message);
        }

        public void SetSnapshot(UsageSnapshot value)
        {
            snapshot = value;
            Invalidate();
        }

        public void DockAboveTaskbar()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            Location = new Point(area.Right - Width - Px(14), area.Bottom - Height - Px(10));
        }

        public void ConstrainPosition()
        {
            var screen = Screen.FromRectangle(Bounds).WorkingArea;
            Location = new Point(Math.Max(screen.Left, Math.Min(Left, screen.Right - Width)),
                Math.Max(screen.Top, Math.Min(Top, screen.Bottom - Height)));
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            down = MousePosition;
            origin = Location;
            dragging = false;
            Capture = true;
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (!Capture || e.Button != MouseButtons.Left) return;
            Point point = MousePosition;
            int dx = point.X - down.X;
            int dy = point.Y - down.Y;
            if (!dragging && Math.Abs(dx) < Px(4) && Math.Abs(dy) < Px(4)) return;
            dragging = true;
            Location = new Point(origin.X + dx, origin.Y + dy);
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (e.Button != MouseButtons.Left) return;
            Capture = false;
            if (dragging)
            {
                ConstrainPosition();
                if (PositionChangedByDrag != null) PositionChangedByDrag(this, EventArgs.Empty);
            }
            else if (ActivatedByClick != null) ActivatedByClick(this, EventArgs.Empty);
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics graphics = e.Graphics;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (GraphicsPath path = Outline(new Rectangle(0, 0, Width - 1, Height - 1), Px(10)))
            using (var pen = new Pen(Style.Border))
                graphics.DrawPath(pen, path);

            bool available = snapshot != null && snapshot.Sessions.Length > 0;
            Color dot = !available || snapshot.ReadIssues > 0 ? Style.Muted
                : snapshot.Recent.Output > 0 ? Style.Green : Style.Blue;
            using (var brush = new SolidBrush(dot))
                graphics.FillEllipse(brush, Px(12), Px(16), Px(6), Px(6));
            DrawText(graphics, "Codex", 25, 53, Style.Text, Style.Emphasis);
            Divider(graphics, 79);
            if (available)
            {
                DrawText(graphics, "30秒输出", 89, 56, Style.Muted, Style.Body);
                DrawText(graphics, Style.Rate(snapshot.Recent) + " tok/s", 146, 68, Style.Blue, Style.Emphasis);
                Divider(graphics, 216);
                DrawText(graphics, "今日", 228, 30, Style.Muted, Style.Body);
                DrawText(graphics, Style.Count(snapshot.Today.Total) + " tok", 261, 83, Style.Text, Style.Emphasis);
                Divider(graphics, 344);
                DrawText(graphics, "缓存 " + Style.Cache(snapshot.Today), 356, 84, Style.Muted, Style.Body);
                Divider(graphics, 435);
                DrawText(graphics, "API " + Style.UsdEstimate(snapshot.TodayCost, snapshot.Today.Total),
                    447, 105, Style.Green, Style.Emphasis);
            }
            else DrawText(graphics, MeterApplication.StatusText(snapshot), 92, 342, Style.Muted, Style.Body);

            using (var arrow = new Pen(Style.Muted, Px(1)))
                graphics.DrawLines(arrow, new[] { new Point(Px(562), Px(14)), new Point(Px(567), Px(19)), new Point(Px(562), Px(24)) });
        }

        private void DrawText(Graphics graphics, string value, int left, int width, Color color, Font font)
        {
            TextRenderer.DrawText(graphics, value, font, new Rectangle(Px(left), 0, Px(width), Height), color,
                TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter | TextFormatFlags.EndEllipsis);
        }

        private void Divider(Graphics graphics, int x)
        {
            using (var pen = new Pen(Style.Border))
                graphics.DrawLine(pen, Px(x), Px(10), Px(x), Px(28));
        }

        private static GraphicsPath Outline(Rectangle bounds, int radius)
        {
            int d = radius * 2;
            var path = new GraphicsPath();
            path.AddArc(bounds.Left, bounds.Top, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Top, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.Left, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    internal sealed class Details : Form
    {
        private readonly DataTable data = new DataTable();
        private readonly DataTable daily = new DataTable();
        private readonly DataTable daySessions = new DataTable();
        private readonly DataGridView history;
        private readonly DataGridView sessions;
        private readonly DataGridView records;
        private readonly TableLayoutPanel historyLayout;
        private readonly Label dayTitle;
        private readonly Label periodHint;
        private readonly Panel historyPane;
        private readonly UsageNavigation navigation = new UsageNavigation();
        private readonly UsageChart chart = new UsageChart();
        private readonly MetricCard todayCard = new MetricCard("今日消耗量");
        private readonly MetricCard weekCard = new MetricCard("本周消耗量");
        private readonly MetricCard monthCard = new MetricCard("本月消耗量");
        private readonly MetricCard speedCard = new MetricCard("近 30 秒输出") { Name = "OutputSpeedCard" };
        private readonly Label historicalTokens;
        private readonly Label historicalUsd;
        private readonly Label footer;
        private string sessionFooter, dailyFooter;
        private UsageSnapshot currentSnapshot;
        private DailyUsage[] chartPoints = new DailyUsage[0];
        private DateTime? shownPeriod;
        private UsageScope shownScope;
        private bool updatingHistory;

        public Details()
        {
            Text = "Codex · 每日历史";
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;
            Font = Style.Body;
            ClientSize = new Size(1140, 748);
            MinimumSize = new Size(865, 560);
            BackColor = Style.Background;
            ForeColor = Style.Text;
            Padding = new Padding(24, 14, 24, 7);

            var heading = new Label { Dock = DockStyle.Top, Height = 49, Text = "Codex 用量",
                TextAlign = ContentAlignment.MiddleLeft, ForeColor = Style.Text,
                Font = new Font("Microsoft YaHei UI", 18f, FontStyle.Bold) };
            footer = new Label { Dock = DockStyle.Bottom, Height = 33, TextAlign = ContentAlignment.MiddleLeft,
                ForeColor = Style.Muted, AutoEllipsis = true };
            var totalsBar = new TableLayoutPanel { Name = "HistoricalTotals", Dock = DockStyle.Bottom, Height = 42,
                ColumnCount = 2, RowCount = 1, BackColor = Style.Panel, Padding = new Padding(11, 0, 11, 0) };
            totalsBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 51));
            totalsBar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 49));
            historicalTokens = new Label { Name = "HistoricalTokens", Dock = DockStyle.Fill, Text = "历史总消耗  —",
                TextAlign = ContentAlignment.MiddleLeft, ForeColor = Style.Text, Font = Style.Emphasis, AutoEllipsis = true };
            historicalUsd = new Label { Name = "HistoricalUsd", Dock = DockStyle.Fill, Text = "API 估算  —",
                TextAlign = ContentAlignment.MiddleRight, ForeColor = Style.Green, Font = Style.Emphasis, AutoEllipsis = true };
            totalsBar.Controls.Add(historicalTokens, 0, 0);
            totalsBar.Controls.Add(historicalUsd, 1, 0);

            sessions = CreateGrid();
            sessions.Name = "SessionHistory";
            data.PrimaryKey = new[] { data.Columns.Add("Id", typeof(string)) };
            AddColumn(sessions, data, "Name", "会话", typeof(string), 150, null, true);
            AddColumn(sessions, data, "Lifetime", "累计 tok", typeof(long), 124, "N0");
            AddColumn(sessions, data, "Today", "今日 tok", typeof(long), 124, "N0");
            AddColumn(sessions, data, "LifetimeUsd", "累计 USD", typeof(decimal), 110, null, false, "LifetimeUnpriced");
            AddColumn(sessions, data, "TodayUsd", "今日 USD", typeof(decimal), 110, null, false, "TodayUnpriced");
            AddColumn(sessions, data, "Speed", "30 秒输出 tok/s", typeof(double), 135, "0.##");
            AddColumn(sessions, data, "Cache", "缓存命中", typeof(double), 104, "P0");
            AddColumn(sessions, data, "Updated", "最近上报", typeof(DateTime), 146, "MM-dd HH:mm:ss");
            data.Columns.Add("LifetimeUnpriced", typeof(long));
            data.Columns.Add("TodayUnpriced", typeof(long));
            BindGrid(sessions, data, "Updated");

            history = CreateGrid();
            history.Name = "DailyHistory";
            AddColumn(history, daily, "Date", "日期", typeof(DateTime), 145, "yyyy-MM-dd", true);
            daily.PrimaryKey = new[] { daily.Columns["Date"] };
            AddUsageColumns(history, daily);
            AddColumn(history, daily, "DailyAverage", "日均输出 tok/s", typeof(double), 132, "0.##");
            history.Columns["DailyAverage"].ToolTipText = "已结束轮次的输出 token 除以轮次总耗时（含工具等待）";
            foreach (DataGridViewColumn column in history.Columns)
            {
                int preferredWidth = column.Width;
                column.AutoSizeMode = DataGridViewAutoSizeColumnMode.Fill;
                column.FillWeight = preferredWidth;
                column.MinimumWidth = Math.Min(preferredWidth, 106);
            }
            BindGrid(history, daily, "Date");
            history.CellFormatting += delegate(object sender, DataGridViewCellFormattingEventArgs e)
            {
                if (e.ColumnIndex == 0 && e.Value is DateTime)
                {
                    e.Value = UsagePeriods.Label((DateTime)e.Value, navigation.Scope);
                    e.FormattingApplied = true;
                }
            };

            records = CreateGrid();
            records.Name = "DailySessions";
            daySessions.PrimaryKey = new[] { daySessions.Columns.Add("Id", typeof(string)) };
            AddColumn(records, daySessions, "Name", "所选时段会话", typeof(string), 145, null, true);
            AddUsageColumns(records, daySessions);
            BindGrid(records, daySessions, "Total");
            dayTitle = new Label { Dock = DockStyle.Top, Height = 31,
                ForeColor = Style.Text, Font = Style.Emphasis, TextAlign = ContentAlignment.MiddleLeft, Padding = new Padding(8, 0, 0, 0) };
            var detailPane = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty };
            detailPane.Controls.Add(records);
            detailPane.Controls.Add(dayTitle);
            historyLayout = new TableLayoutPanel { Dock = DockStyle.Fill, RowCount = 2, ColumnCount = 1,
                Padding = new Padding(0, 9, 0, 0) };
            historyLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 55));
            historyLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 45));
            history.Margin = new Padding(0, 0, 0, 7);
            historyLayout.Controls.Add(history, 0, 0);
            historyLayout.Controls.Add(detailPane, 0, 1);
            history.CurrentCellChanged += delegate { if (!updatingHistory) ShowSelectedDay(); };
            chart.Dock = DockStyle.Top;
            chart.Height = 120;
            chart.PeriodSelected += SelectPeriod;
            historyPane = new Panel { Dock = DockStyle.Fill };
            historyPane.Controls.Add(historyLayout);
            historyPane.Controls.Add(chart);
            var content = new Panel { Dock = DockStyle.Fill };
            content.Controls.Add(sessions);
            content.Controls.Add(historyPane);
            sessions.Visible = false;

            var cards = new TableLayoutPanel { Dock = DockStyle.Top, Height = 100, RowCount = 1, ColumnCount = 4 };
            var metrics = new[] { todayCard, weekCard, monthCard, speedCard };
            for (int index = 0; index < metrics.Length; index++)
            {
                cards.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 25));
                metrics[index].Margin = new Padding(0, 0, index == metrics.Length - 1 ? 0 : 9, 0);
                cards.Controls.Add(metrics[index], index, 0);
            }
            var navigationRow = new Panel { Dock = DockStyle.Top, Height = 63, Padding = new Padding(0, 13, 0, 10) };
            navigation.Dock = DockStyle.Left;
            navigation.Width = 384;
            periodHint = new Label { Dock = DockStyle.Fill, ForeColor = Style.Muted, Text = "本地日期",
                TextAlign = ContentAlignment.MiddleRight, AutoEllipsis = true };
            navigationRow.Controls.Add(periodHint);
            navigationRow.Controls.Add(navigation);
            navigation.ScopeChanged += delegate { ChangeScope(); };
            Controls.Add(content);
            Controls.Add(totalsBar);
            Controls.Add(footer);
            Controls.Add(navigationRow);
            Controls.Add(cards);
            Controls.Add(heading);
        }

        public void SelectScope(UsageScope scope) { navigation.SelectScope(scope); }

        private void ChangeScope()
        {
            UsageScope scope = navigation.Scope;
            string title = scope == UsageScope.Session ? "会话用量" : scope == UsageScope.Week ? "周消耗量" :
                scope == UsageScope.Month ? "月消耗量" : "每日历史";
            Text = "Codex · " + title;
            periodHint.Text = scope == UsageScope.Week ? "周一至周日 · 本地时间" :
                scope == UsageScope.Month ? "自然月 · 本地时间" : scope == UsageScope.Session ? "" : "本地日期";
            historyPane.Visible = scope != UsageScope.Session;
            sessions.Visible = scope == UsageScope.Session;
            UpdateFooter();
            if (scope != UsageScope.Session)
            {
                history.Columns["Date"].HeaderText = scope == UsageScope.Day ? "日期" : scope == UsageScope.Week ? "周区间" : "月份";
                history.Columns["DailyAverage"].Visible = scope == UsageScope.Day;
                if (currentSnapshot != null) UpdateHistory(currentSnapshot.Days, true);
                history.Invalidate();
            }
        }

        private static DataGridView CreateGrid()
        {
            var grid = new DataGridView
            {
                Dock = DockStyle.Fill, ReadOnly = true, RowHeadersVisible = false, AllowUserToAddRows = false,
                AllowUserToDeleteRows = false, AllowUserToResizeRows = false, MultiSelect = false,
                AutoGenerateColumns = false, SelectionMode = DataGridViewSelectionMode.FullRowSelect,
                BackgroundColor = Style.Background, BorderStyle = BorderStyle.None, GridColor = Style.Border,
                CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal, ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.Single,
                EnableHeadersVisualStyles = false, ColumnHeadersHeight = 34
            };
            grid.DefaultCellStyle = new DataGridViewCellStyle { BackColor = Style.Background, ForeColor = Style.Text,
                SelectionBackColor = Color.FromArgb(53, 53, 59), SelectionForeColor = Style.Text,
                Padding = new Padding(7, 0, 7, 0), NullValue = "—" };
            grid.AlternatingRowsDefaultCellStyle.BackColor = Style.Panel;
            grid.ColumnHeadersDefaultCellStyle = new DataGridViewCellStyle { BackColor = Style.Panel, ForeColor = Style.Muted,
                SelectionBackColor = Style.Panel, SelectionForeColor = Style.Text, Font = Style.Emphasis,
                Padding = new Padding(7, 0, 4, 0) };
            grid.RowTemplate.Height = 33;
            return grid;
        }

        private static void BindGrid(DataGridView grid, DataTable table, string sortColumn)
        {
            table.DefaultView.Sort = sortColumn + " DESC";
            grid.DataSource = table.DefaultView;
            grid.Columns[sortColumn].HeaderCell.SortGlyphDirection = SortOrder.Descending;
            grid.CellFormatting += delegate(object sender, DataGridViewCellFormattingEventArgs e)
            {
                if (e.RowIndex < 0 || e.ColumnIndex < 0 || !(e.Value is decimal)) return;
                string unpricedColumn = grid.Columns[e.ColumnIndex].Tag as string;
                var row = grid.Rows[e.RowIndex].DataBoundItem as DataRowView;
                if (row == null || unpricedColumn == null) return;
                long unpriced = (long)row[unpricedColumn];
                e.Value = Style.Usd((decimal)e.Value) + (unpriced > 0 ? "*" : "");
                e.FormattingApplied = true;
            };
            grid.CellToolTipTextNeeded += delegate(object sender, DataGridViewCellToolTipTextNeededEventArgs e)
            {
                if (e.RowIndex < 0 || e.ColumnIndex < 0) return;
                var row = grid.Rows[e.RowIndex].DataBoundItem as DataRowView;
                if (row == null) return;
                var column = grid.Columns[e.ColumnIndex];
                if (column.Name == "Name") e.ToolTipText = row["Name"] + Environment.NewLine + row["Id"];
                string unpricedColumn = column.Tag as string;
                if (unpricedColumn == null) return;
                long unpriced = (long)row[unpricedColumn];
                e.ToolTipText = "OpenAI Standard API 估算" +
                    (unpriced > 0 ? Environment.NewLine + unpriced.ToString("N0") + " tok 未计价" : "");
            };
        }

        public void SetSnapshot(UsageSnapshot snapshot)
        {
            currentSnapshot = snapshot;
            string status = MeterApplication.StatusText(snapshot);
            if (snapshot == null)
            {
                sessionFooter = dailyFooter = status;
                UpdateFooter();
                return;
            }
            string pricing = (String.IsNullOrEmpty(status) ? "" : status + "  ·  ") +
                "OpenAI Standard API 估算  ·  价目 " + ApiPricing.CheckedOn;
            sessionFooter = pricing + "  ·  " + snapshot.Sessions.Length + " 个会话" +
                (snapshot.TodayCost.UnpricedTokens > 0 ? "  ·  今日 " + snapshot.TodayCost.UnpricedTokens.ToString("N0") + " tok 未计价" : "") +
                "  ·  * 部分计价";
            dailyFooter = pricing + "  ·  本机 " + snapshot.Days.Length + " 天有用量记录  ·  输入含缓存  ·  * 部分计价";
            UpdateFooter();
            historicalTokens.Text = "历史总消耗  " +
                (snapshot.Sessions.Length > 0 ? snapshot.Lifetime.Total.ToString("N0") + " tok" : "—");
            historicalUsd.Text = "API 估算  " +
                (snapshot.Sessions.Length > 0 ? Style.UsdEstimate(snapshot.LifetimeCost, snapshot.Lifetime.Total) : "—") +
                (snapshot.LifetimeCost.UnpricedTokens > 0
                    ? "  ·  " + snapshot.LifetimeCost.UnpricedTokens.ToString("N0") + " tok 未计价" : "");
            DateTime today = DateTime.Today;
            DailyUsage week = UsagePeriods.Sum(snapshot.Days, UsagePeriods.Start(today, UsageScope.Week), UsageScope.Week);
            DailyUsage month = UsagePeriods.Sum(snapshot.Days, UsagePeriods.Start(today, UsageScope.Month), UsageScope.Month);
            SetTotal(todayCard, snapshot.Today, snapshot.TodayCost);
            SetTotal(weekCard, week.Usage, week.Cost);
            SetTotal(monthCard, month.Usage, month.Cost);
            string average = snapshot.TodayAverageOutputRate.HasValue
                ? snapshot.TodayAverageOutputRate.Value.ToString("0.##", CultureInfo.InvariantCulture) + " tok/s" : "—";
            speedCard.SetValue(Style.Rate(snapshot.Recent) + " tok/s", "今日平均 " + average,
                UsageMonitor.OutputRate(snapshot.Recent).ToString("0.##") + " tok/s（近 30 秒日志上报的平均输出）" +
                Environment.NewLine + "今日平均按已结束轮次计时 · 今日缓存命中 " + Style.Cache(snapshot.Today));
            foreach (var session in snapshot.Sessions)
            {
                object cache = session.Lifetime.Input == 0 ? (object)DBNull.Value : (double)session.Lifetime.Cached / session.Lifetime.Input;
                PutRow(data, new object[] { session.Id, session.Name, session.Lifetime.Total, session.Today.Total,
                    UsdCell(session.LifetimeCost, session.Lifetime.Total), UsdCell(session.TodayCost, session.Today.Total),
                    UsageMonitor.OutputRate(session.Recent), cache, session.Updated.LocalDateTime,
                    session.LifetimeCost.UnpricedTokens, session.TodayCost.UnpricedTokens });
            }
            var active = new System.Collections.Generic.HashSet<string>(snapshot.Sessions.Select(session => session.Id));
            for (int index = data.Rows.Count - 1; index >= 0; index--)
                if (!active.Contains((string)data.Rows[index]["Id"])) data.Rows.RemoveAt(index);

            if (navigation.Scope != UsageScope.Session) UpdateHistory(snapshot.Days);
        }

        private static void SetTotal(MetricCard card, Tokens usage, ApiCost cost)
        {
            card.SetValue(Style.Count(usage.Total) + " tok", "API 估算 " + Style.UsdEstimate(cost, usage.Total),
                usage.Total.ToString("N0") + " tok");
        }

        private void UpdateHistory(DailyUsage[] days, bool resetSelection = false)
        {
            UsageScope scope = navigation.Scope;
            DateTime today = DateTime.Today;
            DateTime first = UsagePeriods.Start(days.Length == 0 ? today : days[days.Length - 1].Date, scope);
            DateTime last = UsagePeriods.Start(days.Length == 0 || today > days[0].Date ? today : days[0].Date, scope);
            DateTime selected = resetSelection ? last : SelectedDate() ?? last;
            var recorded = UsagePeriods.Rollup(days, scope);
            var displayed = new System.Collections.Generic.HashSet<DateTime>();
            var points = new System.Collections.Generic.List<DailyUsage>();
            updatingHistory = true;
            try
            {
                for (DateTime date = first; date <= last; date = UsagePeriods.Next(date, scope))
                {
                    displayed.Add(date);
                    DailyUsage row;
                    if (recorded.TryGetValue(date, out row))
                        PutRow(daily, new object[] { date, row.Usage.Total, row.Usage.Input, row.Usage.Cached, row.Usage.Output,
                            UsdCell(row.Cost, row.Usage.Total), row.Cost.UnpricedTokens,
                            row.AverageOutputRate.HasValue ? (object)row.AverageOutputRate.Value : DBNull.Value });
                    else
                        PutRow(daily, new object[] { date, DBNull.Value, DBNull.Value, DBNull.Value, DBNull.Value, DBNull.Value, 0L, DBNull.Value });
                    row.Date = date;
                    points.Add(row);
                    if (date == last) break;
                }
                for (int index = daily.Rows.Count - 1; index >= 0; index--)
                {
                    DateTime date = (DateTime)daily.Rows[index]["Date"];
                    if (!displayed.Contains(date)) daily.Rows.RemoveAt(index);
                }
                if (selected != SelectedDate()) SelectPeriod(selected);
            }
            finally { updatingHistory = false; }
            int rowCount = Math.Min(displayed.Count, 5);
            historyLayout.RowStyles[0].SizeType = SizeType.Absolute;
            historyLayout.RowStyles[0].Height = Math.Min(historyLayout.Height * .57f,
                history.ColumnHeadersHeight + history.RowTemplate.Height * rowCount + history.Margin.Vertical);
            historyLayout.RowStyles[1].Height = 100;
            int limit = scope == UsageScope.Day ? 12 : 8;
            chartPoints = points.Skip(Math.Max(0, points.Count - limit)).ToArray();
            ShowSelectedDay();
        }

        private void SelectPeriod(DateTime date)
        {
            var row = history.Rows.Cast<DataGridViewRow>().FirstOrDefault(value => (DateTime)value.Cells["Date"].Value == date);
            if (row != null) history.CurrentCell = row.Cells["Date"];
        }

        private DateTime? SelectedDate()
        {
            var row = history.CurrentRow;
            return row == null ? null : row.Cells["Date"].Value as DateTime?;
        }

        private void ShowSelectedDay()
        {
            var date = SelectedDate();
            UsageScope scope = navigation.Scope;
            var active = new System.Collections.Generic.HashSet<string>();
            if (currentSnapshot != null && date.HasValue)
            {
                foreach (SessionUsage session in currentSnapshot.Sessions)
                {
                    DailyUsage day = UsagePeriods.Sum(session.Days, date.Value, scope);
                    if (day.Usage.Total == 0) continue;
                    active.Add(session.Id);
                    PutRow(daySessions, new object[] { session.Id, session.Name, day.Usage.Total, day.Usage.Input,
                        day.Usage.Cached, day.Usage.Output, UsdCell(day.Cost, day.Usage.Total), day.Cost.UnpricedTokens });
                }
            }
            for (int index = daySessions.Rows.Count - 1; index >= 0; index--)
                if (!active.Contains((string)daySessions.Rows[index]["Id"])) daySessions.Rows.RemoveAt(index);
            if ((shownPeriod != date || shownScope != scope) && records.Rows.Count > 0 && records.Visible)
            {
                records.CurrentCell = records.Rows[0].Cells["Name"];
                records.FirstDisplayedScrollingRowIndex = 0;
            }
            shownPeriod = date;
            shownScope = scope;

            dayTitle.Text = date.HasValue
                ? UsagePeriods.Label(date.Value, scope) + "  ·  " + (active.Count == 0 ? "无本机用量记录" : active.Count + " 个会话")
                : "选择时段查看会话用量";
            chart.SetData(chartPoints, scope, date);
        }

        private static void AddUsageColumns(DataGridView grid, DataTable table)
        {
            AddColumn(grid, table, "Total", "总计 tok", typeof(long), 131, "N0");
            AddColumn(grid, table, "Input", "输入 tok", typeof(long), 127, "N0");
            AddColumn(grid, table, "Cached", "缓存输入 tok", typeof(long), 130, "N0");
            AddColumn(grid, table, "Output", "输出 tok", typeof(long), 127, "N0");
            AddColumn(grid, table, "Usd", "API 估算 USD", typeof(decimal), 125, null, false, "Unpriced");
            table.Columns.Add("Unpriced", typeof(long));
        }

        private void UpdateFooter() { footer.Text = navigation.Scope == UsageScope.Session ? sessionFooter : dailyFooter; }

        private static void PutRow(DataTable table, object[] values)
        {
            var row = table.Rows.Find(values[0]);
            if (row == null) table.Rows.Add(values);
            else if (!row.ItemArray.SequenceEqual(values)) row.ItemArray = values;
        }

        private static object UsdCell(ApiCost cost, long total)
        {
            return cost.UnpricedTokens > 0 && cost.UnpricedTokens == total ? (object)DBNull.Value : cost.Dollars;
        }

        private static void AddColumn(DataGridView grid, DataTable table, string key, string label, Type type,
            int width, string format, bool fill = false, string unpricedColumn = null)
        {
            table.Columns.Add(key, type);
            var column = new DataGridViewTextBoxColumn { HeaderText = label, Name = key, DataPropertyName = key,
                AutoSizeMode = fill ? DataGridViewAutoSizeColumnMode.Fill : DataGridViewAutoSizeColumnMode.None,
                Width = width, MinimumWidth = fill ? width : 65, SortMode = DataGridViewColumnSortMode.Automatic,
                Tag = unpricedColumn };
            if (format != null) column.DefaultCellStyle.Format = format;
            if (type == typeof(long) || type == typeof(double) || type == typeof(decimal))
                column.DefaultCellStyle.Alignment = DataGridViewContentAlignment.MiddleRight;
            grid.Columns.Add(column);
        }
    }
}
