const assert=require('assert');
/* Live charging cost on the card: the cost chip in the charging block, the selector strip that fades away once a location is saved,
   the slim bar inside the curve, receipts that survive a location change, read-only for non-admins, demo-only preview, removal when the charge stops. */
module.exports=async page=>{
  await page.setViewportSize({width:1440,height:1050});
  await page.evaluate(()=>document.querySelector('#cards').style.display='grid');
  const card=page.locator('#mobile'),block=card.locator('.charge-cost-live'),chip=card.locator('.charge [data-cc-chip-amount]');
  const writes=()=>page.evaluate(()=>window.calls.filter(m=>['costs_set','charge_profile_assign'].includes(m.op)).length);
  const push=()=>page.evaluate(()=>{document.getElementById('mobile').hass=window.testHass;});
  const setCharging=(on,pct)=>page.evaluate(([on,pct])=>{
    const now=new Date().toISOString(),states=window.testHass.states,put=(id,value)=>{states[id]={...states[id],state:String(value),last_changed:now,last_updated:now};};
    put('sensor.s05_ac_charge_current',on?16:0);put('sensor.s05_charge_current',on?16:0);put('binary_sensor.s05_charging',on?'on':'off');put('binary_sensor.s05_charger_plugged',on?'on':'off');
    if(pct!=null)put('sensor.s05_battery_level',pct);
    if(!on){const m=document.getElementById('mobile');if(m._chargeCost)m._chargeCost.seen=0;}
    document.getElementById('mobile').hass=window.testHass;
  },[on,pct]);
  const choose=async value=>{await block.locator('select').evaluate((select,v)=>select._compPicker.dispatchEvent(new CustomEvent('value-changed',{detail:{value:v},bubbles:true})),value);};
  const chipText=async()=>(await chip.textContent()).trim();
  const key=()=>page.evaluate(()=>String(Math.round(window.pageRows[0].s/1000)));
  const original=await page.evaluate(()=>({hidden:window.views.mobile.hidden,selector:window.views.mobile.charge_cost_selector,battery:window.testHass.states['sensor.s05_battery_level'].state}));
  try{
    await page.evaluate(()=>{
      window.views.mobile.hidden=['curve'];delete window.views.mobile.charge_cost_selector;window.costs.sessions={};
      const s=Date.now()-36e5;window.pageRows=[{id:'live-1',s,e:Date.now(),live:true,from:50,to:70,kwh:3.7,capacity:18.4,dc:false,pricing:{energy:null,cost:null,estimated:true},assignment:null}];
      window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));
    });
    /* 1. charging with an unassigned live session: Not priced in the chip, selector strip for an admin, 44 px controls */
    await setCharging(true,70);
    await block.waitFor();
    assert.equal(await chip.count(),1,'The charging block carries the cost chip');
    assert.equal(await chipText(),'Not priced');
    assert.equal(await block.locator('[data-cc-amount]').getAttribute('aria-live'),'polite');
    assert.equal(await block.locator('select').count(),1,'An admin sees the selector');
    assert.equal(await block.locator('[data-cc=save]').isDisabled(),true,'Save waits for a choice');
    assert.equal(await block.locator('[data-cc=save]').textContent().then(t=>t.trim()),'','Icon-only button');
    assert.equal(await card.locator('.charge-assignment-prompt').count(),0,'Never next to the end-of-charge prompt');
    assert((await block.locator('[data-cc=save]').evaluate(b=>Math.round(b.getBoundingClientRect().height)))>=44,'Buttons are at least 44 px high');
    assert((await block.locator('deepal-companion-choice').evaluate(p=>Math.round(p.getBoundingClientRect().height)))>=44,'The picker is at least 44 px high');
    assert((await card.locator('.charge .cg-stat').count())>=2,'The charging block shows its figures');

    /* 2. assign: the fast path writes a session record, the strip fades away and the chip shows the estimate */
    const before=await writes();
    await choose('home');await block.locator('[data-cc=save]').click();
    await block.waitFor({state:'detached'});
    assert.equal(await writes(),before+1);
    assert.equal(await page.evaluate(()=>window.calls.filter(m=>m.op==='charge_profile_assign').at(-1).data.profile_id),'home');
    assert.equal(await page.evaluate(k=>window.costs.sessions[k].profile.id,await key()),'home');
    await page.waitForFunction(()=>document.querySelector('#mobile').shadowRoot.querySelector('.charge [data-cc-chip-amount]')?.textContent.includes('≈'));
    /* energy × tariff: (70-50)% of 18.4 kWh ÷ 0.9 = 4.09 kWh at the Home price (earlier tests may have changed it, so it is read from the fixture) */
    const homePrice=await page.evaluate(()=>window.costs.profiles.find(p=>p.id==='home').price);
    assert.equal(await chipText(),'≈ €'+(20*18.4/100/.9*homePrice).toFixed(2));
    assert((await card.locator('.charge .cg-chip small').textContent()).includes('Home'));
    assert.equal(await card.locator('.charge-assignment-prompt').count(),0);

    /* 2b. readings: only what differs changes. The same elements stay, a press that started before a reading still counts, and no value stays old. */
    const live=await page.evaluate(async()=>{
      const card=document.getElementById('mobile'),root=card.shadowRoot,states=window.testHass.states,out={};
      const read=(values)=>{const now=new Date().toISOString();for(const [id,v] of Object.entries(values))states[id]={...states[id],state:String(v),last_changed:now,last_updated:now};card.hass={...window.testHass};};
      const amp=(v)=>({'sensor.s05_ac_charge_current':v,'sensor.s05_charge_current':v}),shown=()=>root.querySelector('.charge .cg-stat b').textContent,frame=()=>new Promise(r=>requestAnimationFrame(()=>r()));
      const chip=root.querySelector('.charge [data-cc-chip]'),stat=root.querySelector('.charge .cg-stat b');
      let writes=0;const watch=new MutationObserver(list=>{writes+=list.length;});watch.observe(card._el.charge,{subtree:true,childList:true,characterData:true,attributes:true});
      read(amp(13));out.first=shown();read(amp(14));out.second=shown();
      read(amp(13));read(amp(14));read(amp(13));out.back=shown();await frame();out.backLater=shown();
      await frame();writes=0;read(amp(13));card._force();card._force();await frame();out.quiet=writes;
      out.same=chip===root.querySelector('.charge [data-cc-chip]')&&stat===root.querySelector('.charge .cg-stat b');watch.disconnect();
      card._built=false;card._force();await frame();read(amp(9));out.rebuilt=shown();out.chip=root.querySelector('.charge [data-cc-chip-amount]')?.textContent||'';out.stats=root.querySelectorAll('.charge .cg-stat').length;
      /* both sensors silent: the block stays as it was for a minute and then leaves; an "off" is an answer and hides it at once */
      const plug=(a,b)=>read({'binary_sensor.s05_charging':a,'binary_sensor.s05_charger_plugged':b}),gone=()=>card._el.charge.hidden;
      const h=card._el.charge.offsetHeight;plug('unavailable','unavailable');out.held=[gone(),card._el.charge.offsetHeight-h,shown()];
      card._chargeSeen=Date.now()-61000;card._force();out.after=gone();plug('on','on');out.again=gone();plug('off','off');out.off=gone();plug('unavailable','unavailable');out.offThenSilent=gone();
      read({...amp(16),'binary_sensor.s05_charging':'on','binary_sensor.s05_charger_plugged':'on'});return out;
    });
    assert(/^13(\.0)? A$/.test(live.first)&&/^14 A$/.test(live.second),'every reading shows '+JSON.stringify(live));assert.equal(live.back,live.first,'13, 14, 13 at once ends on the last reading');assert.equal(live.backLater,live.first);
    assert.equal(live.same,true,'a reading keeps the figures and the cost button in place');assert.equal(live.quiet,0,'the same reading writes nothing');
    assert(/^9(\.0)? A$/.test(live.rebuilt)&&live.chip&&live.stats>=2,'after the card is built again every figure is there '+JSON.stringify(live));
    assert.deepEqual([live.held[0],live.held[1],live.after,live.again,live.off,live.offThenSilent],[false,0,true,false,true,true],'a lost signal keeps the block for a minute, an answer does not '+JSON.stringify(live));
    /* the click on Save may have scrolled the page (Playwright does, when the strip is still opening): bring the button back into view, as a person would */
    await card.locator('.charge [data-cc-chip]').scrollIntoViewIfNeeded();
    const press=await card.locator('.charge [data-cc-chip]').boundingBox();
    await page.mouse.move(press.x+press.width/2,press.y+press.height/2);await page.mouse.down();await setCharging(true,70);
    await page.evaluate(()=>{const s=window.testHass.states,id='sensor.s05_ac_charge_current';s[id]={...s[id],state:'14.2',last_updated:new Date().toISOString()};document.getElementById('mobile').hass={...window.testHass};});await page.mouse.up();
    await block.waitFor({timeout:3000});
    /* it closes again in one movement, together with the gap above it: right before it goes the card already has its final height (a border thinner than 1 px is still drawn as 1) */
    await page.waitForTimeout(400);
    const steps=await page.evaluate(async()=>{const card=document.getElementById('mobile'),box=card._el.card,open=box.offsetHeight;card.shadowRoot.querySelector('.charge [data-cc-chip]').click();
      const run=card.shadowRoot.querySelector('.charge-cost-live')._glide,at=(t)=>{run.pause();run.currentTime=t;return box.offsetHeight;},half=at(140),end=at(279.9);run.finish();await new Promise(r=>setTimeout(r,80));
      return {open,half,end,final:box.offsetHeight,strip:!!card.shadowRoot.querySelector('.charge-cost-live')};});
    assert(!steps.strip&&steps.open-steps.final>30&&steps.half<steps.open&&steps.half>steps.final&&Math.abs(steps.end-steps.final)<=2,'the strip closes smoothly '+JSON.stringify(steps));

    /* 3. a typed receipt survives a location change made from the chip */
    await page.evaluate(async k=>{const profile=structuredClone(window.costs.profiles.find(p=>p.id==='home'));window.costs.sessions[k]={start:window.pageRows[0].s,capacity:18.4,profile,energy:5,total:3.2};},await key());
    await setCharging(true,71);
    await page.waitForFunction(()=>document.querySelector('#mobile').shadowRoot.querySelector('.charge [data-cc-chip-amount]')?.textContent.trim()==='€3.20');
    await card.locator('.charge [data-cc-chip]').click();
    await block.waitFor();
    assert.equal(await block.locator('select').evaluate(s=>s.value),'home','The selector starts on the current location');
    await choose('ionity');await block.locator('[data-cc=save]').click();
    await block.waitFor({state:'detached'});
    await page.waitForFunction(()=>document.querySelector('#mobile').shadowRoot.querySelector('.charge .cg-chip small')?.textContent.startsWith('Ionity'));
    const k=await key();
    const receipt=await page.evaluate(k=>structuredClone(window.costs.sessions[k]),k);
    assert.equal(receipt.profile.id,'ionity');assert.equal(receipt.energy,5);assert.equal(receipt.total,3.2);
    const call=await page.evaluate(()=>window.calls.filter(m=>m.op==='costs_set').at(-1).data);
    assert.equal(call.expected_changes.sessions[k].profile.id,'home','The record that was read is sent as the expected value');
    assert.equal(await chipText(),'€3.20');

    /* 4. a receipt changed elsewhere: the usual wording, nothing is retried */
    await page.evaluate(()=>{window.costsConflict=true;});
    const conflictWrites=await writes();
    await card.locator('.charge [data-cc-chip]').click();await block.waitFor();await choose('work');await block.locator('[data-cc=save]').click();
    await card.locator('text=changed elsewhere').first().waitFor();
    assert.equal(await writes(),conflictWrites+1,'No blind retry');
    assert.equal(await page.evaluate(k=>window.costs.sessions[k].profile.id,k),'ionity');
    await page.evaluate(()=>{window.costsConflict=false;});
    await block.waitFor({state:'detached'});

    /* 5. a non-admin only reads */
    await page.evaluate(()=>{window.testHass.user={...window.testHass.user,is_admin:false};});
    await push();
    await page.waitForFunction(()=>!document.querySelector('#mobile').shadowRoot.querySelector('.charge [data-cc-chip]'));
    const readOnly=await writes();
    assert.equal(await block.count(),0,'No selector for a non-admin');
    assert.equal(await card.locator('.charge button[data-cc-chip]').count(),0,'The chip is read-only');
    assert.equal(await chipText(),'€3.20');
    assert.equal(await writes(),readOnly);
    await page.evaluate(()=>{window.testHass.user={...window.testHass.user,is_admin:true};});
    await push();

    /* 6. the selector switch: off keeps the strip away until the chip is tapped */
    await page.evaluate(k=>{window.costs.sessions={};window.views.mobile.charge_cost_selector=false;window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));},k);
    await setCharging(true,72);
    await page.waitForFunction(()=>document.querySelector('#mobile').shadowRoot.querySelector('.charge [data-cc-chip-amount]')?.textContent.trim()==='Not priced');
    assert.equal(await block.count(),0,'With the switch off the selector stays hidden');
    await card.locator('.charge [data-cc-chip]').click();await block.waitFor();
    assert.equal(await block.locator('select').count(),1,'Tapping the chip opens the selector');
    await card.locator('.charge [data-cc-chip]').click();await block.waitFor({state:'detached'});
    await page.evaluate(()=>{delete window.views.mobile.charge_cost_selector;window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));});

    /* 7. with the curve on, the cost is one slim bar at the foot of the curve, with icon-only buttons */
    await page.evaluate(()=>{window.costs.sessions[String(Math.round(window.pageRows[0].s/1000))]={start:window.pageRows[0].s,capacity:18.4,profile:structuredClone(window.costs.profiles[0]),energy:null,total:null};window.views.mobile.hidden=(window.views.mobile.hidden||[]).filter(x=>x!=='curve');window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));});
    await setCharging(true,73);
    const inCurve=card.locator('.charging-curve-block [data-curve-cost] .charge-cost-live');await inCurve.waitFor();
    assert.equal(await card.locator('.charge-cost-live').count(),1,'One cost bar');
    const sub=(await inCurve.locator('[data-cc-sub]').textContent()).trim();
    assert(sub.startsWith('Home')&&sub.includes(homePrice+' €/kWh')&&sub.includes('kWh'),'Location, tariff and energy, got '+sub);
    const row=inCurve.locator('button[data-cc=change]');
    assert.equal(await inCurve.locator('button').count(),1,'The whole row is the only button');
    assert.equal(await row.locator('[data-cc-amount],[data-cc-sub]').count(),2,'The amount and details sit inside it');
    assert((await row.evaluate(b=>Math.round(b.getBoundingClientRect().height)))<44,'The row is shorter than the old button row');
    await row.focus();await page.keyboard.press('Enter');
    assert.equal(await inCurve.locator('select').count(),1,'Enter on the row opens the selector');
    await inCurve.locator('[data-cc=cancel]').click();await row.waitFor();
    assert.equal(await card.locator('.charging-curve-block .curve-note').count(),0,'The live curve carries no long note');
    const curveHeight=await card.locator('.charging-curve-block .curve-chart').evaluate(n=>Math.round(n.getBoundingClientRect().height/n.getBoundingClientRect().width*560));
    assert(curveHeight<=230,'The live curve is short, got '+curveHeight);
    await page.evaluate(()=>{window.views.mobile.hidden=[...(window.views.mobile.hidden||[]),'curve'];window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));});
    await card.locator('.charging-curve-block').waitFor({state:'detached'});

    /* 8. the charge stops: the strip and the chip go away; no vehicle command is ever sent */
    await page.evaluate(()=>{window.costs.sessions={};});
    await setCharging(false,70);
    await block.waitFor({state:'detached'});
    assert.equal(await card.locator('[data-cc-chip-amount]').count(),0);
    assert.equal(await page.evaluate(()=>window.serviceCalls.length),0,'No vehicle command is ever sent');

    /* 9. the preview shows demo values and never writes */
    const panel=page.locator('deepal-companion-panel');
    await panel.evaluate(async p=>{await p.select('car','mobile');});
    await require('./cc_nav.cjs').studio(page);
    const preview=panel.locator('.studio-preview deepal-companion-card');
    await panel.locator('[data-studio="mode"]').selectOption('ac');
    const demo=preview.locator('.charge-cost-live');await demo.waitFor();
    assert.equal((await demo.locator('[data-cc-amount]').textContent()).trim(),'Not priced');
    await panel.evaluate(p=>{p.previewClicks=true;window.__DEEPAL_COMPANION_UI.applyPreview(p.preview,p._hass,p.previewMode||'ac',true);});
    const previewWrites=await writes(),previewFetches=await page.evaluate(()=>window.calls.filter(m=>m.op==='sessions_page').length);
    await demo.locator('select').evaluate(select=>select._compPicker.dispatchEvent(new CustomEvent('value-changed',{detail:{value:'home'},bubbles:true})));
    await demo.locator('[data-cc=save]').click();
    await preview.locator('.charge [data-cc-chip-amount]').filter({hasText:'≈'}).first().waitFor({timeout:30000});
    assert.equal(await writes(),previewWrites,'The preview never saves');
    assert.equal(await page.evaluate(()=>window.calls.filter(m=>m.op==='sessions_page').length),previewFetches,'The preview never asks the backend for a session');
    await preview.locator('text=No costs were saved').first().waitFor();

    /* 10. Status is its own tile right after the Vehicle image tile: no number, arrows or handle, and it moves with the image */
    await panel.evaluate(async p=>{await p.select('car','mobile');});
    /* a profile switch rebuilds the panel and closes the Studio, so reopen it before asking for the layout tab */
    if(!await page.evaluate(()=>!!document.querySelector('deepal-companion-panel').settings))await require('./cc_nav.cjs').studio(page);
    await panel.evaluate(async p=>{p.settings.tab='layout';p.settings._render();});
    const settings=panel.locator('deepal-companion-settings'),status=settings.locator('.row.status-tile');
    await status.waitFor();
    assert.equal(await status.count(),1,'Status has one tile');
    assert.equal(await status.locator('[data-mv],.grip,.pos').count(),0,'Status has no arrows, handle or number');
    const order=()=>panel.evaluate(p=>p.settings._cfg.order.slice());
    const saved=await order();assert.equal(saved.filter(x=>x==='status').length,1);
    assert.equal(await settings.locator('.row[data-id=hero] + .row.status-tile').count(),1,'Status sits right after the Vehicle image');
    await settings.locator('[data-mv="sec|hero|1"]').dispatchEvent('click');await panel.evaluate(p=>p.queue);
    let list=await order();assert.equal(list.indexOf('hero'),1,'The Vehicle image moved down');assert.equal(list.indexOf('status'),2,'Status moved with the image');
    await settings.locator('[data-mv="sec|hero|-1"]').dispatchEvent('click');await panel.evaluate(p=>p.queue);
    list=await order();assert.equal(list.indexOf('status'),list.indexOf('hero')+1,'Status is still after the image');
  }finally{
    await page.evaluate(o=>{delete window.views.mobile.order;
      delete window.pageRows;window.costs.sessions={};window.costsConflict=false;window.testHass.user={...window.testHass.user,is_admin:true};
      for(const [key,value] of [['hidden',o.hidden],['charge_cost_selector',o.selector]]){if(value===undefined)delete window.views.mobile[key];else window.views.mobile[key]=value;}
      const states=window.testHass.states,now=new Date().toISOString();
      for(const [id,value] of [['sensor.s05_ac_charge_current',0],['sensor.s05_charge_current',0],['binary_sensor.s05_charging','off'],['binary_sensor.s05_charger_plugged','off'],['sensor.s05_battery_level',o.battery]])if(states[id])states[id]={...states[id],state:String(value),last_changed:now,last_updated:now};
      const mobile=document.getElementById('mobile');if(mobile){if(mobile._chargeCost)mobile._chargeCost.seen=0;mobile.hass=window.testHass;}
      document.querySelector('#cards').style.display='none';scrollTo(0,0);
      window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));
    },original);
    await page.locator('deepal-companion-panel').evaluate(async p=>{p.previewMode='live';p.previewClicks=false;await p.mount();}).catch(()=>{});
  }
  console.log('PASS: live charging cost chip and selector strip (fades after saving), selector switch, slim bar in the curve, receipt-safe location change, conflict handling, read-only for non-admins, demo-only preview, removal when the charge stops and Status pinned to the vehicle image.');
};
