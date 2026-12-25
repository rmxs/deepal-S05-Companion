const assert=require("assert"),{openSheetPage}=require("./sheet_page.cjs");
(async()=>{
 const {page,errors,close}=await openSheetPage();
 try {
  /* Targeted check: turn signals, position lamp (DRL), high beam and the far-side mirror in the 3/4 Car View (white car, mocked sensors only) */
  const set=(pairs)=>page.evaluate((p)=>{const card=document.getElementById("tablet");for(const [k,v] of Object.entries(p)){const id=k;window.testHass.states[id]={entity_id:id,state:String(v),attributes:{},last_changed:new Date().toISOString(),last_updated:new Date().toISOString()};}card.hass={...window.testHass};},pairs);
  const snap=()=>page.evaluate(()=>{const card=document.getElementById("tablet"),cva=card._el.cva;const on=(n,cls)=>[...cva.querySelectorAll(`img[data-n="${n}"]${cls?"."+cls:":not([class*=drlg]):not(.hb)"}`)].some(i=>i.classList.contains("on"));
    return {amb:cva.querySelector(".amb").classList.contains("on"),tnt:cva.querySelector(".tnt").classList.contains("lit"),drlLine:on("drl_on_l"),drlTri:on("drl_on_t"),low:on("low_beam_on"),hb:on("low_beam_on","hb"),
      trn:[...cva.querySelectorAll(".trn g[data-t]")].map(g=>g.dataset.t+(g.classList.contains("on")?"+":"-")+(g.style.display==="none"?"h":"")),drlc:cva.querySelector(".drlc").getAttribute("class"),mask:cva.querySelector(".tnt")._m||""};});
  await page.evaluate(()=>{const card=document.getElementById("tablet");card._c.hero_style="carview";card._c.car_side="driver";});
  const base=["binary_sensor.s05_position_lamp","binary_sensor.s05_low_beam","binary_sensor.s05_high_beam","binary_sensor.s05_left_turn_signal","binary_sensor.s05_right_turn_signal","binary_sensor.s05_front_right_door","binary_sensor.s05_front_left_door"];
  await set(Object.fromEntries(base.map(k=>[k,"off"]))); await page.waitForTimeout(600);
  let s=await snap(); assert.equal(s.amb||s.tnt||s.drlLine||s.drlTri||s.low||s.hb,false,"Everything off: no lamp effects "+JSON.stringify(s));
  await set({"binary_sensor.s05_position_lamp":"on"}); await page.waitForTimeout(600); s=await snap();
  assert.ok(s.tnt&&s.drlLine&&s.drlTri&&!s.amb,"Position lamp on: line + triangle + tint "+JSON.stringify(s));
  await set({"binary_sensor.s05_left_turn_signal":"on"}); await page.waitForTimeout(600); s=await snap();
  assert.ok(s.amb&&!s.drlLine&&s.drlTri&&s.tnt&&/drl_mask_tri/.test(s.mask),"Left signal: the white line is off (only amber flashes on it), the triangle and its tint stay on "+JSON.stringify(s));
  assert.ok(s.trn.includes("left+"),"Left signal flashes the left strips/glow "+JSON.stringify(s));
  await set({"binary_sensor.s05_left_turn_signal":"off","binary_sensor.s05_right_turn_signal":"on","binary_sensor.s05_front_right_door":"on"}); await page.waitForTimeout(600); s=await snap();
  assert.ok(!s.amb&&s.trn.filter(x=>x.startsWith("right+")).length===2&&s.trn.every(x=>!x.startsWith("right")||!x.endsWith("h")),"Right signal: corner + far mirror (door open) flash "+JSON.stringify(s));
  assert.ok(!/lit/.test(s.drlc),"White far corner line is off while the signal on its own side flashes "+s.drlc);
  await set({"binary_sensor.s05_front_right_door":"off"}); await page.waitForTimeout(500); s=await snap();
  assert.ok(s.trn.some(x=>x==="right+h"),"Far mirror strip is hidden when the front right door is closed "+JSON.stringify(s));
  await set({"binary_sensor.s05_right_turn_signal":"off","binary_sensor.s05_left_turn_signal":"on"}); await page.waitForTimeout(100); s=await snap();
  assert.ok(/lit/.test(s.drlc),"White far corner line stays on while only the other side signals "+s.drlc);
  await set({"binary_sensor.s05_left_turn_signal":"off","binary_sensor.s05_right_turn_signal":"on"}); await page.waitForTimeout(100);
  const amber=await page.evaluate(()=>{const cva=document.getElementById("tablet")._el.cva;return [...new Set([...cva.querySelectorAll(".trn linearGradient stop")].map(x=>getComputedStyle(x).stopColor))];});
  assert.deepStrictEqual(amber,["rgb(255, 150, 24)"],"Every signal strip has the one amber, in any theme "+JSON.stringify(amber));
  /* Car side (3/4 view): auto / driver / passenger mirror the car and draw the passenger doors, windows and signals on the near side */
  const side=(v)=>page.evaluate((v)=>{const card=document.getElementById("tablet");card._c.car_side=v;card.hass={...window.testHass};},v);
  const mir=()=>page.evaluate(()=>{const card=document.getElementById("tablet"),cva=card._el.cva,on=n=>[...cva.querySelectorAll(`img[data-n="${n}"]`)].some(i=>i.classList.contains("on"));return {flip:cva.classList.contains("flip"),flo:on("door_front_left_open"),fro:on("door_front_right_open"),plate:!!cva.querySelector(".pl"),trn:[...cva.querySelectorAll(".trn g[data-t]")].map(g=>g.dataset.t+(g.classList.contains("on")?"+":"-"))};});
  await set({"binary_sensor.s05_right_turn_signal":"off","binary_sensor.s05_front_right_door":"on"}); await side("auto"); await page.waitForTimeout(500); let m=await mir();
  assert.ok(m.flip&&m.flo&&!m.fro&&m.plate,"Auto: only the passenger door open → mirrored, drawn as the near-side door "+JSON.stringify(m));
  await set({"binary_sensor.s05_front_left_door":"on"}); await page.waitForTimeout(500); m=await mir();
  assert.ok(!m.flip&&m.flo&&m.fro,"Auto: both sides open → normal view "+JSON.stringify(m));
  await set({"binary_sensor.s05_front_left_door":"off","binary_sensor.s05_front_right_door":"off"}); await page.waitForTimeout(500); m=await mir();
  assert.ok(!m.flip&&!m.flo&&!m.fro,"Auto: nothing open → normal view "+JSON.stringify(m));
  await side("driver"); await set({"binary_sensor.s05_front_right_door":"on"}); await page.waitForTimeout(500); m=await mir();
  assert.ok(!m.flip&&m.fro&&!m.flo,"Driver: never mirrored "+JSON.stringify(m));
  await side("passenger"); await set({"binary_sensor.s05_front_right_door":"off"}); await page.waitForTimeout(500); m=await mir();
  assert.ok(m.flip,"Passenger: always mirrored "+JSON.stringify(m));
  await set({"binary_sensor.s05_front_right_door":"on","binary_sensor.s05_right_turn_signal":"on"}); await page.waitForTimeout(500); m=await mir();
  assert.ok(m.flip&&m.flo&&!m.fro&&m.trn.includes("left+")&&m.trn.includes("right-"),"Passenger: the passenger door and signal are drawn on the near side "+JSON.stringify(m));
  await side("auto"); await set({"binary_sensor.s05_front_right_door":"off","binary_sensor.s05_right_turn_signal":"off"}); await page.waitForTimeout(400);
  await set({"binary_sensor.s05_right_turn_signal":"off","binary_sensor.s05_position_lamp":"off","binary_sensor.s05_high_beam":"on"}); await page.waitForTimeout(600); s=await snap();
  assert.ok(s.low&&s.hb&&!s.tnt,"High beam: low beam layer + the stronger copy "+JSON.stringify(s));
  /* A report older than ten minutes: no lamp is drawn as lit, and a new report lights them again */
  const report=(minutes)=>page.evaluate((m)=>{const card=document.getElementById("tablet"),t=new Date(Date.now()-m*60000).toISOString(),id="sensor.s05_last_updated",old=window.testHass.states[id];window._lu=window._lu||old;window.testHass.states[id]={entity_id:id,attributes:{},state:t,last_changed:t,last_updated:t};card.hass={...window.testHass};},minutes).then(()=>page.waitForTimeout(600)).then(()=>page.evaluate(()=>{const card=document.getElementById("tablet");return {old:card._sigOld(),lit:card._sigLit};}));
  await set({"binary_sensor.s05_position_lamp":"on","binary_sensor.s05_low_beam":"on"}); let rep=await report(1); s=await snap();
  assert.ok(!rep.old&&rep.lit&&s.tnt&&s.low&&s.hb,"Fresh report: position lamp and headlamps lit "+JSON.stringify([rep,s]));
  rep=await report(11); s=await snap();
  assert.ok(rep.old&&!rep.lit&&!s.tnt&&!s.drlLine&&!s.drlTri&&!s.low&&!s.hb,"Old report: every lamp is out "+JSON.stringify([rep,s]));
  rep=await report(1); s=await snap(); assert.ok(rep.lit&&s.tnt&&s.low,"New report: lit again "+JSON.stringify([rep,s]));
  await page.evaluate(()=>{const id="sensor.s05_last_updated";if(window._lu)window.testHass.states[id]=window._lu;else delete window.testHass.states[id];});
  await set({"binary_sensor.s05_position_lamp":"off","binary_sensor.s05_low_beam":"off"}); await page.waitForTimeout(400);
  /* Preview demos (simulated sensors only): the steps advance on their own and stop when another preview state is chosen */
  const demo=await page.evaluate(async()=>{const ui=window.__DEEPAL_COMPANION_UI,card=document.getElementById("mobile"),seen=[],read=()=>["position_lamp","low_beam","high_beam","left_turn_signal","right_turn_signal"].map(k=>card._is("binary_sensor."+k,"on")?1:0).join("");
    ui.applyPreview(card,window.testHass,"lights");seen.push(read());
    const steps=[];const win=()=>["front_left","front_right","rear_left","rear_right"].map(k=>card._winPct(k.split("_")[0],k.split("_")[1]));const wins=[],doors=[];for(let i=0;i<ui.LAMP_DEMOS.lights.length;i++){card._demoT=ui.DEMO_OPEN_MS+i*ui.DEMO_STEP_MS+10;card.hass=ui.previewHass(card._previewSourceHass,card._c,"lights",false,card);steps.push(read());wins.push(win()[3]);doors.push(["left","right"].map(sd=>card._is("binary_sensor.front_"+sd+"_door","on")?1:0).join(""));}
    const total=ui.DEMO_OPEN_MS+ui.LAMP_DEMOS.lights.length*ui.DEMO_STEP_MS+ui.DEMO_CLOSE_MS,ph={};for(const [k,t] of [["start",0],["mid-open",ui.DEMO_OPEN_MS/2],["mid-close",total-ui.DEMO_CLOSE_MS/2],["loop",total+5]]){card._demoT=t;card.hass=ui.previewHass(card._previewSourceHass,card._c,"lights",false,card);ph[k]={w:win()[3],lamps:read()};}
    const timer=!!card._demoTimer;ui.applyPreview(card,window.testHass,"parked");const after={timer:!!card._demoTimer,lamps:read()};
    ui.applyPreview(card,window.testHass,"signals");const sig=[];for(let i=0;i<ui.LAMP_DEMOS.signals.length;i++){card._demoT=i*ui.DEMO_STEP_MS+10;card.hass=ui.previewHass(card._previewSourceHass,card._c,"signals",false,card);sig.push(read());}
    ui.applyPreview(card,window.testHass,"live");return {first:seen[0],steps,wins,doors,ph,timer,after,sig,live:!!card._demoTimer};});
  assert.ok(demo.wins.every(w=>w===100)&&demo.ph.start.w===0&&demo.ph["mid-open"].w>0&&demo.ph["mid-open"].w<100&&demo.ph["mid-close"].w>0&&demo.ph["mid-close"].w<100&&demo.ph.loop.w===0&&demo.ph.start.lamps==="00000","Light show: windows open before, stay open during, close slowly after and loop "+JSON.stringify([demo.wins,demo.ph]));
  assert.deepStrictEqual(demo.doors,demo.steps.map(l=>l[3]==="1"||l[4]==="1"?"11":"00"),"Light show: front doors open only while a signal flashes "+JSON.stringify([demo.steps,demo.doors]));
  assert.ok(demo.timer&&!demo.after.timer&&!demo.live&&demo.after.lamps==="00000","Demo timers start and stop with the preview state "+JSON.stringify(demo));
  assert.deepEqual(demo.steps,["10000","11000","11100","11010","11001","11111","11010".replace("11010","11011"),"00000"],"Light show steps "+JSON.stringify(demo.steps));
  assert.deepEqual(demo.sig,["00010","00000","00001","00000","00011","00000"],"Turn signal demo steps "+JSON.stringify(demo.sig));
  /* One beat: a lamp that joins later blinks together with the lamps that already blink; a paused card is left paused */
  const wait=(t)=>page.waitForTimeout(t),beat=()=>page.evaluate(()=>{const cva=document.getElementById("tablet")._el.cva;return [...cva.querySelectorAll(".trn g.on, .amb.on")].filter(e=>getComputedStyle(e).display!=="none").flatMap(e=>e.getAnimations()).filter(a=>a.animationName==="ds-trn").map(a=>Math.round(a.currentTime%700));});
  const same=(x)=>x.length>1&&Math.max(...x)-Math.min(...x)<=2;
  await page.evaluate(()=>{const card=document.getElementById("tablet");card.scrollIntoView();card._c.car_side="driver";});
  await set({"binary_sensor.s05_high_beam":"off","binary_sensor.s05_front_right_door":"off","binary_sensor.s05_left_turn_signal":"off","binary_sensor.s05_right_turn_signal":"off"}); await wait(3000);
  await set({"binary_sensor.s05_left_turn_signal":"on"}); await wait(1050); await set({"binary_sensor.s05_right_turn_signal":"on"}); await wait(120); let b=await beat();
  assert.ok(b.length>=4&&same(b),"Hazards that start with one side: every lamp blinks together "+JSON.stringify(b));
  await wait(330); await set({"binary_sensor.s05_front_right_door":"on"}); await wait(120); b=await beat();
  assert.ok(b.length>=5&&same(b),"The far mirror behind an opening door joins the same beat "+JSON.stringify(b));
  const paused=await page.evaluate(()=>{const card=document.getElementById("tablet"),box=card._el.cva,anims=()=>[...box.querySelectorAll(".trn g.on, .amb.on")].flatMap(e=>e.getAnimations()).filter(a=>a.animationName==="ds-trn");card._el.card.classList.add("off");card._beatKey=null;card._turnSync(box);const done=card._beatKey!==null,still=anims().every(a=>a.playState==="paused");card._el.card.classList.remove("off");return {done,still,runs:anims().every(a=>a.playState==="running")};});
  assert.deepStrictEqual(paused,{done:false,still:true,runs:true},"A card that is off screen is not started by the shared beat");
  /* Four blinks, not a cut fifth one */
  await set({"binary_sensor.s05_front_right_door":"off","binary_sensor.s05_left_turn_signal":"off","binary_sensor.s05_right_turn_signal":"off"}); await wait(3000);
  const hold=await page.evaluate(()=>{const card=document.getElementById("tablet"),id="binary_sensor.s05_left_turn_signal";window.testHass.states[id]={...window.testHass.states[id],state:"on"};card.hass={...window.testHass};const e=card._sigHold["binary_sensor.left_turn_signal"];return e.until-Date.now();});
  assert.ok(hold>2400&&hold<=2600,"The minimum show ends inside the dark part of the fourth blink "+hold);
  /* An old report or a lost connection stops the blinking; a fresh report starts it again */
  const lamps=()=>page.evaluate(()=>document.getElementById("tablet")._el.cva.querySelectorAll(".trn g.on, .amb.on").length);
  assert.ok(await lamps()>0,"A fresh report blinks");
  const tick=await page.evaluate(()=>{const card=document.getElementById("tablet"),real=Date.now,t0=real(),n=()=>card._el.cva.querySelectorAll(".trn g.on, .amb.on").length,out={};window.testHass.states["sensor.s05_last_updated"]={...window.testHass.states["sensor.s05_last_updated"],state:new Date(t0).toISOString()};card.hass={...window.testHass};
    for(const m of [9,11]){Date.now=()=>t0+m*60000;out[m]=[card._sigOld(),(card._force(),n())];}Date.now=real;card._force();out.back=n();return out;});
  assert.ok(!tick[9][0]&&tick[9][1]>0&&tick[11][0]&&tick[11][1]===0&&tick.back>0,"A report older than ten minutes no longer blinks "+JSON.stringify(tick));
  await set({"binary_sensor.s05_cloud_connection":"off"}); await wait(2900); assert.equal(await lamps(),0,"Without a connection nothing keeps blinking");
  await set({"binary_sensor.s05_cloud_connection":"on","binary_sensor.s05_left_turn_signal":"off"});
  /* Reduced motion: every lamp of the signal is steady */
  await page.emulateMedia({reducedMotion:"reduce"}); await set({"binary_sensor.s05_left_turn_signal":"on"}); await wait(100);
  const calm=await page.evaluate(()=>[...document.getElementById("tablet")._el.cva.querySelectorAll(".trn g.on, .amb.on")].map(e=>getComputedStyle(e).animationName));
  assert.ok(calm.length>2&&calm.every(x=>x==="none"),"Reduced motion: no lamp blinks, the headlight line included "+JSON.stringify(calm));
  await page.emulateMedia({reducedMotion:"no-preference"}); await set({"binary_sensor.s05_left_turn_signal":"off"});
  /* Windows keep the last reading while nothing is reported, and still follow the open/closed sensor */
  const win=()=>page.evaluate(()=>document.getElementById("tablet")._winRaw("front","left")),W="sensor.s05_front_left_window_opening",O="binary_sensor.s05_front_left_window_open";
  await set({[W]:50,[O]:"on"}); assert.equal(await win(),50);
  await set({[W]:"unavailable",[O]:"unavailable"}); assert.equal(await win(),50,"A lost connection does not close an open window");
  await set({[W]:"unknown",[O]:"off"}); assert.equal(await win(),0,"A window reported closed is closed");
  await set({[W]:0,[O]:"off"});
  /* Top view: the high beam alone lights the road too */
  const road=async(low,high)=>{await set({"binary_sensor.s05_low_beam":low,"binary_sensor.s05_high_beam":high});return page.evaluate(()=>document.getElementById("tablet")._topLayers("white").find(l=>l[0]==="low_beam_on")[2]());};
  assert.deepStrictEqual([await road("off","off"),await road("on","off"),await road("off","on")],[false,true,true],"Top view beams");
  /* Top view: the night road shows the lamps that are on; a car without lamp sensors keeps the lit road */
  const top=(on)=>page.evaluate((on)=>{const card=document.getElementById("tablet");card._hview=on?"top":"iso";card._force();},on),LAMPS=["position_lamp","low_beam","high_beam"].map(k=>"binary_sensor.s05_"+k);
  await set({"sun.sun":"below_horizon","sensor.s05_power_status":"on","binary_sensor.s05_low_beam":"off","binary_sensor.s05_high_beam":"off","binary_sensor.s05_position_lamp":"off"});
  await page.evaluate(()=>{window.testHass.states["sun.sun"].attributes={elevation:-20,rising:false};});await top(true);
  /* what is lit in a view, by lamp (data-l), and whether the road draws its own lamps */
  const lit=(box)=>page.evaluate((box)=>[...new Set([...document.getElementById("tablet")._el[box].querySelectorAll(".lmp [data-l].on")].map(g=>g.dataset.l))].sort().join(" "),box);
  await wait(2700); /* the last signal has had its four blinks */
  const night=async(l)=>{const own=await page.evaluate(([ids,l])=>{const card=document.getElementById("tablet"),st={...window.testHass.states};ids.forEach((id,i)=>{if(!l)delete st[id];else st[id]={...st[id],state:l[i]};});card.hass={...window.testHass,states:st};return card._skyP+" "+[".rd-h",".rd-t"].map(c=>getComputedStyle(card._el.sky.querySelector(c)).display!=="none"?1:0).join("");},[LAMPS,l]);return own+" "+await lit("cvt");};
  assert.deepStrictEqual([await night(["off","off","off"]),await night(["on","off","off"]),await night(["on","on","off"]),await night(["off","off","on"]),await night(["unavailable","unavailable","unavailable"]),await night(null)],
    ["road-night 00 ","road-night 00 bar pos tail white-left white-right","road-night 00 bar beam tail white-left white-right","road-night 00 bar beam high tail white-left white-right","road-night 00 ","road-night 11 "],"Night road lamps follow the car; without lamp sensors the road stays lit");
  /* Top view: every reported lamp. A signal takes the white line of its side; an open door or tailgate carries its lamps with it; nothing is invented without a sensor */
  const K=(o)=>Object.fromEntries(Object.entries(o).map(([k,v])=>["binary_sensor.s05_"+k,v])),clear={position_lamp:"off",low_beam:"off",high_beam:"off",left_turn_signal:"off",right_turn_signal:"off",rear_fog_lamp:"off",front_left_door:"off",front_right_door:"off",trunk:"off"};
  assert.equal(await page.evaluate(()=>!!window.testHass.states["binary_sensor.s05_rear_fog_lamp"]),false,"This car reports no rear fog lamp");
  await set(K({...clear,position_lamp:"on",rear_fog_lamp:"on"})); assert.equal(await lit("cvt"),"bar fog fog-lamp pos tail white-left white-right","Rear fog lamp");
  await set(K({rear_fog_lamp:"unavailable",left_turn_signal:"on"})); assert.equal(await lit("cvt"),"bar left mirror-left pos tail white-right","Left signal in the top view, fog lamp unknown");
  await wait(1050); await set(K({right_turn_signal:"on",front_left_door:"on",trunk:"on"})); await wait(120);
  assert.equal(await lit("cvt"),"bar-open left mirror-left-open mirror-right pos right tail","Hazards with an open door and tailgate");
  const topBeat=await page.evaluate(()=>[...document.getElementById("tablet")._el.cvt.querySelectorAll(".lmp .sg.on")].flatMap(e=>e.getAnimations()).filter(a=>a.animationName==="ds-trn").map(a=>Math.round(a.currentTime%700)));
  assert.ok(topBeat.length>=6&&same(topBeat),"Every signal of the top view blinks together "+JSON.stringify(topBeat));
  await page.emulateMedia({reducedMotion:"reduce"}); assert.ok(await page.evaluate(()=>[...document.getElementById("tablet")._el.cvt.querySelectorAll(".lmp .sg.on")].every(e=>getComputedStyle(e).animationName==="none")),"Reduced motion: the top view does not blink"); await page.emulateMedia({reducedMotion:"no-preference"});
  await set({"binary_sensor.s05_cloud_connection":"off"}); await wait(2900); assert.equal(await lit("cvt"),"","Without a connection no lamp of the top view is drawn as lit, signal or headlamp");
  await set({"binary_sensor.s05_cloud_connection":"on",...K(clear)}); await wait(100); assert.equal(await lit("cvt"),"","Everything off: nothing is drawn");
  /* Top view windows: cut to how far they are open; fully open is the whole picture without a cut */
  const pane=(v)=>page.evaluate((v)=>{const card=document.getElementById("tablet"),st={...window.testHass.states};for(const w of ["front_left","rear_right"]){for(const [id,s] of [["sensor.s05_"+w+"_window_opening",String(v)],["binary_sensor.s05_"+w+"_window_open",v>0?"on":"off"]])st[id]={entity_id:id,state:s,attributes:{},last_changed:"",last_updated:""};}card._winS={};card.hass={...window.testHass,states:st};card._force();
    return ["window_front_left_open","window_rear_right_open"].map(n=>{const im=card._cvtImgs.find(i=>i.dataset.n===n);return {on:im._on,clip:im.style.clipPath};});},v);
  const p15=await pane(15),p50=await pane(50),p100=await pane(100),p0=await pane(0),span=(c)=>{const x=c.match(/[\d.]+(?=% [\d.]+%)/g).map(Number);return Math.abs(x[0]-x[x.length-1])*7.5;};
  assert.ok(p15.every(w=>w.on)&&p50.every(w=>w.on)&&Math.abs(span(p15[0].clip)-6.15)<.2&&Math.abs(span(p15[1].clip)-6.15)<.2&&Math.abs(span(p50[0].clip)-13.5)<.2,"Top view: 15 % shows a narrow red strip, 50 % a wider one "+JSON.stringify([p15,p50]));
  assert.ok(p100.every(w=>w.on&&w.clip==="")&&p0.every(w=>!w.on),"Top view: 100 % is the whole picture, closed shows nothing "+JSON.stringify([p100,p0]));
  await top(false);
  /* 3/4 view: light on the floor by lamp, behind the car's pictures, on either side of the car */
  await set(K(clear)); const floor=async(o)=>{await set(K({position_lamp:"off",low_beam:"off",high_beam:"off",...o}));return lit("cva");};
  assert.deepStrictEqual([await floor({}),await floor({position_lamp:"on"}),await floor({position_lamp:"on",low_beam:"on"}),await floor({high_beam:"on"}),await floor({position_lamp:"unavailable"})],["","corner pos tail","beam corner tail","beam corner high tail",""],"Light on the floor follows the lamps");
  const doors={trunk:"off",rear_left_door:"off",rear_right_door:"off"},tail=async(o)=>{await set(K({...doors,...o}));return (await lit("cva")).split(" ").includes("corner");};
  assert.deepStrictEqual([await tail({low_beam:"on",trunk:"on"}),await tail({rear_left_door:"on"}),await tail({rear_right_door:"on"}),await tail({})],[false,false,true,true],"3/4 view: the tail lamp leaves with the tailgate and hides behind the near rear door only");
  await side("passenger"); assert.deepStrictEqual([await tail({rear_left_door:"on"}),await tail({rear_right_door:"on"}),await tail({})],[true,false,true],"Mirrored car: the near rear door is the right one"); await side("driver");
  await floor({low_beam:"on"}); await side("passenger");
  assert.deepStrictEqual(await page.evaluate(()=>{const cva=document.getElementById("tablet")._el.cva,all=[...cva.children],back=cva.querySelector(".lmp");return [cva.classList.contains("flip"),all.indexOf(back)<all.findIndex(e=>e.tagName==="IMG"),!!back.querySelector("[data-l=beam].on")];}),[true,true,true],"The floor light is mirrored with the car and lies behind it");
  await side("driver"); await floor({});
  /* Welcome light: once, only when this card sees the lock open now */
  const services=await page.evaluate(()=>window.serviceCalls.length),L="lock.s05_doors";
  const hello=()=>page.evaluate(()=>document.getElementById("tablet")._el.cva.classList.contains("hello")),lock=async(s,age=0)=>{await page.evaluate(([id,s,age])=>{const t=new Date(Date.now()-age).toISOString();window.testHass.states[id]={entity_id:id,state:s,attributes:{},last_changed:t,last_updated:t};document.getElementById("tablet").hass={...window.testHass};},[L,s,age]);return hello();};
  const card=(f,a)=>page.evaluate(([f,a])=>(0,eval)("("+f+")")(document.getElementById("tablet"),a),[String(f),a]);
  await card(c=>{c._helloFrom=0;c._helloWas=null;});
  assert.equal(await lock("unlocked"),false,"First value"); assert.equal(await lock("locked"),false,"Locking"); assert.equal(await lock("unavailable"),false); assert.equal(await lock("unlocked"),false,"After an unknown value");
  await lock("locked"); assert.equal(await lock("unlocked",60000),false,"An unlock of a minute ago, seen after a reconnect");
  await lock("locked"); await card(c=>{c.hass={...window.testHass,connected:false};}); assert.equal(await lock("unlocked"),false,"Just reconnected"); await card(c=>{c._helloFrom=0;});
  await lock("locked"); await card(c=>c._onVis()); assert.equal(await lock("unlocked"),false,"Just returned to the page"); await card(c=>{c._helloFrom=0;});
  await lock("locked"); assert.equal(await page.evaluate((id)=>{const c=document.getElementById("tablet"),p=c.parentNode,n=c.nextSibling,now=new Date().toISOString();c.remove();window.testHass.states[id]={...window.testHass.states[id],state:"unlocked",last_changed:now,last_updated:now};p.insertBefore(c,n);c.hass={...window.testHass};return c._el.cva.classList.contains("hello");},L),false,"Unlocked while the card was away from the page");
  await lock("locked"); await card(c=>c._el.card.classList.add("off")); assert.equal(await lock("unlocked"),false,"Out of sight"); await card(c=>{c._el.card.classList.remove("off");c._force();}); assert.equal(await hello(),false,"and not played later");
  await page.emulateMedia({reducedMotion:"reduce"}); await lock("locked"); assert.equal(await lock("unlocked"),false,"Reduced motion"); await page.emulateMedia({reducedMotion:"no-preference"});
  await lock("locked"); assert.equal(await lock("unlocking"),false,"On the way"); assert.equal(await lock("unlocked"),true,"A real unlock");
  await wait(1900); assert.equal(await hello(),false,"The welcome light goes away by itself"); await card(c=>c._force()); assert.equal(await hello(),false,"Drawing again does not repeat it");
  assert.equal(await page.evaluate(()=>[...document.getElementById("tablet")._el.cva.querySelectorAll(".hlo")].every(e=>getComputedStyle(e).display==="none")),true,"Nothing of it stays");
  await lock("locked"); await card(c=>{c._lockSheet=true;c._force();}); assert.equal(await lock("unlocked"),false,"Under an open window it waits"); await card(c=>c._closeSheet()); assert.equal(await hello(),true,"and plays when the window closes");
  /* the same from above: it plays on the view that is shown, and there only */
  await wait(1900); await lock("locked"); await card(c=>{c._keepView=c._hview;c._hview="top";c._force();});
  const above=()=>card(c=>[c._el.cvt.hidden,c._el.cvt.classList.contains("hello"),c._el.cva.classList.contains("hello"),[...c._el.cvt.querySelectorAll(".hlo")].map(e=>getComputedStyle(e).display).join()]);
  assert.deepStrictEqual(await above(),[false,false,false,"none,none"],"Nothing of it from above before the unlock"); await lock("unlocked");
  assert.deepStrictEqual(await above(),[false,true,false,"block,block"],"The welcome light from above"); await wait(1900);
  assert.deepStrictEqual(await above(),[false,false,false,"none,none"],"and it goes away by itself"); await lock("locked"); await card(c=>{c._hview=c._keepView;delete c._keepView;c._force();});
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),services,"The welcome light sends nothing");
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS: every lamp in the top view, light on the floor, night road, welcome light, windows from above");
  console.log("PASS: one beat for every lamp, four full blinks, no blinking from an old report, reduced motion, windows without a connection, top view high beam");
  console.log("PASS: turn signals, position lamp, high beam and far-side mirror (mocked sensors)");
 } finally {await close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
