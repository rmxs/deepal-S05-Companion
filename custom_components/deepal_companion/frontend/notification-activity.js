/* A paged notification log. Removing log entries never changes alert latches. Two looks share the data and the details:
   the full list of the Control Center (System Health) and the short list of the card's Notifications window (UI.compact). */
const styles=`
.design-history .activity-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0;border:0;flex-wrap:wrap;margin-bottom:12px}
.activity-heading h3{font-size:14px;font-weight:600;margin:0}.activity-heading>div{display:flex;align-items:center;gap:12px}.activity-count{font-size:12px;color:var(--design-muted)}
.design-root .activity-delete-all{font-weight:600;color:rgb(var(--design-bad,248 113 113));border:1px solid rgb(var(--design-bad,248 113 113)/.25);background:rgb(var(--design-bad,248 113 113)/.06)}
.design-history .activity-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:0;border:0}
.activity-alert{position:relative;display:grid;grid-template-columns:36px minmax(0,1fr) 40px;gap:10px;align-items:start;min-width:0;overflow:hidden;background:var(--cp-off-bg);border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);padding:14px 12px 12px 16px}
.activity-alert::before{content:'';position:absolute;left:0;top:12px;bottom:12px;width:3px;border-radius:999px;background:rgb(var(--activity-color))}
.activity-icon{width:36px;height:36px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:rgb(var(--activity-color)/.15);color:rgb(var(--activity-color));flex:none}.activity-icon ha-icon{--mdc-icon-size:22px}
.activity-alert p{margin:0;overflow-wrap:anywhere;white-space:pre-wrap}.activity-alert .activity-title{font-size:13px;font-weight:600;color:var(--design-fg);line-height:1.5}.activity-alert .activity-message{font-size:13px;line-height:1.5;color:var(--design-fg);margin-top:3px}
.activity-app{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:10px;color:var(--design-muted);margin-bottom:3px}.activity-app strong{font-weight:600;letter-spacing:.03em}.activity-app time{white-space:nowrap;font-size:11px}
.design-root .activity-delete{width:40px;min-width:40px;height:40px;padding:0;background:none;border:0;color:var(--design-muted)}.activity-delete:hover{color:rgb(var(--design-bad,248 113 113))}.activity-delete ha-icon{--mdc-icon-size:18px}
.activity-times{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}.activity-times span{padding:3px 8px;border-radius:99px;background:rgb(var(--activity-color)/.1);color:var(--design-muted);font-size:11px}.activity-alert details{font-size:11px;color:var(--design-muted);margin-top:7px}.activity-alert summary{cursor:pointer;min-height:24px;line-height:24px}.activity-alert details p{font-size:11px;line-height:1.6;margin-top:3px}
.design-history .activity-footer{display:flex;align-items:center;justify-content:center;padding:12px 0 0;border:0;min-height:0}.activity-footer:empty{display:none}.activity-footer>div{min-height:40px}
.activity-confirm{margin-bottom:12px;padding:12px;border-radius:12px;background:rgb(var(--design-bad,248 113 113)/.06);border:1px solid rgb(var(--design-bad,248 113 113)/.25);display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px}.activity-confirm span{flex:1;min-width:200px}.activity-confirm button{min-width:100px}.activity-confirm .activity-confirm-delete{background:rgb(var(--design-bad,248 113 113));color:var(--design-accent-fg)}
@media(max-width:900px){.design-history .activity-list{grid-template-columns:minmax(0,1fr)}}
`;

