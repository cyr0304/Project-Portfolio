using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using CodexTokenMeter;

internal static class Verify
{
    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    private static readonly Encoding Utf8 = new UTF8Encoding(false);
    private const string A = "a1000000-0000-0000-0000-000000000000";
    private const string B = "a2000000-0000-0000-0000-000000000000";

    [STAThread]
    private static void Main(string[] args)
    {
        string root = args[0];
        if (args.Length > 1 && args[1] == "daily-rate")
        {
            VerifyDailyRate(root);
            return;
        }
        if (args.Length > 1 && args[1] == "rate")
        {
            var loaded = new Tokens { Input = 1002072, Cached = 987392, Output = 1045, Total = 1003117 };
            Require(Style.Rate(loaded) == "34.83", "speed uses generated output only");
            var inputOnly = new Tokens { Input = 350000, Cached = 340000, Total = 350000 };
            Require(Style.Rate(inputOnly) == "0", "input-only updates do not show output speed");
            Require(Style.Rate(new Tokens { Output = 1, Total = 1 }) == "0.03", "small output is visible");
            Console.WriteLine("PASS 30-second output speed");
            return;
        }
        if (args.Length > 1 && args[1] == "period")
        {
            var days = new[]
            {
                new DailyUsage { Date = new DateTime(2026, 12, 28), Usage = new Tokens { Total = 100, Cached = 40 }, Cost = new ApiCost { Dollars = 1m } },
                new DailyUsage { Date = new DateTime(2027, 1, 1), Usage = new Tokens { Total = 200, Cached = 70 }, Cost = new ApiCost { Dollars = 2m, UnpricedTokens = 20 } },
                new DailyUsage { Date = new DateTime(2027, 1, 3), Usage = new Tokens { Total = 300 }, Cost = new ApiCost { Dollars = 3m } },
                new DailyUsage { Date = new DateTime(2027, 1, 4), Usage = new Tokens { Total = 400 }, Cost = new ApiCost { Dollars = 4m } }
            };
            var weeks = UsagePeriods.Rollup(days, UsageScope.Week);
            var months = UsagePeriods.Rollup(days, UsageScope.Month);
            Require(weeks.Count == 2 && weeks[new DateTime(2026, 12, 28)].Usage.Total == 600 &&
                weeks[new DateTime(2026, 12, 28)].Cost.UnpricedTokens == 20 &&
                weeks[new DateTime(2027, 1, 4)].Usage.Total == 400, "Monday-to-Sunday weeks across a year boundary");
            Require(months.Count == 2 && months[new DateTime(2027, 1, 1)].Usage.Total == 900 &&
                months[new DateTime(2027, 1, 1)].Cost.Dollars == 9m &&
                months[new DateTime(2027, 1, 1)].Usage.Cached == 70, "calendar months and all usage components");
            Console.WriteLine("PASS week and month aggregation");
            return;
        }
        if (args.Length > 1 && args[1] == "compressed")
        {
            var monitor = new UsageMonitor(root);
            var snapshot = monitor.Scan(DateTimeOffset.Now);
            Require(snapshot.ReadIssues == 0 && snapshot.Days.Length == 2, "compressed archive adds the older day");
            Require(snapshot.Sessions.Length == 2 && snapshot.Days[0].Usage.Total == 60 &&
                snapshot.Days[1].Usage.Total == 100, "duplicate compressed and plain logs contribute once");
            Require(snapshot.Days[1].Usage.Cached == 40 && snapshot.Days[1].Cost.Dollars == 0.000124m,
                "older archived input and price are preserved");
            Require(monitor.Scan(DateTimeOffset.Now).Days[1].Usage.Total == 100, "warm scan does not add archive again");
            Console.WriteLine("PASS compressed archive and duplicate formats");
            return;
        }
        if (args.Length > 1 && args[1] == "actual")
        {
            var timer = Stopwatch.StartNew();
            var monitor = new UsageMonitor(root);
            var snapshot = monitor.Scan(DateTimeOffset.Now);
            Console.WriteLine("sessions={0} today={1} cumulative={2} cache={3} read_issues={4} first_scan_ms={5}",
                snapshot.Sessions.Length, snapshot.Today.Total, snapshot.Sessions.Sum(row => row.Lifetime.Total),
                snapshot.Today.Cached, snapshot.ReadIssues, timer.ElapsedMilliseconds);
            Console.WriteLine("today_usd={0} cumulative_usd={1} unpriced_today={2} unpriced_all={3}",
                snapshot.TodayCost.Dollars, snapshot.Sessions.Sum(row => row.LifetimeCost.Dollars),
                snapshot.TodayCost.UnpricedTokens, snapshot.Sessions.Sum(row => row.LifetimeCost.UnpricedTokens));
            Require(snapshot.Lifetime.Total == snapshot.Days.Sum(row => row.Usage.Total) &&
                snapshot.LifetimeCost.Dollars == snapshot.Days.Sum(row => row.Cost.Dollars) &&
                snapshot.LifetimeCost.UnpricedTokens == snapshot.Days.Sum(row => row.Cost.UnpricedTokens),
                "fixed historical totals reconcile against all daily totals");
            foreach (DailyUsage day in snapshot.Days)
                Console.WriteLine("day {0:yyyy-MM-dd} {1} {2} {3} {4}", day.Date, day.Usage.Total, day.Usage.Input,
                    day.Usage.Cached, day.Usage.Output);
            if (args.Length > 2 && args[2] == "periods")
                foreach (UsageScope grouping in new[] { UsageScope.Week, UsageScope.Month })
                    foreach (DailyUsage period in UsagePeriods.Rollup(snapshot.Days, grouping).Values.OrderByDescending(row => row.Date))
                        Console.WriteLine("{0} {1:yyyy-MM-dd} {2} {3} {4} {5}", grouping, period.Date, period.Usage.Total,
                            period.Usage.Input, period.Usage.Cached, period.Usage.Output);
            if (args.Length > 2 && args[2] == "rates")
            {
                var datedRates = snapshot.Days.Where(row => row.AverageOutputRate.HasValue).ToArray();
                Console.WriteLine("daily_rates={0}/{1} today={2:0.##} timed_output_today={3} total_output_today={4}",
                    datedRates.Length, snapshot.Days.Length, snapshot.TodayAverageOutputRate,
                    snapshot.Days.FirstOrDefault(row => row.Date == DateTime.Today).Timing.Output, snapshot.Today.Output);
            }
            timer.Restart();
            monitor.Scan(DateTimeOffset.Now);
            Console.WriteLine("warm_scan_ms={0}", timer.ElapsedMilliseconds);
            return;
        }
        if (args.Length > 1 && args[1] == "ui")
        {
            DateTimeOffset now = DateTimeOffset.Now;
            var snapshots = new UsageMonitor(root);
            var current = snapshots.Scan(now);
            Application.EnableVisualStyles();
            using (var details = new Details())
            {
                details.SetSnapshot(current);
                details.Show();
                Application.DoEvents();
                var totals = details.Controls.Find("HistoricalTotals", true).SingleOrDefault();
                Require(totals != null && totals.Dock == DockStyle.Bottom, "historical totals have a fixed bar");
                var historicalTokens = totals.Controls.Find("HistoricalTokens", true).Single();
                var historicalUsd = totals.Controls.Find("HistoricalUsd", true).Single();
                Require(historicalTokens.Text.Contains("757 tok"), "historical tokens include all fixture dates");
                Require(historicalUsd.Text.Contains("<$0.01*") && historicalUsd.Text.Contains("231 tok 未计价"),
                    "historical API estimate preserves unpriced usage");
                string initialTokens = historicalTokens.Text, initialUsd = historicalUsd.Text;
                Require(details.Text == "Codex · 每日历史", "daily history opens by default");
                details.SelectScope(UsageScope.Session);
                var grid = details.Controls.Find("SessionHistory", true).OfType<DataGridView>().Single();
                Require(grid.Rows.Count == current.Sessions.Length, "displayed sessions");
                grid.Sort(grid.Columns["Lifetime"], System.ComponentModel.ListSortDirection.Ascending);
                Require((long)grid.Rows[0].Cells["Lifetime"].Value == current.Sessions.Min(r => r.Lifetime.Total), "numeric sort");
                grid.Sort(grid.Columns["LifetimeUsd"], System.ComponentModel.ListSortDirection.Descending);
                Require((decimal)grid.Rows[0].Cells["LifetimeUsd"].Value == current.Sessions.Max(r => r.LifetimeCost.Dollars),
                    "USD numeric sort");
                Require(grid.Rows[0].Cells["LifetimeUsd"].FormattedValue.ToString().StartsWith("<$0.01"),
                    "sub-cent pricing label");
                details.SelectScope(UsageScope.Day);
                var daily = details.Controls.Find("DailyHistory", true).OfType<DataGridView>().Single();
                var dailySessions = details.Controls.Find("DailySessions", true).OfType<DataGridView>().Single();
                Require(daily.Rows.Count == 4, "recorded dates and gaps are visible");
                Require((DateTime)daily.Rows[0].Cells["Date"].Value == now.LocalDateTime.Date, "newest date first");
                Require((long)daily.Rows[0].Cells["Total"].Value == 542, "daily total is aggregated across sessions");
                Require(daily.Rows[0].Cells["Usd"].FormattedValue.ToString() == "<$0.01*", "partially priced day is marked");
                Require(dailySessions.Rows.Count == 3, "today shows three session rows");
                daily.CurrentCell = daily.Rows[1].Cells["Date"];
                Require(dailySessions.Rows.Count == 1 && (long)dailySessions.Rows[0].Cells["Total"].Value == 130,
                    "past date shows only the session usage on that date");
                daily.CurrentCell = daily.Rows[2].Cells["Date"];
                Require(daily.Rows[2].Cells["Total"].Value == DBNull.Value && dailySessions.Rows.Count == 0,
                    "date without logs does not report zero usage");
                daily.Sort(daily.Columns["Total"], System.ComponentModel.ListSortDirection.Ascending);
                Require((long)daily.Rows.Cast<DataGridViewRow>().First(row => row.Cells["Total"].Value is long).Cells["Total"].Value == 85,
                    "day usage sorts numerically");
                details.SelectScope(UsageScope.Week);
                DateTime monday = now.LocalDateTime.Date.AddDays(-(((int)now.LocalDateTime.DayOfWeek + 6) % 7));
                long weekTotal = 542 + (now.LocalDateTime.Date.AddDays(-1) >= monday ? 130 : 0) +
                    (now.LocalDateTime.Date.AddDays(-3) >= monday ? 85 : 0);
                Require(details.Text == "Codex · 周消耗量" && daily.Visible && !grid.Visible &&
                    (DateTime)daily.CurrentRow.Cells["Date"].Value == monday &&
                    (long)daily.CurrentRow.Cells["Total"].Value == weekTotal, "week navigation and current-week exact total");
                Require(dailySessions.Rows.Cast<DataGridViewRow>().Sum(row => (long)row.Cells["Total"].Value) == weekTotal,
                    "week session breakdown reconciles");
                details.SelectScope(UsageScope.Month);
                DateTime month = new DateTime(now.Year, now.Month, 1);
                long monthTotal = 542 + (now.LocalDateTime.Date.AddDays(-1) >= month ? 130 : 0) +
                    (now.LocalDateTime.Date.AddDays(-3) >= month ? 85 : 0);
                Require(details.Text == "Codex · 月消耗量" && daily.CurrentRow.Cells["Date"].FormattedValue.ToString() == month.ToString("yyyy-MM") &&
                    (long)daily.CurrentRow.Cells["Total"].Value == monthTotal, "month navigation and current-month exact total");
                Require(dailySessions.Rows.Cast<DataGridViewRow>().Sum(row => (long)row.Cells["Total"].Value) == monthTotal,
                    "month session breakdown reconciles");
                Require(totals.Visible && historicalTokens.Text == initialTokens && historicalUsd.Text == initialUsd,
                    "historical totals remain visible across scope and date changes");
                Console.WriteLine("PASS day, week, month and session views");
                details.Close();
            }
            return;
        }
        if (args.Length > 1 && args[1] == "render")
        {
            var snapshot = new UsageMonitor(root).Scan(DateTimeOffset.Now);
            Application.EnableVisualStyles();
            using (var bar = new MeterBar())
            {
                bar.SetSnapshot(snapshot);
                using (var bitmap = new Bitmap(bar.Width, bar.Height))
                {
                    bar.DrawToBitmap(bitmap, new Rectangle(Point.Empty, bitmap.Size));
                    bitmap.Save("bar-preview.png");
                }
            }
            using (var details = new Details())
            {
                details.Opacity = 0;
                details.SetSnapshot(snapshot);
                details.Show();
                Application.DoEvents();
                if (args.Length > 2 && args[2] == "week") details.SelectScope(UsageScope.Week);
                if (args.Length > 2 && args[2] == "month") details.SelectScope(UsageScope.Month);
                var transition = Stopwatch.StartNew();
                while (transition.ElapsedMilliseconds < 475)
                {
                    Application.DoEvents();
                    System.Threading.Thread.Sleep(15);
                }
                using (var bitmap = new Bitmap(details.Width, details.Height))
                {
                    details.DrawToBitmap(bitmap, new Rectangle(Point.Empty, bitmap.Size));
                    bitmap.Save("details-preview.png");
                }
            }
            return;
        }
        if (args.Length > 1 && args[1] == "icon")
        {
            using (var icon = (Icon)typeof(MeterApplication).GetMethod("CreateIcon",
                BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, null))
            using (var output = File.Create(root)) icon.Save(output);
            return;
        }

        Directory.CreateDirectory(Path.Combine(root, "sessions", "previous-day"));
        Directory.CreateDirectory(Path.Combine(root, "archived_sessions"));
        string a = Path.Combine(root, "sessions", "previous-day", "rollout-example-" + A + ".jsonl");
        string b = Path.Combine(root, "sessions", "rollout-example-" + B + ".jsonl");
        string index = Path.Combine(root, "session_index.jsonl");
        var nowCase = new DateTimeOffset(DateTime.Now.Date.AddSeconds(20));
        string first = Event(nowCase.AddSeconds(-35), 90, 90);
        string before = Event(nowCase.AddSeconds(-25), 130, 40);
        string after = Event(nowCase.AddSeconds(-12), 181, 51);
        string repeated = Event(nowCase.AddSeconds(-8), 181, 51);
        string partial = Event(nowCase.AddSeconds(-1), 241, 60);
        File.WriteAllText(a, Context("openai", "gpt-6.1-sol") + first + "\n" + before + "\n" + new string('x', 300000) + "\n" +
            after + "\n" + repeated + "\n" + partial.Substring(0, 77), Utf8);
        File.WriteAllText(b, Context("third_party", "gpt-6.1-sol") + Event(nowCase.AddSeconds(-2), 1020, 20) + "\n", Utf8);
        File.WriteAllText(index, Json.Serialize(new { id = A, thread_name = "样例 · CAD" }) + "\n", Utf8);
        var usage = new UsageMonitor(root);
        var state = usage.Scan(nowCase);
        Require(state.Today.Total == 71 && state.Recent.Total == 111, "day boundary and sliding rate");
        Require(state.Sessions.Length == 2 && state.Sessions.Single(row => row.Id == B).Lifetime.Total == 20, "fork baseline");
        Require(state.Sessions.Single(row => row.Id == A).Name == "样例 · CAD", "session index");
        Require(state.TodayCost.Dollars == 0.0000925m && state.TodayCost.UnpricedTokens == 20, "partial pricing");
        VerifyDays(state, nowCase.LocalDateTime.Date, 71, 0.0000925m);
        File.AppendAllText(a, partial.Substring(77) + "\n", Utf8);
        var later = usage.Scan(nowCase);
        Require(later.Today.Total == 131 && later.Recent.Total == 171, "partial append counted once");
        string archived = Path.Combine(root, "archived_sessions", Path.GetFileName(a));
        File.Copy(a, archived);
        var withCopy = usage.Scan(nowCase);
        Require(withCopy.Today.Total == 131, "dedup duplicate archive");
        VerifyDays(withCopy, nowCase.LocalDateTime.Date, 131, 0.0002011m);
        File.Delete(a);
        Require(usage.Scan(nowCase.AddSeconds(40)).Recent.Total == 0, "archive move and idle rate");
        File.WriteAllText(b, Event(nowCase.AddSeconds(41), 31, 31) + "\n", Utf8);
        File.AppendAllText(index, Json.Serialize(new { id = A, thread_name = "样例 · 视觉验证" }) + "\n", Utf8);
        var replaced = usage.Scan(nowCase.AddSeconds(43));
        Require(replaced.Today.Total == 142 && replaced.Sessions.Single(row => row.Id == A).Name == "样例 · 视觉验证",
            "truncated file and new session title");
        var rollover = usage.Scan(nowCase.AddDays(1));
        Require(rollover.Today.Total == 0 && rollover.Days[0].Usage.Total == 142, "day rollover preserves history");
        VerifyRates();
        VerifyModelChange(root, nowCase);
        Console.WriteLine("PASS telemetry aggregation, indexing and incremental updates");
    }

