using System;
using System.IO;
using System.Threading;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using System.Drawing;
class BuddyTyping {
 const string U="user32.dll",id=@"Local\PrismWinterTyping_v1";
 static string root=AppDomain.CurrentDomain.BaseDirectory,flag=Path.Combine(root,"typing.enabled");
 static string[] roles={"arrow","ibeam","hand"};
 static int[] ids={32512,32513,32649};
 [StructLayout(LayoutKind.Sequential)]struct Last {public uint size,time;}
 [DllImport(U)]static extern bool GetLastInputInfo(ref Last v);
 [DllImport(U)]static extern bool GetCursorPos(out Point p);
 [DllImport(U)]static extern short GetAsyncKeyState(int button);
 [DllImport(U,CharSet=CharSet.Unicode)]static extern IntPtr LoadCursorFromFile(string f);
 [DllImport(U)]static extern bool SetSystemCursor(IntPtr h,int role);
 [DllImport(U)]static extern bool DestroyCursor(IntPtr h);
 [DllImport(U)]static extern IntPtr LoadCursor(IntPtr m,int role);
 [DllImport(U)]static extern bool DrawIconEx(IntPtr dc,int x,int y,IntPtr h,int w,int ht,int frame,IntPtr brush,int flags);
 [DllImport(U)]static extern bool SystemParametersInfo(int n,int p,out int v,int f);
 [DllImport(U,EntryPoint="SystemParametersInfoW")]static extern bool SetOption(int n,int p,IntPtr v,int f);
 static string Theme(){
 string path=Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Cursors","Arrow","") as string;
 foreach(string t in new[]{"clawd","cat","dragon","whale"})if(String.Equals(path,Path.Combine(root,t,"arrow.ani"),StringComparison.OrdinalIgnoreCase))return t;
 return null;
 }
 static string FileFor(string t,int i,bool active){return Path.Combine(active?Path.Combine(root,"typing"):root,t,roles[i]+".ani");}
 static bool Apply(string t,bool active){
 if(t==null||t!=Theme())return false;
 bool ok=true;
 for(int i=0;i<3;i++){
 IntPtr h=LoadCursorFromFile(FileFor(t,i,active));
 if(h==IntPtr.Zero){ok=false;continue;}
 if(!SetSystemCursor(h,ids[i]))ok=false;
 }
 return ok;
 }
 static int Hash(IntPtr h,int f){
 using(Bitmap b=new Bitmap(32,32)){
 using(Graphics g=Graphics.FromImage(b)){
 var dc=g.GetHdc();bool ok=DrawIconEx(dc,0,0,h,32,32,f,IntPtr.Zero,3);g.ReleaseHdc(dc);if(!ok)return 0;}
 int sum=17;for(int y=0;y<32;y++)for(int x=0;x<32;x++)sum=unchecked(sum*31+b.GetPixel(x,y).ToArgb());return sum;}
 }
 static int Test(){
 string t=Theme();int vanish;SystemParametersInfo(0x1020,0,out vanish,0);string s="vanish="+vanish+" ";
 try{
 foreach(var name in new[]{"clawd","cat","dragon","whale"})for(int i=0;i<3;i++){
 var h=LoadCursorFromFile(FileFor(name,i,true));if(h==IntPtr.Zero||Hash(h,0)==Hash(h,1))throw new Exception(name+roles[i]);DestroyCursor(h);}
 foreach(bool on in new[]{true,false}){
 if(!Apply(t,on))throw new Exception("apply");for(int i=0;i<3;i++){
 var h=LoadCursorFromFile(FileFor(t,i,on));var sys=LoadCursor(IntPtr.Zero,ids[i]);
 s+=roles[i]+on+":"+(Hash(h,0)==Hash(sys,0))+"/"+(Hash(sys,0)!=Hash(sys,1))+" ";DestroyCursor(h);}}
 return 0;
 }catch(Exception e){s+=e.Message;return 1;}finally{Apply(t,false);File.WriteAllText(Path.Combine(root,"test.txt"),s);}
 }
 static bool Mouse(){return (GetAsyncKeyState(1)&0x8000)!=0||(GetAsyncKeyState(2)&0x8000)!=0||(GetAsyncKeyState(4)&0x8000)!=0||(GetAsyncKeyState(5)&0x8000)!=0||(GetAsyncKeyState(6)&0x8000)!=0;}
 static int Run(string cmd){
 if(cmd=="test")return Test();
 if(cmd=="off"){File.Delete(flag);using(var stop=new EventWaitHandle(false,EventResetMode.ManualReset,id+"stop")){stop.Set();}return 0;}
 if(cmd=="on"&&Theme()!=null)File.WriteAllText(flag,"1");
 if(!File.Exists(flag)||Theme()==null)return 0;
 bool first;
 using(var mutex=new Mutex(true,id,out first)){
 if(!first)return 0;
 using(var stop=new EventWaitHandle(false,EventResetMode.ManualReset,id+"stop")){
 int vanish;bool changed=SystemParametersInfo(0x1020,0,out vanish,0)&&vanish!=0&&SetOption(0x1021,0,IntPtr.Zero,2);
 Last info=new Last{size=8};GetLastInputInfo(ref info);Point p;GetCursorPos(out p);
 string active=null;uint last=0;bool mouse=false;int checks=0;
 try{
 while(!stop.WaitOne(55)){
 uint now=(uint)Environment.TickCount;
 uint before=info.time;Point prev=p;
 bool fresh=GetLastInputInfo(ref info)&&GetCursorPos(out p)&&info.time!=before;
 if(fresh){
 bool btn=Mouse();
 if(p==prev&&!btn&&!mouse&&unchecked(now-info.time)<180){
 last=info.time;
 if(active==null){active=Theme();if(active==null)break;if(!Apply(active,true)){Apply(active,false);break;}}
 }
 mouse=btn;
 }
 if(active!=null&&unchecked(now-last)>=1000){Apply(active,false);active=null;}
 if(++checks>=38){checks=0;if(!File.Exists(flag)||Theme()==null)break;}
 }
 }finally{if(changed)SetOption(0x1021,0,new IntPtr(1),2);if(active!=null)Apply(active,false);}
 }
 }
 return 0;
 }
 static int Main(string[] args){try{return Run(args.Length==0?"":args[0]);}catch{return 2;}}
}

