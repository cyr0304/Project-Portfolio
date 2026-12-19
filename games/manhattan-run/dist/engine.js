import {LANES,POWER_SECONDS,smoothLane,collisionOutcome,routeAt,difficultyAt,planWave,ROUTE_LENGTH,MISSION_DEFS} from './rules.mjs';
import {createRouteView,pointAt,placeOnRoute} from './route-view.js';
import {createRecorder} from './recording.js';
import {TRAIN,streetEncounters,isReserved,chooseStreetPower,sweptContact,trainSurface,landOnSurface,createPursuit,stepPursuit,stumblePursuit} from './urban-rules.mjs';
import {createUrbanView} from './urban-view.js';
import {createSpeedView} from './speed-view.js';

export function createGame(ctx){
 const {T,scene,renderer,camera,canvas,box,cyl,mat,sign,chunks,roadTex,player,body,limbs,shadow,shieldMesh,boostRing,pg,positions,velocities,life,particleCount,obstacle,collectible}=ctx;
 const $=id=>document.getElementById(id),clamp=T.MathUtils.clamp;
 // Shared paint also covers oncoming/accident cars; keep lighting and fog intact.
 mat('#486b86',.34,.25).color.set('#c76540');
 mat('#d9a343',.38,.18).color.set('#f4bb39');
 mat('#3e6076',.23,.35).color.set('#203b50');
 const routeView=createRouteView(scene,chunks,roadTex,ctx.roadRoughness);
 const speedView=createSpeedView(ctx);
 const urban=createUrbanView(ctx),cop=urban.police();scene.add(cop);
 let encounterPlans=new Map(),lastShieldS=0,supportId=null,previousProgress=0,previousX=0,previousFeet=0,renderX=0,copX=0,pursuit=createPursuit();
 function planFor(cycle){if(!encounterPlans.has(cycle))encounterPlans.set(cycle,streetEncounters(cycle));return encounterPlans.get(cycle);}
 function reserved(s){return isReserved(s,planFor(Math.floor(s/ROUTE_LENGTH)));}
 let state='menu',lane=1,x=0,jump=0,vy=0,slide=0,jumps=0,distance=0,startOffset=0,progress=0,documents=0,elapsed=0,health=3,score=0,combo=0,maxCombo=0,comboTimer=0,rings=0,dodges=0,missionIndex=0,missionCount=0;
 let baseSpeed=16,rowIndex=0,nextRow=55,time=0,countdown=0,invulnerable=0,slow=0,toastTime=0,lastTime=performance.now(),animationTime=0,selectedMode='street',flightTarget=1,flyY=0,shake=0,level=1,lastZone='',lastLevel=1,warningTime=0;
 const powers={shield:0,boost:0,magnet:0,flight:0},pools={},entities=[],scheduledCycles=new Set();
 const freshStats=()=>({laneChanges:0,jumps:0,doubleJumps:0,slides:0,pauses:0,collisions:0,shieldBlocks:0,smashed:0,flightSeconds:0,peakSpeed:0,chases:0,escapes:0,caught:0,trainSeconds:0,trainBoardings:0,trafficDodges:0,npcEvents:0,accidentEvents:0,powerUps:{shield:0,boost:0,magnet:0,flight:0},hitTypes:{},zoneSeconds:{}});
 let stats=freshStats(),lastCheckpoint=0,feedback={bursts:0,particlesSpawned:0};
 function recordSnapshot(){return {mode:selectedMode,distance,elapsed,score,documents,maxCombo,health,level,rings,dodges,missions:missionCount,counters:stats,powerUps:stats.powerUps,hitTypes:stats.hitTypes,zoneSeconds:stats.zoneSeconds};}
 const recorder=createRecorder(recordSnapshot,()=>toast('记录保存失败，请打开右上角数据记录查看。',4));
 let best=0,bestScore=0;try{best=Number(localStorage.getItem('counsel-best'))||0;bestScore=Number(localStorage.getItem('counsel-score'))||0;}catch{}
 $('intro-best').textContent=String(Math.floor(best)).padStart(4,'0');
 // Fold-out paper wings make flight visible without replacing the lawyer.
 const wings=new T.Group();wings.position.set(0,1.65,.12);player.add(wings);
 for(const s of [-1,1]){const wing=box(wings,1.8,.07,1.05,'#e7edf3',s*1.15,0,.1);wing.rotation.z=s*.15;wing.rotation.y=s*.23;box(wings,.08,.09,1.05,'#8bd4d4',s*2,0,.1);const jet=new T.Mesh(new T.ConeGeometry(.16,.8,8),new T.MeshBasicMaterial({color:'#9cdedc',transparent:true,opacity:.6}));jet.position.set(s*.5,-.25,.5);jet.rotation.x=-Math.PI/2;wings.add(jet);}
 wings.visible=false;
 function asset(type){
  if(type==='roofDocument')return collectible('document');
  const special=urban.asset(type);if(special)return special;
  const g=new T.Group();
  if(type==='gap'){
   for(const z of [-3.2,3.2]){box(g,3.12,.13,.25,'#eab568',0,.09,z);for(const xx of [-1.4,1.4])box(g,.12,.25,6.5,'#7ce8db',xx,-.1,0);}const s=sign('↑ JUMP','#6c432d','#ffe9b8',1.5,.35);s.position.set(0,.32,-3.3);g.add(s);
  }else if(type==='launch'){
   box(g,3,.14,3.8,'#245d66',0,.1,0);for(let i=0;i<3;i++){const a=box(g,.1,.045,1.25,'#9ff9df',-.34,.2,.6-i*.8);a.rotation.y=-.65;const b=box(g,.1,.045,1.25,'#9ff9df',.34,.2,.6-i*.8);b.rotation.y=.65;}for(const xx of [-1.4,1.4])box(g,.09,.12,3.7,'#8ff7de',xx,.2,0);
  }else if(type==='ring'){
   g.add(new T.Mesh(new T.TorusGeometry(1,.085,8,32),new T.MeshStandardMaterial({color:'#ffe59e',emissive:'#df9e32',emissiveIntensity:.9,metalness:.4,roughness:.35})));
   const m=new T.Mesh(new T.TorusGeometry(1.2,.025,5,32),new T.MeshBasicMaterial({color:'#a7ffea'}));g.add(m);
  }else if(type==='drone'){
   box(g,.72,.42,.65,'#704c48',0,0,0);box(g,.35,.12,.1,'#ff9478',0,0,.38);for(const xx of [-.65,.65])for(const zz of [-.5,.5]){box(g,1.35,.06,.07,'#425a60',0,.1,zz);const p=cyl(g,.35,.035,'#deaf75',xx,.18,zz);p.userData.rotor=true;}const s=sign('!','#b75f46','#fff4da',.45,.45);s.position.set(0,.45,.1);g.add(s);
  }else if(type==='bus'){
   box(g,2.3,2.35,7.3,mat('#486779',.48,.18),0,1.48,0);box(g,2.13,.7,.04,mat('#4d687e',.28,.25),0,2,3.68);for(const xx of [-1.17,1.17])for(let i=0;i<5;i++)box(g,.03,.65,.82,mat('#4d687e',.28,.25),xx,2,-2.6+i*1.13);for(const xx of [-1.1,1.1])for(const zz of [-2.4,2.4]){const w=cyl(g,.42,.18,'#273a36',xx,.45,zz);w.rotation.z=Math.PI/2;}for(const xx of [-.8,.8]){const light=box(g,.25,.18,.08,'#983d2e',xx,.75,3.7);light.material=light.material.clone();light.material.emissive.set('#da5031');light.material.emissiveIntensity=.4;}const s=sign('DOWNTOWN','#233e38','#efe0b5',1.65,.32);s.position.set(0,2.65,3.68);g.add(s);
  }else if(type==='gate'){
   for(const xx of [-5.2,5.2]){box(g,.2,5,.2,'#517a7d',xx,2.5,0);box(g,.1,4.7,.24,'#97f1db',xx,2.5,.05);}box(g,10.6,.25,.25,'#5e9292',0,4.95,0);const s=sign('SKYLINE EXPRESS  ↑','#214855','#dbf9dc',7.4,.7);s.position.set(0,4.2,0);g.add(s);
  }else return ['document','shield','boost','magnet'].includes(type)?collectible(type):obstacle(type);
  return g;
 }
 function acquire(type){const g=pools[type]?.pop()||asset(type);g.visible=true;g.rotation.set(0,0,0);scene.add(g);return g;}
 function release(e){scene.remove(e.mesh);(pools[e.type]??=[]).push(e.mesh);}
 function clearEntities(){for(const e of entities)release(e);entities.length=0;scheduledCycles.clear();encounterPlans.clear();}
 function spawn(type,lane,s,extra={}){const e={type,lane,s,mesh:acquire(type),item:['document','shield','boost','magnet','ring'].includes(type),hit:false,passed:false,offset:LANES[lane]??0,flyLevel:1,...extra};entities.push(e);return e;}
 let soundEnabled=false,audio;
 function sound(kind){if(!soundEnabled)return;try{audio??=new(window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume();const o=audio.createOscillator(),g=audio.createGain();o.connect(g);g.connect(audio.destination);const f=({pickup:[740,1080],power:[480,960],jump:[220,440],land:[110,60],crash:[130,55],start:[420,840],ring:[880,1560],mission:[660,1320],siren:[580,1100]})[kind]||[740,1080];o.type=kind==='crash'?'triangle':'sine';o.frequency.setValueAtTime(f[0],audio.currentTime);o.frequency.exponentialRampToValueAtTime(f[1],audio.currentTime+.17);g.gain.setValueAtTime(.045,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.27);o.start();o.stop(audio.currentTime+.28);}catch{}}
 function burstAt(s,offset,y){const p=pointAt(s,offset,progress,y);let n=0;for(let i=0;i<speedView.burstLimit;i++){if(life[i]>0)continue;life[i]=.32+Math.random()*.28;positions.set([p.x,p.y,p.z],i*3);velocities.set([(Math.random()-.5)*5,Math.random()*4,(Math.random()-.5)*5],i*3);if(++n===22)break;}feedback.bursts++;feedback.particlesSpawned+=n;}
 // Baseline landings had no feedback. Keep this much softer than damage (.5).
 function groundImpact(impactVy){shake=Math.max(shake,impactVy<-16?.22:.16);burstAt(progress,x,.15);sound('land');}
 function toast(text,seconds=2.5){$('toast').textContent=text;if(warningTime<=0)$('toast').classList.add('show');toastTime=seconds;}
 function warn(text){$('warning').textContent=text;$('warning').classList.add('show');$('toast').classList.remove('show');warningTime=2.7;}
 function setState(s){const previous=state;state=s;if(s==='paused'&&['running','countdown','resuming'].includes(previous)){stats.pauses++;recorder.event('pause');}if(previous==='paused'&&['resuming','countdown'].includes(s))recorder.event('resume');document.body.dataset.state=s;document.body.classList.toggle('playing',s!=='menu');$('intro').hidden=s!=='menu';$('hud').hidden=s==='menu';$('adventure').hidden=s==='menu';$('touch-controls').hidden=s!=='running';$('pause').style.visibility=s==='menu'?'hidden':'visible';}
 function spawnWave(s){const futureTime=elapsed+Math.max(0,s-progress)/baseSpeed;const wave=planWave(s,rowIndex,futureTime,Math.random,selectedMode==='rush');
  if(reserved(s)){rowIndex++;return wave.spacing;}
  if(s-startOffset<75){wave.obstacles.splice(1);wave.required=null;}
  // Flight corridors contain rings and drones. Street hazards return for landing.
  const p=routeAt(s).p;if(p<252||p>392)for(const o of wave.obstacles)spawn(o.type,o.lane,s,{required:wave.required});
  if(!(p>252&&p<392))for(let i=0;i<5;i++)spawn('document',wave.safe,s-6+i*2);
  if(rowIndex%3===1&&!(p>245&&p<400)){const power=chooseStreetPower(s,lastShieldS);if(power==='shield')lastShieldS=s;spawn(power,wave.safe,s-11);}
  rowIndex++;return wave.spacing;
 }
 function scheduleWorld(){
  while(nextRow<progress+245){const gap=spawnWave(nextRow);nextRow+=gap;}
  const firstCycle=Math.max(0,Math.floor((progress-30)/ROUTE_LENGTH)),lastCycle=Math.floor((progress+260)/ROUTE_LENGTH);
  for(let cycle=firstCycle;cycle<=lastCycle;cycle++){if(scheduledCycles.has(cycle))continue;scheduledCycles.add(cycle);const base=cycle*ROUTE_LENGTH;
   for(const e of planFor(cycle))if(e.s>startOffset+30){spawn(e.type,e.lane,e.s,{velocity:e.velocity||0,initialS:e.s,previousS:e.s,age:0,urban:true,...(e.type==='npc'?{offset:e.lane===0?-7.2:7.2}:{})});if(e.type==='train')for(let j=0;j<7;j++)spawn('roofDocument',e.lane,e.s-10+j*3,{item:true,roof:true});}
   spawn('gate',1,base+232);for(let lane=0;lane<3;lane++)spawn('launch',lane,base+246);
   const ringLanes=[1,2,1,0,1,2,1,0,1,2],ringHeights=[1,1,2,2,1,0,0,1,2,1];
   for(let i=0;i<ringLanes.length;i++)spawn('ring',ringLanes[i],base+265+i*13,{flyLevel:ringHeights[i]});
   spawn('drone',0,base+303,{flyLevel:1});spawn('drone',2,base+349,{flyLevel:2});spawn('drone',0,base+381,{flyLevel:0});
  }
 }
 function reset(){clearEntities();lane=1;x=0;jump=0;vy=0;slide=0;jumps=0;distance=0;documents=0;elapsed=0;health=3;score=0;combo=0;maxCombo=0;comboTimer=0;rings=0;dodges=0;missionIndex=0;missionCount=0;rowIndex=0;invulnerable=0;slow=0;flyY=0;flightTarget=1;shake=0;
  stats=freshStats();feedback={bursts:0,particlesSpawned:0};speedView.reset();lastCheckpoint=0;pursuit=createPursuit();supportId=null;cop.visible=false;
  startOffset=selectedMode==='sky'?226:selectedMode==='rush'?510:0;progress=startOffset;level=difficultyAt(0,selectedMode==='rush').level;lastLevel=level;lastZone='';baseSpeed=16;nextRow=progress+58;for(const k in powers)powers[k]=0;for(let i=0;i<particleCount;i++)life[i]=0;
  lastShieldS=startOffset;previousProgress=progress;previousX=0;renderX=0;
  if(selectedMode==='street'){for(let i=0;i<7;i++)spawn('document',1,16+i*2.3);}
  player.visible=true;player.rotation.set(0,0,0);body.rotation.set(0,0,0);body.scale.set(1,1,1);scheduleWorld();positionEntities();routeView.update(progress,holes());updateRunner(0,false);updateHUD();
 }
 function start(){recorder.finish('restarted');reset();recorder.begin();$('modal-backdrop').hidden=true;setState('countdown');countdown=3.1;$('countdown').textContent='3';sound('start');}
 function menu(){recorder.finish('abandoned');clearEntities();speedView.reset();pursuit.active=false;supportId=null;$('modal-backdrop').hidden=true;$('countdown').textContent='';$('toast').classList.remove('show');$('warning').classList.remove('show');$('pursuit-hud').hidden=true;setState('menu');distance=0;progress=45;startOffset=0;for(const k in powers)powers[k]=0;flyY=0;jump=0;slide=0;invulnerable=0;player.visible=true;routeView.update(progress);}
 let primaryAction=()=>{},secondaryAction=()=>{};
 function modal(tag,title,html,primary,action,secondary='回到首页',secondaryFn=menu){$('modal-tag').textContent=tag;$('modal-title').textContent=title;$('modal-body').innerHTML=html;$('modal-primary').innerHTML=primary+' <span>↗</span>';$('modal-secondary').textContent=secondary;primaryAction=action;secondaryAction=secondaryFn;$('modal-backdrop').hidden=false;requestAnimationFrame(()=>$('modal-primary').focus());}
 function pause(){if(!['running','countdown','resuming'].includes(state))return;const prev=state;setState('paused');modal('TAKE A BREATH','稍作休庭',`<p>已完成 ${Math.floor(distance)} 米 · ${score} 案件积分<br>生命、道具和飞行状态已保留。</p>`,'继续奔跑',()=>resume(prev));}
 function resume(prev='running'){$('modal-backdrop').hidden=true;lastTime=performance.now();if(prev==='countdown')setState(prev);else{setState('resuming');countdown=2.1;}}
 function end(type){setState('over');sound('crash');const isBest=distance>best;best=Math.max(best,Math.floor(distance));bestScore=Math.max(score,bestScore);try{localStorage.setItem('counsel-best',String(best));localStorage.setItem('counsel-score',String(bestScore));}catch{}$('intro-best').textContent=String(best).padStart(4,'0');const names={car:'轿车',taxi:'出租车',beam:'施工横杆',cone:'锥桶围栏',barrier:'路障',bus:'市区巴士',gap:'天空断口',drone:'空中无人机',oncoming:'迎面汽车',train:'列车',npc:'横穿行人',accident:'追尾事故',police:'瓜皮警官'};const tip=type==='police'?'追逐期间连续失误会被追上；保持稳定路线，撑过追逐即可逃脱。':type==='train'?'沿金色坡道登上车顶，或提前二段跳；撞向车身会受伤。':type==='oncoming'?'迎面汽车有独立速度，看到闪灯请提前换道。':type==='gap'?'断口可跳过，也可提前换到完整的赛道。':type==='drone'?'飞行中按 ↑ ↓ 调整高度，或左右换道躲开无人机。':type==='beam'?'按 ↓ 滑铲穿过横杆。':'连续按两次 ↑ 可以二段跳；车辆也可以提前换道避让。';
  recorder.finish('finished',{obstacle:type});
  modal(isBest?'NEW PERSONAL BEST':'CASE CLOSED','休庭，下次再战。',`<p>最后一击：${names[type]||'街头障碍'}。${tip}</p><div class="result-grid"><div><strong>${Math.floor(distance)}<small> m</small></strong><span>本次距离 · 最佳 ${best} m</span></div><div><strong>${score}</strong><span>案件积分 · 最佳 ${bestScore}</span></div><div><strong>×${Math.min(5,1+Math.floor(maxCombo/10))}</strong><span>最高连击倍率</span></div><div><strong>${rings} / ${missionCount}</strong><span>空中光环 / 完成任务</span></div></div>`,'再来一局',start);
 }
 function help(){if(!$('modal-backdrop').hidden)return;const prev=state;if(['running','countdown','resuming'].includes(state))setState('paused');const close=()=>['running','countdown','resuming'].includes(prev)?resume(prev):$('modal-backdrop').hidden=true;
  modal('CITY PURSUIT · V2.3','小心，瓜皮警官！',`<div class="guide-row"><b>← → / A D</b><span>丝滑换道；手机滑动即时响应</span></div><div class="guide-row"><b>↑ / W / 空格</b><span>跳跃，空中可二段跳；↓ 滑铲或快速下落</span></div><div class="guide-row"><b>瓜皮警官</b><span>警笛响起后保持奔跑；受伤会让警官靠近，撑过追逐即可逃脱</span></div><div class="guide-row"><b>火车车顶</b><span>沿金色坡道登顶，或二段跳落上车顶；收公文后跳回街道</span></div><div class="guide-row"><b>迎面汽车</b><span>注意闪灯与路面预警，提前换道</span></div><div class="guide-row"><b>街头突发</b><span>行人横穿、追尾事故随机占道；留意橙色提示</span></div><div class="guide-row"><b>天空快线</b><span>弹射展开纸翼，↑ ↓ 调高度，左右换道穿环</span></div><p>护盾变为稀有道具：取消开局与任务赠盾，地图护盾间隔至少 30 秒。每局三格生命，P / Esc 暂停。街道遭遇前后预留换道空间。</p>`,'准备好了',close,'关闭',close);
 }
 function action(a){if(state!=='running')return;const oldLane=lane;if(a==='left')lane=Math.max(0,lane-1);if(a==='right')lane=Math.min(2,lane+1);if(lane!==oldLane)stats.laneChanges++;
  if(powers.flight>0){if(a==='jump')flightTarget=Math.min(2,flightTarget+1);if(a==='slide')flightTarget=Math.max(0,flightTarget-1);return;}
  if(a==='jump'&&jumps<2){stats.jumps++;if(jumps===1)stats.doubleJumps++;slide=0;supportId=null;vy=jumps===0?10.6:10.2;jump=Math.max(.001,jump);jumps++;sound('jump');if(jumps===2)burstAt(progress,x,jump+.4);}
  // Full beam traversal needs 125 ms after entry, not just a safe entry tick.
  if(a==='slide'){stats.slides++;slide=1.05;if(jump>0)vy=-16;}
 }
 $('start').onclick=start;$('help').onclick=help;$('pause').onclick=pause;$('modal-primary').onclick=()=>primaryAction();$('modal-secondary').onclick=()=>secondaryAction();
 $('records').onclick=()=>{pause();Promise.resolve(recorder.open()).catch(()=>toast('无法打开记录面板，请从桌面菜单重试。'));};$('home').onclick=e=>{e.preventDefault();menu();};
 globalThis.runnerRecords?.onCommand(command=>{if(command==='home')menu();else if(command==='pause')pause();else if(command==='togglePause'){if(state==='paused')$('modal-primary').click();else pause();}});
 document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{selectedMode=b.dataset.mode;document.querySelectorAll('[data-mode]').forEach(el=>{el.classList.toggle('selected',el===b);el.setAttribute('aria-pressed',el===b?'true':'false');});$('mode-description').textContent=selectedMode==='sky'?'直接进入云端：弹射飞行、空中光环与悬空断口。':selectedMode==='rush'?'从三级难度起跑：巴士、密集障碍与整排挑战。':'街道 → S 弯 → 云端飞行 → 车流高峰，无限循环。';});
 $('sound').onclick=()=>{soundEnabled=!soundEnabled;$('mute-mark').hidden=soundEnabled;$('sound').setAttribute('aria-label',soundEnabled?'关闭音效':'开启音效');$('sound').title=soundEnabled?'关闭音效':'开启音效';sound('pickup');};
 addEventListener('keydown',e=>{const map={ArrowLeft:'left',a:'left',A:'left',ArrowRight:'right',d:'right',D:'right',ArrowUp:'jump',w:'jump',W:'jump',' ':'jump',ArrowDown:'slide',s:'slide',S:'slide'};if(map[e.key]&&['running','countdown','resuming'].includes(state)){e.preventDefault();if(!e.repeat)action(map[e.key]);}if(['p','P','Escape'].includes(e.key)){e.preventDefault();if(state==='paused'&&!$('modal-backdrop').hidden)$('modal-primary').click();else pause();}});
 let touchStart=null;canvas.addEventListener('pointerdown',e=>{touchStart={x:e.clientX,y:e.clientY,id:e.pointerId};canvas.setPointerCapture(e.pointerId);});
 function swipe(e){if(!touchStart||e.pointerId!==touchStart.id)return;const dx=e.clientX-touchStart.x,dy=e.clientY-touchStart.y;if(Math.max(Math.abs(dx),Math.abs(dy))<24)return;action(Math.abs(dx)>Math.abs(dy)?dx>0?'right':'left':dy>0?'slide':'jump');touchStart.x=e.clientX;touchStart.y=e.clientY;}
 canvas.addEventListener('pointermove',swipe);canvas.addEventListener('pointerup',e=>{swipe(e);touchStart=null;});canvas.addEventListener('pointercancel',()=>touchStart=null);canvas.addEventListener('lostpointercapture',()=>touchStart=null);canvas.style.touchAction='none';document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('pointerdown',e=>{e.preventDefault();action(b.dataset.action);}));document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
 addEventListener('blur',pause);
 const zoneNames={street:'华尔街 · S 弯街区',ramp:'上升匝道 · 前往云端',sky:'云端快线 · SKYLINE',descent:'俯冲回城 · 准备着陆',rush:'百老汇 · 高峰车流'};
 function updateHUD(){
  $('pursuit-hud').hidden=!pursuit.active;$('pursuit-gap').textContent=Math.max(0,pursuit.gap).toFixed(0)+' m';$('pursuit-fill').style.width=Math.max(3,(1-pursuit.gap/20)*100)+'%';$('pursuit-label').textContent=pursuit.gap<7?'警官逼近！避开下一处障碍':'瓜皮警官追逐中 · 稳住就能甩开';$('roof-guide').hidden=!supportId;
  $('distance').textContent=String(Math.floor(distance)).padStart(4,'0');$('coins').textContent=documents;$('speed').textContent=Math.round(baseSpeed*(powers.boost>0?1.45:1)*(slow>0?.65:1)*3.6);$('score').textContent=score;$('hearts').textContent='♥'.repeat(health)+'♡'.repeat(3-health);$('hearts').setAttribute('aria-label',`剩余 ${health} 格生命`);
  for(const k in powers){const el=$(k+'-status');el.classList.toggle('active',powers[k]>0);$(k+'-time').textContent=Math.ceil(powers[k])+'s';el.querySelector('i').style.transform=`scaleX(${powers[k]/POWER_SECONDS[k]})`;}
  const r=routeAt(progress);$('zone-name').textContent=zoneNames[r.zone];$('level').textContent=`LV.${level}`;$('route-progress').style.width=r.p/ROUTE_LENGTH*100+'%';$('combo').textContent=combo>0?`×${Math.min(5,1+Math.floor(combo/10))} · ${combo} 连击`:'收集公文，点亮连击';$('combo').classList.toggle('hot',combo>=10);
  const flightActive=powers.flight>0;$('flight-guide').hidden=!flightActive;$('altitude').textContent=['低空','中空','高空'][flightTarget];
  const goal=MISSION_DEFS[missionIndex];if(goal){const values={documents,distance,rings,dodges},value=Math.min(goal.target,Math.floor(values[goal.key]));$('mission-name').textContent=goal.label;$('mission-count').textContent=value+'/'+goal.target;$('mission-progress').style.width=value/goal.target*100+'%';}else{$('mission-name').textContent='全部委托已完成';$('mission-count').textContent='✓';$('mission-progress').style.width='100%';}
  $('mission-title').textContent=`今日委托 ${Math.min(missionIndex+1,4)} / 4`;
 }
 function updateMission(){const goal=MISSION_DEFS[missionIndex];if(!goal)return;const values={documents,distance,rings,dodges};if(values[goal.key]<goal.target)return;missionCount++;score+=[300,400,600,800][missionIndex];if(missionIndex===2)powers.magnet=10;else if(missionIndex!==0)health=Math.min(3,health+1);toast(`委托完成！${goal.reward}`,3);sound('mission');burstAt(progress,x,2+flyY);missionIndex++;recorder.event('mission',{mission:goal.key});}
 function chain(amount=1){combo+=amount;maxCombo=Math.max(maxCombo,combo);comboTimer=4;return Math.min(5,1+Math.floor(combo/10));}
 function grantPower(type){powers[type]=POWER_SECONDS[type];stats.powerUps[type]++;recorder.event('power',{power:type});sound('power');toast(type==='shield'?'护盾就绪 · 抵挡一次伤害':type==='boost'?'全速冲刺 · 冲破前方障碍':'磁铁开启 · 收集沿途公文');burstAt(progress,x,1.5+flyY);}
 function damage(e){e.hit=true;combo=0;comboTimer=0;health--;stats.collisions++;stats.hitTypes[e.type]=(stats.hitTypes[e.type]||0)+1;recorder.event('collision',{obstacle:e.type,result:'damage'});shake=.5;slow=1.5;invulnerable=2.6;sound('crash');burstAt(progress,x,1.2+flyY);if(stumblePursuit(pursuit)){stats.caught++;recorder.event('pursuit',{result:'caught'});end('police');return;}if(health<=0){end(e.type);return;}toast(e.type==='gap'?'安全绳救回！提前跳跃或换道':pursuit.active?'失误！瓜皮警官靠近了':'稳住！还有 '+health+' 格生命');if(e.type==='gap'){jump=1;vy=7;jumps=1;}}
 function holes(){return entities.filter(e=>e.type==='gap').map(e=>({s:e.s,lane:e.lane}));}
 function moveStreet(dt){for(const e of entities){e.previousS=e.s;e.previousOffset=e.offset;if(!e.urban)continue;const delta=e.s-progress;
   if(!e.activated&&delta<(e.type==='oncoming'?105:80)){e.activated=true;recorder.event('street',{obstacle:e.type});if(e.type==='npc')stats.npcEvents++;if(e.type==='accident')stats.accidentEvents++;}
   if(e.type==='oncoming'&&e.activated){e.s+=e.velocity*dt;if(!e.warned&&delta>0){e.warned=true;warn('! 迎面汽车 · 看闪灯，提前换道');sound('crash');}}
   if(e.type==='npc'){const side=e.lane===0?-1:1;if(e.activated)e.age+=dt;const t=Math.min(1,e.age/1.6);e.offset=side*(7.2-4*t);if(delta<-5)e.offset+=side*Math.min(4,(progress-e.s-5)*.15);if(e.activated&&!e.warned){e.warned=true;warn('! 行人横穿 · 留意路边');}}
   if(e.type==='accident'&&delta<80&&!e.warned){e.warned=true;warn('! 前方追尾占道 · 提前绕行');}
   if(e.type==='train'&&delta<75&&!e.warned){e.warned=true;toast('↑ 金色坡道可上车顶 · 沿公文路线前进',3.5);}
  }}
 function resolvePlatforms(){
  const old=supportId;supportId=null;if(powers.flight>0||flyY>.1)return;
  for(const e of entities){if(e.type!=='train')continue;const top=trainSurface(progress,x,e);if(top==null)continue;const previousTop=trainSurface(previousProgress,previousX,e);
   if(landOnSurface(previousFeet,jump,vy,top,previousTop)||(old===e&&vy<=0&&previousFeet<top+.2)){
    supportId=e;jump=top;vy=0;jumps=0;slide=Math.max(0,slide);
    if(old!==e){stats.trainBoardings++;recorder.event('train',{result:'board'});}break;
   }
  }
  if(old&&!supportId&&jump>0&&vy<=0){jumps=Math.max(1,jumps);recorder.event('train',{result:'leave'});}
 }
 function positionEntities(){for(const e of entities){let offset=e.offset,lift=0;if(e.type==='document'||['shield','boost','magnet'].includes(e.type)){lift=1.35+Math.sin(time*3+e.s)*.1;}else if(e.type==='ring'||e.type==='drone')lift=4.4+e.flyLevel*2+1.2;
   if(e.roof)lift=TRAIN.height+1.1+Math.sin(time*3+e.s)*.08;
   if(e.type==='car'||e.type==='taxi')offset+=Math.sin(time*1.2+e.s)*.2;
   const delta=e.s-progress;if(powers.magnet>0&&e.type==='document'&&delta<18&&delta>-4){const t=clamp((18-delta)/15,0,1);offset=T.MathUtils.lerp(offset,x,t);lift=T.MathUtils.lerp(lift,1.3+flyY+jump,t);}
   const p=placeOnRoute(e.mesh,e.s,offset,progress,lift);if(e.item&&e.type!=='ring'){e.mesh.rotation.y=p.yaw+time*1.8;}if(e.type==='ring'){e.mesh.rotation.z=Math.sin(time*2+e.s)*.1;}if(e.type==='drone'){e.mesh.position.x+=Math.sin(time*2+e.s)*.45;e.mesh.position.y+=Math.sin(time*4+e.s)*.2;for(const m of e.mesh.children)if(m.userData.rotor)m.rotation.y+=.6;}if(e.type==='train')urban.placeTrain(e.mesh,e,progress);urban.animate(e.mesh,e.type,time);e.visualOffset=offset;
  }}
 function updateEntities(){for(let i=entities.length-1;i>=0;i--){const e=entities[i],delta=e.s-progress,dx=Math.abs((e.visualOffset??e.offset)-x),flight=flyY>1.7;
   if(e.type==='launch'&&!e.hit&&Math.abs(delta)<1.8&&dx<1.5){e.hit=true;powers.flight=9;stats.powerUps.flight++;recorder.event('launch');flightTarget=1;jump=0;vy=0;slide=0;jumps=0;toast('纸翼展开！↑ ↓ 调整高度，穿过光环',3.5);sound('power');burstAt(progress,x,1.5);}
   else if(e.item&&!e.hit&&Math.abs(delta)<1.8){
    const magnet=powers.magnet>0&&e.type==='document'&&delta<16;let can=dx<1.35||magnet;
    if(e.type==='ring')can=dx<1.1&&Math.abs(flyY+jump-(4.4+e.flyLevel*2))<1.35;
    else can=can&&Math.abs(flyY+jump-(e.roof?TRAIN.height:0))<1.5;
    if(can){e.hit=true;if(e.type==='document'||e.type==='roofDocument'){documents++;score+=(e.roof?50:25)*chain();sound('pickup');}else if(e.type==='ring'){rings++;documents+=3;score+=150*chain(3);sound('ring');burstAt(e.s,e.offset,flyY+1.2);if(rings%3===0)toast(`穿环连击！已收集 ${rings} 个光环`);}else grantPower(e.type);}
   }else if(!e.item&&!['launch','gate'].includes(e.type)&&!e.hit){
    const depth=e.type==='train'?TRAIN.halfLength:e.type==='accident'?6.8:e.type==='bus'?4.1:['car','taxi','oncoming'].includes(e.type)?2.6:e.type==='gap'?2.5:1;
    if(delta<20&&delta>13&&e.required&&!e.warned){e.warned=true;warn(e.required==='jump'?'↑  整排路障 · 准备跳跃':'↓  整排横杆 · 准备滑铲');}
    const contact=sweptContact(previousProgress,progress,e.previousS??e.s,e.s,depth);
    const contactX=contact==null?x:previousX+(x-previousX)*contact,contactOffset=contact==null?e.offset:(e.previousOffset??e.offset)+(e.offset-(e.previousOffset??e.offset))*contact;
    if(contact!=null&&invulnerable<=0){let result='clear';const offset=contactOffset-contactX;
     if(e.type==='drone'){if(Math.abs(flyY+jump-(4.4+e.flyLevel*2))<1.3)result=collisionOutcome(powers,'drone',0,false,offset);}
     else if(!flight){const feet=previousFeet+(jump-previousFeet)*(contact??1);if(e.type==='train'){if(supportId!==e&&feet<TRAIN.height-.12)result=collisionOutcome(powers,'train',0,false,offset);}else result=collisionOutcome(powers,e.type,feet,slide>0,offset);}
     if(result==='smash'||result==='shield'){e.hit=true;score+=40;if(result==='shield'){stats.shieldBlocks++;powers.shield=0;invulnerable=1.2;toast('护盾破裂 · 成功挡住伤害');}else stats.smashed++;recorder.event('collision',{obstacle:e.type,result});burstAt(e.s,e.offset,1.3+flyY);sound('power');}
     else if(result==='crash'){damage(e);if(state==='over')break;}
    }
    if(delta<-depth&&!e.passed&&!e.hit){e.passed=true;dodges++;if(e.type==='oncoming')stats.trafficDodges++;if(dx>1.25&&dx<2.6){score+=50*chain();if(combo%7===0)toast('极限擦身！连击加分');}}
   }
   if((e.hit&&!['gap','train'].includes(e.type))||delta<-40){release(e);entities.splice(i,1);}
  }}
 function updateRunner(dt,running){
  if(state==='menu')x=smoothLane(x,innerWidth<760?1.1:2.6,dt);const old=renderX;renderX=x;const lean=clamp((old-x)*2,-.3,.3),p=placeOnRoute(player,progress,x,progress,jump+flyY);
  player.rotation.z=T.MathUtils.damp(player.rotation.z,lean+(powers.flight>0?(LANES[lane]-x)*.1:0),12,dt);player.rotation.y=p.yaw+lean*.4;player.rotation.x=Math.atan(p.slope)*.65;
  const sp=pointAt(progress,x,progress,.09);shadow.position.set(sp.x,sp.y,sp.z);shadow.material.opacity=Math.max(.1,1-(jump+flyY)*.1);shadow.rotation.z=-p.yaw;
  const crouch=slide>0&&powers.flight<=0;body.scale.y=T.MathUtils.damp(body.scale.y,crouch?.46:1,20,dt);body.rotation.x=T.MathUtils.damp(body.rotation.x,crouch?-.6:powers.flight>0?.3:0,16,dt);body.position.z=crouch?-.35:0;
  if(running||state==='menu'||state==='countdown'){animationTime+=dt*(running?(powers.boost>0?17:12):7);const f=animationTime;body.position.y=crouch?.05:Math.abs(Math.sin(f))*.06;for(const s of [-1,1]){limbs['leg'+s].rotation.x=crouch?-1.1:Math.sin(f)*.75*s;limbs['knee'+s].rotation.x=crouch?1.8:Math.max(0,-Math.sin(f)*s)*.85;limbs['arm'+s].rotation.x=crouch?-1:Math.sin(f)*-.8*s;}}
  if(jump>.1||powers.flight>0){limbs['leg-1'].rotation.x=-.5;limbs['leg1'].rotation.x=.35;limbs['arm-1'].rotation.x=-.7;}
  if(powers.flight>0){limbs['arm-1'].rotation.z=-1;limbs['arm1'].rotation.z=1;}else{limbs['arm-1'].rotation.z=T.MathUtils.damp(limbs['arm-1'].rotation.z,0,12,dt);limbs['arm1'].rotation.z=T.MathUtils.damp(limbs['arm1'].rotation.z,0,12,dt);}
  shieldMesh.visible=powers.shield>0;shieldMesh.rotation.y+=dt*.4;shieldMesh.material.opacity=.1+Math.sin(time*4)*.02;boostRing.visible=powers.boost>0;boostRing.scale.setScalar(1+Math.sin(time*12)*.08);wings.visible=flyY>.6;wings.rotation.z=Math.sin(time*3)*.035;player.visible=!(invulnerable>0&&Math.floor(time*12)%2===0);
  cop.visible=state==='menu'||pursuit.active;
  if(cop.visible){copX=smoothLane(copX,state==='menu'?-1.4:x,dt);const behind=state==='menu'?3:pursuit.gap;placeOnRoute(cop,progress-behind,copX,progress);cop.scale.setScalar(state==='menu'?.95:innerWidth<760?.74:.86);urban.animatePolice(cop,time,pursuit.active);}
 }
 function updateGame(dt){
  previousProgress=progress;previousX=x;previousFeet=jump;x=smoothLane(x,LANES[lane],dt);
  elapsed+=dt;const d=difficultyAt(elapsed,selectedMode==='rush');level=d.level;baseSpeed=d.speed;const speed=baseSpeed*(powers.boost>0?1.45:1)*(slow>0?.65:1),dz=speed*dt;distance+=dz;progress=startOffset+distance;for(const k in powers)powers[k]=Math.max(0,powers[k]-dt);invulnerable=Math.max(0,invulnerable-dt);slow=Math.max(0,slow-dt);slide=Math.max(0,slide-dt);shake=Math.max(0,shake-dt);
  stats.peakSpeed=Math.max(stats.peakSpeed,speed*3.6);if(powers.flight>0)stats.flightSeconds+=dt;const currentZone=routeAt(progress).zone;stats.zoneSeconds[currentZone]=(stats.zoneSeconds[currentZone]||0)+dt;
  if(comboTimer>0){comboTimer-=dt;if(comboTimer<=0)combo=0;}
  const wasFlying=flyY>0;if(powers.flight>0){flyY=T.MathUtils.damp(flyY,4.4+flightTarget*2,6,dt);jump=0;vy=0;jumps=0;}else{flyY=Math.max(0,flyY-dt*4);if(wasFlying&&flyY===0){recorder.event('land');toast('着陆！留意天空断口');invulnerable=Math.max(invulnerable,1);}if(jump>0||vy>0){vy-=28*dt;jump+=vy*dt;if(jump<=0){groundImpact(vy);jump=0;vy=0;jumps=0;}}}
  scheduleWorld();moveStreet(dt);resolvePlatforms();if(supportId)stats.trainSeconds+=dt;
  const zone=routeAt(progress).zone,pEvent=stepPursuit(pursuit,dt,elapsed,['street','rush'].includes(zone)&&progress%760<720,powers.flight>0);
  if(pEvent==='start'){stats.chases++;recorder.event('pursuit',{result:'start'});warn('⚑ 瓜皮警官出现！别撞上障碍');sound('siren');}
  if(pEvent==='escape'){stats.escapes++;score+=350;recorder.event('pursuit',{result:'escape'});toast('成功甩开瓜皮警官！+350 分',3);}
  positionEntities();updateEntities();if(state==='over')return;updateMission();
  const r=routeAt(progress);if(r.zone!==lastZone){recorder.event('zone',{zone:r.zone});if(lastZone){warn(r.zone==='ramp'?'↑  上升匝道 · 前方天空快线':r.zone==='sky'?'✦  云端赛道 · 踩青色弹射板起飞':r.zone==='descent'?'↘  俯冲回城 · 准备地面障碍':r.zone==='rush'?'▰  高峰车流 · 注意长巴士':'↗  新一轮城市巡航');}lastZone=r.zone;}
  if(level!==lastLevel){lastLevel=level;recorder.event('level',{level});toast(`LV.${level} · 车流升级，障碍波次加密`);}if(elapsed-lastCheckpoint>=5){lastCheckpoint=elapsed;recorder.checkpoint();}
  for(const cycle of encounterPlans.keys())if(cycle<Math.floor(progress/760)-1){encounterPlans.delete(cycle);scheduledCycles.delete(cycle);}
  routeView.update(progress,holes());updateHUD();
 }
 const lookTarget=new T.Vector3(),cameraTarget=new T.Vector3(),cameraLookTarget=new T.Vector3();
 function updateCamera(dt){const narrow=innerWidth<760,r=routeAt(progress);if(state==='menu'){
   const pos=pointAt(progress,0,progress);camera.position.lerp(new T.Vector3(Math.sin(r.yaw)*(narrow?18:11)-.8,r.height+(narrow?6.5:5.4),3+Math.cos(r.yaw)*(narrow?18:11)),1-Math.exp(-dt*4));const p=pointAt(progress+18,narrow?-1.5:-3.8,progress,2);lookTarget.lerp(new T.Vector3(p.x,p.y,p.z),1-Math.exp(-dt*6));
  }else{const back=pursuit.active?22+pursuit.gap*.5:narrow?19:11.4,p=pointAt(progress,0,progress);const target=new T.Vector3(Math.sin(r.yaw)*back+x*.13,p.y+(pursuit.active?9.5:narrow?8.4:6.4)+flyY*.7,3+Math.cos(r.yaw)*back);if(state==='running'){const impact=Math.min(shake,.32);target.x+=Math.sin(time*43)*impact*.35;target.y+=Math.sin(time*53)*impact*.25;const vibration=speedView.amount*(narrow?.014:.024);target.x+=Math.sin(time*31)*vibration;target.y+=Math.sin(time*37)*vibration*.6;}cameraTarget.copy(target);camera.position.lerp(target,1-Math.exp(-dt*10));const view=pointAt(progress+19,x*.08,progress,1.8+flyY*.72);cameraLookTarget.set(view.x,view.y,view.z);lookTarget.lerp(cameraLookTarget,1-Math.exp(-dt*11));}
  camera.lookAt(lookTarget);const bend=routeAt(progress+14).yaw-r.yaw;camera.rotateZ(clamp(-bend*.35,-.055,.055));const fov=powers.flight>0?61:powers.boost>0?64:55;camera.fov=T.MathUtils.damp(camera.fov,fov,4,dt);camera.updateProjectionMatrix();
 }
 function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();}addEventListener('resize',resize);resize();
 // Fixed time steps keep every collision and flight control stable on slower devices.
 let accumulator=0;
 function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-lastTime)/1000,.1);lastTime=now;time+=dt;
  if(state==='countdown'||state==='resuming'){countdown-=dt;$('countdown').textContent=countdown>.6?String(Math.ceil(countdown-.1)):'GO';if(countdown<=0){$('countdown').textContent='';setState('running');toast(selectedMode==='sky'?'天空快线 · 踩青色箭头板起飞':'开庭在即 · 三格生命，放心挑战');}}
  if(state==='running'){accumulator+=dt;let steps=0;while(accumulator>=1/60&&steps<6&&state==='running'){updateGame(1/60);accumulator-=1/60;steps++;}}else accumulator=0;
  if(state==='menu'){progress+=dt*3;positionEntities();routeView.update(progress);}
  if(state!=='paused'&&state!=='over')updateRunner(dt,state==='running');
  updateSpeedView(dt);updateCamera(dt);
  if(!['paused','over'].includes(state)){if(toastTime>0){toastTime-=dt;if(toastTime<=0)$('toast').classList.remove('show');}if(warningTime>0){warningTime-=dt;if(warningTime<=0)$('warning').classList.remove('show');}}
  if(!['paused','over'].includes(state))updateParticles(dt);
  renderer.render(scene,camera);
 }
 function updateParticles(dt){for(let i=0;i<particleCount;i++){if(life[i]>0){life[i]-=dt;positions[i*3]+=velocities[i*3]*dt;positions[i*3+1]+=velocities[i*3+1]*dt;positions[i*3+2]+=velocities[i*3+2]*dt;velocities[i*3+1]-=9*dt;}else positions[i*3+1]=-100;}pg.attributes.position.needsUpdate=true;}
 function updateSpeedView(dt){if(['paused','over'].includes(state))return;const speed=baseSpeed*(powers.boost>0?1.45:1)*(slow>0?.65:1);speedView.update(dt,{running:state==='running',speed,progress,x,grounded:jump<.05&&flyY<.05&&!supportId,safeGround:routeAt(progress).height<.05&&routeAt(progress-5).height<.05&&!entities.some(e=>e.type==='gap'&&Math.abs(e.s-progress)<12)});}
 menu();const p=pointAt(progress,0,progress);camera.position.set(-2,p.y+6,16);const look=pointAt(progress+18,-3,progress,2);lookTarget.set(look.x,look.y,look.z);updateRunner(.1,false);updateCamera(.1);renderer.render(scene,camera);$('loading').hidden=true;requestAnimationFrame(frame);
 return {
  inspect(){return {state,lane,x,jump,vy,slide,jumps,invulnerable,shake,particles:life.reduce((n,v)=>n+(v>0?1:0),0),feedback:{...feedback},visual:{...speedView.inspect(),shadowMapSize:ctx.sun?.shadow.mapSize.x,drawCalls:renderer.info?.render.calls,triangles:renderer.info?.render.triangles,geometries:renderer.info?.memory.geometries,textures:renderer.info?.memory.textures},camera:{position:camera.position.toArray(),target:cameraTarget.toArray(),look:lookTarget.toArray(),lookTarget:cameraLookTarget.toArray()},progress,elapsed,health,powers:{...powers},support:Boolean(supportId),pursuit:{...pursuit},stats:JSON.parse(JSON.stringify(stats)),entities:entities.map(e=>({type:e.type,lane:e.lane,s:e.s,offset:e.offset,urban:e.urban,hit:e.hit}))};},
  action,
  scenario(options={}){
   recorder.finish('restarted');reset();clearEntities();startOffset=0;progress=options.progress??80;distance=progress;elapsed=options.elapsed??0;lane=options.lane??1;x=LANES[lane];jump=options.jump??0;vy=options.vy??0;health=3;supportId=null;nextRow=progress+10000;
   for(let c=Math.max(0,Math.floor(progress/760)-1);c<=Math.floor(progress/760)+1;c++)scheduledCycles.add(c);
   for(const e of options.entities||[])spawn(e.type,e.lane,e.s,{urban:['train','npc','oncoming','accident'].includes(e.type),previousS:e.s,age:0,velocity:e.type==='oncoming'?-9:0,...e});
   for(const k in powers)powers[k]=options.powers?.[k]||0;pursuit={...createPursuit(()=>0),...options.pursuit};previousProgress=progress;previousX=x;previousFeet=jump;renderX=x;setState('running');$('modal-backdrop').hidden=true;recorder.begin();positionEntities();updateHUD();
  },
  step(seconds){for(let t=0;t<seconds-1e-10&&state==='running';t+=1/60){const dt=Math.min(1/60,seconds-t);time+=dt;updateGame(dt);updateRunner(dt,true);updateSpeedView(dt);updateCamera(dt);updateParticles(dt);}updateHUD();renderer.render(scene,camera);return this.inspect();}
 };
}
