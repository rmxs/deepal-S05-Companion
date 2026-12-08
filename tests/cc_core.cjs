/* Control Center core flow: the parts of the old Classic-panel block in test_browser.cjs that checked the card profile
   controls, the live preview and the charging profiles.

   Card & appearance (the canonical settings widget with the real preview beside it), the profile controls, save ownership,
   profile duplication and the tariffs sheet. Every step goes through the Control Center's own navigation. */
const assert = require('assert');
const cc = require('./cc_nav.cjs');

module.exports = async page => {
  const panel = page.locator('deepal-companion-panel');

  /* --- Card & appearance: one editable profile field, its actions beneath, and the preview beside the editor. --- */
  await cc.studio(page);
  assert.equal(await panel.locator('[data-studio="view"]').count(), 1, 'One card profile picker');
  assert.equal(await panel.locator('[data-studio="name"]').count(), 1, 'One editable card profile name');
  assert.equal(await panel.locator('.profile-controls [data-action="rename"]').count(), 0, 'No legacy inline rename action');
  const edit = await panel.locator('.studio-edit').boundingBox();
  const preview = await panel.locator('.studio-preview').boundingBox();
  const frame = await panel.locator('.studio-window').boundingBox();
  const card = await panel.locator('.studio-window deepal-companion-card').boundingBox();
  const studio = {
    beside: preview.x >= edit.x + edit.width - 1,
    clipped: await panel.locator('.studio-window').evaluate(node => getComputedStyle(node).overflow),
    fits: !!card && card.height > 0 && card.x + card.width <= frame.x + frame.width + 1 && card.x >= frame.x - 1 && card.y + card.height <= frame.y + frame.height + 1,
  };
  assert.equal(studio.beside, true, 'The live preview stays beside the editing column');
  assert.equal(studio.clipped, 'hidden', 'The preview window clips its card');
  assert.equal(studio.fits, true, 'The preview card sits inside its window');

  /* --- A settings widget saves to the profile it was opened for, not whichever profile is selected later. --- */
  const owner = await page.evaluate(() => {
    const host = document.querySelector('deepal-companion-panel'), before = { ...host.selected };
    host.settings.onPatch({ hero_space: 'airy' });
    return before;
  });
  await page.waitForFunction(owner => window.views[owner.view_id].hero_space === 'airy' && !document.querySelector('deepal-companion-panel').pending, owner);
  assert.notEqual(await page.evaluate(() => window.views.tablet.hero_space), 'airy', 'Detached settings must save to their original owner');
  await page.evaluate(() => document.querySelector('deepal-companion-panel').settings.onPatch({ hero_space: 'compact' }));
  await page.waitForFunction(() => window.views.mobile.hero_space === 'compact');

  /* --- Card profiles: duplicate creates a fourth profile through the studio's own action. --- */
  await panel.locator('[data-studio-action="duplicate"]').click();
  await page.waitForFunction(() => Object.keys(window.views).length === 4);
  await cc.close(page);

  /* --- Charging profiles: five stored locations, collapsed until opened; the free switch controls the price field. --- */
  await cc.open(page, 'tariffs');
  await panel.locator('.cc-profile').first().waitFor({ state: 'attached' });
  assert.equal(await panel.locator('.cc-profile').count(), 5, 'All five charging profiles are listed');
  assert.equal(await panel.locator('.cc-location-details[open]').count(), 0, 'Locations start collapsed');
  const work = panel.locator('.cc-profile[data-index="1"]');
  await work.locator('..').locator('summary').click();
  assert.equal(await work.locator('.cc-paid').isVisible(), false, 'A free profile hides its price');
  await work.locator('[name="free"]').uncheck();
  assert.equal(await work.locator('.cc-paid').isVisible(), true, 'A paid profile shows its price');
  /* The edit reaches the backend through the same costs path the Classic page used. */
  await page.waitForFunction(() => window.costs.profiles[1].free === false, null, { timeout: 15000 });
  /* A successful save raises the panel's status pill, which stays fixed and readable. */
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').message === 'Saved', null, { timeout: 15000 });
  assert.equal(await panel.locator('.status').evaluate(n => getComputedStyle(n).borderTopStyle), 'solid');
  assert.equal(await panel.locator('.status').evaluate(n => getComputedStyle(n).position), 'fixed');
  assert((await panel.locator('.status').textContent()).includes('Saved'), 'The save pill carries the save message');
  await work.locator('[name="free"]').check();
  assert.equal(await work.locator('.cc-paid').isVisible(), false, 'A free profile hides its price again');
  await page.waitForFunction(() => window.costs.profiles[1].free === true);
  await cc.close(page);
  console.log('PASS: Control Center card studio, profile ownership, duplicate and charging profiles.');
};
