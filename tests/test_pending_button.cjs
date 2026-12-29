const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,".."),outDir=process.argv[2]||null;
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a"><div id="w" style="padding:16px;box-sizing:border-box"></div></body></html>')});

(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const b=await chromium.launch({headless:true});const page=await b.newPage({viewport:{width:422,height:1000}});const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.goto("http://127.0.0.1:"+server.address().port);await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
 await page.evaluate(({vw})=>{
    const now=new Date().toISOString(),st=(v,a={})=>({state:String(v),attributes:a,last_changed:now,last_updated:now});
    const s={};for(const [k,v] of Object.entries({battery_level:79,remaining_range:95,fuel_range:498,fuel_level:53,total_odometer:2811,inside_temperature:26,outside_temperature:22,power_status:"off",license_plate:"TEST"}))s["sensor.s05_"+k]=st(v);
    s["lock.s05_doors"]=st("locked");s["cover.s05_windows"]=st("closed");s["cover.s05_trunk"]=st("closed");
    for(const k of ["front_left_door","front_right_door","rear_left_door","rear_right_door","hood","trunk","charger_plugged","charging","cloud_connection","climate_on","position_lamp","low_beam","high_beam"])s["binary_sensor.s05_"+k]=st(k==="cloud_connection"?"on":"off");
    s["sun.sun"]=st("above_horizon",{elevation:45});s["switch.s05_charge_schedule"]=st("on");s["switch.s05_charge_schedule_to_full"]=st("off");s["time.s05_charge_schedule_start"]=st("23:00:00",{time_zone:"GMT+02:00"});s["time.s05_charge_schedule_end"]=st("07:00:00");window.calls=[];for(const [id,o] of Object.entries(s))o.entity_id=id;
    const hass={locale:{language:"en"},language:"en",user:{id:"a",is_admin:true},states:s,entities:{},devices:{},services:{},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},connection:{subscribeMessage:async()=>()=>{}},callService:async(d,sv,x)=>{window.calls.push([d,sv,x])},callApi:async()=>({}),callWS:async m=>{if(m.type==="deepal_companion/request"&&m.op==="plan_set"){const d=m.data;window.calls.push(["deepal","set_charge_schedule",{start_time:d.start_time,end_time:d.end_time,enabled:d.enabled}]);if("until_full" in d)window.calls.push(["switch",d.until_full?"turn_on":"turn_off",{entity_id:"switch.s05_charge_schedule_to_full"}]);return {ok:true}}if(m.type==="deepal_companion/request"&&m.op==="sessions")return [];if(m.type!=="deepal_companion/request")return {};if(m.op==="list")return [{id:"car",name:"Deepal S05"}];if(m.op==="config_get")return {vehicle_id:"car",view_id:"shot",view_name:"shot",revision:[1,1],config:{prefix:"s05",hero_style:"carview",hero_sky:"neon",car_color:"silver"},charge_prompt:null};return {};},themes:{darkMode:true}};
    const c=document.createElement("deepal-companion-card");c.style.display="block";c.style.width=vw+"px";document.getElementById("w").append(c);
    c.setConfig({type:"custom:deepal-companion-card",view_id:"shot",info:["odometer","charge_plan"]});c.hass=hass;window.card=c;
   },{vw:390});
 await page.waitForTimeout(2000);
 const q=(f,a)=>page.evaluate(f,a);let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++};
 /* a button that waits for the car: the effect needs room above the buttons and the waiting text must stay readable */
 for(const [lay,fx] of [["swipe","arc"],["swipe","pulse"],["swipe","neon"],["split","neon"],["grid","neon"]]){
  await q(([f,l])=>{card._c.button_layout=l;card._c.pending_fx=f;card._pending={lock:{before:"locked",t:Date.now()-12000,sent:false,timer:setTimeout(()=>{},1e6)}};card._force()},[fx,lay]);await page.waitForTimeout(400);
  const r=await q(()=>{const s=card.shadowRoot,a=s.querySelector(".act.pending"),cap=s.querySelector(".cap.s.wait");if(!a||!cap)return null;const box=a.closest(".actions.scroll,.actions.swipe .pages,.actions"),ab=a.getBoundingClientRect(),bb=box.getBoundingClientRect(),cs=getComputedStyle(box);return{text:cap.textContent,top:ab.top-bb.top,clips:/(auto|hidden|scroll)/.test(cs.overflowY),cut:cap.scrollWidth>cap.clientWidth+1||getComputedStyle(cap).textOverflow==="ellipsis"&&cap.scrollWidth>cap.clientWidth};});
  ok(lay+"/"+fx+": waiting button and its text are shown",!!r&&/Waking · 1\ds/.test(r.text));
  ok(lay+"/"+fx+": the waiting text is whole, not cut with …",!!r&&!r.cut);
  ok(lay+"/"+fx+": a clipping row leaves at least 12 px above the button for the effect",!!r&&(!r.clips||r.top>=12));
 }
 /* The three waiting texts stay on one line in every language, so the rows under the buttons do not move, and are whole on a phone. */
 for(const lang of ["en","el","de","es","it"]){
  if(lang!=="en")await page.addScriptTag({url:"/deepal_companion/frontend/lang/"+lang+".js"});
  const rows=await q(async lang=>{const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),out=[],h=card._rawHass;card.hass={...h,language:lang,locale:{language:lang}};
   for(const w of [360,390,430]){card.style.width=w-20+"px";for(const l of ["split","grid"]){card._c.button_layout=l;for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};card._force();await wait(60);const rest=card._el.actions.offsetHeight;
    for(const [age,sent] of [[0,false],[12,false],[12,true]]){card._pending={lock:{before:"locked",t:Date.now()-age*1000,sent,timer:setTimeout(()=>{},1e6)}};card._force();await wait(30);const c=card.shadowRoot.querySelector(".cap.s.wait");out.push({at:w+"/"+l,text:c.textContent,grew:card._el.actions.offsetHeight-rest,cut:c.scrollWidth-c.clientWidth});}}}
   card.style.width="390px";return out;},lang);
  const bad=rows.filter(r=>r.grew||r.cut>1);ok("waiting texts in "+lang+" keep one line "+JSON.stringify(bad.length?bad:[...new Set(rows.map(r=>r.text))]),!bad.length);
 }
 await q(()=>{card.hass={...card._rawHass,language:"en",locale:{language:"en"}};});
 await q(()=>{for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={}});
 /* Security Controls (lockSheetMarkup + card _lockPick): presentation per state, confirmation, cancel, and the exact mocked service call */
 const lk=await q(async()=>{window.calls=window.calls||[];window.calls.length=0;const out={};const html=()=>card._lockHtml();const set=v=>{card._hass.states["lock.s05_doors"]={...card._hass.states["lock.s05_doors"],state:v};};
  card._c.confirm=[...new Set([...(card._c.confirm||[]),"unlock"])];
  set("locked");out.locked=html();set("unlocked");out.unlocked=html();set("unavailable");out.unav=html();set("locked");
  card._pending={lock:{before:"locked",t:Date.now(),sent:true,timer:setTimeout(()=>{},1e6)}};out.pend=html();clearTimeout(card._pending.lock.timer);card._pending={};
  card._lockPick("unlock");out.ask=card._lockAsk;out.askHtml=html();out.callsAfterAsk=window.calls.length;
  card._lockPick("no");out.afterNo=card._lockAsk;out.callsAfterNo=window.calls.length;
  card._lockPick("unlock");card._lockPick("yes");await new Promise(r=>setTimeout(r,0));out.calls=JSON.parse(JSON.stringify(window.calls));
  for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};clearTimeout(card._confirmTimer);return out;});
 ok("lock: locked state shown, both sides enabled",/class="lkt">Locked</.test(lk.locked)&&!/disabled/.test(lk.locked));
 ok("lock: unlocked state uses the warning style",/class="lkb w"/.test(lk.unlocked)&&/class="lkt">Unlocked</.test(lk.unlocked));
 ok("lock: unavailable state disables the switch",/class="lkb b"/.test(lk.unav)&&/disabled/.test(lk.unav));
 ok("lock: pending shows the waiting line and disables the switch",/Waiting for confirmation from the vehicle/.test(lk.pend)&&/disabled/.test(lk.pend));
 ok("lock: unlock asks first, sends nothing",lk.ask==="unlock"&&/class="lkask w"/.test(lk.askHtml)&&lk.callsAfterAsk===0);
 ok("lock: Cancel closes the question, sends nothing",lk.afterNo===null&&lk.callsAfterNo===0);
 ok("lock: confirm sends exactly one lock.unlock to the mapped entity",lk.calls.length===1&&lk.calls[0][0]==="lock"&&lk.calls[0][1]==="unlock"&&JSON.stringify(lk.calls[0][2])===JSON.stringify({entity_id:"lock.s05_doors"}));
