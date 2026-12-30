/* Native Alert Center of the Control Center: Overview, Rules (by category), Delivery and Quiet hours, with a focused
   editor per rule. It reads and writes through the one notification model (notification-model.js) and the existing
   notifications_set operation, always with the expected (last read) value, so a change made elsewhere is merged or
   reported by the backend exactly as on the Alert Center page.
   - The master switch (value.enabled) never changes a rule's own preference.
   - The chosen phones and every other rule are kept by every save.
   - A draft (rule editor, delivery, quiet hours) is written only by its Save button; Cancel, Back, Escape, X and the
     backdrop discard it. A switch in a list (master, one rule) is one immediate save.
   - Custom alerts (saved rules without a preset) are created, edited, duplicated and deleted here. One made with the
     editor keeps its condition rows in the preferences (ui.custom) and its condition is built from the same advanced
     condition rows as the parked alerts; a rule written by hand keeps its own condition unless the user replaces it.
   - "Send test" uses the existing notifications_test operation, only on request; "Why isn't it sending?" uses
     notifications_explain and only reads. Nothing here sends a vehicle command.
   - Live notifications (charging, climate, left open) each have their own page with every option, the icon and the test; a
     preset button (Basic, Recommended, All) changes only which rules are on; the message editors insert the placeholders the
     engine supports at the cursor; the icon picker offers searchable Material Design icons (mdi:) from the one icon list.
   - options.only='quiet' is the Quiet hours sheet: the same model, draft, validation and save as the Quiet hours tab. */
import {createNotificationRules} from './notification-rules.js?v=2.3.0&rev=20261230-32';
import {readNotifications,compileNotifications} from './notification-model.js?v=2.3.0&rev=20261230-32';
import {LIVE_KINDS,LIVE_ICONS,LIVE_GROUPS,LIVE_OPEN_ITEMS} from './companion-live.js?v=2.3.0&rev=20261230-32';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/* name, icon, tone of the design kit */
const GROUPS={charge:['Charging events','mdi:lightning-bolt','charge'],security:['Security & openings','mdi:shield-lock-outline','security'],tires:['Tyres','mdi:tire','heat'],vehicle:['Vehicle warnings','mdi:car-info','service'],energy:['Battery & Range','mdi:battery-medium','finance'],other:['Other alerts','mdi:bell-outline','neutral']};
const GROUP_ROWS=3; /* a group shows its first alerts and every one that is on; the rest wait behind "{0} more" */
const ACTIONS={dismiss:'Dismiss',lock:'Lock vehicle',open:'Open dashboard'};
const SEVERITY=[['info','Information'],['important','Important'],['critical','Critical']];
const URL_RE=/^\/[\w\-./%]{0,160}$/;
const clone=value=>structuredClone(value);
const newId=()=>'custom_'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const SAMPLE={open:'Front left door, Trunk',lights:'Low beam, Position lights',tires:'Front left 2.1 bar',warn:'ABS, 12V battery',warn_crit:'Brake system, Airbag',comfort:'Climate, Seat heating',unlocked:'Front left door'};
/* The placeholders the notification engine fills in ({name} style, notifications.py) and what each one means. */
const VARS={name:'Car name',battery:'Battery level',range:'Range',fuel_range:'Fuel range',minutes:'Minutes',items:'List of items',left:'Time left'};
const CUSTOM_VARS=['name','battery','range','fuel_range'];
const MORE_ICONS=['mdi:bell-outline','mdi:bell-alert','mdi:alert-outline','mdi:alert-octagon','mdi:car-info','mdi:car-tire-alert','mdi:tire','mdi:oil','mdi:wrench','mdi:key','mdi:key-alert','mdi:home','mdi:map-marker','mdi:parking','mdi:cellphone','mdi:wifi-off','mdi:cloud-off-outline','mdi:thermometer-alert','mdi:lightbulb-on','mdi:car-light-high','mdi:fuel','mdi:gas-station','mdi:water-percent','mdi:weather-snowy','mdi:weather-night','mdi:check','mdi:close-octagon','mdi:star','mdi:heart','mdi:flag'];
const ALL_ICONS=[...new Set([...LIVE_ICONS,...MORE_ICONS])];
const ICON_RE=/^mdi:[a-z0-9-]{1,80}$/;
/* Presets: only which alerts are on (NF.presets). */
const PRESET_LABELS=[['basic','Basic'],['recommended','Recommended'],['all','All']];
/* Live notification numbers: draft value in the unit shown (minutes or percent), stored in seconds or percent (scale). */
const liveNums=kind=>LIVE_KINDS[kind].rows.filter(row=>row.kind==='number');
const WHY={pass:['Met','ok'],wait:['Waiting','warn'],block:['Not met','bad']};
const toMin=hhmm=>window.__DEEPAL_COMPANION_UI.toMinutes(hhmm);

const CSS=`
.ac{display:grid;gap:14px;min-width:0}
.ac-tabs{position:sticky;top:-1px;z-index:2;background:linear-gradient(var(--cp-off-bg),var(--cp-off-bg)),var(--card-background-color)}
.ac-sec{display:grid;gap:12px;min-width:0}
.ac-grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));align-items:start}
.ac-groups{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));align-items:start}
.ac-group .ac-rule{gap:4px;min-height:58px;border:0;border-top:1px solid var(--cp-off-line);border-radius:0;background:transparent}.ac-group .ac-rule[hidden]{display:none}.ac-group .ac-open{min-height:58px;border-radius:12px}.ac-group .ac-open:focus-visible{outline:2px solid var(--cp-accent);outline-offset:-3px}.ac-group .dk-more{border-top:1px solid var(--cp-off-line)}
.ac-fold{display:grid;gap:12px;padding:12px 14px 14px;min-width:0}.ac-fold[hidden]{display:none}
.ac-h{display:flex;align-items:center;gap:8px;margin:6px 2px 0;font-size:12px;font-weight:700;color:var(--secondary-text-color)}
.ac-h ha-icon{--mdc-icon-size:17px;color:var(--cc-ac)}
.ac-rule{display:flex;align-items:center;gap:6px;border:1px solid var(--cc-line);border-radius:16px;background:var(--card-background-color);min-width:0}
.ac-rule[data-on=false] .ac-open strong{color:var(--secondary-text-color)}.ac-rule[data-on=false] .ac-open>ha-icon{opacity:.6}
.ac-open{flex:1;display:flex;align-items:center;gap:12px;min-width:0;min-height:60px;padding:10px 6px 10px 14px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;border-radius:16px}
.ac-open>ha-icon{--mdc-icon-size:22px;flex:none;color:var(--cc-ac)}
.ac-open>span{display:grid;gap:2px;min-width:0}.ac-rule.ac-valet>.ac-open>span{flex:1}.ac-rule.ac-valet>.ac-open>.dk-chev{flex:none}
.ac-open strong{font-size:14px;font-weight:650;overflow-wrap:anywhere}
.ac-open small{font-size:12px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.ac-rule .ccsw{margin-right:10px}
.ac-stat{cursor:pointer}
.ac-list{display:grid;gap:8px}
.ac-log{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;border:1px solid var(--cc-line);font-size:13px;min-width:0}
.ac-log>ha-icon{--mdc-icon-size:20px;flex:none;color:var(--secondary-text-color)}
.ac-log>span:not(.chip){flex:1;display:grid;gap:2px;min-width:0}
.ac-log small{font-size:11.5px;color:var(--secondary-text-color)}
.ac-log b{font-weight:650;overflow-wrap:anywhere}
.ac-two{display:grid;gap:12px;align-items:start;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))}
.ac-two>.fld{grid-row:span 3;grid-template-rows:subgrid;align-content:start}.ac-two>.fld>span:first-child{align-self:end}.ac-help{display:grid;align-content:start;gap:4px}
.rp{display:grid;gap:10px;min-width:0}
.rp-drop{display:grid;gap:8px}.rp-drop[hidden],.rp-drop .ac-phone[hidden]{display:none}.rp-drop .ac-list{max-height:260px;overflow:auto;overscroll-behavior:contain}
.ac-nav{display:grid;gap:8px;justify-items:start;min-width:0}.ac-nav>[data-ac-navslot]{width:100%;min-width:0}.ac-nav .ac-chips button{min-height:36px}
.ac-chips{display:flex;flex-wrap:wrap;gap:8px}
.ac-chips button{min-height:40px;padding:8px 14px;border-radius:999px;border:1px solid var(--cc-line);background:var(--cc-soft);color:inherit;font:inherit;font-size:13px;font-weight:600}
.ac-chips button[aria-pressed=true]{border-color:var(--cc-ac);background:rgba(var(--cc-ac-rgb),.16);color:var(--cc-ac)}
.ac textarea{box-sizing:border-box;width:100%;min-height:88px;padding:10px 14px;border-radius:13px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--primary-text-color);font:inherit;font-size:15px;resize:vertical}
.ac .fld input[aria-invalid=true],.ac textarea[aria-invalid=true]{border-color:rgb(var(--ds-bad,248,113,113))}
.ac .fld small{font-size:11.5px;line-height:1.4}
.ac-range{display:flex;align-items:center;gap:12px}.ac-range input[type=range]{flex:1;min-width:0}.ac-range output{min-width:64px;text-align:right;font-weight:700;color:var(--primary-text-color)}
.ac-phone{display:flex;align-items:center;gap:12px;min-height:52px;padding:8px 12px;border-radius:14px;border:1px solid var(--cc-line);cursor:pointer}
.ac-phone input{width:20px;height:20px;accent-color:var(--cc-ac);flex:none}
.ac-phone span{display:grid;gap:2px;min-width:0}.ac-phone small{font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.ac .seg{display:flex;flex-wrap:wrap}.ac .seg button{flex:1 1 auto;min-width:min-content;min-height:40px;padding-inline:6px;white-space:normal;overflow:visible;text-overflow:clip;line-height:1.2}
.ac-err{color:rgb(var(--ds-bad,248,113,113))}
.ac-foot-note{font-size:12px;color:var(--secondary-text-color);margin:0 2px;line-height:1.5}
.ac-adv{display:grid;gap:10px}
.ac-adv-row{display:grid;gap:8px;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(84px,.6fr) 44px;align-items:end;padding:10px;border-radius:14px;border:1px solid var(--cc-line);background:var(--cc-soft)}
.ac-adv-row .fld{margin:0}.ac-adv-row .fld span{font-size:11.5px}
.ac select{box-sizing:border-box;width:100%;min-height:44px;padding:8px 12px;border-radius:12px;border:1px solid var(--cc-line);background:var(--card-background-color);color:var(--primary-text-color);font:inherit;font-size:15px}
.ac-icon-btn{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:12px;border:1px solid var(--cc-line);background:transparent;color:var(--secondary-text-color);cursor:pointer}
.ac-icon-btn ha-icon{--mdc-icon-size:20px}
.ac-acts{display:flex;flex-wrap:wrap;gap:8px}.ac-acts .btn2{flex:1 1 160px;min-height:44px}
.ac-result{display:grid;gap:6px;padding:12px 14px;border-radius:14px;border:1px solid var(--cc-line);font-size:13px;line-height:1.45}
.ac-result[data-tone=ok]{border-color:rgba(var(--ds-ok,52,211,153),.4)}.ac-result[data-tone=bad]{border-color:rgba(var(--ds-bad,248,113,113),.45)}
.ac-result small{color:var(--secondary-text-color)}
.ac-why{display:grid;gap:6px;margin:0;padding:0;list-style:none}
.ac-why li{display:flex;align-items:flex-start;gap:10px;font-size:13px;line-height:1.4}.ac-why li .chip{flex:none}
.ac-vars{display:flex;flex-wrap:wrap;gap:6px}.ac-vars button{min-height:36px;padding:6px 12px;border-radius:999px;border:1px solid var(--cc-line);background:var(--cc-soft);color:inherit;font:inherit;font-size:12.5px;font-weight:600}
.ac-vars code{font-family:var(--code-font-family,monospace);font-size:11.5px;color:var(--secondary-text-color);margin-left:6px}
.ac-iconrow{display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:8px 12px;border-radius:14px;border:1px solid var(--cc-line);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.ac-iconrow>ha-icon:first-child{--mdc-icon-size:26px;color:var(--cc-ac)}.ac-iconrow>span{flex:1;display:grid;gap:2px;min-width:0}.ac-iconrow small{font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.ac-icons{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(84px,1fr))}
.ac-icons button{display:grid;justify-items:center;gap:4px;min-height:72px;padding:8px 4px;border-radius:12px;border:1px solid var(--cc-line);background:transparent;color:inherit;font:inherit;font-size:10.5px;cursor:pointer;overflow-wrap:anywhere;text-align:center}
.ac-icons button ha-icon{--mdc-icon-size:26px}.ac-icons button[aria-pressed=true]{border-color:var(--cc-ac);background:rgba(var(--cc-ac-rgb),.16);color:var(--cc-ac)}
.ac-start ol{margin:6px 0 10px;padding-left:20px;display:grid;gap:4px;font-size:13px;line-height:1.45}
.ac-disc{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:48px;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.ac-disc strong{font-size:15px;font-weight:700}.ac-disc small{display:block;font-size:12px;color:var(--secondary-text-color);font-weight:500}
.ac-disc ha-icon{--mdc-icon-size:22px;color:var(--secondary-text-color)}
@media (max-width:560px){.ac-adv-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.ac-adv-row .ac-icon-btn{justify-self:end}}
`;

