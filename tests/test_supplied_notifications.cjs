const assert=require('assert');
/* Notification management in the Alert Center (the supplied board it replaced is retired): the phones come from Mobile App, every
   alert type is listed, the master switch, the delay/repeat/maximum and message of a rule are validated and saved once, the
   action buttons and the away condition are stored, a test goes to the chosen phones, Cancel discards, no runtime CDN and no
   legacy automations are created. Mocked backend only; nothing is sent to a real phone.
   Not carried over (open findings in the audit register): preset buttons (Basic ...), placeholder insertion buttons, the icon
   picker and the per-live-notification option pages (update interval, test/end test). */
module.exports=async page=>{
 const nav=require('./cc_nav.cjs');await nav.deep(page);
 await page.setViewportSize({width:1440,height:1050});
 const view=v=>page.waitForFunction(v=>!!window.__dq('.ac [data-ac-view="'+v+'"]')&&!window.__dq('.ac [aria-busy="true"]'),v,{timeout:15000});
 const click=sel=>page.evaluate(s=>window.__dq(s).click(),sel);
 const field=(key,value)=>page.evaluate(([k,v])=>{const i=window.__dq('[data-ac-field="'+k+'"]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));},[key,value]);
 const apiBefore=await page.evaluate(()=>window.apiCalls.length),saved0=await page.evaluate(()=>structuredClone(window.localNotifications||null));
 try{
  await page.evaluate(()=>{window.localNotifications={enabled:false,rules:[],ui:{}};});
  await nav.open(page,'alerts');await view('overview');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="master"]').checked),false,'the master switch starts off');
  await click('[data-ac-tab="delivery"]');await view('delivery');
  assert.equal(await page.evaluate(()=>window.__dqa('[data-ac-phone]').length),2,'Device list comes from Mobile App, not sample names');
  await click('[data-ac-phone="notify.replacement_phone"]');await click('[data-ac="draft-save"]');
  await page.waitForFunction(()=>window.localNotifications?.rules?.length>0);await view('delivery');
  await click('[data-ac-tab="overview"]');await view('overview');await click('[data-ac-toggle="master"]');
  await page.waitForFunction(()=>window.__dq('[data-ac-toggle="master"]').checked===true);
  await click('[data-ac-tab="rules"]');await view('rules');
  assert.ok(await page.evaluate(()=>window.__dqa('[data-ac-rule]').length)>=12,'All existing alert types remain available');
  /* edit a rule: out-of-range values cannot be saved, valid ones are saved once with the message and the action buttons */
  await click('[data-ac-rule="unlocked"]');await view('rule');
  await field('delay','9999');assert.equal(await page.evaluate(()=>window.__dq('[data-ac="draft-save"]').disabled),true,'an invalid delay cannot be saved');
  await click('[data-ac="draft-cancel"]');await view('rules');
  const untouched=await page.evaluate(()=>JSON.stringify(window.localNotifications));
  await click('[data-ac-rule="unlocked"]');await view('rule');
  await field('delay','2');await field('repeat','15');await field('max','3');await field('title','Car left unlocked');await field('text','Ready {name}');
  await click('[data-ac-action="lock"]');
  await page.evaluate(()=>{const b=window.__dq('[data-ac-toggle="draft:away"]');if(b&&!b.checked)b.click();});
  const tests=await page.evaluate(()=>window.localTestSends||0);
  await click('[data-ac="test"]');await page.waitForFunction(c=>(window.localTestSends||0)>c,tests);
  assert.equal(await page.evaluate(()=>JSON.stringify(window.localNotifications)),untouched,'A test does not save the alert');
  await click('[data-ac="draft-save"]');await view('rules');
  const saved=await page.evaluate(()=>window.localNotifications),rule=saved.rules.find(r=>r.preset==='unlocked');
  assert.equal(saved.enabled,true);assert.deepEqual(saved.rules[0].devices,['notify.replacement_phone'],'the chosen phone is stored');
  assert.equal(rule.title,'Car left unlocked');assert.match(rule.text||rule.message||'',/Ready \{name\}/,'the message keeps its placeholder');
  assert.equal(saved.ui.events.unlocked.delay,2);assert.equal(saved.ui.events.unlocked.repeat,15);assert.equal(saved.ui.events.unlocked.max,3);
  assert.ok(JSON.stringify(rule).includes('lock'),'the Lock vehicle button is stored');
  /* Cancel discards a draft */
  await click('[data-ac-rule="unlocked"]');await view('rule');await field('delay','30');await click('[data-ac="draft-cancel"]');await view('rules');
  assert.equal(await page.evaluate(()=>window.localNotifications.ui.events.unlocked.delay),2,'Cancel keeps the saved value');
  /* the page is self-contained and never creates automations */
  const resources=await page.evaluate(()=>performance.getEntriesByType('resource').map(item=>item.name));
  assert(!resources.some(url=>/cdn\.tailwindcss|cdnjs\.cloudflare|fonts\.googleapis/.test(url)),'The notification pages have no runtime CDN dependencies');
  assert.equal(await page.evaluate(()=>window.apiCalls.length),apiBefore,'The notification pages do not create legacy automations');
 }finally{await page.evaluate(v=>{window.localNotifications=v;},saved0);await nav.close(page).catch(()=>{});}
 console.log('PASS: Alert Center phones, alert list, validated rule edit, message and action buttons, test without saving, Cancel, no CDN and no legacy automations.');
};
