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
 }finally{
   await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:false});await cdp.detach();await page.setViewportSize({width:1440,height:1050});
   await page.evaluate(initial=>{document.querySelector('#cards').style.display=initial.cards;document.querySelector('#editor').style.display=initial.editor;const root=document.querySelector('deepal-companion-panel');root.vehicles[0].name=initial.name;root.render();return root.mount();},initial);
 }
};
