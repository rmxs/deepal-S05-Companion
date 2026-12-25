const assert=require('assert');
/* The live charging curve refreshes while the card is scrolled on a phone: the page must stay where it is.
   Safari has no scroll anchoring, so anchoring is switched off here. */
module.exports=async page=>{
  await page.setViewportSize({width:390,height:640});
  await page.addStyleTag({content:'*{overflow-anchor:none!important}'});
  await page.evaluate(()=>{
    Object.assign(document.querySelector('#cards').style,{display:'block',padding:'0',margin:'0'});
    document.getElementById('mobile').style.cssText+=';display:block;width:370px';
    for(let n=document.querySelector('#cards');n&&n!==document.body;n=n.parentElement)for(const o of n.parentElement.children)if(o!==n&&!['SCRIPT','STYLE'].includes(o.tagName))o.style.display='none';
    for(const node of document.querySelector('#cards').children)if(node.id!=='mobile')node.style.display='none';
    window.views.mobile.hidden=(window.views.mobile.hidden||[]).filter(x=>x!=='curve');
    window.testHass.states['sensor.s05_charging_type']={state:'AC',attributes:{},last_changed:new Date().toISOString(),last_updated:new Date().toISOString()};
    const original=window.testHass.callWS;
    window.testHass.callWS=async m=>{
      if(m.type!=='history/history_during_period')return original(m);
      await new Promise(r=>setTimeout(r,150));
      const rows={};for(const id of m.entity_ids)rows[id]=[0,1,2,3,4,5].map(i=>({lu:(Date.now()-3600000+i*600000)/1000,s:id.includes('battery')?String(60+i):id.includes('dc_')?'0':String(10+i)}));
      return rows;
    };
    window.subscribers.forEach(fn=>fn({vehicle_id:'car'}));
  });
  const set=values=>page.evaluate(values=>{
    const now=new Date().toISOString(),states=window.testHass.states;
    for(const [id,value]of Object.entries(values))states[id]={attributes:{},...states[id],state:String(value),last_changed:now,last_updated:now};
    document.getElementById('mobile').hass={...window.testHass};
  },values);
  await set({'sensor.s05_ac_charge_current':16,'sensor.s05_charge_current':16,'sensor.s05_dc_charge_current':0,'binary_sensor.s05_charging':'on','binary_sensor.s05_charger_plugged':'on'});
  const card=page.locator('#mobile');
  await card.locator('.charging-curve-block .curve-chart').waitFor();
  await page.waitForTimeout(600);
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  await page.evaluate(()=>{
    const card=document.getElementById('mobile');
    new MutationObserver(()=>{window.__low=Math.min(window.__low,scrollY);}).observe(card.shadowRoot,{subtree:true,childList:true,attributes:true,characterData:true});
  });
  const steps=[
    ['new current reading',{'sensor.s05_ac_charge_current':15,'sensor.s05_charge_current':15}],
    ['new battery level',{'sensor.s05_battery_level':81}],
    ['charge type briefly unknown',{'sensor.s05_charging_type':'unknown'}],
    ['charge type back',{'sensor.s05_charging_type':'AC'}],
    ['current briefly unavailable',{'sensor.s05_ac_charge_current':'unavailable'}],
    ['current back',{'sensor.s05_ac_charge_current':15}],
    ['one zero reading',{'sensor.s05_ac_charge_current':0,'sensor.s05_charge_current':0}],
    ['current returns',{'sensor.s05_ac_charge_current':14,'sensor.s05_charge_current':14}],
  ];
  const moved=[];
  for(const [name,values]of steps){
    const before=await page.evaluate(()=>(window.__low=scrollY));
    assert(before>0,'The card is scrolled');
    await set(values);await page.waitForTimeout(500);
    const after=await page.evaluate(()=>({y:scrollY,low:window.__low}));
    if(after.low<before-1||Math.abs(after.y-before)>1)moved.push(`${name}: ${before} -> lowest ${after.low} -> ${after.y}`);
  }
  assert.deepEqual(moved,[],'The page moved while the live curve refreshed:\n'+moved.join('\n'));
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),0,'No vehicle command is ever sent');

  /* 2.1.4 review: a zoom kept from an earlier charge must not leave the plot empty when a new charge replaces the data */
  {
    const size=await page.viewportSize();
    await page.setViewportSize({width:390,height:760});
  const r=await page.evaluate(async()=>{
    const module=await import('/deepal_companion/frontend/charging-curve.js');
    const wrap=document.createElement('div');wrap.id='live';wrap.style.cssText='position:fixed;left:10px;top:10px;width:370px;z-index:2147483000;background:#232528;padding:8px';document.body.append(wrap);
    const states=window.testHass.states;let t=Date.now()-3600000;
    const readHass={states,companionRequest:async()=>({}),callWS:async m=>{if(m.type!=='history/history_during_period')return{};const rows={};const b=m.entity_ids.find(i=>i.endsWith('battery_level')),a=m.entity_ids.find(i=>i.endsWith('ac_charge_current')),d=m.entity_ids.find(i=>i.endsWith('dc_charge_current'));
      const k=window.__k||3600000;rows[b]=[{lu:t/1000,s:'20'},{lu:(t+k/3)/1000,s:'35'},{lu:(t+2*k/3)/1000,s:'55'},{lu:(t+k)/1000,s:'79'}];rows[a]=[{lu:t/1000,s:'8'},{lu:(t+k/6)/1000,s:'10'},{lu:(t+k/3)/1000,s:'16'},{lu:(t+2*k/3)/1000,s:'16'},{lu:(t+k)/1000,s:'0'}];rows[d]=[{lu:t/1000,s:'0'}];return rows;}};
    const card={_c:{charge_curve_gap:15,order:['curve']},_companion:'car',_previewMode:'live',_hass:readHass,_id:id=>'sensor.s05_'+id.replace('sensor.',''),_n:id=>Number(states[card._id(id)]?.state)||0,_s:id=>states[card._id(id)]?.state||''};
    const live=module.mountCurve(card,null,wrap);live.update();
    for(let i=0;i<50&&!wrap.querySelector('.curve-chart');i++)await new Promise(r=>setTimeout(r,100));await new Promise(r=>setTimeout(r,300));
    const svg=()=>wrap.querySelector('.curve-chart'),dom=()=>svg()?({start:+svg().dataset.start,end:+svg().dataset.end,len:wrap.innerHTML.length}):({none:true,html:wrap.innerHTML.slice(0,200)});
    const first=dom();if(first.none)return {first};const b=svg().getBoundingClientRect();
    for(let i=0;i<10;i++){svg().dispatchEvent(new WheelEvent('wheel',{deltaY:-200,ctrlKey:true,clientX:svg().getBoundingClientRect().x+20,clientY:b.y+b.height/2,bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,40));}
    await new Promise(r=>setTimeout(r,150));const zoomed=dom();
    /* a NEW charge, 2 h later, replaces the data (same car, sensor state changes) */
    window.__k=1500000;t=Date.now()-1500000;const ac=card._id('sensor.ac_charge_current');states[ac]={...(states[ac]||{}),state:String(Number(states[ac]?.state||0)+1)};
    live.update();await new Promise(r=>setTimeout(r,1500));const after=dom();

    wrap.remove();live.destroy();return {zoomed,after,dataStart:t,dataEnd:t+1500000};
  });
    assert(r.zoomed.end<r.dataStart,'the viewport was zoomed into the old charge');
    assert(r.after.start>=r.dataStart-1000&&r.after.end<=r.dataEnd+1000&&r.after.start<r.after.end,'a new charge shows whole again ('+JSON.stringify(r)+')');
    await page.setViewportSize(size);
  }

};
