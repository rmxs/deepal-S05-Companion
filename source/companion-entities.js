const companionSettingsAppCss=':host{container-type:inline-size}.tabbar{position:static}.tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));overflow:visible;cursor:default;gap:6px}@container(max-width:639px){.tabs{grid-template-columns:repeat(3,minmax(0,1fr))}}@container(max-width:499px){.tabs{grid-template-columns:repeat(2,minmax(0,1fr))}}@container(max-width:299px){.tabs{grid-template-columns:1fr}}.tabs .vpill,.tn{display:none!important}.tabs button{min-width:0;white-space:normal;min-height:46px;justify-content:flex-start;border-radius:10px;padding:9px 10px;text-align:left;font-size:12px}.tabs button .i{flex:none}.tabs.hp>button.on{background:var(--cp-on-bg);border-color:var(--cp-on-line);color:var(--cp-accent)}input:not([type=checkbox]):not([type=color]),select{height:44px;min-height:44px;max-height:44px;box-sizing:border-box}input:not([type=checkbox]):not([type=color]),select{font-size:14px}.opt{flex-wrap:wrap;gap:10px}.opt .ol{min-width:0}.seg{flex-wrap:wrap}.sw-c{min-height:44px}.sw-c input[type=color]{min-height:30px;max-height:30px;width:40px;height:30px;border-radius:6px}.lvhead,.lvrow{grid-template-columns:minmax(0,1fr) 90px 90px;gap:8px}.row{box-sizing:border-box}.row:has(>span>small){padding-top:4px;padding-bottom:4px}.swb{padding-top:0;padding-bottom:0}.row.tgnum{padding-top:0;padding-bottom:0}.seg{min-height:44px;box-sizing:border-box}.btn.sm{min-height:var(--cp-ctl-h)}.field.inline{flex-direction:column;align-items:stretch;gap:4px}@media(max-width:420px){.tabs{grid-template-columns:minmax(0,1fr)}.lvhead,.lvrow{grid-template-columns:minmax(0,1fr) 62px 62px}.lvrow input[type=number]{padding:8px 4px}.sw-c{gap:8px;font-size:12px}.sw-c input[type=color]{flex-basis:34px;width:34px}}';
/* Entity fields: a built-in search list under the field. A native <datalist> offers nothing usable on iPhone, and Home
 * Assistant's own picker is not always loaded where the card runs. The typed text stays a normal field value. */
const ENTITY_FIELD_ATTRS='data-entity-pick role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"';
const ENTITY_PICK_LIMIT=100;
/* Entity mapping offers only entities that can stand in for the chosen value: same domain and, when the automatic entity has
 * one, same device class. Entities of the car come first. */
