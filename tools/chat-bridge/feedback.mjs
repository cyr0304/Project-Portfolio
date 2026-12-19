export class TurnFeedback {
  constructor(notify, { initialDelayMs=4000, intervalMs=12000, maxNotices=3, now=Date.now, setTimer=setTimeout, clearTimer=clearTimeout }={}) {
    Object.assign(this,{notify,initialDelayMs,intervalMs,maxNotices,now,setTimer,clearTimer});
    this.timer=null;this.stopped=false;this.count=0;this.lastSent=0;this.latest='';this.sentText='';
  }
  start(model,effort){
    this.latest=`正在处理（${model} · ${effort}），完成后会回复。`;
    this.schedule(this.initialDelayMs);
  }
  schedule(delay){this.timer=this.setTimer(()=>{void this.tick();},delay);this.timer?.unref?.();}
  activity(kind){
    const messages={web_search:'正在查询资料，查询完成后回复。',command_execution:'正在执行电脑上的任务，完成后回复。',file_change:'正在处理文件，完成后回复。',mcp_tool_call:'正在调用工具处理任务，完成后回复。'};
    if(messages[kind])this.latest=messages[kind];
  }
  async tick(){
    this.timer=null;
    if(this.stopped)return;
    if(this.count<this.maxNotices&&this.latest!==this.sentText&&(!this.lastSent||this.now()-this.lastSent>=this.intervalMs)){
      this.sentText=this.latest;this.lastSent=this.now();this.count++;
      try{await this.notify(this.latest,this.count);}catch{}
    }
    if(!this.stopped&&this.count<this.maxNotices)this.schedule(this.intervalMs);
  }
  stop(){this.stopped=true;if(this.timer!==null)this.clearTimer(this.timer);this.timer=null;}
}
