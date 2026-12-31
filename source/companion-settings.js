/* Settings window (DeepalS05Settings, SETTINGS_TAG) and the card editor. Moved verbatim from card.js; the build
 * inserts this file where the classes stood, before the bridge modules that extend them. Configuration, defaults, keys
 * and persistence stay with their owners in card.js and the bridge. */
/* The three colour sections: the shared palette, the limits that must stay in rising order, and the notifications that pick a palette colour. */
const COLOUR_LEVELS = [["red", "Red"], ["orange", "Orange"], ["yellow", "Yellow"], ["green", "Green"]];
const COLOUR_LIMITS = { air: ["air_t1", "air_t2"], bat: ["bat_t1", "bat_t2", "bat_t3"], fuel: ["fuel_t1", "fuel_t2", "fuel_t3"] };
const COLOUR_NOTES = [["notify_alert_level", "Left open or unlocked", "unlock"], ["notify_ok_level", "Closed and locked", "lock"], ["notify_climate_level", "Climate", "fan"], ["notify_charge_level", "Charging", "bolt"]];
const COLOUR_KEYS = new Set(["air_c1", "air_c2", "air_c3", ...COLOUR_LEVELS.map((x) => "lvl_" + x[0]), ...Object.values(COLOUR_LIMITS).flat(), ...COLOUR_NOTES.map((x) => x[0])]);
/* The header of every section: [icon, what it is for (shown instead of the count), the same without a fuel tank]. A new section gets its icon here. */
/* The settings one car shares between all its card profiles: the same list as SHARED_KEYS in const.py (a test compares them). */
const CAR_SHARED = new Set(["prefix", "entities", "powertrain", "drive", "battery_kwh", "fuel_max", "charge_prompt_min_gain", "charge_prompt_recent", "charge_spike_jump",
  "refuel_detection", "refuel_source", "fuel_tank_l", "charge_target", "phone_car_sensor", "phone_car_value", "phone_tracker",
  "car_color", "iso_wheels", "hero_style", "hero_sky", "car_costume", "car_side", "image_path", "images"]);
const TIRE_RANGE = [0.5, 6]; /* bar: what a limit of your own may be */
const SEC_HEAD = {
  "Card design": ["sliders"], "Sections": ["rows"], "On the image": ["image"], "Top-right buttons": ["corner"], "Control buttons": ["power"], "Button style": ["switch"], "Info": ["info"], "Map & Trips": ["pin"],
  "Style": ["palette"], "Car image and Car View": ["car"], "Messages": ["chat"],
  "Climate": ["thermo"], "Button behaviour": ["timer"],
  "Charging on the card": ["plug"], "Energy tile": ["bolt"],
  "Vehicle setup": ["carside"], "Tyres": ["tyregauge"],
  "Card": ["sliders"], "Card page": ["expand"], "Sidebar": ["rows"], "Data update rate": ["timer"], "Vehicle data": ["gauge"], "Refuelling": ["fuel"], "Entity mapping": ["pulse"], "Size and margins": ["expand"], "Charging records": ["plan"],
  "Airflow colours": ["fan", "Climate temperature ranges"], "Level colours": ["battery", "Battery and fuel thresholds", "Battery thresholds"], "Notification colours": ["chat", "Live notification appearance"],
};
class DeepalS05Settings extends HTMLElement {
  connectedCallback() { I18N.watch(this.shadowRoot); }
  disconnectedCallback() { this._tro?.disconnect(); this._tro = null; clearTimeout(this._hlTimer); this._revealEnd?.(); }
  constructor() {
    super();
    this.attachShadow({ mode: "open" }); I18N.watch(this.shadowRoot); UI.slide(this.shadowRoot);
    this.mode = "card"; this.tab = "layout"; this._form = { entity: "", label: "", icon: "info", mkey: "", ment: "", mdi: "", tap: "", target: "", path: "", values: "", confirm:false };
    this._sig = null; this._note = "";
  }
  set hass(h) { this._hass = h; }
  set cfg(c) {
    const s = JSON.stringify(c);
    if (s === this._sig) return;
    const old = this._cfg; this._sig = s; this._cfg = c;
    if (this._coloursOnly(old, c)) this._syncColours(); else this._render();
  }
  get cfg() { return this._cfg; }
  /* readOnly: a user who cannot change the shared card profile (the backend allows config_patch to administrators only) sees the settings but never sends a change. */
  _emit(p) {
    if (this.readOnly) return;
    if ("buttons" in p !== "buttons_hidden" in p) p = { buttons: [...this._cfg.buttons], buttons_hidden: [...this._cfg.buttons_hidden], ...p }; /* saved together: the list says which buttons it knows (OPTIONAL_BUTTONS) */
    if (this._cfg?.location_mode === "hero" && ("location_mode" in p || "location_hero" in p)) p = { location_mode: "popup", ...p, location_hero: "location_hero" in p ? !locHero(this._cfg) : locHero(this._cfg) }; /* the retired Hero map becomes its two parts */
    this.onPatch && this.onPatch(p); }
  _setTab(t) { this._tabRequest=(this._tabRequest||0)+1;this._tabLoading=false;this.tab=t;this.onTab&&this.onTab(t);this._render(); }
  async _navigateTab(t){
    if(t===this.tab&&!this._tabLoading)return;
    const request=this._tabRequest=(this._tabRequest||0)+1;this._tabLoading=true;this.tab=t;this.onTab&&this.onTab(t);this._render();
    await new Promise(resolve=>setTimeout(resolve,1000));
    if(request!==this._tabRequest||!this.isConnected)return;this._tabLoading=false;this._render();
  }
  /* The page keeps its scroll position when the settings are redrawn (tab change, changed setting, loading placeholder). */
  _scrollers() {
    const out = [];
    let n = this;
    while (n) {
      if (n instanceof Element && n.scrollHeight > n.clientHeight) out.push(n);
      n = n.assignedSlot || n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
    }
    if (document.scrollingElement && !out.includes(document.scrollingElement)) out.push(document.scrollingElement);
    return out;
  }
  _keepScroll(draw, loading) {
    if (this._revealed && !loading) { const target = this._revealed; this._savedTops = null; draw(); this.reveal(target); return; } /* late data redrew the page on the way to a setting: go on to it */
    const saved = this._savedTops && this._savedTops.length ? this._savedTops : this._scrollers().map((el) => [el, el.scrollTop]);
    this._savedTops = loading ? saved : null;
    draw();
    const put = () => saved.forEach(([el, top]) => { if (top && el.scrollTop !== top) el.scrollTop = top; });
    put(); requestAnimationFrame(put); setTimeout(put, 120);
  }
  _renderTabLoading(){
    this._keepScroll(() => {
      this.shadowRoot.innerHTML='<style>'+SETTINGS_CSS+LOADER_CSS+'</style><div class="wrap">'+this._tabs()+'<div class="settings-loading" role="status" aria-live="polite">'+loaderHtml('sliders')+'</div></div>';
      this._bind();this._wireTabs();
    }, true);
  }

  _tabs() {
    if (this.mode === "system") return ""; /* the settings of the whole app are one short page */
    const T = [["layout", "Layout", "eye"], ["look", "Appearance", "sliders"], ["controls", "Controls", "power"], ["charge", "Charging", "bolt"], ["vehicle", "Vehicle", "carside"], ["advanced", "Advanced", "gear"]];
    return `<div class="tabbar"><button class="tn l" data-tn="-1" aria-label="Previous tabs" hidden>${ico("chevr")}</button><div class="tabs">${T.map(([k, l, i]) => `<button data-tab="${k}" class="${this.tab === k ? "on" : ""}">${ico(i)}<span>${l}</span></button>`).join("")}</div><button class="tn r" data-tn="1" aria-label="Next tabs" hidden>${ico("chevr")}</button></div>`;
  }
  _sortKey(kind) { return {sec:'order',top:'top_buttons',info:'info_order',info_custom:'info_custom'}[kind]||'buttons'; }
  _orderList(all, order, hidden, labelOf, kind, unused = [], why = "Not used by this card design") {
    let pos = 0;
    /* Sections: Status is its own tile right after the Vehicle image tile (no number, no handle, no arrows). It follows the image and is greyed out, with its switch disabled, while the image is off; its saved value is kept. */
    const sec = kind === "sec", items = sec ? order.filter((x) => x !== "status") : order;
    const heroOff = hidden.includes("hero"), statusOff = hidden.includes("status"), statusUn = unused.includes("status");
    const statusTile = () => `<div class="row status-tile ${statusOff ? "off" : ""} ${heroOff ? "dep" : ""} ${statusUn ? "unused" : ""}" data-id="status"${statusUn ? ` title="${esc(T("Not used by this card design"))}"` : ""}><b class="lk" aria-hidden="true">↳</b><span>${esc(labelOf("status"))}</span><button class="swb" data-vis="sec|status" ${heroOff ? "disabled" : ""} aria-label="${T("Show")} ${esc(labelOf("status"))}" aria-pressed="${!statusOff}"><i class="sw ${statusOff ? "" : "on"}"></i></button></div>`;
    return `<div class="list cols">${items.map((id, i) => {
      const off = hidden.includes(id), un = unused.includes(id);
      pos++;
      return `<div class="row ${off ? "off" : ""} ${un ? "unused" : ""}" data-dk="${kind}" data-id="${esc(id)}"${un ? ` title="${esc(T(why))}"` : ""}><i class="grip" aria-hidden="true" title="${T("Drag to reorder")}"></i><b class="pos" aria-hidden="true">${pos}</b><span>${esc(labelOf(id))}</span>
        <button class="mv" data-mv="${kind}|${id}|-1" ${i === 0 ? "disabled" : ""} aria-label="${esc(T("Move {0} up", T(labelOf(id))))}">${ico("up")}</button>
        <button class="mv" data-mv="${kind}|${id}|1" ${i === items.length - 1 ? "disabled" : ""} aria-label="${esc(T("Move {0} down", T(labelOf(id))))}">${ico("down")}</button>
        <button class="swb" data-vis="${kind}|${id}" aria-label="${T("Show")} ${esc(labelOf(id))}" aria-pressed="${!off}"><i class="sw ${off ? "" : "on"}"></i></button></div>${sec && id === "hero" ? statusTile() : ""}`;
    }).join("")}${sec && !items.includes("hero") ? statusTile() : ""}</div>`;
  }
  _sel(name, val, opts) { return `<select data-set="${name}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(val) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`; }
  _num(name, val, step = "0.1", attrs = "") { const fallback=DEFAULTS[name],fuel=name==='fuel_max',k=fuel?this._carUnits().k:1,hint=fuel?Math.round(940*k):fallback??0;if(k!==1&&Number(val)>0)val=Math.round(Number(val)*k);return `<input type="number" step="${step}" data-set="${name}" data-num data-default="${esc(fallback??0)}" placeholder="${esc(hint)}" value="${val===fallback?"":esc(val)}"${COLOUR_KEYS.has(name) ? "" : this._range(name)}${attrs}>`; }
  /* the full-tank range is kept in km and typed in the unit of the petrol-range sensor */
  _carUnits() { return haUnits(this._hass, this._hass?.states?.[resolveId(this._hass, this._cfg || {}, "sensor.total_odometer")]?.attributes?.unit_of_measurement); }
  _iconPick() {
    return `<div class="icons">${PICKABLE_ICONS.map((n) => `<button data-icon="${n}" class="${this._form.icon === n ? "on" : ""}" aria-label="${n}">${ico(n)}</button>`).join("")}</div>`;
  }
  _syncTapFields(group,code){
    const picks=group.querySelector('[data-value-options]');if(picks)picks.hidden=code!=='choose-value';
    group.querySelector('[data-control-options]').hidden=!['toggle','turn_on','turn_off','press'].includes(code);group.querySelector('[data-path-options]').hidden=!['navigate','url'].includes(code);
  }
  _formTap(){const f=this._form,number=NUMBER_ID.test(String(f.entity||'').trim());return !f.tap||(f.tap==='choose-value'&&!number)?(number?'choose-value':'more-info'):f.tap;}
  _tapOptions(code,entity){return CUSTOM_TAPS.filter(([value])=>value!=='choose-value'||value===code||NUMBER_ID.test(String(entity||'').trim())).map(([value,label])=>'<option value="'+value+'"'+(value===code?' selected':'')+'>'+esc(T(label))+'</option>').join('');}
  _syncAddTap(input){
    const group=input.closest('.add')?.querySelector('.custom-action-fields');if(!group)return;const code=this._formTap();
    group.querySelector('[data-f="tap"]').innerHTML=this._tapOptions(code,this._form.entity);
    group.closest('details').querySelector('summary').textContent=T('Tap action')+' · '+T(CUSTOM_TAPS.find(([value])=>value===code)[1]);this._syncTapFields(group,code);
  }
  _tapFields(kind='',index='',item=null){
    this._customActionsOpen ||= new Set();const key=item?kind+'|'+item.entity:'new';
    const entity=item?item.entity:this._form.entity,code=item?(item.tap_action?customTapCode(item.tap_action):NUMBER_ID.test(item.entity)?'choose-value':'more-info'):this._formTap(),allowed=item?(item.tap_action?.values||[]).join(', '):this._form.values||'',target=item?(item.tap_action?.entity||item.tap_action?.target?.entity_id||''):this._form.target||'',path=item?(item.tap_action?.navigation_path||item.tap_action?.url_path||''):this._form.path||'',confirmation=item?!!item.tap_action?.confirmation:!!this._form.confirm;
    const custom=item&&!CUSTOM_TAPS.some(([value])=>value===code),control=['toggle','turn_on','turn_off','press'].includes(code),linked=['navigate','url'].includes(code);
    const attrs=field=>item?'data-custom-action="'+kind+'|'+index+'" data-action-field="'+field+'"':'data-f="'+field+'"';
    const summary=CUSTOM_TAPS.find(([value])=>value===code)?.[1]||'Custom action';
    return '<details class="custom-action-details" data-action-editor="'+esc(key)+'"'+(this._customActionsOpen.has(key)?' open':'')+'><summary>'+esc(T('Tap action'))+' · '+esc(T(summary))+'</summary><div class="custom-action-fields"><label class="field">'+esc(T('Tap action'))+'<select '+attrs('tap')+'>'+(custom?'<option value="'+esc(code)+'" selected>'+esc(T('Custom action'))+'</option>':'')+this._tapOptions(code,entity)+'</select></label><label class="field" data-value-options'+(code==='choose-value'?'':' hidden')+'>'+esc(T('Allowed values (optional)'))+'<input type="text" '+attrs('values')+' value="'+esc(allowed)+'" placeholder="6, 8, 10, 13, 16"><small>'+esc(T('Leave empty to use the minimum, maximum and step of the entity.'))+'</small></label><div data-control-options'+(control?'':' hidden')+'><label class="field">'+esc(T('Action target (optional)'))+'<input '+ENTITY_FIELD_ATTRS+' '+attrs('target')+' value="'+esc(target)+'" placeholder="switch.my_switch"></label><label class="custom-confirm"><span>'+esc(T('Ask for confirmation'))+'</span><input type="checkbox" role="switch" class="sw" '+attrs('confirm')+(confirmation?' checked':'')+'></label></div><label class="field" data-path-options'+(linked?'':' hidden')+'>'+esc(T('Navigation path or URL'))+'<input '+attrs('path')+' value="'+esc(path)+'" placeholder="/deepal-companion-card"></label><small>'+esc(T('Long press always opens entity info. Read-only sensors need an action target to control.'))+'</small></div></details>';
  }
  _addForm(kind) {
    return `<div class="add"><label class="field">Entity<input type="text" ${ENTITY_FIELD_ATTRS} data-f="entity" placeholder="e.g. sensor.my_value" value="${esc(this._form.entity)}"></label>
      <label class="field">Label (optional)<input type="text" data-f="label" value="${esc(this._form.label)}"></label>
      <div class="field">Icon${this._iconPick()}</div>
      <label class="field">Or a Home Assistant icon (optional)<input type="text" data-f="mdi" placeholder="e.g. mdi:car-brake-abs" value="${esc(this._form.mdi)}"></label>
      ${this._tapFields()}
      <button class="btn sm" data-add="${kind}">${ico("plus")} Add</button></div>`;
  }
  _customRows(arr, kind) {
    return arr.length?'<div class="list">'+arr.map((x,i)=>`<div class="row custom-entity" data-dk="${kind}"><div class="custom-entity-header"><i class="grip" aria-hidden="true" title="${T('Drag to reorder')}"></i>${ico(x.icon||'info')}<div class="custom-entity-title"><strong>${esc(x.label||x.entity)}</strong><small>${esc(x.entity)}</small></div><button class="mv" data-mv="${kind}|${i}|-1" ${i===0?'disabled':''} aria-label="${esc(T('Move {0} up', x.label||x.entity))}">${ico('up')}</button><button class="mv" data-mv="${kind}|${i}|1" ${i===arr.length-1?'disabled':''} aria-label="${esc(T('Move {0} down', x.label||x.entity))}">${ico('down')}</button><button class="mv" data-del="${kind}|${i}" aria-label="${esc(T('Delete {0}', x.label||x.entity))}">${ico('trash')}</button></div>${this._tapFields(kind,i,x)}</div>`).join('')+'</div>':'';
  }

