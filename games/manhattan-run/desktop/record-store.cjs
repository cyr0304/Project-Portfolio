const fs=require('node:fs');
const path=require('node:path');
const ALLOWED=new Set(['begin','checkpoint','pause','resume','collision','power','launch','land','zone','level','mission','finish','pursuit','train','street']);
const FINISH=new Set(['finished','abandoned','restarted','closed','interrupted','recording-disabled']);
const MODES=new Set(['street','sky','rush']);
const COUNTERS=['laneChanges','jumps','doubleJumps','slides','pauses','collisions','shieldBlocks','smashed','flightSeconds','peakSpeed','chases','escapes','caught','trainSeconds','trainBoardings','trafficDodges','npcEvents','accidentEvents'];
const MODENAMES={street:'街头开跑',sky:'天空快线',rush:'高峰挑战'};
const STATUSNAMES={running:'进行中',finished:'已结算',abandoned:'返回首页',restarted:'重新开局',closed:'退出游戏',interrupted:'意外中断','recording-disabled':'暂停记录'};
const num=v=>Number.isFinite(Number(v))?Math.max(0,Math.min(1e12,Number(v))):0;
const text=v=>String(v??'').slice(0,80);
function sanitizeSnapshot(value={}){
 const s={mode:MODES.has(value.mode)?value.mode:'street',version:'2.2.0'};
 for(const k of ['distance','elapsed','score','documents','maxCombo','health','level','rings','dodges','missions'])s[k]=num(value[k]);
 s.counters={};for(const k of COUNTERS)s.counters[k]=num(value.counters?.[k]);
 for(const group of ['powerUps','hitTypes','zoneSeconds']){s[group]={};const keys=group==='powerUps'?['shield','boost','magnet','flight']:group==='hitTypes'?['car','taxi','bus','beam','barrier','cone','gap','drone','oncoming','train','npc','accident','police']:['street','ramp','sky','descent','rush'];for(const k of keys)s[group][k]=num(value[group]?.[k]);}
 return s;
}
function atomicJSON(filename,value){const temp=filename+'.tmp';fs.writeFileSync(temp,JSON.stringify(value,null,2),'utf8');const fd=fs.openSync(temp,'r+');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,filename);}
class RecordStore{
 constructor(directory){this.directory=directory;fs.mkdirSync(directory,{recursive:true});this.runsFile=path.join(directory,'runs.json');this.settingsFile=path.join(directory,'settings.json');this.eventsFile=path.join(directory,'events.jsonl');this.exportDirectory=path.join(directory,'exports');this.error=null;this.active=null;
  this.settings=this.readJSON(this.settingsFile,{enabled:true});this.settings.enabled=this.settings.enabled!==false;this.runs=this.readJSON(this.runsFile,[]);if(!Array.isArray(this.runs))throw new Error('Invalid run history');
  let recovered=false;for(const run of this.runs)if(run.status==='running'){run.status='interrupted';run.endedAt=run.updatedAt;recovered=true;this.append({at:new Date().toISOString(),runId:run.id,type:'finish',details:{reason:'interrupted'}});}
  if(recovered)this.saveRuns();atomicJSON(this.settingsFile,this.settings);
 }
 readJSON(filename,fallback){if(!fs.existsSync(filename))return fallback;try{return JSON.parse(fs.readFileSync(filename,'utf8'));}catch(error){const saved=filename+'.corrupt-'+Date.now();fs.copyFileSync(filename,saved);const backup=filename+'.bak';if(fs.existsSync(backup)){try{const value=JSON.parse(fs.readFileSync(backup,'utf8'));this.error='记录文件曾损坏，已从备份恢复，原文件已保留。';return value;}catch{}}throw new Error('记录文件无法读取，已保留原文件：'+saved);}}
 saveRuns(){if(fs.existsSync(this.runsFile))fs.copyFileSync(this.runsFile,this.runsFile+'.bak');atomicJSON(this.runsFile,this.runs);}
 append(event){fs.appendFileSync(this.eventsFile,JSON.stringify(event)+'\n',{encoding:'utf8',flush:true});}
 status(){return {enabled:this.settings.enabled,directory:this.directory,error:this.error,activeRunId:this.active?.id??null};}
 setEnabled(enabled){this.settings.enabled=Boolean(enabled);if(!this.settings.enabled)this.finishActive('recording-disabled');atomicJSON(this.settingsFile,this.settings);return this.status();}
 record(packet){
  if(!packet||!ALLOWED.has(packet.type)||!/^[a-zA-Z0-9-]{12,80}$/.test(packet.runId||''))throw new Error('Invalid record packet');
  if(JSON.stringify(packet).length>20000)throw new Error('Record packet is too large');
  if(!this.settings.enabled)return this.status();
  const at=new Date().toISOString(),snapshot=sanitizeSnapshot(packet.snapshot);let run=this.active&&(this.active.id===packet.runId||this.active.sourceRunId===packet.runId)?this.active:this.runs.find(r=>r.id===packet.runId);
  const continued=run?.status==='recording-disabled'&&packet.type==='checkpoint';if(continued)run=null;
  if(!run&&(['begin','checkpoint'].includes(packet.type)||(packet.type==='finish'&&snapshot.elapsed>0))){
   this.finishActive('interrupted');run={id:continued?require('node:crypto').randomUUID():packet.runId,...(continued?{sourceRunId:packet.runId}:{}),startedAt:at,updatedAt:at,endedAt:null,status:'running',partial:packet.type!=='begin',...snapshot};this.runs.push(run);this.active=run;
  }
  if(!run||run.status!=='running')return this.status();
  this.active=run;Object.assign(run,snapshot,{updatedAt:at});
  const details={};for(const k of ['reason','obstacle','result','power','zone','mission','level'])if(packet.details?.[k]!=null)details[k]=text(packet.details[k]);
  if(packet.type==='finish'){run.status=FINISH.has(details.reason)?details.reason:'finished';run.endedAt=at;this.active=null;}
  // Every five-second checkpoint and important event is durable independently of the game window.
  this.append({at,runId:run.id,type:packet.type,elapsed:run.elapsed,distance:run.distance,score:run.score,details});this.saveRuns();return this.status();
 }
 finishActive(reason='closed'){if(!this.active)return;const run=this.active,at=new Date().toISOString();run.status=reason;run.updatedAt=at;run.endedAt=at;this.append({at,runId:run.id,type:'finish',elapsed:run.elapsed,distance:run.distance,score:run.score,details:{reason}});this.active=null;this.saveRuns();}
 history(){const total={runs:this.runs.length,distance:0,seconds:0,bestScore:0,bestDistance:0,rings:0,collisions:0};for(const r of this.runs){total.distance+=num(r.distance);total.seconds+=num(r.elapsed);total.bestScore=Math.max(total.bestScore,num(r.score));total.bestDistance=Math.max(total.bestDistance,num(r.distance));total.rings+=num(r.rings);total.collisions+=num(r.counters?.collisions);}return {...this.status(),totals:total,runs:this.runs.slice(-500).reverse()};}
 events(runId){if(!/^[a-zA-Z0-9-]{12,80}$/.test(runId||''))return [];if(!fs.existsSync(this.eventsFile))return [];return fs.readFileSync(this.eventsFile,'utf8').split('\n').filter(Boolean).flatMap(line=>{try{const v=JSON.parse(line);return v.runId===runId?[v]:[];}catch{return [];}}).slice(-150);}
 exportRecords(format){if(!['csv','json'].includes(format))throw new Error('Unsupported export format');fs.mkdirSync(this.exportDirectory,{recursive:true});const suffix=new Date().toISOString().replace(/[:.]/g,'-');const filename=path.join(this.exportDirectory,`counsel-runs-${suffix}.${format}`);
  if(format==='json'){let events=[];if(fs.existsSync(this.eventsFile))events=fs.readFileSync(this.eventsFile,'utf8').split('\n').filter(Boolean).flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});atomicJSON(filename,{schemaVersion:1,exportedAt:new Date().toISOString(),runs:this.runs,events});}
  else{const headers=['开始时间','结束时间','路线','状态','是否中途开启','距离米','积分','有效游玩秒数','公文','光环','最高连击','最高等级','完成任务','碰撞次数','护盾抵挡','冲破障碍','换道次数','跳跃次数','二段跳次数','滑铲次数','飞行秒数','最高时速','暂停次数','拾取护盾','拾取加速','拾取磁铁','起飞次数','警官追逐','成功逃脱','被警官抓住','车顶停留秒数','登顶火车','闪过迎面车','行人事件','事故事件'];const rows=this.runs.map(r=>[r.startedAt,r.endedAt,MODENAMES[r.mode],STATUSNAMES[r.status],r.partial?'是':'否',Math.floor(r.distance),r.score,r.elapsed.toFixed(2),r.documents,r.rings,r.maxCombo,r.level,r.missions,...['collisions','shieldBlocks','smashed','laneChanges','jumps','doubleJumps','slides','flightSeconds','peakSpeed','pauses'].map(k=>Number(num(r.counters?.[k]).toFixed(2))),...['shield','boost','magnet','flight'].map(k=>num(r.powerUps?.[k])),...['chases','escapes','caught','trainSeconds','trainBoardings','trafficDodges','npcEvents','accidentEvents'].map(k=>Number(num(r.counters?.[k]).toFixed(2)))]);const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';fs.writeFileSync(filename,'\uFEFF'+[headers,...rows].map(r=>r.map(quote).join(',')).join('\r\n'),'utf8');}
  return {filename,count:this.runs.length,format};
 }
}
module.exports={RecordStore,sanitizeSnapshot,MODENAMES,STATUSNAMES};
