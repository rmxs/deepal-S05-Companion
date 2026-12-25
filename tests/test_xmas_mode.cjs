/* Xmas mode: the temporary holiday look of the 3/4 Car View. Its button exists only from 1 December to 7 January and only where the look can be shown;
   the choice stays on the device, everything stops when the card goes away, and no command is ever sent. The clock is fixed and everything is mocked. */
const fs=require("fs"),path=require("path"),http=require("http");
const repo=path.resolve(__dirname,"..");
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend");
const mime={".js":"text/javascript; charset=utf-8",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png"};
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?u.pathname.slice(27):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial;--card-background-color:#232528;--primary-background-color:#17191c;--primary-text-color:#eee;--secondary-text-color:#aaa;--divider-color:#42464a;--primary-color:#29c99a"><div id="w" style="padding:16px;box-sizing:border-box"></div></body></html>')});

(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const b=await chromium.launch({headless:true});const errs=[];let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++};
 const open=async(day,{vw=390,set={},reduced=false,ctx=null,block=false}={})=>{
 const context=ctx||await b.newContext({viewport:{width:Math.max(422,vw+32),height:1000},reducedMotion:reduced?"reduce":"no-preference",deviceScaleFactor:Number(process.env.SHOT_SCALE)||1});
 const page=await context.newPage();page.on("pageerror",e=>errs.push(e.message));await page.clock.setFixedTime(new Date(day+"T12:00:00Z"));
 if(block)await page.route("**/images/xmas/**",r=>r.abort());
 await page.goto("http://127.0.0.1:"+server.address().port);await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
 await page.evaluate(({vw,set})=>{
    const now=new Date().toISOString(),st=(v,a={})=>({state:String(v),attributes:a,last_changed:now,last_updated:now});
    const s={};for(const [k,v] of Object.entries({battery_level:79,remaining_range:95,fuel_range:498,fuel_level:53,total_odometer:2811,inside_temperature:26,outside_temperature:22,power_status:"off",license_plate:"TEST"}))s["sensor.s05_"+k]=st(v);
    s["lock.s05_doors"]=st("locked");s["cover.s05_windows"]=st("closed");s["cover.s05_trunk"]=st("closed");
    for(const k of ["front_left_door","front_right_door","rear_left_door","rear_right_door","hood","trunk","charger_plugged","charging","cloud_connection","climate_on","position_lamp","low_beam","high_beam"])s["binary_sensor.s05_"+k]=st(k==="cloud_connection"?"on":"off");
    s["sun.sun"]=st("above_horizon",{elevation:-10});s["switch.s05_charge_schedule"]=st("on");s["time.s05_charge_schedule_start"]=st("23:00:00",{time_zone:"GMT+02:00"});s["time.s05_charge_schedule_end"]=st("07:00:00");window.calls=[];for(const [id,o] of Object.entries(s))o.entity_id=id;
    const hass={locale:{language:"en"},language:"en",user:{id:"a",is_admin:true},states:s,entities:{},devices:{},services:{},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},connection:{subscribeMessage:async()=>()=>{}},callService:async(d,sv,x)=>{window.calls.push([d,sv,x])},callApi:async()=>({}),callWS:async m=>{if(m.type==="deepal_companion/request"&&m.op==="sessions")return [];if(m.type!=="deepal_companion/request")return {};if(m.op==="list")return [{id:"car",name:"Deepal S05"}];if(m.op==="config_get")return {vehicle_id:"car",view_id:"shot",hero_sky:"auto",hero_style:"carview",car_color:"white",...set,view_name:"shot",revision:[1,1],config:{prefix:"s05",hero_style:"carview",hero_sky:"neon",car_color:"silver"},charge_prompt:null};return {};},themes:{darkMode:true}};
    const c=document.createElement("deepal-companion-card");c.style.display="block";c.style.width=vw+"px";document.getElementById("w").append(c);
    c.setConfig({type:"custom:deepal-companion-card",view_id:"shot",hero_sky:"auto",hero_style:"carview",car_color:"white",...set,info:["odometer","charge_plan"]});c.hass=hass;window.card=c;
   },{vw,set});
 page.q=(f,a)=>page.evaluate(f,a);page.state=(k,v)=>page.evaluate(([k,v])=>{const h=card._hass,id=Object.keys(h.states).find(x=>x.endsWith("."+"s05_"+k)&&x.startsWith("binary_sensor"));h.states={...h.states,[id]:{...h.states[id],state:v}};card.hass={...h}},[k,v]);
 page.shot=async n=>{if(process.env.SHOTS){await page.waitForTimeout(800);await page.locator("deepal-companion-card").screenshot({path:path.join(process.env.SHOTS,n+".png")})}};
 page.until=f=>page.waitForFunction(f,null,{timeout:8000}).then(()=>true,()=>false);
 await page.waitForTimeout(900);return page};
 const button=()=>!!card.shadowRoot.querySelector(".xmb"),sky=()=>card.shadowRoot.querySelector(".hero").dataset.sky;
 /* the season */
