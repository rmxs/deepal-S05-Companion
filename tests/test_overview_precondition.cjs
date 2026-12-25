/* The Overview Preconditioning widget: the page must not move when its switches are used, and the widget shows its
   header, Next Run, schedules, battery protection and footer in every state. Every backend answer is mocked. */
const assert = require('assert');
const settled = require('./settled.cjs');
const fs = require('fs');
const path = require('path');

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const R = C + '.shadowRoot';
  const q = sel => `${R}.querySelector(${JSON.stringify(sel)})`;
  const ev = s => page.evaluate(s);
  const OUT = path.resolve(__dirname, '../screenshots/precondition');
  if (process.env.TEST_PICTURES) fs.mkdirSync(OUT, { recursive: true });
  const size = async (width, height = 900) => { await page.setViewportSize({ width, height }); await settled(page, 300); };
  const read = () => ev(`(() => {
    const c = ${C}, box = c.scroller(), w = c.shadowRoot.querySelector('.w-pre');
    if (!w) return { missing: true };
    const b = w.getBoundingClientRect();
    return { scroll: +box.scrollTop.toFixed(1), top: +b.top.toFixed(1), h: +b.height.toFixed(1),
      master: w.dataset.master || '', climate: w.dataset.climate || '',
      stat: w.querySelector('.pre-stat')?.textContent?.trim() || '', dot: w.querySelector('.pdot') ? getComputedStyle(w.querySelector('.pre-stat')).color : '',
      badge: w.querySelector('.nr2 .chip')?.textContent?.trim() || '', main: w.querySelector('.nr-time2')?.textContent?.trim() || '',
      sub: w.querySelector('.nr-sub')?.textContent?.trim() || '',
      rows: [...w.querySelectorAll('.sq')].map(r => ({ t: r.querySelector('.sq-time')?.textContent || '', on: r.dataset.on || '', exp: r.dataset.expired || '', sub: r.querySelector('small')?.textContent || '', w: +r.getBoundingClientRect().width.toFixed(1) })),
      prot: w.querySelector('.pre-prot')?.dataset.state || '', protVal: w.querySelector('.pp-val')?.textContent || '', protBar: w.querySelector('.pp-bar i')?.style.width || '',
      shield: (() => { const s = w.querySelector('.pp-ico'); if (!s) return null; const cs = getComputedStyle(s); return { tag: s.tagName.toLowerCase(), vb: s.getAttribute('viewBox'), paths: s.querySelectorAll('path').length, fill: cs.fill, stroke: cs.stroke, w: Math.round(s.getBoundingClientRect().width) }; })(),
      sqBg: (() => { const r = w.querySelector('.sq'); if (!r) return null; const cs = getComputedStyle(r); return { border: cs.borderTopWidth, radius: cs.borderTopLeftRadius, bg: cs.backgroundColor }; })(),
      footTop: (() => { const f = w.querySelector('.foot'); return f ? [getComputedStyle(f).borderTopWidth, getComputedStyle(f).paddingTop, getComputedStyle(f).flexWrap] : null; })(),
      fan: w.querySelector('.pre-fan') ? getComputedStyle(w.querySelector('.pre-fan')).animationName : '',
      note: w.querySelector('.foot .note')?.textContent?.trim() || '',
      saved: (c.data.precondition?.config?.schedules || []).map(s => s.id + ':' + s.enabled),
      overflow: w.scrollWidth - w.clientWidth };
  })()`);
  const shot = async name => {
    if (!process.env.TEST_PICTURES) return; /* pictures only on request, see picture.cjs */
    const box = await ev(`(() => { const w = ${q('.w-pre')}; if (!w) return null; w.scrollIntoView({ block: 'center' }); const b = w.getBoundingClientRect(); return { x: Math.max(0, Math.round(b.left) - 8), y: Math.max(0, Math.round(b.top) - 8), width: Math.round(Math.min(b.width, innerWidth - 8) + 16), height: Math.round(Math.min(b.height, innerHeight - 8) + 16) }; })()`);
    if (!box) return;
    await page.waitForTimeout(250);
    const clip = { x: box.x, y: Math.max(0, box.y), width: box.width, height: Math.min(box.height, 900) };
    await page.screenshot({ path: path.join(OUT, name + '.png'), clip });
  };
  const place = () => ev(`(() => { const c = ${C}, box = c.scroller(), w = c.shadowRoot.querySelector('.w-pre'); box.scrollTop = Math.max(0, w.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 240); })()`);
  const data = patch => page.evaluate(p => {
    const c = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
    if (p.config) Object.assign(window.ccState.precondition, p.config);
    const next = { ...p }; delete next.config;
    c.data.precondition = { ...window.pageMocks.precondition_get(), ...next };
    c.paint();
  }, patch);

  await ev(`${C}.closeSheet(false,false,true); ${C}.go('overview')`);
  await size(390);
  await ev(`window.ccState.precondition.scheduling_enabled = true; ${C}.data.precondition = window.pageMocks.precondition_get(); ${C}.paint();`);
  await page.waitForTimeout(300);

  /* ── 1. Master switch: the page and the widget stay where they are ── */
  await place(); await page.waitForTimeout(200);
  const before = await read();
  assert.ok(before.scroll > 0, 'the widget sits below other widgets and the page is scrolled: ' + before.scroll);
  await page.locator('.w-pre [data-toggle="sched-master"]').click();
  await page.waitForFunction(`window.ccState.precondition.scheduling_enabled === false`, null, { timeout: 5000 });
  await page.waitForTimeout(600);
  const off = await read();
  assert.equal(off.scroll, before.scroll, 'the master switch keeps the scroll position: ' + before.scroll + ' -> ' + off.scroll);
  assert.equal(off.top, before.top, 'and the widget keeps its place on the screen: ' + before.top + ' -> ' + off.top);
  assert.equal(off.master, 'off', 'the widget shows its disabled presentation');
  assert.equal(off.h, before.h, 'the widget keeps its height when the master switch turns off: ' + before.h + ' -> ' + off.h);
  assert.match(off.stat, /Stopped · Ready/, 'the header keeps the car status, not a second disabled label: ' + off.stat);
  assert.equal(off.badge, 'Idle', 'the Next Run badge stays neutral: ' + off.badge);
  assert.equal(off.main, 'Scheduling paused', 'Next Run says the scheduler is paused: ' + off.main);
  assert.equal(off.sub, '', 'and adds no long explanation: ' + off.sub);
  assert.equal(off.shield.tag, 'svg', 'the protection icon is the card shield glyph, not an icon-set lookup');
  assert.equal(off.shield?.vb, '0 0 24 24', 'the shield keeps its 24×24 grid: ' + off.shield.vb);
  assert.equal(off.shield.paths, 2, 'shield outline plus check');
  assert.equal(off.shield.fill, 'none', 'the shield is stroked, never filled: ' + off.shield.fill);
  assert.equal(off.shield.w, 18, 'the shield keeps its 18 px box: ' + off.shield.w);
  assert.deepEqual(off.saved, before.saved, 'the saved schedule states are preserved');
  assert.equal(off.fan, 'none', 'no fan animation while nothing runs');
  await shot('01-master-off-390');

  /* ── 2. Repeated toggles, then a schedule switch (the reference is the position after the screenshot moved the page) ── */
  const ref = await read();
  for (let i = 0; i < 3; i++) {
    await page.locator('.w-pre [data-toggle="sched-master"]').click();
    await page.waitForTimeout(500);
    const now = await read();
    assert.equal(now.scroll, ref.scroll, 'repeated toggle ' + i + ' keeps the scroll position: ' + now.scroll + ' vs ' + ref.scroll);
  }
  if ((await read()).master === 'off') { await page.locator('.w-pre [data-toggle="sched-master"]').click(); await page.waitForTimeout(600); }
  const on = await read();
  assert.equal(on.scroll, ref.scroll, 'the master switch back on keeps the scroll position');
  assert.equal(on.master, 'on');
  await page.locator('.w-pre [data-toggle="sched:s1"]').click();
  await page.waitForTimeout(800);
  const sched = await read();
  assert.equal(sched.scroll, ref.scroll, 'a schedule switch keeps the scroll position: ' + sched.scroll);
  assert.deepEqual(sched.saved, ['s1:false'], 'the schedule writes its own enabled state: ' + JSON.stringify(sched.saved));
  assert.equal(sched.rows[0].on, 'false', 'the row shows the new state');
  await page.locator('.w-pre [data-toggle="sched:s1"]').click();
  await page.waitForTimeout(800);
  assert.deepEqual((await read()).saved, ['s1:true'], 'and back on');
  assert.equal((await read()).scroll, ref.scroll, 'both directions keep the scroll position');

  /* ── 3. Backend error: a message, the old state, no movement ── */
  await ev(`window.__set = window.pageMocks.precondition_set; window.pageMocks.precondition_set = () => { throw new Error('offline test'); };`);
  await page.locator('.w-pre [data-toggle="sched-master"]').click();
  await page.waitForTimeout(900);
  const failed = await read();
  assert.equal(failed.master, 'on', 'a failed save leaves the switch as it was');
  assert.equal(failed.scroll, ref.scroll, 'a failed save does not move the page');
  const toast = await ev(`${R}.querySelector('.cc-toast')?.textContent || ''`);
  assert.match(toast, /offline test/, 'the failure is reported: ' + toast);
  await ev(`window.pageMocks.precondition_set = window.__set;`);

  /* ── 4. Climate confirmed on: the fan and the dot move ── */
  await data({ climate: { on: true, target: 22 }, state: { status: 'ACTIVE' } });
  await page.waitForTimeout(300);
  const active = await read();
  assert.equal(active.climate, 'on', 'the widget knows the climate is on');
  assert.equal(active.fan, 'pre-spin', 'the fan animates only when the climate is confirmed on: ' + active.fan);
  assert.match(active.stat, /Running · Climate active/, 'the header says the climate runs: ' + active.stat);
  await shot('04-running-390');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ev(`${C}.paint();`); await page.waitForTimeout(200);
  assert.equal((await read()).fan, 'none', 'reduced motion stops the fan');
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  /* ── 5. Battery protection: the configured threshold, and the blocked state ── */
  await data({ climate: { on: false, target: 22 }, state: { status: 'IDLE' }, battery: { soc: 64, blocked: null } });
  await page.waitForTimeout(200);
  const prot = await read();
  assert.equal(prot.protVal, '45% Limit', 'the protection block shows the configured level: ' + prot.protVal);
  assert.equal(prot.protBar, '45%', 'the indicator draws the configured level: ' + prot.protBar);
  await data({ battery: { soc: 30, blocked: 'battery_low' } });
  await page.waitForTimeout(200);
  const blocked = await read();
  assert.equal(blocked.prot, 'blocked', 'a blocked start is visible in the protection block');
  assert.match(blocked.badge, /Blocked/, 'the Next Run badge says blocked');
  await shot('05-blocked-390');

  /* ── 6. No schedules, several schedules, an expired one-time schedule ── */
  await ev(`(() => { const c = ${C}; window.ccState.precondition.schedules = []; c.data.precondition = window.pageMocks.precondition_get(); c.paint(); })()`);
  await page.waitForTimeout(250);
  const none = await read();
  assert.match(none.main, /No schedules yet/, 'no schedules has its own message: ' + none.main);
  assert.equal(none.note, 'Active: 0 of 0', 'the footer counts nothing: ' + none.note);
  await shot('02-master-on-no-schedules-390');
  await ev(`(() => { const c = ${C}; const past = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
    window.ccState.precondition.schedules = [
      { id: 's1', name: 'Morning', enabled: true, repeat: 'weekdays', days: [0,1,2,3,4], time: '07:30', mode: 'ready_by', duration: 15, temperature: 21.5 },
      { id: 's2', name: 'Evening', enabled: false, repeat: 'weekdays', days: [0,1,2,3,4], time: '18:05', mode: 'start', duration: 20, temperature: 22 },
      { id: 's3', name: 'Airport', enabled: true, repeat: 'once', date: past, time: '05:00', mode: 'start', duration: 10, temperature: 20 }];
    c.data.precondition = window.pageMocks.precondition_get(); c.paint(); })()`);
  await page.waitForTimeout(300);
  const many = await read();
  assert.equal(many.rows.length, 3, 'three schedules, three rows');
  assert.deepEqual(many.rows.map(r => r.t), ['07:30', '18:05', '05:00'], 'the configured order is kept');
  assert.equal(many.rows[1].on, 'false', 'a disabled schedule is marked');
  assert.equal(many.rows[2].exp, 'true', 'an expired one-time schedule is marked');
  assert.match(many.rows[0].sub, /Ready by/, 'the row names Ready by: ' + many.rows[0].sub);
  assert.match(many.rows[1].sub, /Start/, 'the row names Start: ' + many.rows[1].sub);
  assert.match(many.note, /^Active: 2 of 3$/, 'the footer counts the enabled ones: ' + many.note);
  assert.equal(many.sqBg?.border, '1px', 'each schedule row is an internal surface: ' + many.sqBg.border);
  assert.ok(parseFloat(many.sqBg.radius) >= 10, 'the row keeps a rounded surface: ' + many.sqBg.radius);
  assert.ok(parseFloat(many.sqBg.bg.split(',').pop()) > 0, 'the row carries a surface background: ' + many.sqBg.bg);
  assert.equal(many.footTop?.[0], '1px', 'a divider sits above the footer: ' + many.footTop?.[0]);
  assert.equal(many.footTop?.[1], '12px', 'the footer keeps its 12 px padding: ' + many.footTop?.[1]);
  assert.equal(many.footTop?.[2], 'nowrap', 'the footer stays on one line in every language: ' + many.footTop?.[2]);
  await shot('06-multiple-390');

  /* ── 7. Geometry at every width, and a long localised label ── */
  await data({ battery: { soc: 64, blocked: null }, state: { status: 'IDLE' } });
  for (const width of [320, 375, 390, 430, 768, 1280]) {
    await size(width, 1000);
    await ev(`${C}.paint();`);
    await page.waitForTimeout(250);
    const geo = await ev(`(() => { const w = ${q('.w-pre')}, b = w.getBoundingClientRect(), out = [];
      for (const n of w.querySelectorAll('*')) { const r = n.getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(n).visibility === 'hidden') continue; if (r.right > b.right + 1 || r.left < b.left - 1) out.push((n.className || n.tagName).toString().slice(0, 20)); }
      const time = w.querySelector('.sq-time'), sw = w.querySelector('.ccsw .sw'), nr = w.querySelector('.nr2'), bar = w.querySelector('.pp-bar');
      return { esc: out.slice(0, 6), time: getComputedStyle(time).fontSize, sw: sw ? [Math.round(sw.getBoundingClientRect().width), Math.round(sw.getBoundingClientRect().height)] : null,
        nr: Math.round(nr.getBoundingClientRect().height), bar: Math.round(bar.getBoundingClientRect().height), wide: w.scrollWidth - w.clientWidth }; })()`);
    assert.deepEqual(geo.esc, [], 'nothing leaves the widget at ' + width + ' px');
    assert.ok(geo.wide <= 1, 'no horizontal overflow at ' + width + ' px: ' + geo.wide);
    assert.equal(geo.time, '23px', 'the schedule time keeps its size at ' + width + ' px: ' + geo.time);
    assert.deepEqual(geo.sw, [44, 24], 'the switch keeps its 44 × 24 track at ' + width + ' px');
    assert.ok(geo.nr >= 90, 'the Next Run surface keeps its height at ' + width + ' px: ' + geo.nr);
    assert.ok(geo.bar >= 4 && geo.bar <= 7, 'the protection indicator is a thin bar at ' + width + ' px: ' + geo.bar);
    if (width === 320) await shot('07-narrow-320');
    if (width === 1280) await shot('09-desktop-1280');
  }
  await size(390);
  await ev(`(() => { const c = ${C}; c.__t = c.t; c.t = key => /Schedule|Start|Ready|Next|Precondition|Protection/.test(key) ? 'Προγραμματισμός προκλιματισμού οχήματος' : c.__t(key); c.paint(); })()`);
  await page.waitForTimeout(250);
  const long = await ev(`(() => { const w = ${q('.w-pre')}, b = w.getBoundingClientRect(); const out = [];
    for (const n of w.querySelectorAll('*')) { const r = n.getBoundingClientRect(); if (!r.width || !r.height) continue; if (r.right > b.right + 1) out.push((n.className || n.tagName).toString().slice(0, 18)); }
    return { esc: out.slice(0, 6), wide: w.scrollWidth - w.clientWidth }; })()`);
  assert.deepEqual(long.esc, [], 'a long localised label never leaves the widget');
  assert.ok(long.wide <= 1, 'and never widens it: ' + long.wide);
  await ev(`(() => { const c = ${C}; c.t = c.__t; delete c.__t; c.paint(); })()`);

  /* ── 8. The light theme ── */
  const light = { '--primary-text-color': '#212121', '--secondary-text-color': '#5f6368', '--card-background-color': '#ffffff', '--primary-background-color': '#fafafa', '--divider-color': 'rgba(0,0,0,.12)', '--rgb-primary-text-color': '33,33,33' };
  await page.evaluate(([vars]) => {
    for (const [name, value] of Object.entries(vars)) document.body.style.setProperty(name, value);
    const panel = document.querySelector('deepal-companion-panel');
    window.testHass.themes = { darkMode: false }; panel.hass = { ...window.testHass };
    window.__DEEPAL_COMPANION_UI.applyPalette(panel, panel.config);
    panel.shadowRoot.querySelector('deepal-companion-control-center').paint();
  }, [light]);
  await page.waitForTimeout(400);
  const lightState = await ev(`(() => { const parse = s => { const m = String(s).match(/^rgba?\\(([^)]+)\\)/); if (!m) return [0,0,0,1]; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0],p[1],p[2],p[3] ?? 1]; };
    const lum = c => { const v = c.slice(0,3).map(x => { x /= 255; return x <= .03928 ? x/12.92 : Math.pow((x+.055)/1.055, 2.4); }); return .2126*v[0] + .7152*v[1] + .0722*v[2]; };
    const w = ${q('.w-pre')}, stat = w.querySelector('.pre-stat'), sub = w.querySelector('.nr-sub'), note = w.querySelector('.foot .note');
    const fg = parse(getComputedStyle(stat).color), bg = parse(getComputedStyle(w).backgroundColor);
    const ratio = (f, b) => [0,1,2].map(i => f[i]*f[3] + b[i]*(1-f[3])).concat(1);
    const back = ratio(bg, [255,255,255,1]), a = lum(ratio(fg, back)), b = lum(back);
    return { ratio: +((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2), stat: stat.textContent.trim(), sub: !!sub.textContent, note: note.textContent.trim() }; })()`);
  assert.ok(lightState.ratio >= 4.5, 'the status text reads on the light theme: ' + JSON.stringify(lightState));
  await shot('08-light-390');
  await page.evaluate(() => {
    for (const name of Object.keys({ '--primary-text-color': 1, '--secondary-text-color': 1, '--card-background-color': 1, '--primary-background-color': 1, '--divider-color': 1, '--rgb-primary-text-color': 1 })) document.body.style.removeProperty(name);
    const panel = document.querySelector('deepal-companion-panel');
    window.testHass.themes = { darkMode: true }; panel.hass = { ...window.testHass };
    window.__DEEPAL_COMPANION_UI.applyPalette(panel, panel.config);
    panel.shadowRoot.querySelector('deepal-companion-control-center').paint();
  });
  await page.waitForTimeout(300);

  /* ── 9. Scheduled state for the screenshot set ── */
  await ev(`(() => { const c = ${C}; c.data.precondition = window.pageMocks.precondition_get(); c.paint(); })()`);
  await page.waitForTimeout(250);
  const schedState = await read();
  assert.match(schedState.badge, /Scheduled/, 'a next run shows its badge: ' + schedState.badge);
  assert.match(schedState.stat, /Stopped · Ready/, 'the header keeps the canonical status: ' + schedState.stat);
  await shot('03-scheduled-390');
  /* Leave the mocked state exactly as the other suites expect it: one enabled weekday schedule, master on, 45 % protection. */
  await ev(`(() => { const c = ${C};
    window.ccState.precondition.scheduling_enabled = true;
    window.ccState.precondition.schedules = [{ id: 's1', name: 'Morning', enabled: true, repeat: 'weekdays', days: [0,1,2,3,4], time: '07:30', mode: 'ready_by', duration: 15, temperature: 21.5 }];
    window.ccState.precondition.battery = { enabled: true, min_soc: 45, block_start: true, auto_stop: true, while_charging: true, max_age: 1800 };
    c.data.precondition = window.pageMocks.precondition_get(); c.paint(); })()`);
  console.log('PRECONDITION_WIDGET ' + JSON.stringify({ before: before.scroll, off: off.scroll, sched: sched.scroll, failed: failed.scroll, light: lightState.ratio, rows: many.rows.length }));
};
