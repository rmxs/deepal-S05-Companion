const assert=require('assert');
/* Navigation of the single application: one dock (Overview, Settings, Health), no panel menu, the product credit, the
   configured palette, and a predictable Back/Forward through the workspace addresses. Old page addresses are covered
   by test_classic_routes.cjs. Mocked backend only. */
module.exports=async page=>{
  const nav=require('./cc_nav.cjs');
  await page.setViewportSize({width:1440,height:1050});
  const panel=page.locator('deepal-companion-panel');
  await nav.ready(page);await nav.close(page);
  const CC="document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')";
  assert.equal(new URL(page.url()).hash,'#control-center','the application starts on the Control Center address');
  assert.equal(await panel.locator('nav [data-mode]').count(),0,'the panel has no menu of its own');
  assert.deepEqual(await page.evaluate(`[...(${CC}).shadowRoot.querySelectorAll('.dock button')].map(b=>b.dataset.act)`),['view:overview','view:settings','open:diagnostics'],'one dock: Overview, Settings, Health');
  assert.equal(await page.evaluate(`(${CC}).shadowRoot.querySelectorAll('.dock button ha-icon[aria-hidden=true]').length`),3,'every destination has a decorative icon');
  for(const width of [320,360,390,768,1440]){await page.setViewportSize({width,height:1050});assert(await page.evaluate(`(()=>{const d=(${CC}).shadowRoot.querySelector('.dock');return d.scrollWidth<=d.clientWidth+1&&[...d.children].every(b=>b.scrollWidth<=b.clientWidth+1)})()`),'Navigation labels fit at '+width);}
  await page.setViewportSize({width:1440,height:1050});
  const version=require('../custom_components/deepal_companion/manifest.json').version;
  assert.equal(await panel.locator('header .app-credit').textContent(),`v${version} · Made with ♥ in Greece · L.K.`);
  const palette=await page.evaluate(()=>{const node=document.createElement('div');window.__DEEPAL_COMPANION_UI.applyPalette(node,{lvl_green:'#11aa22',lvl_yellow:'#ddcc33',lvl_red:'#bb4422'});return ['ok','warn','bad'].map(key=>node.style.getPropertyValue('--companion-'+key));});
  assert.deepEqual(palette,['17,170,34','221,204,51','187,68,34']);
  /* an address opens its workspace, Back returns to the plain address and closes it, Forward opens it again */
  const open=()=>page.evaluate(`(${CC}).sheetOpen?(${CC}).sheetKind:null`);
  await page.evaluate(()=>{location.hash='#sessions';});
  await page.waitForFunction(`(${CC}).sheetOpen&&(${CC}).sheetKind==='sessions'`);
  assert.equal(new URL(page.url()).hash,'#control-center/sessions');
  await page.evaluate(()=>history.back());
  await page.waitForFunction(`!(${CC}).sheetOpen`);assert.equal(new URL(page.url()).hash,'#control-center','Back returns to the plain address and closes the workspace');
  await page.evaluate(()=>history.forward());
  await page.waitForFunction(`(${CC}).sheetOpen&&(${CC}).sheetKind==='sessions'`);assert.equal(await open(),'sessions','Forward opens the workspace again');
  await nav.close(page);
  assert.equal(new URL(page.url()).hash,'#control-center','closing a workspace restores the plain address');
  console.log('PASS: one dock, no panel menu, credit, palette, and predictable Back/Forward through workspace addresses.');
};
