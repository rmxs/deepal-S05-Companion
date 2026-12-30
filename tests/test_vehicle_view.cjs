/* Vehicle Visualization regression (Part 8C): deterministic layer, geometry and lifecycle checks for Car View.
   Controlled clock and hand-pumped animation frames, no fixed sleeps. Compares against tests/vehicle_view_baseline.json;
   `node tests/test_vehicle_view.cjs --record` rewrites that baseline from the current implementation (only on purpose). */
const fs=require("fs"),path=require("path"),http=require("http"),crypto=require("crypto");
const repo=path.resolve(__dirname,".."),record=process.argv.includes("--record");
const {chromium}=require(path.join(repo,"node_modules/playwright-core"));
const base=path.join(repo,"custom_components/deepal_companion/frontend"),baseFile=path.join(__dirname,"vehicle_view_baseline.json");
const mime={".js":"text/javascript; charset=utf-8",".webp":"image/webp",".jpg":"image/jpeg",".png":"image/png",".svg":"image/svg+xml"};
const H=x=>crypto.createHash("sha256").update(typeof x==="string"?x:JSON.stringify(x)).digest("hex").slice(0,16);
const server=http.createServer((q,r)=>{const u=new URL(q.url,"http://x");const rel=u.pathname.startsWith("/deepal_companion/frontend/")?decodeURIComponent(u.pathname.slice(27)):null;
 if(rel!==null){const f=path.resolve(base,rel);if(f.startsWith(base)&&fs.existsSync(f)){r.setHeader("Content-Type",mime[path.extname(f)]||"application/octet-stream");r.end(fs.readFileSync(f));return}r.writeHead(404);r.end();return}
 r.setHeader("Content-Type","text/html");r.end('<html><body style="margin:0;background:#17191c;color:#eee;font:14px Arial"><div id="w"></div></body></html>')});