/* pages that do not depend on each other run side by side */
 const season=Promise.all([["2026-11-30",false],["2026-12-01",true],["2027-01-07",true],["2027-01-08",false]].map(async([day,there])=>{const p=await open(day);ok(day+": button "+(there?"shown":"not shown"),await p.q(button)===there);await p.context().close()}));await season;
 /* on, off and remembered */
 const p=await open("2026-12-25");const press=()=>p.q(()=>card.shadowRoot.querySelector(".xmb").click());
 const mark=()=>{const c=card.shadowRoot.querySelectorAll(".xmc canvas")[1];if(!c)return 0;const d=c.getContext("2d").getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)n+=d[i]*(i%997);return n};
 ok("off until it is chosen, with the normal sky",await p.q(()=>card.shadowRoot.querySelector(".xmb").getAttribute("aria-pressed")==="false"&&card.shadowRoot.querySelector(".hero").dataset.sky!=="xmas"&&!card.shadowRoot.querySelector(".xmc,.xmf")));
 ok("a small round tree beside the gear, with room for a finger",await p.q(()=>{const e=card.shadowRoot.querySelector(".xmb"),r=e.getBoundingClientRect(),h=card.shadowRoot.querySelector(".hero").getBoundingClientRect(),g=card.shadowRoot.querySelector(".foot").getBoundingClientRect();return r.height<=28&&r.width<=28&&!e.textContent.trim()&&parseFloat(getComputedStyle(e,"::after").width)>=44&&r.left>=h.left&&r.right<=g.left&&r.bottom<=h.bottom&&e.getAttribute("aria-label")==="Xmas mode"&&parseFloat(getComputedStyle(e,"::after").height)>=44}));
 await p.shot("off");await press();
 ok("turns on: winter picture, snow and lights",await p.until(()=>card.shadowRoot.querySelector(".hero").dataset.sky==="xmas"&&card.shadowRoot.querySelectorAll(".xmc canvas").length===2&&card.shadowRoot.querySelectorAll(".xmf").length===2));
 await p.waitForTimeout(6500);const m1=await p.q(mark);await p.waitForTimeout(700);const m2=await p.q(mark);ok("the lights move",m1>0&&m2>0&&m1!==m2);
 ok("nothing over the car takes a tap",await p.q(()=>[...card.shadowRoot.querySelectorAll(".xmc,.xmf")].every(e=>getComputedStyle(e).pointerEvents==="none")));
 await p.shot("on");
 await p.state("hood","on");await p.waitForTimeout(500);ok("an open bonnet or door hides the cable and the snow on the car",await p.q(()=>getComputedStyle(card.shadowRoot.querySelector(".xmc")).opacity==="0"));await p.shot("hood");
 await p.state("hood","off");await p.waitForTimeout(500);ok("closed again: they come back",await p.q(()=>getComputedStyle(card.shadowRoot.querySelector(".xmc")).opacity==="1"));
 await p.q(()=>{card._c.car_color="black";card._c.car_side="passenger";card._force()});await p.waitForTimeout(900);ok("another colour and side keep the decoration on the car",await p.q(()=>card.shadowRoot.querySelector(".cva").classList.contains("flip")&&card.shadowRoot.querySelectorAll(".cva>.xmc").length===1));await p.shot("black-flip");
 await p.q(()=>{card._c.car_side="driver";card._force()});
 await p.state("charger_plugged","on");await p.waitForTimeout(500);ok("charging scene: no button, no snow",await p.q(()=>!card.shadowRoot.querySelector(".xmb,.xmc,.xmf")&&card.shadowRoot.querySelector(".hero").dataset.sky!=="xmas"));
 await p.state("charger_plugged","off");ok("unplugged: it comes back",await p.until(()=>card.shadowRoot.querySelector(".hero").dataset.sky==="xmas"&&!!card.shadowRoot.querySelector(".xmc")));
 await p.q(()=>card.shadowRoot.querySelector(".vtg").click());await p.waitForTimeout(600);ok("top view: no button, no snow",await p.q(()=>!card.shadowRoot.querySelector(".xmb,.xmc,.xmf")&&card.shadowRoot.querySelector(".hero").dataset.sky!=="xmas"));
 await p.q(()=>card.shadowRoot.querySelector(".vtg").click());await p.until(()=>!!card.shadowRoot.querySelector(".xmc"));
 ok("removed card: no drawing goes on",await p.q(async()=>{const x=card._xmas,o=card.parentNode;card.remove();await new Promise(r=>setTimeout(r,300));const quiet=!x.raf&&!x.timer&&!x.deco&&!x.front;o.append(card);return quiet}));
 ok("back on the page: it runs again",await p.until(()=>!!card._xmas.deco&&!!card.shadowRoot.querySelector(".xmc")));
 ok("no command was sent",await p.q(()=>window.calls.length===0));
 const again=await open("2026-12-26",{ctx:p.context()});ok("the choice stays on this device",await again.until(()=>card.shadowRoot.querySelector(".hero").dataset.sky==="xmas"));
 await again.q(()=>card.shadowRoot.querySelector(".xmb").click());await again.waitForTimeout(300);ok("off again: the normal sky returns and nothing is left",await again.q(()=>card.shadowRoot.querySelector(".hero").dataset.sky!=="xmas"&&!card.shadowRoot.querySelector(".xmc,.xmf")&&localStorage.getItem("deepal-companion-xmas")===null));
 await p.context().close();
 /* a missing picture never leaves an empty scene */
 const missing=(async()=>{const f=await open("2026-12-25",{block:true});await f.q(()=>card.shadowRoot.querySelector(".xmb").click());await f.waitForTimeout(700);ok("missing pictures: the normal sky stays",await f.q(()=>{const h=card.shadowRoot.querySelector(".hero");return h.dataset.sky!==""&&h.dataset.sky!=="xmas"&&!card.shadowRoot.querySelector(".xmc")}));await f.context().close()})();
 /* reduced motion: a still picture */
 const still=(async()=>{const r=await open("2026-12-25",{reduced:true});await r.q(()=>card.shadowRoot.querySelector(".xmb").click());await r.until(()=>!!card.shadowRoot.querySelector(".xmc"));await r.waitForTimeout(500);const a=await r.q(mark);await r.waitForTimeout(700);ok("reduced motion: still, with snow and lights",a>0&&a===await r.q(mark));await r.context().close()})();
 /* narrow and wide */
 const sizes=[320,900].map(async vw=>{const w=await open("2026-12-25",{vw});await w.q(()=>card.shadowRoot.querySelector(".xmb").click());await w.until(()=>!!card.shadowRoot.querySelector(".xmc"));ok(vw+" px: the button covers no other control",await w.q(()=>{const s=card.shadowRoot,r=s.querySelector(".xmb").getBoundingClientRect();return [".status",".foot",".tells",".himore",".vtg"].every(k=>{const e=s.querySelector(k),o=e&&!e.hidden&&e.childElementCount?e.getBoundingClientRect():null;return !o||!o.width||o.right<=r.left+1||o.left>=r.right-1||o.bottom<=r.top+1||o.top>=r.bottom-1})}));await w.shot("w"+vw);await w.context().close()});await Promise.all([missing,still,...sizes]);
 ok("no page errors",errs.length===0);if(errs.length)console.log(errs);
 await b.close();server.close();process.exit(fails?1:0)})();
