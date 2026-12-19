const {app,BrowserWindow,Menu,ipcMain,shell,dialog}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {RecordStore}=require('./record-store.cjs');
const root=path.resolve(__dirname,'..'),index=path.join(root,'dist','index.html'),recordsPage=path.join(root,'dist','records.html');
const smoke=process.argv.includes('--smoke');const arg=name=>process.argv.find(a=>a.startsWith(name+'='))?.slice(name.length+1);
app.setName('曼哈顿律师跑酷');
const userDirectory=smoke?path.resolve(arg('--smoke-data')||fs.mkdtempSync(path.join(app.getPath('temp'),'counsel-qa-'))):path.join(app.getPath('appData'),'ManhattanCounselRun');fs.mkdirSync(userDirectory,{recursive:true});app.setPath('userData',userDirectory);
let gameWindow=null,recordsWindow=null,store=null;
const windows=new Set(),errors=[];
function allowed(event){const win=BrowserWindow.fromWebContents(event.sender);if(!windows.has(win))throw new Error('Unknown sender');const url=event.senderFrame?.url||event.sender.getURL();if(![index,recordsPage].some(f=>url===pathToFileURL(f).href))throw new Error('Invalid sender URL');}
function broadcast(){const state=store.status();for(const win of windows)if(!win.isDestroyed())win.webContents.send('records:changed',state);}
function protect(win){windows.add(win);win.on('closed',()=>windows.delete(win));win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(e,url)=>{if(![index,recordsPage].some(f=>url===pathToFileURL(f).href))e.preventDefault();});win.webContents.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));win.webContents.on('render-process-gone',(_event,details)=>{if(win===gameWindow&&details.reason!=='clean-exit')store?.finishActive('interrupted');});win.webContents.on('console-message',(details,legacyLevel,legacyMessage)=>{if(details?.level==='error'||legacyLevel===3)errors.push(details.message||legacyMessage);});}
function options(width,height){return {width,height,minWidth:smoke?320:960,minHeight:smoke?480:640,show:false,backgroundColor:'#233a2f',icon:path.join(__dirname,'build','icon.ico'),webPreferences:{preload:path.join(__dirname,'preload.cjs'),additionalArguments:smoke?['--counsel-qa']:[],contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,offscreen:smoke,devTools:!app.isPackaged}};}
function makeGame(){const win=new BrowserWindow({...options(1360,880),title:'曼哈顿律师跑酷 · 城市追逐篇'});gameWindow=win;protect(win);win.on('closed',()=>{store?.finishActive('closed');if(gameWindow===win)gameWindow=null;if(!smoke&&recordsWindow&&!recordsWindow.isDestroyed())recordsWindow.close();});win.once('ready-to-show',()=>{if(!smoke)win.show();});win.loadFile(index);return win;}
function openDashboard(){gameWindow?.webContents.send('game:command','pause');if(recordsWindow&&!recordsWindow.isDestroyed()){recordsWindow.show();recordsWindow.focus();return;}
 const win=new BrowserWindow({...options(1120,800),title:'游玩记录 · 曼哈顿律师跑酷',parent:gameWindow??undefined});recordsWindow=win;protect(win);win.on('closed',()=>{if(recordsWindow===win)recordsWindow=null;});win.once('ready-to-show',()=>{if(!smoke)win.show();});win.loadFile(recordsPage);
}
function ipc(){const handler=(name,fn)=>ipcMain.handle(name,async(event,...args)=>{allowed(event);try{return await fn(...args);}catch(error){store.error='记录操作失败：'+error.message;broadcast();throw error;}});
 handler('records:status',()=>store.status());handler('records:record',packet=>{const s=store.record(packet);broadcast();return s;});handler('records:history',()=>store.history());handler('records:events',id=>store.events(id));handler('records:enabled',enabled=>{const s=store.setEnabled(enabled);broadcast();return s;});handler('records:export',format=>store.exportRecords(format));handler('records:open',()=>{openDashboard();return true;});handler('records:folder',()=>shell.openPath(store.directory));handler('records:exports-folder',()=>{fs.mkdirSync(store.exportDirectory,{recursive:true});return shell.openPath(store.exportDirectory);});
 ipcMain.on('records:exit',(event,packet)=>{try{allowed(event);event.returnValue=store.record(packet);broadcast();}catch(error){event.returnValue={enabled:false,error:error.message};}});
}
function menu(){Menu.setApplicationMenu(Menu.buildFromTemplate([
 {label:'游戏',submenu:[{label:'回到首页',accelerator:'Alt+Home',click:()=>gameWindow?.webContents.send('game:command','home')},{label:'暂停 / 继续',accelerator:'P',click:()=>gameWindow?.webContents.send('game:command','togglePause')},{type:'separator'},{role:'quit',label:'退出'}]},
 {label:'数据记录',submenu:[{label:'查看游玩记录',accelerator:'Ctrl+R',click:openDashboard},{label:'打开记录文件夹',click:()=>shell.openPath(store.directory)}]},
 {label:'显示',submenu:[{role:'togglefullscreen',label:'全屏',accelerator:'F11'},{role:'resetZoom',label:'恢复缩放'}]},
 {label:'帮助',submenu:[{label:'关于',click:()=>dialog.showMessageBox(gameWindow,{title:'曼哈顿律师跑酷',message:'曼哈顿律师跑酷 '+app.getVersion(),detail:'城市追逐篇 · Windows 离线版\n本地数据记录默认开启，可在“数据记录”中查看、导出或暂停。',buttons:['确定']})}]}
 ]));}
app.on('window-all-closed',()=>{if(!smoke)app.quit();});app.on('before-quit',()=>store?.finishActive('closed'));
if(!smoke&&!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('second-instance',()=>{if(gameWindow){if(gameWindow.isMinimized())gameWindow.restore();gameWindow.show();gameWindow.focus();}});
 app.whenReady().then(async()=>{try{store=new RecordStore(path.join(app.getPath('userData'),'records'));if(process.argv.includes('--enable-recording'))store.setEnabled(true);if(process.argv.includes('--configure-only')){app.exit(0);return;}ipc();menu();makeGame();if(smoke){await require('./smoke.cjs').run({app,makeGame,openDashboard,getGame:()=>gameWindow,getDashboard:()=>recordsWindow,store,errors,root,reportPath:arg('--smoke-report')});}}catch(error){if(smoke){console.error(error.stack);app.exit(1);}else{dialog.showErrorBox('游戏启动失败',error.message);app.quit();}}});
}
