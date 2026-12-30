/*!
 * deepal-s05-card
 * Copyright (c) 2026 L.K. — GPL-3.0-only
 * Custom Lovelace card for Deepal S05 (and PHEV): hero with layers, control buttons,
 * Car View with tyres, interior (heating/ventilation), diagnostics, its own settings UI.
 *
 * No dependencies and no CDN. The icons are its own (embedded).
 * The layer images (Car View/interior) come from the dec_deepal project
 * (MIT) — see THIRD_PARTY_NOTICES.md in the card folder.
 */
(() => {
const CARD_VERSION = "2.1.2"; // the build overwrites this with the package version
const CARD_CREDIT = "Made with ♥ in Greece · L.K.";
const TAG = "deepal-s05-card";
const SETTINGS_TAG = "deepal-s05-settings";
const EDITOR_TAG = "deepal-s05-card-editor";
if (customElements.get(TAG)) return;

const NUM_RANGE = { fuel_tank_l: [20, 120], charge_prompt_min_gain: [0, 100], charge_prompt_recent: [1, 20], charge_spike_jump: [5, 50], charge_curve_refresh: [1, 60], charge_curve_gap: [1, 120], charge_target: [0, 100], bat_t1: [0, 100], bat_t2: [0, 100], bat_t3: [0, 100], fuel_t1: [0, 100], fuel_t2: [0, 100], fuel_t3: [0, 100], image_scale: [0.5, 3] };
const BAD = ["unknown", "unavailable", "none", "None", "null", ""];
const TRANSITIONAL = ["locking", "unlocking", "opening", "closing"];
const CLIMATE_TURN_OFF = 128; // ClimateEntityFeature.TURN_OFF
const CLIMATE_TURN_ON = 256; // ClimateEntityFeature.TURN_ON

/* The card folder (where this .js lives) — the images load from there. */
const SCRIPT_BASE = (() => {
  if (window.__DEEPAL_CARD_BASE) return window.__DEEPAL_CARD_BASE;
  try {
    const s = [...document.querySelectorAll("script[src]")].find((x) => /deepal-s05-card[^/]*\.js/.test(x.src));
    if (s) return new URL(".", s.src).href;
    const r = performance.getEntriesByType("resource").find((x) => /deepal-s05-card[^/]*\.js/.test(x.name));
    if (r) return new URL(".", r.name).href;
  } catch (_) {}
  return "/hacsfiles/deepal-s05-card/";
})();
/* Bundled artwork takes the same version and revision query as the scripts: the frontend path is cached for 31 days,
   so a replaced photo must get a new URL. A user's image_path is used exactly as configured and never gets this query. */
const assetUrl = (url) => `${url.replace(/\?.*$/, "")}?v=${CARD_VERSION}`;
/* Car layers, neon scene, turn masks and seat layers are built from a folder base (see _layerBase), so the query cannot
   go into the base. Every finished bundled URL goes through this helper instead: same version and revision as the
   scripts. A user photo (a folder or file you set) never starts with SCRIPT_BASE, so it is used as it is. */
const layerAsset = (url) => (String(url || "").startsWith(SCRIPT_BASE) ? assetUrl(url) : url);
/* The car on the location map, in the chosen paint colour (the card and every other host of the shared window). */
const carMarkerUrl = (color) => layerAsset(`${SCRIPT_BASE}images/marker/${CAR_COLORS.some((x) => x[0] === color) ? color : "black"}.webp`);

/*@include core/defaults.js*/
// Keys changed from the settings UI
/* Automatic prefix detection: if the configured one is not found (e.g. another device name: mycar_…), we search HA for which prefix holds the vehicle's sensors */
const PFX_SIG = [["lock", "doors"], ["sensor", "battery_level"], ["sensor", "remaining_range"], ["cover", "trunk"], ["cover", "windows"], ["climate", "cabin_climate"], ["binary_sensor", "charging"], ["sensor", "total_odometer"], ["button", "honk_horn"]];
let _pfxCache = { key: "", t: 0, val: null, list: [] };
const pfxCandidates = (hass) => {
  const st = hass?.states || {}, score = {};
  for (const id of Object.keys(st)) {
    const i = id.indexOf("."), d = id.slice(0, i), n = id.slice(i + 1);
    for (const [sd, ss] of PFX_SIG) if (d === sd && n.endsWith("_" + ss) && n.length > ss.length + 1) { const p = n.slice(0, -(ss.length + 1)); (score[p] = score[p] || new Set()).add(sd + "." + ss); }
  }
  return Object.entries(score).map(([p, s]) => [p, s.size]).filter((x) => x[1] >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
};
const effPrefix = (hass, c) => {
  const st = hass?.states, p = c.prefix;
  if (!st || st[`sensor.${p}_battery_level`] || st[`lock.${p}_doors`] || st[`cover.${p}_windows`]) return p;
  const now = Date.now(), key = p;
  if (_pfxCache.key !== key || now - _pfxCache.t > 5000) { const l = pfxCandidates(hass); _pfxCache = { key, t: now, val: l[0] || null, list: l }; }
  return _pfxCache.val || p;
};
/* Independent of the HA language: the integration gives every entity a fixed translation_key (e.g. "remaining_range") in the registry,
   while the entity_id is derived from the translated name. If the expected entity_id is not found, we search by translation_key. */
const TK_SPECIAL = {
  "binary_sensor.cloud_connection": "connected", "binary_sensor.key_fob_battery_low": "key_battery_low",
  "sensor.remaining_charge_time_h_mm": "remaining_charge_time_formatted", "sensor.charging_type": "charge_mode",
  "button.flash_lights_and_honk": "flash_and_honk", "sensor.climate_fan_level": "fan_level",
  "binary_sensor.tire_pressure_warning": "warning_tpms", "binary_sensor.abs_warning": "warning_abs", "binary_sensor.brake_warning": "warning_brake",
  "binary_sensor.brake_fluid_warning": "warning_brake_fluid", "binary_sensor.power_steering_warning": "warning_eps", "binary_sensor.power_limit_warning": "warning_power_limit",
  "binary_sensor.power_system_warning": "warning_power_system", "binary_sensor.traction_battery_low_warning": "warning_traction_battery_low",
  "binary_sensor.12_v_battery_warning": "warning_12v_battery", "binary_sensor.airbag_warning": "warning_airbag",
  "switch.charge_schedule_to_full": "charge_schedule_full", /* the Deepal Until full switch: its fixed translation key is not the English name */
};
const tkOf = (key) => {
  if (TK_SPECIAL[key]) return TK_SPECIAL[key];
  const s = key.slice(key.indexOf(".") + 1);
  let m = s.match(/^(front_left|front_right|rear_left|rear_right)_(tire_pressure|tire_alarm|window_open|window_opening|seat_heating_level|seat_ventilation_level)$/);
  if (m) return `${m[2]}_${m[1]}`;
  m = s.match(/^(front_left|front_right|rear_left|rear_right)_door$/);
  return m ? `door_${m[1]}` : s;
};
/* When a car has no entity for the translation key above, the card falls back to this one (language independent): the remaining charge time then comes from the plain-minutes sensor of the same device. */
const TK_FALLBACK = { "sensor.remaining_charge_time_h_mm": "remaining_charge_time" };
let _tkCache = { reg: null, p: null, idx: null };
const tkIndex = (hass, p) => {
  const reg = hass?.entities;
  if (!reg) return null;
  if (_tkCache.reg === reg && _tkCache.p === p) return _tkCache.idx;
  const byDev = {};
  /* integration: "deepal" or (if its name differs, e.g. a fork) whichever has ≥3 of the vehicle's known translation_keys */
  const sig = new Set(PFX_SIG.map(([d, n]) => tkOf(d + "." + n))), hit = {};
  for (const e of Object.values(reg)) if (e.translation_key && sig.has(e.translation_key)) (hit[e.platform] = hit[e.platform] || new Set()).add(e.translation_key);
  const plat = hit.deepal ? "deepal" : Object.keys(hit).sort((a, b) => hit[b].size - hit[a].size).find((k) => hit[k].size >= 3) || "deepal";
  for (const e of Object.values(reg)) {
    if (e.platform !== plat || !e.translation_key) continue;
    const eid = e.entity_id, d = e.device_id || "_";
    (byDev[d] = byDev[d] || {})[`${eid.slice(0, eid.indexOf("."))}.${e.translation_key}`] = eid;
  }
  const devs = Object.values(byDev);
  const idx = devs.find((m) => Object.values(m).some((eid) => eid.slice(eid.indexOf(".") + 1).startsWith(p + "_"))) || devs[0] || null;
  _tkCache = { reg, p, idx };
  return idx;
};
const resolveId = (hass, c, key) => {
  /* A saved id counts only while Home Assistant still knows it: after a rename the old id must not hide the renamed entity. */
  const ov = c.entities?.[key]; if (ov && (!hass?.states || hass.states[ov] || hass.entities?.[ov])) return ov;
  const i = key.indexOf("."), p = effPrefix(hass, c), cand = `${key.slice(0, i)}.${p}_${key.slice(i + 1)}`;
  if (!hass?.states || hass.states[cand]) return cand;
  const idx = tkIndex(hass, p);
  /* order: the fixed translation key, then (older or renamed integrations) an entity of the same car whose id ends in _h_mm, then the plain-minutes sensor */
  const hm = idx && TK_FALLBACK[key] ? Object.values(idx).find((eid) => /^sensor\..*_h_mm$/.test(eid)) : null;
  return (idx && (idx[`${key.slice(0, i)}.${tkOf(key)}`] || hm || (TK_FALLBACK[key] && idx[`${key.slice(0, i)}.${TK_FALLBACK[key]}`]))) || cand;
};
/* One answer from the backend when the integration is there (capability), then the explicit type, then the live
   sensors of a card used without the integration. A sensor that is registered but not loaded yet still counts. */
const hasFuel = (hass, c) => c.powertrain === "ev" ? false : c.powertrain === "phev" ? true
  : (c.capability && typeof c.capability.has_fuel === "boolean") ? c.capability.has_fuel
  : !!hass?.states && ["fuel_range", "fuel_level", "fuel_volume"].some((k) => {
    const id = resolveId(hass, c, `sensor.${k}`);
    return !!(hass.states[id] || hass.entities?.[id]);
  });
/* HA server time zone everywhere; user profile still supplies language, date order and 12/24-hour formatting. */
/*@include ui/gestures.js*/
/*@include ui/formatters.js*/
const RANGE_KEYS = ["sensor.remaining_range", "sensor.fuel_range"]; /* shown in the unit of the odometer, whatever unit their own sensor uses */
const LEVEL_KEYS = ["sensor.battery_level", "sensor.fuel_level", "sensor.remaining_range", "sensor.fuel_range"]; /* levels protected from 0/unavailable values from the API */
const BATT_KWH = { phev: 18.4, ev: 68.8 };
const autoKwh = (hass, c) => {
  const own = Number(c.capability?.auto_capacity_kwh);
  return own > 0 ? own : (hasFuel(hass, c) ? BATT_KWH.phev : BATT_KWH.ev);
};
const SETTING_KEYS = Object.keys(DEFAULTS);

const HERO_FILES = {
  off: "hero_off.jpg",
  lights: "hero_lights.jpg",
  unlocked: "hero_unlocked.jpg",
  unlocked_lights: "hero_unlocked_lights.jpg",
  charging: "hero_charging.jpg",
  charging_unlocked: "hero_charging_unlocked.jpg",
  complete: "hero_charge_complete.jpg",
};
// Dashboard images (interior): without / with steering-wheel heating. The air from the vents is an SVG animation.
const DASH_FILES = { dash_off: "dash_off.jpg", dash_off_steer: "dash_off_steer.jpg" };
const HERO_LABELS = {
  dash_off: "Dashboard (drawn airflow)",
  dash_off_steer: "Dashboard · steering wheel heating",
  off: "Off · locked",
  lights: "Lights on",
  unlocked: "Unlocked",
  unlocked_lights: "Unlocked + lights",
  charging: "Charging",
  charging_unlocked: "Charging + unlocked",
  complete: "Charge complete",
};

/*@include ui/icons.js*/
// Icons offered to the user for their own sensors
const CUSTOM_TAPS=[['more-info','More info'],['toggle','Toggle'],['turn_on','Turn on'],['turn_off','Turn off'],['press','Press'],['choose-value','Choose value'],['navigate','Navigate'],['url','Open URL'],['none','None']];
/* number and input_number chips: a tap picks a value; "allowed values" is a free list per chip, empty means the entity's own min/max/step */
const NUMBER_ID=/^(input_)?number\.\w+$/;
function parseAllowedValues(text){const parts=String(text||'').split(/[\s,;]+/).filter(Boolean),values=parts.map(Number);if(!values.every(Number.isFinite))throw Error(T('Enter numbers separated by commas.'));return [...new Set(values)].sort((a,b)=>a-b);}
const decimalsOf=n=>(String(n).split('.')[1]||'').length;
const customTapCode=cfg=>cfg?.action==='perform-action'?String(cfg.perform_action||cfg.service||'').split('.').at(-1):cfg?.action||'more-info';
function buildCustomTapConfig(code,entity,target='',path=''){
  target=target.trim();path=path.trim();if(target&&!/^[a-z_]+\.[\w]+$/.test(target))throw Error(T('Enter a valid entity_id'));
  const id=target||entity;
  if(['turn_on','turn_off','press'].includes(code))return {action:'perform-action',perform_action:(code==='press'?id.split('.')[0]:'homeassistant')+'.'+code,target:{entity_id:id}};
  if(code==='toggle')return {action:'toggle',entity:id};
  if(code==='navigate'){if(!/^\/(?!\/)/.test(path))throw Error(T('Enter a navigation path starting with /.'));return {action:code,navigation_path:path};}
  if(code==='url'){if(!/^(https?:\/\/|\/(?!\/))/i.test(path))throw Error(T('Enter an http(s) URL or a local path.'));return {action:code,url_path:path};}
  return {action:code==='none'?'none':'more-info'};
}

function customTapConfig(code,entity,target='',path='',confirmation=false,allowed=''){if(code==='choose-value'){const values=parseAllowedValues(allowed);return values.length?{action:code,values}:{action:code};}const cfg=buildCustomTapConfig(code,entity,target,path);if(confirmation&&['toggle','turn_on','turn_off','press'].includes(code))cfg.confirmation=true;return cfg;}
/*@include ui/icon-badges.js*/
/*@include ui/ui-tools.js*/
/*@include ui/design-kit.js*/
/* the styles of Map & Trips: in the card, and in a host outside it (tripsMount) */
const TRIPS_CSS = `
/*@include styles/card-trips.css*/
`;
const TRIP_HOST_CSS = `.loc-map{position:relative;width:100%;overflow:hidden}.loc-map>*{display:block;width:100%;height:100%}.loc-map>hui-map-card,.loc-map>ha-map-card{--ha-card-border-width:0;--ha-card-border-radius:0;--ha-card-border-color:transparent;--ha-card-box-shadow:none;--ha-card-background:transparent}.msbody{display:grid;gap:14px;min-width:0}` + TRIPS_CSS;

/* One shared loading animation: a spinning ring with the screen's icon in the middle. The icon styling is part of the loader, so it also draws where the card's own stylesheet is not loaded (Settings). */
const LOADER_CSS = `.ldr.dc-loader{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px 20px;color:var(--ds-fg2,var(--secondary-text-color));font-size:13.5px}.dc-loader .dc-loader-ring{position:relative;display:grid;place-items:center;flex:none;width:95.2px;height:95.2px}.dc-loader .dc-loader-ring::before{content:none}.dc-loader .i{fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.dc-loader .i .a{fill:currentColor;fill-opacity:.2}.dc-loader .dc-loader-ring .dc-loader-arc{position:absolute;inset:0;width:100%;height:100%;animation:ds-spin 1.1s linear infinite}.dc-loader .dc-loader-ring .i{--is:40.8px;width:40.8px;height:40.8px;position:relative;color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)));animation:dc-pulse 1.4s ease-in-out infinite}.dc-loader-initials{position:relative;font-family:"Segoe Script","Brush Script MT","Apple Chancery",cursive;font-size:34px;font-weight:600;font-style:italic;letter-spacing:-5px;padding-right:5px;line-height:1;transform:rotate(-9deg);color:rgb(var(--ds-ac))}@keyframes ds-spin{to{transform:rotate(360deg)}}@keyframes dc-pulse{0%,100%{transform:scale(.88);opacity:.7}50%{transform:scale(1.12);opacity:1}}@media(prefers-reduced-motion:reduce){.dc-loader .dc-loader-ring .dc-loader-arc,.dc-loader .dc-loader-ring .i{animation:none}}`;
const loaderHtml = (icon, initials=false) => `<div class="ldr dc-loader" role="status"><span class="ring dc-loader-ring"><svg class="arc dc-loader-arc" viewBox="0 0 62 62" aria-hidden="true"><circle cx="31" cy="31" r="27" fill="none" stroke="var(--ds-line,var(--divider-color))" stroke-width="3"/><circle cx="31" cy="31" r="27" fill="none" stroke="rgb(var(--ds-ac,var(--ds-ok,52,211,153)))" style="stroke:rgb(var(--ds-ac,var(--ds-ok,52,211,153)))" stroke-width="3" stroke-linecap="round" stroke-dasharray="46 124"/></svg>${initials?'<span class="dc-loader-initials" aria-hidden="true">LK</span>':ico(icon)}</span><span>${esc(T("Loading…"))}</span></div>`;
/* Neon city: the car is lit and grounded by the scene. Built from the car's own base image, so the effects follow its real outline:
   below the car: a cast shadow squashed onto the ground, contact shadows under the tyres, a faint reflection on the wet road and neon streaks;
   the car itself is left untouched. Shown only while the background is a Neon city. */
const NFX = {
  iso: { w: 750, h: 500, o: [372, 384], k: -0.25, ao: [[372, 384, 84, 13], [618, 322, 68, 11]], band: [495, 353, 165, 14], streak: [[110, 150], [655, 105]] },
  top: { w: 750, h: 750 }
};
const nfxGround = (kind, href) => {
  const g = NFX[kind], p = "nf-" + kind, u = esc(layerAsset(href)), W = g.w, H = g.h;
  const sh = `<filter id="${p}-sh" x="-15%" y="-25%" width="130%" height="170%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.7 0"/><feGaussianBlur stdDeviation="${kind === "top" ? 9 : 4.5}"/></filter>`;
  if (kind === "top") return `<svg class="nfx nfx-g nfx-top" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs>${sh}<filter id="${p}-sh2" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 2 0"/><feGaussianBlur stdDeviation="3"/></filter></defs><image class="nf-sh" href="${u}" width="${W}" height="${H}" preserveAspectRatio="none" filter="url(#${p}-sh)"/><image class="nf-sh2" href="${u}" width="${W}" height="${H}" preserveAspectRatio="none" filter="url(#${p}-sh2)"/></svg>`;
  const [ox, oy] = g.o, k = g.k, D = 70, ang = Math.round(Math.atan(k) * 1800 / Math.PI) / 10;
  const rg = `<linearGradient id="${p}-rg" gradientUnits="userSpaceOnUse" x1="${ox}" y1="${oy}" x2="${ox - k * D}" y2="${oy + D}"><stop offset="0" stop-color="#fff"/><stop offset=".4" stop-color="#7a7a7a"/><stop offset="1" stop-color="#000"/></linearGradient><mask id="${p}-rm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#${p}-rg)"/></mask>`;
  const rf = `<filter id="${p}-rf" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values=".55"/><feGaussianBlur stdDeviation="1.5"/></filter>`;
  const ao = `<filter id="${p}-ao" x="-30%" y="-80%" width="160%" height="260%"><feGaussianBlur stdDeviation="5"/></filter>`;
  const tint = "0 0 0 0 .05 0 0 0 0 .01 0 0 0 0 .14 0 0 0 1 0", fu = `filterUnits="userSpaceOnUse" x="-250" y="-250" width="${W + 500}" height="${H + 500}"`;
  const sf = `<filter id="${p}-ss" ${fu} color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${tint}"/><feGaussianBlur stdDeviation="11"/></filter><filter id="${p}-sc" ${fu} color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${tint}"/><feGaussianBlur stdDeviation="3.5"/></filter>`
    + [["hf", "#737373"], ["hn", "#000"]].map(([n, c]) => `<linearGradient id="${p}-${n}g" gradientUnits="userSpaceOnUse" x1="0" y1="${oy}" x2="0" y2="30"><stop offset="0" stop-color="#fff"/><stop offset="${n === "hn" ? .5 : 1}" stop-color="${c}"/></linearGradient><mask id="${p}-${n}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="url(#${p}-${n}g)"/></mask>`).join("");
  const st = `<filter id="${p}-st" x="-200%" y="-30%" width="500%" height="160%"><feGaussianBlur stdDeviation="7 2"/></filter>`;
  const ell = g.ao.map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`).join("") + `<ellipse cx="${g.band[0]}" cy="${g.band[1]}" rx="${g.band[2]}" ry="${g.band[3]}" transform="rotate(${ang} ${g.band[0]} ${g.band[1]})"/>`;
  const streaks = g.streak.map(([x, len], i) => `<rect class="nf-st nf-st${i + 1}" x="${x}" y="${Math.round(oy + k * (x - ox)) + 6}" width="22" height="${len}" rx="11"/>`).join("");
  return `<svg class="nfx nfx-g" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" style="--ox:${ox}px;--oy:${oy}px;--k:${k}"><defs>${rf}${ao}${st}${rg}${sf}</defs>`
    + `<g filter="url(#${p}-st)">${streaks}</g>`
    + `<g mask="url(#${p}-rm)"><image class="nf-rf" href="${u}" width="${W}" height="${H}" preserveAspectRatio="none" filter="url(#${p}-rf)" transform="translate(${ox} ${oy}) matrix(1 ${2 * k} 0 -1 0 0) translate(${-ox} ${-oy})"/></g>`
    + `<g filter="url(#${p}-ss)"><image class="nf-sh" href="${u}" width="${W}" height="${H}" preserveAspectRatio="none" mask="url(#${p}-hf)"/></g>`
    + `<g filter="url(#${p}-sc)"><image class="nf-sh nf-shn" href="${u}" width="${W}" height="${H}" preserveAspectRatio="none" mask="url(#${p}-hn)"/></g>`
    + `<g class="nf-ao" filter="url(#${p}-ao)">${ell}</g></svg>`;
};
const nfxLight = (kind, href) => {
  const g = NFX[kind]; if (!g || kind === "top") return "";
  const p = "nl-" + kind, u = esc(layerAsset(href));
  return `<svg class="nfx nfx-l" viewBox="0 0 ${g.w} ${g.h}" preserveAspectRatio="none" aria-hidden="true"><defs><filter id="${p}-rim" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feMorphology in="SourceAlpha" operator="erode" radius="3" result="in"/><feComposite in="SourceAlpha" in2="in" operator="out" result="edge"/><feGaussianBlur in="edge" stdDeviation="1.6" result="e"/><feFlood class="nl-c1" result="c1"/><feComposite in="c1" in2="e" operator="in"/></filter><linearGradient id="${p}-gd" x1="0" y1="0" x2="1" y2="0"><stop offset="0" class="nl-s1"/><stop offset=".45" stop-opacity="0" class="nl-s1"/><stop offset=".6" stop-opacity="0" class="nl-s2"/><stop offset="1" class="nl-s2"/></linearGradient><mask id="${p}-m" maskUnits="userSpaceOnUse" x="0" y="0" width="${g.w}" height="${g.h}"><image href="${u}" width="${g.w}" height="${g.h}" preserveAspectRatio="none" filter="url(#${p}-wh)"/></mask><filter id="${p}-wh" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter></defs><rect class="nl-wash" width="${g.w}" height="${g.h}" fill="url(#${p}-gd)" mask="url(#${p}-m)"/></svg>`;
};
/* English source keys; secondary translations load from lang/<code>.js. */
const LANGS = (window.__DEEPAL_S05_LANGS = window.__DEEPAL_S05_LANGS || {});
const GL = "A-Za-z\u00C0-\u024F\u0370-\u03FF\u1F00-\u1FFF";
const I18N = {
  lang: "en", wanted: null, ready: true, dict: null, re: null, subs: new Set(), roots: new Map(), extras: {},
  rec: new WeakMap(), arec: new WeakMap(), memo: new Map(), attrs: ["title", "aria-label", "placeholder", "alt"],
  norm(c) { return String(c || "en").toLowerCase().replace("_", "-"); },
  numLocale() { return this.lang === "el" ? "el-GR" : this.lang; },
  _load(code) {
    return new Promise((res) => {
      if (LANGS[code]) return res(true);
      const s = document.createElement("script");
      s.src = `${SCRIPT_BASE}lang/${code}.js?v=${CARD_VERSION}`; s.async = true;
      s.onload = () => res(!!LANGS[code]); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
  },
  _set(code, table) {
    this.lang = code; this.memo.clear();
    this.miles = table ? table.miles || {} : null; /* the wording of a car that counts in miles (ui/formatters.js, haUnits) */
    if (!table) { this.dict = null; this.tdict = null; this.re = null; return; }
    const d = {}, cp = (s, f) => (s ? f(s[0]) + s.slice(1) : s);
    const full = { ...(table.dict || {}), ...(this.extras[code] || {}) }; /* extras: translations from lazy modules (e.g. notifications) */
    for (const [k, v] of Object.entries(full)) {
      if (/\{\d+\}/.test(k)) continue; // keys with {0} are only for T()
      d[k] = v;
      if (k.length < 2) continue; // a unit letter ("s", "h") has no capitalised form: "S05" is not seconds
      const ku = cp(k, (c) => c.toUpperCase()), kl = cp(k, (c) => c.toLowerCase());
      if (!(ku in d)) d[ku] = cp(v, (c) => c.toUpperCase());
      if (!(kl in d)) d[kl] = cp(v, (c) => c.toLowerCase());
    }
    this.dict = Object.assign(d, {}); this.tdict = full;
    const keys = Object.keys(d).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (k.length < 2 ? "(?![0-9])" : "")); // "s05" is a model name
    // "_" joins the parts of an identifier (hero_off.jpg, sensor.s05_trunk): never translate inside one.
    this.re = keys.length ? new RegExp(`(?<![${GL}_])(?:${keys.join("|")})(?![${GL}_])`, "g") : null;
  },
  /* translations brought by a lazy module: { en: {...}, es: {...} } */
  addExtra(map) {
    for (const [code, d] of Object.entries(map || {})) this.extras[code] = { ...(this.extras[code] || {}), ...d };
    if (this.lang !== "en" && LANGS[this.lang]) this._set(this.lang, LANGS[this.lang]); /* no changed(): the module is called by the tab that opens and redraws itself; otherwise the card was rebuilt and the settings window closed/reopened */
  },
  request(want) {
    const code = this.norm(want);
    if (code === this.wanted) return;
    if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/.test(code)) return; // safety: the language code ends up in a file path
    this.wanted = code;
    const base = code.split("-")[0];
    if (base === "en") { this._set("en", null); this.ready = true; this.changed(); return; }
    this.ready = false;
    (async () => {
      let use = null;
      for (const c of [...new Set([code, base, "en"])]) { if (await this._load(c)) { use = c; break; } }
      if (this.wanted !== code) return;
      this._set(use || "en", use ? LANGS[use] : null); this.ready = true; this.changed();
    })();
  },
  changed() { this.prune(); this.roots.forEach((o, r) => this.node(r)); this.subs.forEach((c) => { try { c._built = false; c._sig = null; c._force && c._force(); } catch (_) {} }); },
  tr(s) {
    if (!this.re) return s;
    // A file name, folder, entity or icon id shown as a hint is not text: leave it as it is.
    if (this.dict[s] === undefined && /^[\w.\/:-]+$/.test(s) && /[\/_:]|\.\w/.test(s)) return s;
    let o = this.memo.get(s);
    if (o === undefined) { o = s.replace(this.re, (m) => this.dict[m]); if (this.memo.size > 3000) this.memo.clear(); this.memo.set(s, o); }
    return o;
  },
  t(s, a) { let o = (this.tdict && this.tdict[s]) ?? s; return a && a.length ? o.replace(/\{(\d+)\}/g, (m, i) => (a[i] ?? "")) : o; },
  text(n) {
    if(n.parentElement?.closest("[data-ha-name]"))return;
    if (!this.re && !this.rec.has(n)) return;
    const cur = n.nodeValue, r = this.rec.get(n), src = r && r.out === cur ? r.src : cur;
    if (!r && !LETTER.test(cur)) return;
    const out = this.tr(src); this.rec.set(n, { src, out }); if (out !== cur) n.nodeValue = out;
  },
  attr(el, name) {
    if (!this.re && !this.arec.has(el)) return;
    const cur = el.getAttribute(name); if (cur == null) return;
    const m = this.arec.get(el) || {}, r = m[name], src = r && r.out === cur ? r.src : cur;
    if (!r && !LETTER.test(cur)) return;
    const out = this.tr(src); m[name] = { src, out }; this.arec.set(el, m); if (out !== cur) el.setAttribute(name, out);
  },
  node(n) {
    if (n.nodeType === 3) return this.text(n);
    if (n.nodeType !== 1 && n.nodeType !== 11) return;
    if (n.nodeType === 1) { if (/^(STYLE|SCRIPT|TEXTAREA)$/.test(n.tagName)) return; for (const a of this.attrs) if (n.hasAttribute(a)) this.attr(n, a); }
    for (let c = n.firstChild; c; c = c.nextSibling) this.node(c);
  },
  /* Cards/windows that left the page no longer keep observers and DOM in memory (connectedCallback registers them again if they return) */
  prune() { for (const [r, o] of this.roots) if (r.host && !r.host.isConnected) { o.disconnect(); this.roots.delete(r); } },
  watch(root) {
    if (this.roots.has(root)) return;
    this.prune();
    const obs = new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === "childList") m.addedNodes.forEach((n) => this.node(n));
        else if (m.type === "characterData") { if (!m.target.parentNode || m.target.parentNode.tagName !== "TEXTAREA") this.text(m.target); }
        else if (m.type === "attributes") this.attr(m.target, m.attributeName);
      }
    });
    obs.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: this.attrs });
    this.roots.set(root, obs);
    this.node(root);
  },
};
const LETTER = new RegExp(`[${GL}]`);
const T = (s, ...a) => I18N.t(s, a);
/* Error text from Home Assistant or the backend is English. It is shown translated when the exact text is a dictionary key,
   or "Name: value" with a known "Name: {0}" key; otherwise the text is returned unchanged (English). */
const tError = (message) => {
  const text = typeof message === "string" ? message : String(message ?? "");
  if (!text || !I18N.tdict) return text;
  if (I18N.tdict[text] !== undefined) return I18N.t(text, []);
  const at = text.indexOf(": ");
  if (at > 0 && I18N.tdict[text.slice(0, at) + ": {0}"] !== undefined) return I18N.t(text.slice(0, at) + ": {0}", [text.slice(at + 2)]);
  return text;
};

/* English source language metadata. {0}, {1} are values the card inserts. */
(window.__DEEPAL_S05_LANGS = window.__DEEPAL_S05_LANGS || {}).en = {name:"English",dict:{}};
/*@include core/vehicle-geometry.js*/
/*@include core/entity-definitions.js*/
/*@include core/location-model.js*/
const TIRES = [ // bx/by: value box centre on the top-view image (%); tx/ty: wheel position on it (%)
  { id: "front_left", bx: 17, by: 26, tx: 34.5, ty: 26, name: "Front left" },
  { id: "front_right", bx: 83, by: 26, tx: 65.5, ty: 26, name: "Front right" },
  { id: "rear_left", bx: 17, by: 73, tx: 34.5, ty: 73, name: "Rear left" },
  { id: "rear_right", bx: 83, by: 73, tx: 65.5, ty: 73, name: "Rear right" },
];
/* Car View: layers 750×500 (source: github.com/manuelem1984/dec_deepal, MIT) */
/* Theme colour options: [id, label, dark rgb, light rgb, text on accent (dark), text on accent (light), hue shift in degrees and saturation for the pre-rendered green charging images].
   Generated from source/colour-tokens.json by scripts/build-tokens.cjs; do not edit here. */
