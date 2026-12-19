using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("Codex 截图助手")]
[assembly: System.Reflection.AssemblyDescription("Ctrl+Alt+A 区域截图到当前 Codex 聊天输入框")]
[assembly: System.Reflection.AssemblyVersion("1.2.0.0")]

namespace CodexScreenshot {
internal static class Native {
    internal const int WH_KEYBOARD_LL=13, WM_KEYDOWN=0x100, WM_KEYUP=0x101, WM_SYSKEYDOWN=0x104, WM_SYSKEYUP=0x105;
    internal delegate IntPtr KeyboardProc(int code,IntPtr wParam,IntPtr lParam);
    [DllImport("user32.dll",SetLastError=true)] internal static extern IntPtr SetWindowsHookEx(int id,KeyboardProc proc,IntPtr mod,uint thread);
    [DllImport("user32.dll")] internal static extern bool UnhookWindowsHookEx(IntPtr hook);
    [DllImport("user32.dll")] internal static extern IntPtr CallNextHookEx(IntPtr hook,int code,IntPtr w,IntPtr l);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] internal static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32.dll")] internal static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] internal static extern short GetKeyState(int key);
    [DllImport("user32.dll")] internal static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] internal static extern bool ShowWindowAsync(IntPtr hwnd,int command);
    [DllImport("user32.dll")] internal static extern bool GetWindowPlacement(IntPtr hwnd,ref WINDOWPLACEMENT placement);
    [DllImport("user32.dll")] internal static extern bool SetWindowPlacement(IntPtr hwnd,ref WINDOWPLACEMENT placement);
    [DllImport("dwmapi.dll")] internal static extern int DwmFlush();
    [DllImport("user32.dll")] internal static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
    [DllImport("user32.dll")] internal static extern bool GetWindowRect(IntPtr hwnd,out RECT rect);
    [DllImport("user32.dll")] internal static extern uint SendInput(uint count,INPUT[] inputs,int size);
    [DllImport("user32.dll")] internal static extern uint GetClipboardSequenceNumber();
    [DllImport("kernel32.dll",SetLastError=true)] internal static extern IntPtr OpenProcess(uint access,bool inherit,uint pid);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] internal static extern bool QueryFullProcessImageName(IntPtr p,uint flags,StringBuilder path,ref uint size);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] internal static extern int GetApplicationUserModelId(IntPtr p,ref uint size,StringBuilder id);
    [DllImport("kernel32.dll")] internal static extern bool CloseHandle(IntPtr h);
    [DllImport("user32.dll")] internal static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [StructLayout(LayoutKind.Sequential)] internal struct RECT { public int Left,Top,Right,Bottom; }
    [StructLayout(LayoutKind.Sequential)] internal struct POINT { public int X,Y; }
    [StructLayout(LayoutKind.Sequential)] internal struct WINDOWPLACEMENT {
        public uint length,flags,showCmd;public POINT minPosition,maxPosition;public RECT normalPosition;
    }
    [StructLayout(LayoutKind.Sequential)] internal struct KBD { public uint vk,scan,flags,time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] internal struct INPUT { public uint type; public INPUTUNION data; }
    [StructLayout(LayoutKind.Explicit)] internal struct INPUTUNION {
        [FieldOffset(0)] public MOUSEINPUT mouse;
        [FieldOffset(0)] public KEYBDINPUT key;
    }
    [StructLayout(LayoutKind.Sequential)] internal struct MOUSEINPUT { public int x,y; public uint mouseData,flags,time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] internal struct KEYBDINPUT { public ushort vk,scan; public uint flags,time; public IntPtr extra; }
    internal static bool Down(int key) { return (GetAsyncKeyState(key)&0x8000)!=0; }
    internal static INPUT Key(ushort vk,bool up) { var i=new INPUT(); i.type=1; i.data.key.vk=vk; i.data.key.flags=up?2u:0u; return i; }
    internal static bool Paste() {
        var a=new INPUT[]{Key(0x11,false),Key(0x56,false),Key(0x56,true),Key(0x11,true)};
        uint sent=SendInput((uint)a.Length,a,Marshal.SizeOf(typeof(INPUT)));
        if(sent!=a.Length) SendInput(2,new INPUT[]{Key(0x56,true),Key(0x11,true)},Marshal.SizeOf(typeof(INPUT)));
        return sent==a.Length;
    }
}

