/* Petrol refuelling of a plug-in hybrid: the card strip (a Layout section) and the fuel part of the Charging costs tab.
   The backend detects refuels and stores them (refuel.py); this module only shows them and sends what the user enters.
   The price per litre shown while typing is a preview; the total paid is what is saved. */
const FUEL=window.__DEEPAL_COMPANION_FUEL={
  css:companionFuelCss, /* defined next to the charging reminder styles in companion-design.js */
  /* "31,4", "31.4", "1.234,5" or "1,234.5" -> number; "" -> null; anything else -> NaN */
  parse(text){
    let s=String(text??'').trim().replace(/[\s  ']/g,'');if(!s)return null;
    const comma=s.lastIndexOf(','),dot=s.lastIndexOf('.');
    if(comma>=0&&dot>=0){const decimal=comma>dot?',':'.';s=s.split(decimal===','?'.':',').join('').replace(',','.');}
    else if(comma>=0)s=s.replace(',','.');
    return /^\d+(\.\d+)?$/.test(s)||/^\.\d+$/.test(s)?Number(s):NaN;
  },
  /* An amount of money: one separator before exactly three digits is a thousands sign ("15.000" and "15,000" are fifteen thousand).
     Litres never go through here: "31.437" litres is a real quantity. */
  parseTotal(text){const s=String(text??'').trim();return /^[1-9]\d{0,2}[.,]\d{3}$/.test(s)?Number(s.replace(/[.,]/,'')):FUEL.parse(s);},
  fmt(hass,currency){
    const lang=hass?.locale?.language||'en',cur=currency||hass?.config?.currency||'EUR',f=haFmt(hass),nums=haNumberLocale(hass);
    const money=(value,digits,code)=>{const unit=code||cur;try{return new Intl.NumberFormat(nums,{style:'currency',currency:unit,...(digits?{minimumFractionDigits:digits,maximumFractionDigits:digits}:{})}).format(value);}catch(_){return new Intl.NumberFormat(nums,{maximumFractionDigits:digits||2}).format(value)+' '+unit;}};
    let symbol=cur;try{symbol=new Intl.NumberFormat(nums,{style:'currency',currency:cur}).formatToParts(0).find(p=>p.type==='currency')?.value||cur;}catch(_){}
    return {lang,money,symbol,
      price:(value,code)=>Number.isFinite(value)?money(value,3,code)+'/L':'–/L',
      litres:value=>new Intl.NumberFormat(nums,{maximumFractionDigits:1,minimumFractionDigits:1}).format(value)+' L',
      level:value=>new Intl.NumberFormat(nums,{maximumFractionDigits:1}).format(value), /* a tank reading as text; input() below is only for the fields */
      input:(value,digits=2)=>Number.isFinite(value)?new Intl.NumberFormat(lang,{maximumFractionDigits:digits,useGrouping:false}).format(value):'',
      when:t=>f.dm(t)+' · '+f.hm(t),day:t=>f.dm(t),f};
  },
  quantityNote(row,fm){
    if(row.source==='manual')return T('Entered by hand');
    const range=Number.isFinite(row.volume_before)&&Number.isFinite(row.volume_after)?' · '+fm.level(row.volume_before)+' → '+fm.level(row.volume_after)+' L':'';
    return (row.litres_corrected!=null?T('Corrected'):'≈ '+(row.source==='fuel_percent'?T('from fuel level'):T('Sensor estimate')))+range; /* fuel_percent: litres from the fuel level (%) and the tank capacity */
  },
  /* The inline fields: [Litres added][Total paid][✓] and the line below them. */
  editorHtml(row,fm,opts={}){
    const litres=row?row.litres:null,total=row&&row.total!=null?row.total:null;
    const when=opts.when!=null?'<label class="fp-in when"><input data-fp="t" type="datetime-local" aria-label="'+esc(T('Date and time'))+'" value="'+esc(opts.when)+'"></label>':'';
    return '<div class="fp-row">'+when+'<label class="fp-in"><input data-fp="litres" inputmode="decimal" autocomplete="off" enterkeyhint="next" aria-label="'+esc(T('Litres added'))+'" placeholder="'+esc(T('Litres'))+'" value="'+esc(fm.input(litres,2))+'"><span>L</span></label><label class="fp-in"><input data-fp="total" inputmode="decimal" autocomplete="off" enterkeyhint="done" aria-label="'+esc(T('Total paid'))+'" placeholder="'+esc(T('Total paid'))+'" value="'+esc(fm.input(total,2))+'"><span>'+esc(fm.symbol)+'</span></label><button type="button" class="fp-ok" data-fp="save" aria-label="'+esc(T('Save refuelling'))+'" title="'+esc(T('Save refuelling'))+'" disabled>'+ico('check')+'</button></div><div class="fp-foot"><span>'+esc(row?FUEL.quantityNote(row,fm):T('Entered by hand'))+'</span><b class="fp-price">–/L</b></div>';
  },
  /* Read and check the fields; update the price preview and the ✓ button. */
  read(box,fm){
    const get=name=>box.querySelector('[data-fp='+name+']'),litres=FUEL.parse(get('litres')?.value),total=FUEL.parseTotal(get('total')?.value);
    const okLitres=Number.isFinite(litres)&&litres>0&&litres<=250,okTotal=Number.isFinite(total)&&total>=0&&total<=100000;
    get('litres')?.parentElement.classList.toggle('bad',litres!==null&&!okLitres);get('total')?.parentElement.classList.toggle('bad',total!==null&&!okTotal);
    const price=box.querySelector('.fp-price');if(price)price.textContent=okLitres&&okTotal?fm.price(total/litres):'–/L';
    const when=get('t'),t=when?FUEL.parseInput(when.value,fm.f.timeZone):null,okWhen=!when||(Number.isFinite(t)&&t<=Date.now()+300000);
    when?.parentElement.classList.toggle('bad',!okWhen);
    /* litres alone may be corrected and a cost may be cleared back to unknown; ✓ waits for a real change */
    const values={litres,total:okTotal?total:null,t},valid=okLitres&&(total===null||okTotal)&&okWhen;
    const ready=valid&&!box._fpBusy&&(!box._fpRow||Object.keys(FUEL.changes(box._fpRow,values)).length>0),button=get('save');if(button&&!box._fpBusy)button.disabled=!ready;
    return {...values,ready};
  },
  busy(box,on){box._fpBusy=on;box.querySelector('.fp-row')?.classList.toggle('busy',on);box.querySelectorAll('input').forEach(n=>n.disabled=on);const b=box.querySelector('[data-fp=save]');if(b){b.disabled=on;b.innerHTML=on?'<span class="fp-spin" role="progressbar" aria-label="'+esc(T('Saving'))+'"></span>':ico('check');}},
  error(box,message){const foot=box.querySelector('.fp-foot');if(!foot)return;foot.querySelector('.err')?.remove();if(message){const n=document.createElement('span');n.className='err';n.setAttribute('role','alert');n.textContent=message;foot.querySelector('.fp-price').before(n);}},
  /* The date and time field shows Home Assistant's time zone, like every other time on the card. */
  zoneParts(t,tz){return Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:tz,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(t)).map(p=>[p.type,p.value]));},
  localInput(t,tz){if(!tz){const d=new Date(t-new Date(t).getTimezoneOffset()*60000);return d.toISOString().slice(0,16);}const p=FUEL.zoneParts(t,tz);return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;},
  parseInput(value,tz){const m=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(value||'');if(!m)return NaN;if(!tz)return new Date(value).getTime();const target=Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5]);let guess=target;for(let i=0;i<3;i++){const p=FUEL.zoneParts(guess,tz);guess+=target-Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute);}return guess;},
  request(card,op,data){return card._hass?.companionRequest?card._hass.companionRequest(op,data):companionRequest(card._rawHass,card._companion,op,data);},
  /* Save quantity and total of a record; resolves with the saved row, throws with a readable message. */
  /* What differs from the saved record, compared with what the fields showed (two decimals): an untouched estimate is
     never sent as a correction, so saving only a cost keeps the quantity marked as the sensor estimate. */
  changes(row,values){
    const out={},near=(a,b)=>Math.abs(a-b)<.005,shown=v=>Math.round(v*100)/100;
    if(Number.isFinite(values.litres)&&!near(values.litres,shown(row.litres)))out.litres=values.litres;
    if((values.total==null)!==(row.total==null)||(values.total!=null&&!near(values.total,shown(row.total))))out.total=values.total??null;
    if(Number.isFinite(values.t)&&Math.abs(values.t-row.t)>=60000)out.t=values.t;
    return out;
  },
  async save(card,row,values){
    return (await FUEL.request(card,'refuel_save',{id:row.id,revision:row.revision,changes:FUEL.changes(row,values)})).row;
  },
};

