const assert=require('assert');
/* Regression: Charger Setup is three steps (the charger, how charging stops, the mode) and the optional sensors. Checks: one step
   is open at a time and a closed one says what was chosen; choosing the charger fills in the stop control and its direction by
   itself; every choice saves at once (device, control, direction, mode); the later steps are locked until a control exists;
   "Charge anyway" only shows while the charger is stopped; nothing overflows at 320 px. The page talks to a mocked backend, so
   no charger is ever touched.
   Run: CHARGER_PAGE_ONLY=1 node tests/test_browser.cjs */
const BOX='.cl';
module.exports=async page=>{
  await page.setViewportSize({width:1440,height:1050});
  const panel=page.locator('deepal-companion-panel');
  await require('./cc_nav.cjs').deep(page);
  await page.evaluate(()=>{
    const h=window.testHass;if(h.chargerMock)return;h.chargerMock=true;const orig=h.callWS;
    /* live values: a lock, a switch, a power sensor (0 W) and an energy sensor (12.4 kWh) */
    h.states['lock.v2c_lock']={state:'locked',attributes:{friendly_name:'V2C lock'}};
    h.states['switch.v2c_charge']={state:'off',attributes:{friendly_name:'V2C charge'}};
    h.states['sensor.power_total']={state:'0',attributes:{friendly_name:'Power Total',unit_of_measurement:'W'}};
    h.states['sensor.charge_energy_once']={state:'12.4',attributes:{friendly_name:'Charge Energy Once',unit_of_measurement:'kWh'}};
    window.__cl={config:{mode:'off',device_id:null,control:null,on_stops:true,power:null,energy:null,profile:'auto',stop_option:null,start_option:null,start_button:null,status:null},command:null,phase:'off',target:80,soc:62,plugged:true,charging:true,control:{entity:null,state:null,name:null},device:null,failed:null,last:null,engaged:false,now:Date.now()/1000,
      devices:[{id:'d1',name:'V2C Trydan'},{id:'d2',name:'Garage wallbox'}],entities:[],sets:[],resumes:0,
      all_controls:[{entity:'lock.door',name:'lock.door',fit:false},{entity:'switch.garage_pump',name:'Garage pump',fit:false},{entity:'input_boolean.charge_stop',name:'Stop charging',fit:true},{entity:'switch.v2c_charge',name:'V2C charge',fit:true}],
      test:{last:null,block:'not_charging',block_text:'Plug in and start charging to test.'},tests:0,
      power_sensors:[{entity:'sensor.power_total',name:'Power Total',fit:true},{entity:'sensor.grid_power',name:'Grid power',fit:false}],energy_sensors:[{entity:'sensor.charge_energy_once',name:'Charge Energy Once'}]};
    const ents={d1:[{entity:'lock.v2c_lock',name:'V2C lock'},{entity:'switch.v2c_charge',name:'V2C charge'}],d2:[{entity:'switch.wb_pause',name:'Pause'}]};
    const snap=()=>JSON.parse(JSON.stringify(window.__cl));
    const FEYREE={entity:'select.wb_toggle',name:'Toggle charging'};
    h.callWS=async m=>{
      if(m.op==='charger_limit_get')return snap();
      if(m.op==='charger_limit_set'){const c=window.__cl,v=m.data.value;c.sets.push(v);
        if('profile' in v){c.config.profile=v.profile;
          if(v.profile==='feyree'){c.config.control=FEYREE.entity;c.config.stop_option='Stop charging';c.config.start_option='Start charging';c.entities=[FEYREE];c.command={kind:'select',stop:'Stop charging',start:'Start charging',identified:true,options:['Start charging','Stop charging','Waiting for command'],buttons:[]};}
          else{c.config.control=ents.d1[0].entity;c.config.stop_option=c.config.start_option=null;c.entities=ents.d1;c.command=null;}
          return snap();}
        if('stop_option' in v||'start_option' in v){Object.assign(c.config,v);c.command.identified=!!(c.config.stop_option&&c.config.start_option);c.command.stop=c.config.stop_option;c.command.start=c.config.start_option;return snap();}
        if('device_id' in v){c.config.device_id=v.device_id;c.entities=ents[v.device_id]||[];if(v.device_id){c.config.control=c.entities[0].entity;c.config.on_stops=c.config.control.startsWith('lock.')||c.config.control.includes('pause');const o=(c.offers||{})[v.device_id]||{};if(o.power)c.config.power=o.power;if(o.energy)c.config.energy=o.energy;}else c.config.control=null;}
        else if('control' in v)c.config.control=v.control;
        if('on_stops' in v)c.config.on_stops=v.on_stops;
        if('power' in v)c.config.power=v.power;if('energy' in v)c.config.energy=v.energy;
        if('mode' in v)c.config.mode=v.mode;
        c.phase=c.config.mode==='off'?'off':'waiting';return snap();}
      if(m.op==='charger_limit_test'){window.__cl.tests++;window.__cl.test={last:{result:'running',started:window.__cl.now,finished:null},block:'running',block_text:'A stop test is already running.'};return snap();}
      if(m.op==='charger_limit_resume'){window.__cl.resumes++;window.__cl.phase='paused';window.__cl.engaged=false;return snap();}
      return orig(m);};
  });
  await require('./cc_nav.cjs').open(page,'charger-setup');
  await page.waitForFunction(box=>{const x=window.__dq(box);return !!x&&x.querySelectorAll('#cl-device option').length===3;},BOX);
  const S=sel=>panel.locator(BOX+' '+sel);
  const head=key=>S('[data-step='+key+']>.cl-head'),line=key=>head(key).evaluate(h=>[h.querySelector('.cl-t').textContent,h.querySelector('small').textContent,h.querySelector('.cl-end').textContent,h.getAttribute('aria-expanded')]);
  const step=async key=>{if(await head(key).getAttribute('aria-expanded')!=='true')await head(key).click();await S('[data-step='+key+']>.cl-body').waitFor();};
  const radios=()=>S('[data-f=on_stops] [role=radio]').evaluateAll(bs=>bs.map(b=>[b.querySelector('span').firstChild.textContent,b.getAttribute('aria-checked')]));

  assert.deepEqual(await line('charger'),['1. The charger','Choose your charger','','true'],'the first step is open');
  assert.deepEqual([await line('stop'),await line('mode')],[['2. How does charging stop?','Choose the charger first','Afterwards','false'],['3. Mode','Trial or for real','Afterwards','false']],'the other two wait and say so');
  assert.deepEqual([await head('stop').isDisabled(),await head('mode').isDisabled()],[true,true],'they cannot be opened yet');
  assert.equal(await S('.cl-steps').getAttribute('aria-label'),'Step 1 of 3');
  assert.equal(await panel.locator('.cc-sheet[data-kind="charger-setup"] .cl').count(),1,'the charger limit is the Charger Setup workspace of the Control Center');
  assert.equal(await panel.locator('nav [data-mode]').count(),0,'no panel menu: the Control Center is the only navigation');
  assert.equal(await S('.cl-chip').isHidden(),true,'nothing is running yet: no status');
  assert.equal(await S('[data-r=control]').isHidden(),true,'no stop control before a charger is chosen');
  assert.equal(await S('[data-r=polarity]').isHidden(),true);
  assert.equal(await S('[data-r=profile]').isHidden(),true,'no charger type before a charger is chosen');
  assert.equal(await S('[data-step=sensors]').isHidden(),true,'the power and energy sensors wait for a charger too');
  assert.equal(await S('[data-f=mode] button').first().isDisabled(),true,'the mode is locked until there is a control');

  /* choosing the charger fills the rest by itself */
  await S('#cl-device').selectOption('d1');
  await page.waitForFunction(box=>window.__dq(box+' #cl-control').value==='lock.v2c_lock',BOX);
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets[0]),{device_id:'d1'},'only the charger is sent, the backend resets the control');
  assert.equal(await S('[data-val=control]').textContent(),'Locked','the live value beside Stop control says the lock state');
  assert.equal(await S('[data-val=device]').count(),0,'the charger row has no live value');
  assert.equal(await S('[data-f=mode] button').first().isDisabled(),false,'the mode is available now');
  assert.deepEqual((await line('charger')).slice(1),['V2C Trydan \u00b7 V2C lock','','true'],'the open step names the charger and its control');
  assert.equal(await S('.cl-steps').getAttribute('aria-label'),'Step 2 of 3');
  /* Continue opens the next step and saves nothing: every choice was saved when it was made */
  const saves=()=>page.evaluate(()=>window.__cl.sets.length),before=await saves();
  await S('[data-next=stop]').click();
  assert.deepEqual([(await line('charger'))[3],(await line('charger'))[2],(await line('stop'))[3]],['false','Change','true'],'one step is open at a time');
  assert.equal(await saves(),before,'Continue saves nothing');
  assert.equal(await page.evaluate(box=>{const h=window.__dq(box+' [data-step=stop]>.cl-head');return h.getRootNode().activeElement===h;},BOX),true,'the keyboard moves on to the step that opened');
  assert.deepEqual(await radios(),[['When the lock unlocks','false'],['When the lock locks','true']],'a lock says it in words; it stops when locked');
  assert.equal(await S('.cl-polhint').isHidden(),true,'no guess, nothing to explain');
  await page.evaluate(()=>{window.__cl.control_guess=true;});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>!window.__dq(box+' .cl-polhint').hidden,BOX);
  assert.equal(await S('.cl-polhint').textContent(),'Companion guessed this from the names. Check that this position stops charging.','a guess is called a guess');
  await page.evaluate(()=>{window.__cl.control_guess=false;});
  await step('sensors');assert.equal(await S('#cl-power').isVisible()&&await S('#cl-energy').isVisible(),true,'the sensors are there once a charger is chosen');
  await step('charger');

  /* the Charger type dropdown sits directly above the Stop control: Auto by default; Feyree swaps the polarity row for one read-only line */
  assert.deepEqual(await S('#cl-profile option').allTextContents(),['Auto (switch or lock)','Feyree (Tuya Local)'],'two charger types');
  assert.equal(await S('#cl-profile').inputValue(),'auto','Auto is the default, so saved setups look the same');
  assert.equal(await S('label[for=cl-profile]').textContent(),'Charger type');
  assert.equal(await S('#cl-profile').evaluate(e=>Math.round(e.getBoundingClientRect().height)),44,'the same 44 px select');
  await S('#cl-profile').selectOption('feyree');
  await page.waitForFunction(()=>window.__cl.config.profile==='feyree');
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{profile:'feyree'},'only the type is sent, the backend picks the command');
  await page.waitForFunction(box=>window.__dq(box+' #cl-control').value==='select.wb_toggle',BOX);
  await step('stop');
  assert.equal(await S('[data-f=on_stops]').isHidden(),true,'no position to choose for a command charger');
  assert.equal(await S('.cl-polhint').textContent(),'Stops with \u201cStop charging\u201d \u00b7 restarts with \u201cStart charging\u201d','one read-only line');
  assert.equal(await S('.cl-pick').isHidden(),true,'no pickers when both commands were identified');
  await page.evaluate(()=>{window.__cl.command.identified=false;window.__cl.command.stop=null;window.__cl.config.stop_option=null;});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>!window.__dq(box+' .cl-pick').hidden,BOX);
  assert.equal(await S('.cl-polhint').isHidden(),true,'the line gives way to the two pickers');
  assert.deepEqual(await S('#cl-stopopt option').allTextContents(),['Choose the command','Start charging','Stop charging','Waiting for command']);
  await S('#cl-stopopt').selectOption('Stop charging');
  await page.waitForFunction(()=>window.__cl.config.stop_option==='Stop charging');
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{stop_option:'Stop charging'});
  await page.waitForFunction(box=>window.__dq(box+' .cl-pick').hidden,BOX);
  await step('charger');
  await S('#cl-profile').selectOption('auto');
  await page.waitForFunction(()=>window.__cl.config.profile==='auto'&&window.__cl.config.control==='lock.v2c_lock');
  await page.waitForFunction(box=>window.__dq(box+' [data-f=on_stops]').hidden===false,BOX);

  /* a switch says On / Off, and the direction saves at once */
  await S('#cl-control').selectOption('switch.v2c_charge');
  await page.waitForFunction(()=>window.__cl.config.control==='switch.v2c_charge');
  assert.equal(await S('[data-val=control]').textContent(),'Off','the live value beside Stop control: the switch is off');
  assert.equal(await S('[data-val=control]').getAttribute('data-muted'),'false','a live value is not muted');
  await step('stop');
  assert.deepEqual((await radios()).map(x=>x[0]),['When the switch turns off','When the switch turns on'],'a switch says it in its own words');
  await S('[data-f=on_stops] button').first().click();
  await page.waitForFunction(()=>window.__cl.config.on_stops===false);
  assert.deepEqual((await radios()).map(x=>x[1]),['true','false'],'the choice is marked');
  /* Test stop: off with a short reason while the car is not charging; confirm first; the result shows when the backend has it */
  assert.equal(await S('.cl-tbtn').textContent(),'Test stop');
  assert.equal(await S('.cl-tbtn').isDisabled(),true,'not charging: the test button is off');
  assert.equal(await S('.cl-testmsg').textContent(),'Plug in and start charging to test.','and says why');
  await page.evaluate(()=>{window.__cl.test={last:null,block:null,block_text:null};});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>!window.__dq(box+' .cl-tbtn').disabled,BOX);
  assert.equal(await S('.cl-testmsg').isHidden(),true,'charging: nothing to explain');
  await S('.cl-tbtn').click();
  await panel.locator('dialog.companion-confirm [data-no]').click();
  assert.equal(await page.evaluate(()=>window.__cl.tests),0,'Cancel sends nothing');
  await S('.cl-tbtn').click();
  assert.equal(await panel.locator('dialog.companion-confirm p').textContent(),'This stops charging now to test the settings, then starts it again.');
  await panel.locator('dialog.companion-confirm [data-yes]').click();
  await page.waitForFunction(()=>window.__cl.tests===1);
  await page.waitForFunction(box=>window.__dq(box+' .cl-testmsg').textContent==='Testing the stop\u2026',BOX);
  assert.equal(await S('.cl-tbtn').isDisabled(),true,'off while the test runs');
  await page.evaluate(()=>{window.__cl.test={last:{result:'ok',took:12,restarted:true,started:window.__cl.now,finished:window.__cl.now},block:null,block_text:null};});
  await page.waitForFunction(box=>/Stopped in 12 s/.test(window.__dq(box+' .cl-testmsg').textContent),BOX,{timeout:6000});
  assert.equal(await S('.cl-testmsg').textContent(),'\u2713 Stopped in 12 s. Charging restarted.','the result comes in by itself while the test runs');
  assert.equal(await S('.cl-testmsg').getAttribute('data-tone'),'ok');
  await page.evaluate(()=>{window.__cl.test={last:{result:'failed',reason:{key:'The charger could not be stopped: power still {0} W from {1}',args:[7200,'sensor.power_total']},restarted:false,started:window.__cl.now,finished:window.__cl.now},block:null,block_text:null};});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>window.__dq(box+' .cl-testmsg').dataset.tone==='bad',BOX);
  assert.equal(await S('.cl-testmsg').textContent(),'The charger could not be stopped: power still 7200 W from sensor.power_total \u00b7 Charging could not be restarted. Companion will keep trying.','a failure names the reason and a failed restart');
  /* the live value follows the entity: the 5 s timer repaints only the value span, never the select */
  await page.evaluate(()=>{window.testHass.states['switch.v2c_charge'].state='on';});
  await page.waitForFunction(box=>window.__dq(box+' [data-val=control]').textContent==='On',BOX,{timeout:8000});
  assert.equal(await S('#cl-control').inputValue(),'switch.v2c_charge','the select keeps its value while the live value repaints');
  await page.evaluate(()=>{window.testHass.states['switch.v2c_charge'].state='off';});

  await step('charger');
  /* 'Choose another...' is the last option of the device's controls; it lists every lock, switch and input_boolean (name and entity id), and the pick is saved as the stop control */
  assert.deepEqual(await S('#cl-control option').evaluateAll(os=>os.map(o=>o.value)),['','lock.v2c_lock','switch.v2c_charge','__other__'],'the device controls, then Choose another last');
  await S('#cl-control').selectOption('__other__');
  await page.waitForFunction(box=>!!window.__dq(box+' #cl-control option[value="__all__"]'),BOX);
  assert.deepEqual(await S('#cl-control option').allTextContents(),['Choose the control','Stop charging (input_boolean.charge_stop)','V2C charge (switch.v2c_charge)','Show all\u2026'],'only what looks like a charger, then Show all last');
  await S('#cl-control').selectOption('__all__');
  await page.waitForFunction(box=>!!window.__dq(box+' #cl-control option[value="switch.garage_pump"]'),BOX);
  assert.equal(await page.evaluate(()=>window.__cl.sets.some(v=>Object.values(v).includes('__all__'))),false,'Show all is never saved');
  assert.deepEqual(await S('#cl-control option').allTextContents(),['Choose the control','lock.door','Garage pump (switch.garage_pump)','Stop charging (input_boolean.charge_stop)','V2C charge (switch.v2c_charge)'],'Show all: every lock, switch and input_boolean, with its name and entity id');
  await S('#cl-control').selectOption('switch.garage_pump');
  await page.waitForFunction(()=>window.__cl.config.control==='switch.garage_pump');
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{control:'switch.garage_pump'},'the pick is saved as the stop control on its own');
  assert.equal(await S('#cl-control').inputValue(),'switch.garage_pump','a control from another device stays selected');

  /* the power and energy sensors: None first, then every sensor of that class; choosing None saves null */
  await step('sensors');
  assert.deepEqual(await S('#cl-power option').allTextContents(),['None / not used','Power Total','Show all\u2026'],'none first, then the power sensors that fit, then Show all');
  await S('#cl-power').selectOption('__all__');
  await page.waitForFunction(box=>!!window.__dq(box+' #cl-power option[value="sensor.grid_power"]'),BOX);
  assert.deepEqual(await S('#cl-power option').allTextContents(),['None / not used','Power Total','Grid power'],'Show all lists every power sensor');
  assert.equal(await S('#cl-power').inputValue(),'','Show all keeps the chosen value (none)');
  assert.deepEqual(await S('#cl-energy option').allTextContents(),['None / not used','Charge Energy Once'],'none first, then every energy sensor');
  assert.equal(await S('[data-val=power]').isHidden(),true,'no live value while None / not used is selected');
  await S('#cl-power').selectOption('sensor.power_total');
  await page.waitForFunction(()=>window.__cl.config.power==='sensor.power_total');
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{power:'sensor.power_total'},'the power sensor saves on its own');
  assert.equal(await S('[data-val=power]').textContent(),'0 W','the power value shows its state and unit');
  await S('#cl-power').selectOption('');
  await page.waitForFunction(()=>window.__cl.config.power===null);
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{power:null},'None saves null');
  assert.equal(await S('[data-val=power]').isHidden(),true,'choosing None hides the live value again');
  await S('#cl-energy').selectOption('sensor.charge_energy_once');
  await page.waitForFunction(()=>window.__cl.config.energy==='sensor.charge_energy_once');
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{energy:'sensor.charge_energy_once'},'the energy sensor saves on its own');
  assert.equal(await S('[data-val=energy]').textContent(),'12.4 kWh','the energy value shows its state and unit');
  /* changing the charger keeps the power and energy sensors the owner picked, when the new charger offers none (the mock's offers) */
  await S('#cl-power').selectOption('sensor.power_total');
  await page.waitForFunction(()=>window.__cl.config.power==='sensor.power_total');
  await step('charger');
  await S('#cl-device').selectOption('d2');
  await page.waitForFunction(box=>window.__dq(box+' #cl-control').value==='switch.wb_pause',BOX);
  assert.deepEqual(await page.evaluate(()=>window.__cl.sets.at(-1)),{device_id:'d2'},'the device change sends only the charger');
  assert.equal(await S('#cl-power').inputValue(),'sensor.power_total','the power sensor keeps its value after a device change');
  assert.equal(await S('#cl-energy').inputValue(),'sensor.charge_energy_once','the energy sensor keeps its value after a device change');
  await step('sensors');
  await S('#cl-power').selectOption('');
  await page.waitForFunction(()=>window.__cl.config.power===null);
  await step('charger');
  await page.evaluate(()=>{window.__cl.offers={d1:{power:'sensor.power_total'}};});
  await S('#cl-device').selectOption('d1');
  await page.waitForFunction(box=>window.__dq(box+' #cl-control').value==='lock.v2c_lock',BOX);
  assert.equal(await S('#cl-power').inputValue(),'sensor.power_total','a sensor the new charger offers is set');
  assert.equal(await S('#cl-energy').inputValue(),'sensor.charge_energy_once','an energy sensor the charger does not offer is kept');
  await page.evaluate(()=>{window.__cl.offers={};});
  await page.evaluate(()=>{window.testHass.states['sensor.charge_energy_once'].state='unavailable';});
  await page.waitForFunction(box=>{const v=window.__dq(box+' [data-val=energy]');return !!v&&v.textContent==='Unavailable'&&v.dataset.muted==='true';},BOX,{timeout:8000});
  await page.evaluate(()=>{window.testHass.states['sensor.charge_energy_once'].state='12.4';});
  await page.waitForFunction(box=>window.__dq(box+' [data-val=energy]').textContent==='12.4 kWh',BOX,{timeout:8000});
  await step('sensors');
  assert.equal(await S('#cl-energy').evaluate(e=>Math.round(e.getBoundingClientRect().height)),44,'the selects are 44 px tall');
  assert.deepEqual(await line('sensors'),['Power and energy','Power Total \u00b7 Charge Energy Once','','true'],'the optional step names its sensors');

  /* The charge target has its own editor in the Control Center (Charger Setup is device mapping and safety only), so the
     target tile of this block is not offered here. The block still follows the card's charge_target, which is saved through
     the panel's one patch path: this helper is that same call. */
  assert.equal(await S('.cl-tile,input[type=range]').count(),0,'Charger Setup does not offer the target (the Charge target editor does)');
  const setTarget=value=>page.evaluate(async v=>{const p=document.querySelector('deepal-companion-panel');await p.patch({charge_target:v});await p.queue;await p.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh();},value);
  await setTarget(90);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===90);
  await setTarget(70);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===70);
  await setTarget(0);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===0);
  await setTarget(80);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===80);
  /* modes */
  await step('mode');
  assert.deepEqual(await S('[data-f=mode] button').allTextContents(),['Off','Dry run','Live']);
  await S('[data-f=mode] button').nth(1).click();
  await page.waitForFunction(()=>window.__cl.config.mode==='dry');
  assert.deepEqual(await S('[data-f=mode] button').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-pressed'))),['false','true','false'],'the chosen mode is marked');
  assert.equal(await S('[data-f=mode] button').evaluateAll(bs=>bs.every(b=>b.getBoundingClientRect().height>=43.5)&&Math.max(...bs.map(b=>b.offsetWidth))-Math.min(...bs.map(b=>b.offsetWidth))<=1),true,'three equal buttons, 44 px tall');
  /* the status and the hint use one goal: after the 90 % preset the chip says 90 % even though the backend still answers 80 */
  await setTarget(90);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===90);
  await page.waitForFunction(box=>/Waiting for 90%/.test(window.__dq(box+' .cl-chip').textContent),BOX);
  assert.equal(await S('.cl-hint').textContent(),'Dry run only tells you what it would do. The card shows the same target.');
  await setTarget(80);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===80);
  await page.waitForFunction(box=>/Waiting for 80%/.test(window.__dq(box+' .cl-chip').textContent),BOX);
  /* a saved 100 % (set on the card earlier) shows as 100 % with the hint, and the user can pick a lower target */
  await page.evaluate(()=>{document.querySelector('deepal-companion-panel').config.charge_target=100;});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>window.__dq(box+' .cl-hint').textContent==='A limit at 100% does nothing. Choose a lower target.',BOX);
  await page.evaluate(()=>{window.__clPhase=window.__cl.phase;window.__cl.phase='no_target';});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>window.__dq(box+' .cl-chip').textContent==='Target is 100%, nothing to stop',BOX);
  await page.evaluate(()=>{window.__cl.phase=window.__clPhase;});
  await setTarget(80);
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').config.charge_target===80);
  assert.equal(await S('.cl-act').isHidden(),true,'Charge anyway is hidden while charging is allowed');
  await S('[data-f=mode] button').nth(2).click();
  await page.waitForFunction(()=>window.__cl.config.mode==='live');
  assert.equal((await line('mode'))[1],'Live');

  /* stopped: Charge anyway appears and works (the page refreshes by itself every 15 s; ask for it now) */
  await page.evaluate(()=>{window.__cl.phase='stopped';window.__cl.engaged=true;});
  await panel.evaluate(root=>root.shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.refresh());
  await page.waitForFunction(box=>/Stopped at 80%/.test(window.__dq(box+' .cl-chip').textContent),BOX,{timeout:25000});
  assert.equal(await S('.cl-act').isVisible(),true);
  await S('.cl-act').click();
  await page.waitForFunction(()=>window.__cl.resumes===1);
  await page.waitForFunction(box=>/Paused until you plug in again/.test(window.__dq(box+' .cl-chip').textContent),BOX);
  assert.equal(await S('.cl-act').isHidden(),true,'paused: nothing more to press');

  /* layout: one column of steps that share both edges; the selects are 44 px, keep their label and live value on one line, and
     stack on a phone. Every step is measured open, at 1440 and at 320 px, in both cases without sideways overflow. */
  await step('sensors');
  await S('#cl-power').selectOption('sensor.power_total');
  await page.waitForFunction(()=>window.__cl.config.power==='sensor.power_total');
  const geo=()=>page.evaluate(()=>{
    const R=e=>{const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height};},all=s=>[...window.__dqa('.cl '+s)].filter(e=>e.getClientRects().length);
    return {fits:window.__dq('.cl').scrollWidth<=window.__dq('.cl').clientWidth+1,steps:all('.cl-step').map(R),heads:all('.cl-head').map(R),
      fields:all('.cl-row>select').map(e=>({...R(e),id:e.id,label:R(e.closest('.cl-row').querySelector('label')),val:[...e.closest('.cl-row').querySelectorAll('.cl-val:not([hidden])')].map(R)[0]||null}))};
  });
  for(const width of [1440,320]){
    await page.setViewportSize({width,height:width===320?800:1050});await page.waitForTimeout(300);
    for(const [key,ids] of [['charger',['cl-device','cl-profile','cl-control']],['stop',[]],['mode',[]],['sensors',['cl-power','cl-energy']]]){
      await step(key);const g=await geo(),at=key+' at '+width+' px: ';
      assert.equal(g.fits,true,at+'no sideways overflow');assert.equal(g.steps.length,4);
      assert(g.steps.every(x=>Math.abs(x.l-g.steps[0].l)<=1&&Math.abs(x.r-g.steps[0].r)<=1),at+'the steps share both edges');
      assert(g.heads.every(x=>x.h>=44),at+'every step line is at least 44 px tall');
      assert.deepEqual(g.fields.map(f=>f.id),ids,at+'only the open step shows its fields');
      for(const f of g.fields){
        assert(Math.abs(f.h-44)<=1,at+f.id+' is 44 px tall, got '+f.h);
        assert(Math.abs(f.label.l-f.l)<=1&&f.label.b<=f.t+1,at+f.id+' has its label above it');
        if(f.val)assert(Math.abs(f.val.t-f.label.t)<=2&&f.val.l>=f.label.r-1&&Math.abs(f.val.r-f.r)<=1,at+'the live value of '+f.id+' ends the label line');
      }
      const pair=g.fields.slice(-2);
      if(pair.length===2){if(width===320)assert(pair[0].b<=pair[1].t+1&&Math.abs(pair[0].w-pair[1].w)<=1,at+'the selects stack');else assert(Math.abs(pair[0].t-pair[1].t)<=1&&pair[1].l>pair[0].r&&Math.abs(pair[0].w-pair[1].w)<=1,at+'two equal selects side by side');}
    }
  }
  await page.setViewportSize({width:1440,height:1050});
  console.log('PASS: Charger Setup in three steps: one open at a time, closed ones say what was chosen, later ones wait for a control; the charger fills in the control and direction, everything saves at once, the sensors and the Choose another list, Test stop asks first, Charge anyway only while stopped; at 1440 and 320 px the steps share edges, the selects are 44 px tall and nothing overflows.');
};
