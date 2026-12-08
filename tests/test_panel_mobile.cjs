const assert=require('assert');
/* The application on phones and desktop: the Card & Appearance Studio switches between Edit and Live preview on a phone and
   shows both side by side on desktop; the dock and the header stay inside the screen with every label fitting; the page
   scrolls fully above the fixed dock; the status toast sits above the dock. (The Classic folded-preview toggle, eight-tab bar,
   Start here hint and plain/boxed preview note belong to the retired pages: the hint is a recorded parity gap, see the audit.) */
module.exports=async page=>{
  const nav=require('./cc_nav.cjs'),panel=page.locator('deepal-companion-panel');
  const CC="document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')";
  const q=(width,height)=>page.setViewportSize({width,height}).then(()=>page.waitForTimeout(450));
  await nav.deep(page);await q(390,844);await nav.studio(page);
  const studio=()=>page.evaluate(()=>{const s=window.__dq('.studio'),e=window.__dq('.studio-edit'),p=window.__dq('.studio-preview'),r=n=>{const b=n.getBoundingClientRect();return {w:Math.round(b.width),h:Math.round(b.height),left:Math.round(b.left),top:Math.round(b.top),shown:getComputedStyle(n).display!=='none'&&b.height>0}};return {view:s.dataset.view,edit:r(e),preview:r(p)};});
  // Phones: the Studio starts on Edit; Live preview is one tap away and is the whole pane.
  let v=await studio();
  assert.ok(v.view==='edit'&&v.edit.shown&&!v.preview.shown,'the Studio starts on Edit on a phone '+JSON.stringify(v));
  await page.evaluate(()=>window.__dq('[data-studio-view="preview"]').click());await page.waitForTimeout(500);
  v=await studio();assert.ok(v.view==='preview'&&v.preview.shown&&v.preview.h>200&&!v.edit.shown,'Live preview opens as its own pane '+JSON.stringify(v));
  await page.evaluate(()=>window.__dq('[data-studio-view="edit"]').click());await page.waitForTimeout(300);
  v=await studio();assert.ok(v.view==='edit'&&v.edit.shown,'Edit comes back '+JSON.stringify(v));
  // Desktop: both are shown side by side.
  await q(1440,1050);v=await studio();
  assert.ok(v.edit.shown&&v.preview.shown&&v.preview.left>v.edit.left,'desktop shows the settings and the preview side by side '+JSON.stringify(v));
  await nav.close(page);
  // The dock and header stay inside the viewport; the page scrolls fully above the fixed dock (portrait, and a phone held sideways).
  for(const [w,h] of [[320,640],[360,740],[390,844],[430,932],[720,360]]){
    await q(w,h);
    const lay=await page.evaluate(`(()=>{const c=${CC},r=c.shadowRoot,R=e=>e.getBoundingClientRect(),vw=innerWidth,inside=e=>{const b=R(e);return b.left>=-0.5&&b.right<=vw+0.5&&b.width>0;};
      const dock=r.querySelector('.dock'),tabs=[...dock.querySelectorAll('button')],head=[...document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('header>button,header>ha-icon')].filter(e=>R(e).width>0);
      const box=c.scroller();box.scrollTop=1e7;const last=[...r.querySelectorAll('.cc-grid>*,.cc-body>*')].filter(e=>R(e).height>0).pop();
      return {shown:getComputedStyle(dock).display!=='none',tabs:tabs.length,tabsIn:tabs.every(inside),fit:tabs.every(b=>b.scrollWidth<=b.clientWidth+1),touch:tabs.every(b=>R(b).height>=44),headIn:head.every(inside),credit:(()=>{const e=document.querySelector('deepal-companion-panel').shadowRoot.querySelector('header .app-credit');return e.scrollWidth<=e.clientWidth+1;})(),gap:Math.round(R(dock).top-R(last).bottom),fixed:getComputedStyle(dock).position==='fixed'};})()`);
    if(!lay.shown)continue; /* the dock is a phone control; wider screens use the header tabs */
    assert.ok(lay.tabs===3&&lay.tabsIn&&lay.fit&&lay.touch&&lay.headIn&&lay.credit,'dock and header controls fit at '+w+'x'+h+' '+JSON.stringify(lay));
    assert.ok(!lay.fixed||lay.gap>=0,'content ends above the dock at '+w+'x'+h+' '+JSON.stringify(lay));
  }
  // The status toast sits at the bottom edge, above the dock on phones.
  await q(390,844);
  const toast=await page.evaluate(`(()=>{const c=${CC};document.querySelector('deepal-companion-panel').status('Saved','success');const t=c.shadowRoot.querySelector('.cc-toast'),d=c.shadowRoot.querySelector('.dock');const b=t.getBoundingClientRect(),n=d.getBoundingClientRect();return {top:Math.round(b.top),bottom:Math.round(b.bottom),dockTop:Math.round(n.top),shown:!t.hidden};})()`);
  assert.ok(toast.shown&&toast.bottom<=toast.dockTop,'the toast sits above the dock '+JSON.stringify(toast));
  await page.evaluate(()=>document.querySelector('deepal-companion-panel').status(''));
  await q(1440,1050);
  console.log('PASS: Studio Edit/Live preview on phones and side by side on desktop, dock and header fit, content above the dock, toast above the dock.');
};
