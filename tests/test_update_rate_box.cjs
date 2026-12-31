const assert=require('assert');
/* Data update rate in Settings -> App (integration-wide, not a notification setting): Live / 5 min / 10 min,
   Live by default, saved and restored, disabled for non-administrators, and absent from the Notifications page. */
module.exports=async page=>{
 const panel=page.locator('deepal-companion-panel'),widget=panel.locator('deepal-companion-settings');
 const center=fn=>panel.evaluate((p,k)=>{const cc=p.shadowRoot.querySelector('deepal-companion-control-center');if(cc.sheetOpen)cc.closeSheet(true);return k&&cc.open(k);},fn);
 const openApp=async()=>{await panel.evaluate(p=>p.navigateMode('control-center'));await page.waitForFunction(()=>!!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')?.shadowRoot?.querySelector('.cc-veil'));await center('app');
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget?.shadowRoot.querySelectorAll('[data-update-rate]').length===3,null,{timeout:8000});};
 const state=()=>widget.evaluate(w=>[...w.shadowRoot.querySelectorAll('[data-update-rate]')].map(b=>({t:b.textContent,on:b.classList.contains('on'),d:b.disabled,o:b.scrollWidth>b.clientWidth+1})));
 try{
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:800});
   await page.evaluate(()=>{window.testHass.user.is_admin=true;window.updateRate=0;});
   await openApp();
   const rows=await state();
   assert.deepEqual(rows.map(r=>r.t),['Live','5 min','10 min'],'Three choices at '+width+'px');
   assert.deepEqual(rows.map(r=>r.on),[true,false,false],'Live is the default');
   assert(!rows.some(r=>r.o),'Labels must fit at '+width+'px');
  }
  await widget.locator('[data-update-rate="600"]').click();
  await page.waitForFunction(()=>window.updateRate===600,null,{timeout:4000});
  assert(await page.evaluate(()=>window.calls.some(m=>m.op==='update_rate_set'&&m.data?.seconds===600)),'The change must send update_rate_set');
  assert.deepEqual((await state()).map(r=>r.on),[false,false,true],'The chosen rate is highlighted');
  assert(await widget.evaluate(w=>{const b=w.shadowRoot.querySelector('[data-update-rate="600"]'),p=b.parentElement.querySelector(':scope > .vpill');return b.offsetWidth>0&&p?.style.transform===`translate(${b.offsetLeft}px, ${b.offsetTop}px)`;}),'The pill moves to the chosen rate without a redraw');
  await panel.evaluate(p=>p.navigateMode('notifications'));await openApp();
  assert.deepEqual((await state()).map(r=>r.on),[false,false,true],'The saved rate is shown again after reopening');
  assert.equal(await page.evaluate(()=>window.testHass.callWS({type:'deepal_companion/request',op:'update_rate_set',data:{seconds:123}}).then(()=>false,()=>true)),true,'An unknown rate must be rejected');
  await panel.evaluate(p=>p.navigateMode('notifications'));await panel.locator('.cc-sheet[data-kind="alerts"]').waitFor({timeout:15000});
  assert.equal(await panel.locator('.deepal-rate-box').count(),0,'The notifications workspace has no update rate box');
  await page.evaluate(()=>{window.testHass.user.is_admin=false;});
  await openApp();
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget?.shadowRoot.querySelectorAll('[data-update-rate]').length===3,null,{timeout:8000});
  assert.deepEqual((await state()).map(r=>r.d),[true,true,true],'Disabled for non-administrators');
  assert.equal(await page.evaluate(()=>window.testHass.callWS({type:'deepal_companion/request',op:'update_rate_set',data:{seconds:0}}).then(()=>false,()=>true)),true,'A non-administrator must not change the rate');
  assert.equal(await page.evaluate(()=>window.updateRate),600,'A refused change keeps the saved rate');
 }finally{
  await page.evaluate(()=>{window.testHass.user.is_admin=true;window.updateRate=0;});
  /* Leave Card Settings so the next test renders it again as an administrator instead of keeping the non-admin view */
  await panel.evaluate(p=>p.navigateMode('notifications'));
  await page.setViewportSize({width:1440,height:1050});
 }
 console.log('PASS: data update rate is in Settings > App, offers Live / 5 min / 10 min, saves and restores the choice, and is admin-only.');
};
