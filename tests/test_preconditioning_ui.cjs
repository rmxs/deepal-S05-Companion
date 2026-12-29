/* Preconditioning UI: the card sheet, Settings → Preconditioning and Notifications → Preconditioning mount the same
 * module against one mocked backend. Checks shared preferences, commands, schedule editor, battery block and
 * mobile layout. No vehicle or phone is involved. Run: node tests/test_preconditioning_ui.cjs */
const assert=require('assert'),fs=require('fs'),path=require('path'),http=require('http');
const segParity=require('./seg_parity.cjs');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
const ROOT=path.resolve(__dirname,'..');
/* the shared interface tokens and rules that the panel and the card always provide */
const SHARED=(()=>{const css=fs.readFileSync(path.join(__dirname,'../custom_components/deepal_companion/frontend/companion-panel.css'),'utf8');const cp=(css.match(/\/\*cp:begin\*\/([\s\S]*?)\/\*cp:end\*\//)||[])[1]||'';const ui=(css.match(/\/\*ui:begin\*\/([\s\S]*?)\/\*ui:end\*\//)||[])[1]||'';return ':root{'+cp+'}'+ui;})();
const PAGE=`<!doctype html><meta charset=utf-8><style>${SHARED}</style><body style="background:#121316;color:#eee;font-family:sans-serif;margin:0">
<div id=card></div><div id=settings></div><div id=notifications></div><div id=quick style="width:440px"></div><div id=f24></div><div id=f12></div><div id=fde></div><div id=fen></div><div id=haCompliance style="display:none"></div>
<script src="/custom_components/deepal_companion/frontend/companion-card.js"></script>
<script type=module>
import {mountPrecondition} from '/custom_components/deepal_companion/frontend/companion-precondition.js';
window.__DEEPAL_COMPANION_UI.slide(document.body);  // as every real page that shows this module does
const now=()=>Date.now()/1000;
const backend={history:Array.from({length:40},(_,i)=>({id:String(i),time:now()-60-i,kind:'start_confirmed'})),config:{scheduling_enabled:true,default_temperature:22,default_duration:15,max_attempts:3,retry_delay:30,verify_timeout:90,
  battery:{enabled:false,min_soc:20,block_start:true,auto_stop:true,while_charging:true,max_age:1800},
  notify:{enabled:false,devices:[],live:true,events:{start_requested:false,start_confirmed:true,stop_requested:false,stop_confirmed:true,retry:false,failure:true,unknown:true,schedule_result:true,session_ended:true,battery:true}},schedules:[]},
  state:{status:'IDLE',owner:null},soc:52,calls:[]};
window.backend=backend;
window.fakeHass={locale:{language:'en'}};
/* Seats and steering wheel block: measured against the content box of the box it sits in (Start box or plan editor).
   Edges and centres in px; hit = a tap in the middle of every button reaches that button. */
/* Seats and steering wheel (the shared comfort row of precondition-controls.js): the driver buttons start at the row's left
   edge, the passenger buttons end at its right edge, the wheel sits in the middle, every label is centred over its buttons
   and a tap in the middle of every button reaches that button. Edges and centres in px. */
window.comfortGeometry=sel=>{const box=document.querySelector(sel);box.scrollIntoView({block:'center'});const row=box.querySelector('.cmf-row'),rr=row.getBoundingClientRect();
  const groups=[...row.querySelectorAll('.cmf-g')],btns=g=>[...g.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
  const mid=g=>{const b=btns(g);return (b[0].left+b.at(-1).right)/2;},labMid=g=>{const l=g.querySelector(':scope>span').getBoundingClientRect();return (l.left+l.right)/2;};
  const d=btns(groups[0]),p=btns(groups[2]);
  return {left:d[0].left-rr.left,right:rr.right-p.at(-1).right,wheel:mid(groups[1])-(rr.left+rr.right)/2,labels:groups.map(g=>labMid(g)-mid(g)),
    hit:[...row.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2));})};};
window.comfortGeometryLegacy=sel=>{const pcs=document.querySelector(sel);pcs.scrollIntoView({block:'center'});const host=pcs.parentElement,cs=getComputedStyle(host),hr=host.getBoundingClientRect();
  const left=hr.left+parseFloat(cs.borderLeftWidth)+parseFloat(cs.paddingLeft),right=hr.right-parseFloat(cs.borderRightWidth)-parseFloat(cs.paddingRight);
  const btns=g=>[...pcs.querySelectorAll('.pcs-g.'+g+' button')].map(b=>b.getBoundingClientRect()),lab=g=>pcs.querySelector('.pcs-g.'+g+' .pcs-l').getBoundingClientRect();
  const mid=g=>{const b=btns(g);return (b[0].left+b.at(-1).right)/2;},labMid=g=>{const l=lab(g);return (l.left+l.right)/2;};
  const d=btns('d'),p=btns('p'),own=getComputedStyle(pcs);
  return {left:d[0].left-left,right:right-p.at(-1).right,wheel:mid('w')-(left+right)/2,labels:['d','w','p'].map(g=>labMid(g)-mid(g)),
    gaps:[d[1].left-d[0].right,...(p[1]?[p[1].left-p[0].right]:[]),d[0].top-lab('d').bottom,parseFloat(own.columnGap)],
    box:[own.paddingTop,own.paddingLeft,own.marginTop,own.marginBottom,own.borderTopWidth].join(' '),
    hit:[...pcs.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2));})};};
function snap(){const blocked=backend.config.battery.enabled&&backend.soc<=backend.config.battery.min_soc?'battery_low':null;
  return structuredClone({global_notifications:!backend.globalOff,config:backend.config,state:backend.state,climate:{on:backend.state.status==='ACTIVE',report:now()-30,current:12.5,target:22,available:true},
  battery:{soc:backend.soc,report:now()-30,fresh:true,charging:false,threshold:backend.config.battery.min_soc,blocked,...(backend.bat||{})},
  upcoming:backend.config.schedules.map(s=>({id:s.id,next_start:now()+3600,next_stop:now()+3600+s.duration*60,last:null,comfort:backend.comfortResult||null})),
  ...(backend.comfort===undefined?{comfort_options:{steering_wheel:true,driver_seat:{heat:3,vent:3},passenger_seat:{heat:3,vent:0}}}:backend.comfort?{comfort_options:backend.comfort}:{}),
  history:backend.history,estimated_remaining:backend.state.status==='ACTIVE'?600:null,max_minutes:15,now:now(),
  recipients:[{svc:'notify.mobile_app_phone',name:'Phone'}]});}
async function request(op,data={}){backend.calls.push(op);await new Promise(r=>setTimeout(r,20));
  if(op==='precondition_get')return snap();
  if(op==='precondition_set'){const v=structuredClone(data.value);if(v.schedules)backend.lastSaved=structuredClone(v.schedules);if(v.notify_devices){backend.config.notify.devices=v.notify_devices;delete v.notify_devices;}if(v.notify)v.notify.devices=backend.config.notify.devices;for(const s of v.schedules||[])s.id ||= Math.random().toString(36).slice(2,10);Object.assign(backend.config,v);const r=snap();delete r.recipients;return r;} /* like older backends: the save answer may omit phones */
  if(op==='precondition_start'){backend.lastStart=structuredClone(data);if(snap().battery.blocked)return {accepted:false,reason:'battery_low',...snap()};backend.state={status:'ACTIVE',owner:'companion',session_start:now(),deadline:now()+900,comfort:structuredClone(data.comfort||{})};return {accepted:true,...snap()};}
  if(op==='precondition_comfort'){(backend.comfortCalls??=[]).push(structuredClone(data));const c={...(backend.state.comfort||{})},v=Number(data.value);if(data.area==='steering_wheel')c.steering_wheel=v?'on':'off';else if(v)c[data.area]=(data.kind==='heat'?'heat':'vent')+v;else delete c[data.area];backend.state={...backend.state,comfort:c};return snap();}
  if(op==='precondition_clear_history'){backend.history=[];return snap();}
  if(op==='precondition_stop'){backend.state={status:'INACTIVE',owner:null};return {accepted:true,...snap()};}
  throw Error('Unknown Companion operation');}
/* time format: one fixed report time (15:05 UTC) shown for different Home Assistant profiles */
const FIXED=Date.UTC(2026,10,22,15,5)/1000;
async function fixedRequest(op,data){const r=await request(op,data);if(r&&r.climate)r.climate.report=FIXED;return r;}
for(const [id,locale] of [['f24',{language:'en',time_format:'24'}],['f12',{language:'de',time_format:'12'}],['fde',{language:'de',time_format:'language'}],['fen',{language:'en',time_format:'language'}]])mountPrecondition(document.getElementById(id),{request:fixedRequest,mode:'quick',getHass:()=>({locale,config:{time_zone:'Europe/Athens'}})});
window.toasts=[];
window.views={};
window.moreClicks=0;window.moreArgs=[];
for(const mode of ['card','settings','notifications','quick'])window.views[mode]=mountPrecondition(document.getElementById(mode),{request,mode,onMore:mode==='quick'?section=>{window.moreClicks++;window.moreArgs.push(section||null);}:null,notify:(m,e)=>toasts.push([m,!!e]),getHass:()=>window.fakeHass});
/* Home Assistant Date and Time Compliance: one once-only schedule and its next run, on the same surface. */
const HA_AT=Date.UTC(2026,11,17,5,25)/1000;
const haConfig={scheduling_enabled:true,default_temperature:22,default_duration:15,max_attempts:3,retry_delay:30,verify_timeout:90,
  battery:{enabled:false,min_soc:20,block_start:true,auto_stop:true,while_charging:true,max_age:1800},
  notify:{enabled:false,devices:[],live:false,events:{}},
  schedules:[{id:'s1',name:'Morning',enabled:true,repeat:'once',date:'2026-12-17',time:'07:25',mode:'start',days:[],duration:10,temperature:22,comfort:{}}]};
window.haState={locale:{language:'en-US',date_format:'MDY',time_format:'12',time_zone:'server'},config:{time_zone:'Europe/Athens'},calls:[]};
window.haBackend={before:JSON.stringify(haConfig.schedules),config:haConfig};
const haSnap=()=>({global_notifications:true,config:structuredClone(haConfig),state:{status:'IDLE',owner:null},climate:{on:false,report:HA_AT,current:12.5,target:22,available:true},battery:{soc:52,report:HA_AT,fresh:true,charging:false,threshold:20,blocked:null},upcoming:[{id:'s1',next_start:HA_AT,next_stop:HA_AT+600,last:null,comfort:null}],history:[],estimated_remaining:null,max_minutes:15,now:HA_AT,recipients:[],comfort_options:{steering_wheel:true,driver_seat:{heat:3,vent:3},passenger_seat:{heat:3,vent:0}}});
window.haView=mountPrecondition(document.getElementById('haCompliance'),{mode:'card',request:async(op,data)=>{window.haState.calls.push(op);if(op==='precondition_get')return structuredClone(haSnap());throw Error('unexpected operation '+op);},getHass:()=>window.haState,notify:()=>{}});
window.ready=true;
</script>`;

(async()=>{
  const server=http.createServer((req,res)=>{const url=decodeURIComponent(req.url.split('?')[0]);if(url==='/'){res.setHeader('content-type','text/html');return res.end(PAGE);}
    const file=path.join(ROOT,url);if(!file.startsWith(ROOT)||!fs.existsSync(file)){res.statusCode=404;return res.end();}res.setHeader('content-type','text/javascript');res.end(fs.readFileSync(file));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME||undefined,executablePath:process.env.CHROME||undefined});
  // Switches are toggled with dispatchEvent: a pointer click fails with "outside of the viewport" on slow runners while a drawer or view is still laying out.
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await page.waitForFunction(()=>window.ready&&document.querySelectorAll('.pc section').length>=6);
    const card=page.locator('#card'),settings=page.locator('#settings'),notes=page.locator('#notifications');
    // times follow the Home Assistant 12/24 h setting and time zone, not the browser language
    const flat=t=>t.replace(/[\s\u202f\u00a0]+/g,' ');
    for(const [id,re] of [['f24',/Report: 17:05(?!\s?[AP]M)/],['f12',/Report: 5:05 PM/],['fde',/Report: 17:05(?!\s?[AP]M)/],['fen',/Report: 5:05 PM/]]){
      await page.waitForFunction(i=>/Report: /.test(document.getElementById(i).textContent),id);
      assert.match(flat(await page.locator('#'+id+' .q-rep').textContent()),re,'time format in '+id);
    }
    /* Home Assistant Date and Time Compliance on the Preconditioning popup: Next start and Schedule details agree in
       every profile, changing preferences changes only the display, and stored schedule values stay unchanged. */
    await page.waitForFunction(()=>/Next start/.test(document.getElementById('haCompliance').textContent)&&/Start/.test(document.getElementById('haCompliance').textContent));
    const haProfiles=[
      {name:'US English, MDY, 12-hour',locale:{language:'en-US',date_format:'MDY',time_format:'12',time_zone:'server'},date:'Dec 17',time:'7:25 AM',forbid:['2026-12-17','07:25']},
      {name:'UK English, DMY, 24-hour',locale:{language:'en-GB',date_format:'DMY',time_format:'24',time_zone:'server'},date:'17 Dec',time:'07:25',forbid:['Dec 17','2026-12-17']},
      {name:'Greek, DMY, 24-hour',locale:{language:'el',date_format:'DMY',time_format:'24',time_zone:'server'},date:'17 Δεκ',time:'07:25',forbid:['Dec 17','2026-12-17']},
      {name:'German, YMD, 24-hour',locale:{language:'de',date_format:'YMD',time_format:'24',time_zone:'server'},date:'2026 Dez 17',time:'07:25',forbid:['2026-12-17','Dec 17']},
    ];
    for(const p of haProfiles){
      const text=flat(await page.evaluate(async locale=>{Object.assign(window.haState.locale,locale);await window.haView.refresh();return document.getElementById('haCompliance').textContent;},p.locale));
      assert(text.split(p.date).length-1>=2,p.name+': Next start and Schedule details both show '+p.date+' in '+text);
      assert(text.includes(p.time),p.name+': time format in '+text);
      for(const bad of p.forbid)assert(!text.includes(bad),p.name+': no hardcoded or raw format '+bad+' in '+text);
    }
    const haCheck=await page.evaluate(()=>({before:window.haBackend.before,after:JSON.stringify(window.haBackend.config.schedules),calls:window.haState.calls.slice()}));
    assert.equal(haCheck.after,haCheck.before,'changing HA display preferences never changes the stored schedule');
    assert(haCheck.calls.every(c=>c==='precondition_get'),'only reads, never a schedule save or command: '+JSON.stringify(haCheck.calls));
    const badText=flat(await page.evaluate(async()=>{window.haBackend.config.schedules[0].date='not-a-date';await window.haView.refresh();return document.getElementById('haCompliance').textContent;}));
    assert(!/Invalid Date|NaN|not-a-date/.test(badText),'an invalid schedule date is safe: '+badText);
    await page.evaluate(async()=>{window.haBackend.config.schedules[0].date='2026-12-17';await window.haView.refresh();});
    // the 15-minute vehicle limit is visible and runtime is labelled as estimated
    assert.match(await card.textContent(),/within 15 minutes/);
    assert.deepEqual(await card.locator('input[type=range][data-ui=duration]').evaluate(r=>[r.min,r.max]),['1','15'],'durations 1–15 only');
    await settings.locator('[data-act=summary-toggle]').click();assert.match(await settings.locator('.pg-sum').textContent(),/No automatic starts/);
    if(process.env.PC_SHOT){const vs=page.viewportSize();for(const w of [390,1100]){await page.setViewportSize({width:w,height:900});await page.waitForTimeout(400);await settings.screenshot({path:process.env.PC_SHOT+'-'+w+'.png'});}await page.setViewportSize(vs);}
    // stepper: + raises attempts? already at max 3; − lowers to 2 and saves
    await settings.locator('details summary').first().click();
    await settings.locator('.stp:has(input[data-cfg=max_attempts]) [data-stp="-1"]').click();
    await page.waitForFunction(()=>backend.config.max_attempts===2);
    // aligned controls: every slider/stepper/select is 44 px high; a segmented choice keeps the Settings .seg height (checked below)
    const heights=await page.evaluate(()=>[...document.querySelectorAll('#settings .sl,#settings .stp,#settings select,#settings input[type=time]')].map(n=>Math.round(n.getBoundingClientRect().height)).filter(h=>h));
    assert(heights.every(h=>h===44),'control heights '+heights);
    // start / stop through the backend
    await card.locator('[data-cmd=precondition_start]').click();
    await page.waitForFunction(()=>document.querySelector('#card .chip.ok')?.textContent==='Active');
    assert.match(await card.textContent(),/Remaining \(estimated\)/);
    await card.locator('[data-cmd=precondition_stop]').click();
    await page.waitForFunction(()=>document.querySelector('#card .chip')?.textContent==='Stopped');
    // compact popup: the new layout, same settings and commands as the other places
    {const quick=page.locator('#quick');
      await quick.locator('.q-live,.q-go').first().waitFor();
      assert.deepEqual(await quick.locator('.q-man .dk-chips .dk-chip').evaluateAll(cs=>cs.map(c=>['q-state','q-bpill','q-rep'].find(k=>c.classList.contains(k)))),['q-state','q-bpill','q-rep'],'state, battery and report under the ring');
      assert.match(await quick.locator('.se-temp .dk-ring').textContent(),/^Target22\.0°CCabin [\d.]+ °C$/,'the ring shows the temperature Start will send and the cabin now');
      assert.equal(await quick.locator('[data-qset^="temperature:"]').count(),3,'Cool, comfort and warm presets');
      assert.deepEqual(await quick.locator('[data-qset^="duration:"]').allTextContents(),['5 min','10 min','15 min']);
      await quick.locator('[data-qset="temperature:24"]').click();
      assert.equal(await quick.locator('.se-temp').getAttribute('data-tone'),'warm');
      assert.deepEqual(await quick.locator('[data-pcc-preset=temperature]').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-pressed'))),['false','false','true'],'the warm preset is the chosen one');
      assert.equal(await quick.locator('.se-temp input[type=range]').getAttribute('aria-valuetext'),'24.0 °C','the slider for the keyboard says the same');
      await page.waitForFunction(()=>backend.config.default_temperature===24);
      assert.equal(await quick.locator('[data-qstep]').count(),2,'the shared temperature control has its − and + buttons');
      assert.equal(await quick.locator('.q-head').count(),0,'the popup shows its title only once');
      await quick.locator('[data-qset="temperature:21"]').click();
      await page.waitForFunction(()=>backend.config.default_temperature===21);
      assert.equal((await quick.locator('.se-temp [data-dk-val]').textContent()).trim(),'21.0°C');
      await quick.locator('[data-qset="duration:10"]').click();
      await page.waitForFunction(()=>backend.config.default_duration===10);
      assert.equal(await quick.locator('[data-qset="duration:10"]').getAttribute('aria-pressed'),'true');
      // seats and steering wheel are chosen in the Start box and sent with Start (one move); not a live control any more
      {await page.addStyleTag({content:'.cmf{position:relative;z-index:2}.cmf::before{content:"";position:absolute;inset:-8px}.ct{display:flex}.cc{width:54px;height:54px}.sbtn{position:absolute}'});  /* the card's own rules for these old class names, which share the popup's shadow root: they hid every button under a layer */
        await page.evaluate(()=>{backend.comfort={steering_wheel:true,driver_seat:{heat:3,vent:3},passenger_seat:{heat:3,vent:3}};return views.quick.refresh();});
        const box=quick.locator('[data-comfort-start]');
        assert.equal(await box.count(),0,'one closed line until it is opened');
        assert.equal(await quick.locator('[data-act=cmf-toggle]').getAttribute('aria-expanded'),'false');
        await quick.locator('[data-act=cmf-toggle]').click();
        await box.locator('[data-cm="passenger_seat:vent"]').waitFor();
        assert.equal(await quick.locator('[data-comfort-now],[data-cn]').count(),0,'no separate live box');
        assert.equal(await box.evaluate(n=>!!n.closest('.q-man').querySelector('[data-cmd=precondition_start]')),true,'inside the Start box, with the Start button');
        assert.doesNotMatch(await box.textContent(),/Seats & steering wheel/,'no title');
        assert.deepEqual(await box.locator('.cmf-g>span').allTextContents(),['Driver','Steering wheel','Passenger']);
        assert.equal(await box.locator('[data-cm]').count(),5);
        const level=k=>box.locator('[data-cm="'+k+'"] .cmf-lv i.f').count();
        await box.locator('[data-cm="driver_seat:heat"]').click();
        assert.equal(await level('driver_seat:heat'),1,'one tap is level 1');
        assert.equal(await box.locator('[data-cm="driver_seat:heat"]').getAttribute('aria-pressed'),'true');
        await box.locator('[data-cm="driver_seat:heat"]').click();
        assert.equal(await level('driver_seat:heat'),2,'two taps are level 2');
        await box.locator('[data-cm="driver_seat:vent"]').click();
        assert.deepEqual([await level('driver_seat:heat'),await level('driver_seat:vent')],[0,1],'heat and ventilation replace each other');
        for(const k of ['driver_seat:heat','driver_seat:heat','steering_wheel','passenger_seat:heat'])await box.locator('[data-cm="'+k+'"]').click();
        assert.equal(await box.locator('[data-cm=steering_wheel]').getAttribute('aria-pressed'),'true');
        const choice={driver_seat:'heat2',steering_wheel:'on',passenger_seat:'heat1'};
        await page.waitForFunction(c=>JSON.stringify(backend.config.manual_comfort)===JSON.stringify(c),choice);  // remembered for next time
        assert.equal(await quick.locator('[data-act=cmf-toggle] .dk-v').textContent(),'Driver, Passenger, Steering wheel','the line sums up what is chosen');
        for(const width of [320,390]){
          await page.setViewportSize({width,height:900});await page.evaluate(w=>{document.getElementById('quick').style.width=w+'px';},width);
          const g=await page.evaluate(()=>comfortGeometry('#quick [data-comfort-start]'));
          for(const [k,v] of [['left',g.left],['right',g.right],['wheel',g.wheel],...g.labels.map((v,i)=>['label '+i,v])])assert(Math.abs(v)<=1,width+' px: '+k+' off by '+v.toFixed(2)+' px '+JSON.stringify(g));
          assert.equal(g.hit,true,width+' px: every button takes the tap');
          if(width===390&&process.env.PC_SHOT)await quick.locator('.q-man').screenshot({path:process.env.PC_SHOT+'-start-390.png'});}
        await page.setViewportSize({width:1280,height:900});await page.evaluate(()=>{document.getElementById('quick').style.width='440px';});
        await page.evaluate(()=>{backend.lastStart=null;backend.comfortCalls=[];});
        await quick.locator('[data-cmd=precondition_start]').click();
        await page.waitForFunction(()=>backend.lastStart);
        assert.deepEqual(await page.evaluate(()=>backend.lastStart),{temperature:21,duration:10,comfort:choice},'Start sends the seats and wheel');
        await quick.locator('.q-live').waitFor();
        // the buttons stay while the session runs: they show what it set and change it on the car at once
        const running=quick.locator('[data-comfort-start]');
        assert.equal(await running.count(),1,'still shown while the session runs');
        assert.deepEqual([await running.locator('[data-cm="driver_seat:heat"] .cmf-lv i.f').count(),await running.locator('[data-cm="passenger_seat:heat"] .cmf-lv i.f').count()],[2,1],'shows the levels the session set');
        await running.locator('[data-cm="driver_seat:vent"]').click();
        await page.waitForFunction(()=>window.backend.comfortCalls.length===1);
        {const call=await page.evaluate(()=>window.backend.comfortCalls[0]);
         assert.deepEqual(call,{area:'driver_seat',kind:'vent',value:1},'a tap while it runs changes the car now');
         await quick.locator('[data-cm="driver_seat:vent"][aria-pressed=true]').waitFor();
         assert.deepEqual([await running.locator('[data-cm="driver_seat:heat"] .cmf-lv i.f').count(),await running.locator('[data-cm="driver_seat:vent"] .cmf-lv i.f').count()],[0,1],'heat is replaced by ventilation');}
        await quick.locator('[data-cmd=precondition_stop]').click();
        await quick.locator('.q-go').waitFor();
        await page.evaluate(()=>{backend.comfort=undefined;return views.quick.refresh();});}
      /* the last start failed: the popup says why, as text; the reason leaves with the next state */
      for(const status of ['FAILED','UNKNOWN']){await page.evaluate(status=>{backend.state={status,owner:null,last_error:'The car <b>did not</b> answer'};return views.quick.refresh();},status);
        assert.deepEqual(await quick.locator('.q-why').evaluateAll(ns=>ns.map(n=>[n.textContent,n.children.length,n.getAttribute('role')])),[['The car <b>did not</b> answer',0,'status']],status+': the reason is shown');}
      await page.evaluate(()=>{backend.state={status:'IDLE',owner:null,last_error:'old'};return views.quick.refresh();});
      assert.equal(await quick.locator('.q-why').count(),0,'no reason without a failure');
      await quick.locator('[data-cmd=precondition_start]').click();
      await page.waitForFunction(()=>/^\d\d:\d\d$/.test(document.querySelector('#quick .q-live [data-clock]')?.textContent||''));
      assert.equal(await quick.locator('.q-go').count(),0,'The start button is replaced by the countdown');
      await quick.locator('[data-cmd=precondition_stop]').click();
      await quick.locator('.q-go').waitFor();
      await quick.locator('[data-act=sched-toggle]').click();
      assert.equal(await quick.locator('.q-drawer').count(),1,'The schedules drawer opens');
      await quick.locator('.q-drawer [data-act=more]').click();
      assert.equal(await page.evaluate(()=>window.moreClicks),1,'Create schedule opens the Companion dashboard');
      assert.equal(await quick.locator('button.more').count(),0,'the popup has no footer link');
      await quick.locator('[data-to=notifications]').click();
      assert.deepEqual(await page.evaluate(()=>window.moreArgs),[null,'notifications'],'the notifications text opens the notification settings');
      assert.equal(await quick.locator('input[data-k="notify.enabled"]').count(),1,'the switch itself stays a switch');
      assert.equal(await quick.locator('input[data-k="notify.enabled"]').count(),1);
      assert.equal(await page.evaluate(()=>document.getElementById('quick').scrollWidth<=document.getElementById('quick').clientWidth+1),true,'No horizontal overflow');
      // battery chip: the level, and beside it why it needs attention (its age, Low or No data); a tap explains it
      {const pill=async(want)=>{await page.evaluate(()=>views.quick.refresh());
          await page.waitForFunction(w=>{const p=document.querySelector('#quick .q-bpill');return p&&p.dataset.state===w[0]&&p.textContent.trim()===w[1];},want,{timeout:3000}).catch(()=>{});
          return page.evaluate(()=>{const p=document.querySelector('#quick .q-bpill');return p?[p.dataset.state,p.textContent.trim()]:null;});};
        const saved=await page.evaluate(()=>JSON.stringify({battery:backend.config.battery,soc:backend.soc}));
        await page.evaluate(()=>{backend.config.battery.enabled=true;backend.soc=52;backend.bat={report:Date.now()/1000-12*60,fresh:true};});
        assert.deepEqual(await pill(['ok','Battery 52%']),['ok','Battery 52%'],'fresh reading above the start level: just the level');
        await page.evaluate(()=>{backend.bat={report:Date.now()/1000-83*60,fresh:false};});
        {const got=await pill(['warn','Battery 52% · 83 min']);assert.deepEqual(got,['warn','Battery 52% · 83 min'],'older than the validity time: yellow age '+JSON.stringify(got));}
        assert.equal(await quick.locator('.q-go').isDisabled(),false,'an old reading does not block Start (it is refreshed first)');
        assert.doesNotMatch(await quick.textContent(),/Last battery reading/,'no battery note under Start');
        assert.equal(await quick.locator('.dk-chips [data-act=reload]').count(),1,'the refresh button stays');
        await quick.locator('.q-bpill').click();
        assert.match(await quick.locator('.q-btip').textContent(),/Last battery reading is 83 min old\..*Older than 30 min/,'the tap explains the colour');
        await quick.locator('.q-bpill').click();assert.equal(await quick.locator('.q-btip').count(),0,'a second tap closes it');
        await page.evaluate(()=>{backend.bat={report:Date.now()/1000-3*3600-60,fresh:false};});
        assert.deepEqual(await pill(['warn','Battery 52% · 3 h']),['warn','Battery 52% · 3 h'],'hours');
        await page.evaluate(()=>{backend.bat={report:Date.now()/1000-2*86400-60,fresh:false};});
        assert.deepEqual(await pill(['warn','Battery 52% · 2 d']),['warn','Battery 52% · 2 d'],'days');
        await page.evaluate(()=>{backend.soc=15;backend.bat={report:Date.now()/1000-120,fresh:true};});
        assert.deepEqual(await pill(['bad','Battery 15% · Low']),['bad','Battery 15% · Low'],'below the minimum start level: red Low');
        assert.equal(await quick.locator('.q-go').isDisabled(),true,'a fresh low reading blocks Start');
        await page.evaluate(()=>{backend.soc=null;backend.bat={report:null,fresh:false};});
        assert.deepEqual(await pill(['bad','Battery: No data']),['bad','Battery: No data'],'no reading: red No data');
        await page.evaluate(s=>{const o=JSON.parse(s);backend.config.battery=o.battery;backend.soc=o.soc;backend.bat=null;},saved);await page.evaluate(()=>views.quick.refresh());}
      // schedules: the main switch heads the drawer; while it is off the row shows a yellow Off and every plan is greyed and Paused
      {await page.evaluate(()=>{backend.config.schedules=[{id:'pz',name:'Work',enabled:false,repeat:'daily',days:[],time:'07:30',duration:10,temperature:21,mode:'start'}];backend.config.scheduling_enabled=false;return views.quick.refresh();});
        if(!(await quick.locator('.q-drawer').count()))await quick.locator('[data-act=sched-toggle]').click();
        await page.waitForFunction(()=>document.querySelector('#quick .q-drawer .row.paused'));
        assert.equal((await quick.locator('.q-badge2').textContent()).trim(),'Off');
        assert.equal(await quick.locator('.q-badge2.warn').count(),1,'main switch off: the Off badge is yellow');
        assert.equal(await quick.locator('.q-drawer .q-shead input[data-k=scheduling_enabled]').isChecked(),false,'the main switch sits in the drawer header');
        assert.equal(await quick.locator('.q-drawer .row.paused .q-ptag').count(),1,'each plan is marked Paused');
        assert.match(await quick.locator('.q-pnote').textContent(),/Schedules are off · Turn on/);
        await quick.locator('.q-drawer input[data-k="sched:pz"]').dispatchEvent('click');
        await page.waitForFunction(()=>backend.config.schedules[0].enabled===true);
        assert.equal(await page.evaluate(()=>backend.config.scheduling_enabled),false,'a plan switch works while paused and leaves the main switch alone');
        await page.waitForFunction(()=>document.querySelector('#quick [data-act=sched-on]'));
        await quick.locator('[data-act=sched-on]').click();
        await page.waitForFunction(()=>backend.config.scheduling_enabled===true);
        await page.waitForFunction(()=>!document.querySelector('#quick .paused')&&!document.querySelector('#quick .q-pnote')&&document.querySelector('#quick .q-badge2.on'));
        await page.evaluate(()=>{backend.config.schedules=[];backend.config.scheduling_enabled=true;return views.quick.refresh();});}
      // Intelligent Climate mark: the Sparkles icon right after the schedule name; green only while its own switch and the main switch are on, muted otherwise, none for a standard schedule
      {await page.evaluate(()=>{const base={enabled:true,repeat:'weekdays',days:[],time:'07:25',duration:10,temperature:24,mode:'start'},i=on=>({enabled:on,strategy:'auto',target:24,heat_below:20,cool_above:26});backend.config.scheduling_enabled=true;backend.config.schedules=[{...base,id:'k1',name:'Work'},{...base,id:'k2',name:'Smart',intelligent:i(true)},{...base,id:'k3',name:'Idle',intelligent:i(false)}];return views.quick.refresh();});
        if(!(await quick.locator('.q-drawer').count()))await quick.locator('[data-act=sched-toggle]').click();
        await page.waitForFunction(()=>document.querySelectorAll('#quick .q-drawer .row').length===3);
        const marks=()=>page.evaluate(()=>[...document.querySelectorAll('#quick .q-drawer .row')].map(r=>{const b=r.querySelector('b'),m=b.querySelector('.ic-spark');return [b.firstChild.textContent.trim(),m?[m.dataset.on,m.getAttribute('aria-label'),m.title,m.getAttribute('role')].join('|'):'none'];}));
        assert.deepEqual(await marks(),[['Work','none'],['Smart','true|Intelligent Climate|Intelligent Climate|img'],['Idle','false|Intelligent Climate|Intelligent Climate|img']],'the card marks only Intelligent schedules, green when enabled, muted when its own switch is off');
        assert.equal(await page.evaluate(()=>/Intelligent/.test([...document.querySelectorAll('#quick .q-drawer .row')].map(r=>r.textContent).join(' '))),false,'no Intelligent text badge: the icon is the only mark');
        assert.equal(await page.evaluate(()=>document.querySelectorAll('#quick .q-drawer .row').length),3,'no extra row or card');
        if(process.env.PC_MARKS_SHOT){/* screenshot only: this harness has no Home Assistant icon set, so the Sparkles glyph is drawn by a stand-in element */await page.evaluate(()=>{if(customElements.get('ha-icon'))return;customElements.define('ha-icon',class extends HTMLElement{connectedCallback(){if(this.getAttribute('icon')==='mdi:creation-outline')this.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M19,1L17.74,3.75L15,5L17.74,6.26L19,9L20.25,6.26L23,5L20.25,3.75M9,4L6.5,9.5L1,12L6.5,14.5L9,20L11.5,14.5L17,12L11.5,9.5M19,15L17.74,17.74L15,19L17.74,20.25L19,23L20.25,20.25L23,19L20.25,17.74"/></svg>';}});});const vs=page.viewportSize();await page.setViewportSize({width:390,height:900});await page.waitForTimeout(300);await quick.locator('.q-drawer').screenshot({path:process.env.PC_MARKS_SHOT});await page.setViewportSize(vs);}
        await page.evaluate(()=>{backend.config.scheduling_enabled=false;return views.quick.refresh();});
        await page.waitForFunction(()=>document.querySelector('#quick .q-drawer .row.paused'));
        assert.deepEqual((await marks()).map(m=>m[1].split('|')[0]),['none','false','false'],'with the main switch off every icon is muted');
        await page.evaluate(()=>{backend.config.schedules=[];backend.config.scheduling_enabled=true;return views.quick.refresh();});}
      await page.evaluate(()=>{backend.config.default_temperature=22;backend.config.default_duration=15;});
      await page.evaluate(()=>Promise.all(Object.values(window.views).map(v=>v.refresh())));
    }
    // one notification preference, two places: the card and Notifications (the Preconditioning page only links there)
    await card.locator('label:has(input[data-k="notify.enabled"])').first().click();
    await page.waitForFunction(()=>backend.config.notify.enabled===true);
    await page.evaluate(()=>views.notifications.refresh());
    await page.waitForFunction(()=>document.querySelector('#notifications input[data-k="notify.enabled"]').checked);
    await notes.locator('label:has(input[data-k="notify.enabled"])').first().click();
    await page.waitForFunction(()=>backend.config.notify.enabled===false);
    await page.evaluate(()=>views.card.refresh());
    await page.waitForFunction(()=>!document.querySelector('#card input[data-k="notify.enabled"]').checked);
    // regression: notifications off then on keeps the phone list
    await page.evaluate(()=>views.notifications.refresh());await page.waitForFunction(()=>!document.querySelector("#notifications input[data-k=\"notify.enabled\"]").checked);
    await notes.locator('label:has(input[data-k="notify.enabled"])').first().click();await page.waitForFunction(()=>backend.config.notify.enabled===true);
    await notes.locator('label:has(input[data-k="notify.enabled"])').first().click();await page.waitForFunction(()=>backend.config.notify.enabled===false);
    await page.waitForFunction(()=>document.querySelectorAll('#notifications button.pill').length===1);
    // phones are pills, shared with Live climate
    await page.waitForFunction(()=>{const g=document.querySelector('#notifications .subgrp');return !!g&&g.classList.contains('off')&&g.inert;});
    assert.equal(await page.evaluate(()=>{const g=document.querySelector('#notifications .subgrp');return g.classList.contains('off')&&g.inert;}),true,'everything below the switch is grey and inert while notifications are off');
    await notes.locator('label:has(input[data-k="notify.enabled"])').first().click();await page.waitForFunction(()=>backend.config.notify.enabled===true);
    await page.waitForFunction(()=>{const g=document.querySelector('#notifications .subgrp');return g&&!g.classList.contains('off')&&!g.inert;});
    await notes.locator('button.pill[data-dev="notify.mobile_app_phone"]').click();
    await page.waitForFunction(()=>JSON.stringify(backend.config.notify.devices)==='["notify.mobile_app_phone"]');
    await page.waitForFunction(()=>document.querySelector('#notifications button.pill').getAttribute('aria-pressed')==='true');
    assert.equal(await notes.locator('.sw input[data-k^="dev:"]').count(),0,'phones are not switches');
    // every switch row has an explanation
    const bare=await page.evaluate(()=>[...document.querySelectorAll('#settings .row')].filter(r=>r.querySelector('.sw')&&!r.querySelector('.note')).map(r=>r.textContent.trim()));
    assert.deepEqual(bare,[],'switches without explanation');
    // battery notification toggle is shared by Settings → Battery protection and Notifications
    // the battery notification switch is only on Notifications; the Preconditioning page has none
    await notes.locator('input[data-k="event:battery"]').dispatchEvent('click');
    await page.waitForFunction(()=>backend.config.notify.events.battery===false);
    await page.evaluate(()=>views.settings.refresh());
    assert.equal(await settings.locator('input[data-k="event:battery"]').count(),0,'no battery notification switch on Preconditioning');
    // battery protection blocks START with a visible reason
    // the settings view was just rebuilt by refresh(); on a slow runner the first click can hit the old switch, so retry
    for(let i=0;i<5&&!(await page.evaluate(()=>backend.config.battery.enabled===true));i++){
      if(!(await page.evaluate(()=>backend.config.battery.enabled===true)))await settings.locator('input[data-k="bat.enabled"]').dispatchEvent('click',undefined,{timeout:3000}).catch(()=>{});
      await page.waitForFunction(()=>backend.config.battery.enabled===true,null,{timeout:3000}).catch(()=>{});
    }
    await page.waitForFunction(()=>backend.config.battery.enabled===true);
    await page.evaluate(()=>{backend.soc=20;});await page.evaluate(()=>views.card.refresh());
    await page.waitForFunction(()=>/START blocked/.test(document.querySelector('#card').textContent)&&document.querySelector('#card [data-cmd=precondition_start]').disabled);
    // schedule editor: weekdays Ready By, then edit to custom days, disable, delete with confirmation
    await settings.locator('[data-act=new]').click();
    // the choices (repeat, mode) are the Settings .seg: same sliding pill, button font and height (the editor is open here)
    await page.waitForFunction(()=>document.querySelectorAll('#settings .seg').length>=2);
    await segParity(page,null,['#settings .seg']);
    await settings.locator('[data-e=time]').fill('07:45');
    await settings.locator('[data-act=save-sched]').click();
    await page.waitForFunction(()=>backend.config.schedules.length===1&&backend.config.schedules[0].mode==='ready_by'&&backend.config.schedules[0].time==='07:45');
    await settings.locator('[data-edit]').click();
    await settings.locator('[data-seg=repeat][data-v=custom]').click();
    await settings.locator('[data-day="6"]').dispatchEvent('click');
    await settings.locator('[data-act=save-sched]').click();
    await page.waitForFunction(()=>JSON.stringify(backend.config.schedules[0].days)==='[0,1,2,3,4,6]');
    await settings.locator('input[data-k^="sched:"]').dispatchEvent('click');
    await page.waitForFunction(()=>backend.config.schedules[0].enabled===false);
    await settings.locator('[data-edit]').click();await settings.locator('[data-act=del]').click();
    assert.equal(await page.evaluate(()=>backend.config.schedules.length),1,'delete asks first');
    await page.waitForSelector('#settings dialog.companion-confirm [data-yes]');
    await page.evaluate(()=>document.querySelector('#settings dialog.companion-confirm [data-yes]').click());
    await page.waitForFunction(()=>backend.config.schedules.length===0);
    // seats and steering wheel of a plan: always shown in the form (no box, no toggle), only for entities the car has, empty = no change
    {await settings.locator('[data-act=new]').click();
      const group=settings.locator('[data-editor] [data-comfort]');
      assert.equal(await group.count(),1,'the plan editor has the seats and steering wheel');
      assert.equal(await settings.locator('[data-editor] details').count(),0,'no open/close box');
      assert.doesNotMatch(await group.textContent(),/Seats & steering wheel/,'no title');
      assert.equal(await group.evaluate(n=>getComputedStyle(n).borderTopWidth),'0px','no extra bordered container');
      await group.locator('[data-cb="driver_seat:heat"]').waitFor();
      assert.equal(await group.locator('[data-cb="driver_seat:vent"]').count(),1,'the driver has both seat functions');
      assert.equal(await group.locator('[data-cb="passenger_seat:vent"]').count(),0,'no ventilation button without its entity');
      assert.equal(await group.locator('[data-cb="passenger_seat:heat"]').count(),1,'the passenger keeps heating');
      assert.equal(await group.locator('[data-cb] svg.ci').count(),4,'the card\'s own icons: wheel, driver heat and vent, passenger heat');
      assert.equal(await group.locator('[data-cb] .lvl').count(),3,'a level bar under each seat button, none under the wheel');
      await page.setViewportSize({width:320,height:900});
      const over=await page.evaluate(()=>[...document.querySelectorAll('#settings [data-editor] [data-comfort] *')].filter(n=>n.getBoundingClientRect().right>innerWidth+1).length);
      assert.equal(over,0,'the group fits 320 px');
      {const g=await page.evaluate(()=>comfortGeometryLegacy('#settings [data-editor] [data-comfort]'));  // the passenger has heating only here: still flush right
        for(const [k,v] of [['left',g.left],['right',g.right],['wheel',g.wheel],...g.labels.map((v,i)=>['label '+i,v])])assert(Math.abs(v)<=1,'plan editor 320 px: '+k+' off by '+v.toFixed(2)+' px');
        assert.equal(g.box,'0px 0px 0px 0px 0px');assert.equal(g.hit,true,'every plan button takes the tap');}
      if(process.env.PC_SHOT)await settings.locator('[data-editor]').screenshot({path:process.env.PC_SHOT+'-comfort-320.png'});
      await page.setViewportSize({width:1280,height:900});
      const driverHeat=settings.locator('[data-cb="driver_seat:heat"]');
      await group.locator('[data-cb=steering_wheel]').click();
      await driverHeat.click();
      assert.equal(await group.locator('[data-cb="driver_seat:heat"] .lvl i.f').count(),1,'one tap is level 1');
      await driverHeat.click();
      assert.equal(await group.locator('[data-cb="driver_seat:heat"] .lvl i.f').count(),2,'two taps are level 2');
      await group.locator('[data-cb="driver_seat:vent"]').click();
      assert.equal(await group.locator('[data-cb="driver_seat:heat"] .lvl i.f').count(),0,'heat goes off when ventilation is chosen');
      assert.equal(await group.locator('[data-cb="driver_seat:vent"] .lvl i.f').count(),1,'ventilation starts at level 1');
      await group.locator('[data-cb="driver_seat:heat"]').click();
      await group.locator('[data-cb="driver_seat:heat"]').click();
      await settings.locator('[data-act=save-sched]').click();
      await page.waitForFunction(()=>backend.config.schedules.length===1);
      assert.deepEqual(await page.evaluate(()=>backend.config.schedules[0].comfort),{steering_wheel:'on',driver_seat:'heat2'});
      await page.evaluate(()=>{backend.comfortResult={applied:['steering_wheel'],failed:[{item:'driver_seat',error:'timeout'}],skipped:[]};return views.settings.refresh();});
      await page.waitForFunction(()=>/Seats & steering wheel: Failed: Driver/.test(document.querySelector('#settings .sched').textContent));
      await page.evaluate(()=>{backend.comfortResult={applied:[],failed:[],skipped:[{item:'driver_seat',reason:'missing'}]};return views.settings.refresh();});
      await page.waitForFunction(()=>/Skipped: Driver \(Not found\)/.test(document.querySelector('#settings .sched').textContent),null,{message:'a seat the car never got is not reported as clean'}).catch(async e=>{throw new Error(e.message+' :: '+await settings.locator('.sched').innerText());});
      await settings.locator('[data-edit]').click();
      assert.equal(await settings.locator('[data-editor] [data-comfort]').count(),1,'a saved plan shows its settings');
      await settings.locator('[data-cb=steering_wheel]').click();
      await settings.locator('[data-cb="driver_seat:heat"]').click();   // 2 -> 3
      await settings.locator('[data-cb="driver_seat:heat"]').click();   // 3 -> off
      await settings.locator('[data-act=save-sched]').click();
      await page.waitForFunction(()=>JSON.stringify(backend.config.schedules[0].comfort)==='{}');
      // a saved level above the car's current max shows at the max instead of looking untouched
      await page.evaluate(()=>{backend.config.schedules[0].comfort={driver_seat:'heat4'};return views.settings.refresh();});
      await settings.locator('[data-edit]').click();
      {const t=settings.locator('[data-editor] [data-cb="driver_seat:heat"]');
       assert.equal(await t.locator('.lvl i.f').count(),3,'heat4 on a car with max 3 shows three levels');
       assert.equal(await t.evaluate(el=>el.classList.contains('lv')),true,'and is highlighted, not "untouched"');
       assert.equal(await t.getAttribute('aria-label'),'Driver seat heating · 3','the label says the level the car will use');}
      await settings.locator('[data-act=cancel]').click();
      await page.evaluate(()=>{backend.config.schedules[0].comfort={};return views.settings.refresh();});
      // a car without these entities (or an older backend) shows no group and sends no new field
      await page.evaluate(()=>{backend.comfort=null;backend.comfortResult=null;return views.settings.refresh();});
      await settings.locator('[data-edit]').click();
      assert.equal(await settings.locator('[data-comfort]').count(),0,'no group without entities');
      await settings.locator('[data-act=save-sched]').click();
      await page.waitForFunction(()=>backend.calls.filter(c=>c==='precondition_set').length&&!('comfort' in backend.lastSaved[0]));
      await page.evaluate(()=>{backend.comfort=undefined;backend.config.schedules=[];return Promise.all(Object.values(window.views).map(v=>v.refresh()));});}
    // using a bar never moves the page
    await page.setViewportSize({width:390,height:700});
    /* "Moved" is where the bar is on the screen: the redraw replaces the bar, so it is found again. A view above it that
       redraws on its own timer (the card, the clock) may change height; the browser's scroll anchoring then changes
       scrollY to keep the bar still, which is not a move. Wait until every pending redraw is done before measuring. */
    const barTop=()=>page.evaluate(()=>Math.round(document.querySelector('#settings input[data-bat=min_soc]').getBoundingClientRect().top));
    await page.evaluate(()=>{const r=document.querySelector('#settings input[data-bat=min_soc]');r.scrollIntoView({block:'center'});});
    await page.waitForTimeout(200);
    const y0=await barTop();
    await page.evaluate(()=>{const r=document.querySelector('#settings input[data-bat=min_soc]');r.value='30';r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'));});
    await page.waitForFunction(()=>backend.config.battery.min_soc===30);
    await page.waitForFunction(()=>!document.querySelector('#settings [style*="min-height"]'));await page.waitForTimeout(400);
    const y1=await barTop();
    assert(Math.abs(y1-y0)<2,'page moved after using a bar ('+y0+' -> '+y1+')');
    await page.setViewportSize({width:1280,height:900});
    // diagnostics are tucked away in an advanced section
    assert.equal(await settings.locator('details summary:has-text("Diagnostics")').count(),1);
    // mobile layout: nothing wider than the screen
    for(const width of [320,390,768]){await page.setViewportSize({width,height:900});
      await page.evaluate(()=>{document.querySelector('#quick').style.width='100%';});
      const over=await page.evaluate(()=>[...document.querySelectorAll('.pc *')].filter(n=>n.getBoundingClientRect().right>innerWidth+1).map(n=>{const r=n.getBoundingClientRect();return (n.tagName+'.'+(n.className&&n.className.baseVal!==undefined?n.className.baseVal:n.className)+' in '+(n.parentElement&&n.parentElement.className)+' right='+Math.round(r.right)+' w='+Math.round(r.width));}).slice(0,6));
      assert.deepEqual(over,[],'overflow at '+width+'px: '+JSON.stringify(over));}
    await page.evaluate(()=>{document.querySelector('#quick').style.width='440px';});
    {const sel='#settings .pc .hist';
      const sc=await page.evaluate(q=>{const h=document.querySelector(q);const cs=getComputedStyle(h);return {rows:h.children.length,over:cs.overflowY,max:cs.maxHeight,sh:h.scrollHeight,ch:h.clientHeight};},sel);
      assert.equal(sc.rows,40);assert.equal(sc.over,'auto');assert(sc.sh>sc.ch,'long history scrolls inside its block');
      await page.evaluate(()=>{document.querySelector('#settings [data-diag]').open=true;});
      {const w=await page.evaluate(()=>{const t=document.querySelector('#settings .pc .grid .kv.wide');if(!t)return null;const g=t.parentElement;return {label:t.querySelector('small')?.textContent,span:t.getBoundingClientRect().width/g.getBoundingClientRect().width,wb:getComputedStyle(t.querySelector('b')).wordBreak};});
        assert(w&&w.label==='Last failure','Last failure is a tile inside the diagnostics grid');assert(w.span>0.98,'Last failure spans the full grid width');assert.equal(w.wb,'normal','Last failure text does not break mid-word');}
      await page.evaluate(()=>document.querySelector('#settings [data-act=clear-hist]').click());
      await page.waitForSelector('#settings dialog.companion-confirm [data-yes]');
      await page.evaluate(()=>document.querySelector('#settings dialog.companion-confirm [data-no]').click());
      assert.equal(await page.evaluate(()=>document.querySelectorAll('#settings .pc .hist>div').length),40,'cancel keeps the history');
      await page.waitForFunction(()=>!document.querySelector('#settings dialog.companion-confirm'),null,{timeout:2000}); /* it leaves with the shared exit, then it is gone */
      await page.evaluate(()=>document.querySelector('#settings [data-act=clear-hist]').click());
      await page.waitForSelector('#settings dialog.companion-confirm [data-yes]');
      await page.evaluate(()=>document.querySelector('#settings dialog.companion-confirm [data-yes]').click());
      await page.waitForFunction(()=>!document.querySelector('#settings .pc .hist>div'));
      assert(await page.evaluate(()=>!document.querySelector('#settings [data-act=clear-hist]')),'no button when empty');}
    await page.evaluate(()=>{backend.globalOff=true;return views.notifications.refresh();});
    await page.waitForFunction(()=>document.querySelector('#notifications [data-pc=notifications] .info-box.warn'));
    assert.equal(await page.evaluate(()=>{const sec=document.querySelector('#notifications [data-pc=notifications]');const g=sec.querySelector('.subgrp.off');return !!g&&g.inert&&/Notifications are off/.test(sec.textContent);}),true,'global notifications off: section is grey, inert and explains why');
    await page.evaluate(()=>{backend.globalOff=false;return views.notifications.refresh();});
    await page.waitForFunction(()=>!document.querySelector('#notifications [data-pc=notifications] .info-box.warn'));
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('deepal-companion-master',{detail:{on:false}})));
    await page.waitForFunction(()=>{const g=document.querySelector('#notifications [data-pc=notifications] .subgrp.off');return g&&g.inert&&document.querySelector('#notifications .info-box.warn');});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('deepal-companion-master',{detail:{on:true}})));
    await page.waitForFunction(()=>!document.querySelector('#notifications .info-box.warn')&&!document.querySelector('#notifications .subgrp.off'));
    assert.deepEqual(errors,[]);
    console.log('PASS: preconditioning card/settings/notifications share one backend preference; start/stop, battery block, schedules and mobile layout.');
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1);});
