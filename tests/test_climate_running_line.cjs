const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,".."),outDir=process.argv[2]||null;
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a"><div id="w" style="padding:16px;box-sizing:border-box"></div></body></html>')});

(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const b=await chromium.launch({headless:true});const page=await b.newPage({viewport:{width:422,height:1000},hasTouch:true});const errs=[];page.on("pageerror",e=>errs.push(e.message));
 await page.goto("http://127.0.0.1:"+server.address().port);await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
 await page.evaluate(({vw})=>{
    const now=new Date().toISOString(),st=(v,a={})=>({state:String(v),attributes:a,last_changed:now,last_updated:now});
    const s={};for(const [k,v] of Object.entries({battery_level:79,remaining_range:95,fuel_range:498,fuel_level:53,total_odometer:2811,inside_temperature:26,outside_temperature:22,power_status:"off",license_plate:"TEST"}))s["sensor.s05_"+k]=st(v);
    s["lock.s05_doors"]=st("locked");s["cover.s05_windows"]=st("closed");s["cover.s05_trunk"]=st("closed");
    for(const k of ["front_left_door","front_right_door","rear_left_door","rear_right_door","hood","trunk","charger_plugged","charging","cloud_connection","position_lamp","low_beam","high_beam"])s["binary_sensor.s05_"+k]=st(k==="cloud_connection"?"on":"off");
    s["sun.sun"]=st("above_horizon",{elevation:45});s["switch.s05_charge_schedule"]=st("on");s["time.s05_charge_schedule_start"]=st("23:00:00",{time_zone:"GMT+02:00"});s["time.s05_charge_schedule_end"]=st("07:00:00");window.calls=[];window.ops=[];window.pcStart={accepted:true};for(const [id,o] of Object.entries(s))o.entity_id=id;
    s["binary_sensor.s05_climate_on"]=st("on");s["binary_sensor.s05_climate_on"].entity_id="binary_sensor.s05_climate_on";window.pcReply={state:{status:"IDLE",owner:"deepal_app"},config:{},climate:{on:false}};s["climate.s05_cabin_climate"]=st("heat_cool",{temperature:22,min_temp:16,max_temp:32,target_temp_step:0.5,supported_features:384,hvac_modes:["off","heat_cool"]});s["climate.s05_cabin_climate"].entity_id="climate.s05_cabin_climate";window.pcGets=0;
    const hass={locale:{language:"en"},language:"en",user:{id:"a",is_admin:true},states:s,entities:{},devices:{},services:{},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},connection:{subscribeMessage:async()=>()=>{}},callService:async(d,sv,x)=>{window.calls.push([d,sv,x])},callApi:async()=>({}),callWS:async m=>{if(m.type==="deepal_companion/request"&&m.op==="precondition_get"){window.pcGets++;return window.pcHold?window.pcHold.p:window.pcReply}if(m.type==="deepal_companion/request"&&/^precondition_(start|stop|set)$/.test(m.op)){window.ops.push([m.op,m.data]);if(m.op==="precondition_start"&&window.pcThen)window.pcReply=window.pcThen;return window.pcStart}if(m.type==="deepal_companion/request"&&m.op==="sessions")return [];if(m.type!=="deepal_companion/request")return {};if(m.op==="list")return [{id:"car",name:"Deepal S05"}];if(m.op==="config_get")return {vehicle_id:"car",view_id:"shot",view_name:"shot",revision:[1,1],config:{prefix:"s05",hero_style:"carview",hero_sky:"neon",car_color:"silver"},charge_prompt:null};return {};},themes:{darkMode:true},companionRequest:async op=>{if(op==="precondition_get")return window.pcReply;return {}}};
    const c=document.createElement("deepal-companion-card");c.style.display="block";c.style.width=vw+"px";document.getElementById("w").append(c);
    c.setConfig({type:"custom:deepal-companion-card",view_id:"shot"});c.hass=hass;window.card=c;
   },{vw:390});
 await page.waitForTimeout(1500);
 const q=(f)=>page.evaluate(f);let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++};
 await q(()=>{card._view="climate";card._force()});await page.waitForTimeout(1200);
 const part=()=>q(()=>{const r=card.shadowRoot,x=(s)=>r.querySelector("#pqx "+s),a=[...r.querySelectorAll("#pqx .cln-c b")].map(n=>n.textContent);return {temp:a[0],time:a[1],go:x("[data-pq-go]").textContent,off:x("[data-pq-go]").disabled,hold:x("[data-pq-go]").hasAttribute("data-pq-hold"),steps:r.querySelectorAll("#pqx [data-pq-s]").length,flat:x("#pk").classList.contains("flat"),note:x(".cln-s")?.textContent||""}});
 const run=await part();ok("climate on, not started by Companion: Running with Stop, no invented end "+JSON.stringify(run),run.time==="Running"&&run.go==="Stop"&&run.flat&&run.steps===2);
 await q(()=>{const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="off";card._hass=Object.assign({},card._hass);card._force()});await page.waitForTimeout(800);
 const idle=await part();ok("climate off: temperature, minutes and Start "+JSON.stringify(idle),idle.temp==="22°"&&idle.time==="10"&&idle.go==="Start"&&!idle.off&&!idle.hold&&idle.steps===4&&!idle.flat);
 ok("the picture has no buttons of its own; Departure and schedules are at the bottom", await q(()=>!card.shadowRoot.querySelector("#dash button")&&!!card.shadowRoot.querySelector("[data-pq-later] [data-precondition]")&&!!card.shadowRoot.querySelector("[data-pq-later] [data-dep-entry]")));
 /* the air (CompanionAirflow): one flow that readings never restart, a colour without a jump, no drawing when nobody sees it */
 {const air=()=>q(()=>{const a=card._climate.air;return {t:a.t,raf:!!a.raf}});
 await q(()=>{card._view="climate";const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="on";card._hass=Object.assign({},card._hass);card._force();window.flow=card._climate.air});await page.waitForTimeout(300);
 const run=await air();await q(()=>{for(let i=0;i<3;i++){card._hass.states["sensor.s05_inside_temperature"].state=String(20+i);card._hass=Object.assign({},card._hass);card._force()}});await page.waitForTimeout(200);
 ok("new readings leave the same air running", await q(()=>flow===card._climate.air&&flow.cv.isConnected)&&run.raf&&(await air()).t>run.t);
 const jump=await q(()=>{const at=(v)=>{card._airTone(v);return flow.cv.style.getPropertyValue("--a2").match(/\d+/g).map(Number)};let m=0,last=at(16);for(let v=16.5;v<=32;v+=.5){const c=at(v);m=Math.max(m,...c.map((x,i)=>Math.abs(x-last[i])));last=c}card._force();return m});
 ok("the colour of the air glides over 16 to 32 °C, largest step "+jump, jump>0&&jump<60);
 ok("the point has the colour of the air",await q(()=>[18,22,23,28].every(v=>{card._airTone(v);const a=flow.cv.style.getPropertyValue("--a2");return !!a&&a===getComputedStyle(card._el.pk).getPropertyValue("--a2")})));
 const rests=async(name)=>{await page.waitForTimeout(900);const a=await air();await page.waitForTimeout(150);const b=await air();ok("no air is drawn "+name,!b.raf&&a.t===b.t)};
 await q(()=>{const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="off";card._hass=Object.assign({},card._hass);card._force()});await rests("while the climate is off");
 await q(()=>{const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="on";card._hass=Object.assign({},card._hass);card._force()});await page.emulateMedia({reducedMotion:"reduce"});await rests("again and again with reduced motion");await page.emulateMedia({reducedMotion:"no-preference"});
 await q(()=>{card._force();card._view=null;card._force()});await rests("with the window closed");
 await q(()=>{card._view="climate";card._force()});await page.waitForTimeout(100);ok("the air runs again when the window opens",(await air()).raf);}
 /* Climate component (CompanionClimate): field, exact payload, lifecycle */
 await q(()=>{const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="on";card._hass=Object.assign({},card._hass);card._force()});await page.waitForTimeout(600);
 ok("one climate instance per card, owning the field", await q(()=>card._climate===card._climate&&card._climate.pk&&card._climate.pk.vals.length===33));
 ok("while it runs the car's target is shown", await q(()=>!card._el.pk.hidden&&card.shadowRoot.querySelector("#pqx .cln-c b").textContent==="22°"));
