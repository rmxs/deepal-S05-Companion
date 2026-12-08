const assert=require('assert');
/* Regression: the Charging workspaces of the Control Center. Charger Setup (the Charger limit block, .cl) and Charging profiles &
   tariffs are separate sheets, so the old stacked page no longer exists; what must hold is that each sheet fits its width at
   desktop and at 320 px, the Charger limit keeps the sheet padding (>= 12 px each side), nothing overflows sideways, and the
   profiles keep their section heading. Measured with getBoundingClientRect. Mocked backend: no charger is ever touched.
   Run: CHARGING_LAYOUT_ONLY=1 node tests/test_browser.cjs */
const GAP=16;
module.exports=async page=>{
  const panel=page.locator('deepal-companion-panel');
  await page.setViewportSize({width:1440,height:1050});
  const nav=require('./cc_nav.cjs');
  await nav.deep(page);
  await page.evaluate(()=>{
    const h=window.testHass;
    window.__cl={config:{mode:'off',device_id:null,control:null,on_stops:true,power:null},phase:'off',target:80,soc:62,plugged:true,charging:true,control:{entity:null,state:null,name:null},device:null,failed:null,last:null,engaged:false,now:Date.now()/1000,
      devices:[{id:'d1',name:'V2C Trydan'}],entities:[],sets:[],resumes:0};
    const snap=()=>JSON.parse(JSON.stringify(window.__cl));
    const orig=h.callWS;
    h.callWS=async m=>{
      if(m.op==='charger_limit_get'||m.op==='charger_limit_set'||m.op==='charger_limit_resume')return snap();
      return orig(m);};
  });
  const measure=kind=>page.evaluate(k=>{
    const sheet=window.__dq('.cc-sheet[data-kind="'+k+'"]'),body=sheet.querySelector('.sh-body'),sb=sheet.getBoundingClientRect();
    const cl=window.__dq('.cl'),b=cl?cl.getBoundingClientRect():null;
    return {sheetL:sb.left,sheetR:sb.right,viewport:window.innerWidth,docOverflow:document.documentElement.scrollWidth-window.innerWidth,bodyOverflow:body.scrollWidth-body.clientWidth,
      clL:b&&b.left,clR:b&&b.right,clOverflow:cl?cl.scrollWidth-cl.clientWidth:0,heading:(window.__dq('.charging-section-title')?.textContent||'').trim()};
  },kind);
  const check=async(width,label)=>{
    await page.setViewportSize({width,height:1050});
    await nav.close(page);
    await nav.open(page,'charger-setup');
    await page.waitForFunction(()=>!!window.__dq('.cl .cl-title'));
    await page.waitForTimeout(300);
    let m=await measure('charger-setup');
    assert(m.clL-m.sheetL>=12&&m.sheetR-m.clR>=12,label+': the Charger limit keeps the sheet padding '+JSON.stringify(m));
    assert(m.docOverflow<=0&&m.bodyOverflow<=1&&m.clOverflow<=1,label+': Charger Setup has no horizontal overflow '+JSON.stringify(m));
    await nav.close(page);
    await nav.open(page,'tariffs');
    await page.waitForTimeout(300);
    m=await measure('tariffs');
    assert.equal(m.heading,'Charging profiles',label+': the profiles have a visible section heading');
    assert(m.docOverflow<=0&&m.bodyOverflow<=1,label+': Charging profiles has no horizontal overflow '+JSON.stringify(m));
    await nav.close(page);
  };
  await check(1440,'desktop 1440');
  await check(320,'phone 320');
  await page.setViewportSize({width:1440,height:1050});
  console.log('PASS: Charger Setup and Charging profiles fit their sheets at 1440 and 320 px, with sheet padding, a heading and no sideways overflow.');
};
