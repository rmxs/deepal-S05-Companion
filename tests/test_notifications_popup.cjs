const assert=require("assert"),{openSheetPage}=require("./sheet_page.cjs");
(async()=>{
  /* Fixed clock (default noon UTC, NF_NOW overrides) and a browser timezone equal to the hass time_zone: day groups must not depend on the time the suite runs. */
 const {page,errors,close}=await openSheetPage({pageOptions:{timezoneId:process.env.NF_TZ||"UTC"},fixedTime:process.env.NF_NOW||"2026-12-02T12:00:00Z"});
 try {
  await page.setViewportSize({width:420,height:900});
  await page.evaluate(()=>{
    const now=Date.now()/1000,d0=Math.floor(now/86400)*86400/* UTC midnight = hass time_zone midnight */,mk=(i,age,sev,title,status="sent",message="Message "+i)=>({id:i.toString(16).padStart(32,"0"),time:now-age,severity:sev,rule_id:title,icon:"mdi:bell-outline",title:"Deepal S05 · "+title,message,status,deliveries:[{device:"Phone",status:"accepted"}]});
    const rows=[mk(1,10,"info","Charging complete"),...[2,3,4,5].map(k=>mk(k,k*1800,"info","Charging started","sent","Battery 40%.")),mk(6,now-(d0-60),"important","Doors left unlocked"),mk(7,now-(d0-19*3600),"info","Preconditioning finished"),{...mk(8,now-(d0-38*3600),"important","Windows were open","error"),deliveries:[{device:"Phone",status:"error",error:"Delivery failed"}]}];
    window.activityRows=rows;window.pageMocks={notifications_history:data=>{(window.pages??=[]).push(data);const at=data.before?rows.findIndex(r=>r.id===data.before)+1:0,own=window.activityRows.slice(at,at+data.limit),more=at+own.length<window.activityRows.length;return structuredClone({rows:own,total:window.activityRows.length,has_more:more,next_before:more?own.at(-1).id:null});}};
    const c=document.getElementById("tablet");c.hass={...window.testHass};c._notificationPart().unread=1;
    c._compRefuelPrompt={count:1,rows:[{id:"refuel-1",t:(d0-3600)*1000,litres:18.2,revision:1}]};});
  await page.waitForTimeout(300);
  await page.evaluate(()=>{const c=document.getElementById("tablet");c._el.nfbell.hidden=false;c._el.nfbell.click();});
  await page.waitForTimeout(1200);
  const look=()=>page.evaluate(()=>{const b=document.getElementById("tablet")._el.box,x=n=>n?.textContent.trim();return {days:[...b.querySelectorAll(".nt h4")].map(x),
    lines:[...b.querySelectorAll("[data-nt-row]")].map(r=>[x(r.querySelector(".dk-x").firstChild),x(r.querySelector(".dk-x small"))]),unread:b.querySelectorAll("[data-unread]").length,open:b.querySelectorAll(".nt .dk-fold:not([hidden])").length,
    clear:b.querySelectorAll("[data-nt-clear]").length,price:x(b.querySelector("[data-nt-price]")),focus:b.getRootNode().activeElement?.closest?.("[data-nt-row]")?.dataset.activityId?.slice(-1)};});
  const st=await look();console.log(JSON.stringify(st));
  assert.deepEqual(st.days.slice(0,2),["Today","Yesterday"],"the lines stand under their day");assert.equal(st.days.length,3);
  assert.deepEqual(st.lines.slice(0,3),[["Charging complete","Message 1"],["Charging started","Battery 40%."],["Charging started","3 more like this, 9:30 – 10:30 AM"]],"the newest of identical notifications in full, the others behind one line, without the car's name in front");
  assert.deepEqual(st.lines.map(l=>l[0]).slice(3),["Doors left unlocked","Refuelling detected","Preconditioning finished","Windows were open"],"a refuelling without a price stands at its own time");
  assert.deepEqual([st.unread,st.open,st.clear,st.price],[1,0,1,"Set price"],"one unread mark, nothing open, one Delete all, one Set price");
  /* a line opens its details and its delete button; the group opens its members */
  const press=s=>page.evaluate(s=>{const n=document.getElementById("tablet")._el.box.querySelector(s);n.focus();n.click();},s);
  await press("[data-nt-group] button");assert.equal((await look()).lines.length,st.lines.length+3,"the group shows its three members");
  await press("[data-nt-group] button");assert.equal((await look()).lines.length,st.lines.length,"and folds again");
  await press('[data-activity-id$="8"] [data-nt-open]');
  assert.match(await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector('[data-activity-id$="8"] .dk-fold').textContent),/Delivery issue.*Phone · Delivery failed/,"a failed delivery says why");
  await press('[data-activity-id$="6"] [data-nt-open]');await press('[data-activity-id$="6"] [data-nt-delete]');await page.waitForTimeout(400);
  const after=await look();assert.ok(!after.lines.some(l=>l[0]==="Doors left unlocked")&&after.lines.length===st.lines.length-1,"only the chosen one is deleted");
  assert.equal(await page.evaluate(()=>{const r=document.getElementById("tablet")._el.box.getRootNode();return !!r.activeElement?.closest?.(".nt");}),true,"the focus stays in the list");
  /* Delete all asks first; Cancel keeps everything */
  await press("[data-nt-clear]");await page.waitForTimeout(500);
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("dialog [data-no]").click());await page.waitForTimeout(500);
  assert.equal(await page.evaluate(()=>window.activityRows.length),7,"Cancel deletes nothing");
  await press("[data-nt-clear]");await page.waitForTimeout(500);
  await page.evaluate(()=>document.getElementById("tablet")._el.box.querySelector("dialog [data-yes]").click());await page.waitForTimeout(700);
  assert.equal(await page.evaluate(()=>window.activityRows.length),0,"the answer deletes the list");
  const rest=await look();assert.deepEqual([rest.lines.map(l=>l[0]),rest.clear],[["Refuelling detected"],0],"the refuelling is not a notification: it stays until it has a price");
  /* Set price leaves for the costs of that refuelling */
  await press("[data-nt-price]");await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(()=>{const c=document.getElementById("tablet");return [c._nfSheet,c._enSheet];}),[false,true],"Set price opens the costs");
  assert.ok(await page.evaluate(()=>window.serviceCalls.length)===0,"no service call");
  assert.equal(errors.length,0,errors.join("\n"));
  console.log("PASS: notifications popup: days, identical ones folded, details, delete, a refuelling without a price (mocked)");
 } finally {await close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