  _infoHtml(c) {
    const has = (k) => this._hass?.states?.[resolveId(this._hass, c, k)];
    const nod = (k) => { const st = has(k)?.state; return st === "unknown" || st === "unavailable" ? ` <small class="nod">No data</small>` : ""; };
    const order=c.info_order.filter(i=>(i==="charger_limit"||i==="next_service"||has(INFO_ITEMS[i][0]))&&((i!=="fuel_level"&&i!=="fuel_volume")||hasFuel(this._hass,c)));
    const U=this._carUnits(); /* "Odometer" reads miles on a car that counts miles */
    const iRows=order.map((id,i)=>`<div class="row" data-dk="info"><i class="grip" aria-hidden="true" title="${T('Drag to reorder')}"></i><b class="pos" aria-hidden="true">${i+1}</b>${ico(INFO_ITEMS[id][2])}<span>${esc(U.t(INFO_ITEMS[id][1]))}${nod(INFO_ITEMS[id][0])}</span>
      <button class="mv" data-mv="info|${id}|-1" ${i===0?'disabled':''} aria-label="${esc(T('Move {0} up', U.t(INFO_ITEMS[id][1])))}">${ico('up')}</button><button class="mv" data-mv="info|${id}|1" ${i===order.length-1?'disabled':''} aria-label="${esc(T('Move {0} down', U.t(INFO_ITEMS[id][1])))}">${ico('down')}</button>
      <button class="swb" data-info="${id}" aria-label="${esc(T(c.info.includes(id) ? 'Hide {0}' : 'Show {0}', U.t(INFO_ITEMS[id][1])))}" aria-pressed="${c.info.includes(id)}"><i class="sw ${c.info.includes(id)?'on':''}"></i></button></div>`).join('');
    return `<h4>Info</h4>
      <div class="list cols">${iRows}</div>
      ${this._customRows(c.info_custom, "info_custom")}${this._addForm("info_custom")}`;
  }
  _tabLayout(c) {
        return `
      <h4>Sections</h4>
      <p class="hint">${T("Drag the sections into the order you want and hide the ones you don’t need.")}</p>
      ${(DESIGN_UNUSED[c.companion_design] || []).length ? `<p class="hint">${T("Greyed-out sections aren’t used by this design. Your choices are kept.")}</p>` : ""}
      ${this._orderList(SECTIONS, hasFuel(this._hass, c) ? c.order : c.order.filter((x) => x !== "refuel"), [...c.hidden], (i) => SECTION_LABELS[i], "sec", DESIGN_UNUSED[c.companion_design] || [])}
      <h4>On the image</h4>
      ${this._tiles([...HERO_SHOW_OPTS.map(([k, l]) => ["data-hs", k, esc(I18N.t(l, [])), (c.hero_show || []).includes(k)]), ["data-tgl", "show_customize", "Settings button", c.show_customize !== false]])}
      <h4>Top-right buttons</h4>
      <p class="hint">${T("Order (left to right) and visibility of the small buttons in the image corner.")}</p>
      ${this._orderList(TOP_BTN_IDS, c.top_buttons, c.top_buttons_hidden, (i) => TOP_BTN_LABELS[i], "top")}
      <h4>Control buttons</h4>
      <p class="hint">Order and visibility of the control buttons.</p>
      ${this._orderList(BUTTON_IDS, c.buttons, c.buttons_hidden, (i) => BUTTON_LABELS[i], "btn", c.location_on ? [] : ["location"], "Enable Map & Trips")}
      <h4>Button style</h4>
      <label class="field inline">Layout ${this._sel("button_layout", c.button_layout, [["split", "Main buttons + “More”"], ["image", "Main buttons + “More” on the image"], ["imageall", "All buttons in “More” on the image"], ["swipe", "Swipe pages"], ["grid", "Rows (5 per row)"]])}</label>
      <label class="field inline">Labels ${this._sel("button_labels", c.button_labels, [["none", "No labels"], ["status", "Status only"], ["title", "Title only"], ["both", "Title + status (2 lines)"]])}</label>
      ${c.button_layout === "image" || c.button_layout === "swipe" ? this._opt(c.button_layout === "swipe" ? "Buttons per page" : "Main buttons", this._seg("button_primary", String(c.button_primary || 4), [["3", "3"], ["4", "4"], ["5", "5"]]), c.button_layout === "swipe" ? "Swipe left for the next buttons." : "The first buttons in the list go in the main row, the rest under “More”.") : ""}${c.button_layout === "split" || !c.button_layout ? `${this._opt("Main buttons", this._seg("button_primary", String(c.button_primary || 4), [["3", "3"], ["4", "4"], ["5", "5"]]), "The first buttons in the list go in the main row, the rest under “More”.")}${this._opt("The rest", this._seg("buttons_more", c.buttons_more || "collapse", [["collapse", "Hidden"], ["show", "Always visible"]]))}` : ""}
      ${this._opt("Size", this._seg("button_size", c.button_size, [["s", "Small"], ["m", "Medium"], ["l", "Large"]]))}
      ${this._infoHtml(c)}
      <h4>Map & Trips</h4>
      ${this._help(this._tg("location_on", !!c.location_on, esc(T("Enable Map & Trips"))), T("Enables Map & Trips. The Sections settings only control its visibility on the card.") + " " + T("Uses Home Assistant's own map: no API key or subscription needed."))}
      ${c.location_on && (c.hidden || []).includes("location") ? `<p class="hint">${esc(T("Map & Trips is hidden in Sections above. The feature stays on, also in the Control Center."))}</p>` : ""}
      ${c.location_on ? `${this._trackerHtml(c)}${(c.location_entity && !locTracker(this._hass, c.location_entity)) ? `<p class="hint bad" role="alert">${esc(T("Only a GPS tracker (device_tracker) can be used here."))}</p>` : ""}
      ${this._phonePositionHtml(c)}
      <h5>${esc(T("Display"))}</h5>
      <div class="opt"><div class="ol">${esc(T("Display mode"))}</div>${this._seg("location_mode", locMode(c), [["expand", T("Expandable")], ["popup", T("Popup")], ["trips", T("Summary")]])}<small class="od">${esc(T({ expand: "Compact location strip with expandable details.", popup: "Opens Map & Trips in a separate window, from its button in Control buttons.", trips: "Location, parked duration and daily trips." }[locMode(c)]))}</small></div>
      ${this._help(this._tg("location_hero", locHero(c), esc(T("Map button on vehicle image"))), T("Switches the picture between the car and the map, with any display mode."))}
      ${this._help(this._tg("location_hide", c.location_hide === true, esc(T("Hide unavailable location"))), T("On: without a position, the display on the card and both map buttons are hidden. Off: they stay, and the Summary still shows the trips."))}
` : ""}`;
  }
  /* The trackers by name, the car's own first. The position kept from the phone is not a choice: it is used by itself. */
  _trackerHtml(c) {
    const hass = this._hass, reg = hass?.entities || {};
    const chosen = (c.location_entity && phoneInUse(hass, c)) || c.location_entity || ""; // one phone for the car, shown in every profile
    const name = (id) => hass?.states?.[id]?.attributes?.friendly_name || id;
    const other = (id) => (reg[id]?.platform === "deepal" ? 0 : 1);
    const ids = Object.keys(hass?.states || {}).filter((id) => locOffered(hass, id))
      .sort((a, b) => other(a) - other(b) || name(a).localeCompare(name(b)));
    if (chosen && !ids.includes(chosen)) ids.push(chosen);
    const auto = locEntityAuto(hass, c);
    const field = `<label class="field" data-ha-name>${esc(T("Vehicle location"))}<select data-set="location_entity" data-text><option value="">${esc(T("Automatic"))}${auto ? " · " + esc(name(auto)) : ""}</option>${ids.map((id) => `<option value="${esc(id)}" ${id === chosen ? "selected" : ""}>${esc(name(id))}</option>`).join("")}</select></label>`;
    return this._help(`<h5>${esc(T("Location source"))}</h5>`, T("Automatic uses the vehicle's position first, and the configured phone as a fallback while the vehicle gives none."), field);
  }
  /* The phone that gives the car's position (phone_position.py): with Automatic it is chosen here, otherwise in Location
   * entity. Only its own sensors that can tell it is in the car are offered. The car's own tracker, or another GPS
   * unit, needs no phone and shows nothing here. data-ha-name: names from Home
   * Assistant and finished sentences, which the word-by-word translation must leave alone. */
  _phonePositionHtml(c) {
    const hass = this._hass, phone = phoneInUse(hass, c);
    const automatic = !c.location_entity, named = (id) => hass?.states?.[id]?.attributes?.friendly_name || id;
    const phones = automatic ? [...new Set([phone, ...Object.keys(hass?.states || {}).filter((id) => locOffered(hass, id) && locPhone(hass, id))].filter(Boolean))]
      .sort((a, b) => named(a).localeCompare(named(b))) : [];
    const head = phone || phones.length ? this._help(`<h5>${esc(T(automatic ? "Phone fallback" : "Phone position"))}</h5>`, (automatic ? T("Used while the vehicle location is unavailable.") + " " : "") + T("The device gives the position while its sensor shows the connected state. The last parked location is kept.")) : "";
    const device = phones.length ? `<label class="field" data-ha-name>${esc(T("Device"))}<select data-set="phone_tracker" data-text><option value="">${esc(T("No device"))}</option>${phones.map((id) => `<option value="${esc(id)}" ${id === phone ? "selected" : ""}>${esc(named(id))}</option>`).join("")}</select></label>` : "";
    if (!phone) return head + device;
    const sensor = c.phone_car_sensor || "";
    this._loadPhoneIds(phone);
    const found = phoneSensors(hass, phone, this._phoneIds?.uids);
    const own = named(phone) + " ", short = (name) => (name.startsWith(own) && name.slice(own.length).trim()) || name;/* the phone is named right above */
    const sensors = [...new Set([sensor, ...found].filter(Boolean))].map((id) => [id, short(named(id))]);
    const select = (key, label, rows, none) => `<label class="field" data-ha-name>${esc(label)}<select data-set="${key}" data-text>${none ? `<option value="">${esc(none)}</option>` : ""}${rows.map(([v, l]) => `<option value="${esc(v)}" ${v === c[key] ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    const state = phoneState(hass, c), hint = (text) => `<p class="hint" data-ha-name>${esc(text)}</p>`;
    return `${head}
      <div class="pf">${device}${sensors.length ? select("phone_car_sensor", T("In-car detection sensor"), sensors, sensor ? "" : "—") : ""}${sensor ? select("phone_car_value", T("Connected state"), this._phoneValues(sensor).map((v) => [v, v === "on" ? T("On") : v]), c.phone_car_value ? "" : "—") : ""}</div>
      ${!sensors.length ? hint(T("Switch on a sensor in the phone's app: Audio Output (iPhone), Android Auto or Bluetooth (Android).")) : state === "setup" ? hint(T("Finish the phone choice in the settings")) : state === "wait" && locRead(hass, c).status !== "ok" ? hint(T("Ready. The car appears on the map after the next drive.")) : ""}`;
  }
  /* Data that arrives late redraws the page, but not under an open list: the choice made in it would be lost. */
  _renderLate() {
    const menu = [...this.shadowRoot.querySelectorAll("deepal-companion-choice")].map((list) => list.menu).find((m) => m?.matches(":popover-open"));
    const typed = this.shadowRoot.activeElement, busy = menu || (/^(SELECT|INPUT|TEXTAREA)$/.test(typed?.tagName) ? typed : null);
    if (!busy) return this._render();
    if (this._lateFor === busy) return;
    this._lateFor = busy;
    const kind = menu ? "toggle" : "blur", ended = (event) => {
      if (menu && event.newState !== "closed") return; // the message of its own opening can still be on its way
      busy.removeEventListener(kind, ended);
      setTimeout(() => { if (this._lateFor === busy) this._lateFor = null; if (busy.isConnected && this.isConnected) this._renderLate(); });
    };
    busy.addEventListener(kind, ended);
  }
  /* The registry's own id of each sensor of this phone, asked once. It stays in this page only. */
  _loadPhoneIds(phone) {
    const hass = this._hass, reg = hass?.entities || {}, device = reg[phone]?.device_id;
    if (!device || typeof hass.callWS !== "function") return Promise.resolve();
    if (this._phoneIds?.device === device) return this._phoneIds.done;
    const asked = this._phoneIds = { device, uids: {} };
    const ids = Object.keys(reg).filter((id) => reg[id].device_id === device && /^(sensor|binary_sensor)\./.test(id));
    asked.done = Promise.resolve(hass.callWS({ type: "config/entity_registry/get_entries", entity_ids: ids })).then((entries) => {
      asked.uids = Object.fromEntries(Object.entries(entries || {}).filter(([, e]) => e?.unique_id).map(([id, e]) => [id, e.unique_id]));
      if (this._phoneIds === asked && Object.keys(asked.uids).length) this._renderLate();
    }).catch(() => {}); // without the registry the entity ids are read instead
    return asked.done;
  }
  /* The values that can mean "in the car": the usual one, then what the sensor reports now and reported before. */
  _phoneValues(id) {
    const hass = this._hass;
    if (this._reported?.id !== id && typeof hass?.callWS === "function") {
      const asked = this._reported = { id, values: [] };
      Promise.resolve(hass.callWS({ type: "history/history_during_period", start_time: new Date(Date.now() - 7 * 86400000).toISOString(),
        entity_ids: [id], minimal_response: true, no_attributes: true, significant_changes_only: false })).then((result) => {
        asked.values = ((result && result[id]) || []).map((row) => row.s).reverse();
        if (this._reported === asked && asked.values.length) this._renderLate();
      }).catch(() => {}); // without history the usual value and the current one are offered
    }
    const now = hass?.states?.[id]?.state, past = this._reported?.id === id ? this._reported.values : [];
    const listed = Object.entries(hass?.states?.[id]?.attributes || {}).filter(([k, v]) => k !== "paired_devices" && Array.isArray(v)).flatMap(([, v]) => v); // e.g. connected Bluetooth devices
    const can = [phoneCarDefault(phoneCarKind(id, this._phoneIds?.uids[id])), ...String(now || "").split(", "), ...listed, ...past].filter((v) => typeof v === "string" && v && !PHONE_NOT_CAR.test(v));
    return [...new Set([this.cfg?.phone_car_value, ...can].filter(Boolean))].slice(0, 12);
  }
  _tiles(items) { return `<div class="tgrid">${items.map(([attr, k, l, on, ic]) => `<button class="tile ${on ? "on" : ""}" ${attr}="${esc(k)}" aria-pressed="${!!on}">${ic || ""}<span>${l}</span><i class="tk"></i></button>`).join("")}</div>`; }
  _tileWide(attr, k, l, sub, on, ic) { return `<button class="tile wide ${on ? "on" : ""}" ${attr}="${esc(k)}" aria-pressed="${!!on}">${ic || ""}<span><b>${l}</b><small>${sub}</small></span><i class="tk"></i></button>`; }
  _fxCards(cur) {
    const dot = (x, y, r) => `<circle class="ha" cx="${x}" cy="${y}" r="${r + 3}"/><circle class="pd" cx="${x}" cy="${y}" r="${r}"/>`;
    const art = {
      none: `<circle class="no" cx="22" cy="22" r="10"/><path class="no" d="M15 29 29 15"/>`,
      port: dot(22, 22, 5),
      flow: `<path class="fl" d="M6 34Q16 14 38 12"/>`,
      flow_port: `<path class="fl" d="M5 35Q12 22 27 17"/>${dot(32, 15, 4)}`,
      sweep: `<clipPath id="fxc"><rect x="8" y="14" width="28" height="16" rx="6"/></clipPath><rect class="cr" x="8" y="14" width="28" height="16" rx="6"/><g clip-path="url(#fxc)"><rect class="bd" x="0" y="10" width="9" height="24"/></g>`
    };
    const items = [["none", "None", "None"], ["port", "Light pulse", "Pulse of the charger light (at the charge port on photos)"], ["flow", "Cable flow", "Energy flow along the cable"], ["flow_port", "Flow + pulse", "Cable flow + light pulse"], ["sweep", "Light sweep", "Light sweep across the car"]];
    return `<div class="fxg">${items.map(([k, l, long]) => `<button class="fx ${cur === k ? "on" : ""}" data-sset="charge_fx|${k}" aria-pressed="${cur === k}" title="${esc(T(long))}"><i class="fxp"><svg viewBox="0 0 44 44" aria-hidden="true">${art[k]}</svg></i><span>${l}</span></button>`).join("")}</div>`;
  }
  _pick(key, cur, items) { return `<div class="fxg pvg">${items.map(([v, l, art]) => `<button class="fx pv ${cur === v ? "on" : ""}" data-sset="${key}|${v}" aria-pressed="${cur === v}"><i class="pvp" aria-hidden="true">${art}</i><span>${esc(T(l))}</span></button>`).join("")}</div>`; }
  _chgPreviews() {
    /* the charging scene picture the card shows while the charger is connected, with each style where the card puts it */
    const src = `${SCRIPT_BASE}images/` + "charge/scene.webp";
    const car = `<img class="pscene" src="${esc(layerAsset(src))}" alt="" loading="lazy" decoding="async">`;
    return [
      ["above", "Above", `${car}<b class="pl above"><em>16 A</em><small>1h 20m · AC</small></b>`],
      ["beside", "Beside", `${car}<b class="pl beside"><em>16 A</em><small>1h 20m · AC</small></b>`],
      ["split", "Split", `${car}<b class="pl lft"><em>16 A</em></b><b class="pl rgt">1h 20m</b>`],
      ["icons", "Icons", `${car}<b class="pl icn"><span>${ico("bolt")}16 A</span><span>${ico("timer")}1h 20m</span><span>${ico("plug")}AC</span></b>`]
    ];
  }
  _tilePreviews() { /* mini copies of the real Energy tile (title, range lines, ring or half gauge), so the choice looks like the result */
    const R = this._carUnits(), far = (km) => `<b>${Math.round(km * R.k)}</b><small>${R.d}</small>`;
    const lines = (cls) => `<span class="el"><span class="ei">${ico("bolt")}${far(101)}</span><span class="ei">${ico("fuel")}${far(495)}</span></span>`;
    const hg = (r, p) => { const d = `M${100 - r} 100A${r} ${r} 0 0 1 ${100 + r} 100`; return `<path d="${d}" pathLength="100"/><path class="v" d="${d}" pathLength="100" stroke-dasharray="${p} 100"/>`; };
    const ring = (r, p, cls) => { const k = (r * Math.SQRT1_2).toFixed(1), d = `M${(50 - k).toFixed(1)} ${(50 + +k).toFixed(1)}A${r} ${r} 0 1 1 ${(50 + +k).toFixed(1)} ${(50 + +k).toFixed(1)}`; return `<path d="${d}" pathLength="100"/><path class="v ${cls}" d="${d}" pathLength="100" stroke-dasharray="${(p * 1).toFixed(1)} 100"/>`; };
    return [
      ["ring", "Ring", `<span class="pt en"><em class="et">Energy</em>${lines()}<span class="pr"><svg viewBox="0 0 100 100" aria-hidden="true">${ring(44, 84, "")}${ring(31, 53, "f")}</svg><span class="pc"><b>84<small>%</small></b><span class="pf">${ico("fuel")}53<small>%</small></span></span></span></span>`],
      ["gauge", "Half gauge", `<span class="pt en g"><em class="et">Energy</em><svg class="phg" viewBox="0 0 200 106" aria-hidden="true">${hg(88, 84)}<g class="in">${hg(66, 53)}</g></svg><span class="pc"><b>84<small>%</small></b><span class="pf">${ico("fuel")}53<small>%</small></span></span><span class="pbo"><span class="ei">${ico("bolt")}${far(101)}</span><span class="ei">${ico("fuel")}${far(495)}</span></span></span>`],
      ["liquid", "Liquid", `<span class="pt en l"><em class="et">Energy</em>${lines()}<span class="pr"><svg viewBox="0 0 100 100" aria-hidden="true"><clipPath id="pvlq"><path clip-rule="evenodd" d="${energyLiquidRing()}"/></clipPath><path class="lm-t" fill-rule="evenodd" d="${energyLiquidRing()}"/><g clip-path="url(#pvlq)"><path class="lm-w" transform="translate(0 ${energyLiquidY(68).toFixed(1)})" d="M0 0q6 -3 12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0t12 0V100H0Z"/></g><circle class="lm-f lm-ft" cx="50" cy="50" r="33.4"/><circle class="lm-f" cx="50" cy="50" r="33.4" pathLength="100" stroke-dasharray="53 100" transform="rotate(-90 50 50)"/></svg><span class="pc"><b>68<small>%</small></b></span></span></span>`],
      ["rings", "Two rings", `<span class="pt en r2"><em class="et">Energy</em>${[["bolt", 84, 101, `<svg viewBox="0 0 240 240" aria-hidden="true">${KIT.segments({ n: 24, bar: [19.2, 26.4], to: 0.84 })}</svg>`], ["fuel", 53, 495, `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle class="v" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="51 100" transform="rotate(-86 50 50)"/></svg>`]].map(([icon, pct, km, art]) => `<span class="rc"><span class="rg">${art}<b>${pct}<small>%</small></b></span><span class="ei">${ico(icon)}${far(km)}</span></span>`).join("")}</span>`]
    ];
  }
  _climatePreviews() { /* mini copies of the real Climate tile */
    const temp = (sub) => `<span class="ct"><small>Inside</small><b>20°</b>${sub ? "<em>22°</em>" : ""}</span>`, power = ico("power"), now = KIT.heatPart(20), goal = KIT.heatPart(22);
    return [
      ["steps", "Target with − / +", `<span class="pt en cl"><em class="et">Climate</em>${temp()}<span class="cp">${power}</span><span class="cs"><i>−</i><b>22°</b><i>+</i></span></span>`],
      ["circle", "Large circle", `<span class="pt en cl"><em class="et">Temperature</em>${temp(true)}<span class="cp big">${power}</span></span>`],
      ["dial", "Temperature ring", `<span class="pt en cl"><em class="et">Climate</em>${temp(true)}<span class="pr"><svg viewBox="0 0 240 240">${KIT.segments({ n: 40, bar: [12, 24], to: now, at: KIT.heat, mark: goal, run: { from: now, to: goal, at: KIT.heat } })}</svg><span class="cp on">${power}</span></span></span>`]
    ];
  }
  /* A number with − and +. `label` is the name of the row: the field and its two buttons are announced with it. */
  _stp(name, val, step, unit, label) { const fb = DEFAULTS[name], cur = val == null ? fb : val, l = T(label); return `<div class="stp"><button class="mv" data-stp="${name}|-${step}" aria-label="${esc(T("Decrease {0}", l))}">${ico("minus")}</button><input type="number" step="${step}" data-set="${name}" data-num data-default="${esc(fb ?? 0)}" value="${esc(cur)}"${this._range(name)} aria-label="${esc(l)}"><b>${unit}</b><button class="mv" data-stp="${name}|${step}" aria-label="${esc(T("Increase {0}", l))}">${ico("plus")}</button></div>`; }
  _range(name) { const r = NUM_RANGE[name]; return r ? ` min="${r[0]}" max="${r[1]}"` : ""; }
  _fitTiles() { this._fitAxis(); /* phones (narrow settings): everything in one column. Wider: as many tiles as fit (max 5), never leaving a single tile alone on the last row; lists use two columns */
    const NARROW = 480, sr = this.shadowRoot;
    sr.querySelectorAll(".tgrid").forEach((g) => { const n = g.children.length, w = g.clientWidth; if (!w) return; if (w < NARROW) { g.style.setProperty("--c", 1); return; } const cmax = Math.max(2, Math.min(5, Math.floor((w + 8) / 108))); let c = cmax; for (let k = cmax; k >= 2; k--) if (n % k !== 1) { c = k; break; } g.style.setProperty("--c", Math.min(c, n)); });
    sr.querySelectorAll(".list.cols").forEach((g) => { if (g.clientWidth) g.style.setProperty("--lc", g.clientWidth < NARROW ? 1 : 2); });
    sr.querySelectorAll(".pvg").forEach((g) => { const w = g.clientWidth, n = g.children.length; if (w) g.style.setProperty("--fxc", `repeat(${w >= n * 128 ? n : 2}, minmax(0,1fr))`); });
    sr.querySelectorAll(".fxg:not(.pvg)").forEach((g) => { if (g.clientWidth) { const one = g.clientWidth < NARROW; g.classList.toggle("one", one); g.style.setProperty("--fxc", one ? "minmax(0,1fr)" : "repeat(auto-fit, minmax(96px, 1fr))"); } });
  }
  _tabControls(c) {
    const conf = [["lock", "Lock"], ["unlock", "Unlock"], ["windows", "Open windows"], ["trunk", "Open trunk"], ["climate", "Climate"], ["flash", "Lights"], ["honk", "Horn"], ["find", "Locate"], ["refresh", "Refresh data"]];
    return `<h4>Climate</h4>
      ${this._opt("Climate tile", this._pick("climate_ui", c.climate_ui === "circle" || c.climate_ui === "dial" ? c.climate_ui : "steps", this._climatePreviews()), "Target with − / +: shows and adjusts the target temperature. Large circle: the classic tile with a big on/off button. Temperature ring: the inside temperature on a ring from cool to warm, with the on/off button in the middle.")}
      <h4>Climate on-mode</h4>
      <label class="field">Climate on-mode<input type="text" data-set="climate_on_mode" data-text value="${esc(c.climate_on_mode || "")}" placeholder="auto"></label>
      <h4>Waiting effect</h4>
      ${this._opt("While a button waits for the car", this._pick("pending_fx", ["arc", "pulse", "neon"].includes(c.pending_fx) ? c.pending_fx : "arc", [["arc", "Spinning arc", '<span class="pfxd arc"></span>'], ["pulse", "Soft pulse", '<span class="pfxd pulse"></span>'], ["neon", "Neon ring", '<span class="pfxd neon"></span>']]), "Shown around a control button until the car confirms, with Sending…, Waking or Confirming… below.")}
      <h4>Ask for confirmation</h4>
      ${this._tiles(conf.map(([k, l]) => ["data-conf", k, l, c.confirm.includes(k), ico("shield")]))}
      ${this._tileWide("data-tgl", "confirm_temp", "Confirm temperature change while the climate is off", "The − and + of the Climate tile turn the climate on; this asks first.", c.confirm_temp !== false, ico("thermo"))}
`;
  }
  _cardPageSection() {
    const on = this._cardPageSidebar === true, admin = !!this._hass?.user?.is_admin;
    const pin = this._cardPagePin || {}, rows = this._cardPageViews || [], dsg = pin.design || "";
    const opts = [["", T("Automatic (last profile used in this browser)")], ...rows.map((r) => [r.vehicle_id + "|" + r.view_id, r.label])];
    const cur = pin.view_id ? pin.vehicle_id + "|" + pin.view_id : "";
    const mk = (attr, val, list) => `<select ${attr}${admin ? "" : " disabled"}>${list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(val) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const designs = [["", T("Use profile design")], ["mobile", T("Mobile")], ["tablet", T("Tablet")], ["energy", T("Energy")], ["minimal", T("Minimal")], ["ultra", T("Ultra minimal")]];
    return `<h4>${T("Card page")}</h4><p class="hint">${T("This page always uses the profile and design chosen here, whatever is chosen elsewhere.")}</p>
      <label class="field inline">${T("Card profile")} ${mk("data-card-page-view", cur, opts)}</label>
      <label class="field inline">${T("Design")} ${mk("data-card-page-design", dsg, designs)}</label>
      <h4>${T("Sidebar")}</h4><p class="hint">${T("Shows only the card, without Companion controls. Reload the page after changing this.")}</p><div class="list"><button class="row tg${on ? " on" : ""}" data-card-page-sidebar aria-pressed="${on}"${admin ? "" : " disabled"}><span>${T("Show “Deepal Card” in the sidebar")}</span><i class="sw${on ? " on" : ""}"></i></button></div>`;
  }
  /* Data update rate: one backend setting for the whole integration (saved readings and live notification refreshes). */
  _updateRateSection() {
    const admin = !!this._hass?.user?.is_admin, cur = this._updateRate ?? 0;
    return `<h4>${T("Data update rate")}</h4><p class="hint">${T("How often Companion saves readings and updates live notifications. Live follows every change; 5 or 10 minutes saves data. The car’s own update rate is set in Deepal Alternative.")}</p>
      <div class="seg wide">${[[0, T("Live")], [300, T("5 min")], [600, T("10 min")]].map(([v, l]) => `<button data-update-rate="${v}" class="${v === cur ? "on" : ""}" aria-pressed="${v === cur}"${admin ? "" : " disabled"}>${esc(l)}</button>`).join("")}</div>`;
  }
  async _loadUpdateRate() {
    if (this._updateRate !== undefined || typeof this._hass?.callWS !== "function") return;
    try { this._updateRate = (await this._hass.callWS({ type: "deepal_companion/request", op: "update_rate_get" })).seconds || 0; } catch (_) { this._updateRate = 0; }
    this._render?.();
  }
  _paintUpdateRate() {
    this.shadowRoot?.querySelectorAll("[data-update-rate]").forEach((b) => { const on = Number(b.dataset.updateRate) === this._updateRate; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.disabled = !this._hass?.user?.is_admin; });
  }
  async _setUpdateRate(seconds) {
    const before = this._updateRate ?? 0; if (seconds === before) return;
    this._updateRate = seconds; this._paintUpdateRate();
    this.shadowRoot?.querySelectorAll("[data-update-rate]").forEach((b) => { b.disabled = true; });
    try { this._updateRate = (await this._hass.callWS({ type: "deepal_companion/request", op: "update_rate_set", data: { seconds } })).seconds; }
    catch (_) { this._updateRate = before; }
    this._paintUpdateRate();
  }
  async _loadCardPageSwitch() {
    if (this._cardPageSidebar !== undefined || typeof this._hass?.callWS !== "function") return;
    try {
      const info = await this._hass.callWS({ type: "deepal_companion/card_panel" });
      this._cardPageSidebar = !!info.sidebar; this._cardPagePin = { vehicle_id: info.vehicle_id || "", view_id: info.view_id || "", design: info.design || "" };
    } catch (_) { this._cardPageSidebar = false; }
    try {
      const cars = await this._hass.callWS({ type: "deepal_companion/request", op: "list" });
      this._cardPageViews = cars.flatMap((car) => car.views.map((v) => ({ vehicle_id: car.id, view_id: v.id, label: cars.length > 1 ? car.name + " · " + v.name : v.name })));
    } catch (_) { this._cardPageViews = []; }
    this._render?.();
  }
  async _setCardPagePin(patch) {
    const before = this._cardPagePin;
    this._cardPagePin = { ...before, ...patch };
    try { this._cardPagePin = { ...this._cardPagePin, ...(await this._hass.callWS({ type: "deepal_companion/card_panel", ...patch })) }; delete this._cardPagePin.sidebar; delete this._cardPagePin.url; }
    catch (_) { this._cardPagePin = before; }
    this._render?.();
  }
  _paintCardPage() {
    const b = this.shadowRoot?.querySelector("[data-card-page-sidebar]"); if (!b) return;
    const on = this._cardPageSidebar === true;
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.querySelector(".sw")?.classList.toggle("on", on);
    b.disabled = !this._hass?.user?.is_admin;
  }
  async _setCardPageSidebar() {
    const wanted = this._cardPageSidebar !== true, b = this.shadowRoot?.querySelector("[data-card-page-sidebar]");
    if (b) b.disabled = true;
    try { this._cardPageSidebar = !!(await this._hass.callWS({ type: "deepal_companion/card_panel", sidebar: wanted })).sidebar; }
    catch (_) { this._cardPageSidebar = !wanted; }
    this._paintCardPage();
  }
  /* Says which settings of a section belong to the car, in every card profile. Nothing is shown for a section of this profile only. */
  _paintScope() {
    const ROW = ".opt,.orow,.field,.row.tg,button.tile,.lvrow,.sw-c", OWN = "[data-conf],[data-vis],[data-hs],[data-info],[data-add]";
    for (const g of this.shadowRoot.querySelectorAll(".grp[data-sec]")) {
      const box = g.querySelector(":scope > .gb"), names = new Set(); let own = !!box.querySelector(OWN);
      for (const el of box.querySelectorAll("[data-set],[data-sset],[data-tgl],[data-stp],[data-img],[data-addent]")) {
        const d = el.dataset, raw = (d.set || d.sset || d.tgl || d.stp || "").split("|")[0], key = "img" in d ? "images" : "addent" in d || raw === "_mkey" ? "entities" : raw;
        if (!key || key.startsWith("_")) continue;
        if (!CAR_SHARED.has(key)) { own = true; continue; }
        const row = el.closest(ROW), name = row && (row.querySelector(".ol,.hh > span,b,span") || row).cloneNode(true);
        if (name) { name.querySelectorAll("small,i,input,select,textarea,svg,ha-icon").forEach((x) => x.remove()); const text = name.textContent.replace(/\s+/g, " ").trim(); if (text) names.add(T(text)); }
        else names.add("");
      }
      if (!names.size) continue;
      const list = [...names].filter(Boolean), note = document.createElement("p");
      note.className = "hint scope"; note.textContent = own && list.length ? T("For all card profiles of this car: {0}.", list.join(", ")) : T("This section applies to all card profiles of this car.");
      box.prepend(note);
    }
  }
  _mappingNow(key) {
    const id = key ? resolveId(this._hass, this._cfg, key) : "";
    return this._hass?.states?.[id] ? I18N.t("Used now: {0}", [id]) : "";
  }
  /* The save button always says why it cannot be used, and confirms a save: it is never silently without effect. */
  _mappingState() {
    const key = this._form.mkey, id = this._form.ment.trim();
    if (!key || !id) return { off: true, text: "" };
    if (!id.startsWith(key.split(".")[0] + ".") || (!this._hass?.states?.[id] && !this._hass?.entities?.[id])) return { off: true, text: I18N.t("Choose an entity from the list.", []) };
    if (id !== resolveId(this._hass, this._cfg, key)) return { off: false, text: "" };
    return { off: true, text: I18N.t(this._mapped === `${key}|${id}` ? "Saved. This entity is now used." : "This is already the one in use.", []) };
  }
  _paintMapping() {
    const state = this._mappingState(), button = this.shadowRoot.querySelector("[data-addent]"), text = this.shadowRoot.querySelector("[data-mapping-msg]");
    if (button) button.disabled = state.off;
    if (text) text.textContent = state.text;
  }
  _tabVehicle(c) {
    /* A saved id that is the automatic one changes nothing (setup stores one for the battery): only real choices are listed. */
    const ents = Object.entries(c.entities).filter(([k, v]) => v !== resolveId(this._hass, { ...c, entities: {} }, k)), cc = CAR_COLORS.some((x) => x[0] === c.car_color) ? c.car_color : "black";
    /* Every key can be re-picked. A key is missing only when Home Assistant has no entity for it at all: a sleeping car
     * (unavailable) is still found, and an electric car has no petrol range to find. */
    const exists = (id) => !this._hass?.states || !!this._hass.states[id] || !!this._hass.entities?.[id];
    const roles = uniq(OTHER_KEYS), missing = roles.filter((k) => (k !== "sensor.fuel_range" || hasFuel(this._hass, c)) && !exists(resolveId(this._hass, c, k)));
    const offered = [...missing, ...roles.filter((k) => !missing.includes(k))];
    if (!offered.includes(this._form.mkey)) this._form.mkey = "";
    /* A saved id that Home Assistant no longer knows is skipped by resolveId: say so, so it can be removed. */
    const stale = (id) => !!this._hass?.states && !this._hass.states[id] && !this._hass.entities?.[id];
    return `${this._tabGeneral(c)}<h4>Vehicle setup</h4>
      <label class="field">Entity prefix (e.g. s05)<input type="text" data-set="prefix" data-text value="${esc(c.prefix)}" list="dl-pfx"></label>
      <datalist id="dl-pfx">${pfxCandidates(this._hass).map((p) => `<option value="${esc(p)}"></option>`).join("")}</datalist>
      ${(() => { const e = effPrefix(this._hass, c); return e !== c.prefix ? `<p class="hint">${T("Prefix {0} not found; using {1} automatically. Edit the field to save it.", `<code>${esc(c.prefix)}</code>`, `<code>${esc(e)}</code>`)}</p>` : ""; })()}
      ${this._opt("Vehicle type", this._seg("powertrain", c.powertrain || "auto", [["auto", "Automatic"], ["phev", "Plug-in hybrid"], ["ev", "Electric"]]), "“Automatic” detects the type from the fuel sensors.")}
      ${this._opt("Drivetrain", this._seg("drive", c.drive || "2wd", [["2wd", "Two-wheel drive"], ["awd", "Four-wheel drive (AWD)"]]), "Used by the maintenance schedule: the front gear oil of an AWD electric car.")}
      ${this._orow("Battery capacity (kWh)", `<input type="number" step="0.1" data-set="battery_kwh" data-num min="0" max="500" value="${Number(c.battery_kwh) > 0 ? esc(c.battery_kwh) : ""}" placeholder="${autoKwh(this._hass, c)}">`, T("Automatic: 18.4 kWh (plug-in hybrid) or 68.8 kWh (electric). Enter a value only to change it."))}
      <div class="cvrow"><div class="cvbox"><span>Car colour</span><div class="swd" role="radiogroup" title="${esc(T("Used by the Car View image (vehicle popup and, if you choose it, the hero)."))}">${CAR_COLORS.map(([k, n, hex]) => `<button data-sset="car_color|${k}" class="${k === cc ? "on" : ""}" style="background:${hex}" title="${esc(T(n))}" aria-label="${esc(T(n))}"></button>`).join("")}</div></div>
        <label class="cvbox"><span>Wheels (Car View)</span>${this._sel("iso_wheels", ["cover", "open", "pro"].includes(c.iso_wheels) ? c.iso_wheels : "cover", [["cover", "20″ with covers"], ["open", "20″ without covers"], ["pro", "18″ Pro"]])}</label></div>
      ${this._tabTank(c)}
      <h4>Photos (hero & dashboard)</h4>
      <p class="hint">${T("Photos load from the {0} folder next to the card. Set another folder or file per photo and check that it exists.", "<code>images/car/</code>")}</p>
      <label class="field">Hero photos folder (empty = automatic)<input type="text" data-set="image_path" data-text value="${esc(c.image_path || "")}" placeholder="${esc(SCRIPT_BASE)}images/car/"></label>
      <div class="list">${Object.keys(ALL_FILES).map((k) => `<div class="chk"><span class="th" data-probe-hero="${k}"></span><div class="grow"><div>${esc(HERO_LABELS[k])}</div><input type="text" data-img="${k}" value="${esc(c.images[k] || "")}" placeholder="${esc(ALL_FILES[k])}"></div><span class="st" data-st-hero="${k}">…</span></div>`).join("")}</div>
      ${this._tabTires(c)}
      <h4>${esc(I18N.t("Entity mapping", []))}</h4>
      ${missing.length ? `<p class="hint">${esc(I18N.t("Some sensors were not found. Choose them below if your car has them.", []))}</p>` : ents.length ? "" : `<p class="hint">${esc(I18N.t("All sensors found automatically.", []))}</p>`}
      ${ents.length ? `<p class="hint">${esc(I18N.t("Your saved choices. Remove one to go back to automatic.", []))}</p><div class="list">${ents.map(([k, v]) => `<div class="row"><span data-ha-name>${esc(this._entityRoleName(k,c))}<small>${esc(v)}</small>${stale(v) ? `<small data-ent-stale>${esc(I18N.t("Saved entity not found. The automatic one is used instead.", []))}</small>` : ""}</span><button class="mv" data-delent="${esc(k)}" aria-label="${esc(I18N.t("Remove {0} override", [this._entityRoleName(k,c)]))}">${ico("trash")}</button></div>`).join("")}</div>` : ""}
      <details class="mapmore" data-mapping-more data-auto="${missing.length ? 1 : 0}"${(this._mappingOpen ?? missing.length > 0) ? " open" : ""}><summary>${esc(I18N.t("Change a sensor", []))}</summary><div class="add"><label class="field">${esc(I18N.t("Value to change", []))}${this._sel("_mkey", this._form.mkey, [["", I18N.t("— choose —", [])], ...offered.map((k) => [k, missing.includes(k) ? I18N.t("{0} (not found)", [this._entityRoleName(k,c)]) : this._entityRoleName(k,c)])])}<small data-mapping-now>${esc(this._mappingNow(this._form.mkey))}</small></label>
        <label class="field" data-mapping-step ${this._form.mkey ? "" : "hidden"}>${esc(I18N.t("Read it from this entity instead", []))}<input type="text" data-entity-pick="mapping" ${ENTITY_FIELD_ATTRS} placeholder="${esc(I18N.t("Type to search", []))}" value="${esc(this._form.ment)}"></label>
        <button class="btn sm" data-addent data-mapping-step ${this._form.mkey ? "" : "hidden"} ${this._mappingState().off ? "disabled" : ""}>${ico("plus")} ${esc(I18N.t("Use this entity", []))}</button><small data-mapping-msg role="status">${esc(this._mappingState().text)}</small></div></details>
      <div class="note" id="note">${esc(this._note)}</div>`;
  }
  /* Refuelling needs its one source entity. Say so when the chosen source cannot work, instead of showing a detector
     as on while the backend has it off. The saved choice and the tank capacity are never changed here. */
  _refuelSourceNote(c) {
    if (!this._hass?.states) return "";
    const id = resolveId(this._hass, c, "sensor.fuel_volume"), state = this._hass.states[id];
    const known = state && !["unavailable", "unknown", "none", "None", ""].includes(String(state.state));
    if (known) return "";
    return `<p class="hint" data-refuel-source-missing>${esc(T("Refuelling detection is off: the fuel volume sensor {0} was not found or is unavailable. Fix the entity, or choose Fuel level.", `<code>${esc(id)}</code>`))}</p>`;
  }
  _tabTank(c) {
    return hasFuel(this._hass, c) ? `<h4>Tank</h4>
      ${this._orow(this._carUnits().t("Full-tank fuel range (km)"), this._num("fuel_max", c.fuel_max, "1"), this._carUnits().t("0 = automatic (940 km for the hybrid). Enter a positive value to override."))}
` : "";
  }
  _accentBlocks(c) {
    const cur = (ACCENTS.find((a) => a[0] === c.accent_color) || ACCENTS[0])[0], dark = this._hass?.themes?.darkMode !== false;
    return `<div class="swd" role="radiogroup" aria-label="${esc(T("Theme colour"))}">${ACCENTS.map(([k, n, d, l]) => `<button type="button" role="radio" aria-checked="${k === cur}" data-sset="accent_color|${k}" class="${k === cur ? "on" : ""}" style="background:rgb(${dark ? d : l})" title="${esc(T(n))}" aria-label="${esc(T(n))}"></button>`).join("")}</div>`;
  }
  _tabLook(c) {
    return `<h4>Theme colour</h4>
      <p class="hint">The main colour for icons, bars, buttons and charging effects. Status colours stay the same.</p>
      ${this._accentBlocks(c)}
      <h4>Car image (hero)</h4>

      ${this._opt("Style", this._seg("hero_style", c.hero_style === "carview" ? "carview" : "photo", [["photo", "Photos (black)"], ["carview", "Car View (colours)"]]), "Photos: dark photos with charging effects. Car View: a 3/4 render in your colour with live doors and a see-through charging view.")}
      <h4>Image size and space</h4>
      <div class="grid2"><label class="field">Image zoom${this._num("image_scale", c.image_scale, "0.05")}</label>
        <label class="field">Aspect ratio (e.g. 16 / 9)<input type="text" data-set="image_aspect" data-text value="${esc(c.image_aspect || "")}" placeholder="auto"></label></div>
      ${this._opt("Space around the car", this._sel("hero_space", HERO_SPACE[c.hero_space] ? c.hero_space : "standard", [["compact", "Compact (classic)"], ["standard", "Standard"], ["airy", "Roomy"]]), "Extra space above and below the car for the info and status. Applies to photos and Car View.")}
      <h4>Car View</h4>
      ${this._opt("View (Car View)", this._seg("hero_view", c.hero_view === "top" ? "top" : "iso", [["iso", "3/4"], ["top", "Top"]]), "The view the card opens with. The top-right button switches it on that device only. While charging, the 3/4 view shows the cable.")}
      ${this._opt("Background (Car View)", this._sel("hero_sky", ["auto", "neon", "neon-day", "neon-afternoon", "neon-night", "morning", "afternoon", "evening", "night"].includes(c.hero_sky) ? c.hero_sky : "off", [["off", "Black"], ["auto", "Automatic (time of day)"], ["neon", "Neon city (automatic)"], ["neon-day", "Neon city · Day"], ["neon-afternoon", "Neon city · Afternoon"], ["neon-night", "Neon city · Night"], ["morning", "Morning"], ["afternoon", "Afternoon"], ["evening", "Evening"], ["night", "Night"]]), "Black: plain dark background. Automatic: sun and hills by day, moon and stars by night (from sun.sun or the device clock). Neon city: a coastal city photo with a neon glow under the car; automatic follows the sun, or pin Day, Afternoon or Night.")}
      ${this._opt("Costume (Car View)", this._sel("car_costume", costumeChoice(c.car_costume), [["auto", "Automatic (by the calendar)"], ["none", "No costume"], ...COSTUMES]), "A holiday or seasonal look for the car. It shows from the side and from above, not while charging. It stays on while a door, a window, the hood or the trunk is open, and the Ghost's sheet lifts off it.")}
      ${this._costumeCalendar(c)}
      ${this._opt("Car side (3/4 view)", this._seg("car_side", ["driver", "passenger"].includes(c.car_side) ? c.car_side : "auto", [["auto", "Auto"], ["driver", "Driver"], ["passenger", "Passenger"]]), "Which side of the car the 3/4 view shows. Auto: the passenger side while only passenger-side doors or windows are open. Driver / Passenger: always that side; the doors, windows and signals follow it.")}
      <h4>Margins</h4>
      <div class="cvrow">
      ${this._opt("Card margins", this._seg("card_padding", spacingChoice(c.card_padding), [["normal", "Normal"], ["half", "Half"], ["none", "None"]]), "“None”: the image goes edge to edge.")}
      ${this._opt("Popup margins", this._seg("popup_padding", spacingChoice(c.popup_padding), [["normal", "Normal"], ["half", "Half"], ["none", "None"]]))}
      </div>
      <h4>Messages</h4>
      <div class="mrow">
      ${this._opt("Message under the status", this._seg("status_sub", c.status_sub === "off" || c.status_sub === "ticker" ? c.status_sub : "roll", [["off", "None"], ["roll", "Rolling"], ["ticker", "With dots"]]), "Under “Locked / Unlocked”: a rolling line or 3 facts (time, parked, range) with dots.")}
      ${this._opt("Message position (capsule over the image)", this._seg("toast_position", c.toast_position || "bottom", [["bottom", "Down"], ["top", "Up"]]))}
      ${this._opt("Message duration", this._seg("toast_duration", String(c.toast_duration || 5), [["3", "3 s"], ["5", "5 s"], ["8", "8 s"], ["12", "12 s"]]))}
      <div class="mtile">${this._tiles([["data-tgl", "toasts", "On-screen messages", c.toasts !== false]])}</div></div>${this._tabColours(c)}`;
  }
  _probe() {
    const c = this._cfg, sr = this.shadowRoot, hb = heroBases(c);
    const test = (urls, cb) => { const im = new Image(); let i = 0; im.onload = () => cb(urls[i]); im.onerror = () => { i++; i < urls.length ? (im.src = urls[i]) : cb(null); }; im.src = urls[0]; };
    Object.keys(ALL_FILES).forEach((k) => {
      const f = c.images[k] || ALL_FILES[k];
      const urls = /^(https?:)?\/\//.test(f) || f.startsWith("/") ? [f] : hb.map((b) => c.image_path ? b + f : assetUrl(b + f));
      test(urls, (u) => {
        const th = sr.querySelector(`[data-probe-hero="${k}"]`), st = sr.querySelector(`[data-st-hero="${k}"]`);
        if (th && u) th.style.backgroundImage = `url("${String(u).replace(/["\\\n\r()]/g, encodeURIComponent)}")`;
        if (st) { st.textContent = u ? "✓" : "✗"; st.className = `st ${u ? "ok" : "no"}`; }
      });
    });
  }
  /* drawing helpers */
  _seg(name, val, opts) { return `<div class="seg wide">${opts.map(([v, l]) => `<button data-sset="${name}|${v}" class="${String(v) === String(val) ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`; }
  /* The one "?" of the settings. The head (.hh) holds what the help belongs to and the "?", the text opens under it and
   * is never part of the control. Every place and size is in styles/settings.css, the same for each kind of head. */
  _headHelp(head, text, plain) { return `<div class="hh">${head}${text ? `<details class="oi"><summary aria-label="${esc(T("More information"))}"><i class="qm" aria-hidden="true">?</i></summary></details>` : ""}</div>${text ? `<p class="ht"${plain ? "" : " data-ha-name"}>${text}</p>` : ""}`; }
  _help(head, text, body = "") { return `<div class="hw">${this._headHelp(head, esc(text))}${body}</div>`; }
  _orow(label, ctrl, sub) { return `<div class="orow hw">${this._headHelp(`<span>${label}</span>${ctrl}`, sub, true)}</div>`; }
  _opt(label, ctrl, sub) { return `<div class="opt"><div class="ol">${label}${sub ? `<small>${sub}</small>` : ""}</div>${ctrl}</div>`; }
  _tg(key, on, label, sub) { return `<button class="row tg ${on ? "on" : ""}" data-tgl="${key}"><span>${label}${sub ? `<small>${sub}</small>` : ""}</span><i class="sw ${on ? "on" : ""}"></i></button>`; }
  /* What Automatic wears today and every period with its real dates, from the calendar in companion-costumes.js */
  _costumeCalendar(c) {
    if (costumeChoice(c.car_costume) !== "auto") return "";
    const hass = this._hass, day = haDayIso(Date.now(), hass), country = costumeCountry(hass), list = costumeCalendar(day, country), name = (id) => T(COSTUMES.find((x) => x[0] === id)[1]);
    const date = (iso, year) => esc(haDateLabel(iso, hass, { year })), now = list.find((p) => p.from <= day), next = list.find((p) => p.from > day);
    let place = country; try { place = new Intl.DisplayNames([hass?.locale?.language || "en"], { type: "region" }).of(country) || country; } catch (_) {}
    return `<details class="custom-action-details cosc" data-action-editor="car_costume"${this._customActionsOpen?.has("car_costume") ? " open" : ""}><summary><span>${now ? T("Now: {0}, until {1}", `<b>${esc(name(now.id))}</b>`, date(now.to)) : T("Now: no costume. Next: {0}, from {1}", `<b>${esc(name(next.id))}</b>`, date(next.from))}</span></summary>
      <dl>${list.map((p) => `<div${p === now ? ' class="on"' : ""}><dt>${esc(name(p.id))}</dt><dd>${date(p.from)} – ${date(p.to, true)}</dd></div>`).join("")}</dl>
      <small>${country ? T("Dates for {0}, the country set in Home Assistant.", esc(place)) : T("Home Assistant has no country set, so the dates follow Western Easter.")} ${costumeOrthodox(country) ? T("Easter is the Orthodox one and is worked out every year.") : T("Easter is the Western one and is worked out every year.")} ${T("On all other days the car wears no costume. Tron is worn only when you choose it.")}</small></details>`;
  }
  _tabGeneral(c) {
    return `<h4>Card</h4>
      <label class="field">Card name<input type="text" data-set="name" data-text placeholder="Deepal S05" value="${esc(c.name)}"></label>
`;
  }
  _tabCharge(c) {
    const fu = hasFuel(this._hass, c);
    return `<h4>Charging details</h4>
      ${this._opt("Style", this._pick("charge_style", ({ line: "above", text: "above", big: "above", ring: "above", progress: "above", tag: "beside", panel: "split" })[c.charge_style] || c.charge_style || "split", this._chgPreviews()), "Current, time remaining and charging type as text on the image.")}
      <h4>Charging effect</h4>
      <div class="field">Charging effect on the car${this._fxCards(c.charge_fx || "flow_port")}</div>
      <h4>Energy tile</h4>
      ${this._opt("Energy tile", this._pick("energy_ui", ["gauge", "liquid", "rings"].includes(c.energy_ui) ? c.energy_ui : "ring", this._tilePreviews()), "Ring: the classic rings in the tile corner. Half gauge: battery percentage with both ranges. Liquid: a glass reservoir with moving liquid that follows the charge. Two rings: one whole ring for the battery and one for petrol, each with its range.")}
      <div class="wtiles">
        ${this._tileWide("data-tgl", "plan_button", "Charge plan button on the Energy tile", "A clock button that opens the charge plan. The dot pulses while a plan is on. Shown only if the car has charge schedule entities.", c.plan_button !== false, ico("plan"))}
        ${this._tileWide("data-tgl", "energy_sheet", "“Energy” sheet on the tile", "Tap the Energy tile for battery, charging and driving history; long press opens the sensor. Off: a tap always opens the sensor.", c.energy_sheet !== false, ico("battery"))}
        ${this._tileWide("data-tgl", "chg_roll", "Switch between “Charging now” and time left", "While charging, the Energy tile rolls up to show the time left every few seconds.", c.chg_roll !== false, ico("refresh"))}
        ${this._tileWide("data-tgl", "charge_cost_selector", "Cost selector while charging (curve off)", "When the curve is hidden, a small location picker appears while charging. Tap the cost in the charging block to change it later.", c.charge_cost_selector !== false, ico("pin"))}
      </div>
      <h4>Charging reminder</h4>
      ${this._orow("Ask for a profile after charging at least (%)", this._stp("charge_prompt_min_gain", c.charge_prompt_min_gain, 1, "%", "Ask for a profile after charging at least (%)"), "After a charge of at least this many percent, you are asked which charging profile to use. Default 3; 0 = every charge.")}
      ${this._orow("Recent charges checked for the reminder", this._stp("charge_prompt_recent", c.charge_prompt_recent, 1, "", "Recent charges checked for the reminder"), "How many recent charges the reminder checks, so missed ones are still offered. 1–20, default 10.")}
      <h4>Charge detection</h4>
      ${this._orow("Ignore one-off battery jumps above (%)", this._stp("charge_spike_jump", c.charge_spike_jump, 1, "%", "Ignore one-off battery jumps above (%)"), "A single reading this many percent above the rest is ignored until the next one confirms it. 5–50, default 20.")}
      ${hasFuel(this._hass, c) ? `<h4>Refuelling</h4>
      <div class="wtiles">${this._tileWide("data-tgl", "refuel_detection", "Refuelling detection", "Spots petrol fill-ups and asks for the litres and cost on the card. Turning it off keeps saved refuellings.", c.refuel_detection !== false, ico("fuel"))}</div>
      ${this._opt("Measure refuelling with", `<div class="wtiles two">${this._tileWide("data-sset", "refuel_source|volume", "Fuel volume (default)", "Litres straight from the fuel volume sensor.", c.refuel_source !== "level", ico("fuel"))}${this._tileWide("data-sset", "refuel_source|level", "Fuel level", "Litres calculated from the fuel level (%) and tank size.", c.refuel_source === "level", ico("fuel"))}</div>`, "No fuel volume sensor? Choose Fuel level. Saved refuellings stay when you switch.")}
      ${c.refuel_source === "volume" ? this._refuelSourceNote(c) : ""}
      ${c.refuel_source === "level" ? this._orow("Fuel tank capacity (L)", this._stp("fuel_tank_l", c.fuel_tank_l, 1, "L", "Fuel tank capacity (L)"), "Used only with Fuel level. 20–120 L, default 51.") : ""}` : ""}
      <h4>Charging curve</h4>
      ${this._orow("A pause longer than this starts a new charge (min)", this._stp("charge_curve_gap", c.charge_curve_gap, 1, "min", "A pause longer than this starts a new charge (min)"), "In the live curve, a pause shorter than this keeps one charge; a longer pause starts a new one. 1–120, default 15.")}
      ${this._orow("Refresh the charging curve every (min)", this._stp("charge_curve_refresh", c.charge_curve_refresh, 1, "min", "Refresh the charging curve every (min)"), "While charging, the curve moves to the current time this often, even without new car data. 1–60, default 5.")}
      <div class="wtiles">${this._tileWide("data-tgl", "charge_curve_missing", "Highlight missing data", "Shows gaps between readings as a lighter line with a tooltip. Off: one plain line.", c.charge_curve_missing !== false, ico("pulse"))}</div>`;
  }
  _tabColours(c) {
    const hc = (k) => hexc(c[k], DEFAULTS[k]), fu = hasFuel(this._hass, c), err = (g) => `<p class="lverr" id="lverr-${g}" data-limit-error="${g}" data-ha-name role="alert" hidden></p>`;
    /* `data-now` and `data-prev` parts are filled by _paintColours(), which reads the fields themselves: a change shows at once, before it is saved */
    const sw = (k, l, sub = "") => `<label class="sw-c"><input type="color" data-set="${k}" data-text value="${esc(hc(k))}"><span>${l}</span>${sub}</label>`;
    const num = (g, k, l, step, unit) => `<span class="lvn">${this._num(k, c[k], step, ` data-limit="${g}" inputmode="decimal" aria-label="${esc(l)}" aria-describedby="lverr-${g}"`)}${unit ? `<b aria-hidden="true">${unit}</b>` : ""}</span>`;
    const prev = (g, icon, title) => `<div class="lvp" data-prev="${g}"><div class="lvt">${ico(icon)}<span>${title}</span><small data-ha-name></small></div><div class="lvbar" role="img"></div><div class="lvax" data-ha-name aria-hidden="true"></div></div>`;
    const air = (k, l, t) => `<div class="lvrow one">${sw(k, l, `<small data-now="${k}" data-ha-name></small>`)}${t ? num("air", t, `${T("Upper limit")}: ${T(l)} (°C)`, "0.5", "°C") : `<i class="lva">Automatic</i>`}</div>`;
    const lvl = (k, l, i) => `<div class="lvrow${fu ? "" : " one"}">${sw(k, l)}${[["bat", "Battery (%)"], ...(fu ? [["fuel", "Fuel (%)"]] : [])].map(([g, name]) => i == null ? `<i class="lva" data-now="${g}" data-ha-name></i>` : num(g, COLOUR_LIMITS[g][i], `${T(name)}: ${T(l)}`, "1")).join("")}</div>`;
    const note = ([k, l, icon]) => `<div class="opt nrow"><i class="ni">${ico(icon)}</i><div class="nx"><div class="ol">${l}</div><small data-now="${k}" data-ha-name></small></div><div class="nlv" role="group" aria-label="${esc(l)}">${COLOUR_LEVELS.map(([v, name]) => `<button type="button" data-sset="${k}|${v}" title="${name}" aria-label="${name}"><i class="ndot">${ico("check")}</i></button>`).join("")}</div></div>`;
    return `<h4>Airflow colours</h4>
      <p class="hint">The airflow on the Climate tab is coloured by the target temperature. Set the limits and colours.</p>
      <div class="lvg" data-colours><div class="lvhead one"><span>Temperature range</span><span>Upper limit</span></div>
      ${air("air_c1", "Cool", "air_t1")}${air("air_c2", "Mild", "air_t2")}${air("air_c3", "Warm")}</div>
      ${err("air")}
      ${prev("air", "thermo", "Temperature preview")}
      <h4>Level colours</h4>
      <p class="hint">${fu ? "The battery and fuel bars change colour with the level. Set the thresholds and colours." : "The battery bar changes colour with the level. Set the thresholds and colours."}</p>
      <div class="lvg"><div class="lvhead${fu ? "" : " one"}"><span data-ha-name>${esc(T("Upper limit"))} (%)</span><span>${ico("battery")}<em>Battery</em></span>${fu ? `<span>${ico("fuel")}<em>Fuel</em></span>` : ""}</div>
      ${COLOUR_LEVELS.map(([v, name], i) => lvl("lvl_" + v, name, i < 3 ? i : null)).join("")}</div>
      ${err("bat")}${fu ? err("fuel") : ""}
      ${prev("bat", "battery", "Battery")}${fu ? prev("fuel", "fuel", "Fuel") : ""}
      <h4>Notification colours</h4>
      <p class="hint">Choose which of the colours above each live notification on your phone uses.</p>
      <div class="lvg">${COLOUR_NOTES.map(note).join("")}</div>`;
  }
  /* The limits of one group as typed (an empty field is its default) and as saved. `error` says why the typed ones cannot be saved. */
  _limits(group) {
    const c = this._cfg, sr = this.shadowRoot, range = NUM_RANGE[COLOUR_LIMITS[group][0]], bad = new Set(); let error = "";
    const saved = COLOUR_LIMITS[group].map((k) => Number(c[k] ?? DEFAULTS[k]) || (group === "air" ? DEFAULTS[k] : 0)); /* read as the card reads them (climateAirTone, level bars) */
    const typed = COLOUR_LIMITS[group].map((k) => {
      const el = sr.querySelector(`input[data-set="${k}"]`); if (!el) return Number(c[k] ?? DEFAULTS[k]);
      if (el.validity?.badInput) { error ||= T("Enter a number"); bad.add(k); return NaN; }
      const v = el.value.trim() === "" ? Number(DEFAULTS[k]) : Number(el.value);
      if (range && !(v >= range[0] && v <= range[1])) { error ||= T("Enter a value from {0} to {1}", this._fmt(range[0]), this._fmt(range[1])); bad.add(k); }
      return v;
    });
    if (!error) typed.forEach((v, i) => { if (i && v < typed[i - 1]) { error = T("Each limit must be at least as high as the one above it"); bad.add(COLOUR_LIMITS[group][i - 1]).add(COLOUR_LIMITS[group][i]); } });
    return { keys: COLOUR_LIMITS[group], saved, typed, error, bad };
  }
  _fmt(v) { return haNumber(this._hass, v, 1); }
  /* A limit was entered: the group is saved together, and only while its limits are in order. Otherwise nothing is sent and the reason is shown. */
  _commitLimit(el) {
    const group = el.dataset.limit, { keys, typed, error } = this._limits(group), c = this._cfg, patch = {};
    (this._limitErr ||= {})[group] = !!error;
    if (error) return this._paintColours();
    keys.forEach((k, i) => { if (k === el.dataset.set || typed[i] !== Number(c[k] ?? DEFAULTS[k])) patch[k] = typed[i]; const f = this.shadowRoot.querySelector(`input[data-set="${k}"]`); if (f) delete f.dataset.dirty; });
    this._paintColours(); this._emit(patch);
  }
  /* The temperatures the car's climate accepts, in °C like the limits */
  _airRange() {
    const h = this._hass, a = h?.states?.[resolveId(h, this._cfg, "climate.cabin_climate")]?.attributes || {}, u = h?.config?.unit_system?.temperature, conv = (v) => v == null ? undefined : climateCelsius(Number(v), u);
    const r = climateRange({ min: conv(a.min_temp), max: conv(a.max_temp) }); return r[1] > r[0] ? r : climateRange();
  }
  /* A change of colours only: the fields and the previews follow in place, so the field in use keeps its focus and an open section stays as it is. */
  _coloursOnly(old, now) {
    if (!old || !now || this.tab !== "advanced" || this._tabLoading || !this.shadowRoot.querySelector("[data-colours]")) return false;
    for (const k of new Set([...Object.keys(old), ...Object.keys(now)])) if (!COLOUR_KEYS.has(k) && JSON.stringify(old[k]) !== JSON.stringify(now[k])) return false;
    return true;
  }
  _syncColours() {
    const c = this._cfg;
    this.shadowRoot.querySelectorAll("input[data-set]").forEach((el) => {
      const k = el.dataset.set; if (!COLOUR_KEYS.has(k)) return;
      if (el.type === "color") { const v = hexc(c[k], DEFAULTS[k]); if (el.value !== v) el.value = v; return; }
      const v = Number(c[k] ?? DEFAULTS[k]); if (el.dataset.dirty === undefined && (el.value === "" ? Number(DEFAULTS[k]) : Number(el.value)) !== v) el.value = v === DEFAULTS[k] ? "" : String(v);
    });
    this._paintColours();
  }
  _paintColours() {
    const sr = this.shadowRoot, c = this._cfg; if (!c || !sr.querySelector("[data-colours]")) return;
    const hex = (k) => sr.querySelector(`input[data-set="${k}"]`)?.value || hexc(c[k], DEFAULTS[k]), put = (k, text) => { const el = sr.querySelector(`[data-now="${k}"]`); if (el && el.textContent !== text) el.textContent = text; };
    const [lo, hi] = this._airRange(), deg = (v) => `${this._fmt(v)} °C`, pct = (v) => `${this._fmt(v)}%`;
    for (const group of Object.keys(COLOUR_LIMITS)) {
      const box = sr.querySelector(`[data-prev="${group}"]`); if (!box) continue;
      const air = group === "air", { keys, saved, typed, error, bad } = this._limits(group), show = !!error && (!!this._limitErr?.[group] || !keys.some((k) => sr.querySelector(`input[data-set="${k}"]`)?.dataset.dirty !== undefined));
      const msg = sr.querySelector(`[data-limit-error="${group}"]`), text = show ? `${this._limitErr?.[group] ? `${T("Not saved")}. ` : ""}${error}.` : "";
      if (msg.textContent !== text) msg.textContent = text; msg.hidden = !show;
      keys.forEach((k) => { const el = sr.querySelector(`input[data-set="${k}"]`); if (!el) return; if (show && bad.has(k)) el.setAttribute("aria-invalid", "true"); else el.removeAttribute("aria-invalid"); });
      /* limits that cannot be saved never shape the preview: it keeps showing what the card uses */
      const lim = error ? saved : typed.map((v, i) => v || (air ? DEFAULTS[keys[i]] : 0)), fmt = air ? deg : pct, min = air ? lo : 0, max = air ? hi : 100;
      const names = air ? ["Cool", "Mild", "Warm"] : COLOUR_LEVELS.map((x) => x[1]), cols = air ? ["air_c1", "air_c2", "air_c3"] : COLOUR_LEVELS.map((x) => "lvl_" + x[0]);
      const last = lim.length, range = (i) => !i ? T("Below {0}", fmt(lim[0])) : i < last ? T("{0} to {1}", fmt(lim[i - 1]), fmt(lim[i])) : air ? T("Above {0}", fmt(lim[last - 1])) : `≥ ${fmt(lim[last - 1])}`;
      if (air) cols.forEach((k, i) => put(k, range(i))); else put(group, range(last));
      const at = (v) => Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100)), edge = [0]; lim.forEach((v) => edge.push(Math.max(edge[edge.length - 1], at(v)))); edge.push(100);
      const marks = [...new Set(lim)].filter((v) => v > min && v < max), bar = box.querySelector(".lvbar");
      bar.innerHTML = cols.map((k, i) => `<i style="width:${(edge[i + 1] - edge[i]).toFixed(2)}%;background:${esc(hex(k))}"></i>`).join("");
      bar.setAttribute("aria-label", names.map((n, i) => `${T(n)}: ${range(i)}`).join(", "));
      box.querySelector(".lvt small").textContent = `${this._fmt(min)}–${fmt(max)}`;
      box.querySelector(".lvax").innerHTML = marks.map((v) => `<i style="left:${at(v).toFixed(2)}%"></i>`).join("") + [min, ...marks, max].map((v) => `<span data-at="${at(v).toFixed(2)}">${esc(this._fmt(v))}${air ? "°" : "%"}</span>`).join("");
    }
    for (const [key] of COLOUR_NOTES) {
      const now = COLOUR_LEVELS.some(([v]) => v === c[key]) ? c[key] : DEFAULTS[key];
      sr.querySelectorAll(`[data-sset^="${key}|"]`).forEach((b) => {
        const v = b.dataset.sset.split("|")[1], on = v === now, dot = b.querySelector(".ndot"), rgb = UI.hex2rgb(hex("lvl_" + v), "0,0,0").split(",").map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
        b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); dot.style.background = hex("lvl_" + v);
        dot.style.color = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] > 0.179 ? "#000" : "#fff"; /* the check mark takes the ink with the higher contrast on the chosen colour */
      });
      put(key, T(COLOUR_LEVELS.find(([v]) => v === now)[1]));
    }
    this._fitAxis();
  }
  /* The values under a preview sit at their own place and move apart only where they would touch. */
  _fitAxis() {
    this.shadowRoot.querySelectorAll(".lvax").forEach((ax) => {
      const w = ax.clientWidth, el = [...ax.querySelectorAll("span")]; if (!w || !el.length) return;
      const size = el.map((x) => x.offsetWidth), gap = 5, x = el.map((e, i) => Math.min(w - size[i], Math.max(0, (Number(e.dataset.at) / 100) * w - size[i] / 2)));
      for (let i = 1; i < x.length; i++) x[i] = Math.max(x[i], x[i - 1] + size[i - 1] + gap);
      for (let i = x.length - 1; i >= 0; i--) x[i] = Math.min(x[i], (i === x.length - 1 ? w : x[i + 1] - gap) - size[i]);
      el.forEach((e, i) => { e.style.left = `${Math.max(0, x[i]).toFixed(1)}px`; });
    });
  }
  /* A number typed outside its limits, or two tyre limits in the wrong order, is not saved: the reason stands under the field. */
  _checkNumber(el) {
    const sr = this.shadowRoot, tire = el.dataset.conv !== undefined, els = tire ? [...sr.querySelectorAll("input[data-conv]")] : [el], bad = new Set();
    let error = "";
    for (const x of els) {
      const typed = x.value.trim() !== "", v = Number(x.value);
      if (x.validity?.badInput) error ||= T("Enter a number");
      else if (typed && ((x.min !== "" && v < Number(x.min)) || (x.max !== "" && v > Number(x.max)))) error ||= T("Enter a value from {0} to {1}", haNumber(this._hass, Number(x.min), 2), haNumber(this._hass, Number(x.max), 2));
      else continue;
      bad.add(x);
    }
    if (!error && tire && this._typedTire(els[0]) >= this._typedTire(els[1])) { error = T("The minimum must be lower than the maximum"); els.forEach((x) => bad.add(x)); }
    const box = el.closest(".grid2") || el.closest(".orow,.field"), id = "numerr-" + (tire ? "tire" : el.dataset.set);
    let msg = sr.getElementById(id);
    if (error && !msg) { msg = document.createElement("p"); msg.id = id; msg.className = "lverr"; msg.setAttribute("role", "alert"); msg.setAttribute("data-ha-name", ""); box.after(msg); }
    if (msg) { if (error) msg.textContent = `${T("Not saved")}. ${error}.`; else msg.remove(); }
    for (const x of els) { if (bad.has(x)) { x.setAttribute("aria-invalid", "true"); x.setAttribute("aria-describedby", id); } else { x.removeAttribute("aria-invalid"); x.removeAttribute("aria-describedby"); } }
    return !error;
  }
  _typedTire(el) { return el.value.trim() === "" ? Number(el.dataset.default) : Number(el.value); }
  /* Both limits are read together, so the one that waited for the other is saved with it. A field that was not touched keeps its stored value. */
  _tirePatch(el) {
    const c = this._cfg, u = c.tire_unit, patch = {};
    for (const x of this.shadowRoot.querySelectorAll("input[data-conv]")) {
      if (x !== el && x.value === x.defaultValue) continue;
      const v = x.value.trim() === "" ? DEFAULTS[x.dataset.set] : Number(x.value);
      patch[x.dataset.set] = x.value.trim() === "" ? v : Number((u === "kPa" ? v / 100 : u === "psi" ? v / 14.5038 : v).toFixed(3));
    }
    return patch;
  }
  _tabTires(c) {
    const u = ["kPa", "psi"].includes(c.tire_unit) ? c.tire_unit : "bar", k = u === "kPa" ? 100 : u === "psi" ? 14.5038 : 1, dp = u === "kPa" ? 0 : u === "psi" ? 1 : 2, shown = (b) => Number((Number(b) * k).toFixed(dp)), range = ` min="${shown(TIRE_RANGE[0])}" max="${shown(TIRE_RANGE[1])}"`;
    const chk = c.tire_check || "vehicle";
    return `<h4>Tyres</h4>
      ${this._opt("Unit", this._seg("tire_unit", u, [["bar", "bar"], ["kPa", "kPa"], ["psi", "psi"]]))}
      ${this._opt("Pressure check", this._seg("tire_check", chk, [["vehicle", "From the vehicle"], ["limits", "My own limits"], ["both", "Both"]]), "“From the vehicle”: the status comes from the tyre alerts the car itself sends.")}
      ${chk === "vehicle" ? "" : `<div class="grid2"><label class="field">${T("Minimum")} (${u})<input type="number" step="${dp ? 1 / 10 ** dp : 1}" data-set="tire_min" data-num data-conv${range} data-default="${shown(DEFAULTS.tire_min)}" placeholder="${shown(DEFAULTS.tire_min)}" value="${c.tire_min===DEFAULTS.tire_min?"":shown(c.tire_min)}"></label><label class="field">${T("Maximum")} (${u})<input type="number" step="${dp ? 1 / 10 ** dp : 1}" data-set="tire_max" data-num data-conv${range} data-default="${shown(DEFAULTS.tire_max)}" placeholder="${shown(DEFAULTS.tire_max)}" value="${c.tire_max===DEFAULTS.tire_max?"":shown(c.tire_max)}"></label></div>
      <p class="hint">Outside the limits the pressure is shown as “low” or “high”.</p>`}`;
  }
  _exportObj() {
    const c = this._cfg, o = { type: this.yamlBase?.type || `custom:${TAG}` };
    for (const k of SETTING_KEYS) {
      
      if (JSON.stringify(c[k]) !== JSON.stringify(DEFAULTS[k])) o[k] = c[k];
    }
    return o;
  }

  _secSplit(html) { /* a tab's markup as {head, secs:[{plain, title, html}]}, one entry per <h4> section */
    const parts = html.split("<h4>"), norm = new Map(Object.keys(SEC_MAP).flatMap((k) => [[k, k], [T(k), k]]));
    return { head: parts[0], secs: parts.slice(1).map((x) => { const cut = x.indexOf("</h4>"), title = x.slice(0, cut), plain = title.replace(/<[^>]*>/g, "").trim(); return { title, key: norm.get(plain) || plain, html: x.slice(cut + 5) }; }) };
  }
  /* a section joined to another one keeps its own name as a sub-heading, unless its first words already say it */
  _joined(x) { return (x.html.replace(/<[^>]*>/g, "").trim().startsWith(x.title.trim()) ? "" : `<h5 data-joined>${x.title}</h5>`) + x.html; }
  _arrange(tab, html) { /* one tab: sections that belong to Advanced are removed, sections with the same `merge` title are joined */
    const { head, secs } = this._secSplit(html), out = [], at = new Map();
    for (const x of secs) {
      const m = SEC_MAP[x.key] || {};
      if (m.adv) continue;
      if (m.merge) { if (at.has(m.merge)) { at.get(m.merge).html += this._joined(x); continue; } const e = { title: T(m.merge), html: x.html }; at.set(m.merge, e); out.push(e); continue; }
      out.push(x);
    }
    return head + out.map((x) => `<h4>${x.title}</h4>${x.html}`).join("");
  }
  _tabAdvanced(c) { /* the technical sections of every tab, grouped by category */
    const fns = [this._tabLayout, this._tabLook, this._tabControls, this._tabCharge, this._tabVehicle], all = [];
    for (const f of fns) all.push(...this._secSplit(f.call(this, c)).secs.filter((x) => SEC_MAP[x.key]?.adv));
    const order = Object.keys(SEC_MAP);
    all.sort((a, b) => ADV_CATS.indexOf(SEC_MAP[a.key].adv) - ADV_CATS.indexOf(SEC_MAP[b.key].adv) || order.indexOf(a.key) - order.indexOf(b.key));
    const out = [], at = new Map();
    for (const x of all) {
      const m = SEC_MAP[x.key];
      if (m.merge) { if (at.has(m.merge)) { at.get(m.merge).html += this._joined(x); continue; } const e = { cat: m.adv, title: T(m.merge), html: x.html }; at.set(m.merge, e); out.push(e); continue; }
      out.push({ cat: m.adv, title: x.title, html: x.html });
    }
    return out.map((x) => `<h4 data-cat="${esc(x.cat)}">${x.title}</h4>${x.html}`).join("");
  }

  /* The searchable list of this editor's own settings (Settings search in the Control Center). It is read from the editor's
     own markup, tab by tab and section by section, so a setting added to a tab is searchable without a second list, and
     the list always follows the vehicle type and the other conditions the editor itself applies. Texts are the English
     keys (the caller translates them). Each entry: tab, section, label, note and the setting keys the row writes. */
  catalog(c) {
    const saved = I18N.tdict, plain = (h) => String(h || "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim(), out = [], at = new Map();
    const text = (el, drop) => { if (!el) return ""; const k = el.cloneNode(true); k.querySelectorAll(drop || "small,i,input,select,textarea,svg,ha-icon,style").forEach((x) => x.remove()); return k.textContent.replace(/\s+/g, " ").trim(); };
    /* A setting stays findable while the feature that owns it is switched off: the editor hides the options of an
       off feature, so the list is read as configured, with every switch on and with every switch off, and merged. */
    const flip = (on) => { const v = { ...c }; for (const k of Object.keys(DEFAULTS)) if (typeof DEFAULTS[k] === "boolean") v[k] = on; return on ? { ...v, refuel_source: "level", tire_check: "both" } : v; }; /* a choice that adds options of its own (fuel level, own tyre limits) */
    const tabs = [["layout", "Layout"], ["look", "Appearance"], ["controls", "Controls"], ["charge", "Charging"], ["vehicle", "Vehicle"], ["advanced", "Advanced"]];
    /* the setting keys one piece of markup writes: switches, choices, numbers, steppers, and the lists that hold an order and a hidden set */
    const listKeys = (kind) => ({ sec: ["order", "hidden"], top: ["top_buttons", "top_buttons_hidden"], info: ["info_order"], info_custom: ["info_custom"] }[kind] || ["buttons", "buttons_hidden"]);
    const keysOf = (html) => {
      const out = new Set();
      for (const m of html.matchAll(/\sdata-(?:set|sset|tgl|stp)="([^"|]+)/g)) out.add(m[1]);
      for (const [attr, key] of [["hs", "hero_show"], ["conf", "confirm"], ["info", "info"], ["img", "images"], ["addent", "entities"]]) if (html.includes(` data-${attr}`)) out.add(key);
      for (const m of html.matchAll(/\sdata-(?:dk|vis|mv|add)="([^"|]+)/g)) listKeys(m[1]).forEach((k) => out.add(k));
      return [...out];
    };
    I18N.tdict = null;
    try {
      for (const cfg of [c, flip(true), flip(false)]) {
        const fns = { vehicle: () => this._tabVehicle(cfg), layout: () => this._tabLayout(cfg), look: () => this._tabLook(cfg), controls: () => this._tabControls(cfg), charge: () => this._tabCharge(cfg) };
        for (const [tab, tabName] of tabs) {
          const body = tab === "advanced" ? this._tabAdvanced(cfg) : this._arrange(tab, fns[tab]());
          const parts = body.split(/<h4(?: data-cat="[^"]*")?>/), cats = [...body.matchAll(/<h4(?: data-cat="([^"]*)")?>/g)].map((m) => m[1] || "");
          parts.slice(1).forEach((x, i) => {
            const cut = x.indexOf("</h4>"), section = plain(x.slice(0, cut)), rest = x.slice(cut + 5), group = cats[i] || "";
            const base = { tab, tabName, group, section };
            const put = (row) => { const id = `${tab}|${section}|${row.head ? "" : row.label}`, seen = at.get(id); if (seen) { for (const k of row.keys) if (!seen.keys.includes(k)) seen.keys.push(k); if (!seen.note && row.note) seen.note = row.note; return; } at.set(id, row); out.push(row); };
            const head = { ...base, label: section, note: "", keys: [], head: true };
            put(head);
            const tpl = document.createElement("template"); tpl.innerHTML = rest;
            const rows = [...tpl.content.querySelectorAll(".opt,.orow,.row.tg,button.tile,label.field,.lvrow,label.sw-c,.row[data-dk],.row.status-tile,h5[data-joined]")], taken = new Set();
            for (const el of rows) {
              if (rows.some((o) => o !== el && o.contains(el))) continue;
              let label, note = "";
              if (el.matches(".opt")) { label = text(el.querySelector(".ol")); note = text(el.querySelector(".ol small"), "i,svg,style"); }
              else if (el.matches(".orow")) { label = text(el.querySelector(".hh > span")); note = text(el.querySelector(".ht"), "svg,style"); }
              else if (el.matches("button.tile")) { label = text(el.querySelector("b") || el.querySelector("span")); note = text(el.querySelector("small"), "svg,style"); }
              else if (el.matches(".row.tg")) { label = text(el.querySelector("span")); note = text(el.querySelector("span small"), "i,svg,style"); }
              else if (el.matches(".lvrow,label.sw-c")) { label = text(el.querySelector(".sw-c span") || el.querySelector("span")); }
              else if (el.matches(".row[data-dk],.row.status-tile")) { label = text(el.querySelector(":scope > span")); }
              else if (el.matches("h5")) { label = text(el); note = el.nextElementSibling?.matches("p.hint") ? text(el.nextElementSibling, "i,svg,style") : ""; }
              else { label = text(el); }
              if (!note) note = text(el.closest(".hw")?.querySelector(".ht") || el.querySelector(".od"), "svg,style"); /* the text behind the "?" */
              if (!label || label.length > 120) continue;
              const keys = keysOf(el.outerHTML); keys.forEach((k) => taken.add(k));
              put({ ...base, label, note, keys, head: false });
            }
            /* a key the section writes that no row above names (a custom control): it stays reachable through the section */
            for (const k of keysOf(rest)) if (!taken.has(k) && !at.get(`${tab}|${section}|`).keys.includes(k)) at.get(`${tab}|${section}|`).keys.push(k);
          });
        }
      }
    } finally { I18N.tdict = saved; }
    return out;
  }
  /* Opens the tab and section of a setting found by the search, scrolls to it and marks it for a moment. */
  reveal(target) {
    this._revealEnd?.();
    const sr = this.shadowRoot, fold = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    if (target.tab && target.tab !== this.tab) this._setTab(target.tab);
    const ids = [`${target.tab}:${target.section}`, `${target.tab}:${T(target.section)}`];
    const grp = [...sr.querySelectorAll(".grp[data-sec]")].find((g) => ids.includes(g.dataset.sec));
    if (!grp) return false;
    if (grp.classList.contains("cl")) grp.querySelector(":scope > .gh")?.click();
    let row = null;
    if (!target.head) for (const k of target.keys || []) {
      const hit = sr.querySelector(`[data-set="${k}"],[data-sset^="${k}|"],[data-tgl="${k}"],[data-stp^="${k}|"]`);
      if (hit && grp.contains(hit)) { row = hit.closest(".opt,.orow,.field,.row.tg,button.tile,.lvrow,.sw-c") || hit; break; }
    }
    if (!row && !target.head) {
      const want = fold(T(target.label)), en = fold(target.label);
      row = [...grp.querySelectorAll(".opt,.orow,.field,.row.tg,button.tile,.lvrow,.sw-c,.row[data-dk],h5[data-joined]")].find((el) => { const v = fold(el.textContent); return v.startsWith(want) || v.startsWith(en); }) || null;
    }
    /* an option hidden because its feature is off: mark the switch that turns the feature on */
    if (!row && !target.head) row = grp.querySelector(".row.tg");
    const mark = row || grp;
    /* the first setting of a section: the whole section comes into view from its heading, not only that row */
    const top = !row || row === grp.querySelector(".opt,.orow,.field,.row.tg,button.tile,.lvrow,.sw-c");
    const calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    (top ? grp : mark).scrollIntoView({ block: top ? "start" : "center", behavior: calm ? "auto" : "smooth" });
    sr.querySelectorAll(".hl").forEach((x) => x.classList.remove("hl"));
    mark.classList.add("hl"); clearTimeout(this._hlTimer); this._hlTimer = setTimeout(() => mark.classList.remove("hl"), 2400);
    /* until the mark goes, a redraw returns here; the reader's own touch, wheel or key ends that at once */
    const own = new AbortController(), end = this._revealEnd = () => { own.abort(); clearTimeout(timer); this._revealed = this._revealEnd = null; }, timer = setTimeout(end, 2400);
    this._revealed = target;
    for (const kind of ["pointerdown", "touchstart", "wheel", "keydown"]) window.addEventListener(kind, end, { capture: true, passive: true, signal: own.signal });
    return true;
  }

  _render() {
    const c = this._cfg;
    if (!c) return;
    if(this._tabLoading){this._renderTabLoading();return;}
    const sys = this.mode === "system";
    if (!sys) this.tab = { general: "vehicle", sections: "layout", buttons: "layout", images: "look", tires: "vehicle", sensors: "vehicle", colours: "look" }[this.tab] || this.tab; /* old tab names */
    if (!sys && !["vehicle", "layout", "look", "controls", "charge", "general", "advanced"].includes(this.tab)) this.tab = "layout";
    const body = sys ? this._updateRateSection() + this._cardPageSection() : this.tab === "advanced" ? this._tabAdvanced(c) : this._arrange(this.tab, { vehicle: () => this._tabVehicle(c), layout: () => this._tabLayout(c), look: () => this._tabLook(c), controls: () => this._tabControls(c), charge: () => this._tabCharge(c), general: () => this._tabGeneral(c) }[this.tab]());
    /* Each section is a collapsible card: a header with the title, a count of its controls and a chevron. Every section starts closed; the choice is kept in this browser only (never in the card settings). "all" expands everything. */
    const secStore = lsRead(SEC_KEY) || {}, allOpen = sys || secStore === "all" || secStore.all === true, parts = body.split(/<h4(?: data-cat="[^"]*")?>/), cats = [...body.matchAll(/<h4(?: data-cat="([^"]*)")?>/g)].map((m) => m[1] || "");
    let lastCat = "";
    const grouped = parts[0] + parts.slice(1).map((x, i) => {
      const cut = x.indexOf("</h4>"), title = x.slice(0, cut), rest = x.slice(cut + 5), plain = title.replace(/<[^>]*>/g, "").trim(), id = `${sys ? "app" : this.tab}:${plain}`;
      const n = (rest.match(/\sdata-(?:set|tgl|conf|vis|hs|info|update-rate|addent|discover|card-page-sidebar|card-page-view|card-page-design)(?:="|\s|>)/g) || []).length + new Set((rest.match(/\sdata-sset="[^"|]+/g) || [])).size;
      const open = allOpen || (id in secStore ? secStore[id] === true : false);
      const catHead = cats[i] && cats[i] !== lastCat ? (lastCat = cats[i], T(cats[i]) === plain ? "" : `<div class="adv-cat">${esc(T(cats[i]))}</div>`) : "";
      const hd = SEC_HEAD[Object.keys(SEC_HEAD).find((k) => k === plain || T(k) === plain)] || [], sub = hd[2] && !hasFuel(this._hass, c) ? hd[2] : hd[1];
      return `${catHead}<section class="grp${open ? "" : " cl"}" data-sec="${esc(id)}"><button type="button" class="gh" aria-expanded="${open}"><i class="gi">${ico(hd[0])}</i><span class="gt"><h4>${title}</h4>${sub ? `<small>${sub}</small>` : ""}</span>${!sub && n > 1 ? `<span class="gn">${n}</span>` : ""}<i class="gv" aria-hidden="true"></i></button><div class="gb">${rest}</div></section>`;
    }).join("");
    const flips = UI.flipSnap(this.shadowRoot);
    this._keepScroll(() => {
      this.shadowRoot.innerHTML = `<style>${SETTINGS_CSS}</style><div class="wrap${this.readOnly ? " ro" : ""}">${this._tabs()}${this.readOnly ? `<p class="hint ro-note" role="note">${esc(T("Only an administrator can change the card settings. You can look at them here."))}</p>` : ""}<p class="hint scope-all">${esc(T(sys ? "These settings apply to the whole app: every car and every card profile." : "Changes here apply to this card profile, unless a section says otherwise."))}</p>${grouped}</div>`;
      const flip = UI.flipPrime(this.shadowRoot, flips);
      this._bind(); this._wireTabs(); if (!sys) this._paintScope();
      if (this.readOnly) this.shadowRoot.querySelectorAll(".gb input,.gb select,.gb textarea,.gb button").forEach((el) => { el.disabled = true; }); /* the section headers, tabs and the collapse choice stay personal and usable */
      this.shadowRoot.querySelectorAll(".grp > .gh").forEach((h) => h.addEventListener("click", () => { const g = h.parentElement, open = g.classList.toggle("cl") === false, st = lsRead(SEC_KEY), m = st && typeof st === "object" ? { ...st } : {}; delete m.all; this.shadowRoot.querySelectorAll(".grp[data-sec]").forEach((x) => { m[x.dataset.sec] = !x.classList.contains("cl"); }); h.setAttribute("aria-expanded", String(open)); lsWrite(SEC_KEY, m); this._fitTiles?.(); }));
      this._tro?.disconnect(); const wr = this.shadowRoot.querySelector(".wrap"); this._limitErr = null; this._paintColours(); this._fitTiles();
      if (wr && typeof ResizeObserver === "function") { let lw = wr.clientWidth; this._tro = new ResizeObserver(() => { if (wr.clientWidth !== lw) { lw = wr.clientWidth; this._fitTiles(); } }); this._tro.observe(wr); }
      UI.flipRun(flip);
    });
    if (!sys && this.tab === "advanced") this._probe();
    if (sys) {
      this.shadowRoot.querySelector("[data-card-page-sidebar]")?.addEventListener("click", () => this._setCardPageSidebar()); this._loadCardPageSwitch();
      this.shadowRoot.querySelectorAll("[data-update-rate]").forEach((b) => b.addEventListener("click", () => this._setUpdateRate(Number(b.dataset.updateRate)))); this._loadUpdateRate();
      this.shadowRoot.querySelector("[data-card-page-view]")?.addEventListener("change", (e) => { const [vehicle_id = "", view_id = ""] = e.target.value.split("|"); this._setCardPagePin({ vehicle_id, view_id }); });
      this.shadowRoot.querySelector("[data-card-page-design]")?.addEventListener("change", (e) => this._setCardPagePin({ design: e.target.value }));
    }
  }

  _navUpd() {
    const sr = this.shadowRoot, tb = sr.querySelector(".tabs"); if (!tb) return;
    const l = sr.querySelector(".tn.l"), r = sr.querySelector(".tn.r"), max = tb.scrollWidth - tb.clientWidth;
    if (l) l.hidden = tb.scrollLeft < 4; if (r) r.hidden = max <= 4 || tb.scrollLeft > max - 4;
  }
  _wireTabs() {
    const tb = this.shadowRoot.querySelector(".tabs"); if (!tb) return;
    tb.scrollLeft = this._tx || 0;
    const on = tb.querySelector(".on");
    if (on && (on.offsetLeft < tb.scrollLeft || on.offsetLeft + on.offsetWidth > tb.scrollLeft + tb.clientWidth)) tb.scrollLeft = on.offsetLeft - (tb.clientWidth - on.offsetWidth) / 2;
    this._tx = tb.scrollLeft; this._navUpd();
    tb.addEventListener("scroll", () => { this._tx = tb.scrollLeft; this._navUpd(); }, { passive: true });
    UI.drag(tb); // dragging with the mouse (on touch, scrolling works by itself)
    requestAnimationFrame(() => this._navUpd());
  }
  _bind() {
    const sr = this.shadowRoot;
    sr.querySelectorAll('select[data-set="_mkey"]').forEach((s) => s.addEventListener("change", () => {
      this._form.mkey = s.value; this._form.ment = "";
      const now = sr.querySelector("[data-mapping-now]"); if (now) now.textContent = this._mappingNow(s.value);
      const field = sr.querySelector('input[data-entity-pick="mapping"]'); if (field) field.value = "";
      sr.querySelectorAll("[data-mapping-step]").forEach((el) => (el.hidden = !s.value));
      this._paintMapping();
    }));
    if (this._bnd) return; this._bnd = true; // listeners are added once; they always read the current setting
    const c = new Proxy({}, { get: (_, k) => (this._cfg ? this._cfg[k] : undefined) });
    /* drag-and-drop reordering (sections / buttons): you grab the handle on the left; the arrows stay as an alternative */
    sr.addEventListener("pointerdown", (e) => {
      const g=e.target.closest?.('.grip');if(this.readOnly||!g||(e.pointerType==='mouse'&&e.button!==0))return;
      const row=g.closest('.row'),list=row?.parentElement;if(!list)return;
      startReorder(e,g,row,list,(from,to)=>{
        const rows=[...list.children],kind=row.dataset.dk,key=this._sortKey(kind),arr=[...c[key]];
        if(kind==="sec"){const ids=rows.map(r=>r.dataset.id),[moved]=ids.splice(from,1);ids.splice(to,0,moved);return this._emit({order:keepStatus(ids)});}
        const indices=kind==='info'?rows.map(r=>arr.indexOf(r.querySelector('[data-mv]').dataset.mv.split('|')[1])):rows.map((_,i)=>i);
        const values=indices.map(i=>arr[i]),[m]=values.splice(from,1);values.splice(to,0,m);indices.forEach((index,i)=>arr[index]=values[i]);this._emit({[key]:arr});
      });
    });
    sr.addEventListener("click", (e) => {
      const t = e.target.closest("button,[data-tab]");
      if (!t) return;
      if (t.dataset.tn) { const tb = sr.querySelector(".tabs"); return tb && tb.scrollBy({ left: Number(t.dataset.tn) * Math.max(120, tb.clientWidth * 0.7), behavior: "smooth" }); }
      const d = t.dataset;
      if (d.tab) return this._navigateTab(d.tab);
      if (d.mv) {
        const [kind, id, dir] = d.mv.split("|");
        const key=this._sortKey(kind),arr=[...c[key]],custom=kind==='info_custom';
        if(kind==='sec'){const movable=arr.filter(x=>x!=='status'&&(x!=='refuel'||hasFuel(this._hass,c))),a=movable.indexOf(id),b=a+Number(dir);if(a<0||b<0||b>=movable.length)return;[movable[a],movable[b]]=[movable[b],movable[a]];return this._emit({order:keepStatus([...movable,...arr.filter(x=>x==='refuel'&&!movable.includes(x))])});}
        const visible=kind==='info'?[...t.closest('.list').querySelectorAll('.row')].map(row=>row.querySelector('[data-mv]').dataset.mv.split('|')[1]):null;
        const i=custom?Number(id):arr.indexOf(id),j=visible?arr.indexOf(visible[visible.indexOf(id)+Number(dir)]):i+Number(dir);
        if (i < 0 || j < 0 || j >= arr.length) return;
        [arr[i], arr[j]] = [arr[j], arr[i]];
        return this._emit({ [key]: arr });
      }
      if (d.vis) {
        const [kind, id] = d.vis.split("|"), key = kind === "sec" ? "hidden" : kind === "top" ? "top_buttons_hidden" : "buttons_hidden", s = new Set(c[key]);
        if(kind==='sec'&&id==='curve')return this._emit({hidden:c.hidden.includes('curve')?c.hidden.filter(id=>id!=='curve'):[...c.hidden,'curve']});
        if(kind==='sec'&&id==='costs')return this._emit({hidden:c.hidden.includes('costs')?c.hidden.filter(id=>id!=='costs'):[...c.hidden,'costs']});
        if(kind==='sec'&&id==='reminder')return this._emit({hidden:c.hidden.includes('reminder')?c.hidden.filter(id=>id!=='reminder'):[...c.hidden,'reminder']});
        s.has(id) ? s.delete(id) : s.add(id);
        return this._emit({ [key]: [...s] });
      }
      if (d.stp) { const [key, dl] = d.stp.split("|"), r = NUM_RANGE[key] || [0, 1e9], cur = Number(c[key] ?? DEFAULTS[key]) || 0, dir = Number(dl); let v = Math.round((cur + dir) * 100) / 100; if (key === "charge_target") { const ui = window.__DEEPAL_COMPANION_UI, policy = c.constraints?.charge_target, now = ui?.chargeTargetValue?.(cur, policy) ?? 0; v = ui?.chargeTargetStep ? ui.chargeTargetStep(now, dir, policy) : now; } return this._emit({ [key]: Math.min(r[1], Math.max(r[0], v)) }); }
      if (d.sset) { const i = d.sset.indexOf("|"), key = d.sset.slice(0, i), value = d.sset.slice(i + 1); if (key === "location_mode" && value === "trips") return this._emit({ location_mode: value, ...tripsPlace(c.order) }); return this._emit({ [key]: typeof DEFAULTS[key] === "number" ? Number(value) : value }); }
      if (d.tgl) return this._emit({ [d.tgl]: c[d.tgl] === false });
      if (d.hs) { const x = new Set(c.hero_show || []); x.has(d.hs) ? x.delete(d.hs) : x.add(d.hs); return this._emit({ hero_show: HERO_SHOW_OPTS.map((o) => o[0]).filter((k) => x.has(k)) }); }
      if (d.conf) { const s = new Set(c.confirm); s.has(d.conf) ? s.delete(d.conf) : s.add(d.conf); return this._emit({ confirm: [...s] }); }
      if (d.info) { const s = new Set(c.info); s.has(d.info) ? s.delete(d.info) : s.add(d.info); return this._emit({ info: INFO_IDS.filter((i) => s.has(i)) }); }
      if (d.icon) { this._form.icon = d.icon; return this._render(); }
      if (d.add !== undefined) {
        const f = this._form, ent = f.entity.trim();
        if (!/^[a-z_]+\.[\w]+$/.test(ent)) { this._note = T("Enter a valid entity_id"); return this._render(); }
        let tap;try{tap=customTapConfig(this._formTap(),ent,f.target||'',f.path||'',!!f.confirm,f.values||'');}catch(error){this._note=tError(error.message);return this._render();}
        const item = { entity: ent, label: f.label.trim(), icon: MDI_RE.test(f.mdi.trim()) ? f.mdi.trim() : f.icon, tap_action:tap };
        this._form = { ...this._form, entity: "", label: "", mdi: "",target:"",path:"",tap:"",values:"",confirm:false };
        return this._emit({ [d.add]: [...c[d.add], item] });
      }
      if (d.del) { const [k, i] = d.del.split("|"); const a = [...c[k]]; a.splice(Number(i), 1); return this._emit({ [k]: a }); }
      if (d.addent !== undefined) {
        const f = this._form; if (this._mappingState().off) return this._paintMapping();
        this._mapped = `${f.mkey}|${f.ment.trim()}`;
        const m = { ...c.entities, [f.mkey]: f.ment.trim() };
        if (f.ment.trim() === resolveId(this._hass, { ...c, entities: {} }, f.mkey)) delete m[f.mkey];
        return this._emit({ entities: m });
      }
      if (d.delent) { const m = { ...c.entities }; delete m[d.delent]; return this._emit({ entities: m }); }
    });
    sr.addEventListener("toggle",e=>{const d=e.target;if(d.matches?.('[data-mapping-more]')&&d.isConnected)this._mappingOpen=d.open===(d.dataset.auto==='1')?undefined:d.open; /* only the user's own open or close is remembered */if(d.matches?.('.custom-action-details')&&d.isConnected){this._customActionsOpen ||= new Set();d.open?this._customActionsOpen.add(d.dataset.actionEditor):this._customActionsOpen.delete(d.dataset.actionEditor);}},true);
    sr.addEventListener("change", (e) => {
      const t = e.target, d = t.dataset;
      if(d.f){this._form[d.f]=t.type==='checkbox'?t.checked:t.value;if(d.f==='tap'){this._syncTapFields(t.closest('.custom-action-fields'),t.value);t.closest('details').querySelector('summary').textContent=T('Tap action')+' · '+T(CUSTOM_TAPS.find(([value])=>value===t.value)[1]);}if(d.f==='entity')this._syncAddTap(t);return;}
      if(d.customAction){const [kind,index]=d.customAction.split('|'),items=[...c[kind]],item=items[Number(index)],group=t.closest('.custom-action-fields'),value=key=>{const input=group.querySelector('[data-action-field="'+key+'"]');return input.type==='checkbox'?input.checked:input.value;};this._syncTapFields(group,value('tap'));if(['navigate','url'].includes(value('tap'))&&!value('path').trim())return;try{if(!CUSTOM_TAPS.some(([code])=>code===value('tap')))return;items[Number(index)]={...item,tap_action:customTapConfig(value('tap'),item.entity,value('target'),value('path'),value('confirm'),value('values'))};return this._emit({[kind]:items});}catch(error){this._note=tError(error.message);return this._render();}}
      if (d.set === "_mkey") return;
      if (d.limit) return this._commitLimit(t);
      if (d.set) {
        if (d.num !== undefined && !this._checkNumber(t)) return;
        let v = t.value;
        if (d.num !== undefined) { v = parseFloat(v); if (!Number.isFinite(v)) { v = Number(t.dataset.default??DEFAULTS[d.set]??0); } } if (d.set === "fuel_max" && v > 0) v = Math.round(v / this._carUnits().k);
        if (d.conv !== undefined) return this._emit(this._tirePatch(t));
        if (d.text !== undefined) { v = v.trim(); if (["image_path", "climate_on_mode", "image_aspect"].includes(d.set) && !v) v = null; if (d.set === "prefix" && !v) return; }
        if (d.set === "location_entity" || d.set === "phone_tracker") {
          const own = d.set === "location_entity" ? { location_entity: v } : {};
          if (!locPhone(this._hass, v)) return this._emit({ ...own, ...(d.set === "phone_tracker" ? PHONE_OFF : phoneOff(this._hass, c, v)) });
          return this._loadPhoneIds(v).then(() => this._emit({ ...own, ...phoneCarSetup(this._hass, v, this.cfg, this._phoneIds?.uids) }));
        }
        if (d.set === "phone_car_sensor" || d.set === "phone_car_value") {
          const phone = phoneInUse(this._hass, c);
          if (!v) return;
          return this._emit(d.set === "phone_car_sensor" ? { phone_car_sensor: v, phone_car_value: phoneCarDefault(phoneCarKind(v, this._phoneIds?.uids[v])), phone_tracker: phone } : { phone_car_value: v, phone_tracker: phone });
        }
        return this._emit({ [d.set]: v });
      }
      if (d.img) { const m = { ...c.images }; t.value.trim() ? (m[d.img] = t.value.trim()) : delete m[d.img]; return this._emit({ images: m }); }
    });
    /* a limit at its default shows it as a hint; in use it becomes a real value, so the arrow keys start from it and not from 0 */
    sr.addEventListener("focusin", (e) => { const t = e.target; if (t.dataset?.limit && t.value === "" && t.dataset.dirty === undefined) t.value = DEFAULTS[t.dataset.set]; });
    sr.addEventListener("focusout", (e) => { const t = e.target; if (t.dataset?.limit && t.dataset.dirty === undefined && t.value !== "" && Number(t.value) === DEFAULTS[t.dataset.set]) t.value = ""; });
    sr.addEventListener("input", (e) => {
      const t = e.target;
      if (COLOUR_KEYS.has(t.dataset.set)) { if (t.dataset.limit) t.dataset.dirty = ""; this._paintColours(); }
      if (t.dataset.f) this._form[t.dataset.f] = t.type==='checkbox'?t.checked:t.value;
      if (t.dataset.f === "entity") this._syncAddTap(t);
      if (t.dataset.entityPick === "mapping") { this._form.ment = t.value; this._paintMapping(); }
      if (t.classList?.contains("rng")) { const tv = t.closest(".tgt")?.querySelector(".tv"); if (tv) tv.textContent = t.value + "%"; t.classList.remove("dim"); }
    });
  }
}

/* ───────────────────────── HA editor ───────────────────────── */
class DeepalS05CardEditor extends HTMLElement {
  connectedCallback() { I18N.watch(this.shadowRoot); }
  constructor() { super(); this.attachShadow({ mode: "open" }); I18N.watch(this.shadowRoot); UI.slide(this.shadowRoot); this._tab = "layout"; }
  setConfig(config) { this._config = { ...config }; this._draw(); }
  set hass(h) { this._hass = h; if (this._s) this._s.hass = h; }
  _commit() {
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
    this._draw();
  }
  _draw() {
    if (!this._s) {
      this._s = document.createElement(SETTINGS_TAG);
      this._s.mode = "editor";
      this._s.onTab = (t) => (this._tab = t);
      this._s.onPatch = (p) => {
        this._config = { ...this._config, ...p };
        this._commit();
      };
      this.shadowRoot.innerHTML = "";
      this.shadowRoot.appendChild(this._s);
    }
    this._s.tab = this._tab;
    this._s.hass = this._hass;
    this._s.yamlBase = this._config;
    this._s.cfg = mergeConfig(this._config, null);
  }
}
