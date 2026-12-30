/* Car logs page: the car right now, and a board of one day: a row for each part of the car, the day from left to right.
   Read-only: it never changes settings or sends a command. Updates arrive by push; the 30 second check is only a fallback. */
const REFRESH_MS=30000,TRIPS_MS=120000,TRIP_BEFORE=21600; /* trips change less often than the log; a trip that began in the evening before still reaches this day */
const AUTO_ROWS=100,AUTO_PAGES=20; /* a day arrives in pages of AUTO_ROWS, at most AUTO_PAGES after the first */
const styles=`
.carlog{--cp-item-r:18px;display:grid;align-content:start;gap:14px}
.carlog-meta{font-size:12px;color:var(--ds-fg2)}
.carlog-alert{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--ds-line);border-left:3px solid rgb(var(--sev));border-radius:12px;background:var(--ds-card)}
.carlog-alert ha-icon{--mdc-icon-size:22px;color:rgb(var(--sev))}
.carlog-alert strong{font-size:13px}
.carlog-more{display:block;margin:18px auto 6px;padding:8px 18px;border:1px solid var(--ds-line);border-radius:999px;background:var(--ds-card);color:var(--ds-fg);font:inherit;cursor:pointer;min-height:36px}
.tl-steps{list-style:none;margin:6px 0 2px;padding:2px 0 0;display:grid}
.tl-steps[hidden]{display:none}
/* the child list stays next to its group: a short time, the dot rail, then the text, not a column pushed to the middle */
.tl-steps li{display:grid;grid-template-columns:12px minmax(0,1fr) max-content;column-gap:8px;padding:4px 0;font-size:12.5px;color:var(--ds-fg)}
.tl-steps time{font-size:12px;color:var(--ds-fg2);font-variant-numeric:tabular-nums;white-space:nowrap;padding-top:2px;text-align:right}
.tl-dot{position:relative;display:block}
.tl-dot::before{content:"";position:absolute;left:1px;top:5px;width:6px;height:6px;border-radius:50%;background:var(--ds-card);border:2px solid rgb(var(--tone,var(--ds-info)))}
.tl-dot::after{content:"";position:absolute;left:50%;top:17px;bottom:-17px;width:2px;margin-left:-1px;border-radius:1px;background:var(--ds-line)}
.tl-steps li:last-child .tl-dot::after{display:none}
.tl-steps li:first-child .tl-dot::before{background:rgb(var(--tone,var(--ds-info)))}
.tl-steps small{display:block;font-size:11.5px;color:var(--ds-fg2);margin-top:1px}
.carlog-status:empty,.carlog-now:empty,.carlog-end:empty{display:none}
.cs-line{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;padding:10px 14px;border:1px solid rgba(var(--tone),.35);border-radius:var(--cp-item-r);background:rgba(var(--tone),.1);font-size:13px}
.cs-line>strong{color:rgb(var(--tone))}
.cs-line>strong{font-size:14px}
.cs-line>span:last-child{margin-left:auto;color:var(--ds-fg2);font-variant-numeric:tabular-nums}
.carlog-now{display:grid;gap:8px}
.carlog-top{display:grid;gap:12px}
.cb-ico{display:block;width:22px;height:22px;flex:none}
.cb-ico svg{display:block;width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
/* one grid for all rows, so the names, tracks and counts line up in every language */
.cb-grid{position:relative;display:grid;grid-template-columns:24px max-content minmax(0,1fr) max-content;column-gap:10px;padding:4px 12px 10px;border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);background:var(--cp-off-bg)}
.cb-rule{grid-column:1/-1;align-self:start;height:1px;background:var(--ds-line)}
.cb-cell{display:flex;align-items:center;min-width:0;min-height:47px;font-size:13px}
.cb-i{grid-column:1;color:var(--c)}.cb-n{grid-column:2;white-space:nowrap;font-weight:600}.cb-t{grid-column:3}.cb-c{grid-column:4;justify-content:flex-end;color:var(--ds-fg2);font-variant-numeric:tabular-nums}
.cb-track{position:relative;display:block;width:100%;height:26px;overflow:hidden;border-radius:7px;background:repeating-linear-gradient(90deg,var(--ds-line) 0 1px,transparent 1px 25%),color-mix(in srgb,black 18%,transparent)}
.cb-track>b{position:absolute;top:4px;bottom:4px;min-width:5px;border-radius:3px;background:var(--c)}
.cb-touch{position:relative;grid-column:3;cursor:pointer;touch-action:pan-y;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none}
.cb-touch:focus-visible{outline:2px solid var(--primary-color);outline-offset:3px;border-radius:8px}
.cb-cur{position:absolute;top:2px;bottom:-4px;width:2px;margin-left:-1px;background:var(--ds-fg);opacity:.75;pointer-events:none}
.cb-axis{position:relative;grid-column:3;height:16px;font-size:11px;color:var(--ds-fg2);font-variant-numeric:tabular-nums}
.cb-axis>small{position:absolute;font-size:inherit;white-space:nowrap;transform:translateX(-50%)}.cb-axis>small.first{transform:none}.cb-axis>small.last{transform:translateX(-100%)}
.cb-card{display:grid;gap:0;border-color:rgba(var(--ds-info),.5)}
.cb-h{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 9px;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}.cb-h>small{font-size:12.5px;font-weight:400;color:var(--ds-fg2);text-align:right}.cb-h>b{font-weight:inherit}
.cb-all{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:44px;margin:0 0 -8px;padding:0;border:0;border-top:1px solid var(--ds-line);border-radius:0;background:none;color:rgb(var(--ds-info));font:inherit;font-size:13.5px;text-align:start;cursor:pointer}.cb-all .dk-chev{color:var(--ds-fg2)}.cb-all[aria-expanded=true] .dk-chev{transform:rotate(90deg)}.cb-all+.tl-steps{margin-top:14px}.cb-all:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px;border-radius:6px}
.cb-facts{list-style:none;margin:0;padding:0;display:grid}
.cb-facts>li{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:9px 0;border-top:1px solid var(--ds-line);font-size:13.5px}
.cb-facts>li>span{min-width:0;overflow-wrap:anywhere}
.cb-facts>li>b{flex:none;font-weight:400;color:var(--ds-fg2);font-variant-numeric:tabular-nums}
.cb-facts small{display:block;margin-top:1px;font-size:12px;color:var(--ds-fg2)}
.carlog-end{margin:0;text-align:center;font-size:12px;color:var(--ds-fg2)}
.carlog-more:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
@media(max-width:360px){.cb-grid{column-gap:7px;padding-inline:8px}}
`;
const TONES={security:'var(--ds-info)',charging:'var(--ds-ok)',others:'var(--ds-warn)',all:'var(--ds-ac,var(--ds-ok))'};
const SEVC={info:'var(--ds-info)',important:'var(--ds-warn)',critical:'var(--ds-bad)'};
const RANK={info:0,important:1,critical:2};
/* Home Assistant's own formatter (same output as the rest of Companion), with a locale fallback: a formatter that is missing
   or returns nothing must never leave a blank timestamp or a separator with nothing after it. */