// Temporarily minimize the source client. The taskbar entry remains available,
// and restoring the saved placement preserves the original maximized state.
internal sealed class CaptureWindowLease : IDisposable {
    private readonly IntPtr window;
    private Native.WINDOWPLACEMENT placement;
    private bool restoreNeeded;
    internal CaptureWindowLease(IntPtr target) {
        window=target;placement.length=(uint)Marshal.SizeOf(typeof(Native.WINDOWPLACEMENT));
        if(!Native.GetWindowPlacement(window,ref placement))throw new InvalidOperationException("无法读取 GPT 窗口状态，截图已取消。");
    }
    internal async Task MinimizeAsync() {
        // Arm recovery before the OS operation so every error path can restore.
        restoreNeeded=true;
        if(!Native.ShowWindowAsync(window,6))throw new InvalidOperationException("无法收起 GPT 窗口，请重试。");
        for(int n=0;n<30&&!Native.IsIconic(window);n++)await Task.Delay(20);
        if(!Native.IsIconic(window))throw new InvalidOperationException("GPT 窗口尚未收起，截图已取消。");
        await Task.Delay(260);
        try{Native.DwmFlush();}catch{}
    }
    internal void Restore() {
        if(!restoreNeeded)return;
        restoreNeeded=false;
        if(!Native.IsWindow(window))return;
        if(!Native.SetWindowPlacement(window,ref placement))Native.ShowWindowAsync(window,9);
        Native.SetForegroundWindow(window);
    }
    public void Dispose(){Restore();}
}

internal static class Identity {
    internal const string AppId="OpenAI.Codex_2p2nqsd0c76g0!App";
    private static uint cachedPid; private static bool cachedResult; private static long checkedAt;
    internal static bool IsCodex(IntPtr window) {
        if(window==IntPtr.Zero)return false;
        uint pid; Native.GetWindowThreadProcessId(window,out pid);
        long now=Stopwatch.GetTimestamp();
        if(pid==cachedPid && now-checkedAt<Stopwatch.Frequency*2)return cachedResult;
        bool result=false; IntPtr p=Native.OpenProcess(0x1000,false,pid);
        if(p!=IntPtr.Zero)try {
            uint length=512; var id=new StringBuilder(512);
            if(Native.GetApplicationUserModelId(p,ref length,id)==0) result=String.Equals(id.ToString(),AppId,StringComparison.OrdinalIgnoreCase);
            if(!result) {
                length=32768; var path=new StringBuilder(32768);
                if(Native.QueryFullProcessImageName(p,0,path,ref length)) result=TrustedPath(path.ToString());
            }
        } finally { Native.CloseHandle(p); }
        cachedPid=pid;cachedResult=result;checkedAt=now;return result;
    }
    internal static bool TrustedPath(string path) {
        string p=path.Replace('/','\\'); string file=Path.GetFileName(p);
        return (file.Equals("ChatGPT.exe",StringComparison.OrdinalIgnoreCase)||file.Equals("Codex.exe",StringComparison.OrdinalIgnoreCase))
            && (p.IndexOf("\\WindowsApps\\OpenAI.Codex_",StringComparison.OrdinalIgnoreCase)>=0
                || p.IndexOf("\\OpenAI\\Codex\\app\\",StringComparison.OrdinalIgnoreCase)>=0);
    }
}

internal static class Geometry {
    internal static Rectangle Selection(Point a,Point b,Size bounds) {
        int x1=Math.Max(0,Math.Min(bounds.Width,Math.Min(a.X,b.X)));
        int y1=Math.Max(0,Math.Min(bounds.Height,Math.Min(a.Y,b.Y)));
        int x2=Math.Max(0,Math.Min(bounds.Width,Math.Max(a.X,b.X)));
        int y2=Math.Max(0,Math.Min(bounds.Height,Math.Max(a.Y,b.Y)));
        return Rectangle.FromLTRB(x1,y1,x2,y2);
    }
}

