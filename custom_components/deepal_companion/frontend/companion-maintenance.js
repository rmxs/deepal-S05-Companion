/* Maintenance workspace: one module for the Classic panel page and the Control Center sheet.
   Three destinations (Overview, Service history, Setup) and focused editors (Record Service, one maintenance item) that
   replace the destination in the same workspace: no stacked dialogs, one scroll container (the page or the sheet).
   Every figure is calculated by the backend (maintenance.py); this module only shows it and sends the existing operations
   (maintenance_get, maintenance_patch, maintenance_record_save, maintenance_record_remove). Reminders are delivered by the
   shared notification settings, so this workspace only links to them. */
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STATUS_TONE={ok:'ok',due_soon:'warn',due:'warn',overdue:'bad',setup_required:'off',unavailable:'off',disabled:'off'};
const STATUS_NAME={ok:'On track',due_soon:'Due soon',due:'Due',overdue:'Overdue',setup_required:'Setup required',unavailable:'Unavailable',disabled:'Disabled'};
const ACTION_NAME={inspected:'Inspected',adjusted:'Adjusted',replaced:'Replaced',cleaned:'Cleaned',serviced:'Serviced'};
const KIND_NAME={inspection:'Inspection',adjustment:'Adjustment',replacement:'Replacement',recommended_replacement:'Recommended replacement',cleaning:'Cleaning',service:'Service'};
const KIND_SHORT={...KIND_NAME,recommended_replacement:'Recommended change'}; /* on the narrow rows */
const KIND_ACTION={inspection:'inspected',adjustment:'adjusted',replacement:'replaced',recommended_replacement:'replaced',cleaning:'cleaned',service:'serviced'};
const CAT_ICON={general:'mdi:car-wrench',engine:'mdi:engine-outline',drivetrain:'mdi:car-electric-outline',high_voltage:'mdi:lightning-bolt-outline',brakes_wheels:'mdi:car-brake-abs',chassis:'mdi:steering',electrical:'mdi:car-battery',climate:'mdi:air-conditioner',cooling:'mdi:coolant-temperature'};
const has=n=>n!==null&&n!==undefined;
const RANK={disabled:0,setup_required:0,unavailable:0,ok:1,due_soon:2,due:3,overdue:4};
/* the trailing space gives this tab its own short translation */
const TABS=[['overview','Overview '],['schedule','Schedule'],['history','History'],['setup','Setup']];
/* item icons for the schedule and Record Service lists; anything not listed uses its category icon */
const ITEM_ICON={general_service:'mdi:car-wrench',engine_oil:'mdi:oil',engine_oil_filter:'mdi:filter-outline',engine_air_filter:'mdi:air-filter',spark_plugs:'mdi:flash-outline',engine_thermostat:'mdi:thermometer',fuel_system:'mdi:gas-station-outline',carbon_canister:'mdi:filter-variant',hv_battery:'mdi:car-battery',battery_insulation:'mdi:shield-outline',battery_cell_voltage:'mdi:sine-wave',hv_wiring:'mdi:cable-data',brake_fluid:'mdi:water-outline',brake_pads_discs:'mdi:car-brake-alert',brake_lines:'mdi:pipe',tyres:'mdi:tire',wheels_nuts:'mdi:nut',steering_system:'mdi:steering',handbrake:'mdi:car-brake-parking',electrical_lighting:'mdi:car-light-high',cabin_filter:'mdi:air-filter',ac_system:'mdi:snowflake',coolant:'mdi:coolant-temperature'};

