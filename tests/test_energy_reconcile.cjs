const assert = require('assert');
/* BF-23 audit: deterministic reconciliation and calendar edge cases for the Energy workspace. The November fixture mirrors the
   owner's reported figures (evidence, not production values). Periods are whole calendar days of the Home Assistant zone, so no
   day is assumed to have 24 hours. Mocked only; the clock and the zone are restored afterwards. */
module.exports = async page => {
  const C = `document.querySelector('deepal-companion-panel').shadowRoot.querySelector('deepal-companion-control-center')`;
  const ev = code => page.evaluate(code);
  const FIXED = '2026-12-10T12:00:00.000Z';
  const range = async (zone, now, period, offset) => ev(`(()=>{const c=${C},realNow=Date.now,zone=c.hass.config.time_zone;Date.now=()=>Date.parse(${JSON.stringify(now)});c.hass.config.time_zone=${JSON.stringify(zone)};c.period=${JSON.stringify(period)};c.periodOffset=${offset};try{const r=c.periodRange();return {start:r.start_time,end:r.end_time,days:c.periodDays(r).length,starts:c.periodDays(r)}}finally{Date.now=realNow;c.hass.config.time_zone=zone;c.period='month';c.periodOffset=0}})()`);
  await ev(`(()=>{const c=${C};window.__keepData={charging:c.data.charging,fuel:c.data.fuel,expenses:c.data.expenses}})()`);
  const savedCurrency = await ev(`(()=>{const h=${C}.hass.config;const k=h.currency;h.currency='EUR';return k===undefined?null:k})()`);
  try {
    /* ---------- calendar edges ---------- */
    let r = await range('America/New_York', '2026-04-10T12:00:00Z', 'month', -1);
    assert.equal(r.start, '2026-03-01T05:00:00.000Z', 'March starts at midnight EST'); assert.equal(r.end, '2026-04-01T03:59:59.999Z', 'March ends at the last millisecond before midnight EDT (spring forward: a 23 hour day inside)');
    assert.equal(r.days, 31, 'March has 31 day bins');
    r = await range('America/New_York', '2026-12-10T12:00:00Z', 'month', -1);
    assert.equal(r.start, '2026-11-01T04:00:00.000Z'); assert.equal(r.end, '2026-12-01T04:59:59.999Z', 'November ends at midnight EST (fall back: a 25 hour day inside)');
    assert.equal(r.days, 30, 'November has 30 day bins'); assert.equal(r.starts[1] - r.starts[0], 25 * 3600000, '1 November has 25 hours and one bin');
    r = await range('UTC', '2028-03-10T12:00:00Z', 'month', -1);
    assert.equal(r.days, 29, 'February 2028 (leap year) has 29 days'); assert.equal(r.end, '2028-02-29T23:59:59.999Z');
    r = await range('UTC', '2027-01-10T12:00:00Z', 'month', -1);
    assert.equal(r.start, '2026-12-01T00:00:00.000Z'); assert.equal(r.end, '2026-12-31T23:59:59.999Z', 'the year boundary');
    r = await range('UTC', '2027-01-10T12:00:00Z', 'month', -2); assert.equal(r.start, '2026-11-01T00:00:00.000Z', 'two months back across the year');
    r = await range('Pacific/Auckland', '2026-12-10T12:00:00Z', 'month', 0); assert.equal(r.start, '2026-11-30T11:00:00.000Z', 'the month starts at midnight of the Home Assistant zone, not of the browser');
    /* the same instant is a different week day in different zones */
    r = await range('UTC', '2026-12-07T01:00:00Z', 'week', 0); assert.equal(r.start, '2026-12-07T00:00:00.000Z', 'Monday 01:00 UTC is the first day of its week');
    r = await range('America/New_York', '2026-12-07T01:00:00Z', 'week', 0); assert.equal(r.start, '2026-11-30T05:00:00.000Z', 'but still Sunday evening in New York: the week began on 30 November');
    r = await range('UTC', '2026-12-10T12:00:00Z', 'week', -1); assert.equal(r.start, '2026-11-30T00:00:00.000Z'); assert.equal(r.end, '2026-12-06T23:59:59.999Z', 'the previous week is its whole seven days'); assert.equal(r.days, 7);
    /* a home whose weeks start on Sunday */
    await ev(`(()=>{const h=${C}.hass;window.__keepLocale=h.locale;h.locale={...h.locale,first_weekday:'sunday'}})()`);
    try { r = await range('UTC', '2026-12-10T12:00:00Z', 'week', 0); assert.equal(r.start, '2026-12-06T00:00:00.000Z', 'the week starts on Sunday'); assert.equal(r.days, 5, 'Sunday to today, Thursday'); r = await range('UTC', '2026-12-06T12:00:00Z', 'week', 0); assert.equal(r.start, '2026-12-06T00:00:00.000Z', 'Sunday itself is the first day'); }
    finally { await ev(`(()=>{${C}.hass.locale=window.__keepLocale})()`); }
    r = await range('America/New_York', '2026-03-12T12:00:00Z', 'week', -1); assert.equal(r.days, 7, 'the week of the spring-forward change still has seven day bins'); assert.equal(r.start, '2026-03-02T05:00:00.000Z');
    r = await range('UTC', '2026-12-06T10:00:00Z', 'd30', 0); assert.equal(r.start, '2026-11-07T00:00:00.000Z', 'last 30 days = 30 whole calendar days including today');

    /* ---------- the November reconciliation fixture ---------- */
    /* Twelve charging sessions on eleven days, aggregated the way the backend does it: ONE chart row per calendar day
       (s = the day start, pricing.cost = the day's priced cost, split = kWh by price state). The reference figures are
       typed in here as plain values; every check below reads what the Control Center computes or shows. */
    const fx = await ev(`(()=>{
      const c=${C},realNow=Date.now; Date.now=()=>Date.parse(${JSON.stringify(FIXED)}); c.period='month'; c.periodOffset=-1;
      const range=c.periodRange(), DAY=86400000, dayStart=n=>range.start+(n-1)*DAY;
      /* [day of month, kWh, free, cost] : 10 free sessions (two of them on the 8th) and 2 paid ones */
      const sessions=[[3,10,1,0],[5,8.6,1,0],[8,6,1,0],[8,7,1,0],[12,5,1,0],[15,6,1,0],[17,4,1,0],[20,7,1,0],[24,6,1,0],[28,6,1,0],[10,3,0,1.2],[22,1.3,0,0.52]];
      const agg=new Map();
      for(const [n,kwh,free,cost] of sessions){const s=dayStart(n),b=agg.get(s)||{s,live:false,pricing:{energy:0,cost:0},split:{free:0,paid:0,unpriced:0}};b.pricing.energy+=kwh;b.pricing.cost+=cost;b.split[free?'free':'paid']+=kwh;agg.set(s,b);}
      const rows=[...agg.values()].sort((a,b)=>a.s-b.s);
      const charging={period:{energy:69.9,sessions:12,cost:1.72,paid_energy:4.3,free_energy:65.6,paid_sessions:2,free_sessions:10,unpriced:0},chart_rows:rows};
      c.data.charging=charging;
      c.data.fuel={available:true,currency:'EUR',summary:{litres:25,count:1,cost:50,average_price:2,unpriced_count:0},rows:[{t:dayStart(14)+9*3600000,litres:25,total:50}]};c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c);
      const days=c.dailyExpenses(range), sum=f=>days.reduce((a,d)=>a+f(d),0), kwh=c.chargeRows(c.data.charging).reduce((a,r)=>a+r.total,0);
      const text=html=>{const t=document.createElement('template');t.innerHTML=html;return t.content.textContent.replace(/\\s+/g,' ')};
      const unit=html=>{const t=document.createElement('template');t.innerHTML=html;return t.content.querySelector('.c-unit')?.textContent||null};
      const ex=c.expenseTotals();
      const out={range:[range.start_time,range.end_time],elec:sum(d=>d.elec),fuel:sum(d=>d.fuel),kwh,rowsN:rows.length,nE:sum(d=>d.nElec),nF:sum(d=>d.nFuel),unknownE:sum(d=>d.unknownElec),
        hero:text(c.combinedHero()),chargeHero:text(c.chargeHero(c.data.charging,c.data.charging.period)),fuelHero:text(c.fuelHero(c.data.fuel)),exTotal:ex.total,exHasFuel:ex.hasFuel,
        charts:[text(c.combinedChart(range)),text(c.chargeChart(c.data.charging,range)),text(c.costChart('charging',range)),text(c.fuelChart(c.data.fuel,range)),text(c.costChart('fuel',range)),text(c.combinedEnergyChart(range))],
        unitCombined:unit(c.combinedChart(range)),unitCharge:unit(c.chargeChart(c.data.charging,range)),unitChargeCost:unit(c.costChart('charging',range)),unitFuel:unit(c.fuelChart(c.data.fuel,range)),unitFuelCost:unit(c.costChart('fuel',range))};
      /* nothing cost anything: the Combined Cost chart stays in currency, with a note, never kWh (the Energy chart shows the kWh) */
      c.data.charging={...charging,chart_rows:rows.map(r=>({...r,pricing:{...r.pricing,cost:0},split:{paid:0,free:r.split.paid+r.split.free,unpriced:0}})),period:{...charging.period,cost:0,paid_sessions:0,free_sessions:12}};
      c.data.fuel={available:true,currency:'EUR',summary:{litres:0,count:0,cost:0,unpriced_count:0},rows:[]};c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c);
      const zero=c.combinedChart(range); out.zeroUnit=unit(zero); out.zeroText=text(zero);
      /* Combined is Energy Insights first: free charging shows its kWh in the hero and the Energy chart, the cost is a confirmed zero */
      out.freeHero=text(c.combinedHero()); const freeEnergy=c.combinedEnergyChart(range); out.freeEnergyUnit=unit(freeEnergy); out.freeEnergyText=text(freeEnergy);
      out.freeBars=(()=>{const t=document.createElement('template');t.innerHTML=freeEnergy;return t.content.querySelectorAll('.c-bar').length})();
      out.freeUnits=(()=>{const t=document.createElement('template');t.innerHTML=freeEnergy;return [...t.content.querySelectorAll('.c-unit')].map(u=>u.textContent)})();
      out.freeWidget=text(c.energyChartHtml('combined',range,true));
      out.mixedUnits=(()=>{c.data.fuel={available:true,currency:'EUR',summary:{litres:25,count:1,cost:50,unpriced_count:0},rows:[{t:dayStart(14)+9*3600000,litres:25,total:50}]};const t=document.createElement('template');t.innerHTML=c.combinedEnergyChart(range);return [...t.content.querySelectorAll('.c-unit')].map(u=>u.textContent)})();
      Date.now=realNow; c.periodOffset=0; return out;
    })()`);
  assert.deepEqual(fx.range, ['2026-11-01T00:00:00.000Z', '2026-11-30T23:59:59.999Z'], 'November boundaries');
  assert.ok(Math.abs(fx.elec - 1.72) < 1e-9, 'daily electricity costs reconcile with the charging expenses: ' + fx.elec);
  assert.equal(fx.fuel, 50, 'daily fuel costs reconcile with the fuel expenses');
  assert.ok(Math.abs(fx.kwh - 69.9) < 1e-9, 'daily kWh reconcile with the delivered energy: ' + fx.kwh);
  assert.equal(fx.rowsN, 11, 'the backend sends one chart row per day: eleven days for twelve sessions');
  assert.equal(fx.nE, 11, 'the daily model counts DAYS with charging, it never claims twelve sessions from eleven day rows');
  assert.equal(fx.unknownE, 0, 'nothing is unpriced in this month'); assert.equal(fx.nF, 1, 'one refuelling');
  assert.match(fx.chargeHero, /12 sessions/, 'the session count on screen comes from the period (12), not from the number of day rows');
  assert.match(fx.chargeHero, /69[.,]9/, 'the delivered energy on screen is 69.9 kWh'); assert.match(fx.chargeHero, /94\s?%/, 'free charging is 94 % of the delivered energy, as the screen says');
  assert.ok(/51[.,]72/.test(fx.hero), 'combined expenses 51.72 are on the screen: ' + fx.hero); assert.ok(/51[.,]72/.test(fx.exTotal), 'and in the total: ' + fx.exTotal);
  assert.match(fx.hero, /Electricity[^0-9]*1[.,]72/, 'electricity 1.72 on the screen'); assert.match(fx.hero, /Fuel[^0-9]*50[.,]00/, 'fuel 50.00 on the screen');
  assert.match(fx.hero, /0[.,]40\/kWh/, 'average paid price 0.40 per kWh is on the screen (paid energy only)');
  assert.match(fx.hero, /2[.,]00\/L/, 'average fuel price 2.00 per litre is on the screen'); assert.match(fx.fuelHero, /2[.,]00/, 'and in the Fuel hero');
  assert.match(fx.hero, /25(?:[.,]0)? L purchased/, 'litres bought are 25 L'); assert.match(fx.hero, /1 refuelling/);
  assert.equal(fx.exHasFuel, true, 'a car with fuel data reports fuel');
  /* litres and kWh are never added: 69.9 + 25 = 94.9 appears nowhere */
  for (const [i, shown] of [fx.hero, fx.chargeHero, fx.fuelHero, ...fx.charts].entries()) assert.ok(!/94[.,]9/.test(shown), 'no figure adds kWh to litres (view ' + i + ')');
  assert.equal(fx.unitCharge, 'kWh'); assert.equal(fx.unitFuel, 'L');
  assert.ok(fx.unitCombined && !/kWh|^L$/.test(fx.unitCombined), 'Combined is on a currency axis: ' + fx.unitCombined);
  assert.equal(fx.unitChargeCost, fx.unitCombined, 'the charging cost chart uses the same currency unit as Combined'); assert.equal(fx.unitFuelCost, fx.unitCombined, 'and so does the fuel cost chart');
  assert.ok(fx.zeroUnit && !/kWh/.test(fx.zeroUnit) && !/kWh/.test(fx.zeroText), 'zero expenses: Combined keeps its currency axis and never switches to kWh: ' + fx.zeroUnit);
  assert.match(fx.zeroText, /No recorded expenses/, 'with an explicit note');
  assert.match(fx.freeHero, /69[.,]9\s*kWh/, 'free charging only: Combined leads with the 69.9 kWh delivered: ' + fx.freeHero);
  assert.match(fx.freeHero, /0[.,]00/, 'and a confirmed zero cost'); assert.ok(!/No expenses/.test(fx.freeHero), 'never "No expenses" when energy was charged');
  assert.match(fx.freeHero, /\d+\s?% free charging/, 'the free share is named');
  assert.equal(fx.freeEnergyUnit, 'kWh', 'the Combined Energy chart is in kWh'); assert.equal(fx.freeBars, 11, 'one bar per charging day, free ones included');
  assert.deepEqual(fx.freeUnits, ['kWh'], 'no litres chart without refuelling'); assert.deepEqual(fx.mixedUnits, ['kWh', 'L'], 'with refuelling, litres get their own chart (never on the kWh axis)');
  assert.equal(fx.freeWidget, fx.freeEnergyText, 'the Overview widget shows the Combined Energy chart');

  /* ---------- partial pricing, deleted records, same day, empty vs unavailable ---------- */
  const edge = await ev(`(()=>{
    const c=${C},realNow=Date.now; Date.now=()=>Date.parse(${JSON.stringify(FIXED)}); c.period='month'; c.periodOffset=-1;
    const range=c.periodRange(), DAY=86400000, day=k=>range.start+k*DAY, at=(k,h)=>day(k)+h*3600000;
    const row=(s,paid,free,unpriced,cost)=>({s,live:false,pricing:{energy:paid+free+unpriced,cost},split:{paid,free,unpriced}});
    /* one row per day: paid 2 / paid 3 / unpriced only (cost 0 = nothing priced) / paid 1.5 with 2 kWh unpriced */
    const period={energy:23,sessions:6,cost:6.5,paid_energy:14,free_energy:0,paid_sessions:3,free_sessions:0,unpriced:2};
    c.data.charging={period,chart_rows:[row(day(1),5,0,0,2),row(day(2),5,0,0,3),row(day(3),0,0,6,0),row(day(4),4,0,2,1.5)]};
    c.data.fuel={available:true,currency:'EUR',rows:[{t:at(1,1),litres:10,total:20},{t:at(1,2),litres:10,total:null},{t:at(2,3),litres:10,total:99,deleted:true},{t:at(2,4),litres:10,total:99,status:'dismissed'}]};c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c);
    const days=c.dailyExpenses(range), sum=f=>days.reduce((a,d)=>a+f(d),0), by=k=>days.find(d=>d.s===day(k));
    const out={elec:sum(d=>d.elec),unknownE:sum(d=>d.unknownElec),nE:sum(d=>d.nElec),fuel:sum(d=>d.fuel),unknownF:sum(d=>d.unknownFuel),nF:sum(d=>d.nFuel),
      d3:{elec:by(3).elec,unk:by(3).unknownElec},d4:{elec:by(4).elec,unk:by(4).unknownElec,n:by(4).nElec},d1:{n:by(1).nElec,unk:by(1).unknownElec}};
    c.data.charging={period,chart_rows:[]};c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c); out.emptyCharge=/No charges in this period/.test(c.costChart('charging',range));
    c.data.charging=undefined; out.loading=/chart sk/.test(c.costChart('charging',range)) && /chart sk/.test(c.combinedChart(range));
    /* an electric car: no fuel data, no fuel total, no fuel in the expenses */
    c.data.charging={period:{...period,unpriced:0,cost:5,sessions:2},chart_rows:[]}; c.data.fuel={available:false};c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c);
    const bev=c.expenseTotals(); out.bevHasFuel=bev.hasFuel; out.bevFuelCost=bev.fuelCost; out.bevFuelCount=bev.fuelCount;
    c.data.fuel={available:true,currency:'EUR',summary:{litres:0,count:0,cost:0,unpriced_count:0},rows:[]};c.data.expenses=window.__fakeExpenses({start_time:range.start_time,end_time:range.end_time},c.data.charging,c.data.fuel,c); out.phevHasFuel=c.expenseTotals().hasFuel;
    Date.now=realNow; c.periodOffset=0; return out;
  })()`);
  assert.equal(edge.elec, 6.5, 'the priced cost of every day is added, including the priced part of a day that also has unpriced energy (2 + 3 + 0 + 1.5)');
  assert.equal(edge.nE, 4, 'four day rows are four days with charging'); assert.equal(edge.unknownE, 2, 'the unpriced-only day and the partly unpriced day are flagged (never silently zero)');
  assert.deepEqual(edge.d3, { elec: 0, unk: 1 }, 'an unpriced-only day adds nothing and is flagged'); assert.deepEqual(edge.d4, { elec: 1.5, unk: 1, n: 1 }, 'a partly priced day keeps its priced cost and is flagged');
  assert.deepEqual(edge.d1, { n: 1, unk: 0 }, 'a fully priced day is not flagged');
  assert.equal(edge.fuel, 20, 'deleted and dismissed refuellings are excluded'); assert.equal(edge.unknownF, 1); assert.equal(edge.nF, 2);
  assert.equal(edge.emptyCharge, true, 'an empty period says so'); assert.equal(edge.loading, true, 'unavailable data is a loading skeleton, not an empty chart');
  assert.equal(edge.bevHasFuel, false, 'an electric car has no fuel in its expenses'); assert.equal(edge.bevFuelCost, 0); assert.equal(edge.bevFuelCount, 0);
  assert.equal(edge.phevHasFuel, true, 'a car that reports fuel has it, even with no refuelling');

  /* ---------- Home Assistant number and currency formatting ---------- */
  const fmt = await ev(`(()=>{const c=${C},h=c.hass,keep=[h.locale.language,h.language,h.config.currency];h.locale.language='de';h.language='de';h.config.currency='USD';try{return {money:c.money(51.72,'USD'),n:c.n(69.9,1)}}finally{[h.locale.language,h.language,h.config.currency]=keep;h.locale.language=keep[0];h.language=keep[1];h.config.currency=keep[2]}})()`);
  assert.match(fmt.money, /51,72/, 'the German decimal comma comes from the Home Assistant language: ' + fmt.money); assert.match(fmt.money, /\$/, 'the currency symbol is the configured one'); assert.match(fmt.n, /69,9/);
  } finally {
    await ev(`(()=>{const c=${C};Object.assign(c.data,window.__keepData);c.period='month';c.periodOffset=0;const h=c.hass.config;if(${JSON.stringify(savedCurrency)}===null)delete h.currency;else h.currency=${JSON.stringify(savedCurrency)}})()`);
  }
};
