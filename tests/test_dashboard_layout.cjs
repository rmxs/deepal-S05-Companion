const assert = require('assert');
/* Inline dashboard customization: real pointer interaction, not array edits.
   Run: LAYOUT_ONLY=1 node tests/test_browser.cjs */
module.exports = async page => {
  const R = "document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center').shadowRoot";
  const FACTORY = ['kpis', 'agenda', 'energy', 'precondition', 'charging', 'sessions', 'activity', 'alerts', 'maintenance'];
  const order = () => page.evaluate(`[...${R}.querySelectorAll('.cc-grid > [data-widget]')].map(node => node.dataset.widget)`);
  /* The saved order also carries the slot of a widget that is not rendered (Vehicle location is off in this fixture):
     that slot is what keeps its place for when the feature is switched on, so the saved order is compared on the
     widgets that are shown. */
  const shown = list => (list || []).filter(id => FACTORY.includes(id));
  const rect = selector => page.evaluate(`(() => { const r = ${R}.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x: r.x, y: r.y, w: r.width, h: r.height}; })()`);
  const click = selector => page.evaluate(`(${R}).querySelector(${JSON.stringify(selector)}).click()`);
  const visible = selector => page.evaluate(`(() => { const node = (${R}).querySelector(${JSON.stringify(selector)}); return !!node && !node.hidden && node.getClientRects().length > 0; })()`);
  const center = selector => page.evaluate(`(() => { const r = (${R}).querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x: r.x + r.width / 2, y: r.y + r.height / 2}; })()`);

  async function mount() {
    await page.evaluate(async () => {
      const panel = document.querySelector('deepal-companion-panel');
      panel.render();
      await panel.mount();
    });
    await page.waitForFunction(`!!(${R}).querySelector('.cc-grid')`);
  }
  async function enter() {
    await click('[data-act="view:settings"]'); assert.equal(await visible('.cc-customize'), false, 'Settings has nothing to customize');
    await click('[data-act="view:overview"]'); await page.waitForFunction(`!!(${R}).querySelector('.cc-grid')`);
    assert.equal(await visible('.cc-customize'), true, 'the Overview shows its own customization icon');
    assert.equal(await page.evaluate(`!!(${R}).querySelector('[data-act="menu-toggle"], .cc-menu')`), false, 'no extra hamburger is added next to Home Assistant\'s own menu');
    await click('[data-act="customize"]');
    await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 9`);
    assert.equal(await visible('.cc-editbar'), true, 'the editing toolbar is shown');
    assert.equal(await page.evaluate(() => location.hash), '#control-center', 'customizing stays inside the Overview');
  }
  async function grab(handleSelector, target, steps = 16, scroll = true) {
    if (scroll) {
      await page.evaluate(`(${R}).querySelector(${JSON.stringify(handleSelector)}).scrollIntoView({ block: 'center', behavior: 'instant' })`);
      await page.waitForTimeout(60);
    }
    const from = await center(handleSelector);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 2, from.y + 2);
    await page.mouse.move(target.x, target.y, { steps });
  }
  async function leaveEdit() {
    if (await page.evaluate(`!!(${R}).querySelector('.cc-editbar') && !(${R}).querySelector('.cc-editbar').hidden`)) {
      await click('[data-edit-act="cancel"]');
      await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
    }
  }

  /* A fresh user: no saved layout, the 2.1.0 dashboard and its order. */
  await page.evaluate(() => { window.layoutValue = null; window.failLayoutSave = false; });
  await mount();
  assert.deepEqual(await order(), FACTORY, 'a new user sees the factory order');
  assert.equal(await page.evaluate(`(${R}).querySelectorAll('.drag-handle').length`), 0, 'no handles outside customization');
  assert.equal(await page.evaluate(`(${R}).querySelectorAll('.edit-slot').length`), 0, 'no placeholder outside customization');

  assert.equal(await page.evaluate(() => window.Sortable === undefined), true, 'the drag engine is not loaded before customization is opened');
  await enter();
  assert.equal(await page.evaluate(() => !!window.Sortable && window.Sortable.version), '1.15.7', 'one pinned drag engine is loaded on demand');
  assert.deepEqual(await order(), FACTORY, 'customization starts from the saved order');
  assert.equal(await page.evaluate(`(${R}).querySelector('[data-widget="kpis"] .drag-handle') !== null`), true, 'every widget carries its corner handle');

  /* Mouse drag: Charging Sessions above Energy Insights, with the real pointer. */
  const energy = await rect('[data-widget="energy"]');
  const target = { x: energy.x + Math.min(60, energy.w / 3), y: Math.max(energy.y + 24, 88) };
  await grab('[data-drag="sessions"]', target, 16, false);
  const during = await page.evaluate(`({ lifted: !!(${R}).querySelector('.cc-drag-ghost'), slots: (${R}).querySelectorAll('.cc-drag-slot').length })`);
  assert.equal(during.lifted, true, 'the grabbed widget is lifted');
  assert.equal(during.slots, 1, 'exactly one drop placeholder exists');
  /* The floating copy is the whole widget, not an empty frame: its own title, value and chart travel with it. */
  const ghostContent = await page.evaluate(`(() => { const g = (${R}).querySelector('.cc-drag-ghost'); if (!g) return null;
    return { text: g.textContent.trim().length, icons: g.querySelectorAll('ha-icon').length, marks: g.querySelectorAll('svg path, svg rect, svg polyline, svg circle').length,
      shares: g.classList.contains('w') || g.classList.contains('kpis'), tone: !!g.dataset.tone }; })()`);
  assert.ok(ghostContent && ghostContent.text > 20, 'the floating copy keeps the widget text: ' + JSON.stringify(ghostContent));
  assert.ok(ghostContent.marks > 0 || ghostContent.icons > 0, 'the floating copy keeps its icons and chart marks: ' + JSON.stringify(ghostContent));
  assert.equal(await page.evaluate(`(() => { const g = (${R}).querySelector('.cc-drag-ghost'); return !!g && getComputedStyle(g).pointerEvents; })()`), 'none', 'the floating copy never takes a tap');
  const lifted = await page.evaluate(`(() => { const el = (${R}).querySelector('.cc-drag-ghost'); if (!el) return null; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), scale: s.scale, opacity: s.opacity, pos: s.position, left: el.style.left, top: el.style.top, transform: el.style.transform, translate: el.style.translate, parent: el.parentElement.className, grid: (${R}).querySelector('.cc-grid').getBoundingClientRect().x }; })()`);
  const windowBox = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  assert.ok(lifted && lifted.x >= 0 && lifted.y >= 0 && lifted.x + lifted.w <= windowBox.w + 1 && lifted.y + lifted.h <= windowBox.h + 1,
    'the lifted widget stays fully inside the window while it follows the pointer: ' + JSON.stringify({ lifted, windowBox }));
  /* Solid, not see-through: the floating card paints its own opaque surface under the tone gradient, so no widget behind
     it is visible. The old 5 % transparency is gone too. */
  const ghostPaint = await page.evaluate(`(() => { const g = (${R}).querySelector('.cc-drag-ghost'); if (!g) return null; const s = getComputedStyle(g);
    const c = (s.backgroundColor.match(/[\\d.]+/g) || []).map(Number); return { alpha: c.length > 3 ? c[3] : 1, image: s.backgroundImage, opacity: s.opacity, scale: s.scale }; })()`);
  assert.equal(ghostPaint.alpha, 1, 'the floating card paints an opaque surface: ' + JSON.stringify(ghostPaint));
  assert.equal(ghostPaint.opacity, '1', 'the floating card is fully opaque');
  assert.ok(/gradient/.test(ghostPaint.image), 'the floating card keeps the widget tone gradient: ' + JSON.stringify(ghostPaint));
  assert.equal(ghostPaint.scale === '1' || ghostPaint.scale === 'none', true, 'a normal widget is lifted at its own size on the wide layout: ' + JSON.stringify(ghostPaint));
  /* A data repaint while dragging must not rebuild the Overview. */
  await page.evaluate(`(${R}).host.paint()`);
  assert.equal(await page.evaluate(`!!(${R}).querySelector('.cc-drag-ghost')`), true, 'a repaint during a drag keeps the gesture');
  await page.mouse.up();
  await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);
  assert.equal(await page.evaluate(`(${R}).querySelectorAll('.cc-drag-slot').length`), 0, 'the placeholder is removed after the drop');
  await page.waitForTimeout(320);
  const settled = await page.evaluate(`(() => { const el = (${R}).querySelector('[data-widget="sessions"]'), r = el.getBoundingClientRect(), s = getComputedStyle(el);
    return { inGrid: el.parentElement.classList.contains('cc-grid'), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
      opacity: s.opacity, position: s.position, filter: s.filter, transform: s.transform, lifted: el.classList.contains('cc-drag-slot') || el.classList.contains('cc-drag-chosen') || el.classList.contains('sortable-fallback'), animations: el.getAnimations().length }; })()`);
  assert.equal(settled.inGrid && settled.position !== 'fixed' && settled.opacity === '1' && settled.transform === 'none' && settled.filter === 'none' && !settled.lifted && settled.animations === 0, true, 'the dropped widget settles in the grid with no temporary style: ' + JSON.stringify(settled));
  assert.equal(settled.w > 100 && settled.h > 100, true, 'the dropped widget keeps its size: ' + JSON.stringify(settled));
  const dragged = await order();
  assert.equal(dragged.indexOf('sessions'), dragged.indexOf('energy') - 1, 'sessions moved directly above energy');
  assert.deepEqual(dragged.slice().sort(), FACTORY.slice().sort(), 'no widget is duplicated or lost');
  assert.equal(await visible('[data-edit-act="save"]'), true, 'save is offered after a change');

  /* Save persists the real order. */
  await click('[data-edit-act="save"]');
  await page.waitForFunction(`!(${R}).querySelector('.drag-handle')`);
  const saved = await page.evaluate(() => window.layoutValue);
  assert.ok(saved, 'the layout reached the backend');
  assert.deepEqual(shown(saved.desktop_order), dragged, 'the saved desktop order is the dropped order');
  assert.equal(saved.desktop_order.includes('location'), true, 'the Vehicle location slot is kept in the saved order while the feature is off');
  assert.deepEqual(saved.mobile_order, [], 'saving the wide layout writes only the wide order; the compact one was never stored before');

  /* Cancel discards; keyboard reordering uses the same handle. */
  await enter();
  const handlePoint = await center('[data-drag="sessions"]');
  await page.mouse.click(handlePoint.x, handlePoint.y);
  await page.keyboard.press('ArrowUp');
  assert.notDeepEqual(await order(), dragged, 'the handle reorders with the keyboard');
  await click('[data-edit-act="cancel"]');
  await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
  assert.deepEqual(await order(), dragged, 'cancel restores the last saved order');

  /* Reset only changes the draft until Save is pressed. */
  await enter();
  await click('[data-edit-act="reset"]');
  assert.deepEqual(await order(), FACTORY, 'reset restores the factory order as a draft');
  await click('[data-edit-act="cancel"]');
  await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
  assert.deepEqual(await order(), dragged, 'cancelling a reset keeps the saved order');
  await enter();
  await click('[data-edit-act="reset"]');
  await click('[data-edit-act="save"]');
  await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
  assert.deepEqual(shown((await page.evaluate(() => window.layoutValue)).desktop_order), FACTORY, 'saving the reset stores the factory order');
  assert.deepEqual(await order(), FACTORY, 'the dashboard returns to the factory order');

  /* An interrupted gesture restores the position and leaves nothing behind. */
  await enter();
  const handle = await center('[data-drag="sessions"]');
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 2, handle.y + 2);
  const pull = await rect('[data-widget="energy"]');
  await page.mouse.move(pull.x + 30, pull.y + 24, { steps: 8 });
  assert.equal(await page.evaluate(`!!(${R}).querySelector('.cc-drag-ghost')`), true, 'the gesture is running before it is interrupted');
  await page.keyboard.press('Escape');
  await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
  assert.deepEqual(await order(), FACTORY, 'Escape during a gesture restores the saved order');
  assert.equal(await page.evaluate(`(${R}).querySelectorAll('.cc-drag-slot').length + (${R}).querySelectorAll('.cc-drag-ghost').length`), 0, 'no temporary drag element survives');
  await page.mouse.up();

  /* A failed save keeps the draft editable and says so. */
  await enter();
  await click('[data-edit-act="reset"]');
  await page.evaluate(() => { window.failLayoutSave = true; });
  await click('[data-edit-act="save"]');
  await page.waitForFunction(`(${R}).querySelector('[data-edit-act="save"]') && !(${R}).querySelector('[data-edit-act="save"]').disabled`);
  assert.equal(await visible('.cc-editbar'), true, 'a failed save keeps customization open');
  assert.equal(await page.evaluate(`(${R}).querySelector('.drag-handle') !== null`), true, 'the draft order is preserved');
  assert.deepEqual(shown((await page.evaluate(() => window.layoutValue)).desktop_order), FACTORY, 'a failed save writes nothing');
  const toast = await page.evaluate(`(${R}).querySelector('.cc-toast')?.textContent || ''`);
  assert.ok(/unable to save layout/i.test(toast), 'a failed save reports a clear error');
  await page.evaluate(() => { window.failLayoutSave = false; });
  await click('[data-edit-act="save"]');
  await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);

  /* Mobile and desktop orders are independent, chosen by the real container width. */
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
  await enter();
  /* Long-distance drag: hold near the top edge and let the automatic scrolling carry the widget up the phone list. */
  await grab('[data-drag="maintenance"]', { x: 200, y: 40 });
  await page.waitForFunction(`(${R}).host.scroller().scrollTop < 260`, null, { timeout: 20000 });
  await page.mouse.move(200, 34, { steps: 3 });
  await page.mouse.up();
  await page.waitForFunction(`!(${R}).querySelector('[data-lifted]')`);
  const mobileOrder = await order();
  const phoneState = await page.evaluate(`({ top: (${R}).host.scroller().scrollTop, slot: [...(${R}).querySelector('.cc-grid').children].findIndex(n => n.classList.contains('cc-drag-slot')) })`);
  assert.equal(mobileOrder[0], 'maintenance', 'the maintenance widget moved to the top of the phone order: ' + JSON.stringify({ mobileOrder, phoneState }));
  await click('[data-edit-act="save"]');
  await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
  const afterMobile = await page.evaluate(() => window.layoutValue);
  assert.deepEqual(shown(afterMobile.mobile_order), mobileOrder, 'the mobile order is saved');
  assert.deepEqual(shown(afterMobile.desktop_order), FACTORY, 'the desktop order is not overwritten from a phone');
  assert.equal(mobileOrder[0], 'maintenance');

  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.waitForFunction(`JSON.stringify([...${R}.querySelectorAll('.cc-grid > [data-widget]')].map(node => node.dataset.widget)) === ${JSON.stringify(JSON.stringify(FACTORY))}`);
  assert.deepEqual(await order(), FACTORY, 'the wide layout still uses its own saved order');

  /* The saved layouts survive a fresh mount (backend read). */
  await mount();
  assert.deepEqual(await order(), FACTORY, 'the wide order comes back after reload');
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForFunction(`JSON.stringify([...${R}.querySelectorAll('.cc-grid > [data-widget]')].map(node => node.dataset.widget)) === ${JSON.stringify(JSON.stringify(mobileOrder))}`);
  assert.deepEqual(await order(), mobileOrder, 'the phone order comes back after reload');

  /* A tap on a handle without moving is not a drag, and leaving customization removes every listener and element. */
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
  await enter();
  const point = await center('[data-drag="energy"]');
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 1, point.y + 1);
  await page.mouse.up();
  assert.deepEqual(await order(), FACTORY, 'a tap does not reorder anything');
  assert.equal(await page.evaluate(`(${R}).querySelectorAll('.cc-drag-slot, .cc-drag-ghost').length`), 0, 'a tap leaves no placeholder');
  await leaveEdit();
  assert.equal(await page.evaluate(`(${R}).querySelectorAll('.drag-handle, .cc-drag-ghost, .cc-drag-slot').length`), 0, 'no editing decoration remains');
  assert.equal(await page.evaluate(() => location.hash), '#control-center');

  /* Geometry in customization mode at every container width a phone, tablet and desktop use. */
  for (const width of [320, 390, 430, 768, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await enter();
    const geo = await page.evaluate(`(() => { const R = ${R}, P = document.querySelector('deepal-companion-panel'); const box = e => e.getBoundingClientRect();
      const out = { docX: document.documentElement.scrollWidth - document.documentElement.clientWidth, hostX: P.scrollWidth - P.clientWidth,
        handles: R.querySelectorAll('.drag-handle').length, outside: [], overlap: [], toolbar: !R.querySelector('.cc-editbar').hidden };
      for (const w of R.querySelectorAll('.cc-grid > [data-widget]')) {
        const b = box(w), h = w.querySelector('.drag-handle'); if (!h) continue; const r = box(h);
        if (r.right > b.right + 1 || r.left < b.left - 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) out.outside.push(w.dataset.widget);
        const t = w.querySelector('.w-title, .kpi-top, .ag-head h3, .kpi-main');
        if (t) { const tb = box(t); if (r.left < tb.right && r.right > tb.left && r.top < tb.bottom && r.bottom > tb.top) out.overlap.push(w.dataset.widget); }
      }
      return out; })()`);
    assert.equal(geo.toolbar, true, width + ' px: the editing toolbar is shown');
    assert.equal(geo.docX <= 0 && geo.hostX <= 0, true, width + ' px: customizing never adds horizontal scroll ' + JSON.stringify([geo.docX, geo.hostX]));
    assert.equal(geo.handles, 9, width + ' px: every widget has a handle');
    assert.deepEqual(geo.outside, [], width + ' px: handles stay inside their widget');
    assert.deepEqual(geo.overlap, [], width + ' px: handles do not cover a title or value');
    await leaveEdit();
  }

  /* Responsive page header: the title and .cc-actions keep their geometry and never overflow at the four phone widths
     that are reported, with the widest control set the Overview can show (vehicle select, customize, attention, health). */
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(`(${R}).querySelector('.cc-page') !== null`);
    await page.evaluate(`(() => { const host = (${R}).host;
      host.page.vehicles = [{ id: 'v1', name: 'Deepal S05' }, { id: 'v2', name: 'A very long second vehicle name' }];
      host.page.selected = { vehicle_id: 'v1' };
      host.shadowRoot.querySelector('.cc-head').innerHTML = host.headMarkup(); host.paintHead?.(); })()`);
    await page.waitForTimeout(80);
    const head = await page.evaluate(`(() => { const page = (${R}).querySelector('.cc-page'), box = e => e.getBoundingClientRect(),
      actions = page.querySelector('.cc-actions'), title = page.querySelector('h2'), ar = box(actions), pr = box(page), vw = window.innerWidth;
      const controls = [...actions.children].filter(e => e.getClientRects().length).map(e => { const b = box(e); return { tag: e.tagName.toLowerCase(), cls: e.className, left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height) }; });
      const icons = [...actions.querySelectorAll('ha-icon')].map(e => { const size = parseFloat(getComputedStyle(e).getPropertyValue('--mdc-icon-size')) || 0; return { size }; });
      const gap = controls.length > 1 ? Math.round(box(actions.children[1]).left - box(actions.children[0]).right) : 8;
      return { overflowX: page.scrollWidth - page.clientWidth, actionsRight: Math.round(ar.right), actionsLeft: Math.round(ar.left), pageRight: Math.round(pr.right), titleRight: Math.round(box(title).right), titleBottom: Math.round(box(title).bottom), actionsTop: Math.round(ar.top), vw, controls, icons, gap }; })()`);
    assert.equal(head.overflowX <= 1, true, width + ' px: the page header has no horizontal overflow ' + JSON.stringify(head));
    assert.equal(head.actionsRight <= head.vw + 1 && head.actionsLeft >= -1, true, width + ' px: .cc-actions stays inside the screen ' + JSON.stringify(head));
    assert.equal(head.controls.every(c => c.left >= -1 && c.right <= head.vw + 1), true, width + ' px: every header control stays inside the screen ' + JSON.stringify(head));
    assert.equal(head.controls.every(c => c.h >= 34), true, width + ' px: every header control keeps a 34 px touch height ' + JSON.stringify(head));
    assert.equal(head.icons.length > 0 && head.icons.every(i => i.size >= 16 && i.size <= 22), true, width + ' px: header icons keep their size ' + JSON.stringify(head));
    assert.equal(head.gap >= 6 && head.gap <= 10, true, width + ' px: the header keeps its 8 px control gap ' + JSON.stringify(head));
    const overlaps = !(head.actionsTop >= head.titleBottom - 2 || head.actionsLeft >= head.titleRight + 4);
    assert.equal(overlaps, false, width + ' px: .cc-actions does not cover the page title ' + JSON.stringify(head));
    await page.evaluate(`(() => { const host = (${R}).host; host.page.vehicles = [{ id: 'v1', name: 'Deepal S05' }]; host.page.selected = { vehicle_id: 'v1' }; })()`);
  }

  /* Real touch sequences (CDP touch events, Chromium). They reproduce the owner's problem: the tallest widget on a phone,
     taller than the screen, moved from one end of the list to the other in one gesture, with a still finger driving the
     automatic scrolling. Emulated touch only; the real iPhone acceptance stays with the owner. */
  if (typeof page.context().newCDPSession === 'function') {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await enter();
    const cdp = await page.context().newCDPSession(page);
    const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const preview = () => page.evaluate(`(() => { const g = (${R}).querySelector('.cc-drag-ghost'); if (!g) return null;
      const r = g.getBoundingClientRect(), s = getComputedStyle(g); const c = (s.backgroundColor.match(/[\\d.]+/g) || []).map(Number);
      const slot = (${R}).querySelector('.cc-drag-slot'); const line = slot ? getComputedStyle(slot, '::after') : null;
      return { h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom), opacity: s.opacity, scale: s.scale, filter: s.filter,
        alpha: c.length > 3 ? c[3] : 1, slotH: slot ? Math.round(slot.getBoundingClientRect().height) : -1,
        lineH: line ? parseFloat(line.height) : 0, lineColour: line ? line.backgroundColor : '', selected: String(window.getSelection()) }; })()`);

    /* A widget taller than the usable phone screen, in the first position. */
    await page.evaluate(`(() => { const vh = window.visualViewport ? window.visualViewport.height : innerHeight;
      (${R}).querySelector('[data-widget="kpis"]').style.minHeight = Math.round(vh * 1.6) + 'px'; (${R}).host.scroller().scrollTop = 0; })()`);
    await page.waitForTimeout(140);
    const vh = await page.evaluate(() => Math.round(Math.min(window.visualViewport ? window.visualViewport.height : innerHeight, innerHeight)));

    /* 1. First to last in one continuous gesture: lift, take the card to the bottom edge, then keep the finger still. */
    const first = await center('[data-drag="kpis"]');
    await send('touchStart', first.x, first.y);
    await page.waitForTimeout(70);
    await send('touchMove', first.x, first.y + 6);
    await page.waitForTimeout(280);
    const liftedMobile = await preview();
    assert.ok(liftedMobile, 'a finger on the handle lifts the widget');
    assert.ok(liftedMobile.h <= vh * .281 + 1 && liftedMobile.w <= Math.round(390 * .75) + 1,
      'the preview fits 28 % of the height and 75 % of the width: ' + JSON.stringify({ liftedMobile, vh }));
    assert.ok(liftedMobile.scale && Number(liftedMobile.scale) < 1, 'the large widget is shrunk while dragging: ' + JSON.stringify(liftedMobile));
    assert.equal(liftedMobile.opacity, '1', 'the mobile preview is fully opaque');
    assert.equal(liftedMobile.alpha, 1, 'the mobile preview paints a solid surface: ' + JSON.stringify(liftedMobile));
    assert.equal(liftedMobile.filter, 'none', 'no blur filter is used on the phone');
    assert.ok(liftedMobile.top >= 0 && liftedMobile.bottom <= vh + 1, 'the preview stays inside the visible screen');
    assert.ok(liftedMobile.slotH >= 0 && liftedMobile.slotH <= 40, 'the phone placeholder is a compact line, not a full card: ' + liftedMobile.slotH + 'px');
    assert.ok(liftedMobile.lineH >= 3 && liftedMobile.lineH <= 6 && !/rgba\(0, 0, 0, 0\)/.test(liftedMobile.lineColour), 'the accent insertion line is visible: ' + JSON.stringify(liftedMobile));
    assert.equal(liftedMobile.selected, '', 'a finger drag selects no text');
    const edgeY = vh - 44;
    for (let i = 1; i <= 12; i++) { await send('touchMove', first.x, first.y + (edgeY - first.y) * i / 12); await page.waitForTimeout(16); }
    const scrollStart = await page.evaluate(`(${R}).host.scroller().scrollTop`);
    assert.ok(scrollStart >= 0);
    /* No touchMove from here: the list must keep scrolling and the destination must keep updating under the still finger. */
    await page.waitForFunction(`(() => { const s = (${R}).host.scroller(); return s.scrollTop >= s.scrollHeight - s.clientHeight - 6; })()`, null, { timeout: 25000 });
    const scrolledEnd = await page.evaluate(`(${R}).host.scroller().scrollTop`);
    assert.ok(scrolledEnd > scrollStart + 40, 'a still finger at the bottom edge keeps scrolling: ' + JSON.stringify({ scrollStart, scrolledEnd }));
    const bottomOrder = await order();
    const stillPreview = await preview();
    assert.ok(stillPreview && stillPreview.h <= vh * .281 + 1, 'the preview keeps its size while the list scrolls');
    assert.equal(bottomOrder[bottomOrder.length - 1], 'kpis', 'the destination reaches the last position while the finger is still: ' + JSON.stringify(bottomOrder));
    await send('touchEnd', first.x, edgeY);
    await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);
    await page.waitForTimeout(360);
    const droppedTall = await page.evaluate(`(() => { const el = (${R}).querySelector('[data-widget="kpis"]'), r = el.getBoundingClientRect(), s = getComputedStyle(el);
      return { h: Math.round(r.height), transform: s.transform, opacity: s.opacity, ghost: !!(${R}).querySelector('.cc-drag-ghost'), slot: (${R}).querySelectorAll('.cc-drag-slot').length }; })()`);
    assert.ok(droppedTall.h >= vh * 1.5, 'the dropped widget is full size again: ' + JSON.stringify(droppedTall));
    assert.equal(droppedTall.transform === 'none' && droppedTall.opacity === '1' && !droppedTall.ghost && droppedTall.slot === 0, true, 'the drop leaves no temporary style or element: ' + JSON.stringify(droppedTall));

    /* 2. Last to first, again one continuous gesture, this time holding at the top edge. */
    await page.evaluate(`(${R}).querySelector('[data-drag="kpis"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await page.waitForTimeout(140);
    const tail = await center('[data-drag="kpis"]');
    await send('touchStart', tail.x, tail.y);
    await page.waitForTimeout(70);
    await send('touchMove', tail.x, tail.y - 6);
    for (let i = 1; i <= 14; i++) { await send('touchMove', tail.x, tail.y - (tail.y - 60) * i / 14); await page.waitForTimeout(16); }
    await page.waitForFunction(`(${R}).host.scroller().scrollTop <= 2`, null, { timeout: 25000 });
    const topOrder = await order();
    assert.equal(topOrder[0], 'kpis', 'the still finger at the top edge carries the widget to the first position: ' + JSON.stringify(topOrder));
    await send('touchEnd', tail.x, 60);
    await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);

    /* 3. Cancel: the draft is dropped and nothing of the gesture stays behind. */
    await page.evaluate(`(${R}).querySelector('[data-widget="kpis"]').style.minHeight = ''`);
    await click('[data-edit-act="cancel"]');
    await page.waitForFunction(`(${R}).querySelectorAll('.drag-handle').length === 0`);
    assert.deepEqual(await order(), mobileOrder, 'Cancel restores the saved phone order after the long gestures');
    assert.equal(await page.evaluate(`(${R}).querySelectorAll('.cc-drag-ghost, .cc-drag-slot').length + ((${R}).querySelector('.cc-grid').hasAttribute('data-drag-compact') ? 1 : 0)`), 0,
      'the compact indicator and every drag element are removed');
    await cdp.detach();
  }

  /* Whole rows only, at every width: a full-width widget never splits the small ones, a small one takes its row along,
     and an order saved with a gap is shown without it. */
  const gaps = () => page.evaluate(`(() => { const grid = (${R}).querySelector('.cc-grid'), g = grid.getBoundingClientRect(), rows = new Map();
    for (const n of grid.querySelectorAll('[data-widget]:not(.cc-drag-ghost)')) { const top = n.offsetTop, row = rows.get(top) || { ids: [], right: 0 };
      row.ids.push(n.dataset.widget); row.right = Math.max(row.right, n.offsetLeft + n.offsetWidth); rows.set(top, row); }
    return [...rows.values()].filter(row => row.right < grid.offsetLeft + g.width - 2).map(row => row.ids); })()`);
  const layoutWith = async list => { await page.evaluate(value => { window.layoutValue = { schema_version: 1, mobile_order: [], desktop_order: value }; }, list); await page.evaluate(`(${R}).host.loadLayout()`); await page.waitForTimeout(80); };
  const SPLIT = ['kpis', 'agenda', 'energy', 'precondition', 'activity', 'charging', 'alerts', 'sessions', 'maintenance', 'location'];
  for (const [width, band] of [[800, 1], [940, 2], [1100, 3], [1440, 3]]) {
    await page.setViewportSize({ width, height: 1050 });
    assert.equal(await page.evaluate(`(${R}).host.layoutBand()`), band, width + ' px: the expected grid is tested');
    await layoutWith(SPLIT);
    assert.deepEqual(await gaps(), [], width + ' px: an order saved with a gap is shown in whole rows ' + JSON.stringify(await order()));
    await layoutWith([...FACTORY, 'location']);
    assert.deepEqual(await order(), FACTORY, width + ' px: an order without gaps is not touched');
    await enter();
    for (const [id, key] of [['maintenance', 'ArrowUp'], ['maintenance', 'ArrowUp'], ['maintenance', 'ArrowUp'], ['maintenance', 'ArrowUp'], ['precondition', 'End'], ['charging', 'Home'], ['kpis', 'ArrowDown'], ['kpis', 'ArrowDown']]) {
      const was = await order();
      await page.evaluate(`(${R}).querySelector('[data-drag="${id}"]').focus()`);
      await page.keyboard.press(key);
      assert.notDeepEqual(await order(), was, width + ' px: ' + id + ' ' + key + ' moves the widget');
      assert.deepEqual(await gaps(), [], width + ' px: ' + id + ' ' + key + ' leaves whole rows ' + JSON.stringify(await order()));
    }
    await leaveEdit();
  }
  /* Real drags on a tablet, with a finger: the preview is small, and no gap appears on the way. */
  if (typeof page.context().newCDPSession === 'function') {
    await page.setViewportSize({ width: 800, height: 1000 });
    await layoutWith([...FACTORY, 'location']);
    const cdp = await page.context().newCDPSession(page);
    const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const swipe = async (id, dy, watch) => {
      await page.evaluate(`(${R}).querySelector('[data-drag="${id}"]').scrollIntoView({ block: '${dy > 0 ? 'start' : 'end'}', behavior: 'instant' }); (${R}).host.scroller().scrollTop += ${dy > 0 ? -160 : 160}`);
      await page.waitForTimeout(80);
      const at = await center(`[data-drag="${id}"]`), seen = [];
      await send('touchStart', at.x, at.y); await page.waitForTimeout(70);
      const steps = Math.ceil(Math.abs(dy) / 20);
      for (let i = 1; i <= steps; i++) { await send('touchMove', at.x, Math.max(100, Math.min(900, at.y + dy * i / steps))); await page.waitForTimeout(60); seen.push(await watch()); }
      await send('touchEnd');
      await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`); await page.waitForTimeout(320);
      return seen;
    };
    await enter();
    const live = async () => ({ gaps: await gaps(), order: (await order()).join(), h: await page.evaluate(`Math.round((${R}).querySelector('.cc-drag-ghost')?.getBoundingClientRect().height || 0)`), mates: await page.evaluate(`[...(${R}).querySelectorAll('[data-drag-mate]')].map(n => n.dataset.widget)`) });
    const swaps = seen => seen.filter((step, i) => i && step.order !== seen[i - 1].order).length;
    /* sessions goes up over the shared row */
    const up = await swipe('sessions', -760, live), afterUp = await order();
    assert.ok(afterUp.indexOf('sessions') < afterUp.indexOf('precondition'), 'the full-width widget passes the whole row upwards: ' + JSON.stringify({ afterUp, up: up.map(s => s.order) }));
    assert.deepEqual(up.flatMap(step => step.gaps), [], 'no gap appears while a full-width widget moves up');
    assert.equal(new Set(up.map(s => s.order)).size, swaps(up) + 1, 'the row does not jump back and forth: ' + JSON.stringify(up.map(s => s.order)));
    assert.ok(up.slice(4).every(step => step.h > 0 && step.h <= 1000 * .281 + 1), 'the preview stays small under a finger: ' + JSON.stringify(up.map(s => s.h)));
    await leaveEdit(); await layoutWith(['kpis', 'agenda', 'energy', 'sessions', 'precondition', 'charging', 'activity', 'alerts', 'maintenance', 'location']); await enter();
    const down = await swipe('sessions', 760, live), afterDown = await order();
    assert.ok(afterDown.indexOf('sessions') > afterDown.indexOf('charging'), 'and downwards: ' + JSON.stringify({ afterDown, down: down.map(s => s.order) }));
    assert.deepEqual(down.flatMap(step => step.gaps), [], 'no gap appears while it moves down');
    assert.equal(new Set(down.map(s => s.order)).size, swaps(down) + 1, 'the row does not jump back and forth downwards: ' + JSON.stringify(down.map(s => s.order)));
    /* a small widget takes its partner along */
    const small = await swipe('precondition', 760, live), afterSmall = await order();
    assert.ok(small.slice(1).every(step => step.mates.join() === 'charging'), 'the partner is marked during the drag: ' + JSON.stringify(small.map(s => s.mates)));
    assert.ok(afterSmall.indexOf('precondition') > afterSmall.indexOf('sessions') && Math.abs(afterSmall.indexOf('precondition') - afterSmall.indexOf('charging')) === 1, 'the partner follows the small widget: ' + JSON.stringify(afterSmall));
    assert.deepEqual(await gaps(), [], 'the drop leaves whole rows');
    assert.equal(await page.evaluate(`(${R}).querySelectorAll('[data-drag-mate]').length`), 0, 'no mark remains after the drop');
    await leaveEdit(); await cdp.detach();
  }
  await page.setViewportSize({ width: 1440, height: 1050 });
  await layoutWith([...FACTORY, 'location']);

  /* Reduced motion: the lift keeps its feedback but drops the transform, the blur and the shadow animation. */
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
  await enter();
  const energyBox = await rect('[data-widget="energy"]');
  await grab('[data-drag="sessions"]', { x: energyBox.x + 30, y: Math.max(energyBox.y + 24, 88) }, 10, false);
  const calm = await page.evaluate(`(() => { const el = (${R}).querySelector('.cc-drag-ghost'); if (!el) return null; const s = getComputedStyle(el); return { scale: s.scale, filter: s.filter, opacity: s.opacity }; })()`);
  assert.ok(calm, 'the widget is still lifted with reduced motion');
  assert.equal(calm.scale, 'none', 'reduced motion removes the lift scale');
  assert.equal(calm.filter, 'none', 'reduced motion adds no blur');
  await page.mouse.up();
  await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);
  await leaveEdit();
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  /* Sampled frames of the real interaction, for a short recording of the desktop and phone drag (stitched outside the test). */
  if (process.env.LAYOUT_VIDEO) {
    const fs = require('fs'), path = require('path'), dir = path.join(require('os').tmpdir(), 'cc-drag-video');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    let frameNo = 0;
    const frame = () => page.screenshot({ path: path.join(dir, String(++frameNo).padStart(3, '0') + '.png') });
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await enter();
    await frame();
    const from = await center('[data-drag="sessions"]'), drop = await rect('[data-widget="energy"]');
    const toX = drop.x + Math.min(60, drop.w / 3), toY = Math.max(drop.y + 24, 88);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 4, from.y + 4);
    for (let i = 1; i <= 12; i++) { await page.mouse.move(from.x + (toX - from.x) * i / 12, from.y + (toY - from.y) * i / 12); await frame(); }
    await page.mouse.up();
    for (let i = 0; i < 5; i++) { await frame(); await page.waitForTimeout(45); }
    await leaveEdit();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await enter();
    await page.evaluate(`(${R}).querySelector('[data-drag="maintenance"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await page.waitForTimeout(150);
    await frame();
    const phone = await center('[data-drag="maintenance"]');
    await page.mouse.move(phone.x, phone.y); await page.mouse.down(); await page.mouse.move(phone.x + 3, phone.y + 3);
    for (let i = 1; i <= 10; i++) { await page.mouse.move(phone.x, phone.y - i * 40); await frame(); }
    for (let i = 0; i < 6; i++) { await page.waitForTimeout(120); await frame(); }
    await page.mouse.up();
    for (let i = 0; i < 4; i++) { await frame(); await page.waitForTimeout(45); }
    await leaveEdit();
    console.log('DRAG_FRAMES ' + dir + ' (' + frameNo + ')');
  }

  if (process.env.LAYOUT_SHOTS) {
    const fs = require('fs'), path = require('path');
    const dir = path.join(__dirname, '..', 'screenshots');
    const save = name => page.screenshot({ path: path.join(dir, name) });
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await save('layout-desktop-normal.png');
    await enter();
    await save('layout-desktop-customize.png');
    const spot = await rect('[data-widget="energy"]');
    await grab('[data-drag="sessions"]', { x: spot.x + 40, y: Math.max(spot.y + 30, 92) }, 10, false);
    await save('layout-desktop-dragging.png');
    await page.mouse.up();
    await page.waitForTimeout(340);
    await save('layout-desktop-dropped.png');
    await leaveEdit();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await enter();
    await save('layout-mobile-customize.png');
    await grab('[data-drag="maintenance"]', { x: 200, y: 700 }, 14);
    await save('layout-mobile-dragging.png');
    await page.mouse.up();
    await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);
    /* A widget taller than the phone screen: the adaptive preview and the compact insertion line, in one frame. */
    await page.evaluate(`(${R}).querySelector('[data-widget="energy"]').style.minHeight = Math.round(innerHeight * 1.4) + 'px'`);
    await page.waitForTimeout(100);
    await page.evaluate(`(${R}).querySelector('[data-drag="energy"]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await page.waitForTimeout(120);
    await grab('[data-drag="energy"]', { x: 200, y: 690 }, 12, false);
    await page.waitForTimeout(240);
    await save('layout-mobile-adaptive.png');
    await page.mouse.up();
    await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);
    await page.evaluate(`(${R}).querySelector('[data-widget="energy"]').style.minHeight = ''`);
    await leaveEdit();
    await save('layout-mobile-normal.png');
    /* Accent and theme evidence: the same tokens the panel sets, on the same element. */
    const tint = (accent, light) => page.evaluate(([accent, light]) => {
      const host = document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center');
      host.page.config.accent_color = accent; host.paintAccent();
      const vars = { '--card-background-color': light ? '#ffffff' : '#1b1d21', '--ha-card-background': light ? '#ffffff' : '#1b1d21', '--primary-background-color': light ? '#f2f4f7' : '#111316', '--secondary-background-color': light ? '#eef1f4' : '#15181c', '--primary-text-color': light ? '#1b1f24' : '#eef1f4', '--secondary-text-color': light ? '#5b6470' : '#9aa4b2', '--divider-color': light ? 'rgba(0,0,0,.14)' : 'rgba(255,255,255,.14)' };
      const panel = document.querySelector('deepal-companion-panel');
      for (const [key, value] of Object.entries(vars)) { host.style.setProperty(key, value); panel.style.setProperty(key, value); document.documentElement.style.setProperty(key, value); }
    }, [accent, light]);
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
    await tint('blue', false); await enter(); await save('layout-desktop-blue.png'); await leaveEdit();
    await tint('coral', false); await enter(); await save('layout-desktop-coral.png'); await leaveEdit();
    await tint('green', true); await enter(); await save('layout-desktop-light-edit.png');
    const lightSpot = await rect('[data-widget="energy"]');
    await grab('[data-drag="sessions"]', { x: lightSpot.x + 40, y: Math.max(lightSpot.y + 30, 92) }, 10, false);
    await save('layout-desktop-light-drag.png');
    await page.mouse.up();
    await page.waitForFunction(`!(${R}).querySelector('.cc-drag-ghost')`);
    await leaveEdit(); await save('layout-desktop-light.png');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await tint('green', false); await enter(); await save('layout-desktop-reduced-motion.png'); await leaveEdit();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    /* Health hero at its narrowest and at desktop width, with the icon rendering at its real size. */
    await click('[data-act="open:diagnostics"]');
    await page.waitForFunction(`(${R}).querySelector('.hz-ring') !== null`);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.waitForTimeout(140);
    await save('health-ring-320.png');
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.waitForTimeout(140);
    await save('health-ring-desktop.png');
    await page.evaluate(`(${R}).host.closeSheet()`);
    await page.waitForTimeout(80);
  }

  /* The saved arrangement fits: no row spills past the grid and nothing scrolls sideways. */
  const fit = await page.evaluate(`(() => { const body = (${R}).querySelector('.cc-body'), grid = (${R}).querySelector('.cc-grid'), g = grid.getBoundingClientRect();
    const over = [...grid.querySelectorAll('[data-widget]')].filter(el => { const r = el.getBoundingClientRect(); return r.right > g.right + 1 || r.left < g.left - 1; }).map(el => el.dataset.widget);
    return { scrollW: body.scrollWidth, clientW: body.clientWidth, docW: document.documentElement.scrollWidth, viewW: window.innerWidth, over }; })()`);
  assert.equal(fit.scrollW <= fit.clientW + 1, true, 'the Overview does not scroll sideways: ' + JSON.stringify(fit));
  assert.equal(fit.docW <= fit.viewW + 1, true, 'the page does not scroll sideways: ' + JSON.stringify(fit));
  assert.deepEqual(fit.over, [], 'no widget spills outside the grid: ' + JSON.stringify(fit));

  /* A settled widget carries nothing from the drag: no transform, filter or partial opacity is left behind. */
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.waitForFunction(`(${R}).querySelector('.cc-grid') !== null`);
  const residue = await page.evaluate(`(() => { const out = []; for (const el of (${R}).querySelectorAll('.cc-grid > [data-widget]')) { const s = getComputedStyle(el); if (s.transform !== 'none' || s.filter !== 'none' || Number(s.opacity) !== 1 || el.hasAttribute('data-lifted') || el.hasAttribute('data-dragging')) out.push({ id: el.dataset.widget, transform: s.transform, filter: s.filter, opacity: s.opacity }); } return out; })()`);
  assert.deepEqual(residue, [], 'every widget returns to its own appearance after a drag');

  /* Nothing here may reach the car, the charger or the notifications. */
  const ops = await page.evaluate(() => window.calls.map(call => call.op));
  for (const forbidden of ['precondition_start', 'precondition_stop', 'charger_limit_set', 'charger_limit_resume', 'notifications_test', 'plan_set']) {
    assert.equal(ops.includes(forbidden), false, 'customizing must not call ' + forbidden);
  }
  assert.equal(await page.evaluate(() => window.serviceCalls.length), 0, 'no service call is made');
  console.log('dashboard layout: pointer drag, save, cancel, reset, independence and recovery OK');
};