    private static void VerifyDays(UsageSnapshot snapshot, DateTime date, long today, decimal todayCost)
    {
        var days = snapshot.Days;
        Require(days.Length == 2, "two local dates with usage");
        for (int i = 0; i < days.Length; i++)
        {
            var row = days[i];
            Require(row.Date == date.AddDays(-i), "local date descending");
            var amount = row.Usage;
            var cost = row.Cost;
            Require(amount.Total == (i == 0 ? today : 130), "per-day token total");
            Require(cost.Dollars == (i == 0 ? todayCost : 0.0002353m) &&
                cost.UnpricedTokens == (i == 0 ? 20 : 0), "per-day cost and coverage");
        }
    }

    private static void VerifyRates()
    {
        var shortUsage = new Tokens { Input = 272000, Cached = 100000, CacheWrite = 72000, Output = 1000, Total = 273000 };
        Require(ApiPricing.Estimate("openai", "gpt-6.2-sol", shortUsage, shortUsage).Dollars == 0.4m,
            "short request with cache write and output");
        Tokens longUsage = shortUsage;
        longUsage.Input++;
        longUsage.Total++;
        Require(ApiPricing.Estimate("openai", "gpt-6.2-sol", longUsage, longUsage).Dollars == 0.795004m,
            "full request at long-context rates");
        Require(ApiPricing.Estimate("openai", "gpt-5.6-terra", shortUsage, shortUsage).Dollars == 0.412m, "Terra rates");
        Require(ApiPricing.Estimate("openai", "gpt-6.2-sol", longUsage, shortUsage).UnpricedTokens == longUsage.Total,
            "unmatched request is not priced");
        Require(ApiPricing.Estimate("openai", "unknown", shortUsage, shortUsage).UnpricedTokens == shortUsage.Total,
            "unlisted model");
    }