function mappingRule(hass,config,key){
  const auto=resolveId(hass,{...config,entities:{}},key),deviceClass=hass?.states?.[auto]?.attributes?.device_class;
  const platform=hass?.entities?.[auto]?.platform||"deepal",prefix=effPrefix(hass,config)+"_";
  return {keep:state=>!deviceClass||state?.attributes?.device_class===deviceClass,
    car:id=>hass.entities?.[id]?.platform===platform||id.slice(id.indexOf(".")+1).startsWith(prefix)};
}
function entityMatches(hass,query,domain,rule){
  const words=String(query||"").toLowerCase().split(/\s+/).filter(Boolean),out=[];
  for(const [id,state] of Object.entries(hass?.states||{})){
    if(domain&&!id.startsWith(domain+"."))continue;
    if(rule&&!rule.keep(state))continue;
    const name=String(state?.attributes?.friendly_name||hass.entities?.[id]?.name||""),text=(id+" "+name).toLowerCase();
    if(words.every(word=>text.includes(word)))out.push([id,name]);
  }
  const other=row=>rule&&!rule.car(row[0])?1:0;
  return out.sort((a,b)=>other(a)-other(b)||(a[1]||a[0]).localeCompare(b[1]||b[0])||a[0].localeCompare(b[0])).slice(0,ENTITY_PICK_LIMIT);
}
function bindEntityPickers(widget){
  const root=widget.shadowRoot;let field=null,list=null,active=-1,picking=false;
  const close=()=>{const old=list,input=field;list=field=null;active=-1;input?.setAttribute("aria-expanded","false");input?.removeAttribute("aria-activedescendant");old?.remove();};
  const mark=index=>{
    const options=[...list.children];active=(index+options.length)%options.length;
    options.forEach((option,i)=>option.setAttribute("aria-selected",String(i===active)));
    field.setAttribute("aria-activedescendant",options[active].id);options[active].scrollIntoView({block:"nearest"});
  };
  const open=input=>{
    if(field!==input)close();
    const value=input.value.trim(),key=input.dataset.entityPick==="mapping"?String(widget._form.mkey||""):"";
    const rows=widget._hass?.states?.[value]?[]:entityMatches(widget._hass,value,key.split(".")[0],key?mappingRule(widget._hass,widget._cfg,key):null);
    if(!rows.length)return close();
    if(!list){list=document.createElement("div");list.className="ep-list";list.id="entity-pick-list";list.setAttribute("role","listbox");list.setAttribute("data-ha-name","");(input.closest("label")||input).after(list);}
    field=input;active=-1;input.removeAttribute("aria-activedescendant");input.setAttribute("aria-expanded","true");input.setAttribute("aria-controls",list.id);
    list.innerHTML=rows.map(([id,name],i)=>'<div class="ep-opt" role="option" aria-selected="false" id="entity-pick-'+i+'" data-entity="'+esc(id)+'"><b>'+esc(name||id)+'</b><small>'+esc(id)+'</small></div>').join("");
    list.scrollTop=0;
  };
  const choose=id=>{
    const input=field;if(!input)return;close();input.value=id;picking=true;
    input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));picking=false;
  };
  const isField=node=>!!node?.matches?.("input[data-entity-pick]");
  root.addEventListener("focusin",event=>{if(isField(event.target))open(event.target);});
  root.addEventListener("input",event=>{if(!picking&&isField(event.target))open(event.target);});
  root.addEventListener("focusout",event=>{if(event.target===field&&!list?.contains(event.relatedTarget))close();});
  /* keeps the field focused (and the phone keyboard up) while an option is tapped; touch scrolling fires no mousedown */
  root.addEventListener("mousedown",event=>{if(event.target.closest?.(".ep-list"))event.preventDefault();});
  root.addEventListener("click",event=>{
    const option=event.target.closest?.(".ep-opt");if(option)return choose(option.dataset.entity);
    if(isField(event.target)&&!list)open(event.target);
  });
  root.addEventListener("keydown",event=>{
    if(!isField(event.target))return;
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){
      event.preventDefault();if(!list)open(event.target);
      if(list)mark(active<0?(event.key==="ArrowDown"?0:-1):active+(event.key==="ArrowDown"?1:-1));
    }else if(event.key==="Enter"&&list&&active>=0){event.preventDefault();choose(list.children[active].dataset.entity);}
    else if(event.key==="Escape"&&list){event.preventDefault();event.stopPropagation();close();}
  });
}
/* Use HA names/selectors while keeping the stable mapping keys in storage. */
const settingsConnected=DeepalS05Settings.prototype.connectedCallback;
const settingsDisconnected=DeepalS05Settings.prototype.disconnectedCallback;
DeepalS05Settings.prototype.connectedCallback=function(){settingsConnected.call(this);I18N.subs.add(this);};
DeepalS05Settings.prototype.disconnectedCallback=function(){I18N.subs.delete(this);settingsDisconnected.call(this);};
DeepalS05Settings.prototype._force=function(){if(this.isConnected&&this._cfg)this._render();};
Object.defineProperty(DeepalS05Settings.prototype,"hass",{set(hass){this._hass=hass;if(!hass)return;I18N.request(hass.locale?.language||hass.language||"en");}});
DeepalS05Settings.prototype._entityRoleName=function(key,config){
  const id=resolveId(this._hass,config,key);
  const name=this._hass?.states?.[id]?.attributes?.friendly_name||this._hass?.entities?.[id]?.name;
  if(name)return name;
  const label=(key.split(".")[1]||key).replaceAll("_"," ");return T(label.charAt(0).toUpperCase()+label.slice(1));
};
const settingsBind=DeepalS05Settings.prototype._bind;
const settingsLayout=DeepalS05Settings.prototype._tabLayout;
DeepalS05Settings.prototype._tabLayout=function(config){
  if(this.mode==="app")return settingsLayout.call(this,config);
  const lang=this._hass?.locale?.language||"en";
  return '<h4>'+ico('sliders')+esc(T("Card design"))+'</h4>'+this._opt(T("Design"),this._sel("companion_design",config.companion_design||"",[["",T("Use profile design")],["mobile",T("Mobile")],["tablet",T("Tablet")],["energy",T("Energy")],["minimal",T("Minimal")],["cockpit",T("Modern Cockpit")],["ultra",T("Ultra minimal")]]))+this._opt(T("Maximum width (px)"),this._num("companion_width",config.companion_width||0,"1"),T("0 = automatic; otherwise 280–1600 px."))+settingsLayout.call(this,config);
};
DeepalS05Settings.prototype._bind=function(){
  settingsBind.call(this);
  if(!this._entityPickers){this._entityPickers=true;bindEntityPickers(this);}
  window.__DEEPAL_COMPANION_UI?.enhanceChoices(this.shadowRoot,this._hass);
  {
    const style=document.createElement('style');
    style.textContent=companionSettingsAppCss+(this.mode==='app'?':host{overflow:visible;max-height:none}.hd,.tabbar{touch-action:pan-y}.settings{overflow:visible;max-height:none}':'');
    this.shadowRoot.append(style);
  }
  this.shadowRoot.querySelector('[data-set="_mkey"]')?.setAttribute("data-ha-name","");
};
