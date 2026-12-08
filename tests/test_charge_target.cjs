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
 try{
  await panel.evaluate(async p=>{await p.select('car','mobile');});
  await require('./cc_nav.cjs').studio(page); /* a profile switch rebuilds the application: reopen the Studio */
  /* charging at 68 %, 01:20 left: 80 min for 32 points, so 80 % is 80 × 12 / 32 = 30 min away */
  await setMode('ac');await setTarget(80);
  let text=await chargeText();
  assert.match(text,/Target/,'The charge block shows a Target item');
  const expected=[Date.now()+30*60000,Date.now()+31*60000,Date.now()+29*60000].map(t=>hm(new Date(t)));
  assert(expected.some(t=>text.includes('80%') && text.includes('≈'+t)),'The estimate for 80 % should be about 30 minutes away, got: '+text.replace(/\s+/g,' '));
  assert.equal(await ringTicks(),1,'The battery ring shows one target tick');
  assert.equal(await page.evaluate(()=>window.views.mobile.charge_target),80,'The target is saved with the display profile');

  /* the Energy tile rolls through Charging now, time left and the target */
  const rolls=await preview.locator('.rl3 b').allTextContents();
  assert.equal(rolls.length,4,'Three lines plus a repeat of the first for a seamless loop, got '+JSON.stringify(rolls));
  assert.equal(rolls[0],'Charging now');assert.match(rolls[1],/left/);assert.match(rolls[2],/^80% at ~\d{2}:\d{2}$/);assert.equal(rolls[3],rolls[0]);
  assert.equal(await preview.locator('.rl3').evaluate(e=>getComputedStyle(e).animationName),'ds-roll4');

  /* not charging: the goal stays, without an estimate */
  await setMode('plugged');text=await chargeText();
  assert.match(text,/80%/);assert.doesNotMatch(text,/≈/,'No estimate while the car is not charging');
  assert.equal(await ringTicks(),1);

  /* already at or above the goal */
  await setMode('complete');text=await chargeText();
  assert.match(text,/Reached/,'A battery at 100 % shows the goal as reached');

  /* off, and values outside 50–100 are not shown */
  await setMode('ac');
  for(const off of [0,45]){
   await setTarget(off);text=await chargeText();
   assert.doesNotMatch(text,/Target/,'Target '+off+' must not show a chip');
   assert.equal(await ringTicks(),0,'Target '+off+' must not show a ring tick');
  }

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
 console.log('PASS: charging target shows a chip with an estimate while charging, a ring tick, a reached state, ignores values outside 50–100, saves with the profile and shows no toast when reached.');
};
