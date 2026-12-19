import { resolveSettings } from './models.mjs';

const exactAliases=new Map([
  ['菜单','menu'],['设置','settings'],['帮助','help'],['模型','model'],['模型列表','models'],['当前模型','model'],['你是哪个模型','model'],['你是什么模型','model'],['使用的具体哪个档位的模型','model'],['推理强度','effort'],['强度','effort'],['连接状态','status'],['状态','status'],['新建会话','new'],['取消任务','cancel'],['工作目录','workspace'],['会话','session'],['防睡眠','sleep'],['进度提示','progress']
]);
export function parseCommand(text){
  const value=text.trim().replace(/^[／]/,'/');
  const alias=exactAliases.get(value.replace(/[？?！!。]$/,''));
  if(alias)return {name:alias,arg:''};
  const chinese=value.match(/^(?:切换)?(模型|推理强度|强度|防睡眠|进度提示)\s+(.+)$/);
  if(chinese)return {name:{模型:'model',推理强度:'effort',强度:'effort',防睡眠:'sleep',进度提示:'progress'}[chinese[1]],arg:chinese[2].trim()};
  const slash=value.match(/^\/([a-z]+)(?:\s+([\s\S]*))?$/i);
  return slash?{name:slash[1].toLowerCase(),arg:(slash[2]||'').trim()}:null;
}
const reset=value=>['default','默认','跟随默认'].includes(value.toLowerCase());
const effortAliases={低:'low',中:'medium',高:'high',超高:'xhigh',最高:'max',极限:'ultra'};
function settingText(settings){return `模型：${settings.displayName} (${settings.model})\n推理强度：${settings.reasoningEffort}\n模型来源：${settings.modelSource}\n推理来源：${settings.effortSource}`;}
export async function handleCommand(command,ctx){
  const {name,arg}=command;
  if(['help','menu'].includes(name))return '微信 Codex 快捷菜单\n\n模型 / /model：查看实际模型与强度\n模型列表 / /models：列出可选模型\n模型 2：按列表编号切换\n强度 high / /effort high：调整推理强度\n设置 / /settings：查看全部常用设置\n状态 / /status：查看连接和任务状态\n防睡眠 开 / 防睡眠 关：切换防睡眠\n进度提示 开 / 进度提示 关：切换长任务进度提示\n新建会话 / /new：新开对话\n取消任务 / /cancel：停止正在执行的微信任务\n工作目录 / /workspace：查看文件工作位置\n会话 / /session：查看当前会话 ID\n\n发送“模型 default”或“强度 default”可恢复跟随默认。模型与强度设置仅影响微信端，从下一条普通任务生效。';
  if(name==='new'){ctx.state.threadId=null;ctx.state.sessionEpoch=(ctx.state.sessionEpoch||0)+1;ctx.saveState();return '已新建微信 Codex 会话。模型和推理强度设置保留。';}
  if(name==='cancel')return ctx.cancel()?'已请求停止当前微信任务。排队中的其他任务保留。':'当前没有正在执行的微信任务。';
  if(name==='workspace')return '微信工作目录：'+ctx.config.workspace;
  if(name==='session')return '当前微信会话：'+(ctx.state.threadId||'尚未创建，发送普通消息后自动创建。');
  if(name==='progress'){
    if(arg){const value=arg.toLowerCase();if(!['on','off','开','关','开启','关闭'].includes(value))return '用法：进度提示 开 / 进度提示 关';ctx.saveSettings({progressNotifications:['on','开','开启'].includes(value)});}
    return `处理进度提示：${ctx.config.progressNotifications!==false?'开启':'关闭'}。从下一条任务生效。`;
  }
  if(name==='sleep'){
    if(arg){const normalized=arg.toLowerCase();const on=['on','开','开启','1'].includes(normalized),off=['off','关','关闭','0'].includes(normalized);if(!on&&!off)return '用法：防睡眠 开 / 防睡眠 关（或 /sleep on /sleep off）';ctx.saveSettings({preventSleepWhenCodexRunning:on});}
    const s=ctx.status();
    return `防睡眠：${s.preventSleepEnabled?'开启':'关闭'}\n当前${s.sleepPreventionActive?'已生效，Codex 在前台或后台时电脑保持唤醒。':s.sleepPreventionError||'未持有防睡眠申请。'}\n手动睡眠、合盖和低电量保护仍由 Windows 控制。`;
  }
  if(name==='status'){
    const status=ctx.status();return status.summary+`\n正在执行：${ctx.isRunning()?'是':'否'}${status.taskElapsedSeconds!=null?'（已运行 '+status.taskElapsedSeconds+' 秒）':''}\n排队任务：${ctx.queuedCount()}\n最近通道响应：${status.lastPollAgeSeconds==null?'等待首次响应':status.lastPollAgeSeconds+' 秒前'}\n防睡眠：${status.sleepPreventionActive?'已生效':status.preventSleepEnabled?'已开启，等待生效':'关闭'}\n工作目录：${ctx.config.workspace}`;
  }
  if(!['model','models','effort','settings'].includes(name))return '暂不支持此快捷命令。发送“菜单”查看可用入口，也可以直接用文字描述任务。';
  const catalog=await ctx.catalog.get(true);
  if(name==='models'){
    ctx.state.modelChoices=catalog.models.map(m=>m.model);ctx.saveState();
    return 'Codex 当前返回的可选模型：\n'+catalog.models.map((m,i)=>`${i+1}. ${m.displayName} (${m.model})\n   强度：${m.supportedReasoningEfforts.map(e=>e.reasoningEffort).join(' / ')}`).join('\n')+'\n\n发送“模型 2”或“/model 完整模型ID”切换。列表显示不代表已验证每个模型的账号权限；实际调用以 Codex 返回结果为准。';
  }
  if(name==='model'&&arg){
    if(reset(arg))ctx.saveSettings({model:null});
    else {
      let selected;
      if(/^\d+$/.test(arg)){const id=ctx.state.modelChoices?.[Number(arg)-1];if(!id)return '请先发送“模型列表”，再按列表中的编号切换。';selected=catalog.models.find(m=>m.model===id);}
      else selected=catalog.models.find(m=>[m.model,m.id,m.displayName].some(s=>s?.toLowerCase()===arg.toLowerCase()));
      if(!selected)return '没有找到这个可选模型。请发送“模型列表”，按编号或完整模型 ID 选择。';
      const efforts=selected.supportedReasoningEfforts.map(e=>e.reasoningEffort);
      const previous=ctx.config.reasoningEffort||catalog.defaults.reasoningEffort;
      const patch={model:selected.model};
      if(!efforts.includes(previous))patch.reasoningEffort=selected.defaultReasoningEffort;
      ctx.saveSettings(patch);
    }
    return '微信端模型设置已保存，从下一条普通任务生效。\n'+settingText(resolveSettings(ctx.config,catalog));
  }
  if(name==='effort'&&arg){
    if(reset(arg))ctx.saveSettings({reasoningEffort:null});
    else {const value=effortAliases[arg]||arg.toLowerCase();const settings=resolveSettings(ctx.config,catalog);if(!settings.supportedEfforts.includes(value))return '此模型支持的推理强度：'+settings.supportedEfforts.join(' / ');ctx.saveSettings({reasoningEffort:value});}
    return '微信端推理强度设置已保存，从下一条普通任务生效。\n'+settingText(resolveSettings(ctx.config,catalog));
  }
  const settings=resolveSettings(ctx.config,catalog);
  if(name==='effort')return `当前推理强度：${settings.reasoningEffort}\n可选：${settings.supportedEfforts.join(' / ')}\n示例：强度 high\n恢复跟随默认：强度 default`;
  if(name==='settings'){const status=ctx.status();return settingText(settings)+`\n服务档位：${settings.serviceTier}（本机配置）\n防睡眠：${status.preventSleepEnabled?'开启':'关闭'}${status.sleepPreventionActive?'，已生效':''}\n处理进度提示：${ctx.config.progressNotifications!==false?'开启':'关闭'}\n任务超时：${Math.round((ctx.config.turnTimeoutMs||900000)/60000)} 分钟\n工作目录：${ctx.config.workspace}\n\n发送“菜单”查看修改命令。模型和强度仅影响微信端；防睡眠是电脑上的共用设置。`;}
  return settingText(settings)+'\n可选推理强度：'+settings.supportedEfforts.join(' / ')+'\n发送“模型列表”选择其他模型，或发送“强度 high”调整强度。';
}
