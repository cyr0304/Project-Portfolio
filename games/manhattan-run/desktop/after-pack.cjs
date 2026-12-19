const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
module.exports=async context=>{
 if(context.electronPlatformName!=='win32')return;
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'counsel-icon-')),exe=path.join(directory,'CounselRun.exe'),icon=path.join(directory,'icon.ico');
 const target=path.join(context.appOutDir,'CounselRun.exe');
 try{fs.copyFileSync(target,exe);fs.copyFileSync(path.join(__dirname,'build','icon.ico'),icon);const version=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8')).version;const result=spawnSync(process.env.COUNSEL_RCEDIT,[exe,'--set-icon',icon,'--set-file-version',version,'--set-product-version',version,'--set-version-string','ProductName','曼哈顿律师跑酷','--set-version-string','FileDescription','曼哈顿律师跑酷 · 城市追逐篇','--set-version-string','CompanyName','Counsel Games'],{windowsHide:true,stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)throw new Error('Unable to set executable resources');fs.copyFileSync(exe,target);}finally{const resolved=path.resolve(directory);if(resolved.startsWith(path.join(os.tmpdir(),'counsel-icon-')))fs.rmSync(resolved,{recursive:true,force:true});}
};
