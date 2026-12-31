/* The three independent cards of the harness, before the panel is mounted: the bell and layout hiding per card profile, widths, patches and
   shared settings, the Settings gear, the Energy and Costs tabs, the click-through guard of an open popup, the notifications popup,
   the card editor (languages, entity mapping, profiles) and late saves or reads that must not replace the selected profile.
   Run by tests/test_browser.cjs in its default run only; the *_ONLY modes do not need the state it leaves. */
const assert=require("assert");
module.exports=async page=>{
  assert.equal(await page.evaluate(()=>document.getElementById("mobile")._el.nfbell.hidden),false,"Visible bell must not depend on push delivery being configured");
  await page.evaluate(()=>{const card=document.getElementById("mobile");for(let i=0;i<3;i++){card._built=false;card._force();}});
  assert.equal(await page.evaluate(()=>!!document.getElementById("mobile")._el.nfbell.querySelector("svg")),true,"Bell icon must survive rebuilds");
  await page.evaluate(()=>window.testHass.callWS({type:"deepal_companion/request",op:"config_patch",vehicle_id:"car",view_id:"mobile",data:{patch:{top_buttons_hidden:["bell"]}}}));
  await page.waitForFunction(()=>document.getElementById("mobile")._el.nfbell.hidden);
  assert.equal(await page.evaluate(()=>document.getElementById("tablet")._el.nfbell.hidden),false,"Layout hiding must remain independent per card profile");
  await page.evaluate(()=>window.testHass.callWS({type:"deepal_companion/request",op:"config_patch",vehicle_id:"car",view_id:"mobile",data:{patch:{top_buttons_hidden:[]}}}));
  await page.waitForFunction(()=>!document.getElementById("mobile")._el.nfbell.hidden);
  await page.evaluate(()=>{
    const host=document.createElement("div");host.id="layout-check";host.style.width="1100px";document.body.append(host);
    for(const view_id of ["mobile","tablet","energy"]){const card=document.createElement("deepal-companion-card");card.id="layout-"+view_id;card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id});host.append(card);card.hass=window.testHass;}
  });
  await page.waitForFunction(()=>["mobile","tablet","energy"].every(id=>document.getElementById("layout-"+id)._built));
  const widths=await page.evaluate(()=>["mobile","tablet","energy"].map(id=>Math.round(document.getElementById("layout-"+id).getBoundingClientRect().width)));
  assert.deepEqual(widths,[480,960,720]);
  assert.equal(await page.evaluate(()=>{const root=document.getElementById("layout-tablet").shadowRoot;return root.querySelector(".stats").getBoundingClientRect().left>root.querySelector(".hero").getBoundingClientRect().left+300;}),true);
  assert.equal(await page.evaluate(()=>{const root=document.getElementById("layout-energy").shadowRoot;return root.querySelector(".stats").getBoundingClientRect().top<root.querySelector(".hero").getBoundingClientRect().top;}),true);
  await page.evaluate(()=>document.getElementById("layout-check").remove());
  await page.evaluate(()=>document.getElementById("mobile")._patch({car_color:"blue",hero_space:"airy",charge_fx:"flow",target_style:"bar",lvl_green:"#22cc99"}));
  await page.waitForFunction(()=>window.views.mobile.car_color==="blue"&&!document.getElementById("mobile")._compDirty);
  assert.equal(await page.evaluate(()=>document.getElementById("tablet")._c.car_color),"white");
  assert.equal(await page.evaluate(()=>document.getElementById("energy")._c.car_color),"silver");
  await page.evaluate(()=>document.getElementById("mobile")._patch({battery_kwh:20}));
  await page.waitForFunction(()=>document.getElementById("tablet")._c.battery_kwh===20);
  assert.equal(await page.evaluate(()=>window.calls.filter(m=>m.type==="lovelace/config/save").length),0);
  /* The Settings popup is gone from the card: the round gear opens the Companion dashboard instead. */
  await page.evaluate(()=>{const c=document.getElementById("mobile");c.hass={...window.testHass,user:{...(window.testHass.user||{}),is_admin:false}};});
  await page.waitForFunction(()=>document.getElementById("mobile")._hass?.user?.is_admin===false);
  assert.equal(await page.evaluate(()=>document.getElementById("mobile")._el.foot.hidden),false,"A non-administrator sees the Control Center gear too (the page is read-only for them)");
  await page.evaluate(()=>{document.getElementById("mobile").hass=window.testHass;});
  await page.waitForFunction(()=>document.getElementById("mobile")._hass?.user?.is_admin!==false);
  assert.equal(await page.evaluate(()=>document.getElementById("mobile")._el.foot.hidden),false,"Administrators see the Settings gear");
  await page.evaluate(()=>document.getElementById("mobile")._el.foot.click());
  await page.waitForFunction(()=>location.pathname==="/deepal-companion");
  assert.equal(await page.evaluate(()=>!document.getElementById("mobile")._setEl),true,"The card no longer opens a settings popup");
  await page.evaluate(()=>history.replaceState(null,"","/"));
  await page.evaluate(()=>{const c=document.getElementById("mobile");c._closeSheet();c._view="iso";c._force();});
  await page.waitForFunction(()=>document.getElementById("mobile").shadowRoot.querySelectorAll(".tp[data-t]").length===4);
  await page.evaluate(()=>{const c=document.getElementById("mobile");c._view=null;c._enSheet=true;c._force();});
  await page.waitForFunction(()=>!!document.getElementById("mobile").shadowRoot.querySelector(".tdy .td-live")); /* the Energy window opens on Today */
  assert.deepEqual(await page.evaluate(()=>[...document.getElementById("mobile").shadowRoot.querySelectorAll(".en-cost-tabs [data-en-mode]")].map(b=>[b.dataset.enMode,b.getAttribute("aria-pressed")])),[["today","true"],["energy","false"],["costs","false"]],"Today, History, Costs");
  await page.evaluate(()=>{window.archiveEmpty=true;window.recorderOnly=true;window.importedRows=[];window.forceRecorderSync=true;document.getElementById("mobile").shadowRoot.querySelector('[data-en-mode="costs"]').click();});
  /* the costs tab is one month timeline (total, cost per week, This month list); per-session editing and profiles stay on the Energy tab */
  await page.waitForFunction(()=>!!document.getElementById("mobile").shadowRoot.querySelector(".cct .cct-sum"));
  assert.equal(await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelectorAll(".cct .en-nav [data-wk]").length),2);
  assert.equal(await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelectorAll(".cc-session, .en-cost-list, .cc-charts").length),0);
  assert.equal(await page.evaluate(()=>!!document.getElementById("mobile").shadowRoot.querySelector('.cct .cct-acts [data-cc="profiles"]')),true,"the costs tab ends with the Charging profiles & tariffs action");
  assert.equal(await page.evaluate(()=>!!document.getElementById("mobile").shadowRoot.querySelector('.cct .cc-editor form')),false,"no editor is open at first");
  await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector('.cct-acts [data-cc="profiles"]').click());
  assert.deepEqual(await page.evaluate(()=>{const r=document.getElementById("mobile").shadowRoot;return [!!r.querySelector(".cc-editor form"),r.querySelector('[data-en-mode="costs"]').getAttribute("aria-pressed")];}),[true,"true"],"the charging profiles open in place, without leaving Costs");
  await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector('.cc-editor [data-cc="close"]').click());
  await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector('[data-en-mode="energy"]').click());
  await page.waitForFunction(()=>!!document.getElementById("mobile").shadowRoot.querySelector(".cc-session"));
  await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector(".cc-session").click());
  assert.equal(await page.evaluate(()=>document.getElementById("mobile").shadowRoot.querySelector(".cc-editor").previousElementSibling.matches(".cc-session-row")),true);
  /* the backend prices charges, never the browser: the fake archive gets this charge, so the saved profile reaches its backend price */
  await page.evaluate(()=>{const start=Number(document.getElementById("mobile").shadowRoot.querySelector(".cc-session").dataset.start);if(!window.importedRows.some(r=>r.s===start))window.importedRows.push({id:"archived",s:start,e:start+36e5,kwh:8,live:false,from:20,to:60,capacity:20,origin:"recorder",dc:false});});
  await page.evaluate(()=>{const form=document.getElementById("mobile").shadowRoot.querySelector('.cc-editor form');const select=form.elements.profile;select.value="work";select.dispatchEvent(new Event("change",{bubbles:true}));form.querySelector('[data-cc="save-session"]').click();});
  try { await page.waitForFunction(()=>document.getElementById("mobile").shadowRoot.querySelector(".cc-session").textContent.includes("€0.00"),null,{timeout:5000}); }
  catch(error){console.log('CARD_COST_FAILURE',await page.evaluate(()=>({text:document.getElementById('mobile').shadowRoot.querySelector('.cc-session')?.textContent,status:document.getElementById('mobile').shadowRoot.querySelector('.cc-editor [role=status]')?.textContent,saved:window.costs,lastCalls:window.calls.slice(-8),form:document.getElementById('mobile').shadowRoot.querySelector('.cc-editor form')?.innerHTML})));throw error;}
  await page.evaluate(()=>{window.costs.sessions={};window.archiveEmpty=false;window.recorderOnly=false;window.importedRows=(window.importedRows||[]).filter(r=>r.id!=="archived");}); /* the fixture charge above was only for this check */
  await page.evaluate(()=>{
    const spacer=document.createElement("div");spacer.id="scroll-test";spacer.style.height="1800px";document.body.append(spacer);
    const menu=document.createElement("button");menu.id="outside-menu";menu.textContent="HA menu";menu.style="position:fixed;right:4px;top:4px;z-index:2";menu.onclick=()=>window.menuClicked=true;document.body.append(menu);
  });
  /* Click-through guard: a popup is open, the wheel outside it must not scroll the dashboard, and a real tap outside it
     dismisses the popup without pressing the HA menu underneath (a vehicle command must never come out of a dismissal). */
  const menuPoint=await page.evaluate(()=>{const r=document.getElementById("outside-menu").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  await page.evaluate(()=>{const c=document.getElementById("mobile");c._closeSheet();c._diagSheet=true;c._force();});
  await page.waitForFunction(()=>{const s=document.getElementById("mobile")._el.sheet,r=s.getBoundingClientRect();return s.classList.contains("show")&&r.width>=innerWidth-1&&r.height>=innerHeight-1;});
  await page.mouse.move(1435,650);await page.mouse.wheel(0,220);
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>scrollY),0,'the dashboard does not scroll behind an open popup');
  await page.mouse.click(menuPoint.x,menuPoint.y);
  await page.waitForFunction(()=>!document.getElementById("mobile")._diagSheet);
  assert.notEqual(await page.evaluate(()=>window.menuClicked),true,'the outside tap dismisses the popup and never presses the HA menu');
  await page.waitForFunction(()=>{const s=document.getElementById("mobile")._el.sheet;return !s.matches(".show,.closing");}); /* the closing window blocks until it has left */
  await page.mouse.click(menuPoint.x,menuPoint.y);
  assert.equal(await page.evaluate(()=>window.menuClicked),true,'the page takes taps again after the popup has closed');
  await page.mouse.move(1435,650);await page.mouse.wheel(0,220);
  await page.waitForTimeout(150);
  await page.waitForFunction(()=>scrollY>0);
  await page.evaluate(()=>{document.querySelector("#scroll-test").remove();document.querySelector("#outside-menu").remove();scrollTo(0,0);});
  const history=await page.evaluate(()=>window.calls.filter(m=>m.op==="sessions").length);assert(history>0);
  /* The bell opens a notifications popup on the card and no longer leaves the dashboard. */
  await page.evaluate(()=>{const card=document.getElementById('mobile');card._closeSheet();card._el.nfbell.click();});
  await page.waitForFunction(()=>{const c=document.getElementById('mobile');return c._nfSheet&&c._el.sheet.classList.contains('show')&&!!c._el.box.querySelector('.nfpanel');});
  assert.equal(await page.evaluate(()=>location.pathname+location.hash),'/');
  await page.evaluate(()=>document.getElementById('mobile')._closeSheet());
  assert.equal(await page.evaluate(()=>document.getElementById('mobile')._nfSheet),false);
  await page.evaluate(()=>{const editor=document.createElement("deepal-companion-card-editor");editor.id="full-editor";editor.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});document.querySelector("#editor").append(editor);editor.hass=window.testHass;});
  await page.waitForFunction(()=>document.getElementById("full-editor")._editorLoaded);
  await page.evaluate(()=>document.getElementById('full-editor')._s._setTab('vehicle'));
  for(const language of ['el','es','en']){
    await page.evaluate(language=>{window.testHass.locale.language=language;document.getElementById('full-editor').hass=window.testHass;},language);
    await page.waitForFunction(language=>{
      const label=document.getElementById('full-editor')._s.shadowRoot.querySelector('[data-tab=vehicle]').textContent.trim();
      return language==='en'?label==='Vehicle':label!=='Vehicle'&&/[\u0370-\u03ff]/.test(label)===(language==='el'); /* Spanish follows Greek: not English is not enough */
    },language);
    await page.waitForTimeout(100);
    const label=await page.evaluate(()=>document.getElementById('full-editor')._s.shadowRoot.querySelector('[data-tab=vehicle]').textContent.trim());
    assert.equal(/[\u0370-\u03ff]/.test(label),language==='el','Language-specific tab labels');
  }
  await page.evaluate(()=>{
    const editor=document.getElementById("full-editor");window.testHass.locale.language="el";editor.hass=window.testHass;window.testHass.locale.language="en";editor.hass=window.testHass;
  });
  await page.evaluate(()=>document.getElementById("full-editor")._s._setTab("advanced")); /* entity mapping lives in the Advanced tab */
  await page.waitForFunction(()=>document.getElementById("full-editor")._s.shadowRoot.textContent.includes("Change a sensor"));
  assert.equal(await page.evaluate(()=>[...document.getElementById("full-editor")._s.shadowRoot.querySelectorAll('select[data-set="_mkey"] option')].find(n=>n.value==="binary_sensor.charger_plugged")?.textContent),"S05 Charger plugged in","A key with a working automatic entity can still be re-picked");
  assert.deepEqual(await page.evaluate(()=>{
    const s=document.getElementById("full-editor")._s,config=s._cfg;
    s._cfg={...config,entities:{"binary_sensor.charger_plugged":"binary_sensor.deleted_one"}};s._render();
    const key=s.shadowRoot.querySelector('[data-set="_mkey"]');key.value="binary_sensor.charger_plugged";key.dispatchEvent(new Event("change"));
    const out=[!!s.shadowRoot.querySelector("[data-ent-stale]"),!!s.shadowRoot.querySelector('[data-delent="binary_sensor.charger_plugged"]'),s.shadowRoot.querySelector("[data-mapping-now]").textContent];
    s._cfg=config;s._form.mkey="";s._render();return out;
  }),[true,true,"Used now: binary_sensor.s05_charger_plugged"],"A saved entity that no longer exists is flagged, removable, and the automatic one is shown");
  /* Another Home Assistant language: no entity id matches the English one, only the integration's fixed translation_key does. */
  const cardSource=require("fs").readFileSync(__dirname+"/../source/card.js","utf8");
  const tkOf=new Function(cardSource.slice(cardSource.indexOf("const TK_SPECIAL"),cardSource.indexOf("/* When a car has no entity"))+";return tkOf")();
  const roles=await page.evaluate(()=>[...document.getElementById("full-editor")._s.shadowRoot.querySelectorAll('select[data-set="_mkey"] option')].map(n=>n.value).filter(Boolean));
  assert.deepEqual(await page.evaluate(roles=>{
    const s=document.getElementById("full-editor")._s,hass=s._hass,states={},entities={};
    roles.forEach(([key,translation_key],i)=>{const id=key.split(".")[0]+".coche_nombre_"+i;states[id]={entity_id:id,state:"unavailable",attributes:{}};entities[id]={entity_id:id,platform:"deepal",translation_key,device_id:"car"};});
    const config=s._cfg,battery=Object.keys(states)[roles.findIndex(([key])=>key==="sensor.battery_level")];
    s._cfg={...config,entities:{"sensor.battery_level":battery}};s._hass={...hass,states,entities};s._render(); /* setup saves the battery entity itself */
    const root=s.shadowRoot,out=[root.textContent.includes("All sensors found automatically."),root.querySelector("[data-mapping-more]").open];
    s._cfg=config;s._hass=hass;s._render();return out;
  },roles.map(key=>[key,tkOf(key)])),[true,false],"Every value is found by translation_key in any language, and the manual choice stays closed");
  await page.evaluate(()=>{const e=document.getElementById("full-editor"),h=window.testHass,states={...h.states};window.savedPlug=states["binary_sensor.s05_charger_plugged"];delete states["binary_sensor.s05_charger_plugged"];h.states=states;e.hass=h;e._s._mappingOpen=undefined;e._s._render();});
  assert.equal(await page.evaluate(()=>document.getElementById("full-editor")._s.shadowRoot.querySelector("[data-mapping-more]").open),true,"A missing sensor opens the manual choice");
  assert.equal(await page.evaluate(()=>[...document.getElementById("full-editor")._s.shadowRoot.querySelectorAll('select[data-set="_mkey"] option')].find(n=>n.value==="binary_sensor.charger_plugged").textContent),"Charger plugged (not found)");
  await page.evaluate(()=>{const h=window.testHass;h.states={...h.states,"binary_sensor.s05_charger_plugged":{...window.savedPlug,state:"unavailable"}};});
  const offeredEntities=await page.evaluate(()=>{
    const widget=document.getElementById("full-editor")._s,root=widget.shadowRoot,key=root.querySelector('[data-set="_mkey"]'),field=()=>root.querySelector('input[data-entity-pick="mapping"]');
    if(!field().closest("label").hidden)throw Error("The entity field waits for a value to be chosen");
    key.value="binary_sensor.charger_plugged";key.dispatchEvent(new Event("change"));
    if(field().closest("label").hidden||root.querySelector("[data-addent]").hidden)throw Error("The entity field and button appear after choosing");
    field().dispatchEvent(new FocusEvent("focusin",{bubbles:true}));
    const ids=[...root.querySelectorAll(".ep-opt")].map(n=>n.dataset.entity);
    field().value="binary_sensor.s05_charging";field().dispatchEvent(new Event("input",{bubbles:true}));root.querySelector("[data-addent]").click();
    return ids;
  });
  assert(offeredEntities.length&&offeredEntities.every(id=>id.startsWith("binary_sensor.")),"Only entities of the same kind are offered: "+offeredEntities);
  await page.waitForFunction(()=>window.common.entities["binary_sensor.charger_plugged"]==="binary_sensor.s05_charging");
  await page.waitForFunction(()=>!!document.getElementById("full-editor")._s.shadowRoot.querySelector('[data-delent="binary_sensor.charger_plugged"]'));
  await page.evaluate(()=>document.getElementById("full-editor")._s.shadowRoot.querySelector('[data-delent="binary_sensor.charger_plugged"]').click());
  await page.waitForFunction(()=>!("binary_sensor.charger_plugged" in window.common.entities));
  await page.evaluate(()=>{const h=window.testHass;h.states={...h.states,"binary_sensor.s05_charger_plugged":{...window.savedPlug,state:"off"}};});
  const editorTabs=await page.evaluate(()=>document.getElementById("full-editor")._s.shadowRoot.querySelectorAll("[data-tab]").length);assert.equal(editorTabs,6);
  await page.evaluate(()=>document.getElementById("full-editor")._s.onPatch({car_color:"grey"}));
  await page.waitForFunction(()=>window.views.mobile.car_color==="grey");
  await page.evaluate(()=>{
    const editor=document.getElementById("full-editor"),preview=document.createElement("deepal-companion-card");
    preview.id="editor-preview";preview.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});document.querySelector("#editor").append(preview);preview.hass=window.testHass;
    editor.addEventListener("config-changed",event=>{preview.setConfig(event.detail.config);preview.hass=window.testHass;});
  });
  await page.locator("#full-editor [data-companion-view=tablet]").click();
  await page.waitForFunction(()=>document.getElementById("editor-preview")._c?.car_color==="white");
  await page.locator("#full-editor [data-companion-view=energy]").click();
  await page.waitForFunction(()=>document.getElementById("editor-preview")._c?.car_color==="silver");
  assert.equal(await page.evaluate(()=>document.getElementById("full-editor")._s.shadowRoot.querySelectorAll("[data-tab]").length),6);
  await page.evaluate(()=>{
    window.delayPatchMS=120;
    const card=document.createElement("deepal-companion-card");card.id="race-card";card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});document.body.append(card);card.hass=window.testHass;
  });
  await page.waitForFunction(()=>!!document.getElementById("race-card")._c);
  await page.evaluate(()=>{const card=document.getElementById("race-card");card._patch({car_color:"blue"});card._doSaveYaml();card._patch({hero_space:"compact"});card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"tablet"});});
  await page.waitForFunction(()=>!document.getElementById("race-card")._compWriteQueues?.size&&window.views.mobile.hero_space==="compact");
  assert.equal(await page.evaluate(()=>document.getElementById("race-card")._c.car_color),"white","Late save must not replace the selected profile");
  assert.equal(await page.evaluate(()=>window.views.tablet.car_color),"white");
  await page.evaluate(async()=>{window.delayPatchMS=0;window.delayGet={mobile:150};const card=document.getElementById("race-card");card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"mobile"});await new Promise(r=>setTimeout(r,5));card.setConfig({type:"custom:deepal-companion-card",vehicle_id:"car",view_id:"energy"});await new Promise(r=>setTimeout(r,200));});
  assert.equal(await page.evaluate(()=>document.getElementById("race-card")._c.car_color),"silver","Late read must not replace the selected profile");
  await page.evaluate(()=>{window.delayGet={};document.getElementById("race-card").remove();});
};
