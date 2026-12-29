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
    s["sun.sun"]=st("above_horizon",{elevation:45});s["switch.s05_charge_schedule"]=st("on");s["time.s05_charge_schedule_start"]=st("23:00:00",{time_zone:"GMT+02:00"});s["time.s05_charge_schedule_end"]=st("07:00:00");window.calls=[];for(const [id,o] of Object.entries(s))o.entity_id=id;
    const hass={locale:{language:"en",time_format:"24"},language:"en",user:{id:"a",is_admin:true},states:s,entities:{},devices:{},services:{},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},connection:{subscribeMessage:async()=>()=>{}},callService:async(d,sv,x)=>{window.calls.push([d,sv,x])},callApi:async()=>({}),callWS:async m=>{if(m.type==="deepal_companion/request"&&m.op==="plan_set"){const d=m.data;window.calls.push(["deepal","set_charge_schedule",{start_time:d.start_time,end_time:d.end_time,enabled:d.enabled}]);if("until_full" in d)window.calls.push(["switch",d.until_full?"turn_on":"turn_off",{entity_id:"switch.s05_charge_schedule_to_full"}]);return {ok:true}}if(m.type==="deepal_companion/request"&&m.op==="sessions")return [];if(m.type!=="deepal_companion/request")return {};if(m.op==="charger_limit_get")return {phase:"waiting",target:97,config:{mode:"live"}};if(m.op==="list")return [{id:"car",name:"Deepal S05"}];if(m.op==="config_get")return {vehicle_id:"car",view_id:"shot",view_name:"shot",revision:[1,1],config:{prefix:"s05",hero_style:"carview",hero_sky:"neon",car_color:"silver"},charge_prompt:null};return {};},themes:{darkMode:true}};
    const c=document.createElement("deepal-companion-card");c.style.display="block";c.style.width=vw+"px";document.getElementById("w").append(c);
    c.setConfig({type:"custom:deepal-companion-card",view_id:"shot",info:["odometer","charge_plan"]});c.hass=hass;window.card=c;
   },{vw:390});
 await page.waitForTimeout(2000);
 const q=(f)=>page.evaluate(f);let fails=0;const ok=(n,c)=>{console.log(c?"ok  ":"FAIL",n);if(!c)fails++};
 ok("the plan button sits beside the Energy tile, not inside it", await q(()=>{const b=card.shadowRoot.querySelector(".t2w > .cpb");const t=card.shadowRoot.querySelector(".t2.batt");return !!b&&!!t&&!t.contains(b)&&!b.closest("[role=button]")&&b.parentElement===t.parentElement}));
 ok("the plan button does not cover the ranges or the gauge", await q(()=>{const r=e=>e.getBoundingClientRect(),b=r(card.shadowRoot.querySelector(".t2w > .cpb")),t=card.shadowRoot.querySelector(".t2.batt");const hit=x=>!(b.right<=x.left||b.left>=x.right||b.bottom<=x.top||b.top>=x.bottom);return [...t.querySelectorAll(".lg,.gauge,.hg,.tt")].every(e=>!hit(r(e)))}));
 for(const w of [360,900,1400]){await page.setViewportSize({width:w,height:1000});await page.waitForTimeout(250);
  ok("the plan button stays clear of the tile content at "+w+" px", await q(()=>{const r=e=>e.getBoundingClientRect(),b=r(card.shadowRoot.querySelector(".t2w > .cpb")),t=card.shadowRoot.querySelector(".t2.batt"),tr=r(t);const hit=x=>!(b.right<=x.left||b.left>=x.right||b.bottom<=x.top||b.top>=x.bottom);return b.left>=tr.left&&b.bottom<=tr.bottom+1&&[...t.querySelectorAll(".lg,.gauge,.hg,.tt")].every(e=>!hit(r(e)))}));}
 /* Energy tile charge limit: a neutral notch across the battery band at the exact goal angle, clear of the plan clock, and a "Limit N%" line under the fuel percentage that stays inside the tile and clear of the other text. Normal and charging, narrow and wide tiles, every 5 % step. */
 {await q(()=>{window.__H0=card._hass;});const setChg=chg=>page.evaluate(chg=>{const h=card._hass,s={...h.states},now=new Date().toISOString();for(const k of ["charging","charger_plugged"])s["binary_sensor.s05_"+k]={...s["binary_sensor.s05_"+k],state:chg?"on":"off"};s["sensor.s05_remaining_charge_time_h_mm"]={entity_id:"sensor.s05_remaining_charge_time_h_mm",state:"01:20",attributes:{},last_changed:now,last_updated:now};card.hass={...h,states:s};},chg);
  const probe=()=>q(()=>{const sr=card.shadowRoot,R=e=>e.getBoundingClientRect(),t=R(sr.querySelector(".t2.batt")),cb=sr.querySelector(".t2w > .cpb"),b=cb&&R(cb),ln=sr.querySelector(".gauge line.tg"),lb=sr.querySelector(".t2w > .cpl"),lbn=sr.querySelector(".t2w > .cpl .cpn"),g=R(sr.querySelector(".gauge svg")),k=g.width/100;
   const out={ticks:sr.querySelectorAll(".gauge line.tg").length,label:lbn?lbn.textContent:null,icon:!!(lb&&lb.querySelector("svg,.i")&&!lbn),bold:null,gap:null,ang:null,inTile:true,clash:false,stroke:ln?getComputedStyle(ln).stroke:null,cap:ln?getComputedStyle(ln).strokeLinecap:null,halo:sr.querySelectorAll(".gauge line.tgh").length};
   if(ln&&b){const p=[1,2].map(i=>[+ln.getAttribute("x"+i),+ln.getAttribute("y"+i)]);const lbr=lb&&R(lb);out.gap=Math.min(...[b,lbr].filter(Boolean).flatMap(b=>[0,.5,1].map(f=>{const x=g.left+(p[0][0]+(p[1][0]-p[0][0])*f)*k,y=g.top+(p[0][1]+(p[1][1]-p[0][1])*f)*k;return Math.hypot(x-(b.left+b.width/2),y-(b.top+b.height/2))-b.width/2;})));out.ang=Math.atan2(p[1][1]-50,p[1][0]-50)*180/Math.PI;out.r=[Math.hypot(p[0][0]-50,p[0][1]-50),Math.hypot(p[1][0]-50,p[1][1]-50)];}
   if(lb){const l=R(lb),hit=(a,c)=>!(a.right<=c.left||a.left>=c.right||a.bottom<=c.top||a.top>=c.bottom),clip=sr.querySelector(".t2.batt .ts.chg"),cr=clip&&R(clip);out.inTile=l.left>=t.left&&l.right<=t.right-4&&l.top>=t.top&&l.bottom<=t.bottom-4;
    const txt=[...sr.querySelectorAll(".gauge .c > span, .t2.batt .ts b, .t2.batt .lg span, .t2.batt .tt")].map(e=>{const r=document.createRange();r.selectNodeContents(e);const x=r.getBoundingClientRect(),c=cr&&e.closest(".ts");return {left:x.left,right:x.right,top:c?Math.max(x.top,cr.top):x.top,bottom:c?Math.min(x.bottom,cr.bottom):x.bottom};}).filter(o=>o.bottom>o.top);
    const cx=l.left+l.width/2,cy=l.top+l.height/2,rad=l.width/2,near=o=>Math.hypot(Math.max(o.left-cx,0,cx-o.right),Math.max(o.top-cy,0,cy-o.bottom))<rad-.01; /* the button is a circle: its corner does not count as covered */
    out.clash=txt.some(near)||(b&&hit(b,l));out.font=lbn?parseFloat(getComputedStyle(lbn).fontSize):0;}
   return out;});
  const GD=40,GS=1.5,rad=x=>x*180/Math.PI,rp=44*GS,o0=180-rad(Math.asin(GD/rp))-4,o1=360-rad(Math.acos(GD/rp))+4;
  let worst=99,bad=[];
  /* the notch and the pill show only while the charger limit is live; with it off or a dry run there is no pill and a muted tick */
  await q(()=>{card._clCurrent=()=>({mode:"live",phase:"waiting"});});
  for(const vw of [300,390,600]){await page.evaluate(vw=>{card.style.width=vw+"px"},vw);
   for(const chg of [false,true]){await setChg(chg);
    for(const tg of [0,45,50,55,60,65,70,75,80,85,90,95,100]){await page.evaluate(tg=>{card._c.charge_target=tg;card._force();},tg);await page.waitForTimeout(60);const m=await probe(),id=vw+"/"+(chg?"charging":"normal")+"/"+tg;
     /* the Limit pill is gone: the selected limit is the number in the round button beside the clock, or the no-limit icon (Off, 100 %) */
     /* 45 is a legacy limit that still acts, so it shows its own number and tick (DR-13); only Off and 100 % have no limit. */
     if(tg<1||tg===100){if(m.ticks||m.label!==null||!m.icon)bad.push(id+": no tick and the no-limit icon when there is no limit (Off, 100 %): "+m.label+" / "+m.icon);continue;}
     if(m.label!==String(tg))bad.push(id+": limit button shows "+m.label);
     if(!m.inTile||m.clash)bad.push(id+": label clipped or overlapping");
     if(m.font<10||m.font>12)bad.push(id+": label font "+m.font);
     
     if(m.ticks!==1){bad.push(id+": ticks "+m.ticks);continue;}
     const want=Math.min(o0+(o1-o0)*tg/100,o1-8.6),got=(m.ang+360)%360;if(Math.abs(got-want)>.3)bad.push(id+": tick at "+got.toFixed(1)+"°, expected "+want.toFixed(1)+"°");
     if(m.r[0]<40.9||m.r[1]>47.1)bad.push(id+": tick not inside the battery band with clearance "+m.r.map(x=>x.toFixed(1)));
     if(m.stroke!=="rgb(121, 173, 255)"||m.cap!=="butt"||m.halo!==0)bad.push(id+": tick style "+m.stroke+" / "+m.cap+" / halo "+m.halo);
     worst=Math.min(worst,m.gap);if(m.gap<6)bad.push(id+": tick only "+m.gap.toFixed(1)+" px from the plan clock");}}}
  ok("charge limit tick and label: exact angle, inside the band, clear of the clock (closest "+worst.toFixed(1)+" px) and of the text, at 300/390/600 px, normal and charging"+(bad.length?"\n  "+bad.slice(0,8).join("\n  "):""),bad.length===0);
  await page.evaluate(()=>{card._c.charge_target=0;card._force();});await page.evaluate(()=>{card.hass=window.__H0;card.style.width="390px";});await page.waitForTimeout(200);}
 await page.setViewportSize({width:422,height:1000});await page.waitForTimeout(250);
 ok("tile button + dot", await q(()=>!!card.shadowRoot.querySelector(".t2w > .cpb.on .cpd")));
 await q(()=>{card._c.info=["odometer","charge_plan"];card._force()});await page.waitForTimeout(500);
 ok("info tile shows plan", await q(()=>{const t=card.shadowRoot.querySelector(".tile[data-plan]");return !!t&&t.textContent.includes("23:00–07:00")&&!!t.querySelector(".cpd")}));
 await page.evaluate(()=>card.shadowRoot.querySelector(".tile[data-plan]").click());await page.waitForTimeout(400);
 ok("info tile opens plan popup only", await q(()=>card._planSheet===true&&!card._enSheet&&!!card.shadowRoot.querySelector(".cpp input[data-plan-t=start]")));
 ok("popup prefilled", await q(()=>card.shadowRoot.querySelector("[data-plan-t=start]").value==="23:00"&&card.shadowRoot.querySelector("[data-plan-t=end]").value==="07:00"));
 ok("car time zone line shows the zone", await q(()=>{const t=card.shadowRoot.querySelector(".cptz");return !!t&&t.textContent.includes("Car time zone")&&t.textContent.includes("GMT+02:00")}));
 ok("car time zone line comes after the Save plan button", await q(()=>{const s=card.shadowRoot.querySelector(".cpsave"),t=card.shadowRoot.querySelector(".cptz");return !!s&&!!t&&!!(s.compareDocumentPosition(t)&Node.DOCUMENT_POSITION_FOLLOWING)}));
 ok("car time zone line is small and outside the time fields", await q(()=>{const t=card.shadowRoot.querySelector(".cptz");return !!t&&parseFloat(getComputedStyle(t).fontSize)<=12&&!t.closest(".dk-time")}));
 await page.evaluate(()=>{card.shadowRoot.querySelector("[data-plan-sw]").click()});
 await page.evaluate(()=>{const i=card.shadowRoot.querySelector("[data-plan-t=end]");i.value="06:30";i.dispatchEvent(new Event("input"))});
 await page.evaluate(()=>card.shadowRoot.querySelector("[data-plan-save]").click());await page.waitForTimeout(300);
 ok("service called with draft, no other calls", await q(()=>JSON.stringify(window.calls)===JSON.stringify([["deepal","set_charge_schedule",{start_time:"23:00",end_time:"06:30",enabled:false}]])));
 ok("popup closed after save", await q(()=>card._planSheet===false));
 await page.evaluate(()=>card.shadowRoot.querySelector(".t2w > .cpb").click());await page.waitForTimeout(300);
 ok("tile button opens popup, not Energy", await q(()=>card._planSheet===true&&!card._enSheet));
 await q(()=>card._closeSheet());
 ok("plan button hidden when plan_button is false; the limit button takes the corner", await q(()=>{card._c.plan_button=false;card._force();return true}) && await page.waitForTimeout(300).then(()=>q(()=>{const sr=card.shadowRoot,l=sr.querySelector(".t2w > .cpl"),t=sr.querySelector(".t2.batt").getBoundingClientRect();return !sr.querySelector(".t2w > .cpb:not(.cpl)")&&!!l&&Math.abs(t.right-l.getBoundingClientRect().right-8)<1.5})));
 await q(()=>{card._c.plan_button=true;card._planSheet=true;card._planDraft=null;card._force()});await page.waitForTimeout(400);
 ok("label says Plan is on + sub", await q(()=>{const r=card.shadowRoot.querySelector(".cpr");return r.textContent.includes("Scheduled charging")&&r.textContent.includes("Charging 23:00–07:00")}));
 await q(()=>{const st=document.createElement("style");st.textContent="input[type=time]::-webkit-datetime-edit{min-width:120px}";card.shadowRoot.append(st)});
 ok("fields do not overlap", await q(()=>{const [a,b]=[...card.shadowRoot.querySelectorAll("[data-plan-t]")].map(i=>i.parentElement.getBoundingClientRect());return a.right<=b.left&&b.right<=card.shadowRoot.querySelector(".cpp").getBoundingClientRect().right+1}));
 await q(()=>{card._planSheet=false;card._enSheet=false;card._force()});await page.waitForTimeout(300);
 const press=async(sel,key)=>{await q(()=>{window.moreInfo=0;card.addEventListener("hass-more-info",()=>window.moreInfo++)});await page.evaluate(s=>card.shadowRoot.querySelector(s).focus(),sel);await page.keyboard.press(key);await page.waitForTimeout(250)};
 await press(".tile[data-plan]","Enter");
 ok("Enter on the Charge plan tile opens the plan window", await q(()=>card._planSheet===true&&!card._enSheet));
 await q(()=>{card._planSheet=false;card._force()});await page.waitForTimeout(300);
 await press(".t2.batt","Enter");
 ok("Enter on the Energy tile opens the Energy sheet", await q(()=>card._enSheet===true&&!card._planSheet));
 await q(()=>{card._enSheet=false;card._force()});await page.waitForTimeout(300);
 await press(".t2.batt"," ");
 ok("Space on the Energy tile opens the Energy sheet", await q(()=>card._enSheet===true));
 await q(()=>{card._enSheet=false;card._force()});await page.waitForTimeout(300);
 await press(".tile[data-ent]:not([data-plan]):not([data-open]):not([data-energy])","Enter");
 ok("Enter on an info tile asks for more info", await q(()=>window.moreInfo>=1&&!card._planSheet&&!card._enSheet));
 ok("the card sheet does not capture Enter on a button", await q(()=>{card._planSheet=false;card._force();return true})&&await page.waitForTimeout(300).then(async()=>{await page.evaluate(()=>card.shadowRoot.querySelector(".t2w > .cpb").focus());await page.keyboard.press("Enter");await page.waitForTimeout(250);return q(()=>card._planSheet===true&&!card._enSheet)}));
 /* the limit button opens the Control Center's own Charge target window over the card (no other page) and saves through the card */
 await q(()=>{card._planSheet=false;card._enSheet=false;card._c.charge_target=95;card._force()});await page.waitForTimeout(300);
 await q(()=>{window.__lim=[];const o=card._patch.bind(card);card._patch=p=>{window.__lim.push(p);return o(p)}});await page.evaluate(()=>card.shadowRoot.querySelector("[data-limit]").click());await page.waitForTimeout(1800);
 ok("the limit button opens the Charge target window over the card, not another page", await q(()=>{const c=document.querySelector("deepal-companion-control-center");return !!c&&!!c.shadowRoot.querySelector('.cc-sheet[data-kind="charge"]')&&/95/.test(c.shadowRoot.querySelector("[data-ct-val]")?.textContent||"")&&location.hash===""&&!c.shadowRoot.querySelector(".cc-head")}));
 await page.evaluate(()=>document.querySelector("deepal-companion-control-center").shadowRoot.querySelector('[data-ed-set="target"][data-v="80"]').click());await page.waitForTimeout(200);
 await page.evaluate(()=>document.querySelector("deepal-companion-control-center").shadowRoot.querySelector('[data-act="sheet:apply"]').click());await page.waitForFunction(()=>!document.querySelector("deepal-companion-control-center"),null,{timeout:10000}).catch(()=>{}); /* saved, slid away and removed */
 ok("Save target saves the limit through the card's own settings and the window is removed", await q(()=>window.__lim.length===1&&window.__lim[0].charge_target===80&&!document.querySelector("deepal-companion-control-center")));
 ok("no page errors", errs.length===0);if(errs.length)console.log(errs);
 if(outDir){await page.screenshot({path:outDir+"/plan_real.png"});}
 await b.close();server.close();process.exit(fails?1:0);})();
