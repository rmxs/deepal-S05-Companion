/* Charging Sessions / All Sessions: the period statistics navigation on a phone. Opens the real popup through the
   Control Center (the production path: mountSessionsWorkspace -> showHistory -> costFrame -> attachHistoryEditor) and
   measures the three states at 320, 375, 390, 430 and 1280 px:
     A  Weekly | Monthly | Custom, then Previous | label | Next
     B  the compact editor (From, To, check, cross) and nothing else
     C  the applied range row with Edit and one day count
   Every backend answer is mocked; nothing is sent to the vehicle or the charger. Screenshots go to
   screenshots/sessions-period/. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const R = C + '.shadowRoot';
  const q = sel => `${R}.querySelector(${JSON.stringify(sel)})`;
  const S = q('.cc-sheet .canon') + '.shadowRoot';
  const ev = s => page.evaluate(s);
  const OUT = path.resolve(__dirname, '../screenshots/sessions-period');
  if (process.env.TEST_PICTURES) fs.mkdirSync(OUT, { recursive: true });

  const measure = () => ev(`(() => {
    const r = ${S}, nav = r.querySelector('.cost-period');
    if (!nav) return { missing: true };
    const host = nav.parentElement, cs = getComputedStyle(host);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const box = n => { const b = n.getBoundingClientRect(); return { x: +b.left.toFixed(1), y: +b.top.toFixed(1), w: +b.width.toFixed(1), h: +b.height.toFixed(1), right: +b.right.toFixed(1) }; };
    const seg = nav.querySelector('.seg'), segs = seg ? [...seg.querySelectorAll('button')].map(box) : [];
    const editor = nav.querySelector('.dr-editor'), row = nav.querySelector('.dr-row'), steps = nav.querySelector('.cost-steps');
    const counts = [...nav.querySelectorAll('*')].filter(n => !n.children.length && /days? selected/.test(n.textContent || '')).length;
    return {
      nav: box(nav), hostW: +(host.clientWidth - pad).toFixed(1), seg: seg ? box(seg) : null, segs,
      steps: steps ? box(steps) : null, editor: editor ? box(editor) : null, row: row ? box(row) : null,
      fields: editor ? [...editor.querySelectorAll('.dr-box')].map(box) : [],
      acts: editor ? [...editor.querySelectorAll('.dr-btn')].map(box) : [],
      states: [!!steps, !!editor, !!row].filter(Boolean).length, counts,
      overflow: nav.scrollWidth - nav.clientWidth, editIcon: !!nav.querySelector('[data-dr-edit] svg'),
      kpi: r.querySelector('[data-kpi=energy]')?.textContent || '', chart: !!r.querySelector('.energy-chart'),
    };
  })()`);

  const shot = async (name) => {
    if (!process.env.TEST_PICTURES) return; /* pictures only on request, see picture.cjs */
    const rect = await ev(`(() => { const s = ${q('.cc-sheet')}; if (!s) return null; const b = s.getBoundingClientRect(); return { x: Math.max(0, Math.round(b.left)), y: Math.max(0, Math.round(b.top)), width: Math.round(Math.min(b.width, innerWidth - Math.max(0, b.left))), height: Math.round(Math.min(b.height, innerHeight - Math.max(0, b.top))) }; })()`);
    if (!rect || rect.width < 10 || rect.height < 10) return;
    await page.screenshot({ path: path.join(OUT, name + '.png'), clip: rect });
  };

  const day = n => ev(`(() => { const d = new Date(), DR = window.__DEEPAL_COMPANION_DATE_RANGE; return DR.iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ${n}))); })()`);
  const from = await day(5), to = await day(0);

  await ev(`${C}.closeSheet(false,false,true)`);
  const report = [];
  for (const width of [320, 375, 390, 430, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(200);
    await ev(`void ${C}.open('sessions')`);
    await page.waitForFunction(`!!${S}.querySelector('.cost-period [data-cost-period="custom"]')`, null, { timeout: 20000 });
    await page.waitForTimeout(400);

    /* A: a preset, so the step row is the only state under the selector */
    await ev(`${S}.querySelector('[data-cost-period="7"]')?.click()`);
    await page.waitForFunction(`!!${S}.querySelector('.cost-period .cost-steps') && !${S}.querySelector('.cost-period .dr-editor')`, null, { timeout: 15000 });
    await page.waitForTimeout(250);
    const a = await measure();
    await shot(width + '-a-preset');

    /* B: Custom opens the shared editor; the applied row and the step row are gone */
    await ev(`${S}.querySelector('[data-cost-period="custom"]').click()`);
    await page.waitForFunction(`!!${S}.querySelector('.cost-period .dr-editor')`, null, { timeout: 15000 });
    await ev(`(() => { const f = ${S}.querySelector('.cost-period .dr-editor'), set = (sel, v) => { const n = f.querySelector(sel); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }; set('[data-from]', ${JSON.stringify(from)}); set('[data-to]', ${JSON.stringify(to)}); })()`);
    await page.waitForTimeout(200);
    const b = await measure();
    await shot(width + '-b-editor');

    /* C: Apply; the row and one day count replace the editor, and the chart and the KPI read the new window */
    const callsBefore = await ev(`(window.calls || []).filter(c => c.op === 'charging_dashboard').length`);
    await ev(`${S}.querySelector('.cost-period .dr-editor [data-apply]').click()`);
    await page.waitForFunction(`!!${S}.querySelector('.cost-period .dr-row') && !${S}.querySelector('.cost-period .dr-editor')`, null, { timeout: 20000 });
    await page.waitForTimeout(600);
    const c = await measure();
    const callsAfter = await ev(`(window.calls || []).filter(c => c.op === 'charging_dashboard').length`);
    await shot(width + '-c-applied');
    report.push({ width, a, b, c, callsBefore, callsAfter });

    await ev(`${C}.closeSheet(false,false,true)`);
    await page.waitForTimeout(150);
  }

  for (const { width, a, b, c, callsBefore, callsAfter } of report) {
    const tag = ' at ' + width + ' px';
    assert.ok(!a.missing && !b.missing && !c.missing, 'the period navigation is mounted' + tag);
    /* the selector is one full-width row of three equal segments, and the state under it is full width too */
    assert(Math.abs(a.nav.w - a.hostW) <= 1, 'the period selector uses the full content width' + tag + ' ' + JSON.stringify(a));
    assert.equal(a.segs.length, 3, 'three segments' + tag);
    if (width < 640) assert(Math.abs(a.seg.w - a.nav.w) <= 1, 'the segmented control is full width' + tag + ' ' + JSON.stringify(a.seg));
    else assert(a.seg.w >= 300 && a.seg.w <= 421, 'a wide screen keeps the selector a control, not a banner' + tag + ' ' + JSON.stringify(a.seg));
    assert(Math.max(...a.segs.map(s => s.w)) - Math.min(...a.segs.map(s => s.w)) <= 1, 'the three segments are equal' + tag + ' ' + JSON.stringify(a.segs));
    if (width < 640) assert(Math.abs(a.steps.w - a.nav.w) <= 1, 'the step row is full width' + tag + ' ' + JSON.stringify(a.steps));
    else assert(a.steps.w >= 300 && a.steps.w <= 521, 'a wide screen keeps the step row a control' + tag + ' ' + JSON.stringify(a.steps));
    assert.equal(a.states, 1, 'one state under the selector' + tag);
    assert.equal(a.counts, 0, 'no day count in the preset state' + tag);
    assert(a.overflow <= 1, 'nothing overflows the navigation' + tag + ' ' + a.overflow);
    /* the editor: one full-width row, two equal fields, two equal 44 px actions, one day count */
    assert.equal(b.states, 1, 'the editor is the only state' + tag + ' ' + JSON.stringify({ steps: b.steps, row: b.row }));
    assert(Math.abs(b.editor.w - b.nav.w) <= 1, 'the editor is full width' + tag + ' ' + JSON.stringify(b.editor));
    assert.equal(b.fields.length, 2, 'two date fields' + tag);
    assert(Math.abs(b.fields[0].w - b.fields[1].w) <= 1, 'the date fields are equal' + tag + ' ' + JSON.stringify(b.fields));
    assert.equal(b.acts.length, 2, 'two action buttons' + tag);
    assert(b.acts.every(x => Math.abs(x.w - 44) <= 1 && Math.abs(x.h - 44) <= 1), 'the actions are 44 px targets' + tag + ' ' + JSON.stringify(b.acts));
    assert(Math.abs(b.acts[0].w - b.acts[1].w) <= 1 && Math.abs(b.acts[0].h - b.acts[1].h) <= 1, 'the actions are equal' + tag);
    const heights = [...b.fields, ...b.acts].map(x => x.h), tops = [...b.fields, ...b.acts].map(x => x.y);
    assert(Math.max(...heights) - Math.min(...heights) <= 1, 'all four controls share one height' + tag + ' ' + JSON.stringify(heights));
    assert(Math.max(...tops) - Math.min(...tops) <= 1, 'all four controls share one line' + tag + ' ' + JSON.stringify({ tops, heights, fields: b.fields, acts: b.acts }));
    assert.equal(b.counts, 1, 'one day count in the editor' + tag);
    assert(b.overflow <= 1, 'nothing overflows the editor' + tag + ' ' + b.overflow);
    /* the applied range: full-width row, the shared edit icon, one day count, and the data follows the new window */
    assert.equal(c.states, 1, 'the applied row is the only state' + tag);
    assert(Math.abs(c.row.w - c.nav.w) <= 1, 'the applied row is full width' + tag + ' ' + JSON.stringify(c.row));
    assert.equal(c.counts, 1, 'one day count in the applied state' + tag);
    assert(c.editIcon, 'the applied row uses the shared edit icon' + tag);
    assert(c.overflow <= 1, 'nothing overflows the applied row' + tag + ' ' + c.overflow);
    assert(callsAfter > callsBefore, 'Apply reads the new period' + tag + ' ' + callsBefore + ' -> ' + callsAfter);
    assert(c.chart && c.kpi.length > 0, 'the chart and the KPI stay after Apply' + tag + ' ' + JSON.stringify({ chart: c.chart, kpi: c.kpi }));
  }
  console.log('SESSIONS_PERIOD_NAV ' + JSON.stringify(report.map(r => ({ width: r.width, nav: r.a.nav.w, segs: r.a.segs.map(s => s.w), fields: r.b.fields.map(f => f.w), acts: r.b.acts.map(x => x.w + 'x' + x.h), counts: [r.a.counts, r.b.counts, r.c.counts], calls: [r.callsBefore, r.callsAfter] }))));
};
