/* Final pending UI batch (steps 01-06 and 10): Studio profile section and switches, Quiet hours, Alert Center categories, Health
   area reports, Upcoming tiles, compact desktop row, Liquid label. Mocked data only: no command, no write to a vehicle.
   Optional screenshots: FP_SHOTS=<dir>. Run inside CONTROL_CENTER_ONLY (FP_ONLY=1 runs only this module). */
const assert = require('assert');
const settled = require('./settled.cjs');
const path = require('path');

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const R = C + '.shadowRoot';
  const ev = s => page.evaluate(s);
  const shots = process.env.FP_SHOTS;
  const tag = process.env.FP_ACCENT ? '-accent' : '';
  const shot = async name => { if (shots) await page.screenshot({ path: path.join(shots, name + tag + '.png') }); };
  const closeSheet = async () => { await ev(`(${C}).closeSheet && (${C}).closeSheet()`); await page.waitForTimeout(150); };
  await ev(`${P}.navigateMode('control-center')`);
  await page.waitForFunction(`!!${P}.controlCenter`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ev(`${C}.go('overview')`);
  await page.waitForFunction(`!!(${R}).querySelector('.w-energy')`);
  await page.waitForTimeout(600);
  await shot('overview-1440');
  const nav = require('./cc_nav.cjs');
  const THEME = {
    dark: ';background:#17191c;--card-background-color:#232528;--primary-text-color:#eee;--rgb-primary-text-color:238,238,238;--secondary-text-color:#aaa;--divider-color:#42464a;--secondary-background-color:#2c2e31',
    light: ';background:#eef0f3;--card-background-color:#fff;--primary-text-color:#1b1d20;--rgb-primary-text-color:27,29,32;--secondary-text-color:#5b6068;--divider-color:#d6d9de;--secondary-background-color:#f1f2f4',
  };
  const setTheme = name => page.evaluate(([css, dark, accent]) => { document.body.style.cssText += css; if (accent) { document.body.style.setProperty('--ds-ac', accent); document.querySelector('deepal-companion-panel').style.setProperty('--ds-ac', accent); document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').style.setProperty('--ds-ac', accent); } window.testHass.themes = { darkMode: dark }; const p = document.querySelector('deepal-companion-panel'); p.hass = { ...window.testHass }; }, [THEME[name], name === 'dark', process.env.FP_ACCENT || '']);
  const sheetShot = async (kind, name, prep) => {
    await nav.open(page, kind); if (prep) await prep(); await page.waitForTimeout(500); await shot(name); await nav.close(page);
  };
  if (shots) {
    for (const [vw, vh, tag] of [[1440, 1000, 'desktop'], [390, 844, 'mobile']]) {
      await page.setViewportSize({ width: vw, height: vh }); await settled(page, 300);
      for (const theme of tag === 'desktop' ? ['dark', 'light'] : ['dark', 'light']) {
        await setTheme(theme);
        const tg = `${tag}-${theme}`;
        await nav.go(page, 'overview'); await page.waitForTimeout(500); await shot(`overview-${tg}`);
        await sheetShot('quiet', `quiet-${tg}`);
        await sheetShot('alerts', `alerts-overview-${tg}`);
        await sheetShot('diagnostics', `health-${tg}`, async () => {
          await ev(`(${R}).querySelectorAll('details.hz-area').forEach(d => { d.open = true; })`); await page.waitForTimeout(1200); await ev(`(${R}).querySelector('.cc-sheet .sh-body').scrollTop = 99999`); await page.waitForTimeout(200);
        });
        await nav.studio(page); await page.waitForTimeout(600); await shot(`studio-${tg}`);
        await ev(`(${C}).canonRoot.querySelector('.studio-profile > summary').click()`); await page.waitForTimeout(200); await shot(`studio-profile-open-${tg}`);
        await ev(`(${C}).canonRoot.querySelector('[data-studio-view=preview]')?.click()`); await page.waitForTimeout(500); await shot(`studio-preview-${tg}`);
        await nav.close(page);
      }
    }
  }

  /* ===================== assertions ===================== */
  const q = sel => `(${R}).querySelector(${JSON.stringify(sel)})`;
  const qa = sel => `[...(${R}).querySelectorAll(${JSON.stringify(sel)})]`;
  const cq = sel => `(${C}).canonRoot.querySelector(${JSON.stringify(sel)})`;
  const writes = () => ev(`(window.calls||[]).filter(c => /_(set|save|start|stop|create|remove|test)$/.test(c.op||'')).map(c => c.op)`);
  const commands0 = await ev('(window.serviceCalls||[]).length');
  const lang0 = await ev('window.testHass.locale.language');
  const report = {};
  /* a saved recipient that exists in this mocked Home Assistant (the default fixture names a phone that does not) */
  await page.evaluate(() => { for (const rule of window.localNotifications.rules) rule.devices = ['notify.replacement_phone']; });
  await page.setViewportSize({ width: 1440, height: 1000 }); await setTheme('dark');

  /* ---- STEP 01 Card & Appearance Studio ---- */
  await nav.studio(page, { collapsed: true }); await settled(page, 400);
  assert.equal(await ev(`${cq('details.studio-profile')}.open`), false, 'the profile section starts collapsed');
  const profileName = await ev(`${cq('[data-studio=view] option:checked')}.textContent`);
  assert.ok((await ev(`${cq('.studio-profile > summary')}.textContent`)).includes(profileName), 'the collapsed header shows the active profile name: ' + profileName);
  assert.ok(await ev(`${cq('details.studio-profile')}.getBoundingClientRect().height <= 64`), 'only the header shows while collapsed');
  await ev(`${cq('.studio-profile > summary')}.click()`); await page.waitForTimeout(150);
  assert.equal(await ev(`${cq('details.studio-profile')}.open`), true, 'it expands on request');
  for (const sel of ['[data-studio=view]', '[data-studio=name]', '[data-studio-action=duplicate]', '[data-studio-action=create]', '[data-studio-action=delete]']) assert.ok(await ev(`${cq(sel)}.getClientRects().length > 0`), 'profile control present when expanded: ' + sel);
  await ev(`${cq('.studio-profile > summary')}.click()`);
  assert.equal(await ev(`${cq('details.studio-profile')}.open`), false, 'and collapses again');
  /* scrolled on a phone: the switch stays flush under the sheet header on a solid band, with every row passing beneath it */
  await page.setViewportSize({ width: 390, height: 700 }); await settled(page, 300);
  await ev(`${q('.cc-sheet .sh-body')}.scrollTop = 160`); await page.waitForTimeout(200);
  const bar = await ev(`(()=>{const body=${q('.cc-sheet .sh-body')},head=${q('.cc-sheet .sh')},root=(${C}).canonRoot,b=root.querySelector('.studio-bar'),r=b.getBoundingClientRect();return {scrolled:body.scrollTop,gap:Math.round(r.top-head.getBoundingClientRect().bottom),solid:!/^(transparent|rgba\\(.*, 0\\))$/.test(getComputedStyle(b).backgroundColor),onTop:[4,r.height/2,r.height-3].every(y=>b.contains(root.elementFromPoint(r.left+r.width/2,r.top+y)))};})()`);
  assert.ok(bar.scrolled > 0, 'the studio scrolls on a phone');
  assert.ok(Math.abs(bar.gap) <= 1 && bar.solid && bar.onTop, 'the switch band is flush, solid and above the content: ' + JSON.stringify(bar));
  /* the settings menu (section tiles) never sticks or paints over the switch, wherever it has been scrolled to */
  const menu = await ev(`(async()=>{const body=${q('.cc-sheet .sh-body')},root=(${C}).canonRoot,b=root.querySelector('.studio-bar'),tb=(${P}).settings.shadowRoot.querySelector('.tabbar'),covered=[];for(let top=0;top<=body.scrollHeight-body.clientHeight;top+=24){body.scrollTop=top;await new Promise(requestAnimationFrame);const r=b.getBoundingClientRect();if(![4,r.height/2,r.height-3].every(y=>[.1,.5,.9].every(x=>b.contains(root.elementFromPoint(r.left+r.width*x,r.top+y)))))covered.push(top);}return {position:getComputedStyle(tb).position,covered};})()`);
  assert.deepEqual(menu, { position: 'static', covered: [] }, 'the settings menu scrolls under the switch');
  await ev(`${q('.cc-sheet .sh-body')}.scrollTop = 0`);
  await page.setViewportSize({ width: 1440, height: 1000 }); await settled(page, 300);
  /* Allow taps: the premium switch, off by default, keyboard operable, with the vehicle-command warning when on */
  await ev(`${cq('[data-studio-view=preview]')}?.click()`); await page.waitForTimeout(200);
  const tap = await ev(`(()=>{const i=${cq('input[data-studio=clicks]')};const tr=i.parentElement.querySelector('i');return {role:i.getAttribute('role'),checked:i.checked,inSwitch:i.parentElement.classList.contains('pcsw'),w:Math.round(tr.getBoundingClientRect().width),h:Math.round(tr.getBoundingClientRect().height)};})()`);
  assert.deepEqual([tap.role, tap.checked, tap.inSwitch], ['switch', false, true], 'Allow taps is a switch and off by default');
  assert.ok(tap.w >= 36 && tap.h >= 18, 'the switch has the shared track size: ' + JSON.stringify(tap));
  await ev(`${cq('input[data-studio=clicks]')}.focus()`); await page.keyboard.press('Space'); await page.waitForTimeout(150);
  assert.equal(await ev(`${P}.previewClicks`), true, 'the keyboard Space turns Allow taps on');
  assert.match(await ev(`${cq('.studio-note')}.textContent`), /Taps affect your vehicle|Demo preview/, 'the vehicle-command warning is shown while taps are allowed');
  await page.keyboard.press('Space'); await page.waitForTimeout(100);
  assert.equal(await ev(`${P}.previewClicks`), false, 'Space turns it off again');
  assert.equal(await ev('(window.serviceCalls||[]).length'), commands0, 'switching Allow taps sends no vehicle command');
  /* no plain boolean checkbox is left in the Studio or in the card settings widget */
  const plain = await ev(`[...(${C}).canonRoot.querySelectorAll('input[type=checkbox]'), ...(${P}.settings?.shadowRoot?.querySelectorAll('input[type=checkbox]')||[])].filter(i => i.getAttribute('role') !== 'switch').length`);
  assert.equal(plain, 0, 'every boolean in the Studio is a switch');
  await nav.close(page);

  /* ---- STEP 02 Quiet hours ---- */
  const setTime = (key, value) => ev(`(()=>{const n=${q(`[data-ac-field=${key}]`)};n.value=${JSON.stringify(value)};n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const range = () => ev(`${q('.qh .dk-ring')}.getAttribute('aria-label').replace(/\\u00a0/g,' ')`);
  const quietRange = async (from, to, duration) => {
    const shown = await page.evaluate(([a, b]) => { const f = window.__DEEPAL_COMPANION_UI.format(window.testHass); return f.clock(a) + ' – ' + f.clock(b); }, [from, to]);
    return duration ? shown + ' (' + duration + ')' : shown;
  };
  const bars = () => ev(`(${R}).querySelectorAll('.qh .dk-s.on').length`); /* lit half hours of the day dial */
  await nav.open(page, 'quiet'); await settled(page, 250);
  const geo = await ev(`(()=>{const R=${R},t=[...R.querySelectorAll('.qh-t')].map(n=>n.getBoundingClientRect()),seg=[...R.querySelectorAll('.qh-seg button')].map(n=>n.getBoundingClientRect()),inp=[...R.querySelectorAll('.qh-t input')].map(n=>[n.scrollWidth,n.clientWidth]);return {t:t.map(b=>[b.left,b.right,b.width,b.height]),seg:seg.map(b=>b.width),inp,icons:[...R.querySelectorAll('.qh-t ha-icon')].map(n=>n.getAttribute('icon'))};})()`);
  assert.equal(geo.t.length, 2, 'two time cards'); assert.ok(Math.abs(geo.t[0][2] - geo.t[1][2]) <= 1 && Math.abs(geo.t[0][3] - geo.t[1][3]) <= 1, 'From and To cards have equal size ' + JSON.stringify(geo.t));
  assert.ok(geo.t[0][1] <= geo.t[1][0], 'the time cards do not overlap'); assert.ok(geo.inp.every(([sw, cw]) => sw <= cw + 1), 'a time value does not overflow its card ' + JSON.stringify(geo.inp));
  assert.equal(geo.seg.length, 2); assert.ok(Math.abs(geo.seg[0] - geo.seg[1]) <= 1, 'Silent and No notification are equal width ' + JSON.stringify(geo.seg));
  assert.deepEqual(geo.icons, ['mdi:weather-night', 'mdi:weather-sunny'], 'moon for From, sun for To');
  await setTime('from', '22:00'); await setTime('to', '07:00');
  assert.equal(await range(), await quietRange('22:00', '07:00', '9 hours'), 'overnight 22:00-07:00 is 9 hours in the Home Assistant time format'); assert.equal(await bars(), 18, 'the dial lights nine hours over midnight');
  assert.deepEqual(await ev(`[0, 13, 14, 43, 44, 47].map(i => (${R}).querySelectorAll('.qh .dk-s')[i].classList.contains('on'))`), [true, true, false, false, true, true], 'from 22:00 over the top to 07:00');
  await setTime('from', '09:00'); await setTime('to', '17:30'); assert.equal(await range(), await quietRange('09:00', '17:30', '8 h 30 min'), 'same-day span'); assert.equal(await bars(), 17, 'the dial lights eight and a half hours');
  await setTime('from', '06:00'); await setTime('to', '07:00'); assert.equal(await range(), await quietRange('06:00', '07:00', '1 hour'), 'singular hour');
  await setTime('from', '10:00'); await setTime('to', '10:00'); assert.equal(await range(), await quietRange('10:00', '10:00'), 'equal times: no duration'); assert.equal(await bars(), 0, 'equal times: no interval (the backend never treats equal times as quiet)');
  assert.match(await ev(`${q('.qh [data-qh-note]')}.textContent`), /never apply/, 'the equal-times case is explained');
  await setTime('from', ''); assert.equal(await range(), '—', 'an invalid time shows a dash');
  const before = (await writes()).length; await ev(`${q('[data-ac="draft-save"]')}.click()`); await page.waitForTimeout(250);
  assert.match(await ev(`${q('.qh .ed-err')}?.textContent || ''`), /Enter a time/, 'an invalid time is refused with a message'); assert.equal((await writes()).length, before, 'and nothing is saved');
  await ev(`${q('[data-ac-toggle="draft:on"]')}.click()`); await page.waitForTimeout(150);
  assert.ok(await ev(`${qa('.qh-t input').replace(/^\[\.\.\./, '[...')}.every(n => n.disabled)`), 'switched off: the times are disabled'); assert.ok(await ev(`!!${q('.qh .dk-ring[data-dim]')}`), 'switched off: the dial is dimmed');
  await ev(`${q('[data-ac-toggle="draft:on"]')}.click()`); await page.waitForTimeout(100);
  await setTime('from', '23:15'); await setTime('to', '06:45'); await ev(`${q('[data-ac-set=mode][data-v=skip]')}.click()`); await page.waitForTimeout(100);
  assert.equal(await range(), await quietRange('23:15', '06:45', '7 h 30 min'));
  await page.evaluate(() => { window.calls.length = 0; });
  await ev(`${q('[data-ac="draft-save"]')}.click()`);
  await page.waitForFunction(() => window.calls.some(c => c.op === 'notifications_set'));
  await page.waitForTimeout(250);
  assert.equal((await ev(`window.calls.filter(c => c.op === 'notifications_set').length`)), 1, 'one save through the canonical path');
  assert.deepEqual(await ev('window.localNotifications.ui.quiet'), { on: true, from: '23:15', to: '06:45', mode: 'skip' }, 'the quiet hours are saved as chosen');
  await nav.close(page);
  /* the Alert Center's Quiet hours tab is the same implementation */
  await nav.open(page, 'alerts'); await ev(`${q('[data-ac-tab=quiet]')}.click()`); await page.waitForFunction(`!!${q('.qh-times')}`);
  assert.equal(await ev(`${q('[data-ac-field=from]')}.value`), '23:15', 'the Alert Center tab shows the same saved value');
  await nav.close(page);
  await page.evaluate(() => { window.localNotifications.ui.quiet = { on: true, from: '22:00', to: '07:00', mode: 'silent' }; });
  /* 320 px, Greek and German: no overflow in the time row */
  report.quiet320 = {};
  await page.setViewportSize({ width: 320, height: 640 });
  await nav.open(page, 'quiet'); await settled(page, 250);
  report.quiet320.en = await ev(`(()=>{const R=${R},h=R.querySelector('.qh-times');return [h.scrollWidth-h.clientWidth,R.querySelector('.cc-sheet').scrollWidth-R.querySelector('.cc-sheet').clientWidth];})()`);
  assert.ok(report.quiet320.en.every(v => v <= 0), 'Quiet hours fit at 320 px: ' + report.quiet320.en);
  await nav.close(page);

  /* ---- STEP 03 Alert Center: Live notifications are a Rules category ---- */
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => { window.localNotifications.live_charging.enabled = true; window.calls.length = 0; });
  await nav.open(page, 'alerts'); await settled(page, 200);
  await ev(`${q('[data-ac-tab=delivery]')}.click()`); await page.waitForFunction(`!!${q('[data-ac-phone]')}`);
  assert.equal(await ev(`!!${q('[data-ac-live]')} || !!${q('[data-ac-toggle="draft:charging"]')}`), false, 'Delivery no longer repeats the live notification options');
  assert.ok(await ev(`!!${q('[data-ac-phone]')} && !!${q('[data-ac-field=url]')}`), 'Delivery keeps the phones and the tap target');
  await ev(`${q('[data-ac-phone]')}.click()`); await ev(`${q('[data-ac="draft-save"]')}.click()`); await page.waitForTimeout(400);
  assert.equal(await ev('window.localNotifications.live_charging.enabled'), true, 'saving Delivery leaves the live notification choice untouched');
  await ev(`${q('[data-ac-tab=overview]')}.click()`); await page.waitForTimeout(100);
  await ev(`${q('[data-ac-anchor=live]')}.click()`); await page.waitForFunction(`!!${q('[data-ac-cat=live]')}`);
  assert.equal(await ev(`${qa('[data-ac-cat=live] [data-ac-live]')}.length`), 3, 'Live notifications: charging, climate and doors and windows');
  assert.ok(await ev(`(()=>{const h=${q('[data-ac-cat=live]')},b=${q('.sh-body')}.getBoundingClientRect(),r=h.getBoundingClientRect();return r.top>=b.top-2&&r.bottom<=b.bottom+2;})()`), 'the Overview shortcut brings the category into view');
  await nav.close(page);
  await ev(`${C}.openSheet('alerts', { focus: 'live' })`); await page.waitForFunction(`!!${q('[data-ac-cat=live]')}`);
  assert.ok(await ev(`!!${q('[data-ac-view=rules]')}`), 'a deep link to Live notifications opens the Rules tab'); await nav.close(page);

  /* ---- STEP 04 Health area reports ---- */
  await nav.open(page, 'diagnostics'); await settled(page, 300);
  assert.deepEqual(await ev(`${qa('.hz [data-act^="health:"]')}.map(b => b.dataset.act)`), ['health:run', 'health:reports', 'health:copy'], 'Check everything, Reports and Copy diagnostics');
  assert.match(await ev(`${q('.hz-when')}.textContent`), /Last checked/, 'the last-checked time is shown');
  assert.ok(await ev(`${q('.hz-ring')}.getBoundingClientRect().height <= 214`), 'the overall result is one ring');
  await ev(`(${R}).querySelectorAll('details.hz-area').forEach(d => { d.open = true; })`);
  await page.waitForFunction(`!!${q('[data-hz-area=notify] .hz-embed')}?.shadowRoot?.querySelector('.activity-list') && !!${q('[data-hz-area=charger] .hz-kv')} && !!${q('[data-hz-area=climate] .hz-embed')}?.shadowRoot?.querySelector('.fl-tech')`, null, { timeout: 15000 });
  assert.equal(await ev(`${qa('.hz-area > summary .hz-sb')}.length`), 3, 'each category shows its status indicator');
  const labels = area => ev(`${qa(`[data-hz-area=${area}] .hz-r dt`)}.map(n => n.textContent.trim())`);
  for (const l of ['Notifications', 'Phones', 'Rules', 'Accepted by Home Assistant', 'Failed sends']) assert.ok((await labels('notify')).includes(l), 'Notifications report row: ' + l);
  assert.match(await ev(`${q('[data-hz-area=notify]')}.textContent`), /accepted the alert; it does not confirm that the phone received it/, 'accepted by Home Assistant is not delivery');
  for (const l of ['Charger availability', 'Configured target', 'Charger', 'Stop control availability', 'Holding the charger', 'Stop test']) assert.ok((await labels('charger')).includes(l), 'Charging report row: ' + l);
  assert.ok(await ev(`!!${q('[data-hz-area=charger] details.hz-tech')}`), 'technical info is grouped under Technical details');
  const climate = await ev(`(()=>{const r=${q('[data-hz-area=climate] .hz-embed')}.shadowRoot,t=r.textContent;return {t,tech:!!r.querySelector('details.fl-tech'),techOpen:r.querySelector('details.fl-tech').open,tl:r.querySelectorAll('.fl-tl li').length};})()`);
  for (const w of ['Climate operations', 'Last vehicle report', 'Last confirmed state', 'Last successful START', 'Last successful STOP', 'Last failure', 'Session history', 'Operation ID', 'Session ID', 'Tries last time']) assert.ok(climate.t.includes(w), 'Climate report shows ' + w);
  assert.equal(climate.techOpen, false, 'technical identifiers and retry details are in a collapsed Technical details'); assert.equal(climate.tl, 2, 'START and STOP timeline');
  /* flat: no nested card, no frame, no dark embedded surface */
  const flat = await ev(`(()=>{const out={};const bg=n=>getComputedStyle(n).backgroundColor,clear=v=>v==='rgba(0, 0, 0, 0)'||v==='transparent';
    for(const a of ['notify','climate']){const e=${q('[data-hz-area=NAME] .hz-embed').replace('NAME', "'+a+'")};}
    return out;})()`).catch(() => null);
  const embeds = await ev(`(()=>{const res={};for(const a of ['notify','climate']){const e=(${R}).querySelector('[data-hz-area='+a+'] .hz-embed'),cs=getComputedStyle(e);res[a]={host:getComputedStyle(e).backgroundColor};}
    const act=(${R}).querySelector('[data-hz-area=notify] .hz-embed').shadowRoot.querySelector('.activity-alert'),hist=(${R}).querySelector('[data-hz-area=notify] .hz-embed').shadowRoot.querySelector('.design-history');res.tones=['bad','warn','info'].map(n=>getComputedStyle(hist).getPropertyValue('--design-'+n).trim());
    res.alert=act?{bg:getComputedStyle(act).backgroundColor,radius:getComputedStyle(act).borderRadius,left:getComputedStyle(act).borderLeftWidth,top:getComputedStyle(act).borderTopWidth}:null;
    const fl=(${R}).querySelector('[data-hz-area=climate] .hz-embed').shadowRoot.querySelector('section.fl');res.fl={bg:getComputedStyle(fl).backgroundColor,border:getComputedStyle(fl).borderTopWidth,radius:getComputedStyle(fl).borderRadius};
    res.cards=(${R}).querySelectorAll('.hz-area-body .ed-card, .hz-area-body .cp-block, .hz-area-body .hz-kv > div:not(.hz-r)').length;
    const r=(${R}).querySelector('.hz-r');res.row={radius:getComputedStyle(r).borderRadius,bg:getComputedStyle(r).backgroundColor};return res;})()`);
  const clear = v => v === 'rgba(0, 0, 0, 0)' || v === 'transparent';
  assert.ok(clear(embeds.notify.host) && clear(embeds.climate.host), 'the embedded reports have no dark surface: ' + JSON.stringify(embeds));
  if (embeds.alert) assert.ok(clear(embeds.alert.bg) && embeds.alert.radius === '0px' && embeds.alert.left === '0px', 'activity entries are flat rows: ' + JSON.stringify(embeds.alert));
  assert.ok(clear(embeds.fl.bg) && embeds.fl.border === '0px' && embeds.fl.radius === '0px', 'the Climate report is flat: ' + JSON.stringify(embeds.fl));
  assert.ok(embeds.tones.every(v => /^\d+ \d+ \d+$/.test(v)), 'the activity icons have their status tones: ' + JSON.stringify(embeds.tones));
  assert.equal(embeds.cards, 0, 'no nested cards inside an area report'); assert.ok(clear(embeds.row.bg) && embeds.row.radius === '0px', 'label/value rows are flat');
  await shot('health-areas-final');
  await nav.close(page);

  /* ---- STEP 05 Upcoming premium tiles ---- */
  await nav.go(page, 'overview');
  const tiles = async width => { await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 }); await settled(page, 350); return ev(`(()=>{const R=${R};return [...R.querySelectorAll('.ag-qa .qa')].map(n=>{const b=n.getBoundingClientRect();return {tone:n.dataset.tone,act:n.dataset.act,w:Math.round(b.width*10)/10,h:Math.round(b.height*10)/10,x:Math.round(b.left),y:Math.round(b.top),label:n.textContent.trim(),icon:n.querySelector('ha-icon')?.getAttribute('icon')};});})()`); };
  for (const width of [1440, 768, 390, 320]) {
    const t = await tiles(width);
    assert.deepEqual(t.map(x => x.act), ['open:schedule-new', 'open:charge', 'open:plan', 'open:record'], width + ' px: the four tiles open editors only');
    assert.deepEqual(t.map(x => x.tone), ['climate', 'charge', 'schedule', 'service'], 'tones: schedule blue, charge green, plan scheduling, service amber');
    assert.ok(t.every(x => x.label && x.icon), 'each tile has an icon and a label'); assert.ok(t.every(x => Math.abs(x.w - t[0].w) <= 1 && Math.abs(x.h - t[0].h) <= 1), width + ' px: equal tile size ' + JSON.stringify(t.map(x => [x.w, x.h])));
    assert.ok(t.every(x => x.w >= 44 && x.h >= 44), 'accessible touch target');
    const cols = new Set(t.map(x => x.y)).size === 1 ? 4 : new Set(t.map(x => x.x)).size;
    assert.equal(cols, 4, width + ' px: one row of four');
    report['tiles' + width] = t.map(x => [x.w, x.h]);
  }
  const w0 = await writes();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await ev(`${q('.ag-qa [data-act="open:schedule-new"]')}.click()`); await page.waitForTimeout(500); await nav.close(page).catch(() => {});
  assert.deepEqual(await writes(), w0, 'a tile only opens its editor: no save and no command');
  assert.equal(await ev('(window.serviceCalls||[]).length'), commands0, 'no vehicle command from the tiles');

  /* ---- STEP 06 compact desktop row ---- */
  const rowAt = async width => { await page.setViewportSize({ width, height: 1000 }); await settled(page, 450); return ev(`(()=>{const R=${R};const o={};for(const c of ['.w-energy','.w-pre','.w-charge']){const b=R.querySelector(c).getBoundingClientRect();o[c]={y:Math.round(b.top),h:Math.round(b.height)};}
    const esc=[];for(const w of R.querySelectorAll('.w-energy,.w-pre,.w-charge')){const b=w.getBoundingClientRect();for(const n of w.querySelectorAll('*')){const r=n.getBoundingClientRect();if(r.width&&r.height&&(r.right>b.right+1||r.bottom>b.bottom+1))esc.push((n.className||n.tagName).toString().slice(0,24));}}o.esc=esc.slice(0,5);o.warn=(R.querySelector('.w-pre .banner')||R.querySelector('.w-charge .banner,.w-charge [data-tone=warn]')||{textContent:''}).textContent.slice(0,80)||false;return o;})()`); };
  const remount = async () => { await page.evaluate(async () => { const panel = document.querySelector('deepal-companion-panel'); panel.render(); await panel.mount(); }); await page.waitForFunction(`!!(${R}).querySelector('.w-energy .chart svg') && !!(${R}).querySelector('.w-pre') && !!(${R}).querySelector('.w-charge')`); await page.waitForTimeout(500); };
  const variants = {
    'enabled schedule, unavailable charger': async () => { window.ccState.precondition.scheduling_enabled = true; window.ccState.precondition.schedules[0].enabled = true; },
    'disabled schedules': async () => { window.ccState.precondition.scheduling_enabled = true; window.ccState.precondition.schedules[0].enabled = false; },
    'battery protection warning': async () => { window.ccState.precondition.schedules[0].enabled = true; const orig = window.__origPre || (window.__origPre = window.pageMocks.precondition_get); window.pageMocks.precondition_get = () => ({ ...orig(), battery: { soc: 30, blocked: 'battery_low' } }); },
  };
  for (const [name, setup] of Object.entries(variants)) {
    await page.evaluate(setup); await remount();
    for (const width of [1280, 1440, 1920]) {
      const m = await rowAt(width), e = m['.w-energy'], p = m['.w-pre'], c = m['.w-charge'];
      report['row ' + name + ' ' + width] = [e.h, p.h, c.h];
      assert.ok(Math.abs(e.y - p.y) <= 1 && Math.abs(e.y - c.y) <= 1, name + ' ' + width + ': shared top edge ' + JSON.stringify(m));
      assert.ok(Math.abs(e.h - p.h) <= 1 && Math.abs(e.h - c.h) <= 1, name + ' ' + width + ': shared bottom edge ' + JSON.stringify(m));
      assert.ok(e.h <= (name.includes('warning') ? 470 : 420), name + ' ' + width + ': the row is compact (' + e.h + ' px) ' + JSON.stringify(m));
      assert.deepEqual(m.esc, [], name + ' ' + width + ': nothing leaves its widget');
    }
  }
  /* the gauge text stays inside its face at every desktop width (no overlap with the ring) */
  const ringFit = `(()=>{const g=(${R}).querySelector('.w-charge .chg-ring');if(!g)return null;const box=g.querySelector('svg').getBoundingClientRect(),k=box.width/102,cx=box.left+51*k,cy=box.top+51*k,r=39.5*k;const bad=[];for(const n of g.querySelectorAll('.chg-mid > *')){const rg=document.createRange();rg.selectNodeContents(n);for(const b of rg.getClientRects()){for(const [x,y] of [[b.left,b.top],[b.right,b.top],[b.left,b.bottom],[b.right,b.bottom]])if(Math.hypot(x-cx,y-cy)>r+1)bad.push(n.textContent.trim().slice(0,16));}}return {r:Math.round(r),bad:[...new Set(bad)]};})()`;
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 }); await settled(page, 350);
    const fit = await ev(ringFit);
    assert.ok(fit && fit.bad.length === 0, width + ' px: the gauge text stays inside the face ' + JSON.stringify(fit));
  }
  await page.evaluate(() => { window.ccState.precondition.schedules[0].enabled = true; if (window.__origPre) window.pageMocks.precondition_get = window.__origPre; });
  /* Combined has the most to show: both energies, the recorded expenses and, after a refuelling, a second chart. The row keeps the same
     limit, with the longest words (Greek) too, and gets there by layout alone: every figure, choice and chart stays in view. */
  const view0 = await ev(`${C}.energyView()`), lang06 = await ev('window.testHass.locale.language');
  await page.evaluate(() => { window.__refuel06 = window.pageMocks.refuel_list; });
  await page.addScriptTag({ url: '/deepal_companion/frontend/lang/el.js' });
  for (const lang of ['en', 'el']) for (const [name, total] of [['no refuelling', undefined], ['priced refuelling', 38], ['unpriced refuelling', null]]) {
    await page.evaluate(([language, cost]) => {
      window.testHass.locale.language = window.testHass.language = language;
      const rows = cost === undefined ? [] : [{ id: 'row06', t: Date.now() - 60000, litres: 22, total: cost, currency: 'EUR', status: 'confirmed' }];
      window.pageMocks.refuel_list = () => ({ available: true, currency: 'EUR', rows, summary: { count: rows.length, litres: rows.length * 22, cost: cost === undefined ? 0 : cost, unpriced_count: cost === null ? 1 : 0, average_price: cost ? cost / 22 : null }, total: null });
      document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').setEnergyView('combined');
    }, [lang, total]);
    await remount();
    for (const width of [1280, 1366, 1440, 1920]) {
      const m = await rowAt(width), label = 'Combined, ' + lang + ', ' + name + ' ' + width, hs = ['.w-energy', '.w-pre', '.w-charge'].map(k => m[k].h);
      report['row ' + label] = hs;
      assert.ok(Math.max(...hs) - Math.min(...hs) <= 1, label + ': shared bottom edge ' + JSON.stringify(m));
      assert.ok(hs[0] <= 420, label + ': the row is compact (' + hs[0] + ' px) ' + JSON.stringify(m));
      assert.deepEqual(m.esc, [], label + ': nothing leaves its widget');
      const seen = await ev(`(()=>{const w=${q('.w-energy')},shown=n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0;},tops=s=>new Set([...w.querySelectorAll(s)].map(n=>Math.round(n.getBoundingClientRect().top))).size;
        const labels=[...w.querySelectorAll('.c-peak')].map(n=>n.getBoundingClientRect());
        return {charts:[...w.querySelectorAll('.chart svg')].filter(shown).length,chartRows:tops('.chart svg'),parts:[...w.querySelectorAll('.cmb-part')].filter(shown).length,note:shown(w.querySelector('.cmb-note')),
          choices:[...w.querySelectorAll('.en-ctl .seg button')].filter(shown).length,choiceRows:tops('.en-ctl .seg'),cut:[...w.querySelectorAll('.en-ctl .seg button,.cmb *')].filter(n=>getComputedStyle(n).overflowX!=='visible'&&n.scrollWidth>n.clientWidth+1).map(n=>n.textContent),
          peaks:labels.length,touching:labels.some((a,i)=>labels.some((b,j)=>j>i&&a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-3&&b.top<a.bottom-3))};})()`);
      const refuelled = total !== undefined;
      assert.deepEqual(seen, { charts: refuelled ? 2 : 1, chartRows: 1, parts: 2, note: true, choices: 6, choiceRows: 1, cut: [], peaks: refuelled ? 3 : 2, touching: false }, label + ': everything is shown, on one line of choices and one line of charts');
    }
  }
  await page.evaluate(([language, view]) => {
    window.testHass.locale.language = window.testHass.language = language;
    if (window.__refuel06) window.pageMocks.refuel_list = window.__refuel06; else delete window.pageMocks.refuel_list;
    delete window.__refuel06;
    document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').setEnergyView(view);
  }, [lang06, view0]);
  await remount();
  const narrow = await rowAt(390); assert.ok(narrow['.w-energy'].y < narrow['.w-pre'].y, 'mobile keeps the stacked layout');

  /* ---- STEP 10 Greek and German at 320 px ---- */
  for (const lang of ['el', 'de']) {
    await page.addScriptTag({ url: '/deepal_companion/frontend/lang/' + lang + '.js' });
    await page.evaluate(language => { window.testHass.locale.language = language; window.testHass.language = language; document.querySelector('deepal-companion-panel')?.remove(); const panel = document.createElement('deepal-companion-panel'); document.querySelector('#panel').append(panel); panel.hass = window.testHass; }, lang);
    await page.waitForFunction(`!!${P}?.shadowRoot?.querySelector('deepal-companion-control-center')`); await page.waitForFunction(`!!(${R}).querySelector('.w-energy')`);
    await page.setViewportSize({ width: 320, height: 700 }); await settled(page, 500);
    for (const kind of ['overview', 'quiet', 'diagnostics']) {
      if (kind !== 'overview') { await nav.open(page, kind); await settled(page, 400); }
      if (shots) await shot(`${kind}-320-${lang}`);
      const m = await ev(`(()=>{const R=${R},d=document.documentElement,sheet=R.querySelector('.cc-sheet');return {doc:d.scrollWidth-d.clientWidth,host:${C}.scrollWidth-${C}.clientWidth,sheet:sheet?sheet.scrollWidth-sheet.clientWidth:0,clipped:[...R.querySelectorAll('.qh *, .hz *, .ag-qa .qa')].filter(n=>{const s=getComputedStyle(n);return n.children.length===0&&!n.classList.contains('dk-sr')&&n.textContent.trim()&&n.scrollWidth>n.clientWidth+1&&s.overflow!=='visible'&&s.textOverflow!=='ellipsis';}).map(n=>n.className||n.tagName).slice(0,5)};})()`);
      assert.ok(m.doc <= 0 && m.host <= 0 && m.sheet <= 0, lang + ' 320 px ' + kind + ': no horizontal scroll ' + JSON.stringify(m)); assert.deepEqual(m.clipped, [], lang + ' 320 px ' + kind + ': no clipped label');
      if (kind !== 'overview') await nav.close(page);
    }
    if (shots) { await nav.open(page, 'quiet'); await page.waitForTimeout(300); await shot('quiet-320-' + lang); await nav.close(page); }
  }
  /* ---- STEP 11 what is one line in one language is one line in every language (owner rule, 2026-12-22) ----
     States, links under a card, buttons and field captions neither break onto a second line nor end in an ellipsis, in all five
     languages on every phone width (the overview also on tablet and desktop); no word is broken in the middle. Lists of any length (.dk-wrap) and sentences inside a list row may continue below. */
  const oneLine = `(()=>{const R=${R},sheet=R.querySelector('.cc-veil:not([hidden]) .cc-sheet'),root=sheet&&sheet.getClientRects().length?sheet:R.querySelector('.cc'),all=[];
    const walk=n=>{for(const c of n.children||[]){all.push(c);if(c.shadowRoot)walk(c.shadowRoot);walk(c);}};walk(root);
    const seen=n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>1&&r.height>1&&s.visibility!=='hidden'&&s.position!=='absolute'&&!n.classList.contains('dk-sr');};
    const lines=list=>{let n=0,end=-1e9;for(const r of list.filter(r=>r.width>1&&r.height>1).sort((a,b)=>a.top-b.top)){if(r.top>=end-Math.min(4,r.height/3)){n++;end=r.bottom;}else end=Math.max(end,r.bottom);}return n;};
    /* the text itself (measured, so an ellipsis, clipping or spilling over an edge all count) stays inside its own box */
    const out=(n,rects)=>{const b=n.getBoundingClientRect();return (getComputedStyle(n).overflowX!=='visible'&&n.scrollWidth>n.clientWidth+1)||rects.some(r=>r.width>1&&(r.left<b.left-1||r.right>b.right+1));};
    const bad=[];let rows=0,labels=0;
    for(const box of all)if(box.matches('.dk-seg,.seg')&&seen(box)){const b=box.getBoundingClientRect();if([...box.children].some(k=>seen(k)&&k.getBoundingClientRect().right>b.right+1))bad.push('row too wide: '+box.textContent.trim().slice(0,60));}
    for(const h of all)if(h.matches('.w-title h3')&&seen(h)){const g=document.createRange();g.selectNodeContents(h);if(out(h,[...g.getClientRects()]))bad.push('title over its neighbour: '+h.textContent.trim());}
    for(const n of all){if(!seen(n))continue;
      if(n.matches('.dk-chips:not(.dk-wrap),.foot,.sh-foot,.ed-foot .acts')){const kids=[...n.children].filter(seen);if(kids.length>1){rows++;if(lines(kids.map(k=>k.getBoundingClientRect()))>1)bad.push('row: '+n.textContent.trim().replace(/\\s+/g,' ').slice(0,60));}}
      if(n.matches('.dk-chips:not(.dk-wrap)>.dk-chip:not(:only-child)>span,.foot .lnk>span,.foot>.note,.dk-go>span,.dk-two>.dk-tile>small,.dk-lk,.dk-seg>button,.seg button,.dk-lab>span+span,.sh-foot button,.btn1.sm,.kpi-per,.pp-lab,.w-charge .line-btn>span,.nr-k')){labels++;
        const g=document.createRange(),rects=[];const it=document.createTreeWalker(n,NodeFilter.SHOW_TEXT);let x;while(x=it.nextNode()){if(!x.data.trim()||x.parentElement.closest('.dk-sr')||!seen(x.parentElement))continue;g.selectNodeContents(x);rects.push(...g.getClientRects());}
        if(lines(rects)>1)bad.push('two lines: '+n.textContent.trim().slice(0,60));else if(out(n,rects))bad.push('cut: '+n.textContent.trim().slice(0,60));}}
    /* no text is turned into capitals (Greek capitals would keep their accents) */
    for(const n of all)if(n.childNodes.length&&seen(n)&&/uppercase|capitalize/.test(getComputedStyle(n).textTransform)&&n.textContent.trim())bad.push('capitals: '+n.textContent.trim().slice(0,40));
    /* no single word is broken in the middle, anywhere in the window */
    for(const n of all){if(!n.childNodes.length||n.closest('.dk-sr,svg')||!seen(n))continue;for(const x of n.childNodes){if(x.nodeType!==3||!x.data.trim())continue;const g=document.createRange();for(const m of x.data.matchAll(/[^\\s\\u00ad\\-\\u2013\\/·]{4,}/g)){g.setStart(x,m.index+(x.data[m.index-1]==='\\u00ad'?1:0));g.setEnd(x,m.index+m[0].length);if(lines([...g.getClientRects()])>1)bad.push('broken word: '+m[0]+' in '+(n.className||n.tagName)+' of '+(n.parentElement?.className||''));}}}
    return {bad,rows,labels};})()`;
  const broken = [], counted = { rows: 0, labels: 0 };
  for (const lang of ['en', 'el', 'de', 'es', 'it']) {
    if (lang !== 'en') await page.addScriptTag({ url: '/deepal_companion/frontend/lang/' + lang + '.js' });
    await page.evaluate(language => { window.testHass.locale.language = language; window.testHass.language = language; document.querySelector('deepal-companion-panel')?.remove(); const panel = document.createElement('deepal-companion-panel'); document.querySelector('#panel').append(panel); panel.hass = window.testHass; }, lang);
    await page.waitForFunction(`!!${P}?.shadowRoot?.querySelector('deepal-companion-control-center')`); await page.waitForFunction(`!!(${R}).querySelector('.w-energy')`);
    for (const kind of ['overview', 'charge', 'plan', 'schedules', 'schedules-low', 'schedule-new', 'comfort', 'protection', 'quiet', 'alerts', 'energy', 'fuel', 'record', 'maintenance', 'diagnostics', 'charger-setup']) {
      /* some kinds open under another name (a new schedule is a schedule-edit), so only an open, resting sheet is waited for */
      /* the longest state row: a low battery next to the climate state and the time of the reading */
      if (kind === 'schedules-low') await ev(`(() => { const base = window.__lowBase = window.pageMocks.precondition_get; window.pageMocks.precondition_get = (...a) => { const r = base(...a); r.battery = { ...r.battery, soc: 20, report: Date.now() / 1000 - 5000, fresh: false, blocked: 'battery_low' }; return r; }; ${C}.data.precondition = window.pageMocks.precondition_get(); })()`);
      if (kind !== 'overview') { await ev(`${C}.open('${kind.replace('-low', '')}')`); await page.waitForFunction(`${C}.sheetOpen && !(${R}).querySelector('.cc-veil').hidden && !(${R}).querySelector('.cc-veil').hasAttribute('data-moving') && !!(${R}).querySelector('.cc-sheet .sh-body')`); await settled(page, 350); }
      if (kind === 'schedules-low' && lang === 'en') assert.match(await page.locator('.cc-sheet .q-bpill').first().textContent(), /20%.*Low/, 'the low battery state is on screen');
      for (const width of kind === 'overview' ? [320, 360, 390, 430, 768, 1100, 1280, 1440] : [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(120);
        if (width >= 768) { await ev(`${C}.paint(true)`); await settled(page, 250); } /* the tile widths a desktop user gets on opening the page */
        const got = await ev(oneLine); counted.rows += got.rows; counted.labels += got.labels;
        if (kind === 'overview') { const fit = await ev(ringFit); if (!fit || fit.bad.length) broken.push([lang, kind, width, 'charge ring: ' + JSON.stringify(fit)].join(' | ')); }
        broken.push(...got.bad.map(text => [lang, kind, width, text].join(' | ')));
      }
      if (kind !== 'overview') await nav.close(page);
      if (kind === 'schedules-low') await ev(`(() => { window.pageMocks.precondition_get = window.__lowBase; delete window.__lowBase; ${C}.data.precondition = window.pageMocks.precondition_get(); })()`);
    }
  }
  assert.ok(counted.rows > 200 && counted.labels > 800, 'the rows and labels were really found ' + JSON.stringify(counted));
  assert.deepEqual(broken, [], 'every row and label keeps one line in every language:\n' + broken.join('\n'));

  /* leave the page as found: original language, viewport and a fresh panel */
  await page.evaluate(language => { window.testHass.locale.language = language; window.testHass.language = language; document.querySelector('deepal-companion-panel')?.remove(); const panel = document.createElement('deepal-companion-panel'); document.querySelector('#panel').append(panel); panel.hass = window.testHass; }, lang0);
  await page.waitForFunction(`!!${P}?.shadowRoot?.querySelector('deepal-companion-control-center')`);
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.equal(await ev('(window.serviceCalls||[]).length'), commands0, 'the whole batch sent no vehicle command');
  if (process.env.FP_REPORT) console.log(JSON.stringify(report));
  console.log('PASS: final pending UI (Studio profile section and switches, Quiet hours, Live notifications category, Health area reports, Upcoming tiles, compact row, 320 px el/de, one line per row and button in five languages).');
};
