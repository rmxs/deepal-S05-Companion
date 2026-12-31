/* The information strip (companion-info-tiles.js, styles/info-tiles.css). Called by test_tile_settings.cjs.
   Self-contained: it adds its own view and card, restores every state it touches, and dispatches only mocked actions. */
const assert=require('assert');
module.exports=async page=>{
  const saved=await page.evaluate(()=>({states:structuredClone(window.testHass.states),vh:window.innerHeight,serviceCalls:window.serviceCalls.length}));
  const widthsRun=[];
  /* the panel (when open) is fixed over the page: hide it while the standalone cards are exercised, and show it again for the Studio check */
  const panelShow=v=>page.evaluate(v=>{const p=document.querySelector('deepal-companion-panel');if(p)p.style.display=v?'':'none';},v);
  await panelShow(false);
  const build=async(o)=>{
    await page.setViewportSize({width:Math.max(o.width+60,380),height:o.height||900});
    return page.evaluate(async o=>{
      /* every build is a first visit: the strip of the old card is taken back to its start, or the new one would stand where that one stood */
      const oldTrack=document.getElementById('isCard')?.shadowRoot.querySelector('#itrack');if(oldTrack){oldTrack.scrollTo({left:0,behavior:'instant'});await new Promise(r=>setTimeout(r,80));}
      document.getElementById('isWrap')?.remove();
      const st=window.testHass.states,set=(id,state,attrs={})=>{st[id]={entity_id:id,state:String(state),attributes:{friendly_name:id,...attrs},last_updated:new Date().toISOString(),last_changed:new Date().toISOString()};};
      set('sensor.s05_total_odometer',3396,{unit_of_measurement:'km'});set('sensor.s05_cabin_humidity',68,{unit_of_measurement:'%'});set('sensor.s05_outside_temperature',12,{unit_of_measurement:'°C'});set('sensor.s05_inside_temperature',21.5,{unit_of_measurement:'°C'});set('sensor.s05_power_status','Off');
      set('sensor.is_12v',12.8,{unit_of_measurement:'V'});set('sensor.is_tyre',2.84,{unit_of_measurement:'bar'});set('sensor.is_long',123456.789,{unit_of_measurement:'kWh'});set('sensor.is_gone','unavailable');set('sensor.is_text','Preconditioning scheduled');set('sensor.is_nolabel',5,{unit_of_measurement:'A',friendly_name:'Short'});
      const C={nolabel:{entity:'sensor.is_nolabel',label:'',icon:'info'},v12:{entity:'sensor.is_12v',label:'12V battery',icon:'battery12'},tyre:{entity:'sensor.is_tyre',label:'Tyre FL',icon:'tire'},long:{entity:'sensor.is_long',label:'Home energy meter with a very long sensor name',icon:'bolt'},gone:{entity:'sensor.is_gone',label:'Unavailable sensor',icon:'info'},text:{entity:'sensor.is_text',label:'Climate status',icon:'snow'},long2:{entity:'sensor.is_tyre',label:'Front left tyre pressure sensor of the vehicle',icon:'tire'},long3:{entity:'sensor.is_12v',label:'Auxiliary twelve volt battery voltage reading',icon:'battery12',tap_action:{action:'more-info'},hold_action:{action:'more-info'}}};
      window.views.is={car_color:'black',hero_style:'carview',info:o.items,info_custom:o.custom.map(k=>C[k]),info_order:['odometer','outside_temp','inside_temp','humidity','fuel_level','fuel_volume','power_status','charge_status','charge_plan','charger_limit','next_service'],...(o.pad?{card_padding:o.pad}:{})};
      const wrap=document.createElement('div');wrap.id='isWrap';wrap.style.cssText='width:'+o.width+'px;margin:0 auto';document.body.prepend(wrap);
      const c=document.createElement('deepal-companion-card');c.id='isCard';c.setConfig({type:'custom:deepal-companion-card',vehicle_id:'car',view_id:'is'});wrap.append(c);c.hass=window.testHass;
      for(let i=0;i<80&&!c._built;i++)await new Promise(r=>setTimeout(r,50));
      if(o.width>480){const s=document.createElement('style');s.textContent=':host{max-width:none!important}ha-card,.card{max-width:none!important}';c.shadowRoot.append(s);}
      await new Promise(r=>setTimeout(r,500));return !!c._built;
    },o);
  };
  const q=(fn,a)=>page.evaluate(fn,a);
  const geo=()=>q(()=>{const c=document.getElementById('isCard'),r=c.shadowRoot,t=r.querySelector('#itrack'),tiles=[...t.children],tr=t.getBoundingClientRect();
    const inView=tiles.filter(x=>{const b=x.getBoundingClientRect();return b.left>=tr.left-1&&b.right<=tr.right+1}).length;
    const cue=side=>parseFloat(getComputedStyle(r.querySelector('#info'),side).opacity)>0.05;
    return {count:tiles.length,inView,scrollable:t.scrollWidth>t.clientWidth+2,left:t.scrollLeft,max:t.scrollWidth-t.clientWidth,marked:t.hasAttribute('data-scroll'),l:t.hasAttribute('data-l'),r:t.hasAttribute('data-r'),cueL:cue('::before'),cueR:cue('::after'),dots:!!r.querySelector('#idots'),fills:Math.abs(tiles[tiles.length-1].getBoundingClientRect().right-tr.right)<=2,
      /* the next item shows at the right edge: its icon or its words are cut there, not only the space after them */
      peek:tiles.some(x=>{const i=x.querySelector('.i,ha-icon').getBoundingClientRect(),w=Math.max(...[...x.querySelectorAll('.v,.l>span')].map(e=>{const g=document.createRange();g.selectNodeContents(e);return Math.min(g.getBoundingClientRect().right,x.querySelector(':scope>div').getBoundingClientRect().right)}));return i.left<tr.right-12&&w>tr.right}),
      oneLine:tiles.every(x=>Math.abs(x.getBoundingClientRect().top-tiles[0].getBoundingClientRect().top)<1),framed:tiles.every(x=>{const c=getComputedStyle(x.querySelector('.i,ha-icon'));return parseFloat(c.paddingLeft)>=6&&c.backgroundColor!=='rgba(0, 0, 0, 0)'}),h:Math.round(r.querySelector('#info').getBoundingClientRect().height),labels:tiles.map(x=>x.querySelector('.l').textContent),
      overflow:tiles.some(x=>{const b=x.getBoundingClientRect();return [...x.querySelectorAll('.v,.l')].some(e=>{const eb=e.getBoundingClientRect();return eb.right>b.right+1||eb.left<b.left-1})}),
      overlap:tiles.slice(1).some((x,i)=>x.getBoundingClientRect().left<tiles[i].getBoundingClientRect().right-1)}});
  try{
    /* 1. every width: all items on one line; when they do not fit, the next one shows at the edge and that side fades; no dots */
    const full=['odometer','humidity','outside_temp','inside_temp','power_status'],custom=['v12','tyre'];
    for(const [w,fits] of [[320,false],[360,false],[375,false],[390,false],[412,false],[430,false],[480,false],[1280,true]]){
      await build({width:w,items:full,custom});const g=await geo();widthsRun.push([w,g.inView,g.marked]);
      assert.equal(g.count,7,w+': all configured items are rendered');
      assert.equal(g.scrollable,!fits,w+': '+(fits?'a wide card shows all seven':'seven items scroll')+' '+JSON.stringify(g));assert(g.oneLine&&g.framed,w+': one row, every icon in its frame');assert.equal(g.dots,false,w+': no dots');
      assert.equal(g.overflow,false,w+': values and labels stay inside their item');assert.equal(g.overlap,false,w+': items do not overlap');
      if(!fits){assert(g.inView>=1&&g.peek,w+': at least one whole item, and the next one shows at the edge '+JSON.stringify(g));assert(g.marked&&g.r&&!g.l,w+': only the side with more fades');assert(g.cueR&&!g.cueL,w+': the caret shows on the side with more figures');}else{assert(g.fills&&!g.marked&&!g.r&&!g.l,w+': the items fill the strip and nothing fades');assert(!g.cueL&&!g.cueR,w+': no caret when all figures fit');}
      assert(g.h>=56&&g.h<=80,w+': the two-row strip stays compact ('+g.h+' px)');
    }
    /* 2. one, two, three, six items; a long list */
    for(const [items,custom2] of [[['odometer'],[]],[['odometer','humidity'],[]],[['odometer','humidity','outside_temp'],[]],[full,['v12']],[full,['v12','tyre','long','gone','text']]]){
      await build({width:390,items,custom:custom2});const g=await geo();const total=items.length+custom2.length;
      assert.equal(g.count,total,'configured item count '+total);assert.equal(g.scrollable,total>3,'one to three short items fit without scrolling ('+total+') '+JSON.stringify(g));
      assert.deepEqual([g.marked,g.r],[total>3,total>3],'the edge fades only when there is more ('+total+')');assert.deepEqual([g.cueR,g.cueL],[total>3,false],'the caret shows only on the side with more ('+total+')');if(total>3)assert(g.peek,'the next item shows at the edge ('+total+')');else assert(g.fills&&g.inView===total,'all of them are whole and fill the strip ('+total+')');
    }
    /* 3. order: the configured order, custom items last */
    await build({width:390,items:['humidity','odometer','outside_temp'],custom:['tyre','v12']});
    assert.deepEqual((await geo()).labels,['Odometer','Outside','Humidity','Tyre FL','12V battery'],'built-in items follow info_order, custom items follow in their order');

    /* 4. one 8-item strip for the interaction checks */
    const IDS=['odometer','humidity','outside_temp','inside_temp','power_status'],CUS=['v12','tyre','long','gone','text'];
    await build({width:390,items:IDS,custom:CUS});
    const viewsBefore=await q(()=>JSON.stringify(window.views.is));
    await q(()=>{const c=document.getElementById('isCard');window.__taps=[];window.__holds=[];c._tap=t=>window.__taps.push(t.dataset.ent||t.className);c._hold=t=>window.__holds.push(t.dataset.ent||t.className);window.__soon=0;const s=c._scSoon.bind(c);c._scSoon=()=>{window.__soon++;return s();};});
    const box=()=>q(()=>{const b=document.getElementById('isCard').shadowRoot.querySelector('#itrack').getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};});
    const tileBox=i=>q(i=>{const b=document.getElementById('isCard').shadowRoot.querySelector('#itrack').children[i].getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};},i);
    let g=await geo();assert(g.scrollable&&g.r&&!g.l,'ten items scroll');
    /* normal tap: one action, the intended entity */
    const t0=await tileBox(0);await page.mouse.click(t0.x+t0.w/2,t0.y+t0.h/2);await page.waitForTimeout(80);
    assert.deepEqual(await q(()=>window.__taps),['sensor.s05_total_odometer'],'a tap runs the item action once');
    /* mouse drag: scrolls, no action */
    await q(()=>{window.__taps.length=0;});let b=await box();
    await page.mouse.move(b.x+b.w-40,b.y+b.h/2);await page.mouse.down();await page.mouse.move(b.x+b.w-140,b.y+b.h/2,{steps:6});
    assert.equal(await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').hasAttribute('data-dragging')),true,'dragging is marked while the mouse is down');
    await page.mouse.up();await page.waitForTimeout(450);g=await geo();
    assert(g.left>20,'a mouse drag scrolls the strip ('+g.left+')');assert.deepEqual(await q(()=>window.__taps),[],'a drag runs no action');
    assert.equal(await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').hasAttribute('data-dragging')),false,'the drag state is released');
    assert.equal(await q(()=>getSelection().toString()),'','a drag selects no text');
    /* and the very next normal tap works again */
    await page.waitForTimeout(120);const t1=await tileBox(3);await page.mouse.click(t1.x+Math.min(t1.w,60)/2+10,t1.y+t1.h/2);await page.waitForTimeout(80);
    assert.equal((await q(()=>window.__taps)).length,1,'a tap after a drag still works');
    /* the fade follows the position: right at the start, both in the middle, left at the end */
    await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack');t.scrollTo({left:t.scrollWidth});});await page.waitForTimeout(400);g=await geo();
    assert.deepEqual([g.l,g.r,g.fills],[true,false,true],'at the end only the left side fades and the last item is whole');assert.deepEqual([g.cueL,g.cueR],[true,false],'at the end the caret points left only');
    await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack');t.scrollTo({left:0});});await page.waitForTimeout(400);g=await geo();assert.deepEqual([g.l,g.r],[false,true],'at the start only the right side fades');assert.deepEqual([g.cueL,g.cueR],[false,true],'at the start the caret points right only');
    /* in the middle both sides fade */
    await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack');t.scrollTo({left:t.children[2].offsetLeft-t.children[0].offsetLeft});});await page.waitForTimeout(700);g=await geo();assert.deepEqual([g.l,g.r],[true,true],'in the middle both sides fade');assert.deepEqual([g.cueL,g.cueR],[true,true],'in the middle both carets show');
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:0}));await page.waitForTimeout(300);
    /* horizontal trackpad */
    b=await box();await page.mouse.move(b.x+b.w/2,b.y+b.h/2);await page.mouse.wheel(160,0);await page.waitForTimeout(500);g=await geo();assert(g.left>20,'horizontal trackpad scrolling moves the strip');
    /* vertical scrolling of the page stays available over the strip */
    await page.setViewportSize({width:440,height:420});await q(()=>{document.documentElement.style.overflow='auto';document.body.style.overflow='auto';document.body.style.height='auto';document.getElementById('isWrap').style.paddingBottom='1600px';});await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#info').scrollIntoView({block:'center'}));
    const y0=await q(()=>scrollY);b=await box();await page.mouse.move(b.x+b.w/2,b.y+b.h/2);await page.mouse.wheel(0,120);await page.waitForTimeout(300);
    assert(await q(()=>scrollY)>y0,'the page still scrolls vertically over the strip');
    await q(()=>{document.documentElement.style.overflow='';document.body.style.overflow='';document.body.style.height='';document.getElementById('isWrap').style.paddingBottom='';window.scrollTo(0,0);});await page.setViewportSize({width:440,height:900});
    /* touch: a native one-finger horizontal swipe (Chromium touch input) */
    try{
      const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:0}));b=await box();
      const x0=Math.round(b.x+b.w-30),y0=Math.round(b.y+b.h/2),touch=(type,x)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y0,id:1}]});
      await touch('touchStart',x0);for(let k=1;k<=10;k++){await touch('touchMove',x0-k*16);await page.waitForTimeout(16);}await touch('touchEnd',x0-160);await page.waitForTimeout(600);g=await geo();
      assert(g.left>20,'a one-finger swipe scrolls the strip ('+g.left+')');assert.deepEqual(await q(()=>window.__taps).then(a=>a.length),1,'a swipe runs no action');
      await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    }catch(e){if(/swipe|strip|action/.test(e.message))throw e;console.log('NOTE: touch gesture synthesis unavailable here: '+e.message.slice(0,80));}
    /* long press: the hold action, no tap */
    await q(()=>{window.__taps.length=0;window.__holds.length=0;document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:0});});await page.waitForTimeout(300);
    const t2=await tileBox(0);await page.mouse.move(t2.x+t2.w/2,t2.y+t2.h/2);await page.mouse.down();await page.waitForTimeout(700);await page.mouse.up();await page.waitForTimeout(100);
    assert.deepEqual(await q(()=>window.__holds),['sensor.s05_total_odometer'],'a long press runs the hold action once');assert.deepEqual(await q(()=>window.__taps),[],'and no tap');
    /* keyboard */
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').children[0].focus());await page.keyboard.press('ArrowRight');
    assert.equal(await q(()=>{const r=document.getElementById('isCard').shadowRoot;return [...r.querySelector('#itrack').children].indexOf(r.activeElement)}),1,'ArrowRight moves to the next item');
    for(let i=0;i<8;i++)await page.keyboard.press('ArrowRight');await page.waitForTimeout(500);g=await geo();
    assert(g.left>0&&g.inView>=1,'keyboard focus scrolls the last items into view');
    /* unavailable stays distinguishable, never zero; custom labels keep their full text */
    const na=await q(()=>{const t=[...document.getElementById('isCard').shadowRoot.querySelector('#itrack').children].find(x=>x.dataset.ent==='sensor.is_gone');return {v:t.querySelector('.v').textContent,na:t.querySelector('.v').hasAttribute('data-na')}});
    assert.deepEqual(na,{v:'--',na:true},'an unavailable value shows -- and is marked, never 0');
    assert.equal(await q(()=>[...document.getElementById('isCard').shadowRoot.querySelectorAll('#itrack .l')].find(e=>e.textContent.startsWith('Home energy')).title),'Home energy meter with a very long sensor name','a long label keeps its full text in the title');
    assert.equal(await q(()=>[...document.getElementById('isCard').shadowRoot.querySelectorAll('#itrack .tile')].map(t=>t.querySelector('.v').textContent).join('|')),'3,396 km|12 °C|21.5 °C|68 %|Off|12.8 V|2.8 bar|123,456.8 kWh|--|Preconditioning scheduled','values keep their existing wording and precision');
    /* dividers: thin, inset, none before the first item */
    const dv=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack').children;const a=getComputedStyle(t[0],'::before'),c=getComputedStyle(t[1],'::before');return {first:a.content,second:c.content,w:c.width,left:c.left}});
    assert.equal(dv.first,'none','no divider before the first item');assert.equal(dv.second,'""');assert.equal(dv.w,'1px');assert.equal(dv.left,'0px');
    /* a live update keeps the scroll position; a re-render adds no listeners */
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:9999}));await page.waitForTimeout(400);const before=(await geo()).left;
    await q(()=>{const s=window.testHass.states['sensor.s05_total_odometer'];window.testHass.states['sensor.s05_total_odometer']={...s,state:'3401'};const c=document.getElementById('isCard');c.hass={...window.testHass};});await page.waitForTimeout(700);
    assert.equal((await geo()).left,before,'a live sensor update keeps the scroll position');
    assert.equal(await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').children[0].querySelector('.v').textContent),'3,401 km','and shows the new value');
    await q(()=>{window.__soon=0;const c=document.getElementById('isCard');for(let i=0;i<5;i++)c._force();});await page.waitForTimeout(500);
    await q(()=>{window.__soon=0;document.getElementById('isCard').shadowRoot.querySelector('#itrack').dispatchEvent(new Event('scroll'));});await page.waitForTimeout(100);
    assert.equal(await q(()=>window.__soon),1,'five re-renders leave one scroll listener');
    /* nothing else moved: configuration untouched, no command sent, the command carousel and charts are not involved */
    assert.equal(await q(()=>JSON.stringify(window.views.is)),viewsBefore,'the saved configuration is unchanged');
    assert.equal(await q(()=>window.serviceCalls.length),saved.serviceCalls,'no service call was made');
    assert.equal(await q(()=>!!document.getElementById('isCard').shadowRoot.querySelector('#itrack').closest('.dc-chart-zoom-host,.actions')),false,'the strip is separate from the charts and the command carousel');
    /* label marquee: only an overflowing label moves; icon, value and unit stay; reduced motion keeps the ellipsis */
    await page.emulateMedia({reducedMotion:'no-preference'});await build({width:390,items:['odometer','humidity','outside_temp'],custom:['long','v12']});
    const mqInfo=()=>q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack');return {moving:[...t.querySelectorAll('.l[data-mq]')].map(e=>e.textContent),anims:t.getAnimations({subtree:true}).map(a=>a.playState),h:Math.round(document.getElementById('isCard').shadowRoot.querySelector('#info').getBoundingClientRect().height),lines:[...t.querySelectorAll('.l')].every(e=>Math.round(e.getBoundingClientRect().height)===16)}});
    let mi=await mqInfo();assert.deepEqual(mi.moving,['Home energy meter with a very long sensor name'],'only the long label is marked; short labels are static');assert.deepEqual(mi.anims,['paused'],'it waits while its item is outside the visible columns');assert(mi.lines&&mi.h<=80,'labels stay on one line and the strip does not grow ('+mi.h+')');
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:9999}));await page.waitForTimeout(700);mi=await mqInfo();assert.deepEqual(mi.anims,['running'],'it runs once its item is visible');
    const kf=await q(()=>{const a=document.getElementById('isCard').shadowRoot.querySelector('#itrack').getAnimations({subtree:true})[0],f=a.effect.getKeyframes(),d=a.effect.getTiming().duration,m=Math.abs(parseFloat(/-?[\d.]+/.exec(f[2].transform)[0]));return {d,o:f.map(x=>x.offset),dist:m}});
    const pxs=kf.dist/(kf.d*(kf.o[2]-kf.o[1])/1000),pause1=kf.d*kf.o[1],pause2=kf.d*(kf.o[3]-kf.o[2]);
    assert(pxs>=20&&pxs<=25,'about 22 px/s ('+pxs.toFixed(1)+')');assert(Math.abs(pause1-2000)<5&&Math.abs(pause2-2000)<5,'2 s pause at both ends');
    const sample=()=>q(()=>{const r=document.getElementById('isCard').shadowRoot,t=[...r.querySelector('#itrack').children].find(x=>x.querySelector('.l[data-mq]')),b=e=>{const x=e.getBoundingClientRect();return [Math.round(x.x),Math.round(x.y),Math.round(x.width)]};return {icon:b(t.querySelector('.i')),v:b(t.querySelector('.v')),label:t.querySelector('.l span').getBoundingClientRect().x}});
    const s1=await sample();await page.waitForTimeout(3300);const s2=await sample();
    assert.deepEqual([s2.icon,s2.v],[s1.icon,s1.v],'icon, value and unit stay where they are');assert(Math.abs(s2.label-s1.label)>3,'the label moved ('+s1.label+' to '+s2.label+')');
    /* a hidden card pauses it */
    await q(()=>{document.getElementById('isWrap').style.display='none';});await page.waitForTimeout(400);assert.deepEqual((await mqInfo()).anims,['paused'],'a hidden card pauses the marquee');await q(()=>{document.getElementById('isWrap').style.display='';});await page.waitForTimeout(400);
    /* resize and a changed sensor name recompute the overflow */
    await build({width:390,items:['odometer'],custom:['nolabel']});assert.deepEqual((await mqInfo()).moving,[],'a short sensor name is static');
    await q(()=>{window.testHass.states['sensor.is_nolabel']={...window.testHass.states['sensor.is_nolabel'],state:'6',attributes:{unit_of_measurement:'A',friendly_name:'Wallbox garage left charging current limit'}};document.getElementById('isCard').hass={...window.testHass};});await page.waitForTimeout(800);
    assert.deepEqual((await mqInfo()).moving,['Wallbox garage left charging current limit'],'a renamed sensor starts moving');
    /* more items appear on a live card: the columns get narrower and the long label is measured at its final width */
    await build({width:390,items:['odometer'],custom:[]});await q(()=>{const c=document.getElementById('isCard');c._c.info_custom=[{entity:'sensor.is_long',label:'Home energy meter with a very long sensor name',icon:'bolt'},{entity:'sensor.is_12v',label:'12V battery',icon:'battery12'},{entity:'sensor.is_tyre',label:'Tyre FL',icon:'tire'}];c._force();});await page.waitForTimeout(600);
    g=await geo();assert(g.count===4&&g.marked&&g.peek,'the strip starts to scroll when more items appear');assert.deepEqual((await mqInfo()).moving,['Home energy meter with a very long sensor name'],'a long label that appears with more items moves');
    /* the card leaves the page and returns (edit mode, view switch): the strip watches its width again and long labels move again */
    await build({width:390,items:['odometer','humidity','outside_temp'],custom:['long','v12']});assert.equal((await mqInfo()).anims.length,1);
    await q(async()=>{const c=document.getElementById('isCard'),p=c.parentNode;c.remove();await new Promise(r=>setTimeout(r,60));p.append(c);});await page.waitForTimeout(1000);
    assert.equal((await mqInfo()).anims.length,1,'after a reconnect the long label moves again');assert((await geo()).peek);
    await q(()=>{document.getElementById('isWrap').style.width='300px';});await page.waitForTimeout(500);g=await geo();assert(g.marked&&g.r&&g.peek,'after a reconnect a narrower strip still lets the next item show '+JSON.stringify(g));
    /* the strip keeps its place: at its end while values get longer and shorter, after the card left the page, and in a new card that the dashboard puts in its place */
    await build({width:390,items:IDS,custom:CUS});const toEnd=(left)=>q(left=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left,behavior:'instant'}),left);
    await toEnd(99999);await page.waitForTimeout(300);
    for(const v of [123456,7,123456]){await q(v=>{const s=window.testHass.states;for(const id of ['sensor.is_12v','sensor.is_tyre'])s[id]={...s[id],state:String(v)};document.getElementById('isCard').hass={...window.testHass};},v);await page.waitForTimeout(250);g=await geo();assert(g.max>20&&g.left>=g.max-2,'at its end the strip stays there with the value '+v+' '+JSON.stringify([g.left,g.max]));}
    await q(async()=>{const c=document.getElementById('isCard'),p=c.parentNode;c.remove();await new Promise(r=>setTimeout(r,60));p.append(c);});await page.waitForTimeout(500);g=await geo();
    assert(g.left>=g.max-2,'a card that returns to the page keeps the end of its strip '+JSON.stringify([g.left,g.max]));
    const swap=()=>q(async()=>{const c=document.getElementById('isCard'),n=document.createElement('deepal-companion-card');n.id='isCard';n.setConfig({type:'custom:deepal-companion-card',vehicle_id:'car',view_id:'is'});c.replaceWith(n);n.hass=window.testHass;for(let i=0;i<80&&!n._built;i++)await new Promise(r=>setTimeout(r,50));await new Promise(r=>setTimeout(r,400));});
    await swap();g=await geo();assert(g.left>=g.max-2,'a new card in its place starts where the strip was '+JSON.stringify([g.left,g.max]));
    await toEnd(150);await page.waitForTimeout(300);const mid=(await geo()).left;await swap();g=await geo();assert(mid>20&&Math.abs(g.left-mid)<=2,'also in the middle '+JSON.stringify([g.left,mid]));
    await toEnd(0);await page.waitForTimeout(300);await swap();assert.equal((await geo()).left,0,'and at the start when the user went back there');
    /* reduced motion: ellipsis and the full label, no animation */
    await page.emulateMedia({reducedMotion:'reduce'});await build({width:390,items:['odometer','humidity','outside_temp'],custom:['long']});
    const rm=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),l=[...t.querySelectorAll('.l')].find(e=>e.textContent.startsWith('Home energy'));return {n:t.getAnimations({subtree:true}).length,mq:l.hasAttribute('data-mq'),clipped:l.scrollWidth>l.clientWidth,title:l.title,ell:getComputedStyle(l).textOverflow}});
    assert.deepEqual(rm,{n:0,mq:false,clipped:true,title:'Home energy meter with a very long sensor name',ell:'ellipsis'},'reduced motion: static ellipsis with the full name in the title');
    await page.emulateMedia({reducedMotion:'no-preference'});
    /* the four other languages: single line, no growth, movement only where the label is wider than its line */
    for(const lang of ['de','el','es','it']){
      await page.addScriptTag({url:'/deepal_companion/frontend/lang/'+lang+'.js'});await q(l=>{window.testHass.locale.language=l;window.testHass.language=l;},lang);
      await build({width:390,items:['odometer','humidity','outside_temp','inside_temp','power_status','charge_plan'],custom:['v12','long']});await page.waitForTimeout(500);
      const lr=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),ls=[...t.querySelectorAll('.l')];return {h:Math.round(document.getElementById('isCard').shadowRoot.querySelector('#info').getBoundingClientRect().height),one:ls.every(e=>Math.round(e.getBoundingClientRect().height)===16),match:ls.every(e=>e.hasAttribute('data-mq')===(e.firstElementChild.offsetWidth>e.clientWidth+1)),titles:ls.every(e=>e.title===e.textContent)}});
      assert(lr.h<=80&&lr.one&&lr.match&&lr.titles,lang+': one line, height kept, marquee only on overflow, full title '+JSON.stringify(lr));
    }
    await q(()=>{window.testHass.locale.language='en';window.testHass.language='en';});
    /* live updates: the same label keeps its running animation (same Animation object, time keeps counting), only the value changes */
    await build({width:390,items:['odometer','humidity','outside_temp'],custom:['long','v12']});
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:9999}));await page.waitForTimeout(800);
    const live0=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),a=t.getAnimations({subtree:true})[0];window.__anim=a;window.__lbl=a.effect.target.parentElement;return {state:a.playState,time:a.currentTime}});
    assert.equal(live0.state,'running');
    await q(()=>{const st=window.testHass.states,now=new Date().toISOString();st['sensor.s05_total_odometer']={...st['sensor.s05_total_odometer'],state:'3500'};st['sensor.is_long']={...st['sensor.is_long'],state:'200000',last_updated:now};st['sensor.s05_cabin_humidity']={...st['sensor.s05_cabin_humidity'],state:'70'};document.getElementById('isCard').hass={...window.testHass};});await page.waitForTimeout(900);
    const live1=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),a=t.getAnimations({subtree:true})[0],lt=[...t.children].find(x=>x.querySelector('.l[data-mq]'));return {same:a===window.__anim,sameLabel:lt.querySelector('.l')===window.__lbl,time:a.currentTime,state:a.playState,n:t.getAnimations({subtree:true}).length,val:lt.querySelector('.v').textContent,odo:t.children[0].querySelector('.v').textContent,hum:t.children[2].querySelector('.v').textContent}});
    assert(live1.same&&live1.sameLabel,'a live value update keeps the running label animation (not restarted)');assert(live1.time>live0.time,'its clock keeps counting ('+live0.time+' -> '+live1.time+')');assert.equal(live1.n,1,'still one animation');
    assert.deepEqual([live1.odo,live1.hum,live1.val],['3,500 km','70 %','200,000 kWh'],'the new values are shown '+JSON.stringify([live1.odo,live1.hum,live1.val]));
    /* several long labels together: each moves only inside its own line, same speed, nothing else shifts, the strip keeps its height */
    await build({width:390,items:['odometer'],custom:['long','long2','long3']});await page.waitForTimeout(400);
    const multi=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),ls=[...t.querySelectorAll('.l[data-mq]')];return {n:ls.length,speeds:t.getAnimations({subtree:true}).map(a=>{const f=a.effect.getKeyframes(),d=a.effect.getTiming().duration,o=a.effect.getComputedTiming?0:0,dist=Math.abs(parseFloat(/-?[\d.]+/.exec(f[2].transform)[0]));return Math.round(dist/((d*(f[2].computedOffset-f[1].computedOffset))/1000))}),h:Math.round(document.getElementById('isCard').shadowRoot.querySelector('#info').getBoundingClientRect().height)}});
    assert.equal(multi.n,3,'three long labels are marked');assert(multi.speeds.every(v=>v>=20&&v<=25),'all move at the same calm speed '+multi.speeds);assert(multi.h>=56&&multi.h<=80,'height kept with several moving labels');
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:9999}));await page.waitForTimeout(3600);
    const mv=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),b=e=>e.getBoundingClientRect();return [...t.querySelectorAll('.l[data-mq]')].map(l=>{const sp=l.firstElementChild;return {inside:b(sp).left<=b(l).right&&b(sp).right>=b(l).left,top:Math.round(b(sp).top-b(l).top),h:Math.round(b(l).height)}})});
    assert(mv.every(x=>x.inside&&Math.abs(x.top)<=2&&x.h===16),'moving labels stay on their own single line');
    /* the strip scrolls independently of the label animation: scrolling never cancels or restarts it, and the animation never scrolls the strip */
    await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack');window.__anims=t.getAnimations({subtree:true});window.__sl=t.scrollLeft;});
    await page.waitForTimeout(2600);assert.equal(await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollLeft),await q(()=>window.__sl),'a running label does not scroll the strip');
    for(const left of [0,9999,0]){await q(l=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:l,behavior:'instant'}),left);await page.waitForTimeout(350);}
    assert.equal(await q(()=>{const a=document.getElementById('isCard').shadowRoot.querySelector('#itrack').getAnimations({subtree:true});return a.length===window.__anims.length&&a.every((x,i)=>x===window.__anims[i])}),true,'scrolling the strip keeps the same animations');
    /* hidden or off-screen labels use no animation time: a card scrolled out of view and a collapsed card both pause */
    await q(()=>document.getElementById('isCard').shadowRoot.querySelector('#itrack').scrollTo({left:9999,behavior:'instant'}));await page.waitForTimeout(500);
    assert((await mqInfo()).anims.includes('running'),'visible labels run');
    await q(()=>{document.getElementById('isWrap').style.marginTop='4000px';});await page.waitForTimeout(500);assert((await mqInfo()).anims.every(x=>x==='paused'),'a card far below the viewport pauses all label animation');
    await q(()=>{document.getElementById('isWrap').style.marginTop='';});await page.waitForTimeout(500);assert((await mqInfo()).anims.includes('running'),'and resumes when it is visible again');
    /* custom actions on an animated label stay the same: tap and long press run the configured action for that entity once */
    await q(()=>{const c=document.getElementById('isCard');window.__taps=[];window.__holds=[];c._tap=t=>window.__taps.push(t.dataset.ent+'|'+(t.dataset.tap||''));c._hold=t=>window.__holds.push(t.dataset.ent+'|'+(t.dataset.hold||''));});
    const lt=await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),x=[...t.children].find(e=>e.dataset.tap),b=x.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}});
    await page.mouse.click(lt.x,lt.y);await page.waitForTimeout(100);assert.deepEqual(await q(()=>window.__taps),['sensor.is_12v|{"action":"more-info"}'],'tap on an animated custom tile runs its tap action once');
    await q(()=>{window.__taps.length=0;});await page.mouse.move(lt.x,lt.y);await page.mouse.down();await page.waitForTimeout(700);await page.mouse.up();await page.waitForTimeout(100);
    assert.deepEqual(await q(()=>window.__holds),['sensor.is_12v|{"action":"more-info"}'],'long press runs its hold action once');assert.deepEqual(await q(()=>window.__taps),[],'and no tap');
    /* every configured item stays reachable: shown, focusable, with its label and value, and scrollable into view */
    await build({width:390,items:IDS,custom:CUS});
    const reach=await q(async()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),out=[];for(const x of [...t.children]){x.scrollIntoView({inline:'center',block:'nearest',behavior:'instant'});await new Promise(r=>setTimeout(r,30));const a=x.getBoundingClientRect(),b=t.getBoundingClientRect();out.push({ok:a.left>=b.left-2&&a.right<=b.right+2,role:x.getAttribute('role'),tab:x.tabIndex,l:!!x.querySelector('.l').textContent,v:!!x.querySelector('.v').textContent})}t.scrollTo({left:0,behavior:'instant'});return out});
    assert.equal(reach.length,10);assert(reach.every(x=>x.ok&&x.role==='button'&&x.tab===0&&x.l&&x.v),'all ten items can be reached, focused and read: '+JSON.stringify(reach.filter(x=>!(x.ok&&x.role==='button'&&x.tab===0&&x.l&&x.v))));
    /* opening an item and closing it: a sensor without a reading still opens our window, the strip stays where it was, the focus returns to the same item */
    await build({width:390,items:IDS,custom:['v12','tyre']});
    await q(()=>{const s=window.testHass.states;s['sensor.s05_cabin_humidity']={...s['sensor.s05_cabin_humidity'],state:'unknown'};const c=document.getElementById('isCard');c.hass={...window.testHass};window.__more=[];c.addEventListener('hass-more-info',e=>window.__more.push(e.detail.entityId));});await page.waitForTimeout(300);
    await q(()=>{const t=document.getElementById('isCard').shadowRoot.querySelector('#itrack'),x=[...t.children].find(e=>e.dataset.ent==='sensor.s05_cabin_humidity');t.scrollTo({left:x.offsetLeft-t.children[0].offsetLeft,behavior:'instant'});});await page.waitForTimeout(400);
    const kept=(await geo()).left,hi=await q(()=>[...document.getElementById('isCard').shadowRoot.querySelector('#itrack').children].findIndex(e=>e.dataset.ent==='sensor.s05_cabin_humidity')),hb=await tileBox(hi);assert(kept>24,'the strip is scrolled ('+kept+')');
    await page.mouse.click(hb.x+30,hb.y+hb.h/2);await page.waitForTimeout(700);
    assert.deepEqual(await q(()=>[document.getElementById('isCard')._stSheet,window.__more]),['sensor.s05_cabin_humidity',[]],'an unknown humidity opens our window, not the Home Assistant one');
    await q(()=>{const c=document.getElementById('isCard');c._closeTop();c.shadowRoot.querySelector('#itrack').scrollLeft=0;});await page.waitForTimeout(900); /* the jump to the start of an iPhone */
    assert(Math.abs((await geo()).left-kept)<=2,'the strip stays where it was after the window closes');
    assert.equal(await q(()=>document.getElementById('isCard').shadowRoot.activeElement?.dataset.ent),'sensor.s05_cabin_humidity','the focus returns to the item that was opened');
    const wb=await box();await page.mouse.move(wb.x+wb.w/2,wb.y+wb.h/2);await page.mouse.wheel(-900,0);await page.waitForTimeout(600);assert((await geo()).left<=2,'the user can still scroll back to the start');
    /* theme: dark and light, card margins */
    for(const pad of ['none','half','normal']){await build({width:390,items:IDS,custom:CUS,pad});const gg=await geo();assert.equal(gg.overflow,false,'margin '+pad+': no clipping');
      const edge=await q(()=>{const r=document.getElementById('isCard').shadowRoot,a=r.querySelector('#info').getBoundingClientRect(),s=r.querySelector('#stats').getBoundingClientRect();return Math.abs(a.left-s.left)<1&&Math.abs(a.right-s.right)<1});assert(edge,'margin '+pad+': the strip lines up with Temperature and Energy');}
    for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await build({width:390,items:IDS,custom:CUS});
      const c=await q(()=>{const r=document.getElementById('isCard').shadowRoot,t=r.querySelector('#itrack').children[0],cs=getComputedStyle(t.querySelector('.v'));return {fg:cs.color,bg:getComputedStyle(r.querySelector('#info')).backgroundColor}});assert(c.fg&&c.bg&&c.fg!==c.bg,scheme+': value and surface differ');}
    await page.emulateMedia({colorScheme:'dark'});
    /* Appearance Studio: the preview is the same card element and component, with the same strip */
    await page.setViewportSize({width:1440,height:1050});await panelShow(true);await require('./cc_nav.cjs').studio(page);await page.waitForTimeout(1500);
    const st=await q(()=>{const p=document.querySelector('deepal-companion-panel').preview,r=p.shadowRoot,t=r.querySelector('#itrack');return {tag:p.localName,own:!!t,dots:!!r.querySelector('#idots'),tight:t.hasAttribute('data-tight'),rows:[...t.children].every(x=>x.querySelector('.v')&&x.querySelector('.l')),n:t.children.length,h:Math.round(r.querySelector('#info').getBoundingClientRect().height),legacy:!!r.querySelector('.info .tile')&&!t.contains(r.querySelector('.info .tile'))}});
    assert.equal(st.tag,'deepal-companion-card','the Studio preview is the real card');assert(st.own&&!st.dots&&st.rows&&st.n>0&&!st.legacy,'with the same strip markup');assert(st.h>=56&&st.h<=80,'and the same compact height ('+st.h+')');
  }finally{
    await panelShow(true);
    await page.evaluate(s=>{document.getElementById('isWrap')?.remove();delete window.views.is;for(const k of Object.keys(window.testHass.states))if(!(k in s.states))delete window.testHass.states[k];Object.assign(window.testHass.states,s.states);},saved);
    await page.setViewportSize({width:1440,height:1050});
  }
  console.log('PASS: information strip — one surface, whole items per view '+widthsRun.map(x=>x[0]+'px:'+x[1]+(x[2]?'+next':'')).join(' ')+', drag/tap/hold/keyboard/trackpad, edge fades, dividers, live updates.');
};
