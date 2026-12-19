const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('suikaDesktop',{
  version:'1.1.0',
  records:{
    write:record=>ipcRenderer.invoke('records:write',record),
    finish:record=>ipcRenderer.sendSync('records:finish',record),
    list:()=>ipcRenderer.invoke('records:list'),
    export:format=>ipcRenderer.invoke('records:export',format),
  }
});
