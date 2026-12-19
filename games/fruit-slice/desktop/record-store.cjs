const fs = require('node:fs');
const path = require('node:path');
const TERMINAL = new Set(['completed', 'abandoned', 'closed', 'interrupted']);
const STATUSES = new Set(['playing', ...TERMINAL]);
const NUMBERS = ['score','durationSeconds','sliced','missed','bombs','perfects','bestCombo','maxStreak','level','lives'];
const LABELS = {playing:'进行中',completed:'已完成',abandoned:'主动结束',closed:'关闭窗口',interrupted:'意外中断'};
function sanitize(input) {
  if (!input || typeof input !== 'object' || !/^[a-zA-Z0-9_-]{8,100}$/.test(input.id || '')) throw new Error('Invalid record ID');
  if (!STATUSES.has(input.status)) throw new Error('Invalid record status');
  const out = { id:input.id, status:input.status, startedAt:date(input.startedAt), updatedAt:date(input.updatedAt), reason:String(input.reason || '').slice(0,80) };
  for (const key of NUMBERS) { const v=Number(input[key]??0); if (!Number.isFinite(v) || v<0 || v>1e9) throw new Error('Invalid record number: '+key); out[key]=key==='durationSeconds'?Math.round(v*1000)/1000:Math.floor(v); }
  out.level=Math.max(1,Math.min(9,out.level));out.lives=Math.min(3,out.lives);
  return out;
}
function date(value) { const n=Date.parse(value);if(!Number.isFinite(n))throw new Error('Invalid record date');return new Date(n).toISOString(); }
function parse(text) { const v=JSON.parse(text);if(v.schemaVersion!==1||!Array.isArray(v.runs))throw new Error('Invalid record database');return {schemaVersion:1,runs:v.runs.map(sanitize)}; }
class RecordStore {
  constructor(directory) {
    this.directory=directory;this.file=path.join(directory,'records.json');this.backup=this.file+'.bak';this.recovered=false;
    fs.mkdirSync(directory,{recursive:true});this.db={schemaVersion:1,runs:[]};
    if(fs.existsSync(this.file)) {
      try{this.db=parse(fs.readFileSync(this.file,'utf8'));}
      catch(error){if(!fs.existsSync(this.backup))throw new Error('记录文件损坏，原文件已保留，请备份后联系维护者。');this.db=parse(fs.readFileSync(this.backup,'utf8'));this.recovered=true;fs.copyFileSync(this.file,this.file+'.corrupt-'+Date.now());this.write(false);}
    } else if(fs.existsSync(this.backup)){this.db=parse(fs.readFileSync(this.backup,'utf8'));this.recovered=true;this.write(false);}
    let changed=false;
    for(const r of this.db.runs)if(r.status==='playing'){r.status='interrupted';r.reason='recovered_after_exit';r.updatedAt=new Date().toISOString();changed=true;}
    if(changed)this.write();
  }
  write(backup=true) {
    const tmp=this.file+'.tmp';const body=JSON.stringify(this.db,null,2)+'\n';
    const fd=fs.openSync(tmp,'w');try{fs.writeFileSync(fd,body,'utf8');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    if(backup&&fs.existsSync(this.file))fs.copyFileSync(this.file,this.backup);
    fs.renameSync(tmp,this.file);
  }
  upsert(input) {
    const incoming=sanitize(input),i=this.db.runs.findIndex(r=>r.id===incoming.id),old=this.db.runs[i];
    if(old&&TERMINAL.has(old.status))return {...old};
    if(old) {
      incoming.startedAt=old.startedAt;
      for(const key of NUMBERS)incoming[key]=key==='lives'?Math.min(old[key],incoming[key]):Math.max(old[key],incoming[key]);
      this.db.runs[i]=incoming;
    } else this.db.runs.push(incoming);
    try{this.write();}catch(e){if(old)this.db.runs[i]=old;else this.db.runs.pop();throw e;}
    return {...incoming};
  }
  list() { return this.db.runs.map(r=>({...r})).sort((a,b)=>Date.parse(b.startedAt)-Date.parse(a.startedAt)); }
  csv() {
    const keys=['startedAt','status','score','durationSeconds','sliced','bestCombo','maxStreak','perfects','missed','bombs','level'];
    const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
    return '\ufeff'+['开始时间,状态,得分,游戏秒数,切中水果,最高连斩,最高连续切中,完美西瓜斩,漏果,炸弹,最高难度',...this.list().map(r=>keys.map(k=>quote(k==='status'?LABELS[r[k]]:r[k])).join(','))].join('\r\n')+'\r\n';
  }
  json() { return JSON.stringify({schemaVersion:1,exportedAt:new Date().toISOString(),runs:this.list()},null,2)+'\n'; }
}
module.exports={RecordStore,sanitize,TERMINAL};