    private static void VerifyModelChange(string root, DateTimeOffset stamp)
    {
        string session = Path.Combine(root, "sessions", "rollout-pricing-f1000000-0000-0000-0000-000000000000.jsonl");
        File.WriteAllText(session, Context("openai", "gpt-6.2-sol") + Event(stamp, 100, 100) + "\n" +
            Json.Serialize(new { timestamp = stamp, type = "turn_context", payload = new { model = "gpt-6.2-astra" } }) + "\n" +
            Event(stamp.AddSeconds(1), 200, 100) + "\n", Utf8);
        var tracker = new UsageMonitor(root);
        var row = tracker.Scan(stamp.AddSeconds(3)).Sessions.Single(s => s.Id.StartsWith("f100"));
        Require(row.LifetimeCost.Dollars == 0.000905m && row.LifetimeCost.UnpricedTokens == 0, "session model change");
        File.AppendAllText(session, Event(stamp.AddSeconds(4), 400, 100) + "\n", Utf8);
        row = tracker.Scan(stamp.AddSeconds(5)).Sessions.Single(s => s.Id.StartsWith("f100"));
        Require(row.LifetimeCost.Dollars == 0.000905m && row.LifetimeCost.UnpricedTokens == 200, "gap in request telemetry");
        File.WriteAllText(Path.Combine(root, "sessions", "rollout-earlier-f2000000-0000-0000-0000-000000000000.jsonl"),
            Context("openai", "gpt-6.2-sol") + Event(stamp.AddDays(-3), 85, 85) + "\n", Utf8);
    }

