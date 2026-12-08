const assert=require('assert');
/* First-run "Recommended setup" in the Alert Center, automatic phone choice and the saved result. Run with NOTIFY_RECOMMENDED_ONLY=1 through test_browser.cjs. */
const ONE_PHONE=[{svc:'notify.replacement_phone',name:'Current iPhone',tracker:'device_tracker.current_phone',legacy_service:'mobile_app_phone'}];
const TWO_PHONES=[{svc:'notify.replacement_phone',name:'Current iPhone',tracker:'device_tracker.current_phone',legacy_service:'mobile_app_phone'},{svc:'notify.another_users_android',name:'Another user’s Android',tracker:'',legacy_service:'mobile_app_android'}];
const RECOMMENDED=['charge_done','unlocked','warn_crit'];
module.exports=async page=>{
 const nav=require('./cc_nav.cjs'),pageErrors=[];const onError=error=>pageErrors.push(error.message);page.on('pageerror',onError);
 await nav.deep(page);
 const view=v=>page.waitForFunction(v=>!!window.__dq('.ac [data-ac-view="'+v+'"]')&&!window.__dq('.ac [aria-busy="true"]'),v,{timeout:15000});
 const click=sel=>page.evaluate(s=>window.__dq(s).click(),sel);
 const setRecipients=(rows,saved)=>page.evaluate(([rows,saved])=>{window.testRecipients=rows;if(saved===undefined)delete window.localNotifications;else window.localNotifications=saved;window.pageMocks={...(window.pageMocks||{}),notifications_get:()=>({live_supported:true,value:structuredClone(window.localNotifications||{enabled:false,rules:[]}),history:[],activity:{rows:[],total:0,has_more:false,readonly:true},state:{},recipients:structuredClone(window.testRecipients)})};},[rows,saved]);
 const open=async()=>{await nav.close(page);await nav.open(page,'alerts');await view('overview');};
 const saved=()=>page.evaluate(()=>structuredClone(window.localNotifications));
 try{
  /* 1. One phone, first run: the card shows, the phone is preselected, nothing is saved until the button is pressed. */
  await setRecipients(ONE_PHONE);
  await open();
  assert.equal(await page.evaluate(()=>!!window.__dq('#ac-recommend')),true,'First run shows the recommended setup card');
  assert.match(await page.evaluate(()=>window.__dq('#ac-recommend strong').textContent),/Recommended setup/);
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="master"]').checked),false,'Master stays off until the user chooses');
  assert.match(await page.evaluate(()=>window.__dq('.ac').textContent),/Current iPhone/,'The only phone is preselected');
  assert.equal(await page.evaluate(()=>window.localNotifications),undefined,'Opening the page saves nothing');
  await click('[data-ac="use-recommended"]');
  await page.waitForFunction(()=>window.localNotifications?.rules?.length>0);await view('overview');
  const first=await saved();
  const on=first.rules.filter(rule=>rule.enabled).map(rule=>rule.preset||rule.id).sort();
  assert.deepEqual(on,[...RECOMMENDED].sort(),'Exactly the three recommended alerts are on');
  for(const rule of first.rules.filter(rule=>rule.enabled))assert.deepEqual(rule.devices,['notify.replacement_phone'],'Enabled alerts go to the preselected phone');
  assert.equal(await page.evaluate(()=>!!window.__dq('#ac-recommend')),false,'The card disappears after the first save');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="master"]').checked),true,'Use recommended turns the master switch on');
  assert.equal(first.rules.find(rule=>rule.preset==='plugged_idle')?.enabled??false,false,'Other alerts stay off');

  /* 2. A configured user sees no card and no change; turning the master on with the one phone just works. */
  await setRecipients(ONE_PHONE,{enabled:false,rules:[],ui:{}});
  const configured=await page.evaluate(()=>JSON.stringify(window.localNotifications));
  await open();
  assert.equal(await page.evaluate(()=>!!window.__dq('#ac-recommend')),false,'A configured user sees no recommended card');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="master"]').checked),false,'Master stays as saved');
  assert.equal(await page.evaluate(()=>JSON.stringify(window.localNotifications)),configured,'Opening the page does not rewrite saved settings');

  /* 3. Two phones and no match: no error, the hint asks for a phone, and nothing is saved before a phone is chosen. */
  await setRecipients(TWO_PHONES);
  await open();
  assert.equal(await page.evaluate(()=>!!window.__dq('#ac-recommend')),true);
  await click('[data-ac="use-recommended"]');
  await view('delivery');
  assert.equal(await page.evaluate(()=>!!window.__dq('#ac-recommend-hint')),true,'Hint: Choose your phone below');
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(()=>window.localNotifications),undefined,'Nothing is saved before a phone is chosen');
  await click('[data-ac-phone="notify.another_users_android"]');await click('[data-ac="draft-save"]');
  await page.waitForFunction(()=>window.localNotifications?.rules?.some(r=>r.preset==='charge_done'&&r.enabled));await view('delivery');
  assert.deepEqual((await saved()).rules.find(rule=>rule.preset==='charge_done').devices,['notify.another_users_android'],'The chosen phone receives the recommended alerts');
  assert.equal(await page.evaluate(()=>!!window.__dq('#ac-recommend')),false,'The card disappears after the save');

  /* 4. Two phones, one of them is the signed-in user's phone (person entity with the same user id and tracker): it is preselected. */
  await setRecipients(TWO_PHONES,null);
  await page.evaluate(()=>{window.testHass.states['person.tester']={entity_id:'person.tester',state:'home',attributes:{user_id:'admin',device_trackers:['device_tracker.current_phone'],friendly_name:'Tester'}};});
  await open();
  assert.match(await page.evaluate(()=>window.__dq('.ac').textContent),/Current iPhone/,'The signed-in user’s phone is preselected');
  await click('[data-ac="use-recommended"]');
  await page.waitForFunction(()=>window.localNotifications?.rules?.some(r=>r.preset==='unlocked'&&r.enabled));await view('overview');
  assert.deepEqual((await saved()).rules.find(rule=>rule.preset==='unlocked').devices,['notify.replacement_phone']);
  assert.equal(pageErrors.length,0,pageErrors.join(', '));
  console.log('PASS: recommended card on first run only, automatic phone (single, signed-in user match, or hint), recommended presets saved, configured users unchanged.');
 } finally {
  page.off('pageerror',onError);
  await page.evaluate(()=>{delete window.localNotifications;delete window.testRecipients;if(window.pageMocks)delete window.pageMocks.notifications_get;delete window.testHass?.states?.['person.tester'];});
  await nav.close(page).catch(()=>{});
 }
};