/* ── The card strip: one compact line per car, a count when several wait, inline fields when opened ── */
/* Refuelling component: owns the pending-refuel strip, its inline editor (typed litres and total are kept across updates),
   the save/dismiss requests and the fold timer after a confirmed save. The pending list is backend data held by the bridge
   (card._compRefuelPrompt); the card passes explicit dependencies (_refuelPart in card.js). */
function CompanionRefuel(deps){this.d=deps;this.timer=0;
  /* FUEL.request reads these three names; this narrow object is the only card-shaped value the component hands out */
  this.api={get _hass(){return deps.hass();},get _rawHass(){return deps.rawHass();},get _companion(){return deps.owner();}};}
registerCardComponent({id:"refuel",update:card=>card._refuelPart().render(),destroy:card=>card._refuel?.destroy()});
CompanionRefuel.prototype.destroy=function(){clearTimeout(this.timer);this.timer=0;};
CompanionRefuel.prototype.render=function(){
  if(!this.d.el()?.card||!this.d.config())return;
  let node=this.d.el().card.querySelector(':scope > .fuel-strip');
  const prompt=this.d.prompt(),rows=prompt?.rows||[];
  if(node?._fpSaved)return; /* the short "saved" state folds by itself */
  if(this.d.preview()||!rows.length||this.d.config().hidden.includes('refuel')||!hasFuel(this.d.hass(),this.d.config())){node?.remove();return;}
  const row=rows[0],count=prompt.count||rows.length,admin=this.d.rawHass()?.user?.is_admin!==false;
  if(!node){
    node=document.createElement('section');node.className='fuel-strip';
    node.addEventListener('input',()=>FUEL.read(node,FUEL.fmt(this.d.hass())));
    node.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.matches('input')){event.preventDefault();node.querySelector('[data-fp=save]')?.click();}});
    node.addEventListener('click',event=>this.click(node,event));
    if(this.d.el().costs)this.d.el().costs.before(node);else this.d.el().hero.parentNode.append(node);
  }
  node.style.order=String(this.d.config().order.indexOf('refuel'));
  if(node._fpBusy||(node.classList.contains('open')&&node.dataset.id===row.id&&node.contains(this.d.shadow().activeElement)))return; /* never replace what the user is typing */
  const signature=JSON.stringify([row,count,admin,this.d.hass()?.locale,this.d.hass()?.config?.currency]);if(node.dataset.signature===signature)return;node.dataset.signature=signature;
  const keepOpen=node.classList.contains('open')&&node.dataset.id===row.id,typed=keepOpen?[...node.querySelectorAll('input')].map(n=>n.value):null;
  node.dataset.id=row.id;
  const fm=FUEL.fmt(this.d.hass()),title=count>1?T('{0} refuellings detected',count):T('Refuelling detected');
  node.innerHTML='<button type="button" class="fs-head" data-fs="toggle" aria-expanded="false"'+(admin?'':' disabled')+'><span class="fs-ic fp-pump">'+ico('fuel')+(count>1?'<em>'+count+'</em>':'')+'</span><span class="fs-t"><b>'+esc(title)+'</b><small>'+esc(fm.when(row.t)+' · ≈ '+fm.litres(row.litres))+'</small></span><span class="fp-chip">'+esc(T('Cost pending'))+'</span>'+(admin?ico('chevr','chev'):'')+'</button><div class="fs-body" hidden>'+FUEL.editorHtml(row,fm)+'<div class="fp-links"><button type="button" data-fs="history">'+esc(T('Fuel history'))+' ›</button><button type="button" data-fs="dismiss">'+esc(T('Not a refuelling'))+'</button></div></div>';
  node._fpRow=row;
  if(keepOpen){this.open(node,true);node.querySelectorAll('input').forEach((n,i)=>{if(typed[i]!=null)n.value=typed[i];});}
  FUEL.read(node,fm);
};
CompanionRefuel.prototype.open=function(node,open){node.classList.toggle('open',open);node.querySelector('.fs-head')?.setAttribute('aria-expanded',String(open));const body=node.querySelector('.fs-body');if(body)body.hidden=!open;};
CompanionRefuel.prototype.click=async function(node,event){
  const button=event.target.closest('[data-fs],[data-fp=save]');if(!button||node._fpBusy)return;
  const action=button.dataset.fs||'save',row=(this.d.prompt()?.rows||[]).find(r=>r.id===node.dataset.id),generation=this.d.generation();
  if(action==='toggle'){const open=!node.classList.contains('open');this.open(node,open);if(open){const total=node.querySelector('[data-fp=total]');total?.focus({preventScroll:true});}return;}
  if(action==='history'){
    this.d.openFuelHistory(row?.t);return;
  }
  if(!row)return;
  const fm=FUEL.fmt(this.d.hass());
  if(action==='dismiss'){
    if(button.dataset.confirm!=='1'){button.dataset.confirm='1';button.classList.add('danger');button.textContent=T('Tap again to dismiss');return;}
    FUEL.busy(node,true);
    try{await FUEL.request(this.api,'refuel_remove',{id:row.id,action:'dismiss',revision:row.revision});if(generation!==this.d.generation())return;node.remove();this.d.setPrompt(null);await this.d.reload();}
    catch(error){FUEL.busy(node,false);FUEL.error(node,tError(error.message||String(error)));}
    return;
  }
  const values=FUEL.read(node,fm);if(!values.ready)return;
  FUEL.busy(node,true);FUEL.error(node,'');
  try{
    const saved=await FUEL.save(this.api,row,values);if(generation!==this.d.generation())return;
    /* success only after the backend confirmed it; then the strip folds and the next pending one follows */
    node._fpSaved=true;node._fpBusy=false;node.classList.remove('open');node.classList.add('saved');
    node.innerHTML='<div class="fs-head" role="status"><span class="fs-ic">'+ico('check')+'</span><span class="fs-t"><b>'+esc(T('Refuelling saved'))+'</b><small>'+esc([fm.litres(saved.litres),saved.total!=null?fm.money(saved.total):T('Cost pending'),saved.price_per_litre!=null?fm.price(saved.price_per_litre):''].filter(Boolean).join(' · '))+'</small></span></div>';
    clearTimeout(this.timer);this.timer=setTimeout(()=>{this.timer=0;node._fpSaved=false;if(generation!==this.d.generation())return;node.remove();const pending=this.d.prompt();this.d.setPrompt({...pending,rows:(pending?.rows||[]).filter(r=>r.id!==row.id),count:Math.max(0,(pending?.count||1)-1)});this.render();this.d.reload();},2600);
  }catch(error){if(generation!==this.d.generation())return;FUEL.busy(node,false);FUEL.read(node,fm);FUEL.error(node,T('Could not save. Try again.')+' '+tError(error.message||String(error)));}
};

