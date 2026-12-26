import {bindProfileField,syncProfileDesign} from './profile-field.js?v=2.1.5&rev=20261226-15';
import {costFrame,costCardContent,applyCostDesign,updateCostHeader,renderSessionList,energyChartMarkup,bindEnergyChartZoom} from './companion-cost-design.js?v=2.1.5&rev=20261226-15';
import "/deepal_companion/frontend/companion-card.js?v=2.1.5&rev=20261226-15";

const PRECOND_SVG='<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path style="fill:currentColor;stroke:none" transform="translate(1 3.273) scale(0.03051)" fill-rule="evenodd" d="M46 548 L46 557 L48 562 L51 566 L61 571 L618 571 L627 567 L631 562 L633 557 L633 548 L630 542 L625 537 L617 534 L292 534 L291 535 L280 535 L279 534 L62 534 L54 537 L48 543 Z M506 0 L498 4 L492 12 L491 17 L491 65 L490 66 L470 55 L453 43 L442 39 L430 42 L425 47 L422 54 L423 65 L429 73 L478 104 L483 106 L491 112 L491 140 L492 141 L492 151 L491 152 L491 214 L489 215 L479 210 L474 206 L457 197 L389 156 L380 155 L371 159 L365 167 L364 177 L366 183 L372 190 L402 207 L410 213 L419 217 L447 235 L469 247 L470 249 L373 303 L367 309 L365 313 L364 323 L366 329 L373 336 L377 338 L388 338 L413 325 L452 302 L478 289 L489 282 L491 283 L491 366 L485 371 L470 379 L428 405 L424 410 L422 416 L422 424 L425 431 L429 435 L435 438 L446 438 L457 432 L465 426 L489 413 L490 414 L490 469 L491 473 L497 481 L503 484 L511 485 L520 481 L524 477 L527 471 L527 457 L528 456 L527 453 L527 434 L528 433 L528 415 L529 414 L544 422 L567 438 L574 441 L583 441 L589 438 L594 433 L597 423 L596 416 L594 412 L589 407 L540 376 L528 367 L528 283 L529 282 L538 286 L548 293 L559 298 L612 329 L616 383 L620 392 L623 395 L632 399 L641 398 L646 395 L652 387 L653 384 L652 362 L651 361 L651 351 L652 350 L697 375 L709 374 L713 372 L718 366 L720 362 L720 351 L718 347 L709 339 L686 327 L670 317 L672 315 L706 299 L711 294 L714 287 L714 280 L712 274 L708 269 L700 265 L691 265 L656 282 L654 282 L632 294 L628 294 L612 284 L601 279 L594 274 L566 259 L559 254 L552 251 L550 248 L629 205 L688 237 L699 238 L705 236 L709 233 L714 224 L714 216 L712 210 L705 203 L672 186 L670 183 L711 161 L716 156 L718 152 L719 142 L717 137 L712 131 L704 128 L698 128 L680 136 L655 150 L654 149 L654 143 L655 142 L658 117 L659 116 L658 105 L656 101 L649 95 L641 93 L635 94 L627 99 L622 109 L622 115 L620 122 L620 128 L619 129 L619 135 L618 136 L618 142 L617 143 L613 171 L610 174 L529 217 L528 216 L528 113 L538 105 L543 103 L592 72 L597 64 L598 55 L595 47 L590 42 L586 40 L578 39 L567 43 L529 67 L528 66 L528 14 L527 11 L520 3 L513 0 Z M243 0 L236 2 L228 10 L208 47 L199 61 L194 72 L181 93 L177 101 L176 111 L179 118 L183 122 L189 125 L222 125 L224 127 L225 146 L230 168 L236 183 L258 224 L264 241 L266 251 L266 265 L262 284 L254 301 L230 337 L218 359 L213 371 L208 394 L208 421 L212 440 L218 456 L229 476 L238 487 L247 491 L256 491 L265 487 L271 480 L273 475 L273 463 L271 458 L262 445 L254 426 L252 417 L253 395 L256 384 L263 368 L289 327 L299 307 L306 287 L307 277 L308 276 L308 268 L309 267 L308 242 L303 220 L297 205 L288 187 L283 180 L273 159 L268 144 L267 127 L269 125 L302 125 L305 124 L313 117 L315 111 L315 104 L310 93 L294 67 L290 58 L285 51 L262 9 L256 3 L252 1 Z M67 0 L56 5 L51 12 L46 23 L42 28 L20 69 L7 90 L1 102 L1 107 L0 108 L2 116 L10 124 L13 125 L46 125 L49 127 L50 144 L55 165 L64 186 L84 221 L90 237 L92 247 L92 266 L87 285 L74 309 L57 332 L47 348 L39 364 L32 391 L32 417 L33 418 L34 428 L37 439 L47 461 L56 475 L65 486 L75 491 L85 491 L93 487 L98 482 L101 475 L101 462 L98 456 L84 437 L78 423 L76 415 L76 393 L80 381 L88 365 L113 329 L126 305 L134 280 L135 264 L136 263 L135 241 L130 219 L114 185 L99 159 L93 141 L92 127 L96 125 L127 125 L131 123 L138 115 L139 103 L86 8 L81 3 L77 1 Z"/></svg>';
const escape = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const SESSION_PAGE_SIZE = 6;
const tabFragments={card:'settings',charging:'chargers',costs:'history',notifications:'notifications',preconditioning:'preconditioning',logs:'logs',health:'health',maintenance:'maintenance','control-center':'control-center',/* aliases: the page names also work as links; the first key of a mode stays the one written to the address */settings:'settings',sessions:'history',history:'history','charging-profiles':'chargers',chargers:'chargers',charger:'chargers','charger-limit':'chargers',overview:'control-center'};
/* The Control Center is the only application. Every old page address and every internal page name is a route into one of its
   workspaces, never a second interface. Old fragments (#card, #sessions, #notifications ...) keep working and are rewritten
   in place (no extra history entry) to #control-center/<workspace>; an unknown fragment falls back to the Overview. */