/* What an entry says about itself: its state, its times and what triggered it. Plain texts, used by both lists. */
function facts(item,UI,getHass){
  const fmt=UI.format(getHass()),dateTime=value=>fmt.date(value*1000)+' · '+fmt.hm(value*1000,true),lines=[],times=[];
  const state=({test:UI.t('Test notification'),test_ended:UI.t('Live test ended'),live_started:UI.t('Live notification started'),live_ended:UI.t('Live notification ended'),sent:UI.t('Sent to Home Assistant'),error:UI.t('Delivery issue'),quiet_hours:UI.t('Skipped during quiet hours'),waiting_recipient:UI.t('Waiting for a recipient condition'),dismissed:UI.t('Dismissed'),locked:UI.t('Vehicle locked'),preconditioning:UI.t('Preconditioning')})[item.status]||UI.t('Activity details');
  if(item.start_time||item.status==='live_started')for(const [label,value]of [['Start',item.start_time||item.time],['End',item.end_time]])if(value)times.push({text:UI.t(label)+' · '+fmt.hm(value*1000,true),title:dateTime(value)});
  if(item.trigger){const trigger=item.trigger;if(trigger.items)lines.push(UI.t('Triggered by')+': '+[...trigger.items,...(trigger.unlocked?[UI.t('Unlocked car')]:[])].join(', '));if(trigger.only_parked!==undefined)lines.push(UI.t('Parking check')+': '+(trigger.only_parked?(trigger.moving?UI.t('Moving'):UI.t('Not moving (estimated)')):UI.t('Not required')));if(trigger.parked_after_seconds!==undefined)lines.push(UI.t('Odometer unchanged for {0} seconds means parked; otherwise moving. Without odometer, engine/power status is used.',trigger.parked_after_seconds));else if(trigger.parking_basis)lines.push(trigger.parking_basis);if(trigger.condition_since)lines.push(UI.t('Condition true since')+': '+dateTime(trigger.condition_since));if(trigger.effective_wait_seconds!==undefined)lines.push(UI.t('Wait before showing')+': '+trigger.configured_wait_seconds+' s · '+UI.t('Total wait')+': '+trigger.effective_wait_seconds+' s');for(const sensor of trigger.sensors||[])lines.push(sensor.entity+' = '+sensor.value+' · '+UI.t('Reported')+' '+dateTime(sensor.reported));}else if(item.start_time||item.status==='live_started')lines.push(UI.t('Trigger details were not recorded for this older activity.'));
  if(item.end_trigger?.reason)lines.push(UI.t('Ended because')+': '+UI.t(item.end_trigger.reason));
  for(const delivery of item.deliveries||[])lines.push(delivery.device+' · '+(delivery.status==='accepted'?UI.t('Sent to Home Assistant; delivery not confirmed'):delivery.error||delivery.status));
  return {state,lines,times,when:dateTime(item.time)};
}
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>'&#'+char.charCodeAt(0)+';');
const mdi=name=>/^mdi:[a-z0-9-]+$/.test(name||'')?name:'mdi:bell-outline';
const managementError=error=>/Unknown.*operation/i.test(error.message||'')?'Restart Home Assistant to load activity management, then refresh.':window.__DEEPAL_COMPANION_UI.tError(error.message)||'Could not update activity.';

