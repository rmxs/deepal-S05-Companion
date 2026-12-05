const assert=require('assert');
/* Maintenance reminders on the Notifications page: one set of reminders in the same look as the live notification pages.
   They load and save through maintenance_get / maintenance_patch (the backend validates and calculates), never through the
   alert save. Run with NOTIFY_MAINT_ONLY=1 through test_browser.cjs. */
module.exports=async page=>{
 const pageErrors=[];const onError=error=>pageErrors.push(error.message);page.on('pageerror',onError);
 const panel=page.locator('deepal-companion-panel');
 const before=await page.evaluate(()=>({mocks:window.pageMocks,saved:window.localNotifications}));
 try{
  await page.evaluate(()=>{
   window.localNotifications={enabled:true,rules:[],ui:{}};window.maintenanceCalls=[];window.maintenanceFail=null;
   window.maintenanceStore={enabled:true,notify:{enabled:true,days:[30,10],km:[1000,500],due:true,overdue:true,complete:false,devices:[]}};
   const view=()=>({enabled:window.maintenanceStore.enabled,config:{notify:structuredClone(window.maintenanceStore.notify)},devices:[{svc:'notify.replacement_phone',name:'Current iPhone'}]});
   window.pageMocks={...(window.pageMocks||{}),maintenance_get:()=>{window.maintenanceCalls.push(['get']);return view();},
    maintenance_patch:data=>{window.maintenanceCalls.push(['patch',structuredClone(data)]);if(window.maintenanceFail)throw Error(window.maintenanceFail);window.maintenanceStore.notify={...window.maintenanceStore.notify,...structuredClone(data.notify)};return view();}};
  });
  await panel.evaluate(p=>p.navigateMode('settings'));await panel.evaluate(p=>p.navigateMode('notifications'));
  const board=panel.locator('.supplied-notification-design');await board.waitFor();
  const patches=()=>page.evaluate(()=>window.maintenanceCalls.filter(c=>c[0]==='patch').map(c=>c[1]));
  const waitPatches=count=>page.waitForFunction(count=>window.maintenanceCalls.filter(c=>c[0]==='patch').length>=count,count);
  const sets=()=>page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length),setsBefore=await sets();
  /* the row sits in its own box on the overview, in the same style as the live rows, and opens its page */
  const row=board.locator('#view-overview [data-mt-open]').first();await row.waitFor();
  assert.equal(await board.locator('#view-overview [data-mt-toggle]').isChecked(),true,'The row shows the saved on state');
  assert.match(await board.locator('#view-overview .alert-row:has([data-mt-open]) p').first().textContent(),/Reminders for service dates and mileage/);
  const wrap=board.locator('[data-maintenance-page]');assert.equal(await wrap.isHidden(),true);
  await row.click();await wrap.waitFor({state:'visible'});assert.equal(await board.locator('#view-overview').isHidden(),true);
  assert.equal(await wrap.locator('.live-section').count(),4,'Days, kilometres, what to send and phones, built like the live pages');
  const chips=kind=>wrap.locator('[data-mt-list='+kind+'] .live-chip').allTextContents().then(rows=>rows.map(text=>text.trim()));
  assert.deepEqual(await chips('days'),['30 days','10 days']);assert.deepEqual(await chips('km'),['1000 km','500 km']);
  assert.equal(await wrap.locator('[data-live-switch=due]').isChecked(),true);assert.equal(await wrap.locator('[data-live-switch=complete]').isChecked(),false);
  /* add and remove day and kilometre reminders: each change is saved at once, the backend answer is shown */
  await wrap.locator('[data-mt-new=days]').fill('14');await wrap.locator('[data-mt-add=days]').click();await waitPatches(1);
  assert.deepEqual((await patches())[0].notify.days,[30,14,10]);
  await wrap.locator('[data-mt-list=days] [data-mt-remove=days][data-value="10"]').click();await waitPatches(2);
  assert.deepEqual((await patches())[1].notify.days,[30,14]);assert.deepEqual(await chips('days'),['30 days','14 days']);
  await wrap.locator('[data-mt-list=km]').locator('xpath=following-sibling::*[contains(@class,"live-steppers")]//button[last()]').click();
  assert.equal(await wrap.locator('[data-mt-new=km]').inputValue(),'350','The kilometre stepper moves in steps of 100');
  await wrap.locator('[data-mt-new=km]').fill('2000');await wrap.locator('[data-mt-add=km]').click();await waitPatches(3);
  assert.deepEqual((await patches())[2].notify.km,[2000,1000,500]);
  /* a value the backend would refuse is stopped here with the same wording and nothing is sent */
  await wrap.locator('[data-mt-new=days]').fill('400');await wrap.locator('[data-mt-add=days]').click();
  assert.match(await wrap.locator('.design-test-feedback').textContent(),/whole numbers/);assert.equal((await patches()).length,3);
  /* switches and the phone chips */
  await wrap.locator('.live-tile').filter({hasText:'When a service is recorded'}).click();await waitPatches(4);assert.equal((await patches())[3].notify.complete,true);
  await wrap.locator('.live-tile').filter({hasText:'When service is due'}).click();await waitPatches(5);assert.equal((await patches())[4].notify.due,false);
  const phone=wrap.locator('[data-mt-device="notify.replacement_phone"]');assert.equal(await phone.getAttribute('aria-pressed'),'false');
  await phone.click();await waitPatches(6);assert.deepEqual((await patches())[5].notify.devices,['notify.replacement_phone']);
  assert.equal(await phone.getAttribute('aria-pressed'),'true');
  /* a refused save shows the backend text and returns to the saved state */
  await page.evaluate(()=>{window.maintenanceFail='Enter whole numbers within the allowed range';});
  await wrap.locator('.live-tile').filter({hasText:'When service is overdue'}).click();await waitPatches(7);
  await wrap.locator('.design-test-feedback').waitFor({state:'visible'});
  assert.match(await wrap.locator('.design-test-feedback').textContent(),/whole numbers/);
  await page.waitForFunction(()=>window.maintenanceCalls.at(-1)[0]==='get');assert.equal(await wrap.locator('[data-live-switch=overdue]').isChecked(),true,'The page returns to what is saved');
  await page.evaluate(()=>{window.maintenanceFail=null;});
  /* the page switch turns every reminder off and the row follows */
  await wrap.locator('input[data-mt-toggle]').locator('..').click();await waitPatches(8);assert.equal((await patches())[7].notify.enabled,false);
  await board.locator('#view-overview .alert-row:has([data-mt-open]) p').filter({hasText:/^Off/}).first().waitFor({state:'attached'});
  /* back to the overview; nothing here touched the alert save */
  await wrap.locator('[data-live-back]').first().click();await board.locator('#view-overview').waitFor({state:'visible'});assert.equal(await wrap.isHidden(),true);
  assert.equal(await sets(),setsBefore,'Maintenance reminders never use the alert save');
  assert.deepEqual(pageErrors,[],pageErrors.join('\n'));
 }finally{page.off('pageerror',onError);await page.evaluate(b=>{window.pageMocks=b.mocks;window.localNotifications=b.saved;},before);await panel.evaluate(async p=>{if(p.localBoard)p.localBoard.dirty=false;await p.navigateMode('settings');});}
 console.log('PASS: maintenance reminders on the Notifications page: row and page in the live look, add/remove day and kilometre reminders, switches, phones, refused change, page switch, no alert save.');
};
