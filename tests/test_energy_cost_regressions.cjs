const assert=require('assert');


module.exports=async page=>{
  await page.evaluate(async()=>{const {mountActivity}=await import('/deepal_companion/frontend/notification-activity.js'),host=document.createElement('div');document.body.append(host);const UI=window.__DEEPAL_COMPANION_UI,activity=mountActivity(host,async()=>({}),UI,()=>{},()=>window.testHass);activity.set({rows:[{id:'a',time:1700000300,start_time:1700000000,end_time:1700000300,status:'live_ended',trigger:{items:['Trunk'],unlocked:true,only_parked:true,moving:false,sensors:[{entity:'sensor.s05_total_odometer',value:'1000',reported:1700000000}]},end_trigger:{reason:'Condition cleared'}}],total:1});if(host.querySelectorAll('.activity-times span').length!==2||!host.textContent.includes('Trunk')||!host.textContent.includes('1000')||!host.textContent.includes('Condition cleared'))throw new Error('Combined activity badges and trigger details missing');activity.destroy();host.remove();});
  const zoom=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,host=document.createElement('div');host.style.cssText='width:600px;height:240px';document.body.append(host);let current;const full={start:0,end:30*86400000},control=UI.mountChartZoom(host,()=>full,range=>current=range);host.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,cancelable:true}));const half=current.end-current.start;control.reset();const box=host.getBoundingClientRect(),send=(type,id,x)=>host.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:box.x+x,clientY:box.y+100,bubbles:true,cancelable:true}));send('pointerdown',1,250);send('pointerdown',2,350);send('pointermove',1,150);send('pointermove',2,450);const pinched=current.end-current.start;send('pointerup',1,150);send('pointerup',2,450);control.reset();const reset=current===null;control.destroy();host.remove();
    const {energyChartMarkup,bindEnergyChartZoom}=await import('/deepal_companion/frontend/companion-cost-design.js'),graph=document.createElement('div'),ha=UI.format(window.testHass),panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),costGraph:graph,_hass:window.testHass,sessionFormat:()=>({number:{format:String},money:{format:String},date:{format:ha.date},time:{format:ha.hm}})};graph.innerHTML=energyChartMarkup(panel,{}, {period:30,end:Date.now()});document.body.append(graph);bindEnergyChartZoom(panel);const count=()=>graph.querySelectorAll('.energy-col').length,before=count();graph.querySelector('.energy-plot').dispatchEvent(new WheelEvent('wheel',{deltaY:-1,ctrlKey:true,cancelable:true}));const after=count();graph.querySelector('[data-chart-zoom=reset]').click();const restored=count();graph.remove();return {half,pinched,reset,before,after,restored};
  });
  assert.equal(zoom.half,24*86400000);assert(Math.abs(zoom.pinched-10*86400000)<1);assert(zoom.reset);assert.equal(zoom.before,30);assert(zoom.after<30);assert.equal(zoom.restored,30);
  const actions=await page.evaluate(()=>{
    const UI=window.__DEEPAL_COMPANION_UI,widget=document.createElement(UI.settingsTag),legacy={entity:'sensor.legacy',label:'Legacy',icon:'info'};widget.hass=window.testHass;widget.mode='app';widget.cfg=UI.normalize({info_custom:[legacy]});widget.onPatch=patch=>widget.cfg={...widget.cfg,...patch};document.body.append(widget);widget._setTab('layout');
    Object.assign(widget._form,{entity:'binary_sensor.custom_action_test',label:'Charger',icon:'poweron',tap:'toggle',target:'switch.test_charger',path:''});widget._render();widget.shadowRoot.querySelector('[data-add=info_custom]').click();const saved=structuredClone(widget.cfg.info_custom[1]),untouched=JSON.stringify(widget.cfg.info_custom[0])===JSON.stringify(legacy);
    const select=widget.shadowRoot.querySelector('[data-custom-action="info_custom|1"][data-action-field=tap]');select.value='none';select.dispatchEvent(new Event('change',{bubbles:true}));const edited=widget.cfg.info_custom[1].tap_action.action;
    const icons=['poweron','poweroff','wallbox','solar','garage','trip','pin','timer','wifi','shield'];const available=icons.every(name=>widget.shadowRoot.querySelector('[data-icon="'+name+'"]'));widget.remove();
    const card=document.getElementById('mobile'),before=card._c.info_custom;card._c.info_custom=[{...saved,hold_action:{action:'toggle'}}];card._force();const tile=card.shadowRoot.querySelector('.tile[data-ent="binary_sensor.custom_action_test"]');let info;const listener=event=>info=event.detail.entityId;card.addEventListener('hass-more-info',listener);card._tap(tile);card._hold(tile);card.removeEventListener('hass-more-info',listener);card._c.info_custom=before;card._force();return {saved,untouched,edited,available,info,service:window.serviceCalls.at(-1)};
  });
  assert.equal(actions.saved.tap_action.action,'toggle');assert.equal(actions.saved.tap_action.entity,'switch.test_charger');assert(actions.untouched&&actions.available);assert.equal(actions.edited,'none');assert.equal(actions.info,'binary_sensor.custom_action_test');assert.deepEqual(actions.service,['homeassistant','toggle',{entity_id:'switch.test_charger'}]);
  const approval=await page.evaluate(async()=>{
    const UI=window.__DEEPAL_COMPANION_UI,widget=document.createElement(UI.settingsTag);widget.hass=window.testHass;widget.mode='app';widget.cfg=UI.normalize({});widget.onPatch=patch=>widget.cfg={...widget.cfg,...patch};document.body.append(widget);widget._setTab('layout');Object.assign(widget._form,{entity:'binary_sensor.approval_test',label:'Test',icon:'poweron',tap:'toggle',target:'switch.test_charger',confirm:true});widget._render();widget.shadowRoot.querySelector('[data-add=info_custom]').click();const cfg=structuredClone(widget.cfg.info_custom[0].tap_action),details=widget.shadowRoot.querySelector('[data-action-editor="info_custom|binary_sensor.approval_test"]'),collapsed=!details.open,pathHidden=details.querySelector('[data-path-options]').hidden;const positions=()=>[...details.closest('.custom-entity').querySelector('.custom-entity-header').children].map(node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});let stable=true;for(const width of [720,360]){widget.style.width=width+'px';details.open=false;const before=positions();details.open=true;const after=positions();stable&&=before.every((r,i)=>r.every((v,j)=>Math.abs(v-after[i][j])<.1));}details.open=true;await new Promise(resolve=>setTimeout(resolve,0));const checkbox=details.querySelector('[data-action-field=confirm]');checkbox.checked=false;checkbox.dispatchEvent(new Event('change',{bubbles:true}));const editPreserved=widget.shadowRoot.querySelector('[data-action-editor="info_custom|binary_sensor.approval_test"]').open&&widget.cfg.info_custom[0].tap_action.confirmation!==true;widget.remove();
    /* The approval is re-checked against the target entity: the fixture must provide an available target (switch.test_charger). */
    window.testHass.states['switch.test_charger']={entity_id:'switch.test_charger',state:'off',attributes:{friendly_name:'Test charger'},last_changed:new Date().toISOString(),last_updated:new Date().toISOString()};
    const card=document.getElementById('mobile'),before=window.serviceCalls.length;card._act(cfg,'binary_sensor.approval_test');const asked=!!card._confirm&&window.serviceCalls.length===before;card.shadowRoot.querySelector('.lksw [data-close]').click();const cancelled=window.serviceCalls.length===before;card._act(cfg,'binary_sensor.approval_test');card.shadowRoot.querySelector('[data-sheet=yes]').click();return {saved:cfg.confirmation,collapsed,pathHidden,editPreserved,stable,asked,cancelled,sent:window.serviceCalls.length-before,closed:!card._confirm};
  });
  assert.deepEqual(approval,{saved:true,collapsed:true,pathHidden:true,editPreserved:true,stable:true,asked:true,cancelled:true,sent:1,closed:true},'Custom actions must stay collapsed and execute exactly once after approval');
  /* Approval guards: Escape and a double approval, a missing target, and a target that became unavailable after the question was asked. */
  const guards=await page.evaluate(async()=>{
    const card=document.getElementById('mobile'),cfg={action:'toggle',entity:'switch.test_charger',confirmation:true},calls=()=>window.serviceCalls.length,tick=()=>new Promise(r=>setTimeout(r,0));
    const out={};let n=calls();
    card._act(cfg,'binary_sensor.approval_test');await tick();card._closeTop();await tick();out.escape=calls()-n;out.escapeClosed=!card._confirm;
    n=calls();card._act(cfg,'binary_sensor.approval_test');await tick();const yes=card.shadowRoot.querySelector('[data-sheet=yes]');yes.click();yes.click();card.shadowRoot.querySelector('[data-sheet=yes]')?.click();await tick();out.double=calls()-n;
    n=calls();card._act({...cfg,entity:'switch.missing_target'},'binary_sensor.approval_test');await tick();const off=card.shadowRoot.querySelector('[data-sheet=yes]');out.missingDisabled=!!off?.disabled;off?.click();await tick();out.missing=calls()-n;card._closeTop();
    n=calls();card._act(cfg,'binary_sensor.approval_test');await tick();window.testHass.states['switch.test_charger']={...window.testHass.states['switch.test_charger'],state:'unavailable'};card.shadowRoot.querySelector('[data-sheet=yes]').click();await tick();out.late=calls()-n;
    window.testHass.states['switch.test_charger']={...window.testHass.states['switch.test_charger'],state:'off'};card._closeTop();
    return out;
  });
  assert.deepEqual(guards,{escape:0,escapeClosed:true,double:1,missingDisabled:true,missing:0,late:0},'Escape and a missing or newly unavailable target execute nothing; a double approval executes once');
  const fuel=await page.evaluate(()=>{const t=Date.UTC(2026,0,1,12),raw={batt:[[t,50],[t+3600000,49]],odo:[[t,100],[t+3600000,110]],pow:[[t,'on'],[t+3600000,'off']],ac:[],dc:[],fuel:[[t,50],[t+3540000,48]],volume:[[t,25],[t+600000,0],[t+660000,25],[t+3540000,24]]},model=window.__DEEPAL_COMPANION_ENERGY.model;const measured=model(raw,t+3600000,18.4,Date.UTC(2026,0,1),1,true,'UTC'),missing=model({...raw,volume:[]},t+3600000,18.4,Date.UTC(2026,0,1),1,true,'UTC');return {litres:measured.days[0].fuel,missing:missing.fuelUsed};});
  assert.equal(fuel.litres,1,'Fuel usage comes from volume decreases, ignoring a transient zero');assert.equal(fuel.missing,false,'Fuel percentages alone must not invent litres');
  /* a fuel volume sensor without a unit (or "lt") is litres, as the backend reads it: its drops give L/100 km in Per day;
     a lone 0 between equal readings, however long, is a glitch and never consumption */
  const unitless=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,t=Date.UTC(2026,0,1,12),fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const raw={batt:[[t,50],[t+3600000,49]],odo:[[t,100],[t+3600000,110]],pow:[[t,'on'],[t+3600000,'off']],ac:[],dc:[],fuel:[[t,50],[t+3540000,48]],volume:[[t-9e6,25],[t-5e6,0],[t,25],[t+3540000,24]]};
    const units=[undefined,'','L','lt','Ltr',' liters ','gal','%'].map(EN.litreUnit);
    const m=EN.model(raw,t+3600000,18.4,Date.UTC(2026,0,1),1,true,'UTC'),f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const host=document.createElement('div');host.innerHTML=EN.perDayTable({...m,now:t+3600000},{lang:'en',fmt,now:t+3600000,hasFuel:true},f,()=>'d');
    return {units,fuel:m.days[0].fuel,used:m.fuelUsed,cell:[...host.querySelectorAll('.en-dxf')].map(b=>b.textContent).join('|'),unit:host.querySelector('.en-pd-u span').textContent,col:host.querySelectorAll('[data-ensort=fuel]').length};
  });
  assert.deepEqual(unitless.units,[true,true,true,true,true,true,false,false],'litre spellings match refuel.py LITRE_UNITS');
  assert.equal(unitless.fuel,1,'a long lone 0 is a glitch: only the real 1 L drop counts');assert.equal(unitless.used,true);
  assert.equal(unitless.cell,'Fuel consumed 1.0 L · 10.0 L/100 km','card: fuel consumed, and 1 L over 10 km = 10.0 L/100 km');assert.equal(unitless.col,0,'no permanent petrol column');
  /* litres always: before the first real litre reading the fuel level x tank (51 L) stands in; from it on only real litres count */
  const lit=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,t=Date.UTC(2026,0,1,12),h=36e5,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const base={batt:[[t,50],[t+h,49]],odo:[[t,100],[t+h,110]],pow:[[t,'on'],[t+h,'off']],ac:[],dc:[],fuel:[[t-h,100],[t+h/2,88],[t+h*0.9,88],[t+2*h,88]],volume:[]};
    const run=(r,cfg)=>{EN.fuelLitres(r,cfg||{});const m=EN.model(r,t+2*h,18.4,Date.UTC(2026,0,1),1,true,'UTC'),host=document.createElement('div');host.innerHTML=EN.perDayTable({...m,now:t+2*h},{lang:'en',fmt,now:t+2*h,hasFuel:true},f,()=>'d');return {l:m.days[0].fuel,cell:[...host.querySelectorAll('.en-dxf')].map(b=>b.textContent).join('|'),dot:!!host.querySelector('.en-fdot')};};
    const a=run(JSON.parse(JSON.stringify(base)));
    const a2=run(JSON.parse(JSON.stringify(base)),{fuel_tank_l:'60'});
    /* mixed: level-derived until t+h*0.2, real litres (a different scale, 25 -> 24) from t+h*0.2 on; the join (derived 51 -> real 25) must not count */
    const mx=JSON.parse(JSON.stringify(base));mx.fuel=[[t-h,100],[t,100],[t+h*0.1,94],[t+h*0.15,94],[t+h/2,88],[t+2*h,88]];mx.volume=[[t+h*0.2,25],[t+h*0.9,24]];
    const b=run(mx);
    const real=run({...JSON.parse(JSON.stringify(base)),volume:[[t,25],[t+h*0.9,24]]});
    const flat=run({...JSON.parse(JSON.stringify(base)),fuel:[[t-h,100],[t+h/2,100],[t+2*h,100]]});
    /* a week before the litre sensor's first reading: history holds one 'unknown' row, the level still gives the litres */
    const unk=run({...JSON.parse(JSON.stringify(base)),volume:[[t-h,'unknown']]});
    return {a,a2,b,real,flat,unk,join:mx.volumeJoin===t+h*0.2};
  });
  assert.equal(lit.a.cell,'Fuel consumed 6.1 L · 61.2 L/100 km','no litre readings, level 100 -> 88 % of 51 L: 6.1 L, in litres and never %');assert(!/%/.test(lit.a.cell));assert.equal(lit.a.dot,true);
  assert(Math.abs(lit.a.l-6.12)<1e-6);assert(Math.abs(lit.a2.l-7.2)<1e-6,'the tank setting is used when 20..120');
  assert(Math.abs(lit.unk.l-6.12)<1e-6,'an unknown-only litre row falls back to the fuel level');
  assert(lit.join);assert(Math.abs(lit.b.l-(3.06+1))<1e-6,'mixed: derived part (100 -> 94 % = 3.06 L) plus the real 1 L; the join adds nothing');
  assert.equal(lit.real.cell,'Fuel consumed 1.0 L · 10.0 L/100 km','real litres only: unchanged');assert.equal(lit.flat.cell,'','flat level: nothing');
  const loader=await page.evaluate(()=>{const UI=window.__DEEPAL_COMPANION_UI,host=document.createElement('div');host.className='enpanel';host.innerHTML='<style>'+UI.loaderCss+window.__DEEPAL_COMPANION_ENERGY.styles+'</style>'+UI.loaderHtml('bolt');document.body.append(host);const ring=host.querySelector('.ring'),arc=host.querySelector('.arc'),icon=ring.querySelector('.i'),r=ring.getBoundingClientRect(),a=arc.getBoundingClientRect(),i=icon.getBoundingClientRect();const result={ring:r.width,arc:a.width,animations:host.getAnimations({subtree:true}).length,pulse:getComputedStyle(ring,'::before').content,centred:Math.abs((i.x+i.width/2)-(r.x+r.width/2))<1&&Math.abs((i.y+i.height/2)-(r.y+r.height/2))<1,stroked:getComputedStyle(icon).fill==='none'&&getComputedStyle(icon).strokeWidth!=='0px'};host.remove();return result;});
  assert(Math.abs(loader.ring-95.2)<.1);assert.equal(loader.ring,loader.arc);assert.equal(loader.animations,2,'The arc spins and the icon pulses');assert.equal(loader.pulse,'none');assert(loader.centred,'Shared loader icon and arc stay centred in Energy sheets');assert(loader.stroked,'The loader icon is drawn as an outline even without the card stylesheet');
  const chartColors=await page.evaluate(()=>{const host=document.createElement('div');host.className='enpanel';host.innerHTML='<style>'+window.__DEEPAL_COMPANION_ENERGY.styles+'</style><svg><path stroke="var(--energy-charge)"/></svg>';document.body.append(host);const read=scheme=>{host.style.colorScheme=scheme;return getComputedStyle(host.querySelector('path')).stroke;};const result={light:read('light'),dark:read('dark')};host.remove();return result;});
  assert.equal(chartColors.light,'rgb(52, 211, 153)','Charge colour follows the theme accent (default green) in both schemes');assert.equal(chartColors.dark,'rgb(52, 211, 153)');
  const kwhColour=await page.evaluate(()=>{const host=document.createElement('div');host.className='enpanel';host.style.setProperty('--ds-ac','0,145,255');host.innerHTML='<style>'+window.__DEEPAL_COMPANION_ENERGY.styles+'</style><div class="en-tot"><div><b class="ok">9.9 kWh</b></div></div><div class="en-tb"><span class="ok">5.9</span></div>';document.body.append(host);const r={total:getComputedStyle(host.querySelector('.en-tot b')).color,row:getComputedStyle(host.querySelector('.en-tb .ok')).color};host.remove();return r;});
  assert.deepEqual(kwhColour,{total:'rgb(0, 145, 255)',row:'rgb(0, 145, 255)'},'Charged kWh values follow the chosen theme colour, not the fixed status green');
  const nativeHeight=await page.evaluate(async()=>{
    const {alignNavigationField}=await import('/deepal_companion/frontend/companion-live.js');
    const host=document.createElement('div');host.style.setProperty('--notification-navigation-height','72px');host.attachShadow({mode:'open'}).innerHTML='<ha-delayed-navigation-test></ha-delayed-navigation-test>';document.body.append(host);
    setTimeout(()=>customElements.define('ha-delayed-navigation-test',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<ha-picker-field></ha-picker-field>';}}),20);
    await alignNavigationField(host);const field=host.shadowRoot.querySelector('ha-delayed-navigation-test').shadowRoot.querySelector('ha-picker-field').shadowRoot.querySelector('.field');const height=field.getBoundingClientRect().height;host.remove();return height;
  });
  assert.equal(nativeHeight,72,'Navigation field must wait for native components and use the full reference height');
  const connection=await page.evaluate(()=>{const card=document.getElementById('mobile'),id=card._id('binary_sensor.cloud_connection'),before=card._hass.states[id];card._hass.states[id]={...before,state:'off'};card._force();const message=card.shadowRoot.querySelector('.connection-banner')?.textContent;card._hass.states[id]=before;card._force();return {message,cleared:!card.shadowRoot.querySelector('.connection-banner')};});
  assert(connection.message?.includes('Deepal Alternative API')&&connection.message.includes('Vehicle'),'Offline banner must explain connection and prefix checks');assert(connection.cleared,'Connection warning clears when the API reconnects');
  const calendar=await page.evaluate(()=>{
    const f=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en',time_zone:'server',time_format:'24'},config:{time_zone:'America/New_York'}}),now=Date.UTC(2024,2,11,2);
    const model=window.__DEEPAL_COMPANION_ENERGY.model({batt:[],ac:[],dc:[],odo:[],pow:[],fuel:[]},now,18.4,f.dayStart(now,-1),2,true,f.timeZone);
    return {hour:f.hm(now),today:f.dayStart(now),days:model.days.map(d=>d.t),next:f.dayStart(now,1),local:window.__DEEPAL_COMPANION_UI.format({locale:{language:'en',time_zone:'local',time_format:'24'},config:{time_zone:'America/New_York'}}).hm(now)};
  });
  /* CC-16: Home Assistant's profile choice "server" uses the configured zone (DST included); "local" uses the device zone (Honolulu here). */
  assert.equal(calendar.hour,'22:00');assert.equal(calendar.local,'16:00','local follows the device zone');assert.equal(calendar.today,Date.UTC(2024,2,10,5));
  assert.deepEqual(calendar.days,[Date.UTC(2024,2,9,5),Date.UTC(2024,2,10,5)]);
  assert.equal(calendar.next-calendar.today,23*3600000,'Shared calendar formatter follows HA DST');
  const checks=await page.evaluate(()=>{
    const format=window.__DEEPAL_COMPANION_UI.format,hass={locale:{language:'en',time_format:'24',time_zone:'server'},config:{time_zone:'Europe/Athens'}},f=format(hass),fall=Date.UTC(2024,9,27,12);
    return {browser:Intl.DateTimeFormat().resolvedOptions().timeZone,winter:f.hm(Date.UTC(2024,0,15,12)),summer:f.hm(Date.UTC(2024,6,15,12)),fallHours:(f.dayStart(fall,1)-f.dayStart(fall))/3600000,missing:format({locale:{}}).hm(Date.now())};
  });
  assert.equal(checks.winter,'14:00');assert.equal(checks.summer,'15:00');assert.equal(checks.fallHours,25);assert.equal(checks.missing,'—');
  const zone=await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone);
  const result=await page.evaluate(()=>{
    const energy=window.__DEEPAL_COMPANION_ENERGY;
    const march=Date.UTC(2024,2,11,16),start=energy.periodDayStart(-1,'America/New_York',march),today=energy.periodDayStart(0,'America/New_York',march);
    const local=energy.periodDayStart(0,undefined,march),expectedLocal=new Date(march);expectedLocal.setHours(0,0,0,0);
    return {start,today,local,expectedLocal:expectedLocal.getTime(),dayHours:(today-start)/3600000};
  });
  assert.notEqual(zone,'America/New_York','Regression needs browser and HA zones to differ');
  assert.equal(new Date(result.today).toISOString(),'2024-03-11T04:00:00.000Z');
  assert.equal(new Date(result.start).toISOString(),'2024-03-10T05:00:00.000Z');
  assert.equal(result.dayHours,23,'HA calendar days must follow DST');
  assert(Number.isNaN(result.local),'Missing HA timezone must not fall back to browser time');
  /* the browser never prices a charge: it shows the backend pricing of each session, and no price without it */
  const pricing=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,r=EN.costResult;
    return {math:EN.costMath,free:r({pricing:{energy:4,cost:0,source:'battery',estimated:true}},true),paid:r({pricing:{energy:7,cost:3,source:'receipt',estimated:false,cost_estimated:false}},true),
      unset:r({pricing:{energy:null,cost:null,source:'unassigned'}},false),missing:r({s:0,e:1},true),unassigned:r({s:0,e:1},false),
      stale:r({pricing:{energy:4,cost:0},assignment:{profile:{id:'work',free:true}}},{profile:{id:'home',free:false,price:.3}}),
      same:r({pricing:{energy:4,cost:1.2},assignment:{total:null,profile:{price:.3,id:'home'}}},{profile:{id:'home',price:.3},total:null}),
      glitch:[[[1,25],[2,0],[3,0],[4,25],[5,24]],[[1,20],[2,0],[3,45]],[[1,25],[2,0]],[[1,0],[2,25]]].map(EN.dropZeroGlitch)};
  });
  assert.equal(pricing.math,undefined,'No browser cost calculation may remain');
  assert.equal(pricing.free.cost,0,'A backend cost of 0 stays Free');assert.equal(pricing.paid.cost,3);assert.equal(pricing.paid.estimated,false);
  /* a profile's price changed: the editor offers "Apply to past charges" from a date, asks first, and the backend re-prices */
  const reprice=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,calls=[],home={id:'home',name:'Home',price:.3,free:false,source:'battery',entity:'',efficiency:90},old={...home,price:null,free:true};
    const start=Date.UTC(2025,4,6,1,30),key=String(Math.round(start/1000)),stored={profiles:[home],sessions:{[key]:{start,capacity:18.4,profile:old,energy:null,total:null},'1':{start:1000,profile:old,energy:null,total:4}}};
    const card={_c:{prefix:'s05'},_hass:{user:{is_admin:true},locale:{language:'en'},config:{currency:'EUR',time_zone:'Pacific/Auckland'},states:{},
      callWS:async m=>m.type==='frontend/get_user_data'?{value:JSON.parse(JSON.stringify(stored))}:{},
      companionRequest:async(op,data)=>{calls.push([op,data]);if(op==='costs_reprice')stored.sessions[key].profile={...home};return op==='sessions'?[]:{updated:1};}}};
    const host=document.createElement('div');host.innerHTML='<div class="en-body"><div class="cct"></div></div>';document.body.append(host);
    const costs=new EN.ChargingCosts(card,host);await costs.ready;
    costs.noteRepriced([old],[home]);costs.model={chg:[],t0:0,now:1,costTimeline:{paint(){}}};costs.ctx={};costs.editor='profiles';costs.timeline(costs.model,costs.ctx);
    const box=host.querySelector('.cc-reprice'),out={offer:!!box,inForm:!!box?.closest('form'),date:box?.querySelector('[name=reprice_since]').value};
    box.querySelector('[data-cc="reprice"]').click();await new Promise(r=>setTimeout(r));
    out.ask=host.querySelector('.cc-reprice-confirm p')?.textContent;out.sentBeforeConfirm=calls.filter(c=>c[0]==='costs_reprice').length;
    const date=box.querySelector('[name=reprice_since]');date.value='2025-06-01';date.dispatchEvent(new Event('change',{bubbles:true}));out.closedOnDate=!host.querySelector('.cc-reprice-confirm');
    box.querySelector('[data-cc="reprice"]').click();await new Promise(r=>setTimeout(r));out.askLater=host.querySelector('.cc-reprice-confirm p')?.textContent;
    host.querySelector('[data-cc="reprice-cancel"]').click();date.value='2025-05-06';date.dispatchEvent(new Event('input',{bubbles:true}));box.querySelector('[data-cc="reprice"]').click();await new Promise(r=>setTimeout(r));
    host.querySelector('[data-cc="reprice-confirm"]').click();
    for(let i=0;i<50&&!host.querySelector('.cc-info[role=status]:not([hidden])');i++)await new Promise(r=>setTimeout(r,10));
    out.call=calls.find(c=>c[0]==='costs_reprice')?.[1];out.status=host.querySelector('[role=status]')?.textContent;out.offerAfter=!!host.querySelector('.cc-reprice');out.midnight=Date.UTC(2025,4,5,12);out.rate=costs.rate(0.123456);out.rateShort=costs.rate(0.3);host.remove();return out;
  });
  assert.equal(reprice.offer,true,'a changed price offers Apply to past charges');assert.equal(reprice.inForm,false,'the offer is not part of the profile form (no unsaved-change state)');
  assert.equal(reprice.date,'2025-05-06','the date starts at the first charge that still has the old price (a typed total is skipped)');
  assert.ok(/1 past charges/.test(reprice.ask),'asks first, with the count: '+reprice.ask);assert.equal(reprice.sentBeforeConfirm,0,'nothing is sent before confirming');
  assert.equal(reprice.closedOnDate,true,'changing the date closes the confirmation, so the confirmed count matches the request');assert.ok(/No past charges/.test(reprice.askLater),'a later date counts again: '+reprice.askLater);
  assert.equal(reprice.call.profile_id,'home');assert.equal(reprice.call.since,reprice.midnight,'from midnight of the chosen day in the Home Assistant time zone (not the browser zone)');
  assert.equal(reprice.rate,'0.123456 €/kWh','the whole saved tariff is shown, not cut to 3 decimals');assert.equal(reprice.rateShort,'0.30 €/kWh');assert.deepEqual(reprice.call.expected_profile,{id:'home',name:'Home',price:.3,free:false,source:'battery',entity:'',efficiency:90});
  assert.ok(/Updated 1 past charges/.test(reprice.status),'reports the backend count: '+reprice.status);assert.equal(reprice.offerAfter,false,'the offer closes once applied');
  assert.equal(pricing.stale.cost,null,'a just-changed assignment never shows the old backend price');assert.equal(pricing.stale.source,'pending');
  assert.equal(pricing.same.cost,1.2,'the same assignment in another key order keeps the backend price');
  assert.deepEqual(pricing.glitch,[[[1,25],[4,25],[5,24]],[[1,20],[3,45]],[[1,25],[2,0]],[[1,0],[2,25]]],'a run of zeros between readings goes; the refuel jump after it stays; an unconfirmed last or first zero is left to despike');
  assert.equal(pricing.unset.cost,null,'A missing backend price is never 0');assert.equal(pricing.missing.cost,null);assert.equal(pricing.missing.source,'pending');assert.equal(pricing.unassigned.source,'unassigned');

  const header=await page.evaluate(async()=>{
    const {updateCostHeader}=await import('/deepal_companion/frontend/companion-cost-design.js');
    const nodes={'[data-energy-total]':{textContent:''},'[data-cost-total]':{textContent:'',title:''}};
    const root={querySelector:selector=>selector==='.cost-kpis'?null:nodes[selector]};
    const panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),shadowRoot:{querySelector:()=>root},dashboardSummary:{energy:12.5,cost:3,total:2,priced:2,battery_estimated:1},sessionFormat:()=>({number:{format:value=>String(value)},money:{format:value=>'€'+value}})};
    updateCostHeader(panel);const estimated=nodes['[data-energy-total]'].textContent;
    panel.dashboardSummary={...panel.dashboardSummary,battery_estimated:0};updateCostHeader(panel);
    return {estimated,measured:nodes['[data-energy-total]'].textContent};
  });
  assert.equal(header.estimated,'≈ 12.5 kWh');assert.equal(header.measured,'12.5 kWh');
  /* Costs tab total: electricity + confirmed fuel; unpriced only -> "—"; a refuelling saved in another currency -> "—" and no fuel column.
     Chart: one column per week of the month (1–7, 8–14, 15–21, 22–28, 29–end) with the week's total above it */
  const costTop=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),month=Date.UTC(2026,0,1),next=Date.UTC(2026,1,1);
    const money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v),fm={money};
    const ctx={fmt:F,lang:'en',currency:'EUR'},tl=(fuel,m=month,n=next)=>({month:m,next:n,fuel,fm,money});
    const charge=(day,cost)=>({s:Date.UTC(2026,0,day,10),e:Date.UTC(2026,0,day,11),pricing:{cost,free:cost===0}});
    const fuel=(rows)=>({currency:'EUR',rows,summary:{count:rows.length,cost:rows.some(r=>r.total!=null)?rows.reduce((n,r)=>n+(r.total||0),0):null,unpriced_count:rows.filter(r=>r.total==null).length}});
    const read=html=>{const h=document.createElement('div');h.innerHTML=html;const weeks=[...h.querySelectorAll('[data-cct-week]')];return {total:h.querySelector('.cct-sum b').textContent,fuelBars:h.querySelectorAll('rect.f').length,elBars:h.querySelectorAll('rect.e').length,
      weeks:weeks.length,tips:weeks.map(n=>n.dataset.tip),heads:weeks.map(n=>n.querySelector('.tv')?.textContent||''),focusable:weeks.every(n=>n.getAttribute('tabindex')==='0'&&n.getAttribute('aria-label')),role:h.querySelector('.cct-chart svg')?.getAttribute('aria-label'),
      widths:[...h.querySelectorAll('rect.e')].map(r=>Number(r.getAttribute('width'))),heights:[...h.querySelectorAll('rect.e,rect.f')].map(r=>Number(r.getAttribute('height'))),split:!!h.querySelector('.cct-split'),fuelLegend:!!h.querySelector('.cct-lg .f'),km:h.querySelector('.cct-km')?.textContent||''};};
    return {
      perKm:read(EN.costTimelineTop([charge(3,2.5),charge(4,1)],{...tl(fuel([{t:Date.UTC(2026,0,5,9),total:50,currency:'EUR',litres:30}])),km:500},ctx)),
      perKmMissing:read(EN.costTimelineTop([charge(3,2.5),charge(4,null)],{...tl(null),km:500},ctx)),
      perKmEst:read(EN.costTimelineTop([{...charge(3,2),pricing:{cost:2,cost_estimated:true}}],{...tl(null),km:100},ctx)),
      perKmFree:read(EN.costTimelineTop([charge(3,0)],{...tl(null),km:100},ctx)),
      perKmShort:read(EN.costTimelineTop([charge(3,2.5)],{...tl(null),km:0.4},ctx)),
      both:read(EN.costTimelineTop([charge(3,2.5),charge(4,1),charge(10,0),charge(30,null)],tl(fuel([{t:Date.UTC(2026,0,5,9),total:50,currency:'EUR',litres:30}])),ctx)),
      unpriced:read(EN.costTimelineTop([charge(3,null)],tl(fuel([{t:Date.UTC(2026,0,5,9),total:null,currency:'',litres:30}])),ctx)),
      foreign:read(EN.costTimelineTop([charge(3,2.5)],tl(fuel([{t:Date.UTC(2026,0,5,9),total:50,currency:'GBP',litres:30}])),ctx)),
      ev:read(EN.costTimelineTop([charge(3,2.5)],tl(null),ctx)),
      february:read(EN.costTimelineTop([{s:Date.UTC(2026,1,3,10),pricing:{cost:1}}],tl(null,Date.UTC(2026,1,1),Date.UTC(2026,2,1)),ctx)),
    };
  });
  assert.equal(costTop.perKm.km,'€0.11 / km · 500 km','cost per km = month total / month km');assert.equal(costTop.perKmMissing.km,'','unpriced items: no cost per km (it would be understated)');assert.equal(costTop.perKmEst.km,'≈ €0.02 / km · 100 km','an estimated total gives an estimated cost per km');assert.equal(costTop.perKmFree.km,'€0.00 / km · 100 km','a confirmed free month is shown, not hidden');assert.equal(costTop.both.km,'','no km known: no cost per km');assert.equal(costTop.perKmShort.km,'','under 1 km: no cost per km');assert.equal(costTop.unpriced.km,'','unknown total: no cost per km');
  assert.equal(costTop.both.total,'€53.50','month total adds electricity and confirmed fuel');
  assert.equal(costTop.unpriced.total,'—','only unpriced costs: no total, never 0');
  assert.equal(costTop.foreign.total,'—','a refuelling saved in another currency is not added to the HA currency total');
  assert.equal(costTop.foreign.fuelBars,0,'nor drawn in its columns');
  assert.equal(costTop.foreign.heads[0],'€2.50','the week total leaves the foreign refuelling out');
  assert.equal(costTop.both.weeks,5,'January: five week columns');assert.equal(costTop.february.weeks,4,'a 28-day February: four');
  assert.deepEqual(costTop.both.heads,['€53.50','Free','','','—'],'week totals above the columns: sum, a confirmed free week, an empty week, only unpriced -> —');
  assert.equal(costTop.unpriced.heads[0],'—','a week with only unpriced items says —, never €0');
  assert.ok(/^(Jan 1|1)/.test(costTop.both.tips[0]),'the tip starts with the date range: '+costTop.both.tips[0]);
  assert.ok(/Electricity €3\.50 · Fuel €50\.00/.test(costTop.both.tips[0]),'week tip sums electricity and fuel: '+costTop.both.tips[0]);
  assert.ok(costTop.both.tips[1].includes('Electricity Free'),'a confirmed free week says Free, not —: '+costTop.both.tips[1]);
  assert.ok(costTop.both.tips[2].includes('Electricity —'),'a week without charges stays —');
  assert.ok(costTop.both.tips[4].includes('1 unpriced'),'unpriced charges are counted in the tip: '+costTop.both.tips[4]);
  assert.ok(costTop.both.focusable,'every column is keyboard-focusable and labelled');assert.equal(costTop.both.role,'Cost per week');
  assert.ok(costTop.both.widths.every(w=>w>=30),'week columns are wide: '+costTop.both.widths);
  assert.ok(costTop.both.heights.every(h=>h>=3),'a small cost beside a full tank stays visible');
  assert.equal(costTop.ev.split||costTop.ev.fuelLegend||costTop.ev.fuelBars>0,false,'an electric car: no split bar, no Fuel legend, no fuel column');
  /* "This month" list: charges as .fh-row rows with the backend cost; Free only for a confirmed 0, Not priced when missing (never €0);
     an electric car lists the charges alone, newest first; the costs tab has no Charging profiles button */
  const costList=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),month=Date.UTC(2026,0,1),next=Date.UTC(2026,1,1);
    const money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v);
    const ctx={fmt:F,lang:'en',currency:'EUR'},tl={month,next,prev:Date.UTC(2025,11,1),now:Date.UTC(2026,0,31),fuel:null,money,canEdit:true,name:g=>g.where};
    const charges=[{s:Date.UTC(2026,0,3,10),pricing:{cost:2.5,energy:12.4,estimated:false},where:'Home'},{s:Date.UTC(2026,0,20,8),pricing:{cost:0,free:true,energy:6.1},where:'Work'},{s:Date.UTC(2026,0,12,18),pricing:{cost:null,energy:7.2},where:'Public'},{s:Date.UTC(2026,0,25,9),live:true},{s:Date.UTC(2025,11,30,9),pricing:{cost:1}}];
    const rows=EN.costTimelineCharges(charges,tl,ctx),h=document.createElement('div');h.innerHTML=EN.renderCostTimeline(charges,tl,ctx);
    const list=[...h.querySelectorAll('.cct-list .fh-row')];
    return {count:rows.length,order:list.map(n=>n.dataset.charge),values:list.map(n=>n.querySelector('.fh-v').textContent),tags:list.map(n=>!!n.querySelector('.fh-v .cct-tag')),sub:list[2]?.querySelector('.fh-m small').textContent,
      head:h.querySelector('.cct-list .fh-hd').textContent,profiles:h.querySelectorAll('[data-cc="profiles"]').length,add:h.querySelectorAll('[data-fh="add"]').length,focus:list.every(n=>n.getAttribute('tabindex')==='0'&&n.getAttribute('aria-label')),
      expected:[Date.UTC(2026,0,20,8),Date.UTC(2026,0,12,18),Date.UTC(2026,0,3,10)].map(String)};
  });
  assert.equal(costList.count,3,'the live charge and other months stay out of the list');
  assert.deepEqual(costList.order,costList.expected,'newest first');
  assert.deepEqual(costList.values,['Free','Not priced','€2.50'],'backend cost, Free for a confirmed 0, Not priced when missing');
  assert.deepEqual(costList.tags,[true,true,false],'Free and Not priced are small tags');
  assert.ok(!costList.values.some(v=>/€0/.test(v)),'never €0 for a charge');
  assert.equal(costList.sub,'12.4 kWh · Home','kWh and the profile name');
  assert.equal(costList.head,'This month3 entries');
  assert.equal(costList.profiles,0,'no Charging profiles button on the costs tab');assert.equal(costList.add,0,'an electric car: no Add refuelling');
  assert.ok(costList.focus,'rows are keyboard-focusable and labelled');
  /* Per day cards (Day · km · Consumption · Charged, bottom tier with SoC, trips, charge pill); nothing expands;
     PHEV fuel only in one bottom line (consumed apart from the recorded refuelling) with an amber dot in the row; no bars, no petrol column */
  const perDay=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),now=Date.UTC(2026,0,10,12);
    const day=i=>fmt.dayStart(now,-i),days=[0,1,2,3].map(i=>({t:day(i),key:day(i),km:[2.3,16,41,0.5][i],n:i===2?1:0,kwh:i===2?3.9:0,batteryUsed:[2,4.8,5.5,0.2][i],fuel:[0,0,2.1,0.3][i]})).reverse();
    const m={days,timezone:'UTC',now,fuelUsed:true};
    const f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n),lbl=t=>fmt.dayStart(t)===fmt.dayStart(now)?'Today':fmt.dm(t);
    const refuels={rows:[{t:day(2)+9*36e5,litres:32,total:58.4,currency:'EUR'}],dayTotals:{'2026-01-08':{total:58.4,currency:'EUR'}},currency:'EUR',fm:{litres:v=>f(v,1)+' L'},money:v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v)};
    const host=document.createElement('div');host.className='enpanel';host.style.width='390px';
    const render=(ctx)=>{host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m,{lang:'en',fmt,now,...ctx},f,lbl)+'</div>';document.body.append(host);};
    const fuelLine=k=>{const l=[...host.querySelectorAll('.en-dx[data-dx="'+k+'"] .en-dxf')].map(x=>x.textContent);return l.length?l.join(' | '):null;};
    render({hasFuel:true,refuels});
    const rows=[...host.querySelectorAll('.en-tb[data-day]')],hd=host.querySelector('.en-tb.h');
    const out={order:rows.map(r=>Number(r.dataset.day)),today:rows[0].classList.contains('td'),heads:[...hd.querySelectorAll('[data-ensort]')].map(b=>b.dataset.ensort),labels:[...hd.querySelectorAll('[data-ensort]')].map(b=>b.getAttribute('aria-label')),unitHead:hd.textContent,sticky:getComputedStyle(hd).position,minH:Math.min(...rows.map(r=>r.getBoundingClientRect().height)),
      cells:rows.map(r=>r.children.length-(r.querySelector('.en-dx')?1:0)),cons:rows.map(r=>r.children[2].querySelector('.en-cn b')?.firstChild.textContent.trim()||r.children[2].textContent),dots:rows.map(r=>!!r.querySelector('.en-fdot')),noChevron:host.querySelectorAll('.en-dxt,.en-chv,[aria-expanded]').length===0,bar:host.querySelectorAll('.en-bar').length,
      dotRole:[...host.querySelectorAll('.en-fdot')].every(i=>i.getAttribute('role')==='img'&&i.getAttribute('aria-label')),weekday:rows[2].querySelector('.d em')?.textContent,overflow:host.querySelector('.en-pd').scrollWidth-host.querySelector('.en-pd').clientWidth};
    /* bottom tier from real series: battery start -> end, trips with driving minutes, charge duration; the cost text is added by decorate */
    out.d2=fuelLine(day(2));const d2=day(2),m2={...m,batt:[[d2,64],[d2+864e5-1,73]],drv:[{s:d2+1e6,e:d2+1e6+30*6e4,km:5},{s:d2+1e7,e:d2+1e7+12*6e4,km:3}],chg:[{s:d2+2e6,e:d2+2e6+72*6e4}]};
    host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m2,{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';document.body.append(host);
    const badgeOf=(chg)=>{host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable({...m2,chg},{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';return host.querySelector('.en-dx[data-dx="'+d2+'"] .en-dx-cost .bd')?.textContent??null;};
    out.badge={ac:badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4}]),dc:badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4,dc:true}]),mixed:badgeOf([{s:d2+2e6,e:d2+2e6+72*6e4},{s:d2+3e6,e:d2+3e6+6e4,dc:true}]),noCharge:badgeOf([])};
    host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m2,{lang:'en',fmt,now,hasFuel:false},f,lbl)+'</div>';
    const tier=host.querySelector('.en-dx[data-dx="'+d2+'"]');out.tier={soc:tier.querySelector('.soc')?.textContent,txt:tier.querySelector('.en-dxm').textContent,pill:tier.querySelector('.en-dx-cost b').textContent,pillShown:!tier.querySelector('.en-dx-cost').hidden,total:host.querySelector('.en-tb[data-day="'+d2+'"] .en-cn > small')?.textContent};
    /* free, paid and unpriced charging: ChargingCosts.decorate fills the day's cost line from backend results */
    const costs=Object.create(EN.ChargingCosts.prototype);Object.assign(costs,{host,card:{_hass:{user:{is_admin:true}}},result:g=>g.res,money:v=>'€'+v.toFixed(2),record:()=>null,label:()=>'',number:v=>String(v),profileRemoved:()=>false});
    const decorate=(list,totals)=>{costs.dayTotals=totals===undefined?{}:totals;render({hasFuel:true,refuels});costs.decorate({...m,chg:list},{});const b=host.querySelector('.en-dx[data-dx="'+day(2)+'"] .en-dx-cost');return b.hidden?null:b.querySelector('b').textContent;};
    const at=day(2)+3600e3;
    const D='2026-01-08';out.paid=decorate([{s:at,e:at+1,res:{cost:1.72,costEstimated:true}}],{[D]:{cost:1.72,sessions:1,priced:1,free:false,estimated:true}});out.free=decorate([{s:at,e:at+1,res:{cost:0}}],{[D]:{cost:0,sessions:1,priced:1,free:true,estimated:false}});out.unpriced=decorate([{s:at,e:at+1,res:{cost:null}}],{[D]:{cost:null,sessions:1,priced:0,free:false,estimated:false}});out.mixed=decorate([{s:at,e:at+1,res:{cost:0}},{s:at+9,e:at+10,res:{cost:null}}],{[D]:{cost:0,sessions:2,priced:1,free:true,estimated:false}});
    out.notArchived=decorate([{s:at,e:at+1,res:{cost:null}}]);out.oldBackend=decorate([{s:at,e:at+1,res:{cost:2.5}}],null);out.browserSum=decorate([{s:at,e:at+1,res:{cost:1}},{s:at+9,e:at+10,res:{cost:2}}],{[D]:{cost:3.5,sessions:2,priced:2,free:false,estimated:false}});
    out.stale=decorate([{s:at,e:at+1,pricing:{cost:1},res:{cost:null,source:'pending'}}],{[D]:{cost:1,sessions:1,priced:1,free:false,estimated:false}});
    costs.historyError=true;decorate([{s:at,e:at+1,res:{cost:null}}],null);out.errorNote=host.querySelector('.en-load-error')?.textContent;costs.historyError=false;
    out.noCharge=[...host.querySelectorAll('.en-dx')].filter(n=>n.dataset.dx!==String(day(2))).every(n=>!n.querySelector('.en-dx-cost'));
    out.legacyRefuel=(()=>{render({hasFuel:true,refuels:{...refuels,dayTotals:null}});return (fuelLine(day(2))||'').includes('Refuelling cost');})();
    m.fuelUsed=false;render({hasFuel:true,refuels:{...refuels,average:{l_per_100km:5.46}}});
    out.flat={d2:fuelLine(day(2)),d3:fuelLine(day(3)),dots:[...host.querySelectorAll('.en-tb[data-day]')].map(r=>!!r.querySelector('.en-fdot')),avg:host.querySelector('.en-fuel-avg')?.textContent};
    m.fuelUsed=true;
    render({hasFuel:false});out.ev={heads:host.querySelectorAll('.en-tb.h [data-ensort]').length,dots:host.querySelectorAll('.en-fdot').length,fuel:/Fuel|Petrol|L\/100/.test(host.textContent)};
    host.style.width='320px';out.narrow=host.querySelector('.en-pd').scrollWidth-host.querySelector('.en-pd').clientWidth;host.remove();return out;
  });
  assert.equal(perDay.badge.ac,'AC','AC charge shows the AC badge on the day pill');
  assert.equal(perDay.badge.dc,'DC','DC charge shows the DC badge on the day pill');
  assert.equal(perDay.badge.mixed,'AC + DC','a day with AC and DC charges shows AC + DC');
  assert.equal(perDay.badge.noCharge,null,'no charge on the day, no badge');
  assert.equal(perDay.today,true,'today first and marked');assert.ok(perDay.order[0]>perDay.order[1],'newest first');
  assert.deepEqual(perDay.heads,['day','km','bat','chg'],'four sortable columns, no petrol column');assert.ok(perDay.labels.every(l=>/^Sort by /.test(l)),'translated sort labels');
  assert.ok(perDay.unitHead.includes('Consumption')&&perDay.unitHead.includes('Charged'),'compact text headings: '+perDay.unitHead);
  assert.equal(perDay.sticky,'sticky');assert.ok(perDay.minH>=44,'rows are 44 px touch height: '+perDay.minH);
  assert.deepEqual(perDay.cells,[4,4,4,4],'Day, km, consumption, charged (no chevron)');assert.equal(perDay.cons[2],'13.4','kWh/100 km = 5.5 kWh over 41 km');assert.equal(perDay.cons[3],'–','no kWh/100 km under 1 km');
  assert.deepEqual(perDay.dots,[false,false,true,true],'amber fuel dot only on days with fuel activity');assert.equal(perDay.bar,0,'no consumption bars');
  assert.ok(perDay.noChevron,'cards do not expand: no chevron or aria-expanded');assert.ok(perDay.dotRole,'the fuel dot is an image with a label');
  assert.equal(perDay.weekday,new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'}).format(new Date(Date.UTC(2026,0,8))));
  assert.ok(perDay.overflow<=0&&perDay.narrow<=0,'no horizontal overflow at 390 and 320 px: '+perDay.overflow+'/'+perDay.narrow);
  assert.equal(perDay.d2,'Fuel consumed 2.1 L · 5.1 L/100 km | Fuel added 32.0 L · Refuelling cost €58.40','consumed and added are two lines');
  assert.deepEqual(perDay.tier,{soc:'64% → 73%',txt:'64% → 73%2 trips · 42 min driving',pill:'1h 12′',pillShown:true,total:'5.5 kWh total'},'bottom tier: '+JSON.stringify(perDay.tier));
  assert.equal(perDay.paid,'≈ €1.72','paid, estimated');assert.equal(perDay.free,'Free charging','free is not missing price');assert.equal(perDay.unpriced,'Price not set');assert.equal(perDay.mixed,'Free charging *','some sessions unpriced');assert.ok(perDay.noCharge,'no cost line on days without charging');
  assert.equal(perDay.notArchived,'Price not set','a day the backend has no total for is not priced');assert.equal(perDay.oldBackend,null,'an older backend without day totals: no day cost, never added up in the browser');
  assert.equal(perDay.browserSum,'€3.50','the day cost is the backend total, not a browser sum of the sessions');assert.equal(perDay.stale,null,'a charge edited but not read back hides its day cost');
  assert.equal(perDay.errorNote,'Charging costs could not be loaded.','a failed session read shows a note');assert.equal(perDay.legacyRefuel,false,'no refuelling day total from the backend: no refuelling cost line');
  assert.equal(perDay.flat.d2,'Fuel added 32.0 L · Refuelling cost €58.40','no fuel consumption without a real volume drop; the refuelling stays');
  assert.equal(perDay.flat.d3,null,'no empty fuel line');
  assert.deepEqual(perDay.flat.dots,[false,false,true,false]);assert.equal(perDay.flat.avg,'≈ 5.5 L/100 km (average)','the backend average is shown and labelled');
  assert.deepEqual(perDay.ev,{heads:4,dots:0,fuel:false},'electric car: nothing petrol-related');
  /* the session read end to end: a rejected sessions request shows one note and is not retried; a later success clears it
     and uses the backend's {rows, day_totals}; an answer that arrives after a newer read is dropped */
  const flow=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),now=Date.UTC(2026,0,10,12),t=fmt.dayStart(now,-1),at=t+3600e3,D='2026-01-09';
    const calls=[],answers=[];let mode='fail';
    const card={_c:{prefix:'s05'},_hass:{user:{is_admin:true},locale:{language:'en'},config:{currency:'EUR',time_zone:'UTC'},states:{},
      callWS:async m=>m.type==='frontend/get_user_data'?{value:{profiles:[],sessions:{}}}:{},
      companionRequest:(op,data)=>{calls.push([op,data]);if(op!=='sessions')return Promise.resolve({});
        if(mode==='fail')return Promise.reject(new Error('down'));
        if(mode==='hold')return new Promise(res=>answers.push(res));
        const rows=[{s:at,e:at+1,pricing:{cost:mode==='late'?9:1.5,source:'battery',estimated:false}}];
        return Promise.resolve(data.day_totals?{rows,day_totals:{[D]:{cost:1.5,sessions:1,priced:1,free:false,estimated:false}}}:rows);}}};
    const host=document.createElement('div');host.className='enpanel';document.body.append(host);
    const m={days:[{t,key:t,km:5,n:1,kwh:4,batteryUsed:1,fuel:0}],chg:[{s:at,e:at+1}],t0:t,now,timezone:'UTC',fuelUsed:false};
    const f=(n,d)=>new Intl.NumberFormat('en',{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
    const paint=()=>{host.innerHTML='<style>'+EN.styles+'</style><div class="en-body">'+EN.perDayTable(m,{lang:'en',fmt,now,hasFuel:false},f,x=>fmt.dm(x))+'</div>';costs.decorate(m,{});};
    const cost=()=>{const b=host.querySelector('.en-dx-cost b.cc-day-cost');return b&&!b.closest('.en-dx-cost').hidden?b.textContent.split(' · ')[0]:null;},note=()=>host.querySelector('.en-load-error')?.textContent||null;
    const costs=new EN.ChargingCosts(card,host);await costs.ready;const out={};
    out.failOk=await costs.history(m);paint();out.failNote=note();out.failCost=cost();
    await new Promise(r=>setTimeout(r,30));out.failCalls=calls.filter(c=>c[0]==='sessions').length;
    mode='ok';await costs.history(m);paint();out.okNote=note();out.okCost=cost();out.asked=calls.at(-1)[1].day_totals;
    mode='hold';const late=costs.history(m);mode='ok';const newer=await costs.history(m);
    mode='late';answers[0]([{s:at,e:at+1,pricing:{cost:9}}]);out.lateResult=await late;out.newer=newer;paint();out.afterLate=cost();out.pricing=m.chg[0].pricing.cost;
    /* a save while a period loads: nothing is decorated or sent, the load is marked and redone once it ends; an open edit waits */
    costs.loading=7;costs.rerun=()=>{out.reran=(out.reran||0)+1;};const sent=calls.length;out.whileLoading=await costs.refreshShown();out.sentWhileLoading=calls.length-sent;out.missed=costs.missedRun;
    costs.loading=0;out.resumed=costs.resume();out.resumedTwice=costs.resume();costs.dirty=true;costs.missedRun=true;out.dirtyResume=costs.resume();costs.dirty=false;costs.missedRun=false;
    /* an edit typed while the save read runs is never redrawn; one redraw follows the save or Cancel */
    out.reran=0;let drawn=0;const decorate=costs.decorate;costs.decorate=(...a)=>{drawn++;return decorate.apply(costs,a);};
    mode='hold';const pending=costs.refreshShown();costs.dirty=true;answers.at(-1)({rows:[],day_totals:{}});out.dirtyResult=await pending;out.drawnWhileDirty=drawn;out.flagged=costs.missedRun;
    costs.dirty=false;out.afterSave=costs.resume();out.rerunCount=out.reran;out.drawnAfter=drawn;costs.decorate=decorate;mode='ok';
    /* a closed sheet (autosave after closing): no sessions read, nothing drawn */
    host.remove();const before=calls.length;out.detached=await costs.refreshShown();out.detachedCalls=calls.length-before;
    return out;
  });
  assert.deepEqual([flow.whileLoading,flow.sentWhileLoading,flow.missed,flow.resumed,flow.resumedTwice,flow.reran,flow.dirtyResume],[false,0,true,true,false,1,false],'a save during a period load never decorates the old body; the load is redone once, not during an edit');
  assert.deepEqual([flow.dirtyResult,flow.drawnWhileDirty,flow.flagged],[false,0,true],'a busy editor is not redrawn after the read');
  assert.deepEqual([flow.afterSave,flow.rerunCount,flow.drawnAfter],[true,1,0],'exactly one redraw (the period load) after save or Cancel');
  assert.deepEqual([flow.detached,flow.detachedCalls],[false,0],'a detached sheet sends no sessions request');
  assert.equal(flow.failOk,true);assert.equal(flow.failNote,'Charging costs could not be loaded.','a failed session read shows the note');assert.equal(flow.failCost,null,'and no day cost');
  assert.equal(flow.failCalls,1,'a failed read is not retried by itself');
  assert.equal(flow.okNote,null,'a later successful read clears the note');assert.equal(flow.okCost,'€1.50','the {rows, day_totals} reply gives the day cost');assert.equal(flow.asked,true,'the card asks for day totals');
  assert.equal(flow.lateResult,false,'an answer that arrives after a newer read is dropped');assert.equal(flow.newer,true);assert.equal(flow.afterLate,'€1.50','the late answer does not replace the newer totals');assert.equal(flow.pricing,1.5,'nor the newer pricing');
  /* ───── final-release-quality: odometer split, session matching, autosave, cost states, charger/battery side ───── */
  const split=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,U=Date.UTC,m5=min=>min*60000;
    const run=(odo,pow,tz,t0,days)=>{const m=EN.model({batt:[],ac:[],dc:[],fuel:[],odo:odo.map(([t,v])=>[t,String(v)]),pow},pow.at(-1)[0]+3600000,18.4,t0,days,true,tz);return m.days.map(d=>d.km);};
    const a=U(2026,0,1,23,50),b=U(2026,0,2,0,0),c=U(2026,0,2,0,20);
    const utc=run([[a,1000],[b,1004],[c,1012]],[[a,'on'],[c,'off']],'UTC',U(2026,0,1),2);
    /* a drive fully inside one day keeps its whole distance on that day */
    const i1=U(2026,0,1,10,0),i2=U(2026,0,1,10,30),inside=run([[i1,500],[i2,503]],[[i1,'on'],[i2,'off']],'UTC',U(2026,0,1),2);
    /* DST: Athens clocks go forward on 2026-03-29 (a 23 h day); two drives, one over each midnight */
    const d1=U(2026,2,28,21,50),d2=U(2026,2,28,22,0),d3=U(2026,2,28,22,20),e1=U(2026,2,29,20,50),e2=U(2026,2,29,21,0),e3=U(2026,2,29,21,10);
    const dst=run([[d1,1000],[d2,1004],[d3,1012],[e1,1012],[e2,1017],[e3,1020]],[[d1,'on'],[d3,'off'],[e1,'on'],[e3,'off']],'Europe/Athens',U(2026,2,27,22,0),3);
    /* no odometer sample strictly inside the drive: the distance is shared by elapsed time (an estimate) and conserved */
    const fb=run([[a,1000],[c,1012]],[[a,'on'],[c,'off']],'UTC',U(2026,0,1),2);
    const g1=U(2026,0,1,23,30),g2=U(2026,0,2,1,0),sixty=run([[g1,2000],[g2,2060]],[[g1,'on'],[g2,'off']],'UTC',U(2026,0,1),2);
    const m1=U(2026,0,1,12,0),m2=U(2026,0,3,12,0),multi=run([[m1,0],[m2,96]],[[m1,'on'],[m2,'off']],'UTC',U(2026,0,1),3);
    return {utc,inside,dst,fb,sixty,multi};
  });
  assert.deepEqual(split.utc,[4,8],'a drive over midnight is split by the odometer samples (23:50=1000, 00:00=1004, 00:20=1012)');
  assert.deepEqual(split.inside,[3,0],'a drive inside a day keeps its distance');
  assert.deepEqual(split.dst,[4,13,3],'DST day: parts follow the Home Assistant day boundaries and add up to 20 km');
  assert.deepEqual(split.fb,[4,8],'no sample inside the drive: shared by elapsed time, 12 km conserved');
  assert.deepEqual(split.sixty,[20,40],'60 km from 23:30 to 01:00 without samples: 20 + 40');
  assert.deepEqual(split.multi,[24,48,24],'a two-day drive without samples is shared by elapsed time: 96 km conserved');
  const match=await page.evaluate(()=>{
    const M=window.__DEEPAL_COMPANION_ENERGY.matchBackendRow,p=n=>({cost:n});
    return {
      byId:M({id:'a',s:1000},[{id:'a',s:5000,pricing:p(1)},{id:'b',s:1000,pricing:p(2)}])?.pricing.cost,
      twin:M({s:1000},[{id:'x',s:1000},{id:'y',s:1000}]),
      single:M({s:1000},[{id:'x',s:1000,pricing:p(3)},{id:'y',s:2000}])?.pricing.cost,
      recorder:M({s:1000},[{id:'recorder_1',s:1000,origin:'recorder',pricing:p(4)}]),recorderUnpriced:M({s:1000},[{id:'x',s:1000,origin:'recorder'}]),archived:M({s:1000},[{id:'x',s:1000,origin:'recorder',pricing:p(7)}])?.pricing.cost,
      recorderId:M({id:'recorder_1',s:1000},[{id:'recorder_1',s:1000,pricing:p(5)}]),
      off:M({s:1000},[{id:'x',s:2000,pricing:p(6)}])};
  });
  assert.equal(match.byId,1,'a stable id matches even when the start differs');
  assert.equal(match.twin,null,'two candidates with the same start stay unmatched');assert.equal(match.single,3,'exactly one same-start row matches');
  assert.equal(match.recorder,null,'recorder-only rows are never matched');assert.equal(match.recorderUnpriced,null);assert.equal(match.archived,7,'an archived charge from the Recorder matches like any other');assert.equal(match.recorderId,null);assert.equal(match.off,null,'no tolerance: another start is unmatched');
  const autosave=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,out={};
    const make=()=>{const sets=[],held=[];let mode='hold';
      const card={_c:{prefix:'t'+Math.random()},_hass:{user:{is_admin:true,id:'u'},locale:{language:'en'},config:{currency:'EUR',time_zone:'UTC'},states:{},
        callWS:async m=>{if(m.type==='frontend/get_user_data')return {value:{profiles:[{id:'home',name:'Home',price:0.2,free:false,source:'battery',entity:'',efficiency:90}],sessions:{}}};
          sets.push(JSON.parse(JSON.stringify(m.value)));if(mode==='conflict')throw new Error('Charging profiles changed elsewhere. Reload before saving.');if(mode==='ok')return {};return new Promise(res=>held.push(res));}}};
      const host=document.createElement('div');host.className='enpanel';document.body.append(host);return {card,host,sets,held,setMode:v=>{mode=v;}};};
    const open=async x=>{const costs=new EN.ChargingCosts(x.card,x.host);await costs.ready;costs.editor='profiles';costs.editorNode=document.createElement('div');x.host.append(costs.editorNode);costs.renderEditor();return costs;};
    const type=(costs,value)=>{const input=costs.editorNode.querySelector('[name=price]');input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));};
    const tick=()=>new Promise(r=>setTimeout(r,0));
    /* close during a save: the save in flight finishes, then what was typed meanwhile is sent, then the editor closes */
    {const x=make(),costs=await open(x);type(costs,'0.31');const first=costs.autoSaveProfiles();await tick();type(costs,'0.42');
      costs.editorNode.querySelector('[data-cc=close]').click();await tick();out.closedEarly=costs.editor===null;x.held[0]({});await first;
      for(let i=0;i<20&&x.held.length<2;i++)await tick();x.held[1]?.({});for(let i=0;i<20&&costs.editor!==null;i++)await tick();
      out.sets=x.sets.map(v=>v.profiles[0].price);out.closed=costs.editor===null;out.saving=costs.saving;costs.dispose();}
    /* an invalid price on close keeps the editor open with a message and sends nothing; closing again discards */
    {const x=make(),costs=await open(x);type(costs,'-5');costs.editorNode.querySelector('[data-cc=close]').click();for(let i=0;i<20;i++)await tick();
      out.invalidOpen=costs.editor==='profiles';out.invalidSent=x.sets.length;out.invalidMsg=costs.editorNode.querySelector('[role=status]').textContent;
      costs.editorNode.querySelector('[data-cc=close]').click();for(let i=0;i<20&&costs.editor!==null;i++)await tick();out.invalidDiscard=costs.editor===null;costs.dispose();}
    /* a conflict says so, never "saved on this device only" */
    {const x=make();x.setMode('conflict');const costs=await open(x);type(costs,'0.5');await costs.autoSaveProfiles();out.conflict=costs.message;out.conflictLocal=JSON.parse(localStorage.getItem(costs.cacheKey)||'null')?.profiles?.[0]?.price??null;costs.dispose();}
    /* repeated cleanup is safe, and a save that ends after cleanup writes nothing into the closed sheet */
    {const x=make(),costs=await open(x);type(costs,'0.7');const run=costs.autoSaveProfiles();await tick();const status=costs.editorNode.querySelector('[role=status]');const before=status.textContent;
      costs.dispose();costs.dispose();x.held[0]({});await run;out.cleanup=status.textContent===before&&costs.disposed===true;}
    /* dispose during a save: the edit typed meanwhile is still sent once, after the save in flight */
    {const x=make(),costs=await open(x);type(costs,'0.31');const first=costs.autoSaveProfiles();await tick();type(costs,'0.42');
      costs.dispose();x.held[0]({});await first;for(let i=0;i<20&&x.held.length<2;i++)await tick();x.held[1]?.({});for(let i=0;i<20;i++)await tick();
      out.disposeSets=x.sets.map(v=>v.profiles[0].price);}
    return out;
  });
  assert.deepEqual(autosave.sets,[0.31,0.42],'newer edits made during a save are sent after it');assert.equal(autosave.closedEarly,false,'the editor stays until the saves are done');
  assert.equal(autosave.closed,true);assert.equal(autosave.saving,false);
  assert.equal(autosave.invalidOpen,true);assert.equal(autosave.invalidSent,0);assert(autosave.invalidMsg.includes('Not saved'),'invalid entry on close: '+autosave.invalidMsg);assert.equal(autosave.invalidDiscard,true,'a second close discards');
  assert(autosave.conflict.includes('Changed elsewhere')&&!autosave.conflict.includes('this device'),'conflict message: '+autosave.conflict);assert.equal(autosave.conflictLocal,0.2,'the local copy returns to the last saved one');
  assert.equal(autosave.cleanup,true,'repeated cleanup is safe and writes nothing after it');
  assert.deepEqual(autosave.disposeSets,[0.31,0.42],'an edit typed during a save is sent once after dispose');
  const sides=await page.evaluate(async()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,out={},T0=Date.UTC(2026,0,1),MONTH=T0,NEXT=Date.UTC(2026,1,1);
    const money=v=>'€'+v.toFixed(2),ctx={lang:'en',currency:'EUR'},day=n=>T0+n*864e5+36e5;
    const tl=fuel=>({month:MONTH,next:NEXT,prev:T0-864e5,now:NEXT+1,fuel,km:100,fm:null,money});
    const priced=[{s:day(1),e:day(1)+36e5,pricing:{cost:2,free:false,energy:10,estimated:false}}];
    out.evKm=/cct-km/.test(EN.costTimelineTop(priced,tl(null),ctx));
    out.phevErr=EN.costTimelineTop(priced,tl({error:true}),ctx);
    const fuelCard={_hasFuel:()=>true,_hass:{companionRequest:()=>Promise.reject(new Error('down'))},_c:{}},evCard={_hasFuel:()=>false,_hass:{companionRequest:()=>Promise.reject(new Error('down'))},_c:{}};
    out.load=await window.__DEEPAL_COMPANION_FUEL.loadMonth(fuelCard,MONTH,NEXT);out.loadEv=await window.__DEEPAL_COMPANION_FUEL.loadMonth(evCard,MONTH,NEXT);
    /* Free only for pricing.free; a price of 0 on a paid tariff is money; a recorder-only charge waits to be archived */
    const rows=EN.costTimelineCharges([{s:day(2),e:day(2)+1,pricing:{cost:0,free:true,energy:5}},{s:day(3),e:day(3)+1,pricing:{cost:0,free:false,energy:5}},{s:day(4),e:day(4)+1,origin:'recorder',id:'recorder_1',kwh:6}],tl(null),ctx).sort((a,b)=>a.t-b.t).map(r=>r.html);
    out.free=/Free/.test(rows[0]);out.zero=!/Free/.test(rows[1])&&rows[1].includes('€0.00');out.waiting=rows[2].includes('Waiting to be archived')&&!rows[2].includes('Not priced');out.batteryOnly=rows[2].includes('added to battery (estimated)');
    const top=EN.costTimelineTop([...priced,{s:day(4),e:day(4)+1,origin:'recorder',id:'recorder_1',kwh:6}],tl(null),ctx);out.waitingKm=/cct-km/.test(top);out.waitingPending=top.includes('1 unpriced');
    /* the profile list: kWh come from the backend's priced energy, never undercounted silently */
    const card={_c:{prefix:'u'},_hass:{user:{is_admin:true},locale:{language:'en'},config:{currency:'EUR',time_zone:'UTC'},states:{},callWS:async m=>m.type==='frontend/get_user_data'?{value:{profiles:[{id:'p',name:'P',price:0.2,free:false,source:'battery',entity:'',efficiency:90}],sessions:{[String(Math.round(day(1)/1000))]:{start:day(1),profile:{id:'p'},energy:null,total:null},[String(Math.round(day(9)/1000))]:{start:day(9),profile:{id:'p'},energy:null,total:null}}}}:{}}};
    const host=document.createElement('div');document.body.append(host);const costs=new EN.ChargingCosts(card,host);await costs.ready;costs.model={chg:[{s:day(1),pricing:{energy:12.5}}]};costs.editor='profiles';costs.editorNode=document.createElement('div');host.append(costs.editorNode);costs.renderEditor();
    out.usage=costs.editorNode.querySelector('.cc-loc-t em').textContent;costs.dispose();
    /* Per day: the charging time is the backend's active_ms (a held live session does not grow); without it the label says session duration */
    const now=T0+10*36e5,t=EN.periodDayStart(0,'UTC',now),f=(n,d)=>String(n.toFixed(d)),fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const pd=chg=>{const h=document.createElement('div');h.innerHTML=EN.perDayTable({days:[{t,key:t,km:0,kwh:5,n:1}],chg,drv:[],batt:[],timezone:'UTC',fuelUsed:false},{lang:'en',fmt,now,hasFuel:false},f,()=>'d');const pill=h.querySelector('.en-dx-cost');return [pill.dataset.dur,pill.dataset.durKind,pill.title];};
    out.held=pd([{s:T0,e:now,live:true,dc:false,active_ms:600000}]);out.plain=pd([{s:T0,e:T0+36e5,dc:false}]);
    return out;
  });
  assert.equal(sides.evKm,true,'an electric car shows its cost per km');assert(!/cct-km/.test(sides.phevErr)&&sides.phevErr.includes('<b>—</b>'),'a failed fuel read hides the total and the cost per km');
  assert.deepEqual(sides.load,{error:true});assert.equal(sides.loadEv,null,'an electric car just has no fuel data');
  assert.equal(sides.free,true);assert.equal(sides.zero,true,'a price of 0 on a paid tariff is money, not Free');assert.equal(sides.waiting,true,'recorder-only: Waiting to be archived');assert.equal(sides.batteryOnly,true);
  assert.equal(sides.waitingKm,false,'unarchived charge: cost per km stays hidden');assert.equal(sides.waitingPending,true);
  assert.equal(sides.usage,'2 charges · ≥ 12.5 kWh','profile usage uses the priced energy and marks a lower bound');
  assert.deepEqual(sides.held,['10′','active','Charging time'],'a held live session shows its active time');assert.deepEqual([sides.plain[1],sides.plain[2]],['session','Session duration']);
  const states=await page.evaluate(async()=>{
    const {costState,costStateText,energyChartMarkup}=await import('/deepal_companion/frontend/companion-cost-design.js');
    const panel={t:(k,...a)=>k.replace(/\{(\d+)\}/g,(_,i)=>a[i]),_hass:window.testHass,sessionFormat:()=>({number:new Intl.NumberFormat('en'),money:new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}),date:new Intl.DateTimeFormat('en'),time:new Intl.DateTimeFormat('en')})},money=panel.sessionFormat().money;
    const text=s=>costStateText(panel,money,s);
    const kinds=[{sessions:0},{sessions:3,priced:0,unpriced:3},{sessions:3,priced:2,unpriced:1,cost:4.5},{sessions:2,priced:2,free:2,cost:0},{sessions:2,priced:2,free:1,cost:0},{sessions:2,priced:2,free:0,cost:7}].map(s=>[costState(s).kind,text(costState(s))]);
    const foot=(summary)=>{window.__DEEPAL_COMPANION_UI.format(window.testHass);const html=energyChartMarkup(panel,summary,{end:Date.now(),period:7}),d=document.createElement('div');d.innerHTML=html;return d.querySelector('.energy-foot span:last-child').textContent;};
    const f1=foot({cost:999,unpriced:5,period:{sessions:3,paid_sessions:2,free_sessions:1,unpriced:0,cost:4.5}}),f2=foot({cost:999,unpriced:0,period:{sessions:4,paid_sessions:0,free_sessions:0,unpriced:4,cost:0}});
    return {kinds,f1,f2};
  });
  assert.deepEqual(states.kinds,[['none','—'],['unpriced','—'],['partial','≥ €4.50'],['free','Free charging'],['full','€0.00'],['full','€7.00']],'one cost-state helper: free only when every session is free, a partial total is marked, nothing is 0');
  assert(states.f1.includes('€4.50')&&!states.f1.includes('999'),'the footer shows the selected period, not all time: '+states.f1);assert(states.f2.includes('—')&&states.f2.includes('4 not priced'),'only unpriced sessions: a dash and the count: '+states.f2);
  console.log('PASS: costs tab totals and currencies, weekly columns, the This month list (Free, Not priced, newest first, no profiles button), and the Per day table.');
  console.log('PASS: HA-zone day boundaries across DST, no browser-time fallback, and aggregate estimate marker.');
  console.log('PASS: odometer split at midnight, session matching, autosave close/conflict/cleanup, cost states, charger vs battery side, active time.');
  /* the daily chart uses ONE energy basis: charger side only when every session shown has it, else battery side for all */
  const chart=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,now=Date.UTC(2026,5,10,12),h=36e5,fmt=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}});
    const series=rows=>{const d=document.createElement('div');d.innerHTML=EN.renderChargingChart(rows,'en',now,{fmt,currency:'EUR'});return JSON.parse(d.querySelector('.cc-charts').dataset.ccSeries).map(x=>x.energy).filter(Boolean);};
    const both=[{s:now-30*h,e:now-29*h,kwh:8,pricing:{energy:10,cost:2}},{s:now-29.5*h,e:now-29*h,kwh:5,pricing:{energy:6,cost:1}}];
    const mixed=[{s:now-30*h,e:now-29*h,kwh:8,pricing:{energy:10,cost:2}},{s:now-29.5*h,e:now-29*h,kwh:5}];
    const batt=[{s:now-30*h,e:now-29*h,kwh:8},{s:now-29.5*h,e:now-29*h,kwh:5}];
    const gaps=[{s:now-30*h,e:now-29*h,kwh:null,pricing:{energy:null}},{s:now-29.5*h,e:now-29*h,kwh:0},{s:now-60*h,e:now-59*h,kwh:4}];
    return {both:series(both),mixed:series(mixed),batt:series(batt),gaps:series(gaps)};
  });
  assert.deepEqual(chart.both,[16],'every session has the charger side: the day is the sum of charger sides');
  assert.deepEqual(chart.mixed,[13],'one session lacks the charger side: the whole day is on the battery side (8+5), never 10+5');
  assert.deepEqual(chart.batt,[13],'battery-side-only days add the battery side');
  assert.deepEqual(chart.gaps,[4],'missing and zero energy add nothing and never become a number');
  console.log('PASS: the daily charging chart keeps one energy basis per chart.');
  /* An amount that includes an estimated cost is marked in the chart tooltips too; receipts, measured and free ones are not. */
  const marks=await page.evaluate(()=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:'en'},config:{time_zone:'UTC'}}),month=Date.UTC(2026,0,1),next=Date.UTC(2026,1,1);
    const money=v=>new Intl.NumberFormat('en',{style:'currency',currency:'EUR'}).format(v),ctx={fmt:F,lang:'en',currency:'EUR'};
    const row=(day,cost,estimated,free=false)=>({s:Date.UTC(2026,0,day,10),e:Date.UTC(2026,0,day,11),kwh:5,pricing:{energy:6,cost,free,estimated:true,cost_estimated:estimated}});
    const rows=[row(2,2,true),row(3,1,false),row(9,4,false),row(16,0,false,true),row(23,null,false),row(24,3,true),row(30,0,false)];
    const fuel={currency:'GBP',rows:[{t:Date.UTC(2026,0,2,9),total:50,currency:'GBP',litres:30}],summary:{count:1,cost:50,unpriced_count:0}};
    const weeks=tl=>{const h=document.createElement('div');h.innerHTML=EN.costTimelineTop(rows,{month,next,fuel:tl,fm:{money},money},ctx);const g=[...h.querySelectorAll('[data-cct-week]')];
      return {tips:g.map(n=>n.dataset.tip.replace(/^[^·]*· /,'')),heads:g.map(n=>n.querySelector('.tv')?.textContent||''),legend:h.querySelector('.cct-lg .e em').textContent};};
    const now=Date.UTC(2026,0,31,12),d=document.createElement('div');document.body.append(d);
    d.innerHTML=EN.renderChargingChart(rows,'en',now,{fmt:F,currency:'EUR'});
    const titles=[...d.querySelectorAll('rect title')].map(n=>n.textContent).filter(t=>t.includes('€')&&!t.endsWith(': 0 €'));
    d.remove();
    return {ev:weeks(null),phev:weeks(fuel),titles};
  });
  assert.deepEqual(marks.ev.tips,['Electricity ≈ €3.00','Electricity €4.00','Electricity Free','Electricity ≈ €3.00 · 1 unpriced','Electricity €0.00']);
  assert.deepEqual(marks.ev.heads,['≈ €3.00','€4.00','Free','≈ €3.00','€0.00']);
  assert.equal(marks.ev.legend,'≈ €10.00');
  assert.ok(marks.phev.tips[0].startsWith('Electricity ≈ €3.00 · Fuel '),'the fuel receipt is not marked: '+marks.phev.tips[0]);
  assert.ok(!marks.phev.tips[0].split('Fuel ')[1].includes('≈'));
  assert.equal(marks.titles.filter(t=>t.includes('≈')).length,2,'the two days with an estimated cost: '+marks.titles.join(' | '));
  assert.ok(marks.titles.some(t=>t.endsWith(': 4 €')),'a measured day stays unmarked');
  console.log('PASS: cost chart tooltips mark estimated amounts only.');
};
