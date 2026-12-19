(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const fmt = n => Number(n).toFixed(2);
  const signed = (n, suffix = '%') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}${suffix}`;
  const dotted = date => date.replaceAll('-', '.');
  const weekday = date => ['星期日','星期一','星期二','星期三','星期四','星期五','星期六'][new Date(date + 'T12:00:00+08:00').getUTCDay()];
  const COLOR = { up:'#ff677b',down:'#40d9ae',lime:'#d1f891',grid:'#ffffff0b',muted:'#70816f' };
  const state = { data: window.MARKET_DATA, adjust:'qfq', chart:'line', metric:'price', position:0, playing:false, speed:1, hover:-1, immersive:false, refreshing:false };
  let rows, base, n, calendarButtons = [], frameIndex = -1, frameTime = 0, previousTick = 0, toastTimer, refreshGeneration = 0;
  const canvas = $('mainChart'), ctx = canvas.getContext('2d');
  let chartSize = { w:0,h:0,ratio:1 }, geometry;
  const value = row => row[state.adjust];
  const currentIndex = () => Math.min(n - 1, Math.max(0, Math.floor(state.position + 0.000001)));
  const calcReturn = price => (price / value(base).close - 1) * 100;
  const tone = number => number >= 0 ? 'up' : 'down';
  function setNumber(id, text, number) { const el = $(id); el.textContent = text; el.classList.remove('up','down'); if (number !== undefined) el.classList.add(tone(number)); }
  function prepare(reset = true) {
    const ordered = [...state.data.rows].sort((a,b) => a.date.localeCompare(b.date));
    base = ordered.find(r => r.date === '2026-04-30');
    rows = ordered.filter(r => r.date >= '2026-05-01'); n = rows.length;
    if (!base || !n) throw new Error('缺少基准日或五月以来的行情');
    if (reset) state.position = n - 1;
    frameIndex = -1;
    $('timeline').max = n - 1;
    $('endDate').textContent = rows.at(-1).date.slice(5).replace('-', '.');
    $('periodText').textContent = `2026.05.01 — ${dotted(rows.at(-1).date)}`;
    $('headerDate').textContent = `${dotted(rows.at(-1).date)} 数据快照`;
    $('chartPeriod').textContent = `${n} 个交易日`;
    renderSummary(); renderMilestones(); renderCalendar(); renderFrame(); syncPlayer(); draw();
    $('snapshotText').textContent = `快照：${state.data.asOf}（北京时间）`;
    $('aboutTime').textContent = `当前数据覆盖 2026 年 5 月 6 日至 ${rows.at(-1).date}，共 ${n} 个交易日。快照获取时间：${state.data.asOf}（北京时间）。${rows.at(-1).partial ? '最后一条为盘中报价，尚未收盘。' : '最后一条为已收盘日线。'}`;
  }
  function extrema() {
    let peak = 0, low = 0, gain = 0, rolling = value(rows[0]).close, peakIndex = 0, maxDD = 0, ddStart = 0, ddEnd = 0;
    rows.forEach((r,i) => {
      const p = value(r);
      if (!r.partial && p.close > value(rows[peak]).close) peak = i;
      if (!r.partial && p.close < value(rows[low]).close) low = i;
      if (p.change > value(rows[gain]).change) gain = i;
      if (p.close > rolling) { rolling = p.close; peakIndex = i; }
      const dd = (p.close / rolling - 1) * 100;
      if (dd < maxDD) { maxDD = dd; ddStart = peakIndex; ddEnd = i; }
    });
    return { peak,low,gain,maxDD,ddStart,ddEnd };
  }
  function renderSummary() {
    const last = rows.at(-1), p = value(last), ret = calcReturn(p.close), ex = extrema();
    setNumber('totalReturn',signed(ret),ret);
    $('baselineText').textContent = `4/30 基准 ¥${fmt(value(base).close)}`;
    $('latestPrice').textContent = fmt(p.close);
    setNumber('latestChange',signed(p.change),p.change);
    $('latestStatus').textContent = last.partial ? '盘中快照' : '已收盘';
    $('latestTime').textContent = `${state.data.asOf} · 北京时间`;
    $('peakPrice').textContent = fmt(value(rows[ex.peak]).close);
    $('peakDate').textContent = dotted(rows[ex.peak].date) + (rows[ex.peak].partial ? ' · 盘中' : '');
    $('maxDrawdown').textContent = signed(ex.maxDD);
    $('drawdownDate').textContent = `${rows[ex.ddStart].date.slice(5).replace('-','/')} → ${rows[ex.ddEnd].date.slice(5).replace('-','/')} · 收盘 / 最新价`;
    document.querySelectorAll('.foot-label').forEach(e => e.textContent = state.adjust === 'qfq' ? '前复权' : '不复权');
    const closes = rows.map(r => value(r).close), min = Math.min(...closes), max = Math.max(...closes);
    const pts = closes.map((c,i) => `${(i/(n-1)*80).toFixed(1)},${(21-(c-min)/(max-min||1)*19).toFixed(1)}`).join(' ');
    $('returnSpark').innerHTML = `<svg viewBox="0 0 80 22" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${ret>=0?COLOR.up:COLOR.down}"/></svg>`;
  }
  function renderMilestones() {
    const ex = extrema();
    const items = [{label:'最高收盘',i:ex.peak,text:`¥${fmt(value(rows[ex.peak]).close)}`,color:'up'}, {label:'最低收盘',i:ex.low,text:`¥${fmt(value(rows[ex.low]).close)}`,color:'down'}, {label:'最大单日上涨',i:ex.gain,text:signed(value(rows[ex.gain]).change),color:'up'}];
    $('milestones').replaceChildren(...items.map((item,i) => {
      const button = document.createElement('button');button.className='milestone';button.type='button';button.title=`跳转至 ${rows[item.i].date}`;
      button.innerHTML = `<span class="milestone-index">0${i+1}</span><span class="milestone-label">${item.label}<small>${dotted(rows[item.i].date)}</small></span><strong class="${item.color}">${item.text}</strong>`;
      button.addEventListener('click',() => seek(item.i));return button;
    }));
  }
  function renderCalendar() {
    const fragment = document.createDocumentFragment();calendarButtons = [];
    const lookup = new Map(rows.map((r,i) => [r.date,{row:r,index:i}]));
    for (let month = 5; month <= 10; month++) {
      const key = `2026-${String(month).padStart(2,'0')}`;
      const monthRows = rows.filter(r => r.date.startsWith(key));
      const prevRows = state.data.rows.filter(r => r.date < key + '-01');
      const previous = prevRows.at(-1);
      const ret = monthRows.length && previous ? (value(monthRows.at(-1)).close/value(previous).close-1)*100 : null;
      const article = document.createElement('article');article.className='month';article.setAttribute('aria-label',`2026年${month}月涨跌日历`);
      article.innerHTML = `<div class="month-head"><span class="month-name"><b>${String(month).padStart(2,'0')}</b> 月</span><span class="month-return ${ret===null?'':tone(ret)}">${monthRows.at(-1)?.partial?'<small>至今</small>':''}${ret===null?'—':signed(ret)}</span></div><div class="week-labels" aria-hidden="true">${['一','二','三','四','五','六','日'].map(x=>`<span>${x}</span>`).join('')}</div>`;
      const grid = document.createElement('div');grid.className='month-grid';
      const offset = (new Date(`${key}-01T12:00:00+08:00`).getUTCDay()+6)%7;
      for(let i=0;i<offset;i++) { const empty=document.createElement('span');empty.className='day-cell blank';grid.append(empty); }
      const days = new Date(Date.UTC(2026,month,0)).getUTCDate();
      for(let day=1;day<=days;day++) {
        const date=`${key}-${String(day).padStart(2,'0')}`,record=lookup.get(date);
        const button=document.createElement('button');button.type='button';button.className='day-cell';button.textContent=day;
        if(record) {
          const change = value(record.row).change, strength=Math.min(Math.abs(change)/10,1);
          const rgb=change>=0?[224,75,99]:[31,169,129];
          button.style.background=`rgba(${rgb.join(',')},${0.24+strength*0.66})`;
          button.title=`${date} · ${signed(change)}${record.row.partial?' · 盘中':''}`;
          button.setAttribute('aria-label',button.title);
          button.dataset.index=record.index;
          if(record.row.partial)button.classList.add('partial');
          button.addEventListener('click',()=>seek(record.index));calendarButtons.push(button);
        } else {button.disabled=true;button.title=`${date} · 无交易记录`;}grid.append(button);
      }
      article.append(grid);fragment.append(article);
    }
    $('months').replaceChildren(fragment);
  }
  function renderFrame() {
    const index=currentIndex();
    if(index===frameIndex)return;
    frameIndex=index;const row=rows[index],p=value(row),ret=calcReturn(p.close),prev=value(index?rows[index-1]:base);
    $('frameCount').textContent=`${String(index+1).padStart(3,'0')} / ${n}`;
    $('frameDate').replaceChildren(document.createTextNode(dotted(row.date)+' '));
    const day=document.createElement('span');day.textContent=weekday(row.date);$('frameDate').append(day);
    setNumber('framePrice',fmt(p.close),p.change);
    setNumber('frameChange',`${signed(p.delta ?? p.close-prev.close,'')}  /  ${signed(p.change)}`,p.change);
    setNumber('frameReturn',signed(ret),ret);
    for(const [key,field] of [['frameOpen','open'],['frameHigh','high'],['frameLow','low'],['frameClose','close']])$(key).textContent=fmt(p[field]);
    $('frameAmount').textContent=`${fmt(p.amount/1e8)}亿`;
    $('frameTurnover').textContent=`${fmt(p.turnover)}%`;
    $('closeLabel').textContent=row.partial?'最新价':'收盘';
    $('frameNote').textContent=row.partial?`盘中快照 · ${state.data.asOf.slice(11)} · 尚未收盘`:`已收盘 · ${state.adjust==='qfq'?'前复权':'不复权'}日线`;
    $('watermarkMonth').textContent=`${row.date.slice(0,4)} / ${row.date.slice(5,7)}`;
    $('watermarkDay').textContent=row.date.slice(8);
    $('playerDate').textContent=dotted(row.date);
    $('progressText').textContent=`${index+1} / ${n} 个交易日`;
    $('prevBtn').disabled=index<=0;$('nextBtn').disabled=index>=n-1;
    calendarButtons.forEach(b=>{const selected=Number(b.dataset.index)===index;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});
    canvas.setAttribute('aria-label',`亨通光电行情回放，截至${row.date}，${row.partial?'最新价':'收盘价'}${fmt(p.close)}元，累计涨跌${signed(ret)}`);
  }
  function syncPlayer() {
    $('timeline').value=state.position;
    $('timeline').style.setProperty('--progress',`${state.position/(n-1)*100}%`);
    const atEnd=state.position>=n-1;
    $('playText').textContent=state.playing?'暂停':atEnd?'播放回顾':'继续播放';
    $('playBtn').classList.toggle('paused-icon',state.playing);
    $('playBtn').setAttribute('aria-label',state.playing?'暂停回放':atEnd?'从头播放回顾':'继续播放');
    $('playIcon').querySelector('use').setAttribute('href',state.playing?'#i-pause':'#i-play');
    $('frameStatus').textContent=state.playing?'回放中 · 逐日推进':atEnd?'已暂停 · 区间全貌':'已暂停 · 历史时刻';
  }
  function seek(position) { pause();state.position=Math.max(0,Math.min(n-1,position));state.hover=-1;$('chartTooltip').hidden=true;renderFrame();syncPlayer();draw(); }
  function pause() {state.playing=false;previousTick=0;syncPlayer();}
  function togglePlayback() {
    if(state.playing){pause();return;}
    if(state.position>=n-1)state.position=0;
    state.playing=true;state.hover=-1;$('chartTooltip').hidden=true;previousTick=0;renderFrame();syncPlayer();requestAnimationFrame(animate);
  }
  function animate(time) {
    if(!state.playing)return;
    if(previousTick)state.position=Math.min(n-1,state.position+Math.min(time-previousTick,100)*state.speed/420);
    previousTick=time;frameTime=time;renderFrame();syncPlayer();draw();
    if(state.position>=n-1){pause();draw();return;}
    requestAnimationFrame(animate);
  }
  function resize() {
    const rect=$('chartArea').getBoundingClientRect(),ratio=Math.min(window.devicePixelRatio||1,2);
    chartSize={w:rect.width,h:rect.height,ratio};
    canvas.width=Math.round(rect.width*ratio);canvas.height=Math.round(rect.height*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);draw();
  }
  function axisValue(price){return state.metric==='return'?calcReturn(price):price;}
  function niceStep(range,target=5){const raw=range/target,pow=10**Math.floor(Math.log10(raw));return [1,2,2.5,5,10].map(x=>x*pow).find(x=>x>=raw)||10*pow;}
  function draw() {
    if(!rows||!chartSize.w)return;
    const {w,h}=chartSize, mobile=w<500;
    const left=mobile?15:22,right=mobile?49:59,top=43,bottom=h-92,pw=w-left-right,ph=bottom-top,volTop=bottom+22,volH=36;
    ctx.clearRect(0,0,w,h);
    const all = [base,...rows];
    const lows=all.map(r=>axisValue(value(r).low)),highs=all.map(r=>axisValue(value(r).high));
    let min=Math.min(...lows),max=Math.max(...highs),step=niceStep(max-min);
    min=Math.floor((min-step*.2)/step)*step;max=Math.ceil((max+step*.2)/step)*step;
    const x=i=>left+(i+1)/n*pw,y=v=>top+(max-v)/(max-min)*ph;
    geometry={left,right,top,bottom,pw,ph,x,y};
    ctx.font=`9px 'DM Sans', 'Microsoft YaHei', sans-serif`;ctx.lineWidth=1;ctx.textAlign='left';
    for(let tick=min;tick<=max+.001;tick+=step){
      const py=y(tick);ctx.strokeStyle=COLOR.grid;ctx.beginPath();ctx.moveTo(left,py);ctx.lineTo(w-right,py);ctx.stroke();ctx.fillStyle=COLOR.muted;
      ctx.fillText(state.metric==='return'?`${tick>0?'+':''}${Number(tick.toFixed(1))}%`:tick.toFixed(step<1?1:0),w-right+11,py+3);
    }
    const firstMonths=[];let previous='';
    rows.forEach((r,i)=>{if(r.date.slice(0,7)!==previous){firstMonths.push(i);previous=r.date.slice(0,7);}});
    for(const i of firstMonths){const px=x(i);ctx.strokeStyle=COLOR.grid;ctx.beginPath();ctx.moveTo(px,top);ctx.lineTo(px,volTop+volH);ctx.stroke();ctx.fillStyle=COLOR.muted;ctx.textAlign='left';ctx.fillText(`${parseInt(rows[i].date.slice(5,7))}月`,px-2,h-9);}
    ctx.textAlign='left';ctx.fillStyle='#62795e';ctx.font=`8px 'DM Sans', 'Microsoft YaHei', sans-serif`;
    ctx.fillText(state.metric==='return'?'累计涨跌 / %':`CNY / ${state.adjust==='qfq'?'前复权':'不复权'}`,left,top-12);
    const baselineY=y(axisValue(value(base).close));
    ctx.strokeStyle='#adc49249';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(left,baselineY);ctx.lineTo(w-right,baselineY);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle='#92a77c';ctx.font=`8px 'DM Sans', 'Microsoft YaHei', sans-serif`;ctx.fillText(state.metric==='return'?'0%  /  4.30 起点':`4.30  /  ${fmt(value(base).close)}`,left+3,baselineY-6);
    const end=currentIndex(),frac=state.position-end;
    const series=[{px:x(-1),py:y(axisValue(value(base).close)),close:value(base).close}];
    for(let i=0;i<=end;i++)series.push({px:x(i),py:y(axisValue(value(rows[i]).close)),close:value(rows[i]).close});
    if(frac>0&&end<n-1){const a=value(rows[end]).close,b=value(rows[end+1]).close,c=a+(b-a)*frac;series.push({px:x(state.position),py:y(axisValue(c)),close:c});}
    const lastPoint=series.at(-1),lastDay=value(rows[end]);
    ctx.save();ctx.beginPath();ctx.rect(left-1,top-7,pw+3,ph+14);ctx.clip();
    if(state.chart==='line') {
      const gradient=ctx.createLinearGradient(0,top,0,bottom);gradient.addColorStop(0,'#c2e99b15');gradient.addColorStop(1,'#a3d28500');
      ctx.beginPath();series.forEach((p,i)=>i?ctx.lineTo(p.px,p.py):ctx.moveTo(p.px,p.py));ctx.lineTo(lastPoint.px,bottom);ctx.lineTo(left,bottom);ctx.closePath();ctx.fillStyle=gradient;ctx.fill();
      ctx.lineJoin='round';ctx.lineCap='round';
      for(let i=1;i<series.length;i++){const a=series[i-1],b=series[i];ctx.strokeStyle=b.close>=a.close?COLOR.up:COLOR.down;ctx.lineWidth=mobile?1.55:1.9;ctx.beginPath();ctx.moveTo(a.px,a.py);ctx.lineTo(b.px,b.py);ctx.stroke();}
      const endColor=lastPoint.close>=(series.at(-2)?.close||lastPoint.close)?COLOR.up:COLOR.down;
      ctx.shadowColor=endColor;ctx.shadowBlur=13;ctx.fillStyle=endColor;ctx.beginPath();ctx.arc(lastPoint.px,lastPoint.py,3.2,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
      ctx.strokeStyle=endColor+'50';ctx.lineWidth=1;ctx.beginPath();ctx.arc(lastPoint.px,lastPoint.py,6.5+(state.playing?Math.sin(frameTime/220)*1.2:0),0,Math.PI*2);ctx.stroke();
    } else {
      const width=Math.max(1.7,Math.min(pw/n*.63,10));
      for(let i=0;i<=end;i++){
        const p=value(rows[i]),px=x(i),color=p.close>=p.open?COLOR.up:COLOR.down;
        ctx.fillStyle=color;ctx.strokeStyle=color;ctx.lineWidth=.8;ctx.beginPath();ctx.moveTo(px,y(axisValue(p.high)));ctx.lineTo(px,y(axisValue(p.low)));ctx.stroke();
        const yo=y(axisValue(p.open)),yc=y(axisValue(p.close));ctx.fillRect(px-width/2,Math.min(yo,yc),width,Math.max(Math.abs(yc-yo),1.1));
      }
    }
    ctx.restore();
    const currentPrice=lastPoint.close,color=lastDay.change>=0?COLOR.up:COLOR.down;
    ctx.strokeStyle=color+'65';ctx.lineWidth=.8;ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(lastPoint.px,lastPoint.py);ctx.lineTo(w-right+3,lastPoint.py);ctx.stroke();ctx.setLineDash([]);
    const label=state.metric==='return'?signed(calcReturn(currentPrice)):fmt(currentPrice);
    ctx.font=`600 ${mobile?9:10}px 'DM Sans',sans-serif`;const labelW=ctx.measureText(label).width+12;
    const lx=w-right+5,ly=Math.max(top-5,Math.min(bottom-11,lastPoint.py-9));ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(lx,ly,labelW,19,3);ctx.fill();ctx.fillStyle='#102018';ctx.textAlign='center';ctx.fillText(label,lx+labelW/2,ly+12.5);
    // Volume uses the same actual trading sessions as the price graph.
    const maxVol=Math.max(...rows.map(r=>value(r).volume));ctx.fillStyle='#5d7558';ctx.textAlign='left';ctx.font=`8px 'DM Sans', 'Microsoft YaHei', sans-serif`;ctx.fillText('成交量 / 万手',left,bottom+15);
    const barW=Math.max(1,pw/n*.62);
    for(let i=0;i<=end;i++){const p=value(rows[i]),bh=p.volume/maxVol*volH;ctx.fillStyle=p.change>=0?'#ff677b4a':'#40d9ae4a';ctx.fillRect(x(i)-barW/2,volTop+volH-bh,barW,bh);}
    ctx.strokeStyle='#ffffff08';ctx.beginPath();ctx.moveTo(left,volTop+volH+4);ctx.lineTo(w-right,volTop+volH+4);ctx.stroke();
    if(state.hover>=0&&state.hover<=end){const i=state.hover,p=value(rows[i]),px=x(i),py=y(axisValue(p.close));ctx.strokeStyle='#d1f89170';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(px,top);ctx.lineTo(px,volTop+volH);ctx.moveTo(left,py);ctx.lineTo(w-right,py);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=COLOR.lime;ctx.beginPath();ctx.arc(px,py,3,0,Math.PI*2);ctx.fill();}
  }
  function tooltip(event){
    if(state.playing||!geometry)return;
    const rect=canvas.getBoundingClientRect(),px=event.clientX-rect.left,py=event.clientY-rect.top;
    if(px<geometry.left||px>chartSize.w-geometry.right||py<geometry.top||py>chartSize.h-20){hideTooltip();return;}
    const i=Math.min(currentIndex(),Math.max(0,Math.round((px-geometry.left)/geometry.pw*n-1)));
    state.hover=i;const row=rows[i],p=value(row),el=$('chartTooltip');
    el.innerHTML=`<strong>${dotted(row.date)}${row.partial?' · 盘中':''}</strong><span>${row.partial?'最新价':'收盘价'}<b>¥${fmt(p.close)}</b></span><span>当日涨跌<b class="${tone(p.change)}">${signed(p.change)}</b></span><span>累计涨跌<b class="${tone(calcReturn(p.close))}">${signed(calcReturn(p.close))}</b></span><span>成交额<b>${fmt(p.amount/1e8)} 亿元</b></span>`;
    el.hidden=false;el.style.left=`${Math.max(8,Math.min(chartSize.w-178,px+15))}px`;el.style.top=`${Math.max(35,Math.min(chartSize.h-145,py-30))}px`;draw();
  }
  function hideTooltip(){state.hover=-1;$('chartTooltip').hidden=true;draw();}
  function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,6500);}
  function exportData(){
    const header=['日期',`开盘(${state.adjust==='qfq'?'前复权':'不复权'})`,'收盘或最新价','最高','最低','日涨跌幅(%)','自4月30日累计涨跌(%)','成交量(手)','成交额(元)','换手率(%)','状态'];
    const lines=rows.map(r=>{const p=value(r);return [r.date,p.open,p.close,p.high,p.low,p.change,fmt(calcReturn(p.close)),p.volume,p.amount,p.turnover,r.partial?'盘中':'收盘'].join(',');});
    const blob=new Blob(['\ufeff'+[header.join(','),...lines].join('\r\n')],{type:'text/csv;charset=utf-8;'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=`亨通光电_${state.adjust}_20260501-${rows.at(-1).date.replaceAll('-','')}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast(`已导出 ${n} 个交易日（${state.adjust==='qfq'?'前复权':'不复权'}）`);
  }
  function jsonp(adjust,end,generation){
    return new Promise((resolve,reject)=>{
      const cb=`__htQuotes_${generation}_${adjust}`,script=document.createElement('script');let settled=false;
      function clean(){clearTimeout(timer);script.remove();delete window[cb];}
      function fail(){if(settled)return;settled=true;clean();reject(new Error('行情接口未响应'));}
      const timer=setTimeout(fail,14000);
      window[cb]=data=>{if(settled)return;settled=true;clean();if(data?.rc!==0||!data?.data?.klines?.length){reject(new Error('接口未返回有效日线'));return;}resolve(data.data.klines);};
      script.onerror=fail;
      const params=new URLSearchParams({secid:'1.600487',klt:'101',fqt:adjust==='qfq'?'1':'0',beg:'20260430',end,fields1:'f1,f2,f3,f4,f5,f6',fields2:'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61',cb});
      script.src=`https://push2his.eastmoney.com/api/qt/stock/kline/get?${params}`;document.head.append(script);
    });
  }
  function normalizeQuotes(qfq,raw,chinaNow){
    const makeMap=lines=>new Map(lines.map(line=>{const r=line.split(',');return [r[0],{open:+r[1],close:+r[2],high:+r[3],low:+r[4],volume:+r[5],amount:+r[6],change:+r[8],delta:+r[9],turnover:+r[10]}];}));
    const q=makeMap(qfq),u=makeMap(raw),today=chinaNow.slice(0,10),partial=chinaNow.slice(11,16)<'15:05';
    const result=[...q.entries()].filter(([date])=>date>='2026-04-30'&&date<=today&&u.has(date)).map(([date,p])=>({date,qfq:{...p,change:u.get(date).change,delta:u.get(date).delta},raw:u.get(date),partial:date===today&&partial}));
    if(!result.some(r=>r.date==='2026-04-30')||result.length<state.data.rows.length)throw new Error('返回数据不完整');
    const seen=new Set();
    for(const r of result){if(seen.has(r.date))throw new Error('交易日重复');seen.add(r.date);for(const p of [r.qfq,r.raw]){if(Object.values(p).some(x=>!Number.isFinite(x))||p.close<=0||p.open<=0||p.low<=0||p.high<Math.max(p.close,p.open)||p.low>Math.min(p.close,p.open)||p.amount<0||p.volume<0)throw new Error('行情记录异常');}}
    return result.sort((a,b)=>a.date.localeCompare(b.date));
  }
  async function refresh(){
    if(state.refreshing)return;
    state.refreshing=true;pause();$('refreshBtn').disabled=true;$('refreshBtn').classList.add('busy');
    const generation=++refreshGeneration;
    try{
      const now=new Date(),china=new Date(now.getTime()+8*3600000).toISOString().slice(0,19).replace('T',' '),end=china.slice(0,10).replaceAll('-','');
      const [qfq,raw]=await Promise.all([jsonp('qfq',end,generation),jsonp('raw',end,generation)]);
      const updated=normalizeQuotes(qfq,raw,china);state.data={...state.data,rows:updated,asOf:china};prepare();
      $('sourceText').textContent='数据：东方财富 · 本次更新未做跨平台校验';
      toast(`已更新至 ${china} · ${rows.at(-1).partial?'盘中报价':'已收盘日线'}`);
    }catch(error){toast('行情更新暂不可用，继续显示已核验的内置快照。');}
    finally{state.refreshing=false;$('refreshBtn').disabled=false;$('refreshBtn').classList.remove('busy');}
  }
  $('playBtn').addEventListener('click',togglePlayback);
  $('prevBtn').addEventListener('click',()=>seek(Math.ceil(state.position)-1));
  $('nextBtn').addEventListener('click',()=>seek(Math.floor(state.position)+1));
  $('timeline').addEventListener('input',event=>seek(Number(event.target.value)));
  $('speedSelect').addEventListener('change',event=>{state.speed=Number(event.target.value);});
  $('adjustSelect').addEventListener('change',event=>{state.adjust=event.target.value;frameIndex=-1;renderSummary();renderMilestones();renderCalendar();renderFrame();draw();});
  document.querySelectorAll('[data-chart]').forEach(button=>button.addEventListener('click',()=>{state.chart=button.dataset.chart;document.querySelectorAll('[data-chart]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});draw();}));
  document.querySelectorAll('[data-metric]').forEach(button=>button.addEventListener('click',()=>{state.metric=button.dataset.metric;document.querySelectorAll('[data-metric]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});draw();}));
  $('expandBtn').addEventListener('click',()=>{state.immersive=!state.immersive;document.body.classList.toggle('immersive',state.immersive);$('expandBtn').setAttribute('aria-label',state.immersive?'退出沉浸模式':'切换沉浸模式');requestAnimationFrame(resize);});
  canvas.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')tooltip(event);});
  canvas.addEventListener('pointerleave',hideTooltip);
  canvas.addEventListener('click',event=>{if(state.playing)return;const rect=canvas.getBoundingClientRect(),px=event.clientX-rect.left;if(geometry&&px>=geometry.left&&px<=chartSize.w-geometry.right)seek(Math.min(currentIndex(),Math.max(0,Math.round((px-geometry.left)/geometry.pw*n-1))));});
  const dialog=$('aboutDialog');
  [$('aboutBtn'),$('footerAbout')].forEach(b=>b.addEventListener('click',()=>{pause();dialog.showModal();}));
  [$('closeAbout'),$('gotIt')].forEach(b=>b.addEventListener('click',()=>dialog.close()));
  dialog.addEventListener('click',event=>{const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();});
  $('exportBtn').addEventListener('click',exportData);$('refreshBtn').addEventListener('click',refresh);
  document.addEventListener('keydown',event=>{
    if(['INPUT','SELECT','TEXTAREA','BUTTON'].includes(document.activeElement?.tagName)||dialog.open)return;
    if(event.code==='Space'){event.preventDefault();togglePlayback();}
    if(event.code==='ArrowLeft'){event.preventDefault();seek(Math.ceil(state.position)-1);}
    if(event.code==='ArrowRight'){event.preventDefault();seek(Math.floor(state.position)+1);}
    if(event.code==='Escape'&&state.immersive){state.immersive=false;document.body.classList.remove('immersive');requestAnimationFrame(resize);}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.playing)pause();});
  window.addEventListener('resize',resize);
  new ResizeObserver(resize).observe($('chartArea'));
  prepare();resize();document.fonts.ready.then(draw);
  // Expose pure calculations for focused data validation without requiring a network call.
  window.HTReplay={getSnapshot:()=>({position:state.position,index:currentIndex(),playing:state.playing,adjust:state.adjust,metric:state.metric,chart:state.chart,rows:n,asOf:state.data.asOf,extrema:extrema(),baseline:value(base).close,latest:value(rows.at(-1)).close}),normalizeQuotes};
})();
