/* Live cost of the running charge. Frontend only: reads sessions_page and costs_get, and the only write is the Companion charging settings.
   The block appears with the charging curve (or in the charge area) while charging, and never together with the end-of-charge prompt. */
const CC_CURRENT_SENSORS=['sensor.ac_charge_current','sensor.dc_charge_current','sensor.charge_current'];
const CC_DEMO_PROFILES=[{id:'home',name:'Home',price:.25,free:false,efficiency:90},{id:'free',name:'Free',price:null,free:true,efficiency:90}];
/* Charging Costs component: owns its state (row, profiles, locations, request flags, editor choice, timers) and the hold-over
   time after the current stops. The card passes explicit dependencies (see _chargeCostPart in card.js); the backend stays the
   only owner of costs, profiles and receipts. */
function CompanionChargeCost(deps){this.d=deps;this.state=null;this.seen=0;}
registerCardComponent({id:"charge-cost",
  update(card){try{card._chargeCostPart().update();}catch(error){console.error('Deepal Companion charge cost',error);}},
  destroy:card=>card._chargeCost?.destroy()});
CompanionChargeCost.prototype.destroy=function(){
  const state=this.state;if(state){state.dead=true;clearTimeout(state.timer);clearTimeout(state.leaveTimer);}
  const chip=this.d.el()?.charge?.querySelector('[data-cg-cost]');if(chip)chip.innerHTML='';
  this.state=null;this.seen=0;
  this.d.el()?.card?.querySelector('.charge-cost-live')?.remove();
};
/* The preview simulates a charge and a pair of locations; it never calls the backend. */
function ccDemoRow(profile){
  const energy=(68-52)*18.4/100/.9,price=profile?.price,cost=profile?profile.free?0:price!=null?price*energy:null:null;
  return {id:'demo',s:Date.now()-36e5,e:Date.now(),from:52,to:68,kwh:2.94,capacity:18.4,live:true,dc:false,
    assignment:profile?{profile,energy:null,total:null}:null,pricing:{energy:profile?energy:null,cost,source:'battery',estimated:true,cost_estimated:!!(profile&&!profile.free&&cost!==null)}};
}
/* The settings preview shows the real charge cost while it shows live data; only the simulated modes use the demo. */
CompanionChargeCost.prototype.demo=function(){return this.d.demo();};
CompanionChargeCost.prototype.update=function(){
  const card=this.d.el()?.card;if(!this.d.config()||!card)return;
  if(!this.d.connected())return; /* destroy ran on disconnect: a detached card that still receives hass must not rebuild state or fetch; the first update after reconnect does */
  const demo=this.demo();
  let state=this.state;
  if(state&&state.generation!==this.d.generation()){this.destroy();state=null;}
  const flowing=CC_CURRENT_SENSORS.some(id=>this.d.num(id)>.5);
  if(flowing)this.seen=Date.now();
  const charging=flowing||(!!this.seen&&this.d.live()&&(this.d.str('binary_sensor.charging')==='on'||Date.now()-this.seen<60000));
  /* the end-of-charge prompt and this block are never visible together */
  if(!charging||card.querySelector(':scope > .charge-assignment-prompt')){if(state&&!charging)this.destroy();else card.querySelector('.charge-cost-live')?.remove();return;}
  if(!state){state=this.state={generation:this.d.generation(),row:null,profiles:null,locations:[],fetching:false,fetched:0,pct:null,editing:false,busy:false,choice:'',timer:0,dead:false,demoProfile:null};}
  if(demo)state.row=ccDemoRow(state.demoProfile);
  else this.schedule(state);
  this.paint(state,demo);
};
CompanionChargeCost.prototype.schedule=function(state){
  if(state.fetching||state.dead)return;
  const pct=Math.round(this.d.num('sensor.battery_level'));
  const due=!state.fetched||Date.now()-state.fetched>=60000||(Number.isFinite(pct)&&pct!==state.pct);
  if(due)this.fetch(state,pct);
};
CompanionChargeCost.prototype.fetch=async function(state,pct=Math.round(this.d.num('sensor.battery_level'))){
  if(state.fetching||state.dead||!this.d.rawHass()||!this.d.owner())return;
  state.fetching=true;state.pct=Number.isFinite(pct)?pct:null;
  const generation=this.d.generation(),admin=!!this.d.rawHass().user?.is_admin;
  try{
    const page=await companionRequest(this.d.rawHass(),this.d.owner(),'sessions_page',{sort:'newest',limit:1});
    if(state.dead||generation!==this.d.generation())return;
    const row=page?.rows?.[0];state.row=row&&row.live?row:null;state.locations=page?.locations||[];
    if(admin&&(!state.profiles||state.reloadProfiles)){
      const costs=await companionRequest(this.d.rawHass(),this.d.owner(),'costs_get');
      if(state.dead||generation!==this.d.generation())return;
      state.profiles=costs?.value?.profiles||[];state.reloadProfiles=false;
    }
  }catch(error){/* keep the last values; the next attempt is a minute away or follows a battery change */}
  finally{
    state.fetching=false;state.fetched=Date.now();clearTimeout(state.timer);
    if(!state.dead)state.timer=setTimeout(()=>{if(!state.dead&&this.state===state)this.update();},60000);
  }
  if(!state.dead&&generation===this.d.generation())this.paint(state,false);
};
/* The cost chip in the charging block: the amount at a glance; for an admin it opens the location selector. */
CompanionChargeCost.prototype.chip=function(info){
  const charge=this.d.el()?.charge,slot=charge?.querySelector('[data-cg-cost]');if(!slot)return;
  if(!charge._ccBound){
    charge._ccBound=true;
    charge.addEventListener('click',event=>{
      const chip=event.target.closest('[data-cc-chip]'),state=this.state;if(!chip||!state?.row||state.busy)return;
      state.editing=!state.editing;state.choice='';this.paint(state,this.demo());
    });
  }
  if(!info){slot.innerHTML='';return;}
  const tag=info.admin?'button':'span',attrs=info.admin?' type="button" data-cc-chip aria-label="'+esc(T('Change'))+'" title="'+esc(T('Change'))+'"':'';
  slot.setAttribute('aria-live','polite');
  slot.innerHTML='<'+tag+' class="cg-chip"'+attrs+'>'+ico('plug')+'<b data-cc-chip-amount>'+esc(info.amount)+'</b>'+(info.name?'<small>'+esc(info.name)+'</small>':'')+(info.admin?ico('mdi:pencil-outline'):'')+'</'+tag+'>';
};
CompanionChargeCost.prototype.paint=function(state,demo){
  const card=this.d.el()?.card;if(!card||state.dead)return;
  let node=card.querySelector('.charge-cost-live');
  const row=state.row;
  if(!row){node?.remove();this.chip(null);return;}
  const admin=!!this.d.rawHass()?.user?.is_admin;
  const F=window.__DEEPAL_COMPANION_UI.format(this.d.hass()),numLC=F.numberLocale||this.d.hass()?.locale?.language||'en',currency=this.d.hass()?.config?.currency||'EUR';
  const money=value=>{try{return new Intl.NumberFormat(numLC,{style:'currency',currency}).format(value);}catch(error){return new Intl.NumberFormat(numLC,{style:'currency',currency:'EUR'}).format(value);}};
  const sign=currencySymbol(currency,numLC);
  const price=value=>{const s=String(value),d=(s.split('.')[1]||'').length;return F.num(value,d,0)||s;};
  const record=row.assignment,profile=record?.profile,pricing=row.pricing||{},assigned=!!profile?.id;
  const estimated=typeof pricing.cost_estimated==='boolean'?pricing.cost_estimated:pricing.estimated===true;
  let amount;
  if(pricing.cost==null)amount=T('Not priced');
  else if(pricing.cost===0&&profile?.free)amount=T('Free');
  else amount=(estimated?'≈ ':'')+money(pricing.cost);
  const parts=[];
  if(assigned){
    parts.push(profile.name||state.locations.find(item=>item.id===profile.id)?.name||profile.id);
    if(!profile.free&&profile.price!=null)parts.push(price(profile.price)+' '+sign+'/kWh');
    if(pricing.energy!=null)parts.push((pricing.estimated===true?'≈ ':'')+F.num(pricing.energy,1,0)+' kWh');
  }
  const sub=assigned?parts.join(' · '):'';
  this.chip({amount,name:assigned?parts[0]:'',admin});
  const slot=card.querySelector(':scope > .charging-curve-block [data-curve-cost]');
  /* with the curve: always a slim bar at its foot. Without it: a selector strip that shows while a location is being chosen and fades away once it is saved */
  const showStrip=!!slot||(admin&&(state.editing||(!assigned&&this.d.config().charge_cost_selector!==false)));
  const showPicker=admin&&(!slot||!assigned||state.editing);
  if(!showStrip){
    if(node&&!node.classList.contains('leaving')){
      node.classList.add('leaving');clearTimeout(state.leaveTimer);
      state.leaveTimer=setTimeout(()=>{if(node.classList.contains('leaving'))node.remove();},320);
    }
    return;
  }
  if(node?.classList.contains('leaving')){node.classList.remove('leaving');clearTimeout(state.leaveTimer);}
  const profiles=demo?CC_DEMO_PROFILES:(state.profiles||state.locations);
  const options=profiles.map(item=>({id:item.id,label:(item.name||item.id)+(item.free?' · '+T('Free'):item.price!=null?' · '+price(item.price)+' '+sign+'/kWh':'')}));
  const currentId=assigned&&profile.id!=='manual'?profile.id:'';
  const structure=JSON.stringify([admin,assigned,showPicker,state.busy,options,currentId]);
  if(!node){
    node=document.createElement('section');node.className='charge-cost-live';node.setAttribute('aria-label',T('This charge'));
    node.addEventListener('change',event=>{if(event.target.matches('select')){state.choice=event.target.value;this.syncSave(node);}});
    node.addEventListener('click',event=>{
      const button=event.target.closest('[data-cc]');if(!button||button.disabled)return;
      const action=button.dataset.cc;
      /* a keyboard activation (detail 0) keeps the focus inside the block across the redraw */
      if(action==='change'){state.editing=true;state.choice='';this.paint(state,this.demo());if(!event.detail)node.querySelector('[data-cc=cancel]')?.focus();}
      else if(action==='cancel'){state.editing=false;state.choice='';this.paint(state,this.demo());if(!event.detail)node.querySelector('[data-cc=change]')?.focus();}
      else if(action==='save')this.save(state,node);
    });
  }
  if(slot){if(node.parentNode!==slot)slot.append(node);node.style.order='';}
  else{
    let anchor=this.d.el().charge;while(anchor&&anchor.parentNode!==card)anchor=anchor.parentNode;
    if(anchor){if(node.parentNode!==card||node.previousElementSibling!==anchor)anchor.after(node);}
    else if(node.parentNode!==card)(card.querySelector(':scope > .foot'))?card.querySelector(':scope > .foot').before(node):card.append(node);
    node.style.order=String(Math.max(0,this.d.config().order.indexOf('charge')));
  }
  if(node.dataset.structure!==structure){
    node.dataset.structure=structure;
    const keep=state.choice||'';
    node.classList.toggle('pick',showPicker);
    /* an admin with a saved location taps the whole row to change it */
    const tap=!showPicker&&admin&&assigned;
    node.classList.toggle('tap',tap);
    const info=ico('plug')+'<span class="cc-main"><b class="cc-amount" data-cc-amount aria-live="polite" aria-atomic="true"></b><span class="cc-sub" data-cc-sub></span></span>';
    node.innerHTML=(tap?'<button type="button" class="cc-row" data-cc="change" title="'+esc(T('Change'))+'">'+info+ico('mdi:chevron-right')+'</button>':info)
      +(showPicker?'<select aria-label="'+esc(T('Charging profile'))+'"'+(state.busy?' disabled':'')+'><option value="">'+esc(T('Choose a charging profile'))+'</option>'+options.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.label)+'</option>').join('')+'</select><button type="button" class="cc-icon" data-cc="save" aria-label="'+esc(T('Save'))+'" title="'+esc(T('Save'))+'" disabled>'+ico('check')+'</button>'+((assigned||state.editing)?'<button type="button" class="cc-icon" data-cc="cancel" aria-label="'+esc(T('Cancel'))+'" title="'+esc(T('Cancel'))+'">'+ico('close')+'</button>':'')
        :'');
    if(showPicker){
      const select=node.querySelector('select');select.value=keep&&[...select.options].some(item=>item.value===keep)?keep:currentId;state.choice=select.value;
      this.syncSave(node);window.__DEEPAL_COMPANION_UI?.enhanceChoices(node,this.d.hass());
    }
  }
  /* text-only updates keep focus and avoid redrawing the block */
  const amountNode=node.querySelector('[data-cc-amount]'),subNode=node.querySelector('[data-cc-sub]');
  if(amountNode.textContent!==amount)amountNode.textContent=amount;
  if(subNode.textContent!==sub)subNode.textContent=sub;
};
CompanionChargeCost.prototype.syncSave=function(node){
  const select=node.querySelector('select'),save=node.querySelector('[data-cc=save]');if(!select||!save)return;
  const current=node.dataset.structure?JSON.parse(node.dataset.structure)[5]:'';
  save.disabled=!select.value||select.value===current||select.disabled;
};
CompanionChargeCost.prototype.save=async function(state,node){
  const select=node.querySelector('select'),profileId=select?.value;
  if(!profileId||state.busy)return;
  if(this.demo()){
    state.demoProfile=CC_DEMO_PROFILES.find(item=>item.id===profileId)||null;state.editing=false;state.choice='';
    this.update();this.d.toast(T('Demo: location chosen. No costs were saved.'),'ok');return;
  }
  const row=state.row,generation=this.d.generation();if(!row)return;
  state.busy=true;this.paint(state,false);
  try{
    const record=row.assignment;
    if(!record){
      await companionRequest(this.d.rawHass(),this.d.owner(),'charge_profile_assign',{session_id:row.id,profile_id:profileId});
    }else{
      /* a location correction replaces only the profile: a typed receipt (energy, total) is kept exactly as it is */
      const source=(state.profiles||[]).find(item=>item.id===profileId);
      if(!source)throw Error(T('Choose a charging profile.'));
      const key=String(Math.round(row.s/1000));
      await companionRequest(this.d.rawHass(),this.d.owner(),'costs_set',{changes:{sessions:{[key]:{...record,profile:structuredClone(source)}}},expected_changes:{sessions:{[key]:record}}});
    }
    if(state.dead||generation!==this.d.generation())return;
    state.editing=false;state.choice='';
  }catch(error){
    if(state.dead||generation!==this.d.generation())return;
    state.busy=false;
    if(/changed elsewhere/i.test(error.message||''))this.d.toast(T('Settings changed elsewhere and were reloaded. Please repeat your change.'),'error');
    else this.d.toast(tError(error.message||String(error)),'error');
    state.reloadProfiles=true;state.editing=false;state.choice='';
  }
  if(state.dead||generation!==this.d.generation())return;
  state.busy=false;state.fetched=0;state.fetching=false;
  await this.fetch(state);
};
