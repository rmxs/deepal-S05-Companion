const assert = require('assert');
/* Classic panel retirement: the Control Center is the only application. Every old page address opens its workspace inside it,
   is rewritten in place (no extra history entry), survives a reload, and an unknown address falls back to the Overview.
   All requests are mocked; nothing reaches a car, a charger or a phone. */
module.exports = async page => {
  const C = `document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')`;
  const ev = code => page.evaluate(code);
  const routes = [
    ['#card', 'card'], ['#settings', 'card'], ['#charging', 'tariffs'], ['#charging-profiles', 'tariffs'], ['#chargers', 'tariffs'],
    ['#charger', 'charger-setup'], ['#charger-limit', 'charger-setup'], ['#costs', 'sessions'], ['#sessions', 'sessions'], ['#history', 'sessions'],
    ['#history/battery', 'battery-history'], ['#notifications', 'alerts'], ['#preconditioning', 'schedules'], ['#preconditioning/notifications', 'schedules'],
    ['#logs', 'activity'], ['#maintenance', 'maintenance'], ['#health', 'diagnostics']
  ];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
    for (const [hash, kind] of routes) {
      const before = await ev('history.length');
      await ev(`(()=>{const c=${C};c.closeSheet(false,false,true);window.calls.length=0;})()`);
      await ev(`location.hash=${JSON.stringify(hash)}`);
      const sheet = kind; /* Battery history is its own workspace */
      await page.waitForFunction(`(${C}).sheetOpen&&(${C}).sheetKind===${JSON.stringify(sheet)}`, null, { timeout: 8000 }).catch(async e => { console.error(width, hash, await ev(`({kind:(${C}).sheetKind,open:(${C}).sheetOpen,hash:location.hash})`)); throw e; });
      assert.equal(await ev('document.querySelector("deepal-companion-panel").mode'), 'control-center', width + ' ' + hash + ': stays in the Control Center');
      assert.equal(await ev('location.hash'), '#control-center/' + kind, width + ' ' + hash + ': the address is rewritten to the workspace');
      assert.ok(await ev('history.length') <= before + 1, width + ' ' + hash + ': at most the one entry the link itself added');
      assert.equal(await ev('document.querySelector("deepal-companion-panel").shadowRoot.querySelectorAll("nav").length'), 0, 'no Classic menu is rendered');
      assert.equal(await ev(`window.calls.filter(c=>/_set$|_patch$|_save$|_delete$|_test$|command|service/.test(c.op||'')).length`), 0, width + ' ' + hash + ': opening a route writes nothing');
    }
    await ev(`(${C}).closeSheet(false,false,true)`);
    assert.equal(await ev('location.hash'), '#control-center', width + ': closing a workspace restores the plain address');
  }
  /* unknown address: safe Overview */
  await ev(`location.hash='#nonsense'`);
  await page.waitForFunction(`location.hash==='#control-center'`);
  assert.equal(await ev(`(${C}).view`), 'overview', 'an unknown address falls back to the Overview');
  assert.equal(await ev(`(${C}).sheetOpen`), false, 'and opens no workspace');
  /* a deep link survives a reload: a fresh panel started on the old address opens the workspace */
  for (const [hash, kind] of [['#card', 'card'], ['#sessions', 'sessions'], ['#notifications', 'alerts']]) {
    await ev(`(()=>{document.querySelector('deepal-companion-panel').remove();history.replaceState(null,'',location.pathname+location.search+${JSON.stringify(hash)});const panel=document.createElement('deepal-companion-panel');document.querySelector('#panel').append(panel);panel.hass=window.testHass;})()`);
    await page.waitForFunction(`(${C})&&(${C}).sheetOpen&&(${C}).sheetKind===${JSON.stringify(kind)}`, null, { timeout: 15000 });
    assert.equal(await ev('location.hash'), '#control-center/' + kind, hash + ': reload keeps the workspace');
    assert.equal(await ev('document.querySelectorAll("deepal-companion-panel").length'), 1, 'one panel');
    await ev(`(${C}).closeSheet(false,false,true)`);
  }
  /* Health is a primary destination beside Overview and Settings */
  await page.evaluate(`(${C}).shadowRoot.querySelector('.dock [data-act="open:diagnostics"]').click()`);
  await page.waitForFunction(`(${C}).sheetKind==='diagnostics'`);
  await ev(`(${C}).closeSheet(false,false,true)`);
  /* Notification language moved into the Alert Center (Delivery) with its own save */
  await ev(`window.notificationLanguage='auto';window.testHass.user.is_admin=true;(${C}).open('alerts')`);
  await page.waitForFunction(`!!(${C}).shadowRoot.querySelector('.cc-sheet [data-ac-tab="delivery"], .cc-sheet [data-ac-set="tab"]')||true`);
  await ev(`(()=>{const b=[...(${C}).shadowRoot.querySelectorAll('.cc-sheet [data-ac-tab]')].find(x=>x.dataset.acTab==='delivery');b?.click();})()`);
  await page.waitForFunction(`!!(${C}).shadowRoot.querySelector('.cc-sheet select[data-ac-lang]')`, null, { timeout: 8000 });
  await ev(`(()=>{window.calls.length=0;const s=(${C}).shadowRoot.querySelector('.cc-sheet select[data-ac-lang]');s.value='de';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await page.waitForFunction(`window.notificationLanguage==='de'`);
  await ev(`(${C}).closeSheet(false,false,true);window.notificationLanguage='auto'`);
};
