using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Media;
using System.Reflection;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Text;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

namespace TaoyanDesktopPet
{
    sealed class Clip
    {
        public string Key, Label;
        public readonly List<BitmapImage> Frames = new List<BitmapImage>();
        public int[] Durations;
        public int TotalMs;
        public MemoryStream AudioStream;
        public SoundPlayer Player;
    }

    [DataContract]
    sealed class Preferences
    {
        [DataMember] public bool Muted = false;
        [DataMember] public bool Topmost = true;
        [DataMember] public double Size = 300;
        [DataMember] public double Left = double.NaN;
        [DataMember] public double Top = double.NaN;
    }

    static class PetAssets
    {
        public static readonly Dictionary<string, byte[]> Bytes = new Dictionary<string, byte[]>();
        public static readonly List<Clip> Clips = new List<Clip>();
        public static BitmapImage Idle;

        public static BitmapImage Image(byte[] bytes)
        {
            using (MemoryStream stream = new MemoryStream(bytes, false))
            {
                BitmapImage image = new BitmapImage();
                image.BeginInit();
                image.CacheOption = BitmapCacheOption.OnLoad;
                image.StreamSource = stream;
                image.EndInit();
                image.Freeze();
                if (image.PixelWidth != 448 || image.PixelHeight != 448)
                    throw new InvalidDataException("图片尺寸异常。");
                return image;
            }
        }

