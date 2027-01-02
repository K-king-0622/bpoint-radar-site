'use strict';
const snapshotMode=document.documentElement.dataset.static==='true'
const $=id=>document.getElementById(id), $$=s=>Array.from(document.querySelectorAll(s))
const icons={
  book:'<path d="M12 20c-3-2-6-2-10-1V4c4-1 7-1 10 1 3-2 6-2 10-1v15c-4-1-7-1-10 1Zm0-15v15"/>',
  refresh:'<path d="M20 9a8.5 8.5 0 1 0-.4 7M20 3v6h-6"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  search:'<circle cx="10.5" cy="10.5" r="7.2"/><path d="M16 16l5 5"/>',
  copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M4 16H3V5a2 2 0 012-2h10v1"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  star:'<path d="m12 2 3.05 6.2 6.85 1-4.95 4.8 1.17 6.8L12 17.6l-6.12 3.2L7.05 14 2.1 9.2l6.85-1Z"/>',
  right:'<path d="m9 6 6 6-6 6"/>',left:'<path d="m15 6-6 6 6 6"/>',
  tick:'<path d="m4 12 5 5L20 6"/>',cross:'<path d="M5 5l14 14m0-14L5 19"/>',
  open:'<path d="M14 4h6v6M20 4 10 14m0-9H4v15h15v-6"/>'
}
const icon=(id,size=16)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[id]}</svg>`
const esc=v=>String(v).replace(/[&<>"']/g,l=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[l]))
const color=n=>n>0?'up':n<0?'down':'flat'
const fmt=(v,d=2)=>Number(v).toFixed(d)
const signed=x=>(x>0?'+':'')+fmt(x)+'%'
const val=n=>n.toLocaleString('zh-CN')
const compact=x=>x<1?fmt(x*10000,0)+'万':fmt(x)+'亿'
const fixed=x=>fmt(x,4)
function thresholdValue(v,d,edges){
 if(!Number.isFinite(v))return '—'
 const text=fmt(v,d)
 return edges.includes(Number(text))&&v!==Number(text)?String(v):text
}
const capText=x=>Number.isFinite(x)?thresholdValue(x,2,[20,200])+'亿':'—'
const wrmaText=x=>thresholdValue(x,4,[.8])
const dateLabel=d=>d
const safeGet=(key,init)=>{try{return JSON.parse(localStorage.getItem(key))??init}catch{return init}}
const safeSet=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{toast('此浏览器未允许保存偏好')}}
let state={},data=null,filtered=[],day='latest',mode='all',favOnly=false,page=0,size=10,sort='amount',dir=-1,active=null
let revision=-1,requestId=0,toastid,monitor,lastRefresh=0
const requested=new URLSearchParams(location.search).get('day')
let firstLoad=true
const stars=new Set(safeGet('bpoints-favorites',[]))
const options=['nonST','capRange','lowWrma','recentBreak','dailyKD']
const hasKD=x=>Number.isFinite(x.skdjK)&&Number.isFinite(x.skdjD)
function kdText(x,stacked=false){
 if(!hasKD(x))return '—'
 const k=x.skdjK,d=x.skdjD
 let digits=2
 while(digits<6&&k!==d&&fmt(k,digits)===fmt(d,digits))digits++
 const sign=k>d?'&gt;':k<d?'&lt;':'='
 if(stacked)return `<span>K ${fmt(k,digits)}</span><span>D ${fmt(d,digits)}</span>`
 return `K ${fmt(k,digits)} ${sign} D ${fmt(d,digits)}`
}
const shortDate=day=>day.slice(5).replace('-','/')
const asOfKind=()=>data.asOfLive?'盘中':'收盘'
function sinceChange(x){
 if(!x.confirmed||!data.asOfDay||data.asOfDay<data.day||
    !Number.isFinite(x.price)||x.price<=0||!Number.isFinite(x.asOfPrice)||x.asOfPrice<=0)return null
 return (x.asOfPrice/x.price-1)*100
}
function comparisonText(x){
 if(!x.confirmed)return '待 B 点收盘确认'
 if(sinceChange(x)===null)return data.asOfDay?data.asOfDay+' 暂无有效报价':'暂无最新收盘价'
 const time=data.asOfLive&&data.asOfClock?' '+data.asOfClock:''
 return `${data.day} 收盘 ${fmt(x.price)} → ${data.asOfDay}${time} ${asOfKind()} ${fmt(x.asOfPrice)}`
}
function sinceCell(x){
 const pct=sinceChange(x)
 return `<td class="sincecol ${color(pct)}" title="${esc(comparisonText(x))}">${pct===null?'—':signed(pct)}</td>`
}
function exitChange(x){
 const sale=x.skdjDeathExit
 if(!x.confirmed||sale?.status!=='sold'||!(sale.day>data.day&&sale.day<=data.asOfDay)||
    (data.asOfLive&&sale.day===data.asOfDay)||!Number.isFinite(sale.price)||sale.price<=0||
    !Number.isFinite(x.price)||x.price<=0)return null
 return (sale.price/x.price-1)*100
}
function exitStatus(x){
 if(!x.confirmed)return '待收盘'
 if(exitChange(x)!==null)return '已触发'
 return x.skdjDeathExit?.status==='waiting'?'未触发':'数据不足'
}
function exitCell(x){
 const sale=x.skdjDeathExit,pct=exitChange(x)
 if(pct===null)return `<td class="exitcol flat">${exitStatus(x)}</td>`
 const label=`${data.day} 收盘买入 ${fmt(x.price)} → ${sale.day} 日线 SKDJ 死叉收盘卖出 ${fmt(sale.price)}`
 return `<td class="exitcol" title="${esc(label)}"><strong class="${color(pct)}">${signed(pct)}</strong><span>${shortDate(sale.day)}</span></td>`
}
function exitDetail(x){
 const sale=x.skdjDeathExit,pct=exitChange(x)
 if(pct===null){
  const note=!x.confirmed?'等待 B 点收盘确认':sale?.status==='waiting'?'尚未触发收盘死叉':'日线数据不足，无法确认首次死叉'
  return `<div class="exitnote">日线 SKDJ 死叉卖出 · ${note}</div>`
 }
 return `<div class="sinceinfo exitinfo">
   <span>日线 SKDJ 死叉卖出 · ${shortDate(sale.day)} 收盘 ${fmt(sale.price)}</span>
   <strong class="${color(pct)}">${signed(pct)}</strong>
   <small>${sale.day}　${kdText(sale)} · 按入选日收盘价 ${fmt(x.price)} 买入</small>
  </div>`
}
const lastBreak=x=>x.breakDates?.at(-1)
const breakText=x=>lastBreak(x)?shortDate(lastBreak(x)):x.breakWindow===10?'无':'—'
function breakDetails(x){
 if(!Array.isArray(x.breakDates))return '破点数据暂缺'
 const period=x.breakWindow===10?'近 10 个交易日':'可计算的 '+x.breakWindow+' 个交易日'
 return period+(x.breakDates.length?'有 '+x.breakDates.length+' 次破点 · '+x.breakDates.map(shortDate).join('、'):'无破点')
}
const savedFilters=safeGet('bpoint-filters',{})
for(const id of options)$(id).checked=savedFilters[id]!==false
function screened(){
 const nonST=$('nonST').checked,cap=$('capRange').checked,wr=$('lowWrma').checked,br=$('recentBreak').checked,kd=$('dailyKD').checked
 return data.rows.filter(x=>(!nonST||x.isST===false)&&
  (!cap||(Number.isFinite(x.cap)&&x.cap>20&&x.cap<200))&&
  (!wr||(Number.isFinite(x.wrma)&&x.wrma<.8))&&(!br||x.breakDates?.length>0)&&
  (!kd||(hasKD(x)&&x.skdjK>x.skdjD)))
}
function applyFilters(){
 safeSet('bpoint-filters',Object.fromEntries(options.map(id=>[id,$(id).checked])))
 page=0;active=null;meta();redraw()
}
for(const id of options)$(id).onchange=applyFilters
$('clearScreen').onclick=()=>{
 const checkAll=options.every(id=>!$(id).checked)
 for(const id of options)$(id).checked=checkAll
 applyFilters()
}
function toast(text){
  $('toast').hidden=false;$('toast').textContent=text;clearTimeout(toastid)
  toastid=setTimeout(()=>$('toast').hidden=true,2600)
}
function warn(text){$('alert').textContent=text;$('alert').hidden=!text}
function meta(){
  if(!data)return
  const latest=day==='latest', closed=data.confirmed, r=screened(), n=r.length
  $('clearScreen').textContent=options.some(id=>$(id).checked)?'清空筛选':'全部勾选'
  $('before').textContent='筛选前 '+val(data.rows.length)+' 只'
  const missing=data.rows.filter(x=>($('nonST').checked&&typeof x.isST!=='boolean')||
     ($('capRange').checked&&!Number.isFinite(x.cap))||($('lowWrma').checked&&!Number.isFinite(x.wrma))||
     ($('recentBreak').checked&&!lastBreak(x)&&x.breakWindow!==10)||($('dailyKD').checked&&!hasKD(x))).length
  const estimated=r.filter(x=>x.capSource==='已披露总股本估算').length
  const notices=[]
  if(missing)notices.push(missing+' 只 B 点股票缺少已选条件的数据，暂未纳入')
  if(estimated)notices.push(estimated+' 只入选股票的总市值按交易日前已披露的总股本估算')
  $('incomplete').textContent=notices.join(' · ');$('incomplete').hidden=!notices.length
  const up=r.filter(i=>i.change>0).length, down=r.filter(i=>i.change<0).length
  const reds=r.filter(i=>i.md>0).length, mean=n?r.reduce((acc,i)=>acc+i.change,0)/n:0
  const date=snapshotMode?new Date(Date.now()+8*3600000).toISOString().slice(0,10):state.now?.slice(0,10),older=date>data.day
  $('title').textContent=latest?'主板 B 点':'收盘回看'
  $('badge').className='status '+(!closed?'wait':!latest?'archive':'')
  $('badge').textContent=!latest?'历史收盘':!closed?(older?'盘中快照':'盘中待确认'):older?'最近收盘':'收盘已确认'
  $('sub').textContent=dateLabel(data.day)+' · 沪深主板'+($('nonST').checked?' · 非 ST':' · 含 ST')+' · '+(closed?'日线收盘':'最新价试算')
  if(snapshotMode){
    if(latest)$('badge').textContent=closed?'收盘快照':'盘中快照'
    $('sub').textContent=dateLabel(data.day)+' · '+data.clock+' 北京时间 · 沪深主板'+($('nonST').checked?' · 非 ST':' · 含 ST')
  }
  const pool=data.scanned-($('nonST').checked?(data.stScanned||0):0)
  $('hits').textContent=val(n);$('ratio').textContent=pool?fmt(n/pool*100):'—'
  $('pool').textContent='已扫描 '+val(pool)+' 只'+($('nonST').checked?'非 ST':'主板股')
  $('hitFoot').textContent='沪市 '+r.filter(x=>x.code[0]==='6').length+'　深市 '+r.filter(x=>x.code[0]==='0').length
  $('avg').textContent=n?signed(mean):'—';$('avg').className=color(mean)
  $('upDown').innerHTML=`<span class="up">涨 ${up}</span>　平 ${n-up-down}　<span class="down">跌 ${down}</span>`
  $('reds').textContent=val(reds)
  document.querySelector('.mixbar i').style.width=(n?reds/n*100:0)+'%'
  $('mdFoot').textContent='绿柱 '+r.filter(i=>i.md<0).length+' 只　零轴 '+r.filter(i=>i.md===0).length+' 只'
  $('source').textContent='行情来自'+data.source+' · '+(closed?'收盘数据':'盘中数据')
  $('last').textContent='报价时间 '+data.clock+'（北京时间）'
  const messages=[data.note]
  if(latest&&state.error)messages.push(state.error+'，结果日期为 '+data.day)
  if(!snapshotMode&&latest&&state.active&&older)messages.push('尚未收到本交易日的有效行情')
  if(latest&&!closed)messages.push('盘中信号可能消失，收盘后再确认。')
  if(snapshotMode){
    const age=Date.now()-Date.parse(data.day+'T'+data.clock+'+08:00')
    if(latest&&age>(closed?4*86400000:900000))messages.push('快照已较久未更新，请核对交易日和报价时间。')
    if(latest&&age< -300000)messages.push('报价时间晚于设备时间，请核对行情日期。')
    $('last').textContent='同步快照 · 报价 '+data.day+' '+data.clock+'（北京时间）'
  }else{
    if(latest&&state.now&&data.updated&&Date.parse(state.now)-Date.parse(data.updated)>120000&&state.active)messages.push('本次行情可能已延迟，请刷新。')
    if(latest&&state.now&&data.updated&&Date.parse(state.now)-Date.parse(data.updated)>900000&&!state.active&&!state.busy)messages.push('当前结果来自本地缓存，可手动刷新。')
    $('last').textContent=(latest&&data.updated?'最近获取 '+data.updated.slice(11,19)+' · ':'')+'报价 '+data.clock+'（北京时间）'
  }
  warn(messages.filter(Boolean).join(' · '))
  $('pHead').textContent=closed?'收盘价':'最新价'
  $('sinceDate').textContent=!closed?'待收盘':data.asOfDay?'至 '+shortDate(data.asOfDay)+(data.asOfLive?' 盘中':''):'暂无报价'
  $('sinceDate').title=data.asOfDay&&closed?[data.asOfDay,data.asOfClock,asOfKind()].filter(Boolean).join(' '):''
}
function spark(arr){
 const a=arr.slice(-20),lo=Math.min(...a),hi=Math.max(...a)
 const pts=a.map((v,i)=>`${2+i*82/Math.max(1,a.length-1)},${25-22*(v-lo)/(hi-lo||1)}`).join(' ')
 return `<svg viewBox="0 0 86 28" class="${color(a.at(-1)-a[0])}" aria-label="近20日价格走势"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
