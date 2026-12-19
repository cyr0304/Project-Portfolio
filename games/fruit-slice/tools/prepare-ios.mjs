import {cpSync,mkdirSync,readFileSync,writeFileSync,existsSync,readdirSync,unlinkSync} from 'node:fs';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
const root=process.cwd(),ios=path.join(root,'ios'),game=path.join(ios,'Suika/Game');
mkdirSync(game,{recursive:true});cpSync(path.join(root,'dist'),game,{recursive:true});
cpSync(path.join(ios,'Suika/ios.css'),path.join(game,'ios.css'));
let html=readFileSync(path.join(game,'index.html'),'utf8').replace('</head>','<link rel="stylesheet" href="./ios.css"></head>').replace('按住鼠标或用手指滑动','用手指滑动').replace('空格 / Esc 暂停','顶部按钮暂停');
writeFileSync(path.join(game,'index.html'),html);
const local=createRequire(import.meta.url);let sharp;
try{sharp=local('sharp');}catch{sharp=createRequire(path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp/package.json'))('sharp');}
const assets=path.join(ios,'Suika/Assets.xcassets'),icon=path.join(assets,'AppIcon.appiconset');mkdirSync(icon,{recursive:true});
// Solid background is required for an iOS app icon; the source icon is project-owned SVG.
await sharp(Buffer.from(readFileSync(path.join(root,'dist/icon.svg'),'utf8'))).resize(1024,1024).flatten({background:'#14241c'}).png().toFile(path.join(icon,'AppIcon.png'));
writeFileSync(path.join(icon,'Contents.json'),JSON.stringify({images:[{filename:'AppIcon.png',idiom:'universal',platform:'ios',size:'1024x1024'}],info:{author:'xcode',version:1}},null,2));
writeFileSync(path.join(assets,'Contents.json'),JSON.stringify({info:{author:'xcode',version:1}},null,2));
const bundle=path.join(root,'.sites/ios-source-export');mkdirSync(bundle,{recursive:true});
const buildDirectory=path.join(ios,'build');
cpSync(ios,path.join(bundle,'ios'),{recursive:true,filter:source=>source!==buildDirectory&&!source.startsWith(buildDirectory+path.sep)&&!source.includes('__pycache__')});
mkdirSync(path.join(bundle,'.github/workflows'),{recursive:true});cpSync(path.join(root,'.github/workflows/ios-unsigned.yml'),path.join(bundle,'.github/workflows/ios-unsigned.yml'));
cpSync(path.join(root,'THIRD_PARTY_NOTICES.md'),path.join(bundle,'THIRD_PARTY_NOTICES.md'));
cpSync(path.join(ios,'README.md'),path.join(bundle,'README.md'));
writeFileSync(path.join(bundle,'.gitignore'),'ios/build/\n*.xcuserstate\nxcuserdata/\n*.p12\n*.mobileprovision\n*.ipa\n');
writeFileSync(path.join(bundle,'.gitattributes'),'* text=auto\n*.sh text eol=lf\n*.yml text eol=lf\n*.py text eol=lf\n');
const forbidden=/\.(p12|jks|keystore|mobileprovision|dpapi|ipa)$/i;
function check(dir){for(const e of readdirSync(dir,{withFileTypes:true})){const name=path.join(dir,e.name);if(e.isDirectory())check(name);else if(forbidden.test(e.name))throw new Error('Private/signing/binary artifact in source export: '+name);}}
check(bundle);
const output=path.join(root,'发布包/iOS');mkdirSync(output,{recursive:true});
const zip=path.join(output,'西瓜切水果-1.3.0-iOS云端构建工程.zip');
const seven=path.join(root,'node_modules/7zip-bin/win/x64/7za.exe');
// Refuse incremental ZIP updates, which can preserve obsolete entries.
if(existsSync(zip)){const history=path.join(root,'.sites/ios-source-history');mkdirSync(history,{recursive:true});cpSync(zip,path.join(history,Date.now()+'.zip'));unlinkSync(zip);}
const r=spawnSync(seven,['a','-tzip',zip,'.','-xr!.git'],{cwd:bundle,encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout);
const hash=createHash('sha256').update(readFileSync(zip)).digest('hex').toUpperCase();writeFileSync(path.join(output,'CHECKSUMS.sha256'),hash+'  '+path.basename(zip)+'\n');
writeFileSync(path.join(output,'状态.json'),JSON.stringify({version:'1.3.0',sourcePrepared:true,sourceArchive: path.basename(zip),xcodeBuildRun:false,ipaGenerated:false,signedForInstallation:false,deviceTested:false,pending:['Connect GitHub and select a repository','Run macOS Xcode build','Sign IPA using personal Apple ID or developer credentials','Install and test on iPhone']},null,2));
console.log(JSON.stringify({sourceArchive:zip,sourceSha256:hash,ipaGenerated:false,cloudWorkflowReady:true},null,2));