    private static string Context(string provider, string model)
    {
        return Json.Serialize(new { type = "session_meta", payload = new { model_provider = provider } }) + "\n" +
            Json.Serialize(new { type = "turn_context", payload = new { model = model } }) + "\n";
    }

    private static void VerifyDailyRate(string root)
    {
        string sessions = Path.Combine(root, "sessions");
        Directory.CreateDirectory(sessions);
        var midnight = new DateTimeOffset(DateTime.Today);
        string path = Path.Combine(sessions, "rollout-rate-" + A + ".jsonl");
        string other = Path.Combine(sessions, "rollout-rate-" + B + ".jsonl");
        File.WriteAllText(path, Context("openai", "gpt-6.2-sol") +
            TimedEvent(midnight.AddSeconds(-20), "task_started", "cross-midnight") +
            OutputEvent(midnight.AddSeconds(-5), 100, 100) +
            OutputEvent(midnight.AddSeconds(10), 400, 300) +
            TimedEvent(midnight.AddSeconds(20), "task_complete", "cross-midnight") +
            TimedEvent(midnight.AddSeconds(30), "task_started", "in-flight") +
            OutputEvent(midnight.AddSeconds(32), 430, 30), Utf8);
        File.WriteAllText(other, Context("openai", "gpt-6.2-sol") +
            TimedEvent(midnight.AddSeconds(5), "task_started", "concurrent") +
            OutputEvent(midnight.AddSeconds(9), 90, 90) +
            TimedEvent(midnight.AddSeconds(15), "turn_aborted", "concurrent") +
            OutputEvent(midnight.AddSeconds(18), 95, 5), Utf8);
        var monitor = new UsageMonitor(root);
        var snapshot = monitor.Scan(midnight.AddSeconds(40));
        Require(snapshot.Days[1].AverageOutputRate == 5, "cross-midnight turn assigns yesterday's output and elapsed");
        Require(snapshot.Days[0].AverageOutputRate == 13 && snapshot.Days[0].Usage.Output == 425,
            "daily average uses weighted elapsed, excludes in-flight and unmatched output");
        File.AppendAllText(path, TimedEvent(midnight.AddSeconds(60), "task_complete", "in-flight"), Utf8);
        snapshot = monitor.Scan(midnight.AddSeconds(65));
        Require(snapshot.Days[0].AverageOutputRate == 7 && snapshot.TodayAverageOutputRate == 7,
            "newly completed turn updates the daily average");
        Application.EnableVisualStyles();
        using (var details = new Details())
        {
            details.Opacity = 0;
            details.SetSnapshot(snapshot);
            details.Show();
            Application.DoEvents();
            var grid = details.Controls.Find("DailyHistory", true).OfType<DataGridView>().Single();
            Require(grid.Columns["DailyAverage"].Visible && (double)grid.Rows[0].Cells["DailyAverage"].Value == 7 &&
                (double)grid.Rows[1].Cells["DailyAverage"].Value == 5, "daily table displays the corresponding averages");
            var card = details.Controls.Find("OutputSpeedCard", true).Single();
            Require(card.AccessibleName.Contains("今日平均 7 tok/s"), "today's average appears in the overview");
            details.SelectScope(UsageScope.Week);
            Require(!grid.Columns["DailyAverage"].Visible, "daily rate is scoped to the daily view");
        }
        Console.WriteLine("PASS daily output average and midnight boundaries");
    }

