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
};
