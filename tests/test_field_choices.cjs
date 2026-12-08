const assert=require('assert');
module.exports=async page=>{
  const panel=page.locator('deepal-companion-panel');
  /* The custom dropdown (deepal-companion-choice) is a shared component. It is tested on its own fixed surface: inside a
     scrolling Control Center sheet any layout scroll closes an open list by design (the "Scrolling an ancestor closes the
     dropdown" rule below), which would make a pointer test of the list itself flaky. */
  await page.evaluate(()=>{document.querySelector('#choice-fixture')?.remove();const host=document.createElement('div');host.id='choice-fixture';host.style.cssText='position:fixed;left:48px;top:96px;width:260px;z-index:2147483000;background:Canvas;padding:8px';
    host.innerHTML='<select name="fx_location"><option value="">All locations</option><option value="__unset__">Not set</option><option value="home">Home</option><option value="work">Work</option><option value="free">Free</option></select>';document.body.append(host);window.__DEEPAL_COMPANION_UI.enhanceChoices(host,window.testHass);});
  const choice=page.locator('#choice-fixture deepal-companion-choice'),button=choice.locator('.field');
  await choice.waitFor({state:'attached'});assert.equal(await choice.count(),1,'the select is the shared dropdown');
  await button.click();assert.equal(await choice.locator('.menu').evaluate(n=>n.matches(':popover-open')),true);
  const names=await choice.getByRole('option').allTextContents();assert.deepEqual(names,['All locations','Not set','Home','Work','Free'],'the dropdown lists every option');
  await choice.getByRole('option',{name:'Home',exact:true}).click();
  assert.equal(await page.locator('#choice-fixture select').inputValue(),'home','the native select follows the choice');assert.equal(await button.textContent(),'Home','the chosen option is shown on the button');
  assert.equal(await choice.locator('.menu').evaluate(n=>n.matches(':popover-open')),false,'picking an option closes the list');
  await button.focus();await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');
  assert.equal(await choice.locator('.menu').evaluate(n=>n.matches(':popover-open')),false);
  await button.click();await choice.locator('.menu').evaluate(menu=>menu.dispatchEvent(new Event('scroll')));assert.equal(await choice.locator('.menu').evaluate(n=>n.matches(':popover-open')),true,'Scrolling the option list keeps it open');
  await page.evaluate(()=>window.dispatchEvent(new Event('scroll')));assert.equal(await choice.locator('.menu').evaluate(n=>n.matches(':popover-open')),false,'Scrolling an ancestor closes the dropdown');
  for(const width of [1440,430,360]){await page.setViewportSize({width,height:900});await button.click();const fits=await choice.locator('.menu').evaluate(n=>{const r=n.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;});assert(fits,'Choice menu overflows at '+width);await page.keyboard.press('Escape');}
  await page.setViewportSize({width:1440,height:1050});
  await page.evaluate(()=>document.querySelector('#choice-fixture')?.remove());
  /* the same component inside the Sessions workspace: it is the location filter there */
  await require('./cc_nav.cjs').legacy(page,'history');
  await panel.locator('[name=session_location]').waitFor({state:'attached'});
  assert.equal(await panel.locator('[name=session_location]').locator('..').locator('deepal-companion-choice').count(),1,'the Sessions location filter uses the shared dropdown');
  await require('./cc_nav.cjs').close(page);
  console.log('PASS: shared dropdown pointer and keyboard selection, scroll behaviour and mobile popover bounds; the Sessions filter uses it.');
};
