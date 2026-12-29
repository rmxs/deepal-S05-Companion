const assert=require('assert');
module.exports=async page=>{
  await require('./cc_nav.cjs').studio(page);
  const state=await page.evaluate(()=>{
    const panel=document.querySelector('deepal-companion-panel'),widget=panel.settings;
    window.tileSettingsBefore=structuredClone(widget._cfg);
    widget._setTab('look');
    return {anyTileColourSetting:!!widget.shadowRoot.querySelector('[data-sset^="tile_icons|"],[data-set="tile_icon_color"]')};
  });
  assert.equal(state.anyTileColourSetting,false,'The tile icon colour settings are gone: the icons follow the theme colour');
  await page.evaluate(()=>document.querySelector('deepal-companion-panel').settings._setTab('layout'));
  const first=await page.evaluate(()=>document.querySelector('deepal-companion-panel').settings._cfg.info_order.slice(0,2));
  await page.evaluate(id=>document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelector('[data-mv="info|'+id+'|1"]').click(),first[0]);
  await page.waitForFunction(id=>document.querySelector('deepal-companion-panel').settings._cfg.info_order[0]===id,first[1]);
  // Custom rows use the saved array order, on both Info and Diagnostics lists.
  for(const key of ['info_custom']){
    await page.evaluate(key=>{const widget=document.querySelector('deepal-companion-panel').settings;widget.onPatch({[key]:[{entity:'sensor.s05_battery_level',label:'First',icon:'battery'},{entity:'sensor.s05_inside_temperature',label:'Second',icon:'thermo'}]});},key);
    await page.waitForFunction(key=>document.querySelector('deepal-companion-panel').settings._cfg[key]?.length===2,key);
    await page.evaluate(key=>{const widget=document.querySelector('deepal-companion-panel').settings;widget._setTab('layout');widget.shadowRoot.querySelector('[data-mv="'+key+'|0|1"]').click();},key);
    await page.waitForFunction(key=>document.querySelector('deepal-companion-panel').settings._cfg[key][0].label==='Second',key);
  }
  await page.evaluate(()=>{const widget=document.querySelector('deepal-companion-panel').settings,old=window.tileSettingsBefore;widget.onPatch(Object.fromEntries(['info_order','info_custom'].map(k=>[k,old[k]])));});
  await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').pending);
  // Number chips: a tap chooses a value; only a pressed value calls set_value (mocked services).
  const chip=await page.evaluate(async()=>{
    const card=document.createElement('deepal-companion-card'),calls=[],base=window.testHass;
    const num=(state,extra)=>({state,attributes:{min:1,max:255,step:1,...extra}});
    card.setConfig({type:'custom:deepal-companion-card',vehicle_id:'car',view_id:'mobile'});
    document.body.append(card);
    card.hass={...base,states:{...base.states,'number.ev_charger_charging_current':num('16',{unit_of_measurement:'A'}),'input_number.free':num('5',{min:0,max:10,step:0.5})},callService:(d,s,data)=>{calls.push([d,s,data]);return Promise.resolve();}};
    for(let i=0;i<100&&!card._built;i++)await new Promise(r=>setTimeout(r,50));
    card._c={...card._c,info_custom:[{entity:'number.ev_charger_charging_current',tap_action:{action:'choose-value',values:[6,10,16,32,400]}},{entity:'input_number.free'}]};card._force();
    const root=card.shadowRoot,tile=id=>root.querySelector('.tile[data-ent="'+id+'"]');
    const out={shown:tile('number.ev_charger_charging_current').querySelector('.v').textContent};
    card._tap(tile('number.ev_charger_charging_current'));card._noClickUntil=0; /* the ghost-click guard of the tap */
    out.offered=[...root.querySelectorAll('[data-num-v]')].map(b=>b.dataset.numV);out.beforePress=calls.length;
    root.querySelector('[data-num-v="32"]').click();
    card._tap(tile('input_number.free'));card._noClickUntil=0;
    root.querySelector('[data-num-step="1"]').click();out.stepped=root.querySelector('[data-num-out]').textContent;out.beforeSet=calls.length;
    root.querySelector('[data-num-set]').click();
    out.calls=[...calls];
    /* a picker that is opened again starts from the entity's own value, not from what was left on the screen */
    card._tap(tile('input_number.free'));card._noClickUntil=0;root.querySelector('[data-num-step="1"]').click();root.querySelector('[data-num-step="1"]').click();
    card._closeSheets?.();card._numSheet=null;card._force();card._tap(tile('input_number.free'));card._noClickUntil=0;
    out.again=root.querySelector('[data-num-out]').textContent;card._numSheet=null;card._force();
    /* every warning the car reports is checked, also with an older choice that had switched them all off */
    {const c0=card._c,h0=card._hass;card._c={...c0,diag:[]};card._hass={...h0,states:{...h0.states,[card._id('binary_sensor.abs_warning')]:{state:'on',attributes:{}},[card._id('binary_sensor.airbag_warning')]:{state:'off',attributes:{}}}};const all=card._diagItems();out.every=[all.length===card._diagAvail().length&&all.length>1,all.filter(d=>d.on).map(d=>d.label).includes('ABS')];card._c=c0;card._hass=h0;}
    /* a warning is not counted as a problem; found sensors offer only what works */
    card._diagItems=()=>[{st:'warn',label:'Key battery',ent:'sensor.x',icon:'battery'}];const dg=document.createElement('div');dg.innerHTML=card._diagHtml();
    out.diag=[dg.querySelector('.dgcard b').textContent,dg.querySelector('.dgh').firstChild.textContent.trim(),dg.querySelectorAll('[data-dg-add]').length];
    const on=card._climateIsOn;out.ask=[true,false].map(v=>{card._climateIsOn=()=>v;return card._askText('climate');});card._climateIsOn=on;
    out.views=[...root.querySelectorAll('#vtabs button')].map(b=>b.getAttribute('aria-label'));
    card.remove();
    const widget=document.querySelector('deepal-companion-panel').settings;widget._setTab('layout');
    const field=widget.shadowRoot.querySelector('[data-f="entity"]'),select=widget.shadowRoot.querySelector('[data-f="tap"]');
    const type=v=>{field.value=v;field.dispatchEvent(new Event('input',{bubbles:true}));return select.value;};
    out.editor=[type('number.x'),type('sensor.x')];type('');
    return out;
  });
  assert.equal(chip.shown,'16 A');
  assert.deepEqual(chip.offered,['6','10','16','32']);
  assert.equal(chip.beforePress,0);assert.equal(chip.beforeSet,1);
  assert.equal(chip.stepped,'5.5');
  assert.deepEqual(chip.calls,[['number','set_value',{value:32,entity_id:'number.ev_charger_charging_current'}],['input_number','set_value',{value:5.5,entity_id:'input_number.free'}]]);
  assert.equal(chip.again,'5','The value picker opens again with the stored value');
  assert.deepEqual(chip.every,[true,true],'An older choice of warnings must not hide one');
  assert.deepEqual(chip.diag,['1 warning','Warnings',0],'A warning is called a warning');
  assert.deepEqual(chip.ask,['Turn off climate?','Turn on climate?'],'The climate question names what will happen');
  assert.deepEqual(chip.views,['Car View','Climate','Seats'],'The view buttons have a name also when only their icon shows');
  assert.deepEqual(chip.editor,['choose-value','more-info']);
  await require('./test_entity_picker.cjs')(page);
  console.log('PASS: Info order and custom entity order save through the settings and preview.');
  await require('./test_info_strip.cjs')(page);
};
