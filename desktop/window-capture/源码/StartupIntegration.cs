using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace CodexScreenshot {
internal static class StartupIntegration {
    internal const string TaskName="CodexScreenshotWatcher";
    internal const string RunName="CodexScreenshotHelper";
    private static readonly string PauseFile=Path.Combine(Program.BaseDirectory,"paused-session.txt");
    private static readonly string EnabledFile=Path.Combine(Program.BaseDirectory,"autostart.enabled");
    private const string HelperMutex=@"Local\CodexScreenshotHelper.v1";
    private const string WatcherMutex=@"Local\CodexScreenshotWatcher.v1";
    internal static string StartupCommand { get{return "\""+Application.ExecutablePath+"\" --watch-codex";} }
    internal static bool IsEnabled {
        get {try{return File.ReadAllText(EnabledFile).Trim()=="1";}catch{return false;}}
    }
    internal static void SetEnabled(bool enabled) {
        File.WriteAllText(EnabledFile,enabled?"1":"0");
        WriteStartupValue(enabled);
        if(enabled)ClearPause();
    }
    private static void WriteStartupValue(bool enabled) {
        using(var key=Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")) {
            if(enabled)key.SetValue(RunName,StartupCommand);else key.DeleteValue(RunName,false);
        }
    }
    // Inspect process identity only. No UI navigation or conversation content is read.
    internal static int CodexSession() {
        foreach(string name in new string[]{"ChatGPT","Codex"}) {
            foreach(var process in Process.GetProcessesByName(name))using(process) {
                try {IntPtr window=process.MainWindowHandle;if(window!=IntPtr.Zero&&Identity.IsCodex(window))return process.Id;}catch{}
            }
        }
        return 0;
    }
    internal static bool HelperRunning { get{return MutexExists(HelperMutex);} }
    private static bool MutexExists(string name) {
        try {using(var existing=Mutex.OpenExisting(name))return true;}catch(WaitHandleCannotBeOpenedException){return false;}
    }
    internal static void ClearPause(){try{if(File.Exists(PauseFile))File.Delete(PauseFile);}catch{}}
    internal static int PausedSession {
        get {try {int id;return Int32.TryParse(File.ReadAllText(PauseFile),out id)?id:0;}catch{return 0;}}
    }
    internal static void SuspendCurrentSession(){try{File.WriteAllText(PauseFile,CodexSession().ToString());}catch{}}
    internal static void StartHelper() {
        var start=new ProcessStartInfo(Application.ExecutablePath){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Program.BaseDirectory};
        using(var child=Process.Start(start)){}
    }
    internal static void EnsureWatcher() {
        if(MutexExists(WatcherMutex))return;
        // Task Scheduler owns the watcher independently of the Codex process tree.
        try {
            var start=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"schtasks.exe"),"/Run /TN \""+TaskName+"\""){
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
            using(var scheduled=Process.Start(start)) {
                scheduled.StandardOutput.ReadToEnd();scheduled.StandardError.ReadToEnd();
                if(scheduled.WaitForExit(2500)&&scheduled.ExitCode==0)return;
            }
        }catch{}
        var fallback=new ProcessStartInfo(Application.ExecutablePath,"--watch-codex"){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Program.BaseDirectory};
        using(var child=Process.Start(fallback)){}
    }
    internal static void LaunchCodex() {
        try {
            ClearPause();
            if(IsEnabled){EnsureWatcher();if(!HelperRunning)StartHelper();}
            using(var activation=Process.Start(new ProcessStartInfo("explorer.exe","shell:AppsFolder\\"+Identity.AppId){UseShellExecute=true})){}
        }catch(Exception ex){Program.Log("launcher-error "+ex.GetType().Name);MessageBox.Show(ex.Message,"Codex 启动器",MessageBoxButtons.OK,MessageBoxIcon.Error);}
    }
    internal static void RunWatcher() {
        if(!IsEnabled)return;
        bool created;using(var gate=new Mutex(true,WatcherMutex,out created)) {
            if(!created)return;
            // Write from the interactive Windows task as well, so logon uses
            // the user's actual registry view rather than a parent host's view.
            try{WriteStartupValue(true);}catch(Exception ex){Program.Log("startup-registry "+ex.GetType().Name);}
            using(var watcher=new WatcherContext())Application.Run(watcher);
        }
    }
    internal struct Decision { internal bool ClearPause,Start; }
    internal static Decision Decide(int session,bool helperRunning,int pausedSession) {
        return new Decision {
            ClearPause=pausedSession!=0&&(session==0||session!=pausedSession),
            Start=session!=0&&!helperRunning&&pausedSession!=session
        };
    }
    internal static void SelfTest() {
        var checks=new List<string>();
        try {
            if(Decide(0,false,0).Start)throw new Exception("starts without Codex");
            if(!Decide(100,false,0).Start)throw new Exception("does not start for opened Codex");
            checks.Add("PASS: starting Codex starts the absent screenshot helper");
            if(Decide(100,true,0).Start)throw new Exception("duplicates active helper");
            if(!Decide(100,false,0).Start)throw new Exception("does not recover exited helper");
            checks.Add("PASS: no duplicate helper; unexpected exit is recoverable");
            if(Decide(100,false,100).Start)throw new Exception("ignores manual exit");
            if(!Decide(101,false,100).Start||!Decide(101,false,100).ClearPause)throw new Exception("does not resume on new app session");
            if(!Decide(0,false,100).ClearPause)throw new Exception("does not clear pause when app closes");
            checks.Add("PASS: manual exit is respected until Codex is reopened");
        }catch(Exception ex){checks.Add("FAIL: "+ex.Message);Environment.ExitCode=1;}
        File.WriteAllLines(Path.Combine(Program.BaseDirectory,"watcher-test.txt"),checks,Encoding.UTF8);
    }
    private sealed class WatcherContext : ApplicationContext {
        private readonly System.Windows.Forms.Timer timer;
        private DateTime nextAttempt=DateTime.MinValue;
        private readonly string stopFile=Path.Combine(Program.BaseDirectory,"watcher-stop.request");
        internal WatcherContext() {
            timer=new System.Windows.Forms.Timer();timer.Interval=1500;timer.Tick+=delegate{Check();};timer.Start();
            Program.Log("watcher-started; version=1.2; interval=1500ms");
            Check();
        }
        private void Check() {
            try {
                if(File.Exists(stopFile)){File.Delete(stopFile);ExitThread();return;}
                if(!IsEnabled){ExitThread();return;}
                int session=CodexSession();
                var decision=Decide(session,HelperRunning,PausedSession);
                if(decision.ClearPause)ClearPause();
                if(decision.Start&&DateTime.UtcNow>=nextAttempt) {
                    nextAttempt=DateTime.UtcNow.AddSeconds(6);
                    Program.Log("watcher-start-helper; codex-pid="+session);StartHelper();
                }
            }catch(Exception ex){nextAttempt=DateTime.UtcNow.AddSeconds(15);Program.Log("watcher-error "+ex.GetType().Name);}
        }
        protected override void ExitThreadCore(){timer.Stop();timer.Dispose();Program.Log("watcher-stopped");base.ExitThreadCore();}
    }
}
}