    private static string TimedEvent(DateTimeOffset stamp, string type, string id)
    {
        return Json.Serialize(new { timestamp = stamp.ToString("o"), type = "event_msg", payload = new { type = type, turn_id = id } }) + "\n";
    }

    private static string OutputEvent(DateTimeOffset stamp, int total, int last)
    {
        return Json.Serialize(new { timestamp = stamp.ToString("o"), type = "event_msg",
            payload = new { type = "token_count", info = new {
                total_token_usage = new { output_tokens = total, total_tokens = total },
                last_token_usage = new { output_tokens = last, total_tokens = last }
            } } }) + "\n";
    }

    private static string Event(DateTimeOffset timestamp, int total, int last)
    {
        return Json.Serialize(new { timestamp = timestamp.ToString("o"), ordinal = 42, type = "event_msg",
            payload = new { type = "token_count", info = new {
                total_token_usage = Amount(total), last_token_usage = Amount(last)
            } } });
    }

    private static object Amount(int value)
    {
        return new { total_tokens = value, input_tokens = value, output_tokens = 0, cached_input_tokens = value / 10 };
    }

    private static void Require(bool condition, string description)
    {
        if (!condition)
        {
            Console.Error.WriteLine("Verification failed: " + description);
            Environment.Exit(1);
        }
    }
}
