const assert=require('assert');
/* Regression: creating a card profile in the panel stores a human-readable name ("New profile"), and existing profile names stay as they are.
   Run: PROFILE_CREATE_ONLY=1 node tests/test_browser.cjs */
module.exports=async page=>{
  const panel=page.locator('deepal-companion-panel');
  await page.waitForFunction(()=>document.querySelector('deepal-companion-panel').vehicles?.length>0);
  await panel.evaluate(root=>{if(!root.profileOpen)root.shadowRoot.querySelector('.profile-toggle-row')?.click();}); // the Profile box starts folded on a phone
  await panel.locator('[data-action="create"]').first().waitFor({state:'visible'});
  const before=await page.evaluate(()=>({...window.viewNames}));
  await panel.locator('[data-action="create"]').first().click();
  await page.waitForFunction(b=>Object.entries(window.viewNames||{}).some(([id,name])=>!(id in b)&&name==='New profile'),before);
  const after=await page.evaluate(()=>({...window.viewNames}));
  const created=Object.keys(after).filter(id=>!(id in before)); // earlier modules in the default flow may already have made "new…" ids (e.g. a copy)
  assert.deepEqual(created.map(id=>after[id]),['New profile']);
  for(const [id,name] of Object.entries(before)) assert.equal(after[id],name,'existing profile name changed: '+id);
};