export function mountActivity(host,request,UI,notify,getHass){
  if(UI.compact)return mountShort(host,request,UI,notify,getHass);
  let rows=[],total=0,hasMore=false,cursor=null,busy=false,dead=false,managed=true;
  host.innerHTML='<style>'+(UI.loaderCss||'')+styles+'</style><div class="activity-heading"><h3>'+UI.t("Recent activity")+'</h3><div><span class="activity-count"></span><button class="activity-delete-all" type="button">'+UI.t("Delete all")+'</button></div></div><aside class="activity-confirm" hidden><span>'+UI.t("Delete all notification activity? Alert settings and charging records stay.")+'</span><button class="activity-confirm-cancel" type="button">'+UI.t("Cancel")+'</button><button class="activity-confirm-delete" type="button">'+UI.t("Delete all")+'</button></aside><div class="activity-list" aria-live="polite"></div><div class="activity-footer"></div>';
  const q=selector=>host.querySelector(selector),list=q('.activity-list'),footer=q('.activity-footer'),confirmation=q('.activity-confirm');
  const timeLabel=value=>{const age=Math.max(0,Date.now()/1000-value);if(age<60)return UI.t('now');if(age<3600)return UI.t('{0} min ago',Math.floor(age/60));const f=UI.format(getHass());return f.dm(value*1000)+' · '+f.hm(value*1000);};
  function set(page){managed=!page.readonly;rows=page.rows||[];total=page.total??rows.length;hasMore=!!page.has_more;cursor=page.next_before;draw();}
  function draw(){
    q('.activity-count').textContent=total?rows.length+' of '+total:'';q('.activity-delete-all').hidden=!total||!managed;q('.activity-delete-all').disabled=busy;list.replaceChildren();footer.replaceChildren();
    for(const item of rows){
      const card=document.createElement('article');card.className='activity-alert';card.dataset.activityId=item.id;card.style.setProperty('--activity-color','var(--design-'+(item.status==='error'?'bad':item.severity==='critical'?'bad':item.severity==='important'?'warn':'info')+')');
      const iconBox=document.createElement('div');iconBox.className='activity-icon';const icon=document.createElement('ha-icon');icon.setAttribute('icon',mdi(item.icon));iconBox.append(icon);
      const content=document.createElement('div'),app=document.createElement('div');app.className='activity-app';const brand=document.createElement('strong');brand.textContent=UI.t('HOME ASSISTANT');const time=document.createElement('time');time.dateTime=new Date(item.time*1000).toISOString();time.title=UI.format(getHass()).date(item.time*1000)+' '+UI.format(getHass()).hm(item.time*1000,true);time.textContent=timeLabel(item.time);app.append(brand,time);
      const title=document.createElement('p');title.className='activity-title';title.textContent=item.title||(item.name?UI.t(item.name):UI.t('Vehicle notification'));const message=document.createElement('p');message.className='activity-message';message.textContent=item.message||item.error||'';
      const fact=facts(item,UI,getHass),details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=fact.state;details.append(summary);
      const times=document.createElement('div');times.className='activity-times';for(const moment of fact.times){const badge=document.createElement('span');badge.textContent=moment.text;badge.title=moment.title;times.append(badge);}
      for(const text of fact.lines){const paragraph=document.createElement('p');paragraph.textContent=text;details.append(paragraph);}
      content.append(app,title,message,times,details);const remove=document.createElement('button');remove.type='button';remove.className='activity-delete';remove.disabled=busy;remove.hidden=!managed;remove.setAttribute('aria-label',UI.t('Delete this activity'));const trash=document.createElement('ha-icon');trash.setAttribute('icon','mdi:delete-outline');remove.append(trash);remove.onclick=()=>perform('delete',item.id);card.append(iconBox,content,remove);list.append(card);
    }
    if(!rows.length){const empty=document.createElement('p');empty.className='cp-empty';empty.textContent=UI.t('No notification activity yet.');list.append(empty);}
    if(!managed){const note=document.createElement('p');note.className='notification-info';note.textContent=UI.t('Restart Home Assistant to enable activity deletion and Load more.');footer.append(note);}else if(busy){footer.innerHTML=UI.loaderHtml('sliders');footer.setAttribute('aria-label',UI.t('Loading activity'));}
    else if(hasMore){const more=document.createElement('button');more.type='button';more.dataset.activityMore='';more.textContent=UI.t('Show older');more.onclick=()=>perform('more');footer.append(more);}
  }
  async function perform(action,id){
    if(busy||dead)return;busy=true;draw();
    try{
      if(action==='more'){const page=await request('notifications_history',{limit:5,before:cursor});if(dead)return;rows.push(...page.rows);total=page.total;hasMore=page.has_more;cursor=page.next_before;}
      else{const page=await request('notifications_history_delete',action==='all'?{all:true}:{id});if(dead)return;confirmation.hidden=true;if(action==='all')set(page);else{rows=rows.filter(item=>item.id!==id);total=page.total;if(!rows.length)rows=page.rows;hasMore=rows.length<total;cursor=hasMore?rows.at(-1)?.id:null;}notify(action==='all'?'Notification activity cleared.':'Activity deleted.');}
    }catch(error){if(!dead)notify(managementError(error),true);}
    finally{if(!dead){busy=false;draw();}}
  }
  q('.activity-delete-all').onclick=()=>{const shared=window.__DEEPAL_COMPANION_UI?.confirm;if(shared){shared(UI.t('Delete all notification activity?'),UI.t('Alert settings and charging records stay.'),UI.t('Delete all')).then(ok=>{if(ok)perform('all');});return;}confirmation.hidden=false;};q('.activity-confirm-cancel').onclick=()=>{confirmation.hidden=true;};q('.activity-confirm-delete').onclick=()=>perform('all');
  return {set,destroy(){dead=true;}};
}

