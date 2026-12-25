const assert = require('assert');
const settled = require('./settled.cjs');
/* BF-23: the Energy workspace keeps one content width across Combined, Charging and Fuel; the cost/quantity metrics read the
   same daily expense model as Combined; and the daily figures reconcile with the period totals (controlled synthetic records).
   The owner's screenshot figures are evidence only; nothing here hardcodes them. All requests are mocked. */
module.exports = async page => {
  const C = `document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')`;
  const R = `(${C}).shadowRoot`;
  const ev = code => page.evaluate(code);
  const metrics = () => ev(`(()=>{const r=${R},b=r.querySelector('.cc-sheet .sh-body'),e=r.querySelector('.cc-sheet .en2'),bar=r.querySelector('.cc-sheet .en-bar');const cards=[...r.querySelectorAll('.cc-sheet .en-card')].map(n=>n.getBoundingClientRect());const q=n=>n?{l:n.getBoundingClientRect().left,r:n.getBoundingClientRect().right,w:n.getBoundingClientRect().width}:null;return {body:q(b),en:q(e),bar:q(bar),card:cards.length?{l:Math.min(...cards.map(c=>c.left)),r:Math.max(...cards.map(c=>c.right))}:null,sw:b.scrollWidth,cw:b.clientWidth}})()`);
  await ev(`(()=>{const c=${C};window.__keepWidthData={charging:c.data.charging,fuel:c.data.fuel,expenses:c.data.expenses}})()`);
  /* the workspace reloads its data when it opens: give it a fuel history (one priced refuelling) so every tab and metric exists */
  await ev(`(()=>{window.__keepRefuel=window.pageMocks.refuel_list;window.pageMocks.refuel_list=()=>({available:true,currency:'EUR',rows:[{id:'w1',t:Date.now()-60000,litres:25,total:50}],summary:{count:1,litres:25,cost:50,unpriced_count:0,average_price:2},total:1})})()`);
  const widths = [320, 390, 430, 768, 1280, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 }); await settled(page, 150);
    await ev(`(${C}).closeSheet(false,false,true); (${C}).open('energy')`);
    await page.waitForFunction(`!!(${R}).querySelector('.cc-sheet .en2 .en-bar')`, null, { timeout: 8000 });
    for (const period of ['month', 'week']) {
      await ev(`(${R}).querySelector('.cc-sheet [data-eact="period"][data-value="${period}"]').click()`); await settled(page, 250);
      const seen = {};
      for (let i = 0; i < 12; i++) {
        const tab = ['combined', 'charging', 'fuel'][i % 3];
        await ev(`(${R}).querySelector('.cc-sheet [data-eact="tab:${tab}"]').click()`); await page.waitForTimeout(60);
        const m = await metrics();
        assert.ok(m.sw <= m.cw + 1, `${width}px ${period} ${tab}: no horizontal overflow (${m.sw} > ${m.cw})`);
        (seen[tab] = seen[tab] || []).push(m);
      }
      const all = Object.values(seen).flat(), ref = all[0];
      for (const m of all) for (const key of ['body', 'en', 'bar']) {
        assert.ok(Math.abs(m[key].l - ref[key].l) <= 1 && Math.abs(m[key].r - ref[key].r) <= 1, `${width}px ${period}: ${key} boundaries stay within 1px across Combined/Charging/Fuel ${JSON.stringify({ ref: ref[key], got: m[key] })}`);
      }
      /* the cards of every mode span the same outer boundaries (the grid may place them in one or two columns) */
      for (const m of all) if (m.card) assert.ok(Math.abs(m.card.l - ref.card.l) <= 1 && Math.abs(m.card.r - ref.card.r) <= 1, `${width}px ${period}: the chart card keeps its width`);
    }
    /* metric toggles keep the workspace and period */
    for (const [tab, which, value] of [['charging', 'charge', 'cost'], ['charging', 'charge', 'energy'], ['fuel', 'fuel', 'cost'], ['fuel', 'fuel', 'quantity']]) {
      await ev(`(${R}).querySelector('.cc-sheet [data-eact="tab:${tab}"]').click()`); await page.waitForTimeout(60);
      const before = await metrics(), period = await ev(`(${C}).period`);
      await ev(`(${R}).querySelector('.cc-sheet [data-eact="metric"][data-which="${which}"][data-value="${value}"]').click()`); await page.waitForTimeout(80);
      const after = await metrics();
      assert.equal(await ev(`(${C}).period`), period, `${width}px: the metric keeps the selected period`);
      assert.ok(Math.abs(after.en.w - before.en.w) <= 1 && Math.abs(after.body.w - before.body.w) <= 1, `${width}px ${tab} ${value}: width unchanged by the metric`);
      assert.equal(await ev(`(${R}).querySelector('.cc-sheet [data-eact="metric"][data-which="${which}"][aria-pressed="true"]').dataset.value`), value, `${width}px: ${value} is the pressed metric`);
    }
    await ev(`(${C}).closeSheet(false,false,true)`);
  }

  /* ---- other states keep the same outer geometry: loading, BEV (no fuel), error and long translated labels ---- */
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 }); await settled(page, 150);
    await ev(`(${C}).closeSheet(false,false,true); (${C}).open('energy')`);
    await page.waitForFunction(`!!(${R}).querySelector('.cc-sheet .en2 .en-bar')`, null, { timeout: 8000 });
    await ev(`(${R}).querySelector('.cc-sheet [data-eact="tab:charging"]').click()`); await page.waitForTimeout(80);
    const ref = await metrics();
    const cases = [
      ['loading', `c.data.charging=undefined;c.data.fuel=undefined;c.paintEnergy()`],
      ['BEV (no fuel)', `c.data.fuel={available:false};c.data.expenses={...c.data.expenses,fuel:null};c.paintEnergy()`],
      ['error', `c.energy.error='Request failed';c.paintEnergy()`],
      ['long translated labels', `h.language='el';h.locale.language='el';c.paintEnergy()`],
      ['long translated labels (German)', `h.language='de';h.locale.language='de';c.paintEnergy()`],
    ];
    for (const [name, code] of cases) {
      await ev(`(()=>{const c=${C},h=c.hass;window.__st={ch:c.data.charging,fu:c.data.fuel,ex:c.data.expenses,l:[h.language,h.locale.language],err:c.energy.error};${code}})()`);
      await page.waitForTimeout(60);
      const m = await metrics();
      for (const key of ['body', 'en', 'bar']) assert.ok(Math.abs(m[key].l - ref[key].l) <= 1 && Math.abs(m[key].r - ref[key].r) <= 1, `${width}px ${name}: ${key} keeps its boundaries`);
      assert.ok(m.sw <= m.cw + 1, `${width}px ${name}: no horizontal overflow`);
      if (name.startsWith('BEV')) {
        assert.equal(await ev(`(${R}).querySelectorAll('.cc-sheet .en-tabs').length`), 0, 'a BEV has no tab bar: there is nothing to choose');
        assert.equal(await ev(`!!(${R}).querySelector('.cc-sheet .en2 .en-step') && !!(${R}).querySelector('.cc-sheet .en2 .en-sum')`), true, 'a BEV sees its charging directly');
        assert.equal(await ev(`!(${R}).querySelector('.cc-sheet [data-eact="tab:fuel"], .cc-sheet [data-eact="tab:combined"], .cc-sheet [data-which="fuel"]')`), true, 'no fuel control is left');
      }
      await ev(`(()=>{const c=${C},h=c.hass,k=window.__st;c.data.charging=k.ch;c.data.fuel=k.fu;c.data.expenses=k.ex;h.language=k.l[0];h.locale.language=k.l[1];c.energy.error=k.err;c.paintEnergy()})()`);
    }
    await ev(`(${C}).closeSheet(false,false,true)`);
  }

  /* ---- reconciliation with controlled synthetic records (the daily model is the one the three charts share) ---- */
  const result = await ev(`(()=>{
    const c=${C}, range=c.periodRange(), DAY=86400000, noon=k=>k+12*3600000;
    const d0=c.dayKey(range.start), d1=c.dayKey(d0+DAY+3*3600000), d2=c.dayKey(d1+DAY+3*3600000), d3=c.dayKey(d2+DAY+3*3600000);
    /* the backend's real shape: ONE row per calendar day (s = the day start), kWh split by price state, the day's priced cost */
    const day=(s,paid,free,unpriced,cost)=>({s,live:false,pricing:{energy:paid+free+unpriced,cost},split:{paid,free,unpriced}});
    c.data.charging={...(c.data.charging||{}),chart_rows:[
      day(d0,15,0,0,6.0),      // paid day: 6.0 EUR, 15 kWh
      day(d1,5,0,3,2.0),       // paid and unpriced on one day: the 2.0 is added, the day is flagged
      day(d2,0,8,0,0),         // free only: adds 0, not flagged
      day(d3,0,0,7,0),         // unpriced only: flagged, never silently zero
      day(range.start-DAY*40,99,0,0,99), day(range.end+DAY*40,99,0,0,99) // outside the period: excluded
    ]};
    c.data.fuel={...(c.data.fuel||{}),available:true,rows:[
      {t:noon(d1),litres:25,total:50}, {t:noon(d1)+1000,litres:10,total:20}, {t:noon(d2),litres:5,total:null}, {t:range.end+DAY*40,litres:99,total:99}, {t:noon(d0),litres:7,total:7,deleted:true}
    ]};
    c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c);
    const days=c.dailyExpenses(range), sum=(f)=>days.reduce((a,d)=>a+f(d),0);
    return {elec:sum(d=>d.elec),fuel:sum(d=>d.fuel),nE:sum(d=>d.nElec),nF:sum(d=>d.nFuel),unkE:sum(d=>d.unknownElec),unkF:sum(d=>d.unknownFuel),
      d0:days.find(d=>d.s===d0),d1:days.find(d=>d.s===d1),d2:days.find(d=>d.s===d2),d3:days.find(d=>d.s===d3),sorted:days.every((d,i)=>!i||days[i-1].s<d.s),unique:new Set(days.map(d=>d.s)).size===days.length};
  })()`);
  assert.equal(result.elec, 8, 'daily electricity costs add up to the charging expenses of the period (6 + 2; the outside days are excluded, an unpriced day adds nothing)');
  assert.equal(result.fuel, 70, 'daily fuel costs add up to the fuel expenses (deleted and out-of-period records excluded)');
  assert.equal(result.nE, 4, 'four DAYS with charging (the rows are days, not sessions)'); assert.equal(result.nF, 3, 'three refuellings in the period');
  assert.equal(result.unkE, 2, 'the day with unpriced energy and the unpriced-only day are flagged, never counted as zero'); assert.equal(result.unkF, 1, 'the unpriced refuelling is flagged');
  assert.equal(result.d0.elec, 6, 'a paid day carries its cost'); assert.equal(result.d0.nElec, 1, 'one day row is one day, not a count of sessions');
  assert.equal(result.d1.elec, 2, 'a day with paid and unpriced energy still adds its priced cost'); assert.equal(result.d1.unknownElec, 1, 'and is flagged');
  assert.equal(result.d2.unknownElec, 0, 'a free day is not flagged'); assert.equal(result.d3.unknownElec, 1, 'an unpriced-only day is flagged'); assert.equal(result.d3.elec, 0);
  assert.equal(result.d1.fuel, 70, 'two refuellings on one day aggregate'); assert.equal(result.d1.nFuel, 2);
  assert.ok(result.sorted && result.unique, 'days are chronological and never duplicated');
  /* the Combined total equals the electricity plus the fuel recorded amounts */
  assert.equal(result.elec + result.fuel, 78, 'combined recorded expenses = electricity + fuel');

  /* the cost charts draw from that model: one bar per priced day, no bar for an unknown amount */
  const bars = await ev(`(()=>{const c=${C},range=c.periodRange(),count=html=>{const t=document.createElement('template');t.innerHTML=html;return t.content.querySelectorAll('.c-bar').length};return {charge:count(c.costChart('charging',range)),fuel:count(c.costChart('fuel',range)),combined:count(c.combinedChart(range))}})()`);
  assert.equal(bars.charge, 2, 'two priced charging days (the free, unpriced-only and outside days draw no money bar)'); assert.equal(bars.fuel, 1, 'one priced fuel day'); assert.equal(bars.combined, 2, 'Combined: the two days with money');
  await ev(`(()=>{const c=${C};Object.assign(c.data,window.__keepWidthData);if(window.__keepRefuel)window.pageMocks.refuel_list=window.__keepRefuel;else delete window.pageMocks.refuel_list;c.paint?.()})()`);
};