const WORKSPACE_OF_MODE={settings:'card',chargers:'tariffs',history:'sessions',notifications:'alerts',preconditioning:'schedules',logs:'activity',maintenance:'maintenance',health:'diagnostics'};
const WORKSPACE_KINDS=new Set([...Object.values(WORKSPACE_OF_MODE),'charger-setup','energy','fuel','plan','attention','quiet','comfort','protection','charge','battery-history','record','maintenance-new','data','location','location-setup','alerts-rules','alerts-delivery','live']);
const CHARGER_FRAGMENTS=new Set(['charger','charger-limit']);
const routeFromHash=()=>{
  const [head,sub]=location.hash.slice(1).split('/');if(!head)return null;
  if(head==='control-center'||head==='overview')return sub==='settings'?{view:'settings'}:sub&&WORKSPACE_KINDS.has(sub)?{kind:sub}:{};
  const mode=tabFragments[head];if(!mode)return {};
  if(CHARGER_FRAGMENTS.has(head))return {kind:'charger-setup',legacy:true};
  if(mode==='history'&&(sub==='battery'||sub==='battery-history'))return {kind:'battery-history',legacy:true};
  return {kind:WORKSPACE_OF_MODE[mode],legacy:true};
};
const hashOfRoute=route=>'#control-center'+(route?.view==='settings'?'/settings':route?.kind?'/'+route.kind:'');
class DeepalCompanionPanel extends HTMLElement {
  constructor(){
    super();this.attachShadow({mode:"open"});this.vehicles=[];this.selected={};this.mode="control-center";this.pendingRoute=routeFromHash();this.tab="layout";this.message="";this.queue=Promise.resolve();
    const UI=window.__DEEPAL_COMPANION_UI,style=document.createElement('style'),boot=document.createElement('div');this.stylesReady=false;
    style.textContent=':host{display:block;background:var(--primary-background-color);color:var(--primary-text-color)}.companion-surface[hidden],.companion-boot[hidden]{display:none!important}.companion-boot{display:flex;justify-content:center;align-items:flex-start;padding-top:40px;min-height:220px;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif}'+UI.loaderCss;
    boot.className='companion-boot';boot.setAttribute('aria-label',window.__DEEPAL_COMPANION_UI.t('Loading Deepal Companion'));boot.innerHTML=UI.loaderHtml('trunk');this.shadowRoot.append(style,boot);
    this.shadowRoot.addEventListener("click",e=>this.click(e));
    this.shadowRoot.addEventListener("keydown",e=>{if(e.target.name==="profile_name"&&e.key==="Enter"){e.preventDefault();e.target.blur();}});
    this.shadowRoot.addEventListener("change",e=>{
      if(e.target.name==="vehicle"){const car=this.vehicles.find(v=>v.id===e.target.value);if(car)this.select(car.id,car.views[0]?.id);}
      if(e.target.name==="view")this.select(this.selected.vehicle_id,e.target.value);
      if(e.target.name==="profile_name"&&!e.target.parentElement.dataset.picking)this.renameProfile(e.target);
      if(e.target.name==="session_location")this.filterSessions(e.target.value);
      if(e.target.name==="session_sort")this.filterSessions(this.sessionLocation||"",e.target.value);
      if(e.target.name==="companion_design")this.patch({companion_design:e.target.value,companion_width:0});
      if(e.target.name==="companion_width"){
        const width=Number(e.target.value);
        e.target.setCustomValidity(Number.isFinite(width)&&(width===0||width>=280&&width<=1600)?'':this.t('Use 0 for automatic, or 280–1600 pixels.'));
        if(e.target.reportValidity())this.patch({companion_width:width});
      }
    });
  }
  /* The address always names the Control Center (and the open workspace); nothing here ever opens a second interface. */
  syncModeHash(route=null,replace=true){const hash=hashOfRoute(route);if(location.hash!==hash)history[replace?'replaceState':'pushState'](history.state,'',location.pathname+location.search+hash);}
  async flushAutosave(){try{await this.localBoard?.flush?.();await this.costs?.flush?.();}catch(_){}}
  /* An old page name (settings, history, notifications ...) opens its workspace inside the Control Center. */
  async navigateMode(mode){
    const kind=WORKSPACE_OF_MODE[mode];
    if(!this.selected.vehicle_id)return;
    if(!kind&&mode!=='control-center')return;
    this.openRoute(kind?{kind}:{});
  }
  /* Delivers a route to the mounted Control Center, or keeps it until the Control Center has mounted. */
  openRoute(route){
    const center=this.controlCenter;
    /* The Control Center is the only board: a route is delivered to the mounted one, or kept until it mounts. The old
       identity check could strand a route when a rebuild left the handle stale, leaving the workspace closed. */
    if(center&&!center.destroyed&&center.openRoute){this.pendingRoute=null;center.openRoute(route);}
    else this.pendingRoute=route;
  }
  takeRoute(){const route=this.pendingRoute;this.pendingRoute=null;if(route&&route.legacy)this.syncModeHash(route);return route;}
  /* Mounts the open page behind the shared loader. A page that has not answered after 45 s is given up and shows the error box with Try again, so the loader can never stay forever. */
  async loadStage(){
    const request=this.navigationVersion=(this.navigationVersion||0)+1;
    const stage=this.shadowRoot.querySelector('.stage');stage.classList.add('is-loading');stage.setAttribute('aria-busy','true');
    const ensureLoader=()=>{if(!stage.querySelector(':scope>.stage-loader')){const loader=document.createElement('div');loader.className='stage-loader';loader.innerHTML=window.__DEEPAL_COMPANION_UI.loaderHtml('trunk');stage.append(loader);}};
    const observer=new MutationObserver(ensureLoader);observer.observe(stage,{childList:true});ensureLoader();
    let giveUp;
    try{
      const slow=new Promise(resolve=>{giveUp=setTimeout(()=>resolve('slow'),45000);this._cancelLoad=()=>resolve('gone');});
      const result=await Promise.race([Promise.all([this.mount(),new Promise(resolve=>setTimeout(resolve,1000))]),slow]);
      if(result==='slow'&&request===this.navigationVersion){this.mountRevision=(this.mountRevision||0)+1;stage.innerHTML='<section class="box"><p role="alert">'+escape(this.t('This page is taking too long to load. Check the connection to Home Assistant, then try again.'))+'</p><button data-action="retry-page">'+this.t('Try again')+'</button></section>';}
    }
    finally{clearTimeout(giveUp);observer.disconnect();stage.querySelectorAll(':scope>.stage-loader').forEach(loader=>loader.remove());if(request===this.navigationVersion){const active=this.shadowRoot.querySelector('.stage');active?.classList.remove('is-loading');active?.removeAttribute('aria-busy');}}
  }
  async renameProfile(field){
    const name=field.value.trim(),owner={...this.selected},current=this.vehicles.find(v=>v.id===owner.vehicle_id)?.views.find(v=>v.id===owner.view_id);
    if(!name){field.value=current?.name||"";this.status(this.t("Enter a card profile name."));return;}
    if(name===current?.name)return;this.pending=(this.pending||0)+1;this.status(this.t("Saving…"),"saving");
    this.queue=this.queue.catch(()=>{}).then(()=>this.request("view",{action:"rename",name},owner)).then(async()=>{this.listSignature=null;await this.refresh();this.status(this.t("Saved"),"success");}).catch(error=>{if(field.isConnected)field.value=current?.name||'';this.status(error.message||String(error),'error');}).finally(()=>this.pending--);return this.queue;
  }
  t(en,...a){return window.__DEEPAL_COMPANION_UI.t(en,...a);}
  set hass(hass){
    this._hass=hass;
    const scheme=hass?.themes?.darkMode===false?'light':'dark';
    if(this._scheme!==scheme){this._scheme=scheme;this.style.setProperty('--deepal-scheme',scheme);this.style.colorScheme=scheme;
      /* WCAG AA: how much of a coloured or grey text colour is kept (the rest is the theme text colour) and how strong a switched-off track is. Every workspace inherits these; the vehicle card does not set them. */
      for(const [name,light,dark]of [['ink-keep','40%','85%'],['accent-keep','45%','70%'],['muted-keep','75%','90%'],['track-mix','52%','42%'],['edge-keep','55%','100%']])this.style.setProperty('--cp-'+name,scheme==='light'?light:dark);
      window.__DEEPAL_COMPANION_UI.switchTones(this,'green',scheme==='dark',true);}
    if(this.settings)this.settings.hass=hass;
    if(this.preview)window.__DEEPAL_COMPANION_UI.applyPreview(this.preview,hass,this.previewMode||"live");
    if(this.context)window.__DEEPAL_COMPANION_UI.context(hass,this.selected,this.config||{},this.context);
    this.controlCenter?.hassChanged?.();
    if(!this.loaded){this.loaded=true;this.refresh();}
  }
  /* Home Assistant pads a custom panel with the top safe-area inset itself (an inline style on ha-panel-custom). The panel then
     moves up into that padding, so the header's own padding is the only inset and the stuck header still clears the status bar. */
  syncHostInset(){this.toggleAttribute('data-host-inset',!!this.parentElement?.style.paddingTop);}
  connectedCallback(){this.syncHostInset();window.__DEEPAL_COMPANION_UI.confirm=this._sharedConfirm=(title,text,label)=>this.confirmDialog(title,text,label);this.healthBadgeTimer=setInterval(()=>{if(!document.hidden)this.refreshHealthBadge();},60000);window.__DEEPAL_COMPANION_UI.applyPalette(this,this.config||{});window.__DEEPAL_COMPANION_UI.watchLanguage(this.shadowRoot);this.hashListener=()=>{const route=routeFromHash();if(!route)return;if(this.selected.vehicle_id)this.openRoute(route);else this.pendingRoute=route;if(route.legacy||(!route.kind&&!route.view&&location.hash!=='#control-center'))this.syncModeHash(route);};window.addEventListener('hashchange',this.hashListener);if(!this.pendingRoute?.legacy)this.syncModeHash(this.pendingRoute);if(this._hass)this.refresh();this._unwatchConnection?.();this._unwatchConnection=window.__DEEPAL_COMPANION_UI.watchConnection(()=>this._hass,()=>{this.fetching=false;this.refreshFailures=0;if(this.connectionLost){this.connectionLost=false;this.status(this.t('Connection restored.'),'success');}if(!this.pending&&!this.localBoard?.busy)this.refresh();},()=>{/* The socket never came back (phone slept): reload the page like a manual refresh, unless there are unsaved changes. */if(this.pending||this.localBoard?.busy||this.localBoard?.dirty||this.costs?.dirty){this.connectionLost=true;this.status(this.t('Connection lost. Save or cancel your changes, then reload the page.'),'warning');return;}location.reload();});}
  disconnectedCallback(){if(window.__DEEPAL_COMPANION_UI.confirm===this._sharedConfirm)window.__DEEPAL_COMPANION_UI.confirm=null;clearInterval(this.healthBadgeTimer);clearTimeout(this.retryTimer);this._cancelLoad?.();this._cancelLoad=null;window.removeEventListener('hashchange',this.hashListener);this._unwatchConnection?.();this._unwatchConnection=null;this.sessionDialog?.remove();this.localBoard?.destroy();this._dashboardDialog?.remove();this._dashboardDialog=null;clearTimeout(this.statusTimer);this.context?._compEnergyHost?.energyCleanup?.();this.mountRevision=(this.mountRevision||0)+1;this.unsubscribe?.();this.unsubscribe=null;this.previewObserver?.disconnect();window.removeEventListener("resize",this.previewWindowResize);this.previewWindowResize=null;window.__DEEPAL_COMPANION_UI.pruneLanguage?.();}
  request(op,data={},owner=this.selected){
    // A dropped connection (app back from the background) rejects with a plain object: turn it into readable text.
    return this._hass.callWS({type:"deepal_companion/request",op,vehicle_id:owner.vehicle_id,view_id:owner.view_id,data}).catch(error=>{throw (window.__DEEPAL_COMPANION_UI?.readableError||(value=>value))(error);});
  }
  setHealthResult(result){
    /* The Control Center owns the visible Health badge: hand it the same answer so its chip shows what was just measured. */
    const center=this.shadowRoot.querySelector('deepal-companion-control-center');
    if(center&&center.data){center.data.health=result;try{center.paintHead?.();}catch(_){/* chip only */}if(!center.healthRunning){try{center.repaintHealthHero?.();}catch(_){/* summary only */}}}
  }
  /* One health_get serves the badge and the Control Center when both ask within a few seconds (no duplicate request). */
  healthRequest(owner={...this.selected}){
    const key=owner.vehicle_id+'|'+owner.view_id,hit=this.healthShared;
    if(hit&&hit.key===key&&Date.now()-hit.at<5000)return hit.promise;
    const promise=this.request('health_get',{},owner);this.healthShared={key,at:Date.now(),promise};
    promise.catch(()=>{if(this.healthShared?.promise===promise)this.healthShared=null;});
    return promise;
  }
  async refreshHealthBadge(){
    if(this.healthBadgeBusy||!this.selected.vehicle_id)return;this.healthBadgeBusy=true;const owner={...this.selected},epoch=this.healthEpoch||0;
    try{const result=await this.healthRequest(owner);if(this.isConnected&&owner.vehicle_id===this.selected.vehicle_id&&epoch===(this.healthEpoch||0))this.setHealthResult(result);}catch(_){}finally{this.healthBadgeBusy=false;}
  }
  async refresh(){
    if(!this._hass||this.fetching){this.refreshAgain=true;return;}
    this.fetching=true;
    try{
      /* A socket that died without closing never answers: give up after 12 s so the refresh lock is released and the retry below can run. */
      /* the 12 s guard is cleared once the answer arrives, so a closed panel is not kept alive by the pending timer */
      let guard;const rows=await Promise.race([this._hass.callWS({type:"deepal_companion/request",op:"list"}),new Promise((_,no)=>{guard=setTimeout(()=>no(new Error("timeout")),12000);})]).finally(()=>clearTimeout(guard)).catch(error=>{throw (window.__DEEPAL_COMPANION_UI?.readableError||(value=>value))(error);});
      if(!this.isConnected)return;
      const signature=JSON.stringify(rows.map(v=>({id:v.id,name:v.name,views:v.views.map(p=>({id:p.id,name:p.name}))})));
      const changed=signature!==this.listSignature;
      /* A rebuild would destroy an editor with unsaved changes: keep the old signature so the next refresh rebuilds once it is saved or cancelled */
      const keep=changed&&!!(this.localBoard?.dirty||this.costs?.dirty);
      if(!keep)this.listSignature=signature;
      this.vehicles=rows;
      const user=String(this._hass.user?.id||'local');
      if(this.selectionUser!==user){const first=this.selectionUser===undefined;this.selectionUser=user;if(!first||!this.selected.vehicle_id){try{this.selected=JSON.parse(localStorage.getItem('deepal-companion-selection:'+user)||'null')||{};}catch(_){this.selected={};}}}
      const car=rows.find(v=>v.id===this.selected.vehicle_id)||rows[0],view=car?.views.find(v=>v.id===this.selected.view_id)||car?.views[0];
      if(car&&view)this.selected={vehicle_id:car.id,view_id:view.id};
      else{this.selected={};this.config=null;this.message="";clearTimeout(this.statusTimer);window.__DEEPAL_COMPANION_UI.applyPalette(this,{});}
      if(keep)this.status(this.t("Save or cancel your changes first."),"warning");
      else if(changed||!this.shadowRoot.querySelector("main")){this.render();await this.mount();}
      if(!this.unsubscribe&&this.isConnected){const unsubscribe=await this._hass.connection.subscribeMessage(message=>{
        if(!this.selected.vehicle_id||message.vehicle_id===this.selected.vehicle_id)this.refresh();
      },{type:"deepal_companion/subscribe"});if(this.isConnected)this.unsubscribe=unsubscribe;else unsubscribe();}
      this.refreshFailures=0;clearTimeout(this.retryTimer);
      /* the Control Center reads the same authoritative state: a change made anywhere (another tab, the card, the legacy pages) arrives here on the panel's own subscription, never from a second poll loop */
      this.localBoard?.refresh?.();
    }catch(error){this.status(error.message||String(error),'error');
      /* No recovery by hand: ask again after 3, 6, 12, 24 then every 30 seconds until Home Assistant answers. */
      if(this.isConnected){const wait=Math.min(30000,3000*2**Math.min(this.refreshFailures||0,4));this.refreshFailures=(this.refreshFailures||0)+1;clearTimeout(this.retryTimer);this.retryTimer=setTimeout(()=>{if(this.isConnected&&!document.hidden&&!this.pending&&!this.localBoard?.busy)this.refresh();else if(this.isConnected)this.refreshFailures=0;},wait);}
    }
    finally{this.fetching=false;if(this.refreshAgain){this.refreshAgain=false;queueMicrotask(()=>this.refresh());}}
  }
  async select(vehicle,view){
    await this.flushAutosave();
    if(this.pending||this.localBoard?.busy||this.localBoard?.dirty||this.costs?.dirty){
      this.status(this.t("Save your changes before switching card profiles."));
      const vehicle=this.shadowRoot.querySelector('[name=vehicle]'),profile=this.shadowRoot.querySelector('[name=view]');
      if(vehicle)vehicle.value=this.selected.vehicle_id;if(profile)profile.value=this.selected.view_id;
      return;
    }
    if(this.selected.vehicle_id!==vehicle)this.sessionLocation="";
    this.selected={vehicle_id:vehicle,view_id:view};try{localStorage.setItem('deepal-companion-selection:'+String(this._hass.user?.id||'local'),JSON.stringify(this.selected));}catch(_){}this.config=null;this.render();await this.mount();
  }
  /* The one markup of a page head (icon, title, subtitle). Pages build their head with this, so every head is the same. `after` is trusted markup placed beside the title (a count pill). */
  pageHeadInner(icon,title,subtitle,after=""){
    return '<span class="ph-icon"><ha-icon icon="'+icon+'" aria-hidden="true"></ha-icon></span><div class="ph-text">'+(after?'<div class="ph-row"><h2 class="ph-title">'+escape(title)+'</h2>'+after+'</div>':'<h2 class="ph-title">'+escape(title)+'</h2>')+'<p class="ph-sub">'+escape(subtitle)+'</p></div>';
  }
  render(){
    const car=this.vehicles.find(v=>v.id===this.selected.vehicle_id),view=car?.views.find(v=>v.id===this.selected.view_id),admin=!!this._hass?.user?.is_admin;
    this.sessionDialog?.remove();this.sessionDialog=null;this.previewObserver?.disconnect();window.removeEventListener("resize",this.previewWindowResize);this.previewWindowResize=null;this.preview=null;
    this.context?._compEnergyHost?.energyCleanup?.();this.localBoard?.destroy();this.localBoard=null;this.settings=null;this.costs=null;this.context=null;this.mountRevision=(this.mountRevision||0)+1;
    const vehicleField=this.vehicles.length===1?'<p class="vehicle-name">'+escape(car?.name)+'</p>':'<label>'+escape(this.t("Vehicle"))+'<select name="vehicle">'+this.vehicles.map(v=>'<option value="'+escape(v.id)+'"'+(v.id===car?.id?" selected":"")+'>'+escape(v.name)+'</option>').join("")+'</select></label>';
    const setup=this.vehicles.length>1?'<section class="box profile-setup">'+vehicleField+'</section>':"";
    const coffee='<div class="companion-support"><a href="https://ko-fi.com/leftk" target="_blank" rel="noopener noreferrer" aria-label="'+escape(this.t('Support Lefteris on Ko-fi (opens in a new tab)'))+'">'+escape(this.t('Support me on Ko-fi'))+'</a></div>';
    if(!this.shadowRoot.querySelector('link[rel=stylesheet]')){const link=document.createElement('link');link.rel='stylesheet';link.href='/deepal_companion/frontend/companion-panel.css?v=2.1.5&rev=20261226-15';link.addEventListener('load',()=>{this.stylesReady=true;window.__DEEPAL_COMPANION_UI.enhanceChoices(this.shadowRoot,this._hass);this.shadowRoot.querySelector('.companion-surface')?.removeAttribute('hidden');this.shadowRoot.querySelector('.companion-boot').hidden=true;this.previewWindowResize?.();});link.addEventListener('error',()=>{const boot=this.shadowRoot.querySelector('.companion-boot');boot.replaceChildren();const message=document.createElement('p'),retry=document.createElement('button');message.textContent=this.t('Dashboard styles could not be loaded.');retry.textContent=this.t('Try again');retry.onclick=()=>{link.remove();boot.innerHTML=window.__DEEPAL_COMPANION_UI.loaderHtml('trunk');this.render();this.mount();};boot.append(message,retry);});this.shadowRoot.append(link);}
    let surface=this.shadowRoot.querySelector('.companion-surface');if(!surface){surface=document.createElement('div');surface.className='companion-surface';this.shadowRoot.append(surface);}
    surface.hidden=!this.stylesReady;
    /* The Control Center is the one application: it carries the only navigation (Overview, Settings, Health), so the panel renders no tab bar. */
    this.toggleAttribute('data-control-center',true);
    const layout=!car||!view?"setup-layout":"control-layout";
    surface.innerHTML='<header><button class="menu" data-action="menu" aria-label="'+escape(window.__DEEPAL_COMPANION_UI.t("Menu"))+'">☰</button><h1><span class="app-title">Deepal Companion</span><span class="vehicle-title" data-ha-name>'+escape(car?.name||"")+'</span></h1></header><p class="status" role="status">'+escape(this.message)+'</p><main class="'+layout+'">'+(car&&view?setup+'<section class="stage"><p class="note">'+escape(this.t("Loading…"))+'</p></section>':this.setupInstructions(admin))+'</main>';
    const credit=document.createElement('div');credit.className='app-credit';credit.textContent='v'+window.__DEEPAL_COMPANION_UI.version+' · '+window.__DEEPAL_COMPANION_UI.credit;surface.querySelector('header').append(credit);this.syncHostInset();
    window.__DEEPAL_COMPANION_UI.enhanceChoices(this.shadowRoot,this._hass);bindProfileField(this);
  }
  setupInstructions(admin){
    const t=text=>escape(this.t(text));
    if(!admin)return '<section class="box vehicle-setup"><ha-icon icon="mdi:car-info" aria-hidden="true"></ha-icon><h2>'+t('Vehicle setup is needed')+'</h2><p>'+t('Ask an administrator to set up Deepal Companion or give your account access to the vehicle.')+'</p><button data-action="retry-setup">'+t('Check again')+'</button></section>';
    return '<section class="box vehicle-setup"><ha-icon icon="mdi:car-electric" aria-hidden="true"></ha-icon><h2>'+t('Set up your vehicle')+'</h2><p>'+t('No vehicle is ready in Deepal Companion yet.')+'</p><ol><li>'+t('Configure Deepal Alternative and check that your vehicle sensors are available.')+'</li><li>'+t('Open Settings → Devices & services → Add integration → Deepal Companion')+'</li><li>'+t('Confirm your vehicle, then return here.')+'</li></ol><div class="setup-actions"><a href="/config/integrations/dashboard?add=deepal_companion">'+t('Set up Deepal Companion')+'</a><button data-action="retry-setup">'+t('Check again')+'</button></div><p class="note setup-help">'+t('Already set up? Check the integration for an error, reload it, then tap Check again.')+'</p></section>';
  }
  status(message,kind="info"){

    if(kind==='info'&&/save.*changes|save or cancel/i.test(message||''))kind='warning';
    clearTimeout(this.statusTimer);this.message=message;this.unsavedWarning=["Save or cancel your changes first.","Save your changes first.","Save your changes before switching card profiles."].some(k=>message===this.t(k));
    const shown=kind==="error"?window.__DEEPAL_COMPANION_UI.tError(message):message;const node=this.shadowRoot.querySelector(".status");if(node){node.textContent=shown;node.hidden=!message;node.dataset.kind=kind;}
    if(message&&kind==="success")this.statusTimer=setTimeout(()=>this.status(""),2000);
  }
  async mount(){
    this.refreshHealthBadge();
    if(!this.selected.vehicle_id)return;
    const revision=this.mountRevision=(this.mountRevision||0)+1;
    this.localBoard?.destroy();this.localBoard=null;
    this.context?._compEnergyHost?.energyCleanup?.();
    this.previewObserver?.disconnect();window.removeEventListener('resize',this.previewWindowResize);this.previewWindowResize=null;
    this.preview?.remove();this.preview=null;this.settings=null;this.costs=null;this.context=null;
    try{
      const response=await this.request("config_get");
      if(revision!==this.mountRevision)return;
      (this.revisions||(this.revisions=new Map())).set(this.selected.vehicle_id+"|"+this.selected.view_id,response.revision);
      this.config=response.config;
      window.__DEEPAL_COMPANION_UI.applyPalette(this,this.config);
      this.context=window.__DEEPAL_COMPANION_UI.context(this._hass,this.selected,this.config);
      const stage=this.shadowRoot.querySelector(".stage");stage.innerHTML="";
      /* the Control Center is the only application: it mounts every workspace (card studio, sessions, alerts, schedules, maintenance, activity, health) itself, on the shared components and save paths of this panel */
      const module=await import("./companion-control-center.js?v=2.1.5&rev=20261226-15");if(revision!==this.mountRevision)return;const center=module.mountControlCenter(this,stage);if(revision!==this.mountRevision){center?.destroy();return;}this.controlCenter=center;this.localBoard=center;
    }catch(error){if(revision!==this.mountRevision)return;this.status(error.message||String(error),'error');const stage=this.shadowRoot.querySelector('.stage');if(stage){stage.innerHTML='<section class="box"><p role="alert">'+escape(/Unknown Companion operation/i.test(error.message||String(error))?'Restart Home Assistant to load the updated Companion backend, then try again.':window.__DEEPAL_COMPANION_UI.tError(error.message)||String(error))+'</p><button data-action="retry-page">'+this.t('Try again')+'</button></section>';}}
  }
  /* Charging profiles & tariffs: the one location and price editor (energy ChargingCosts, editor "profiles"). The Classic
     Chargers page and the Control Center sheet both mount it through here, so both edit the same stored profiles. */
  async mountChargingProfiles(stage,hooks={}){
    await window.__DEEPAL_COMPANION_UI.loadEnergy();
    const energy=window.__DEEPAL_COMPANION_ENERGY;
    if(!energy?.ChargingCosts)throw Error(this.t("Charging settings could not be loaded."));
    const host=document.createElement("div");host.className="enpanel charging-settings";
    host.innerHTML="<style>"+energy.styles+'</style><div class="cc-editor"></div>';
    stage.append(host);
    const manager=new energy.ChargingCosts(this.context,host);
    if(hooks.onSaved)manager.onSaved=hooks.onSaved;if(hooks.onCanceled)manager.onCanceled=hooks.onCanceled;if(hooks.onDirtyChange)manager.onDirtyChange=hooks.onDirtyChange;
    await manager.ready;
    if(hooks.alive&&!hooks.alive())return null;
    manager.editor="profiles";manager.editorNode=host.querySelector(".cc-editor");
    manager.model={chg:[],days:[],t0:Date.now(),now:Date.now()};
    manager.ctx={cap:this.context._battKwh(),fmt:{hm:()=>""}};
    manager.history=async()=>{};manager.decorate=()=>manager.renderEditor();
    manager.renderEditor();
    /* The panel keeps the open manager, so its autosave flush and its dirty guards see the same editor the Classic page had. */
    this.costs=manager;
    return manager;
  }
  /* Data management operations, shared by the Sessions page menu and the Control Center. Each runs only when pressed. */
  async exportData(){
    const data=await this.request("export"),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),link=document.createElement("a");
    link.href=url;link.download="deepal-companion-"+window.__DEEPAL_COMPANION_UI.format(this._hass).date(Date.now()).replaceAll("/","-")+".json";link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    this.status(this.t("Export downloaded"),"success");
  }
  async backupDatabase(){const result=await this.request("backup");this.status(this.t("Backup saved: ")+result.file,"success");return result;}
  async importRecorderCharges(){await window.__DEEPAL_COMPANION_UI.loadEnergy();return window.__DEEPAL_COMPANION_ENERGY.syncRecorderCharges(this.context);}
  /* Data management: the shared operations as one list. Opening it runs nothing; each button runs its own operation once
     (the button is disabled while it runs) and reports through status(). Restricted operations need an admin. */
  mountDataManagement(stage){
    const admin=!!this._hass?.user?.is_admin;
    const K=window.__DEEPAL_COMPANION_UI.kit,icon=name=>'<ha-icon icon="mdi:'+name+'"></ha-icon>';
    /* [operation, icon, title, one short line, button, administrators only], in two groups */
    const groups=[["Backups",[["backup","content-save-outline","Database backup","Stays on the Home Assistant server","Create",true],["export","database-export-outline","Export JSON","Downloads to this device","Download",false]]],
      ["Charges",[["sync-recorder","database-import-outline","Import older Recorder charges","From the Home Assistant history","Look for them",true],["deleted-charges","delete-restore","Deleted charges","Can be restored for 30 days","Open list",true]]]];
    const box=document.createElement("section");box.className="data-mgmt dk";
    box.innerHTML=groups.map(([name,items])=>K.label(this.t(name))+K.list(items.map(([id,ic,title,text,action,restricted])=>K.row({cls:"dm-item",icon:icon(ic),title:this.t(title),sub:this.t(text),end:K.pill(this.t(action),{attrs:{"data-dm":id,"aria-label":this.t(action)+": "+this.t(title),disabled:restricted&&!admin}})})))).join("")+(admin?'':K.note(this.t("Backups, imports and restoring deleted charges need a Home Assistant administrator.")));
    const run=async event=>{
      const button=event.target.closest("[data-dm]");if(!button||button.disabled)return;
      const action=button.dataset.dm;button.disabled=true;button.setAttribute("aria-busy","true");
      try{
        if(action==="export")await this.exportData();
        else if(action==="backup")await this.backupDatabase();
        else if(action==="sync-recorder"){this.status(this.t("Importing…"),"info");const result=await this.importRecorderCharges();this.status(this.t("Imported {0} charges",String(Number(result?.imported)||0)),"success");}
        else if(action==="deleted-charges")await this.showDeletedCharges();
      }catch(error){this.status(window.__DEEPAL_COMPANION_UI.tError?.(error?.message)||error?.message||String(error),"error");}
      finally{button.disabled=false;button.removeAttribute("aria-busy");}
    };
    box.addEventListener("click",run);stage.append(box);
    return {destroy(){box.removeEventListener("click",run);box.remove();}};
  }
  /* Card profile operations (create, duplicate, delete), shared by the Classic Card Settings page and the Card Studio. */
  async profileAction(action,typedName){
    const typed=String(typedName||"").trim();
    const name=action==="create"?this.t("New profile"):(typed||"New profile");
    const result=await this.request("view",{action:action==="duplicate"?"create":action,name:action==="duplicate"?name+" (copy)":name,source:action==="duplicate"?this.selected.view_id:null});
    if(action==="create"||action==="duplicate")this.selected.view_id=result.view_id;
    this.listSignature=null;await this.refresh();
  }
  /* Card & Appearance Studio: the same settings widget, the same live preview and the same patch() save path as the
     Classic Card Settings page, mounted anywhere (the Control Center). While it is mounted it is the panel's settings
     widget and preview, so every patch, revision check and config reload updates it exactly as on the Classic page. */
  mountCardStudio(stage,options={}){
    const UI=window.__DEEPAL_COMPANION_UI,owner={...this.selected},admin=!!this._hass?.user?.is_admin;
    const car=this.vehicles.find(v=>v.id===owner.vehicle_id),view=car?.views.find(v=>v.id===owner.view_id);
    if(!car||!view||!this.config)throw Error(this.t("Card settings could not be loaded."));
    const t=(...a)=>this.t(...a),opt=(v,l,cur)=>'<option value="'+escape(v)+'"'+(v===cur?' selected':'')+'>'+escape(l)+'</option>';
    const designs=[['',t("Use profile design")],['mobile',t("Mobile")],['tablet',t("Tablet")],['energy',t("Energy")],['minimal',t("Minimal")],['ultra',t("Ultra minimal")]];
    const modes=[['live','Live'],['parked','Parked'],['plugged','Plugged in'],['ac','AC charging'],['dc','DC charging'],['complete','Charge complete'],['limit-wait','Charger limit: waiting'],['limit-stop','Charger limit: stopped'],['charge-detected','Charging detected'],['alerts','Alerts'],['doors','Doors, bonnet and trunk open'],['unlocked','Unlocked'],['windows','Windows open'],['climate','Climate on'],['heating','Climate heating'],['low-battery','Low battery'],['offline','Offline'],['service-due','Service overdue'],['signals','Turn signals demo'],['lights','Light show demo']];
    const root=document.createElement('div');root.className='studio';root.dataset.view='edit';
    root.innerHTML='<div class="studio-bar"><div class="studio-switch" role="tablist" aria-label="'+escape(t("Card & appearance"))+'"><button type="button" role="tab" data-studio-view="edit" aria-selected="true">'+escape(t("Edit"))+'</button><button type="button" role="tab" data-studio-view="preview" aria-selected="false">'+escape(t("Live preview"))+'</button></div></div>'
      +'<div class="studio-edit"><details class="box studio-profile" data-studio-profile><summary><ha-icon icon="mdi:card-account-details-outline" aria-hidden="true"></ha-icon><span class="sp-t">'+escape(t("Card profile"))+'</span><b class="sp-n">'+escape(view.name)+'</b><ha-icon class="sp-chev" icon="mdi:chevron-down" aria-hidden="true"></ha-icon></summary><div class="studio-row">'
      +'<label><span>'+escape(t("Card profile"))+'</span><select data-studio="view">'+car.views.map(v=>opt(v.id,v.name,view.id)).join('')+'</select></label>'
      +(admin?'<label><span>'+escape(t("Card profile name"))+'</span><input data-studio="name" maxlength="100" autocomplete="off" value="'+escape(view.name)+'"></label>':'')
      +'</div>'+(admin?'<div class="studio-actions">'+[["duplicate","mdi:content-copy","Duplicate"],["create","mdi:plus","New profile"],["delete","mdi:trash-can-outline","Delete"]].map(([a,i,l])=>'<button type="button" data-studio-action="'+a+'"><ha-icon icon="'+i+'" aria-hidden="true"></ha-icon><span>'+escape(t(l))+'</span></button>').join('')+'</div>':'')
      +'<div class="studio-row"><label><span>'+escape(t("Design style"))+'</span><select data-studio="design"'+(admin?'':' disabled')+'>'+designs.map(([v,l])=>opt(v,l,this.config.companion_design||'')).join('')+'</select></label>'
      +'<label><span>'+escape(t("Max width"))+' <small>0 = '+escape(t("auto"))+'</small></span><div class="ps-unit"><input data-studio="width" type="number" min="0" max="1600" step="1" placeholder="0" value="'+(this.config.companion_width||'')+'"'+(admin?'':' disabled')+'><em>px</em></div></label></div></details>'
      +'<section class="app-settings-editor studio-settings"></section></div>'
      +'<aside class="box studio-preview"><div class="studio-ph"><h3><ha-icon icon="mdi:eye-outline" aria-hidden="true"></ha-icon>'+escape(t("Live preview"))+'</h3><label class="studio-state"><span>'+escape(t("Preview state"))+'</span><select data-studio="mode">'+modes.map(([v,l])=>opt(v,t(l),this.previewMode||'live')).join('')+'</select></label><label class="studio-clicks"><span>'+escape(t("Allow taps"))+'</span><span class="pcsw"><input type="checkbox" role="switch" data-studio="clicks"'+(this.previewClicks?' checked':'')+'><i></i></span></label></div>'
      +'<p class="note studio-note"></p><div class="preview-window studio-window" role="img" aria-label="'+escape(t("Card appearance preview"))+'"></div><p class="note">'+escape(t("Colours and buttons update immediately."))+'</p></aside>';
    stage.append(root);
    /* the canonical settings widget */
    const widget=document.createElement(UI.settingsTag);
    widget.mode="card";widget.tab=this.tab;widget.hass=this._hass;widget.readOnly=!admin; /* the shared card profile is changed by administrators only (config_patch) */
    widget.yamlBase={...this.config,type:"custom:deepal-companion-card",...owner};
    widget.cfg=UI.normalize(this.config);widget.onTab=tab=>{this.tab=tab;};widget.onPatch=patch=>this.patch(patch,owner);
    UI.mountAppSettings(this,root.querySelector('.studio-settings'),widget,view.name);
    /* the real card as a read-only preview: no clicks, so it never sends a vehicle command */
    const frame=root.querySelector('.studio-window'),preview=UI.preview(this._hass,owner,{...this.config,companion_design:UI.design(this.config,view.name).kind});
    frame.append(preview);UI.applyPreview(preview,this._hass,this.previewMode||"live",!!this.previewClicks);
    /* The note always says what a tap does in the state the preview is showing: a demo never reaches the car, and a live
       preview with taps allowed does. */
    const note=root.querySelector('.studio-note'),paintNote=()=>{note.textContent=this.previewMode&&this.previewMode!=='live'?t("Demo preview · no vehicle commands."):this.previewClicks?t("Showing live vehicle data. Taps affect your vehicle."):t("Showing live vehicle data.");};paintNote();
    /* BF-21: the preview is fitted once per frame, from a stable width. The sheet body is the one scroll owner (the preview
       column no longer scrolls by itself, so no scrollbar can appear in it and shrink the width it is measured from); the
       card always fills the full preview width and is never scaled down for its height. Writes happen only when the result changes,
       and observer callbacks only schedule the next frame, so the frame's own height change cannot feed back. The card
       itself is never resized for the Studio: a card wider than its box gets that width and is scaled as a whole. */
    const scroller=node=>{for(let n=node;n;){n=n.parentElement||(n.getRootNode?.() instanceof ShadowRoot?n.getRootNode().host:null);if(n&&n.nodeType===1&&/(auto|scroll)/.test(getComputedStyle(n).overflowY))return n;}return null;};
    let fitKey='',fitFrame=0;
    const fit=()=>{
      if(!frame.isConnected||!root.isConnected)return;
      const width=Math.floor(frame.clientWidth)||400;if(width<40)return; /* hidden (the Edit tab on a phone): measure when shown */
      /* the card is laid out at exactly the frame width (never shrink-to-fit), so it always fills the preview width; only a
         card whose content is wider than that is scaled down as a whole. Height never changes the scale: a tall card
         (DC charging with its curve) makes the frame taller instead of narrower. */
      preview.style.position="absolute";preview.style.width=width+'px';preview.style.minWidth='';
      const inner=preview.shadowRoot?.querySelector('ha-card'),natural=width;
      const cardWidth=inner&&inner.scrollWidth>natural+1?Math.ceil(inner.scrollWidth):natural;
      if(cardWidth!==natural)preview.style.minWidth=cardWidth+'px';
      const height=preview.offsetHeight||560;let scale=Math.min(1,width/cardWidth);
      scale=Math.floor(scale*1000)/1000;
      const left=Math.max(0,Math.floor((width-cardWidth*scale)/2)),tall=Math.ceil(height*scale),key=scale+'|'+left+'|'+tall;
      if(key===fitKey)return;fitKey=key;
      preview.style.transformOrigin="0 0";preview.style.position="absolute";preview.style.top="0";
      preview.style.transform="scale("+scale+")";preview.style.left=left+"px";frame.style.height=tall+"px";
    };
    const resize=()=>{if(fitFrame)return;fitFrame=requestAnimationFrame(()=>{fitFrame=0;fit();});};
    const observer=new ResizeObserver(resize);observer.observe(frame);observer.observe(preview);fit();
    const previous={settings:this.settings,preview:this.preview};this.settings=widget;this.preview=preview;
    const busy=new Set();
    const onChange=async e=>{
      const field=e.target.dataset?.studio;if(!field)return;
      if(field==="mode"){this.previewMode=e.target.value;UI.applyPreview(preview,this._hass,this.previewMode,!!this.previewClicks);paintNote();return;}
      if(field==="clicks"){this.previewClicks=e.target.checked;UI.applyPreview(preview,this._hass,this.previewMode||"live",this.previewClicks);paintNote();return;}
      if(field==="design"){this.patch({companion_design:e.target.value,companion_width:0},owner);return;}
      if(field==="width"){const width=Number(e.target.value);e.target.setCustomValidity(Number.isFinite(width)&&(width===0||width>=280&&width<=1600)?'':t('Use 0 for automatic, or 280–1600 pixels.'));if(e.target.reportValidity())this.patch({companion_width:width},owner);return;}
      if(field==="name"){await this.renameProfile(e.target);return;}
      if(field==="view"){options.onProfile?.(e.target.value);await this.select(owner.vehicle_id,e.target.value);}
    };
    const onClick=async e=>{
      const tab=e.target.closest('[data-studio-view]');
      if(tab){root.dataset.view=tab.dataset.studioView;for(const b of root.querySelectorAll('[data-studio-view]'))b.setAttribute('aria-selected',String(b===tab));if(tab.dataset.studioView==='preview'){fitKey='';resize();}return;}
      const act=e.target.closest('[data-studio-action]');if(!act||busy.has(act.dataset.studioAction))return;
      const action=act.dataset.studioAction;
      if(this.pending){this.status(this.t("Save or cancel your changes first."));return;}
      if(action==="delete"&&!await this.confirmDialog(this.t("Delete card profile"),this.t("Delete this card profile? Vehicle history is kept."),this.t("Delete")))return;
      busy.add(action);act.disabled=true;
      try{options.onProfile?.(null);await this.profileAction(action,root.querySelector('[data-studio="name"]')?.value);}
      catch(error){this.status(window.__DEEPAL_COMPANION_UI.tError?.(error?.message)||error?.message||String(error),'error');}
      finally{busy.delete(action);if(act.isConnected)act.disabled=false;}
    };
    root.addEventListener('change',onChange);root.addEventListener('click',onClick);
    return {widget,preview,destroy:()=>{observer.disconnect();cancelAnimationFrame(fitFrame);fitFrame=0;root.removeEventListener('change',onChange);root.removeEventListener('click',onClick);if(this.settings===widget)this.settings=previous.settings===widget?null:previous.settings;if(this.preview===preview)this.preview=previous.preview===preview?null:previous.preview;root.remove();}};
  }
  async loadConfig(){
    const owner={...this.selected},response=await this.request("config_get");
    if(owner.vehicle_id!==this.selected.vehicle_id||owner.view_id!==this.selected.view_id||this.pending)return;
    (this.revisions||(this.revisions=new Map())).set(owner.vehicle_id+"|"+owner.view_id,response.revision);
    if(JSON.stringify(this.config)===JSON.stringify(response.config))return;
    this.config=response.config;syncProfileDesign(this);this.controlCenter?.applyPopupPadding?.();
    window.__DEEPAL_COMPANION_UI.applyPalette(this,this.config);
    if(this.settings){this.settings.yamlBase={...this.config,type:"custom:deepal-companion-card",...owner};this.settings.cfg=window.__DEEPAL_COMPANION_UI.normalize(this.config);}
    window.__DEEPAL_COMPANION_UI.updatePreview(this.preview,this.config);window.__DEEPAL_COMPANION_UI.updateAppSettings?.(this);
  }
  patch(patch,target=this.selected){
    const owner={...target},key=JSON.stringify(owner);
    this.saveBatches??=new Map();
    let batch=this.saveBatches.get(key);
    if(!batch){batch={pending:0,confirmed:structuredClone(this.config||{})};this.saveBatches.set(key,batch);}
    batch.pending++;this.pending=(this.pending||0)+1;
    const selected=owner.vehicle_id===this.selected.vehicle_id&&owner.view_id===this.selected.view_id;
    if(selected){this.config={...this.config,...patch};syncProfileDesign(this);this.controlCenter?.applyPopupPadding?.();window.__DEEPAL_COMPANION_UI.applyPalette(this,this.config);if(this.settings)this.settings.cfg=window.__DEEPAL_COMPANION_UI.normalize(this.config);window.__DEEPAL_COMPANION_UI.updatePreview(this.preview,this.config);window.__DEEPAL_COMPANION_UI.updateAppSettings?.(this);}
    this.status(this.t("Saving…"),"saving");
    this.queue=this.queue.catch(()=>{}).then(async()=>{
      const rk=owner.vehicle_id+"|"+owner.view_id,revisions=this.revisions||(this.revisions=new Map());
      const response=await this.request("config_patch",{patch,expected_revision:revisions.get(rk)},owner);
      revisions.set(rk,response.revision);
      batch.confirmed=response.config;
      if(owner.vehicle_id===this.selected.vehicle_id&&owner.view_id===this.selected.view_id&&this.pending===1){
        this.config=response.config;this.controlCenter?.applyPopupPadding?.();
        if(this.settings){this.settings.yamlBase={...this.config,type:"custom:deepal-companion-card",...owner};this.settings.cfg=window.__DEEPAL_COMPANION_UI.normalize(this.config);}
        window.__DEEPAL_COMPANION_UI.updatePreview(this.preview,this.config);window.__DEEPAL_COMPANION_UI.updateAppSettings?.(this);
      }
      this.status(this.t("Saved"),"success");
    }).catch(error=>{this.status(error.message||String(error),'error');if(/changed elsewhere/i.test(error.message||""))batch.stale=true;}).finally(()=>{
      this.pending--;batch.pending--;
      if(!batch.pending){
        this.saveBatches.delete(key);
        if(owner.vehicle_id===this.selected.vehicle_id&&owner.view_id===this.selected.view_id){
          this.config=batch.confirmed;syncProfileDesign(this);this.controlCenter?.applyPopupPadding?.();window.__DEEPAL_COMPANION_UI.applyPalette(this,this.config);
          if(this.settings){this.settings.yamlBase={...this.config,type:"custom:deepal-companion-card",...owner};this.settings.cfg=window.__DEEPAL_COMPANION_UI.normalize(this.config);}
          window.__DEEPAL_COMPANION_UI.updatePreview(this.preview,this.config);window.__DEEPAL_COMPANION_UI.updateAppSettings?.(this);
          if(batch.stale)this.loadConfig().catch(()=>{});
        }
      }
    });
    return this.queue;
  }
  async showHistory(stage,revision){
    const [page,summary,fuel]=await Promise.all([this.request('sessions_page',{limit:SESSION_PAGE_SIZE,location:this.sessionLocation||'',sort:this.sessionSort||'newest'}),this.request('charging_dashboard'),this.request('refuel_list',{}).catch(error=>({unread:!/Unknown Companion operation/i.test(error?.message||'')}))]);if(revision!==this.mountRevision)return;
    this.refuelRows=fuel?.available?fuel.rows:[]; /* plug-in hybrid: refuellings are shown between the charges, never counted in them */
    this.archiveRows=page.rows;this.sessionCursor=page.next_before;this.dashboardSummary=summary;this.sessionListGeneration=(this.sessionListGeneration||0)+1;this.sessionFiltering=false;
    const actions='<div class="actions"><button data-action="export">'+this.t('Export JSON')+'</button>'+(this._hass.user?.is_admin?'<button data-action="backup">'+this.t('Database backup')+'</button><button data-action="sync-recorder">'+this.t('Import older Recorder charges')+'</button><button data-action="deleted-charges">'+this.t('Deleted charges')+'</button>':'')+'</div>';
    stage.innerHTML=costFrame(this,page,actions);applyCostDesign(this);renderSessionList(this);
    if(fuel?.unread){const note=document.createElement('p');note.className='cp-empty fuel-unread';note.setAttribute('role','status');note.textContent=this.t('The refuellings could not be read.');stage.querySelector('.charge-session-list')?.before(note);}
    window.__DEEPAL_COMPANION_UI.enhanceChoices(stage,this._hass);
    if(this._hass.user?.is_admin&&(!page.curves_synced||!page.recorder_synced||Date.now()/1000-page.recorder_synced>86400))this.recoverRecorderSessions(stage,revision);
  }
  async recoverRecorderSessions(stage,revision){
    if(this.recorderRecovery)return;this.recorderRecovery=true;const context=this.context,owner={...this.selected};
    const note=document.createElement('p');note.className='cc-info recorder-recovery';note.setAttribute('role','status');note.textContent=this.t('Recovering available charging history…');stage.querySelector('.cost-design-filters')?.before(note);
    try{await window.__DEEPAL_COMPANION_UI.loadEnergy();await window.__DEEPAL_COMPANION_ENERGY.syncRecorderCharges(context);
      if(revision!==this.mountRevision||this.selected.vehicle_id!==owner.vehicle_id)return;
      /* the answer is for the period selected now; one that arrives after a newer period was chosen is dropped (the newer request owns the chart) */
      const period=this.costChartPeriod,generation=this.costChartGeneration||0,range=Number.isFinite(period?.start)&&Number.isFinite(period?.end)?{start_time:new Date(period.start).toISOString(),end_time:new Date(period.end).toISOString()}:{};
      const summary=await this.request('charging_dashboard',range,owner);if(revision!==this.mountRevision)return;
      if(generation===(this.costChartGeneration||0)){this.dashboardSummary=summary;this.updateCostSummary();if(this.costGraph)this.paintCostCharts(summary);}
      await this.filterSessions(this.sessionLocation||'');note.remove();
    }catch(error){if(note.isConnected){note.setAttribute('role','alert');note.textContent=this.t('Couldn’t recover charging history. Retry with Data options → Import older Recorder charges.')+' '+(error.message||String(error));}}
    finally{this.recorderRecovery=false;}
  }
  sessionFilterMarkup(locations){
    return '<div class="session-filters"><label>'+this.t('Charging profile')+'<select name="session_location"><option value="">'+this.t('All charging profiles')+'</option><option value="__unset__"'+(this.sessionLocation==='__unset__'?' selected':'')+'>'+this.t('Not set')+'</option>'+locations.map(location=>'<option value="'+escape(location.id)+'"'+(this.sessionLocation===location.id?' selected':'')+'>'+escape(location.name)+'</option>').join('')+'</select></label><label>'+this.t('Sort by')+'<select name="session_sort">'+[['newest','Newest first'],['oldest','Oldest first'],['highest','Highest cost'],['lowest','Lowest cost']].map(([value,label])=>'<option value="'+value+'"'+((this.sessionSort||'newest')===value?' selected':'')+'>'+this.t(label)+'</option>').join('')+'</select></label></div>';
  }
  async filterSessions(location,sort=this.sessionSort||"newest"){
    const previous=this.sessionLocation||'',previousSort=this.sessionSort||'newest',revision=this.mountRevision,generation=this.sessionListGeneration=(this.sessionListGeneration||0)+1;this.sessionLocation=location;this.sessionSort=sort;this.sessionFiltering=true;
    const list=this.shadowRoot.querySelector('.charge-session-list');list?.setAttribute('aria-busy','true');
    const more=this.shadowRoot.querySelector('[data-action=load-sessions]');if(more)more.disabled=true;
    try{const page=await this.request('sessions_page',{limit:SESSION_PAGE_SIZE,location,sort});if(revision!==this.mountRevision||generation!==this.sessionListGeneration)return;
      if(sort!=='newest'&&page.sort!==sort)throw Error('Restart Home Assistant to load database sorting, then try again.');
      this.archiveRows=page.rows;this.sessionCursor=page.next_before;renderSessionList(this);
      this.shadowRoot.querySelector('.charge-list-heading>span').textContent=this.t(page.total===1?'{0} session':'{0} sessions',page.total);this.shadowRoot.querySelector('[data-session-count]').textContent=this.t(page.total===1?'{0} session':'{0} sessions',page.total);more?.remove();if(page.has_more)list.insertAdjacentHTML('afterend','<button data-action="load-sessions">'+this.t('Load more')+'</button>');
    }catch(error){if(generation===this.sessionListGeneration&&revision===this.mountRevision){this.sessionLocation=previous;this.sessionSort=previousSort;const order=this.shadowRoot.querySelector('[name=session_sort]');if(order){order.value=previousSort;order._compPicker.value=previousSort;}const select=this.shadowRoot.querySelector('[name=session_location]');if(select){select.value=previous;select._compPicker.value=previous;}this.status(error.message||String(error),'error');}}finally{if(generation===this.sessionListGeneration){this.sessionFiltering=false;list?.removeAttribute('aria-busy');if(more?.isConnected)more.disabled=false;}}
  }
  async loadMoreSessions(button){
    if(this.sessionLoading||this.sessionFiltering||this.sessionCursor==null)return;
    this.sessionLoading=true;button.disabled=true;button.hidden=true;const pageLoader=document.createElement('div');pageLoader.className='session-page-loader';pageLoader.innerHTML=window.__DEEPAL_COMPANION_UI.loaderHtml('bolt');button.after(pageLoader);const revision=this.mountRevision,generation=this.sessionListGeneration;
    try{const page=await this.request('sessions_page',{limit:SESSION_PAGE_SIZE,before:this.sessionCursor,location:this.sessionLocation||'',sort:this.sessionSort||'newest'});if(revision!==this.mountRevision||generation!==this.sessionListGeneration)return;
      const known=new Set(this.archiveRows.map(row=>row.id)),rows=page.rows.filter(row=>!known.has(row.id));this.archiveRows.push(...rows);this.sessionCursor=page.next_before;
      renderSessionList(this);if(!page.has_more)button.remove();
    }catch(error){this.status(error.message||String(error),'error');}finally{pageLoader.remove();this.sessionLoading=false;button.disabled=false;button.hidden=false;button.textContent=this.t('Load more');}
  }
  sessionFormat(){
    const lang=this._hass.locale?.language||'en',currency=this._hass.config?.currency||'EUR',key=JSON.stringify([this._hass.locale,this._hass.config?.time_zone,currency]),ha=window.__DEEPAL_COMPANION_UI.format(this._hass);
    if(this._sessionFormat?.key!==key)this._sessionFormat={key,lang,numberLocale:ha.numberLocale||lang,number:new Intl.NumberFormat(ha.numberLocale||lang,{maximumFractionDigits:2}),money:new Intl.NumberFormat(ha.numberLocale||lang,{style:'currency',currency}),date:{format:ha.date},time:{format:ha.hm}};
    return this._sessionFormat;
  }
  sessionState(row){return !Number.isFinite(row.pricing?.cost)?'unpriced':row.pricing.free===true?'free':'paid';} /* free only for an explicitly free profile; a price of 0 is not free */
  sessionCard(row){return '<article class="charge-session" data-session-start="'+escape(row.s)+'" data-cost-state="'+this.sessionState(row)+'"><div class="charge-session-body">'+this.sessionCardContent(row)+'</div></article>';}
  sessionCardContent(row){return costCardContent(this,row);}

  attachHistoryEditor(stage,section=''){
    const graph=document.createElement("div");graph.className="charging-settings";graph.innerHTML=energyChartMarkup(this,this.dashboardSummary,this.costChartPeriod||{end:Date.now(),period:7});stage.querySelector(".cost-design-filters")?.before(graph);this.costGraph=graph;bindEnergyChartZoom(this);
    this.updateCostSummary();
    
    const actions=stage.querySelector(".archive .actions");
    if(actions){
      const footer=document.createElement("footer");footer.className="archive-tools";
      footer.innerHTML='<button data-action="data-menu" aria-expanded="false"><ha-icon icon="mdi:dots-horizontal"></ha-icon>'+escape(this.t("Data options"))+'</button><div class="archive-data-menu" hidden></div>';
      stage.querySelector(".archive").append(footer);footer.querySelector(".archive-data-menu").append(actions);
    }
    /* All sessions has no history chart: its period statistics get their own week/month steps */
    if(section==='sessions')this.attachCostPeriodNav(graph);else this.attachHistoryLine(stage,graph);
  }
  attachHistoryLine(stage,before=null){
    const line=document.createElement("section");line.className="history-line-card";
    const pt=this.config?.powertrain,fuelCar=pt==="ev"?false:pt==="phev"?true:['fuel_range','fuel_level','fuel_volume'].some(k=>this._hass?.states?.[window.__DEEPAL_COMPANION_UI.resolveId(this._hass,this.config,'sensor.'+k)]);
    line.innerHTML='<h2>'+escape(this.t(fuelCar?"Battery & petrol history":"Battery history"))+'</h2>';
    const lineHost=document.createElement("div");lineHost.className="enpanel charging-settings history-line-chart";
    line.append(lineHost);if(before)before.before(line);else stage.replaceChildren(line);lineHost.addEventListener('energy-period',event=>this.loadCostChartPeriod(event.detail));window.__DEEPAL_COMPANION_ENERGY.panel(lineHost,this.context,{chartOnly:true});
  }
  /* Weekly | Monthly | Custom for the period statistics: the custom window comes from the canonical backend resolver
     (date-range.js and the `date_range` operation), so the chart, the summary and the Energy popup read one window. */
  attachCostPeriodNav(graph){
    const nav=document.createElement('div');nav.className='cost-period';graph.before(nav);
    const ha=()=>window.__DEEPAL_COMPANION_UI.format(this._hass);
    const lang=()=>this._hass?.locale?.language||'en';
    const DR=()=>window.__DEEPAL_COMPANION_DATE_RANGE;
    const drReady=()=>DR()?Promise.resolve(DR()):import('./date-range.js?v=2.1.5&rev=20261226-15').catch(()=>null).then(()=>DR());
    const css=()=>{const M=DR();if(!M||!this.shadowRoot||this.shadowRoot.querySelector('style[data-dr]'))return;const s=document.createElement('style');s.dataset.dr='1';s.textContent=M.CSS;this.shadowRoot.append(s);};
    const vehicleKey=()=>this.selected?.vehicle_id||'default';
    const range=(period,off)=>{const now=Date.now(),start=ha().dayStart(now,-(period-1)+off*period);return {start,end:Math.min(now,ha().dayStart(now,1+off*period)),period,off};};
    let drOpen=false,editor=null,prefLoaded=false,last=null,navGen=0; /* last: the dates Custom opens again after a preset; navGen drops a late saved choice */
    const paint=(next,open=false)=>{
      const M=DR(),custom=next.custom||null,label=custom&&M?M.label(custom.from,custom.to,lang(),ha().timeZone,custom.from.slice(0,4)!==custom.to.slice(0,4),ha()):'';
      const seg=[[7,'Weekly'],[30,'Monthly']].map(([days,text])=>'<button type="button" data-cost-period="'+days+'" class="'+(!custom&&next.period===days?'on':'')+'" aria-pressed="'+(!custom&&next.period===days)+'">'+escape(this.t(text))+'</button>').join('')
        +'<button type="button" data-cost-period="custom" class="'+(custom?'on':'')+'" aria-pressed="'+!!custom+'">'+escape(this.t('Custom'))+'</button>';
      /* the arrows are drawn here, like the shared calendar icons: no icon set to load, so they show in every host */
      const chev=dir=>'<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+(dir<0?'M15 5l-7 7 7 7':'M9 5l7 7-7 7')+'"/></svg>';
      const step=(dir,text)=>'<button type="button" data-cost-step="'+dir+'" aria-label="'+escape(this.t(text))+'"'+(dir>0&&!next.off?' disabled':'')+'>'+chev(dir)+'</button>';
      /* exactly one state under the selector: the step row, the open editor or the applied range. While the editor is open
         the step row and the applied row are gone, so the day count of the applied range and the count of the editor never
         appear together. The count is printed once, in the state that owns it. */
      const shown=open?'<div class="cost-editor" data-dr-host></div>'
        :custom&&M?M.row({t:(key,...args)=>this.t(key,...args),text:label})+'<p class="cost-days">'+escape(this.t('{0} days selected',custom.days||M.days(custom.from,custom.to)))+'</p>'
        :'<div class="cost-steps">'+step(-1,'Previous period')+'<b>'+escape(ha().dm(next.start)+' – '+ha().dm(next.end-1))+'</b>'+step(1,'Next period')+'</div>';
      nav.innerHTML='<div class="seg" role="group" aria-label="'+escape(this.t('Period'))+'">'+seg+'</div>'+shown;
      if(open&&M)mount(M);
    };
    const show=next=>{navGen++;drOpen=false;editor=null;paint(next);return this.loadCostChartPeriod(next);};
    const mount=M=>{
      const host=nav.querySelector('[data-dr-host]');if(!host)return;
      const current=this.costChartPeriod?.custom||last||null;
      editor?.destroy();
      editor=M.editor(host,{t:(key,...args)=>this.t(key,...args),lang:lang(),tz:ha().timeZone,fmt:ha(),from:current?.from||'',to:current?.to||'',
        onCancel:()=>{drOpen=false;editor=null;paint(this.costChartPeriod||range(7,0));},
        onApply:async(from,to)=>{
          try{
            const w=await M.resolve(this._hass,from,to),next={start:w.start*1000,end:Math.min(Date.now(),w.end*1000),period:w.days,off:0,custom:{from:w.from,to:w.to,days:w.days}};
            last={from:next.custom.from,to:next.custom.to};
            M.save(this._hass,vehicleKey(),'costs',{mode:'custom',from:next.custom.from,to:next.custom.to}).catch(()=>{});
            show(next);return true;
          }catch(error){return {error:window.__DEEPAL_COMPANION_UI.tError?.(error?.message)||error?.message||String(error)};}
        }});
      editor?.focus?.();
    };
    nav.addEventListener('click',event=>{
      const edit=event.target.closest('[data-dr-edit]');
      if(edit){navGen++;drOpen=true;paint(this.costChartPeriod||range(7,0),true);return;}
      const pick=event.target.closest('[data-cost-period]'),step=event.target.closest('[data-cost-step]'),now=this.costChartPeriod||range(7,0);
      if(pick&&pick.dataset.costPeriod==='custom'){
        drReady().then(()=>{css();drOpen=true;paint(now,true);});return;
      }
      if(pick&&Number(pick.dataset.costPeriod)!==now.period){
        const next=range(Number(pick.dataset.costPeriod),0);
        drReady().then(M=>{if(M)M.save(this._hass,vehicleKey(),'costs',M.withLast({mode:next.period===30?'month':'week'},last)).catch(()=>{});});
        show(next);
      }else if(step&&!step.disabled)show(range(now.custom?now.period||7:now.period,Math.min(0,(now.off||0)+Number(step.dataset.costStep))));
    });
    /* the saved choice of the Costs workspace, once: the last valid custom range or a preset */
    const restore=async()=>{
      if(prefLoaded)return null;prefLoaded=true;
      const seq=navGen; /* the state before any await: a period chosen while it loads wins */
      const M=await drReady();if(!M)return null;css();
      let pick=null;
      try{pick=(await M.load(this._hass,vehicleKey())).costs;}catch(_){return null;}
      if(navGen!==seq)return null; /* the user chose a period while the saved one loaded: the choice wins */
      last=M.lastOf(pick);
      if(pick&&pick.mode==='custom'){
        try{const w=await M.resolve(this._hass,pick.from,pick.to);return {start:w.start*1000,end:Math.min(Date.now(),w.end*1000),period:w.days,off:0,custom:{from:w.from,to:w.to,days:w.days}};}catch(_){return null;}
      }
      if(pick&&(pick.mode==='week'||pick.mode==='month'))return range(pick.mode==='month'?30:7,0);
      return null;
    };
    const startGen=navGen,restored=restore();
    restored.then(saved=>{
      if(navGen!==startGen)return; /* a period the user chose while the saved one loaded wins */
      const next=saved||range(this.costChartPeriod?.period||7,this.costChartPeriod?.off||0);
      paint(next);return this.loadCostChartPeriod(next);
    });
  }
  /* BF-22: the complete Charging Sessions page (the same filters, rich session cards, table, curve, edit, delete, deleted
     charges, paging and the Battery & petrol history) mounted inside a Control Center sheet. It runs the Classic page's
     own code on a stand-in that shares this panel's data access and settings but keeps its own list state and renders into
     the sheet's shadow root, so the Classic page and its routes are untouched and nothing is duplicated. */
  mountSessionsWorkspace(stage,options={}){
    const panel=this,root=stage.getRootNode(),UI=window.__DEEPAL_COMPANION_UI;let alive=true,lineHost=null;
    const host=Object.create(this);
    Object.defineProperties(host,{
      shadowRoot:{value:root},
      isConnected:{get:()=>alive&&panel.isConnected&&stage.isConnected},
      dispatchEvent:{value:event=>panel.dispatchEvent(event)},
      localBoard:{value:null,writable:true},
      mount:{value:()=>load(true)},
      loadStage:{value:()=>load(true)},
    });
    Object.assign(host,{archiveRows:[],sessionCursor:null,dashboardSummary:null,costGraph:null,costChartGeneration:0,sessionDialog:null,costs:null,recorderRecovery:false,sessionListGeneration:0,sessionFiltering:false,sessionLoading:false,refuelRows:[],costChartPeriod:options.period||null,sessionView:options.view||panel.sessionView||'grid',sessionLocation:options.location||'',sessionSort:options.sort||'newest'});
    const click=event=>{if(!event.target.closest?.('[data-mode]'))panel.click.call(host,event);};
    const change=event=>{const name=event.target?.name;if(name==='session_location')host.filterSessions(event.target.value);if(name==='session_sort')host.filterSessions(host.sessionLocation||'',event.target.value);};
    root.addEventListener('click',click);root.addEventListener('change',change);
    const cleanup=()=>{if(lineHost&&panel.context?._compEnergyHost===lineHost){lineHost.energyCleanup?.();panel.context._compEnergyHost=null;}lineHost=null;};
    const load=async(again=false)=>{
      if(!alive)return;const top=again?stage.closest('.sh-body')?.scrollTop||0:0,revision=panel.mountRevision;
      cleanup();host.sessionDialog?.remove();host.sessionDialog=null;host.costs=null;
      if(!again)stage.innerHTML=UI.loaderHtml('bolt');
      await UI.loadEnergy();if(!alive||revision!==panel.mountRevision)return;
      /* Battery history reads only the recorder history; the sessions, prices and refuellings belong to All sessions */
      if(options.section==='history')host.attachHistoryLine(stage);
      else{await host.showHistory(stage,revision);if(!alive||revision!==panel.mountRevision)return;host.attachHistoryEditor(stage,options.section||'sessions');}
      lineHost=stage.querySelector('.history-line-chart');
      if(again){const box=stage.closest('.sh-body');if(box)box.scrollTop=top;}
      options.onChanged?.();
    };
    const ready=load().catch(error=>{if(alive){stage.innerHTML='<section class="box"><p role="alert"></p></section>';stage.querySelector('[role=alert]').textContent=UI.tError?.(error?.message)||error?.message||String(error);}});
    return {ready,host,get dirty(){return !!host.costs?.dirty;},async flush(){await host.costs?.flush?.();},
      state:()=>({view:host.sessionView,location:host.sessionLocation,sort:host.sessionSort,period:host.costChartPeriod}),
      destroy(){alive=false;root.removeEventListener('click',click);root.removeEventListener('change',change);host.sessionDialog?.remove();host.sessionDialog=null;host.costGraph?.querySelector('.dc-chart-zoom-host')?._dcChartZoom?.destroy?.();cleanup();}};
  }
  paintCostCharts(summary=this.dashboardSummary){
    if(!this.costGraph)return;const energy=window.__DEEPAL_COMPANION_ENERGY,period=this.costChartPeriod,fmt=window.__DEEPAL_COMPANION_UI.format(this._hass);
    this.costGraph.querySelector('.dc-chart-zoom-host')?._dcChartZoom?.destroy?.();
    this.costGraph.innerHTML=energyChartMarkup(this,summary,period||{end:Date.now(),period:7});bindEnergyChartZoom(this);
  }
  async loadCostChartPeriod(period){
    this.costChartPeriod=period;const revision=this.mountRevision,generation=this.costChartGeneration=(this.costChartGeneration||0)+1,graph=this.costGraph,owner={...this.selected};if(!graph)return;
    graph.querySelectorAll('.cost-chart-loader').forEach(node=>node.remove());graph.style.minHeight=graph.getBoundingClientRect().height+'px';graph.setAttribute('aria-busy','true');const loader=document.createElement('div');loader.className='cost-chart-loader';loader.innerHTML=window.__DEEPAL_COMPANION_UI.loaderHtml('bolt');graph.append(loader);
    try{const summary=await this.request('charging_dashboard',{start_time:new Date(period.start).toISOString(),end_time:new Date(period.end).toISOString()},owner);if(revision!==this.mountRevision||generation!==this.costChartGeneration)return;this.dashboardSummary=summary;this.paintCostCharts(summary);this.updateCostSummary();}
    catch(error){if(revision===this.mountRevision&&generation===this.costChartGeneration)this.status(error.message||this.t('Charging charts could not be loaded.'),'error');}
    finally{loader.remove();if(revision===this.mountRevision&&generation===this.costChartGeneration){graph.style.minHeight='';graph.removeAttribute('aria-busy');}}
  }

  locationLabel(assignment){
    if(assignment?.profile?.id==="manual")return this.t("Manual charge");
    return assignment?.profile?.name||assignment?.profile?.id||this.t("Unassigned");
  }
  updateCostSummary(){updateCostHeader(this);}

  // Deleting a charge keeps it for 30 days under "Deleted charges", where it can be restored.
  async deleteSession(ident,button){
    const row=this.archiveRows?.find(r=>r.id===ident);if(!row||row.live)return;
    const f=this.sessionFormat(),when=f.date.format(new Date(row.s))+' '+f.time.format(new Date(row.s));
    if(!await this.confirmDialog(this.t('Delete this charge?'),`${when} · ${Number.isFinite(row.kwh)?f.number.format(row.kwh)+' kWh':''}${typeof row.dc==='boolean'?' · '+(row.dc?'DC':'AC'):''}. ${this.t('It leaves the lists and totals and can be restored from “Deleted charges” for 30 days.')}`,this.t('Delete')))return;
    button.disabled=true;
    try{await this.request('session_delete',{session_id:ident});this.status(this.t('Charge deleted. Restore it from "Deleted charges" within 30 days.'),'success');await this.mount();}
    catch(error){button.disabled=false;this.status(error.message||this.t('The charge could not be deleted.'),'error');}
  }
  /* The one question dialog (UI.confirmDialog), in the panel's colours. */
  confirmDialog(title,text,label){return window.__DEEPAL_COMPANION_UI.confirmDialog(this.shadowRoot,title,text,label,this.config);}
  async showDeletedCharges(){
    const dialog=document.createElement('dialog');dialog.className='session-price-dialog companion-deleted';window.__DEEPAL_COMPANION_UI.applyPalette(dialog,this.config);
    dialog.innerHTML='<style>.companion-deleted{box-sizing:border-box;width:min(560px,calc(100vw - 24px));max-height:85dvh;margin:auto;padding:16px;border:1px solid var(--ds-line,var(--divider-color,#444));border-radius:20px;color:var(--ds-fg,var(--primary-text-color,#eee));background:var(--ds-card,var(--card-background-color,#222));overflow:auto;font-family:inherit}.companion-deleted header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 12px;min-height:44px}.companion-deleted h2{margin:0;font-size:16px;font-weight:600;font-family:inherit}.companion-deleted header button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid var(--ds-line,var(--divider-color,#444));border-radius:12px;background:transparent;color:inherit;cursor:pointer}.companion-deleted header svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}.companion-deleted .note{font-size:11px;color:var(--ds-fg2,var(--secondary-text-color,#aaa));line-height:1.5;margin:0 0 12px}.companion-deleted ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}.companion-deleted li{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--ds-line,var(--divider-color,#444));border-radius:12px;font-size:12px}.companion-deleted li>div{flex:1 1 auto;min-width:0}.companion-deleted li strong{display:block;font-size:13px}.companion-deleted li small{color:var(--ds-fg2,var(--secondary-text-color,#aaa))}.companion-deleted li button{min-height:38px;padding:6px 12px;border:1px solid rgb(var(--ds-ok,52,211,153));border-radius:10px;background:transparent;color:rgb(var(--ds-ok,52,211,153));font:inherit;font-size:12px;cursor:pointer}.companion-deleted li button:disabled{opacity:.4}.companion-deleted </style><header><h2>'+escape(this.t("Deleted charges"))+'</h2><button type="button" aria-label="'+escape(this.t("Close"))+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header><p class="note">'+escape(this.t("Deleted charges stay here for 30 days and can be restored."))+'</p><div class="body"></div>';
    const body=dialog.querySelector('.body');body.innerHTML=window.__DEEPAL_COMPANION_UI.loaderHtml('bolt');
        this.shadowRoot.append(dialog);const leave=window.__DEEPAL_COMPANION_UI.modal(dialog,()=>close()),close=()=>leave(()=>dialog.remove());dialog.querySelector('header button').onclick=close;
    const f=this.sessionFormat();let changed=false;
    const paint=async()=>{try{const page=await this.request('sessions_deleted');if(!dialog.isConnected)return;
      if(!page.rows.length){body.innerHTML='<p class="cp-empty">'+escape(this.t("No deleted charges."))+'</p>';return;}
      const list=document.createElement('ul');for(const row of page.rows){const li=document.createElement('li'),left=Math.max(0,Math.ceil((row.deleted+page.undo_days*86400000-Date.now())/86400000));
        li.innerHTML='<div><strong></strong><small></small></div><button type="button">'+escape(this.t("Restore"))+'</button>';
        li.querySelector('strong').textContent=f.date.format(new Date(row.s))+' '+f.time.format(new Date(row.s))+(typeof row.dc==='boolean'?' · '+(row.dc?'DC':'AC'):'');
        li.querySelector('small').textContent=(Number.isFinite(row.kwh)?f.number.format(row.kwh)+' kWh · ':'')+(Number.isFinite(row.from)&&Number.isFinite(row.to)?f.number.format(row.from)+'% → '+f.number.format(row.to)+'% · ':'')+this.t(left===1?'{0} day left':'{0} days left',left);
        li.querySelector('button').onclick=async event=>{event.target.disabled=true;try{await this.request('session_restore',{session_id:row.id});changed=true;await paint();}catch(error){event.target.disabled=false;this.status(error.message||this.t('The charge could not be restored.'),'error');}};
        list.append(li);}
      body.replaceChildren(list);}catch(error){body.innerHTML='<p class="cp-empty"></p>';body.firstElementChild.textContent=window.__DEEPAL_COMPANION_UI.tError(error.message)||this.t('Deleted charges could not be loaded.');}};
    await paint();
    const remove=dialog.remove.bind(dialog);dialog.remove=()=>{remove();if(changed)this.mount();};
  }
  async showSessionCurve(ident){
    await this.flushAutosave();
    if(this.costs?.dirty){this.status(this.t('Save or cancel your changes first.'),'warning');return;}
    const revision=this.mountRevision,owner=this.selected.vehicle_id;
    const module=await import('./charging-curve.js?v=2.1.5&rev=20261226-15');
    if(revision!==this.mountRevision||owner!==this.selected.vehicle_id||!this.isConnected)return;
    const record=this.archiveRows?.find(row=>row.id===ident),tools=this._hass.user?.is_admin&&record&&!record.live?{sessionId:ident,mode:typeof record.dc==='boolean'?(record.dc?'DC':'AC'):null,request:(op,data)=>this.request(op,data),onChanged:kind=>{this.status(kind==='deleted'?this.t('Charge deleted. Restore it from "Deleted charges" within 30 days.'):kind==='mode'?this.t('Charge type changed.'):this.t('Readings removed from the curve.'),'success');this.mount();}}:null;
    this.sessionDialog?.remove();this.sessionDialog=module.openCurveDialog(this.shadowRoot,this._hass,async()=>{const data=await this.request('session_curve',{session_id:ident}),record=this.archiveRows?.find(row=>row.id===ident);return {...data,mode:data.mode||(typeof record?.dc==='boolean'?(record.dc?'DC':'AC'):null)};},this.config,tools);
  }

  async editSession(start){
    if(!this._hass?.user?.is_admin)return; /* the backend refuses the save, so the editor does not open */
    await this.flushAutosave();
    if(this.costs?.dirty){this.status(this.t("Save your changes first."));return;}
    const record=(this.archiveRows||[]).find(row=>String(row.s)===String(start));if(!record)return;
    const revision=this.mountRevision;
    await window.__DEEPAL_COMPANION_UI.loadEnergy();if(revision!==this.mountRevision)return;
    const energy=window.__DEEPAL_COMPANION_ENERGY;
    this.sessionDialog?.remove();
    const session=[...this.shadowRoot.querySelectorAll(".charge-session")].find(row=>row.dataset.sessionStart===String(record.s));
    if(!session)return;
    const inline=document.createElement("dialog"),area=document.createElement("div");this.sessionDialog=inline;
    inline.className="session-price-dialog";inline.setAttribute("aria-label",this.t("Edit charging session"));area.className="history-editor";
    let giveUp=()=>inline.remove(); /* Escape or a tap outside, also while the editor still loads */
    inline.append(area);this.shadowRoot.append(inline);const leave=window.__DEEPAL_COMPANION_UI.modal(inline,()=>giveUp());
    const host=document.createElement("div");host.className="enpanel charging-settings history-session";
    host.innerHTML="<style>"+energy.styles+'</style><div class="cc-editor"></div>';area.append(host);
    const manager=new energy.ChargingCosts(this.context,host);this.costs=manager;manager.onSaved=()=>this.status(this.t("Saved"),"success");manager.onCanceled=()=>this.status(this.t("Changes canceled"),"success");manager.onDirtyChange=dirty=>{if(!dirty&&this.unsavedWarning)this.status("");};await manager.ready;
    if(revision!==this.mountRevision)return;
    const close=()=>{leave(()=>inline.remove());if(this.sessionDialog===inline)this.sessionDialog=null;if(this.costs===manager)this.costs=null;};
    giveUp=()=>{if(!manager.saving)manager.cancelChanges();};
    manager.onSaved=()=>{this.status(this.t('Saved'),'success');queueMicrotask(close);};
    manager.onCanceled=()=>{close();this.status(this.t("Changes canceled"),"success");};
    manager.editor=String(record.s);manager.editorNode=host.querySelector(".cc-editor");
    manager.model={chg:[record],days:[],t0:record.s,now:record.e};
    manager.isLive=()=>this.isConnected&&revision===this.mountRevision; /* the dialog closes on save; the redraw goes to this panel's list and chart */
    manager.ctx={cap:this.context._battKwh(),fmt:window.__DEEPAL_COMPANION_UI.format(this._hass)};
    manager.decorate=()=>{
      manager.renderEditor();const result=manager.result(record),assignment=manager.record(record);
      record.pricing=result;record.assignment=assignment;
      record.profile_removed=manager.profileRemoved(assignment?.profile);
      if(this.sessionLocation&&revision===this.mountRevision)this.filterSessions(this.sessionLocation);
      const row=[...this.shadowRoot.querySelectorAll(".charge-session")].find(n=>n.dataset.sessionStart===String(record.s));
      if(row)renderSessionList(this);
      this.loadCostChartPeriod(this.costChartPeriod||{start:window.__DEEPAL_COMPANION_UI.format(this._hass).dayStart(Date.now(),-6),end:Date.now(),period:7});
    };
    manager.renderEditor();
  }
  async click(event){
    const button=event.target.closest("[data-action],[data-mode]");if(!button)return;
    try{
      if(button.dataset.mode){
        await this.flushAutosave();
        if(this.pending||this.localBoard?.busy||this.localBoard?.dirty||this.costs?.dirty){this.status(this.t("Save or cancel your changes first."));return;}
        await this.navigateMode(button.dataset.mode);return;
      }
      const action=button.dataset.action;
      if(action==="retry-setup"){await this.refresh();return;}
      if(action==="retry-page"){await this.loadStage();return;}
      if(action==='session-view-grid'||action==='session-view-table'){this.sessionView=action==='session-view-table'?'table':'grid';renderSessionList(this);for(const button of this.shadowRoot.querySelectorAll('[data-action^="session-view-"]'))button.setAttribute('aria-pressed',String(button.dataset.action==='session-view-'+this.sessionView));return;}
      if(action==='load-sessions'){await this.loadMoreSessions(button);return;}
      if(action==='sync-recorder'){button.disabled=true;try{await this.importRecorderCharges();await this.mount();}finally{button.disabled=false;}return;}
      if(action==="vehicle-settings"){this.settings?._setTab("vehicle");this.settings?.scrollIntoView({block:"start",behavior:"smooth"});return;}
      if(action==="dashboard-guide"){const guide=this.shadowRoot.querySelector(".dashboard-guide");if(guide){guide.open=true;guide.scrollIntoView({block:"nearest",behavior:"smooth"});}return;}
      if(action==="add-dashboard"){const module=await import("./companion-dashboard.js?v=2.1.5&rev=20261226-15");await module.showDashboardAdd(this);return;}
      if(action==="edit-session"){await this.editSession(button.dataset.start);return;}
      if(action==='view-curve'){await this.showSessionCurve(button.dataset.sessionId);return;}
      if(action==='delete-session'){await this.deleteSession(button.dataset.sessionId,button);return;}
      if(action==='deleted-charges'){await this.showDeletedCharges();return;}
      if(action==="menu"){this.dispatchEvent(new CustomEvent("hass-toggle-menu",{bubbles:true,composed:true}));return;}
      if(["rename","duplicate","create","delete"].includes(action)){
        await this.flushAutosave();
        if(this.pending||this.localBoard?.busy||this.localBoard?.dirty||this.costs?.dirty){this.status(this.t("Save or cancel your changes first."));return;}
        if(action==="delete"&&!await this.confirmDialog(this.t("Delete card profile"),this.t("Delete this card profile? Vehicle history is kept."),this.t("Delete")))return;
        await this.profileAction(action,this.shadowRoot.querySelector('[name=profile_name]')?.value);return;
      }
      if(action==="data-menu"){const menu=this.shadowRoot.querySelector(".archive-data-menu");if(menu){menu.hidden=!menu.hidden;button.setAttribute("aria-expanded",String(!menu.hidden));}return;}
      if(action==="export"){await this.exportData();return;}
      if(action==="backup"){await this.backupDatabase();return;}
    }catch(error){this.status(error.message||String(error),'error');}
  }
}
if(!customElements.get("deepal-companion-panel"))customElements.define("deepal-companion-panel",DeepalCompanionPanel);
