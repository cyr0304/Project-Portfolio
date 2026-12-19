import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveCodex } from './codex.mjs';

export async function fetchCodexModels(config) {
  const child=spawn(resolveCodex(config),['app-server','--listen','stdio://'],{cwd:config.workspace,windowsHide:true,stdio:['pipe','pipe','pipe']});
  const requests=new Map();let nextId=1,buffer='';
  const fail=error=>{for(const request of requests.values())request.reject(error);requests.clear();};
  child.stderr.resume();child.stdin.on('error',()=>{});
  child.on('error',fail);child.on('close',()=>fail(new Error('Codex 配置接口已关闭')));
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    buffer+=chunk;let end;
    while((end=buffer.indexOf('\n'))>=0){
      const line=buffer.slice(0,end);buffer=buffer.slice(end+1);
      let message;try{message=JSON.parse(line);}catch{continue;}
      const request=requests.get(message.id);
      if(request){requests.delete(message.id);message.error?request.reject(new Error(message.error.message)):request.resolve(message.result);}
    }
  });
  const rpc=(method,params)=>new Promise((resolve,reject)=>{const id=nextId++;requests.set(id,{resolve,reject});child.stdin.write(JSON.stringify({id,method,params})+'\n');});
  const timer=setTimeout(()=>{fail(new Error('读取 Codex 模型列表超时，请稍后重试'));child.kill();},20000);
  try {
    await rpc('initialize',{clientInfo:{name:'codex_wechat_bridge',title:'Codex WeChat Bridge',version:'1.1.0'},capabilities:{experimentalApi:false}});
    child.stdin.write(JSON.stringify({method:'initialized'})+'\n');
    const effective=await rpc('config/read',{includeLayers:false,cwd:config.workspace});
    const models=[];let cursor;
    do {
      const page=await rpc('model/list',{limit:100,includeHidden:false,...(cursor?{cursor}:{})});
      models.push(...page.data.map(model=>({id:model.id,model:model.model,displayName:model.displayName,defaultReasoningEffort:model.defaultReasoningEffort,supportedReasoningEfforts:model.supportedReasoningEfforts,isDefault:model.isDefault})));
      cursor=page.nextCursor;
    }while(cursor);
    if(!models.length)throw new Error('Codex 暂未返回可选模型');
    return {models,defaults:{model:effective.config.model,reasoningEffort:effective.config.model_reasoning_effort,serviceTier:effective.config.service_tier||'default'},fetchedAt:Date.now()};
  }finally{clearTimeout(timer);child.stdin.end();child.kill();}
}
export class ModelCatalog {
  constructor(config,cachePath,{fetcher=fetchCodexModels}={}){
    this.config=config;this.cachePath=cachePath;this.fetcher=fetcher;this.pending=null;this.cache=null;
    try{this.cache=JSON.parse(fs.readFileSync(cachePath,'utf8'));}catch{}
  }
  async get(force=false){
    if(!force&&this.cache&&Date.now()-this.cache.fetchedAt<300000)return this.cache;
    if(this.pending)return this.pending;
    this.pending=this.fetcher(this.config).then(data=>{
      this.cache=data;fs.writeFileSync(this.cachePath+'.tmp',JSON.stringify(data,null,2));fs.renameSync(this.cachePath+'.tmp',this.cachePath);return data;
    }).finally(()=>{this.pending=null;});
    try{return await this.pending;}catch(error){if(!force&&this.cache)return {...this.cache,stale:true};throw error;}
  }
}
export function resolveSettings(config,catalog){
  const modelId=config.model||catalog.defaults.model||catalog.models.find(x=>x.isDefault)?.model;
  const model=catalog.models.find(x=>x.model===modelId||x.id===modelId);
  if(!model)throw new Error(`当前模型 ${modelId||'未知'} 不在 Codex 返回的列表中，请发送“模型列表”重新选择。`);
  const efforts=model.supportedReasoningEfforts.map(x=>x.reasoningEffort);
  const requested=config.reasoningEffort||catalog.defaults.reasoningEffort||model.defaultReasoningEffort;
  const reasoningEffort=efforts.includes(requested)?requested:model.defaultReasoningEffort;
  return {model:model.model,displayName:model.displayName,reasoningEffort,supportedEfforts:efforts,modelSource:config.model?'微信单独设置':'跟随本机默认',effortSource:config.reasoningEffort?'微信单独设置':requested===reasoningEffort?'跟随默认':'此模型的默认强度',serviceTier:catalog.defaults.serviceTier||'default'};
}
