const assert=require('assert');
/* Regression: the Temperature tile shows one small chip for every seat or steering wheel comfort that is working, and
   nothing at all when everything is off. Checks: no chip (and no extra node) when all is off; wheel, driver seat and
   passenger seat chips in that order, heat orange and ventilation blue, the passenger icon mirrored; one chip per seat
   even if heat and ventilation are both set; a tap opens the Seats popup and not the Climate popup; the chips never
   overlap the power knob, the title or the Energy tile at 390 px and 320 px; the pulse stops with reduced motion.
   Run: SEATS_ONLY=1 node tests/test_browser.cjs */
module.exports=async page=>{
  const set=(vals)=>page.evaluate(v=>{const c=document.getElementById('mobile'),h=window.testHass,s={...h.states};for(const [k,val] of Object.entries(v)){const key=(k.startsWith('switch.')?'switch.s05_':'number.s05_')+k.replace(/^(switch|number)\./,'');s[key]={...(s[key]||{attributes:{}}),state:String(val)};}h.states=s;c.hass={...h,states:s};c._force();},vals);
  const read=()=>page.evaluate(()=>{const r=document.getElementById('mobile').shadowRoot,t=r.querySelector('.t2.tempc'),chips=[...t.querySelectorAll('.cmf .it')];return {n:chips.length,cls:chips.map(x=>x.className),cmf:!!t.querySelector('.cmf'),html:t.innerHTML};});
  const rects=()=>page.evaluate(()=>{const r=document.getElementById('mobile').shadowRoot,t=r.querySelector('.t2.tempc'),b=x=>{const q=x.getBoundingClientRect();return [q.left,q.top,q.right,q.bottom];};return {tile:b(t),cmf:b(t.querySelector('.cmf')),knob:b(t.querySelector('.knob')),tt:b(t.querySelector('.tt')),ts:b(t.querySelector('.ts'))};});
  const hit=(a,b)=>a[0]<b[2]-1&&a[2]>b[0]+1&&a[1]<b[3]-1&&a[3]>b[1]+1;
  await page.evaluate(()=>{document.querySelector('#cards').style.display='';['tablet','energy'].forEach(i=>document.getElementById(i).style.display='none');const c=document.getElementById('mobile');c._closeSheet();c._view=null;c.style.cssText='display:block;width:390px;min-width:390px;max-width:390px;margin:0';});
  const all=['number.front_left_seat_heating_level','number.front_right_seat_heating_level','number.front_left_seat_ventilation_level','number.front_right_seat_ventilation_level','switch.steering_wheel_heating'];
  await set(Object.fromEntries(all.map(k=>[k,k.startsWith('switch')?'off':0])));
  let r=await read();assert.equal(r.cmf,false,'nothing is drawn when everything is off');const off=r.html;
  await set({'number.front_left_seat_heating_level':2,'number.front_right_seat_ventilation_level':1,'switch.steering_wheel_heating':'on'});
  r=await read();assert.equal(r.n,3,'three functions give three chips');
  assert(/\bh\b/.test(r.cls[0])&&r.cls[0].includes('it'),'wheel first, heat colour');assert(/\bh\b/.test(r.cls[1]),'driver seat heat');assert(/\bv\b/.test(r.cls[2])&&/\bm\b/.test(r.cls[2]),'passenger seat ventilation, mirrored');
  const colours=await page.evaluate(()=>[...document.getElementById('mobile').shadowRoot.querySelectorAll('.t2.tempc .cmf .it')].map(x=>getComputedStyle(x).color));
  assert.notEqual(colours[0],colours[2],'heat and ventilation use different colours');assert.equal(colours[0],colours[1],'wheel and seat heat share the heat colour');
  /* heat and ventilation set on the same seat: one chip, heat wins */
  await set({'number.front_left_seat_heating_level':1,'number.front_left_seat_ventilation_level':1,'number.front_right_seat_ventilation_level':0,'switch.steering_wheel_heating':'off'});
  r=await read();assert.equal(r.n,1,'one chip per seat');assert(/\bh\b/.test(r.cls[0]),'heat wins on the same seat');
  /* layout: all on, climate on (the target line is visible), at 390 and 320 px */
  await set({'number.front_left_seat_heating_level':2,'number.front_left_seat_ventilation_level':0,'number.front_right_seat_ventilation_level':1,'switch.steering_wheel_heating':'on'});
  for(const w of [390,320]){
    await page.evaluate(w=>{const c=document.getElementById('mobile');c.style.width=c.style.minWidth=c.style.maxWidth=w+'px';},w);
    await page.waitForTimeout(150);
    const q=await rects();
    const cx=(q.knob[0]+q.knob[2])/2,cy=(q.knob[1]+q.knob[3])/2,rad=(q.knob[2]-q.knob[0])/2,nx=Math.max(q.cmf[0],Math.min(cx,q.cmf[2])),ny=Math.max(q.cmf[1],Math.min(cy,q.cmf[3]));
    assert(Math.hypot(nx-cx,ny-cy)>=rad-1,'chips stay clear of the round power knob at '+w+' px: '+JSON.stringify(q));
    assert(!hit(q.cmf,q.tt)&&!hit(q.cmf,q.ts),'chips stay clear of the title and the temperature at '+w+' px');
    assert(q.cmf[0]>=q.tile[0]&&q.cmf[2]<=q.tile[2]&&q.cmf[3]<=q.tile[3]+1,'chips stay inside the tile at '+w+' px');
    assert(q.tile[3]-q.cmf[3]<=16,'chips sit at the bottom of the tile at '+w+' px: '+JSON.stringify(q));
    /* one row, so the tile keeps its height; the round power button leaves the temperature free and its waiting arc is whole */
    const m=await page.evaluate(()=>{const t=document.getElementById('mobile').shadowRoot.querySelector('.t2.tempc'),b=x=>x.getBoundingClientRect(),k=t.querySelector('.knob'),rg=document.createRange(),c=t.querySelector('.cmf');rg.selectNodeContents(t.querySelector('.ts b'));const v=b(rg),n=b(k),x=n.left+n.width/2,y=n.top+n.height/2,gap=Math.hypot(Math.max(v.left-x,0,x-v.right),Math.max(v.top-y,0,y-v.bottom))-n.width/2,rows=new Set([...c.children].map(i=>Math.round(b(i).top))).size;
      k.insertAdjacentHTML('beforeend','<svg class="ring" viewBox="0 0 100 100"><rect x="2.5" y="2.5" width="95" height="95" rx="47.5"/></svg>');const a=b(k.querySelector('.ring')),e=b(t),arc=a.right<=e.right+.5&&a.bottom<=e.bottom+.5;k.querySelector('.ring').remove();
      const h=e.height;c.style.display='none';const h0=b(t).height;c.style.display='';return {gap:Math.round(gap*10)/10,rows,arc,grow:Math.round((h-h0)*10)/10};});
    assert.deepEqual({rows:m.rows,arc:m.arc,grow:m.grow},{rows:1,arc:true,grow:0},'one row of chips, a whole waiting arc, the same tile height at '+w+' px: '+JSON.stringify(m));
    assert(m.gap>=0,'the power button does not cover the temperature at '+w+' px: '+JSON.stringify(m));
  }
  /* the Target design shows the same chips on the temperature row */
  for(const w of [390,320]){
    const g=await page.evaluate(async w=>{const c=document.getElementById('mobile');c.style.width=c.style.minWidth=c.style.maxWidth=w+'px';window.climateUiBefore??=c._c.climate_ui;c._c={...c._c,climate_ui:'target'};c._force();await new Promise(r=>setTimeout(r,150));const t=c.shadowRoot.querySelector('.t2.temp'),b=x=>{const q=x.getBoundingClientRect();return [q.left,q.top,q.right,q.bottom];};return {n:t.querySelectorAll('.ct > .cmf .it').length,tile:b(t),cmf:b(t.querySelector('.cmf')),cur:b(t.querySelector('.cur')),pw:b(t.querySelector('.tpw'))};},w);
    assert.equal(g.n,3,'target design: three chips');assert(!hit(g.cmf,g.cur)&&!hit(g.cmf,g.pw)&&g.cmf[2]<=g.tile[2],'target design: chips are clear of the temperature and the power button at '+w+' px: '+JSON.stringify(g));
  }
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view=null;c.shadowRoot.querySelector('.t2.temp .cmf').click();});
  assert.equal(await page.evaluate(()=>document.getElementById('mobile')._view),'seats','target design: a tap on the chips opens Seats');
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view=null;c._c={...c._c,climate_ui:window.climateUiBefore};delete window.climateUiBefore;c._force();});
  await page.waitForTimeout(600); /* the ghost-click guard of the tap */
  /* a tap opens the Seats popup, not Climate */
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view=null;c.shadowRoot.querySelector('.t2.tempc .cmf').click();});
  assert.equal(await page.evaluate(()=>document.getElementById('mobile')._view),'seats','a tap on the chips opens Seats');
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view=null;c._force();});
  /* off again: the tile is exactly as it was */
  await set(Object.fromEntries(all.map(k=>[k,k.startsWith('switch')?'off':0])));
  r=await read();assert.equal(r.cmf,false);assert.equal(r.html,off,'with everything off the tile is unchanged');
  /* the pulse stops with reduced motion */
  const css=await page.evaluate(()=>document.getElementById('mobile').shadowRoot.querySelector('style').textContent);
  assert(css.includes('.dl-r .dk-s.go, .dl-pw .ring rect { animation:none; }')&&css.includes('.er-g .dk-s.go { animation:none; }'),'reduced motion stops the running bars and the waiting arc of the Rings pair');
  assert(/prefers-reduced-motion[^{]*\{[^}]*\.cmf \.dt::after \{ animation:none;/.test(css),'reduced motion stops the pulse');
  await rings(page);
  await page.evaluate(()=>{const c=document.getElementById('mobile');c.style.cssText='';['tablet','energy'].forEach(i=>document.getElementById(i).style.display='');document.querySelector('#cards').style.display='none';});
  console.log('PASS: seat and wheel comfort chips show only while something is on, with the right colours and order, one per seat, clear of the knob at 390 and 320 px, a tap opens Seats, and the tile is unchanged when all is off.');
};
/* The pair "Rings": climate_ui "dial" beside energy_ui "rings", alone and beside the older designs. Real cards with mocked values. */
async function rings(page){
  /* a window an earlier check left open in the Control Center would lie over these cards and take their touches */
  await page.evaluate(()=>{for(const p of document.querySelectorAll('deepal-companion-panel'))p.style.display='none';});
  /* one card: cfg = card settings, vals = states without the prefix, o = language, number format, 12 h clock, live limit */
  await page.evaluate(()=>{window.ringCard=async(width,cfg,vals={},o={})=>{
    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))),base=window.testHass,states=structuredClone(base.states),language=o.language||'en';
    const all={'sensor.battery_level':54,'sensor.remaining_range':65,'sensor.fuel_level':38,'sensor.fuel_range':358,'sensor.inside_temperature':20,'binary_sensor.climate_on':'off','climate.cabin_climate':'off','switch.steering_wheel_heating':'off','number.front_left_seat_heating_level':0,'number.front_right_seat_heating_level':0,'number.front_left_seat_ventilation_level':0,'number.front_right_seat_ventilation_level':0,'binary_sensor.charging':'off','sensor.ac_charge_current':0,'sensor.remaining_charge_time_h_mm':'00:00',...vals};
    for(const [k,v] of Object.entries(all)){const id=k.replace('.','.s05_'),old=states[id]||{entity_id:id,attributes:{}};if(v===null){delete states[id];continue;}states[id]={...old,state:String(v),attributes:{...old.attributes,...(o.attrs?.[k]||{})}};}
    const hass={...base,...(o.config?{config:{...base.config,...o.config}}:{}),states,language,locale:{...base.locale,language,...(o.locale||{})}};
    if(o.real){const calls=[],c=document.createElement('deepal-companion-card');c.setConfig({type:'custom:deepal-companion-card',vehicle_id:'car',view_id:'mobile'});c.calls=calls;document.body.append(c); /* the card itself: a preview never sends */
      c.hass={...hass,callService:(...a)=>{calls.push(a);return Promise.resolve();}};for(let i=0;i<100&&!c._built;i++)await new Promise(r=>setTimeout(r,50));c._c={...c._c,confirm:[],...cfg};c._force();await frame();return c;}
    const card=window.__DEEPAL_COMPANION_UI.preview(hass,{vehicle_id:'car',view_id:'mobile'},{prefix:'s05',climate_ui:'dial',energy_ui:'rings',...cfg});
    card._previewMode='live';card.inert=false;card.style.pointerEvents='auto';card.style.width=width+'px';card._last={};
    const c=card._charging();c.planHas=()=>true;c.planOn=()=>false;if(o.live)c.clCurrent=()=>({mode:'live',phase:'charging',target:cfg.charge_target});
    document.body.append(card);card._force();await frame();if(language!=='en'){await new Promise(r=>setTimeout(r,60));card._force();await frame();}
    return card;};});
  const on={'binary_sensor.climate_on':'on','climate.cabin_climate':'heat'},chips={'switch.steering_wheel_heating':'on','number.front_left_seat_heating_level':2,'number.front_right_seat_ventilation_level':1},charge={'binary_sensor.charging':'on','sensor.ac_charge_current':12,'sensor.remaining_charge_time_h_mm':'11:25'};
  /* a car that counts miles (its odometer decides) and reports °F: every design of the two tiles writes them */
  const units=await page.evaluate(async()=>{const out={},mi={unit_of_measurement:'mi'},attrs={'sensor.total_odometer':mi,'sensor.remaining_range':mi,'sensor.fuel_range':mi,'sensor.inside_temperature':{unit_of_measurement:'°F'}};
    for(const energy_ui of ['rings','ring','liquid','gauge'])for(const climate_ui of ['dial','circle','classic']){const c=await window.ringCard(390,{energy_ui,climate_ui},{'sensor.total_odometer':2811},{attrs}),t=c.shadowRoot.querySelector('.stats').textContent+(c._el.total?.textContent||'');out[energy_ui+' '+climate_ui]=[/\bkm\b|\dkm/.test(t),/mi/.test(t),/°C/.test(t)].join();c.remove();}return out;});
  /* the simple design has its own range bar, and the line under the lock its own range */
  const bar=await page.evaluate(async()=>{const mi={unit_of_measurement:'mi'},c=await window.ringCard(390,{companion_design:'minimal'},{'sensor.total_odometer':2811},{attrs:{'sensor.total_odometer':mi,'sensor.remaining_range':mi,'sensor.fuel_range':mi}}),t=c.shadowRoot.querySelector('.dz-rb')?.textContent||'',line=c._statusMsgs({},'').map(m=>m.t).join();c.remove();return [t.match(/\d mi/g)?.length,/km/.test(t+line),/Range 65 mi/.test(line)];});
  assert.deepEqual(bar,[2,false,true],'the range bar and the line under the lock write miles '+JSON.stringify(bar));
  assert.deepEqual([...new Set(Object.values(units))],['false,true,false'],'no km or °C on a car with miles and °F '+JSON.stringify(units));
  /* the colours of the air follow the same temperature in a Fahrenheit home: blue below 22 °C, yellow to 24 °C, red above */
  const air=await page.evaluate(async()=>{const c=await window.ringCard(390,{air_t1:22,air_t2:24}),f=await window.ringCard(390,{air_t1:22,air_t2:24},{},{config:{unit_system:{temperature:'°F'}}}),svg=document.createElement('div');svg.innerHTML='<i class="air"></i>';
    const tone=(card,v)=>{const dash=card._el.dash;card._el.dash=svg;card._airTone(v);card._el.dash=dash;return svg.firstChild.style.getPropertyValue('--a2');},out=[[20,23,28].map(v=>tone(c,v)),[68,73.4,82.4].map(v=>tone(f,v))];c.remove();f.remove();return out;});
  assert.ok(new Set(air[0]).size===3&&air[0].every(Boolean),'three colours '+JSON.stringify(air)); assert.deepEqual(air[1],air[0],'the same temperatures have the same colours in °F '+JSON.stringify(air));
  /* the choice: kept when known, the old fallback when not */
  const choice=await page.evaluate(async()=>{const out={};for(const [k,cfg] of Object.entries({both:{},left:{energy_ui:'ring'},right:{climate_ui:'circle'},unknown:{climate_ui:'sphere',energy_ui:'sphere'}})){const c=await window.ringCard(390,cfg),r=c.shadowRoot;out[k]=[c._c.energy_ui,...['.t2.dial','.t2.tempc','.t2.temp','.t2.batt[data-eui=rings]','.gauge'].map(q=>r.querySelectorAll(q).length)].join();c.remove();}return out;});
  assert.deepEqual(choice,{both:'rings,1,0,0,1,0',left:'ring,1,0,0,0,1',right:'rings,0,1,0,1,0',unknown:'ring,0,0,1,0,1'},'new choices are drawn, unknown ones fall back: '+JSON.stringify(choice));
  /* the temperature ring by state: lit bars, bars on the way, target mark, text, disabled */
  const dial=await page.evaluate(async([on])=>{const out={};
    for(const [k,vals,target] of [['off',{},22],['heating',on,22],['cooling',{...on,'sensor.inside_temperature':41},22],['reached',{...on,'sensor.inside_temperature':22},22],['no target',on,null],['no temperature',{...on,'sensor.inside_temperature':'unavailable'},22],['fahrenheit',{...on,'sensor.inside_temperature':68},71.6],['lost',{'climate.cabin_climate':'unavailable'},22]]){
      const c=await window.ringCard(390,{},vals,k==='fahrenheit'?{attrs:{'sensor.inside_temperature':{unit_of_measurement:'°F'}}}:{});c._tgt=()=>target===null?null:{state:String(target)};c._force();const t=c.shadowRoot.querySelector('.t2.dial'),n=q=>t.querySelectorAll(q).length;
      out[k]=[n('.dk-s'),n('.dk-s.on'),n('.dk-s.go'),n('.dk-mark'),t.querySelector('.dl-t b').textContent,t.querySelector('.dl-go span')?.textContent||'',t.querySelector('.dl-pw').disabled,t.querySelector('.dl-pw').getAttribute('aria-label')].join('|');c.remove();}
    return out;},[on]);
  assert.deepEqual(dial,{off:'40|11|0|0|20°||false|Climate on',heating:'40|11|4|1|20°|22°|false|Climate off',cooling:'40|15|25|1|41°|22°|false|Climate off',reached:'40|15|0|1|22°|22°|false|Climate off','no target':'40|11|0|0|20°||false|Climate off','no temperature':'40|0|0|1|--|22°|false|Climate off',fahrenheit:'40|11|4|1|68°|71.6°|false|Climate off',lost:'40|11|0|0|20°||true|Climate on'},'the temperature ring by state: '+JSON.stringify(dial));
  /* the power button runs exactly the calls of the Large circle, waits with the same arc, and nothing is sent by drawing; chips open Seats */
  const power=await page.evaluate(async([on,chips])=>{const out={};for(const ui of ['circle','dial'])for(const [k,vals] of [['on',{}],['off',on]]){
      const c=await window.ringCard(390,{climate_ui:ui,energy_ui:'rings'},{...vals,...chips},{real:true}),root=c.shadowRoot,b=()=>root.querySelector('.stats [data-id="climate"]'),before=c.calls.length;b().click();await new Promise(r=>setTimeout(r,50));
      out[ui+' '+k]=JSON.stringify([before,c.calls,!!c._pending.climate,b().classList.contains('pending'),b().querySelectorAll('.ring').length]);
      if(ui==='dial'){root.querySelector('.t2.dial .cmf').click();out.seats=c._view;}c.remove();}
    return out;},[on,chips]);
  assert.equal(power['dial on'],power['circle on'],'turning on: the same call as the Large circle');assert.equal(power['dial off'],power['circle off'],'turning off: the same call');
  assert(/^\[0,\[\[.+\]\],true,true,1\]$/.test(power['dial on'])&&power['dial on']!==power['dial off'],'one mocked call each, then the waiting arc: '+JSON.stringify(power));assert.equal(power.seats,'seats','the chips open Seats');
  /* a repaint keeps every running bar in one wave, also a bar that is new */
  const phase=await page.evaluate(async([on,charge])=>{const c=await window.ringCard(390,{charge_target:90},{...on,...charge}),st=c._el.stats,get=()=>{const o={};for(const a of st.getAnimations({subtree:true}))if(/^(dl|er)-run$/.test(a.animationName))(o[a.animationName]||(o[a.animationName]=[])).push(Number(a.currentTime));return o;};
    const wave=(o,n)=>({n:o[n]?.length||0,one:new Set((o[n]||[]).map(Math.round)).size===1,t:o[n]?.[0]||0});c.scrollIntoView();for(let i=0;i<200&&['er-run','dl-run'].some(n=>(get()[n]?.[0]||0)<250);i++)await new Promise(r=>setTimeout(r,50));const a=get();
    c._tgt=()=>({state:'26'});const s=c._hass.states;c.hass={...c._hass,states:{...s,'sensor.s05_battery_level':{...s['sensor.s05_battery_level'],state:'46'}}};c._force();const b=get();const out=['dl-run','er-run'].map(n=>{const x=wave(a,n),y=wave(b,n);return {more:y.n>x.n&&x.n>0,one:x.one&&y.one,kept:y.t>=x.t&&x.t>=200};});
    c._el.card.classList.add('off');out.push(st.getAnimations({subtree:true}).filter(q=>/-run$/.test(q.animationName)).every(q=>q.playState==='paused'));c.remove();return out;},[on,charge]);
  assert.deepEqual(phase,[{more:true,one:true,kept:true},{more:true,one:true,kept:true},true],'the waves stay in phase and stop off screen: '+JSON.stringify(phase));
  /* geometry: nothing meets or leaves its tile in Greek and German, with the longest values, at every card width and margin */
  const geo=await page.evaluate(async([on,chips,charge])=>{const out=[],rd=x=>Math.round(x*10)/10;
    const busy={...on,...chips,...charge,'sensor.inside_temperature':-12,'sensor.battery_level':88,'sensor.remaining_range':125,'sensor.fuel_level':100,'sensor.fuel_range':1042};
    for(const language of ['el','de','es','it','en'])for(const pad of ['none','half','normal'])for(const width of [290,296,320,360,390,430,700])for(const [kind,vals] of [['idle',{'sensor.inside_temperature':-12}],['busy',busy],['ev',{...busy,'sensor.fuel_level':null,'sensor.fuel_range':null,'sensor.remaining_range':508}]]){
      const c=await window.ringCard(width,{card_padding:pad,charge_target:95,...(kind==='ev'?{powertrain:'ev'}:{})},vals,{language,live:true,...(language==='en'?{locale:{time_format:'12'}}:{})});c._tgt=()=>({state:'22.5'});c._force();
      const r=c.shadowRoot,bad=[],tiles=[...r.querySelectorAll('.stats .t2')],box=n=>n.getBoundingClientRect(),round=n=>{const b=box(n);return {x:b.left+b.width/2,y:b.top+b.height/2,r:b.width/2};},far=(b,o)=>Math.hypot(Math.max(b.left-o.x,0,o.x-b.right),Math.max(b.top-o.y,0,o.y-b.bottom))-o.r;
      for(const t of tiles){const tb=box(t),texts=[],w=document.createTreeWalker(t,NodeFilter.SHOW_TEXT);let n;
        while(n=w.nextNode()){const e=n.parentElement;if(!n.data.trim()||!e.getClientRects().length)continue;const g=document.createRange();g.selectNodeContents(n);let b=g.getBoundingClientRect();const roll=e.closest('.ts.chg');b=roll?{left:b.left,right:b.right,top:box(roll).top+2,bottom:box(roll).bottom-2,roll}:{left:b.left,right:b.right,top:b.top+2,bottom:b.bottom-2};texts.push({s:n.data.trim(),e,...b});}
        for(const x of texts){if(x.left<tb.left+4||x.right>tb.right-4||x.bottom>tb.bottom-4)bad.push(x.s+' leaves the tile '+rd(x.right-tb.right));
          for(const o of t.querySelectorAll('.dl-r,.er-g'))if(!o.contains(x.e)&&far(x,round(o))<0)bad.push(x.s+' into the ring '+rd(far(x,round(o))));
          for(const o of t.querySelectorAll('.er-g'))if(o.contains(x.e)){const q=round(o),reach=Math.max(...[[x.left,x.top],[x.right,x.top],[x.left,x.bottom],[x.right,x.bottom]].map(([a,b])=>Math.hypot(a-q.x,b-q.y)));if(reach>q.r*.78)bad.push(x.s+' over its ring '+rd(reach-q.r*.78));}
          if(t.classList.contains('batt'))for(const o of r.querySelectorAll('.t2w > .cpb'))if(far(x,round(o))<(x.roll?0:1))bad.push(x.s+' under a button '+rd(far(x,round(o))));
          for(const y of texts)if(y!==x&&!(x.roll&&y.roll)&&Math.min(x.right,y.right)-Math.max(x.left,y.left)>.5&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>.5)bad.push(x.s+' x '+y.s);}
        for(const x of t.querySelectorAll('.cmf .it'))if(far(box(x),round(t.querySelector('.dl-r')))<0)bad.push('chip into the ring '+rd(far(box(x),round(t.querySelector('.dl-r')))));}
      const e=[...r.querySelectorAll('.er-g')].map(round);if(e.length===2&&e[1].x-e[0].x<e[0].r+e[1].r)bad.push('the rings meet');const ways=[...r.querySelectorAll('.er-n')].map(box);if(ways.length===2&&ways[1].left-ways[0].right<2)bad.push('the ranges are '+rd(ways[1].left-ways[0].right)+' px apart');
      /* finger-sized areas, 44 px less the half-pixel steps, by hit test: the power button, the chips, the clock and the limit button */
      if(kind!=='ev'&&language==='el'){c.scrollIntoView({block:'center'});for(const n of r.querySelectorAll('.stats button')){const b=box(n),x=b.left+b.width/2,y=b.top+b.height/2,own=(a,b)=>{const q=r.elementFromPoint(a,b);return !!q&&(q===n||n.contains(q));};let w=0,h=0;for(let d=-60;d<60;d+=.5){if(own(x+d,y))w+=.5;if(own(x,y+d))h+=.5;}if(w<43||h<43)bad.push('small touch area '+n.className+' '+w+'x'+h);}}
      out.push({at:[language,pad,width,kind].join(' '),h:tiles.map(t=>rd(box(t).height)),bad:[...new Set(bad)],scroll:Math.max(0,c.scrollWidth-c.clientWidth),d:[...r.querySelectorAll('.dl-r,.dl-pw,.er-g')].map(n=>rd(box(n).width))});c.remove();}
    return out;},[on,chips,charge]);
  if(process.env.RINGS_DEBUG)for(const g of geo)if(g.bad.length||g.scroll||g.h[0]!==g.h[1]||g.h[0]!==142)console.log(JSON.stringify(g));
  assert.deepEqual(geo.filter(g=>g.bad.length||g.scroll),[],'no text, chip, ring or button meets another');
  /* one chip alone is still finger-sized */
  const chip=await page.evaluate(async()=>{const c=await window.ringCard(320,{},{'switch.steering_wheel_heating':'on'}),n=c.shadowRoot.querySelector('.t2.dial .cmf'),b=n.getBoundingClientRect(),i=getComputedStyle(n,'::before'),size=[b.width-parseFloat(i.left)-parseFloat(i.right),b.height-parseFloat(i.top)-parseFloat(i.bottom)];c.remove();return size;});
  assert(chip[0]>=44&&chip[1]>=44,'one chip: '+chip);
  /* beside an older design both tiles still have the same height */
  const pairs=await page.evaluate(async([on,chips,charge])=>{const out=[];for(const width of [320,390,700])for(const [l,r] of [['dial','ring'],['dial','gauge'],['dial','liquid'],['circle','rings'],['steps','rings']])for(const vals of [{},{...on,...chips,...charge}]){
      const c=await window.ringCard(width,{climate_ui:l,energy_ui:r,charge_target:80},vals,{live:true}),h=[...c.shadowRoot.querySelectorAll('.stats .t2')].map(t=>Math.round(t.getBoundingClientRect().height*10)/10);out.push([l,r,width,...h]);c.remove();}return out;},[on,chips,charge]);
  assert.deepEqual(pairs.filter(p=>p[3]!==p[4]),[],'equal heights beside the older designs: '+JSON.stringify(pairs));
  if(process.env.RINGS_DEBUG)console.log(JSON.stringify(pairs));
  assert.deepEqual(geo.filter(g=>g.h[0]!==142||g.h[1]!==142).map(g=>g.at+' '+g.h),[],'one height for both tiles in every state and language');
  await page.evaluate(()=>{for(const p of document.querySelectorAll('deepal-companion-panel'))p.style.display='';});
}
