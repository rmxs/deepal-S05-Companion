/* Charger Setup (Control Center): which charger, how charging stops, and whether Companion only tells or really stops it.
   Three steps, one open at a time, each closed step saying what was chosen; the optional sensors are folded below. Every
   choice saves at once (the app's settings contract). The charging target has its own editor; here it is only read, for the
   status line and the hint. Drawn with the shared design kit (window.__DEEPAL_COMPANION_UI.kit). */
const REFRESH_MS=15000;
const UI=()=>window.__DEEPAL_COMPANION_UI;
const styles=`
.cl{container-type:inline-size;min-width:0;color:var(--ds-fg,var(--primary-text-color));font-size:13px}
.cl .cl-box{gap:12px}
.cl .cl-body{gap:14px;padding-top:2px}
.cl .cl-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px;min-width:0;align-items:start}
.cl .cl-grid>[data-r=device]{grid-column:1/-1}
.cl .cl-row{display:grid;gap:6px;min-width:0}
/* the label row: the label on the left, the live value of the chosen entity on the right, on one baseline */
.cl .cl-lh{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 8px;min-height:16px;min-width:0}
.cl .cl-lh>label{display:block;flex:0 1 auto;min-width:0;max-width:100%;margin:0;padding:0;line-height:16px;font-size:12px;overflow-wrap:anywhere;color:var(--ds-fg2,var(--secondary-text-color))}
.cl .cl-val{flex:0 1 auto;min-width:0;max-width:100%;margin:0;padding:0;line-height:16px;font-size:12px;font-weight:600;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;color:var(--cp-accent-text,var(--cp-accent))}
.cl .cl-val[data-muted=true]{font-weight:400;color:var(--ds-fg2,var(--secondary-text-color))}
.cl select{height:44px;min-height:44px;box-sizing:border-box;width:100%;margin:0;padding:0 10px;border-radius:11px;border:1px solid var(--ds-line,var(--divider-color));background:var(--ds-card,var(--card-background-color));color:inherit;font:inherit;font-size:14px}
.cl select:focus-visible{outline:2px solid var(--cp-accent);outline-offset:2px}
.cl select:disabled{opacity:.55}
.cl .cl-pick{display:grid;gap:14px;min-width:0}
.cl .cl-test{display:grid;gap:8px;min-width:0}
.cl .cl-testmsg{text-align:center;text-wrap:balance}
.cl .cl-testmsg[data-tone=ok]{color:color-mix(in srgb,rgb(var(--ds-ok,52,211,153)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.cl .cl-testmsg[data-tone=warn]{color:color-mix(in srgb,rgb(var(--ds-warn,250,204,21)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.cl .cl-testmsg[data-tone=bad]{color:color-mix(in srgb,rgb(var(--ds-bad,248,113,113)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.cl [hidden]{display:none!important}
@container (max-width:520px){.cl .cl-grid{grid-template-columns:minmax(0,1fr)}}
`;
const PHASES={
  off:['Off','ok'],waiting:['Waiting for {0}%','info'],stopped:['Stopped at {0}%','ok'],paused:['Paused until you plug in again','warn'],
  would_stop:['Dry run: would have stopped at {0}%','info'],failed:['Could not stop the charger','bad'],unavailable:['Charger not available','warn'],no_target:['No charging target set','warn'],target_full:['Target is 100%, nothing to stop','warn']
};
export async function mountCharger(panel,stage,options={}){
  const T=(text,...args)=>{let out=panel.t(text);args.forEach((a,i)=>{out=String(out).replace('{'+i+'}',a);});return out;};
  const admin=!!panel._hass?.user?.is_admin,esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const K=UI().kit,icon=name=>'<ha-icon icon="mdi:'+name+'"></ha-icon>';
  const field=(row,id,data,live)=>'<div class="cl-row" data-r="'+row+'"><div class="cl-lh"><label for="'+id+'"></label>'+(live?'<span class="cl-val" data-val="'+row+'"></span>':'')+'</div><select id="'+id+'" data-f="'+data+'"></select></div>';
  /* one step: its line (always there) and, while it is the open one, its choices */
  const step=(key,name,body)=>'<div class="dk-list cl-step" data-step="'+key+'"><button type="button" class="dk-row cl-head" data-open="'+key+'" aria-controls="cl-body-'+key+'"><span class="dk-g" data-dk="" aria-hidden="true">'+icon(name)+'</span><span class="dk-x"><span class="cl-t"></span><small></small></span><span class="dk-v"><span class="cl-end"></span>'+K.chev()+'</span></button><div class="dk-fold cl-body" id="cl-body-'+key+'" hidden>'+body+'</div></div>';
  const host=document.createElement('div');host.className='cl';
  host.innerHTML='<style>'+(K.css||'')+styles+'</style><section class="dk cl-box">'
    +'<div class="cl-steps" role="img"></div>'
    +'<div class="dk-chips" data-r="status"><span class="dk-chip cl-chip" role="status"></span></div>'
    +step('charger','ev-station','<div class="cl-grid">'+field('device','cl-device','device_id')+field('profile','cl-profile','profile')+field('control','cl-control','control',true)+'</div><button type="button" class="dk-go" data-next="stop"></button>')
    +step('stop','stop-circle-outline','<div class="cl-row" data-r="polarity"><div class="dk-opts" role="radiogroup" data-f="on_stops"></div><p class="dk-note cl-polhint"></p><div class="cl-pick" hidden>'+field('stopopt','cl-stopopt','stop_option')+field('startopt','cl-startopt','start_option')+'</div></div>'
      +'<div class="cl-test" hidden><button type="button" class="dk-go cl-tbtn" data-quiet></button><p class="dk-note cl-testmsg" role="status"></p></div><button type="button" class="dk-go" data-next="mode"></button>')
    +step('mode','play-circle-outline','<div class="cl-mode dk"><div class="dk-seg" role="group" data-f="mode"></div><p class="dk-note cl-hint"></p></div>')
    +'<button type="button" class="dk-go cl-act" data-quiet hidden></button>'
    +step('sensors','flash-outline','<div class="cl-grid">'+field('power','cl-power','power',true)+field('energy','cl-energy','energy',true)+'</div>')
    +'</section>';
  stage.append(host);
  const q=s=>host.querySelector(s);
  let dead=false,busy=false,again=false,timer=null,liveTimer=null,testTimer=null,data=null,saving=false,pickAll=false,open=null,confirmed=false;const owner={...panel.selected};
  const uiNoun=e=>String(e||'').startsWith('lock.');
  const ctlLabel=e=>e.name&&e.name!==e.entity?e.name+' ('+e.entity+')':e.entity;
  /* the pickers list what looks like the charger's (the backend's fit flag; a list without it shows everything); the chosen
     entity always stays, and a last 'Show all…' option lists everything for that picker until another charger is chosen */
  const showAll=new Set(),ALL='__all__';
  function fitting(list,key,...keep){
    const all=list||[];if(showAll.has(key))return {list:all,more:false};
    const out=all.filter(e=>e.fit!==false||keep.includes(e.entity));return {list:out,more:out.length<all.length};
  }
  const more=r=>r.more?[[ALL,T('Show all…')]]:[];
  /* the Test stop line: running, the last result (for an hour), or why the button is off */
  const TEST_FRESH_S=3600;
  function paintTest(cfg,locked){
    const box=q('.cl-test'),btn=q('.cl-tbtn'),msg=q('.cl-testmsg'),test=data.test||null;
    box.hidden=!admin||!cfg.control||!test;if(box.hidden)return;
    const last=test.last,running=last?.result==='running',fresh=last&&last.finished&&(Number(data.now)||0)-last.finished<TEST_FRESH_S;
    btn.textContent=T('Test stop');btn.disabled=locked||running||!!test.block;
    let text='',tone='';
    if(running)text=T('Testing the stop…');
    else if(fresh&&last.result==='ok'){text='✓ '+T('Stopped in {0} s.',last.took)+' '+T(last.restarted?'Charging restarted.':'Charging could not be restarted. Companion will keep trying.');tone=last.restarted?'ok':'warn';}
    else if(fresh&&last.result==='failed'){const r=last.reason||{};text=T(r.key||'The charger did not stop',...(r.args||[]))+(last.restarted===false?' · '+T('Charging could not be restarted. Companion will keep trying.'):'');tone='bad';}
    else if(test.block_text)text=T(test.block_text);
    msg.textContent=text;msg.dataset.tone=tone;msg.hidden=!text;
  }
  /* a choice bar or a pair of choice cards: the buttons stay the same elements, so the one that was pressed keeps the focus */
  function choices(el,options,value,disabled,radio){
    const now=[...el.querySelectorAll(':scope>'+(radio?'*':'button'))]; /* without the sliding highlight */
    options.forEach(([v,label,sub],i)=>{
      const b=now[i]||el.appendChild(document.createElement('button')),on=String(v)===String(value);b.type='button';b.dataset.v=String(v);
      if(radio){b.className='dk-opt';b.setAttribute('role','radio');b.setAttribute('aria-checked',String(on));const html='<i aria-hidden="true"></i><span>'+esc(label)+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>';if(b.dataset.text!==html){b.innerHTML=html;b.dataset.text=html;}}
      else{b.textContent=label;b.setAttribute('aria-pressed',String(on));}
      b.disabled=disabled;
    });
  }
  /* The steps: which are done, which one is open (the first that is not done, until the user opens another one), and what each
     closed line says. The mode is only offered once there is something to switch. */
  const ORDER=['charger','stop','mode'];
  function paintSteps(cfg,status){
    const name=(data.devices||[]).find(d=>d.id===cfg.device_id)?.name||data.device||'',ctl=[...(data.entities||[]),...(data.all_controls||[])].find(e=>e.entity===cfg.control)?.name||cfg.control||'';
    const cmd=cfg.control?data.command:null,lock=uiNoun(cfg.control),live=cfg.mode!=='off';
    const done={charger:!!cfg.control,stop:!!cfg.control&&(live||confirmed)&&(!cmd||cmd.identified),mode:!!cfg.control&&live};
    if(open===null)open=ORDER.find(k=>!done[k])||'';
    const can={charger:true,stop:done.charger,mode:done.charger,sensors:true};if(open&&!can[open])open='charger';
    const sensors=[['power','power_sensors'],['energy','energy_sensors']].map(([k,list])=>cfg[k]&&((data[list]||[]).find(e=>e.entity===cfg[k])?.name||cfg[k])).filter(Boolean);
    const text={
      charger:['1. '+T('The charger'),name?[name,ctl&&ctl!==name?ctl:''].filter(Boolean).join(' · '):T('Choose your charger')],
      stop:['2. '+T('How does charging stop?'),!done.charger?T('Choose the charger first'):cmd?(cmd.identified?T('With “{0}”',cmd.stop):T('Choose the command')):T(stopText(lock)[cfg.on_stops?0:1])],
      mode:['3. '+T('Mode'),live?T(cfg.mode==='dry'?'Dry run':'Live ').trim():T('Trial or for real')],
      sensors:[T('Power and energy'),sensors.length?sensors.join(' · '):T('Optional sensors')]
    };
    for(const key of [...ORDER,'sensors']){
      const box=q('[data-step='+key+']'),head=box.firstElementChild,on=open===key,ok=done[key]&&!on,end=on||key==='sensors'?'':done[key]?T('Change'):can[key]?'':T('Afterwards');
      box.hidden=key==='sensors'&&!cfg.device_id;box.lastElementChild.hidden=!on;head.setAttribute('aria-expanded',String(on));head.disabled=!can[key];
      head.querySelector('.cl-t').textContent=text[key][0];head.querySelector('small').textContent=text[key][1];head.querySelector('.cl-end').textContent=end;
      const g=head.querySelector('.dk-g ha-icon'),want='mdi:'+(ok?'check':{charger:'ev-station',stop:'stop-circle-outline',mode:'play-circle-outline',sensors:'flash-outline'}[key]);if(g.getAttribute('icon')!==want)g.setAttribute('icon',want);
    }
    const at=Math.min(3,1+ORDER.findIndex(k=>!done[k]))||3,bar=q('.cl-steps');bar.innerHTML=K.steps(3,at);bar.setAttribute('aria-label',T('Step {0} of {1}',at,3));
    q('[data-r=status]').hidden=!status&&!live;
    const next=[q('[data-next=stop]'),q('[data-next=mode]')];next.forEach(b=>{b.textContent=T('Continue');});next[0].hidden=!done.charger;next[1].hidden=!!cmd&&!cmd.identified;
  }
  const stopText=lock=>lock?['When the lock locks','When the lock unlocks']:['When the switch turns on','When the switch turns off'];
  function fill(select,options,value,empty){
    const list=empty==null?[...options]:[['',empty],...options];if(value&&!options.some(([v])=>v===value))list.push([value,value]);
    select.replaceChildren(...list.map(([v,label])=>{const o=document.createElement('option');o.value=v;o.textContent=label;return o;}));select.value=value||'';
  }
  /* the live value beside a label: the chosen entity's state from the panel's Home Assistant object (the device row has none) */
  const LIVE_SELECT={control:'#cl-control',power:'#cl-power',energy:'#cl-energy'};
  function liveText(entity){
    const states=panel._hass?.states;if(!states||!entity||entity==='__other__')return null;
    const st=states[entity];if(!st)return {text:T('Unavailable'),muted:true};
    const s=String(st.state??'');
    if(s===''||s==='unavailable'||s==='unknown')return {text:T('Unavailable'),muted:true};
    const dom=entity.split('.')[0];
    if(dom==='button')return null;
    if(dom==='lock')return {text:s==='locked'?T('Locked'):s==='unlocked'?T('Unlocked'):s};
    if(dom==='switch'||dom==='input_boolean')return {text:s==='on'?T('On'):s==='off'?T('Off'):s};
    const unit=st.attributes?.unit_of_measurement;
    /* a number in the Home Assistant number format, with the sensor's own decimals */
    const num=/^-?\d+(?:\.(\d+))?$/.exec(s),d=num?.[1]?.length||0,shown=num?UI().format(panel._hass).num(Number(s),d,d):s;
    return {text:unit?shown+' '+unit:shown};
  }
  /* only the value spans change here; the selects are never rebuilt by this timer */
  function paintValues(){
    if(dead)return;
    for(const key of Object.keys(LIVE_SELECT)){
      const span=q('[data-val='+key+']');if(!span)continue;
      const row=span.closest('.cl-row'),v=q(LIVE_SELECT[key])?.value||'';
      const live=(row?.hidden||!v)?null:liveText(v);
      span.hidden=!live;span.textContent=live?live.text:'';span.dataset.muted=String(!!live?.muted);
    }
  }
  function draw(){
    if(dead||!data)return;
    /* one goal for the whole block (status and hint): the panel's charge_target once it is set, else the backend's target */
    const cfg=data.config,goal=Math.max(0,Math.min(100,Number(panel.config?.charge_target??data.target)||0)),phase=PHASES[data.phase==='no_target'&&goal>=100?'target_full':data.phase]||PHASES.off,chip=q('.cl-chip');
    chip.textContent=T(phase[0],goal);chip.dataset.dk=phase[1];chip.toggleAttribute('data-tone',phase[1]==='warn'||phase[1]==='bad');
    q('label[for=cl-device]').textContent=T('Charger device');q('label[for=cl-control]').textContent=T('Stop control');
    q('label[for=cl-power]').textContent=T('Power sensor (optional)');q('label[for=cl-energy]').textContent=T('Energy sensor (optional)');
    const locked=!admin||saving;
    const devSel=q('#cl-device');fill(devSel,(data.devices||[]).map(d=>[d.id,d.name]),cfg.device_id,T('Choose your charger'));devSel.disabled=locked;
    const profRow=q('[data-r=profile]'),profSel=q('#cl-profile');
    q('label[for=cl-profile]').textContent=T('Charger type');
    fill(profSel,[['auto',T('Auto (switch or lock)')],['feyree',T('Feyree (Tuya Local)')]],cfg.profile||'auto',null);profSel.disabled=locked;profRow.hidden=!cfg.device_id;
    const ctlRow=q('[data-r=control]'),polRow=q('[data-r=polarity]'),powRow=q('[data-r=power]'),enRow=q('[data-r=energy]');
    ctlRow.hidden=!cfg.device_id;powRow.hidden=!cfg.device_id;enRow.hidden=!cfg.device_id;polRow.hidden=!cfg.control;
    /* the device's own controls, or every lock, switch and input_boolean once 'Choose another...' is picked or the control is not on this device */
    const deviceCtls=data.entities||[],wide=pickAll||(!!cfg.control&&!deviceCtls.some(e=>e.entity===cfg.control));
    const ctlSel=q('#cl-control');
    const wideCtls=fitting(data.all_controls,'control',cfg.control),ownCtls=deviceCtls.filter(e=>e.fit!==false||e.entity===cfg.control);
    fill(ctlSel,wide?[...wideCtls.list.map(e=>[e.entity,ctlLabel(e)]),...more(wideCtls)]:[...ownCtls.map(e=>[e.entity,e.name]),['__other__',T('Choose another…')]],cfg.control,T('Choose the control'));ctlSel.disabled=locked;
    const powSel=q('#cl-power'),enSel=q('#cl-energy'),pows=fitting(data.power_sensors,'power',cfg.power);
    fill(powSel,[...pows.list.map(e=>[e.entity,e.name]),...more(pows)],cfg.power,T('None / not used'));powSel.disabled=locked;
    fill(enSel,(data.energy_sensors||[]).map(e=>[e.entity,e.name]),cfg.energy,T('None / not used'));enSel.disabled=locked;
    const lock=uiNoun(cfg.control);
    q('.cl-polhint').textContent=data.control_guess?T('Companion guessed this from the names. Check that this position stops charging.'):'';
    const words=stopText(lock);q('[data-f=on_stops]').setAttribute('aria-label',T('How does charging stop?'));
    choices(q('[data-f=on_stops]'),[[false,T(words[1]),T(lock?'Unlocking it ends the charge':'For example the power switch of the charger')],[true,T(words[0]),T(lock?'The lock blocks the charge':'For example a switch that pauses the charge')]],String(!!cfg.on_stops),locked,true);
    /* a select or button control: the polarity row becomes one read-only line (or, only when the commands were not identified, two pickers) */
    const cmd=cfg.control?data.command:null,pick=q('.cl-pick');
    q('[data-f=on_stops]').hidden=!!cmd;pick.hidden=!cmd||cmd.identified;
    if(cmd){
      q('.cl-polhint').hidden=!cmd.identified;
      if(cmd.identified)q('.cl-polhint').textContent=T('Stops with “{0}” · restarts with “{1}”',cmd.stop,cmd.start);
      else{
        const btn=cmd.kind==='button',btns=fitting(cmd.buttons,'cmd',cfg.control,cfg.start_button),list=btn?[...btns.list.map(e=>[e.entity,e.name]),...more(btns)]:(cmd.options||[]).map(o=>[o,o]);
        q('label[for=cl-stopopt]').textContent=T('Stop command');q('label[for=cl-startopt]').textContent=T('Start command');
        const a=q('#cl-stopopt'),b=q('#cl-startopt');
        fill(a,list,btn?cfg.control:cfg.stop_option,T('Choose the command'));fill(b,list,btn?cfg.start_button:cfg.start_option,T('Choose the command'));a.disabled=b.disabled=locked;
      }
    }else q('.cl-polhint').hidden=!data.control_guess;
    q('[data-f=mode]').setAttribute('aria-label',T('Mode'));
    choices(q('[data-f=mode]'),[['off',T('Off')],['dry',T('Dry run')],['live',T('Live ').trim()]],cfg.mode,locked||!cfg.control);
    q('.cl-hint').textContent=goal>=100?T('A limit at 100% does nothing. Choose a lower target.'):goal>0?(cfg.mode==='live'?T('Charging stops at {0}%. The card shows the same target.',goal):T('Dry run only tells you what it would do. The card shows the same target.')):T('Choose where charging should stop.');
    paintValues();
    paintTest(cfg,locked);
    const act=q('.cl-act');act.hidden=!(admin&&data.phase==='stopped');act.textContent=T('Charge anyway');act.disabled=saving;
    paintSteps(cfg,data.phase&&data.phase!=='off');
  }
  async function load(){
    if(dead)return;if(busy){again=true;return;}busy=true;
    try{data=await panel.request('charger_limit_get',{},owner);if(!dead&&!saving){if(q('select:focus')){paintValues();paintTest(data.config,!admin||saving);}else draw();}}
    catch(error){if(!dead){q('[data-r=status]').hidden=false;q('.cl-chip').textContent=/Unknown Companion operation/i.test(error.message||'')?T('Restart Home Assistant to load the updated Companion backend.'):(window.__DEEPAL_COMPANION_UI.tError(error.message)||String(error));}}
    finally{busy=false;if(!dead&&again){again=false;load();}follow();}
  }
  /* while a stop test runs, ask every 2 s so its result shows as soon as it is known */
  const TEST_POLL_MS=2000;
  function follow(){
    if(dead||testTimer||data?.test?.last?.result!=='running')return;
    testTimer=setTimeout(()=>{testTimer=null;load();},TEST_POLL_MS);
  }
  async function runTest(){
    const UI=window.__DEEPAL_COMPANION_UI,title=T('Test stop'),text=T('This stops charging now to test the settings, then starts it again.');
    const ok=await (UI.confirm?UI.confirm(title,text,title):UI.confirmDialog(host,title,text,title));
    if(!ok||dead)return;
    saving=true;draw();
    try{const result=await panel.request('charger_limit_test',{},owner);data={...data,...result};}
    catch(error){panel.status?.(window.__DEEPAL_COMPANION_UI?.tError?.(error.message)||error.message||String(error),'error');}
    finally{saving=false;if(!dead){draw();follow();}}
  }
  async function save(value){
    if(!admin||dead)return;saving=true;draw();panel.status?.(T('Saving…'),'info');
    try{const result=await panel.request('charger_limit_set',{value},owner);data={...data,...result};panel.status?.(T('Saved'),'success');}
    catch(error){panel.status?.(error.message||String(error),'error');}
    finally{saving=false;if(!dead){draw();load();}}
  }
  host.addEventListener('change',event=>{
    const f=event.target.dataset?.f,v=event.target.value||null;
    if(v===ALL){showAll.add(f==='stop_option'||f==='start_option'?'cmd':f);draw();return;}
    if(f==='device_id'){pickAll=false;showAll.clear();save({device_id:v});}
    else if(f==='control'){if(v==='__other__'){pickAll=true;draw();return;}save({control:v});}
    else if(f==='profile')save({profile:v});
    else if(f==='stop_option'||f==='start_option'){const k=data?.command?.kind==='button'?(f==='stop_option'?'control':'start_button'):f;save({[k]:v});}
    else if(f==='power')save({power:v});
    else if(f==='energy')save({energy:v});
  });
  host.addEventListener('click',async event=>{
    const b=event.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.open){open=open===b.dataset.open?'':b.dataset.open;draw();return;}
    /* Continue only opens the next step: everything above it is already saved */
    if(b.dataset.next){open=b.dataset.next;if(open==='mode')confirmed=true;draw();q('[data-step='+open+']>.cl-head').focus({preventScroll:true});q('[data-step='+open+']').scrollIntoView?.({block:'nearest'});return;}
    if(b.classList.contains('cl-tbtn')){runTest();return;}
    if(b.classList.contains('cl-act')){saving=true;draw();try{const result=await panel.request('charger_limit_resume',{},owner);data={...data,...result};panel.status?.(T('Saved'),'success');}catch(error){panel.status?.(error.message||String(error),'error');}finally{saving=false;draw();load();}return;}
    const f=b.parentElement?.dataset?.f;if(!f)return;
    if(f==='on_stops')save({on_stops:b.dataset.v==='true'});else if(f==='mode')save({mode:b.dataset.v});
  });
  await load();
  if(!dead)timer=setInterval(()=>{if(!document.hidden)load();},REFRESH_MS);
  if(!dead)liveTimer=setInterval(()=>{if(!document.hidden)paintValues();},5000);
  return {busy:false,dirty:false,flush:async()=>{},refresh:load,destroy(){dead=true;clearInterval(timer);clearInterval(liveTimer);clearTimeout(testTimer);host.remove();}};
}
