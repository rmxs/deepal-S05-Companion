const assert=require('assert');
/* Alert Center capabilities restored from the retired notification board (F-15, F-16): Start here hint, Charge limit follow,
   live notification pages, presets, placeholder buttons and the icon picker. Mocked delivery only: nothing is sent to a phone.
   Run with NOTIFY_RESTORE_ONLY=1 through test_browser.cjs. */
const PHONE=[{svc:'notify.replacement_phone',name:'Current iPhone',tracker:'device_tracker.current_phone',legacy_service:'mobile_app_phone'}];
const TWO=[...PHONE,{svc:'notify.another_users_android',name:'Another user’s Android',tracker:'',legacy_service:'mobile_app_android'}];
const BASIC=['charge_done','unlocked','warn_crit','tires','key_battery'];
module.exports=async page=>{
 const nav=require('./cc_nav.cjs'),pageErrors=[];const onError=error=>pageErrors.push(error.message);page.on('pageerror',onError);
 await nav.deep(page);
 const view=v=>page.waitForFunction(v=>!!window.__dq('.ac [data-ac-view="'+v+'"]')&&!window.__dq('.ac [aria-busy="true"]'),v,{timeout:15000});
 const click=sel=>page.evaluate(s=>window.__dq(s).click(),sel);
 const has=sel=>page.evaluate(s=>!!window.__dq(s),sel);
 const text=sel=>page.evaluate(s=>window.__dq(s)?.textContent||'',sel);
 const setField=(sel,value)=>page.evaluate(([s,v])=>{const n=window.__dq(s);n.value=v;n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));},[sel,value]);
 const saved=()=>page.evaluate(()=>structuredClone(window.localNotifications));
 const setSaved=(rows,value)=>page.evaluate(([rows,value])=>{window.testRecipients=rows;if(value===undefined)delete window.localNotifications;else window.localNotifications=value;window.pageMocks={...(window.pageMocks||{}),notifications_get:()=>({live_supported:true,value:structuredClone(window.localNotifications||{enabled:false,rules:[]}),history:[],activity:{rows:[],total:0,has_more:false,readonly:true},state:{},recipients:structuredClone(window.testRecipients)})};},[rows,value]);
 const open=async(tab)=>{await nav.close(page);await nav.open(page,'alerts');await view('overview');if(tab){await click('[data-ac-tab="'+tab+'"]');await view(tab);}};
 const confirmWith=answer=>page.evaluate(a=>{const p=document.querySelector('deepal-companion-panel');p.__keepConfirm??=p.confirmDialog;p.confirmDialog=async()=>a;},answer);
 const waitSaved=pred=>page.waitForFunction(pred,null,{timeout:15000});
 try{
  /* 1. Start here: shown while no phone is chosen, saved per user when dismissed, never for a configured user. */
  await page.evaluate(()=>{window.hintDismissed=false;delete window.hintCalls;});
  await setSaved(TWO,undefined);
  await open();
  assert.equal(await has('#ac-start'),true,'Start here appears for a user without a phone');
  assert.match(await text('#ac-start'),/Start here/);
  assert.equal(await page.evaluate(()=>window.__dq('#ac-start').querySelectorAll('li').length),3,'Three steps');
  assert.equal(await has('#ac-recommend'),true,'The recommended setup stays next to it');
  await click('[data-ac="hint-dismiss"]');
  await page.waitForFunction(()=>window.hintCalls?.length===1);
  assert.deepEqual(await page.evaluate(()=>window.hintCalls[0]),{hint:'start'},'Only the known hint is dismissed');
  assert.equal(await has('#ac-start'),false,'The hint is gone after Got it');
  await page.evaluate(()=>{window.hintDismissed=false;window.hintCalls=[];});
  await setSaved(PHONE,{enabled:true,ui:{},rules:[{id:'charge_done',preset:'charge_done',name:'x',enabled:true,devices:['notify.replacement_phone'],delay:0,repeat:0,max_sends:1,severity:'info',title:'',message:'',buttons:[],data:{}}]});
  await open();
  assert.equal(await has('#ac-start'),false,'A configured user sees nothing extra');
  assert.equal(await page.evaluate(()=>window.hintCalls?.length||0),0,'Opening never dismisses the hint');

  /* 2. Presets: only which alerts are on; custom alerts, recipients, master and wording stay; nothing is sent. */
  await setSaved(PHONE,undefined);
  await open();
  await click('[data-ac="use-recommended"]');
  await waitSaved(()=>window.localNotifications?.rules?.length>0);await view('overview');
  await page.evaluate(()=>{const v=window.localNotifications;v.rules.push({id:'custom_mine',name:'Mine',enabled:true,devices:['notify.replacement_phone'],condition:'{{ true }}',title:'T',message:'M',variables:{},delay:0,repeat:0,max_sends:1,severity:'info',buttons:['dismiss'],data:{notification_icon:'mdi:star'}});window.localTestSends=0;});
  await open('rules');
  const labels=await page.evaluate(()=>[...window.__dqa('#ac-presets [data-ac-preset]')].map(b=>b.dataset.acPreset));
  assert.deepEqual(labels,['basic','recommended','all'],'All three presets are offered');
  const shown=await page.evaluate(()=>[...window.__dqa('.ac [data-rule]')].map(n=>n.dataset.rule).filter(id=>!id.startsWith('live:')&&!id.startsWith('custom_')));
  const before=await saved();
  await confirmWith(false);
  await click('[data-ac-preset="basic"]');await page.waitForTimeout(300);
  assert.deepEqual(await saved(),before,'Declining the confirmation changes nothing');
  await confirmWith(true);
  await click('[data-ac-preset="basic"]');
  await waitSaved(()=>window.localNotifications.rules.filter(r=>r.preset&&r.enabled).every(r=>['charge_done','unlocked','warn_crit','tires','key_battery'].includes(r.preset)));
  await view('rules');
  const after=await saved();
  const onNow=after.rules.filter(r=>r.preset&&r.enabled).map(r=>r.preset).sort();
  assert.deepEqual(onNow,BASIC.filter(id=>shown.includes(id)).sort(),'Exactly the Basic alerts are on');
  assert.deepEqual(after.rules.find(r=>r.id==='custom_mine'),before.rules.find(r=>r.id==='custom_mine'),'The custom alert is untouched');
  assert.equal(after.enabled,before.enabled,'The master switch is untouched');
  for(const rule of after.rules.filter(r=>r.preset&&r.enabled))assert.deepEqual(rule.devices,['notify.replacement_phone'],'Recipients stay');
  assert.equal(await page.evaluate(()=>window.localTestSends||0),0,'Applying a preset sends nothing');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-preset="basic"]').getAttribute('aria-pressed')),'true','The matching preset is marked');

  /* 3. Charge limit follow, placeholder buttons at the cursor, icon picker (rule editor). */
  const panelConfig=value=>page.evaluate(v=>{const p=document.querySelector('deepal-companion-panel');p.config={...p.config,charge_target:v};},value);
  assert.equal(shown.includes('charge_target'),true,'The Charge target reached alert exists on the test car');
  {
   await panelConfig(80);
   await open('rules');
   await click('[data-ac-rule="charge_target"]');await view('rule');
   assert.match(await text('[data-ac-follow]'),/80/,'The follow line shows the charging target');
   assert.equal(await has('.ac input[data-ac-field="thr"]'),false,'The own number is hidden while the limit decides');
   await click('[data-ac="draft-cancel"]');await view('rules');
   assert.match(await text('[data-rule="charge_target"]'),/80 %/,'The list shows the followed target');
   await panelConfig(100);
   await click('[data-ac-rule="charge_target"]');await view('rule');
   assert.equal(await has('[data-ac-follow]'),false,'No limit (100 %) shows the own number again');
   assert.equal(await has('.ac input[data-ac-field="thr"]'),true);
   await click('[data-ac="draft-cancel"]');await view('rules');
  }
  await click('[data-ac-rule="charge_done"]');await view('rule');
  const keys=await page.evaluate(()=>[...window.__dqa('[data-ac-var]')].map(b=>b.dataset.acVar));
  assert.deepEqual(keys,['name','battery','range'],'Only the values the engine fills in for this alert are offered');
  assert.match(await text('[data-ac-var="battery"]'),/Battery level/,'The button has a meaningful label');
  await setField('textarea[data-ac-field="text"]','Ready now');
  await page.evaluate(()=>{const n=window.__dq('textarea[data-ac-field="text"]');n.focus();n.setSelectionRange(5,5);});
  await click('[data-ac-var="battery"]');
  assert.equal(await page.evaluate(()=>window.__dq('textarea[data-ac-field="text"]').value),'Ready{battery} now','Inserted at the cursor');
  await page.evaluate(()=>{const n=window.__dq('input[data-ac-field="title"]');n.focus();});
  await setField('input[data-ac-field="title"]','Car');
  await page.evaluate(()=>{const n=window.__dq('input[data-ac-field="title"]');n.focus();n.setSelectionRange(0,0);});
  await click('[data-ac-var="name"]');
  assert.equal(await page.evaluate(()=>window.__dq('input[data-ac-field="title"]').value),'{name}Car','The title is the last used field');
  /* icon picker */
  await click('[data-ac="icon-pick"]');await view('picker');
  await setField('input[data-ac-search]','batt');
  assert.equal(await has('[data-ac-icon="mdi:battery-charging"]'),true,'Search finds a battery icon');
  assert.equal(await has('[data-ac-icon="mdi:lock"]'),false,'Search filters the list');
  await setField('input[data-ac-search]','mdi:my-own-icon');
  assert.equal(await has('[data-ac-icon="mdi:my-own-icon"]'),true,'A valid typed mdi: name can be used');
  await setField('input[data-ac-search]','Not Valid!');
  assert.equal(await has('[data-ac-icon]'),false,'An invalid name is not offered');
  await setField('input[data-ac-search]','power plug');
  await click('[data-ac-icon="mdi:power-plug"]');await view('rule');
  assert.match(await text('.ac-iconrow'),/mdi:power-plug/,'The chosen icon is previewed');
  await click('[data-ac="draft-save"]');
  await waitSaved(()=>window.localNotifications.rules.find(r=>r.preset==='charge_done')?.data?.notification_icon==='mdi:power-plug');await view('rules');
  /* F-04 (data integrity audit 2026-12-18): the stored Vehicle warning text "Active: {items}.{items}{items}" is exactly what two taps on
     {items} give with the caret at the end of the untouched default. The field shows what is saved; nothing is appended out of sight. */
  assert.equal(shown.includes('warn'),true,'The Vehicle warning alert exists on the test car');
  await click('[data-ac-rule="warn"]');await view('rule');
  const warnText=()=>page.evaluate(()=>window.__dq('textarea[data-ac-field="text"]').value);
  assert.equal(await warnText(),'Active: {items}.','The editor starts from the shipped text');
  await page.evaluate(()=>{const n=window.__dq('textarea[data-ac-field="text"]');n.focus();n.setSelectionRange(n.value.length,n.value.length);});
  await click('[data-ac-var="items"]');
  assert.equal(await warnText(),'Active: {items}.{items}','One tap inserts one token at the caret, visibly');
  await click('[data-ac-var="items"]');
  assert.equal(await warnText(),'Active: {items}.{items}{items}','A second tap gives the stored text: user input, not a save or migration defect');
  await confirmWith(true);
  await click('[data-ac="draft-cancel"]');await view('rules');
  const storedWarn=(await saved()).rules.find(r=>r.preset==='warn'||r.id==='warn');
  assert.equal(JSON.stringify(storedWarn||{}).includes('{items}{items}'),false,'Cancel saves nothing: '+JSON.stringify(storedWarn||{}).slice(0,200));
  const rule=(await saved()).rules.find(r=>r.preset==='charge_done');
  assert.equal(rule.message,'Ready{battery} now','The message is saved');
  assert.equal(rule.title,'{name}Car','The title is saved');
  assert.equal(await page.evaluate(()=>window.localTestSends||0),0,'Editing sends nothing');
  /* Save pressed while the icon picker is open must save and close the editor, not only the picker. */
  await click('[data-ac-rule="charge_done"]');await view('rule');
  await page.evaluate(()=>{const n=window.__dq('input[data-ac-field="title"]');n.focus();});
  await setField('input[data-ac-field="title"]','Picker save');
  await click('[data-ac="icon-pick"]');await view('picker');
  await click('[data-ac="draft-save"]');
  await waitSaved(()=>window.localNotifications.rules.find(r=>r.preset==='charge_done')?.title==='Picker save');await view('rules');

  /* 4. Live notification pages: every option, validation, icon, one canonical save, test with mocked delivery. */
  await page.evaluate(()=>{window.liveCalls=[];window.pageMocks={...window.pageMocks,notifications_live_status_test:d=>{window.liveCalls.push(['status_test',structuredClone(d)]);return {deliveries:[{device:'notify.replacement_phone',status:'accepted'}]};},notifications_live_status_stop_test:d=>{window.liveCalls.push(['status_stop',structuredClone(d)]);return {ended:true,deliveries:[{device:'notify.replacement_phone',status:'accepted'}]};}};});
  const beforeLive=await saved();
  await click('[data-ac-live="climate"]');await view('live');
  for(const section of ['watch','show','timing'])assert.equal(await has('[data-ac-live-sec="'+section+'"]'),true,'Section '+section);
  for(const key of ['show_target','show_outside','show_progress','show_timer','turn_off_button','only_parked'])assert.equal(await has('[data-ac-toggle="draft:'+key+'"]'),true,'Option '+key);
  for(const key of ['min_interval','parked_after','start_delay'])assert.equal(await has('input[data-ac-field="'+key+'"]'),true,'Number '+key);
  await setField('input[data-ac-field="min_interval"]','99');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac="draft-save"]').disabled),true,'An out-of-range number blocks Save');
  await setField('input[data-ac-field="min_interval"]','3');
  await setField('input[data-ac-field="start_delay"]','4');
  await page.evaluate(()=>window.__dq('[data-ac-toggle="draft:only_parked"]').click());
  await click('[data-ac="icon-pick"]');await view('picker');
  await setField('input[data-ac-search]','snow');
  await click('[data-ac-icon="mdi:snowflake"]');await view('live');
  await click('[data-ac="live-test"]');
  await page.waitForFunction(()=>window.__dq('.ac-result'));
  assert.match(await text('.ac-result'),/Test sent to 1 device/,'The test result says only that it was accepted');
  assert.match(await text('.ac-result'),/not confirmed/);
  const call=await page.evaluate(()=>window.liveCalls[0]);
  assert.equal(call[1].kind,'climate');assert.equal(call[1].value.enabled,false,'The test never enables the real notification');
  assert.equal(call[1].value.start_delay,240,'The test uses the unsaved options');
  assert.deepEqual(await page.evaluate(()=>window.localNotifications.live_climate),beforeLive.live_climate,'Testing saves nothing');
  await click('[data-ac="draft-save"]');
  await waitSaved(()=>window.localNotifications.live_climate?.start_delay===240);await view('rules');
  const live=(await saved()).live_climate;
  assert.equal(live.min_interval,180);assert.equal(live.only_parked,false);assert.equal(live.icon,'mdi:snowflake');
  assert.equal(live.enabled,!!beforeLive.live_climate?.enabled,'Enabled is unchanged by options');
  assert.deepEqual((await saved()).live_open,beforeLive.live_open,'Other live notifications are untouched');
  assert.equal((await saved()).rules.find(r=>r.id==='custom_mine')?.name,'Mine','The custom alert is kept');
  /* the open-items page: grouped switches write the item list */
  await click('[data-ac-live="open"]');await view('live');
  assert.equal(await has('[data-ac-toggle="draft:g:doors"]'),true,'Doors group');
  await page.evaluate(()=>window.__dq('[data-ac-toggle="draft:g:doors"]').click());
  await click('[data-ac="draft-save"]');
  await waitSaved(()=>!window.localNotifications.live_open?.items?.includes('front_left_door'));await view('rules');
  assert.equal((await saved()).live_open.items.includes('hood'),true,'Other items stay');
  /* Live notifications are one category of Rules and are not repeated on Delivery */
  await click('[data-ac-tab="delivery"]');await view('delivery');
  assert.equal(await has('[data-ac-live]'),false,'Delivery has no live notification options');
  assert.equal(await has('[data-ac-phone]'),true,'Delivery keeps the recipients');
  await click('[data-ac-tab="rules"]');await view('rules');
  assert.equal(await has('[data-ac-cat="live"]'),true,'Rules has the Live notifications category');
  assert.equal(await page.evaluate(()=>window.__dqa('[data-ac-cat="live"] [data-ac-live]').length),3,'charging, climate and doors and windows');
  await click('[data-ac-live="charging"]');await view('live');
  assert.equal(await has('input[data-ac-field="battery_step"]'),true,'Charging has its own options');
  await click('[data-ac="draft-cancel"]');await view('rules');

  /* 5. A custom alert offers the engine placeholders and the icon. */
  await click('[data-ac-tab="rules"]');await view('rules');
  await click('[data-ac="custom-new"]');await view('custom');
  const customKeys=await page.evaluate(()=>[...window.__dqa('[data-ac-var]')].map(b=>b.dataset.acVar));
  assert.deepEqual(customKeys,['name','battery','range','fuel_range']);
  assert.equal(await has('[data-ac="icon-pick"]'),true,'The custom alert can choose an icon');
  await click('[data-ac="draft-cancel"]');await view('rules');

  /* UI-04 duplicate a preset-derived notification rule: a saved alert made from a rule template is copied through the one
     duplicate action. The copy has its own identity, keeps the conditions and configuration, keeps the recipients, starts
     off, is written by exactly one notifications_set, sends nothing, and is then editable and removable (with confirmation). */
  const TEMPLATE={id:'custom_tpl_window',name:'Preset window alert',enabled:true,devices:['notify.replacement_phone'],delay:300,repeat:600,max_sends:3,severity:'warning',title:'Windows',message:'{name}: check the windows.',buttons:['dismiss','open'],condition:'{{ true }}',data:{notification_icon:'mdi:window-open'}};
  await setSaved(TWO,{enabled:true,ui:{},rules:[structuredClone(TEMPLATE)]});
  await open('rules');
  await page.evaluate(()=>{window.calls.length=0;window.localTestSends=0;window.serviceCalls=[];});
  await click('[data-ac-custom="custom_tpl_window"]');await view('custom');
  await click('[data-ac="custom-dup"]');await view('custom');
  assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length),0,'Duplicating only opens a draft; nothing is saved yet');
  await click('[data-ac="draft-save"]');await view('rules');
  const copies=await page.evaluate(()=>structuredClone(window.localNotifications.rules.filter(r=>!r.preset)));
  assert.equal(copies.length,2,'the copy is added');
  const original=copies.find(r=>r.id==='custom_tpl_window'),copy=copies.find(r=>r.id!=='custom_tpl_window');
  assert.match(copy.id,/^custom_[a-z0-9]+$/,'unique identity');assert.notEqual(copy.id,original.id);
  assert.equal(original.name,TEMPLATE.name);assert.equal(original.enabled,true,'the original stays on');
  for(const key of ['delay','repeat','max_sends','severity','title','message','condition'])assert.deepEqual(copy[key],TEMPLATE[key],'the copy keeps '+key+' unchanged');
  assert.deepEqual(copy.buttons,TEMPLATE.buttons);assert.equal(copy.data.notification_icon,'mdi:window-open','the icon is kept');
  assert.deepEqual(copy.devices,TEMPLATE.devices,'the copy keeps the same recipients');assert.equal(copy.enabled,false,'the copy starts off, so it cannot notify by surprise');
  assert.match(copy.name,/\(copy\)|Preset window alert/,'the copy is named after the original');
  assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length),1,'exactly one save');
  assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_test').length+(window.localTestSends||0)+(window.serviceCalls||[]).length),0,'no notification is sent');
  await click('[data-ac-custom="'+copy.id+'"]');await view('custom');
  await setField('[data-ac-field="name"]','Window copy edited');await click('[data-ac="draft-save"]');await view('rules');
  assert.equal(await page.evaluate(id=>window.localNotifications.rules.find(r=>r.id===id).name,copy.id),'Window copy edited','the copy is editable');
  assert.equal(await page.evaluate(()=>window.localNotifications.rules.find(r=>r.id==='custom_tpl_window').name),TEMPLATE.name,'editing the copy leaves the original');
  await confirmWith(true);await click('[data-ac-custom="'+copy.id+'"]');await view('custom');await click('[data-ac="custom-delete"]');await view('rules');
  assert.deepEqual(await page.evaluate(()=>window.localNotifications.rules.filter(r=>!r.preset).map(r=>r.id)),['custom_tpl_window'],'the copy is removable and only the copy goes');
  /* Valet: its own line in Security & openings, saved with valet_settings; Alert Center saves and presets never touch it. */
  await setSaved(PHONE,{enabled:true,ui:{},rules:[{id:'charge_done',preset:'charge_done',name:'x',enabled:true,devices:['notify.replacement_phone'],delay:0,repeat:0,max_sends:1,severity:'info',title:'',message:'',buttons:[],data:{}}]});
  await page.evaluate(()=>{window.valetSettings={unlock:true,openings:true,distance:true,distance_km:3,battery:false};window.valetCalls=[];window.pageMocks={...window.pageMocks,
    valet_get:()=>({revision:1,settings:structuredClone(window.valetSettings),now:0,notify:{enabled:true,phones:1},active:null,last:null}),
    valet_settings:d=>{window.valetCalls.push(structuredClone(d));window.valetSettings={...window.valetSettings,...d};return {accepted:true,reason:null,revision:2,settings:structuredClone(window.valetSettings),now:0,notify:{enabled:true,phones:1},active:null,last:null};}};});
  await open('rules');
  await page.waitForFunction(()=>window.__dq('[data-valet-line] small')?.textContent.includes('Distance limit'));
  const securityCountBefore=await text('[data-ac-cat="security"] summary small');
  assert.equal(await has('[data-valet-line] [data-ac="valet-open"]'),true,'One Valet line sits in Security & openings');
  assert.match(await text('[data-valet-line]'),/Valet.*Unlock · Openings · Distance limit 3 km/,'The line summarises the Valet settings');
  const notifyBefore=await page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length);
  await click('[data-ac="valet-open"]');await view('valet');
  for(const label of ['Unlock','Openings','Distance limit','Battery drop','Every 5% below the start. Not while charging.','Sent to the phones you chose in the Alert Center, only while Valet is active.']) assert.ok((await text('[data-ac-view="valet"]')).includes(label),'Editor shows '+label);
  await click('[data-ac-toggle="draft:battery"]');
  await click('[data-ac-set="distance_km"][data-v="5"]');
  await click('[data-ac="draft-save"]');await view('rules');
  await page.waitForFunction(()=>window.valetCalls?.length===1);
  assert.deepEqual(await page.evaluate(()=>window.valetCalls[0]),{unlock:true,openings:true,distance:true,distance_km:5,battery:true},'Save sends the checked options through valet_settings');
  assert.equal(await page.evaluate(()=>window.calls.filter(c=>c.op==='notifications_set').length),notifyBefore,'Saving Valet does not write the notification rules');
  assert.equal(await text('[data-ac-cat="security"] summary small'),securityCountBefore,'The Valet line is not counted in the group switch count');
  assert.match(await text('[data-valet-line]'),/Distance limit 5 km.*Battery drop/,'The line follows the saved settings');
  /* a preset and a notification save keep the Valet settings */
  await confirmWith(true);
  await click('[data-ac-preset="basic"]');
  await page.waitForFunction(n=>window.calls.filter(c=>c.op==='notifications_set').length>n,notifyBefore);
  await view('rules');
  assert.equal(await page.evaluate(()=>window.valetCalls.length),1,'The preset never calls valet_settings');
  assert.equal(await page.evaluate(()=>window.valetSettings.distance_km+' '+window.valetSettings.battery),'5 true','The preset leaves the Valet settings as they were');
  assert.equal(await page.evaluate(()=>JSON.stringify(window.localNotifications).includes('distance_km')),false,'Valet settings are not stored in the notification rules');
  await click('[data-ac="valet-open"]');await view('valet');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-set="distance_km"][data-v="5"]').getAttribute('aria-pressed')),'true','Reopening shows the saved distance limit');
  assert.equal(await page.evaluate(()=>window.__dq('[data-ac-toggle="draft:battery"]').checked),true,'Reopening shows the saved battery option');
  await click('[data-ac="draft-cancel"]');await view('rules');
  /* Valet on a car that counts miles: the line and the limit buttons show miles; the saved value stays km. */
  await page.evaluate(()=>{window.testHass.states['sensor.s05_total_odometer'].attributes.unit_of_measurement='mi';});
  await open('rules');
  await page.waitForFunction(()=>window.__dq('[data-valet-line] small')?.textContent.includes('Distance limit'));
  assert.match(await text('[data-valet-line]'),/Distance limit 3\.1 mi.*Battery drop/,'The Valet line shows the limit in the car\'s own unit');
  await click('[data-ac="valet-open"]');await view('valet');
  const mileButtons=await page.evaluate(()=>window.__dqa('[data-ac-view="valet"] [data-ac-set="distance_km"]').map(b=>[b.dataset.v,b.textContent]));
  assert.deepEqual(mileButtons,[['1','0.6 mi'],['2','1.2 mi'],['3','1.9 mi'],['5','3.1 mi'],['10','6.2 mi']],'The limit buttons show miles and keep the km value');
  await click('[data-ac-set="distance_km"][data-v="10"]');
  await click('[data-ac="draft-save"]');await view('rules');
  await page.waitForFunction(()=>window.valetCalls?.length===2);
  assert.equal(await page.evaluate(()=>window.valetCalls[1].distance_km),10,'The saved limit stays in km');
  assert.match(await text('[data-valet-line]'),/Distance limit 6\.2 mi/,'The line follows the saved limit in miles');
  await page.evaluate(()=>{window.testHass.states['sensor.s05_total_odometer'].attributes.unit_of_measurement='';});
  /* An inner page gives the list back where it was: Back, Cancel, Save, and the icon picker on the way. */
  {
   const size=page.viewportSize();await page.setViewportSize({width:390,height:560});
   await setSaved(PHONE,undefined);await open('rules');
   const top=()=>page.evaluate(()=>window.__dq('.cc-sheet .sh-body').scrollTop);
   const down=()=>page.evaluate(()=>{const b=window.__dq('.cc-sheet .sh-body');b.scrollTop=b.scrollHeight;return b.scrollTop;});
   for(const way of ['.cc-sheet [data-act="sheet-back"]','[data-ac="draft-cancel"]','[data-ac="draft-save"]']){
    const was=await down();assert.ok(was>50,'The rules list scrolls ('+was+')');
    await page.evaluate(()=>[...window.__dqa('[data-ac-rule]')].at(-1).click());await view('rule');
    assert.equal(await top(),0,'The inner page opens at its top');
    if(way.includes('draft-save'))await click('.ac [data-ac-view="rule"] [role="switch"]');
    await click(way);await view('rules');
    assert.equal(await top(),was,'The list is where it was after '+way);
   }
   await page.setViewportSize(size);
  }
  assert.equal(pageErrors.length,0,pageErrors.join(', '));
  console.log('PASS: Start here, Charge limit follow, live pages, presets, placeholder buttons and icon picker; mocked delivery only.');
 } finally {
  page.off('pageerror',onError);
  await page.evaluate(()=>{const p=document.querySelector('deepal-companion-panel');if(p?.__keepConfirm){p.confirmDialog=p.__keepConfirm;delete p.__keepConfirm;}delete window.localNotifications;delete window.testRecipients;delete window.hintDismissed;delete window.hintCalls;delete window.liveCalls;delete window.valetSettings;delete window.valetCalls;if(window.pageMocks){delete window.pageMocks.notifications_get;delete window.pageMocks.notifications_live_status_test;delete window.pageMocks.notifications_live_status_stop_test;delete window.pageMocks.valet_get;delete window.pageMocks.valet_settings;}}).catch(()=>{});
  await nav.close(page).catch(()=>{});
 }
};