/* The card's Notifications window: one line per notification under its day, the newest first. Identical ones in a row are
   folded behind the newest, a line opens its details and its own delete button, and a refuelling that still waits for its
   price (UI.pending, confirmed by the backend) stands at its own time with the way to set it. */
const shortStyles=`
.nt-list>[data-nt-row]{position:relative}.nt-list>[data-nt-row]+[data-nt-row]{border-top:1px solid var(--cp-off-line)}
.nt-list>[data-unread]::before{content:"";position:absolute;inset-inline-start:0;top:13px;height:32px;width:3px;border-radius:0 3px 3px 0;background:var(--cp-accent)}
.nt .dk-lab{min-height:20px}.nt .dk-lab h4{font:inherit}.nt .dk-row>.dk-x{white-space:pre-line}
.nt .dk-row>.dk-x>small{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.nt .dk-row[aria-expanded=true]>.dk-x>small{-webkit-line-clamp:none}
.nt .dk-row>.dk-v{align-self:center;font-size:12.5px;font-weight:400;white-space:nowrap}.nt .dk-row:focus-visible{outline-offset:-3px;border-radius:14px}
.nt .dk-fold{gap:6px;padding:0 14px 14px 60px}.nt .dk-fold[hidden]{display:none}.nt .dk-fold>.dk-pill{justify-self:start;max-width:none;margin-top:6px}
.nt-clear{display:inline-flex;align-items:center;gap:6px;min-height:44px;margin:-12px 0;padding:0 2px;border:0;background:none;color:inherit;font:inherit;cursor:pointer}.nt-clear ha-icon{--mdc-icon-size:18px}.nt-clear:hover:not(:disabled){color:var(--primary-text-color)}.nt-clear:disabled{opacity:.5;cursor:default}
.nt-none{display:grid;justify-items:center;gap:10px;padding:26px 14px 30px;text-align:center;font-size:14px;font-weight:600;text-wrap:balance}.nt-none .dk-g{width:56px;height:56px;border-radius:17px}.nt-none .dk-g ha-icon{--mdc-icon-size:28px}
.nt-load{display:grid;justify-items:center;min-height:52px}.nt-load:empty{display:none}
`;
const TONES=[[/fuel|gas-station/,'fuel'],[/wrench|tool|oil|car-cog|tire|tyre/,'service'],[/lock|door|window|trunk|light|lamp|key|shield|cloud|wifi/,'info'],[/fan|snow|thermo|air-|seat|heat|climate|steering/,'climate'],[/ev-|batter|flash|plug|charg|lightning/,'charge']];
const toneOf=item=>item.status==='error'||item.severity==='critical'?'bad':(TONES.find(([test])=>test.test(item.icon||''))||[])[1]||'info';