/* ── Fuel in the costs tab: the month's refuellings under the one-timeline chart (energy bundle, charging-cost-view.js) ── */
/* the history's month per host (card or panel): owned here, not stored on the host; the costs tab navigator writes it */
const FUEL_VIEWS=new WeakMap();
FUEL.view=host=>{let v=FUEL_VIEWS.get(host);if(!v)FUEL_VIEWS.set(host,v={month:null});return v;};
FUEL.resetView=host=>FUEL_VIEWS.delete(host);
FUEL.monthStart=(F,t)=>{if(!F.timeZone){const d=new Date(t);return new Date(d.getFullYear(),d.getMonth(),1).getTime();}const day=Number(new Intl.DateTimeFormat('en-CA',{day:'numeric',timeZone:F.timeZone}).format(new Date(t)));return F.dayStart(t,-(day-1));};
/* one month of refuellings from the backend, or null for an electric car, an older backend or a starting car; {error:true} when the read failed on a car with fuel (the costs tab then shows no total and no cost per km: electricity alone is never presented as the car's cost) */
FUEL.loadMonth=async(card,month,next)=>{try{const data=await FUEL.request(card,'refuel_list',{start_time:month/1000,end_time:next/1000});return data?.available?data:null;}catch(_){return (card._hasFuel?card._hasFuel():card._c?.powertrain==='phev')?{error:true}:null;}};
FUEL.mountHistory=async function(body,card,ctx={}){
  if(!body||!card)return;
  const hass=card._hass,F=haFmt(hass),now=Date.now(),state=FUEL.view(card);
  const openFuel=!!card._compOpenFuel;card._compOpenFuel=false; /* "Fuel history" from the card strip: bring the refuellings into view */
  const monthStart=t=>FUEL.monthStart(F,t);
  const month=state.month&&state.month<=now?state.month:monthStart(now),next=monthStart(month+32*86400000);
  const data=ctx.data||await FUEL.loadMonth(card,month,next); /* null: an electric car, an older backend or a starting car; charging stays as it is */
  if(!data||data.error||!body.isConnected)return;
  body.querySelectorAll('.fh-x').forEach(n=>n.remove());
  const fm=FUEL.fmt(hass,data.currency),admin=hass?.user?.is_admin!==false,box=document.createElement('div');box.className='fh-x';
  const sum=data.summary||{};
  const fuelLine=sum.count?[sum.count+' × '+fm.litres(sum.litres||0),sum.average_price!=null?fm.price(sum.average_price,sum.currency):'',sum.mixed?T('Different currencies are not added'):''].filter(Boolean).join(' · '):'';
  const acts=(admin?'<button type="button" class="cc-button fh-plus" data-fh="add">'+ico('plus')+esc(T('Add refuelling'))+'</button>':'')+(ctx.actions||'');
  /* ctx.merge (costs tab): one "This month" list, the caller's rows ({t, html}, display only) mixed with the refuellings by date, newest first */
  /* ctx.plain (Fuel & Refuelling window): the shared rows of every window, no heading (the window has its own) */
  const plain=!!ctx.plain,merge=ctx.merge,items=merge?[...data.rows.map(row=>({t:row.t,html:FUEL.rowHtml(row,fm,admin).replace('<div class="fh-row"','<div class="fh-row" role="listitem"')})),...(merge.rows||[])].sort((a,b)=>b.t-a.t):null;
  const head=plain?'':merge?(items.length?'<div class="fh-hd"><b>'+esc(merge.title)+'</b>'+(merge.note?'<small>'+esc(merge.note(items.length))+'</small>':'')+'</div>':'')
    :'<div class="fh-hd"><b>'+esc(T('Refuellings'))+'</b>'+(fuelLine?'<small>'+esc(fuelLine)+'</small>':'')+(sum.unpriced_count?'<span class="fh-pend">'+esc(T('{0} unpriced',sum.unpriced_count))+'</span>':'')+'</div>';
  box.innerHTML='<section class="fh-fuel" aria-label="'+esc(merge?merge.title:T('Fuel history'))+'">'+head
    +'<p class="fh-note" data-fh-status hidden></p>'+(plain?(data.rows.length?'<div class="fh-list dk-list">'+data.rows.map(row=>FUEL.rowPlain(row,fm,admin)).join('')+'</div>':''):'<div class="fh-list"'+(merge?' role="list"':'')+'>'+(merge?items.map(r=>r.html).join(''):data.rows.length?data.rows.map(row=>FUEL.rowHtml(row,fm,admin)).join(''):'<p class="fh-note">'+esc(T('No refuelling in this period'))+'</p>')+'</div>')
    +(plain?(admin?KIT.add(T('Add refuelling'),{'data-fh':'add','aria-expanded':'false'}):''):acts?'<div class="fh-acts">'+acts+'</div>':'')+(admin?'<div class="fh-new"></div>':'')+'</section>';
  const style=document.createElement('style');style.textContent=companionFuelCss;box.prepend(style);
  if(ctx.host)ctx.host.replaceChildren(box);else body.prepend(box);
  if(openFuel)box.scrollIntoView?.({block:'nearest'});
  const rows=new Map(data.rows.map(r=>[r.id,r])),status=box.querySelector('[data-fh-status]');
  const say=(text,alert,undo)=>{status.hidden=!text;status.textContent=text||'';status.setAttribute('role',alert?'alert':'status');if(undo){const b=document.createElement('button');b.type='button';b.dataset.fhUndo=undo;b.textContent=T('Undo');status.append(b);}};
  const follow=t=>{state.month=monthStart(t);ctx.follow?.(t);}; /* the shown period moves to a refuelling saved outside it */
  const reload=ctx.reload||(()=>FUEL.mountHistory(body,card,{...ctx,data:null}));
  box.addEventListener('input',e=>{const ed=e.target.closest('.fh-edit');if(ed)FUEL.read(ed,fm);});
  box.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('.fh-edit input')){e.preventDefault();e.target.closest('.fh-edit').querySelector('[data-fp=save]')?.click();}});
  box.addEventListener('click',async e=>{
    const b=e.target.closest('button')||(admin?e.target.closest('[data-refuel]')?.querySelector('[data-fh-edit]'):null);if(!b||b.disabled)return; /* anywhere on a refuelling opens what its pencil opens */
    if(b.dataset.fhUndo){try{await FUEL.request(card,'refuel_remove',{id:b.dataset.fhUndo,action:'restore',revision:Number(b.dataset.revision)});reload();}catch(error){say(tError(error.message||String(error)),true);}return;}
    if(b.dataset.fh==='add'){const host=box.querySelector('.fh-new');b.setAttribute('aria-expanded',String(!host.firstChild));if(host.firstChild){host.replaceChildren();return;}host.innerHTML='<div class="fh-edit" data-new="1">'+FUEL.editorHtml(null,fm,{when:FUEL.localInput(Date.now(),fm.f.timeZone)})+'</div>';FUEL.read(host.firstChild,fm);host.querySelector('[data-fp=litres]').focus({preventScroll:true});window.__DEEPAL_COMPANION_UI?.reveal(host.firstChild);return;}
    const edit=b.closest('.fh-edit'),line=b.closest('[data-refuel]');
    if(b.dataset.fhEdit){const id=b.dataset.fhEdit,open=[...box.querySelectorAll('.fh-edit[data-id]')].find(n=>n.dataset.id===id);
      /* a typed value is never dropped by a tap on a row: only the editor's own pencil closes it unsaved */
      const typed=[...box.querySelectorAll('.fh-edit[data-id]')].find(n=>[...n.querySelectorAll('input')].some(i=>i.value!==i.defaultValue));
      if(typed&&!(typed===open&&e.target.closest('[data-fh-edit]'))){FUEL.error(typed,T('Save or close the open editor first.'));typed.scrollIntoView?.({block:'nearest'});return;}
      box.querySelectorAll('.fh-edit[data-id]').forEach(n=>n.remove());box.querySelectorAll('[data-fh-edit]').forEach(n=>n.setAttribute('aria-expanded','false'));if(open)return;const row=rows.get(id),node=document.createElement('div');node.className='fh-edit';node.dataset.id=id;node.innerHTML=FUEL.editorHtml(row,fm,{when:FUEL.localInput(row.t,fm.f.timeZone)})+'<div class="fp-links">'+(row.litres_corrected!=null?'<button type="button" data-fh-act="estimate">'+esc(T('Restore estimate'))+' ('+esc(fm.litres(row.litres_estimated))+')</button>':'')+(row.source!=='manual'?'<button type="button" data-fh-act="dismiss">'+esc(T('Not a refuelling'))+'</button>':'')+'<button type="button" data-fh-act="delete">'+esc(T('Delete'))+'</button></div>';node._fpRow=row;line.after(node);b.setAttribute('aria-expanded','true');FUEL.read(node,fm);node.querySelector('[data-fp=total]').focus({preventScroll:true});window.__DEEPAL_COMPANION_UI?.reveal(node);return;}
    if(!edit||edit._fpBusy)return;
    const row=rows.get(edit.dataset.id);
    if(b.dataset.fhAct){
      const act=b.dataset.fhAct;
      if(act!=='estimate'&&b.dataset.confirm!=='1'){b.dataset.confirm='1';b.classList.add('danger');b.textContent=act==='delete'?T('Tap again to delete'):T('Tap again to dismiss');return;}
      FUEL.busy(edit,true);
      try{let done=null;if(act==='estimate')await FUEL.request(card,'refuel_save',{id:row.id,revision:row.revision,changes:{litres:null}});else done=(await FUEL.request(card,'refuel_remove',{id:row.id,action:act,revision:row.revision})).row;
        await reload();if(done){const n=body.querySelector('.fh-x [data-fh-status]');if(n){n.hidden=false;n.textContent=act==='delete'?T('Refuelling deleted.'):T('Refuelling dismissed.');const u=document.createElement('button');u.type='button';u.dataset.fhUndo=row.id;u.dataset.revision=String(done.revision);u.textContent=T('Undo');n.append(u);}}
      }catch(error){FUEL.busy(edit,false);FUEL.error(edit,tError(error.message||String(error)));}
      return;
    }
    if(b.dataset.fp!=='save')return;
    const values=FUEL.read(edit,fm);if(!values.ready)return;
    FUEL.busy(edit,true);FUEL.error(edit,'');
    try{
      if(edit.dataset.new){
        const made=await FUEL.request(card,'refuel_create',{t:values.t,litres:values.litres,total:values.total,force:edit.dataset.force==='1'});
        if(made.overlap){FUEL.busy(edit,false);FUEL.read(edit,fm);edit.dataset.force='1';const o=made.overlap;say(T('A detected refuelling on {0} is close to this time. Complete it instead, or tap ✓ again to add a separate one.',fm.when(o.t)));const go=document.createElement('button');go.type='button';go.textContent=T('Complete it');go.addEventListener('click',async()=>{follow(o.t);await reload();[...body.querySelectorAll('[data-fh-edit]')].find(n=>n.dataset.fhEdit===o.id)?.click();const ed=[...body.querySelectorAll('.fh-edit[data-id]')].find(n=>n.dataset.id===o.id);if(ed){ed.querySelector('[data-fp=litres]').value=fm.input(values.litres,2);ed.querySelector('[data-fp=total]').value=fm.input(values.total,2);FUEL.read(ed,fm);}});status.append(go);return;}
        follow(values.t);
      }else{
        await FUEL.save(card,row,values);
      }
      await reload();const n=body.querySelector('.fh-x [data-fh-status]');if(n){n.hidden=false;n.textContent=T('Refuelling saved');}
      card._loadRemote?.(); /* the card strip follows at once */
    }catch(error){FUEL.busy(edit,false);FUEL.read(edit,fm);FUEL.error(edit,T('Could not save. Try again.')+' '+tError(error.message||String(error)));}
  });
};
/* The same refuelling as one line of the design kit: the whole line opens the editor, and a missing price asks for it. */
FUEL.rowPlain=function(row,fm,admin){
  const known=row.total!=null,note=row.source==='manual'?T('Entered by hand'):row.litres_corrected!=null?T('Corrected'):'';
  const sub=[fm.f.dm(row.t)+', '+fm.f.hm(row.t),row.price_per_litre!=null?fm.price(row.price_per_litre,row.currency):'',note].filter(Boolean).join(' · ');
  const end=known?KIT.value(fm.money(row.total,2,row.currency),{chev:admin}):KIT.pill(admin?T('Set price'):T('Not priced'),{tone:'warn',tag:'span'});
  return KIT.row({icon:ico('fuel'),tone:'fuel',title:(['sensor','fuel_percent'].includes(row.quantity_source)?'≈ ':'')+fm.litres(row.litres),sub,end,tag:admin?'button':'div',attrs:{'data-refuel':row.id,'data-fh-edit':admin?row.id:null,'data-unpriced':!known,'aria-expanded':admin?'false':null}});
};
FUEL.rowHtml=function(row,fm,admin){
  const mark=row.source==='manual'?'<span class="fh-mk">'+esc(T('manual'))+'</span>':row.litres_corrected!=null?'<span class="fh-mk c">'+esc(T('corrected'))+'</span>':'<span class="fh-mk">≈ '+esc(row.source==='fuel_percent'?T('from fuel level'):T('estimate'))+'</span>';
  const value=row.total!=null?'<b>'+esc(fm.money(row.total,2,row.currency))+'</b>'+(row.price_per_litre!=null?'<small>'+esc(fm.price(row.price_per_litre,row.currency))+'</small>':''):'<span class="fh-pend">'+esc(T('Cost pending'))+'</span>';
  return '<div class="fh-row" data-refuel="'+esc(row.id)+'"><span class="fh-ic">'+ico('fuel')+'</span><div class="fh-m"><b>'+esc(fm.when(row.t))+'</b><small>'+(['sensor','fuel_percent'].includes(row.quantity_source)?'≈ ':'')+esc(fm.litres(row.litres))+' '+mark+'</small></div><div class="fh-v">'+value+'</div>'+(admin?'<button type="button" class="fh-ed" data-fh-edit="'+esc(row.id)+'" aria-expanded="false" aria-label="'+esc(T('Edit refuelling'))+'" title="'+esc(T('Edit refuelling'))+'">'+ico('pen')+'</button>':'<span></span>')+'</div>';
};
