const assert = require('assert');
const path = require('path');
const fs = require('fs');
const picture = require('./picture.cjs');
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
        notify: { enabled: false, devices: [], live: true, events: { start_requested: false, start_confirmed: true, stop_requested: false, stop_confirmed: true, retry: false, failure: true, unknown: true, schedule_result: true, session_ended: true, battery: true } }, scheduling_enabled: true, default_temperature: 21, default_duration: 15, /* as the backend always reports them */
        schedules: [{ id: 's1', name: 'Morning', enabled: true, repeat: 'weekdays', days: [0, 1, 2, 3, 4], time: '07:30', mode: 'ready_by', duration: 15, temperature: 21.5 }],
        battery: { enabled: true, min_soc: 45, block_start: true, auto_stop: true, while_charging: true, max_age: 1800 },
      },
    });
    const snapshot = () => ({
      config: structuredClone(cc.precondition), state: { status: 'IDLE' }, climate: { on: false, target: 22 }, battery: { soc: 64, blocked: null },
      upcoming: [{ id: 's1', next_start: Math.round(nowMs / 1000) + 3600, next_stop: null, last: null }],
      comfort_options: null, history: [], estimated_remaining: null, max_minutes: 30, now: nowMs / 1000, recipients: [],
    });
    const charger = () => ({
      config: { mode: 'live', device_id: 'charger-1', control: 'switch.wallbox', on_stops: true, power: null, energy: null, profile: 'auto', stop_option: null, start_option: null, start_button: null, status: null },
      phase: 'unavailable', target: 95, soc: 62, plugged: false, charging: false, control: { entity: 'switch.wallbox', state: 'unavailable', name: 'Wallbox' }, device: 'EV Charger',
      failed: null, failed_reason: null, last: null, engaged: false, now: nowMs / 1000, power_w: null, energy_kwh: null, target_full: false, control_guess: false, command: null, test: null,
      devices: [{ id: 'charger-1', name: 'Wallbox' }], entities: [], all_controls: [], power_sensors: [], energy_sensors: [],
    });
    const seconds = offset => Math.round(nowMs / 1000) - offset;
    window.pageMocks = {
      health_get: () => ({ status: 'ok', version: '2.1.0', checked: nowMs / 1000, counts: { ok: 20, warning: 0, error: 0, info: 0 }, checks: Array.from({ length: 20 }, (_, index) => ({ id: 'check-' + index, status: 'ok', title: 'Check ' + index, detail: 'Fine' })), sensors: { counts: { ok: 12 }, rows: [] } }),
      precondition_get: snapshot,
      precondition_set: payload => { Object.assign(cc.precondition, payload.value || {}); return snapshot(); },
      charger_limit_get: charger,
      charger_limit_set: () => charger(),
      /* The backend's plan_set: an enabled Until full save is recorded as its request, every other save as the schedule command. */
      plan_set: d => { if (d.no_end && d.enabled) { window.serviceCalls.push(['plan_set', 'no_end', { start_time: d.start_time }]); return { ok: true }; } if (d.until_full && d.enabled) { window.serviceCalls.push(['plan_set', 'until_full', d]); return { ok: true }; } window.serviceCalls.push(['deepal', 'set_charge_schedule', { start_time: d.start_time, end_time: d.end_time, enabled: d.enabled }]); return { ok: true }; },
      plan_read: d => { window.planReads = (window.planReads || 0) + 1; return window.pageMocks.plan_debug_get(d); },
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
      /* the date-range read the Energy workspace uses first: the same rows, every charge that overlaps the period */
      sessions: (data = {}) => { const a = Date.parse(data.start_time), b = Date.parse(data.end_time); return window.pageMocks.sessions_page({}).rows.filter(row => (row.e ?? row.s) >= a && row.s <= b); },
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

  /* Classic retirement: the Control Center is the only application. The panel never leaves it and every old page name is a route. */
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').mode), 'control-center', 'the application is the Control Center');
  /* the first start must have finished asking: on a slow computer its late requests would be counted with those of the second start */
  await wait(() => !!document.querySelector('deepal-companion-panel').controlCenter);
  await page.evaluate(async () => { const end = Date.now() + 15000; let seen = -1, since = Date.now(); while (Date.now() < end && Date.now() - since < 600) { if (window.calls.length !== seen) { seen = window.calls.length; since = Date.now(); } await new Promise(done => setTimeout(done, 50)); } });
  /* the mocks of this module are installed now: start the application again on them (as a profile switch does) */
  await page.evaluate(async () => { window.calls.length = 0; const panel = document.querySelector('deepal-companion-panel'); panel.render(); await panel.mount(); });
  await wait(() => !!document.querySelector('deepal-companion-panel').controlCenter);
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.kpi[data-state="ready"]').length > 0);
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.chart svg'));
  assert.equal(await page.evaluate(() => location.hash), '#control-center');

  /* The long check modules at the end of this file, in the order the whole run uses. Each starts from the start-up above, so
     CC_PART=<name> runs one of them alone, and CC_PART=main runs everything else: validate.py runs these parts side by side.
     A new module goes into one of these lists, never beside them. */
  const LATE = {
    moving: [() => require('./test_switch_stability.cjs')(page), () => require('./test_classic_routes.cjs')(page), () => require('./test_energy_width.cjs')(page), () => require('./test_energy_reconcile.cjs')(page)],
    device: [() => require('./test_real_device_round.cjs')(page)],
    ios: [() => require('./test_ios_defects.cjs')(page)],
    visual: [() => require('./test_visual_verification.cjs')(page)],
    pending: [() => require('./test_final_pending_ui.cjs')(page)],
  };
  const PART = process.env.CC_PART || '';
  const runLate = async name => { for (const run of LATE[name]) await run(); };
  if (PART && PART !== 'main') {
    if (!LATE[PART]) throw new Error('Unknown CC_PART: ' + PART);
    /* what the main part leaves behind in the whole run: no refuelling list, Energy Insights on Charging and, after "moving", popup margins None */
    await page.evaluate(() => { for (const k of ['refuel_list', 'refuel_save', 'refuel_create']) delete window.pageMocks[k]; document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').setEnergyView('charging'); });
    if (PART !== 'moving') {
      await page.evaluate(() => document.querySelector('deepal-companion-panel').patch({ popup_padding: 'none' }));
      await page.waitForFunction(() => window.views.mobile.popup_padding === 'none' && !document.querySelector('deepal-companion-panel').pending);
    }
    await runLate(PART); return;
  }
  if (process.env.LAYOUT_ONLY) { await require('./test_dashboard_layout.cjs')(page); return; } /* LAYOUT_ONLY=1 */
  if (process.env.IOS_ONLY) { await require('./test_ios_defects.cjs')(page); return; } /* the iPhone defect checks run alone: IOS_ONLY=1 CONTROL_CENTER_ONLY=1 */
  if (process.env.IOS_VV_ONLY) { await require('./test_ios_defects.cjs')(page); await require('./test_visual_verification.cjs')(page); return; } /* the exact hand-off: IOS_VV_ONLY=1 CONTROL_CENTER_ONLY=1 */
  if (process.env.VV_ONLY) { await require('./test_visual_verification.cjs')(page); return; } /* geometry checks alone: VV_ONLY=1 CONTROL_CENTER_ONLY=1 */
  if (process.env.FP_ONLY) { await require('./test_final_pending_ui.cjs')(page); return; } /* final pending UI batch, run alone: FP_ONLY=1 CONTROL_CENTER_ONLY=1 */
  /* Bounded summary reads only: no history recovery, no backup, no vehicle command. */
  const ops = await page.evaluate(() => window.calls.filter(call => call.type === 'deepal_companion/request').map(call => call.op));
  for (const forbidden of ['sessions_import', 'backup', 'export', 'sessions_deleted', 'history', 'session_curve', 'precondition_start', 'precondition_stop', 'charger_limit_test']) assert.equal(ops.includes(forbidden), false, 'opening the Overview must not call ' + forbidden);
  assert.equal(ops.includes('car_log_get'), true, 'the activity preview uses the bounded car log view');
  /* P4-08: each summary source is read once when the Overview opens, and nothing polls while it sits idle. */
  const counts = ops.reduce((map, op) => (map[op] = (map[op] || 0) + 1, map), {});
  assert.deepEqual(Object.entries(counts).filter(([, n]) => n > 1), [], 'no source is requested twice on open: ' + JSON.stringify(counts));
  const idleBefore = await page.evaluate(() => window.calls.length);
  await page.waitForTimeout(2500);
  assert.equal(await page.evaluate(() => window.calls.length), idleBefore, 'an idle Overview sends no requests');
  assert.equal(await page.evaluate(() => window.serviceCalls.length), 0, 'the Overview sends no vehicle command');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('nav [data-mode]').length), 0, 'the Control Center does not show the legacy tab bar');

  /* BF-09: a plug-in hybrid opens Energy Insights on Combined: total recorded expenses with electricity and fuel side by side,
     litres and kWh never added; an all-free period shows the delivered energy instead of an empty money chart. */
  assert.equal(await page.evaluate(`(${root()}).querySelector('.w-energy [data-act="energy:combined"]').getAttribute('aria-pressed')`), 'true', 'PHEV: Combined is the default view');
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.w-energy [data-act^="energy:"]')].map(b => b.dataset.act)`), ['energy:combined', 'energy:charging', 'energy:fuel'], 'PHEV: Combined, Charging and Fuel');
  {const cmb = await read('.w-energy .cmb');
   assert.match(cmb, /Total recorded expenses/, 'the combined total is labelled as recorded expenses');
   assert.match(cmb, /Electricity/, 'electricity part'); assert.match(cmb, /Fuel/, 'fuel part');
   assert.match(cmb, /never added/, 'litres and kWh are never added');
   assert.match(cmb, /partial: 1 not priced|—/, 'an unpriced refuelling keeps the total partial or unknown, never a confident zero');}
  await page.evaluate(`(${root()}).querySelector('.w-energy [data-act="energy:charging"]').click()`);
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy [data-act="energy:charging"]')?.getAttribute('aria-pressed') === 'true');
  /* BUG-07: all-free charging is a confirmed state, not a missing cost. */
  const kpis = await read('.kpis');
  const energyText = await read('.w-energy');
  assert.match(energyText, /100% free charging/, 'an all-free period is a confirmed free state, not "No data"');
  assert.match(energyText, /€0\.00/, 'a confirmed all-free period costs zero, shown as money');
  /* The headline number of the analytical widget is that widget's own; the KPI row does not repeat it. */
  assert.match(await read('.w-energy .hero'), /24\.7/, 'the Energy widget headline is the backend period energy');
  assert.match(await read('.w-energy .hero'), /kWh/, 'the headline carries its unit');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w .w-ico').length`), 7, 'every widget carries its own identity icon (Charging Sessions included)');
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
  /* Total expenses: an unpriced refuelling stays unknown (a dash in the breakdown, flagged), never counted as zero */
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.kpi[data-k=expenses]')`), true, 'the Total expenses tile replaces the Fuel tile');
  assert.match(await read('.kpi[data-k=expenses] small'), /Fuel —/, 'an unknown fuel price is a dash, never 0 and never a blank value');
  assert.match(await read('.kpi[data-k=expenses] small'), /not priced/, 'the unknown part is flagged');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.kpi[data-k=expenses]').dataset.tone`), 'warn', 'a total with an unknown part is a warning');
  assert.equal(await read('.kpi[data-k=expenses] b'), '—', 'with nothing priced and an unknown part the total is a dash, not a confident zero');
  /* P4-06 Total expenses semantics on a BEV and a PHEV (the centre's own snapshot, repainted; nothing is requested). */
  const expenses = (charging, fuel) => page.evaluate(([charging, fuel]) => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.__saved = center.__saved || { charging: center.data.charging, fuel: center.data.fuel, expenses: center.data.expenses }; center.data.charging = { ...center.__saved.charging, period: { ...center.__saved.charging.period, ...charging } }; center.data.fuel = fuel; const range = center.periodRange(); center.data.expenses = window.__fakeExpenses({ start_time: range.start_time, end_time: range.end_time }, center.data.charging, center.data.fuel, center); center.paint(); const tile = center.shadowRoot.querySelector('.kpi[data-k=expenses]'); return { value: tile.querySelector('b').textContent, note: tile.querySelector('small')?.textContent || '', tone: tile.dataset.tone }; }, [charging, fuel]);
  let ex = await expenses({ cost: 0, unpriced: 0, sessions: 2 }, { available: false });
  assert.deepEqual([ex.value, /Fuel/.test(ex.note), ex.tone], ['No expenses', false, 'finance'], 'BEV, free charging: a known zero reads No expenses and fuel is never mentioned');
  ex = await expenses({ cost: 12.4, unpriced: 0, sessions: 3 }, { available: false });
  assert.match(ex.value, /12\.40/, 'BEV, priced charging: the electricity cost');
  ex = await expenses({ cost: 12.4, unpriced: 0, sessions: 3 }, { available: true, rows: [], summary: { count: 1, litres: 20, cost: 30, unpriced_count: 0 } });
  assert.match(ex.value, /42\.40/, 'PHEV: electricity plus fuel');
  assert.match(ex.note, /Fuel/, 'PHEV: the fuel part is named');
  ex = await expenses({ cost: 12.4, unpriced: 1, sessions: 3 }, { available: true, rows: [], summary: { count: 0 } });
  assert.match(ex.value, /^At least .*12\.40/, 'an unpriced charge qualifies the total');
  assert.match(ex.note, /no records/, 'PHEV without refuelling: no records, not free fuel');
  ex = await expenses({ cost: 0, unpriced: 0, sessions: 0 }, { available: true, rows: [], summary: { count: 0 } });
  assert.deepEqual([ex.value, ex.note], ['No expenses', 'No charges or refuelling'], 'PHEV with nothing in the period');
  await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.data.charging = center.__saved.charging; center.data.fuel = center.__saved.fuel; center.data.expenses = center.__saved.expenses; delete center.__saved; center.paint(); });
  /* The mixed-currency response uses a backend fixture: amount is null and the tile says why. Never a cross-currency sum. */
  const mixedContract = await page.evaluate(exp => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const saved = center.data.expenses; center.data.expenses = exp; center.paint();
    const tile = center.shadowRoot.querySelector('.kpi[data-k=expenses]');
    const out = { total: tile.querySelector('b').textContent, note: tile.querySelector('small')?.textContent || '', tone: tile.dataset.tone };
    center.data.expenses = saved; center.paint(); return out;
  }, require('./fixtures/expenses_contract.json').mixed);
  assert.equal(mixedContract.total, '—', 'a mixed-currency total is unavailable, not 70');
  assert.match(mixedContract.note, /Different currencies are not added/);
  assert.equal(mixedContract.tone, 'warn');
  const mixedFuel = await page.evaluate(exp => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const saved = center.data.expenses; center.data.expenses = exp; center.paint();
    const tile = center.shadowRoot.querySelector('.kpi[data-k=expenses]');
    const out = { total: tile.querySelector('b').textContent, note: tile.querySelector('small')?.textContent || '' };
    center.data.expenses = saved; center.paint(); return out;
  }, require('./fixtures/expenses_contract.json').mixed_fuel);
  assert.equal(mixedFuel.total, '—', 'two fuel currencies have no single fuel figure');
  assert.match(mixedFuel.note, /Fuel —/, 'the fuel part is a dash, never a zero');

  /* P4-06 Upcoming agenda: authoritative values only, every state, and each item opens its editor. */
  const agenda = () => page.evaluate(() => Object.fromEntries([...document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.ag-item')].map(node => [node.dataset.ag, { state: node.dataset.state, text: node.textContent, act: node.dataset.act, tone: node.dataset.tone || '' }])));
  let ag = await agenda();
  assert.deepEqual(Object.keys(ag), ['pre', 'plan', 'service'], 'next preconditioning run, charge plan and service deadline');
  /* Today, or Tomorrow when the window's own day has turned: the point is that the agenda reads the scheduler's next_start, not a fixed string. */
  const runLabel = await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); const row = c.data.precondition?.upcoming?.[0]; return row ? c.dayLabel(row.next_start * 1000) : null; });
  assert.ok(runLabel && ag.pre.text.includes(runLabel), 'the run is the scheduler own next start (' + runLabel + ')');
  assert.match(ag.pre.text, /Morning/, 'with the schedule name');
  assert.match(ag.service.text, /2027/, 'the service deadline is the maintenance due date');
  assert.deepEqual([ag.pre.act, ag.plan.act, ag.service.act], ['open:schedules', 'open:plan', 'open:maintenance'], 'each item opens its editor');
  const agendaWith = patch => page.evaluate(patch => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.__ag = center.__ag || { data: { ...center.data }, errors: { ...center.errors } }; Object.assign(center.data, patch.data || {}); for (const key of patch.unset || []) delete center.data[key]; Object.assign(center.errors, patch.errors || {}); center.paint(); }, patch);
  await agendaWith({ data: { plan: { available: true, switch: 'on', times: { start: '22:00', end: '06:00' }, plans: [], active: [] } } });
  ag = await agenda();
  const planDaily=await page.evaluate(()=>{const f=window.__DEEPAL_COMPANION_UI.format(window.testHass);return 'Daily '+f.clock('22:00')+'–'+f.clock('06:00');});
  assert.ok(ag.plan.text.includes(planDaily), 'the plan window in the Home Assistant time format, overnight included, no date computed: '+ag.plan.text);
  await agendaWith({ data: { plan: { available: false } }, unset: ['maintenance'] });
  ag = await agenda();
  assert.match(ag.plan.text, /Not reported/, 'a car without a plan says so');
  assert.equal(ag.service.state, 'loading', 'a value that is still loading shows a placeholder, not a guess');
  await agendaWith({ errors: { precondition: 'boom' } });
  ag = await agenda();
  assert.match(ag.pre.text, /Unavailable/, 'a failed source reads Unavailable');
  await agendaWith({ data: { precondition: { ...(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').__ag.data.precondition)), config: { scheduling_enabled: false, schedules: [{ id: 's1', name: 'Morning', enabled: true }] } } }, errors: { precondition: undefined } });
  await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); delete center.errors.precondition; center.paint(); });
  ag = await agenda();
  assert.match(ag.pre.text, /Paused/, 'an enabled schedule under a switched-off scheduler is Paused, not a time');
  await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.data = center.__ag.data; center.errors = center.__ag.errors; delete center.__ag; center.paint(); });
  /* P4-06 Quick actions: compact, labelled, they only open editors. */
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.ag-qa .qa')].map(node => node.dataset.act)`), ['open:schedule-new', 'open:charge', 'open:plan', 'open:record'], 'an administrator gets the four shortcuts');
  assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.ag-qa .qa')].every(node => node.title && node.textContent.trim())`), true, 'each shortcut has a name');
  await page.evaluate(() => { window.calls.length = 0; window.serviceCalls.length = 0; });
  await click('.ag-qa [data-act="open:plan"]');
  await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  assert.equal(await page.evaluate(() => window.serviceCalls.length + window.calls.filter(call => /_set$|_save$|config_set/.test(call.op || '')).length), 0, 'a shortcut opens its editor and sends nothing');
  await click('.cc-veil [data-act="dismiss"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  /* P4-06 Needs attention: problems before warnings. */
  const order = await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); const saved = { charger: center.data.charger, health: center.data.health, maintenance: center.data.maintenance }; center.data.charger = { ...saved.charger, phase: 'unavailable' }; center.data.health = { ...saved.health, counts: { error: 1, warning: 0 } }; center.data.maintenance = { ...saved.maintenance, summary: { ...saved.maintenance.summary, status: 'overdue' } }; const out = center.attentionIssues().map(item => item.tone + ':' + item.icon); Object.assign(center.data, saved); center.paint(); return out; });
  assert.deepEqual(order.map(entry => entry.split(':')[0]), ['bad', 'bad', 'warn'], 'problems are listed before warnings: ' + order.join(', '));
  assert.equal(order[2], 'warn:mdi:ev-station', 'the charger warning follows the two problems');
  /* The widget's own period segmented control drives the figures, and back again. */
  /* Last 30 days lives inside Custom, on the Overview and in the workspace alike */
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.w-energy [data-act^="period:"]')].map(b => b.dataset.act)`), ['period:week', 'period:month', 'period:custom'], 'Week, Month, Custom');
  const last30 = async (opener, scope) => { await click(opener); await page.waitForFunction(sel => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector(sel), scope + ' [data-quick]'); await click(scope + ' [data-quick]'); };
  await last30('[data-act="period:custom"]', '.w-energy');
  await page.waitForFunction(() => /31\.5/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy .hero')?.textContent || ''));
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-act="period:custom"]').getAttribute('aria-pressed')`), 'true', 'the chosen period is the pressed segment');
  await click('[data-act="period:month"]');
  await page.waitForFunction(() => /24\.7/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy .hero')?.textContent || ''));
  /* BUG-01: the maintenance summary and the Next service tile come from the same snapshot. */
  assert.match(kpis, /221 days/, 'the Next service KPI uses the same maintenance snapshot (221 days)');
  assert.match(await read('.w-maint'), /Annual service/, 'the Maintenance widget names the same service');
  /* P5 WS08: the service date lives in the Upcoming agenda only; the Maintenance widget keeps distance and counts. */
  assert.equal(/2027/.test(await read('.w-maint')), false, 'the Maintenance widget does not repeat the due date');
  assert.match(await read('[data-ag="service"]'), /2027/, 'the agenda shows the configured due date');
  /* The approved widget design gives the Next Run summary the scheduled time; the badge names the run state only. */
  assert.match(await read('.w-pre .nr2-main .nr-time2'), /^\d{1,2}[:.]\d{2}(\s*[APap]\.?[Mm]\.?)?$/, 'the Next Run summary shows the scheduled time in the Home Assistant display settings');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.w-pre .nr2 .chip')?.textContent?.trim()`), 'Scheduled', 'the Next Run badge names the run state, not the header status again');
  assert.equal(/Setup required/.test(await read('.w-maint')), false, 'a configured service is not reported as setup required');
  /* BUG-11 / BF-11: the target arc is the fixed charging mint (product colour), independent of the accent and of the charger being unavailable. */
  assert.match(await read('.w-charge'), /95%/, 'the gauge shows the configured target');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.w-charge .g-tick.on').length`), 51, 'the lit part of the ring is proportional to the target (95 % of 54 segments)');
  const arcStyle = await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const arc = root.querySelector('.w-charge .g-tick.on'); return { stroke: getComputedStyle(arc).stroke, arcVar: getComputedStyle(arc).getPropertyValue('--cc-ac'), hostVar: getComputedStyle(root.host).getPropertyValue('--cc-ac'), dsAc: getComputedStyle(root.host).getPropertyValue('--ds-ac'), styleLen: root.querySelector('style')?.textContent.length, head: root.querySelector('style')?.textContent.slice(0, 420), display: getComputedStyle(root.host).display }; });
  assert.equal(arcStyle.stroke, 'rgb(45, 212, 170)', 'the arc uses the fixed charging mint, not the accent or a grey ring: ' + JSON.stringify(arcStyle));
  assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.w-charge .chg-st')].find(row => /unavailable/i.test(row.textContent))?.dataset.tone`), 'warn', 'an unavailable charger is a warning, not a critical error');
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.w-charge [data-act]')].map(b => b.dataset.act)`), ['open:charge', 'open:attention', 'open:plan'], 'the target, the charger problem and the charge plan each have one way in');
  /* During a charge the ring shows the battery; the figures follow the charger's entities, and nothing is asked while they stand still. */
  { const live = await page.evaluate(async () => {
      const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), hass = window.testHass, kept = window.pageMocks.charger_limit_get, states = hass.states;
      const asked = () => window.calls.filter(call => call.op === 'charger_limit_get').length, pause = ms => new Promise(done => setTimeout(done, ms));
      const battery = value => { hass.states = { ...hass.states, 'sensor.s05_battery_level': { ...hass.states['sensor.s05_battery_level'], state: value } }; cc.hassChanged(); };
      const text = () => cc.shadowRoot.querySelector('.w-charge .chg-st').textContent, lit = () => cc.shadowRoot.querySelectorAll('.w-charge .g-tick.on').length;
      cc.hassChanged(); const start = asked(); cc.hassChanged(); await pause(500); const still = asked() - start;
      window.pageMocks.charger_limit_get = () => ({ ...kept(), phase: 'waiting', charging: true, soc: 62, power_w: 7200 });
      battery('62'); await pause(700); const first = [asked() - start, text(), lit()];
      battery('63'); battery('64'); await pause(700); const soon = asked() - start;
      clearTimeout(cc.chargerTimer); cc.chargerTimer = null; window.pageMocks.charger_limit_get = kept; hass.states = states; cc.chargerMark = undefined; cc.data.charger = kept(); cc.paint();
      return { still, first, soon };
    });
    assert.equal(live.still, 0, 'no request while the charger entities stand still');
    assert.equal(live.first[0], 1, 'one changed entity reads the charger once'); assert.match(live.first[1], /Charging now.*62%.*7\.2 kW/, 'a running charge shows the battery and the power');
    assert.equal(live.first[2], 33, 'the lit part is the battery, not the target'); assert.equal(live.soon, 1, 'further changes wait for the 5 second pause'); }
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
  /* An entry of another day says which day; a time alone reads as today. An error message stays until its own × is pressed. */
  assert.deepEqual(await page.evaluate(() => {
    const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), box = document.createElement('div');
    const today = cc.dayKey(Date.now()), keep = cc.data.activity, noon = days => cc.dayKey(today - days * 86400000 + 43200000) + 43200000, old = noon(4);
    const days = time => { cc.data.activity = { ...keep, rows: keep.rows.map(row => ({ ...row, time: time / 1000 })) }; box.innerHTML = cc.activityMarkup(); cc.data.activity = keep; return [...new Set([...box.querySelectorAll('.ev-stamp')].map(e => e.querySelector('small')?.textContent || ''))]; };
    return [days(today + 1000), days(noon(1)), days(old)[0] === window.__DEEPAL_COMPANION_UI.format(cc.hass).dm(old), /\d/.test(days(old)[0])];
  }), [[''], ['Yesterday'], true, true], 'Recent activity names the day of an older entry');
  assert.deepEqual(await page.evaluate(() => {
    const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), x = () => cc.shadowRoot.querySelector('.cc-toast-x');
    cc.toastShow('Saved', 'success'); const plain = !x();
    cc.toastShow('No answer', 'error'); const label = x().getAttribute('aria-label'), r = x().getBoundingClientRect(); x().click();
    return [plain, label, r.width >= 36 && r.height >= 36, cc.shadowRoot.querySelector('.cc-toast').hidden];
  }), [true, 'Close', true, true], 'an error message can be closed');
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
  await picture(page, 'screenshots/cc-desktop-overview.png');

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
    await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden); await page.waitForFunction(`!(${root()}).querySelector('.cc-veil').hasAttribute('data-moving')`);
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
  /* Undo puts the switch back with one more save and offers no second Undo; then the switch is used again. */
  const undo = () => page.evaluate(() => { const b = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-toast:not([hidden]) button'); if (!b || !b.getClientRects().length || getComputedStyle(b).pointerEvents === 'none') return undefined; const text = b.textContent; b.click(); return text; });
  const ruleSaves = () => page.evaluate(() => window.calls.filter(call => call.op === 'notifications_set').map(call => (call.data || call).value.ui.events.charge_done.on));
  assert.equal(await undo(), 'Undo', 'the message offers Undo');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 2); await page.waitForTimeout(150);
  assert.deepEqual([await ruleSaves(), await undo()], [[false, true], undefined], 'Undo saves the earlier choice once');
  await click('[data-toggle="rule:charge_done"]'); await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 3); await page.waitForTimeout(150);

  const canon = () => `(${root()}).querySelector('.cc-sheet .canon')?.shadowRoot`;
  /* P5 WS05 native Alert Center: Overview, Rules, Delivery and Quiet hours in the Control Center's own styles, one
     notifications_set per save (with the expected value), phones and other rules kept, the master switch never
     changes a rule's own preference, drafts discarded by Back/Escape, nothing sent. */
  const sheetSel = sel => `(${root()}).querySelector('.cc-sheet ${sel}')`;
  const acWait = view => page.waitForFunction(`!!${sheetSel('.ac [data-ac-view="' + view + '"]')} && !${sheetSel('.ac [aria-busy="true"]')}`);
  const acClick = sel => page.evaluate(`${sheetSel(sel)}.click()`);
  const notifySets = () => page.evaluate(() => window.calls.filter(call => call.op === 'notifications_set').map(call => call.data || call));
  const lastSet = async () => (await notifySets()).at(-1);
  await page.evaluate(() => { window.localNotifications.rules = window.localNotifications.rules.map(rule => ({ ...rule, devices: ['notify.replacement_phone'] })); window.calls.length = 0; window.__acServices = window.serviceCalls.length; });
  await openSheet('open:alerts');
  await acWait('overview');
  assert.equal(await page.evaluate(`!${sheetSel('.canon')}`), true, 'the Alert Center is native, not the embedded page');
  assert.deepEqual(await page.evaluate(() => window.calls.filter(call => /_set$|_save$|_test$/.test(call.op || '')).map(call => call.op)), [], 'opening the Alert Center writes nothing');
  assert.match(await page.evaluate(`${sheetSel('.ac')}.textContent`), /Current iPhone/, 'the overview names the chosen phone');
  await picture(page, 'screenshots/cc-alert-center.png', {});
  await acClick('[data-ac-tab="rules"]');
  await acWait('rules');
  assert.ok(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ac-rule').length`) > 5, 'every rule of this car is listed');
  assert.ok(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet [data-ac-cat]').length`) >= 3, 'rules are grouped by category');
  await picture(page, 'screenshots/cc-alert-rules.png', {});
  /* one rule switch: one save, the other preferences and the phones are kept */
  const beforeRule = await page.evaluate(() => structuredClone(window.localNotifications));
  await acClick('[data-ac-toggle="rule:plugged_idle"]');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 1);
  await acWait('rules');
  let set = await lastSet();
  assert.equal(set.value.ui.events.plugged_idle.on, true, 'the rule preference is saved');
  assert.equal(set.value.ui.events.charge_done.on, beforeRule.ui.events.charge_done.on, 'another rule keeps its preference');
  assert.deepEqual(set.value.ui.devices, ['notify.replacement_phone'], 'the phones are kept');
  assert.deepEqual(set.expected, beforeRule, 'the save carries the value it was based on');
  /* master off keeps the rules' own choices */
  await acClick('[data-ac-tab="overview"]'); await acWait('overview');
  await acClick('[data-ac-toggle="master"]');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 2);
  await acWait('overview');
  set = await lastSet();
  assert.equal(set.value.enabled, false, 'the master switch is saved');
  assert.equal(set.value.ui.events.plugged_idle.on, true, 'master off does not turn a rule preference off');
  assert.equal(set.value.rules.find(rule => rule.preset === 'plugged_idle').enabled, true, 'nor the compiled rule');
  await acClick('[data-ac-toggle="master"]');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 3 && window.localNotifications.enabled === true);
  await acWait('overview');
  /* the focused rule editor: Escape discards, Save writes once */
  await acClick('[data-ac-tab="rules"]'); await acWait('rules');
  await acClick('[data-ac-rule="charge_done"]'); await acWait('rule');
  assert.match(await page.evaluate(`(${root()}).querySelector('.cc-sheet .sh h2').textContent`), /Charging complete/, 'the editor names the rule');
  const acField = (key, value) => page.evaluate(([sel, value]) => { const input = eval(sel); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }, [sheetSel('[data-ac-field="' + key + '"]'), value]);
  await acField('delay', '9999');
  assert.equal(await page.evaluate(`${sheetSel('[data-ac="draft-save"]')}.disabled`), true, 'an out-of-range value cannot be saved');
  await page.evaluate(`${sheetSel('[data-ac-field="title"]')}.focus()`);
  await page.keyboard.press('Escape');
  await acWait('rules');
  assert.equal((await notifySets()).length, 3, 'Escape leaves the editor without writing');
  assert.equal(await page.evaluate(`!(${root()}).querySelector('.cc-veil').hidden`), true, 'and keeps the Alert Center open');
  await acClick('[data-ac-rule="charge_done"]'); await acWait('rule');
  await acField('delay', '7');
  await acClick('[data-ac-set="sev"][data-v="important"]');
  await page.evaluate(`(() => { const b = ${sheetSel('[data-ac="draft-save"]')}; b.click(); b.click(); })()`);
  await acWait('rules');
  assert.equal((await notifySets()).length, 4, 'a double press saves once');
  set = await lastSet();
  assert.equal(set.value.ui.events.charge_done.delay, 7, 'the delay is saved');
  assert.equal(set.value.ui.events.charge_done.sev, 'important', 'the importance is saved');
  assert.equal(set.value.rules.find(rule => rule.preset === 'charge_done').delay, 420, 'the rule is compiled as on the Alert Center page');
  /* delivery: a second phone reaches every rule */
  await acClick('[data-ac-tab="delivery"]'); await acWait('delivery');
  await page.evaluate(`(() => { const box = ${sheetSel('[data-ac-phone="notify.another_users_android"]')}; box.click(); })()`);
  await acClick('[data-ac="draft-save"]');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 5);
  await acWait('delivery');
  set = await lastSet();
  assert.deepEqual(set.value.rules.find(rule => rule.preset === 'charge_done').devices, ['notify.replacement_phone', 'notify.another_users_android'], 'both phones receive the rules');
  /* quiet hours */
  await acClick('[data-ac-tab="quiet"]'); await acWait('quiet');
  await acClick('[data-ac-set="mode"][data-v="skip"]');
  await acClick('[data-ac="draft-save"]');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 6);
  await acWait('quiet');
  set = await lastSet();
  assert.equal(set.value.ui.quiet.mode, 'skip', 'the quiet mode is saved');
  assert.ok(set.value.rules.filter(rule => rule.preset).every(rule => rule.quiet.mode === 'skip'), 'every rule carries the quiet hours');
  await picture(page, 'screenshots/cc-alert-quiet.png', {});
  assert.equal(await page.evaluate(() => window.calls.filter(call => call.op === 'notifications_test').length + window.serviceCalls.length - window.__acServices), 0, 'nothing is sent');
  await closeSheet();
  assert.equal(await page.evaluate(`!(${root()}).querySelector('.cc-sheet .ac-foot')`), true, 'closing removes the editor footer');
  await openSheet('open:live');
  await acWait('rules');
  await closeSheet();

  const writes = () => page.evaluate(() => window.calls.filter(call => /_set$|_save$|config_set|^set_/.test(call.op || '')).map(call => call.op));
  /* Functional groups: CC_GROUP=<name> runs the shared start-up and then only that group (a targeted retry, about a minute
     instead of six); the whole module still runs every group in order. A failure names its group: [cc-group:<name>]. */
  const ONLY = process.env.CC_GROUP || '';
  const group = async (name, body) => { try { await body(); } catch (error) { error.message = '[cc-group:' + name + '] ' + error.message; throw error; } };
  const chargeGroup = async () => {
    /* The charge target editor: graphical, and Cancel never writes. */
    await openSheet('open:charge');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .ct-gauge'));
    /* D-03: the stored target is Off. The slider shows it on its own Off stop, below 50 %, and not as a 50 % target; opening the editor writes nothing. */
    const ctState = () => page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const r = root.querySelector('.cc-sheet input[data-ed="target"]'); return { min: r.min, max: r.max, value: r.value, off: r.dataset.off, text: r.getAttribute('aria-valuetext'), label: r.getAttribute('aria-label'), readout: root.querySelector('.cc-sheet [data-ct-val]').textContent.trim(), fill: r.style.getPropertyValue('--p'), apply: root.querySelector('.cc-sheet [data-act="sheet:apply"]').disabled }; });
    const key = name => page.evaluate(k => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; root.querySelector('.cc-sheet input[data-ed="target"]').dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true })); }, name);
    await page.evaluate(() => { window.calls.length = 0; });
    const ctOpened = await ctState();
    assert.deepEqual({ min: ctOpened.min, max: ctOpened.max, value: ctOpened.value, off: ctOpened.off, text: ctOpened.text, label: ctOpened.label, readout: ctOpened.readout, apply: ctOpened.apply }, { min: '45', max: '100', value: '95', off: 'false', text: '95%', label: 'Charge target', readout: '95%', apply: true }, 'the stored 95 % sits on its own position of the 45–100 slider and the editor starts unchanged: ' + JSON.stringify(ctOpened));
    assert.deepEqual(await writes(), [], 'opening the editor writes nothing');
    /* Off, chosen deliberately with the Off preset, is its own stop: empty track, neutral thumb, named Off, and not a 50 % target. */
    await click('.cc-sheet .ct-presets [data-v="0"]');
    const ctOff = await ctState();
    assert.deepEqual({ value: ctOff.value, off: ctOff.off, text: ctOff.text, readout: ctOff.readout, apply: ctOff.apply }, { value: '45', off: 'true', text: 'None', readout: 'None', apply: false }, 'Off sits on the Off stop below 50 %: ' + JSON.stringify(ctOff));
    assert.equal(parseFloat(ctOff.fill), 0, 'the Off stop has an empty track, so Off never looks like 50 %');
    await page.evaluate(() => { window.calls.length = 0; const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const r = root.querySelector('.cc-sheet input[data-ed="target"]'); r.value = '47'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal((await ctState()).readout, 'None', 'dragging inside the Off stop (45–47) stays Off');
    await key('ArrowRight');
    assert.deepEqual([(await ctState()).readout, (await ctState()).value, (await ctState()).off], ['50%', '50', 'false'], 'one deliberate step up from Off is the lowest target, 50 %');
    await key('ArrowLeft');
    assert.deepEqual([(await ctState()).readout, (await ctState()).value, (await ctState()).off], ['None', '45', 'true'], 'one step down from 50 % is Off again');
    await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const r = root.querySelector('.cc-sheet input[data-ed="target"]'); r.value = '46'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal((await ctState()).value, '45', 'a position inside the Off stop is placed on the Off stop when released');
    await page.evaluate(() => { window.calls.length = 0; const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const range = root.querySelector('.cc-sheet input[data-ed="target"]'); range.value = '80'; range.dispatchEvent(new Event('input', { bubbles: true })); range.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.match(await read('.cc-sheet .ct-gauge'), /80%/, 'the gauge follows the draft');
    /* The top of the range takes 1 % steps: a slider position that is not on the 5 % grid snaps to the nearest value a
       save accepts (94 → 95, 97 stays 97), and 97 % is a target, not a legacy value. */
    const fine = await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const r = root.querySelector('.cc-sheet input[data-ed="target"]'); const fire = (type) => r.dispatchEvent(new Event(type, { bubbles: true }));
      r.value = '94'; fire('input'); const duringDrag = r.value; const gauge94 = root.querySelector('.cc-sheet .ct-gauge').textContent; fire('change'); const snapped = r.value;
      const again = root.querySelector('.cc-sheet input[data-ed="target"]'); /* the editor is redrawn when the gesture ends */
      again.value = '97'; again.dispatchEvent(new Event('input', { bubbles: true })); again.dispatchEvent(new Event('change', { bubbles: true })); const r2 = root.querySelector('.cc-sheet input[data-ed="target"]'); return { duringDrag, gauge94: /95%/.test(gauge94), snapped, value: r2.value, legacy: root.querySelectorAll('.cc-sheet [data-ct-legacy]').length }; });
    assert.deepEqual(fine, { duringDrag: '94', gauge94: true, snapped: '95', value: '97', legacy: 0 }, 'the slider is not rewritten while it is dragged (the readouts already show the accepted 95), it is placed on 95 when released, and 97 stays a 1 % step');
    assert.match(await read('.cc-sheet .ct-gauge'), /97%/, 'a 97 % target is drawn');
    /* D-04: the keyboard crosses the 95 % boundary in both directions (1 % above it, 5 % below it) and reaches Off from the lowest target. */
    const walked = [];
    for (const k of ['ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) { await key(k); walked.push((await ctState()).readout); }
    assert.deepEqual(walked, ['96%', '95%', '90%', '85%'], 'from 97 %: 96, 95, then 5 % steps');
    for (let i = 0; i < 7; i++) await key('ArrowLeft');
    assert.equal((await ctState()).readout, '50%', 'the lowest target is 50 %');
    await key('ArrowLeft');
    assert.deepEqual([(await ctState()).readout, (await ctState()).value, (await ctState()).off], ['None', '45', 'true'], 'one more step is Off');
    await key('ArrowRight'); await key('ArrowRight');
    assert.equal((await ctState()).readout, '55%', 'and up again by 5 %');
    for (let i = 0; i < 8; i++) await key('ArrowRight');
    assert.equal((await ctState()).readout, '95%');
    await key('ArrowRight');
    assert.equal((await ctState()).readout, '96%', 'above 95 % the step is 1 %');
    await picture(page, 'screenshots/cc-charge-limit.png', {});
    await click('.cc-sheet [data-act="sheet:cancel"]');
    await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
    assert.deepEqual(await writes(), [], 'Cancel writes nothing');
    /* a target that could not be stored is not told as saved: the sheet stays open with the choice and the error */
    await openSheet('open:charge');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .ct-gauge'));
    await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'), request = panel.request; window.restoreRequest = () => { panel.request = request; }; panel.request = async function (op, data, owner) { if (op === 'config_patch') throw Error('QA rejected target'); return request.call(this, op, data, owner); }; });
    await click('.cc-sheet .ct-presets [data-v="0"]'); await click('.cc-sheet [data-act="sheet:apply"]');
    await wait(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || '').includes('QA rejected target'));
    assert.deepEqual([(await ctState()).readout, (await ctState()).apply], ['None', false], 'the choice stays and Save can be pressed again');
    await page.evaluate(() => window.restoreRequest());
    await click('.cc-sheet [data-act="sheet:cancel"]');
    await wait(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const leave = root.querySelector('[data-leave="yes"]'); if (leave) leave.click(); return root.querySelector('.cc-veil').hidden; });
  };
  /* Intelligent Climate in the schedule editor and the Overview widget (synthetic data, mocked service; nothing reaches a car).
     INTEL_SHOTS=1 also writes the review screenshots (screenshots/intel-*.png, git-ignored). */
  const intelligentGroup = async () => {
    const SHOTS = !!process.env.INTEL_SHOTS, sheet = sel => `(${root()}).querySelector('.cc-sheet ${sel}')`;
    const center = "document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')";
    const click = async selector => { const hit = await page.evaluate(`(() => { const e = (${root()}).querySelector(${JSON.stringify(selector)}); if (e) e.click(); return !!e; })()`); assert.ok(hit, 'missing ' + selector); };
    const shoot = async name => { if (SHOTS) { const tall = /^(range|heating-needed|cooling-needed|outdated|unavailable|card-list|light|narrow|sched-enabled|sched-disabled)$/.test(name), keep = tall ? page.viewportSize() : null; if (tall) await page.setViewportSize({ width: 430, height: 1500 }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(__dirname, '..', 'screenshots', 'intel-' + name + '.png') }); if (tall) await page.setViewportSize(keep); } };
    const cabin = async (temperature, status = 'ok') => { await page.evaluate(`(() => { const c = ${center}; c.data.precondition = { ...c.data.precondition, cabin: { temperature: ${JSON.stringify(temperature)}, status: ${JSON.stringify(status)} } }; c.paintEditor(); })()`); };
    const text = sel => page.evaluate(`${sheet(sel)}?.textContent.replace(/\\s+/g, ' ').trim() || ''`);
    const has = sel => page.evaluate(`!!${sheet(sel)}`);
    const calls = () => page.evaluate(() => window.calls.filter(call => call.op === 'precondition_set').map(call => (call.data || call).value));
    /* the card's preview is the backend's decision: the same cases (tests/intelligent_cases.json) as test_preconditioning.py */
    const { decideIntelligent } = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'custom_components', 'deepal_companion', 'frontend', 'precondition-controls.js')).href);
    const cases = JSON.parse(require('fs').readFileSync(path.join(__dirname, 'intelligent_cases.json'), 'utf8'));
    for (const c of cases) { const got = decideIntelligent({ strategy: c.strategy, heat_below: c.heat_below, cool_above: c.cool_above, target: c.target }, c.cabin, c.status); assert.deepEqual({ activate: got.activate, mode: got.mode, reason: got.reason }, c.expect, 'preview decision ' + JSON.stringify(c)); }
    /* the backend gives a new schedule its id */
    await page.evaluate(() => { const set = window.pageMocks.precondition_set; window.pageMocks.precondition_set = payload => { (payload.value?.schedules || []).forEach((item, index) => { if (!item.id) item.id = 'new' + index; }); return set(payload); }; });
    await page.evaluate(() => { window.calls.length = 0; });
    await openSheet('open:schedules');
    await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || '').includes('Morning'));
    await click('.cc-sheet [data-act="sched-new"]');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet input[data-ed="name"]'));
    /* one line for each setting; it opens where it stands, one at a time */
    const fold = async key => { if (!(await page.evaluate(`${sheet('[data-act="ed-fold:' + key + '"]')}.getAttribute('aria-expanded') === 'true'`))) await click('.cc-sheet [data-act="ed-fold:' + key + '"]'); };
    const RING = '.se-temp input[type=range]';
    /* 1. off by default: the usual lines, no intelligent controls and no preview */
    assert.equal(await page.evaluate(`${sheet('[data-toggle="ed-intelligent"]')}.checked`), false, 'Intelligent Climate is off by default');
    assert.equal(await has('.ir'), false, 'no activation range while it is off');
    assert.equal(await has('.se-temp'), false, 'the temperature is one closed line');
    await fold('temperature'); assert.equal(await has('.se-temp'), true, 'that opens the usual cabin temperature control');
    await fold('duration'); assert.deepEqual([await has('.se-temp'), await has('.se-dset')], [false, true], 'one line is open at a time'); await fold('temperature');
    assert.equal(await has('.ic-prev'), false, 'a standard schedule adds no preview: the editor stays short');
    /* 1b. the time and the summary lead; a new schedule is enabled when it is saved, so it has no switch for that yet */
    assert.deepEqual(await page.evaluate(`[...${sheet('.se')}.children].slice(0, 4).map(e => e.classList[0])`), ['dk-clock', 'dk-chips', 'dk-seg', 'dk-days'], 'time, summary, Ready by or Start at, days');
    assert.equal(await has('[data-toggle="ed-enabled"]'), false, 'no enabled switch on a new schedule');
    assert.equal(await page.evaluate(`${center}.editor.draft.enabled`), true, 'a new schedule starts enabled');
    /* 2. on: ONE range with two handles; no mode selector, no separate stepper blocks, no passive band */
    await click('.cc-sheet [data-toggle="ed-intelligent"]');
    for (const gone of ['.ic-seg', '[data-strategy]', '.ic-cond', '[data-ic-val]', '.ic-band', '.ic-bar', '.ic-cur', 'button.ic-pm']) assert.equal(await has(gone), false, gone + ' no longer exists');
    assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ir').length`), 1, 'exactly one range control');
    assert.equal((await text('[data-se-val="temperature"]')).replace(/\s/g, ''), '21°C', 'the temperature line shows the cabin target');
    const shown = await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet .se-temp [data-dk-val], .cc-sheet .ir-v')].map(e => e.textContent.replace(/\\s/g, ''))`);
    assert.deepEqual(shown, ['21°C', '18°', '26°'], 'the target starts at the Comfort Defaults temperature, the handles show their own temperature ' + JSON.stringify(shown));
    assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet [data-ir-th]')].map(e => [e.getAttribute('role'), e.getAttribute('aria-label'), e.getAttribute('aria-valuenow'), e.getAttribute('aria-valuemin'), e.getAttribute('aria-valuemax')])`),
      [['slider', 'Heat below', '18', '5', '21'], ['slider', 'Cool above', '26', '21', '40']], 'both handles are labelled sliders whose limits are the canonical ones');
    assert.match(await text('.ir-leg'), /Heat.*18.*26.*Skip.*Cool/, 'the legend names the three regions');
    assert.equal(await page.evaluate(`${sheet(RING)}.value`), '21', 'the ring sits on the target');
    assert.equal(await has('.ic-act .ic-lab'), true, 'one short title above the range');
    /* 3. the preview follows the one decision contract and describes what WOULD happen, never a running climate */
    const previews = [[null, 'unavailable', /Temperature unavailable.*fresh temperature reading cannot be obtained/, 'neutral', 'unavailable'], [12, 'stale', /Temperature outdated.*Vehicle data will be refreshed at scheduled start\./, 'neutral', 'outdated'],
      [12, 'ok', /Heating needed.*12\s?°C → 21\s?°C.*Cabin temperature is up to date/, 'heat', 'heating-needed'], [31, 'ok', /Cooling needed.*31\s?°C → 21\s?°C/, 'cool', 'cooling-needed'],
      [22, 'ok', /No activation needed.*22\s?°C · Within selected range/, 'ok', ''], [18, 'ok', /No activation needed/, 'ok', ''], [26, 'ok', /No activation needed/, 'ok', ''],
      [17.9, 'ok', /Heating needed/, 'heat', ''], [26.1, 'ok', /Cooling needed/, 'cool', '']];
    for (const [value, status, pattern, tone, name] of previews) {
      await cabin(value, status); const preview = await text('.ic-prev'); assert.match(preview, pattern, 'preview for ' + value + ' ' + status);
      assert.equal(await page.evaluate(`${sheet('.ic-prev')}.dataset.tone`), tone, 'tone for ' + value + ' ' + status);
      assert.equal(/Vehicle data will refresh at scheduled start if outdated\./.test(preview), status !== 'stale', 'the refresh information row is shown, except for an outdated reading whose own message already says it');
      assert.equal(/Running|Climate active|is running/.test(preview), false, 'the preview never implies a running climate');
      if (status !== 'ok') assert.equal(/Heating needed|Cooling needed/.test(preview), false, 'no definitive decision on a reading that is not current');
      if (name) await shoot(name);
    }
    await cabin(23); assert.equal(await has('.ir-cab'), true, 'a current reading draws the cabin marker');
    assert.equal(await page.evaluate(`${sheet('.ir-cab')}.getAttribute('aria-hidden')`), 'true', 'the marker is not a control');
    await cabin(23, 'stale'); assert.equal(await has('.ir-cab'), false, 'an outdated reading draws no marker');
    await cabin(23); await shoot('range');
    /* 4. dragging: real mouse, one gesture travels the range; nothing is redrawn, requested or saved while it moves */
    const box = sel => page.evaluate(`(() => { const r = ${sheet(sel)}.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    const draft = () => page.evaluate(`({ ...${center}.editor.draft.intelligent })`);
    await page.evaluate(`window.__keep = ${sheet('.ic-act')}; window.calls.length = 0; window.__scroll = ${sheet('.sh-body')}.scrollTop`);
    let heat = await box('[data-ir-th="heat_below"]'); const track = await box('.ir-box');
    await page.mouse.move(heat.x + heat.w / 2, heat.y + heat.h / 2); await page.mouse.down();
    await page.mouse.move(heat.x + heat.w / 2 - 40, heat.y + 2, { steps: 5 });
    const mid = await draft(); assert.ok(mid.heat_below < 18, 'dragging left lowers the heating temperature while the button is still down: ' + mid.heat_below);
    assert.equal((await text('.ir-v[data-ir-v="heat_below"]')).replace(/\s/g, ''), mid.heat_below + '°', 'the label above the handle follows immediately');
    assert.equal((await draft()).cool_above, 26, 'the other handle is never moved');
    await page.mouse.move(track.x + track.w + 200, heat.y + 2, { steps: 8 }); /* far past the right end */
    const high = await draft(); assert.equal(high.heat_below, 21, 'the heating handle stops at the cabin target: ' + high.heat_below);
    assert.deepEqual([high.target, high.cool_above], [21, 26], 'no other temperature is changed to resolve the combination');
    await page.mouse.move(track.x - 200, heat.y + 2, { steps: 8 }); assert.equal((await draft()).heat_below, 5, 'the heating handle stops at the lower bound');
    await page.mouse.up();
    assert.equal(await page.evaluate(`${sheet('.ic-act')} === window.__keep`), true, 'the editor was not redrawn');
    assert.equal(await page.evaluate(`${sheet('.sh-body')}.scrollTop === window.__scroll`), true, 'the page did not jump');
    assert.deepEqual(await calls(), [], 'nothing is sent while dragging');
    assert.match(await text('.ir-leg'), /5.*26.*Skip/, 'the legend follows the handles');
    /* the cooling handle: it cannot cross the target */
    const cool = await box('[data-ir-th="cool_above"]');
    await page.mouse.move(cool.x + cool.w / 2, cool.y + cool.h / 2); await page.mouse.down(); await page.mouse.move(track.x - 200, cool.y + 2, { steps: 8 });
    assert.equal((await draft()).cool_above, 21, 'the cooling handle stops at the cabin target'); await page.mouse.move(track.x + track.w + 200, cool.y + 2, { steps: 8 });
    assert.equal((await draft()).cool_above, 40, 'the cooling handle stops at the upper bound'); await page.mouse.up();
    /* touch: the same gesture from a touch pointer, with the page scroll disabled on the handle */
    assert.equal(await page.evaluate(`getComputedStyle(${sheet('[data-ir-th]')}).touchAction`), 'none', 'a touch on a handle never scrolls the page');
    await page.evaluate(`(() => { const e = ${center}.editor; e.draft.intelligent = { ...e.draft.intelligent, heat_below: 18, cool_above: 26 }; ${center}.paintEditor(); })()`);
    await page.evaluate(`(() => { const th = ${sheet('[data-ir-th="heat_below"]')}, r = th.getBoundingClientRect(), fire = (type, x) => th.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: r.y + 10, bubbles: true, cancelable: true, button: 0 })); fire('pointerdown', r.right - 6); fire('pointermove', r.right - 40); fire('pointermove', r.right - 70); fire('pointerup', r.right - 70); })()`);
    const touched = await draft(); assert.ok(touched.heat_below < 18 && touched.heat_below >= 5, 'a touch drag moves the heating handle: ' + touched.heat_below);
    /* keyboard: arrows step 0.5, Page keys 2, Home and End the limits; each key is one change and the handle keeps focus */
    await page.evaluate(`${sheet('[data-ir-th="heat_below"]')}.focus()`);
    await page.keyboard.press('Home'); assert.equal((await draft()).heat_below, 5, 'Home goes to the lower bound');
    await page.keyboard.press('ArrowRight'); assert.equal((await draft()).heat_below, 5.5, 'an arrow steps 0.5');
    await page.keyboard.press('PageUp'); assert.equal((await draft()).heat_below, 7.5, 'Page Up steps 2');
    await page.keyboard.press('End'); assert.equal((await draft()).heat_below, 21, 'End goes to the highest value the rules allow');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft'); assert.equal((await draft()).heat_below, 18, 'the arrow keys step down');
    assert.equal(await page.evaluate(`${sheet('[data-ir-th="heat_below"]')} === (${root()}).activeElement`), true, 'the handle keeps focus');
    assert.equal((await page.evaluate(`${sheet('[data-ir-th="heat_below"]')}.getAttribute('aria-valuetext')`)).replace(/\s/g, ''), '18°C', 'the screen-reader value follows');
    await page.evaluate(`${sheet('[data-ir-th="cool_above"]')}.focus()`); await page.keyboard.press('Home'); assert.equal((await draft()).cool_above, 21, 'Home on the cooling handle stops at the cabin target');
    await page.keyboard.press('End'); for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft'); assert.equal((await draft()).cool_above, 36, 'the cooling handle steps from the upper bound');
    assert.deepEqual(await calls(), [], 'the keyboard sends nothing either');
    /* the cabin target stays between the thresholds */
    await page.evaluate(`(() => { const e = ${center}.editor; e.draft.intelligent = { ...e.draft.intelligent, heat_below: 18, cool_above: 26, target: 21 }; ${center}.paintEditor(); })()`);
    const setTarget = value => page.evaluate(`(() => { const i = ${sheet(RING)}; i.value = ${JSON.stringify(String(value))}; i.dispatchEvent(new Event('input', { bubbles: true })); return i.value; })()`);
    assert.equal(await setTarget(24), '24', 'a target inside the interval is accepted'); assert.equal((await draft()).target, 24);
    assert.equal(await setTarget(30), '26', 'the target cannot pass the cooling temperature'); assert.equal((await draft()).target, 26);
    assert.equal(await setTarget(18), '18', 'the target may equal the heating temperature'); assert.equal((await draft()).target, 18);
    assert.equal(await setTarget(32), '26', 'and is held at the cooling temperature from below too');
    await page.evaluate(`(() => { const e = ${center}.editor; e.draft.intelligent = { ...e.draft.intelligent, target: 21 }; ${center}.paintEditor(); })()`);
    /* 5. the shared rules of the range, without a browser */
    const { intelligentSet, intelligentLimits, intelligentTargetLimits, intelligentProblem } = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'custom_components', 'deepal_companion', 'frontend', 'precondition-controls.js')).href);
    const auto = { enabled: true, strategy: 'auto', target: 24, heat_below: 20, cool_above: 26 };
    assert.deepEqual(intelligentLimits(auto), { heat: [5, 24], cool: [24, 40] }, 'the limits come from the other values');
    assert.equal(intelligentSet(auto, 'heat_below', 30).heat_below, 24, 'heat cannot pass the target'); assert.equal(intelligentSet({ ...auto, target: 26, cool_above: 26 }, 'heat_below', 30).heat_below, 25.5, 'heat stays below cool by one step');
    assert.equal(intelligentSet(auto, 'cool_above', 10).cool_above, 24, 'cool cannot pass the target'); assert.equal(intelligentSet({ ...auto, target: 18, heat_below: 18 }, 'cool_above', 10).cool_above, 18.5, 'cool stays above heat by one step');
    assert.equal(intelligentSet(auto, 'heat_below', 20.26).heat_below, 20.5, 'values snap to half degrees'); assert.equal(intelligentSet(auto, 'heat_below', 20), auto, 'an unchanged value returns the same object');
    assert.deepEqual(intelligentTargetLimits(auto), [20, 26], 'the target lies between the thresholds');
    assert.deepEqual(intelligentTargetLimits({ ...auto, heat_below: 5, cool_above: 40 }), [18, 32], 'and always inside the vehicle range');
    for (let h = 5; h <= 40; h += 0.5) for (const [c, tg] of [[26, 22], [26.5, 26], [19, 19], [40, 32]]) {
      const cfg = { enabled: true, strategy: 'auto', heat_below: h, cool_above: c, target: tg };
      for (const field of ['heat_below', 'cool_above']) for (const value of [5, 18, 21.5, 26, 40]) if (!intelligentProblem(cfg)) assert.equal(intelligentProblem(intelligentSet(cfg, field, value)), '', 'a valid combination stays valid: ' + JSON.stringify(cfg) + ' ' + field + ' ' + value);
    }
    assert.notEqual(intelligentProblem({ ...auto, heat_below: 27 }), '', 'the canonical rule still rejects an impossible interval');
    /* 6. legacy Heat-only and Cool-only schedules keep their behaviour until the owner converts them */
    await click('.cc-sheet [data-act="sheet:cancel"]').catch(() => {}); if (!(await page.evaluate(`(${root()}).querySelector('.cc-veil').hidden`))) await closeSheet();
    await page.evaluate(`(() => { const p = ${center}.data.precondition; const base = p.config.schedules.find(s => s.id === 's1'); p.config.schedules = [base, { ...base, id: 'legacyheat', name: 'Old heat', intelligent: { enabled: true, strategy: 'heat', target: 22, heat_below: 18, cool_above: 26 } }, { ...base, id: 'legacycool', name: 'Old cool', intelligent: { enabled: true, strategy: 'cool', target: 22, heat_below: 18, cool_above: 26 } }]; window.ccState.precondition.schedules = structuredClone(p.config.schedules); ${center}.paint(); })()`);
    await openSheet('open:schedules'); await click('.cc-sheet [data-act="sched-edit:legacyheat"]');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .ir'));
    assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet [data-ir-th]')].map(e => e.dataset.irTh)`), ['heat_below'], 'a Heat-only schedule shows only its own handle');
    assert.match(await text('.ic-legacy'), /Heat only: starts only below 18\s?°C\..*Switch to automatic/, 'the compatibility note says what the schedule does');
    await cabin(27); assert.match(await text('.ic-prev'), /No activation needed.*27\s?°C · Outside the activation range/, 'a hot cabin does not start a Heat-only schedule'); await cabin(12); assert.match(await text('.ic-prev'), /Heating needed/);
    await page.evaluate(() => { window.calls.length = 0; }); await click('.cc-sheet [data-act="sheet:apply"]');
    await page.waitForFunction(() => window.calls.some(call => call.op === 'precondition_set'));
    assert.deepEqual((await calls())[0].schedules.find(item => item.id === 'legacyheat').intelligent, { enabled: true, strategy: 'heat', target: 22, heat_below: 18, cool_above: 26 }, 'saving without converting keeps the Heat-only behaviour exactly');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="sched-edit:legacycool"]'));
    await click('.cc-sheet [data-act="sched-edit:legacycool"]');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .ir'));
    assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet [data-ir-th]')].map(e => e.dataset.irTh)`), ['cool_above'], 'a Cool-only schedule shows only its own handle');
    await cabin(12); assert.match(await text('.ic-prev'), /No activation needed.*Outside the activation range/, 'a cold cabin does not start a Cool-only schedule'); await cabin(31); assert.match(await text('.ic-prev'), /Cooling needed/);
    await click('.cc-sheet .ic-legacy button');
    assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet [data-ir-th]')].map(e => e.dataset.irTh)`), ['heat_below', 'cool_above'], 'one explicit tap converts to automatic: both handles appear');
    assert.equal(await has('.ic-legacy'), false, 'the note is gone after the conversion'); assert.deepEqual(await draft(), { enabled: true, strategy: 'auto', target: 22, heat_below: 18, cool_above: 26 }, 'only the strategy changed');
    await page.evaluate(() => { window.calls.length = 0; }); await click('.cc-sheet [data-act="sheet:apply"]');
    await page.waitForFunction(() => window.calls.some(call => call.op === 'precondition_set'));
    assert.equal((await calls())[0].schedules.find(item => item.id === 'legacycool').intelligent.strategy, 'auto', 'the converted schedule is saved as automatic');
    assert.equal((await calls())[0].schedules.find(item => item.id === 'legacyheat').intelligent.strategy, 'heat', 'the other legacy schedule is untouched');
    await closeSheet();
    await page.evaluate(`(() => { const p = ${center}.data.precondition; p.config.schedules = p.config.schedules.filter(s => s.id === 's1'); window.ccState.precondition.schedules = window.ccState.precondition.schedules.filter(s => s.id === 's1'); ${center}.paint(); })()`);
    /* 7. save and reopen */
    await openSheet('open:schedules'); await click('.cc-sheet [data-act="sched-new"]');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet input[data-ed="name"]'));
    await click('.cc-sheet [data-toggle="ed-intelligent"]');
    await page.evaluate(`window.calls.length = 0`);
    await fold('temperature');
    heat = await box('[data-ir-th="heat_below"]'); await page.mouse.move(heat.x + heat.w / 2, heat.y + heat.h / 2); await page.mouse.down(); await page.mouse.move(heat.x + heat.w / 2 + 25, heat.y + 2, { steps: 4 }); await page.mouse.up();
    await click('.cc-sheet [data-ed-step="temperature"][data-v="0.5"]');
    await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const i = root.querySelector('.cc-sheet input[data-ed="name"]'); i.value = 'Smart'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    const dragged = await draft();
    await click('.cc-sheet [data-act="sheet:apply"]');
    await page.waitForFunction(() => window.calls.some(call => call.op === 'precondition_set'));
    const saved = (await calls())[0].schedules.find(item => item.name === 'Smart');
    assert.ok(dragged.heat_below > 18, 'the drag moved the heating temperature');
    assert.deepEqual(saved.intelligent, { enabled: true, strategy: 'auto', target: 21.5, heat_below: dragged.heat_below, cool_above: 26 }, 'the saved schedule carries exactly the dragged values and the automatic strategy');
    assert.equal((await calls())[0].schedules.find(item => item.id === 's1').intelligent, undefined, 'a standard schedule is sent without any intelligent field');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="sched-edit:s1"]'));
    const smart = await page.evaluate(`${center}.data.precondition.config.schedules.find(s => s.name === 'Smart').id`);
    /* the Sparkles icon: green for the intelligent schedule after its name, none for the standard one */
    const sparks = () => page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet .sc')].map(card => { const m = card.querySelector('.ic-spark'); return [card.querySelector('.sc-top strong').firstChild.textContent.trim(), m ? m.dataset.on + '|' + m.getAttribute('aria-label') + '|' + m.title + '|' + (m.parentElement.tagName === 'STRONG') : 'none']; })`);
    await page.evaluate(`(() => { ${center}.data.precondition.config.scheduling_enabled = true; ${center}.paintEditor(); })()`);
    const marked = await sparks(); assert.deepEqual(marked.filter(item => item[1] !== 'none'), [['Smart', 'true|Intelligent Climate|Intelligent Climate|true']], 'the list marks only the intelligent schedule, inline after its name'); assert.ok(marked.length >= 2, 'the standard schedule is listed without a mark');
    await shoot('card-list');
    /* Save, Cancel and reopen of the enabled state */
    const enabledOf = id => page.evaluate(`${center}.data.precondition.config.schedules.find(s => s.id === ${JSON.stringify(id)}).enabled`);
    await click('.cc-sheet [data-act="sched-edit:s1"]'); await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .se-en'));
    assert.equal(await page.evaluate(`${sheet('.se-en')}.dataset.on`), String(await enabledOf('s1')), 'editing keeps the saved enabled state');
    assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet [data-toggle="ed-enabled"]').length`), 1, 'one Schedule enabled switch');
    assert.match(await text('.se-en'), /^Schedule enabled\s?Ready for scheduled execution/, 'enabled title and subtitle'); await shoot('sched-enabled');
    await page.evaluate(`window.__name = ${sheet('input[data-ed="name"]')}; window.__sc = ${sheet('.sh-body')}.scrollTop; window.calls.length = 0`);
    await click('.cc-sheet [data-toggle="ed-enabled"]');
    assert.match(await text('.se-en'), /^Schedule enabled\s?Schedule will not run/, 'the line says what the switch means now');
    assert.equal(await page.evaluate(`${sheet('.se-en')}.dataset.on`), 'false');
    assert.equal(await page.evaluate(`${sheet('input[data-ed="name"]')} === window.__name && ${sheet('.sh-body')}.scrollTop === window.__sc`), true, 'toggling redraws nothing and the page does not move');
    assert.equal(await page.evaluate(`${sheet('input[data-ed="name"]')}.disabled || ${sheet('input[data-ed="time"]')}.disabled`), false, 'the other settings stay editable while disabled');
    assert.equal(await page.evaluate(`${center}.editor.draft.enabled`), false, 'only the draft changed'); assert.deepEqual(await calls(), [], 'nothing is sent by the switch'); await shoot('sched-disabled');
    await click('.cc-sheet [data-act="sheet:cancel"]');
    assert.equal(await enabledOf('s1'), true, 'Cancel discards the change');
    await openSheet('open:schedules');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="sched-edit:s1"]'));
    await click('.cc-sheet [data-act="sched-edit:s1"]'); await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .se-en'));
    await click('.cc-sheet [data-toggle="ed-enabled"]'); await page.evaluate(() => { window.calls.length = 0; }); await click('.cc-sheet [data-act="sheet:apply"]');
    await page.waitForFunction(() => window.calls.some(call => call.op === 'precondition_set'));
    assert.equal((await calls())[0].schedules.find(item => item.id === 's1').enabled, false, 'Save schedule persists the disabled state');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="sched-edit:s1"]'));
    await click('.cc-sheet [data-act="sched-edit:s1"]'); await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .se-en'));
    assert.equal(await page.evaluate(`${sheet('.se-en')}.dataset.on`), 'false', 'reopening shows it disabled');
    await click('.cc-sheet [data-toggle="ed-enabled"]'); await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.calls.filter(call => call.op === 'precondition_set').length > 1);
    assert.equal(await enabledOf('s1'), true, 'the schedule is enabled again');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="sched-edit:s1"]'));
    await click('.cc-sheet [data-act="sched-edit:' + smart + '"]');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-toggle="ed-intelligent"]'));
    assert.equal(await page.evaluate(`${sheet('[data-toggle="ed-intelligent"]')}.checked`), true, 'the saved schedule reopens with Intelligent Climate on');
    assert.deepEqual(await draft(), saved.intelligent, 'and with the saved values');
    assert.equal(await page.evaluate(`${sheet('[data-ir-th="heat_below"]')}.getAttribute('aria-valuenow')`), String(dragged.heat_below), 'the handle sits on the saved value');
    await page.evaluate(() => { window.calls.length = 0; });
    await click('.cc-sheet [data-toggle="ed-intelligent"]');
    await click('.cc-sheet [data-act="sheet:apply"]');
    await page.waitForFunction(() => window.calls.some(call => call.op === 'precondition_set'));
    assert.deepEqual((await calls())[0].schedules.find(item => item.id === smart).intelligent, { ...saved.intelligent, enabled: false }, 'switching it off keeps the configured values');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="sched-edit:s1"]'));
    assert.deepEqual((await sparks()).filter(item => item[1] !== 'none'), [['Smart', 'false|Intelligent Climate|Intelligent Climate|true']], 'a disabled Intelligent Climate leaves a muted icon');
    /* 8. Overview: the icon beside the schedule name and time, never a text badge; a standard schedule is unchanged */
    await closeSheet();
    await page.evaluate(`(() => { const c = ${center}; const p = c.data.precondition; const next = p.upcoming[0].next_start; p.config.schedules = [{ ...p.config.schedules[0], name: 'Morning', intelligent: { enabled: true, strategy: 'auto', target: 22, heat_below: 18, cool_above: 26 } }]; p.config.scheduling_enabled = true; p.upcoming = [{ id: p.config.schedules[0].id, next_start: next, next_stop: null, last: null }]; c.paint(); })()`);
    const pre = () => page.evaluate(`(${root()}).querySelector('.w-pre .nr2')?.textContent.replace(/\\s+/g, ' ').trim() || ''`);
    assert.match(await pre(), /Morning.*Below 18°.*Above 26°|Below 18°.*Above 26°.*Morning/, 'the Overview shows the name and both conditions');
    assert.equal(await page.evaluate(`(${root()}).querySelector('.w-pre').textContent.includes('Intelligent')`), false, 'no Intelligent text badge');
    assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.w-pre .ic-spark')].map(m => m.dataset.on)`), ['true', 'true'], 'the next-run line and the schedule row carry the green icon');
    assert.equal(await page.evaluate(`(${root()}).querySelector('.w-pre').textContent.includes('Climate active')`), false, 'an intelligent schedule never implies a running climate');
    await page.evaluate(`(() => { const c = ${center}; c.data.precondition.config.scheduling_enabled = false; c.paint(); })()`);
    assert.equal((await page.evaluate(`[...(${root()}).querySelectorAll('.w-pre .ic-spark')].map(m => m.dataset.on)`)).includes('true'), false, 'with master scheduling off the icon is muted');
    await page.evaluate(`(() => { const c = ${center}; c.data.precondition.config.scheduling_enabled = true; c.paint(); })()`);
    for (const [strategy, want] of [['heat', /Below 18°/], ['cool', /Above 26°/]]) {
      await page.evaluate(`(() => { const c = ${center}; c.data.precondition.config.schedules[0].intelligent.strategy = ${JSON.stringify(strategy)}; c.paint(); })()`);
      const line = await pre(); assert.match(line, want, strategy + ' shows its own condition');
      assert.equal(/Below 18°.*Above 26°|Above 26°.*Below 18°/.test(line), false, strategy + ' shows only one condition');
    }
    await page.evaluate(`(() => { const c = ${center}; delete c.data.precondition.config.schedules[0].intelligent; c.paint(); })()`);
    assert.equal(await page.evaluate(`!!(${root()}).querySelector('.w-pre .nr2-cond, .w-pre .ic-spark')`), false, 'a standard schedule keeps the existing presentation');
    /* 9. responsive: no overflow, overlap or small touch target at the phone widths, tablet and desktop */
    await openSheet('open:schedules');
    await click('.cc-sheet [data-act="sched-new"]');
    await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-toggle="ed-intelligent"]'));
    await click('.cc-sheet [data-toggle="ed-intelligent"]'); await cabin(12);
    const keep = await page.viewportSize();
    const overlap = (a, b) => !(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top || b.bottom <= a.top);
    for (const [width, height] of [[320, 740], [390, 844], [430, 932], [768, 1024], [1280, 900]]) {
      await page.setViewportSize({ width, height });
      /* measured after a drawn frame: the highlight of a choice bar follows a resize in a ResizeObserver, which runs before the
         paint, so its old width is never seen */
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      for (const [h, c, tg] of [[18, 26, 22], [21, 21.5, 21], [5, 40, 18], [20.5, 21, 21], [5, 5.5, 18]]) {
        await page.evaluate(`(() => { const e = ${center}.editor; e.draft.intelligent = { ...e.draft.intelligent, strategy: 'auto', heat_below: ${h}, cool_above: ${c}, target: ${tg} }; ${center}.paintEditor(); })()`);
        const geo = await page.evaluate(`(() => { const b = ${sheet('.sh-body')}, r = e => { const k = e.getBoundingClientRect(); return { left: k.left, right: k.right, top: k.top, bottom: k.bottom }; }, q = s => r(b.querySelector(s));
          const bad = [...b.querySelectorAll('.ic *')].filter(e => e.getBoundingClientRect().width > 0 && (e.getBoundingClientRect().right > b.getBoundingClientRect().right + 1 || e.getBoundingClientRect().left < b.getBoundingClientRect().left - 1)).map(e => String(e.className.baseVal ?? e.className));
          return { scroll: b.scrollWidth - b.clientWidth, bad, th: [q('[data-ir-th="heat_below"]'), q('[data-ir-th="cool_above"]')], v: [q('.ir-v[data-ir-v="heat_below"]'), q('.ir-v[data-ir-v="cool_above"]')], box: q('.ir-box') }; })()`);
        const tag = ' at ' + width + ' for ' + [h, c, tg];
        assert.deepEqual([geo.scroll <= 0, geo.bad], [true, []], 'no horizontal overflow' + tag + ': ' + JSON.stringify(geo.bad));
        assert.equal(overlap(geo.th[0], geo.th[1]), false, 'the handles never overlap' + tag);
        assert.equal(overlap(geo.v[0], geo.v[1]), false, 'the temperature labels never overlap' + tag);
        for (const v of geo.v) assert.ok(v.left >= geo.box.left - 1 && v.right <= geo.box.right + 1, 'a label stays inside the range' + tag);
        assert.ok(await page.evaluate(`(() => { const e = ${sheet('.dk-list')}.getBoundingClientRect(), b = ${sheet('.sh-body')}.getBoundingClientRect(); return e.left >= b.left - 1 && e.right <= b.right + 1; })()`), 'the list of settings fits' + tag);
        assert.ok(geo.th[0].bottom - geo.th[0].top >= 28, 'the handle is large enough to hold');
      }
      await page.evaluate(`(() => { const e = ${center}.editor; e.draft.intelligent = { ...e.draft.intelligent, heat_below: 18, cool_above: 26, target: 22 }; ${center}.paintEditor(); })()`);
      const small = await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet .ic button')].filter(b => b.getBoundingClientRect().width < 38 || b.getBoundingClientRect().height < 38).length`);
      assert.equal(small, 0, 'every button is at least 38 px at ' + width);
      if (width === 320) { await page.setViewportSize({ width, height: 1500 }); await shoot('narrow'); await page.setViewportSize({ width, height }); }
    }
    await fold('temperature'); await page.evaluate(`(() => { ${sheet('.sh-body')}.scrollTop = 180; })()`);
    await click('.cc-sheet [data-ed-step="temperature"][data-v="0.5"]');
    assert.ok(await page.evaluate(`${sheet('.sh-body')}.scrollTop >= 150`), 'a step keeps the scroll position');
    await page.setViewportSize(keep);
    await page.evaluate(() => { window.testHass.themes = { darkMode: false }; const panel = document.querySelector('deepal-companion-panel'), hosts = [document.documentElement, panel, panel.shadowRoot.querySelector('deepal-companion-control-center')]; for (const [k, v] of Object.entries({ '--card-background-color': '#ffffff', '--primary-text-color': '#1b1b1f', '--secondary-text-color': '#5c5f66', '--rgb-primary-text-color': '27,27,31', '--divider-color': '#d9dbe0', '--primary-background-color': '#f3f4f7' })) for (const host of hosts) host.style.setProperty(k, v); const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); c.panel.hass = window.testHass; c.paint(); });
    await shoot('light');
    await page.evaluate(() => { for (const k of ['--card-background-color', '--primary-text-color', '--secondary-text-color', '--rgb-primary-text-color', '--divider-color', '--primary-background-color']) for (const host of [document.documentElement, document.querySelector('deepal-companion-panel'), document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')]) host.style.removeProperty(k); });
    await page.evaluate(() => { window.testHass.themes = { darkMode: true }; const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); c.panel.hass = window.testHass; c.paint(); });
    await click('.cc-sheet [data-act="sheet:cancel"]').catch(() => {});
    if (!(await page.evaluate(`(${root()}).querySelector('.cc-veil').hidden`))) await closeSheet();
    /* leave the shared mock as the later tests expect it: only the original schedule */
    await page.evaluate(`(() => { window.ccState.precondition.schedules = window.ccState.precondition.schedules.filter(item => item.id === 's1'); delete window.ccState.precondition.schedules[0].intelligent; ${center}.data.precondition.config.schedules = ${center}.data.precondition.config.schedules.filter(item => item.id === 's1'); })()`);
  };
  /* The Overview Preconditioning widget module, as a group of its own (a failure there no longer reruns the whole Control Center flow) */
  const preconditionGroup = () => require('./test_overview_precondition.cjs')(page);
  if (ONLY === 'precondition') { await group('precondition', preconditionGroup); return; }
  if (ONLY === 'intelligent') { await group('intelligent', intelligentGroup); return; }
  if (ONLY === 'charge') { await group('charge', chargeGroup); return; }
  await openSheet('open:schedules');
  await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || '').includes('Morning'));
  /* P5 WS06 Climate Center: the card's quick panel (manual Start/Stop through precondition_start/stop) sits above the
     schedules, sends nothing when it opens, and is not shown inside a schedule draft; the last runs are listed. */
  const quick = `(${root()}).querySelector('.cc-sheet [data-pc-now]')`;
  await page.waitForFunction(`!!${quick}?.shadowRoot?.querySelector('.pc.q [data-cmd="precondition_start"]')`);
  assert.equal(await page.evaluate(() => window.calls.filter(call => /^precondition_(start|stop)$/.test(call.op)).length + window.serviceCalls.length), 0, 'opening the Climate Center sends no command');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.cc-sheet .cl-hist')`), true, 'recent runs are listed');
  await page.evaluate(() => { window.__quickHost = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-pc-now]'); });
  await picture(page, 'screenshots/cc-schedules.png', {});
  /* The schedule editor writes once, through precondition_set, only on Save. */
  await click('.cc-sheet [data-act="sched-edit:s1"]');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet input[data-ed="name"]'));
  assert.equal(await page.evaluate(`!${quick}`), true, 'no manual command control while a schedule draft is open');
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

  await group('intelligent', intelligentGroup);
  await group('charge', chargeGroup);

  /* CC-13/14: Charger Setup segments are equal and the target has its own editor. */
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('charger-setup'));
  await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  await page.waitForFunction(`!!(${canon()})?.querySelector('.cl [data-f="mode"] button')`);
  const segWidths = await page.evaluate(`[...(${canon()}).querySelectorAll('.cl [data-f="mode"] button')].map(b => Math.round(b.getBoundingClientRect().width))`);
  assert.ok(Math.max(...segWidths) - Math.min(...segWidths) <= 1, 'the mode segments are equal: ' + segWidths);
  assert.equal(await page.evaluate(`(${canon()}).querySelectorAll('.cl .cl-tile, .cl input[type=range]').length`), 0, 'Charger Setup does not repeat the charge target');
  await closeSheet();

  /* CC-15: Record Service opens the Maintenance workspace's own editor (no native dialog); the sheet header carries its
     title and a Back, and Escape returns to Maintenance before it closes the sheet. */
  await page.evaluate(() => { window.calls.length = 0; });
  await click('.w-maint [data-act="open:record"]');
  await page.waitForFunction(`!!(${canon()})?.querySelector('.ed[data-editor=record]')`, null, { timeout: 8000 });
  const recordHead = await page.evaluate(`(() => { const r = ${root()}; return { title: r.querySelector('.cc-sheet .sh h2').textContent, back: !!r.querySelector('.cc-sheet .sh [data-act="sheet-back"]'), dialogs: (${canon()}).querySelectorAll('dialog').length }; })()`);
  assert.ok(recordHead.title === 'Record Service' && recordHead.back && recordHead.dialogs === 0, 'Record Service is an in-sheet editor: ' + JSON.stringify(recordHead));
  await page.keyboard.press('Escape');
  await page.waitForFunction(`!(${canon()})?.querySelector('.ed') && (${root()}).querySelector('.cc-sheet .sh h2')?.textContent === 'Maintenance'`);
  assert.deepEqual(await writes(), [], 'leaving Record Service writes nothing');
  if (!(await page.evaluate(`(${root()}).querySelector('.cc-veil').hidden`))) await closeSheet();

  /* BUG-03 and BUG-08: the Energy workspace is interactive and its list follows the selected period. */
  await page.evaluate(() => { window.calls.length = 0; });
  await openSheet('open:energy');
  /* the history opens on the week; the fixture charges are 1 and 2 days old, so on a Monday or Tuesday they are outside it: use the month, which always holds both */
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="period"][data-value="month"]'));
  /* Week, Month and Custom: one width, on one line, also with the longer words of the other languages on a phone */
  {
    const before = page.viewportSize(), sizes = {};
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      sizes[width] = await page.evaluate(() => {
        const seg = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .en-period'), buttons = [...seg.querySelectorAll(':scope > button')], own = buttons.map(b => b.textContent), out = {};
        for (const [lang, words] of Object.entries({ en: own, de: ['Woche', 'Monat', 'Benutzerdefiniert'], el: ['Εβδομάδα', 'Μήνας', 'Προσαρμοσμένο'], es: ['Semana', 'Mes', 'Personalizado'], it: ['Settimana', 'Mese', 'Personalizzato'] })) {
          buttons.forEach((b, i) => { b.textContent = words[i]; });
          out[lang] = { w: buttons.map(b => Math.round(b.getBoundingClientRect().width)), cut: buttons.some(b => b.scrollWidth > b.clientWidth) || seg.scrollWidth > seg.clientWidth };
        }
        buttons.forEach((b, i) => { b.textContent = own[i]; });
        return out;
      });
    }
    await page.setViewportSize(before);
    if (process.env.PERIOD_SIZES) console.log(JSON.stringify(sizes));
    for (const [width, langs] of Object.entries(sizes)) for (const [lang, { w, cut }] of Object.entries(langs)) {
      assert.equal(cut, false, 'period choice cut: ' + lang + ' ' + width + ' ' + w);
      assert(Math.abs(w[0] - w[1]) <= 1 && (lang === 'de' || width === '320' || Math.abs(w[2] - w[0]) <= 1), 'period choice not one width: ' + lang + ' ' + width + ' ' + w);
    }
  }
  await click('.cc-sheet [data-eact="period"][data-value="month"]');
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
  await last30('.cc-sheet [data-eact="period"][data-value="custom"]', '.cc-sheet');
  await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .en-sum')?.textContent || '').includes('31.5'));
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="period"][data-value="custom"]').getAttribute('aria-pressed')), 'true', 'the period control keeps the chosen value');
  /* the sorting selector is a real control too */
  await pick('.cc-sheet [data-eact="sort"]', 'oldest');
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').energy?.sort === 'oldest');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="sort"]').value), 'oldest', 'the sorting control keeps the chosen value');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .err')), null, 'no error banner from a working filter');
  await picture(page, 'screenshots/cc-energy.png', {});
  /* P5 WS04: weekly and monthly navigation (never into the future), and the sessions as a table. */
  const center = `(${root()}).host`;
  const dash = () => page.evaluate(() => window.calls.filter(call => call.op === 'charging_dashboard').map(call => (call.data || call).start_time));
  await click('.cc-sheet [data-eact="period"][data-value="month"]');
  await page.waitForFunction(`${center}.period === 'month' && !!(${root()}).querySelector('.cc-sheet .en-step')`);
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet [data-eact="step"][data-value="1"]').length`), 0, 'the current month offers no step into the future');
  await page.evaluate(() => { window.calls.length = 0; });
  await click('.cc-sheet [data-eact="step"][data-value="-1"]');
  await page.waitForFunction(() => window.calls.some(call => call.op === 'charging_dashboard'));
  /* BF-23: periods are whole days of the Home Assistant zone (UTC in this mock), not of the browser */
  const previousMonth = await page.evaluate(() => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString(); });
  assert.equal((await dash())[0], previousMonth, 'the previous month is read from its first day (a second read is the comparison period, P6 F11)');
  assert.match(await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-en-range]').textContent`), / – /, 'a past month is labelled with its dates');
  await page.waitForFunction(`${center}.energy && ${center}.energy.loading === false`);
  assert.equal(await page.evaluate(`(() => { const c = ${center}, r = c.periodRange(); return (c.energy.rows || []).filter(row => row.s >= r.start && row.s <= r.end).length === (${root()}).querySelectorAll('.cc-sheet .en-row').length; })()`), true, 'the list shows only that month');
  await click('.cc-sheet [data-eact="period"][data-value="week"]');
  await page.waitForFunction(`${center}.period === 'week' && ${center}.periodOffset === 0`);
  const monday = await page.evaluate(() => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString(); });
  await page.waitForFunction(m => window.calls.some(call => call.op === 'charging_dashboard' && (call.data || call).start_time === m), monday);
  await last30('.cc-sheet [data-eact="period"][data-value="custom"]', '.cc-sheet');
  await page.waitForFunction(`${center}.energy && ${center}.energy.loading === false && (${root()}).querySelectorAll('.cc-sheet .en-row').length === 2`);
  await click('.cc-sheet [data-eact="view"][data-value="table"]');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .en-table tbody tr').length`), 2, 'the table lists the same sessions');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .en-table th').length`), 6, 'with labelled columns');
  await picture(page, 'screenshots/cc-energy-table.png', {});
  await click('.cc-sheet [data-eact="view"][data-value="list"]');
  /* a session row opens its details in the sheet */
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cc-sheet .en-row').length > 0);
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet .en-row').tagName`), 'BUTTON', 'a session row is a real button');
  await page.evaluate(() => { window.calls.length = 0; const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; root.querySelector('.cc-sheet .en-row').click(); });
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .sd'));
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.cc-sheet [data-act="sheet-back"]')`), true, 'session details have a back button');
  assert.deepEqual(await writes(), [], 'opening session details writes nothing');
  /* P4-02: the charge's price and location are edited in this sheet with the Sessions page's own editor (costs_set) */
  await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-eact="sedit"]').click()`);
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-cc-form="session"] select[name="profile"]'));
  assert.match(await read('.cc-sheet'), /Edit charging session/, 'the sheet is titled for the whole session, not only its location');
  assert.equal(await page.evaluate(`getComputedStyle((${root()}).querySelector('.cc-sheet .cc-editor-head')).display`), 'none', 'the sheet title is the only title');
  assert.deepEqual(await writes(), [], 'opening the session editor writes nothing');
  await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const select = root.querySelector('.cc-sheet select[name="profile"]'); select.value = 'work'; select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-cc="save-session"]').click()`);
  await page.waitForFunction(() => window.calls.some(call => call.op === 'costs_set'));
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .sd .sd-acts'));
  assert.equal(await page.evaluate(() => window.calls.filter(call => call.op === 'costs_set').length), 1, 'one save through the canonical costs_set');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').mode), 'control-center', 'no Classic Sessions navigation');
  assert.match(await read('.cc-sheet .sd-facts'), /Work/, 'the details show the saved location');
  /* back to the list: the sort chosen before is kept */
  await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-act="sheet-back"]').click()`);
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .en-list'));
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-eact="sort"]').value`), 'oldest', 'the list keeps its sort after editing');
  /* P6 section 13: no mandatory Classic navigation from the sessions; locations/prices and deleted charges open inside
     the Control Center. The full Sessions page stays reachable as a compatibility route (deep link). */
  assert.equal(await page.evaluate(`!(${root()}).querySelector('.cc-sheet .en-sess [data-act^="legacy:"]')`), true, 'the sessions list has no Classic shortcut');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.cc-sheet .en-foot [data-act="open:data"]') && !!(${root()}).querySelector('.cc-sheet .en-foot [data-act="open:tariffs"]')`), true, 'deleted charges and locations open as sheets');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.cc-sheet .en-foot details.en-more:not([open]) [data-act="open:data"]')`), true, 'deleted charges wait behind More');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .en-facts, .cc-sheet .en-kpis [data-tone=ok]').length`), 0, 'free charging is said once, in Cost and source');
  /* an old page name opens the matching workspace inside the Control Center: never a second page, never a second menu */
  await page.evaluate(() => { document.querySelector(`deepal-companion-panel`).navigateMode('history'); });
  await page.waitForFunction(`!!(${root()}).querySelector('.cc-sheet .canon, .cc-sheet .en-sess')`);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').mode), 'control-center', 'the Sessions route stays inside the Control Center');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelectorAll('nav').length), 0, 'the panel renders no navigation of its own');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.dock').length`), 1, 'one primary navigation');
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.dock button')].map(b => b.dataset.act)`), ['view:overview', 'view:settings', 'open:diagnostics'], 'Overview, Settings, Health');
  await closeSheet();

  /* Settings is a categorized launcher: no field of its own, every entry opens an existing editor. */
  await click('[data-act="view:settings"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cat').length === 10);
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.qchip').length`), 5, 'quick access shortcuts');
  /* CC-12: every category icon exists (the old protection icon was not in MDI). */
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cat[data-cat="protection"] ha-icon').getAttribute('icon')`), 'mdi:shield-check-outline', 'the protection category uses an existing icon');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-body input:not([data-st-search]),.cc-body select,.cc-body textarea').length`), 0, 'Settings opens editors, it does not repeat their fields');
  assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.cat')].map(node => node.dataset.act).filter(act => act.startsWith('legacy:')).join()`), '', 'every Settings category opens inside the Control Center (P5 WS03: Card & appearance too)');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cat[data-cat="card"]').dataset.act`), 'open:card', 'Card & appearance opens the studio');
  await picture(page, 'screenshots/cc-desktop-settings.png');

  /* Global Settings search: one registry (destinations, every Card & appearance setting read from the Studio editor, nested
     settings of the other workspaces), ranked: an exact name first, a description last. Results show the name, a short
     description, the path and the feature icon, and open the workspace, tab and section. */
  const search = value => page.evaluate(([sel, value]) => { const input = eval(sel).querySelector('[data-st-search]'); input.focus(); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }, [root(), value]);
  const found = () => page.evaluate(`[...(${root()}).querySelectorAll('.st-found .cat')].map(node => ({ act: node.dataset.act, sr: node.dataset.sr, title: node.querySelector('b').textContent, path: node.querySelector('.cat-path')?.textContent || '', icon: node.querySelector('.cat-ico ha-icon').getAttribute('icon') }))`);
  const acts = async () => (await found()).map(item => item.act);
  await search('quiet');
  assert.equal((await found())[0].act, 'open:quiet', 'Quiet hours (exact name) is the first result');
  assert.ok((await acts()).includes('open:alerts'), 'the Alert Center, which holds quiet hours, is found too');
  await search('prices');
  assert.ok((await acts()).includes('open:tariffs'), 'a search matches descriptions too');
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').paint());
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-st-search]').value`), 'prices', 'a repaint keeps the query');
  assert.equal(await page.evaluate(`(${root()}).activeElement?.dataset?.stSearch`), '', 'and keeps the focus in the field');
  /* the iPhone defect: Location listed only Charging profiles & tariffs (its description says "Locations") */
  await search('Location');
  let hits = await found();
  assert.equal(hits[0].act, 'open:location-setup', 'Location: the Map & Trips settings come first');
  assert.equal(hits[0].title, 'Map & Trips');
  assert.ok(hits.findIndex(item => item.act === 'open:tariffs') > 0, 'the description match (Charging profiles & tariffs) comes after the name matches');
  assert.ok(hits.some(item => item.path.includes('Card & appearance') && item.path.includes('Layout')), 'the Display mode of the vehicle location in Card & appearance → Layout is found too');
  assert.match(await page.evaluate(`(${root()}).querySelector('.st-count').textContent`), /^\d+ results$/, 'a result count is shown');
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-st-clear]').hidden`), false, 'the clear button is shown with a query');
  for (const query of ['GPS', 'map']) { await search(query); assert.equal((await found())[0].act, 'open:location-setup', query + ' finds the vehicle location settings before the read-only map'); }
  const expectations = { Battery: 3, Protection: 'open:protection', Temperature: 'open:comfort', Charging: 5, Tariff: 'open:tariffs', Notification: 5, 'Quiet hours': 'open:quiet', Colour: 3, Theme: 3, Layout: 3, Sensor: 1, Maintenance: 'open:maintenance', Preconditioning: 'open:schedules' };
  for (const [query, expected] of Object.entries(expectations)) {
    await search(query); hits = await found();
    if (typeof expected === 'string') assert.ok(hits.slice(0, 12).some(item => item.act === expected), query + ' finds ' + expected + ' near the top: ' + hits.slice(0, 12).map(item => item.act));
    else assert.ok(hits.length >= expected, query + ' finds at least ' + expected + ' results, got ' + hits.length);
  }
  await search('colòur'); assert.ok((await found()).length > 0, 'accents do not matter');
  await search('LOCA'); assert.equal((await found())[0].act, 'open:location-setup', 'case and a partial word do not matter');
  assert.ok((await found()).every(item => item.icon.startsWith('mdi:') && item.title), 'every result has its feature icon and a name');
  await search('display mode'); hits = await found();
  assert.ok(hits.some(item => item.sr.startsWith('card:layout:Map & Trips')) , 'a Card & appearance setting is found by its own name: ' + JSON.stringify(hits.slice(0, 4)) + ' ' + await page.evaluate(`(${root()}).host.searchError`));
  /* a Card & appearance setting that is deep in a tab: the colour of a state in Advanced */
  await search('accent'); assert.ok((await found()).some(item => item.act === 'open:card'), 'a Studio setting such as the accent is found');
  await search('zzqx');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.st-found .st-empty') && !(${root()}).querySelector('.st-found .cat')`), true, 'no match shows one empty state');
  assert.match(await page.evaluate(`(${root()}).querySelector('.st-count').textContent`), /^0 results$/);
  /* keyboard: Arrow Down enters the results, Arrow Up returns, Enter opens the best result, Escape clears */
  await search('quiet');
  await page.evaluate(`(${root()}).querySelector('[data-st-search]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))`);
  assert.equal(await page.evaluate(`(${root()}).activeElement?.classList?.contains('cat')`), true, 'Arrow Down moves into the results');
  await page.evaluate(`(${root()}).activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, composed: true }))`);
  assert.equal(await page.evaluate(`(${root()}).activeElement?.dataset?.stSearch`), '', 'Arrow Up from the first result returns to the field');
  await page.evaluate(`(${root()}).querySelector('[data-st-search]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }))`);
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-st-search]').value`), '', 'Escape clears the search');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.st-found .cat').length`), 10, 'clearing the search shows every category again');
  assert.equal(await page.evaluate(`(${root()}).activeElement?.dataset?.stSearch`), '', 'and the focus stays in the field');
  await search('quiet'); await click('[data-st-clear]');
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-st-search]').value`), '', 'the clear button empties the field');
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-st-clear]').hidden`), true, 'and hides itself');
  await search('');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.st-found .cat').length`), 10, 'clearing the search shows every category again');
  /* one focus indicator: the field draws one outline, the input none of its own */
  const focusRing = await page.evaluate(`(() => { const input = (${root()}).querySelector('[data-st-search]'); input.focus(); const field = input.closest('.st-search'), f = getComputedStyle(field), i = getComputedStyle(input); return { field: f.outlineStyle + ' ' + f.outlineWidth, input: i.outlineStyle + ' ' + i.outlineWidth, shadow: i.boxShadow, font: parseFloat(i.fontSize) }; })()`);
  assert.match(focusRing.field, /^solid 2px$/, 'the field carries the one accessible focus ring');
  assert.match(focusRing.input, /^none /, 'the input adds no second ring');
  assert.equal(focusRing.shadow, 'none', 'and no shadow');
  assert.ok(focusRing.font >= 16, 'the field text is at least 16 px so iOS does not zoom in');
  /* navigation: a result opens the workspace, the tab and the section, scrolls to the setting and marks it */
  await search('display mode'); hits = await found();
  const target = hits.find(item => item.sr.startsWith('card:layout:Map & Trips'));
  await click('.st-found .cat[data-sr="' + target.sr + '"]');
  await wait(() => !document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  await page.waitForFunction(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget; return !!w?.shadowRoot?.querySelector('.hl'); }, null, { timeout: 15000 });
  const revealed = await page.evaluate(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.widget, mark = w.shadowRoot.querySelector('.hl'), grp = mark.closest('.grp'); return { tab: w.tab, open: grp && !grp.classList.contains('cl'), text: mark.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), key: !!mark.querySelector('[data-sset^="location_mode|"]') }; });
  assert.equal(revealed.tab, 'layout', 'the Layout tab opened');
  assert.equal(revealed.open, true, 'the Map & Trips section opened');
  /* Map & Trips is off in this profile, so its Display mode row is not drawn: the switch that turns the feature on is marked */
  assert.ok(revealed.key || /^Enable Map & Trips/.test(revealed.text), 'the Display mode row (or, while the feature is off, its enabling switch) is the marked one: ' + revealed.text);
  await closeSheet();
  /* Settings Accessibility: the Map & Trips settings are one visible destination, reachable from the Settings page, the
     search, the map window and the Overview widget; all of them open the ONE Appearance Studio at Layout, Map & Trips */
  await search('');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cat[data-cat="location-setup"]').dataset.act`), 'open:location-setup', 'the Settings page lists Map & Trips (feature off, no tracker)');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.qchip[data-act="open:location-setup"]') !== null`), true, 'and a quick shortcut');
  const savedLocation = await page.evaluate(() => document.querySelector('deepal-companion-panel').config.location_on);
  const studioAtLocation = () => page.evaluate(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget, mark = w?.shadowRoot?.querySelector('.hl'); return w && mark ? { tab: w.tab, open: !mark.closest('.grp')?.classList.contains('cl'), sec: mark.closest('.grp')?.dataset.sec, tgl: !!mark.querySelector('[data-tgl="location_on"]') || mark.dataset.tgl === 'location_on' } : null; });
  await click('.cat[data-cat="location-setup"]');
  await page.waitForFunction(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget; return !!w?.shadowRoot?.querySelector('.hl'); }, null, { timeout: 15000 });
  let at = await studioAtLocation();
  assert.deepEqual(at, { tab: 'layout', open: true, sec: 'layout:Map & Trips', tgl: true }, 'the Settings entry opens the Studio at the Enable Map & Trips switch: ' + JSON.stringify(at));
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').config.location_on), savedLocation, 'opening the settings never turns the feature on');
  /* late data that redraws the page on the way neither stops the scroll nor removes the mark; after the reader's own touch the page stays where it is */
  const wide = page.viewportSize(); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
  const late = await page.evaluate(async () => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), w = center.sheetHandle.widget, body = center.shadowRoot.querySelector('.cc-sheet .sh-body'), pause = ms => new Promise(done => setTimeout(done, ms));
    const target = { tab: 'layout', section: 'Map & Trips', keys: ['location_on'], label: 'Enable Map & Trips', head: false }, end = async () => { let last = -1; for (let i = 0; i < 40 && last !== body.scrollTop; i++) { last = body.scrollTop; await pause(150); } return Math.round(body.scrollTop); };
    body.scrollTop = 0; w.reveal(target); const plain = await end();
    body.scrollTop = 0; w.reveal(target); await pause(60); w._renderLate(); const redrawn = await end(), marked = !!w.shadowRoot.querySelector('.hl');
    window.dispatchEvent(new Event('wheel')); body.scrollTop = 0; w._renderLate(); await pause(300);
    return { plain, redrawn, marked, own: Math.round(body.scrollTop) };
  });
  await page.setViewportSize(wide);
  assert.ok(late.plain > 0 && Math.abs(late.redrawn - late.plain) <= 2 && late.marked, 'a late redraw does not stop the way to Map & Trips: ' + JSON.stringify(late));
  assert.equal(late.own, 0, 'the reader who scrolls away is not pulled back');
  /* independent controls: showing or hiding the location section on the card never enables or disables the feature */
  const patched = await page.evaluate(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.widget, seen = [], old = w.onPatch; w.onPatch = patch => seen.push(patch); w.shadowRoot.querySelector('[data-vis="sec|location"]').click(); w.onPatch = old; return seen; });
  assert.equal(patched.length, 1, 'one change is sent');
  assert.deepEqual(Object.keys(patched[0]), ['hidden'], 'Show location section changes only the section list, never location_on: ' + JSON.stringify(patched[0]));
  assert.match(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.widget.shadowRoot.querySelector('.grp[data-sec="layout:Map & Trips"] .ht').textContent), /Sections settings only control its visibility/, 'the help of the enable switch says that the section list is a separate control');
  await closeSheet();
  /* the Overview widget and the map window carry the same gear, which opens the same editor */
  const gear = await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), box = document.createElement('div'); box.innerHTML = c.locationGear(); const b = box.querySelector('button'); return { act: b.dataset.act, label: b.getAttribute('aria-label') }; });
  assert.deepEqual(gear, { act: 'open:location-setup', label: 'Map & Trips settings' }, 'the gear opens the one location editor');
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').open('location'));
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .sh .loc-gear'));
  await click('.cc-sheet .sh .loc-gear');
  await page.waitForFunction(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget; return !!w?.shadowRoot?.querySelector('.hl'); }, null, { timeout: 15000 });
  at = await studioAtLocation();
  assert.equal(at && at.sec, 'layout:Map & Trips', 'the gear of the map window opens Layout, Map & Trips');
  await closeSheet();
  /* permissions: a non-administrator sees the settings read-only (the backend allows config_patch to administrators only) */
  const ro = await page.evaluate(async () => {
    const panel = document.querySelector('deepal-companion-panel'), c = panel.shadowRoot.querySelector('deepal-companion-control-center'), hass = panel._hass;
    panel._hass = { ...hass, user: { ...(hass.user || {}), is_admin: false } };
    try {
      await c.open('card');
      for (let i = 0; i < 60 && !c.sheetHandle?.widget?.shadowRoot?.querySelector('.grp'); i++) await new Promise(r => setTimeout(r, 100));
      const w = c.sheetHandle.widget, sr = w.shadowRoot, seen = []; w.onPatch = patch => seen.push(patch); w._emit({ accent: 'red' });
      const head = sr.querySelector('.grp .gh'), controls = [...sr.querySelectorAll('.gb input,.gb select,.gb textarea,.gb button')];
      return { readOnly: w.readOnly, note: !!sr.querySelector('.ro-note'), enabled: controls.filter(el => !el.disabled).length, total: controls.length, sent: seen.length, headers: !!head && !head.disabled };
    } finally { panel._hass = hass; }
  });
  assert.equal(ro.readOnly, true, 'the Studio is read-only for a non-administrator');
  assert.equal(ro.note, true, 'and says why');
  assert.equal(ro.enabled, 0, 'every editing control is disabled (' + ro.total + ')');
  assert.equal(ro.sent, 0, 'no change is ever sent');
  assert.equal(ro.headers, true, 'section headers stay usable (a personal choice)');
  await closeSheet();
  /* a setting nested in another workspace: the workspace opens, a closed step or fold that holds it opens too, and the
     label stands on screen, marked. A setting that is not offered yet marks the step it belongs to. */
  const shownLabel = words => page.evaluate(([sel, words]) => {
    const sheet = eval(sel).querySelector('.cc-sheet'), all = [], walk = node => node.querySelectorAll('*').forEach(el => { all.push(el); if (el.shadowRoot) walk(el.shadowRoot); });
    if (!sheet) return null; walk(sheet);
    const marked = all.find(el => el.getClientRects().length && el.getAnimations().some(a => a.effect?.getTiming().duration === 2400));
    if (!marked) return null; const r = marked.getBoundingClientRect(), text = marked.textContent.replace(/\s+/g, ' ').trim();
    return { text: text.slice(0, 90), named: words.some(word => text.toLowerCase().includes(word.toLowerCase())), onScreen: r.top < innerHeight && r.bottom > 0 };
  }, [root(), words]);
  for (const [query, id, words] of [['wait between attempts', 'protection-wait', ['Retry delay']], ['verification time', 'protection-answer', ['Verification time']], ['battery reading age', 'protection-age', ['Battery reading age']],
    ['minimum battery', 'protection-min', ['minimum battery', 'Battery protection']], ['how does charging stop', 'charger-position', ['How does charging stop?']], ['charger type', 'charger-device', ['Charger type', 'The charger']], ['dry run', 'charger-mode', ['Dry run', 'Mode']]]) {
    await search(query); hits = await found();
    assert.ok(hits.some(item => item.sr === 'nested:' + id), query + ' finds ' + id + ': ' + JSON.stringify(hits.slice(0, 3)));
    await click('.st-found .cat[data-sr="nested:' + id + '"]');
    let mark = null; for (let i = 0; i < 60 && !mark; i++) { mark = await shownLabel(words); if (!mark) await new Promise(r => setTimeout(r, 100)); }
    assert.ok(mark?.named && mark.onScreen, query + ' marks its setting on screen: ' + JSON.stringify(mark));
    await closeSheet();
  }
  /* the settings of the whole app, which only the Studio inside the Companion page draws */
  for (const [query, label] of [['data update rate', 'Data update rate'], ['card page', 'Card page'], ['sidebar', 'Sidebar']]) {
    await search(query); hits = await found();
    const hit = hits.find(item => item.title === label && item.act === 'open:card'); assert.ok(hit, query + ' is found: ' + JSON.stringify(hits.slice(0, 4)));
    await click('.st-found .cat[data-sr="' + hit.sr + '"]');
    await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle?.widget?.shadowRoot?.querySelector('.hl'), null, { timeout: 15000 });
    assert.deepEqual(await page.evaluate(() => { const w = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').sheetHandle.widget; return { tab: w.tab, text: w.shadowRoot.querySelector('.hl').textContent.trim() }; }), { tab: 'advanced', text: label }, query + ' opens Advanced at its own heading');
    await closeSheet();
  }
  await search('');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.st-found .cat').length`), 10, 'the normal Settings page is back after the search');
  /* coverage: every user-facing setting of Card & appearance is in the registry (read from the editor, not copied) */
  const coverage = await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), registry = center.searchRegistry(); const keys = new Set(registry.flatMap(entry => entry.keys || [])); return { keys: [...keys], studio: registry.filter(entry => entry.id.startsWith('card:')).length, nested: registry.filter(entry => entry.id.startsWith('nested:')).length, destinations: registry.filter(entry => entry.id.startsWith('ws:')).map(entry => entry.act) }; });
  assert.ok(coverage.studio > 90, 'the Studio contributes its sections and rows: ' + coverage.studio);
  assert.ok(coverage.keys.length > 60, 'the registry knows the setting keys of the Studio rows: ' + coverage.keys.length);
  const settingsDoc = require('fs').readFileSync(path.join(__dirname, '..', 'docs', 'SETTINGS.md'), 'utf8'), appendix = settingsDoc.slice(settingsDoc.indexOf('## Appendix: every stored setting key'));
  const documented = [...appendix.matchAll(/`([a-z0-9_]+)`/g)].map(match => match[1]);
  const exclusions = new Set(JSON.parse(require('fs').readFileSync(path.join(__dirname, 'settings_search_exclusions.json'), 'utf8')).keys);
  const missing = [...new Set(documented)].filter(key => !coverage.keys.includes(key) && !exclusions.has(key));
  assert.deepEqual(missing, [], 'every documented setting key is searchable, or listed with its reason in tests/settings_search_exclusions.json:\n' + missing.join(', '));
  for (const act of ['open:card', 'open:charger-setup', 'open:tariffs', 'open:alerts', 'open:protection', 'open:comfort', 'open:maintenance', 'open:data', 'open:diagnostics', 'open:quiet', 'open:schedules', 'open:charge', 'open:plan', 'open:energy', 'open:activity', 'open:location', 'open:location-setup', 'open:sessions', 'open:battery-history']) assert.ok(coverage.destinations.includes(act), 'destination searchable: ' + act);

  /* conditions: an electric car has no fuel settings, a plug-in hybrid has; Record Service is for administrators only */
  const variants = await page.evaluate(() => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), page = center.page, saved = page.config, hass = center.hass;
    const fuelRows = () => center.searchRegistry().filter(entry => entry.id.startsWith('card:') && /refuel|fuel tank|fuel level|fuel volume/i.test(entry.title)).length;
    const out = {};
    try {
      page.config = { ...saved, powertrain: 'phev' }; out.phevFuel = fuelRows();
      page.config = { ...saved, powertrain: 'ev' }; out.evFuel = fuelRows();
    } finally { page.config = saved; }
    const record = () => center.searchRegistry().some(entry => entry.id === 'nested:maintenance-record');
    out.adminRecord = record();
    try { page._hass = { ...hass, user: { ...(hass.user || {}), is_admin: false } }; out.userRecord = record(); } finally { page._hass = hass; }
    return out;
  });
  assert.ok(variants.phevFuel > 0 && variants.evFuel === 0, 'a plug-in hybrid has fuel settings in the search, an electric car does not: ' + JSON.stringify(variants));
  assert.equal(variants.adminRecord, true, 'an administrator finds Record Service');
  assert.equal(variants.userRecord, false, 'a non-administrator does not');
  /* phone geometry: the field, the clear button and the results fit the screen at 320 and 375 px */
  for (const [width, height] of [[320, 700], [375, 812]]) {
    await page.setViewportSize({ width, height });
    await search('location');
    const fit = await page.evaluate(`(() => { const r = ${root()}, box = r.querySelector('.st-found'), field = r.querySelector('.st-search').getBoundingClientRect(), clear = r.querySelector('[data-st-clear]').getBoundingClientRect(); const over = [...box.querySelectorAll('.cat')].filter(c => c.scrollWidth > c.clientWidth + 1 || c.getBoundingClientRect().right > innerWidth + 1).length; return { over, field: Math.round(field.right) <= innerWidth, chips: [...r.querySelectorAll('.qchip')].every(c => c.scrollWidth <= c.clientWidth + 1 && c.getBoundingClientRect().right <= field.right + 1), clear: clear.width >= 28 && clear.right <= field.right + 1, scroll: document.documentElement.scrollWidth <= innerWidth + 1 }; })()`);
    assert.deepEqual(fit, { over: 0, field: true, chips: true, clear: true, scroll: true }, 'the search fits at ' + width + ' px: ' + JSON.stringify(fit));
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await search('');

  /* P4-04 Charging profiles & tariffs: the Classic Chargers page's own editor, mounted through the same panel method. */
  await page.evaluate(() => { window.calls.length = 0; const panel = document.querySelector('deepal-companion-panel'); const orig = panel.mountChargingProfiles; window.__profileMounts = 0; panel.mountChargingProfiles = function (...args) { window.__profileMounts++; return orig.apply(this, args); }; });
  await openSheet('open:tariffs');
  await page.waitForFunction(`!!(${canon()})?.querySelector('.charging-settings .cc-editor')`);
  assert.equal(await page.evaluate(() => window.__profileMounts), 1, 'the sheet mounts the shared profiles editor');
  assert.deepEqual(await writes(), [], 'opening the tariffs editor writes nothing');
  await picture(page, 'screenshots/cc-tariffs.png', {});
  await closeSheet();
  assert.deepEqual(await writes(), [], 'closing it writes nothing');

  /* P4-04 Data management: opening runs nothing; each operation runs once, only when pressed. */
  const dataOps = () => page.evaluate(() => window.calls.filter(call => ['backup', 'export', 'sessions_import', 'session_restore'].includes(call.op)).map(call => call.op));
  await page.evaluate(() => { window.calls.length = 0; });
  await openSheet('open:data');
  await page.waitForFunction(`(${canon()})?.querySelectorAll('.dm-item').length === 4`);
  assert.deepEqual(await dataOps(), [], 'opening Data management runs no operation');
  assert.equal(await page.evaluate(`[...(${canon()}).querySelectorAll('[data-dm]')].every(button => !button.disabled)`), true, 'an administrator can use every operation');
  await page.evaluate(`(() => { const button = (${canon()}).querySelector('[data-dm="backup"]'); button.click(); button.click(); })()`);
  await page.waitForFunction(() => window.calls.some(call => call.op === 'backup'));
  await page.waitForFunction(`!(${canon()}).querySelector('[data-dm="backup"]').disabled`);
  assert.deepEqual(await dataOps(), ['backup'], 'a double press runs one backup');
  assert.match(await page.evaluate(`(${root()}).querySelector('.cc-toast')?.textContent || ''`), /Backup saved/, 'the result is shown above the sheet');
  await picture(page, 'screenshots/cc-data-management.png', {});
  await closeSheet();

  /* P5 WS03 Card & Appearance Studio: the canonical settings widget, the panel's save path and the real card as a
     read-only preview, inside the Control Center. Opening writes nothing; one change is one config_patch; closing
     tears everything down. */
  const patches = () => page.evaluate(() => window.calls.filter(call => call.op === 'config_patch').length);
  await page.evaluate(() => { window.calls.length = 0; window.__studioServices = window.serviceCalls.length; });
  await openSheet('open:card');
  await page.waitForFunction(`!!(${canon()})?.querySelector('.studio .studio-settings .app-settings-editor > *') && !!(${canon()}).querySelector('.studio-window > *')`);
  const studio = () => page.evaluate(`(() => { const c = ${canon()}; const panel = document.querySelector('deepal-companion-panel'); return { mode: panel.mode, settings: !!panel.settings, preview: !!panel.preview, previewIn: !!c?.querySelector('.studio-window')?.contains(panel.preview), widgetIn: !!c?.querySelector('.studio-settings')?.contains(panel.settings), previews: c ? c.querySelectorAll('.studio-window > *').length : 0, clicks: panel.preview?.style?.pointerEvents || '' }; })()`);
  const opened = await studio();
  assert.equal(opened.mode, 'control-center', 'the studio opens without Classic navigation');
  assert.equal(opened.widgetIn && opened.previewIn, true, 'the panel uses the studio widget and preview while it is open');
  assert.equal(opened.previews, 1, 'one preview instance');
  assert.deepEqual(await writes(), [], 'opening the studio writes nothing');
  assert.equal(await patches(), 0, 'opening the studio patches nothing');
  const studioPick = (key, value) => page.evaluate(([sel, key, value]) => { const select = eval(sel).querySelector('[data-studio="' + key + '"]'); select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }, [canon(), key, value]);
  assert.deepEqual(await page.evaluate(`[...(${canon()}).querySelectorAll('[data-studio="design"] option')].map(option => option.value)`), ['', 'mobile', 'tablet', 'energy', 'minimal', 'ultra'], 'the designs that can be chosen');
  await studioPick('mode', 'ac');
  assert.equal(await patches(), 0, 'a preview state is a simulation: nothing is saved or sent');
  const before = await page.evaluate(() => document.querySelector('deepal-companion-panel').config.companion_design || '');
  await studioPick('design', 'minimal');
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'config_patch').length === 1 && !document.querySelector('deepal-companion-panel').pending);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').config.companion_design), 'minimal', 'the design is saved through the panel patch');
  assert.equal(await page.evaluate(() => window.serviceCalls.length - window.__studioServices), 0, 'the preview sends no command');
  await page.evaluate(`(${canon()}).querySelector('[data-studio-view="preview"]').click()`);
  assert.equal(await page.evaluate(`(${canon()}).querySelector('.studio').dataset.view`), 'preview', 'the Edit / Live preview switch changes the focused pane');
  await page.evaluate(`(${canon()}).querySelector('[data-studio-view="edit"]').click()`);
  await picture(page, 'screenshots/cc-card-studio.png', {});
  await studioPick('design', before);
  await page.waitForFunction(() => window.calls.filter(call => call.op === 'config_patch').length === 2 && !document.querySelector('deepal-companion-panel').pending);
  await closeSheet();
  const closed = await studio();
  assert.equal(closed.settings || closed.preview, false, 'closing the studio releases the widget and the preview');
  assert.equal(await patches(), 2, 'closing writes nothing more');

  /* P5 WS02/WS03 shared navigation state: a profile switch re-renders the panel, and the Control Center comes back on
     Settings with the studio reopened on the new profile; switching back restores the original profile. */
  const switchProfile = async id => {
    await page.evaluate(([c, v]) => { const s = eval(c).querySelector('[data-studio="view"]'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, [canon(), id]);
    await page.waitForFunction(v => document.querySelector('deepal-companion-panel').selected.view_id === v, id)
    await page.waitForFunction(`!!(${canon()})?.querySelector('.studio-window > *') && (${canon()}).querySelector('[data-studio="view"]').value === ${JSON.stringify(id)}`)
  };
  await openSheet('open:card');
  await page.waitForFunction(`!!(${canon()})?.querySelector('.studio-window > *')`);
  await switchProfile('tablet');
  assert.equal(await page.evaluate(`(${root()}).host.view`), 'settings', 'the Control Center returns on Settings');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').mode), 'control-center', 'no Classic page in between');
  await switchProfile('mobile');
  await closeSheet();
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').ccState ?? null), null, 'the navigation state is consumed once');

  /* The accent follows the configured theme colour in both schemes (never a fixed green). */
  const accent = () => page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').style.getPropertyValue('--ds-ac'));
  assert.equal(await accent(), '52,211,153', 'the selected (default) accent is applied');
  await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); window.__ccSavedConfig = panel.config; window.__ccSavedThemes = window.testHass.themes; panel.config = { ...panel.config, accent_color: 'blue' }; panel.shadowRoot.querySelector('deepal-companion-control-center').paint(); });
  assert.equal(await accent(), '0,145,255', 'a dark-theme blue accent is applied');
  await click('[data-act="view:overview"]');
  assert.equal(await page.evaluate(() => { const arc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-charge .g-tick.on'); return arc ? getComputedStyle(arc).stroke : ''; }), 'rgb(45, 212, 170)', 'BF-11: the charging gauge keeps the fixed charging mint with a blue accent');
  /* The chosen tab is tinted like every choice bar (shared effects): its text is the accent, mixed with the theme text for contrast
     by --cp-accent-keep. It fades in, so it is read when its transition has ended. */
  const tab = await page.evaluate(async () => {
    const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot;
    const b = root.querySelector('.cc-tabs [aria-pressed=true]'); if (!b) return null;
    await Promise.all(b.getAnimations().map(a => a.finished.catch(() => {})));
    const probe = document.createElement('i'); probe.style.color = 'color-mix(in srgb, rgb(0, 145, 255) var(--cp-accent-keep, 100%), var(--primary-text-color))'; b.parentElement.append(probe);
    const out = { text: getComputedStyle(b).color, accent: getComputedStyle(probe).color }; probe.remove(); return out;
  });
  assert.equal(tab?.text, tab?.accent, 'the navigation (interactive) follows the accent');
  await picture(page, 'screenshots/cc-accent-blue.png');
  await click('[data-act="view:settings"]');
  await page.evaluate(() => { window.testHass.themes = { darkMode: false }; const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.panel.hass = window.testHass; center.paint(); });
  assert.equal(await accent(), '0,92,190', 'a light-theme blue accent is applied');
  await picture(page, 'screenshots/cc-light-settings.png');
  await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); panel.config = window.__ccSavedConfig; window.testHass.themes = window.__ccSavedThemes || { darkMode: true }; const center = panel.shadowRoot.querySelector('deepal-companion-control-center'); center.panel.hass = window.testHass; center.paint(); });

  /* P4-03: Charge Plan in the Control Center: the card's own checks and commands, never on open or Cancel. */
  const planState = (on, start, end, full) => page.evaluate(([on, start, end, full]) => { const h = window.testHass, st = (v, a = {}) => ({ state: v, attributes: a, last_changed: new Date().toISOString(), last_updated: new Date().toISOString() });
    h.states['switch.s05_charge_schedule'] = st(on); h.states['time.s05_charge_schedule_start'] = st(start, { time_zone: 'GMT+02:00' }); h.states['time.s05_charge_schedule_end'] = st(end, { time_zone: 'GMT+02:00' }); h.states['switch.s05_charge_schedule_to_full'] = st(full);
    window.serviceCalls.length = 0; }, [on, start, end, full]);
  const planInput = (key, value) => page.evaluate(([key, value]) => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const input = root.querySelector('.cc-sheet input[data-ed="' + key + '"]'); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }, [key, value]);
  const services = () => page.evaluate(() => window.serviceCalls.map(call => [call[0], call[1], call[2]]));
  const openPlan = async () => { await openSheet('open:plan'); await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet input[data-ed="pl-start"]')); };
  await planState('on', '00:00:00', '07:00:00', 'off');
  await openPlan();
  assert.deepEqual(await services(), [], 'opening the plan sends nothing');
  await planInput('pl-start', '01:30');
  await click('.cc-sheet [data-act="sheet:cancel"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  assert.deepEqual(await services(), [], 'Cancel with a changed draft sends nothing');
  /* normal */
  await openPlan(); await planInput('pl-start', '01:30'); await click('.cc-sheet [data-act="sheet:apply"]');
  await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '01:30', end_time: '07:00', enabled: true }]], 'a normal plan is one schedule command');
  /* overnight */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await planInput('pl-start', '22:00'); await planInput('pl-end', '06:00');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '22:00', end_time: '06:00', enabled: true }]], 'an overnight plan keeps its end on the next morning');
  /* below thirty minutes is refused before any command, as in the Deepal app */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan();
  const planWhy = () => page.evaluate(() => { const why = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-plan-why]'); return [why.textContent, getComputedStyle(why).display !== 'none']; });
  assert.deepEqual(await planWhy(), ['', false], 'a plan that can be saved has no message');
  await planInput('pl-start', '06:31');
  assert.deepEqual(await planWhy(), ['The end time must be at least 30 minutes after the start time.', true], 'the editor says why Save is off');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-act="sheet:apply"]').disabled`), true, 'a plan shorter than 30 minutes cannot be saved');
  await click('.cc-sheet [data-act="sheet:cancel"]'); await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  /* exactly thirty minutes is a valid plan */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await planInput('pl-start', '06:30');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '06:30', end_time: '07:00', enabled: true }]], 'a thirty-minute plan is accepted');
  /* a plan stored with a short window can still be switched off */
  await planState('on', '07:00:00', '07:20:00', 'off'); await openPlan(); await click('.cc-sheet [data-toggle="pl-on"]');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '07:00', end_time: '07:20', enabled: false }]], 'disabling a short stored plan sends the stored end and enabled false');
  await click('.cc-sheet [data-act="sheet:cancel"]').catch(() => {}); await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  /* Until full: one request; the backend owns the commands */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await click('.cc-sheet [data-ed-set="pl-full"][data-v="1"]');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['plan_set', 'until_full', { start_time: '00:00', end_time: '', enabled: true, until_full: true }]], 'Until full sends one request with no end time');
  /* the car already has Until full on (plan off, no end): the switch does not change, Save must still work */
  await planState('off', '00:00:00', 'unknown', 'on'); await openPlan(); await click('.cc-sheet [data-toggle="pl-on"]'); await planInput('pl-start', '14:00');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['plan_set', 'until_full', { start_time: '14:00', end_time: '', enabled: true, until_full: true }]], 'an unchanged Until full is still sent');
  /* disabled */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await click('.cc-sheet [data-toggle="pl-on"]');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '00:00', end_time: '07:00', enabled: false }]], 'switching the plan off is the same command with enabled false');
  /* a failed command keeps the editor and the draft, with the error */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await planInput('pl-start', '02:00');
  await page.evaluate(() => { window.__planSet = window.pageMocks.plan_set; window.pageMocks.plan_set = () => { throw new Error('The car did not answer'); }; });
  await click('.cc-sheet [data-act="sheet:apply"]');
  await wait(() => /did not answer/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || ''));
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet input[data-ed="pl-start"]').value`), '02:00', 'the draft survives a failed command');
  await page.evaluate(() => { window.pageMocks.plan_set = window.__planSet; });
  await click('.cc-sheet [data-act="sheet:cancel"]'); await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  /* P4-05: a contextual "View diagnostics" opens Health on that area's checks and Back returns to the plan. */
  await page.evaluate(() => { window.__healthMock = window.pageMocks.health_get; window.pageMocks.health_get = () => { const out = window.__healthMock(); out.checks[0] = { id: 'plan', status: 'ok', title: 'Charge plan', detail: 'Matches' }; return out; }; });
  await planState('on', '01:30', '07:00', 'off');
  await openSheet('open:plan');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-act="diag:plan"]'));
  await click('.cc-sheet [data-act="diag:plan"]');
  await page.waitForFunction(`(${root()}).querySelector('.cc-sheet')?.dataset.kind === 'diagnostics' && !!(${canon()})?.querySelector('.health-row.health-focus[data-check="plan"]')`);
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet .canon').hidden`), false, 'the reports are shown even when every check passes');
  assert.deepEqual(await services(), [], 'opening diagnostics sends nothing');
  await click('.cc-sheet .sh [data-act="close"]');
  await page.waitForFunction(`(${root()}).querySelector('.cc-sheet')?.dataset.kind === 'plan'`);
  await page.evaluate(() => { window.pageMocks.health_get = window.__healthMock; });
  await closeSheet();
  /* An open plan editor reads the car's list once and follows the car until something is changed here; it never sends anything. */
  const planNow = (changes, attributes) => page.evaluate(([changes, attributes]) => { const states = { ...window.testHass.states }, now = new Date().toISOString(); for (const [id, state] of Object.entries(changes)) states[id] = { ...states[id], state, last_changed: now, last_updated: now, ...(attributes ? { attributes } : {}) };
    window.testHass.states = states; document.querySelector('deepal-companion-panel').hass = window.testHass; }, [changes, attributes]).then(() => page.waitForTimeout(150));
  const planShown = () => page.evaluate(() => { const q = n => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet ' + n);
    return [q('[data-toggle="pl-on"]')?.getAttribute('aria-checked') ?? String(q('[data-toggle="pl-on"]')?.checked), q('input[data-ed="pl-start"]')?.value, q('input[data-ed="pl-end"]')?.value ?? 'full', !q('[data-act="sheet:apply"]').disabled, q('[data-plan-report]')?.textContent.includes('9:15 PM') ?? false]; });
  await planState('on', '23:00:00', '07:00:00', 'off'); await page.evaluate(() => { window.planReads = 0; });
  await openPlan(); await page.waitForFunction(() => window.planReads === 1);
  await page.evaluate(() => { window.__planKeep = window.pageMocks.plan_debug_get; window.pageMocks.plan_debug_get = d => ({ ...window.__planKeep(d), plans: [{ id: 'plan-2', start: '21:15', end: '05:45', days: [] }], active: [] }); });
  await planNow({ 'switch.s05_charge_schedule': 'off', 'time.s05_charge_schedule_start': '21:15:00', 'time.s05_charge_schedule_end': '05:45:00' });
  assert.deepEqual((await planShown()).slice(1), ['21:15', '05:45', false, true], 'an untouched editor shows the car\'s new plan and its new report');
  const planUnsaved = () => page.evaluate(() => { const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); return cc.unsaved(); });
  assert.equal(await planUnsaved(), false, 'following the car is not an unsaved change');
  await planInput('pl-start', '22:10'); await planNow({ 'time.s05_charge_schedule_start': '20:00:00', 'time.s05_charge_schedule_end': '04:00:00' });
  assert.deepEqual((await planShown()).slice(1, 4), ['22:10', '04:00', true], 'the person\'s own time stays, the other one follows the car');
  assert.deepEqual(await page.evaluate(() => { const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); cc.relabel(); cc.openRoute({}); return [cc.unsaved(), cc.dismissSheet('flick'), cc.sheetOpen, cc.shadowRoot.querySelector('.cc-sheet input[data-ed="pl-start"]')?.value]; }), [true, false, true, '22:10'], 'a new language, the plain address and a swipe down keep the unsaved time');
  /* the car changes the plan while a time field is still open and Save is pressed at once: nothing old is sent */
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet input[data-ed="pl-start"]').focus());
  await planNow({ 'time.s05_charge_schedule_end': '03:00:00' }); await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForTimeout(150);
  assert.deepEqual([(await planShown()).slice(1, 4), await services(), /The plan changed in the car/.test(await read('.cc-sheet'))], [['22:10', '03:00', true], [], true], 'Save with an old time shows the new one and sends nothing');
  await page.evaluate(() => { window.planReads = 1; document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.activeElement?.blur(); });
  await planNow({ 'switch.s05_charge_schedule': 'on' }, { controllable: false });
  assert.deepEqual(await page.evaluate(() => { const q = n => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet ' + n); return [!!q('.pe-lock'), q('input[data-ed="pl-start"]').disabled, q('[data-act="sheet:apply"]').disabled]; }), [true, true, true], 'a plan set in the app locks the open editor');
  assert.deepEqual([await services(), await page.evaluate(() => window.planReads)], [[], 1], 'following the car sends nothing and reads the list only on opening');
  await planNow({ 'switch.s05_charge_schedule': 'on' }, {});
  /* The car's answer after a save changes no entity: the backend's message alone ends "Waiting for the car", in the open window and on the Overview. */
  const waits = where => page.evaluate(where => { const r = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; return /Waiting for the car/.test(r.querySelector(where).textContent); }, where);
  const planAnswer = pending => page.evaluate(pending => { window.pageMocks.plan_debug_get = d => ({ ...window.__planKeep(d), pending, plans: pending ? [] : window.__planKeep(d).plans }); window.subscribers.forEach(f => f({ vehicle_id: document.querySelector('deepal-companion-panel').selected.vehicle_id })); }, pending).then(() => page.waitForTimeout(700));
  const planView = view => page.evaluate(view => { const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), was = cc.view; cc.view = view; cc.paint(); return was; }, view);
  const viewBefore = await planView('overview'); /* the page behind the window can be Settings here */
  await planAnswer(true); assert.deepEqual([await waits('.cc-sheet'), await waits('.cc-body')], [true, true], 'the plan waits for the car');
  await planAnswer(false); assert.deepEqual([await waits('.cc-sheet'), await waits('.cc-body')], [false, false], 'the answer shows without a refresh');
  await page.evaluate(() => { const cc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); cc.shadowRoot.querySelector('.cc-sheet input[data-ed="pl-start"]').focus(); });
  await planAnswer(true); assert.equal(await waits('.cc-sheet'), false, 'an open time field is not replaced');
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.activeElement?.blur()); await page.waitForTimeout(500);
  assert.equal(await waits('.cc-sheet'), true, 'and the window follows when the field is left');
  await planAnswer(false); assert.deepEqual(await services(), [], 'none of this sends anything');
  await planView(viewBefore);
  await closeSheet(); await page.evaluate(() => { window.pageMocks.plan_debug_get = window.__planKeep; });
  /* Plan editor states (AUD-PLAN): no Until full switch on the car, a plan locked by the Deepal app, an unknown time. */
  const planUi = () => page.evaluate(() => { const r = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot, q = n => r.querySelector('.cc-sheet ' + n);
    return { fullBtn: !!q('[data-ed-set="pl-full"]'), endInput: !!q('input[data-ed="pl-end"]'), locked: !!q('.pe-lock'), startDisabled: q('input[data-ed="pl-start"]')?.disabled, apply: q('[data-act="sheet:apply"]')?.disabled, startValue: q('input[data-ed="pl-start"]')?.value }; });
  await planState('on', '00:00:00', '07:00:00', 'off'); await page.evaluate(() => { delete window.testHass.states['switch.s05_charge_schedule_to_full']; });
  await openPlan(); let ui = await planUi();
  assert.deepEqual([ui.fullBtn, ui.endInput], [true, true], 'a car without an Until full switch still offers the Until full button and shows the End time while one is set');
  /* S05 EV in the Control Center: Until full saves with only a start time, through the backend */
  await click('.cc-sheet [data-ed-set="pl-full"][data-v="1"]'); await planInput('pl-start', '14:00');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['plan_set', 'no_end', { start_time: '14:00' }]], 'Until full without the switch asks the backend for a plan without an end');
  await closeSheet();
  await planState('on', '00:00:00', '07:00:00', 'off'); await page.evaluate(() => { window.testHass.states['switch.s05_charge_schedule'].attributes = { controllable: false }; });
  await openPlan(); ui = await planUi();
  assert.deepEqual([ui.locked, ui.startDisabled, ui.apply], [true, true, true], 'a plan locked by the Deepal app says so, its fields are disabled and Save is off');
  await page.evaluate(() => { const r = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot, b = r.querySelector('.cc-sheet [data-act="sheet:apply"]'); b.removeAttribute('disabled'); b.click(); });
  await page.waitForTimeout(150);
  assert.deepEqual(await services(), [], 'even a forced Save on a locked plan sends nothing');
  await closeSheet();
  await planState('on', 'unknown', 'unavailable', 'off');
  await openPlan(); ui = await planUi();
  assert.equal(ui.startValue, '', 'an unknown start time is shown empty, never as 00:00 or a guess');
  assert.equal(ui.apply, true, 'a plan with unknown times cannot be saved');
  assert.deepEqual(await services(), [], 'opening a plan with unknown times sends nothing');
  await closeSheet();
  /* The backend decides who may change the plan (the same rule as the vehicle card): a refused user sees a read-only editor and nothing is sent. */
  const setAccess = access => page.evaluate(access => { window.__planMock = window.__planMock || window.pageMocks.plan_debug_get; window.pageMocks.plan_debug_get = d => ({ ...window.__planMock(d), ...(access ? { access } : {}) });
    const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); c.data.plan = { ...(c.data.plan || {}), access }; }, access);
  await planState('on', '00:00:00', '07:00:00', 'off'); await setAccess({ can_control: false, admin: true, reason: 'permission' });
  await openPlan(); ui = await planUi();
  assert.deepEqual([ui.startDisabled, ui.apply], [true, true], 'a user the backend refuses gets a read only plan editor even if an administrator');
  assert.ok(await page.evaluate(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-plan-denied]')), 'the editor says why');
  assert.deepEqual(await services(), [], 'a refused user sends nothing');
  await closeSheet(); await setAccess({ can_control: true, admin: false });
  await openPlan(); ui = await planUi();
  assert.equal(ui.startDisabled, false, 'an authorized non-administrator can edit the plan, like on the vehicle card');
  await closeSheet(); await setAccess(undefined);
  await planState('on', '00:00:00', '07:00:00', 'off');
  /* the card's own list of "no value" states is the one the Control Center reads (AUD-PLAN-4) */
  assert.deepEqual(await page.evaluate(() => window.__DEEPAL_COMPANION_UI.noValue), ['unknown', 'unavailable', 'none', 'None', 'null', ''], 'the card exports its no-value list');
  /* Three plans saved in the Deepal app share id 1: only the first is the car's plan and is checked, the older ones are folded,
     and On/Off belongs to the record, not to the id. One older plan that is still on stays in sight. */
  const planList = states => page.evaluate(states => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.plan, was = c.planOld;
    const plans = [['13:00', ''], ['00:00', ''], ['03:00', '09:00']].map(([start, end], i) => ({ id: '1', active: states[i], start, end }));
    c.data.plan = { ...(keep || {}), mismatch: false, pending: false, plans, active: plans.filter(p => p.active).map(p => p.id) };
    const look = open => { c.planOld = open; const box = document.createElement('div'); box.innerHTML = c.planReport().join(''); const pills = n => [...box.querySelectorAll('[data-plan-' + n + ']')].map(row => row.querySelector('.dk-pill').textContent.trim());
      return [pills('report'), pills('left'), box.querySelector('[data-act="plan-old"] .dk-v')?.textContent.trim() ?? '', pills('old'), (box.textContent.match(/Verified/g) || []).length]; };
    try { return [look(false), look(true)]; } finally { c.data.plan = keep; c.planOld = was; } }, states);
  assert.deepEqual(await planList([false, false, false]), [[['Off'], [], '2', [], 1], [['Off'], [], '2', ['Off', 'Off'], 1]], 'all off: one plan, two older records folded');
  assert.deepEqual(await planList([true, false, false]), [[['On'], [], '2', [], 1], [['On'], [], '2', ['Off', 'Off'], 1]], 'a plan that is on does not turn on the others with its id');
  assert.deepEqual(await planList([false, true, false]), [[['Off'], ['On'], '1', [], 1], [['Off'], ['On'], '1', ['Off'], 1]], 'an older plan that is still on is not folded');
  /* the fold opens in the editor and keeps an unsaved time */
  await page.evaluate(() => { window.__planKeep = window.pageMocks.plan_debug_get; window.pageMocks.plan_debug_get = d => ({ ...window.__planKeep(d), plans: ['13:00', '00:00'].map(start => ({ id: '1', active: false, start, end: '' })), active: [] }); });
  await openPlan(); await page.waitForFunction(`!!(${root()}).querySelector('.cc-sheet [data-act="plan-old"]')`);
  await planInput('pl-start', '22:10'); await click('.cc-sheet [data-act="plan-old"]');
  assert.deepEqual(await page.evaluate(() => { const r = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot, q = n => r.querySelector('.cc-sheet ' + n); return [q('[data-act="plan-old"]').getAttribute('aria-expanded'), !!q('[data-plan-old]'), q('input[data-ed="pl-start"]').value]; }), ['true', true, '22:10'], 'the older records open and the unsaved time stays');
  assert.deepEqual(await services(), [], 'looking at the older records sends nothing');
  await planInput('pl-start', '00:00'); await closeSheet();
  await page.evaluate(() => { window.pageMocks.plan_debug_get = window.__planKeep; });
  /* the plan mismatch only compares on/off, and says so (AUD-PLAN-2) */
  const mismatchText = await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.plan; c.data.plan = { ...(keep || {}), mismatch: true, plans: [], active: [] };
    try { return { attention: c.attentionIssues().find(item => item.title === c.t('Charge plan check'))?.text, banner: (c.planMarkup() || '') }; } finally { c.data.plan = keep; } });
  assert.match(mismatchText.attention, /whether the plan is on or off/, 'the attention card names what is compared'); assert.match(mismatchText.banner, /whether the plan is on or off/, 'the read-only banner says the same');

  /* Health (AUD-HLT): zero checks is "Not checked", never Healthy; the summary follows a fresh answer; no double counting. */
  const hz = () => page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), r = c.shadowRoot, q = n => r.querySelector(n);
    return { word: q('.cc-sheet .hz-ring [data-dk-val]')?.textContent.trim(), tone: q('.cc-sheet .hz-ring')?.dataset.tone, small: q('.cc-sheet .hz-ring [data-dk-sub]')?.textContent.trim() ?? '', rows: [...r.querySelectorAll('.cc-sheet .hz-list li')].map(li => li.dataset.status + ':' + li.querySelector('.hz-b').textContent.trim()), chip: q('[data-health]')?.dataset.tone, chipText: q('[data-health]')?.textContent.trim(), run: !!q('.cc-sheet [data-act="health:run"]') }; });
  const healthWith = (checks, extra = {}) => page.evaluate(([checks, extra]) => { window.__healthKeep = window.__healthKeep || window.pageMocks.health_get; const count = s => checks.filter(c => c.status === s).length;
    window.pageMocks.health_get = () => ({ status: 'ok', version: '2.1.0', checked: Date.now() / 1000, counts: { ok: count('ok'), warning: count('warning'), error: count('error'), info: 0 }, checks, sensors: { counts: { ok: 0 }, rows: [] }, ...extra }); }, [checks, extra]);
  await healthWith([]);
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').load({ fresh: true }));
  await openSheet('open:diagnostics'); await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .hz-ring'));
  let h = await hz();
  assert.deepEqual([h.word, h.tone, h.small], ['Not checked', 'off', ''], 'zero checks: the summary says Not checked, in the neutral tone, with no "0 of 0 passed" ' + JSON.stringify(h));
  assert.ok(h.rows.every(row => row === 'none:Not checked'), 'zero checks: every area says Not checked ' + JSON.stringify(h.rows));
  assert.equal(h.chip, 'off', 'the header chip agrees'); assert.match(h.chipText, /Not checked/);
  /* the panel hands over a fresher answer: the open summary repaints without reopening the sheet */
  await page.evaluate(() => { const p = document.querySelector('deepal-companion-panel'); p.setHealthResult({ status: 'warning', checked: Date.now() / 1000, counts: { ok: 1, warning: 1, error: 0, info: 0 }, checks: [{ id: 'sensor_batt', status: 'ok', title: 'Battery', detail: 'ok' }, { id: 'plan', status: 'warning', title: 'Charge plan', detail: 'x' }] }); });
  h = await hz();
  assert.deepEqual([h.word, h.tone], ['Needs attention', 'warn'], 'a fresh answer repaints the open Health summary ' + JSON.stringify(h)); assert.ok(h.rows.includes('warning:Warning') && h.rows.includes('ok:OK'), 'and its area list ' + JSON.stringify(h.rows));
  /* the ring keeps every line inside its stroke, in every state, at phone widths and with the long translations */
  const keepViewport = page.viewportSize();
  const ringTexts = [['', '', ''], ['Needs attention', 'Problem found', '20 of 21 checks passed']].concat(['de', 'el', 'es', 'it'].map(lang => {
    const text = fs.readFileSync(path.resolve(__dirname, '../custom_components/deepal_companion/frontend/lang/' + lang + '.js'), 'utf8');
    return ['Needs attention', 'Problem found', '{0} of {1} checks passed'].map(key => { const at = text.indexOf('"' + key + '": "'); assert.ok(at > 0, lang + ' has ' + key); return text.slice(at + key.length + 5).split('"')[0].replace('{0}', '20').replace('{1}', '21'); });
  }));
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 800 });
    const outside = await page.evaluate(texts => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.health, bad = [];
      const holder = document.createElement('div'), body = c.shadowRoot.querySelector('.cc-sheet .hz'); body.parentElement.append(holder);
      for (const tone of ['ok', 'warning', 'error']) for (const [warn, error, small] of texts) {
        const checks = Array.from({ length: 21 }, (_, i) => ({ id: 'sensor_' + i, status: i ? 'ok' : tone }));
        c.data.health = { counts: { warning: tone === 'warning' ? 1 : 0, error: tone === 'error' ? 1 : 0 }, checks }; holder.innerHTML = c.healthHero();
        if (small) { const mid = holder.querySelector('.dk-mid'), icon = mid.querySelector('ha-icon').outerHTML; mid.innerHTML = c.UI.kit.middle({ icon, word: true, value: tone === 'warning' ? warn : tone === 'error' ? error : mid.querySelector('[data-dk-val]').textContent, sub: small }); }
        const ring = holder.querySelector('.dk-ring').getBoundingClientRect(), bar = holder.querySelector('.dk-s'), box = holder.querySelector('.dk-svg').viewBox.baseVal;
        const inner = (box.height / 2 - bar.y.baseVal.value - bar.height.baseVal.value) * ring.width / box.width, x = ring.x + ring.width / 2, y = ring.y + ring.height / 2;
        for (const node of holder.querySelectorAll('.dk-mid>*')) { const range = document.createRange(); range.selectNodeContents(node);
          for (const r of node.tagName === 'HA-ICON' ? [node.getBoundingClientRect()] : range.getClientRects())
            { const far = Math.max(...[r.left, r.right].flatMap(px => [r.top, r.bottom].map(py => Math.hypot(px - x, py - y)))); if (r.width && far > inner) bad.push([tone, node.textContent || node.tagName, 'by', (far - inner).toFixed(1), 'ring', Math.round(ring.width), 'font', getComputedStyle(node).fontSize].join(' ')); } }
        for (const node of holder.querySelectorAll('.dk-mid b,.dk-mid small')) if (node.getBoundingClientRect().height > parseFloat(getComputedStyle(node).lineHeight) * 2.5) bad.push('more than two lines: ' + node.textContent);
      }
      c.data.health = keep; holder.remove(); return [...new Set(bad)]; }, ringTexts);
    assert.deepEqual(outside, [], 'the Health ring text stays inside the ring at ' + width + ' px ' + JSON.stringify(outside));
  }
  await page.setViewportSize(keepViewport);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .hz-ring b ha-icon')), null, 'attention has no inline sign beside the word');

  /* the same fault is not counted twice in Needs attention */
  const issues = (charger, plan, checks) => page.evaluate(([charger, plan, checks]) => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = { charger: c.data.charger, plan: c.data.plan, health: c.data.health };
    c.data.charger = { ...(c.data.charger || {}), phase: charger }; c.data.plan = { ...(c.data.plan || {}), mismatch: plan }; c.data.health = { counts: { ok: 0, warning: checks.filter(x => x.status === 'warning').length, error: checks.filter(x => x.status === 'error').length, info: 0 }, checks };
    try { return c.attentionIssues().map(item => item.title); } finally { Object.assign(c.data, keep); } }, [charger, plan, checks]);
  const dup = [{ id: 'charger_limit', status: 'error', title: 'Charger limit' }, { id: 'plan', status: 'warning', title: 'Charge plan' }];
  assert.deepEqual(await issues('failed', true, dup), ['Could not stop the charger', 'Charge plan check'], 'a failed charger and a plan mismatch are listed once each, not again as health problems');
  assert.deepEqual(await issues('off', false, dup), ['1 problem'], 'without those cards the health problem is listed');
  assert.deepEqual(await issues('failed', true, [...dup, { id: 'sensor_batt', status: 'warning', title: 'Battery' }]), ['Could not stop the charger', '1 warning', 'Charge plan check'], 'an unrelated check still counts');
  /* Maintenance: a check that is fine only because nothing applies says so */
  const rowsOf = checks => page.evaluate(checks => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.health; c.data.health = { counts: { ok: checks.length, warning: 0, error: 0, info: 0 }, checks };
    try { return c.healthGroups().find(g => g.key === 'maintenance').status; } finally { c.data.health = keep; } }, checks);
  assert.equal(await rowsOf([{ id: 'maintenance', status: 'ok', outcome: 'disabled' }]), 'disabled', 'maintenance tracking off shows Off, not OK');
  assert.equal(await rowsOf([{ id: 'maintenance', status: 'ok', outcome: 'not_applicable' }]), 'not_applicable', 'nothing applies shows Not applicable');
  assert.equal(await rowsOf([{ id: 'maintenance', status: 'ok', outcome: 'valid' }]), 'ok', 'a valid maintenance set-up shows OK');
  assert.equal(await rowsOf([{ id: 'maintenance', status: 'ok' }]), 'ok', 'an older backend without an outcome keeps OK');
  assert.equal(await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.health; c.data.health = { counts: { ok: 1 }, checks: [{ id: 'sensor_batt', status: 'ok' }] }; try { return c.healthGroups().find(g => g.key === 'maintenance').status; } finally { c.data.health = keep; } }), 'none', 'no maintenance check at all stays Not checked');
  /* no answer at all: the placeholder still offers Run checks */
  assert.equal(await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.health; c.data.health = null; try { return /data-act="health:run"/.test(c.healthHero()); } finally { c.data.health = keep; } }), true, 'the empty state has a Run checks button');
  await page.evaluate(() => { window.pageMocks.health_get = window.__healthKeep; delete window.__healthKeep; });
  await closeSheet();
  /* missing entities: read only, and it says why */
  await page.evaluate(() => { for (const id of ['switch.s05_charge_schedule', 'time.s05_charge_schedule_start', 'time.s05_charge_schedule_end', 'switch.s05_charge_schedule_to_full']) delete window.testHass.states[id]; });
  await openSheet('open:plan');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-plan-readonly]'));
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.cc-sheet input[data-ed="pl-start"]')`), false, 'no editable fields without the plan entities');
  await closeSheet();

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
    const panel = document.querySelector('deepal-companion-panel'); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); panel.scrollTop = 1e6; await new Promise(r => setTimeout(r, 150));
    const root = panel.shadowRoot.querySelector('deepal-companion-control-center').shadowRoot;
    return root.querySelector('.dock').getBoundingClientRect().top - root.querySelector('.w-maint').getBoundingClientRect().bottom;
  });
  assert.ok(endGap >= 8 && endGap <= 40, 'the last card clears the dock without a large blank gap: ' + endGap);
  await picture(page, 'screenshots/cc-mobile-overview.png');
  /* P4-09 journey 13: on a phone a sheet fits the screen, keeps the safe area below its content, and the backdrop or
     Escape dismisses it without writing anything. */
  await page.evaluate(() => { window.calls.length = 0; window.serviceCalls.length = 0; });
  await openSheet('open:quiet');
  const fit = await page.evaluate(`(() => { const r = (${root()}).querySelector('.cc-sheet').getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, width: innerWidth, height: innerHeight }; })()`);
  assert.ok(fit.left >= 0 && fit.right <= fit.width + 0.5 && fit.bottom <= fit.height + 0.5, 'the sheet fits the phone screen: ' + JSON.stringify(fit));
  assert.match(await page.evaluate(`[...(${root()}).querySelectorAll('style')].map(node => node.textContent).join('')`), /\.cc-sheet \.sh-body\{[^}]*safe-area-inset-bottom/, 'the sheet body keeps the bottom safe area');
  await page.evaluate(`(${root()}).querySelector('.cc-veil').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))`);
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  await openSheet('open:quiet');
  await page.keyboard.press('Escape');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  assert.deepEqual(await writes(), [], 'dismissing by backdrop or Escape writes nothing');
  assert.equal(await page.evaluate(() => window.serviceCalls.length), 0, 'and sends no command');
  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); return center.scrollWidth <= center.clientWidth + 1; }), true, 'no horizontal overflow in landscape');
  await picture(page, 'screenshots/cc-mobile-landscape.png', {});
  await page.setViewportSize({ width: 390, height: 844 });
  /* CC-10/11: Settings always opens at its top; Overview returns to where it was. */
  await page.evaluate(async () => { document.querySelector('deepal-companion-panel').scrollTop = 1e6; await new Promise(r => setTimeout(r, 100)); });
  const overviewPos = await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop);
  await click('[data-act="view:settings"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cat').length === 10);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop), 0, 'Settings opens at the top');
  await picture(page, 'screenshots/cc-mobile-settings.png');
  await click('[data-act="view:overview"]');
  await page.waitForTimeout(200);
  assert.ok(Math.abs(await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop) - overviewPos) <= 2, 'Overview restores its scroll position');
  await click('[data-act="view:settings"]');
  await picture(page, 'screenshots/cc-mobile-settings.png');
  await page.setViewportSize({ width: 1440, height: 1050 });

  /* BUG-02: the Car logs board (the Activity workspace): nothing moves when the changes are opened. */
  await page.evaluate(() => document.querySelector('deepal-companion-panel').navigateMode('logs'));
  await page.waitForFunction(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .canon')?.shadowRoot?.querySelector('.carlog .cb-grid')).catch(async error => {
    console.error('CAR LOGS:', JSON.stringify(await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); return { text: panel.shadowRoot.querySelector('.carlog')?.textContent?.slice(0, 300), mode: panel.mode, message: panel.message }; })));
    throw error;
  });
  const steps = await page.evaluate(() => {
    const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .canon').shadowRoot, q = s => root.querySelector('.carlog ' + s);
    const before = q('.cb-grid').getBoundingClientRect().left; q('[data-tr=all]')?.click(); /* just after midnight today is still empty */ const list = q('.tl-steps');
    return { moved: Math.abs(q('.cb-grid').getBoundingClientRect().left - before), indent: list ? parseFloat(getComputedStyle(list).paddingLeft) : 0, rows: root.querySelectorAll('.cb-n').length, out: root.querySelector('.carlog').scrollWidth - root.querySelector('.carlog').clientWidth };
  });
  assert.deepEqual([steps.moved, steps.out <= 1, steps.rows >= 5, steps.indent <= 24], [0, true, true, true], 'the board has its rows, fits, and the change list stays at the left: ' + JSON.stringify(steps));
  await picture(page, 'screenshots/cc-car-logs.png');
  await closeSheet();

  /* ===================== Phase 6: feature parity (all mocked; nothing reaches a car, a charger or a phone) ===================== */
  {
    const C = `document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')`;
    const S = sel => `(${root()}).querySelector('.cc-sheet ${sel}')`;
    const go = sel => page.evaluate(`${S(sel)}.click()`);
    const view = v => page.waitForFunction(`!!${S('.ac [data-ac-view="' + v + '"]')} && !${S('.ac [aria-busy="true"]')}`);
    const typeIn = (sel, value) => page.evaluate(([sel, value]) => { const input = eval(sel); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); }, [S(sel), value]);
    const sets = () => page.evaluate(() => window.calls.filter(call => call.op === 'notifications_set').length);
    const dismiss = async () => { await page.evaluate(`${C}.closeSheet(false, false, true)`); };
    await page.evaluate(() => { window.localNotifications = { enabled: true, rules: [], ui: { on: true, devices: ['notify.replacement_phone'], quiet: { on: true, from: '22:00', to: '07:00', mode: 'silent' } } }; window.calls.length = 0; window.localTestSends = 0; window.__p6services = window.serviceCalls.length; });

    /* 6. Shared Quiet Hours: the Quiet hours sheet is the Alert Center's own section (one model, one save path). */
    await page.evaluate(`${C}.open('quiet')`); await view('quiet');
    assert.equal(await page.evaluate(`!${S('.ac-tabs')}`), true, 'the quiet sheet shows only Quiet hours');
    await typeIn('[data-ac-field="from"]', '23:15'); await go('[data-ac-set="mode"][data-v="skip"]'); await go('[data-ac="draft-save"]');
    await page.waitForFunction(`!${C}.sheetOpen`);
    assert.equal(await sets(), 1, 'one notifications_set for one save');
    const fromSheet = await page.evaluate(() => structuredClone(window.localNotifications));
    assert.deepEqual(fromSheet.ui.quiet, { on: true, from: '23:15', to: '07:00', mode: 'skip' }, 'the interval and mode are stored with the other preferences');
    assert.ok(fromSheet.rules.length > 3 && fromSheet.rules.filter(rule => rule.preset).every(rule => rule.quiet.from === '23:15' && rule.quiet.mode === 'skip' && rule.quiet.enabled === true), 'every compiled rule carries the interval');
    assert.deepEqual(fromSheet.ui.devices, ['notify.replacement_phone'], 'the phones are kept');
    await page.evaluate(`${C}.open('alerts')`); await view('overview'); await go('[data-ac-tab="quiet"]'); await view('quiet');
    assert.equal(await page.evaluate(`${S('[data-ac-field="from"]')}.value`), '23:15', 'the Alert Center tab shows the same saved interval');
    await typeIn('[data-ac-field="to"]', '06:30'); await go('[data-ac="draft-save"]'); await view('quiet');
    await page.waitForFunction(() => window.calls.filter(call => call.op === 'notifications_set').length === 2);
    const fromTab = await page.evaluate(() => window.calls.filter(call => call.op === 'notifications_set').at(-1).data);
    assert.deepEqual(fromTab.expected, fromSheet, 'the tab saves on top of the value the sheet wrote (no stale overwrite)');
    assert.deepEqual(fromTab.value.ui.quiet, { on: true, from: '23:15', to: '06:30', mode: 'skip' }, 'both entry points write the same structure');

    /* 1. Advanced conditions in the focused rule editor (any/all, sensor, state, minutes, add, remove). */
    await go('[data-ac-tab="rules"]'); await view('rules');
    assert.equal(await page.evaluate(`!${S('[data-act="legacy:notifications"]')}`), true, '12. no Advanced Alert Center link');
    await go('[data-ac-rule="unlocked"]'); await view('rule');
    await go('[data-ac="adv-open"]'); await go('[data-ac-toggle="draft:adv"]');
    assert.ok(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ac-adv-row').length`) >= 1, 'switching them on starts from the rows that behave like the default');
    await go('[data-ac-adv="mode"][data-v="all"]'); await go('[data-ac-adv="add"]');
    const rows = await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ac-adv-row').length`);
    await typeIn('[data-ac-advf="t"][data-i="0"]', '999');
    assert.equal(await page.evaluate(`${S('[data-ac="draft-save"]')}.disabled`), true, 'minutes outside 0–720 cannot be saved');
    await typeIn('[data-ac-advf="t"][data-i="0"]', '5');
    await go('[data-ac="draft-save"]'); await view('rules');
    const adv = await page.evaluate(() => window.localNotifications.ui.events.unlocked.adv);
    assert.equal(adv.on, true); assert.equal(adv.mode, 'all'); assert.equal(adv.rows.length, rows, 'every row is saved'); assert.equal(adv.rows[0].t, 5);
    assert.match(await page.evaluate(() => window.localNotifications.rules.find(rule => rule.preset === 'unlocked').condition), / and /, 'the rule condition combines the rows with "all"');
    await picture(page, 'screenshots/cc-p6-advanced.png', {});
    /* Closure: singular and plural of the advanced-conditions summary. */
    await go('[data-ac-rule="unlocked"]'); await view('rule');
    const summary = () => page.evaluate(`${S('[data-ac="adv-open"] small')}.textContent`);
    assert.match(await summary(), new RegExp('^' + rows + ' conditions'), 'several rows read "N conditions"');
    while (await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ac-adv-row').length`) > 1) await go('[data-ac-adv="remove"][data-i="0"]');
    assert.match(await summary(), /^1 condition(?!s)/, 'one row reads "1 condition"');
    await go('[data-ac="draft-cancel"]').catch(() => {}); await dismiss();
    await page.evaluate(`${C}.open('alerts')`); await view('overview'); await go('[data-ac-tab="rules"]'); await view('rules');

    /* 2. Custom alerts: create, edit, duplicate, delete with confirmation; 3. mocked test send. */
    await go('[data-ac="custom-new"]'); await view('custom');
    assert.equal(await page.evaluate(`${S('[data-ac="draft-save"]')}.disabled`), false, 'a new alert can be saved once valid');
    await go('[data-ac="draft-save"]');
    assert.match(await page.evaluate(`${S('.ac')}.textContent`), /Enter a name/, 'a name is required');
    await typeIn('[data-ac-field="name"]', 'Window open at night'); await typeIn('[data-ac-field="text"]', '{name}: check the windows.');
    await go('[data-ac="test"]');
    await page.waitForFunction(`/accepted/.test(${S('.ac-result')}?.textContent || '')`);
    assert.equal(await page.evaluate(() => window.localTestSends), 1, 'one notifications_test, only on request');
    assert.match(await page.evaluate(`${S('.ac-result')}.textContent`), /not that the phone showed it/, 'acceptance is not called delivery');
    const test = await page.evaluate(() => window.calls.find(call => call.op === 'notifications_test').data);
    assert.equal(test.rule.enabled, false, 'the test rule is never enabled'); assert.deepEqual(test.rule.devices, ['notify.replacement_phone'], 'to the chosen phones');
    await picture(page, 'screenshots/cc-p6-custom.png', {});
    await go('[data-ac="draft-save"]'); await view('rules');
    let custom = await page.evaluate(() => window.localNotifications.rules.filter(rule => !rule.preset));
    assert.equal(custom.length, 1); assert.equal(custom[0].name, 'Window open at night'); assert.match(custom[0].id, /^custom_[a-z0-9]+$/);
    assert.match(custom[0].condition, /^\{\{ .+ \}\}$/, 'the condition is built from the rows'); assert.equal(custom[0].quiet.from, '23:15', 'it follows the shared quiet hours');
    const id = custom[0].id;
    assert.ok(await page.evaluate(id => !!window.localNotifications.ui.custom[id], id), 'its rows are kept for editing');
    await go('[data-ac-custom="' + id + '"]'); await view('custom');
    await typeIn('[data-ac-field="name"]', 'Windows at night'); await go('[data-ac-set="sev"][data-v="critical"]'); await go('[data-ac="draft-save"]'); await view('rules');
    custom = await page.evaluate(() => window.localNotifications.rules.filter(rule => !rule.preset));
    assert.equal(custom[0].id, id, 'editing keeps the rule id'); assert.equal(custom[0].severity, 'critical');
    await go('[data-ac-custom="' + id + '"]'); await view('custom'); await go('[data-ac="custom-dup"]'); await go('[data-ac="draft-save"]'); await view('rules');
    custom = await page.evaluate(() => window.localNotifications.rules.filter(rule => !rule.preset));
    assert.equal(custom.length, 2, 'duplicate adds a copy'); assert.equal(custom[1].enabled, false, 'the copy starts off'); assert.notEqual(custom[1].id, id);
    await page.evaluate(`(() => { const p = document.querySelector('deepal-companion-panel'); p.__confirm = p.confirmDialog; p.confirmDialog = async () => false; })()`);
    await go('[data-ac-custom="' + id + '"]'); await view('custom'); await go('[data-ac="custom-delete"]'); await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.localNotifications.rules.filter(rule => !rule.preset).length), 2, 'declining the confirmation deletes nothing');
    await page.evaluate(`(() => { const p = document.querySelector('deepal-companion-panel'); p.confirmDialog = async () => true; })()`);
    await go('[data-ac="custom-delete"]'); await view('rules');
    assert.deepEqual(await page.evaluate(() => window.localNotifications.rules.filter(rule => !rule.preset).map(rule => rule.id)), [custom[1].id], 'confirmed delete removes that alert only');
    assert.deepEqual(await page.evaluate(() => Object.keys(window.localNotifications.ui.custom)), [custom[1].id], 'and its rows');
    await page.evaluate(`(() => { const p = document.querySelector('deepal-companion-panel'); p.confirmDialog = p.__confirm; })()`);
    /* a rule written by hand keeps its condition */
    await page.evaluate(() => { window.localNotifications.rules.push({ id: 'manual', name: 'Manual', enabled: true, condition: "{{ is_state('lock.x','unlocked') }}", message: 'Hi', devices: ['notify.replacement_phone'], delay: 0, repeat: 0, max_sends: 1 }); });
    await dismiss(); await page.evaluate(`${C}.open('alerts')`); await view('overview'); await go('[data-ac-tab="rules"]'); await view('rules');
    await go('[data-ac-custom="manual"]'); await view('custom'); await typeIn('[data-ac-field="text"]', 'Hello'); await go('[data-ac="draft-save"]'); await view('rules');
    assert.equal(await page.evaluate(() => window.localNotifications.rules.find(rule => rule.id === 'manual').condition), "{{ is_state('lock.x','unlocked') }}", 'a hand-written condition is kept');
    assert.equal(await page.evaluate(() => window.serviceCalls.length - window.__p6services), 0, 'no Home Assistant service was called by the Alert Center');
    await dismiss();

    /* 4. Comfort defaults: one precondition_set with only the default keys; no command, schedules untouched. */
    await page.evaluate(() => { window.calls.length = 0; window.precondWrites = []; });
    const schedulesBefore = await page.evaluate(`JSON.stringify(${C}.data.precondition?.config?.schedules || null)`);
    await page.evaluate(`${C}.open('comfort')`); await page.waitForFunction(`!!${S('.se-temp')}`);
    await go('[data-ed-step="temperature"][data-v="0.5"]'); await page.evaluate(`${S('[data-ed-cmf]')}?.click()`); const hasComfort = await page.evaluate(`!!${S('[data-ed-cmf]')}`);
    await picture(page, 'screenshots/cc-p6-comfort.png', {});
    await go('[data-act="sheet:apply"]'); await page.waitForFunction(`!${C}.sheetOpen`);
    const writes = await page.evaluate(() => window.calls.filter(call => call.op === 'precondition_set').map(call => call.data));
    assert.equal(writes.length, 1); assert.deepEqual(Object.keys(writes[0].value).sort(), hasComfort ? ['default_temperature', 'manual_comfort'] : ['default_temperature'], 'only the changed defaults are written');
    assert.equal(await page.evaluate(() => window.calls.some(call => /precondition_(start|stop|comfort)/.test(call.op))), false, 'no vehicle command');
    assert.equal(await page.evaluate(`JSON.stringify(${C}.data.precondition?.config?.schedules || null)`), schedulesBefore, 'existing schedules keep their values');

    /* 7. Health area reports: notification activity, charger limit and the preconditioning report, read on request. */
    await page.evaluate(() => { window.calls.length = 0; });
    await page.evaluate(`${C}.openDiagnostics('notify')`);
    await page.waitForFunction(`!!${S('[data-hz-area="notify"] .hz-embed')}?.shadowRoot?.querySelector('.activity-list')`);
    await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet details[data-hz-area]')].forEach(d => d.open = true)`);
    await page.waitForFunction(`/Stop control/.test(${S('[data-hz-area="charger"]')}.textContent) && /Session history/.test(${S('[data-hz-area="climate"] .hz-embed')}?.shadowRoot?.textContent || '')`);
    assert.equal(await page.evaluate(() => window.calls.some(call => /_test$|_start$|_stop$|_set$/.test(call.op))), false, 'the reports only read');
    await picture(page, 'screenshots/cc-p6-health.png', {});
    await dismiss();

    /* 8/9. Pagination beyond 8 pages (older backend without the date-range read) and incomplete-data presentation. */
    await page.evaluate(() => {
      const now = Date.now(), all = Array.from({ length: 400 }, (_, i) => ({ id: 'x' + i, s: now - 3600e3 - i * 6 * 3600e3, e: now - i * 6 * 3600e3, dc: false, kwh: 6, pricing: { energy: 6, cost: i % 2 ? 1.2 : null, free: false, source: 'charger' }, assignment: i % 2 ? { profile: { id: 'home', name: 'Home' } } : null }));
      window.p6rows = all; window.p6pages = window.pageMocks.sessions_page; window.p6range = window.pageMocks.sessions;
      window.pageMocks.sessions = () => { throw Error('Unknown Companion operation: sessions'); };
      window.pageMocks.sessions_page = (d = {}) => { let rows = all.filter(r => !d.location || (d.location === '__unset__' ? !r.assignment : r.assignment?.profile?.id === d.location)).sort((a, b) => b.s - a.s); if (d.before != null) rows = rows.filter(r => r.s < d.before); const items = rows.slice(0, d.limit || 5), more = rows.length > items.length; return { rows: structuredClone(items), has_more: more, next_before: more ? items.at(-1).s : null, sort: 'newest', locations: [{ id: 'home', name: 'Home' }] }; };
      window.calls.length = 0;
    });
    const settle = () => page.waitForFunction(`${C}.energy && ${C}.energy.loading === false`);
    await page.evaluate(`${C}.open('energy')`); await settle();
    await go('[data-eact="period"][data-value="month"]'); await settle();
    for (let k = 0; k < 3; k++) { await go('[data-eact="step"][data-value="-1"]'); await settle(); }
    /* The period arrows and the calendar are the same round button: one shape for one row. */
    const arrows = await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet .en-bar .en-step .dk-rb')].map(n => { const b = n.getBoundingClientRect(), s = getComputedStyle(n); return [Math.round(b.width), Math.round(b.height), s.borderRadius, s.padding]; })`);
    assert.ok(arrows.length === 3 && arrows.every(a => a.join() === arrows[0].join() && a[0] === a[1] && a[0] >= 40 && a[2] === '50%'), 'earlier, later and calendar are one round button of at least 40 px ' + JSON.stringify(arrows));
    assert.equal(await page.evaluate(`${C}.energy.complete`), false, 'three months back is not reached in one bounded step');
    assert.equal(await page.evaluate(`!!${S('[data-incomplete]')} && !${S('.en-list .empty')}`), true, '9. the period says it is not loaded yet, never "No charges"');
    await picture(page, 'screenshots/cc-p6-paging-incomplete.png', {});
    let steps = 0;
    while (await page.evaluate(`!!${S('[data-eact="more"]')}`) && steps++ < 10) { await go('[data-eact="more"]'); await settle(); }
    const expect = await page.evaluate(`(() => { const r = ${C}.periodRange(); return window.p6rows.filter(x => x.s >= r.start && x.s <= r.end).map(x => x.id); })()`);
    const got = await page.evaluate(`${C}.energy.rows.filter(x => { const r = ${C}.periodRange(); return x.s >= r.start && x.s <= r.end; }).map(x => x.id)`);
    assert.ok(await page.evaluate(() => window.calls.filter(call => call.op === 'sessions_page').length) > 8, 'more than 8 pages were read');
    assert.deepEqual(got.slice().sort(), expect.slice().sort(), '8. every charge of the period, after continuing');
    assert.equal(new Set(got).size, got.length, 'no duplicates');
    assert.equal(await page.evaluate(`${C}.energy.complete`), true, 'the list says it is complete');
    await dismiss();
    /* the date-range read: one request, complete, boundaries inclusive like the backend dashboard */
    await page.evaluate(() => {
      const r = (() => { const d = new Date(); /* the Home Assistant zone of this mock is UTC */ return { start: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1), end: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - 1 }; })();
      window.p6edge = [{ id: 'first', s: r.start, e: r.start + 36e5 }, { id: 'last', s: r.end, e: r.end + 36e5 }, { id: 'before', s: r.start - 1, e: r.start + 36e5 }, { id: 'after', s: r.end + 1, e: r.end + 36e5 }].map(x => ({ ...x, kwh: 5, pricing: { energy: 5, cost: 1, free: false } }));
      window.pageMocks.sessions = d => { window.p6rangeCalls = (window.p6rangeCalls || 0) + 1; const a = Date.parse(d.start_time), b = Date.parse(d.end_time); return structuredClone(window.p6edge.filter(x => x.e >= a && x.s <= b)); };
    });
    await page.evaluate(`${C}.open('energy')`); await settle();
    await go('[data-eact="period"][data-value="month"]'); await settle(); await go('[data-eact="step"][data-value="-1"]'); await settle();
    assert.deepEqual(await page.evaluate(`${C}.energy.rows.map(x => x.id).sort()`), ['first', 'last'], 'a charge on the first and last millisecond belongs to the month; one outside does not');
    assert.equal(await page.evaluate(`${C}.energy.mode`), 'range');
    /* 10. Chart interaction: keyboard selects a day, the list and a summary follow; Escape-free clear. */
    await page.evaluate(() => { window.pageMocks.sessions = window.p6range; window.pageMocks.sessions_page = window.p6pages; });
    await go('[data-eact="step"][data-value="1"]'); await settle();
    await page.evaluate(`${S('.en-chart .c-bar')}.focus()`); await page.keyboard.press('End'); await page.keyboard.press('Enter');
    assert.ok(await page.evaluate(`${C}.energy.day`) > 0, 'Enter selects the focused day');
    assert.match(await page.evaluate(`${S('[data-en-day]')}.textContent`), /kWh/, 'the selected day shows its energy');
    assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.cc-sheet .en-row')].every(n => +n.dataset.day === ${C}.energy.day)`), true, 'only that day is listed');
    await go('[data-eact="day-clear"]'); assert.equal(await page.evaluate(`${C}.energy.day`), null);
    /* Round 4 F2: selecting a day on a phone keeps the chart and its tooltip visible; no automatic scroll-away. */
    const keepVp10 = page.viewportSize();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(160);
      /* The user is looking at the chart: bring it fully into the sheet viewport, then select a day. */
      await page.evaluate(`(() => { const sh = ${S('.sh-body')}, ch = ${S('.en-chart')}, sr = sh.getBoundingClientRect(), cr = ch.getBoundingClientRect(); sh.scrollTop = Math.max(0, sh.scrollTop + cr.top - sr.top - 12); })()`);
      await page.waitForTimeout(60);
      await page.evaluate(`${S('.en-chart .c-bar')}.focus()`);
      await page.waitForTimeout(60);
      const before = await page.evaluate(`(() => { const sh = ${S('.sh-body')}, ch = ${S('.en-chart')}, sr = sh.getBoundingClientRect(), cr = ch.getBoundingClientRect(); return { scroll: sh.scrollTop, top: cr.top - sr.top, visible: cr.bottom > sr.top && cr.top < sr.bottom }; })()`);
      await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.waitForTimeout(160);
      const after = await page.evaluate(`(() => { const sh = ${S('.sh-body')}, ch = ${S('.en-chart')}, tip = ${S('.en-chart .c-tip')}, sr = sh.getBoundingClientRect(), cr = ch.getBoundingClientRect(), tr = tip?.getBoundingClientRect(); return { scroll: sh.scrollTop, top: cr.top - sr.top, chartVisible: cr.bottom > sr.top && cr.top < sr.bottom, day: ${C}.energy.day, rows: [...(${root()}).querySelectorAll('.cc-sheet .en-row')].map(n => +n.dataset.day), tipText: tip?.textContent?.trim() || '', tipVisible: !!tip && !tip.hidden && !!tr && tr.width > 0 && tr.height > 0 && tr.left >= -1 && tr.right <= innerWidth + 1 && tr.top >= sr.top - 1 && tr.bottom <= sr.bottom + 1 }; })()`);
      assert.ok(before.visible && before.scroll >= 0, 'F2 chart starts visible at ' + width + 'px: ' + JSON.stringify(before));
      assert.ok(after.day > 0, 'F2 a day is selected at ' + width + 'px');
      assert.ok(after.chartVisible && Math.abs(after.scroll - before.scroll) <= 1 && Math.abs(after.top - before.top) <= 1.5, 'F2 selecting a day does not scroll the chart away at ' + width + 'px: ' + JSON.stringify({ before, after }));
      assert.ok(after.tipVisible && after.tipText.length > 0, 'F2 the tooltip stays readable and in view at ' + width + 'px: ' + JSON.stringify(after));
      assert.ok(after.rows.length > 0 && after.rows.every(day => day === after.day), 'F2 the selected day still filters the list at ' + width + 'px: ' + JSON.stringify(after.rows));
      await page.evaluate(`${S('.sh-body')}.scrollTop = 80`);
      assert.ok(await page.evaluate(`${S('.sh-body')}.scrollTop`) >= 70, 'F2 normal popup scrolling still works at ' + width + 'px');
      await page.evaluate(`(${S('.sh-body')}).scrollTop = ${Number(before.scroll)}`);
      await go('[data-eact="day-clear"]'); assert.equal(await page.evaluate(`${C}.energy.day`), null, 'F2 day-clear still clears the selection at ' + width + 'px');
    }
    await page.setViewportSize(keepVp10 || { width: 1440, height: 1050 }); await page.waitForTimeout(100);
    assert.ok(await page.evaluate(() => window.calls.filter(call => call.op === 'charging_dashboard').length) >= 2, '11. the previous period is read for the comparison');
    await dismiss();

    /* 11. Theme: the studio's segmented control uses the Control Center accent. */
    await page.setViewportSize({ width: 600, height: 900 });
    await page.evaluate(`${C}.open('card')`);
    await page.waitForFunction(`!!${S('.canon')}?.shadowRoot?.querySelector('.studio-switch [aria-selected=true]')`);
    const accent = await page.evaluate(`(() => { const b = ${S('.canon')}.shadowRoot.querySelector('.studio-switch [aria-selected=true]'); const probe = document.createElement('i'); probe.style.color = getComputedStyle(${C}).getPropertyValue('--cc-ac'); document.body.append(probe); const want = getComputedStyle(probe).color; probe.remove(); return [getComputedStyle(b.parentElement.querySelector(':scope > .vpill')).backgroundColor, want]; })()`); /* the sliding highlight carries the colour */
    assert.equal(accent[0], accent[1], 'the studio switch follows the user accent, not --primary-color');
    await dismiss(); await page.setViewportSize({ width: 1280, height: 900 });

    /* Closure: the refuelling editor is the card's own fuel history component inside the Fuel workspace. */
    await page.evaluate((nowMs) => {
      const wk = (d => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)))(new Date(nowMs)); /* the Fuel workspace opens on the current week: keep the fixture refuelling inside it on any weekday */
      const row = { id: 'r1', t: Math.min(nowMs - 60000, Math.max(wk + 60000, nowMs - 3 * 86400000)), litres: 30, litres_estimated: 30, litres_corrected: null, total: null, price_per_litre: null, source: 'sensor', quantity_source: 'sensor', revision: 1 };
      window.__fuelRows = [row];
      const list = () => { const rows = window.__fuelRows.map(r => ({ ...r })); const priced = rows.filter(r => r.total != null); const cost = priced.reduce((a, r) => a + r.total, 0); return { available: true, currency: 'EUR', rows, summary: { count: rows.length, litres: rows.reduce((a, r) => a + r.litres, 0), cost: priced.length ? cost : null, unpriced_count: rows.length - priced.length, average_price: priced.length ? cost / priced.reduce((a, r) => a + r.litres, 0) : null }, total: priced.length ? cost : null }; };
      window.pageMocks.refuel_list = list;
      window.pageMocks.refuel_save = data => { const r = window.__fuelRows.find(x => x.id === data.id); if (data.revision !== r.revision) throw new Error('stale'); Object.assign(r, data.changes, { revision: r.revision + 1 }); if ('litres' in data.changes) r.litres_corrected = data.changes.litres; if (r.total != null) r.price_per_litre = r.total / r.litres; return { row: { ...r } }; };
      window.pageMocks.refuel_create = data => { const r = { id: 'r' + (window.__fuelRows.length + 1), t: data.t, litres: data.litres, total: data.total, price_per_litre: data.total != null ? data.total / data.litres : null, source: 'manual', quantity_source: 'manual', revision: 1 }; window.__fuelRows.push(r); return { row: r }; };
      window.calls.length = 0; window.__fuelServices = window.serviceCalls.length;
    }, now);
    await page.evaluate(`${C}.view = 'overview'; ${C}.paint(); ${C}.load({ silent: true })`); await page.evaluate(`${C}.open('fuel')`); await settle();
    const F = sel => `${S('.en-fuel-host')}.shadowRoot.querySelector(${JSON.stringify(sel)})`;
    await page.waitForFunction(`!!${S('.en-fuel-host')}?.shadowRoot?.querySelector('[data-fh-edit="r1"]')`);
    assert.equal(await page.evaluate(`!${S('[data-act^="legacy:"]')}`), true, 'the Fuel workspace has no Classic shortcut');
    const expensesBefore = await read('.kpi[data-k=expenses]');
    await page.evaluate(`${S('.sh-body')}.scrollTop = 120`); const scroll0 = await page.evaluate(`${S('.sh-body')}.scrollTop`);
    /* cancel: closing the editor sends nothing */
    await page.evaluate(`${F('[data-fh-edit="r1"]')}.click()`);
    /* the line icons of the Fuel history are strokes in the text colour: they were a black fill where the shared svg.i rule was missing */
    for (const sel of ['[data-refuel="r1"]', '[data-fp=save]']) {
      const paint = await page.evaluate(`[...(${F(sel)}?.querySelectorAll('svg') || [])].map(v => { const c = getComputedStyle(v); return { fill: c.fill, own: c.stroke === getComputedStyle(v.parentElement).color }; })`);
      assert.ok(paint.length, 'the Fuel history icon in ' + sel + ' is drawn');
      assert.ok(paint.every(p => p.fill === 'none'), 'no icon in ' + sel + ' has a fill ' + JSON.stringify(paint));
      assert.ok(paint.every(p => p.own), 'every icon in ' + sel + ' is stroked in its own text colour, not black ' + JSON.stringify(paint));
    }
    await page.evaluate(`(() => { const i = ${F('.fh-edit [data-fp=total]')}; i.value = '45'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.evaluate(`${C}.load({ silent: true })`); await page.waitForTimeout(150);
    assert.equal(await page.evaluate(`${F('.fh-edit [data-fp=total]')}?.value`), '45', 'a refresh never replaces an open refuelling editor');
    await page.evaluate(`${F('[data-fh-edit="r1"]')}.click()`);
    assert.equal(await page.evaluate(`!${F('.fh-edit')}`), true, 'tapping the row again cancels the edit');
    assert.equal(await page.evaluate(() => window.calls.filter(call => /^refuel_(save|create|remove)$/.test(call.op)).length), 0, 'cancel writes nothing');
    /* edit and save */
    await page.evaluate(`${F('[data-fh-edit="r1"]')}.click()`);
    await page.evaluate(`(() => { const i = ${F('.fh-edit [data-fp=total]')}; i.value = '45'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const lists0 = await page.evaluate(() => window.calls.filter(call => call.op === 'refuel_list').length);
    await page.evaluate(`(() => { const b = ${F('.fh-edit [data-fp=save]')}; b.click(); b.click(); })()`);
    await page.waitForFunction(`/45/.test(${S('.en-fu [data-en-fuel]')}?.textContent || '')`);
    const fuelWrites = await page.evaluate(() => window.calls.filter(call => /^refuel_(save|create|remove)$/.test(call.op)).map(call => [call.op, call.data]));
    assert.deepEqual(fuelWrites, [['refuel_save', { id: 'r1', revision: 1, changes: { total: 45 } }]], 'one refuel_save with only the changed total (no duplicate write)');
    assert.equal(await page.evaluate(() => window.calls.filter(call => call.op === 'refuel_list').length) - lists0, 1, 'one refuel_list read refreshes the period');
    assert.match(await page.evaluate(`${F('[data-fh-status]')}.textContent`), /Refuelling saved/, 'the editor confirms the save');
    assert.match(await page.evaluate(`${F('[data-refuel="r1"]')}.textContent`), /45/, 'the record shows the new cost');
    assert.equal(await page.evaluate(`${C}.energy.tab`), 'fuel', 'the Fuel tab stays selected');
    assert.equal(await page.evaluate(`${S('[data-eact="period"][aria-pressed="true"]')}.dataset.value`), await page.evaluate(`${C}.period`), 'the period is kept');
    { const sc = await page.evaluate(`[${S('.sh-body')}.scrollTop, ${S('.sh-body')}.scrollHeight, ${S('.sh-body')}.clientHeight]`); assert(sc[0] === scroll0 || (sc[0] > 0 && sc[1] - sc[2] < scroll0 + 40), 'the scroll position is kept (the week view can only clamp it when the closing editor leaves less to scroll) ' + JSON.stringify([scroll0, sc])); }
    const expensesAfter = await read('.kpi[data-k=expenses]');
    assert.notEqual(expensesAfter, expensesBefore, 'Total expenses follows the saved cost'); assert.match(expensesAfter, /45/, 'the fuel part of Total expenses is the saved cost');
    /* add a manual refuelling with the same component */
    await page.evaluate(`${F('[data-fh="add"]')}.click()`);
    await page.evaluate(`(() => { for (const [k, v] of [['litres', '20'], ['total', '32']]) { const i = ${F('.fh-new')}.querySelector('[data-fp=' + k + ']'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
    await page.evaluate(`${F('.fh-new [data-fp=save]')}.click()`);
    await page.waitForFunction(`!!${S('.en-fuel-host')}.shadowRoot.querySelector('[data-fh-edit="r2"]')`);
    assert.equal(await page.evaluate(() => window.calls.filter(call => call.op === 'refuel_create').length), 1, 'one refuel_create');
    assert.equal(await page.evaluate(() => window.serviceCalls.length - window.__fuelServices), 0, 'no vehicle command');
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200); await picture(page, 'screenshots/cc-closure-fuel-390.png', {});
    await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(200); await picture(page, 'screenshots/cc-closure-fuel-1280.png', {});
    await dismiss();
    await page.evaluate(() => { for (const k of ['refuel_list', 'refuel_save', 'refuel_create']) delete window.pageMocks[k]; });

    /* 12. No mandatory Classic navigation from Alert Center, schedules and sessions. */
    await page.evaluate(`${C}.open('schedules')`); await page.waitForFunction(`!!${S('[data-act="open:comfort"]')}`);
    assert.equal(await page.evaluate(`!${S('[data-act^="canonical:"]')}`), true, 'the schedules sheet links Comfort defaults, not the Classic page');
    await dismiss();
  }

  /* Classic retirement: no Classic panel button anywhere; Settings keeps only Add to dashboard and the support link. */
  assert.equal(await page.evaluate(`!(${root()}).querySelector('[data-act="legacy"], .st-classic')`), true, 'no Classic panel button in the primary navigation');
  await click('[data-act="view:settings"]');
  assert.equal(await page.evaluate(`!(${root()}).querySelector('[data-act="legacy"], .st-classic')`), true, 'no Classic panel entry in Settings');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.st-foot [data-act="add-dashboard"]')`), true, 'Add to dashboard is in Settings');
  /* An estimated cost carries the ≈ mark on session rows and totals, as on the Classic Costs page; a measured one does not. */
  const marked = await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    return [true, false].map(estimated => { const row = { s: Date.now(), kwh: 5, pricing: { energy: 5, cost: 3.21, cost_estimated: estimated } }; const period = { sessions: 1, paid_sessions: 1, cost: 3.21, cost_estimated: estimated };
      return [center.sessionRow(row).includes('≈ '), center.costValue(period).startsWith('≈ '), center.costHero(period).value.startsWith('≈ '), center.costValue({ ...period, unpriced: 1 }).startsWith('≥ ≈ ')]; }); });
  assert.deepEqual(marked, [[true, true, true, true], [false, false, false, false]], 'estimated costs are marked, measured ones are not');
  /* The same mark in the Control Center's chart tooltips, drawn from the backend's own per-day flags. */
  const tooltips = await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const saved = { ...center.data }, day = center.dayKey(Date.now()), range = { start: day - 3 * 86400000, end: day };
    const out = [true, false].map(estimated => {
      center.data.charging = { chart_rows: [{ s: day, split: { paid: 5, free: 0, unpriced: 0 }, pricing: { cost: 3.21, cost_estimated: estimated } }] };
      center.data.fuel = { rows: [] };
      center.data.expenses = { days: [{ s: day, elec: 3.21, fuel: 10, n_elec: 1, n_fuel: 1, unknown_elec: 0, unknown_fuel: 0, estimated_elec: estimated }], electricity: { cost: 3.21, sessions: 1, currency: 'EUR' }, fuel: null, total: { amount: 13.21, unknown: 0 } };
      const read = html => { const box = document.createElement('div'); box.innerHTML = html; return [...box.querySelectorAll('.c-bar')].map(n => n.dataset.tip).filter(t => /\d\.\d/.test(t)).join(' | ') + ' # ' + [...box.querySelectorAll('.c-peak')].map(n => n.textContent).join(' | '); };
      return [center.chargeChart(center.data.charging, range), center.costChart('charging', range), center.costChart('fuel', range), center.combinedChart(range)].map(read);
    });
    Object.assign(center.data, saved); center.paint(); return out; });
  const [estimatedTips, exactTips] = tooltips;
  assert.ok(/≈ \D*3\.21/.test(estimatedTips[0]) && /≈ \D*3\.21/.test(estimatedTips[1]), 'charging tooltips mark the estimate: ' + estimatedTips.join(' / '));
  assert.ok(!estimatedTips[2].includes('≈'), 'a fuel receipt is exact: ' + estimatedTips[2]);
  assert.ok(/≈ \D*3\.21/.test(estimatedTips[3]) && !/≈ \D*10\.00/.test(estimatedTips[3]) && /# ≈ \D*13\.21/.test(estimatedTips[3]), 'combined: electricity and total marked, fuel not: ' + estimatedTips[3]);
  assert.ok(!exactTips.join('').includes('≈'), 'measured costs are never marked: ' + exactTips.join(' / '));
  /* Custom date ranges in the Control Center: Energy Insights and Battery & Petrol History each save their own choice,
     both read one window from the canonical resolver, and a preset in one workspace never changes the other. */
  const ranges = await page.evaluate(async () => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const wait = async (test, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms && !test()) await new Promise(r => setTimeout(r, 60)); return test(); };
    await wait(() => !!center.DR());
    const DR = center.DR(); if (!DR) return { missing: true };
    const key = center.vehicleKey(), insights = { from: '2026-01-05', to: '2026-01-20' }, history = { from: '2026-02-01', to: '2026-02-10' };
    const w1 = await DR.resolve(center.hass, insights.from, insights.to), w2 = await DR.resolve(center.hass, history.from, history.to);
    center.custom = { from: w1.from, to: w1.to, start: w1.start * 1000, end: w1.end * 1000, days: w1.days, label: center.rangeText(w1.from, w1.to) };
    const range = center.periodRange();
    const block = center.rangeBlock();
    center.openRangeEditor('insights'); const editing = center.rangeBlock(); center.drOpen = false; center.drEditor = null;
    await center.saveRangePreference('insights', { mode: 'custom', from: insights.from, to: insights.to });
    center.custom = { from: w2.from, to: w2.to, start: w2.start * 1000, end: w2.end * 1000, days: w2.days, label: center.rangeText(w2.from, w2.to) };
    await center.saveRangePreference('history', { mode: 'custom', from: history.from, to: history.to });
    const saved = structuredClone(window.userData.deepal_period.byVehicle[key]);
    await center.saveRangePreference('insights', { mode: 'month' });
    const afterPreset = structuredClone(window.userData.deepal_period.byVehicle[key]);
    await center.saveRangePreference('insights', { mode: 'custom', from: insights.from, to: insights.to });
    center.custom = null; center.period = 'd30';
    const restoredInsights = await center.restorePreference('insights'); const gotInsights = center.custom && [center.custom.from, center.custom.to];
    center.custom = null; center.period = 'd30';
    await center.restorePreference('history'); const gotHistory = center.custom && [center.custom.from, center.custom.to];
    /* leave every later check on the default period */
    center.custom = null; center.period = 'd30'; center.periodOffset = 0; center.drOpen = false; center.drEditor = null; center.paint();
    return { key, range: { start: range.start_time, end: range.end_time, custom: range.custom, days: range.days }, block, editing, saved, afterPreset, restoredInsights, gotInsights, gotHistory };
  });
  assert.ok(!ranges.missing, 'the Control Center loads the shared calendar');
  assert.equal(ranges.range.start, '2026-01-05T00:00:00.000Z', 'Insights reads from the From day');
  assert.equal(ranges.range.end, '2026-01-21T00:00:00.000Z', 'and stops at the day after To (inclusive calendar days)');
  assert.ok(ranges.range.custom && ranges.range.days === 16, 'the resolved day count is the calendar length ' + JSON.stringify(ranges.range));
  assert.ok(/dr-row/.test(ranges.block) && /data-dr-host/.test(ranges.editing), 'the applied row and the shared editor are the same everywhere');
  assert.deepEqual(ranges.saved.insights, { mode: 'custom', from: '2026-01-05', to: '2026-01-20' }, 'Insights saves its own range per user, vehicle and workspace');
  assert.deepEqual(ranges.saved.history, { mode: 'custom', from: '2026-02-01', to: '2026-02-10' }, 'Battery & Petrol History saves a different one');
  assert.deepEqual(ranges.afterPreset.insights, { mode: 'month' }, 'a preset is saved for the workspace it was chosen in');
  assert.deepEqual(ranges.afterPreset.history, ranges.saved.history, 'and leaves the other workspace alone');
  assert.ok(ranges.restoredInsights && ranges.gotInsights?.join() === '2026-01-05,2026-01-20', 'Insights restores its last valid range ' + JSON.stringify(ranges.gotInsights));
  assert.ok(ranges.gotHistory?.join() === '2026-02-01,2026-02-10', 'History restores its own, not the other workspace\'s ' + JSON.stringify(ranges.gotHistory));
  /* The same calendar, checked where it can lose data: a preset must give the last custom dates back, a long range must be
     bucketed (the axis was cut at 40 days), a late saved choice must not overwrite a newer one, and two saves must not
     lose each other. */
  const calendar = await page.evaluate(async () => {
    const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    const DR = center.DR(), wait = async (test, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms && !test()) await new Promise(r => setTimeout(r, 40)); return test(); };
    const view0 = center.view, out = {};
    /* 1. A preset keeps the workspace's last custom dates and Custom opens them again in the real editor. */
    center.choiceSeq++;
    center.custom = null; center.drOpen = false; center.period = 'week';
    center.lastCustom.insights = { from: '2026-01-05', to: '2026-01-20' };
    await center.saveRangePreference('insights', center.rangeChoice('insights', { mode: 'week' }));
    out.presetSaved = structuredClone(window.userData.deepal_period.byVehicle[center.vehicleKey()].insights);
    center.view = 'overview'; center.openRangeEditor('insights'); center.paint();
    await wait(() => !!center.shadowRoot.querySelector('.en-dr .dr-editor'));
    const editor = center.shadowRoot.querySelector('.en-dr .dr-editor');
    out.prefill = editor ? [editor.querySelector('[data-from]').value, editor.querySelector('[data-to]').value] : null;
    center.closeRangeEditor(); center.custom = null; center.period = 'week'; center.paint();
    /* 2. The chart axis follows the length of the period (day / week / month), never a fixed 40 days. */
    const DAY = 86400000, end = center.dayKey(Date.now());
    const binsOf = n => { const ax = center.periodBins({ start: end - (n - 1) * DAY, end }); return { unit: ax.unit, n: ax.starts.length }; };
    out.bins = [30, 90, 180, 366].map(binsOf);
    /* 3. Bucketing keeps every total, count and unknown flag of the daily model. */
    const days = Array.from({ length: 90 }, (_, i) => ({ s: end - (89 - i) * DAY, elec: (i % 3) * 1.5, fuel: i % 5, estimated: i % 7 === 0, unknownElec: i % 11 === 0 ? 1 : 0, unknownFuel: 0, unknown: i % 11 === 0 ? 1 : 0, nElec: i % 2, nFuel: i % 3, n: (i % 2) + (i % 3) }));
    const folded = center.bucketDays(days, center.periodBins({ start: end - 89 * DAY, end }));
    const sum = (rows, key) => rows.reduce((n, row) => n + (row[key] || 0), 0), pick = rows => ({ elec: sum(rows, 'elec'), fuel: sum(rows, 'fuel'), n: sum(rows, 'n'), unknown: sum(rows, 'unknown') });
    out.sums = { before: pick(days), after: pick(folded) };
    /* 4. a 90-day chart is drawn in weeks, all inside the window (the old axis stopped at 40 days) */
    const w = await DR.resolve(center.hass, DR.iso(new Date(end - 89 * DAY)), DR.iso(new Date(end)));
    center.custom = { from: w.from, to: w.to, start: w.start * 1000, end: w.end * 1000, days: w.days, label: center.rangeText(w.from, w.to) };
    const range = center.periodRange(), box = document.createElement('div');
    box.innerHTML = center.chargeChart(center.data.charging, range);
    const bars = [...box.querySelectorAll('[data-day]')].map(row => Number(row.dataset.day));
    /* one mark per bucket that holds a charge, each on a weekly bucket start inside the window (the axis used to stop at day 40) */
    out.chart = { bars: bars.length, inside: bars.every(day => day >= range.start && day <= range.end), weekly: bars.every(day => (day - center.periodBins(range).starts[0]) % (7 * DAY) === 0), day: range.days };
    /* 7. one row, one shape: the applied range's pencil and the period arrows are the same small square, icon centred */
    const shape = n => { const b = n.getBoundingClientRect(), s = getComputedStyle(n); return [Math.round(b.width), Math.round(b.height), s.borderRadius, s.padding]; };
    center.drOpen = false; center.period = 'custom'; center.paint();
    const pencil = center.shadowRoot.querySelector('.w-energy .en-dr .dr-row button');
    out.rowShape = pencil && shape(pencil);
    const pIcon = pencil && pencil.querySelector('svg'), pIconBox = pIcon && pIcon.getBoundingClientRect(), pBox = pencil && pencil.getBoundingClientRect();
    out.pencilIcon = pIconBox ? [Math.round(pIconBox.width), Math.round(pIconBox.left + pIconBox.width / 2 - (pBox.left + pBox.width / 2)), Math.round(pIconBox.top + pIconBox.height / 2 - (pBox.top + pBox.height / 2))] : null;
    center.custom = null; center.period = 'd30'; center.paint();
    /* the shared period line, rendered on its own: both arrows and the calendar are one round button */
    const probe = document.createElement('div'); probe.className = 'dk';
    probe.innerHTML = center.UI.kit.period({ title: 'x', prev: {}, next: {}, calendar: {} });
    center.shadowRoot.append(probe); out.arrowShapes = [...probe.querySelectorAll('button')].map(shape); probe.remove();
    /* 5. a saved choice that arrives after the user picked a period does not overwrite it */
    const bag = window.userData.deepal_period.byVehicle[center.vehicleKey()], kept = structuredClone(bag.insights);
    bag.insights = { mode: 'custom', from: '2026-01-05', to: '2026-01-20' };
    const realLoad = DR.load; let release = null; const gate = new Promise(r => { release = r; });
    DR.load = async (...args) => { await gate; return realLoad.apply(DR, args); };
    const pending = center.restorePreference('insights');
    center.choiceSeq++; center.period = 'week'; center.custom = null;
    release();
    out.late = { changed: await pending, period: center.period, custom: center.custom };
    DR.load = realLoad; bag.insights = kept;
    /* 6. four saves at once (two users, two vehicles, two workspaces) all survive: none is written over by a stale read */
    const bagA = {}, bagB = {};
    const userWith = store => { const hass = Object.create(center.hass); hass.callWS = async message => {
      if (message.type === 'frontend/get_user_data') { await new Promise(r => setTimeout(r, 30)); return { value: store[message.key] }; }
      if (message.type === 'frontend/set_user_data') { store[message.key] = structuredClone(message.value); return {}; }
      return center.hass.callWS(message);
    }; return hass; };
    await Promise.all([
      DR.save(userWith(bagA), 'car1', 'insights', { mode: 'custom', from: '2026-01-05', to: '2026-01-20' }),
      DR.save(userWith(bagA), 'car1', 'history', { mode: 'month' }),
      DR.save(userWith(bagA), 'car2', 'insights', { mode: 'week' }),
      DR.save(userWith(bagB), 'car1', 'insights', { mode: 'd30' }),
    ]);
    out.isolation = { a1: bagA[DR.KEY].byVehicle.car1, a2: bagA[DR.KEY].byVehicle.car2, b1: bagB[DR.KEY].byVehicle.car1 };
    center.custom = null; center.period = 'd30'; center.periodOffset = 0; center.view = view0; center.paint();
    return out;
  });
  assert.deepEqual(calendar.presetSaved, { mode: 'week', last: { from: '2026-01-05', to: '2026-01-20' } }, 'a preset keeps the last custom dates of its workspace ' + JSON.stringify(calendar.presetSaved));
  assert.deepEqual(calendar.prefill, ['2026-01-05', '2026-01-20'], 'Custom opens those dates again ' + JSON.stringify(calendar.prefill));
  assert.deepEqual(calendar.bins.map(bin => bin.unit), ['day', 'week', 'month', 'month'], 'the axis follows the length of the period ' + JSON.stringify(calendar.bins));
  assert.ok(calendar.bins[0].n === 30 && calendar.bins[1].n >= 13 && calendar.bins[1].n <= 14, 'days up to 45, weeks up to 120 ' + JSON.stringify(calendar.bins));
  assert.ok(calendar.bins[2].n >= 6 && calendar.bins[2].n <= 7 && calendar.bins[3].n >= 12 && calendar.bins[3].n <= 13, 'months beyond ' + JSON.stringify(calendar.bins));
  assert.deepEqual(calendar.sums.after, calendar.sums.before, 'bucketing keeps every amount, count and unknown flag ' + JSON.stringify(calendar.sums));
  assert.ok(calendar.chart.day === 90 && calendar.chart.bars >= 1 && calendar.chart.inside && calendar.chart.weekly, 'a 90-day chart is drawn in weekly buckets inside its window ' + JSON.stringify(calendar.chart));
  assert.deepEqual(calendar.rowShape, [34, 34, '9px', '0px'], 'the applied range row uses the shared small square ' + JSON.stringify(calendar.rowShape));
  assert.deepEqual(calendar.pencilIcon, [18, 0, 0], 'the pencil icon is 18 px and centred in its button ' + JSON.stringify(calendar.pencilIcon));
  assert.deepEqual(calendar.arrowShapes, [[44, 44, '50%', '0px'], [44, 44, '50%', '0px'], [44, 44, '50%', '0px']], 'both period arrows and the calendar are the same round button ' + JSON.stringify(calendar.arrowShapes));
  assert.deepEqual(calendar.late, { changed: false, period: 'week', custom: null }, 'a late saved choice is dropped ' + JSON.stringify(calendar.late));
  assert.deepEqual(calendar.isolation.a1, { insights: { mode: 'custom', from: '2026-01-05', to: '2026-01-20' }, history: { mode: 'month' } }, 'both workspaces of one user are kept ' + JSON.stringify(calendar.isolation.a1));
  assert.deepEqual(calendar.isolation.a2, { insights: { mode: 'week' } }, 'another vehicle has its own choices ' + JSON.stringify(calendar.isolation.a2));
  assert.deepEqual(calendar.isolation.b1, { insights: { mode: 'd30' } }, 'another user never sees or changes them ' + JSON.stringify(calendar.isolation.b1));
  /* All Sessions: the same calendar through its own workspace (the panel's own attachHistoryEditor, the same code the
     sheet mounts): Apply, a preset, the last dates back, Cancel and the restore when the workspace opens again. */
  await require('./date_range_pick.cjs').install(page);
  const sessions = await page.evaluate(async () => {
    const panel = document.querySelector('deepal-companion-panel'), DR = panel && window.__DEEPAL_COMPANION_DATE_RANGE;
    const wait = async (test, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms && !test()) await new Promise(r => setTimeout(r, 60)); return test(); };
    const out = {}, stage = document.createElement('div');
    stage.className = 'box';
    stage.innerHTML = '<div class="archive"><div class="cost-design-filters"></div></div>';
    document.body.append(stage);
    const nav = () => stage.querySelector('.cost-period');
    const pressed = () => { const node = nav(); return node ? [...node.querySelectorAll('[data-cost-period]')].map(b => b.dataset.costPeriod + '=' + b.getAttribute('aria-pressed')).join(' ') : 'none'; };
    const put = (from, to) => { const form = nav()?.querySelector('.dr-editor'); pickRange(form, from, to); return !form.querySelector('[data-apply]').disabled; };
    const day = n => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - n)).toISOString().slice(0, 10); };
    const from = day(3), to = day(0);
    out.days = { from, to };
    if (!DR) return { missing: true };
    delete window.userData.deepal_period;
    panel.costChartPeriod = null; panel.dashboardSummary = panel.dashboardSummary || null;
    panel.attachHistoryEditor(stage, 'sessions');
    out.ready = await wait(() => !!nav() && !!nav()?.querySelector('[data-cost-period="custom"]'));
    out.start = pressed();
    if (!out.ready) { stage.remove(); return out; }
    nav()?.querySelector('[data-cost-period="custom"]')?.click();
    out.editor = await wait(() => !!nav()?.querySelector('.dr-editor'));
    out.ready2 = put(from, to);
    nav()?.querySelector('.dr-editor [data-apply]')?.click();
    out.applied = await wait(() => !!nav()?.querySelector('.dr-row') && !nav()?.querySelector('.dr-editor'));
    out.appliedState = { pressed: pressed(), row: nav()?.querySelector('.dr-row b')?.textContent || '', days: nav()?.querySelector('.cost-days')?.textContent || '', saved: structuredClone(window.userData.deepal_period.byVehicle[panel.selected.vehicle_id].costs) };
    nav()?.querySelector('[data-cost-period="30"]')?.click();
    out.month = await wait(() => !nav()?.querySelector('.dr-row'));
    await wait(() => window.userData?.deepal_period?.byVehicle?.[panel.selected.vehicle_id]?.costs?.mode === 'month', 5000); /* the save is queued behind the applied one */
    out.monthState = { pressed: pressed(), saved: structuredClone(window.userData.deepal_period.byVehicle[panel.selected.vehicle_id].costs) };
    nav()?.querySelector('[data-cost-period="custom"]')?.click();
    await wait(() => !!nav()?.querySelector('.dr-editor'));
    out.back = [...nav()?.querySelectorAll('.dr-editor input')].map(n => n.value);
    nav()?.querySelector('.dr-editor [data-cancel]')?.click();
    out.cancel = await wait(() => !nav()?.querySelector('.dr-editor') && !nav()?.querySelector('.dr-row'));
    out.cancelState = pressed();
    /* the saved custom range comes back when the workspace is opened again */
    nav()?.querySelector('[data-cost-period="custom"]')?.click();
    await wait(() => !!nav()?.querySelector('.dr-editor'));
    put(from, to);
    nav()?.querySelector('.dr-editor [data-apply]')?.click();
    await wait(() => !!nav()?.querySelector('.dr-row'));
    stage.remove();
    const again = document.createElement('div');
    again.className = 'box'; again.innerHTML = '<div class="archive"><div class="cost-design-filters"></div></div>';
    document.body.append(again);
    panel.costChartPeriod = null;
    panel.attachHistoryEditor(again, 'sessions');
    const nav2 = () => again.querySelector('.cost-period');
    out.reopened = await wait(() => !!nav2() && !!nav2()?.querySelector('.dr-row'));
    out.reopenedState = { pressed: nav2() ? [...nav2()?.querySelectorAll('[data-cost-period]')].map(b => b.dataset.costPeriod + '=' + b.getAttribute('aria-pressed')).join(' ') : 'none', row: nav2()?.querySelector('.dr-row b')?.textContent || '' };
    /* a delayed chart read never overwrites the period chosen after it (out-of-order responses) */
    const realReq = panel.request.bind(panel), held = [];
    panel.request = (op, data, owner) => { const p = realReq(op, data, owner); return op === 'charging_dashboard' ? new Promise((resolve, reject) => { held.push({ p, resolve, reject }); }) : p; };
    nav2()?.querySelector('[data-cost-period="30"]')?.click();
    nav2()?.querySelector('[data-cost-period="7"]')?.click();
    await wait(() => held.length >= 2, 5000);
    held[1].p.then(held[1].resolve, held[1].reject);
    held[0].p.then(held[0].resolve, held[0].reject);
    await new Promise(r => setTimeout(r, 300));
    panel.request = realReq;
    out.late = { pressed: nav2() ? [...nav2()?.querySelectorAll('[data-cost-period]')].map(b => b.dataset.costPeriod + '=' + b.getAttribute('aria-pressed')).join(' ') : 'none', row: !!nav2()?.querySelector('.dr-row'), period: panel.costChartPeriod?.period };
    again.remove();
    return out;
  });
  assert.ok(!sessions.missing, 'the panel exposes the shared calendar');
  const sessionState = sessions.appliedState || {}, monthState = sessions.monthState || {}, reopenedState = sessions.reopenedState || {}, lateState = sessions.late || {};
  assert.ok(sessions.ready && /7=true/.test(sessions.start) && /30=false/.test(sessions.start), 'All Sessions opens on its saved default: ' + JSON.stringify({ start: sessions.start }));
  assert.ok(sessions.editor && sessions.ready2 && sessions.applied, 'the calendar opens, accepts two dates and applies them');
  assert.ok(/custom=true/.test(sessionState.pressed) && sessionState.row.length > 0 && /4/.test(sessionState.days), 'Apply shows the row and the day count ' + JSON.stringify(sessionState));
  assert.deepEqual(sessionState.saved, { mode: 'custom', from: sessions.days.from, to: sessions.days.to }, 'All Sessions saves its own workspace ' + JSON.stringify(sessionState.saved));
  assert.ok(/custom=false/.test(monthState.pressed) && monthState.saved?.mode === 'month' && !!monthState.saved?.last, 'a preset is saved with the last custom dates ' + JSON.stringify(monthState));
  assert.deepEqual(sessions.back, [monthState.saved?.last?.from, monthState.saved?.last?.to], 'Custom opens the last dates again ' + JSON.stringify(sessions.back));
  assert.ok(sessions.cancel && /custom=false/.test(sessions.cancelState), 'Cancel keeps the preset and changes nothing');
  assert.ok(sessions.reopened && /custom=true/.test(reopenedState.pressed) && reopenedState.row.length > 0, 'the saved custom range comes back with the workspace ' + JSON.stringify(reopenedState));
  assert.ok(lateState.period === 7 && /7=true/.test(lateState.pressed) && !lateState.row, 'a delayed chart read does not overwrite the period chosen after it ' + JSON.stringify(lateState));
  await page.evaluate(() => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); delete window.userData.deepal_period; center.custom = null; center.period = 'd30'; center.periodOffset = 0; center.paint(); });
  /* The Charging Sessions popup itself: the period navigation at 320, 375, 390, 430 and 1280 px */
  await require('./test_sessions_period_nav.cjs')(page);
  /* The Overview Preconditioning widget: its switches never move the page, and every state keeps its design */
  await group('precondition', preconditionGroup);
  /* Every Overview switch (Preconditioning and Quick alerts): one in-place update, no page movement */
  if (!PART) await runLate('moving');

  /* Round 3: every Control Center window follows the selected profile's Popup margins on a phone (None 6, Half 9, Normal 18 px). */
  {
    const keep = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 844 });
    const windowMargins = () => page.evaluate(() => {
      const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot;
      const sheet = root.querySelector('.cc-veil:not([hidden]) .cc-sheet'); if (!sheet) return null;
      const sr = sheet.getBoundingClientRect(), body = sheet.querySelector('.sh-body'), br = body.getBoundingClientRect(), bc = getComputedStyle(body);
      const foot = sheet.querySelector('.sh-foot'), fc = foot ? getComputedStyle(foot) : null;
      const head = sheet.querySelector('.sh'), hc = head ? getComputedStyle(head) : null;
      return { ppad: sheet.dataset.ppad, bodyInset: Math.round(br.left + parseFloat(bc.paddingLeft) - sr.left), footerPad: fc ? fc.paddingLeft : null, headerPad: hc ? hc.paddingLeft : null };
    });
    const openDirect = async kind => {
      await page.evaluate(async kind => { await document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').openSheet(kind); }, kind);
      await page.waitForFunction(() => { const veil = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil'); return !veil.hidden && !veil.hasAttribute('data-moving'); }, null, { timeout: 10000 });
      await page.waitForTimeout(120);
    };
    const closeDirect = async () => {
      await page.evaluate(() => { document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').closeSheet(true); });
      await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
    };
    for (const [value, inset] of [['none', 6], ['half', 9], ['normal', 18]]) {
      await page.evaluate(async value => { await document.querySelector('deepal-companion-panel').patch({ popup_padding: value }); }, value);
      await page.waitForFunction(v => window.views.mobile.popup_padding === v && !document.querySelector('deepal-companion-panel').pending, value);
      for (const kind of ['quiet', 'charge']) {
        await openDirect(kind);
        const m = await windowMargins();
        assert.equal(m.ppad, value, kind + ' follows Popup margins ' + value);
        assert.equal(m.bodyInset, inset, kind + ' content inset at ' + value);
        assert.equal(m.headerPad, '10px', kind + ' header padding stays fixed');
        if (m.footerPad !== null) assert.equal(parseFloat(m.footerPad) + 1, inset, kind + ' footer aligns with the content at ' + value);
        await closeDirect();
      }
    }
    await page.evaluate(async () => { await document.querySelector('deepal-companion-panel').patch({ popup_padding: 'none' }); });
    await page.waitForFunction(() => window.views.mobile.popup_padding === 'none' && !document.querySelector('deepal-companion-panel').pending);
    await page.setViewportSize(keep || { width: 1280, height: 900 });
  }

  /* Real-device round (BF-01..BF-21): interaction and geometry checks */
  if (!PART) for (const name of ['device', 'ios', 'visual', 'pending']) await runLate(name);
};