function favButton(x){
 const on=stars.has(x.code)
 return `<button class="star ${on?'enabled':''}" aria-label="${on?'取消关注':'关注'}${esc(x.name)}" aria-pressed="${on}" data-fav="${x.code}">${icon('star',17)}</button>`
}
function redraw(keep=false){
 if(!data)return
 $('favNum').textContent=stars.size
 $('signals').classList.toggle('active',!favOnly);$('favs').classList.toggle('active',favOnly)
 $('listHead').textContent=favOnly?'关注股 B 点':'信号列表'
 const term=$('q').value.trim().replace(/\s/g,'').toLowerCase()
 filtered=screened().filter(x=>(mode==='all'||(mode==='sh')===(x.code[0]==='6'))&&(!favOnly||stars.has(x.code))&&
   (x.name+x.code).replace(/\s/g,'').toLowerCase().includes(term))
 const sortValue=x=>sort==='skdjDeathExit'?exitChange(x):sort==='since'?sinceChange(x):sort==='lastBreak'?lastBreak(x):x[sort]
 filtered.sort((a,b)=>{
  const av=sortValue(a), bv=sortValue(b)
  if(av==null||bv==null)return Number(av==null)-Number(bv==null)||a.code.localeCompare(b.code)
  return (typeof av==='string'?av.localeCompare(bv):av-bv)*dir||a.code.localeCompare(b.code)
 })
 const n=filtered.length,pages=Math.ceil(n/size)
 page=Math.max(0,Math.min(pages-1,page))
 if(keep&&active&&filtered.some(x=>x.code===active))page=Math.floor(filtered.findIndex(x=>x.code===active)/size)
 const visible=filtered.slice(page*size,page*size+size)
 if(!visible.some(x=>x.code===active))active=visible[0]?.code??null
 $('rows').innerHTML=visible.map(x=>`<tr data-code="${x.code}" class="${x.code===active?'selected':''}">
 <td>${favButton(x)}</td><td><button class="stock">${esc(x.name)}</button><div class="ticker">${x.code[0]==='6'?'沪':'深'} ${x.code}</div>
 <div class="breaksmall"><span>最近</span>破<span>点</span> ${breakText(x)}</div></td>
 <td>${fmt(x.price)}<span class="compactval ${color(x.change)}">${signed(x.change)}</span></td><td class="${color(x.change)}">${signed(x.change)}</td>
 <td title="${esc(x.capSource||"无总市值数据")}">${capText(x.cap)}<span class="compactval">${wrmaText(x.wrma)}</span></td><td>${wrmaText(x.wrma)}</td>
 <td class="kdcol" title="日线 SKDJ · ${kdText(x)}">${kdText(x,true)}</td>
 <td class="breakcol" title="${esc(breakDetails(x))}">${breakText(x)}</td>
 ${sinceCell(x)}${exitCell(x)}
 <td class="optional">${compact(x.amount)}</td><td class="optional2">${fixed(x.bp)}</td><td class="trend">${spark(x.prices)}</td></tr>`).join('')
 $('count').textContent=n+' 只';$('range').textContent=n?`${page*size+1}–${page*size+visible.length} / ${n} 只`:'0 只'
 $('page').textContent=`${pages?page+1:0} / ${pages}`
 $('prev').disabled=page<=0;$('next').disabled=page+1>=pages;$('copy').disabled=$('export').disabled=!n
 $('empty').hidden=!!n
 $('empty').textContent=favOnly?'当前结果中没有已关注的股票。':term||mode!=='all'?'未找到匹配股票，试试其他名称或市场。':data.rows.length?'没有同时满足所选条件的 B 点股票，可取消部分勾选。':'本次扫描没有触发 B 点的股票。'
 $$('th button').forEach(b=>{
  b.classList.toggle('sorted',sort===b.dataset.key)
  b.dataset.direction=sort===b.dataset.key?(dir===1?'↑':'↓'):''
 })
 $$('th').forEach(th=>{
  const selected=th.querySelector('.sorted')
  th.setAttribute('aria-sort',selected&&selected.getClientRects().length?(dir===1?'ascending':'descending'):'none')
 })
 detail()
}
function detail(){
 const el=$('detail'),x=filtered.find(i=>i.code===active)
 if(!x){el.innerHTML='<div class="nodetail">选择股票查看信号详情</div>';return}
 const ticker=(x.code[0]==='6'?'sh':'sz')+x.code
 const pct=sinceChange(x)
 const points=x.dates.map((day,i)=>({day,price:x.prices[i],bp:x.bs[i],width:x.ws[i],md:x.mac[i],
   broken:x.breakDates?.includes(day)})).concat(x.follow||[])
 const end=points.at(-1).day
 const live=!x.confirmed||(data.asOfLive&&end===data.asOfDay)
 const chartLabel=end===data.day?'近 '+points.length+' 日':'B '+shortDate(data.day)+' → '+shortDate(end)
 el.innerHTML=`<div class="stockhead"><h2>${esc(x.name)}</h2><span class="stockid">${x.code}</span>
 <div class="space"></div><span class="btag"><b>B</b> ${x.confirmed?'收盘确认':'盘中信号'}</span></div>
 <div class="quotation"><strong class="${color(x.change)}">${fmt(x.price)}</strong><span class="${color(x.change)}">${signed(x.change)}</span><small>成交额 ${compact(x.amount)}</small></div>
 ${x.confirmed&&data.asOfDay>data.day?`<div class="sinceinfo" title="${esc(comparisonText(x))}">
   <span>${shortDate(data.day)} 收盘 ${fmt(x.price)} → ${shortDate(data.asOfDay)} ${asOfKind()} ${pct===null?'—':fmt(x.asOfPrice)}</span>
   <strong class="${color(pct)}">${pct===null?'暂无报价':signed(pct)}</strong></div>`:''}
 ${exitDetail(x)}
 <div class="facts"><div>总市值<strong>${capText(x.cap)}</strong></div><div>B 点 WRMA<strong>${wrmaText(x.wrma)}</strong></div></div>
 <div class="kdinfo">B 点日线 SKDJ <strong>${kdText(x)}</strong></div>
 <div class="breakinfo">${esc(breakDetails(x))}</div>
 <div class="factnote">${x.isST?"主板 ST":"主板非 ST"} · 总市值${x.capSource==="已披露总股本估算"?"按已披露总股本估算":x.capSource?"来自"+esc(x.capSource):"暂无数据"}</div>
 <div class="split"></div>
 <div class="legend"><span><i style="background:#df4839"></i>BOLLB</span><span><i style="background:#8b67cc"></i>WIDTH</span><div class="space"></div>${chartLabel}${live?' 盘中':''}</div>
 <div class="chart" id="chart"></div>
 ${x.confirmed&&end<data.asOfDay?`<div class="factnote">日线数据仅至 ${end}，缺失时段未补画。</div>`:''}
 <div class="split"></div>
 <h3>信号核对</h3>
 <div class="checks">
 <span>指标</span><span>${x.prevDate.slice(5).replace('-','/')}</span><span>${data.day.slice(5).replace('-','/')}</span>
 <span>BOLLB</span><span>${fixed(x.oldBP)}</span><span>${fixed(x.bp)}</span>
 <span>WIDTH</span><span>${fixed(x.oldW)}</span><span>${fixed(x.width)}</span>
 <span>MACD 柱</span><span>${fixed(x.oldMD)}</span><span class="${color(x.md)}">${fixed(x.md)}</span>
 </div>
 <div class="condition"><div>${icon('tick',15)}BOLLB 上穿 WIDTH</div>
 <div>${icon('tick',15)}MACD 柱值${x.md>x.oldMD?'较前日增大':'与前日持平'}</div></div>
 <div class="out"><span>${esc(x.source)} · ${x.time}</span><a href="https://quote.eastmoney.com/${ticker}.html" target="_blank" rel="noopener noreferrer">东方财富行情 ${icon('open',13)}</a></div>
 <button class="back" id="back" style="display:none;margin-top:16px">↑ 返回股票列表</button>`
 $('back').onclick=()=>document.querySelector('.list').scrollIntoView({block:'start'})
 chart(points,x.dates.length-1,live)
}
function chart(points,signalIndex,live){
 const box=$('chart'), w=Math.max(235,box.clientWidth),h=174, l=38,r=w-14,b=146,t=21
 const bs=points.map(p=>p.bp),ws=points.map(p=>p.width),n=points.length
 const all=bs.concat(ws).filter(Number.isFinite),hi=Math.max(...all),low=Math.min(0,...all)
 const step=(r-l)/Math.max(1,n-1),px=i=>l+i*step,py=v=>b-(b-t)*(v-low)/(hi-low||1)
 const line=(arr,c)=>`<path fill="none" stroke="${c}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="${arr.map((v,i)=>v===null?'':(i&&arr[i-1]!==null?'L':'M')+px(i)+' '+py(v)).join(' ')}"/>`
 const grid=[low,(low+hi)/2,hi].map(v=>`<line class="guide" x1="${l}" x2="${r}" y1="${py(v)}" y2="${py(v)}"/><text x="0" y="${py(v)+3}">${fmt(v)}</text>`).join('')
 const markX=px(signalIndex),markY=py(bs[signalIndex]),extended=signalIndex<n-1
 const badgeY=extended?1:markY-21
 const marks=points.map((p,i)=>p.bp!=null&&p.broken?
  `<circle cx="${px(i)}" cy="${py(p.bp)}" r="3.4" fill="#df4839" stroke="white" stroke-width="1.2"><title>${p.day} 破点</title></circle>`:'').join('')
 const end=points.at(-1)
 box.innerHTML=`<svg height="${h}" role="img" aria-label="BOLLB 与 WIDTH 走势，B 点 ${points[signalIndex].day}，截至 ${end.day}${live?' 盘中':''}">
 ${extended?`<rect x="${markX}" y="${t}" width="${r-markX}" height="${b-t}" fill="#f6f8fa"/>
 <path d="M${markX} ${t}V${b}" stroke="#bac8d0" stroke-dasharray="3 3"/>`:''}
 ${grid}${line(ws,'#8b67cc')}${line(bs,'#df4839')}${marks}
 ${extended?[[end.bp,'#df4839'],[end.width,'#8b67cc']].map(([v,c])=>v==null?'':`<circle cx="${r}" cy="${py(v)}" r="2.6" stroke="${c}" fill="${live?'white':c}" />`).join(''):''}
 <circle cx="${markX}" cy="${markY}" r="3.2" fill="#df4839" stroke="white" stroke-width="1"><title>${points[signalIndex].day} B 点</title></circle>
 <rect x="${markX-8}" y="${badgeY}" width="16" height="15" rx="4" fill="#df4839"/>
 <text x="${markX}" y="${badgeY+11}" text-anchor="middle" style="fill:white;font-weight:600">B</text>
 ${(n>2?[0,Math.floor((n-1)/2),n-1]:[0,n-1]).map(i=>`<text y="166" x="${px(i)}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}">${shortDate(points[i].day)}</text>`).join('')}
 <line id="hair" visibility="hidden" y1="10" y2="146" stroke="#8d9ba5" stroke-dasharray="3 3"/></svg>
 <div id="tip" class="charttip" hidden></div>`
 box.onpointermove=e=>{
  const i=Math.max(0,Math.min(n-1,Math.round((e.clientX-box.getBoundingClientRect().left-l)/step)))
  const el=$('tip');el.hidden=false;el.style.left=(px(i)>w/2?4:w-143)+'px'
  const p=points[i]
  el.innerHTML=`${p.day}${i===signalIndex?' · B 点':p.broken?' · 破':''}${live&&i===n-1?' · 盘中':''}<br>价格　${fmt(p.price)}<br>BOLLB　${p.bp===null?'—':fixed(p.bp)}<br>WIDTH　${fixed(p.width)}<br>MACD　${fixed(p.md)}`
  $('hair').setAttribute('x1',px(i));$('hair').setAttribute('x2',px(i));$('hair').setAttribute('visibility','visible')
 }
 box.onpointerleave=()=>{$('tip').hidden=true;$('hair').setAttribute('visibility','hidden')}
}
function busy(){
 $('refresh').disabled=!!state.busy
 $('refresh').classList.toggle('spin',!!state.busy)
 $('refresh').innerHTML=icon('refresh')+(state.busy?(snapshotMode?'读取中':'筛选中'):day!=='latest'?'返回最新':snapshotMode?'刷新快照':'刷新行情')
 if(state.busy&&day==='latest'&&!data)$('sub').textContent=(state.progress||'更新中')+'…'+(data?'　正在显示 '+data.day+' 的结果':'')
}
async function get(url,post=false){
 const res=await fetch(url,{method:post?'POST':'GET',cache:'no-store',headers:snapshotMode?{}:{'X-BPoint':'1'},signal:AbortSignal.timeout(snapshotMode?45000:13000)})
 if(!res.ok)throw Error('http')
 return res.json()
}
function dates(){
 const key=day
 $('date').innerHTML='<option value="latest">'+(snapshotMode?'最新快照':'最新行情')+'</option>'+state.dates.map(d=>`<option value="${d}">${d} 收盘</option>`).join('')
 $('date').value=key
}
function offline(){
 warn(snapshotMode?'暂时读不到网页快照，请稍后刷新。'+(data?'当前显示 '+data.day+' 的结果。':''):'本地服务暂时无法连接。请双击「启动B点看盘.command」后刷新。')
 state.busy=false;busy()
}
function rememberDay(){
 history.replaceState(null,'',location.pathname+(day==='latest'?'':'?day='+day))
}
// Static hosting has no scanner. Poll the small manifest and fetch a board only
// when it changes, on navigation, or when the reader explicitly refreshes.
async function readSnapshot(force=false,reset=false){
 const seq=++requestId
 clearTimeout(monitor)
 if(force){state.busy=true;busy()}
 try{
  const manifest=await get('data/status.json?t='+Date.now())
  if(seq!==requestId)return
  state={dates:manifest.dates.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)),busy:false}
  if(firstLoad&&state.dates.includes(requested))day=requested
  firstLoad=false
  const version=String(manifest.lastOK||manifest.revision||manifest.now||'')
  if(document.activeElement!==$('date')||force)dates()
  if(force||!data||version!==revision||day!==data.snapshotKey){
    const file=day==='latest'?'latest':'closes/'+day
    const result=await get('data/'+file+'.json?v='+encodeURIComponent(version))
    if(seq!==requestId)return
    if(!Array.isArray(result.rows)||(day!=='latest'&&result.day!==day))throw Error('snapshot')
    revision=version
    data={...result,snapshotKey:day}
    if(reset){page=0;active=null}
    redraw(!reset)
    if(force&&!reset)toast('已读取快照 · '+screened().length+' 只 B 点股票入选')
  }
  meta();busy()
 }catch{
   if(seq===requestId){
     if(data){day=data.snapshotKey;rememberDay();$('date').value=day}
     offline()
   }
 }finally{
   if(seq===requestId)monitor=setTimeout(()=>{if(!document.hidden&&$('auto').checked)readSnapshot()},60000)
 }
}
async function reload(reset=false){
 const seq=++requestId
 try{
   const result=await get('/api/board?day='+day)
   if(seq!==requestId)return
   if(!result.rows){warn(state.error||'正在准备首份行情，完成后自动显示。');return}
   data=result;revision=state.revision
   if(reset){page=0;active=null}
   meta();redraw(!reset);busy()
 }catch{offline()}
}
async function check(){
 if(snapshotMode)return readSnapshot()
 try{
   const status=await get('/api/status')
   const wasBusy=state.busy;state=status
   if(firstLoad&&requested&&state.dates.includes(requested))day=requested
   const initial=firstLoad;firstLoad=false
   if(document.activeElement!==$('date'))dates()
   if(!data||revision!==state.revision){
      await reload()
   }else if(data)meta()
   busy()
   if(initial&&day==='latest'&&!state.busy&&!state.error&&(!state.lastOK||Date.parse(state.now)-Date.parse(state.lastOK)>30000))return update()
   if(wasBusy&&!state.busy&&!state.error&&day==='latest'&&data)toast('已更新 · '+screened().length+' 只 B 点股票入选')
   clearTimeout(monitor);monitor=setTimeout(check,state.busy?1200:12000)
 }catch{offline();clearTimeout(monitor);monitor=setTimeout(check,10000)}
}
async function update(keepDay=false){
 if(state.busy)return
 const switched=!keepDay&&day!=='latest'
 if(switched)day='latest'
 $('date').value=day;lastRefresh=Date.now()
 if(switched){rememberDay();$('q').value=''}
 if(snapshotMode)return readSnapshot(true,switched)
 if(switched)await reload(true)
 try{
  state=await get('/api/refresh',true);busy()
  if(!state.busy&&!state.error)toast('刚刚已更新')
  clearTimeout(monitor);monitor=setTimeout(check,1000)
 }catch{offline()}
}
async function copy(text){
 try{await navigator.clipboard.writeText(text);toast('已复制到剪贴板')}
 catch{window.prompt('请复制以下内容',text)}
}
function download(){
 const keys=['日期','状态','代码','名称','价格','涨跌幅%','是否ST','总市值亿元','B点WRMA','成交额亿元','BOLLB','WIDTH','MACD柱','前日BOLLB','前日WIDTH','前日MACD柱','数据源','报价时间','总市值来源','近10日破点次数','最近破点日期','近10日全部破点日期','可计算日数','日线SKDJ_K','日线SKDJ_D','日线K大于D',
  '截至日期','截至状态','截至时间','截至价格','入选后涨跌幅%',
  '日线SKDJ死叉卖出状态','死叉卖出日期','死叉卖出收盘价','死叉卖出涨跌幅%','卖出日SKDJ_K','卖出日SKDJ_D']
 const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"'
 const entries=filtered.map(x=>[data.day,x.confirmed?'收盘':'盘中',"'"+x.code,(/^[=+\-@]/.test(x.name)?"'":'')+x.name,x.price,x.change,x.isST?'是':'否',x.cap,x.wrma,x.amount,x.bp,x.width,x.md,x.oldBP,x.oldW,x.oldMD,x.source,x.time,x.capSource,x.breakDates?.length,lastBreak(x),x.breakDates?.join('、'),x.breakWindow,x.skdjK,x.skdjD,hasKD(x)?(x.skdjK>x.skdjD?'是':'否'):'',
  x.confirmed?data.asOfDay:'',x.confirmed&&data.asOfDay?asOfKind():'',x.confirmed?data.asOfClock:'',
  x.asOfPrice,sinceChange(x)?.toFixed(2),exitStatus(x),x.skdjDeathExit?.day,x.skdjDeathExit?.price,
  exitChange(x)?.toFixed(2),x.skdjDeathExit?.skdjK,x.skdjDeathExit?.skdjD])
 const text=[keys,...entries].map(row=>row.map(cell).join(',')).join('\r\n')
 const url=URL.createObjectURL(new Blob(['\uFEFF',text],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a');a.download='主板B点_'+data.day+(data.confirmed?'_收盘':'_盘中')+'.csv';a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000)
}
$$('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
$('glass').innerHTML=icon('search');$('dateIcon').innerHTML=icon('calendar')
$('next').innerHTML=icon('right');$('prev').innerHTML=icon('left');$('close').innerHTML=icon('cross',20)
$('formula').textContent=`MB:=MA(CLOSE,20);
SDV:=STD(CLOSE,20);
UB:=MB+2*SDV;
LB:=MB-2*SDV;
RGV:=UB-LB;
BP:=(CLOSE-LB)/IF(RGV>0,RGV,1);
BW:=0.6*RGV/MB;
DF1:=EMA(CLOSE,12)-EMA(CLOSE,26);
DE1:=EMA(DF1,9);
MD1:=2*(DF1-DE1);
XG:RGV>0 AND REF(RGV,1)>0
AND CROSS(BP,BW) AND MD1>=REF(MD1,1);`
$('rule').onclick=()=>$('modal').showModal()
$('close').onclick=()=>$('modal').close()
$('copyFormula').onclick=async()=>{await copy($('formula').textContent);$('modal').close()}
$('refresh').onclick=()=>update()
$('date').onchange=e=>{
 day=e.target.value;rememberDay();$('q').value=''
 if(snapshotMode)return readSnapshot(true,true)
 reload(true)
}
$('auto').checked=safeGet('bpoint-auto',true);$('auto').onchange=()=>safeSet('bpoint-auto',$('auto').checked)
$('copy').onclick=()=>copy(filtered.map(i=>i.code).join('\n'))
$('export').onclick=download
$('q').oninput=()=>{page=0;redraw()}
function showFav(v){favOnly=v;page=0;$('q').value='';$('boards').firstElementChild.click()}
$('favs').onclick=()=>showFav(true);$('signals').onclick=()=>showFav(false)
$('boards').onclick=e=>{if(!e.target.dataset.tab)return;mode=e.target.dataset.tab;$$('[data-tab]').forEach(el=>el.classList.toggle('on',el.dataset.tab===mode));page=0;redraw()}
$$('[data-key]').forEach(b=>b.onclick=()=>{dir=b.dataset.key===sort?-dir:b.dataset.key==='code'?1:-1;sort=b.dataset.key;page=0;active=null;redraw()})
$('rows').onclick=e=>{
 const star=e.target.closest('[data-fav]'),tr=e.target.closest('[data-code]')
 if(!tr)return
 const code=tr.dataset.code
 if(star){if(stars.has(code))stars.delete(code);else stars.add(code);safeSet('bpoints-favorites',Array.from(stars));redraw();return}
 active=code;redraw()
 if(innerWidth<=810)$('detail').scrollIntoView({block:'start',behavior:'smooth'})
}
function move(n){page+=n;redraw();if(document.querySelector('.list').getBoundingClientRect().top<0)document.querySelector('.list').scrollIntoView({block:'start'})}
$('next').onclick=()=>move(1);$('prev').onclick=()=>move(-1)
window.addEventListener('resize',()=>{if(data)detail()})
$('autotop').checked=$('auto').checked
$('autotop').onchange=()=>{$('auto').checked=$('autotop').checked;safeSet('bpoint-auto',$('auto').checked)}
$('auto').onchange=()=>{$('autotop').checked=$('auto').checked;safeSet('bpoint-auto',$('auto').checked)}
if(snapshotMode){
 $('snapshotNote').hidden=false
 for(const id of ['auto','autotop']){
   const field=$(id),sync=field.onchange
   field.parentElement.lastChild.textContent='每分钟检查新快照'
   field.onchange=()=>{sync();if(field.checked)readSnapshot()}
 }
 $('sub').textContent='正在读取已同步的行情快照…'
 $('date').options[0].textContent='最新快照'
 busy()
}else setInterval(()=>{if(!document.hidden&&$('auto').checked&&state.active&&!state.busy&&Date.now()-lastRefresh>=30000)update(true)},1000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&(!snapshotMode||$('auto').checked))check()})
lastRefresh=Date.now();check()
