const assert=require('assert');
/* Notification language box at the top of the Notifications page: same width, corners and colours as the Notifications card at phone and desktop widths,
   a saved choice that survives leaving and reopening the page, and refused for non-administrators. */
/* Notification language in the Alert Center (Delivery): one select on the same card width as its neighbours at 390 and 1440 px, six
   choices, a saved choice that survives closing and reopening, an unknown language refused by the backend, and refusal for
   non-administrators (who do not see the Alert Center at all). Mocked backend only. */
module.exports=async page=>{
 const nav=require('./cc_nav.cjs');
 const setAdmin=(admin,language)=>page.evaluate(([a,l])=>{window.testHass.user.is_admin=a;window.notificationLanguage=l;},[admin,language]);
 const openDelivery=async()=>{await nav.open(page,'alerts');await page.evaluate(()=>{const b=[...window.__dqa('[data-ac-tab]')].find(x=>x.dataset.acTab==='delivery');b?.click();});await page.waitForFunction(()=>!!window.__dq('select[data-ac-lang]'),null,{timeout:8000});};
 await nav.deep(page);
 try{
  await setAdmin(true,'auto');
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:800});
   await nav.close(page);await openDelivery();
   const m=await page.evaluate(()=>{const s=window.__dq('select[data-ac-lang]'),card=s.closest('.dk-list'),cards=[...window.__dqa('.dk-list, .rp-add')].map(c=>c.getBoundingClientRect()),b=card.getBoundingClientRect();return {options:s.options.length,left:b.left,width:b.width,others:cards.filter(c=>c.height>0).map(c=>[c.left,c.width])};});
   assert.equal(m.options,6,'Six choices: Automatic, English, Ελληνικά, Deutsch, Español, Italiano');
   assert(m.others.length>=2,'the phone choice and the options are both on the page '+JSON.stringify(m));
   assert(m.others.every(([l,w])=>Math.abs(l-m.left)<0.5&&Math.abs(w-m.width)<0.5),'the language card spans the same width and left edge as the other Delivery cards at '+width+' px '+JSON.stringify(m));
  }
  /* A saved choice is sent once, stored, and shown again after leaving the workspace */
  await page.evaluate(()=>{window.calls.length=0;const s=window.__dq('select[data-ac-lang]');s.value='de';s.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForFunction(()=>window.notificationLanguage==='de');
  assert(await page.evaluate(()=>window.calls.some(m=>m.op==='notification_language_set'&&m.data?.language==='de')),'The change must send notification_language_set');
  await nav.close(page);await openDelivery();
  assert.equal(await page.evaluate(()=>window.__dq('select[data-ac-lang]').value),'de','The saved language must be shown again after reopening');
  /* Unknown languages are refused by the integration and the saved value stays */
  const refused=await page.evaluate(()=>window.testHass.callWS({type:'deepal_companion/request',op:'notification_language_set',vehicle_id:'',view_id:'',data:{language:'fr'}}).then(()=>false,()=>true));
  assert.equal(refused,true,'An unknown language must be rejected');
  assert.equal(await page.evaluate(()=>window.notificationLanguage),'de','A rejected language must not change the saved choice');
  /* Only an administrator may change the language: the integration refuses, and the Alert Center is not offered */
  await setAdmin(false,'de');
  const adminOnly=await page.evaluate(()=>window.testHass.callWS({type:'deepal_companion/request',op:'notification_language_set',vehicle_id:'',view_id:'',data:{language:'it'}}).then(()=>false,()=>true));
  assert.equal(adminOnly,true,'A non-administrator must not change the language');
  assert.equal(await page.evaluate(()=>window.notificationLanguage),'de','A refused change must not alter the saved language');
  await nav.close(page);await nav.open(page,'alerts');
  assert.equal(await page.evaluate(()=>!!window.__dq('select[data-ac-lang]')),false,'a non-administrator gets no language control');
 }finally{
  await setAdmin(true,'auto');await nav.close(page).catch(()=>{});
  await page.setViewportSize({width:1440,height:1050});
 }
 console.log('PASS: notification language in the Alert Center matches its neighbours at 390 and 1440 px, saves the choice, rejects unknown languages and refuses non-administrators.');
};
