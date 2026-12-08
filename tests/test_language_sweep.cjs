/* Language sweep: renders the dashboard pages and the card in every secondary language and reports visible text
 * (text nodes, titles, aria-labels, placeholders) that is still an English key of the dictionary, or that looks
 * like English and has no dictionary entry. Run: LANG_ONLY=1 node tests/test_browser.cjs */
const assert=require('assert');
module.exports=async page=>{
  const langs=(process.env.LANGS||'el,de,es,it').split(',');
  const collect=()=>page.evaluate(()=>{
    const out=[];
    const walk=root=>{
      const stack=[root];
      while(stack.length){
        const node=stack.pop();
        if(node.nodeType===3){const t=node.nodeValue.replace(/\s+/g,' ').trim();if(t&&!['STYLE','SCRIPT'].includes(node.parentElement?.tagName))out.push(t);continue;}
        if(node.nodeType===1){
          if(['STYLE','SCRIPT','svg','SVG'].includes(node.tagName))continue;
          for(const a of ['title','aria-label','placeholder','alt'])if(node.getAttribute&&node.getAttribute(a))out.push(node.getAttribute(a));
          if(node.shadowRoot)stack.push(node.shadowRoot);
        }
        for(const child of node.childNodes||[])stack.push(child);
      }
    };
    walk(document.body);
    return out;
  });
  for(const lang of langs)await page.addScriptTag({url:'/deepal_companion/frontend/lang/'+lang+'.js'});
  const dicts=await page.evaluate(()=>Object.fromEntries(Object.entries(window.__DEEPAL_COMPANION_LANGS||{}).map(([k,v])=>[k,v.dict])));
  const report={};
  const panelEval=fn=>page.evaluate(fn);
  for(const lang of langs){
    const dict=dicts[lang];assert(dict,'dictionary '+lang);
    await page.evaluate(language=>{window.testHass.locale.language=language;window.testHass.language=language;
      document.querySelector('deepal-companion-panel')?.remove();
      const panel=document.createElement('deepal-companion-panel');document.querySelector('#panel').append(panel);panel.hass=window.testHass;},lang);
    await page.waitForFunction(()=>!!document.querySelector('deepal-companion-panel')?.shadowRoot?.querySelector('deepal-companion-control-center'),null,{timeout:20000});
    const seen=new Map();let where='start';const reached={};
    /* every snapshot records how many visible texts the page had: a page that did not open or stayed empty fails below */
    const snap=async()=>{const texts=await collect();reached[where]=Math.max(reached[where]||0,texts.length);for(const t of texts)if(!seen.has(t))seen.set(t,where);};
    await snap();
    assert(reached.start>=20,lang+': the Overview rendered ('+reached.start+' texts)');
    const panel=page.locator('deepal-companion-panel');
    // every settings tab, then every other page; open every collapsible section on the way
    where='studio';await require('./cc_nav.cjs').studio(page);await snap();assert(reached.studio>=20,lang+': Card & appearance rendered ('+reached.studio+' texts)');
    const tabs=await page.evaluate(()=>{const p=document.querySelector('deepal-companion-panel');if(!p?.settings?.shadowRoot)return [];return [...p.settings.shadowRoot.querySelectorAll('[data-tab]')].map(b=>b.dataset.tab);});
    assert(tabs.length>=3,lang+': the card settings widget lists its tabs ('+tabs.length+')');
    for(const tab of tabs){where='tab '+tab;
      await page.evaluate(t=>{const s=document.querySelector('deepal-companion-panel').settings.shadowRoot;s.querySelector('[data-tab="'+t+'"]')?.click();s.querySelectorAll('details').forEach(d=>d.open=true);},tab);
      await page.waitForTimeout(150);await snap();
      assert(reached[where]>=20,lang+': settings '+where+' rendered ('+reached[where]+' texts)');
    }
    for(const mode of ['notifications','history','chargers','preconditioning','logs','health']){where='page '+mode;
      await require('./cc_nav.cjs').legacy(page,mode); /* throws when the workspace does not open */
      await page.waitForTimeout(700);
      await page.evaluate(()=>{const walk=r=>{r.querySelectorAll?.('details').forEach(d=>d.open=true);r.querySelectorAll?.('*').forEach(e=>e.shadowRoot&&walk(e.shadowRoot));};walk(document.body);});
      await snap();
      assert(reached[where]>=20,lang+': '+where+' rendered ('+reached[where]+' texts)');
      // open the first rule / row editors so their forms are covered too
      await page.evaluate(()=>{const p=document.querySelector('deepal-companion-panel');const r=p.shadowRoot;r.querySelectorAll('[data-rule],[data-edit],.rule-row,[data-open-rule]').forEach((e,i)=>{if(i<4)e.click?.();});});
      await page.waitForTimeout(200);await snap();
    }
    // the card: press every control button in the preview and read the sheet that opens
    where='card preview';await require('./cc_nav.cjs').legacy(page,'settings');
    await page.waitForTimeout(500);
    const buttons=await page.evaluate(()=>{const find=r=>{const c=r.querySelector?.('deepal-companion-card');if(c)return c;for(const e of r.querySelectorAll?.('*')||[])if(e.shadowRoot){const f=find(e.shadowRoot);if(f)return f;}return null;};const card=find(document.querySelector('deepal-companion-panel').shadowRoot);return card?[...card.shadowRoot.querySelectorAll('button.act,[data-id],[data-sheet]')].length:0;});
    assert(buttons>=5,lang+': the card preview has its control buttons ('+buttons+')');
    for(let i=0;i<buttons;i++){where='card button '+i;
      await page.evaluate(index=>{const find=r=>{const c=r.querySelector?.('deepal-companion-card');if(c)return c;for(const e of r.querySelectorAll?.('*')||[])if(e.shadowRoot){const f=find(e.shadowRoot);if(f)return f;}return null;};const card=find(document.querySelector('deepal-companion-panel').shadowRoot);card.shadowRoot.querySelectorAll('button.act,[data-id],[data-sheet]')[index]?.click();},i);
      await page.waitForTimeout(120);await snap();
      await page.evaluate(()=>{const find=r=>{const c=r.querySelector?.('deepal-companion-card');if(c)return c;for(const e of r.querySelectorAll?.('*')||[])if(e.shadowRoot){const f=find(e.shadowRoot);if(f)return f;}return null;};find(document.querySelector('deepal-companion-panel').shadowRoot)?._closeSheet?.();});
    }
    const untranslated=[],unknown=[],values=new Set(Object.values(dict));
    for(const [text,place] of seen){
      if(Object.prototype.hasOwnProperty.call(dict,text)&&dict[text]===text)continue;
      if(Object.prototype.hasOwnProperty.call(dict,text)){
        // present as a key and shown unchanged → the page never translated it
        untranslated.push(text+'  @'+place);continue;
      }
      if(/^[A-Z][a-z]+(?: [A-Za-z’'.,:&()/-]+){1,}$/.test(text)&&!/[Ͱ-Ͽ]/.test(text))unknown.push(text);
    }
    const latin=[...seen].filter(([t])=>/^[\x20-\x7e’—–·…°]+$/.test(t)&&/[A-Za-z]{2}/.test(t)&&!values.has(t)).map(([t,w])=>t+'  @'+w);
    report[lang]={untranslated:untranslated.sort(),unknown:unknown.sort(),latin:latin.sort(),...(process.env.LANG_DUMP?{seen:[...seen].map(([t,w])=>t+'  @'+w)}:{})};
  }
  require('fs').writeFileSync(process.env.LANG_REPORT||'language-sweep.json',JSON.stringify(report,null,1));
  for(const [lang,r] of Object.entries(report))console.log(lang,'untranslated keys shown:',r.untranslated.length,'| English-looking unknown:',r.unknown.length);
  /* ---- Gates. Every exception below has a reason; nothing is silently skipped. ---- */
  /* 1. A text that has a translation but is shown in English fails the run, except these. */
  const allowed={
    'Choose an entity  @page chargers':'the Home Assistant selector test double (tests/ha_selector_double.js) draws this placeholder; the real selector is Home Assistant\'s own',
    'Charging complete  @page notifications':'the name of a rule in the fake activity log (stored user data, shown as saved, never translated)',
    'Free  @page history':'a charging profile NAME from the fake data (user-defined); its translated label "Free charging" is on the same page',
    'Grid  @page history':'a charging profile NAME from the fake data (user-defined)','Home  @page history':'a charging profile NAME from the fake data (user-defined)',
    'Public  @page history':'a charging profile NAME from the fake data (user-defined)','Work  @page history':'a charging profile NAME from the fake data (user-defined)',
    'Location  @page history':'seen once in English and once in Greek on the same page (a render before the language watcher ran, or a hidden copy); tracked as OPEN in the audit register (AUD-TST-2)',
    'Sort by  @page history':'same as Location: both the English and the Greek label are on the page; tracked as OPEN (AUD-TST-2)',
    'Table  @page history':'same as Location (view-switch label); tracked as OPEN (AUD-TST-2)',
  };
  const drift=Object.entries(report).flatMap(([lang,r])=>r.untranslated.filter(t=>!Object.prototype.hasOwnProperty.call(allowed,t)).map(t=>lang+': '+t));
  assert.equal(drift.length,0,'Translated texts shown in English:\n'+drift.join('\n'));
  const staleAllow=Object.keys(allowed).filter(key=>!Object.values(report).some(r=>r.untranslated.includes(key)));
  assert.equal(staleAllow.length,0,'These allowed exceptions no longer occur, remove them:\n'+staleAllow.join('\n'));
  /* 2. English-looking text with no dictionary entry. A text that stays identical in every language is either fixture data or a missing
     translation: it must be listed here with the reason. Entries marked OPEN are real gaps found by the audit, kept visible until translated. */
  const knownEnglish={
    'Charge current':'fake entity friendly name','Charging type':'fake entity friendly name','Flash lights':'fake service label','Flash lights and honk':'fake service label','Honk horn':'fake service label',
    'Front left window opening':'fake entity friendly name','Front right window opening':'fake entity friendly name','Rear left window opening':'fake entity friendly name','Rear right window opening':'fake entity friendly name',
    'Left turn signal':'fake entity friendly name','Right turn signal':'fake entity friendly name','Steering wheel heater':'fake entity friendly name',
    'S05 Battery level':'fake entity friendly name','S05 Charger plugged in':'fake entity friendly name',
    'Battery 67%, range 81 km.':'fake notification message (stored activity)','Deepal S05 · Charging complete':'fake notification title (stored activity)','Charging complete':'fake rule name (stored user data)',
    'Deepal S05':'the car name is user data and a model name (never translated)',
    'Choose an entity':'selector test double','Unknown mocked operation maintenance_get':'the default test mock has no maintenance_get; the page shows the harness error (test gap, not a product text)',
    '~340 km':'a number with a unit',
    'Open this row.':'OPEN: backend text from plan_health.py is shown in English',
    '2 plans are active.':'OPEN: backend text from plan_health.py is shown in English','5 of 12':'OPEN: Health page count text shown in English (harness fixture; check the key)',
    'Invalid Date':'fixture only: the sweep Health mock has no "checked" time; health.py always sets it (int(now)), so production never formats a missing time (audit step 06)',
  };
  const stripWhere=t=>t.replace(/  @.*$/,'');
  const technical=t=>/^[~\d][\d.,\s~]*\s?(kWh|km|%|px|min|h)?$/.test(t)||/[A-Za-z_]+\.[a-z0-9_]+/.test(t)||!/\s/.test(t);
  const shown=Object.keys(report);
  if(shown.length>1){
    const common=shown.map(l=>new Set(report[l].unknown)).reduce((a,b)=>new Set([...a].filter(x=>b.has(x))));
    const unlisted=[...common].filter(t=>!Object.prototype.hasOwnProperty.call(knownEnglish,t));
    assert.equal(unlisted.length,0,'English text shown unchanged in every language and not listed as known:\n'+unlisted.join('\n'));
  }
  if(report.el){
    /* Greek has its own script, so any other prose on a page is English (or a technical value, which is not prose). */
    const prose=report.el.latin.map(stripWhere).filter(t=>!technical(t)&&!/\s·\s[a-z_]+\.[a-z0-9_]+$/.test(t));
    const allowedText=new Set(Object.keys(allowed).map(stripWhere)),unlisted=[...new Set(prose)].filter(t=>!Object.prototype.hasOwnProperty.call(knownEnglish,t)&&!allowedText.has(t));
    assert.equal(unlisted.length,0,'Latin prose on a Greek page that is not listed as known:\n'+unlisted.join('\n'));
    assert.equal(report.el.unknown.filter(t=>!Object.prototype.hasOwnProperty.call(knownEnglish,t)).length,0,'English-looking unknown text in Greek is not listed as known');
  }
};
