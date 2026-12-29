const assert=require('assert');
/* Charging target (advisory): the chip in the charge block, the tick on the battery ring, the reached state,
   out-of-range values, the saved setting and the one-time notice. Uses the preview's simulated charge (68 %, 01:20 left). */
module.exports=async page=>{
 const panel=page.locator('deepal-companion-panel'),preview=panel.locator('.studio-window deepal-companion-card');
 await require('./cc_nav.cjs').studio(page); /* the Card & Appearance Studio holds the real card preview */
 const snapshot=await page.evaluate(()=>({views:structuredClone(window.views),selection:localStorage.getItem('deepal-companion-selection:admin')}));
 const setMode=mode=>panel.locator('[data-studio="mode"]').evaluate((s,m)=>{s.value=m;s.dispatchEvent(new Event('change',{bubbles:true}));},mode);
 const setTarget=value=>panel.evaluate((p,v)=>p.patch({charge_target:v}),value);
 const chargeText=async()=>{await preview.locator('.charge').waitFor({state:'attached'});return preview.locator('.charge').innerText();};
 const ringTicks=()=>preview.locator('.gauge line.tg').count();
 const hm=d=>String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
 /* Selective updates and charging-animation continuity (frontend-architecture-p5). Unrelated HA updates leave the card DOM,
    the Energy tile's running animations and the Ultra value layer untouched; a relevant update repaints and keeps the animation
    phase; a detached card sends no backend requests and keeps no animations. Observable state only, no wall-clock timing. */
 const continuity=await page.evaluate(async()=>{
  const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  const base=window.testHass,states=structuredClone(base.states),ops=[];
  const put=(id,state)=>{states[id]={...(states[id]||{entity_id:id,attributes:{}}),state,last_changed:new Date().toISOString()};};
  put('sensor.s05_ac_charge_current','12');put('binary_sensor.s05_charging','on');
  const hass=()=>({...base,states:{...states},callWS:async m=>{ops.push(m.op||m.type);return base.callWS(m);}});
  const card=window.__DEEPAL_COMPANION_UI.preview(hass(),{vehicle_id:'car',view_id:'mobile'},{prefix:'s05'});
  card._previewMode='live';card.inert=false;card.style.width='430px';document.body.append(card);card._force();await frame();
  const root=card.shadowRoot,stats=card._el.stats,anims=()=>stats.getAnimations({subtree:true}).filter(a=>a.animationName);
  const ultra=window.__DEEPAL_COMPANION_UI.preview(hass(),{vehicle_id:'car',view_id:'mobile'},{prefix:'s05',companion_design:'ultra'});ultra._previewMode='live';document.body.append(ultra);ultra._force();await frame();
  const parts=['_chargeCost','_chargePrompt','_refuel'],isolated=parts.every(k=>card[k]&&ultra[k]&&card[k]!==ultra[k]&&card[k].d!==ultra[k].d);
  const before=anims(),dz=ultra.shadowRoot.querySelector('.dz'),dzHtml=dz?.innerHTML,statsHtml=stats.innerHTML;
  let muts=0;const mo=new MutationObserver(l=>{muts+=l.length;});for(const r of [root,ultra.shadowRoot])mo.observe(r,{subtree:true,childList:true,attributes:true,characterData:true});
  for(let i=0;i<20;i++)for(const c of [card,ultra])c.hass={...hass(),states:{...states,['sensor.unrelated_'+i]:{state:String(i)}}};
  await frame();mo.disconnect();
  const after=anims(),kept=before.length>0&&after.length===before.length&&before.every((a,i)=>a===after[i]);
  const phase=Math.max(...after.map(a=>Number(a.currentTime)||0));
  put('sensor.s05_battery_level','71');card.hass=hass();ultra.hass=hass();await frame();ultra.remove();
  const repainted=anims(),relevant={stats:stats.innerHTML!==statsHtml,dz:!!dz&&dz.innerHTML!==dzHtml&&dz.innerHTML.includes('71%'),
    phaseKept:repainted.length>0&&Math.max(...repainted.map(a=>Number(a.currentTime)||0))>=phase};
  put('sensor.s05_ac_charge_current','0');put('binary_sensor.s05_charging','off');card.hass=hass();await frame();
  const stopped=!stats._fx;
  put('sensor.s05_ac_charge_current','12');put('binary_sensor.s05_charging','on');card.hass=hass();await frame();
  const restarted=stats._fx&&anims().length>0;
  card.remove();ops.length=0;
  for(const b of ['72','73']){put('sensor.s05_battery_level',b);card.hass=hass();}
  card._force();await frame();
  const detached={ops:ops.length,io:card._io,sky:card._skyTick,orphans:document.getAnimations().filter(a=>a.effect?.target?.getRootNode?.()===root).length};
  document.body.append(card);card.hass=hass();await frame();const reconnected={io:!!card._io,tile:stats.textContent.includes('73')};card.remove();
  return {isolated,animations:before.length,muts,kept,relevant,stopped,restarted,detached,reconnected};
 });
 assert.equal(continuity.isolated,true,'Each card owns its Charging Costs, Charge Prompt and Refuelling components');
 assert(continuity.animations>0,'Charging starts the Energy tile animation');
 assert.equal(continuity.muts,0,'Unrelated HA updates write nothing to the card DOM');
 assert.equal(continuity.kept,true,'Unrelated HA updates keep the running animation objects');
 assert.deepEqual(continuity.relevant,{stats:true,dz:true,phaseKept:true},'A battery update repaints the tile and the Ultra layer and keeps the animation phase');
 assert.equal(continuity.stopped,true,'Charging stop ends the tile effect');assert.equal(continuity.restarted,true,'Charging restart animates again');
 assert.deepEqual(continuity.detached,{ops:0,io:null,sky:0,orphans:0},'A detached card sends no requests and keeps no observers, timers or animations');
 assert.deepEqual(continuity.reconnected,{io:true,tile:true},'Reconnect shows the latest values');
 /* Narrow phone, charging: the ring leaves both ranges readable */
 const clear=await page.evaluate(async()=>{
  const base=window.testHass,out={};for(const width of [320,390]){const states=structuredClone(base.states);for(const [id,v] of [['sensor.s05_battery_level','54'],['sensor.s05_fuel_level','38'],['sensor.s05_remaining_range','65'],['sensor.s05_fuel_range','358'],['sensor.s05_ac_charge_current','12'],['binary_sensor.s05_charging','on']])states[id]={...(states[id]||{entity_id:id,attributes:{}}),state:v};
   const card=window.__DEEPAL_COMPANION_UI.preview({...base,states},{vehicle_id:'car',view_id:'mobile'},{prefix:'s05',energy_ui:'ring'});card._previewMode='live';card.style.width=width+'px';document.body.append(card);card._force();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   const t=card.shadowRoot.querySelector('.t2.batt'),g=t.querySelector('.gauge').getBoundingClientRect(),x=g.left+g.width/2,y=g.top+g.height/2;
   out[width]=Math.round(Math.min(...[...t.querySelectorAll('.lg > span')].map(n=>{const r=document.createRange();r.selectNodeContents(n);const b=r.getBoundingClientRect();return Math.hypot(Math.max(b.left-x,0,x-b.right),Math.max(b.top-y,0,y-b.bottom))-g.width*.4825;}))*10)/10;card.remove();}
  return out;
 });
 assert(clear[320]>=-1&&clear[390]>=-1,'while charging the ring does not cover the ranges: '+JSON.stringify(clear));
 /* Ring, half gauge and liquid: the target mark is on the half gauge too, and a missing or empty value draws no coloured dot */
 const looks=await page.evaluate(async()=>{
  const out={},base=window.testHass;
  for(const ui of ['ring','gauge','liquid'])for(const [name,bat,fuel,target] of [['known','60','40',80],['full','60','40',100],['unknown','unavailable','unavailable',80],['empty','0','0',80]]){
   const states=structuredClone(base.states);for(const [id,v] of [['sensor.s05_battery_level',bat],['sensor.s05_fuel_level',fuel],...(fuel==='unavailable'?[['sensor.s05_fuel_range',fuel]]:[]),['sensor.s05_ac_charge_current','12'],['binary_sensor.s05_charging','on']])states[id]={...(states[id]||{entity_id:id,attributes:{}}),state:v};
   const card=window.__DEEPAL_COMPANION_UI.preview({...base,states},{vehicle_id:'car',view_id:'mobile'},{prefix:'s05',energy_ui:ui,charge_target:target});card._previewMode='live';card.style.width='390px';document.body.append(card);card._force();
   const t=card.shadowRoot.querySelector('.t2.batt'),gf=t.querySelector('.gf');out[ui+' '+name]=[t.querySelectorAll('.gauge .ev, .hg .ev').length,t.querySelectorAll('.gauge .fu, .hg .fu, .lq-fu').length,t.querySelectorAll('.gauge line.tg, .hg line.tg').length,!!gf.querySelector('i > svg')&&getComputedStyle(gf).color===getComputedStyle(t.querySelector('.c')).color].join();card.remove();
  }
  return out;
 });
 assert.deepEqual(looks,{'ring known':'1,1,1,true','ring full':'1,1,0,true','ring unknown':'0,0,0,true','ring empty':'0,0,1,true','gauge known':'1,1,1,true','gauge full':'1,1,0,true','gauge unknown':'0,0,0,true','gauge empty':'0,0,1,true','liquid known':'0,1,0,true','liquid full':'0,1,0,true','liquid unknown':'0,0,0,true','liquid empty':'0,0,0,true'},'arcs, petrol arcs, target marks and a petrol share in the text colour: '+JSON.stringify(looks));
 /* Two rings: bars lit, bars on the way, limit mark (L live, S saved), petrol arc, petrol in its low colour, texts, spoken name */
 const rings=await page.evaluate(async()=>{
  const out={},base=window.testHass;
  for(const [name,bat,fuel,charging,target,o] of [['idle',50,40,0,0],['one percent',1,1,0,0],['five, low',5,6,0,0],['empty',0,0,0,0],['full',100,100,0,80],['unknown','unavailable','unavailable',1,80],['charging',54,38,1,0],['saved limit',54,38,1,80],['live limit',54,38,1,80,{live:true}],['limit reached',85,38,1,80],['limit 100',54,38,1,100],['last percent',99,38,1,0],['complete',100,38,1,80],['one point left',54,38,1,55],['EV',72,null,1,90,{live:true}],['miles',54,38,0,0,{unit:'mi',format:'decimal_comma'}],['points',54,38,0,0,{format:'comma_decimal'}]]){
   const states=structuredClone(base.states),put=(id,v,extra)=>{states[id]={...(states[id]||{entity_id:id,attributes:{}}),state:String(v),attributes:{...(states[id]||{}).attributes,...extra}};},km=o?.unit?{unit_of_measurement:o.unit}:{};
   put('sensor.s05_total_odometer',2811,km);put('sensor.s05_battery_level',bat);put('sensor.s05_remaining_range',bat==='unavailable'?bat:65,km);put('binary_sensor.s05_charging',charging?'on':'off');put('sensor.s05_ac_charge_current',charging?12:0);put('sensor.s05_remaining_charge_time_h_mm','01:20');
   if(fuel===null){delete states['sensor.s05_fuel_level'];delete states['sensor.s05_fuel_range'];}else{put('sensor.s05_fuel_level',fuel);put('sensor.s05_fuel_range',fuel==='unavailable'?fuel:1042,km);}
   const card=window.__DEEPAL_COMPANION_UI.preview({...base,states,locale:{...base.locale,number_format:o?.format||'comma_decimal'}},{vehicle_id:'car',view_id:'mobile'},{prefix:'s05',energy_ui:'rings',charge_target:target,...(fuel===null?{powertrain:'ev'}:{})});
   card._previewMode='live';if(o?.live)card._charging().clCurrent=()=>({mode:'live',phase:'charging',target});card.style.width='390px';document.body.append(card);card._force();
   const t=card.shadowRoot.querySelector('.t2.batt'),n=q=>t.querySelectorAll(q).length,mark=t.querySelector('.dk-mark');
   out[name]=[n('.er-g'),n('.dk-s.on'),n('.dk-s.go'),mark?(mark.closest('.off')?'S':'L')+Math.round(Number(/rotate\(([\d.]+)/.exec(mark.getAttribute('transform'))[1])/3.6):'-',t.querySelector('.er-v')?.getAttribute('stroke-dasharray')||'-',t.querySelector('.er').dataset.low||'-',[...t.querySelectorAll('.er-g > b, .er-n')].map(x=>x.textContent).join(' ')].join('|');
   if(['live limit','EV','miles'].includes(name))out[name+' name']=t.getAttribute('aria-label');card.remove();
  }
  return out;
 });
 assert.deepEqual(rings,{
  idle:'2|12|0|-|38.0 100|0|50% 65km 40% 1,042km','one percent':'2|1|0|-|0.1 100|1|1% 65km 1% 1,042km','five, low':'2|1|0|-|4.0 100|1|5% 65km 6% 1,042km',empty:'2|0|0|-|-|1|0% 65km 0% 1,042km',full:'2|24|0|S80|100.0 100|0|100% 65km 100% 1,042km',unknown:'2|0|0|-|-|1|--% --km --% --km',
  charging:'2|13|11|-|36.0 100|0|54% 65km 38% 1,042km','saved limit':'2|13|6|S80|36.0 100|0|54% 65km 38% 1,042km','live limit':'2|13|6|L80|36.0 100|0|54% 65km 38% 1,042km','limit reached':'2|20|4|S80|36.0 100|0|85% 65km 38% 1,042km','limit 100':'2|13|11|-|36.0 100|0|54% 65km 38% 1,042km','last percent':'2|23|1|-|36.0 100|0|99% 65km 38% 1,042km',complete:'2|24|0|S80|36.0 100|0|100% 65km 38% 1,042km','one point left':'2|13|1|S55|36.0 100|0|54% 65km 38% 1,042km',
  EV:'1|17|5|L90|-|-|65km 72%',miles:'2|13|0|-|36.0 100|0|54% 65mi 38% 1.042mi',points:'2|13|0|-|36.0 100|0|54% 65km 38% 1,042km',
  'live limit name':'Charging now · Battery 54%, 65 km · Petrol 38%, 1,042 km','EV name':'Charging now · Battery 72%, 65 km','miles name':'Battery 54%, 65 mi · Petrol 38%, 1.042 mi'},'two rings by state: '+JSON.stringify(rings,null,1));
 try{
  await panel.evaluate(async p=>{await p.select('car','mobile');});
  await require('./cc_nav.cjs').studio(page); /* a profile switch rebuilds the application: reopen the Studio */
  /* charging at 68 %, 01:20 left: 80 min for 32 points, so 80 % is 80 × 12 / 32 = 30 min away */
  await setMode('ac');await setTarget(80);
  let text=await chargeText();
  assert.match(text,/Target/,'The charge block shows a Target item');
  const expected=await page.evaluate(()=>{const f=window.__DEEPAL_COMPANION_UI.format(window.testHass),n=Date.now();return [n+30*60000,n+31*60000,n+29*60000].map(t=>f.hm(t));});
  assert(expected.some(t=>text.includes('80%') && text.includes('≈'+t)),'The estimate for 80 % should be about 30 minutes away in the HA time format, got: '+text.replace(/\s+/g,' '));
  assert.equal(await ringTicks(),1,'The battery ring shows one target tick');
  assert.equal(await page.evaluate(()=>window.views.mobile.charge_target),80,'The target is saved with the display profile');

  /* the Energy tile rolls through Charging now, time left and the target */
  const rolls=await preview.locator('.rl3 b').allTextContents();
  assert.equal(rolls.length,4,'Three lines plus a repeat of the first for a seamless loop, got '+JSON.stringify(rolls));
  assert.equal(rolls[0],'Charging now');assert.match(rolls[1],/^80% in 0h (29|30|31)m$/,'The time left runs to the target, like the clock time beside it');assert.match(text,/Until 80%/,'and the charge block names the level its time runs to');assert(expected.some(t=>rolls[2]==='80% at ~'+t),'The tile target line uses the same HA-formatted estimate, got: '+rolls[2]);assert.equal(rolls[3],rolls[0]);
  assert.equal(await preview.locator('.rl3').evaluate(e=>getComputedStyle(e).animationName),'ds-roll4');

  /* not charging: the goal stays, without an estimate */
  await setMode('plugged');text=await chargeText();
  assert.match(text,/80%/);assert.doesNotMatch(text,/≈/,'No estimate while the car is not charging');
  assert.equal(await ringTicks(),1);

  /* already at or above the goal */
  await setMode('complete');text=await chargeText();
  assert.match(text,/Reached/,'A battery at 100 % shows the goal as reached');

  /* off is not shown; a legacy stored value (45, 77, 97) is shown because the backend still enforces it */
  await setMode('ac');
  await setTarget(0);text=await chargeText();
  assert.doesNotMatch(text,/Target/,'Target 0 must not show a chip');assert.match(text,/1h 20m/);assert.match(text,/Remaining/,'without a target the time runs to full');
  assert.equal(await ringTicks(),0,'Target 0 must not show a ring tick');
  await preview.evaluate(card=>{card._c={...card._c,charge_target:45};card._force();});
  await new Promise(r=>setTimeout(r,80));text=await chargeText();
  assert.match(text,/Target/,'A legacy stored target 45 still shows its target item');
  assert.equal(await ringTicks(),1,'A legacy stored target 45 still shows its ring tick');
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetValue(45)),45,'45 stays a working legacy target');
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetValue(97)),97,'97 stays a working target');
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetLegacy(45)),true);
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetLegacy(91)),true,'91 is not a value a new save accepts');
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetLegacy(97)),false,'97 is a fine-step target now');
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetLegacy(80)),false);
  assert.equal(await page.evaluate(()=>window.__DEEPAL_COMPANION_UI.chargeTargetValue(100)),100,'100 is a valid full target');
  /* the top of the range: 5 % steps up to 95, then 1 % steps, in the slider and in the steppers */
  const steps=await page.evaluate(()=>{const u=window.__DEEPAL_COMPANION_UI;return [u.chargeTargetStep(90,1),u.chargeTargetStep(95,1),u.chargeTargetStep(96,-1),u.chargeTargetStep(99,1),u.chargeTargetStep(50,-1),u.chargeTargetSnap(94),u.chargeTargetSnap(97)];});
  assert.deepEqual(steps,[95,96,95,100,0,95,97],'the target steps by 5 up to 95 and by 1 from there');

  /* the two ring designs are chosen, saved with the profile and drawn by the same preview card; the older designs stay in the lists */
  const widget=panel.locator('deepal-companion-settings');
  for(const [tab,key,value,all,tile] of [['charge','energy_ui','rings','ring,gauge,liquid,rings','.t2.batt[data-eui=rings]'],['controls','climate_ui','dial','steps,circle,dial','.t2.dial']]){
   await widget.locator('[data-tab="'+tab+'"]').click();const choices=widget.locator('[data-sset^="'+key+'|"]');await choices.first().waitFor();
   assert.equal((await choices.evaluateAll(l=>l.map(b=>b.dataset.sset.split('|')[1]))).join(),all);assert.equal(await choices.locator('.pvp > .pt').count(),all.split(',').length,'every choice has a small picture');
   await widget.locator('[data-sset="'+key+'|'+value+'"]').click();await page.waitForFunction(([k,v])=>window.views.mobile[k]===v,[key,value]);
   await preview.locator(tile).waitFor({state:'attached'});assert.equal(await widget.locator('[data-sset="'+key+'|'+value+'"]').getAttribute('aria-pressed'),'true');
  }
  await panel.evaluate(p=>p.patch({climate_ui:'circle',energy_ui:'ring'}));await preview.locator('.t2.tempc').waitFor({state:'attached'});
  /* reaching the goal while charging shows no toast: the Energy tile text and the charging notification carry it */
  await setMode('plugged');await setTarget(80);
  await setTarget(60);
  await setMode('ac');
  await new Promise(r=>setTimeout(r,400));
  assert.equal(await preview.locator('text=/Battery reached your/').count(),0,'No toast on reaching the goal');
 }finally{
  await page.evaluate(value=>{window.views=value.views;if(value.selection===null)localStorage.removeItem('deepal-companion-selection:admin');else localStorage.setItem('deepal-companion-selection:admin',value.selection);},snapshot);
  await setMode('live').catch(()=>{});
 }
 console.log('PASS: charging target shows a chip with an estimate while charging, a ring tick, a reached state, keeps a legacy value visible, saves with the profile and shows no toast when reached.');
};
