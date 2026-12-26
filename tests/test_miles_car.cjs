/* A car whose odometer counts miles never shows a kilometre: every page and card window, in English and the four other languages.
   The distances the backend keeps in km (service, trips, expenses) are converted, the sensors' own numbers are not. The last pass is the same car
   in km: no mile anywhere. Mocked Home Assistant and backend, nothing is sent. Run: MILES_ONLY=1 node tests/test_browser.cjs */
const assert=require('assert'),nav=require('./cc_nav.cjs');
const KM=/kilomet|kilóm|quilom|χιλιομ|χιλιόμ|κιλομετ|chilom|contachil|(?<![\p{L}\p{N}_./-])km(?![\p{L}\p{N}_])/iu,MI=/(?<![\p{L}\p{N}_./])(?:mi|mph|miles?|mileage)(?![\p{L}\p{N}_])|Μίλια|μίλια|Meile|millas|Millaje|miglia/u;
/* data of the test page, not texts of the application: a stored message and a message template with its own placeholder */
const DATA=/^Battery 67%, range 81 km\.$/;
module.exports=async page=>{
  const collect=()=>page.evaluate(()=>{const out=[],stack=[document.body];
    while(stack.length){const n=stack.pop();
      if(n.nodeType===3){const t=n.nodeValue.replace(/\s+/g,' ').trim();if(t&&!['STYLE','SCRIPT'].includes(n.parentElement?.tagName))out.push(t);continue;}
      if(n.nodeType===1){if(['STYLE','SCRIPT'].includes(n.tagName))continue;for(const a of ['title','aria-label','placeholder','alt'])if(n.getAttribute(a))out.push(n.getAttribute(a));if((n.tagName==='TEXTAREA'||n.tagName==='INPUT')&&n.value)out.push(n.value);if(n.shadowRoot)stack.push(n.shadowRoot);}
      for(const c of n.childNodes||[])stack.push(c);}
    return out;});
  await page.addScriptTag({path:__dirname+'/page_mocks.js'});
  for(const l of ['el','de','es','it'])await page.addScriptTag({url:'/deepal_companion/frontend/lang/'+l+'.js'});
  await page.evaluate(()=>{
    const now=Date.now(),item=(id,name,o={})=>({id,name,category:'general',kinds:['service'],note:'',time_only:false,enabled:true,status:'ok',interval_km:20000,interval_months:24,factory_km:20000,factory_months:24,due_date:'2027-07-13',due_km:20000,remaining_days:221,remaining_km:16862,last_date:null,last_km:null,custom:false,source:'total',...o});
    const summary={status:'ok',item:'general_service',name:'Annual service',due_date:'2027-07-13',due_km:20000,remaining_days:221,remaining_km:16862,km_used:.2,days_used:.4,progress:.14,attention:0,counts:{due_soon:0,due:0,overdue:0,setup_required:0}};
    Object.assign(window.pageMocks,{
      maintenance_get:()=>({enabled:true,vehicle:{name:'Deepal S05',powertrain:'phev'},mileage:4523.9,unit:window.milesUnit,awd:false,summary,counts:summary.counts,today:'2026-12-05',currency:'GBP',severe_available:false,devices:[],
        history:[{id:'h1',date:'2026-07-01',km:3000,items:['general_service'],workshop:'',cost:null,notes:''}],history_total:1,history_offset:0,
        config:{awd:false,driving:'normal',initial:{mode:'new',date:'2025-07-13',km:0,completed:[]},notify:{enabled:true,days:[30],km:[1000],soon:true,due:true,overdue:true,complete:false,devices:[]}},
        categories:[{id:'general',name:'General service'}],item_names:{general_service:'Annual service',tyres:'Tyres'},items:[item('general_service','Annual service'),item('tyres','Tyres',{status:'overdue',due_km:4000,remaining_km:-523})],
        groups:[{key:'a',due_date:'2027-07-13',due_km:20000,time_only:false,status:'ok',remaining_days:221,remaining_km:16862,mileage_unavailable:false,items:['general_service']},{key:'b',due_date:null,due_km:4000,time_only:false,status:'overdue',remaining_days:null,remaining_km:-523,mileage_unavailable:false,items:['tyres']}],
        next_items:[{id:'general_service',name:'Annual service',kinds:['service'],status:'ok',due_date:'2027-07-13',due_km:20000,lead:true}]}),
      refuel_list:()=>({available:true,rows:[{id:'f1',t:now-864e5*3,litres:22,total:33,currency:'GBP',status:'confirmed',km:4100}],summary:{count:1,litres:22,cost:33,unpriced_count:0,average_price:1.5},total:null}),
      expenses_get:()=>({currency:'GBP',electricity:{sessions:1,paid_sessions:1,free_sessions:0,unpriced:0,energy:12,paid_energy:12,free_energy:0,cost:3,currency:'GBP',average_paid_price:.25},fuel:{count:1,litres:22,cost:33,unpriced:0,average_price:1.5,currency:'GBP'},
        total:{amount:36,unknown:0,complete:true,state:'priced',mixed:false,currency:'GBP',distance_km:1000,cost_per_km:.036,cost_per_mi:.0579},days:[]}),
    });
    window.milesService={status:'ok',item:'general_service',name:'Annual service',remaining_km:16862,remaining_days:200,km_used:.42,days_used:.45,due_km:20000,due_date:'2027-07-13',progress:.4,counts:{},next_items:[]};
    window.testHass.config.unit_system={...window.testHass.config.unit_system,length:'km'}; /* a British home: metric, only the car counts miles */
  });
  const pass=async(unit,language,ranges=unit)=>{
    await page.evaluate(([unit,language,ranges])=>{window.milesUnit=unit;const h=window.testHass;h.locale={...h.locale,language};h.language=language;
      for(const id of ['total_odometer','remaining_range','fuel_range']){const s=h.states['sensor.s05_'+id];h.states['sensor.s05_'+id]={...s,attributes:{...s.attributes,unit_of_measurement:id==='total_odometer'?unit:ranges}};}
      h.states={...h.states};document.querySelector('deepal-companion-panel')?.remove();
      const panel=document.createElement('deepal-companion-panel');document.querySelector('#panel').append(panel);panel.hass=h;
      for(const c of document.querySelectorAll('deepal-companion-card')){c.hass={...h};c._force?.();}
    },[unit,language,ranges]);
    const seen=new Map(),count={};let where='';
    const snap=async name=>{where=name;await page.waitForTimeout(250);const texts=await collect();count[name]=texts.length;for(const t of texts)if(!seen.has(t))seen.set(t,name);return texts;};
    await nav.ready?.(page);await page.waitForFunction(()=>!!document.querySelector('deepal-companion-panel')?.controlCenter);
    await snap('overview');
    for(const kind of ['maintenance','energy','fuel','diagnostics','activity','alerts','battery-history']){await nav.open(page,kind);
      if(kind==='maintenance')for(const tab of ['schedule','history','setup'])if(await page.evaluate(t=>{const f=r=>{const x=r.querySelector?.('[data-tab="'+t+'"][role=tab]');if(x)return x;for(const e of r.querySelectorAll?.('*')||[])if(e.shadowRoot){const y=f(e.shadowRoot);if(y)return y;}return null;};const b=f(document.querySelector('deepal-companion-panel'));b?.click();return !!b;},tab))await snap('maintenance '+tab);
      await snap(kind);await nav.close(page);}
    /* the rule editor: a threshold, a text with a range and the conditions with the odometer */
    await nav.deep(page);
    for(const rule of ['charge_done','battery_low','fuel_low']){await nav.open(page,'alerts');
      await page.waitForFunction(()=>!!window.__dq('.ac [data-ac-tab="rules"]')&&!window.__dq('.ac [aria-busy="true"]'),null,{timeout:15000});await page.evaluate(()=>window.__dq('[data-ac-tab="rules"]').click());
      await page.waitForFunction(id=>!!window.__dq('[data-ac-rule="'+id+'"]'),rule,{timeout:15000});await page.evaluate(id=>window.__dq('[data-ac-rule="'+id+'"]').click(),rule);
      await page.waitForFunction(()=>!!window.__dq('.ac [data-ac-view="rule"]'),null,{timeout:15000});await snap('rule '+rule);await nav.close(page);}
    await nav.studio(page);
    const tabs=await page.evaluate(()=>[...document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelectorAll('[data-tab]')].map(b=>b.dataset.tab));
    for(const tab of tabs){await page.evaluate(t=>document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelector('[data-tab="'+t+'"]').click(),tab);
      await page.waitForFunction(t=>{const s=document.querySelector('deepal-companion-panel').settings;return !s._tabLoading&&s.tab===t;},tab,{timeout:15000});
      await page.evaluate(()=>document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelectorAll('details').forEach(d=>{d.open=true;}));await snap('settings '+tab);}
    const tank=await page.evaluate(()=>document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelectorAll('[data-set="fuel_max"]').length);
    await nav.close(page);
    /* the card's own windows */
    for(const [name,set] of [['energy','_enSheet=true'],['range','_stSheet="__range"'],['service','_stSheet="__maintenance"'],['odometer','_stSheet="sensor.s05_total_odometer"'],['trips','_tripSheet=true'],['diagnostics','_diagSheet=true']]){
      await page.evaluate(s=>{const c=document.getElementById('tablet');c._compMaintenance=window.milesService;new Function('c','c.'+s)(c);c._force();},set);
      const shown=await snap('card '+name);if(name==='service')assert(shown.some(t=>(unit==='mi'?/10[.,]?478/:/16[.,]?862/).test(t)),language+' '+unit+': the service window shows the distance left');
      await page.evaluate(()=>{const c=document.getElementById('tablet');for(const k of ['_enSheet','_stSheet','_tripSheet','_diagSheet'])c[k]=false;c._stSheet=null;c._force();});}
    for(const [name,n] of Object.entries(count))assert(n>=20,language+' '+unit+': '+name+' rendered ('+n+' texts)');
    if(process.env.MILES_DUMP)console.log(language,'tabs',tabs.join(),'tank fields',tank);
    return seen;
  };
  const wrong=[],shownMi=[],report=(seen,rule,label)=>{for(const [t,where] of seen)if(rule.test(t)&&!DATA.test(t))wrong.push(label+' @'+where+': '+t);};
  const langs=(process.env.LANGS||(process.env.MILES_ONLY?'en,el,de,es,it':'en,el')).split(',');let words=0;
  for(const l of langs){const seen=await pass('mi',l);report(seen,KM,l+' miles car');const own=[...seen].filter(([t])=>MI.test(t));words+=own.length;shownMi.push(...own.map(([t,w])=>l+' @'+w+': '+t));
    if(l==='en'){const all=[...seen.keys()].join('\n');
      for(const [what,re] of [['the odometer is the car’s own number',/2,811/],['the next service in miles',/12,427/],['the service distance left',/10,478/],['the distance of the costs',/621 mi/]])assert(re.test(all),'miles car: '+what+' ('+re+')');
      assert(!/16,862|20,000 mi/.test(all),'no kilometre figure with a miles sign');}}
  if(process.env.MILES_DUMP)console.log(shownMi.join('\n')+'\n--- wrong\n'+wrong.join('\n'));
  assert.equal(wrong.length,0,wrong.length+' text(s) name kilometres on a miles car:\n'+wrong.slice(0,60).join('\n'));
  assert(words>=langs.length*8,'the miles are written out ('+words+' texts)');
  /* Only the odometer was changed: the ranges still come in km from their own sensors and are converted, and the limit of "Low fuel" with them. */
  {const seen=await pass('mi','en','km'),all=[...seen.keys()],has=(what,re)=>assert(all.some(t=>re.test(t)),'only the odometer in miles: '+what+' ('+re+')');
    report(seen,KM,'only the odometer in miles');assert.equal(wrong.length,0,wrong.length+' text(s) name kilometres when only the odometer counts miles:\n'+wrong.slice(0,60).join('\n'));
    has('the electric range, 95 km',/^59$/);has('the petrol range, 498 km',/^309$/);has('both together, 593 km',/^368$/);has('the limit of 50 km',/\b31 (mi|miles)\b/);has('the full tank, 940 km',/584/);}
  report(await pass('km','en','mi'),/(?<![\p{L}\p{N}_./])(?:mi|mph|miles?)(?![\p{L}\p{N}_])/u,'km car with ranges in miles');
  report(await pass('km','en'),/(?<![\p{L}\p{N}_./])(?:mi|mph|miles?)(?![\p{L}\p{N}_])/u,'km car');
  assert.equal(wrong.length,0,'a km car never shows a mile:\n'+wrong.join('\n'));
  /* The odometer changed from km to miles and back: what only the recorder kept is converted too, never dropped and never drawn in the wrong unit. */
  const merged=await page.evaluate(async()=>{const card=document.getElementById('mobile'),id='sensor.s05_total_odometer',h=window.testHass,t=1797573000,ws=h.callWS;
    const k=1/1.609344,recorder=[{lu:t-60,s:'4490'},{lu:t,s:'4500'},{lu:t+300,s:'unavailable'},{lu:t+400,s:'4501'},{lu:t+599.9996,s:'2797'}],archive={[id]:[{lu:t,s:'2796.17'},{lu:t+600,s:'2797'}],_unit_spans:{[id]:[[null,t,t,t+600,k]]}};
    card.hass={...h,callWS:m=>m.type==='history/history_during_period'?Promise.resolve({[id]:recorder}):m.op==='history'?Promise.resolve(window.unitKept?{[id]:[]}:archive):ws.call(h,m)};
    const read=async()=>(await card._hass.callWS({type:'history/history_during_period',entity_ids:[id],start_time:new Date((t-60)*1000).toISOString(),end_time:new Date((t+900)*1000).toISOString()}))[id].map(r=>r.s);
    const changed=await read();window.unitKept=true;const kept=await read();card.hass={...h};return {changed,kept};});
  assert.deepEqual(merged,{changed:['2789.957','2796.17','unavailable','2797'],kept:['4490','4500','unavailable','4501','2797']},'every reading in miles, also the one only the recorder has');
  const back=await page.evaluate(()=>window.__DEEPAL_COMPANION_HISTORY.convert([[10,'327'],[20,'203.188'],[29,'200'],[29.9996,'327'],[40,'326']].map(([lu,s])=>({lu,s})),[[10,20,20,30,1.609344]],r=>r.lu).map(r=>r.s));
  assert.deepEqual(back,['327','326.999','327','326'],'back in km: only the minutes in miles are converted, everything before stays');
  /* The Studio's preview and the line under the lock, with only the odometer in miles. */
  const only=await page.evaluate(()=>{const h=window.testHass,states=structuredClone(h.states),put=(id,s,u)=>{states[id]={...(states[id]||{entity_id:id}),state:s,attributes:{...(states[id]?.attributes||{}),unit_of_measurement:u}};};
    put('sensor.s05_total_odometer','2164.73295951642','mi');put('sensor.s05_remaining_range','119','km');put('sensor.s05_fuel_range','327','km');
    const c=window.__DEEPAL_COMPANION_UI.preview({...h,states},{vehicle_id:'car',view_id:'mobile'},{prefix:'s05'}),run=(...s)=>c._runStart(s.map((x,i)=>({lu:i+1,s:x}))).since;
    return {ranges:['sensor.remaining_range','sensor.fuel_range'].map(k=>Math.round(c._n(k))),unit:run('2160','2164.733','2164.73295951642'),driven:run('2164.733','2164.8'),lock:run('unlocked','locked','unavailable','locked')};});
  assert.deepEqual(only,{ranges:[74,203],unit:2000,driven:2000,lock:2000},'the preview converts the ranges, and a new unit is not a drive');
  console.log('PASS: a miles car shows no kilometre on any page ('+langs.length+' languages, '+words+' texts in miles), a km car no mile.');
};