internal sealed class CaptureOverlay : Form {
    private readonly Bitmap desktop;
    private Point start,current; private bool dragging;
    internal Rectangle Selected { get; private set; }
    internal CaptureOverlay(Bitmap image,Rectangle screen) {
        desktop=image; FormBorderStyle=FormBorderStyle.None; StartPosition=FormStartPosition.Manual;
        AutoScaleMode=AutoScaleMode.None; Bounds=screen; TopMost=true; ShowInTaskbar=false;
        DoubleBuffered=true; KeyPreview=true; Cursor=Cursors.Cross; Text="Codex 截图 · 拖动选择区域";
        AccessibleName="Codex 截图范围选择";
    }
    protected override void OnShown(EventArgs e) { base.OnShown(e); Activate(); Focus(); }
    protected override void OnKeyDown(KeyEventArgs e) { if(e.KeyCode==Keys.Escape){e.Handled=true; DialogResult=DialogResult.Cancel;Close();}base.OnKeyDown(e); }
    protected override void OnMouseDown(MouseEventArgs e) {
        if(e.Button==MouseButtons.Right){DialogResult=DialogResult.Cancel;Close();return;}
        if(e.Button==MouseButtons.Left){start=current=e.Location;dragging=true;Capture=true;Invalidate();}
    }
    protected override void OnMouseMove(MouseEventArgs e){current=e.Location;Invalidate();}
    protected override void OnMouseUp(MouseEventArgs e) {
        if(e.Button!=MouseButtons.Left||!dragging)return;
        current=e.Location;dragging=false;Capture=false;Selected=Geometry.Selection(start,current,ClientSize);
        if(Selected.Width<3||Selected.Height<3){Invalidate();return;}
        DialogResult=DialogResult.OK;Close();
    }
    protected override void OnPaint(PaintEventArgs e) {
        var g=e.Graphics;g.DrawImageUnscaled(desktop,0,0);
        using(var shade=new SolidBrush(Color.FromArgb(110,0,0,0)))g.FillRectangle(shade,ClientRectangle);
        Rectangle r=Geometry.Selection(start,current,ClientSize);
        if(dragging&&r.Width>0&&r.Height>0){
            g.DrawImage(desktop,r,r,GraphicsUnit.Pixel);
            using(var pen=new Pen(Color.FromArgb(63,219,180),2))g.DrawRectangle(pen,r.X,r.Y,r.Width-1,r.Height-1);
        }
        string tip=dragging?String.Format("{0} × {1}  ·  松开附加到聊天",r.Width,r.Height):"拖动选择截图范围  ·  Esc / 右键取消";
        using(var font=new Font("Microsoft YaHei UI",11)) {
            SizeF sz=g.MeasureString(tip,font); int x=Math.Max(8,Math.Min(ClientSize.Width-(int)sz.Width-26,current.X+18));
            int y=Math.Max(8,Math.Min(ClientSize.Height-(int)sz.Height-22,current.Y+24));
            using(var bg=new SolidBrush(Color.FromArgb(235,27,29,34)))g.FillRectangle(bg,x,y,sz.Width+20,sz.Height+16);
            g.DrawString(tip,font,Brushes.White,x+10,y+8);
        }
    }
}

