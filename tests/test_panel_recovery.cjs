const assert=require('assert');
/* Regression: the panel recovers from a lost connection by itself. A refresh that fails is retried on its own, and a
   request that never answers is given up after 12 s so the lock is released and the retry can run.
   Run: PANEL_RECOVERY_ONLY=1 node tests/test_browser.cjs */
module.exports=async page=>{
  const panel=page.locator('deepal-companion-panel');
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').vehicles?.length>0);
  await page.evaluate(()=>{
    const p=document.querySelector('deepal-companion-panel'),h=window.testHass,orig=h.callWS.bind(h);
    window.__rec={mode:'ok',lists:0};
    h.callWS=m=>{
      if(m.type==='deepal_companion/request'&&m.op==='list'){window.__rec.lists++;
        if(window.__rec.mode==='fail')return Promise.reject({code:'connection_lost'});
        if(window.__rec.mode==='hang')return new Promise(()=>{});}
      return orig(m);};
  });
  /* 1. a failed refresh is retried without any user action */
  await page.evaluate(()=>{window.__rec.mode='fail';window.__rec.lists=0;document.querySelector('deepal-companion-panel').refresh();});
  await page.waitForFunction(()=>window.__rec.lists>=1);
  await page.evaluate(()=>{window.__rec.mode='ok';});
  await page.waitForFunction(()=>window.__rec.lists>=2,null,{timeout:8000});
  assert.equal(await panel.evaluate(p=>!!p.fetching),false,'the refresh lock is released after a recovered failure');
  /* 2. a request that never answers is abandoned after 12 s and retried */
  await page.evaluate(()=>{window.__rec.mode='hang';window.__rec.lists=0;document.querySelector('deepal-companion-panel').refresh();});
  await page.waitForFunction(()=>window.__rec.lists>=1);
  await page.evaluate(()=>{window.__rec.mode='ok';});
  await page.waitForFunction(()=>window.__rec.lists>=2,null,{timeout:22000});
  await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').fetching,null,{timeout:5000});
  /* 3. a page that is still loading when the panel is disconnected ends its load at once: the 45 s give-up timer is
     cleared and nothing is written to the detached stage afterwards. Runs last: it removes the panel. */
  const left=await page.evaluate(async()=>{
    const p=document.querySelector('deepal-companion-panel');p.mount=()=>new Promise(()=>{});
    let done=false;const load=p.loadStage().then(()=>{done=true;});
    await new Promise(r=>setTimeout(r,50));const before=done;
    p.remove();
    await Promise.race([load,new Promise(r=>setTimeout(r,500))]);
    return {before,done,loading:p.shadowRoot.querySelector('.stage')?.classList.contains('is-loading'),box:!!p.shadowRoot.querySelector('.stage .box [role=alert]'),cancel:p._cancelLoad};
  });
  assert.deepEqual(left,{before:false,done:true,loading:false,box:false,cancel:null},'disconnect ends a pending page load without the 45 s timer or an error box');
  console.log('PASS: a failed refresh is retried by itself, a request that never answers is abandoned and retried, and a disconnected panel ends its pending page load.');
};