const styles=`
.mt{container:mt/inline-size;display:block;width:100%;max-width:1180px;margin:0 auto;color:var(--primary-text-color);font-size:14px;line-height:1.4}
.mt *{box-sizing:border-box}
.mt :is(label,p,h2,h3,h4){margin:0}.mt label{color:var(--primary-text-color)}
.mt ha-icon{--mdc-icon-size:20px;flex:none}
.mt button{-webkit-tap-highlight-color:transparent}
.mt section,.mt .ed,.mt [data-baseline]{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}
.mt :is(.mt-top,.mt-say){margin-bottom:14px}
.mt .msg:empty{display:none}
.mt .all{display:flex;flex-wrap:wrap;gap:10px}.mt .all .dk-pill{flex:1 1 150px;max-width:none;min-height:44px}
.mt .dk-lab ha-icon{--mdc-icon-size:17px;color:color-mix(in srgb,rgb(var(--pc-service)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.mt .dk-lab>span:first-child{display:inline-flex;align-items:center;gap:7px;min-width:0}
.mt .off .dk-x{color:var(--cp-muted-text,var(--secondary-text-color));font-weight:500}.mt .off .dk-g{background:var(--cp-off-bg);color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .dk-row>:is(.mv-chip,.dk-v)+.dk-chev{margin-inline-start:-6px}
/* history */
.mt .rec>summary{list-style:none}.mt .rec>summary::-webkit-details-marker{display:none}
.mt .pills{display:flex;flex-wrap:wrap;gap:6px}.mt .pills .dk-chip i{font-style:normal;font-weight:500;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .rec .dk-two{max-width:360px}.mt .rec .dk-pill{max-width:none;min-height:44px}
/* fields inside the kit's rows and tiles */
.mt .num{cursor:text}.mt .num>span{display:flex;align-items:baseline;gap:6px;margin-top:3px}.mt .num>span>i{flex:none;font-style:normal;font-size:13px;font-weight:600;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .num input{flex:1;width:100%;min-width:0;min-height:30px;margin:0;padding:0;border:0;border-radius:0;background:none;color:var(--primary-text-color);font:inherit;font-size:20px;font-weight:700;letter-spacing:-.01em;-moz-appearance:textfield;appearance:textfield}.mt .num input:focus{outline:0;box-shadow:none}.mt .num:focus-within{border-color:var(--cp-accent)}
.mt :is(.num input,.dk-in)::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}.mt .dk-in{-moz-appearance:textfield;appearance:textfield}.mt .num input::placeholder{color:var(--cp-muted-text,var(--secondary-text-color));opacity:1}
.mt .dk-time>input{color-scheme:var(--deepal-scheme,light dark)}
.mt .dk-tile:has([aria-invalid=true]){border-color:rgb(var(--ds-bad,248,113,113))}.mt .dk-in[aria-invalid=true]{border-color:rgb(var(--ds-bad,248,113,113))}
.mt .unit{flex:none;margin-inline-start:-8px;font-size:13px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .notes{display:grid;gap:4px;padding:11px 14px}.mt .notes small{font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .notes textarea{display:block;width:100%;min-height:52px;margin:0;padding:0;border:0;border-radius:0;background:none;color:var(--primary-text-color);font:inherit;font-size:16px;line-height:1.4;resize:vertical}.mt .notes textarea:focus{outline:0;box-shadow:none}.mt .notes:focus-within{box-shadow:inset 0 0 0 1px var(--cp-accent);border-radius:0 0 15px 15px}
/* reminders */
.mt .lead{display:grid;gap:12px;padding:12px 14px 14px}.mt .lead .dk-chips,.mt .phones{justify-content:flex-start;gap:10px}.mt .lead .dk-chips:empty{display:none}.mt .lead .dk-chip{min-height:34px}.mt .lead .dk-chip .dk-ic{width:14px;height:14px;margin-inline-end:-2px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .mtr-add{display:flex;align-items:center;gap:8px}.mt .mtr-add input{flex:none;width:112px;min-height:44px;margin:0;padding:4px 12px;border:1px solid var(--cp-off-line);border-radius:12px;background:var(--cp-off-bg);color:var(--primary-text-color);font:inherit;font-size:16px;font-weight:600}.mt .mtr-add input:focus{outline:0;border-color:var(--cp-accent)}.mt .mtr-add .dk-pill{min-height:44px}.mt .mtr-add .dk-ic{width:17px;height:17px}
.mt .phones .dk-chip{min-height:38px;padding:5px 14px}.mt .phones .dk-chip:not([data-tone]){color:var(--cp-muted-text,var(--secondary-text-color))}
.mt button.dk-chip:disabled{opacity:.5;cursor:default}
/* the checklist of a service */
.mt .cat{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:8px;min-height:34px;padding:7px 14px;font-size:12px;font-weight:650;color:var(--cp-muted-text,var(--secondary-text-color));background:color-mix(in srgb,var(--mt-bg,var(--card-background-color)) 94%,var(--primary-text-color))}.mt .cat ha-icon{--mdc-icon-size:16px;color:color-mix(in srgb,rgb(var(--pc-service)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .ilist{overflow:auto;overscroll-behavior:auto}
.mt .pick{display:flex;align-items:center;min-height:52px;padding:0 14px 0 0}.mt .pick label{display:flex;align-items:center;gap:12px;flex:1;min-width:0;min-height:52px;padding:6px 10px 6px 14px;cursor:pointer}
.mt .pick input[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:24px;height:24px;margin:0;border:2px solid var(--cp-muted-text,var(--secondary-text-color));border-radius:8px;background:transparent;cursor:pointer}
.mt .pick input[type=checkbox]:checked{border-color:var(--cp-accent);background:var(--cp-accent)}.mt .pick input[type=checkbox]:checked::after{content:'';position:absolute;left:6px;top:2px;width:5px;height:10px;border:solid var(--cp-ink);border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}.mt .pick input[type=checkbox]:disabled{opacity:.5;cursor:default}
.mt .pick .nm{flex:1;min-width:0;font-size:14px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}.mt .pick:not(.on) .nm{font-weight:500}
.mt .pick .do{position:relative;flex:none;display:inline-flex;align-items:center;justify-content:flex-end;gap:3px;max-width:42%;min-height:44px;font-size:13px;font-weight:600;text-align:end;color:var(--cp-muted-text,var(--secondary-text-color))}.mt .pick.on .do{color:var(--primary-text-color)}
.mt .pick .do select{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;padding:0;border:0;opacity:0;font:inherit;font-size:16px;cursor:pointer;-webkit-appearance:none;appearance:none}.mt .pick .do:has(select:focus-visible){outline:2px solid var(--cp-accent);outline-offset:2px;border-radius:8px}.mt .pick .do .dk-chev{width:17px;height:17px}
/* focused editors: the header of the window is used in the Control Center; alone, the editor draws its own */
.mt .ed:focus{outline:0}.mt .ed-head{display:flex;align-items:center;gap:12px}.mt .ed-head>div{flex:1;min-width:0}.mt .ed-head h2{font-size:18px;font-weight:750;overflow-wrap:anywhere}
.mt .ed-foot{position:sticky;bottom:0;z-index:2;display:grid;gap:10px;padding:12px 0 calc(12px + max(env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px)));background:var(--mt-bg,var(--card-background-color));border-top:1px solid var(--cp-off-line);box-shadow:0 48px 0 var(--mt-bg,var(--card-background-color))}
.mt .ed-foot .acts{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:10px}
.mt .msg{font-size:13px;line-height:1.45;color:color-mix(in srgb,rgb(var(--ds-bad,248,113,113)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
@container mt (min-width:560px){.mt .ilist{max-height:380px}.mt .ed-foot .acts{grid-template-columns:150px 230px;justify-content:end}}
@container mt (min-width:780px){
 .mt :is(.wide,.ov){grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 18px;align-items:start}.mt .ov>:is([data-timeline],[data-hero].mv-empty){grid-column:1/-1}.mt .ov>.mv-empty{max-width:520px;width:100%;margin:0 auto}.mt .ov>.mv-empty~[data-side]{grid-column:1/-1}
}
@media (prefers-reduced-motion:reduce){.mt *{transition:none!important}}
`;