        public static void Load()
        {
            using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("PetAssets"))
            using (ZipArchive zip = new ZipArchive(stream, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                    using (Stream input = entry.Open())
                    using (MemoryStream output = new MemoryStream())
                    { input.CopyTo(output); Bytes[entry.FullName] = output.ToArray(); }
            }
            Idle = Image(Bytes["idle.png"]);
            string manifest = Encoding.UTF8.GetString(Bytes["manifest.txt"]);
            foreach (string row in manifest.Split(new char[] { '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string[] values = row.Split('|');
                Clip clip = new Clip(); clip.Key = values[0]; clip.Label = values[1];
                string[] durationValues = values[2].Split(',');
                clip.Durations = new int[durationValues.Length];
                for (int i = 0; i < durationValues.Length; i++)
                {
                    clip.Durations[i] = int.Parse(durationValues[i], CultureInfo.InvariantCulture);
                    clip.TotalMs += clip.Durations[i];
                    clip.Frames.Add(Image(Bytes[clip.Key + "_" + i.ToString("00") + ".png"]));
                }
                if (clip.Frames.Count != 24) throw new InvalidDataException("动图帧数异常。");
                clip.AudioStream = new MemoryStream(Bytes[clip.Key + ".wav"], false);
                clip.Player = new SoundPlayer(clip.AudioStream);
                clip.Player.Load();
                Clips.Add(clip);
            }
            if (Clips.Count != 5) throw new InvalidDataException("表情数量异常。");
        }
    }

    sealed class PetWindow : Window
    {
        readonly Image picture = new Image();
        readonly DispatcherTimer timer = new DispatcherTimer(DispatcherPriority.Render);
        readonly Stopwatch clock = new Stopwatch();
        readonly string settingsPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "pet-settings.json");
        readonly string logPath;
        readonly Preferences preferences;
        Forms.NotifyIcon tray;
        ContextMenu petMenu;
        MenuItem muteItem, topmostItem;
        Clip active;
        int nextClip, lastFrame = -1;
        double endMs;
        bool pressed, dragged, closing;
        Point pressScreen;
        double pressLeft, pressTop;

        public PetWindow(string diagnosticPath, bool startMuted)
        {
            logPath = diagnosticPath;
            preferences = ReadSettings();
            if (startMuted) preferences.Muted = true;
            Title = "桃焰桌面宠物";
            WindowStyle = WindowStyle.None;
            AllowsTransparency = true;
            Background = Brushes.Transparent;
            ResizeMode = ResizeMode.NoResize;
            ShowInTaskbar = true;
            Focusable = true;
            Topmost = preferences.Topmost;
            Width = Height = preferences.Size;
            UseLayoutRounding = true;
            picture.Source = PetAssets.Idle;
            picture.Stretch = Stretch.Uniform;
            picture.Cursor = Cursors.Hand;
            picture.ToolTip = "桃焰 · 点击换表情并发声\n按住拖动 · 右键菜单 · M 静音";
            AutomationProperties.SetName(picture, "桃焰：默认形象，点击播放下一个表情");
            RenderOptions.SetBitmapScalingMode(picture, BitmapScalingMode.HighQuality);
            Content = picture;
            BuildMenu();
            timer.Interval = TimeSpan.FromMilliseconds(16);
            timer.Tick += Animate;
            MouseLeftButtonDown += PetMouseDown;
            MouseMove += Move;
            MouseLeftButtonUp += PetMouseUp;
            PreviewKeyDown += HandleKey;
            Activated += delegate {
                Dispatcher.BeginInvoke(new Action(delegate { System.Windows.Input.Keyboard.Focus(this); }));
            };
            Loaded += delegate { PlaceWindow(); SetupTray(); Trace("loaded idle"); };
            Closing += delegate { CloseResources(); };
        }

        Preferences ReadSettings()
        {
            try
            {
                if (File.Exists(settingsPath))
                    using (FileStream stream = File.OpenRead(settingsPath))
                    {
                        Preferences saved = (Preferences)new DataContractJsonSerializer(typeof(Preferences)).ReadObject(stream);
                        if (saved.Size != 220 && saved.Size != 300 && saved.Size != 380 && saved.Size != 448) saved.Size = 300;
                        return saved;
                    }
            }
            catch { }
            return new Preferences();
        }

        void SaveSettings()
        {
            preferences.Left = Left; preferences.Top = Top;
            preferences.Size = Width; preferences.Topmost = Topmost;
            try
            {
                using (FileStream stream = File.Create(settingsPath))
                    new DataContractJsonSerializer(typeof(Preferences)).WriteObject(stream, preferences);
            }
            catch { /* The portable app also runs from a read-only directory. */ }
        }

        void PlaceWindow()
        {
            Rect work = SystemParameters.WorkArea;
            Left = IsFinite(preferences.Left) ? preferences.Left : work.Right - Width - 36;
            Top = IsFinite(preferences.Top) ? preferences.Top : work.Bottom - Height - 20;
            KeepOnScreen();
        }

        static bool IsFinite(double value) { return !double.IsNaN(value) && !double.IsInfinity(value); }

        void KeepOnScreen()
        {
            PresentationSource source = PresentationSource.FromVisual(this);
            Matrix toDevice = source == null ? Matrix.Identity : source.CompositionTarget.TransformToDevice;
            Matrix fromDevice = toDevice; fromDevice.Invert();
            Point middle = toDevice.Transform(new Point(Left + Width/2, Top + Height/2));
            Forms.Screen monitor = Forms.Screen.FromPoint(new System.Drawing.Point((int)middle.X, (int)middle.Y));
            System.Drawing.Rectangle area = monitor.WorkingArea;
            Point tl = fromDevice.Transform(new Point(area.Left, area.Top));
            Point br = fromDevice.Transform(new Point(area.Right, area.Bottom));
            Left = Math.Max(tl.X, Math.Min(Left, br.X - Width));
            Top = Math.Max(tl.Y, Math.Min(Top, br.Y - Height));
        }

        MenuItem Item(string text, Action action)
        {
            MenuItem item = new MenuItem { Header = text };
            item.Click += delegate { action(); };
            return item;
        }

        void BuildMenu()
        {
            petMenu = new ContextMenu();
            MenuItem title = new MenuItem { Header = "桃焰 · 点击换表情", IsEnabled = false };
            petMenu.Items.Add(title);
            petMenu.Items.Add(new Separator());
            for (int i = 0; i < PetAssets.Clips.Count; i++)
            {
                int index = i;
                petMenu.Items.Add(Item((i+1) + "  " + PetAssets.Clips[i].Label, delegate { PlayClip(index); }));
            }
            petMenu.Items.Add(Item("恢复默认形象  Esc", Idle));
            petMenu.Items.Add(new Separator());
            muteItem = Item("静音  M", ToggleMute);
            muteItem.IsCheckable = true;
            muteItem.IsChecked = preferences.Muted;
            petMenu.Items.Add(muteItem);
            topmostItem = Item("始终置顶", delegate {
                Topmost = topmostItem.IsChecked;
                preferences.Topmost = Topmost; SaveSettings(); Trace("topmost="+Topmost);
            });
            topmostItem.IsCheckable = true; topmostItem.IsChecked = Topmost;
            petMenu.Items.Add(topmostItem);
            MenuItem size = new MenuItem { Header = "大小" };
            int[] sizes = { 220, 300, 380, 448 };
            string[] names = { "小 · 220", "标准 · 300", "大 · 380", "原尺寸 · 448" };
            for (int i=0; i<sizes.Length; i++)
            {
                int selected = sizes[i];
                size.Items.Add(Item(names[i], delegate {
                    double bottom = Top+Height, right = Left+Width;
                    Width = Height = selected;
                    Top = bottom-Height; Left = right-Width;
                    KeepOnScreen(); SaveSettings(); Trace("size="+selected);
                }));
            }
            petMenu.Items.Add(size);
            petMenu.Items.Add(Item("使用说明", delegate {
                MessageBox.Show(this,
                    "左键点击：开心 → 生气 → 哭泣 → 惊讶 → 比心。\n每次播放约 3 秒后回到图一。\n\n按住左键拖动：移动位置。\n右键：直接选表情、静音、调大小或退出。\n键盘：1–5 选表情，空格切换，M 静音，Esc 恢复，Ctrl+Q 退出。\n\n所有画面和短音效均在本机播放，无需联网。\n可用自己的 WAV 替换音效：在程序旁创建 sounds 文件夹，\n放入 happy.wav、angry.wav、cry.wav、shock.wav、heart.wav。",
                    "桃焰 · 使用说明", MessageBoxButton.OK, MessageBoxImage.Information);
            }));
            petMenu.Items.Add(new Separator());
            petMenu.Items.Add(Item("退出  Ctrl+Q", Close));
            ContextMenu = petMenu;
            petMenu.Opened += delegate { muteItem.IsChecked=preferences.Muted; topmostItem.IsChecked=Topmost; Trace("menu opened"); };
        }

        void SetupTray()
        {
            tray = new Forms.NotifyIcon();
            tray.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
            tray.Text = "桃焰桌面宠物 · 右键操作";
            Forms.ContextMenuStrip menu = new Forms.ContextMenuStrip();
            menu.Items.Add("显示 / 恢复位置", null, delegate {
                Dispatcher.BeginInvoke(new Action(delegate { Show(); preferences.Left=double.NaN; preferences.Top=double.NaN; PlaceWindow(); Activate(); }));
            });
            menu.Items.Add("静音 / 开声音", null, delegate { Dispatcher.BeginInvoke(new Action(ToggleMute)); });
            menu.Items.Add("退出", null, delegate { Dispatcher.BeginInvoke(new Action(Close)); });
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { Dispatcher.BeginInvoke(new Action(Next)); };
            tray.Visible = true;
        }

        void PetMouseDown(object sender, MouseButtonEventArgs e)
        {
            pressed = true; dragged = false;
            pressScreen = PointToScreen(e.GetPosition(this));
            pressLeft = Left; pressTop = Top;
            CaptureMouse();
            System.Windows.Input.Keyboard.Focus(this);
        }

        void Move(object sender, MouseEventArgs e)
        {
            if (!pressed || e.LeftButton != MouseButtonState.Pressed) return;
            Point now = PointToScreen(e.GetPosition(this));
            if (!dragged && Math.Abs(now.X-pressScreen.X) + Math.Abs(now.Y-pressScreen.Y) < 7) return;
            dragged = true;
            PresentationSource source = PresentationSource.FromVisual(this);
            Matrix scale = source == null ? Matrix.Identity : source.CompositionTarget.TransformToDevice;
            Left = pressLeft + (now.X-pressScreen.X)/scale.M11;
            Top = pressTop + (now.Y-pressScreen.Y)/scale.M22;
        }

        void PetMouseUp(object sender, MouseButtonEventArgs e)
        {
            bool click = pressed && !dragged;
            pressed = false;
            ReleaseMouseCapture();
            if (dragged) { KeepOnScreen(); SaveSettings(); Trace("dragged"); }
            if (click) Next();
        }

        void HandleKey(object sender, KeyEventArgs e)
        {
            Key key = e.Key == Key.ImeProcessed ? e.ImeProcessedKey : e.Key;
            if (key == Key.System) key = e.SystemKey;
            Trace("key="+e.Key+" actual="+key+" repeat="+e.IsRepeat);
            if (e.IsRepeat) return;
            if (key == Key.M) ToggleMute();
            else if (key == Key.Space) Next();
            else if (key == Key.Escape) Idle();
            else if (key == Key.Q && (KeyboardModifiers() & ModifierKeys.Control) != 0) Close();
            else if (key >= Key.D1 && key <= Key.D5) PlayClip((int)key-(int)Key.D1);
            else if (key >= Key.NumPad1 && key <= Key.NumPad5) PlayClip((int)key-(int)Key.NumPad1);
            else return;
            e.Handled = true;
        }

        static ModifierKeys KeyboardModifiers() { return System.Windows.Input.Keyboard.Modifiers; }

        void ToggleMute()
        {
            // MenuItem toggles its check before raising Click; preferences is authoritative.
            preferences.Muted = !preferences.Muted;
            muteItem.IsChecked = preferences.Muted;
            if (preferences.Muted) StopSounds();
            SaveSettings(); Trace("muted="+preferences.Muted);
        }

        void Next() { PlayClip(nextClip); }

        void PlayClip(int index)
        {
            timer.Stop(); StopSounds();
            active = PetAssets.Clips[index]; nextClip=(index+1)%PetAssets.Clips.Count;
            clock.Restart(); lastFrame=0;
            endMs = Math.Max(2800, Math.Min(5000, active.TotalMs*2));
            picture.Source = active.Frames[0];
            Title = "桃焰桌面宠物 · " + active.Label;
            ToolTipService.SetIsEnabled(picture, false);
            AutomationProperties.SetName(picture, "桃焰："+active.Label);
            Trace("state="+active.Key+" frame=0");
            if (!preferences.Muted)
            {
                try
                {
                    string custom = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "sounds", active.Key+".wav");
                    if (File.Exists(custom))
                    {
                        if (customPlayer != null) { customPlayer.Stop(); customPlayer.Dispose(); }
                        customPlayer = new SoundPlayer(custom); customPlayer.Load(); customPlayer.Play();
                        Trace("sound="+active.Key+" custom");
                    }
                    else { active.Player.Play(); Trace("sound="+active.Key+" builtin"); }
                }
                catch (Exception ex) { Trace("audio-error="+ex.GetType().Name); }
            }
            timer.Start();
        }

