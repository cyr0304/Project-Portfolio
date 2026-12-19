import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const local=path.join(root,'node_modules'),reusable=path.resolve(root,'..','行星防御游戏','node_modules');
const modules=fs.existsSync(path.join(local,'electron-builder'))?local:reusable;
if(process.env.npm_execpath){const npmRoot=path.resolve(path.dirname(process.env.npm_execpath),'..','..','..');process.env.Path=npmRoot+path.delimiter+(process.env.Path||process.env.PATH||'');}
const require=createRequire(path.join(modules,'electron-builder','package.json'));
const {build,Platform,Arch}=require('electron-builder');
const electron=JSON.parse(fs.readFileSync(path.join(modules,'electron','package.json'),'utf8'));
const builder=JSON.parse(fs.readFileSync(path.join(modules,'electron-builder','package.json'),'utf8'));
if(electron.version!=='44.7.2'||builder.version!=='26.0.12')throw new Error('Install the pinned Electron and electron-builder versions.');
process.env.COUNSEL_RCEDIT=path.join(modules,'electron-winstaller','vendor','rcedit.exe');
process.env.CSC_IDENTITY_AUTO_DISCOVERY='false';
process.env.ELECTRON_MIRROR??='https://npmmirror.com/mirrors/electron/';
await build({projectDir:root,targets:Platform.WINDOWS.createTarget(['nsis','portable'],Arch.x64),config:{electronVersion:electron.version,electronDist:path.join(modules,'electron','dist')}});
