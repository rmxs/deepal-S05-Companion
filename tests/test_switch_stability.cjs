/* Every Control Center switch that writes from the Overview: the page must not move, whatever the browser does with the
   scroll container. Each interaction is measured before, during the optimistic state, after the backend answer and
   after a background refresh, with the scroll container identity, the repaint path and the request count. */
const assert = require('assert');
const settled = require('./settled.cjs');

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const ev = s => page.evaluate(s);
  const size = async (width, height = 900) => { await page.setViewportSize({ width, height }); await settled(page, 300); };
  const settle = async (ms = 700) => { await page.waitForTimeout(ms); };

  /* The real Overview, scrolled below the top: Preconditioning and Quick alerts sit under several other widgets. */
  await ev(`${C}.closeSheet(false,false,true); ${C}.go('overview');`);
  await size(390);
  await ev(`(() => { const c = ${C};
    window.__savedNotifications = structuredClone(window.localNotifications || null);
    window.localNotifications = { enabled: true, live_charging: { enabled: false }, live_climate: { enabled: false }, live_open: { enabled: false },
      ui: { devices: ['notify.replacement_phone'], events: { charge_done: { on: true }, unlocked: { on: true }, tires: { on: true }, warn_crit: { on: true }, battery_low: { on: true }, comfort: { on: true } } },
      rules: ['charge_done', 'unlocked', 'tires', 'warn_crit', 'battery_low', 'comfort'].map(id => ({ id, preset: id, enabled: true, devices: ['notify.replacement_phone'], quiet: {} })) };
    if (window.ccState?.precondition) { window.ccState.precondition.scheduling_enabled = true; }
    const base = c.data.precondition || {};
    if (base.config) base.config.scheduling_enabled = true;
    c.data.notifications = null;
    c.layout = { schema_version: 1, mobile_order: ['kpis','agenda','sessions','activity','maintenance','precondition','alerts','energy','charging','location'],
      desktop_order: ['kpis','agenda','energy','precondition','charging','sessions','activity','alerts','maintenance','location'] };
    c.paint(true); })()`);
  await ev(`(async () => { const c = ${C}; await c.load({ silent: true }); })()`);
  await settle(900);

  /* Rows are only addressable below the fold: keep the scroller offset well inside the long page. */
  const place = () => ev(`(() => { const c = ${C}, box = c.scroller(), alerts = c.shadowRoot.querySelector('.w-notify');
    box.scrollTop = Math.max(0, alerts.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 260); })()`);

  const state = () => ev(`(() => { const c = ${C}, box = c.scroller();
    const root = c.shadowRoot;
    const widgets = [...root.querySelectorAll('.cc-body .cc-grid > [data-widget]')];
    const alerts = root.querySelector('.w-notify'), pre = root.querySelector('.w-pre');
    const grid = root.querySelector('.cc-body .cc-grid');
    const active = root.activeElement;
    return { scroll: +box.scrollTop.toFixed(2), box: box === c.scroller(),
      preTop: pre ? +pre.getBoundingClientRect().top.toFixed(1) : null, alertTop: alerts ? +alerts.getBoundingClientRect().top.toFixed(1) : null,
      preH: pre ? +pre.getBoundingClientRect().height.toFixed(1) : null, alertH: alerts ? +alerts.getBoundingClientRect().height.toFixed(1) : null,
      gridMark: grid?.dataset.probe || '', widgets: widgets.length,
      focus: active?.dataset?.focusKey || '', checked: active?.checked, disabled: !!active?.disabled,
      preMaster: (root.querySelector('[data-toggle="sched-master"]') || {}).checked,
      notifMaster: (root.querySelector('[data-toggle="notif-master"]') || {}).checked,
      rule: (root.querySelector('[data-toggle="rule:charge_done"]') || {}).checked }; })()`);

  /* Instrument: count repaints, which path each took, and the child-list changes of the grid. */
  await ev(`(() => { const c = ${C}; const root = c.shadowRoot;
    window.__probe = { paints: 0, spots: 0, added: 0, removed: 0 };
    if (!c.__paintOrig) { c.__paintOrig = c.paint.bind(c); c.__spotsOrig = c.paintWidgetSlots.bind(c); c.__widgetsOrig = c.paintWidgets.bind(c);
      c.paint = (...args) => { window.__probe.paints++; return c.__paintOrig(...args); };
      c.paintWidgetSlots = (...args) => { const out = c.__spotsOrig(...args); if (out) window.__probe.spots++; return out; };
      c.paintWidgets = (...args) => { const out = c.__widgetsOrig(...args); if (out) window.__probe.inplace = (window.__probe.inplace || 0) + 1; return out; }; }
    const grid = root.querySelector('.cc-body .cc-grid');
    if (grid) { grid.dataset.probe = 'same'; const mo = new MutationObserver(rows => { for (const row of rows) { window.__probe.added += row.addedNodes.length; window.__probe.removed += row.removedNodes.length; } });
      mo.observe(grid, { childList: true }); window.__gridObserver = mo; }
    window.calls.length = 0; })()`);

  const probe = () => ev(`({ ...window.__probe })`);
  const reset = () => ev(`    window.__probe.paints = 0; window.__probe.spots = 0; window.__probe.inplace = 0; window.__probe.added = 0; window.__probe.removed = 0;`);
  const calls = op => ev(`window.calls.filter(call => call.op === ${JSON.stringify(op)}).length`);

  const toggle = async selector => {
    await ev(`(() => { const c = ${C}; const input = c.shadowRoot.querySelector(${JSON.stringify(selector)}); input.focus({ preventScroll: true }); input.click(); })()`);
    await page.waitForTimeout(60);
    const optimistic = await state();
    await page.waitForFunction(`(() => { const c = ${C}; const i = c.shadowRoot.querySelector(${JSON.stringify(selector)}); return i && !i.disabled; })()`, null, { timeout: 8000 });
    await settle(300);
    const confirmed = await state();
    return { optimistic, confirmed };
  };

  const rows = [];
  const measure = async (label, selector, op) => {
    await place();
    await page.waitForTimeout(250);
    /* a width change may build a new grid (mobile vs desktop order): mark the current one and watch it before measuring */
    await ev(`(() => { const g = ${C}.shadowRoot.querySelector('.cc-body .cc-grid'); if (!g) return; g.dataset.probe = 'same';
      window.__gridObserver?.disconnect(); window.__gridObserver = new MutationObserver(rows => { for (const row of rows) { window.__probe.added += row.addedNodes.length; window.__probe.removed += row.removedNodes.length; } });
      window.__gridObserver.observe(g, { childList: true }); })()`);
    const before = await state();
    await reset();
    const setsBefore = await calls(op);
    const after = await toggle(selector);
    const setsAfter = await calls(op);
    const paint = await probe();
    const fullPaints = paint.paints - paint.spots;
    await reset();
    await ev(`(async () => { await ${C}.refresh(); })()`);
    await settle(700);
    const refreshed = await state();
    const background = await probe();
    rows.push({ label, before, optimistic: after.optimistic, confirmed: after.confirmed, refreshed,
      paints: paint.paints, spots: paint.spots, inplace: paint.inplace || 0, fullPaints, added: paint.added, removed: paint.removed, bgAdded: background.added, bgPaints: background.paints, saves: setsAfter - setsBefore });
    return rows.at(-1);
  };

  const check = (row, note) => {
    const d = (a, b) => Math.abs(a - b);
    assert.equal(row.before.box, true, note + ': the scroll container is the panel host');
    assert.equal(row.confirmed.scroll, row.before.scroll, note + ': the confirmed state keeps scrollTop ' + row.before.scroll + ' -> ' + row.confirmed.scroll);
    assert.equal(row.optimistic.scroll, row.before.scroll, note + ': the optimistic state keeps scrollTop ' + row.optimistic.scroll);
    assert.equal(row.refreshed.scroll, row.before.scroll, note + ': a background refresh keeps scrollTop ' + row.refreshed.scroll);
    const key = row.label.startsWith('quick') || row.label.startsWith('width') ? 'alertTop' : 'preTop';
    assert.ok(d(row.confirmed[key], row.before[key]) <= 1, note + ': the changed widget stays within 1 px ' + row.before[key] + ' -> ' + row.confirmed[key]);
    assert.ok(d(row.optimistic[key], row.before[key]) <= 1, note + ': the optimistic state keeps the widget within 1 px');
    assert.equal(row.confirmed.gridMark, 'same', note + ': the grid element is never replaced');
    assert.ok(row.inplace >= 1, note + ': the update went through the in-place path (' + row.inplace + ')');
    if (!row.label.startsWith('width')) {
      /* a width change builds the new mobile or desktop order before the switch; only the switch itself is counted here */
      assert.equal(row.fullPaints, 0, note + ': no full-body repaint for a switch (' + row.fullPaints + ')');
      assert.ok(row.added <= 4, note + ': at most the two changed widgets, once per pass (' + row.added + ')');
    }
    assert.equal(row.saves, 1, note + ': exactly one save request (' + row.saves + ')');
    assert.equal(row.bgPaints, 1, note + ': a background refresh repaints once (' + row.bgPaints + ')');
    assert.ok(row.bgAdded <= row.confirmed.widgets, note + ': a background refresh never rebuilds the grid (' + row.bgAdded + ')');
  };

  /* ── Preconditioning master and one schedule ── */
  let row = await measure('pre-master', '[data-toggle="sched-master"]', 'precondition_set');
  check(row, 'Preconditioning master');
  assert.equal(row.confirmed.preMaster, false, 'the master switch shows its new state');
  assert.equal(row.confirmed.focus, 'sched-master', 'the focused switch keeps the focus: ' + row.confirmed.focus);

  row = await measure('pre-schedule', '[data-toggle="sched:s1"]', 'precondition_set');
  check(row, 'Preconditioning schedule');
  assert.equal(row.confirmed.focus, 'sched:s1', 'the schedule switch keeps the focus');

  /* ── Quick alerts master and one rule (the rule switches are locked while the master is off) ── */
  row = await measure('quick-rule', '[data-toggle="rule:charge_done"]', 'notifications_set');
  check(row, 'Quick alerts rule');
  assert.equal(row.confirmed.rule, false, 'the rule switch shows its new state');
  assert.equal(row.confirmed.focus, 'rule:charge_done', 'the rule switch keeps the focus');

  row = await measure('quick-master', '[data-toggle="notif-master"]', 'notifications_set');
  check(row, 'Quick alerts master');
  assert.equal(row.confirmed.notifMaster, false, 'the master switch shows its new state');

  row = await measure('quick-master-on', '[data-toggle="notif-master"]', 'notifications_set');
  check(row, 'Quick alerts master back on');
  assert.equal(row.confirmed.notifMaster, true, 'the master switch is on again');

  /* ── Twenty interactions across both widgets ── */
  await place(); await page.waitForTimeout(200);
  const base = await state();
  await reset();
  let moved = 0;
  for (let i = 0; i < 20; i++) {
    const selector = i % 4 === 0 ? '[data-toggle="notif-master"]' : i % 4 === 1 ? '[data-toggle="notif-master"]' : i % 4 === 2 ? '[data-toggle="rule:charge_done"]' : '[data-toggle="sched:s1"]';
    const op = selector.includes('sched') ? 'precondition_set' : 'notifications_set';
    const setsBefore = await calls(op);
    await toggle(selector);
    const now = await state();
    if (Math.abs(now.scroll - base.scroll) > 1) moved++;
    assert.equal(await calls(op) - setsBefore, 1, 'one save request for interaction ' + i);
  }
  const burst = await probe();
  assert.equal(moved, 0, 'twenty interactions never move the page');
  assert.equal((await state()).scroll, base.scroll, 'and the offset is exactly the one before them');
  assert.ok(burst.added <= 80, 'each interaction replaces at most the two changed widgets, twice (' + burst.added + ')');
  assert.ok(burst.inplace >= 20, 'every interaction used the in-place path (' + burst.inplace + ')');

  /* ── Widths ── */
  for (const width of [320, 375, 430, 1280]) {
    /* the desktop viewport stays short enough that the page is longer than the screen and has real scroll room */
    await size(width, width >= 1000 ? 700 : 1000);
    await ev(`${C}.paint();`);
    await settle(400);
    row = await measure('width-' + width, '[data-toggle="notif-master"]', 'notifications_set');
    check(row, 'Quick alerts master at ' + width + ' px');
  }
  await size(390);

  /* ── Failures roll back, rapid repeats stay single-request ── */
  await place(); await page.waitForTimeout(200);
  const failBase = await state();
  await ev(`(() => { window.__setOrig = window.pageMocks.notifications_set; window.pageMocks.notifications_set = () => { throw new Error('offline test'); }; })()`);
  await ev(`(() => { const c = ${C}; c.shadowRoot.querySelector('[data-toggle="notif-master"]').click(); })()`);
  await settle(900);
  const failed = await state();
  assert.equal(failed.scroll, failBase.scroll, 'a failed save does not move the page');
  assert.equal(failed.notifMaster, failBase.notifMaster, 'a failed save leaves the switch as it was');
  await ev(`(() => { if (window.__setOrig) window.pageMocks.notifications_set = window.__setOrig; else delete window.pageMocks.notifications_set; delete window.__setOrig; })()`);

  /* busy guard: a second click while the first request is in flight writes nothing more */
  const beforeBurst = await calls('notifications_set');
  await ev(`(() => { const c = ${C};
    window.pageMocks.notifications_set = data => new Promise(resolve => setTimeout(() => {
      window.localNotifications = structuredClone(data.value); resolve({ value: structuredClone(window.localNotifications) }); }, 400));
    const input = c.shadowRoot.querySelector('[data-toggle="notif-master"]'); input.click(); input.click(); })()`);
  await settle(1600);
  assert.ok((await calls('notifications_set')) - beforeBurst <= 1, 'a second click while the first save runs writes nothing more');
  await ev(`delete window.pageMocks.notifications_set;`);

  /* Restore the mocked state the later suites expect. */
  await ev(`(() => { const c = ${C};
    if (window.__savedNotifications) window.localNotifications = window.__savedNotifications; else window.localNotifications = { enabled: false, rules: [] };
    delete window.__savedNotifications;
    window.ccState.precondition.scheduling_enabled = true;
    window.ccState.precondition.schedules = [{ id: 's1', name: 'Morning', enabled: true, repeat: 'weekdays', days: [0,1,2,3,4], time: '07:30', mode: 'ready_by', duration: 15, temperature: 21.5 }];
    window.ccState.precondition.battery = { enabled: true, min_soc: 45, block_start: true, auto_stop: true, while_charging: true, max_age: 1800 };
    c.data.notifications = null; c.layout = { schema_version: 1, mobile_order: ['kpis','agenda','energy','precondition','charging','sessions','activity','alerts','maintenance','location'], desktop_order: ['kpis','agenda','energy','precondition','charging','sessions','activity','alerts','maintenance','location'] };
    c.paint(true); })()`);
  await ev(`(async () => { await ${C}.load({ silent: true }); })()`);
  await settle(600);
  console.log('SWITCH_STABILITY ' + JSON.stringify(rows.map(r => ({ w: r.label, before: r.before.scroll, optimistic: r.optimistic.scroll, confirmed: r.confirmed.scroll, refresh: r.refreshed.scroll, inplace: r.inplace, full: r.fullPaints, added: r.added, bgAdded: r.bgAdded, saves: r.saves }))));
};
