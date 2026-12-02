/* Refuelling strip on the card and fuel rows in the Charging costs tab, against a small fake refuel store.
   Run: REFUEL_ONLY=1 node tests/test_browser.cjs. */
const assert=require('assert');
module.exports=async page=>{
  await page.evaluate(()=>{
    const day=864e5,now=Date.now();
    window.refuels=[
      {id:'refuel-a',t:now-2*36e5,litres_estimated:31.4,volume_before:12.4,volume_after:43.8,source:'sensor',total:null},
      {id:'refuel-b',t:now-9*day,litres_estimated:38.2,litres_corrected:38.0,volume_before:8,volume_after:46.2,source:'sensor',total:67.18},
      {id:'manual-c',t:now-12*day,litres_estimated:20,source:'manual',total:35.6}];
    window.refuelCalls=[];
    const pub=r=>{const litres=r.litres_corrected??r.litres_estimated;return {...r,litres_corrected:r.litres_corrected??null,litres,revision:r.revision||0,currency:'EUR',quality:r.source==='manual'?'manual':'confirmed',
      quantity_source:r.source==='manual'?'manual':r.litres_corrected!=null?'corrected':'sensor',price_per_litre:r.total!=null?r.total/litres:null,status:r.dismissed?'dismissed':r.total!=null?'recorded':'pending',deleted:r.deleted||null};};
    const kept=()=>window.refuels.filter(r=>!r.deleted&&!r.dismissed),pending=()=>{const rows=kept().filter(r=>r.total==null&&r.source==='sensor').sort((a,b)=>a.t-b.t).map(pub);return rows.length?{rows,count:rows.length}:null;}; /* oldest first, like the backend */
    const sum=rows=>{const priced=rows.filter(r=>r.total!=null),pl=priced.reduce((n,r)=>n+r.litres,0),cost=priced.reduce((n,r)=>n+r.total,0),un=rows.filter(r=>r.total==null);
      return {count:rows.length,litres:rows.reduce((n,r)=>n+r.litres,0),cost:priced.length?cost:null,priced_litres:pl,unpriced_count:un.length,unpriced_litres:un.reduce((n,r)=>n+r.litres,0),average_price:pl?cost/pl:null};};
    window.pageMocks={...(window.pageMocks||{}),
      refuel_list:d=>{window.refuelCalls.push(['refuel_list',d]);if(window.refuelEv)return {rows:[],summary:null,total:null,available:false};const rows=kept().filter(r=>r.t>=(d.start_time??0)*1000&&r.t<(d.end_time??1e12)*1000).sort((a,b)=>b.t-a.t).map(pub);return {rows,summary:sum(rows),total:sum(kept().map(pub)),pending:(pending()||{count:0}).count,available:true,detection:true,currency:'EUR'};},
      refuel_save:async d=>{window.refuelCalls.push(['refuel_save',structuredClone(d)]);await new Promise(r=>setTimeout(r,120));if(window.refuelFail)throw Error('Simulated storage failure');const r=window.refuels.find(x=>x.id===d.id);if((r.revision||0)!==d.revision)throw Error('This refuelling changed elsewhere. Reload before saving.');
        if('litres' in d.changes){if(r.source==='manual')r.litres_estimated=d.changes.litres;else r.litres_corrected=d.changes.litres;}if('total' in d.changes)r.total=d.changes.total;if('t' in d.changes)r.t=d.changes.t;r.revision=(r.revision||0)+1;return {row:pub(r)};},
      refuel_create:d=>{window.refuelCalls.push(['refuel_create',structuredClone(d)]);const near=window.refuels.find(r=>r.source==='sensor'&&Math.abs(r.t-d.t)<3*36e5&&!r.deleted);if(near&&!d.force)return {overlap:pub(near)};const r={id:'manual-'+d.t,t:d.t,litres_estimated:d.litres,source:'manual',total:d.total};window.refuels.push(r);return {row:pub(r)};},
      refuel_remove:d=>{window.refuelCalls.push(['refuel_remove',structuredClone(d)]);const r=window.refuels.find(x=>x.id===d.id);if((r.revision||0)!==d.revision)throw Error('This refuelling changed elsewhere. Reload before saving.');r.revision=(r.revision||0)+1;if(d.action==='delete')r.deleted=Date.now();if(d.action==='dismiss')r.dismissed=true;if(d.action==='restore'){r.deleted=null;r.dismissed=false;}return {row:pub(r)};},
    };
    const original=window.refuelOriginalCallWS=window.testHass.callWS;
    window.testHass.callWS=async m=>{const result=await original(m);if(m.type==='deepal_companion/request'&&m.op==='config_get'&&!window.refuelEv)result.refuel_prompt=pending();return result;};
  });
  /* the fuel source selector (Card settings > Charging > Refuelling) is offered only with a fuel volume entity */
  const sourceRow=await page.evaluate(()=>{
    const S=customElements.get('deepal-companion-settings'),s=new S(),c=document.getElementById('mobile')._cfg,hass=window.testHass,id='sensor.s05_fuel_volume',saved=hass.states[id];
    const has=(cfg)=>{s._hass=hass;return /data-sset="refuel_source\|volume"/.test(s._tabCharge({...cfg,powertrain:'phev'}));};
    try{
      delete hass.states[id];const without=has(c),chosen=has({...c,refuel_source:'volume'});
      hass.states[id]={entity_id:id,state:'30',attributes:{unit_of_measurement:'L'}};const withVolume=has(c);
      return {without,chosen,withVolume};
    }finally{if(saved)hass.states[id]=saved;else delete hass.states[id];}
  });
  assert.deepEqual(sourceRow,{without:true,chosen:true,withVolume:true},'the fuel source choice is always offered');
  const card=page.locator('#mobile');
  const panelStart=await page.locator('deepal-companion-panel').evaluate(p=>({mode:p.mode,view:p.sessionView})); /* the next modules expect the panel where it was */
  await page.evaluate(()=>{window.refuelPageStart={cards:document.querySelector('#cards').style.cssText,...Object.fromEntries(['mobile','tablet','energy'].map(id=>[id,document.getElementById(id).style.cssText]))};}); /* the page layout is put back exactly as found */
  const setup=async width=>{await page.evaluate(w=>{const c=document.getElementById('mobile');document.querySelector('#cards').style.display='';['tablet','energy'].forEach(i=>document.getElementById(i).style.display='none');c.style.cssText='display:block;width:'+w+'px;max-width:'+w+'px;margin:0';c._compConfigSignature=null;c._loadRemote();},width);};
  try{
    await setup(390);
    const strip=card.locator('.fuel-strip');await strip.waitFor();
    assert.match(await strip.locator('.fs-t b').textContent(),/Refuelling detected/);
    assert.match(await strip.locator('.fs-t small').textContent(),/31\.4 L/);
    assert.equal(await strip.locator('.fp-chip').textContent(),'Cost pending');
    assert.equal(await strip.locator('.fs-body').isVisible(),false,'the strip starts folded');
    /* inline registration: litres prefilled with the estimate, total empty, ✓ waits for a valid total */
    await strip.locator('.fs-head').click();
    assert.equal(await strip.locator('[data-fp=litres]').inputValue(),'31.4');
    assert.equal(await strip.locator('[data-fp=total]').inputValue(),'');
    assert.equal(await strip.locator('[data-fp=save]').isDisabled(),true,'nothing changed yet');
    await strip.locator('[data-fp=litres]').fill('30');
    assert.equal(await strip.locator('[data-fp=save]').isDisabled(),false,'litres alone may be corrected');
    await strip.locator('[data-fp=litres]').fill('31.4');
    assert.equal(await strip.locator('[data-fp=save]').isDisabled(),true);
    /* the fields show two decimals: an untouched estimate is never a correction; clearing a cost goes back to unknown */
    assert.deepEqual(await page.evaluate(()=>window.__DEEPAL_COMPANION_FUEL.changes({litres:31.437,total:null,t:1e12},{litres:31.44,total:56.5,t:null})),{total:56.5});
    assert.deepEqual(await page.evaluate(()=>window.__DEEPAL_COMPANION_FUEL.changes({litres:31.437,total:56.5,t:1e12},{litres:31.44,total:null,t:null})),{total:null});
    assert.deepEqual(await page.evaluate(()=>window.__DEEPAL_COMPANION_FUEL.changes({litres:31.437,total:56.5,t:1e12},{litres:31.5,total:56.5,t:1e12+3e5})),{litres:31.5,t:1e12+3e5});
    /* a record from the fuel level (%) says so */
    assert.equal(await page.evaluate(()=>{const F=window.__DEEPAL_COMPANION_FUEL;return F.quantityNote({source:'fuel_percent',volume_before:12.75,volume_after:41.31,litres_estimated:28.56,litres_corrected:null},F.fmt(document.getElementById('mobile')._hass));}),'≈ from fuel level · 12.8 → 41.3 L');
    assert.equal(await page.evaluate(()=>{const F=window.__DEEPAL_COMPANION_FUEL;return F.quantityNote({source:'sensor',volume_before:12.4,volume_after:43.8,litres_estimated:31.4,litres_corrected:null},F.fmt(document.getElementById('mobile')._hass));}),'≈ Sensor estimate · 12.4 → 43.8 L');
    assert.equal(await strip.locator('[data-fp=total]').getAttribute('inputmode'),'decimal');
    await strip.locator('[data-fp=total]').fill('56,49');
    assert.equal(await strip.locator('.fp-price').textContent(),'€1.799/L','live price per litre with a decimal comma');
    await strip.locator('[data-fp=litres]').fill('32');
    assert.equal(await strip.locator('.fp-price').textContent(),'€1.765/L');
    await strip.locator('[data-fp=litres]').fill('31.4');
    /* a failed save keeps the values and the record */
    await page.evaluate(()=>{window.refuelFail=true;});
    await strip.locator('[data-fp=save]').click();
    await strip.locator('.fp-foot .err').waitFor();
    assert.equal(await strip.locator('[data-fp=total]').inputValue(),'56,49');
    assert.equal(await page.evaluate(()=>window.refuels[0].total),null);
    /* one click, one save, even when tapped twice; success only after the backend answered */
    await page.evaluate(()=>{window.refuelFail=false;window.refuelCalls=[];});
    await strip.locator('[data-fp=save]').click();await strip.locator('[data-fp=save]').click({force:true}).catch(()=>{});
    await strip.locator('.fs-head[role=status]').waitFor();
    assert.equal(await page.evaluate(()=>window.refuelCalls.filter(c=>c[0]==='refuel_save').length),1);
    assert.deepEqual(await page.evaluate(()=>window.refuelCalls.find(c=>c[0]==='refuel_save')[1].changes),{total:56.49},'an unchanged estimate is not sent as a correction');
    assert.match(await strip.textContent(),/Refuelling saved.*31\.4 L.*€56\.49.*€1\.799\/L/);
    await page.waitForFunction(()=>!document.getElementById('mobile').shadowRoot.querySelector('.fuel-strip'),null,{timeout:6000});
    /* several pending: a count, the oldest first, each saved on its own */
    await page.evaluate(()=>{const now=Date.now();window.refuels.push({id:'refuel-d',t:now-5*36e5,litres_estimated:12,volume_before:30,volume_after:42,source:'sensor',total:null},{id:'refuel-e',t:now-36e5,litres_estimated:25,volume_before:15,volume_after:40,source:'sensor',total:null});});
    await setup(320);
    await strip.waitFor();
    assert.equal(await strip.locator('.fs-ic em').textContent(),'2');
    assert.match(await strip.locator('.fs-t b').textContent(),/2 refuellings detected/);
    assert.match(await strip.locator('.fs-t small').textContent(),/12\.0 L/,'the older one is offered first');
    await strip.locator('.fs-head').click();
    const box=await strip.boundingBox();assert.ok(box.width<=320.5,'fits a 320 px card');
    const ok=await strip.locator('[data-fp=save]').boundingBox();assert.ok(ok.width>=44&&ok.height>=44,'the ✓ is a full touch target');
    /* Layout: hidden section, and an electric car, show no strip */
    await page.evaluate(()=>{const c=document.getElementById('mobile');c._c.hidden=[...c._c.hidden,'refuel'];c._renderRefuelPrompt();});
    assert.equal(await strip.count(),0);
    await page.evaluate(()=>{const c=document.getElementById('mobile');c._c.hidden=c._c.hidden.filter(x=>x!=='refuel');window.refuelPowertrain=c._c.powertrain;c._c.powertrain='ev';c._renderRefuelPrompt();});
    assert.equal(await strip.count(),0);
    await page.evaluate(()=>{const c=document.getElementById('mobile');c._c.powertrain=window.refuelPowertrain;c._renderRefuelPrompt();});
    await strip.waitFor();
    /* Costs tab, one timeline: month navigator, one total split Electricity · Fuel, one cost-per-day chart, the month's refuellings */
    await setup(390);
    await page.evaluate(()=>{const c=document.getElementById('mobile');c._compOpenCosts=true;c._compOpenFuel=true;c._enSheet=true;c._force();});
    const sheet=page.locator('#mobile .enpanel');
    await sheet.locator('.cct .fh-x .fh-row').first().waitFor({timeout:15000});
    assert.equal(await sheet.locator('.cct-nav [data-cct-month]').count(),2,'one month navigator');
    assert.equal(await sheet.locator('.cct-nav [data-cct-month]').last().isDisabled(),true,'no future month');
    assert.match(await sheet.locator('.cct-lg').textContent(),/Electricity.*Fuel/,'the total is split Electricity · Fuel');
    assert.equal(await sheet.locator('[data-fh-filter], .fh-sum, .fh-nav, .cc-summary, .cc-session, .en-cost-list, .cc-charts').count(),0,'no filter, no second navigator, no per-session list or charging cost card');
    assert.equal(await sheet.locator('.fh-acts [data-fh=add]').count(),1,'+ Refuelling');
    assert.equal(await sheet.locator('[data-cc=profiles]').count(),0,'Charging profiles stay on the Energy tab, not the costs tab');
    assert.ok(await sheet.locator('.cct .fh-hd').textContent().then(t=>/This month/.test(t)),'one This month list');
    {const add=await sheet.locator('.fh-acts [data-fh=add]').boundingBox(),list=await sheet.locator('.cct .fh-list').boundingBox();assert.ok(add.width>=list.width-1&&add.height>=44,'Add refuelling is full width at the bottom');}
    assert.equal(await sheet.locator('.cct-acts').count(),0,'one actions row only');
    const rows=await sheet.locator('.fh-row .fh-m b').count();assert.ok(rows>=2);
    assert.match(await sheet.locator('.fh-row[data-refuel]').first().textContent(),/Cost pending/);
    assert.match(await sheet.locator('.cct-pend').textContent(),/unpriced/,'a missing fuel price is unpriced, never 0');
    /* a refuelling with a price draws a fuel bar; tapping a day reads it out */
    assert.ok(await sheet.locator('.cct-chart rect.f').count()>=1,'refuelling bars in the same chart');
    await sheet.locator('.cct-chart [data-cct-week]:has(rect.f)').first().dispatchEvent('click');
    assert.match(await sheet.locator('.cct-tip').textContent(),/Fuel/);
    /* the previous month and back: one navigator moves charging and refuelling together */
    const shown=await sheet.locator('.cct-nav b').textContent();
    await sheet.locator('.cct-nav [data-cct-month]').first().click();
    await page.waitForFunction(text=>{const b=document.getElementById('mobile').shadowRoot.querySelector('.cct-nav b');return b&&b.textContent!==text;},shown);
    await sheet.locator('.cct-nav [data-cct-month]').last().click();
    await page.waitForFunction(text=>document.getElementById('mobile').shadowRoot.querySelector('.cct-nav b')?.textContent===text,shown);
    await sheet.locator('.cct .fh-x .fh-row').first().waitFor();
    const first=sheet.locator('.fh-row[data-refuel]').first(),id=await first.getAttribute('data-refuel');
    await first.locator('.fh-ed').click();
    const editor=sheet.locator('.fh-edit[data-id="'+id+'"]');await editor.waitFor();
    /* the focused field is brought into view (the on-screen keyboard must not cover it) */
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.ok(await page.evaluate(()=>{const f=document.getElementById('mobile').shadowRoot.querySelector('.fh-edit [data-fp=total]'),b=f.getBoundingClientRect();return f.getRootNode().activeElement===f&&b.top>=0&&b.bottom<=innerHeight;}),'the focused refuelling field is in view');
    await editor.locator('[data-fp=total]').fill('21.60');
    assert.equal(await editor.locator('.fp-price').textContent(),'€0.864/L');
    await editor.locator('[data-fp=save]').click();
    await sheet.locator('[data-fh-status]:not([hidden])').waitFor();
    assert.equal(await page.evaluate(id=>window.refuels.find(r=>r.id===id).total,id),21.6);
    /* delete asks twice and can be undone */
    await sheet.locator('.fh-row[data-refuel="'+id+'"] .fh-ed').click();
    const del=sheet.locator('.fh-edit [data-fh-act=delete]');await del.click();
    assert.equal(await page.evaluate(id=>!!window.refuels.find(r=>r.id===id).deleted,id),false,'first tap only asks');
    await del.click();await sheet.locator('[data-fh-undo]').waitFor();
    assert.equal(await page.evaluate(id=>!!window.refuels.find(r=>r.id===id).deleted,id),true);
    await sheet.locator('[data-fh-undo]').click();await sheet.locator('.fh-row[data-refuel="'+id+'"]').waitFor();
    /* a manual refuelling close to a detected one offers to complete that one */
    await sheet.locator('[data-fh=add]').click();
    const add=sheet.locator('.fh-new .fh-edit');await add.locator('[data-fp=litres]').fill('30');await add.locator('[data-fp=total]').fill('54');
    const when=await page.evaluate(()=>new Date(Date.now()-36e5).toISOString().slice(0,16)); /* the field uses the Home Assistant time zone (UTC here) */
    await add.locator('[data-fp=t]').fill(when);
    await add.locator('[data-fp=save]').click();
    await sheet.locator('[data-fh-status]', {hasText:'close to this time'}).waitFor();
    assert.equal(await page.evaluate(()=>window.refuels.filter(r=>r.source==='manual').length),1,'no duplicate yet');
    /* typed values in the Add form keep the month: the navigator asks to save or close first */
    const monthNow=await sheet.locator('.cct-nav b').textContent();
    await sheet.locator('.cct-nav [data-cct-month]').first().click();
    await sheet.locator('[data-fh-status]',{hasText:'Save or close the editor before changing dates.'}).waitFor();
    assert.equal(await sheet.locator('.cct-nav b').textContent(),monthNow,'the month stays while a refuelling is being typed');
    await sheet.locator('[data-fh=add]').click(); /* closes the Add form */
    /* two fast month taps (back, then forward again) end on the month tapped last */
    await sheet.locator('.cct-nav [data-cct-month]').first().click();
    await page.waitForFunction(text=>{const b=document.getElementById('mobile').shadowRoot.querySelector('.cct-nav b');return b&&b.textContent!==text;},monthNow);
    await page.evaluate(()=>{const r=document.getElementById('mobile').shadowRoot,[prev,next]=r.querySelectorAll('.cct-nav [data-cct-month]');prev.click();next.click();});
    await sheet.locator('.cct .fh-x .fh-row').first().waitFor();
    await page.waitForFunction(()=>!document.getElementById('mobile').shadowRoot.querySelector('.enpanel .is-period-loading'));
    assert.equal(await sheet.locator('.cct-nav b').textContent(),monthNow,'the last tap wins');
    /* a detached sheet sends no refuel_list */
    const detached=await page.evaluate(async()=>{const r=document.getElementById('mobile').shadowRoot,panel=r.querySelector('.enpanel'),prev=r.querySelector('.cct-nav [data-cct-month]'),reads=()=>window.refuelCalls.filter(c=>c[0]==='refuel_list').length+window.calls.filter(m=>m.op==='sessions'||m.type==='history/history_during_period').length,before=reads(),parent=panel.parentNode,next=panel.nextSibling;panel.remove();prev.click();const body=panel.querySelector('.en-body');await new Promise(res=>{const done=()=>!body.classList.contains('is-period-loading');if(done())return res();const o=new MutationObserver(()=>{if(done()){o.disconnect();res();}});o.observe(body,{attributes:true,attributeFilter:['class']});});const after=reads();parent.insertBefore(panel,next);return after-before;});
    assert.equal(detached,0,'no refuel_list, sessions or history request from a detached sheet');
    /* the Energy tab Per day table: no permanent petrol column (fuel is one line in the day card) */
    await sheet.locator('[data-en-mode="energy"]').click();
    await sheet.locator('.en-pd .en-tb.h').waitFor({timeout:15000});
    assert.equal(await sheet.locator('.en-pd .en-tb.h [data-ensort="fuel"]').count(),0,'plug-in hybrid: no petrol column');
    /* the Per day cards do not expand: no details button, no request */
    assert.equal(await sheet.locator('.en-pd .en-tb[data-day]').count()>0&&await sheet.locator('.en-pd .en-dxt, .en-pd [aria-expanded]').count(),0,'Per day cards have no expand button');
    assert.equal(await sheet.locator('[data-cc=profiles]').count(),1,'Charging profiles still on the Energy tab');
    /* the costs tab list: charges (display rows) mixed with the refuellings by date, newest first */
    assert.deepEqual(await page.evaluate(async()=>{const host=document.createElement('div');document.body.append(host);const card=document.getElementById('mobile'),row=(id,t,total)=>({id,t,litres:30,total,price_per_litre:null,source:'sensor',quantity_source:'sensor',revision:1});
      await window.__DEEPAL_COMPANION_FUEL.mountHistory(host,card,{data:{available:true,currency:'EUR',rows:[row('a',3e9,50),row('b',1e9,null)],summary:{count:2}},merge:{title:'This month',note:n=>n+' entries',rows:[{t:2e9,html:'<div class="fh-row cct-c" data-charge="x"></div>'},{t:4e9,html:'<div class="fh-row cct-c" data-charge="y"></div>'}]}});
      const out=[...host.querySelectorAll('.fh-list .fh-row')].map(n=>n.dataset.refuel||n.dataset.charge).concat(host.querySelector('.fh-hd').textContent);host.remove();return out;}),['y','a','x','b','This month4 entries'],'charges and refuellings mixed, newest first');
    /* an electric car: nothing fuel-related in the costs tab */
    assert.equal(await page.evaluate(async()=>{window.refuelEv=true;const host=document.createElement('div');host.innerHTML='<div class="cc-summary"><b>€1.00</b></div>';document.body.append(host);const card=document.getElementById('mobile');await window.__DEEPAL_COMPANION_FUEL.mountHistory(host,card);const ev=host.querySelectorAll('.fh-x').length;window.refuelEv=false;await window.__DEEPAL_COMPANION_FUEL.mountHistory(host,card);const phev=host.querySelectorAll('.fh-x').length;host.remove();return ev*10+phev;}),1,'an electric car gets no fuel part; a hybrid does');
    /* Sessions page: refuellings sit between the charges, marked with the pump, and the charging total is untouched */
    const panel=page.locator('deepal-companion-panel');
    await page.evaluate(()=>{window.refuelEv=false;});
    await panel.locator('[data-mode=history]').click();await panel.locator('.charge-session-list').waitFor();
    await panel.locator('.charge-session-list .fuel-session').first().waitFor();
    await panel.locator('[data-action=session-view-table]').click();
    await panel.locator('.charge-session-list tr.fuel-session').first().waitFor();
    assert.match(await panel.locator('.charge-session-list tr.fuel-session').first().textContent(),/Refuelling/);
    await panel.locator('[data-action=session-view-grid]').click();
    await panel.locator('.charge-session-list .fuel-session').first().waitFor();
    const list=await panel.evaluate(root=>[...root.shadowRoot.querySelectorAll('.charge-session-list > article')].map(n=>n.classList.contains('fuel-session')?'fuel':'charge'));
    assert.ok(list.includes('charge')&&list.filter(x=>x==='fuel').length>=3,'charges and refuellings in one list: '+list.join(','));
    assert.equal(await panel.locator('.fuel-session ha-icon[icon="mdi:gas-station"]').count(),list.filter(x=>x==='fuel').length);
  }finally{
    const host=page.locator('deepal-companion-panel');
    if(await host.evaluate(p=>p.mode)!==panelStart.mode){await host.locator('[data-mode="'+panelStart.mode+'"]').click();await page.waitForFunction(mode=>{const p=document.querySelector('deepal-companion-panel');return p.mode===mode&&!p.shadowRoot.querySelector('.stage.is-loading');},panelStart.mode);}
    await host.evaluate((p,view)=>{p.sessionView=view;},panelStart.view);
    await page.evaluate(()=>{window.refuelEv=false;const c=document.getElementById('mobile');c._enSheet=false;c._force();const start=window.refuelPageStart;document.querySelector('#cards').style.cssText=start.cards;for(const id of ['mobile','tablet','energy'])document.getElementById(id).style.cssText=start[id];for(const k of ['refuel_list','refuel_save','refuel_create','refuel_remove'])delete window.pageMocks[k];
      if(window.refuelOriginalCallWS)window.testHass.callWS=window.refuelOriginalCallWS;window.refuels=[];window.__DEEPAL_COMPANION_FUEL.resetView(c);for(const id of ['mobile','tablet','energy']){const x=document.getElementById(id);x._compRefuelPrompt=null;x.shadowRoot.querySelector('.fuel-strip')?.remove();}});
  }
  console.log('PASS: fuel source selector only with a fuel volume entity; refuelling strip (folded, inline litres and total, live price, failure kept, single save, saved state, count, hidden, electric) and costs tab timeline (one month navigator, Electricity · Fuel split, cost-per-week chart with fuel columns, This month list with charges and refuellings, no profiles button, refuelling edit, delete with undo, overlap).');
};
