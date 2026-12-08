/* Card & appearance preview: the profile rename, the one-second settings loading with the shared loader, the simulated
   vehicle states (charging, styles, alerts, doors), the tap-isolation that keeps the demo off the real car, and the card
   section order and hiding. Runs inside the Control Center's Card & appearance sheet. */
const assert = require('assert');
const cc = require('./cc_nav.cjs');
module.exports = async page => {
  const panel = page.locator('deepal-companion-panel');
  const mode = async value => {
    await panel.locator('[data-studio="mode"]').selectOption(value);
    await page.waitForFunction(value => document.querySelector('deepal-companion-panel').previewMode === value, value);
  };
  const emit = async patch => { await panel.evaluate((root, patch) => root.settings._emit(patch), patch); await page.waitForFunction(() => !document.querySelector('deepal-companion-panel').pending); };

  await cc.studio(page);

  /* The card profile name saves on blur through the studio's own field. */
  await panel.locator('[data-studio="name"]').fill('Everyday');
  await panel.locator('[data-studio="name"]').blur();
  await page.waitForFunction(() => window.viewNames.mobile === 'Everyday' && !document.querySelector('deepal-companion-panel').pending);
  assert.equal(await panel.locator('[data-studio-action="rename"]').count(), 0);
  /* Renaming reloads the panel's profile list, which remounts the Control Center: reopen Card & appearance. */
  await cc.studio(page);
  assert.equal(await panel.locator('[data-studio="name"]').inputValue(), 'Everyday', 'The saved name reloads in the studio');

  const stylesheet = await panel.evaluate(root => { window.savedPanelStylesheet = root.shadowRoot.querySelector('link'); return !!window.savedPanelStylesheet; });
  assert(stylesheet);
  const baseline = await panel.evaluate(root => JSON.parse(JSON.stringify(root.preview._c)));

  /* Settings navigation keeps the shared animated loader for at least a second. */
  const started = Date.now();
  await panel.locator('deepal-companion-settings [data-tab="look"]').click();
  await panel.locator('deepal-companion-settings .settings-loading').waitFor();
  assert(await panel.locator('.settings-loading .ldr').evaluate(node => getComputedStyle(node).display !== 'none'), 'Settings use the shared loader');
  await page.waitForFunction(() => !document.querySelector('deepal-companion-panel').settings._tabLoading);
  assert(Date.now() - started >= 950, 'Settings navigation must show at least one second of loading');

  await mode('ac');
  assert.equal(await panel.evaluate(root => root.preview._vehicle().charging), true);
  assert.equal(await panel.evaluate(root => root.preview._el.charge.hidden), baseline.hidden.includes('charge'));
  assert.equal(await panel.evaluate(root => root.preview._el.charge.textContent.includes('16 A')), true);
  assert.equal(await page.evaluate(() => window.testHass.states['sensor.s05_ac_charge_current'].state), '0', 'Demo must not mutate real states');
  await panel.evaluate(root => { const card = root.preview; window.chargingFlowNode = card._el.stats.querySelector('.fp'); window.chargingAnimation = window.chargingFlowNode.getAnimations().find(a => a.animationName === 'ds-chgflow'); });
  await page.waitForTimeout(300);
  const smooth = await panel.evaluate(root => { const card = root.preview, stamp = card._obj('lock.doors').last_changed, before = window.chargingAnimation.currentTime; for (let i = 0; i < 8; i++) root.hass = { ...window.testHass }; card._force(); return { same: window.chargingFlowNode === card._el.stats.querySelector('.fp'), sameTime: stamp === card._obj('lock.doors').last_changed, progress: window.chargingAnimation.currentTime >= before }; });
  assert(smooth.same && smooth.sameTime && smooth.progress, 'Unrelated HA updates must not recreate or restart the charging flow');
  const changedMarkup = await panel.evaluate(root => { const card = root.preview, a = card._el.stats.querySelector('.fp').getAnimations().find(a => a.animationName === 'ds-chgflow'), before = a.currentTime; card._tpend = 23; card._force(); const after = card._el.stats.querySelector('.fp').getAnimations().find(a => a.animationName === 'ds-chgflow').currentTime; card._tpend = undefined; return after >= before - 20; });
  assert(changedMarkup, 'A changed tile must preserve the running charging animation phase');

  for (const style of ['line', 'text', 'big', 'beside']) { await emit({ charge_style: style }); assert(await panel.evaluate((root, style) => root.preview._el.chgbox.classList.contains(style), style)); }
  await emit({ hidden: [...baseline.hidden, 'charge'] });
  assert.equal(await panel.evaluate(root => root.preview._el.charge.hidden), true);
  assert.equal(await panel.evaluate(root => root.preview._el.chgbox.hidden), false, 'Hiding the separate charging section keeps the selected text on the image');
  await emit({ hidden: baseline.hidden });

  await mode('dc'); assert.equal(await panel.evaluate(root => root.preview._el.charge.textContent.includes('120 A')), true);
  await mode('plugged'); assert.equal(await panel.evaluate(root => root.preview._vehicle().plugged && !root.preview._vehicle().charging), true);
  await mode('climate'); assert.equal(await panel.evaluate(root => root.preview._climateIsOn()), true, 'Climate simulation must override the binary climate sensor');
  await mode('parked'); assert.equal(await panel.evaluate(root => root.preview._climateIsOn()), false);
  await mode('doors');
  assert.equal(await panel.evaluate(root => ['front_left_door', 'front_right_door', 'rear_left_door', 'rear_right_door', 'hood', 'trunk'].every(key => root.preview._s('binary_sensor.' + key) === 'on')), true, 'All doors, bonnet and boot must open in the simulation');
  assert.equal(await panel.evaluate(root => root.preview._s('cover.trunk')), 'open');
  assert.equal(await page.evaluate(() => window.testHass.states['binary_sensor.s05_front_left_door'].state), 'off', 'Opening simulation must not mutate the real car');

  await emit({ diag: null });
  assert.equal(await panel.evaluate(root => root.preview._el.diag.querySelectorAll('.diag-item').length), 0);
  assert.equal(await panel.evaluate(root => root.preview._el.dgb.querySelectorAll('.bdg').length), 0);
  await mode('alerts'); assert.equal(await panel.evaluate(root => root.preview._el.dgb.querySelector('.bdg')?.textContent), '2');
  await emit({ order: ['costs', ...baseline.order.filter(key => key !== 'costs')] }); assert.equal(await panel.evaluate(root => root.preview._el.costs.style.order), '0');
  await emit({ hidden: [...baseline.hidden, 'costs'] }); assert.equal(await panel.evaluate(root => root.preview._el.costs.hasAttribute('data-off')), true);
  await emit({ hidden: baseline.hidden, order: baseline.order });

  /* Taps stay off until the admin allows them: the demo never reaches a real service, and never touches the car. */
  assert.equal(await panel.evaluate(root => root.preview.inert), true);
  await panel.locator('[data-studio="clicks"]').check();
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').preview.inert === false);
  await mode('parked');
  await panel.evaluate(async root => root.preview._hass.callService('lock', 'unlock', { entity_id: 'lock.s05_doors' }));
  assert.equal(await panel.evaluate(root => root.preview._hass.states['lock.s05_doors'].state), 'unlocked');
  assert.equal(await page.evaluate(() => window.testHass.states['lock.s05_doors'].state), 'locked');
  assert.equal(await page.evaluate(() => window.serviceCalls.length), 0, 'Interactive demo must not call vehicle services');
  /* The studio preview is read-only; the sheet saves through the panel's own patch path, the same one every editor uses. */
  await panel.evaluate(root => root.patch({ card_padding: 'half' }));
  await page.waitForFunction(() => window.views.mobile.card_padding === 'half' && !document.querySelector('deepal-companion-panel').pending);
  /* The save reloads the profile, which remounts the Control Center: reopen Card & appearance, then check the warning. */
  await cc.studio(page);
  await mode('live');
  assert((await panel.locator('.studio-note').first().textContent()).includes('affect your vehicle'), 'The live preview says taps affect the vehicle');
  const clicks = panel.locator('[data-studio="clicks"]');
  if (!(await clicks.isChecked())) await clicks.check();
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').previewClicks === true);
  await clicks.uncheck();
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').previewClicks === false);
  assert.equal(await panel.evaluate(root => root.preview.inert), true, 'Taps off leaves the preview inert');
  assert.equal(await panel.evaluate(async root => { try { await root.preview._hass.callService('lock', 'unlock', { entity_id: 'lock.s05_doors' }); return false; } catch (_) { return true; } }), true);
  await emit({ charge_style: baseline.charge_style, diag: baseline.diag, card_padding: baseline.card_padding });

  /* Hiding a card section must not change the preview width. */
  const imageWidth = await panel.evaluate(root => root.preview.getBoundingClientRect().width);
  for (const section of ['actions', 'hero', 'info', 'stats', 'charge']) {
    await emit({ hidden: [...baseline.hidden, section] }); await page.waitForTimeout(100);
    const compactWidth = await panel.evaluate(root => root.preview.getBoundingClientRect().width);
    assert(Math.abs(compactWidth - imageWidth) < 2, 'Toggling ' + section + ' must not change preview width');
  }
  await emit({ hidden: baseline.hidden }); await page.waitForTimeout(100);
  await panel.evaluate(root => root.settings._setTab('layout'));
  assert.equal(await panel.evaluate(root => root.shadowRoot.querySelector('link') === window.savedPanelStylesheet), true, 'Navigation must retain the loaded stylesheet');
  console.log('PASS: profile rename on blur; one-second loading; simulated charging/styles/alerts; preview tap isolation; card section controls.');
};
