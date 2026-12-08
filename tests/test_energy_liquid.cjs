const assert = require('assert');
/* Liquid style of the Energy tile (energy_ui: "liquid"): the isolated fixture renders the real card with a simulated charging
   progression 22 % -> 100 % and an independent fuel level of 49 %. Checks: three independent wave layers, bubbles only while
   charging, the level and the ring follow REPORTED readings only (unrelated updates change nothing), smooth level transitions,
   the fuel ring and percentage never move with the charge, correct 0 % and 100 %, a graceful settle when charging stops, the tile
   geometry never changes (no resize, no layout shift, the gauge never covers the range text), reduced motion stops the waves,
   a BEV shows no fuel ring, and a detached card keeps no animation. Mocked hass only: no command, no request. */
module.exports = async page => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const run = () => page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), wait = ms => new Promise(r => setTimeout(r, ms));
    const base = window.testHass, states = structuredClone(base.states), ops = [];
    const put = (id, v) => { states[id] = { ...(states[id] || { entity_id: id, attributes: {} }), state: String(v), last_changed: new Date().toISOString() }; };
    const hass = () => ({ ...base, states: { ...states }, callWS: async m => { ops.push(m.op || m.type); return base.callWS(m); } });
    put('sensor.s05_fuel_level', '49'); put('sensor.s05_battery_level', '22'); put('sensor.s05_ac_charge_current', '12'); put('binary_sensor.s05_charging', 'on');
    const card = window.__DEEPAL_COMPANION_UI.preview(hass(), { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05', energy_ui: 'liquid' });
    card._previewMode = 'live'; card.inert = false; card.style.width = '430px'; card.id = 'liquid-demo'; document.body.append(card); card._force(); await frame();
    const root = card.shadowRoot, tile = () => root.querySelector('.t2.batt'), lq = () => root.querySelector('.lq');
    const R = n => { const b = n.getBoundingClientRect(); return { l: Math.round(b.left * 10) / 10, t: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
    const read = () => { const q = lq(); return { card: Math.round(card.getBoundingClientRect().height * 10) / 10, on: q.dataset.on, y: Number(q.dataset.y), ev: Number(q.dataset.ev), fu: Number(q.dataset.fu), text: q.querySelector('.c > span:not(.lc):not(.gf)').textContent, fuelText: q.querySelector('.gf')?.textContent || null, label: q.querySelector('.lc')?.textContent || null, lc: (() => { const n = q.querySelector('.lc'); if (!n) return null; const b = n.getBoundingClientRect(), g = q.getBoundingClientRect(); return { size: parseFloat(getComputedStyle(n).fontSize), l: (b.left - g.left) / g.width, r: (g.right - b.right) / g.width, top: (b.top - g.top) / g.height }; })(), tile: R(tile()), lq: R(q), range: (() => { const spans = [...tile().querySelectorAll('.lg > span')].map(n => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); }); return { right: Math.max(...spans.map(b => b.right)), top: Math.min(...spans.map(b => b.top)), bottom: Math.max(...spans.map(b => b.bottom)) }; })() }; };
    const out = { steps: [] };
    out.style = tile().dataset.eui; out.waves = [...lq().querySelectorAll('.lq-w')].map(n => getComputedStyle(n).animationName + '|' + getComputedStyle(n).animationDuration);
    out.bubbles = lq().querySelectorAll('.lq-b').length;
    const above = () => ({ all: lq().querySelectorAll('.lq-b').length, above: [...lq().querySelectorAll('.lq-b')].filter(b => Number(b.getAttribute('cy')) < Number(lq().dataset.y)).length, left: [...lq().querySelectorAll('.lq-b')].filter(b => Number(b.getAttribute('cx')) < 50).length });
    out.surface = above();
    /* the filled AREA of the ring follows the percentage: sampled over the ring itself */
    const share = y => { let all = 0, full = 0; for (let px = .25; px < 100; px += .5) for (let py = .25; py < 100; py += .5) { const d = Math.hypot(px - 50, py - 50); if (d > 49 || d < 37 || py > 1100 / 12) continue; /* below the tile edge is never seen */ all++; if (py >= y) full++; } return full / all * 100; };
    out.areas = []; for (const soc of [0, 10, 25, 50, 68, 75, 90, 97, 100]) { put('sensor.s05_battery_level', String(soc)); card.hass = hass(); await frame(); out.areas.push([soc, share(Number(lq().dataset.y))]); (out.bubbleAt = out.bubbleAt || []).push([soc, lq().querySelectorAll('.lq-b').length]); }
    put('sensor.s05_battery_level', '22'); card.hass = hass(); await frame();
    out.arc = !!lq().querySelector('.lq-ev') || !!lq().querySelector('.lq-tr[stroke-dasharray]'); out.ids = [lq().querySelector('clipPath').id, lq().querySelector('[clip-path]').getAttribute('clip-path')]; out.fuelRing = !!lq().querySelector('.lq-fu'); out.running = lq().getAnimations({ subtree: true }).filter(a => a.animationName).length;
    out.bubbleAnim = getComputedStyle(lq().querySelector('.lq-b')).animationName; out.first = read();
    /* the simulated progression: each reading is one telemetry update */
    for (const soc of [22, 40, 63, 81, 100]) {
      put('sensor.s05_battery_level', String(soc)); card.hass = hass(); await frame();
      const r = read(); r.animating = lq().querySelector('.lq-lv').getAnimations().length; out.steps.push({ soc, ...r });
    }
    /* between updates nothing moves: unrelated updates leave the level and the ring where the last reading put them */
    const before = read(); for (let i = 0; i < 10; i++) { states['sensor.unrelated_' + i] = { state: String(i), attributes: {} }; card.hass = hass(); }
    await frame(); out.idle = { before, after: read() };
    /* charging stops: settle (no bubbles, calmer waves) and the label goes; 0 % is an empty reservoir */
    put('sensor.s05_battery_level', '63'); put('sensor.s05_ac_charge_current', '0'); put('binary_sensor.s05_charging', 'off'); card.hass = hass(); await frame(); await wait(2400);
    const s = read(); out.stopped = { running: lq().getAnimations({ subtree: true }).filter(a => a.animationName).length, shown: [...lq().querySelectorAll('.lq-b')].filter(b => Number(getComputedStyle(b).opacity) > 0).length, on: s.on, label: s.label, bubble: getComputedStyle(lq().querySelector('.lq-b')).animationName, scale: getComputedStyle(lq().querySelector('.lq-wv')).transform };
    put('sensor.s05_battery_level', '0'); card.hass = hass(); await frame(); out.zero = read();
    /* the fuel ring follows the REAL fuel sensor, independent of the battery; an unavailable battery shows -- and an empty liquid, never a stale or simulated level */
    put('sensor.s05_fuel_level', '31'); put('sensor.s05_battery_level', '63'); card.hass = hass(); await frame(); const fz = read(); put('sensor.s05_battery_level', 'unavailable'); put('binary_sensor.s05_charging', 'off'); card.hass = hass(); await frame(); const un = read(); out.fuelReal = { fu: fz.fu, fuelText: fz.fuelText, ev: fz.ev, unText: un.text, unOn: un.on, unFu: un.fu }; put('sensor.s05_fuel_level', '49');
    /* a BEV has no fuel ring */
    put('sensor.s05_battery_level', '55'); put('sensor.s05_fuel_level', '49');
    const bev = window.__DEEPAL_COMPANION_UI.preview(hass(), { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05', energy_ui: 'liquid', powertrain: 'ev' });
    bev._previewMode = 'live'; bev.inert = false; bev.style.width = '430px'; document.body.append(bev); bev._force(); await frame();
    out.otherId = bev.shadowRoot.querySelector('.lq clipPath').id; out.bev = { ring: !!bev.shadowRoot.querySelector('.lq .lq-fu'), gf: !!bev.shadowRoot.querySelector('.lq .gf'), liquid: !!bev.shadowRoot.querySelector('.lq') }; bev.remove();
    card.remove(); ops.length = 0; put('sensor.s05_battery_level', '71'); card.hass = hass(); card._force(); await frame(); out.detached = { anims: document.getAnimations().filter(a => a.effect?.target?.getRootNode?.() === root).length, ops: ops.length };
    return out;
  });
  const out = await run();
  assert.equal(out.style, 'liquid', 'the tile is in the liquid style');
  for (const [soc, area] of out.areas) assert.ok(Math.abs(area - soc) < 0.6, `the filled visible ring area matches ${soc} %: ${area.toFixed(2)}`);
  assert.equal(out.arc, false, 'no progress arc: the ring itself is the reservoir'); assert.equal(out.ids[1], `url(#${out.ids[0]})`); assert.notEqual(out.otherId, out.ids[0], 'two cards use different clip ids');
  assert.equal(out.stopped.running, 0, 'nothing runs when not charging'); assert.equal(out.stopped.shown, 0, 'and no bubble shows');
  assert.deepEqual(out.surface, { all: 6, above: 6, left: 3 }, 'bubbles sit above the surface on both sides');
  assert.deepEqual(out.bubbleAt.filter(([, n]) => !n).map(([soc]) => soc), [0, 97, 100], 'no bubbles without liquid or room above it');
  assert.equal(out.waves.length, 3, 'three wave layers'); assert.equal(new Set(out.waves).size, 3, 'each wave has its own motion and speed: ' + out.waves.join(', '));
  assert.ok(out.bubbles >= 4, 'small bubbles are present'); assert.notEqual(out.bubbleAnim, 'none', 'bubbles rise while charging');
  assert.ok(out.running >= 3, 'the waves run while charging: ' + out.running);
  assert.equal(out.fuelRing, true, 'a plug-in hybrid keeps its fuel ring'); assert.ok(out.first.fuelText.endsWith('49%'), 'with the independent fuel percentage'); assert.equal(out.first.label, 'Charging', 'and the Charging label');
  /* the Charging label is readable (at least 10 px, was 7 px) and sits inside the centre, not on the ring */
  assert.ok(out.first.lc.size >= 10, 'the Charging label is at least 10 px: ' + out.first.lc.size);
  assert.ok(out.first.lc.l >= 0.2 && out.first.lc.r >= 0.2 && out.first.lc.top >= 0.2, 'the Charging label stays inside the glass circle: ' + JSON.stringify(out.first.lc));
  const ys = out.steps.map(s => s.y); for (let i = 1; i < ys.length; i++) assert.ok(ys[i] < ys[i - 1], 'the level rises with every reported reading: ' + ys.join(' > '));
  for (const step of out.steps) {
    assert.equal(step.text, step.soc + '%', 'the percentage is the reported reading ' + step.soc);
    assert.equal(step.fu, 49, 'the fuel ring does not move with the charge'); assert.ok(step.fuelText.endsWith('49%'));
    assert.deepEqual({ l: step.tile.l, w: step.tile.w, h: step.tile.h }, { l: out.first.tile.l, w: out.first.tile.w, h: out.first.tile.h }, 'the tile keeps its geometry at ' + step.soc + ' % (no resize, no layout shift) ' + JSON.stringify([out.first.tile, step.tile]));
    const bleed = (step.lq.l + step.lq.w - step.tile.l - step.tile.w) / step.lq.w; /* BF-021: edge-mounted, clipped by the card on the right only */
    assert.ok(bleed >= .01 && bleed <= .145 && step.lq.t >= step.tile.t && step.lq.t + step.lq.h > step.tile.t + step.tile.h && step.lq.t + step.lq.h <= step.tile.t + step.tile.h + 10 && step.lq.l >= step.tile.l - 0.5, 'the reservoir runs 1-14 % past the right edge and is cut a little at the bottom at ' + step.soc + ' %: ' + bleed.toFixed(3));
    assert.ok(step.range.right <= step.lq.l + 4 || step.range.bottom <= step.lq.t, 'the reservoir does not cover the range text at ' + step.soc + ' %: ' + JSON.stringify({ r: step.range, g: step.lq }));
  }
  assert.ok(out.steps.slice(1, 4).every(s => s.animating >= 1), 'the level glides between readings (a running transition on each update)');
  assert.equal(out.steps.at(-1).on, '0', 'at 100 % the charge is complete and the liquid settles'); assert.ok(out.steps.at(-1).y < 1, 'a full reservoir is completely filled (no gap at the top): ' + out.steps.at(-1).y);
  assert.deepEqual([out.idle.after.y, out.idle.after.ev, out.idle.after.text], [out.idle.before.y, out.idle.before.ev, out.idle.before.text], 'unrelated updates change neither the level nor the percentage');
  assert.deepEqual(out.stopped.on, '0'); assert.equal(out.stopped.label, null, 'no Charging label when charging stops'); assert.equal(out.stopped.bubble, 'none', 'no bubbles after charging stops'); assert.notEqual(out.stopped.scale, 'none', 'the waves settle (smaller amplitude)');
  assert.ok(out.zero.y > 99, 'an empty reservoir at 0 %: ' + out.zero.y); assert.equal(out.zero.text, '0%');
  assert.equal(out.fuelReal.fu, 31, 'the fuel ring shows the real fuel sensor'); assert.ok(out.fuelReal.fuelText.endsWith('31%'), out.fuelReal.fuelText); assert.equal(out.fuelReal.ev, 63); assert.equal(out.fuelReal.unText, '--%', 'an unavailable battery shows no percentage'); assert.equal(out.fuelReal.unOn, '0', 'no animation without a confirmed charge'); assert.equal(out.fuelReal.unFu, 31, 'the fuel stays real while the battery is unavailable');
  assert.deepEqual(out.bev, { ring: false, gf: false, liquid: true }, 'a vehicle without fuel shows no fuel ring or percentage');
  assert.ok(out.steps.every(step => step.card === out.steps[0].card), 'the card never changes height while charging (no layout shift): ' + JSON.stringify(out.steps.map(x => x.card)));
  assert.deepEqual(out.detached, { anims: 0, ops: 0 }, 'a detached card keeps no animation and sends no request');
  /* reduced motion: the waves and bubbles stop */
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const calm = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), base = window.testHass, states = structuredClone(base.states);
    for (const [id, v] of [['sensor.s05_battery_level', '40'], ['sensor.s05_ac_charge_current', '12'], ['binary_sensor.s05_charging', 'on']]) states[id] = { ...(states[id] || { entity_id: id, attributes: {} }), state: v, last_changed: new Date().toISOString() };
    const card = window.__DEEPAL_COMPANION_UI.preview({ ...base, states }, { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05', energy_ui: 'liquid' });
    card._previewMode = 'live'; card.inert = false; card.style.width = '430px'; document.body.append(card); card._force(); await frame();
    const q = card.shadowRoot.querySelector('.lq'), r = [...q.querySelectorAll('.lq-w, .lq-b:first-of-type')].slice(0, 4).map(n => getComputedStyle(n).animationName); card.remove(); return r;
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.deepEqual(calm, ['none', 'none', 'none', 'none'], 'reduced motion stops the waves and bubbles');
  /* narrow cards (320-430 px phones): the reservoir never covers the range or status text, and matches the power button from 390 px, with "Charging" inside it */
  const narrow = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), base = window.testHass, states = structuredClone(base.states), out = [];
    for (const [id, v] of [['sensor.s05_battery_level', '99'], ['sensor.s05_fuel_level', '100'], ['sensor.s05_ac_charge_current', '12'], ['binary_sensor.s05_charging', 'on']]) states[id] = { ...(states[id] || { entity_id: id, attributes: {} }), state: v };
    for (const width of [296, 320, 343, 360, 375, 390, 414, 430]) {
      const card = window.__DEEPAL_COMPANION_UI.preview({ ...base, states }, { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05', energy_ui: 'liquid' });
      card._previewMode = 'live'; card.inert = false; card.style.width = width + 'px'; document.body.append(card); card._force(); await frame();
      const tile = card.shadowRoot.querySelector('.t2.batt'), g = tile.querySelector('.lq').getBoundingClientRect(), x = g.left + g.width / 2, y = g.top + g.height / 2;
      const over = [...tile.querySelectorAll('.lg > span, .ts b')].map(n => { const range = document.createRange(); range.selectNodeContents(n); const b = range.getBoundingClientRect(); return b.width && b.bottom > tile.getBoundingClientRect().top && b.top < tile.getBoundingClientRect().bottom ? g.width * .49 - Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) : -99; });
      const knob = Math.round(card.shadowRoot.querySelector('.knob').getBoundingClientRect().width);
      out.push({ width, knob, label: !!tile.querySelector('.lq .lc')?.getClientRects().length, size: Math.round(g.width), over: Math.round(Math.max(...over) * 10) / 10, spill: (() => { const hole = g.width * .318; return Math.round(Math.max(...[...tile.querySelectorAll('.lq .c > span')].filter(n => n.getClientRects().length).map(n => { const range = document.createRange(); range.selectNodeContents(n); const b = range.getBoundingClientRect(); return Math.max(Math.abs(b.left - x), Math.abs(b.right - x)) - hole; }))); })() }); card.remove();
    }
    return out;
  });
  for (const row of narrow) assert.ok(row.over <= 1, 'the reservoir leaves the text readable: ' + JSON.stringify(narrow));
  for (const row of narrow) assert.ok(row.spill <= 0, 'the centre text stays inside the petrol ring: ' + JSON.stringify(narrow));
  assert.deepEqual(narrow.filter(row => row.width >= 390).map(row => row.size), [114, 114, 114], 'phone tiles: the power button\'s size');
  for (const row of narrow.filter(row => row.width >= 390)) assert.ok(Math.abs(row.size * .98 - row.knob) <= 1, 'the circle is as large as the power button: ' + JSON.stringify(row));
  for (const row of narrow.filter(row => row.width >= 343)) assert.ok(row.label, '"Charging" is shown inside the gauge: ' + JSON.stringify(row));
  /* BF-021: with four-digit ranges, a live charge limit and the plan clock, in every card language and at narrow to wide
     tiles, no text or control meets the circle, the percentages and the petrol ring are never clipped, and the ghost liquid is drawn */
  const edge = await page.evaluate(async () => {
    const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), base = window.testHass, states = structuredClone(base.states), out = [];
    for (const [id, v] of [['sensor.s05_battery_level', '100'], ['sensor.s05_fuel_level', '100'], ['sensor.s05_remaining_range', '1288'], ['sensor.s05_fuel_range', '1499'], ['sensor.s05_ac_charge_current', '12'], ['binary_sensor.s05_charging', 'on']]) states[id] = { ...(states[id] || { entity_id: id, attributes: {} }), state: v };
    states['sensor.s05_battery_level'] = { ...states['sensor.s05_battery_level'], state: '68' };
    for (const language of ['en', 'el', 'de', 'es', 'it']) for (const [width, kind] of [[296, 'phev'], [304, 'phev'], [320, 'phev'], [343, 'phev'], [359, 'phev'], [374, 'phev'], [414, 'phev'], [500, 'phev'], [768, 'phev'], [304, 'ev'], [430, 'ev']]) {
      const card = window.__DEEPAL_COMPANION_UI.preview({ ...base, states, language, locale: { ...base.locale, language } }, { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05', energy_ui: 'liquid', charge_target: 97, ...(kind === 'ev' ? { powertrain: 'ev' } : {}) });
      card._previewMode = 'live'; card.inert = false; card.style.width = width + 'px';
      const charging = card._charging(); charging.clCurrent = () => ({ mode: 'live', phase: 'charging', target: 97 }); charging.planHas = () => true; charging.planOn = () => false;
      document.body.append(card); card._force(); await frame(); if (language !== 'en') await new Promise(r => setTimeout(r, 150)); card._force(); await frame();
      const tile = card.shadowRoot.querySelector('.t2.batt'), t = tile.getBoundingClientRect(), g = tile.querySelector('.lq').getBoundingClientRect(), x = g.left + g.width / 2, y = g.top + g.height / 2;
      const gap = b => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)) - g.width * .49;
      const text = n => { const range = document.createRange(); range.selectNodeContents(n); const b = range.getBoundingClientRect(), roll = n.closest('.ts'); if (!roll) return b; const w = roll.getBoundingClientRect(); return { left: b.left, right: b.right, top: w.top, bottom: w.bottom, width: b.width }; };
      const left = [...tile.querySelectorAll('.tt, .ts b, .lg > span')].filter(n => n.getClientRects().length).map(n => ({ what: n.textContent, gap: Math.round(gap(text(n)) * 10) / 10, out: text(n).right > t.right }));
      const clock = card.shadowRoot.querySelector('.cpb').getBoundingClientRect(), lim = card.shadowRoot.querySelector('.t2w > .cpl').getBoundingClientRect();
      out.push({ language, width, kind, size: Math.round(g.width), tile: Math.round(t.height), pill: card.shadowRoot.querySelector('.t2w > .cpl .cpn')?.textContent === '97', limit: Math.round((Math.hypot(lim.left + lim.width / 2 - x, lim.top + lim.height / 2 - y) - g.width * .49 - lim.width / 2) * 10) / 10, marker: (() => { const ghost = tile.querySelector('.lq path.lq-gh:not(.off)'), lv = tile.querySelector('.lq'); return !!ghost && !!ghost.closest('[clip-path]') && parseFloat(ghost.closest('.lq-lm').style.transform.slice(11)) < Number(lv.dataset.y); })(),
        hidden: Math.round((g.bottom - tile.getBoundingClientRect().bottom + 1) / g.width * 1000) / 1000,
        bleed: Math.round((g.right - t.right) / g.width * 1000) / 1000, hits: left.filter(r => r.gap < 0 || r.out), clock: Math.round((Math.hypot(clock.left + clock.width / 2 - x, clock.top + clock.height / 2 - y) - g.width * .49 - clock.width / 2) * 10) / 10,
        cut: [...tile.querySelectorAll('.lq .c > span')].filter(n => n.getClientRects().length && text(n).right > t.right - 1).map(n => n.textContent), fuelRing: kind === 'ev' || g.left + g.width * .851 <= t.right,
        scroll: card.scrollWidth - card.clientWidth });
      card.remove();
    }
    return out;
  });
  for (const row of edge) {
    const where = JSON.stringify(row);
    assert.deepEqual(row.hits, [], 'no text meets the gauge: ' + where); assert.ok(row.clock >= 0, 'the plan clock is clear: ' + where); assert.ok(row.limit >= 0, 'the limit button is clear of the ring: ' + where);
    assert.deepEqual(row.cut, [], 'no percentage is clipped: ' + where); assert.ok(row.fuelRing, 'the petrol ring is whole: ' + where);
    assert.ok(row.bleed >= .01 && row.bleed <= .145, 'edge-mounted: ' + where); assert.ok(row.pill && row.marker, 'the limit button shows 97 (the pill is gone) and the ghost liquid reaches above the level, inside the ring: ' + where);
    assert.ok(Math.abs(row.hidden - 1 / 12) < .02, 'the tile edge cuts the same twelfth of the circle at every width (the level is mapped to it): ' + where);
    assert.ok(row.scroll <= 0, 'no horizontal overflow: ' + where); assert.equal(row.tile, edge.find(x => x.width === row.width).tile, 'one tile height per width, in every language: ' + where);
  }
  /* optional visual evidence (LIQUID_SHOTS=<dir>): the tile at each SOC, BEV and PHEV, charging and idle; a real Chromium render, never asserted */
  if (process.env.LIQUID_SHOTS) {
    const dir = process.env.LIQUID_SHOTS; require('fs').mkdirSync(dir, { recursive: true });
    for (const kind of ['phev', 'bev']) for (const chg of [1, 0]) for (const soc of [0, 1, 10, 22, 25, 50, 68, 75, 90, 97, 99, 100]) {
      await page.evaluate(async ([kind, chg, soc]) => {
        document.querySelectorAll('.shot').forEach(n => n.remove());
        const frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), base = window.testHass, states = structuredClone(base.states);
        for (const [id, v] of [['sensor.s05_battery_level', soc], ['sensor.s05_fuel_level', 49], ['sensor.s05_ac_charge_current', chg ? 12 : 0], ['binary_sensor.s05_charging', chg ? 'on' : 'off']]) states[id] = { ...(states[id] || { entity_id: id, attributes: {} }), state: String(v) };
        const card = window.__DEEPAL_COMPANION_UI.preview({ ...base, states }, { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05', energy_ui: 'liquid', ...(kind === 'bev' ? { powertrain: 'ev' } : {}) });
        card._previewMode = 'live'; card.inert = false; card.style.width = '430px'; card.style.zoom = 2; card.className = 'shot'; document.body.append(card); card._force(); await frame(); await new Promise(r => setTimeout(r, 700));
      }, [kind, chg, soc]);
      await (await page.evaluateHandle(() => document.querySelector('.shot').shadowRoot.querySelector('.t2.batt'))).asElement().screenshot({ path: `${dir}/liquid-${kind}-${chg ? 'charging' : 'idle'}-${soc}.png` });
    }
    await page.evaluate(() => document.querySelectorAll('.shot').forEach(n => n.remove()));
  }
  console.log('PASS: Liquid Energy tile: three waves, bubbles while charging, reported-reading levels 22 -> 100 %, static fuel ring at 49 %, stable tile geometry, settle, empty and full, BEV, reduced motion, no animation after detach.');
};
