const assert = require('assert');
/* BF-006: the Auto axis of the Battery & petrol history fits the readings it draws (no 0 % floor for 22/49..98), keeps every real
   zero (only a brief impossible jump to 0 and back is a glitch), and follows series, zoom, week/month and previous/next. The real card opens the
   real Energy sheet with a mocked history: no command, nothing leaves the page. */
module.exports = async page => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(async () => {
    const base = window.testHass, states = structuredClone(base.states), day = 86400;
    states['sensor.s05_battery_level'] = { ...(states['sensor.s05_battery_level'] || { attributes: {} }), entity_id: 'sensor.s05_battery_level', state: '60' };
    states['sensor.s05_fuel_level'] = { ...(states['sensor.s05_fuel_level'] || { attributes: {} }), entity_id: 'sensor.s05_fuel_level', state: '55' };
    const rows = list => { const now = Date.now() / 1000; return list.map(([ago, s]) => ({ lu: now - ago * day, s: String(s) })); };
    const callWS = async m => {
      if (m.type === 'history/history_during_period') return {
        'sensor.s05_battery_level': rows([[5, 22], [3, 'unavailable'], [2, 98], [1, 0], [.998, 0], [.995, 97], [.5, 255], [.2, 60]]),
        'sensor.s05_fuel_level': rows([[5, 49], [3, 80], [2, 0], [1.998, 0], [1.995, 78], [.1, 55]]) };
      if (m.op === 'history') return {};
      return base.callWS(m);
    };
    const card = window.__DEEPAL_COMPANION_UI.preview({ ...base, states, callWS }, { vehicle_id: 'car', view_id: 'mobile' }, { prefix: 's05' });
    card._previewMode = 'live'; card.inert = false; card.style.width = '430px'; card.id = 'axis-demo'; document.body.append(card); card._force();
    card._enSheet = true; card._force();
  });
  const R = `document.getElementById('axis-demo').shadowRoot`, ev = code => page.evaluate(code);
  const chart = () => page.waitForFunction(`!!${R}.querySelector('svg.en-ch') && !${R}.querySelector('.is-period-loading')`, null, { timeout: 15000 });
  const axis = () => ev(`(()=>{const s=${R}.querySelector('svg.en-ch');return {mode:s.dataset.axis,min:Number(s.dataset.ymin),max:Number(s.dataset.ymax),span:Number(s.dataset.span),ticks:[...s.querySelectorAll('.en-yt')].length}})()`);
  const click = selector => ev(`${R}.querySelector('${selector}').click()`);
  await page.waitForFunction(`!!${R}.querySelector('[data-en-mode=energy]')`); await click('[data-en-mode=energy]'); await chart();
  /* the last 30 days hold every reading, whatever weekday the test runs on (calendar weeks and months start on different days) */
  await click('[data-period="custom"]'); await page.waitForFunction(`!!${R}.querySelector('[data-quick]')`); await click('[data-quick]'); await page.waitForFunction(`Number(${R}.querySelector('svg.en-ch')?.dataset.span) > 28 * 864e5`); await chart();
  assert.equal(await ev(`${R}.querySelector('[data-period="custom"]').getAttribute('aria-pressed')`), 'true', 'Last 30 days is a choice of Custom');
  await click('[data-en-sec=chart]>summary'); /* the chart is folded under the day list */
  const unit = await ev(`(()=>{const E=window.__DEEPAL_COMPANION_ENERGY,a=v=>{const x=E.energyAxis(v,'auto');return [x.min,x.max,x.ticks.length]},c=v=>E.chartSeries(v.map((y,i)=>[i,y])).map(p=>p[1]),at=v=>E.chartSeries(v.map(([m,y])=>[m*60000,y])).map(p=>p[1]);
    let bad=[];for(let lo=0;lo<=100;lo++)for(let hi=lo;hi<=100;hi++){const x=E.energyAxis([lo,hi],'auto'),n=x.ticks.length;if(x.min>lo||x.max<hi||x.min<0||x.max>100||n<3||n>7||x.min<lo-10)bad.push([lo,hi,x.min,x.max,n]);}
    return {both:a([22,49,98]),batt:a([22,98]),fuel:a([49,80]),zero:a([0]),half:a([50]),full:a([100]),real:a([0,98]),none:a([]),junk:a([NaN,-5,255,40,60]),fixed:E.energyAxis([40,60],'full').ticks,bad:bad.slice(0,5),
      run:c([60,0,0,0,58]),lead:c([0,0,40,41]),tail:c([40,0,0]),drain:c([6,3,2,0,0]),all:c([0,0,0]),brief:at([[0,60],[600,0],[601,0],[605,58]]),long:at([[0,60],[10,0],[26,58]]),days:at([[0,40],[5,0],[3000,38]]),refuel:at([[0,30],[5,0],[12,90]]),low:at([[0,8],[1,0],[2,9]]),moved:at([[0,60],[1,0],[2,30]]),range:c([-1,50,101,NaN])}})()`);
  assert.deepEqual(unit.both.slice(0, 2), [18, 100], '22/49..98 starts near 22'); assert.deepEqual(unit.batt.slice(0, 2), [18, 100]); assert.deepEqual(unit.fuel.slice(0, 2), [46, 82]);
  assert.deepEqual([unit.zero.slice(0, 2), unit.half.slice(0, 2), unit.full.slice(0, 2), unit.real.slice(0, 2), unit.none.slice(0, 2)], [[0, 10], [44, 56], [90, 100], [0, 100], [0, 100]], 'constant, real zero and empty series');
  assert.deepEqual(unit.junk.slice(0, 2), [38, 62], 'invalid values are ignored'); assert.deepEqual(unit.fixed, [100, 80, 60, 40, 20, 0]); assert.deepEqual(unit.bad, [], 'every domain holds its values with 3-7 ticks');
  assert.deepEqual([unit.run, unit.lead, unit.tail, unit.drain, unit.all, unit.range], [[60, 58], [0, 0, 40, 41], [40, 0, 0], [6, 3, 2, 0, 0], [0, 0, 0], [50]], 'zero glitches go, real zeros stay');
  assert.deepEqual([unit.brief, unit.long, unit.days, unit.refuel, unit.low, unit.moved], [[60, 58], [60, 0, 58], [40, 0, 38], [30, 0, 90], [8, 0, 9], [60, 0, 30]], 'only a brief jump to 0 and straight back is dropped: a long, refuelled, low or changed level keeps its zero');
  let a = await axis();
  assert.deepEqual([a.mode, a.min, a.max], ['auto', 18, 100], 'both series: ' + JSON.stringify(a));
  assert.ok(await ev(`${R}.querySelectorAll('svg.en-ch .en-seg, svg.en-ch rect').length > 0`), 'the activity timeline is drawn');
  await click('[data-enseries="batt"]'); a = await axis(); assert.deepEqual([a.min, a.max], [46, 82], 'petrol only: ' + JSON.stringify(a));
  await click('[data-enseries="batt"]'); await click('[data-enseries="fuel"]'); a = await axis(); assert.deepEqual([a.min, a.max], [18, 100], 'battery only: ' + JSON.stringify(a));
  await click('[data-enseries="fuel"]'); await click('[data-enaxis="full"]'); a = await axis(); assert.deepEqual([a.mode, a.min, a.max], ['full', 0, 100]);
  await click('[data-enaxis="auto"]');
  const week = (await axis()).span;
  /* zoom on the latest readings, not on the right edge: the chart runs to midnight, which is empty in the morning */
  await ev(`(()=>{const g=${R}.querySelector('svg.en-ch'),r=g.getBoundingClientRect(),d=g.dataset,at=(Date.now()-.15*864e5-Number(d.t0))/Number(d.span),x=r.left+r.width*(Number(d.left)+at*(Number(d.width)-Number(d.left)-Number(d.right)))/Number(d.width);for(let i=0;i<20;i++)${R}.querySelector('.en-cw').dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-100,clientX:x,bubbles:true,cancelable:true}))})()`);
  a = await axis(); assert.ok(a.span < week && a.min >= 40 && a.mode === 'auto', 'the zoomed range has its own axis: ' + JSON.stringify(a));
  await click('[data-period="month"]'); await page.waitForFunction(`!!${R}.querySelector('.en-nav [data-wk]') && !${R}.querySelector('.is-period-loading')`); await chart(); const month = await axis();
  await click('[data-wk="-1"]'); await page.waitForTimeout(500); await chart(); a = await axis(); assert.ok(a.min >= 0 && a.max <= 100, 'previous month');
  await click('[data-wk="1"]'); await page.waitForTimeout(500); await chart(); a = await axis(); assert.deepEqual([a.min, a.max], [month.min, month.max], 'next month back to now: ' + JSON.stringify(a));
  await ev(`document.getElementById('axis-demo').remove()`);
  console.log('PASS: history axis: fits the drawn readings (series, zoom, week, month, previous/next), 0-100 on request, brief zero glitches dropped, every other zero kept.');
};
