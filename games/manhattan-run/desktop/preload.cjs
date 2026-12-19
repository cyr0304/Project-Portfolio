const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('runnerRecords',{
 qa:process.argv.includes('--counsel-qa'),
 record:packet=>ipcRenderer.invoke('records:record',packet),
 finishSync:packet=>ipcRenderer.sendSync('records:exit',packet),
 status:()=>ipcRenderer.invoke('records:status'),
 history:()=>ipcRenderer.invoke('records:history'),
 events:id=>ipcRenderer.invoke('records:events',id),
 setEnabled:value=>ipcRenderer.invoke('records:enabled',Boolean(value)),
 exportRecords:format=>ipcRenderer.invoke('records:export',format),
 openDashboard:()=>ipcRenderer.invoke('records:open'),
 openFolder:()=>ipcRenderer.invoke('records:folder'),
 openExports:()=>ipcRenderer.invoke('records:exports-folder'),
 onChanged:callback=>{const fn=(_event,status)=>callback(status);ipcRenderer.on('records:changed',fn);return ()=>ipcRenderer.removeListener('records:changed',fn);},
 onCommand:callback=>{const fn=(_event,command)=>callback(command);ipcRenderer.on('game:command',fn);return ()=>ipcRenderer.removeListener('game:command',fn);}
});