export async function mountAlertCenter(cc,body,sheet,options={}){
  const panel=cc.page,UI=window.__DEEPAL_COMPANION_UI,K=UI.kit,t=(...a)=>cc.t(...a),haIcon=name=>'<ha-icon icon="'+esc(name)+'" aria-hidden="true"></ha-icon>';
  const clockOf=v=>{if(!v)return '—';try{const F=UI.format(panel._hass);return F?.clock?.(v)||v;}catch(_){return v;}};
  const only=options.only==='quiet'?'quiet':'';
  const LANGS=[['auto','Automatic (Home Assistant language)'],['en','English'],['el','Ελληνικά'],['de','Deutsch'],['es','Español'],['it','Italiano']];
  let lang=null,dead=false,busy=false,notice='',tab=only||(options.focus==='live'?'rules':options.tab||'overview'),editing=null,draft=null,footer=null,advOpen=false,result=null,why=null,checking=false,picker=null,pickerBack=null,liveKind='',lastField='text',hintDismissed=true,valet=null,valetError='';
  const openGroups=new Set(),allRows=new Set(),keptRows=new Set();let firstGroup=true,navOpen=false; /* what the reader opened on the Rules and Delivery tabs */
  const handle={get dirty(){return !!draft&&JSON.stringify(draft.value)!==JSON.stringify(draft.start);},busy:false,destroy};
  if(!cc.admin()){body.innerHTML='<p class="note">'+esc(t('Only administrators can change notifications.'))+'</p>';return handle;}
  body.innerHTML='<div class="sk" style="height:120px"></div><div class="sk" style="height:220px"></div>';
  let response;
  try{response=await cc.req('notifications_get',{});}
  catch(error){if(!dead)body.innerHTML='<p role="alert" class="ed-err">'+esc(/Unknown Companion operation/i.test(error?.message||'')?t('Restart Home Assistant to load the notification engine, then try again.'):(UI?.tError?.(error?.message)||error?.message||String(error)))+'</p>';return handle;}
  if(dead)return handle;
  const NF=createNotificationRules(UI.notificationContext),recipients=response.recipients||[];
  let source=response.value||{enabled:false,rules:[]},state=readNotifications(NF,clone(source),recipients);
  const hassFor=()=>({...panel._hass,__companionNotifyDevices:recipients});
  const presetRules=st=>NF.localRules(hassFor(),{...panel.config,notify:st.n});
  const advDefs=()=>{try{return NF.advSensors(panel._hass,panel.config);}catch(_){return [];}};
  const available=()=>presetRules(state).map(rule=>rule.preset);
  const spec=id=>NF.EV[id];
  /* Valet settings: saved through valet_settings, never through notifications_set or the preset rules. */
  async function loadValet(){
    try{
      const snap=await cc.req('valet_get',{});
      if(dead)return false;
      if(!snap||typeof snap!=='object'||!snap.settings){valetError=t('The request could not be completed');return false;}
      valet=snap;valetError='';return true;
    }catch(error){valetError=UI?.tError?.(error?.message)||error?.message||String(error);return false;}
  }
  /* a limit kept in km is written in the unit the car counts in, as the Valet window and its messages do */
  const valetLimitText=km=>{const U=NF.units(panel._hass,panel.config),shown=Number(km)*U.k,F=UI.format?UI.format(panel._hass):null,value=F?.num?F.num(shown,Number.isInteger(shown)?0:1):String(shown);return U.t('{0} km',value);};
  function valetSummary(){
    if(!valet)return valetError?t('The request could not be completed'):t('Loading…');
    const s=valet.settings||{},parts=[];
    if(s.unlock!==false)parts.push(t('Unlock'));
    if(s.openings!==false)parts.push(t('Openings'));
    if(s.distance!==false)parts.push(t('Distance limit')+' '+valetLimitText(s.distance_km??3));
    if(s.battery===true)parts.push(t('Battery drop'));
    return parts.length?parts.join(' · '):t('Off');
  }
  function valetLine(){
    return '<div class="ac-rule ac-valet" data-valet-line><button type="button" class="ac-open" data-ac="valet-open"><ha-icon icon="mdi:key-variant" aria-hidden="true"></ha-icon><span><strong>'+esc(t('Valet'))+'</strong><small>'+esc(valetSummary())+'</small></span>'+K.chev()+'</button></div>';
  }
  async function openValet(){
    if(busy||dead)return;
    if(!valet&&!await loadValet()){notice=valetError||t('The request could not be completed');paint();return;}
    if(busy||dead)return;
    editing='valet';result=why=null;
    startDraft('valet',{unlock:true,openings:true,distance:true,distance_km:3,battery:false,...(valet?.settings||{})},t('Save'));
    cc.sheetHead({title:t('Valet'),subtitle:t('Security & openings'),icon:'mdi:key-variant',back:closeRule});
    paint();body.scrollTop=0;
  }
  /* a range and a distance limit are written in the unit the car counts in; what is saved keeps km */
  const shown=text=>NF.shownText(panel._hass,panel.config,text),kept=text=>NF.keptText(panel._hass,panel.config,text);
  const thrText=(s,text)=>s.thr.unit==='km'?NF.units(panel._hass,panel.config).t(text):t(text),limitOf=s=>NF.limit(panel._hass,panel.config,s.thr);
  /* First run: the single phone, or the signed-in user's phone (a person entity with the same user id and tracker), is chosen by
     itself. Nothing is saved until the user presses Use recommended or turns the master switch on. */
  const RECOMMENDED=['charge_done','unlocked','warn_crit'];
  const phoneFor=()=>{if(recipients.length===1)return recipients[0].svc;const user=panel._hass.user?.id;if(!user)return '';const trackers=new Set(Object.entries(panel._hass.states||{}).filter(([id,row])=>id.startsWith('person.')&&row?.attributes?.user_id===user).flatMap(([,row])=>row.attributes.device_trackers||[]));const match=recipients.filter(row=>row.tracker&&trackers.has(row.tracker));return match.length===1?match[0].svc:'';};
  const preselect=()=>{if(state.freshInstall&&!state.n.devices.length){const svc=phoneFor();if(svc)state.n.devices=[svc];}};
  preselect();
  let recommendHint=false;
  const applyRecommended=next=>{next.n.on=true;for(const id of Object.keys(NF.EV))next.n.events[id]={...(next.n.events[id]||NF.norm({}).events[id]),on:RECOMMENDED.includes(id)};};
  /* The saved options of one live notification (charging is live_charging; climate and left-open are live_climate / live_open). */
  const liveCfg=(kind,st=state)=>kind==='charging'?st.live:st.liveMore['live_'+kind];
  const liveActive={charging:!!response.live_test_active,...response.live_status_test_active};
  /* "Charge limit reached" follows the Charger limit's charging target while one is set (1-99 %). */
  const followGoal=sp=>{const goal=Math.round(Number(cc.chargeTarget?.()));return sp?.thr?.follows&&goal>=1&&goal<=99?goal:0;};
  const needsStart=()=>state.freshInstall||!state.n.devices.length;
  /* A phone Home Assistant no longer offers has no name of its own: its service name, written as words. */
  const plainName=svc=>{const text=String(svc||'').replace(/^notify\./,'').replace(/^mobile_app_/,'').replace(/_+/g,' ').trim();return text?text[0].toLocaleUpperCase()+text.slice(1):String(svc||'');};
  const phoneName=svc=>recipients.find(row=>row.svc===svc)?.name||plainName(svc);
  const style=document.createElement('style');style.textContent=cc.ink?cc.ink(CSS):CSS;
  const root=document.createElement('div');root.className='ac';
  body.replaceChildren(style,root);
  cc.data.notifications={...(cc.data.notifications||{}),...response,value:source};

  /* ---------- writing ---------- */
  async function save(mutate){
    if(busy||dead)return false;
    const next={n:clone(state.n),extras:clone(state.extras),live:clone(state.live),liveMore:clone(state.liveMore),custom:clone(state.custom||{})};
    mutate(next);
    if(next.error){notice=next.error;paint();return false;}
    if(next.n.on&&!next.n.devices.length){notice=t('Pick at least one device first.');paint();return false;}
    let value;
    try{value=compileNotifications(NF,{...next,recipients,presetRules:presetRules(next)});}
    catch(error){notice=t(error?.message||String(error));paint();return false;}
    busy=handle.busy=true;notice='';paint();
    try{
      const result=await cc.req('notifications_set',{value,expected:source});
      if(dead)return true;
      source=result.value;state=readNotifications(NF,clone(source),recipients);
      cc.data.notifications={...(cc.data.notifications||{}),value:source};
      panel.status?.(t(result.merged?'Saved and combined with changes made elsewhere.':'Saved'),'success');
      return true;
    }catch(error){
      notice=UI?.tError?.(error?.message)||error?.message||String(error);panel.status?.(notice,'error');return false;
    }finally{busy=handle.busy=false;if(!dead)paint();}
  }

  /* ---------- drafts ---------- */
  function setFooter(primary){
    footer?.remove();footer=null;
    if(!primary)return;
    footer=document.createElement('footer');footer.className='sh-foot ac-foot';
    footer.innerHTML='<button type="button" class="btn2" data-ac="draft-cancel">'+esc(t('Cancel'))+'</button><button type="button" class="btn1" data-ac="draft-save"><ha-icon icon="mdi:check" aria-hidden="true"></ha-icon>'+esc(primary)+'</button>';
    footer.addEventListener('click',onClick);
    sheet.append(footer);
  }
  function startDraft(kind,value,primary){draft={kind,value:clone(value),start:clone(value),errors:{}};rp={open:false,q:'',swap:''};setFooter(primary);}
  function endDraft(){draft=null;setFooter(null);}
  function openRule(id){
    const ev=state.n.events[id];if(!ev||!spec(id))return;
    editing=id;startDraft('rule',ev,t('Save rule'));
    const group=GROUPS[spec(id).g]||GROUPS.other;
    cc.sheetHead({title:t(spec(id).label),subtitle:t(group[0]),icon:spec(id).icon,back:closeRule});
    paint();body.scrollTop=0;
  }
  /* Preconditioning messages: the canonical Preconditioning module's own notification section (its switch, events and
     test), in its own shadow root with the panel stylesheet, as on the Classic Notifications page. */
  let pc=null;
  function openPrecondition(){
    editing='precondition';result=why=null;endDraft();
    cc.sheetHead({title:t('Preconditioning messages'),subtitle:t('Alert Center'),icon:'mdi:fan',back:closeRule});
    paint();body.scrollTop=0;
  }
  async function placePrecondition(){
    const slot=root.querySelector('[data-ac-pc]');if(!slot)return;
    if(pc){slot.replaceWith(pc.host);return;}
    const host=document.createElement('div');host.dataset.acPc='';const shadow=host.attachShadow({mode:'open'});
    const href=panel?.shadowRoot?.querySelector('link[rel=stylesheet]')?.href||'/deepal_companion/frontend/companion-panel.css'+new URL(import.meta.url).search;
    shadow.innerHTML='<link rel="stylesheet" href="'+esc(href)+'"><style>:host{display:block;min-width:0}[hidden]{display:none!important}</style>';
    const inner=document.createElement('div');shadow.append(inner);UI.slide?.(shadow);
    const record=pc={host,handle:null};slot.replaceWith(host);
    try{
      const module=await import('./companion-precondition.js?v=2.3.0&rev=20261230-32');
      if(dead||pc!==record)return;
      record.handle=module.mountPrecondition(inner,{request:(op,data)=>cc.req(op,data),t:UI.t,loaderHtml:UI.loaderHtml,loaderCss:UI.loaderCss,mode:'notifications',admin:cc.admin(),notify:(message,error)=>panel.status?.(message,error?'error':'success'),getHass:()=>panel._hass,onMore:null});
    }catch(_){inner.textContent=t('Could not load preconditioning.');}
  }
  function dropPrecondition(){const record=pc;pc=null;try{record?.handle?.destroy?.();}catch(_){}record?.host?.remove();}
  function closeRule(){
    if(picker){picker=null;paint();pickerBack?.();return;}
    if(editing==='precondition')dropPrecondition();editing=null;liveKind='';result=why=null;advOpen=false;endDraft();startTabDraft();if(!only)cc.sheetHead(null);paint();
  }
  /* One live notification: its own page with every option, the icon and the test. The draft is written only by Save. */
  const liveDraft=kind=>{
    const cfg=liveCfg(kind),v={enabled:!!cfg.enabled,icon:cfg.icon||''};
    for(const row of LIVE_KINDS[kind].rows){
      if(row.kind==='switch')v[row.key]=!!cfg[row.key];
      else if(row.kind==='number')v[row.key]=Math.round(cfg[row.key]/row.scale);
      else if(row.kind==='group')v['g:'+row.key]=LIVE_GROUPS[row.key].every(item=>(cfg.items||[]).includes(item));
    }
    return v;
  };
  const liveApply=(kind,v,cfg)=>{
    const out={...cfg,enabled:v.enabled,icon:v.icon||''};const items=new Set(cfg.items||[]);
    for(const row of LIVE_KINDS[kind].rows){
      if(row.kind==='switch')out[row.key]=!!v[row.key];
      else if(row.kind==='number')out[row.key]=v[row.key]*row.scale;
      else if(row.kind==='group')for(const item of LIVE_GROUPS[row.key])v['g:'+row.key]?items.add(item):items.delete(item);
    }
    if(Array.isArray(cfg.items))out.items=LIVE_OPEN_ITEMS.filter(item=>items.has(item));
    return out;
  };
  function openLive(kind){
    if(!LIVE_KINDS[kind])return;
    if(tab==='delivery'&&handle.dirty){notice=t('Save or cancel your delivery changes first.');paint();return;}
    editing='live';liveKind=kind;picker=null;result=why=null;startDraft('live',liveDraft(kind),t('Save live notification'));
    cc.sheetHead({title:t(LIVE_KINDS[kind].name),subtitle:t('Live notifications'),icon:LIVE_KINDS[kind].icon,back:closeRule});
    paint();body.scrollTop=0;
  }
  /* Custom alerts: the draft carries the rule's own fields; rows/mode only for one made with the editor. */
  const extraOf=id=>state.extras.find(rule=>rule.id===id);
  function customDraft(rule,copy){
    const rows=state.custom?.[rule.id];
    return {id:copy?newId():rule.id,from:copy?rule.id:'',isNew:!!copy,name:copy?t('{0} (copy)',rule.name||rule.id).slice(0,120):rule.name||'',enabled:copy?false:!!rule.enabled,
      built:!!rows,mode:rows?.mode==='all'?'all':'any',rows:clone(rows?.rows||[]),
      delay:Math.round((rule.delay||0)/60),repeat:Math.round((rule.repeat||0)/60),max:rule.max_sends||1,sev:rule.severity||'info',
      title:rule.title||'',text:rule.message||'',actions:(rule.buttons||['dismiss']).slice(),devices:(rule.devices||[]).slice(),icon:rule.data?.notification_icon||'mdi:bell-outline'};
  }
  function openCustom(value){
    editing='custom';result=why=null;startDraft('custom',value,t('Save alert'));
    cc.sheetHead({title:value.isNew?t('New custom alert'):value.name||t('Custom alert'),subtitle:t('Custom alerts'),icon:value.icon||'mdi:bell-plus-outline',back:closeRule});
    paint();body.scrollTop=0;
  }
  function newCustom(){
    if(available().length+state.extras.length>=32){notice=t('Use up to 32 notification rules');paint();return;}
    const defs=advDefs();
    openCustom({id:newId(),isNew:true,name:'',enabled:true,built:true,mode:'any',rows:defs.length?[{s:defs[0].k,v:defs[0].states[0][0],t:0}]:[],delay:0,repeat:0,max:1,sev:'info',title:'',text:'',actions:['dismiss'],devices:state.n.devices.slice(),icon:'mdi:bell-outline'});
  }
  /* Deep link into a category of the Rules tab: scroll it into view once the tab is painted. */
  function showAnchor(name){if(!openGroups.has(name)){openGroups.add(name);paint();}const node=root.querySelector('[data-ac-cat="'+name+'"]');if(node)try{node.scrollIntoView({block:'start'});}catch(_){body.scrollTop=node.offsetTop;}}
  function setTab(next){
    if(tab===next||(only&&next!==only))return;
    tab=next;endDraft();notice='';result=null;keptRows.clear();allRows.clear();startTabDraft();
    paint();body.scrollTop=0;
  }
  function startTabDraft(){
    if(tab==='delivery')startDraft('delivery',{devices:state.n.devices.slice(),url:state.n.url||''},t('Save'));
    if(tab==='quiet')startDraft('quiet',{...state.n.quiet},t('Save'));
  }
  function validate(){
    if(!draft)return true;
    const e=draft.errors={},v=draft.value;
    if(draft.kind==='rule'){
      const s=spec(editing);
      if(!Number.isInteger(v.delay)||v.delay<0||v.delay>720)e.delay=t('Use 0–720 minutes.');
      if(s.ctl.includes('repeat')){if(!Number.isInteger(v.repeat)||v.repeat<0||v.repeat>1440)e.repeat=t('Use 0–1440 minutes.');if(v.repeat&&(!Number.isInteger(v.max)||v.max<1||v.max>20))e.max=t('Use 1–20.');}
      if(s.thr&&(!Number.isFinite(v.thr)||v.thr<s.thr.min||v.thr>s.thr.max))e.thr=t('Use {0}–{1}.',limitOf(s).min,limitOf(s).max);
      if(String(v.title||'').length>80)e.title=t('Use at most {0} characters.',80);
      if(String(v.text||'').length>300)e.text=t('Use at most {0} characters.',300);
      if(s.ctl.includes('parked')&&v.parked&&!v.adv?.on&&(!Number.isInteger(v.wait)||v.wait<1||v.wait>720))e.wait=t('Use 1–720 minutes.');
      if(v.adv?.on){if(!v.adv.rows.length)e.adv=t('Add at least one condition.');else if(v.adv.rows.some(r=>!Number.isInteger(r.t)||r.t<0||r.t>720))e.adv=t('Use 0–720 minutes.');}
    }
    if(draft.kind==='custom'){
      if(!String(v.name||'').trim())e.name=t('Enter a name.');else if(v.name.length>120)e.name=t('Use at most {0} characters.',120);
      if(!String(v.text||'').trim())e.text=t('Enter a message.');else if(v.text.length>300)e.text=t('Use at most {0} characters.',300);
      if(String(v.title||'').length>80)e.title=t('Use at most {0} characters.',80);
      if(!Number.isInteger(v.delay)||v.delay<0||v.delay>720)e.delay=t('Use 0–720 minutes.');
      if(!Number.isInteger(v.repeat)||v.repeat<0||v.repeat>1440)e.repeat=t('Use 0–1440 minutes.');
      if(v.repeat&&(!Number.isInteger(v.max)||v.max<1||v.max>20))e.max=t('Use 1–20.');
      if(v.built){if(!v.rows.length)e.adv=t('Add at least one condition.');else if(v.rows.some(r=>!Number.isInteger(r.t)||r.t<0||r.t>720))e.adv=t('Use 0–720 minutes.');}
      if(v.enabled&&!v.devices.length)e.devices=t('Choose a phone to receive alerts');
      else if(v.devices.some(svc=>!recipients.some(row=>row.svc===svc)))e.devices=t('Select your current Mobile App phone again. A saved recipient is unavailable.');
    }
    if(draft.kind==='live')for(const row of liveNums(liveKind))if(!Number.isInteger(v[row.key])||v[row.key]<row.low||v[row.key]>row.high)e[row.key]=t('Use {0}–{1}.',row.low,row.high);
    if(draft.kind==='delivery'&&v.url&&!URL_RE.test(v.url))e.url=t('Use a Home Assistant path that starts with /.');
    if(draft.kind==='quiet'&&(toMin(v.from)===null||toMin(v.to)===null))e.time=t('Enter a time.');
    return !Object.keys(e).length;
  }
  function changed(){return !!draft&&(draft.value.isNew||JSON.stringify(draft.value)!==JSON.stringify(draft.start));}
  /* The custom alert as it would be saved (null with an error when its rows cannot be checked on this car). */
  function buildCustom(v,next){
    const old=next.extras.find(rule=>rule.id===v.id);
    if(!v.built){
      /* a copy of a hand-written alert starts from the original's saved rule (its condition and every other field), with its own identity */
      const base=old||(v.from?next.extras.find(rule=>rule.id===v.from):null);
      if(!base)return null;
      const rule=clone(base);
      if(!old){rule.id=v.id;delete rule.preset;}
      Object.assign(rule,{name:v.name.trim(),enabled:v.enabled,delay:v.delay*60,repeat:v.repeat*60,max_sends:v.repeat?v.max:1,severity:v.sev,title:v.title,message:v.text,buttons:v.actions.slice(),devices:v.devices.slice(),data:{...(rule.data||{}),notification_icon:v.icon}});
      return rule;
    }
    const rule=NF.customRule(hassFor(),{...panel.config,notify:next.n},{...v,name:v.name.trim()});
    if(!rule)return null;
    return old?{...old,...rule}:rule;
  }
  function syncFooter(){const button=footer?.querySelector('[data-ac="draft-save"]');if(button)button.disabled=busy||!changed()||!!Object.keys(draft?.errors||{}).length;}
  async function saveValetDraft(){
    const v=clone(draft.value),settings={unlock:!!v.unlock,openings:!!v.openings,distance:!!v.distance,distance_km:Number(v.distance_km),battery:!!v.battery};
    busy=handle.busy=true;notice='';paint();
    try{
      const answer=await cc.req('valet_settings',settings);
      if(dead)return;
      valet={...(valet||{}),...(answer&&typeof answer==='object'?answer:{}),settings:{...settings,...(answer?.settings||{})}};
      panel.status?.(t('Saved'),'success');
      closeRule();
    }catch(error){notice=UI?.tError?.(error?.message)||error?.message||String(error);panel.status?.(notice,'error');}
    finally{busy=handle.busy=false;if(!dead)paint();}
  }
  async function saveDraft(){
    if(!draft||busy||!changed()||!validate()){paint();return;}
    const v=clone(draft.value),kind=draft.kind,id=editing;
    if(kind==='valet'){await saveValetDraft();return;}
    const ok=await save(next=>{
      if(kind==='custom'){
        const rule=buildCustom(v,next);
        if(!rule){next.error=t('None of these conditions can be checked on this car.');return;}
        next.extras=next.extras.some(row=>row.id===v.id)?next.extras.map(row=>row.id===v.id?rule:row):[...next.extras,rule];
        if(v.built)next.custom[v.id]={mode:v.mode,rows:clone(v.rows)};
        return;
      }
      if(kind==='rule')next.n.events[id]={...next.n.events[id],...v};
      if(kind==='live'){if(liveKind==='charging')next.live=liveApply('charging',v,next.live);else next.liveMore={...next.liveMore,['live_'+liveKind]:liveApply(liveKind,v,next.liveMore['live_'+liveKind])};}
      if(kind==='delivery'){next.n.devices=v.devices.slice();next.n.url=v.url;}
      if(kind==='quiet')next.n.quiet={...next.n.quiet,...v};
      if(kind==='delivery'&&recommendHint&&v.devices.length)applyRecommended(next); /* the phone that was missing for Use recommended */
    });
    if(ok)recommendHint=false;
    if(!ok||dead)return;
    if(kind==='rule'||kind==='custom'||kind==='live'){picker=null;closeRule();}
    else{draft.start=clone(draft.value);paint();options.onSaved?.();}
  }
  function cancelDraft(){
    if(!draft)return;
    if(draft.kind==='rule'||draft.kind==='custom'||draft.kind==='live'||draft.kind==='valet'){picker=null;closeRule();return;}
    draft.value=clone(draft.start);draft.errors={};paint();
  }

  async function deleteCustom(){
    const v=draft?.value;if(!v||v.isNew||busy)return;
    const ok=await panel.confirmDialog?.(t('Delete this alert?'),t('“{0}” stops being sent and is removed from the saved alerts.',v.name||v.id),t('Delete'));
    if(!ok||dead)return;
    const done=await save(next=>{next.extras=next.extras.filter(rule=>rule.id!==v.id);delete next.custom[v.id];});
    if(done&&!dead)closeRule();
  }
  function duplicateCustom(){
    const v=draft?.value;if(!v||v.isNew)return;
    if(available().length+state.extras.length>=32){notice=t('Use up to 32 notification rules');paint();return;}
    const rule=extraOf(v.id);if(!rule)return;
    openCustom(customDraft(rule,true));
  }
  /* The rule as the current draft would compile, for a test (not saved). */
  function draftRule(){
    const next={n:clone(state.n),extras:clone(state.extras),live:state.live,liveMore:state.liveMore,custom:clone(state.custom||{})};
    if(draft.kind==='custom')return buildCustom(clone(draft.value),next);
    next.n.events[editing]={...next.n.events[editing],...clone(draft.value)};
    return presetRules(next).find(rule=>rule.preset===editing)||null;
  }
  async function sendTest(){
    if(checking||busy||dead||!draft)return;
    validate();if(Object.keys(draft.errors).length){paint();return;}
    const rule=draftRule();
    if(!rule){result={tone:'bad',text:t('None of these conditions can be checked on this car.')};paint();return;}
    await runTest(rule,draft.kind==='custom'?draft.value.devices:state.n.devices);
  }
  /* The test of the Delivery tab: one plain message to the phones chosen there, saved or not. No alert is changed. */
  async function testDelivery(){
    if(checking||busy||dead||draft?.kind!=='delivery')return;
    const base=presetRules(state)[0];
    if(!base){result={tone:'bad',text:t('None of these conditions can be checked on this car.')};paint();return;}
    await runTest({...base,title:t('Test notification'),message:t('Notifications from Deepal Companion reach this phone.'),severity:'info',buttons:['dismiss']},draft.value.devices.filter(knownPhone));
  }
  async function runTest(rule,devices){
    if(!devices.length){result={tone:'bad',text:t('Pick at least one device first.')};paint();return;}
    checking=true;result={tone:'',text:t('Sending test…')};paint();
    try{
      const id=rule.preset||rule.id,res=await cc.req('notifications_test',{rule:{...rule,devices:devices.slice(),enabled:false},samples:{items:UI.t?.(SAMPLE[id]||'Example item')||SAMPLE[id]||'Example item',left:'1 h 20 min'}});
      if(dead)return;
      const list=res?.deliveries||[],errors=list.filter(d=>d.status==='error'),accepted=list.filter(d=>d.status!=='error');
      const name=d=>phoneName(String(d.device||'').startsWith('notify.')?d.device:'notify.'+d.device);
      result=errors.length?{tone:'bad',text:t('Home Assistant could not send the test to {0}.',errors.map(name).join(', ')),detail:errors.map(d=>d.error).filter(Boolean).join('; ')}
        :{tone:'ok',text:t('Home Assistant accepted the test for {0}.',accepted.map(name).join(', ')||'—'),detail:t('This confirms the request was accepted, not that the phone showed it.')+(res?.priority_lifted?' '+t('Silent alerts use sound for tests.'):'')};
      cc.req('notifications_get',{}).then(fresh=>{if(!dead&&fresh){response.activity=fresh.activity;response.history=fresh.history;}}).catch(()=>{});
    }catch(error){if(!dead)result={tone:'bad',text:UI?.tError?.(error?.message)||error?.message||String(error)};}
    finally{checking=false;if(!dead)paint();}
  }
  /* Live test: the existing live test operations, only on request, with the unsaved options. It never changes the saved notification. */
  async function liveTest(stop){
    if(checking||busy||dead||!draft||draft.kind!=='live')return;
    validate();if(Object.keys(draft.errors).length){paint();return;}
    if(!state.n.devices.length){result={tone:'bad',text:t('Pick at least one device first.')};paint();return;}
    const kind=liveKind,cfg=liveApply(kind,clone(draft.value),clone(liveCfg(kind)));
    checking=true;result=stop?null:{tone:'',text:t('Sending test…')};paint();
    try{
      const res=await cc.req(kind==='charging'?(stop?'notifications_live_stop_test':'notifications_live_test'):(stop?'notifications_live_status_stop_test':'notifications_live_status_test'),{...(kind==='charging'?{}:{kind}),value:{...cfg,enabled:false,devices:state.n.devices.slice(),url:state.n.url||''}});
      if(dead)return;
      const sent=res?.deliveries||[],failures=sent.filter(row=>row.status==='error');
      if(stop&&!failures.length)liveActive[kind]=false;else if(!stop&&sent.some(row=>row.status==='accepted'))liveActive[kind]=true;
      result=failures.length?{tone:'bad',text:t('Test could not be delivered.'),detail:failures.map(row=>row.error).filter(Boolean).join('; ')}
        :stop?{tone:'ok',text:sent.length?t('Test ended. Your real notification is unchanged.'):t('No test is running.')}
        :{tone:'ok',text:t('Test sent to {0} device(s). Phone delivery is not confirmed.',sent.length)};
    }catch(error){if(!dead)result={tone:'bad',text:UI?.tError?.(error?.message)||error?.message||String(error)};}
    finally{checking=false;if(!dead)paint();}
  }
  /* A preset changes only which alerts are on (NF.presets); wording, timing, phones, master switch and custom alerts stay. Nothing is sent. */
  const presetFits=key=>available().every(id=>!!state.n.events[id].on===(NF.presets[key]||[]).includes(id));
  async function applyPreset(key){
    if(busy||dead||!NF.presets[key])return;
    const ids=NF.presets[key],list=available(),on=list.filter(id=>ids.includes(id)&&!state.n.events[id].on).length,off=list.filter(id=>!ids.includes(id)&&state.n.events[id].on).length;
    if(!on&&!off){panel.status?.(t('These alerts are already set this way.'),'success');return;}
    const ok=await panel.confirmDialog?.(t('Apply this preset?'),t('{0} alerts turn on and {1} turn off. Wording, timing, phones and custom alerts stay as they are. Nothing is sent.',on,off),t('Apply'));
    if(!ok||dead)return;
    await save(next=>{for(const id of list)next.n.events[id]={...next.n.events[id],on:ids.includes(id)};});
  }
  /* "Start here": shown to a user who has no phone chosen yet, until they dismiss it (saved per user by the backend). */
  async function dismissHint(){
    hintDismissed=true;paint();
    try{await cc.req('user_hint_dismiss',{hint:'start'});}catch(_){}
  }
  /* Placeholder buttons: put {name} style values into the title or text at the cursor. Only values the engine fills in are offered. */
  const varsFor=()=>{
    if(draft?.kind==='rule')return spec(editing)?.vars||[];
    if(draft?.kind==='custom'){if(draft.value.built)return CUSTOM_VARS;return Object.keys(extraOf(draft.value.id)?.variables||{}).filter(key=>VARS[key]);}
    return [];
  };
  function insertVar(key){
    if(!draft||!['rule','custom'].includes(draft.kind)||!varsFor().includes(key))return;
    const field=lastField==='title'?'title':'text',node=root.querySelector('[data-ac-field="'+field+'"]');
    let cur=String(draft.value[field]||'');
    if(!cur&&draft.kind==='rule')cur=spec(editing)[field]||'';
    const same=node&&shown(cur)===String(node.value),a=same?(node.selectionStart??cur.length):cur.length,b=same?(node.selectionEnd??a):a;
    const token='{'+key+'}';
    draft.value[field]=cur.slice(0,a)+token+cur.slice(b);validate();paint();
    const again=root.querySelector('[data-ac-field="'+field+'"]');try{again?.focus({preventScroll:true});again?.setSelectionRange(a+token.length,a+token.length);}catch(_){}
  }
  /* Icon picker: searchable list of Material Design icons (mdi:), one icon list for the whole Alert Center. */
  const iconOf=()=>draft?.kind==='live'?(draft.value.icon||LIVE_KINDS[liveKind].icon):draft?.kind==='rule'?(draft.value.icon||spec(editing).icon):(draft?.value.icon||'mdi:bell-outline');
  function iconMatches(query){
    const q=String(query||'').toLowerCase().trim().replace(/^mdi:/,''),words=q.split(/[\s-]+/).filter(Boolean);
    const list=ALL_ICONS.filter(name=>{const bare=name.slice(4);return words.every(word=>bare.includes(word));});
    const typed=q&&ICON_RE.test('mdi:'+q.replace(/\s+/g,'-'))?'mdi:'+q.replace(/\s+/g,'-'):'';
    return {list,typed:typed&&!ALL_ICONS.includes(typed)?typed:''};
  }
  function setIcon(name){
    if(!draft||!ICON_RE.test(name||''))return;
    draft.value.icon=draft.kind==='live'&&name===LIVE_KINDS[liveKind].icon?'':name;
    picker=null;validate();paint();pickerBack?.();
  }
  async function explain(){
    if(checking||dead||!draft)return;
    const id=draft.kind==='custom'?draft.value.id:(presetRules(state).find(rule=>rule.preset===editing)?.id||editing);
    checking=true;why={loading:true};paint();
    try{
      const res=await cc.req('notifications_explain',{rule_id:id});
      if(dead)return;
      why={summary:res?.summary||'',steps:res?.steps||[]};
    }catch(error){if(!dead)why={error:/Alert not found/i.test(error?.message||'')?t('Save this alert first, then ask again.'):(UI?.tError?.(error?.message)||error?.message||String(error))};}
    finally{checking=false;if(!dead)paint();}
  }

  /* ---------- painting ---------- */
  const sw=(key,label,checked,disabled)=>'<label class="ccsw"><input type="checkbox" role="switch" data-ac-toggle="'+esc(key)+'" data-focus-key="ac-'+esc(key)+'"'+(checked?' checked':'')+(disabled?' disabled':'')+' aria-label="'+esc(label)+'"><span class="sw" aria-hidden="true"></span></label>';
  const ruleSummary=(id,ev)=>{const s=spec(id),parts=ev.sev==='critical'?[t('Critical')]:[]; /* the list names what decides the moment; importance and repeats are in the alert itself */if(s.thr){const goal=followGoal(s);parts.push(goal?t('Follows Charge target ({0} %)',goal):t(s.thr.short||s.thr.label)+' '+limitOf(s).show(ev.thr)+(s.thr.unit==='%'?'%':' '+thrText(s,s.thr.unit)));}if(ev.delay)parts.push(t('after {0} min',ev.delay));if(ev.away)parts.push(t('only when away'));if(!parts.length)parts.push(t('at once'));const text=parts.join(' · ');return text.charAt(0).toLocaleUpperCase()+text.slice(1);};
  function counts(){const ids=available();return {on:ids.filter(id=>state.n.events[id]?.on).length+state.extras.filter(rule=>rule.enabled).length,total:ids.length+state.extras.length};}
  function overviewMarkup(){
    const n=state.n,c=counts(),phones=n.devices.length,q=n.quiet,liveOn=[state.live.enabled,state.liveMore.live_climate?.enabled,state.liveMore.live_open?.enabled].filter(Boolean).length;
    const rows=(response.activity?.rows||response.history||[]).slice(0,5);
    const status=row=>{const d=row.deliveries||[];if(row.status==='test')return ['Test',''];if(d.some(x=>x.status==='error')||row.status==='error')return ['Failed','bad'];if(row.status==='skipped'||row.status==='quiet')return ['Held','warn'];return ['Sent','ok'];};
    return '<div class="ed-card ed-hero"><div class="ed-row"><span><strong>'+esc(t('Notifications'))+'</strong><small>'+esc(n.on?t('{0} of {1} alerts on',c.on,c.total):t('Notifications are off. Your rule choices are kept.'))+'</small></span>'+sw('master',t('Notifications'),n.on,busy||(!n.on&&!phones))+'</div>'
      +(!phones?'<div class="banner" data-tone="info"><ha-icon icon="mdi:cellphone-off" aria-hidden="true"></ha-icon><span>'+esc(t('Choose a phone to receive alerts'))+'</span></div>':'')+'</div>'
      +(!hintDismissed&&needsStart()?'<div class="ed-card ac-start" id="ac-start" role="note" aria-label="'+esc(t('Start here'))+'"><strong>'+esc(t('Start here'))+'</strong><ol><li>'+esc(t('Choose the phone that receives alerts.'))+'</li><li>'+esc(t('Turn notifications on, or use the recommended setup.'))+'</li><li>'+esc(t('Open an alert and press Send test to try it.'))+'</li></ol><div class="ac-acts"><button type="button" class="btn2" data-ac-tab="delivery">'+esc(t('Choose phone'))+'</button><button type="button" class="btn2" data-ac="hint-dismiss">'+esc(t('Got it'))+'</button></div></div>':'')
      +(state.freshInstall?'<div class="ed-card" id="ac-recommend"><div class="ed-row"><span><strong>'+esc(t('Recommended setup'))+'</strong><small>'+esc(t('Alerts for charging complete, an unlocked car and critical warnings, sent to your phone.'))+'</small></span><button type="button" class="btn2" data-ac="use-recommended"'+(busy?' disabled':'')+'>'+esc(t('Use recommended'))+'</button></div></div>':'')
      +'<div class="ac-grid">'
      +'<button type="button" class="ed-link ac-stat" data-ac-tab="rules"><ha-icon class="lead" icon="mdi:format-list-checks" aria-hidden="true"></ha-icon><span><strong>'+esc(t('Rules'))+'</strong><small>'+esc(t('{0} of {1} rules on',c.on,c.total))+'</small></span><ha-icon icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>'
      +'<button type="button" class="ed-link ac-stat" data-ac-tab="delivery"><ha-icon class="lead" icon="mdi:cellphone-message" aria-hidden="true"></ha-icon><span><strong>'+esc(t('Delivery'))+'</strong><small>'+esc(phones?n.devices.map(phoneName).join(', '):t('No phone selected'))+'</small></span><ha-icon icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>'
      +'<button type="button" class="ed-link ac-stat" data-ac-tab="rules" data-ac-anchor="live"><ha-icon class="lead" icon="mdi:broadcast" aria-hidden="true"></ha-icon><span><strong>'+esc(t('Live notifications'))+'</strong><small>'+esc(t('{0} of {1} on',liveOn,3))+'</small></span><ha-icon icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>'
      +'<button type="button" class="ed-link ac-stat" data-ac-tab="quiet"><ha-icon class="lead" icon="mdi:weather-night" aria-hidden="true"></ha-icon><span><strong>'+esc(t('Quiet hours'))+'</strong><small>'+esc(q.on?clockOf(q.from)+' – '+clockOf(q.to)+' · '+t(q.mode==='skip'?'No notification':'Silent'):t('Off'))+'</small></span><ha-icon icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>'
      +'</div>'
      +'<h4 class="ac-h"><ha-icon icon="mdi:history" aria-hidden="true"></ha-icon>'+esc(t('Recent alerts'))+'</h4>'
      +(rows.length?'<div class="ac-list">'+rows.map(row=>{const [label,tone]=status(row);return '<div class="ac-log"><ha-icon icon="'+esc(/^mdi:[a-z0-9-]+$/.test(row.icon||'')?row.icon:'mdi:bell-outline')+'" aria-hidden="true"></ha-icon><span><b>'+esc(row.name||row.title||'')+'</b><small>'+esc(cc.when(Number(row.time)*1000))+'</small></span><span class="chip" data-tone="'+tone+'">'+esc(t(label))+'</span></div>';}).join('')+'</div>':'<p class="note">'+esc(t('No alerts yet.'))+'</p>')
      +'<p class="ac-foot-note">'+esc(t('“Sent” means Home Assistant accepted the alert; it does not confirm that the phone received it. Delivery problems show in Health.'))+'</p>'
      +cc.diagRow('notify','Delivery problems and recipients');
  }
  function rulesMarkup(){
    const ids=available(),groups=[...new Set(ids.map(id=>spec(id).g))];
    const lock=busy;
    const line=(key,open,label,sub,toggle,on,shown,icon)=>'<div class="ac-rule" data-rule="'+esc(key)+'" data-on="'+!!on+'"'+(shown?'':' hidden')+'><button type="button" class="ac-open" '+open+'>'+(icon?haIcon(icon):'')+'<span><strong>'+esc(label)+'</strong><small>'+esc(sub)+'</small></span></button>'+sw(toggle,label,!!on,lock)+'</div>';
    /* one folded list per category: [key, name, icon, tone, on, total, rows, what follows the rows] */
    const group=([key,label,icon,tone,on,total,rows,after=''])=>{
      if(firstGroup){firstGroup=false;if(!openGroups.size)openGroups.add(key);}
      const hidden=rows.filter(row=>!row.shown).length;
      return '<details class="dk-list ac-group" data-ac-cat="'+esc(key)+'"'+(openGroups.has(key)?' open':'')+'><summary class="dk-row" data-focus-key="ac-g-'+esc(key)+'">'+K.icon(haIcon(icon),tone)+'<span class="dk-x">'+esc(t(label))+'<small>'+esc(total?t('{0} of {1} switched on',on,total):t('None yet'))+'</small></span>'+K.chev(true)+'</summary>'
        +'<div>'+rows.map(row=>row.html).join('')+(hidden?'<button type="button" class="dk-more" data-ac-more="'+esc(key)+'">'+esc(t(hidden===1?'{0} more alert':'{0} more alerts',hidden))+'</button>':'')+after+'</div></details>';
    };
    const listed=groups.map(g=>{const [label,icon,tone]=GROUPS[g]||GROUPS.other,own=ids.filter(id=>spec(id).g===g);
      const rest=own.filter((id,i)=>i>=GROUP_ROWS&&!state.n.events[id].on&&!keptRows.has(id)),fold=rest.length>1&&!allRows.has(g);
      return [g,label,icon,tone,own.filter(id=>state.n.events[id].on).length,own.length,own.map(id=>{const ev=state.n.events[id],s=spec(id);if(ev.on)keptRows.add(id); /* a row that was on stays in place when it is switched off */
        return {shown:!fold||!rest.includes(id),html:line(id,'data-ac-rule="'+esc(id)+'"',t(s.label),ruleSummary(id,ev),'rule:'+id,ev.on,!fold||!rest.includes(id),s.icon)};}),g==='security'?valetLine():''];});
    const live=Object.keys(LIVE_KINDS).map(kind=>{const k=LIVE_KINDS[kind],on=!!liveCfg(kind).enabled;return {on,shown:true,html:line('live:'+kind,'data-ac-live="'+kind+'"',t(k.name),t(k.sub),'live:'+kind,on,true,k.icon)};});
    listed.push(['live','Live notifications','mdi:broadcast','info',live.filter(row=>row.on).length,live.length,live,'<p class="ac-foot-note ac-fold">'+esc(t('One notification that updates while it lasts, on the same phones.'))+'</p>']);
    const mine=state.extras.map(rule=>{const sum=[...(rule.severity==='critical'?[t('Critical')]:[]),state.custom?.[rule.id]?t(state.custom[rule.id].rows.length===1?'{0} condition':'{0} conditions',state.custom[rule.id].rows.length):t('Condition written by hand')];if(rule.delay)sum.push(t('after {0} min',Math.round(rule.delay/60)));
      return {shown:true,html:line(rule.id,'data-ac-custom="'+esc(rule.id)+'"',rule.name||rule.id,sum.join(' · '),'extra:'+rule.id,rule.enabled,true)};});
    listed.push(['custom','Custom alerts','mdi:bell-cog-outline','ok',state.extras.filter(rule=>rule.enabled).length,state.extras.length,mine,(mine.length?'':'<p class="ac-foot-note ac-fold">'+esc(t('Your own alerts, built from the same conditions as the parked alerts.'))+'</p>')+'<button type="button" class="dk-more" data-ac="custom-new"'+(lock?' disabled':'')+'>'+K.sign('plus')+esc(t('New custom alert'))+'</button>']);
    return (!state.n.on?K.box(t('Notifications are off. Your rule choices are kept.'),{icon:haIcon('mdi:bell-off-outline')}):'')
      +'<div id="ac-presets" class="dk">'+K.label(t('Quick setup'))+K.seg({items:PRESET_LABELS.map(([k,l])=>[k,t(l)]),value:PRESET_LABELS.find(([k])=>presetFits(k))?.[0],label:t('Quick setup'),attr:'data-ac-preset',disabled:lock})+'</div>'
      +'<div class="ac-groups">'+listed.map(group).join('')+'</div>'
      +K.list([K.row({tag:'button',icon:haIcon('mdi:fan'),tone:'climate',title:t('Preconditioning messages'),sub:t('Start, stop, retries and failures of remote climate'),end:K.chev(),attrs:{'data-ac':'precondition'}})]);
  }
  /* Placeholder buttons and the icon row shared by the rule and custom alert editors. */
  const varsMarkup=()=>{const list=varsFor();return list.length?'<div class="fld"><span>'+esc(t('Insert car value'))+'</span><div class="ac-vars">'+list.map(key=>'<button type="button" data-ac-var="'+esc(key)+'" title="{'+esc(key)+'}">'+esc(t(VARS[key]||key))+'<code>{'+esc(key)+'}</code></button>').join('')+'</div><small>'+esc(t('Tap a value to put it into the title or text where the cursor is.'))+'</small></div>':'';};
  const iconRow=()=>'<div class="fld"><span>'+esc(t('Notification icon'))+'</span><button type="button" class="ac-iconrow" data-ac="icon-pick"><ha-icon icon="'+esc(iconOf())+'" aria-hidden="true"></ha-icon><span><b>'+esc(iconOf().slice(4))+'</b><small>'+esc(iconOf())+'</small></span><ha-icon icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button></div>';
  function pickerMarkup(){
    const q=picker.q||'',cur=iconOf(),m=iconMatches(q);
    const tile=name=>'<button type="button" data-ac-icon="'+esc(name)+'" aria-pressed="'+(name===cur)+'" aria-label="'+esc(name.slice(4))+'"><ha-icon icon="'+esc(name)+'" aria-hidden="true"></ha-icon><span>'+esc(name.slice(4))+'</span></button>';
    return '<div class="ed-card"><div class="ed-row"><span><strong>'+esc(t('Notification icon'))+'</strong><small>'+esc(t('Phones only show Material Design icons (mdi:).'))+'</small></span><button type="button" class="btn2" data-ac="picker-close">'+esc(t('Back'))+'</button></div>'
      +'<div class="ac-iconrow" aria-live="polite"><ha-icon icon="'+esc(cur)+'" aria-hidden="true"></ha-icon><span><b>'+esc(t('Selected'))+'</b><small>'+esc(cur)+'</small></span></div>'
      +'<label class="fld"><span>'+esc(t('Search icons'))+'</span><input type="search" data-ac-search data-focus-key="ac-search" value="'+esc(q)+'" placeholder="'+esc(t('For example car, battery or lock'))+'" autocomplete="off"></label>'
      +'<div class="ac-icons" data-ac-icongrid>'+(m.typed?tile(m.typed):'')+m.list.map(tile).join('')+'</div>'+(m.list.length||m.typed?'':'<p class="note" data-ac-icongrid>'+esc(t('No icon found. Type a Material Design icon name to use it.'))+'</p>')+'</div>';
  }
  function liveMarkup(){
    const kind=liveKind,spec2=LIVE_KINDS[kind],v=draft.value,e=draft.errors||{},supported=response.live_supported===true;
    const err=key=>e[key]?'<small class="ac-err">'+esc(e[key])+'</small>':'';
    const SEC={watch:['What to watch','Choose what triggers the notification'],show:['Notification components','Choose what appears on the Lock Screen card'],timing:['Timing & limits','Save battery and skip brief triggers']};
    const row=r=>{
      if(r.kind==='number')return '<label class="fld"><span>'+esc(t(r.label))+' ('+esc(t(r.unit))+')</span><input type="number" inputmode="numeric" data-ac-field="'+esc(r.key)+'" min="'+r.low+'" max="'+r.high+'" step="1" value="'+esc(v[r.key])+'"'+(e[r.key]?' aria-invalid="true"':'')+'><span class="ac-help"><small>'+esc(t(r.desc))+'</small>'+err(r.key)+'</span></label>';
      const key=r.kind==='group'?'g:'+r.key:r.key;
      return '<div class="ed-row"><span><strong>'+esc(t(r.label))+'</strong><small>'+esc(t(r.desc)+(r.badge?' · '+t(r.badge):''))+'</small></span>'+sw('draft:'+key,t(r.label),!!v[key],false)+'</div>';
    };
    return '<div class="ed-card"><div class="ed-row"><span><strong>'+esc(t('Send this alert'))+'</strong><small>'+esc(state.n.devices.length?t('To {0}',state.n.devices.map(phoneName).join(', ')):t('Choose a phone to receive alerts'))+'</small></span>'+sw('draft:enabled',t(spec2.name),!!v.enabled,false)+'</div>'
      +'<p class="ac-foot-note">'+esc(t(spec2.info))+'</p><p class="ac-foot-note">'+esc(supported?t('Needs iOS 17.2+ or Android 16+ with Live Activities / Live Updates enabled in the Companion app.'):t('Needs Home Assistant 2026.7 or newer and a restart of Home Assistant.'))+'</p></div>'
      +['watch','show','timing'].filter(name=>spec2.rows.some(r=>r.s===name)).map(name=>'<div class="ed-card" data-ac-live-sec="'+name+'"><h4>'+esc(t(SEC[name][0]))+'</h4><p class="ac-foot-note">'+esc(t(SEC[name][1]))+'</p>'+(name==='timing'?'<div class="ac-two">':'')+spec2.rows.filter(r=>r.s===name).map(row).join('')+(name==='timing'?'</div>':'')+'</div>').join('')
      +'<div class="ed-card"><h4>'+esc(t('Notification icon'))+'</h4>'+iconRow()+'<p class="ac-foot-note">'+esc(t('Any Material Design icon (mdi:) works on your phone'))+'</p></div>'
      +'<div class="ed-card"><h4>'+esc(t('Try it on your phone'))+'</h4><div class="ac-acts"><button type="button" class="btn2" data-ac="live-test"'+(checking||busy||!supported?' disabled':'')+'><ha-icon icon="mdi:send-check" aria-hidden="true"></ha-icon>'+esc(t('Send test'))+'</button><button type="button" class="btn2" data-ac="live-stop"'+(checking||busy||!supported||!liveActive[kind]?' disabled':'')+'><ha-icon icon="mdi:stop-circle-outline" aria-hidden="true"></ha-icon>'+esc(t('End test'))+'</button></div>'
      +'<p class="ac-foot-note">'+esc(t('Sends a sample now. Your real notification stays unchanged.'))+'</p>'+(result?'<div class="ac-result" role="status" data-tone="'+esc(result.tone)+'"><b>'+esc(result.text)+'</b>'+(result.detail?'<small>'+esc(result.detail)+'</small>':'')+'</div>':'')+'</div>';
  }
  /* Advanced condition rows: sensor, state and how long it must hold; any/all. Shared by the parked alerts and custom alerts. */
  function advRowsMarkup(mode,rows,error,prefix){
    const defs=advDefs();
    if(!defs.length)return '<p class="note">'+esc(t('This car has none of the sensors these conditions use.'))+'</p>';
    return '<div class="fld"><span>'+esc(t('Send when'))+'</span><div class="seg" role="group" aria-label="'+esc(t('Send when'))+'">'+[['any','any of these is true'],['all','all of these are true']].map(([k,l])=>'<button type="button" data-ac-adv="mode" data-v="'+k+'" aria-pressed="'+(mode===k)+'">'+esc(t(l))+'</button>').join('')+'</div></div>'
      +'<div class="ac-adv">'+rows.map((row,i)=>{const def=defs.find(d=>d.k===row.s)||defs[0];
        return '<div class="ac-adv-row" data-adv-row="'+i+'"><label class="fld"><span>'+esc(t('Sensor'))+'</span><select data-ac-advf="s" data-i="'+i+'" data-focus-key="'+prefix+'s'+i+'">'+defs.map(d=>'<option value="'+esc(d.k)+'"'+(d.k===def.k?' selected':'')+'>'+esc(t(d.label))+'</option>').join('')+'</select></label>'
        +'<label class="fld"><span>'+esc(t('State'))+'</span><select data-ac-advf="v" data-i="'+i+'" data-focus-key="'+prefix+'v'+i+'">'+def.states.map(([k,l])=>'<option value="'+esc(k)+'"'+(k===row.v?' selected':'')+'>'+esc(t(l))+'</option>').join('')+'</select></label>'
        +'<label class="fld"><span>'+esc(t('For at least (min)'))+'</span><input type="number" inputmode="numeric" min="0" max="720" step="1" data-ac-advf="t" data-i="'+i+'" data-focus-key="'+prefix+'t'+i+'" value="'+esc(row.t)+'"></label>'
        +'<button type="button" class="ac-icon-btn" data-ac-adv="remove" data-i="'+i+'" aria-label="'+esc(t('Remove condition'))+'"><ha-icon icon="mdi:close" aria-hidden="true"></ha-icon></button></div>';}).join('')+'</div>'
      +(rows.length<(NF.ADV_MAX||8)?'<button type="button" class="btn2" data-ac-adv="add"><ha-icon icon="mdi:plus" aria-hidden="true"></ha-icon>'+esc(t('Add condition'))+'</button>':'')
      +(error?'<p class="ed-err" role="alert">'+esc(error)+'</p>':'');
  }
  /* Test send and "Why isn't it sending?": both only on request; the result states what Home Assistant accepted. */
  function checkMarkup(saved){
    const r=result,w=why;
    return '<div class="ed-card"><h4>'+esc(t('Check this alert'))+'</h4><div class="ac-acts"><button type="button" class="btn2" data-ac="test"'+(checking||busy?' disabled':'')+'><ha-icon icon="mdi:send-check-outline" aria-hidden="true"></ha-icon>'+esc(t('Send test'))+'</button>'
      +(saved?'<button type="button" class="btn2" data-ac="why"'+(checking?' disabled':'')+'><ha-icon icon="mdi:help-circle-outline" aria-hidden="true"></ha-icon>'+esc(t('Why isn’t it sending?'))+'</button>':'')+'</div>'
      +'<p class="ac-foot-note">'+esc(t('A test goes to the chosen phones now, with your unsaved wording. It does not change the alert.'))+'</p>'
      +(r?'<div class="ac-result" role="status" data-tone="'+esc(r.tone)+'"><b>'+esc(r.text)+'</b>'+(r.detail?'<small>'+esc(r.detail)+'</small>':'')+'</div>':'')
      +(w?'<div class="ac-result" role="status" data-why>'+(w.loading?'<small>'+esc(t('Checking…'))+'</small>':w.error?'<b>'+esc(w.error)+'</b>':'<b>'+esc(w.summary)+'</b><ul class="ac-why">'+w.steps.map(step=>{const [l,tone]=WHY[step.status]||['Info',''];return '<li data-status="'+esc(step.status)+'"><span class="chip" data-tone="'+tone+'">'+esc(t(l))+'</span><span>'+esc(step.detail?step.title+': '+step.detail:step.title)+(step.help?'<small style="display:block;color:var(--secondary-text-color)">'+esc(step.help)+'</small>':'')+'</span></li>';}).join('')+'</ul><small>'+esc(t('Based on the saved alert, checked just now. Nothing was sent.'))+(changed()?' '+esc(t('Save first to check your changes.')):'')+'</small>')+'</div>':'')
      +'</div>';
  }
  function customMarkup(){
    const v=draft.value,e=draft.errors||{};
    const err=key=>e[key]?'<small class="ac-err">'+esc(e[key])+'</small>':'';
    const num=(key,label,help,min,max)=>'<label class="fld"><span>'+esc(label)+'</span><input type="number" inputmode="numeric" data-ac-field="'+key+'" min="'+min+'" max="'+max+'" step="1" value="'+esc(v[key])+'"'+(e[key]?' aria-invalid="true"':'')+'><span class="ac-help">'+(help?'<small>'+esc(help)+'</small>':'')+err(key)+'</span></label>';
    return '<div class="ed-card"><label class="fld"><span>'+esc(t('Name'))+'</span><input data-ac-field="name" maxlength="120" value="'+esc(v.name)+'"'+(e.name?' aria-invalid="true"':'')+'>'+err('name')+'</label>'
      +'<div class="ed-row"><span><strong>'+esc(t('Send this alert'))+'</strong><small>'+esc(state.n.on?t('Uses the phones chosen below.'):t('Notifications are off. Your rule choices are kept.'))+'</small></span>'+sw('draft:enabled',t('Send this alert'),v.enabled,false)+'</div>'
      +'<div class="fld"><span>'+esc(t('Importance'))+'</span><div class="seg" role="group" aria-label="'+esc(t('Importance'))+'">'+SEVERITY.map(([k,l])=>'<button type="button" data-ac-set="sev" data-v="'+k+'" aria-pressed="'+(v.sev===k)+'">'+esc(t(l))+'</button>').join('')+'</div></div></div>'
      +'<div class="ed-card"><h4>'+esc(t('Conditions'))+'</h4>'
      +(v.built?advRowsMarkup(v.mode,v.rows,e.adv,'cu-'):'<p class="note">'+esc(t('This alert’s condition was written by hand. It is kept unchanged.'))+'</p><button type="button" class="btn2" data-ac="custom-replace"><ha-icon icon="mdi:swap-horizontal" aria-hidden="true"></ha-icon>'+esc(t('Replace with conditions'))+'</button>')
      +'</div>'
      +'<div class="ed-card"><h4>'+esc(t('Timing'))+'</h4><div class="ac-two">'+num('delay',t('Wait before sending (min)'),t('The conditions must hold this long.'),0,720)+num('repeat',t('Repeat every (min)'),t('0 = send once'),0,1440)+(v.repeat?num('max',t('At most'),t('Notifications per event'),1,20):'')+'</div></div>'
      +'<div class="ed-card"><h4>'+esc(t('Message'))+'</h4><label class="fld"><span>'+esc(t('Title'))+'</span><input data-ac-field="title" maxlength="80" value="'+esc(shown(v.title))+'"'+(e.title?' aria-invalid="true"':'')+'>'+err('title')+'</label>'
      +'<label class="fld"><span>'+esc(t('Text'))+'</span><textarea data-ac-field="text" maxlength="300"'+(e.text?' aria-invalid="true"':'')+'>'+esc(shown(v.text))+'</textarea>'+err('text')+'</label>'
      +varsMarkup()+iconRow()
      +'<div class="fld"><span>'+esc(t('Buttons on the notification'))+'</span><div class="ac-chips">'+['dismiss','open','lock'].map(a=>'<button type="button" data-ac-action="'+a+'" aria-pressed="'+v.actions.includes(a)+'">'+esc(t(ACTIONS[a]))+'</button>').join('')+'</div></div></div>'
      +'<div class="ed-card"><h4>'+esc(t('Phones'))+'</h4>'+phonesMarkup(v.devices)+(e.devices?'<p class="ed-err" role="alert">'+esc(e.devices)+'</p>':'')+'</div>'
      +checkMarkup(!v.isNew)
      +(v.isNew?'':'<div class="ac-acts"><button type="button" class="btn2" data-ac="custom-dup"'+(busy?' disabled':'')+'><ha-icon icon="mdi:content-copy" aria-hidden="true"></ha-icon>'+esc(t('Duplicate'))+'</button><button type="button" class="btn2 danger" data-ac="custom-delete"'+(busy?' disabled':'')+'><ha-icon icon="mdi:delete-outline" aria-hidden="true"></ha-icon>'+esc(t('Delete'))+'</button></div>');
  }
  function ruleMarkup(){
    const id=editing,s=spec(id),v=draft.value,e=draft.errors||{};
    const err=key=>e[key]?'<small class="ed-err-inline ac-err">'+esc(e[key])+'</small>':'';
    const num=(key,label,help,min,max)=>'<label class="fld"><span>'+esc(label)+'</span><input type="number" inputmode="numeric" data-ac-field="'+key+'" min="'+min+'" max="'+max+'" step="1" value="'+esc(v[key])+'"'+(e[key]?' aria-invalid="true"':'')+'><span class="ac-help">'+(help?'<small>'+esc(help)+'</small>':'')+err(key)+'</span></label>';
    return '<p class="note">'+esc(t(s.sub))+'</p>'
      +'<div class="ed-card"><div class="ed-row"><span><strong>'+esc(t('Send this alert'))+'</strong><small>'+esc(state.n.on?(state.n.devices.length?t('To {0}',state.n.devices.map(phoneName).join(', ')):t('Choose a phone to receive alerts')):t('Notifications are off. Your rule choices are kept.'))+'</small></span>'+sw('draft:on',t('Send this alert'),v.on,false)+'</div>'
      +'<div class="fld"><span>'+esc(t('Importance'))+'</span><div class="seg" role="group" aria-label="'+esc(t('Importance'))+'">'+SEVERITY.map(([k,l])=>'<button type="button" data-ac-set="sev" data-v="'+k+'" aria-pressed="'+(v.sev===k)+'">'+esc(t(l))+'</button>').join('')+'</div></div>'
      +(s.thr&&followGoal(s)?'<div class="fld"><span>'+esc(t(s.thr.label))+'</span><p class="ac-foot-note" data-ac-follow>'+esc(t('Follows Charge target ({0} %)',followGoal(s)))+'</p><small>'+esc(t('The charging target of the Charger limit decides. Without a limit, this alert’s own number is used.'))+'</small></div>':'')
      +(s.thr&&!followGoal(s)?'<label class="fld"><span>'+esc(t(s.thr.label))+'</span><div class="ac-range"><input class="rng" type="range" data-ac-field="thr" min="'+limitOf(s).min+'" max="'+limitOf(s).max+'" step="'+limitOf(s).step+'" value="'+esc(limitOf(s).show(v.thr))+'" style="--p:'+rangePct(limitOf(s).show(v.thr),limitOf(s))+'" aria-label="'+esc(t(s.thr.label))+'"><output>'+esc(limitOf(s).show(v.thr)+' '+thrText(s,s.thr.unit))+'</output></div><small>'+esc(thrText(s,s.thr.sub||''))+(s.thr.follows?' '+esc(t('It follows the Charger limit when one is set.')):'')+'</small>'+err('thr')+'</label>':'')
      +'</div>'
      +'<div class="ed-card"><h4>'+esc(t('Timing'))+'</h4><div class="ac-two">'+num('delay',t('Wait before sending (min)'),s.delayHelp?t(s.delayHelp):'',0,720)
      +(s.ctl.includes('repeat')?num('repeat',t('Repeat every (min)'),t('0 = send once'),0,1440)+(v.repeat?num('max',t('At most'),t('Notifications per event'),1,20):''):'')+'</div>'
      +(s.ctl.includes('away')?'<div class="ed-row"><span><strong>'+esc(t('Only when I am away'))+'</strong><small>'+esc(t('Uses the phone’s location in Home Assistant.'))+'</small></span>'+sw('draft:away',t('Only when I am away'),v.away,false)+'</div>':'')
      +(s.ctl.includes('parked')?'<div class="ed-row"><span><strong>'+esc(t('Only while parked'))+'</strong><small>'+esc(v.adv?.on?t('Replaced by your advanced conditions.'):t('Car off, or on and not moving.'))+'</small></span>'+sw('draft:parked',t('Only while parked'),v.parked,!!v.adv?.on)+'</div>'
        +(v.parked&&!v.adv?.on?num('wait',t('Car on, not moving for (min)'),'',1,720):''):'')
      +'</div>'
      +(s.ctl.includes('parked')?'<div class="ed-card" data-ac-advsec><button type="button" class="ac-disc" data-ac="adv-open" aria-expanded="'+(advOpen||!!v.adv?.on)+'"><span><strong>'+esc(t('Advanced conditions'))+'</strong><small>'+esc(v.adv?.on?t(v.adv.rows.length===1?'{0} condition':'{0} conditions',v.adv.rows.length)+' · '+t(v.adv.mode==='all'?'all of these are true':'any of these is true'):t('Off'))+'</small></span><ha-icon icon="'+(advOpen||v.adv?.on?'mdi:chevron-up':'mdi:chevron-down')+'" aria-hidden="true"></ha-icon></button>'
        +(advOpen||v.adv?.on?'<div class="ed-row"><span><strong>'+esc(t('Use my own conditions'))+'</strong><small>'+esc(t('They replace “Only while parked”. The wait before the first alert is added on top.'))+'</small></span>'+sw('draft:adv',t('Use my own conditions'),!!v.adv?.on,false)+'</div>'+(v.adv?.on?advRowsMarkup(v.adv.mode,v.adv.rows,e.adv,'pr-'):''):'')+'</div>':'')
      +(s.diag?(()=>{let list=[];try{list=NF.diagnosticChoices(panel._hass,panel.config,id);}catch(_){}return list.length?'<div class="ed-card"><h4>'+esc(t('Warnings that send this alert'))+'</h4><div class="ac-chips">'+list.map(([key,label])=>'<button type="button" data-ac-item="'+esc(key)+'" aria-pressed="'+(!v.items||v.items.includes(key))+'">'+esc(t(label))+'</button>').join('')+'</div><p class="ac-foot-note">'+esc(t('All are on by default. Turn off the warnings you do not want to be told about.'))+'</p></div>':'';})():'')
      +(s.ctl.includes('actions')&&s.acts.length?'<div class="ed-card"><h4>'+esc(t('Buttons on the notification'))+'</h4><div class="ac-chips">'+s.acts.map(a=>'<button type="button" data-ac-action="'+a+'" aria-pressed="'+v.actions.includes(a)+'">'+esc(t(ACTIONS[a]||a))+'</button>').join('')+'</div></div>':'')
      +'<div class="ed-card"><h4>'+esc(t('Message'))+'</h4><label class="fld"><span>'+esc(t('Title'))+'</span><input data-ac-field="title" maxlength="80" value="'+esc(shown(v.title))+'" placeholder="'+esc(shown(t(s.title)))+'"'+(e.title?' aria-invalid="true"':'')+'>'+err('title')+'</label>'
      +'<label class="fld"><span>'+esc(t('Text'))+'</span><textarea data-ac-field="text" maxlength="300" placeholder="'+esc(shown(t(s.text)))+'"'+(e.text?' aria-invalid="true"':'')+'>'+esc(shown(v.text))+'</textarea>'+err('text')+'</label>'
      +varsMarkup()+iconRow()+'</div>'
      +checkMarkup(true);
  }
  function deliveryMarkup(){
    const v=draft.value,e=draft.errors||{};
    const where=!v.url?t('Default page'):v.url===CARD_PAGE?t('The card'):v.url;
    return (recommendHint&&!v.devices.length?'<div class="banner" data-tone="info" id="ac-recommend-hint"><ha-icon icon="mdi:cellphone-message" aria-hidden="true"></ha-icon><span>'+esc(t('Choose your phone below'))+'</span></div>':'')
      +K.label(t('Where alerts go'))+phonesMarkup(v.devices)
      +K.label(t('Options'))+'<div class="dk-list">'
      +K.row({tag:'button',icon:haIcon('mdi:gesture-tap'),tone:'ok',title:t('When you tap it'),sub:t('What opens on the phone'),end:'<span class="dk-v" data-ac-navnow>'+esc(where)+'</span>'+K.chev(true),attrs:{'data-ac':'nav-open','aria-expanded':String(navOpen||!!e.url),'data-focus-key':'ac-nav-open'}})
      +'<div class="ac-fold"'+(navOpen||e.url?'':' hidden')+'>'+navigationMarkup(v,e)+'</div>'
      +(lang===null?'':K.pick({icon:haIcon('mdi:translate'),tone:'ok',title:t('Language'),sub:t('For every notification Companion writes'),label:t('Notification language'),options:LANGS.map(([k,l])=>[k,k==='auto'?t(l):l]),value:lang,shown:lang==='auto'?t('Automatic'):LANGS.find(([k])=>k===lang)?.[1]||lang,attrs:{'data-ac-lang':true}}))
      +K.row({icon:haIcon('mdi:bell-ring-outline'),tone:'ok',title:t('Test'),sub:t('Sends one notification'),end:K.pill(t('Send'),{attrs:{'data-ac':'delivery-test','data-focus-key':'ac-delivery-test',disabled:checking||busy||!v.devices.some(knownPhone)}})})+'</div>'
      +(result?'<div class="ac-result" role="status" data-tone="'+esc(result.tone)+'"><b>'+esc(result.text)+'</b>'+(result.detail?'<small>'+esc(result.detail)+'</small>':'')+'</div>':'');
  }
  /* The duration of the quiet interval in minutes: null when a time is missing, 0 when both times are equal (the backend never
     treats equal times as quiet), otherwise the same-day span or the overnight span across midnight. */
  function quietSpan(from,to){
    const a=toMin(from),b=toMin(to);
    if(a===null||b===null)return null;
    return a===b?0:a<b?b-a:1440-a+b;
  }
  function quietLength(span){
    const h=Math.floor(span/60),m=span%60;
    return !m?t(h===1?'{0} hour':'{0} hours',h):!h?t('{0} min',m):t('{0} h {1} min',h,m);
  }
  function quietMarkup(){
    const v=draft.value,dis=!v.on,time=(key,label,icon)=>K.time({icon:haIcon(icon),label:t(label),text:clockOf(v[key]),value:v[key],cls:'qh-t',attrs:{'data-ac-field':key,'aria-invalid':draft.errors?.time?'true':null},disabled:dis});
    return '<div class="dk qh">'+quietDial()
      +'<div class="dk-two qh-times">'+time('from','From','mdi:weather-night')+time('to','To','mdi:weather-sunny')+'</div>'
      +'<div data-qh-note>'+quietNote()+'</div>'
      +K.list([K.row({title:t('Quiet hours'),sub:t('Critical alerts always get through'),end:sw('draft:on',t('Quiet hours'),v.on,false)})])
      +K.label(t('During these hours'))+K.seg({cls:'qh-seg',items:[['silent',t('Silent')],['skip',t('No notification')]],value:v.mode,label:t('During quiet hours'),extra:{'data-ac-set':'mode'},disabled:dis})
      +(only?K.list([K.row({tag:'button',icon:haIcon('mdi:bell-outline'),tone:'security',title:t('Alert Center'),sub:t('Every rule, phones and delivery options'),end:K.chev(),attrs:{'data-act':'open:alerts'}})]):'')+'</div>';
  }
  /* The hours on a day dial; read out as "22:00 – 07:00 (9 hours)". */
  function quietDial(){
    const v=draft.value,span=quietSpan(v.from,v.to),range=span===null?'—':clockOf(v.from)+' – '+clockOf(v.to)+(span?' ('+quietLength(span)+')':'');
    return K.dial({from:toMin(v.from)??NaN,to:toMin(v.to)??NaN,hours:['00:00','06:00','12:00','18:00'].map(clockOf),icon:haIcon('mdi:weather-night'),tone:v.on?'info':'neutral',off:!v.on,label:range,
      ...(span?K.length(span,[t('min'),t('hour'),t('hours')]):{value:'—'}),sub:!v.on?t('Off'):span?t(toMin(v.from)>toMin(v.to)?'quiet every night':'quiet every day'):''});
  }
  function quietNote(){
    const v=draft.value;
    return draft.errors?.time?'<p class="ed-err" role="alert">'+esc(draft.errors.time)+'</p>':quietSpan(v.from,v.to)===0?K.box(t('From and To are the same, so quiet hours never apply.'),{icon:haIcon('mdi:alert-outline')}):'';
  }
  const rangePct=(value,thr)=>Math.max(0,Math.min(100,(Number(value)-thr.min)/(thr.max-thr.min)*100))+'%';
  function syncQuiet(){
    const card=root.querySelector('.qh');if(!card){paint();return;}
    card.querySelector('.dk-dial').outerHTML=quietDial();card.querySelector('[data-qh-note]').innerHTML=quietNote();
    for(const input of card.querySelectorAll('input[type=time]')){
      input.parentElement.querySelector(':scope>b').textContent=clockOf(input.value);
      if(draft.errors?.time)input.setAttribute('aria-invalid','true');else input.removeAttribute('aria-invalid');
    }
  }
  /* UX-001: the recipients of one rule or of Delivery: the chosen ones as removable pills, the rest behind a search.
     The saved identifiers are the checkboxes' own; a saved phone Home Assistant no longer offers stays, marked. */
  let rp={open:false,q:'',swap:''}; /* swap = the unavailable phone that the next choice replaces */
  const knownPhone=svc=>recipients.some(row=>row.svc===svc);
  const phoneMatches=(row,q)=>!q||((row.name||'')+' '+row.svc).toLocaleLowerCase().includes(q.trim().toLocaleLowerCase());
  function choosePhone(svc,on){
    const list=draft.value.devices,swap=on&&rp.swap&&list.includes(rp.swap)?rp.swap:'';
    draft.value.devices=!on?list.filter(x=>x!==svc):swap?[...new Set(list.map(x=>x===swap?svc:x))]:[...new Set([...list,svc])];
    if(swap)rp={open:false,q:'',swap:''};
  }
  function phonesMarkup(selected){
    const open=recipients.length>0&&(rp.open||(recommendHint&&!selected.length));
    const chosen=selected.map(svc=>{const ok=knownPhone(svc),name=phoneName(svc);
      return '<div class="dk-row rp-pill"'+(ok?'':' data-unavailable')+'>'+K.icon(haIcon(ok?'mdi:cellphone':'mdi:cellphone-off'),ok?'ok':'warn')+'<span class="dk-x">'+esc(name)+'<small>'+esc(ok?(recipients.find(row=>row.svc===svc).tracker?t('Receives the alerts'):t('No location')):t('No longer in Home Assistant'))+'</small></span>'
        +(ok||!recipients.length?'':K.pill(t('Choose again'),{tone:'warn',attrs:{'data-rp-swap':svc,'data-focus-key':'rp-swap-'+svc}}))+K.iconButton(K.sign('close'),t('Remove {0}',name),{'data-rp-remove':svc})+'</div>';}).join('');
    const row=(svc,name,sub,on,hit)=>'<label class="ac-phone"'+(hit?'':' hidden')+'><input type="checkbox" data-ac-phone="'+esc(svc)+'" data-focus-key="rp-'+esc(svc)+'"'+(on?' checked':'')+'><span><b>'+esc(name)+'</b><small>'+esc(sub)+'</small></span></label>';
    const gone=selected.filter(svc=>!knownPhone(svc)).map(svc=>row(svc,phoneName(svc),t('No longer in Home Assistant'),true,phoneMatches({svc,name:phoneName(svc)},rp.q))).join('');
    const rows=recipients.map(r=>row(r.svc,r.name||r.svc,r.svc+(r.tracker?'':' · '+t('No location')),selected.includes(r.svc),phoneMatches(r,rp.q))).join('');
    return '<div class="rp"><span class="rp-count dk-sr" role="status">'+esc(t(selected.length===1?'{0} device selected':'{0} devices selected',selected.length))+'</span>'+(chosen?'<div class="dk-list">'+chosen+'</div>':'')
      +(recipients.length?'<button type="button" class="dk-add rp-add" data-rp-toggle data-focus-key="rp-add" aria-expanded="'+open+'">'+K.sign(open?'close':'plus')+'<span>'+esc(t(open?'Close the list':'Add a phone'))+'</span></button>'
        +'<div class="rp-drop"'+(open?'':' hidden')+'><label class="fld"><span>'+esc(t('Search devices'))+'</span><input type="search" data-rp-search data-focus-key="rp-search" value="'+esc(rp.q)+'" autocomplete="off"></label><div class="ac-list">'+gone+rows+'</div><p class="note" data-rp-none'+(recipients.some(r=>phoneMatches(r,rp.q))?' hidden':'')+'>'+esc(t('No device matches.'))+'</p></div>'
        :'<p class="note">'+esc(t('No Mobile App phone was found in Home Assistant.'))+'</p>')+'</div>';
  }
  function filterPhones(){
    const labels=[...root.querySelectorAll('.rp-drop .ac-phone')];let shown=0;
    for(const label of labels){const svc=label.querySelector('input').dataset.acPhone,hit=phoneMatches({svc,name:phoneName(svc)},rp.q);label.hidden=!hit;if(hit)shown++;}
    const none=root.querySelector('[data-rp-none]');if(none)none.hidden=shown>0;
  }
  const onKeyDown=event=>{
    if(!event.target.closest?.('.rp'))return;
    if(event.key==='Escape'&&rp.open){event.preventDefault();event.stopPropagation();rp={open:false,q:'',swap:''};paint();root.querySelector('[data-rp-toggle]')?.focus();return;}
    if(event.key==='Enter'&&event.target.dataset.rpSearch!==undefined){event.preventDefault();root.querySelector('.rp-drop .ac-phone:not([hidden]) input')?.click();}
  };
  /* BF-013: where a tap on a notification leads, chosen with Home Assistant's own navigation picker (every dashboard and
     page, or a typed path) and the card-only page. One element is kept across repaints. */
  const CARD_PAGE='/deepal-companion-card';
  let nav=null;
  function placeNavigation(){
    const slot=root.querySelector('[data-ac-navslot]');if(!slot||draft?.kind!=='delivery')return;
    if(!nav){
      nav=document.createElement('ha-selector');nav.hass=panel._hass;nav.selector={navigation:{}};nav.required=false;nav.label='';nav.dataset.acField='url';nav.setAttribute('aria-label',t('Open when tapped'));
      nav.addEventListener('value-changed',event=>{event.stopPropagation();if(dead||draft?.kind!=='delivery')return;draft.value.url=event.detail?.value||'';validate();syncNavigation();syncFooter();});
    }
    if((nav.value||'')!==draft.value.url)nav.value=draft.value.url;
    slot.append(nav);
  }
  function syncNavigation(){
    root.querySelector('[data-ac-cardpage]')?.setAttribute('aria-pressed',String(draft.value.url===CARD_PAGE));
    const now=root.querySelector('[data-ac-navnow]');if(now)now.textContent=!draft.value.url?t('Default page'):draft.value.url===CARD_PAGE?t('The card'):draft.value.url;
    const error=root.querySelector('[data-ac-naverr]');if(error){error.textContent=draft.errors?.url||'';error.hidden=!draft.errors?.url;}
  }
  function navigationMarkup(v,e){
    const error='<small data-ac-naverr class="ac-err"'+(e.url?'':' hidden')+'>'+esc(e.url||'')+'</small>';
    if(!customElements.get('ha-selector'))return '<label class="fld"><span>'+esc(t('Open when tapped'))+'</span><input data-ac-field="url" maxlength="161" value="'+esc(v.url)+'" placeholder="/deepal-companion"'+(e.url?' aria-invalid="true"':'')+'>'+error+'</label>';
    return '<div class="fld ac-nav"><span>'+esc(t('Open when tapped'))+'</span><div data-ac-navslot></div><div class="ac-chips"><button type="button" data-ac-cardpage aria-pressed="'+(v.url===CARD_PAGE)+'">'+esc(t('Card only page'))+'</button></div><small>'+esc(t('The dashboard page opened when you tap a notification. Empty opens the app’s default page.'))+'</small>'+error+'</div>';
  }
  function valetMarkup(){
    const v=draft.value,e=draft.errors||{};
    const row=(key,label)=>'<div class="ed-row"><span><strong>'+esc(t(label))+'</strong></span>'+sw('draft:'+key,t(label),!!v[key],false)+'</div>';
    return '<div class="ed-card">'+row('unlock','Unlock')+row('openings','Openings')
      +'<div class="ed-row"><span><strong>'+esc(t('Distance limit'))+'</strong></span>'+sw('draft:distance',t('Distance limit'),!!v.distance,false)+'</div>'
      +'<div class="fld"><div class="seg" role="group" aria-label="'+esc(t('Distance limit'))+'">'+[1,2,3,5,10].map(km=>'<button type="button" data-ac-set="distance_km" data-v="'+km+'" aria-pressed="'+(Number(v.distance_km)===km)+'"'+(v.distance?'':' disabled')+'>'+esc(valetLimitText(km))+'</button>').join('')+'</div>'+(e.distance_km?'<small class="ac-err">'+esc(e.distance_km)+'</small>':'')+'</div>'
      +row('battery','Battery drop')+'<p class="ac-foot-note">'+esc(t('Every 5% below the start. Not while charging.'))+'</p></div>'
      +'<p class="ac-foot-note">'+esc(t('Sent to the phones you chose in the Alert Center, only while Valet is active.'))+'</p>';
  }
  function paint(){
    if(dead)return;
    const focus=root.getRootNode().activeElement?.dataset?.focusKey||root.getRootNode().activeElement?.dataset?.acField;
    const keep=body.scrollTop;
    const tabs=[['overview','Overview '],['rules','Rules'],['delivery','Delivery'],['quiet','Quiet']];
    root.innerHTML=(editing||only?'':K.seg({cls:'ac-tabs',tabs:true,items:tabs.map(([k,l])=>[k,t(l)]),value:tab,label:t('Alert Center'),attr:'data-ac-tab'}))
      +(notice?'<p class="ed-err" role="alert">'+esc(notice)+'</p>':'')
      +'<section class="ac-sec" data-ac-view="'+(picker&&draft?'picker':editing?(['custom','precondition','live','valet'].includes(editing)?editing:'rule'):tab)+'"'+(busy?' aria-busy="true"':'')+'>'+(picker&&draft?pickerMarkup():editing==='precondition'?'<div data-ac-pc></div>':editing==='custom'?customMarkup():editing==='live'?liveMarkup():editing==='valet'?valetMarkup():editing?ruleMarkup():tab==='rules'?rulesMarkup():tab==='delivery'?deliveryMarkup():tab==='quiet'?quietMarkup():overviewMarkup())+'</section>';
    body.scrollTop=keep;
    if(editing==='precondition')placePrecondition();
    placeNavigation();
    if(focus){const node=root.querySelector('[data-focus-key="'+focus+'"],[data-ac-field="'+focus+'"]');try{node?.focus({preventScroll:true});}catch(_){}}
    syncFooter();
  }

  /* ---------- events ---------- */
  async function onClick(event){
    const node=event.target.closest('[data-ac],[data-ac-tab],[data-ac-rule],[data-ac-custom],[data-ac-set],[data-ac-action],[data-ac-adv],[data-ac-item],[data-ac-live],[data-ac-preset],[data-ac-var],[data-ac-icon],[data-rp-toggle],[data-rp-remove],[data-rp-swap],[data-ac-more],[data-ac-cardpage]');if(!node||dead)return;
    const act=node.dataset.ac;
    if(act==='draft-save'){await saveDraft();return;}
    if(act==='draft-cancel'){cancelDraft();return;}
    if(act==='custom-new'){newCustom();return;}
    if(act==='precondition'){openPrecondition();return;}
    if(act==='valet-open'){await openValet();return;}
    if(act==='hint-dismiss'){await dismissHint();return;}
    if(node.dataset.acPreset){await applyPreset(node.dataset.acPreset);return;}
    if(node.dataset.acLive){openLive(node.dataset.acLive);return;}
    if(act==='use-recommended'){
      /* Master on, exactly the three recommended alerts on, every other alert off; other settings untouched. Without a phone nothing is saved: the hint asks for one. */
      const phone=state.n.devices.length?state.n.devices[0]:phoneFor();
      if(!phone){recommendHint=true;setTab('delivery');return;}
      await save(next=>{if(!next.n.devices.length)next.n.devices=[phone];applyRecommended(next);});
      return;
    }
    if(node.dataset.acTab){setTab(node.dataset.acTab);if(node.dataset.acAnchor)showAnchor(node.dataset.acAnchor);return;}
    if(node.dataset.acRule){openRule(node.dataset.acRule);return;}
    if(node.dataset.acCustom){const rule=extraOf(node.dataset.acCustom);if(rule)openCustom(customDraft(rule,false));return;}
    if(node.dataset.acMore!==undefined){allRows.add(node.dataset.acMore);paint();return;}
    if(!draft)return;
    if(act==='nav-open'){navOpen=node.getAttribute('aria-expanded')!=='true';paint();return;}
    if(act==='delivery-test'){await testDelivery();return;}
    if(node.dataset.rpSwap!==undefined){rp={open:true,q:'',swap:node.dataset.rpSwap};paint();root.querySelector('[data-rp-search]')?.focus({preventScroll:true});return;}
    if(node.dataset.rpToggle!==undefined){rp={open:node.getAttribute('aria-expanded')!=='true',q:'',swap:''};if(!rp.open)recommendHint=false;paint();if(rp.open)root.querySelector('[data-rp-search]')?.focus({preventScroll:true});return;}
    if(node.dataset.rpRemove!==undefined){draft.value.devices=draft.value.devices.filter(x=>x!==node.dataset.rpRemove);validate();paint();root.querySelector('[data-rp-toggle]')?.focus({preventScroll:true});return;}
    if(node.dataset.acCardpage!==undefined){draft.value.url=draft.value.url===CARD_PAGE?'':CARD_PAGE;validate();if(nav)nav.value=draft.value.url;syncNavigation();syncFooter();return;}
    if(act==='icon-pick'){pickerBack=cc.holdPlace?.();picker={q:''};paint();return;}
    if(act==='picker-close'){picker=null;paint();pickerBack?.();return;}
    if(node.dataset.acIcon){setIcon(node.dataset.acIcon);return;}
    if(node.dataset.acVar){insertVar(node.dataset.acVar);return;}
    if(act==='live-test'){await liveTest(false);return;}
    if(act==='live-stop'){await liveTest(true);return;}
    if(act==='adv-open'){advOpen=!(advOpen||draft.value.adv?.on);paint();return;}
    if(act==='test'){await sendTest();return;}
    if(act==='why'){await explain();return;}
    if(act==='custom-dup'){duplicateCustom();return;}
    if(act==='custom-delete'){await deleteCustom();return;}
    if(act==='custom-replace'){const defs=advDefs();draft.value.built=true;draft.value.rows=defs.length?[{s:defs[0].k,v:defs[0].states[0][0],t:0}]:[];validate();paint();return;}
    if(node.dataset.acAdv){
      const adv=draft.kind==='custom'?draft.value:draft.value.adv,defs=advDefs(),i=Number(node.dataset.i);if(!adv)return;
      if(node.dataset.acAdv==='mode')adv.mode=node.dataset.v==='all'?'all':'any';
      else if(node.dataset.acAdv==='add'&&adv.rows.length<(NF.ADV_MAX||8)&&defs.length){const used=new Set(adv.rows.map(r=>r.s)),d=defs.find(x=>!used.has(x.k))||defs[0];adv.rows.push({s:d.k,v:d.states[0][0],t:0});}
      else if(node.dataset.acAdv==='remove')adv.rows.splice(i,1);
      validate();paint();return;
    }
    if(node.dataset.acItem){let list=[];try{list=NF.diagnosticChoices(panel._hass,panel.config,editing).map(([key])=>key);}catch(_){}const key=node.dataset.acItem,on=draft.value.items||list;const next=on.includes(key)?on.filter(x=>x!==key):[...on,key];draft.value.items=next.length===list.length?null:list.filter(x=>next.includes(x));paint();return;}
    if(node.dataset.acSet){draft.value[node.dataset.acSet]=node.dataset.acSet==='distance_km'?Number(node.dataset.v):node.dataset.v;validate();paint();return;}
    if(node.dataset.acAction){const a=node.dataset.acAction,list=draft.value.actions||[],order=draft.kind==='custom'?['dismiss','open','lock']:spec(editing).acts;draft.value.actions=order.filter(x=>x===a?!list.includes(a):list.includes(x));paint();}
  }
  function onInput(event,final){
    const target=event.target;if(dead||target.tagName==='HA-SELECTOR')return;
    if(target.dataset.rpSearch!==undefined){rp.q=target.value;filterPhones();return;}
    if(target.dataset.acPhone!==undefined)rp.open=true;
    if(target.dataset.acAdvf&&draft){
      const adv=draft.kind==='custom'?draft.value:draft.value.adv,row=adv?.rows?.[Number(target.dataset.i)];if(!row)return;
      const f=target.dataset.acAdvf;
      if(f==='s'){row.s=target.value;const d=advDefs().find(x=>x.k===row.s);row.v=d?d.states[0][0]:row.v;}
      else if(f==='v')row.v=target.value;
      else row.t=target.value===''?NaN:Number(target.value);
      validate();if(final||f!=='t')paint();else syncFooter();return;
    }
    if(target.dataset.acPhone!==undefined&&draft?.kind==='custom'){choosePhone(target.dataset.acPhone,target.checked);validate();paint();return;}
    if(target.dataset.acPhone!==undefined&&draft?.kind==='delivery'){if(!final)return;choosePhone(target.dataset.acPhone,target.checked);validate();paint();return;}
    if(target.dataset.acSearch!==undefined&&picker){picker.q=target.value;const grid=root.querySelector('[data-ac-icongrid]'),m=iconMatches(picker.q);if(grid){const cur=iconOf();grid.innerHTML=(m.typed?[m.typed]:[]).concat(m.list).map(name=>'<button type="button" data-ac-icon="'+esc(name)+'" aria-pressed="'+(name===cur)+'" aria-label="'+esc(name.slice(4))+'"><ha-icon icon="'+esc(name)+'" aria-hidden="true"></ha-icon><span>'+esc(name.slice(4))+'</span></button>').join('')||'<p class="note">'+esc(t('No icon found. Type a Material Design icon name to use it.'))+'</p>';}return;}
    const key=target.dataset.acField;if(!key||!draft)return;
    const numeric=['delay','repeat','max','thr','wait'].includes(key)||(draft.kind==='live'&&liveNums(liveKind).some(row=>row.key===key));
    draft.value[key]=key==='thr'?limitOf(spec(editing)).keep(target.value===''?NaN:Number(target.value)):numeric?(target.value===''?NaN:Number(target.value)):key==='title'||key==='text'?kept(target.value):target.value;
    validate();
    if(key==='thr'){const out=target.parentElement?.querySelector('output');if(out)out.textContent=target.value+' '+thrText(spec(editing),spec(editing).thr.unit);target.style.setProperty('--p',rangePct(target.value,limitOf(spec(editing))));}
    /* BF-012: a repaint would replace the time field while its picker is open, so only what depends on it changes */
    if(draft.kind==='quiet'&&(key==='from'||key==='to')){syncQuiet();syncFooter();return;}
    if(final||key==='repeat'||draft.kind==='quiet')paint();else syncFooter();
  }
  async function onToggle(event){
    const target=event.target,key=target.dataset.acToggle;if(!key||dead)return;
    const on=!!target.checked;
    if(key==='draft:adv'){if(draft){const e=draft.value;e.adv={...(e.adv||{mode:'any',rows:[]}),on};if(on&&!e.adv.rows.length){try{e.adv.rows=NF.advDefault(panel._hass,panel.config,e.delay,e.wait);}catch(_){e.adv.rows=[];}}advOpen=true;validate();paint();}return;}
    if(key.startsWith('draft:')){if(draft){draft.value[key.slice(6)]=on;validate();paint();}return;}
    if(busy){target.checked=!on;return;}
    target.disabled=true;
    if(key==='master')await save(next=>{next.n.on=on;});
    else if(key.startsWith('live:')){const kind=key.slice(5);await save(next=>{if(kind==='charging')next.live={...next.live,enabled:on};else next.liveMore={...next.liveMore,['live_'+kind]:{...next.liveMore['live_'+kind],enabled:on}};});}
    else if(key.startsWith('rule:')){const id=key.slice(5);await save(next=>{next.n.events[id]={...next.n.events[id],on};});}
    else if(key.startsWith('extra:')){const id=key.slice(6);await save(next=>{next.extras=next.extras.map(rule=>rule.id===id?{...rule,enabled:on}:rule);});}
  }
  /* the notification language is one saved value for the whole integration (not part of a rule draft): it is read once and written by its own select */
  async function saveLanguage(select){
    const before=lang;select.disabled=true;
    try{lang=(await panel.request('notification_language_set',{language:select.value},{vehicle_id:'',view_id:''})).language;panel.status?.(t('Saved.'),'success');}
    catch(error){lang=before;select.value=before;panel.status?.(error.message||String(error),'error');}
    finally{if(select.isConnected)select.disabled=false;}
  }
  const onFold=event=>{const key=event.target?.dataset?.acCat;if(!key||dead)return;if(event.target.open)openGroups.add(key);else openGroups.delete(key);};
  const onChange=event=>{if(event.target.dataset?.acLang!==undefined)saveLanguage(event.target);else if(event.target.dataset?.acToggle)onToggle(event);else onInput(event,true);};
  const onInputLive=event=>onInput(event,false);
  /* Which message field was last used, so a placeholder button writes where the cursor was; the button never takes the focus. */
  const onFocusIn=event=>{const key=event.target?.dataset?.acField;if(key==='title'||key==='text')lastField=key;};
  const onPointerDown=event=>{if(event.target.closest?.('[data-ac-var]'))event.preventDefault();};
  root.addEventListener('click',onClick);root.addEventListener('change',onChange);root.addEventListener('input',onInputLive);root.addEventListener('focusin',onFocusIn);root.addEventListener('mousedown',onPointerDown);root.addEventListener('keydown',onKeyDown);root.addEventListener('toggle',onFold,true);
  function destroy(){
    if(dead)return;dead=true;
    root.removeEventListener('click',onClick);root.removeEventListener('change',onChange);root.removeEventListener('input',onInputLive);root.removeEventListener('focusin',onFocusIn);root.removeEventListener('mousedown',onPointerDown);root.removeEventListener('keydown',onKeyDown);root.removeEventListener('toggle',onFold,true);nav=null;
    footer?.removeEventListener('click',onClick);footer?.remove();footer=null;draft=null;dropPrecondition();
  }
  if(tab!=='overview'){const first=tab;tab='overview';setTab(first);if(options.focus==='live')showAnchor('live');}else paint();
  cc.req('user_hint_get',{}).then(r=>{hintDismissed=r?.dismissed!==false;if(!dead&&!editing&&tab==='overview'&&!hintDismissed&&needsStart())paint();}).catch(()=>{hintDismissed=true;});
  panel.request('notification_language_get',{},{vehicle_id:'',view_id:''}).then(r=>{lang=r.language||'auto';if(!dead&&!editing&&tab==='delivery'&&!handle.dirty)paint();}).catch(()=>{lang=null;});
  loadValet().then(()=>{if(!dead&&!editing&&tab==='rules')paint();});
  return handle;
}
