const fs=require("fs"),path=require("path"),http=require("http"),assert=require("assert");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
/* Run a test module and name it in the failure, so a red run points at the module that broke. */
function runStandalone(name){require('child_process').execFileSync(process.execPath,[require('path').join(__dirname,name)],{stdio:'inherit'});}
async function runModule(page,name){try{await require("./"+name)(page);}catch(error){error.message="["+name+"] "+error.message;throw error;}}
const base=path.resolve(__dirname,"../custom_components/deepal_companion/frontend");
const original=fs.readFileSync(path.resolve(__dirname,"../source/card.js"),"utf8").replace(/\r\n/g,"\n"),built=fs.readFileSync(base+"/companion-card.js","utf8");
// The retained rendering/settings code must be byte-identical after namespace substitution.
function normalize(s){return s.replaceAll("deepal-s05-card","deepal-companion-card").replaceAll("deepal-s05-settings","deepal-companion-settings").replaceAll("__DEEPAL_S05_","__DEEPAL_COMPANION_");}
for(const [a,b]of [["const SKY_PH","class DeepalS05Card"],["class DeepalS05Settings","/* ───────────────────────── HA editor"],["  _applyTop()","  disconnectedCallback()"],["  _build()","const normPath"]]){
 const i=original.indexOf(a),j=original.indexOf(b,i+1);if(i>=0&&j>i)assert(built.includes(normalize(original.slice(i,j))),"Retained UI changed: "+a);
}
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,"http://localhost"),relative=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice("/deepal_companion/frontend/".length):null;
 if(relative!==null){const file=path.resolve(base,relative);if(!file.startsWith(base+path.sep)){res.writeHead(403);res.end();return;}if(fs.existsSync(file)){res.setHeader("Content-Type",file.endsWith(".js")?"text/javascript; charset=utf-8":file.endsWith(".css")?"text/css; charset=utf-8":file.endsWith(".svg")?"image/svg+xml":file.endsWith(".woff2")?"font/woff2":"image/webp");res.end(fs.readFileSync(file));return;}res.writeHead(404);res.end();return;}
 res.setHeader("Content-Type","text/html; charset=utf-8");res.end('<html><head><style>body{margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a}#cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;padding:16px}ha-card{display:block}button{font:inherit}</style></head><body><div id="cards"></div><div id="editor"></div><div id="panel"></div></body></html>');
});
(async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||undefined});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1050},...(process.env.ENERGY_COST_ONLY?{timezoneId:"Pacific/Honolulu"}:{})}),errors=[];page.on("pageerror",e=>{errors.push(e.message);console.error("BROWSER:",e.stack);});
  await page.addInitScript(()=>{try{localStorage.setItem('deepal-companion-settings-sections','"all"');}catch(e){}}); /* the settings sections start open in the tests; test_settings_sections.cjs checks the default */
  await page.goto("http://127.0.0.1:"+server.address().port);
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
   states["lock.s05_doors"]=state("locked");states["cover.s05_windows"]=state("closed");states["cover.s05_trunk"]=state("closed");states["climate.s05_cabin_climate"]=state("off",{temperature:22,current_temperature:26,min_temp:16,max_temp:30,hvac_modes:["off","auto","cool","heat"],supported_features:385});
   for(const k of ["front_left_door","front_right_door","rear_left_door","rear_right_door","hood","trunk","charger_plugged","charging","cloud_connection","climate_on","position_lamp","low_beam","high_beam","front_left_window_open","front_right_window_open","rear_left_window_open","rear_right_window_open"])states["binary_sensor.s05_"+k]=state(k==="cloud_connection"?"on":"off");
   for(const wheel of ["front_left","front_right","rear_left","rear_right"]){states["sensor.s05_"+wheel+"_tire_pressure"]=state(2.95,{unit_of_measurement:"bar"});states["binary_sensor.s05_"+wheel+"_tire_alarm"]=state("off");}
   for(const side of ["front_left","front_right"])for(const fn of ["seat_heating_level","seat_ventilation_level"])states["number.s05_"+side+"_"+fn]=state(0,{min:0,max:3,step:1});
   states["switch.s05_steering_wheel_heating"]=state("off");
   states["sensor.s05_battery_level"].attributes.friendly_name="S05 Battery level";states["binary_sensor.s05_charger_plugged"].attributes.friendly_name="S05 Charger plugged in";for(const[id,obj]of Object.entries(states))obj.entity_id=id;window.calls=[];window.apiCalls=[];window.serviceCalls=[];window.subscribers=[];
   window.dashboardConfigs={lovelace:{views:[{title:'Home',cards:[{type:'markdown',content:'Keep this card'}]}]},phone:{views:[{title:'Car',type:'sections',sections:[{type:'grid',cards:[{type:'markdown',content:'Keep section'}]}]}]},auto:{strategy:{type:'original-states'}}};
   window.viewNames={};window.views={mobile:{car_color:"black",hero_style:"carview"},tablet:{car_color:"white",hero_style:"carview"},energy:{car_color:"silver",hero_style:"carview"}};
   window.common={prefix:"s05",entities:{"sensor.battery_level":"sensor.s05_battery_level"}};
   window.costs={profiles:[{id:"home",name:"Home",price:.22,free:false,source:"battery",efficiency:90},{id:"work",name:"Work",price:null,free:true,source:"battery",efficiency:90},{id:"free",name:"Free",price:null,free:true,source:"battery",efficiency:90},{id:"ionity",name:"Ionity",price:null,free:false,source:"battery",efficiency:90},{id:"public",name:"Public",price:null,free:false,source:"battery",efficiency:90}],sessions:{}};
   let revision=0;const shared=new Set(["battery_kwh","prefix","entities","powertrain","fuel_max"]);
   const publish=()=>queueMicrotask(()=>window.subscribers.forEach(fn=>fn({vehicle_id:'car'})));
   const reminder=()=>{const p=window.promptFixture;if(!p||(window.dismissedPrompts||[]).includes(p.id)||window.costs.sessions[String(Math.round(p.s/1000))]?.profile)return null;return {...p,profiles:window.costs.profiles};};
   const config=m=>({vehicle_id:"car",view_id:m.view_id||"mobile",view_name:window.viewNames[m.view_id]||m.view_id||"mobile",revision:[revision,revision],config:{...window.views[m.view_id||"mobile"],...window.common},charge_prompt:reminder()});
   const hass=window.testHass={locale:{language:"en"},language:"en",user:{id:"admin",is_admin:true},states,entities:{},devices:{},services:{notify:{mobile_app_phone:{}},lock:{lock:{},unlock:{}},cover:{open_cover:{},close_cover:{}},climate:{set_temperature:{},turn_on:{},turn_off:{}}},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},
    connection:{subscribeMessage:async(fn,m)=>{window.subscribers.push(fn);return ()=>{window.subscribers=window.subscribers.filter(f=>f!==fn);};}},
    callService:async(...args)=>{window.serviceCalls.push(args);},callApi:async(...args)=>{window.apiCalls.push(args);return {};},
    callWS:async m=>{
     window.calls.push(m);
     if(m.type==="config/entity_registry/list")return [];if(m.type==="config/device_registry/list")return [];
     if(m.type==="history/history_during_period"){
      if(window.recorderFails)throw Error("Recorder unavailable");
      if(window.recorderOnly){const t=(window.sessionStart??=Date.now()-4*36e5)-2*864e5;return {"sensor.s05_battery_level":[{lu:t/1000,s:"20"},{lu:(t+36e5)/1000,s:"60"}],"sensor.s05_ac_charge_current":[{lu:t/1000,s:"8"},{lu:(t+36e5)/1000,s:"0"}],"sensor.s05_dc_charge_current":[{lu:t/1000,s:"0"}]};}
      return {};
     }
     if(m.type==='lovelace/dashboards/list')return [{url_path:'phone',title:'Phone dashboard',mode:'storage'},{url_path:'auto',title:'Automatic',mode:'storage'},{url_path:'yaml',title:'YAML dashboard',mode:'yaml'}];
     if(m.type==='lovelace/config')return structuredClone(window.dashboardConfigs[m.url_path||'lovelace']);
     if(m.type==='lovelace/config/save'){window.dashboardConfigs[m.url_path||'lovelace']=structuredClone(m.config);return {};}
     if(m.type!=="deepal_companion/request")return {};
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
     if(m.op==='charging_dashboard'){const rows=(window.pageRows||await hass.callWS({...m,op:'sessions',data:{}})).filter(r=>!r.live).map(r=>{const receipt=window.costs.sessions[String(Math.round(r.s/1000))];if(!receipt)return r;const energy=receipt.energy??receipt.kwh??r.kwh,profile=receipt.profile,cost=receipt.total??(profile.free?0:profile.price==null?null:profile.price*energy);return {...r,pricing:{energy,cost,estimated:receipt.energy==null,source:profile.source||'battery',free:profile.free===true&&receipt.total==null}};}),priced=rows.filter(r=>r.pricing?.cost!=null);return {total:rows.length,priced:priced.length,unpriced:rows.length-priced.length,cost:priced.reduce((sum,r)=>sum+r.pricing.cost,0),energy:rows.reduce((sum,r)=>sum+(r.pricing?.energy??r.kwh??0),0),battery_estimated:rows.filter(r=>r.pricing?.estimated&&r.pricing?.source==='battery').length,period:(()=>{const priced=rows.filter(r=>r.pricing?.cost!=null),free=priced.filter(r=>r.pricing.free===true);return {sessions:rows.length,paid_sessions:priced.length-free.length,free_sessions:free.length,unpriced:rows.length-priced.length,cost:priced.reduce((n,r)=>n+r.pricing.cost,0),energy:rows.reduce((n,r)=>n+(r.pricing?.energy??r.kwh??0),0),paid_energy:null,free_energy:null};})(),chart_rows:(()=>{const days=new Map();for(const r of rows){const d=new Date(r.s);d.setUTCHours(0,0,0,0);const b=days.get(d.getTime())||{s:d.getTime(),split:{paid:0,free:0,unpriced:0}},cost=r.pricing?.cost;b.split[cost==null?'unpriced':cost===0?'free':'paid']+=r.pricing?.energy??r.kwh??0;days.set(b.s,b);}return [...days.values()];})()};}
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
  if(process.env.STALE_ONLY){await require('./test_stale_last_update.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.ENERGY_COST_ONLY){await page.addScriptTag({url:'/deepal_companion/frontend/energy/energy.js'});await require('./test_energy_cost_regressions.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(!process.env.CHARGING_EDITS_ONLY){
  assert.equal(await page.evaluate(()=>document.getElementById("mobile")._el.nfbell.hidden),false,"Visible bell must not depend on push delivery being configured");
  await page.evaluate(()=>{const card=document.getElementById("mobile");for(let i=0;i<3;i++){card._built=false;card._force();}});
  assert.equal(await page.evaluate(()=>!!document.getElementById("mobile")._el.nfbell.querySelector("svg")),true,"Bell icon must survive rebuilds");
  await page.evaluate(()=>window.testHass.callWS({type:"deepal_companion/request",op:"config_patch",vehicle_id:"car",view_id:"mobile",data:{patch:{top_buttons_hidden:["bell"]}}}));
  await page.waitForFunction(()=>document.getElementById("mobile")._el.nfbell.hidden);
  assert.equal(await page.evaluate(()=>document.getElementById("tablet")._el.nfbell.hidden),false,"Layout hiding must remain independent per card profile");
  await page.evaluate(()=>window.testHass.callWS({type:"deepal_companion/request",op:"config_patch",vehicle_id:"car",view_id:"mobile",data:{patch:{top_buttons_hidden:[]}}}));
  await page.waitForFunction(()=>!document.getElementById("mobile")._el.nfbell.hidden);
  await page.evaluate(()=>{
    const host=document.createElement("div");host.id="layout-check";host.style.width="1100px";document.body.append(host);
    for(const view_id of ["mobile","tablet","energy"]){const card=document.createElement("deepal-companion-card");card.id="layout-"+view_id;card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id});host.append(card);card.hass=window.testHass;}
  });
  await page.waitForFunction(()=>["mobile","tablet","energy"].every(id=>document.getElementById("layout-"+id)._built));
  const widths=await page.evaluate(()=>["mobile","tablet","energy"].map(id=>Math.round(document.getElementById("layout-"+id).getBoundingClientRect().width)));
  assert.deepEqual(widths,[480,960,720]);
  assert.equal(await page.evaluate(()=>{const root=document.getElementById("layout-tablet").shadowRoot;return root.querySelector(".stats").getBoundingClientRect().left>root.querySelector(".hero").getBoundingClientRect().left+300;}),true);
  assert.equal(await page.evaluate(()=>{const root=document.getElementById("layout-energy").shadowRoot;return root.querySelector(".stats").getBoundingClientRect().top<root.querySelector(".hero").getBoundingClientRect().top;}),true);
  await page.evaluate(()=>document.getElementById("layout-check").remove());
  await page.evaluate(()=>document.getElementById("mobile")._patch({car_color:"blue",hero_space:"airy",charge_fx:"flow",target_style:"bar",lvl_green:"#22cc99"}));
  await page.waitForFunction(()=>window.views.mobile.car_color==="blue"&&!document.getElementById("mobile")._compDirty);
  assert.equal(await page.evaluate(()=>document.getElementById("tablet")._c.car_color),"white");
  assert.equal(await page.evaluate(()=>document.getElementById("energy")._c.car_color),"silver");
  await page.evaluate(()=>document.getElementById("mobile")._patch({battery_kwh:20}));
  await page.waitForFunction(()=>document.getElementById("tablet")._c.battery_kwh===20);
  assert.equal(await page.evaluate(()=>window.calls.filter(m=>m.type==="lovelace/config/save").length),0);
  /* The Settings popup is gone from the card: the round gear opens the Companion dashboard instead. */
  assert.equal(await page.evaluate(()=>document.getElementById("mobile")._el.foot.hidden),false,"Administrators see the Settings gear");
  await page.evaluate(()=>document.getElementById("mobile")._el.foot.click());
  await page.waitForFunction(()=>location.pathname==="/deepal-companion");
  assert.equal(await page.evaluate(()=>!document.getElementById("mobile")._setEl),true,"The card no longer opens a settings popup");
  await page.evaluate(()=>history.replaceState(null,"","/"));
  await page.evaluate(()=>{const c=document.getElementById("mobile");c._closeSheet();c._view="iso";c._force();});
  await page.waitForFunction(()=>document.getElementById("mobile").shadowRoot.querySelectorAll(".tp[data-t]").length===4);
  await page.evaluate(()=>{const c=document.getElementById("mobile");c._view=null;c._enSheet=true;c._force();});
  await page.waitForFunction(()=>!!document.getElementById("mobile").shadowRoot.querySelector(".cc-summary"));
  await page.evaluate(()=>{window.archiveEmpty=true;window.recorderOnly=true;window.importedRows=[];window.forceRecorderSync=true;document.getElementById("mobile").shadowRoot.querySelector('[data-en-mode="costs"]').click();});
  /* the costs tab is one month timeline (total, cost per week, This month list); per-session editing and profiles stay on the Energy tab */
  await page.waitForFunction(()=>!!document.getElementById("mobile").shadowRoot.querySelector(".cct .cct-sum"));
  assert.equal(await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelectorAll(".cct-nav [data-cct-month]").length),2);
  assert.equal(await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelectorAll(".cc-session, .cc-summary, .en-cost-list, .cc-charts").length),0);
  assert.equal(await page.evaluate(()=>!!document.getElementById("mobile").shadowRoot.querySelector('.cct [data-cc="profiles"], .cct .cc-editor form')),false,"Charging profiles stay on the Energy tab only");
  await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector('[data-en-mode="energy"]').click());
  await page.waitForFunction(()=>!!document.getElementById("mobile").shadowRoot.querySelector(".cc-session"));
  await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector(".cc-session").click());
  assert.equal(await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector(".cc-editor").previousElementSibling.matches(".cc-session-row")),true);
  /* the backend prices charges, never the browser: the fake archive gets this charge, so the saved profile reaches its backend price */
  await page.evaluate(()=>{const start=Number(document.getElementById("mobile").shadowRoot.querySelector(".cc-session").dataset.start);if(!window.importedRows.some(r=>r.s===start))window.importedRows.push({id:"archived",s:start,e:start+36e5,kwh:8,live:false,from:20,to:60,capacity:20,origin:"recorder",dc:false});});
  await page.evaluate(()=>{const form=document.getElementById("mobile").shadowRoot.querySelector('.cc-editor form');const select=form.elements.profile;select.value="work";select.dispatchEvent(new Event("change",{bubbles:true}));form.querySelector('[data-cc="save-session"]').click();});
  try { await page.waitForFunction(()=>document.getElementById("mobile").shadowRoot.querySelector(".cc-session").textContent.includes("€0.00"),null,{timeout:5000}); }
  catch(error){console.log('CARD_COST_FAILURE',await page.evaluate(()=>({text:document.getElementById('mobile').shadowRoot.querySelector('.cc-session')?.textContent,status:document.getElementById('mobile').shadowRoot.querySelector('.cc-editor [role=status]')?.textContent,saved:window.costs,lastCalls:window.calls.slice(-8),form:document.getElementById('mobile').shadowRoot.querySelector('.cc-editor form')?.innerHTML})));throw error;}
  await page.evaluate(()=>{window.costs.sessions={};window.archiveEmpty=false;window.recorderOnly=false;window.importedRows=(window.importedRows||[]).filter(r=>r.id!=="archived");}); /* the fixture charge above was only for this check */
  await page.evaluate(()=>{
    const spacer=document.createElement("div");spacer.id="scroll-test";spacer.style.height="1800px";document.body.append(spacer);
    const menu=document.createElement("button");menu.id="outside-menu";menu.textContent="HA menu";menu.style="position:fixed;right:4px;top:4px;z-index:2";menu.onclick=()=>window.menuClicked=true;document.body.append(menu);
  });
  await page.mouse.move(1435,650);await page.mouse.wheel(0,220);
  await page.waitForTimeout(100);
  if(!await page.evaluate(()=>scrollY>0))console.log('SCROLL_BLOCK',await page.evaluate(()=>{let node=document.elementFromPoint(1420,650);const path=[],seen=new Set();while(node&&!seen.has(node)){seen.add(node);path.push({tag:node.tagName,cls:node.className,scroll:node.scrollHeight,client:node.clientHeight,overflow:getComputedStyle(node).overflow,overscroll:getComputedStyle(node).overscrollBehavior});node=node.shadowRoot?.elementFromPoint(1420,650);}return {path,body:document.body.scrollHeight,root:document.documentElement.scrollHeight,client:innerHeight,overflow:getComputedStyle(document.body).overflow};}));
  await page.waitForFunction(()=>scrollY>0);
  await page.locator("#outside-menu").click();
  assert.equal(await page.evaluate(()=>window.menuClicked),true);
  assert.equal(await page.evaluate(()=>document.getElementById("mobile")._popupBox()),null);
  await page.evaluate(()=>{document.querySelector("#scroll-test").remove();document.querySelector("#outside-menu").remove();scrollTo(0,0);});
  const history=await page.evaluate(()=>window.calls.filter(m=>m.op==="sessions").length);assert(history>0);
  /* The bell opens a notifications popup on the card and no longer leaves the dashboard. */
  await page.evaluate(()=>{const card=document.getElementById('mobile');card._closeSheet();card._el.nfbell.click();});
  await page.waitForFunction(()=>{const c=document.getElementById('mobile');return c._nfSheet&&c._el.sheet.classList.contains('show')&&!!c._el.box.querySelector('.nfpanel');});
  assert.equal(await page.evaluate(()=>location.pathname+location.hash),'/');
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());
  assert.equal(await page.evaluate(()=>document.getElementById('mobile')._nfSheet),false);
  await page.evaluate(()=>{const editor=document.createElement("deepal-companion-card-editor");editor.id="full-editor";editor.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});document.querySelector("#editor").append(editor);editor.hass=window.testHass;});
  await page.waitForFunction(()=>document.getElementById("full-editor")._editorLoaded);
  await page.evaluate(()=>document.getElementById('full-editor')._s._setTab('vehicle'));
  for(const language of ['el','es','en']){
    await page.evaluate(language=>{window.testHass.locale.language=language;document.getElementById('full-editor').hass=window.testHass;},language);
    await page.waitForFunction(language=>{
      const label=document.getElementById('full-editor')._s.shadowRoot.querySelector('[data-tab=vehicle]').textContent.trim();
      return language==='en'?label==='Vehicle':label!=='Vehicle';
    },language);
    await page.waitForTimeout(100);
    const label=await page.evaluate(()=>document.getElementById('full-editor')._s.shadowRoot.querySelector('[data-tab=vehicle]').textContent.trim());
    assert.equal(/[\u0370-\u03ff]/.test(label),language==='el','Language-specific tab labels');
  }
  await page.evaluate(()=>{
    const editor=document.getElementById("full-editor");window.testHass.locale.language="el";editor.hass=window.testHass;window.testHass.locale.language="en";editor.hass=window.testHass;
  });
  await page.evaluate(()=>document.getElementById("full-editor")._s._setTab("advanced")); /* entity mapping lives in the Advanced tab */
  await page.waitForFunction(()=>document.getElementById("full-editor")._s.shadowRoot.textContent.includes("If an entity is not named"));
  assert.equal(await page.evaluate(()=>[...document.getElementById("full-editor")._s.shadowRoot.querySelectorAll('select[data-set="_mkey"] option')].some(n=>n.value==="binary_sensor.charger_plugged")),false,"A key with a working automatic entity is not offered");
  await page.evaluate(()=>{const h=window.testHass;h.states={...h.states,"binary_sensor.s05_charger_plugged":{...h.states["binary_sensor.s05_charger_plugged"],state:"unavailable"}};const e=document.getElementById("full-editor");e.hass=h;e._s._render();});
  assert.equal(await page.evaluate(()=>[...document.getElementById("full-editor")._s.shadowRoot.querySelectorAll('select[data-set="_mkey"] option')].find(n=>n.value==="binary_sensor.charger_plugged").textContent),"S05 Charger plugged in");
  await page.evaluate(()=>{
    if(!customElements.get("ha-selector"))customElements.define("ha-selector",class extends HTMLElement{});
    document.getElementById("full-editor")._s._render();
    const widget=document.getElementById("full-editor")._s,key=widget.shadowRoot.querySelector('[data-set="_mkey"]');key.value="binary_sensor.charger_plugged";key.dispatchEvent(new Event("change"));
    const picker=widget.shadowRoot.querySelector("ha-selector[data-entity-mapping]");
    if(picker.selector.entity.domain!=="binary_sensor")throw Error("Incorrect entity selector domain");
    picker.dispatchEvent(new CustomEvent("value-changed",{detail:{value:"binary_sensor.s05_charger_plugged"},bubbles:true}));widget.shadowRoot.querySelector("[data-addent]").click();
  });
  await page.waitForFunction(()=>window.common.entities["binary_sensor.charger_plugged"]==="binary_sensor.s05_charger_plugged");
  await page.evaluate(()=>{const h=window.testHass;h.states={...h.states,"binary_sensor.s05_charger_plugged":{...h.states["binary_sensor.s05_charger_plugged"],state:"off"}};});
  const editorTabs=await page.evaluate(()=>document.getElementById("full-editor")._s.shadowRoot.querySelectorAll("[data-tab]").length);assert.equal(editorTabs,6);
  await page.evaluate(()=>document.getElementById("full-editor")._s.onPatch({car_color:"grey"}));
  await page.waitForFunction(()=>window.views.mobile.car_color==="grey");
  await page.evaluate(()=>{
    const editor=document.getElementById("full-editor"),preview=document.createElement("deepal-companion-card");
    preview.id="editor-preview";preview.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});document.querySelector("#editor").append(preview);preview.hass=window.testHass;
    editor.addEventListener("config-changed",event=>{preview.setConfig(event.detail.config);preview.hass=window.testHass;});
  });
  await page.locator("#full-editor [data-companion-view=tablet]").click();
  await page.waitForFunction(()=>document.getElementById("editor-preview")._c?.car_color==="white");
  await page.locator("#full-editor [data-companion-view=energy]").click();
  await page.waitForFunction(()=>document.getElementById("editor-preview")._c?.car_color==="silver");
  assert.equal(await page.evaluate(()=>document.getElementById("full-editor")._s.shadowRoot.querySelectorAll("[data-tab]").length),6);
  await page.evaluate(()=>{
    window.delayPatchMS=120;
    const card=document.createElement("deepal-companion-card");card.id="race-card";card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});document.body.append(card);card.hass=window.testHass;
  });
  await page.waitForFunction(()=>!!document.getElementById("race-card")._c);
  await page.evaluate(()=>{const card=document.getElementById("race-card");card._patch({car_color:"blue"});card._doSaveYaml();card._patch({hero_space:"compact"});card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"tablet"});});
  await page.waitForFunction(()=>!document.getElementById("race-card")._compWriteQueues?.size&&window.views.mobile.hero_space==="compact");
  assert.equal(await page.evaluate(()=>document.getElementById("race-card")._c.car_color),"white","Late save must not replace the selected profile");
  assert.equal(await page.evaluate(()=>window.views.tablet.car_color),"white");
  await page.evaluate(async()=>{window.delayPatchMS=0;window.delayGet={mobile:150};const card=document.getElementById("race-card");card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});await new Promise(r=>setTimeout(r,5));card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"energy"});await new Promise(r=>setTimeout(r,200));});
  assert.equal(await page.evaluate(()=>document.getElementById("race-card")._c.car_color),"silver","Late read must not replace the selected profile");
  await page.evaluate(()=>{window.delayGet={};document.getElementById("race-card").remove();});
  }
  await page.evaluate(()=>{document.getElementById("mobile")._closeSheet();document.querySelector("#cards").style.display="none";document.querySelector("#editor").style.display="none";});
  await page.addScriptTag({url:"/deepal_companion/frontend/companion-panel.js",type:"module"});
  await page.waitForFunction(()=>!!customElements.get("deepal-companion-panel"));
  await page.evaluate(()=>{const panel=document.createElement("deepal-companion-panel");document.querySelector("#panel").append(panel);panel.hass=window.testHass;});
  try{await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel").settings?._cfg);}catch(error){console.error('Panel boot:',await page.evaluate(()=>({message:document.querySelector('deepal-companion-panel').message,stage:document.querySelector('deepal-companion-panel').shadowRoot.querySelector('.stage')?.textContent})));throw error;}
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").shadowRoot.querySelectorAll("deepal-companion-card").length),1);
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").settings.shadowRoot.querySelectorAll("[data-tab]").length),6);
  const p=page.locator("deepal-companion-panel");
  /* 0.1.6: the Profile box starts closed; the checks below use its fields, so open it the way a user does (the arrow beside the badge) */
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").shadowRoot.querySelector(".profile-setup.ps-closed")),true,"The Profile box starts closed");
  await page.evaluate(()=>document.querySelector("deepal-companion-panel").shadowRoot.querySelector("[data-profile-toggle]").click());
  await page.waitForFunction(()=>!document.querySelector("deepal-companion-panel").shadowRoot.querySelector(".profile-setup.ps-closed"));
  if(process.env.PREVIEW_MODULE){await require(path.resolve(process.env.PREVIEW_MODULE))(page);assert.equal(errors.length,0,errors.join(', '));return;} /* design previews: a throwaway module renders the real card and saves screenshots; nothing is asserted about the UI */
  if(process.env.CHARGER_CARD_ONLY){await runModule(page,"test_charger_card_row.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.SEATS_ONLY){await runModule(page,"test_seat_indicators.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.CHARGER_PAGE_ONLY){await runModule(page,"test_charger_page.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.CHARGING_LAYOUT_ONLY){await runModule(page,"test_charging_page_layout.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.TYRE_TOP_ONLY){await runModule(page,"test_tyre_top_view.cjs");assert.equal(errors.length,0,errors.join(', '));return;}
  if(process.env.PAGE_HEAD_ONLY){await runModule(page,"test_page_headers.cjs");assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGE_COST_ONLY){await require('./test_charge_cost_live.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PRECOND_UI_ONLY){runStandalone('test_preconditioning_ui.cjs');return;}
if(process.env.CLIMATE_LINE_ONLY){runStandalone('test_climate_running_line.cjs');return;}
if(process.env.CAR_LOG_ONLY){runStandalone('test_car_log_page.cjs');return;}
  if(process.env.PRECOND_NOTIFY_LINK_ONLY){await require('./test_preconditioning_notify_link.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PROFILE_CREATE_ONLY){await require('./test_panel_profile_create.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PANEL_RECOVERY_ONLY){await require('./test_panel_recovery.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CONTROL_CENTER_ONLY){await require('./test_control_center.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.PRECOND_HERO_ONLY){await require('./test_precondition_hero.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGE_TARGET_ONLY){await require('./test_charge_target.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.UPDATE_RATE_ONLY){await require('./test_update_rate_box.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_LANGUAGE_ONLY){await require('./test_notification_language.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.POPUP_DISMISS_ONLY){await require('./test_popup_dismiss.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_MOBILE_ONLY){await require('./test_notification_mobile.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_PERSISTENCE_ONLY){await require('./test_notification_persistence.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_MAINT_ONLY){await require('./test_notification_maintenance.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_RECOMMENDED_ONLY){await require('./test_notifications_recommended.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.REFUEL_ONLY){await require('./test_refuelling_card.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGING_BLOCKS_ONLY){await require('./test_charging_blocks.cjs')(page);await require('./test_charge_reminder.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.CHARGING_EDITS_ONLY){await require('./test_charging_edits.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.FIRST_RUN_ONLY){await require('./test_first_run.cjs')(page);await require('./test_image_loading.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.TILE_ONLY){await require('./test_tile_settings.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.SECTIONS_ONLY){await require('./test_settings_sections.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.STAT_ONLY){await require('./test_stat_history.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.ACCENT_ONLY){await require('./test_accent_colour.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.SETTINGS_ONLY){await require('./settings_roundtrip.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.MEMORY_ONLY){await require('./test_memory.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.MOBILE_SHELL_ONLY){await require('./test_mobile_shell.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.FEATURE_ONLY){await require('./test_feature_updates.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.QA_ONLY){await runModule(page,"test_field_choices.cjs");await runModule(page,"test_end_user_qa.cjs");return;}
  if(process.env.LANG_ONLY){await page.addScriptTag({path:__dirname+'/page_mocks.js'});await require('./test_language_sweep.cjs')(page);return;}
  if(process.env.NAV_ONLY){await runModule(page,"test_boot_loading.cjs");await runModule(page,"test_preview_controls.cjs");await runModule(page,"test_tab_navigation.cjs");await runModule(page,"test_panel_mobile.cjs");await runModule(page,"test_local_notifications.cjs");await require("./layout_validation.cjs")(page);return;}
  if(process.env.NOTIFY_FEATURES_ONLY){await require('./test_notification_features.cjs')(page);assert.equal(errors.length,0,errors.join('\n'));return;}
  if(process.env.NOTIFY_ONLY){await runModule(page,"test_local_notifications.cjs");return;}
  if(process.env.CHART_ONLY){await runModule(page,"test_charging_dashboard.cjs");return;}
  if(process.env.FILTER_ONLY){await runModule(page,"test_session_filters.cjs");return;}
  if(process.env.FIELD_ONLY){await runModule(page,"test_field_choices.cjs");return;}
  await require("./settings_menus.cjs")(page);
  await runModule(page,"test_tile_settings.cjs");
  await runModule(page,"test_accent_colour.cjs");
  await runModule(page,"test_preview_controls.cjs");
  const controls=await p.locator(".profile-controls").evaluate(row=>({fields:[...row.querySelectorAll('input')].filter(n=>n.getClientRects().length).length,name:row.querySelector('.profile-name').getBoundingClientRect().bottom,actions:row.querySelector('.actions').getBoundingClientRect().top}));
  assert(controls.fields===1&&controls.actions>=controls.name,"One editable profile field sits above its actions");
  assert.equal(await p.locator('.profile-controls [data-action="rename"]').count(),0);
  const split=await p.evaluate(panel=>{const a=panel.shadowRoot.querySelector(".stage").getBoundingClientRect(),b=panel.shadowRoot.querySelector(".live-preview").getBoundingClientRect();return {share:a.width/(a.width+b.width),right:b.left>a.right};});
  assert(Math.abs(split.share-.65)<.01,"Desktop must allocate 65% to settings and 35% to preview");
  assert.equal(split.right,true,"Preview stays on the right");
  await page.evaluate(()=>window.previousWidget=document.querySelector("deepal-companion-panel").settings);
  await p.locator('[name="view"]').evaluate((select,value)=>select._compPicker.dispatchEvent(new CustomEvent('value-changed',{detail:{value},bubbles:true})),"tablet");
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").settings?._cfg?.car_color==="white");
  await page.evaluate(()=>window.previousWidget.onPatch({hero_space:"airy"}));
  await page.waitForFunction(()=>window.views.mobile.hero_space==="airy"&&!document.querySelector("deepal-companion-panel").pending);
  assert.notEqual(await page.evaluate(()=>window.views.tablet.hero_space),"airy","Detached settings must save to their original owner");
  await page.evaluate(()=>document.querySelector("deepal-companion-panel").settings.onPatch({hero_space:"compact"}));
  await page.waitForFunction(()=>window.views.tablet.hero_space==="compact");
  await page.waitForFunction(()=>document.getElementById("tablet")._c.hero_space==="compact");
  await page.waitForFunction(()=>{
    const p=document.querySelector("deepal-companion-panel"),f=p.shadowRoot.querySelector(".preview-window"),r=p.preview.getBoundingClientRect(),b=f.getBoundingClientRect();
    return b.height>0&&r.bottom<=b.bottom+1&&r.right<=b.right+1&&r.left>=b.left-1;
  });
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector("deepal-companion-panel").shadowRoot.querySelector(".preview-window")).overflow),"hidden");
  assert.equal(await p.locator("details.profile-management,.vehicle-management").count(),0);
  await p.locator('[data-action="duplicate"]').click();
  await page.waitForFunction(()=>Object.keys(window.views).length===4);
  await p.locator('[data-mode="chargers"]').click();
  await p.locator(".cc-profile").first().waitFor({state:"attached"});
  assert.equal(await p.locator(".cc-profile").count(),5);
  assert.equal(await p.locator(".cc-location-details[open]").count(),0,"Locations initially collapsed");
  await runModule(page,"test_charger_cancel.cjs");
  await runModule(page,"test_panel_dirty_refresh.cjs");
  const work=p.locator('.cc-profile[data-index="1"]');
  await work.locator('..').locator('summary').click();
  assert.equal(await work.locator(".cc-paid").isVisible(),false);
  await work.locator('[name="free"]').uncheck();assert.equal(await work.locator(".cc-paid").isVisible(),true);
  await work.locator('[name="free"]').check();assert.equal(await work.locator(".cc-paid").isVisible(),false);
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").costs.dirty),false,"Reverted checkbox must not be dirty");
  await work.locator('[name="free"]').uncheck();
  await p.locator('[data-mode="history"]').click();
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").mode==="history"&&window.costs.profiles[1].free===false);
  assert.equal(await p.locator(".status").evaluate(n=>getComputedStyle(n).borderTopStyle),"solid");
  await p.locator('[data-mode="chargers"]').click();await p.locator('.cc-location-details').first().waitFor();
  await work.locator('..').locator('summary').click();
  await work.locator('[name="free"]').check();
  await page.waitForFunction(()=>window.costs.profiles[1].free===true);
  await page.screenshot({path:path.resolve(__dirname,"../charging-profiles-preview.png"),fullPage:true});
  await p.locator('.cc-location-details').first().locator('summary').click();
  await p.locator(".cc-profile").first().locator('[name="price"]').fill("0.25");
  await p.locator('[data-mode="history"]').click();
  await page.waitForFunction(()=>window.costs.profiles[0].price===.25);
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").message==="Saved");
  assert.equal(await p.locator(".status").isVisible(),true);
  assert.equal(await p.locator(".status").evaluate(n=>getComputedStyle(n).position),"fixed");
  await page.waitForTimeout(1100);assert.equal(await p.locator(".status").isVisible(),true,"Save pill must remain readable");
  await page.waitForFunction(()=>!document.querySelector("deepal-companion-panel").message);
  await page.evaluate(()=>{window.costs.profiles[0].price=.22;});  /* the later modules expect the fixture tariff, not the one typed above */
  await page.evaluate(()=>{window.archiveEmpty=true;window.recorderOnly=true;});
  await p.locator('[data-mode="chargers"]').click();
  await p.locator(".cc-profile").first().waitFor({state:"attached"});
  await p.locator('[data-mode="history"]').click();await p.locator(".archive .charge-session-list").waitFor();
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").archiveRows?.length>0&&!document.querySelector("deepal-companion-panel").recorderRecovery);
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").archiveRows[0].origin),"recorder","Existing Recorder charge must show before any Companion charge exists");
  assert.equal(await p.locator(".charge-session").count(),1);
  await p.locator(".history-line-chart svg.en-ch").waitFor();
  await p.locator(".history-line-chart svg.en-ch").hover();
  assert.equal(await p.locator(".history-line-chart .en-tip").isVisible(),true);
  await p.locator('[data-action="data-menu"]').click();await p.locator('[data-action="sync-recorder"]').click();
  await page.waitForFunction(()=>(document.querySelector("deepal-companion-panel").dashboardSummary?.chart_rows||[]).some(r=>(r.split?.paid||0)+(r.split?.free||0)+(r.split?.unpriced||0)>0));
  const energyBar=p.locator(".energy-chart .energy-col:has(.energy-stack > b)").first(); /* a day with charging */
  const dbgSummary=await page.evaluate(()=>{const s=document.querySelector("deepal-companion-panel").dashboardSummary;return JSON.stringify({rows:(s?.chart_rows||[]).map(r=>({s:r.s,split:r.split}))});});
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
  await page.screenshot({path:path.resolve(__dirname,"../costs-dashboard-overview.png"),fullPage:true});
  await p.locator('[data-action="data-menu"]').click();await p.locator('[data-action="sync-recorder"]').click();await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").archiveRows.length>0);
  /* the synced Recorder charge is listed with its energy; an unassigned charge has no backend price (the browser no longer sends one) */
  const synced=await page.evaluate(()=>{const row=document.querySelector("deepal-companion-panel").archiveRows[0];return {kwh:row.kwh,cost:row.pricing?.cost??null};});
  assert.equal(synced.kwh,8,"The synced Recorder charge keeps its energy");assert.equal(synced.cost,null,"An unassigned charge stays unpriced, never 0");
  const dedup=await page.evaluate(async()=>{window.archiveEmpty=false;window.archiveUsesNative=true;const r=await window.__DEEPAL_COMPANION_ENERGY.loadChargingSessions(document.querySelector("deepal-companion-panel").context);return {count:r.rows.length,origin:r.rows[0].origin};});
  assert.equal(dedup.count,1,"Overlapping Recorder and archive sessions must appear once");assert.equal(dedup.origin,undefined);
  await page.evaluate(()=>{window.recorderOnly=false;window.archiveUsesNative=false;window.recorderFails=true;const context=document.querySelector("deepal-companion-panel").context;context._recorderCharges=null;});
  const failed=await page.evaluate(async()=>window.__DEEPAL_COMPANION_ENERGY.loadChargingSessions(document.querySelector("deepal-companion-panel").context));
  assert.equal(failed.rows.length,1);assert(failed.warning.includes("could not be loaded"));
  await page.evaluate(()=>window.recorderFails=false);
  await p.locator('[data-mode="chargers"]').click();await p.locator(".cc-profile").first().waitFor({state:"attached"});
  await p.locator('[data-mode="history"]').click();await p.locator(".archive .charge-session-list").waitFor();
  assert.equal(await p.locator(".energy-chart").count()+await p.locator(".history-line-chart svg.en-ch").count(),2,"Sessions page shows the energy chart and the battery history chart");
  await p.locator('[data-action="edit-session"]').first().click();
  await p.locator('.history-editor [name=profile]').evaluate((select,value)=>select._compPicker.dispatchEvent(new CustomEvent('value-changed',{detail:{value},bubbles:true})),"work");
  await page.evaluate(()=>window.failCostSave=true);
  await p.locator('.history-editor [data-cc="save-session"]').click();
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").costs.message.includes("failed"));
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").costs.dirty),true);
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
  await page.waitForFunction(()=>document.querySelector("deepal-companion-panel").costGraph.textContent.includes("12.5"));
  await page.screenshot({path:path.resolve(__dirname,"../charging-costs-preview.png"),fullPage:true});
  await p.locator(".session-price-dialog").waitFor({state:"detached"});
  await p.locator('[data-mode="settings"]').click();
  await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel").settings?._cfg);
  await page.waitForTimeout(300);
  assert.notEqual(await p.locator(".profile-controls [data-action=create]").evaluate(n=>getComputedStyle(n).backgroundColor),"rgba(0, 0, 0, 0)");
  await page.screenshot({path:path.resolve(__dirname,"../companion-desktop-preview.png"),fullPage:true});
  await page.setViewportSize({width:430,height:900});
  await page.waitForFunction(()=>{
    const p=document.querySelector("deepal-companion-panel"),f=p.shadowRoot.querySelector(".preview-window"),r=p.preview.getBoundingClientRect(),b=f.getBoundingClientRect();
    return b.height>0&&r.bottom<=b.bottom+1&&r.right<=b.right+1&&r.left>=b.left-1;
  });
  await page.evaluate(()=>{document.querySelector("#cards").style.display="none";document.querySelector("#editor").style.display="none";});
  await page.screenshot({path:path.resolve(__dirname,"../companion-app-preview.png"),fullPage:true});
  assert.equal(await page.evaluate(()=>document.querySelector("deepal-companion-panel").preview.inert),true);
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").preview._el.nfbell.querySelector("svg")),true);
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").preview._nfT),false,"Preview must not poll or mark notification history");
  assert.equal(await page.evaluate(()=>!!document.querySelector("deepal-companion-panel").preview._nfS),false);
  assert.equal(await p.locator(".workflow li").count(),0);
  assert.equal(await p.locator(".dashboard-guide,.legacy-card-note").count(),0);
  assert.equal(await p.locator("header [data-action=add-dashboard]").count(),1);
  await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('.stage').classList.contains('is-loading'));
  assert.deepEqual(await page.evaluate(()=>[...document.querySelector("deepal-companion-panel").shadowRoot.querySelector("main").children].map(n=>n.className)),["box profile-setup","box live-preview pv-closed","stage","mobile-support"]);
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),0);
  await runModule(page,"test_charging_dashboard.cjs");
  await runModule(page,"test_charging_edits.cjs");
  await runModule(page,"test_charging_blocks.cjs");
  await runModule(page,"test_first_run.cjs");
  await runModule(page,"test_image_loading.cjs");
  await runModule(page,"test_charge_reminder.cjs");
  await runModule(page,"test_charge_cost_live.cjs");
  await runModule(page,"test_refuelling_card.cjs");
  await runModule(page,"test_dashboard_add.cjs");
  await runModule(page,"test_local_notifications.cjs");
  await runModule(page,"test_notification_persistence.cjs");
  await runModule(page,"test_notification_maintenance.cjs");
  await runModule(page,"test_notification_mobile.cjs");
  await runModule(page,"test_popup_dismiss.cjs");
  await runModule(page,"test_notification_language.cjs");
  await runModule(page,"test_update_rate_box.cjs");
  await runModule(page,"test_stat_history.cjs");
  await runModule(page,"test_field_choices.cjs");
  await runModule(page,"test_energy_loading.cjs");
  await runModule(page,"test_end_user_qa.cjs");
  await runModule(page,"test_feature_updates.cjs");
  await runModule(page,"test_session_filters.cjs");
  await require("./settings_roundtrip.cjs")(page);
  await require("./layout_validation.cjs")(page);
  await runModule(page,"test_mobile_shell.cjs");
  await runModule(page,"test_tab_navigation.cjs");await runModule(page,"test_panel_mobile.cjs");
  runStandalone("test_preconditioning_ui.cjs");
  runStandalone("test_car_log_page.cjs");
  runStandalone("test_climate_running_line.cjs");
  const before=await page.evaluate(()=>window.subscribers.length);
  await page.evaluate(()=>document.querySelector("deepal-companion-panel").remove());
  await page.waitForTimeout(100);
  assert((await page.evaluate(()=>window.subscribers.length))<before,"Panel must unsubscribe on removal");
  const baseline=await page.evaluate(()=>({subscriptions:subscribers.length,intervals:activeIntervals.size}));
  for(let i=0;i<5;i++){
    await page.evaluate(()=>{const panel=document.createElement("deepal-companion-panel");document.querySelector("#panel").append(panel);panel.hass=window.testHass;});
    await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel")?.preview);
    await page.evaluate(()=>document.querySelector("deepal-companion-panel").remove());
    await page.waitForTimeout(100);
  }
  assert.deepEqual(await page.evaluate(()=>({subscriptions:subscribers.length,intervals:activeIntervals.size})),baseline,"Repeated panel openings must release timers and subscriptions");
  /* These pages change the open page and the mocked backend, so they run after the checks above. */
  const freshPanel=async()=>{await page.evaluate(()=>{document.querySelector("deepal-companion-panel")?.remove();location.hash="";const panel=document.createElement("deepal-companion-panel");document.querySelector("#panel").append(panel);panel.hass=window.testHass;});await page.waitForFunction(()=>!!document.querySelector("deepal-companion-panel")?.settings);};
  await freshPanel();await runModule(page,"test_precondition_hero.cjs");
  await freshPanel();await runModule(page,"test_panel_recovery.cjs");
  await freshPanel();await runModule(page,"test_page_headers.cjs");
  await freshPanel();await runModule(page,"test_panel_profile_create.cjs");
  await runModule(page,"test_tyre_top_view.cjs");
  await runModule(page,"test_seat_indicators.cjs");
  await runModule(page,"test_charger_card_row.cjs");
  await freshPanel();await runModule(page,"test_charger_page.cjs");
  await freshPanel();await runModule(page,"test_charging_page_layout.cjs");
  await freshPanel();await runModule(page,"test_boot_loading.cjs");
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS: retained card and 5 organized settings menus; 3 independent cards; visual card profile picker and native preview events; application settings without a card/modal; direct charger settings, profile duplication and archive.");
 } finally {await browser.close();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
