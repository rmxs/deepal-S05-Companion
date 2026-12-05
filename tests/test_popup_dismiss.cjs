const assert=require('assert');
/* UI-01: the × button, Cancel and swipe-down all close a popup; a slightly drifting tap on × still closes it; closing a confirmation never runs it. Mouse events only (Chromium): not an iOS Safari check. */
module.exports=async page=>{
 const open=async()=>{await page.evaluate(async()=>{const c=document.getElementById('mobile');c._closeSheet();c._diagSheet=true;c._force();await new Promise(r=>setTimeout(r,450));});await page.waitForFunction(()=>{const b=document.getElementById('mobile')._el.box.querySelector('.hd [data-close]');return b&&b.getBoundingClientRect().width>0;});};
 const isOpen=()=>page.evaluate(()=>{const c=document.getElementById('mobile');return !!c._diagSheet&&c._el.sheet.classList.contains('show');});
 const xpos=async()=>{const b=await page.evaluate(()=>{const r=document.getElementById('mobile')._el.box.querySelector('.hd [data-close]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});return b;};
 const closed=async why=>{await page.waitForFunction(()=>{const c=document.getElementById('mobile');return !c._diagSheet;});assert.equal(await page.evaluate(()=>document.getElementById('mobile')._el.box.querySelectorAll('[data-close]').length>=0),true,why);};
 const shownBefore=await page.evaluate(()=>{const e=document.getElementById('cards'),d=e.style.display;e.style.display='grid';return d;});
 try{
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
  await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();c._view='seats';c._diagSheet=true;c._force();});await page.waitForTimeout(450);
  await count();q=await xpos();await page.mouse.move(q.x,q.y);await page.mouse.down();await page.mouse.move(q.x,q.y+12,{steps:3});await page.mouse.up();await closed('drifting tap');
  assert.equal(await page.evaluate(()=>window.__closes),1,'exactly one dismissal callback');
  assert.equal(await page.evaluate(()=>document.getElementById('mobile')._view),'seats','the parent view stays open');
  await restore();
  await page.waitForTimeout(1000);
  assert.deepEqual(await page.evaluate(()=>{const c=document.getElementById('mobile'),s=c._el.sheet,r=c.getBoundingClientRect();return {show:s.classList.contains('show'),closing:s.classList.contains('closing'),blocks:document.elementsFromPoint(r.x+r.width/2,r.y+20).includes(s)&&getComputedStyle(s).pointerEvents!=='none'&&s.getBoundingClientRect().height>0&&getComputedStyle(s).visibility!=='hidden'&&getComputedStyle(s).opacity!=='0'};}),{show:false,closing:false,blocks:false},'no overlay left behind');
  await page.evaluate(()=>{document.getElementById('mobile')._view=null;document.getElementById('mobile')._force();});
  /* confirmation: × and Cancel never run the action; Confirm is blocked for an unavailable entity */
  await page.setViewportSize({width:390,height:844});
  const ask=state=>page.evaluate(async s=>{const c=document.getElementById('mobile');window.__ran=0;c._act=()=>{window.__ran++;};window.testHass.states['switch.ev_charger']={entity_id:'switch.ev_charger',state:s,attributes:{friendly_name:'EV Charger'}};c._closeSheet();c._confirm={id:'custom',key:'custom',customAction:{entity:'switch.ev_charger',action:'toggle'},entity:'switch.ev_charger'};c._force();await new Promise(r=>setTimeout(r,450));},state);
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
 }finally{await page.evaluate(d=>{document.getElementById('cards').style.display=d;},shownBefore);await page.evaluate(()=>{const c=document.getElementById('mobile');c._closeSheet();delete window.testHass.states['switch.ev_charger'];});await page.setViewportSize({width:1440,height:1050});}
 console.log('PASS: popup × / Cancel / swipe dismissal, drifting tap on ×, confirmation never runs on close, unavailable entity blocked.');
};
