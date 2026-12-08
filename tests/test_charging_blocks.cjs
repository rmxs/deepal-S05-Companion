const assert=require('assert');
module.exports=async page=>{
 const panel=page.locator('deepal-companion-panel'),snapshot=await page.evaluate(()=>({views:structuredClone(window.views),selection:localStorage.getItem('deepal-companion-selection:admin')}));
 try{
  await panel.evaluate(async p=>{await p.select('car','mobile');});
  await require('./cc_nav.cjs').studio(page);
  await panel.evaluate(async p=>{p.settings.tab='layout';p.settings._render();});
  const settings=panel.locator('deepal-companion-settings'),preview=panel.locator('.studio-preview deepal-companion-card');
  await panel.locator('[data-studio="mode"]').selectOption('charge-detected');
  await panel.evaluate(p=>p.patch({hidden:['costs']}));
  await preview.locator('.charge-assignment-prompt').waitFor();assert.equal(await preview.locator('.companion-cost-launch').isVisible(),false);
  const note=panel.locator('.studio-note');await note.waitFor();
  assert.match(await note.textContent(),/Demo preview · no vehicle commands/,'The simulated preview must say it sends no vehicle commands');
  assert.equal(await note.isVisible(),true,'The warning is visible, not hidden');
  await settings.locator('[data-vis="sec|reminder"]').click();await panel.evaluate(p=>p.queue);
  assert.equal(await page.evaluate(()=>window.views.mobile.hidden.includes('reminder')),true);assert.equal(await preview.locator('.charge-assignment-prompt').count(),0);
  await settings.locator('[data-vis="sec|costs"]').click();await panel.evaluate(p=>p.queue);
  assert.equal(await preview.locator('.companion-cost-launch').isVisible(),true);assert.equal(await preview.locator('.charge-assignment-prompt').count(),0);
  await settings.locator('[data-vis="sec|reminder"]').click();await panel.evaluate(p=>p.queue);await preview.locator('.charge-assignment-prompt').waitFor();assert.equal(await preview.locator('.companion-cost-launch').isVisible(),true);
  await settings.locator('[data-vis="sec|costs"]').click();await panel.evaluate(p=>p.queue);await preview.locator('.charge-assignment-prompt').waitFor();assert.equal(await preview.locator('.companion-cost-launch').isVisible(),false);
  await panel.evaluate(async p=>{await p.select('car','tablet');await p.patch({car_color:'blue',hidden:['reminder']});});
  const before=await page.evaluate(()=>({views:structuredClone(window.views),costs:structuredClone(window.costs),notifications:structuredClone(window.localNotifications||null),writes:window.calls.filter(c=>c.op==='config_patch').length}));
  await panel.evaluate(p=>{p.remove();const fresh=document.createElement('deepal-companion-panel');document.querySelector('#panel').append(fresh);fresh.hass=window.testHass;});
  await page.waitForFunction(()=>{const p=document.querySelector('deepal-companion-panel');return p.selected.view_id==='tablet'&&p.config?.car_color==='blue';});
  assert.deepEqual(await page.evaluate(()=>({views:window.views,costs:window.costs,notifications:window.localNotifications||null,writes:window.calls.filter(c=>c.op==='config_patch').length})),before,'Refresh/update must restore the selected profile without writing defaults');
  assert.equal(await panel.evaluate(p=>p.config.hidden.includes('reminder')),true);
 }finally{
  await page.evaluate(value=>{window.views=value.views;if(value.selection===null)localStorage.removeItem('deepal-companion-selection:admin');else localStorage.setItem('deepal-companion-selection:admin',value.selection);},snapshot);
  await panel.evaluate(async p=>{await p.select('car','mobile');p.previewMode='live';p.previewClicks=false;await p.mount();});
 }
 console.log('PASS: independent cost/reminder switches in all four states, coloured preview note, profile selection after reload and no default writes.');
};
