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

  /* One choice reaches the preview up to three times (at once, with the answer, after the save): it is built once. The next choice shows too. */
  const builds = await panel.evaluate(async root => {
    const card = root.preview, build = card._build, was = root.config.button_layout || 'split', out = []; let n = 0;
    card._build = function (...a) { n++; return build.apply(this, a); };
    for (const value of [was === 'grid' ? 'split' : 'grid', was]) { n = 0; root.settings._emit({ button_layout: value }); await new Promise(r => setTimeout(r, 50)); while (root.pending) await new Promise(r => setTimeout(r, 20)); await new Promise(r => setTimeout(r, 100)); out.push([n, card._c.button_layout === value]); }
    delete card._build; return out;
  });
  assert.deepEqual(builds, [[1, true], [1, true]], 'Each choice builds the preview once');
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

  for (const style of ['above', 'beside', 'split', 'icons']) { await emit({ charge_style: style }); assert(await panel.evaluate((root, style) => root.preview._el.chgbox.classList.contains(style), style)); }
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
  /* The other preview states: each shows its state on the card and changes nothing outside the preview. */
  await mode('unlocked'); assert.equal(await panel.evaluate(root => root.preview._vehicle().unlocked), true, 'Unlocked preview');
  await mode('windows'); assert(await panel.evaluate(root => root.preview._vehicle().open.length >= 4), 'Windows open preview');
  await mode('heating'); assert.equal(await panel.evaluate(root => root.preview._climateIsOn() && root.preview._s('climate.cabin_climate') === 'heat'), true, 'Heating preview');
  await mode('low-battery'); assert.equal(await panel.evaluate(root => root.preview._n('sensor.battery_level')), 12, 'Low battery preview');
  await mode('offline'); assert.equal(await panel.evaluate(root => root.preview._offline()), true, 'Offline preview');
  await mode('service-due'); assert.equal(await panel.evaluate(root => root.preview._maintenance().status), 'overdue', 'Service overdue preview');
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
  /* the same through the card's own buttons, whatever each one does */
  const pressed = await panel.evaluate(async root => { const card = root.preview, out = { keys: [], confirmed: 0 };
    for (const id of ['lock', 'windows', 'trunk', 'flash', 'honk', 'find', 'climate']) { const b = card.shadowRoot.querySelector(`.actions [data-id="${id}"]`); if (!b) continue; out.keys.push(id); b.click(); await new Promise(r => setTimeout(r, 60)); const yes = card.shadowRoot.querySelector('[data-sheet="yes"]'); if (yes) { out.confirmed++; yes.click(); await new Promise(r => setTimeout(r, 60)); } card._closeSheet?.(); }
    return out; });
  assert(pressed.keys.length >= 6 && pressed.confirmed >= 6, 'The command buttons were really pressed and confirmed ' + JSON.stringify(pressed));
  assert.equal(await page.evaluate(() => window.serviceCalls.length), 0, 'No button of the preview sends a command to the car');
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

  /* Round 3 margins: both settings default to None; the Studio shows the effective choice, the preview and the open
     Control Center sheet follow it on a phone, the two settings are independent, and invalid stored values fall back to None. */
  await page.evaluate(async () => {
    delete window.views.mobile.card_padding; delete window.views.mobile.popup_padding;
    await document.querySelector('deepal-companion-panel').loadConfig();
  });
  const marginWidget = panel.locator('deepal-companion-settings');
  await marginWidget.locator('[data-tab="advanced"]').click();
  await page.waitForFunction(() => !document.querySelector('deepal-companion-panel').settings._tabLoading);
  const selectedMargins = () => marginWidget.evaluate(el => {
    const on = key => [...el.shadowRoot.querySelectorAll('[data-sset^="' + key + '|"]')].filter(n => n.classList.contains('on')).map(n => n.dataset.sset.split('|')[1]);
    return { card: on('card_padding'), popup: on('popup_padding') };
  });
  assert.deepEqual(await selectedMargins(), { card: ['none'], popup: ['none'] }, 'Studio shows None as the default for both margins');
  const clickMargin = key => marginWidget.evaluate((el, key) => {
    const button = [...el.shadowRoot.querySelectorAll('[data-sset]')].find(n => n.dataset.sset === key);
    if (!button) return false; button.click(); return true;
  }, key);
  const marginPreview = () => panel.evaluate(root => {
    const card = root.preview, hc = card._el.card;
    return { card: card._c.card_padding, popup: card._c.popup_padding, pad: hc.dataset.pad, ppad: hc.dataset.ppad };
  });
  const cardBox = () => panel.evaluate(root => { const cs = getComputedStyle(root.preview._el.card); return { padLeft: cs.paddingLeft, gap: cs.rowGap }; });
  const keepViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(100);
  assert.deepEqual(await marginPreview(), { card: 'none', popup: 'none', pad: 'none', ppad: 'none' }, 'A profile without margin settings uses None');
  assert.deepEqual(await cardBox(), { padLeft: '0px', gap: '8px' }, 'Card margins None: no padding, 8 px gap');
  assert(await clickMargin('popup_padding|normal'), 'Popup margins Normal control exists');
  await page.waitForFunction(() => window.views.mobile.popup_padding === 'normal' && !document.querySelector('deepal-companion-panel').pending);
  assert.deepEqual(await marginPreview(), { card: 'none', popup: 'normal', pad: 'none', ppad: 'normal' }, 'Popup margins change only the popup choice');
  assert.equal(await panel.evaluate(root => root.shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet').dataset.ppad), 'normal', 'The open Control Center sheet follows Popup margins');
  assert.equal(await panel.evaluate(root => getComputedStyle(root.shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .sh-body')).paddingLeft), '17px', 'Normal margin body padding (18 px with the border)');
  assert(await clickMargin('card_padding|half'), 'Card margins Half control exists');
  await page.waitForFunction(() => window.views.mobile.card_padding === 'half' && !document.querySelector('deepal-companion-panel').pending);
  assert.deepEqual(await marginPreview(), { card: 'half', popup: 'normal', pad: 'half', ppad: 'normal' }, 'Card and popup margins are independent');
  assert.deepEqual(await cardBox(), { padLeft: '7px', gap: '12px' }, 'Card margins Half: 7 px padding, 12 px gap');
  assert(await clickMargin('card_padding|normal'), 'Card margins Normal control exists');
  await page.waitForFunction(() => window.views.mobile.card_padding === 'normal' && !document.querySelector('deepal-companion-panel').pending);
  assert.deepEqual(await cardBox(), { padLeft: '14px', gap: '16px' }, 'Card margins Normal: 14 px padding, 16 px gap');
  assert.deepEqual(await selectedMargins(), { card: ['normal'], popup: ['normal'] }, 'Studio shows the chosen segments');
  await page.evaluate(async () => { window.views.mobile.card_padding = 'wide'; window.views.mobile.popup_padding = null; await document.querySelector('deepal-companion-panel').loadConfig(); });
  await page.waitForFunction(() => { const s = document.querySelector('deepal-companion-panel').settings; return s._cfg?.card_padding === 'none' && s._cfg?.popup_padding === 'none'; });
  assert.deepEqual(await selectedMargins(), { card: ['none'], popup: ['none'] }, 'An invalid stored margin shows None in the Studio');
  assert.deepEqual(await marginPreview(), { card: 'none', popup: 'none', pad: 'none', ppad: 'none' }, 'An invalid stored margin falls back to None');
  assert.deepEqual(await page.evaluate(() => ({ card: window.views.mobile.card_padding, popup: window.views.mobile.popup_padding })), { card: 'wide', popup: null }, 'Invalid stored values are not rewritten');
  await page.evaluate(async () => { delete window.views.mobile.card_padding; delete window.views.mobile.popup_padding; await document.querySelector('deepal-companion-panel').loadConfig(); });
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').preview._c?.popup_padding === 'none');
  /* Round 4 F4: card_padding and popup_padding resolve the highest-priority valid value (local > YAML > None);
     an invalid higher-priority value never erases a valid lower-priority one, and invalid stored values stay as stored. */
  const spacing = await page.evaluate(async () => {
    const UI = window.__DEEPAL_COMPANION_UI, panel = document.querySelector('deepal-companion-panel');
    const model = JSON.parse(JSON.stringify(panel.preview._yaml));
    model.prefix = 'spacingtest'; delete model.card_padding; delete model.popup_padding;
    const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:-9999px;top:0;width:900px'; document.body.append(host);
    const table = [
      { yaml: 'half', local: 'wide', expected: 'half' },
      { yaml: 'normal', local: 'wide', expected: 'normal' },
      { yaml: 'half', local: 'none', expected: 'none' },
      { yaml: 'wide', local: 'normal', expected: 'normal' },
      { yaml: 'wide', local: 'wide', expected: 'none' },
      { expected: 'none' }
    ];
    const out = [];
    try {
      for (const key of ['card_padding', 'popup_padding']) for (const row of table) {
        localStorage.removeItem('deepal-s05-card:spacingtest');
        const cfg = { ...model }; delete cfg[key]; if ('yaml' in row) cfg[key] = row.yaml;
        const card = UI.preview(window.testHass, { vehicle_id: 'car', view_id: 'mobile' }, cfg);
        card.id = 'spacing-case'; host.append(card); card._force();
        if ('local' in row) card._patch({ [key]: row.local });
        await new Promise(r => setTimeout(r, 20)); card._force();
        const datasetKey = key === 'card_padding' ? 'pad' : 'ppad';
        out.push({ key, row, effective: card._c[key], rendered: card._el?.card?.dataset[datasetKey], yamlKept: card._yaml[key], localKept: (card._local || {})[key], stored: window.views.mobile[key] });
        card.remove();
      }
      localStorage.removeItem('deepal-s05-card:spacingtest');
    } finally { host.remove(); }
    return out;
  });
  for (const item of spacing) {
    const label = item.key + ' default/YAML/local ' + JSON.stringify(item.row);
    assert.equal(item.effective, item.row.expected, 'F4 precedence: ' + label);
    assert.equal(item.rendered, item.row.expected, 'F4 rendered card dataset: ' + label);
    if ('yaml' in item.row) assert.equal(item.yamlKept, item.row.yaml, 'F4 does not rewrite an invalid stored YAML value: ' + label);
    if ('local' in item.row) assert.equal(item.localKept, item.row.local, 'F4 does not rewrite an invalid stored local value: ' + label);
  }
  assert.deepEqual(await page.evaluate(() => ({ card: window.views.mobile.card_padding ?? null, popup: window.views.mobile.popup_padding ?? null })), { card: null, popup: null }, 'F4 saved profile values stay unchanged by precedence resolution');
  await page.setViewportSize(keepViewport || { width: 1280, height: 900 });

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
