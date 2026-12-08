/* Car logs page: the car right now, and a timeline of what happened to it in three groups (security, charging, others).
   Read-only: it never changes settings or sends a command. Updates arrive by push; the 30 second check is only a fallback. */
const REFRESH_MS=30000;
const AUTO_ROWS=100,AUTO_PAGES=20; /* the selected period is filled automatically in pages of AUTO_ROWS, at most AUTO_PAGES pages (2,000 entries); beyond that "Show older" continues by hand */
const styles=`
.carlog{display:grid;gap:14px}

.carlog-meta{font-size:12px;color:var(--ds-fg2)}
.carlog-status{display:grid;gap:12px;padding:var(--cp-item-p);border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);background:var(--cp-off-bg)}
.carlog-status:empty{display:none}
.cs-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.cs-head h3{margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--ds-fg2)}
.cs-badge{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;font-size:13px;font-weight:600;color:rgb(var(--tone));background:rgba(var(--tone),.12);border:1px solid rgba(var(--tone),.4)}
.cs-badge ha-icon{--mdc-icon-size:18px}
.cs-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.cs-tile{display:grid;justify-items:center;gap:3px;padding:12px 6px;border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);background:var(--cp-off-bg);text-align:center;min-width:0}
.cs-tile ha-icon{--mdc-icon-size:26px;color:rgb(var(--tone))}
.cs-tile strong{font-size:14px;overflow-wrap:anywhere}
.cs-tile small{font-size:11px;color:var(--ds-fg2);overflow-wrap:anywhere}
.carlog-now{display:grid;gap:8px}
.carlog-now:empty{display:none}
.carlog-alert{display:grid;grid-template-columns:28px minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--ds-line);border-left:3px solid rgb(var(--sev));border-radius:12px;background:var(--ds-card)}
.carlog-alert ha-icon{--mdc-icon-size:22px;color:rgb(var(--sev))}
.carlog-alert strong{font-size:13px}
.carlog-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.carlog-tile{display:grid;justify-items:center;gap:3px;padding:10px 2px;border:1px solid var(--ds-line);border-radius:14px;background:var(--ds-card);color:var(--ds-fg);font:inherit;cursor:pointer;min-height:72px;min-width:0}
.carlog-tile ha-icon{--mdc-icon-size:22px;color:rgb(var(--tone))}
.carlog-tile span{font-size:12px;font-weight:600;overflow-wrap:anywhere;text-align:center}
.carlog-tile small{font-size:12px;color:var(--ds-fg2)}
.carlog-tile[aria-pressed=true]{border-color:rgba(var(--tone),.45);background:rgba(var(--tone),.12)}
.carlog-tile:focus-visible,button.tl-card:focus-visible,.carlog-chip:focus-visible,.carlog-more:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
.carlog-range{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.carlog-meta-row{flex-basis:100%;display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px}
/* selected chip: source/companion-shared.css */
.carlog-end{display:flex;align-items:center;justify-content:center;gap:6px;margin:14px 0 0;font-size:12px;color:var(--ds-muted,var(--secondary-text-color))}.carlog-end ha-icon{--mdc-icon-size:16px}
.carlog-more{display:block;margin:18px auto 6px;padding:8px 18px;border:1px solid var(--ds-line);border-radius:999px;background:var(--ds-card);color:var(--ds-fg);font:inherit;cursor:pointer;min-height:36px}
.carlog-dg{border-top:1px solid var(--ds-line)}
.carlog-dg:last-of-type{border-bottom:1px solid var(--ds-line)}
.carlog-day{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:6px 4px;border:0;background:none;color:var(--ds-fg);font:inherit;font-size:13px;font-weight:600;text-align:left;cursor:pointer;box-sizing:border-box}
.carlog-day>span:first-child{flex:1;min-width:0;overflow-wrap:anywhere}
.carlog-day small{font-size:12px;font-weight:400;color:var(--ds-fg2);font-variant-numeric:tabular-nums;white-space:nowrap}
.carlog-day .dg-chev{--mdc-icon-size:18px;color:var(--ds-fg2);transition:transform .18s ease}
.carlog-day[aria-expanded=true] .dg-chev{transform:rotate(180deg)}
.carlog-day.today>span:first-child{color:var(--primary-color)}
.carlog-day:focus-visible{outline:2px solid var(--primary-color);outline-offset:-2px;border-radius:8px}
.carlog-dgb{display:grid;grid-template-rows:0fr;visibility:hidden;transition:grid-template-rows .18s ease,visibility 0s .18s}
.carlog-dgb.open{grid-template-rows:1fr;visibility:visible;transition:grid-template-rows .18s ease}
.carlog-dgb>div{min-height:0;overflow:hidden}
.tl-list{position:relative;display:grid;gap:0;padding:0 2px 8px}
.tl-list::before{content:"";position:absolute;left:15px;top:18px;bottom:22px;width:1px;background:var(--ds-line)}
.tl-item{position:relative;display:grid;grid-template-columns:28px minmax(0,1fr);gap:10px;align-items:start;padding:5px 0}
.tl-node{position:relative;z-index:1;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;color:rgb(var(--tone));background:var(--ds-card);box-shadow:inset 0 0 0 40px rgba(var(--tone),.14)}
.tl-node ha-icon{--mdc-icon-size:16px}
.tl-card{display:grid;gap:1px;padding:3px 0 0;border:0;border-radius:0;background:none;color:var(--ds-fg);font:inherit;text-align:left;width:100%;box-sizing:border-box;min-width:0}
/* a timeline entry never moves when it is pressed or opened; only its details expand downwards */
/* the panel's shared press feedback (:where(button):not(:disabled):active{scale}) outranks a plain class, so it is cancelled explicitly */
button.tl-card,button.tl-card:active,button.tl-card:not(:disabled):active{cursor:pointer;scale:none!important;transform:none!important;transition:none;-webkit-tap-highlight-color:transparent}
.carlog-tile{scale:none;transform:none}
.tl-top{display:flex;align-items:baseline;gap:8px}
.tl-top strong{flex:1;min-width:0}
.tl-top time{font-size:12px;color:var(--ds-fg2);font-variant-numeric:tabular-nums;white-space:nowrap}
.tl-badge{font-size:11px;padding:1px 7px;border-radius:999px;background:var(--ds-soft);color:var(--ds-fg2);white-space:nowrap}
.tl-chev{--mdc-icon-size:16px;align-self:center;color:var(--ds-fg2);transition:transform .15s}
button.tl-card[aria-expanded=true] .tl-chev{transform:rotate(180deg)}
.tl-card strong{font-size:13.5px;font-weight:500;overflow-wrap:anywhere}
.tl-card p{margin:0;font-size:12px;line-height:1.4;color:var(--ds-fg2);overflow-wrap:anywhere}
.tl-item.important .tl-card,.tl-item.critical .tl-card{padding-left:8px;border-left:2px solid rgb(var(--ds-warn))}
.tl-item.critical .tl-card{border-left-color:rgb(var(--ds-bad))}
.tl-item.important .tl-card strong,.tl-item.critical .tl-card strong{font-weight:600}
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
.carlog-note{display:grid;gap:4px;padding:10px 12px;border:1px solid var(--ds-line);border-left:3px solid rgb(var(--ds-info));border-radius:12px;background:var(--ds-soft);font-size:12px;line-height:1.45;color:var(--ds-fg2)}
.carlog-note strong{font-size:13px;color:var(--ds-fg)}

@media(max-width:380px){.cs-tiles{gap:6px}.carlog-tiles{gap:6px}.tl-item{gap:8px}}
@media(prefers-reduced-motion:reduce){.carlog-dgb,.carlog-dgb.open,.carlog-day .dg-chev,.tl-chev{transition:none}}
`;
const TONES={security:'var(--ds-info)',charging:'var(--ds-ok)',others:'var(--ds-warn)',all:'var(--ds-ac,var(--ds-ok))'};
const CATS=[['all','mdi:pulse','All'],['security','mdi:shield-lock-outline','Security'],['charging','mdi:ev-station','Charging'],['others','mdi:alert-outline','Others']];
const ABOUT={security:'Locking and unlocking, doors, trunk, hood and windows, and a warning when the car is left unlocked.',charging:'Cable connected or disconnected, and each charge with its start and end level and duration.',others:'Warning lights, key battery, tyre alarms, lost connection or data, and preconditioning.'};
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
  const intl=(opts,ms)=>{try{return new Intl.DateTimeFormat(locale,{...opts,...(zone?{timeZone:zone}:{})}).format(new Date(ms));}catch(_){return '';}};
  const wrap=(fn,fallback)=>(value,...rest)=>{let out='';try{out=fn?fn(value,...rest)||'':'';}catch(_){out='';}return !out||out==='—'?fallback(value,...rest)||'':out;};
  /* the same names the shared formatter uses, so a caller never asks for a function this object does not have */
  const wdm=wrap(f?.wdm,ms=>intl({weekday:'long',day:'numeric',month:'long'},ms));
  const wdh=wrap(f?.wdh,ms=>intl({weekday:'short',day:'numeric',hour:'2-digit',minute:'2-digit'},ms));
  const out={hm:wrap(f?.hm,(ms,r)=>intl({hour:'2-digit',minute:'2-digit',...(r?{second:'2-digit'}:{})},ms)),
    date:wrap(f?.date,ms=>intl({day:'2-digit',month:'2-digit',year:'numeric'},ms)),
    dm:wrap(f?.dm,ms=>intl({day:'numeric',month:'short'},ms)),wdm,wdh,wd:wdm,dt:wdh};
  formatCache={hass,out};return out;
}
/* One grouped entry's wording, shared by the Car logs timeline and the Control Center preview: the preview must describe the
   same session the same way, so the grouping exists once. Rows of one session (a charge, a preconditioning run, a parking
   session) become one entry. Pure: no DOM, no state. */