internal sealed class FocusTarget {
    internal AutomationElement Editor;
    // Prefer the editor that was focused when the user invoked the hotkey.
    // Otherwise use a uniquely identified main composer, never an arbitrary editor.
    internal static FocusTarget Locate(IntPtr window) {
        var result=new FocusTarget();
        try {
            var root=AutomationElement.FromHandle(window);
            var focused=AutomationElement.FocusedElement;
            if(IsComposer(focused,root)) {result.Editor=focused;return result;}
            var edits=root.FindAll(TreeScope.Descendants,new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Edit));
            var strong=new List<AutomationElement>();
            foreach(AutomationElement edit in edits)if(IsComposer(edit,root))strong.Add(edit);
            // Main composer is left of a side-chat composer when both are present.
            if(strong.Count>0){strong.Sort(delegate(AutomationElement a,AutomationElement b){return a.Current.BoundingRectangle.Left.CompareTo(b.Current.BoundingRectangle.Left);});result.Editor=strong[0];}
        }catch(Exception ex){Program.Log("focus-lookup "+ex.GetType().Name);}
        return result;
    }
    private static bool IsComposer(AutomationElement element,AutomationElement root) {
        if(element==null||root==null)return false;
        var info=element.Current;
        if(!info.IsEnabled||info.IsOffscreen||info.ProcessId!=root.Current.ProcessId||!info.IsKeyboardFocusable)return false;
        string id=(info.AutomationId??"").ToLowerInvariant();string cls=(info.ClassName??"").ToLowerInvariant();string name=(info.Name??"").ToLowerInvariant();
        var rect=info.BoundingRectangle;
        if(rect.IsEmpty||rect.Width<80||rect.Height<15)return false;
        bool named=id=="prompt-textarea"||id=="codex-prompt"
            ||name.Contains("message chatgpt")||name.Contains("ask anything")||name.Contains("follow up")||name.Contains("follow-up")
            ||name.Contains("ask codex")||name.Contains("发送消息")||name.Contains("向 chatgpt")||name.Contains("询问")
            ||name.Contains("describe a task")||name.Contains("后续")||name.Contains("添加说明");
        if(named)return true;
        // The installed Windows composer has role=textbox and aria-multiline=true,
        // and may expose neither an accessible name nor its HTML class through UIA.
        // Accept an unnamed multiline editor only in the lower main chat area.
        var host=root.Current.BoundingRectangle;
        bool richEditor=cls.Contains("prosemirror")||cls.Contains("tiptap");
        if((info.ControlType!=ControlType.Edit&&!richEditor)||(!richEditor&&name.Length!=0)||host.IsEmpty)return false;
        if(rect.Width<220||rect.Height<32||rect.Height>host.Height*0.45)return false;
        return rect.Bottom>host.Top+host.Height*0.62&&rect.Left<host.Left+host.Width*0.63
            &&rect.Left>=host.Left&&rect.Right<=host.Right;
    }
}

