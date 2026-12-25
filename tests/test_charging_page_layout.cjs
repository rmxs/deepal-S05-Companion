const assert=require('assert');
/* Regression: the Charging workspaces of the Control Center. Charger Setup (the Charger limit block, .cl) and Charging profiles &
   tariffs are separate sheets, so the old stacked page no longer exists; what must hold is that each sheet fits its width at
   desktop and at 320 px, the Charger limit keeps the sheet padding, nothing overflows sideways, and every charging place is one
   line of one list whose price is not cut. Measured with getBoundingClientRect. Mocked backend: no charger is ever touched.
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
    const sheet=window.__dq('.cc-sheet[data-kind="'+k+'"]'),body=sheet.querySelector('.sh-body'),sb=sheet.getBoundingClientRect(),br=body.getBoundingClientRect(),bc=getComputedStyle(body);
    const cl=window.__dq('.cl'),b=cl?cl.getBoundingClientRect():null;
    /* the sheet's own content inset: None 6 px, Half 9 px, Normal 18 px on a phone, 15 px on desktop */
    const insetL=Math.round(br.left+parseFloat(bc.paddingLeft)-sb.left),insetR=Math.round(sb.right-(br.right-parseFloat(bc.paddingRight)));
    return {sheetL:sb.left,sheetR:sb.right,viewport:window.innerWidth,docOverflow:document.documentElement.scrollWidth-window.innerWidth,bodyOverflow:body.scrollWidth-body.clientWidth,insetL,insetR,
      clL:b&&b.left,clR:b&&b.right,clOverflow:cl?cl.scrollWidth-cl.clientWidth:0,title:(sheet.querySelector('h2')?.textContent||'').trim(),
      places:[...window.__dqa('.cc-location-details')].map(d=>{const r=d.getBoundingClientRect(),s=d.querySelector('summary'),p=s.querySelector('.cc-loc-p>*'),b=p.getBoundingClientRect();return {name:s.querySelector('b').textContent.trim(),l:r.left,r:r.right,h:s.getBoundingClientRect().height,price:p.textContent.trim(),inside:b.right<=r.right+1&&b.left>=r.left&&p.scrollWidth<=p.clientWidth+1};})};
  },kind);
  const check=async(width,label)=>{
    await page.setViewportSize({width,height:1050});
    await nav.close(page);
    await nav.open(page,'charger-setup');
    await page.waitForFunction(()=>!!window.__dq('.cl .cl-head'));
    await page.waitForTimeout(300);
    let m=await measure('charger-setup');
    assert(m.insetL>=6&&m.insetR>=6&&Math.abs((m.clL-m.sheetL)-m.insetL)<=1&&Math.abs((m.sheetR-m.clR)-m.insetR)<=1,label+': the Charger limit keeps the sheet padding '+JSON.stringify(m));
    assert(m.docOverflow<=0&&m.bodyOverflow<=1&&m.clOverflow<=1,label+': Charger Setup has no horizontal overflow '+JSON.stringify(m));
    await nav.close(page);
    await nav.open(page,'tariffs');
    await page.waitForFunction(()=>!!window.__dq('.cc-location-details'));await page.waitForTimeout(300);
    m=await measure('tariffs');
    assert(m.title.length>0,label+': the sheet names itself');
    assert(m.places.length>0&&m.places.every(p=>p.name&&p.price&&p.inside&&p.h>=44&&Math.abs(p.l-m.places[0].l)<=1&&Math.abs(p.r-m.places[0].r)<=1),label+': one line for each place, with its name and price '+JSON.stringify(m.places));
    assert(m.docOverflow<=0&&m.bodyOverflow<=1,label+': Charging profiles has no horizontal overflow '+JSON.stringify(m));
    await nav.close(page);
  };
  await check(1440,'desktop 1440');
  await check(320,'phone 320');
  await page.setViewportSize({width:1440,height:1050});
  console.log('PASS: Charger Setup and Charging profiles fit their sheets at 1440 and 320 px, with sheet padding, one line for each place and no sideways overflow.');
};
