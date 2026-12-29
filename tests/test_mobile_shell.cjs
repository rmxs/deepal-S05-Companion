const assert=require('assert');
module.exports=async page=>{
 const panel=page.locator('deepal-companion-panel'),cdp=await page.context().newCDPSession(page);
 const initial=await page.evaluate(()=>({name:document.querySelector('deepal-companion-panel').vehicles[0].name,cards:document.querySelector('#cards').style.display,editor:document.querySelector('#editor').style.display}));
 try{
   await page.evaluate(()=>{document.querySelector('#cards').style.display='none';document.querySelector('#editor').style.display='none';const root=document.querySelector('deepal-companion-panel');root.vehicles[0].name='S05';root.render();return root.mount();});
   await require('./cc_nav.cjs').studio(page);await require('./cc_nav.cjs').deep(page);
   for(const width of [320,360,390,430,640,760]){
     await page.setViewportSize({width,height:844});await panel.evaluate(root=>root.scrollTop=0);
     const layout=await panel.evaluate(root=>{const header=root.shadowRoot.querySelector('.companion-surface>header'),brand=header.querySelector('.app-title').getBoundingClientRect(),name=header.querySelector('.vehicle-title').getBoundingClientRect();return {height:header.getBoundingClientRect().height,brandTop:brand.top,nameTop:name.top,overflow:header.scrollWidth>header.clientWidth+1,overscroll:getComputedStyle(root).overscrollBehaviorY};});
     assert(layout.height<=72,'Mobile header remains compact at '+width+': '+JSON.stringify(layout));assert(Math.abs(layout.brandTop-layout.nameTop)<8,'Vehicle stays on the title line');assert.equal(layout.overflow,false);assert.equal(layout.overscroll,'auto','The page must allow native refresh/scroll chaining');
     /* the card profile choice in the Studio: readable text (>= 14 px, so a phone does not zoom on focus) and inside the screen */
     const field=await page.evaluate(()=>{const e=window.__dq('[data-studio="view"]'),r=e.getBoundingClientRect();return {font:parseFloat(getComputedStyle(e).fontSize),left:r.left,right:r.right,width:innerWidth};});
     assert(field.font>=14&&field.left>=0&&field.right<=field.width+1,'The profile choice is readable and inside the screen at '+width+': '+JSON.stringify(field));
   }
   await require('./cc_nav.cjs').close(page); /* native scrolling is checked on the application itself, with no workspace open */
   await page.setViewportSize({width:390,height:844});await page.evaluate(()=>{document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').scroller().scrollTop=0;});await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
   const box=await panel.boundingBox(),x=Math.round(box.x+box.width/2),start=Math.round(Math.max(450,box.y+650));
   const swipe=async(from,to)=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y:from}]});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:Math.round(from+(to-from)*i/8)}]});await page.waitForTimeout(25);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});};
   await swipe(start,start-300);await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').scroller().scrollTop>50);
   await page.evaluate(()=>{document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').scroller().scrollTop=250;});await swipe(start-300,start);await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').scroller().scrollTop<200);
   if(process.env.MOBILE_SHELL_CAPTURE){await panel.evaluate(root=>root.scrollTop=0);await panel.locator('.companion-surface>header').screenshot({path:process.env.MOBILE_SHELL_CAPTURE+'-header.png'});await page.screenshot({path:process.env.MOBILE_SHELL_CAPTURE+'-profiles.png'});await page.keyboard.press('Escape');}
   console.log('PASS: compact single-line vehicle header at 320–760px, visible profile menu text, native touch scrolling in both directions, refresh-compatible overscroll.');
   /* the card's own page on a phone: a reader at its bottom stays there while readings arrive, when the card is built again and when Home
      Assistant takes the page away and returns it; a page opened from the menu starts at its top */
   await page.setViewportSize({width:390,height:400});await page.addScriptTag({url:'/deepal_companion/frontend/companion-card-panel.js',type:'module'});await page.waitForFunction(()=>!!customElements.get('deepal-companion-card-panel'));
   const place=await page.evaluate(async()=>{
     const wait=(ms)=>new Promise(r=>setTimeout(r,ms)),out={},shell=document.querySelector('deepal-companion-panel'),shown=shell.style.display,body=document.body.style.cssText,at=location.href;shell.style.display='none';document.body.style.cssText+=';height:auto;overflow:visible';
     const box=document.createElement('div');box.id='cardPage';document.body.append(box);const make=()=>{const n=document.createElement('deepal-companion-card-panel');box.append(n);n.hass={...window.testHass};return n;};
     let p=make();for(let i=0;i<100&&!p.card?._built;i++)await wait(50);await wait(500);const s=document.scrollingElement,max=()=>s.scrollHeight-s.clientHeight,bottom=async()=>{s.scrollTop=1e6;await wait(80);};
     try{
       await bottom();out.room=max();
       const card=p.card,tick=()=>{const id='sensor.s05_inside_temperature',o=window.testHass.states[id];window.testHass.states[id]={...o,state:String(Number(o.state)+1),last_updated:new Date().toISOString()};p.hass={...window.testHass};};
       /* Safari lays the page out while a block is being written again: the card must not be shorter at that moment */
       const stats=card._el.stats,whole=card.offsetHeight,d=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');let low=1e6;
       Object.defineProperty(stats,'innerHTML',{configurable:true,get(){return d.get.call(this);},set(v){d.set.call(this,'');low=Math.min(low,card.offsetHeight);d.set.call(this,v);}});
       tick();delete stats.innerHTML;out.held=low>=whole;out.free=card.style.minHeight==='';out.reading=max()-s.scrollTop;
       await bottom();card._built=false;card._sig=null;card._force();await wait(1200);out.built=max()-s.scrollTop;out.freeAfter=card.style.minHeight==='';
       await bottom();p.remove();await wait(100);box.append(p);p.hass={...window.testHass};await wait(500);out.returned=max()-s.scrollTop;
       await bottom();p.remove();await wait(100);p=make();await wait(1500);out.fresh=max()-s.scrollTop;
       await bottom();history.pushState(null,'','/other');p.remove();await wait(100);history.pushState(null,'',at);p=make();await wait(1500);out.menu=s.scrollTop;
     }finally{history.replaceState(null,'',at);box.remove();shell.style.display=shown;document.body.style.cssText=body;s.scrollTop=0;}
     return out;
   });
   assert(place.room>40,'the page scrolls on a phone '+JSON.stringify(place));assert(place.held&&place.free&&place.freeAfter,'the card keeps its height only while it writes itself '+JSON.stringify(place));
   for(const k of ['reading','built','returned','fresh'])assert(Math.abs(place[k])<=2,'the page stays at its bottom: '+k+' '+JSON.stringify(place));assert.equal(place.menu,0,'opened from the menu it starts at the top');
 }finally{
   await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();await page.setViewportSize({width:1440,height:1050});
   await page.evaluate(initial=>{document.querySelector('#cards').style.display=initial.cards;document.querySelector('#editor').style.display=initial.editor;const root=document.querySelector('deepal-companion-panel');root.vehicles[0].name=initial.name;root.render();return root.mount();},initial);
 }
};