        SoundPlayer customPlayer;
        void StopSounds()
        {
            foreach (Clip clip in PetAssets.Clips) clip.Player.Stop();
            if (customPlayer != null) customPlayer.Stop();
        }

        void Animate(object sender, EventArgs e)
        {
            if (active == null) return;
            if (clock.ElapsedMilliseconds >= endMs) { Idle(); return; }
            int elapsed = (int)(clock.ElapsedMilliseconds % active.TotalMs);
            int index = 0;
            while (index < active.Durations.Length-1 && elapsed >= active.Durations[index])
                elapsed -= active.Durations[index++];
            if (index != lastFrame)
            {
                picture.Source = active.Frames[index]; lastFrame=index;
                Trace("frame="+active.Key+":"+index);
            }
        }

        void Idle()
        {
            timer.Stop(); clock.Stop(); StopSounds(); active=null;
            picture.Source=PetAssets.Idle;
            Title = "桃焰桌面宠物";
            ToolTipService.SetIsEnabled(picture, true);
            AutomationProperties.SetName(picture, "桃焰：默认形象，点击播放下一个表情");
            Trace("idle");
        }

        void Trace(string text)
        {
            if (String.IsNullOrEmpty(logPath)) return;
            try { File.AppendAllText(logPath, DateTime.UtcNow.ToString("O")+" "+text+Environment.NewLine, Encoding.UTF8); } catch { }
        }

