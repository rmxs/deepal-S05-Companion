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
      phase: 'unavailable', target: 97, soc: 62, plugged: false, charging: false, control: { entity: 'switch.wallbox', state: 'unavailable', name: 'Wallbox' }, device: 'EV Charger',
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
      /* The backend's plan_set: it sends the schedule command, then the Until full switch when asked (same list the card test reads). */
      plan_set: d => { window.serviceCalls.push(['deepal', 'set_charge_schedule', { start_time: d.start_time, end_time: d.end_time, enabled: d.enabled }]); if ('until_full' in d) window.serviceCalls.push(['switch', d.until_full ? 'turn_on' : 'turn_off', { entity_id: 'switch.s05_charge_schedule_to_full' }]); return { ok: true }; },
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
  /* the mocks of this module are installed now: start the application again on them (as a profile switch does) */
  await page.evaluate(async () => { window.calls.length = 0; const panel = document.querySelector('deepal-companion-panel'); panel.render(); await panel.mount(); });
  await wait(() => !!document.querySelector('deepal-companion-panel').controlCenter);
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.kpi[data-state="ready"]').length > 0);
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.chart svg'));
  assert.equal(await page.evaluate(() => location.hash), '#control-center');

  if (process.env.IOS_ONLY) { await require('./test_ios_defects.cjs')(page); return; } /* the iPhone defect checks run alone: IOS_ONLY=1 CONTROL_CENTER_ONLY=1 */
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

  /* P4-06 Upcoming agenda: authoritative values only, every state, and each item opens its editor. */
  const agenda = () => page.evaluate(() => Object.fromEntries([...document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.ag-item')].map(node => [node.dataset.ag, { state: node.dataset.state, text: node.textContent, act: node.dataset.act, tone: node.dataset.tone || '' }])));
  let ag = await agenda();
  assert.deepEqual(Object.keys(ag), ['pre', 'plan', 'service'], 'next preconditioning run, charge plan and service deadline');
  assert.match(ag.pre.text, /Today/,  'the run is the scheduler\'s own next start');
  assert.match(ag.pre.text, /Morning/, 'with the schedule name');
  assert.match(ag.service.text, /2027/, 'the service deadline is the maintenance due date');
  assert.deepEqual([ag.pre.act, ag.plan.act, ag.service.act], ['open:schedules', 'open:plan', 'open:maintenance'], 'each item opens its editor');
  const agendaWith = patch => page.evaluate(patch => { const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.__ag = center.__ag || { data: { ...center.data }, errors: { ...center.errors } }; Object.assign(center.data, patch.data || {}); for (const key of patch.unset || []) delete center.data[key]; Object.assign(center.errors, patch.errors || {}); center.paint(); }, patch);
  await agendaWith({ data: { plan: { available: true, switch: 'on', times: { start: '22:00', end: '06:00' }, plans: [], active: [] } } });
  ag = await agenda();
  assert.match(ag.plan.text, /Daily 22:00–06:00/, 'the plan window as the car reports it, overnight included, no date computed');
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
  await click('[data-act="period:d30"]');
  await page.waitForFunction(() => /31\.5/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy .hero')?.textContent || ''));
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-act="period:d30"]').getAttribute('aria-pressed')`), 'true', 'the chosen period is the pressed segment');
  await click('[data-act="period:month"]');
  await page.waitForFunction(() => /24\.7/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-energy .hero')?.textContent || ''));
  /* BUG-01: the maintenance summary and the Next service tile come from the same snapshot. */
  assert.match(kpis, /221 days/, 'the Next service KPI uses the same maintenance snapshot (221 days)');
  assert.match(await read('.w-maint'), /Annual service/, 'the Maintenance widget names the same service');
  /* P5 WS08: the service date lives in the Upcoming agenda only; the Maintenance widget keeps distance and counts. */
  assert.equal(/2027/.test(await read('.w-maint')), false, 'the Maintenance widget does not repeat the due date');
  assert.match(await read('[data-ag="service"]'), /2027/, 'the agenda shows the configured due date');
  assert.equal(/\d{1,2}:\d{2}/.test(await read('.w-pre .nr2-main')), false, 'the Preconditioning widget does not repeat the next run time (the agenda owns it)');
  assert.equal(/Setup required/.test(await read('.w-maint')), false, 'a configured service is not reported as setup required');
  /* BUG-11 / BF-11: the target arc is the fixed charging mint (product colour), independent of the accent and of the charger being unavailable. */
  assert.match(await read('.w-charge'), /97%/, 'the gauge shows the configured target');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.w-charge .g-arc').getAttribute('stroke-dasharray')`), '97 100', 'the arc is proportional to the target');
  const arcStyle = await page.evaluate(() => { const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const arc = root.querySelector('.w-charge .g-arc'); return { stroke: getComputedStyle(arc).stroke, arcVar: getComputedStyle(arc).getPropertyValue('--cc-ac'), hostVar: getComputedStyle(root.host).getPropertyValue('--cc-ac'), dsAc: getComputedStyle(root.host).getPropertyValue('--ds-ac'), styleLen: root.querySelector('style')?.textContent.length, head: root.querySelector('style')?.textContent.slice(0, 420), display: getComputedStyle(root.host).display }; });
  assert.equal(arcStyle.stroke, 'rgb(45, 212, 170)', 'the arc uses the fixed charging mint, not the accent or a grey ring: ' + JSON.stringify(arcStyle));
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
  await page.screenshot({ path: shot('cc-alert-center.png') });
  await acClick('[data-ac-tab="rules"]');
  await acWait('rules');
  assert.ok(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ac-rule').length`) > 5, 'every rule of this car is listed');
  assert.ok(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .ac-h').length`) >= 3, 'rules are grouped by category');
  await page.screenshot({ path: shot('cc-alert-rules.png') });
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
  await page.screenshot({ path: shot('cc-alert-quiet.png') });
  assert.equal(await page.evaluate(() => window.calls.filter(call => call.op === 'notifications_test').length + window.serviceCalls.length - window.__acServices), 0, 'nothing is sent');
  await closeSheet();
  assert.equal(await page.evaluate(`!(${root()}).querySelector('.cc-sheet .ac-foot')`), true, 'closing removes the editor footer');
  await openSheet('open:live');
  await acWait('rules');
  await closeSheet();

  const writes = () => page.evaluate(() => window.calls.filter(call => /_set$|_save$|config_set|^set_/.test(call.op || '')).map(call => call.op));
  await openSheet('open:schedules');
  await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || '').includes('Morning'));
  /* P5 WS06 Climate Center: the card's quick panel (manual Start/Stop through precondition_start/stop) sits above the
     schedules, sends nothing when it opens, and is not shown inside a schedule draft; the last runs are listed. */
  const quick = `(${root()}).querySelector('.cc-sheet [data-pc-now]')`;
  await page.waitForFunction(`!!${quick}?.shadowRoot?.querySelector('.pc.q [data-cmd="precondition_start"]')`);
  assert.equal(await page.evaluate(() => window.calls.filter(call => /^precondition_(start|stop)$/.test(call.op)).length + window.serviceCalls.length), 0, 'opening the Climate Center sends no command');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.cc-sheet .cl-hist')`), true, 'recent runs are listed');
  await page.evaluate(() => { window.__quickHost = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-pc-now]'); });
  await page.screenshot({ path: shot('cc-schedules.png') });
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

  /* The charge target editor: graphical, and Cancel never writes. */
  await openSheet('open:charge');
  await wait(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .ct-gauge'));
  await page.evaluate(() => { window.calls.length = 0; const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot; const range = root.querySelector('.cc-sheet input[data-ed="target"]'); range.value = '80'; range.dispatchEvent(new Event('input', { bubbles: true })); range.dispatchEvent(new Event('change', { bubbles: true })); });
  assert.match(await read('.cc-sheet .ct-gauge'), /80%/, 'the gauge follows the draft');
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
  await click('.cc-sheet [data-eact="period"][data-value="d30"]');
  await page.waitForFunction(() => (document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .en-kpis')?.textContent || '').includes('31.5'));
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="period"][data-value="d30"]').getAttribute('aria-pressed')), 'true', 'the period control keeps the chosen value');
  /* the sorting selector is a real control too */
  await pick('.cc-sheet [data-eact="sort"]', 'oldest');
  await page.waitForFunction(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').energy?.sort === 'oldest');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet [data-eact="sort"]').value), 'oldest', 'the sorting control keeps the chosen value');
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .err')), null, 'no error banner from a working filter');
  await page.screenshot({ path: shot('cc-energy.png') });
  /* P5 WS04: weekly and monthly navigation (never into the future), and the sessions as a table. */
  const center = `(${root()}).host`;
  const dash = () => page.evaluate(() => window.calls.filter(call => call.op === 'charging_dashboard').map(call => (call.data || call).start_time));
  await click('.cc-sheet [data-eact="period"][data-value="month"]');
  await page.waitForFunction(`${center}.period === 'month' && !!(${root()}).querySelector('.cc-sheet .en-step')`);
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-eact="step"][data-value="1"]').disabled`), true, 'the current month cannot step into the future');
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
  await click('.cc-sheet [data-eact="period"][data-value="d30"]');
  await page.waitForFunction(`${center}.energy && ${center}.energy.loading === false && (${root()}).querySelectorAll('.cc-sheet .en-row').length === 2`);
  await click('.cc-sheet [data-eact="view"][data-value="table"]');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .en-table tbody tr').length`), 2, 'the table lists the same sessions');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-sheet .en-table th').length`), 6, 'with labelled columns');
  await page.screenshot({ path: shot('cc-energy-table.png') });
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
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cat').length === 9);
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.qchip').length`), 4, 'quick access shortcuts');
  /* CC-12: every category icon exists (the old protection icon was not in MDI). */
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cat[data-cat="protection"] ha-icon').getAttribute('icon')`), 'mdi:shield-check-outline', 'the protection category uses an existing icon');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.cc-body input:not([data-st-search]),.cc-body select,.cc-body textarea').length`), 0, 'Settings opens editors, it does not repeat their fields');
  assert.equal(await page.evaluate(`[...(${root()}).querySelectorAll('.cat')].map(node => node.dataset.act).filter(act => act.startsWith('legacy:')).join()`), '', 'every Settings category opens inside the Control Center (P5 WS03: Card & appearance too)');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cat[data-cat="card"]').dataset.act`), 'open:card', 'Card & appearance opens the studio');
  await page.screenshot({ path: shot('cc-desktop-settings.png'), fullPage: true });

  /* P4-04 Settings search: translated titles and descriptions, results open the canonical editors, one empty state. */
  const search = value => page.evaluate(([sel, value]) => { const input = eval(sel).querySelector('[data-st-search]'); input.focus(); input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); }, [root(), value]);
  await search('quiet');
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.st-found .cat')].map(node => node.dataset.act)`), ['open:alerts', 'open:quiet'], 'a search finds a destination that has no category of its own (and the Alert Center, which holds quiet hours)');
  await search('prices');
  assert.deepEqual(await page.evaluate(`[...(${root()}).querySelectorAll('.st-found .cat')].map(node => node.dataset.act)`), ['open:tariffs'], 'a search matches descriptions too');
  await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').paint());
  assert.equal(await page.evaluate(`(${root()}).querySelector('[data-st-search]').value`), 'prices', 'a repaint keeps the query');
  assert.equal(await page.evaluate(`(${root()}).activeElement?.dataset?.stSearch`), '', 'and keeps the focus in the field');
  await search('zzqx');
  assert.equal(await page.evaluate(`!!(${root()}).querySelector('.st-found .st-empty') && !(${root()}).querySelector('.st-found .cat')`), true, 'no match shows one empty state');
  await search('');
  assert.equal(await page.evaluate(`(${root()}).querySelectorAll('.st-found .cat').length`), 9, 'clearing the search shows every category again');

  /* P4-04 Charging profiles & tariffs: the Classic Chargers page's own editor, mounted through the same panel method. */
  await page.evaluate(() => { window.calls.length = 0; const panel = document.querySelector('deepal-companion-panel'); const orig = panel.mountChargingProfiles; window.__profileMounts = 0; panel.mountChargingProfiles = function (...args) { window.__profileMounts++; return orig.apply(this, args); }; });
  await openSheet('open:tariffs');
  await page.waitForFunction(`!!(${canon()})?.querySelector('.charging-settings .cc-editor')`);
  assert.equal(await page.evaluate(() => window.__profileMounts), 1, 'the sheet mounts the shared profiles editor');
  assert.deepEqual(await writes(), [], 'opening the tariffs editor writes nothing');
  await page.screenshot({ path: shot('cc-tariffs.png') });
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
  await page.screenshot({ path: shot('cc-data-management.png') });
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
  await page.screenshot({ path: shot('cc-card-studio.png') });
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
  assert.equal(await page.evaluate(() => { const arc = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.w-charge .g-arc'); return arc ? getComputedStyle(arc).stroke : ''; }), 'rgb(45, 212, 170)', 'BF-11: the charging gauge keeps the fixed charging mint with a blue accent');
  assert.equal(await page.evaluate(() => { const b = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-tabs [aria-pressed=true]'); return b ? getComputedStyle(b).color : ''; }), 'rgb(0, 145, 255)', 'the navigation (interactive) follows the accent');
  await page.screenshot({ path: shot('cc-accent-blue.png'), fullPage: true });
  await click('[data-act="view:settings"]');
  await page.evaluate(() => { window.testHass.themes = { darkMode: false }; const center = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'); center.panel.hass = window.testHass; center.paint(); });
  assert.equal(await accent(), '0,92,190', 'a light-theme blue accent is applied');
  await page.screenshot({ path: shot('cc-light-settings.png'), fullPage: true });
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
  /* too short a window is refused before any command */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await planInput('pl-start', '06:50');
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet [data-act="sheet:apply"]').disabled`), true, 'a plan shorter than 30 minutes cannot be saved');
  await click('.cc-sheet [data-act="sheet:cancel"]'); await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-veil').hidden);
  /* Until full: the schedule, then the to-full switch */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await click('.cc-sheet [data-ed-set="pl-full"][data-v="1"]');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 1);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '00:00', end_time: '07:00', enabled: true }], ['switch', 'turn_on', { entity_id: 'switch.s05_charge_schedule_to_full' }]], 'Until full sends the schedule and then the to-full switch');
  /* disabled */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await click('.cc-sheet [data-toggle="pl-on"]');
  await click('.cc-sheet [data-act="sheet:apply"]'); await page.waitForFunction(() => window.serviceCalls.length > 0);
  assert.deepEqual(await services(), [['deepal', 'set_charge_schedule', { start_time: '00:00', end_time: '07:00', enabled: false }]], 'switching the plan off is the same command with enabled false');
  /* a failed command keeps the editor and the draft, with the error */
  await planState('on', '00:00:00', '07:00:00', 'off'); await openPlan(); await planInput('pl-start', '02:00');
  await page.evaluate(() => { window.__svc = window.testHass.callService; window.testHass.callService = async () => { throw new Error('The car did not answer'); }; });
  await click('.cc-sheet [data-act="sheet:apply"]');
  await wait(() => /did not answer/.test(document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet')?.textContent || ''));
  assert.equal(await page.evaluate(`(${root()}).querySelector('.cc-sheet input[data-ed="pl-start"]').value`), '02:00', 'the draft survives a failed command');
  await page.evaluate(() => { window.testHass.callService = window.__svc; });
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
  /* Plan editor states (AUD-PLAN): no Until full switch on the car, a plan locked by the Deepal app, an unknown time. */
  const planUi = () => page.evaluate(() => { const r = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot, q = n => r.querySelector('.cc-sheet ' + n);
    return { fullBtn: !!q('[data-ed-set="pl-full"]'), endInput: !!q('input[data-ed="pl-end"]'), locked: !!q('.pe-lock'), startDisabled: q('input[data-ed="pl-start"]')?.disabled, apply: q('[data-act="sheet:apply"]')?.disabled, startValue: q('input[data-ed="pl-start"]')?.value }; });
  await planState('on', '00:00:00', '07:00:00', 'off'); await page.evaluate(() => { delete window.testHass.states['switch.s05_charge_schedule_to_full']; });
  await openPlan(); let ui = await planUi();
  assert.deepEqual([ui.fullBtn, ui.endInput], [false, true], 'a car without an Until full switch offers no Until full button and keeps the End time');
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
  /* the plan mismatch only compares on/off, and says so (AUD-PLAN-2) */
  const mismatchText = await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.plan; c.data.plan = { ...(keep || {}), mismatch: true, plans: [], active: [] };
    try { return { attention: c.attentionIssues().find(item => item.title === c.t('Charge plan check'))?.text, banner: (c.planMarkup() || '') }; } finally { c.data.plan = keep; } });
  assert.match(mismatchText.attention, /whether the plan is on or off/, 'the attention card names what is compared'); assert.match(mismatchText.banner, /whether the plan is on or off/, 'the read-only banner says the same');

  /* Health (AUD-HLT): zero checks is "Not checked", never Healthy; the summary follows a fresh answer; no double counting. */
  const hz = () => page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), r = c.shadowRoot, q = n => r.querySelector(n);
    return { word: q('.cc-sheet .hz-mid b')?.textContent.trim(), tone: q('.cc-sheet .hz-ring')?.dataset.tone, small: q('.cc-sheet .hz-mid small')?.textContent.trim(), rows: [...r.querySelectorAll('.cc-sheet .hz-list li')].map(li => li.dataset.status + ':' + li.querySelector('.hz-b').textContent.trim()), chip: q('[data-health]')?.dataset.tone, chipText: q('[data-health]')?.textContent.trim(), run: !!q('.cc-sheet [data-act="health:run"]') }; });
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
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 800 });
    const outside = await page.evaluate(() => { const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center'), keep = c.data.health, bad = [];
      const holder = document.createElement('div'), body = c.shadowRoot.querySelector('.cc-sheet .hz'); body.parentElement.append(holder);
      const texts = [['', '', ''], ['Needs attention', 'Problem found', '20 of 21 checks passed'], ['Aufmerksamkeit erforderlich', 'Problem gefunden', '20 von 21 Prüfungen bestanden'], ['Θέλει προσοχή', 'Βρέθηκε πρόβλημα', '20 από 21 έλεγχοι επιτυχείς'], ['Requiere atención', 'Problema detectado', '20 de 21 comprobaciones superadas'], ['Richiede attenzione', 'Problema rilevato', '20 di 21 verifiche superate']];
      for (const tone of ['ok', 'warning', 'error']) for (const [warn, error, small] of texts) {
        const checks = Array.from({ length: 21 }, (_, i) => ({ id: 'sensor_' + i, status: i ? 'ok' : tone }));
        c.data.health = { counts: { warning: tone === 'warning' ? 1 : 0, error: tone === 'error' ? 1 : 0 }, checks }; holder.innerHTML = c.healthHero();
        if (small) { const b = holder.querySelector('.hz-mid b'); if (tone !== 'ok') b.textContent = tone === 'warning' ? warn : error; holder.querySelector('.hz-mid small').textContent = small; }
        const ring = holder.querySelector('.hz-ring').getBoundingClientRect(), arc = holder.querySelector('.hz-arc'), box = holder.querySelector('svg').viewBox.baseVal;
        const inner = (arc.r.baseVal.value - parseFloat(getComputedStyle(arc).strokeWidth) / 2) * ring.width / box.width, x = ring.x + ring.width / 2, y = ring.y + ring.height / 2;
        for (const node of holder.querySelectorAll('.hz-mid>*')) { const range = document.createRange(); range.selectNodeContents(node);
          for (const r of node.tagName === 'HA-ICON' ? [node.getBoundingClientRect()] : range.getClientRects())
            if (r.width && Math.max(...[r.left, r.right].flatMap(px => [r.top, r.bottom].map(py => Math.hypot(px - x, py - y)))) > inner) bad.push(tone + ' ' + (node.textContent || node.tagName)); }
        if (!small && tone === 'warning') for (const node of holder.querySelectorAll('.hz-mid b,.hz-mid small')) if (node.getBoundingClientRect().height > parseFloat(getComputedStyle(node).lineHeight) * 1.5) bad.push('wrapped: ' + node.textContent);
      }
      c.data.health = keep; holder.remove(); return [...new Set(bad)]; });
    assert.deepEqual(outside, [], 'the Health ring text stays inside the ring at ' + width + ' px');
  }
  await page.setViewportSize(keepViewport);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .hz-mid b ha-icon')), null, 'attention has no inline sign beside the word');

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
  await page.screenshot({ path: shot('cc-mobile-overview.png'), fullPage: true });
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
  await page.screenshot({ path: shot('cc-mobile-landscape.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  /* CC-10/11: Settings always opens at its top; Overview returns to where it was. */
  await page.evaluate(async () => { document.querySelector('deepal-companion-panel').scrollTop = 1e6; await new Promise(r => setTimeout(r, 100)); });
  const overviewPos = await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop);
  await click('[data-act="view:settings"]');
  await wait(() => document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelectorAll('.cat').length === 9);
  assert.equal(await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop), 0, 'Settings opens at the top');
  await page.screenshot({ path: shot('cc-mobile-settings.png'), fullPage: true });
  await click('[data-act="view:overview"]');
  await page.waitForTimeout(200);
  assert.ok(Math.abs(await page.evaluate(() => document.querySelector('deepal-companion-panel').scrollTop) - overviewPos) <= 2, 'Overview restores its scroll position');
  await click('[data-act="view:settings"]');
  await page.screenshot({ path: shot('cc-mobile-settings.png'), fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1050 });

  /* BUG-02: the Car logs timeline (the Activity workspace) is left-aligned and never moves when an entry is opened. */
  await page.evaluate(() => document.querySelector('deepal-companion-panel').navigateMode('logs'));
  await page.waitForFunction(() => !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .canon')?.shadowRoot?.querySelector('.carlog .tl-card')).catch(async error => {
    console.error('CAR LOGS:', JSON.stringify(await page.evaluate(() => { const panel = document.querySelector('deepal-companion-panel'); return { text: panel.shadowRoot.querySelector('.carlog')?.textContent?.slice(0, 300), mode: panel.mode, message: panel.message }; })));
    throw error;
  });
  const timeline = await page.evaluate(() => {
    const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot.querySelector('.cc-sheet .canon').shadowRoot;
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
    await page.screenshot({ path: shot('cc-p6-advanced.png') });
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
    await page.screenshot({ path: shot('cc-p6-custom.png') });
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
    await page.screenshot({ path: shot('cc-p6-comfort.png') });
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
    await page.screenshot({ path: shot('cc-p6-health.png') });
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
    assert.equal(await page.evaluate(`${C}.energy.complete`), false, 'three months back is not reached in one bounded step');
    assert.equal(await page.evaluate(`!!${S('[data-incomplete]')} && !${S('.en-list .empty')}`), true, '9. the period says it is not loaded yet, never "No charges"');
    await page.screenshot({ path: shot('cc-p6-paging-incomplete.png') });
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
    assert.ok(await page.evaluate(() => window.calls.filter(call => call.op === 'charging_dashboard').length) >= 2, '11. the previous period is read for the comparison');
    await dismiss();

    /* 11. Theme: the studio's segmented control uses the Control Center accent. */
    await page.setViewportSize({ width: 600, height: 900 });
    await page.evaluate(`${C}.open('card')`);
    await page.waitForFunction(`!!${S('.canon')}?.shadowRoot?.querySelector('.studio-switch [aria-selected=true]')`);
    const accent = await page.evaluate(`(() => { const b = ${S('.canon')}.shadowRoot.querySelector('.studio-switch [aria-selected=true]'); const probe = document.createElement('i'); probe.style.color = getComputedStyle(${C}).getPropertyValue('--cc-ac'); document.body.append(probe); const want = getComputedStyle(probe).color; probe.remove(); return [getComputedStyle(b).backgroundColor, want]; })()`);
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
    await page.waitForFunction(`/45/.test(${S('.en-kpis')}?.textContent || '')`);
    const fuelWrites = await page.evaluate(() => window.calls.filter(call => /^refuel_(save|create|remove)$/.test(call.op)).map(call => [call.op, call.data]));
    assert.deepEqual(fuelWrites, [['refuel_save', { id: 'r1', revision: 1, changes: { total: 45 } }]], 'one refuel_save with only the changed total (no duplicate write)');
    assert.equal(await page.evaluate(() => window.calls.filter(call => call.op === 'refuel_list').length) - lists0, 1, 'one refuel_list read refreshes the period');
    assert.match(await page.evaluate(`${F('[data-fh-status]')}.textContent`), /Refuelling saved/, 'the editor confirms the save');
    assert.match(await page.evaluate(`${F('.fh-row[data-refuel="r1"]')}.textContent`), /45/, 'the record shows the new cost');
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
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200); await page.screenshot({ path: shot('cc-closure-fuel-390.png') });
    await page.setViewportSize({ width: 1280, height: 900 }); await page.waitForTimeout(200); await page.screenshot({ path: shot('cc-closure-fuel-1280.png') });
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
  await require('./test_classic_routes.cjs')(page);
  await require('./test_energy_width.cjs')(page);
  await require('./test_energy_reconcile.cjs')(page);

  /* Real-device round (BF-01..BF-21): interaction and geometry checks */
  await require('./test_real_device_round.cjs')(page);
  await require('./test_visual_verification.cjs')(page);
  await require('./test_final_pending_ui.cjs')(page);
};
