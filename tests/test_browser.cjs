const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const steadyClock=require("./steady_clock.cjs"),picture=require("./picture.cjs");
/* Run a test module and name it in the failure, so a red run points at the module that broke. */
function runStandalone(name){require('child_process').execFileSync(process.execPath,[require('path').join(__dirname,name)],{stdio:'inherit'});}
async function runModule(page,name){try{await require("./"+name)(page);}catch(error){error.message="["+name+"] "+error.message;throw error;}}
const base=process.env.FRONTEND_DIR?path.resolve(process.env.FRONTEND_DIR):path.resolve(__dirname,"../custom_components/deepal_companion/frontend");
/* Only the default run compares the bundle with its source, once and before any browser starts: an old build is then one clear
   failure and not one in every *_ONLY run. "Generated files match the source" (scripts/validate.py, CI) stays the full check. */
const defaultRun=!Object.keys(process.env).some(name=>/_ONLY$/.test(name)&&process.env[name])&&!process.env.PREVIEW_MODULE&&!process.env.AUDIT_SCRIPT;
/* BROWSER_PART=<name> runs one part of the default run on a browser and a page of its own; validate.py runs the parts side by side.
   Without it every part runs, in this order. The names are checked below, so a wrong one fails instead of testing nothing. */
const PARTS=["start","tiles","charging","notify","settings","panel","chargers","seats","miles"],PART=process.env.BROWSER_PART||"";
if(PART&&(!defaultRun||!PARTS.includes(PART)))throw Error("Unknown BROWSER_PART or used with an *_ONLY switch: "+PART);
const part=name=>{if(!PARTS.includes(name))throw Error("Part not listed: "+name);return !PART||PART===name;};
if(defaultRun&&!process.env.RUNNER_SELFTEST_FAIL)compareWithSource();
function compareWithSource(){
 const original=fs.readFileSync(path.resolve(__dirname,"../source/card.js"),"utf8").replace(/\r\n/g,"\n").replace(/\/\*@include ui\/road-scene\.js\*\//,()=>fs.readFileSync(path.resolve(__dirname,"../source/ui/road-scene.js"),"utf8").replace(/\r\n/g,"\n").replace(/\n$/,"")),built=fs.readFileSync(base+"/companion-card.js","utf8");
 // The retained rendering/settings code must be byte-identical after namespace substitution.
 function normalize(s){return s.replaceAll("deepal-s05-card","deepal-companion-card").replaceAll("deepal-s05-settings","deepal-companion-settings").replaceAll("__DEEPAL_S05_","__DEEPAL_COMPANION_");}
 for(const [a,b]of [["const SKY_PH","class DeepalS05Card"],["class DeepalS05Settings","/* ───────────────────────── HA editor"],["  _applyTop()","  disconnectedCallback()"],["  _build()","const normPath"]]){
  const i=original.indexOf(a),j=original.indexOf(b,i+1);if(i>=0&&j>i)assert(built.includes(normalize(original.slice(i,j))),"Retained UI changed: "+a);
 }
}
let runnerFinished=false,cleanupFailed=false;
function finishRunner(code){
 if(runnerFinished)return;runnerFinished=true;
 try{server.closeAllConnections?.();}catch(_){/* older Node */}
 try{server.close();}catch(_){/* already closed */}
 /* Let a short module's console output reach the pipe before the hard exit. */
 setTimeout(() => process.exit(code), 50);
}
/* A hung module fails the job instead of blocking CI forever. RUNNER_WATCHDOG_MS shortens it for the
   controlled exit-code check (tests/test_runner_exit.cjs); the default stays 20 minutes. */
const watchdogMs=Number(process.env.RUNNER_WATCHDOG_MS)>0?Number(process.env.RUNNER_WATCHDOG_MS):20*60*1000;
const watchdog=setTimeout(()=>{console.error("TEST TIMEOUT: the browser suite did not finish within "+watchdogMs+" ms");finishRunner(1);},watchdogMs);
watchdog.unref();
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,"http://localhost"),relative=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice("/deepal_companion/frontend/".length):null;
 if(relative!==null){const file=path.resolve(base,relative);if(!file.startsWith(base+path.sep)){res.writeHead(403);res.end();return;}if(fs.existsSync(file)){res.setHeader("Content-Type",file.endsWith(".js")?"text/javascript; charset=utf-8":file.endsWith(".css")?"text/css; charset=utf-8":file.endsWith(".svg")?"image/svg+xml":file.endsWith(".woff2")?"font/woff2":"image/webp");res.end(fs.readFileSync(file));return;}res.writeHead(404);res.end();return;}
 res.setHeader("Content-Type","text/html; charset=utf-8");res.end('<html><head><style>body{margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a}#cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;padding:16px}ha-card{display:block}button{font:inherit}</style></head><body><div id="cards"></div><div id="editor"></div><div id="panel"></div></body></html>');
});
(async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
   const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||undefined});
 try {
  /* Controlled failure for the DR-03 exit-code check: nothing is tested, the run must still end as failed. */
  if(process.env.RUNNER_SELFTEST_FAIL)throw new Error("injected failure: the runner must exit nonzero");
  const errors=[]; /* page errors of every page this run opens */
  /* A new page with the mocked Home Assistant and the three built cards. */
  const openCards=async()=>{
  const page=await browser.newPage({viewport:{width:1440,height:1050},...(process.env.ENERGY_COST_ONLY?{timezoneId:"Pacific/Honolulu"}:{})});page.on("pageerror",e=>{errors.push(e.message);console.error("BROWSER:",e.stack);});await steadyClock(page);
  /* A missing element must fail a module, never leave the runner alive forever. */
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(20000);
  await page.addInitScript(()=>{try{localStorage.setItem('deepal-companion-settings-sections','"all"');}catch(e){}}); /* the settings sections start open in the tests; test_settings_sections.cjs checks the default */
  await page.goto("http://127.0.0.1:"+server.address().port);
  /* The harness has no Home Assistant frontend, so it defines the same <ha-icon> element the panel uses, with the real
     Material Design paths of the icons this suite shows. Screenshots therefore show glyphs, not empty placeholders. */
  if (process.env.LAYOUT_SHOTS) await page.evaluate(paths => {
    if (customElements.get('ha-icon')) return;
    customElements.define('ha-icon', class extends HTMLElement {
      static get observedAttributes() { return ['icon']; }
      connectedCallback() { this.render(); }
      attributeChangedCallback() { this.render(); }
      render() {
        if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
        const name = (this.getAttribute('icon') || '').replace(/^mdi:/, ''), d = paths[name];
        /* Sizing lives in :host rules, not inline styles, so a component's own width rule still applies as in Home Assistant. */
        this.shadowRoot.innerHTML = '<style>:host{display:inline-flex;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px);line-height:0}</style>'
          + (d ? '<svg viewBox="0 0 24 24" width="100%" height="100%" style="display:block;fill:currentColor"><path d="' + d + '"></path></svg>' : '');
      }
    });
  }, require('./fixtures/mdi_paths.json'));
  await page.evaluate(()=>{
    window.activeIntervals=new Set();const original=setInterval,clear=clearInterval;
    window.setInterval=(...args)=>{const id=original(...args);activeIntervals.add(id);return id;};
    window.clearInterval=id=>{activeIntervals.delete(id);clear(id);};
  });
  await page.addScriptTag({path:path.resolve(__dirname,"ha_selector_double.js")});
  await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
  await page.evaluate(()=>{
   const now=new Date().toISOString(),state=(value,attributes={})=>({state:String(value),attributes,last_changed:now,last_updated:now});
   const states={};
   for(const [key,val]of Object.entries({battery_level:79,remaining_range:95,fuel_range:498,fuel_level:53,total_odometer:2811,inside_temperature:26,outside_temperature:22,cabin_humidity:9,ac_charge_current:0,dc_charge_current:0,power_status:"off",license_plate:"TEST",last_updated:now,remaining_charge_time_h_mm:"00:00"}))states["sensor.s05_"+key]=state(val,{unit_of_measurement:key==="battery_level"||key==="fuel_level"?"%":key.includes("range")?"km":key.includes("current")?"A":""});
   states["lock.s05_doors"]=state("locked");states["cover.s05_windows"]=state("closed");states["cover.s05_trunk"]=state("closed");states["climate.s05_cabin_climate"]=state("off",{temperature:22,current_temperature:26,min_temp:16,max_temp:30,hvac_modes:["off","heat_cool"],supported_features:385});
   for(const k of ["front_left_door","front_right_door","rear_left_door","rear_right_door","hood","trunk","charger_plugged","charging","cloud_connection","climate_on","position_lamp","low_beam","high_beam","front_left_window_open","front_right_window_open","rear_left_window_open","rear_right_window_open"])states["binary_sensor.s05_"+k]=state(k==="cloud_connection"?"on":"off");
   for(const wheel of ["front_left","front_right","rear_left","rear_right"]){states["sensor.s05_"+wheel+"_tire_pressure"]=state(2.95,{unit_of_measurement:"bar"});states["binary_sensor.s05_"+wheel+"_tire_alarm"]=state("off");}
   for(const side of ["front_left","front_right"])for(const fn of ["seat_heating_level","seat_ventilation_level"])states["number.s05_"+side+"_"+fn]=state(0,{min:0,max:3,step:1});
   states["switch.s05_steering_wheel_heating"]=state("off");
   states["sensor.s05_battery_level"].attributes.friendly_name="S05 Battery level";states["binary_sensor.s05_charger_plugged"].attributes.friendly_name="S05 Charger plugged in";for(const[id,obj]of Object.entries(states))obj.entity_id=id;window.calls=[];window.apiCalls=[];window.serviceCalls=[];window.subscribers=[];
   window.dashboardConfigs={lovelace:{views:[{title:'Home',cards:[{type:'markdown',content:'Keep this card'}]}]},phone:{views:[{title:'Car',type:'sections',sections:[{type:'grid',cards:[{type:'markdown',content:'Keep section'}]}]}]},auto:{strategy:{type:'original-states'}}};
   window.viewNames={};window.views={mobile:{car_color:"black",hero_style:"carview"},tablet:{car_color:"white",hero_style:"carview"},energy:{car_color:"silver",hero_style:"carview"}};
   window.common={prefix:"s05",entities:{"sensor.battery_level":"sensor.s05_battery_level"}};
   window.costs={profiles:[{id:"home",name:"Home",price:.22,free:false,source:"battery",efficiency:90},{id:"work",name:"Work",price:null,free:true,source:"battery",efficiency:90},{id:"free",name:"Free",price:null,free:true,source:"battery",efficiency:90},{id:"ionity",name:"Ionity",price:null,free:false,source:"battery",efficiency:90},{id:"public",name:"Public",price:null,free:false,source:"battery",efficiency:90}],sessions:{}};
   /* TEST DOUBLE of the backend's expenses_get (pricing.expense_summary, tested for real in tests/test_expenses.py): the same shape from the
      mocked charging dashboard and refuelling list, so the cards can be tested on what they show. Days come from the open Control Center when there is one. */
   window.__fakeExpenses=(d,charging,fuel,center)=>{const fin=v=>typeof v==="number"&&isFinite(v),p=charging?.period||{},hasFuel=!!fuel&&fuel.available!==false,cur=window.testHass?.config?.currency||"EUR";
     const el={sessions:p.sessions||0,paid_sessions:p.paid_sessions||0,free_sessions:p.free_sessions||0,unpriced:p.unpriced||0,energy:p.energy||0,paid_energy:p.paid_energy||0,free_energy:p.free_energy||0,cost:fin(p.cost)?p.cost:0,currency:cur};
     el.average_paid_price=el.paid_sessions&&el.paid_energy>0?el.cost/el.paid_energy:null;
     const kept=hasFuel?(fuel.rows||[]).filter(r=>!r.deleted&&r.status!=="dismissed"):[],priced=kept.filter(r=>fin(r.total)&&r.litres),sm=fuel?.summary;
     const fuelCurrencies=new Set(priced.map(r=>r.currency||cur)),fuelMixed=fuelCurrencies.size>1;
     const fz=!hasFuel?null:sm?{count:sm.count||0,litres:sm.litres||0,cost:sm.count&&!fuelMixed?(sm.cost??null):null,unpriced:sm.unpriced_count||0,average_price:fuelMixed?null:(sm.average_price??null),currency:fuelMixed?null:([...fuelCurrencies][0]||cur)}
       :{count:kept.length,litres:kept.reduce((a,r)=>a+(r.litres||0),0),cost:priced.length&&!fuelMixed?priced.reduce((a,r)=>a+r.total,0):null,unpriced:kept.filter(r=>!fin(r.total)).length,average_price:null,currency:fuelMixed?null:([...fuelCurrencies][0]||cur)};
     const fc=fz&&fin(fz.cost)?fz.cost:0,mixed=!!(fz&&(fuelMixed||(fc&&fz.currency!==cur))),unknown=el.unpriced+(fz?fz.unpriced:0),amount=mixed?null:Math.round((el.cost+fc)*1e4)/1e4;
     const state=mixed?"mixed":unknown?(amount?"partial":"unknown"):amount?"priced":el.sessions?"free":"none";
     const key=t=>center?center.dayKey(t):Math.floor(t/864e5)*864e5,range={start:Date.parse(d.start_time),end:Date.parse(d.end_time)},days=new Map();
     const bin=k=>{let b=days.get(k);if(!b){b={day:String(k),s:k,elec:0,fuel:0,n_elec:0,n_fuel:0,unknown_elec:0,unknown_fuel:0,foreign_fuel:0};days.set(k,b)}return b};
     if(center)for(const k of center.periodDays(range))bin(k);
     for(const r of charging?.chart_rows||[]){if(r.s<range.start||r.s>range.end)continue;const b=bin(key(r.s));b.n_elec=1;if(fin(r.pricing?.cost))b.elec+=r.pricing.cost;if((r.split?.unpriced||0)>0||r.unpriced_sessions>0)b.unknown_elec=1}
     for(const r of kept){const t=Number(r.t??r.time);if(!(t>=range.start&&t<=range.end))continue;const b=bin(key(t));b.n_fuel++;if((r.currency||cur)!==cur)b.foreign_fuel++;else if(fin(r.total))b.fuel+=r.total;else b.unknown_fuel++}
     return {currency:cur,electricity:el,fuel:fz,total:{amount,unknown,complete:!unknown&&!mixed,state,mixed,currency:mixed?null:cur},days:[...days.values()].sort((a,b)=>a.s-b.s)}};
   let revision=0;const shared=new Set(["battery_kwh","prefix","entities","powertrain","fuel_max"]);
   const publish=()=>queueMicrotask(()=>window.subscribers.forEach(fn=>fn({vehicle_id:'car'})));
   const reminder=()=>{const p=window.promptFixture;if(!p||(window.dismissedPrompts||[]).includes(p.id)||window.costs.sessions[String(Math.round(p.s/1000))]?.profile)return null;return {...p,profiles:window.costs.profiles};};
   const config=m=>({vehicle_id:"car",view_id:m.view_id||"mobile",view_name:window.viewNames[m.view_id]||m.view_id||"mobile",revision:[revision,revision],config:{...window.views[m.view_id||"mobile"],...window.common},charge_prompt:reminder()});
   const hass=window.testHass={locale:{language:"en"},language:"en",user:{id:"admin",is_admin:true},states,entities:{},devices:{},services:{notify:{mobile_app_phone:{}},lock:{lock:{},unlock:{}},cover:{open_cover:{},close_cover:{}},climate:{set_temperature:{},turn_on:{},turn_off:{}}},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},
    connection:{subscribeMessage:async(fn,m)=>{window.subscribers.push(fn);return ()=>{window.subscribers=window.subscribers.filter(f=>f!==fn);};}},
    callService:async(...args)=>{window.serviceCalls.push(args);const [domain,service,data]=args; /* like the car: no temperature while off without a mode */
      if(domain==="climate"&&service==="set_temperature"&&!data?.hvac_mode&&window.testHass?.states[data?.entity_id]?.state==="off")throw Error("The climate is off");},callApi:async(...args)=>{window.apiCalls.push(args);return {};},
    callWS:async m=>{
     if(!m.__inner)window.calls.push(m);
     if(m.type==="config/entity_registry/list")return [];if(m.type==="config/device_registry/list")return [];
     if(m.type==="history/history_during_period"){
      if(window.recorderFails)throw Error("Recorder unavailable");
      if(window.recorderOnly){const t=(window.sessionStart??=Date.now()-4*36e5)-2*864e5;return {"sensor.s05_battery_level":[{lu:t/1000,s:"20"},{lu:(t+36e5)/1000,s:"60"}],"sensor.s05_ac_charge_current":[{lu:t/1000,s:"8"},{lu:(t+36e5)/1000,s:"0"}],"sensor.s05_dc_charge_current":[{lu:t/1000,s:"0"}]};}
      return {};
     }
     if(m.type==='lovelace/dashboards/list')return [{url_path:'phone',title:'Phone dashboard',mode:'storage'},{url_path:'auto',title:'Automatic',mode:'storage'},{url_path:'yaml',title:'YAML dashboard',mode:'yaml'}];
     if(m.type==='lovelace/config')return structuredClone(window.dashboardConfigs[m.url_path||'lovelace']);
     if(m.type==='lovelace/config/save'){window.dashboardConfigs[m.url_path||'lovelace']=structuredClone(m.config);return {};}
     /* Per-user saved choices (the custom date range and the card's own settings) live in the Home Assistant user data. */
     if(m.type==='frontend/get_user_data')return {value:window.userData&&window.userData[m.key]};
     if(m.type==='frontend/set_user_data'){window.userData=window.userData||{};window.userData[m.key]=structuredClone(m.value);return {};}
     if(m.type!=="deepal_companion/request")return {};
     /* The canonical custom range: two inclusive calendar days resolved to one epoch-seconds window, like date_range.py. */
     if(m.op==="date_range"){const d=m.data||{},a=Date.parse(d.from+'T00:00:00Z'),b=Date.parse(d.to+'T00:00:00Z');if(!Number.isFinite(a)||!Number.isFinite(b)||b<a)throw Error('The end date is before the start date.');if(b>Date.now())throw Error('Future dates are not available.');return {from:d.from,to:d.to,start:a/1000,end:(b+864e5)/1000,days:(b-a)/864e5+1};}
     if(window.pageMocks?.[m.op])return window.pageMocks[m.op](m.data||{});if(m.op==="notifications_get"&&window.notificationUnavailable)throw Error("Unknown Companion operation");
     if(!window.activityRows)window.activityRows=Array.from({length:12},(_,i)=>({id:i.toString(16).padStart(32,'0'),time:Date.now()/1000-i*3600,rule_id:'charge_done',name:'Charging complete',title:'Deepal S05 · Charging complete',message:'Battery 67%, range 81 km.',icon:'mdi:battery-check-outline',status:'test',deliveries:[{device:'notify.replacement_phone',status:'accepted'}]}));
     const activityPage=(limit=5,before=null)=>{const start=before?window.activityRows.findIndex(row=>row.id===before)+1:0,rows=structuredClone(window.activityRows.slice(start,start+limit)),has_more=start+rows.length<window.activityRows.length;return {rows,total:window.activityRows.length,has_more,next_before:has_more?rows.at(-1)?.id:null};};
     if(m.op==='notifications_unread'){(window.unreadCalls??=[]).push(m.data||{});if(m.data?.mark)window.unread=0;return {unread:window.unread??2};}
     if(m.op==='notifications_explain'){(window.explainCalls??=[]).push(m.data);return {rule_id:m.data.rule_id,name:'Unlocked vehicle',verdict:'waiting',summary:'Not sent yet: a condition is not true.',retry_in:null,checked:1,steps:[{id:'check0',status:'pass',title:'Doors are unlocked',detail:'Now: unlocked (changed 3 min ago)',help:'Help for the doors line.'},{id:'check1',status:'block',title:'Power status is off',detail:'Now: on (changed 12 min ago)',help:'Help for the power line.'},{id:'delay',status:'wait',title:'Delay',detail:'2 min left'}]};}
     if(m.op==="user_hint_get")return {dismissed:window.hintDismissed!==false};
     if(m.op==="user_hint_dismiss"){(window.hintCalls??=[]).push(m.data);window.hintDismissed=true;return {dismissed:true};}
     if(m.op==="update_rate_get")return {seconds:window.updateRate||0};
     if(m.op==="update_rate_set"){if(!window.testHass.user.is_admin)throw Error("Administrator access is required to change the data update rate");if(![0,300,600].includes(m.data?.seconds))throw Error("Unknown update rate");window.updateRate=m.data.seconds;return {seconds:window.updateRate};}
     if(m.op==="notification_language_get")return {language:window.notificationLanguage||"auto"};
     if(m.op==="notification_language_set"){if(!window.testHass.user.is_admin)throw Error("Administrator access is required to change the notification language");const allowed=["auto","en","el","de","es","it"];if(!allowed.includes(m.data?.language))throw Error("Unknown language");window.notificationLanguage=m.data.language;return {language:window.notificationLanguage};}
     if(m.op==="notifications_get"){const activity=activityPage();return {live_supported:true,value:structuredClone(window.localNotifications||{enabled:false,rules:[]}),history:activity.rows,activity,recipients:[{svc:'notify.replacement_phone',name:'Current iPhone',tracker:'device_tracker.current_phone',legacy_service:'mobile_app_phone'},{svc:'notify.another_users_android',name:'Another user’s Android',tracker:'',legacy_service:'mobile_app_android'}]};}
     if(m.op==='notifications_history'){window.activityRequests=(window.activityRequests||0)+1;return activityPage(m.data.limit,m.data.before);}
     if(m.op==='notifications_history_delete'){window.activityRows=m.data.all?[]:window.activityRows.filter(row=>row.id!==m.data.id);return activityPage();}
     if(m.op==='notifications_live_test'||m.op==='notifications_live_stop_test'){window.liveRequests=(window.liveRequests||[]).concat(structuredClone(m));return {ended:m.op==='notifications_live_stop_test',deliveries:m.data.value.devices.map(device=>({device,status:'accepted'}))};}
     if(m.op==="notifications_set"){window.localNotifications=structuredClone(m.data.value);return {value:structuredClone(window.localNotifications)};}
     if(m.op==="notifications_preview"||m.op==="notifications_test"){if(m.op==="notifications_test")window.localTestSends=(window.localTestSends||0)+1;return {active:false,title:m.data.rule.title,message:m.data.rule.message,deliveries:m.data.rule.devices.map(device=>({device,status:'accepted'}))};}
     if(m.op==='sessions_import'){if(m.data.sync_complete)window.forceRecorderSync=false;window.importedRows=window.importedRows||[];for(const row of m.data.rows)if(!window.importedRows.some(r=>r.s===row.s))window.importedRows.push({...row,live:false});return {imported:m.data.rows.length};}
     if(m.op==='sessions_page'){
       const sort=m.data.sort||'newest',compare=(a,b)=>{if(sort==='oldest')return a.s-b.s;if(sort==='newest')return b.s-a.s;const ac=a.pricing?.cost,bc=b.pricing?.cost;if(ac==null||bc==null)return (ac==null)-(bc==null)||b.s-a.s;return (sort==='highest'?bc-ac:ac-bc)||b.s-a.s;};
       const rows=(window.pageRows||await hass.callWS({...m,op:'sessions',data:{}})).map(r=>{const assignment=window.costs.sessions[String(Math.round(r.s/1000))]||r.assignment,id=assignment?.profile?.id;const liveCost=(row,a)=>{if(!a?.profile)return {energy:null,cost:null,source:'battery',estimated:true,cost_estimated:false};const eff=(a.profile.efficiency||100)/100,energy=a.energy??(Math.max(0,row.to-row.from)*(a.capacity||row.capacity||18.4)/100/eff),cost=a.total!=null?a.total:a.profile.free?0:a.profile.price!=null?a.profile.price*energy:null;return {energy,cost,source:'battery',estimated:a.energy==null,cost_estimated:a.total==null&&!a.profile.free&&cost!==null,free:!!a.profile.free&&a.total==null};};return {...r,assignment,...(r.live?{pricing:liveCost(r,assignment)}:{}),profile_removed:!!id&&id!=='manual'&&!window.costs.profiles.some(p=>p.id===id)};}).filter(r=>!m.data.location||(m.data.location==='__unset__'?!r.assignment?.profile?.id:r.assignment?.profile?.id===m.data.location)).sort(compare);
       const cursor=m.data.before==null?null:typeof m.data.before==='object'?{s:m.data.before.start,pricing:{cost:m.data.before.cost}}:{s:m.data.before};
       const filtered=cursor?rows.filter(row=>compare(row,cursor)>0):rows,items=filtered.slice(0,m.data.limit),hasMore=filtered.length>items.length,last=items.at(-1);
       return {sort,curves_synced:1,recorder_synced:window.forceRecorderSync?0:Date.now()/1000,rows:structuredClone(items),total:rows.length,locations:window.costs.profiles.map(p=>({id:p.id,name:p.name})),has_more:hasMore,next_before:hasMore?(['highest','lowest'].includes(sort)?{start:last.s,cost:last.pricing?.cost??null}:last.s):null};
     }
     if(m.op==='session_curve')return {start:Date.now()-3600000,end:Date.now(),session_id:m.data.session_id,series:{ac:[{lu:(Date.now()-3600000)/1000,s:'8'},{lu:(Date.now()-1800000)/1000,s:'16'}],dc:[],battery:[]}};
     if(m.op==='charging_dashboard'){const rows=(window.pageRows||await hass.callWS({...m,op:'sessions',data:{}})).filter(r=>!r.live).map(r=>{const receipt=window.costs.sessions[String(Math.round(r.s/1000))];if(!receipt)return r;const energy=receipt.energy??receipt.kwh??r.kwh,profile=receipt.profile,cost=receipt.total??(profile.free?0:profile.price==null?null:profile.price*energy);return {...r,pricing:{energy,cost,estimated:receipt.energy==null,source:profile.source||'battery',free:profile.free===true&&receipt.total==null}};}),priced=rows.filter(r=>r.pricing?.cost!=null);return {total:rows.length,priced:priced.length,unpriced:rows.length-priced.length,cost:priced.reduce((sum,r)=>sum+r.pricing.cost,0),energy:rows.reduce((sum,r)=>sum+(r.pricing?.energy??r.kwh??0),0),battery_estimated:rows.filter(r=>r.pricing?.estimated&&r.pricing?.source==='battery').length,period:(()=>{const priced=rows.filter(r=>r.pricing?.cost!=null),free=priced.filter(r=>r.pricing.free===true);return {sessions:rows.length,paid_sessions:priced.length-free.length,free_sessions:free.length,unpriced:rows.length-priced.length,cost:priced.reduce((n,r)=>n+r.pricing.cost,0),energy:rows.reduce((n,r)=>n+(r.pricing?.energy??r.kwh??0),0),paid_energy:null,free_energy:null};})(),chart_rows:(()=>{/* the backend's real shape: one row per UTC day (s = the day start), the day's priced cost and energy, kWh split by price state */const days=new Map();for(const r of rows){const d=new Date(r.s);d.setUTCHours(0,0,0,0);const b=days.get(d.getTime())||{s:d.getTime(),live:false,pricing:{energy:0,cost:0},split:{paid:0,free:0,unpriced:0}},cost=r.pricing?.cost,kwh=r.pricing?.energy??r.kwh??0;b.split[cost==null?'unpriced':cost===0?'free':'paid']+=kwh;b.pricing.energy+=kwh;if(cost!=null)b.pricing.cost+=cost;days.set(b.s,b);}return [...days.values()];})()};}
     /* read-only defaults, so a page that opens a feature this file does not exercise does not hit "Unknown mocked operation" */
     if(m.op==="refuel_list")return {available:true,rows:[],summary:{count:0,litres:0,cost:0,unpriced_count:0,average_price:null},total:0};
     if(m.op==="expenses_get"){const d=m.data||{},dash=await hass.callWS({...m,__inner:1,op:"charging_dashboard",data:d}),fuel=await hass.callWS({...m,__inner:1,op:"refuel_list",data:d});return window.__fakeExpenses(d,dash,fuel,document.querySelector("deepal-companion-panel")?.shadowRoot?.querySelector("deepal-companion-control-center"))}
     if(m.op==="precondition_get")return {config:{notify:{enabled:false,devices:[],live:true,events:{}},scheduling_enabled:true,default_temperature:21,default_duration:15,schedules:[],battery:{enabled:false}},state:{status:'IDLE'},climate:{on:false,target:22},battery:{soc:null,blocked:null},upcoming:[],comfort_options:null,history:[],estimated_remaining:null,max_minutes:30,now:Date.now()/1000,recipients:[]};
     if(m.op==="charger_limit_get")return {config:{mode:'off',device_id:null,control:null,on_stops:true,power:null,energy:null,profile:'auto',stop_option:null,start_option:null,start_button:null,status:null},phase:'off',target:null,soc:null,plugged:false,charging:false,control:null,device:null,failed:null,failed_reason:null,last:null,engaged:false,now:Date.now()/1000,power_w:null,energy_kwh:null,target_full:false,control_guess:false,command:null,test:null,devices:[],entities:[],all_controls:[],power_sensors:[],energy_sensors:[]};
     if(m.op==="layout_get")return {layout:window.layoutValue?structuredClone(window.layoutValue):null};
     if(m.op==="layout_set"){if(window.failLayoutSave)throw Error("Simulated layout save failure");if(m.data.category){const base=window.layoutValue||{schema_version:1,mobile_order:[],desktop_order:[]};window.layoutValue=Object.assign({},base,{[m.data.category+"_order"]:structuredClone(m.data.order)});}else{window.layoutValue=structuredClone(m.data.value);}return {layout:structuredClone(window.layoutValue)};}
     if(m.op==="list")return [{id:"car",name:"Deepal S05",config:window.common,views:Object.keys(window.views).map(id=>({id,name:window.viewNames[id]||id,revision}))}];
     if(m.op==="config_get"){const value=structuredClone(config(m));if(window.delayGet?.[m.view_id])await new Promise(r=>setTimeout(r,window.delayGet[m.view_id]));return value;}
     if(m.op==="config_patch"){if(window.delayPatchMS)await new Promise(r=>setTimeout(r,window.delayPatchMS));if(m.data.reset)window.views[m.view_id]={};for(const[k,v]of Object.entries(m.data.patch||{}))(shared.has(k)?window.common:window.views[m.view_id])[k]=v;revision++;queueMicrotask(()=>window.subscribers.forEach(fn=>fn({vehicle_id:"car"})));return config(m);}
     if(m.op==="costs_get")return {value:structuredClone(window.costs)};
     if(m.op==="costs_set"){if(window.failCostSave)throw Error("Simulated storage failure");if(window.costsConflict)throw Error("This charging receipt changed elsewhere. Reload before saving.");if(m.data.changes){if(m.data.changes.profiles)window.costs.profiles=structuredClone(m.data.changes.profiles);Object.assign(window.costs.sessions,structuredClone(m.data.changes.sessions||{}));}else window.costs=structuredClone(m.data.value);publish();return {};}
     if(m.op==='charge_prompt_dismiss'){window.dismissedPrompts=[...(window.dismissedPrompts||[]),m.data.session_id];publish();return {};}
     if(m.op==='charge_profile_assign'){const p=window.promptFixture?.id===m.data.session_id?window.promptFixture:(window.pageRows||[]).find(r=>r.id===m.data.session_id),profile=window.costs.profiles.find(p=>p.id===m.data.profile_id);if(!p||!profile)throw Error('Unknown charge/profile');window.costs.sessions[String(Math.round(p.s/1000))]={start:p.s,capacity:18.4,profile:structuredClone(profile)};publish();return {};}
     if(m.op==="history"){if(window.historyDelayMS)await new Promise(r=>setTimeout(r,window.historyDelayMS));const t=window.sessionStart??=Date.now()-4*36e5,out={};for(const id of m.data.entity_ids||[]){if(id==="sensor.s05_battery_level")out[id]=[{lu:t/1000,s:"20"},{lu:(t+18e5)/1000,s:"50"},{lu:(t+36e5)/1000,s:"79"}];else if(id==="sensor.s05_ac_charge_current")out[id]=[{lu:t/1000,s:"8"},{lu:(t+36e5)/1000,s:"0"}];else out[id]=[];}return out;}
     if(m.op==="sessions"){const price=((g,r)=>{/* the fake backend prices like pricing.calculate (battery estimate, receipt energy, total wins, free = 0) */if(!r)return {energy:null,cost:null,source:"unassigned",estimated:true};const p=r.profile||{},eff=Number(p.efficiency)||90,energy=r.energy!=null?r.energy:g.kwh/(eff/100),cost=r.total!=null?r.total:p.free?0:p.price!=null?energy*p.price:null;return {energy,cost,source:r.energy!=null?"receipt":"battery",estimated:r.energy==null,cost_estimated:r.total==null&&!p.free&&r.energy==null,free:!!p.free&&r.total==null};}),assigned=g=>window.costs.sessions[String(Math.round(g.s/1000))];if(window.archiveEmpty)return (window.importedRows||[]).map(g=>({...g,pricing:price(g,assigned(g)),assignment:assigned(g)||null}));let t=window.sessionStart??=Date.now()-4*36e5;if(window.archiveUsesNative)t-=2*864e5;return [{id:"session",s:t,e:t+36e5,live:false,from:20,to:79,kwh:10.856,dc:false,capacity:18.4,pricing:price({s:t,e:t+36e5,kwh:10.856},assigned({s:t})),assignment:window.costs.sessions[String(Math.round(t/1000))]||null}];}
     if(m.op==="view"){const action=m.data.action;if(action==="create"){const id="new"+Date.now();window.views[id]={...(window.views[m.data.source]||{})};if(m.data.name)window.viewNames[id]=m.data.name;return {view_id:id};}if(action==="rename")window.viewNames[m.view_id]=m.data.name;if(action==="delete")delete window.views[m.view_id];return {};}
     if(m.op==="backup")return {file:".storage/deepal_companion.backup.sqlite"};if(m.op==="export")return {format:"deepal_companion",sessions:[]};
     throw Error("Unknown mocked operation "+m.op);
    }
   };
   for(const view_id of ["mobile","tablet","energy"]){const c=document.createElement("deepal-companion-card");c.id=view_id;c.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id});document.querySelector("#cards").append(c);c.hass=hass;}
  });
  await page.waitForFunction(()=>["mobile","tablet","energy"].every(id=>document.getElementById(id)._built));
  return page;
  };
  /* The Companion panel on such a page; the three cards are hidden behind it. */
  const mountPanel=async page=>{
  await page.evaluate(()=>{document.getElementById("mobile")._closeSheet();document.querySelector("#cards").style.display="none";document.querySelector("#editor").style.display="none";});
  await page.addScriptTag({url:"/deepal_companion/frontend/companion-panel.js",type:"module"});
  await page.waitForFunction(()=>!!customElements.get("deepal-companion-panel"));
  /* The Control Center is the only application: with no address, or with any old page address, the panel mounts it. The old
     fragments are routes into its workspaces (see test_control_center.cjs); the Classic pages no longer exist as an interface. */
  await page.evaluate(()=>{history.replaceState(null,"",location.pathname+location.search);const probe=document.createElement("deepal-companion-panel");window.defaultMode=probe.mode;});
  assert.equal(await page.evaluate(()=>window.defaultMode),"control-center","The panel opens the Control Center by default");
  await page.evaluate(()=>{history.replaceState(null,"",location.pathname+location.search+"#control-center");const panel=document.createElement("deepal-companion-panel");document.querySelector("#panel").append(panel);panel.hass=window.testHass;});
  await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel").shadowRoot.querySelector("deepal-companion-control-center,.cc-body")||!!document.querySelector("deepal-companion-panel").controlCenter,null,{timeout:15000});
  };
  /* A slow or state-heavy module runs on a page of its own, so it does not pay for (or depend on) what the modules before it left behind. */
  const runOnOwnPage=async name=>{const own=await openCards();await mountPanel(own);await runModule(own,name);await own.close();};
  const page=await openCards();
  if(process.env.STALE_ONLY){await require('./test_stale_last_update.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.ENERGY_COST_ONLY){await page.addScriptTag({url:'/deepal_companion/frontend/energy/energy.js'});await require('./test_energy_cost_regressions.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(defaultRun&&part("start"))await runModule(page,"test_card_basics.cjs");
  await mountPanel(page);
  const p=page.locator("deepal-companion-panel");
  if(process.env.PREVIEW_MODULE){await require(path.resolve(process.env.PREVIEW_MODULE))(page);assert.equal(errors.length,0,errors.join(', '));return;} /* design previews: a throwaway module renders the real card and saves screenshots; nothing is asserted about the UI */
  if(process.env.CHARGER_CARD_ONLY){await runModule(page,"test_charger_card_row.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.SEATS_ONLY){await runModule(page,"test_seat_indicators.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.CHARGER_PAGE_ONLY){await runModule(page,"test_charger_page.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.CHARGING_LAYOUT_ONLY){await runModule(page,"test_charging_page_layout.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.TYRE_TOP_ONLY){await runModule(page,"test_tyre_top_view.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.PAGE_HEAD_ONLY){await runModule(page,"test_page_headers.cjs");assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CURVE_SCROLL_ONLY){await require('./test_curve_scroll.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGE_COST_ONLY){await require('./test_charge_cost_live.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PRECOND_UI_ONLY){runStandalone('test_preconditioning_ui.cjs');return;}
if(process.env.CLIMATE_LINE_ONLY){runStandalone('test_climate_running_line.cjs');return;}
if(process.env.CAR_LOG_ONLY){runStandalone('test_car_log_page.cjs');return;}
  if(process.env.PRECOND_NOTIFY_LINK_ONLY){await require('./test_preconditioning_notify_link.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PROFILE_CREATE_ONLY){await require('./test_panel_profile_create.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PANEL_RECOVERY_ONLY){await require('./test_panel_recovery.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.AXIS_ONLY){await runModule(page,"test_energy_axis.cjs");assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.LIQUID_ONLY){await require('./test_energy_liquid.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.LAYOUT_ONLY){await require('./test_control_center.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CONTROL_CENTER_ONLY){await require('./test_control_center.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PRECOND_HERO_ONLY){await require('./test_precondition_hero.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGE_TARGET_ONLY){await require('./test_charge_target.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.UPDATE_RATE_ONLY){await require('./test_update_rate_box.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_LANGUAGE_ONLY){await require('./test_notification_language.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.POPUP_DISMISS_ONLY){await require('./test_popup_dismiss.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_MOBILE_ONLY){await require('./test_notification_mobile.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_PERSISTENCE_ONLY){await require('./test_notification_persistence.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_MAINT_ONLY){await require('./test_notification_maintenance.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_RESTORE_ONLY){await require('./test_alert_center_restore.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_RECOMMENDED_ONLY){await require('./test_notifications_recommended.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.REFUEL_ONLY){await require('./test_refuelling_card.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGING_BLOCKS_ONLY){await require('./test_charging_blocks.cjs')(page);await require('./test_charge_reminder.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGING_EDITS_ONLY){await require('./test_charging_edits.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.FIRST_RUN_ONLY){await require('./test_first_run.cjs')(page);await require('./test_image_loading.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.TILE_ONLY){await require('./test_tile_settings.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.SECTIONS_ONLY){await require('./test_settings_sections.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.MILES_ONLY){await require('./test_miles_car.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.STAT_ONLY){await require('./test_stat_history.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.ACCENT_ONLY){await require('./test_accent_colour.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.SETTINGS_ONLY){await require('./settings_roundtrip.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.MEMORY_ONLY){await require('./test_memory.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.MOBILE_SHELL_ONLY){await require('./test_mobile_shell.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.FEATURE_ONLY){await require('./test_feature_updates.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.QA_ONLY){await runModule(page,"test_field_choices.cjs");await runModule(page,"test_end_user_qa.cjs");return;}
  if(process.env.LANG_ONLY){await page.addScriptTag({path:__dirname+'/page_mocks.js'});await require('./test_language_sweep.cjs')(page);return;}
  if(process.env.NAV_ONLY){await runModule(page,"test_boot_loading.cjs");await runModule(page,"test_preview_controls.cjs");await runModule(page,"test_tab_navigation.cjs");await runModule(page,"test_panel_mobile.cjs");await runModule(page,"test_supplied_notifications.cjs");await require("./layout_validation.cjs")(page);return;}
  if(process.env.NOTIFY_FEATURES_ONLY){await require('./test_notification_features.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_ONLY){await runModule(page,"test_supplied_notifications.cjs");return;}
  if(process.env.AUDIT_SCRIPT){await require(path.resolve(process.env.AUDIT_SCRIPT))(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHART_ONLY){await runModule(page,"test_charging_dashboard.cjs");return;}
  if(process.env.FILTER_ONLY){await runModule(page,"test_session_filters.cjs");return;}
  if(process.env.FIELD_ONLY){await runModule(page,"test_field_choices.cjs");return;}
  const freshPanel=async()=>{await page.evaluate(()=>{document.querySelector("deepal-companion-panel")?.remove();location.hash="card";const panel=document.createElement("deepal-companion-panel");document.querySelector("#panel").append(panel);panel.hass=window.testHass;});await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel")?.settings);};
  if(part("start"))await require("./settings_menus.cjs")(page);
  if(part("tiles")){
  await runModule(page,"test_tile_settings.cjs");
  await runModule(page,"test_accent_colour.cjs");
  await runModule(page,"test_preview_controls.cjs");
  }
  if(part("start")){
  await require("./cc_core.cjs")(page);
  await p.evaluate(()=>document.querySelector("deepal-companion-panel").navigateMode("chargers"));
  await p.locator(".cc-profile").first().waitFor({state:"attached"});
  assert.equal(await p.locator(".cc-profile").count(),5);
  assert.equal(await p.locator(".cc-location-details[open]").count(),0,"Locations initially collapsed");
  await runModule(page,"test_charger_cancel.cjs");
  await runModule(page,"test_panel_dirty_refresh.cjs");
  /* Charging profile editing, its free switch and autosave are covered by cc_core.cjs; the save pill is checked there too.
     This block keeps the Recorder sync, the energy chart and the data menu, then the session editor. */
  await require("./cc_nav.cjs").legacy(page,"history");
  await page.evaluate(()=>{window.costs.profiles[0].price=.22;});  /* the later modules expect the fixture tariff, not the one typed above */
  await page.evaluate(()=>{window.archiveEmpty=true;window.recorderOnly=true;});
  await p.evaluate(()=>document.querySelector("deepal-companion-panel").navigateMode("chargers"));
  await p.locator(".cc-profile").first().waitFor({state:"attached"});
  await p.evaluate(()=>document.querySelector("deepal-companion-panel").navigateMode("history"));await p.locator(".charge-session-list").waitFor();
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").sessionsHost.archiveRows?.length>0&&!document.querySelector("deepal-companion-panel").sessionsHost.recorderRecovery);
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").sessionsHost.archiveRows[0].origin),"recorder","Existing Recorder charge must show before any Companion charge exists");
  assert.equal(await p.locator(".charge-session").count(),1);
  await require("./cc_nav.cjs").close(page);await require("./cc_nav.cjs").open(page,"battery-history");
  await p.locator(".history-line-chart svg.en-ch").waitFor();
  await p.locator(".history-line-chart svg.en-ch").hover();
  assert.equal(await p.locator(".history-line-chart .en-tip").isVisible(),true);
  await require("./cc_nav.cjs").close(page);await require("./cc_nav.cjs").legacy(page,"history");await p.locator(".charge-session-list").waitFor();
  await p.locator('[data-action="data-menu"]').click();await p.locator('[data-action="sync-recorder"]').click();
  await page.waitForFunction(()=>(document.querySelector("deepal-companion-panel").sessionsHost.dashboardSummary?.chart_rows||[]).some(r=>(r.split?.paid||0)+(r.split?.free||0)+(r.split?.unpriced||0)>0));
  const energyBar=p.locator(".energy-chart .energy-col:has(.energy-stack > b)").first(); /* a day with charging */
  const dbgSummary=await page.evaluate(()=>{const s=document.querySelector("deepal-companion-panel").sessionsHost.dashboardSummary;return JSON.stringify({rows:(s?.chart_rows||[]).map(r=>({s:r.s,split:r.split}))});});
  const dbgCols=await p.locator(".energy-chart .energy-col").evaluateAll(n=>n.map(c=>c.dataset.day).join(","));
  assert.equal(await energyBar.count(),1,"Energy delivered chart shows a bar for the charged day; tips: "+JSON.stringify(await p.locator(".energy-chart .energy-tip").allTextContents())+" summary: "+dbgSummary+" column days: "+dbgCols);
  await energyBar.hover();
  assert.equal(await energyBar.locator(".energy-tip").isVisible(),true,"Energy delivered bar shows its tooltip on hover");
  assert((await energyBar.locator(".energy-tip").textContent()).includes("kWh"));
  assert.equal(await p.locator('[data-action="export"]').isVisible(),false);
  await p.locator('[data-action="data-menu"]').click();
  assert.equal(await p.locator('[data-action="export"]').isVisible(),true);
  await p.locator('[data-action="data-menu"]').click();
  await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(300);
  await picture(page,"costs-dashboard-overview.png");
  await p.locator('[data-action="data-menu"]').click();await p.locator('[data-action="sync-recorder"]').click();await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").sessionsHost.archiveRows.length>0);
  /* the synced Recorder charge is listed with its energy; an unassigned charge has no backend price (the browser no longer sends one) */
  const synced=await page.evaluate(()=>{const row=document.querySelector("deepal-companion-panel").sessionsHost.archiveRows[0];return {kwh:row.kwh,cost:row.pricing?.cost??null};});
  assert.equal(synced.kwh,8,"The synced Recorder charge keeps its energy");assert.equal(synced.cost,null,"An unassigned charge stays unpriced, never 0");
  const dedup=await page.evaluate(async()=>{window.archiveEmpty=false;window.archiveUsesNative=true;const r=await window.__DEEPAL_COMPANION_ENERGY.loadChargingSessions(document.querySelector("deepal-companion-panel").context);return {count:r.rows.length,origin:r.rows[0].origin};});
  assert.equal(dedup.count,1,"Overlapping Recorder and archive sessions must appear once");assert.equal(dedup.origin,undefined);
  await page.evaluate(()=>{window.recorderOnly=false;window.archiveUsesNative=false;window.recorderFails=true;const context=document.querySelector("deepal-companion-panel").context;context._recorderCharges=null;});
  const failed=await page.evaluate(async()=>window.__DEEPAL_COMPANION_ENERGY.loadChargingSessions(document.querySelector("deepal-companion-panel").context));
  assert.equal(failed.rows.length,1);assert(failed.warning.includes("could not be loaded"));
  await page.evaluate(()=>window.recorderFails=false);
  await p.evaluate(()=>document.querySelector("deepal-companion-panel").navigateMode("chargers"));await p.locator(".cc-profile").first().waitFor({state:"attached"});
  await p.evaluate(()=>document.querySelector("deepal-companion-panel").navigateMode("history"));await p.locator(".charge-session-list").waitFor();
  assert.equal(await p.locator(".energy-chart").count(),1,"All sessions shows the energy chart");assert.equal(await p.locator(".history-line-chart").count(),0,"and no battery history chart");
  await p.locator('[data-action="edit-session"]').first().click();
  await p.locator('.history-editor [name=profile]').evaluate((select,value)=>select._compPicker.dispatchEvent(new CustomEvent('value-changed',{detail:{value},bubbles:true})),"work");
  await page.evaluate(()=>window.failCostSave=true);
  await p.locator('.history-editor [data-cc="save-session"]').click();
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").sessionsHost.costs.message.includes("Failed to save changes"));
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").sessionsHost.costs.dirty),true);
  assert.equal(await page.evaluate(()=>Object.keys(window.costs.sessions).length),0);
  await page.evaluate(()=>window.failCostSave=false);
  await p.locator('.history-editor [data-cc="save-session"]').click();
  await page.waitForFunction(()=>Object.values(window.costs.sessions).some(r=>r.profile.id==="work"));
  await p.locator(".session-price-dialog").waitFor({state:"detached"});
  await p.locator('[data-action="edit-session"]').first().click();
  await p.locator('.history-editor [name=profile]').evaluate((select,value)=>select._compPicker.dispatchEvent(new CustomEvent('value-changed',{detail:{value},bubbles:true})),"__manual__");
  await p.locator('.history-editor [name=total]').fill("12.50");
  await p.locator('.history-editor [data-cc="save-session"]').click();
  await page.waitForFunction(()=>Object.values(window.costs.sessions).some(r=>r.profile.id==="manual"&&r.total===12.5));
  assert.equal(await page.evaluate(()=>window.costs.profiles.some(p=>p.id==="manual")),false);
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").sessionsHost.shadowRoot.querySelector("[data-kpi=cost]").textContent.includes("12.5"));
  await picture(page,"charging-costs-preview.png");
  await p.locator(".session-price-dialog").waitFor({state:"detached"});
  await require("./cc_nav.cjs").studio(page);
  await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel").settings?._cfg);
  await page.waitForTimeout(300);
  assert.notEqual(await p.locator('[data-studio-action="create"]').evaluate(n=>getComputedStyle(n).backgroundColor),"rgba(0, 0, 0, 0)","The New profile action uses the palette accent");
  await picture(page,"companion-desktop-preview.png");
  await page.setViewportSize({width:430,height:900});
  /* On a phone the Studio shows Edit and Live preview as two tabs: open the preview tab, as a visitor does. */
  await p.locator('[data-studio-view="preview"]').click();
  await page.waitForTimeout(300);
  {
    /* Playwright locators reach the Studio's preview column; the raw shadow-root query above could not. */
    const frame=await p.locator('.studio-window').boundingBox(),card=await p.locator('.studio-window deepal-companion-card').boundingBox();
    assert(frame&&card,'The Studio preview is rendered at 430 px');
    assert.equal(card.y+card.height<=frame.y+frame.height+1&&card.x+card.width<=frame.x+frame.width+1&&card.x>=frame.x-1,true,'The preview card fits its window at 430 px');
  }
  await page.evaluate(()=>{document.querySelector("#cards").style.display="none";document.querySelector("#editor").style.display="none";});
  await picture(page,"companion-app-preview.png");
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").preview.inert),true);
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").preview._el.nfbell.querySelector("svg")),true);
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").preview._nfT),false,"Preview must not poll or mark notification history");
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").preview._nfS),false);
  assert.equal(await p.locator(".workflow li").count(),0);
  assert.equal(await p.locator(".dashboard-guide,.legacy-card-note").count(),0);
  assert.equal(await p.locator('[data-act="add-dashboard"]').count(),1,"Add to dashboard is offered on the Settings page");
  await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('.stage').classList.contains('is-loading'));
  assert.deepEqual(await page.evaluate(()=>[...document.querySelector("deepal-companion-panel").shadowRoot.querySelector("main").children].map(n=>n.className)),["stage"],"The Control Center is the only page on the panel");
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),0);
  }
  if(part("charging")){
  await runModule(page,"test_charging_dashboard.cjs");
  await runModule(page,"test_charging_edits.cjs");
  await runModule(page,"test_charging_blocks.cjs");
  await runModule(page,"test_first_run.cjs");
  await runModule(page,"test_image_loading.cjs");
  await runModule(page,"test_charge_reminder.cjs");
  await runModule(page,"test_charge_cost_live.cjs");
  await runModule(page,"test_refuelling_card.cjs");
  }
  if(part("notify")){
  await runModule(page,"test_dashboard_add.cjs");
  await runModule(page,"test_supplied_notifications.cjs");
  await runModule(page,"test_notification_persistence.cjs");
  await runModule(page,"test_notification_maintenance.cjs");
  await runModule(page,"test_notification_mobile.cjs");
  await runModule(page,"test_popup_dismiss.cjs");
  await runModule(page,"test_notification_language.cjs");
  await runModule(page,"test_update_rate_box.cjs");
  await runModule(page,"test_stat_history.cjs");
  }
  if(part("settings")){
  await runModule(page,"test_field_choices.cjs");
  await runModule(page,"test_energy_loading.cjs");
  await runModule(page,"test_end_user_qa.cjs");
  await runModule(page,"test_feature_updates.cjs");
  await runModule(page,"test_session_filters.cjs");
  await require("./settings_roundtrip.cjs")(page);
  await require("./layout_validation.cjs")(page);
  }
  if(part("panel")){
  await runModule(page,"test_mobile_shell.cjs");
  await runModule(page,"test_tab_navigation.cjs");await runModule(page,"test_panel_mobile.cjs");
  runStandalone("test_car_log_page.cjs");
  runStandalone("test_climate_running_line.cjs");
  const before=await page.evaluate(()=>window.subscribers.length);
  await page.evaluate(()=>document.querySelector("deepal-companion-panel").remove());
  await page.waitForTimeout(100);
  assert((await page.evaluate(()=>window.subscribers.length))<before,"Panel must unsubscribe on removal");
  const baseline=await page.evaluate(()=>({subscriptions:subscribers.length,intervals:activeIntervals.size}));
  for(let i=0;i<5;i++){
    await page.evaluate(()=>{const panel=document.createElement("deepal-companion-panel");document.querySelector("#panel").append(panel);panel.hass=window.testHass;});
    await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel")?.controlCenter);
    await page.evaluate(()=>document.querySelector("deepal-companion-panel").remove());
    await page.waitForTimeout(100);
  }
  assert.deepEqual(await page.evaluate(()=>({subscriptions:subscribers.length,intervals:activeIntervals.size})),baseline,"Repeated panel openings must release timers and subscriptions");
  /* These pages change the open page and the mocked backend, so they run after the checks above. */
  await freshPanel();await runModule(page,"test_precondition_hero.cjs");
  await freshPanel();await runModule(page,"test_panel_recovery.cjs");
  await freshPanel();await runModule(page,"test_page_headers.cjs");
  await freshPanel();await runModule(page,"test_panel_profile_create.cjs");
  await runModule(page,"test_tyre_top_view.cjs");
  await runModule(page,"test_charger_card_row.cjs");
  await runModule(page,"test_energy_axis.cjs");
  }
  if(part("chargers")){
  await freshPanel();await runModule(page,"test_charger_page.cjs");
  await freshPanel();await runModule(page,"test_charging_page_layout.cjs");
  await freshPanel();await runModule(page,"test_boot_loading.cjs");
  await runOnOwnPage("test_curve_scroll.cjs"); /* a live charge that an earlier module left on the shared page ends during this one and moves the page */
  }
  await page.close();
  if(part("seats")){
  await runOnOwnPage("test_seat_indicators.cjs");
  await runOnOwnPage("test_energy_liquid.cjs");
  }
  if(part("miles"))await runOnOwnPage("test_miles_car.cjs");
  assert.equal(errors.length,0,errors.join("\n"));
  if(PART)console.log("PASS: part "+PART+" of the default run.");
  else console.log("PASS: retained card and 5 organized settings menus; 3 independent cards; visual card profile picker and native preview events; application settings without a card/modal; direct charger settings, profile duplication and archive.");
 } finally {
  /* A stuck browser close or a keep-alive socket must not keep the runner alive, but it must fail the run. */
  const closed=await Promise.race([process.env.RUNNER_SELFTEST_CLOSE==="fail"?Promise.resolve(false):browser.close().then(()=>true,()=>false),new Promise(resolve=>setTimeout(()=>resolve(false),10000))]);
  if(!closed){cleanupFailed=true;console.error("TEST CLEANUP: browser close did not finish within 10 s");}
 }
})().then(()=>finishRunner(cleanupFailed?1:0)).catch(error=>{console.error(error);finishRunner(1);});
