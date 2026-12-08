const assert=require('assert');
/* Alert Center persistence: the master switch, a recipient, Live charging and a custom message are stored explicitly, shown again after
   closing and reopening, loading never saves defaults, older compact saves recover omitted values, and nothing is ever sent.
   Mocked backend only. */
module.exports=async page=>{
 const nav=require('./cc_nav.cjs');
 const saved=await page.evaluate(()=>structuredClone(window.localNotifications||null)),sends=await page.evaluate(()=>window.localTestSends||0);
 await nav.deep(page);
 const view=v=>page.waitForFunction(v=>!!window.__dq('.ac [data-ac-view="'+v+'"]')&&!window.__dq('.ac [aria-busy="true"]'),v,{timeout:15000});
 const click=sel=>page.evaluate(s=>window.__dq(s).click(),sel);
 const field=(key,value)=>page.evaluate(([k,v])=>{const i=window.__dq('[data-ac-field="'+k+'"]');i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));},[key,value]);
 const writes=()=>page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length);
 const reopen=async()=>{await nav.close(page);await nav.open(page,'alerts');await view('overview');};
 const saveDraft=async next=>{const n=await writes();await click('[data-ac="draft-save"]');await page.waitForFunction(n=>window.calls.filter(c=>c.op==='notifications_set').length>n,n);await view(next);};
 try{
  await page.evaluate(()=>{window.localNotifications=null;window.calls.length=0;});
  await nav.open(page,'alerts');await view('overview');
  assert.equal(await writes(),0,'Loading the Alert Center never saves defaults');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="master"]').checked),false,'the master switch starts off');
  /* a recipient and Live charging */
  await click('[data-ac-tab="delivery"]');await view('delivery');
  await click('[data-ac-phone="notify.replacement_phone"]');
  await saveDraft('delivery');
  /* Live charging is a Rules category (Live notifications), saved by its own switch */
  await click('[data-ac-tab="rules"]');await view('rules');
  assert.equal(await page.evaluate(()=>!!window.__dq('[data-ac-toggle="draft:charging"]')),false,'Delivery no longer repeats the live notification switches');
  await click('[data-ac-toggle="live:charging"]');await page.waitForFunction(()=>window.localNotifications?.live_charging?.enabled===true);
  /* the master switch needs a recipient: now it can be turned on */
  await click('[data-ac-tab="overview"]');await view('overview');
  await click('[data-ac-toggle="master"]');await page.waitForFunction(()=>window.__dq('[data-ac-toggle="master"]').checked===true);await page.waitForFunction(()=>window.localNotifications?.ui?.on===true||window.localNotifications?.enabled===true);
  /* a custom message on a rule */
  await click('[data-ac-tab="rules"]');await view('rules');
  await click('[data-ac-rule="charge_done"]');await view('rule');
  await field('title','My saved charging alert');await field('text','Battery {battery}% — my custom message');
  await saveDraft('rules');
  const stored=await page.evaluate(()=>structuredClone(window.localNotifications));
  assert(stored.rules.some(r=>r.title==='My saved charging alert'),'the custom title is stored');
  assert.equal(stored.live_charging.enabled,true,'Live charging is stored');
  assert.equal(typeof stored.ui.events.charge_done.on,'boolean');assert.equal(typeof stored.ui.events.charge_done.delay,'number');assert.equal(typeof stored.ui.quiet.on,'boolean','Default-valued preferences must be stored explicitly');
  const count=await writes();
  /* reopening shows everything again and saves nothing */
  await reopen();
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="master"]').checked),true,'the master switch survives reopening');
  await click('[data-ac-tab="rules"]');await view('rules');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="live:charging"]').checked),true,'Live charging ON survives reopening');
  await click('[data-ac-tab="delivery"]');await view('delivery');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-phone="notify.replacement_phone"]').checked),true,'the recipient survives reopening');
  await click('[data-ac-tab="rules"]');await view('rules');await click('[data-ac-rule="charge_done"]');await view('rule');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-field="title"]').value),'My saved charging alert');assert.equal(await page.evaluate(()=>window.__dq('[data-ac-field="text"]').value),'Battery {battery}% — my custom message');
  assert.equal(await writes(),count,'Loading the Alert Center must never save defaults');
  assert.deepEqual(await page.evaluate(()=>window.localNotifications),stored);assert.equal(await page.evaluate(()=>window.localTestSends||0),sends,'Persistence checks do not send notifications');
  /* older compact saves recover omitted values */
  await page.evaluate(()=>{const value=window.localNotifications;delete value.ui.events.charge_done.delay;const rule=value.rules.find(r=>r.preset==='charge_done');rule.preset_options.delay=13;rule.delay=780;});
  await reopen();await click('[data-ac-tab="rules"]');await view('rules');await click('[data-ac-rule="charge_done"]');await view('rule');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-field="delay"]').value),'13','Older compact preferences recover omitted values');
  /* Live charging OFF must survive too */
  await reopen();await click('[data-ac-tab="rules"]');await view('rules');await click('[data-ac-toggle="live:charging"]');await page.waitForFunction(()=>window.localNotifications?.live_charging?.enabled===false);
  await reopen();await click('[data-ac-tab="rules"]');await view('rules');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="live:charging"]').checked),false,'Live charging OFF must also survive reopening');
 }finally{await page.evaluate(value=>{window.localNotifications=value;},saved);await nav.close(page).catch(()=>{});}
 console.log('PASS: Alert Center master, recipient, Live charging ON/OFF and a custom message persist after reopening; older compact saves recover their values; loading never saves.');
};
