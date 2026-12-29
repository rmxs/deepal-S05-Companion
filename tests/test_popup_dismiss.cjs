const assert=require('assert');
/* UI-01: the × button, Cancel and swipe-down all close a popup; a slightly drifting tap on × still closes it; closing a confirmation never runs it. Mouse events only (Chromium): not an iOS Safari check. */
module.exports=async page=>{
 const open=async()=>{await page.evaluate(async()=>{const c=document.getElementById('mobile');c._closeSheet();c._diagSheet=true;c._force();await new Promise(r=>setTimeout(r,450));});await page.waitForFunction(()=>{const b=document.getElementById('mobile')._el.box.querySelector('.hd [data-close]');return b&&b.getBoundingClientRect().width>0;});};
 const isOpen=()=>page.evaluate(()=>{const c=document.getElementById('mobile');return !!c._diagSheet&&c._el.sheet.classList.contains('show');});
 const xpos=async()=>{const b=await page.evaluate(()=>{const r=document.getElementById('mobile')._el.box.querySelector('.hd [data-close]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});return b;};
 const closed=async why=>{await page.waitForFunction(()=>{const c=document.getElementById('mobile');return !c._diagSheet;},null,{timeout:5000}).catch(()=>assert.fail(why+': the window did not close'));
  /* and it leaves the screen too, not only the card's own note of it */
  await page.waitForFunction(()=>!document.getElementById('mobile')._el.sheet.classList.contains('show'),null,{timeout:5000}).catch(()=>assert.fail(why+': the window is still shown'));};
 /* a pause for a window to come or go, and on a busy computer until it has: a press at a place measured while it moves would miss */
 const pause=async ms=>{await page.waitForTimeout(ms);await page.waitForFunction(()=>!document.getElementById('mobile')?._el.sheet.hasAttribute('data-moving'));};
 const shownBefore=await page.evaluate(()=>{const e=document.getElementById('cards'),d=e.style.display;e.style.display='grid';return d;});
 try{
  /* the location window shares its box with the others: opened again after another window it shows the location, not what was there before, and × closes it */
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{const c=document.getElementById('mobile'),t='device_tracker.s05_location';window.__cfg=c._c;window.testHass.states[t]={entity_id:t,state:'unknown',attributes:{},last_updated:new Date().toISOString()};c._c={...c._c,location_on:true,location_mode:'hero',location_hide:false,location_entity:t};c._force();});
  const place=async why=>{await page.evaluate(()=>document.getElementById('mobile')._onAction('location'));await pause(450);
   assert.deepEqual(await page.evaluate(()=>{const c=document.getElementById('mobile'),b=c._el.box;return [c._topSheet(),b.querySelector('[role=tab][aria-selected=true]')?.textContent,b.querySelectorAll('.hd').length,b.textContent.includes('Location not available')];}),['_tripSheet','Now',1,true],'the location button opens Map & Trips at Now '+why);
   const p=await page.evaluate(()=>{const r=document.getElementById('mobile')._el.box.querySelector('[data-close]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
   await page.mouse.click(p.x,p.y);await page.waitForFunction(()=>!document.getElementById('mobile')._topSheet(),null,{timeout:2000});await pause(450);};
  await place('first');
  for(const other of ['_depSheet','_diagSheet','_lockSheet','_nfSheet']){
   await page.evaluate(k=>{const c=document.getElementById('mobile');c[k]=true;c._force();},other);await pause(450);
   await page.evaluate(()=>document.getElementById('mobile')._closeSheet());await pause(450);
   await place('after '+other);
  }
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._c=window.__cfg;delete window.testHass.states['device_tracker.s05_location'];c._force();});
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:844});
   await open();assert(await isOpen(),'sheet opens at '+width);
   let p=await xpos();await page.mouse.click(p.x,p.y);await closed('x click '+width);
   if(width===390){
    await open();p=await xpos();await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x,p.y+14,{steps:3});await page.mouse.up();await closed('drifting tap on x');
    await open();p=await xpos();await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x,p.y+420,{steps:8});await page.mouse.up();await closed('swipe down');
   }
   await open();await page.evaluate(()=>document.getElementById('mobile')._closeSheet());assert(!await isOpen(),'reopen then close');
   await open();assert(await isOpen(),'reopen after dismissal');
   await page.keyboard.press('Escape');await page.evaluate(()=>document.getElementById('mobile')._closeSheet());
  }
  /* mobile: a short slow drag from × is a drag (springs back, stays open), a drifting tap closes exactly once, a nested view stays open, nothing is left over the card */
  await page.setViewportSize({width:390,height:844});
  const count=()=>page.evaluate(()=>{const c=document.getElementById('mobile');window.__closes=0;const o=c._closeSheet.bind(c);c._closeSheet=()=>{window.__closes++;return o();};});
  const restore=()=>page.evaluate(()=>{delete document.getElementById('mobile')._closeSheet;});
  await open();await count();let q=await xpos();
  await page.mouse.move(q.x,q.y);await page.mouse.down();for(let k=1;k<=6;k++){await page.mouse.move(q.x,q.y+k*5);await page.waitForTimeout(90);}await page.mouse.up();await page.waitForTimeout(500);
  assert(await isOpen(),'a 30 px drag from × is not a tap and does not close');assert.equal(await page.evaluate(()=>window.__closes),0);
  await restore();
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();c._view='seats';c._diagSheet=true;c._force();});await pause(450);
  await count();q=await xpos();await page.mouse.move(q.x,q.y);await page.mouse.down();await page.mouse.move(q.x,q.y+12,{steps:3});await page.mouse.up();await closed('drifting tap');
  assert.equal(await page.evaluate(()=>window.__closes),1,'exactly one dismissal callback');
  assert.equal(await page.evaluate(()=>document.getElementById('mobile')._view),'seats','the parent view stays open');
  await restore();
  await page.waitForTimeout(1000);
  assert.deepEqual(await page.evaluate(()=>{const c=document.getElementById('mobile'),s=c._el.sheet,r=c.getBoundingClientRect();return {show:s.classList.contains('show'),closing:s.classList.contains('closing'),blocks:document.elementsFromPoint(r.x+r.width/2,r.y+20).includes(s)&&getComputedStyle(s).pointerEvents!=='none'&&s.getBoundingClientRect().height>0&&getComputedStyle(s).visibility!=='hidden'&&getComputedStyle(s).opacity!=='0'};}),{show:false,closing:false,blocks:false},'no overlay left behind');
  await page.evaluate(()=>{document.getElementById('mobile')._view=null;document.getElementById('mobile')._force();});
  /* confirmation: × and Cancel never run the action; Confirm is blocked for an unavailable entity */
  await page.setViewportSize({width:390,height:844});
  const ask=state=>page.evaluate(async s=>{const c=document.getElementById('mobile');window.__ran=0;c._act=()=>{window.__ran++;};window.testHass.states['switch.ev_charger']={entity_id:'switch.ev_charger',state:s,attributes:{friendly_name:'EV Charger'}};c._closeSheet();c._confirm={id:'custom',key:'custom',customAction:{entity:'switch.ev_charger',action:'toggle'},entity:'switch.ev_charger'};c._force();await new Promise(r=>setTimeout(r,450));while(c._el.sheet.hasAttribute('data-moving')||!c._el.sheet.classList.contains('show'))await new Promise(r=>setTimeout(r,25));},state); /* a click on a window that still moves would miss its button */
  const shown=()=>page.evaluate(()=>!!document.getElementById('mobile')._confirm);
  await ask('off');let p=await xpos();await page.mouse.click(p.x,p.y);await page.waitForFunction(()=>!document.getElementById('mobile')._confirm);
  await ask('off');await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelector('.lksw button:not(.go)').click());assert(!await shown());
  assert.equal(await page.evaluate(()=>window.__ran),0,'closing a confirmation must not run the action');
  await ask('unavailable');assert(await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelector('.lksw .go').disabled),'Confirm disabled for an unavailable entity');
  await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelector('.lksw .go').click());
  assert.equal(await page.evaluate(()=>window.__ran),0,'no action against an unavailable entity');
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());
  await ask('off');await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelector('.lksw .go').click());
  assert.equal(await page.evaluate(()=>window.__ran),1,'available entity still runs once');
  /* a question is an alert dialog that starts on the safe answer; left open it says that it expired, and then nothing can be confirmed */
  await ask('off');
  const asked=await page.evaluate(()=>{const c=document.getElementById('mobile'),b=c._el.box,a=c.shadowRoot.activeElement;return {role:b.getAttribute('role'),by:b.querySelector('#'+b.getAttribute('aria-describedby'))?.textContent.length>0,safe:!!a?.hasAttribute('data-safe'),go:!!a?.classList.contains('go')};});
  assert.deepEqual(asked,{role:'alertdialog',by:true,safe:true,go:false},'the question is an alert dialog with focus on Cancel');
  await page.keyboard.press('Enter');assert(!await shown());assert.equal(await page.evaluate(()=>window.__ran),0,'Enter on a fresh question cancels it');
  const late=await page.evaluate(async()=>{const c=document.getElementById('mobile'),real=window.setTimeout,times=[];window.setTimeout=(f,ms,...a)=>{times.push(ms);return real(f,ms===8000?30:ms,...a);};
    window.__ran=0;c._ask({id:'custom',key:'custom',customAction:{entity:'switch.ev_charger',action:'toggle'},entity:'switch.ev_charger'});window.setTimeout=real;await new Promise(r=>real(r,120));
    const b=c._el.box;return {times:times.includes(8000),open:!!c._confirm,text:b.textContent.includes('Confirmation expired'),yes:!!b.querySelector('[data-sheet=yes]'),close:!!b.querySelector('[data-close][data-safe]'),ran:window.__ran};});
  assert.deepEqual(late,{times:true,open:true,text:true,yes:false,close:true,ran:0},'after 8 seconds the question says it expired, offers only Close and has sent nothing');
  await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelector('.lksw [data-close]').click());assert(!await shown());
  /* a flick on a question above another sheet closes the question only, and the sheet under it springs back to its place */
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._diagSheet=true;c._force();});await pause(600);
  await page.evaluate(()=>{document.getElementById('mobile')._ask({id:'custom',key:'custom',customAction:{entity:'switch.ev_charger',action:'toggle'},entity:'switch.ev_charger'});});await page.waitForTimeout(300);await page.waitForFunction(()=>!document.getElementById('mobile')._el.sheet.hasAttribute('data-moving'));
  {const g=await page.evaluate(()=>{const r=document.getElementById('mobile')._el.box.querySelector('.hd h3').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
   await page.mouse.move(g.x,g.y);await page.mouse.down();await page.mouse.move(g.x,g.y+300,{steps:6});await page.mouse.up();await page.waitForTimeout(800);await page.waitForFunction(()=>!document.getElementById('mobile')._el.sheet.hasAttribute('data-moving'));
   assert.deepEqual(await page.evaluate(()=>{const c=document.getElementById('mobile'),s=c._el.sheet.style;return [!!c._confirm,!!c._diagSheet,s.getPropertyValue('--dy'),s.getPropertyValue('--scrim'),window.__ran];}),[false,true,'0px','1',0],'the sheet under a flicked question is back in place and nothing ran');}
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());await page.waitForTimeout(500);
  /* the number picker and the charge plan ask before a changed value is lost; an unchanged one just closes */
  {const at=()=>page.evaluate(()=>document.getElementById('mobile')._topSheet()),force=async f=>{await page.evaluate(f);await pause(450);},yes=()=>force(()=>document.getElementById('mobile')._el.box.querySelector('[data-sheet=yes]').click());
   const pick=()=>force(()=>{const c=document.getElementById('mobile');window.testHass.states['number.dismiss']={entity_id:'number.dismiss',state:'20',attributes:{min:10,max:30,step:1}};c._numSheet={id:'number.dismiss',values:[]};c._force();});
   await page.evaluate(()=>{window.serviceCalls.length=0;});
   await pick();await page.keyboard.press('Escape');await pause(450);assert.equal(await at(),null,'an unchanged number just closes');
   await pick();await force(()=>document.getElementById('mobile')._el.box.querySelector('[data-num-step="1"]').click());await page.keyboard.press('Escape');await pause(450);
   assert.equal(await at(),'_confirm');assert.match(await page.evaluate(()=>document.getElementById('mobile')._el.box.textContent),/Discard your changes\?/);
   await force(()=>document.getElementById('mobile')._el.box.querySelector('.lksw [data-close]').click());assert.deepEqual([await at(),await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelector('[data-num-out]').textContent)],['_numSheet','21'],'No keeps the chosen number');
   await page.keyboard.press('Escape');await pause(450);await yes();assert.equal(await at(),null);
   const plan=await page.evaluate(()=>{const c=document.getElementById('mobile');c._planSheet=true;c._force();const p=c._charging();return !!p.draft&&!p.planReadOnly();});
   if(plan){await pause(450);await force(()=>document.getElementById('mobile')._closeTop());assert.equal(await at(),null,'an unchanged plan just closes');
    await force(()=>{const c=document.getElementById('mobile');c._planSheet=true;c._force();c._el.box.querySelector('[data-plan-sw]').click();});await force(()=>document.getElementById('mobile')._closeTop());assert.equal(await at(),'_confirm');
    const on=await page.evaluate(()=>document.getElementById('mobile')._charging().draft.on);await force(()=>document.getElementById('mobile')._el.box.querySelector('.lksw [data-close]').click());
    assert.deepEqual([await at(),await page.evaluate(()=>document.getElementById('mobile')._charging().draft.on)],['_planSheet',on],'No goes back to the plan as it was typed');
    await force(()=>document.getElementById('mobile')._closeTop());await yes();assert.equal(await at(),null);}
   else console.log('note: this preview has no charge plan to change');
   assert.equal(await page.evaluate(()=>window.serviceCalls.length),0,'no question and no answer sent anything');await page.evaluate(()=>{delete window.testHass.states['number.dismiss'];});}
  /* one window on top: a question above the seats view leaves the view in place but inactive, Escape closes only the question, focus goes back */
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view='seats';c._force();});await pause(450);
  await page.evaluate(()=>{const c=document.getElementById('mobile');window.__from=c._el.vbox.querySelector('button[data-vclose],button.x');window.__from.focus();c._ask({id:'custom',key:'custom',customAction:{entity:'switch.ev_charger',action:'toggle'},entity:'switch.ev_charger'});});await pause(450);
  const stacked=await page.evaluate(()=>{const c=document.getElementById('mobile');return {view:c._el.vsheet.classList.contains('show'),inert:c._el.vbox.inert,top:c._topSheet()};});
  assert.deepEqual(stacked,{view:true,inert:true,top:'_confirm'},'only the question is active');
  await page.keyboard.press('Escape');await pause(450);
  assert.deepEqual(await page.evaluate(()=>{const c=document.getElementById('mobile');return {confirm:!!c._confirm,view:c._view,inert:c._el.vbox.inert,back:c._el.vbox.contains(c.shadowRoot.activeElement)};}),{confirm:false,view:'seats',inert:false,back:true},'Escape closes the question only and focus returns to the view');
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view=null;c._force();});
  /* --- one modal lifecycle for every popup: entrance, exit, blocking backdrop, no click-through --- */
  await page.setViewportSize({width:390,height:844});
  const cardSheet=()=>page.evaluate(()=>{const c=document.getElementById('mobile'),s=c._el.sheet,r=s.getBoundingClientRect();return {show:s.classList.contains('show'),closing:s.classList.contains('closing'),pe:getComputedStyle(s).pointerEvents,covers:r.width>=innerWidth-1&&r.height>=innerHeight-1,dy:getComputedStyle(c._el.box).getPropertyValue('--dy').trim(),scrim:getComputedStyle(s).getPropertyValue('--scrim').trim()};});
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();c._view=null;c._force();});
  await page.waitForFunction(()=>!document.getElementById('mobile')._el.sheet.classList.contains('show'));
  await pause(600); /* the previous popup has left completely, so this is a real opening */
  /* every place the window takes is noted from the start: some frames later a busy computer has already moved it */
  const rise=await page.evaluate(async()=>{const c=document.getElementById('mobile'),s=c._el.sheet,at=()=>Number(getComputedStyle(c._el.box).getPropertyValue('--dy').replace('px','')),seen=[],o=new MutationObserver(()=>seen.push(at()));
   o.observe(s,{attributes:true});c._diagSheet=true;c._force();for(let i=0;i<200&&!(s.classList.contains('show')&&seen.length>1);i++)await new Promise(r=>setTimeout(r,10));o.disconnect();return Math.max(0,...seen);});
  await page.waitForFunction(()=>document.getElementById('mobile')._el.sheet.classList.contains('show'));
  assert(rise>40,'a card popup starts below its place and rises (--dy '+rise+'px)');
  await pause(600);
  let geom=await cardSheet();
  assert.equal(geom.dy,'0px','and settles at its place');
  assert.equal(geom.scrim,'1','the scrim is fully on while the popup is open');
  assert.equal(geom.covers,true,'the backdrop covers the whole viewport, not only the card');
  assert.notEqual(geom.pe,'none','the backdrop takes pointer events even when it looks transparent');
  /* a real touch outside the popup dismisses it and sends nothing */
  const cdp=await page.context().newCDPSession(page);
  await page.evaluate(()=>{window.serviceCalls.length=0;});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:6,y:6}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForFunction(()=>!document.getElementById('mobile')._popupBox());
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),0,'an outside touch sends no service call');
  geom=await cardSheet(); /* still inside the closing animation here or just after it */
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._diagSheet=true;c._force();});
  await pause(450);
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());
  const closing=await cardSheet();
  assert(closing.closing&&closing.pe!=='none'&&closing.covers,'the backdrop keeps blocking while the popup leaves');
  await page.mouse.click(6,6); /* a tap during the exit must not reach the card */
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),0,'a tap during the closing animation sends no service call');
  await page.waitForTimeout(800);
  assert.equal((await cardSheet()).closing,false,'the closing state is removed after the animation');
  /* a drag that begins on the popup content and ends outside it is not a dismissal */
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._diagSheet=true;c._force();});
  await pause(450);
  const boxPoint=await page.evaluate(()=>{const r=document.getElementById('mobile')._el.box.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  await page.mouse.move(boxPoint.x,boxPoint.y);await page.mouse.down();await page.mouse.move(6,6,{steps:6});await page.mouse.up();
  assert.equal(await page.evaluate(()=>!!document.getElementById('mobile')._diagSheet),true,'a drag from the content to the backdrop does not dismiss');
  /* reduced motion: the same behaviour, no transition needed */
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();c._diagSheet=false;c._view="seats";c._force();});
  await page.waitForTimeout(120);
  await page.mouse.click(6,6);
  await page.waitForFunction(()=>!document.getElementById('mobile')._view);
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await page.evaluate(()=>document.getElementById('mobile').shadowRoot.querySelector('.sheet.closing')),null,'reduced motion leaves no closing state');
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._view=null;c._closeSheet();});
  /* an open Home Assistant sidebar (tablet): a window fits and is centred in the space beside it; without one it uses the whole width */
  const beside=(sel,bar)=>page.evaluate(([sel,bar])=>{document.body.style.setProperty('--ha-sidebar-width',bar+'px');const c=document.getElementById('mobile'),v=sel?document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil'):c._el.sheet,w=sel?v.querySelector('.cc-sheet'):c._el.box,l=v.getBoundingClientRect(),b=w.getBoundingClientRect();
   document.body.style.removeProperty('--ha-sidebar-width');return {layer:[l.left,l.right],middle:Math.round(b.left+b.width/2),fits:b.left>=bar&&b.right<=innerWidth};},[sel,bar]);
  const sides=async sel=>{for(const [width,height] of [[1024,1366],[1366,1024]])for(const bar of [256,56,0]){await page.setViewportSize({width,height});await page.waitForTimeout(100);
   assert.deepEqual(await beside(sel,bar),{layer:[bar,width],middle:(width+bar)/2,fits:true},(sel?'Control Center':'card')+' window at '+width+' beside a '+bar+' px sidebar');}
   await page.setViewportSize({width:390,height:844});};
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._diagSheet=true;c._force();});await pause(600);await sides(false);
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());await page.waitForTimeout(500);
  /* a window uses the height of the screen: Map & Trips fits a tablet without scrolling, and Save of the charge plan is always within reach, also on a low screen */
  const plan=()=>page.evaluate(()=>{const c=document.getElementById('mobile'),b=c._el.box,s=b.querySelector('[data-plan-save]'),p=b.querySelector('.cpp'),inside=()=>{const r=s.getBoundingClientRect(),q=p.getBoundingClientRect(),w=b.getBoundingClientRect();return r.top>=q.top-1&&r.bottom<=q.bottom+1&&q.bottom<=w.bottom&&w.top>=0&&w.bottom<=innerHeight;};
   p.scrollTop=0;const first=inside(),scrolls=p.scrollHeight>p.clientHeight+1;p.scrollTop=p.scrollHeight;return {first,scrolls,reached:inside()};});
  await page.setViewportSize({width:1032,height:823});
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._tripTab='now';c._tripSheet=true;c._force();});await pause(600);
  assert.deepEqual(await page.evaluate(()=>[...document.getElementById('mobile')._el.box.querySelectorAll('*')].filter(n=>/auto|scroll/.test(getComputedStyle(n).overflowY)&&n.scrollHeight>n.clientHeight+1).map(n=>n.className)),[],'Map & Trips does not scroll on a tablet');
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();c._planSheet=true;c._force();});await pause(600);
  if(await page.evaluate(()=>!!document.getElementById('mobile')._el.box.querySelector('[data-plan-save]'))){
   assert.deepEqual(await plan(),{first:true,scrolls:false,reached:true},'the whole charge plan is visible on a tablet');
   for(const [width,height] of [[1032,500],[375,667],[375,500]]){await page.setViewportSize({width,height});await page.waitForTimeout(150);const at=await plan();console.log('charge plan at '+width+'x'+height+' '+JSON.stringify(at));assert.equal(at.reached,true,'Save of the charge plan can be reached at '+width+'x'+height);}
  }else assert.fail('the charge plan has no Save button in this preview');
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());await page.waitForTimeout(500);await page.setViewportSize({width:390,height:844});
  /* Control Center: Charge target and every other window use one animated, blocking layer */
  await page.evaluate(()=>{document.getElementById('cards').style.display='none';document.getElementById('mobile')._closeSheet();});
  const nav=require('./cc_nav.cjs');
  /* a point that is on the veil itself: the left gutter beside the sheet (the sheet is centred) */
  const veilPoint=()=>page.evaluate(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'),v=c.shadowRoot.querySelector('.cc-veil'),root=v.getRootNode(),r=v.getBoundingClientRect();for(let y=r.y+4;y<r.bottom;y+=8)for(const x of [r.x+3,r.x+8,r.right-8,r.x+r.width/2]){if(root.elementFromPoint(x,y)===v)return {x,y,onVeil:true};}return {x:r.x+4,y:r.y+4,onVeil:false};});
  const center=()=>page.evaluate(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return {open:c.sheetOpen,kind:c.sheetKind};});
  const motion=()=>page.evaluate(()=>{const v=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil'),b=v.getBoundingClientRect(),w=v.querySelector('.cc-sheet');return {flag:v.dataset.open,moving:v.hasAttribute('data-moving'),dy:parseFloat(v.style.getPropertyValue('--dy')),scrim:parseFloat(v.style.getPropertyValue('--scrim')),blur:getComputedStyle(v).backdropFilter,transform:w?getComputedStyle(w).transform:'',covers:b.width>=innerWidth-1&&b.height>=innerHeight-1};});
  await page.evaluate(()=>{void document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('charge');});
  const rising=await motion();
  assert(rising.moving&&rising.dy>40&&rising.scrim<1&&rising.transform!=='none','a Control Center window rises with the same spring as a card popup '+JSON.stringify(rising));
  await page.waitForTimeout(700);
  const cc=await motion();
  assert.equal(cc.flag,'1');assert.deepEqual([cc.dy,cc.scrim,cc.moving,cc.transform],[0,1,false,'none'],'it settles at its place and leaves no transform behind');
  const cardBlur=await page.evaluate(()=>getComputedStyle(document.getElementById('mobile')._el.sheet).backdropFilter);assert.equal(cc.blur,cardBlur,'one backdrop for the card and the Control Center');
  assert.equal(cc.covers,true,'the Control Center backdrop covers the viewport');
  await page.evaluate(()=>{window.serviceCalls.length=0;});
  const vp=await veilPoint();assert.equal(vp.onVeil,true,'the backdrop is hit-testable beside the window');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:vp.x,y:vp.y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForFunction(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return !c.sheetOpen;});
  const ccClosing=await page.evaluate(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'),v=c.shadowRoot.querySelector('.cc-veil');return {closing:v.dataset.closing,hidden:v.hidden};});
  assert.equal(ccClosing.closing,'1','the window keeps its layer mounted while it closes');
  assert.equal(ccClosing.hidden,false,'the layer is not removed before its exit transition');
  await page.mouse.click(6,6);
  assert.equal(await page.evaluate(()=>window.serviceCalls.length),0,'a tap during the Control Center exit sends no service call');
  await page.waitForFunction(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return c.shadowRoot.querySelector('.cc-veil').hidden;});
  assert.equal(await page.evaluate(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').children.length),0,'the layer is emptied when it has gone');
  /* nested: only the topmost window closes, the parent comes back and the page stays blocked */
  await nav.open(page,'charge');
  await page.waitForTimeout(400);
  await page.evaluate(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('plan'));
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetKind==='plan');
  await page.waitForTimeout(400);
  const np=await veilPoint();assert.equal(np.onVeil,true,'the backdrop is hit-testable beside the nested window');
  await page.mouse.click(np.x,np.y);
  await page.waitForTimeout(500);
  assert.deepEqual(await center(),{open:true,kind:'charge'},'an outside tap closes only the topmost window and returns to its parent');
  assert.equal(await page.evaluate(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden),false,'the parent keeps the page blocked');
  /* Escape closes the top window only and brings the parent back; X is named for what it does and closes all of them */
  const CC=()=>page.evaluate(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return {open:c.sheetOpen,kind:c.sheetKind,windows:c.shadowRoot.querySelectorAll('.cc-sheet').length,x:c.shadowRoot.querySelector('[data-act=dismiss]')?.getAttribute('aria-label'),backdrop:c.shadowRoot.querySelector('.cc-veil').style.getPropertyValue('--scrim')};});
  const child=()=>page.evaluate(()=>{void document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('plan');});
  assert.equal((await CC()).x,'Close');
  await child();let top=await CC();assert.deepEqual([top.kind,top.windows,top.x,top.backdrop],['plan',1,'Close all windows','1'],'a nested window replaces its parent without a flash of the page');
  await page.waitForTimeout(500);await page.keyboard.press('Escape');await page.waitForTimeout(500);
  top=await CC();assert.deepEqual([top.open,top.kind,top.x],[true,'charge','Close'],'Escape returns to the parent');
  await child();await page.waitForTimeout(400);
  await page.evaluate(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('[data-act=dismiss]').click());
  assert.equal((await CC()).open,false,'X closes every window');
  await page.waitForTimeout(700);
  /* the same drag as on the card: a flick on the header closes the window, a short slow drag does not */
  const head=()=>page.evaluate(()=>{const r=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .sh h2').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  await nav.open(page,'charge');await page.waitForTimeout(700);let h=await head();
  await page.mouse.move(h.x,h.y);await page.mouse.down();for(let k=1;k<=5;k++){await page.mouse.move(h.x,h.y+k*6);await page.waitForTimeout(90);}await page.mouse.up();await pause(600);
  assert.equal((await CC()).open,true,'a short slow drag springs back');assert.equal((await motion()).dy,0);
  h=await head();await page.mouse.move(h.x,h.y);await page.mouse.down();await page.mouse.move(h.x,h.y+420,{steps:8});await page.mouse.up();
  assert.equal((await CC()).open,false,'a flick down closes the window');await page.waitForTimeout(900);
  assert.equal(await page.evaluate(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden),true);
  await nav.open(page,'charge');await page.waitForTimeout(700);await sides(true);await nav.close(page);
  /* reduced motion: no movement at all, the same states */
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>{void document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('charge');});
  const calm=await motion();assert.deepEqual([calm.dy,calm.moving],[0,false],'reduced motion opens in place');
  await nav.close(page);await page.emulateMedia({reducedMotion:'no-preference'});
 }finally{await page.evaluate(d=>{document.getElementById('cards').style.display=d;},shownBefore);await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();delete window.testHass.states['switch.ev_charger'];});await page.setViewportSize({width:1440,height:1050});}
 console.log('PASS: popup × / Cancel / swipe dismissal, drifting tap on ×, confirmation never runs on close, unavailable entity blocked; one entrance and exit for card and Control Center windows, a viewport backdrop that takes the outside tap and sends no service call, blocking during the exit, drags that do not dismiss, reduced motion, and a nested window that returns to its parent.');
};
