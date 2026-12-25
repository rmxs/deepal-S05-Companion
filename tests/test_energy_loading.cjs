const assert=require('assert');
module.exports=async page=>{
  /* the last seven days, then the last thirty: both hold the test's history whatever weekday or date it runs on */
  await page.evaluate(()=>{const iso=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);window.energyUserData=window.userData;window.userData={...(window.userData||{}),deepal_period:{byVehicle:{s05:{energy:{mode:'custom',from:iso(6),to:iso(0)}}}}};});
  await page.evaluate(async()=>{const card=document.getElementById('mobile'),raw=card._rawHass,ws=raw.callWS;window.energyHistoryAsks=[];raw.callWS=function(m){if(m.type==='history/history_during_period')window.energyHistoryAsks.push({days:(Date.parse(m.end_time)-Date.parse(m.start_time))/864e5,ids:m.entity_ids});return ws.call(this,m);};window.energyRestoreWS=()=>{raw.callWS=ws;};const host=document.createElement('div');host.id='energy-loading-test';host.style.cssText='max-width:700px;margin:auto';document.body.append(host);await window.__DEEPAL_COMPANION_ENERGY.panel(host,card);});
  const host=page.locator('#energy-loading-test');await host.locator('[data-en-mode=energy]').click(); /* it opens on Today */ await host.locator('.en-tot').waitFor();
  const asks=await page.evaluate(()=>{window.energyRestoreWS();return window.energyHistoryAsks;}),long=asks.filter(a=>a.days>20),short=asks.filter(a=>a.days<=20),current=id=>/charge_current|charge_[ad]c_current/.test(id);
  assert(short.some(a=>a.ids.some(current)),'The shown week must still ask for the charging current '+JSON.stringify(asks));
  assert(long.length>0&&long.every(a=>!a.ids.some(current)),'The long petrol lookback must not download the charging currents '+JSON.stringify(asks));
  await page.evaluate(()=>{window.historyDelayMS=700;const host=document.getElementById('energy-loading-test');window.oldEnergyBody=host.querySelector('.en-body');window.oldEnergyNow=host.querySelector('.en-tot');window.oldEnergyHeight=window.oldEnergyBody.getBoundingClientRect().height;});
  await host.locator('[data-period="custom"]').click();await host.locator('[data-quick]').click();await host.locator('.en-period-loader').waitFor();
  assert(await page.evaluate(()=>{const host=document.getElementById('energy-loading-test'),body=host.querySelector('.en-body');return body===window.oldEnergyBody&&body.querySelector('.en-tot')===window.oldEnergyNow&&body.getBoundingClientRect().height>=window.oldEnergyHeight-1&&!!body.querySelector('.en-period-loader');}),'Period changes must preserve the card while the next period loads');
  assert.equal(await page.evaluate(()=>{const host=document.getElementById('energy-loading-test'),l=host.querySelector('.en-period-loader'),t=host.querySelector('.en-tot'),a=l.getBoundingClientRect(),b=t.getBoundingClientRect();return l.parentElement===t&&a.height>40&&a.height<=b.height;}),true,'the loader covers the figures being replaced, also while the chart is folded');
  await host.locator('.en-period-loader').waitFor({state:'detached'});assert.equal(await host.locator('.en-tot').count(),1);
  assert.deepEqual(await host.locator('details[data-en-sec]').evaluateAll(n=>n.map(x=>[x.dataset.enSec,x.open])),[['daily',true],['sessions',true],['chart',false]],'days, charges, then the folded chart');
  const price=host.locator('.cc-session').first();await price.waitFor();
  const spacing=await price.evaluate(node=>{const heading=node.closest('.cc-session-row').previousElementSibling;return {gap:node.getBoundingClientRect().top-heading.getBoundingClientRect().bottom,badge:!!node.querySelector('.cc-price-badge b'),note:!!node.querySelector('.cc-location-name+small')};});
  assert(spacing.gap>=4&&spacing.badge&&spacing.note,'Charging prices must have separate spacing, a price badge and an estimate note');
  await host.locator('[data-cc=curve]').first().click();await page.locator('.archived-curve-dialog .charging-curve-block').waitFor();await page.keyboard.press('Escape');await page.locator('.archived-curve-dialog').waitFor({state:'detached'});
  await page.evaluate(()=>{window.historyDelayMS=0;window.userData=window.energyUserData;const host=document.getElementById('energy-loading-test');host.energyCleanup?.();host.remove();});
  console.log('PASS: weekly/monthly loading preserves panel height and content, with chart-local loader and spaced charging-price details.');
};
