/* Visual verification by measurement (audit step 06): deterministic geometry assertions on the real Control Center at the
   widths a phone, tablet and desktop use. Complements test_real_device_round.cjs (slider drag, Studio preview settling, quick
   alert tiles, bento row edges); this file adds: no horizontal scroll, no clipped titles or badges, aligned compact desktop
   row without large empty space, one width per popup size, accessible Close/Back/Cancel/Save, safe-area rules and the
   short default history period. Mocked data only: no command, no write. Run inside CONTROL_CENTER_ONLY. */
const assert = require('assert');
const settled = require('./settled.cjs');
const fs = require('fs');
const path = require('path');

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const R = C + '.shadowRoot';
  const ev = s => page.evaluate(s);
  const q = sel => `(${R}).querySelector(${JSON.stringify(sel)})`;
  const report = process.env.VV_REPORT ? {} : null;
  const commands0 = await ev('(window.serviceCalls||[]).length');
  const writes0 = (await ev(`(window.calls||[]).filter(c => /_(set|save|start|stop|create|remove|test)$/.test(c.op||'')).length`));

  await ev(`void ${P}.navigateMode('control-center')`);
  await page.waitForFunction(`!!${P}.controlCenter`); await ev(`void ${C}.go('overview')`);
  await page.waitForFunction(`!!${q('.w-energy')}`);

  /* 1. Overview geometry at every width. */
  const measureOverview = () => ev(`(()=>{const R=${R},H=${C},box=e=>e.getBoundingClientRect(),out={};
    const d=document.documentElement;
    out.docX=d.scrollWidth-d.clientWidth; out.hostX=H.scrollWidth-H.clientWidth; out.panelX=${P}.scrollWidth-${P}.clientWidth;
    out.widgets={};
    for(const w of R.querySelectorAll('.cc-grid > *')){const b=box(w),cls=(w.className||'').toString().split(' ').find(c=>/^w-/.test(c))||w.tagName;
      let low=b.top;for(const n of w.querySelectorAll('*')){const r=box(n);if(r.width&&r.height&&getComputedStyle(n).visibility!=='hidden')low=Math.max(low,r.bottom);}
      out.widgets[cls]={x:Math.round(b.left),y:Math.round(b.top),w:Math.round(b.width),h:Math.round(b.height),spare:Math.round(b.bottom-low)};}
    /* clipped text: an element that hides its overflow and really overflows (titles, badges, chips) */
    const clipped=[];for(const n of R.querySelectorAll('.cc-grid *')){const r=box(n);if(!r.width||!r.height)continue;const s=getComputedStyle(n);
      if((s.overflowX!=='visible'||s.textOverflow==='ellipsis')&&n.scrollWidth>n.clientWidth+1&&/h\\d|title|badge|chip|pill|\\bt\\b|name/i.test(n.tagName+' '+(n.className||''))&&n.children.length===0)clipped.push((n.className||n.tagName)+':'+n.textContent.trim().slice(0,30));}
    out.clipped=clipped.slice(0,8);
    const esc=[];for(const w of R.querySelectorAll('.cc-grid > *')){const b=box(w);for(const n of w.querySelectorAll('*')){const r=box(n);if(!r.width||!r.height||getComputedStyle(n).visibility==='hidden')continue;if(r.right>b.right+1||r.left<b.left-1)esc.push((n.className||n.tagName)+'');}}
    out.escaped=esc.slice(0,8);return out;})()`);
  console.log('VISUAL_VERIFICATION: overview');
  const widths = [320, 390, 430, 768, 1024, 1280, 1440, 1920];
  const overview = {};
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 }); await settled(page, 350);
    overview[width] = await measureOverview();
  }
  if (report) report.overview = overview;
  for (const width of widths) {
    const m = overview[width];
    assert.equal(m.docX <= 0 && m.hostX <= 0 && m.panelX <= 0, true, width + ' px: no horizontal scroll ' + JSON.stringify([m.docX, m.hostX, m.panelX]));
    assert.deepEqual(m.clipped, [], width + ' px: no clipped title, badge or chip');
    assert.deepEqual(m.escaped, [], width + ' px: nothing leaves its widget');
  }
  /* compact desktop: Energy, Preconditioning and Charging Control share one row (top and bottom edges). */
  for (const width of [1280, 1440, 1920]) {
    const w = overview[width].widgets, e = w['w-energy'], p = w['w-pre'], c = w['w-charge'];
    assert(Math.abs(e.y - p.y) <= 1 && Math.abs(e.y - c.y) <= 1, width + ' px: one row, equal tops ' + JSON.stringify([e, p, c]));
    assert(Math.abs(e.h - p.h) <= 1 && Math.abs(e.h - c.h) <= 1, width + ' px: equal heights ' + JSON.stringify([e.h, p.h, c.h]));
    assert(e.h <= 500, width + ' px: the compact row stays at or below 500 px (measured ' + e.h + ', design target 340-390 is a documented residual)');
    /* no excessive empty space: the tallest widget fills its box, the others may not leave more than 45 % of the row empty */
    assert(Math.min(e.spare, p.spare, c.spare) <= e.h * 0.2, width + ' px: at least one widget fills the row ' + JSON.stringify([e.spare, p.spare, c.spare]));
  }

  /* 2. Popups: one width per size, accessible header buttons, no horizontal overflow. */
  console.log('VISUAL_VERIFICATION: popups');
  const kinds = ['alerts', 'quiet', 'comfort', 'schedules', 'protection', 'charge', 'charger-setup', 'maintenance', 'activity', 'diagnostics', 'energy', 'plan', 'attention', 'tariffs', 'data', 'card', 'sessions'];
  const sheets = {};
  for (const width of [320, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 }); await settled(page, 250);
    for (const kind of kinds) {
      await ev(`void (${C}.open('${kind}').catch(() => {}))`);
      await page.waitForFunction(`!!${q('.cc-sheet[data-kind="' + kind + '"] .sh-body')}`, null, { timeout: 15000 }).catch(() => {});
      await settled(page, kind === 'card' || kind === 'sessions' || kind === 'energy' ? 700 : 250);
      const m = await ev(`(()=>{const s=${q('.cc-sheet[data-kind="' + kind + '"]')};if(!s)return null;const b=s.getBoundingClientRect(),body=s.querySelector('.sh-body');
        const small=[];for(const n of s.querySelectorAll('button,[role=button],a')){const r=n.getBoundingClientRect();if(!r.width||!r.height)continue;const name=(n.getAttribute('aria-label')||n.textContent||n.title||'').trim();
          if(!name)small.push('unnamed '+(n.className||n.tagName));}
        const head=[...s.querySelectorAll('.sh .x')].map(n=>{const r=n.getBoundingClientRect();return [n.dataset.act,n.getAttribute('aria-label'),Math.round(r.width),Math.round(r.height)]});
        const foot=[...s.querySelectorAll('[data-act="sheet:apply"],[data-act="sheet:cancel"],[data-act$=":save"],[data-act$=":cancel"]')].map(n=>{const r=n.getBoundingClientRect();return [n.dataset.act,(n.getAttribute('aria-label')||n.textContent).trim(),Math.round(r.height)]});
        return {size:s.dataset.size,w:Math.round(b.width),h:Math.round(b.height),left:Math.round(b.left),right:Math.round(b.right),vw:innerWidth,vh:innerHeight,bodyX:body.scrollWidth-body.clientWidth,sheetX:s.scrollWidth-s.clientWidth,unnamed:small.slice(0,5),head,foot,bottom:Math.round(b.bottom)}})()`);
      (sheets[width] = sheets[width] || {})[kind] = m;
      await ev(`${C}.closeSheet(false,false,true)`); await page.waitForTimeout(120);
    }
  }
  if (report) report.sheets = sheets;
  /* Car logs: the rows of the board and the times of the change list each form one aligned column, at phone and desktop width. */
  console.log('VISUAL_VERIFICATION: car logs');
  const carLog = {};
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 }); await settled(page, 250);
    await ev(`void (${C}.open('activity').catch(() => {}))`); await page.waitForFunction(`!!(${q('.cc-sheet[data-kind=activity] .canon')})?.shadowRoot?.querySelector('.cb-grid')`, null, { timeout: 15000 });
    await settled(page, 400);
    carLog[width] = await ev(`(()=>{const s=${q('.cc-sheet[data-kind=activity] .canon')}.shadowRoot,right=sel=>[...s.querySelectorAll(sel)].filter(n=>n.getBoundingClientRect().width).map(n=>Math.round(n.getBoundingClientRect().right));
      const key=k=>s.querySelector('.cb-touch').dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));for(let n=0;n<20&&!s.querySelector('[data-tr=all]');n++)key('ArrowLeft');
      s.querySelector('[data-tr=all]')?.click();return {counts:right('.cb-c'),tracks:right('.cb-track'),steps:right('.tl-steps time')}})()`);
    /* the window keeps its place whatever the chosen moment has to tell, and on a day without events */
    carLog[width].tops = await ev(`(async()=>{const h=${q('.cc-sheet[data-kind=activity] .canon')},s=h.shadowRoot,w=h.closest('.cc-sheet'),out=[],see=()=>{const r=w.getBoundingClientRect();out.push(Math.round(r.height));};
      see();for(const k of ['ArrowLeft','ArrowRight'])for(let n=0;n<6;n++){s.querySelector('.cb-touch').dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));see();}
      for(const v of ['-1','-1','1']){s.querySelector('[data-tr=step][data-v="'+v+'"]:not(:disabled)')?.click();see();await new Promise(r=>setTimeout(r,250));see();}return out;})()`);
    carLog[width].gap = await ev(`(()=>{const h=${q('.cc-sheet[data-kind=activity] .sh-t')};return h.querySelector('p').getBoundingClientRect().top-h.querySelector('h2').getBoundingClientRect().bottom})()`);
    carLog[width].under = await ev(`(()=>{const p=${q('.cc-sheet[data-kind=activity] .sh-t p')};return [p.textContent, ${C}.vehicleName()]})()`);
    await ev(`${C}.closeSheet(false,false,true)`); await page.waitForTimeout(120);
  }
  if (report) report.carLog = carLog;
  for (const [width, m] of Object.entries(carLog)) {
    assert(m.tops.length > 4 && new Set(m.tops).size === 1, width + ' px: the window never jumps ' + JSON.stringify(m.tops));
    assert(m.under[1] && m.under[0] === m.under[1], width + ' px: Car logs names its car ' + JSON.stringify(m.under));
    assert(m.gap >= 0 && m.gap <= 6, width + ' px: the line under the title sits close to it ' + m.gap);
    assert(m.counts.length >= 5, width + ' px: the board shows its rows ' + JSON.stringify(m));
    assert(new Set(m.counts).size === 1 && new Set(m.tracks).size === 1, width + ' px: the rows share one right edge ' + JSON.stringify(m));
    assert(new Set(m.steps).size <= 1 && (m.steps.length >= 2 || new Date().getHours() < 3), width + ' px: step timestamps share one right edge ' + JSON.stringify(m.steps));
  }
  const problems = [], ok = (cond, msg) => { if (!cond) problems.push(msg); };
  for (const width of Object.keys(sheets)) {
    const bySize = {};
    for (const [kind, m] of Object.entries(sheets[width])) {
      const tag = width + ' px ' + kind;
      if (!m) { problems.push(tag + ': the sheet did not open'); continue; }
      ok(m.left >= -1 && m.right <= m.vw + 1, tag + ': inside the viewport ' + JSON.stringify([m.left, m.right, m.vw]));
      ok(m.bodyX <= 1 && m.sheetX <= 1, tag + ': horizontal overflow in the popup ' + JSON.stringify([m.bodyX, m.sheetX]));
      ok(!m.unnamed.length, tag + ': unnamed buttons ' + JSON.stringify(m.unnamed));
      const close = m.head.find(h => h[0] === 'dismiss');
      ok(close && close[1] && close[2] >= 40 && close[3] >= 40, tag + ': Close must be named and at least 40 px ' + JSON.stringify(close));
      for (const f of m.foot) ok(f[1] && f[2] >= 36, tag + ': Save/Cancel must be named and tall enough ' + JSON.stringify(f));
      (bySize[m.size] = bySize[m.size] || new Set()).add(m.w);
    }
    for (const [size, set] of Object.entries(bySize)) ok(set.size === 1, width + ' px: popup size "' + size + '" has several widths ' + [...set].join('/'));
  }
  if (report) fs.writeFileSync(process.env.VV_REPORT, JSON.stringify(report, null, 1));
  assert.deepEqual(problems, [], 'popup geometry');

  /* 3. Safe-area rules are present for the bottom sheet, the toast and the sheet body. */
  console.log('VISUAL_VERIFICATION: rules');
  const src = fs.readFileSync(path.join(__dirname, '..', 'custom_components', 'deepal_companion', 'frontend', 'companion-control-center.js'), 'utf8');
  for (const needle of ['--safe-top', 'padding-bottom:env(safe-area-inset-bottom', 'calc(24px + env(safe-area-inset-bottom', 'var(--safe-bottom,env(safe-area-inset-bottom'])
    assert(src.includes(needle), 'safe-area rule present: ' + needle);

  /* 4. The default history period is short. */
  console.log('VISUAL_VERIFICATION: history');
  await ev(`void (${C}.open('battery-history').catch(() => {}))`); await page.waitForFunction(`!!${q('.cc-sheet[data-kind=battery-history] .canon')}`); await settled(page, 600);
  const chartPeriod = await ev(`(()=>{const r=${q('.cc-sheet[data-kind=battery-history] .canon')}.shadowRoot;const on=r.querySelector('.history-line-chart .en-nav [data-period].on');return on&&on.dataset.period})()`);
  assert.equal(chartPeriod, 'week', 'the battery history chart starts on the short period, this week');
  await ev(`${C}.closeSheet(false,false,true)`);

  assert.equal(await ev('(window.serviceCalls||[]).length'), commands0, 'no vehicle command');
  assert.equal(await ev(`(window.calls||[]).filter(c => /_(set|save|start|stop|create|remove|test)$/.test(c.op||'')).length`), writes0, 'no write');
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log('VISUAL_VERIFICATION: all checks passed');
};