/* The message after opening the windows or the trunk. Deepal Alternative reports the four window sensors a moment before the windows
    button's own entity, so the card is drawn in between: the person's own opening is never told as something left open. */
 const notices=(steps,o={})=>q(async([steps,o])=>{
  const names={fl:"binary_sensor.s05_front_left_window_open",fr:"binary_sensor.s05_front_right_window_open",door:"binary_sensor.s05_front_left_door",trunk:"binary_sensor.s05_trunk",lock:"lock.s05_doors",cover:"cover.s05_windows",lid:"cover.s05_trunk"};
  const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),set=(ch)=>{const now=new Date().toISOString(),states={...card._rawHass.states};for(const [k,v] of Object.entries(ch))states[names[k]]={entity_id:names[k],state:v,attributes:{},last_changed:now,last_updated:now};card.hass={...card._rawHass,states};};
  for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};card._opening={};
  set({fl:"off",fr:"off",door:"off",trunk:"off",lock:"locked",cover:"closed",lid:"closed"});card._own={};await wait(60);
  const said=[],toast=card._toast;card._toast=(m,t)=>{said.push([m,t]);};card._actToast=0;window.calls.length=0;
  if(o.press){const a=card._actions().find(x=>x.id===o.press);card._hass={...card._hass,callService:(...c)=>{window.calls.push(c);return o.fail?Promise.reject(Error("Simulated refusal")):new Promise(()=>{});}};card._run(a);await wait(30);}
  if(o.late){for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};} /* its waiting time ended */
  if(o.old)card._opening={[o.press]:{t:Date.now()-o.old,told:false}};
  for(const s of steps){
   if(s.pause){card._actToast=0;for(const x of Object.values(card._own||{}))x.t-=9000;} /* more than 8 seconds later */
   else if(s.press)card._run(card._actions().find(x=>x.id===s.press));
   else set(s);
   await wait(60);
  }
  card._toast=toast;const waiting=Object.keys(card._pending);for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};
  return {said,waiting,sent:window.calls.length};
 },[steps,o]);
 const left=(r)=>r.said.filter(m=>/left open/.test(m[0]));
 let n=await notices([{fl:"on",fr:"on"},{cover:"open"}],{press:"windows"});
 ok("windows opened with the button, sensors first: only Windows opened "+JSON.stringify(n.said),JSON.stringify(n.said)===JSON.stringify([["Windows opened","ok"]])&&!n.waiting.length&&n.sent===1);
 n=await notices([{trunk:"on"},{lid:"open"}],{press:"trunk"});
 ok("trunk opened with the button, sensor first: only Trunk opened "+JSON.stringify(n.said),JSON.stringify(n.said)===JSON.stringify([["Trunk opened","ok"]]));
 n=await notices([{fl:"on",fr:"on"},{cover:"open"}],{press:"windows",late:true});
 ok("the car answers after the waiting time: Windows opened, not left open "+JSON.stringify(n.said),JSON.stringify(n.said)===JSON.stringify([["Windows opened","ok"]]));
 n=await notices([{fl:"on"},{pause:1},{fr:"on"},{pause:1},{cover:"open"}],{press:"windows",late:true});
 ok("a slow car reports the windows one by one: told once, never left open "+JSON.stringify(n.said),JSON.stringify(n.said)===JSON.stringify([["Windows opened","ok"]]));
 n=await notices([{fl:"on"},{cover:"open"},{pause:1},{fr:"on"}],{press:"windows"});
 ok("a window that follows after the button's own message is part of the same press "+JSON.stringify(n.said),JSON.stringify(n.said)===JSON.stringify([["Windows opened","ok"]]));
 n=await notices([{fl:"on",cover:"open"},{pause:1},{press:"windows"},{fl:"off",cover:"closed"},{pause:1},{fl:"on"}],{press:"windows"});
 ok("closed again with the button: a window opened after that is told "+JSON.stringify(n.said),left(n).length===1&&/Front left window/.test(left(n)[0][0]));
 n=await notices([{fl:"on",door:"on"},{cover:"open"}],{press:"windows"});
 ok("a door that opens meanwhile is still told, without the windows "+JSON.stringify(n.said),left(n).length===1&&/Front left door/.test(left(n)[0][0])&&!/window/.test(left(n)[0][0]));
 n=await notices([{fl:"on",fr:"on"},{cover:"open"}]);
 ok("windows opened by someone else are still told "+JSON.stringify(n.said),left(n).length===1&&/Front left window, Front right window/.test(left(n)[0][0])&&left(n)[0][1]==="error"&&n.sent===0);
 n=await notices([{fl:"on"}],{press:"windows",late:true,old:10*60e3});
 ok("a press of 10 minutes ago explains nothing any more "+JSON.stringify(n.said),left(n).length===1);
 /* A button's own message silences only the change that this button asked for. */
 n=await notices([{cover:"open"},{lock:"unlocked"}],{press:"windows"});
 ok("the car is unlocked elsewhere right after an own press: still told "+JSON.stringify(n.said),n.said.some(m=>m[0]==="Vehicle unlocked"));
 n=await notices([{lock:"unlocked"}],{press:"lock"});
 ok("an own unlock is told once, by the button "+JSON.stringify(n.said),n.said.length<=1&&!n.said.some(m=>m[0]==="Vehicle unlocked"&&m[1]==="warn"));
 n=await notices([{door:"on"}],{press:"lock"});
 ok("a door left open right after an own press is told "+JSON.stringify(n.said),left(n).length===1);
 n=await notices([{fl:"on"}],{press:"windows",fail:true});
 ok("a refused press explains no later opening "+JSON.stringify(n.said),left(n).length===1);
 /* Every command from the button row, one after the other: the question comes first and sends nothing, Cancel sends nothing, Yes sends
    exactly one mocked call, and a second press while the car has not answered sends nothing more. */
 const commands=await q(async()=>{
  const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),out=[],rest=()=>{for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};card._dropConfirm();card._force();};
  const cases=[["lock","lock.s05_doors","locked","unlock","lock","unlock"],["lock","lock.s05_doors","unlocked","lock","lock","lock"],["windows","cover.s05_windows","closed","windows","cover","toggle"],
   ["trunk","cover.s05_trunk","closed","trunk","cover","toggle"],["climate","climate.s05_cabin_climate","off","climate","climate","turn_on"]];
  card._c.confirm=["unlock","trunk","windows","lock","climate"]; /* the default list of source/core/defaults.js */
  for(const [id,entity,state,key,domain,service] of cases){
   const now=new Date().toISOString(),states={...card._rawHass.states,[entity]:{entity_id:entity,state,attributes:domain==="climate"?{hvac_modes:["off","heat_cool"],supported_features:385,temperature:22}:{},last_changed:now,last_updated:now}};
   card.hass={...card._rawHass,states,services:{climate:{turn_on:{},turn_off:{},set_hvac_mode:{},set_temperature:{}}}};rest();window.calls.length=0;await wait(30);
   const row={name:id+" "+state};
   card._onAction(id);await wait(30);row.asked=card._confirm?.key===key&&!!card._el.box.querySelector('[data-sheet="yes"]');row.afterAsk=window.calls.length;
   card._el.box.querySelector(".lksw [data-close]")?.click();await wait(30);row.cancelled=!card._confirm;row.afterCancel=window.calls.length;
   card._onAction(id);await wait(30);card._el.box.querySelector('[data-sheet="yes"]')?.click();await wait(30);row.sent=JSON.parse(JSON.stringify(window.calls));row.waiting=!!card._pending[id];
   card._onAction(id);await wait(30);row.askedAgain=!!card._confirm;card._c.confirm=[];card._onAction(id);await wait(30);card._c.confirm=["unlock","trunk","windows","lock","climate"];row.afterSecond=window.calls.length;
   row.right=row.sent.length===1&&row.sent[0][0]===domain&&(domain==="climate"?/^(turn_on|set_hvac_mode|set_temperature)$/.test(row.sent[0][1]):row.sent[0][1]===service)&&row.sent[0][2].entity_id===entity;
   rest();out.push(row);
  }
  return out;
 });
 /* every question names the pressed action in large; the state of the locks appears only when the locks are what changes */
 const questions=await q(()=>{const at={};for(const key of ["refresh","flash","honk","find","climate_temp","climate","windows","trunk","unlock","lock"]){const d=document.createElement("div");d.innerHTML=card._askHtml(key);at[key]=[d.querySelector(".lkt").textContent,d.querySelector(".lks").textContent,d.querySelectorAll("#askq").length];}return at;});
 const says={refresh:["Refresh data?","New data will be requested from the vehicle."],flash:["Flash the lights?","The vehicle lights will flash."],honk:["Sound the horn?","The vehicle horn will sound."],
  find:["Locate the vehicle?","The lights will flash and the horn will sound."],climate_temp:["Turn on climate?","Changing the temperature will turn on the car's climate."],climate:["Turn on climate?","Now: Off"],
  windows:["Open the windows?","Now: Closed"],trunk:["Open the trunk?","Now: Closed"],unlock:["Unlock the vehicle?",/All closed/],lock:["Lock the vehicle?",/All closed/]};
 for(const [key,[head,sub]] of Object.entries(says)){const [h,s,n]=questions[key];ok("question "+key+": "+h+" | "+s,h===head&&(sub instanceof RegExp?sub.test(s):s===sub)&&n===1);}
 for(const c of commands){
  ok(c.name+": the button asks first and sends nothing",c.asked&&c.afterAsk===0);
  ok(c.name+": Cancel sends nothing",c.cancelled&&c.afterCancel===0);
  ok(c.name+": Yes sends exactly one call "+JSON.stringify(c.sent),c.right&&c.waiting);
  ok(c.name+": a second press while waiting asks and sends nothing",!c.askedAgain&&c.afterSecond===1);
 }
 /* An answer of Home Assistant that arrives when the button no longer waits (its time ended, the car already confirmed, or a newer
    press took over) says nothing and touches nothing. */
 const late=await q(async()=>{
  const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),out={},toast=card._toast,service=card._hass;let said=[];card._toast=(m)=>{said.push(m);};
  for(const how of ["ended","newer","fails"]){
   for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};said=[];const answers=[];
   card._hass={...service,callService:()=>new Promise((yes,no)=>answers.push([yes,no]))};
   const a=card._actions().find(x=>x.id==="windows");card._run(a);await wait(10);
   clearTimeout(card._pending.windows.timer);delete card._pending.windows;
   if(how==="newer"){card._run(card._actions().find(x=>x.id==="windows"));await wait(10);}
   const before=card._pending.windows;said=[];if(how==="fails")answers[0][1](Error("Simulated late refusal"));else answers[0][0]();await wait(30);
   out[how]={said:[...said],same:card._pending.windows===before,sent:before?before.sent:null};
  }
  for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};card._toast=toast;card._hass=service;return out;
 });
 ok("a late answer after the waiting time says nothing "+JSON.stringify(late.ended),!late.ended.said.length&&late.ended.same);
 ok("a late answer of an older press leaves the newer one waiting "+JSON.stringify(late.newer),!late.newer.said.length&&late.newer.same&&late.newer.sent===false);
 ok("a late refusal after the waiting time says nothing "+JSON.stringify(late.fails),!late.fails.said.length&&late.fails.same);
 /* Keys pressed inside another card belong to that card, also when it is placed inside this one's keyboard scope. */
 const keys=await q(()=>{const a=card,other=document.createElement(a.localName);let used=0;const ev=(path)=>({key:"Enter",target:path[0],composedPath:()=>path,preventDefault(){used++;},stopPropagation(){}});
  a._key(ev([other,document.body]));return used;});
 ok("a key pressed in another card does nothing here",keys===0);
 /* A card taken off the page (another dashboard is opened) forgets what it waited for: no timer stays, no later message, and nothing is sent when it comes back. */
 const gone=await q(async()=>{
  const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),said=[],toast=card._toast,home=card.parentNode;for(const p of Object.values(card._pending))clearTimeout(p.timer);card._pending={};window.calls.length=0;
  const a={...card._actions().find(x=>x.id==="windows"),timeout:120};card._run(a);await wait(20);const waited=!!card._pending.windows,sent=window.calls.length;
  card._toast=(m)=>{said.push(m);};const cleared=[],real=window.clearTimeout,timer=card._pending.windows.timer;window.clearTimeout=(id)=>{cleared.push(id);real(id);};
  card.remove();window.clearTimeout=real;const left=Object.keys(card._pending).length;home.append(card);await wait(250);card._toast=toast;
  return {waited,sent,left,stopped:cleared.includes(timer),said,after:window.calls.length};
 });
 ok("a removed card stops waiting: timer cleared, no late message, nothing sent again "+JSON.stringify(gone),gone.waited&&gone.sent===1&&gone.left===0&&gone.stopped&&!gone.said.length&&gone.after===1);
 console.log(errs.length?"page errors: "+errs.join(" | "):"no page errors");await b.close();server.close();process.exit(fails||errs.length?1:0);
})();
