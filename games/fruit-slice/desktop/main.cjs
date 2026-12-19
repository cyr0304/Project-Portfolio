const {app,BrowserWindow,ipcMain,dialog,protocol,net,Menu}=require('electron');
const path=require('node:path');const fs=require('node:fs');const {pathToFileURL}=require('node:url');
const {RecordStore}=require('./record-store.cjs');
const smoke=process.argv.includes('--smoke');
const arg=name=>process.argv.find(a=>a.startsWith(name+'='))?.slice(name.length+1);
if(smoke){const dir=arg('--smoke-dir');if(!dir||!path.isAbsolute(dir))throw new Error('--smoke requires an absolute --smoke-dir');app.setPath('userData',path.join(dir,'profile'));}
else app.setPath('userData',path.join(app.getPath('appData'),'SuikaFruitSlice'));
protocol.registerSchemesAsPrivileged([{scheme:'suika',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
if(!smoke&&!app.requestSingleInstanceLock()){app.quit();return;}
let win,store,storeError=null,closing=false;
function validateSender(event){if(!event.senderFrame?.url.startsWith('suika://app/'))throw new Error('Invalid sender');}
function result(fn){try{return {ok:true,data:fn()};}catch(e){return {ok:false,error:e.message};}}
async function createWindow(){
  win=new BrowserWindow({width:1380,height:900,minWidth:800,minHeight:550,title:'西瓜切水果',backgroundColor:'#101b17',icon:path.join(__dirname,'icon.ico'),show:!smoke,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:!smoke,offscreen:smoke}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(e,url)=>{if(!url.startsWith('suika://app/'))e.preventDefault();});
  win.on('close',e=>{
    if(closing)return;e.preventDefault();closing=true;
    Promise.race([win.webContents.executeJavaScript('window.suikaLifecycle?.close()'),new Promise(resolve=>setTimeout(resolve,2500))]).catch(()=>{}).finally(()=>{win.destroy();app.quit();});
  });
  await win.loadURL('suika://app/index.html'+(smoke?'?qa=1':''));
  if(storeError&&!smoke)dialog.showMessageBox(win,{type:'error',title:'记录暂时无法读取',message:'游戏仍可游玩，历史文件已保留。',detail:storeError});
  if(smoke)require('./smoke.cjs').run({app,win,store,directory:arg('--smoke-dir'),phase:arg('--smoke-phase')||'play'}).catch(e=>{fs.mkdirSync(arg('--smoke-dir'),{recursive:true});fs.writeFileSync(path.join(arg('--smoke-dir'),'smoke-error.txt'),e.stack);app.exit(1);});
}
app.whenReady().then(async()=>{
  const root=path.resolve(__dirname,'../dist');
  protocol.handle('suika',request=>{
    const u=new URL(request.url);if(u.hostname!=='app')return new Response('Forbidden',{status:403});
    let name;try{name=decodeURIComponent(u.pathname);}catch{return new Response('Bad request',{status:400});}
    const file=path.resolve(root,'.'+(name==='/'?'/index.html':name));if(!file.startsWith(root+path.sep))return new Response('Forbidden',{status:403});
    return net.fetch(pathToFileURL(file).href);
  });
  try{store=new RecordStore(path.join(app.getPath('userData'),'records'));}catch(e){storeError=e.message;}
  const getStore=()=>{if(!store)throw new Error(storeError||'记录存储不可用');return store;};
  ipcMain.handle('records:write',(e,r)=>{validateSender(e);return result(()=>getStore().upsert(r));});
  ipcMain.on('records:finish',(e,r)=>{try{validateSender(e);e.returnValue=result(()=>getStore().upsert(r));}catch(error){e.returnValue={ok:false,error:error.message};}});
  ipcMain.handle('records:list',e=>{validateSender(e);return result(()=>getStore().list());});
  ipcMain.handle('records:export',async(e,format)=>{
    validateSender(e);if(!['csv','json'].includes(format))return {ok:false,error:'不支持的导出格式'};
    try{const target=smoke?{filePath:path.join(arg('--smoke-dir'),'records-export.'+format)}:await dialog.showSaveDialog(win,{title:'导出游戏记录',defaultPath:path.join(app.getPath('documents'),'西瓜切水果-游戏记录.'+format),filters:[{name:format.toUpperCase(),extensions:[format]}]});if(target.canceled)return {ok:true,canceled:true};fs.writeFileSync(target.filePath,format==='csv'?getStore().csv():getStore().json(),'utf8');return {ok:true,path:target.filePath};}catch(error){return {ok:false,error:error.message};}
  });
  Menu.setApplicationMenu(null);await createWindow();
});
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.show();win.focus();}});
app.on('window-all-closed',()=>app.quit());
