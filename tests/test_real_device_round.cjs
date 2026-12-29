/* Real-device round (BF-01..BF-22): the checks the first mocked validation missed, measured on real interactions and
   element geometry. Runs at the end of test_control_center.cjs (CONTROL_CENTER_ONLY). Every backend answer is mocked;
   no vehicle command, charger command or notification is sent. */
const assert = require('assert');
const settled = require('./settled.cjs');

module.exports = async page => {
  const P = "document.querySelector('deepal-companion-panel')";
  const C = P + ".shadowRoot.querySelector('deepal-companion-control-center')";
  const R = C + '.shadowRoot';
  const q = sel => `(${R}).querySelector(${JSON.stringify(sel)})`;
  const ev = s => page.evaluate(s);
  const writes = () => ev(`(window.calls||[]).filter(c => /_(set|save|start|stop|create|remove|test)$/.test(c.op||'')).map(c => c.op)`);
  const commands = () => ev('(window.serviceCalls||[]).length');
  const closeSheet = async () => { await ev(`${C}.closeSheet(false, false, true)`); await page.waitForTimeout(150); };

  await ev(`${P}.navigateMode('control-center')`);
  await page.waitForFunction(`!!${P}.controlCenter`); await ev(`${C}.go('overview')`);
  await page.waitForFunction(`!!${P}.controlCenter && !!${q('.w-energy')}`);
  await page.setViewportSize({ width: 390, height: 844 }); await settled(page, 300);
  const commands0 = await commands();

  /* BF-01/02: one press that is held travels to the end of the range and one on the other side comes back, on the same
     elements, and nothing is saved on the way. */
  const hold = async (kind, field) => {
    const fold = kind === 'comfort' ? (field === 'duration' ? 'exact' : '') : field;
    if (fold) { await ev(`(()=>{const b=${q('.cc-sheet [data-act="ed-fold:' + fold + '"]')};if(b.getAttribute('aria-expanded')!=='true')b.click();})()`); await page.waitForTimeout(150); }
    const box = field === 'temperature' ? '.se-temp' : '.dk-exact', shown = q('.cc-sheet ' + box + (field === 'temperature' ? ' [data-dk-val]' : ' [data-pcc-val]')), value = `${C}.editor.draft.${field}`;
    const [min, max] = field === 'temperature' ? [18, 32] : [1, await ev(`${C}.data.precondition.max_minutes`)], before = await writes(), res = {};
    await ev(`(()=>{const b=${q('.cc-sheet ' + box)};b.scrollIntoView({block:'center'});window.__box=b;window.__pm=[...b.querySelectorAll('.dk-pm')];window.__seen=new Set();})()`); await page.waitForTimeout(150);
    for (const [side, end] of [[1, max], [0, min]]) {
      const at = await ev(`(()=>{const r=window.__pm[${side}].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
      await page.mouse.move(...at); await page.mouse.down();
      await page.waitForFunction(`(window.__seen.add(${value}), ${value} === ${end})`, null, { timeout: 15000 }).catch(() => {});
      await page.mouse.up();
      assert.equal(await ev(value), end, kind + ' ' + field + ': one held press reaches ' + end);
      const text = (await ev(`${shown}.textContent`)).replace(/\s/g, '');
      assert(text.startsWith(String(end)), kind + ' ' + field + ': the shown value follows, ' + text);
      await page.waitForTimeout(400); assert.equal(await ev(value), end, kind + ' ' + field + ': it stops when the button is let go');
    }
    res.seen = await ev('window.__seen.size');
    assert(res.seen >= 8, kind + ' ' + field + ': it passes through the values in between, ' + res.seen);
    assert.equal(await ev(`${q('.cc-sheet ' + box)} === window.__box && window.__pm.every(b => b.isConnected)`), true, kind + ' ' + field + ': no control is replaced while it is held');
    assert.equal((await writes()).length, before.length, kind + ' ' + field + ': holding saves nothing');
  };
  for (const kind of ['schedule-new', 'comfort']) {
    await ev(`${C}.open('${kind}')`); await page.waitForFunction(`!!${q('.cc-sheet .se.dk')}`); await settled(page, 300);
    for (const field of ['temperature', 'duration']) await hold(kind, field);
    await closeSheet();
  }

  /* BF-04: a lost connection keeps the draft, disables saving and restores it on reconnect; nothing is replayed. */
  await ev(`(()=>{const h=window.testHass,c=h.connection,t=new EventTarget();const conn={subscribeMessage:c.subscribeMessage,connected:true,addEventListener:t.addEventListener.bind(t),removeEventListener:t.removeEventListener.bind(t),fire:n=>t.dispatchEvent(new Event(n))};window.__conn=conn;window.__origConn=c;h.connection=conn;${C}.hass=h;${C}.watchConnection();})()`);
  await ev(`${C}.open('schedule-new')`); await page.waitForFunction(`!!${q('.cc-sheet [data-act="ed-fold:temperature"]')}`); await ev(`${q('.cc-sheet [data-act="ed-fold:temperature"]')}.click()`); await page.waitForFunction(`!!${q('.cc-sheet [data-ed="temperature"]')}`);
  await ev(`(()=>{const r=${q('.cc-sheet [data-ed="temperature"]')};r.value='26';r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const w0 = (await writes()).length;
  await ev(`(()=>{window.__conn.connected=false;window.__conn.fire('disconnected');})()`);
  await page.waitForFunction(`!!${q('.cc-sheet .cc-offline')}`);
  const apply = q('.cc-sheet [data-act="sheet:apply"]');
  assert.equal(await ev(`!!${apply}`), true, 'the editor has its Save button (an unmatched selector must fail here, not pass silently)');
  assert.equal(await ev(`${apply}.disabled`), true, 'offline: Save is disabled');
  await ev(`${apply}.removeAttribute('disabled'); ${apply}.click()`);
  assert.equal((await writes()).length, w0, 'offline: even a forced Save click sends nothing');
  assert.equal(await ev(`${q('.cc-sheet [data-ed="temperature"]')}.value`), '26', 'offline: the draft is kept');
  await ev(`(()=>{window.__conn.connected=true;window.__conn.fire('ready');})()`);
  await page.waitForFunction(`!${q('.cc-sheet .cc-offline')}`);
  assert.equal(await ev(`${q('.cc-sheet [data-ed="temperature"]')}.value`), '26', 'reconnect: the draft is still there');
  assert.equal(await ev(`${apply}.disabled`), false, 'reconnect: Save is available again');
  assert.equal((await writes()).length, w0, 'reconnect: nothing is replayed or saved by itself');
  await closeSheet();
  await ev(`(()=>{window.testHass.connection=window.__origConn;${C}.hass=window.testHass;})()`);

  /* BF-19: the Overview says "blocked" only for a fresh reading at or below the threshold, as the backend decides. */
  const pre = async battery => { await ev(`(()=>{const c=${C};c.data.precondition={...c.data.precondition,battery:${JSON.stringify(battery)}};c.paint();})()`); return ev(`${q('.w-pre')}.textContent`); };
  const saved = await ev(`JSON.stringify(${C}.data.precondition.battery || null)`);
  let text = await pre({ soc: 22, threshold: 40, fresh: true, report: Date.now() / 1000 - 60, blocked: 'battery_low' });
  assert.match(text, /block/i, 'blocked: a fresh 22 % at a 40 % threshold is reported as blocking a start');
  text = await pre({ soc: 22, threshold: 40, fresh: false, report: Date.now() / 1000 - 9000, blocked: 'battery_stale' });
  assert.match(text, /is old/, 'stale: the old reading is explained, not reported as a block');
  text = await pre({ soc: null, threshold: 40, fresh: false, report: null, blocked: 'battery_unavailable' });
  assert.doesNotMatch(text, /blocks a start right now/, 'unavailable: not reported as a block');
  text = await pre({ soc: 64, threshold: 40, fresh: true, report: Date.now() / 1000 - 60, blocked: null });
  assert.doesNotMatch(text, /block/i, 'permitted: no block');
  await ev(`(()=>{const c=${C};c.data.precondition={...c.data.precondition,battery:${saved}};c.paint();})()`);

  /* BF-05/06: card geometry and Quick alerts tiles, by bounding boxes, at phone widths and in a narrow container. */
  const geometry = async label => ev(`(()=>{const R=${R};const box=e=>e.getBoundingClientRect();const bad=[];
    for(const w of R.querySelectorAll('.w-pre,.w-charge,.w-notify')){const b=box(w);for(const n of w.querySelectorAll('*')){const r=box(n);if(!r.width||!r.height||getComputedStyle(n).visibility==='hidden')continue;if(r.left<b.left-1||r.right>b.right+1)bad.push('outside '+w.className+': '+(n.className||n.tagName));}}
    const tiles=[...R.querySelectorAll('.w-notify .qat')].map(box);for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++){const a=tiles[i],c=tiles[j];if(a.left<c.right-1&&c.left<a.right-1&&a.top<c.bottom-1&&c.top<a.bottom-1)bad.push('tiles '+i+'/'+j+' overlap');}
    for(const t of R.querySelectorAll('.w-notify .qat')){const tb=box(t),parts=[...t.children].map(box);for(const p of parts)if(p.left<tb.left-1||p.right>tb.right+1||p.top<tb.top-1||p.bottom>tb.bottom+1)bad.push('tile part outside its tile');for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++){const a=parts[i],c=parts[j];if(a.width&&c.width&&a.left<c.right-1&&c.left<a.right-1&&a.top<c.bottom-1&&c.top<a.bottom-1)bad.push('tile parts overlap');}}
    return bad.slice(0,6);})()`).then(bad => assert.deepEqual(bad, [], label + ': nothing outside its card and no overlapping tiles'));
  for (const width of [320, 390, 430]) { await page.setViewportSize({ width, height: 844 }); await settled(page, 250); await geometry(width + ' px'); }
  await page.setViewportSize({ width: 844, height: 390 }); await settled(page, 250); await geometry('phone landscape');
  await page.setViewportSize({ width: 1440, height: 900 }); await ev(`${P}.style.maxWidth='560px'`); await settled(page, 300);
  await geometry('560 px container in a 1440 px window');
  assert.equal(await ev(`getComputedStyle(${q('.cc-grid')}).gridTemplateColumns.split(' ').length`), 1, 'a narrow container stacks the widgets, whatever the window width');
  await ev(`${P}.style.maxWidth=''`); await settled(page, 300);

  /* BF-20: desktop bento rows share their edges. */
  await page.setViewportSize({ width: 1280, height: 900 }); await settled(page, 400);
  const rect = s => ev(`(()=>{const b=${q(s)}.getBoundingClientRect();return [Math.round(b.left),Math.round(b.top),Math.round(b.right),Math.round(b.bottom)]})()`);
  const [energy, preW, charge, notify, activity] = [await rect('.w-energy'), await rect('.w-pre'), await rect('.w-charge'), await rect('.w-sess'), await rect('.w-activity')];
  assert(Math.abs(energy[1] - preW[1]) <= 1 && Math.abs(energy[3] - charge[3]) <= 1, 'Energy spans Preconditioning and Charging: ' + JSON.stringify({ energy, preW, charge }));
  assert(Math.abs(notify[3] - notify[1] - (activity[3] - activity[1])) <= 1 && Math.abs(notify[2] - notify[0] - (activity[2] - activity[0])) <= 2, 'Charging Sessions and Activity share a row and have the same size');

  /* BF-07/08/13: the Energy workspace opens on Week, its period label is centred between two arrows that keep their place. */
  await ev(`${C}.open('energy')`); await page.waitForFunction(`!!${q('.cc-sheet .en-step')}`);
  assert.equal(await ev(`${C}.period`), 'week', 'the Energy history opens on Week');
  const centred = () => ev(`(()=>{const s=${q('.cc-sheet .en-step')},k=[...s.children].map(n=>n.getBoundingClientRect()),b=s.getBoundingClientRect();return {n:k.length,label:(k[1].left+k[1].right)/2-(b.left+b.right)/2,left:k[0].width,right:k[2].width}})()`);
  let c = await centred();
  assert(c.n === 3 && Math.abs(c.label) <= 1, 'the period label is centred: ' + JSON.stringify(c));
  await ev(`${q('.cc-sheet [data-eact="period"][data-value="month"]')}.click()`); await page.waitForTimeout(250);
  c = await centred();
  assert(c.n === 3 && Math.abs(c.label) <= 1 && c.left > 0 && c.right > 0, 'with a disabled arrow the label stays centred and the arrows keep their space: ' + JSON.stringify(c));
  const pressed = await ev(`(()=>{const b=${q('.cc-sheet .en-tabs [aria-pressed=true]')},o=${q('.cc-sheet .en-tabs [aria-pressed=false]')};const p=b.parentElement.querySelector(':scope > .vpill');return [p&&Math.abs(p.getBoundingClientRect().left-b.getBoundingClientRect().left)<=1?getComputedStyle(p).backgroundColor:'',getComputedStyle(o).backgroundColor,getComputedStyle(b).backgroundColor]})()`);
  assert(pressed[0] && pressed[0] !== pressed[1], 'the selected Energy mode has its own background: ' + pressed);
  await closeSheet();
  /* CD-09: the workspace's own period never becomes the Overview's: period, range and figures come back as they were, and a
     period change reads only the figures of the period. */
  await page.waitForTimeout(400);
  await ev(`(()=>{const c=${C};c.period='d30';c.periodOffset=0;c.custom=null;c.data.expenses={currency:'EUR',marker:1};window.calls.length=0;})()`);
  await ev(`${C}.open('energy')`); await page.waitForFunction(`!!${q('.cc-sheet .en-step')}`); await settled(page, 300);
  const ops = () => ev(`window.calls.filter(x=>x.type==='deepal_companion/request').map(x=>x.op)`);
  let seen = await ops();
  assert.equal(await ev(`${C}.period`), 'week'); assert(seen.includes('charging_dashboard') && seen.includes('expenses_get'), 'the week is read: ' + seen);
  assert(!['health_get', 'notifications_get', 'precondition_get', 'charger_limit_get', 'maintenance_get', 'car_log_get', 'plan_debug_get'].some(op => seen.includes(op)), 'opening Energy does not read the rest of the Overview again: ' + seen);
  await ev(`${q('.cc-sheet [data-eact="step"][data-value="-1"]')}.click()`); await page.waitForTimeout(300);
  
  assert.deepEqual(await ev(`(()=>{const c=${C};window.calls.length=0;c.closeSheet(false,false,true);return [c.period,c.periodOffset,c.custom,c.data.expenses?.marker]})()`), ['d30', 0, null, 1], 'closing Energy gives the Overview its own period and figures back at once');
  await page.waitForTimeout(900);
  seen = await ops(); assert.equal(seen.filter(op => op === 'expenses_get').length, 1, 'and refreshes them once: ' + seen);
  assert.equal(await ev(`${C}.period`), 'd30');
  /* the Energy redesign: the Total expenses tile opens the workspace on the period it shows; the window title names the tab;
     the Combined chart follows its totals; fuel money is in the currency of the refuellings and has the fuel colour */
  await ev(`(()=>{const c=${C};c.period='month';c.paint()})()`);
  await ev(`${q('.kpi[data-k=expenses]')}.click()`); await page.waitForFunction(`!!${q('.cc-sheet .en2 .en-bar')}`);
  assert.equal(await ev(`${C}.period`), 'month', 'the tile keeps its month');
  const phev = await ev(`(()=>{const c=${C},old={fuel:c.data.fuel,expenses:c.data.expenses,charging:c.data.charging};c.data.charging=c.data.charging||{period:{sessions:0},chart_rows:[]};
    c.data.fuel={available:true,currency:'CHF',rows:[{id:'x',t:Date.now()-1000,litres:30,total:60,currency:'CHF'}],summary:{count:1,litres:30,cost:60,currency:'CHF',unpriced_count:0,average_price:2},average:{l_per_100km:3.4}};
    c.data.expenses={currency:'EUR',electricity:{sessions:1,unpriced:0,cost:5,energy:10},fuel:{count:1,litres:30,cost:60,currency:'CHF',unpriced:0},total:{amount:65,unknown:0,mixed:false,distance_km:500,cost_per_km:.13},days:[]};
    const title=()=>c.shadowRoot.querySelector('.cc-sheet .sh h2').textContent,tab=t=>c.shadowRoot.querySelector('.cc-sheet [data-eact="tab:'+t+'"]').click(),out={};
    tab('combined');out.combined=title();const box=n=>c.shadowRoot.querySelector('.cc-sheet '+n).getBoundingClientRect();out.order=box('.en-cmb .en-sum').bottom<=box('.en-cmb .en-chart').top&&box('.en-cmb .en-chart').bottom<=box('.en-cmb [data-en-facts]').top;out.tiles=c.shadowRoot.querySelector('.cc-sheet .en-cmb [data-en-facts]').textContent;
    tab('fuel');out.fuel=title();out.money=c.shadowRoot.querySelector('.cc-sheet .en-fu').textContent;out.bar=c.shadowRoot.querySelector('.cc-sheet .en-chart').innerHTML.includes('--series-fuel');
    tab('charging');out.charging=title();Object.assign(c.data,old);return out;})()`);
  assert.deepEqual([phev.combined, phev.fuel, phev.charging], ['Energy', 'Fuel & Refuelling', 'Energy'], 'the title follows the tab');
  assert.equal(phev.order, true, 'Combined: the total, then the chart, then distance and cost per km');
  assert.match(phev.tiles, /500.*km.*0\.13.*3\.4/s, 'distance, cost per km and average fuel use are the backend values: ' + phev.tiles);
  assert.match(phev.money, /CHF.*60/s, 'fuel money keeps its own currency: ' + phev.money); assert.match(phev.money, /\/L/); assert.equal(phev.bar, true, 'refuelling bars use the fuel colour');
  await ev(`${C}.closeSheet(false,false,true)`); await ev(`${C}.period='d30'`);
  await ev(`(()=>{const c=${C};c.period='month';return c.load({silent:true})})()`);

  /* closed while its saved range is still being read: the late answer never lands on the Overview */
  await page.waitForTimeout(400);
  const early = await ev(`(async()=>{const c=${C},DR=window.__DEEPAL_COMPANION_DATE_RANGE,load=DR.load,resolve=DR.resolve;let go;const gate=new Promise(r=>go=r);
    DR.load=async()=>({history:{mode:'custom',from:'2026-01-01',to:'2026-01-05'}});DR.resolve=async()=>{await gate;return {from:'2026-01-01',to:'2026-01-05',start:1767225600,end:1767657600,days:5}};
    try{void c.open('energy');await new Promise(r=>setTimeout(r,60));c.closeSheet(false,false,true);go();await new Promise(r=>setTimeout(r,60));return [c.period,c.custom,c.sheetOpen];}finally{DR.load=load;DR.resolve=resolve;}})()`);
  assert.deepEqual(early, ['month', null, false], 'a range that arrives after closing is dropped');

  /* BF-09: an electric car has Charging only. */
  const fuelSaved = await ev(`JSON.stringify(${C}.data.fuel ?? null)`);
  await ev(`(()=>{const c=${C};c.data.fuel={available:false};c.paint();})()`);
  assert.equal(await ev(`(${R}).querySelectorAll('.w-energy [data-act^="energy:"]').length`), 0, 'BEV: no Combined, Charging or Fuel choice');
  assert.equal(await ev(`${C}.energyView()`), 'charging', 'BEV: Charging only');
  await ev(`(()=>{const c=${C};c.data.fuel=${fuelSaved};c.paint();})()`);

  /* BF-14: Run checks shows that it runs, never runs twice at once, and reports completion with the time. */
  await ev(`(()=>{window.__hz=0;const real=window.pageMocks.health_get;window.__hzReal=real;window.__hzHeld=null;window.pageMocks.health_get=()=>{window.__hz++;return new Promise(r=>{const go=()=>r({...real(),checked:Math.floor(Date.now()/1000)+3600*(window.__hzSeq=(window.__hzSeq||0)+1)});if(window.__hzHeld)window.__hzHeld.push(go);else setTimeout(go,50);});};})()`); /* every answer is an hour later than the last, so a repaint with the old time cannot pass */
  await ev(`${C}.open('diagnostics')`); await page.waitForFunction(`!!${q('.cc-sheet [data-act="health:run"]')}`);
  await page.waitForTimeout(600); await ev('window.__hzHeld=[];window.__hz=0'); /* from here the answer waits until the test lets it go, so a slow computer cannot finish the check before the second click */
  const whenBefore = await ev(`${q('.cc-sheet .hz-when')}.textContent`);
  await ev(`${q('.cc-sheet [data-act="health:run"]')}.click()`);
  assert.equal(await ev(`${q('.cc-sheet [data-act="health:run"]')}.getAttribute('aria-busy')`), 'true', 'Run checks shows its running state');
  await ev(`void ${C}.healthAction('run', ${q('.cc-sheet [data-act="health:run"]')})`); /* a second request while it runs (the button itself is disabled) */
  await page.waitForTimeout(100);
  assert.equal(await ev(`${C}.healthRunning`), true, 'the first check still runs at the second click');
  assert.equal(await ev('window.__hz'), 1, 'a second click while it runs starts nothing');
  await ev('(()=>{const held=window.__hzHeld;window.__hzHeld=null;held.forEach(go=>go());})()');
  await page.waitForFunction(`!${q('.cc-sheet [data-act="health:run"]')}.disabled`);
  assert.equal(await ev('window.__hz'), 1, 'nor does it start one when the first check finishes');
  const whenAfter = await ev(`${q('.cc-sheet .hz-when')}.textContent`);
  assert.match(whenAfter, /Last checked/, 'completion shows the time of the check'); assert.notEqual(whenAfter, whenBefore, 'the shown time changed to the new check (' + whenBefore + ' -> ' + whenAfter + ')');
  /* a failed Run checks: the error is reported, the button is usable again and the last good summary stays */
  const ringBefore = await ev(`${q('.cc-sheet .hz-ring')}.outerHTML`);
  await ev(`window.pageMocks.health_get=()=>{throw new Error('Simulated health failure')}`);
  await ev(`${q('.cc-sheet [data-act="health:run"]')}.click()`);
  await page.waitForFunction(`/Simulated health failure/.test(${P}.shadowRoot.querySelector('.status')?.textContent||'')`, null, { timeout: 5000 });
  assert.equal(await ev(`${q('.cc-sheet [data-act="health:run"]')}.disabled`), false, 'after a failed run the button works again');
  assert.equal(await ev(`${C}.healthRunning`), false, 'a failed run is no longer "running"');
  assert.equal(await ev(`${q('.cc-sheet .hz-ring')}.outerHTML`), ringBefore, 'a failed run keeps the last good summary');
  assert.doesNotMatch(await ev(`${P}.shadowRoot.querySelector('.status').textContent`), /Checks finished/, 'a failed run never says the checks finished');
  await ev('window.pageMocks.health_get=window.__hzReal');
  await closeSheet();

  /* BF-10: the supplied photo is the Charge target background, loaded locally, under the controls. */
  await ev(`${C}.open('charge')`); await page.waitForFunction(`!!${q('.cc-sheet[data-kind=charge] .ct')}`);
  const art = await ev(`(()=>{const s=getComputedStyle(${q('.cc-sheet[data-kind=charge]')},'::before');return {bg:s.backgroundImage,pe:s.pointerEvents}})()`);
  assert.match(art.bg, /images\/control-center\/charge-target-bg\.webp/, 'the background is the local webp asset');
  assert.equal(art.pe, 'none', 'the artwork never takes a tap');
  const url = art.bg.match(/url\("([^"]+)"\)/)[1];
  const size = await ev(`new Promise(r=>{const i=new Image();i.onload=()=>r([i.naturalWidth,i.naturalHeight]);i.onerror=()=>r(null);i.src=${JSON.stringify(url)};})`);
  assert.deepEqual(size, [1536, 1024], 'the asset loads');
  await closeSheet();

  /* BF-21: switching the Studio preview state settles at once and keeps one scroll owner. */
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 800 ? 800 : 844 }); await settled(page, 200);
    await ev(`${C}.open('card')`);
    const canon = `${q('.cc-sheet .canon')}.shadowRoot`;
    await page.waitForFunction(`!!(${canon})?.querySelector('.studio-window > *')`); await settled(page, 400);
    if (width < 800) await ev(`(${canon}).querySelector('[data-studio-view="preview"]').click()`);
    const w1 = (await writes()).length;
    for (let i = 0; i < 10; i++) for (const mode of ['ac', 'live']) {
      await ev(`(()=>{const s=(${canon}).querySelector('[data-studio="mode"]');s.value='${mode}';s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      const frames = await ev(`new Promise(res=>{const f=(${canon}).querySelector('.studio-window'),p=f.firstElementChild,out=[];let n=0;const t=()=>{out.push(f.clientWidth+'|'+f.style.height+'|'+p.style.transform);if(++n<24)requestAnimationFrame(t);else res(out)};requestAnimationFrame(t)})`);
      assert.equal(new Set(frames.slice(8)).size, 1, width + ' px: the preview settles after switching to ' + mode + ': ' + [...new Set(frames)].join(' ; '));
    }
    const owner = await ev(`(()=>{const pv=(${canon}).querySelector('.studio-preview');return pv.scrollHeight>pv.clientHeight+1})()`);
    assert.equal(owner, false, width + ' px: the preview column has no scrollbar of its own');
    assert.equal(await ev(`(${canon}).querySelectorAll('.studio-window > *').length`), 1, width + ' px: one preview instance');
    const fit = await ev(`(()=>{const c=${canon},f=c.querySelector('.studio-window').getBoundingClientRect(),h=c.querySelector('.studio-window > *').shadowRoot.querySelector('ha-card').getBoundingClientRect();return [h.left-f.left,f.right-h.right]})()`);
    assert(fit[0] >= -1 && fit[1] >= -1, width + ' px: the card is not clipped ' + JSON.stringify(fit));
    /* the card always fills the full preview width, also in tall states such as DC charging */
    for (const mode of ['dc', 'plugged', 'live']) {
      await ev(`(()=>{const s=(${canon}).querySelector('[data-studio="mode"]');s.value='${mode}';s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await settled(page, 500);
      const span = await ev(`(()=>{const c=${canon},f=c.querySelector('.studio-window').getBoundingClientRect(),h=c.querySelector('.studio-window > *').shadowRoot.querySelector('ha-card').getBoundingClientRect();return [Math.abs(h.left-f.left),Math.abs(f.right-h.right)]})()`);
      assert(span[0] <= 2 && span[1] <= 2, width + ' px ' + mode + ': the card fills the preview width ' + JSON.stringify(span));
    }
    assert.equal((await writes()).length, w1, width + ' px: switching preview states saves nothing');
    await closeSheet();
  }

  /* BF-16 / Classic retirement: every old address, and none, starts the Control Center (the workspace each opens is checked in
     test_classic_routes.cjs); the panel has no other mode. */
  const modeFor = hash => ev(`(()=>{const keep=location.hash;history.replaceState(history.state,'',location.pathname+location.search+${JSON.stringify(hash)});const m=document.createElement('deepal-companion-panel').mode;history.replaceState(history.state,'',location.pathname+location.search+keep);return m;})()`);
  assert.equal(await modeFor(''), 'control-center', 'no address: the Control Center');
  for (const hash of ['#overview', '#control-center', '#card', '#settings', '#sessions', '#history', '#costs', '#charging', '#chargers', '#charger', '#logs', '#health', '#maintenance', '#notifications', '#preconditioning', '#unknown'])
    assert.equal(await modeFor(hash), 'control-center', hash + ' opens the Control Center');

  /* BF-22A: the Overview Charging Sessions widget: all-time totals, the newest charge and the two ways in. */
  await page.setViewportSize({ width: 1280, height: 900 }); await settled(page, 300);
  await ev(`${C}.go('overview')`); await page.waitForFunction(`!!${q('.w-sess .ss-stats')}`);
  const sess = await ev(`(()=>{const w=${q('.w-sess')};return {stats:[...w.querySelectorAll('.ss-stat b')].map(b=>b.textContent),latest:!!w.querySelector('.ss-last'),links:[...w.querySelectorAll('[data-act]')].map(b=>b.dataset.act)}})()`);
  assert.equal(sess.stats.length, 3, 'energy, cost and session count: ' + JSON.stringify(sess));
  assert.match(sess.stats[0], /kWh/, 'all-time energy in kWh');
  assert.equal(sess.stats[2], String(await ev(`${C}.data.charging.total`)), 'the count is the all-time total, not the period');
  assert(sess.latest, 'the newest charge is shown');
  assert.deepEqual(sess.links.filter(a => /^open:/.test(a)).sort(), ['open:battery-history', 'open:sessions'], 'links to the history and to every session');
  /* The Overview asks for the newest charge only; the full page is read when the visitor opens Sessions. */
  const pageLimits = () => ev(`(window.calls||[]).filter(m=>m.op==='sessions_page').map(m=>m.data&&m.data.limit)`);
  const beforeOpening = await pageLimits();
  assert(beforeOpening.length && beforeOpening.every(limit => limit === 1), 'the Overview reads one charge, never the whole list: ' + JSON.stringify(beforeOpening));
  /* BF-22B/C/D: the complete sessions page, with its rich cards and the Battery & petrol history, inside the Control Center. */
  const classicMode = await ev(`${P}.mode`);
  await ev(`${q('.w-sess [data-act="open:sessions"]')}.click()`);
  const canonS = `(${q('.cc-sheet[data-kind=sessions] .canon')}).shadowRoot`;
  await page.waitForFunction(`!!${q('.cc-sheet[data-kind=sessions] .canon')} && (${canonS}).querySelectorAll('.charge-session').length>0`, null, { timeout: 15000 });
  assert.equal(await ev(`${P}.mode`), classicMode, 'no Classic navigation: the Control Center stays open');
  assert((await pageLimits()).slice(beforeOpening.length).some(limit => limit > 1), 'opening Sessions reads the full page');
  const ws = await ev(`(()=>{const r=${canonS};return {cards:r.querySelectorAll('.charge-session').length,filters:!!r.querySelector('[name=session_location]')&&!!r.querySelector('[name=session_sort]'),views:r.querySelectorAll('[data-action^="session-view-"]').length,curve:r.querySelectorAll('[data-action="view-curve"]').length,edit:r.querySelectorAll('[data-action="edit-session"]').length,totals:!!r.querySelector('[data-energy-total]')&&!!r.querySelector('[data-cost-total]')}})()`);
  assert(ws.cards > 0 && ws.filters && ws.views === 2 && ws.totals, 'the full sessions page: ' + JSON.stringify(ws));
  assert(ws.edit > 0, 'charges can be edited from the Control Center: ' + JSON.stringify(ws));
  await ev(`(${canonS}).querySelector('[data-action="session-view-table"]').click()`);
  await page.waitForFunction(`!!(${canonS}).querySelector('.charge-session-list.is-table, table.cost-data-table')`);
  /* BF-22E/F/G: the Y axis fits the visible readings (no fixed 10 % floor), 0-100 % on request; Low/High/Latest from samples. */
  /* BF-010: the history chart has its own workspace */
  await closeSheet(); await ev(`${q('.w-sess [data-act="open:battery-history"]')}.click()`);
  const canonH = `(${q('.cc-sheet[data-kind=battery-history] .canon')}).shadowRoot`;
  await page.waitForFunction(`!!${q('.cc-sheet[data-kind=battery-history] .canon')} && !!(${canonH}).querySelector('.history-line-chart svg.en-ch')`, null, { timeout: 15000 });
  const axis = () => ev(`(()=>{const s=(${canonH}).querySelector('.history-line-chart svg.en-ch');return {mode:s.dataset.axis,min:Number(s.dataset.ymin),max:Number(s.dataset.ymax),ticks:s.querySelectorAll('.en-yt').length,stats:[...(${canonH}).querySelectorAll('.history-line-chart .en-stat b')].map(b=>b.textContent)}})()`);
  let ax = await axis();
  const lowHigh = ax.stats.slice(0, 2).map(t => parseFloat(t));
  assert.equal(ax.mode, 'auto', 'Auto is the default axis');
  assert(ax.ticks >= 4 && ax.ticks <= 6, '4-6 readable ticks: ' + JSON.stringify(ax));
  assert(ax.min <= lowHigh[0] && ax.max >= lowHigh[1] && ax.min >= 0 && ax.max <= 100, 'the axis holds the lowest and highest reading: ' + JSON.stringify(ax));
  assert.equal(ax.stats.length, 3, 'Low, High and Latest for an electric car');
  await ev(`(${canonH}).querySelector('[data-enaxis="full"]').click()`); ax = await axis();
  assert.deepEqual([ax.mode, ax.min, ax.max], ['full', 0, 100], 'Full range is 0-100 %');
  await ev(`(${canonH}).querySelector('[data-enaxis="auto"]').click()`); ax = await axis();
  assert.equal(ax.mode, 'auto', 'back to Auto');
  await ev(`(${canonH}).querySelector('[data-enseries="batt"]').click()`);
  assert.equal(await ev(`(${canonH}).querySelector('[data-enseries="batt"]').getAttribute('aria-pressed')`), 'true', 'the only line cannot be hidden');
  assert(await ev(`(${canonH}).querySelectorAll('.history-line-chart .en-seg title').length > 0`), 'timeline blocks name what they were');
  /* the sessions sheet keeps its view when opened again */
  await closeSheet(); await ev(`${C}.open('sessions')`);
  await page.waitForFunction(`!!${q('.cc-sheet[data-kind=sessions] .canon')} && !!(${canonS}).querySelector('.charge-session-list')`, null, { timeout: 15000 });
  assert.equal(await ev(`(${canonS}).querySelector('[data-action="session-view-table"]').getAttribute('aria-pressed')`), 'true', 'the chosen view is kept');
  await ev(`(${canonS}).querySelector('[data-action="session-view-grid"]').click()`);
  await closeSheet();
  /* BF-22L: the energy source of a session: basis and certainty kept apart (same rules as the backend). */
  const cls = await ev(`[${C}.energyClass({energy:5,source:'meter'},4),${C}.energyClass({energy:5,source:'receipt'},4),${C}.energyClass({energy:5,source:'power'},4),${C}.energyClass({energy:5,source:'battery'},4),${C}.energyClass({energy:5,source:'fallback'},4),${C}.energyClass({energy:null},4),${C}.energyClass({energy:null},null)]`);
  assert.deepEqual(cls, ['charger_measured', 'charger_measured', 'charger_estimated', 'battery_estimated', 'battery_estimated', 'battery_side', 'unknown']);
  const parts = await ev(`${C}.energySourceParts({energy_sources:{charger_measured:{energy:10,sessions:1},charger_estimated:{energy:0,sessions:0},battery_estimated:{energy:68.5,sessions:6},battery_side:{energy:0,sessions:0},unknown:{energy:0,sessions:1}}}).map(p=>p[1])`);
  assert.deepEqual(parts, [10, 0, 68.5, 0], 'battery estimates are never shown as measured by the charger');
  assert.match(await ev(`${C}.energySourceNote({energy_sources:{charger_measured:{energy:10,sessions:1},charger_estimated:{energy:0,sessions:0},battery_estimated:{energy:68.5,sessions:6},battery_side:{energy:0,sessions:0},unknown:{energy:0,sessions:1}}})`), /1 of 8.*1 charge has no energy reading/, 'unknown energy stays visible as unknown');

  assert.equal(await commands(), commands0, 'no vehicle or charger command was sent by any of these checks');
  await page.setViewportSize({ width: 1280, height: 900 });
  console.log('REAL_DEVICE_ROUND: all checks passed');
};
