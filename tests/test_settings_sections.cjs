const assert=require('assert');
/* Regression test for the collapsible settings sections (DeepalS05Settings._render in source/card.js).
   Default: every section of every tab is closed (empty storage). A click on a header toggles it without a re-render
   and saves the state of the tab's sections in this browser. "all" opens everything. A closed section keeps its controls
   in the DOM. Restores the "all" storage value that tests/test_browser.cjs relies on. */
/* The build renames the deepal-s05 prefix to deepal-companion, so the shipped card stores its state under this key. */
const KEY='deepal-companion-settings-sections';
module.exports=async page=>{
  await require('./cc_nav.cjs').studio(page);
  const widget=page.locator('deepal-companion-panel').locator('deepal-companion-settings');
  const setTab=async tab=>{
    await page.evaluate(t=>document.querySelector('deepal-companion-panel').settings._setTab(t),tab);
    await page.waitForFunction(()=>!document.querySelector('deepal-companion-panel').settings._tabLoading);
  };
  const rerender=()=>page.evaluate(()=>document.querySelector('deepal-companion-panel').settings._render());
  const sections=()=>page.evaluate(()=>[...document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelectorAll('.grp')].map(s=>{
    const h=s.querySelector(':scope > .gh');
    return {sec:s.dataset.sec,closed:s.classList.contains('cl'),aria:h?h.getAttribute('aria-expanded'):null,badge:s.querySelector('.gn')?.textContent.trim()??null,tag:h?h.tagName:null};
  }));
  const stored=()=>page.evaluate(k=>localStorage.getItem(k),KEY);
  const find=(list,id)=>{const s=list.find(x=>x.sec===id);assert(s,'Missing section '+id);return s;};
  const assertState=(s,open,label)=>{
    assert.equal(s.closed,!open,label+': "cl" class should be '+(!open)+' (sec '+s.sec+')');
    assert.equal(s.aria,String(open),label+': aria-expanded should be '+open+' (sec '+s.sec+')');
  };
  /* Level and Airflow colours are Advanced sections now (the Appearance tab has Style, Car image and Car View, Messages). */
  const level='advanced:Level colours', air='advanced:Airflow colours';
  try{
    /* 0. Regression: with empty storage, every section of every tab starts closed. */
    const tabKeys=await page.evaluate(()=>[...document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelectorAll('[data-tab]')].map(b=>b.dataset.tab));
    assert(tabKeys.length>=5,'Settings tabs not found: '+tabKeys.join(', '));
    let checked=0;
    for(const tab of tabKeys){
      await setTab(tab);
      await page.evaluate(k=>localStorage.removeItem(k),KEY);
      await rerender();
      const all=await sections();
      checked+=all.length;
      const bare=await page.evaluate(()=>[...document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelectorAll('.grp')].filter(g=>{const i=g.querySelector(':scope > .gh > .gi > svg');return !i||(i.innerHTML.includes('M12 7.9h.01')&&g.dataset.sec!=='layout:Info');}).map(g=>g.dataset.sec));
      assert.deepEqual(bare,[],tab+': every settings section shows its own icon (a missing one falls back to the info icon)');
      const open=all.filter(s=>!s.closed||s.aria!=='false').map(s=>s.sec);
      assert.deepEqual(open,[],tab+': no settings section may start open with empty storage');
    }
    assert(checked>=10,'Too few settings sections checked on every tab: '+checked);

    /* 1. Defaults: no stored state, every section closed. Appearance: Style, Car image and Car View and Messages closed. */
    await setTab('look');
    await page.evaluate(k=>localStorage.removeItem(k),KEY);
    await rerender();
    let list=await sections();
    assert.deepEqual(list.map(s=>s.sec),['look:Style','look:Car image and Car View','look:Messages'],'Appearance sections');
    list.forEach(s=>assertState(s,false,'default Appearance'));
    assert.equal(find(list,'look:Style').badge,null,'Style shows no basic controls (the tile icon colour settings were removed)');
    assert.equal(find(list,'look:Messages').badge,'4','Messages should show 4 controls');

    /* 1b. Advanced: every section closed. The colour sections say what they are for instead of showing a count, and keep their controls in the DOM. */
    await setTab('advanced');
    await page.evaluate(k=>localStorage.removeItem(k),KEY);
    await rerender();
    list=await sections();
    assert(list.length>=3,'Advanced should have at least three sections, found '+list.length);
    list.forEach(s=>assertState(s,false,'default Advanced'));
    assert.equal(find(list,level).badge,null,'Level colours shows no count');
    assert.equal(find(list,air).badge,null,'Airflow colours shows no count');
    assert.deepEqual(await page.evaluate(ids=>ids.map(sec=>document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelector('[data-sec="'+sec+'"] > .gh small')?.textContent),[level,air]),['Battery and fuel thresholds','Climate temperature ranges'],'The colour sections describe themselves in the header');
    const inside=await page.evaluate(sec=>{
      const s=document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelector('[data-sec="'+sec+'"]');
      const n=s&&s.querySelector('[data-set="lvl_red"]');
      return {present:!!n,visible:!!n&&n.getClientRects().length>0,closed:!!s&&s.classList.contains('cl')};
    },level);
    assert(inside.present,'A closed section must keep its controls in the DOM (lvl_red not found in Level colours)');
    assert.equal(find(list,level).closed,true,'Level colours should start closed');
    assert.equal(inside.visible,false,'Controls of a closed section must be hidden');

    /* 2. Clicking a closed header opens it; the choice persists across re-render and tab switches; a second click closes it. */
    const untouched=list.find(s=>s.closed&&s.sec!==level).sec;
    await widget.locator('[data-sec="'+level+'"] > .gh').click();
    list=await sections();
    assertState(find(list,level),true,'after click');
    assertState(find(list,untouched),false,'untouched section after click');
    const saved=JSON.parse(await stored());
    assert.equal(saved[level],true,'Opened state must be saved');
    assert.equal(saved[untouched],false,'Closed state of an untouched section must be saved');
    await rerender();
    list=await sections();
    assertState(find(list,level),true,'after re-render');
    assertState(find(list,untouched),false,'untouched after re-render');
    await setTab('controls');
    await setTab('advanced');
    list=await sections();
    assertState(find(list,level),true,'after switching tab and back');
    assertState(find(list,untouched),false,'untouched after switching tab and back');
    await widget.locator('[data-sec="'+level+'"] > .gh').click();
    list=await sections();
    assertState(find(list,level),false,'after second click');
    assert.equal(JSON.parse(await stored())[level],false,'Closed state must be saved');

    /* 3. "all" opens every section. */
    await page.evaluate(k=>localStorage.setItem(k,JSON.stringify('all')),KEY);
    await rerender();
    list=await sections();
    assert(list.length>=3,'Appearance sections missing after "all"');
    assert.equal(list.filter(s=>s.closed).length,0,'"all" must open every section; closed: '+list.filter(s=>s.closed).map(s=>s.sec).join(', '));
    list.forEach(s=>assert.equal(s.aria,'true','"all": aria-expanded should be true (sec '+s.sec+')'));

    /* 3b. One real badge per tab, read from the page: the number of controls in that section. */
    const badges={layout:['layout:Sections','12'] /* 12 with the Valet line, the Refuelling strip of this plug-in hybrid fixture and Vehicle location */,look:['look:Messages','4'],controls:['controls:Button behaviour','11'],charge:['charge:Charging on the card','2'],vehicle:['vehicle:Vehicle setup','6'],advanced:['advanced:Size and margins','5']};
    for(const [tab,[sec,badge]]of Object.entries(badges)){
      await setTab(tab);
      await rerender();
      list=await sections();
      assert.equal(find(list,sec).badge,badge,tab+': '+sec+' should show '+badge+' controls');
      if(tab==='controls')assert.equal(find(list,'controls:Climate').badge,null,'one control, the Climate tile, needs no count');
    }

    /* 3c. Sections joined into one keep their own names: the confirmation tiles must not look like part of the waiting effect. */
    await setTab('controls');
    await rerender();
    const joined=await page.evaluate(()=>{
      const el=document.querySelector('deepal-companion-panel').settings,c=el._cfg||el.cfg,group=el.shadowRoot.querySelector('[data-conf]').closest('.gb'),tile=group.querySelector('[data-conf]');
      const heads=[...group.querySelectorAll('h5')].filter(h=>h.compareDocumentPosition(tile)&Node.DOCUMENT_POSITION_FOLLOWING);
      const lost=[],plain=h=>{const d=document.createElement('div');d.innerHTML=h;return d.textContent.replace(/\s+/g,' ').trim();};
      for(const [tab,fn]of [['layout',el._tabLayout],['look',el._tabLook],['controls',el._tabControls],['charge',el._tabCharge],['vehicle',el._tabVehicle]]){
        const raw=fn.call(el,c),all=plain(el._arrange(tab,raw)+el._tabAdvanced(c)),seen=new Set();
        const first=new Set(['Theme colour','Car image (hero)','Waiting effect','Charging details','Card','Tank','Photos (hero & dashboard)','Image size and space','Charging reminder']); /* these open their joined section */
        for(const x of el._secSplit(raw).secs){const t=plain(x.title);if(!first.has(t)&&!all.includes(t))lost.push(tab+': '+t);}
      }
      return {head:heads.at(-1)?.textContent.trim(),lost};
    });
    assert.deepEqual(joined,{head:'Ask for confirmation',lost:[]},'joined sections must keep their names');

    /* 3d. Number fields: named after their row, with their limits. A value outside them, or two tyre limits in the wrong
       order, is explained and not saved; the corrected pair is saved together. */
    const typed=(key,value)=>page.evaluate(([key,value])=>{
      const w=document.querySelector('deepal-companion-panel').settings,sr=w.shadowRoot,el=sr.querySelector('input[data-set="'+key+'"]'),keep=w.onPatch,sent=[];
      w.onPatch=p=>sent.push(p);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true,composed:true}));w.onPatch=keep;
      const err=sr.querySelector('[id^="numerr-"]');return {sent,error:err?.textContent||'',invalid:el.getAttribute('aria-invalid')};
    },[key,value]);
    await page.evaluate(()=>{const w=document.querySelector('deepal-companion-panel').settings;window.numbersCfg=w._cfg;w._cfg={...w._cfg,tire_check:'limits',tire_unit:'bar',tire_min:2,tire_max:3.5,charge_prompt_recent:10,battery_kwh:0};});
    await setTab('vehicle');
    let answer=await typed('tire_min','4');
    assert.deepEqual([answer.sent,answer.invalid],[[],'true'],'a minimum above the maximum is not saved');assert.match(answer.error,/minimum must be lower/);
    answer=await typed('tire_max','5');
    assert.deepEqual([answer.sent,answer.error],[[{tire_min:4,tire_max:5}],''],'the pair is saved once it is in order');
    answer=await typed('tire_max','36');assert.deepEqual(answer.sent,[],'a pressure in the wrong unit is not saved');assert.match(answer.error,/0\.5 .*6/);
    answer=await typed('battery_kwh','900');assert.deepEqual(answer.sent,[]);assert.match(answer.error,/0 .*500/);
    await rerender();
    answer=await typed('battery_kwh','66.8');assert.deepEqual([answer.sent,answer.error],[[{battery_kwh:66.8}],''],'a valid capacity is saved');
    await page.evaluate(()=>{const w=document.querySelector('deepal-companion-panel').settings;w._cfg={...w._cfg,tire_unit:'psi'};w._render();});
    answer=await typed('tire_min','32');assert.deepEqual(answer.sent,[{tire_min:2.206}],'psi is stored in bar; the untouched maximum keeps its stored value');
    await setTab('advanced');
    const step=await page.evaluate(()=>{const s=document.querySelector('deepal-companion-panel').settings.shadowRoot.querySelector('[data-set="charge_prompt_recent"]');return {name:s.getAttribute('aria-label'),min:s.min,max:s.max,buttons:[...s.parentElement.querySelectorAll('button')].map(b=>b.getAttribute('aria-label'))};});
    assert.deepEqual(step,{name:'Recent charges checked for the reminder',min:'1',max:'20',buttons:['Decrease Recent charges checked for the reminder','Increase Recent charges checked for the reminder']},'a stepper is named after its row');
    answer=await typed('charge_prompt_recent','50');assert.deepEqual(answer.sent,[]);assert.match(answer.error,/1 .*20/);
    await page.evaluate(()=>{const w=document.querySelector('deepal-companion-panel').settings;w._cfg=window.numbersCfg;delete window.numbersCfg;w._render();});

    /* 3e. Move and delete buttons are named after their row and have a 44 px tap area around the small visual button. */
    await page.evaluate(()=>{const w=document.querySelector('deepal-companion-panel').settings;window.moveCfg=w._cfg;w._cfg={...w._cfg,info_custom:[{entity:'sensor.is_move',label:'Tyre FL',icon:'tire'}]};});
    await setTab('layout');
    await rerender();
    const moves=await page.evaluate(()=>{
      const sr=document.querySelector('deepal-companion-panel').settings.shadowRoot;
      const row=sr.querySelector('.row[data-id="hero"]');
      const cust=sr.querySelector('.custom-entity-header');cust.scrollIntoView({block:'center'});
      const btns=[...cust.querySelectorAll('.mv')],b=btns[0],r=b.getBoundingClientRect(),side=Math.round(r.width/2);
      const hit=[[-side-5,0],[side+5,0],[0,-side-5],[0,side+5]].map(([dx,dy])=>{const e=sr.elementFromPoint(r.left+r.width/2+dx,r.top+r.height/2+dy);return !!e&&(e===b||b.contains(e));});
      return {names:row?[...row.querySelectorAll('.mv')].map(x=>x.getAttribute('aria-label')):null,custom:btns.map(x=>x.getAttribute('aria-label')),hit,w:Math.round(r.width)};
    });
    assert.deepEqual(moves.names,['Move Vehicle image up','Move Vehicle image down'],'the move buttons say which row they move');
    assert.deepEqual(moves.custom,['Move Tyre FL up','Move Tyre FL down','Delete Tyre FL'],'custom rows name their move and delete buttons');
    assert.deepEqual(moves.hit,[true,true,true,true],'a tap just outside the small move button still reaches it (44 px area around '+moves.w+' px)');
    await page.evaluate(()=>{const w=document.querySelector('deepal-companion-panel').settings;w._cfg=window.moveCfg;delete window.moveCfg;w._render();});

    /* 4. Controls and Vehicle tabs render headers as buttons; Enter and Space toggle them from the keyboard. */
    await page.evaluate(k=>localStorage.removeItem(k),KEY);
    for(const tab of ['controls','vehicle']){
      await setTab(tab);
      await rerender();
      list=await sections();
      assert(list.length>=1,tab+': no sections rendered');
      assert.equal(list.filter(s=>s.tag==='BUTTON').length,list.length,tab+': every section header must be a button');
      const first=widget.locator('.grp > .gh').first();
      const before=await first.getAttribute('aria-expanded');
      await first.focus();
      await page.keyboard.press('Enter');
      const afterEnter=await first.getAttribute('aria-expanded');
      assert.notEqual(afterEnter,before,tab+': Enter must toggle the focused header');
      await page.keyboard.press('Space');
      const afterSpace=await first.getAttribute('aria-expanded');
      assert.equal(afterSpace,before,tab+': Space must toggle the focused header back');
    }

    /* Data that arrives late redraws the page only after an open list closes, and names from Home Assistant stay as they are. */
    await setTab('controls');
    await page.evaluate(k=>localStorage.setItem(k,JSON.stringify('all')),KEY);
    await rerender();
    const late=await page.evaluate(async()=>{
      const el=document.querySelector('deepal-companion-panel').settings,pause=ms=>new Promise(r=>setTimeout(r,ms));
      const label=document.createElement('label');label.dataset.haName='';label.innerHTML='<select><option value="a">Auto</option><option value="b">B</option></select>';
      el.shadowRoot.append(label);window.__DEEPAL_COMPANION_UI.enhanceChoices(el.shadowRoot,el._hass);
      const list=label.querySelector('deepal-companion-choice');let drawn=0;const render=el._render;el._render=()=>{drawn++;};
      try{label.scrollIntoView({block:'center',behavior:'instant'});await pause(300); /* a page that still scrolls closes an open list, by design */list.button.click();el._renderLate();el._renderLate();await pause(100);const open=drawn;list.close(true);await pause(100);return {open,closed:drawn,name:list.options[0].label,marked:'haName' in list.menu.dataset};}
      finally{el._render=render;label.remove();}
    });
    assert.deepEqual(late,{open:0,closed:1,name:'Auto',marked:true},'an open list must survive late data');
  }finally{
    /* Later tests expect every section open. */
    await page.evaluate(k=>localStorage.setItem(k,JSON.stringify('all')),KEY);
  }
  console.log('PASS: settings sections default open/closed, toggle and persist, "all", keyboard on Controls and Vehicle.');
};