(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const b=await chromium.launch({headless:true});let fails=0;const ok=(n,c,x)=>{console.log(c?"ok  ":"FAIL",n,c||x===undefined?"":JSON.stringify(x).slice(0,300));if(!c)fails++};
 const snap={};
 for(const [vn,vw] of [["desktop",900],["mobile",390]]){
  const page=await b.newPage({viewport:{width:vw,height:900},deviceScaleFactor:1,locale:"en-US",reducedMotion:"no-preference"});const errs=[];page.on("pageerror",e=>errs.push(e.message));
  await page.addInitScript(()=>{
   /* controlled clock and hand-pumped animation frames */
   let now=1e6;const q=new Map();let id=0;window.__frames=q;
   const real=Date.now,shift=Date.parse("2026-11-30T10:00:00Z")-real();Date.now=()=>real()+shift; /* the day of the readings below, on which Automatic wears no costume */
   performance.now=()=>now;window.requestAnimationFrame=cb=>{q.set(++id,cb);return id};window.cancelAnimationFrame=i=>{q.delete(i)};
   window.__pump=(ms,step=16)=>{for(let t=0;t<ms;t+=step){now+=step;const cbs=[...q.entries()];q.clear();for(const [,cb] of cbs)cb(now)}};
  });
  await page.goto("http://127.0.0.1:"+server.address().port);await page.addScriptTag({url:"/deepal_companion/frontend/companion-card.js"});
  await page.evaluate(()=>{
   const now="2026-11-30T10:00:00Z",st=(v,a={})=>({state:String(v),attributes:a,last_changed:now,last_updated:now});
   window.mk=()=>{const s={};for(const [k,v] of Object.entries({battery_level:79,remaining_range:95,fuel_range:498,fuel_level:53,total_odometer:2811,power_status:"off",license_plate:"TEST"}))s["sensor.s05_"+k]=st(v);
    s["lock.s05_doors"]=st("locked");for(const p of ["front","rear"])for(const sd of ["left","right"]){s[`binary_sensor.s05_${p}_${sd}_door`]=st("off");s[`binary_sensor.s05_${p}_${sd}_window_open`]=st("off");s[`sensor.s05_${p}_${sd}_window_opening`]=st(0);}
    for(const k of ["hood","trunk","charger_plugged","charging","cloud_connection","position_lamp","low_beam","high_beam"])s["binary_sensor.s05_"+k]=st(k==="cloud_connection"?"on":"off");
    for(const [i,o] of Object.entries(s))o.entity_id=i;return s};
   window.calls=[];window.ws=[];
   window.mkHass=s=>({locale:{language:"en"},language:"en",user:{id:"a",is_admin:true},states:s,entities:{},devices:{},services:{},config:{time_zone:"UTC",unit_system:{temperature:"°C"}},connection:{subscribeMessage:async()=>()=>{}},
    callService:async(d,sv,x)=>{window.calls.push([d,sv,x])},callApi:async()=>({}),callWS:async m=>{window.ws.push(m.op||m.type);return m.op==="list"?[{id:"car",name:"Deepal S05"}]:m.op==="sessions"?[]:{}},themes:{darkMode:true}});
   window.mount=(color,vw)=>{const c=document.createElement("deepal-companion-card");c.style.cssText="display:block;width:"+vw+"px";document.getElementById("w").append(c);
    c.setConfig({type:"custom:deepal-companion-card",prefix:"s05",hero_style:"carview",car_color:color,car_side:"auto",hero_view:"iso"});c.hass=mkHass(mk());return c};
   window.set=(c,ch)=>{const s={...c._hass.states};for(const [k,v] of Object.entries(ch)){const id=k.includes(".")?k:"binary_sensor.s05_"+k;s[id]={...s[id],state:String(v),entity_id:id}}c.hass={...c._hass,states:s}};
   window.layers=(c)=>{const R=c.shadowRoot,top=c._heroView()==="top",box=R.querySelector(top?".cvt":".cva")||R,imgs=top?c._cvtImgs:c._cvImgs,L=top?c._cvtL:c._cvL;
    return {view:c._heroView(),mir:!!c._mir,flip:!!R.querySelector(".cva.flip"),names:(L||[]).map(x=>x[1]+"/"+x[0]),
     on:(imgs||[]).map((im,i)=>im._on?[im.dataset.n,im.style.opacity||"",im.style.clipPath||""]:null).filter(Boolean),
     srcs:(imgs||[]).filter(im=>im.getAttribute("src")).map(im=>im.getAttribute("src").replace(/\?.*$/,"").replace(/^.*\/images\//,""))}};
  },null);
  const ev=(f,a)=>page.evaluate(f,a);
  await ev(([vw])=>{window.c1=mount("black",vw)},[vw]);await page.waitForFunction(()=>c1._cvImgs&&c1._cvImgs.length>5,null,{timeout:15000});
  /* fixture matrix (compatible states combined); reduced motion is off, so windows glide: pump the controlled clock to the end */
  const states=[["closed",{}],["front_left_door",{front_left_door:"on"}],["rear_left_door",{front_left_door:"off",rear_left_door:"on"}],["hood_trunk",{rear_left_door:"off",hood:"on",trunk:"on"}],
   ["win_partial",{hood:"off",trunk:"off","sensor.s05_front_left_window_opening":40,"binary_sensor.s05_front_left_window_open":"on","sensor.s05_rear_left_window_opening":50,"binary_sensor.s05_rear_left_window_open":"on"}],
   ["win_full",{"sensor.s05_front_left_window_opening":100,"sensor.s05_rear_left_window_opening":100}],
   ["win_open_door",{front_left_door:"on"}],
   ["mirror_passenger",{front_left_door:"off","sensor.s05_front_left_window_opening":0,"binary_sensor.s05_front_left_window_open":"off","sensor.s05_rear_left_window_opening":0,"binary_sensor.s05_rear_left_window_open":"off",front_right_door:"on"}],
   ["lights",{front_right_door:"off",position_lamp:"on",low_beam:"on","lock.s05_doors":"unlocked"}],
   ["charging",{position_lamp:"off",low_beam:"off","lock.s05_doors":"locked",charger_plugged:"on",charging:"on"}]];
  for(const [n,ch] of states){await ev(([ch])=>{set(c1,ch);__pump(4000)},[ch]);const l=await ev(()=>{const x=layers(c1);x.chg=c1.shadowRoot.querySelector(".cv.chg,[data-v].chg")?1:0;x.cvb=[...c1.shadowRoot.querySelectorAll(".cvb img")].filter(i=>i._on).map(i=>i.dataset.n);return x});
   snap[`${vn}/${n}`]={names:H(l.names),on:l.on,mir:l.mir,flip:l.flip,chg:l.chg,cvb:l.cvb};if(vn==="desktop"&&n==="closed")snap.layerNames=l.names;
   ok(`${vn} ${n}: every loaded layer is a real file`,l.srcs.every(s=>fs.existsSync(path.join(base,"images",s))),l.srcs.filter(s=>!fs.existsSync(path.join(base,"images",s))));}
  await ev(()=>{set(c1,{charger_plugged:"off",charging:"off"});__pump(200)});
  /* geometry: hero box and Car View box ratio (layout), not pixels */
  snap[`${vn}/geom`]=await ev(()=>{const R=c1.shadowRoot,h=R.querySelector("#hero").getBoundingClientRect(),v=R.querySelector(".cva").getBoundingClientRect();return {hw:Math.round(h.width),hh:Math.round(h.height),vw:Math.round(v.width),vh:Math.round(v.height),vx:Math.round(v.x-h.x),vy:Math.round(v.y-h.y)}});
  /* window glide: rapid changes end in the right place; constants unchanged */
  const g=await ev(()=>{const k="front_left",o={};set(c1,{"sensor.s05_front_left_window_opening":0,"binary_sensor.s05_front_left_window_open":"off"});__pump(3000);
   set(c1,{"sensor.s05_front_left_window_opening":100,"binary_sensor.s05_front_left_window_open":"on"});__pump(800);o.mid=Math.round(c1._winS[k].cur);
   set(c1,{"sensor.s05_front_left_window_opening":20});o.q=c1._winS[k].q.slice();set(c1,{"sensor.s05_front_left_window_opening":60});set(c1,{"sensor.s05_front_left_window_opening":30});o.q2=c1._winS[k].q.slice();
   __pump(4000);o.end=c1._winS[k].cur;o.q3=c1._winS[k].q.length;o.raf=c1._winRaf;o.frac=c1._winFrac("rear","left");
   set(c1,{"sensor.s05_rear_left_window_opening":100,"binary_sensor.s05_rear_left_window_open":"on"});__pump(4000);o.rear=c1._winFrac("rear","left");o.front=c1._winFrac("front","left");
   set(c1,{"sensor.s05_rear_left_window_opening":0,"binary_sensor.s05_rear_left_window_open":"off"});__pump(4000);return o});
  ok(`${vn} glide: 800 ms at the fixed speed moves the glass 50%`,g.mid===50,g);ok(`${vn} glide: rapid reversal queues in order`,JSON.stringify(g.q)==="[100,20]"&&JSON.stringify(g.q2)==="[100,20,60,30]",g);
  ok(`${vn} glide: rapid changes end at the last value with no frame left`,g.end===30&&g.q3===0&&g.raf===0,g);
  ok(`${vn} rear glass stops at 64% travel (WIN_REAR_TRAVEL), front at the set opening`,Math.abs(g.rear-0.64)<1e-12&&Math.abs(g.front-0.3)<1e-12,g);
  /* clip geometry at fixed openings (iso, closed and open door, glass and opening band) */
  snap[`${vn}/clips`]=H(await ev(()=>{const out=[];const S=c1._winS;for(const p of ["front","rear"])for(const sd of ["left","right"])for(const pct of [0,25,50,100]){S[p+"_"+sd]={cur:pct,raw:pct,q:[]};
    c1._winGood={...(c1._winGood||{}),[p+"_"+sd]:pct};const st0=c1._hass.states;c1._hass={...c1._hass,states:{...st0,[`sensor.s05_${p}_${sd}_window_opening`]:{...st0[`sensor.s05_${p}_${sd}_window_opening`],state:String(pct)}}};
    for(const door of [false,true])for(const part of ["glass","open"])out.push(c1._winClip(p,sd,door,part));}return out}));
  /* unrelated update: no DOM writes on Car View, same image objects, no restarted frame */
  const u=await ev(()=>{set(c1,{"sensor.s05_front_left_window_opening":0,"binary_sensor.s05_front_left_window_open":"off"});__pump(3000);const imgs=c1._cvImgs;let n=0;const mo=new MutationObserver(r=>{n+=r.length});mo.observe(c1.shadowRoot.querySelector(".cva"),{attributes:true,childList:true,subtree:true});
   set(c1,{"sensor.s05_total_odometer":2812});c1._force();const f=__frames.size;mo.takeRecords().forEach(()=>n++);mo.disconnect();return {writes:n,same:imgs===c1._cvImgs&&imgs.every(i=>i.isConnected),frames:f,raf:c1._winRaf}});
  ok(`${vn} unrelated update: no Car View DOM writes, same layers, no window frame`,u.writes===0&&u.same&&u.raf===0,u);
  /* disconnect during a glide: the frame is cancelled; reconnect paints the final state */
  const d=await ev(()=>{set(c1,{"sensor.s05_front_left_window_opening":100,"binary_sensor.s05_front_left_window_open":"on"});__pump(100);const was=c1._winRaf;const host=c1.parentNode;c1.remove();const after=c1._winRaf,live=[...__frames.keys()].includes(was);
   __pump(2000);const cur=c1._winS.front_left.cur;host.append(c1);c1._force();__pump(4000);return {was:!!was,after,live,frozen:cur,end:c1._winS.front_left.cur,on:layers(c1).on.some(x=>x[0]==="window_front_left_alert")}});
  ok(`${vn} disconnect: the window frame is cancelled and nothing moves while detached`,d.was&&d.after===0&&!d.live&&d.frozen<100,d);
  ok(`${vn} reconnect: the glide finishes and the open band is shown`,d.end===100&&d.on,d);
  /* structural rebuild (colour change): new layer set, no stale images, every source in the new colour */
  await ev(()=>{window.__old=c1._cvImgs;c1._c.car_color="silver";c1._built=false;c1._cvReset();c1._force();});
  await page.waitForFunction(()=>{__pump(20);return c1._cvImgs&&c1._cvImgs!==__old&&c1._cvImgs.length>5},null,{timeout:15000,polling:50});
  const r=await ev(()=>{const old=__old;const l=layers(c1);return {stale:old.filter(i=>i.isConnected).length,fresh:c1._cvImgs!==old,colour:l.srcs.filter(s=>/^iso\/(black|white|grey|blue|green|red)\//.test(s)).length,silver:l.srcs.some(s=>s.startsWith("iso/silver/"))}});
  const t0=Date.now();const gate=await page.waitForFunction(()=>!c1.shadowRoot.querySelector(".cva").classList.contains("cv-loading"),null,{timeout:4500,polling:50}).then(()=>Date.now()-t0,()=>-1);
  ok(`${vn} rebuild: the reveal gate opens when the layers have loaded, before its 6 s fallback`,gate>=0,gate);
  ok(`${vn} rebuild: old layers detached, sources follow the new colour`,r.stale===0&&r.fresh&&r.colour===0&&r.silver,r);
  /* top view */
  await ev(()=>{c1._hview="top";c1._force();__pump(100)});const t=await ev(()=>layers(c1));snap[`${vn}/top`]={names:H(t.names),on:t.on};
  ok(`${vn} top view: layers come from the top folder`,t.view==="top"&&t.srcs.length>0&&t.srcs.every(s=>s.startsWith("top/")),t.srcs);
  await ev(()=>{c1._hview="iso";c1._force();__pump(100)});
  /* two cards stay independent */
  await ev(([vw])=>{window.c2=mount("black",vw)},[vw]);await page.waitForFunction(()=>{__pump(20);return c2._cvImgs&&c2._cvImgs.length>5},null,{timeout:15000,polling:50});
  const m=await ev(([vw])=>{set(c1,{"sensor.s05_front_left_window_opening":0,"binary_sensor.s05_front_left_window_open":"off"});__pump(300);
   const a=c1._winS.front_left.cur,b2=c2._winS&&c2._winS.front_left?c2._winS.front_left.cur:0;const shared=c1._cvImgs.some(i=>c2._cvImgs.includes(i));c2.remove();return {a,b:b2,shared,c2raf:c2._winRaf}},[vw]);
  ok(`${vn} two cards: separate window state and layers`,m.b===0&&!m.shared&&m.c2raf===0,m);
  /* top view stands on a road that follows the sun; the 3/4 view keeps the chosen background */
  const road=await ev(()=>{const root=()=>c1.shadowRoot,read=()=>{const h=root().querySelector(".hero"),s=h.querySelector(".sky svg.road");return s?h.dataset.sky+(s.querySelector("#rd-tail")?" lamps":" no-lamps"):"no road"};
   const scene=()=>{const h=root().querySelector(".hero");return c1._heroView()+" "+(h.dataset.sky||"-")+(root().querySelector("#bayover svg")?" charger":"")};
   const tap=()=>root().getElementById("vtg").click(),set=(id,state,attributes={})=>{const k=Object.keys(c1._hass.states).find(x=>x.endsWith(id))||(id.startsWith("sun")?"sun.sun":null);c1.hass={...c1._hass,states:{...c1._hass.states,[k]:{entity_id:k,state,attributes,last_changed:new Date().toISOString(),last_updated:new Date().toISOString()}}};c1._skySet(c1._heroView()==="top"||!c1._is("binary_sensor.charger_plugged","on"))};
   const sun=e=>set("sun.sun","x",{elevation:e});set("power_status","on");if(c1._heroView()!=="top")tap();sun(30);const day=read();sun(-20);const night=read();tap();const iso=read();
   set("power_status","off");const before=scene();set("charger_plugged","on");const plugged=scene();set("charger_plugged","off");tap();const parked=scene();
   set("charger_plugged","on");const inTop=scene();set("charger_plugged","off");const unplugged=scene();tap();return {day,night,iso,before,plugged,parked,inTop,unplugged}});
  /* time-of-day photo: the circle follows the lock state and stays dark when the state is unknown */
  const ring=await ev(()=>{const root=c1.shadowRoot,old=c1._c.hero_sky,set=state=>{const k=Object.keys(c1._hass.states).find(x=>x.endsWith("_doors"));c1.hass={...c1._hass,states:{...c1._hass.states,[k]:{...c1._hass.states[k],state}}}};
   const see=()=>{const r=root.querySelector(".sky svg.lkring");return r&&getComputedStyle(r).display!=="none"?getComputedStyle(r).getPropertyValue("--lk").trim():"none"};
   if(c1._heroView()!=="iso")root.getElementById("vtg").click();c1._c.hero_sky="night";set("locked");c1._force();const locked=see();set("unlocked");const unlocked=see();set("unavailable");const unknown=see();set("locked");c1._c.hero_sky=old;c1._force();return{locked,unlocked,unknown}});
  ok(`${vn} photo circle follows the lock state`,ring.locked!=="none"&&ring.unlocked!=="none"&&ring.locked!==ring.unlocked&&ring.unknown==="none",ring);
  /* a chosen theme colour: the locked circle has the colour of the lock button, the unlocked one keeps its own orange */
  const tint=await ev(()=>{const root=c1.shadowRoot,old=[c1._c.hero_sky,c1._c.accent_color],set=state=>{const k=Object.keys(c1._hass.states).find(x=>x.endsWith("_doors"));c1.hass={...c1._hass,states:{...c1._hass.states,[k]:{...c1._hass.states[k],state}}}},nums=s=>(s.match(/[\d.]+/g)||[]).slice(0,3).map(Number).join(",");
   if(c1._heroView()!=="iso")root.getElementById("vtg").click();c1._c.hero_sky="night";const see=()=>{const l=root.querySelector(".lkring .line"),t=l.style.transition;l.style.transition="none";const v=nums(getComputedStyle(l).fill);l.style.transition=t;return v},out={};
   for(const a of ["rose","blue","green"]){c1._c.accent_color=a;set("locked");c1._force();out[a]=[see(),nums(getComputedStyle(c1).getPropertyValue("--ds-ac"))]}set("unlocked");c1._force();out.unlocked=see();out.orange=nums(getComputedStyle(root.querySelector(".hero")).getPropertyValue("--ds-warnlock"));set("locked");c1._c.hero_sky=old[0];c1._c.accent_color=old[1];c1._force();return out});
  ok(`${vn} photo circle has the theme colour when locked, orange when unlocked`,["rose","blue","green"].every(a=>tint[a][0]===tint[a][1])&&tint.rose[0]!==tint.blue[0]&&tint.unlocked===tint.orange,tint);
  /* the light ring lies around the wheels: card and full page (tall hero), image zoom 1, 1.2 and 1.5, each side of the car. Wheel contacts in the car's own 750x500 pixels */
  const around=await ev(()=>{const root=c1.shadowRoot,h=root.querySelector(".hero"),old=[c1._c.hero_sky,c1._c.image_scale,h.style.cssText],out=[];if(c1._heroView()!=="iso")root.getElementById("vtg").click();c1._c.hero_sky="night";
   for(const app of [0,430,760])for(const z of [1,1.2,1.5]){c1._c.image_scale=z;c1._force();c1.toggleAttribute("data-app",!!app);h.style.aspectRatio=app?"auto":"";h.style.height=app?app+"px":"";h.style.flex=app?"none":"";
    const v=root.querySelector(".cvi").getBoundingClientRect(),r=root.querySelector(".sky svg.lkring").getBoundingClientRect(),im=root.querySelector(".sky img.sk").getBoundingClientRect(),hr=h.getBoundingClientRect(),k=r.width/1182,flip=!!c1._mir;
    const inside=([x,y])=>{if(flip)x=750-x;const X=v.left+x*v.width/750,Y=v.top+y*v.height/500,g=[r.left+590.5*k,r.top+628*k,489.3*k,85.9*k];return ((X-g[0])/g[2])**2+((Y-g[1])/g[3])**2<1};
    out.push({app,z,wheels:[[360,385],[612,328]].every(inside),same:Math.abs(im.left-r.left)<.6&&Math.abs(im.top-r.top)<.6&&Math.abs(im.width-r.width)<.6&&Math.abs(im.height-r.height)<.6,cover:im.left<=hr.left+.5&&im.right>=hr.right-.5,fits:z>1.2||(r.left+74*k>=hr.left&&r.left+1106*k<=hr.right)});}
   c1.removeAttribute("data-app");h.style.cssText=old[2];c1._c.hero_sky=old[0];c1._c.image_scale=old[1];c1._force();return out});
  ok(`${vn} photo circle goes around the wheels at every height and zoom`,around.length===9&&around.every(x=>x.wheels&&x.same&&x.cover&&x.fits),around.filter(x=>!(x.wheels&&x.same&&x.cover&&x.fits)));
  /* full page (phone): the mask of the car box reaches the bottom of the tall hero, and the floor continues under the car */
  const floor=await ev(()=>{const root=c1.shadowRoot,h=root.querySelector(".hero"),old=[c1._c.hero_sky,c1._c.hero_space,h.style.cssText],out=[];
   if(c1._heroView()!=="iso")root.getElementById("vtg").click();c1._c.hero_sky="night";c1.setAttribute("data-app","");h.style.aspectRatio="auto";h.style.height="640px";h.style.flex="none";
   const phone=matchMedia("(max-width:699px)").matches;
   for(const sp of ["compact","standard","airy"]){c1._c.hero_space=sp;c1._force();
    const hb=root.querySelector(".hbox"),sk=root.querySelector(".sky img.sk"),f=root.querySelector(".sky img.sk.floor"),R=e=>e.getBoundingClientRect(),m=getComputedStyle(hb);
    out.push({sp,phone,floor:!!f,under:!!f&&!!sk&&f.getAttribute("src")===sk.getAttribute("src")&&f.getAttribute("src")!=="",flipped:!!f&&getComputedStyle(f).transform!=="none",mask:(m.maskImage||m.webkitMaskImage||""),photo:(()=>{const was=h.dataset.style;h.dataset.style="photo";const x=getComputedStyle(hb),v=x.maskImage||x.webkitMaskImage||"";h.dataset.style=was;return v})(),reaches:phone?R(hb).bottom>=R(h).bottom-.5:true});}
   c1.removeAttribute("data-app");h.style.cssText=old[2];c1._c.hero_sky=old[0];c1._c.hero_space=old[1];c1._force();return out});
  ok(`${vn} car view: a flipped copy of the sky photo continues the floor under the car`,floor.length===3&&floor.every(x=>x.floor&&x.under&&x.flipped),floor);
  ok(`${vn} full page: nothing fades the car or what a costume puts on the roof; only the photos fade at the top, down to the bottom of the hero, in compact, standard and airy`,floor.every(x=>x.reaches&&x.mask==="none")&&(vn!=="mobile"||floor.every(x=>x.phone&&/linear-gradient/.test(x.photo))),floor);
  /* cable flow on the top view: only while charging and only when the chosen effect includes it */
  const flow=await ev(()=>{const root=c1.shadowRoot,set=(id,state)=>{const k=Object.keys(c1._hass.states).find(x=>x.endsWith(id));c1.hass={...c1._hass,states:{...c1._hass.states,[k]:{...c1._hass.states[k],state}}}};
   const see=()=>{const g=root.querySelector("#bayover .by-flow");return g?getComputedStyle(g).display:"none"};
   if(c1._heroView()!=="top")root.getElementById("vtg").click();set("power_status","off");set("charger_plugged","on");const idle=see();set("charging","on");const charging=see();set("charging","off");const stopped=see();set("charger_plugged","off");root.getElementById("vtg").click();return{idle,charging,stopped}});
  ok(`${vn} top view cable flow only while charging`,flow.idle==="none"&&flow.charging!=="none"&&flow.stopped==="none",flow);
  /* full page (tall hero, car pinned to the bottom): the bay and the road stay centred on the car */
  const app=await ev(()=>{const h=c1.shadowRoot.querySelector(".hero"),mid=e=>{const b=c1.shadowRoot.querySelector(e).getBoundingClientRect();return b.top+b.height/2},old=h.style.cssText;
   const set=(id,state)=>{const k=Object.keys(c1._hass.states).find(x=>x.endsWith(id));c1.hass={...c1._hass,states:{...c1._hass.states,[k]:{...c1._hass.states[k],state}}}};
   c1.setAttribute("data-app","");h.style.aspectRatio="auto";h.style.height="640px";if(c1._heroView()!=="top")c1.shadowRoot.getElementById("vtg").click();
   set("power_status","off");const bay=Math.abs(mid(".sky > svg.bay")-mid(".cvt"));set("power_status","on");const road=Math.abs(mid(".sky > svg.road")-mid(".cvt"));
   set("power_status","off");c1.shadowRoot.getElementById("vtg").click();c1.removeAttribute("data-app");h.style.cssText=old;return{bay,road}});
  ok(`${vn} full page: bay and road centred on the car`,app.bay<3&&app.road<3,app);
  ok(`${vn} top view road by day and night, none in 3/4 view`,road.day==="road-day no-lamps"&&road.night==="road-night lamps"&&road.iso==="no road",road);
  ok(`${vn} top view only when chosen: bay when off, charger while plugged in`,road.before.startsWith("iso ")&&road.plugged.startsWith("iso ")&&road.parked==="top bay"&&road.inTop==="top bay-chg charger"&&road.unplugged==="top bay",road);
  /* presentation only: no service calls from any of the above */
  const calls=await ev(()=>window.calls.length);ok(`${vn} no vehicle service calls`,calls===0,calls);
  ok(`${vn} no page errors`,!errs.length,errs);
  await page.close();
 }
 if(record){fs.writeFileSync(baseFile,JSON.stringify(snap,null,1)+"\n");console.log("baseline recorded:",baseFile);}
 else{const want=JSON.parse(fs.readFileSync(baseFile,"utf8"));const keys=[...new Set([...Object.keys(want),...Object.keys(snap)])];
  for(const k of keys)ok("baseline "+k,JSON.stringify(want[k])===JSON.stringify(snap[k]),{want:want[k],got:snap[k]});}
 await b.close();server.close();console.log(fails?`FAIL: ${fails} vehicle view check(s)`:"PASS: vehicle view");process.exit(fails?1:0);
})();
