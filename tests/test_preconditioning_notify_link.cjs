const assert=require('assert');
/* Regression: notification settings live only in the Alert Center. The Preconditioning component as the vehicle card and the Control Center
   really mount it (mode "quick") has no per-event switches, phone list, test button or language choice; its notification row asks the host to
   open Notifications (the Alert Center in the Control Center).
   Run: PRECOND_NOTIFY_LINK_ONLY=1 node tests/test_browser.cjs */
module.exports=async page=>{
  await page.setViewportSize({width:1440,height:1050});
  /* the harness has no preconditioning backend: answer the two read operations the page makes (no save, no commands) */
  await page.evaluate(()=>{const h=window.testHass;if(h.preconditionMock)return;h.preconditionMock=true;const orig=h.callWS;const now=()=>Date.now()/1000;
    const config={scheduling_enabled:true,default_temperature:22,default_duration:15,max_attempts:3,retry_delay:30,verify_timeout:90,battery:{enabled:false,min_soc:20,block_start:true,auto_stop:true,while_charging:true,max_age:1800},notify:{enabled:false,devices:[],live:true,events:{start_requested:false,start_confirmed:true,stop_requested:false,stop_confirmed:true,retry:false,failure:true,unknown:true,schedule_result:true,session_ended:true,battery:true}},schedules:[]};
    const snap=()=>({global_notifications:true,config,state:{status:'IDLE',owner:null},climate:{on:false,report:now()-30,current:12.5,target:22,available:true},battery:{soc:52,report:now()-30,fresh:true,charging:false,threshold:20,blocked:null},upcoming:[],history:[],estimated_remaining:null,max_minutes:15,now:now(),recipients:[{svc:'notify.mobile_app_phone',name:'Phone'}]});
    h.callWS=async m=>{if(m.op==='precondition_get')return snap();return orig(m);};});
  /* The component is mounted in "quick" mode, the one the card and the Control Center use, on a plain container; the host
     decides where the notification row goes (the Alert Center). */
  await page.evaluate(async()=>{
    document.querySelector('#pc-link-box')?.remove();window.__moreCalls=[];
    const mod=await import('/deepal_companion/frontend/companion-precondition.js'),UI=window.__DEEPAL_COMPANION_UI;
    const box=document.createElement('section');box.id='pc-link-box';box.className='precondition-box';box.dataset.preconditioning='quick';box.style.cssText='position:fixed;inset:0;overflow:auto;z-index:2147483000;background:Canvas;color:CanvasText;padding:0 16px';document.body.append(box);
    window.__pcHandle=mod.mountPrecondition(box,{request:(op,data)=>window.testHass.callWS({type:'deepal_companion/request',op,vehicle_id:'car',view_id:'mobile',data}),t:UI.t,loaderHtml:UI.loaderHtml,loaderCss:UI.loaderCss,mode:'quick',admin:true,notify:()=>{},getHass:()=>window.testHass,onMore:to=>window.__moreCalls.push(to)});
  });
  await page.waitForFunction(()=>!!document.querySelector('#pc-link-box .q-link2[data-to=notifications]'),null,{timeout:15000});
  const box='#pc-link-box';
  const inPage=await page.evaluate(()=>{const b=document.querySelector('#pc-link-box');const q=s=>b.querySelectorAll(s).length;return {switches:q('input[data-k^="event:"]'),phones:q('[data-dev]'),testButton:q('[data-act=test-notify]'),languageChoice:q('select'),headings:q('[data-pc=notification-settings]')};});
  assert.deepEqual(inPage,{switches:0,phones:0,testButton:0,languageChoice:0,headings:0},'the Preconditioning component has no per-event notification controls: '+JSON.stringify(inPage));
  const button=page.locator(box+' .q-link2[data-to=notifications]');
  assert.equal(await button.count(),1,'exactly one notification row, and it is the link to the Alert Center');
  assert.match(await button.textContent(),/Preconditioning notifications/);
  assert.equal(await button.getAttribute('title'),'Open notification settings');
  assert.deepEqual([await button.getAttribute('aria-label'),await button.getAttribute('aria-hidden')],[null,null],'the visible words are the name of the button');
  await page.setViewportSize({width:390,height:900});
  await button.waitFor({state:'visible',timeout:10000});
  assert.equal(await button.isVisible(),true,'the button is visible on a phone');
  assert((await button.boundingBox()).height>=44,'the whole height of the row can be tapped');
  assert.equal(await page.locator(box).evaluate(b=>{const c=b.querySelector('.pc')||b;return b.scrollWidth<=b.clientWidth+1&&c.scrollWidth<=c.clientWidth+1&&c.getBoundingClientRect().right<=innerWidth+1;}),true,'no horizontal overflow on a phone');
  await page.setViewportSize({width:1440,height:1050});
  await button.click();
  assert.deepEqual(await page.evaluate(()=>window.__moreCalls),['notifications'],'the row asks the host to open Notifications');
  await page.evaluate(()=>{window.__pcHandle?.destroy?.();document.querySelector('#pc-link-box')?.remove();});
  /* the host: an old Notifications address and the Control Center's own routing open the Alert Center */
  await page.evaluate(()=>{location.hash='#notifications';});
  await page.waitForFunction(()=>{const c=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');return c.sheetOpen&&c.sheetKind==='alerts';});
  await require('./cc_nav.cjs').close(page);
  console.log('PASS: the Preconditioning page component has no notification controls; its row asks the host to open Notifications, which opens the Alert Center.');
};
