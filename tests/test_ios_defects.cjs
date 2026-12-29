/* The iPhone defects BF-001..016 and UX-001 in the Control Center, measured on real geometry and interactions. Runs at the
   end of test_real_device_round.cjs (CONTROL_CENTER_ONLY). Every backend answer is mocked; no vehicle command, charger
   command or notification is sent. All failures are collected, so one run names every defect that is back. */
const assert = require('assert');
const settled = require('./settled.cjs');

/* Every visible text, icon-only control and switch inside the open Control Center sheet (all shadow roots), measured
   against the composited backgrounds behind it. Runs in the page. */
function contrastScan() {
  const parse = s => { let m = String(s).match(/^rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; } m = String(s).match(/^color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; } return [0, 0, 0, 0]; };
  const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
  const lum = c => { const v = c.slice(0, 3).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
  const ratio = (x, y) => (Math.max(lum(x), lum(y)) + .05) / (Math.min(lum(x), lum(y)) + .05);
  const up = e => e.assignedSlot || e.parentElement || e.getRootNode().host || null;
  /* The chosen button of a choice bar (.hp) has no background of its own: the sliding highlight (.vpill) beside it carries the
     colour. It counts only when it really lies under the middle of the button. */
  const pillUnder = e => { if (!e.matches('.hp > button:is(.on,[aria-pressed=true],[aria-selected=true])')) return null; const pill = e.parentElement.querySelector(':scope > .vpill'); if (!pill) return null; const a = e.getBoundingClientRect(), b = pill.getBoundingClientRect(), x = a.x + a.width / 2, y = a.y + a.height / 2; if (x < b.left || x > b.right || y < b.top || y > b.bottom) return null; const bg = parse(getComputedStyle(pill).backgroundColor); return bg[3] ? bg : null; };
  const behind = n => { let e = n; const layers = []; let alpha = 1; while (e) { const s = getComputedStyle(e); let bg = parse(s.backgroundColor); if (!bg[3] && s.backgroundImage.includes('gradient')) bg = parse((s.backgroundImage.match(/(rgba?\([^)]+\)|color\(srgb [^)]+\))/) || [''])[0]); if (bg[3]) layers.push(bg); const pill = pillUnder(e); if (pill) layers.push(pill); alpha *= Number(s.opacity); e = up(e); } let back = getComputedStyle(document.body).getPropertyValue('--card-background-color').trim() === '#ffffff' ? [255, 255, 255, 1] : [28, 28, 28, 1]; for (const layer of layers.reverse()) back = over(layer, back); return { back, alpha }; };
  const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot;
  const bad = [];
  const name = n => n.tagName.toLowerCase() + (typeof n.className === 'string' && n.className ? '.' + n.className.trim().split(/\s+/).slice(0, 3).join('.') : '') + (n.parentElement && typeof n.parentElement.className === 'string' ? ' < ' + n.parentElement.tagName.toLowerCase() + '.' + n.parentElement.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const walk = node => {
    for (const n of node.children) {
      if (/^(STYLE|SCRIPT|LINK|TEMPLATE|OPTION)$/.test(n.tagName)) continue;
      if (n.shadowRoot) walk(n.shadowRoot);
      walk(n);
      const box = n.getBoundingClientRect(), style = getComputedStyle(n);
      if (!box.width || !box.height || box.width < 3 || style.visibility === 'hidden' || style.opacity === '0' || n.closest(':disabled,[aria-disabled=true],[hidden]')) continue;
      const svgText = n instanceof SVGElement && /^(text|tspan)$/.test(n.tagName);
      const text = [...n.childNodes].filter(c => c.nodeType === 3).map(c => c.textContent).join('').trim();
      const icon = n.tagName === 'HA-ICON' || (n.tagName.toLowerCase() === 'svg' && !!n.closest('button') && !n.querySelector('text'));
      const toggle = n.matches('input.sw,.ccsw>.sw,.pcsw>i');
      const isText = /[\p{L}\p{N}€$%+–—✓✕‹›]/u.test(text) && (!(n instanceof SVGElement) || svgText);
      if (!isText && !icon && !toggle) continue;
      const { back, alpha } = behind(toggle ? up(n) : n);
      if (alpha < .1) continue;
      const fg = parse(toggle ? style.backgroundColor : svgText ? style.fill : style.color);
      if (toggle) { const border = parse(style.borderTopColor); const ring = parse((style.boxShadow.match(/(rgba?\([^)]+\)|color\(srgb [^)]+\))/) || [''])[0]); const best = Math.max(ratio(over(fg, back), back), parseFloat(style.borderTopWidth) ? ratio(over(border, back), back) : 0, ring[3] ? ratio(over(ring, back), back) : 0); if (best < 3) bad.push(best.toFixed(2) + ' switch ' + ((n.checked ?? n.previousElementSibling?.checked) ? 'on ' : 'off ') + name(n)); continue; }
      const size = parseFloat(style.fontSize), large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const need = icon || large ? 3 : 4.5, got = ratio(over([fg[0], fg[1], fg[2], fg[3] * alpha], back), back);
      if (got < need - .05) bad.push(got.toFixed(2) + '/' + need + ' ' + (icon ? 'icon ' + (n.getAttribute('icon') || '') : '"' + text.slice(0, 24) + '"') + ' ' + name(n));
    }
  };
  const sheet = root.querySelector('.cc-sheet');
  if (sheet) walk(sheet);
  return [...new Set(bad)];
}

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const R = C + '.shadowRoot';
  const q = sel => `${R}.querySelector(${JSON.stringify(sel)})`;
  const ev = s => page.evaluate(s);
  const failures = [];
  const check = async (name, run) => {
    console.log('IOS_CHECK', name);
    let timer;
    try {
      await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('check timed out after 90 s')), 90000); })]);
    } catch (error) { failures.push(name + ': ' + String(error.message).split('\n')[0] + (Array.isArray(error.actual) ? ' ' + JSON.stringify(error.actual) : '')); }
    finally { clearTimeout(timer); }
    await ev(`${C}.closeSheet(false,false,true)`); await page.waitForTimeout(120);
  };
  const size = async (width, height = 844) => { await page.setViewportSize({ width, height }); await settled(page, 300); };
  const open = async (kind, ready) => { await ev(`void ${C}.open('${kind}')`); await page.waitForFunction(`!!${q(ready)}`, null, { timeout: 8000 }); await settled(page, 250); };
  const click = async sel => { await ev(`${q(sel)}.click()`); await page.waitForTimeout(150); };
  const commands0 = await ev('(window.serviceCalls||[]).length');
  const saved = await ev(`structuredClone(window.localNotifications)`);
  await ev(`${C}.closeSheet(false,false,true)`); await ev(`${C}.go('overview')`);

  await check('BF-001', async () => {
    for (const width of [320, 390, 430, 768, 1440]) {
      await size(width);
      const tiles = await ev(`[...${R}.querySelectorAll('.ag-qa .qa')].map(b => { const r = b.getBoundingClientRect(), s = b.querySelector('span'); return { top: Math.round(r.top), w: Math.round(r.width), fits: b.scrollWidth <= b.clientWidth + 1 && s.scrollWidth <= s.clientWidth + 1, right: r.right <= innerWidth + 1 }; })`);
      assert.equal(tiles.length, 4, 'four tiles at ' + width);
      assert.equal(new Set(tiles.map(t => t.top)).size, 1, 'one row at ' + width + ' ' + JSON.stringify(tiles));
      assert(Math.max(...tiles.map(t => t.w)) - Math.min(...tiles.map(t => t.w)) <= 1, 'equal widths at ' + width);
      assert(tiles.every(t => t.fits && t.right), 'nothing clipped at ' + width + ' ' + JSON.stringify(tiles));
    }
  });

  await check('BF-002', async () => {
    await size(390);
    await ev(`${C}.scroller().scrollTop = 600`); await page.waitForTimeout(150);
    const head = await ev(`(()=>{const root=${P}.shadowRoot,h=root.querySelector('.companion-surface>header'),b=h.getBoundingClientRect(),hit=root.elementFromPoint(b.width/2,b.top+b.height/2);return {top:Math.round(b.top),hit:h.contains(hit)}})()`);
    assert.deepEqual(head, { top: 0, hit: true }, 'the header stays above the scrolled dashboard');
    await open('quiet', '.cc-sheet');
    assert.equal(await ev(`!!${R}.elementFromPoint(20,20)?.closest('.cc-veil')`), true, 'a popup covers the header');
    await ev(`${C}.closeSheet(false,false,true)`); await ev(`${C}.scroller().scrollTop = 0`);
  });

  /* BF-020: two compact lines and one status-bar inset, whether or not Home Assistant already padded the panel host. */
  await check('BF-020', async () => {
    const inset = (px, padded) => page.evaluate(([px, padded]) => { const panel = document.querySelector('deepal-companion-panel'), host = panel.parentElement; document.documentElement.style.setProperty('--safe-area-inset-top', px + 'px'); host.style.boxSizing = 'border-box'; host.style.paddingTop = padded ? 'var(--safe-area-inset-top)' : ''; panel.syncHostInset(); }, [px, padded]);
    const head = () => ev(`(()=>{const h=${P}.shadowRoot.querySelector('.companion-surface>header'),r=n=>n.getBoundingClientRect(),b=r(h),t=r(h.querySelector('h1')),c=r(h.querySelector('.app-credit')),m=r(h.querySelector('.menu')),credit=h.querySelector('.app-credit');
      return {top:Math.round(b.top),height:Math.round(b.height),title:Math.round(t.top),lines:Math.round(c.top)>=Math.round(t.bottom)&&c.height<=16&&t.height<=26,aligned:Math.abs(t.left-c.left)<=1,menu:Math.abs((m.top+m.bottom)/2-(t.top+c.bottom)/2)<=2,icon:!!h.querySelector('ha-icon'),fits:credit.scrollWidth<=credit.clientWidth+1,wide:h.scrollWidth<=h.clientWidth+1,children:h.children.length}})()`);
    const plain = head => ({ lines: head.lines, aligned: head.aligned, menu: head.menu, icon: head.icon, fits: head.fits, wide: head.wide, children: head.children });
    const good = { lines: true, aligned: true, menu: true, icon: false, fits: true, wide: true, children: 3 };
    try {
      for (const width of [320, 375, 390, 430, 768, 1280, 1440]) {
        await size(width); await ev(`${C}.scroller().scrollTop = 0`);
        for (const [px, padded] of [[0, false], [47, true], [47, false]]) {
          await inset(px, padded); await page.waitForTimeout(120);
          const h = await head(), where = width + ' inset ' + px + (padded ? ' padded by HA ' : ' ') + JSON.stringify(h);
          assert.deepEqual(plain(h), good, where);
          assert.equal(h.top, 0, 'the header starts at the screen edge ' + where);
          assert(h.height - px >= 56 && h.height - px <= 68, '56-68 px beside the inset ' + where);
          assert(h.title - px <= 12, 'no blank band above the title ' + where);
        }
      }
      await size(390); await inset(47, true); await ev(`${C}.scroller().scrollTop = 600`); await page.waitForTimeout(150);
      assert.equal((await head()).top, 0, 'stuck at the top with an inset');
    } finally { await inset(0, false); await page.evaluate(() => document.documentElement.style.removeProperty('--safe-area-inset-top')); await ev(`${C}.scroller().scrollTop = 0`); }
  });

  await check('BF-003', async () => {
    await ev(`(()=>{const c=${C};window.__keepCharging=c.data.charging;c.data.charging={...c.data.charging,energy:204123.4,battery_estimated:1,priced:3,cost:12345.67,total:1234};c.paint();})()`);
    try {
      for (const width of [320, 390, 430, 768]) {
        await size(width);
        const cut = await ev(`[...${R}.querySelectorAll('.ss-stat b,.kpi b,.stat b,.ag-t b,.ag-t small')].filter(n => n.offsetWidth && n.scrollWidth > n.clientWidth + 1).map(n => n.textContent)`);
        assert.deepEqual(cut, [], 'no value is cut at ' + width);
        const labels = await ev(`[...${R}.querySelectorAll('.w-energy .en-ctl .seg button')].filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)`);
        assert.deepEqual(labels, [], 'no view switch label is cut at ' + width);
        const broken = await ev(`[...${R}.querySelectorAll('.ag-t small')].filter(n => !n.textContent.trim().includes(' ') && n.getBoundingClientRect().height > 22).map(n => n.textContent)`);
        assert.deepEqual(broken, [], 'no word is broken in two at ' + width);
      }
    } finally { await ev(`(()=>{const c=${C};c.data.charging=window.__keepCharging;c.paint();})()`); }
  });

  /* BF-004: under a light native scheme (as Safari may resolve it) no button may fall back to the browser's black text. */
  await check('BF-004', async () => {
    await size(390);
    for (const kind of ['energy', 'quiet', 'comfort', 'charge', 'plan', 'diagnostics', 'attention']) {
      await open(kind, '.cc-sheet');
      const native = await ev(`[...${R}.querySelectorAll('.cc-sheet button,.dock button')].filter(b => b.offsetWidth).filter(b => { const keep = b.style.colorScheme; b.style.colorScheme = 'light'; const light = getComputedStyle(b).color; b.style.colorScheme = 'dark'; const dark = getComputedStyle(b).color; b.style.colorScheme = keep; return light !== dark; }).map(b => b.className)`);
      assert.deepEqual(native, [], 'buttons with the native colour in ' + kind);
      await ev(`${C}.closeSheet(false,false,true)`);
    }
  });

  await check('BF-005', async () => {
    await size(390);
    const ring = await ev(`(()=>{void ${C}.open('sessions');const rings=${q('.cc-sheet .canon')}.shadowRoot.querySelectorAll('.dc-loader-ring');return {n:rings.length,h:Math.round(rings[0]?.querySelector('svg').getBoundingClientRect().height||0),w:Math.round(rings[0]?.getBoundingClientRect().width||0)}})()`);
    assert.equal(ring.n, 1, 'one loader');
    assert(ring.h >= 24 && ring.h <= 32 && ring.w === ring.h, 'compact loader: ' + JSON.stringify(ring));
    await page.waitForTimeout(900);
  });

  await check('BF-007', async () => {
    await size(390);
    await ev(`(()=>{const c=${C};window.__keep={health:c.data.health,charger:c.data.charger};const row={id:'charger_limit',status:'warning',title:'Charger limit',detail:'The charger control is unavailable, so the limit cannot work.',dismiss_key:'unavailable|switch.wallbox|100|warning',occurrence:true};
      const m=window.pageMocks;window.__keepMocks={health_get:m.health_get,charger_limit_get:m.charger_limit_get};const charger={...c.data.charger,phase:'unavailable'},health={status:'warning',can_dismiss:true,checked:1,version:'x',counts:{ok:0,warning:1,error:0},checks:[row]};
      /* the backend says the same: closing a window reads everything again, and that answer must not undo this situation */
      m.charger_limit_get=()=>charger;m.health_get=()=>health;c.page.healthShared=null;c.data.charger=charger;c.data.health=health;
      m.health_dismiss=d=>({status:'ok',can_dismiss:true,checked:2,version:'x',counts:{ok:1,warning:0,error:0},checks:[{...row,status:'ok',dismissed:'warning'}]});c.paint();return c.load({silent:true});})()`);
    try {
      await open('attention', '.cc-sheet .at');
      assert.equal(await ev(`${R}.querySelectorAll('.at-card').length`), 1);
      assert.equal(await ev(`!!${q('.at-card .at-go')}`), true, 'the contextual action stays');
      /* a refresh that began before the tap and answers after it (it still knows the outage as new) does not bring the card back */
      await ev(`(()=>{const c=${C},m=window.pageMocks,old=m.health_get();m.health_get=()=>new Promise(done=>{window.__lateHealth=()=>done(old);});c.page.healthShared=null;window.__lateLoad=c.load({silent:true});window.__lateBadge=c.page.refreshHealthBadge();})()`);
      await page.waitForFunction(`!!window.__lateHealth`);
      await click('.at-ack');
      await page.waitForFunction(`!${q('.at-card')}`);
      await ev(`(()=>{window.__lateHealth();return Promise.all([window.__lateLoad,window.__lateBadge]);})()`); await page.waitForTimeout(100);
      assert.equal(await ev(`${R}.querySelectorAll('.at-card').length`), 0, 'an older answer does not undo the acknowledgement');
      const call = await ev(`window.calls.filter(c => c.op === 'health_dismiss').map(c => c.data).pop()`);
      assert.deepEqual(call, { id: 'charger_limit', key: 'unavailable|switch.wallbox|100|warning' });
      assert.equal(await ev(`${q('[data-attn]')}.hidden`), true, 'and it leaves the count');
      assert.equal(await ev(`${C}.healthGroups().find(g => g.key === 'charger').status`), 'acknowledged', 'Health says acknowledged, not OK');
      /* a failed stop has no acknowledgement */
      await ev(`(()=>{const c=${C};c.data.charger={...c.data.charger,phase:'failed'};c.paintHead();})()`); await page.waitForTimeout(100);
      assert.equal(await ev(`!!${q('.at-card')} && !${q('.at-ack')}`), true, 'a failed stop cannot be acknowledged');
    } finally { await ev(`(()=>{const c=${C};Object.assign(c.data,window.__keep);Object.assign(window.pageMocks,window.__keepMocks);c.page.healthShared=null;delete window.pageMocks.health_dismiss;c.paint();})()`); }
  });

  await check('BF-008', async () => {
    const planIds = ['switch.s05_charge_schedule', 'time.s05_charge_schedule_start', 'time.s05_charge_schedule_end', 'switch.s05_charge_schedule_to_full'];
    await page.evaluate(ids => { const s = window.testHass.states; ['on', '23:00:00', '07:00:00', 'off'].forEach((value, i) => { s[ids[i]] = { entity_id: ids[i], state: value, attributes: {}, last_changed: '', last_updated: '' }; }); document.querySelector('deepal-companion-panel').hass = window.testHass; }, planIds);
    for (const width of [320, 390, 1280]) {
      await size(width);
      await open('plan', '.cc-sheet [data-ed-set=pl-full]');
      for (const state of ['fixed', 'full']) {
        const full = await ev(`${q('.cc-sheet [data-ed-set=pl-full]')}.getAttribute('aria-checked') === 'true'`);
        if ((state === 'full') !== full && await ev(`!${q('.cc-sheet [data-ed-set=pl-full]')}.disabled`)) await click('.cc-sheet [data-ed-set=pl-full]');
        const box = await ev(`(()=>{const sheet=${q('.cc-sheet')}.getBoundingClientRect(),tiles=[...(${R}).querySelectorAll('.cc-sheet .dk-two>.dk-tile')].map(t=>({r:t.getBoundingClientRect(),l:t.querySelector('small').getBoundingClientRect(),v:t.querySelector('b').getBoundingClientRect()})),row=${q('.cc-sheet [data-ed-set=pl-full]')}.closest('.dk-row')||${q('.cc-sheet [data-ed-set=pl-full]')},x=row.querySelector('.dk-x').getBoundingClientRect(),w=row.querySelector('.dk-sw').getBoundingClientRect(),r=row.getBoundingClientRect();
          return {tiles:tiles.length,above:tiles.every(t=>t.l.bottom<=t.v.top+1),fit:tiles.every(t=>t.v.right<=t.r.right+1&&t.r.left>=sheet.left&&t.r.right<=sheet.right+1),beside:tiles.length===2&&tiles[0].r.right<=tiles[1].r.left+1&&Math.abs(tiles[0].r.height-tiles[1].r.height)<=1,mid:Math.abs((r.top+r.bottom)/2-(w.top+w.bottom)/2),side:x.right<=w.left+1,inside:w.right<=r.right+1}})()`);
        assert(box.tiles === 2 && box.above && box.fit && box.beside && box.mid <= 2 && box.side && box.inside, state + ' ' + width + ' ' + JSON.stringify(box));
      }
      await ev(`${C}.closeSheet(false,false,true)`);
    }
    await page.evaluate(ids => ids.forEach(id => delete window.testHass.states[id]), planIds);
  });

  await check('BF-009', async () => {
    await size(390);
    await open('record', '.cc-sheet[data-editor] .canon');
    await page.waitForFunction(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.ed-foot')`);
    const measure = () => ev(`(()=>{const s=${q('.cc-sheet')},r=s.querySelector('.canon').shadowRoot,f=r.querySelector('.ed-foot').getBoundingClientRect(),n=r.querySelector('textarea[name=notes]').getBoundingClientRect();return {gap:Math.round(s.getBoundingClientRect().bottom-f.bottom),last:Math.round(f.top-n.bottom)}})()`);
    assert(Math.abs((await measure()).gap) <= 1, 'the footer is the bottom edge: ' + JSON.stringify(await measure()));
    await ev(`(()=>{const b=${q('.cc-sheet .sh-body')};b.scrollTop=b.scrollHeight;})()`); await page.waitForTimeout(100);
    const end = await measure();
    assert(Math.abs(end.gap) <= 1 && end.last >= 0, 'the last field is reachable above the footer: ' + JSON.stringify(end));
    await size(1280, 1100);
    assert(Math.abs((await measure()).gap) <= 1, 'desktop footer at the bottom: ' + JSON.stringify(await measure()));
  });

  await check('BF-010', async () => {
    await size(390);
    await ev('window.calls.length = 0');
    await open('battery-history', '.cc-sheet[data-kind=battery-history] .canon');
    await page.waitForFunction(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.history-line-chart svg.en-ch')`, null, { timeout: 10000 });
    assert.equal(await ev(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.charge-session-list,.energy-chart')`), false, 'no sessions in Battery history');
    assert.deepEqual(await ev(`window.calls.filter(c => /^(sessions_page|charging_dashboard|refuel_list)$/.test(c.op || '')).map(c => c.op)`), [], 'and none of their requests');
    await ev(`${C}.closeSheet(false,false,true)`);
    await open('sessions', '.cc-sheet[data-kind=sessions] .canon');
    await page.waitForFunction(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.cost-period')`, null, { timeout: 10000 });
    assert.equal(await ev(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.history-line-card')`), false, 'no history chart in All sessions');
    assert.equal(await ev(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.charge-session-list')`), true);
    assert.equal(await ev(`(()=>{const r=${q('.cc-sheet .canon')}.shadowRoot,n=r.querySelector('.cost-period');return n.scrollWidth<=n.clientWidth+1})()`), true, 'the period steps fit a phone');
  });

  await check('BF-011', async () => {
    for (const width of [320, 390, 768]) {
      await size(width);
      await open('charger-setup', '.cc-sheet .canon');
      await page.waitForFunction(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.cl-lh')`);
      for (const step of ['charger', 'sensors']) { /* the two steps with a label and a live value on one line */
      await ev(`(()=>{const h=${q('.cc-sheet .canon')}.shadowRoot.querySelector('[data-open=${step}]');if(h.getAttribute('aria-expanded')!=='true')h.click();})()`); await page.waitForTimeout(150);
      assert(await ev(`[...${q('.cc-sheet .canon')}.shadowRoot.querySelectorAll('.cl-lh')].some(n => n.offsetWidth)`), step + ' at ' + width + ' shows its fields');
      const bad = await ev(`(()=>{const r=${q('.cc-sheet .canon')}.shadowRoot;r.querySelectorAll('.cl-val').forEach(v=>v.textContent='Wallbox Pulsar Plus Garage-Ladeleistungssensor αισθητήρας φόρτισης');r.querySelectorAll('.cl-lh>label').forEach(l=>l.textContent='Ladeleistungssensor der Wallbox');
        const out=[];for(const h of r.querySelectorAll('.cl-lh')){const b=h.getBoundingClientRect();if(!b.width)continue;const kids=[...h.children].filter(n=>n.offsetWidth).map(n=>({n,r:n.getBoundingClientRect()}));for(const k of kids)if(k.r.right>b.right+1||k.n.scrollWidth>k.n.clientWidth+1)out.push('cut');if(kids.length===2){const [x,y]=kids;if(x.r.right>y.r.left+1&&x.r.left<y.r.right-1&&x.r.bottom>y.r.top+1&&x.r.top<y.r.bottom-1)out.push('overlap');}const next=h.nextElementSibling?.getBoundingClientRect();if(next&&b.bottom>next.top+1)out.push('onto the field');}return out})()`);
      assert.deepEqual(bad, [], 'charger setup at ' + width + ', ' + step);
      }
      await ev(`${C}.closeSheet(false,false,true)`);
    }
  });

  await check('BF-012', async () => {
    await size(390);
    await ev(`window.localNotifications = { enabled: true, rules: [], ui: { on: true, devices: ['notify.replacement_phone'], quiet: { on: true, from: '22:00', to: '07:00', mode: 'silent' } } }`);
    for (const entry of ['quiet', 'alerts']) {
      await open(entry, entry === 'quiet' ? '.cc-sheet [data-ac-field=from]' : '.cc-sheet [data-ac-tab=quiet]');
      if (entry === 'alerts') await click('.cc-sheet [data-ac-tab=quiet]');
      await ev('window.calls.length = 0');
      const out = await ev(`(()=>{const i=${q('.cc-sheet [data-ac-field=from]')};i.focus();i.value='23:15';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));return {same:i===${q('.cc-sheet [data-ac-field=from]')},focus:${R}.activeElement===i,range:${q('.qh .dk-ring')}.getAttribute('aria-label')}})()`);
      assert.equal(out.same && out.focus, true, entry + ': the time field is not replaced ' + JSON.stringify(out));
      const shown = await ev(`window.__DEEPAL_COMPANION_UI.format(window.testHass).clock('23:15')`);
      assert(shown && out.range.startsWith(shown), entry + ': the summary follows the Home Assistant time format ' + shown + ' (' + out.range + ')');
      assert.equal(await ev(`window.calls.filter(c => c.op === 'notifications_set').length`), 0, entry + ': nothing is saved before Save');
      await ev(`${C}.closeSheet(false,false,true)`);
    }
  });

  await check('BF-013 UX-001', async () => {
    await size(390);
    await ev(`window.localNotifications = { enabled: true, rules: [], ui: { on: true, devices: ['notify.gone_phone'], url: '/lovelace/car', quiet: { on: false, from: '22:00', to: '07:00', mode: 'silent' } } }`);
    await open('alerts', '.cc-sheet [data-ac-tab=delivery]'); await click('.cc-sheet [data-ac-tab=delivery]');
    const nav = `${q('.cc-sheet ha-selector[data-ac-field=url]')}`;
    assert.equal(await ev(`!!${nav} && !!${nav}.selector.navigation`), true, 'Home Assistant navigation picker');
    assert.equal(await ev(`${nav}.value`), '/lovelace/car', 'the saved page is shown');
    await click('.cc-sheet [data-ac-cardpage]');
    assert.equal(await ev(`${nav}.value`), '/deepal-companion-card', 'the card page');
    await ev(`${nav}.dispatchEvent(new CustomEvent('value-changed',{detail:{value:'/my/page'},bubbles:true,composed:true}))`);
    assert.equal(await ev(`${q('.rp-drop')}.hidden`), true, 'the device list is closed');
    assert.deepEqual(await ev(`(()=>{const n=${q('.rp-pill[data-unavailable]')};return n&&[n.querySelector('[data-rp-swap]')?.dataset.rpSwap,/Gone phone/.test(n.textContent),/No longer in Home Assistant/.test(n.textContent)]})()`), ['notify.gone_phone', true, true], 'an unavailable recipient is kept, named and marked');
    await click('.cc-sheet [data-rp-toggle]');
    assert.equal(await ev(`${R}.activeElement?.dataset.rpSearch !== undefined`), true, 'the search is focused');
    await page.keyboard.type('replacement');
    assert.equal(await ev(`[...${R}.querySelectorAll('.rp-drop .ac-phone')].filter(n => !n.hidden).length`), 1, 'search narrows the list');
    await page.keyboard.press('Enter'); await page.waitForTimeout(150);
    assert.equal(await ev(`${R}.querySelectorAll('.rp-pill').length`), 2);
    assert.match(await ev(`${q('.rp-count')}.textContent`), /^2 /);
    await ev(`${q('.rp-drop [data-rp-search]')}.focus()`); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    assert.equal(await ev(`${C}.sheetOpen && ${q('.rp-drop')}.hidden`), true, 'Escape closes the list, not the sheet');
    await click('.cc-sheet [data-rp-remove="notify.gone_phone"]');
    await click('.cc-sheet [data-ac="draft-save"]'); await page.waitForTimeout(300);
    const stored = await ev(`({ devices: window.localNotifications.ui.devices, url: window.localNotifications.ui.url })`);
    assert.deepEqual(stored, { devices: ['notify.replacement_phone'], url: '/my/page' });
  });

  await check('BF-014 BF-015', async () => {
    await size(768, 900);
    await ev(`window.localNotifications = { enabled: true, rules: [], ui: { on: true, devices: ['notify.replacement_phone'] } }`);
    await open('alerts', '.cc-sheet [data-ac-tab=rules]'); await click('.cc-sheet [data-ac-tab=rules]'); await click('.cc-sheet [data-ac-rule=charge_done]');
    const range = await ev(`(()=>{const r=${q('.cc-sheet [data-ac-field=thr]')};const set=v=>{r.value=v;r.dispatchEvent(new Event('input',{bubbles:true}));};set('100');const s=getComputedStyle(r);return {pad:s.paddingLeft+s.paddingRight,border:s.borderLeftWidth,p:r.style.getPropertyValue('--p')}})()`);
    assert.deepEqual(range, { pad: '0px0px', border: '0px', p: '100%' }, 'the slider track is the whole control');
    await ev(`${C}.closeSheet(false,false,true)`);
    for (const width of [480, 768, 1440]) {
      await size(width, 900);
      await open('alerts', '.cc-sheet [data-ac-tab=rules]'); await click('.cc-sheet [data-ac-tab=rules]'); await click('.cc-sheet [data-ac-rule=tires]');
      const rows = await ev(`[...${R}.querySelectorAll('.ac-two>.fld input')].map(i => { const r = i.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.width), Math.round(r.height)]; })`);
      const byTop = rows.filter(r => Math.abs(r[0] - rows[0][0]) < 40);
      assert(byTop.length >= 2, 'fields side by side at ' + width + ' ' + JSON.stringify(rows));
      assert(byTop.every(r => r.every((v, i) => Math.abs(v - byTop[0][i]) <= 1)), 'aligned at ' + width + ' ' + JSON.stringify(rows));
      await ev(`${C}.closeSheet(false,false,true)`);
    }
  });

  /* Review: the note under Charger Setup must never be drawn over the form (the canonical root was squeezed), also in Greek. */
  await check('BF-011 note', async () => {
    for (const width of [320, 390]) {
      await size(width);
      await open('charger-setup', '.cc-sheet .canon-note');
      await page.waitForFunction(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('.cl-mode')`); await settled(page, 400);
      await ev(`(()=>{const h=${q('.cc-sheet .canon')}.shadowRoot.querySelector('[data-open=mode]');if(h.getAttribute('aria-expanded')!=='true')h.click();})()`); await page.waitForTimeout(150);
      assert(await ev(`${q('.cc-sheet .canon')}.shadowRoot.querySelector('[data-f=mode]').offsetWidth > 0`), 'the mode step is open at ' + width);
      const box = await ev(`(()=>{const c=${q('.cc-sheet .canon')},r=c.shadowRoot,b=r.querySelector('.cl-box').getBoundingClientRect(),n=${q('.cc-sheet .canon-note')}.getBoundingClientRect();r.querySelectorAll('[data-f=mode] button').forEach((x,i)=>x.textContent=['Ανενεργό','Δοκιμαστική λειτουργία','Ζωντανά'][i]);
        const edge=r.querySelector('.cl-box').getBoundingClientRect().right;return {squeezed:Math.round(r.querySelector('.stage').getBoundingClientRect().bottom-c.getBoundingClientRect().bottom),over:Math.round(b.bottom-n.top),past:[...r.querySelectorAll('[data-f=mode] button')].filter(x=>x.getBoundingClientRect().right>edge+1||x.scrollWidth>x.clientWidth+1).length}})()`);
      assert(box.squeezed <= 1 && box.over <= 0 && box.past === 0, width + ' ' + JSON.stringify(box));
      await ev(`${C}.closeSheet(false,false,true)`);
    }
    for (const kind of ['maintenance', 'activity', 'tariffs', 'data', 'sessions', 'battery-history']) {
      await open(kind, '.cc-sheet .canon'); await settled(page, 500);
      const squeezed = await ev(`(()=>{const c=${q('.cc-sheet .canon')};return Math.round(c.shadowRoot.querySelector('.stage').getBoundingClientRect().height-c.getBoundingClientRect().height)})()`);
      assert(squeezed <= 1, kind + ' is squeezed by ' + squeezed);
      await ev(`${C}.closeSheet(false,false,true)`);
    }
  });

  /* Review: a unit letter must not translate the model name, and the unit itself still translates. */
  await check('I18N units', async () => {
    const out = await page.evaluate(async () => {
      const UI = window.__DEEPAL_COMPANION_UI, host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }); document.body.append(host);
      root.innerHTML = '<p>Deepal S05</p><p>deepal s05</p><p>30 s</p><p data-ha-name>x</p>';
      const hass = document.querySelector('deepal-companion-panel')._hass;
      const set = language => UI.context({ ...hass, language, locale: { ...hass.locale, language } }, {}, {}, {});
      UI.watchLanguage(root); set('el');
      for (let i = 0; i < 40 && !root.textContent.includes('δλ'); i++) await new Promise(done => setTimeout(done, 100));
      const text = [...root.querySelectorAll('p')].map(p => p.textContent); set('en'); host.remove();
      return { text, named: !!document.querySelector('deepal-companion-panel').shadowRoot.querySelector('.vehicle-title[data-ha-name]') };
    });
    assert.deepEqual(out.text.slice(0, 3), ['Deepal S05', 'deepal s05', '30 δλ']);
    assert.equal(out.named, true, 'the car name is never translated');
  });

  /* Review: no tile word is broken in two, in any language, at 320. */
  await check('BF-001 words', async () => {
    await size(320);
    const words = { el: ['Ωράριο', 'Στόχος', 'Πρόγραμμα', 'Service'], de: ['Zeitplan', 'Ziel', 'Plan', 'Service'], es: ['Horario', 'Objetivo', 'Plan', 'Revisión'], it: ['Orario', 'Obiettivo', 'Piano', 'Tagliando'], en: ['Timer', 'Target', 'Plan', 'Service'] };
    for (const [language, list] of Object.entries(words)) {
      const broken = await ev(`(()=>{const tiles=[...${R}.querySelectorAll('.ag-qa .qa')],list=${JSON.stringify(list)};return tiles.map((t,i)=>{const s=t.querySelector('.qa-s');s.textContent=list[i];const range=document.createRange();range.selectNodeContents(s);const lines=new Set([...range.getClientRects()].map(r=>Math.round(r.top))).size;return lines===1&&s.scrollWidth<=s.clientWidth+1&&range.getBoundingClientRect().width<=t.clientWidth?'':list[i]}).filter(Boolean)})()`);
      assert.deepEqual(broken, [], language + ' tile words fit');
    }
    await ev(`${C}.paint()`);
  });

  await check('BF-003 totals', async () => {
    await ev(`(()=>{const c=${C};window.__keepCharging=c.data.charging;c.data.charging={...c.data.charging,energy:204123.4,battery_estimated:1,priced:3,unpriced:1,cost:12345.67,total:1234};c.paint();})()`);
    try {
      for (const width of [320, 390, 768]) {
        await size(width);
        const split = await ev(`[...${R}.querySelectorAll('.w-sess .ss-n,.w-sess .ss-stat b small')].filter(n => { const r = document.createRange(); r.selectNodeContents(n); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size > 1 || n.getBoundingClientRect().right > n.closest('.ss-stat').getBoundingClientRect().right + 1; }).map(n => n.textContent)`);
        assert.deepEqual(split, [], 'sign, number and unit stay whole at ' + width);
      }
    } finally { await ev(`(()=>{const c=${C};c.data.charging=window.__keepCharging;c.paint();})()`); }
  });

  /* Review: coloured text reads on the light theme (about 4.5:1; never under 3:1). */
  await check('BF-004 light', async () => {
    await size(390);
    const light = { '--primary-text-color': '#212121', '--secondary-text-color': '#727272', '--card-background-color': '#ffffff', '--primary-background-color': '#fafafa', '--divider-color': 'rgba(0,0,0,.12)', '--rgb-primary-text-color': '33,33,33' };
    const theme = (accent, dark) => page.evaluate(([vars, accent, dark]) => {
      for (const [name, value] of Object.entries(vars)) if (dark) document.body.style.removeProperty(name); else document.body.style.setProperty(name, value);
      const panel = document.querySelector('deepal-companion-panel'), center = panel.shadowRoot.querySelector('deepal-companion-control-center');
      window.testHass.themes = { darkMode: dark }; panel.hass = { ...window.testHass }; panel.config = { ...panel.config, accent_color: accent };
      window.__DEEPAL_COMPANION_UI.applyPalette(panel, panel.config); center.paint();
    }, [light, accent, dark]);
    const worst = () => page.evaluate(() => {
      const parse = s => { let m = s.match(/^rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; } m = s.match(/^color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1]; } return [0, 0, 0, 0]; };
      const over = (f, b) => [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])).concat(1);
      const lum = c => { const v = c.slice(0, 3).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4); }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
      const root = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot, bad = [];
      for (const n of root.querySelectorAll('.lnk span,.chip,.chip-health span,.chip-attn span,.dock button,.cc-sheet .seg button,.cc-sheet .banner span,.hz-b,.ac-open small,.ac-open strong,.rp-add span,.ss-lnum small,.hz-ring b,.hz-ring small,.dk-seg>button,.dk-chip,.dk-pill,.dk-x small')) {
        if (!n.offsetWidth || !n.textContent.trim() || n.closest(':disabled')) continue;
        let e = n, layers = [], alpha = 1; while (e) { const s = getComputedStyle(e), bg = parse(s.backgroundColor); if (bg[3]) layers.push(bg); alpha *= Number(s.opacity); e = e.parentElement || e.getRootNode().host || null; }
        let back = [255, 255, 255, 1]; for (const layer of layers.reverse()) back = over(layer, back);
        const fg = parse(getComputedStyle(n).color), a = lum(over([fg[0], fg[1], fg[2], fg[3] * alpha], back)), b = lum(back), ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        if (ratio < 4.2) bad.push(ratio.toFixed(2) + ' ' + n.textContent.trim().slice(0, 20));
      }
      return [...new Set(bad)];
    });
    await ev(`window.localNotifications = { enabled: true, rules: [], ui: { on: true, devices: ['notify.gone_phone'] } }`);
    try {
      for (const accent of ['green', 'blue', 'coral']) {
        await theme(accent, false); await settled(page, 400);
        assert.deepEqual(await worst(), [], accent + ' overview');
        await open('alerts', '.cc-sheet [data-ac-tab=rules]');
        for (const tab of ['rules', 'delivery', 'quiet']) { await click('.cc-sheet [data-ac-tab=' + tab + ']'); await settled(page, 250); assert.deepEqual(await worst(), [], accent + ' ' + tab); }
        const cut = await ev(`[...${R}.querySelectorAll('.cc-sheet .dk-seg>button, .cc-sheet .seg button')].filter(b => b.offsetWidth && b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)`);
        assert.deepEqual(cut, [], 'no choice is cut');
        await ev(`${C}.closeSheet(false,false,true)`);
        await open('diagnostics', '.cc-sheet .hz-ring'); assert.deepEqual(await worst(), [], accent + ' health'); await ev(`${C}.closeSheet(false,false,true)`);
      }
    } finally { await theme('green', true); await settled(page, 300); }
  });

  await check('BF-016', async () => {
    for (const width of [320, 390]) {
      await size(width);
      await open('comfort', '.cc-sheet .se .dk-note');
      const note = await ev(`(()=>{const n=${q('.cc-sheet .se .dk-note')},b=n.getBoundingClientRect(),s=${q('.cc-sheet')}.getBoundingClientRect();return {text:n.textContent,style:getComputedStyle(n).fontStyle,inside:b.left>=s.left&&b.right<=s.right}})()`);
      assert.deepEqual(note, { text: 'Every new schedule starts from these values. Existing schedules do not change.', style: 'normal', inside: true }, 'the scope of the defaults is said in one upright line');
      await ev(`${C}.closeSheet(false,false,true)`);
    }
  });

  /* BF-004 rest: every visible text, icon and switch of the Sessions, Maintenance and Preconditioning workspaces and their
     editors reads in both schemes (WCAG AA: 4.5:1, large text and icons 3:1). Composited against the real backgrounds. */
  await check('BF-004 workspaces', async () => {
    const vars = { '--primary-text-color': '#212121', '--secondary-text-color': '#727272', '--card-background-color': '#ffffff', '--primary-background-color': '#fafafa', '--secondary-background-color': '#e5e5e5', '--divider-color': 'rgba(0,0,0,.12)', '--rgb-primary-text-color': '33,33,33', '--primary-color': '#03a9f4' };
    const theme = (accent, dark) => page.evaluate(async ([vars, accent, dark]) => {
      for (const [name, value] of Object.entries(vars)) if (dark) document.body.style.removeProperty(name); else document.body.style.setProperty(name, value);
      const panel = document.querySelector('deepal-companion-panel');
      window.testHass.themes = { darkMode: dark }; panel.hass = { ...window.testHass }; panel.config = { ...panel.config, accent_color: accent };
      window.__DEEPAL_COMPANION_UI.applyPalette(panel, panel.config); panel.shadowRoot.querySelector('deepal-companion-control-center').paint();
    }, [vars, accent, dark]);
    const scan = () => page.evaluate(contrastScan);
    await ev(`window.__keepMaint = window.pageMocks.maintenance_get; window.__keepPages = window.pageMocks.sessions_page;
      window.pageMocks.sessions_page = d => { const out = window.__keepPages(d); out.rows = out.rows.concat({ s: Date.now() - 3 * 86400000, dc: false, kwh: 7, pricing: { energy: 7.1, cost: null, free: false, source: 'charger' }, assignment: {} }, { s: Date.now() - 4 * 86400000, dc: true, kwh: 9, pricing: { energy: 9.1, cost: 4.5, free: false, source: 'charger' }, assignment: {} }); return out; };`);
    await ev(`window.pageMocks.maintenance_get = d => { const out = window.__keepMaint(d), base = out.items[0]; out.config = { ...out.config, notify: { ...out.config.notify, days: [30], km: [1000] } }; out.items = [base, ...['due_soon', 'overdue', 'setup_required'].map(status => ({ ...base, id: status, name: status, status }))]; return out; };`);
    const found = new Set();
    /* a window fades in while it opens (data-moving, UI.drawer): its colours are read when it has arrived, however slow the computer is */
    const arrived = () => page.waitForFunction(() => { const moving = root => [...root.querySelectorAll('*')].some(n => n.hasAttribute('data-moving') || (n.shadowRoot && moving(n.shadowRoot))); return !moving(document); }, null, { timeout: 8000 });
    const note = async where => { await settled(page, 350); await arrived(); for (const row of await scan()) found.add(where + ' | ' + row); };
    const canon = `${q('.cc-sheet .canon')}.shadowRoot`;
    try {
      await size(390);
      for (const [accent, dark] of [['green', false], ['blue', false], ['coral', false], ['green', true], ['blue', true], ['coral', true]]) {
        await theme(accent, dark);
        const tag = accent + (dark ? ' dark' : ' light');
        await open('sessions', '.cc-sheet[data-kind=sessions] .canon');
        await page.waitForFunction(`!!${canon}.querySelector('.charge-session')`, null, { timeout: 10000 });
        await note(tag + ' sessions');
        await ev(`${canon}.querySelector('[data-period="month"]')?.click()`); await note(tag + ' sessions month');
        await ev(`${canon}.querySelector('[data-session-view=table], #view-list-btn, [data-action="view-table"]')?.click()`); await note(tag + ' sessions table');
        await ev(`${canon}.querySelector('[data-action="edit-session"]')?.click()`); await note(tag + ' sessions editor');
        await ev(`${C}.closeSheet(false,false,true)`);
        for (const kind of ['maintenance', 'record', 'schedules', 'schedule-new', 'comfort', 'protection']) {
          await open(kind, '.cc-sheet');
          await settled(page, 500);
          await note(tag + ' ' + kind);
          if (kind === 'maintenance') for (const tab of [1, 2, 3]) { await ev(`${q('.cc-sheet .canon')}.shadowRoot.querySelectorAll('.mt .tabs button')[${tab}]?.click()`); await note(tag + ' maintenance tab ' + tab); }
          await ev(`${C}.closeSheet(false,false,true)`);
        }
      }
    } finally {
      await theme('green', true); await ev(`window.pageMocks.sessions_page = window.__keepPages; window.pageMocks.maintenance_get = window.__keepMaint`);
    }
    assert.equal(found.size, 0, 'weak contrast ;; ' + [...found].join(' ;; '));
  });

  await check('BF-004 card preview', async () => {
    await open('card', '.cc-sheet .canon');
    await page.waitForFunction(`!!${q('.cc-sheet .canon')}.shadowRoot.querySelector('deepal-companion-card')`, null, { timeout: 10000 });
    /* 49 % is the measured switch track (3.11:1 light / 4.14:1 dark, DEVELOPMENT_CHANGELOG 2026-12-10): the token
       was raised from 22 % so the off track stays visible in both themes. The preview must carry the card's values. */
    assert.deepEqual(await ev(`(()=>{const s=getComputedStyle(${q('.cc-sheet .canon')}.shadowRoot.querySelector('deepal-companion-card').shadowRoot.querySelector('ha-card'));return ['ink-keep','accent-keep','muted-keep','track-mix'].map(n=>s.getPropertyValue('--cp-'+n).trim())})()`), ['100%', '100%', '100%', '49%'], 'the preview is the real card');
  });

  /* BF-018: the chart hints name the input the device has, and follow a change. */
  await check('BF-018', async () => {
    const out = await page.evaluate(() => {
      const real = window.matchMedia, set = new Set(), listeners = new Set();
      window.matchMedia = query => /any-(pointer|hover)/.test(query) ? { media: query, get matches() { return set.has(query.replace(/[() ]/g, '').split(':').join(':')); }, addEventListener: (_, f) => listeners.add(f), removeEventListener: (_, f) => listeners.delete(f) } : real.call(window, query);
      try {
        const box = document.createElement('div'); box.innerHTML = window.__DEEPAL_COMPANION_UI.inputHint('T', 'M', 'B');
        const use = (...on) => { set.clear(); on.forEach(v => set.add(v)); [...listeners].forEach(f => f()); };
        use('any-pointer:coarse'); document.body.append(box);
        const seen = [box.textContent];
        use('any-pointer:fine', 'any-hover:hover'); seen.push(box.textContent);
        use('any-pointer:fine', 'any-hover:hover', 'any-pointer:coarse'); seen.push(box.textContent);
        use('any-pointer:fine', 'any-pointer:coarse'); seen.push(box.textContent);
        box.remove(); return { seen, left: listeners.size };
      } finally { window.matchMedia = real; }
    });
    assert.deepEqual(out, { seen: ['T', 'M', 'B', 'T'], left: 0 });
    await open('sessions', '.cc-sheet[data-kind=sessions] .canon');
    const canon = `${q('.cc-sheet .canon')}.shadowRoot`;
    await page.waitForFunction(`!!${canon}.querySelector('.energy-head p')`, null, { timeout: 10000 });
    assert.equal(await ev(`!!${canon}.querySelector('.energy-head p deepal-companion-input-hint[data-touch][data-both]')`), true, 'the bar hint follows the device');
    assert.equal(await ev(`!!${canon}.querySelector('.dc-chart-zoom deepal-companion-input-hint[data-touch][data-both]')`), true, 'the zoom hint follows the device');
  });

  /* BF-019: a language change repaints the persistent chrome (dock, header tabs, an open sheet's title) without a reload. */
  await check('BF-019', async () => {
    await size(390);
    const language = async code => {
      await page.evaluate(code => { const panel = document.querySelector('deepal-companion-panel'); panel.hass = { ...window.testHass, language: code, locale: { ...window.testHass.locale, language: code } }; }, code);
      const word = { el: 'Ρυθμίσεις', de: 'Einstellungen', en: 'Settings' }[code];
      await page.waitForFunction(word => window.__DEEPAL_COMPANION_UI.t('Settings') === word, word);
      await settled(page, 400);
    };
    const chrome = () => ev(`[...${R}.querySelectorAll('.dock button,.cc-tabs button')].map(b => b.textContent.trim())`);
    const wanted = () => ev(`(()=>{const t=window.__DEEPAL_COMPANION_UI.t;return ['Overview','Settings','Health','Overview','Settings','Health'].map(k=>t(k))})()`);
    const sorted = list => [...list].sort();
    try {
      for (const code of ['el', 'de', 'en']) {
        await language(code);
        assert.deepEqual(sorted(await chrome()), sorted(await wanted()), 'dock and tabs in ' + code);
      }
      /* built while Greek, then German: the case seen on the phone */
      await language('el');
      await page.evaluate(async () => { const panel = document.querySelector('deepal-companion-panel'); panel.render(); await panel.mount(); });
      await page.waitForFunction(`!!${q('.dock button')}`);
      await open('quiet', '.cc-sheet h2');
      await language('de');
      assert.deepEqual(sorted(await chrome()), sorted(await wanted()), 'built in Greek, switched to German');
      assert.equal(await ev(`${q('.cc-sheet h2')}.textContent`), await ev(`window.__DEEPAL_COMPANION_UI.t('Quiet hours')`), 'the open sheet title');
      assert.equal(await ev(`${P}.shadowRoot.querySelector('[data-action=menu]').getAttribute('aria-label')`), await ev(`window.__DEEPAL_COMPANION_UI.t('Menu')`));
    } finally { await language('en'); }
  });

  await ev(`window.localNotifications = ${JSON.stringify(saved || {})}`);
  await size(1280, 900);
  assert.equal(await ev('(window.serviceCalls||[]).length'), commands0, 'no vehicle or charger command was sent');
  assert.equal(failures.length, 0, 'iPhone defect checks\n' + failures.join('\n'));
  await require('./test_keyboard_viewport.cjs')(page); /* the on-screen keyboard in a popup (fake visual viewport) */
  console.log('IOS_DEFECTS: all checks passed');
};