internal sealed class Helper : ApplicationContext {
    private readonly Form dispatcher; private readonly NotifyIcon tray; private readonly Native.KeyboardProc callback;
    private IntPtr hook; private bool busy,consumeA; private DateTime nextCapture=DateTime.MinValue;
    private CaptureWindowLease activeWindow;
    private readonly string stopFile=Path.Combine(Program.BaseDirectory,"stop.request");
    private readonly System.Windows.Forms.Timer stopTimer;
    internal Helper() {
        dispatcher=new Form();IntPtr unused=dispatcher.Handle;
        var menu=new ContextMenuStrip();
        var heading=menu.Items.Add("Codex 截图助手 · Ctrl+Alt+A");heading.Enabled=false;
        menu.Items.Add("用法：Codex 前台 → 快捷键 → 拖选",null,delegate{ShowHelp();});
        var startup=new ToolStripMenuItem("随 Codex 自动启动");
        startup.Checked=StartupIntegration.IsEnabled;
        startup.Click+=delegate{
            try { StartupIntegration.SetEnabled(!startup.Checked);startup.Checked=!startup.Checked;
                if(startup.Checked)StartupIntegration.EnsureWatcher();
            }catch(Exception ex){Notify("设置失败",ex.Message,ToolTipIcon.Warning);}
        };menu.Items.Add(startup);menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出截图助手（本次 Codex 会话）",null,delegate{StartupIntegration.SuspendCurrentSession();ExitThread();});
        tray=new NotifyIcon();tray.Text="Codex 截图助手 · Ctrl+Alt+A";tray.Icon=Program.MakeIcon();tray.ContextMenuStrip=menu;tray.Visible=true;tray.DoubleClick+=delegate{ShowHelp();};
        callback=OnKeyboard;hook=Native.SetWindowsHookEx(Native.WH_KEYBOARD_LL,callback,Native.GetModuleHandle(null),0);
        if(hook==IntPtr.Zero)throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(),"截图快捷键监听安装失败");
        if(File.Exists(stopFile))File.Delete(stopFile);
        stopTimer=new System.Windows.Forms.Timer();stopTimer.Interval=700;stopTimer.Tick+=delegate{if(File.Exists(stopFile)){File.Delete(stopFile);StartupIntegration.SuspendCurrentSession();ExitThread();}};stopTimer.Start();
        Program.Log("started; version=1.2; hook=ok; mode=foreground-only; auto-hide=on");
        Notify("截图助手已启动","Ctrl+Alt+A 自动收起 GPT 后截图，完成或取消后恢复窗口。",ToolTipIcon.Info);
    }
    private void ShowHelp(){MessageBox.Show("1. 打开 Codex 后，截图助手会自动运行。\n2. 按 Ctrl+Alt+A，GPT 窗口自动收起，再拖选截图范围。\n3. 松开鼠标后恢复窗口并附加图片，再按发送。\n\nEsc / 右键取消，也会恢复窗口。\n若无法识别输入框，图片保留在剪贴板，点输入框按 Ctrl+V。\n托盘右键可关闭“随 Codex 自动启动”。\n手动退出会暂停本次会话的自动拉起，重新打开 Codex 后恢复。","Codex 截图助手",MessageBoxButtons.OK,MessageBoxIcon.Information);}
    private IntPtr OnKeyboard(int code,IntPtr wParam,IntPtr lParam) {
        if(code>=0) {
            var k=(Native.KBD)Marshal.PtrToStructure(lParam,typeof(Native.KBD)); int msg=wParam.ToInt32();
            bool down=msg==Native.WM_KEYDOWN||msg==Native.WM_SYSKEYDOWN;
            bool up=msg==Native.WM_KEYUP||msg==Native.WM_SYSKEYUP;
            if(k.vk==0x41&&(k.flags&0x10)==0) {
                if(up&&consumeA){consumeA=false;return new IntPtr(1);}
                if(down&&consumeA)return new IntPtr(1);
                if(down&&!busy&&DateTime.UtcNow>=nextCapture&&Native.Down(0x11)&&Native.Down(0x12)&&!Native.Down(0x10)&&!Native.Down(0x5B)&&!Native.Down(0x5C)) {
                    IntPtr target=Native.GetForegroundWindow();
                    if(Identity.IsCodex(target)) {
                        consumeA=true;busy=true;dispatcher.BeginInvoke(new Action(delegate{BeginCapture(target);}));return new IntPtr(1);
                    }
                }
            }
        }
        return Native.CallNextHookEx(hook,code,wParam,lParam);
    }
    private async void BeginCapture(IntPtr target) {
        CaptureWindowLease sourceWindow=null;
        try {
            // Wait for the real hotkey keys to be released; do not inject key-up events.
            for(int n=0;n<150&&(Native.Down(0x11)||Native.Down(0x12)||Native.Down(0x41));n++)await Task.Delay(20);
            if(Native.Down(0x11)||Native.Down(0x12)||Native.Down(0x41))return;
            if(!Identity.IsCodex(target)||Native.GetForegroundWindow()!=target)return;
            sourceWindow=new CaptureWindowLease(target);activeWindow=sourceWindow;
            await sourceWindow.MinimizeAsync();
            Program.Log("source-minimized");
            Rectangle desktop=SystemInformation.VirtualScreen;
            using(var original=new Bitmap(desktop.Width,desktop.Height,PixelFormat.Format32bppArgb)) {
                using(var g=Graphics.FromImage(original))g.CopyFromScreen(desktop.Location,Point.Empty,desktop.Size,CopyPixelOperation.SourceCopy);
                Rectangle selection;
                using(var overlay=new CaptureOverlay(original,desktop)) {
                    if(overlay.ShowDialog()!=DialogResult.OK)return;
                    selection=overlay.Selected;
                }
                using(var cropped=original.Clone(selection,PixelFormat.Format32bppArgb)) {
                    var data=new DataObject();
                    data.SetData(DataFormats.Bitmap,true,cropped);
                    using(var png=new MemoryStream()) {
                        cropped.Save(png,ImageFormat.Png);png.Position=0;data.SetData("PNG",false,png);
                        Clipboard.SetDataObject(data,true,8,80);
                    }
                    Program.Log("capture "+selection.Width+"x"+selection.Height);
                    uint clipSequence=Native.GetClipboardSequenceNumber();
                    if(!Native.IsWindow(target)||!Identity.IsCodex(target)){Notify("截图已复制","原 Codex 窗口已关闭，截图保留在剪贴板。",ToolTipIcon.Info);return;}
                    sourceWindow.Restore();Program.Log("source-restored");
                    await Task.Delay(180);
                    if(Native.GetForegroundWindow()!=target){Notify("截图已复制","请返回 Codex 输入框按 Ctrl+V。",ToolTipIcon.Info);return;}
                    var lookup=Task.Run(delegate{return FocusTarget.Locate(target);});
                    var completed=await Task.WhenAny(lookup,Task.Delay(900));
                    FocusTarget focus=completed==lookup?lookup.Result:null;
                    if(Native.GetForegroundWindow()!=target)return;
                    bool focused=false;
                    if(focus!=null&&focus.Editor!=null) {
                        var focusTask=Task.Run(delegate{try{focus.Editor.SetFocus();return true;}catch{return false;}});
                        if(await Task.WhenAny(focusTask,Task.Delay(600))==focusTask)focused=focusTask.Result;
                    }
                    if(!focused){Notify("截图已复制","未识别到聊天输入框。请点输入框按 Ctrl+V。",ToolTipIcon.Info);Program.Log("clipboard-only: composer unavailable");return;}
                    await Task.Delay(100);
                    if(Native.GetForegroundWindow()!=target||Native.GetClipboardSequenceNumber()!=clipSequence)return;
                    // Verify focus belongs to the same editor and never submit Enter.
                    var verify=Task.Run(delegate{try{return Automation.Compare(AutomationElement.FocusedElement,focus.Editor);}catch{return false;}});
                    if(await Task.WhenAny(verify,Task.Delay(500))!=verify||!verify.Result){Notify("截图已复制","输入焦点已变化，请点聊天输入框后 Ctrl+V。",ToolTipIcon.Info);return;}
                    if(Native.GetForegroundWindow()==target&&Native.Paste())Program.Log("paste-sent; no-submit");
                    else Notify("截图已复制","请点聊天输入框按 Ctrl+V。",ToolTipIcon.Info);
                }
            }
        } catch(Exception ex){Program.Log("capture-error "+ex.GetType().Name);Notify("截图未完成",ex.Message,ToolTipIcon.Warning);}
        finally {
            if(sourceWindow!=null){sourceWindow.Restore();if(activeWindow==sourceWindow)activeWindow=null;}
            busy=false;nextCapture=DateTime.UtcNow.AddMilliseconds(250);
        }
    }
    private void Notify(string title,string text,ToolTipIcon icon){tray.ShowBalloonTip(2500,title,text,icon);}
    protected override void ExitThreadCore() {
        if(activeWindow!=null){activeWindow.Restore();activeWindow=null;}
        stopTimer.Stop();stopTimer.Dispose();if(hook!=IntPtr.Zero){Native.UnhookWindowsHookEx(hook);hook=IntPtr.Zero;}
        tray.Visible=false;tray.Icon.Dispose();tray.Dispose();dispatcher.Dispose();Program.Log("stopped");base.ExitThreadCore();
    }
}

