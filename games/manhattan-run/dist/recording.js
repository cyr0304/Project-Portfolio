// Desktop persistence lives in the isolated main process. Gameplay never waits for disk I/O.
export function createRecorder(snapshot,onError=()=>{}){
 const api=globalThis.runnerRecords,button=document.getElementById('records');let runId=null,pendingFinish=null,queue=Promise.resolve(),failed=false;
 function status(s){if(!api||!s)return;if(button){button.hidden=false;button.dataset.recording=s.error?'error':s.enabled?'on':'off';button.title=s.error?'记录保存异常，点击查看':s.enabled?'本地数据记录已开启，点击查看与导出':'本地数据记录已暂停，点击管理';button.setAttribute('aria-label',button.title);}if(s.error&&!failed){failed=true;onError(s.error);}}
 function error(e){status({enabled:false,error:e.message||String(e)});}
 if(api){api.status().then(status).catch(error);api.onChanged(status);}
 function packet(type,details={}){return {type,runId,snapshot:JSON.parse(JSON.stringify(snapshot())),details};}
 function send(type,details){if(!api||!runId)return;const p=packet(type,details);queue=queue.then(()=>api.record(p)).then(status).catch(error);}
 const recorder={
  begin(){if(!api)return;runId=globalThis.crypto?.randomUUID?.()||'run-'+Date.now()+'-'+Math.random().toString(36).slice(2);send('begin');},
  event(type,details={}){send(type,details);},
  checkpoint(){send('checkpoint');},
  finish(reason,details={}){if(!api||!runId)return;const p=packet('finish',{...details,reason});pendingFinish=p;runId=null;queue=queue.then(()=>api.record(p)).then(s=>{status(s);if(pendingFinish===p)pendingFinish=null;}).catch(error);},
  close(){if(!api)return;const p=runId?packet('finish',{reason:'closed'}):null;runId=null;try{if(pendingFinish)status(api.finishSync(pendingFinish));if(p)status(api.finishSync(p));pendingFinish=null;}catch(e){error(e);}},
  open(){return api?.openDashboard?.();},
  flush(){return queue;}
 };
 if(api)globalThis.addEventListener('beforeunload',()=>recorder.close());
 return recorder;
}
