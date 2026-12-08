/* The one reading and compiling of the stored notification settings, shared by the Alert Center page and the Control
   Center's native Alert Center. read() turns notifications_get's value into the editable state (preferences, phones,
   quiet hours, live notifications, saved custom alerts); compile() turns that state back into the value that
   notifications_set stores. Both editors therefore write the same rules: a rule is enabled when its preference is on
   and a phone is chosen; the master switch (value.enabled) never changes a rule's own preference. */
import {LIVE_DEFAULTS} from './companion-live.js?v=2.1.0&rev=20261208-04';

export function readNotifications(NF,value,recipients=[]){
  const expected=value||{},rules=expected.rules||[];
  const extras=rules.filter(rule=>!NF.EV[rule.preset||rule.id]);
  const storedUI=expected.ui||{},firstRule=rules[0],quiet=firstRule?.quiet;
  const freshInstall=!expected.ui&&!rules.length;
  const n=NF.norm({...(freshInstall?{url:'/deepal-companion-card'}:{}),devices:[...new Set(rules.flatMap(rule=>rule.devices||[]))],fresh:firstRule?.fresh,...storedUI,quiet:{...(quiet?{on:quiet.enabled,from:quiet.from,to:quiet.to,mode:quiet.mode}:{}),...storedUI.quiet},local:true});
  n.on=expected.enabled;
  // Older saves omit fields equal to their defaults. Recover those fields from
  // the saved rules instead of silently adopting a new release's defaults.
  for(const rule of rules){const id=rule.preset||rule.id,sp=NF.EV[id];if(sp){n.events[id]={...n.events[id],on:rule.enabled,delay:rule.delay/60,repeat:rule.repeat/60,max:rule.max_sends,sev:rule.severity,title:rule.title,text:rule.message,icon:rule.data?.notification_icon||sp.icon,actions:rule.buttons||[],...rule.preset_options,...storedUI.events?.[id]};n.events[id].title ||= rule.title;n.events[id].text ||= rule.message;}}
  n.devices=n.devices.map(device=>{const match=recipients.filter(row=>row.legacy_service===device);return match.length===1?match[0].svc:device;});
  const live={enabled:false,devices:[],min_interval:300,battery_step:5,show_timer:true,max_age:1800,...expected.live_charging};
  const liveMore={live_climate:{...LIVE_DEFAULTS.climate,...expected.live_climate},live_open:{...LIVE_DEFAULTS.open,...expected.live_open}};
  /* The condition rows of custom alerts made with the alert editor, by rule id (rules written by hand have none). */
  const custom=Object.fromEntries(Object.entries(storedUI.custom&&typeof storedUI.custom==='object'?storedUI.custom:{}).filter(([id])=>extras.some(rule=>rule.id===id)));
  return {n,extras,live,liveMore,freshInstall,custom};
}

/* presetRules: NF.localRules(hass,{...config,notify:n}) for the current state (the conditions of this car).
   custom: the editable condition rows of custom alerts (ui.custom); an editor that does not change them passes back what
   read() gave it. A custom alert made from rows follows the shared quiet hours and link, as the preset alerts do. */
export function compileNotifications(NF,{n,extras,live,liveMore,recipients=[],presetRules,custom={}}){
  if(n.devices.some(device=>!recipients.some(row=>row.svc===device)))throw Error('Select your current Mobile App phone again. A saved recipient is unavailable.');
  const ui=NF.norm(n);
  for(const [id,event]of Object.entries(ui.events)){event.title ||= NF.EV[id].title;event.text ||= NF.EV[id].text;}
  const kept=Object.fromEntries(Object.entries(custom||{}).filter(([id])=>extras.some(rule=>rule.id===id)));
  if(Object.keys(kept).length)ui.custom=kept;
  const quiet={enabled:n.quiet.on,from:n.quiet.from,to:n.quiet.to,mode:n.quiet.mode==='skip'?'skip':'silent'};
  extras=extras.map(rule=>kept[rule.id]?{...rule,quiet:{...quiet},url:n.url||'/deepal-companion'}:rule);
  return {enabled:n.on,ui,
    live_charging:{...live,devices:n.devices.slice(),url:n.url||''},
    live_climate:{...liveMore.live_climate,devices:n.devices.slice(),url:n.url||''},
    live_open:{...liveMore.live_open,devices:n.devices.slice(),url:n.url||''},
    rules:[...presetRules.map(rule=>({...rule,enabled:n.events[rule.preset].on&&n.devices.length>0,clear_on_resolve:true})),...extras]};
}
