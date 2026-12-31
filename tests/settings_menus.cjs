const assert=require('assert');
module.exports=async page=>{
  /* Card Settings now lives in the Control Center's Card & appearance sheet; opening it through the real Settings page
     mounts the canonical widget and the live preview, exactly as a user reaches them. */
  await require('./cc_nav.cjs').studio(page);
  const panel=page.locator('deepal-companion-panel'),widget=panel.locator('deepal-companion-settings');
  assert.equal(await widget.locator('[data-tab]').count(),6,'Card Settings shows its six user menus directly');
  const menus=await widget.locator('[data-tab]').allTextContents();
  assert.deepEqual(menus.map(n=>n.trim()),['Layout','Appearance','Controls','Charging','Vehicle','Advanced']);
  /* Technical controls (mapping, photos folder, sensor search, card page, update rate) live only in Advanced. */
  const technical='[data-set="image_path"],[data-set="_mkey"],[data-addent],[data-delent],[data-update-rate],[data-card-page-view],[data-card-page-design],[data-card-page-sidebar]';
  const technicalTitles=['App settings','Card','Card page','Sidebar','Data update rate','Vehicle data','Tank','Photos (hero & dashboard)','Climate on-mode','Entity mapping','Size and margins','Image size and space','Margins','Airflow colours','Level colours','Notification colours','Charging records','Charging reminder','Charge detection','Charging curve'];
  const fields={layout:[],look:['hero_style','hero_sky','car_costume','status_sub'],controls:['climate_ui'],charge:['charge_style','charge_fx','energy_ui','plan_button','energy_sheet','chg_roll','charge_cost_selector'],vehicle:['prefix','powertrain','battery_kwh','tire_unit','car_color','iso_wheels'],advanced:['name','fuel_max','image_path','climate_on_mode','image_scale','image_aspect','hero_space','card_padding','popup_padding','air_c1','air_t1','lvl_red','bat_t1','fuel_t1','notify_alert_level','charge_prompt_min_gain','charge_spike_jump','charge_curve_gap']};
  assert.equal(await panel.locator('[data-studio="design"],[data-studio="width"]').count(),2,'Card design belongs directly under the card profile');
  for(const [tab,keys]of Object.entries(fields)){
    await widget.locator('[data-tab="'+tab+'"]').click();await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').settings._tabLoading);
    for(const key of keys)assert(await widget.locator('[data-set="'+key+'"],[data-sset^="'+key+'|"],[data-tgl="'+key+'"]').count(),'Missing '+key+' in '+tab);
    /* Car colour and wheels are vehicle settings: in Vehicle, and nowhere else in Card Settings. */
    const carControls=await widget.locator('[data-sset^="car_color|"],[data-set="iso_wheels"]').count();
    if(tab==='vehicle')assert(carControls>=2,'Car colour and wheels belong in Vehicle');
    else assert.equal(carControls,0,'Car colour and wheels must not be in '+tab);
    const headers=(await widget.locator('.grp > .gh h4').allTextContents()).map(n=>n.trim());
    if(tab!=='advanced'){
      assert.equal(await widget.locator(technical).count(),0,'Technical fields outside Advanced: '+tab);
      assert.deepEqual(headers.filter(h=>technicalTitles.includes(h)),[],'Technical sections outside Advanced: '+tab);
    }else{
      assert.equal(await widget.locator('select[data-set="_mkey"]').count(),1,'Entity mapping belongs in Advanced');
      assert.equal(await widget.locator('[data-update-rate],[data-card-page-view],[data-card-page-sidebar]').count(),0,'The settings of the whole app are in Settings, App');
      assert.match(await widget.locator('.grp',{has:page.locator('select[data-set="_mkey"]')}).locator('.scope').textContent(),/all card profiles/,'Entity mapping says that it applies to every profile');
      for(const title of ['Card','Vehicle data','Entity mapping','Size and margins','Airflow colours','Level colours','Notification colours','Charging records'])assert(headers.includes(title),'Advanced section missing: '+title);
      const colourLabels=await widget.locator('.sw-c span').allTextContents();assert.deepEqual(colourLabels,['Cool','Mild','Warm','Red','Orange','Yellow','Green']);
      assert.equal(colourLabels.some(n=>/[\u0370-\u03ff]/.test(n)),false,'English UI colour labels');
    }
  }
  await widget.locator('[data-tab="layout"]').click();await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').settings._tabLoading);
  console.log('PASS: direct user settings menus; technical fields only in Advanced; English colour labels.');
};
