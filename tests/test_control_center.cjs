const assert = require('assert');
const path = require('path');
const shot = name => path.join(__dirname, '..', 'screenshots', name);
/* Focused regression for the additive Control Center and its stabilisation work:
   - the legacy panel keeps its default landing page and every destination;
   - the Overview shows the backend's own figures, the canonical preconditioning state and the Car logs grouping;
   - free charging is not shown as a missing cost, and a period's session list matches its own totals;
   - the shared switches have a visible track and thumb and save through the one authoritative operation;
   - dates survive a Home Assistant hass object that offers no time zone (the blank-date regression);
   - every editor is the existing canonical module, and each overlay closes back to the Overview.
   Run: CONTROL_CENTER_ONLY=1 node tests/test_browser.cjs */
module.exports = async page => {
  const now = Date.now();
  await page.evaluate(nowMs => {
    const cc = (window.ccState = {
      precondition: {
        scheduling_enabled: true,
        schedules: [{ id: 's1', name: 'Morning', enabled: true, repeat: 'weekdays', days: [0, 1, 2, 3, 4], time: '07:30', mode: 'ready_by', duration: 15, temperature: 21.5 }],
        battery: { enabled: true, min_soc: 45, block_start: true, auto_stop: true, while_charging: true, max_age: 1800 },
        notify: { devices: [] },
      },
    });
    const snapshot = () => ({
      config: structuredClone(cc.precondition), state: { status: 'IDLE' }, climate: { on: false, target: 22 }, battery: { soc: 64, blocked: null },
      upcoming: [{ id: 's1', next_start: Math.round(nowMs / 1000) + 3600, next_stop: null, last: null }],
      comfort_options: null, history: [], estimated_remaining: null, max_minutes: 30, now: nowMs / 1000, recipients: [],
    });
    const charger = () => ({
      config: { mode: 'live', device_id: 'charger-1', control: 'switch.wallbox', on_stops: true, power: null, energy: null, profile: 'auto', stop_option: null, start_option: null, start_button: null, status: null },
      phase: 'unavailable', target: 97, soc: 62, plugged: false, charging: false, control: { entity: 'switch.wallbox', state: 'unavailable', name: 'Wallbox' }, device: 'EV Charger',
      failed: null, failed_reason: null, last: null, engaged: false, now: nowMs / 1000, power_w: null, energy_kwh: null, target_full: false, control_guess: false, command: null, test: null,
      devices: [{ id: 'charger-1', name: 'Wallbox' }], entities: [], all_controls: [], power_sensors: [], energy_sensors: [],
    });
    const seconds = offset => Math.round(nowMs / 1000) - offset;
    window.pageMocks = {
      health_get: () => ({ status: 'ok', version: '2.0.1-b6', checked: nowMs / 1000, counts: { ok: 20, warning: 0, error: 0, info: 0 }, checks: Array.from({ length: 20 }, (_, index) => ({ id: 'check-' + index, status: 'ok', title: 'Check ' + index, detail: 'Fine' })), sensors: { counts: { ok: 12 }, rows: [] } }),
      precondition_get: snapshot,
      precondition_set: payload => { Object.assign(cc.precondition, payload.value || {}); return snapshot(); },
      charger_limit_get: charger,
      charger_limit_set: () => charger(),
      plan_debug_get: () => ({ available: true, pending: false, plans: [{ id: 'plan-1', start: '23:00', end: '07:00', days: [0, 1, 2, 3, 4] }], active: [], shown: 'plan-1', switch: null, mismatch: false, log: [], retention_days: 30, now: nowMs / 1000 }),
      /* The owner's car logs: several changes of one parking session, one whole charge, one other event. */
      car_log_get: () => ({
        ready: true, status: {}, more: false, next_before: null, active: [], since: 0, retention_days: 30, now: nowMs / 1000,
        counts: { security: 78, charging: 9, others: 7 },
        rows: [
          { time: seconds(900), cat: 'charging', kind: 'charging_end', session: 'c1', title: 'Charging ended', detail: { level: 80, start_level: 42, minutes: 74, kwh: 12.4 }, sev: 'info' },
          { time: seconds(3600), cat: 'charging', kind: 'charging_start', session: 'c1', title: 'Charging started', detail: { level: 42 }, sev: 'info' },
          { time: seconds(7200), cat: 'security', kind: 'locked', session: 'p1', title: 'Doors locked', detail: { minutes: 3 }, sev: 'info' },
          { time: seconds(7300), cat: 'security', kind: 'trunk_closed', session: 'p1', title: 'Trunk closed', detail: {}, sev: 'info' },
          { time: seconds(7400), cat: 'security', kind: 'door_closed', session: 'p1', title: 'Front left door closed', detail: {}, sev: 'info' },
          { time: seconds(8000), cat: 'others', kind: 'key_battery', session: 'o1', title: 'Key battery low', detail: {}, sev: 'important' },
        ],
      }),
      /* The annual service is set up with delivery mileage 0: a real zero, never "setup required". */
      maintenance_get: () => ({
        enabled: true, vehicle: { name: 'Deepal S05', powertrain: 'phev' }, mileage: 3137.9, awd: false, next_items: [],
        summary: { status: 'ok', item: 'general_service', name: 'Annual service', due_date: '2027-07-13', due_km: 20000, remaining_days: 221, remaining_km: 16862, progress: 0.14, attention: 0, counts: { due_soon: 0, due: 0, overdue: 0, setup_required: 0 } },
        counts: { due_soon: 0, due: 0, overdue: 0, setup_required: 0 },
        /* the rest of the canonical page's snapshot, so the Maintenance sheet and its Record Service dialog can mount */
        today: '2026-12-05', currency: 'EUR', severe_available: false, devices: [], history: [], history_total: 0, history_offset: 0,
        config: { awd: false, driving: 'normal', initial: { mode: 'new', date: '2025-07-13', km: 0, completed: [] }, notify: { days: 30, km: 1000, soon: true, due: true, overdue: true, complete: false, devices: [] } },
        categories: [{ id: 'general', name: 'General service' }], item_names: { general_service: 'Annual service' },
        items: [{ id: 'general_service', name: 'Annual service', category: 'general', kinds: ['service'], status: 'ok', interval_km: 20000, interval_months: 24, factory_km: 20000, factory_months: 24, due_date: '2027-07-13', due_km: 20000, remaining_days: 221, remaining_km: 16862, last_date: null, last_km: null, custom: false, enabled: true, time_only: false }],
      }),
      refuel_list: () => ({ available: true, rows: [], summary: { count: 1, litres: 22, cost: null, unpriced_count: 1, average_price: null }, total: null }),
      /* Two free charges this month, one paid charge last month: the period must decide what is listed. */
      /* This month and the rolling 30 days carry different totals, so a period change is visible in the figures. */
      charging_dashboard: (data = {}) => ({
        total: 12, priced: 10, unpriced: 2, energy: 37.1, cost: 12.4, battery_estimated: 2,
        period: { sessions: 2, energy: new Date(data.start_time).getDate() === 1 ? 24.7 : 31.5, cost: null, unpriced: 0, paid_sessions: 0, paid_energy: 0, free_sessions: 2, free_energy: 24.7, battery_estimated: 2, charger_energy: 24.7, battery_energy: 0, energy_mixed: false },
        chart_rows: [nowMs - 86400000 * 2, nowMs - 86400000].map((s, index) => ({ s, pricing: { energy: 12 + index, cost: null, charger_energy: 12 + index, battery_energy: 0, energy_mixed: false }, split: { free: 12 + index, paid: 0, unpriced: 0 } })),
      }),
      sessions_page: (data = {}) => ({
        rows: [
          { s: nowMs - 86400000, dc: false, kwh: 12, pricing: { energy: 11.8, cost: null, free: true, source: 'charger' }, assignment: { profile: { name: 'Home' } } },
          { s: nowMs - 86400000 * 2, dc: true, kwh: 13, pricing: { energy: 12.9, cost: null, free: true, source: 'charger' }, assignment: {} },
          { s: nowMs - 86400000 * 40, dc: false, kwh: 20, pricing: { energy: 19.6, cost: 7.2, free: false, source: 'charger' }, assignment: {} },
        ],
        next_before: null, has_more: false, sort: data.sort || 'newest', locations: [{ id: 'home', name: 'Home' }],
      }),
    };
    window.localNotifications = {
      enabled: false,
      rules: [{ id: 'charge_done', name: 'Charging complete', condition: 'x', message: 'y', enabled: true, devices: ['notify.mobile_app_phone'], quiet: { enabled: true, from: '22:00', to: '07:00', mode: 'silent' } }],
      live_charging: { enabled: false, devices: [], min_interval: 300, battery_step: 5, show_timer: true, max_age: 1800 },
      live_climate: { enabled: false, devices: [] },
      live_open: { enabled: false, devices: [] },
      ui: { quiet: { on: true, from: '22:00', to: '07:00', mode: 'silent' } },
    };
    window.calls.length = 0; window.serviceCalls.length = 0;
  }, now);

  const root = () => "document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot";
  const read = selector => page.evaluate(`(${root()}).querySelector(${JSON.stringify(selector)})?.textContent?.trim() || ''`);
  const click = selector => page.evaluate(`(${root()}).querySelector(${JSON.stringify(selector)}).click()`);
  const wait = (body, arg) => page.waitForFunction(body, arg);

  /* The legacy panel keeps its default landing page; the Control Center is one extra route. */
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').mode), 'settings', 'the default landing page stays the legacy Card Settings page');
  await page.evaluate(() => { window.calls.length = 0; return document.querySelector('deepal-companion-panel').navigateMode('control-center'); });
  await wait(() => !!document.querySelector('deepal-companion-panel').controlCenter);
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.kpi[data-state="ready"]').length > 0);
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.chart .c-bar'));
  assert.equal(await page.evaluate(() => location.hash), '#control-center');

  /* Bounded summary reads only: no history recovery, no backup, no vehicle command. */
  const ops = await page.evaluate(() => window.calls.filter(call => call.type === 'deepal_companion/request').map(call => call.op));
  for (const forbidden of ['sessions_import', 'backup', 'export', 'sessions_deleted', 'history', 'session_curve', 'precondition_start', 'precondition_stop', 'charger_limit_test']) assert.equal(ops.includes(forbidden), false, 'opening the Overview must not call ' + forbidden);
  assert.equal(ops.includes('car_log_get'), true, 'the activity preview uses the bounded car log view');
  assert.equal(await page.evaluate(() => window.serviceCalls.length), 0, 'the Overview sends no vehicle command');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('nav [data-mode]').length), 0, 'the Control Center does not show the legacy tab bar');

  /* BUG-07: all-free charging is a confirmed state, not a missing cost. */
  const kpis = await read('.kpis');
  const energyText = await read('.w-energy');
  assert.match(energyText, /100% free charging/, 'an all-free period is a confirmed free state, not "No data"');
  assert.match(energyText, /€0\.00/, 'a confirmed all-free period costs zero, shown as money');
  /* The headline number of the analytical widget is that widget's own; the KPI row does not repeat it. */
  assert.match(await read('.w-energy .hero'), /24\.7/, 'the Energy widget headline is the backend period energy');
  assert.match(await read('.w-energy .hero'), /kWh/, 'the headline carries its unit');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w .w-ico').length`), 6, 'every widget carries its own identity icon');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w-notify .qa').length`), 1, 'Quick alerts show the configured rules (one here) as graphical tiles');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w-notify .qa [data-toggle^="rule:"]').length`), 1, 'every Quick alert tile has its own switch');
  /* CC-23: the protection threshold is never presented as the current battery state. */
  assert.equal(/at or below the protection level/.test(await read('.w-pre')), false, 'no battery warning while the battery is above the threshold');
  /* CC-01: the desktop dock does not create blank space below the last card. */
  assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('deepal-companion-panel')).paddingBottom)), 0, 'the panel host adds no bottom padding in the Control Center');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w-activity .dist i').length`), 3, 'the activity bar is drawn from the three real category counts');
  assert.equal(await page.evaluate(`getComputedStyle((${root()}).querySelector('.w-energy')).backgroundImage !== 'none'`), true, 'widgets are tinted surfaces, not identical flat cards');
  assert.equal(await read('.cc-page [data-page-title]'), 'Overview', 'the page heading names the destination');
  assert.equal(/0 sessions priced/.test(energyText), false, 'free sessions are not counted as unpriced');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.kpi[data-k=fuel] b').textContent.trim()`), '—', 'an unknown fuel price is a dash, never 0 and never a blank value');
  /* The widget's own period segmented control drives the figures, and back again. */
  await click('[data-act="period:d30"]');
  await page.waitForFunction(() => /31\.5/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy .hero')?.textContent || ''));
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-act="period:d30"]').getAttribute('aria-pressed')`), 'true', 'the chosen period is the pressed segment');
  await click('[data-act="period:month"]');
  await page.waitForFunction(() => /24\.7/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy .hero')?.textContent || ''));
  /* BUG-01: the maintenance summary and the Next service tile come from the same snapshot. */
  assert.match(kpis, /221 days/, 'the Next service KPI uses the same maintenance snapshot (221 days)');
  assert.match(await read('.w-maint'), /Annual service/, 'the Maintenance widget names the same service');
  assert.match(await read('.w-maint'), /2027/, 'the Maintenance widget shows the configured due date');
  assert.equal(/Setup required/.test(await read('.w-maint')), false, 'a configured service is not reported as setup required');
  /* BUG-11: the target arc is drawn with the accent, independently of the charger being unavailable. */
  assert.match(await read('.w-charge'), /97%/, 'the gauge shows the configured target');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.w-charge .g-arc').getAttribute('stroke-dasharray')`), '97 100', 'the arc is proportional to the target');
  const arcStyle = await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const arc = root.querySelector('.w-charge .g-arc'); return { stroke: getComputedStyle(arc).stroke, arcVar: getComputedStyle(arc).getPropertyValue('--cc-ac'), hostVar: getComputedStyle(root.host).getPropertyValue('--cc-ac'), dsAc: getComputedStyle(root.host).getPropertyValue('--ds-ac'), styleLen: root.querySelector('style')?.textContent.length, head: root.querySelector('style')?.textContent.slice(0, 420), display: getComputedStyle(root.host).display }; });
  assert.equal(arcStyle.stroke, 'rgb(52, 211, 153)', 'the arc uses the configured accent, not a grey ring: ' + JSON.stringify(arcStyle));
  assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.w-charge .chip[data-tone]')].find(chip => /unavailable/i.test(chip.textContent))?.dataset.tone`), 'warn', 'an unavailable charger is a warning, not a critical error');
  /* BUG-04: the widget reads the canonical state, not a derived "Working". */
  assert.match(await read('.w-pre'), /Stopped · Ready/, 'the preconditioning chip matches the Preconditioning page');
  assert.equal(/Working/.test(await read('.w-pre')), false, 'no invented working state');
  assert.match(await read('.w-pre'), /45%/, 'battery protection shows its configured threshold');
  /* BUG-09: the preview uses the Car logs grouping, not one row per door. */
  const activity = await read('.w-activity');
  assert.match(activity, /Charging ended at 80%/, 'a charge is one grouped entry');
  assert.match(activity, /Parked & secured/, 'a parking session is one grouped entry');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w-activity .ev-row').length`), 3, 'three meaningful groups, not six raw changes');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.w-activity .ev-stamp')?.textContent?.replace(/[^0-9]/g, '').length > 5`), true, 'a grouped entry carries a real timestamp');
  /* BUG-05: the switch has a visible track and a thumb, and the accent is present at all. */
  const toggle = await page.evaluate(() => {
    const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot;
    const input = root.querySelector('[data-toggle="notif-master"]');
    const track = input.nextElementSibling, box = track.getBoundingClientRect();
    return { width: box.width, height: box.height, background: getComputedStyle(track).backgroundColor, thumb: getComputedStyle(track, '::after').width, accent: getComputedStyle(root.host).getPropertyValue('--cc-ac').trim() };
  });
  assert.equal(toggle.width, 44, 'the switch track is 44px wide');
  assert.equal(toggle.height, 24, 'the switch track is 24px high');
  assert.match(toggle.thumb, /20px/, 'the thumb is visible');
  assert.notEqual(toggle.background, 'rgba(0, 0, 0, 0)', 'the off track is visible, not transparent');
  assert.match(toggle.accent, /rgb\(/, 'the accent colour resolves');
  await page.screenshot({ path: shot('cc-desktop-overview.png'), fullPage: true });

  /* Inline control: one authoritative write that keeps the stored rules. */
  await click('[data-toggle="notif-master"]');
  await page.waitForFunction(() => window.localNotifications.enabled === true);
  assert.equal(await page.evaluate(() => window.localNotifications.rules.length), 1, 'turning notifications on keeps the stored rule preferences');
  await wait(() => { const input = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('[data-toggle="notif-master"]'); return input && input.checked && !input.disabled; });
  await click('[data-toggle="sched-master"]');
  await page.waitForFunction(() => window.ccState.precondition.scheduling_enabled === false);
  await wait(() => { const input = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('[data-toggle="sched-master"]'); return input && !input.disabled && input.checked === false; });
  await page.evaluate(() => { window.calls.length = 0; });

  /* BUG-06: a hass object without a time zone (the blank-date case) still shows dates and times. */
  await page.evaluate(() => { window.__ccTimeZone = window.testHass.config.time_zone; delete window.testHass.config.time_zone; document.querySelector('deepal-companion-panel')._sessionFormat = null; });
  await page.evaluate(async () => { await document.querySelector('deepal-companion-panel').controlCenter.refresh(); });
  await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-activity .sk'));
  const stamp = await read('.w-activity .ev-stamp');
  assert.match(stamp, /\d/, 'the activity timestamp is not empty without a time zone');
  assert.equal(/^\s*[·.]\s*$/.test(stamp), false, 'no orphan separator instead of a timestamp');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.w-energy .w-title p').textContent.trim().length > 3`), true, 'the Energy Insights subtitle has a real range');
  await page.evaluate(() => { window.testHass.config.time_zone = window.__ccTimeZone; document.querySelector('deepal-companion-panel')._sessionFormat = null; });
  await page.evaluate(async () => { await document.querySelector('deepal-companion-panel').controlCenter.refresh(); });

  /* Every overlay mounts the existing canonical editor, never a second form. */
  const openSheet = async action => {
    await click('[data-act="' + action + '"]');
    await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  };
  const closeSheet = async () => {
    await click('.cc-veil [data-act="dismiss"]');
    await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  };

  /* CC-23 and the rule switch: one write through notifications_set that keeps the other rules and their phones. */
  await page.evaluate(() => { window.calls.length = 0; });
  await click('[data-toggle="rule:charge_done"]');
  await page.waitForFunction(() => window.calls.some(call => call.op === 'notifications_set'));
  const ruleWrite = await page.evaluate(() => window.calls.find(call => call.op === 'notifications_set'));
  const ruleValue = (ruleWrite.data || ruleWrite).value;
  assert.equal(ruleValue.ui.events.charge_done.on, false, 'the rule preference is turned off');
  assert.equal(ruleValue.rules.find(rule => rule.id === 'charge_done').enabled, false, 'the compiled rule follows the preference');
  assert.deepEqual(ruleValue.rules.find(rule => rule.id === 'charge_done').devices, ['notify.mobile_app_phone'], 'the phones are kept');
  await wait(() => { const input = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('[data-toggle="rule:charge_done"]'); return input && !input.disabled && input.checked === false; });
  assert.match(await read('.w-notify'), /1 phone selected/, 'one phone is singular');

  const canon = () => `(${root()}).querySelector('.cc-sheet .canon')?.shadowRoot`;
  await openSheet('open:alerts');
  await page.waitForFunction(`!!(${canon()})?.querySelector('.local-notifications')`);
  await page.screenshot({ path: shot('cc-alert-center.png') });
  await closeSheet();

  const writes = () => page.evaluate(() => window.calls.filter(call => /_set$|_save$|config_set|^set_/.test(call.op || '')).map(call => call.op));
  await openSheet('open:schedules');
  await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || '').includes('Morning'));
  await page.screenshot({ path: shot('cc-schedules.png') });
  /* The schedule editor writes once, through precondition_set, only on Save. */
  await click('.cc-sheet [data-act="sched-edit:s1"]');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet input[data-ed="name"]'));
  await page.evaluate(() => { window.calls.length = 0; const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const input = root.querySelector('.cc-sheet input[data-ed="name"]'); input.value = 'Morning commute'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.deepEqual(await writes(), [], 'editing a draft writes nothing');
  await click('.cc-sheet [data-act="sheet:apply"]');
  await page.waitForFunction(() => window.calls.some(call => call.op === 'precondition_set'));
  const schedWrite = await page.evaluate(() => { const call = window.calls.find(call => call.op === 'precondition_set'); return (call.data || call).value; });
  assert.equal(schedWrite.schedules.find(item => item.id === 's1').name, 'Morning commute', 'the saved schedule carries the edit');
  assert.equal(schedWrite.schedules.length, 1, 'no schedule is added or lost');
  assert.equal(schedWrite.schedules[0].time, '07:30', 'untouched fields are kept');
  await page.waitForFunction(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; return root.querySelector('.cc-veil').hidden || !root.querySelector('.cc-sheet input[data-ed="name"]'); });
  if (!(await page.evaluate(`(${root()}).querySelector('.cc-veil').hidden`))) await closeSheet();

  /* The charge target editor: graphical, and Cancel never writes. */
  await openSheet('open:charge');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .gauge'));
  await page.evaluate(() => { window.calls.length = 0; const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const range = root.querySelector('.cc-sheet input[data-ed="target"]'); range.value = '80'; range.dispatchEvent(new Event('input', { bubbles: true })); range.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.match(await read('.cc-sheet .gauge'), /80%/, 'the gauge follows the draft');
  await page.screenshot({ path: shot('cc-charge-limit.png') });
  await click('.cc-sheet [data-act="sheet:cancel"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  assert.deepEqual(await writes(), [], 'Cancel writes nothing');

  /* CC-13/14: Charger Setup segments are equal and the target has its own editor. */
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('charger-setup'));
  await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  await page.waitForFunction(`!!(${canon()})?.querySelector('.cl [data-f="mode"] button')`);
  const segWidths = await page.evaluate(`[...(${canon()}).querySelectorAll('.cl [data-f="mode"] button')].map(b => Math.round(b.getBoundingClientRect().width))`);
  assert.ok(Math.max(...segWidths) - Math.min(...segWidths) <= 1, 'the mode segments are equal: ' + segWidths);
  assert.equal(await page.evaluate(`getComputedStyle((${canon()}).querySelector('.cl .cl-tile')).display`), 'none', 'Charger Setup does not repeat the charge target');
  await closeSheet();

  /* CC-15: Record Service opens the canonical dialog inside the styled page root. */
  await click('.w-maint [data-act="open:record"]');
  await page.waitForFunction(`!!(${canon()})?.querySelector('dialog[open]')`, null, { timeout: 8000 });
  const dialog = await page.evaluate(`(() => { const d = (${canon()}).querySelector('dialog[open]'); const box = d.getBoundingClientRect(); return { radius: parseFloat(getComputedStyle(d).borderTopLeftRadius), width: box.width, outline: getComputedStyle(d).outlineStyle }; })()`);
  assert.ok(dialog.radius > 0 && dialog.width > 200, 'the Record Service dialog is styled: ' + JSON.stringify(dialog));
  await page.keyboard.press('Escape');
  await page.waitForFunction(`!(${canon()})?.querySelector('dialog[open]')`);
  if (!(await page.evaluate(`(${root()}).querySelector('.cc-veil').hidden`))) await closeSheet();

  /* BUG-03 and BUG-08: the Energy workspace is interactive and its list follows the selected period. */
  await page.evaluate(() => { window.calls.length = 0; });
  await openSheet('open:energy');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .en-list')).catch(async error => {
    console.error('ENERGY SHEET:', JSON.stringify(await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); return { body: panel.shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .sh-body')?.innerHTML?.slice(0, 300), message: panel.message, errors: panel.controlCenter?.errors }; })));
    throw error;
  });
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cc-sheet .en-row').length > 0).catch(async error => {
    console.error('ENERGY ROWS:', JSON.stringify(await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); const center = panel.shadowRoot.querySelector('deepal-companion-control-center'); return { energy: center.energy && { loading: center.energy.loading, error: center.energy.error, rows: center.energy.rows?.length, more: center.energy.more }, html: center.shadowRoot.querySelector('.cc-sheet .en-list')?.innerHTML?.slice(0, 300), calls: window.calls.filter(c => c.op === 'sessions_page').length }; })));
    throw error;
  });
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .en-row').length`), 2, 'only this period\'s two charges are listed, not last month\'s paid one');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet .en-row').tagName`), 'BUTTON', 'a session row is a real control');
  assert.equal(await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const row = root.querySelector('.cc-sheet .en-row'); const box = row.getBoundingClientRect(); const hit = root.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return !!hit && (hit === row || row.contains(hit)); }), true, 'nothing invisible sits over the session row');
  /* the period selector is a real control: the chosen period drives the figures */
  const pick = (selector, value) => page.evaluate(([selector, value]) => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const select = root.querySelector(selector); select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }, [selector, value]);
  await click('.cc-sheet [data-eact="period"][data-value="d30"]');
  await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .en-kpis')?.textContent || '').includes('31.5'));
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="period"][data-value="d30"]').getAttribute('aria-pressed')), 'true', 'the period control keeps the chosen value');
  /* the sorting selector is a real control too */
  await pick('.cc-sheet [data-eact="sort"]', 'oldest');
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').energy?.sort === 'oldest');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="sort"]').value), 'oldest', 'the sorting control keeps the chosen value');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .err')), null, 'no error banner from a working filter');
  await page.screenshot({ path: shot('cc-energy.png') });
  /* a session row opens the existing Sessions page, where its editor lives */
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cc-sheet .en-row').length > 0);
  await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; root.querySelector('.cc-sheet .en-row').click(); });
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').mode === 'history');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('nav [data-mode]').length), 9, 'the legacy panel is back with its eight destinations plus the Control Center entry');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').mode), 'history', 'the Sessions page, not a reduced imitation');
  await page.evaluate(() => document.querySelector('deepal-companion-panel').navigateMode('control-center'));
  await wait(() => !!document.querySelector('deepal-companion-panel').controlCenter);

  /* Settings is a categorized launcher: no field of its own, every entry opens an existing editor. */
  await click('[data-act="view:settings"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cat').length === 7);
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.qchip').length`), 4, 'quick access shortcuts');
  /* CC-12: every category icon exists (the old protection icon was not in MDI). */
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cat[data-cat="protection"] ha-icon').getAttribute('icon')`), 'mdi:shield-check-outline', 'the protection category uses an existing icon');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-body input,.cc-body select,.cc-body textarea').length`), 0, 'Settings opens editors, it does not repeat their fields');
  await page.screenshot({ path: shot('cc-desktop-settings.png'), fullPage: true });

  /* The accent follows the configured theme colour in both schemes (never a fixed green). */
  const accent = () => page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').style.getPropertyValue('--ds-ac'));
  assert.equal(await accent(), '52,211,153', 'the selected (default) accent is applied');
  await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); window.__ccSavedConfig = panel.config; window.__ccSavedThemes = window.testHass.themes; panel.config = { ...panel.config, accent_color: 'blue' }; panel.shadowRoot.querySelector('deepal-companion-control-center').paint(); });
  assert.equal(await accent(), '0,145,255', 'a dark-theme blue accent is applied');
  await click('[data-act="view:overview"]');
  assert.equal(await page.evaluate(() => { const arc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-charge .g-arc'); return arc ? getComputedStyle(arc).stroke : ''; }), 'rgb(0, 145, 255)', 'the gauge follows the accent too');
  await page.screenshot({ path: shot('cc-accent-blue.png'), fullPage: true });
  await click('[data-act="view:settings"]');
  await page.evaluate(() => { window.testHass.themes = { darkMode: false }; const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.panel.hass = window.testHass; center.paint(); });
  assert.equal(await accent(), '0,92,190', 'a light-theme blue accent is applied');
  await page.screenshot({ path: shot('cc-light-settings.png'), fullPage: true });
  await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); panel.config = window.__ccSavedConfig; window.testHass.themes = window.__ccSavedThemes || { darkMode: true }; const center = panel.shadowRoot.querySelector('deepal-companion-control-center'); center.panel.hass = window.testHass; center.paint(); });

  /* Mobile: one scroll region, no repeated energy figures, dock never covers the last card. */
  await page.setViewportSize({ width: 390, height: 844 });
  await click('[data-act="view:overview"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.kpi[data-state="ready"]').length > 0);
  assert.equal(await page.evaluate(`getComputedStyle((${root()}).querySelector('.dock')).display !== 'none'`), true, 'the mobile navigation is shown');
  assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.kpis .kpi')].filter(node => getComputedStyle(node).display !== 'none').length`), 2, 'a phone shows the two summary tiles of the target design (fuel, next service), never the energy figures again');
  assert.equal(await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); return center.scrollWidth <= center.clientWidth + 1; }), true, 'no horizontal overflow on a phone');
  const clearance = await page.evaluate(() => {
    const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const dock = root.shadowRoot.querySelector('.dock').getBoundingClientRect();
    const last = root.shadowRoot.querySelector('.w-maint').getBoundingClientRect();
    return { dockTop: dock.top, bottom: root.getBoundingClientRect().bottom + window.scrollY, cardBottom: last.bottom + window.scrollY, padding: parseFloat(getComputedStyle(root.shadowRoot.querySelector('.cc')).paddingBottom) };
  });
  assert.ok(clearance.padding >= 70, 'the scroll area keeps room for the dock: ' + clearance.padding);
  /* CC-02: at the end of the page the last card ends above the dock. */
  const endGap = await page.evaluate(async () => {
    const panel = document.querySelector('deepal-companion-panel'); panel.scrollTop = 1e6; await new Promise(r => setTimeout(r, 150));
    const root = panel.shadowRoot.querySelector('deepal-companion-control-center').shadowRoot;
    return root.querySelector('.dock').getBoundingClientRect().top - root.querySelector('.w-maint').getBoundingClientRect().bottom;
  });
  assert.ok(endGap >= 8 && endGap <= 40, 'the last card clears the dock without a large blank gap: ' + endGap);
  await page.screenshot({ path: shot('cc-mobile-overview.png'), fullPage: true });
  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); return center.scrollWidth <= center.clientWidth + 1; }), true, 'no horizontal overflow in landscape');
  await page.screenshot({ path: shot('cc-mobile-landscape.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  /* CC-10/11: Settings always opens at its top; Overview returns to where it was. */
  await page.evaluate(async () => { document.querySelector('deepal-companion-panel').scrollTop = 1e6; await new Promise(r => setTimeout(r, 100)); });
  const overviewPos = await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop);
  await click('[data-act="view:settings"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cat').length === 7);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop), 0, 'Settings opens at the top');
  await page.screenshot({ path: shot('cc-mobile-settings.png'), fullPage: true });
  await click('[data-act="view:overview"]');
  await page.waitForTimeout(200);
  assert.ok(Math.abs(await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop) - overviewPos) <= 2, 'Overview restores its scroll position');
  await click('[data-act="view:settings"]');
  await page.screenshot({ path: shot('cc-mobile-settings.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1050 });

  /* BUG-02: the classic Car logs timeline is left-aligned and never moves when an entry is opened. */
  await page.evaluate(() => document.querySelector('deepal-companion-panel').navigateMode('logs'));
  await page.waitForFunction(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('.carlog .tl-card')).catch(async error => {
    console.error('CAR LOGS:', JSON.stringify(await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); return { text: panel.shadowRoot.querySelector('.carlog')?.textContent?.slice(0, 300), mode: panel.mode, message: panel.message }; })));
    throw error;
  });
  const timeline = await page.evaluate(() => {
    const root = document.querySelector('deepal-companion-panel').shadowRoot;
    const card = root.querySelector('.carlog .tl-card'), node = root.querySelector('.carlog .tl-item .tl-node');
    const before = card.getBoundingClientRect().left;
    card.click();
    const after = card.getBoundingClientRect().left;
    const steps = card.querySelector('.tl-steps');
    return { before, after, moved: Math.abs(after - before), indent: steps ? parseFloat(getComputedStyle(steps).paddingLeft) : null, scale: getComputedStyle(card).scale, nodeLeft: node.getBoundingClientRect().left, cardLeft: card.getBoundingClientRect().left };
  });
  assert.equal(timeline.moved, 0, 'opening a timeline entry does not move it horizontally');
  assert.equal(timeline.scale, 'none', 'no press-scale effect on a timeline entry');
  assert.ok(timeline.indent !== null && timeline.indent <= 24, 'the change list is indented by at most 24px, not pushed to the middle: ' + timeline.indent);
  assert.ok(timeline.cardLeft > timeline.nodeLeft && timeline.cardLeft - timeline.nodeLeft <= 44, 'the event icon stays on the left rail, the text right beside it');
  await page.screenshot({ path: shot('cc-car-logs.png'), fullPage: true });
  await page.evaluate(() => document.querySelector('deepal-companion-panel').navigateMode('control-center'));
  await wait(() => !!document.querySelector('deepal-companion-panel').controlCenter);

  /* Return path: the legacy panel comes back unchanged. */
  await click('[data-act="legacy"]');
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').mode === 'settings');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('nav [data-mode]').length === 9);
  assert.equal(await page.evaluate(() => location.hash), '#card', 'the legacy Settings route keeps the address it always wrote');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('deepal-companion-card').length), 1, 'the card preview and the legacy page are intact');
};