        void CloseResources()
        {
            if (closing) return;
            closing=true; timer.Stop(); StopSounds(); SaveSettings();
            if (tray != null) { tray.Visible=false; tray.Dispose(); }
            if (customPlayer != null) customPlayer.Dispose();
            foreach (Clip clip in PetAssets.Clips) { clip.Player.Dispose(); clip.AudioStream.Dispose(); }
            Trace("closed");
        }
    }

    static class Program
    {
        [STAThread]
        public static int Main(string[] args)
        {
            string diagnosticPath = null;
#if PET_QA
            diagnosticPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "pet-diagnostics.log");
#endif
            bool muted = false, selfTest = false;
            foreach (string arg in args)
            {
                if (arg.StartsWith("--diagnostics=")) diagnosticPath=arg.Substring(14);
                if (arg == "--mute") muted=true;
                if (arg == "--self-test") selfTest=true;
            }
            try
            {
                PetAssets.Load();
                if (selfTest)
                {
                    string json = "{\"ok\":true,\"states\":5,\"frames_per_state\":24,\"total_animation_frames\":120,\"sound_files\":5,\"width\":448,\"height\":448}";
                    if (!String.IsNullOrEmpty(diagnosticPath)) File.WriteAllText(diagnosticPath, json);
                    return 0;
                }
                bool first;
                using (Mutex instance = new Mutex(true, "Local\\TaoyanDesktopPet_v1_20261024", out first))
                {
                    if (!first) return 0;
                    Application app = new Application();
                    app.ShutdownMode=ShutdownMode.OnMainWindowClose;
                    app.Run(new PetWindow(diagnosticPath, muted));
                    instance.ReleaseMutex();
                }
                return 0;
            }
            catch (Exception ex)
            {
                if (!String.IsNullOrEmpty(diagnosticPath))
                    try { File.WriteAllText(diagnosticPath, ex.ToString()); } catch { }
                if (!selfTest) MessageBox.Show("桃焰未能启动：\n"+ex.Message, "桃焰桌面宠物", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
        }
    }
}