function mountShort(host,request,UI,notify,getHass){
  const K=UI.kit,t=UI.t,PAGE=10,open=new Set();
  let rows=[],total=0,hasMore=false,cursor=null,busy='',dead=false,managed=true,place=null;
  host.innerHTML='<style>'+(UI.loaderCss||'')+shortStyles+'</style><div class="dk nt"></div>';
  const root=host.querySelector('.nt'),icon=name=>'<ha-icon icon="'+mdi(name)+'" aria-hidden="true"></ha-icon>';
  const fmt=()=>UI.format(getHass()),stamp=value=>fmt().hm(value*1000);
  const dayOf=value=>{const f=fmt(),key=f.date(value*1000);return key===f.date(Date.now())?t('Today'):key===f.date(Date.now()-864e5)?t('Yesterday'):f.dm(value*1000,true);};
  const ago=value=>{const age=Math.max(0,Date.now()/1000-value);return age<60?t('now'):age<3600?t('{0} min ago',Math.floor(age/60)):stamp(value);};
  /* "8:18 – 11:18 pm": the part of the day once when both times share it */
  const span=(from,to)=>{const a=stamp(from),b=stamp(to),cut=/^([\d:.]+)(\D+)$/,x=cut.exec(a),y=cut.exec(b);return a===b?a:(x&&y&&x[2]===y[2]?x[1]:a)+' – '+b;};
  /* every line of this window belongs to the one car, so its name is not repeated in front of each title */
  const nameOf=item=>{const text=String(item.title||(item.name?t(item.name):t('Vehicle notification'))),own=UI.vehicle?UI.vehicle+' · ':'';return own&&text.startsWith(own)&&text.length>own.length?text.slice(own.length):text;};
  const twin=(a,b)=>a.rule_id===b.rule_id&&a.status===b.status&&(a.title||a.name)===(b.title||b.name)&&(a.message||'')===(b.message||'')&&(a.error||'')===(b.error||'');
  const ask=(...text)=>{const shared=window.__DEEPAL_COMPANION_UI;return shared.confirm?shared.confirm(...text):shared.confirmDialog(host,...text);};
  function set(page){managed=!page.readonly;rows=page.rows||[];total=page.total??rows.length;hasMore=!!page.has_more;cursor=page.next_before;draw();}

  function line(item){
    const id='nt-'+item.id,fact=facts(item,UI,getHass),shown=open.has(item.id),message=item.message||item.error||'';
    return '<article data-nt-row data-activity-id="'+escape(item.id)+'"'+(item.unread?' data-unread':'')+'>'
      +K.row({icon:icon(item.icon),tone:toneOf(item),title:nameOf(item),sub:message,tag:'button',end:'<time class="dk-v" datetime="'+new Date(item.time*1000).toISOString()+'">'+escape(ago(item.time))+'</time>',attrs:{'data-nt-open':item.id,'aria-expanded':String(shown),'aria-controls':id}})
      +'<div class="dk-fold" id="'+escape(id)+'"'+(shown?'':' hidden')+'>'+[fact.when,...(item.status==='sent'?[]:[fact.state]),...fact.times.map(x=>x.text),...fact.lines].map(text=>K.note(text)).join('')
      +(managed?K.pill(t('Delete'),{icon:icon('mdi:delete-outline'),attrs:{'data-nt-delete':item.id,'aria-label':t('Delete this activity'),disabled:!!busy}}):'')+'</div></article>';
  }
  function group(first,items){
    const key='g:'+first.id,shown=open.has(key);
    return '<article data-nt-row data-nt-group'+(items.some(item=>item.unread)?' data-unread':'')+'>'+K.row({icon:icon(first.icon),tone:toneOf(first),title:nameOf(first),sub:t('{0} more like this, {1}',items.length,span(items.at(-1).time,items[0].time)),tag:'button',end:K.chev(true),attrs:{'data-nt-open':key,'aria-expanded':String(shown)}})+'</article>'
      +(shown?items.map(line).join(''):'');
  }
  const priceLine=item=>'<article data-nt-row data-nt-pending="'+escape(item.id)+'">'+K.row({icon:icon('mdi:gas-station'),tone:'fuel',title:item.title,sub:item.text,end:K.pill(t('Set price'),{tone:'warn',attrs:{'data-nt-price':item.id}})})+'</article>';

  /* The lines of one day: the first of a run of identical ones in full, two or more others folded behind it. */
  function dayLines(items){
    let out='';
    for(let i=0;i<items.length;){
      const first=items[i];if(first.pending){out+=priceLine(first);i++;continue;}
      let end=i+1;while(end<items.length&&!items[end].pending&&twin(first,items[end]))end++;
      out+=line(first);const rest=items.slice(i+1,end);out+=rest.length>1?group(first,rest):rest.map(line).join('');i=end;
    }
    return out;
  }
  function draw(){
    /* Where the keyboard is, kept while a request runs: its button is disabled or gone until the answer is drawn. */
    const focus=root.getRootNode().activeElement,before=[...root.querySelectorAll('[data-nt-row]')];
    if(focus&&root.contains(focus)){
      const d=focus.dataset,by=name=>'[data-nt-'+name+'="'+CSS.escape(d['nt'+name[0].toUpperCase()+name.slice(1)])+'"]',older=focus.matches('[data-nt-more]');
      place={own:d.ntOpen?by('open'):d.ntDelete?by('delete'):d.ntPrice?by('price'):focus.matches('.nt-clear')?'.nt-clear':older?'[data-nt-more]':'',at:older?before.length:before.indexOf(focus.closest('[data-nt-row]')),older};
    }else if(focus||document.activeElement!==document.body)place=null;
    const unread=Number(UI.unread)||0,oldest=rows.length&&hasMore?rows.at(-1).time:-Infinity;
    const all=rows.map((item,i)=>({...item,unread:i<unread})).concat((UI.pending?.()||[]).filter(item=>item.time>=oldest).map(item=>({...item,pending:true}))).sort((a,b)=>b.time-a.time);
    const days=[];for(const item of all){const day=dayOf(item.time);if(days.at(-1)?.day===day)days.at(-1).items.push(item);else days.push({day,items:[item]});}
    const clear=total&&managed?'<button type="button" class="nt-clear" data-nt-clear'+(busy?' disabled':'')+'>'+icon('mdi:delete-outline')+escape(t('Delete all'))+'</button>':'';
    root.innerHTML=(days.map(({day,items},i)=>'<div class="dk-lab"><h4>'+escape(day)+'</h4>'+(i?'':clear)+'</div>'+'<div class="dk-list nt-list">'+dayLines(items)+'</div>').join('')
      ||'<div class="nt-none">'+K.icon(icon('mdi:bell-check-outline'),'charge')+escape(t('No notification activity yet.'))+'</div>')
      +(!managed?K.note(t('Restart Home Assistant to enable activity deletion and Load more.'),{'data-center':true}):busy==='more'?'<div class="nt-load" role="status" aria-label="'+escape(t('Loading activity'))+'">'+UI.loaderHtml('sliders')+'</div>':hasMore?K.go(t('Show older'),{quiet:true,attrs:{'data-nt-more':true,disabled:!!busy}}):'');
    if(!place?.own)return;
    /* a deleted line hands the focus to the one that took its place, "Show older" to the first line it brought */
    const lines=[...root.querySelectorAll('[data-nt-row]')],{own,at,older}=place,usable=node=>node&&!node.disabled?node:null;
    const next=(older&&lines.length>at?lines[at].querySelector('button'):null)||usable(root.querySelector(own))||(busy?null:(at>=0?lines[Math.min(at,lines.length-1)]?.querySelector('button'):null)||root.querySelector('button'));
    next?.focus({preventScroll:true});if(!busy)place=null;
  }
  async function perform(action,id){
    if(busy||dead)return;busy=action;draw();
    try{
      if(action==='more'){const page=await request('notifications_history',{limit:PAGE,before:cursor});if(dead)return;rows.push(...page.rows);total=page.total;hasMore=page.has_more;cursor=page.next_before;}
      else{
        const page=await request('notifications_history_delete',action==='all'?{all:true}:{id});if(dead)return;
        if(action==='all')set(page);else{const index=rows.findIndex(item=>item.id===id);if(index>=0&&index<(Number(UI.unread)||0))UI.unread--;rows=rows.filter(item=>item.id!==id);total=page.total;if(!rows.length)rows=page.rows;hasMore=rows.length<total;cursor=hasMore?rows.at(-1)?.id:null;}
        notify(action==='all'?'Notification activity cleared.':'Activity deleted.');
      }
    }catch(error){if(!dead)notify(managementError(error),true);}
    finally{if(!dead){busy='';draw();}}
  }
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button||dead)return;const data=button.dataset;
    if(data.ntOpen!==undefined){
      const key=data.ntOpen,shown=!open.has(key);if(shown)open.add(key);else open.delete(key);
      if(key.startsWith('g:'))draw();else{button.setAttribute('aria-expanded',String(shown));button.nextElementSibling.hidden=!shown;}
    }
    else if(data.ntPrice!==undefined)(UI.pending?.()||[]).find(item=>item.id===data.ntPrice)?.open();
    else if(data.ntDelete!==undefined)perform('delete',data.ntDelete);
    else if(data.ntMore!==undefined)perform('more');
    else if(data.ntClear!==undefined)ask(t('Delete all notification activity?'),t('Alert settings and charging records stay.'),t('Delete all')).then(ok=>{if(ok)perform('all');});
  });
  return {set,destroy(){dead=true;}};
}
