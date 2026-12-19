'use strict';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data=null,active=null,view='all',source='all',dirty=false,busy=false,timer=null,revision=0;
let reportData=null,reportRequest=0;
const tabs={reports:'按日期查名单',all:'全部待办',review:'待审核',send:'待人工发送',followup:'持续跟进',booked:'已预约',history:'历史记录',anomalies:'数据异常'};
const errors={REPORT_DATE_INVALID:'请选择有效的晨报日期。',REVIEW_OPERATOR_REQUIRED:'请先填写右上方操作员工。',STALE_WORKBOOK_CONFLICT_EXPORT_LATEST:'记录已被其他操作更新，请刷新后重新核对。',REVIEW_BEFORE_CONTACT_RESULT:'请先审核话术，再记录联系结果。',UNREVIEWED_TASK_CANNOT_HAVE_SEND_STATUS:'请先审核通过，再登记实际发送。',MANUAL_SENT_TIME_REQUIRED:'请填写真实发送时间。',MANUAL_SENT_TIME_IN_FUTURE:'发送时间不能是未来时间。',APPOINTMENT_TIME_REQUIRED:'已预约需要填写预约时间。',EDITED_APPROVAL_REQUIRES_FINAL_TEXT:'修改后通过需要填写最终话术。',CHANGED_MESSAGE_REQUIRES_EDITED_APPROVAL:'已修改话术，请选择修改后通过。',FINAL_MESSAGE_POLICY_VIOLATION:'话术含不符合规范的承诺或信息，请调整后审核。',INFORMAL_CUSTOMER_ADDRESS_FORBIDDEN:'请使用正式称呼或您好，不使用哥／姐。',ANOTHER_INSTANCE_RUNNING:'后台正在更新数据，请稍后再保存。',SENT_RECORD_CANNOT_REENTER_SEND_QUEUE:'已发送记录不能改回未发送。',SENT_MESSAGE_IS_IMMUTABLE:'已经发送的内容不能改写，请在备注补充。',TASK_NOT_AVAILABLE_REFRESH:'任务依据或关联已变化，请刷新核对。'};
function toast(s){$('#toast').textContent=s;$('#toast').style.display='block';setTimeout(()=>$('#toast').style.display='none',6000)}
async function api(path,body){const r=await fetch(path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-Workbench-Token':data.token}:{},body:body?JSON.stringify(body):undefined});const v=await r.json();if(!r.ok)throw Error(errors[v.error]||v.error||'操作失败');return v}
function option(values,current,blank=false){return(blank?'<option value="">未登记</option>':'')+values.map(v=>`<option ${v===current?'selected':''} value="${esc(v)}">${esc(v)}</option>`).join('')}
function dt(v){return v?String(v).slice(0,16):''}
errors.SENT_TIME_IS_IMMUTABLE='已登记的发送时间已锁定，可以继续保存反馈和备注。';
errors.AMOUNT_REQUIRES_COMPLETED_CONSUMPTION='实际消费金额只用于「已完成消费」。尚未消费时，请清空金额。';
errors.CONSUMPTION_AMOUNT_INVALID='实际消费金额请输入大于或等于 0 的数字，最多保留两位小数。';
function hasConsumptionAmount(){
 const amount=active.editable.consumption_amount;
 return amount!==null&&amount!==undefined&&amount!=='';
}
function syncConsumptionField(){
 const control=$('#detail [data-field="consumption_amount"]');
 control.disabled=active.unavailable||(active.editable.contact_result!=='已完成消费'&&!hasConsumptionAmount());
}
function showSaveError(message){
 $('#saveState').textContent='保存失败：'+message+' 修改仍保留在当前页面。';
 toast(message);
}
function lockSentFields(saved){
 if(saved.send_status!=='已人工发送')return;
 active.send_status=saved.send_status;
 for(const key of ['send_status','sent_at','review_status','selected_variant','final_text']){
  const value=saved.editable[key];active.editable[key]=value;
  const control=$(`#detail [data-field="${key}"]`);
  control.value=key==='sent_at'?dt(value):(value??'');control.disabled=true;
 }
 updateDraft();
}
function counts(){const c={};for(const t of data.tasks)c[t.bucket]=(c[t.bucket]||0)+1;return c}
function render(){$('#reportControls').hidden=view!=='reports';$('#dateFilter').hidden=view==='reports';$('#summary').hidden=view==='reports';if(!$('#reportDate').value)$('#reportDate').value=data.today;$('#receivedDates').innerHTML='<option value="">选择已接收日期</option>'+(data.report_dates||[]).map(d=>`<option value="${esc(d)}">${esc(d)}</option>`).join('');if($('#reportSheet').options.length===1)$('#reportSheet').innerHTML+=turnReportOptions();const c=counts();const pending=data.tasks.filter(t=>t.bucket!=='history');const categories=data.options.source_categories||[];
 const branch=(key,label,n)=>`<button data-source="${esc(key)}" class="${view==='all'&&source===key?'active':''}" aria-pressed="${view==='all'&&source===key}"><span>${esc(label)}</span><small>${n}</small></button>`;
 $('#nav').innerHTML=Object.entries(tabs).map(([k,v])=>`<button data-view="${k}" class="${view===k?'active':''}" aria-pressed="${view===k&&source==='all'}"><span>${v}</span><small>${k==='all'?pending.length:k==='reports'?(data.report_dates||[]).length+'天':k==='anomalies'?data.anomalies.length:c[k]||0}</small></button>`+(k==='all'?`<div class="nav-children" role="group" aria-label="晨报来源分类">${categories.map(name=>branch(name,name,pending.filter(t=>(t.source_sheets||[]).includes(name)).length)).join('')}${pending.some(t=>!(t.source_sheets||[]).length)?branch('other','其他来源',pending.filter(t=>!(t.source_sheets||[]).length).length):''}</div>`:'')).join('');$('#summary').innerHTML=[['待审核',c.review||0],['待人工发送',c.send||0],['持续跟进',(c.followup||0)+(c.booked||0)],['已预约',c.booked||0]].map(([s,n])=>`<div class="metric"><span>${s}</span><strong>${n}</strong></div>`).join('');$('#subtitle').textContent=`${data.today} · 历史和未完成任务持续保留`;
 $('#notice').textContent=data.today_received?`最新晨报：${data.latest_report_date}。保存后立即入库，无需再同步Excel；复制话术不等于已经发送。`:`今天晨报尚未收到，历史待办仍可继续处理。最近晨报：${data.latest_report_date||'暂无'}。`;
 renderList();}
function renderList(){if(!data)return;if(view==='reports'){$('#sourceNote').hidden=true;renderReportList();return;}$('#sourceNote').hidden=view!=='all';$('#sourceNote').textContent=(source==='all'?'全部待办':source==='other'?'其他来源':source)+' · 按每项任务最近一次晨报来源分类，跨天待办持续保留。跨表重复仅保留一个工作流，可在对应来源中查看。';const q=$('#search').value.trim().toLowerCase();if(view==='anomalies'){$('#count').textContent=`${data.anomalies.length} 条待核对`;$('#list').innerHTML=data.anomalies.map(t=>`<div class="anomaly"><strong>${esc(t.project||'未识别项目')}</strong><p>${esc(t.name)}　${esc(t.plate)}　${esc(t.phone)}</p><p>${esc(t.reason)}</p><small>${esc(t.sheet)} · 原行 ${t.row}</small></div>`).join('')||'<div class="empty">没有待核对的数据。</div>';return}
 const shown=data.tasks.filter(t=>(view==='all'?t.bucket!=='history'&&(source==='all'||(source==='other'?!(t.source_sheets||[]).length:(t.source_sheets||[]).includes(source))):t.bucket===view)&&($('#dateFilter').value!=='today'||t.last_seen===data.today)&&[t.name,t.plate,t.phone,t.project].join(' ').toLowerCase().includes(q)).sort((a,b)=>(a.next_followup_at||a.due_date||'').localeCompare(b.next_followup_at||b.due_date||''));
 $('#count').textContent=`${shown.length} 条任务`;$('#list').innerHTML=shown.map(t=>`<button class="card ${active?.id===t.id?'selected':''}" data-id="${t.id}"><div class="top"><strong>${esc(t.name)}</strong><span class="badge">${esc(t.contact_result||t.review_status)}</span></div><p>${esc(t.project)}</p><small>${esc(t.plate||t.phone)}<br>回访/到期：${esc(t.due_date)} · 最近名单：${esc(t.last_seen)}<br>来源：${esc((t.source_sheets||[]).join('、')||'历史来源')}</small></button>`).join('')||'<div class="empty">当前没有这类任务。<small>可以切换全部日期，查看跨天待办。</small></div>';}
function field(label,key,type='text',values=null){const val=active.editable[key]??'';return `<label>${label}${values?`<select data-field="${key}">${option(values,val,true)}</select>`:`<input data-field="${key}" type="${type}" value="${esc(type==='datetime-local'?dt(val):val)}" ${key==='consumption_amount'?'step="0.01" min="0"':''}>`}</label>`}
function renderDetail(){const t=active;if(!t)return;const s=t.editable;$('#detail').innerHTML=`<div class="top"><h2>${esc(t.name)}</h2><span class="badge">${esc(t.short_id)}</span></div><p class="identity">${esc(t.plate)}　${esc(t.phone)}</p><h3>${esc(t.project)}</h3><p>${esc(t.stage)} · 回访/到期 ${esc(t.due_date)}<br>最近名单 ${esc(t.last_seen)} · ${esc(t.task_type)}<br>来源：${esc((t.source_sheets||[]).join('、')||'历史来源')}</p>${t.risk?`<div class="risk">${esc(t.risk)}</div>`:''}<h3>审核话术</h3><div class="variants"><select data-field="selected_variant">${option(['默认','简短','亲切'],s.selected_variant)}</select><span id="provider"></span><button id="copy">复制最终话术</button></div><div id="draft" class="draft"></div><label>最终修改话术（可先保存草稿，审核需主动选择状态）<textarea data-field="final_text" placeholder="需要修改时填写；留空则采用所选版本。">${esc(s.final_text)}</textarea></label><div class="formgrid">${field('审核状态','review_status','text',data.options.review_statuses)}${field('发送状态（员工实际发送后登记）','send_status','text',data.options.send_statuses)}${field('真实发送时间','sent_at','datetime-local')}${field('客户反馈','contact_result','text',data.options.contact_results)}${field('预约时间','appointment_at','datetime-local')}${field('实际消费金额（仅已完成消费）','consumption_amount','number')}<label>下次跟进时间<input id="next" type="datetime-local" value="${esc(dt(t.next_followup_at))}"></label><label>工作状态<select id="closed">${option(['持续保留','完成归档'],t.closed?'完成归档':'持续保留')}</select></label></div><h3>回访备注</h3><textarea data-field="staff_note" placeholder="记录客户意向、联系结果及后续安排。">${esc(s.staff_note)}</textarea><div class="savebar"><small id="saveState">已读取数据库记录</small><button class="primary" id="save">保存记录</button></div><h3>审核与回访历史</h3><div>${t.history.map(h=>`<div class="history"><strong>${esc(h.kind)} · ${esc(h.status)}</strong><small>　${esc(h.operator)} · ${esc(h.at)}</small><div>${esc(h.note)}</div></div>`).join('')||'<p>尚无操作记录。首次保存后将持续记录。</p>'}</div>`;updateDraft();lockSentFields(t);syncConsumptionField();if(t.unavailable)$('#detail').querySelectorAll('input,textarea,select,button').forEach(x=>x.disabled=true);}
function updateDraft(){const d=active.drafts[active.editable.selected_variant];$('#draft').textContent=d?.text||'尚无可用话术，请使用生成入口处理。';$('#provider').textContent=d?.provider||'待生成'}
async function persist(){
 clearTimeout(timer);if(!active||!dirty||busy)return !dirty;
 const operator=$('#operator').value.trim();if(!operator){$('#saveState').textContent='尚未保存：请填写操作员工';return false}
 if(hasConsumptionAmount()&&active.editable.contact_result!=='已完成消费'){
  showSaveError(errors.AMOUNT_REQUIRES_COMPLETED_CONSUMPTION);return false;
 }
 busy=true;const seq=revision;$('#saveState').textContent='正在保存…';const key=active.id;
 try{
  const body={...active.editable,operator,row_version:active.row_version,next_followup_at:$('#next').value||null,closed:$('#closed').value==='完成归档'};
  const result=await api(`/api/task/${key}/save`,body);
  if(revision===seq){active=result.task;dirty=false}else{active.row_version=result.task.row_version;active.history=result.task.history}
  lockSentFields(result.task);
  $('#saveState').textContent=dirty?'正在保存后续修改…':'已保存到本地 · '+new Date().toLocaleTimeString('zh-CN');
  const heading=[...$('#detail').querySelectorAll('h3')].at(-1);
  if(heading)heading.nextElementSibling.innerHTML=active.history.map(h=>`<div class="history"><strong>${esc(h.kind)} · ${esc(h.status)}</strong><small>　${esc(h.operator)} · ${esc(h.at)}</small><div>${esc(h.note)}</div></div>`).join('')||'<p>尚无操作记录。</p>';
  await reload(false);return !dirty;
 }catch(e){showSaveError(e.message);return false}
 finally{busy=false;if(dirty&&revision!==seq)timer=setTimeout(persist,100)}
}
async function choose(id){if(id===active?.id)return;if(dirty&&!await persist())return;try{active=await api('/api/task/'+id);dirty=false;renderDetail();renderList()}catch(e){toast(e.message)}}
async function reload(preserve=true){try{data=await api('/api/board');render();if(view==='reports')await loadReport();if(active&&preserve&&!dirty&&!busy){active=await api('/api/task/'+active.id);renderDetail()}}catch(e){toast(e.message)}}
$('#operator').value=localStorage.getItem('autodetail_operator')||'';$('#operator').addEventListener('change',()=>{localStorage.setItem('autodetail_operator',$('#operator').value);if(dirty)persist()});
$('#nav').onclick=async e=>{const b=e.target.closest('[data-view],[data-source]');if(!b)return;if(dirty&&!await persist())return;view=b.dataset.view||'all';source=b.dataset.source||'all';render();if(view==='reports')await loadReport()};$('#list').onclick=e=>{const b=e.target.closest('[data-id]');if(b)choose(b.dataset.id)};
$('#search').oninput=renderList;$('#dateFilter').onchange=renderList;$('#refresh').onclick=async()=>{if(dirty&&!await persist())return;await reload()};
$('#detail').addEventListener('input',e=>{if(!active)return;const key=e.target.dataset.field;if(key)active.editable[key]=e.target.value;if(key||e.target.id==='next'||e.target.id==='closed'){dirty=true;revision++;$('#saveState').textContent='有修改，等待保存…';clearTimeout(timer);timer=setTimeout(persist,1000);if(key==='selected_variant')updateDraft();if(key==='contact_result'||key==='consumption_amount')syncConsumptionField()}});
$('#detail').addEventListener('click',async e=>{if(e.target.id==='save')await persist();if(e.target.id==='copy'){const text=active.editable.final_text||active.drafts[active.editable.selected_variant]?.text;if(!text)return;try{await navigator.clipboard.writeText(text);toast('已复制。请人工审核并在企业微信发送，发送后再登记。')}catch{toast('浏览器未允许复制，请在话术区域选择文本复制。')}}});
$('#export').onclick=async()=>{if(dirty&&!await persist())return;try{toast('正在导出全部日期的任务和历史…');const r=await fetch('/api/export',{method:'POST',headers:{'Content-Type':'application/json','X-Workbench-Token':data.token},body:'{}'});if(!r.ok){const v=await r.json();throw Error(errors[v.error]||v.error)}const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());a.download='客户工作台全量汇总.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}catch(e){toast(e.message)}};
$('#import').onclick=()=>$('#file').click();$('#file').onchange=async()=>{const file=$('#file').files[0];if(!file)return;if(file.size>25*1024*1024){toast('文件超过25MB');return}if(dirty&&!await persist())return;$('#import').disabled=true;try{toast('正在校验并导入晨报，请稍候…');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));await api('/api/import',{filename:file.name,content:btoa(binary)});toast('晨报已导入，历史记录保留。');await reload()}catch(e){toast(e.message)}finally{$('#import').disabled=false;$('#file').value=''}};

function turnReportOptions(){return(data.options.source_categories||[]).map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('')}
function renderReportList(){
 if(!reportData){$('#count').textContent='请选择日期查询';$('#list').innerHTML='<div class="empty">选择晨报日期，查看该日原始名单。</div>';return}
 const versions=reportData.versions||[];$('#reportVersionLabel').hidden=versions.length<2;
 $('#reportVersion').innerHTML='<option value="">'+(reportData.requires_version_selection?'内容不同，请选择版本':'自动核对')+'</option>'+versions.map((v,i)=>`<option value="${esc(v.file_hash)}" ${v.file_hash===reportData.selected_file_hash?'selected':''}>版本 ${i+1} · ${esc(v.received_at)} · ${esc(v.file_hash.slice(0,8))}</option>`).join('');
 if(reportData.requires_version_selection){$('#reportNotice').textContent='同日多份附件内容不同，且无法确定最新版本。请选择附件版本后查看；各版本原件均保留。';$('#count').textContent='请选择附件版本';$('#list').innerHTML='<div class="empty">请先选择附件版本，避免显示错误名单。</div>';return}
 const q=$('#search').value.trim().toLowerCase(),sheet=$('#reportSheet').value;
 const rows=reportData.rows.filter(r=>(sheet==='all'||r.sheet===sheet)&&[r.name,r.plate,r.phone,r.project].join(' ').toLowerCase().includes(q));
 $('#count').textContent=`${rows.length} / ${reportData.rows.length} 行名单`;
 $('#reportNotice').textContent=reportData.received?`${reportData.report_date} · 原晨报共 ${reportData.rows.length} 行，含待核对与已归档记录。状态显示当前进度；点击可定位任务，详情和保存均针对当前记录。${reportData.equivalent_versions?' 同日多份附件五表内容一致，已展示一份，原件均保留。':''}${reportData.historical_reference?' 2026年11月前仅作历史参考。':''}`:`未收到 ${reportData.report_date} 的晨报。其他日期的记录仍然保留。`;
 $('#list').innerHTML=rows.map(r=>`<${r.task_id?'button':'div'} class="card" ${r.task_id?`data-id="${esc(r.task_id)}"`:''}><div class="top"><strong>${esc(r.name)}</strong><span class="badge">${esc(r.current_status)}</span></div><p>${esc(r.project)}</p><small>${esc(r.plate||r.phone)}<br>${esc(reportData.report_date)} · ${esc(r.sheet)} · 原行 ${r.row}<br>回访/到期：${esc(r.due_date||'资料未写')} · ${esc(r.send_status||'尚未生成任务')}${r.reason?'<br>'+esc(r.reason):''}</small></${r.task_id?'button':'div'}>`).join('')||'<div class="empty">该日期或筛选条件下没有名单记录。</div>';
}
async function loadReport(){
 if(dirty&&!await persist())return;const day=$('#reportDate').value;if(!day){toast('请选择晨报日期。');return}
 const seq=++reportRequest;$('#reportNotice').textContent='正在查询所选日期名单…';$('#queryReport').disabled=true;
 try{const version=reportData?.report_date===day?$('#reportVersion').value:'';const result=await api('/api/report?date='+encodeURIComponent(day)+(version?'&file_hash='+encodeURIComponent(version):''));if(seq!==reportRequest||view!=='reports')return;reportData=result;renderReportList()}
 catch(e){if(seq===reportRequest){reportData=null;renderReportList();$('#reportNotice').textContent='查询失败：'+e.message;toast(e.message)}}
 finally{if(seq===reportRequest)$('#queryReport').disabled=false}
}
$('#queryReport').onclick=loadReport;
$('#yesterdayReport').onclick=()=>{$('#reportDate').value=new Date(Date.parse(data.today+'T00:00:00Z')-86400000).toISOString().slice(0,10);loadReport()};
$('#receivedDates').onchange=()=>{if($('#receivedDates').value){$('#reportDate').value=$('#receivedDates').value;loadReport()}};
$('#reportSheet').onchange=renderReportList;
$('#reportVersion').onchange=loadReport;

window.addEventListener('beforeunload',e=>{if(dirty||busy){e.preventDefault();e.returnValue=''}});reload();setInterval(()=>{if(!dirty&&!busy)reload()},30000);
