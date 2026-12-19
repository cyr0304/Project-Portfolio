import {spawnSync} from 'node:child_process';
import {mkdirSync,existsSync,cpSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root=process.cwd();
const npmDir=path.join(os.homedir(),'Desktop/ZCODE/个人简历/tools/node-v22.9.0-win-x64');
const builderCache=path.join(root,'.sites/builder-cache');
const env={...process.env,PATH:path.dirname(process.execPath)+';'+npmDir+';'+process.env.PATH,CSC_IDENTITY_AUTO_DISCOVERY:'false',ELECTRON_BUILDER_CACHE:builderCache};
const sevenZip=path.join(root,'node_modules/7zip-bin/win/x64/7za.exe');
// The upstream bundle contains macOS symlinks. Windows packaging only needs its Windows tools.
const signTools=path.join(builderCache,'winCodeSign/winCodeSign-2.6.0');
if(!existsSync(path.join(signTools,'rcedit-x64.exe'))){
  const archive=path.join(root,'.sites/winCodeSign-2.6.0.7z');
  if(!existsSync(archive)){const response=await fetch('https://github.com/electron-userland/electron-builder-binaries/releases/download/winCodeSign-2.6.0/winCodeSign-2.6.0.7z');if(!response.ok)throw new Error('Cannot download Windows resource tools');mkdirSync(path.dirname(archive),{recursive:true});writeFileSync(archive,Buffer.from(await response.arrayBuffer()));}
  mkdirSync(signTools,{recursive:true});const unpack=spawnSync(sevenZip,['x',archive,'-o'+signTools,'-xr!darwin','-y'],{stdio:'inherit',env});if(unpack.status!==0)process.exit(unpack.status||1);
}
const electronDir=path.join(root,'.sites/electron-44.7.2');
const cached=path.join(os.homedir(),'AppData/Local/electron/Cache/electron-v44.7.2-win32-x64.zip');
if(!existsSync(path.join(electronDir,'electron.exe'))){
  const installed=path.join(root,'node_modules/electron/dist');
  if(!existsSync(cached)&&existsSync(path.join(installed,'electron.exe'))){mkdirSync(electronDir,{recursive:true});cpSync(installed,electronDir,{recursive:true});}
  else {
  if(!existsSync(cached))throw new Error('Electron 44.7.2 is missing; run npm install without ELECTRON_SKIP_BINARY_DOWNLOAD before building.');
  mkdirSync(electronDir,{recursive:true});
  const unzip=spawnSync(sevenZip,['x',cached,'-o'+electronDir,'-y'],{stdio:'inherit',env});if(unzip.status!==0)process.exit(unzip.status||1);
  }
}
cpSync(electronDir,path.join(root,'node_modules/electron/dist'),{recursive:true});
writeFileSync(path.join(root,'node_modules/electron/path.txt'),'electron.exe');
const build=spawnSync(process.execPath,['node_modules/electron-builder/out/cli/cli.js','--win','nsis','--x64','--config.electronDist='+electronDir,'--config.electronVersion=44.7.2'],{stdio:'inherit',env});
process.exit(build.status||0);
