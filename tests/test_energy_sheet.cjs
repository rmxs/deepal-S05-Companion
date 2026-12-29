const assert=require("assert"),fs=require("fs"),path=require("path"),{openSheetPage}=require("./sheet_page.cjs"),calendar=require("./date_range_pick.cjs");
(async()=>{
 const {page,errors,close}=await openSheetPage({energy:true});
 try {
  await calendar.install(page);
  await page.setViewportSize({width:420,height:900});
  await page.evaluate(()=>{const c=document.getElementById("tablet");c._enSheet=true;c._force();});
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector(".tdy .td-live"),null,{timeout:15000});
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-en-mode="energy"]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector(".en-infotog"),null,{timeout:15000});
  const st=()=>page.evaluate(()=>{const b=document.getElementById("tablet")._el.box;const a=b.querySelector(".en-info"),t=b.querySelector(".en-infotog");return {hidden:a.hidden,expanded:t.getAttribute("aria-expanded"),visible:a.getBoundingClientRect().height>0,now:!!b.querySelector(".en-tot"),charges:!!b.textContent.includes("Charges")};});
  let s=await st();assert.ok(s.hidden&&s.expanded==="false"&&!s.visible&&s.now,"notes are folded at first "+JSON.stringify(s));
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("[data-eninfo]").click());
  s=await st();assert.ok(!s.hidden&&s.expanded==="true"&&s.visible,"notes open on request "+JSON.stringify(s));
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("[data-eninfo]").click());
  s=await st();assert.ok(s.hidden&&s.expanded==="false","notes fold again "+JSON.stringify(s));
  // Custom date range (the shared calendar): open, validate, apply, edit, cancel, preset.
  const box=()=>document.getElementById("tablet")._el.box;
  await page.waitForFunction(()=>!!window.__DEEPAL_COMPANION_DATE_RANGE&&!!document.getElementById("tablet")._el.box.querySelector('[data-period="custom"]'),null,{timeout:15000});
  const days={from:(n=>{const t=new Date();return new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate()-n)).toISOString().slice(0,10);})(3),to:(n=>{const t=new Date();return new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate()-n)).toISOString().slice(0,10);})(2)};
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-period="custom"]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector('.dr-editor'),null,{timeout:5000});
  if(process.env.DR_SHOTS){fs.mkdirSync(path.resolve(__dirname,"../screenshots/date-range"),{recursive:true});await page.screenshot({path:path.resolve(__dirname,"../screenshots/date-range/01-editor-mobile-420.png")});}
  assert.ok(await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('.dr-pick').matches(':popover-open')),"Custom opens the calendar at once");
  const empty=await page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor');return {native:e.querySelectorAll('input[type=date]').length,calendars:e.querySelectorAll('.dr-days').length,apply:e.querySelector('[data-apply]').disabled,order:[...e.children].map(n=>n.className||n.tagName),labs:[...e.querySelectorAll('.dr-lab')].map(n=>n.textContent),actions:[...e.querySelectorAll('.dr-btn')].map(n=>[n.getAttribute('aria-label'),n.getAttribute('title'),n.textContent.trim()])};});
  assert.deepEqual([empty.native,empty.calendars],[0,1],"one calendar chooses both dates, without a system date field");assert.ok(empty.apply,"Apply is off until both dates are valid");
  assert.deepEqual(empty.order,["dr-field dr-from","dr-field dr-to","dr-btn","dr-btn","dr-pick","dr-quick","dr-note"],"the editor is one row of From, To, check and cross, then the calendar, Last 30 days and the supporting line");
  assert.deepEqual(empty.labs,["From","To"],"each field keeps its small label");
  assert.deepEqual(empty.actions,[["Apply","Apply",""],["Cancel","Cancel",""]],"both actions are icon buttons with a spoken name and a tooltip");
  /* Compact, locale-aware field text: the month name follows the language, and a range that crosses a year carries it. */
  const locale=await page.evaluate(()=>{const M=window.__DEEPAL_COMPANION_DATE_RANGE;return {en:M.short("2026-12-07","en",false),de:M.short("2026-12-07","de",true),ja:M.short("2026-12-07","ja",true),cross:M.short("2025-12-28","en",true)};});
  assert.ok(/\b7\b/.test(locale.en)&&locale.en.length<=6,"the field text is a short day and month "+JSON.stringify(locale));
  assert.ok(/2026/.test(locale.de)&&locale.ja.length>0&&/2025/.test(locale.cross),"the language and a cross-year range are followed "+JSON.stringify(locale));
  /* A range across New Year carries both years in the fields and shows them on the line; a same-year range keeps them out of the fields. */
  const years=await page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor');
    const read=()=>({from:e.querySelector('[data-from-txt]').textContent,to:e.querySelector('[data-to-txt]').textContent,line:e.querySelector('[data-year]').textContent,ready:!e.querySelector('[data-apply]').disabled});
    pickRange(e,'2025-12-28','2026-01-03');const cross=read();
    pickRange(e,'2026-01-05','2026-01-09');const same=read();
    pickRange(e,'2026-01-09','2026-01-05');const backwards=read();
    return {cross,same,backwards};});
  assert.ok(/2025/.test(years.cross.from)&&/2026/.test(years.cross.to)&&/2025/.test(years.cross.line)&&/2026/.test(years.cross.line)&&years.cross.ready,"a range across New Year carries the year in both fields "+JSON.stringify(years.cross));
  assert.ok(!/20\d\d/.test(years.same.from)&&years.same.line==="2026"&&years.same.ready,"a same-year range keeps the year on the line only "+JSON.stringify(years.same));
  assert.deepEqual(years.backwards,years.same,"an earlier day tapped second becomes the start "+JSON.stringify(years.backwards));
  /* The calendar itself: a third tap starts over, one day can be the whole range, the days between are marked, the future is closed. */
  const taps=await page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor'),read=()=>[e.querySelector('[data-from]').value,e.querySelector('[data-to]').value,!e.querySelector('[data-apply]').disabled,[...e.querySelectorAll('[data-in]')].map(n=>n.dataset.in).join(' ')];
    pickRange(e,'2026-01-05','2026-01-08');const range=read();pickRange(e,'2026-01-20');const third=read();pickRange(e,'2026-01-20');const one=read();
    const title=e.querySelector('[data-title]').textContent,lead=e.querySelector('[data-day="2026-01-01"]').style.gridColumnStart;
    e.querySelector('[data-title]').click();const months=e.querySelectorAll('[data-month]').length;e.querySelector('[data-month="0"]').click();
    const today=new Date().toISOString().slice(0,10),day=new Date(Date.now()-864e5).toISOString().slice(0,10);pickRange(e,day,today);
    return {range,third,one,title,lead,months,future:[...e.querySelectorAll('[data-day]')].filter(n=>n.dataset.day>today).every(n=>n.disabled),next:e.querySelector('[data-step="1"]').disabled};});
  assert.deepEqual(taps.range,['2026-01-05','2026-01-08',true,'start mid mid end'],"two taps make a range "+JSON.stringify(taps));
  assert.deepEqual(taps.third,['2026-01-20','',false,'one'],"a third tap starts a new range "+JSON.stringify(taps));
  assert.deepEqual(taps.one,['2026-01-20','2026-01-20',true,'one'],"the same day twice is a range of one day "+JSON.stringify(taps));
  assert.ok(/January 2026/.test(taps.title)&&taps.lead==='4'&&taps.months===12,"the month is named, starts on its own weekday and can be chosen "+JSON.stringify(taps));
  assert.ok(taps.future&&taps.next,"future days and months stay closed "+JSON.stringify(taps));
  /* The calendar floats inside the screen at every width, closes with a tap outside and opens again from either field. */
  const calendarBox=()=>page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor'),p=e.querySelector('.dr-pick'),b=p.getBoundingClientRect();return {open:p.matches(':popover-open'),l:b.left,t:b.top,r:innerWidth-b.right,b:innerHeight-b.bottom,editor:!!e,day:Math.min(...[...e.querySelectorAll('.dr-day')].map(n=>n.getBoundingClientRect().height)),from:e.querySelector('[data-from]').value};});
  for(const [width,height] of [[320,568],[390,844],[744,1133],[1280,800]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(150);
    await page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor');e.querySelector('.dr-pick').hidePopover();e.querySelector('[data-box="to"]').click();});
    const c=await calendarBox();
    assert.ok(c.open&&c.l>=7&&c.r>=7&&c.t>=7&&c.b>=7&&c.day>=44,"the calendar floats inside the screen at "+width+" px "+JSON.stringify(c));
  }
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('.dr-pick [data-reset]').click());
  assert.equal((await calendarBox()).from,"","Reset clears the dates and keeps the calendar open");
  await page.keyboard.press("Escape");
  const escaped=await calendarBox();assert.ok(!escaped.open&&escaped.editor,"Escape closes the calendar and keeps the editor "+JSON.stringify(escaped));
  await page.setViewportSize({width:420,height:900});await page.waitForTimeout(150);
  /* Geometry: the two fields and the two buttons never overlap, never leave the row and never scroll sideways; the
     supporting line carries the year. Checked at the widths the phone and the desktop use. */
  const geom=[];
  for(const width of [320,375,390,430,1280]){
    await page.setViewportSize({width,height:900});
    await page.waitForTimeout(150);
    geom.push(await page.evaluate(w=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor');
      const day=n=>new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),new Date().getUTCDate()-n)).toISOString().slice(0,10);
      pickRange(e,day(6),day(0));
      const r=e.getBoundingClientRect(),rect=n=>{const b=n.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,w:b.width,h:b.height};},
        parts={from:rect(e.querySelector('[data-box="from"]')),to:rect(e.querySelector('[data-box="to"]')),apply:rect(e.querySelector('[data-apply]')),cancel:rect(e.querySelector('[data-cancel]'))};
      const pairs=[["from","to"],["from","apply"],["from","cancel"],["to","apply"],["to","cancel"],["apply","cancel"]],overlap=pairs.filter(([a,b])=>{const x=parts[a],y=parts[b];return x.l<y.r-0.5&&y.l<x.r-0.5&&x.t<y.b-0.5&&y.t<x.b-0.5;}).map(p=>p.join('/'));
      const outside=Object.entries(parts).filter(([,x])=>x.l<r.left-0.5||x.r>r.right+0.5).map(([k])=>k);
      return {w,row:Math.round(r.width),scroll:e.scrollWidth,client:e.clientWidth,parts,overlap,outside,text:e.querySelector('[data-from-txt]').textContent,text2:e.querySelector('[data-to-txt]').textContent,year:e.querySelector('[data-year]').textContent,days:e.querySelector('[data-days]').textContent};},width));
    if(process.env.DR_SHOTS)await page.screenshot({path:path.resolve(__dirname,"../screenshots/date-range/04-editor-"+width+".png")});
  }
  await page.setViewportSize({width:420,height:900});
  await page.waitForTimeout(150);
  for(const g of geom){
    assert.ok(g.row>0&&g.scroll<=g.client+1,"no sideways scroll at "+g.w+" px "+JSON.stringify(g));
    assert.deepEqual(g.overlap,[],"no field or action overlaps another at "+g.w+" px "+JSON.stringify(g));
    assert.deepEqual(g.outside,[],"every control stays inside the row at "+g.w+" px "+JSON.stringify(g));
    for(const key of ["from","to","apply","cancel"])assert.ok(g.parts[key].h>=40&&g.parts[key].h<=44,"the "+key+" control keeps a 40-44 px touch height at "+g.w+" px "+JSON.stringify(g));
    assert.ok(g.text.length>=4&&g.text2.length>=4&&/\d{4}/.test(g.year)&&/7/.test(g.days),"the fields show compact dates, the line the year and the day count at "+g.w+" px "+JSON.stringify(g));
  }
  const applies=await page.evaluate(async days=>{const b=document.getElementById("tablet")._el.box,e=b.querySelector('.dr-editor');pickRange(e,days.from,days.to);const ready=!e.querySelector('[data-apply]').disabled,note=e.querySelector('[data-days]').textContent;window.__req=window.calls.length;e.querySelector('.dr-pick [data-done]').click();return {ready,note};},days);
  assert.ok(applies.ready,"a valid range enables Apply");assert.match(applies.note,/2/,"the day count is shown "+applies.note);
  await page.waitForFunction(days=>{const r=document.getElementById("tablet")._el.box.querySelector('.dr-row b');return r&&r.textContent.length>0;},days,{timeout:10000});
  const applied=await page.evaluate(days=>{const b=document.getElementById("tablet")._el.box;const win=window.calls.filter(c=>c.type==='history/history_during_period').map(c=>[c.start_time,c.end_time]).at(-1);return {row:b.querySelector('.dr-row b').textContent,pressed:b.querySelector('[data-period="custom"]').getAttribute('aria-pressed'),hasEditor:!!b.querySelector('.dr-editor'),win,saved:window.userData?.deepal_period?.byVehicle?.s05?.energy};},days);
  assert.ok(applied.row.length>0&&applied.pressed==="true"&&!applied.hasEditor,"Apply closes the editor and shows the compact row "+JSON.stringify(applied));
  assert.equal(applied.win[0],new Date(days.from+"T00:00:00Z").toISOString(),"the history request starts at the From day");assert.equal(applied.win[1],new Date(new Date(days.to+"T00:00:00Z").getTime()+864e5).toISOString(),"and ends at the day after To");
  assert.deepEqual(applied.saved,{mode:"custom",from:days.from,to:days.to},"the choice is saved per vehicle");
  if(process.env.DR_SHOTS)await page.screenshot({path:path.resolve(__dirname,"../screenshots/date-range/02-applied-row-420.png")});
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-dr-edit]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector('.dr-editor'),null,{timeout:5000});
  const restored=await page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor');return [e.querySelector('[data-from]').value,e.querySelector('[data-to]').value];});
  assert.deepEqual(restored,[days.from,days.to],"editing restores the applied dates");
  if(process.env.DR_SHOTS){await page.setViewportSize({width:1280,height:900});await page.waitForTimeout(400);await page.screenshot({path:path.resolve(__dirname,"../screenshots/date-range/03-editor-desktop-1280.png")});await page.setViewportSize({width:420,height:900});await page.waitForTimeout(400);}
  const before=await page.evaluate(()=>window.calls.filter(c=>c.type==='history/history_during_period').length);
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('.dr-editor [data-cancel]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector('.dr-row'),null,{timeout:5000});
  const kept=await page.evaluate(()=>({pressed:document.getElementById("tablet")._el.box.querySelector('[data-period="custom"]').getAttribute('aria-pressed'),calls:window.calls.filter(c=>c.type==='history/history_during_period').length}));
  assert.equal(kept.pressed,"true","Cancel keeps the applied range");assert.equal(kept.calls,before,"and requests nothing");
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-period="week"]').click());
  await page.waitForFunction(()=>!document.getElementById("tablet")._el.box.querySelector('.dr-row'),null,{timeout:10000});
  const preset=await page.evaluate(()=>{const b=document.getElementById("tablet")._el.box;return {pressed:b.querySelector('[data-period="week"]').getAttribute('aria-pressed'),custom:b.querySelector('[data-period="custom"]').getAttribute('aria-pressed'),saved:window.userData.deepal_period.byVehicle.s05.energy};});
  assert.ok(preset.pressed==="true"&&preset.custom==="false"&&preset.saved.mode==="week","a preset applies at once "+JSON.stringify(preset));
  /* A preset keeps the last custom dates beside its mode; Custom opens them again (never an empty calendar). */
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-period="custom"]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector('.dr-editor'),null,{timeout:5000});
  const energyBack=await page.evaluate(()=>{const e=document.getElementById("tablet")._el.box.querySelector('.dr-editor');return {from:e.querySelector('[data-from]').value,to:e.querySelector('[data-to]').value,saved:window.userData.deepal_period.byVehicle.s05.energy};});
  assert.deepEqual([energyBack.from,energyBack.to],[days.from,days.to],"Custom opens the last applied dates again "+JSON.stringify(energyBack));
  assert.deepEqual(energyBack.saved,{mode:"week",last:{from:days.from,to:days.to}},"the preset kept them "+JSON.stringify(energyBack.saved));
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('.dr-editor [data-cancel]').click());
  await page.waitForFunction(()=>!document.getElementById("tablet")._el.box.querySelector('.dr-editor'),null,{timeout:5000});
  // The charging-costs editor: the opener toggles it, and Close is an icon button.
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-en-mode="costs"]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector('.cct-acts [data-cc="profiles"]')&&!document.getElementById("tablet")._el.box.querySelector(".is-period-loading"),null,{timeout:15000});
  const ed=()=>page.evaluate(()=>{const b=document.getElementById("tablet")._el.box,e=b.querySelector(".cc-editor"),x=b.querySelector('[data-cc="close"]');return {open:!!e&&e.getBoundingClientRect().height>0,closeText:x?x.textContent.trim():null,label:x?x.getAttribute("aria-label"):null};});
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('.cct-acts [data-cc="profiles"]').click());
  await page.waitForFunction(()=>!!document.getElementById("tablet")._el.box.querySelector('[data-cc="close"]'),null,{timeout:5000});
  let e=await ed();assert.ok(e.open,"the editor opens "+JSON.stringify(e));assert.equal(e.closeText,"","Close has no text, only an icon");assert.equal(e.label,"Close");
  const marks=await page.evaluate(()=>{const b=document.getElementById("tablet")._el.box,boxes=[...b.querySelectorAll('.cc-profile [name=default]')];boxes[0].click();boxes[1].click();return {n:boxes.length,flags:boxes.map(x=>x.checked)};});
  assert.ok(marks.n>=2&&marks.flags.filter(Boolean).length===1&&marks.flags[1]===true,"only one profile can be suggested "+JSON.stringify(marks));
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('.cct-acts [data-cc="profiles"]').click());
  await page.waitForFunction(()=>!document.getElementById("tablet")._el.box.querySelector('[data-cc="close"]'),null,{timeout:5000});
  e=await ed();assert.ok(!e.open,"the same opener closes it again "+JSON.stringify(e));
  // The refresh button's ring keeps flowing when the card renders again while it waits.
  const start=await page.evaluate(()=>{document.querySelector("#cards").style.display="grid";const c=document.getElementById("mobile"),now=new Date().toISOString();window.testHass.states["button.s05_refresh_vehicle_data"]={state:"unknown",attributes:{},last_changed:now,last_updated:now};c.hass={...window.testHass};c._enSheet=false;c._pending.refresh=true;c._force();window.__ring=c._el.rfs.querySelector(".ring");const rect=window.__ring?.querySelector("rect"),a=rect?.getAnimations()[0];window.__t0=a?.currentTime;return {ring:!!window.__ring,anim:!!a,hidden:c._el.rfs.hidden,w:c._el.rfs.getBoundingClientRect().width,name:rect&&getComputedStyle(rect).animationName};});
  assert.ok(start.ring&&start.anim,"the refresh ring runs while waiting "+JSON.stringify(start));
  await page.waitForTimeout(400);
  const ring=await page.evaluate(()=>{const c=document.getElementById("mobile");c._force();const r=c._el.rfs.querySelector(".ring"),a=r.querySelector("rect").getAnimations()[0];const out={same:r===window.__ring,advanced:a.currentTime>window.__t0};c._pending.refresh=false;c._force();out.gone=!c._el.rfs.querySelector(".ring");return out;});
  assert.ok(ring.same&&ring.advanced&&ring.gone,"the refresh ring is kept between renders "+JSON.stringify(ring));
  // Windows glide: a new opening value is approached at a steady speed; a value the other way waits for the move in progress.
  const win=await page.evaluate(async()=>{const c=document.getElementById("mobile"),h=window.testHass,id="sensor.s05_front_left_window_opening",set=v=>{const now=new Date().toISOString();h.states[id]={state:String(v),attributes:{},last_changed:now,last_updated:now};c.hass={...h};},wait=ms=>new Promise(r=>setTimeout(r,ms)),out={};
   set(0);c._winPct("front","left");set(0);out.start=c._winPct("front","left");
   set(100);out.jump=c._winPct("front","left");await wait(500);out.mid=c._winPct("front","left");
   set(20);out.reversal=c._winPct("front","left");await wait(300);out.stillGoingUp=c._winPct("front","left")>out.mid;
   await wait(3600);out.end=c._winPct("front","left");out.raw=c._winRaw("front","left");
   set(60);await wait(300);set(100);out.queue=c._winS.front_left.q.slice();await wait(100);
   return out;});
  const flicker=await page.evaluate(async()=>{const c=document.getElementById("mobile"),h=window.testHass,id="sensor.s05_front_right_window_opening",bin="binary_sensor.s05_front_right_window_open",put=(i,v)=>{const now=new Date().toISOString();h.states[i]={state:String(v),attributes:{},last_changed:now,last_updated:now};};
   put(id,55);put(bin,"on");c.hass={...h};const before=c._winRaw("front","right");put(id,"unknown");c.hass={...h};const during=c._winRaw("front","right");put(id,0);put(bin,"off");c.hass={...h};return {before,during,after:c._winRaw("front","right")};});
  assert.deepEqual(flicker,{before:55,during:55,after:0},"an unknown reading between two readings does not jump the window");
  assert.equal(win.start,0);assert.equal(win.jump,0,"the glass does not jump "+JSON.stringify(win));assert.ok(win.mid>10&&win.mid<60,"after half a second it is part way "+JSON.stringify(win));
  assert.ok(win.stillGoingUp,"a reversal waits for the first move");assert.equal(win.end,20,"then it goes to the new value "+JSON.stringify(win));assert.deepEqual(win.queue,[100],"values in the same direction are merged "+JSON.stringify(win));
  // A clipped layer (the red open-window band) keeps its last clip while it fades out, so the whole red window never shows.
  const fade=await page.evaluate(()=>{const c=document.getElementById("mobile"),im=document.createElement("img");let on=true;const lay=["window_front_left_alert","common",()=>on,null,()=>on?"polygon(0% 0%,10% 0%,10% 5%,0% 5%)":"polygon(0% 0%,100% 0%,100% 100%,0% 100%)"];
   c._layerOn(im,lay);const shown=im.style.clipPath;on=false;c._layerOn(im,lay);const fading=im.style.clipPath;on=true;c._layerOn(im,lay);return {shown,fading,back:im.style.clipPath};});
  assert.ok(fade.shown&&fade.fading===fade.shown&&fade.back===fade.shown,"a layer that switches off keeps its clip "+JSON.stringify(fade));
  /* ── Costs tab: the shared custom range, its own saved workspace, the return from Charging profiles and the free-only card ── */
  await page.evaluate(ev=>{
    const c=document.getElementById("mobile");window.pageMocks=window.pageMocks||{};
    window.pageMocks.refuel_list=()=>({available:false,rows:[],summary:null}); /* an electric car: electricity alone */
    window.pageMocks.expenses_get=()=>ev; /* the backend's answer for one charge of 2.50 (tests/fixtures/cost_timeline_contract.json) */
    const start=window.sessionStart??=Date.now()-4*36e5;
    window.costs.sessions[String(Math.round(start/1000))]={start,capacity:18.4,profile:{id:"home",name:"Home",price:.22,free:false,source:"battery",efficiency:90},energy:10,total:2.5};
    (window.userData.deepal_period.byVehicle.s05??={}).energy={mode:"month"};c._closeSheet?.();c._enSheet=true;c._compOpenCosts=true;c._force();
  },require("./fixtures/cost_timeline_contract.json").ev.expenses);
  const cp=()=>"document.querySelector('#mobile').shadowRoot.querySelector('.enpanel')";
  await page.waitForFunction(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return !!p&&!!p.querySelector(".en-nav")&&!!p.querySelector(".cct-top")&&!p.querySelector(".is-period-loading");},null,{timeout:20000});
  const costMonth=await page.evaluate(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return {mode:p.querySelector('[data-period="month"]')?.getAttribute("aria-pressed"),custom:p.querySelector('[data-period="custom"]')?.getAttribute("aria-pressed"),label:p.querySelector(".en-nav .en-wk b")?.textContent||"",arrows:p.querySelectorAll(".en-nav [data-wk]").length,total:p.querySelector(".cct-sum b")?.textContent};});
  assert.equal(costMonth.mode,"true","the Costs tab starts on the month");assert.equal(costMonth.custom,"false");
  assert.ok(costMonth.arrows===2&&costMonth.label.length>0,"month navigation stays "+JSON.stringify(costMonth));
  assert.equal(costMonth.total,"€2.50","the month total is the backend price of the archived charge "+costMonth.total);
  const costDays={from:(()=>{const d=new Date();return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-3)).toISOString().slice(0,10);})(),to:(()=>{const d=new Date();return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())).toISOString().slice(0,10);})()};
  await page.evaluate(()=>document.querySelector("#mobile").shadowRoot.querySelector('.enpanel [data-period="custom"]').click());
  await page.waitForFunction(()=>!!document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor"),null,{timeout:10000});
  const costEditor=await page.evaluate(()=>{const e=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor");return {calendars:e.querySelectorAll(".dr-days").length,apply:e.querySelector("[data-apply]").disabled,order:[...e.children].map(n=>n.className||n.tagName)};});
  assert.equal(costEditor.calendars,1,"the same calendar opens in the Costs tab");assert.ok(costEditor.apply,"Apply waits for both dates");
  assert.deepEqual(costEditor.order,["dr-field dr-from","dr-field dr-to","dr-btn","dr-btn","dr-pick","dr-quick","dr-note"],"the shared editor markup is reused");
  const costApplied=await page.evaluate(async days=>{
    const e=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor");
    pickRange(e,days.from,days.to);const ready=!e.querySelector("[data-apply]").disabled;e.querySelector("[data-apply]").click();return ready;
  },costDays);
  assert.ok(costApplied,"a valid range enables Apply");
  await page.waitForFunction(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return !!p.querySelector(".dr-row")&&!p.querySelector(".dr-editor")&&!p.querySelector(".is-period-loading");},null,{timeout:20000});
  const costRange=await page.evaluate(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");const fuel=window.calls.filter(c=>c.type==="deepal_companion/request"&&c.op==="refuel_list").at(-1);return {custom:p.querySelector('[data-period="custom"]').getAttribute("aria-pressed"),month:p.querySelector('[data-period="month"]').getAttribute("aria-pressed"),row:p.querySelector(".dr-row b")?.textContent||"",days:p.querySelector(".en-custom-note")?.textContent||"",total:p.querySelector(".cct-sum b")?.textContent,saved:window.userData?.deepal_period?.byVehicle?.s05?.energy,sessionsWindow:fuel&&[fuel.data.start_time,fuel.data.end_time]};});
  assert.equal(costRange.custom,"true","Custom is the applied choice");assert.equal(costRange.month,"false");
  assert.ok(costRange.row.length>0&&/4/.test(costRange.days),"the applied range and its day count are shown "+JSON.stringify(costRange));
  assert.equal(costRange.total,"€2.50","the range total is the backend price of its charges");
  assert.deepEqual(costRange.saved,{mode:"custom",from:costDays.from,to:costDays.to},"the choice is saved once, for History and Costs together");
  assert.equal(costRange.sessionsWindow[0],Date.parse(costRange.saved.from+"T00:00:00Z")/1000,"the refuellings are read from the first day of the range");
  assert.ok(costRange.sessionsWindow[1]>costRange.sessionsWindow[0],"and end after it, never before");
  await page.evaluate(()=>document.querySelector("#mobile").shadowRoot.querySelector(".enpanel [data-dr-edit]").click());
  await page.waitForFunction(()=>!!document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor"),null,{timeout:10000});
  const costKept=await page.evaluate(()=>{const e=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor");return [e.querySelector("[data-from]").value,e.querySelector("[data-to]").value];});
  assert.deepEqual(costKept,[costDays.from,costDays.to],"editing restores the applied dates");
  await page.evaluate(()=>document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor [data-cancel]").click());
  await page.waitForFunction(()=>!!document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-row"),null,{timeout:10000});
  const costCancel=await page.evaluate(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return {custom:p.querySelector('[data-period="custom"]').getAttribute("aria-pressed"),saved:window.userData.deepal_period.byVehicle.s05.energy};});
  assert.equal(costCancel.custom,"true","Cancel keeps the applied range");assert.equal(costCancel.saved.mode,"custom","and saves nothing");
  /* Charging profiles opens in place: same tab, same period; History then shows the same range */
  const costBack=await page.evaluate(async()=>{
    const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel"),box=()=>p.querySelector(".en-body");box().scrollTop=240;await new Promise(r=>setTimeout(r,80));const scroll=box().scrollTop;
    p.querySelector('.cct-acts [data-cc="profiles"]').click();
    const wait=async(test,ms=20000)=>{const t=Date.now();while(Date.now()-t<ms&&!test())await new Promise(r=>setTimeout(r,100));return test();};
    const open=await wait(()=>!!p.querySelector(".cc-editor form")),tab=[...p.querySelectorAll(".en-cost-tabs button")].map(n=>n.getAttribute("aria-pressed"));
    p.querySelector('.cc-editor [data-cc="close"]')?.click();
    const back=await wait(()=>!!p.querySelector(".en-nav")&&!p.querySelector(".cc-editor form"));
    return {scroll,open,tab,back,custom:p.querySelector('[data-period="custom"]')?.getAttribute("aria-pressed"),row:!!p.querySelector(".dr-row"),scrollAfter:box().scrollTop};
  });
  assert.ok(costBack.open&&costBack.tab[2]==="true"&&costBack.tab[1]==="false","the profiles editor opens on the Costs tab "+JSON.stringify(costBack));
  assert.ok(costBack.back&&costBack.custom==="true"&&costBack.row,"closing it keeps the same range");
  for(const mode of ["energy","costs"]){await page.evaluate(m=>document.querySelector("#mobile").shadowRoot.querySelector('.enpanel [data-en-mode="'+m+'"]').click(),mode);
    await page.waitForFunction(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return !!p.querySelector(".dr-row")&&!p.querySelector(".is-period-loading");},null,{timeout:20000});}
  /* a preset returns to the month and keeps everything else working */
  await page.evaluate(()=>document.querySelector("#mobile").shadowRoot.querySelector('.enpanel [data-period="month"]').click());
  await page.waitForFunction(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return !!p.querySelector(".en-nav [data-wk]")&&!p.querySelector(".dr-row")&&!p.querySelector(".is-period-loading");},null,{timeout:20000});
  const costPreset=await page.evaluate(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return {mode:p.querySelector('[data-period="month"]').getAttribute("aria-pressed"),saved:window.userData.deepal_period.byVehicle.s05.energy,total:p.querySelector(".cct-sum b")?.textContent};});
  assert.ok(costPreset.mode==="true"&&costPreset.saved.mode==="month","Monthly applies at once and is saved "+JSON.stringify(costPreset));
  assert.equal(costPreset.total,"€2.50","the month total is unchanged after returning");
  /* the Costs workspace keeps its own last dates across a preset and gives them back to Custom */
  assert.ok(costPreset.saved.last&&costPreset.saved.last.from===costDays.from&&costPreset.saved.last.to===costDays.to,"Monthly keeps the last custom dates "+JSON.stringify(costPreset.saved));
  await page.evaluate(()=>document.querySelector("#mobile").shadowRoot.querySelector('.enpanel [data-period="custom"]').click());
  await page.waitForFunction(()=>!!document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor"),null,{timeout:10000});
  const costBackDates=await page.evaluate(()=>{const e=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor");return [e.querySelector("[data-from]").value,e.querySelector("[data-to]").value];});
  assert.deepEqual(costBackDates,[costDays.from,costDays.to],"Custom in the Costs tab opens the last dates again "+JSON.stringify(costBackDates));
  await page.evaluate(()=>document.querySelector("#mobile").shadowRoot.querySelector(".enpanel .dr-editor [data-cancel]").click());
  await page.waitForFunction(()=>{const p=document.querySelector("#mobile").shadowRoot.querySelector(".enpanel");return !p.querySelector(".dr-editor")&&!!p.querySelector(".en-nav [data-wk]");},null,{timeout:10000});
  /* free-only: one compact summary instead of an empty chart; a paid, unpaid or fuel amount keeps the chart */
  const COSTS=require("./fixtures/cost_timeline_contract.json"); /* real backend answers: tests/test_ui_contracts.py */
  const costStates=await page.evaluate(cases=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:"en"},config:{time_zone:"UTC"}});
    const money=v=>new Intl.NumberFormat("en",{style:"currency",currency:"EUR"}).format(v),ctx={fmt:F,lang:"en",currency:"EUR"};
    const read=name=>{const c=cases[name],h=document.createElement("div");h.innerHTML=EN.costTimelineTop(c.charges,{month:c.start,next:c.end,fuel:c.fuel,expenses:c.expenses,fm:{money},money},ctx);return {chart:!!h.querySelector("svg"),free:!!h.querySelector(".cct-free"),total:h.querySelector(".cct-sum b")?.textContent,cells:[...h.querySelectorAll(".cct-free-list dd")].map(n=>n.textContent),heads:[...h.querySelectorAll(".cct-free-list dt")].map(n=>n.textContent),note:!!h.querySelector(".cct-free-note")};};
    return {free:read("free"),paid:read("ev"),unpriced:read("free_and_unpriced"),fuelChart:read("free_and_fuel").chart,foreignFree:read("free_and_foreign_fuel").free,foreignTotal:read("free_and_foreign_fuel").total};
  },COSTS);
  assert.ok(costStates.free.free&&!costStates.free.chart&&costStates.free.note,"all free: no empty chart, one compact summary");
  assert.deepEqual(costStates.free.heads,["Charging sessions","Energy","Total cost"],"the summary names its three numbers");
  assert.deepEqual(costStates.free.cells,["2","20.0 kWh","€0.00"],"session count, energy and the confirmed cost "+costStates.free.cells);
  assert.ok(costStates.paid.chart&&!costStates.paid.free,"a paid charge keeps the chart");
  assert.ok(costStates.unpriced.chart&&!costStates.unpriced.free,"an unpriced charge keeps the chart (it is not free)");
  assert.ok(costStates.fuelChart,"a paid refuelling keeps the chart: free charging alone is not the whole story");
  assert.ok(!costStates.foreignFree&&costStates.foreignTotal==="—","a refuelling in another currency is unknown money, never free "+JSON.stringify([costStates.foreignFree,costStates.foreignTotal]));
  /* adaptive aggregation: the column length follows the window, and the totals never change with it */
  const costAgg=await page.evaluate(cases=>{
    const EN=window.__DEEPAL_COMPANION_ENERGY,F=window.__DEEPAL_COMPANION_UI.format({locale:{language:"en"},config:{time_zone:"UTC"}});
    const money=v=>new Intl.NumberFormat("en",{style:"currency",currency:"EUR"}).format(v),ctx={fmt:F,lang:"en",currency:"EUR"};
    const months=(a,b)=>{let c=0;const d=new Date(a);d.setUTCDate(1);const e=new Date(b);e.setUTCDate(1);while(d<e){c++;d.setUTCMonth(d.getUTCMonth()+1);}return c;};
    return [30,90,180,366].map(n=>{
      const c=cases["days_"+n],tl={start:c.start,end:c.end,fuel:null,expenses:c.expenses,fm:{money},money,mode:"custom",range:{from:"2026-01-01",to:"2026-12-01",days:n}},h=document.createElement("div");h.innerHTML=EN.costTimelineTop(c.charges,tl,ctx);
      const unit=EN.costUnit(c.start,c.end);
      return {n,unit,expectedBars:unit==="month"?months(c.start,c.end):Math.ceil(n/7),bars:h.querySelectorAll("[data-cct-week]").length,label:h.querySelector("svg")?.getAttribute("aria-label"),total:h.querySelector(".cct-sum b").textContent,expectedTotal:money(Math.floor(n/7))};
    });
  },COSTS);
  assert.deepEqual(costAgg.map(x=>x.unit),["week","week","month","month"],"30 and 90 days in weeks, 180 and 366 in months "+JSON.stringify(costAgg.map(x=>x.unit)));
  for(const x of costAgg){assert.equal(x.bars,x.expectedBars,x.n+" days: "+x.expectedBars+" columns, got "+x.bars);assert.equal(x.total,x.expectedTotal,x.n+" days: every confirmed amount, once");assert.ok(x.bars<=62,"bounded point count "+x.bars);}
  assert.deepEqual(costAgg.map(x=>x.label),["Cost per week","Cost per week","Cost per month","Cost per month"],"the chart names its column length");
  /* Round 4 F1/F3/F5: card Energy popup cleanup, no horizontal overflow, tooltip containment. */
  await page.evaluate(()=>{
    const add=Document.prototype.addEventListener,remove=Document.prototype.removeEventListener;
    window.__r4vis=new Set();
    Document.prototype.addEventListener=function(type,fn,opts){if(type==='visibilitychange')window.__r4vis.add(fn);return add.call(this,type,fn,opts);};
    Document.prototype.removeEventListener=function(type,fn,opts){if(type==='visibilitychange')window.__r4vis.delete(fn);return remove.call(this,type,fn,opts);};
    window.__r4ros=[];
    const RO=window.ResizeObserver;
    window.ResizeObserver=new Proxy(RO,{construct(target,args){const o=new target(...args),dis=o.disconnect.bind(o),obs=o.observe.bind(o);o.__disconnected=false;o.__targets=new Set();o.disconnect=function(){o.__disconnected=true;return dis();};o.observe=function(t,...rest){o.__targets.add(t);return obs(t,...rest);};window.__r4ros.push(o);return o;}});
    window.__r4baseCallWS=window.testHass.callWS;
    window.testHass.callWS=async m=>{if(window.__r4slowHistory&&m.type==='history/history_during_period')await new Promise(r=>setTimeout(r,450));return window.__r4baseCallWS(m);};
    window.recorderOnly=true;
  });
  const openEnergy=async()=>{
    await page.evaluate(()=>{const c=document.getElementById('tablet');c._closeSheet?.();c._enSheet=true;c._force();});
    await page.waitForFunction(()=>!!document.getElementById('tablet')?._enEl?.querySelector('[data-en-mode=energy]'));
    await page.evaluate(()=>document.getElementById('tablet')._enEl.querySelector('[data-en-mode=energy]').click());
    await page.waitForFunction(()=>{const c=document.getElementById('tablet'),p=c?._enEl;return !!p&&!!p.querySelector('svg.en-ch')&&!p.querySelector('.is-period-loading');},null,{timeout:20000});
    await page.evaluate(()=>{const d=document.getElementById('tablet')._enEl.querySelector('[data-en-sec=chart]');if(!d.open)d.querySelector('summary').click();});
    await page.waitForTimeout(120);
  };
  /* F1: repeated open/close cycles release the timer, visibility listener and ResizeObserver; cleanup is idempotent. */
  const cycles=[];
  for(let cycle=0;cycle<3;cycle++){
    const before=await page.evaluate(()=>{const c=document.getElementById('tablet');c._closeSheet?.();window.__r4before=new Set(window.activeIntervals);return {vis:window.__r4vis.size,intervals:[...window.activeIntervals]};});
    await openEnergy();
    const opened=await page.evaluate(()=>{
      const c=document.getElementById('tablet'),p=c._enEl,orig=p.energyCleanup;
      const panelRos=window.__r4ros.filter(o=>o.__targets.has(p));
      window.__r4cleanup={calls:0,p};
      p.energyCleanup=function(){window.__r4cleanup.calls++;return orig();};
      return {same:!!p&&!!p.querySelector('svg.en-ch'),panelConnected:p.isConnected,vis:window.__r4vis.size,panelRos:panelRos.map(o=>({dis:o.__disconnected})),activePanelRos:window.__r4ros.filter(o=>!o.__disconnected&&[...o.__targets].some(t=>t.classList?.contains('enpanel'))).length,newIntervals:[...window.activeIntervals].filter(id=>!window.__r4before.has(id))};
    });
    assert.ok(opened.same&&opened.panelConnected,'F1: the Energy popup opens with its chart');
    assert.equal(opened.vis,before.vis+1,'F1: opening adds exactly one visibility listener');
    assert.equal(opened.activePanelRos,1,'F1: only the open Energy panel has an active ResizeObserver');
    assert.deepEqual(opened.panelRos,[{dis:false}],'F1: the ResizeObserver observes this panel');
    assert.equal(opened.newIntervals.length,1,'F1: opening adds the one periodic refresh timer');
    const closed=await page.evaluate(()=>{
      const c=document.getElementById('tablet'),p=window.__r4cleanup.p;
      c._closeSheet();
      const calls=window.__r4cleanup.calls,enElNull=c._enEl===null;
      const activePanelRos=()=>window.__r4ros.filter(o=>!o.__disconnected&&[...o.__targets].some(t=>t.classList?.contains('enpanel'))).length;
      const first={vis:window.__r4vis.size,intervals:[...window.activeIntervals],activePanelRos:activePanelRos()};
      let threw=false;try{p.energyCleanup();p.energyCleanup();}catch(_){threw=true;}
      return {calls,enElNull,first,after:{vis:window.__r4vis.size,intervals:[...window.activeIntervals],activePanelRos:activePanelRos()},panelDisconnected:window.__r4ros.filter(o=>o.__targets.has(p)).every(o=>o.__disconnected),threw};
    });
    assert.equal(closed.calls,1,'F1: close invokes the panel cleanup once');
    assert.equal(closed.enElNull,true,'F1: the card forgets the closed panel');
    assert.equal(closed.first.vis,before.vis,'F1: close removes the visibility listener');
    assert.ok(opened.newIntervals.every(id=>!closed.first.intervals.includes(id)),'F1: close clears the periodic refresh timer');
    assert.equal(closed.first.activePanelRos,0,'F1: close leaves no active ResizeObserver for the Energy panel');
    assert.equal(closed.panelDisconnected,true,'F1: the panel ResizeObserver is disconnected');
    assert.equal(closed.threw,false,'F1: repeated cleanup is safe');
    assert.deepEqual(closed.after,closed.first,'F1: cleanup is idempotent');
    cycles.push({opened,closed});
  }
  /* F1: an async refresh that completes after dismissal does not update the closed panel. */
  await openEnergy();
  await page.evaluate(()=>{const p=document.getElementById('tablet')._enEl;p.querySelector('[data-period="month"][aria-pressed="false"],[data-period="week"][aria-pressed="false"]').click();window.__r4slowHistory=true;});
  await page.waitForFunction(()=>!!document.getElementById('tablet')._enEl?.querySelector('.is-period-loading'),null,{timeout:5000});
  await page.evaluate(()=>{const c=document.getElementById('tablet'),p=c._enEl;c._closeSheet();window.__r4oldPanel=p;window.__r4closedHtml=p.innerHTML;});
  await page.waitForTimeout(700);
  const asyncClosed=await page.evaluate(()=>{const p=window.__r4oldPanel;return {same:p.innerHTML===window.__r4closedHtml,chart:!!p.querySelector('svg.en-ch'),connected:p.isConnected};});
  assert.deepEqual(asyncClosed,{same:true,chart:true,connected:true},'F1: a late history answer leaves the dismissed panel untouched');
  await page.evaluate(()=>{window.__r4slowHistory=false;});
  /* F1: closing a nested charging-curve editor does not clean up the Energy panel under it. */
  await openEnergy();
  await page.evaluate(()=>{
    const p=document.getElementById('tablet')._enEl,orig=p.energyCleanup;
    window.__r4nested={calls:0};p.energyCleanup=function(){window.__r4nested.calls++;return orig();};
    const det=p.querySelector('details[data-en-sec="sessions"]');if(det&&!det.open)det.querySelector('summary')?.click();
  });
  await page.waitForFunction(()=>!!document.getElementById('tablet')._enEl?.querySelector('[data-cc="curve"]'),null,{timeout:10000});
  await page.evaluate(()=>document.getElementById('tablet')._enEl.querySelector('[data-cc="curve"]').click());
  await page.waitForFunction(()=>!!document.getElementById('tablet').shadowRoot.querySelector('.archived-curve-dialog'),null,{timeout:15000});
  await page.evaluate(()=>{const d=document.getElementById('tablet').shadowRoot.querySelector('.archived-curve-dialog');d.querySelector('header button')?.click();});
  await page.waitForFunction(()=>!document.getElementById('tablet').shadowRoot.querySelector('.archived-curve-dialog'),null,{timeout:10000});
  assert.equal(await page.evaluate(()=>window.__r4nested.calls),0,'F1: dismissing the nested curve dialog leaves the Energy panel alive');
  assert.equal(await page.evaluate(()=>!!document.getElementById('tablet')._enEl),true,'F1: the underlying Energy panel is still present');
  await page.evaluate(()=>document.getElementById('tablet')._closeSheet());
  await page.waitForTimeout(80);
  assert.equal(await page.evaluate(()=>window.__r4nested.calls),1,'F1: closing the card popup then cleans up the panel');
  /* F3: the card Energy/Costs body stays inside the panel at 320, 390 and desktop widths. */
  const f3=[];
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:844});
    await openEnergy();
    const measure=()=>page.evaluate(()=>{
      const c=document.getElementById('tablet'),p=c._enEl,body=p.querySelector('.en-body'),tabs=p.querySelector('.en-cost-tabs');if(!body||!tabs)return null;
      const pr=p.getBoundingClientRect(),br=body.getBoundingClientRect(),tr=tabs.getBoundingClientRect(),bc=getComputedStyle(body),box=c.shadowRoot.querySelector('.box');
      return {w:innerWidth,bodyOverflow:body.scrollWidth-body.clientWidth,panelOverflow:p.scrollWidth-p.clientWidth,boxOverflow:box?box.scrollWidth-box.clientWidth:0,docOverflow:document.documentElement.scrollWidth-innerWidth,inside:br.left>=pr.left-0.5&&br.right<=pr.right+0.5,leftInset:Math.round(br.left-pr.left),rightInset:Math.round(pr.right-br.right),tabsAligned:Math.abs(tr.left-br.left)<=1&&Math.abs(tr.right-br.right)<=1,marginLeft:bc.marginLeft,marginRight:bc.marginRight,paddingLeft:bc.paddingLeft,paddingRight:bc.paddingRight};
    });
    const energy=await measure();
    assert.ok(energy&&energy.bodyOverflow<=0&&energy.panelOverflow<=0&&energy.boxOverflow<=0&&energy.docOverflow<=1,'F3 energy no horizontal overflow at '+width+'px: '+JSON.stringify(energy));
    assert.ok(energy.inside&&energy.leftInset>=0&&energy.rightInset>=0&&energy.leftInset<=2&&energy.rightInset<=2,'F3 energy body stays inside the panel at '+width+'px: '+JSON.stringify(energy));
    assert.ok(energy.tabsAligned,'F3 energy body aligns with the tabs at '+width+'px: '+JSON.stringify(energy));
    assert.deepEqual([energy.marginLeft,energy.marginRight,energy.paddingLeft,energy.paddingRight],['0px','0px','0px','0px'],'F3 body has no negative margin at '+width+'px');
    await page.evaluate(()=>document.getElementById('tablet')._enEl.querySelector('[data-en-mode="costs"]').click());
    await page.waitForFunction(()=>{const p=document.getElementById('tablet')._enEl;return !!p?.querySelector('.en-nav')&&!p.querySelector('.is-period-loading');},null,{timeout:20000});
    await page.waitForTimeout(100);
    const costs=await measure();
    assert.ok(costs&&costs.bodyOverflow<=0&&costs.panelOverflow<=0&&costs.boxOverflow<=0&&costs.docOverflow<=1,'F3 costs no horizontal overflow at '+width+'px: '+JSON.stringify(costs));
    assert.ok(costs.inside&&costs.leftInset>=0&&costs.rightInset>=0&&costs.leftInset<=2&&costs.rightInset<=2,'F3 costs body stays inside the panel at '+width+'px: '+JSON.stringify(costs));
    assert.ok(costs.tabsAligned,'F3 costs body aligns with the tabs at '+width+'px: '+JSON.stringify(costs));
    f3.push({width,energy,costs});
  }
  /* F5: the history tooltip wraps long localized text inside the chart and viewport at 320 and 390. */
  const f5=[];
  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    if(!await page.evaluate(()=>!!document.getElementById('tablet')._enEl?.querySelector('svg.en-ch'))){
      await page.evaluate(()=>{const p=document.getElementById('tablet')._enEl;p.querySelector('[data-en-mode="energy"]').click();});
      await page.waitForFunction(()=>{const p=document.getElementById('tablet')._enEl;return !!p?.querySelector('svg.en-ch')&&!p.querySelector('.is-period-loading');},null,{timeout:20000});
    }
    await page.evaluate(()=>{const p=document.getElementById('tablet')._enEl,svg=p.querySelector('svg.en-ch');svg.focus();svg.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));});
    await page.waitForTimeout(60);
    const tip=await page.evaluate(()=>{
      const p=document.getElementById('tablet')._enEl,cw=p.querySelector('.en-cw'),t=p.querySelector('.en-tip'),cs=getComputedStyle(t),cr=cw.getBoundingClientRect(),tr=t.getBoundingClientRect();
      const actual={hidden:t.hidden,text:t.textContent.trim(),left:tr.left,right:tr.right,inside:tr.left>=cr.left-1&&tr.right<=cr.right+1,viewport:tr.left>=-1&&tr.right<=innerWidth+1,overflow:t.scrollWidth-t.clientWidth,whiteSpace:cs.whiteSpace,overflowWrap:cs.overflowWrap,maxWidth:cs.maxWidth,lineHeight:parseFloat(cs.lineHeight)};
      const html=t.innerHTML;
      t.innerHTML='<b>Mittwoch, 16. Dezember 2026 · Sehr lange lokalisierte Beschriftung</b><i></i>Batterieladestand 100 %<br>Kraftstoffstand 100 % · Zusätzlicher langer Statuswert für die Prüfung';
      const lr=t.getBoundingClientRect(),lc=getComputedStyle(t);
      const long={left:lr.left,right:lr.right,inside:lr.left>=cr.left-1&&lr.right<=cr.right+1,viewport:lr.left>=-1&&lr.right<=innerWidth+1,overflow:t.scrollWidth-t.clientWidth,height:lr.height,lineHeight:parseFloat(lc.lineHeight),wrapped:lr.height>parseFloat(lc.lineHeight)*1.5};
      t.innerHTML=html;
      return {actual,long};
    });
    assert.ok(!tip.actual.hidden&&/Battery/.test(tip.actual.text)&&/%/.test(tip.actual.text),'F5 tooltip shows values and units at '+width+'px: '+JSON.stringify(tip.actual));
    assert.ok(tip.actual.inside&&tip.actual.viewport&&tip.actual.overflow<=0,'F5 tooltip stays inside the chart and viewport at '+width+'px: '+JSON.stringify(tip.actual));
    assert.equal(tip.actual.whiteSpace,'normal','F5 tooltip allows wrapping at '+width+'px');
    assert.equal(tip.actual.overflowWrap,'anywhere','F5 long tokens wrap inside the tooltip at '+width+'px');
    assert.notEqual(tip.actual.maxWidth,'none','F5 tooltip has a maximum width at '+width+'px');
    assert.ok(tip.long.inside&&tip.long.viewport&&tip.long.overflow<=0&&tip.long.wrapped,'F5 long localized tooltip wraps without clipping at '+width+'px: '+JSON.stringify(tip.long));
    f5.push({width,tip});
  }
  /* F-03: recorder and archive copies of one reading are merged once (the bridge's companionMergeHistory, real bundle) */
  const merge=await page.evaluate(()=>{
    const H=window.__DEEPAL_COMPANION_HISTORY,EN=window.__DEEPAL_COMPANION_ENERGY,stamp=r=>r.lu;
    const R=(t,s)=>({lu:t,s,src:"recorder"}),A=(t,s)=>({lu:t,s,src:"archive"});
    const run=(rec,arc)=>H.merge(rec,arc,stamp).map(r=>[r.lu,r.s,r.src]);
    const t=1797573000;
    const out={tol:H.MATCH_S};
    out.us92=run([R(t,"87")],[A(t+92e-6,"87")]);
    out.us400=run([R(t,"87")],[A(t+400e-6,"87")]);
    out.triple=run([R(t,"8.7")],[A(t,"8.7"),A(t+160e-6,"8.7")]);                     /* curve import copy + live copy */
    out.sameSource=run([R(t,"0.0"),R(t+600,"0.0")],[A(t+1e-4,"0.0"),A(t+300,"0.0")]);  /* recorder rows kept; archive heartbeat kept */
    out.fastChanges=run([R(t,"0.0"),R(t+.053,"6.2"),R(t+.298,"0.0")],[A(t+1e-4,"0.0"),A(t+.0531,"6.2"),A(t+.2981,"0.0")]);
    out.sameTimeOtherValue=run([R(t,"87")],[A(t,"88")]);
    out.archiveOnly=run([],[A(t+10,"5"),A(t,"4")]);
    out.recorderOnly=run([R(t+10,"5"),R(t,"4")],[]);
    out.partial=run([R(t+100,"7"),R(t+200,"8")],[A(t,"6"),A(t+100.0003,"7"),A(t+300,"9")]);
    out.gap=run([R(t,"50")],[A(t+7200,"60")]);
    out.zero=run([R(t,"0")],[A(t+.0002,"0"),A(t+900,"0")]);
    out.markers=run([R(t,"50")],[A(t+3600,"unavailable")]);
    out.archiveTwice=run([],[A(t,"41"),A(t+1.2e-4,"41")]);
    /* the archive's compressed hours write "6" where the recorder writes "6.0" (real 9 Nov charge: 12 duplicates before) */
    out.numberFormats=run([R(t,"6.0"),R(t+10,"0.0"),R(t+20,"6.1")],[A(t+1e-4,"6"),A(t+10.0002,"0"),A(t+20.0001,6.1)]).map(r=>r[2]);
    out.differentNumbers=run([R(t,"6.0")],[A(t+1e-4,"6.1")]).map(r=>r[1]);
    out.textStates=run([R(t,"on")],[A(t+1e-4,"on"),A(t+.02,"unavailable")]).map(r=>r[1]);
    /* the synthetic drive (80 -> 78 -> glitch 60 -> 77 -> 74 %, 18.4 kWh, 30 km): merged history must equal one source */
    const T0=Date.UTC(2026,10,20,6,0)/1000,H1=3600,pow=[[T0*1e3,"on"],[(T0+H1)*1e3,"off"]],odo=[[T0*1e3,"1000"],[(T0+H1)*1e3,"1030"]];
    const batt=[[T0,"80"],[T0+1200,"78"],[T0+1800,"60"],[T0+1860,"77"],[T0+3000,"74"]];
    const rec=batt.map(([s,v])=>R(s,v)),arc=batt.flatMap(([s,v])=>[A(s,v),A(s+3e-4,v)]);
    const rows=list=>list.map(r=>[r.lu*1e3,r.s]);
    const used=b=>{const m=EN.model({batt:b,ac:[],dc:[],odo,pow,fuel:[],volume:[]},(T0+2*H1)*1e3,18.4,Date.UTC(2026,10,19,22,0),1,true,"Europe/Athens");return +(m.days[0].batteryUsed||0).toFixed(3);};
    out.drive={single:used(rows(rec)),merged:used(rows(H.merge(rec,arc,stamp))),exactOnly:used(rows([...rec,...arc].sort((a,b)=>a.lu-b.lu)))};
    /* recorder history expired: only the archive's two copies of each reading remain (curve import + live, 0-1.7 ms apart) */
    const archiveOnly=batt.flatMap(([s,v])=>[A(s,v),A(s+1.7e-3,v)]);
    out.archiveOnlyDrive={merged:used(rows(H.merge([],archiveOnly,stamp))),raw:used(rows(archiveOnly))};
    /* a different reading inside the 50 ms window is a real change, never merged away */
    out.differentWithin=run([],[A(t,"0.0"),A(t+.02,"6.2"),A(t+.04,"0.0")]).map(r=>r[1]);
    return out;
  });
  assert.equal(merge.tol,0.05,"tolerance 50 ms");
  for(const k of ["us92","us400","triple"])assert.deepEqual(merge[k].map(r=>r[2]),["recorder"],k+": one reading, the recorder's "+JSON.stringify(merge[k]));
  assert.deepEqual(merge.sameSource.map(r=>[r[1],r[2]]),[["0.0","recorder"],["0.0","archive"],["0.0","recorder"]],"recorder rows are never removed; an archive-only heartbeat stays "+JSON.stringify(merge.sameSource));
  assert.deepEqual(merge.fastChanges.map(r=>r[1]),["0.0","6.2","0.0"],"three real changes within a second stay three "+JSON.stringify(merge.fastChanges));
  assert.deepEqual(merge.sameTimeOtherValue.map(r=>r[1]),["87","88"],"same time, different value: both kept, in source order");
  assert.deepEqual(merge.archiveOnly.map(r=>r[1]),["4","5"],"archive-only readings kept and ordered");
  assert.deepEqual(merge.recorderOnly.map(r=>r[1]),["4","5"],"recorder-only readings kept and ordered");
  assert.deepEqual(merge.partial.map(r=>[r[1],r[2]]),[["6","archive"],["7","recorder"],["8","recorder"],["9","archive"]],"partial overlap "+JSON.stringify(merge.partial));
  assert.equal(merge.gap.length,2,"a gap is not filled");
  assert.deepEqual(merge.zero.map(r=>[r[1],r[2]]),[["0","recorder"],["0","archive"]],"a valid zero is kept; only its copy is dropped");
  assert.deepEqual(merge.markers.map(r=>r[1]),["50","unavailable"],"an archive damaged-hour marker stays");
  assert.equal(merge.archiveTwice.length,1,"one reading saved twice in the archive counts once");
  assert.deepEqual(merge.numberFormats,["recorder","recorder","recorder"],"6 = 6.0, 0 = 0.0 and a numeric 6.1 = \"6.1\": one reading each "+JSON.stringify(merge.numberFormats));
  assert.deepEqual(merge.differentNumbers,["6.0","6.1"],"different numbers are never merged");
  assert.deepEqual(merge.textStates,["on","unavailable"],"text states compare as text; an unavailable marker stays");
  assert.deepEqual(merge.archiveOnlyDrive,{merged:1.104,raw:4.232},"archive only (recorder expired): its duplicate copies are merged, the drive stays 1.104 kWh "+JSON.stringify(merge.archiveOnlyDrive));
  assert.deepEqual(merge.differentWithin,["0.0","6.2","0.0"],"different readings within 50 ms are all kept");
  assert.deepEqual(merge.drive,{single:1.104,merged:1.104,exactOnly:4.232},"the merged drive equals the clean history (1.104 kWh); the old exact-time merge gave 4.232 "+JSON.stringify(merge.drive));
  /* a part that could not be read is named, once each; a backend without refuellings is not a fault; the next good reading clears it */
  const unread=async(refuelError,fail)=>page.evaluate(async([refuelError,fail])=>{
    const card=document.getElementById('tablet'),keep=window.__unreadKeep||(window.__unreadKeep=window.testHass.callWS);
    window.testHass.callWS=async m=>{if(fail&&m.op==='sessions')throw Error('Simulated database failure');if(refuelError&&m.op==='refuel_list')throw Error(refuelError);return keep(m);};
    if(!card._enEl?.isConnected){card._enSheet=true;card._force();await new Promise(r=>setTimeout(r,900));}
    const el=card._enEl,tick=async p=>{el.querySelector('[data-period="'+p+'"]').click();await new Promise(r=>setTimeout(r,1500));};
    await tick('week');await tick('month');const out=[...el.querySelectorAll('.en-unread')].map(n=>[n.textContent,n.getAttribute('role')]);
    window.testHass.callWS=keep;return out;},[refuelError,fail]);
  await page.evaluate(()=>{const card=document.getElementById('tablet');card._enSheet=true;card._force();});await page.waitForTimeout(900);
  await page.evaluate(()=>{document.getElementById('tablet')._enEl.querySelector('[data-en-tab="hist"],[data-en-tab="history"]')?.click();});await page.waitForTimeout(900);
  assert.deepEqual(await unread('Simulated database failure',true),[["The saved charges could not be read, so some may be missing.","status"],["The refuellings could not be read.","status"]],"unread charges and refuellings are named");
  assert.deepEqual(await unread('Unknown Companion operation',false),[],"an older backend without refuellings is not a fault");
  assert.deepEqual(await unread('',false),[],"nothing is said when everything was read");
  await page.setViewportSize({width:420,height:900});
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS: F-03 history merge: recorder/archive copies of one reading counted once (92 µs, 400 µs, curve import), real readings, zeros, markers and gaps kept; drive 1.104 kWh merged = clean.");
  console.log("PASS: Energy sheet calculation notes fold and open (mocked history)");
  console.log("PASS: F1 card Energy popup cleanup (3 cycles, late refresh, nested editor), F3 no horizontal overflow (320/390/1280, Energy and Costs), F5 tooltip containment (320/390).");
  console.log("PASS: Costs tab custom range, its own saved workspace, the profiles return and the free-only summary.");
  console.log("PASS: Costs chart columns follow the window length (30, 90, 180, 366 days) with unchanged totals.");
 } finally {await close();}
 await costsKeepTheirPlace();
})().catch(error=>{console.error(error);process.exitCode=1;});
/* its own page: the saved period and editors of the checks above must not decide what is shown here */
async function costsKeepTheirPlace(){
 const {page,errors,close}=await openSheetPage({energy:true});
 try {
  /* the Costs tab on a phone: a refresh keeps the place and never replaces an open editor; what a button opens comes into view */
  await page.setViewportSize({width:390,height:760});
  await page.evaluate(()=>{
    const now=Date.now(),rows=Array.from({length:6},(_,i)=>({id:"r"+i,t:now-(i+1)*6e4,litres:20+i,litres_estimated:20+i,litres_corrected:null,source:"manual",quantity_source:"manual",total:30+i,price_per_litre:1.5,currency:"EUR",revision:0}));
    window.pageMocks={...(window.pageMocks||{}),refuel_list:async()=>{if(window.slowRead)await new Promise(r=>setTimeout(r,window.slowRead));return {rows,summary:{count:6,litres:120,cost:100,average_price:1.5,unpriced_count:0},total:{},pending:0,available:true,detection:true,currency:"EUR"};},
      expenses_get:async()=>({total:{amount:100,state:"known",unknown:0},electricity:{cost:10,paid_sessions:1,free_sessions:0,sessions:1,energy:10},fuel:{cost:90}})};
    const original=window.setInterval;window.timedRefresh=null;window.setInterval=(f,ms,...a)=>{if(ms===120000)window.timedRefresh=f;return original(f,ms,...a);};
  });
  await page.evaluate(()=>{const c=document.getElementById("mobile");c._compOpenCosts=true;c._enSheet=true;c._force();window.PB=()=>c._el.box;window.PS=()=>PB().querySelector(".en-body");
    window.inView=q=>{const n=PB().querySelector(q);if(!n)return null;const s=PS().getBoundingClientRect(),r=n.getBoundingClientRect();return r.top>=s.top-2&&(r.bottom<=s.bottom+2||r.top<=s.top+2);};});
  await page.waitForFunction(()=>!!PB().querySelector(".fh-x .fh-row")&&!!PB().querySelector(".cct-acts")&&!PB().querySelector(".is-period-loading")&&!!window.timedRefresh,null,{timeout:20000});
  /* Safari has no scroll anchoring: without it the page must hold its own place */
  await page.evaluate(()=>{const s=document.createElement("style");s.textContent=".enpanel,.enpanel *{overflow-anchor:none!important}";PB().append(s);});await page.waitForTimeout(400);
  const refreshed=async()=>{const before=await page.evaluate(()=>{const s=PS();s.scrollTop=1e6;const top=s.scrollTop;s.querySelector(".cct").dataset.old="1";window.timedRefresh();return top;});await page.waitForTimeout(700);return page.evaluate(before=>({before,after:PS().scrollTop,redrawn:!PS().querySelector('.cct[data-old]')}),before);};
  let place=await refreshed();assert.ok(place.before>100&&place.redrawn&&Math.abs(place.after-place.before)<=2,"a refresh keeps the place "+JSON.stringify(place));
  await page.evaluate(()=>{window.slowRead=500;window.timedRefresh();});await page.waitForTimeout(100);
  await page.evaluate(()=>{PB().querySelector('[data-fh=add]').click();const i=PB().querySelector('.fh-new [data-fp=litres]');i.value="30";i.dispatchEvent(new Event("input",{bubbles:true}));});
  await page.waitForTimeout(1200);
  assert.deepEqual(await page.evaluate(()=>[PB().querySelector('.fh-new [data-fp=litres]')?.value,inView('.fh-new .fh-edit')]),["30",true],"a refresh that was already running does not remove the refuelling being typed, and the form is in view");
  await page.evaluate(()=>{window.slowRead=0;PB().querySelector('[data-fh=add]').click();PS().scrollTop=0;PB().querySelector('.cct-acts [data-cc=profiles]').click();});await page.waitForTimeout(1200);
  assert.ok(await page.evaluate(()=>inView('.cc-editor form')),"the opened charging profiles are in view");
  assert.equal(await page.evaluate(()=>getComputedStyle(PB().querySelector('.cc-editor form')).borderTopWidth),"0px","the list of locations has one frame, not two");
  place=await refreshed();assert.ok(!place.redrawn&&place.after===place.before,"open charging profiles are not redrawn by the timed refresh "+JSON.stringify(place));
  await page.evaluate(()=>PB().querySelector('[data-cc=add]').click());await page.waitForTimeout(1500);
  const added=await page.evaluate(()=>{const row=PB().querySelector('.cc-location-details:last-of-type'),a=PB().getRootNode().activeElement;return {open:row.open,name:a?.name,mine:row.contains(a),view:inView('.cc-location-details:last-of-type .cc-name-field')};});
  assert.deepEqual(added,{open:true,name:"name",mine:true,view:true},"a new location opens in view with its name ready, also after the automatic save");
  const typed=await page.evaluate(async()=>{const row=PB().querySelector('.cc-location-details:last-of-type'),i=row.querySelector('[name=price]');i.focus();i.value="0.4";i.dispatchEvent(new Event("input",{bubbles:true}));const top=PS().scrollTop;await new Promise(r=>setTimeout(r,3200));return {same:PB().getRootNode().activeElement===i,moved:Math.abs(PS().scrollTop-top),saved:window.costs.profiles?.length,status:PB().querySelector('.cc-editor [role=status]').textContent};});
  assert.ok(typed.same&&typed.moved<=2&&/Saved automatically/.test(typed.status),"the automatic save keeps the field in use and the place "+JSON.stringify(typed));
  /* a fuel sensor that drops out changes only details of the capability answer: the card and its open window stay */
  const steady=await page.evaluate(async()=>{const c=document.getElementById("mobile"),keep=window.testHass.callWS,out=[];let cap;window.testHass.callWS=async m=>{const r=await keep(m);if(m.op==="config_get")r.config={...r.config,capability:cap};return r;};
    cap={has_fuel:true,auto_capacity_kwh:18.4,source:"telemetry",available:{fuel:true}};await c._loadRemote();await new Promise(r=>setTimeout(r,300));
    const panel=c._enEl;cap={...cap,source:"registered",available:{fuel:false}};await c._loadRemote();await new Promise(r=>setTimeout(r,300));out.push(!!panel&&c._enEl===panel&&panel.isConnected);
    const signature=c._compConfigSignature;cap={...cap,has_fuel:false,auto_capacity_kwh:68.8};await c._loadRemote();out.push(c._compConfigSignature!==signature);window.testHass.callWS=keep;return out;});
  assert.deepEqual(steady,[true,true],"only a real change of the car type builds the card again");
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS: Costs tab keeps its place on a refresh, open editors stay, opened editors come into view, one frame, no rebuild from a fuel sensor dropout.");
 } finally {await close();}
}
