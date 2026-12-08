/* Synthetic, internally consistent demonstration data for the feature showcase screenshots.
   Runs inside the browser harness (tests/test_browser.cjs), replacing its test fixtures. Nothing here is real. */
window.showcaseData = () => {
  const odometerMeta = { unit_of_measurement: 'km', device_class: 'distance', state_class: 'total_increasing' };
  const now = Date.now(), sec = now / 1000, DAY = 864e5;
  const at = (daysAgo, hour, minute = 0) => { const d = new Date(now - daysAgo * DAY); d.setHours(hour, minute, 0, 0); return d.getTime(); };
  const iso = ms => new Date(ms).toISOString().slice(0, 10);

  const home = { id: 'home', name: 'Home', price: 0.18, free: false, source: 'charger', efficiency: 90 };
  const work = { id: 'work', name: 'Work', price: null, free: true, source: 'charger', efficiency: 90 };
  const city = { id: 'public', name: 'City charger', price: 0.45, free: false, source: 'charger', efficiency: 90 };
  window.costs = { profiles: [home, work, city], sessions: {} };

  /* [days ago, start hour, minutes, kWh, place, start %, end %] */
  const charges = [
    [0, 1, 255, 14.2, home, 34, 79], [1, 9, 190, 10.6, work, 41, 74], [2, 23, 270, 15.1, home, 28, 80], [3, 18, 34, 11.8, city, 31, 68],
    [4, 0, 240, 13.4, home, 37, 80], [5, 10, 160, 9.1, work, 49, 78], [6, 23, 250, 13.9, home, 35, 80], [8, 23, 265, 14.8, home, 32, 80],
    [10, 9, 180, 10.2, work, 44, 76], [11, 1, 230, 12.7, home, 40, 80], [13, 17, 31, 10.9, city, 36, 70], [15, 23, 275, 15.4, home, 27, 80],
    [17, 0, 245, 13.6, home, 36, 80], [19, 9, 170, 9.8, work, 47, 79], [22, 23, 260, 14.3, home, 34, 80], [26, 1, 235, 12.9, home, 39, 80],
  ];
  window.pageRows = charges.map(([ago, hour, minutes, kwh, place, from, to], i) => {
    const s = Math.min(at(ago, hour), now - (minutes + 20) * 6e4), cost = place.free ? 0 : Math.round(kwh * place.price * 100) / 100, dc = false;
    return {
      id: 'c' + i, session_id: 'c' + i, s, e: s + minutes * 6e4, dc, kwh, start_level: from, end_level: to, live: false,
      pricing: { energy: kwh, cost, free: place.free, source: 'charger', estimated: false, charger_energy: kwh, battery_energy: 0, energy_mixed: false },
      split: { paid: cost ? kwh : 0, free: cost ? 0 : kwh, unpriced: 0 },
      assignment: { profile: { ...place }, energy: kwh, kwh }, from, to,
    };
  });

  for (const r of window.pageRows) window.costs.sessions[String(Math.round(r.s / 1000))] = r.assignment;

  const inRange = d => { const a = d.start_time ? Date.parse(d.start_time) : 0, b = d.end_time ? Date.parse(d.end_time) : now + DAY; return window.pageRows.filter(r => r.s >= a && r.s <= b); };
  const round = v => Math.round(v * 100) / 100, sum = (rows, f) => round(rows.reduce((n, r) => n + (f(r) || 0), 0));
  const dashboard = (d = {}) => {
    const rows = inRange(d), paid = rows.filter(r => r.pricing.cost > 0), free = rows.filter(r => r.pricing.free), days = new Map();
    for (const r of rows) {
      const day = new Date(r.s); day.setHours(0, 0, 0, 0);
      const b = days.get(+day) || { s: +day, live: false, pricing: { energy: 0, cost: 0, charger_energy: 0, battery_energy: 0, energy_mixed: false }, split: { paid: 0, free: 0, unpriced: 0 } };
      b.pricing.energy += r.kwh; b.pricing.charger_energy += r.kwh; b.pricing.cost += r.pricing.cost; b.split.paid += r.split.paid; b.split.free += r.split.free; days.set(+day, b);
    }
    const period = { sessions: rows.length, paid_sessions: paid.length, free_sessions: free.length, unpriced: 0, cost: sum(rows, r => r.pricing.cost), energy: sum(rows, r => r.kwh), paid_energy: sum(paid, r => r.kwh), free_energy: sum(free, r => r.kwh), battery_estimated: 0 };
    const all = window.pageRows; /* the top-level figures are all time, `period` is the asked range */
    return { total: all.length, priced: all.length, unpriced: 0, energy: sum(all, r => r.kwh), cost: sum(all, r => r.pricing.cost), battery_estimated: 0, period, chart_rows: [...days.values()].sort((a, b) => a.s - b.s) };
  };

  const fuelRows = [
    { id: 'f1', t: at(3, 8, 40), time: at(3, 8, 40), litres: 22.4, total: 41.2, price: 1.839, status: 'confirmed', odometer: 2590, level_from: 14, level_to: 62 },
    { id: 'f2', t: at(20, 17, 5), time: at(20, 17, 5), litres: 26.1, total: 48.5, price: 1.859, status: 'confirmed', odometer: 1920, level_from: 11, level_to: 68 },
  ];
  const refuel = (d = {}) => {
    const a = d.start_time ? Date.parse(d.start_time) : 0, b = d.end_time ? Date.parse(d.end_time) : now + DAY, rows = fuelRows.filter(r => r.t >= a && r.t <= b);
    const litres = sum(rows, r => r.litres), cost = sum(rows, r => r.total);
    return { available: true, rows, total: rows.length, currency: 'EUR', summary: { count: rows.length, litres, cost, unpriced_count: 0, average_price: litres ? round(cost / litres) : null } };
  };

  const precondition = {
    notify: { enabled: true, devices: ['notify.mobile_app_phone'], live: true, events: { start_requested: false, start_confirmed: true, stop_requested: false, stop_confirmed: true, retry: false, failure: true, unknown: true, schedule_result: true } },
    scheduling_enabled: true, default_temperature: 21, default_duration: 15,
    schedules: [
      { id: 's1', name: 'Work mornings', enabled: true, repeat: 'weekdays', days: [0, 1, 2, 3, 4], time: '07:30', mode: 'ready_by', duration: 15, temperature: 21.5 },
      { id: 's2', name: 'Saturday market', enabled: true, repeat: 'weekly', days: [5], time: '09:45', mode: 'start_at', duration: 10, temperature: 22 },
    ],
    battery: { enabled: true, min_soc: 30, block_start: true, auto_stop: true, while_charging: true, max_age: 1800 },
  };
  const next = (() => { const d = new Date(now + DAY); d.setHours(7, 15, 0, 0); return Math.round(+d / 1000); })();
  const preSnapshot = () => ({ config: structuredClone(precondition), state: { status: 'IDLE' }, climate: { on: false, target: 21, current: 18, interior: 18, report: sec - 240 }, battery: { soc: 79, blocked: null, report: sec - 240, fresh: true }, upcoming: [{ id: 's1', next_start: next, next_stop: null, last: null }], comfort_options: null, history: [], estimated_remaining: null, max_minutes: 30, now: sec, recipients: [] });
  const charger = () => ({
    config: { mode: 'live', device_id: 'charger-1', control: 'switch.wallbox', on_stops: false, power: null, energy: null, profile: 'auto', stop_option: null, start_option: null, start_button: null, status: null },
    phase: 'waiting', target: 80, soc: 79, plugged: true, charging: false, control: { entity: 'switch.wallbox', state: 'on', name: 'Wallbox' }, device: 'Wallbox', failed: null, failed_reason: null, last: null, engaged: false, now: sec, power_w: null, energy_kwh: null, target_full: false, control_guess: false, command: null, test: null,
    devices: [{ id: 'charger-1', name: 'Wallbox' }], entities: [], all_controls: [], power_sensors: [], energy_sensors: [],
  });

  const ago = minutes => Math.round(sec - minutes * 60);
  const carLog = () => ({
    ready: true, status: {}, more: false, next_before: null, active: [], since: 0, retention_days: 30, now: sec, counts: { security: 42, charging: 14, others: 6 },
    rows: [
      { time: ago(25), cat: 'security', kind: 'locked', session: 'p1', title: 'Doors locked', detail: { minutes: 3 }, sev: 'info' },
      { time: ago(26), cat: 'security', kind: 'trunk_closed', session: 'p1', title: 'Trunk closed', detail: {}, sev: 'info' },
      { time: ago(28), cat: 'security', kind: 'door_closed', session: 'p1', title: 'Front left door closed', detail: {}, sev: 'info' },
      { time: ago(310), cat: 'charging', kind: 'charging_end', session: 'c1', title: 'Charging ended', detail: { level: 79, start_level: 34, minutes: 255, kwh: 14.2 }, sev: 'info' },
      { time: ago(565), cat: 'charging', kind: 'charging_start', session: 'c1', title: 'Charging started', detail: { level: 34 }, sev: 'info' },
      { time: ago(1500), cat: 'others', kind: 'key_battery', session: 'o1', title: 'Key battery low', detail: {}, sev: 'important' },
      { time: ago(1700), cat: 'security', kind: 'locked', session: 'p2', title: 'Doors locked', detail: { minutes: 1 }, sev: 'info' },
      { time: ago(1702), cat: 'security', kind: 'door_closed', session: 'p2', title: 'Front right door closed', detail: {}, sev: 'info' },
    ],
  });

  const item = { id: 'general_service', name: 'Annual service', category: 'general', kinds: ['service'], status: 'ok', interval_km: 20000, interval_months: 24, factory_km: 20000, factory_months: 24, due_km: 20000, due_date: '2027-07-13', remaining_km: 17189, remaining_days: 218, progress: 0.4, last: null, custom: false, enabled: true };
  const maintenance = () => ({
    enabled: true, vehicle: { name: 'Deepal S05', powertrain: 'phev' }, mileage: 2811, awd: false, next_items: [item],
    summary: { status: 'ok', item: 'general_service', name: 'Annual service', due_date: '2027-07-13', due_km: 20000, remaining_days: 218, remaining_km: 17189, progress: 0.4, attention: 0, counts: { due_soon: 0, due: 0, overdue: 0, setup_required: 0 } },
    counts: { due_soon: 0, due: 0, overdue: 0, setup_required: 0 }, today: iso(now), currency: 'EUR', severe_available: false, devices: [], history: [], history_total: 0, history_offset: 0,
    config: { awd: false, driving: 'normal', initial: { mode: 'new', date: '2025-07-13', km: 0, completed: [] }, notify: { days: 30, km: 1000, soon: true, due: true, overdue: true, complete: false, devices: [] } },
    categories: [{ id: 'general', name: 'General service' }], item_names: { general_service: 'Annual service' }, items: [item],
  });

  window.pageMocks = {
    health_get: () => ({ status: 'ok', version: '2.1.0', checked: sec, counts: { ok: 21, warning: 0, error: 0, info: 0 }, checks: [['connection', 'Vehicle connection'], ['database', 'Database'], ['archive', 'Charging archive'], ['car_log', 'Car logs'], ['location', 'Location'], ['sensor_battery', 'Battery level'], ['sensor_fuel', 'Fuel level'], ['sensor_odometer', 'Odometer'], ['sensor_doors', 'Door sensors'], ['sensor_windows', 'Window sensors'], ['sensor_tyres', 'Tyre sensors'], ['sensor_cabin', 'Cabin temperature'], ['refuel', 'Fuel prices'], ['charger_limit', 'Charger limit'], ['charger_sensors', 'Charging sensors'], ['pricing', 'Charging prices'], ['plan', 'Charge schedule'], ['preconditioning', 'Climate control'], ['notifications', 'Notification devices'], ['delivery', 'Live notifications'], ['maintenance', 'Maintenance']].map(([id, title]) => ({ id, status: 'ok', title, message: 'Working normally', detail: '' })) }),
    precondition_get: preSnapshot, charger_limit_get: charger,
    plan_debug_get: () => ({ available: true, plan: { enabled: true, start: '23:00', end: '07:00' }, pending: false, plans: [{ id: 'plan-1', start: '23:00', end: '07:00', days: [0, 1, 2, 3, 4, 5, 6] }], active: [], shown: 'plan-1', switch: 'on', times: { start: '23:00', end: '07:00' }, mismatch: false, log: [], retention: 7 }),
    car_log_get: carLog, maintenance_get: maintenance, refuel_list: refuel, charging_dashboard: dashboard,
    sessions_page: (d = {}) => ({ rows: structuredClone(window.pageRows), total: window.pageRows.length, next_before: null, has_more: false, sort: d.sort || 'newest', locations: window.costs.profiles.map(p => ({ id: p.id, name: p.name })), curves_synced: 1, recorder_synced: sec }),
    sessions: (d = {}) => structuredClone(inRange(d)),
  };

  /* Battery level over the last month, following the charges above (drives lower it, charging raises it). The odometer
     moves 1.2 km for every percent used, which matches the card's 95 km at 79%. */
  const points = [];
  for (const r of [...window.pageRows].sort((a, b) => a.s - b.s)) points.push([r.s - 4 * 36e5, r.start_level + 8], [r.s, r.start_level], [r.e, r.end_level]);
  points.push([now, 79]);
  const level = t => { const i = points.findIndex(p => p[0] >= t); if (i <= 0) return points[i < 0 ? points.length - 1 : 0][1]; const [t0, v0] = points[i - 1], [t1, v1] = points[i]; return v0 + (v1 - v0) * (t - t0) / (t1 - t0 || 1); };
  const timeline = [];
  for (let t = now - 30 * DAY; t <= now; t += 36e5) timeline.push({ t, soc: level(t) });
  let km = 2811;
  for (let i = timeline.length - 1; i >= 0; i--) { timeline[i].km = km; if (i) km -= Math.max(0, timeline[i - 1].soc - timeline[i].soc) * 1.2; }
  const values = { battery_level: x => x.soc, total_odometer: x => x.km, remaining_range: x => x.soc * 1.2 };
  const series = id => values[Object.keys(values).find(key => id.endsWith(key))];
  window.pageMocks.history = (d = {}) => Object.fromEntries((d.entity_ids || []).filter(series).map(id => [id, timeline.map(x => ({ lu: x.t / 1000, s: series(id)(x).toFixed(1) }))]));
  /* While a charge is shown, its own history: steady AC current and a battery that only rises, from the start of the charge. */
  const driving = window.pageMocks.history;
  window.pageMocks.history = (d = {}) => {
    if (!window.showcaseCharging) return driving(d);
    const { since, soc } = window.showcaseCharging, minutes = Math.round((now - since) / 6e4);
    const points = value => Array.from({ length: Math.floor(minutes / 3) + 1 }, (_, i) => ({ lu: (since + i * 18e4) / 1000, s: String(value(i * 3 / minutes, i)) }));
    return Object.fromEntries((d.entity_ids || []).map(id => [id, id.endsWith('ac_charge_current') ? points(() => 16)
      : id.endsWith('battery_level') ? points(p => Math.round(soc - 27 * (1 - p))) : []]));
  };

  /* A saved AC charge: a quick ramp, a steady middle and a taper near the end. */
  window.pageMocks.session_curve = d => {
    const row = window.pageRows.find(r => r.session_id === d.session_id) || window.pageRows[0], length = row.e - row.s, steps = 60;
    const points = value => Array.from({ length: steps + 1 }, (_, i) => ({ lu: (row.s + length * i / steps) / 1000, s: String(value(i / steps, i)) }));
    const amps = p => Math.round((p < 0.04 ? 6 + p * 250 : p > 0.9 ? 16 - (p - 0.9) * 100 : 16 + (Math.round(p * 60) % 9 === 4 ? -0.4 : 0)) * 10) / 10;
    return { start: row.s, end: row.e, session_id: d.session_id, mode: 'AC', series: { ac: points(amps), dc: [], battery: points(p => Math.round(row.start_level + (row.end_level - row.start_level) * p)) } };
  };

  const statistics = m => Object.fromEntries((m.statistic_ids || []).filter(series).map(id => {
    const key = x => { const d = new Date(x.t); if (m.period !== 'hour') d.setHours(0, 0, 0, 0); if (m.period === 'month') d.setDate(1); return m.period === 'hour' ? x.t : +d; };
    const groups = new Map();
    for (const x of timeline.filter(x => x.t >= Date.parse(m.start_time))) { const k = key(x); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(series(id)(x)); }
    let before = null;
    return [id, [...groups].map(([start, list]) => { const state = list[list.length - 1], row = { start, mean: list.reduce((a, b) => a + b, 0) / list.length, min: Math.min(...list), max: Math.max(...list), state, change: state - (before ?? list[0]) }; before = state; return row; })];
  }));
  const callWS = window.testHass.callWS;
  window.testHass.callWS = async m => (m.type === 'recorder/statistics_during_period' ? statistics(m) : callWS(m));

  const states = window.testHass.states, stamp = new Date(now).toISOString();
  const put = (id, state, attributes = {}) => { states[id] = { entity_id: id, state: String(state), attributes, last_changed: stamp, last_updated: stamp }; };
  delete states['sensor.s05_license_plate'];
  if (states['sensor.s05_total_odometer']) Object.assign(states['sensor.s05_total_odometer'].attributes, odometerMeta);
  put('switch.s05_charge_schedule', 'on'); put('switch.s05_charge_schedule_to_full', 'off');
  put('time.s05_charge_schedule_start', '23:00:00'); put('time.s05_charge_schedule_end', '07:00:00');
  put('switch.wallbox', 'on', { friendly_name: 'Wallbox' });
  for (const key of ['flash_lights', 'honk_horn', 'flash_lights_and_honk']) put('button.s05_' + key, stamp);
  window.testHass.locale = { language: 'en', time_format: '24', date_format: 'DMY', number_format: 'comma_decimal' };

  const rule = (id, name, enabled) => ({ id, name, condition: 'x', message: name, enabled, devices: ['notify.mobile_app_phone'], quiet: { enabled: true, from: '22:00', to: '07:00', mode: 'silent' } });
  window.localNotifications = {
    enabled: true,
    rules: [rule('charge_done', 'Charging complete', true), rule('unlocked', 'Left unlocked', true), rule('window_open', 'Window open', true), rule('low_battery', 'Low battery', true), rule('tyre', 'Tyre pressure', false)],
    live_charging: { enabled: true, devices: ['notify.mobile_app_phone'], min_interval: 300, battery_step: 5, show_timer: true, max_age: 1800 },
    live_climate: { enabled: true, devices: ['notify.mobile_app_phone'] }, live_open: { enabled: true, devices: ['notify.mobile_app_phone'] },
    ui: { quiet: { on: true, from: '22:00', to: '07:00', mode: 'silent' } },
  };
  window.activityRows = [['Charging complete', 'Battery 79%, electric range 95 km.', 310], ['Preconditioning finished', 'Cabin is ready at 21 °C.', 1450], ['Left unlocked', 'The doors were unlocked for 5 minutes.', 2900]]
    .map(([name, message, minutes], i) => ({ id: String(i).padStart(32, '0'), time: sec - minutes * 60, rule_id: 'charge_done', name, title: 'Deepal S05 · ' + name, message, devices: ['notify.mobile_app_phone'], status: 'sent' }));
  window.unread = 2;
};
