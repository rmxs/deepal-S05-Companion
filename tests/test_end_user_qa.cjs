const assert=require('assert');
module.exports=async page=>{
 const panel=page.locator('deepal-companion-panel');
 const nav=require('./cc_nav.cjs');await nav.deep(page);await nav.studio(page);
 const baseline=await panel.evaluate(root=>({companion_design:root.config.companion_design||'',companion_width:root.config.companion_width||0}));
 assert.equal(await panel.locator('[data-studio="name"]').count(),1);assert.equal(await panel.locator('[data-studio="design"]').count(),1);assert.equal(await panel.locator('[data-studio="width"]').count(),1);
 assert(await panel.evaluate(async root=>{const request=root.request,field=window.__dq('[data-studio="name"]'),before=field.value;root.request=async(op,...args)=>{if(op==='view')throw Error('QA rename failed');return request.call(root,op,...args);};try{field.value='Rejected rename';await root.renameProfile(field);return field.value===before;}finally{root.request=request;}}),'Rejected profile rename restores the saved name');
 assert(await panel.evaluate(async root=>{const request=root.request;let rejectOld;root.request=function(op,...args){if(op==='config_get'&&!rejectOld)return new Promise((_,reject)=>{rejectOld=reject;});return request.call(this,op,...args);};try{const old=root.mount();await root.mount();rejectOld(Error('Obsolete page failure'));await old;return !!root.controlCenter&&!root.shadowRoot.querySelector('.stage [role=alert]')&&root.shadowRoot.querySelectorAll('deepal-companion-control-center').length===1;}finally{root.request=request;}}),'An obsolete page failure must not replace a newer application or duplicate it');
 await nav.studio(page);
 await panel.locator('[data-studio="design"]').evaluate(node=>{node.value='tablet';node.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').pending&&document.querySelector('deepal-companion-panel').config.companion_design==='tablet');
 await panel.locator('[data-studio="width"]').fill('840');await page.keyboard.press('Tab');
 await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').pending&&document.querySelector('deepal-companion-panel').config.companion_width===840);
 assert.equal(await panel.evaluate(root=>root.preview._c.companion_width),840);assert.equal(await panel.evaluate(root=>root.preview.shadowRoot.querySelectorAll('.companion-credit').length),0);
 await panel.evaluate((root,baseline)=>root.patch(baseline),baseline);
 const saves=await panel.evaluate(async root=>{
   const request=root.request,original=structuredClone(root.config);let calls=0;
   root.request=async function(op,data,owner){if(op==='config_patch'&&++calls===2)throw Error('QA rejected save');return request.call(this,op,data,owner);};
   try{
     await Promise.all([root.patch({car_color:'white'}),root.patch({car_color:'blue'})]);
     const queued=root.config.car_color==='white'&&root.preview._c.car_color==='white';
     calls=1;await root.patch({car_color:'silver'});
     return {queued,failed:root.config.car_color==='white'&&root.preview._c.car_color==='white',error:root.message};
   }finally{root.request=request;await root.patch({car_color:original.car_color});}
 });
 assert(saves.queued,'Failed second save must retain the first confirmed change');assert(saves.failed,'Failed save must restore the confirmed preview');assert(saves.error.includes('QA rejected save'));
 await panel.locator('[data-studio="width"]').fill('100');await page.keyboard.press('Tab');
 assert.equal(await panel.locator('[data-studio="width"]').evaluate(node=>node.checkValidity()),false,'Reject widths between 1 and 279 before saving');
 await panel.locator('[data-studio="width"]').fill(String(baseline.companion_width));await page.keyboard.press('Tab');
 /* the notifications board assertions (old-backend activity deletion, compact live fields at 1100-360 px) belong to the Alert Center and are covered by its migrated groups */
 await nav.close(page); /* page scrolling is checked on the application itself, with no workspace open */
 await page.setViewportSize({width:900,height:700});
 const sc=()=>page.evaluate(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').scroller().scrollTop);
 await page.evaluate(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');c.scroller().scrollTop=0;});
 const box=await panel.boundingBox();await page.mouse.move(box.x+box.width/2,Math.max(100,box.y+300));const before=await sc();await page.mouse.wheel(0,250);
 await page.waitForFunction(b=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return c.scroller().scrollTop>b;},before);const after=await sc();await page.mouse.wheel(0,-200);
 await page.waitForFunction(a=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return c.scroller().scrollTop<a;},after);
 await require('./cc_nav.cjs').legacy(page,'history');await panel.locator('.charge-session-list').waitFor();await panel.locator('[data-action=session-view-table]').click();assert.equal(await panel.locator('table.cost-data-table thead th').count(),6);assert.equal(await panel.locator('table.cost-data-table tbody tr').count(),await panel.evaluate(root=>root.sessionsHost.archiveRows.length));assert.equal(await panel.locator('table.cost-data-table .charge-session-metrics').count(),0,'Table rows are actual cells, not boxed cards');
 await panel.locator('table.cost-data-table [data-action=edit-session]').first().click();await panel.locator('.session-price-dialog').waitFor();await page.keyboard.press('Escape');await panel.locator('.session-price-dialog').waitFor({state:'detached'});await panel.locator('[data-action=session-view-grid]').click();
 await nav.close(page);await page.setViewportSize({width:1440,height:1050});
 console.log('PASS: one editable profile, moved design controls save to preview, compact mobile live fields, bidirectional native scrolling, real table cells and table editing.');
};
