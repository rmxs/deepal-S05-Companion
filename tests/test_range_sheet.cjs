const assert=require("assert"),{openSheetPage}=require("./sheet_page.cjs");
(async()=>{
 const {page,errors,close}=await openSheetPage();
 try {
  await page.setViewportSize({width:420,height:900});
  await q0(page);
  async function q0(page){await page.evaluate(()=>{
    const H=3600000,base=Math.floor(Date.now()/H)*H-12*24*H,orig=window.testHass.callWS;let odo=2000;const rows={bat:[],rng:[],tmp:[],odo:[]};
    const temps=[4,10,16,24,30];
    for(let d=0;d<12;d++){const day=base+d*24*H,t0=day+8*H,T=temps[d%5];
      for(let h=0;h<24;h++){const st=day+h*H;let soc=90;if(h>=10)soc=76;else if(h===8)soc=90;else if(h===9)soc=83;else soc=h<8?90:76;
        rows.bat.push({start:st,mean:soc,min:soc,max:soc});rows.rng.push({start:st,mean:soc*1.2,min:soc*1.2,max:soc*1.2});rows.tmp.push({start:st,mean:T,min:T,max:T});
        const ch=(h===8||h===9)?8:0;odo+=ch;rows.odo.push({start:st,state:odo,change:ch});}}
    window.testHass.callWS=async m=>{if(m.type==="recorder/statistics_during_period"){const id=m.statistic_ids[0],k=/battery_level/.test(id)?"bat":/remaining_range/.test(id)?"rng":/outside_temperature/.test(id)?"tmp":/total_odometer/.test(id)?"odo":null;return k?{[id]:rows[k]}:{};}return orig(m);};
    const c=document.getElementById("tablet");c._stCache=null;c._stSheet="__range";c._force();});}
  await page.waitForTimeout(1500);
  const st=()=>page.evaluate(()=>{const b=document.getElementById("tablet")._el.box;return {panel:!!b.querySelector(".stpanel .sth"),big:b.querySelector(".sth b")?.textContent,tiles:b.querySelectorAll(".stk").length,tog:!!b.querySelector("[data-rgtemp]"),temp:b.querySelector(".rgtemp")?.hidden,info:b.querySelector(".rginfo")?.hidden,infoBtn:!!b.querySelector("[data-rginfo]"),note:b.querySelector(".stnote"),txt:b.querySelector(".rginfo")?.textContent.slice(0,80),calls:window.calls.length};});
  let s=await st();console.log(JSON.stringify(s));
  assert.ok(s.panel&&s.tiles>=2&&s.infoBtn&&s.info===true&&!s.note,"range sheet renders compact "+JSON.stringify(s));
  const before=await page.evaluate(()=>window.calls.length);
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("[data-rginfo]").click());
  s=await st();assert.ok(s.info===false,"info opens "+JSON.stringify(s));
  if(s.tog){await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("[data-rgtemp]").click());s=await st();assert.ok(s.temp===false,"temperature opens");}
  
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("[data-rginfo]").click());s=await st();assert.ok(s.info===true,"info closes");
  /* Regression: a trip that starts at a full battery (100 % falling to 95 % after a charge, with no matching km) is not driving, so it must not change Per 1% battery or Efficiency. The history is fixed: (a) battery-only trips of 8 km for 8 % each, (b) optionally the real post-charge sequence. */
  async function renderRangeHistory(postCharge){
   await page.evaluate((postCharge)=>{
    const H=3600000,N=96,base=Math.floor(Date.now()/H)*H-N*H;
    const soc=Array.from({length:N},()=>({mean:90,min:90,max:90})),km=new Array(N).fill(0);
    const set=(i,mean,min,max)=>{soc[i]={mean,min,max};};
    /* (a) two battery-only trips: 2 hours of 4 km each (8 km), battery 90 -> 86 -> 82 (8 %) */
    for(const day of [0,1]){const i=day*24+8;km[i]=4;km[i+1]=4;set(i,90,90,90);set(i+1,86,86,86);set(i+2,82,82,82);}
    /* (b) the real post-charge hours: battery 100 for three hours, then 0.3 km with the level 95.47 (min 95, max 100), then 2.6 km at 95 */
    if(postCharge){const p=2*24+5;set(p,100,100,100);set(p+1,100,100,100);set(p+2,100,100,100);set(p+3,95.47,95,100);km[p+3]=0.3;set(p+4,95,95,95);km[p+4]=2.6;set(p+5,95,95,95);}
    const bat=[],rng=[],tmp=[],odo=[];
    for(let i=0;i<N;i++){const st=base+i*H,s=soc[i];bat.push({start:st,mean:s.mean,min:s.min,max:s.max});rng.push({start:st,mean:s.mean*1.2,min:s.min*1.2,max:s.max*1.2});tmp.push({start:st,mean:15,min:15,max:15});odo.push({start:st,change:km[i]});}
    const prev=window.testHass.callWS;
    window.testHass.callWS=async m=>{if(m.type==="recorder/statistics_during_period"){const id=m.statistic_ids[0],k=/battery_level/.test(id)?bat:/remaining_range/.test(id)?rng:/outside_temperature/.test(id)?tmp:/total_odometer/.test(id)?odo:null;return k?{[id]:k}:{};}return prev(m);};
    const c=document.getElementById("tablet");c._stCache=null;c._statLoad(c._stEl,"__range");
   },postCharge);
   await page.waitForTimeout(1500);
  }
  const tile=(label)=>page.evaluate((label)=>{const b=document.getElementById("tablet")._el.box,t=[...b.querySelectorAll(".stk")].find(e=>e.querySelector("small")?.textContent.trim()===label);return t?t.querySelector("b")?.textContent.trim():null;},label);
  await renderRangeHistory(false);
  const perAlone=await tile("Per 1% battery"),effAlone=await tile("Efficiency");
  await renderRangeHistory(true);
  const perWith=await tile("Per 1% battery"),effWith=await tile("Efficiency");
  console.log(JSON.stringify({perAlone,effAlone,perWith,effWith}));
  assert.ok(perAlone!==null&&perAlone!=="—"&&Math.abs(parseFloat(perAlone)-1)<0.01,"battery-only trips give 1.00 km per 1%: "+perAlone);
  assert.equal(perWith,perAlone,"post-charge trip changed Per 1% battery");
  assert.ok(effAlone!==null&&effAlone!=="—","Efficiency shown: "+effAlone);
  assert.equal(effWith,effAlone,"post-charge trip changed Efficiency");
  /* A reading that fails is told as a fault, never as "no readings yet"; an empty history still is. */
  const history=(mode)=>page.evaluate(async(mode)=>{const keep=window.__keepWS||=window.testHass.callWS;
    window.testHass.callWS=async m=>{if(m.type==="recorder/statistics_during_period"||/^history\//.test(m.type)){const id=m.statistic_ids?.[0]||m.entity_ids?.[0]||"";if(mode==="fail"||(mode==="range"&&/remaining_range/.test(id)))throw Error("recorder down");if(mode==="empty")return {};}return keep(m);};
    const c=document.getElementById("tablet");c._stCache=null;await c._statLoad(c._stEl,"__range");await new Promise(r=>setTimeout(r,400));
    const p=c._el.box.querySelector(".stpanel");return {info:c._el.box.querySelector("[data-rginfo]")?.hidden===false,note:p.querySelector(".rginfo")?.hidden===false,text:p.textContent,periods:p.querySelectorAll("[data-strange]").length,tiles:p.querySelectorAll(".stk").length};},mode);
  let hs=await history("fail");assert.ok(/Could not load the statistics\./.test(hs.text)&&!/No readings yet|Not enough driving/.test(hs.text)&&hs.periods===3,"a failed recorder is told, with the periods to try again "+JSON.stringify(hs));
  hs=await history("range");assert.ok(/Could not load the statistics\./.test(hs.text)&&!/No readings yet/.test(hs.text)&&hs.tiles>=2,"only the chart is missing: the other figures stay "+JSON.stringify(hs));
  hs=await history("empty");assert.ok(hs.note&&!hs.info,"without a figure the explanation is open and has no button "+JSON.stringify(hs));assert.ok(/No readings yet/.test(hs.text)&&!/Could not load/.test(hs.text),"an empty history is not a fault "+JSON.stringify(hs));
  /* Power window: a restart (unknown between two equal states) is no change, a real one is, a long gap is drawn as missing, and a failure is told. */
  const power=(mode)=>page.evaluate(async(mode)=>{const M=60000,now=Date.now(),c=document.getElementById("tablet"),id=c._id("sensor.power_status"),R=(min,s)=>({lu:(now-min*M)/1000,s});
    window.testHass.states[id]={...window.testHass.states[id],state:"off",last_changed:new Date(now-5*M).toISOString()};
    const base=window.__keepWS;window.testHass.callWS=async m=>{if(!/^history\//.test(m.type)||m.entity_ids[0]!==id)return base(m);if(mode==="fail")throw Error("recorder down");
      return {[id]:mode==="empty"?[]:[R(7000,"off"),R(4000,"unavailable"),R(3700,"off"),R(3000,"on"),R(2990,"unknown"),R(2989,"on"),R(2960,"off"),R(5,"unknown"),R(5,"off")]};};
    c._closeSheet();c._power().close();const t=document.createElement("div");t.className="tile";t.dataset.ent=id;c._tap(t);
    await new Promise(r=>setTimeout(r,500));const p=c._el.box.querySelector(".pw"),f=[...p.querySelectorAll(".pwd")];
    return {sheet:c._stSheet,text:p.textContent,days:f.length,on:p.querySelectorAll(".pwt>.on").length,gap:p.querySelectorAll(".pwt>.gap").length,since:p.querySelector(".pws b")?.textContent};},mode);
  let pw=await power("ok");assert.equal(pw.sheet,"__power");assert.equal(pw.days,7);assert.equal(pw.since,"for 2 d 1 h","the restart five minutes ago is not when it went off "+JSON.stringify(pw));
  assert.ok(pw.on===1||pw.on===2,"one period, in two rows only over midnight "+JSON.stringify(pw));assert.ok(pw.gap>=1,"five hours without readings are shown as missing "+JSON.stringify(pw));assert.ok(!/unknown|unavailable/i.test(pw.text));
  pw=await power("fail");assert.ok(/Could not load the history\./.test(pw.text)&&pw.days===0,JSON.stringify(pw));
  pw=await power("empty");assert.ok(pw.on===0&&pw.since===""&&/No readings yet/.test(pw.text),"an empty history claims nothing "+JSON.stringify(pw));
  /* a tap on the tile opens our window, a long press keeps the one of Home Assistant */
  const held=await page.evaluate(()=>{const c=document.getElementById("tablet"),id=c._id("sensor.power_status"),t=document.createElement("div");t.className="tile";t.dataset.ent=id;c._closeSheet();let asked=null;c.addEventListener("hass-more-info",e=>{asked=e.detail.entityId;},{once:true});c._hold(t);return {asked,sheet:c._stSheet,id};});
  assert.equal(held.asked,held.id);assert.ok(!held.sheet,JSON.stringify(held));
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS range");
 } finally {await close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