/*accents:begin*/const ACCENTS = [
  ["green", "Green", "52,211,153", "52,211,153", "11,21,16", "11,21,16",0],
  ["blue", "Ocean blue", "0,145,255", "0,92,190", "6,26,40", "255,255,255",48],
  ["violet", "Violet", "160,105,255", "105,35,210", "26,14,52", "255,255,255",104],
  ["amber", "Amber", "255,191,0", "200,120,0", "38,24,4", "38,24,4",-113],
  ["rose", "Rose", "255,50,125", "205,15,95", "46,10,28", "255,255,255",180],
  ["cyan", "Cyan", "0,200,235", "0,115,140", "4,30,36", "255,255,255",31],
  ["lime", "Lime", "130,225,0", "95,155,0", "20,32,4", "20,32,4",-73],
  ["coral", "Coral", "255,99,71", "200,55,20", "46,16,8", "255,255,255",-149],
  ["orange", "Orange", "255,140,0", "190,84,0", "40,18,0", "255,255,255",-125],
];
/* An accent that keeps its bright shade on a light theme (green) is too light under the white switch knob: this one is used there. */
const SWITCH_LIGHT = "4,120,87";/*accents:end*/
const switchTones = (el, id, dark, own = false) => { /* an empty value removes the property, so a dark theme keeps the shared tokens */
  const row = ACCENTS.find((a) => a[0] === id) || ACCENTS[0], on = `rgb(${row[2] === row[3] ? SWITCH_LIGHT : row[3]})`, set = el.style;
  set.setProperty("--cp-sw-knob", dark ? "" : "#fff"); set.setProperty("--cp-sw-knob-on", dark ? "" : "#fff");
  set.setProperty("--cp-sw-on", dark ? "" : own ? `var(--ds-ok-sw,${on})` : on); set.setProperty("--cp-sw-edge", dark ? "" : "transparent");
};
/*@include core/vehicle-layout.js*/

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const STATE_TX = { not_charging: "Not charging", charging: "Charging", charge_complete: "Charge complete", charged: "Charge complete", fully_charged: "Charge complete", on: "On", off: "Off", locked: "Locked", unlocked: "Unlocked", open: "Open", closed: "Closed", unknown: "Unknown", unavailable: "unavailable", parked: "Parked", driving: "Driving" };
const stateText = (s) => { const k = String(s).trim().toLowerCase().replace(/[\s-]+/g, "_"); return STATE_TX[k] || cap(String(s).replace(/_/g, " ")); };
/* What the Windows and Trunk buttons open, for the message after a press: which sensors belong to it and how long it explains them
   (Deepal Alternative waits up to 60 seconds for the car). */
const OWN_OPENING = { windows: { item: /_window_open$/, done: "Windows opened" }, trunk: { item: /^binary_sensor\.trunk$/, done: "Trunk opened" } }, OWN_OPENING_MS = 90000;
const CONF_ICO = { unlock: "unlock", lock: "lock", trunk: "trunkopen", windows: "windowopen", climate: "snow", climate_temp: "snow", flash: "headlight", honk: "horn", find: "find", refresh: "refresh", limit_resume: "bolt" };
const CONF_HEAD = { unlock: "Doors", lock: "Doors", trunk: "Trunk", windows: "Windows", climate: "Climate", climate_temp: "Climate", flash: "Lights", honk: "Horn", find: "Locate", refresh: "Refresh" };
/* The card's sheets, topmost first. A new sheet is added here once; nothing else lists them. */
const SHEETS = ["_confirm", "_diagSheet", "_lockSheet", "_depSheet", "_valetSheet", "_planSheet", "_enSheet", "_nfSheet", "_pcSheet", "_tripOne", "_tripSheet", "_numSheet", "_stSheet"];
const CONFIRM_MS = 8000; /* how long a command question may be answered */
const CONFIRM_TEXT = {
  unlock: ["Unlock the vehicle?", "The vehicle will unlock."],
  trunk: ["Open the trunk?", "The trunk will open."],
  windows: ["Open the windows?", "All windows will open."],
  lock: ["Lock the vehicle?", "The vehicle will lock."],
  climate: ["Change climate?", "A command will be sent to the vehicle climate."],
  climate_temp: ["Turn on climate?", "Changing the temperature will turn on the car's climate."],
  flash: ["Flash the lights?", "The vehicle lights will flash."],
  honk: ["Sound the horn?", "The vehicle horn will sound."],
  find: ["Locate the vehicle?", "The lights will flash and the horn will sound."],
  refresh: ["Refresh data?", "New data will be requested from the vehicle."],
  limit_resume: ["Charge anyway?", "The charger will start now. The limit stays off until you plug in again."],
  departure_cancel: ["Cancel the departure?", "The departure will be cancelled."],
  discard: ["Discard your changes?", "Your changes are not saved."],
};
/*@include ui/utilities.js*/
/* Where each settings section lives. `merge`: sections of one tab that share the same `to` title are joined into one section (at the position of the first). `adv`: the section moves to the Advanced tab under that category. Titles are the English headings (also matched when translated). */
const SEC_MAP = {
  "Theme colour": { merge: "Style" }, "Tiles": { merge: "Style" },
  "Car image (hero)": { merge: "Car image and Car View" }, "Car View": { merge: "Car image and Car View" },
  "Waiting effect": { merge: "Button behaviour" }, "Ask for confirmation": { merge: "Button behaviour" },
  "Charging details": { merge: "Charging on the card" }, "Charging effect": { merge: "Charging on the card" },
  "Card": { adv: "App", merge: "App settings" }, "Card page": { adv: "App", merge: "App settings" }, "Sidebar": { adv: "App", merge: "App settings" }, "Data update rate": { adv: "App", merge: "App settings" },
  "Tank": { adv: "Vehicle and sensors", merge: "Vehicle data" }, "Refuelling": { adv: "Vehicle and sensors" }, "Photos (hero & dashboard)": { adv: "Vehicle and sensors", merge: "Vehicle data" }, "Climate on-mode": { adv: "Vehicle and sensors", merge: "Vehicle data" },
  "Entity mapping": { adv: "Vehicle and sensors" },
  "Image size and space": { adv: "Look", merge: "Size and margins" }, "Margins": { adv: "Look", merge: "Size and margins" }, "Airflow colours": { adv: "Look" }, "Level colours": { adv: "Look" }, "Notification colours": { adv: "Look" },
  "Charging reminder": { adv: "Charging records", merge: "Charging records" }, "Charge detection": { adv: "Charging records", merge: "Charging records" }, "Charging curve": { adv: "Charging records", merge: "Charging records" },
};
const ADV_CATS = ["App", "Vehicle and sensors", "Look", "Charging records"];
const SEC_KEY = "deepal-s05-settings-sections"; /* which settings sections are open (this browser only) */

/* ───────────────────────── Styles ───────────────────────── */
const BASE_CSS = `
/*@include styles/card-base.css*/
`;
/* Shared interface rules from source/companion-shared.css (written by scripts/build-tokens.cjs). */
const SHARED_CSS = /*ui:begin*/":where(svg.i){width:var(--is,20px);height:var(--is,20px);fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex:none}\n:where(button,[role=button],summary,label.ptile,[data-ent],.t2[data-open],.spot){-webkit-tap-highlight-color:transparent;touch-action:manipulation;transition:background-color .18s ease,border-color .18s ease,color .18s ease,box-shadow .18s ease,opacity .18s ease,transform .2s ease,filter .18s ease}\n.sw,.dk-sw,.pcsw>i,.preview-click-toggle input,.design-root label>input.peer+div{position:relative!important;display:block!important;box-sizing:border-box!important;flex:none!important;width:var(--cp-sw-w)!important;min-width:var(--cp-sw-w)!important;height:var(--cp-sw-h)!important;min-height:var(--cp-sw-h)!important;margin:0!important;padding:0!important;border:0!important;border-radius:999px!important;background:var(--cp-track)!important;box-shadow:inset 0 0 0 1px var(--cp-off-line)!important;transition:background-color .22s ease,box-shadow .22s ease!important}\n.pcsw{position:relative;display:block;flex:none;width:var(--cp-sw-w);height:var(--cp-sw-h);cursor:pointer}\n.pcsw>i{position:absolute!important;inset:0!important;pointer-events:none}\n.pcsw input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:1}\n.preview-click-toggle input{-webkit-appearance:none;appearance:none;cursor:pointer}\n.sw::after,.dk-sw::after,.pcsw>i::after,.preview-click-toggle input::after,.design-root label>input.peer+div::after{content:\"\"!important;display:block!important;position:absolute!important;top:calc((var(--cp-sw-h) - var(--cp-sw-k)) / 2)!important;left:calc((var(--cp-sw-h) - var(--cp-sw-k)) / 2)!important;right:auto!important;width:var(--cp-sw-k)!important;height:var(--cp-sw-k)!important;margin:0!important;border:0!important;border-radius:999px!important;background:var(--cp-sw-knob,var(--primary-text-color,#fff))!important;box-shadow:0 1px 3px rgba(0,0,0,.35)!important;transform:translateX(0)!important;transition:transform .38s cubic-bezier(.3,1.3,.5,1)!important}\n.on>.sw,.sw.on,.dk-tg>input:checked~.dk-sw,.dk-row[aria-checked=true]>.dk-sw,.ccsw input:checked+.sw,.pcsw input:checked+i,.preview-click-toggle input:checked,.design-root label>input.peer:checked+div,input.sw:checked{background:var(--cp-sw-on,var(--cp-accent))!important;box-shadow:inset 0 0 0 1px var(--cp-sw-edge,var(--cp-on-edge,transparent))!important}\n:is(.on>.sw,.sw.on,.dk-tg>input:checked~.dk-sw,.dk-row[aria-checked=true]>.dk-sw,.ccsw input:checked+.sw,.pcsw input:checked+i,.preview-click-toggle input:checked,.design-root label>input.peer:checked+div,input.sw:checked)::after{transform:translateX(calc(var(--cp-sw-w) - var(--cp-sw-h)))!important;background:var(--cp-sw-knob-on,var(--cp-ink))!important}\n.ccsw input:disabled+.sw,.dk-tg>input:disabled~.dk-sw,.pcsw input:disabled+i,.preview-click-toggle input:disabled,.design-root label>input.peer:disabled+div,[disabled]>.sw{opacity:.45}\n.ccsw input:focus-visible+.sw,.dk-tg>input:focus-visible~.dk-sw,.pcsw input:focus-visible+i,.preview-click-toggle input:focus-visible,.design-root label>input.peer:focus-visible+div,:focus-visible>.sw{outline:2px solid var(--cp-accent)!important;outline-offset:2px}\ninput.sw{-webkit-appearance:none;appearance:none;cursor:pointer}\ninput.sw:disabled{opacity:.45;cursor:default}\ninput.sw:focus-visible{outline:2px solid var(--cp-accent)!important;outline-offset:2px}\n.seg{display:flex;padding:3px;gap:3px;border-radius:14px;background:var(--ds-soft);border:1px solid var(--ds-line)}\n.seg button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 6px;border-radius:11px;border:0;background:transparent;cursor:pointer;font-size:12.5px;font-weight:600;color:var(--ds-fg2);white-space:nowrap}\n.seg button .i{--is:16px}\n.seg.wide{width:100%;box-sizing:border-box}.seg.wide button{flex:1}\n:is(.seg,.studio-switch)>button:is(.on,[aria-pressed=true],[aria-selected=true]),.pc .pill[aria-pressed=true],.design-root button.live-chip[aria-pressed=true]{background:var(--cp-accent)!important;border-color:transparent!important;color:var(--cp-ink)!important}\n:is(.seg,.studio-switch)>button:is(.on,[aria-pressed=true],[aria-selected=true]) .i{color:var(--cp-ink)}\n:is(.tabs,.dk-seg,.health-seg,.cc-tabs,.en-cost-tabs)>button:is(.on,[aria-pressed=true],[aria-selected=true]),.icons button.on,.tile.on{background:var(--cp-on-bg)!important;border-color:var(--cp-on-line)!important;color:var(--cp-accent-text,var(--cp-accent))}\n:where(.hp){position:relative}.hp>button{position:relative;z-index:1;transition:color .18s ease}\n.hp>button:is(.on,[aria-pressed=true],[aria-selected=true]){background:none!important;border-color:transparent!important;box-shadow:none!important}.seg.hp>button.bg-emerald-400{background:transparent!important}\n.hp>.vpill{position:absolute;left:0;top:0;box-sizing:border-box;pointer-events:none;background:var(--cp-on-bg);box-shadow:inset 0 0 0 1px var(--cp-on-line);transition:transform .32s cubic-bezier(.3,.8,.3,1),width .32s cubic-bezier(.3,.8,.3,1),height .32s cubic-bezier(.3,.8,.3,1)}\n:is(.seg,.studio-switch)>.vpill{background:var(--cp-accent);box-shadow:none}\n.hp:has(>button:is(.on,[aria-pressed=true],[aria-selected=true]):disabled)>.vpill{opacity:.5}\n@media (prefers-reduced-motion:reduce){.hp>.vpill{transition:none}}\n.design-root button.bg-emerald-400,.supplied-costs button.bg-emerald-400{background-color:var(--cp-accent)!important;border-color:transparent!important;color:var(--cp-ink)!important}\n.design-root #master-power-icon.bg-emerald-400{background-color:var(--cp-accent)!important;color:var(--cp-ink)!important}\n.design-root button.bg-emerald-400 :is(span,i,svg,ha-icon),.supplied-costs button.bg-emerald-400 :is(span,i,svg,ha-icon){color:inherit!important}\n.tile .tk,.pc .ptk{flex:none;position:relative;width:20px;height:20px;border-radius:50%;border:1.5px solid var(--cp-off-line);box-sizing:border-box;transition:background-color .2s ease,border-color .2s ease}\n.tile .tk::after,.pc .ptk::after{content:\"\";position:absolute;left:5.5px;top:2.5px;width:4px;height:8px;border:solid var(--cp-ink);border-width:0 2px 2px 0;transform:rotate(45deg);clip-path:inset(0 100% 100% 0);transition:clip-path .28s ease-out}\n.tile.on .tk,.pc .ptile:has(input:checked) .ptk{background:var(--cp-accent);border-color:transparent}\n.tile.on .tk::after,.pc .ptile:has(input:checked) .ptk::after{clip-path:inset(0);transition-delay:.06s}\n.cp-block{box-sizing:border-box;border:1px solid var(--cp-off-line);border-radius:var(--cp-block-r);padding:var(--cp-block-p);background:var(--cp-block-bg)}\n.cp-item{box-sizing:border-box;border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);padding:var(--cp-item-p);background:var(--cp-off-bg)}\n@media (prefers-reduced-motion:reduce){.tile .tk,.pc .ptk,.tile .tk::after,.pc .ptk::after{transition:none}.sw::after,.dk-sw::after,.pcsw>i::after,.preview-click-toggle input::after,.design-root label>input.peer+div::after{transition:none!important}}\n.page-head{display:flex;align-items:center;gap:12px;min-width:0;margin:0 0 12px;padding:0 2px}\n.ph-icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:50%;background:var(--cp-accent);color:var(--cp-ink);box-shadow:0 0 10px rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.15)}\n.ph-icon ha-icon{--mdc-icon-size:20px;color:inherit}\n.ph-text{min-width:0}\n.ph-title{margin:0;font-size:16px;font-weight:700;line-height:1.25;letter-spacing:-.01em;color:var(--ds-fg,var(--primary-text-color,inherit));overflow-wrap:anywhere}\n.ph-sub{margin:2px 0 0;font-size:11px;line-height:1.4;color:var(--ds-fg2,var(--cp-muted-text,var(--secondary-text-color,inherit)));overflow-wrap:anywhere}\n.cp-empty{box-sizing:border-box;grid-column:1/-1;margin:0;padding:24px 16px;border:1px dashed var(--cp-off-line);border-radius:var(--cp-item-r);text-align:center;color:var(--ds-fg2,var(--cp-muted-text,var(--secondary-text-color,inherit)));font-size:13px;line-height:1.6}\n:host{--chart-line-w:2.5px;--chart-grid-dash:3 4;--chart-grid-opacity:.55;--chart-axis-size:10px;--chart-axis-curve:11px;--chart-area:.10;--chart-tip-r:10px;--chart-tip-pad:5px 10px;--chart-tip-size:11.5px;--chart-accent:light-dark(color-mix(in srgb,rgb(var(--ds-ac,var(--ds-ok,52,211,153))) 55%,var(--primary-text-color,currentColor)),rgb(var(--ds-ac,var(--ds-ok,52,211,153))))}"/*ui:end*/;
const VARS = `
  --ds-r: 16px; --ds-tr: 16px; --ctl-r: var(--cp-ctl-r); --ctl-pill: 999px; --ctl-cta: 16px; /*tokens:begin*/--ds-ok: 52,211,153; --ds-warn: 250,204,21; --ds-warnlock: 249,115,22; --ds-bad: 248,113,113; --ds-info: 121,173,255; --ds-ok-sp: 52 211 153; --ds-warn-sp: 250 204 21; --ds-warnlock-sp: 249 115 22; --ds-bad-sp: 248 113 113; --ds-info-sp: 121 173 255; --ds-ac: 52,211,153; --ds-ac-sp: 52 211 153; --ds-ac-ink: 11,21,16; --ds-ac-rot: 0deg; --ds-ac-sat: 1;/*tokens:end*/ --ds-ev: var(--ds-ok); --ds-fu: var(--ds-ok);
  /*cp:begin*/--cp-ink-keep:100%;--cp-accent-keep:100%;--cp-muted-keep:100%;--cp-track-mix:49%;--cp-edge-keep:100%;--cp-accent:rgb(var(--ds-ac,var(--ds-ok,52,211,153)));--cp-on-bg:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12);--cp-on-line:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.45);--cp-off-bg:rgba(var(--rgb-primary-text-color,255,255,255),.04);--cp-off-line:var(--divider-color,rgba(127,127,127,.25));--cp-on-edge:color-mix(in srgb,rgb(var(--ds-ac,var(--ds-ok,52,211,153))) var(--cp-edge-keep,100%),var(--primary-text-color,currentColor));--cp-accent-text:color-mix(in srgb,rgb(var(--ds-ac,var(--ds-ok,52,211,153))) var(--cp-accent-keep,100%),var(--primary-text-color,currentColor));--cp-muted-text:color-mix(in srgb,var(--secondary-text-color,currentColor) var(--cp-muted-keep,100%),var(--primary-text-color,currentColor));--cp-track:color-mix(in srgb,var(--primary-text-color,#fff) var(--cp-track-mix,49%),transparent);--cp-figure:var(--primary-text-color);--cp-ink:rgb(var(--ds-ac-ink,16,21,18));--cp-sw-knob:var(--primary-text-color,#fff);--cp-sw-knob-on:var(--cp-ink);--pc-charge:45,212,170;--pc-climate:96,165,250;--pc-heat:251,146,60;--pc-security:129,161,234;--pc-finance:167,139,250;--pc-service:236,138,96;--pc-neutral:148,163,184;--pc-health:52,211,153;--series-drive:light-dark(#2457c5,#82acff);--series-trip:light-dark(#8a3fb0,#c792ea);--series-parked:light-dark(#768391,#8693a5);--series-fuel:light-dark(#6d3fd1,#b79cff);--series-free:light-dark(#087f5b,#34e5a4);--series-paid:light-dark(#2457c5,#82acff);--series-unpriced:light-dark(#a85a06,#ffcb66);--series-missing:light-dark(#7b848e,#7d8590);--cp-scrim:rgba(0,0,0,.6);--cp-shadow:0 24px 60px rgba(0,0,0,.5);--cp-sw-w:44px;--cp-sw-h:24px;--cp-sw-k:20px;--cp-block-r:20px;--cp-block-p:16px;--cp-block-bg:var(--ha-card-background,var(--card-background-color,#1c1c1e));--cp-item-r:14px;--cp-item-p:12px;--cp-ctl-h:44px;--cp-ctl-r:12px;--cp-x:32px;--cp-sheet-r:26px;--cp-sheet-p:16px;/*cp:end*/
  --ds-fg: var(--primary-text-color, #fff); --ds-fg2: color-mix(in srgb, var(--primary-text-color, #fff) 72%, transparent);
  --ds-line: rgba(var(--rgb-primary-text-color, 255,255,255), .12); --ds-soft: rgba(var(--rgb-primary-text-color, 255,255,255), .06);
  --ds-card: var(--ha-card-background, var(--card-background-color, #202226));
`;

const CSS = `
:host { display:block; }
ha-card { ${VARS}
  position: relative; overflow: hidden; padding: 14px; border-radius: 20px; display: flex; flex-direction: column; gap: 16px;
  font-variant-numeric: tabular-nums;
  background: radial-gradient(90% 60% at 0% 0%, rgba(var(--ds-ev), .10), transparent 60%),
    radial-gradient(90% 60% at 100% 0%, rgba(var(--ds-fu), .08), transparent 60%),
    var(--ha-card-background, var(--card-background-color, #1c1c1c)); }
ha-card[data-pad="half"] { padding:7px; gap:12px; }
ha-card[data-pad="none"] { padding:0 0 3px; gap:8px; --ds-tr: 17px; } /* tiles sit 3px from every edge; 17px keeps their corners concentric with the 20px card */
ha-card[data-pad="none"] > :not(.hero):not(.sheet) { margin-inline:3px; }
ha-card[data-pad="none"] .stats { gap:8px; }
ha-card[data-pad="none"] > .hero { border-radius:0; }
ha-card[data-ppad="half"] .sheet { padding:5px; } ha-card[data-ppad="half"] .box { padding:8px 7px 6px; }
ha-card[data-ppad="none"] .sheet { padding:0; } ha-card[data-ppad="none"] .box { padding:8px 4px 4px; border-radius:24px 24px 0 0; border-inline:0; border-bottom:0; }
@media (min-width:640px) { ha-card[data-ppad="none"] .box { padding-bottom:12px; border-radius:var(--cp-sheet-r); border:1px solid var(--ds-line); } }
${BASE_CSS}
/*@include styles/card-vehicle.css*/
/*@include styles/card-actions.css*/
/*@include styles/card-location.css*/
${TRIPS_CSS}
/*@include styles/card-departure.css*/
/*@include styles/card-valet.css*/
/*@include styles/card-xmas.css*/
/*@include styles/card-costumes.css*/
/*@include styles/card-tiles.css*/
${energyTileCss()}/*@include styles/card-tile-details.css*/
/*@include styles/card-vehicle-sheet.css*/
.ipi { position:relative; width:100%; aspect-ratio: ${INT_SIZE.w} / ${INT_SIZE.h}; flex:none; }
/*@include styles/card-sheet-controls.css*/
/* Information */
/* the information strip (Precision Cockpit): styles/info-tiles.css */
.tile:focus-visible, .total:focus-visible { outline: 2px solid rgb(var(--ds-info)); outline-offset: 2px; }
/*@include styles/info-tiles.css*/
/*@include styles/card-status.css*/
/*@include styles/card-dialogs.css*/
/*@include styles/statistics.css*/
/*@include styles/card-dialog-content.css*/
${LOADER_CSS}
/*@include styles/card-action-rows.css*/
${SHARED_CSS}${CONTROLS_CSS}${KIT_CSS}${POPUP_CSS}${maintenanceCss()}/*lightwindow:begin*/ha-card[data-scheme=light] .box{--ds-ok:4,120,87;--ds-ok-sp:4 120 87;--ds-warn:146,84,0;--ds-warn-sp:146 84 0;--ds-warnlock:178,70,8;--ds-warnlock-sp:178 70 8;--ds-bad:190,32,46;--ds-bad-sp:190 32 46;--ds-info:37,88,200;--ds-info-sp:37 88 200;--pc-charge:13,148,118;--pc-climate:37,99,235;--pc-heat:204,92,16;--pc-security:67,97,190;--pc-finance:109,77,220;--pc-service:190,90,50;--pc-neutral:90,100,115;--pc-health:16,150,100;}ha-card[data-scheme=light][data-ac=green] .box{--ds-ac:4,120,87;--ds-ac-sp:4 120 87;--cost-ac:4 120 87;--ds-ac-ink:255,255,255;--cp-accent:rgb(var(--ds-ac,var(--ds-ok,52,211,153)));--cp-on-bg:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12);--cp-on-line:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.45);--cp-on-edge:color-mix(in srgb,rgb(var(--ds-ac,var(--ds-ok,52,211,153))) var(--cp-edge-keep,100%),var(--primary-text-color,currentColor));--cp-accent-text:color-mix(in srgb,rgb(var(--ds-ac,var(--ds-ok,52,211,153))) var(--cp-accent-keep,100%),var(--primary-text-color,currentColor));--cp-ink:rgb(var(--ds-ac-ink,16,21,18));--cp-sw-knob-on:var(--cp-ink);}/*lightwindow:end*/
`;

const SETTINGS_CSS = `
.hero img[data-n="charging"], .hero img[data-n="charging_unlocked"], .hero img[data-n="complete"] { filter: hue-rotate(var(--ds-ac-rot, 0deg)) saturate(var(--ds-ac-sat, 1)); }
.csw { display:flex; gap:14px; flex-wrap:wrap; padding:6px 2px 10px; } .csw button { flex:none; width:46px; height:36px; min-width:46px; border-radius:8px; padding:0; border:2px solid var(--ds-line); cursor:pointer; box-shadow: inset 0 0 0 2px rgba(0,0,0,.28); } .csw button.on { border-color: rgb(var(--ds-info)); box-shadow: 0 0 0 3px rgba(var(--ds-info), .4), inset 0 0 0 2px rgba(0,0,0,.28); }
:host { display:block; ${VARS} color: var(--ds-fg); }
${BASE_CSS}
/*@include styles/settings.css*/
${SHARED_CSS}
`;



/* ───────────────────────── Card ───────────────────────── */
/* The ring is drawn again whenever the card renders. A negative delay tied to the clock keeps every new ring at the phase the previous one had, so the circle flows instead of restarting. */
const ringHtml = () => `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><rect x="2.5" y="2.5" width="95" height="95" rx="47.5" pathLength="100" style="animation-delay:-${((performance.now() / 1000) % 1.2).toFixed(3)}s"/></svg>`;
const REBUILD_KEYS = ["image_path", "images", "name", "prefix", "entities"];
const normPath = (p) => (p ? (p.endsWith("/") ? p : p + "/") : p);

/* Merge: defaults < card YAML < local device settings */
function mergeConfig(yaml, local) {
  const y = { ...(yaml || {}) };
  // compatibility with old versions (v0.1–0.3)
  if (y.diagnostics !== undefined && y.diag === undefined) y.diag = y.diagnostics;
  if (y.button_labels === true) y.button_labels = "status";
  if (y.button_labels === false) y.button_labels = "none";
  if (y.button_layout === "scroll" || y.button_layout === "fit") y.button_layout = "split"; /* these layouts were removed */
  const c = { ...clone(DEFAULTS), ...y, ...(local || {}) };
  /* "capsule" was offered in Card Settings but never implemented: fall back to the classic ring */
  if (!["gauge", "liquid", "rings"].includes(c.energy_ui)) c.energy_ui = "ring";
  c.info_order = [...new Set([...(Array.isArray(c.info_order)?c.info_order:[]), ...INFO_IDS])].filter(id=>INFO_IDS.includes(id));
  /* Wrong types from the YAML (e.g. a list that became text) must not "crash" the card: whatever does not match the default's type takes the default */
  for (const [k, d] of Object.entries(DEFAULTS)) {
    const v = c[k];
    if (Array.isArray(d)) { if (!Array.isArray(v)) c[k] = clone(d); }
    else if (typeof d === "string") { if (typeof v !== "string") c[k] = d; }
    else if (typeof d === "number") { c[k] = typeof v === "boolean" || v === null || v === "" || !Number.isFinite(Number(v)) ? d : Number(v); }
    else if (d === null) { if (k === "diag" && Array.isArray(v)) c[k] = v.filter((id) => typeof id === "string"); else if (v !== null && v !== undefined && typeof v !== "string" && typeof v !== "number") c[k] = null; }
  }
  /* Card and popup margins: the highest-priority valid choice wins; an invalid higher-priority value never erases a valid lower-priority one. */
  for (const k of ["card_padding", "popup_padding"]) { const order = [(local || {})[k], y[k], DEFAULTS[k]]; c[k] = order.find((v) => SPACING_CHOICES.includes(v)) || spacingChoice(DEFAULTS[k]); }
  for (const [k, [lo, hi]] of Object.entries(NUM_RANGE)) c[k] = Math.min(hi, Math.max(lo, Number(c[k]))); /* out-of-range values from YAML or code */
  for (const k of ["images", "entities"]) if (c[k] && typeof c[k] !== "object") c[k] = {};
  for (const k of ["image_path"]) if (c[k] !== null && typeof c[k] !== "string") c[k] = null;
  const obj = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
  c.images = { ...obj((yaml || {}).images), ...obj((local || {}).images) };
  c.entities = { ...obj((yaml || {}).entities), ...obj((local || {}).entities) };
  c.confirm = Array.isArray(c.confirm) ? c.confirm : DEFAULTS.confirm;
  const fix = (arr, all) => {
    const a = uniq((Array.isArray(arr) ? arr : []).filter((x) => all.includes(x)));
    return [...a, ...all.filter((x) => !a.includes(x))];
  };
  if (Array.isArray(c.order) && !c.order.includes("valet")) { const o = [...c.order], at = o.indexOf("actions"); o.splice(at < 0 ? o.length : at + 1, 0, "valet"); c.order = o; } /* a profile saved before Valet existed keeps the line right under the buttons */
  c.order = fix(c.order, SECTIONS);
  const named = [(local || {}).buttons, y.buttons].find(Array.isArray) || []; /* the buttons the saved list knows */
  c.buttons = fix(c.buttons, BUTTON_IDS);
  c.hidden = (c.hidden || []).filter((x) => SECTIONS.includes(x));
  c.buttons_hidden = uniq([...(c.buttons_hidden || []).filter((x) => BUTTON_IDS.includes(x)), ...OPTIONAL_BUTTONS.filter((x) => !named.includes(x))]);
  c.top_buttons = fix(c.top_buttons, TOP_BTN_IDS);
  c.top_buttons_hidden = (c.top_buttons_hidden || []).filter((x) => TOP_BTN_IDS.includes(x));
  return c;
}

/* the ring painted on the floor, the same in all four photos, in their own pixels (1182x832). Each edge was fitted to the photos on its own
   (centre x, centre y, radius x, radius y), so the perspective is exact: the dark groove, then the inner and the outer edge of the white band. */
const SKY_RING = { groove: [590.5, 628, 487.8, 85.5], inner: [590.2, 630.4, 505.7, 89.1], outer: [590.3, 631.7, 515.5, 91.4] };
/* the ring lights up with the lock state (colour and visibility from data-lock on the hero). The spill is a gradient, not a CSS blur: iOS Safari does
   not blur shapes inside an SVG. */