const shows=(fmt)=>page.evaluate(async(fmt)=>{const h=card._rawHass||card._hass;card.hass={...h,locale:{...(h.locale||{}),number_format:fmt}};card._climate.tpend=22.5;card._force();await new Promise(r=>setTimeout(r,150));const v=card.shadowRoot.querySelector("#pqx .cln-c b").textContent;card._climate.tpend=undefined;card._force();return v},fmt);
 const comma=await shows("decimal_comma"),dot=await shows("comma_decimal");
 ok("the temperature follows the number format "+comma+" "+dot,comma==="22,5°"&&dot==="22.5°");
 ok("render sends no command", await q(()=>window.calls.length===0));
 await q(()=>card._tempStep(1));await page.waitForTimeout(1100);
 ok("step sends the unchanged set_temperature payload once", await q(()=>JSON.stringify(window.calls)===JSON.stringify([["climate","set_temperature",{entity_id:"climate.s05_cabin_climate",temperature:22.5}]])));
 ok("a new target while the climate is off also asks it to turn on", await q(async()=>{const calls=window.calls,s=card._hass.states["binary_sensor.s05_climate_on"];window.calls=[];s.state="off";await card._climate.setTarget(23);s.state="on";const got=JSON.stringify(window.calls);window.calls=calls;return got===JSON.stringify([["climate","set_temperature",{entity_id:"climate.s05_cabin_climate",temperature:23,hvac_mode:"heat_cool"}]])}));
 ok("pending target is shown until confirmed", await q(()=>card._tpend===22.5));
 ok("power button payload unchanged", await q(()=>JSON.stringify(card._climateCall(false))==='["climate","turn_off","climate.cabin_climate"]'&&JSON.stringify(card._climateCall(true))==='["climate","turn_on","climate.cabin_climate"]'));
 /* detach while a precondition_get is in flight: the late answer is dropped, timers end, no new request while detached */
 const life=await q(async()=>{const cl=card._climate;while(cl.pcBusy)await new Promise(r=>setTimeout(r,20));let res;window.pcHold={p:new Promise(r=>res=r)};const before=window.pcGets;cl.pcAt=0;cl.fetch(true);const sent=window.pcGets-before;
   const prev=JSON.stringify(cl.pcInfo);card.remove();
   window.pcHold=null;res({state:{status:"ACTIVE",owner:"companion",session_start:1},config:{},climate:{on:true},estimated_remaining:300});await new Promise(r=>setTimeout(r,50));
   const late=JSON.stringify(cl.pcInfo)===prev&&cl.pcAt===0;const g=window.pcGets;cl.fetch(true);card._pcFetch(true);card.hass=Object.assign({},card._hass);await new Promise(r=>setTimeout(r,300));
   return {sent,late,detachedReq:window.pcGets-g,timers:!cl.pqTk&&!cl.pqPoll&&!cl.pkRaf}});
 ok("in-flight fetch sent once", life.sent===1);
 ok("late answer after detach is dropped", life.late);
 ok("detached card sends no preconditioning request", life.detachedReq===0);
 ok("detach clears the climate interval, poll and animation frame", life.timers);
 ok("repeated destroy is safe", await q(()=>{card._climate.destroy();card._climate.destroy();return true}));
 const re=await q(async()=>{const g=window.pcGets;document.getElementById("w").append(card);card._view="climate";card._force();await new Promise(r=>setTimeout(r,800));return {req:window.pcGets-g,line:!!card.shadowRoot.querySelector("#pqx").textContent}});
 ok("reconnect repaints and fetches once", re.req===1&&re.line);
 ok("a second card has its own climate state", await q(()=>{const c2=document.createElement("deepal-companion-card");c2.setConfig({type:"custom:deepal-companion-card",view_id:"shot"});c2._climate.pick={t:30,m:3};return c2._climate!==card._climate&&card._climate.chosen().m!==3}));
 /* Choosing sends nothing; one start sends both values; the user's settings that touch it */
 const setup=(cfg={},attrs={},pick={})=>page.evaluate(async([cfg,attrs,pick])=>{const cl=card._climate;clearTimeout(cl.pqPoll);clearInterval(cl.pqTk);for(const k of ["tTimer","tTimer2","plain"])clearTimeout(cl[k]);Object.assign(cl,{pqTk:null,pqPoll:null,pqBusy:"",pqSent:0,plain:0,ran:null,drag:null,tpend:undefined,pick});card._closeSheet();card._force();for(let i=0;i<60&&card._el.sheet.matches(".show,.closing");i++)await new Promise(x=>setTimeout(x,25)); /* the question slides away: a finger before that would land on it */
   window.pcThen=null;window.pcStart={accepted:true};window.pcReply={state:{status:"IDLE"},config:{default_duration:10,schedules:[]},climate:{on:false}};
   const r=card._rawHass||card._hass,e=r.states["climate.s05_cabin_climate"];r.states["binary_sensor.s05_climate_on"].state="off";e.state="off";e.attributes={temperature:22,min_temp:18,max_temp:32,target_temp_step:0.5,supported_features:385,hvac_modes:["off","heat_cool"],...attrs};
   card._c={...card._c,confirm:[],confirm_temp:true,climate_on_mode:null,...cfg};card._pending={};card._view="climate";while(cl.pcBusy)await new Promise(x=>setTimeout(x,20));cl.pcAt=0;cl.fetch(true);await new Promise(x=>setTimeout(x,120));window.calls=[];window.ops=[];card._force();await new Promise(x=>setTimeout(x,60));},[cfg,attrs,pick]);
 const goes=()=>page.evaluate(async()=>{const r=card._rawHass||card._hass;r.states["binary_sensor.s05_climate_on"].state="on";r.states["climate.s05_cabin_climate"].state="heat_cool";window.pcReply={state:{status:"ACTIVE",owner:"companion",session_start:1},config:{schedules:[]},climate:{on:true},estimated_remaining:400};const c=card._climate;c.pcAt=0;c.fetch(true);await new Promise(x=>setTimeout(x,120));card._force();await new Promise(x=>setTimeout(x,60));window.ops=[];window.calls=[]});
 const tap=(s)=>page.evaluate(async s=>{const n=card.shadowRoot.querySelector(s);n.dispatchEvent(new MouseEvent("click",{bubbles:true,composed:true,detail:1}));await new Promise(r=>setTimeout(r,80));},s);
 const sent=()=>q(()=>JSON.stringify([window.ops,window.calls])),yes=()=>tap('#box [data-sheet="yes"]');
 const timed=(t,d)=>JSON.stringify([[["precondition_start",{temperature:t,duration:d}]],[]]),none="[[],[]]",plain=(x)=>JSON.stringify([[],[["climate","set_temperature",{entity_id:"climate.s05_cabin_climate",...x}]]]);
 const cdp=await page.context().newCDPSession(page),touch=(type,x,y)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"||type==="touchCancel"?[]:[{x,y}]});
 const spot=(sel)=>page.evaluate(sel=>{const n=card.shadowRoot.querySelector(sel);n.scrollIntoView({block:"center"});const r=n.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,l:r.left,b:r.bottom,w:r.width,h:r.height}},sel);
 const point=async(t,m)=>{const a=await spot("#pk .pk-a"),r=await q(()=>[card._climate.pk.min,card._climate.pk.max]);return [a.l+a.w*(t-r[0])/(r[1]-r[0]),a.b-a.h*m/15]};
 const drag=async(from,to,keep)=>{await touch("touchStart",...from);for(let i=1;i<=8;i++)await touch("touchMove",from[0]+(to[0]-from[0])*i/8,from[1]+(to[1]-from[1])*i/8);if(!keep)await touch("touchEnd");await page.waitForTimeout(80)};
 const hold=async(ms,dx=0)=>{const b=await spot("[data-pq-go]");await touch("touchStart",b.x,b.y);if(dx)await touch("touchMove",b.x+dx,b.y);await page.waitForTimeout(ms);await touch("touchEnd");await page.waitForTimeout(80)};
 const val=async()=>{const p=await part();return p.temp+" "+p.time};
 await setup();const top0=await q(()=>card.shadowRoot.getElementById("vbox").scrollTop);await drag(await point(22,10),await point(25,5),true);
 ok("a finger moves both values at once and nothing is sent "+await val(),await val()==="25° 5"&&await sent()===none);
 await q(()=>{const e=card._hass.states["climate.s05_cabin_climate"];e.attributes={...e.attributes,temperature:19};card._hass=Object.assign({},card._hass);card._force()});ok("a reading during the drag does not move the point",await val()==="25° 5");
 await drag(await point(25,5),await point(25,12));ok("the drag neither scrolls nor closes the window "+await val(),await q((t)=>card._view==="climate"&&card.shadowRoot.getElementById("vsheet").classList.contains("show"))&&await q(()=>card.shadowRoot.getElementById("vbox").scrollTop)===top0&&await val()==="25° 12");
 await q(()=>{card._force();card._view=null;card._force();card._view="climate";card._force()});ok("the choice stays after the window was closed, not the car's last target",await val()==="25° 12"&&await sent()===none);
 ok("the choice is remembered on this device",await q(()=>Object.keys(localStorage).some(k=>/climate/.test(k)&&/"t":25,"m":12/.test(localStorage.getItem(k)))));
 await tap("[data-pq-s='t+']");await tap("[data-pq-s='m-']");ok("the buttons change each value by one step and send nothing "+await val(),await val()==="25.5° 11"&&await sent()===none);
 await setup({},{},{t:32,m:15,u:"°C"});ok("the ends of the range",await q(()=>["t+","m+"].every(k=>card.shadowRoot.querySelector(`[data-pq-s="${k}"]`).disabled)));
 /* the start: hold with the confirmation off, one question with it on */
 await setup({},{},{t:25,m:10,u:"°C"});const h=await part();ok("confirmation off: Hold to start",h.go==="Hold to start"&&h.hold);
 await hold(250);ok("a short touch starts nothing",await sent()===none);await hold(900,30);ok("a finger that slides away starts nothing",await sent()===none);
 {const b=await spot("[data-pq-go]");await touch("touchStart",b.x,b.y);await page.waitForTimeout(200);await touch("touchCancel");await page.waitForTimeout(800);ok("a scroll that takes over starts nothing",await sent()===none);}
 await hold(1000);ok("holding sends exactly one command with both values "+await sent(),await sent()===timed(25,10));
 /* the car reports the start only after it was asked, whenever the card reads it */
 const answers=()=>q(()=>{window.pcThen={...window.pcReply,state:{status:"STARTING",owner:"companion"}}});
 await setup({},{},{t:25,m:10,u:"°C"});await answers();{const b=await spot("[data-pq-go]");await touch("touchStart",b.x,b.y);await page.waitForFunction(()=>/Stop/.test(card.shadowRoot.querySelector("[data-pq-go]").textContent),null,{timeout:10000});await touch("touchEnd");await page.waitForTimeout(80);}ok("the finger that leaves after a hold does not press the Stop that took its place "+await sent(),(await part()).go==="Stop"&&await sent()===timed(25,10));
 /* somebody else starts the climate while the finger is down: the button turns into Stop under it, and leaving it sends nothing */
 const other=()=>q(async()=>{window.pcReply={...window.pcReply,state:{status:"STARTING",owner:"companion"}};const c=card._climate;while(c.pcBusy)await new Promise(r=>setTimeout(r,20));c.pcAt=0;c.fetch(true);while(c.pcBusy)await new Promise(r=>setTimeout(r,20));card._force()});
 for(const confirm of [[],["climate"]]){await setup({confirm},{},{t:25,m:10,u:"°C"});const b=await spot("[data-pq-go]");await touch("touchStart",b.x,b.y);await other();const now=(await part()).go;await touch("touchEnd");await page.waitForTimeout(150);
  ok("a start from elsewhere under the finger is not stopped, confirmation "+(confirm.length?"on ":"off ")+await sent(),now==="Stop"&&await sent()===none);
  await hold(60);ok("and a new touch on Stop stops it",await sent()===JSON.stringify([[["precondition_stop",{}]],[]]));}
 await setup({},{},{t:25,m:10,u:"°C"});await hold(1000);await hold(1000);await tap("[data-pq-s='t+']");await drag(await point(25,10),await point(30,3));ok("nothing more goes out before the car answers, and the point stays",await sent()===timed(25,10)&&(await part()).temp==="25°");
 await setup({},{},{t:25,m:10,u:"°C"});await q(async()=>{card.shadowRoot.querySelector("[data-pq-go]").dispatchEvent(new MouseEvent("click",{bubbles:true,composed:true,detail:0}));await new Promise(r=>setTimeout(r,80))});ok("from a keyboard or a screen reader it asks instead",await sent()===none&&await q(()=>card._confirm?.key==="climate"));await q(()=>card._closeTop());
 await setup({confirm:["climate"]},{},{t:25,m:10,u:"°C"});ok("confirmation on: a plain Start, not a hold",(await part()).go==="Start"&&!(await part()).hold);
 await tap("[data-pq-go]");ok("one question with both values "+await q(()=>card.shadowRoot.querySelector("#askq")?.textContent),await sent()===none&&await q(()=>/25° for 10 min/.test(card.shadowRoot.querySelector("#askq").textContent)));
 await q(()=>card._closeTop());await page.waitForTimeout(60);ok("Cancel sends nothing and keeps the choice",await sent()===none&&await val()==="25° 10");
 await tap("[data-pq-go]");await yes();ok("Confirm sends exactly one command with both values",await sent()===timed(25,10));
 await setup({},{},{t:25,m:10,u:"°C"});await q(()=>{window.pcStart={accepted:false,reason:"battery_low"}});await hold(1000);ok("a refused start says why and keeps the choice",await q(()=>/protection level/.test(card._toastState?.msg||""))&&await val()==="25° 10");
 /* where a timed start is not possible: no minutes, the plain command, once */
 await setup({climate_on_mode:"cool"},{hvac_modes:["off","heat_cool","cool"]},{t:25,m:10,u:"°C"});const own=await part();ok("Climate on-mode of the user: no minutes "+JSON.stringify(own),own.flat&&own.steps===2&&/car decides/.test(own.note));
 await setup({},{min_temp:16},{t:17,m:10,u:"°C"});const low=await part();await hold(1000);await hold(1000);ok("under 18 the plain command goes, once, not raised "+await sent(),low.flat&&await sent()===plain({temperature:17,hvac_mode:"heat_cool"}));
 await setup();await q(()=>card._tempStep(1));await page.waitForTimeout(950);ok("Confirm temperature change: the tile's + asks first",await sent()===none&&await q(()=>card._confirm?.key==="climate_temp"));await yes();ok("and then sends the plain command",await sent()===plain({temperature:22.5,hvac_mode:"heat_cool"}));
 /* while it runs */
 await setup({},{},{t:25,m:10,u:"°C"});await answers();await hold(1000);await goes();await q(()=>{const e=card._hass.states["climate.s05_cabin_climate"];e.attributes={...e.attributes,temperature:25};card._climate.tpend=undefined;card._force()});
 const live=await part();ok("running: the time left, Stop, and the point lower than it began "+JSON.stringify(live),live.temp==="25°"&&/^06:(40|3\d)$/.test(live.time)&&live.go==="Stop"&&await q(()=>card._el.pk.classList.contains("fell")&&parseFloat(card._el.pk.style.getPropertyValue("--py"))<45));
 const y=400/60;await drag(await point(20,12),await point(30,12));ok("a touch beside the point changes nothing",await sent()===none&&(await part()).temp==="25°");
 await drag(await point(25,y),await point(28,y),true);ok("the new temperature is shown, not sent, while the finger is down",await sent()===none&&(await part()).temp==="28°");await touch("touchEnd");await page.waitForTimeout(80);ok("and sent once when it leaves "+await sent(),await sent()===plain({temperature:28}));
 await setup({},{},{t:25,m:10,u:"°C"});await goes();for(let i=0;i<3;i++)await tap("[data-pq-s='t+']");await page.waitForTimeout(950);ok("three steps are one command "+await sent(),await sent()===plain({temperature:23.5}));
 ok("Stop is the same button after readings", await q(async()=>{const b=card.shadowRoot.querySelector("[data-pq-go]");await new Promise(r=>setTimeout(r,2300));card._force();return b.isConnected&&b===card.shadowRoot.querySelector("[data-pq-go]")}));
 await q(()=>{window.ops=[];window.calls=[]});await tap("[data-pq-go]");ok("Stop ends the session once",await sent()===JSON.stringify([[["precondition_stop",{}]],[]]));
 /* the light behind the round button of the Temperature tile (CompanionClimateGlow) and the number that runs to the target */
 {const state=(on,inside,target)=>q(`(()=>{const S=card._hass.states;S["binary_sensor.s05_climate_on"].state="${on}";S["sensor.s05_inside_temperature"].state="${inside}";const e=S["climate.s05_cabin_climate"];e.attributes={...e.attributes,temperature:${target}};card._climate.tpend=undefined;card._hass=Object.assign({},card._hass);card._force()})()`);
 const seen=()=>q(()=>{const k=card.shadowRoot.querySelector(".knob"),g=card._climateGlow,cv=k.querySelector("canvas.kg");let lit=0;if(cv&&cv.width){const d=cv.getContext("2d").getImageData(0,0,cv.width,cv.height).data,m=cv.width/2,R=cv.width/192*55.4;for(let a=0;a<360;a+=2){const x=Math.round(m+Math.cos(a*Math.PI/180)*R),y=Math.round(m+Math.sin(a*Math.PI/180)*R);if(d[(y*cv.width+x)*4+3]>70)lit++}}return {lit,on:k.classList.contains("on"),num:[...k.querySelectorAll(".kt b")].map(b=>b.textContent),cv:!!cv,same:!window.glowCv||window.glowCv===cv,raf:!!g?.raf,warm:g?.warm,h:k.parentNode.offsetHeight,label:k.getAttribute("aria-label")}});
 await page.emulateMedia({reducedMotion:"no-preference"});await q(()=>{card._view=null;card._closeSheet?.();card._force()});await state("off",30,20);await page.waitForTimeout(900);
 const off=await seen();ok("tile, climate off: no light, no number "+JSON.stringify(off),!off.cv&&!off.on&&off.num.length===0&&!off.raf);
 await state("on",30,20);const from=(await seen()).num[0];await page.waitForTimeout(500);const mid=await seen();ok("at the start the number runs from the inside temperature "+from+" "+mid.num,/^(30|29|28)°$/.test(from)&&mid.num.every(n=>parseInt(n)>20&&parseInt(n)<30));
 await q(()=>{window.glowCv=card.shadowRoot.querySelector("canvas.kg")});await state("on",29,20);const more=await seen();ok("a reading during the start does not restart it "+more.num,more.same&&parseInt(more.num[0])<=parseInt(mid.num[0]));
 await page.waitForTimeout(3600);const far=await seen();ok("it comes to rest on the target, with a short light and nothing drawn "+JSON.stringify(far),far.num.join()==="20°"&&!far.raf&&far.lit>10&&far.lit<100&&far.label==="Climate off"&&far.h===off.h);
 await state("on",24,20);await page.waitForTimeout(2600);const near=await seen();ok("closer means more light "+far.lit+" to "+near.lit,near.same&&near.lit>far.lit+10&&near.warm===false);
 await state("on",20,20);await page.waitForTimeout(4800);const there=await seen();ok("on the target the light closes and rests "+there.lit,there.lit===180&&!there.raf&&there.same);
 await state("on",19,20);await page.waitForTimeout(300);ok("one degree past the target is still cooling",(await seen()).warm===false);
 await state("on",20,22.5);await page.waitForTimeout(1200);const half=await seen();ok("a new target rolls in; two degrees and more below it is heating "+half.num,half.num.join()==="22.5°"&&half.warm===true);
 await state("on","unknown",22.5);await page.waitForTimeout(1200);const none=await seen();ok("inside unknown: the target stays with a quiet light",none.num.join()==="22.5°"&&none.cv&&none.lit<120&&!none.raf);
 await q(()=>{const S=card._hass.states,e=S["climate.s05_cabin_climate"];e.attributes={...e.attributes,temperature:undefined};card._hass=Object.assign({},card._hass);card._force()});await page.waitForTimeout(200);const bare=await seen();ok("without a target the button is still on",bare.on&&bare.num.length===0&&bare.cv);
 await state("off",22,22);await page.waitForTimeout(900);const gone=await seen();ok("off: the light fades and the canvas is gone",!gone.cv&&!gone.on&&!gone.raf);
 await page.emulateMedia({reducedMotion:"reduce"});await state("on",30,20);await page.waitForTimeout(150);const quiet=await seen();ok("reduced motion: the finished picture at once",quiet.num.join()==="20°"&&quiet.cv&&!quiet.raf&&await q(()=>card._climateGlow.spin.playState==="paused"));
 await page.emulateMedia({reducedMotion:"no-preference"});await q(()=>{const w=card.parentNode;card.remove();window.kept=card._climateGlow.cv;w.append(card)});await page.waitForTimeout(700);const back=await seen();ok("a card that comes back is not a start",await q(()=>window.kept===null)&&back.num.join()==="20°"&&back.cv&&!back.raf);
 await state("on",22,22);}
 ok("no page errors", errs.length===0);if(errs.length)console.log(errs);
 await b.close();server.close();process.exit(fails?1:0);})();