let formatCache=null;
function panelFormat(hass){
  if(formatCache&&formatCache.hass===hass)return formatCache.out;
  let f=null;try{f=window.__DEEPAL_COMPANION_UI?.format?.(hass)||null;}catch(_){f=null;}
  const locale=(hass&&hass.locale&&hass.locale.language)||'en';
  /* hass.locale.time_zone is the "server"/"local" choice, never a zone name: resolve it, or Intl throws and every time is blank */
  const zone=window.__DEEPAL_COMPANION_UI?.displayZone?window.__DEEPAL_COMPANION_UI.displayZone(hass):((hass&&hass.config&&hass.config.time_zone)||undefined);
  /* Fallback only: follows the Home Assistant date format, time format, language and display zone. */
  const df=(hass&&hass.locale&&hass.locale.date_format)||'language',tf=(hass&&hass.locale&&hass.locale.time_format)||'language';
  const dLoc=df==='system'?undefined:locale,tLoc=tf==='system'?undefined:locale,z=zone?{timeZone:zone}:{};
  const intl=(opts,ms,loc)=>+ms>0?(()=>{try{return new Intl.DateTimeFormat(loc,{...opts,...z}).format(new Date(+ms));}catch(_){return '';}})():'';
  const timeOpts=(seconds)=>{const o={hour:tf==='12'?'numeric':'2-digit',minute:'2-digit'};if(seconds)o.second='2-digit';if(tf==='12')o.hourCycle='h12';else if(tf==='24')o.hourCycle='h23';return o;};
  const dateOpts={day:'2-digit',month:'2-digit',year:'numeric',...z};
  const dateFmt=ms=>{const raw=intl({...dateOpts,day:'2-digit',month:'2-digit',year:'numeric'},ms,dLoc);if(!raw)return '';if(df!=='DMY'&&df!=='MDY'&&df!=='YMD')return raw;try{const p=Object.fromEntries(new Intl.DateTimeFormat(dLoc,dateOpts).formatToParts(new Date(+ms)).map(x=>[x.type,x.value]));return df==='DMY'?`${p.day}/${p.month}/${p.year}`:df==='MDY'?`${p.month}/${p.day}/${p.year}`:`${p.year}/${p.month}/${p.day}`;}catch(_){return raw;}};
  const wrap=(fn,fallback)=>(value,...rest)=>{let out='';try{out=fn?fn(value,...rest)||'':'';}catch(_){out='';}return !out||out==='—'?fallback(value,...rest)||'':out;};
  const numberLocale=f?.numberLocale||window.__DEEPAL_COMPANION_UI?.numberLocale?.(hass)||locale;
  const num=(value,digits=0,min=0)=>{let out='';try{out=f?.num?.(value,digits,min)||'';}catch(_){out='';}if(out)return out;if(value===null||value===undefined||value==='')return '';const n=Number(value);if(!Number.isFinite(n))return '';try{return new Intl.NumberFormat(numberLocale,{minimumFractionDigits:min,maximumFractionDigits:digits}).format(n);}catch(_){return String(n);}};
  /* An amount in an unknown currency keeps its code and two decimals; it is never relabelled. */
  const money=(value,code)=>{const cur=String(code||hass?.config?.currency||''),n=value===null||value===undefined||value===''?NaN:Number(value);if(!Number.isFinite(n))return '';try{return new Intl.NumberFormat(numberLocale,{style:'currency',currency:cur}).format(n);}catch(_){return new Intl.NumberFormat(numberLocale,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+(cur?' '+cur:'');}};
  /* the same names the shared formatter uses, so a caller never asks for a function this object does not have */
  const wdm=wrap(f?.wdm,ms=>intl({weekday:'long',day:'numeric',month:'long'},ms,dLoc));
  const wdh=wrap(f?.wdh,ms=>intl({weekday:'short',day:'numeric',month:'short',...timeOpts(false)},ms,dLoc));
  const out={numberLocale,num,money,hm:wrap(f?.hm,(ms,r)=>intl(timeOpts(r),ms,tLoc)),
    date:wrap(f?.date,dateFmt),
    dm:wrap(f?.dm,ms=>intl({day:'numeric',month:'short'},ms,dLoc)),wdm,wdh,wd:wdm,dt:wdh};
  formatCache={hass,out};return out;
}
/* One grouped entry's wording, shared by the Car logs timeline and the Control Center preview: the preview must describe the
   same session the same way, so the grouping exists once. Rows of one session (a charge, a preconditioning run, a parking
   session) become one entry. Pure: no DOM, no state. */
export function carLogGroup(rows,{t,format}){
  const nl=format?.numberLocale||'en';
  const num=(v,digits=0,min=0)=>{if(format?.num)return format.num(v,digits,min);if(v===null||v===undefined||v==='')return '';const n=Number(v);if(!Number.isFinite(n))return '';try{return new Intl.NumberFormat(nl,{minimumFractionDigits:min,maximumFractionDigits:digits}).format(n);}catch(_){return String(n);}};
  const money=(v,code)=>{if(format?.money)return format.money(v,code);const cur=String(code||''),n=Number(v);if(!Number.isFinite(n))return '';try{return new Intl.NumberFormat(nl,{style:'currency',currency:cur}).format(n);}catch(_){return new Intl.NumberFormat(nl,{minimumFractionDigits:2,maximumFractionDigits:2}).format(n)+(cur?' '+cur:'');}};
  const byTime=[...rows].sort((a,b)=>a.time-b.time),first=byTime[0],last=byTime[byTime.length-1];
  const label=row=>{const m=/^(.*) (opened|closed|cleared)$/.exec(row.title);return m&&row.kind!=='precondition'?t('{0} '+m[2],t(m[1])):t(row.title);};
  const level=(a,b)=>(a!=null&&b!=null?Math.round(a)+'% → '+Math.round(b)+'%':b!=null?Math.round(b)+'%':a!=null?Math.round(a)+'%':'');
  const span=minutes=>minutes>=60?t('{0} h {1} min',Math.floor(minutes/60),minutes%60):t('{0} min',minutes);
  const isCharge=rows.some(r=>r.kind==='charging_start'||r.kind==='charging_end'),isPre=rows.some(r=>r.kind==='precondition');
  const end=isCharge?byTime.find(r=>r.kind==='charging_end'):isPre?byTime.find(r=>!/ on$/.test(r.title)):null;
  const cat=isCharge?'charging':isPre?'others':rows.some(r=>r.cat==='security')?'security':'others',sev=rows.reduce((m,r)=>RANK[r.sev]>RANK[m]?r.sev:m,'info'),d=end?.detail||{};
  const lockRow=[...rows].sort((a,b)=>b.time-a.time).find(r=>r.kind==='locked'||r.kind==='unlocked');
  let head,sub,badge,when;
  if(isCharge){
    const startLevel=d.start_level??byTime.find(r=>r.kind==='charging_start')?.detail?.level;
    head=end?(d.level!=null?t('Charging ended at {0}%',Math.round(d.level)):t('Charging ended')):t('Charging');
    sub=end?[d.kwh?t('+{0} kWh',num(d.kwh,1,0)):'',level(startLevel,d.level)].filter(Boolean).join(' · '):[level(null,first.detail?.level),t('in progress')].filter(Boolean).join(' · ');
    badge=end&&d.minutes!=null?span(d.minutes):'';
    when=end?format.hm(first.time*1000)+'–'+format.hm(last.time*1000):format.hm(first.time*1000);
  }else if(isPre){
    head=t('Preconditioning');
    sub=end?[end.detail?.temperature!=null?num(end.detail.temperature,1,0)+' °C':'',label(end)].filter(Boolean).join(' · '):t('in progress');
    badge=end&&d.minutes!=null?span(d.minutes):'';
    when=end?format.hm(first.time*1000)+'–'+format.hm(last.time*1000):format.hm(first.time*1000);
  }else if(cat==='others'&&!lockRow){
    /* a single warning (key battery, tyre, lost connection): its own title, no parking summary */
    head=label(last);sub='';badge='';when=format.hm(last.time*1000);
  }else{
    head=lockRow?.kind==='locked'?t('Parked & secured'):rows.some(r=>r.kind==='unlocked')?t('Unlocked & opened'):t('Doors and windows');
    const parts=[],n=kind=>rows.filter(r=>r.kind===kind).length;
    const add=(count,key)=>{if(count)parts.push(t(key,count));};
    add(n('door_closed'),'Doors closed: {0}');add(n('door_open'),'Doors opened: {0}');add(n('window_closed'),'Windows closed: {0}');add(n('window_open'),'Windows opened: {0}');
    for(const k of ['trunk_open','trunk_closed','hood_open','hood_closed']){const r=rows.find(x=>x.kind===k);if(r)parts.push(label(r));}
    const lastLock=[...rows].sort((a,b)=>b.time-a.time).find(r=>r.kind==='locked'||r.kind==='unlocked');
    if(lastLock)parts.push(lastLock.kind==='locked'?t('Doors locked'):t('Doors unlocked'));
    sub=parts.join(' · ');badge=t('{0} changes',rows.length);when=format.hm(last.time*1000);
  }
  const icon=isCharge?'mdi:ev-station':isPre?'mdi:fan':lockRow?.kind==='locked'?'mdi:lock-outline':'mdi:car-door';
  return {head,sub,badge,when,cat,sev,icon,tone:sev==='critical'?'var(--ds-bad)':sev==='important'?'var(--ds-warn)':(TONES[cat]||TONES.security),first:first.time,last:last.time,changes:rows.length};
}
/* ── the board of one day: a row for each part of the car, the day from left to right ──
   Pure: rows of the log, the state at midnight (carry) and the trips in; lanes and moments out. Times are seconds. */
const LANES=[ /* id, icon, name, colour: a row is drawn only when the day has something for it */
  ['valet','valet','Valet','rgb(var(--ds-info))'],['lock','unlock','Unlocked','rgb(var(--ds-warn))'],['door','door','Doors','rgb(var(--ds-info))'],['window','windowclosed','Windows','rgb(var(--ds-info))'],
  ['trunk','trunk','Trunk','rgb(var(--ds-info))'],['hood','hood','Hood','rgb(var(--ds-info))'],['trip','trip','Driving','var(--series-trip)'],
  ['charge','plug','Charging','rgb(var(--ds-ok))'],['climate','fan','Climate','rgb(var(--pc-climate))'],['fuel','fuel','Refuelling','var(--series-fuel)'],['warn','alert','Warnings','rgb(var(--ds-warn))']];
const STATE={unlocked:['lock',true],locked:['lock',false],door_open:['door',true],door_closed:['door',false],window_open:['window',true],window_closed:['window',false],trunk_open:['trunk',true],trunk_closed:['trunk',false],hood_open:['hood',true],hood_closed:['hood',false]};
const VISIT_GAP=120; /* what happens at the car within two minutes belongs together, as in the log's own groups */
const partOf=row=>STATE[row.kind][0]==='lock'?'lock':row.title.replace(/ (opened|closed)$/,'');
export function carLogBoard({rows=[],carry=[],trips=null,valet=null,status=null,start,end,now}){
  const stop=Math.min(end,Math.max(start,now)),live=now<end,spans=[],asc=[...rows].filter(r=>r.time>=start&&r.time<end).sort((a,b)=>a.time-b.time),open=new Map();
  const add=(lane,a,b,more={})=>{const s={lane,a:Math.max(start,a),b:Math.min(stop,Math.max(a,b)),rows:[],...more};spans.push(s);return s;};
  for(const row of carry)if(STATE[row.kind]?.[1])open.set(partOf(row),{a:start,before:true,row,rows:[]});
  const shut=(part,o,b,more)=>add(STATE[o.row.kind][0],o.a,b,{part,before:o.before,rows:o.rows,...more});
  for(const row of asc){
    const state=STATE[row.kind];if(!state)continue;
    const part=partOf(row),o=open.get(part);
    if(state[1]){if(o)o.rows.push(row);else open.set(part,{a:row.time,row,rows:[row]});}
    else if(o){o.rows.push(row);shut(part,o,row.time);open.delete(part);}
    else add(state[0],row.time,row.time,{part,rows:[row],tick:true});
  }
  /* what never closed is open until now; when the car itself says it is closed, the closing was not reported and no length is invented */
  const closed={lock:status?.locked===true,door:status?.doors_open===0,window:status?.windows_open===0,trunk:status?.trunk_open===false,hood:status?.hood_open===false};
  for(const [part,o] of open){
    const lane=STATE[o.row.kind][0];
    if(live&&closed[lane]){if(o.rows.length)shut(part,o,o.rows[o.rows.length-1].time,{tick:true});}
    else shut(part,o,stop,{going:live});
  }
  const sessions=new Map(),single=[];
  for(const row of asc){
    if(STATE[row.kind])continue;
    const lane=row.kind==='precondition'?'climate':/^charging_/.test(row.kind)?'charge':null;
    if(!lane){single.push(row);continue;}
    const key=lane+(row.session||row.id);if(!sessions.has(key))sessions.set(key,{lane,rows:[]});sessions.get(key).rows.push(row);
  }
  for(const row of carry){ /* a charge or a climate run that began before midnight */
    const lane=row.kind==='charging_start'?'charge':row.kind==='precondition'&&/ on$/.test(row.title)?'climate':null;if(!lane)continue;
    const s=row.session&&sessions.get(lane+row.session);if(s)s.before=row;else if(lane==='charge'&&live&&status?.charging)sessions.set(lane+(row.session||row.id),{lane,rows:[],before:row});
  }
  for(const s of sessions.values()){
    const first=s.rows[0],last=s.rows[s.rows.length-1],begun=s.before||s.rows.find(r=>r.kind==='charging_start'||/ on$/.test(r.title)),ended=s.rows.find(r=>r.kind==='charging_end')||(s.lane==='climate'&&s.rows.find(r=>!/ on$/.test(r.title)));
    const going=!ended&&live&&(s.lane!=='charge'||status?.charging===true)&&(s.lane!=='climate'||now-(begun||first).time<1800);
    const a=begun?begun.time:ended?.detail?.minutes!=null?ended.time-ended.detail.minutes*60:(first||last).time,b=ended?ended.time:going?stop:(last||begun).time;
    add(s.lane,a,b,{rows:s.rows,all:s.before?[s.before,...s.rows]:s.rows,before:a<start,going,tick:!ended&&!going});
  }
  for(const row of single)add(row.kind==='refuel'?'fuel':/^cable_/.test(row.kind)?'charge':'warn',row.time,row.time,{rows:[row],tick:true,cable:/^cable_/.test(row.kind)});
  for(const trip of trips||[]){const b=trip.end??(trip.running?stop:trip.start);if(b>=start&&trip.start<end)add('trip',trip.start,b,{trip,before:trip.start<start,going:!!trip.running&&live});}
  /* Valet sessions overlap the day; on the board they are cut at midnight, the card shows the real start and end. */
  for(const session of valet||[]){
    const from=Number(session?.start),to=Number(session?.end==null?now:session.end);
    if(!Number.isFinite(from)||!Number.isFinite(to)||to<=start||from>=end)continue;
    add('valet',from,to,{valet:session,before:from<start,going:session.end==null&&live,active:session.end==null});
  }
  /* moments: one visit to the car, one drive, one charge, one climate run, one warning */
  const visit=s=>STATE_LANES.has(s.lane)||s.cable||(s.lane==='warn'&&s.rows[0].kind==='left_unlocked'),moments=[];let cur=null;
  for(const s of spans.filter(visit).sort((x,y)=>x.a-y.a||x.b-y.b)){
    if(cur&&s.a<=cur.b+VISIT_GAP){cur.spans.push(s);cur.b=Math.max(cur.b,s.b);}else moments.push(cur={kind:'visit',a:s.a,b:s.b,spans:[s]});
  }
  for(const s of spans)if(!visit(s))moments.push({kind:s.lane,a:s.a,b:s.b,spans:[s]});
  moments.sort((x,y)=>x.a-y.a||x.b-y.b);
  for(const m of moments){m.going=m.spans.some(s=>s.going);m.rows=[...new Set(m.spans.flatMap(s=>s.rows))];}
  const has=lane=>spans.some(s=>s.lane===lane),count=lane=>lane==='warn'?asc.filter(r=>spans.some(s=>s.lane==='warn'&&s.rows[0]===r)&&r.sev!=='info').length
    :['charge','climate','trip','fuel','valet'].includes(lane)?spans.filter(s=>s.lane===lane&&!s.cable).length:asc.filter(r=>STATE[r.kind]?.[0]===lane&&STATE[r.kind][1]).length;
  const lanes=LANES.filter(([id])=>has(id)).map(([id,icon,name,colour])=>({id,icon,name,colour,count:count(id),spans:spans.filter(s=>s.lane===id).sort((x,y)=>x.a-y.a)}));
  return {lanes,moments};
}
const STATE_LANES=new Set(['lock','door','window','trunk','hood']);
/* The moment at a tapped time: the shortest one that contains it, otherwise the nearest; a tapped row answers for itself first. */
export function carLogAt(board,time,lane=null){
  const own=lane?board.moments.filter(m=>m.spans.some(s=>s.lane===lane)):[],pool=own.length?own:board.moments;
  const far=m=>time<m.a?m.a-time:time>m.b?time-m.b:0;
  return pool.reduce((best,m)=>!best||far(m)<far(best)||(far(m)===far(best)&&m.b-m.a<best.b-best.a)?m:best,null);
}
export async function mountCarLog(panel,stage){
  const t=(...args)=>panel.t(...args),UI=window.__DEEPAL_COMPANION_UI||{},K=UI.kit,D=UI.days;
  const host=document.createElement('div');host.className='carlog';
  host.innerHTML='<style>'+(K?.css||'')+(D?.css||'')+styles+'</style><div class="carlog-status"></div><div class="carlog-now" role="status"></div><div class="carlog-top"></div><div class="carlog-board"></div><div class="carlog-pick"></div><p class="carlog-end"></p>';
  stage.append(host);
  const q=selector=>host.querySelector(selector);
  /* day: null is today, also after midnight. pick: start of the chosen moment; null is the latest one. */
  let dead=false,busy=false,again=false,timer=null,soon=null,unsub=null,data=null,failure='',day=null,cal=null,pick=null,all=false,board=null,trips=null,tripsAt=0,gen=0,drag=false;
  const owner={...panel.selected},F=()=>panelFormat(panel._hass),X=()=>D.text(panel._hass,data?.status?.odometer_unit);
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
  const mdi=name=>{const i=document.createElement('ha-icon');i.setAttribute('icon',name);i.setAttribute('aria-hidden','true');return i;};
  /* the card's own drawings: a car window, not the window of a house */
  const drawing=name=>{const s=el('span','cb-ico');s.setAttribute('aria-hidden','true');s.innerHTML=UI.ico(name);return s;};
  const title=row=>row.kind==='valet'?row.title:(()=>{const m=/^(.*) (opened|closed|cleared)$/.exec(row.title);return m&&row.kind!=='precondition'?t('{0} '+m[2],t(m[1])):t(row.title);})();
  const levelText=(a,b)=>(a!=null&&b!=null?Math.round(a)+'% → '+Math.round(b)+'%':b!=null?Math.round(b)+'%':a!=null?Math.round(a)+'%':'');
  const span=minutes=>minutes>=60?t('{0} h {1} min',Math.floor(minutes/60),minutes%60):t('{0} min',minutes);
  const tone=row=>row.sev==='critical'?'var(--ds-bad)':row.sev==='important'?'var(--ds-warn)':(TONES[row.cat]||TONES.security);
  /* In the step lists an open part and a closed part need different colours: opened = amber, closed = blue. */
  const stepTone=row=>{const m=/ (opened|closed)$/.exec(row.title||'');return m?(m[1]==='opened'?'var(--ds-warn)':'var(--ds-info)'):tone(row);};
  function detail(row){
    const d=row.detail||{},f=F(),parts=[];
    if(row.kind==='charging_start')parts.push(levelText(null,d.level));
    else if(row.kind==='charging_end'){parts.push(levelText(d.start_level,d.level));if(d.minutes!=null)parts.push(span(d.minutes));}
    else if(row.kind==='locked'&&d.minutes!=null)parts.push(t('after {0} min',d.minutes));
    else if(row.kind==='refuel'){
      const litres=d.litres!=null?f.num(d.litres,1,0):null;
      if(litres)parts.push(d.estimated?t('Approximately {0} L added',litres):t('{0} L added',litres));
      if(d.total!=null)parts.push(f.money(d.total,d.currency||panel._hass?.config?.currency||'')); /* an unknown or missing currency code is never replaced by another one; the amount keeps the locale format */
      else parts.push(t('Cost pending'));
    }
    else if(row.kind==='left_unlocked'&&d.since)parts.push(t('Unlocked since {0}',f.hm(d.since*1000)));
    else if(row.kind==='precondition'){
      if(d.minutes!=null)parts.push(span(d.minutes));
      if(d.temperature!=null)parts.push(f.num(d.temperature,1,0)+' °C');
      if(d.error)parts.push(String(d.error));
    }
    if(row.origin==='derived')parts.push(t('Worked out by Companion'));
    if(row.late)parts.push(t('Noticed after the connection returned'));
    return parts.filter(Boolean).join(' · ');
  }
  const stamp=row=>(row.poll?'≈ ':'')+F().hm(row.time*1000);
  const VALET_ROLES={door_fl:'Front left door',door_fr:'Front right door',door_rl:'Rear left door',door_rr:'Rear right door',win_fl:'Front left window',win_fr:'Front right window',win_rl:'Rear left window',win_rr:'Rear right window',trunk:'Trunk',hood:'Bonnet'};
  const valetRole=role=>{const key=VALET_ROLES[role];return key?t(key):'';};
  const valetTitle=ev=>{
    if(!ev)return '';
    if(ev.kind==='handover')return t('You handed it over');
    if(ev.kind==='parked')return t('It was parked and locked');
    if(ev.kind==='received')return t('You got it back');
    if(ev.kind==='locked')return t('It was locked');
    if(ev.kind==='left_unlocked')return t('Left unlocked');
    if(ev.kind==='unlocked_open'){const names=(ev.roles||[]).map(valetRole).filter(Boolean);return names.length?t('Unlocked and opened: {0}',names.join(', ')):t('It was unlocked');}
    if(ev.kind==='unlocked')return t('It was unlocked');
    if(['door_open','window_open','trunk_open','hood_open'].includes(ev.kind)){const role=valetRole(ev.role);return role?t('Opened: {0}',role):t('Something opened');}
    return t('Something opened');
  };
  const valetSpan=(from,to)=>{const total=Math.max(0,Math.floor(Number(to)/60)-Math.floor(Number(from)/60));if(total<60)return t(total===1?'{0} minute':'{0} minutes',F().num(total,0));if(total<1440){const h=Math.floor(total/60),m=total%60,parts=[t(h===1?'{0} hour':'{0} hours',F().num(h,0))];if(m)parts.push(t(m===1?'{0} minute':'{0} minutes',F().num(m,0)));return parts.join(' ');}const d=Math.floor(total/1440),h=Math.floor((total%1440)/60),days=t(d===1?'{0} day':'{0} days',F().num(d,0)),hours=h?t(h===1?'{0} hour':'{0} hours',F().num(h,0)):'';return hours?days+' '+hours:days;};
  const valetDist=s=>{if(s?.distance==null)return '—';const v=Number(s.distance);if(!Number.isFinite(v))return '—';const unit=String(s.unit||'').toLowerCase()==='mi'?'mi':'km';return F().num(v,v<100?1:0)+' '+unit;};
  const valetBattery=s=>{const a=s?.battery_start,b=s?.battery_end;if(a==null)return b==null?'—':'— → '+F().num(b,0)+'%';if(b==null)return F().num(a,0)+' → —';return Number(a)===Number(b)?F().num(b,0)+'%':F().num(a,0)+' → '+F().num(b,0)+'%';};
  const valetCount=v=>v==null?'—':F().num(v,0);
  const valetRows=m=>{const s=m.spans[0]?.valet||{};return (s.timeline||[]).map(ev=>({id:'valet-'+ev.kind+'-'+ev.time,time:Number(ev.time)||0,cat:'security',kind:'valet',sev:'info',title:valetTitle(ev),detail:{}}));};
  function stepList(rows,oldest=false,withDate=false){
    const list=el('ul','tl-steps');
    for(const r of [...rows].sort((a,b)=>(oldest?1:-1)*(a.time-b.time))){
      const li=document.createElement('li'),body=el('span',null,title(r)),sub=detail(r),dot=el('span','tl-dot');
      li.style.setProperty('--tone',stepTone(r));dot.setAttribute('aria-hidden','true');
      if(sub)body.append(el('small',null,sub));
      const f=F(),hm=f.hm(r.time*1000,true),time=el('time',null,hm?(r.poll?'≈ ':'')+(withDate?f.dm(r.time*1000)+', ':'')+hm:'');if(hm)time.dateTime=new Date(r.time*1000).toISOString();
      li.append(dot,body,time);list.append(li);
    }
    return list;
  }
  const today=()=>X().today(),shown=()=>day||today(),oldest=()=>D.shift(today(),1-(data?.retention_days||30));
  function range(){const f=X().F,n=D.between(today(),shown()),at=Date.now();return {start:f.dayStart(at,n)/1000,end:f.dayStart(at,n+1)/1000};}
  const clock=s=>F().hm(s*1000),between=(a,b,dash)=>clock(a)===clock(b)?clock(a):dash?clock(a)+' – '+clock(b):t('{0} to {1}',clock(a),clock(b));
  /* a time before this day or a moment that still goes on has no clock time of its own */
  const reach=(s,dash)=>s.before&&s.going?t('All day so far'):s.before?t('until {0}',clock(s.b)):s.going?t('since {0}',clock(s.a)):between(s.a,s.b,dash);
  /* a list in one sentence: small letters inside it, except in German, where nouns keep theirs */
  const low=s=>/^de/i.test(panel._hass?.locale?.language||panel._hass?.language||'')?s:s.charAt(0).toLowerCase()+s.slice(1);
  function drawStatus(){
    const box=q('.carlog-status'),s=data.status;box.replaceChildren();
    if(!s||s.locked==null)return;
    const calm=s.locked===true&&!s.doors_open&&!s.windows_open&&!s.trunk_open&&!s.hood_open;
    const parts=[s.locked?t('Locked'):t('Unlocked'),s.doors_open?(s.doors_open===1?t('1 door open'):t('{0} doors open',s.doors_open)):calm?t('All closed'):'',s.windows_open?(s.windows_open===1?t('1 window open'):t('{0} windows open',s.windows_open)):'',s.trunk_open?t('Trunk open'):'',s.hood_open?t('Hood open'):'',s.battery!=null?Math.round(s.battery)+'%':''];
    const line=el('div','cs-line');line.style.setProperty('--tone',calm?'var(--ds-ok)':'var(--ds-warn)');
    line.append(drawing(calm?'shield':'alert'),el('strong',null,calm?t('Secured now'):t('Not secured now')),el('span',null,parts.filter(Boolean).map(low).join(', ')));box.append(line);
  }
  function drawTop(){
    const x=X(),iso=shown(),now=today(),noon=(range().start+43200)*1000,box=q('.carlog-top'),held=host.contains(document.activeElement)&&document.activeElement.closest('.carlog-top')?document.activeElement.dataset:null;
    const name=x.day(iso),full=x.F.wdm(noon);
    box.innerHTML=K.period({title:name,sub:full,labels:{prev:t('Previous day'),next:t('Next day'),calendar:t('Choose a day')},prev:{'data-tr':'step','data-v':'-1',disabled:iso<=oldest()},next:{'data-tr':'step','data-v':'1',disabled:iso>=now},calendarFirst:true,calendar:{'data-tr':'cal','aria-expanded':String(!!cal)},icon:UI.ico('cal')})
      +(cal?D.calendar(x,{month:cal.month,at:cal.at,from:iso,today:now,min:oldest()}):'');
    if(held?.tr)box.querySelector(`[data-tr="${held.tr}"]${held.v?`[data-v="${held.v}"]`:''}`)?.focus({preventScroll:true});
  }
  const chosen=()=>board.moments.find(m=>m.a===pick?.a&&m.kind===pick?.kind)||(pick&&board.moments.length?carLogAt({moments:board.moments.filter(m=>m.kind===pick.kind).length?board.moments.filter(m=>m.kind===pick.kind):board.moments},pick.a):board.moments[board.moments.length-1])||null;
  const nameOf=m=>m.kind==='visit'?t('At the car'):t(LANES.find(l=>l[0]===m.kind)[2]);
  const at=(time,r)=>Math.max(0,Math.min(100,(time-r.start)/(r.end-r.start)*100));
  function drawBoard(){
    const r=range(),box=q('.carlog-board'),grid=el('div','cb-grid'),held=document.activeElement?.classList.contains('cb-touch')&&host.contains(document.activeElement);
    box.replaceChildren();
    if(!board.lanes.length)return; /* an empty day has no board at all, only the sentence of the pick area */
    board.lanes.forEach((lane,i)=>{
      if(i){const rule=el('i','cb-rule');rule.style.gridRow=i+1;grid.append(rule);}
      const cell=(cls,node)=>{const c=el('span','cb-cell '+cls);c.style.gridRow=i+1;c.style.setProperty('--c',lane.colour);c.append(node);grid.append(c);return c;};
      cell('cb-i',drawing(lane.icon));cell('cb-n',document.createTextNode(t(lane.name)));
      const track=el('i','cb-track');track.dataset.lane=lane.id;
      for(const s of lane.spans){const b=el('b');b.style.left=at(s.a,r)+'%';b.style.width=Math.max(0,at(s.b,r)-at(s.a,r))+'%';track.append(b);}
      cell('cb-t',track);cell('cb-c',document.createTextNode(lane.count?F().num(lane.count)+'×':F().num(0)));
    });
    const touch=el('div','cb-touch');touch.style.gridRow='1 / span '+board.lanes.length;
    if(board.moments.length){touch.tabIndex=0;touch.setAttribute('role','slider');touch.setAttribute('aria-label',t('What happened when'));touch.append(el('i','cb-cur'));}
    grid.append(touch);
    /* hours alone (00 06 12 18 24) with a 24-hour clock; an hour in 12-hour form is long, so then only midnight and noon are written */
    const marks=[0,6,12,18,24].map(h=>[h,F().hm((h===24?r.end:r.start+h*3600)*1000)]),axis=el('div','cb-axis');axis.setAttribute('aria-hidden','true');axis.style.gridRow=board.lanes.length+1;
    for(const [h,text] of marks)if(marks[0][1].length<=5||h%12===0){const m=el('small',h===0?'first':h===24?'last':'',marks[0][1].length<=5?String(h).padStart(2,'0'):text);m.style.left=at(h===24?r.end:r.start+h*3600,r)+'%';axis.append(m);}
    grid.append(axis);box.append(grid);if(held)touch.focus({preventScroll:true});
  }
  /* only the cursor moves while a finger slides over the board */
  function drawCursor(){
    const m=chosen(),touch=q('.cb-touch'),cur=q('.cb-cur');if(!m||!cur)return;const r=range();
    cur.style.left=at((m.a+m.b)/2,r)+'%';
    touch.setAttribute('aria-valuemin','1');touch.setAttribute('aria-valuemax',String(board.moments.length));touch.setAttribute('aria-valuenow',String(board.moments.indexOf(m)+1));touch.setAttribute('aria-valuetext',nameOf(m)+', '+between(m.a,m.b));
  }
  function facts(m){
    const out=[],f=F(),x=X(),line=(name,when,sub='')=>out.push([name,when,sub]);
    if(m.kind==='trip'){
      const trip=m.spans[0].trip;line(t('Distance'),x.dist(trip.km));const level=x.levels(trip);if(level)line(t('Battery'),level+'%');
    }else if(m.kind==='charge'||m.kind==='climate'){const g=carLogGroup(m.spans[0].all,{t,format:f});line(g.head,g.badge,g.sub);}
    else if(m.kind==='valet'){const s=m.spans[0]?.valet||{};line(t('Trip'),valetDist(s));line(t('Battery'),valetBattery(s));line(t('Openings'),valetCount(s.openings));line(t('Notifications'),valetCount(s.notifications));}
    else if(m.kind!=='visit')for(const row of m.rows)line(title(row),stamp(row),detail(row));
    else{
      const parts=new Map();
      for(const s of m.spans){const key=s.part||title(s.rows[0]);if(!parts.has(key))parts.set(key,{s,a:s.a,b:s.b,n:0,before:false,going:false});const p=parts.get(key);p.b=Math.max(p.b,s.b);p.n+=s.rows.filter(r=>STATE[r.kind]?.[1]).length;p.before=p.before||s.before;p.going=p.going||s.going;}
      const order=[...LANES.map(l=>l[0])];
      for(const [key,p] of [...parts].sort((a,b)=>order.indexOf(a[1].s.lane)-order.indexOf(b[1].s.lane)||a[1].a-b[1].a)){
        const known=p.n||p.before,name=!known?title(p.s.rows[0]):p.s.lane==='lock'?t(p.going||p.n>1?'Unlocked':'Unlocked, then locked'):t(key);
        line(p.n>1?t('{0}, {1} times',name,f.num(p.n)):name,reach(p,true));
      }
    }
    return out;
  }
  function drawPick(){
    const box=q('.carlog-pick'),m=chosen(),held=host.contains(document.activeElement)&&document.activeElement.closest('.carlog-pick')?document.activeElement.dataset.tr:null;box.replaceChildren();
    if(!m){box.append(el('p','cp-empty',t(shown()===today()?'Nothing has happened today yet.':'Nothing happened on this day.')));return;}
    const card=el('section','dk-card cb-card'),valet=m.kind==='valet'?(m.spans[0]?.valet||null):null,long=valet?'':m.b-m.a>=60?X().span(m.b-m.a):'';
    let headText,headSub,valetMulti=false;
    if(valet){const start=Number(valet.start),end=Number(valet.end==null?Math.max(start,Date.now()/1000):valet.end),f=F();valetMulti=f.date(start*1000)!==f.date(end*1000);
      if(valet.end==null)headText=t('since {0}',valetMulti?f.dm(start*1000)+', '+f.hm(start*1000):f.hm(start*1000));
      else if(valetMulti)headText=f.dm(start*1000)+', '+f.hm(start*1000)+' – '+f.dm(end*1000)+', '+f.hm(end*1000);
      else headText=between(start,end,true);
      headSub=[nameOf(m),valetSpan(start,end)].filter(Boolean).join(', ');}
    else{headText=reach({a:m.a,b:m.b,going:m.going,before:m.spans.some(s=>s.before&&s.a===m.a)});headSub=[m.kind==='visit'&&long?'':nameOf(m),long].filter(Boolean).join(', ');}
    const head=el('h3','cb-h');head.append(el('b',null,headText),el('small',null,headSub));card.append(head);
    const list=el('ul','cb-facts');for(const [name,when,sub] of facts(m)){const li=el('li'),text=el('span',null,name);if(sub)text.append(el('small',null,sub));li.append(text,el('b',null,when));list.append(li);}
    card.append(list);
    const changes=valet?valetRows(m):m.rows;
    if(changes.length>1){const b=el('button','cb-all');b.type='button';b.dataset.tr='all';b.setAttribute('aria-expanded',String(all));b.append(el('span',null,all?t('Hide the changes'):t('Every change with its time')));b.insertAdjacentHTML('beforeend',K.chev());card.append(b);if(all)card.append(stepList(changes,!!valet,valetMulti));}
    box.append(card);if(held)box.querySelector(`[data-tr=${held}]:not(:disabled)`)?.focus({preventScroll:true});
  }
  /* In a scrolled window a moment with fewer lines would pull the page down under the finger: the room stays until it is not needed. */
  function steady(paint){
    let box=host;while(box&&!(box.scrollTop>0))box=box.parentElement||box.getRootNode().host;
    const top=box?.scrollTop||0;host.style.minHeight='';paint();
    if(box&&box.scrollTop<top){host.style.minHeight=Math.ceil(host.getBoundingClientRect().height+top-box.scrollTop)+1+'px';box.scrollTop=top;}
  }
  const choose=m=>{if(!m||m===chosen())return;pick={a:m.a,kind:m.kind};all=false;steady(()=>{drawCursor();drawPick();});};
  function draw(){
    drawStatus();
    const alerts=q('.carlog-now');alerts.replaceChildren();
    for(const item of data.active||[]){const a=el('article','carlog-alert');a.style.setProperty('--sev',SEVC[item.sev]||SEVC.important);a.append(mdi('mdi:alert-outline'),el('strong',null,t(item.title)),el('time','carlog-meta',t('since {0}',clock(item.since))));alerts.append(a);}
    if(!data.ready){q('.carlog-top').replaceChildren();q('.carlog-board').replaceChildren();q('.carlog-pick').replaceChildren(el('p','cp-empty',t('The car log is not running. Restart Home Assistant to load the update.')));return;}
    drawTop();q('.carlog-end').textContent=data.more?t('This day has more events than the board can show.'):'';
    if(data.day!==shown()){q('.carlog-board').replaceChildren();q('.carlog-pick').replaceChildren(el('p','cp-empty',t('Loading…')));return;}
    const r=range();board=carLogBoard({...data,trips,...r,now:Date.now()/1000});
    steady(()=>{drawBoard();drawCursor();drawPick();});
  }
  function fail(error){
    if(dead)return;
    failure=/Unknown Companion operation/i.test(error.message||'')?t('Restart Home Assistant to load the updated Companion backend.'):(UI.tError?.(error.message)||String(error));
    if(data&&data.day===shown())return; /* what is on screen stays; the next check tries again */
    const retry=el('button','carlog-more',t('Try again'));retry.type='button';retry.dataset.tr='retry';q('.carlog-board').replaceChildren();q('.carlog-pick').replaceChildren(el('p','cp-empty',failure),retry);
  }
  /* One day, all of it: pages of AUTO_ROWS until the day is complete. A server from before this version answers with its range, so its rows are cut to the day in carLogBoard. */
  async function load(){
    if(dead)return;if(busy){again=true;return;}busy=true;const mine=gen,iso=shown();
    try{
      const r=range(),ask=extra=>panel.request('car_log_get',{range:'30',start:r.start,end:r.end,limit:AUTO_ROWS,...extra},owner);
      const wanted=tripsAt&&Date.now()-tripsAt<TRIPS_MS?null:panel.request('trips_list',{start_time:r.start-TRIP_BEFORE,end_time:r.end},owner).then(x=>x.available?x.rows:null,()=>null);
      const first=await ask({}),rows=[...first.rows||[]],seen=new Set(rows.map(x=>x.id));let page=first,n=0;
      while(!dead&&mine===gen&&page.more&&page.next_before!=null&&page.next_before>r.start&&n++<AUTO_PAGES){page=await ask({before:page.next_before});for(const x of page.rows||[])if(!seen.has(x.id)){seen.add(x.id);rows.push(x);}}
      const found=wanted&&await wanted;
      if(dead||mine!==gen)return;
      if(wanted){trips=found;tripsAt=Date.now();}
      failure='';data={...first,rows,day:iso,more:!!page.more&&page.next_before>r.start};draw();
    }catch(error){if(mine===gen)fail(error);}
    finally{busy=false;if(!dead&&again){again=false;schedule(mine===gen?300:0);}}
  }
  function schedule(wait=300){clearTimeout(soon);soon=setTimeout(load,wait);}
  function go(iso){day=iso>=today()?null:iso<oldest()?oldest():iso;cal=null;pick=null;all=false;tripsAt=0;trips=null;gen++;if(data)draw();load();}
  function moveCalendar(iso){if(iso>today()||iso<oldest())return;cal={month:D.month(iso),at:iso};drawTop();q(`[data-tr=pick][data-v="${iso}"]`)?.focus({preventScroll:true});}
  host.addEventListener('click',event=>{
    const hit=event.target.closest('[data-tr]');if(!hit||hit.disabled)return;const kind=hit.dataset.tr;
    if(kind==='step')go(D.shift(shown(),Number(hit.dataset.v)));
    else if(kind==='cal'){cal=cal?null:{month:D.month(shown()),at:shown()};drawTop();}
    else if(kind==='month'){cal={month:D.month(cal.month,Number(hit.dataset.v)),at:''};drawTop();}
    else if(kind==='pick')go(hit.dataset.v);
    else if(kind==='all'){all=!all;steady(drawPick);}
    else if(kind==='retry')load();
  });
  host.addEventListener('keydown',event=>{
    const cell=event.target.closest('[data-tr=pick]'),by={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if(cell&&by){event.preventDefault();moveCalendar(D.shift(cell.dataset.v,by));return;}
    if(!event.target.classList.contains('cb-touch')||!board)return;
    const list=board.moments,i=list.indexOf(chosen()),to={ArrowLeft:i-1,ArrowDown:i-1,ArrowRight:i+1,ArrowUp:i+1,Home:0,End:list.length-1}[event.key];
    if(to==null)return;event.preventDefault();choose(list[Math.max(0,Math.min(list.length-1,to))]);
  });
  /* tap or slide: sideways chooses, up and down still scrolls the page (touch-action) */
  const point=event=>{
    const touch=q('.cb-touch');if(!touch||!board?.moments.length)return;const box=touch.getBoundingClientRect(),r=range();
    const lane=event.type==='pointerdown'?board.lanes[Math.floor((event.clientY-box.top)/box.height*board.lanes.length)]?.id:null;
    choose(carLogAt(board,r.start+Math.max(0,Math.min(1,(event.clientX-box.left)/box.width))*(r.end-r.start),lane));
  };
  host.addEventListener('pointerdown',event=>{if(event.button||!event.target.closest('.cb-touch'))return;drag=true;try{event.target.setPointerCapture(event.pointerId);}catch(_){}point(event);});
  host.addEventListener('pointermove',event=>{if(drag)point(event);});
  for(const name of ['pointerup','pointercancel'])host.addEventListener(name,()=>{drag=false;});
  try{
    const stop=await panel._hass.connection.subscribeMessage(message=>{if(!message.vehicle_id||message.vehicle_id===owner.vehicle_id)schedule();},{type:'deepal_companion/subscribe_car_log'});
    if(dead)stop();else unsub=stop;
  }catch(_){/* older backend: the 30 second check still keeps the page current */}
  await load();
  /* a finished day does not change, so only today is asked again */
  if(!dead)timer=setInterval(()=>{if(!document.hidden&&!drag&&(!day||failure))load();},REFRESH_MS);
  return {busy:false,dirty:false,flush:async()=>{},destroy(){dead=true;clearInterval(timer);clearTimeout(soon);try{unsub?.();}catch(_){}unsub=null;host.remove();}};
}