const RING_SPILL = [[0, .1], [.45, .12], [.62, .22], [.7, .42], [.735, .68], [.75, .76], [.765, .64], [.8, .36], [.87, .11], [.94, .03], [1, 0]]; /* .75 = the middle of the white band */
const skyRing = (ph) => {
  const { groove, inner, outer } = SKY_RING, mix = (k) => inner.map((v, i) => v + (outer[i] - v) * k), mid = mix(.5);
  const el = ([x, y, a, b]) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0z`, band = (c, a, b) => `<path class="${c}" fill-rule="evenodd" d="${el(a)}${el(b)}"/>`;
  const stops = RING_SPILL.map(([o, a]) => `<stop offset="${o}" stop-opacity="${a}"/>`).join("");
  return `<svg class="lkring" viewBox="0 0 1182 832" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><radialGradient id="lkg-${ph}">${stops}</radialGradient></defs><ellipse cx="${mid[0]}" cy="${mid[1]}" rx="${mid[2] / .75}" ry="${mid[3] / .75}" fill="url(#lkg-${ph})"/>${band("rim", groove, inner)}${band("line", inner, outer)}${band("core", mix(.3), mix(.7))}</svg>`;
};
/* Car View background by time of day: one photo per phase (images/sky/sky_<phase>.jpg), a building with a marked circle for the car. */
const SKY_PH = ["morning", "afternoon", "evening", "night"];

/*@include ui/road-scene.js*/
/* Feature components that update after each card render. The order is fixed here, not by file order; a module registers its
   component once with registerCardComponent({ id, update(card), mount?(card), destroy?(card) }). update runs after every _render
   call, also when the base render stops early at its signature check; mount runs on connect, destroy (in reverse order) on disconnect. */
const CARD_COMPONENT_ORDER = ["design", "charge-prompt", "refuel", "charge-curve", "charge-cost", "location", "trips", "departure", "valet", "xmas", "costumes"];
const CARD_COMPONENTS = new Map();
function registerCardComponent(component) {
  if (!CARD_COMPONENT_ORDER.includes(component.id)) throw new Error("Unknown card component: " + component.id);
  if (CARD_COMPONENTS.has(component.id)) throw new Error("Card component registered twice: " + component.id);
  CARD_COMPONENTS.set(component.id, component);
}
function runCardComponents(card, phase) {
  const ids = phase === "destroy" ? [...CARD_COMPONENT_ORDER].reverse() : CARD_COMPONENT_ORDER;
  for (const id of ids) CARD_COMPONENTS.get(id)?.[phase]?.(card);
}

/* The three ways to show the charge at the charger. Choices saved with earlier names keep working. */
function chargeStyle(v) { const k = ({ line: "above", text: "above", big: "above", ring: "above", progress: "above", tag: "beside", panel: "split" })[v] || v; return ["above", "beside", "split", "icons"].includes(k) ? k : "split"; }
/* What the car image says while the cable is in: charging, complete, waiting for the charge plan, or paused. Charging information only, no battery level. */
/* The time left names the level it runs to whenever that is not 100 %. */
const leftLine = (left, pct) => (pct < 100 ? T("{0}% in {1}", pct, left) : T("{0} left", left)), leftLabel = (pct) => (pct < 100 ? T("Until {0}%", pct) : T("Remaining"));
function chargeInfo(d) {
  const info = (tone, head, subs, chip, left, right, rows) => ({ tone, head, sub: subs.filter(Boolean).join(" · "), chip, left, right, rows: (rows || []).filter((r) => r[1]) });
  const plugged = [d.typ, T("Plugged in")];
  if (d.charging) {
    if (!d.cur && !d.rem && !d.typ) return null;
    return info("ac", d.cur || T("Charging now"), [d.rem ? leftLine(d.rem, d.goal) : "", d.typ], d.typ, d.cur ? [d.cur, T("Current")] : null, d.rem ? [d.rem, leftLabel(d.goal)] : null, [["bolt", d.cur], ["timer", d.rem && d.goal < 100 ? leftLine(d.rem, d.goal) : d.rem], ["plug", d.typ]]);
  }
  const state = (tone, word, note) => info(tone, word, [note, note ? "" : d.typ, note ? "" : T("Plugged in")], "", [word, T("Charging")], d.typ ? plugged : null, [[word === T("Complete") ? "check" : "poweroff", word], ["plug", note || plugged.filter(Boolean).join(" · ")]]) /* split: the word stands once, beside the charger */;
  if (d.complete) return state("ok", T("Complete"), d.limit ? T("Charge limit reached") : T("Ready to unplug"));
  if (d.plan) {
    const end = d.plan.full ? T("Until full") : d.plan.end;
    return info("ac", T("Starts {0}", d.plan.start), [T("Charge plan"), d.plan.full ? end : end ? T("until {0}", end) : ""], T("Charge plan"), [d.plan.start, T("Starts")], end ? [end, d.plan.full ? "" : T("Ends")] : null, [["plan", T("Starts {0}", d.plan.start)], ["timer", d.plan.full ? end : end ? T("until {0}", end) : ""]]);
  }
  return state("warn", T("Paused"), "");
}
function chargeBoxHtml(style, i) {
  const pair = (cls, p) => p ? `<span class="${cls}"><b>${esc(p[0])}</b><small>${esc(p[1])}</small></span>` : "";
  if (style === "icons") return i.rows.map((r) => `<span class="ir">${ico(r[0])}${esc(r[1])}</span>`).join("");
  if (style === "split") return `${i.chip ? `<span class="u">${esc(i.chip)}</span>` : ""}${pair("l", i.left)}${pair("r", i.right)}`;
  return `<b>${esc(i.head)}</b><small>${esc(i.sub)}</small>`;
}
class DeepalS05Card extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }); I18N.watch(this.shadowRoot); UI.slide(this.shadowRoot);
    /* touch (bound once, the shadowRoot outlives _build): the click that follows pointerup "lands" on the just-opened window and closed it immediately; we swallow it */
    this.shadowRoot.addEventListener("click", (e) => { if (Date.now() < (this._noClickUntil || 0)) { e.stopPropagation(); e.preventDefault(); } }, true);
    this._pending = {}; this._flashes = {}; this._opt = {}; this._last = {};
    this._toastState = null; this._confirm = null; this._numSheet = null; this._diagSheet = false; this._lockSheet = false; this._lockAsk = null; this._enSheet = false; this._enEl = null; this._nfSheet = false; this._nfEl = null; this._nfAct = null; this._pcSheet = false; this._pcEl = null; this._pcAct = null; this._planSheet = false; this._depSheet = false; this._valetSheet = false; this._chargingPart = null; this._pcStyle = undefined; this._stSheet = null; this._statsPart = null;
    this._sig = null; this._built = false;
    this._heroMap = false; /* Hero Map: true shows the map in the hero instead of the vehicle. Temporary UI state, never saved. */
  }

  static getStubConfig() { return { type: `custom:${TAG}`, prefix: "s05" }; }
  static getConfigElement() { return document.createElement(EDITOR_TAG); }

  setConfig(config) {
    if (!config) throw new Error("Missing config");
    this._yaml = config;
    this._local = onlySettings(lsRead(this._lsKey()));
    this._c = mergeConfig(config, this._local);
    this._last = lsRead(`deepal-s05-last:${this._c.prefix}`) || {};
    this._built = false; this._sig = null; this._remoteLoaded = false; this._cvReset();
    if (this._hass) this._render();
  }
  _devName() {
    const c = this._c, h = this._hass; if (!c || !h || c.name || !h.entities || !h.devices) return null;
    for (const k of ["lock.doors", "sensor.battery_level", "sensor.remaining_range"]) { const e = h.entities[this._id(k)], d = e && e.device_id && h.devices[e.device_id]; const n = d && (d.name_by_user || d.name); if (n) return String(n); }
    return null;
  }
  set hass(hass) {
    this.style.colorScheme=hass?.themes?.darkMode===false?"light":"dark";
    this._hass = hass;
    this._applyAccent(this._c);
    this._syncLang();
    if (this._c && !this._remoteLoaded && hass && typeof hass.callWS === "function") { this._remoteLoaded = true; this._loadRemote(); }
    if (this._c) { this._render(); }
  }
  _syncLang() {
    const l = this._hass?.locale?.language || this._hass?.language || "en"; /* always the Home Assistant language: one language for every card */
    if (this._wantLang === l) return; /* each card asks once per change: two cards with different languages must not keep re-asking each other (that froze HA) */
    this._wantLang = l; I18N.request(l);
  }
  connectedCallback() {
    I18N.subs.add(this); I18N.watch(this.shadowRoot);
    if (!this._onKey) this._onKey = (e) => this._key(e);
    document.addEventListener("keydown", this._onKey, true);
    if (!this._onVis) this._onVis = () => { if (!document.hidden) this._helloFrom = Date.now() + 5000; }; /* what changed while the page was away is not news */
    document.addEventListener("visibilitychange", this._onVis); this._helloWas = null; this._helloDue = 0;
    if (Object.values(this._winS || {}).some((w) => w.q.length)) this._winKick(); /* a window glide stopped by disconnectedCallback resumes instead of freezing until the next sensor reading */
    if (!this._skyTick) this._skyTick = setInterval(() => { this._tickAge(); if (this._sigLit && this._sigOld()) { this._sigLit = false; this._force(); } if (this._el && this._c && (["auto", "neon"].includes(this._c.hero_sky) || this._skyP?.startsWith("road-"))) this._skySet(this._el.hero.dataset.style === "carview"); }, 30000); /* the day phase changes even without another update */
    if (window.IntersectionObserver && !this._io) { this._io = new IntersectionObserver(([e]) => { if (this._el && this._el.card) this._el.card.classList.toggle("off", !e.isIntersecting); }); this._io.observe(this); }
    if (this._el) this._scSoon(); /* a card that returns to the page measures its strips again */
    this._climateGlow?.back(); runCardComponents(this, "mount");
  }
  /* Order and visibility of the small buttons at the top right (bell, view, refresh) */
  _applyTop() {
    const el = this._el, c = this._c; if (!el) return;
    const m = { diag: el.dgb, bell: el.nfbell, view: el.vtg, refresh: el.rfs };
    c.top_buttons.forEach((id, i) => { const b = m[id]; if (!b) return; b.style.order = String(i); b.toggleAttribute("data-uh", c.top_buttons_hidden.includes(id)); });
  }

  /* Hero aspect ratio: base (image / Car View / setting) + "air" above and below (hero_space), % of the width. The car and effects stay in the bottom box (.hbox) with the base ratio, so they move down without their positions breaking. */
  _applyAspect() {
    const el = this._el && this._el.hero, c = this._c; if (!el || !c) return;
    const sp = HERO_SPACE[c.hero_space] || HERO_SPACE.standard, hx = sp[0] / 100, fx = sp[1] / 100;
    const base = c.image_aspect ? String(c.image_aspect) : (el.dataset.auto || "16 / 9"); /* same hero height in Car View and in Photos */
    const q = base.split("/").map((x) => parseFloat(x)); let r = q.length > 1 ? q[0] / q[1] : q[0]; if (!(r > 0.2 && r < 8)) r = 16 / 9;
    el.style.setProperty("--ds-bgd", hx + fx ? "block" : "none"); el.style.setProperty("--ds-ar0", String(+r.toFixed(5))); el.style.setProperty("--ds-hx", String(hx)); el.style.setProperty("--ds-fx", String(fx));
    el.style.setProperty("--ds-aspect", hx + fx ? String(+(1 / (1 / r + hx + fx)).toFixed(5)) : (q.length > 1 && q[0] > 0 && q[1] > 0 ? base : String(r)));
  }

  disconnectedCallback() {
    runCardComponents(this, "destroy");
    const en = this._enEl; this._enEl = null; en?.energyCleanup?.();
    clearTimeout(this._pendTick); cancelAnimationFrame(this._scRaf); this._scRaf = 0; cancelAnimationFrame(this._winRaf); this._winRaf = 0;
    for (const a of [this._el && this._el.actions]) if (a && a._scRO) { a._scRO.disconnect(); a._scRO = null; }
    infoTilesDestroy(this._el && this._el.info);
    for (const image of this.shadowRoot.querySelectorAll("img")) { clearTimeout(image._retryTimer); image._retryTimer = null; }
    clearInterval(this._skyTick); this._skyTick = 0; this._notifications?.destroy();
    this._ctGone = true; { const w = this._ctWin; this._ctWin = null; try { w?.close?.(); } catch (_) { /* the card must never be blocked by the window */ } }
    for (const p of Object.values(this._pending || {})) clearTimeout(p.timer); this._pending = {}; for (const f of Object.values(this._flashes || {})) clearTimeout(f.timer); this._flashes = {}; this.__climate?.destroy(); this._climateGlow?.destroy(); for (const e of Object.values(this._sigHold || {})) clearTimeout(e.timer); this._sigHold = {};
    /* timers that concern only the screen (not the saving ones) */
    for (const t of ["_toastTimer", "_confirmTimer", "_optTimer"]) clearTimeout(this[t]);
    this._toastState = null; if (this._confirm) { this._confirm = null; this._tpend = undefined; }
    clearTimeout(this._helloT); for (const box of [this._el?.cva, this._el?.cvt]) box?.classList.remove("hello"); if (this._onVis) document.removeEventListener("visibilitychange", this._onVis);
    I18N.subs.delete(this); if (this._onKey) document.removeEventListener("keydown", this._onKey, true); if (this._io) { this._io.disconnect(); this._io = null; } }
  getCardSize() { return 9; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  /* ───── settings (saved on the device) ───── */
  _lsKey() { return `deepal-s05-card:${(this._yaml && this._yaml.prefix) || DEFAULTS.prefix}`; }
  _patch(p) {
    if ("hero_view" in p) { this._hview = null; lsWrite(`deepal-s05-view:${this._c.prefix}`, null); } /* the choice in the settings applies again over the device's button */
    this._local = { ...(this._local || {}), ...p }; this._lrev = (this._lrev || 0) + 1; /* a local change: an older answer from the server must not overwrite it */
    lsWrite(this._lsKey(), this._local); this._saveYaml();
    const rebuild = Object.keys(p).some((k) => REBUILD_KEYS.includes(k));
    if (["hero_style", "car_color", "iso_wheels"].some((k) => k in p)) this._cvReset();
    this._c = mergeConfig(this._yaml, this._local);
    if (rebuild) this._built = false;
    this._force();
  }

  /* ───── saving to the dashboard YAML (shared settings everywhere) ───── */
  _saveYaml() {
    clearTimeout(this._yT);
    this._yT = setTimeout(() => this._doSaveYaml(), 1200);
  }
  async _doSaveYaml() {
    if (this._ySaving) { this._yAgain = true; return; }
    const hass = this._hass; if (!hass || typeof hass.callWS !== "function" || !this._yaml) return;
    this._ySaving = true;
    const snap = this._local || {};
    try {
      if (hass.user && hass.user.is_admin === false) throw new Error("not admin");
      const seg = location.pathname.split("/")[1] || "lovelace", urlPath = seg === "lovelace" ? null : seg;
      const cfg = await hass.callWS({ type: "lovelace/config", url_path: urlPath, force: true });
      const found = [], visit = (o) => { if (Array.isArray(o)) o.forEach(visit); else if (o && typeof o === "object") { if (o.type === `custom:${TAG}`) found.push(o); Object.values(o).forEach(visit); } };
      visit(cfg);
      const px = this._yaml.prefix || DEFAULTS.prefix, mine = found.filter((f) => (f.prefix || DEFAULTS.prefix) === px);
      const target = mine.find((f) => JSON.stringify(f) === JSON.stringify(this._yaml)) || (mine.length === 1 ? mine[0] : null);
      if (!target) throw new Error("card not found");
      Object.assign(target, snap);
      await hass.callWS({ type: "lovelace/config/save", url_path: urlPath, config: cfg });
      this._yaml = { ...target };
      for (const k of Object.keys(snap)) if (JSON.stringify((this._local || {})[k]) === JSON.stringify(snap[k])) delete this._local[k];
      lsWrite(this._lsKey(), Object.keys(this._local || {}).length ? this._local : null);
      this._c = mergeConfig(this._yaml, this._local);
      this._yamlErr = false;
      this._saveRemote();
    } catch (err) {
      this._saveRemote();
      if (!this._yamlErr) { this._yamlErr = true; this._toast("Couldn’t save to the dashboard (needs an admin and a UI-editable dashboard). Saved to your account instead.", "error"); }
    }
    this._ySaving = false;
    if (this._yAgain) { this._yAgain = false; this._saveYaml(); }
  }

  /* ───── saving to the HA account (frontend user data) → same settings on all devices ───── */
  _rkey() { return `deepal_s05_card_${(this._yaml && this._yaml.prefix) || DEFAULTS.prefix}`; }
  async _loadRemote() {
    try {
      const rev0 = this._lrev || 0;
      const r = await this._hass.callWS({ type: "frontend/get_user_data", key: this._rkey() });
      if ((this._lrev || 0) !== rev0) return; /* the user changed a setting while loading: keep the newer local value */
      const v = r && r.value ? onlySettings(r.value) : null;
      if (v && typeof v === "object" && Object.keys(v).length) {
        if (JSON.stringify(v) !== JSON.stringify(this._local || {})) {
          this._local = v; lsWrite(this._lsKey(), v);
          this._c = mergeConfig(this._yaml, this._local); this._built = false; this._force();
        }
        this._saveYaml(); // moving old settings to the YAML
      } else if (this._local && Object.keys(this._local).length) {
        // the account/YAML is the truth: we delete old local device settings
        this._local = {}; lsWrite(this._lsKey(), null); this._c = mergeConfig(this._yaml, {}); this._built = false; this._force();
      }
    } catch (_) { this._remoteErr = true; }
  }
  _saveRemote() {
    clearTimeout(this._rT);
    this._rPending = true;
    this._rT = setTimeout(async () => {
      if (this._rSaving) return;
      this._rSaving = true;
      try {
        while (this._rPending) {
          const hass = this._hass;
          if (!hass || typeof hass.callWS !== "function") break;
          this._rPending = false;
          try {
            const value = JSON.parse(JSON.stringify(this._local || {}));
            await hass.callWS({ type: "frontend/set_user_data", key: this._rkey(), value });
            this._remoteErr = false;
          } catch (_) {
            if (!this._remoteErr) { this._remoteErr = true; this._toast("Settings could not be saved to HA — they only apply on this device", "error"); }
          }
        }
      } finally { this._rSaving = false; }
    }, 500);
  }

  /* ───── helpers ───── */
  _id(key) {
    return resolveId(this._hass, this._c, key);
  }
  _obj(key) { return this._hass?.states?.[this._id(key)]; }
  _s(key) { const o = this._obj(key); return !o || BAD.includes(o.state) ? null : o.state; }
  _is(key, v) { return this._s(key) === v; }
  /* Levels/ranges: the vehicle API sometimes sends 0 or unavailable for a moment. We do not show it; we keep the last good value until the next good sync
     (0 accepted only if the previous value was already very low) */
  _n(key) {
    const v = this._reading(key);
    return v !== null && RANGE_KEYS.includes(key) ? v * this._units().from(this._obj(key)?.attributes?.unit_of_measurement) : v;
  }
  _reading(key) {
    const s = this._s(key), raw = s === null ? null : parseFloat(s), v = Number.isFinite(raw) ? raw : null;
    if (!LEVEL_KEYS.includes(key)) return v;
    const good = this._last[key], bad = v === null || (v === 0 && good !== undefined && good > 5);
    if (bad) return good !== undefined ? good : v;
    if (v !== null && good !== v) { this._last[key] = v; lsWrite(`deepal-s05-last:${this._c.prefix}`, this._last); }
    return v;
  }
  _unit(key) { return RANGE_KEYS.includes(key) ? this._units().d : this._obj(key)?.attributes?.unit_of_measurement || ""; }
  /* the car counts in the unit of its odometer (formatters.js haUnits) */
  _units() { return haUnits(this._hass, this._unit("sensor.total_odometer")); }
  _eobj(id) { return this._hass?.states?.[id]; }
  /* last known value (when the sensor becomes unavailable) */
  _nl(key) {
    const n = this._n(key);
    if (n !== null) {
      if (this._last[key] !== n) { this._last[key] = n; lsWrite(`deepal-s05-last:${this._c.prefix}`, this._last); }
      return { v: n, stale: false };
    }
    return this._last[key] !== undefined ? { v: this._last[key], stale: true } : { v: null, stale: false };
  }
  _allKeys() { return [...OTHER_KEYS, "binary_sensor.rear_fog_lamp", ...OPEN_ITEMS.map((x) => x[0]), ...DIAG.map((x) => x[0]), ...INFO_IDS.map((i) => INFO_ITEMS[i][0]), ...TIRES.map((t) => `binary_sensor.${t.id}_tire_alarm`)]; }
  _signature() {
    const st = this._allKeys().map((k) => this._obj(k)?.state ?? "∅").join("|");
    const ms = JSON.stringify(this._compMaintenance || null);
    const cu = [...(this._c.info_custom || [])].map((x) => this._eobj(x.entity)?.state ?? "∅").join("|");
    return [st, cu, ms, Math.floor(Date.now() / 60000), Object.keys(this._pending).join(","),
      Object.entries(this._flashes).map(([k, v]) => k + v.type).join(","), this._confirm ? this._confirm.id + !!this._confirm.expired : "", String(this._lockAsk), SHEETS.map((k) => (k === "_stSheet" ? this[k] : k === "_numSheet" ? this[k]?.id : !!this[k])).join(), String(this._heroMap), locSig(this._hass, this._c), (this._obj("switch.charge_schedule") || {}).state, (this._obj("time.charge_schedule_start") || {}).state, (this._obj("time.charge_schedule_end") || {}).state, this._planSheet ? this._charging().planMark() : "",
      JSON.stringify(this._c), JSON.stringify(this._opt), String(this._tpend), String(this._moreOpen), String(this._imgOpen), String((this._tgt() || {}).state), String(this._view), JSON.stringify((this._hass && this._hass.locale) || null), String((this._obj("lock.doors") || {}).last_changed), this._toastState ? this._toastState.msg : ""].join("#");
  }
  _force() { this._sig = null; if (this._hass && this._c) this._render(); }
  _diagAvail() { return DIAG.filter((d) => this._obj(d[0])); }
  _diagItems() {
    /* every warning the car reports; an older choice of some of them (`diag`) has no effect */
    const mk = (label, icon, ent, on, na, sev) => ({ label, icon, ent, on, na, st: on ? sev : na ? "na" : "ok" });
    const items = this._diagAvail().map((d) => mk(d[1], d[2], this._id(d[0]), this._is(d[0], "on"), this._s(d[0]) === null, d[3] === "r" ? "bad" : "warn"));
    return items;
  }
  /* "Diagnostics" popup: all sensors, split into problems / unavailable / OK */
  _diagHtml() {
    const it = this._diagItems(), rank = { bad: 0, warn: 1, na: 2, ok: 3 };
    const bad = it.filter((x) => x.st === "bad" || x.st === "warn").sort((a, b) => rank[a.st] - rank[b.st]), na = it.filter((x) => x.st === "na"), ok = it.filter((x) => x.st === "ok");
    const stTxt = { bad: "Problem", warn: "Warning", na: "Unavailable", ok: "OK" };
    const row = (d) => `<button class="dgrow ${d.st}" data-ent="${esc(d.ent)}" title="${esc(d.label)}">${icoBadge(d.icon)}<span><b>${esc(d.label)}</b><small>${esc(T(stTxt[d.st]))}</small></span></button>`;
    const sec = (title, arr, cls) => arr.length ? `<h4 class="dgh ${cls}">${esc(T(title))} <em>${arr.length}</em></h4><div class="dglist ${cls}">${arr.map(row).join("")}</div>` : "";
    /* OK: we gather all the tyres into one tile; the list stays closed until the user asks for it */
    const tyres = ok.filter((x) => x.icon === "tirealert"), oth = tyres.length > 1 ? ok.filter((x) => x.icon !== "tirealert") : ok;
    const okTiles = oth.map(row).join("") + (tyres.length > 1 ? `<button class="dgrow ok" data-ent="${esc(tyres[0].ent)}">${icoBadge("tirealert")}<span><b>${esc(T("Tyres"))}</b><small>${esc(T("{0} OK", tyres.length))}</small></span></button>` : "");
    const open = !!this._dgOk, okSec = ok.length ? `<button class="dgtog ok" data-dg-ok aria-expanded="${open}">${ico(open ? "chevu" : "chevd")}<span>${esc(T("OK"))}</span><em>${ok.length}</em></button>${open ? `<div class="dglist ok">${okTiles}</div>` : ""}` : "";
    const sev = bad.some((x) => x.st === "bad") ? "bad" : bad.length ? "warn" : na.length ? "na" : "ok";
    const prob = bad.filter((x) => x.st === "bad"), caution = bad.filter((x) => x.st !== "bad"); /* a warning is not a problem */
    const cnt = (n, one, many) => n ? T(n === 1 ? one : many, n) : "";
    const head = bad.length ? [cnt(prob.length, "{0} problem", "{0} problems"), cnt(caution.length, "{0} warning", "{0} warnings")].filter(Boolean).join(" · ") : na.length ? T("{0} unavailable", na.length) : T("All OK");
    const sub = [T("{0} sensors", it.length), bad.length && na.length ? T("{0} unavailable", na.length) : ""].filter(Boolean).join(" · ");
    return `${sheetHd("gauge", T("Diagnostics"))}
      ${it.length ? `<div class="dgcard ${sev}"><span class="dgbig">${ico(bad.length ? "alert" : "check")}</span><div><b>${esc(head)}</b><small>${esc(sub)}</small></div></div>` : ""}
      <div class="dgbody">${it.length ? "" : `<p class="hint">${esc(T("The car reports no diagnostic sensors."))}</p>`}${sec("Problems", prob, "bad")}${sec("Warnings", caution, "warn")}${sec("Unavailable", na, "na")}${okSec}</div>`;
  }

  /* ───── vehicle status ───── */
  _vehicle() {
    const unlocked = this._is("lock.doors", "unlocked") || this._is("lock.doors", "unlocking");
    const lights = ["position_lamp", "low_beam", "high_beam"].some((k) => this._is(`binary_sensor.${k}`, "on"));
    const charging = this._is("binary_sensor.charging", "on");
    const plugged = this._is("binary_sensor.charger_plugged", "on");
    const battery = this._n("sensor.battery_level");
    const open = OPEN_ITEMS.filter(([k]) => this._is(k, "on"));
    const blind = OPEN_ITEMS.some(([k]) => this._obj(k) && this._s(k) === null); /* a door/hood/trunk sensor exists but does not report */
    let img;
    if (charging) img = unlocked ? "charging_unlocked" : "charging";
    else if (unlocked) img = lights ? "unlocked_lights" : "unlocked";
    else if (lights) img = "lights";
    else if (plugged && battery !== null && battery >= 100) img = "complete";
    else img = "off";
    return { unlocked, lights, charging, plugged, battery, open, blind, img };
  }
  _scSoon() { /* the render writes the DOM twice; measuring in between would force a layout each time, so measure once, next frame */
    if (this._scRaf) return; this._scRaf = requestAnimationFrame(() => { this._scRaf = 0; if (this._el && this.isConnected) this._scUpd(); });
  }
  _scUpd() {
    /* edge fades for the scrolling action buttons; the information strip lays itself out in infoTilesLayout */
    infoTilesLayout(this._el && this._el.info, this); /* information strip: what is off the edge, long names (companion-info-tiles.js) */
    for (const a of [this._el && this._el.actions]) {
      if (!a) continue;
      if (!a._scBound) { a._scBound = true; a.addEventListener("scroll", () => this._scUpd(), { passive: true }); }
      if (!a._scRO && typeof ResizeObserver === "function") { a._scRO = new ResizeObserver(() => this._scUpd()); a._scRO.observe(a); }
      if (a === this._el.actions) {
        /* scrolling buttons: size the cells so the next button always shows half, instead of a blank edge */
        if (a.classList.contains("scroll") && a.clientWidth) {
          const bs = parseFloat(getComputedStyle(a).getPropertyValue("--bs")) || 52, base = bs + 22, av = a.clientWidth - 4;
          const n = Math.max(1, Math.round((av - base / 2) / (base + 12)));
          const cw = (a.childElementCount > n ? Math.max(bs + 6, (av - n * 12) / (n + .5)) : base).toFixed(1) + "px";
          if (a.style.getPropertyValue("--cw") !== cw) a.style.setProperty("--cw", cw);
        } else if (a.style.getPropertyValue("--cw")) a.style.removeProperty("--cw");
      }
      const r = a.scrollWidth - a.clientWidth - a.scrollLeft > 6, l = a.scrollLeft > 6;
      a.toggleAttribute("data-r", r); a.toggleAttribute("data-l", l);
    }
  }
  _ageMin() { const t = new Date(this._s("sensor.last_updated") || "").getTime(); return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : 0; }
  /* Data age as a short tint badge on the refresh button: 1m, 3m, 1h ... yellow after 2 h, red after 4 h */
  _ageBadge(show) {
    const raw = this._s("sensor.last_updated"), t = new Date(raw || "").getTime();
    if (!show || !raw || !Number.isFinite(t)) return "";
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    const txt = m < 1 ? T("now") : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
    return `<i class="age ${m > 240 ? "bad" : m > 120 ? "warn" : ""}">${esc(txt)}</i>`;
  }
  _tickAge() {
    const a = this._el && this._el.rfs && this._el.rfs.querySelector(".age");
    if (!a) return;
    const t = document.createElement("template"); t.innerHTML = this._ageBadge(true);
    const n = t.content.firstChild;
    if (n && (n.className !== a.className || n.textContent !== a.textContent)) { a.className = n.className; a.textContent = n.textContent; }
  }
  _age() {
    const raw = this._s("sensor.last_updated");
    if (!raw) return "--";
    const t = new Date(raw).getTime();
    if (!Number.isFinite(t)) return "--";
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return T("just now");
    if (m < 60) return T("{0} min ago", m);
    if (m < 1440) return T("{0} h ago", Math.floor(m / 60));
    return T("{0} d ago", Math.floor(m / 1440));
  }
  /* The time left of this charge and the level it ends at (UI.chargeEnd). */
  _chargeLeft(battery, charging, target) {
    const raw = this._s("sensor.remaining_charge_time_h_mm"), end = UI.chargeEnd(battery, charging, raw, target);
    return { pct: end.pct, text: this._fmtLeft(end.pct < 100 ? end.minutes : raw) };
  }
  _fmtLeft(raw) { raw = UI.leftHm(raw); const m = raw && /^(\d+):(\d{1,2})/.exec(raw); return m ? T("{0}h {1}m", +m[1], +m[2]) : raw || ""; }
  _chargeCurrent() {
    const dc = this._n("sensor.dc_charge_current");
    if (dc && dc > 0) return `DC ${Math.round(dc)} ${this._unit("sensor.dc_charge_current") || "A"}`;
    const acKey = this._n("sensor.ac_charge_current") !== null ? "sensor.ac_charge_current" : "sensor.charge_current";
    const ac = this._n(acKey);
    return ac && ac > 0 ? `AC ${Math.round(ac)} ${this._unit(acKey) || "A"}` : "";
  }
  /* Home Assistant resets "last changed" whenever the integration reloads, so the real lock and engine times come from the recorded history: the start of the current run of the same state, ignoring unavailable/unknown gaps. Loaded only when one of them changes. */
  _runStart(rows) {
    const t = (r) => (typeof (r.lu ?? r.lc) === "number" ? (r.lu ?? r.lc) * 1000 : Date.parse(r.last_updated || r.last_changed));
    /* a distance that only changed its unit is the same reading, give or take the rounding: the car was not driven */
    const same = (a, b) => a === b || (a !== null && Math.abs(Number(a) - Number(b)) < 0.05);
    let cur = null, since = NaN;
    for (const r of rows || []) { const st = r.s ?? r.state; if (st === undefined || st === "unavailable" || st === "unknown") continue; if (!same(cur, st)) { cur = st; since = t(r); } }
    return { state: cur, since };
  }
  _lockKick() {
    const lk = this._obj("lock.doors"), en = this._obj("binary_sensor.engine"), od = this._obj("sensor.total_odometer");
    if (!lk || !this._hass) return;
    const key = [lk.state, lk.last_changed, en && en.state, en && en.last_changed, od && od.state].join("|");
    if (key === this._lhKey) return;
    this._lhKey = key;
    const ids = [this._id("lock.doors"), en && this._id("binary_sensor.engine"), od && this._id("sensor.total_odometer")].filter(Boolean), tok = (this._lhTok = (this._lhTok || 0) + 1);
    Promise.resolve(this._hass.callWS({ type: "history/history_during_period", start_time: new Date(Date.now() - 14 * 864e5).toISOString(), end_time: new Date().toISOString(), entity_ids: ids, include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true }))
      .then((res) => { if (tok !== this._lhTok || !this.isConnected) return; const lh = {}; for (const id of ids) lh[id] = this._runStart(res && res[id]); this._lh = lh; this._force(); })
      .catch(() => { this._lhKey = ""; });
  }
  _inUse() { return this._is("binary_sensor.engine", "on") || this._is("sensor.power_status", "on"); }
  /* the vehicle's entities do not exist at all (a wrong prefix); entities without a value, or a Home Assistant that is still starting, are only a lost connection */
  _missing() { const run = this._hass?.config?.state; return !(run && run !== "RUNNING") && !this._obj("binary_sensor.cloud_connection") && !this._obj("lock.doors"); }
  _offline() { const o = this._obj("binary_sensor.cloud_connection"), s = o && o.state; return s === "off" || s === "unavailable"; } /* "unknown" is not offline; a missing entity is not offline */
  _status(v) {
    const cloudOk = this._is("binary_sensor.cloud_connection", "on");
    const left = this._s("sensor.remaining_charge_time_h_mm");
    if (v.open.length) {
      const names = v.open.slice(0, 2).map((x) => x[1]).join(" · ");
      return { icon: "alert", text: "Open", sub: names + (v.open.length > 2 ? ` +${v.open.length - 2}` : ""), rgb: "var(--ds-bad)" };
    }
    const pl = this._pending && this._pending.lock;
    if (pl) { const un = pl.before === "locked"; return { icon: un ? "unlock" : "lock", text: un ? "Unlocking…" : "Locking…", sub: "Waiting for confirmation from the vehicle", rgb: "var(--ds-warn)" }; }
    if (this._missing()) return { icon: "alert", text: "Vehicle not found", sub: "Check the prefix in Card & appearance → Vehicle → Vehicle setup", rgb: "var(--ds-warn)" };
    if (!cloudOk) return { icon: "cloudoff", text: "Offline", sub: T("Last update {0}", this._age()), rgb: "var(--ds-bad)" };
    if (v.charging) return { icon: "bolt", text: "Charging", sub: "", rgb: "var(--ds-ac)" };
    const alerts = this._diagItems().filter((d) => d.on).length, warn = alerts ? T(alerts === 1 ? "{0} warning" : "{0} warnings", alerts) : "";
    if (v.plugged) return { icon: "plug", text: "Charger connected", sub: warn, rgb: "var(--ds-warn)" };
    if (this._inUse()) return { icon: "engine", text: "In use", sub: warn, rgb: "var(--ds-ac)", plain: true, warn, inUse: true }; /* the lock is polled every few minutes and the car may lock itself while driving, so no lock claim while the engine runs */
    if (this._s("lock.doors") === "unlocking") return { icon: "unlock", text: "Unlocking…", sub: warn, rgb: "var(--ds-warnlock)" };
    if (v.unlocked) return { icon: "unlock", text: "Unlocked", sub: warn, rgb: "var(--ds-warnlock)", plain: true, warn, locked: false };
    const ls = this._s("lock.doors"); /* "locked" must be known before the car is shown as locked */
    if (ls === "locking") return { icon: "lock", text: "Locking…", sub: warn, rgb: "var(--ds-warn)" };
    if (ls !== "locked") return { icon: "alert", text: "Unknown state", sub: "The lock is not reporting its state", rgb: "var(--ds-warn)" };
    return { icon: "lock", text: "Locked", sub: warn, rgb: alerts ? "var(--ds-warn)" : "var(--ds-ac)", plain: true, warn, locked: true };
  }

  /* Rolling messages under "Locked / Unlocked" (status_sub setting). Returns [{t, w}] — w: warning */
  _since(ms) { const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d >= 1 ? T("{0} d", d) : h >= 1 ? T("{0} h {1} min", h, m % 60) : T("{0} min", m); }
  _statusMsgs(st, mode) {
    const out = [], lk = this._obj("lock.doors"), lh = this._lh && this._lh[this._id("lock.doors")];
    const lt = lh && lk && lh.state === lk.state && Number.isFinite(lh.since) ? lh.since : lk && Date.parse(lk.last_changed);
    if (st.warn) out.push({ t: st.warn, w: true });
    const F = haFmt(this._hass), stamp = (ms) => (F.dayStart(Date.now()) === F.dayStart(ms) ? F.hm(ms) : F.dm(ms) + " " + F.hm(ms));
    const en = this._obj("binary_sensor.engine"), eh = en && this._lh && this._lh[this._id("binary_sensor.engine")], eT = en && (eh && eh.state === en.state && Number.isFinite(eh.since) ? eh.since : Date.parse(en.last_changed));
    const oh = this._lh && this._lh[this._id("sensor.total_odometer")], od = oh && Number.isFinite(oh.since) ? oh.since : NaN; /* the odometer proves a drive even when the engine sensor missed it */
    const et = en && en.state === "off" ? (Number.isFinite(od) ? Math.max(eT, od) : eT) : Number.isFinite(od) && !en ? od : NaN;
    if (st.inUse) { const on = en && en.state === "on" ? eT : NaN; if (Number.isFinite(on)) out.push({ t: T("Engine on since {0}", stamp(on)) }); }
    else if (st.locked && Number.isFinite(et) && !(et <= lt)) out.push({ t: T("Locked after {0}", stamp(et)) }); /* the lock cannot be caught between two polls, so a car that was driven since the last lock change was locked after the engine stopped */
    else if (Number.isFinite(lt)) out.push({ t: T(st.locked ? "Locked at {0}" : "Unlocked at {0}", stamp(lt)) });
    if (mode === "roll") { if (!st.warn) out.push({ t: this._vehicle().blind ? T("Some sensors are not reporting") : T("All closed") }); return out.slice(0, 2); }
    const pw = this._obj("sensor.power_status"), pt = pw && Date.parse(pw.last_changed);
    if (pw && pw.state !== "on" && pw.state !== "unavailable" && pw.state !== "unknown" && Number.isFinite(pt)) out.push({ t: T("Parked {0}", this._since(Date.now() - pt)) });
    const r = this._n("sensor.remaining_range"); if (r !== null) out.push({ t: T("Range {0} {1}", this._fmtNum(r), this._unit("sensor.remaining_range") || "km") });
    return out.slice(0, 3);
  }

  /* ───── climate ───── */
  _climateIsOn() {
    if (this._s("binary_sensor.climate_on") !== null) return this._is("binary_sensor.climate_on", "on");
    const s = this._s("climate.cabin_climate");
    return s !== null && s !== "off";
  }
  _climateCall(turnOn) { return climateServiceCall(this._obj("climate.cabin_climate"), this._c, turnOn); }

  /* ───── buttons ───── */
  _actions() {
    const lock = this._s("lock.doors"), win = this._s("cover.windows"), trunk = this._s("cover.trunk"), climate = this._s("climate.cabin_climate");
    const climateOn = this._climateIsOn();
    const cCall = climate === null ? null : this._climateCall(!climateOn);
    const tg = (() => { const t = this._tgt(); const n = t ? parseFloat(t.state) : NaN; return Number.isFinite(n) ? n : null; })();
    const openTone = (s) => (s === "closed" ? "" : s === null ? "bad" : "warn");
    const txt = (s, closed, open) => (s === "closed" ? closed : s === "open" ? open : s === null ? "unavailable" : s);
    const all = {
      lock: { on: lock === "locked", icon: lock === "locked" ? "lock" : "unlock", sub: lock === "locked" ? "locked" : lock === "unlocked" ? "unlocked" : lock || "unavailable",
        tone: lock === "locked" ? "ok" : lock === "unlocked" ? "warn" : "bad", disabled: lock === null, watch: "lock.doors", confirm: lock === "locked" ? "unlock" : "lock",
        call: ["lock", lock === "locked" ? "unlock" : "lock", "lock.doors"] },
      windows: { on: win === "open", icon: win === "closed" || win === null ? "windowclosed" : "windowopen", sub: txt(win, "closed", "open"), tone: openTone(win), disabled: win === null,
        watch: "cover.windows", confirm: win === "closed" ? "windows" : null, call: ["cover", "toggle", "cover.windows"] },
      trunk: { on: trunk === "open", icon: trunk === "open" ? "trunkopen" : "trunk", sub: txt(trunk, "closed", "open"), tone: openTone(trunk), disabled: trunk === null, watch: "cover.trunk", confirm: trunk === "closed" ? "trunk" : null,
        call: ["cover", "toggle", "cover.trunk"] },
      climate: { on: climateOn, icon: climateOn ? "snow" : "snowoff", sub: climate === null ? "unavailable" : climateOn ? (tg !== null ? `on · ${this._fmtNum(tg, 1)}°` : "on") : "off", tone: climate === null ? "bad" : "", disabled: climate === null, confirm: "climate",
        watch: this._obj("binary_sensor.climate_on") ? "binary_sensor.climate_on" : "climate.cabin_climate", timeout: 35000, call: cCall,
        unsupported: climateOn ? "This entity has no turn-off command for climate" : "This entity has no turn-on command for climate" },
      precondition: (() => { this._pcFetch(); const p = this._climate.pcInfo || {}, ok = !!(this._hass && this._hass.companionRequest);
        return { on: !!p.active, icon: "precond", tone: p.active ? "ok" : "", pcsheet: true, pulse: !!p.scheduled && !p.active, disabled: !ok,
          sub: !ok ? "unavailable" : p.active ? (p.remaining ? `on · ${Math.ceil(p.remaining / 60)} min` : "on") : p.scheduled ? "scheduled" : "off" }; })(),
      tires: (() => { const s = this._tiresSummary(); return { icon: "tyregauge", ...s, open: "iso" }; })(),
      cabin: (() => { const s = this._cabinSummary(climateOn); return { icon: s.on ? "interioron" : "interior", ...s, open: "climate" }; })(),
      flash: { confirm: "flash", icon: "headlight", sub: "flash", btn: "button.flash_lights", call: ["button", "press", "button.flash_lights"] },
      honk: { confirm: "honk", icon: "horn", sub: "sound signal", btn: "button.honk_horn", call: ["button", "press", "button.honk_horn"] },
      find: { confirm: "find", icon: "find", sub: "locate", btn: "button.flash_lights_and_honk", call: ["button", "press", "button.flash_lights_and_honk"] },
      refresh: { confirm: "refresh", icon: "refresh", sub: this._age(), btn: "button.refresh_vehicle_data", watch: "sensor.last_updated", timeout: 25000, call: ["button", "press", "button.refresh_vehicle_data"] },
      /* Read-only: it opens the Map & Trips window and never sends a command. Shown in every display mode while the feature is on. */
      departure: this._departurePart().button(),
      trips: this._tripsPart().button(),
      valet: this._valetPart().button(),
      location: (() => { const v = locActionView(this._hass, this._c); return { icon: v.icon, sub: v.text, locsheet: true }; })(),
    };
    return [...BUTTON_IDS, "refresh"].map((id) => {
      const a = { id, label: BUTTON_LABELS[id], ...all[id] };
      if (a.btn) {
        const o = this._obj(a.btn);
        if (!o || o.state === "unavailable") { a.disabled = true; a.tone = "bad"; }
      }
      return a;
    });
  }
  _cabinSummary(climateOn) {
    const L = (k) => this._level(k), act = [];
    if (climateOn) act.push("A/C");
    if (L("number.front_left_seat_heating_level") > 0 || L("number.front_right_seat_heating_level") > 0) act.push("heat");
    if (L("number.front_left_seat_ventilation_level") > 0 || L("number.front_right_seat_ventilation_level") > 0) act.push("vent");
    if (L("switch.steering_wheel_heating") > 0) act.push("steering");
    return { on: act.length > 0, sub: act.length ? act.join(" · ") : "interior", tone: "" };
  }
  /* Which seat and wheel comforts are working right now: one small chip per running function, nothing when all are off (the tile stays as it is). */
  /* Climate presentation: source/companion-climate.js. */
  _airTone(v) { climateAirTone([this._el?.dash?.querySelector(".air"), this._el?.pk?.parentNode], this._c, climateCelsius(v, this._hass?.config?.unit_system?.temperature)); this.__climate?.air?.kick(); }
  _seatInd() { return climateSeatIndicator(this._c, (k) => this._level(k)); }
  _tiresSummary() {
    const rs = TIRES.map((t) => this._tire(t)), vals = rs.map((r) => r.bar).filter((x) => x !== null);
    const unit = this._c.tire_unit, num = (v, d, min = d) => haNumber(this._hass, v, d, min) || v.toFixed(d), f = (b) => (unit === "kPa" ? (haNumber(this._hass, Math.round(b * 100), 0, 0) || String(Math.round(b * 100))) : unit === "psi" ? num(b / 0.0689476, 1) : num(b, 2));
    const bad = rs.some((r) => r.alarm), warn = rs.some((r) => r.note);
    return { sub: bad ? "alarm" : warn ? "check pressure" : vals.length ? `${f(Math.min(...vals))} ${unit} min` : "--", tone: bad ? "bad" : warn ? "warn" : "" };
  }
  _onAction(id) {
    const a = this._actions().find((x) => x.id === id);
    if (!a || a.disabled || this._pending[id]) return;
    if (a.pcsheet) { this._pcSheet = true; return this._force(); }
    if (a.depsheet) { if (this._isCompanionPreview) return; this._depSheet = true; return this._force(); }
    if (a.valetsheet) { if (this._isCompanionPreview) return; this._valetSheet = true; return this._force(); }
    if (a.locsheet) return this._locationPart().d.open(); /* Map & Trips, at Now */
    if (a.tripsheet) { if (this._isCompanionPreview) return; this._tripTab = "trips"; this._tripSheet = true; return this._force(); }
    if (a.open) { this._view = a.open; return this._force(); }
    if (!a.call) { this._flash(id, "error"); this._toast(a.unsupported || "The action is not supported", "error"); return; }
    if (a.confirm && this._c.confirm.includes(a.confirm)) {
      return this._ask({ id, key: a.confirm });
    }
    this._run(a);
  }
  /* the final state a command must reach (null = any change counts) */
  _want(a, before) {
    const c = a.call || [], svc = c[1];
    if (a.watch === "binary_sensor.climate_on") return svc === "turn_off" || (svc === "set_hvac_mode" && (c[3] || {}).hvac_mode === "off") ? "off" : "on";
    if (a.watch === "climate.cabin_climate") return svc === "turn_off" || (svc === "set_hvac_mode" && (c[3] || {}).hvac_mode === "off") ? "off" : "!off";
    const W = { lock: "locked", unlock: "unlocked", open_cover: "open", close_cover: "closed" };
    if (W[svc]) return W[svc];
    return svc === "toggle" && (before === "open" || before === "closed") ? (before === "open" ? "closed" : "open") : null;
  }
  async _run(a) {
    const before = a.watch ? this._s(a.watch) ?? this._obj(a.watch)?.state : null;
    if (OWN_OPENING[a.id]) this._opening = { ...this._opening, [a.id]: before !== "open" ? { t: Date.now(), told: false } : null }; /* closing it again ends the explanation */
    this._mark(a, before);
    const me = this._pending[a.id] = { before, watch: a.watch, want: this._want(a, before), t: Date.now(), sent: false }; /* this invocation: a late answer of an older one must not touch the UI */
    this._pending[a.id].timer = setTimeout(() => {
      if (!this._pending[a.id]) return;
      delete this._pending[a.id]; this._flash(a.id, "error"); this._toast("Not confirmed by the vehicle", "error");
    }, a.timeout || 20000);
    this._force();
    const [domain, service, entity, data] = a.call;
    try {
      await this._hass.callService(domain, service, { entity_id: this._id(entity), ...(data || {}) });
    } catch (err) {
      if (this._pending[a.id] !== me) return; /* already timed out or resolved: reported once */
      clearTimeout(me.timer); delete this._pending[a.id]; this._flash(a.id, "error");
      if (this._opening?.[a.id]) this._opening = { ...this._opening, [a.id]: null }; /* it never opened: a later opening is not this press */
      if (this._own?.[a.id]) delete this._own[a.id];
      return this._failToast(err);
    }
    if (this._pending[a.id] !== me) return; /* timed out or already confirmed by the state: no late "sent" message */
    me.sent = true; this._mark(a, before);
    if (!a.watch) { clearTimeout(this._pending[a.id]?.timer); delete this._pending[a.id]; this._flash(a.id, "success"); this._actToast = Date.now(); this._toast(this._sentMsg(a, before), "ok"); }
    else { this._actToast = Date.now(); this._toast(this._sentMsg(a, before), "ok"); }
  }
  _doneMsg(id) {
    const st = (k) => this._s(k);
    switch (id) {
      case "lock": return st("lock.doors") === "locked" ? "Vehicle locked" : "Vehicle unlocked";
      case "windows": return st("cover.windows") === "open" ? "Windows opened" : "Windows closed";
      case "trunk": return st("cover.trunk") === "open" ? "Trunk opened" : "Trunk closed";
      case "climate": return this._climateIsOn() ? "Climate turned on" : "Climate turned off";
      case "refresh": return "Vehicle data refreshed";
      default: return null;
    }
  }
  _sentMsg(a, before) {
    const m = { lock: "Lock command sent", windows: "Windows command sent", trunk: "Trunk command sent", climate: "Climate command sent",
      flash: "Command sent: lights", honk: "Command sent: horn", find: "Command sent: lights + horn", refresh: "Data refresh requested" };
    if (a.id === "lock") return (before ?? this._s("lock.doors")) === "locked" ? "Unlock command sent" : "Lock command sent";
    return m[a.id] || `${a.label}: sent`;
  }
  _resolvePending() {
    for (const [id, p] of Object.entries(this._pending)) {
      if (!p.watch) continue;
      const cur = this._obj(p.watch)?.state;
      if (cur === undefined || cur === p.before || TRANSITIONAL.includes(cur) || BAD.includes(cur) || (p.want && (p.want === "!off" ? cur === "off" : cur !== p.want))) continue;
      clearTimeout(p.timer); delete this._pending[id]; if (this._opening?.[id]) this._opening[id].told = true; this._flash(id, "success");
      if (this._own?.[id]) this._own[id].t = Date.now();
      const msg = this._doneMsg(id); if (msg) { this._actToast = Date.now(); this._toast(msg, "ok"); }
    }
  }
  /* The button of this card whose press explains that this door, window or trunk is open now ("" = nobody pressed here). The four
     window sensors and the trunk sensor change a moment before the button's own entity, or after its waiting time ended. */
  _openedBy(key) {
    return Object.keys(OWN_OPENING).find((id) => OWN_OPENING[id].item.test(key) && Date.now() - (this._opening?.[id]?.t || 0) < OWN_OPENING_MS) || "";
  }
  /* A button was pressed here: for 8 s the change it asked for has the button's own message. Anything else is still announced. */
  _mark(a, before) { this._own = { ...this._own, [a.id]: { t: Date.now(), want: this._want(a, before) } }; }
  _mine(id, now) { const own = this._own?.[id]; return !!own && Date.now() - own.t < 8000 && (!own.want || (own.want === "!off" ? now !== "off" : own.want === now)); }
  /* state changes (e.g. from the app or automatic) → message on the screen */
  _watchChanges(v) {
    const lock = this._s("lock.doors");
    const cur = { lock, climate: this._s("climate.cabin_climate") === null ? null : this._climateIsOn(), charging: v.charging, plugged: v.plugged, open: v.open.map((x) => x[0]) };
    const p = this._prevS; this._prevS = cur;
    if (!p) return;
    let msg = null, type = "ok";
    if (p.lock && cur.lock && p.lock !== cur.lock && !this._mine("lock", cur.lock)) { if (cur.lock === "locked") msg = "Vehicle locked"; else if (cur.lock === "unlocked") { msg = "Vehicle unlocked"; type = "warn"; } }
    else if (p.climate !== null && cur.climate !== null && p.climate !== cur.climate && !this._mine("climate", cur.climate ? "on" : "off")) msg = cur.climate ? "Climate turned on" : "Climate turned off";
    else if (p.charging !== cur.charging) msg = cur.charging ? "Charging started" : "Charging stopped";
    else if (p.plugged !== cur.plugged) msg = cur.plugged ? "Charger connected" : "Charger disconnected";
    else {
      const fresh = v.open.filter((x) => !p.open.includes(x[0])), others = fresh.filter((x) => !this._openedBy(x[0]));
      const late = fresh.map((x) => this._openedBy(x[0])).find((id) => id && !this._pending[id] && !this._opening[id].told); /* while it is pending the button gives its own message; a window that follows later is part of the same press */
      if (others.length) { msg = T("Something was left open: {0}", others.slice(0, 2).map((x) => x[1]).join(", ")); type = "error"; }
      else if (late) { msg = OWN_OPENING[late].done; this._opening[late].told = true; }
    }
    const said = this._actToast;
    if (msg) setTimeout(() => { if (this._actToast === said) this._toast(msg, type); }, 0); /* a button's own message in between counts */
  }
  _flash(id, type) {
    clearTimeout(this._flashes[id]?.timer);
    this._flashes[id] = { type, timer: setTimeout(() => { delete this._flashes[id]; this._force(); }, type === "error" ? 1800 : 1300) };
    this._force();
  }
  /* One notice when the battery reaches the goal while charging. Only after this session saw the battery below the goal, so a reload does not repeat it. */
  _toast(msg, type) {
    clearTimeout(this._toastTimer);
    const ms = ((Number(this._c.toast_duration) > 0 ? Number(this._c.toast_duration) : 5) + (type === "error" ? 3 : 0)) * 1000;
    this._toastState = { msg, type, ms };
    this._toastTimer = setTimeout(() => { this._toastState = null; this._force(); }, ms);
    this._force();
  }
  /* Lock popup: Lock / Unlock switch with the current state highlighted */
  _lockHtml() {
    const p = this._pending.lock, st = this._status(this._vehicle());
    return lockSheetMarkup({ state: this._s("lock.doors"), pending: !!p, statusText: st.text, statusSub: p ? "" : this._statusMsgs(st, "roll").map((m) => m.t).join(" · "), ask: this._lockAsk, late: this._lockLate });
  }
  /* Writes a sheet whose markup is made in one piece, only when it changed or another sheet used the box meanwhile, so a
     refresh of the card keeps keyboard focus and the scroll position. Returns true when it wrote. */
  _boxHtml(html) {
    const box = this._el.box;
    if (box._html === html && box._first && box.firstElementChild === box._first) return false;
    box.innerHTML = html; box._html = html; box._first = box.firstElementChild;
    return true;
  }
  /* Confirmation window for every command that asks first: header, the question itself in large, one line about that command
     only (what will happen, or the present state of the part it changes), Cancel / Confirm. */
  /* the question names what will happen: the climate button turns it on or off */
  _askText(key) { return key === "climate" ? (this._climateIsOn() ? "Turn off climate?" : "Turn on climate?") : (CONFIRM_TEXT[key] || ["Continue?"])[0]; }
  /* The line under the question. A state is shown only where the command changes it; every other command says what it does. */
  _askSub(key) {
    if (key === "lock" || key === "unlock") return this._statusMsgs(this._status(this._vehicle()), "roll").map((m) => m.t).join(" · ");
    const v = key === "windows" ? this._s("cover.windows") : key === "trunk" ? this._s("cover.trunk") : key === "climate" ? (this._climateIsOn() ? "on" : "off") : undefined;
    return v === undefined ? T(CONFIRM_TEXT[key][1]) : `${T("Now:")} ${T(v ? stateText(v) : "Unavailable")}`;
  }
  _askHtml(key, o = {}) {
    const q = this._askText(key);
    const icon = o.icon || CONF_ICO[key] || "check", rgb = o.rgb || "var(--ds-ac)";
    if (o.expired) return `${sheetHd(icon, T(CONF_HEAD[key] || "Confirm"))}<div class="lkb w"><div class="lkt">${esc(T("Confirmation expired"))}</div><div class="lks">${esc(T("Nothing was sent. Open it again to confirm."))}</div></div>
      <div class="lksw"><button data-close data-safe>${ico("close")}<span>${esc(T("Close"))}</span></button></div>`;
    const no = o.no || "data-close", yes = o.yes || 'data-sheet="yes"';
    const named = !!CONFIRM_TEXT[key]; /* the user's own button has no question of its own: its name and action are the large text */
    const text = named ? T(q) : o.text, sub = named ? (o.text === undefined ? this._askSub(key) : [o.text, o.sub].filter(Boolean).join(" · ")) : o.sub;
    return `${sheetHd(icon, T(o.head || CONF_HEAD[key] || "Confirm"))}<div class="lkb ${String(rgb).includes("warn") ? "w" : String(rgb).includes("bad") ? "b" : ""}"><div class="lkt">${esc(text)}</div><div class="lks"${named ? ' id="askq"' : ""}>${esc(sub || "")}</div></div>
      ${named ? "" : `<p class="lkh q" id="askq">${esc(T(q))}</p>`}
      <div class="lksw"><button ${no} data-safe>${ico("close")}<span>${esc(T(o.noText || "Cancel"))}</span></button><button ${yes} class="go">${ico(CONF_ICO[key] || "check")}<span>${esc(T(o.yesText || "Confirm"))}</span></button></div>`;
  }
  /* Charging controls: owned by CompanionCharging (source/companion-charging-controls.js). The card keeps which sheet is
     open (_planSheet), the confirm sheet for Charge anyway (_clAsk) and these adapters for the render, the design module and tests. */
  _charging() {
    if (Object.hasOwn(this, "_chargingPart") && this._chargingPart) return this._chargingPart;
    return this._chargingPart = new CompanionCharging({ obj: (id) => this._obj(id), s: (id) => this._s(id), id: (key) => this._id(key), config: () => this._c,
      hass: () => this._hass, preview: () => this._isCompanionPreview, previewMode: () => this._previewMode, fmtNum: (v, d) => this._fmtNum(v, d),
      toast: (m, t) => this._toast(m, t), failToast: (e) => this._failToast(e), closeSheet: () => this._closeSheet(), force: () => this._force() });
  }
  _planHas() { return this._charging().planHas(); }
  _planOn() { return this._charging().planOn(); }
  _planFull() { return this._charging().planFull(); }
  _planTime(k) { return this._charging().planTime(k); }
  _planVal(on, a, b, full) { return this._charging().planVal(on, a, b, full); }
  _planBtn() { return this._charging().planBtn(); }
  _planAct(b) { return this._charging().planAct(b); }
  _clFetch(force) { return this._charging().clFetch(force); }
  _clDemo() { return this._charging().clDemo(); }
  _clCurrent() { return this._charging().clCurrent(); }
  _clRow(tg) { return this._charging().clRow(tg); }
  _clTile(v) { return this._charging().clTile(v); }
  _clResume() { return this._charging().clResume(); }
  get _planEl() { return this._chargingPart?.planEl || null; }
  get _planDraft() { return this._chargingPart?.draft ?? null; }
  set _planDraft(v) { this._charging().draft = v; }
  get _clInfo() { return this._chargingPart?.clInfo; }
  set _clInfo(v) { this._charging().clInfo = v; }
  get _clAt() { return this._chargingPart?.clAt; }
  set _clAt(v) { this._charging().clAt = v; }
  _lockPick(want) {
    const s = this._s("lock.doors");
    this._lockLate = false;
    if (want === "no") { clearTimeout(this._confirmTimer); this._lockAsk = null; return this._force(); }
    if (want === "yes") { const a = this._actions().find((x) => x.id === "lock"); clearTimeout(this._confirmTimer); this._lockAsk = null; if (a) this._run(a); else this._force(); return; }
    if (this._pending.lock || (want === "lock" && s === "locked") || (want === "unlock" && s === "unlocked") || (s !== "locked" && s !== "unlocked")) return;
    if (this._c.confirm.includes(want)) {
      this._lockAsk = want; this._askClock(() => { if (this._lockAsk) { this._lockAsk = null; this._lockLate = true; } });
      this._force(); this.shadowRoot.querySelector('#box [data-lk="no"]')?.focus({ preventScroll: true }); /* the safe answer first */
      return;
    }
    this._onAction("lock");
  }
  /* Which window is on top: the one answer every other rule reads (render, focus, Escape, swipe, the view behind it). The
     question comes first, so it always sits above the window that asked it. "_view" is the window under these sheets. */
  _topSheet() { return SHEETS.find((k) => this[k]) || null; }
  /* Close all of the card's sheets (the vehicle view under them stays). Explicit on purpose: × , Escape, the backdrop and
     a swipe go through _closeTop, which closes one window. */
  _closeSheet() {
    this._dropConfirm();
    for (const k of SHEETS) this[k] = typeof this[k] === "boolean" ? false : null;
    this._lockAsk = null; this._lockLate = false; this._enEl?.energyCleanup?.(); this._enEl = null; this._nfEl = null; this._nfAct?.destroy(); this._nfAct = null; this._pcEl = null;
    if (this._pcAct) { this._pcAct.destroy(); this._pcAct = null; this._pcFetch(true); }
    this._chargingPart?.closePlan(); this._statsPart?.close(); this._powerPart?.close(); this._force();
  }
  _popupBox() { return !this._el ? null : this._topSheet() ? this._el.box : this._view ? this._el.vbox : null; }
  /* What closing this window would lose: a changed charge plan, a changed departure or a number that was not set. */
  _unsaved(top) {
    if (top === "_planSheet") return this._chargingPart?.planUnsaved() ? { icon: "plan", head: "Charge plan", text: T("Charge plan") } : null;
    if (top === "_depSheet") return this._departure?.unsaved() ? { icon: "timer", head: "Departure", text: T("Departure") } : null;
    if (top === "_valetSheet") return null;
    if (top !== "_numSheet" || this._numSheet.draft === undefined) return null;
    const m = this._numModel(); return !m.off && m.draft !== m.cur ? { icon: "sliders", head: "Choose value", text: m.withUnit(m.draft) } : null;
  }
  /* Close the topmost window only: a question gives way to the window that asked it, a sheet to the view under it. */
  _closeTop(sure = false) {
    const top = this._topSheet(), lost = sure ? null : this._unsaved(top);
    /* no time limit on this question: nothing is sent whatever the answer, and an old one still means the same */
    if (lost) { this._confirm = { key: "discard", leave: true, show: { ...lost, sub: T("Your changes are not saved."), rgb: "var(--ds-warn)", noText: "No", yesText: "Yes" } }; return this._force(); }
    if (top === "_confirm" && SHEETS.some((k) => k !== "_confirm" && this[k])) { this._dropConfirm(); return this._force(); }
    if (top === "_tripOne" && this._tripSheet) { this._tripOne = null; return this._force(); } /* one trip goes back to the list it came from */
    if (top === "_depSheet" && this._planSheet) { this._depSheet = false; return this._force(); } /* back to the charge plan it was opened from */
    if (top) return this._closeSheet();
    if (this._view) { this._view = null; this._force(); }
  }
  /* One question before a command. It stays answerable for CONFIRM_MS, so a question left open can never be answered by a
     stray tap much later; when the time is over it says so and nothing has been sent. */
  _ask(question) {
    this._confirm = question;
    this._askClock(() => { if (!this._confirm) return; if (this._confirm.temp !== undefined) this._tpend = undefined; this._confirm = { ...this._confirm, expired: true }; });
    return this._force();
  }
  _askClock(expire) { clearTimeout(this._confirmTimer); this._confirmTimer = setTimeout(() => { expire(); this._force(); if (this._confirm?.expired) this._el?.box.querySelector(".lksw [data-safe]")?.focus({ preventScroll: true }); }, CONFIRM_MS); }
  _dropConfirm() { clearTimeout(this._confirmTimer); if (this._confirm?.temp !== undefined) this._tpend = undefined; this._confirm = null; }
  _key(e) {
    const at = (e.composedPath?.() || []).find((n) => n instanceof Element && n.localName === this.localName);
    if (at && at !== this) return; /* the focus is in another card: its keys are its own */
    /* inside the card's shadow root e.target is retargeted to this element, so read the real node from the path;
       getRootNode() keeps a document-level listener from acting on another card's tiles */
    const hit = e.composedPath?.()[0] || e.target;
    if ((e.key === "Enter" || e.key === " ") && hit instanceof Element && hit.getRootNode() === this.shadowRoot
        && !hit.closest("button,a,input,select,textarea,[role=switch]")) {
      const t = hit.closest("[data-ent],[data-open],[data-plan],[data-cl-tile],[data-ms]");
      if (t) {
        e.preventDefault();
        if ((t.hasAttribute("data-plan") || t.hasAttribute("data-cl-tile") || t.hasAttribute("data-ms")) && !t.hasAttribute("data-ent")) t.click(); /* the plan and charger-limit tiles have their own click handlers */
        else this._tap(t);                                                        /* energy / view / info tiles open in _tap */
        return;
      }
    }
    const box = this._popupBox(); if (!box || box.querySelector("dialog[open]")) return; /* a question dialog has its own keys */
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return this._closeTop(); }
    if (e.key !== "Tab") return;
    const f = [...box.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null || x.getClientRects().length);
    if (!f.length) return;
    const act = this.shadowRoot.activeElement, i = f.indexOf(act);
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
  }
  /* Keyboard focus follows the top window: a new window starts on its first control (a question on its safe answer), and
     closing one returns to the control that opened it, inside the window under it or on the card. */
  _focusSync() {
    const now = this._topSheet() || (this._view ? "_view" : null), stack = this._openers || (this._openers = []);
    if (now === (this._focusAt || null)) return;
    this._focusAt = now;
    const at = stack.findIndex((x) => x.key === now);
    const back = now === null ? stack[0] : at >= 0 ? stack[at + 1] : null;
    if (now === null) stack.length = 0; else if (at >= 0) stack.length = at + 1;
    if (now && at < 0) {
      const a = this.shadowRoot.activeElement;
      stack.push({ key: now, sel: a ? (a.parentElement?.id === "itrack" ? `#itrack > :nth-child(${[...a.parentElement.children].indexOf(a) + 1})` : a.dataset.id ? `[data-id="${a.dataset.id}"]` : a.dataset.more !== undefined ? "[data-more]" : a.id ? `#${a.id}` : a.getAttribute("class") ? `.${(c => typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(c) : c)(a.getAttribute("class").split(" ")[0])}` : null) : null });
      requestAnimationFrame(() => { const b = this._popupBox(); if (!b || this._focusAt !== now) return; const t = b.querySelector("[data-safe]") || b.querySelector(".go") || b.querySelector(".x") || b.querySelector("button"); if (t) t.focus({ preventScroll: true }); });
    } else if (back?.sel) {
      requestAnimationFrame(() => { if (this._focusAt !== now) return; let t = null; try { t = (now ? this._popupBox() : this.shadowRoot).querySelector(back.sel); } catch (_) {} if (t && !t.disabled) t.focus({ preventScroll: true }); });
    }
  }
  /* Card-level notifications: owned by CompanionNotificationCard (source/companion-notification-card.js). */
  _notificationPart() {
    if (Object.hasOwn(this, "_notifications") && this._notifications) return this._notifications;
    return this._notifications = new CompanionNotificationCard({ el: () => this._el, config: () => this._c, hass: () => this._hass, connected: () => this.isConnected,
      preview: () => !!this._isCompanionPreview, sheetOpen: () => !!this._nfSheet });
  }
  _paintNotificationLink() { this._notificationPart().paint(); } /* adapter: design mount and settings changes repaint the bell */
  /* Settings live in the Companion dashboard (admins only); the card just links there. */
  /* The preconditioning sheet links to Companion dashboard → Preconditioning (admins only); a section name scrolls to it, e.g. "notifications". */
  _openPreconditionSettings(section) {
    this._closeSheet();
    history.pushState(null, "", "/deepal-companion#preconditioning" + (section ? "/" + section : ""));
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
  /* The limit button on the Energy tile opens the Control Center's own Charge target window right here over the card: the window
     is loaded from companion-control-center.js on demand and is the same code and markup as there (nothing is copied into the
     card). It gets the card in place of the panel: the live settings, this vehicle, the backend request, and the card's own save
     for the limit. Charger Setup, linked from the window, is the only part that leaves the card. The settings preview never opens it. */
  async _openChargeTarget() {
    if (this._isCompanionPreview || this._ctWin) return;
    const card = this, UI = window.__DEEPAL_COMPANION_UI;
    this._ctWin = { loading: true }; this._ctGone = false;
    try {
      const mod = await import(`${SCRIPT_BASE}companion-control-center.js?v=${CARD_VERSION}`);
      const host = {
        get _hass() { return card._hass; }, get config() { return card._c || {}; }, get selected() { return card._companion || {}; }, vehicles: [], queue: Promise.resolve(),
        t: (en, ...a) => UI.t(en, ...a), request: (op, data) => card._hass.companionRequest(op, data || {}),
        patch: (p) => card._patch(p), status: (msg, kind) => card._toast(msg, kind === "error" ? "error" : kind === "success" ? "ok" : undefined),
        navigate: (kind) => { history.pushState(null, "", "/deepal-companion#control-center/" + kind); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); },
        onClose: () => { card._ctWin = null; } };
      if (this._ctGone || !this.isConnected) { this._ctWin = null; return; } /* the card was removed while the window code loaded */
      this._ctWin = mod.mountChargeTarget(host);
    } catch (error) { this._ctWin = null; this._toast(UI.tError ? UI.tError(error?.message) : (error?.message || String(error)), "error"); }
  }
  _openDashboard() {
    history.pushState(null, "", "/deepal-companion");
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }
  async _loadNotifications(d) {
    const gone = () => this._nfEl !== d, h = this._hass;
    const fail = (m) => { if (!gone()) d.innerHTML = `<p class="hint">${esc(T(m))}</p>`; };
    if (h && h.user && h.user.is_admin === false) return fail("Notifications are only available to administrators.");
    try {
      const request = (op, data) => h.companionRequest(op, data);
      const [mod, page] = await Promise.all([import(`${SCRIPT_BASE}notification-activity.js?v=${CARD_VERSION}`), request("notifications_history", { limit: 10 })]);
      if (gone()) return;
      d.innerHTML = ""; const host = document.createElement("div"); d.appendChild(host);
      this._nfAct = mod.mountActivity(host, request, { loaderHtml, loaderCss:LOADER_CSS, format:haFmt, t: T, kit: KIT, compact: true, unread: this._nfOpenUnread || 0, vehicle: String(this._c?.name || "Deepal S05"),
        /* refuellings that wait for their price (backend list of the refuelling strip), with the way to Costs */
        pending: () => (this._isCompanionPreview ? [] : this._compRefuelPrompt?.rows || []).map((row) => ({ id: row.id, time: row.t / 1000, title: T("Refuelling detected"), text: "≈ " + FUEL.fmt(this._hass).litres(row.litres),
          open: () => { this._nfAct?.destroy(); this._nfAct = null; this._nfEl = null; this._nfSheet = false; this._refuelPart().d.openFuelHistory(row.t); } })) }, (m, err) => this._toast(m, err ? "error" : undefined),()=>this._hass);
      this._nfAct.set(page);
    } catch (e) { fail(/Unknown.*operation/i.test((e && e.message) || "") ? "Restart Home Assistant to load notifications, then try again." : "Could not load notifications."); }
  }
  /* Preconditioning state for the card button and the quick line: CompanionClimate.fetch (source/companion-climate.js). */
  _pcFetch(force) { this._climate.fetch(force); }
  /* Tapping the tile while the charger is held stopped asks first; the answer calls charger_limit_resume (see the confirm sheet). In the settings demo nothing is sent. */
  _clAsk() {
    this._ask({ id: "charger_limit", key: "limit_resume", limit: true });
  }
  /* The shared cabin steps and press-and-hold (precondition-controls.js), for windows of the card that need them. */
  _climateControls() { return import(`${SCRIPT_BASE}precondition-controls.js?v=${CARD_VERSION}`); }
  async _loadPrecondition(d) {
    const gone = () => this._pcEl !== d, h = this._hass;
    if (!h || !h.companionRequest) { d.innerHTML = `<p class="hint">${esc(T("Preconditioning needs the Deepal Companion integration."))}</p>`; return; }
    try {
      const mod = await import(`${SCRIPT_BASE}companion-precondition.js?v=${CARD_VERSION}`);
      if (gone()) return;
      d.innerHTML = ""; const host = document.createElement("div"); d.appendChild(host);
      this._pcAct = mod.mountPrecondition(host, { request: (op, data) => h.companionRequest(op, data), t: T, loaderHtml, loaderCss: LOADER_CSS, mode: "quick", onMore: (section) => this._openPreconditionSettings(section),
        admin: !(h.user && h.user.is_admin === false), notify: (m, err) => this._toast(m, err ? "error" : undefined), getHass: () => this._hass });
    } catch (e) { if (!gone()) d.innerHTML = `<p class="hint">${esc(T("Could not load preconditioning."))}</p>`; }
  }
  _vsheetOpen() { const top = this._topSheet(); return !!this._view && (!top || top === "_confirm"); } /* a question keeps the view it came from in sight */

  /* ───── interior: seat levels / steering wheel / temperature ───── */
  _level(key) {
    const o = this._opt[key], now = Date.now();
    const real = key.startsWith("switch.") ? (this._is(key, "on") || this._is("binary_sensor.steering_wheel_heater", "on") ? 1 : 0) : this._n(key) ?? 0;
    if (o && now - o.t < 15000) { if (o.v === real) delete this._opt[key]; else return o.v; }
    return real;
  }
  _setOpt(key, v) {
    this._opt[key] = { v, t: Date.now() };
    clearTimeout(this._optTimer);
    this._optTimer = setTimeout(() => this._force(), 15200);
    this._force();
  }
  async _spot(id) {
    const sp = INT_SPOTS.find((s) => s[0] === id);
    if (!sp) return;
    const key = sp[1], cur = this._level(key);
    try {
      if (key.startsWith("switch.")) {
        this._setOpt(key, cur ? 0 : 1);
        await this._hass.callService("switch", cur ? "turn_off" : "turn_on", { entity_id: this._id(key) });
      } else {
        const max = this._obj(key)?.attributes?.max ?? 3;
        const next = cur >= max ? 0 : cur + 1;
        this._setOpt(key, next);
        await this._hass.callService("number", "set_value", { entity_id: this._id(key), value: next });
      }
    } catch (err) { delete this._opt[key]; this._failToast(err); }
  }
  /* Target temperature, its draft and the field: CompanionClimate (source/companion-climate.js); thin adapters keep the old names. */
  get _climate() { return this.__climate || (this.__climate = new CompanionClimate(this._climateDeps())); }
  _climateDeps() {
    return { hass: () => this._hass, obj: (k) => this._obj(k), entityId: (k) => this._id(k), isOn: () => this._climateIsOn(), el: () => this._el,
      connected: () => this.isConnected, preview: () => ({ companion: !!this._isCompanionPreview, mode: this._previewMode }), force: () => this._force(),
      toast: (m, t) => this._toast(m, t), failToast: (e) => this._failToast(e), askTemp: (v) => this._askTemp(v), needConfirm: () => this._needTempConfirm(),
      airTone: (v) => this._airTone(v), airSeen: () => this._vsheetOpen() && this._view === "climate", config: () => this._c, ask: (question) => this._ask(question), power: () => this._onAction("climate"), pending: () => !!this._pending.climate };
  }
  get _tpend() { return this._climate.tpend; }
  set _tpend(v) { this._climate.tpend = v; }
  _tgt() { return this._climate.target(); }
  /* changing the target while the climate is off turns it on → asks for the same confirmation as power */
  _needTempConfirm() { return !this._climateIsOn() && (this._c.confirm_temp !== false || this._c.confirm.includes("climate")); }
  _failToast(err) { return this._toast(err?.message ? T("Failed: {0}", tError(err.message)) : T("The command failed"), "error"); }
  _askTemp(v) {
    this._ask({ id: "climate", key: "climate_temp", temp: v });
  }
  _applyTemp(v) { return this._climate.applyTemp(v); }
  _tempStep(d) { return this._climate.step(d); }

  /* ───── build ───── */
  _heroSrc(k, idx = 0) {
    const c = this._c, file = c.images[k] || HERO_FILES[k] || DASH_FILES[k];
    if (/^(https?:)?\/\//.test(file) || file.startsWith("/")) return idx === 0 ? file : null;
    const bases = c.image_path ? [normPath(c.image_path)] : [`${SCRIPT_BASE}images/car/`];
    const base = bases[idx];
    return base ? (c.image_path ? base + file : assetUrl(base + file)) : null;
  }
  _layerBase() { return `${SCRIPT_BASE}images/`; }

  /* Layers are not all loaded together: the src is set only when a layer is needed for the first time (e.g. "open door"). DOM writes happen only if something changed. */
  _lazyOn(im, on) {
    this._watchLayerImage(im);
    if (im._on === on) return;
    im._on = on; im.classList.toggle("on", on);
    if (on && !im.getAttribute("src") && im.dataset.src) im.setAttribute("src", im.dataset.src);
  }
  _layerOn(im, [, , fn, op, clip]) {
    const on = !!fn(), o = on && op != null ? String(op) : "", cp = !clip ? "" : on ? clip() : (im._cp || ""); /* a clipped layer keeps its last clip while it fades out: without it the whole red window shows for a moment */
    this._lazyOn(im, on);
    if (im._op !== o) { im._op = o; im.style.opacity = o; }
    if (im._cp !== cp) { im._cp = cp; im.style.clipPath = cp; }
  }
  /* How far a window is open, 0–100, as the sensors say. The opening sensor is used when the vehicle reports it; otherwise the open/closed sensor counts as fully open. */
  _winRaw(p, sd) {
    const id = `sensor.${p}_${sd}_window_opening`, n = this._n(id), bo = this._s(`binary_sensor.${p}_${sd}_window_open`), bin = bo === "on", last = this._winGood || (this._winGood = {});
    if (n !== null && Number.isFinite(n)) return (last[p + "_" + sd] = Math.max(0, Math.min(100, n)));
    /* The sensor sometimes reports "unknown" for a moment between two readings: keep the last reading while the open/closed sensor still agrees with it, or has no value either (the connection dropped) */
    const kept = last[p + "_" + sd];
    if (this._obj(id) && kept != null && (bo === null || bin === (kept > 0))) return kept;
    return bin ? 100 : 0;
  }
  /* How far the drawn glass is open. The sensor only reports now and then, so the glass glides to each new value at a steady speed instead of jumping.
     A new value in the direction it is already going just moves the goal further. A value the other way waits until the move in progress is finished, then starts. */
  _winPct(p, sd) {
    const raw = this._winRaw(p, sd), key = p + "_" + sd, ws = this._winS || (this._winS = {});
    if (this._isCompanionPreview && this._previewMode && this._previewMode !== "live") { delete ws[key]; return raw; } /* a preview demo already moves the windows itself */
    let w = ws[key];
    if (!w) { ws[key] = { cur: raw, raw, q: [] }; return raw; } /* the first value is shown as it is */
    if (w.raw !== raw) { w.raw = raw; this._winPush(w, raw); }
    return w.cur;
  }
  _winPush(w, raw) {
    if (vehicleWinQueue(w, raw, !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches))) this._winKick();
  }
  _winKick() {
    if (this._winRaf) return;
    let last = performance.now();
    const step = (t) => {
      this._winRaf = 0;
      if (!this.isConnected || !this._el) return;
      const dt = Math.max(0, t - last); last = t;
      const moving = vehicleWinAdvance(this._winS, dt);
      for (const [imgs, lay] of [[this._cvtImgs, this._cvtL], [this._cvImgs, this._cvL], [this._isoImgs, this._isoL]]) if (imgs && lay) imgs.forEach((im, i) => { if (lay[i] && /^window_/.test(lay[i][0])) this._layerOn(im, lay[i]); });
      if (moving) this._winRaf = requestAnimationFrame(step);
    };
    this._winRaf = requestAnimationFrame(step);
  }
  /* Share of the glass that is gone (0–1): the rear windows stop at WIN_REAR_TRAVEL */
  _winFrac(p, sd) { return this._winPct(p, sd) / 100 * (p === "rear" ? WIN_REAR_TRAVEL : 1); }
  /* Clip of a window layer (geometry in companion-vehicle-view.js) */
  _winClip(p, sd, door, part, st) {
    const pts = (WIN_ISO[`${p}_${sd}`] || {})[door ? "o" : "c"];
    if (!pts) return "";
    return vehicleWinClip(pts, this._winFrac(p, st || sd), p, sd, part);
  }






  /* Car View layer list [name, folder, condition] in the order of the dec_deepal repo (behind the car → car → in front) */
  /* Car side of the 3/4 view: "driver" shows the car as rendered, "passenger" mirrors it (the passenger doors, windows and signals are then drawn on the near side). "auto" mirrors only while something is open on the passenger side and nothing on the driver side. */
  _mirrorNow() {
    const s = this._c.car_side;
    if (s === "driver") return false;
    if (s === "passenger") return true;
    const o = (sd) => ["front", "rear"].some((p) => this._is(`binary_sensor.${p}_${sd}_door`, "on") || this._winRaw(p, sd) > 0);
    return o("right") && !o("left");
  }
  _ms(sd) { return this._mir ? (sd === "left" ? "right" : "left") : sd; } /* the side whose sensors are drawn on side sd */
  _msId(id) { return this._mir ? id.replace(/([._])(left|right)_/, (m, c, s) => c + (s === "left" ? "right" : "left") + "_") : id; }
  _isoLayers(color, wheels, hero) {
    const out = [];
    const L = (dir, name, fn, op, clip, cls) => { out.push([name, dir, fn, op, clip, cls]); };
    const M = (sd) => hero ? this._ms(sd) : sd; /* only the hero can be mirrored */
    const dk = (p, sd) => `binary_sensor.${p}_${sd}_door`;
    const under = (part) => hero && !!this._costumes?.hides(part); /* the ghost's sheet still lies over it: drawn closed until it is lifted */
    const door = (p, sd) => { const d = () => this._is(dk(p, M(sd)), "on") && !(sd === "left" && under("side")), pc = () => this._winPct(p, M(sd));
      /* Glass in the lower part, red in the opening at the top; the share comes from the window opening sensor */
      for (const [o, suf] of [[false, ""], [true, "_door_open"]]) { L("common", `window_${p}_${sd}_closed${suf}`, () => this._winFrac(p, M(sd)) < 1 && d() === o, null, () => this._winClip(p, sd, o, "glass", M(sd))); L("common", `window_${p}_${sd}_alert${suf}`, () => pc() > 0 && d() === o, null, () => this._winClip(p, sd, o, "open", M(sd))); } L(color, `door_${p}_${sd}_open`, d); L(color, `door_${p}_${sd}_closed`, () => !d()); };
    const trunk = () => this._is("binary_sensor.trunk", "on") && !under("rear"), hood = () => this._is("binary_sensor.hood", "on") && !under("front");
    door("rear", "right"); door("front", "right"); L(color, "trunk_closed", () => !trunk());
    L(color, "base", () => true); if (wheels) L("common", "wheels_" + wheels, () => true);
    L(color, "trunk_open", trunk); L(color, "hood_open", hood); L(color, "hood_closed", () => !hood());
    door("rear", "left"); door("front", "left");
    /* The windows of the far side are hidden behind the car; when open they are drawn red ON TOP of the car, semi-transparent, as if seen through the glass */
    for (const p of ["front", "rear"]) { const d = () => this._is(dk(p, M("right")), "on"), pc = () => this._winPct(p, M("right")); for (const [o, suf] of [[false, ""], [true, "_door_open"]]) L("common", `window_${p}_right_alert${suf}`, () => pc() > 0 && d() === o, FAR_ALERT, () => this._winClip(p, "right", o, "open", M("right"))); }
    const hb = () => this._lampOn("high_beam"), drl = () => this._lampOn("position_lamp");
    L("common", "low_beam_on", () => this._lampOn("low_beam") || hb());
    L("common", "low_beam_on", hb, null, null, "hb"); /* high beam: the same beam, twice as strong */
    /* White position lamp: the triangle always stays on; the white line is off while the turn signal (or hazard) of this side is on, so only the amber flashes on it */
    const sigL = () => this._sigOn(hero && this._mir ? "binary_sensor.right_turn_signal" : "binary_sensor.left_turn_signal");
    L("common", "drl_on_t", drl); L("common", "drl_on_l", () => drl() && !sigL());
    return out;
  }

  /* The door handles of the unlocked car (SVG over the layers); hidden while their door is open */
  /* Mirrored view: only the writing on the number plate is flipped back so it reads correctly (a cut of the base image over the mirrored plate) */
  _plateFix(base) {
    const P = { l: .188, t: .575, w: .0693, h: .036 };
    return `<div class="pl" aria-hidden="true" style="left:${P.l * 100}%;top:${P.t * 100}%;width:${P.w * 100}%;height:${P.h * 100}%;background-image:url(${esc(layerAsset(base))});background-size:${100 / P.w}% ${100 / P.h}%;background-position:${P.l / (1 - P.w) * 100}% ${P.t / (1 - P.h) * 100}%"></div>`;
  }
  _hdlSvg(top) {
    const r = top ? HDL_TOP.map(([k, x, y]) => `<rect data-d="${k}" x="${x - 2}" y="${y - 12}" width="4" height="24" rx="2"/>`) : HDL_ISO.map(([k, x, y, a]) => `<rect data-d="${k}" x="${x - 11}" y="${y - 2}" width="22" height="4" rx="2" transform="rotate(${a} ${x} ${y})"/>`);
    return `<svg class="hdl" viewBox="0 0 750 ${top ? 750 : 500}" aria-hidden="true">${r.join("")}</svg>`;
  }
  _turnSvg(base) {
    const st = (o, a) => `<stop offset="${o}" style="stop-color:rgb(var(--lamp-amber));stop-opacity:${a}"/>`;
    const gr = TURN_ISO.map((t, i) => { const [x1, y1, x2, y2] = t.d.match(/-?[\d.]+/g); return `<linearGradient id="ds-tg${i}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${st(0, .5)}${st(.2, 1)}${st(.8, 1)}${st(1, .5)}</linearGradient>`; }).join("");
    const el = TURN_ISO.map((t, i) => `<g data-t="${t.k}" data-i="${i}"${t.show ? ' style="display:none"' : ""}>${t.haze || ""}<path class="gl" d="${t.d}" stroke="url(#ds-tg${i})"${t.haze ? ' style="stroke-width:4.2"' : ""}/><path class="cr" d="${t.d}" stroke-width="${t.w}" stroke="url(#ds-tg${i})"/></g>`).join("");
    const mk = (f) => { const u = esc(layerAsset(`${base}${f}.webp`)); return `-webkit-mask-image:url(${u});mask-image:url(${u})`; };
    const dc = `<g class="drlc"><path class="dgw" d="M129 224.8 L125.9 236.3"/><path class="dcw" d="M129 224.8 L125.9 236.3"/></g>`; /* white corner lamp of the far side while the position lamp is on */
    return `<div class="tnt" data-mn="${esc(layerAsset(`${base}drl_mask.webp`))}" data-mt="${esc(layerAsset(`${base}drl_mask_tri.webp`))}" style="${mk("drl_mask")}"></div><div class="amb" style="${mk("drl_mask_line")}"></div><svg class="trn" viewBox="0 0 750 500" aria-hidden="true"><defs>${gr}</defs>${dc}${el}</svg>${vehicleIsoLamps("front")}${vehicleHello("front", mk("drl_mask"))}`;
  }
  /* Soft amber haze in the air behind the rear left corner (behind the car, not on the bodywork) while the left turn signal / hazard is on */
  _turnBack() {
    return `<svg class="trn" viewBox="0 0 750 500" aria-hidden="true"><defs><radialGradient id="ds-trg"><stop offset="0" stop-color="rgb(255,170,80)" stop-opacity=".42"/><stop offset=".5" stop-color="rgb(255,150,50)" stop-opacity=".16"/><stop offset="1" stop-color="rgb(255,120,0)" stop-opacity="0"/></radialGradient></defs><g data-t="left"><ellipse cx="655" cy="178" rx="40" ry="24" fill="url(#ds-trg)" transform="rotate(-10 655 178)" style="filter:blur(7px)"/><ellipse cx="653" cy="177.5" rx="18" ry="11" fill="url(#ds-trg)" opacity=".6" style="filter:blur(6px)"/></g></svg>`;
  }
  /* A turn signal is only true while the report is fresh. Ten minutes are two missed polls at the base integration's default of five. */
  _sigOld() {
    if (this._isCompanionPreview && this._previewMode && this._previewMode !== "live") return false;
    const t = Date.parse(this._s("sensor.last_updated") || "");
    return this._offline() || (Number.isFinite(t) && Date.now() - t > 10 * 60000);
  }
  /* Headlamps and the fog lamp in the picture: like the turn signals, never drawn as lit from an old report */
  _lampOn(k) { return this._is("binary_sensor." + k, "on") && !this._sigOld(); }
  /* Turn signal state with a minimum show: every change to "on" gives 4 full blinks, even when the sensor goes off again sooner (the sensor updates slower than the lamp blinks) */
  _sigOn(id) {
    const raw = this._is(id, "on") && !this._sigOld(), h = this._sigHold || (this._sigHold = {}), e = h[id] || (h[id] = { prev: false, until: 0, timer: null }), now = Date.now();
    if (raw && !e.prev) e.until = now + 4 * 700 - 200; /* ends in the dark part of the fourth blink, so no fifth one starts */
    /* the other side is on while this one is off: drop this side's hold at once (both on = hazards keep both) */
    const L = this._msId("binary_sensor.left_turn_signal"), R = this._msId("binary_sensor.right_turn_signal"), oid = id === L ? R : id === R ? L : null;
    if (!raw && oid && this._is(oid, "on")) e.until = 0;
    e.prev = raw;
    if (raw) return true;
    if (now < e.until) { if (!e.timer) e.timer = setTimeout(() => { e.timer = null; this._force(); }, e.until - now + 30); return true; }
    return false;
  }
  _turnSync(box) {
    const L = this._sigOn(this._msId("binary_sensor.left_turn_signal")), R = this._sigOn(this._msId("binary_sensor.right_turn_signal")), D = this._lampOn("position_lamp");
    for (const g of box.querySelectorAll(".trn g[data-t]")) {
      const t = g.dataset.i != null ? TURN_ISO[+g.dataset.i] : null;
      g.classList.toggle("on", g.dataset.t === "left" ? L : R);
      if (t && t.show) { const sh = this._is(this._msId(t.show), "on") ? "" : "none"; if (g.style.display !== sh) g.style.display = sh; }
      if (t && t.dOpen) { const d = this._is(this._msId(t.door), "on") ? t.dOpen : t.d; if (g.dataset.d !== d) { g.dataset.d = d; for (const p of g.querySelectorAll("path")) p.setAttribute("d", d); } }
    }
    const a = box.querySelector(".amb"), tn = box.querySelector(".tnt"), dc = box.querySelector(".drlc");
    if (a) a.classList.toggle("on", L);
    if (tn) { tn.classList.toggle("lit", D); const m = L ? tn.dataset.mt : tn.dataset.mn; if (tn._m !== m) { tn._m = m; tn.style.setProperty("-webkit-mask-image", `url(${m})`); tn.style.setProperty("mask-image", `url(${m})`); } } /* while this side signals, the tint keeps to the triangle */
    if (dc) dc.classList.toggle("lit", D && !R); /* off while its own side signals, like the near white line */
    this._lampSync(box, L, R);
  }
  /* The lamps drawn in code (light on the floor, tail lamps, and in the top view every lamp), and one beat for all that blink in this view */
  _lampSync(box, L, R) {
    const on = (k) => this._is("binary_sensor." + k, "on"), doorL = on("front_left_door"), doorR = on("front_right_door");
    vehicleLampSync(box, vehicleLampTokens({ pos: this._lampOn("position_lamp"), low: this._lampOn("low_beam"), high: this._lampOn("high_beam"), fog: this._lampOn("rear_fog_lamp"), left: L, right: R, trunk: on("trunk"), doorL, doorR, rearL: this._is(this._msId("binary_sensor.rear_left_door"), "on") }));
    const beat = L || R ? [box.id, L, R, this._mir, doorL, doorR].join() : "";
    if (beat !== this._beatKey) this._beatKey = !beat || vehicleSigBeat(box) ? beat : null;
    this._sigLit = L || R || ["position_lamp", "low_beam", "high_beam", "rear_fog_lamp"].some((k) => this._lampOn(k)); /* the half-minute tick puts them out when the report gets old */
  }
  /* Welcome light: only when this card itself sees the lock go from locked to unlocked, now. Not on the first value, after an unknown value,
     after a reconnect or on return to the page. A window over the car is waited for a few seconds; a card out of sight does not play it later. */
  _helloWatch() {
    const o = this._obj("lock.doors"), id = this._id("lock.doors"), s = this._s("lock.doors"), was = this._helloWas, now = Date.now();
    if (this._hass.connected === false) this._helloFrom = now + 5000;
    if (s === "unlocking" && was?.id === id && was.s === "locked") return; /* on the way */
    this._helloWas = { id, s };
    if (s !== "unlocked") this._helloDue = 0;
    else if (was?.id === id && was.s === "locked" && now >= (this._helloFrom || 0) && Math.abs(now - Date.parse(o.last_changed)) < 20000) this._helloDue = now + 10000;
  }
  _helloPlay() {
    if (!this._helloDue) return;
    const el = this._el, over = this._topSheet() || this._view;
    if (over && Date.now() < this._helloDue) return;
    const show = Date.now() < this._helloDue && !document.hidden && !el.card.classList.contains("off") && !this._heroMap && el.hero.dataset.style === "carview" && !(el.cvi.hidden && el.cvt.hidden) && !el.cv.classList.contains("chg") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    this._helloDue = 0;
    if (!show) return;
    clearTimeout(this._helloT); const box = el.cvi.hidden ? el.cvt : el.cva; box.classList.add("hello"); this._helloT = setTimeout(() => box.classList.remove("hello"), 1650);
  }
  _hdlSync(box) {
    for (const r of box.querySelectorAll(".hdl rect")) { const [p, sd] = r.dataset.d.split("_"); r.classList.toggle("off", this._is(`binary_sensor.${p}_${this._ms(sd)}_door`, "on")); }
  }

  /* Top view (vista_planta): layers 750×750 in the order of the dec_deepal repo. All layers that are painted (and the open doors/bonnet/tailgate/windows) are in the car's colour; only the lights are shared. */
  _topLayers(color) {
    const out = [], L = (dir, name, fn, clip) => { out.push([name, dir, fn, null, clip]); };
    const under = () => !!this._costumes?.top && this._costumes.hides("top"); /* the ghost's sheet still lies over the car: all is drawn closed until it is up */
    const hood = () => this._is("binary_sensor.hood", "on") && !under(), trunk = () => this._is("binary_sensor.trunk", "on") && !under();
    L(color, "base", () => true);
    L(color, "hood_closed", () => !hood()); L(color, "hood_open", hood);
    L(color, "trunk_closed", () => !trunk()); L(color, "trunk_open", trunk);
    for (const p of ["front", "rear"]) for (const sd of ["left", "right"]) {
      const d = () => this._is(`binary_sensor.${p}_${sd}_door`, "on") && !under();
      L(color, `door_${p}_${sd}_closed`, () => !d()); L(color, `door_${p}_${sd}_open`, d);
    }
    for (const p of ["front", "rear"]) for (const sd of ["left", "right"]) {
      const d = () => this._is(`binary_sensor.${p}_${sd}_door`, "on"), w = () => this._winPct(p, sd) > 0 && !under();
      L(color, `window_${p}_${sd}_open`, () => w() && !d(), () => vehicleWinTopClip(p, sd, this._winPct(p, sd) / 100)); /* cut to how far the glass is down; with the red of the open window and the door frame in the car's colour */
    }
    L("common", "low_beam_on", () => this._is("binary_sensor.low_beam", "on") || this._is("binary_sensor.high_beam", "on")); /* the high beam alone also lights the road, like the 3/4 view */
    return out;
  }
  /* Which view the hero shows: the device's choice (button) or the default from the settings */
  _heroView() {
    if (this._hview === undefined) this._hview = lsRead(`deepal-s05-view:${this._c.prefix}`) || null;
    return !this._topFail && (this._hview || this._c.hero_view) === "top" ? "top" : "iso";
  }
  _toggleView() {
    this._hview = this._heroView() === "top" ? "iso" : "top";
    lsWrite(`deepal-s05-view:${this._c.prefix}`, this._hview);
    this._force();
  }

  /* Day phase for the background: sun.sun (sun elevation) if present, otherwise the clock */
  _skyPhase() {
    const m = this._c.hero_sky;
    if (m === "neon") return this._neonPhase();
    if (m === "neon-day" || m === "neon-afternoon" || m === "neon-night") return m;
    if (SKY_PH.includes(m)) return m;
    if (m !== "auto") return "";
    const a = this._hass?.states?.["sun.sun"]?.attributes, e = a && a.elevation != null ? Number(a.elevation) : NaN;
    if (!isNaN(e)) return e < -6 ? "night" : e < 8 ? (a.rising ? "morning" : "evening") : a.rising && e < 30 ? "morning" : "afternoon";
    const h = haFmt(this._hass).hour(Date.now());
    return h >= 6 && h < 11 ? "morning" : h >= 11 && h < 17 ? "afternoon" : h >= 17 && h < 20 ? "evening" : "night";
  }
  /* Neon city background: three photos (day, afternoon sunset, night) chosen automatically from the sun, or the clock */
  _neonPhase() {
    const a = this._hass?.states?.["sun.sun"]?.attributes, e = a && a.elevation != null ? Number(a.elevation) : NaN;
    if (!isNaN(e)) return e < -4 ? "neon-night" : !a.rising && e < 20 ? "neon-afternoon" : "neon-day";
    const h = haFmt(this._hass).hour(Date.now());
    return h >= 6 && h < 16 ? "neon-day" : h >= 16 && h < 20 ? "neon-afternoon" : "neon-night";
  }
  _skyImg(ph) { const u = esc(layerAsset(`${this._layerBase()}sky/sky_${ph}.jpg`)); return `<img class="mn sk" src="${u}" alt="" draggable="false" decoding="async" onerror="this.remove()"><img class="mn sk floor" src="${u}" alt="" draggable="false" decoding="async" onerror="this.remove()">${skyRing(ph)}`; }
  _neonImg(ph) { const u = esc(layerAsset(`${this._layerBase()}neon/neon_${ph.slice(5)}.webp`)); return `<img class="bg" src="${u}" alt="" draggable="false" decoding="async" onerror="this.remove()"><img class="mn" src="${u}" alt="" draggable="false" decoding="async" onerror="this.remove()">`; }
  /* The top view stands on a road: night from the sun, or the clock */
  _roadPhase() {
    const a = this._hass?.states?.["sun.sun"]?.attributes, e = a && a.elevation != null ? Number(a.elevation) : NaN;
    if (!isNaN(e)) return e < -6 ? "road-night" : "road-day";
    const h = haFmt(this._hass).hour(Date.now());
    return h >= 6 && h < 20 ? "road-day" : "road-night";
  }
  _skySet(on) {
    const el = this._el.sky; if (!el) return;
    /* top view: the road while the car is on, else the parking bay, with the charger while the cable is in */
    const plugged = () => this._is("binary_sensor.charger_plugged", "on") || this._is("binary_sensor.charging", "on");
    const ph = !on ? "" : this._heroView() !== "top" ? (this._xmasPart().active() ? "xmas" : this._skyPhase()) : plugged() ? "bay-chg" : this._inUse() ? this._roadPhase() : "bay";
    if (this._skyP === ph) return;
    const art = (f) => esc(layerAsset(`${this._layerBase()}top/scene/${f}`));
    this._el.bayover.innerHTML = ph === "bay-chg" ? bayPlug(art("charger.png"), art("plug.png")) : "";
    this._skyP = ph; el.dataset.p = ph; el.innerHTML = !ph ? "" : ph.startsWith("bay") ? bayScene(art("bay.jpg")) : ph.startsWith("road-") ? roadSvg(ph) : ph.startsWith("neon-") ? this._neonImg(ph) : ph === "xmas" ? this._xmasPart().sky() : this._skyImg(ph); this._el.hero.dataset.sky = ph;
    this._costumes?.scene();
  }
  /* "Car View" style hero: 3/4 render with live doors/bonnet/tailgate/windows/lights; when the charger is connected
     (or the car is charging) it switches to the charging scene (the car plugged into a wall charger, images/charge) with its own charging effects. */
  _heroCv(v) {
    const el = this._el, c = this._c, on = c.hero_style === "carview" && !this._cvFail;
    const view = this._heroView(), plug = !!(v.charging || v.plugged) && view !== "top";
    el.hero.dataset.style = on ? "carview" : "photo";
    el.hero.classList.toggle("chgscene", on && plug); /* the charging scene: the charging details sit at the charger */
    el.hero.toggleAttribute("data-lamps", ["position_lamp", "low_beam", "high_beam"].some((k) => this._obj("binary_sensor." + k))); /* a car without lamp sensors keeps the lit night road */
    this._skySet(on && !plug); /* the charging scene has its own studio background */
    el.vtg.hidden = true;
    if (!on) return this._loadPhotos();
    const color = CAR_COLORS.some((x) => x[0] === c.car_color) ? c.car_color : "black", wheels = ["open", "pro"].includes(c.iso_wheels) ? c.iso_wheels : "";
    const root = this._layerBase();
    const sc = (Number(c.image_scale) || 1.2) / 1.2;
    el.hero.style.setProperty("--ds-cvs", String(Math.max(0.5, Math.min(2, sc) * 1.08)));
    el.hero.style.setProperty("--ds-tvs", String(Math.max(0.5, Math.min(1.3, sc * 0.96))));
    el.cv.dataset.v = view; el.cv.classList.toggle("chg", plug);
    /* Only one set of images is visible and updated at a time: charging scene → 3/4 or top. The others stay hidden and are not touched. */
    el.cvi.hidden = !(plug || view === "iso"); el.cvt.hidden = plug || view !== "top";
    el.vtg.hidden = !!this._topFail;
    {
      const top = view === "top", tl = top ? "3/4 view" : "Top view";
      el.vtg.innerHTML = `<i class="vti ${top ? "iso" : "top"}" style="--m:url(${VIEW_ICON[top ? "iso" : "top"]})"></i>`; el.vtg.title = T(tl); el.vtg.setAttribute("aria-label", T(tl));
    }
    if (plug) {
      this._cvbEnsure(root);
      el.cvb.querySelectorAll("img[data-n]").forEach((im) => this._lazyOn(im, true));
    } else if (view === "top") {
      this._mir = false;
      const key = color + "|" + root;
      if (this._cvtKey !== key || !el.cvt.firstChild) {
        this._cvtKey = key; this._cvtL = this._topLayers(color);
        const nb = root + "top/" + color + "/base.webp";
        el.cvt.innerHTML = nfxGround("top", nb) + vehicleTopLamps("back") + vehicleTopHello("back") + this._cvtL.map(([n, d]) => `<img data-n="${n}" data-src="${esc(layerAsset(root + "top/" + d + "/" + n + ".webp"))}" alt="" decoding="async">`).join("") + this._hdlSvg(true) + vehicleTopLamps("front") + vehicleTopHello("front");
        this._cvtImgs = [...el.cvt.querySelectorAll("img")];
        this._cvBaseGuard(el.cvt, true);
        this._cvtFresh = true; this._beatKey = null;
      }
      this._cvtImgs.forEach((im, i) => this._layerOn(im, this._cvtL[i]));
      if (this._cvtFresh) { this._cvtFresh = false; this._cvGate(el.cvt, this._cvtImgs); }
      if (v.unlocked) this._hdlSync(el.cvt);
      this._lampSync(el.cvt, this._sigOn("binary_sensor.left_turn_signal"), this._sigOn("binary_sensor.right_turn_signal"));
    } else {
      const key = color + "|" + wheels + "|" + root;
      this._mir = this._mirrorNow(); el.cva.classList.toggle("flip", this._mir);
      if (this._cvKey !== key || !this._cvImgs || !el.cva.firstChild) {
        this._cvKey = key; this._cvL = this._isoLayers(color, wheels, true);
        const nb = root + "iso/" + color + "/base.webp";
        el.cva.innerHTML = nfxGround("iso", nb) + vehicleIsoLamps("back") + vehicleHello("back") + this._turnBack() + this._cvL.map(([n, d, , , , k]) => `<img data-n="${n}"${k ? ` class="${k}"` : ""} data-src="${esc(layerAsset(root + "iso/" + d + "/" + n + ".webp"))}" alt="" decoding="async">`).join("") + this._plateFix(nb) + nfxLight("iso", nb) + this._hdlSvg(false) + this._turnSvg(root + "iso/common/");
        this._cvImgs = [...el.cva.querySelectorAll("img")];
        this._cvBaseGuard(el.cva);
        this._cvFresh = true; this._beatKey = null; /* new nodes: the blinking lamps are matched again */
      }
      this._cvImgs.forEach((im, i) => this._layerOn(im, this._cvL[i]));
      if (this._cvFresh) { this._cvFresh = false; this._cvGate(el.cva, this._cvImgs); }
      if (v.unlocked) this._hdlSync(el.cva);
      this._turnSync(el.cva);
    }
  }
  /* If the layers are missing (e.g. the images folder was not copied) the hero falls back to the photos. Before deciding for good it retries briefly
     (a temporary network error must not close Car View). If only the top-view image is missing, Car View stays in 3/4 and only the button is hidden. */
  _cvBaseGuard(box, top) {
    const base = box.querySelector('img[data-n="base"]');
    if (!base) return;
    this._watchLayerImage(base, () => {
      try { console.warn(`deepal-s05-card: image could not be loaded ${base.dataset.src}`); } catch (_) {}
      if (top) this._topFail = true; else this._cvFail = true;
      this._force && this._force();
    });
  }
  _watchLayerImage(im, failed) {
    if (failed) im._layerFailed = failed;
    if (im._layerWatched) return;
    im._layerWatched = true;
    let attempts = 0;
    im.addEventListener("load", () => { attempts = 0; clearTimeout(im._retryTimer); im._retryTimer = null; });
    im.addEventListener("error", () => {
      if (im._retryTimer) return;
      const delay = [400, 1200, 3000][attempts++];
      if (delay === undefined) { if (im.isConnected) im._layerFailed?.(); return; }
      im._retryTimer = setTimeout(() => {
        im._retryTimer = null;
        if (!im.isConnected || im._on === false) return;
        const src = im.dataset.src;
        if (src) im.src = src + (src.includes("?") ? "&" : "?") + "retry=" + attempts;
      }, delay);
    });
  }
  _cvGate(box, imgs) { vehicleCvGate(box, imgs); } /* reveal gate: companion-vehicle-view.js */

  /* New image/colour/folder: we retry from the start */
  _cvReset() { this._cvFail = false; this._topFail = false; this._cvKey = this._cvtKey = null; }
  /* The charging scene is built only the first time the charger connects. Layers: the studio background, the car plugged into the
     charger (one transparent picture), and the drawn effects in the same 1344×756 frame: the light sweep (only on the car's own pixels),
     the cable glow with its travelling light, and the charger's light strip in the theme colour. Which effect runs is set by data-fx. */
  _cvbEnsure(root) {
    if (this._cvbRoot === root && this._el.cvb.firstChild) return;
    this._cvbRoot = root;
    const S = CHARGE_SCENE, src = (n) => esc(layerAsset(root + "charge/" + n + ".webp")), cab = (k) => `<path class="${k}" d="${S.cable}"/>`;
    this._el.cvb.innerHTML = `<div class="chs"><img class="chs-bg" data-n="studio" data-src="${src("studio")}" alt="" decoding="async"><img data-n="scene" data-src="${src("scene")}" alt="" decoding="async">
      <svg class="chs-fx" viewBox="0 0 ${S.w} ${S.h}" aria-hidden="true"><defs>
        <filter id="chs-lum"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 2.2 2.2 2.2 0 -.55"/></filter>
        <mask id="chs-carm" maskUnits="userSpaceOnUse" x="0" y="0" width="${S.w}" height="${S.h}"><image href="${src("scene")}" width="${S.w}" height="${S.h}" filter="url(#chs-lum)"/></mask>
        <clipPath id="chs-carc"><path d="${S.car}"/></clipPath>
        <linearGradient id="chs-bandg" class="chs-bandg"><stop offset="0" stop-opacity="0"/><stop offset=".5" stop-opacity=".9"/><stop offset="1" stop-opacity="0"/></linearGradient></defs>
        <g class="chs-sw" clip-path="url(#chs-carc)" mask="url(#chs-carm)"><rect class="chs-band" x="-260" y="150" width="260" height="600" fill="url(#chs-bandg)"/></g>
        <g class="chs-cab">${cab("chs-br")}${cab("chs-brc")}${cab("chs-c chs-c1")}${cab("chs-c chs-c2")}${cab("chs-c chs-c3")}${cab("chs-c chs-c4")}</g>
        <g class="chs-led"><path class="chs-ledbg" d="${S.led}"/><g class="chs-ledl"><path class="chs-ledh" d="${S.led}"/><path class="chs-ledc" d="${S.led}"/></g></g></svg></div>`;
  }
  /* The hero photos load only when needed (not in Car View) */
  _loadPhotos() {
    for (const im of this._el.imgs) if (!im.getAttribute("src")) im.setAttribute("src", im.dataset.src);
  }

  /* 3/4 view: layers in the order of the dec_deepal repo (behind the car → car → in front) */
  _isoRender(v) {
    /* Tyres page: the top-view car (the same images as the hero's top view) with one value box beside each wheel */
    const el = this._el, c = this._c, color = CAR_COLORS.some((x) => x[0] === c.car_color) ? c.car_color : "black";
    const key = "top|" + color, root = this._layerBase();
    if (this._isoKey !== key) {
      this._isoKey = key;
      this._isoL = this._topLayers(color);
      const lines = TIRES.map((t) => `<line data-pin="${t.id}" x1="${t.bx * 7.5}" y1="${t.by * 7.5}" x2="${t.tx * 7.5}" y2="${t.ty * 7.5}"/><circle data-pin="${t.id}" class="halo" cx="${t.tx * 7.5}" cy="${t.ty * 7.5}" r="13"/><circle data-pin="${t.id}" cx="${t.tx * 7.5}" cy="${t.ty * 7.5}" r="6"/>`).join("");
      const pills = TIRES.map((t) => `<div class="tp na" data-t="${t.id}" style="left:${t.bx}%;top:${t.by}%"><div class="n">${esc(T(t.name))}</div><div class="v">--</div><div class="s"></div></div>`).join("");
      el.viso.innerHTML = `<div class="isop"><div class="isoi sq">${this._isoL.map(([n, d]) => `<img data-n="${n}" data-src="${esc(layerAsset(root + "top/" + d + "/" + n + ".webp"))}" alt="" decoding="async">`).join("")}<svg class="tl" viewBox="0 0 750 750" aria-hidden="true">${lines}</svg>${pills}</div></div>`;
      this._isoImgs = [...el.viso.querySelectorAll("img")];
      const base = el.viso.querySelector('img[data-n="base"]');
      el.vmiss.hidden = true;
      if (base) base.addEventListener("error", () => { el.vmiss.hidden = false; const p = el.viso.querySelector(".isop"); if (p) p.classList.add("noimg"); }, { once: true });
    }
    this._isoImgs.forEach((im, i) => this._layerOn(im, this._isoL[i]));
    const notes = [];
    TIRES.forEach((t) => {
      const r = this._tire(t), g = el.viso.querySelector(`.tp[data-t="${t.id}"]`); if (!g) return;
      const st = r.bar === null ? "na" : r.tone === "var(--ds-ok)" ? "ok" : "bad";
      g.className = `tp ${st}`; g.style.opacity = r.stale ? ".7" : "";
      const parts = r.txt.split(" ");
      g.querySelector(".v").innerHTML = `<span>${esc(parts[0])}${r.stale ? "·" : ""}</span>${parts[1] ? `<span class="u">${esc(parts[1])}</span>` : ""}${st === "ok" ? `<span class="check" aria-label="OK">✓</span>` : ""}`;
      g.querySelector(".s").textContent = st === "ok" ? "" : st === "bad" ? `! ${T(r.note || "check pressure")}` : "";
      el.viso.querySelectorAll(`[data-pin="${t.id}"]`).forEach((n) => n.setAttribute("class", `${n.classList.contains("halo") ? "halo " : ""}${n.classList.contains("hid") ? "hid " : ""}${st}`));
      if (r.note) notes.push(`<span><b style="--c:${r.tone}">${esc(T(t.name))}</b>: ${esc(T(r.note))}</span>`);
    });
    const open = v.open.map((x) => x[1]);
    const bits = [...(open.length ? [`<span><b style="--c:var(--ds-bad)">Open:</b> ${esc(open.join(", "))}</span>`] : []), ...notes];
    const hasTy = TIRES.some((t) => this._tire(t).bar !== null);
    if (!bits.length && hasTy) bits.push(`<span><b style="--c:var(--ds-ok)">✓ ${esc(T("All good"))}</b> — ${esc(T("everything closed, pressures OK"))}</span>`);
    el.vextra.innerHTML = bits.length ? `<div class="vline">${bits.join("")}</div>` : ""; el.vextra.hidden = !bits.length;
  }

  _build() {
    const c = this._c;
    this._climate.resetField(); this._isoKey = null; this._cvKey = null; this._cvImgs = null; this._cvtKey = null; this._cvtImgs = null; this._cvbRoot = null; // the hero DOM is rebuilt: the Car View layers must be loaded again
    const lazyPhotos = c.hero_style === "carview"; /* in Car View the hero photos are not loaded */
    const imgs = Object.keys(HERO_FILES).map((k) => `<img data-k="${k}" data-i="0" data-src="${esc(this._heroSrc(k, 0))}"${lazyPhotos ? "" : ` src="${esc(this._heroSrc(k, 0))}"`} alt="" decoding="async">`).join("");
    this.shadowRoot.innerHTML = `
      <style>${CSS}</style>
      <ha-card data-pad="${esc(spacingChoice(c.card_padding))}" data-ppad="${esc(spacingChoice(c.popup_padding))}">
        <div class="hero" id="hero">
          <div class="shade-left"></div><div class="shade-top"></div><div class="shade-bot"></div><div class="vl-post" id="valetpost" role="img" hidden></div>
          <div class="hero-top"><div><div class="title" id="ttl"><span id="nm">${esc(c.name || "Deepal S05")}</span><span class="plate" id="plate"></span></div><div class="total" id="total" role="button" tabindex="0"></div></div>
            <div class="meta" id="meta"><button class="rfs locbtn" id="locbtn" hidden></button><button class="rfs dgb" id="dgb" hidden></button><button class="rfs nfbell" id="nfbell" hidden></button><button class="rfs vtg" id="vtg" hidden></button><button class="rfs" id="rfs" data-id="refresh"></button></div></div>
          <div class="status" id="status"></div>
          <div class="tells" id="tells"></div>
          <div class="sky" id="sky"></div>
          <div class="hbox" id="hbox">
          <div class="stage">${imgs}</div>
          <div class="hcv" id="cv"><div class="cvi" id="cvi"><div class="cva" id="cva"></div><div class="cvb" id="cvb"></div></div><div class="cvt" id="cvt" hidden></div></div>
          <div class="fx fx-handles"><div class="halo"></div><div class="core"></div></div>
          <div class="fxs"><svg viewBox="0 0 500 278" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path class="cb" d="${CHG_D}"/><path class="cf" d="${CHG_D}"/>
            <g class="pt" transform="translate(${CHG_PORT[0]} ${CHG_PORT[1]})"><circle class="pg" r="7"/><circle class="pr" r="5"/><circle class="pr r2" r="5"/></g></svg><img class="sweep" alt="" src=""></div>
            <div class="chgbox" id="chgbox" hidden></div>
          </div>
          <div class="bayover" id="bayover"></div>
          <div class="hmap" id="hmap" hidden>
            <div class="hmap-map" data-loc-map></div><div class="hmap-veil" aria-hidden="true"></div>
            <div class="hmap-info"><span class="hmap-k" data-loc-kicker>${esc(T("Map & Trips"))}</span><b data-loc-name></b><small data-loc-sub></small><small class="hmap-m" data-loc-meta></small></div>
            <button class="hmap-open" data-loc-open type="button" aria-label="${esc(T("Open map"))}" title="${esc(T("Open map"))}">${ico("expand")}</button>
          </div>
          <div class="toast" id="toast" role="status" aria-live="polite"></div>
        </div>
        <div class="actions" id="actions"></div>
        <div class="valet-live" id="valetlive" hidden></div>
        <div class="stats" id="stats"></div>
        <div class="info" id="info"><div class="itrack" id="itrack"></div></div>
        <div class="diag" id="diag"></div>
        <div class="charge" id="charge" hidden></div>
        <button class="foot" id="foot" aria-label="Open Companion settings"><span class="sets">${ico("sliders")}</span></button>
        <div class="sheet" id="vsheet"><div class="box wide" id="vbox" role="dialog" aria-modal="true" aria-labelledby="vtitle">
          <h3 id="vtitle" class="sr">Vehicle</h3>
          <div class="vtop"><div class="seg" id="vtabs"><button data-vv="iso" aria-label="${esc(T("Car View"))}">${ico("carside")}<span class="tx">${esc(T("Car View"))}</span></button><button data-vv="climate" aria-label="${esc(T("Climate"))}">${ico("fan")}<span class="tx">${esc(T("Climate"))}</span></button><button data-vv="seats" aria-label="${esc(T("Seats"))}">${ico("seat")}<span class="tx">${esc(T("Seats"))}</span></button></div><button class="x" data-vclose aria-label="Close">${ico("close")}</button></div>
          <div class="veh" id="veh"><div class="vstack">
            <div class="vgrp" id="vgi"><div class="vcol" id="viso"></div>
            <div class="vmiss" id="vmiss" hidden>${T("Vehicle images not found. Copy the {0} folder next to the card file (Settings → Images).", "<b>images</b>")}</div>
            <div id="vextra"></div></div>
            <div class="vgrp" id="vgc"><div class="vcol" id="vclim">${climateSheetMarkup(this._c)}</div></div>
            <div class="vgrp" id="vgs"><div class="vcol" id="vseats">${climateSeatsMarkup(this._layerBase())}</div></div>
          </div></div>
        </div></div>
        <div class="sheet" id="sheet"><div class="box" id="box" role="dialog" aria-modal="true"></div></div>
      </ha-card>`;
    const sr = this.shadowRoot, g = (i) => sr.getElementById(i);
    this._dashKeys = {};
    sr.getElementById("toast").addEventListener("click", () => { clearTimeout(this._toastTimer); this._toastState = null; this._force(); });
    this._skyP = undefined;
    this._el = { card: sr.querySelector("ha-card"), hero: g("hero"), sky: g("sky"), bayover: g("bayover"), cv: g("cv"), cvi: g("cvi"), cvt: g("cvt"), vtg: g("vtg"), cva: g("cva"), cvb: g("cvb"), sweep: sr.querySelector(".sweep"), imgs: [...sr.querySelectorAll(".stage img")], plate: g("plate"),
      toast: g("toast"), hmap: g("hmap"), locbtn: g("locbtn"), nm: g("nm"), status: g("status"), tells: g("tells"), rfs: g("rfs"), nfbell: g("nfbell"), dgb: g("dgb"), total: g("total"), stats: g("stats"), veh: g("veh"), vtabs: g("vtabs"), vgi: g("vgi"), vgc: g("vgc"), vgs: g("vgs"), viso: g("viso"), vclim: g("vclim"), dov: g("dov"), vseats: g("vseats"), pk: g("pk"), vmiss: g("vmiss"), vextra: g("vextra"),
      vsheet: g("vsheet"), dash: g("dash"), info: g("info"), diag: g("diag"), charge: g("charge"), chgbox: g("chgbox"), actions: g("actions"), valetlive: g("valetlive"), valetpost: g("valetpost"), foot: g("foot"), sheet: g("sheet"), box: g("box") };
    /* These parts are redrawn on every render. Writing the same markup again only restarts animations and forces layout, so an identical write is skipped. */
    { const d = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
      for (const n of [this._el.actions, this._el.info, this._el.status, this._el.total, this._el.vtg]) if (n) Object.defineProperty(n, "innerHTML", { configurable: true, get() { return d.get.call(this); }, set(v) { if (this._h === v) return; this._h = v; d.set.call(this, v); } }); }
    this._el.hero.style.setProperty("--ds-scale", String(c.image_scale));
    this._applyAspect();
    this._el.imgs.forEach((img) => {
      this._imgChain(img, "k");
      img.addEventListener("load", () => {
        if (img.dataset.k === "off" && img.naturalWidth) { this._el.hero.dataset.auto = `${img.naturalWidth} / ${img.naturalHeight}`; this._applyAspect(); }
      });
    });
    this._el.dash.querySelectorAll(":scope > img").forEach((img) => {
      img.dataset.i = "0";
      this._imgChain(img, "key");
    });
    /* The scrim is the sheet element itself. A tap that starts and ends on it closes; a drag that starts on the content
       and ends outside it does not (that is a slider, a map pan or a scroll, not a dismissal). */
    for (const s of [this._el.vsheet, this._el.sheet]) {
      s.addEventListener("pointerdown", (e) => { s._scrimDown = e.target === s; }, true);
    }
    this._el.vsheet.addEventListener("click", (e) => { if (e.target === this._el.vsheet && this._el.vsheet._scrimDown) { this._view = null; this._force(); } });
    this._el.veh.addEventListener("error", (e) => { if (e.target?.dataset?.l === "base") this._el.vmiss.hidden = false; }, true);
    this._el.veh.addEventListener("load", (e) => { if (e.target?.dataset?.l === "base") this._el.vmiss.hidden = true; }, true);
    this._el.vbox = g("vbox");
    this._el.vbox.addEventListener("click", (e) => { if (e.target.closest("[data-vclose]")) { this._view = null; this._force(); } else if (e.target.closest("[data-precondition]")) { e.stopPropagation(); this._pcSheet = true; this._force(); } else { const q = e.target.closest("[data-pq-s],[data-pq-go]"); if (q) return this._climate.quickTap(q, e); } });
    this._swipe(this._el.vbox, this._el.vsheet); this._swipe(this._el.box, this._el.sheet);
    UI.noChain(this._el.vsheet); UI.noChain(this._el.sheet);
    this._climate.fieldInit(); this._bindPress();
    this._el.rfs.addEventListener("click", () => this._onAction("refresh"));
    /* With the Hero Map open, choosing a vehicle view leaves the map, so the change is never hidden behind it. */
    this._el.vtg.addEventListener("click", (e) => { e.stopPropagation(); this._heroMap = false; this._toggleView(); });
    /* Hero Map: a read-only view switch. It never sends a vehicle command. */
    this._el.locbtn.addEventListener("click", (e) => { e.stopPropagation(); if (this._el.locbtn.hidden) return; this._heroMap = !this._heroMap; this._force(); });
    this._el.stats.addEventListener("click", (e) => {
      const tp = e.target.closest("[data-tp]"); if (tp) { if (!tp.disabled) this._tempStep(Number(tp.dataset.tp)); return; }
      const b = e.target.closest("[data-id]"); if (b) return this._onAction(b.dataset.id);
    });
    this._el.actions.addEventListener("scroll", (e) => { /* swipe layout: follow the visible page */
      const p = e.target.closest?.("[data-pages]"); if (!p || !p.clientWidth) return;
      const i = Math.round(p.scrollLeft / p.clientWidth); this._swipePage = i;
      this._el.actions.querySelectorAll("[data-page]").forEach((d) => d.classList.toggle("on", Number(d.dataset.page) === i));
    }, true);
    this._el.actions.addEventListener("click", (e) => {
      if (e.target.closest("[data-himore]")) { this._imgOpen = !this._imgOpen; return this._force(); }
      const dot = e.target.closest("[data-page]");
      if (dot) { const p = this._el.actions.querySelector("[data-pages]"); p?.scrollTo({ left: Number(dot.dataset.page) * p.clientWidth, behavior: "smooth" }); return; }
      if (e.target.closest("[data-more]")) { this._moreOpen = !this._moreOpen; lsWrite(`deepal-s05-more:${this._c.prefix}`, this._moreOpen ? 1 : null); return this._force(); }
      const b = e.target.closest("[data-id]"); if (b) this._onAction(b.dataset.id);
    });
    this._el.vbox.addEventListener("click", (e) => {
      const t = e.target.closest("[data-vv],[data-spot],[data-t],[data-id],[data-tp]");
      if (!t) return;
      if (t.dataset.vv) { this._view = t.dataset.vv; return this._force(); }
      if (t.dataset.spot) return this._spot(t.dataset.spot);
      if (t.dataset.id) return this._onAction(t.dataset.id);
      if (t.dataset.tp) return this._tempStep(Number(t.dataset.tp));
    });
    this._el.nfbell.addEventListener("click", () => { const part = this._notificationPart(); this._nfOpenUnread = part.unread || 0; part.markSeen(); this._nfSheet = true; this._force(); });
    this._el.dgb.addEventListener("click", () => { this._diagSheet = true; this._force(); });
    this._el.tells.addEventListener("click", (e) => { if (e.target.closest("[data-diag-open]")) { this._diagSheet = true; this._force(); } });
    this._el.foot.addEventListener("click", () => { if (this._c.show_customize === false) return; this._openDashboard(); });
    this._el.sheet.addEventListener("click", (e) => {
      if (e.target === this._el.sheet) { if (this._el.sheet._scrimDown) this._closeTop(); return; }
      const pl = e.target.closest("[data-plan-sw],[data-plan-save]"); if (pl) return this._planAct(pl);
      const lk = e.target.closest("[data-lk]");
      if (lk) return this._lockPick(lk.dataset.lk);
      if (e.target.closest("[data-dg-ok]")) { this._dgOk = !this._dgOk; return this._force(); }
      if (e.target.closest("[data-pcmore]")) return this._openPreconditionSettings();
      if (this._stSheet === "__power" ? this._power().click(e) : this._stats().click(e)) return;
      if (this._numClick(e)) return;
      const t = e.target.closest("[data-sheet],[data-close]");
      if (!t) return;
      if (t.dataset.sheet === "yes") {
        const cf = this._confirm, a = this._actions().find((x) => x.id === cf?.id);
        if (!cf || cf.expired) return;
        if (cf.leave) { this._dropConfirm(); return this._closeTop(true); }
        this._closeTop(); if (cf.run) return cf.run(); if (cf && cf.limit) return this._clResume(); if (cf && cf.temp !== undefined) return this._applyTemp(cf.temp);
        if(cf?.customAction){
          const tg=cf.customAction.entity||cf.customAction.target?.entity_id||cf.entity,eo=tg&&this._eobj(tg);
          if(tg&&(!eo||eo.state==="unavailable"))return this._toast(T("Unavailable"),"error"); /* re-checked at the moment of execution */
          return this._act(cf.customAction,cf.entity);
        }
        if (a) this._run(a); return;
      }
      this._closeTop();
    });
    this._el.box.addEventListener("input", (e) => { if (this._numSheet && e.target.matches?.("[data-num-range]")) this._numDraft(Number(e.target.value)); });
    this._built = true;
  }

  /* ───── render ───── */
  /* Next Service: the result calculated by the backend, delivered with the card configuration (bridge: _compMaintenance). The preview shows an example;
     its "Service overdue" demo shows the same example three days and 150 km past due. */
  _maintenance() {
    if (this._isCompanionPreview && this._previewMode === "service-due") return { status: "overdue", item: "general_service", name: "Annual service", remaining_km: -150, remaining_days: -3, km_used: 1, days_used: 1, km_status: "overdue", days_status: "overdue", due_date: haDayIso(Date.now() - 3 * 864e5, this._hass), due_km: 19850, attention: 1, counts: {}, items: [] };
    return this._isCompanionPreview ? { status: "ok", item: "general_service", name: "Annual service", remaining_km: 11550, remaining_days: 200, km_used: 0.42, days_used: 0.45, km_status: "ok", days_status: "ok", due_date: "2027-06-20", due_km: 31550, attention: 0, counts: {}, items: [] } : this._compMaintenance || null;
  }
  /* A maintenance date is a calendar day, not an instant: it keeps its day in every time zone and follows the Home Assistant date format. */
  _fmtDate(iso) { return haDateOnly(iso, this._hass); }
  _fmtNum(n, d = 0) { return haNumber(this._hass, n, d, 0); }
  _tire(t) {
    const key = `sensor.${t.id}_tire_pressure`, o = this._obj(key);
    const { v, stale } = this._nl(key);
    let bar = null;
    if (v !== null) {
      const u = (o?.attributes?.unit_of_measurement || "").toLowerCase();
      bar = u === "kpa" ? v / 100 : u === "psi" ? v * 0.0689476 : u === "bar" ? v : v > 50 ? v / 100 : v;
    }
    const alarm = this._is(`binary_sensor.${t.id}_tire_alarm`, "on");
    const c = this._c;
    let tone = "148,163,184", note = "";
    const chk = c.tire_check || "vehicle", own = chk === "limits" || chk === "both", veh = chk === "vehicle" || chk === "both";
    if (bar !== null) {
      tone = "var(--ds-ok)";
      if (own) { if (bar < c.tire_min) { tone = "var(--ds-warn)"; note = "low"; } else if (bar > c.tire_max) { tone = "var(--ds-warn)"; note = "high"; } }
      if (veh && this._is("binary_sensor.tire_pressure_warning", "on") && !TIRES.some((x) => this._is(`binary_sensor.${x.id}_tire_alarm`, "on"))) { tone = "var(--ds-warn)"; note = "check pressure"; } // general vehicle notification
    }
    if (alarm && veh) { tone = "var(--ds-bad)"; note = "alarm"; }
    const unit = c.tire_unit;
    const num = (v, d, min = d) => haNumber(this._hass, v, d, min) || v.toFixed(d);
    const txt = bar === null ? "--" : unit === "kPa" ? (haNumber(this._hass, Math.round(bar * 100), 0, 0) || `${Math.round(bar * 100)}`) : unit === "psi" ? num(bar / 0.0689476, 1) : num(bar, 2);
    return { txt: `${txt}${bar === null ? "" : " " + unit}`, tone, note, stale, alarm: alarm && veh, name: t.name, bar };
  }

  /* Theme colour: sets the accent token on the card. Status colours (OK, warning, error), battery levels and the info-tile icons are separate tokens and never follow it. */
  _applyAccent(c) {
    const id = c ? c.accent_color : lsRead("dc_accent"), ac = ACCENTS.find((a) => a[0] === id) || ACCENTS[0];
    const dark = this._hass?.themes?.darkMode !== false, card = this._el && this._el.card, key = ac[0] + (dark ? "d" : "l");
    if (this._acKey === key && this._acCard === card) return;
    this._acKey = key; this._acCard = card;
    if (card) { card.dataset.scheme = dark ? "dark" : "light"; card.dataset.ac = ac[0]; } /* the windows take darker status shades on a light theme (scripts/build-tokens.cjs, lightWindow) */
    for (const n of [this, card]) if (n) { n.style.setProperty("--ds-ac", dark ? ac[2] : ac[3]); n.style.setProperty("--ds-ac-sp", (dark ? ac[2] : ac[3]).replaceAll(",", " ")); n.style.setProperty("--cost-ac", (dark ? ac[2] : ac[3]).replaceAll(",", " ")); n.style.setProperty("--ds-ac-ink", dark ? ac[4] : ac[5]); n.style.setProperty("--ds-ac-rot", ac[6] + "deg"); n.style.setProperty("--ds-ac-sat", String(ac[7] ?? 1)); switchTones(n, ac[0], dark); }
    if (c) lsWrite("dc_accent", ac[0]);
  }
  /* The page under the reader keeps its height while the card writes itself (UI.holdHeight); _render lets go. */
  _holdHeight(late) { if (!this._tall && this._el) this._tall = { free: UI.holdHeight(this), late }; }
  /* Base render, then the registered feature components (see CARD_COMPONENT_ORDER). */
  _render() {
    try { this._renderBase(); runCardComponents(this, "update"); }
    finally { const tall = this._tall; this._tall = null; if (tall) tall.late ? setTimeout(tall.free, 1000) : tall.free(); } /* late: after a full build the charging curve comes a moment later */
  }
  _renderBase() {
    if (!this._hass || !this._c) return;
    this._syncLang();
    if (!I18N.ready) return;
    if (!this._built) { this._holdHeight(true); this._build(); }
    this._applyAccent(this._c);
    this._resolvePending(); this._helloWatch();
    const sig = this._signature();
    if (sig === this._sig) return;
    this._holdHeight();
    this._sig = sig;
    const el = this._el, c = this._c, v = this._vehicle();

    const secs = { hero: el.hero, actions: el.actions, valet: el.valetlive, status: el.status, stats: el.stats, info: el.info, diagnostics: el.diag, charge: el.charge, costs: el.costs };
    const hid = new Set(c.hidden);
    c.order.forEach((id, i) => { const s = secs[id]; if (!s) return; s.style.order = i; s.toggleAttribute("data-off", hid.has(id)); });
    el.foot.style.order = 99; this._lockKick();
    el.foot.classList.toggle("nosets", c.show_customize === false);
    { if (el.foot.parentNode !== el.hero) el.hero.appendChild(el.foot);
      el.foot.hidden = c.show_customize === false || !!(this._hass && this._hass.user && this._hass.user.is_admin === false); /* settings need administrator rights */ }

    /* hero */
    el.hero.classList.toggle("unlocked", v.unlocked);
    el.hero.dataset.lock = v.unlocked ? "unlocked" : this._s("lock.doors") === "locked" ? "locked" : ""; /* an unknown lock state lights nothing */
    const fx = ["flow_port", "flow", "port", "sweep", "none"].includes(c.charge_fx) ? c.charge_fx : "flow_port";
    el.hero.dataset.fx = v.charging && fx !== "none" ? fx.replace("_", " ") : "";
    el.hero.style.setProperty("--ds-scale", String(c.image_scale));
    this._applyTop();
    this._applyAspect();
    el.imgs.forEach((i) => i.classList.toggle("on", i.dataset.k === v.img));
    this._heroCv(v); this._helloPlay();
    if (/sweep/.test(el.hero.dataset.fx)) { const on = el.imgs.find((i) => i.classList.contains("on")); if (on && on.src && el.sweep.getAttribute("src") !== on.src) el.sweep.src = on.src; }
    el.plate.textContent = this._s("sensor.license_plate") || "";
    const hs = new Set(c.hero_show || []), sr = this.shadowRoot;
    sr.getElementById("nm").hidden = !hs.has("name"); el.plate.hidden = !hs.has("plate"); sr.getElementById("ttl").hidden = !hs.has("name") && !hs.has("plate");
    el.total.hidden = !hs.has("range");
    this._scSoon();
    const dn = this._devName(); if (dn && el.nm.textContent !== dn) el.nm.textContent = dn; /* name from the integration (device), if you have not set your own */
    const ts = this._toastState;
    if (ts && el.toast._ts !== ts) {
      el.toast._ts = ts;
      el.toast.dataset.k = ts.msg === "Vehicle unlocked" || ts.msg === T("Vehicle unlocked") ? "unlock" : "";
      const ti = ts.type === "ok" ? "check" : ts.type === "error" || ts.type === "warn" ? "alert" : "info";
      el.toast.style.setProperty("--td", `${ts.ms / 1000}s`);
      el.toast.innerHTML = `${ico(ti)}<span class="tm">${esc(ts.msg)}</span><i class="tp"></i>`;
    }
    el.toast.className = `toast pos-${c.toast_position === "top" ? "top" : "bottom"} ${ts && c.toasts !== false ? `show ${["ok", "error", "warn"].includes(ts.type) ? ts.type : "info"}` : ""}`;

    {
      const ra = this._actions().find((x) => x.id === "refresh"), f = this._flashes.refresh, pend = !!this._pending.refresh;
      const rs = pend ? "pending" : f ? f.type : "";
      const cloudOk = this._is("binary_sensor.cloud_connection", "on"), cs = hs.has("cloud") ? (cloudOk ? "ok" : "bad") : "";
      el.rfs.className = `rfs ${cs} ${rs}`; el.rfs.disabled = !!ra.disabled; el.rfs.hidden = !!ra.disabled;
      const rl = (cs ? `${T(cloudOk ? "Connected" : "Offline")} · ` : "") + T("Refresh data · {0}", this._age()); el.rfs.title = rl; el.rfs.setAttribute("aria-label", rl);
      const rIcon = f && !pend ? (f.type === "success" ? "check" : "alert") : "refresh", rSig = rIcon + (pend ? "+ring" : ""), badge = this._ageBadge(hs.has("updated"));
      if (el.rfs._sig !== rSig) { el.rfs.innerHTML = ico(rIcon) + (pend ? ringHtml() : "") + badge; el.rfs._sig = rSig; }
      else { /* keep the running ring; only the age badge may change */
        const old = el.rfs.querySelector(".age"), t = document.createElement("template"); t.innerHTML = badge; const n = t.content.firstChild;
        if (!n) old?.remove(); else if (!old) el.rfs.append(n); else if (n.className !== old.className || n.textContent !== old.textContent) { old.className = n.className; old.textContent = n.textContent; }
      }
    }
    this._paintNotificationLink();
    /* buttons */
    const off = this._offline();
    const layPick = ["split", "image", "imageall", "swipe", "grid"].includes(c.button_layout) ? c.button_layout : "split";
    const lay = (layPick === "image" || layPick === "imageall") && c.hidden.includes("hero") ? "split" : layPick; /* the "More" button needs the image */
    const lab = c.button_labels, showT = lab === "title" || lab === "both", showS = lab === "status" || lab === "both";
    const acts = this._actions();
    const cellOf = (id) => {
      const a = acts.find((x) => x.id === id);
      const f = this._flashes[a.id], pend = !!this._pending[a.id], state = pend ? "pending" : f ? f.type : "";
      const icon = f && !pend ? (f.type === "success" ? "check" : "alert") : a.icon;
      const tone = off ? "" : a.tone || "";
      const dot = !state && (tone === "warn" || tone === "bad") ? '<span class="dot"></span>' : !state && a.pulse && !off ? '<span class="dot pulse" aria-hidden="true"></span>' : "";
      const ring = pend ? '<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><rect x="2.5" y="2.5" width="95" height="95" rx="47.5" pathLength="100"/></svg>' : "";
      const subLabel = off ? "" : a.sub || ""; const label = subLabel && subLabel !== a.label ? `${a.label}: ${subLabel}` : a.label;
      const pp = this._pending[a.id], age = pp ? Math.round((Date.now() - pp.t) / 1000) : 0;
      const sub = off ? "" : pend ? (pp.sent ? T("Confirming…") : age < 3 ? T("Sending…") : T("Waking") + " · " + age + "s") : f ? (f.type === "success" ? "Done" : "Failed") : cap(a.sub || "");
      return `<div class="cell ${tone}"><button class="act ${tone} ${a.on && !off ? "on" : ""} ${state}" data-id="${a.id}" ${a.disabled || off ? "disabled" : ""} title="${esc(label)}" aria-label="${esc(label)}">${ico(icon)}${dot}${ring}</button>${showT ? `<span class="cap t">${esc(a.label)}</span>` : ""}${showS && sub ? `<span class="cap s${pend ? " wait" : ""}">${esc(sub)}</span>` : ""}</div>`;
    };
    clearTimeout(this._pendTick); if (Object.keys(this._pending).length) this._pendTick = setTimeout(() => { if (this.isConnected) this._force(); }, 1000); /* the waiting text counts the seconds */
    const vis = c.buttons.filter((id) => !c.buttons_hidden.includes(id) && !(id === "location" && !locAction(this._hass, c)) && !(id === "departure" && !this._departurePart().offered()) && !(id === "trips" && !this._tripsPart().offered()) && !(id === "valet" && !this._valetPart().offered()));
    let imgMore = [], imgInRow = false;
    if (this._moreOpen === undefined) this._moreOpen = !!lsRead(`deepal-s05-more:${c.prefix}`);
    if (lay === "split") {
      const np = Math.max(1, Math.min(5, Math.round(Number(c.button_primary)) || 4)), prim = vis.slice(0, np), more = vis.slice(np);
      const keep = c.buttons_more === "show", open = keep || this._moreOpen;
      const alert = !off && more.some((id) => { const a = acts.find((x) => x.id === id) || {}, t = a.disabled ? "" : a.tone; /* a button the car does not offer is grey, not an alert */ return t === "warn" || t === "bad"; });
      el.actions.className = `actions split sz-${c.button_size} ${open ? "moreopen" : ""} ${off ? "offline" : ""}`;
      el.actions.style.setProperty("--np", String(prim.length));
      el.actions.innerHTML = `<div class="prow">${prim.map(cellOf).join("")}</div>` +
        (more.length ? `<div class="mwrap"><div class="mrow" id="mrow" ${open ? "" : "inert"}>${more.map(cellOf).join("")}</div></div>` +
          (keep ? "" : `<button class="morebtn" data-more aria-expanded="${open}" aria-controls="mrow" title="${esc(T("More"))}" aria-label="${esc(T("More"))}"><span>More</span>${ico("chevd")}${alert ? '<span class="mdot"></span>' : ""}</button>`) : "");
    } else if (lay === "swipe") {
      const np = Math.max(1, Math.min(5, Math.round(Number(c.button_primary)) || 4)), pages = [];
      for (let i = 0; i < vis.length; i += np) pages.push(vis.slice(i, i + np));
      const pg = Math.min(this._swipePage || 0, Math.max(0, pages.length - 1));
      el.actions.className = `actions swipe sz-${c.button_size} ${off ? "offline" : ""}`;
      el.actions.style.setProperty("--np", String(np));
      el.actions.innerHTML = `<div class="pages" data-pages>${pages.map((p) => `<div class="page">${p.map(cellOf).join("")}</div>`).join("")}</div>` +
        (pages.length > 1 ? `<div class="pdots">${pages.map((_, i) => `<button data-page="${i}" class="${i === pg ? "on" : ""}" aria-label="${i + 1}/${pages.length}"></button>`).join("")}</div>` : "");
      const pw = el.actions.querySelector("[data-pages]"); if (pw && pg) pw.scrollLeft = pg * pw.clientWidth; /* keep the page the user swiped to when the card refreshes */
    } else if (lay === "image") {
      const np = Math.max(1, Math.min(5, Math.round(Number(c.button_primary)) || 4));
      imgMore = vis.slice(np); const prim = vis.slice(0, np);
      imgInRow = imgMore.length > 0 && prim.length < 5; /* a free slot in the row: "More" goes there instead of on the image */
      const moreCell = imgInRow ? `<div class="cell"><button class="act hmorebtn ${this._imgOpen ? "on" : ""}" data-himore aria-expanded="${!!this._imgOpen}" title="${esc(T("More"))}" aria-label="${esc(T("More"))}"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></svg><span class="hcnt">${imgMore.length}</span></button>${showT || showS ? `<span class="cap s">${esc(T("More"))}</span>` : ""}</div>` : "";
      el.actions.className = `actions split sz-${c.button_size} ${off ? "offline" : ""}`;
      el.actions.style.setProperty("--np", String(prim.length + (imgInRow ? 1 : 0)));
      el.actions.innerHTML = `<div class="prow">${prim.map(cellOf).join("")}${moreCell}</div>`;
    } else if (lay === "imageall") { /* no button row: every button lives in the panel */
      imgMore = vis.slice();
      el.actions.className = `actions noacts sz-${c.button_size}`;
      el.actions.style.removeProperty("--np");
      el.actions.innerHTML = "";
    } else {
      el.actions.className = `actions ${lay} sz-${c.button_size} ${off ? "offline" : ""}`;
      el.actions.style.removeProperty("--np");
      el.actions.innerHTML = vis.map(cellOf).join("");
    }
    { /* "More" on the image: a small button next to the Settings gear opens a panel just under the image */
      let hm = el.hero.querySelector(":scope>.himore"), hp = el.card.querySelector(":scope>.hpanel");
      if (imgInRow) { hm?.remove(); hm = null; }
      if (imgMore.length) {
        if (!hm && !imgInRow) {
          hm = document.createElement("button"); hm.className = "himore"; hm.dataset.himore = "";
          hm.addEventListener("click", (e) => { e.stopPropagation(); this._imgOpen = !this._imgOpen; this._force(); });
          el.hero.append(hm);
        }
        if (!hp) {
          hp = document.createElement("div"); hp.className = "hpanel"; hp.setAttribute("role", "group");
          hp.addEventListener("click", (e) => {
            e.stopPropagation();
            if (e.target.closest("[data-hpclose]")) { this._imgOpen = false; return this._force(); }
            const b = e.target.closest("[data-id]"); if (!b) return;
            this._onAction(b.dataset.id);
            if (this._popupBox()) { this._imgOpen = false; this._force(); } /* the button opened a popup: close the panel behind it */
          });
          el.hero.after(hp);
        }
        if (!el.card._hpOutside) { /* a tap outside the open panel only closes it, so it never presses something underneath */
          el.card._hpOutside = true;
          el.card.addEventListener("pointerdown", (e) => {
            if (!this._imgOpen || this._popupBox()) return; /* taps inside an open popup are never swallowed */ const path = e.composedPath(), p = el.card.querySelector(":scope>.hpanel"), m = el.hero.querySelector(":scope>.himore");
            if ((p && path.includes(p)) || (m && path.includes(m)) || path.some((n) => n.dataset && n.dataset.himore !== undefined)) return;
            this._imgSwallow = true; clearTimeout(this._imgSwallowT); this._imgSwallowT = setTimeout(() => { this._imgSwallow = false; }, 700); this._imgOpen = false; this._force();
          }, true);
          el.card.addEventListener("click", (e) => { if (!this._imgSwallow) return; this._imgSwallow = false; e.stopPropagation(); e.preventDefault(); }, true);
        }
        const open = !!this._imgOpen, alert = !off && imgMore.some((id) => { const t = (acts.find((x) => x.id === id) || {}).tone; return t === "warn" || t === "bad"; });
        if (hm) { hm.classList.toggle("solo", !!el.foot.hidden); hm.classList.toggle("on", open);
        hm.setAttribute("aria-expanded", String(open)); hm.setAttribute("aria-label", T("More")); hm.title = T("More");
        hm.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></svg><b>${imgMore.length}</b>${alert ? '<span class="mdot"></span>' : ""}`; }
        hp.classList.toggle("show", open); hp.toggleAttribute("inert", !open);
        hp.className = `hpanel sz-${c.button_size}${open ? " show" : ""}${off ? " offline" : ""}`;
        hp.innerHTML = `<div class="hph"><b>${esc(T("More"))}</b><button data-hpclose aria-label="${esc(T("Close"))}">${ico("close")}</button></div><div class="hprow" style="--np:${Math.min(5, Math.max(imgMore.length, Number(el.actions.style.getPropertyValue("--np")) || 5))}">${imgMore.map(cellOf).join("")}</div>`;
        if (hp.previousElementSibling !== el.hero) el.hero.after(hp);
        hp.style.order = getComputedStyle(el.hero).order; /* stays right under the image in every design */
      } else { hm?.remove(); hp?.remove(); this._imgOpen = false; }
    }

    /* status (over the image) */
    const st = this._status(v);
    let connectionBanner=el.hero.querySelector('.connection-banner');
    const missingVehicle=this._missing();
    if(this._offline()||missingVehicle){
      if(!connectionBanner){connectionBanner=document.createElement('div');connectionBanner.className='connection-banner';connectionBanner.setAttribute('role','status');connectionBanner.style.cssText='position:absolute;left:12px;right:12px;top:72px;z-index:12;padding:10px 12px;border:1px solid #ef7777;border-radius:10px;background:rgba(112,20,26,.95);color:#fff;font-size:12px;line-height:1.5;pointer-events:none';el.hero.append(connectionBanner);}
      connectionBanner.textContent=T('Check the Deepal Alternative API connection and the entity prefix in Card & appearance → Vehicle → Vehicle setup.');
    }else connectionBanner?.remove();

    el.status.style.cssText = `--st: ${st.rgb}`; el.status.dataset.ent = this._id("lock.doors");
    const ssm = c.status_sub === "off" || c.status_sub === "ticker" ? c.status_sub : "roll", sm = st.plain && ssm !== "off" ? this._statusMsgs(st, ssm) : [];
    let subH = st.sub ? `<div class="s">${esc(st.sub)}</div>` : "";
    if (sm.length === 1) subH = `<div class="s ${sm[0].w ? "w" : "ok"}">${esc(sm[0].t)}</div>`;
    else if (sm.length > 1) {
      const n = sm.length, D = n * 4, ph = (Date.now() % (D * 1000)) / 1000, dl = (i) => `-${((((ph - i * 4) % D) + D) % D).toFixed(2)}s`; /* 4 s per message; the phase starts from the clock so it does not "restart" when the card is rebuilt */
      subH = `<div class="s rl n${n} ${ssm}"><span class="cw">${sm.map((m, i) => `<b class="rf ${m.w ? "w" : "ok"}" style="animation-delay:${dl(i)}">${esc(m.t)}</b>`).join("")}</span>${ssm === "ticker" ? `<span class="rd">${sm.map((_, i) => `<i style="animation-delay:${dl(i)}"></i>`).join("")}</span>` : ""}</div>`;
    }
    el.status.innerHTML = `${ico(st.icon)}${this._valetPart().statusKey()}<div><div class="t">${esc(st.text)}</div>${subH}</div>`;

    /* range / temperature */
    const bat = v.battery, range = this._n("sensor.remaining_range"), fuel = this._n("sensor.fuel_range"), temp = this._n("sensor.inside_temperature");
    const fl = this._n("sensor.fuel_level");
    const fuelPct = fl !== null && this._unit("sensor.fuel_level") === "%" ? fl : fuel !== null ? (fuel / ((Number(c.fuel_max)>0?Number(c.fuel_max):AUTO_FUEL_RANGE) * this._units().k)) * 100 : null;
    const hex2rgb = UI.hex2rgb;
    const LC = { r: hex2rgb(c.lvl_red, "248,113,113"), o: hex2rgb(c.lvl_orange, "251,146,60"), y: hex2rgb(c.lvl_yellow, "250,204,21"), g: hex2rgb(c.lvl_green, "52,211,153") };
    const lvl = (p, t1, t2, t3, top = LC.g) => (p === null ? "148,163,184" : p < t1 ? LC.r : p < t2 ? LC.o : p < t3 ? LC.y : top);
    const evRgb = lvl(bat, Number(c.bat_t1), Number(c.bat_t2), Number(c.bat_t3));
    const fuRgb = lvl(fuelPct, Number(c.fuel_t1), Number(c.fuel_t2), Number(c.fuel_t3));
    el.card.dataset.pad = spacingChoice(c.card_padding); el.card.dataset.pfx = ["arc", "pulse", "neon"].includes(c.pending_fx) ? c.pending_fx : "arc"; el.card.dataset.ppad = spacingChoice(c.popup_padding);
    el.card.style.setProperty("--ds-ev", evRgb); el.card.style.setProperty("--ds-fu", fuRgb);
    const num = (n) => (n === null ? "--" : Math.round(n));
    const fu = hasFuel(this._hass, c);
    const parts = [range, fu && fuel !== null ? fuel : null].filter((x) => x !== null), total = parts.length ? parts.reduce((s, x) => s + x, 0) : null;
    el.total.dataset.ent = this._id("sensor.remaining_range");
    el.total.innerHTML = `<div class="w"><div class="big">${num(total)}<small>${esc(this._unit("sensor.remaining_range") || "km")}</small></div><div class="cap">${fu ? "total range" : "range"}</div></div>`;
    const cl = (x) => (x === null ? 0 : Math.min(100, Math.max(0, x)));
    const climOn = this._climateIsOn(), tgt = (() => { const t = this._tgt(); const n = t ? parseFloat(t.state) : NaN; return Number.isFinite(n) ? n : null; })(), pendC = !!this._pending.climate, climOk = this._s("climate.cabin_climate") !== null;
    const tgtShown = this._tpend ?? tgt;
    const toEnd = this._chargeLeft(bat, v.charging, c.charge_target), leftTxt = toEnd.text && leftLine(toEnd.text, toEnd.pct);
    { const t = new Date(this._s("sensor.last_updated")).getTime(); /* one shared set of values for the Minimal / Ultra layouts (companion-design.js) */
      this._dv = { unit: this._unit("sensor.remaining_range") || "km", bat, range, fuel, fu, total, evRgb, fuRgb, fuelPct: fuelPct === null ? null : cl(fuelPct), charging: !!v.charging, left: leftTxt, st, off: this._offline(), cloudOn: this._is("binary_sensor.cloud_connection", "on"), age: this._age(), ageMin: Number.isFinite(t) ? Math.round((Date.now() - t) / 60000) : null }; }
    /* Energy tile: markup, gauges, charge-limit tick and charging roll in source/companion-energy-tile.js; the card passes its values in. */
    const energyTile = energyTileMarkup({ bat, range, fuel, fuelPct, fu, evRgb, fuRgb, charging: v.charging, leftTxt, remaining: this._s("sensor.remaining_charge_time_h_mm"),
      chargeTarget: c.charge_target, limitOn: this._clCurrent()?.mode === "live", energyUi: c.energy_ui, energySheet: c.energy_sheet, chgRoll: c.chg_roll,
      batteryId: this._id("sensor.battery_level"), planButton: this._planBtn(), limitButton: this._charging().limitBtn(), hass: this._hass,
      fuelLow: fuelPct === null || fuelPct < Number(c.fuel_t2), rangeUnit: this._unit("sensor.remaining_range"), fuelUnit: this._unit("sensor.fuel_range") });
    /* The three Climate designs share the tile's tap and hold and the one power button (_onAction). */
    const climTile = `data-open="climate" data-ent="${esc(this._id("climate.cabin_climate"))}" data-hold="${esc(JSON.stringify({ action: "more-info", entity: this._id("sensor.inside_temperature") }))}" role="button" tabindex="0" aria-label="${esc(T("Climate"))}"`;
    const tgtText = tgt === null ? "" : esc(this._fmtNum(tgtShown, 1));
    const climPower = `data-id="climate" ${climOk && !off ? "" : "disabled"} aria-label="${esc(climOn ? T("Climate off") : T("Climate on"))}">${ico("power")}${pendC ? ringHtml() : ""}</button>`;
    /* Ring design: the inside temperature on the cool-to-warm scale of the windows; while the climate is on, the way to the target runs and the target has a mark */
    const climRing = () => {
      const part = (x) => KIT.heatPart(this._unit("sensor.inside_temperature") === "°F" ? (x - 32) / 1.8 : x);
      const now = temp === null ? 0 : part(temp), goal = climOn && tgt !== null ? part(tgt) : null, end = temp === null || goal === null ? now : goal;
      return KIT.segments({ n: 40, bar: [12, 24], to: Math.min(now, end), at: KIT.heat, mark: goal, run: { from: Math.min(now, end), to: Math.max(now, end), at: now < end ? KIT.heat : () => "rgb(var(--pc-climate))" } });
    };
    const statsMarkup = `
      ${c.climate_ui === "circle" ? `<div class="t2 tempc" ${climTile}>
        <div class="tt">${esc(T("Temperature"))}</div>
        <div class="ts">${esc(T("Inside"))}<br><b>${temp === null ? "--" : this._fmtNum(temp, 0) + esc(this._unit("sensor.inside_temperature") || "°C")}</b></div>
        ${this._seatInd()}
        <button class="knob ${climOn ? `on${tgt === null ? "" : " tg"}` : ""} ${pendC ? "pending" : ""}" ${climPower.replace("</button>", () => climOn && tgt !== null ? `<span class="kt${tgtText.length > 2 ? " long" : ""}" aria-hidden="true"><b>${tgtText}<i>°</i></b></span></button>` : "</button>")}</div>` : c.climate_ui === "dial" ? `<div class="t2 dial" data-on="${climOn ? 1 : 0}" ${climTile}>
        <div class="tt">${esc(T("Climate"))}</div>
        <div class="dl-t"><small>${esc(T("Inside"))}</small><b>${temp === null ? "--" : this._fmtNum(temp, 0) + "°"}</b>${climOn && tgt !== null ? `<span class="dl-go"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"/></svg><i>${esc(T("Target"))}</i><span>${this._fmtNum(tgt, 1)}°</span></span>` : ""}</div>
        ${this._seatInd()}
        <div class="dl-r"><svg viewBox="0 0 240 240" aria-hidden="true">${climRing()}</svg><button class="dl-pw ${climOn ? "on" : ""} ${pendC ? "pending" : ""}" ${climPower}</div></div>` : `<div class="t2 temp ${climOn ? "on" : ""}" ${climTile}>
        <div class="tt">${esc(T("Climate"))}</div>
        <button class="tpw ${climOn ? "on" : ""} ${pendC ? "pending" : ""}" ${climPower}
        <div class="ct"><span class="cur">${temp === null ? "--" : this._fmtNum(temp, 0) + "°"}</span><span class="lbl">${esc(T("Inside"))}</span>${this._seatInd()}</div>
        ${tgt === null ? "" : `<div class="cstep ${climOn ? "" : "idle"}"><button class="cs" data-tp="-1" ${off ? "disabled" : ""} aria-label="${esc(T("Lower temperature"))}">${ico("minus")}</button><div class="cv"><small>${esc(T("Target"))}</small><b>${this._fmtNum(tgtShown, 1)}°</b></div><button class="cs" data-tp="1" ${off ? "disabled" : ""} aria-label="${esc(T("Raise temperature"))}">${ico("plus")}</button></div>`}
      </div>`}
      ${energyTile}`;

    energyTilePaint(el.stats, statsMarkup, v.charging || (c.climate_ui === "dial" && climOn)); /* a running part of either tile keeps its place in the wave */
    { const heat = this._unit("sensor.inside_temperature"), cel = (x) => (x === null ? null : climateCelsius(x, heat)); /* the light behind the round climate button and its running number: source/companion-climate-glow.js */
      if (c.climate_ui === "circle" || this._climateGlow) (this._climateGlow || (this._climateGlow = new CompanionClimateGlow())).sync(el.stats.querySelector(".knob"), { on: climOn, now: cel(temp), goal: tgt === null ? null : cel(tgtShown), inside: temp, text: tgt === null ? null : this._fmtNum(tgtShown, 1) }); }
    this._renderVehicle(v);
    this._watchChanges(v);

    /* information tiles: markup in source/companion-info-tiles.js; the card passes its values and lookups in */
    const tiles = infoTilesMarkup(c, {
      hasFuel: () => hasFuel(this._hass, c), chargerLimitTile: () => this._clTile(v),
      plan: () => { if (!this._planHas()) return null; const on = this._planOn(); return { on, text: this._planVal(on, this._planTime("charge_schedule_start"), this._planTime("charge_schedule_end"), this._planFull()) }; },
      numeric: (id) => this._nl(id), str: (id) => this._s(id), fmtNum: (n, d) => this._fmtNum(n, d), unit: (id) => this._unit(id), entityId: (id) => this._id(id), entity: (id) => this._eobj(id),
      maintenance: () => this._maintenance(), fmtDate: (iso) => this._fmtDate(iso), U: this._units() });
    /* diagnostics: indicator icons over the image, only when there is something to see */
    const hidSec = new Set(c.hidden), items = this._diagItems(), all = false; /* only warnings are drawn; the full list is in the Diagnostics sheet (top button) */
    const rank = { bad: 0, warn: 1, na: 2, ok: 3 }, dvis = items.filter((x) => all || x.on), grp = new Map();
    for (const d of dvis) { const k = `${d.icon}|${d.st}`, g = grp.get(k); if (g) { g.n++; g.label += `, ${d.label}`; } else grp.set(k, { ...d, n: 1 }); }
    const shown = [...grp.values()].sort((a, b) => rank[a.st] - rank[b.st]), hw = el.hero ? el.hero.clientWidth : 0, MAXT = !hw ? 4 : hw < 330 ? 2 : hw < 400 ? 3 : 4, top = shown.slice(0, MAXT), rest = dvis.length - top.reduce((t, g) => t + g.n, 0);
    el.tells.innerHTML = top.map((d) => `<button class="tell ${d.st}" ${d.n > 1 ? "data-diag-open" : `data-ent="${esc(d.ent)}"`} title="${esc(d.label)}" aria-label="${esc(d.label)}">${icoBadge(d.icon)}${d.n > 1 ? `<b class="n">${d.n}</b>` : ""}</button>`).join("")
      + (rest > 0 ? `<button class="tell more" data-diag-open title="${esc(T("All indicators"))}" aria-label="${esc(T("All indicators"))}">+${rest}</button>` : "");
    /* Diagnostics button at the top right (with a warning count); when active, the indicators are not drawn again in the image corner */
    const nAl = items.filter((d) => d.on).length, dgOn = items.length > 0 && !(c.top_buttons_hidden || []).includes("diag"), dgKey = dgOn ? String(nAl) : "-";
    el.dgb.hidden = !dgOn;
    if (dgOn && this._dgDrawn !== dgKey) {
      this._dgDrawn = dgKey;
      el.dgb.innerHTML = ico("pulse") + (nAl ? `<i class="bdg">${nAl > 99 ? "99+" : nAl}</i>` : "");
      const l = T("Diagnostics") + (nAl ? ` · ${T(nAl === 1 ? "{0} warning" : "{0} warnings", nAl)}` : ""); el.dgb.title = l; el.dgb.setAttribute("aria-label", l);
      el.dgb.classList.toggle("warnb", nAl > 0);
    }
    if (dgOn) el.tells.innerHTML = "";
    el.tells.toggleAttribute("hidden", dgOn || !shown.length);
    infoTilesPaint(el.info, tiles, hidSec.has("info"));
    this._scSoon();
    /* the block of indicators at the bottom of the card is gone: warnings show as a number on the Diagnostics button and the full list opens from it */
    el.diag.innerHTML = ""; el.diag.toggleAttribute("data-empty-diag", true);

    /* charging */
    /* Both sensors silent is a lost signal, not the end of the charge: what is shown stays as it is for a minute, like the curve.
       A sensor that says "off" is an answer, and the block leaves at once. */
    const showCharge = v.charging || v.plugged, cst = chargeStyle(c.charge_style), silent = ["binary_sensor.charging", "binary_sensor.charger_plugged"].every((id) => this._s(id) === null);
    if (!silent) this._chargeSeen = showCharge ? Date.now() : 0;
    const stay = silent && this._chargeSeen && el.charge.childElementCount ? 60000 - (Date.now() - this._chargeSeen) : 0, held = stay > 0;
    clearTimeout(this._chargeHold); if (held) this._chargeHold = setTimeout(() => { if (this.isConnected) this._force(); }, stay + 50);
    el.charge.hidden = !(showCharge || held) || hidSec.has("charge");
    if (!showCharge && !held) el.chgbox.hidden = true;
    if (showCharge) {
      const left = this._s("sensor.remaining_charge_time_h_mm"), type = this._s("sensor.charging_type");
      const curRaw = this._chargeCurrent(), pre = (curRaw.match(/^(AC|DC)\s/) || [])[1] || "";
      const cur = curRaw ? curRaw.replace(/^(AC|DC)\s+/, "") : "", typ = type || pre || "", goal = this._clDemo() && !Number(c.charge_target) ? 80 : c.charge_target;
      const toEnd = this._chargeLeft(v.battery, v.charging, goal), rem = left && v.charging ? toEnd.text : "";
      const known = [cur, rem, typ].filter(Boolean);
      const tgChg = UI.chargeTarget(v.battery, v.charging, left, goal);
      const stat = (value, label) => `<div class="cg-stat"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;
      const tgText = tgChg ? (tgChg.reached ? T("Reached") : `${tgChg.goal}%` + (tgChg.eta ? ` · ≈${UI.clock(tgChg.eta, this._hass)}` : "")) : "";
      /* header: what the car is doing and the cost of this charge (filled by the live cost module); below: the figures */
      UI.patch(el.charge, `<div class="cg-head"><span class="cg-state">${ico("bolt")}<b>${esc(T(v.charging?"Charging now":"Charger connected"))}</b>${typ ? `<i>${esc(typ)}</i>` : ""}</span><span class="cg-cost" data-cg-cost data-own aria-live="polite"></span></div><div class="cg-stats">${stat(cur||"—", T("Current"))}${stat(rem||"—", rem ? leftLabel(toEnd.pct) : T("Remaining"))}${tgChg ? stat(tgText, T("Target")) : ""}</div>${this._clRow(tgChg)}`);
      const limit = this._clCurrent(), stopped = !!limit && limit.mode === "live" && limit.phase === "stopped";
      const start = this._planHas() && this._planOn() ? this._planTime("charge_schedule_start") : "", clock = (t) => t ? this._charging().planClock(t) : "";
      const info = chargeInfo({ charging: v.charging, cur, rem, goal: toEnd.pct, typ, complete: stopped || (v.battery !== null && Number(v.battery) >= 100), limit: stopped, plan: start ? { start: clock(start), end: clock(this._planTime("charge_schedule_end")), full: this._planFull() } : null });
      el.chgbox.hidden = !info;
      const look = `chgbox ${cst}${info ? ` t-${info.tone}` : ""}`; if (el.chgbox.className !== look) el.chgbox.className = look;
      if (info) UI.patch(el.chgbox, chargeBoxHtml(cst, info));
    }

    /* sheets */
    if (this._confirm) {
      el.box.className = "box confirm lk";
      const custom=this._confirm.customAction,target=custom?.entity||custom?.target?.entity_id||this._confirm.entity,entity=target&&this._eobj(target);
      this._boxHtml(this._askHtml(this._confirm.key,this._confirm.expired?{expired:true,text:""}:this._confirm.show?this._confirm.show:custom?{text:entity?.attributes?.friendly_name||target,sub:T(CUSTOM_TAPS.find(([code])=>code===customTapCode(custom))?.[1]||"Confirm")+" · "+(entity?stateText(entity.state):T("Unavailable")),rgb:"var(--ds-warn)",...(!entity||entity.state==="unavailable"?{yes:'data-sheet="yes" disabled'}:{})}:this._confirm.limit?{text:T("Stopped at {0}%",(this._clInfo&&this._clInfo.target)||80),sub:T("The limit is holding the charger."),rgb:"var(--ds-warn)"}:{}));
      el.sheet.classList.add("show");
    } else if (this._diagSheet) {
      el.box.className = "box wide dg";
      el.box.innerHTML = this._diagHtml();
      el.sheet.classList.add("show");
    } else if (this._lockSheet) {
      el.box.className = "box confirm lk";
      el.box.innerHTML = this._lockHtml();
      el.sheet.classList.add("show");
    } else if (this._depSheet) {
      el.box.className = "box wide ms-sheet dpbox";
      this._departurePart().sheet(el.box);
      el.sheet.classList.add("show");
    } else if (this._valetSheet) {
      el.box.className = "box wide ms-sheet vlbox";
      this._valetPart().sheet(el.box);
      el.sheet.classList.add("show");
    } else if (this._planSheet) {
      el.box.className = "box confirm lk";
      if (!this._planEl || !el.box.contains(this._planEl)) {
        el.box.innerHTML = KIT.art("plan", "charge") + sheetHd("plan", T("Charge plan"), T("Scheduled charging (vehicle)"));
        const d = document.createElement("div"); d.className = "cpp"; el.box.appendChild(d); this._charging().showPlan(d);
        const more = document.createElement("div"); more.dataset.depEntry = ""; el.box.appendChild(more); /* the line "Departure": companion-departure.js */
      } else this._charging().planFollow();
      el.sheet.classList.add("show");
    } else if (this._enSheet) {
      /* Energy sheet: the code is in energy/energy.js and loads only when it opens */
      if (!this._enEl || !el.box.contains(this._enEl)) {
        el.box.className = "box wide nfp enw";
        el.box.innerHTML = sheetHd("bolt", T("Energy"), T("Consumption, charging and expenses"));
        const d = document.createElement("div"); d.className = "enpanel"; d.innerHTML = loaderHtml("bolt");
        el.box.appendChild(d); this._enEl = d;
        loadEnergy().then((ok) => { if (this._enEl !== d) return; if (ok && window.__DEEPAL_S05_ENERGY.panel) window.__DEEPAL_S05_ENERGY.panel(d, this); else d.innerHTML = `<p class="hint">${esc(T("The energy file didn’t load. Check that the energy folder is next to the card file."))}</p>`; });
      }
      el.sheet.classList.add("show");
    } else if (this._nfSheet) {
      /* Notifications popup: the same activity list as the Companion dashboard, loaded only when it opens */
      if (!this._nfEl || !el.box.contains(this._nfEl)) {
        el.box.className = "box wide nfp nfl";
        el.box.innerHTML = sheetHd("chat", "Notifications");
        const d = document.createElement("div"); d.className = "nfpanel"; d.innerHTML = loaderHtml("sliders");
        el.box.appendChild(d); this._nfEl = d; this._loadNotifications(d);
      }
      el.sheet.classList.add("show");
    } else if (this._pcSheet) {
      /* Preconditioning: the same module as Companion dashboard → Preconditioning, loaded only when it opens */
      if (!this._pcEl || !el.box.contains(this._pcEl)) {
        el.box.className = "box wide nfp nfl";
        el.box.innerHTML = KIT.art("climate", "climate") + sheetHd("precond", T("Preconditioning"), T("Sent to the car only with Start"));
        if ((this._rawHass || this._hass)?.user?.is_admin) el.box.querySelector(".hd [data-close]")?.insertAdjacentHTML("beforebegin", `<button class="x" data-pcmore aria-label="${esc(T("Open preconditioning settings"))}" title="${esc(T("Open preconditioning settings"))}">${ico("sliders")}</button>`);
        const d = document.createElement("div"); d.className = "nfpanel"; d.innerHTML = loaderHtml("snow");
        el.box.appendChild(d); this._pcEl = d; this._loadPrecondition(d);
      }
      el.sheet.classList.add("show");
    } else if (this._tripOne || this._tripSheet) {
      el.box.className = "box wide ms-sheet trbox";
      this._tripsPart().sheet(el.box);
      el.sheet.classList.add("show");
    } else if (this._numSheet) {
      this._numRender(el.box);
      el.sheet.classList.add("show");
    } else if (this._stSheet) {
      if (this._stSheet === "__maintenance") { el.box.className = "box wide ms-sheet"; maintenanceSheetPaint(el.box, this._maintenance(), { fmtNum: (n, d) => this._fmtNum(n, d), fmtLong: (iso) => haDateOnly(iso, this._hass, true), U: this._units(), admin: !!(this._rawHass || this._hass)?.user?.is_admin }, (html) => this._boxHtml(html)); }
      else if (this._stSheet === "__power") this._power().render(el.box, this._id("sensor.power_status"));
      else this._stats().render(el.box, this._stSheet); /* sensor statistics: same popup style as the other sheets */
      el.sheet.classList.add("show");
    } else {
      el.sheet.classList.remove("show");
    }
    const upper = this._topSheet();
    el.box.setAttribute("role", upper === "_confirm" ? "alertdialog" : "dialog");
    if (upper === "_confirm" && !this._confirm.expired) el.box.setAttribute("aria-describedby", "askq"); else el.box.removeAttribute("aria-describedby");
    el.vbox.inert = !!upper; /* only the top window takes focus and keys */
    el.box.setAttribute("aria-label", this._confirm ? (CONFIRM_TEXT[this._confirm.key] ? T(this._askText(this._confirm.key)) : T("Confirm")) : this._numSheet ? T("Choose value") : this._stSheet === "__power" ? T("Power") : this._stSheet ? T("Statistics") : this._diagSheet ? "Diagnostics" : this._lockSheet ? "Doors" : this._enSheet ? "Energy" : this._nfSheet ? "Notifications" : this._depSheet ? T("Departure") : this._valetSheet ? T("Valet Guard") : this._planSheet ? "Charge plan" : this._tripOne ? T("Trip") : this._tripSheet ? T("Map & Trips") : "Deepal Companion");
    this._focusSync();
  }

  /* ───── tap / long press on sensors ───── */
  _bindPress() {
    const root = this._el.card; let st = null;
    root.addEventListener("click", (e) => { const b = e.target.closest("[data-cl-resume]"); if (!b) return; e.stopPropagation(); this._noClickUntil = Date.now() + 500; b.disabled = true; this._charging().resumeNow(); });
    root.addEventListener("click", (e) => { if (!e.target.closest("[data-seats]")) return; e.stopPropagation(); this._noClickUntil = Date.now() + 500; this._view = "seats"; this._force(); });
    root.addEventListener("click", (e) => { if (!e.target.closest("[data-ms]")) return; e.stopPropagation(); this._noClickUntil = Date.now() + 500; this._stSheet = "__maintenance"; this._force(); });
    root.addEventListener("click", (e) => { if (!e.target.closest("[data-plan]")) return; e.stopPropagation(); this._planSheet = true; this._planDraft = null; this._force(); });
    root.addEventListener("click", (e) => { if (!e.target.closest("[data-limit]")) return; e.stopPropagation(); this._noClickUntil = Date.now() + 500; this._openChargeTarget(); });
    root.addEventListener("click", (e) => { const t = e.target.closest("[data-cl-tile]"); if (!t || t.dataset.clTile !== "stopped") return; e.stopPropagation(); this._clAsk(); });
    root.addEventListener("pointerdown", (e) => {
      if (e.button > 0 || e.target.closest("[data-id],[data-tp],[data-more],[data-himore],.hpanel,[data-page],[data-plan],[data-limit],[data-ms],[data-seats],[data-cl-resume]")) return;
      const t = e.target.closest("[data-ent],[data-open]"); if (!t) return;
      st = { t, x: e.clientX, y: e.clientY, held: false };
      st.timer = setTimeout(() => { if (st) { st.held = true; try { navigator.vibrate && navigator.vibrate(15); } catch (_) {} this._hold(st.t); } }, 520);
    });
    root.addEventListener("pointermove", (e) => { if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) { clearTimeout(st.timer); st.moved = true; } });
    const end = (cancel) => { if (!st) return; clearTimeout(st.timer); const s = st; st = null; if (!cancel && !s.held && !s.moved) this._tap(s.t); };
    root.addEventListener("pointerup", () => end(false));
    root.addEventListener("pointercancel", () => end(true));
    root.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-ent]")) e.preventDefault(); });
  }
  /* Every popup is a drawer (UI.drawer in ui/ui-tools.js, shared with the Control Center). The card only says which sheet is
     shown (class show); this turns that into the shared entrance and exit. Any close (×, background, Esc, swipe) runs the
     same spring, and the sheet can be grabbed again mid-animation. */
  _swipe(box, sheet) {
    const d = UI.drawer(sheet, { box: () => box, open: () => sheet.classList.contains("show"), dismiss: () => { this._closeTop(); return !sheet.classList.contains("show"); }, /* still shown: only a question above another sheet went, so the window springs back */
      phone: "(max-width: 639px)", zone: 84, grip: ".hd,.vtop", close: "[data-close]" });
    let open = false;
    new MutationObserver(() => {
      const show = sheet.classList.contains("show"); if (show === open) return; open = show;
      if (show) { sheet.classList.remove("closing"); return d.enter(); }
      sheet.classList.add("closing"); /* stays drawn while it slides away */
      d.leave(() => sheet.classList.remove("closing"));
    }).observe(sheet, { attributes: true, attributeFilter: ["class"] });
  }
  /* Statistics sheet: owned by CompanionStats (source/companion-stats.js). The card keeps only which sheet is open (_stSheet). */
  _stats() {
    if (Object.hasOwn(this, "_statsPart") && this._statsPart) return this._statsPart; /* own instance only: an object derived from a card never shares the card's statistics */
    return this._statsPart = new CompanionStats({ hass: () => this._hass, rawHass: () => this._rawHass, config: () => this._c, entity: (id) => this._eobj(id),
      entityId: (key) => this._id(key), fmtNum: (v, d) => this._fmtNum(v, d), batteryKwh: () => this._battKwh(), more: (id) => { this._closeSheet(); return this._act({ action: "more-info" }, id); } });
  }
  /* Power window: owned by CompanionPower (source/companion-power.js). It is a sheet of its own kind of _stSheet ("__power"). */
  _power() {
    if (Object.hasOwn(this, "_powerPart") && this._powerPart) return this._powerPart;
    return this._powerPart = new CompanionPower({ hass: () => this._hass, rawHass: () => this._rawHass, entity: (id) => this._eobj(id), more: (id) => { this._closeSheet(); return this._act({ action: "more-info" }, id); } });
  }
  _powerTile(t) { return t.classList.contains("tile") && !!t.dataset.ent && t.dataset.ent === this._id("sensor.power_status"); }
  _statable(id) { return statsAvailable(id, id && this._eobj(id)); }
  /* Charging Costs, Charge Assignment Prompt and Refuelling strip: each owns its state in its own module (companion-charge-cost.js,
     companion-charge-prompt.js, companion-refuel.js); the card passes only these explicit dependencies. Backend prompts stay in the bridge (_compChargePrompt, _compRefuelPrompt). */
  _featureDeps() {
    return { hass: () => this._hass, rawHass: () => this._rawHass, config: () => this._c, el: () => this._el, owner: () => this._companion,
      generation: () => this._compGeneration, connected: () => this.isConnected, toast: (text, kind) => this._toast(text, kind), shadow: () => this.shadowRoot,
      reload: () => this._loadRemote(), force: () => this._force() };
  }
  _refuelPart() {
    if (Object.hasOwn(this, "_refuel") && this._refuel) return this._refuel;
    return this._refuel = new CompanionRefuel({ ...this._featureDeps(), prompt: () => this._compRefuelPrompt, setPrompt: (value) => { this._compRefuelPrompt = value; },
      preview: () => !!this._isCompanionPreview, openFuelHistory: (time) => {
        this._compOpenCosts = true; this._compOpenFuel = Number(time) || true; /* the refuelling's own time: Costs shows the period that holds it */
        const tab = this._enSheet ? this._enEl?.querySelector('[data-en-mode="costs"]') : null;
        if (tab) { tab.click(); return; } /* the sheet is already open: switch to its costs tab; the refuellings scroll into view there */
        this._enSheet = true; this._force(); } });
  }
  _renderRefuelPrompt() { this._refuelPart().render(); } /* bridge adapter: a new backend refuelling paints at once */
  _chargePromptPart() {
    if (Object.hasOwn(this, "_chargePrompt") && this._chargePrompt) return this._chargePrompt;
    return this._chargePrompt = new CompanionChargePrompt({ ...this._featureDeps(), prompt: () => this._compChargePrompt, clearPrompt: () => { this._compChargePrompt = null; },
      preview: () => !!this._isCompanionPreview, previewMode: () => this._previewMode, previewDone: () => { this._previewChargePromptDone = true; },
      openCosts: () => { this._compOpenCosts = true; this._enSheet = true; this._force(); } });
  }
  _renderChargePrompt() { this._chargePromptPart().render(); } /* bridge adapter: a new backend prompt paints at once */
  _chargeCostPart() {
    if (Object.hasOwn(this, "_chargeCost") && this._chargeCost) return this._chargeCost;
    return this._chargeCost = new CompanionChargeCost({ ...this._featureDeps(), num: (id) => this._n(id), str: (id) => this._s(id),
      demo: () => !!this._isCompanionPreview && this._previewMode !== "live", live: () => !this._previewSourceHass || this._previewMode === "live" });
  }
  /* Compatibility for tests and older callers. */
  get _stEl() { return this._statsPart?.el || null; }
  get _stCache() { return this._statsPart?.cache || null; }
  set _stCache(v) { this._stats().cache = v; }
  _statLoad(d, id) { return this._stats().load(d, id); }
  _statFetch(id, period, start) { return this._stats().fetch(id, period, start); }
  _cfgOf(t, k) { try { return t.dataset[k] ? JSON.parse(t.dataset[k]) : null; } catch (_) { return null; } }
  _battKwh() { const o = Number(this._c.battery_kwh); return o > 0 ? o : autoKwh(this._hass, this._c); }
  _hasFuel() { return hasFuel(this._hass, this._c); }
  _tap(t) {
    if (t.id === "status" && !t.dataset.tap && this._s("lock.doors") !== null) { this._noClickUntil = Date.now() + 500; this._lockSheet = true; return this._force(); }
    if (t.dataset.energy && !t.dataset.tap) { this._noClickUntil = Date.now() + 500; this._enSheet = true; return this._force(); }
    if (t.dataset.open && !t.dataset.tap) { this._noClickUntil = Date.now() + 500; this._view = t.dataset.open; return this._force(); }
    const custom=(this._c.info_custom||[]).find(x=>x.entity===t.dataset.ent);
    if (t.classList.contains("total") && !t.dataset.tap && !this._cfgOf(t, "tap")) { this._noClickUntil = Date.now() + 500; this._stSheet = "__range"; return this._force(); } /* the big range number opens its own window */
    const pick = !!custom && !custom.tap_action && NUMBER_ID.test(custom.entity); /* number chips choose a value unless another action was saved */
    if (!pick && !t.dataset.tap && !custom?.tap_action && t.classList.contains("tile") && this._statable(t.dataset.ent)) { this._noClickUntil = Date.now() + 500; this._stSheet = t.dataset.ent; return this._force(); }
    if (!custom && !t.dataset.tap && this._powerTile(t)) { this._noClickUntil = Date.now() + 500; this._stSheet = "__power"; return this._force(); }
    this._act(this._cfgOf(t, "tap") || custom?.tap_action || { action: pick ? "choose-value" : "more-info" }, t.dataset.ent);
  }
  _hold(t) {
    if((this._c.info_custom||[]).some(x=>x.entity===t.dataset.ent))return this._act({action:"more-info"},t.dataset.ent);
    const a = this._cfgOf(t, "hold");
    if (a) return this._act(a, t.dataset.ent);
    if (this._powerTile(t) || (t.classList.contains("tile") && this._statable(t.dataset.ent))) return this._act({ action: "more-info" }, t.dataset.ent); /* long press keeps the Home Assistant details window */
    this._tap(t);
  }
  _act(cfg, ent) {
    const id = cfg.entity || ent, readOnly = /^(sensor|binary_sensor|weather|sun|zone|person|device_tracker|event|image|camera|calendar)\./.test(id || "");
    const a = cfg.action === "toggle" && readOnly ? "more-info" : cfg.action || "more-info"; /* these domains cannot be toggled */
    if(cfg.confirmation&&(a==="toggle"||(["perform-action","call-service"].includes(a)&&/\.(turn_on|turn_off|press)$/.test(cfg.perform_action||cfg.service||"")))){return this._ask({id:"custom",key:"custom",customAction:{...cfg,confirmation:false},entity:ent});}
    if (a === "choose-value" && NUMBER_ID.test(id || "")) { this._noClickUntil = Date.now() + 500; this._numSheet = { id, values: Array.isArray(cfg.values) ? cfg.values.map(Number).filter(Number.isFinite) : [], draft: null }; return this._force(); } /* opening only: nothing is sent until a value is pressed */
    if (a === "more-info" || a === "choose-value") { if (id) this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: id } })); return; }
    if (a === "toggle") return this._hass.callService("homeassistant", "toggle", { entity_id: id }).catch((err) => this._failToast(err));
    if (a === "call-service" || a === "perform-action") {
      const [dom, svc] = String(cfg.service || cfg.perform_action || "").split(".");
      if (!dom || !svc) return this._toast("Invalid service in action", "error");
      return this._hass.callService(dom, svc, { ...(cfg.data || cfg.service_data || {}), ...(cfg.target || {}) })
        .then(() => this._toast("Action sent", "ok")).catch((err) => this._toast(tError(err?.message) || T("The action failed"), "error"));
    }
    if (a === "navigate" && /^\/(?!\/)/.test(String(cfg.navigation_path || ""))) { history.pushState(null, "", cfg.navigation_path); window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } })); return; }
    if (a === "url" && /^(https?:\/\/|\/(?!\/))/i.test(String(cfg.url_path || ""))) window.open(cfg.url_path, "_blank", "noopener,noreferrer"); // safety: no javascript:/data:
  }

  /* ───── value picker of number / input_number chips ───── */
  _numModel() {
    const s = this._numSheet, o = this._eobj(s.id), a = o?.attributes || {}, num = (v) => (v === undefined || v === null || v === "" ? NaN : Number(v));
    const min = num(a.min), max = num(a.max), step = num(a.step) > 0 ? num(a.step) : 1, cur = o ? num(o.state) : NaN;
    const list = s.values.filter((v) => !(v < min) && !(v > max)); /* values the entity would refuse are not offered */
    const snap = (v) => { const base = Number.isFinite(min) ? min : 0; let x = base + Math.round((v - base) / step) * step; if (x > max) x -= step; if (x < min) x = min; return Number(x.toFixed(Math.max(decimalsOf(step), decimalsOf(base)))); };
    const draft = s.draft ?? (Number.isFinite(cur) ? cur : Number.isFinite(min) ? min : 0);
    const fmt = (v) => this._fmtNum(v, Math.min(6, decimalsOf(v))), unit = a.unit_of_measurement || "";
    return { o, min, max, step, cur, list, snap, draft, fmt, unit, off: !o || o.state === "unavailable", withUnit: (v) => `${fmt(v)} ${unit}`.trim() };
  }
  _numRender(box) {
    const s = this._numSheet, m = this._numModel(), item = (this._c.info_custom || []).find((x) => x.entity === s.id);
    const title = item?.label || m.o?.attributes?.friendly_name || s.id, dis = m.off ? " disabled" : "", ranged = Number.isFinite(m.min) && Number.isFinite(m.max);
    const key = [s.id, title, m.o?.state, m.min, m.max, m.step, m.unit, m.list.join(","), T("Set")].join("|");
    if (this._numShown === s && box.querySelector("[data-num-root]")?.dataset.numRoot === key) return; /* an unchanged picker is not redrawn under the finger; a new opening always is, without the value left from the last time */
    this._numShown = s;
    box.className = "box confirm lk";
    const body = m.list.length
      ? `<div class="nvgrid">${m.list.map((v) => `<button type="button" data-num-v="${v}" class="${v === m.cur ? "on" : ""}" aria-pressed="${v === m.cur}"${dis}>${esc(m.fmt(v))}</button>`).join("")}</div>`
      : `<div class="nvstep"><button type="button" data-num-step="-1" aria-label="-"${dis}>−</button><output data-num-out>${esc(m.withUnit(m.draft))}</output><button type="button" data-num-step="1" aria-label="+"${dis}>+</button></div>${ranged ? `<input type="range" class="nvrange" data-num-range min="${m.min}" max="${m.max}" step="${m.step}" value="${m.draft}" aria-label="${esc(title)}"${dis}>` : ""}<button type="button" class="cpsave" data-num-set${dis}>${esc(T("Set"))}</button>`;
    box.innerHTML = `${sheetHd("sliders", title)}<div data-num-root="${esc(key)}"><div class="lkb"><div class="lkt">${esc(m.off ? T("Unavailable") : Number.isFinite(m.cur) ? m.withUnit(m.cur) : "--")}</div></div>${body}</div>`;
  }
  _numDraft(value) {
    const m = this._numModel(), box = this._el.box; this._numSheet.draft = m.snap(value);
    const out = box.querySelector("[data-num-out]"), range = box.querySelector("[data-num-range]");
    if (out) out.textContent = m.withUnit(this._numSheet.draft);
    if (range && Number(range.value) !== this._numSheet.draft) range.value = this._numSheet.draft;
  }
  _numClick(e) {
    const b = this._numSheet && e.target.closest("[data-num-v],[data-num-step],[data-num-set]");
    if (!b) return false;
    const m = this._numModel();
    if (b.dataset.numStep) this._numDraft(m.draft + Number(b.dataset.numStep) * m.step);
    else this._numSend(b.dataset.numV !== undefined ? Number(b.dataset.numV) : m.draft);
    return true;
  }
  _numSend(value) {
    const id = this._numSheet.id, o = this._eobj(id);
    this._closeSheet();
    if (!o || o.state === "unavailable") return this._toast(T("Unavailable"), "error"); /* re-checked at the moment of execution */
    return this._act({ action: "perform-action", perform_action: `${id.split(".")[0]}.set_value`, target: { entity_id: id }, data: { value } }, id);
  }

  /* ───── number picker (adapted from deepal-number-picker) ───── */
  /* if an image breaks, try the next source in the chain (_heroSrc), otherwise hide it */
  _imgChain(img, keyAttr) {
    img.addEventListener("error", () => {
      const n = Number(img.dataset.i) + 1, next = this._heroSrc(img.dataset[keyAttr], n);
      if (next) { img.dataset.i = String(n); img.src = next; } else img.style.visibility = "hidden";
    });
  }
  /* climate window: CompanionClimate (source/companion-climate.js) */
  _pqSync(root) { this._climate.quickSync(root); }
  /* state of the heating/ventilation buttons (and of the layers when we show the seats) */
  _seatSync(root, layers) {
    for (const [id, key, , , , , layer] of INT_SPOTS) {
      const lv = this._level(key), max = this._obj(key)?.attributes?.max ?? 3;
      if (layers) { const L = root.querySelector(`img[data-l="${layer}"]`); if (L) { L.classList.toggle("on", lv > 0); L.style.opacity = lv > 0 ? String(key.startsWith("switch.") ? 1 : 0.4 + 0.6 * (lv / max)) : ""; } }
      for (const b of root.querySelectorAll(`[data-spot="${id}"]`)) {
        b.classList.toggle("lv", lv > 0);
        const bars = b.querySelectorAll(".lvl i"); bars.forEach((i, k) => i.classList.toggle("f", k < lv));
        const lvl = b.querySelector(".lvl"); if (lvl) lvl.hidden = key.startsWith("switch.");
        b.setAttribute("aria-pressed", String(lv > 0));
      }
    }
  }
  _renderVehicle(v) {
    const el = this._el, c = this._c, view = this._view === "seats" || this._view === "climate" ? this._view : "iso";
    el.vsheet.classList.toggle("show", this._vsheetOpen());
    this.shadowRoot.getElementById("vtitle").textContent = view === "iso" ? T("Car View") : view === "climate" ? T("Climate") : T("Seats & steering wheel");
    if (!this._vsheetOpen()) { this._lastV = undefined; return; }
    el.vtabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.vv === view));
    el.vgi.classList.toggle("off", view !== "iso"); el.vgc.classList.toggle("off", view !== "climate"); el.vgs.classList.toggle("off", view !== "seats");
    /* transition effect: only the tab selection slides; the content changes plainly (soft fade) */
    {
      const pane = view === "iso" ? el.vgi : view === "climate" ? el.vgc : el.vgs;
      UI.pill(el.vtabs);
      if (this._lastV !== undefined && this._lastV !== view) {
        pane.classList.remove("slide"); void pane.offsetWidth; pane.classList.add("slide");
      }
      this._lastV = view;
    }
    if (view === "iso") {
      this._isoRender(v);
    } else if (view === "seats") {
      this._seatSync(el.vseats, true);
    } else {
      this._pcFetch(true); this._pqSync(el.vclim);
      const on = this._climateIsOn(), steer = this._level("switch.steering_wheel_heating") > 0;
      const im = el.dash.querySelector("img"), k = steer ? "dash_off_steer" : "dash_off";
      if (im.dataset.key !== k) { im.dataset.key = k; im.dataset.i = "0"; im.style.visibility = ""; im.src = this._heroSrc(k, 0); }
      el.dash.classList.toggle("air", on);
      const fan = parseFloat(this._s("sensor.climate_fan_level"));
      this._airTone(this._climate.shown());
      el.dash.querySelector(".air").style.setProperty("--sp", String(Number.isFinite(fan) ? Math.min(1.9, Math.max(0.7, 0.65 + fan * 0.16)) : 1));
      this._climate.airSync(on);
      const inside = this._n("sensor.inside_temperature"), fanTxt = this._s("sensor.climate_fan_level");
      el.dov.innerHTML = `<div class="dscr"><div class="dbig">${inside === null ? "--" : this._fmtNum(inside, 1)}<small>${esc(this._unit("sensor.inside_temperature") || "°C")}</small></div>
        <div class="dst ${on ? "on" : ""}"><i></i>${esc(T(on ? "On" : "Off"))}</div></div>`;
      const no = this._tgt();
      el.pk.hidden = !no;
      if (no) this._climate.fieldSync(no);
    }
  }
}

/* ───────────────────────── Settings (UI) ─────────────────────────
 * One shared element used both inside the card (saved on the device)
 * and in the Home Assistant editor (saved in the card YAML). */
const ALL_FILES = { ...HERO_FILES, ...DASH_FILES };
const heroBases = (c) => (c.image_path ? [normPath(c.image_path)] : [`${SCRIPT_BASE}images/car/`]);
/* heroBases is only an address prefix; the caller adds the version query for built-in photos (see _probe). */

/* "Energy" sheet: a separate file (energy/energy.js), loads only when the battery tile is tapped */
let _enP = null;
function loadEnergy() {
  if (_enP) return _enP;
  const Eg = () => window.__DEEPAL_S05_ENERGY;
  return (_enP = new Promise((res) => {
    const ok = () => { const E = Eg(); if (E && E.init) { E.init({ T, tError, ico, esc, haFmt, haUnits, loaderHtml, resolveId, I18N }); I18N.addExtra(E.lang); res(true); } else bad(); };
    const bad = () => { _enP = null; res(false); };
    if (Eg() && Eg().init) return ok();
    const sc = document.createElement("script");
    sc.src = `${SCRIPT_BASE}energy/energy.js?v=${CARD_VERSION}`; sc.async = true; sc.onload = ok; sc.onerror = bad;
    document.head.appendChild(sc);
  }));
}

customElements.define(SETTINGS_TAG, DeepalS05Settings);
customElements.define(EDITOR_TAG, DeepalS05CardEditor);
customElements.define(TAG, DeepalS05Card);

window.customCards = window.customCards || [];
if (!window.customCards.some((x) => x.type === TAG)) {
  window.customCards.push({ type: TAG, name: "Deepal S05 Control Panel", description: "Control panel for the Deepal S05 (EV/PHEV): lock and climate controls, charging, tyres, doors and windows, interior, trip and fuel data, and a diagnostics page. Works with the Deepal Alternative integration.", preview: true, documentationURL: "https://github.com/rmxs/deepal-s05-card" });
}
console.info(`%c DEEPAL-S05-CARD %c v${CARD_VERSION} `, "background:#E20074;color:#fff;border-radius:4px 0 0 4px;padding:2px 4px", "background:#222;color:#fff;border-radius:0 4px 4px 0;padding:2px 4px");
})();