export function carLogGroup(rows,{t,format}){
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
    sub=end?[d.kwh?t('+{0} kWh',d.kwh):'',level(startLevel,d.level)].filter(Boolean).join(' · '):[level(null,first.detail?.level),t('in progress')].filter(Boolean).join(' · ');
    badge=end&&d.minutes!=null?span(d.minutes):'';
    when=end?format.hm(first.time*1000)+'–'+format.hm(last.time*1000):format.hm(first.time*1000);
  }else if(isPre){
    head=t('Preconditioning');
    sub=end?[end.detail?.temperature!=null?end.detail.temperature+' °C':'',label(end)].filter(Boolean).join(' · '):t('in progress');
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
let views=0; /* each mounted car log gets its own id prefix, so two views never share an element id */
export async function mountCarLog(panel,stage){
  const t=(...args)=>panel.t(...args);
  const host=document.createElement('div');host.className='carlog';
  host.innerHTML='<style>'+styles+'</style><div class="carlog-status"></div><div class="carlog-now" role="status"></div><div class="carlog-tiles"></div><div class="carlog-range"></div><div class="carlog-body"></div>';
  stage.append(host);
  const q=selector=>host.querySelector(selector);
  let dead=false,busy=false,again=false,timer=null,soon=null,unsub=null,data=null,filter=null,failure='',range='7',all=[],fresh=true,older={more:false,before:null},filling=false,auto=0,gen=0;
  const uid='carlog'+(++views),owner={...panel.selected},open=new Set(),dayOpen=new Map(); /* dayOpen: day key -> expanded, only for days the user toggled; the newest day is open by default */
  const F=()=>panelFormat(panel._hass);
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;};
  const icon=(name,cls)=>{const i=document.createElement('ha-icon');i.setAttribute('icon',name);i.setAttribute('aria-hidden','true');if(cls)i.className=cls;return i;};
  const title=row=>{const m=/^(.*) (opened|closed|cleared)$/.exec(row.title);return m&&row.kind!=='precondition'?t('{0} '+m[2],t(m[1])):t(row.title);};
  const levelText=(a,b)=>(a!=null&&b!=null?Math.round(a)+'% → '+Math.round(b)+'%':b!=null?Math.round(b)+'%':a!=null?Math.round(a)+'%':'');
  const span=minutes=>minutes>=60?t('{0} h {1} min',Math.floor(minutes/60),minutes%60):t('{0} min',minutes);
  const tone=row=>row.sev==='critical'?'var(--ds-bad)':row.sev==='important'?'var(--ds-warn)':(TONES[row.cat]||TONES.security);
  /* In the step lists an open part and a closed part need different colours: opened = amber, closed = blue. */
  const stepTone=row=>{const m=/ (opened|closed)$/.exec(row.title||'');return m?(m[1]==='opened'?'var(--ds-warn)':'var(--ds-info)'):tone(row);};
  const worst=rows=>rows.reduce((m,r)=>RANK[r.sev]>RANK[m]?r.sev:m,'info');
  function detail(row){
    const d=row.detail||{},f=F(),parts=[];
    if(row.kind==='charging_start')parts.push(levelText(null,d.level));
    else if(row.kind==='charging_end'){parts.push(levelText(d.start_level,d.level));if(d.minutes!=null)parts.push(span(d.minutes));}
    else if(row.kind==='locked'&&d.minutes!=null)parts.push(t('after {0} min',d.minutes));
    else if(row.kind==='refuel'){
      const litres=d.litres!=null?new Intl.NumberFormat(panel._hass?.locale?.language||'en',{maximumFractionDigits:1}).format(d.litres):null;
      if(litres)parts.push(d.estimated?t('Approximately {0} L added',litres):t('{0} L added',litres));
      if(d.total!=null){const code=d.currency||panel._hass?.config?.currency||'';try{parts.push(new Intl.NumberFormat(panel._hass?.locale?.language||'en',{style:'currency',currency:code}).format(d.total));}catch(_){parts.push(new Intl.NumberFormat(panel._hass?.locale?.language||'en',{minimumFractionDigits:2,maximumFractionDigits:2}).format(d.total)+(code?' '+code:''));}} /* an unknown or missing currency code is never replaced by another one; the amount keeps the locale format */
      else parts.push(t('Cost pending'));
    }
    else if(row.kind==='left_unlocked'&&d.since)parts.push(t('Unlocked since {0}',f.hm(d.since*1000)));
    else if(row.kind==='precondition'){
      if(d.minutes!=null)parts.push(span(d.minutes));
      if(d.temperature!=null)parts.push(d.temperature+' °C');
      if(d.error)parts.push(String(d.error));
    }
    if(row.origin==='derived')parts.push(t('Worked out by Companion'));
    if(row.late)parts.push(t('Noticed after the connection returned'));
    return parts.filter(Boolean).join(' · ');
  }
  const stamp=row=>(row.poll?'≈ ':'')+F().hm(row.time*1000);
  const pollHint=row=>row.poll?t('The car reports about every {0} min, so this time can be a little late.',Math.max(1,Math.round(row.poll/60))):'';
  /* --- current status card --- */
  function drawStatus(){
    const box=q('.carlog-status');box.replaceChildren();
    const s=data.status;if(!s||(s.locked==null&&!s.doors_total&&!s.windows_total&&s.battery==null))return;
    const calm=s.locked===true&&!s.doors_open&&!s.windows_open&&!s.trunk_open&&!s.hood_open;
    const head=el('div','cs-head');head.append(el('h3',null,t('Current status')));
    if(s.locked!=null){
      const badge=el('span','cs-badge');badge.style.setProperty('--tone',calm?'var(--ds-ok)':'var(--ds-warn)');
      badge.append(icon(calm?'mdi:shield-check-outline':'mdi:shield-alert-outline'),document.createTextNode(calm?t('Secured'):t('Not secured')));head.append(badge);
    }
    const tiles=el('div','cs-tiles');
    const tile=(ic,tn,main,sub)=>{const d=el('div','cs-tile');d.style.setProperty('--tone',tn);d.append(icon(ic),el('strong',null,main),el('small',null,sub));tiles.append(d);};
    if(s.locked!=null||s.doors_total){
      const open=s.doors_open||0,extra=[s.trunk_open?t('Trunk open'):'',s.hood_open?t('Hood open'):''].filter(Boolean);
      tile(s.locked===false?'mdi:lock-open-variant-outline':'mdi:lock-outline',s.locked===false?'var(--ds-warn)':'var(--ds-info)',s.locked==null?t('Unknown'):s.locked?t('Locked'):t('Unlocked'),
        open?t('{0} doors open',open):extra.length?extra.join(' · '):s.doors_total?t('All doors closed'):'');
    }
    if(s.windows_total){
      const open=s.windows_open||0;
      tile('mdi:window-closed-variant',open?'var(--ds-warn)':'var(--ds-info)',open?t('{0} open',open):t('Closed'),t('{0}/{1} windows closed',s.windows_total-open,s.windows_total));
    }
    if(s.battery!=null)tile(s.charging?'mdi:battery-charging':'mdi:battery-high','var(--ds-ok)',Math.round(s.battery)+'%',s.charging?t('Charging'):(s.range!=null?'~'+Math.round(s.range)+' '+(s.range_unit||'km'):''));
    box.append(head,tiles);
  }
  /* --- timeline rows --- */
  function singleItem(row){
    const item=el('div','tl-item '+(row.sev||'info'));
    const n=el('span','tl-node');n.style.setProperty('--tone',tone(row));n.append(icon(row.icon||'mdi:information-outline'));
    const card=el('article','tl-card'),top=el('div','tl-top'),time=el('time',null,stamp(row)),hint=pollHint(row);
    if(hint)time.title=hint;time.dateTime=new Date(row.time*1000).toISOString();top.append(el('strong',null,title(row)),time);
    card.append(top);
    const sub=detail(row);if(sub)card.append(el('p',null,sub));
    item.append(n,card);return item;
  }
  function stepList(rows,session){
    const list=el('ul','tl-steps');list.hidden=!open.has(session);
    for(const r of [...rows].sort((a,b)=>b.time-a.time)){
      const li=document.createElement('li'),body=el('span',null,title(r)),sub=detail(r),dot=el('span','tl-dot');
      li.style.setProperty('--tone',stepTone(r));dot.setAttribute('aria-hidden','true');
      if(sub)body.append(el('small',null,sub));
      const hm=F().hm(r.time*1000,true),time=el('time',null,hm?(r.poll?'≈ ':'')+hm:'');if(hm)time.dateTime=new Date(r.time*1000).toISOString();
      li.append(dot,body,time);list.append(li);
    }
    return list;
  }
  function parkSummary(rows){
    const n=kind=>rows.filter(r=>r.kind===kind).length,parts=[];
    const add=(count,key)=>{if(count)parts.push(t(key,count));};
    add(n('door_closed'),'Doors closed: {0}');add(n('door_open'),'Doors opened: {0}');add(n('window_closed'),'Windows closed: {0}');add(n('window_open'),'Windows opened: {0}');
    for(const k of ['trunk_open','trunk_closed','hood_open','hood_closed']){const r=rows.find(x=>x.kind===k);if(r)parts.push(title(r));}
    const last=[...rows].sort((a,b)=>b.time-a.time).find(r=>r.kind==='locked'||r.kind==='unlocked');
    if(last)parts.push(last.kind==='locked'?t('Doors locked'):t('Doors unlocked'));
    return parts.join(' · ');
  }
  function groupItem(session,rows){
    const g=carLogGroup(rows,{t,format:F()});
    const item=el('div','tl-item '+g.sev);
    const n=el('span','tl-node');n.style.setProperty('--tone',g.tone);n.append(icon(g.icon));
    const card=el('button','tl-card');card.type='button';card.setAttribute('aria-expanded',open.has(session)?'true':'false');
    const top=el('div','tl-top');top.append(el('strong',null,g.head));if(g.badge)top.append(el('span','tl-badge',g.badge));top.append(el('time',null,g.when),icon('mdi:chevron-down','tl-chev'));
    card.append(top);if(g.sub)card.append(el('p',null,g.sub));
    const steps=stepList(rows,session);card.append(steps);
    card.onclick=()=>{const on=!open.has(session);on?open.add(session):open.delete(session);card.setAttribute('aria-expanded',on?'true':'false');steps.hidden=!on;};
    item.append(n,card);return item;
  }
  function draw(){
    const f=F(),now=Date.now(),todayKey=f.date(now),yesterdayKey=f.date(now-86400000),rows=all;
    drawStatus();
    const alerts=q('.carlog-now');alerts.replaceChildren();
    for(const item of data.active||[]){
      const a=el('article','carlog-alert');a.style.setProperty('--sev',SEVC[item.sev]||SEVC.important);
      const when=el('time','carlog-meta',t('since {0}',f.hm(item.since*1000)));
      a.append(icon('mdi:alert-outline'),el('strong',null,t(item.title)),when);alerts.append(a);
    }
    const tiles=q('.carlog-tiles');tiles.replaceChildren();
    const counts=data.counts||{};
    for(const [cat,ic,label] of CATS){
      const count=cat==='all'?(counts.security||0)+(counts.charging||0)+(counts.others||0):counts[cat]||0;
      const pressed=cat==='all'?filter==null:filter===cat;
      const b=el('button','carlog-tile');b.type='button';b.setAttribute('aria-pressed',pressed?'true':'false');b.style.setProperty('--tone',TONES[cat]);
      b.append(icon(ic),el('span',null,t(label)),el('small',null,String(count)));
      b.title=t('{0} events in this range',count);
      b.onclick=()=>{filter=cat==='all'||filter===cat?null:cat;fresh=true;load();};tiles.append(b);
    }
    /* the range choice is the Settings .seg (its sliding pill is snapshotted before the rebuild and applied after); the meta line sits beside it */
    const rangeBox=q('.carlog-range'),snap=window.__DEEPAL_COMPANION_UI?.pillSnap?.(rangeBox),chips=el('div','seg');chips.setAttribute('role','group');
    for(const [value,label] of [['today','Today'],['7','7 days'],['30','30 days']]){
      const b=el('button',null,t(label));b.type='button';b.dataset.k='range';b.classList.toggle('on',range===value);b.setAttribute('aria-pressed',range===value?'true':'false');
      b.onclick=()=>{if(range===value)return;range=value;fresh=true;load();};chips.append(b);
    }
    const meta=el('div','carlog-meta-row');meta.append(el('span','carlog-meta',t('Grouped events')),el('span','carlog-meta',t('Kept for {0} days',data.retention_days)));rangeBox.replaceChildren(chips,meta);
    window.__DEEPAL_COMPANION_UI?.pillApply?.(rangeBox,snap);
    const body=q('.carlog-body');body.replaceChildren();
    if(!data.ready){body.append(el('p','cp-empty',t('The car log is not running. Restart Home Assistant to load the update.')));return;}
    if(filter){
      const note=el('div','carlog-note');note.append(el('strong',null,t(CATS.find(c=>c[0]===filter)[2])),el('span',null,t(ABOUT[filter])));
      const sum=data.summary?.[filter];
      if(filter==='security'&&sum&&sum.locked!=null)note.append(el('span',null,(sum.locked?t('Doors locked now'):t('Doors unlocked now'))+(sum.since?' · '+t('last change {0}',f.hm(sum.since*1000)):'')));
      if(filter==='charging'&&sum&&sum.count)note.append(el('span',null,t('{0} charges · {1} kWh in the last 30 days',sum.count,sum.kwh)));
      if(!rows.length&&data.since)note.append(el('span',null,t('Nothing recorded since {0}. Earlier charges come from the charging archive.',f.dm(data.since*1000))));
      body.append(note);
    }
    if(!rows.length){if(!filter||!data.since)body.append(el('p','cp-empty',t('Nothing in this period. Try a longer one.')));return;}
    const sessions=new Map();
    for(const r of rows)if(r.session){if(!sessions.has(r.session))sessions.set(r.session,[]);sessions.get(r.session).push(r);}
    /* one collapsible group per day, newest first; the count is the day's events in the active filter */
    const done=new Set(),groups=[];let g=null;
    for(const r of rows){
      const key=f.date(r.time*1000);
      if(!g||g.key!==key){g=groups.find(x=>x.key===key);if(!g){g={key,time:r.time,count:0,items:[]};groups.push(g);}}
      g.count++;
      if(r.session&&done.has(r.session))continue;
      if(r.session){done.add(r.session);g.items.push(groupItem(r.session,sessions.get(r.session)));}
      else g.items.push(singleItem(r));
    }
    groups.filter(x=>x.items.length).forEach((x,i)=>{
      const on=dayOpen.has(x.key)?dayOpen.get(x.key):i===0,id=uid+'-d-'+i,wd=f.wdm(x.time*1000);
      const box=el('section','carlog-dg'),h=el('button','carlog-day'+(x.key===todayKey?' today':''));h.type='button';h.setAttribute('aria-expanded',on?'true':'false');h.setAttribute('aria-controls',id);
      const name=x.key===todayKey?t('Today')+' · '+wd:x.key===yesterdayKey?t('Yesterday')+' · '+wd:wd;
      h.append(el('span',null,name),el('small',null,x.count===1?t('1 event'):t('{0} events',x.count)),icon('mdi:chevron-down','dg-chev'));
      const wrap=el('div','carlog-dgb'+(on?' open':'')),inner=el('div'),list=el('div','tl-list');wrap.id=id;if(!on){wrap.inert=true;wrap.setAttribute('aria-hidden','true');}
      list.append(...x.items);inner.append(list);wrap.append(inner);
      /* expanding is local: no request and no redraw */
      h.onclick=()=>{const v=h.getAttribute('aria-expanded')!=='true';dayOpen.set(x.key,v);h.setAttribute('aria-expanded',v?'true':'false');wrap.classList.toggle('open',v);wrap.inert=!v;if(v)wrap.removeAttribute('aria-hidden');else wrap.setAttribute('aria-hidden','true');};
      box.append(h,wrap);body.append(box);
    });
    /* where the list ends: still loading, stopped at the automatic bound, the whole period, or the retention limit */
    const end=el('p','carlog-end');end.setAttribute('role','status');
    if(filling&&data.more)end.append(icon('mdi:progress-clock'),el('span',null,t('Loading older days…')));
    else if(data.more){end.append(icon('mdi:information-outline'),el('span',null,t('Showing the newest {0} events of this period.',rows.length)));}
    else if(range==='30')end.append(icon('mdi:archive-clock-outline'),el('span',null,t('All events kept are shown. Events are kept for {0} days.',data.retention_days)));
    else end.append(icon('mdi:check'),el('span',null,t('All events of this period are shown.')));
    end.dataset.state=filling&&data.more?'loading':data.more?'partial':range==='30'?'retention':'complete';
    body.append(end);
    if(data.more&&!filling){const b=el('button','carlog-more',t('Show older'));b.type='button';b.onclick=()=>{auto=0;fill(true);};body.append(b);}
  }
  const ask=extra=>panel.request('car_log_get',{...(filter?{cat:filter}:{}),range,...extra},owner);
  function fail(error){
    if(dead)return;
    failure=/Unknown Companion operation/i.test(error.message||'')?t('Restart Home Assistant to load the updated Companion backend.'):(window.__DEEPAL_COMPANION_UI.tError(error.message)||String(error));
    if(!data){const body=q('.carlog-body');body.replaceChildren();const again=el('button','carlog-more',t('Try again'));again.type='button';again.onclick=()=>{fresh=true;load();};body.append(el('p','cp-empty',failure),again);}
  }
  async function load(){
    if(dead)return;if(busy){again=true;return;}busy=true;
    try{
      const reset=fresh;if(reset){gen++;auto=0;}
      const res=await ask({limit:AUTO_ROWS});
      if(reset&&fresh)fresh=false;
      /* Only the newest page is asked again; older pages already shown stay in place, so a refresh never refetches them. */
      const rows=res.rows||[],low=rows.length?Math.min(...rows.map(r=>r.time)):null;
      const kept=low==null||reset?[]:all.filter(r=>r.time<low);
      if(!kept.length)older={more:!!res.more,before:res.next_before??null};
      const seen=new Set(rows.map(r=>r.id));
      all=[...rows,...kept.filter(r=>!seen.has(r.id))];
      failure='';data={...res,more:older.more};if(!dead)draw();
      if(reset&&older.more)queueMicrotask(()=>fill(false));
    }catch(error){fail(error);}
    finally{busy=false;if(!dead&&again){again=false;schedule();}}
  }
  /* Bounded automatic loading: after a fresh load the older pages of the selected period follow one by one until the
     period is complete or the bound is reached. A new range or filter (gen) stops a fill that is still running. */
  async function fill(manual){
    if(filling)return;filling=true;const mine=gen;
    try{while(!dead&&mine===gen&&older.more&&older.before!=null&&auto<AUTO_PAGES){auto++;if(!await more(mine))break;}}
    finally{filling=false;if(!dead&&mine===gen&&data)draw();}
  }
  async function more(mine=gen){
    if(dead||busy||!older.more||older.before==null)return false;busy=true;
    try{
      const res=await ask({limit:AUTO_ROWS,before:older.before});if(mine!==gen)return false;const seen=new Set(all.map(r=>r.id));
      all=all.concat((res.rows||[]).filter(r=>!seen.has(r.id)));
      older={more:!!res.more,before:res.next_before??null};data={...data,more:older.more};if(!dead)draw();return true;
    }catch(error){fail(error);return false;}
    finally{busy=false;if(!dead&&again){again=false;schedule();}}
  }
  function schedule(){clearTimeout(soon);soon=setTimeout(load,300);}
  try{
    const stop=await panel._hass.connection.subscribeMessage(message=>{if(!message.vehicle_id||message.vehicle_id===owner.vehicle_id)schedule();},{type:'deepal_companion/subscribe_car_log'});
    if(dead)stop();else unsub=stop;
  }catch(_){/* older backend: the 30 second check still keeps the page current */}
  await load();
  if(!dead)timer=setInterval(()=>{if(!document.hidden)load();},REFRESH_MS);
  return {busy:false,dirty:false,flush:async()=>{},destroy(){dead=true;clearInterval(timer);clearTimeout(soon);try{unsub?.();}catch(_){}unsub=null;host.remove();}};
}