export async function mountMaintenance(panel,stage,options={}){
  /* The car's units: the unit the backend counted with, before the first answer the odometer's. Deadlines, services and
     intervals are stored in km; on a car that counts miles they are shown and typed in whole miles. */
  const carUnits=()=>window.__DEEPAL_COMPANION_UI.carUnits(panel._hass,panel.config);
  let U=carUnits();
  const t=(...args)=>U.miles?U.t(...args):panel.t(...args);
  const far=n=>U.miles&&typeof n==='number'?Math.round(n*U.k):n; /* km -> shown */
  const farNow=()=>U.miles?Math.floor(data.mileage*U.k+1e-3):Math.floor(data.mileage); /* the odometer never rounds up */
  /* shown -> km; a figure that was not changed keeps the exact km it came from, and a text that is no whole number goes as typed */
  const near=(value,was)=>!U.miles||value===''||value==null||!Number.isInteger(Number(value))?value:typeof was==='number'&&far(was)===Number(value)?was:Math.round(Number(value)/U.k);
  const adopt=fresh=>{data=fresh;U=fresh?.unit?window.__DEEPAL_COMPANION_UI.units(panel._hass,fresh.unit):carUnits();};
  const host=document.createElement('div');host.className='mt';host.innerHTML='<style>'+window.__DEEPAL_COMPANION_UI.maintenance.css()+styles+'</style><div class="mt-root"></div>';stage.append(host);
  const root=host.querySelector('.mt-root'),owner={...panel.selected},admin=!!panel._hass?.user?.is_admin,embedded=!!options.embedded;
  let dead=false,data=null,busy=false,again=false,unsub=null,timer=null,note='',flash='',historyExtra=[],generation=0,lastSig=null,coalesce=null;
  let view=['overview','schedule','history','setup'].includes(options.view)?options.view:'overview',editor=null,back='overview';
  let draft=null; /* the vehicle baseline as it is typed, until it is saved or left */
  /* Regional presentation comes from the effective Home Assistant settings (date format, number format, currency). */
  const ui=window.__DEEPAL_COMPANION_UI,K=ui.kit,line=ui.maintenance,localeOf=()=>ui?.numberLocale?ui.numberLocale(panel._hass):panel._hass?.locale?.language||undefined;
  let nf=null,nfKey=null;
  const nfNow=()=>{const key=String(localeOf()??'');if(key!==nfKey){nfKey=key;nf=new Intl.NumberFormat(key||undefined,{maximumFractionDigits:1});}return nf;};
  const num=n=>has(n)?nfNow().format(n):'–',km=n=>has(n)?t('{0} km',nfNow().format(far(n))):'–';
  const kmNow=()=>U.miles?t('{0} km',nfNow().format(farNow())):km(data.mileage);
  const days=n=>!has(n)?'–':t(Math.abs(n)===1?'{0} day':'{0} days',nfNow().format(n));
  const count=n=>t(n===1?'{0} item':'{0} items',nfNow().format(n));
  /* A service date is a calendar day: it never shifts through a time zone, and follows the Home Assistant date format. */
  const date=iso=>{if(!iso)return '–';const shown=ui?.dateOnly?ui.dateOnly(iso,panel._hass):'';return shown||'–';};
  const money=(value,currency)=>has(value)?(ui?.money?ui.money(panel._hass,value,currency,2):'')||(nfNow().format(value)+' '+(currency||'')):'';
  const icon=name=>'<ha-icon icon="'+escape(name)+'" aria-hidden="true"></ha-icon>';
  const chip=status=>'<span class="mv-chip" data-tone="'+(STATUS_TONE[status]||'off')+'">'+escape(t(STATUS_NAME[status]||status))+'</span>';
  const link=(text,attrs)=>'<button type="button" class="dk-lk" data-accent'+K.attrs(attrs)+'>'+escape(text)+'</button>';
  const say=(text,tone,role)=>text?'<div class="mt-say">'+K.box(text,{icon:icon(tone==='ok'?'mdi:check-circle-outline':'mdi:alert-circle-outline'),tone,attrs:{role}})+'</div>':'';
  /* a date in the Home Assistant format with the native field over it, and a whole number in a tile; both keep the plain machine value */
  const day=({label,name,value,attrs={},off=false})=>K.time({type:'date',icon:icon('mdi:calendar-month-outline'),label,name,text:value?date(value):t('Choose'),value:value||'',disabled:off,attrs:{max:data.today,...attrs}});
  const distance=({label,name,value,attrs={},off=false})=>'<label class="dk-tile num"><small>'+icon('mdi:speedometer')+escape(label)+'</small><span><input'+K.attrs({type:'number',inputmode:'numeric',min:0,step:1,value:String(value??''),placeholder:'\u2013',disabled:off,'aria-label':name||null,...attrs})+'><i>'+U.d+'</i></span></label>';
  const field=(label,sub,attrs,unit='')=>'<label class="dk-row"><span class="dk-x">'+escape(label)+(sub?'<small>'+escape(sub)+'</small>':'')+'</span><input class="dk-in"'+K.attrs(attrs)+'>'+(unit?'<span class="unit">'+escape(unit)+'</span>':'')+'</label>';
  const opt=(value,label,sel)=>'<option value="'+escape(value)+'"'+(sel?' selected':'')+'>'+escape(label)+'</option>';
  const dis=admin?'':' disabled';
  const numOrNull=v=>v===''||v==null?null:Number(v);
  const itemOf=id=>(data.items||[]).find(i=>i.id===id);
  const names=()=>({...(data.item_names||{}),...Object.fromEntries((data.items||[]).map(i=>[i.id,i.name]))});
  const intervalText=item=>[has(item.interval_months)?t('{0} months',item.interval_months):'',!item.time_only&&has(item.interval_km)?km(item.interval_km):''].filter(Boolean).map(text=>text.replaceAll(' ','\u00a0')).join(' · ')||'–'; /* a number never leaves its unit alone on the next line */
  const kinds=(x,name=KIND_NAME)=>(x.kinds||[]).map(k=>t(name[k]||k)).join(' · ');
  /* the shared Service Timeline (source/companion-info-tiles.js): the same markup as the vehicle card's Maintenance sheet */
  const GLYPH={alert:'mdi:alert-circle-outline',chevron:'mdi:chevron-right',wrench:'mdi:wrench-outline'};
  const look={t,num,get U(){return U;},date:iso=>ui.dateOnly(iso,panel._hass,true)||date(iso),pick:true,icon:(name,cls)=>icon(GLYPH[name]).replace('<ha-icon','<ha-icon class="'+(cls||'')+'"'),itemIcon:id=>icon(itemIcon(id))};
  const opened=new Map(); /* what the reader opened or closed in the timeline, kept while this workspace is open */

  async function call(op,payload){
    busy=true;note='';const mine=++generation;
    try{const fresh=await panel.request(op,payload||{},owner);if(!dead&&mine===generation){generation++;adopt(fresh);}return true;}
    catch(error){if(!dead&&mine===generation)note=String(error?.message||error||t('The request could not be completed'));return false;}
    finally{busy=false;}
  }
  async function load(){
    if(busy){again=true;return;}busy=true;
    const mine=++generation;
    try{const fresh=await panel.request('maintenance_get',{},owner);if(!dead&&mine===generation){adopt(fresh);note='';}}
    catch(error){if(!dead&&mine===generation)note=String(error?.message||error);}
    finally{busy=false;if(!dead&&mine===generation)draw();}
    if(!dead&&again&&!busy){again=false;load();}
  }

  /* ----- destinations ----- */
  function overview(){
    if(!data.enabled)return K.list([K.row({icon:icon('mdi:wrench-outline'),tone:'service',title:t('Maintenance is disabled'),sub:t('Turn maintenance on in Setup to follow service deadlines.')})])+K.go(t('Open setup'),{attrs:{'data-tab':'setup'}});
    const s=data.summary||{},ready=s.item&&s.status!=='setup_required',record=admin?K.go(t('Record Service'),{icon:K.sign('plus'),attrs:{'data-act':'record'}}):'';
    const hero=ready?line.summary(s,look):line.empty(s,look,{record,fresh:K.go(t('It is new, none has been done'),{quiet:true,attrs:{'data-act':'fresh'}}),list:K.go(t('Open the schedule'),{attrs:{'data-act':'schedule'}}),note:admin?'':t('Only an administrator can change maintenance.')});
    const last=(data.history||[])[0];
    const rows=K.list([K.row({tag:'button',icon:icon('mdi:history'),tone:'service',title:t('Last service'),sub:last?[date(last.date),has(last.km)?km(last.km):'',count((last.items||[]).length),has(last.cost)?money(last.cost,last.currency||data.currency):''].filter(Boolean).join(' \u00b7 '):t('Not recorded yet'),end:K.chev(),attrs:{'data-act':'history','data-recent':true}}),
      K.row({icon:icon('mdi:speedometer'),tone:'service',title:t('Mileage now'),sub:has(data.mileage)?'':t('Mileage unavailable'),end:has(data.mileage)?K.value(kmNow(),{strong:true}):'',attrs:{'data-mileage':true}})]);
    return `<div class="dk ov">${hero}${ready||last?`<div class="dk" data-side>${rows}${ready?record:''}</div>`:''}${timeline()}</div>`;
  }
  const itemIcon=id=>ITEM_ICON[id]||CAT_ICON[itemOf(id)?.category]||'mdi:wrench-outline';
  /* the service groups as the backend made them; items without a deadline are found in the schedule */
  function timeline(){
    const groups=data.groups;
    if(groups&&!groups.some(g=>g.key!=='setup'))return '';
    return `<section data-timeline>${K.label(t('Service timeline'))}${groups===undefined?K.note(t('Restart Home Assistant to load the updated Companion backend.')):line.groups(groups,data.items,look,opened)}</section>`;
  }
  /* Schedule: which items are followed and how often. Deadlines live in the timeline, so a row only shows a status that needs attention. */
  const taskRow=item=>K.row({tag:'button',cls:'task'+(item.enabled?'':' off'),icon:icon(itemIcon(item.id)),tone:'service',title:t(item.name),sub:kinds(item,KIND_SHORT)+' \u00b7 '+intervalText(item),end:(!item.enabled?K.value(t('Off')):item.status==='ok'?'':chip(item.status))+K.chev(),attrs:{'data-item':item.id}});
  const byCategory=list=>{const order=(data.categories||[]).map(c=>c.id);const groups=new Map();for(const x of list){const cat=itemOf(x.id)?.category||'general';if(!groups.has(cat))groups.set(cat,[]);groups.get(cat).push(x);}return [...groups.entries()].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]));};
  const catName=id=>t((data.categories||[]).find(c=>c.id===id)?.name||id);
  function scheduleView(){
    const all=data.items||[];
    if(!all.length)return K.list([K.row({icon:icon('mdi:clipboard-text-clock-outline'),tone:'service',title:t('Nothing is scheduled yet.')})]);
    const sorted=list=>[...list].sort((a,b)=>(b.enabled-a.enabled)||((RANK[b.status]??0)-(RANK[a.status]??0)));
    const on=all.filter(i=>i.enabled).length;
    return `<div class="dk" data-items>${K.label(t('Maintenance schedule'),'<span>'+escape(t('{0} of {1} enabled',nfNow().format(on),nfNow().format(all.length)))+'</span>')}
      ${admin?`<div class="all">${on<all.length?K.pill(t('Enable all'),{attrs:{'data-act':'all-on'}}):''}${on?K.pill(t('Disable all'),{attrs:{'data-act':'all-off'}}):''}</div>`:''}
      ${byCategory(all).map(([cat,list])=>`<div class="dk grp" data-cat="${escape(cat)}"><div class="dk-lab"><span>${icon(CAT_ICON[cat]||'mdi:wrench-outline')}${escape(catName(cat))}</span></div>${K.list(sorted(list).map(taskRow))}</div>`).join('')}</div>`;
  }
  function historyView(){
    const rows=[...data.history,...historyExtra.filter(x=>!data.history.some(h=>h.id===x.id))],nm=names();
    const add=admin&&data.enabled?K.add(t('Record Service'),{'data-act':'record'}):'';
    if(!rows.length)return K.list([K.row({icon:icon('mdi:history'),tone:'service',title:t('No service recorded yet.'),sub:t('Recorded services restart the deadlines of the items they cover.')})])+add;
    const list=rows.map(r=>{const items=r.items||[],shown=items.slice(0,3).map(x=>t(nm[x.id]||x.id)),more=items.length>3?' +'+(items.length-3):'';
      return `<details class="rec" data-rec="${escape(r.id)}">${K.row({tag:'summary',icon:icon('mdi:wrench-check-outline'),tone:'service',title:date(r.date)+(has(r.km)?' \u00b7 '+km(r.km):''),sub:shown.join(', ')+more,end:K.value(has(r.cost)?money(r.cost,r.currency||data.currency):count(items.length),{strong:has(r.cost)})+K.chev(true)})}
        <div class="dk-fold"><div class="pills">${items.map(x=>`<span class="dk-chip"><span>${escape(t(nm[x.id]||x.id))} <i>${escape(t(ACTION_NAME[x.action]||x.action))}</i></span></span>`).join('')}</div>
        ${r.workshop?K.note(t('Workshop')+': '+r.workshop):''}${r.notes?K.note(r.notes):''}
        ${admin?`<div class="dk-two">${K.pill(t('Edit'),{icon:icon('mdi:pencil-outline'),attrs:{'data-act':'hist-edit','data-id':r.id}})}${K.pill(t('Delete'),{tone:'bad',icon:icon('mdi:delete-outline'),attrs:{'data-act':'hist-delete','data-id':r.id}})}</div>`:''}</div></details>`;});
    if(data.history_total>data.history_offset+data.history.length+historyExtra.length)list.push(`<button type="button" class="dk-more" data-act="hist-more">${escape(t('Show older'))}</button>`);
    return K.label(t('Service history'),data.history_total?'<span>'+escape(t(data.history_total===1?'{0} record':'{0} records',nfNow().format(data.history_total)))+'</span>':'')+K.list(list)+add;
  }
  /* The vehicle baseline: what is saved, or what is being typed. A refresh or a refused save never throws a draft away; leaving the tab does. */
  const baseline=()=>{const init=data.config.initial||{};return draft||{mode:init.mode||'',date:init.date||'',km:init.km??'',driving:data.config.driving==='severe'?'severe':'normal',completed:[...(init.completed||[])]};};
  function setupView(){
    const f=baseline(),served=f.mode==='serviced',off=!admin,all=data.items||[];
    const general=K.list([K.row({icon:icon('mdi:wrench-outline'),tone:'service',title:t('Maintenance enabled'),sub:data.vehicle.name+' \u00b7 '+(data.vehicle.powertrain==='phev'?'PHEV':'BEV'),end:K.toggle(t('Maintenance enabled'),!!data.enabled,{disabled:off,attrs:{'data-act':'master'}})}),
      K.row({tag:'button',icon:icon('mdi:format-list-checks'),tone:'service',title:t('Maintenance schedule'),sub:t('{0} of {1} enabled',all.filter(i=>i.enabled).length,all.length),end:K.chev(),attrs:{'data-act':'schedule'}})])
      +(data.vehicle.powertrain==='bev'?K.note(t('Drivetrain')+': '+(data.awd?t('Four-wheel drive (AWD)'):t('Two-wheel drive'))+'. '+t('The drivetrain is set in Card & appearance, Vehicle.')):'');
    const base=`<div data-baseline>${K.label(t('Vehicle baseline'))}${K.list([
      K.pick({icon:icon('mdi:car-info'),tone:'service',title:t('Vehicle history'),options:[['',t('Not set')],['new',t('New vehicle, no previous service')],['serviced',t('Vehicle with previous service')]],value:f.mode,shown:f.mode==='new'?t('New vehicle'):served?t('Serviced before'):t('Not set'),attrs:{'data-s':'mode'},disabled:off}),
      K.pick({icon:icon('mdi:road-variant'),tone:'service',title:t('Driving conditions'),options:[['normal',t('Normal')],...(data.severe_available===false?[]:[['severe',t('Severe')]])],value:f.driving,attrs:{'data-s':'driving'},disabled:off})])}
      ${f.mode?`${K.label(served?t('Last service'):t('Purchase or delivery'))}<div class="dk-two">${day({label:t('Date'),name:served?t('Last service date'):t('Purchase or delivery date'),value:f.date,attrs:{'data-s':'date'},off})}${distance({label:t('Mileage'),name:served?t('Mileage at last service'):t('Mileage at delivery'),value:far(f.km),attrs:{'data-s':'km'},off})}</div>
      ${admin&&has(data.mileage)?`<div class="dk-lab"><span>${escape(t('Mileage now')+': '+kmNow())}</span>${link(t('Use'),{'data-act':'use-km','aria-label':t('Use current mileage')})}</div>`:''}`:''}
      ${served?K.label(t('Maintenance items actually completed'))+`<div class="dk-list ilist">${all.map(i=>`<div class="pick${f.completed.includes(i.id)?' on':''}"><label><input type="checkbox" data-done="${escape(i.id)}"${f.completed.includes(i.id)?' checked':''}${dis}><span class="nm">${escape(t(i.name))}</span></label></div>`).join('')}</div>`:''}
      ${data.severe_available===false?K.note(t('Severe driving conditions are only part of the PHEV manual, so a BEV keeps the normal intervals.')):''}
      ${admin?'<p class="msg" data-err role="alert"></p>'+K.go(t('Save'),{quiet:!draft,attrs:{'data-act':'setup-save'}}):''}</div>`;
    return `<div class="dk wide"><div class="dk">${general}${base}</div>${remindersCard()}</div>`;
  }
  /* Maintenance reminders (days and kilometres ahead, what to send, phones): the backend owns the values (maintenance_get /
     maintenance_patch {notify}); every change is saved at once through the same call() the rest of this workspace uses. */
  const LEAD={days:{high:365,start:7,label:'Days before',hint:'Remind me when this many days are left',unit:'{0} days'},km:{high:50000,start:250,label:'Kilometres before',hint:'Remind me when this many kilometres are left',unit:'{0} km'}},MAX_LEADS=6;
  const leadKm=(kind,n)=>kind==='km'?far(n):n;
  function remindersCard(){
    const n=data.config.notify||{},off=!admin,devices=data.devices||[];
    const lead=kind=>{const L=LEAD[kind],vals=n[kind]||[];return `<div class="lead" data-mt-lead="${kind}"><span class="dk-x">${escape(t(L.label))}<small>${escape(t(L.hint))}</small></span><div class="dk-chips dk-wrap" data-mt-list="${kind}">${vals.map(v=>{const text=t(L.unit,nfNow().format(leadKm(kind,v)));return `<button type="button" class="dk-chip mtr-chip" data-mt-remove="${kind}" data-value="${v}" aria-label="${escape(t('Remove')+' '+text)}"${dis}><span>${escape(text)}</span>${off?'':K.sign('close')}</button>`;}).join('')}</div>${off?'':`<div class="mtr-add"><input type="number" inputmode="numeric" min="1" max="${leadKm(kind,L.high)}" step="1" value="${kind==='km'&&U.miles?150:L.start}" data-mt-new="${kind}" aria-label="${escape(t('New reminder')+': '+t(L.label))}">${K.pill(t('Add'),{icon:K.sign('plus'),attrs:{'data-mt-add':kind}})}</div>`}</div>`;};
    const sw=(key,label,sub,ic)=>K.row({icon:ic?icon(ic):'',tone:'service',title:t(label),sub:t(sub),end:K.toggle(t(label),!!n[key],{disabled:off,attrs:{'data-mt-switch':key}})});
    const known=new Set(devices.map(d=>d.svc)),phones=[...devices.map(d=>[d.svc,d.name||d.svc]),...(n.devices||[]).filter(svc=>!known.has(svc)).map(svc=>[svc,svc+' \u00b7 '+t('Unavailable')])],sends=svc=>(n.devices||[]).includes(svc);
    return `<div class="dk" data-mt-reminders>${K.label(t('Reminders'))}${K.list([sw('enabled','Maintenance reminders','Reminders for service dates and mileage','mdi:bell-outline'),lead('days'),lead('km')])}${data.enabled===false?K.note(t('Maintenance is switched off on the Maintenance page, so no reminders are sent.')):''}
      ${K.label(t('What to send'))}${K.list([sw('due','When service is due','The day the date or mileage is reached'),sw('overdue','When service is overdue','After the date or mileage has passed'),sw('complete','When a service is recorded','A short confirmation that it was saved')])}
      ${K.label(t('Phones'))}${phones.length?`<div class="dk-chips dk-wrap phones" data-mt-devices>${phones.map(([svc,name])=>K.chip(name,{tag:'button',strong:sends(svc),tone:sends(svc)?'ok':'',attrs:{'data-mt-device':svc,'aria-pressed':String(sends(svc)),disabled:off}})).join('')}</div>`:''}${phones.some(([svc])=>sends(svc))?'':K.note(t('Nothing selected: the phones of your enabled notifications are used.'))}
      ${K.list([K.row({tag:'button',icon:icon('mdi:cog-outline'),tone:'neutral',title:t('Notification settings'),end:K.chev(),attrs:{'data-act':'alerts'}})])}</div>`;
  }
  async function saveNotify(next){
    const ok=await call('maintenance_patch',{notify:next});
    if(!ok){const failed=note;await load();note=failed;} /* the page returns to what is saved and keeps the backend's text */
    draw(true);
  }

  /* ----- focused editors (replace the destination; Cancel and close never write) ----- */
  /* Embedded in the Control Center the sheet header carries the editor's title, subtitle and Back; on the Classic page
     the editor draws its own header. */
  const edHead=(title,sub,ic)=>{if(embedded&&options.head){options.head({title,subtitle:sub,icon:ic,back:()=>{view=back;closeEditor('');}});return '';}
    return `<div class="ed-head"><button type="button" class="dk-rb" data-act="ed-back" aria-label="${escape(t('Back'))}">${K.sign('left')}</button><div><h2>${escape(title)}</h2>${sub?`<p class="dk-note">${escape(sub)}</p>`:''}</div></div>`;};
  const edFoot=primary=>`<div class="ed-foot"><p class="msg" data-err role="alert"></p><div class="acts">${K.go(t('Cancel'),{quiet:true,attrs:{'data-act':'ed-cancel'}})}${K.go(primary,{icon:K.sign('check'),attrs:{'data-act':'ed-save',disabled:!admin}})}</div></div>`;
  const actionsOf=i=>{const a=[...new Set((i?.kinds||[]).map(k=>KIND_ACTION[k]).filter(Boolean))];return a.length?a:['serviced'];};
  function recordEditor(ed){
    const nm=names(),next=new Set((data.next_items||[]).map(x=>x.id));
    const check=(id,name,act)=>`<div class="pick${ed.items.has(id)?' on':''}" data-pick="${escape(id)}"><label><input type="checkbox" data-it="${escape(id)}"${ed.items.has(id)?' checked':''}><span class="nm">${escape(name)}</span></label>${act}</div>`;
    const pick=i=>{const actions=actionsOf(i),cur=ed.items.get(i.id)||actions[0];
      return check(i.id,t(i.name),actions.length===1?`<span class="do">${escape(t(ACTION_NAME[actions[0]]))}</span>`:`<span class="do"><span data-do>${escape(t(ACTION_NAME[cur]))}</span>${K.chev(true)}<select data-action-sel="${escape(i.id)}" aria-label="${escape(t('Service action')+': '+t(i.name))}">${actions.map(a=>opt(a,t(ACTION_NAME[a]),a===cur)).join('')}</select></span>`);};
    const extra=[...ed.items.keys()].filter(id=>!itemOf(id)).map(id=>check(id,t(nm[id]||id),`<span class="do">${escape(t(ACTION_NAME[ed.items.get(id)]||ed.items.get(id)))}</span>`)).join('');
    /* items due at this service first, then the rest by category */
    const due=(data.items||[]).filter(i=>next.has(i.id)),rest=(data.items||[]).filter(i=>!next.has(i.id));
    const cat=(ic,text)=>`<div class="cat">${icon(ic)}${escape(text)}</div>`;
    const groups=(due.length?cat('mdi:calendar-check-outline',t('Due at this service'))+due.map(pick).join(''):'')+byCategory(rest).map(([id,list])=>cat(CAT_ICON[id]||'mdi:wrench-outline',catName(id))+list.map(pick).join('')).join('');
    return `<div class="ed" tabindex="-1" data-editor="record">${edHead(ed.id?t('Edit service record'):t('Record Service'),t('Add a completed service to your history'),'mdi:clipboard-text-outline')}
      <div class="dk-two">${day({label:t('Date'),name:t('Service date'),value:ed.date,attrs:{name:'date'}})}${distance({label:t('Mileage'),name:t('Mileage at service'),value:far(ed.km),attrs:{name:'km'}})}</div>
      ${K.note(t('Check the mileage: for a past service enter the mileage of that day.'))}
      <div class="dk-lab"><span>${escape(t('Completed items'))}</span><span data-count>${escape(t('{0} selected',nfNow().format(ed.items.size)))}</span></div>
      ${next.size&&!ed.id?K.add(t('Select due items'),{'data-act':'pick-next'}):''}
      <div class="dk-list ilist" role="group" aria-label="${escape(t('Completed maintenance items'))}">${groups}${extra}</div>
      <div class="dk-list">${field(t('Workshop'),'',{name:'workshop',maxlength:120,value:ed.workshop,placeholder:t('Optional'),autocomplete:'off'})}${field(t('Cost'),'',{name:'cost',type:'number',inputmode:'decimal',min:0,step:'0.01',value:String(ed.cost??''),placeholder:t('Optional')},ed.currency||data.currency?ui.currencySymbol?.(ed.currency||data.currency,localeOf())||ed.currency||data.currency:'')}
        <label class="notes"><small>${escape(t('Notes (optional)'))}</small><textarea name="notes" rows="2" maxlength="1000">${escape(ed.notes)}</textarea></label></div>
      ${edFoot(t('Save'))}</div>`;
  }
  function itemEditor(ed){
    const item=itemOf(ed.id);if(!item)return '';const base=item.base||{},own=base.origin==='item',off=!admin;
    const info=(ic,title,sub,tone='service')=>K.list([K.row({icon:icon(ic),tone,title,sub})]);
    const state=!item.enabled?info('mdi:bell-off-outline',t('This item is off'),t('It has no deadline and sends no reminder.'),'neutral')
      :item.status==='setup_required'?info('mdi:calendar-question',t('No deadline yet'),t('Enter below when it was last done.')):line.summary({...item,name:'Next service',attention:0},look);
    const factory=(value,text)=>has(value)?t('Factory')+': '+text(value):'',every=n=>t('{0} months',nfNow().format(n));
    const interval=(key,own)=>item.custom&&own!==item['factory_'+key]?String((key==='km'?far(own):own)??''):'';
    const last=base.date?date(base.date)+(!item.time_only&&has(base.km)?' \u00b7 '+km(base.km):''):'';
    return `<div class="ed" tabindex="-1" data-editor="item" data-item-body="${escape(item.id)}">${edHead(t(item.name),[...new Set([catName(item.category),kinds(item)])].filter(Boolean).join(' \u00b7 '),itemIcon(item.id))}
      ${state}${item.note?K.note(t(item.note)):''}
      ${K.label(t('How often'),admin&&item.custom?link(t('Restore factory defaults'),{'data-act':'item-reset'}):'')}
      ${K.list([K.row({title:t('Enabled'),sub:item.time_only?t('Time-based only'):'',end:K.toggle(t('Enabled'),!!item.enabled,{disabled:off,attrs:{'data-f':'enabled'}})}),
        field(t('Every how many months'),factory(item.factory_months,every),{type:'number',inputmode:'numeric',min:1,max:240,step:1,'data-f':'months',value:interval('months',item.interval_months),placeholder:item.factory_months??'\u2013',disabled:off}),
        item.time_only?'':field(t('Every how many kilometres'),factory(item.factory_km,km),{type:'number',inputmode:'numeric',min:1,step:1,'data-f':'km',value:interval('km',item.interval_km),placeholder:far(item.factory_km)??'\u2013',disabled:off})])}
      ${K.label(t('Last completed service'),admin&&own?link(t('Clear last service'),{'data-act':'item-clear'}):'')}
      <div class="${item.time_only?'dk':'dk-two'}">${day({label:t('Date'),value:own?base.date:'',attrs:{'data-f':'base_date'},off})}${item.time_only?'':distance({label:t('Mileage'),value:own&&has(base.km)?far(base.km):'',attrs:{'data-f':'base_km'},off})}</div>
      ${last&&!own?K.note(t('Counted from {0}',last)):''}
      ${edFoot(t('Save'))}</div>`;
  }

  /* The page keeps what the reader is doing across a refresh: open groups, the scroll position and keyboard focus. A refresh
     that would show exactly the same thing writes nothing, so frequent charging updates cannot make the page jump. */
  const sig=value=>{try{return JSON.stringify(value)}catch(_){return ''}};
  const scroller=()=>{let node=host.parentElement;while(node&&node!==document.body&&node.scrollHeight<=node.clientHeight){node=node.parentElement||node.getRootNode()?.host||null;}return node&&node!==document.body?node:document.scrollingElement;};
  const activeIn=()=>{const r=host.getRootNode();return (r&&r.activeElement!==undefined?r:document).activeElement;};
  const focusKey=node=>!node||!node.dataset?null:node.dataset.tab?'t:'+node.dataset.tab:node.dataset.item?'i:'+node.dataset.item:node.dataset.act?'a:'+node.dataset.act+(node.dataset.id||''):null;
  function draw(force){
    if((editor||(draft&&view==='setup'))&&!force)return;  // a refresh never replaces a draft
    if(!data){lastSig=null;root.innerHTML=note?say(t(note),'bad','alert'):K.note(t('Loading…'));return;}
    if(editor){line.open(root,opened);root.innerHTML=editor.kind==='record'?recordEditor(editor):itemEditor(editor);lastSig=null;return;}
    const top=K.seg({cls:'mt-top',tabs:true,label:t('Maintenance'),attr:'data-tab',value:view,items:TABS.map(([k,l])=>[k,t(l)])});
    const html=top+say(note?t(note):'','bad','alert')+say(flash,'ok','status')+(!admin&&view!=='overview'?'<div class="mt-say">'+K.note(t('Only an administrator can change maintenance.'))+'</div>':'')
      +`<section data-view="${view}">${view==='history'?historyView():view==='setup'?setupView():view==='schedule'?scheduleView():overview()}</section>`;
    const next=sig([html,admin]);
    if(!force&&next===lastSig&&root.querySelector('.mt-top'))return;  // the user-visible payload did not change
    lastSig=next;
    const open=[...root.querySelectorAll('details[open]')].map(d=>d.dataset.cat||d.dataset.rec).filter(Boolean);
    const box=scroller(),y=box?box.scrollTop:0,active=focusKey(activeIn());line.open(root,opened);
    root.innerHTML=html;
    for(const id of open)root.querySelector('details[data-cat="'+id+'"],details[data-rec="'+id+'"]')?.setAttribute('open','');
    if(box)box.scrollTop=y;
    if(active){const node=[...root.querySelectorAll('[data-tab],[data-item],[data-act]')].find(n=>focusKey(n)===active);if(node)node.focus({preventScroll:true});}
  }
  const toTop=()=>{const box=scroller();if(box)box.scrollTop=Math.max(0,box.scrollTop+(host.getBoundingClientRect().top-(box.getBoundingClientRect?.().top||0))-8);};
  /* the sticky editor header and footer need the colour of the surface they scroll over (a sheet or the page) */
  const surface=()=>{let node=host.parentElement||host.getRootNode()?.host;while(node){const c=getComputedStyle(node).backgroundColor;if(c&&c!=='transparent'&&!/rgba\(.*,\s*0\)$/.test(c))return c;node=node.parentElement||node.getRootNode?.()?.host||null;}return '';};
  function openEditor(ed){const bg=surface();if(bg)host.style.setProperty('--mt-bg',bg);back=view;editor=ed;flash='';draw(true);toTop();root.querySelector('.ed')?.focus({preventScroll:true});}
  function closeEditor(message){editor=null;flash=message||'';if(embedded&&options.head)options.head(null);draw(true);toTop();}
  const edErr=text=>{const e=root.querySelector('[data-err]');if(e)e.textContent=text||'';};
  function startRecord(existing){
    const items=new Map((existing?.items||[]).map(x=>[x.id,x.action]));
    openEditor({kind:'record',id:existing?.id||null,date:existing?.date||data.today,km:existing?existing.km:has(data.mileage)?near(farNow()):'',items,workshop:existing?.workshop||'',cost:existing?.cost??'',notes:existing?.notes||'',currency:existing?.currency||null});
  }
  /* the draft lives in the editor object, so a redraw of the item list keeps typed values */
  function readRecord(){
    const q=s=>root.querySelector(s);
    if(!editor||editor.kind!=='record')return;
    editor.date=q('[name=date]').value;editor.km=near(q('[name=km]').value,editor.km);editor.workshop=q('[name=workshop]').value;editor.cost=q('[name=cost]').value;editor.notes=q('[name=notes]').value;
  }
  function syncPicks(){
    for(const row of root.querySelectorAll('[data-pick]')){const on=editor.items.has(row.dataset.pick),box=row.querySelector('[data-it]');row.classList.toggle('on',on);if(box)box.checked=on;}
    const c=root.querySelector('[data-count]');if(c)c.textContent=t('{0} selected',nfNow().format(editor.items.size));
  }
  const defaultAction=id=>{const i=itemOf(id);return KIND_ACTION[i?.kinds?.[0]]||'serviced';};
  async function saveRecord(){
    readRecord();const q=s=>root.querySelector(s),ed=editor;
    for(const el of root.querySelectorAll('[aria-invalid]'))el.removeAttribute('aria-invalid');
    const bad=(sel,text)=>{const el=q(sel);el?.setAttribute('aria-invalid','true');el?.focus();edErr(text);};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(ed.date||''))return bad('[name=date]',t('Choose the service date'));
    if(data.today&&ed.date>data.today)return bad('[name=date]',t('The service date cannot be in the future'));
    const kmValue=numOrNull(ed.km);
    if(kmValue!==null&&!(Number.isInteger(kmValue)&&kmValue>=0))return bad('[name=km]',t('Enter the mileage as a whole number of kilometres'));
    const cost=numOrNull(ed.cost);
    if(cost!==null&&!(cost>=0))return bad('[name=cost]',t('Enter a cost of zero or more'));
    if(!ed.items.size){edErr(t('Choose at least one maintenance item'));return;}
    const save=q('[data-act=ed-save]');if(save.disabled)return;save.disabled=true;save.setAttribute('aria-busy','true');edErr('');
    historyExtra=[];
    const ok=await call('maintenance_record_save',{id:ed.id||undefined,date:ed.date,km:kmValue,items:[...ed.items].map(([id,action])=>({id,action})),workshop:ed.workshop,cost,notes:ed.notes});
    if(dead)return;
    if(ok){view=ed.id?'history':back;closeEditor(ed.id?t('Service record updated'):t('Service recorded'));return;}
    if(editor===ed){save.disabled=false;save.removeAttribute('aria-busy');edErr(t(note));note='';}
  }
  async function saveItem(reset){
    const box=root.querySelector('[data-item-body]');if(!box)return;const id=box.dataset.itemBody,f=name=>box.querySelector('[data-f="'+name+'"]');
    const change=reset?{reset:true}:{enabled:f('enabled').checked,months:numOrNull(f('months')?.value)};
    if(!reset){const was=itemOf(id)||{};if(f('km'))change.km=numOrNull(near(f('km').value,was.interval_km));const bd=f('base_date')?.value;if(bd)change.base={date:bd,km:f('base_km')?numOrNull(near(f('base_km').value,was.base?.km)):null};}
    const save=root.querySelector('[data-act=ed-save]');if(save)save.disabled=true;
    const ok=await call('maintenance_patch',{items:{[id]:change}});
    if(dead)return;if(ok)closeEditor(t('Saved'));else{if(save)save.disabled=false;edErr(t(note));note='';}
  }

  /* ----- events ----- */
  async function onClick(e){
    const tab=e.target.closest('[data-tab]');
    if(tab){view=tab.dataset.tab;flash='';note='';draft=null;draw(true);root.querySelector('[data-tab="'+view+'"]')?.focus({preventScroll:true});return;}
    const mtAdd=e.target.closest('[data-mt-add]'),mtRemove=e.target.closest('[data-mt-remove]'),mtDevice=e.target.closest('[data-mt-device]');
    if((mtAdd||mtRemove||mtDevice)&&admin&&data&&!busy){
      const cur=structuredClone(data.config.notify||{});cur.days=cur.days||[];cur.km=cur.km||[];cur.devices=cur.devices||[];
      if(mtAdd){const kind=mtAdd.dataset.mtAdd,L=LEAD[kind],typedLead=Number(root.querySelector('[data-mt-new="'+kind+'"]').value),value=kind==='km'?near(typedLead):typedLead;
        if(!Number.isInteger(value)||value<1||value>L.high){note=t('Enter whole numbers within the allowed range');draw(true);return;}
        if(!cur[kind].includes(value)&&cur[kind].length>=MAX_LEADS){note=t('Up to {0} reminders',MAX_LEADS);draw(true);return;}
        note='';cur[kind]=[...new Set([...cur[kind],value])].sort((a,b)=>b-a);}
      else if(mtRemove){const kind=mtRemove.dataset.mtRemove;cur[kind]=cur[kind].filter(v=>String(v)!==mtRemove.dataset.value);note='';}
      else{const svc=mtDevice.dataset.mtDevice;cur.devices=cur.devices.includes(svc)?cur.devices.filter(x=>x!==svc):[...cur.devices,svc];note='';}
      return saveNotify(cur);
    }
    const itemBtn=e.target.closest('[data-item]');
    if(itemBtn&&!editor){if(itemOf(itemBtn.dataset.item))openEditor({kind:'item',id:itemBtn.dataset.item});return;}
    const button=e.target.closest('[data-act]');if(!button||button.disabled)return;const act=button.dataset.act,id=button.dataset.id;
    if(act==='master')return;
    if(act==='ed-back'||act==='ed-cancel'||act==='ed-close'){view=back;closeEditor('');return;}
    if(act==='ed-save'){if(editor?.kind==='record')return saveRecord();if(editor?.kind==='item')return saveItem(false);return;}
    if(act==='pick-next'){readRecord();for(const x of data.next_items||[])if(!editor.items.has(x.id))editor.items.set(x.id,defaultAction(x.id));syncPicks();return;}
    if(act==='history'||act==='schedule'){view=act;flash='';note='';draft=null;draw(true);toTop();root.querySelector('[data-tab="'+view+'"]')?.focus({preventScroll:true});return;}
    if(act==='alerts'){if(options.open)options.open('alerts');else panel.navigateMode?.('notifications');return;}
    if(act==='hist-more'){try{const more=await panel.request('maintenance_get',{offset:data.history.length+historyExtra.length},owner);historyExtra=[...historyExtra,...more.history];draw(true);}catch(error){note=String(error?.message||error);draw(true);}return;}
    if(!admin)return;
    if(act==='record')return startRecord(null);
    if(act==='fresh')return startNew();
    if(act==='hist-edit'){const rec=[...data.history,...historyExtra].find(r=>r.id===id);if(rec)startRecord(rec);return;}
    if(act==='hist-delete'){if(await panel.confirmDialog(t('Delete this service record?'),t('The deadlines of the items it covered are recalculated.'),t('Delete'))){historyExtra=[];if(await call('maintenance_record_remove',{id}))flash=t('Service record deleted');draw(true);}return;}
    if(act==='item-clear'){if(await panel.confirmDialog(t('Clear last service'),t('The date and mileage you entered for this item are removed. The service history stays.'),t('Clear'))){const ok=await call('maintenance_patch',{items:{[editor.id]:{clear_base:true}}});if(ok)closeEditor(t('Saved'));else{edErr(t(note));note='';}}return;}
    if(act==='item-reset'){if(await panel.confirmDialog(t('Restore factory defaults'),t('The interval returns to the manual. The service history stays.'),t('Restore')))return saveItem(true);return;}
    if(act==='all-on'){await call('maintenance_patch',{all_items:'enable'});draw(true);return;}
    if(act==='all-off'){if(await panel.confirmDialog(t('Disable all'),t('Every item is switched off. Settings and history stay.'),t('Disable all'))){await call('maintenance_patch',{all_items:'disable'});draw(true);}return;}
    if(act==='use-km'){const input=root.querySelector('[data-s=km]');if(input&&has(data.mileage)&&await panel.confirmDialog(t('Use current mileage'),t('Use {0} as the mileage of this service date?',t('{0} km',nfNow().format(farNow()))),t('Use'))){input.value=farNow();typed({km:near(input.value)});}return;}
    if(act==='setup-save'){
      const f=baseline();edErr('');button.disabled=true;
      const ok=await call('maintenance_patch',{driving:f.driving,initial:f.mode?{mode:f.mode,date:f.date,km:numOrNull(f.km),completed:[...f.completed]}:{mode:null}});
      if(dead)return;
      if(ok){draft=null;flash=t('Saved');draw(true);toTop();}else{button.disabled=false;edErr(t(note));note='';}
      return;
    }
  }
  root.addEventListener('click',onClick);
  /* the baseline form: what is typed goes to the draft; only a choice that changes the form writes it again */
  function typed(change){draft={...baseline(),...change};root.querySelector('[data-act=setup-save]')?.removeAttribute('data-quiet');}
  function startNew(){view='setup';flash='';note='';draft=null;if(baseline().mode!=='new')draft={...baseline(),mode:'new',date:'',km:'',completed:[]};draw(true);toTop();root.querySelector('[role=tab][data-tab=setup]')?.focus({preventScroll:true});}
  root.addEventListener('input',e=>{const el=e.target;if(!editor&&el.matches('[data-s=date],[data-s=km]'))typed({[el.dataset.s]:el.dataset.s==='km'?near(el.value,data.config.initial?.km):el.value});});
  root.addEventListener('change',async e=>{
    const el=e.target;
    if(el.matches('.dk-time>input'))el.previousElementSibling.textContent=el.value?date(el.value):t('Choose');
    if(el.matches('[data-mt-switch]')&&admin&&data&&!busy){const cur=structuredClone(data.config.notify||{});cur[el.dataset.mtSwitch]=el.checked;return saveNotify(cur);}
    if(el.matches('[data-act=master]')&&admin){await call('maintenance_patch',{enabled:el.checked});draw(true);return;}
    if(editor?.kind==='record'){
      if(el.matches('[data-it]')){readRecord();const id=el.dataset.it;if(el.checked)editor.items.set(id,editor.items.get(id)||root.querySelector('[data-action-sel="'+id+'"]')?.value||defaultAction(id));else editor.items.delete(id);syncPicks();return;}
      if(el.matches('[data-action-sel]')){readRecord();editor.items.set(el.dataset.actionSel,el.value);el.parentElement.querySelector('[data-do]').textContent=t(ACTION_NAME[el.value]);syncPicks();return;}
    }
    if(editor)return;
    /* "Vehicle history" changes the labels, the fields and the list of completed items */
    if(el.matches('[data-s=mode],[data-s=driving]')){typed({[el.dataset.s]:el.value});draw(true);root.querySelector('[data-s='+el.dataset.s+']')?.focus({preventScroll:true});return;}
    if(el.matches('[data-done]')){const done=new Set(baseline().completed);done[el.checked?'add':'delete'](el.dataset.done);typed({completed:[...done]});el.closest('.pick')?.classList.toggle('on',el.checked);}
  });
  host.addEventListener('keydown',e=>{
    const tab=e.target.closest?.('[role=tab]'),step=tab&&{ArrowRight:1,ArrowLeft:-1}[e.key];
    if(step){e.preventDefault();const tabs=[...root.querySelectorAll('[role=tab]')];tabs[(tabs.indexOf(tab)+step+tabs.length)%tabs.length].click();return;}
    if(e.key==='Escape'&&editor){e.stopPropagation();view=back;closeEditor('');}});
  draw();await load();
  if(options.view==='record'&&data&&admin&&data.enabled)startRecord(null);
  if(options.view==='new'&&data&&admin&&data.enabled)startNew();
  /* The backend tells the page when the result changes; no polling beyond a slow safety refresh. */
  timer=setInterval(()=>{if(!document.hidden&&!editor)load();},120000);
  const queueRefresh=()=>{if(dead||editor)return;clearTimeout(coalesce);coalesce=setTimeout(()=>{if(!dead&&!editor)load();},300);};  // one refresh per burst of updates
  try{const stop=await panel._hass.connection.subscribeMessage(message=>{if(!message.vehicle_id||message.vehicle_id===owner.vehicle_id)queueRefresh();},{type:'deepal_companion/subscribe'});if(dead)stop();else unsub=stop;}catch(_){}
  return {get busy(){return busy;},get dirty(){return !!editor;},flush:async()=>{},record:()=>{if(data&&admin&&data.enabled)startRecord(null);},
    destroy(){dead=true;if(editor&&embedded&&options.head)options.head(null);clearInterval(timer);clearTimeout(coalesce);try{unsub?.();}catch(_){}unsub=null;host.remove();}};
}
