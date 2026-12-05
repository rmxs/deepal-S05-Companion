/* Maintenance page: the one place for schedule, set-up, service recording and history (reminders are set on the Notifications page).
   Every figure is calculated by the backend (maintenance.py); this page only shows it and sends changes.
   Layout: jump chips, then one titled card per section with divided rows. A row opens its editor in a sheet. */
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STATUS_TONE={ok:'ok',due_soon:'warn',due:'warn',overdue:'bad',setup_required:'off',unavailable:'off',disabled:'off'};
const STATUS_NAME={ok:'OK',due_soon:'Due soon',due:'Due',overdue:'Overdue',setup_required:'Setup required',unavailable:'Unavailable',disabled:'Disabled'};
const ACTION_NAME={inspected:'Inspected',adjusted:'Adjusted',replaced:'Replaced',cleaned:'Cleaned',serviced:'Serviced'};
const KIND_NAME={inspection:'Inspection',adjustment:'Adjustment',replacement:'Replacement',recommended_replacement:'Recommended replacement',cleaning:'Cleaning',service:'Service'};
const KIND_ACTION={inspection:'inspected',adjustment:'adjusted',replacement:'replaced',recommended_replacement:'replaced',cleaning:'cleaned',service:'serviced'};
const has=n=>n!==null&&n!==undefined;
const RANK={ok:1,due_soon:2,due:3,overdue:4};
const styles=`
.mt{display:grid;grid-template-columns:minmax(0,1fr);gap:0;width:100%;max-width:1100px;margin:auto}.mt *{box-sizing:border-box}.mt .mt-body{min-width:0}
.mt .jump{display:flex;min-width:0;max-width:100%;gap:8px;overflow-x:auto;scrollbar-width:none;margin:0 0 18px;padding:2px 0}.mt .jump::-webkit-scrollbar{display:none}
.mt .jump button{flex:none;min-height:36px;padding:0 14px;border-radius:999px;font-size:13px}
.mt .sec{margin:0 0 24px;scroll-margin-top:12px}.mt .sec>h3{margin:0 0 10px 2px;font-size:16px;font-weight:600}
.mt .sub{margin:16px 0 8px 2px;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:var(--secondary-text-color)}
.mt .card{border:1px solid var(--cp-off-line);border-radius:var(--cp-block-r);background:var(--cp-block-bg);padding:2px 16px}
.mt .lrow{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:12px 0;margin:0;border:0;border-bottom:1px solid var(--cp-off-line);border-radius:0;background:none;color:var(--primary-text-color);font:inherit;font-size:14px;font-weight:400;text-align:left;cursor:default}
.mt .lrow:last-child{border-bottom:0}.mt button.lrow{cursor:pointer}.mt button.lrow:focus-visible{outline:2px solid var(--cp-accent);outline-offset:2px}
.mt .lrow .n{flex:1;min-width:0;overflow-wrap:anywhere}.mt .lrow .n small{display:block;margin-top:2px;font-size:12px;color:var(--secondary-text-color)}
.mt .lrow .v{flex:none;max-width:48%;text-align:right;font-size:13px;color:var(--secondary-text-color);overflow-wrap:anywhere}.mt .lrow .v.strong{color:var(--primary-text-color);font-weight:500}
.mt .lrow.off .n{color:var(--secondary-text-color)}
.chip{flex:none;display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:600;border:1px solid var(--cp-off-line);white-space:nowrap}.chip.ok{color:rgb(var(--ds-ok,52,211,153))}.chip.warn{color:rgb(var(--ds-warn,250,204,21))}.chip.bad{color:rgb(var(--ds-bad,248,113,113))}.chip.off{color:var(--secondary-text-color)}
.mt .vgroup{border-bottom:1px solid var(--cp-off-line)}.mt .vgroup:last-child{border-bottom:0}.mt .vgroup>summary{display:flex;align-items:center;gap:12px;min-height:56px;padding:12px 0;cursor:pointer;list-style:none;font-size:14px}.mt .vgroup>summary::-webkit-details-marker{display:none}
.mt .vgroup>summary .n{flex:1;min-width:0}.mt .vgroup>summary .n small{display:block;margin-top:2px;font-size:12px;color:var(--secondary-text-color)}.mt .vgroup>summary .v{flex:none;font-size:13px;font-weight:500;text-align:right}
.mt .vgroup>summary::after{content:'';flex:none;width:8px;height:8px;border-right:2px solid var(--secondary-text-color);border-bottom:2px solid var(--secondary-text-color);transform:rotate(45deg);transition:transform .15s;margin:0 4px 3px 2px}.mt .vgroup[open]>summary::after{transform:rotate(-135deg);margin-bottom:-3px}
.mt .vitems{margin:0 0 6px;padding:0 0 0 12px;border-left:2px solid var(--cp-off-line)}.mt .vitems .lrow{min-height:48px;padding:8px 0}.mt .vother{padding-top:12px}.mt .vother .lrow:last-child{border-bottom:0}
.mt .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.mt .fact{padding:var(--cp-item-p);border-radius:var(--cp-item-r);border:1px solid var(--cp-off-line);background:var(--cp-off-bg);min-width:0}.mt .fact span{display:block;font-size:12px;color:var(--secondary-text-color)}.mt .fact b{display:block;margin-top:2px;font-size:15px;overflow-wrap:anywhere}
.mt label:not(.check){display:grid;grid-template-rows:auto 44px;align-content:start;gap:6px;margin:0;min-width:0;font-size:12px;color:var(--secondary-text-color)}
.mt label:not(.check):has(textarea),.mt label:not(.check):has(select[multiple]){grid-template-rows:auto auto}
.mt input:not([type=checkbox]),.mt select,.mt textarea{display:block;width:100%;min-width:0;max-width:100%;min-height:44px;margin:0;padding:9px 12px;border:1px solid var(--cp-off-line);border-radius:var(--cp-ctl-r);background:rgba(var(--rgb-primary-text-color,255,255,255),.06);color:var(--primary-text-color);font:inherit;font-size:14px;-webkit-appearance:none;appearance:none}
.mt select{padding-right:34px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:calc(100% - 18px) 55%,calc(100% - 13px) 55%;background-size:5px 5px;background-repeat:no-repeat}
.mt select[multiple]{background-image:none;padding:6px;min-height:0}
.mt input[type=date]{text-align:left}.mt input[type=date]::-webkit-date-and-time-value{text-align:left}
.mt textarea{min-height:64px;resize:vertical}
.mt .check{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;margin:0;padding:8px 12px;border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);background:var(--cp-off-bg);font-size:13px;color:var(--primary-text-color);cursor:pointer}
.mt .lrow.check{padding:12px 0;border:0;border-bottom:1px solid var(--cp-off-line);border-radius:0;background:none;font-size:14px}.mt .lrow.check:last-child{border-bottom:0}
.mt .check input{flex:none;order:2;margin:0;width:var(--cp-sw-w,42px);height:var(--cp-sw-h,24px);min-height:0;border-radius:999px;border:0;background:rgba(var(--rgb-primary-text-color,255,255,255),.22);position:relative;-webkit-appearance:none;appearance:none;cursor:pointer;transition:background-color .2s}
.mt .check input::after{content:'';position:absolute;top:3px;left:3px;width:calc(var(--cp-sw-h,24px) - 6px);height:calc(var(--cp-sw-h,24px) - 6px);border-radius:50%;background:#fff;transition:transform .2s}
.mt .check input:checked{background:var(--cp-accent)}.mt .check input:checked::after{transform:translateX(calc(var(--cp-sw-w,42px) - var(--cp-sw-h,24px)))}
.mt .check input:focus-visible{outline:2px solid var(--cp-accent);outline-offset:2px}.mt .check input:disabled{opacity:.5}
.mt .check input[data-done],.mt .check input[data-it]{width:20px;height:20px;border-radius:6px;border:1.5px solid var(--cp-off-line);background:transparent;order:0}
.mt .check input[data-done]:checked,.mt .check input[data-it]:checked{background:var(--cp-accent);border-color:transparent}
.mt .check input[data-done]::after,.mt .check input[data-it]::after{left:5px;top:1.5px;width:5px;height:10px;border-radius:0;background:none;border:solid var(--cp-ink,#0b1510);border-width:0 2px 2px 0;transform:rotate(45deg) scale(0);transition:transform .15s}
.mt .check input[data-done]:checked::after,.mt .check input[data-it]:checked::after{transform:rotate(45deg) scale(1)}
.mt .check:has(input[data-done]),.mt .check:has(input[data-it]){justify-content:flex-start}
.mt button{min-height:44px;padding:0 16px;border-radius:var(--cp-ctl-r);border:1px solid var(--cp-off-line);background:transparent;color:var(--primary-text-color);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.mt button.lrow{padding:12px 0;min-height:52px;border:0;border-bottom:1px solid var(--cp-off-line);border-radius:0;font-weight:400}.mt button.lrow:last-child{border-bottom:0}
.mt button.primary{background:var(--cp-accent);color:var(--cp-ink,#0b1510);border-color:transparent}.mt button.wide{width:100%;margin-top:12px;min-height:48px}.mt button:disabled{opacity:.55;cursor:default}
.mt .row{display:flex;flex-wrap:wrap;gap:12px;align-items:center}.mt .row>.grow{flex:1;min-width:0}
.mt .stack{display:grid;gap:12px}.mt h4{margin:6px 0 0;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:var(--secondary-text-color)}
.mt .note{font-size:12px;line-height:1.5;color:var(--secondary-text-color);margin:0}.mt .warn-text{color:rgb(var(--ds-warn,250,204,21))}.mt .err{margin:0 0 12px;color:rgb(var(--ds-bad,248,113,113));font-size:13px}
.mt .tools{display:flex;gap:12px;margin:0 0 12px}.mt .tools button{flex:1}
@media(max-width:380px){.mt .grid{grid-template-columns:1fr}}
.mt-dialog{box-sizing:border-box;width:min(560px,calc(100vw - 24px));max-height:88dvh;overflow:auto;margin:auto;padding:16px;border:1px solid var(--ds-line,var(--divider-color,#444));border-radius:20px;color:var(--ds-fg,var(--primary-text-color,#eee));background:var(--ds-card,var(--card-background-color,#1c1c1c))}
.mt-dialog::backdrop{background:rgba(0,0,0,.55)}.mt-dialog .sheethd{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 12px}.mt-dialog h2{margin:0;font-size:18px;min-width:0;overflow-wrap:anywhere}.mt-dialog .mt .sheethd button{flex:none;width:44px;min-width:44px;height:44px;padding:0;border-radius:50%;display:grid;place-items:center}.mt-dialog .mt{gap:0}
`;
export async function mountMaintenance(panel,stage){
  const t=(...args)=>panel.t(...args);
  const host=document.createElement('div');host.className='mt';host.innerHTML='<style>'+styles+'</style><div class="mt-body"></div>';stage.append(host);
  const body=host.querySelector('.mt-body'),owner={...panel.selected},admin=!!panel._hass?.user?.is_admin;
  let dead=false,data=null,busy=false,again=false,unsub=null,timer=null,note='',historyExtra=[],sheet=null,generation=0,lastSig=null,coalesce=null;
  /* Regional presentation comes from the effective Home Assistant settings (date format, number format, currency),
     never from a Companion setting. Each call reads them again, so a changed preference shows without a reload. */
  const ui=window.__DEEPAL_COMPANION_UI,localeOf=()=>ui?.numberLocale?ui.numberLocale(panel._hass):panel._hass?.locale?.language||undefined;
  let nf=null,nfKey=null;
  const nfNow=()=>{const key=String(localeOf()??'');if(key!==nfKey){nfKey=key;nf=new Intl.NumberFormat(key||undefined,{maximumFractionDigits:1});}return nf;};
  const num=n=>has(n)?nfNow().format(n):'–',km=n=>has(n)?t('{0} km',nfNow().format(n)):'–';
  const days=n=>!has(n)?'–':t(Math.abs(n)===1?'{0} day':'{0} days',nfNow().format(n));
  const count=n=>t(n===1?'{0} item':'{0} items',nfNow().format(n));
  /* A service date is a calendar day: it never shifts to another day through a time zone, and its order follows the
     Home Assistant date format even when that differs from the interface language. */
  const date=iso=>{if(!iso)return '–';const shown=ui?.dateOnly?ui.dateOnly(iso,panel._hass):'';if(shown)return shown;const d=new Date(iso+'T00:00:00');return Number.isNaN(d.getTime())?iso:d.toLocaleDateString(localeOf(),{day:'2-digit',month:'2-digit',year:'numeric'});};
  /* Money in the currency saved with the record (an older receipt keeps its own currency), two decimals, HA symbol placement. */
  const money=(value,currency)=>has(value)?(ui?.money?ui.money(panel._hass,value,currency,2):'')||(nfNow().format(value)+' '+(currency||'')):'';
  const left=row=>{
    if(row.status==='overdue')return has(row.remaining_km)&&row.remaining_km<0?t('{0} km overdue',nfNow().format(-row.remaining_km)):t(row.remaining_days===-1?'{0} day overdue':'{0} days overdue',nfNow().format(-row.remaining_days));
    if(row.status==='due')return t('Service due');
    return [has(row.remaining_km)?km(row.remaining_km):'',has(row.remaining_days)?days(row.remaining_days):''].filter(Boolean).join(' · ')||'';
  };
  const chip=status=>'<span class="chip '+(STATUS_TONE[status]||'off')+'">'+escape(t(STATUS_NAME[status]||status))+'</span>';
  const opt=(value,label,sel)=>'<option value="'+escape(value)+'"'+(sel?' selected':'')+'>'+escape(label)+'</option>';
  const dis=admin?'':' disabled';
  const numOrNull=v=>v===''||v==null?null:Number(v);
  const lrow=(label,value,{sub='',strong=false,attrs='',tag='div',tail='',off=false}={})=>`<${tag} class="lrow${off?' off':''}" ${attrs}><span class="n">${escape(label)}${sub?`<small>${escape(sub)}</small>`:''}</span>${value!==''&&value!=null?`<span class="v${strong?' strong':''}">${escape(value)}</span>`:''}${tail}</${tag}>`;
  async function call(op,payload){
    busy=true;note='';const mine=++generation;
    try{const fresh=await panel.request(op,payload||{},owner);if(!dead&&mine===generation){generation++;data=fresh;}return true;}
    catch(error){if(!dead&&mine===generation)note=String(error?.message||error||t('The request could not be completed'));return false;}
    finally{busy=false;if(!dead)draw(true);}
  }
  async function load(){
    if(busy){again=true;return;}busy=true;
    const mine=++generation;
    try{const fresh=await panel.request('maintenance_get',{},owner);if(!dead&&mine===generation){data=fresh;note='';}}
    catch(error){if(!dead&&mine===generation)note=String(error?.message||error);}
    finally{busy=false;if(!dead&&mine===generation)draw();}
    if(!dead&&again&&!busy){again=false;load();}
  }
  /* sheet: the one dialog every editor uses; it closes after a saved change */
  function openSheet(title,html){
    closeSheet();
    const dialog=document.createElement('dialog');dialog.className='mt-dialog';window.__DEEPAL_COMPANION_UI?.applyPalette?.(dialog,panel.config);
    dialog.innerHTML='<div class="mt"><div class="sheethd"><h2>'+escape(title)+'</h2><button type="button" data-close aria-label="'+escape(t('Close'))+'"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="stack" data-sheet-body>'+html+'</div><p class="err" data-err style="margin:12px 0 0" role="alert"></p></div>';
    /* the dialog goes where this page's styles are (its own root), not always the panel's: inside the Control Center the page
       lives in another shadow root, and a dialog outside it was an unstyled black box with the browser's white outline */
    const home=host.getRootNode();(home instanceof ShadowRoot?home:(panel.shadowRoot||document.body)).append(dialog);dialog.showModal();sheet=dialog;
    dialog.addEventListener('cancel',e=>{e.preventDefault();closeSheet();});
    dialog.addEventListener('change',e=>rebuildSetup(e));
    dialog.addEventListener('click',e=>{if(e.target===dialog||e.target.closest('[data-close]')){closeSheet();return;}onClick(e);});
    return dialog;
  }
  function closeSheet(){if(sheet){sheet.remove();sheet=null;}}
  const sheetErr=text=>{const e=sheet?.querySelector('[data-err]');if(e)e.textContent=text||'';};
  async function saveInSheet(op,payload){const ok=await call(op,payload);if(ok)closeSheet();else sheetErr(t(note));return ok;}

  /* ----- sections ----- */
  function overview(){
    const s=data.summary||{},c=data.counts||{};
    return `<div class="card"><label class="check lrow"><span class="n">${escape(t('Maintenance enabled'))}</span><input type="checkbox" data-act="master" ${data.enabled?'checked':''}${dis}></label>
      ${lrow(t('Vehicle'),data.vehicle.name+' · '+(data.vehicle.powertrain==='phev'?'PHEV':'BEV'))}
      ${data.vehicle.powertrain==='bev'?lrow(t('Drivetrain'),data.awd?t('Four-wheel drive (AWD)'):t('Two-wheel drive'),{sub:t('The drivetrain is set in Card Settings, Vehicle type.')}):''}
      ${lrow(t('Total mileage'),km(data.mileage))}
      ${lrow(t('Next scheduled service'),s.name?t(s.name):'–',{strong:true})}
      ${lrow(t('Next due date'),date(s.due_date))}${lrow(t('Next due mileage'),km(s.due_km))}
      ${lrow(t('Remaining days'),days(s.remaining_days))}${lrow(t('Remaining kilometres'),km(s.remaining_km))}
      ${lrow(t('Status'),'',{tail:chip(s.status||'setup_required')})}
      ${lrow(t('Due soon')+' / '+t('Overdue'),num(c.due_soon)+' / '+num(c.overdue))}</div>
      ${data.enabled?'':`<p class="note" style="margin:12px 0 0">${escape(t('Maintenance is disabled'))}</p>`}
      <button type="button" class="primary wide" data-act="record"${dis}>${escape(t('Record Service'))}</button>`;
  }
  function todo(){
    const items=data.next_items;
    const one=text=>`<div class="card"><div class="lrow"><span class="n">${escape(text)}</span></div></div>`;
    if(!data.enabled)return one(t('Maintenance is disabled'));
    if(items===undefined)return one(t('Restart Home Assistant to load the updated Companion backend.'));
    if(!items.length)return one(t((data.summary||{}).status==='setup_required'?'Setup required':'No service recorded yet.'));
    const due=x=>[x.due_date?date(x.due_date):'',has(x.due_km)?km(x.due_km):''].filter(Boolean).join(' · ');
    const kinds=x=>x.kinds.map(k=>t(KIND_NAME[k]||k)).join(' · ');
    const inner=x=>lrow(t(x.name),due(x),{sub:kinds(x),tail:chip(x.status)});
    const worst=list=>list.reduce((m,x)=>(RANK[x.status]??0)>(RANK[m]??0)?x.status:m,'ok');
    const group=(id,title,sub,list,head)=>`<details class="vgroup" data-visit="${id}"><summary><span class="n">${escape(title)}<small>${escape(sub)}</small></span><span class="v">${escape(head)}</span>${chip(worst(list))}</summary><div class="vitems">${list.map(inner).join('')}</div></details>`;
    const annual=items.filter(x=>x.visit==='annual'),lead=annual.find(x=>x.lead)||annual[0],major=items.filter(x=>x.visit==='major'),longlife=items.filter(x=>x.visit==='longlife'),other=items.filter(x=>x.visit==='other');
    let html='';
    if(annual.length)html+=group('annual',t(lead.name),count(annual.length),annual,due(lead));
    if(major.length)html+=group('major',t('Major service'),count(major.length),major,due(major[0]));
    if(longlife.length)html+=group('longlife',t('Long-life fluids'),count(longlife.length),longlife,due(longlife[0]));
    if(other.length)html+=`<div class="vother"><div class="sub" style="margin-top:0">${escape(t('Also due'))}</div>${other.map(inner).join('')}</div>`;
    return `<div class="card">${html}</div>`;
  }
  function setupRows(){
    const init=data.config.initial,mode=init.mode,edit='type="button" data-act="setup-edit"';
    const modeName=mode==='new'?t('New vehicle, no previous service'):mode==='serviced'?t('Vehicle with previous service'):t('Not set');
    return `<div class="card">${lrow(t('Vehicle history'),modeName,{tag:'button',attrs:edit})}
      ${mode?lrow(mode==='serviced'?t('Last service date'):t('Purchase or delivery date'),date(init.date),{tag:'button',attrs:edit}):''}
      ${mode?lrow(mode==='serviced'?t('Mileage at last service'):t('Mileage at delivery'),km(init.km),{tag:'button',attrs:edit}):''}
      ${lrow(t('Driving conditions'),data.config.driving==='severe'?t('Severe'):t('Normal'),{tag:'button',attrs:edit})}</div>`;
  }
  function setupForm(){
    const init=data.config.initial,mode=init.mode||'',done=init.completed||[];
    return `<div class="grid"><label>${escape(t('Vehicle history'))}<select data-s="mode"${dis}>${opt('',t('Not set'),!mode)}${opt('new',t('New vehicle, no previous service'),mode==='new')}${opt('serviced',t('Vehicle with previous service'),mode==='serviced')}</select></label>
      <label>${escape(mode==='serviced'?t('Last service date'):t('Purchase or delivery date'))}<input type="date" max="${escape(data.today||'')}" data-s="date" value="${escape(init.date||'')}"${dis}></label>
      <label>${escape(mode==='serviced'?t('Mileage at last service'):t('Mileage at delivery'))}<input type="number" min="0" step="1" data-s="km" value="${escape(init.km??'')}"${dis}></label>
      <label>${escape(t('Driving conditions'))}<select data-s="driving"${dis}>${opt('normal',t('Normal'),data.config.driving!=='severe')}${data.severe_available===false?'':opt('severe',t('Severe'),data.config.driving==='severe')}</select></label></div>
      ${data.severe_available===false?`<p class="note">${escape(t('Severe driving conditions are only part of the PHEV manual, so a BEV keeps the normal intervals.'))}</p>`:''}
      <div class="row"><button type="button" data-act="use-km"${dis}>${escape(t('Use current mileage'))}</button></div>
      <p class="note">${escape(t('The current mileage is never copied without your confirmation.'))}</p>
      ${mode==='serviced'?`<h4>${escape(t('Maintenance items actually completed'))}</h4><div class="stack">${data.items.map(i=>`<label class="check"><input type="checkbox" data-done="${i.id}" ${done.includes(i.id)?'checked':''}${dis}>${escape(t(i.name))}</label>`).join('')}</div>`:''}
      <button type="button" class="primary wide" data-act="setup-save"${dis}>${escape(t('Save'))}</button>`;
  }
  function schedule(){
    const groups=data.categories.map(cat=>{const rows=data.items.filter(i=>i.category===cat.id);if(!rows.length)return '';
      return `<div class="sub">${escape(t(cat.name))}</div><div class="card">${rows.map(item=>lrow(t(item.name),item.enabled?left(item):t('Disabled'),{tag:'button',off:!item.enabled,attrs:`type="button" data-item="${item.id}"`,sub:item.time_only?t('Time-based only'):'',tail:item.enabled?chip(item.status):''})).join('')}</div>`;}).join('');
    return `<div class="tools"><button type="button" data-act="all-on"${dis}>${escape(t('Enable all'))}</button><button type="button" data-act="all-off"${dis}>${escape(t('Disable all'))}</button></div>${groups}`;
  }
  function itemForm(item){
    const base=item.base||{};
    const kmField=item.time_only?'':`<label>${escape(t('Custom mileage interval (km)'))}<input type="number" min="1" step="1" data-f="km" value="${escape(item.custom&&item.interval_km!==item.factory_km?item.interval_km:'')}" placeholder="${escape(has(item.factory_km)?item.factory_km:'')}"${dis}></label>`;
    return `<div data-item-body="${item.id}" class="stack">
      <p class="note">${escape(item.kinds.map(k=>t(KIND_NAME[k]||k)).join(' · '))}${item.time_only?' · '+escape(t('Time-based only')):''}${item.note?' — '+escape(t(item.note)):''}</p>
      <div class="grid"><div class="fact"><span>${escape(t('Next due date'))}</span><b>${escape(date(item.due_date))}</b></div><div class="fact"><span>${escape(t('Next due mileage'))}</span><b>${escape(km(item.due_km))}</b></div>
        <div class="fact"><span>${escape(t('Remaining days'))}</span><b>${escape(days(item.remaining_days))}</b></div><div class="fact"><span>${escape(t('Remaining kilometres'))}</span><b>${escape(km(item.remaining_km))}</b></div></div>
      <p class="note">${escape(t('Last service'))}: ${escape(base.date?date(base.date)+(has(base.km)?' · '+km(base.km):''):'–')}</p>
      ${item.mileage_unavailable?`<p class="note warn-text">${escape(t('The mileage needed for this item is not available.'))}</p>`:''}
      <label class="check"><span>${escape(t('Enabled'))}</span><input type="checkbox" data-f="enabled" ${item.enabled?'checked':''}${dis}></label>
      <div class="grid"><label>${escape(t('Custom time interval (months)'))}<input type="number" min="1" max="240" step="1" data-f="months" value="${escape(item.custom&&item.interval_months!==item.factory_months?item.interval_months:'')}" placeholder="${escape(has(item.factory_months)?item.factory_months:'')}"${dis}></label>${kmField}</div>
      <p class="note">${escape(t('Factory'))}: ${escape([has(item.factory_months)?t('{0} months',item.factory_months):'',has(item.factory_km)?km(item.factory_km):''].filter(Boolean).join(' / '))}</p>
      <h4>${escape(t('Last completed service'))}</h4>
      <div class="grid"><label>${escape(t('Date'))}<input type="date" max="${escape(data.today||'')}" data-f="base_date" value="${escape(item.base&&item.base.origin==='item'?base.date:'')}"${dis}></label>
        ${item.time_only?'':`<label>${escape(t('Mileage'))}<input type="number" min="0" step="1" data-f="base_km" value="${escape(item.base&&item.base.origin==='item'&&has(base.km)?base.km:'')}"${dis}></label>`}</div>
      ${item.base&&item.base.origin==='item'?`<div class="row"><button type="button" data-act="item-clear" data-id="${item.id}"${dis}>${escape(t('Clear last service'))}</button></div>`:''}
      <div class="row"><button type="button" class="primary grow" data-act="item-save" data-id="${item.id}"${dis}>${escape(t('Save'))}</button><button type="button" data-act="item-reset" data-id="${item.id}"${dis}>${escape(t('Restore factory defaults'))}</button></div></div>`;
  }
  function history(){
    const rows=[...data.history,...historyExtra.filter(x=>!data.history.some(h=>h.id===x.id))];
    if(!rows.length)return `<div class="card"><div class="lrow"><span class="n">${escape(t('No service recorded yet.'))}</span></div></div>`;
    return `<div class="card">${rows.map(r=>lrow(date(r.date)+(has(r.km)?' · '+km(r.km):''),count(r.items.length),{tag:'button',attrs:`type="button" data-act="hist-open" data-id="${r.id}"`})).join('')}</div>`
      +(data.history_total>data.history_offset+data.history.length+historyExtra.length?`<button type="button" class="wide" data-act="hist-more">${escape(t('Show older'))}</button>`:'');
  }
  /* The page keeps what the reader is doing across a refresh: open groups, the scroll position and keyboard focus. A refresh
     that would show exactly the same thing writes nothing at all, so frequent charging updates cannot make the page jump. */
  const sig=value=>{try{return JSON.stringify(value)}catch(_){return ''}};
  const scroller=()=>{let node=host.parentElement;while(node&&node!==document.body&&node.scrollHeight<=node.clientHeight)node=node.parentElement;return node&&node!==document.body?node:document.scrollingElement; };
  const focusKey=node=>!node||!node.dataset?null:node.dataset.jump?'j:'+node.dataset.jump:node.dataset.item?'i:'+node.dataset.item:node.dataset.act?'a:'+node.dataset.act+(node.dataset.id||''):null;
  function draw(force){
    if(!data){lastSig=null;body.innerHTML=note?`<p class="err">${escape(note)}</p>`:'<p class="note">'+escape(t('Loading…'))+'</p>';return;}
    const html=(note&&!sheet?`<p class="err" role="alert">${escape(t(note))}</p>`:'')+(!admin?`<p class="note" style="margin:0 0 12px">${escape(t('Only an administrator can change maintenance.'))}</p>`:'')
      +`<div class="jump" role="navigation">${[['overview','Maintenance overview'],['todo','Next service'],['setup','Initial configuration'],['schedule','Maintenance schedule'],['history','Service history']].map(([k,l])=>`<button type="button" data-jump="${k}">${escape(t(l))}</button>`).join('')}</div>`
      +`<section class="sec" data-sec="overview"><h3>${escape(t('Maintenance overview'))}</h3>${overview()}</section>`
      +`<section class="sec" data-sec="todo"><h3>${escape(t('To do at the next service'))}</h3>${todo()}</section>`
      +`<section class="sec" data-sec="setup"><h3>${escape(t('Initial configuration'))}</h3>${setupRows()}</section>`
      +`<section class="sec" data-sec="schedule"><h3>${escape(t('Maintenance schedule'))}</h3>${schedule()}</section>`
      +`<section class="sec" data-sec="history"><h3>${escape(t('Service history'))}</h3>${history()}</section>`;
    const next=sig([html,admin]);
    if(!force&&next===lastSig&&body.querySelector('.jump'))return;  // the user-visible payload did not change
    lastSig=next;
    const open=[...body.querySelectorAll('details[open]')].map(d=>d.dataset.visit).filter(Boolean);
    const box=scroller(),top=box?box.scrollTop:0,active=focusKey((host.getRootNode()?.activeElement!==undefined?host.getRootNode():(panel.shadowRoot||document)).activeElement);
    body.innerHTML=html;
    for(const id of open)body.querySelector('details[data-visit="'+id+'"]')?.setAttribute('open','');
    if(box)box.scrollTop=top;
    if(active){const node=[...body.querySelectorAll('[data-jump],[data-item],[data-act]')].find(n=>focusKey(n)===active);if(node)node.focus({preventScroll:true});}
  }
  /* ----- actions ----- */
  async function itemSave(id,reset){
    const box=sheet?.querySelector('[data-item-body="'+id+'"]');if(!box)return;const f=name=>box.querySelector('[data-f="'+name+'"]');
    const change=reset?{reset:true}:{enabled:f('enabled').checked,months:numOrNull(f('months')?.value)};
    if(!reset){
      if(f('km'))change.km=numOrNull(f('km').value);
      const bd=f('base_date')?.value;
      if(bd)change.base={date:bd,km:f('base_km')?numOrNull(f('base_km').value):null};
    }
    await saveInSheet('maintenance_patch',{items:{[id]:change}});
  }
  function recordDialog(existing){
    const today=data.today,chosen=new Map((existing?.items||[]).map(x=>[x.id,x.action]));
    const names={...(data.item_names||{}),...Object.fromEntries(data.items.map(i=>[i.id,i.name]))};
    const rows=[...data.items.map(i=>{const actions=[...new Set(i.kinds.map(k=>KIND_ACTION[k]))];
      return `<div class="row"><label class="check grow"><input type="checkbox" data-it="${i.id}" ${chosen.has(i.id)?'checked':''}>${escape(t(i.name))}</label><select data-act-for="${i.id}" style="width:auto">${actions.map(a=>opt(a,t(ACTION_NAME[a]),(chosen.get(i.id)||KIND_ACTION[i.kinds[0]])===a)).join('')}</select></div>`;}),
      ...[...chosen.keys()].filter(id=>!data.items.some(i=>i.id===id)).map(id=>`<div class="row"><label class="check grow"><input type="checkbox" data-it="${escape(id)}" checked>${escape(t(names[id]||id))}</label></div>`)].join('');
    const dialog=openSheet(existing?t('Edit service record'):t('Record Service'),`
      <div class="grid"><label>${escape(t('Service date'))}<input type="date" name="date" max="${escape(today)}" value="${escape(existing?.date||today)}"></label>
        <label>${escape(t('Total mileage at service'))}<input type="number" name="km" min="0" step="1" value="${escape(existing?existing.km??'':has(data.mileage)?Math.floor(data.mileage):'')}"></label></div>
      <p class="note">${escape(t('Check the mileage: for a past service enter the mileage of that day.'))}</p>
      <h4>${escape(t('Completed maintenance items'))}</h4><div class="stack" style="max-height:34dvh;overflow:auto">${rows}</div>
      <div class="grid"><label>${escape(t('Workshop'))}<input name="workshop" maxlength="120" value="${escape(existing?.workshop||'')}"></label><label>${escape(t('Cost'))+((existing?.currency||data.currency)?` (${escape(existing?.currency||data.currency)})`:'')}<input type="number" name="cost" min="0" step="0.01" value="${escape(existing?.cost??'')}"></label></div>
      <label>${escape(t('Notes'))}<textarea name="notes" rows="2" maxlength="1000">${escape(existing?.notes||'')}</textarea></label>
      <div class="row"><button type="button" class="primary grow" data-ok>${escape(t('Save'))}</button><button type="button" data-no>${escape(t('Cancel'))}</button></div>`);
    const q=s=>dialog.querySelector(s);
    q('[data-no]').onclick=closeSheet;
    q('[data-ok]').onclick=async()=>{
      const items=[...dialog.querySelectorAll('[data-it]')].filter(c=>c.checked).map(c=>({id:c.dataset.it,
        action:q('[data-act-for="'+c.dataset.it+'"]')?.value||existing?.items.find(x=>x.id===c.dataset.it)?.action||'serviced'}));
      if(!items.length){sheetErr(t('Choose at least one maintenance item'));return;}
      q('[data-ok]').disabled=true;historyExtra=[];
      const ok=await saveInSheet('maintenance_record_save',{id:existing?.id,date:q('[name=date]').value,km:numOrNull(q('[name=km]').value),items,workshop:q('[name=workshop]').value,cost:numOrNull(q('[name=cost]').value),notes:q('[name=notes]').value});
      if(!ok&&sheet)q('[data-ok]').disabled=false;
    };
  }
  async function onClick(e){
    const jump=e.target.closest('[data-jump]');
    if(jump){body.querySelector('[data-sec="'+jump.dataset.jump+'"]')?.scrollIntoView({behavior:'smooth',block:'start'});return;}
    const itemBtn=e.target.closest('[data-item]');
    if(itemBtn&&!sheet){const item=data.items.find(i=>i.id===itemBtn.dataset.item);if(item)openSheet(t(item.name),itemForm(item));return;}
    const button=e.target.closest('[data-act]');if(!button||button.disabled)return;const act=button.dataset.act,id=button.dataset.id;
    if(act==='master')return;
    if(act==='hist-more'){try{const more=await panel.request('maintenance_get',{offset:data.history.length+historyExtra.length},owner);historyExtra=[...historyExtra,...more.history];draw();}catch(error){note=String(error?.message||error);draw();}return;}
    if(act==='hist-open'){
      const rec=[...data.history,...historyExtra].find(r=>r.id===id);if(!rec)return;const names={...(data.item_names||{}),...Object.fromEntries(data.items.map(i=>[i.id,i.name]))};
      openSheet(date(rec.date)+(has(rec.km)?' · '+km(rec.km):''),`<div class="card">${rec.items.map(x=>lrow(t(names[x.id]||x.id),t(ACTION_NAME[x.action]||x.action))).join('')}</div>
        ${rec.workshop?`<p class="note">${escape(t('Workshop'))}: ${escape(rec.workshop)}</p>`:''}${has(rec.cost)?`<p class="note">${escape(t('Cost'))}: ${escape(money(rec.cost,rec.currency||data.currency))}</p>`:''}${rec.notes?`<p class="note">${escape(rec.notes)}</p>`:''}
        <div class="row"><button type="button" class="primary grow" data-act="hist-edit" data-id="${rec.id}"${dis}>${escape(t('Edit'))}</button><button type="button" data-act="hist-delete" data-id="${rec.id}"${dis}>${escape(t('Delete'))}</button></div>`);return;}
    if(!admin)return;
    if(act==='record')return recordDialog(null);
    if(act==='hist-edit'){const rec=[...data.history,...historyExtra].find(r=>r.id===id);if(rec)recordDialog(rec);return;}
    if(act==='hist-delete'){if(await panel.confirmDialog(t('Delete this service record?'),t('The deadlines of the items it covered are recalculated.'),t('Delete'))){historyExtra=[];await saveInSheet('maintenance_record_remove',{id});}return;}
    if(act==='item-save')return itemSave(id,false);
    if(act==='item-clear'){if(await panel.confirmDialog(t('Clear last service'),t('The date and mileage you entered for this item are removed. The service history stays.'),t('Clear')))return saveInSheet('maintenance_patch',{items:{[id]:{clear_base:true}}});return;}
    if(act==='item-reset'){if(await panel.confirmDialog(t('Restore factory defaults'),t('The interval returns to the manual. The service history stays.'),t('Restore')))return itemSave(id,true);return;}
    if(act==='all-on')return call('maintenance_patch',{all_items:'enable'});
    if(act==='all-off'){if(await panel.confirmDialog(t('Disable all'),t('Every item is switched off. Settings and history stay.'),t('Disable all')))return call('maintenance_patch',{all_items:'disable'});return;}
    if(act==='setup-edit'){openSheet(t('Initial configuration'),setupForm());return;}
    if(act==='use-km'){const input=sheet?.querySelector('[data-s=km]');if(input&&has(data.mileage)&&await panel.confirmDialog(t('Use current mileage'),t('Use {0} as the mileage of this service date?',km(Math.floor(data.mileage))),t('Use')))input.value=Math.floor(data.mileage);return;}
    if(act==='setup-save'){
      const s=name=>sheet.querySelector('[data-s="'+name+'"]'),mode=s('mode').value;
      const payload={driving:s('driving').value};
      payload.initial=mode?{mode,date:s('date').value,km:numOrNull(s('km').value),completed:[...sheet.querySelectorAll('[data-done]')].filter(c=>c.checked).map(c=>c.dataset.done)}:{mode:null};
      return saveInSheet('maintenance_patch',payload);
    }
  }
  body.addEventListener('click',onClick);
  body.addEventListener('change',e=>{if(e.target.matches('[data-act=master]')&&admin)call('maintenance_patch',{enabled:e.target.checked});});
  /* changing "Vehicle history" in the set-up sheet redraws its form so the labels and the "completed items" list follow */
  const rebuildSetup=e=>{
    if(!e.target.matches?.('[data-s=mode]')||!sheet)return;
    const box=sheet.querySelector('[data-sheet-body]'),keep=data.config.initial,val=n=>box.querySelector('[data-s='+n+']')?.value;
    const saved={date:val('date'),km:val('km'),driving:val('driving')};
    data.config.initial={...keep,mode:e.target.value||null};box.innerHTML=setupForm();data.config.initial=keep;
    for(const [n,v] of Object.entries(saved)){const el=box.querySelector('[data-s='+n+']');if(el&&v!=null)el.value=v;}
  };
  host.addEventListener('change',rebuildSetup);
  draw();await load();
  /* The backend tells the page when the result changes; no polling beyond a slow safety refresh. */
  timer=setInterval(()=>{if(!document.hidden&&!sheet)load();},120000);
  const queueRefresh=()=>{if(dead||sheet)return;clearTimeout(coalesce);coalesce=setTimeout(()=>{if(!dead&&!sheet)load();},300);};  // one refresh per burst of updates
  try{const stop=await panel._hass.connection.subscribeMessage(message=>{if(!message.vehicle_id||message.vehicle_id===owner.vehicle_id)queueRefresh();},{type:'deepal_companion/subscribe'});if(dead)stop();else unsub=stop;}catch(_){}
  return {busy:false,dirty:false,flush:async()=>{},destroy(){dead=true;clearInterval(timer);clearTimeout(coalesce);closeSheet();try{unsub?.();}catch(_){}unsub=null;host.remove();}};
}
