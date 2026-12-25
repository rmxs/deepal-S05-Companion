const assert=require('assert');
/* Maintenance reminders in the Maintenance workspace (Setup): days and kilometres ahead, what to send, phones and the reminder
   switch. They load and save through maintenance_get / maintenance_patch (the backend validates and calculates), never through
   the alert save. Run with NOTIFY_MAINT_ONLY=1 through test_browser.cjs. Mocked backend only. */
module.exports=async page=>{
 const nav=require('./cc_nav.cjs'),pageErrors=[];const onError=error=>pageErrors.push(error.message);page.on('pageerror',onError);
 const before=await page.evaluate(()=>({mocks:window.pageMocks,saved:window.localNotifications}));
 await nav.deep(page);
 try{
  await page.evaluate(()=>{
   window.localNotifications={enabled:true,rules:[],ui:{}};window.maintenanceCalls=[];window.maintenanceFail=null;
   window.maintenanceStore={enabled:true,notify:{enabled:true,days:[30,10],km:[1000,500],due:true,overdue:true,complete:false,devices:[]}};
   const view=()=>({enabled:true,config:{notify:structuredClone(window.maintenanceStore.notify),initial:{},items:[]},devices:[{svc:'notify.replacement_phone',name:'Current iPhone'}],items:[],history:[],history_total:0,history_offset:0,vehicle:{name:'S05',powertrain:'phev'},today:'2026-12-06'});
   window.pageMocks={...(window.pageMocks||{}),maintenance_get:()=>{window.maintenanceCalls.push(['get']);return view();},
    maintenance_patch:data=>{window.maintenanceCalls.push(['patch',structuredClone(data)]);if(window.maintenanceFail)throw Error(window.maintenanceFail);window.maintenanceStore.notify={...window.maintenanceStore.notify,...structuredClone(data.notify)};return view();}};
  });
  await nav.open(page,'maintenance');
  await page.waitForFunction(()=>!!window.__dq('.mt [data-tab="setup"]'));
  await page.evaluate(()=>window.__dq('.mt [data-tab="setup"]').click());
  await page.waitForFunction(()=>!!window.__dq('[data-mt-reminders]'));
  const wrap=page.locator('[data-mt-reminders]');
  const patches=()=>page.evaluate(()=>window.maintenanceCalls.filter(c=>c[0]==='patch').map(c=>c[1]));
  const waitPatches=count=>page.waitForFunction(count=>window.maintenanceCalls.filter(c=>c[0]==='patch').length>=count,count);
  const chips=kind=>wrap.locator('[data-mt-list='+kind+'] .mtr-chip').allTextContents().then(rows=>rows.map(text=>text.trim()));
  const sets=()=>page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length),setsBefore=await sets();
  assert.equal(await wrap.locator('[data-mt-switch=enabled]').isChecked(),true,'The reminder switch shows the saved on state');
  assert.deepEqual(await chips('days'),['30 days','10 days']);assert.deepEqual(await chips('km'),['1,000 km','500 km'],'kilometres in the Home Assistant number format');
  assert.equal(await wrap.locator('[data-mt-switch=due]').isChecked(),true);assert.equal(await wrap.locator('[data-mt-switch=complete]').isChecked(),false);
  /* add and remove day and kilometre reminders: each change is saved at once, the backend answer is shown */
  await wrap.locator('[data-mt-new=days]').fill('14');await wrap.locator('[data-mt-add=days]').click();await waitPatches(1);
  assert.deepEqual((await patches())[0].notify.days,[30,14,10]);
  await wrap.locator('[data-mt-list=days] [data-mt-remove=days][data-value="10"]').click();await waitPatches(2);
  assert.deepEqual((await patches())[1].notify.days,[30,14]);assert.deepEqual(await chips('days'),['30 days','14 days']);
  await wrap.locator('[data-mt-new=km]').fill('2000');await wrap.locator('[data-mt-add=km]').click();await waitPatches(3);
  assert.deepEqual((await patches())[2].notify.km,[2000,1000,500]);
  /* a value the backend would refuse is stopped here with the same wording and nothing is sent */
  await wrap.locator('[data-mt-new=days]').fill('400');await wrap.locator('[data-mt-add=days]').click();
  assert.match(await page.evaluate(()=>window.__dq('.mt .err,.mt [role=alert]')?.textContent||''),/whole numbers/);assert.equal((await patches()).length,3);
  /* switches and the phone chips */
  await wrap.locator('[data-mt-switch=complete]').click();await waitPatches(4);assert.equal((await patches())[3].notify.complete,true);
  await wrap.locator('[data-mt-switch=due]').click();await waitPatches(5);assert.equal((await patches())[4].notify.due,false);
  const phone=wrap.locator('[data-mt-device="notify.replacement_phone"]');assert.equal(await phone.getAttribute('aria-pressed'),'false');
  await phone.click();await waitPatches(6);assert.deepEqual((await patches())[5].notify.devices,['notify.replacement_phone']);
  assert.equal(await phone.getAttribute('aria-pressed'),'true');
  /* a refused save shows the backend text and returns to the saved state */
  await page.evaluate(()=>{window.maintenanceFail='Enter whole numbers within the allowed range';});
  await wrap.locator('[data-mt-switch=overdue]').click();await waitPatches(7);
  await page.waitForFunction(()=>!!window.__dq('.mt .err,.mt [role=alert]'));
  assert.match(await page.evaluate(()=>window.__dq('.mt .err,.mt [role=alert]').textContent),/whole numbers/);
  await page.waitForFunction(()=>window.maintenanceCalls.at(-1)[0]==='get');assert.equal(await wrap.locator('[data-mt-switch=overdue]').isChecked(),true,'The page returns to what is saved');
  await page.evaluate(()=>{window.maintenanceFail=null;});
  /* the reminder switch turns every reminder off */
  await wrap.locator('[data-mt-switch=enabled]').click();await waitPatches(8);assert.equal((await patches())[7].notify.enabled,false);
  assert.equal(await sets(),setsBefore,'Maintenance reminders never use the alert save');
  assert.deepEqual(pageErrors,[],pageErrors.join('\n'));
 }finally{page.off('pageerror',onError);await page.evaluate(b=>{window.pageMocks=b.mocks;window.localNotifications=b.saved;},before);await nav.close(page).catch(()=>{});}
 console.log('PASS: maintenance reminders in the Maintenance workspace: add/remove day and kilometre reminders, switches, phones, refused change, reminder switch, no alert save.');
};
