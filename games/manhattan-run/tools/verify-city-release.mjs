import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const root=process.cwd(),modules=path.resolve(root,'../行星防御游戏/node_modules');
const require=createRequire(path.join(modules,'@electron/asar/package.json')),{extractFile}=require('@electron/asar');
const seven=path.join(modules,'7zip-bin/win/x64/7za.exe'),release=path.join(root,'发布包/Windows'),qa=path.join(release,'QA-2.2');fs.mkdirSync(qa,{recursive:true});
const asar=path.join(release,'win-unpacked/resources/app.asar'),hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const report={version:'2.2.0',files:[],archives:[],ok:false};
function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const files=[...walk(path.join(root,'dist')),...['main.cjs','preload.cjs','record-store.cjs','smoke.cjs'].map(f=>path.join(root,'desktop',f))];
for(const file of files){const relative=path.relative(root,file),actual=extractFile(asar,path.normalize(relative)),expected=fs.readFileSync(file);if(!actual.equals(expected))throw Error('Packaged source mismatch: '+relative);report.files.push({file:relative,sha256:hash(actual)});}
const appVersion=JSON.parse(extractFile(asar,'package.json').toString()).version;if(appVersion!=='2.2.0')throw Error('Wrong app version');
for(const kind of ['安装包','免安装版']){
 const name=`曼哈顿律师跑酷-2.2.0-x64-${kind}.exe`,file=path.join(release,name);
 const integrity=spawnSync(seven,['t',file],{maxBuffer:8*1024*1024,encoding:'utf8',windowsHide:true});
 if(![0,1].includes(integrity.status)||!integrity.stdout.includes('Everything is Ok'))throw Error('Archive integrity failed: '+name+' '+integrity.stderr);
 const payload=spawnSync(seven,['e','-so',file,'resources/app.asar'],{maxBuffer:8*1024*1024,windowsHide:true});
 if(![0,1].includes(payload.status)||hash(payload.stdout)!==hash(fs.readFileSync(asar)))throw Error('Embedded app differs: '+name);
 report.archives.push({file:name,bytes:fs.statSync(file).size,sha256:hash(fs.readFileSync(file)),embeddedAsarMatches:true,integrity:true});
}
const sums=report.archives.map(f=>f.sha256+'  '+f.file).join('\n')+'\n';fs.writeFileSync(path.join(release,'CHECKSUMS-2.2.0.sha256'),sums);
const all=fs.readdirSync(release).filter(f=>/^曼哈顿律师跑酷-.*-(安装包|免安装版)\.exe$/.test(f));fs.writeFileSync(path.join(release,'CHECKSUMS.sha256'),all.map(f=>hash(fs.readFileSync(path.join(release,f)))+'  '+f).join('\n')+'\n');
const smoke=JSON.parse(fs.readFileSync(path.join(qa,'smoke.json'),'utf8'));if(!smoke.ok||smoke.version!=='2.2.0')throw Error('Generated EXE smoke test must pass');
const browser=JSON.parse(fs.readFileSync(path.join(root,'artifacts/city-qa/browser-report.json'),'utf8'));if(!browser.ok)throw Error('Browser QA must pass');
report.ok=true;report.smoke=true;report.browser=true;fs.writeFileSync(path.join(qa,'release-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:report.ok,version:appVersion,matchedSourceFiles:report.files.length,archives:report.archives,smoke:true,browser:true},null,2));