internal static class Program {
    internal static readonly string BaseDirectory=AppDomain.CurrentDomain.BaseDirectory;
    internal static void Log(string line){try{File.AppendAllText(Path.Combine(BaseDirectory,"status.log"),DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ")+line+Environment.NewLine,Encoding.UTF8);}catch{}}
    internal static Icon MakeIcon() {
        using(var bitmap=new Bitmap(32,32))using(var g=Graphics.FromImage(bitmap)) {
            g.SmoothingMode=SmoothingMode.AntiAlias;g.Clear(Color.Transparent);
            using(var bg=new SolidBrush(Color.FromArgb(29,33,39)))g.FillEllipse(bg,1,1,30,30);
            using(var pen=new Pen(Color.FromArgb(63,219,180),2)) {
                g.DrawLines(pen,new Point[]{new Point(8,14),new Point(8,8),new Point(14,8)});
                g.DrawLines(pen,new Point[]{new Point(18,8),new Point(24,8),new Point(24,14)});
                g.DrawLines(pen,new Point[]{new Point(8,18),new Point(8,24),new Point(14,24)});
                g.DrawLines(pen,new Point[]{new Point(18,24),new Point(24,24),new Point(24,18)});
            }
            IntPtr handle=bitmap.GetHicon();try{return (Icon)Icon.FromHandle(handle).Clone();}finally{DestroyIcon(handle);}
        }
    }
    [DllImport("user32.dll")]private static extern bool DestroyIcon(IntPtr icon);
    [STAThread]private static void Main(string[] args) {
        try{Native.SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{}
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        if(args.Length>0&&args[0]=="--self-test"){SelfTest();return;}
        if(args.Length>0&&args[0]=="--preview"){Preview();return;}
        if(args.Length>0&&args[0]=="--window-test"){WindowTest();return;}
        if(args.Length>0&&args[0]=="--watcher-test"){StartupIntegration.SelfTest();return;}
        if(args.Length>0&&args[0]=="--watch-codex"){StartupIntegration.RunWatcher();return;}
        if(args.Length>0&&args[0]=="--launch-codex"){StartupIntegration.LaunchCodex();return;}
        bool created;using(var mutex=new Mutex(true,@"Local\CodexScreenshotHelper.v1",out created)) {
            if(!created)return;
            StartupIntegration.ClearPause();
            try{Application.Run(new Helper());}catch(Exception ex){Log("fatal "+ex);MessageBox.Show(ex.Message,"Codex 截图助手",MessageBoxButtons.OK,MessageBoxIcon.Error);}
        }
    }
    private static void Assert(bool value,string message){if(!value)throw new Exception("FAIL: "+message);}
    private static void WindowTest() {
        var checks=new List<string>();
        using(var fixture=new Form()) {
            fixture.Text="截图助手 · 窗口收起与恢复测试";fixture.StartPosition=FormStartPosition.Manual;
            fixture.Bounds=new Rectangle(160,160,600,240);
            fixture.Shown+=async delegate {
                try {
                    await Task.Delay(100);
                    var before=new Native.WINDOWPLACEMENT();before.length=(uint)Marshal.SizeOf(typeof(Native.WINDOWPLACEMENT));
                    Native.GetWindowPlacement(fixture.Handle,ref before);
                    using(var lease=new CaptureWindowLease(fixture.Handle)) {
                        await lease.MinimizeAsync();Assert(Native.IsIconic(fixture.Handle),"normal window minimized");
                        lease.Restore();lease.Restore();
                    }
                    await Task.Delay(100);
                    var after=new Native.WINDOWPLACEMENT();after.length=before.length;Native.GetWindowPlacement(fixture.Handle,ref after);
                    Assert(!Native.IsIconic(fixture.Handle)&&after.showCmd==before.showCmd,"normal state restored");
                    Assert(after.normalPosition.Left==before.normalPosition.Left&&after.normalPosition.Top==before.normalPosition.Top
                        &&after.normalPosition.Right==before.normalPosition.Right&&after.normalPosition.Bottom==before.normalPosition.Bottom,"position and size preserved");
                    checks.Add("PASS: normal window minimizes, restores, and preserves position/size");
                    fixture.WindowState=FormWindowState.Maximized;await Task.Delay(120);
                    try {
                        using(var lease=new CaptureWindowLease(fixture.Handle)) {
                            await lease.MinimizeAsync();Assert(Native.IsIconic(fixture.Handle),"maximized window minimized");
                            throw new OperationCanceledException("simulate cancelled capture");
                        }
                    }catch(OperationCanceledException){}
                    await Task.Delay(100);
                    Native.GetWindowPlacement(fixture.Handle,ref after);
                    Assert(!Native.IsIconic(fixture.Handle)&&after.showCmd==3,"maximized state restored on cancellation");
                    checks.Add("PASS: maximized window restores after cancelled capture");
                    checks.Add("PASS: recovery runs on exception and is safe to call repeatedly");
                } catch(Exception ex){checks.Add(ex.ToString());Environment.ExitCode=1;}
                finally {File.WriteAllLines(Path.Combine(BaseDirectory,"window-test.txt"),checks,Encoding.UTF8);fixture.Close();}
            };
            Application.Run(fixture);
        }
    }
    private static void SelfTest() {
        var checks=new List<string>();
        try {
            Assert(Identity.TrustedPath(@"C:\Program Files\WindowsApps\OpenAI.Codex_26.1_x64__2p2nqsd0c76g0\app\ChatGPT.exe"),"Codex package");checks.Add("PASS: Codex packaged app detection");
            Assert(!Identity.TrustedPath(@"C:\Other\ChatGPT.exe")&&!Identity.TrustedPath(@"C:\Other\Codex.exe")&&!Identity.TrustedPath(@"C:\Windows\notepad.exe"),"foreign app rejection");checks.Add("PASS: other app paths rejected");
            var size=new Size(1920,1080);Assert(Geometry.Selection(new Point(400,300),new Point(20,10),size)==new Rectangle(20,10,380,290),"reverse selection");checks.Add("PASS: drag in reverse direction");
            Assert(Geometry.Selection(new Point(-200,-30),new Point(3000,2000),size)==new Rectangle(0,0,1920,1080),"clamping");checks.Add("PASS: off-screen selection clamps");
            Assert(Geometry.Selection(new Point(50,50),new Point(50,50),size).IsEmpty==false,"zero rectangle position");
            Assert(Geometry.Selection(new Point(50,50),new Point(50,50),size).Width==0,"empty drag");checks.Add("PASS: empty drag width is zero");
            using(var image=new Bitmap(100,100,PixelFormat.Format32bppArgb)){
                using(var g=Graphics.FromImage(image)){g.Clear(Color.Red);g.FillRectangle(Brushes.Lime,20,30,40,50);}
                using(var crop=image.Clone(new Rectangle(20,30,40,50),PixelFormat.Format32bppArgb)){
                    Assert(crop.Width==40&&crop.Height==50&&crop.GetPixel(0,0).ToArgb()==Color.Lime.ToArgb(),"crop pixels");
                    using(var stream=new MemoryStream()){crop.Save(stream,ImageFormat.Png);Assert(stream.Length>0,"PNG encode");}
                }
            }checks.Add("PASS: exact crop size, source pixels and PNG encoding");
            Assert(Marshal.SizeOf(typeof(Native.INPUT))==(IntPtr.Size==8?40:28),"SendInput ABI");checks.Add("PASS: native input ABI");
            checks.Add("PASS: all component tests passed; live Codex paste requires user check");
        } catch(Exception ex){checks.Add(ex.ToString());Environment.ExitCode=1;}
        File.WriteAllLines(Path.Combine(BaseDirectory,"self-test.txt"),checks,Encoding.UTF8);
    }
    private static void Preview() {
        using(var image=new Bitmap(1100,650)) {
            using(var g=Graphics.FromImage(image)) {
                g.Clear(Color.FromArgb(239,242,247));
                using(var font=new Font("Microsoft YaHei UI",25))g.DrawString("Codex 截图助手",font,Brushes.Black,70,80);
                using(var font=new Font("Microsoft YaHei UI",13))g.DrawString("测试画布 · 拖选区域验证尺寸与像素\nEsc / 右键可取消，测试不会发送到 Codex。",font,Brushes.DimGray,70,150);
                g.FillRectangle(Brushes.MediumSeaGreen,180,280,400,200);
            }
            using(var overlay=new CaptureOverlay(image,new Rectangle(100,100,1100,650))) {
                if(overlay.ShowDialog()==DialogResult.OK) {
                    using(var crop=image.Clone(overlay.Selected,PixelFormat.Format32bppArgb))crop.Save(Path.Combine(BaseDirectory,"preview-crop.png"),ImageFormat.Png);
                    File.WriteAllText(Path.Combine(BaseDirectory,"preview-result.txt"),overlay.Selected.ToString());
                }else File.WriteAllText(Path.Combine(BaseDirectory,"preview-result.txt"),"cancelled");
            }
        }
    }
}
}
