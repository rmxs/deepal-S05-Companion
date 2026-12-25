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
    for(const k of ["front_left_door","front_right_door","rear_left_door","rear_right_door","hood","trunk","charger_plugged","charging","cloud_connection","position_lamp","low_beam","high_beam"])s["binary_sensor.s05_"+k]=st(k==="cloud_connection"?"on":"off");
    s["sun.sun"]=st("above_horizon",{elevation:45});s["switch.s05_charge_schedule"]=st("on");s["time.s05_charge_schedule_start"]=st("23:00:00",{time_zone:"GMT+02:00"});s["time.s05_charge_schedule_end"]=st("07:00:00");window.calls=[];for(const [id,o] of Object.entries(s))o.entity_id=id;
    s["binary_sensor.s05_climate_on"]=st("on");s["binary_sensor.s05_climate_on"].entity_id="binary_sensor.s05_climate_on";window.pcReply={state:{status:"IDLE",owner:"deepal_app"},config:{},climate:{on:false}};s["climate.s05_cabin_climate"]=st("heat_cool",{temperature:22,min_temp:16,max_temp:32,target_temp_step:0.5,supported_features:384,hvac_modes:["off","heat_cool"]});s["climate.s05_cabin_climate"].entity_id="climate.s05_cabin_climate";window.pcGets=0;
    const hass={locale:{language:"en"},language:"en",user:{id:"a",is_admin:true},states:s,entities:{},devices:{},services:{},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},connection:{subscribeMessage:async()=>()=>{}},callService:async(d,sv,x)=>{window.calls.push([d,sv,x])},callApi:async()=>({}),callWS:async m=>{if(m.type==="deepal_companion/request"&&m.op==="precondition_get"){window.pcGets++;return window.pcHold?window.pcHold.p:window.pcReply}if(m.type==="deepal_companion/request"&&m.op==="sessions")return [];if(m.type!=="deepal_companion/request")return {};if(m.op==="list")return [{id:"car",name:"Deepal S05"}];if(m.op==="config_get")return {vehicle_id:"car",view_id:"shot",view_name:"shot",revision:[1,1],config:{prefix:"s05",hero_style:"carview",hero_sky:"neon",car_color:"silver"},charge_prompt:null};return {};},themes:{darkMode:true},companionRequest:async op=>{if(op==="precondition_get")return window.pcReply;return {}}};
    const c=document.createElement("deepal-companion-card");c.style.display="block";c.style.width=vw+"px";document.getElementById("w").append(c);
    c.setConfig({type:"custom:deepal-companion-card",view_id:"shot"});c.hass=hass;window.card=c;
   },{vw:390});
 await page.waitForTimeout(1500);
 const q=(f)=>page.evaluate(f);let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++};
 await q(()=>{card._view="climate";card._force()});await page.waitForTimeout(1200);
 ok("climate is on but Companion reports nothing: the quick line says Running, not Cool/Comfort/Hot", await q(()=>{const t=card.shadowRoot.querySelector("#pqx [data-pq-body]");return !!t&&t.textContent.includes("Running")&&!t.querySelector("[data-pq-t]")}));
 await q(()=>{const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="off";card._hass=Object.assign({},card._hass);card._force()});await page.waitForTimeout(800);
 ok("climate off: the three presets come back", await q(()=>card.shadowRoot.querySelectorAll("#pqx [data-pq-t]").length===3));
 /* Climate component (CompanionClimate): wheel, exact payload, lifecycle */
 await q(()=>{const s=card._hass.states["binary_sensor.s05_climate_on"];s.state="on";card._hass=Object.assign({},card._hass);card._force()});await page.waitForTimeout(600);
 ok("one climate instance per card, owning the wheel", await q(()=>card._climate===card._climate&&card._climate.pk&&card._climate.pk.vals.length===33));
 ok("temperature wheel shows the entity target", await q(()=>{const pk=card.shadowRoot.querySelector("#pk")||card._el.pk;return !pk.hidden&&card._el.pkv.textContent==="22.0"}));
 const wheel=(fmt)=>page.evaluate(async(fmt)=>{const h=card._rawHass||card._hass;card.hass={...h,locale:{...(h.locale||{}),number_format:fmt}};await new Promise(r=>setTimeout(r,150));card._force();await new Promise(r=>setTimeout(r,150));return [card._el.pkv.textContent,[...card._el.pkp.querySelectorAll("span")].slice(0,2).map(x=>x.textContent).join(" ")]},fmt);
 const comma=await wheel("decimal_comma"),dot=await wheel("comma_decimal");
 ok("the temperature wheel follows the number format "+JSON.stringify([comma,dot]),comma[0]==="22,0"&&/^\d+,\d \d+,\d$/.test(comma[1])&&dot[0]==="22.0"&&/^\d+\.\d \d+\.\d$/.test(dot[1]));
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
 const re=await q(async()=>{const g=window.pcGets;document.getElementById("w").append(card);card._view="climate";card._force();await new Promise(r=>setTimeout(r,800));return {req:window.pcGets-g,line:!!card.shadowRoot.querySelector("#pqx [data-pq-body]").textContent}});
 ok("reconnect repaints and fetches once", re.req===1&&re.line);
 ok("a second card has its own climate state", await q(()=>{const c2=document.createElement("deepal-companion-card");c2.setConfig({type:"custom:deepal-companion-card",view_id:"shot"});c2._climate.pqT=24;return c2._climate!==card._climate&&card._climate.pqT!==24}));
 ok("no page errors", errs.length===0);if(errs.length)console.log(errs);
 await b.close();server.close();process.exit(fails?1:0);})();
