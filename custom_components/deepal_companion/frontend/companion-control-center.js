/* Control Center (additive): one single-page dashboard on top of the existing Companion panel.
   Two primary destinations only (Overview, Settings). Every editor is opened through the shared overlay host and mounts the
   canonical existing page module (notifications, preconditioning, charger limit, maintenance, car log, health), so a setting is
   read and saved by exactly one controller. This is the only application: the old page addresses (#card, #sessions,
   #notifications ...) are routes into its workspaces (#control-center/<workspace>), handled by the panel's openRoute.
   Widget figures come from the existing backend operations; nothing is priced, aggregated over currencies or rounded here. */
import { preconditionStatus as canonicalPreconditionStatus } from "./companion-precondition.js?v=2.3.0&rev=20261231-36";
import { carLogGroup } from "./companion-car-log.js?v=2.3.0&rev=20261231-36";
import { buildRegistry, searchRegistry, fold as foldText } from "./settings-search.js?v=2.3.0&rev=20261231-36";
import { temperatureRing, temperatureChoice, durationChoice, minuteStepper, paintClimate, climateStep, bindHold, comfortControls, comfortRows, comfortSummary, CLIMATE_CSS, INTELLIGENT_CSS, intelligentControls, intelligentPreview, intelligentStart, intelligentProblem, intelligentSet, intelligentMark, bindIntelligentRange } from "./precondition-controls.js?v=2.3.0&rev=20261231-36";
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAY = 86400000;
/* Accent table and feature tones: generated from source/colour-tokens.json by scripts/build-tokens.cjs.
   Do not edit here; edit the token file and run npm run build. */
/*accentcopy:begin*/const ACCENTS = {
  "green": [[52, 211, 153], [52, 211, 153]],
  "blue": [[0, 145, 255], [0, 92, 190]],
  "violet": [[160, 105, 255], [105, 35, 210]],
  "amber": [[255, 191, 0], [200, 120, 0]],
  "rose": [[255, 50, 125], [205, 15, 95]],
  "cyan": [[0, 200, 235], [0, 115, 140]],
  "lime": [[130, 225, 0], [95, 155, 0]],
  "coral": [[255, 99, 71], [200, 55, 20]],
  "orange": [[255, 140, 0], [190, 84, 0]],
};/*accentcopy:end*/
/* Fixed product colours (dark, light): the identity of a feature family, independent of the selected accent and of the
   semantic ok/warn/bad colours. The accent stays for primary actions, selection, switches and focus. */
/*product:begin*/const PRODUCT = {
  charge: [[45, 212, 170], [13, 148, 118]],
  climate: [[96, 165, 250], [37, 99, 235]],
  heat: [[251, 146, 60], [204, 92, 16]],
  security: [[129, 161, 234], [67, 97, 190]],
  finance: [[167, 139, 250], [109, 77, 220]],
  service: [[236, 138, 96], [190, 90, 50]],
  neutral: [[148, 163, 184], [90, 100, 115]],
  health: [[52, 211, 153], [16, 150, 100]],
};/*product:end*/
/* The Overview's movable widget groups in factory order. The ids are stable: they never come from a translated name, a DOM
   index or a position, so a saved layout survives languages, updates and re-renders. */
const WIDGET_IDS = ["kpis", "agenda", "energy", "precondition", "charging", "sessions", "activity", "alerts", "maintenance", "location"];
const WIDGET_LABELS = { kpis: "Total expenses", agenda: "Upcoming", energy: "Energy Insights", precondition: "Preconditioning", charging: "Charging control", sessions: "Charging Sessions", activity: "Recent activity", alerts: "Quick alerts", maintenance: "Maintenance", location: "Map & Trips" };
/* what one Intelligent Climate decision says in the recent runs (the backend's reason codes) */
const INTEL_LABEL = { heating_needed: "Intelligent heating activated", cooling_needed: "Intelligent cooling activated", within_comfort_interval: "Skipped: cabin temperature within comfort interval", heating_not_needed: "Skipped: heating condition not met", cooling_not_needed: "Skipped: cooling condition not met", temperature_unavailable: "Skipped: cabin temperature unavailable", temperature_stale: "Skipped: cabin temperature stale" };
const FLEXIBLE_WIDGETS = ["energy", "precondition", "charging", "sessions", "activity"];
const STATUS_TEXT = { ok: "On track", due_soon: "Due soon", due: "Due", overdue: "Overdue", setup_required: "Setup required", unavailable: "Unavailable", disabled: "Disabled" };
const STATUS_TONE = { ok: "ok", due_soon: "warn", due: "warn", overdue: "bad", setup_required: "off", unavailable: "off", disabled: "off" };
const CAT_ICON = { security: "mdi:shield-check-outline", charging: "mdi:ev-station", others: "mdi:alert-outline" };
/* Schedule and plan days use Python's weekday(): 0 = Monday ... 6 = Sunday. */
/* the windows with a picture behind the header: name in the design kit, tone of the glow, height */
const SHEET_ART = { plan: ["plan", "charge"], quiet: ["quiet", "info"], schedules: ["climate", "climate"], comfort: ["climate", "climate"], "schedule-edit": ["morning", "heat", 330], protection: ["protection", "charge"], fuel: ["fuel", "heat", 330], maintenance: ["service", "service", 330] };
/* The Settings page: its categories by subject. Every id of settingsMarkup's list stands in exactly one group. */
const SETTINGS_GROUPS = [["Card & comfort", ["card", "comfort", "protection"]], ["Charging & costs", ["charger", "tariffs"]], ["Alerts & trips", ["alerts", "location-setup"]], ["Car & app", ["maintenance", "data", "app"]]];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/* Quick alerts: one representative existing rule per category (first available wins), then useful extras. */
const QUICK_RULES = [["charge_done"], ["unlocked", "open"], ["tires"], ["warn_crit", "warn"], ["battery_low", "fuel_low"], ["comfort"]];
const QUICK_FALLBACK = ["open", "warn", "key_battery", "fuel_low", "plugged_idle", "charge_interrupted", "lights", "offline"];
/* Icons and labels are the Alert Center's own (notification-rules.js EV), so a rule looks the same in both places. */
const RULE_META = {
  charge_done: { icon: "mdi:battery-check-outline", label: "Charging complete", group: "Charging" },
  plugged_idle: { icon: "mdi:power-plug-off-outline", label: "Plugged in, but not charging", group: "Charging" },
  charge_interrupted: { icon: "mdi:battery-charging-wireless-outline", label: "Charging interrupted", group: "Charging" },
  unlocked: { icon: "mdi:lock-open-variant-outline", label: "Unlocked vehicle", group: "Security" },
  open: { icon: "mdi:car-door", label: "Open window, door or trunk", group: "Security" },
  lights: { icon: "mdi:car-light-high", label: "Lights on", group: "Security" },
  tires: { icon: "mdi:car-tire-alert", label: "Tyre pressure", group: "Tyres" },
  warn_crit: { icon: "mdi:alert-octagon-outline", label: "Critical warning", group: "Vehicle warnings" },
  warn: { icon: "mdi:alert-outline", label: "Vehicle warning", group: "Vehicle warnings" },
  key_battery: { icon: "mdi:key-wireless", label: "Key battery", group: "Vehicle warnings" },
  battery_low: { icon: "mdi:battery-alert-variant-outline", label: "Low battery", group: "Battery & range" },
  fuel_low: { icon: "mdi:gas-station-outline", label: "Low fuel", group: "Battery & range" },
  comfort: { icon: "mdi:car-seat-heater", label: "Comfort functions left on", group: "Other alerts" },
  offline: { icon: "mdi:cloud-off-outline", label: "Lost connection to the vehicle", group: "Other alerts" },
};
const STYLE = `
.cc-offline{margin:0;padding:10px 16px;font-size:13px;line-height:1.45;background:rgba(var(--ds-warn,250,204,21),.12);color:var(--primary-text-color);border-bottom:1px solid rgba(var(--ds-warn,250,204,21),.35)}
:host{display:block;color:var(--primary-text-color);color-scheme:var(--deepal-scheme,dark)}
/* The accent is the Companion accent (--ds-ac, set on this element by the panel's palette or by build()); it drives the
   gauge, the switches, the call-to-action buttons and the selected states, never a fixed green. */
:host{--cc-ac-rgb:var(--ds-ac,52,211,153);--cc-ac:rgb(var(--cc-ac-rgb));--cp-ink:rgb(var(--ds-ac-ink,16,21,18));--cp-accent:var(--cc-ac);--cp-accent-text:color-mix(in srgb,var(--cc-ac) var(--cp-accent-keep,100%),var(--primary-text-color));--cp-on-edge:color-mix(in srgb,var(--cc-ac) var(--cp-edge-keep,100%),var(--primary-text-color));--cc-ink:var(--cp-ink);--cc-track:var(--cp-track,color-mix(in srgb,var(--primary-text-color,#fff) 49%,transparent));--cc-line:var(--cp-off-line,var(--divider-color))}
.cc{--pad:16px;--gap:12px;--wpad:14px;--wr:16px;max-width:1600px;margin:0 auto;padding:0 0 28px;font-size:14px}
.cc *{box-sizing:border-box}
.cc-sheet{box-sizing:border-box}
.cc h2,.cc h3,.cc h4,.cc p{margin:0}
.cc button{font:inherit;cursor:pointer;touch-action:manipulation}
:where(.cc,.cc-sheet,.dock) :where(button,select,input,textarea){color:inherit}
.cc :focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px;border-radius:10px}
/* P5 WS10: the sheets live outside .cc, so they need the same keyboard focus ring */
.cc-sheet :focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}
.cc-sheet .ccsw input:focus-visible{outline:0}
.cc-head{display:block}
.cc-id{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 220px}
.cc-mark{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:12px;background:rgba(var(--cc-ac-rgb),.14);color:var(--cc-ac)}
.cc-mark ha-icon{--mdc-icon-size:20px}
.cc-idtext{min-width:0}
.cc-idtext strong{display:block;font-size:16px;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere}
.cc-idtext span{display:block;font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.cc-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cc-tabs{display:flex;padding:3px;gap:3px;border-radius:12px;border:1px solid var(--divider-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.04)}
.cc-tabs button{border:0;background:transparent;padding:7px 13px;border-radius:9px;font-size:12.5px;font-weight:600;color:var(--secondary-text-color);min-height:34px}
.chip-health{display:inline-flex;align-items:center;gap:7px;padding:7px 11px;border-radius:999px;border:1px solid var(--divider-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.04);font-size:12px;font-weight:600;min-height:34px;color:var(--secondary-text-color)}
.chip-health[data-tone=ok]{color:rgb(var(--ds-ok,52,211,153));border-color:rgba(var(--ds-ok,52,211,153),.35);background:rgba(var(--ds-ok,52,211,153),.1)}
.chip-health[data-tone=warn]{color:rgb(var(--ds-warn,250,204,21));border-color:rgba(var(--ds-warn,250,204,21),.4);background:rgba(var(--ds-warn,250,204,21),.1)}
.chip-health[data-tone=bad]{color:rgb(var(--ds-bad,248,113,113));border-color:rgba(var(--ds-bad,248,113,113),.4);background:rgba(var(--ds-bad,248,113,113),.1)}
.chip-health ha-icon{--mdc-icon-size:17px}
.chip-health span{white-space:nowrap}
.chip-attn{display:inline-flex;align-items:center;gap:7px;padding:7px 11px;border-radius:999px;min-height:34px;font-size:12px;font-weight:650;color:rgb(var(--cc-attn));border:1px solid rgba(var(--cc-attn),.45);background:rgba(var(--cc-attn),.12)}
.chip-attn[hidden]{display:none}
.chip-attn span{white-space:nowrap}
.chip-attn[data-tone=bad]{--cc-attn:var(--ds-bad,248,113,113)}
.chip-attn ha-icon{--mdc-icon-size:17px}
.ghost{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--divider-color);background:transparent;border-radius:11px;padding:8px 12px;font-size:12.5px;font-weight:600;min-height:36px}
.ghost ha-icon{--mdc-icon-size:17px}
.ghost:hover{background:rgba(var(--rgb-primary-text-color,255,255,255),.05)}
.ghost.icon-only{width:40px;flex:0 0 auto;justify-content:center;padding:8px}
.cta{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:0;border-radius:11px;padding:10px 14px;min-height:40px;font-size:13px;font-weight:700;background:var(--cc-ac);color:var(--cc-ink)}
.cta ha-icon{--mdc-icon-size:17px}
.cta:disabled{opacity:.5;cursor:default}
.cc-select{display:block;min-width:0;font:inherit;font-size:12.5px;padding:8px 10px;border-radius:10px;border:1px solid var(--divider-color);background:var(--card-background-color);color:inherit}
.cc-page{display:flex;align-items:flex-end;justify-content:space-between;gap:14px;flex-wrap:wrap;padding:2px 2px 16px}
.cc-page h2{font-size:30px;line-height:1.05;font-weight:750;letter-spacing:-.035em}
.cc-page p{font-size:12px;color:var(--secondary-text-color);margin-top:5px;overflow-wrap:anywhere}
.cc-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap);align-items:start}
/* Widget identity: every card keeps the same grid, radius and spacing, but carries its own tone — a tinted surface, a
   tinted icon tile and tone-coloured details — so the dashboard is not a wall of identical dark rectangles. The tone
   defaults to the configured accent; no fixed green is hard-coded. */
.w{position:relative;display:flex;flex-direction:column;gap:12px;min-width:0;border:1px solid var(--cc-line);border-radius:var(--wr);padding:var(--wpad);background:linear-gradient(168deg,rgba(var(--tone-rgb,var(--cc-ac-rgb)),.10),rgba(var(--tone-rgb,var(--cc-ac-rgb)),0) 46%),var(--card-background-color);box-shadow:0 1px 2px rgba(0,0,0,.14)}
.w[data-tone=info]{--tone-rgb:var(--ds-info,121,173,255)}
.w[data-tone=ok]{--tone-rgb:var(--ds-ok,52,211,153)}
.w[data-tone=warn]{--tone-rgb:var(--ds-warn,250,204,21)}
.w[data-tone=bad]{--tone-rgb:var(--ds-bad,248,113,113)}
.w-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}
.w-id{display:flex;align-items:center;gap:10px;min-width:0}
.w-ico{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:11px;color:rgb(var(--tone-rgb,var(--cc-ac-rgb)));background:rgba(var(--tone-rgb,var(--cc-ac-rgb)),.15)}
.w-ico ha-icon{--mdc-icon-size:18px}
.w-title{min-width:0}.w-title h3{overflow:hidden;text-overflow:ellipsis}
.w-title h3{font-size:15px;font-weight:700;letter-spacing:-.012em}
.w-title p{font-size:11.5px;color:var(--secondary-text-color);margin-top:3px;overflow-wrap:anywhere}
.w-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.w-tools .cc-select{max-width:190px}
/* one prominent number per widget, with its unit and a quiet explanation under it */
.hero{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;min-width:0}
.hero b{font-size:40px;line-height:.95;font-weight:750;letter-spacing:-.045em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.hero em{font-style:normal;font-size:14px;font-weight:600;color:var(--secondary-text-color)}
.hero small{flex:1 1 100%;font-size:11.5px;color:var(--secondary-text-color);margin-top:2px;overflow-wrap:anywhere}
.hero[data-state=empty] b{font-size:20px;color:var(--secondary-text-color)}
.hero.word b{font-size:24px;letter-spacing:-.025em}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:8px}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.tile{display:flex;flex-direction:column;align-items:flex-start;gap:7px;padding:9px 10px;border-radius:12px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.03);min-width:0;min-height:84px}
.tile[data-on=true]{border-color:rgba(var(--tone-rgb,var(--cc-ac-rgb)),.45);background:rgba(var(--tone-rgb,var(--cc-ac-rgb)),.10)}
.tile>ha-icon{--mdc-icon-size:19px;color:var(--secondary-text-color)}
.tile[data-on=true]>ha-icon{color:rgb(var(--tone-rgb,var(--cc-ac-rgb)))}
.tile strong{font-size:11.5px;font-weight:600;line-height:1.25;overflow-wrap:anywhere}
.tile .ccsw{margin-top:auto}
.dist{display:flex;gap:2px;height:8px;border-radius:999px;overflow:hidden;background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.dist i{display:block;height:100%;min-width:2px}
.dist-key{display:flex;flex-wrap:wrap;gap:10px;font-size:11px;color:var(--secondary-text-color)}
.dist-key span{display:inline-flex;align-items:center;gap:5px}
.dist-key i{width:7px;height:7px;border-radius:2px}
.seg{display:flex;padding:3px;gap:3px;border-radius:11px;border:1px solid var(--divider-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.04)}
.seg button{border:0;background:transparent;padding:6px 11px;border-radius:8px;font-size:12px;font-weight:600;color:var(--secondary-text-color);min-height:30px}
.kpis{grid-column:1/-1;display:grid;grid-template-columns:repeat(var(--kpi-cols,4),minmax(0,1fr));gap:var(--gap)}
.kpi{display:grid;gap:4px;text-align:left;border:1px solid var(--divider-color);border-radius:var(--wr);padding:var(--wpad);background:var(--card-background-color);min-width:0;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.kpi:hover{border-color:rgba(var(--cc-ac-rgb),.4)}
.kpi-top{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--secondary-text-color);min-width:0}
.kpi-top ha-icon{--mdc-icon-size:16px;flex:none;color:var(--cc-ac)}
.kpi-top span{overflow-wrap:anywhere}
/* the period follows the name on a wide screen and has its own line on a phone, the same way in every language */
.kpi-top:has(>.kpi-per){display:block}.kpi-per>i{font-style:normal;white-space:pre}@media(max-width:700px){.kpi-per{display:block}.kpi-per>i{display:none}}
.kpi b{font-size:28px;line-height:1.15;letter-spacing:-.03em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.kpi small{font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.kpi[data-state=empty] b{font-size:22px;color:var(--secondary-text-color)}
.kpi[data-tone=warn] .kpi-top ha-icon{color:rgb(var(--ds-warn,250,204,21))}
.kpi[data-tone=bad] .kpi-top ha-icon{color:rgb(var(--ds-bad,248,113,113))}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:8px}
.stat{min-width:0;padding:9px 10px;border-radius:12px;background:rgba(var(--rgb-primary-text-color,255,255,255),.04);border:1px solid var(--divider-color)}
.stat span{display:block;font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.stat b{display:block;margin-top:2px;font-size:16px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.stat b em{font-style:normal;font-size:10.5px;color:var(--secondary-text-color);letter-spacing:0}
.chart{position:relative;min-width:0}
.chart svg{display:block;width:100%;height:auto;overflow:visible}
.chart .c-grid{stroke:var(--divider-color);stroke-width:1;opacity:.5}
.chart .c-lab{fill:var(--secondary-text-color);font-size:9px}
.chart .c-peak{fill:var(--primary-text-color);font-size:11px;font-weight:700}
.chart .c-bar{transition:opacity .15s}
.chart .c-bar:hover{opacity:.75}
.legend{display:flex;flex-wrap:wrap;gap:10px;font-size:11px;color:var(--secondary-text-color)}
.legend i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:middle}
.note{font-size:11.5px;line-height:1.5;color:var(--secondary-text-color);overflow-wrap:anywhere}
.err{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11.5px;line-height:1.5;color:rgb(var(--ds-bad,248,113,113))}
.err button{border:1px solid rgba(var(--ds-bad,248,113,113),.4);background:transparent;color:inherit;border-radius:8px;padding:4px 9px;font-size:11px;min-height:28px}
.empty{display:grid;place-items:center;gap:6px;padding:22px 12px;border:1px dashed var(--divider-color);border-radius:12px;text-align:center;font-size:12.5px;color:var(--secondary-text-color)}
.empty ha-icon{--mdc-icon-size:22px;opacity:.7}
.sk{border-radius:12px;background:linear-gradient(90deg,rgba(var(--rgb-primary-text-color,255,255,255),.05),rgba(var(--rgb-primary-text-color,255,255,255),.1),rgba(var(--rgb-primary-text-color,255,255,255),.05));background-size:200% 100%;animation:sk 1.4s ease-in-out infinite;min-height:14px}
@keyframes sk{0%{background-position:0 0}100%{background-position:-200% 0}}
.rows{display:grid;gap:2px}
.row{display:flex;align-items:center;gap:10px;min-height:40px;padding:7px 0;border-bottom:1px solid var(--divider-color)}
.row:last-child{border-bottom:0}
.rw-lab{flex:1;min-width:0;font-size:12.5px;line-height:1.35;overflow-wrap:anywhere}
.rw-lab small{display:block;font-size:10.5px;color:var(--secondary-text-color);margin-top:1px}
.rw-val{flex:none;max-width:52%;text-align:right;font-size:12px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.rw-val strong{display:block;font-size:13px;color:var(--primary-text-color);font-variant-numeric:tabular-nums}
/* The switch itself is the shared one (source/companion-shared.css); this is only its touch area and the invisible checkbox. */
.ccsw{position:relative;display:grid;align-items:center;flex:none;width:44px;height:44px;cursor:pointer;touch-action:manipulation}
.ccsw input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer;z-index:1}
.banner{display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:11px;font-size:11.5px;line-height:1.45;border:1px solid rgba(var(--ds-warn,250,204,21),.4);background:rgba(var(--ds-warn,250,204,21),.1);color:rgb(var(--ds-warn,250,204,21));overflow-wrap:anywhere}
.banner ha-icon{--mdc-icon-size:16px;flex:none}
.banner[data-tone=bad]{border-color:rgba(var(--ds-bad,248,113,113),.4);background:rgba(var(--ds-bad,248,113,113),.1);color:rgb(var(--ds-bad,248,113,113))}
.banner[data-tone=info]{border-color:var(--divider-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.04);color:var(--secondary-text-color)}
.chip{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(var(--rgb-primary-text-color,255,255,255),.07);border:1px solid var(--divider-color);color:var(--secondary-text-color);width:max-content;max-width:100%}
.chip[data-tone=ok]{color:rgb(var(--ds-ok,52,211,153));background:rgba(var(--ds-ok,52,211,153),.12);border-color:rgba(var(--ds-ok,52,211,153),.35)}
.chip[data-tone=warn]{color:rgb(var(--ds-warn,250,204,21));background:rgba(var(--ds-warn,250,204,21),.12);border-color:rgba(var(--ds-warn,250,204,21),.35)}
.chip[data-tone=bad]{color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.12);border-color:rgba(var(--ds-bad,248,113,113),.35)}
.chip[data-tone=ac]{color:var(--cc-ac);background:rgba(var(--cc-ac-rgb),.14);border-color:rgba(var(--cc-ac-rgb),.35)}
.acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto}
.acts>*{flex:1 1 auto}
.acts .ghost{justify-content:center}
.act-tile{display:flex;align-items:center;gap:9px;width:100%;min-width:0;padding:10px 11px;border:1px solid var(--divider-color);border-radius:11px;background:transparent;text-align:left;min-height:44px}
.act-tile:hover{border-color:rgba(var(--cc-ac-rgb),.4);background:rgba(var(--rgb-primary-text-color,255,255,255),.04)}
.act-tile ha-icon{--mdc-icon-size:17px;flex:none;color:var(--cc-ac)}
.act-tile span{min-width:0;font-size:12.5px;font-weight:600;overflow-wrap:anywhere}
.act-tile small{display:block;font-weight:400;font-size:10.5px;color:var(--secondary-text-color);margin-top:1px}
.ev{display:grid;gap:2px}
.ev-row{display:flex;align-items:center;gap:9px;padding:7px 0;border-bottom:1px solid var(--divider-color);min-width:0}
.ev-row:last-child{border-bottom:0}
.ev-ico{display:grid;place-items:center;flex:none;width:28px;height:28px;border-radius:9px;background:rgba(var(--rgb-primary-text-color,255,255,255),.06);color:var(--secondary-text-color)}
.ev-ico[data-cat]{color:rgb(var(--tone));background:rgba(var(--tone),.15)}
.ev-ico ha-icon{--mdc-icon-size:15px}
/* the text keeps its longest word whole; a long time (a charge over noon) then breaks after its dash instead */
.ev-txt{flex:1;min-width:min-content;max-width:calc(100% - 79px);font-size:12px;line-height:1.35;overflow-wrap:break-word}
.ev-txt strong{display:block;font-size:12.5px;font-weight:600}
.ev-stamp{flex:0 1 auto;max-width:max(66px,34%);text-align:right;font-size:10.5px;line-height:1.3;color:var(--secondary-text-color);text-wrap:balance}
.ev-stamp small{display:block;font-size:10px}
.ev-txt small{display:block;font-size:10.5px;color:var(--secondary-text-color);margin-top:1px}
.ev-cnt{display:flex;gap:6px;flex-wrap:wrap}
.ev-cnt span{font-size:11px;padding:3px 8px;border-radius:8px;background:rgba(var(--rgb-primary-text-color,255,255,255),.05);color:var(--secondary-text-color)}
.cat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:var(--gap)}
.cat{display:flex;flex-direction:column;gap:8px;align-items:flex-start;text-align:left;border:1px solid var(--divider-color);border-radius:var(--wr);padding:var(--wpad);background:var(--card-background-color);min-width:0;min-height:110px}
.cat-text{min-width:0;display:grid;gap:3px}
.cat:hover{border-color:rgba(var(--cc-ac-rgb),.45);background:rgba(var(--cc-ac-rgb),.05)}
.cat-ico{display:grid;place-items:center;width:34px;height:34px;border-radius:11px;background:rgba(var(--cc-ac-rgb),.13);color:var(--cc-ac)}
.cat-ico ha-icon{--mdc-icon-size:18px}
.cat b{font-size:13.5px;overflow-wrap:anywhere}
.cat small{font-size:11.5px;line-height:1.45;color:var(--secondary-text-color);overflow-wrap:anywhere}
.cat em{font-style:normal;font-size:11px;font-weight:600;color:var(--cc-ac);margin-top:auto}
.dock{display:none}
/* One sheet layer for every window. Its entrance, exit, drag, backdrop colour and blur are the shared popup lifecycle
   (popupCss and drawer in source/ui/ui-tools.js), the same as the card's sheets. The layer is kept mounted (and blocking)
   until the exit has finished. */
.cc-veil{position:fixed;inset:0;inset-inline-start:var(--ha-sidebar-width,var(--mdc-drawer-width,0px));z-index:80;display:grid;place-items:center;padding:16px}
.cc-veil[data-closing]{pointer-events:auto}
.cc-veil[hidden]{display:none}
.cc-sheet{display:flex;flex-direction:column;width:min(720px,100%);max-height:min(92dvh,1040px);min-height:0;border:1px solid var(--divider-color);border-radius:20px;background:var(--card-background-color);color:var(--primary-text-color);box-shadow:var(--cp-shadow);overflow:hidden}
.cc-veil[data-closing] .cc-sheet{pointer-events:none}
.cc-sheet[data-size=compact]{width:min(480px,100%)}
.cc-sheet[data-size=wide]{width:min(1100px,100%)}
.cc-sheet[data-size=task]{width:min(800px,100%)}
.cc-sheet[data-size=full]{width:min(1420px,100%);height:min(92dvh,1040px)}
.cc-sheet .sh{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--divider-color);flex:none}
.cc-sheet{--tone-rgb:var(--cc-ac-rgb);background:radial-gradient(90% 60% at 0% 0%,rgba(var(--tone-rgb),.08),transparent 70%),var(--card-background-color)}
.cc-sheet[data-tone=charge]{--tone-rgb:var(--pc-charge)}.cc-sheet[data-tone=climate]{--tone-rgb:var(--pc-climate)}.cc-sheet[data-tone=heat]{--tone-rgb:var(--pc-heat)}
.cc-sheet[data-tone=security]{--tone-rgb:var(--pc-security)}.cc-sheet[data-tone=finance]{--tone-rgb:var(--pc-finance)}.cc-sheet[data-tone=service]{--tone-rgb:var(--pc-service)}
.cc-sheet[data-tone=neutral]{--tone-rgb:var(--pc-neutral)}.cc-sheet[data-tone=health]{--tone-rgb:var(--pc-health,52,211,153)}
:host{--cc-attn:245,158,11}:host([data-scheme=light]){--cc-attn:200,110,0}
.cc-sheet[data-tone=attention]{--tone-rgb:var(--cc-attn)}.cc-sheet[data-tone=attention-bad]{--tone-rgb:var(--ds-bad,248,113,113)}
/* Health overview */
.hz{margin-bottom:16px}
/* three to a row; what does not fill the last row makes the first tiles wider instead of leaving a hole */
.hz-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.hz-list li{display:grid;justify-items:center;align-content:center;gap:5px;min-width:0;min-height:72px;padding:9px 6px;border-radius:13px;border:1px solid var(--cp-off-line);background:var(--cp-off-bg);text-align:center;grid-column:span 2}
.hz-list li:first-child:nth-last-child(3n+2),.hz-list li:first-child:nth-last-child(3n+2)+li{grid-column:span 3}
.hz-list li:first-child:nth-last-child(3n+1){grid-column:1/-1;grid-auto-flow:column;justify-content:center;align-items:center;gap:10px;min-height:52px}
.cc-sheet .hz-list .hz-b:not(.dk-sr){padding:0;background:none;font-size:11.5px;line-height:1.25}
.hz-gi{display:grid;place-items:center;color:rgb(var(--pc-health,52,211,153))}
.hz-gi ha-icon{--mdc-icon-size:22px}
.hz-list li:is([data-status=none],[data-status=disabled],[data-status=not_applicable],[data-status=acknowledged]) .hz-gi{color:var(--cp-muted-text,var(--secondary-text-color))}
.hz-gl{max-width:100%;font-size:12.5px;font-weight:600;line-height:1.25;overflow-wrap:anywhere;-webkit-hyphens:auto;hyphens:auto}
@media(max-width:360px){.hz-gl{font-size:11.5px}.hz-list li{padding-inline:3px}}
.hz-b{padding:3px 10px;border-radius:8px;font-size:11.5px;font-weight:750;color:rgb(var(--ds-ok,52,211,153));background:rgba(var(--ds-ok,52,211,153),.14)}
.hz-list li[data-status=warning] .hz-b{color:rgb(var(--cc-attn));background:rgba(var(--cc-attn),.15)}
.hz-list li[data-status=none] .hz-b,.hz-list li[data-status=disabled] .hz-b,.hz-list li[data-status=not_applicable] .hz-b{color:var(--secondary-text-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.hz-list li[data-status=none] .hz-gl,.hz-list li[data-status=disabled] .hz-gl,.hz-list li[data-status=not_applicable] .hz-gl{color:var(--secondary-text-color)}
.hz-list li[data-status=acknowledged] .hz-b,.hz-sb[data-status=acknowledged]{color:var(--secondary-text-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.hz-list li[data-status=error] .hz-b{color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.15)}
.hz-list li[data-status=warning]{border-color:rgba(var(--cc-attn),.4)}.hz-list li[data-status=warning] .hz-gi{color:rgb(var(--cc-attn))}
.hz-list li[data-status=error]{border-color:rgba(var(--ds-bad,248,113,113),.4)}.hz-list li[data-status=error] .hz-gi{color:rgb(var(--ds-bad,248,113,113))}
.st-foot{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:10px;margin:18px 0 4px}.st-foot .ghost{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;opacity:.85;color:inherit;text-decoration:none;background:transparent;border:0;cursor:pointer}
.hz-when{min-height:1.4em}.hz-run[aria-busy=true]{cursor:progress}
.canon[hidden]{display:none!important}
.cc-toast{position:fixed;left:calc(50% + var(--ha-sidebar-width,var(--mdc-drawer-width,0px)) / 2);bottom:calc(24px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));transform:translateX(-50%);z-index:120;display:flex;align-items:center;gap:9px;max-width:min(560px,calc(100vw - 32px));padding:11px 16px;border-radius:14px;border:1px solid var(--cc-line);background:var(--card-background-color,#222);color:var(--primary-text-color);box-shadow:0 12px 32px rgba(0,0,0,.35);font-size:13px;font-weight:600}
.cc-toast button{margin:-7px -8px -7px 4px;min-height:36px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:rgb(var(--ds-ac));font:inherit;font-weight:700;white-space:nowrap;cursor:pointer}
.cc-toast .cc-toast-x{flex:none;display:grid;place-items:center;width:36px;padding:0;color:var(--secondary-text-color)}
.cc-toast[hidden]{display:none}
.cc-toast ha-icon{--mdc-icon-size:18px;flex:none}
.cc-toast[data-kind=success] ha-icon{color:rgb(var(--ds-ok,52,211,153))}
.cc-toast[data-kind=error]{border-color:rgba(var(--ds-bad,248,113,113),.5)}.cc-toast[data-kind=error]>ha-icon{color:rgb(var(--ds-bad,248,113,113))}
.cc-toast[data-kind=warning] ha-icon{color:rgb(var(--cc-attn))}
@media(max-width:700px){.cc-toast{bottom:calc(84px + env(safe-area-inset-bottom,0px))}}
.at{display:grid;gap:12px}
.at-card{--a:var(--cc-attn);display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:18px;padding:18px 20px;border-radius:18px;border:1px solid rgba(var(--a),.55);background:linear-gradient(120deg,rgba(var(--a),.2),rgba(var(--a),.07) 70%);box-shadow:0 0 0 1px rgba(var(--a),.08),0 12px 32px -18px rgba(var(--a),.6)}
.at-card[data-tone=bad]{--a:var(--ds-bad,248,113,113)}
.at-ico{display:grid;place-items:center;width:58px;height:58px;border-radius:16px;background:rgba(0,0,0,.18);border:1px solid rgba(var(--a),.3);color:rgb(var(--a));position:relative;margin-right:4px}
.at-ico::after{content:"";position:absolute;right:-12px;top:8px;bottom:8px;width:1px;background:rgba(var(--a),.5)}
.at-ico ha-icon{--mdc-icon-size:30px}
.at-t{display:grid;gap:5px;min-width:0;padding-left:6px}
.at-t h3{font-size:18px;font-weight:750;letter-spacing:-.01em;margin:0}
.at-t p{margin:0;font-size:13.5px;line-height:1.5;color:var(--secondary-text-color)}
.cc-sheet .at-go{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px 0 16px;border:0;border-radius:12px;background:rgb(var(--a));color:var(--cp-ink);font:inherit;font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap}
.at-go ha-icon{--mdc-icon-size:18px}
.cc-sheet .at-ack{grid-column:1/-1;justify-self:end;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;padding:0 16px;border:1px solid var(--cc-line);border-radius:12px;background:transparent;color:var(--primary-text-color);font:inherit;font-size:13.5px;font-weight:650;cursor:pointer}.at-ack:disabled{opacity:.6}.at-ack ha-icon{--mdc-icon-size:18px}
.at-ok{display:flex;align-items:center;gap:10px;padding:18px;border-radius:16px;border:1px solid var(--cc-line);color:rgb(var(--ds-ok,52,211,153));font-weight:600}
.cc .chip-btn{cursor:pointer;font:inherit;font-size:11px;font-weight:650;gap:4px;padding:4px 6px 4px 8px;color:rgb(var(--cc-attn));border-color:rgba(var(--cc-attn),.45);background:rgba(var(--cc-attn),.12)}
.cc .chip-btn[data-tone=bad]{color:rgb(var(--ds-bad,248,113,113));border-color:rgba(var(--ds-bad,248,113,113),.45);background:rgba(var(--ds-bad,248,113,113),.12)}
.chip-btn ha-icon{--mdc-icon-size:14px}
@media(max-width:700px){.at-card{grid-template-columns:auto minmax(0,1fr);gap:14px;padding:16px}.at-ico{width:48px;height:48px}.at-ico::after{display:none}.at-t{padding-left:0}.cc-sheet .at-go{grid-column:1/-1;justify-content:center}.at-t h3{font-size:16px}}
.cc-sheet .sh{gap:12px;padding:14px 16px;border-bottom-color:transparent}
.cc-sheet .sh-ico{display:grid;place-items:center;flex:none;box-sizing:border-box;width:44px;height:44px;border-radius:13px;color:rgb(var(--tone-rgb));background:rgba(var(--tone-rgb),.14);border:1px solid rgba(var(--tone-rgb),.24)}
.cc-sheet .sh-ico ha-icon{--mdc-icon-size:24px}
.cc-sheet .sh-t{flex:1;min-width:0}
.cc-sheet .sh h2{flex:1;min-width:0;margin:0;font-size:18px;font-weight:700;line-height:1.25;letter-spacing:-.012em;overflow-wrap:anywhere;-webkit-hyphens:auto;hyphens:auto}
@media(max-width:360px){.cc-sheet .sh h2{font-size:16.5px}}
@media(max-width:340px){.cc-sheet .sh{gap:9px}.cc-sheet .sh h2{font-size:15.5px}}
.cc-sheet[data-art] .sh{background:transparent;text-shadow:0 0 5px var(--card-background-color),0 0 12px var(--card-background-color)}
.cc-sheet .sh-t p{margin:2px 0 0;font-size:12.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.cc-sheet .x{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:11px;border:1px solid var(--divider-color);background:transparent;color:var(--primary-text-color);cursor:pointer}
.cc-sheet .x svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.cc-sheet .sh-body{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:14px}
/* the Card & Appearance Studio: the sheet body is the one scroll owner and keeps its scrollbar space, so the preview width never changes when the page becomes scrollable */
.cc-sheet[data-kind=card] .sh-body{scrollbar-gutter:stable;padding-top:0}.cc-sheet[data-kind=card]{background:var(--card-background-color)}
.cc-sheet .sh-body>p[role=alert]{font-size:12.5px;color:rgb(var(--ds-bad,248,113,113));line-height:1.5}
.cc-sheet .sh-more{flex:none;border:1px solid var(--divider-color);background:transparent;border-radius:10px;padding:7px 11px;font:inherit;font-size:12px;font-weight:600;min-height:36px;color:inherit}
.cc-sheet .sh-more:hover{background:rgba(var(--rgb-primary-text-color,255,255,255),.05)}
/* The ordinary Charge Limit editor is about the target; entity mapping, the stop control, sensors and stop polarity
   belong to Charger Setup, one contextual shortcut away (the canonical editor keeps its full form there). */
.cc-sheet[data-kind=charge] .cl-row[data-r=device],.cc-sheet[data-kind=charge] .cl-row[data-r=control],.cc-sheet[data-kind=charge] .cl-row[data-r=power],.cc-sheet[data-kind=charge] .cl-row[data-r=energy],.cc-sheet[data-kind=charge] .cl-row[data-r=profile],.cc-sheet[data-kind=charge] .cl-row[data-r=polarity]{display:none}
.en{display:grid;gap:12px;min-width:0;max-width:1120px;margin:0 auto}
/* On a wide monitor a chart stretched to the sheet's full width becomes a letterbox; it keeps a readable size. */
.cc-sheet .chart{width:100%;max-width:1000px;margin:0 auto}
.en-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.en-filters{display:flex;gap:8px;flex-wrap:wrap}
.en-filters label{display:grid;gap:3px;font-size:12px;color:var(--secondary-text-color);min-width:0}
.en-list{display:grid;gap:8px}
.en-row{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:center;padding:10px 12px;border:1px solid var(--divider-color);border-radius:12px;border-left:3px solid rgba(var(--ds-info,121,173,255),.9);min-width:0;background:transparent;font:inherit;color:inherit;text-align:left;width:100%}
button.en-row{cursor:pointer;min-height:56px}
button.en-row:hover,button.en-row:focus-visible{border-color:rgba(var(--cc-ac-rgb),.45);background:rgba(var(--rgb-primary-text-color,255,255,255),.04)}
.en-row[data-state=free]{border-left-color:rgba(var(--ds-ok,52,211,153),.9)}
.en-row[data-state=unpriced]{border-left-color:rgba(var(--ds-warn,250,204,21),.9)}
.en-row strong{display:block;font-size:12.5px;overflow-wrap:anywhere}
.en-row small{display:block;font-size:11px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.en-foot{display:flex;justify-content:flex-end;border-top:1px solid var(--divider-color);padding-top:10px}
@media(min-width:1000px){.cc{--pad:28px;--gap:16px;--wpad:18px;--wr:18px}}
@media(max-width:700px){
  .cc-tabs{display:none}
  .stats,.en-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  .stats .stat:nth-child(3):last-child,.en-kpis .stat:nth-child(3):last-child{grid-column:1/-1}
  /* the popup reference: content 9 px from the edge at Half (8 px + the 1 px border), header icon 11 px, 10 px from header to content.
     Popup margins follow the selected profile: None 5 px + border = 6 px, Half 8 px + border = 9 px, Normal 17 px + border = 18 px,
     the same content insets as the vehicle-card popups. The footer keeps the same inline edge as the content. */
  .cc-sheet .sh-body{padding:4px 8px calc(24px + env(safe-area-inset-bottom,0px))}
  .cc-sheet .sh-foot{padding-inline:8px}
  .cc-sheet[data-ppad=none] .sh-body{padding-inline:5px}
  .cc-sheet[data-ppad=none] .sh-foot{padding-inline:5px}
  .cc-sheet[data-ppad=half] .sh-body{padding-inline:8px}
  .cc-sheet[data-ppad=half] .sh-foot{padding-inline:8px}
  .cc-sheet[data-ppad=normal] .sh-body{padding-inline:17px}
  .cc-sheet[data-ppad=normal] .sh-foot{padding-inline:17px}
  .en-row{grid-template-columns:1fr;gap:4px;text-align:left;width:100%}
  .cat-grid{grid-template-columns:1fr;gap:8px}
  .cat{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;min-height:0;padding:11px 12px}
  .cat-ico{width:30px;height:30px}
  .cat-text b{font-size:13px}
  .cat-text small{font-size:11px}
  .cat em{margin:0;font-size:10.5px;white-space:nowrap}
  .act-tile{min-height:48px}
}
@media(prefers-reduced-motion:reduce){
  .sk{animation:none}
}
/* ===== Control Center 2: bento composition, widget families, quick editors (scoped to this element) ===== */
:host{--c-free:var(--series-free);--c-paid:var(--series-paid);--c-unpriced:var(--series-unpriced);--cc-soft:rgba(var(--rgb-primary-text-color,255,255,255),.045);--cc-soft2:rgba(var(--rgb-primary-text-color,255,255,255),.07);--safe-top:max(env(safe-area-inset-top,0px),var(--safe-area-inset-top,0px));--safe-bottom:max(env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px));--dock-h:64px}
.cc{container:cc/inline-size;padding:0 0 24px}
.cc-page{align-items:center;padding:4px 2px 14px}
.cc-page p{font-size:12.5px}
.cc-eyebrow{font-size:12px;color:var(--secondary-text-color);font-weight:600}
.eyebrow{font-size:12px;color:var(--secondary-text-color);font-weight:650}
.cc-grid{grid-template-columns:repeat(12,minmax(0,1fr))}
.kpis{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--gap)}
.kpis.one{grid-template-columns:1fr}
.kpi{display:flex;align-items:center;gap:12px;padding:12px 14px;min-height:64px;border-color:var(--cc-line)}
.kpi-ico{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;background:rgba(var(--cc-ac-rgb),.13);color:var(--cc-ac)}
.kpi-ico ha-icon{--mdc-icon-size:21px}
.kpi[data-tone=warn] .kpi-ico{background:rgba(var(--ds-warn,250,204,21),.14);color:rgb(var(--ds-warn,250,204,21))}
.kpi[data-tone=bad] .kpi-ico{background:rgba(var(--ds-bad,248,113,113),.14);color:rgb(var(--ds-bad,248,113,113))}
.kpi[data-tone=finance] .kpi-ico{background:rgba(var(--pc-finance),.15);color:rgb(var(--pc-finance))}
.kpi[data-k=service]:not([data-tone]) .kpi-ico{background:rgba(var(--pc-service),.15);color:rgb(var(--pc-service))}
.kpi small{display:block;font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.kpi-main{display:grid;gap:1px;flex:1;min-width:0}
.kpi-top{font-size:12px}
.kpi b{font-size:24px;line-height:1.15;font-weight:750}
.kpi small{font-size:11.5px}
.kpi>.chip{flex:none;align-self:center}
.w-energy{grid-column:span 7}.w-pre{grid-column:span 5}.w-charge,.w-notify,.w-activity{grid-column:span 4}.w-maint{grid-column:1/-1}
.w{gap:14px}
.w-head{align-items:center;flex-wrap:nowrap}
.w-ico{width:38px;height:38px;border-radius:12px}
.w-ico ha-icon{--mdc-icon-size:20px}
.w-title h3{font-size:16px}
.w-tools{flex:none}
.lnk{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:6px 2px;min-height:40px;font-size:13px;font-weight:650;color:color-mix(in srgb,var(--cc-ac) var(--cp-accent-keep,100%),var(--primary-text-color));border-radius:8px}
.lnk ha-icon{--mdc-icon-size:17px}
.lnk:hover span{text-decoration:underline;text-underline-offset:3px}
.lnk-quiet{color:var(--secondary-text-color);font-weight:550}
.lnk-quiet ha-icon{color:var(--cc-ac)}
.cc .lnk{color:color-mix(in srgb,var(--cc-ac) var(--cp-accent-keep,100%),var(--primary-text-color))}
.cc .lnk.lnk-quiet{color:var(--secondary-text-color)}
.canon-note{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:0 0 12px;padding:6px 6px 6px 14px;border:1px solid var(--divider-color);border-radius:12px;font-size:12.5px;color:var(--secondary-text-color)}
.foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:auto;min-height:40px}
/* the links under a card stay in one line in every language */
.foot>.lnk{flex:0 1 auto;min-width:0;white-space:nowrap}.foot>.lnk>span{min-width:0;overflow:hidden;text-overflow:ellipsis}.foot>.lnk>ha-icon{flex:none}.foot>.note{flex:1 1 0;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.foot>.note~.lnk{flex:none}
.line{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:44px;font-size:13px;color:var(--secondary-text-color)}
.line-btn{width:100%;border:0;background:transparent;padding:0;text-align:left;font:inherit;font-size:13px;color:var(--secondary-text-color);border-radius:10px}
.line-btn>span{flex:1;min-width:0;overflow-wrap:anywhere}
.line-btn .lead{--mdc-icon-size:19px;flex:none;color:var(--secondary-text-color)}
.line-btn .sh-ico{--mdc-icon-size:20px;flex:none;color:var(--cc-ac)}
.line-btn .sh-ico.warn{color:rgb(var(--ds-warn,250,204,21))}
.line-btn:hover>span{color:var(--primary-text-color)}
.pill{display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(var(--cc-ac-rgb),.4);background:rgba(var(--cc-ac-rgb),.12);color:var(--cc-ac);border-radius:999px;padding:8px 14px;min-height:40px;font-size:13px;font-weight:650;width:max-content;max-width:100%}
.pill ha-icon{--mdc-icon-size:17px}
/* segmented choices: equal-width cells that never move when one is selected */
.seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(max-content,1fr);border-radius:12px;border-color:var(--cc-line);background:var(--cc-soft)}
.seg button{min-height:36px;padding:6px 12px;border-radius:9px;font-size:12.5px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* Energy Insights */
.en-ctl{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
/* The applied custom range keeps the shared date-range look even before that module's own stylesheet is in this root
   (a saved range is painted on the first load, before anyone opens the calendar): one row, one 34 px square edit button
   with its 18 px icon in the middle. */
.en-dr{width:100%;min-width:0}
.en-dr .dr-row{display:flex;align-items:center;gap:10px;width:100%;min-width:0;box-sizing:border-box;padding:8px 10px;border:1px solid var(--cc-line);border-radius:12px;background:var(--cc-soft);color:var(--primary-text-color)}
.en-dr .dr-row>.dr-cal{flex:none;color:var(--cc-ac)}
.en-dr .dr-row>b{flex:1 1 auto;min-width:0;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.en-dr .dr-row>button{flex:none;display:grid;place-items:center;width:34px;height:34px;min-width:34px;min-height:34px;padding:0;box-sizing:border-box;border:1px solid var(--cc-line);border-radius:9px;background:transparent;color:var(--secondary-text-color);cursor:pointer}
.en-dr .dr-row>button svg{display:block}
.hero2{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;flex-wrap:wrap}
.hero b{font-size:44px}
.hero em{font-size:18px;color:var(--primary-text-color);font-weight:650}
.hero small{font-size:12.5px}
.hero-cost{flex-direction:column;align-items:flex-end;text-align:right;gap:2px}
.hero-cost b{font-size:30px;letter-spacing:-.03em}
.hero-cost small{flex:none}
.hero-cost[data-tone=ok] b{color:var(--c-free)}
.hero-cost[data-tone=warn] b{color:rgb(var(--ds-warn,250,204,21))}
.chart .c-lab{font-size:10px}
.chart .c-unit{font-size:9.5px;font-weight:600}
.chart .c-grid{stroke-dasharray:3 4;opacity:.6}
.chart .c-base{stroke-dasharray:none;opacity:.9}
.chart .c-peak{font-size:11px;font-weight:650;fill:var(--primary-text-color)}
.chart .c-bar{cursor:pointer;outline:none}
.chart .c-bar:focus-visible path,.chart .c-bar[data-sel=true] path{stroke:var(--primary-text-color);stroke-width:1.5}
.c-tip{min-height:16px;margin:4px 0 0;font-size:12px;color:var(--secondary-text-color);text-align:center}
.en-legend{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.legend i{border-radius:3px}
.k-free{background:var(--c-free)}.k-paid{background:var(--c-paid)}.k-unpriced{background:var(--c-unpriced)}
/* Preconditioning */
.nr{display:grid;gap:10px;padding:14px;border-radius:14px;border:1px solid rgba(var(--ds-info,121,173,255),.22);background:linear-gradient(160deg,rgba(var(--ds-info,121,173,255),.16),rgba(var(--ds-info,121,173,255),.05))}
.nr-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.nr-main{display:flex;align-items:center;justify-content:space-between;gap:10px}
.nr-main>div{display:grid;gap:2px;min-width:0}
.nr-time{font-size:40px;line-height:1;font-weight:760;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.nr-main strong{font-size:14px;font-weight:650;overflow-wrap:anywhere}
.nr-main small{font-size:12px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.nr-empty strong{font-size:14px;font-weight:600}
.nr-facts{display:flex;justify-content:space-between;gap:10px;font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}
.wd{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
.wd span{display:grid;place-items:center;height:28px;border-radius:8px;font-size:11.5px;font-weight:700;color:var(--cp-muted-text,var(--secondary-text-color));background:var(--cc-soft)}
.wd span[data-on=true]{background:rgba(var(--ds-info,121,173,255),.32);color:var(--primary-text-color)}
/* Charging control: segmented target gauge */
.chg{display:grid;gap:14px;min-width:0;flex:1 1 auto;align-content:center}
.chg-ring{position:relative;justify-self:center;width:min(100%,296px);padding:0;border:0;border-radius:24px;font:inherit;color:inherit;cursor:pointer;background:radial-gradient(circle,rgba(var(--pc-charge),.10),transparent 62%)}
.chg-ring:disabled{cursor:default}
.chg-ring:focus-visible,.chg-row:focus-visible{outline:2px solid var(--cc-ac);outline-offset:3px}
.chg-ring svg{display:block;width:100%;height:auto;overflow:visible}
.chg-ring line{stroke-width:2.7;stroke-linecap:round}
.chg-ring .g-tick{stroke:var(--cc-soft2)}
.chg-ring .g-tick.on{stroke:rgb(var(--pc-charge));opacity:var(--o,1)}
.chg-ring .g-tick.to{stroke:rgba(var(--pc-charge),.3)}
.chg-ring .g-mark{stroke:var(--primary-text-color);stroke-width:3.1}
.chg-mid{position:absolute;inset:19% 0 0;display:grid;place-content:center;justify-items:center;pointer-events:none}
.chg-mid .eyebrow{font-size:14px}
.chg-mid b{font-size:72px;font-weight:760;letter-spacing:-.04em;line-height:1;font-variant-numeric:tabular-nums}
.chg-mid b i{font-style:normal;font-size:.5em;margin-left:2px;color:var(--secondary-text-color)}
.chg-ring[data-on=false] .chg-mid b{font-size:46px;color:var(--secondary-text-color)}
.chg-mid em{display:inline-flex;align-items:center;gap:5px;margin-top:12px;font-style:normal;font-size:13.5px;font-weight:650;white-space:nowrap;color:color-mix(in srgb,var(--cc-ac) var(--cp-accent-keep,100%),var(--primary-text-color))}
.chg-mid em ha-icon{--mdc-icon-size:16px}
.chg-side{display:grid;gap:10px;min-width:0}
.chg-row{display:flex;align-items:center;gap:12px;width:100%;min-width:0;min-height:58px;box-sizing:border-box;padding:9px 12px;border-radius:14px;border:1px solid var(--cc-line);background:var(--cc-soft);font:inherit;color:inherit;text-align:start}
.chg-row .lead{--mdc-icon-size:20px;display:grid!important;place-items:center;flex:none;width:36px;height:36px;border-radius:11px;background:var(--cc-soft2);color:var(--secondary-text-color)}
.chg-row>span{display:grid;gap:1px;flex:1;min-width:0}
.chg-row strong{font-size:14px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
.chg-row small{font-size:12.5px;color:var(--secondary-text-color);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.chg-row .chev{--mdc-icon-size:19px;flex:none;color:var(--secondary-text-color)}
.chg-row{--row-rgb:var(--pc-neutral)}
.chg-row[data-tone=charge]{--row-rgb:var(--pc-charge)}.chg-row[data-tone=ok]{--row-rgb:var(--ds-ok,52,211,153)}
.chg-row[data-tone=warn]{--row-rgb:var(--ds-warn,250,204,21)}.chg-row[data-tone=bad]{--row-rgb:var(--ds-bad,248,113,113)}
.chg-row:not([data-tone=off]) .lead{background:rgba(var(--row-rgb),.15);color:rgb(var(--row-rgb))}
.chg-st:is([data-tone=warn],[data-tone=bad]){border-color:rgba(var(--row-rgb),.35)}
.chg-st:is([data-tone=warn],[data-tone=bad]) strong{color:color-mix(in srgb,rgb(var(--row-rgb)) var(--cp-ink-keep,100%),var(--primary-text-color))}
@container chg (max-width:259px){.chg-mid b{font-size:58px}.chg-ring[data-on=false] .chg-mid b{font-size:38px}.chg-mid em{gap:3px;margin-top:8px;font-size:12px}.chg-mid em ha-icon{--mdc-icon-size:13px}}
@container chg (min-width:540px){.chg{grid-template-columns:296px minmax(0,1fr);align-items:center;column-gap:32px}.chg .banner{grid-column:1/-1}}
/* Quick alerts */
.qa-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.qa{display:grid;gap:3px;align-content:start;padding:11px 12px;border-radius:13px;border:1px solid var(--cc-line);background:var(--cc-soft);min-width:0}
.qa-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:5px}
.qa-top>ha-icon{--mdc-icon-size:18px;display:grid!important;place-items:center;width:34px;height:34px;border-radius:10px;background:rgba(var(--pc-neutral),.12);color:var(--secondary-text-color)}
.qa[data-on=true] .qa-top>ha-icon{background:rgba(var(--pc-security),.15);color:rgb(var(--pc-security))}
.qa strong{font-size:13px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
.qa small{font-size:11px;color:var(--secondary-text-color);overflow-wrap:anywhere}
/* Recent activity */
.dist{height:9px}
.ev-row{padding:9px 0}
.ev-ico{width:34px;height:34px;border-radius:11px}
.ev-ico ha-icon{--mdc-icon-size:17px}
.ev-txt strong{font-size:13.5px}
.ev-txt small{font-size:11.5px}
.ev-stamp{align-self:flex-start;font-size:11.5px;padding-top:2px;font-variant-numeric:tabular-nums}
/* Maintenance band */
.w-maint{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,2fr) auto;align-items:center;gap:16px}
.w-maint .w-head{justify-content:flex-start;gap:12px;flex-wrap:wrap}
.mts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.mt{display:grid;gap:2px;min-width:0}
.mt b{font-size:22px;font-weight:720;letter-spacing:-.02em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.mt small{font-size:12px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.w-maint .foot{margin:0;justify-content:flex-end}
/* surfaces: one tone per widget family; the accent is never used as a severity */
.w{background:linear-gradient(165deg,rgba(var(--tone-rgb,var(--cc-ac-rgb)),.09),rgba(var(--tone-rgb,var(--cc-ac-rgb)),0) 52%),var(--card-background-color)}
.w-pre{--tone-rgb:var(--ds-info,121,173,255)}
.w-activity{--tone-rgb:var(--ds-info,121,173,255)}
.w-activity .w-ico{color:rgb(var(--ds-info,121,173,255));background:rgba(var(--ds-info,121,173,255),.15)}
/* Mobile dock: one bar attached to the bottom edge, its height reserved exactly once by the scroll content. */
.dock{display:none}
@container cc (max-width:999px){
  .cc-grid{grid-template-columns:repeat(6,minmax(0,1fr))}
  .w-energy,.w-notify,.w-activity,.w-maint{grid-column:1/-1}
  .w-pre,.w-charge{grid-column:span 3}
  .w-notify .qa-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@container cc (max-width:719px){
  .cc-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .w-pre,.w-charge{grid-column:span 1;padding:12px}
  .w-pre .w-head .w-ico,.w-charge .w-head .w-ico{width:32px;height:32px;border-radius:10px}
  .w-pre .w-title h3,.w-charge .w-title h3{font-size:14px;overflow-wrap:normal;word-break:normal;hyphens:auto}
  .w-pre .w-id,.w-charge .w-id{gap:8px}
  .w-pre .nr-time{font-size:27px;white-space:nowrap}
  .w-pre .wd{gap:2px}
  .w-pre .wd span{height:24px;font-size:10.5px;border-radius:6px}
  .w-pre .nr-facts{font-size:15px;white-space:nowrap}
  .w-pre .nr-top .chip{font-size:10px;padding:2px 7px}
  .kpi{position:relative;align-items:flex-start;flex-direction:column;gap:6px;padding:11px}
  .kpi>.chip{position:absolute;top:10px;right:10px}
  .kpi-top{font-size:11px}
  .kpi b{font-size:18px}
  .w-notify .qa-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .w-maint{grid-template-columns:1fr;gap:12px}
  .w-maint .foot{justify-content:space-between}
  .w{padding:14px;gap:12px}
  .hero b{font-size:38px}
  .hero-cost b{font-size:26px}
  .nr{padding:11px;gap:8px}
  .nr-time{font-size:32px}
  .clock{display:none}
  .nr-facts{font-size:17px}
  .hero2{flex-wrap:nowrap;align-items:flex-start}
  .hero b{font-size:34px}
  .hero-cost b{font-size:22px}
  .hero small{font-size:11.5px}
  .seg button{padding:5px 8px;font-size:12px;line-height:1.15}
  .w-maint .mts{gap:12px}
  .en-ctl{flex-wrap:nowrap}
  .en-ctl .seg{flex:1 1 0;min-width:0}
  .mt b{font-size:19px}
  .kpi{padding:10px 11px;gap:9px}
  .kpi-ico{width:34px;height:34px}
  .kpi b{font-size:19px}
}
@container cc (max-width:299px){
  .w-pre,.w-charge{grid-column:1/-1}
  .kpis{grid-template-columns:1fr}
}
@media(max-width:700px){
  .cc{--gap:12px;padding-bottom:calc(var(--dock-h) + 14px + var(--safe-bottom))}
  .cc-page h2,.cc-page p{display:block}
  .cc-page{padding:2px 2px 12px;flex-wrap:wrap;gap:10px 14px}
  .cc-page>div{min-width:0}
  .cc-page h2{font-size:28px}
  .cc-page p{font-size:12px}
  .cc-actions{flex-wrap:wrap;justify-content:flex-end;min-width:0;max-width:100%}
  .cc-actions .cc-select{flex:0 1 140px;min-width:0;max-width:100%;text-overflow:ellipsis}
  .cc-actions .ghost span{display:none}
  .cc-actions .ghost{width:40px;justify-content:center;padding:8px}
  .kpis .kpi[data-k]{display:flex}
  .dock{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;position:fixed;left:0;right:0;bottom:0;z-index:40;margin:0;padding:6px 10px calc(6px + var(--safe-bottom));border:0;border-top:1px solid var(--divider-color);border-radius:0;background:var(--card-background-color);box-shadow:0 -6px 18px rgba(0,0,0,.18)}
  .dock button{display:grid;place-items:center;gap:2px;border:0;background:transparent;min-height:52px;border-radius:14px;font-size:11px;font-weight:600;color:var(--secondary-text-color)}
  .dock button ha-icon{--mdc-icon-size:21px}
  .dock button[aria-pressed=true]{color:var(--cc-ac)}
  .chip-health{padding:6px 10px;min-height:36px}
  .chip-health span{font-size:12px}
  .chip-health .hc-l{display:none}
  .chip-attn{padding:6px 10px;min-height:36px}
  .dock button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.15)}
}
@media(max-width:360px){.cc-page{gap:8px}.cc-page h2{font-size:24px}}
/* ===== Overlay host ===== */
.cc-veil{padding:16px}
.cc-sheet .sh{min-height:56px}
.cc-sheet .x{width:44px;height:44px;border-radius:13px}
.cc-sheet[data-size=full] .sh{padding-top:calc(12px + var(--safe-top))}
.cc-sheet{max-height:calc(100dvh - 32px - var(--safe-top))}
/* another moment, day or tab has more or fewer lines: these windows keep one height (the limit above still counts), so nothing jumps */
.cc-sheet[data-kind=activity]{height:min(100dvh,900px)}.cc-sheet[data-kind=location]{height:min(100dvh,760px)}
@media(max-width:700px){
  .cc-veil{padding:0}
  .cc-sheet,.cc-sheet[data-size=compact],.cc-sheet[data-size=wide],.cc-sheet[data-size=standard]{max-height:calc(100dvh - var(--safe-top) - 10px)}
  /* compact and standard popups are bottom sheets on a phone: anchored to the bottom edge, safe-area aware */
  .cc-veil{place-items:end stretch}
  .cc-sheet[data-size=compact],.cc-sheet[data-size=standard]{width:100%;max-width:none;border-radius:22px 22px 0 0;border-bottom:0;padding-bottom:env(safe-area-inset-bottom,0px)}
  /* a workspace is as tall as its content, from most of the screen up to all of it below the status bar */
  .cc-sheet[data-size=wide],.cc-sheet[data-size=task]{width:100%;max-width:none;min-height:min(70dvh,560px);max-height:calc(100dvh - var(--safe-top) - 10px);border-radius:22px 22px 0 0;border-bottom:0}
  .cc-sheet[data-kind=activity],.cc-sheet[data-kind=location]{height:100dvh}
  .cc-sheet[data-size=full]{--sh-top:var(--safe-top);width:100%;height:100dvh;max-height:100dvh;border-radius:0}
  .cc-sheet .sh{padding:10px 10px 6px}
}
/* ===== Charge target ===== */
/* the charging artwork lies behind the whole sheet (header included) and fades out before the controls */
.cc-sheet[data-kind=charge]{position:relative;isolation:isolate;background:var(--card-background-color)}
.cc-sheet[data-kind=charge]::before{content:"";position:absolute;z-index:-1;inset:0;border-radius:inherit;background:linear-gradient(180deg,rgba(4,10,14,.18) 0%,rgba(4,10,14,.42) 38%,rgba(4,10,14,.78) 70%,var(--card-background-color) 100%),var(--ct-art,none) 72% 18%/cover no-repeat;pointer-events:none}
/* the picture is drawn for a dark window: on a light one it keeps its own colours, lighter and very faint, as every window picture does */
:host([data-scheme=light]) .cc-sheet[data-kind=charge]::before{background:var(--ct-art,none) 72% 18%/cover no-repeat;opacity:.36;filter:contrast(.6) brightness(1.55) saturate(1.5);-webkit-mask-image:linear-gradient(180deg,rgba(0,0,0,.8),rgba(0,0,0,.5) 36%,transparent 72%),linear-gradient(90deg,rgba(0,0,0,.3),#000 74%);-webkit-mask-composite:source-in;mask-image:linear-gradient(180deg,rgba(0,0,0,.8),rgba(0,0,0,.5) 36%,transparent 72%),linear-gradient(90deg,rgba(0,0,0,.3),#000 74%);mask-composite:intersect}
.cc-sheet[data-kind=charge] .sh-foot,.cc-sheet[data-kind=charge] .sh{background:transparent}
.ct{position:relative;display:grid;gap:14px;padding:0 0 2px}
.ct-gauge{display:grid;place-items:center;padding:4px 0 0}
.sr{position:relative;width:min(300px,78vw);aspect-ratio:1}
.sr svg{display:block;width:100%;height:100%}
.sr-seg{fill:rgba(var(--rgb-primary-text-color,255,255,255),.09)}
.sr-seg.on{fill:rgb(var(--pc-charge));opacity:var(--o,1);filter:drop-shadow(0 0 3px rgba(var(--pc-charge),.35))}
.sr-mid{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;text-align:center;gap:2px;pointer-events:none}
.sr-mid ha-icon{--mdc-icon-size:34px;color:rgb(var(--pc-charge));margin-bottom:6px}
.sr-mid b{font-size:64px;line-height:1;font-weight:780;letter-spacing:-.045em;font-variant-numeric:tabular-nums}
.sr-mid b i{font-style:normal;font-size:40px;letter-spacing:-.02em;margin-left:2px}
.sr-mid span{font-size:15px;color:var(--secondary-text-color)}
.sr[data-on=false] .sr-mid b{font-size:40px;color:var(--secondary-text-color)}
.ct-facts{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:-4px}
.ct-lim{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-top:4px}
.ct-lim span{font-size:15px;font-weight:700}
.ct-lim b{font-size:17px;font-weight:750;font-variant-numeric:tabular-nums}
.rng.ct-rng{--cc-ac:rgb(var(--pc-charge))}
.rng.ct-rng::-webkit-slider-runnable-track{height:8px;background:linear-gradient(90deg,rgb(var(--pc-charge)) var(--p),rgba(var(--rgb-primary-text-color,255,255,255),.12) var(--p))}
.rng.ct-rng::-webkit-slider-thumb{background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--pc-charge),.45),0 2px 8px rgba(0,0,0,.4)}
.rng.ct-rng::-moz-range-progress{background:rgb(var(--pc-charge))}
.rng.ct-rng[data-off="true"]::-webkit-slider-thumb{background:var(--card-background-color);box-shadow:0 0 0 3px rgba(var(--rgb-primary-text-color,255,255,255),.4),0 2px 8px rgba(0,0,0,.4)}
.rng.ct-rng[data-off="true"]::-moz-range-thumb{background:var(--card-background-color);box-shadow:0 0 0 3px rgba(var(--rgb-primary-text-color,255,255,255),.4)}
.rng.ct-rng::-moz-range-thumb{background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--pc-charge),.45)}
.ct-presets{grid-template-columns:minmax(max-content,1fr);padding:5px;gap:5px;border-radius:16px}
.ct-presets button{min-height:46px;border-radius:12px;font-size:15px;font-weight:650}
.ct-info{display:flex;align-items:flex-start;gap:12px;margin:0;padding:14px 16px;border-radius:16px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.03);font-size:13.5px;line-height:1.5}
.ct-info ha-icon{--mdc-icon-size:22px;color:rgb(var(--pc-charge))}
.ct-info[data-tone=warn]{border-color:rgba(var(--ds-warn,250,204,21),.35);background:rgba(var(--ds-warn,250,204,21),.07)}
.ct-info[data-tone=warn] ha-icon{color:rgb(var(--ds-warn,250,204,21))}
.ct-info[data-tone=bad]{border-color:rgba(var(--ds-bad,248,113,113),.35);background:rgba(var(--ds-bad,248,113,113),.07)}
.ct-info[data-tone=bad] ha-icon{color:rgb(var(--ds-bad,248,113,113))}
.ct-info[data-tone=off] ha-icon{color:var(--secondary-text-color)}
.ct-link{display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;border-radius:14px;border:1px solid transparent;background:transparent;font:inherit;color:inherit;text-align:left}
.ct-link:hover{border-color:var(--cc-line)}
.ct-link>ha-icon:first-child{--mdc-icon-size:20px;color:rgb(var(--pc-charge))}
.ct-link span{flex:1;min-width:0;font-size:13.5px;font-weight:650}
.ct-link small{display:block;font-size:12px;font-weight:400;color:var(--secondary-text-color)}
.ct-link>ha-icon:last-child{--mdc-icon-size:18px;color:var(--secondary-text-color)}
.cc-sheet[data-kind=charge] .sh-foot{border-top:0;background:transparent;padding-top:4px}
/* The footer sits on the bottom edge and already carries the safe-area inset: the body adds no second gap below
   the last row, so Cancel and Save target stay close to the content on a phone. */
.cc-sheet[data-kind=charge] .sh-body{padding-bottom:12px}
@media(max-width:700px){.sr{width:min(250px,70vw)}.sr-mid b{font-size:52px}.sr-mid b i{font-size:32px}.ct-presets button{min-height:42px;font-size:14px;padding:4px}}
/* ===== Schedule editor, Comfort defaults, Protection: drawn by the design kit ===== */
.se,.pr{padding-top:6px}
.cc-sheet[data-kind=schedule-edit] .dk-seg.se-mode{background:color-mix(in srgb,var(--card-background-color) 62%,transparent)}
.dk-fold>.pcc{padding-top:4px}
.dk-fold>.dk-lab:not(:first-child){margin-top:2px}
.dk-row .num{flex:none}
.sh-body .ed-err{scroll-margin-bottom:14px}
@media(max-width:700px){.cc-sheet[data-kind=schedule-edit] .sh-foot :is(.btn1,.btn2){font-size:13.5px;padding:8px 10px;white-space:nowrap}}
/* Preconditioning widget: header status, one Next Run surface, structured schedule rows, the protection bar */
.w-pre .w-head{align-items:center;gap:10px}
.w-pre{padding:12px;gap:12px}
.w-pre .foot{border-top:1px solid var(--cc-line);padding-top:12px}
.w-pre .w-ico{color:rgb(var(--pc-climate));background:rgba(var(--pc-climate),.15)}
.pre-stat{display:flex;align-items:center;gap:6px;margin:2px 0 0;font-size:11.5px;line-height:1.2;font-weight:500;color:var(--secondary-text-color);min-width:0;overflow-wrap:anywhere}
.pdot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--secondary-text-color);opacity:.6}
.pre-stat[data-tone=ok] .pdot{background:rgb(var(--ds-ok));opacity:1}
.pre-stat[data-tone=warn] .pdot{background:rgb(var(--ds-warn));opacity:1}
.pre-stat[data-tone=bad] .pdot{background:rgb(var(--ds-bad));opacity:1}
.pre-stat[data-tone=info] .pdot{background:rgb(var(--ds-info));opacity:1}
.w-pre[data-climate=on] .pre-fan{animation:pre-spin 2.6s linear infinite}
.w-pre[data-climate=on] .pre-stat[data-tone=ok] .pdot{animation:pre-pulse 1.8s ease-in-out infinite}
@keyframes pre-spin{to{transform:rotate(360deg)}}
@keyframes pre-pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(.8)}}
@media(prefers-reduced-motion:reduce){.w-pre .pre-fan,.w-pre .pdot{animation:none!important}}
.nr2{display:grid;gap:6px;min-height:92px;box-sizing:border-box;padding:12px;border-radius:14px;border:1px solid var(--cc-line);background:rgba(var(--pc-climate),.06)}
.nr2-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.nr-k{font-size:12px;font-weight:700;color:var(--secondary-text-color)}
.nr-k{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nr2-top .chip{flex:none}@media(max-width:360px){.nr-k{font-size:11px;letter-spacing:-.01em}.nr2-top{gap:5px}.w-pre .nr2-top .chip{font-size:10px;padding:2px 7px}}
.nr2-main{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;min-width:0;min-height:30px}
.nr2-main .pill{flex:none;white-space:nowrap}
.nr-time2{font-size:20px;font-weight:720;letter-spacing:-.01em;line-height:1.15;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;min-width:0}
.nr-time2.nr-clock{font-size:26px;letter-spacing:-.02em}
.nr-time2.nr-say{flex:1 1 60%;font-size:17px;font-weight:650;line-height:1.35;letter-spacing:0;color:var(--secondary-text-color)}
.nr2-int{display:grid;justify-items:end;gap:1px;min-width:0;text-align:right}.nr2-int strong{display:inline-flex;align-items:center;gap:5px;font-size:14px;font-weight:700;color:rgb(var(--ds-ac,52,211,153))}.nr2-int strong ha-icon{--mdc-icon-size:16px}.nr2-int small{font-size:12px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.nr2-cond{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 14px;font-size:13px;font-weight:600;min-width:0}.nr2-cond span{display:inline-flex;align-items:center;gap:6px;min-width:0}.nr2-cond ha-icon{--mdc-icon-size:17px}.nr2-cond .h ha-icon{color:rgb(var(--pc-heat))}.nr2-cond .k ha-icon{color:rgb(var(--pc-climate))}
.w-pre[data-master=off] .nr2-int strong{color:var(--secondary-text-color)}
.nr-sub{margin:0;min-height:16px;font-size:12px;line-height:16px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.sq-list{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0}
.sq{display:flex;align-items:center;gap:12px;min-width:0;padding:10px 12px;border-radius:14px;border:1px solid var(--cc-line);background:var(--cc-soft)}
.sq-t{flex:1;min-width:0;display:grid;gap:2px}
.sq-time{font-size:23px;font-weight:720;letter-spacing:-.01em;line-height:1.15;font-variant-numeric:tabular-nums}
.sq-t small{min-width:0;font-size:11.5px;line-height:1.3;color:var(--secondary-text-color);overflow-wrap:anywhere}
.sq[data-on=false] .sq-time{color:var(--secondary-text-color)}
.sq[data-expired=true] .sq-time{color:var(--secondary-text-color)}
.pre-prot{display:grid;gap:8px;box-sizing:border-box;width:100%;padding:12px;border-radius:14px;border:1px solid var(--cc-line);background:var(--cc-soft);color:inherit;font:inherit;text-align:left;cursor:pointer}
.pp-top{display:flex;align-items:center;gap:8px;min-width:0}
.pp-ico{flex:none;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;color:rgb(var(--ds-ok))}
.pp-lab{flex:1;min-width:0;font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media(max-width:360px){.pre-prot{padding-inline:10px}.pp-top{gap:6px}.pp-lab{font-size:12px}}@media(max-width:340px){.pp-top{gap:5px}.pp-lab{font-size:11px}}
.pp-val{flex:none;display:inline-flex;align-items:baseline;gap:4px;font-size:14px;font-weight:720;font-variant-numeric:tabular-nums;color:rgb(var(--ds-ok))}
.pp-lim{font-size:13px;font-weight:650;letter-spacing:0;text-transform:none;color:inherit}
.pp-bar{position:relative;display:block;height:5px;border-radius:999px;background:color-mix(in srgb,var(--secondary-text-color) 22%,transparent);overflow:hidden}
.pp-bar i{display:block;height:100%;border-radius:999px;background:rgb(var(--ds-ok))}
.pre-prot[data-state=blocked] .pp-ico,.pre-prot[data-state=blocked] .pp-val{color:rgb(var(--ds-warn))}
.pre-prot[data-state=blocked] .pp-bar i{background:rgb(var(--ds-warn))}
.pre-prot[data-state=off] .pp-ico,.pre-prot[data-state=off] .pp-val{color:var(--secondary-text-color)}
.pre-prot[data-state=off] .pp-bar i{background:var(--secondary-text-color)}
.pre-prot:focus-visible{outline:2px solid rgb(var(--cc-ac-rgb));outline-offset:2px}
/* master off: the configured level stays, its colour does not claim an active policy. Only the bar fill is painted; the
   icon keeps a transparent background, so a neutral shield stays a shield and never becomes a filled square. */
.w-pre[data-master=off] .pp-ico{color:var(--secondary-text-color);background:none}
.w-pre[data-master=off] .pp-bar i{background:var(--secondary-text-color)}
/* Master switch off: a neutral, quieter widget, never a blanket opacity. The switches stay visible and usable. */
.w-pre[data-master=off]{background:var(--card-background-color)}
.w-pre[data-master=off] .w-ico{color:var(--secondary-text-color);background:color-mix(in srgb,var(--secondary-text-color) 12%,transparent)}
.w-pre[data-master=off] .w-title h3,.w-pre[data-master=off] .nr-time2,.w-pre[data-master=off] .sq[data-inactive=true] .sq-time{color:var(--secondary-text-color)}
.w-pre[data-master=off] .nr2{background:var(--cc-soft);border-color:var(--cc-line)}
.w-pre[data-master=off] .sq[data-inactive=true] small{opacity:.85}
.w-pre[data-master=off] .pre-fan,.w-pre[data-master=off] .pdot{animation:none}
/* ===== Charge plan editor ===== */
.pe-lock{display:flex;align-items:flex-start;gap:10px;margin:0;padding:12px 14px;border-radius:14px;border:1px solid rgba(var(--ds-warn,250,204,21),.35);background:rgba(var(--ds-warn,250,204,21),.07);font-size:13px}
.pe-lock ha-icon{--mdc-icon-size:18px;color:rgb(var(--ds-warn,250,204,21))}
/* ===== Energy workspace ===== */
.en.en2{max-width:none;gap:14px;width:100%;box-sizing:border-box;grid-template-columns:minmax(0,1fr)}
.en.en2>*{min-width:0;max-width:100%}.en-cmb{grid-template-columns:minmax(0,1fr);min-width:0;width:100%}.en-cmb>*{min-width:0}
.cc-sheet[data-kind=energy] .sh-body,.cc-sheet[data-kind=fuel] .sh-body{scrollbar-gutter:stable;overflow-x:hidden}
.en-metric{margin-left:auto}.en-metric button{padding:5px 12px;font-size:12px}.en-card>header .en-metric+.en-key{flex-basis:100%}
.en-kpis2{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
/* Combined: the charts keep a readable size on a wide window: two side by side, one alone centred */
.en-plots{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
@media(min-width:1001px){.en-cmb .en-plots:has(>.chart~.chart){grid-template-columns:repeat(2,minmax(0,1fr))}.en-cmb .en-plots:not(:has(>.chart~.chart))>*{width:100%;max-width:820px;margin-inline:auto}}
.en-more{position:relative}.en-more>summary{list-style:none;display:inline-flex;align-items:center;gap:6px;min-height:44px;box-sizing:border-box;cursor:pointer}.en-more>summary::-webkit-details-marker{display:none}
.en-more>summary:focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}.en-more>div{margin-top:8px}
.kpi2{--k:var(--pc-charge);display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:16px;border:1px solid var(--cc-line);background:linear-gradient(150deg,rgba(var(--k),.08),transparent 60%),rgba(var(--rgb-primary-text-color,255,255,255),.025);min-width:0}
.kpi2[data-tone=finance]{--k:var(--pc-finance)}.kpi2[data-tone=ok]{--k:var(--ds-ok,52,211,153)}.kpi2[data-tone=neutral]{--k:var(--pc-neutral)}
.kpi2 .kpi2-ico{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:13px;background:rgba(var(--k),.14);color:rgb(var(--k))}
.kpi2-ico ha-icon{--mdc-icon-size:22px}
.kpi2>div{display:grid;gap:1px;min-width:0}
.kpi2 b{font-size:22px;font-weight:750;letter-spacing:-.02em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.kpi2 b small{font-size:13px;font-weight:600;color:var(--secondary-text-color)}
.kpi2 span{font-size:12px;color:var(--secondary-text-color);text-transform:none;letter-spacing:0}
.kpi2 small{font-size:11px;color:var(--secondary-text-color)}
.en-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);grid-template-rows:auto 1fr;gap:14px;align-items:start}
.en-card{display:grid;gap:10px;min-width:0;padding:16px;border-radius:18px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025)}
.en-card>header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.en-card h3{font-size:15px;font-weight:700}
.en-grid>.en-chart{grid-column:1;grid-row:1}
.en-chart .chart{max-width:none}
.en-grid>.en-break{grid-column:1;grid-row:2}
.en-grid>.en-sess{grid-column:2;grid-row:1/span 2;align-self:stretch;display:flex;flex-direction:column}
.en-sess>.en-list{flex:1 1 auto}
.en-sess>.en-foot{margin-top:auto}
.en-key{display:flex;gap:12px;font-size:12px;color:var(--secondary-text-color)}
.en-key span{display:inline-flex;align-items:center;gap:6px}
.en-key i{width:9px;height:9px;border-radius:3px}
.en-sub{font-size:12px;font-weight:600;color:var(--secondary-text-color);margin-top:4px}
.sb{display:flex;gap:3px;height:12px;border-radius:999px;overflow:hidden;background:rgba(var(--rgb-primary-text-color,255,255,255),.08)}
.sb i{min-width:4px}
.sb-k{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:6px 14px;font-size:12.5px}
.sb-k span{display:flex;align-items:center;gap:7px;min-width:0}
.sb-k span>i{flex:none;width:9px;height:9px;border-radius:3px}
.sb-k b{margin-left:auto;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.sb-k em{font-style:normal;color:var(--secondary-text-color);min-width:36px;text-align:right}
.en2 .en-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.en2 .en-filters .cc-select{width:100%;min-height:40px}
.en2 .en-list{gap:6px;align-content:start}
.en2 .en-row{grid-template-columns:auto minmax(0,1.3fr) auto minmax(0,.8fr) minmax(0,.9fr) auto;gap:12px;padding:10px 12px;border-left-width:1px;border-radius:14px;text-align:left;font:inherit;color:inherit;background:transparent;width:100%}
.en-dot{width:9px;height:9px;border-radius:50%;background:var(--c-paid)}
.en-row[data-state=free] .en-dot{background:var(--c-free)}.en-row[data-state=unpriced] .en-dot{background:var(--c-unpriced)}
.en-type{padding:3px 8px;border-radius:8px;border:1px solid var(--cc-line);font-size:11px;font-weight:700;color:var(--secondary-text-color)}
.en-num strong,.en-cost strong{font-variant-numeric:tabular-nums}
.en-cost{text-align:right}
.en-row[data-day-sel]{border-color:var(--cc-ac);box-shadow:0 0 0 1px var(--cc-ac) inset}
.cl-now{display:block;min-width:0}
.cl-hist .ed-row{min-height:48px}.cl-hrow{display:flex!important;align-items:center;gap:10px;min-width:0}.cl-hrow>ha-icon{--mdc-icon-size:20px;flex:none;color:var(--secondary-text-color)}.cl-hrow>span{display:grid;gap:2px;min-width:0}
.en-tlink:focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}
.en-view{margin-left:auto}.en-view button{display:grid;place-items:center;min-width:36px;padding:4px 8px}.en-view ha-icon{--mdc-icon-size:18px}
.en-table-wrap{overflow-x:auto;border:1px solid var(--cc-line);border-radius:12px;flex:1 1 auto}
.en-table{width:100%;border-collapse:collapse;font-size:12.5px;min-width:480px}
.en-table th{position:sticky;top:0;text-align:left;font-size:11px;font-weight:650;color:var(--secondary-text-color);padding:8px 10px;background:var(--card-background-color);border-bottom:1px solid var(--cc-line)}
.en-table td{padding:8px 10px;border-bottom:1px solid var(--cc-line);white-space:nowrap}
.en-table tr:last-child td{border-bottom:0}
.en-table .en-tnum{text-align:right;font-variant-numeric:tabular-nums}
.en-table tr[data-state=unpriced] .en-tcost{color:rgb(var(--ds-warn,250,204,21))}
.en-table tr[data-state=free] .en-tcost{color:rgb(var(--ds-ok,52,211,153))}
.en-tlink{border:0;background:transparent;color:var(--cc-ac);font:inherit;font-weight:600;padding:0;cursor:pointer;text-align:left}
.en-go{--mdc-icon-size:18px;color:var(--secondary-text-color)}
.en2 .en-foot{border-top:0;padding-top:0;gap:8px;flex-wrap:wrap}
.en-status{margin:0}
.en-day{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:14px;border:1px solid rgba(var(--cc-ac-rgb),.45);background:rgba(var(--cc-ac-rgb),.08)}
.en-day>span{display:grid;gap:2px}.en-day small{font-size:12px;color:var(--secondary-text-color)}
.en-avg{display:grid;gap:2px;margin:0}.en-avg b{font-size:18px}.en-avg small{font-size:12px;color:var(--secondary-text-color)}
.c-tip-go{margin-left:6px;padding:2px 8px;min-height:28px;border-radius:999px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--cc-ac);font:inherit;font-size:12px;font-weight:650;cursor:pointer}
.cc-sheet .hz-areas{margin-bottom:16px}.cc-sheet .hz-area{min-width:0}
@media(max-width:340px){.hz-gl{font-size:10.5px;letter-spacing:-.01em}.hz-list li{padding-inline:1px}.cc-sheet .hz-area .dk-row{gap:7px;padding-inline:8px}.cc-sheet .hz-area .hz-sb{padding:3px 6px;font-size:10px}.cc-sheet .hz-area .dk-x{font-size:12px}.cc-sheet .hz-area .dk-x small{font-size:11px}}
@media(min-width:341px) and (max-width:375px){.cc-sheet .hz-area .dk-row{gap:9px;padding-inline:11px}.cc-sheet .hz-area .dk-x{font-size:13px}}
.cc-sheet .hz-area-body{display:grid;gap:10px;padding:0 16px 14px;min-width:0}
.cc-sheet .hz-flat{display:grid;gap:8px;min-width:0}
.cc-sheet .hz-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));column-gap:22px;margin:0;border-top:1px solid var(--cc-line)}
.cc-sheet .hz-r{display:flex;align-items:baseline;justify-content:space-between;gap:12px;min-width:0;padding:8px 0;border-bottom:1px solid var(--cc-line)}
.cc-sheet .hz-r.wide{grid-column:1/-1;display:grid;gap:2px;justify-content:stretch}
.cc-sheet .hz-kv dt{font-size:12.5px;color:var(--secondary-text-color);flex:none;max-width:48%}.cc-sheet .hz-r.wide dt{max-width:none}
.cc-sheet .hz-kv dd{display:flex;align-items:baseline;gap:6px;margin:0;min-width:0;font-size:13.5px;font-weight:650;text-align:right;overflow-wrap:anywhere}.cc-sheet .hz-r.wide dd{text-align:left}
.cc-sheet .hz-r[data-tone] dd::before{content:"";flex:none;align-self:center;width:8px;height:8px;border-radius:50%;background:var(--secondary-text-color)}
.cc-sheet .hz-r[data-tone=ok] dd::before{background:rgb(var(--ds-ok,52,211,153))}.cc-sheet .hz-r[data-tone=warn] dd::before{background:rgb(var(--ds-warn,250,204,21))}.cc-sheet .hz-r[data-tone=bad] dd::before{background:rgb(var(--ds-bad,248,113,113))}
.cc-sheet .hz-r[data-tone=bad] dd{color:rgb(var(--ds-bad,248,113,113))}
.cc-sheet .hz-fn{margin:2px 0;font-size:12px;line-height:1.5;color:var(--secondary-text-color)}
.cc-sheet .hz-link{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 0;border:0;border-top:1px solid var(--cc-line);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}.cc-sheet .hz-link>span{flex:1;display:grid;gap:1px;min-width:0}.cc-sheet .hz-link strong{font-size:13.5px}.cc-sheet .hz-link small{font-size:12px;color:var(--secondary-text-color)}.cc-sheet .hz-link .lead{--mdc-icon-size:20px;color:var(--cc-ac)}
.cc-sheet .hz-tech{border-top:1px solid var(--cc-line);padding-top:2px}.cc-sheet .hz-tech>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:40px;list-style:none;cursor:pointer;font-size:13px;font-weight:650}.cc-sheet .hz-tech>summary::-webkit-details-marker{display:none}.cc-sheet .hz-tech[open] .hz-chev{transform:rotate(180deg)}.cc-sheet .hz-tech .hz-kv{border-top:0}
.cc-sheet .hz-sb[data-status=warning]{color:rgb(var(--cc-attn));background:rgba(var(--cc-attn),.15)}.cc-sheet .hz-sb[data-status=error]{color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.15)}.cc-sheet .hz-sb[data-status=none],.cc-sheet .hz-sb[data-status=disabled],.cc-sheet .hz-sb[data-status=not_applicable]{color:var(--secondary-text-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.en2 .en-foot .ghost{gap:7px}
.sd{display:grid;gap:14px;max-width:880px;margin:0 auto;width:100%}
.sd-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}
.sd-plot{min-height:220px}
.sd-plot .curve-heading>h3{display:none}
.sd-plot .charging-curve-block{margin:0;padding:0;border:0;background:none}
.sd-facts{grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}
.sd-facts div{display:grid;gap:3px}
.sd-facts span{font-size:12px;color:var(--secondary-text-color)}
.sd-facts b{font-size:14.5px}
.sd-acts{display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap}
.cc-sheet .sd-acts .btn1{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border:0;border-radius:12px;background:var(--cc-ac);color:var(--cc-ink);font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.cc-sheet .sd-acts .ghost{display:inline-flex;align-items:center;gap:8px;min-height:44px}
.cc-sheet .sd-del{color:rgb(var(--ds-bad,248,113,113))}
.sd-ed{max-width:760px}
.sd-ed .history-session{display:block}
.sd-ed .enpanel .cc-editor-head{display:none}
@media(max-width:1000px){.en-grid{grid-template-columns:minmax(0,1fr);grid-template-rows:none}.en-grid>.en-chart,.en-grid>.en-break,.en-grid>.en-sess{grid-column:1;grid-row:auto}.en-kpis2{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){
  .sb-k{grid-template-columns:minmax(0,1fr)}
  .kpi2{padding:10px 12px;gap:10px}.kpi2-ico{width:36px;height:36px;border-radius:11px}.kpi2 b{font-size:18px}
  .en-card{padding:12px}
  .en2 .en-row{grid-template-columns:auto minmax(0,1fr) auto auto;gap:4px 10px}
  .en2 .en-row .en-type{display:none}
  .en2 .en-row .en-num{grid-column:2;grid-row:2}.en2 .en-row .en-cost{grid-column:3;grid-row:1/span 2;align-self:center}
  .en2 .en-row .en-go{grid-column:4;grid-row:1/span 2}
  .sd-kpis{grid-template-columns:minmax(0,1fr)}
}
/* ===== Quick editors ===== */
.cc-sheet .sh-body{display:grid;align-content:start;gap:12px}
/* a canonical page keeps its full height; the notes under it follow it, never cover it */
.cc-sheet .sh-body:has(>.canon){grid-auto-rows:max-content}
.cc-sheet .x.back svg{stroke-width:2.2}
.cc-sheet[data-kind=maintenance][data-editor] .sh-body{display:flex;flex-direction:column;padding-bottom:0}.cc-sheet[data-kind=maintenance][data-editor] .canon{display:flex!important;flex-direction:column;flex:1 0 auto}
.sh-foot{display:flex;gap:10px;flex:none;padding:12px 14px calc(12px + var(--safe-bottom));border-top:1px solid var(--divider-color);background:var(--card-background-color)}
.sh-foot .btn1,.sh-foot .btn2:not(.icon-btn){flex:1}
.btn1.sm{flex:none;white-space:nowrap;min-height:42px;padding:8px 14px;font-size:13px;border-radius:12px}
.btn2.icon-btn{width:48px;padding:0;flex:none}
.ed-card{display:grid;gap:12px;padding:16px;border-radius:18px;border:1px solid var(--cc-line);background:var(--card-background-color);min-width:0}
.ed-card h4{margin:0;font-size:15px;font-weight:700}
.ed-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;font-size:14px}
.ed-row>span{display:grid;gap:2px;min-width:0}
.ed-row strong{font-size:14px;font-weight:650;overflow-wrap:anywhere}
.ed-row small{font-size:12px;color:var(--secondary-text-color)}
.ed-row+.ed-row{border-top:1px solid var(--cc-line);padding-top:8px}
.ed-sep{border-top:1px solid var(--cc-line);padding-top:12px}
.ed-err{margin:0;padding:10px 12px;border-radius:12px;font-size:13px;color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.1);border:1px solid rgba(var(--ds-bad,248,113,113),.35)}
.ed-gauge{display:grid;place-items:center}
.ed-big{font-size:40px;font-weight:760;letter-spacing:-.03em;color:rgb(var(--ds-info,121,173,255));font-variant-numeric:tabular-nums}
.ed-mid{font-size:22px;font-weight:720;font-variant-numeric:tabular-nums}
.stepper{display:flex;align-items:center;justify-content:space-between;gap:10px}
.ed-link{display:flex;align-items:center;gap:12px;width:100%;min-height:64px;padding:12px 16px;border-radius:18px;border:1px solid var(--cc-line);background:var(--card-background-color);text-align:left;font:inherit;color:inherit}
.ed-link>span{flex:1;display:grid;gap:2px;min-width:0}
.ed-link strong{font-size:14.5px}
.ed-link small{font-size:12.5px;color:var(--secondary-text-color)}
.ed-link>ha-icon{--mdc-icon-size:20px;color:var(--secondary-text-color)}
.ed-link>ha-icon.lead{color:var(--cc-ac);--mdc-icon-size:24px}
.fld{display:grid;gap:6px;font-size:12.5px;color:var(--secondary-text-color);min-width:0}
.fld input:where(:not([type=range])){box-sizing:border-box;width:100%;min-width:0;min-height:48px;padding:10px 14px;border-radius:13px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--primary-text-color);font:inherit;font-size:16px;color-scheme:inherit}
.fld-time input{font-size:34px;font-weight:760;letter-spacing:-.03em;min-height:60px;padding:4px 8px;width:auto;max-width:100%;background:transparent;border-color:transparent}
.fld-time input:focus-visible{border-color:var(--cc-ac)}
.num{width:96px;min-height:44px;padding:8px 10px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);color:inherit;font:inherit;font-size:15px;text-align:right}
.rng{-webkit-appearance:none;appearance:none;width:100%;height:28px;margin:0;background:transparent;--p:50%}
.rng::-webkit-slider-runnable-track{height:8px;border-radius:8px;background:linear-gradient(90deg,var(--cc-ac) var(--p),var(--cc-soft2) var(--p))}
.rng::-moz-range-track{height:8px;border-radius:8px;background:var(--cc-soft2)}
.rng::-moz-range-progress{height:8px;border-radius:8px;background:var(--cc-ac)}
.rng::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;margin-top:-9px;border-radius:50%;background:var(--cc-ac);border:3px solid var(--card-background-color);box-shadow:0 0 0 1px var(--cc-ac),0 2px 6px rgba(0,0,0,.35)}
.rng::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:var(--cc-ac);border:3px solid var(--card-background-color)}
.rng:disabled{opacity:.45}
.rng:focus-visible{outline:2px solid var(--cc-ac);outline-offset:4px;border-radius:8px}
.seg-sm button{min-height:34px;padding:4px 8px}
.wd-pick button{display:grid;place-items:center;height:40px;border:0;border-radius:10px;font:inherit;font-size:13px;font-weight:700;color:var(--secondary-text-color);background:var(--cc-soft)}
.wd-pick button[aria-pressed=true]{background:rgba(var(--ds-info,121,173,255),.32);color:var(--primary-text-color)}
.sc-list{display:grid;gap:10px}
.sc{display:grid;gap:10px;padding:14px;border-radius:16px;border:1px solid var(--cc-line);background:var(--cc-soft);min-width:0}
.sc[data-on=true]{border-color:rgba(var(--ds-info,121,173,255),.35);background:linear-gradient(160deg,rgba(var(--ds-info,121,173,255),.16),rgba(var(--ds-info,121,173,255),.05))}
.sc-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
.sc-top strong{font-size:15px;font-weight:700;overflow-wrap:anywhere;min-width:0}
.sc-sub{font-size:13px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.sc-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;font-variant-numeric:tabular-nums}
.qbar{position:relative;height:12px;border-radius:999px;background:var(--cc-soft2);overflow:hidden}
.qbar i{position:absolute;top:0;bottom:0;background:rgb(var(--ds-info,121,173,255))}
.qbar-k{display:flex;justify-content:space-between;font-size:11px;color:var(--secondary-text-color);font-variant-numeric:tabular-nums}
.pl-bar{position:relative;height:14px;border-radius:999px;background:var(--cc-soft2);overflow:hidden}
.pl-bar i{position:absolute;top:0;bottom:0;background:var(--cc-ac);opacity:.85}
.pl-two{display:grid;gap:12px}
.pl-time{display:flex;align-items:center;justify-content:space-between;min-height:52px;padding:0 16px;border-radius:13px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--primary-text-color)}
.pl-time b{font-size:20px;font-weight:650;font-variant-numeric:tabular-nums}
.pl-time ha-icon{--mdc-icon-size:22px;color:var(--secondary-text-color)}
.pl-q{height:14px}
.st-quick{background:linear-gradient(180deg,rgba(var(--cc-ac-rgb),.07),transparent 70%),var(--card-background-color);margin-bottom:var(--gap)}
.st-quick h3{margin:0;font-size:15px}
.qchips{display:flex;flex-wrap:wrap;gap:8px}
.qchip{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border:1px solid var(--divider-color);border-radius:12px;background:transparent;font-size:13px;font-weight:600;color:var(--primary-text-color)}
.qchip ha-icon{--mdc-icon-size:18px}
.qchip:hover{border-color:rgba(var(--cc-ac-rgb),.45);background:rgba(var(--cc-ac-rgb),.06)}
.cat-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.cat{display:grid!important;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:14px;min-height:76px!important;padding:14px 16px!important}
.cat-ico{width:40px!important;height:40px!important;border-radius:12px}
.cat-ico ha-icon{--mdc-icon-size:20px}
.cat b{font-size:14.5px}
.cat em{margin:0!important;white-space:nowrap;font-size:11px}
.cat-go{--mdc-icon-size:20px;color:var(--secondary-text-color);grid-column:4}
.st-quick{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.w-agenda{grid-column:1/-1;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:14px 18px;padding:12px 16px!important}
.ag-head h3{margin:0;font-size:13px;font-weight:650;color:var(--secondary-text-color);}
.ag-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;min-width:0}
.ag-item{display:flex;align-items:center;gap:10px;min-width:0;min-height:52px;padding:8px 12px;border:1px solid var(--cc-line);border-radius:14px;background:var(--cc-soft);text-align:left;font:inherit;color:inherit;cursor:pointer}
.ag-item:hover{border-color:rgba(var(--cc-ac-rgb),.4)}
.ag-ico{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:10px;background:rgba(var(--pc-neutral),.14);color:rgb(var(--pc-neutral))}
.ag-ico ha-icon{--mdc-icon-size:18px}
.ag-item[data-tone=climate] .ag-ico{background:rgba(var(--pc-climate),.14);color:rgb(var(--pc-climate))}
.ag-item[data-tone=charge] .ag-ico{background:rgba(var(--pc-charge),.14);color:rgb(var(--pc-charge))}
.ag-item[data-tone=service] .ag-ico{background:rgba(var(--pc-service),.14);color:rgb(var(--pc-service))}
.ag-item[data-tone=warn] .ag-ico{background:rgba(var(--cc-attn),.16);color:rgb(var(--cc-attn))}
.ag-item[data-tone=bad] .ag-ico{background:rgba(var(--ds-bad,248,113,113),.16);color:rgb(var(--ds-bad,248,113,113))}
.ag-t{display:grid;gap:1px;min-width:0}
.ag-t small{font-size:11px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.ag-t b{font-size:14px;font-weight:650;line-height:1.25;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.ag-t em{font-style:normal;font-size:11px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.ag-t .sk{height:14px}
.ag-qa{display:grid;grid-template-columns:repeat(4,minmax(78px,1fr));gap:8px;min-width:0}
.ag-qa .qa{--qt:var(--pc-neutral);position:relative;display:grid;justify-items:center;align-content:center;gap:5px;box-sizing:border-box;width:auto;min-width:0;min-height:72px;padding:10px 6px;border:1px solid rgba(var(--qt),.3);border-radius:14px;background:rgba(var(--qt),.1);color:var(--primary-text-color);font:inherit;text-align:center;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background-color .18s ease,border-color .18s ease}
.ag-qa .qa[data-tone=climate]{--qt:var(--pc-climate)}.ag-qa .qa[data-tone=schedule]{--qt:var(--pc-finance)}.ag-qa .qa[data-tone=charge]{--qt:var(--pc-charge)}.ag-qa .qa[data-tone=service]{--qt:var(--pc-service)}
.ag-qa .qa ha-icon{--mdc-icon-size:24px;color:rgb(var(--qt))}
.ag-qa .qa span{position:static;width:auto;height:auto;overflow:visible;clip:auto;white-space:normal;font-size:12.5px;font-weight:600;line-height:1.2;overflow-wrap:anywhere}
.ag-qa .qa:hover{border-color:rgba(var(--qt),.55);background:rgba(var(--qt),.16)}
.ag-qa .qa:active{background:rgba(var(--qt),.22)}
.ag-qa .qa:focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}
.ag-qa .qa .qa-s{display:none}
@media (prefers-reduced-motion:reduce){.ag-qa .qa{transition:none}}
/* between a tablet and a wide desktop the heading goes above, so a long word (Preacondicionamiento) is never broken */
@container cc (min-width:1200px) and (max-width:1399px){.w-agenda{grid-template-columns:minmax(0,1fr) auto;row-gap:10px}.ag-head{grid-column:1/-1}.ag-item{padding:8px;gap:8px}.ag-qa .qa span{font-size:12px}}
@container cc (max-width:1199px){.w-agenda{grid-template-columns:minmax(0,1fr) auto}.ag-head{grid-column:1/-1}.ag-list{grid-column:1/-1;grid-row:2}.ag-qa{grid-column:1/-1;grid-row:3}}
@container cc (max-width:719px){.w-agenda{gap:8px}.ag-head h3{font-size:11.5px}.ag-list{grid-template-columns:1fr;gap:6px}.ag-item{min-height:44px;padding:5px 10px;gap:9px;border-radius:12px}.ag-ico{width:28px;height:28px;border-radius:9px}.ag-ico ha-icon{--mdc-icon-size:16px}.ag-t{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex:1}.ag-t small{font-size:12px;flex:0 1 auto}.ag-t b{font-size:13.5px;flex:0 1 auto;min-width:0;max-width:62%;text-align:right}.ag-t em{display:none}.ag-t .sk{width:40%!important}.ag-qa{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.ag-qa .qa{min-height:64px;padding:8px 4px}.ag-qa .qa span{font-size:11.5px}}
/* narrow phones: a long label keeps its words whole and the value moves under it; the view switches wrap instead of cutting */
@container cc (max-width:479px){.ag-t{flex-wrap:wrap;row-gap:0;min-width:0}.ag-t b{max-width:100%;margin-left:auto}.ag-t small{overflow-wrap:break-word}}
@container cc (max-width:719px){.en-ctl{flex-wrap:wrap}.en-ctl .seg{flex:1 1 auto;min-width:0}.en-ctl .seg button{min-width:0;padding-left:6px;padding-right:6px}}
@container cc (max-width:479px){.ag-qa{gap:4px}.ag-qa .qa{min-height:58px;gap:5px;padding:8px 1px;border-radius:12px;align-content:start}.ag-qa .qa ha-icon{--mdc-icon-size:19px}.ag-qa .qa span{font-size:10.5px;overflow-wrap:normal}.ag-qa .qa .qa-l{display:none}.ag-qa .qa .qa-s{display:block}}
@container cc (max-width:359px){.ag-qa .qa span{font-size:9.5px;letter-spacing:-.01em}}
.st-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.st-search{display:flex;align-items:center;gap:8px;flex:0 1 320px;min-width:0;min-height:42px;padding:0 12px;border:1px solid var(--cc-line);border-radius:12px;background:var(--cc-soft)}
.st-search:focus-within{outline:2px solid var(--cc-ac);outline-offset:2px}
.st-search ha-icon{--mdc-icon-size:18px;color:var(--secondary-text-color);flex:none}
.st-search input{flex:1;min-width:0;border:0;background:transparent;color:var(--primary-text-color);font:inherit;font-size:16px;outline:none;padding:10px 0;-webkit-appearance:none;appearance:none;border-radius:0}
.st-search input:focus,.st-search input:focus-visible{outline:0;box-shadow:none}
.st-search input::-webkit-search-cancel-button,.st-search input::-webkit-search-decoration{-webkit-appearance:none;display:none}
.st-clear{flex:none;display:grid;place-items:center;width:30px;height:30px;margin:0 -6px 0 0;padding:0;border:0;border-radius:50%;background:transparent;color:var(--secondary-text-color);cursor:pointer}
.st-clear:focus-visible{outline:0}
.st-clear[hidden]{display:none}.st-clear ha-icon{--mdc-icon-size:18px}
.st-count{margin:2px 4px 8px;font-size:12px;color:var(--secondary-text-color)}
.cat-path{display:block;margin-top:2px;font-size:11px;color:var(--secondary-text-color);opacity:.85;overflow-wrap:anywhere}
.st-empty{display:grid;justify-items:center;gap:6px;padding:28px 12px;text-align:center;color:var(--secondary-text-color)}
.st-empty ha-icon{--mdc-icon-size:28px}.st-empty p{margin:0}
.cat-group{display:grid;gap:8px;margin-bottom:var(--gap)}
.cat-group>h3{margin:4px 4px 0;font-size:13px;font-weight:600;color:var(--secondary-text-color)}
.cat-grid:is([data-n="2"],[data-n="4"]){grid-template-columns:repeat(2,minmax(0,1fr))}
@container cc (min-width:720px) and (max-width:999px){.cat-grid[data-n="3"] .cat:last-child{grid-column:1/-1}}
@container cc (max-width:999px){.cat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container cc (max-width:719px){.cat-grid,.cat-grid[data-n]{grid-template-columns:1fr;gap:8px}.cat em{white-space:normal;max-width:96px;text-align:right}.cat{min-height:64px!important;padding:12px 14px!important}.qchip{flex:1 1 auto;justify-content:flex-start;max-width:100%;text-align:left}.st-search{flex:1 1 100%}}
/* ===== Overview layout (real-device round): 12-column bento on a wide container, shared row edges, natural heights on
   a phone. Placement follows the container width (container cc), never only the viewport. ===== */
.cc-grid{align-items:stretch}
.cc-grid>.w{height:auto}
/* §31 compact desktop row: Energy Insights, Preconditioning and Charging Control sit in ONE row (5/3/4 of the 12-column
   grid ≈ 42/26/32 %). The earlier stacked form put Preconditioning above Charging Control beside a two-row Energy
   widget, which stretched Energy to their combined height and left most of it empty. Heights stay natural (no fixed
   height anywhere); the row simply stretches the three to the tallest of them, so their edges line up. */
.w-energy{grid-column:span var(--dspan,5)}
.w-pre{grid-column:span var(--dspan,3)}
.w-charge{grid-column:span var(--dspan,4)}
.w-sess,.w-activity{grid-column:span var(--dspan,6)}
.w-notify{grid-column:1/-1}
.w-loc{grid-column:1/-1}
.w-loc .loc-line{display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:start;cursor:pointer}
.loc-gear{display:grid;place-items:center;flex:none;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--secondary-text-color);cursor:pointer}
.loc-gear:hover,.loc-gear:focus-visible{color:var(--cc-ac);background:rgba(var(--cc-ac-rgb),.12)}
.loc-gear ha-icon{--mdc-icon-size:20px}
.cc-sheet .sh .x.loc-gear{width:40px;height:40px;border:1px solid var(--divider-color);border-radius:11px;color:var(--primary-text-color)}
.w-loc .loc-line:focus-visible{outline:2px solid rgb(var(--cc-ac-rgb));outline-offset:3px;border-radius:12px}
.w-loc .loc-line .zico{display:grid;place-items:center;flex:none;width:36px;height:36px;min-height:0;border-radius:12px;background:rgba(var(--cc-ac-rgb),.16);color:rgb(var(--cc-ac-rgb))}
.w-loc .loc-line .zico ha-icon{--mdc-icon-size:20px}
.w-loc .loc-line .txt{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto}
.w-loc .loc-line b{font-size:15px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
.w-loc .loc-line small{font-size:12px;line-height:1.35;color:var(--secondary-text-color);overflow-wrap:anywhere}
.w-loc .loc-line .chev{flex:none;--mdc-icon-size:20px;opacity:.55;color:var(--secondary-text-color)}
.w-maint{grid-column:1/-1}
.w-energy .en-plot{flex:1 1 auto;display:flex;flex-direction:column;justify-content:flex-end;gap:8px;min-width:0}
.w-energy .en-plot>.chart>svg{flex:none}
.w-energy .en-plot>.empty{flex:1 1 auto;justify-content:center}
.w-energy .cmb-alt{margin:0}
.w-pre .foot,.w-notify .foot,.w-activity .foot,.w-sess .foot{margin-top:auto}
.w-sess{display:flex;flex-direction:column;gap:12px;--tone-rgb:var(--pc-charge)}
.w-sess .w-ico{color:rgb(var(--pc-charge));background:rgba(var(--pc-charge),.15)}
.w-sess .ss-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.w-sess .ss-stat{min-width:0;padding:10px 8px;border:1px solid var(--divider-color);border-radius:12px}
.w-sess .ss-stat>span{display:block;font-size:11.5px;color:var(--secondary-text-color)}
.w-sess .ss-stat b{display:block;font-size:clamp(14px,4.5vw,17px);line-height:1.3;font-weight:700;font-variant-numeric:tabular-nums}.w-sess .ss-n{white-space:nowrap}.w-sess .ss-stat b small{font-size:12px;font-weight:600;color:var(--secondary-text-color);white-space:nowrap}
@container cc (max-width:479px){.w-sess .ss-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.w-sess .ss-stat:last-child{grid-column:1/-1;display:flex;align-items:baseline;justify-content:space-between;gap:10px}}
.w-sess .ss-last{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:14px;background:rgba(var(--rgb-primary-text-color,255,255,255),.035)}
.w-sess .ss-lh{display:flex;align-items:center;justify-content:space-between;gap:8px}
.w-sess .ss-lrow{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.w-sess .ss-lrow strong{display:block;font-size:14px}.w-sess .ss-lrow small{display:block;font-size:12px;color:var(--secondary-text-color)}
.w-sess .ss-lnum{text-align:right}.w-sess .ss-lnum b{display:block;font-size:16px;font-variant-numeric:tabular-nums}
.w-sess .ss-lnum small[data-state=free]{color:rgb(var(--pc-charge))}
.w-sess .ss-soc{position:relative;height:10px;border-radius:5px;background:rgba(var(--rgb-primary-text-color,255,255,255),.08);overflow:hidden}
.w-sess .ss-soc i{position:absolute;top:0;bottom:0;left:0}.w-sess .ss-from{background:rgba(var(--pc-charge),.35)}.w-sess .ss-add{background:rgb(var(--pc-charge))}
.w-sess .ss-socl{display:flex;justify-content:space-between;font-size:11.5px;color:var(--secondary-text-color);font-variant-numeric:tabular-nums}
.w-sess .foot{display:flex;justify-content:space-between;gap:8px}
/* Charging graphics are the fixed charging mint in every theme; the theme accent stays on the controls. */
.w-charge{container:chg/inline-size}
/* §31: inside the shared row the Energy card is about 42 % wide, so its own blocks are tightened (the Energy workspace is
   unchanged): a slightly smaller hero, the two summary cards closer together, and the chart left at its natural aspect.
   No information is removed — the expense note, the legend and the unpriced/free wording all stay. */
.w-energy{gap:6px}
.w-energy .cmb{gap:8px}
.w-energy .cmb .hero b{font-size:27px}
.w-energy .cmb .hero-cost b{font-size:19px}
.w-energy .cmb .hero small{font-size:11px}
.w-energy .cmb-split{gap:8px}
.w-energy .cmb-part{padding:8px 10px;border-radius:12px;gap:2px}
.w-energy .cmb-part b{font-size:17px}
.w-energy .cmb-note{font-size:10.5px}
.w-energy .en-ctl{gap:6px}
.w-energy .w-head{gap:8px}
.w-energy .en-legend{gap:6px}
.w-energy .en-legend .legend{font-size:11px}
.w-energy .en-legend .note{font-size:10.5px}
@container cc (min-width:1000px){
  /* §31: in the shared row the total sits beside the two summary cards instead of stacking three tall blocks; the
     "fuel bought, not consumed" note keeps its own line under both, so nothing is hidden. */
  .w-energy .cmb{grid-template-columns:minmax(0,.95fr) minmax(0,1.15fr);align-items:center;column-gap:10px;row-gap:2px}
  .w-energy .cmb>.cmb-top{grid-column:1;grid-row:1}
  .w-energy .cmb>.cmb-split{grid-column:2;grid-row:1}
  .w-energy .cmb>.cmb-note{grid-column:1/-1;grid-row:2}
  /* the three widgets' inner blocks lose a few pixels so the shared row lands in the compact band (no content removed) */
  .w-energy,.w-pre,.w-charge{padding:13px}
  .w-energy .w-head,.w-pre .w-head,.w-charge .w-head{padding-bottom:1px}
  .w-energy .en-ctl{padding-bottom:0}
  /* the view and the period share one line in every language: each choice is as wide as its word, not as the longest one */
  .w-energy .en-ctl .seg{grid-auto-columns:auto;gap:2px;padding:2px}
  .w-energy .en-ctl .seg button{padding-inline:clamp(4px,calc(2.2cqi - 23px),11px);font-size:clamp(11.5px,.9cqi,12.5px)}
  /* electricity and litres side by side, each on its own axis: two stacked charts made the row a whole chart taller */
  .w-energy .en-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
  .w-pre .banner,.w-charge .banner{padding:6px 9px;line-height:1.35}
  /* the ring keeps its size in the shared row because the two rows stand side by side under it */
  .chg{gap:10px}.chg-ring{width:min(100%,266px)}
}
@container cc (min-width:1000px){@container chg (min-width:340px) and (max-width:539px){
  .chg-side{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .chg-row{gap:8px;min-height:62px;padding:8px 9px}
  .chg-row .lead{--mdc-icon-size:18px;width:30px;height:30px;border-radius:9px}
  .chg-row strong{font-size:13px}.chg-row small{font-size:12px}.chg-row .chev{display:none!important}
}}
/* a laptop with the Home Assistant sidebar open: the climate card gets the wider place, its words are the longest */
@container cc (min-width:1000px) and (max-width:1199px){
  .w-pre{grid-column:span var(--dspan,4)}.w-charge{grid-column:span var(--dspan,3)}
  .cc-grid[data-mid=swap]>.w-pre{grid-column:span 4}
  .cc-grid[data-mid=swap]>.w-charge{grid-column:span 3}
  .w-energy .cmb{grid-template-columns:minmax(0,.8fr) minmax(0,1.3fr)}
  .w-energy .cmb-part{padding:8px}.w-energy .cmb-part b{font-size:14.5px}
}
@container cc (min-width:1000px) and (max-width:1299px){.w-pre .w-title h3,.w-charge .w-title h3{font-size:14px;letter-spacing:-.015em}.w-energy .cmb-part{padding-inline:8px}.w-energy .cmb-part b{font-size:15px}.w-pre .nr-k{font-size:11px}.w-pre .nr2-top,.w-pre .pp-top{gap:5px}.w-pre .pp-lab{font-size:12px}}
@container cc (max-width:999px){
  .w-energy{grid-column:1/-1;grid-row:auto}
  .w-pre,.w-charge{grid-column:span 3}
  .w-sess,.w-notify,.w-activity{grid-column:1/-1}
}
@container cc (min-width:720px) and (max-width:999px){.mt b{font-size:18px}}
@container cc (min-width:860px) and (max-width:999px){.w-sess,.w-activity{grid-column:span 3}}
@container cc (max-width:719px){
  .cc-grid{grid-template-columns:minmax(0,1fr);align-items:start}
  .cc-grid>.w,.cc-grid>.kpis{grid-column:1/-1}
  .w-pre,.w-charge{padding:14px}
  .w-pre .w-title h3,.w-charge .w-title h3{font-size:16px;hyphens:manual}
  /* one long word (Preacondicionamiento) must stay clear of the switch on the narrowest phones */
  @media(max-width:340px){.w-pre .w-title h3{font-size:13px;letter-spacing:-.02em}.w-activity .foot>.note{font-size:11px}}
  .w-pre .nr-facts,.w-pre .nr2-facts{white-space:normal;flex-wrap:wrap}
}
/* Quick alerts: tiles are one row each (icon, name and category, switch) in their own container; two columns only when
   the widget is wide enough for both. Icon colours follow the rule's category. */
.w-notify{container:wn/inline-size}
.w-notify .qa-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@container wn (max-width:400px){.w-notify .qa-grid{grid-template-columns:minmax(0,1fr)}}
@container wn (min-width:900px){.w-notify .qa-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container wn (min-width:700px){.w-notify .qa-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
.w-notify .qat{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px 12px;min-height:56px;height:auto;position:static;--qc:var(--pc-neutral)}
.w-notify .qat[data-g=charge]{--qc:var(--pc-charge)}.w-notify .qat[data-g=security]{--qc:var(--pc-security)}
.w-notify .qat[data-g=tyres]{--qc:var(--ds-warn,250,204,21)}.w-notify .qat[data-g=warning]{--qc:var(--ds-bad,248,113,113)}
.w-notify .qat[data-g=battery]{--qc:var(--pc-heat)}
.w-notify .qat-ico{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:rgba(var(--qc),.14);color:rgb(var(--qc));position:static}
.w-notify .qat-ico ha-icon{--mdc-icon-size:18px}
.w-notify .qat[data-on=false] .qat-ico{opacity:.6}
.w-notify .qat-t{display:grid;gap:1px;min-width:0}
.w-notify .qat-t strong{font-size:13px;font-weight:650;line-height:1.25;overflow-wrap:anywhere;white-space:normal}
.w-notify .qat-t small{font-size:11px;line-height:1.25;color:var(--secondary-text-color);overflow-wrap:anywhere}
.w-notify .qat .ccsw{position:relative;align-self:center}
@media(max-width:340px){.w-notify .qat{gap:8px;padding-inline:10px}}
.w-notify .line-btn{min-width:0}.w-notify .line-btn span{min-width:0;overflow-wrap:anywhere}
.w-notify .foot .lnk{text-align:start}

/* the selected Energy mode and period: the interaction accent, filled, with a ring so it reads on any surface */
/* Combined (PHEV) */
.cmb{display:grid;gap:10px}
.cmb .hero b{font-size:34px}
.cmb .hero[data-state=empty] b{font-size:20px}
.cmb-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.cmb-part{display:grid;gap:3px;align-content:start;padding:10px 12px;border-radius:14px;border:1px solid var(--cc-line);background:var(--cc-soft);min-width:0}
.cmb-part[data-k=elec]{--k:var(--pc-charge)}.cmb-part[data-k=fuel] .cmb-l ha-icon{color:var(--series-fuel)}
.cmb-l{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--secondary-text-color)}.cmb-l ha-icon{--mdc-icon-size:16px;color:rgb(var(--k))}
.cmb-part b{font-size:20px;font-weight:720;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.cmb-part small{font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.cmb-note{margin:0}
.chart .c-flag{fill:var(--c-unpriced)}
.en-cmb{display:grid;gap:14px}
/* the Energy windows on the design kit: the period with its figure, the tank, the figures below */
.en-sum{gap:14px}.en-choose{display:grid;gap:10px}.en-choose[hidden]{display:none}.en-period>button{padding:4px;font-size:13px}
.en-total{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;min-width:0}.en-total>div{min-width:0}.en-total>div>small{display:block;margin-bottom:2px;font-size:13px;line-height:1.35;color:var(--cp-muted-text,var(--secondary-text-color))}
.en-total>.dk-pill{margin-bottom:3px}
.en-none{margin:0;font-size:15px;font-weight:600;line-height:1.4;color:var(--primary-text-color)}.en-sum[data-state=empty] .en-none{padding:4px 0;text-align:center;font-weight:500;color:var(--cp-muted-text,var(--secondary-text-color))}
.en-sum .dk-bar>i[data-k=elec],.en-part[data-k=elec] i{background:var(--chart-accent,rgb(var(--pc-charge)))}.en-sum .dk-bar>i[data-k=fuel],.en-part[data-k=fuel] i{background:var(--series-fuel)}
.en-parts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.en-part{min-width:0}.en-part>small{display:block;font-size:12.5px;line-height:1.4;color:var(--cp-muted-text,var(--secondary-text-color));overflow-wrap:anywhere}
.en-part>b{display:block;margin:1px 0;font-size:19px;line-height:1.3;font-weight:700;letter-spacing:-.01em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.en-part i{display:inline-block;width:8px;height:8px;margin-inline-end:6px;border-radius:50%}.en-part:is([data-k=cost],[data-k=count]) i{display:none}
.en-part>small[data-warn]{color:var(--c-unpriced);font-weight:600}
.en-fu,.en-tank{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}.en-tank{padding:6px 0 2px}.en-fu>*{min-width:0}
@media(min-width:1001px){.en-sum:has(>.en-parts){grid-template-columns:minmax(0,1fr) minmax(0,1fr);column-gap:32px}.en-sum>:is(.dk-period,.en-choose,.dk-bar,.dk-note){grid-column:1/-1}.en-sum .en-choose{width:min(460px,100%);margin-inline:auto}
  .en-sum>.en-parts{align-self:end}.en-sum>.dk-bar{order:1}.en-sum>.dk-note{order:2}.en-fu{grid-template-columns:minmax(250px,2fr) 3fr;align-items:start}.en-fu>.en-bar{grid-column:1/-1;order:-1}.en-fu>:is(.en-chart,.dk-list){grid-column:1/-1}}
@container cc (max-width:420px){.cmb-split{grid-template-columns:minmax(0,1fr)}}

/* ===== Customize dashboard: inline editing, drag handles, lift and drop placeholder =====
   Every editing colour follows the Companion accent (--cc-ac) and each widget keeps its own tone, so the placeholder,
   the active handle and the lift follow the selected accent in dark and light themes; no fixed green is written here. */
.cc-customize{color:var(--secondary-text-color)}.cc-customize[hidden]{display:none!important}
.cc-customize:hover,.cc-customize:focus-visible{color:var(--cc-ac);background:rgba(var(--cc-ac-rgb),.12)}
.cc-editbar{position:sticky;top:var(--cc-edit-top,0px);z-index:22;display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 2px 12px;padding:7px 9px;border-radius:13px;border:1px solid rgba(var(--cc-ac-rgb),.42);background:color-mix(in srgb,var(--card-background-color) 90%,transparent);box-shadow:0 10px 24px -16px rgba(0,0,0,.6)}
.cc-editbar[hidden]{display:none}
.cc-editbar .eb-hint{display:inline-flex;align-items:center;gap:7px;min-width:0;font-size:12.5px;color:var(--secondary-text-color)}
.cc-editbar .eb-hint ha-icon{--mdc-icon-size:17px;color:var(--cc-ac);flex:none}
.cc-editbar .eb-hint span{overflow-wrap:anywhere}
.cc-editbar .eb-actions{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap}
.cc-editbar .eb-actions button{min-height:36px;padding:7px 12px;border-radius:10px;border:1px solid var(--divider-color);background:transparent;font:inherit;font-size:12.5px;font-weight:650}
.cc-editbar .eb-actions button:hover{background:rgba(var(--rgb-primary-text-color,255,255,255),.05)}
.cc-editbar .eb-actions .cta{border:0;background:var(--cc-ac);color:var(--cc-ink);padding:7px 14px}
.cc-editbar .eb-actions .cta:disabled{opacity:.55}
.cc-editing .cc-grid>.kpis{position:relative}
.cc-editing .cc-grid .w-head,.cc-editing .cc-grid .ag-head{padding-right:46px}
.cc-editing .cc-grid .kpis .kpi:last-child{padding-right:44px}
.drag-handle{position:absolute;top:4px;right:4px;z-index:3;display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:14px;background:transparent;color:var(--secondary-text-color);touch-action:none;cursor:grab}
.drag-handle::before{content:"";position:absolute;inset:8px;border-radius:10px;border:1px solid var(--cc-line);background:color-mix(in srgb,var(--card-background-color) 90%,transparent);box-shadow:0 1px 3px rgba(0,0,0,.18)}
.drag-handle::after{content:"";position:relative;width:12px;height:18px;background-image:radial-gradient(circle,currentColor 1.6px,transparent 1.7px);background-size:6px 6px;background-repeat:repeat}
.drag-handle:hover::before,.drag-handle[data-active]::before{border-color:var(--cc-ac);background:rgba(var(--cc-ac-rgb),.14)}
.drag-handle:hover,.drag-handle[data-active]{color:var(--cc-ac)}
.drag-handle:active,.drag-handle[data-active]{cursor:grabbing}
.drag-handle:focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}
/* The floating copy the engine makes from the widget: the whole card — chart, icons, values, gradient, own tone and
   radius — lifted above the dashboard, never a blank placeholder. The CSS scale property keeps the engine's own translate. */
.cc-drag-ghost{opacity:1!important;border-radius:var(--wr);pointer-events:none;transition:scale .16s cubic-bezier(.2,.8,.25,1);box-shadow:0 30px 60px -22px rgba(0,0,0,.7),0 0 0 1px rgba(var(--cc-ac-rgb),.5)}
/* The widget stays in the grid as the one destination: its own size and place, tinted in the accent, contents hidden. */
.cc-drag-slot{background:rgba(var(--cc-ac-rgb),.1)!important;box-shadow:inset 0 0 0 2px rgba(var(--cc-ac-rgb),.5)!important}
.cc-drag-slot>*{visibility:hidden}
/* The widgets that will share the row with the one being dragged: the same accent, lighter than the destination. */
.cc-grid>[data-drag-mate]{background-color:color-mix(in srgb,rgb(var(--cc-ac-rgb)) 9%,var(--card-background-color))!important;border-color:rgba(var(--cc-ac-rgb),.45)!important}
/* Phone: the destination is a compact accent line, so the list stays readable around the finger. The floating copy
   already shows the widget; the empty card would only hide its neighbours. */
.cc-grid[data-drag-compact] .cc-drag-slot{position:relative;height:36px!important;min-height:36px!important;max-height:36px!important;padding:0!important;overflow:hidden;border-color:transparent!important;background:transparent!important;box-shadow:none!important}
.cc-grid[data-drag-compact] .cc-drag-slot>*{display:none}
.cc-grid[data-drag-compact] .cc-drag-slot::after{content:"";position:absolute;left:8px;right:8px;top:50%;height:4px;margin-top:-2px;border-radius:999px;background:var(--cc-ac);box-shadow:0 0 0 4px rgba(var(--cc-ac-rgb),.16)}
.cc-editing .cc-grid{touch-action:pan-y;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}
.cc-grid[data-editing-drag]{cursor:grabbing}
@media(prefers-reduced-motion:reduce){.cc-drag-ghost{transition:none;box-shadow:0 1px 2px rgba(0,0,0,.14)}}
/* Round 4B: unified chart styling (tokens from source/companion-shared.css). */
.chart text{font-variant-numeric:tabular-nums}
.chart .c-lab{fill:var(--secondary-text-color);font-size:var(--chart-axis-size,10px);letter-spacing:.01em}
.chart .c-unit{font-size:var(--chart-axis-size,10px);font-weight:600;letter-spacing:.02em;opacity:.9}
.chart .c-grid{stroke:var(--divider-color);stroke-width:1;stroke-dasharray:var(--chart-grid-dash,3 4);opacity:var(--chart-grid-opacity,.55)}
.chart .c-base{stroke-dasharray:none;opacity:.85}
.chart .c-peak{font-size:11px;font-weight:650;fill:var(--primary-text-color)}
.legend{font-size:11px;gap:4px 10px}
.legend i{border-radius:2px;width:8px;height:8px;margin-right:4px}
.en-key{font-size:11px;gap:4px 10px}
.en-key i{width:8px;height:8px;border-radius:2px}
.c-tip{display:block;width:fit-content;max-width:100%;min-height:0;margin:6px auto 0;padding:var(--chart-tip-pad,5px 10px);border:1px solid var(--ds-line,var(--divider-color));border-radius:var(--chart-tip-r,10px);background:var(--ds-card,var(--card-background-color));font-size:var(--chart-tip-size,11.5px);line-height:1.4;color:var(--primary-text-color);text-align:center;font-variant-numeric:tabular-nums;box-sizing:border-box;overflow-wrap:anywhere}
.c-tip:empty{display:none}
.chart .c-bar[data-sel=true] path{stroke:var(--primary-text-color);stroke-width:1.5}
.chart .c-bar:focus-visible{outline:2px solid var(--primary-text-color);outline-offset:2px;border-radius:6px}
.chart .c-bar:focus-visible path{stroke:var(--primary-text-color);stroke-width:1.5}
.empty,.cc-chart-empty{padding:26px 14px;border:1px dashed var(--ds-line,var(--divider-color));border-radius:14px;background:color-mix(in srgb,var(--ds-card,var(--card-background-color)) 55%,transparent);font-size:12.5px;line-height:1.45;color:var(--ds-fg2,var(--secondary-text-color));text-align:center}
.cc-chart-empty .cc-chart-heading{font-size:13px;font-weight:600;color:var(--primary-text-color);margin-bottom:4px}

`;

/* Light theme: the accent and status colours are made for dark surfaces. Text written in them is mixed with the theme's own
   text colour (about 5:1 on white); the dark theme keeps the sheet exactly as written. Fills and borders are unchanged. */
const COLOURED_TEXT = /(?<![-\w])color:(rgb\(var\(--[\w-]+(?:,(?:[\d ,]+|var\(--[\w-]+\)))?\)\)|var\(--(?:cc-ac|c-free|c-paid|c-unpriced)\))/g;
const lightInk = css => css.replace(COLOURED_TEXT, "color:color-mix(in srgb,$1 45%,var(--primary-text-color))")
  .replace(/(?<![-\w])color:var\(--secondary-text-color\)/g, "color:color-mix(in srgb,var(--secondary-text-color) 75%,var(--primary-text-color))"); /* grey text on tinted chips */
/* The shared loader inside a sheet: its own style (a shadow root does not inherit it), drawn compact. */
const sheetLoaderCss = () => (window.__DEEPAL_COMPANION_UI?.loaderCss || "") + ".ldr.dc-loader.dc-loader{gap:8px;min-height:96px;padding:16px;box-sizing:border-box;font-size:12.5px}.dc-loader.dc-loader .dc-loader-ring{width:32px;height:32px}.dc-loader.dc-loader .dc-loader-ring .i,.dc-loader.dc-loader .dc-loader-initials{display:none}";

/* The notification activity inside a Health report: the same rows, drawn flat (no card, no frame, no dark surface) with one separator per entry. */
const HZ_FLAT_ACTIVITY = ".design-history{--design-bad:var(--ds-bad-sp);--design-warn:var(--ds-warn-sp);--design-info:var(--ds-info-sp)}" /* the activity's status tones: only the vehicle card defines them, this report takes the panel's */
  + ".design-history,.design-history .activity-list{background:transparent!important;border:0!important;box-shadow:none!important}.design-history .activity-list{display:block!important}"
  + ".design-history .activity-heading{margin:4px 0 4px!important}.design-history .activity-alert{background:transparent!important;border:0!important;border-top:1px solid var(--divider-color,rgba(127,127,127,.25))!important;border-radius:0!important;box-shadow:none!important;padding:10px 0 8px 12px!important}"
  + ".design-history .activity-alert::before{top:10px!important;bottom:8px!important}.design-history .activity-icon{background:transparent!important;width:28px!important;height:28px!important}.design-history .activity-alert{grid-template-columns:28px minmax(0,1fr) 36px!important}.design-history .activity-confirm{background:transparent!important}";
/* Card & Appearance Studio, inside the sheet's canonical root (panel stylesheet): editor beside a sticky preview when
   the sheet is wide, one focused pane with an Edit / Live preview switch when it is narrow. */
const STUDIO_CSS = ".stage{container-type:inline-size}.studio{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0}"
  /* the switch sticks flush under the sheet header on a solid band, so scrolled rows disappear under it and never show around it */
  + ".studio-bar{position:sticky;top:0;z-index:40;min-width:0;padding:12px 0 8px;margin-bottom:-8px;background:var(--card-background-color)}"
  + ".studio-switch{display:flex;gap:4px;padding:4px;border-radius:999px;background:var(--secondary-background-color,rgba(127,127,127,.14))}"
  + ".studio-switch button{flex:1;min-height:40px;border:0;border-radius:999px;background:transparent;color:var(--primary-text-color);font:inherit;font-weight:600;cursor:pointer}"
  + ".studio-switch button:focus-visible{outline:2px solid var(--cc-ac,var(--primary-color));outline-offset:2px}"
  + ".studio[data-view=edit] .studio-preview{display:none}.studio[data-view=preview] .studio-edit{display:none}"
  + ".studio-edit{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;min-width:0;align-content:start}.studio-edit .app-settings-editor{margin:0;min-width:0}"
  + ".studio-profile>summary{display:flex;align-items:center;gap:10px;min-height:48px;padding:6px 14px;cursor:pointer;list-style:none;box-sizing:border-box;border-radius:inherit}.studio-profile>summary::-webkit-details-marker{display:none}"
  + ".studio-profile>summary:focus-visible{outline:2px solid var(--cc-ac,var(--primary-color));outline-offset:-2px}.studio-profile .sp-t{font-size:13px;color:var(--secondary-text-color);flex:none}.studio-profile .sp-n{flex:1;min-width:0;font-size:14px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"
  + ".studio-profile .sp-chev{flex:none;--mdc-icon-size:20px;color:var(--secondary-text-color);transition:transform .2s ease}.studio-profile[open] .sp-chev{transform:rotate(180deg)}.studio-profile[open]>summary{border-bottom:1px solid var(--divider-color,rgba(127,127,127,.25));border-bottom-left-radius:0;border-bottom-right-radius:0}"
  + ".studio-profile>.studio-row,.studio-profile>.studio-actions{margin:12px 14px 0}.studio-profile[open]{padding-bottom:14px}"
  + ".studio-clicks{display:inline-flex;align-items:center;gap:10px;font-size:13px;color:var(--secondary-text-color);cursor:pointer}@media (prefers-reduced-motion:reduce){.studio-profile .sp-chev{transition:none}}"
  + ".studio-profile{margin:0;padding:0}.studio-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:12px}"
  + ".studio-row label{display:grid;gap:6px;font-size:13px;color:var(--secondary-text-color);min-width:0}.studio-row label small{opacity:.8}"
  + ".studio-row select,.studio-row input{min-height:42px;width:100%;box-sizing:border-box}.studio-row .ps-unit{display:flex;align-items:center;gap:6px}.studio-row .ps-unit em{font-style:normal}"
  + ".studio-actions{display:flex;flex-wrap:wrap;gap:8px}.studio-actions button{display:inline-flex;align-items:center;gap:6px;min-height:40px}.studio-actions ha-icon{--mdc-icon-size:18px}"
  + ".studio-preview{min-width:0;display:grid;gap:10px;align-content:start;margin:0}.studio-ph{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}"
  + ".studio-ph h3{display:flex;gap:8px;align-items:center;margin:0;font-size:15px}.studio-state{display:flex;gap:8px;align-items:center;font-size:13px;color:var(--secondary-text-color)}.studio-state select{min-height:38px;max-width:100%}"
  + ".studio-window{position:relative;overflow:hidden;min-height:120px}.studio-preview .note{margin:0}"
  + ".studio select,.studio input{font-size:14px}"
  + "@container (min-width:860px){.studio{grid-template-columns:minmax(0,1fr) minmax(340px,440px);align-items:start;padding-top:12px}.studio-bar{display:none}"
  + ".studio[data-view] .studio-edit,.studio[data-view] .studio-preview{display:grid}.studio-edit{grid-column:1;grid-row:1}.studio-preview{grid-column:2;grid-row:1;position:sticky;top:12px;align-self:start}}";

class ControlCenter extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.data = {}; this.errors = {}; this.notices = {}; this.saving = {};
    this.view = "overview"; this.energyMode = null; this.period = "month";
    /* The shared custom range (frontend/date-range.js): the applied window, its saved choice per workspace (insights for the
       Overview, history for the Energy sheet) and the open calendar editor. */
    this.custom = null; this.drOpen = false; this.drEditor = null; this.drSource = "insights"; this.drLoad = null;
    this.prefLoaded = false; this.histPrefLoaded = false; this.keepRangeOnce = false;
    /* the last custom dates each workspace applied (Custom opens them again after a preset) and a counter that drops a
       saved choice which arrives after the user already chose something else */
    this.lastCustom = { insights: null, history: null }; this.choiceSeq = 0;
    this.built = false; this.sheetOpen = false; this.sheetHandle = null; this.generation = 0; this.destroyed = false;
    /* Personal widget order: the saved layout for this user and vehicle, and (while customizing) the editable draft. */
    this.layout = this.normalizeLayout(null); this.layoutLoaded = false; this.edit = null; this.drag = null;
    /* The ordering engine (SortableJS, lazily loaded) exists only while customizing; nothing of it runs outside. */
    this.sortable = null; this.sortableLoad = null; this.sortFrame = 0; this.sortHandle = null;
  }
  set panel(value) { this.page = value; if (this.isConnected) this.build(); }
  get panel() { return this.page; }
  get hass() { return this.page?._hass; }
  get UI() { return window.__DEEPAL_COMPANION_UI; }
  /* The car's units (km, or miles when its odometer counts miles). Every text goes through them, so a car that counts miles
     never reads a kilometre; figures the backend gives in km are multiplied by U.k where they are shown. */
  get U() {
    const hass = this.hass, config = this.page?.config;
    if (!this.units || this.units.hass !== hass || this.units.config !== config || this.units.lib !== this.UI) this.units = { hass, config, lib: this.UI, value: this.UI?.carUnits?.(hass, config) || { miles: false, d: "km", k: 1, per: "100 km" } };
    return this.units.value;
  }
  t(key, ...args) { const U = this.U; return !this.page ? key : U.miles ? U.t(key, ...args) : this.page.t(key, ...args); }
  admin() { return !!this.hass?.user?.is_admin; }
  /* The charge plan is a vehicle operation: the backend (plan_debug_get access) says whether this user may change it, the same
     rule as the vehicle card. An older backend gives no answer; then only an administrator is offered the editor. */
  planCan() { const access = this.data.plan?.access; return access && typeof access.can_control === "boolean" ? access.can_control : this.admin(); }
  dark() { return this.hass?.themes?.darkMode !== false; }
  owner() { return { ...(this.page?.selected || {}) }; }
  connectedCallback() {
    this.build();
    this.watchConnection(); clearInterval(this.connPoll); this.connPoll = setInterval(() => this.watchConnection(), 5000);
    if (!this.resizer && !this.embedded && typeof ResizeObserver === "function") {
      this.resizer = new ResizeObserver(() => { const narrow = this.narrow(), band = this.layoutBand(), changed = this.lastBand !== undefined && band !== this.lastBand;
        /* Record the width before any branch returns: an editing change used to leave the old width behind, so every later
           notification looked like a new width and repainted the Overview again (a resize-notification loop). */
        this.lastBand = band;
        /* While customizing, a width change switches the active layout (mobile or desktop) unless a drag is running: the
           active category is frozen during a drag, and the gesture finishes before the other layout is shown. */
        if (this.edit?.active) { if (changed && !this.drag) { this.edit.category = narrow ? "mobile" : "desktop"; this.scheduleResizePaint(true); } else this.syncEditTop(); return; }
        if (changed && this.view === "overview") this.scheduleResizePaint(false); else this.queueFit(); });
      this.resizer.observe(this);
    }
  }
  disconnectedCallback() { this.destroy(); }

  /* ---------- shell ---------- */
  accent() {
    const cfg = this.page?.config || {}, key = String(cfg.accent_color || "green");
    const pair = ACCENTS[key] || ACCENTS.green;
    return pair[this.dark() ? 0 : 1].join(",");
  }
  productColours() {
    const at = this.dark() ? 0 : 1;
    this.dataset.scheme = at ? "light" : "dark";
    for (const [name, pair] of Object.entries(PRODUCT)) this.style.setProperty("--pc-" + name, pair[at].join(","));
  }
  /* the accent and the text colour on it (embedded pages write on accent fills with --ds-ac-ink) */
  paintAccent() {
    this.style.setProperty("--ds-ac", this.accent());
    const ink = this.UI?.accent?.(String(this.page?.config?.accent_color || "green"), this.dark()).ink; if (ink) this.style.setProperty("--ds-ac-ink", ink);
    this.UI?.switchTones?.(this, String(this.page?.config?.accent_color || "green"), this.dark());
  }
  /* Popup margins: the selected card profile's popup_padding (none | half | normal, the same values as the card). */
  popupPadding() { const value = this.page?.config?.popup_padding; return value === "none" || value === "half" || value === "normal" ? value : "none"; }
  applyPopupPadding() { const sheet = this.shadowRoot?.querySelector(".cc-sheet"); if (sheet) sheet.dataset.ppad = this.popupPadding(); }
  ink(css) { return this.dark() ? css : lightInk(css); }
  paintStyle() {
    const style = this.shadowRoot.querySelector("style[data-cc-style]"), dark = this.dark();
    if (style && this.styleInk !== dark) { this.styleInk = dark; style.textContent = (this.UI?.sharedCss || "") + (this.UI?.controlsCss || "") + (this.UI?.kit?.css || "") + this.ink(STYLE + CLIMATE_CSS + INTELLIGENT_CSS) + (this.UI?.popupCss || ""); }
  }
  build() {
    if (this.built || this.destroyed || !this.page) return;
    this.built = true;
    this.UI?.slide?.(this.shadowRoot);
    if (this.embedded) return this.buildEmbedded();
    /* The panel's status line sits under the sheets, so while the Control Center is shown every status message (saving,
       saved, failed) is shown as a toast above them instead of the panel's own line (which keeps its state but is not shown,
       so one message never appears twice); destroy() restores it. */
    if (!this.statusOrig && typeof this.page.status === "function") {
      const page = this.page, orig = page.status; this.statusOrig = orig;
      page.status = (message, kind = "info", action = null) => { const out = orig.call(page, message, kind); const line = page.shadowRoot?.querySelector(".status"); if (line) line.hidden = true; this.toastShow(message, kind, action); return out; };
    }
    this.paintAccent();
    this.productColours();
    this.shadowRoot.innerHTML = '<style data-cc-style></style><div class="cc"><header class="cc-head">' + this.headMarkup()
      + '</header><div class="cc-editbar" role="toolbar" hidden></div><main class="cc-body" tabindex="-1"></main></div><div class="cc-veil" hidden></div>'
      + '<nav class="dock" aria-label="' + escape(this.t("Control Center")) + '">' + this.dockMarkup() + '</nav>';

    this.styleInk = null; this.paintStyle();
    this.unwatchLanguage = this.UI?.onLanguage?.(() => this.relabel());
    bindHold(this.shadowRoot);
    this.shadowRoot.addEventListener("click", event => this.onClick(event));
    this.shadowRoot.addEventListener("change", event => this.onChange(event));
    this.shadowRoot.addEventListener("input", event => { if (event.target.dataset?.ed) this.onEditorInput(event.target, false); else if (event.target.matches?.("[data-st-search]")) this.onSettingsSearch(event.target); });
    this.shadowRoot.addEventListener("keydown", event => this.onKey(event));
    this.shadowRoot.addEventListener("pointerdown", event => this.trackBackdrop(event), true);
    this.shadowRoot.addEventListener("focusin", event => { const mark = event.target.closest?.(".c-bar[data-tip]"); if (mark) this.showTip(mark); });
    const keep = this.page.ccState; this.page.ccState = null;
    if (keep?.view === "settings") this.view = "settings";
    this.paint();
    this.load();
    this.loadLayout();
    if (keep?.resume) this.open(keep.resume);
    const route = this.page.takeRoute?.(); if (route) this.openRoute(route);
  }
  /* Embedded: the vehicle card opens one window of this application over itself (mountChargeTarget below): only the sheet
     layer is built (no header, dock or Overview, nothing is loaded), and the window is the very same code and markup as in the
     Control Center. Closing it, by Cancel, the X, Escape or a save, removes the whole element again. */
  buildEmbedded() {
    this.paintAccent(); this.productColours();
    this.shadowRoot.innerHTML = '<style data-cc-style></style><div class="cc-veil" hidden></div>';
    this.styleInk = null; this.paintStyle();
    bindHold(this.shadowRoot);
    this.shadowRoot.addEventListener("click", event => this.onClick(event));
    this.shadowRoot.addEventListener("change", event => this.onChange(event));
    this.shadowRoot.addEventListener("input", event => { if (event.target.dataset?.ed) this.onEditorInput(event.target, false); });
    this.shadowRoot.addEventListener("keydown", event => this.onKey(event));
    this.shadowRoot.addEventListener("pointerdown", event => this.trackBackdrop(event), true);
    return this.open(this.embedded);
  }
  /* The embedded window is over: tell the card and remove the element. */
  embeddedDone() {
    if (this.embeddedClosed) return; this.embeddedClosed = true;
    const done = this.page?.onClose; this.destroy(); this.remove();
    try { done?.(); } catch (_) { /* the card must never be blocked by its own callback */ }
  }
  dockMarkup() {
    return '<button type="button" data-act="view:overview" data-view="overview"><ha-icon icon="mdi:view-grid-outline" aria-hidden="true"></ha-icon>' + escape(this.t("Overview")) + '</button>'
      + '<button type="button" data-act="view:settings" data-view="settings"><ha-icon icon="mdi:cog-outline" aria-hidden="true"></ha-icon>' + escape(this.t("Settings")) + '</button>'
      + '<button type="button" data-act="open:diagnostics" data-nav-health><ha-icon icon="mdi:heart-pulse" aria-hidden="true"></ha-icon>' + escape(this.t("Health")) + '</button>';
  }
  /* BF-019: the header, the dock and an open sheet are written once with translated text, which the dictionary watcher
     cannot translate again: they are rebuilt when the language changes. A sheet with unsaved work is left as it is. */
  relabel() {
    if (this.destroyed || !this.built) return;
    const head = this.shadowRoot.querySelector(".cc-head"), dock = this.shadowRoot.querySelector(".dock");
    if (!head || !dock) return;
    head.innerHTML = this.headMarkup(); dock.innerHTML = this.dockMarkup(); dock.setAttribute("aria-label", this.t("Control Center"));
    this.page.shadowRoot?.querySelector("[data-action=menu]")?.setAttribute("aria-label", this.t("Menu"));
    this.paint();
    this.paintEditBar();
    const state = this.mountControlCenter();
    if (this.sheetOpen && !state.dirty && !state.busy && this.sheetSpec(this.sheetKind)) { const kind = this.sheetKind; this.closeSheet(true); this.openSheet(kind); }
  }
  /* A route (an old page address, a notification link or an in-app link) opens its workspace here. Nothing else renders. */
  openRoute(route) {
    if (this.destroyed || !route) return;
    if (route.view === "settings") { this.go("settings"); return; }
    /* the plain address (Back from a workspace, or an unknown link) closes a workspace that holds no unsaved work and shows the Overview */
    if (!route.kind) { if (this.sheetOpen && !this.unsaved() && !this.editor?.busy && !this.sheetHandle?.busy) this.closeSheet(false, false, true); if (!this.sheetOpen) this.go("overview"); return; }
    const settingsKind = ["card", "location-setup", "alerts-rules", "alerts-delivery", "tariffs", "charger-setup", "alerts", "quiet", "comfort", "protection", "data", "schedules", "app"].includes(route.kind);
    if (settingsKind) this.go("settings");
    Promise.resolve(this.open(route.kind)).catch(error => this.page.status?.(error?.message || String(error), "error"));
  }
  headMarkup() {
    /* The panel's own header already carries the product, so this row is the page heading plus the operational controls:
       a clear title, the selected car as context, and only the actions a user needs on every screen. */
    const car = this.page?.vehicles?.find(v => v.id === this.page.selected?.vehicle_id);
    const cars = this.page?.vehicles || [];
    const vehicleField = cars.length > 1
      ? '<select class="cc-select" data-select="vehicle" aria-label="' + escape(this.t("Vehicle")) + '">' + cars.map(v => '<option value="' + escape(v.id) + '"' + (v.id === car?.id ? " selected" : "") + '>' + escape(v.name) + '</option>').join("") + '</select>'
      : '';
    return '<div class="cc-page"><div><h2 data-page-title>' + escape(this.t(this.view === "settings" ? "Settings" : "Overview")) + '</h2><p data-page-sub>' + escape(this.view === "settings" ? this.t("One configuration, shared across every entry point.") : this.t("Manage your schedules, energy and alerts.")) + '</p></div>'
      + '<div class="cc-actions">' + vehicleField
      + '<button type="button" class="ghost icon-only cc-customize" data-act="customize"' + (this.view === "overview" ? '' : ' hidden') + ' aria-label="' + escape(this.t("Customize dashboard")) + '" title="' + escape(this.t("Customize dashboard")) + '">' + this.icon("mdi:view-dashboard-edit-outline") + '</button>'
      + '<button type="button" class="chip-attn" data-attn data-act="open:attention" hidden><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span></span></button>'
      + '<button type="button" class="chip-health" data-health data-act="open:diagnostics" aria-label="' + escape(this.t("Health")) + '" data-tone="off"><ha-icon icon="mdi:heart-pulse" aria-hidden="true"></ha-icon><span>' + escape(this.t("Health")) + '</span></button>'
      + '<div class="cc-tabs" role="tablist"><button type="button" role="tab" data-act="view:overview" data-view="overview">' + escape(this.t("Overview")) + '</button><button type="button" role="tab" data-act="view:settings" data-view="settings">' + escape(this.t("Settings")) + '</button><button type="button" role="tab" data-act="open:diagnostics" data-nav-health>' + escape(this.t("Health")) + '</button></div>'
      + '</div></div>';
  }
  paintHead() {
    const title = this.shadowRoot.querySelector("[data-page-title]");
    if (title) title.textContent = this.t(this.view === "settings" ? "Settings" : "Overview");
    const sub = this.shadowRoot.querySelector("[data-page-sub]");
    if (sub) {
      const car = this.page?.vehicles?.find(v => v.id === this.page.selected?.vehicle_id);
      sub.textContent = this.view === "settings" ? this.t("One configuration, shared across every entry point.") : this.t("Manage your schedules, energy and alerts.");
    }
    const customize = this.shadowRoot.querySelector(".cc-customize"); if (customize) customize.hidden = this.view !== "overview";
    const attn = this.shadowRoot.querySelector("[data-attn]");
    if (attn) {
      const issues = this.attentionIssues();
      attn.hidden = !issues.length;
      attn.dataset.tone = issues.some(item => item.tone === "bad") ? "bad" : "warn";
      attn.querySelector("span").textContent = this.t(issues.length === 1 ? "{0} issue" : "{0} issues", this.n(issues.length, 0));
      attn.setAttribute("aria-label", this.t("Needs attention") + ": " + attn.querySelector("span").textContent);
      if (this.sheetOpen && this.sheetKind === "attention") this.paintAttention();
    }
    const button = this.shadowRoot.querySelector("[data-health]");
    if (!button) return;
    const health = this.data.health;
    if (!health) { button.dataset.tone = "off"; button.querySelector("span").textContent = this.t("Health"); button.title = ""; return; }
    const counts = health.counts || {}; const total = (health.checks || []).length || (counts.ok || 0) + (counts.warning || 0) + (counts.error || 0) + (counts.info || 0);
    const bad = Number(counts.error || 0), warn = Number(counts.warning || 0);
    button.dataset.tone = bad ? "bad" : warn ? "warn" : total ? "ok" : "off";
    button.querySelector("ha-icon").setAttribute("icon", bad ? "mdi:alert-circle-outline" : warn ? "mdi:alert-outline" : "mdi:check-circle-outline");
    const text = bad ? this.t(bad === 1 ? "{0} problem" : "{0} problems", bad) : warn ? this.t(warn === 1 ? "{0} warning" : "{0} warnings", warn) : total ? this.t("Healthy") : this.t("Not checked");
    /* label and count are separate, so a phone can show the count alone */
    const count = total && !bad && !warn ? this.n(health.counts?.ok || 0, 0) + "/" + this.n(total, 0) : "";
    button.querySelector("span").outerHTML = '<span><span class="hc-l">' + escape(text) + (count ? " · " : "") + '</span>' + escape(count) + '</span>';
    if (!count) button.querySelector(".hc-l").classList.remove("hc-l");
    button.title = this.t("Open diagnostics");
    button.setAttribute("aria-label", this.t("Health") + ": " + button.textContent);
  }
  /* allowDuringEdit: entering, leaving or reordering the editor. Ordinary repaints (new data, a language change) never
     rebuild the Overview while the user is customizing, so an active drag, the draft order and the handles survive. */
  paint(allowDuringEdit = false) {
    if (this.destroyed) return;
    if (this.edit?.active && !allowDuringEdit) return;
    this.paintAccent(); /* the Companion accent follows the selected theme colour, never a fixed green */
    this.productColours();
    this.paintStyle();
    this.paintHead();
    for (const button of this.shadowRoot.querySelectorAll("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === this.view));
    const body = this.shadowRoot.querySelector(".cc-body");
    if (!body) return;
    this.releaseSortable(); /* a repaint during customization rebuilds the widgets: the engine is created again below */
    const focused = this.shadowRoot.activeElement?.dataset?.focusKey || null;
    /* A repaint (new data, a state change) never moves the page: keep the scroll position across the swap. */
    const box = this.scroller(), keep = box.scrollTop;
    /* The widget the reader is looking at: its distance from the top of the screen is the anchor a full rebuild must
       keep, even when a height above it changed. */
    const anchor = this.visibleAnchor();
    /* Same widgets in the same place: rebuild each one in its own slot instead of the whole body. The scroll container
       never becomes empty, so iOS cannot clamp or re-anchor it, every other widget (and its chart) stays untouched, and
       only a widget whose markup really changed is replaced. A different set or order (a section, a language change)
       keeps the full build below. */
    const inPlace = this.view === "overview" && !this.edit?.active && this.paintWidgetSlots();
    let target = keep;
    if (!inPlace) {
      body.innerHTML = this.view === "settings" ? this.settingsMarkup() : this.overviewMarkup();
      /* an unavoidable rebuild keeps the visible widget under the eye, not only the raw offset */
      if (anchor) { const again = body.querySelector('[data-widget="' + anchor.id + '"]'); if (again) { const shift = again.getBoundingClientRect().top - anchor.top; if (Math.abs(shift) > 1) target = keep + shift; } }
    }
    if (target && box.scrollTop !== target) box.scrollTop = target;
    if (this.drOpen && this.drSource === "insights" && this.view === "overview") this.mountRangeEditor();
    if (this.view === "overview") this.queueFit();
    this.paintEditBar();
    if (this.edit?.active) this.mountSortable();
    if (focused) { const again = this.shadowRoot.querySelector('[data-focus-key="' + focused + '"]'); again?.focus?.({ preventScroll: true }); if (again?.setSelectionRange && again.value) try { again.setSelectionRange(again.value.length, again.value.length); } catch (_) { /* not a text field */ } }
  }

  /* One widget, in place. The switches of the Overview used to rebuild the whole grid for every write: the scroll
     container lost and rebuilt its entire content (twice: once for the optimistic state, once for the backend answer),
     which moves the page on a phone. Only the widget that changed is replaced here, so the scroller, its offset and
     every other widget stay untouched. Returns false when the layout has no such widget (the caller paints fully). */
  paintWidgets(ids, focusKey) {
    if (this.destroyed || this.view !== "overview" || this.edit?.active) return false;
    const body = this.shadowRoot.querySelector(".cc-body");
    if (!body) return false;
    const nodes = ids.map(id => [id, body.querySelector('[data-widget="' + id + '"]')]);
    if (nodes.some(([, node]) => !node)) return false;
    const key = focusKey || this.shadowRoot.activeElement?.dataset?.focusKey || null;
    const keep = this.scroller().scrollTop;
    for (const [id, node] of nodes) {
      const span = node.style.getPropertyValue("--dspan") || "";
      const wrap = document.createElement("div");
      wrap.innerHTML = this.markWidget(this.widgetHtml(id), id, span);
      const fresh = wrap.firstElementChild;
      if (!fresh) return false;
      /* the same markup needs no replacement: a repaint of unchanged data keeps the node, its chart and its state */
      if (fresh.outerHTML !== node.outerHTML) node.replaceWith(fresh);
    }
    /* the same control keeps the focus; a disabled switch takes it back on the next paint */
    if (key) { const again = body.querySelector('[data-focus-key="' + key + '"]'); if (again && !again.disabled) again.focus({ preventScroll: true }); }
    const box = this.scroller();
    if (box.scrollTop !== keep) box.scrollTop = keep;
    this.paintEditBar();
    return true;
  }
  /* The first widget of the scroller that is in view: its id and its top edge on the screen. The anchor of a full
     rebuild, so the same content stays under the eye even when something above it changed height. */
  visibleAnchor() {
    const body = this.shadowRoot.querySelector(".cc-body");
    const box = this.scroller();
    if (!body || !box) return null;
    const top = box.getBoundingClientRect?.().top ?? 0;
    for (const node of body.querySelectorAll("[data-widget]")) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > top + 1) return { id: node.dataset.widget, top: rect.top };
    }
    return null;
  }
  /* Every widget of the Overview rebuilt in its own slot, in the saved order. False when the grid holds a different
     set or order (the caller then builds the whole body). Used by the ordinary repaint, so a data refresh replaces no
     container and no other widget. */
  paintWidgetSlots() {
    const grid = this.shadowRoot.querySelector(".cc-body .cc-grid");
    if (!grid) return false;
    const order = this.widgetOrder().filter(id => this.widgetShown(id));
    const present = [...grid.querySelectorAll(":scope > [data-widget]")].map(node => node.dataset.widget);
    if (present.length !== order.length || present.some((id, index) => id !== order[index])) return false;
    return this.paintWidgets(order);
  }
  /* The Preconditioning widget and the Upcoming widget (it repeats the next run) after a switch write. */
  paintPrecondition(focusKey) {
    if (this.paintWidgets(["precondition", "agenda"], focusKey)) return;
    this.paint();
  }

  /* §31: the three operational widgets share one row, so the Energy card no longer spans the other two and has no
     leftover height for the chart to fill. The chart keeps its natural aspect (≈175 px at a third of the width) and the
     row height comes from real content. This also removes the old stretch feedback, where a taller row handed the chart
     more height, which made the row taller again. */
  /* A repaint from a ResizeObserver must not run inside the observer callback: the new content can change the observed size
     again and produce a second notification in the same frame. One animation frame coalesces several notifications. */
  scheduleResizePaint(allowDuringEdit) {
    if (this.resizeFrame) cancelAnimationFrame(this.resizeFrame);
    this.resizeFrame = requestAnimationFrame(() => { this.resizeFrame = 0; if (!this.destroyed && this.isConnected) this.paint(allowDuringEdit); });
  }
  queueFit() { if (!this.chartFitH) return; this.chartFitH = 0; const card = this.shadowRoot.querySelector(".w-energy"); if (card) this.repaintChart(card); }
  fitChart() { this.queueFit(); }
  repaintChart(card) {
    const plot = card.querySelector(".en-plot"); if (plot) plot.innerHTML = this.energyChartHtml(this.energyView(), this.periodRange(), true);
  }

  /* The one scroll region is the panel's own host (companion-panel.css :host overflow:auto); a page that is not scrolled
     there falls back to the document. Each destination keeps its own position. */
  scroller() {
    let node = this;
    while (node) {
      const parent = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentElement || (node.getRootNode?.() instanceof ShadowRoot ? node.getRootNode().host : null);
      if (!parent) break;
      if (parent.nodeType === 1) { const style = getComputedStyle(parent); if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1) return parent; }
      node = parent;
    }
    return document.scrollingElement || document.documentElement;
  }
  go(view) {
    if (view !== "overview" && view !== "settings") return;
    /* Leaving the Overview never saves by itself: an unfinished draft is discarded and its listeners are removed. */
    if (this.edit?.active) { this.releaseSortable(); this.edit = null; }
    const scroller = this.scroller();
    this.scrollPos = this.scrollPos || {};
    this.scrollPos[this.view] = scroller.scrollTop;
    if (view === this.view) { if (view === "settings") scroller.scrollTop = 0; return; }
    this.view = view; this.paint();
    /* Settings always opens at its top; the Overview returns to where the user left it. */
    const target = view === "settings" ? 0 : (this.scrollPos.overview || 0);
    const apply = () => { const box = this.scroller(); box.scrollTop = target; };
    apply(); requestAnimationFrame(apply);
  }

  /* ---------- data ---------- */
  n(value, digits = 1) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "–";
    try { return new Intl.NumberFormat(this.UI?.numberLocale?.(this.hass) || undefined, { maximumFractionDigits: digits }).format(Number(value)); }
    catch (_) { return String(value); }
  }
  /* A real money amount, or unknown. null/undefined are unknown, never zero. */
  isAmount(value) { return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)); }
  money(value, currency, digits = 2) {
    if (value === null || value === undefined) return "";
    const out = this.UI?.money?.(this.hass, value, currency, digits);
    if (out) return out;
    try { return new Intl.NumberFormat(this.UI?.numberLocale?.(this.hass) || undefined, { style: "currency", currency: currency || undefined, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value); }
    catch (_) { return this.n(value, digits) + (currency ? " " + currency : ""); }
  }
  currency() { return this.hass?.config?.currency || ""; }
  /* A cost the backend worked out from estimated energy carries the same mark as on the Classic pages. */
  approx(estimated, text) { return estimated ? "≈ " + text : text; }
  /* One formatter path, the one the panel's own Sessions and Costs pages use (sessionFormat -> HA date/time formatters).
     A value only falls back to Intl when that formatter is unavailable or gives nothing, so a date is never blank and
     never an orphan separator. */
  fmt() { try { return this.page?.sessionFormat?.(); } catch (_) { return null; } }
  /* Last-resort formatter only when the shared formatter is unavailable: it still follows the Home Assistant date/time/
     language choices and resolves the server/local display zone instead of passing a choice as a zone name. */
  intl(kind, ms) {
    const l = this.hass?.locale || {}, lang = l.language || this.hass?.language || "en";
    const zone = this.UI?.displayZone ? this.UI.displayZone(this.hass) : (this.hass?.config?.time_zone || undefined); /* never the raw "server"/"local" choice */
    const z = zone ? { timeZone: zone } : {};
    try {
      if (kind === "date") {
        const df = l.date_format || "language", loc = df === "system" ? undefined : lang;
        const f = new Intl.DateTimeFormat(loc, { day: "2-digit", month: "2-digit", year: "numeric", ...z });
        if (df === "DMY" || df === "MDY" || df === "YMD") {
          const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
          return df === "DMY" ? `${p.day}/${p.month}/${p.year}` : df === "MDY" ? `${p.month}/${p.day}/${p.year}` : `${p.year}/${p.month}/${p.day}`;
        }
        return f.format(new Date(ms));
      }
      const tf = l.time_format || "language", loc = tf === "system" ? undefined : lang;
      const o = { hour: tf === "12" ? "numeric" : "2-digit", minute: "2-digit" };
      if (tf === "12") o.hourCycle = "h12"; else if (tf === "24") o.hourCycle = "h23";
      return new Intl.DateTimeFormat(loc, { ...o, ...z }).format(new Date(ms));
    } catch (_) { return ""; }
  }
  /* The time of day in the Home Assistant display settings (the user's 12/24-hour choice), never a fixed pattern. */
  clock(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value <= 0) return "";
    try { const format = this.fmt(); const out = format?.time?.format ? format.time.format(new Date(value)) : ""; if (out) return out; } catch (_) { /* the formatter is not ready */ }
    return this.intl("time", value);
  }
  dateTime(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value <= 0) return "";
    let out = "";
    try { const format = this.fmt(); if (typeof format?.date?.format === "function") out = format.date.format(new Date(value)); } catch (_) { out = ""; }
    if (!out || out === "—") { try { out = this.UI?.format?.(this.hass)?.date?.(value) || ""; } catch (_) { out = ""; } }
    if (!out || out === "—") out = this.intl("date", value);
    return out && out !== "Invalid Date" ? out : "";
  }
  timeText(ms) {
    const value = Number(ms);
    if (!Number.isFinite(value) || value <= 0) return "";
    let out = "";
    try { const format = this.fmt(); if (typeof format?.time?.format === "function") out = format.time.format(new Date(value)); } catch (_) { out = ""; }
    if (!out || out === "—") { try { out = this.UI?.format?.(this.hass)?.hm?.(value) || ""; } catch (_) { out = ""; } }
    if (!out || out === "—") out = this.intl("time", value);
    return out && out !== "Invalid Date" ? out : "";
  }
  /* The day of a past moment for a narrow column: nothing today, "Yesterday", else the short date of the Home Assistant format. */
  pastDay(ms) {
    const value = Number(ms); if (!Number.isFinite(value) || value <= 0) return "";
    const today = this.dayKey(Date.now()), day = this.dayKey(value);
    if (day === today) return "";
    if (day === this.dayKey(today - DAY / 2)) return this.t("Yesterday");
    const short = this.UI?.format?.(this.hass)?.dm?.(value);
    return short && short !== "—" ? short : this.dateTime(value);
  }
  /* Date and time without a dangling separator when one of them is unavailable. */
  when(ms, extra) {
    return [this.dateTime(ms), this.timeText(ms), extra].filter(Boolean).join(" · ");
  }
  dateOnly(iso) { const out = this.UI?.dateOnly?.(iso, this.hass) || this.fmt()?.dateOnly?.(iso); return out || "–"; }
  /* A stored HH:MM plan/quiet time in the Home Assistant time format (12/24 h, language). Inputs keep HH:MM. */
  clockValue(value) {
    const raw = String(value ?? ""); if (!/^\d{1,2}:\d{2}/.test(raw)) return value || "";
    try { const F = this.UI?.format?.(this.hass); return F?.clock?.(raw) || raw; } catch (_) { return raw; }
  }
  /* The analysed period: this month or the last 30 days on the Overview; in the Energy sheet also a calendar week or a
     month, stepped back and forward with periodOffset (0 = the current one, never the future). */
  /* ---------- the shared custom date range ---------- */
  DR() { return window.__DEEPAL_COMPANION_DATE_RANGE; }
  drReady() {
    if (window.__DEEPAL_COMPANION_DATE_RANGE) return Promise.resolve();
    this.drLoad = this.drLoad || import("./date-range.js?v=2.3.0&rev=20261231-36").catch(() => null);
    return this.drLoad;
  }
  vehicleKey() { return this.page?.selected?.vehicle_id || "default"; }
  /* the applied custom window: while the calendar is open the view keeps what it shows until Apply */
  customRange() { return this.custom && !this.drOpen ? this.custom : null; }
  rangeText(from, to) {
    const DR = this.DR(), lang = this.hass?.locale?.language || "en", F = this.UI?.format?.(this.hass) || null;
    const cross = String(from).slice(0, 4) !== String(to).slice(0, 4);
    if (DR) { const out = DR.label(from, to, lang, this.fmt()?.timeZone, cross, F); if (out) return out; }
    const a = F?.dateLabel?.(from, { month: "short", year: cross }), b = F?.dateLabel?.(to, { month: "short", year: cross });
    return a && b ? (from === to ? a : a + " – " + b) : "–";
  }
  ensureDrStyle() {
    const DR = this.DR();
    if (!DR || this.shadowRoot.querySelector("style[data-dr]")) return;
    const style = document.createElement("style"); style.dataset.dr = "1"; style.textContent = DR.CSS; this.shadowRoot.append(style);
  }
  /* the calendar editor and the applied row, shared with the Energy popup, the Costs popup and Battery & Petrol History */
  async mountRangeEditor() {
    const host = this.drSource === "history" ? this.shadowRoot.querySelector(".cc-sheet .en-bar [data-dr-host]") : this.shadowRoot.querySelector("[data-dr-host]");
    if (!host) { this.drOpen = false; return; }
    await this.drReady();
    const DR = this.DR();
    if (!DR || this.destroyed) { this.drOpen = false; return; }
    this.ensureDrStyle();
    this.drEditor?.destroy();
    this.drEditor = DR.editor(host, {
      t: (key, ...args) => this.t(key, ...args), lang: this.hass?.locale?.language || "en", tz: this.fmt()?.timeZone, fmt: this.UI?.format?.(this.hass),
      from: (this.custom || this.lastCustom[this.drSource])?.from || "", to: (this.custom || this.lastCustom[this.drSource])?.to || "",
      quick: [{ label: this.t("Last 30 days"), on: !this.custom && this.period === "d30", pick: () => {
        this.choiceSeq++; this.period = "d30"; this.periodOffset = 0; this.custom = null; this.drOpen = false; this.drEditor = null;
        this.saveRangePreference(this.drSource, this.rangeChoice(this.drSource, { mode: "d30" }));
        this.applyRange().catch(error => this.page.status?.(error?.message || String(error), "error"));
      } }],
      onCancel: () => { this.drOpen = false; this.drEditor = null; if (this.energy) this.energy.choose = false; this.drSource === "history" ? this.paintEnergy() : this.paint(); },
      onApply: async (from, to) => {
        try {
          const w = await DR.resolve(this.hass, from, to);
          this.choiceSeq++;
          this.custom = { from: w.from, to: w.to, start: w.start * 1000, end: w.end * 1000, days: w.days, label: this.rangeText(w.from, w.to) };
          this.lastCustom[this.drSource] = { from: this.custom.from, to: this.custom.to };
          this.drOpen = false; this.drEditor = null; this.periodOffset = 0;
          this.saveRangePreference(this.drSource, { mode: "custom", from: this.custom.from, to: this.custom.to });
          await this.applyRange();
          return true;
        } catch (error) { return { error: this.UI?.tError?.(error?.message) || error?.message || String(error) }; }
      },
    });
    this.drEditor?.focus?.();
  }
  openRangeEditor(workspace) {
    this.drSource = workspace === "history" ? "history" : "insights";
    this.drOpen = true;
    this.ensureDrStyle();
    if (this.drSource === "history") this.paintEnergy(); else this.paint();
  }
  closeRangeEditor() { this.drOpen = false; this.drEditor = null; }
  /* "2 not priced": the tab that has them, with the first one in view and ready to open. */
  showUnpriced(tab) {
    const state = this.energy; if (!state) return;
    if (state.tab !== tab) { state.tab = tab; state.day = null; this.paintEnergy(); this.sheetHead(null); }
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"), row = tab === "fuel" ? this.fuelMount?.inner.querySelector("[data-refuel][data-unpriced]") : body?.querySelector('.en-row[data-state=unpriced]') || body?.querySelector(".en-sess");
    if (!row) return;
    row.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
    row.focus?.({ preventScroll: true });
  }
  /* Every historical read of the workspace is made again for the new window: the totals, the charts and the sessions. */
  async applyRange() {
    const state = this.energy;
    if (state) { state.choose = false; state.rows = []; state.all = null; state.next = null; state.more = false; state.loading = true; state.day = null; this.paintEnergy(); }
    if (!state) this.paint();
    await this.load({ silent: true, period: !!state });
    if (this.energy) await this.loadSessions();
  }
  async saveRangePreference(workspace, choice) {
    const DR = this.DR(); if (!DR || !this.hass) return false;
    return DR.save(this.hass, this.vehicleKey(), workspace === "history" ? "history" : "insights", choice);
  }
  /* A preset choice keeps the workspace's last custom dates beside it, so Custom opens them again. */
  rangeChoice(workspace, choice) {
    const DR = this.DR(); if (!DR) return choice;
    return DR.withLast(choice, this.lastCustom?.[workspace === "history" ? "history" : "insights"] || null);
  }
  /* The saved choice of one workspace: a preset, or the last valid custom range. An unknown or obsolete saved range falls
     back to the default of the workspace, never to an error. */
  async restorePreference(workspace) {
    const seq = this.choiceSeq; /* the state when it was asked for: a choice made while it loads wins */
    await this.drReady();
    const DR = this.DR(); if (!DR || !this.hass) return false;
    const ws = workspace === "history" ? "history" : "insights";
    let pick = null;
    try { const all = await DR.load(this.hass, this.vehicleKey()); pick = all?.[ws] || null; } catch (_) { pick = null; }
    if (this.choiceSeq !== seq || this.destroyed) return false; /* a choice made meanwhile wins over the saved one */
    this.lastCustom[ws] = DR.lastOf(pick);
    const before = JSON.stringify([this.period, this.periodOffset, this.custom && [this.custom.from, this.custom.to]]);
    this.periodOffset = 0;
    if (pick && pick.mode === "custom" && typeof pick.from === "string" && typeof pick.to === "string") {
      try {
        const w = await DR.resolve(this.hass, pick.from, pick.to);
        if (this.choiceSeq !== seq || this.destroyed) return false;
        this.custom = { from: w.from, to: w.to, start: w.start * 1000, end: w.end * 1000, days: w.days, label: this.rangeText(w.from, w.to) };
      } catch (_) { if (this.choiceSeq !== seq) return false; this.custom = null; }
    } else if (pick && ["month", "d30", "week"].includes(pick.mode)) { this.custom = null; this.period = pick.mode; }
    return before !== JSON.stringify([this.period, this.periodOffset, this.custom && [this.custom.from, this.custom.to]]);
  }
  /* The applied calendar (or the presets under it) of the Overview's Energy Insights. */
  rangeBlock() {
    if (this.drOpen) return '<div class="en-dr" data-dr-host></div>';
    const DR = this.DR();
    if ((!this.custom && this.period !== "d30") || !DR) return "";
    this.ensureDrStyle(); /* the row is painted from the saved choice too, before the calendar was ever opened */
    return '<div class="en-dr">' + DR.row({ t: (key, ...args) => this.t(key, ...args), text: this.custom ? this.rangeText(this.custom.from, this.custom.to) : escape(this.t("Last 30 days")) }) + '</div>';
  }
  periodRange() {
    const now = Date.now(), offset = Math.min(0, Math.round(Number(this.periodOffset) || 0));
    const custom = this.customRange();
    if (custom) return { start: custom.start, end: Math.min(custom.end - 1, now), start_time: new Date(custom.start).toISOString(), end_time: new Date(Math.min(custom.end, now)).toISOString(), label: this.rangeText(custom.from, custom.to), offset: 0, custom: true, days: custom.days };
    const span = (start, end, label) => { const stop = Math.min(end, now); return { start, end: stop, until: end, start_time: new Date(start).toISOString(), end_time: new Date(stop).toISOString(), label, offset }; };
    /* BF-23: weeks, months and the 30 days are whole calendar days of the Home Assistant zone (the zone the backend and the
       daily chart bins use), not of the phone or browser, so no day is cut in half and every mode reads the same boundaries. */
    let F = null; try { F = this.UI?.format?.(this.hass); } catch (_) { F = null; }
    if (F?.timeZone && Number.isFinite(F.dayStart(now))) {
      const DAYMS = 86400000, monthStart = t => F.dayStart(t, -(Number(new Intl.DateTimeFormat("en-CA", { day: "numeric", timeZone: F.timeZone }).format(new Date(t))) - 1));
      if (this.period === "month") {
        let start = monthStart(now); for (let i = 0; i > offset; i--) start = monthStart(start - 3600000);
        const end = monthStart(start + 32 * DAYMS) - 1;
        return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This month"));
      }
      if (this.period === "week") {
        const weekday = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: F.timeZone }).format(new Date(now)));
        const start = F.dayStart(now, -F.weekOffset(Math.max(0, weekday)) + offset * 7), end = F.dayStart(start, 7) - 1;
        return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This week"));
      }
      return span(F.dayStart(now, -29), now, this.t("Last 30 days"));
    }
    if (this.period === "month") {
      const d = new Date(now); const start = new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime(), end = new Date(d.getFullYear(), d.getMonth() + offset + 1, 1).getTime() - 1;
      return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This month"));
    }
    if (this.period === "week") {
      const d = new Date(now); d.setHours(0, 0, 0, 0); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - (F?.weekOffset ? F.weekOffset(dow) : dow) + offset * 7);
      const start = d.getTime(), e = new Date(d); e.setDate(e.getDate() + 7); const end = e.getTime() - 1;
      return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This week"));
    }
    return span(now - 29 * DAY, now, this.t("Last 30 days"));
  }

  /* The same period in words: its days ("21 – 27 Dec", the whole week even while it runs) and what it is called. */
  periodText(range) {
    const F = this.UI?.format?.(this.hass), month = this.period === "month", iso = t => F?.dayIso?.(t) || "";
    const from = range.custom ? this.custom.from : iso(range.start), to = range.custom ? this.custom.to : iso(range.until ?? range.end);
    /* "21 Dec – 27 Dec" with the month written once; numeric dates stay as Home Assistant writes them */
    const once = text => text.replace(/^(\d{1,2}\.?)( \D+?) – (\d{1,2}\.?)\2$/, "$1 – $3$2").replace(/^(\D+ )(\d{1,2}) – \1(\d{1,2})$/, "$1$2 – $3");
    const name = range.custom ? "Custom" : this.period === "d30" ? "Last 30 days" : range.offset === 0 ? (month ? "This month" : "This week") : range.offset === -1 ? (month ? "Last month" : "Last week") : "";
    return { title: from && to ? once(this.rangeText(from, to)) : range.label, name: name ? this.t(name) : "" };
  }

  req(op, data) { return this.page.request(op, data || {}, this.owner()); }
  async load(options = {}) {
    if (!this.page?.selected?.vehicle_id || this.destroyed || this.embedded) return;
    /* the saved choice of Energy Insights, once: a preset or the last valid custom range */
    if (!this.prefLoaded) { this.prefLoaded = true; await this.restorePreference("insights"); }
    /* options.period: only the figures of the chosen period (the Energy workspace changed it); everything else is current */
    const full = !options.period, PERIOD = ["charging", "fuel", "expenses"];
    const mine = full ? this.generation = (this.generation || 0) + 1 : this.generation, period = this.periodGen = (this.periodGen || 0) + 1;
    const late = key => this.destroyed || (key && PERIOD.includes(key) ? period !== this.periodGen : mine !== this.generation);
    const range = this.periodRange(), epoch = this.page.healthEpoch || 0;
    if (full) this.loading = true;
    if (!options.silent) this.paint();
    const jobs = {
      health: () => this.page.healthRequest && !options.fresh ? this.page.healthRequest(this.owner()) : this.req("health_get", {}),
      charging: () => this.req("charging_dashboard", { start_time: range.start_time, end_time: range.end_time }),
      notifications: () => this.req("notifications_get", {}),
      precondition: () => this.req("precondition_get", {}),
      charger: () => this.req("charger_limit_get", {}),
      plan: () => this.req("plan_debug_get", {}),
      latest: () => this.req("sessions_page", { limit: 1 }), /* BF-22A: the newest charge only (one row, no history read) */
      activity: () => this.req("car_log_get", { range: "7", limit: 40 }), /* bounded: enough rows to group the newest five sessions */
      maintenance: () => this.req("maintenance_get", {}),
      fuel: () => this.req("refuel_list", { start_time: range.start_time, end_time: range.end_time }),
      /* the recorded expenses of the same period, computed by the backend (electricity, fuel, total, daily amounts, average prices) */
      expenses: () => this.req("expenses_get", { start_time: range.start_time, end_time: range.end_time, distance: true }),
    };
    await Promise.all(Object.entries(jobs).filter(([key]) => full || PERIOD.includes(key)).map(async ([key, run]) => {
      try {
        const value = await run();
        if (late(key) || (key === "health" && epoch !== (this.page.healthEpoch || 0))) return;
        this.data[key] = value; delete this.errors[key];
      } catch (error) {
        if (late(key)) return;
        this.errors[key] = error?.message || String(error);
      }
    }));
    if (full ? late() : late("charging")) return;
    if (full) this.loading = false;
    this.paint();
    /* an open Energy workspace reads the same snapshot: it must never keep the previous period's figures */
    if (this.energy) this.paintEnergy();
  }
  refresh() { return this.load({ silent: true }); }
  /* action: { label, run }, one button inside the message (Undo); it is there a little longer. An error stays until it is
     read, so it has its own close button. */
  toastShow(message, kind, action = null) {
    if (this.destroyed || !this.shadowRoot) return;
    let toast = this.shadowRoot.querySelector(".cc-toast");
    if (!toast) { toast = document.createElement("div"); toast.className = "cc-toast"; toast.setAttribute("role", "status"); toast.setAttribute("aria-live", "polite"); this.shadowRoot.append(toast); }
    clearTimeout(this.toastTimer);
    if (!message) { toast.hidden = true; return; }
    const shown = kind === "error" ? (this.UI?.tError?.(message) || message) : message;
    toast.dataset.kind = kind; toast.hidden = false;
    toast.innerHTML = this.icon(kind === "error" ? "mdi:alert-circle-outline" : kind === "success" ? "mdi:check-circle-outline" : kind === "warning" ? "mdi:alert-outline" : "mdi:progress-clock") + '<span></span>';
    toast.querySelector("span").textContent = shown;
    if (action) { const b = document.createElement("button"); b.type = "button"; b.textContent = action.label; b.addEventListener("click", event => { event.stopPropagation(); this.toastShow(""); action.run(); }); toast.append(b); }
    if (kind === "error") { const x = document.createElement("button"); x.type = "button"; x.className = "cc-toast-x"; x.setAttribute("aria-label", this.t("Close")); x.innerHTML = this.icon("mdi:close"); x.addEventListener("click", event => { event.stopPropagation(); this.toastShow(""); }); toast.append(x); }
    if (kind !== "error") this.toastTimer = setTimeout(() => { toast.hidden = true; }, action ? 8000 : kind === "info" ? 4000 : 2600);
  }
  /* Home Assistant's socket: while it is down, Apply, Save and every switch are off and the sheet says why; an open
     draft stays as it is. When it is back the data is read again (fresh state, never a replayed command). */
  watchConnection() {
    const c = this.hass?.connection; if (!c || c === this.conn) return;
    this.unwatchConnection?.();
    const down = () => { if (this.destroyed || this.offline) return; this.offline = true; this.connectionState(); };
    const up = () => { if (this.destroyed || !this.offline) return; this.offline = false; this.connectionState(); this.toastShow(this.t("Connection restored. The data is read again."), "success"); this.load({ silent: true }); };
    c.addEventListener?.("disconnected", down); c.addEventListener?.("ready", up);
    const unwatchPlan = this.watchPlan(c);
    this.conn = c; this.unwatchConnection = () => { unwatchPlan(); c.removeEventListener?.("disconnected", down); c.removeEventListener?.("ready", up); this.conn = null; };
    if (c.connected === false) down();
  }
  connectionState() {
    this.shadowRoot?.host?.toggleAttribute("data-offline", !!this.offline);
    const sheet = this.shadowRoot?.querySelector(".cc-sheet"); if (!sheet) return;
    let note = sheet.querySelector(".cc-offline");
    if (this.offline && !note) { note = document.createElement("p"); note.className = "cc-offline"; note.setAttribute("role", "alert"); note.textContent = this.t("No connection to Home Assistant. Your changes are kept; saving is available again when it reconnects."); sheet.querySelector(".sh-body")?.before(note); }
    if (!this.offline) note?.remove();
    this.applyState();
  }
  destroy() {
    this.releaseSortable(); this.edit = null;
    this.unwatchLanguage?.(); this.unwatchLanguage = null;
    this.unwatchConnection?.(); clearInterval(this.connPoll);
    if (this.statusOrig && this.page) { this.page.status = this.statusOrig; this.statusOrig = null; }
    clearTimeout(this.toastTimer); clearTimeout(this.chargerTimer);
    this.resizer?.disconnect(); this.resizer = null;
    if (this.resizeFrame) cancelAnimationFrame(this.resizeFrame); this.resizeFrame = 0;
    this.destroyed = true; this.generation = (this.generation || 0) + 1;
    /* Shared navigation state: the next Control Center (after a profile switch re-renders the panel, or when the user
       comes back from a Classic page) opens on the same view, and reopens the editor that asked to resume. */
    if (this.page && !this.destroyedOnce) { this.destroyedOnce = true; this.page.ccState = { view: this.view, resume: this.resume && Date.now() - this.resume.at < 15000 ? this.resume.kind : null }; }
    if (this.sheetOpen) this.closeSheet(true);
    this.sheetHandle = null;
  }
  /* The open editor holds something that is not saved yet. */
  unsaved() {
    const ed = this.editor;
    return !!(ed && ((ed.draft && ed.start !== undefined && JSON.stringify(ed.draft) !== JSON.stringify(ed.start)) || ed.kind === "schedule-edit" || (ed.kind === "charge" && ed.target !== ed.start)
      || (ed.kind === "protection" && JSON.stringify([ed.battery, ed.adv]) !== ed.was))) || !!this.sheetHandle?.dirty;
  }
  mountControlCenter() {
    const cc = this;
    return {
      /* the panel reads these before it reloads after a lost connection: an open draft or a running save is never dropped */
      get busy() { return !!(cc.editor?.busy || cc.sheetHandle?.busy); },
      get dirty() { return cc.unsaved(); },
      flush: async () => {},
      applyPopupPadding: () => cc.applyPopupPadding(),
      refresh: () => this.refresh(),
      destroy: () => this.destroy(),
    };
  }

  /* ---------- overview ---------- */
  /* Asymmetric bento: a compact fact strip, the analytical widget beside the operational one, three distinct widget
     families, then one horizontal service band. Grid placement lives in CSS (container queries), never inline. */
  widgets() {
    const order = this.widgetOrder(), category = this.edit ? this.edit.category : this.category();
    const spans = category === "desktop" ? this.desktopSpans(order) : null;
    return '<div class="cc-grid"' + (this.midSwap(spans) ? ' data-mid="swap"' : "") + '>' + order.filter(id => this.widgetShown(id)).map(id => this.markWidget(this.widgetHtml(id), id, spans?.[id])).join("") + '</div>';
  }
  /* The rendered order is the saved order, not a visual CSS order: the same markup is placed by the grid's own spans. */
  widgetOrder() {
    const category = this.edit ? this.edit.category : this.category();
    return this.packRows(this.edit ? this.edit.draft[category] : this.layout[category + "_order"]);
  }
  /* The four grids of the Overview (the container widths of the style sheet): one column, then two widgets that can share
     a row, then four, then the wide 12-column rows. */
  layoutBand() { const width = this.getBoundingClientRect?.().width || 0; return !width || width >= 1000 ? 3 : width >= 860 ? 2 : width >= 720 ? 1 : 0; }
  /* Columns (of 12) each widget takes at this width; a widget that is not shown takes none. */
  rowSpans(order) {
    const band = this.layoutBand(), wide = band === 3 ? this.desktopSpans(order) : {};
    const half = band === 1 ? ["precondition", "charging"] : band === 2 ? ["precondition", "charging", "sessions", "activity"] : [];
    return Object.fromEntries(order.map(id => [id, !this.widgetShown(id) ? 0 : wide[id] || (half.includes(id) ? 6 : 12)]));
  }
  /* Whole rows only: while a row has room, the next widget that fits is brought into it, so a full-width widget never
     leaves an empty half beside a small one. "up" fills from the end instead: the earlier widgets come down to a small
     widget that was moved down. An order without gaps is returned as it is. */
  packRows(order, up = false) {
    const spans = this.rowSpans(order), left = up ? order.slice().reverse() : order.slice(), out = [];
    let room = 12;
    while (left.length) {
      const fits = spans[left[0]] ? left.findIndex(id => spans[id] && spans[id] <= room) : 0;
      if (fits < 0) room = 12;
      const id = left.splice(Math.max(0, fits), 1)[0];
      room -= spans[id]; if (room <= 0) room = 12;
      out.push(id);
    }
    return up ? out.reverse() : out;
  }
  /* The order after a move: what follows a small widget to its new row depends on the direction it went. */
  packMoved(order, id, down) { return this.packRows(order, down && this.rowSpans(order)[id] < 12); }
  /* The widgets in the same row as this one, itself included, in order. */
  rowOf(order, id) {
    const spans = this.rowSpans(order); let row = [], room = 12;
    for (const next of order) {
      if (!spans[next]) continue;
      if (spans[next] > room) { if (row.includes(id)) break; row = []; room = 12; }
      row.push(next); room -= spans[next];
    }
    return row.includes(id) ? row : [id];
  }
  /* Map & Trips is an optional widget: it is in every saved order (so its place survives a switch off and on),
     but it renders only when the saved card configuration enables the feature. A profile that never turned it on keeps
     exactly its old Overview, and nothing is rendered behind it. */
  widgetShown(id) {
    if (id !== "location") return true;
    return !!this.hass && !!this.UI?.location?.enabled?.(this.page?.config);
  }
  /* The compact settings gear of the location surfaces: it opens the one canonical editor (open:location-setup). */
  locationGear() {
    return '<button type="button" class="loc-gear" data-act="open:location-setup" aria-label="' + escape(this.t("Map & Trips settings")) + '" title="' + escape(this.t("Map & Trips settings")) + '">' + this.icon("mdi:cog-outline") + '</button>';
  }
  /* The vehicle's zone at a glance, on the card's own model: same zone name, same zone icon, same window. */
  locationMarkup() {
    const head = this.head("mdi:map-marker-radius", this.t("Map & Trips"), this.t("From your Home Assistant zones"), this.locationGear());
    const model = this.UI?.location, hass = this.hass, config = this.page?.config;
    if (!model || !hass || !config) return '<section class="w w-loc">' + head + '<div class="sk" style="height:52px"></div></section>';
    const read = model.read(hass, config), view = model.view(read);
    /* The card's model names its icons with the card's own keys ("pin"), so the widget maps them to Material Design names. */
    const zoneIcon = /^mdi:[a-z0-9-]{1,80}$/.test(String(view.icon || "")) ? view.icon : "mdi:map-marker";
    const when = read.observed || read.updated, age = when ? Date.now() - Date.parse(when) : NaN;
    const line = read.status === "ok" ? (read.zone ? this.t("Inside Home Assistant zone") : this.t("Outside Home Assistant zones")) : view.sub;
    const reported = read.status === "ok" && Number.isFinite(age) ? this.t(read.observed ? "Last GPS fix" : "Last tracker update") + " · " + model.ago(age) : "";
    return '<section class="w w-loc">' + head
      + '<button type="button" class="loc-line" data-act="open:location">'
      + '<span class="zico">' + this.icon(zoneIcon) + '</span>'
      + '<span class="txt"><b>' + escape(view.text) + '</b><small>' + escape(line) + '</small></span>'
      + this.icon("mdi:chevron-right", "chev") + '</button>'
      + (reported ? '<p class="note">' + escape(reported) + '</p>' : '')
      + '</section>';
  }
  vehicleName() { const owner = this.owner(); const car = (this.page?.vehicles || []).find(car => car.id === owner.vehicle_id); return car?.name || ""; }
  widgetHtml(id) {
    switch (id) {
      case "kpis": return this.kpiMarkup();
      case "agenda": return this.agendaMarkup();
      case "energy": return this.energyMarkup();
      case "precondition": return this.preMarkup();
      case "charging": return this.chargeMarkup();
      case "sessions": return this.sessionsMarkup();
      case "activity": return this.activityMarkup();
      case "alerts": return this.notifyMarkup();
      case "location": return this.locationMarkup();
      default: return this.maintMarkup();
    }
  }
  /* The five widgets that share the middle rows keep one span each, and the span follows the slot in the order: any
     arrangement still fills whole rows (5+3+4 and 6+6) instead of leaving holes or stretching a compact widget. The
     factory order therefore keeps exactly the existing composition. */
  desktopSpans(order) {
    /* The flexible widgets form two rows, three then two. Row one always fills 5+4+3 and row two 6+6, so any order keeps
       whole rows; inside row one the widest slot goes to the widget that needs it (Energy, then Sessions/Activity and
       Charging), and the factory order therefore gives exactly 5 / 3 / 4 and 6 / 6. */
    const rank = { energy: 3, sessions: 2, activity: 2, charging: 2, precondition: 1 };
    const flexible = order.filter(id => FLEXIBLE_WIDGETS.includes(id)), spans = {};
    const first = flexible.slice(0, 3).map((id, index) => ({ id, index })).sort((a, b) => rank[b.id] - rank[a.id] || a.index - b.index);
    [5, 4, 3].forEach((span, index) => { if (first[index]) spans[first[index].id] = span; });
    for (const id of flexible.slice(3, 5)) spans[id] = 6;
    return spans;
  }
  /* Climate at 3 beside Charging at 4: on a laptop width the two trade places (CSS), the row still fills 12 columns. */
  midSwap(spans) { return spans?.precondition === 3 && spans?.charging === 4; }
  /* Mobile and wide layouts are independent; the active one follows the real dashboard container width, never a device. */
  category() { const width = this.getBoundingClientRect?.().width || 0; return width && width < 720 ? "mobile" : "desktop"; }
  normalizeOrder(order) {
    const seen = [];
    for (const id of Array.isArray(order) ? order : []) if (WIDGET_IDS.includes(id) && !seen.includes(id)) seen.push(id);
    for (const id of WIDGET_IDS) if (!seen.includes(id)) seen.push(id);
    return seen;
  }
  normalizeLayout(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return { schema_version: 1, mobile_order: this.normalizeOrder(source.mobile_order), desktop_order: this.normalizeOrder(source.desktop_order) };
  }
  setLayout(value) { this.layout = this.normalizeLayout(value); this.layoutLoaded = true; }
  async loadLayout() {
    try {
      const result = await this.req("layout_get", {});
      if (this.destroyed || this.edit?.active) return;
      this.setLayout(result?.layout);
      this.paint(true);
    } catch (_) { /* an older backend: the factory order stays until this user saves a layout */ }
  }
  dragHandle(id) {
    const label = this.t("Move {0}", this.t(WIDGET_LABELS[id] || id));
    return '<button type="button" class="drag-handle" data-drag="' + id + '" aria-label="' + escape(label) + '" title="' + escape(this.t("Drag to reorder")) + '"></button>';
  }
  markWidget(html, id, span) {
    const marked = html.replace(/^<([a-z]+)([^>]*)>/, (match, tag, attrs) => '<' + tag + ' data-widget="' + id + '"' + (span ? ' style="--dspan:' + span + '"' : "") + attrs + '>');
    return this.edit?.active ? marked.replace(/^([^>]+>)/, "$1" + this.dragHandle(id)) : marked;
  }
  buildBody() { return this.widgets(); }
  /* Upcoming: the next preconditioning run (the scheduler's own next_start), the car's daily charge plan window (as the
     car reports it: no date is worked out here) and the service deadline (the maintenance snapshot). Each opens its
     editor. Beside it, compact shortcuts that only open editors: no vehicle command runs from the Overview strip. */
  agendaMarkup() {
    const item = (key, icon, label, value, note, action, tone, state = "ready") => '<button type="button" class="ag-item" data-ag="' + key + '" data-state="' + state + '" data-act="' + action + '"' + (tone ? ' data-tone="' + tone + '"' : '') + '><span class="ag-ico">' + this.icon(icon) + '</span><span class="ag-t"><small>' + escape(label) + '</small>'
      + (state === "loading" ? this.skeleton("80%") : '<b>' + escape(value) + '</b>') + (note ? '<em>' + escape(note) + '</em>' : '') + '</span></button>';
    const items = [];
    /* preconditioning */
    const pre = this.data.precondition;
    if (this.errors.precondition) items.push(item("pre", "mdi:fan", this.t("Preconditioning"), this.t("Unavailable"), "", "open:schedules", "warn"));
    else if (!pre) items.push(item("pre", "mdi:fan", this.t("Preconditioning"), "", "", "open:schedules", "", "loading"));
    else {
      const config = pre.config || {}, schedules = config.schedules || [];
      const next = (pre.upcoming || []).filter(row => row.next_start && schedules.some(s => s.id === row.id && s.enabled)).sort((a, b) => a.next_start - b.next_start)[0];
      const schedule = next ? schedules.find(s => s.id === next.id) : null;
      if (config.scheduling_enabled !== true && schedules.some(s => s.enabled)) items.push(item("pre", "mdi:fan", this.t("Preconditioning"), this.t("Paused"), this.t("The scheduler is off"), "open:schedules", "warn"));
      else if (next) { const ms = next.next_start * 1000; items.push(item("pre", "mdi:fan", this.t("Preconditioning"), [this.dayLabel(ms), this.timeText(ms)].filter(Boolean).join(" · "), schedule?.name || "", "open:schedules", "climate")); }
      else items.push(item("pre", "mdi:fan", this.t("Preconditioning"), this.t(schedules.length ? "No upcoming run" : "No schedules yet."), "", "open:schedules", ""));
    }
    /* charge plan */
    const plan = this.data.plan;
    if (this.errors.plan) items.push(item("plan", "mdi:clock-outline", this.t("Charge plan"), this.t("Unavailable"), "", "open:plan", "warn"));
    else if (!plan) items.push(item("plan", "mdi:clock-outline", this.t("Charge plan"), "", "", "open:plan", "", "loading"));
    else if (plan.available === false) items.push(item("plan", "mdi:clock-outline", this.t("Charge plan"), this.t("Not reported"), "", "open:plan", ""));
    else {
      const times = plan.times || {}, view = plan.plan || null, on = view ? view.enabled === true : plan.switch === "on", start = view ? view.start : times.start;
      /* The backend's own reading of the plan: Until full is a plan with a start and no end, shown as such (never an invented end time). */
      const end = view ? view.end : times.end, startShown = this.clockValue(start), endShown = end ? this.clockValue(end) : "";
      const text = !on || !start ? this.t("Off") : view && view.until_full === true ? this.t("Charging from {0} until full", startShown) : view && !view.end ? this.t("From {0}", startShown) : this.t("Daily {0}", startShown + (endShown ? "–" + endShown : ""));
      items.push(item("plan", "mdi:clock-outline", this.t("Charge plan"), text, plan.pending ? this.t("Waiting for the car") : plan.mismatch ? this.t("Differs") : "", "open:plan", plan.mismatch ? "warn" : on ? "charge" : ""));
    }
    /* service */
    const mt = this.data.maintenance, summary = mt?.summary || {};
    if (this.errors.maintenance) items.push(item("service", "mdi:wrench-outline", this.t("Service"), this.t("Unavailable"), "", "open:maintenance", "warn"));
    else if (!mt) items.push(item("service", "mdi:wrench-outline", this.t("Service"), "", "", "open:maintenance", "", "loading"));
    else if (mt.enabled !== false) {
      const due = summary.due_date ? this.dateOnly(summary.due_date) : Number.isFinite(Number(summary.due_km)) && summary.due_km !== null ? this.t("Due at {0} km", this.n(summary.due_km * this.U.k, 0)) : "";
      const st = summary.status;
      items.push(item("service", "mdi:wrench-outline", summary.name ? this.t(summary.name) : this.t("Service"), st === "overdue" ? this.t("Overdue") : due || this.t("Not scheduled"), st === "overdue" && due ? due : "", "open:maintenance", st === "overdue" ? "bad" : st === "due" || st === "due_soon" ? "warn" : "service"));
    }
    const admin = this.admin();
    /* Premium tiles: each only OPENS its editor (no command, no save); the tone is the product colour of its family. */
    const actions = [["mdi:calendar-plus", "New schedule", "open:schedule-new", admin, "climate", "Timer"], ["mdi:power-plug-outline", "Charge target", "open:charge", admin, "charge", "Target"], ["mdi:clock-edit-outline", "Charge plan", "open:plan", true, "schedule", "Plan"], ["mdi:wrench-check-outline", "Record Service", "open:record", admin && mt?.enabled !== false, "service", "Service"]]
      .filter(entry => entry[3]);
    return '<section class="w w-agenda" aria-label="' + escape(this.t("Upcoming")) + '"><div class="ag-head"><h3>' + escape(this.t("Upcoming")) + '</h3></div><div class="ag-list">' + items.join("") + '</div>'
      + (actions.length ? '<div class="ag-qa" role="group" aria-label="' + escape(this.t("Quick actions")) + '">' + actions.map(([icon, label, action, , tone, short]) => '<button type="button" class="qa" data-tone="' + tone + '" data-act="' + action + '" title="' + escape(this.t(label)) + '" aria-label="' + escape(this.t(label)) + '">' + this.icon(icon) + '<span class="qa-l">' + escape(this.t(label)) + '</span><span class="qa-s">' + escape(this.t(short)) + '</span></button>').join("") + '</div>' : "") + '</section>';
  }
  overviewMarkup() { return this.buildBody(); }
  skeleton(value) { return '<span class="sk" style="display:block;width:' + value + '"></span>'; }
  errorMarkup(key) {
    const text = this.errors[key];
    if (!text) return "";
    return '<div class="err" role="alert"><span>' + escape(this.UI?.tError?.(text) || text) + '</span><button type="button" data-act="retry:' + key + '">' + escape(this.t("Try again")) + '</button></div>';
  }
  icon(name, cls) { return '<ha-icon' + (cls ? ' class="' + cls + '"' : '') + ' icon="' + escape(name) + '" aria-hidden="true"></ha-icon>'; }
  /* A quiet text link with an arrow: the secondary actions of a widget, never a row of large buttons. */
  /* A short word on the link where the card's title already says the rest; "full" is what a screen reader adds. */
  shortLink(action, label, full, arrow) { return this.link(action, label, arrow, ' aria-label="' + escape(label + " · " + full) + '"'); }
  link(action, label, arrow = "mdi:arrow-top-right", extra = "") { return '<button type="button" class="lnk" data-act="' + action + '"' + extra + '><span>' + escape(label) + '</span>' + this.icon(arrow) + '</button>'; }
  head(icon, title, sub, tools = "") {
    return '<div class="w-head"><div class="w-id"><span class="w-ico">' + this.icon(icon) + '</span><div class="w-title"><h3>' + escape(title) + '</h3>' + (sub ? '<p>' + escape(sub) + '</p>' : '') + '</div></div>' + (tools ? '<div class="w-tools">' + tools + '</div>' : '') + '</div>';
  }
  switchMarkup(key, label, checked, disabled) {
    return '<label class="ccsw"><input type="checkbox" role="switch" data-toggle="' + key + '" data-focus-key="' + key + '"' + (checked ? " checked" : "") + (disabled ? " disabled" : "") + ' aria-label="' + escape(label) + '"><span class="sw" aria-hidden="true"></span></label>';
  }
  kpiMarkup() {
    const range = this.periodRange();
    const fuel = this.data.fuel, maintenance = this.data.maintenance;
    const hasFuel = this.data.fuel !== undefined && fuel?.available !== false;
    const summary = fuel?.summary || null;
    const currency = this.currency();
    /* Fuel: a real amount, an unknown price (dash), or no refuelling at all ("No records"), never a zero for unknown. */
    const fuelValue = !fuel ? null : !summary || !summary.count ? this.t("No records") : this.isAmount(summary.cost) ? this.money(summary.cost, currency) : "—";
    const fuelNote = !summary || !summary.count ? "" : summary.unpriced_count ? this.t("{0} not priced", summary.unpriced_count) : this.t("{0} L refuelled", this.n(summary.litres, 1));
    const service = maintenance?.summary || null;
    const status = service?.status || (maintenance?.enabled === false ? "disabled" : "");
    const days = service?.remaining_days;
    /* The service tile carries the time left; the Maintenance band below carries distance and counts, so nothing repeats. */
    const serviceValue = !maintenance ? null : status === "overdue" ? this.t("Overdue") : days !== null && days !== undefined ? this.t(days === 1 ? "{0} day" : "{0} days", this.n(days, 0)) : service?.due_date ? this.dateOnly(service.due_date) : status === "disabled" ? this.t("Disabled") : this.t("Setup required");
    const tone = STATUS_TONE[status] || "off";
    /* Total expenses (same period as Energy): electricity from the priced charges, plus fuel on a car that refuels. A free
       charge is a confirmed zero; an unpriced charge or refuelling is unknown and is never counted as zero; no refuelling
       record is not free fuel, it just adds nothing. */
    const ex = this.expenseTotals();
    const total = ex ? ex.total : null, totalNote = ex ? ex.note : "", totalTone = ex ? ex.tone : "";
    const tile = (key, icon, label, value, note, action, chip, toneAttr, per) => '<button type="button" class="kpi" data-k="' + key + '" data-act="' + action + '" data-state="' + (value === null ? "empty" : "ready") + '"' + (toneAttr ? ' data-tone="' + toneAttr + '"' : '') + '>'
      + '<span class="kpi-ico">' + this.icon(icon) + '</span><span class="kpi-main"><span class="kpi-top">' + escape(label) + (per ? '<span class="kpi-per"><i> · </i>' + escape(per) + '</span>' : "") + '</span><b>' + (value === null ? this.skeleton("70%") : escape(value)) + '</b>' + (note ? '<small>' + escape(note) + '</small>' : '') + '</span>' + (chip || '') + '</button>';
    void fuelValue; void fuelNote;
    return '<div class="kpis">'
      + tile("expenses", "mdi:cash-multiple", this.t("Total expenses"), total, totalNote, hasFuel && this.energyView() === "fuel" ? "open:fuel" : "open:energy", "", totalTone || "finance", range.label)
      + tile("service", "mdi:wrench-outline", this.t("Next service"), serviceValue, service?.name && status !== "ok" ? this.t(service.name) : "", "open:maintenance", status ? '<span class="chip" data-tone="' + tone + '">' + escape(this.t(STATUS_TEXT[status] || status)) + '</span>' : "", tone === "bad" || tone === "warn" ? tone : "")
      + '</div>';
  }

  /* ---------- Energy Insights ---------- */
  energyMarkup() {
    const range = this.periodRange();
    const fuelAvailable = this.data.fuel?.available !== false;
    const mode = this.energyView();
    const charging = this.data.charging, fuel = this.data.fuel;
    const period = charging?.period || null;
    const seg = (group, items, current, attr) => '<div class="seg" role="group" aria-label="' + escape(group) + '">' + items.map(([value, label]) => '<button type="button" data-act="' + attr + ':' + value + '" aria-pressed="' + String(current === value) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>';
    const legend = mode === "fuel"
      ? (fuel?.summary?.count ? '<span><i style="background:var(--series-fuel)"></i>' + escape(this.t("Litres refuelled")) + '</span>' : "")
      : (mode === "combined" && fuel?.summary?.count ? '<span><i style="background:var(--series-fuel)"></i>' + escape(this.t("Litres refuelled")) + '</span>' : "") + '<span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span>';
    const provenance = mode === "charging" && period?.battery_estimated ? this.t(period.battery_estimated === 1 ? "{0} charge uses estimated battery energy" : "{0} charges use estimated battery energy", period.battery_estimated)
      : mode === "charging" && period?.sessions ? (period.energy_sources ? this.energySourceNote(period) || this.t("Measured by the charger") : "") : "";
    return '<section class="w w-energy">'
      + this.head(mode === "fuel" ? "mdi:gas-station-outline" : mode === "combined" ? "mdi:car-electric-outline" : "mdi:lightning-bolt-outline", this.t("Energy Insights"), this.rangeLabel(range), this.link("open:" + (mode === "fuel" ? "fuel" : "energy"), this.t("Explore")))
      + '<div class="en-ctl">' + (fuelAvailable ? seg(this.t("Energy"), [["combined", "Combined"], ["charging", "Charging"], ["fuel", "Fuel"]], mode, "energy") : '<span></span>')
      + seg(this.t("Period"), [["week", "Week"], ["month", "Month"], ["custom", "Custom"]], this.custom || this.drOpen || this.period === "d30" ? "custom" : this.period, "period") + '</div>'
      + this.rangeBlock()
      + (mode === "combined" ? this.errorMarkup("charging") + this.errorMarkup("fuel") + this.errorMarkup("expenses") : this.errorMarkup(mode === "fuel" ? "fuel" : "charging"))
      + (mode === "combined" ? this.combinedHero() : mode === "fuel" ? this.fuelHero(fuel) : this.chargeHero(charging, period))
      + '<div class="en-plot">' + this.energyChartHtml(mode, range, true) + '</div>'
      + '<div class="en-legend"><div class="legend">' + legend + '</div>' + (provenance ? '<span class="note">' + escape(provenance) + '</span>' : '') + '</div>'
      + (mode === "charging" && charging?.energy_mixed ? '<p class="note">' + escape(this.t("Charger and battery energy stay separate; no loss is estimated.")) + '</p>' : "")
      + '</section>';
  }
  /* Total recorded expenses of the period (one place, used by the KPI tile and the Combined view): electricity from the
     priced charges plus fuel on a car that refuels. A free charge is a confirmed zero; an unpriced charge or refuelling is
     unknown and never counted as zero (the total says "At least" or shows a dash); no refuelling record is not free fuel;
     two currencies are never added. */
  expenseTotals() {
    const e = this.data.expenses;
    if (!e || !e.total || !e.electricity) return null;
    const hasFuel = !!e.fuel, period = e.electricity, summary = e.fuel || null, currency = this.currency(), fuelCur = (hasFuel && e.fuel.currency) || currency;
    const elecCost = this.isAmount(period.cost) ? Number(period.cost) : 0, elecUnknown = Number(period.unpriced || 0);
    const fuelCount = hasFuel ? Number(summary.count || 0) : 0;
    const fuelCost = fuelCount && this.isAmount(summary.cost) ? Number(summary.cost) : 0, fuelUnknown = hasFuel ? Number(summary.unpriced || 0) : 0;
    const mixed = !!e.total.mixed, fuelMissing = hasFuel && fuelCount > 0 && !this.isAmount(summary.cost);
    const elecText = elecUnknown && !elecCost ? "—" : this.approx(period.cost_estimated, this.money(elecCost, currency));
    const fuelText = !fuelCount ? this.t("no records") : fuelMissing || (fuelUnknown && !fuelCost) ? "—" : this.money(fuelCost, fuelCur);
    const parts = [this.t("Electricity") + " " + elecText]; if (hasFuel) parts.push(this.t("Fuel") + " " + fuelText);
    const unknown = Number(e.total.unknown || 0), sum = Number(e.total.amount || 0);
    let total, note, tone = unknown ? "warn" : "";
    if (mixed) { total = "—"; note = this.t("Different currencies are not added") + " · " + parts.join(" · "); tone = "warn"; }
    else {
      total = unknown ? (sum ? this.t("At least {0}", this.approx(period.cost_estimated, this.money(sum, currency))) : "—") : sum ? this.approx(period.cost_estimated, this.money(sum, currency)) : this.t("No expenses");
      note = unknown ? this.t("{0} not priced", this.n(unknown, 0)) + " · " + parts.join(" · ") : !sum ? (period.sessions ? this.t("Free charging") : hasFuel ? this.t("No charges or refuelling") : this.t("No charges")) : parts.join(" · ");
    }
    return { total, note, tone, partial: unknown > 0, mixed, hasFuel, fuelMissing, elecCost, elecUnknown, elecText, fuelCost, fuelUnknown, fuelText, fuelCount, currency, fuelCur, period, summary, averagePaid: period.average_paid_price, averageFuel: hasFuel ? summary.average_price : null };
  }
  /* The Overview and Energy view mode: a plug-in hybrid starts on Combined unless the owner chose another view (kept
     in this browser); an electric car has Charging only. */
  energyView() {
    if (this.data.fuel?.available === false) return "charging";
    let saved = this.energyMode; if (!saved) { try { saved = localStorage.getItem("deepal_cc_energy_view"); } catch (_) { saved = null; } }
    return ["combined", "charging", "fuel"].includes(saved) ? saved : "combined";
  }
  setEnergyView(mode) { this.energyMode = mode; try { localStorage.setItem("deepal_cc_energy_view", mode); } catch (_) { /* private mode: this visit only */ } }
  /* Combined: the energy taken in first (free charging included: this is Energy Insights, not only expenses), the recorded
     expenses beside it, then electricity and fuel side by side, each in its own unit. kWh and litres are never added: a car
     that charged leads with kWh and names the litres bought on the line below; one that only refuelled leads with litres. */
  combinedHero() {
    const ex = this.expenseTotals();
    if (!ex) return '<div class="hero2"><div class="hero"><b>' + this.skeleton("120px") + '</b></div></div>';
    const p = ex.period, s = ex.summary || {};
    const paidPrice = this.isAmount(ex.averagePaid) && !p.unpriced ? this.money(ex.averagePaid, ex.currency) + "/kWh" : "";
    const fuelPrice = this.isAmount(s.average_price) ? this.money(s.average_price, ex.fuelCur) + "/L" : "";
    const part = (k, icon, label, value, lines) => '<div class="cmb-part" data-k="' + k + '"><span class="cmb-l">' + this.icon(icon) + escape(label) + '</span><b>' + escape(value) + '</b>' + lines.filter(Boolean).map(line => '<small>' + escape(line) + '</small>').join("") + '</div>';
    const sessions = Number(p.sessions || 0), litres = Number(s.litres || 0);
    const sessionText = this.t(sessions === 1 ? "{0} session" : "{0} sessions", this.n(sessions, 0));
    const fuelText = this.t(ex.fuelCount === 1 ? "{0} refuelling" : "{0} refuellings", this.n(ex.fuelCount, 0));
    const energy = sessions
      ? '<div class="hero cmb-energy"><b>' + this.n(p.energy, 1) + '</b><em>kWh</em><small>' + escape([this.t("Delivered") + " · " + sessionText, ex.fuelCount ? this.t("{0} L purchased", this.n(litres, 1)) + " · " + fuelText : ""].filter(Boolean).join(" · ")) + '</small></div>'
      : ex.fuelCount
      ? '<div class="hero cmb-energy"><b>' + this.n(litres, 1) + '</b><em>L</em><small>' + escape(this.t("Litres refuelled") + " · " + fuelText) + '</small></div>'
      : '<div class="hero cmb-energy" data-state="empty"><b>' + escape(this.t("No charges or refuelling")) + '</b></div>';
    /* nothing cost anything but something was recorded (free charging): a confirmed zero in currency, not "No expenses" */
    const knownZero = !ex.partial && !ex.mixed && !Number(this.data.expenses?.total?.amount || 0) && (sessions > 0 || ex.fuelCount > 0);
    const costValue = knownZero ? (this.money(0, ex.currency) || ex.total) : ex.total;
    const freeShare = Number(p.energy) > 0 ? Math.round((Number(p.free_energy || 0) / Number(p.energy)) * 100) : 0;
    const costNote = this.t("Total recorded expenses") + (ex.partial ? " · " + this.t("partial: {0} not priced", this.n(ex.elecUnknown + ex.fuelUnknown, 0)) : ex.mixed ? " · " + this.t("Different currencies are not added") : freeShare > 0 ? " · " + this.t("{0}% free charging", this.n(freeShare, 0)) : "");
    const tone = ex.partial || ex.mixed ? "warn" : knownZero && sessions ? "ok" : "";
    return '<div class="cmb" data-partial="' + ex.partial + '"><div class="hero2 cmb-top">' + energy + '<div class="hero hero-cost" data-tone="' + tone + '"><b>' + escape(costValue) + '</b><small>' + escape(costNote) + '</small></div></div>'
      + '<div class="cmb-split">'
      + part("elec", "mdi:lightning-bolt-outline", this.t("Electricity"), this.costValue(p), [sessions ? this.n(p.energy, 1) + " kWh · " + sessionText : this.t("No charges in this period"), p.unpriced ? this.t("{0} not priced", p.unpriced) : paidPrice ? this.t("Average paid price") + " " + paidPrice : ""])
      + part("fuel", "mdi:gas-station-outline", this.t("Fuel"), !ex.fuelCount ? this.t("No records") : ex.fuelMissing || (ex.fuelUnknown && !ex.fuelCost) ? "—" : (ex.fuelUnknown ? "≥ " : "") + this.money(ex.fuelCost, ex.fuelCur), [ex.fuelCount ? this.t("{0} L purchased", this.n(litres, 1)) + " · " + fuelText : this.t("No refuelling in this period"), ex.fuelUnknown ? this.t("{0} not priced", ex.fuelUnknown) : fuelPrice ? this.t("Average price") + " " + fuelPrice : ex.fuelCur && ex.currency && ex.fuelCur !== ex.currency ? this.t("Different currencies are not added") : ""])
      + '</div><p class="note cmb-note">' + escape(this.t("Fuel bought, not fuel consumed. Litres and kWh are never added.")) + '</p></div>';
  }
  /* The Combined chart metric: Energy (default) or Cost, kept in this browser like the view. */
  combinedMetric() {
    let saved = this.combinedMetricChoice; if (!saved) { try { saved = localStorage.getItem("deepal_cc_combined_metric"); } catch (_) { saved = null; } }
    return saved === "cost" ? "cost" : "energy";
  }
  setCombinedMetric(metric) { this.combinedMetricChoice = metric === "cost" ? "cost" : "energy"; try { localStorage.setItem("deepal_cc_combined_metric", this.combinedMetricChoice); } catch (_) { /* private mode: this visit only */ } }
  /* Combined energy: electricity in kWh per day (free, paid and not priced, as on Charging) and, when the car refuelled, the
     litres per day in a chart of their own below. The two units never share an axis and are never added. */
  combinedEnergyChart(range) {
    if (!this.data.charging || !this.data.fuel) return '<div class="chart sk" style="height:170px"></div>';
    const charged = this.chargeRows(this.data.charging).length > 0;
    const refuelled = (this.data.fuel?.rows || []).some(row => { if (!row || row.deleted || row.status === "dismissed") return false; const time = Number(row.t ?? row.time); return Number.isFinite(time) && time >= range.start && time <= range.end; });
    if (!charged && !refuelled) return '<div class="empty">' + this.icon("mdi:chart-bar") + '<span>' + escape(this.t("No charges or refuelling")) + '</span></div>';
    /* the shared desktop row of the Overview: the two charts stand side by side, each half as wide */
    const pair = charged && refuelled && this.chartCompact && this.layoutBand() === 3;
    this.chartHalf = pair;
    try {
      const charts = (charged ? this.chargeChart(this.data.charging, range) : "") + (refuelled ? this.fuelChart(this.data.fuel, range) : "");
      return pair ? '<div class="en-pair">' + charts + '</div>' : charts;
    } finally { this.chartHalf = false; }
  }
  /* The one daily expense model (BF-23), computed by the backend (expenses_get): every Home Assistant calendar day of the period
     with the priced electricity and fuel amounts, the record counts and the records whose price is unknown (never counted as
     zero). The Combined chart and the Charging and Fuel cost charts all read this, so the three can never disagree. */
  dailyExpenses(range) {
    void range; /* the backend already cut the period into Home Assistant calendar days (every day, also the empty ones) */
    return (this.data.expenses?.days || []).map(d => ({ s: Number(d.s), elec: Number(d.elec) || 0, fuel: Number(d.fuel) || 0, estimated: !!d.estimated_elec, unknownElec: Number(d.unknown_elec) || 0, unknownFuel: Number(d.unknown_fuel) || 0,
      unknown: (Number(d.unknown_elec) || 0) + (Number(d.unknown_fuel) || 0), nElec: Number(d.n_elec) || 0, nFuel: Number(d.n_fuel) || 0, n: (Number(d.n_elec) || 0) + (Number(d.n_fuel) || 0) })).sort((a, b) => a.s - b.s);
  }
  /* The cost chart of one energy (Charging or Fuel): the same daily expense model and bars as Combined, one series. */
  costChart(which, range) {
    const fuel = which === "fuel", source = fuel ? this.data.fuel : this.data.charging;
    if (!source) return '<div class="chart sk" style="height:170px"></div>';
    const ex = this.expenseTotals(), cur = fuel ? (ex?.fuelCur || this.currency()) : this.currency();
    const axis = this.periodBins(range), days = this.bucketDays(this.dailyExpenses(range), axis), count = d => fuel ? d.nFuel : d.nElec, amount = d => fuel ? d.fuel : d.elec, unknown = d => fuel ? d.unknownFuel : d.unknownElec;
    if (!days.some(d => count(d))) return '<div class="empty">' + this.icon(fuel ? "mdi:gas-station-outline" : "mdi:ev-station") + '<span>' + escape(this.t(fuel ? "No refuelling in this period" : "No charges in this period")) + '</span></div>';
    if (!days.some(d => amount(d) > 0 || unknown(d))) return '<p class="note cmb-alt">' + escape(this.t("No recorded expenses")) + '</p>';
    const colour = fuel ? "var(--series-fuel)" : "var(--chart-accent, rgb(var(--pc-charge)))", label = this.t(fuel ? "Fuel" : "Electricity");
    return this.barChart(days.map(d => ({ s: d.s, label: this.binLabel(d.s, axis), value: amount(d), flag: unknown(d) > 0, peak: amount(d) > 0 ? this.approx(!fuel && d.estimated, this.money(amount(d), cur)) : "", parts: [[amount(d), colour]],
      tip: this.dateTime(d.s) + (count(d) ? " · " + label + " " + this.approx(!fuel && d.estimated, this.money(amount(d), cur)) + (unknown(d) ? " · " + (fuel ? this.t("{0} not priced", unknown(d)) : this.t("Not priced")) : "") : " · " + this.t(fuel ? "No refuelling" : "No charges")) })), cur, { money: true });
  }
  /* Quantity / Cost (Fuel) and Energy / Cost (Charging): the metric changes the chart only; period, vehicle and filters stay. */
  metricSeg(which, current, options) {
    return '<div class="seg en-metric" role="group" aria-label="' + escape(this.t("Chart metric")) + '">' + options.map(([value, label]) => '<button type="button" data-eact="metric" data-which="' + which + '" data-value="' + value + '" aria-pressed="' + String(current === value) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>';
  }
  /* Daily recorded expenses, electricity and fuel stacked in one currency; a day with an unpriced charge or refuelling is
     marked (its unknown amount is not in the bar). Two currencies: the two charts one above the other instead. */
  combinedChart(range) {
    if (!this.data.charging || !this.data.fuel) return '<div class="chart sk" style="height:170px"></div>';
    const ex = this.expenseTotals();
    /* two currencies are never added: one money chart for each, still in currency (never kWh or litres) */
    if (ex?.mixed) return this.costChart("charging", range) + this.costChart("fuel", range);
    const axis = this.periodBins(range), days = this.bucketDays(this.dailyExpenses(range), axis);
    if (!days.some(d => d.n)) return '<div class="empty">' + this.icon("mdi:chart-bar") + '<span>' + escape(this.t("No charges or refuelling")) + '</span></div>';
    const cur = ex?.currency || this.currency();
    /* BF-23: Combined is always money. Nothing cost anything (free charging, no refuelling): the axis stays in currency
       with an explicit note; delivered energy is never substituted (it has its own tab) and kWh never share an axis with money. */
    const none = !days.some(d => d.elec + d.fuel > 0 || d.unknown) ? '<p class="note cmb-alt">' + escape(this.t("No recorded expenses")) + '</p>' : "";
    return none + this.barChart(days.map(d => ({ s: d.s, label: this.binLabel(d.s, axis), value: d.elec + d.fuel, flag: d.unknown > 0, peak: d.elec + d.fuel > 0 ? this.approx(d.estimated, this.money(d.elec + d.fuel, cur)) : "",
      parts: [[d.elec, "var(--chart-accent, rgb(var(--pc-charge)))"], [d.fuel, "var(--series-fuel)"]],
      tip: this.dateTime(d.s) + (d.n ? " · " + this.t("Electricity") + " " + this.approx(d.estimated, this.money(d.elec, cur)) + (d.unknownElec ? " · " + this.t("Not priced") : "") + " · " + this.t("Fuel") + " " + this.money(d.fuel, cur) + (d.unknownFuel ? " · " + this.t("{0} not priced", d.unknownFuel) : "") : " · " + this.t("No charges or refuelling")) })), cur, { money: true });
  }
  /* compact: the Overview widget's chart is shorter (the shared desktop row stays compact); the Energy workspace keeps its full height. */
  energyChartHtml(mode, range, compact = false) {
    const charging = this.data.charging, fuel = this.data.fuel;
    this.chartCompact = compact;
    try { return mode === "combined" ? this.combinedEnergyChart(range) : mode === "fuel" ? this.fuelChart(fuel, range) : this.chargeChart(charging, range); } finally { this.chartCompact = false; }
  }
  /* One prominent delivered-energy figure; the cost and free share beside it; the session count as supporting text. */
  chargeHero(charging, period) {
    if (!this.data.charging) return '<div class="hero2"><div class="hero"><b>' + this.skeleton("120px") + '</b></div></div>';
    if (!period || !period.sessions) return '<div class="hero2"><div class="hero" data-state="empty"><b>' + escape(this.t("No charges in this period")) + '</b></div></div>';
    const cost = this.costHero(period);
    return '<div class="hero2"><div class="hero"><b>' + this.n(period.energy, 1) + '</b><em>kWh</em><small>' + escape(this.t("Delivered") + " · " + this.t(period.sessions === 1 ? "{0} session" : "{0} sessions", this.n(period.sessions, 0))) + '</small></div>'
      + '<div class="hero hero-cost" data-tone="' + cost.tone + '"><b>' + escape(cost.value) + '</b><small>' + escape(cost.note) + '</small></div></div>';
  }
  /* The period cost as the backend defines it. All-free is a confirmed zero; anything unpriced keeps it unknown. */
  costHero(period) {
    const currency = this.currency();
    const freeShare = period.energy ? Math.round((Number(period.free_energy || 0) / Number(period.energy)) * 100) : null;
    const shareNote = freeShare !== null && freeShare > 0 ? this.t("{0}% free charging", this.n(freeShare, 0)) : "";
    if (period.unpriced) return { value: period.paid_sessions && this.isAmount(period.cost) ? "≥ " + this.approx(period.cost_estimated, this.money(period.cost, currency)) : "—", note: this.t("{0} not priced", period.unpriced), tone: "warn" };
    if (period.paid_sessions) return { value: this.isAmount(period.cost) ? this.approx(period.cost_estimated, this.money(period.cost, currency)) : "—", note: shareNote || this.t(period.paid_sessions === 1 ? "{0} session priced" : "{0} sessions priced", period.paid_sessions), tone: "" };
    if (period.free_sessions && period.free_sessions === period.sessions) return { value: this.money(0, currency) || this.t("Free charging"), note: shareNote || this.t("Free charging"), tone: "ok" };
    return { value: "—", note: "", tone: "" };
  }
  /* the currency of the period's refuellings: the priced ones' own, else the one the backend names, else Home Assistant's */
  fuelCurrency(fuel = this.data.fuel) { return fuel?.summary?.currency || fuel?.currency || this.currency(); }
  /* fill-to-fill average of all refuellings, worked out by the backend; "" while there are too few of them */
  fuelUse() { const a = this.data.fuel?.average; return this.isAmount(a?.l_per_100km) ? this.n(a.l_per_100km / this.U.k, 1) : ""; }
  fuelHero(fuel) {
    if (!this.data.fuel) return '<div class="hero2"><div class="hero"><b>' + this.skeleton("120px") + '</b></div></div>';
    const summary = fuel?.summary;
    if (!summary || !summary.count) return '<div class="hero2"><div class="hero" data-state="empty"><b>' + escape(this.t("No records")) + '</b><small>' + escape(this.t("No refuelling in this period")) + '</small></div></div>';
    const currency = this.fuelCurrency(fuel);
    return '<div class="hero2"><div class="hero"><b>' + this.n(summary.litres, 1) + '</b><em>L</em><small>' + escape(this.t("Litres refuelled") + " · " + this.t("Refuellings") + " " + this.n(summary.count, 0)) + '</small></div>'
      + '<div class="hero hero-cost" data-tone="' + (summary.unpriced_count ? "warn" : "") + '"><b>' + escape(this.isAmount(summary.cost) ? this.money(summary.cost, currency) : "—") + '</b><small>' + escape(summary.unpriced_count ? this.t("{0} not priced", summary.unpriced_count) : this.isAmount(summary.average_price) ? this.t("Average price") + " " + this.money(summary.average_price, currency) + "/L" : "") + '</small></div></div>';
  }
  chargeStats(period) {
    if (!this.data.charging) return this.statsSkeleton();
    if (!period || !period.sessions) return '<div class="empty">' + this.icon("mdi:ev-station") + '<span>' + escape(this.t("No charges in this period")) + '</span></div>';
    const freeShare = period.energy ? (period.free_energy / period.energy) * 100 : null;
    return '<div class="stats">' + this.statCell(this.t("Charging cost"), this.costValue(period)) + this.statCell(this.t("Sessions"), this.n(period.sessions, 0)) + this.statCell(this.t("Free charging"), freeShare === null ? "–" : this.n(freeShare, 0) + "%") + '</div>';
  }
  costValue(period) {
    if (!period) return "—";
    if (period.unpriced) return period.paid_sessions && this.isAmount(period.cost) ? "≥ " + this.approx(period.cost_estimated, this.money(period.cost, this.currency())) : "—";
    if (period.paid_sessions) return this.isAmount(period.cost) ? this.approx(period.cost_estimated, this.money(period.cost, this.currency())) : "—";
    return period.free_sessions ? this.t("Free charging") : "—";
  }
  statCell(label, value) { return '<div class="stat"><span>' + escape(label) + '</span><b>' + value + '</b></div>'; }
  statsSkeleton() { return '<div class="stats">' + [0, 1, 2].map(() => '<div class="stat"><span>' + this.skeleton("60%") + '</span><b>' + this.skeleton("80%") + '</b></div>').join("") + '</div>'; }
  chargeRows(charging) {
    return (charging?.chart_rows || []).map(row => ({
      s: Number(row.s), paid: Number(row.split?.paid || 0), free: Number(row.split?.free || 0), unpriced: Number(row.split?.unpriced || 0),
      total: Number(row.split?.paid || 0) + Number(row.split?.free || 0) + Number(row.split?.unpriced || 0), cost: row.pricing?.cost ?? null, estimated: !!row.pricing?.cost_estimated,
    })).filter(row => Number.isFinite(row.s)).sort((a, b) => a.s - b.s);
  }
  /* The calendar day of a timestamp in Home Assistant's operational zone (the one the backend aggregates by). */
  dayKey(ms) {
    try { const start = this.UI?.format?.(this.hass)?.dayStart?.(ms); if (Number.isFinite(start)) return start; } catch (_) { /* local fallback below */ }
    const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  /* Every day of the selected period (the daily model's own list, one entry per calendar day, never truncated). A chart
     does not draw one mark per day: it uses the buckets of periodBins. */
  periodDays(range) {
    const days = []; let key = this.dayKey(range.start); const last = this.dayKey(range.end); let guard = 0;
    while (key <= last && guard++ < 400) { days.push(key); key = this.dayKey(key + DAY + 3 * 3600000); }
    return days;
  }
  /* The first day of the month of a timestamp, in Home Assistant's operational zone. */
  monthStart(ms) {
    try {
      const F = this.UI?.format?.(this.hass);
      if (F?.timeZone && Number.isFinite(F.dayStart(ms))) {
        const num = Number(new Intl.DateTimeFormat("en-CA", { day: "numeric", timeZone: F.timeZone }).format(new Date(ms)));
        return F.dayStart(ms, -(num - 1));
      }
    } catch (_) { /* local fallback below */ }
    const d = new Date(this.dayKey(ms)); return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  }
  /* The x axis of the selected period: a bucket per day up to 45 days, per week up to 120, per month beyond, so a year
     stays readable. Buckets start on Home Assistant calendar days, so every row lands in exactly one bucket and every
     total, count and extrema of the period is unchanged. Empty buckets stay empty (never invented). */
  periodBins(range) {
    const days = Math.round((this.dayKey(range.end) - this.dayKey(range.start)) / DAY) + 1;
    const unit = days <= 45 ? "day" : days <= 120 ? "week" : "month";
    const starts = []; let key = this.dayKey(range.start); const last = this.dayKey(range.end); let guard = 0;
    while (key <= last && guard++ < 400) {
      starts.push(key);
      key = unit === "day" ? this.dayKey(key + DAY + 3 * 3600000) : unit === "week" ? this.dayKey(key + 7 * DAY) : this.monthStart(key + 32 * DAY);
    }
    /* the bucket a calendar day belongs to: the last start that is not after it */
    const at = day => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= day) lo = mid; else hi = mid - 1; } return starts[lo]; };
    return { unit, starts, at };
  }
  /* The daily expense model folded into the chart's buckets: amounts and counts add up, a bucket is estimated if any of
     its days was, so switching a long period's axis never changes a figure. */
  bucketDays(days, axis) {
    const bins = new Map(axis.starts.map(start => [start, { s: start, elec: 0, fuel: 0, second: false, estimated: false, unknownElec: 0, unknownFuel: 0, unknown: 0, nElec: 0, nFuel: 0, n: 0 }]));
    for (const d of days) {
      const bin = bins.get(axis.at(d.s)); if (!bin) continue;
      bin.elec += d.elec; bin.fuel += d.fuel; bin.estimated = bin.estimated || d.estimated;
      bin.unknownElec += d.unknownElec; bin.unknownFuel += d.unknownFuel; bin.unknown += d.unknown;
      bin.nElec += d.nElec; bin.nFuel += d.nFuel; bin.n += d.n;
    }
    return [...bins.values()];
  }
  /* the x label of a bucket: its day, or only the month on a monthly axis */
  binLabel(ms, axis) {
    if (axis?.unit !== "month") return this.shortDay(ms);
    try { const out = this.UI?.format?.(this.hass)?.monthShort?.(ms); if (out) return out; } catch (_) { /* fall through */ }
    return this.shortDay(ms);
  }
  shortDay(ms) {
    let out = "";
    try { out = this.UI?.format?.(this.hass)?.dm?.(ms) || ""; } catch (_) { out = ""; }
    if (!out || out === "—") { try { out = new Intl.DateTimeFormat(this.hass?.locale?.language || undefined, { day: "numeric", month: "short", ...(this.UI?.displayZone ? { timeZone: this.UI.displayZone(this.hass) } : {}) }).format(new Date(ms)); } catch (_) { out = ""; } }
    return out;
  }
  chargeChart(charging, range) {
    if (!this.data.charging) return '<div class="chart sk" style="height:170px"></div>';
    const rows = this.chargeRows(charging);
    if (!rows.length) return '<div class="empty">' + this.icon("mdi:chart-bar") + '<span>' + escape(this.t("No charges in this period")) + '</span></div>';
    const axis = this.periodBins(range);
    const bins = new Map(axis.starts.map(key => [key, { s: key, paid: 0, free: 0, unpriced: 0, cost: null, n: 0 }]));
    for (const row of rows) {
      const bin = bins.get(axis.at(this.dayKey(row.s))); if (!bin) continue;
      bin.paid += row.paid; bin.free += row.free; bin.unpriced += row.unpriced; bin.n++;
      if (row.cost !== null && row.cost !== undefined) bin.cost = (bin.cost || 0) + Number(row.cost);
      bin.estimated = bin.estimated || row.estimated;
    }
    const currency = this.currency();
    return this.barChart([...bins.values()].sort((a, b) => a.s - b.s).map(bin => {
      const total = bin.paid + bin.free + bin.unpriced;
      const price = !bin.n ? "" : bin.unpriced > 0 ? this.t("Not priced") : bin.paid > 0 && bin.cost !== null ? this.approx(bin.estimated, this.money(bin.cost, currency)) : bin.free > 0 ? this.t("Free charging") : "";
      return { s: bin.s, label: this.binLabel(bin.s, axis), value: total, parts: [[bin.free, "var(--c-free)"], [bin.paid, "var(--c-paid)"], [bin.unpriced, "var(--c-unpriced)"]],
        tip: this.dateTime(bin.s) + (bin.n ? " · " + this.n(total, 1) + " kWh" + (price ? " · " + price : "") : " · " + this.t("No charges")) };
    }), "kWh");
  }
  fuelChart(fuel, range) {
    if (!this.data.fuel) return '<div class="chart sk" style="height:170px"></div>';
    const currency = this.fuelCurrency(fuel);
    const axis = this.periodBins(range);
    const bins = new Map(axis.starts.map(key => [key, { s: key, litres: 0, cost: null, n: 0 }]));
    let any = false;
    for (const row of fuel?.rows || []) {
      if (!row || row.deleted || row.status === "dismissed") continue;
      const time = Number(row.t ?? row.time); if (!Number.isFinite(time) || time < range.start || time > range.end) continue;
      const bin = bins.get(axis.at(this.dayKey(time))); if (!bin) continue;
      bin.litres += Number(row.litres) || 0; bin.n++; any = true;
      /* two currencies on one day are never added: the bar then names the litres only */
      if (row.total !== null && row.total !== undefined) { const cur = row.currency || currency; bin.mixed = bin.mixed || (!!bin.cur && bin.cur !== cur); bin.cur = cur; bin.cost = (bin.cost || 0) + Number(row.total); }
    }
    if (!any) return '<div class="empty">' + this.icon("mdi:gas-station-outline") + '<span>' + escape(this.t("No refuelling in this period")) + '</span></div>';
    return this.barChart([...bins.values()].sort((a, b) => a.s - b.s).map(bin => ({ s: bin.s, label: this.binLabel(bin.s, axis), value: bin.litres, parts: [[bin.litres, "var(--series-fuel)"]],
      tip: this.dateTime(bin.s) + " · " + (bin.n ? this.n(bin.litres, 1) + " L" + (bin.cost !== null && !bin.mixed ? " · " + this.money(bin.cost, bin.cur || currency) : "") : this.t("No refuelling")) })), "L");
  }
  /* Rounded, date-labelled bars with a unit on the value axis. Every day with data is a focusable mark whose details show
     on tap, hover or keyboard focus (no hover-only information). */
  barChart(rows, unit, opts = {}) {
    const narrow = this.narrow(), half = this.chartHalf === true, W = narrow ? 340 : half ? 320 : 640, H = !narrow && this.chartFitH ? this.chartFitH : narrow ? 170 : this.chartCompact ? 100 : 196, left = narrow ? 24 : 30, right = 4, bottom = 22;
    let top = 18, plotH = H - top - bottom; const plotW = W - left - right;
    const raw = Math.max(...rows.map(row => row.value), 0);
    const nice = value => { if (value <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(value))); const m = value / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };
    const stepTick = nice(raw / 3), max = Math.max(stepTick * Math.ceil(raw / stepTick || 1), stepTick);
    const n = rows.length, step = plotW / Math.max(n, 1), barW = Math.max(4, Math.min(30, step * 0.62));
    const y = value => top + plotH - (value / max) * plotH;
    const labelEvery = Math.max(1, Math.ceil(n / (half ? 4 : narrow ? 5 : 7)));
    const valued = rows.filter(row => row.value > 0).length;
    const peakText = row => row.peak !== undefined ? row.peak : this.n(row.value, 1);
    /* half-width chart: the bars of neighbouring days are closer than their figures, so a figure that would touch another
       one moves above it, and the bars give up the height this needs */
    const placePeaks = () => {
      const placed = [];
      rows.forEach((row, index) => {
        if (!(row.value > 0)) return;
        const x = left + step * index + step / 2, w = String(peakText(row)).length * 6.5 + 2; let at = y(row.value) - 5, hit;
        while ((hit = placed.find(other => Math.abs(other.x - x) < (other.w + w) / 2 && Math.abs(other.at - at) < 11))) at = hit.at - 11;
        placed.push({ index, x, w, at });
      });
      return placed;
    };
    let peaks = half && valued <= 8 ? placePeaks() : null;
    if (peaks?.length) { const over = 13 - Math.min(...peaks.map(peak => peak.at)); if (over > 0) { top += Math.min(over, 30); plotH = H - top - bottom; peaks = placePeaks(); } }
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' + escape(this.t("Energy Insights") + " · " + unit) + '">';
    svg += '<text class="c-lab c-unit" x="2" y="9">' + escape(unit) + '</text>';
    for (let value = 0; value <= max + 1e-9; value += stepTick) {
      const yy = y(value);
      svg += '<line class="c-grid' + (value === 0 ? ' c-base' : '') + '" x1="' + left + '" y1="' + yy.toFixed(1) + '" x2="' + (W - right) + '" y2="' + yy.toFixed(1) + '"></line>';
      svg += '<text class="c-lab" x="' + (left - 6) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end">' + escape(this.n(value, value >= 10 || Number.isInteger(value) ? 0 : 1)) + '</text>';
    }
    rows.forEach((row, index) => {
      const cx = left + step * index + step / 2;
      if (row.value > 0) {
        let base = top + plotH; const segs = row.parts.filter(([value]) => value > 0);
        svg += '<g class="c-bar" tabindex="0" role="button" data-day="' + escape(String(row.s)) + '" data-tip="' + escape(row.tip) + '" aria-label="' + escape(row.tip) + '"><title>' + escape(row.tip) + '</title>';
        svg += '<rect class="c-hit" x="' + (cx - step / 2).toFixed(1) + '" y="' + top + '" width="' + step.toFixed(1) + '" height="' + plotH + '" fill="transparent"></rect>';
        segs.forEach(([value, colour], i) => {
          const height = Math.max(2, (value / max) * plotH); base -= height;
          const topSeg = i === segs.length - 1, r = Math.min(barW / 2, 7);
          /* only the top of the stack is rounded; inner joins stay square */
          const x0 = cx - barW / 2, x1 = cx + barW / 2, y0 = base, y1 = base + height;
          const d = topSeg ? 'M' + x0.toFixed(1) + ',' + y1.toFixed(1) + 'V' + (y0 + r).toFixed(1) + 'Q' + x0.toFixed(1) + ',' + y0.toFixed(1) + ' ' + (x0 + r).toFixed(1) + ',' + y0.toFixed(1) + 'H' + (x1 - r).toFixed(1) + 'Q' + x1.toFixed(1) + ',' + y0.toFixed(1) + ' ' + x1.toFixed(1) + ',' + (y0 + r).toFixed(1) + 'V' + y1.toFixed(1) + 'Z'
            : 'M' + x0.toFixed(1) + ',' + y1.toFixed(1) + 'V' + y0.toFixed(1) + 'H' + x1.toFixed(1) + 'V' + y1.toFixed(1) + 'Z';
          svg += '<path d="' + d + '" style="fill:' + colour + '"></path>';
        });
        svg += '</g>';
        if (valued <= 8 && !peaks) svg += '<text class="c-lab c-peak" x="' + cx.toFixed(1) + '" y="' + (base - 5).toFixed(1) + '" text-anchor="middle">' + escape(peakText(row)) + '</text>';
      }
      if (row.flag) svg += '<circle class="c-flag" cx="' + cx.toFixed(1) + '" cy="' + (top + plotH - 4).toFixed(1) + '" r="3.2"><title>' + escape(row.tip) + '</title></circle>';
      if (index % labelEvery === 0) svg += '<text class="c-lab" x="' + cx.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + escape(row.label || this.shortDay(row.s)) + '</text>';
    });
    /* over the bars, so a taller neighbour never covers a figure */
    for (const peak of peaks || []) svg += '<text class="c-lab c-peak" x="' + peak.x.toFixed(1) + '" y="' + peak.at.toFixed(1) + '" text-anchor="middle">' + escape(peakText(rows[peak.index])) + '</text>';
    svg += '</svg>';
    return '<div class="chart">' + svg + '<p class="c-tip" aria-live="polite"></p></div>';
  }

  /* ---------- Preconditioning ---------- */
  /* Header, Next Run, the schedules, Battery protection, footer. The master switch is the scheduler's own switch and
     not the climate, so the header shows the climate state separately, and the fan and the status dot move only when
     the car itself confirms that the climate is on. With the master switch off the whole widget turns to its disabled
     presentation; the saved schedules and the protection level stay as they are. */
  preMarkup() {
    const data = this.data.precondition;
    const header = (sub, tools) => '<div class="w-head"><div class="w-id"><span class="w-ico">' + this.icon("mdi:fan", "pre-fan") + '</span><div class="w-title"><h3>' + escape(this.t("Preconditioning")) + '</h3>' + sub + '</div></div>' + (tools ? '<div class="w-tools">' + tools + '</div>' : '') + '</div>';
    if (this.errors.precondition) return '<section class="w w-pre" data-tone="info" data-master="off">' + header("") + this.errorMarkup("precondition") + '</section>';
    if (!data) return '<section class="w w-pre" data-tone="info">' + header("") + '<div class="sk" style="height:34px"></div><div class="sk" style="height:96px"></div></section>';
    const config = data.config || {}, upcoming = data.upcoming || [], schedules = config.schedules || [];
    const enabled = schedules.filter(item => item.enabled);
    const next = upcoming.filter(item => item.next_start && schedules.some(s => s.id === item.id && s.enabled)).sort((a, b) => a.next_start - b.next_start)[0];
    const schedule = next ? schedules.find(item => item.id === next.id) : null;
    const protect = config.battery || {};
    /* The backend's own verdict (battery_blocks): only a current reading at or below the level blocks; an old or missing
       reading does not block yet, because Start (manual or scheduled) first asks the car for a new reading and checks again. */
    const verdict = data.battery?.blocked || null, blocked = verdict === "battery_low";
    const lowButOld = !blocked && (verdict === "battery_stale" || verdict === "battery_unavailable") && protect.enabled && Number(data.battery?.soc) <= Number(protect.min_soc);
    /* Stopped/Ready (the canonical resolver), the scheduler switch and the next run are three separate facts. */
    const state = this.preState(data), active = data.climate?.on === true, master = config.scheduling_enabled === true;
    const runMs = next ? next.next_start * 1000 : null, idle = state.label === "Stopped" || state.label === "Active";
    /* the header says what the car is doing; the badge says what the next run is doing, so they never repeat each other */
    const statusText = active ? this.t("Running") + " · " + this.t("Climate active")
      : blocked ? this.t("Stopped") + " · " + this.t("START blocked")
      : idle ? this.t("Stopped") + " · " + this.t("Ready")
      : this.t(state.label);
    const dot = active ? "ok" : !master ? "off" : blocked ? "warn" : state.tone === "ok" ? "ok" : state.tone === "bad" ? "bad" : state.tone === "warn" ? "warn" : "info";
    const badge = !master ? this.t("Idle") : blocked ? this.t("Blocked") : next ? this.t("Scheduled") : this.t("Idle");
    const badgeTone = !master ? "off" : blocked ? "warn" : next ? "ok" : idle ? "off" : "info";
    const busy = this.saving.precondition || !this.admin();
    /* Next Run: one compact surface whose height does not change between the ordinary states. */
    let runMain = "", runSub = "", runSay = false;
    const mark = schedule ? intelligentMark(schedule, { master, t: (k, ...a) => this.t(k, ...a) }) : "", nameHtml = schedule ? escape(schedule.name || "") + mark : "";
    if (active) { runMain = this.t("Running"); runSub = [escape(this.t("Climate active")), nameHtml].filter(Boolean).join(" · "); }
    else if (blocked) { runMain = this.t("START blocked"); runSub = ""; }
    else if (!idle) { runMain = this.t(state.label); runSub = ""; }
    else if (!master) { runMain = this.t("Scheduling paused"); runSub = ""; }
    else if (runMs && schedule) { runMain = this.clock(runMs); runSub = [escape(this.dayLabel(runMs)), nameHtml, escape(this.t(schedule.mode === "ready_by" ? "Ready by" : "Start"))].filter(Boolean).join(" · "); }
    else if (!schedules.length) { runMain = this.t("No schedules yet."); runSay = true; }
    else if (!enabled.length) { runMain = this.t("No schedule is enabled."); runSay = true; }
    else { runMain = this.t("No upcoming run"); runSay = true; }
    const isClock = master && !active && idle && !!runMs && !!schedule;
    /* An intelligent next run: the strategy and target beside the time and only the conditions that apply. This describes the
       schedule; it never says that the climate is running. */
    const intel = isClock && schedule.intelligent?.enabled ? schedule.intelligent : null, deg = value => this.n(value, Number.isInteger(value) ? 0 : 1) + "°";
    const intelConds = intel ? '<div class="nr2-cond">' + (intel.strategy !== "cool" ? '<span class="h">' + this.icon("mdi:white-balance-sunny") + escape(this.t("Below {0}", deg(intel.heat_below))) + '</span>' : "") + (intel.strategy !== "heat" ? '<span class="k">' + this.icon("mdi:snowflake") + escape(this.t("Above {0}", deg(intel.cool_above))) + '</span>' : "") + '</div>' : "";
    const run = '<div class="nr2" data-next-run="' + (runMs || "") + '" data-tone="' + badgeTone + '">'
      + '<div class="nr2-top"><span class="nr-k">' + escape(this.t("Next run")) + '</span><span class="chip" data-tone="' + badgeTone + '">' + escape(badge) + '</span></div>'
      + '<div class="nr2-main"><b class="nr-time2' + (isClock ? ' nr-clock' : runSay ? ' nr-say' : '') + '">' + escape(runMain) + '</b></div>'
      + intelConds
      + (runSub ? '<p class="nr-sub">' + runSub + '</p>' : '<p class="nr-sub"></p>')
      + '</div>';
    /* One reusable row: the schedule's own time, then Start or Ready by with its date or weekdays, then its switch. */
    const nowMs = Date.now();
    const rows = schedules.slice(0, 3).map(item => {
      const once = item.repeat === "once", date = once ? (item.date ? this.dateOnly(item.date) : this.t("Once")) : this.recurrence(item);
      const expired = once && !!item.date && Date.parse(item.date + "T23:59:59") < nowMs;
      return '<div class="sq" data-on="' + item.enabled + '"' + (expired ? ' data-expired="true"' : '') + (master ? '' : ' data-inactive="true"') + '>'
        + '<span class="sq-t"><b class="sq-time">' + escape(item.time || "–") + intelligentMark(item, { master, t: (k, ...a) => this.t(k, ...a) }) + '</b><small>' + escape([this.t(item.mode === "ready_by" ? "Ready by" : "Start"), date, expired ? this.t("Expired") : ""].filter(Boolean).join(" · ")) + '</small></span>'
        + this.switchMarkup("sched:" + item.id, item.name || this.t("Schedule"), item.enabled, busy) + '</div>';
    }).join("");
    /* Battery protection: the configured minimum level as a thin bar, never the current battery reading. */
    const level = protect.enabled && Number.isFinite(Number(protect.min_soc)) ? Math.max(0, Math.min(100, Number(protect.min_soc))) : null;
    /* The card's own shield-check glyph (24×24, 1.6 stroke, round joins): the same shape in every theme, so a missing
       icon set can never turn it into a filled square. */
    const shield = '<svg class="pp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6z"/><path d="m8 12 3 3 5-6"/></svg>';
    const prot = '<button type="button" class="pre-prot" data-act="open:protection" data-state="' + (blocked ? "blocked" : level === null ? "off" : "on") + '">'
      + '<span class="pp-top">' + shield + '<span class="pp-lab">' + escape(this.t("Battery protection")) + '</span><b class="pp-val">' + (level === null ? escape(this.t("Off")) : escape(this.n(level, 0) + "%") + ' <small class="pp-lim">' + escape(this.t("Limit")) + '</small>') + '</b></span>'
      + '<span class="pp-bar" aria-hidden="true"><i style="width:' + (level === null ? 0 : level) + '%"></i></span>'
      + '</button>';
    return '<section class="w w-pre" data-tone="info" data-master="' + (master ? "on" : "off") + '" data-climate="' + (active ? "on" : "off") + '">'
      + header('<p class="pre-stat" data-tone="' + dot + '"><i class="pdot" aria-hidden="true"></i>' + escape(statusText) + '</p>', this.switchMarkup("sched-master", this.t("Scheduled preconditioning"), master, busy))
      + (blocked ? '<div class="banner">' + this.icon("mdi:battery-alert-variant-outline") + '<span>' + escape(this.t("Battery protection blocks a start right now.")) + '</span></div>'
        : lowButOld ? '<div class="banner" data-tone="info">' + this.icon("mdi:battery-clock-outline") + '<span>' + escape(this.t("The last battery reading ({0}%) is old. A start first asks the car for a new reading and is blocked if the battery is still at or below {1}%.", this.n(data.battery.soc, 0), this.n(protect.min_soc, 0))) + '</span></div>' : "")
      + run
      + (rows ? '<div class="sq-list">' + rows + '</div>' : "")
      + prot
      + '<div class="foot"><span class="note">' + escape(this.t("Active: {0} of {1}", enabled.length, schedules.length)) + '</span>' + this.link("open:schedules", this.t("Schedules")) + '</div>'
      + '</section>';
  }

  /* "Today", "Tomorrow" or the date of a run, in Home Assistant's display settings. */
  /* "today, 12:18" for a moment of today, else its date and time. */
  dayTime(ms) { return this.dayLabel(ms) === this.t("Today") ? this.t("today, {0}", this.timeText(ms)) : this.dateTime(ms) + " " + this.timeText(ms); }
  dayLabel(ms) {
    const today = this.dayKey(Date.now()), day = this.dayKey(ms);
    if (day === today) return this.t("Today");
    if (day === this.dayKey(today + DAY + 3 * 3600000)) return this.t("Tomorrow");
    return this.dateTime(ms);
  }
  /* The chart is drawn for the width it gets (no unreadable scaled-down text); the element repaints when it crosses this. */
  narrow() { const width = this.getBoundingClientRect?.().width || 0; return width > 0 && width < 720; }
  rangeLabel(range) { const from = this.shortDay(range.start), to = this.shortDay(range.end); return from && to ? from + " – " + to : from || to || ""; }
  recurrence(schedule) {
    if (!schedule) return "";
    if (schedule.repeat === "once") return schedule.date ? this.dateOnly(schedule.date) : this.t("Once");
    const days = [...(schedule.days || [])].sort((a, b) => a - b);
    if (days.length === 7) return this.t("Every day");
    if (days.length === 5 && days.every((d, i) => d === i)) return this.t("Mon") + " – " + this.t("Fri");
    if (days.length === 2 && days[0] === 5 && days[1] === 6) return this.t("Sat") + ", " + this.t("Sun");
    return days.map(day => this.t(DOW[day] || "")).filter(Boolean).join(", ");
  }

  /* ---------- Charging control ---------- */
  /* The configured target as a segmented 270° ring with a mark at the target. During a charge the lit part is the battery
     and the pale part is what is left up to the target; at any other time the ring shows the setting only. */
  ringMarkup(target, soc) {
    const on = target > 0, value = on ? Math.min(100, target) : 0, live = Number.isFinite(soc), N = 54;
    const at = (percent, r) => { const a = (135 + percent * 2.7) * Math.PI / 180; return [(60 + Math.cos(a) * r).toFixed(2), (60 + Math.sin(a) * r).toFixed(2)]; };
    const line = (cls, percent, r1, r2, style = "") => { const [x1, y1] = at(percent, r1), [x2, y2] = at(percent, r2); return '<line class="' + cls + '"' + style + ' x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '"></line>'; };
    let ticks = "";
    for (let i = 0; i < N; i++) {
      const p = i / (N - 1) * 100, goal = on && p <= value + 1e-6, lit = live ? p <= soc + 1e-6 : goal;
      ticks += line("g-tick" + (lit ? " on" : goal ? " to" : ""), p, 42, 49, lit && !live ? ' style="--o:' + (0.45 + 0.0055 * p).toFixed(2) + '"' : "");
    }
    return '<svg viewBox="9 9 102 88" aria-hidden="true">' + ticks + (on ? line("g-mark", value, 39.5, 51) : "") + '</svg>';
  }
  /* The canonical Charge Target policy comes from the backend (const.SETTING_CONSTRAINTS through config_get); the
     built-in copy in ui-tools.js is only the fallback for an older backend. Every rule is read from this one object. */
  targetRange() {
    const ui = window.__DEEPAL_COMPANION_UI;
    return ui?.chargeTargetPolicy ? ui.chargeTargetPolicy(this.page?.config?.constraints?.charge_target) : { off: 0, min: 50, max: 100, step: 5, fine_from: 95, fine_step: 1 };
  }
  /* Fill of the slider track in percent: the Off stop is empty, the highest target is full. */
  targetFill(pos, range) {
    const lo = window.__DEEPAL_COMPANION_UI.chargeTargetOffPos(range);
    return ((Math.min(range.max, Math.max(lo, pos)) - lo) / (range.max - lo) * 100).toFixed(1);
  }
  chargeTarget() {
    const value = Number(this.page?.config?.charge_target ?? this.data.charger?.target);
    if (!Number.isFinite(value)) return null;
    /* The stored value as it acts: 0 (off), 1–99 (including a legacy 45/77/91) or 100 (full). New saves use the
       canonical range; a legacy limit is shown as it is because the backend still enforces it. */
    return window.__DEEPAL_COMPANION_UI?.chargeTargetValue?.(value, this.targetRange()) ?? value;
  }
  chargeTargetLegacy(target) {
    return !!window.__DEEPAL_COMPANION_UI?.chargeTargetLegacy?.(target, this.targetRange());
  }
  chargeMarkup() {
    const snapshot = this.data.charger;
    const plan = this.data.plan;
    const target = this.chargeTarget();
    const config = snapshot?.config || {};
    const phase = snapshot?.phase || "off";
    const modeText = { off: this.t("Off"), dry: this.t("Dry run"), live: this.t("Live ").trim() }[config.mode || "off"] || this.t("Off");
    /* Availability and mode are separate facts. A temporarily unavailable charger is a warning, a failed stop an error. */
    const phaseTone = phase === "failed" ? "bad" : phase === "unavailable" || phase === "no_target" || phase === "paused" ? "warn" : phase === "stopped" || phase === "would_stop" ? "ok" : "off";
    const phaseText = { off: this.t("No charger configured"), waiting: this.t("Waiting for the target"), stopped: this.t("Stopped at the target"), paused: this.t("Paused until you plug in again"), would_stop: this.t("Dry run: would have stopped"), failed: this.t("Could not stop the charger"), unavailable: this.t("Charger unavailable"), no_target: this.t("No charging target set"), target_full: this.t("Target is 100%, nothing to stop") }[phase] || this.t("No charger configured");
    const plans = plan?.plans || [];
    const active = plans.filter(item => (plan?.active || []).includes(item.id));
    const planText = !plan ? "–" : plan.available === false ? this.t("Not reported") : active.length ? active.map(item => (this.clockValue(item.start) || "?") + "–" + (item.end ? this.clockValue(item.end) : (plan.plan?.full_supported ? this.t("Until full") : "?"))).join(", ") : plan.plan?.enabled === true && plan.plan.start ? (plan.plan.until_full === true ? this.t("Charging from {0} until full", this.clockValue(plan.plan.start)) : plan.plan.end ? this.clockValue(plan.plan.start) + "–" + this.clockValue(plan.plan.end) : this.t("From {0}", this.clockValue(plan.plan.start))) : this.t("Off");
    /* The battery and the power belong to a charge that runs now; they are kept current by watchCharger. */
    const charging = snapshot?.charging === true, soc = charging && Number.isFinite(snapshot.soc) ? snapshot.soc : null, admin = this.admin();
    const issue = phase === "unavailable" || phase === "failed", running = charging && (phase === "waiting" || phase === "off");
    const facts = [soc === null ? "" : this.n(soc, 0) + "%", charging && Number.isFinite(snapshot.power_w) ? this.n(snapshot.power_w / 1000, 1) + " kW" : "", this.t("{0} mode", modeText)].filter(Boolean).join(" · ");
    const row = (cls, tone, icon, title, sub, act, hint = "") => { const tag = act ? "button" : "div"; return '<' + tag + (act ? ' type="button" data-act="' + act + '"' : '') + ' class="chg-row ' + cls + '" data-tone="' + tone + '"' + (hint ? ' title="' + escape(hint) + '"' : '') + '>' + this.icon(icon, "lead") + '<span><strong>' + escape(title) + '</strong><small>' + escape(sub) + '</small></span>' + (act ? this.icon("mdi:chevron-right", "chev") : "") + '</' + tag + '>'; };
    const planOn = active.length > 0 || plan?.plan?.enabled === true;
    return '<section class="w w-charge">' + this.head("mdi:power-plug-outline", this.t("Charging Control"), "")
      + this.errorMarkup("charger")
      + '<div class="chg"><button type="button" class="chg-ring" data-on="' + (target > 0) + '" data-act="open:charge"' + (admin ? "" : " disabled") + ' aria-label="' + escape(this.t("Edit target") + ": " + (target ? this.n(target, 0) + "%" : this.t("Off"))) + '">' + this.ringMarkup(target, soc)
      + '<span class="chg-mid"><span class="eyebrow">' + escape(this.t("Target")) + '</span><b>' + (target > 0 ? this.n(target, 0) + '<i>%</i>' : escape(this.t("None"))) + '</b>' + (admin ? '<em>' + this.icon("mdi:pencil-outline") + escape(this.t("Edit target")) + '</em>' : "") + '</span></button>'
      + '<div class="chg-side">' + row("chg-st", running ? "charge" : phaseTone, phase === "failed" ? "mdi:alert-circle-outline" : phaseTone === "warn" ? "mdi:alert-outline" : running ? "mdi:lightning-bolt" : "mdi:ev-station", running ? this.t("Charging now") : phaseText, facts, issue ? "open:attention" : "", this.chargerName())
      + row("chg-pl", plan?.mismatch ? "warn" : planOn ? "charge" : "off", plan?.mismatch ? "mdi:calendar-alert" : "mdi:calendar-clock-outline", this.t("Charge plan"), planText, "open:plan") + '</div>'
      + (target >= 100 ? '<div class="banner" data-tone="info">' + this.icon("mdi:information-outline") + '<span>' + escape(this.t("A target of 100% means full: the charger is not stopped early.")) + '</span></div>' : "")
      + '</div></section>';
  }
  /* Needs attention: only facts the Control Center already has (charger phase, health counts, maintenance status, the
     plan check). Each issue opens the existing place where it is fixed; nothing here writes or sends a command. */
  attentionIssues() {
    const out = [], admin = this.admin();
    const charger = this.data.charger, phase = charger?.phase;
    /* BF-007: one outage may be acknowledged (Health keeps it, marked so); the backend names the outage and decides. */
    const outage = (this.data.health?.checks || []).find(check => check.id === "charger_limit" && check.occurrence);
    const ack = outage && !outage.dismissed && this.data.health?.can_dismiss ? { id: outage.id, key: outage.dismiss_key } : null;
    if (phase === "unavailable" && !outage?.dismissed) out.push({ ack, tone: "warn", icon: "mdi:ev-station", title: this.t("Charger temporarily unavailable"), text: this.t("The configured charger is currently not available. Charging cannot be stopped at the target until it is back online."), act: admin ? "open:charger-setup" : "", label: this.t("Open Charger Setup"), btnIcon: "mdi:cog-outline" });
    if (phase === "failed") out.push({ tone: "bad", icon: "mdi:ev-station", title: this.t("Could not stop the charger"), text: (charger.failed_reason ? charger.failed_reason + " " : "") + this.t("Check the stop control in Charger Setup before relying on the target."), act: admin ? "open:charger-setup" : "", label: this.t("Open Charger Setup"), btnIcon: "mdi:cog-outline" });
    /* The charger and plan cards above already report their own failing check: leave those checks out of the Health
       count here so one fault is not listed twice (Health itself still shows every check). */
    const health = this.data.health, covered = new Set([...(phase === "unavailable" || phase === "failed" ? ["charger_limit"] : []), ...(this.data.plan?.mismatch ? ["plan"] : [])]);
    const counts = health?.counts || {};
    let bad = Number(counts.error || 0), warn = Number(counts.warning || 0);
    for (const check of covered.size && Array.isArray(health?.checks) ? health.checks : []) {
      if (!covered.has(String(check.id || ""))) continue;
      if (check.status === "error") bad = Math.max(0, bad - 1); else if (check.status === "warning") warn = Math.max(0, warn - 1);
    }
    if (bad || warn) out.push({ tone: bad ? "bad" : "warn", icon: "mdi:heart-pulse", title: bad ? this.t(bad === 1 ? "{0} problem" : "{0} problems", bad) : this.t(warn === 1 ? "{0} warning" : "{0} warnings", warn), text: this.t("Some system checks did not pass. Health shows each check and how to fix it."), act: "open:diagnostics", label: this.t("Open Health"), btnIcon: "mdi:heart-pulse" });
    const mt = this.data.maintenance, status = mt && mt.enabled !== false ? mt.summary?.status : "";
    if (status === "overdue" || status === "due") out.push({ tone: status === "overdue" ? "bad" : "warn", icon: "mdi:wrench-outline", title: this.t(status === "overdue" ? "Service overdue" : "Service due"), text: this.t("Record the service when it is done, or review the schedule."), act: "open:maintenance", label: this.t("Open Maintenance"), btnIcon: "mdi:wrench-outline" });
    if (this.data.plan?.mismatch) out.push({ tone: "warn", icon: "mdi:calendar-alert", title: this.t("Charge plan check"), text: this.t("The car and Companion disagree whether the plan is on or off."), act: "open:plan", label: this.t("Open Charge Plan"), btnIcon: "mdi:clock-outline" });
    /* Problems before warnings; within a severity the order above (charger, health, service, plan) is kept. */
    return out.map((item, index) => ({ item, index })).sort((a, b) => (a.item.tone === "bad" ? 0 : 1) - (b.item.tone === "bad" ? 0 : 1) || a.index - b.index).map(entry => entry.item);
  }
  async acknowledge(id, key) {
    if (this.ackBusy) return;
    this.ackBusy = true; this.paintAttention();
    try { this.data.health = await this.req("health_dismiss", { id, key }); this.page.healthShared = null; this.page.healthEpoch = (this.page.healthEpoch || 0) + 1; /* every health answer asked for before this one is older */ }
    catch (error) { this.page.status?.(this.UI?.tError?.(error?.message) || error?.message || String(error), "error"); }
    finally { this.ackBusy = false; if (!this.destroyed) this.paintHead(); }
  }
  paintAttention() {
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"); if (!body) return;
    const issues = this.attentionIssues();
    const sub = this.shadowRoot.querySelector(".cc-sheet .sh-t p");
    if (sub) sub.textContent = issues.length ? this.t(issues.length === 1 ? "{0} issue requires your attention" : "{0} issues require your attention", this.n(issues.length, 0)) : this.t("Nothing needs your attention");
    const sheet = this.shadowRoot.querySelector(".cc-sheet"); if (sheet) sheet.dataset.tone = issues.some(item => item.tone === "bad") ? "attention-bad" : "attention";
    body.innerHTML = '<div class="at">' + (issues.length ? issues.map(item => '<article class="at-card" data-tone="' + item.tone + '"><span class="at-ico">' + this.icon(item.icon) + '</span><div class="at-t"><h3>' + escape(item.title) + '</h3><p>' + escape(item.text) + '</p></div>'
      + (item.act ? '<button type="button" class="at-go" data-act="' + item.act + '">' + this.icon(item.btnIcon) + '<span>' + escape(item.label) + '</span>' + this.icon("mdi:chevron-right") + '</button>' : '') + (item.ack ? '<button type="button" class="at-ack" data-act="attn-ack" data-id="' + escape(item.ack.id) + '" data-key="' + escape(item.ack.key) + '"' + (this.ackBusy ? " disabled" : "") + '>' + this.icon("mdi:check") + '<span>' + escape(this.t("Acknowledge")) + '</span></button>' : '') + '</article>').join("")
      : '<div class="at-ok">' + this.icon("mdi:check-circle-outline") + '<span>' + escape(this.t("Nothing needs your attention")) + '</span></div>') + '</div>';
  }
  /* Health overview: the canonical checks (health_get) folded into the six areas of the board; the full report is the
     canonical Health module below it, shown by View reports (or at once when a check does not pass). */
  healthArea(id) { return /^(sensor|sensors|refuel)/.test(id) ? "sensors" : id === "plan" ? "plan" : /^(charger|pricing)/.test(id) ? "charger" : id === "preconditioning" ? "climate" : /^(notifications|recipients|delivery)/.test(id) ? "notify" : /^maint/.test(id) ? "maintenance" : "core"; }
  /* A contextual "View diagnostics" link: Health opens with the checks of that area brought into view (it stacks, so Back
     returns to the editor it came from). Diagnostics stay in Health; editors only link to them. */
  diagRow(area, sub) { return '<button type="button" class="ed-link ed-diag" data-act="diag:' + area + '">' + this.icon("mdi:heart-pulse", "lead") + '<span><strong>' + escape(this.t("View diagnostics")) + '</strong><small>' + escape(this.t(sub)) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>'; }
  diagLink(area) { return this.link("diag:" + area, this.t("View diagnostics"), "mdi:heart-pulse"); }
  openDiagnostics(area) {
    const known = { plan: ["plan"], charger: ["charger_limit", "pricing"], climate: ["preconditioning"], notify: ["notifications", "recipients", "delivery"] };
    const ids = [...new Set([...(this.data.health?.checks || []).map(check => String(check.id || "")).filter(id => this.healthArea(id) === area), ...(known[area] || [])])];
    return this.openSheet("diagnostics", { focus: ids.length ? ids : [area], area });
  }
  healthIssues() { const c = this.data.health?.counts || {}; return Number(c.error || 0) + Number(c.warning || 0); }
  /* P5 WS07: the Health categories are fixed (System, Sensors, Charging, Charge Plan, Climate, Notifications,
     Maintenance). Each shows the worst status of the backend checks in it; a category no check covers says so
     ("Not checked") instead of showing a made-up OK. */
  healthGroups() {
    const groups = [["core", "mdi:connection", "System"], ["sensors", "mdi:access-point", "Sensors"], ["charger", "mdi:ev-station", "Charging"], ["plan", "mdi:car-clock", "Charge Plan"], ["climate", "mdi:fan", "Climate"], ["notify", "mdi:bell-check-outline", "Notifications"], ["maintenance", "mdi:wrench-outline", "Maintenance"]];
    const area = id => this.healthArea(id);
    const rank = { error: 2, warning: 1, ok: 0, info: 0 };
    const out = groups.map(([key, icon, label]) => ({ key, icon, label, checks: [] }));
    for (const check of this.data.health?.checks || []) out.find(group => group.key === area(String(check.id || ""))).checks.push(check);
    /* A check that is fine only because nothing applies (maintenance tracking off, no item for this car) says so in the
       backend's `outcome`; show that word instead of a plain OK. Older backends send no outcome and keep OK. */
    const quiet = group => group.checks.length && group.checks.every(check => check.status === "ok" && (check.outcome === "disabled" || check.outcome === "not_applicable")) ? group.checks[0].outcome : "";
    return out.map(group => ({ ...group, status: group.checks.length ? quiet(group) || ["ok", "warning", "error"][Math.max(0, ...group.checks.map(check => rank[check.status] ?? 1))] : "none" }))
      /* an acknowledged outage is not resolved: its area says so instead of OK */
      .map(group => group.status === "ok" && group.checks.some(check => check.occurrence && check.dismissed) ? { ...group, status: "acknowledged" } : group);
  }
  healthHero() {
    const K = this.UI.kit, health = this.data.health;
    const run = K.go(this.t(this.healthRunning ? "Checking…" : "Check everything"), { icon: this.icon(this.healthRunning ? "mdi:progress-clock" : "mdi:play"), cls: "hz-run", attrs: { "data-act": "health:run", disabled: !!this.healthRunning, "aria-busy": this.healthRunning ? "true" : null } });
    /* No answer yet: the placeholder, with the check button so a failed or missing first load is never a dead end. */
    if (!health) return '<div class="hz dk"><div class="sk" style="height:220px"></div>' + run + '</div>';
    const checks = health.checks || [], total = checks.length, ok = checks.filter(check => check.status === "ok").length;
    const bad = Number(health.counts?.error || 0), warn = Number(health.counts?.warning || 0);
    /* Zero checks is "Not checked" (the same word as the header chip), never a manufactured "Healthy". */
    const tone = bad ? "bad" : warn ? "warn" : total ? "ok" : "off";
    const word = bad ? this.t("Problem found") : warn ? this.t("Needs attention") : total ? this.t("Healthy") : this.t("Not checked");
    const ring = '<div class="hz-ring" data-tone="' + tone + '">' + K.ring({ size: 214, from: 0, to: total ? ok / total : 0, tone: { ok: "health", off: "neutral" }[tone] || tone, icon: this.icon({ ok: "mdi:check-circle-outline", warn: "mdi:alert-outline", bad: "mdi:alert-circle-outline", off: "mdi:help-circle-outline" }[tone]), value: word, word: true, sub: total ? this.t("{0} of {1} checks passed", this.n(ok, 0), this.n(total, 0)) : "" }) + '</div>';
    /* The areas that a check covers, with its result, and the ones that no check has covered yet. */
    const badge = { acknowledged: "Acknowledged", ok: "OK", warning: "Warning", error: "Problem", none: "Not checked", disabled: "Off", not_applicable: "Not applicable" };
    const groups = this.healthGroups(), count = n => this.t(n === 1 ? "1 area" : "{0} areas", this.n(n, 0));
    const grid = (title, list) => list.length ? '<div class="dk-hl"><h3 class="dk-title">' + escape(this.t(title)) + '</h3><span class="dk-v">' + escape(count(list.length)) + '</span></div><ul class="hz-list">' + list.map(group => '<li data-status="' + group.status + '"><span class="hz-gi">' + this.icon(group.icon) + '</span><span class="hz-gl">' + escape(this.UI.kit.soft(this.t(group.label))) + '</span><span class="hz-b' + (group.status === "none" ? " dk-sr" : "") + '">' + escape(this.t(badge[group.status])) + '</span></li>').join("") + '</ul>' : "";
    return '<div class="hz dk">' + ring + '<div class="dk-card">' + grid("Checked", groups.filter(group => group.status !== "none")) + grid("Not checked yet", groups.filter(group => group.status === "none")) + run + '</div>'
      + K.list([
        K.row({ tag: "button", cls: "hz-btn", tone: "health", icon: this.icon("mdi:text-box-outline"), title: this.t("Reports"), sub: this.t("What each check found"), attrs: { "data-act": "health:reports", "aria-expanded": String(!!this.healthIssues()) }, end: K.chev(true) }),
        K.row({ tag: "button", cls: "hz-btn", tone: "health", icon: this.icon("mdi:content-copy"), title: this.t("Copy diagnostics"), sub: this.t("To send them to someone"), attrs: { "data-act": "health:copy" }, end: K.chev() }),
      ])
      + '<p class="dk-note hz-when" data-center role="status">' + escape(this.healthRunning ? this.t("Running all checks…") : Number(health.checked) ? this.t("Last checked {0}", this.dayTime(Number(health.checked) * 1000)) : "") + '</p></div>';
  }
  /* Area reports: the technical evidence that used to live only on the Classic feature pages, read on request with the
     same operations and drawn with the same renderers (notification activity, the preconditioning report). Each report
     only reads; nothing here sends a notification or a command. */
  healthAreasMarkup() {
    const areas = [
      ["notify", "mdi:bell-check-outline", "Notifications", "Delivery activity, accepted and failed sends, recipients"],
      ["charger", "mdi:ev-station", "Charging", "Charger limit status, last action, stop test and failures"],
      ["climate", "mdi:fan", "Climate", "Preconditioning operations, verification, retries and history"],
    ];
    const badge = { acknowledged: "Acknowledged", ok: "OK", warning: "Warning", error: "Problem", none: "Not checked", disabled: "Off", not_applicable: "Not applicable" }, groups = this.healthGroups();
    return '<section class="hz-areas dk" aria-label="' + escape(this.t("Area reports")) + '">' + this.UI.kit.label(this.t("Area reports")) + '<div class="dk-list">'
      + areas.map(([key, icon, title, sub]) => { const status = groups.find(group => group.key === key)?.status || "none"; return '<details class="hz-area" data-hz-area="' + key + '">' + this.UI.kit.row({ tag: "summary", tone: "health", icon: this.icon(icon), title: this.t(title), sub: this.t(sub), end: '<span class="hz-b hz-sb" data-status="' + status + '">' + escape(this.t(badge[status])) + '</span>' + this.UI.kit.chev(true) }) + '<div class="hz-area-body" data-hz-body></div></details>'; }).join("")
      + '</div><p class="dk-note">' + escape(this.t("The Charge Plan details and the sensor list are in the reports below.")) + '</p></section>';
  }
  bindHealthAreas(body, focus) {
    for (const node of body.querySelectorAll("details[data-hz-area]")) {
      node.addEventListener("toggle", () => { if (node.open && !node.dataset.loaded) { node.dataset.loaded = "1"; this.mountHealthArea(node.dataset.hzArea, node.querySelector("[data-hz-body]")); } });
      if (focus && focus === node.dataset.hzArea) node.open = true;
    }
  }
  healthShadow(box) {
    const href = this.page?.shadowRoot?.querySelector('link[rel=stylesheet]')?.href || "/deepal_companion/frontend/companion-panel.css" + new URL(import.meta.url).search;
    const root = box.attachShadow({ mode: "open" });
    root.innerHTML = '<link rel="stylesheet" href="' + escape(href) + '"><style>:host{display:block;min-width:0;background:transparent!important;padding:0!important;min-height:0!important;scrollbar-gutter:auto!important}[hidden]{display:none!important}.design-history{display:block;background:transparent}.design-history .activity-list{grid-template-columns:minmax(0,1fr)!important}</style>';
    this.UI?.slide?.(root);
    return root;
  }
  async mountHealthArea(area, box) {
    if (!box) return;
    /* Flat label/value rows with separators and a semantic status dot; short values share a two-column grid, a long value takes a row of its own. */
    const kv = rows => '<dl class="hz-kv">' + rows.filter(Boolean).map(([k, v, tone]) => { const text = String(v ?? "—"); return '<div class="hz-r' + (text.length > 34 ? ' wide' : '') + '"' + (tone ? ' data-tone="' + tone + '"' : '') + '><dt>' + escape(this.t(k)) + '</dt><dd>' + escape(text) + '</dd></div>'; }).join("") + '</dl>';
    const tech = (title, rows) => '<details class="hz-tech"><summary><span>' + escape(this.t(title)) + '</span>' + this.icon("mdi:chevron-down", "hz-chev") + '</summary>' + kv(rows) + '</details>';
    const when = sec => Number(sec) ? this.dateTime(Number(sec) * 1000) + " " + this.timeText(Number(sec) * 1000) : "—";
    box.innerHTML = '<div class="sk" style="height:90px"></div>';
    const sheet = this.sheetKind, alive = () => this.sheetOpen && this.sheetKind === sheet && box.isConnected;
    try {
      if (area === "notify") {
        const res = await this.req("notifications_get", {});
        if (!alive()) return;
        const value = res.value || {}, phones = this.phones(value), recipients = res.recipients || [];
        /* Accepted by Home Assistant and failed sends are counted from the loaded activity, with the same status rule as the Alert Center; "accepted" never claims the phone showed it. */
        const rows = res.activity?.rows || (res.history || []).slice(0, 5), failed = rows.filter(row => row.status === "error" || (row.deliveries || []).some(x => x.status === "error")).length;
        const accepted = rows.filter(row => row.status !== "test" && row.status !== "skipped" && row.status !== "quiet" && row.status !== "error" && !(row.deliveries || []).some(x => x.status === "error")).length;
        box.innerHTML = '<div class="hz-flat">' + kv([["Notifications", value.enabled ? this.t("On") : this.t("Off"), value.enabled ? "ok" : ""], ["Phones", phones.map(svc => recipients.find(row => row.svc === svc)?.name || svc).join(", ") || this.t("No phone selected"), phones.length ? "" : "warn"],
          ...phones.filter(svc => !recipients.some(row => row.svc === svc)).map(svc => ["Unavailable recipient", svc, "bad"]),
          ["Rules", this.t("{0} of {1} rules on", (value.rules || []).filter(rule => rule.enabled).length, (value.rules || []).length)],
          ["Accepted by Home Assistant", this.n(accepted, 0), ""], ["Failed sends", this.n(failed, 0), failed ? "bad" : ""]])
          + '<p class="hz-fn">' + escape(this.t("“Sent” means Home Assistant accepted the alert; it does not confirm that the phone received it. A failed send shows its error below.")) + '</p>'
          + '<button type="button" class="hz-link" data-act="open:alerts">' + this.icon("mdi:help-circle-outline", "lead") + '<span><strong>' + escape(this.t("Why isn’t an alert sending?")) + '</strong><small>' + escape(this.t("Open the alert in the Alert Center and choose “Why isn’t it sending?”")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button></div><div class="hz-embed"></div>';
        const holder = document.createElement("section"); holder.className = "design-history"; this.healthShadow(box.querySelector(".hz-embed")).append(holder);
        const { mountActivity } = await import("./notification-activity.js?v=2.3.0&rev=20261231-36");
        if (!alive()) return;
        const activity = mountActivity(holder, (op, data) => this.req(op, data), this.UI, (message, error) => this.page.status?.(message, error ? "error" : "success"), () => this.hass);
        activity.set(res.activity || { rows: (res.history || []).slice(0, 5), total: (res.history || []).length, has_more: false, readonly: true });
        holder.insertAdjacentHTML("beforeend", "<style>" + HZ_FLAT_ACTIVITY + "</style>"); /* after the activity's own styles: the same list, drawn flat inside the report */
        return;
      }
      if (area === "charger") {
        const c = await this.req("charger_limit_get", {});
        if (!alive()) return;
        const cfg = c.config || {}, test = c.test || {}, last = c.last;
        if (!cfg.enabled && !cfg.control) { box.innerHTML = '<p class="note">' + escape(this.t("No charger is set up for the Charger limit.")) + '</p>' + this.link("open:charger-setup", this.t("Charger setup"), "mdi:arrow-top-right"); return; }
        const unavailable = c.control?.state === "unavailable" || c.phase === "unavailable";
        box.innerHTML = '<div class="hz-flat">' + kv([["Charger availability", this.t(String(c.phase || "off").replace(/_/g, " ")), c.failed || unavailable ? (c.failed ? "bad" : "warn") : "ok"], ["Configured target", Number.isFinite(Number(c.target)) ? this.n(c.target, 0) + "%" : "—"],
          ["Charger", c.device || "—"], ["Stop control availability", c.control?.state ? c.control.state : "—", unavailable ? "warn" : c.control?.state ? "ok" : ""],
          ["Holding the charger", c.engaged ? this.t("Yes") : this.t("No")],
          c.failed ? ["Last failure", c.failed_reason || this.t("Failed"), "bad"] : null,
          last ? ["Last action", (last.title || last.kind || "") + " · " + when(last.time)] : null,
          test.last ? ["Stop test", (test.last.result || (test.last.finished ? this.t("Finished") : this.t("Running"))) + (test.last.took ? " · " + this.n(test.last.took, 0) + " s" : "") + (test.last.reason ? " · " + test.last.reason : ""), test.last.result === "ok" ? "ok" : test.last.result ? "warn" : ""] : ["Stop test", this.t("Not run")],
          test.block_text ? ["Stop test blocked", this.t(test.block_text), "warn"] : null])
          + tech("Technical details", [["Stop control entity", c.control?.name || c.control?.entity || "—"], c.control?.entity && c.control?.name ? ["Entity ID", c.control.entity] : null])
          + this.link("open:charger-setup", this.t("Charger setup"), "mdi:arrow-top-right") + '</div>';
        return;
      }
      if (area === "climate") {
        box.innerHTML = '<div class="hz-embed"></div>';
        const inner = document.createElement("div"); this.healthShadow(box.querySelector(".hz-embed")).append(inner);
        const module = await import("./companion-precondition.js?v=2.3.0&rev=20261231-36");
        if (!alive()) return;
        const UI = this.UI, handle = box.__handle = module.mountPrecondition(inner, { request: (op, data) => this.req(op, data), t: UI.t, loaderHtml: UI.loaderHtml, loaderCss: sheetLoaderCss(), mode: "diagnostics", admin: this.admin(), notify: (message, error) => this.page.status?.(message, error ? "error" : "success"), getHass: () => this.hass, onMore: null });
        (this.healthHandles ||= []).push(handle);
      }
    } catch (error) { if (alive()) box.innerHTML = '<p class="note" role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>'; }
  }
  /* The Health summary (ring, area list, buttons) is redrawn in place while the Health sheet is open; the open or closed
     state of the reports below it is kept. Called after Run checks and when the panel hands over a fresher answer. */
  repaintHealthHero() {
    if (!(this.sheetOpen && this.sheetKind === "diagnostics")) return;
    const box = this.shadowRoot.querySelector(".cc-sheet .sh-body"), hero = box?.querySelector(".hz"); if (!hero) return;
    const reports = box.querySelector('[data-act="health:reports"]'), open = reports?.getAttribute("aria-expanded");
    hero.outerHTML = this.healthHero(); if (open !== null && open !== undefined) box.querySelector('[data-act="health:reports"]')?.setAttribute("aria-expanded", open);
  }
  async healthAction(what, control) {
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"), holder = body?.querySelector(".canon");
    if (what === "reports" && holder) { holder.hidden = !holder.hidden; control.setAttribute("aria-expanded", String(!holder.hidden)); if (!holder.hidden) holder.scrollIntoView({ block: "start", behavior: "smooth" }); return; }
    if (what === "copy") { const copy = this.canonRoot?.querySelector(".health-copy"); if (copy) { copy.click(); const text = control.querySelector(".dk-x").firstChild; text.nodeValue = this.t("Copied"); setTimeout(() => { if (text.isConnected) text.nodeValue = this.t("Copy diagnostics"); }, 2000); } return; }
    /* Run checks: one fresh health_get (never the shared five-second answer), shown while it runs, never twice at once.
       The result goes to the summary, the reports below and the panel badge; the open area reports are read again and
       stay open; the sheet keeps its scroll position. Checks only read: nothing is saved and no command is sent. */
    if (what === "run") {
      if (this.healthRunning) return;
      this.healthRunning = true;
      const repaintHero = () => this.repaintHealthHero();
      repaintHero();
      let result = null, failure = null;
      try { result = await this.req("health_get", {}); }
      catch (error) { failure = error; }
      this.healthRunning = false;
      if (result) { this.data.health = result; try { this.page.setHealthResult?.(result); } catch (_) { /* badge only */ } }
      const here = this.sheetOpen && this.sheetKind === "diagnostics";
      if (here) {
        repaintHero();
        if (result) {
          try { this.sheetHandle?.show?.(result); } catch (_) { /* older module: its own refresh follows */ }
          for (const node of this.shadowRoot.querySelectorAll('.cc-sheet details[data-hz-area][data-loaded]')) {
            if (!node.open) { delete node.dataset.loaded; continue; }
            const old = node.querySelector("[data-hz-body]"), fresh = document.createElement("div"); fresh.className = old.className; fresh.setAttribute("data-hz-body", "");
            try { old.__handle?.destroy?.(); } catch (_) { /* best effort */ }
            old.replaceWith(fresh); this.mountHealthArea(node.dataset.hzArea, fresh);
          }
        }
      }
      this.paintHead();
      if (failure) this.page.status?.(this.UI?.tError?.(failure?.message) || failure?.message || String(failure), "error");
      else if (result) { const checks = result.checks || [], ok = checks.filter(check => check.status === "ok").length; this.page.status?.(this.t("Checks finished: {0} of {1} passed.", this.n(ok, 0), this.n(checks.length, 0)), "success"); }
    }
  }
  preState(data) { return canonicalPreconditionStatus(data); }
  chargerName() {
    const snapshot = this.data.charger;
    return snapshot?.device || snapshot?.control?.name || this.t("No charger configured");
  }

  /* ---------- Quick alerts ---------- */
  /* Representative existing rules, one per supported category, in a fixed order; a rule that this installation does not
     have (no fuel sensor, never compiled) is simply not offered here. Every rule stays reachable in the Alert Center. */
  quickRules(value) {
    const rules = value.rules || [];
    const has = id => rules.some(rule => (rule.preset || rule.id) === id);
    const picked = [];
    for (const group of QUICK_RULES) { const id = group.find(has); if (id) picked.push(id); }
    for (const id of QUICK_FALLBACK) { if (picked.length >= 6) break; if (has(id) && !picked.includes(id)) picked.push(id); }
    return picked.slice(0, 6);
  }
  notifyMarkup() {
    const data = this.data.notifications;
    const head = tools => this.head("mdi:bell-outline", this.t("Quick alerts"), "", tools);
    if (!this.admin() || this.errors.notifications) {
      const text = this.errors.notifications ? (this.UI?.tError?.(this.errors.notifications) || this.errors.notifications) : this.t("Only administrators can change notifications.");
      return '<section class="w w-notify">' + head("") + '<p class="note">' + escape(text) + '</p></section>';
    }
    if (!data) return '<section class="w w-notify">' + head("") + '<div class="sk" style="height:80px"></div><div class="sk" style="height:80px"></div></section>';
    const value = data.value || {};
    const ui = value.ui || {};
    const devices = this.phones(value).length;
    const busy = !!this.saving.notifications;
    const master = value.enabled === true;
    const quiet = ui.quiet || value.rules?.[0]?.quiet || {};
    const quietOn = quiet.on ?? quiet.enabled;
    const live = [value.live_charging, value.live_climate, value.live_open].filter(Boolean);
    const liveOn = live.filter(item => item.enabled === true).length;
    const ids = this.quickRules(value);
    /* Master off: the stored choices are shown, but not changed from here. No phone: nothing can be delivered yet. */
    const lock = busy || !master || !devices;
    const tiles = ids.map(id => {
      const meta = RULE_META[id] || { icon: "mdi:bell-outline", label: id, group: "Other alerts" };
      const rule = (value.rules || []).find(item => (item.preset || item.id) === id);
      const pref = ui.events?.[id]?.on ?? rule?.enabled ?? false;
      /* one row per tile: category-coloured icon, the name (wraps), its category, the switch; nothing is positioned on top */
      const g = { Charging: "charge", Security: "security", Tyres: "tyres", "Vehicle warnings": "warning", "Battery & range": "battery" }[meta.group] || "other";
      return '<div class="qa qat" data-on="' + (pref && master) + '" data-g="' + g + '"><span class="qat-ico">' + this.icon(meta.icon) + '</span><span class="qat-t"><strong>' + escape(this.t(meta.label)) + '</strong><small>' + escape(this.t(meta.group)) + '</small></span>' + this.switchMarkup("rule:" + id, this.t(meta.label), pref, lock) + '</div>';
    }).join("");
    return '<section class="w w-notify">' + head(this.switchMarkup("notif-master", this.t("Notifications"), master, busy))
      + (this.notices.notifications ? '<div class="banner" data-tone="bad">' + this.icon("mdi:alert-outline") + '<span>' + escape(this.notices.notifications) + '</span></div>' : "")
      + (!devices ? '<div class="banner" data-tone="info">' + this.icon("mdi:cellphone-off") + '<span>' + escape(this.t("Choose a phone to receive alerts")) + '</span></div>' : !master ? '<p class="note">' + escape(this.t("Notifications are off. Your rule choices are kept.")) + '</p>' : "")
      + '<div class="qa-grid">' + tiles + '</div>'
      + '<button type="button" class="line line-btn" data-act="open:quiet">' + this.icon("mdi:weather-night", "lead") + '<span>' + escape(quietOn ? (quiet.from || "?") + " – " + (quiet.to || "?") + " · " + this.t(quiet.mode === "skip" ? "No notification" : "Silent") : this.t("Quiet hours") + " · " + this.t("Off")) + '</span>' + this.icon("mdi:chevron-right", "sh-ico") + '</button>'
      + '<div class="foot">' + this.shortLink("open:alerts", this.t("See all"), this.t("All alerts")) + '<button type="button" class="lnk lnk-quiet" data-act="open:live" aria-label="' + escape(this.t("Live: {0} of {1} on", liveOn, live.length || 3) + " · " + this.t("Live notifications")) + '"><span>' + escape(this.t("Live: {0} of {1} on", liveOn, live.length || 3)) + '</span>' + this.icon("mdi:chevron-right") + '</button></div>'
      + '<p class="note">' + escape(devices === 1 ? this.t("{0} phone selected", 1) : this.t("{0} phones selected", devices)) + '</p>'
      + '</section>';
  }

  /* ---------- Recent activity ---------- */
  activityGroups(data, limit = 3) {
    const rows = data.rows || [];
    const bySession = new Map();
    for (const row of rows) if (row.session) { if (!bySession.has(row.session)) bySession.set(row.session, []); bySession.get(row.session).push(row); }
    const t = (key, ...args) => this.t(key, ...args), F = window.__DEEPAL_COMPANION_UI.format(this.hass), format = { hm: ms => this.timeText(ms), numberLocale: F.numberLocale, num: (v, d, min) => F.num(v, d, min), money: (v, c) => { const code = String(c || this.currency() || ""); try { return new Intl.NumberFormat(F.numberLocale, { style: "currency", currency: code }).format(v); } catch (_) { return new Intl.NumberFormat(F.numberLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v) + (code ? " " + code : ""); } } };
    const groups = [], seen = new Set();
    for (const row of rows) {
      if (row.session) {
        if (seen.has(row.session)) continue;
        seen.add(row.session);
        groups.push(carLogGroup(bySession.get(row.session), { t, format }));
      } else groups.push(carLogGroup([row], { t, format }));
      if (groups.length >= limit) break;
    }
    return groups;
  }
  /* BF-22A: Charging Sessions. All-time energy, cost and count (the backend's totals, never the period's), the newest charge
     with its battery progression, and the ways into the complete sessions page and the battery & petrol history. */
  sessionsMarkup() {
    const all = this.data.charging, latest = this.data.latest?.rows?.[0] || null;
    const head = this.head("mdi:ev-station", this.t("Charging Sessions"), this.t("All time"));
    if (!all && !this.errors.charging) return '<section class="w w-sess">' + head + '<div class="sk" style="height:56px"></div><div class="sk" style="height:64px"></div></section>';
    const estimated = Number(all?.battery_estimated) > 0 || Number(all?.energy_sources?.charger_estimated?.sessions) > 0 || Number(all?.energy_sources?.battery_side?.sessions) > 0;
    const hasEnergy = !!all && Number.isFinite(Number(all.energy)), energy = hasEnergy ? (estimated ? "≈ " : "") + this.n(all.energy, 1) : "–";
    const cost = !all ? "–" : !Number(all.priced) ? "—" : (Number(all.unpriced) ? "≥ " : "") + this.approx(all.cost_estimated, this.money(all.cost, this.currency()));
    const stat = (label, value, title = "", unit = "") => '<div class="ss-stat"' + (title ? ' title="' + escape(title) + '"' : '') + '><span>' + escape(this.t(label)) + '</span><b><span class="ss-n">' + escape(value) + '</span>' + (unit ? ' <small>' + escape(unit) + '</small>' : '') + '</b></div>';
    const stats = '<div class="ss-stats">' + stat("Energy", energy, estimated ? this.t("Includes estimated energy") : "", hasEnergy ? "kWh" : "") + stat("Cost", cost, Number(all?.unpriced) ? this.t(Number(all.unpriced) === 1 ? "{0} charge has no price" : "{0} charges have no price", all.unpriced) : "") + stat("Sessions", all ? this.n(all.total, 0) : "–") + '</div>';
    let last = '<div class="empty">' + this.icon("mdi:ev-station") + '<span>' + escape(this.t("No charging sessions available yet.")) + '</span></div>';
    if (latest) {
      const pricing = latest.pricing || {}, free = pricing.free === true, priced = this.isAmount(pricing.cost), kwh = pricing.energy ?? latest.kwh;
      const from = Number.isFinite(Number(latest.from)) && latest.from !== null ? Math.max(0, Math.min(100, Number(latest.from))) : null, to = Number.isFinite(Number(latest.to)) && latest.to !== null ? Math.max(0, Math.min(100, Number(latest.to))) : null;
      const type = typeof latest.dc === "boolean" ? (latest.dc ? "DC" : "AC") : "";
      const place = latest.assignment?.profile?.name || "";
      const price = latest.live ? this.t("Charging now") : free ? this.t("Free charging") : priced ? this.approx(pricing.cost_estimated, this.money(pricing.cost, this.currency())) : this.t("Not priced");
      const bar = from !== null && to !== null ? '<div class="ss-soc" role="img" aria-label="' + escape(this.t("Battery {0} % to {1} %", this.n(from, 0), this.n(to, 0))) + '"><i class="ss-from" style="width:' + from + '%"></i><i class="ss-add" style="left:' + from + '%;width:' + Math.max(0, to - from) + '%"></i></div><div class="ss-socl"><span>' + escape(this.n(from, 0)) + ' %</span><span>' + escape(this.n(to, 0)) + ' %</span></div>' : '<p class="note">' + escape(this.t("Battery levels were not recorded for this charge.")) + '</p>';
      last = '<div class="ss-last"><div class="ss-lh"><span class="eyebrow">' + escape(this.t("Latest session")) + '</span>' + (type ? '<span class="chip">' + type + '</span>' : '') + '</div>'
        + '<div class="ss-lrow"><div><strong>' + escape(this.when(latest.s) || "–") + '</strong>' + (place ? '<small>' + escape(place) + '</small>' : '') + '</div><div class="ss-lnum"><b>' + escape(Number.isFinite(Number(kwh)) ? this.n(kwh, 1) + " kWh" : "–") + '</b><small data-state="' + (latest.live ? "live" : free ? "free" : priced ? "paid" : "unpriced") + '">' + escape(price) + '</small></div></div>' + bar + '</div>';
    }
    return '<section class="w w-sess">' + head + this.errorMarkup("charging") + stats + last
      + '<div class="foot">' + this.link("open:battery-history", this.t("Battery history"), "mdi:chart-line") + this.shortLink("open:sessions", this.t("See all"), this.t("All sessions")) + '</div></section>';
  }
  activityMarkup() {
    const data = this.data.activity;
    const head = this.head("mdi:history", this.t("Recent activity"), this.t("Last 7 days"));
    if (!data) return '<section class="w w-activity">' + head + '<div class="sk" style="height:8px"></div><div class="sk" style="height:52px"></div><div class="sk" style="height:52px"></div></section>';
    const counts = data.counts || {};
    const groups = data.ready === false ? [] : this.activityGroups(data, 3);
    return '<section class="w w-activity">' + head
      + this.errorMarkup("activity")
      + this.distribution(counts)
      + (groups.length
        ? '<div class="ev">' + groups.map(group => {
          /* the group's own time (a range for a whole charge); an unformattable time is omitted, never invented */
          const stamp = group.when && !/^[–\s]*$/.test(group.when) ? group.when : this.timeText(group.last * 1000);
          const day = this.pastDay(group.last * 1000); /* a time alone would read as today */
          const sub = group.badge && group.sub ? group.badge : group.sub || group.badge || "";
          return '<div class="ev-row"><span class="ev-ico" data-cat="' + escape(group.cat) + '" style="--tone:' + escape(group.tone) + '">' + this.icon(group.icon) + '</span><div class="ev-txt"><strong>' + escape(group.head) + '</strong>'
            + (sub ? '<small>' + escape(sub) + '</small>' : '') + '</div>'
            + (stamp ? '<time class="ev-stamp">' + escape(stamp) + (day ? '<small>' + escape(day) + '</small>' : '') + '</time>' : '') + '</div>';
        }).join("") + '</div>'
        : '<div class="empty">' + this.icon("mdi:timeline-clock-outline") + '<span>' + escape(this.t("Nothing recorded in these 7 days.")) + '</span></div>')
      + '<div class="foot"><span class="note">' + escape(this.t("Grouped events")) + '</span>' + this.link("open:activity", this.t("Timeline")) + '</div>'
      + '</section>';
  }
  distribution(counts) {
    const cats = [["security", "Security", "var(--ds-info,121,173,255)"], ["charging", "Charging", "var(--ds-ok,52,211,153)"], ["others", "Others", "var(--ds-warn,250,204,21)"]];
    const total = cats.reduce((sum, [key]) => sum + Number(counts[key] || 0), 0);
    const bar = total ? cats.filter(([key]) => Number(counts[key] || 0)).map(([key, , colour]) => '<i style="width:' + ((Number(counts[key]) / total) * 100).toFixed(1) + '%;background:rgb(' + colour + ')"></i>').join("") : "";
    return '<div class="dist" aria-hidden="true">' + bar + '</div><div class="dist-key">'
      + cats.map(([key, label, colour]) => '<span><i style="background:rgb(' + colour + ')"></i>' + escape(this.t(label)) + ' ' + this.n(counts[key] || 0, 0) + '</span>').join("") + '</div>';
  }

  /* ---------- Maintenance ---------- */
  maintMarkup() {
    const data = this.data.maintenance;
    const head = this.icon("mdi:wrench-outline");
    if (this.errors.maintenance) return '<section class="w w-maint"><div class="w-head"><div class="w-id"><span class="w-ico">' + head + '</span><div class="w-title"><h3>' + escape(this.t("Maintenance")) + '</h3></div></div></div>' + this.errorMarkup("maintenance") + '</section>';
    if (!data) return '<section class="w w-maint"><div class="sk" style="height:40px"></div></section>';
    const summary = data.summary || {};
    const counts = data.counts || summary.counts || {};
    const status = data.enabled === false ? "disabled" : summary.status || "setup_required";
    const tone = STATUS_TONE[status] || "off";
    const km = summary.remaining_km;
    const hasKm = km !== null && km !== undefined && Number.isFinite(Number(km));
    const due = summary.due_km !== null && summary.due_km !== undefined && Number.isFinite(Number(summary.due_km)) ? this.t("Due at {0} km", this.n(summary.due_km * this.U.k, 0)) : "";
    const overdue = Number(counts.overdue || 0), soon = Number(counts.due_soon || 0) + Number(counts.due || 0);
    const metric = (value, label) => '<div class="mt"><b>' + escape(value) + '</b><small>' + escape(label) + '</small></div>';
    return '<section class="w w-maint" data-tone="' + (tone === "bad" ? "bad" : tone === "warn" ? "warn" : "") + '">'
      + '<div class="w-head"><div class="w-id"><span class="w-ico">' + head + '</span><div class="w-title"><h3>' + escape(summary.name ? this.t(summary.name) : this.t("Maintenance")) + '</h3><p>' + escape(this.t("Maintenance")) + '</p></div></div><span class="chip" data-tone="' + tone + '">' + escape(this.t(STATUS_TEXT[status] || status)) + '</span></div>'
      + (status === "disabled" ? '<p class="note">' + escape(this.t("Maintenance is disabled")) + '</p>'
        : '<div class="mts">' + (hasKm ? metric(Number(km) < 0 ? this.t("{0} km over", this.n(-Number(km) * this.U.k, 0)) : this.n(km * this.U.k, 0) + " " + this.U.d, [this.t("Distance remaining"), due].filter(Boolean).join(" · ")) : due ? metric(due, this.t("Distance")) : "")
          + metric(this.t("{0} overdue", this.n(overdue, 0)), soon ? this.t("{0} due soon", this.n(soon, 0)) : summary.attention ? this.t("{0} more items need attention", summary.attention) : this.t("Nothing else due")) + '</div>')
      + '<div class="foot">' + this.shortLink("open:maintenance", this.t("Details"), this.t("Service details")) + (this.admin() && status !== "disabled" ? this.link("open:record", this.t("Record Service"), "mdi:plus") : "") + '</div>'
      + '</section>';
  }
  row(label, value, note) {
    return '<div class="row"><span class="rw-lab">' + escape(label) + (note ? '<small>' + escape(note) + '</small>' : '') + '</span><span class="rw-val">' + escape(value ?? "–") + '</span></div>';
  }
  toggleRow(key, label, note, checked, disabled) {
    return '<div class="row"><span class="rw-lab">' + escape(label) + (note ? '<small>' + escape(note) + '</small>' : '') + '</span>' + this.switchMarkup(key, label, checked, disabled) + '</div>';
  }

  /* The selected phones exactly as the Alert Center reads them: the stored choice, else the phones of the stored rules. */
  phones(value) { return Array.isArray(value?.ui?.devices) ? value.ui.devices : [...new Set((value?.rules || []).flatMap(rule => rule.devices || []))]; }

  /* ---------- settings ---------- */
  settingsMarkup() {
    const pre = this.data.precondition?.config?.battery;
    const categories = [
      ["card", "mdi:card-text-outline", "Card & appearance", "Layout, controls and preview", "open:card", ""],
      ["location-setup", "mdi:map-marker-radius", "Map & Trips", "Turn it on, choose the tracker and the map", "open:location-setup", this.UI?.location?.enabled?.(this.page?.config) ? this.t("Active") : this.t("Off")],
      ["charger", "mdi:ev-plug-type2", "Charger setup", "Device mapping and safety", "open:charger-setup", this.chargerName()],
      ["tariffs", "mdi:ev-station", "Charging profiles & tariffs", "Locations and prices", "open:tariffs", ""],
      ["alerts", "mdi:bell-outline", "Alert Center", "Rules, recipients, live notifications and quiet hours", "open:alerts", ""],
      ["protection", "mdi:shield-check-outline", "Automation protection", "Battery and retry policies", "open:protection", pre ? (pre.enabled ? this.t("Active") : this.t("Off")) : ""],
      ["comfort", "mdi:car-seat-heater", "Comfort defaults", "Temperature, duration, seats and steering wheel", "open:comfort", ""],
      ["maintenance", "mdi:wrench-outline", "Maintenance setup", "Intervals and reminders", "open:maintenance", this.data.maintenance?.enabled === false ? this.t("Disabled") : ""],
      ["data", "mdi:database-outline", "Data management", "History and backups", "open:data", ""],
      ["app", "mdi:tune-variant", "App", "Data update rate, card page and sidebar", "open:app", ""],
    ];
    const quick = [["mdi:bell-outline", "Alerts", "open:alerts"], ["mdi:map-marker-radius", "Map & Trips", "open:location-setup"], ["mdi:calendar-clock", "Schedules", "open:schedules"], ["mdi:power-plug-outline", "Charge target", "open:charge"], ["mdi:clock-outline", "Charge plan", "open:plan"]];
    this.settingsIndex = categories;
    const query = this.settingsQuery || "";
    return '<section class="w st-quick"><div class="st-top"><h3>' + escape(this.t("Quick access")) + '</h3><label class="st-search">' + this.icon("mdi:magnify") + '<input type="search" data-st-search data-focus-key="st-search" placeholder="' + escape(this.t("Search settings")) + '" aria-label="' + escape(this.t("Search settings")) + '" value="' + escape(query) + '" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"><button type="button" class="st-clear" data-st-clear aria-label="' + escape(this.t("Clear search")) + '"' + (query ? '' : ' hidden') + '>' + this.icon("mdi:close-circle") + '</button></label></div><div class="qchips">'
      + quick.map(([icon, title, action]) => '<button type="button" class="qchip" data-act="' + action + '"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon><span>' + escape(this.t(title)) + '</span></button>').join("")
      + '</div></section><div class="st-found" aria-live="polite">' + this.settingsResults(query) + '</div>'
      + '<p class="st-foot">' + (this.admin() ? '<button type="button" class="ghost" data-act="add-dashboard">' + this.icon("mdi:plus") + '<span>' + escape(this.t("Add to dashboard")) + '</span></button>' : '') + '<a class="ghost" href="https://ko-fi.com/leftk" target="_blank" rel="noopener noreferrer" aria-label="' + escape(this.t("Support Lefteris on Ko-fi (opens in a new tab)")) + '">' + escape(this.t("Support me on Ko-fi")) + '</a></p>';
  }
  /* Settings search: one registry (settings-search.js) of the destinations, every Card & appearance setting (read from the
     Studio editor's own markup) and the settings nested in the other workspaces. Results are ranked: an exact name first,
     then a name that contains the word, keywords and synonyms, the path, and last the description. A result opens the same
     canonical editor as its category, then scrolls to the setting and marks it for a moment. */
  settingsEntries() {
    const pre = this.settingsIndex || [];
    const extra = [
      ["quiet", "mdi:weather-night", "Quiet hours", "Alerts wait until these hours end", "open:quiet", ""],
      ["schedules", "mdi:fan", "Preconditioning", "Warm or cool the car before you drive", "open:schedules", ""],
      ["charge", "mdi:ev-plug-type2", "Charge target", "Target for the card and the Charger limit", "open:charge", ""],
      ["plan", "mdi:clock-outline", "Charge Plan", "Scheduled charging (vehicle)", "open:plan", ""],
      ["energy", "mdi:lightning-bolt", "Energy", "Charging, costs and session history", "open:energy", ""],
      ["activity", "mdi:history", "Car logs", "Vehicle activity timeline", "open:activity", ""],
      ["location", "mdi:map", "Map & Trips", "Where the car is now, and its trips", "open:location", ""],
      ["fuel", "mdi:gas-station-outline", "Fuel & Refuelling", "Refuelling, costs and consumption", "open:fuel", ""],
      ["sessions", "mdi:ev-station", "Charging Sessions", "All charges, prices and costs", "open:sessions", ""],
      ["battery-history", "mdi:chart-line", "Battery history", "Battery level and activity over time", "open:battery-history", ""],
    ].concat(this.admin() ? [["record", "mdi:plus", "Record Service", "Service, history and configuration", "open:record", ""]] : []);
    return pre.concat(extra);
  }
  /* The registry is built on the first search and kept until the language, the vehicle type, the permissions or the card
     settings change (the Studio entries follow the vehicle type exactly as the editor does). */
  searchRegistry() {
    const UI = this.UI, hasFuel = this.data.fuel !== undefined && this.data.fuel?.available !== false;
    const config = this.page?.config || {}, stamp = [UI?.lang?.() || "", this.admin(), hasFuel, JSON.stringify(config)].join("|");
    if (this._registry && this._registryStamp === stamp) return this._registry;
    let studio = [];
    try {
      const editor = document.createElement(UI.settingsTag);
      editor.mode = "app"; /* as the Studio draws it */ editor._hass = this.hass; editor._cfg = UI.normalize(config);
      studio = editor.catalog(editor._cfg);
    } catch (error) { studio = []; this.searchError = String(error?.stack || error).slice(0, 600); }
    this._registryStamp = stamp;
    return (this._registry = buildRegistry({ dest: this.settingsEntries(), studio, admin: this.admin(), fuel: hasFuel, t: key => this.t(key) }));
  }
  settingsResults(query) {
    const card = (entry, path) => {
      const title = this.t(entry.title), text = entry.text ? this.t(entry.text) : "";
      return '<button type="button" class="cat" data-act="' + entry.act + '" data-cat="' + escape(entry.id) + '" data-sr="' + escape(entry.id) + '"><span class="cat-ico"><ha-icon icon="' + escape(entry.icon) + '" aria-hidden="true"></ha-icon></span><span class="cat-text"><b>' + escape(title) + '</b>'
        + (text ? '<small>' + escape(text) + '</small>' : '') + (path ? '<small class="cat-path">' + escape(path) + '</small>' : '') + '</span><ha-icon class="cat-go" icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>';
    };
    const words = foldText(query).split(/\s+/).filter(Boolean);
    if (!words.length) {
      const byId = new Map((this.settingsIndex || []).map(row => [row[0], row]));
      const tile = ([id, icon, title, text, action, status]) =>
        '<button type="button" class="cat" data-act="' + action + '" data-cat="' + id + '"><span class="cat-ico"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon></span><span class="cat-text"><b>' + escape(this.t(title)) + '</b><small>' + escape(this.t(text)) + '</small></span>'
        + (status ? '<em>' + escape(status) + '</em>' : '') + '<ha-icon class="cat-go" icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>';
      return SETTINGS_GROUPS.map(([name, ids]) => '<section class="cat-group"><h3>' + escape(this.t(name)) + '</h3><div class="cat-grid" data-n="' + ids.length + '">' + ids.map(id => tile(byId.get(id))).join("") + '</div></section>').join("");
    }
    const registry = this.searchRegistry();
    this.searchById = new Map(registry.map(entry => [entry.id, entry]));
    const hits = searchRegistry(registry, query, key => this.t(key)).slice(0, 60);
    if (!hits.length) return '<p class="st-count" role="status">' + escape(this.t("0 results")) + '</p><div class="empty st-empty">' + this.icon("mdi:magnify-close") + '<p>' + escape(this.t("No settings match “{0}”.", query)) + '</p></div>';
    return '<p class="st-count" role="status">' + escape(hits.length === 1 ? this.t("1 result") : this.t("{0} results", this.n(hits.length, 0))) + '</p><div class="cat-grid st-list">'
      + hits.map(entry => card(entry, entry.kind === "workspace" ? "" : entry.path.map(part => this.t(part)).join(" › "))).join("") + '</div>';
  }
  onSettingsSearch(input) {
    this.settingsQuery = input.value;
    const box = this.shadowRoot.querySelector(".st-found"); if (box) box.innerHTML = this.settingsResults(this.settingsQuery);
    const clear = this.shadowRoot.querySelector("[data-st-clear]"); if (clear) clear.hidden = !this.settingsQuery;
  }
  clearSettingsSearch() {
    const input = this.shadowRoot.querySelector("[data-st-search]"); if (!input) return;
    input.value = ""; this.onSettingsSearch(input); input.focus({ preventScroll: true });
  }
  /* Keys of the search field and its results: Escape clears, Arrow Down enters the results, Arrow Up/Down move through
     them (Up from the first returns to the field), Enter in the field opens the best result. */
  onSettingsSearchKey(event) {
    const input = this.shadowRoot.querySelector("[data-st-search]"); if (!input) return false;
    const list = [...this.shadowRoot.querySelectorAll(".st-found .cat")], onInput = event.target === input, at = list.indexOf(event.target.closest?.(".cat"));
    if (!onInput && at < 0) return false;
    if (event.key === "Escape" && onInput && input.value) { event.preventDefault(); event.stopPropagation(); this.clearSettingsSearch(); return true; }
    if (event.key === "ArrowDown") { const next = list[onInput ? 0 : at + 1]; if (next) { event.preventDefault(); next.focus(); } return true; }
    if (event.key === "ArrowUp" && !onInput) { event.preventDefault(); (list[at - 1] || input).focus(); return true; }
    if (event.key === "Enter" && onInput && input.value.trim() && list[0]) { event.preventDefault(); list[0].click(); return true; }
    return false;
  }
  /* After a result opened its workspace: Card & appearance reveals the tab, section and row; another workspace scrolls to
     the label named by the entry. Waits briefly for a workspace that draws after it opened. */
  async revealPending() {
    const entry = this.pendingReveal; this.pendingReveal = null;
    if (!entry || (!entry.focus && !entry.find)) return;
    if (entry.focus) { const widget = this.sheetHandle?.widget; if (widget?.reveal) widget.reveal(entry.focus); return; }
    const wants = [entry.find].flat().map(label => [foldText(this.t(label)), foldText(label)].filter(Boolean)), calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const roots = () => { const out = [], walk = node => { out.push(node); node.querySelectorAll?.("*").forEach(el => { if (el.shadowRoot) walk(el.shadowRoot); }); }; const sheet = this.shadowRoot.querySelector(".cc-sheet"); if (sheet) walk(sheet); return out; };
    const shown = el => el.getClientRects().length > 0;
    /* the elements that carry the label, those on screen first; a step's own number ("2. ") is not part of its label */
    const matches = want => {
      const out = [];
      for (const root of roots()) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = foldText(node.nodeValue).replace(/\s+/g, " ").trim().replace(/^\d+\. /, "");
          if (text && node.parentElement && want.some(item => text === item || text.startsWith(item))) out.push(node.parentElement);
        }
      }
      return out.sort((a, b) => shown(b) - shown(a));
    };
    const mark = el => {
      el.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      if (el.animate && !calm) el.animate([{ boxShadow: "0 0 0 2px var(--cc-ac)", background: "rgba(var(--cc-ac-rgb),.14)" }, { boxShadow: "0 0 0 2px var(--cc-ac)", background: "rgba(var(--cc-ac-rgb),.14)", offset: .7 }, { boxShadow: "0 0 0 0 transparent", background: "transparent" }], { duration: 2400 });
      else el.animate?.([{ outline: "2px solid var(--cc-ac)" }, { outline: "2px solid var(--cc-ac)" }], { duration: 2400 });
    };
    let hidden = 0;
    for (let attempt = 0; attempt < 24 && this.sheetOpen; attempt++) {
      if (entry.fold) this.shadowRoot.querySelector('.cc-sheet [data-act="' + entry.fold + '"][aria-expanded="false"]')?.click();
      const label = wants.map(want => matches(want)[0]).filter(Boolean).sort((a, b) => shown(b) - shown(a))[0];
      if (label) {
        for (let box = label.closest("details"); box; box = box.parentElement?.closest("details")) box.open = true;
        /* a closed step: its own button opens it, whether the label is that button's text or stands inside the step */
        const shut = shown(label) ? null : label.closest("[hidden]"), root = label.getRootNode();
        const head = shut ? (shut.id ? root.querySelector('[aria-controls="' + shut.id + '"]') : null) : label.closest('button[aria-controls][aria-expanded="false"]');
        if (head && !head.disabled && head.getAttribute("aria-expanded") === "false") { head.click(); if (shut) continue; }
        let el = label;
        if (!shown(label)) {
          /* not offered yet (nothing chosen before it): mark the step it belongs to, once the window had time to draw */
          if (++hidden < 5) { await new Promise(resolve => setTimeout(resolve, 100)); continue; }
          el = head || label; while (el && !shown(el)) el = el.parentElement;
          if (!el) return;
        }
        return mark(el.closest("label,.row,.dk-row,.cl-row,.opt,.field,.f,.box,.cat,section,details,li") || el);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }

  /* ---------- overlay host ---------- */
  sheetSpec(kind) {
    /* title, size, mount, icon, subtitle, product tone */
    const modules = {
      alerts: ["Alert Center", "wide", null, "mdi:bell-outline", "Rules, delivery and quiet hours", "security"],
      schedules: ["Preconditioning", "standard", null, "mdi:fan", "Sent to the car only with Start", "climate"],
      "schedule-edit": ["Schedule", "task", null, "mdi:calendar-clock", "Preconditioning (climate & comfort)", "climate"],
      protection: ["Automation Protection", "compact", null, "mdi:shield-check-outline", "Battery protection and advanced retry rules", "charge"],
      quiet: ["Quiet hours", "compact", null, "mdi:weather-night", "Alerts wait until these hours end", "security"],
      comfort: ["Comfort defaults", "standard", null, "mdi:car-seat-heater", "For Start and for new schedules", "climate"],
      charge: ["Charge target", "standard", null, "mdi:ev-plug-type2", "Target for the card and the Charger limit", "charge"],
      "charger-setup": ["Charger Setup", "task", async body => (await import("./companion-charger.js?v=2.3.0&rev=20261231-36")).mountCharger(this.page, body), "mdi:ev-station", "Charger, sensors and stop control", "charge"],
      maintenance: ["Maintenance", "task", async (body, options = {}) => (await import("./companion-maintenance.js?v=2.3.0&rev=20261231-36")).mountMaintenance(this.page, body, { embedded: true, open: kind => this.open(kind), head: over => this.sheetHead(over), view: options.record ? "record" : options.fresh ? "new" : options.view }), "mdi:wrench-outline", "Service, history and configuration", "service"],
      activity: ["Car logs", "wide", async body => (await import("./companion-car-log.js?v=2.3.0&rev=20261231-36")).mountCarLog(this.page, body), "mdi:timer-outline", "Vehicle activity timeline", "security"],
      diagnostics: ["Health", "task", async (body, options = {}) => (await import("./companion-health.js?v=2.3.0&rev=20261231-36")).mountHealth(this.page, body, { focus: options.focus }), "mdi:heart-pulse", "System checks, diagnostics and reports", "health"],
      energy: ["Energy", "full", null, "mdi:lightning-bolt", "Charging, costs and session history", "charge"],
      fuel: ["Fuel & Refuelling", "full", null, "mdi:gas-station-outline", "Refuelling, costs and consumption", "neutral"],
      plan: ["Charge Plan", "standard", null, "mdi:clock-outline", "Scheduled charging (vehicle)", "charge"],
      attention: ["Needs attention", "standard", null, "mdi:alert-outline", "Issues that need your attention", "attention"],
      /* The panel's own location and price editor and its data operations, shared with the Classic pages. */
      tariffs: ["Charging profiles & tariffs", "task", async body => {
        const manager = await this.page.mountChargingProfiles(body, { onSaved: () => this.page.status?.(this.t("Saved"), "success"), onCanceled: () => this.page.status?.(this.t("Changes canceled"), "success"), alive: () => this.sheetOpen && this.sheetKind === "tariffs" });
        const page = this.page;
        return { get dirty() { return !!manager?.dirty; }, destroy() { if (page.costs === manager) page.costs = null; } };
      }, "mdi:ev-station", "Locations, prices and tariffs", "charge"],
      data: ["Data management", "task", async body => this.page.mountDataManagement(body), "mdi:database-outline", "Export, backups, imports and deleted charges", "neutral"],
      /* BF-22: the complete Charging Sessions page and its Battery & petrol history (the Classic page's own code, shared). */
      "battery-history": ["Battery history", "full", async body => {
        const work = this.page.mountSessionsWorkspace(body, { section: "history" });
        await work.ready;
        return { get dirty() { return false; }, get host() { return work.host; }, destroy: () => work.destroy() };
      }, "mdi:chart-line", "Battery level and activity over time", "charge"],
      sessions: ["Charging Sessions", "full", async body => {
        const page = this.page;
        const work = page.mountSessionsWorkspace(body, { ...(this.sessionsState || {}) });
        await work.ready;
        /* The open workspace is reachable from the panel, so other parts of the app (and the browser tests) read the same
           live rows and charts the sheet is showing instead of a second copy. */
        page.sessionsHost = work.host;
        return { get dirty() { return work.dirty; }, get host() { return work.host; }, flush: () => work.flush(), destroy: () => { this.sessionsState = work.state(); if (page.sessionsHost === work.host) page.sessionsHost = null; work.destroy(); } };
      }, "mdi:ev-station", "All charges, prices and costs", "charge"],
      /* Card & Appearance Studio: the panel's canonical settings widget, its save path (config_patch through panel.patch)
         and the real card as a read-only preview, without the Classic page. A profile switch re-renders the panel;
         the studio asks to be reopened on the new profile. */
      card: ["Card & appearance", "full", async body => {
        const studio = this.page.mountCardStudio(body, { onProfile: () => { this.resume = { kind: "card", at: Date.now() }; } });
        return { get dirty() { return false; }, widget: studio.widget, preview: studio.preview, destroy: () => studio.destroy() };
      }, "mdi:card-text-outline", "Layout, controls and preview", "neutral"],
      /* The settings of the whole integration: the same settings widget, showing only its app sections. */
      app: ["App", "task", async body => {
        const UI = this.UI, widget = document.createElement(UI.settingsTag), box = document.createElement("section");
        widget.mode = "system"; widget.hass = this.hass; widget.cfg = UI.normalize(this.page?.config || {});
        box.className = "app-settings-editor"; box.append(widget); body.append(box);
        return { get dirty() { return false; }, widget, destroy: () => box.remove() };
      }, "mdi:tune-variant", "Data update rate, card page and sidebar", "neutral"],
      /* Map & Trips: the card's own window, mounted here without its own header (the sheet has one). */
      location: ["Map & Trips", "standard", async (body) => this.UI?.location?.mount(body, { hass: () => this.hass, config: () => this.page?.config || {}, vehicle: () => this.vehicleName(), vehicleId: () => this.owner().vehicle_id || "",
        request: (op, data) => this.req(op, data), toast: (text, kind) => this.page?.status?.(text, kind), head: (over) => { if (this.sheetOpen && this.sheetKind === "location") this.sheetHead(over); } }) || null, "mdi:map-marker-radius", "Where the car is now, and its trips", "neutral"],
    };
    const spec = modules[kind];
    if (!spec) return null;
    return { title: spec[0], size: spec[1], mount: spec[2], icon: spec[3], subtitle: spec[4], tone: spec[5], kind };
  }
  /* The sheet header: back (when a parent sheet or a module editor waits), the tone icon tile, title and subtitle, close.
     A module editor can take the header over (title, subtitle, icon and a Back that returns to the module); null restores. */
  /* Car logs names the car it belongs to; every other window keeps its own line. */
  headSubtitle(kind, spec) { return kind === "activity" && this.vehicleName() || this.t(spec.subtitle); }
  headMarkupFor(head, back) {
    return (back ? '<button type="button" class="x back" data-act="' + back + '" aria-label="' + escape(this.t("Back")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg></button>' : '')
      + '<span class="sh-ico"><ha-icon icon="' + escape(head.icon || "mdi:circle-outline") + '" aria-hidden="true"></ha-icon></span><div class="sh-t"><h2>' + escape(this.UI?.kit?.soft?.(head.title) ?? head.title) + '</h2>' + (head.subtitle ? '<p>' + escape(head.subtitle) + '</p>' : '') + '</div>'
      + (head.gear ? this.locationGear().replace('class="loc-gear"', 'class="x loc-gear"') : '')
      + '<button type="button" class="x" data-act="dismiss" aria-label="' + escape(this.t((this.sheetStack || []).length ? "Close all windows" : "Close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button>';
  }
  /* The picture (or its soft glow) behind the header of the windows that have one: [picture, tone, height]. */
  sheetArt(kind) {
    const sheet = this.shadowRoot.querySelector(".cc-sheet"), spec = SHEET_ART[kind]; if (!sheet) return;
    sheet.querySelector(":scope > .dk-art")?.remove();
    sheet.toggleAttribute("data-art", !!spec);
    if (spec) sheet.insertAdjacentHTML("afterbegin", this.UI.kit.art(...spec));
  }
  sheetHeadPlain(head) {
    const header = this.shadowRoot.querySelector(".cc-sheet .sh"); if (!header) return;
    header.innerHTML = this.headMarkupFor(head, this.parentSheet === "schedules" ? "sched-back" : (this.sheetStack || []).length ? "close" : "");
  }
  /* Where the reader was in a window: taken before an inner page, given back once that page has closed. One place for
     every window: the back arrow, Cancel, Save and Escape all pass here. A shorter list stops at its end. */
  holdPlace() {
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"), top = body ? body.scrollTop : 0;
    return () => { if (body?.isConnected) body.scrollTop = top; };
  }
  sheetHead(over) {
    const energy = this.energy && (this.sheetKind === "energy" || this.sheetKind === "fuel");
    const header = this.shadowRoot.querySelector(".cc-sheet .sh"), spec = this.sheetSpec(energy ? (this.energy.tab === "fuel" ? "fuel" : "energy") : this.sheetKind);
    if (!header || !spec) return;
    /* the page is still the old one here; it is painted by the caller before the microtask runs */
    if (over?.back && !this.placeBack) this.placeBack = this.holdPlace();
    else if (!over?.back && this.placeBack) { queueMicrotask(this.placeBack); this.placeBack = null; }
    this.sheetBack = over?.back || null;
    const head = over ? { title: over.title, subtitle: over.subtitle, icon: over.icon || spec.icon } : { title: this.t(spec.title), subtitle: this.headSubtitle(spec.kind, spec), icon: spec.icon, gear: spec.kind === "location" };
    header.innerHTML = this.headMarkupFor(head, over?.back ? "sheet-back" : (this.sheetStack || []).length ? "close" : "");
    if (energy) { header.closest(".cc-sheet").dataset.tone = spec.tone; this.sheetArt(spec.kind); }
    header.closest(".cc-sheet").toggleAttribute("data-editor", !!over);
    header.closest(".cc-sheet").setAttribute("aria-label", head.title);
  }
  open(kind) {
    /* Map & Trips settings: the ONE editor is the Card & appearance Studio (Layout, Map & Trips), on the vehicle
       and card profile already selected. Every entry point (Settings page, search, the map window, the Overview widget,
       the card's own window) comes here; nothing else edits the location settings. */
    if (kind === "location-setup") { this.pendingReveal = { focus: { tab: "layout", section: "Map & Trips", keys: ["location_on"], label: "Enable Map & Trips", head: false } }; return this.openSheet("card"); }
    if (kind === "entity-map") { this.pendingReveal = { focus: { tab: "advanced", section: "Entity mapping", keys: [], label: "Change a sensor", head: true } }; return this.openSheet("card"); }
    if (kind === "alerts-rules") return this.openSheet("alerts", { tab: "rules" });
    if (kind === "alerts-delivery") return this.openSheet("alerts", { tab: "delivery" });
    if (kind === "alerts" || kind === "quiet" || kind === "comfort" || kind === "schedules" || kind === "protection" || kind === "charge" || kind === "charger-setup" || kind === "maintenance" || kind === "activity" || kind === "diagnostics" || kind === "energy" || kind === "fuel" || kind === "plan" || kind === "attention" || kind === "tariffs" || kind === "data" || kind === "card" || kind === "app" || kind === "sessions" || kind === "battery-history" || kind === "location") return this.openSheet(kind);
    if (kind === "record") return this.openSheet("maintenance", { record: true });
    if (kind === "maintenance-new") return this.openSheet("maintenance", { fresh: true });
    if (kind === "live") return this.openSheet("alerts", { focus: kind });
    if (kind === "schedule-new") return this.openSheet("schedules", { create: true });
    return Promise.resolve();
  }
  async openSheet(kind, options = {}) {
    const spec = this.sheetSpec(kind);
    if (!spec) return;
    /* A shortcut inside a sheet (Charge Limit -> Charger Setup, Schedules -> Protection) replaces the open sheet instead
       of stacking a second one, and closing it returns to the sheet it came from. */
    let parent = null; const wasOpen = this.sheetOpen;
    if (wasOpen) {
      if (this.sheetKind === kind) return;
      /* where the reader was in the parent: the control that opened this window and the scroll position come back with it */
      parent = this.parentSheet === kind ? null : { kind: this.sheetKind === "schedule-edit" ? "schedules" : this.sheetKind, options: {}, act: this.shadowRoot.activeElement?.dataset?.act || "", top: this.shadowRoot.querySelector(".cc-sheet .sh-body")?.scrollTop || 0 };
      this.closeSheet(true, true);
    } else {
      if (!options.fromStack) { this.opener = this.shadowRoot.activeElement; this.openerAct = this.opener?.dataset?.act || ""; }
      this.lockScroll(true);
    }
    if (!wasOpen && !options.fromStack) this.sheetStack = [];
    if (parent && !options.fromStack) this.sheetStack = [...(this.sheetStack || []), parent].slice(-3);
    if (kind === "energy" || kind === "fuel") { this.energyKind = kind; }
    this.sheetKind = kind; this.parentSheet = null;
    const veil = this.shadowRoot.querySelector(".cc-veil");
    if (!veil) return;
    this.sheetOpen = true;
    veil.hidden = false; veil.dataset.size = spec.size;
    this.sheetBack = null;
    veil.innerHTML = '<div class="cc-sheet" data-kind="' + kind + '" data-ppad="' + this.popupPadding() + '" data-size="' + spec.size + '" data-tone="' + spec.tone + '" role="dialog" aria-modal="true" aria-label="' + escape(this.t(spec.title)) + '"><header class="sh">' + this.headMarkupFor({ title: this.t(spec.title), subtitle: this.headSubtitle(kind, spec), icon: spec.icon, gear: kind === "location" }, (this.sheetStack || []).length ? "close" : "") + '</header><div class="sh-body" tabindex="-1"></div></div>';
    const sheet = veil.querySelector(".cc-sheet"); this.sheetArt(kind);
    const body = veil.querySelector(".sh-body");
    veil.querySelector('.x[data-act="dismiss"]').focus({ preventScroll: true });
    this.sheetEnter(veil, wasOpen || !!options.fromStack);
    if (kind === "energy" || kind === "fuel") {
      /* The Energy workspace has its own period. The Overview's period, range and figures are put aside and come back as they
         were on close. Explore and a day picked on the Overview chart keep the Overview's range; otherwise the workspace
         opens on the current week, or on its own saved custom range. */
      const keep = this.keepPeriodOnce || this.keepRangeOnce; this.keepPeriodOnce = false; this.keepRangeOnce = false;
      const view = this.energyView(), tab = kind === "fuel" ? "fuel" : view === "combined" ? "combined" : view === "fuel" ? "fuel" : "charging";
      const shown = this.rangeKey(); this.parkPeriod();
      if (!keep) {
        this.period = "week"; this.periodOffset = 0; this.custom = null;
        if (!this.histPrefLoaded) { this.histPrefLoaded = true; await this.restorePreference("history"); if (!this.sheetOpen || this.sheetKind !== kind) return; this.period = "week"; this.periodOffset = 0; }
      }
      if (this.rangeKey() !== shown) this.load({ silent: true, period: true });
      this.energy = { tab, location: "", sort: "newest", rows: [], more: false, next: null, page: null, loading: true, error: "" }; this.paintEnergy();
      if ((tab === "fuel") !== (kind === "fuel")) { this.sheetHead(null); this.shadowRoot.querySelector('.cc-sheet .x[data-act="dismiss"]')?.focus({ preventScroll: true }); }
      await this.loadSessions(); return;
    }
    if (this.nativeKinds().includes(kind)) {
      try { await this.mountNative(kind, body, sheet, options); }
      catch (error) { body.innerHTML = '<p role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>'; }
      return;
    }
    /* The native Alert Center renders with the Control Center's own styles, straight into the sheet. The Quiet hours sheet
       is the same Alert Center limited to its Quiet hours section: one model, one draft, one validation and one save. */
    if (kind === "alerts" || kind === "quiet") {
      try {
        const handle = await (await import("./companion-alert-center.js?v=2.3.0&rev=20261231-36")).mountAlertCenter(this, body, sheet, kind === "quiet" ? { ...options, only: "quiet", onSaved: () => { if (this.sheetOpen && this.sheetKind === "quiet") this.closeSheet(); } } : options);
        if (!this.sheetOpen || this.sheetKind !== kind) { handle?.destroy?.(); return; }
        this.sheetHandle = handle;
      } catch (error) { body.innerHTML = '<p role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>'; }
      return;
    }
    /* A canonical page runs in its own shadow root with the panel's stylesheet, exactly as on the Classic panel, so its
       controls and its own dialogs are styled, and no Control Center class (.seg, .chip, .row …) can restyle it. */
    body.replaceChildren();
    const holder = document.createElement("div");
    holder.className = "canon";
    holder.style.cssText = "display:block;height:auto;max-height:none;overflow:visible;padding:0;margin:0;background:transparent;min-width:0";
    /* Charger Setup is device mapping and safety only: the charge target has its own editor, one link away. */
    if (kind === "diagnostics") { body.insertAdjacentHTML("beforeend", this.healthHero()); holder.hidden = !this.healthIssues() && !options.focus; holder.dataset.reports = ""; if (options.focus) body.querySelector('[data-act="health:reports"]')?.setAttribute("aria-expanded", "true"); }
    if (kind === "diagnostics") { body.insertAdjacentHTML("beforeend", this.healthAreasMarkup()); this.bindHealthAreas(body, options.area); }
    body.append(holder);
    if (kind === "charger-setup") body.insertAdjacentHTML("beforeend", '<div class="canon-note"><span>' + escape(this.t("The charge target has its own editor.")) + '</span>' + this.link("open:charge", this.t("Charge target"), "mdi:arrow-top-right") + this.diagLink("charger") + '</div>');
    const croot = holder.attachShadow({ mode: "open" });
    const href = this.page?.shadowRoot?.querySelector('link[rel=stylesheet]')?.href || "/deepal_companion/frontend/companion-panel.css" + new URL(import.meta.url).search;
    croot.innerHTML = '<link rel="stylesheet" href="' + escape(href) + '"><style>' + sheetLoaderCss() + (this.UI?.kit?.css || "") + '.stage{display:block;min-width:0;border:0;background:transparent;padding:0}' + (kind === "maintenance" ? '.stage,.mt:has(.ed),.mt-root:has(>.ed){display:flex;flex-direction:column;flex:1 0 auto}.mt .ed{display:flex;flex-direction:column;flex:1 0 auto}.mt .ed>*{flex:none}.mt .ed>.ed-foot{margin-top:auto;box-shadow:none}' : '') + (kind === "diagnostics" ? '.health-verdict,.health-tiles,.health-actions{display:none!important}' : '') + (kind === "card" ? STUDIO_CSS : '') + (kind === "sessions" ? '.archive>.page-head{display:none}.archive{margin:0}' : '') + (kind === "battery-history" ? '.history-line-card{margin:0}' : '') + (kind === "data" ? '.data-mgmt>.dk-lab:first-child{margin-top:0}' : '') + '</style>';
    const stage = document.createElement("section"); stage.className = "stage"; croot.append(stage); this.UI?.slide?.(croot);
    this.canonRoot = croot;
    try {
      const handle = await spec.mount(stage, options);
      if (!this.sheetOpen || this.sheetKind !== kind) { handle?.destroy?.(); return; }
      this.sheetHandle = handle;
    } catch (error) {
      body.innerHTML = '<p role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>';
      this.page.status?.(error?.message || String(error), "error");
    }
  }
  /* The shared popup lifecycle on this layer (drawer in source/ui/ui-tools.js): created once, for every window it shows. */
  popup(veil) {
    if (!veil._popup) {
      veil._popup = this.UI.drawer(veil, { box: () => veil.querySelector(".cc-sheet"), open: () => this.sheetOpen, dismiss: how => this.dismissSheet(how),
        phone: "(max-width: 700px)", grip: ".sh", close: '[data-act="dismiss"]', skip: '.x:not([data-act="dismiss"])' });
      this.UI.noChain(veil); /* the wheel and touches on the window never scroll the page behind it */
    }
    return veil._popup;
  }
  /* A window that replaces another one (swap) keeps the backdrop fully on. */
  sheetEnter(veil, swap) {
    this._sheetGen = (this._sheetGen || 0) + 1;
    delete veil.dataset.closing; veil.dataset.open = "1";
    this.popup(veil).enter({ swap });
  }
  /* From the drag: a drifting tap on X closes like X; a flick closes the top window, but never an editor with unsaved work. */
  dismissSheet(how) {
    if (how === "close") { this.closeSheet(false, false, true); return true; }
    if (this.sheetBack || this.unsaved() || this.editor?.busy || this.sheetHandle?.busy) return false;
    this.closeSheet(); return true;
  }
  /* The period the Overview shows, put aside while the Energy workspace uses its own. */
  rangeKey() { const r = this.custom; return JSON.stringify([this.period, this.periodOffset, r && [r.from, r.to]]); }
  parkPeriod() {
    if (this.parked) return;
    const { charging, fuel, expenses } = this.data;
    this.parked = { period: this.period, periodOffset: this.periodOffset, custom: this.custom, data: { charging, fuel, expenses } };
  }
  unparkPeriod() {
    const was = this.parked; if (!was) return;
    this.parked = null; this.periodGen = (this.periodGen || 0) + 1; this.choiceSeq++; /* a late answer or saved choice for the workspace's period is dropped */
    this.period = was.period; this.periodOffset = was.periodOffset; this.custom = was.custom; this.drOpen = false; this.drEditor = null;
    for (const [key, value] of Object.entries(was.data)) { if (value === undefined) delete this.data[key]; else this.data[key] = value; delete this.errors[key]; }
  }
  /* Overview "Record Service": the Maintenance workspace opens straight in its own Record Service editor (one editor, one
     save path); leaving that editor returns to Maintenance, and closing Maintenance returns to the Overview. */
  /* The page behind an open sheet does not scroll or take touches; the saved position comes back on close. */
  lockScroll(on) {
    if (this.embedded) return; /* the card keeps its own page scroll */
    const box = this.scroller();
    if (on) { if (this.scrollLock) return; this.scrollLock = { box, overflow: box.style.overflow }; box.style.overflow = "hidden"; }
    else if (this.scrollLock) { const { box: was, overflow } = this.scrollLock; was.style.overflow = overflow; this.scrollLock = null; }
  }
  /* close: back to the parent sheet when there is one (Back), else to the dashboard; dismiss (X, Escape, backdrop) always
     returns to the dashboard. Neither writes anything. */
  closeSheet(fromDestroy = false, replacing = false, dismiss = false) {
    if (!this.sheetOpen) return;
    this.sheetOpen = false;
    const handle = this.sheetHandle; this.sheetHandle = null;
    try { handle?.destroy?.(); } catch (_) { /* a closed editor must never block the dashboard */ }
    const veil = this.shadowRoot.querySelector(".cc-veil");
    /* The window leaves with the spring it entered with; the layer stays mounted and blocking until it has gone, so a tap
       during the exit never reaches the dashboard. A newer sheet invalidates this close. */
    const gen = this._sheetGen = (this._sheetGen || 0) + 1;
    const animate = !!veil && !replacing && !fromDestroy;
    if (veil) {
      delete veil.dataset.open;
      if (animate) veil.dataset.closing = "1";
      else { veil._popup?.reset(); veil.hidden = true; veil.replaceChildren(); delete veil.dataset.closing; }
    }
    try { this.energy?.curve?.destroy?.(); } catch (_) { /* the chart goes with the sheet */ }
    this.dropClimateNow();
    for (const handle of this.healthHandles || []) { try { handle?.destroy?.(); } catch (_) { /* best effort */ } }
    this.healthHandles = [];
    /* the workspace's own period stays in the workspace: the Overview's comes back as it was */
    if (this.energy || this.parked) { this.histPrefLoaded = false; this.unparkPeriod(); }
    this.energy = null; this.fuelMount = null; this.editor = null; this.parentSheet = null; this.sheetBack = null; this.placeBack = null;
    if (replacing) return;
    const settle = () => {
      if (gen !== this._sheetGen) return; /* a newer sheet owns the layer now */
      if (veil) { veil.hidden = true; veil.replaceChildren(); delete veil.dataset.closing; delete veil.dataset.open; }
      if (this.embedded) { if (!fromDestroy) this.embeddedDone(); return; }
      this.lockScroll(false);
      if (!fromDestroy) { try { const back = this.opener?.isConnected ? this.opener : this.openerAct ? this.shadowRoot.querySelector('[data-act="' + CSS.escape(this.openerAct) + '"]') : null; back?.focus?.({ preventScroll: true }); } catch (_) { /* focus return is best effort */ } }
    };
    const stack = this.sheetStack || [];
    if (!fromDestroy && !dismiss && stack.length) {
      const parent = stack.pop(); this.sheetStack = stack;
      this.openSheet(parent.kind, { ...parent.options, fromStack: true }).then(() => {
        const sheet = this.sheetOpen && this.sheetKind === parent.kind ? this.shadowRoot.querySelector(".cc-sheet") : null; if (!sheet) return;
        const body = sheet.querySelector(".sh-body"); if (body && parent.top) body.scrollTop = parent.top;
        if (parent.act) sheet.querySelector('[data-act="' + CSS.escape(parent.act) + '"]')?.focus({ preventScroll: true });
      }); return;
    }
    this.sheetStack = [];
    /* the address and the dashboard's data change at the same moment they always did: only the visible layer waits for its
       exit transition, never the state behind it */
    if (!fromDestroy && !this.embedded) {
      if (/^#control-center\/./.test(location.hash)) this.page.syncModeHash?.(null); /* the address names the open workspace only while it is open */
      this.load({ silent: true });
    }
    if (animate) this.popup(veil).leave(settle);
    else settle();
  }
  /* Charge plan, read-only fallback (when the plan entities cannot be resolved): what Home Assistant requested beside what
     the car reports. */
  planControls() {
    const UI = window.__DEEPAL_COMPANION_UI; if (!UI?.ChargingControls || !UI.resolveId) return null;
    /* The same Companion backend route as the vehicle card: without it the plan is sent past plan_set and a car without
       the Until full switch cannot save a plan without an end time. */
    const hass = () => this.page?._hass && Object.assign(Object.create(this.page._hass), { companionRequest: (op, data) => this.req(op, data) }), cfg = () => this.page?.config || {};
    const id = key => UI.resolveId(hass(), cfg(), key), obj = key => hass()?.states?.[id(key)];
    const noValue = UI.noValue || ["unknown", "unavailable", "none", "None", "null", ""], s = key => { const o = obj(key); return !o || noValue.includes(o.state) ? null : o.state; };
    return new UI.ChargingControls({ hass, id, obj, s, config: cfg, toast: (text, tone) => this.page.status?.(text, tone), failToast: error => this.page.status?.(this.UI?.tError?.(error?.message) || error?.message || String(error), "error"), closeSheet: () => {}, preview: () => false });
  }
  /* Charge plan editor: Scheduled charging on/off, start, end or Until full, the window on a 24-hour bar and the car's time
     zone; below it what the car itself reports. Only what the Deepal plan supports: one daily window. */
  planEditorMarkup(ed) {
    const ctl = this.planCtl, q = ed.draft, locked = ctl.planLocked(), denied = !this.planCan(), dis = locked || denied ? " disabled" : "";
    const K = this.UI.kit, tz = (ctl.deps.obj("time.charge_schedule_start") || {}).attributes?.time_zone;
    const time = (label, key, icon, value) => K.time({ icon: this.icon(icon), label: this.t(label), text: this.clockValue(value), value, attrs: { "data-ed": key }, disabled: !!dis });
    return '<div class="dk pe">' + (locked ? '<p class="pe-lock">' + this.icon("mdi:lock-outline") + escape(this.t("This plan was set in the Deepal app or in the car. Turn it off there first, then set it here.")) + '</p>' : denied ? '<p class="pe-lock" data-plan-denied>' + this.icon("mdi:lock-outline") + escape(this.t("You do not have permission to change the charge plan.")) + '</p>' : "")
      + ctl.planDial(q, this.icon("mdi:lightning-bolt"))
      + '<div class="dk-two">' + time("Start", "pl-start", "mdi:play-circle-outline", q.start) + (q.full ? '<div class="dk-tile pe-full"><small>' + this.icon("mdi:stop-circle-outline") + escape(this.t("End")) + '</small><b>' + escape(this.t("Until full")) + '</b></div>' : time("End", "pl-end", "mdi:stop-circle-outline", q.end)) + '</div><div class="dk-why" data-plan-why role="status">' + ctl.planWhyBox(q) + '</div>'
      + K.list([K.row({ icon: this.icon("mdi:calendar-clock"), tone: "charge", title: this.t("Scheduled charging"), sub: ctl.planSub(q), subAttrs: { "data-pe-sub": true }, end: this.switchMarkup("pl-on", this.t("Scheduled charging"), q.on, !!dis) }),
        K.row({ tag: "button", icon: this.icon("mdi:battery-charging-high"), tone: "charge", title: this.t("Until full"), sub: this.t("No end time"), end: K.sw(), attrs: { role: "switch", "aria-checked": String(!!q.full), "data-ed-set": "pl-full", "data-v": q.full ? 0 : 1, "data-focus-key": "pl-full", disabled: !!dis } })])
      + K.list(this.planReport())
      + K.note(this.t("The charge target is separate: it sets where charging stops, the plan sets when it starts.") + (tz ? " " + this.t("Car time zone") + ": " + tz + "." : "")) + '</div>';
  }
  /* What the car reports, asked again for the open plan editor. "plan_read" (when it opens) also reads the car's list now, so a
     change made in the Deepal app or in the car shows within seconds; it sends no command and does not wake the car. */
  async planReload(op) {
    const ed = this.editor; let view;
    try { view = await this.req(op, {}); } catch (_) { return; } /* an older backend: what was loaded before stays */
    if (this.destroyed || !view || this.editor !== ed) return;
    this.data.plan = view; if (this.planCtl) this.planCtl.access = view.access;
    if (ed?.kind !== "plan" || ed.busy) return;
    ed.late = this.planTyping(); /* an open time field is never replaced: painted when it is left */
    if (!ed.late) this.paintEditor();
  }
  /* The backend says when the plan or the car's list changed: about 40 seconds after a save it has read the car's answer, and no
     entity changes then. So "Waiting for the car" goes away by itself, on the Overview and in an open plan window. */
  watchPlan(connection) {
    let stop = null, gone = false;
    Promise.resolve().then(() => connection.subscribeMessage(message => {
      if (gone || (message.vehicle_id && message.vehicle_id !== this.owner().vehicle_id)) return;
      clearTimeout(this.planTimer); this.planTimer = setTimeout(async () => { await this.planReload("plan_debug_get"); if (!gone && !this.embedded) this.paint(); }, 300);
    }, { type: "deepal_companion/subscribe_plan" })).then(end => { if (gone) end?.(); else stop = end; }).catch(() => {}); /* an older backend: the next load brings it */
    return () => { gone = true; clearTimeout(this.planTimer); try { stop?.(); } catch (_) { /* the connection is gone */ } };
  }
  /* The charger's figures follow its entities: when one of them changes, the snapshot is read again, at most every 5 seconds.
     Nothing is asked while they stand still or the page is hidden, and only this widget is painted. */
  watchCharger() {
    const hass = this.hass, config = this.data.charger?.config;
    if (!config || !hass?.states || this.destroyed || this.embedded || document.hidden) return;
    const ids = [config.control, config.power, ...["sensor.battery_level", "binary_sensor.charging", "binary_sensor.charger_plugged"].map(key => this.UI?.resolveId?.(hass, this.page?.config || {}, key))];
    const mark = ids.map(id => (id && hass.states[id]?.state) ?? "").join("|"), known = this.chargerMark !== undefined;
    if (mark === this.chargerMark) return;
    this.chargerMark = mark;
    if (!known || this.chargerTimer) return;
    this.chargerTimer = setTimeout(async () => {
      this.chargerTimer = null; this.chargerRead = Date.now();
      const value = await this.req("charger_limit_get", {}).catch(() => null); /* the next change asks again */
      if (!value || this.destroyed) return;
      const phase = this.data.charger?.phase; this.data.charger = value; delete this.errors.charger;
      if (this.view === "overview" && value.phase !== phase) this.paint(); else this.paintWidgets(["charging"]);
    }, Math.max(300, 5000 - (Date.now() - (this.chargerRead || 0))));
  }
  planTyping() { return !!this.shadowRoot.querySelector('.cc-sheet input[type="time"]:focus'); }
  /* The panel calls this with every Home Assistant update: an open plan editor follows the car until the person changes something
     (the same rule as the vehicle card: CompanionCharging.planNews). */
  hassChanged() {
    this.watchCharger();
    const ed = this.editor; if (ed?.kind !== "plan" || ed.busy || !this.sheetOpen || !this.planCtl) return;
    const news = this.planCtl.planNews(ed.draft, ed.seen, this.planTyping()); if (!news) return;
    ed.start = ed.seen.car; /* unsaved is what differs from the car as it is now */
    if (news === "paint") { ed.error = ""; this.paintEditor(); } else this.applyState();
    this.planReload("plan_debug_get");
  }
  /* What the car itself reports, and the way to its diagnostics. Shared by the editor and the read-only view. The car follows only
     the first plan of its list, so that one has the line and the check. Older records are folded, but one that is still on stays
     in sight. On and Off come from the record itself: every plan saved in the Deepal app or the car has the same id. */
  planReport() {
    const K = this.UI.kit, plan = this.data.plan || {}, plans = plan.plans || [], active = plan.active || [], view = plan.plan || null;
    const word = plan.pending ? "Waiting for the car" : plan.mismatch ? "Differs" : plans.length ? "Verified" : "Not reported";
    const pill = on => K.pill(this.t(on ? "On" : "Off"), { tag: "span", tone: on ? "ok" : "" });
    const line = item => [(this.clockValue(item.start) || "?") + " – " + (item.end ? this.clockValue(item.end) : (view?.full_supported ? this.t("Until full") : this.t("No end reported"))), (item.days || []).map(day => this.t(DOW[day] || "")).filter(Boolean).join(", ")].filter(Boolean).join(" · ");
    const on = item => item.active ?? active.includes(item.id), [first, ...rest] = plans, left = rest.filter(on), old = rest.filter(item => !on(item));
    const rows = plan.available === false || !this.data.plan ? [] : first
      ? [K.row({ icon: this.icon("mdi:car-electric-outline"), tone: plan.mismatch ? "warn" : on(first) ? "charge" : "neutral", title: this.t("The car's plan"), sub: line(first) + " · " + this.t(word), end: pill(on(first)), attrs: { "data-plan-report": true } }),
        ...left.map(item => K.row({ icon: this.icon("mdi:alert-outline"), tone: "warn", title: this.t("An older plan is still on"), sub: line(item), end: pill(true), attrs: { "data-plan-left": true } })),
        old.length ? K.row({ tag: "button", icon: this.icon("mdi:history"), tone: "neutral", title: this.t("Older records"), sub: this.t("The car does not follow these."), end: K.value(String(old.length), { chev: true }), attrs: { "data-act": "plan-old", "aria-expanded": String(!!this.planOld) } }) : "",
        ...(this.planOld ? old.map(item => K.row({ title: line(item), end: pill(false), attrs: { "data-plan-old": true } })) : [])]
      : [K.row({ icon: this.icon("mdi:car-electric-outline"), tone: "neutral", title: this.t("The car's plan"), sub: this.t(plan.pending ? "Waiting for the car" : "The car reports no plan."), end: plan.pending ? "" : K.value(this.t("Not reported")), attrs: { "data-plan-report": true } })];
    const warn = text => K.row({ icon: this.icon("mdi:alert-outline"), tone: "warn", title: this.t(text), attrs: { role: "note" } });
    return [...rows, plan.mismatch ? warn("The car and Companion disagree whether the plan is on or off.") : "",
      (plan.mismatch_fields || []).includes("until_full") ? warn("The Until full switch and the car's plan disagree.") : "",
      (plan.requested_differs || []).length ? warn("The car's plan differs from what Companion last asked for.") : "",
      K.row({ tag: "button", icon: this.icon("mdi:heart-pulse"), tone: "health", title: this.t("Diagnostics"), sub: this.t("What the car reports and what Companion sent"), end: K.chev(), attrs: { "data-act": "diag:plan" } })].filter(Boolean);
  }
  /* The plan without its three entities: the same window, read only, and where to choose them. */
  planMarkup() {
    const plan = this.data.plan;
    if (!plan) return '<p class="note" data-plan-readonly>' + escape(this.t("The charge plan could not be read.")) + '</p>';
    if (plan.available === false) return '<div class="ed-card" data-plan-readonly><p class="note">' + escape(this.t("This car does not report a charge plan.")) + '</p></div>' + this.UI.kit.list(this.planReport());
    const K = this.UI.kit, view = plan.plan || null, times = plan.times || {}, on = view ? view.enabled === true : plan.switch === "on";
    const q = { on, start: String(view?.start || times.start || "").slice(0, 5), end: String(view?.end || times.end || "").slice(0, 5), full: view?.until_full === true };
    const tile = (label, icon, text) => K.tile({ icon: this.icon(icon), label: this.t(label), text });
    return '<div class="dk pe" data-plan-readonly>' + (this.planControls()?.planDial(q, this.icon("mdi:lightning-bolt")) || "")
      + '<div class="dk-two">' + tile("Start", "mdi:play-circle-outline", q.start ? this.clockValue(q.start) : "") + tile("End", "mdi:stop-circle-outline", q.full ? this.t("Until full") : q.end ? this.clockValue(q.end) : "") + '</div>'
      + K.list(this.planReport())
      + '<p class="dk-note">' + escape(this.t("Read only: the car's plan switch and times were not found.")) + ' ' + (this.admin() ? '<button type="button" data-act="open:entity-map">' + escape(this.t("Map")) + '</button>' : "") + '</p></div>';
  }

  /* ---------- contextual quick editors ----------
     Each one is presentation over the existing authoritative operation and its backend validation (charge target:
     panel.patch({charge_target}); schedules and protection: precondition_set; quiet hours: notifications_set with
     the expected revision). A draft is written only by its Apply/Save button; Cancel, X, Escape and the backdrop never
     write. The full canonical page of each feature stays one link away. */
  nativeKinds() { return ["charge", "schedules", "schedule-edit", "protection", "comfort", "plan", "attention"]; }
  sheetFooter(primary, extra = "") {
    return '<footer class="sh-foot">' + extra + '<button type="button" class="btn2" data-act="sheet:cancel">' + escape(this.t("Cancel")) + '</button><button type="button" class="btn1" data-act="sheet:apply">' + this.icon("mdi:check") + escape(primary) + '</button></footer>';
  }
  async mountNative(kind, body, sheet, options) {
    if (kind === "attention") return this.paintAttention();
    if (kind === "plan") {
      this.planOld = false; /* the older records start folded */
      /* The plan editor is the vehicle card's own plan logic (CompanionCharging: state, checks and the
         deepal.set_charge_schedule / Until full commands), resolved to this vehicle's entities like the card does. */
      const ctl = this.planControls();
      if (!ctl || !ctl.planHas()) { body.innerHTML = this.planMarkup(); return; }
      this.planCtl = ctl; ctl.access = this.data.plan?.access;
      const seen = ctl.planSeen();
      this.editor = { kind, draft: { ...seen.car }, start: seen.car, seen, error: "" };
      body.addEventListener("focusout", event => { if (event.target?.type === "time") setTimeout(() => { this.hassChanged(); const ed = this.editor; if (ed?.kind === "plan" && ed.late && !ed.busy && !this.planTyping()) { ed.late = false; this.paintEditor(); } }, 300); }); /* what the car sent while the field was open; later than the tap that left it */
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save")));
      this.planReload("plan_read");
      return this.paintEditor();
    }
    body.innerHTML = '<div class="sk" style="height:180px"></div>';
    if (kind === "charge") {
      const charger = await this.req("charger_limit_get", {}).catch(error => ({ error }));
      if (!this.sheetOpen || this.sheetKind !== kind) return;
      if (charger?.error) { body.innerHTML = '<p role="alert">' + escape(charger.error.message || String(charger.error)) + '</p>'; return; }
      this.data.charger = charger;
      const start = this.chargeTarget();
      this.editor = { kind, target: start, start, error: "" };
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save")));
      return this.paintEditor();
    }
    /* schedules, a single schedule and protection share the preconditioning snapshot; the comfort icons and level steps
       come from the Preconditioning module itself */
    const [fresh] = await Promise.all([this.req("precondition_get", {}).catch(error => ({ error })), this.loadComfort()]);
    if (!this.sheetOpen || this.sheetKind !== kind) return;
    if (fresh?.error) { body.innerHTML = '<p role="alert">' + escape(fresh.error.message || String(fresh.error)) + '</p>'; return; }
    this.data.precondition = fresh;
    const config = fresh.config || {};
    if (kind === "schedules") { this.editor = { kind }; if (options.create) return this.openSchedule(null); return this.paintEditor(); }
    if (kind === "schedule-edit") return this.paintEditor();
    /* Comfort defaults: the remembered temperature, duration and seat/steering-wheel choice of a manual Start, also the
       starting point of a new schedule. One precondition_set patch with only these keys: no command, no schedule change. */
    if (kind === "comfort") {
      const start = { temperature: Number(config.default_temperature ?? 22), duration: Number(config.default_duration ?? 15), comfort: { ...(config.manual_comfort || {}) } };
      this.editor = { kind, draft: structuredClone(start), start, error: "" };
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save")));
      return this.paintEditor();
    }
    if (kind === "protection") {
      const battery = config.battery || {};
      this.editor = { kind, battery: { ...battery }, adv: { max_attempts: config.max_attempts, retry_delay: config.retry_delay, verify_timeout: config.verify_timeout }, open: !!options.advanced, error: "" };
      this.editor.was = JSON.stringify([this.editor.battery, this.editor.adv]);
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save")));
      return this.paintEditor();
    }
  }
  paintEditor() {
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"); const ed = this.editor;
    if (!body || !ed) return;
    const keep = body.scrollTop, focus = this.focusMark(body);
    const html = ed.kind === "charge" ? this.chargeEditorMarkup(ed) : ed.kind === "schedules" ? this.schedulesMarkup() : ed.kind === "schedule-edit" ? this.scheduleEditorMarkup(ed) : ed.kind === "protection" ? this.protectionMarkup(ed) : ed.kind === "comfort" ? this.comfortDefaultsMarkup(ed) : ed.kind === "plan" ? this.planEditorMarkup(ed) : "";
    body.innerHTML = html + (ed.error ? '<p class="ed-err" role="alert">' + escape(ed.error) + '</p>' : "");
    if (ed.kind === "schedules") this.mountClimateNow(body);
    if (ed.kind === "schedule-edit") this.bindIntelligentRange(body);
    body.scrollTop = keep;
    if (focus) body.querySelector(focus)?.focus?.({ preventScroll: true });
    if (ed.error) body.querySelector(".ed-err")?.scrollIntoView?.({ block: "nearest" });
    this.applyState();
  }
  /* The control that has the focus, as a selector that finds the same control again after an editor was painted anew. */
  focusMark(body) {
    const el = this.shadowRoot.activeElement; if (!el || !body.contains(el)) return "";
    return ["act", "ed", "edSet", "edDay", "edStep", "edComfort", "edCmf", "toggle", "v"].filter(key => el.dataset?.[key] !== undefined).map(key => "[data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) + '="' + CSS.escape(el.dataset[key]) + '"]').join("");
  }
  applyState() {
    const ed = this.editor; if (!ed) return;
    const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]');
    if (apply) apply.disabled = this.offline || !!ed.busy || (ed.kind === "charge" && ed.target === ed.start) || (ed.kind === "comfort" && JSON.stringify(ed.draft) === JSON.stringify(ed.start)) || (ed.kind === "plan" && (!this.planCtl || this.planCtl.planLocked() || !this.planCtl.planOk(ed.draft) || !this.planCtl.planChanged(ed.draft))) || !(ed.kind === "plan" ? this.planCan() : this.admin());
    if (apply?.lastChild) { apply.dataset.label ??= apply.lastChild.textContent; apply.lastChild.textContent = ed.busy ? this.t(ed.kind === "plan" ? "Sending…" : "Saving…") : apply.dataset.label; apply.setAttribute("aria-busy", String(!!ed.busy)); }
  }
  /* The quick preconditioning panel of the vehicle card (status, Start/Stop with temperature, duration and comfort),
     in its own shadow root with its own styles. One instance per sheet: a repaint moves it into the new slot. */
  async mountClimateNow(body) {
    const slot = body.querySelector("[data-pc-now]"); if (!slot) return;
    if (this.pcNow) { slot.replaceWith(this.pcNow.host); return; }
    const host = document.createElement("div"); host.className = "cl-now"; host.dataset.pcNow = "";
    const inner = document.createElement("div"), hide = document.createElement("style"); hide.textContent = (this.UI?.sharedCss || "") + ".pc.q .q-row2,.pc.q .q-flush:has(>[data-act=sched-toggle]){display:none!important}"; /* schedules and notifications have their own places in the Control Center */ host.attachShadow({ mode: "open" }).append(hide, inner); this.UI?.slide?.(host.shadowRoot);
    const sheetKind = this.sheetKind, record = this.pcNow = { host, handle: null };
    slot.replaceWith(host);
    try {
      const module = await import("./companion-precondition.js?v=2.3.0&rev=20261231-36");
      if (this.pcNow !== record || !this.sheetOpen || this.sheetKind !== sheetKind) return;
      const UI = this.UI;
      record.handle = module.mountPrecondition(inner, { request: (op, data) => this.req(op, data), t: UI.t, loaderHtml: UI.loaderHtml, loaderCss: sheetLoaderCss(), mode: "quick", admin: this.admin(), notify: (message, error) => this.page.status?.(message, error ? "error" : "success"), getHass: () => this.hass, onMore: null });
    } catch (error) { inner.textContent = this.t("Could not load preconditioning."); }
  }
  dropClimateNow() { const record = this.pcNow; this.pcNow = null; try { record?.handle?.destroy?.(); } catch (_) { /* best effort */ } record?.host?.remove(); }
  /* Charge target: a segmented ring that shows only the configured limit (never the battery level), the 50–99 % slider and
     equal presets of the existing editor, and an explanation that follows the charger's real availability and mode: the
     limit is only enforced while the charge-limit controller can reach the charger. */
  segRing(target) {
    const on = Number.isFinite(target) && target > 0, value = on ? Math.max(0, Math.min(100, target)) : 0;
    const N = 60, cx = 120, r = 100; let segs = "";
    for (let i = 0; i < N; i++) {
      const lit = on && (i + 0.5) / N <= value / 100;
      segs += '<rect class="sr-seg' + (lit ? ' on' : '') + '" x="' + (cx - 4.2) + '" y="' + (cx - r - 13) + '" width="8.4" height="26" rx="3.2" transform="rotate(' + (i * 360 / N).toFixed(2) + ' ' + cx + ' ' + cx + ')" style="--o:' + (lit ? (0.55 + 0.45 * i / N).toFixed(2) : 1) + '"></rect>';
    }
    return '<div class="sr" data-on="' + on + '" role="img" aria-label="' + escape(on ? this.t("Configured target") + " " + this.n(value, 0) + "%" : this.t("No charging target set")) + '"><svg viewBox="0 0 240 240" aria-hidden="true">' + segs + '</svg>'
      + '<div class="sr-mid">' + this.icon("mdi:battery-charging-outline") + '<b>' + (on ? this.n(value, 0) + '<i>%</i>' : escape(this.t("None"))) + '</b><span>' + escape(this.t("Target")) + '</span></div></div>';
  }
  chargeInfo(target) {
    const snapshot = this.data.charger || {}, config = snapshot.config || {}, phase = snapshot.phase || "off";
    const pct = this.n(target, 0) + "%";
    if (!(target > 0)) return [this.t("No charging target: charging continues until the car stops it."), "off"];
    if (target >= 100) return [this.t("A target of 100% means full: the charger is not stopped early."), "ok"];
    if (!config.device_id && !config.control) return [this.t("No charger is configured, so the target is stored but charging is not stopped."), "warn"];
    if (phase === "unavailable") return [this.t("The charger is unavailable: charging cannot be stopped at {0} until it is back online.", pct), "warn"];
    if (phase === "failed") return [this.t("The last stop command failed. Check Charger Setup before relying on the {0} target.", pct), "bad"];
    if (config.mode === "dry") return [this.t("Dry run: the controller only reports when it would stop at {0}.", pct), "off"];
    if (config.mode !== "live") return [this.t("The controller is off: the {0} target is stored but not enforced.", pct), "warn"];
    return [this.t("The Charger limit stops charging at the Charge target ({0}). You can adjust the target at any time.", pct), "ok"];
  }
  chargeEditorMarkup(ed) {
    const snapshot = this.data.charger || {}, config = snapshot.config || {};
    const phase = snapshot.phase || "off";
    const avail = phase === "unavailable" ? [this.t("Charger unavailable"), "warn"] : phase === "failed" ? [this.t("Could not stop the charger"), "bad"] : !config.device_id && !config.control ? [this.t("No charger configured"), "off"] : [this.t("Charger available"), "ok"];
    const modeText = { off: this.t("Off"), dry: this.t("Dry run"), live: this.t("Live ").trim() }[config.mode || "off"] || this.t("Off");
    const range = this.targetRange(), target = ed.target, legacy = this.chargeTargetLegacy(target);
    /* The slider is for a new canonical save: Off has its own stop below the lowest target (so it never looks like a
       50 % target), a legacy value starts at the next standard step; the ring and the number keep showing the stored
       value that the charger limit really uses. */
    const ui = window.__DEEPAL_COMPANION_UI, pos = ui.chargeTargetSliderValue(target, range), offPos = ui.chargeTargetOffPos(range);
    /* five equal presets: Off/70/80/90, and the full target or a canonical custom value being set */
    const custom = !legacy && target > 0 && ![70, 80, 90, range.max].includes(target) ? target : range.max;
    const presets = [[0, this.t("None")], [70, "70%"], [80, "80%"], [90, "90%"], [custom, this.n(custom, 0) + "%"]];
    const info = this.chargeInfo(target), dis = this.admin() ? "" : " disabled";
    /* Keep the revision of this module on the art URL: without it a changed image stays cached for 31 days. */
    const art = new URL("./images/control-center/charge-target-bg.webp" + new URL(import.meta.url).search, import.meta.url).href;
    this.shadowRoot.querySelector('.cc-sheet[data-kind="charge"]')?.style.setProperty("--ct-art", 'url("' + art + '")');
    return '<div class="ct" data-avail="' + avail[1] + '" data-mode="' + escape(config.mode || "off") + '" title="' + escape(avail[0] + " · " + this.t("{0} mode", modeText)) + '"><div class="ct-gauge ed-gauge">' + this.segRing(target) + '</div>'
      + '<div class="ct-lim"><span>' + escape(this.t("Charge target")) + '</span><b data-ct-val>' + (target > 0 ? this.n(target, 0) + "%" : escape(this.t("None"))) + '</b></div>'
      + '<input class="rng ct-rng" type="range" min="' + offPos + '" max="' + range.max + '" step="1" data-ed="target" data-off="' + String(target === range.off) + '" value="' + pos + '" aria-label="' + escape(this.t("Charge target")) + '" aria-valuetext="' + escape(target > 0 ? this.n(target, 0) + "%" : this.t("None")) + '"' + dis + ' style="--p:' + this.targetFill(pos, range) + '%">'
      + '<div class="seg ct-presets" role="group" aria-label="' + escape(this.t("Presets")) + '">' + presets.map(([value, label]) => '<button type="button" data-ed-set="target" data-v="' + value + '" aria-pressed="' + String(target === value || (!target && !value)) + '"' + dis + '>' + escape(label) + '</button>').join("") + '</div>'
      + '<p class="ct-info" data-tone="' + info[1] + '">' + this.icon(info[1] === "ok" || info[1] === "off" ? "mdi:information-outline" : "mdi:alert-outline") + '<span data-ct-info>' + escape(info[0]) + '</span></p>'
      + (legacy ? '<p class="note" data-ct-legacy>' + escape(this.t("Stored target {0}% from an earlier version is still used. Choose a value from 50 to 100 % to change it.", this.n(target, 0))) + '</p>' : "")
      + '<p class="note">' + escape(this.t("This is the Companion charging target. It does not change the car's own charge limit.")) + '</p>'
      + '<button type="button" class="ct-link" data-act="open:charger-setup">' + this.icon("mdi:ev-station") + '<span>' + escape(this.t("Charger Setup")) + '<small>' + escape(this.t("Device mapping and controller mode")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button></div>';
  }
  /* Schedule manager (target 05): the real schedules, each with its own switch, the master switch, and protection. */
  schedulesMarkup() {
    const data = this.data.precondition || {}, config = data.config || {};
    const list = config.schedules || [];
    const upcoming = data.upcoming || [];
    const nextOf = id => upcoming.find(item => item.id === id)?.next_start || null;
    const on = list.filter(item => item.enabled).length;
    const busy = !!this.saving.precondition, admin = this.admin();
    const card = item => {
      const next = nextOf(item.id);
      const days = item.repeat === "once" ? [] : (item.days || []);
      const big = item.enabled;
      return '<article class="sc" data-on="' + item.enabled + '"><div class="sc-top"><strong>' + escape(item.name || this.t("Schedule")) + intelligentMark(item, { master: config.scheduling_enabled === true, t: (k, ...a) => this.t(k, ...a) }) + '</strong>' + this.switchMarkup("sched:" + item.id, item.name || this.t("Schedule"), item.enabled, busy || !admin) + '</div>'
        + (big ? '<div class="nr-main"><div><b class="nr-time">' + escape(this.clockValue(item.time) || "–") + '</b><small>' + escape([this.t(item.mode === "ready_by" ? "Ready by" : "Start"), this.recurrence(item), next ? this.dayLabel(next * 1000) : ""].filter(Boolean).join(" · ")) + '</small></div></div>'
          + (days.length ? '<div class="wd">' + DOW.map((label, i) => '<span data-on="' + days.includes(i) + '">' + escape(this.t(label).slice(0, 1)) + '</span>').join("") + '</div>' : "")
          : '<small class="sc-sub">' + escape([this.clockValue(item.time), this.recurrence(item)].filter(Boolean).join(" · ")) + '</small>')
        + '<div class="sc-foot"><span>' + escape((item.intelligent?.enabled ? (item.intelligent.strategy === "auto" ? "" : this.t(item.intelligent.strategy === "heat" ? "Heat" : "Cool") + " · ") + this.n(item.intelligent.target, 1) : this.n(item.temperature, 1)) + " °C · " + this.t("{0} min", this.n(item.duration, 0))) + '</span>' + (admin ? '<button type="button" class="lnk" data-act="sched-edit:' + escape(item.id) + '"><span>' + escape(this.t("Edit")) + '</span>' + this.icon("mdi:pencil-outline") + '</button>' : "") + '</div></article>';
    };
    const protect = config.battery || {};
    /* P5 WS06: manual operation is the card's own quick panel (precondition_start/stop with its battery and freshness
       checks), shown only in this list, never inside a schedule draft; below the list, the last runs in one line each. */
    const KIND = { start_confirmed: ["mdi:play-circle-outline", "Started", "ok"], stop_confirmed: ["mdi:stop-circle-outline", "Stopped", ""], start_blocked: ["mdi:shield-alert-outline", "Start blocked", "warn"], schedule_skipped: ["mdi:debug-step-over", "Schedule skipped", "warn"], schedule_missed: ["mdi:clock-alert-outline", "Schedule missed", "warn"], start_error: ["mdi:alert-circle-outline", "Start failed", "bad"], stop_error: ["mdi:alert-circle-outline", "Stop failed", "bad"], auto_shutdown: ["mdi:timer-off-outline", "Stopped automatically", ""], intelligent_activated: ["mdi:creation-outline", "Intelligent climate", "ok"], intelligent_skipped: ["mdi:creation-outline", "Skipped: cabin temperature within comfort interval", ""], battery_stop: ["mdi:battery-alert-variant-outline", "Stopped by battery protection", "warn"] };
    const runs = (data.history || []).filter(item => KIND[item.kind]).slice(0, 5);
    const history = '<div class="ed-card cl-hist"><h4>' + escape(this.t("Recent runs")) + '</h4>' + (runs.length ? runs.map(item => { const [icon, label0, tone] = KIND[item.kind]; const label = item.kind.startsWith("intelligent_") ? (INTEL_LABEL[item.reason] || label0) : label0; const name = (config.schedules || []).find(sc => sc.id === item.schedule_id)?.name; return '<div class="ed-row" data-kind="' + escape(item.kind) + '"><span class="cl-hrow">' + this.icon(icon) + '<span><strong>' + escape(this.t(label)) + '</strong><small>' + escape([this.when(Number(item.time) * 1000), name || (item.source === "schedule" ? this.t("Schedule") : item.source === "departure" ? this.t("Departure") : item.source ? this.t("Manual") : "")].filter(Boolean).join(" · ")) + '</small></span></span>' + (tone ? '<span class="chip" data-tone="' + tone + '">' + escape(this.t(tone === "ok" ? "OK" : tone === "bad" ? "Problem" : "Warning")) + '</span>' : "") + '</div>'; }).join("") : '<p class="note">' + escape(this.t("No runs yet.")) + '</p>') + '</div>';
    return '<div class="cl-now" data-pc-now></div><div class="ed-card"><div class="ed-row"><span><strong>' + escape(this.t("Scheduled preconditioning")) + '</strong><small>' + escape(this.t("Master switch")) + '</small></span>' + this.switchMarkup("sched-master", this.t("Scheduled preconditioning"), config.scheduling_enabled === true, busy || !admin) + '</div>'
      + '<div class="ed-row ed-sep"><span class="note">' + escape(this.t("Active: {0}", on)) + '</span>' + (admin && list.length < 20 ? '<button type="button" class="btn1 sm" data-act="sched-new">' + this.icon("mdi:plus") + '<span>' + escape(this.t("New schedule")) + '</span></button>' : "") + '</div>'
      + (list.length ? '<div class="sc-list">' + list.map(card).join("") + '</div>' : '<div class="empty">' + this.icon("mdi:calendar-blank-outline") + '<span>' + escape(this.t("No schedules yet.")) + '</span></div>')
      + '</div>'
      + '<button type="button" class="ed-link" data-act="open:protection">' + this.icon(protect.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline", "lead") + '<span><strong>' + escape(this.t("Battery protection")) + '</strong><small>' + escape(protect.enabled ? this.n(protect.min_soc, 0) + "% · " + this.t("Active") : this.t("Off")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>'
      + history
      + '<button type="button" class="ed-link" data-act="open:comfort">' + this.icon("mdi:car-seat-heater", "lead") + '<span><strong>' + escape(this.t("Comfort defaults")) + '</strong><small>' + escape(this.t("Temperature, duration, seats and steering wheel")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>'
      + this.diagRow("climate", "Checks for scheduled runs and the last result");
  }
  async loadComfort() {
    if (this.comfortIcons) return;
    try { const mod = await import("./companion-precondition.js?v=2.3.0&rev=20261231-36"); this.comfortIcons = mod.COMFORT_ICON_SVG; this.cycleComfort = mod.cycleComfortLevel; }
    catch (_) { this.comfortIcons = {}; } /* without the module the editor still works, the buttons only lose their glyphs */
  }
  openSchedule(item) {
    const config = this.data.precondition?.config || {};
    const d = new Date(); d.setDate(d.getDate() + 1);
    /* a new schedule starts from the canonical page's own defaults (default temperature and duration from settings) */
    const tomorrow = this.UI?.format?.(this.hass)?.dayIso?.(Date.now(), 1) || `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const draft = item ? structuredClone(item) : { name: "", repeat: "weekdays", mode: "ready_by", date: tomorrow, time: "07:30", duration: config.default_duration, temperature: config.default_temperature, days: [0, 1, 2, 3, 4], enabled: true, comfort: {} };
    if (draft.repeat === "daily") draft.days = [0, 1, 2, 3, 4, 5, 6];
    /* Intelligent Climate: off by default; a new configuration starts from the Comfort Defaults temperature, and a schedule
       that never had one is saved without it (it keeps running exactly as before) */
    draft.intelligent = item?.intelligent ? { ...item.intelligent } : intelligentStart(config.default_temperature);
    this.placeBack = this.holdPlace();
    this.parentSheet = "schedules";
    this.sheetKind = "schedule-edit";
    this.editor = { kind: "schedule-edit", draft, isNew: !item, error: "" };
    this.sheetBack = () => this.backToSchedules(); /* Escape returns to the list, like Back */
    const sheet = this.shadowRoot.querySelector(".cc-sheet");
    if (sheet) {
      sheet.dataset.kind = "schedule-edit";
      sheet.dataset.size = "task"; sheet.closest(".cc-veil").dataset.size = "task";
      const sp = this.sheetSpec("schedule-edit"); this.sheetHeadPlain({ title: this.t(item ? "Edit schedule" : "New schedule"), subtitle: this.t(sp.subtitle), icon: sp.icon });
      this.sheetArt("schedule-edit");
      sheet.querySelector(".sh-foot")?.remove();
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save"), item ? '<button type="button" class="btn2 danger icon-btn" data-act="sched-delete" aria-label="' + escape(this.t("Delete")) + '" title="' + escape(this.t("Delete")) + '">' + this.icon("mdi:trash-can-outline") + '</button>' : ""));
      sheet.querySelector(".sh-body").scrollTop = 0;
    }
    this.paintEditor();
  }
  /* Schedule editor: the time large on top, Ready by / Start at, the days, and one line for everything else that opens where
     it stands: temperature, duration, the car's seat and steering-wheel controls, Intelligent Climate, Repeat or Once, the
     name. The backend's ranges stay: 18–32 °C in 0.5 steps, 1 to the car's maximum minutes. While Intelligent Climate is on,
     the temperature is its cabin target (the schedule's own temperature stays stored and is used again without it). */
  scheduleEditorMarkup(ed) {
    const K = this.UI.kit, s = ed.draft, data = this.data.precondition || {}, options = data.comfort_options, o = this.climateFmt();
    const once = s.repeat === "once", days = s.days || [], smart = s.intelligent?.enabled === true, live = this.scheduleTexts(s);
    const fold = (key, icon, title, value, content) => K.row({ icon: this.icon(icon), title: this.t(title), tag: "button", attrs: { "data-act": "ed-fold:" + key, "aria-expanded": String(ed.fold === key) }, end: K.value(value, { chev: true, attrs: { "data-se-val": key } }) })
      + (ed.fold === key ? '<div class="dk-fold">' + content() + '</div>' : "");
    const step = field => delta => ({ "data-ed-step": field, "data-v": delta }), set = field => () => ({ "data-ed-set": field });
    const seats = this.comfortMarkup(s.comfort || {}, options);
    const rows = [
      fold("temperature", "mdi:thermometer", "Temperature", live.temperature, () => temperatureRing({ ...o, temperature: live.degrees, short: true, size: 180, tempAttr: { "data-ed": smart ? "int-target" : "temperature" }, stepAttr: step("temperature") }) + temperatureChoice({ ...o, temperature: live.degrees, attr: set("temperature") })),
      fold("duration", "mdi:timer-outline", "Duration", live.duration, () => durationChoice({ ...o, duration: Number(s.duration), max: data.max_minutes, attr: set("duration") }) + minuteStepper({ ...o, duration: Number(s.duration), attr: step("duration") })),
      seats ? fold("comfort", "mdi:car-seat-heater", "Seats & steering wheel", comfortSummary(options, s.comfort, o.t), () => '<div class="pcc">' + seats + '</div>') : "",
      K.row({ icon: this.icon("mdi:creation-outline"), title: this.t("Only when needed"), sub: this.t("Intelligent Climate"), end: this.switchMarkup("ed-intelligent", this.t("Intelligent Climate"), smart, false) }) + (smart ? '<div class="dk-fold">' + this.intelligentMarkup(s, data) + '</div>' : ""),
      fold("repeat", "mdi:repeat", "Repeat", this.t(once ? "Once" : "Every week"), () => K.seg({ label: this.t("Repeat"), value: once ? "once" : "repeat", extra: { "data-ed-set": "once" }, items: [["repeat", this.t("Every week")], ["once", this.t("Once")]] })),
      '<label class="dk-row">' + K.icon(this.icon("mdi:tag-outline")) + '<span class="dk-x">' + escape(this.t("Name")) + '</span><input class="dk-in" type="text" maxlength="60" data-ed="name" value="' + escape(s.name || "") + '" placeholder="' + escape(this.t("Schedule")) + '" aria-label="' + escape(this.t("Schedule name")) + '"></label>',
      ed.isNew ? "" : K.row({ cls: "se-en", icon: this.icon("mdi:power"), title: this.t("Schedule enabled"), sub: this.t(s.enabled !== false ? "Ready for scheduled execution" : "Schedule will not run"), attrs: { "data-on": String(s.enabled !== false) }, subAttrs: { "data-en-sub": true }, end: this.switchMarkup("ed-enabled", this.t("Schedule enabled"), s.enabled !== false, false) }),
    ];
    return '<div class="se dk" data-pcc-scope>'
      + '<label class="dk-clock"><small>' + escape(this.t(s.mode === "ready_by" ? "Ready by" : "Start at")) + '</small><b data-se-clock aria-hidden="true">' + K.clock(this.clockValue(s.time)) + '</b><input type="time" data-ed="time" value="' + escape(s.time || "") + '" required aria-label="' + escape(this.t(s.mode === "ready_by" ? "Ready by" : "Start at")) + '"></label>'
      + K.chips([K.chip(live.summary, { attrs: { "data-se-sum": true } })])
      + K.seg({ label: this.t("Mode"), value: s.mode, cls: "se-mode", extra: { "data-ed-set": "mode" }, items: [["ready_by", this.t("Ready by")], ["start", this.t("Start at")]] })
      + (once ? K.time({ type: "date", icon: this.icon("mdi:calendar-month-outline"), label: this.t("Date"), text: s.date ? this.dateOnly(s.date) : "", value: s.date, cls: "se-date", attrs: { "data-ed": "date" } })
        : '<div class="dk-days se-days" role="group" aria-label="' + escape(this.t("Days")) + '">' + DOW.map((label, i) => '<button type="button" data-ed-day="' + i + '" aria-pressed="' + days.includes(i) + '" aria-label="' + escape(this.t(label)) + '">' + escape(this.t(label).slice(0, 1)) + '</button>').join("") + '</div>')
      + K.list(rows)
      + (data.config?.scheduling_enabled === false && s.enabled !== false ? K.box(this.t("Scheduled preconditioning is switched off, so this schedule will not run until it is turned on."), { icon: this.icon("mdi:pause-circle-outline") }) : "")
      + '<p class="dk-note" data-se-note' + (live.note ? "" : " hidden") + '>' + escape(live.note) + '</p>'
      + this.batteryReminder(data) + '</div>';
  }
  /* The number and text helpers that the shared climate controls take. */
  climateFmt() { return { t: (k, ...a) => this.t(k, ...a), n: (v, d) => this.n(v, d), icon: name => this.icon(name) }; }
  /* Everything of a schedule draft that is written in words: used for the first paint and for every live change. */
  scheduleTexts(s) {
    const degrees = Number(s.intelligent?.enabled === true ? s.intelligent.target : s.temperature), minutes = Number(s.duration), days = s.days || [];
    const temperature = this.n(degrees, Number.isInteger(degrees) ? 0 : 1) + " °C", duration = this.t("{0} min", this.n(minutes, 0));
    const when = s.repeat === "once" ? this.recurrence(s) : this.recurrence({ ...s, repeat: days.length === 7 ? "daily" : "custom", days });
    const at = /^(\d{2}):(\d{2})$/.exec(s.time || ""), begin = at ? (Number(at[1]) * 60 + Number(at[2]) - minutes + 1440) % 1440 : null;
    return { degrees, temperature, duration, summary: when ? [when, temperature, duration].join(" · ") : this.t("Choose at least one weekday"),
      note: s.mode === "ready_by" && begin !== null ? this.t("It starts at {0}, so the cabin may not reach the target in time.", this.clockValue(String(Math.floor(begin / 60)).padStart(2, "0") + ":" + String(begin % 60).padStart(2, "0"))) : "" };
  }
  liveSchedule() {
    const ed = this.editor, root = this.shadowRoot.querySelector(".cc-sheet .sh-body"); if (ed?.kind !== "schedule-edit" || !root) return;
    const live = this.scheduleTexts(ed.draft), put = (mark, text) => { const el = root.querySelector(mark); if (el && el.textContent !== text) el.textContent = text; };
    const clock = root.querySelector("[data-se-clock]"), html = this.UI.kit.clock(this.clockValue(ed.draft.time)); if (clock && clock.innerHTML !== html) clock.innerHTML = html;
    put("[data-se-sum] span", live.summary);
    for (const key of ["temperature", "duration"]) { const el = root.querySelector('[data-se-val="' + key + '"]'); if (el?.firstChild) el.firstChild.nodeValue = live[key]; }
    const date = root.querySelector(".se-date>b"); if (date) date.textContent = ed.draft.date ? this.dateOnly(ed.draft.date) : "—";
    const note = root.querySelector("[data-se-note]"); if (note) { note.hidden = !live.note; note.textContent = live.note; }
    if (ed.error) { ed.error = ""; root.querySelector(".ed-err")?.remove(); }
  }
  /* A new temperature or duration in the open editor: the draft and the same controls change, nothing is painted anew. */
  setClimate(field, value) {
    const ed = this.editor, s = ed.draft, smart = field === "temperature" && ed.kind === "schedule-edit" && s.intelligent?.enabled === true;
    /* the cabin target of Intelligent Climate stays inside the interval that its activation range allows */
    if (smart) s.intelligent = intelligentSet(s.intelligent, "target", value); else s[field] = climateStep(field, value, 0, Number(this.data.precondition?.max_minutes) || 15);
    paintClimate(this.shadowRoot.querySelector(".cc-sheet [data-pcc-scope]"), field, smart ? s.intelligent.target : s[field], this.climateFmt());
    if (ed.kind === "schedule-edit") { this.liveSchedule(); this.liveIntelligent(); }
    this.applyState();
  }
  climateNow(field) { const ed = this.editor, s = ed.draft; return Number(field === "temperature" && ed.kind === "schedule-edit" && s.intelligent?.enabled === true ? s.intelligent.target : s[field]); }
  /* Intelligent Climate, unfolded under its switch: ONE interactive activation range and what the schedule would do now. The
     range and the target move in place while dragged; nothing is redrawn or requested until the schedule is saved. An existing
     Heat-only or Cool-only schedule keeps its behaviour until it is switched to automatic. */
  intelligentMarkup(s, data) {
    const cfg = s.intelligent || intelligentStart(data.config?.default_temperature), o = this.climateFmt();
    const cabin = { temperature: data.cabin?.temperature, status: data.cabin?.status || "unavailable" };
    const reveal = !!this.editor?.reveal; if (this.editor) this.editor.reveal = false;
    return intelligentControls({ ...o, cfg, cabin, reveal, convertAttr: v => 'data-ed-set="int-strategy" data-v="' + v + '"', problem: intelligentProblem(cfg) }) + (cfg.enabled ? intelligentPreview({ ...o, cfg, cabin }) : "");
  }
  /* The preview of the open schedule, replaced alone (the editor is never redrawn while a handle or the target moves). */
  liveIntelligent() {
    const ed = this.editor, prev = this.shadowRoot.querySelector(".cc-sheet .ic-prev"); if (!ed || ed.kind !== "schedule-edit" || !prev) return;
    const data = this.data.precondition || {}, cfg = ed.draft.intelligent; if (!cfg?.enabled) return;
    const cabin = { temperature: data.cabin?.temperature, status: data.cabin?.status || "unavailable" };
    const html = intelligentPreview({ t: (k, ...a) => this.t(k, ...a), n: (v, d) => this.n(v, d), icon: name => this.icon(name), cfg, cabin });
    if (prev.outerHTML !== html) prev.outerHTML = html;
  }
  /* Wires the range handles of the open editor. Called after every full paint; the old handles die with their markup. */
  bindIntelligentRange(body) {
    const ed = this.editor, box = body.querySelector(".ir"); if (!box || ed?.kind !== "schedule-edit") return;
    bindIntelligentRange(box, { t: (k, ...a) => this.t(k, ...a), n: (v, d) => this.n(v, d), cfg: () => ed.draft.intelligent,
      apply: next => { ed.draft.intelligent = next; }, live: () => this.liveIntelligent(), done: () => this.liveIntelligent() });
  }
  /* The existing Battery protection setting, as a one-line reminder; it still applies to every start. */
  batteryReminder(data) {
    const b = data.config?.battery || {};
    return '<div class="ic-prot">' + this.icon(b.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline") + '<span>' + escape(this.t("Battery protection")) + '</span><b>' + escape(b.enabled ? this.n(b.min_soc, 0) + "%" : this.t("Off")) + '</b></div>';
  }
  /* Comfort defaults (Settings): what a manual Start uses and where a new schedule starts. Existing schedules keep their
     own values; nothing is sent to the car. */
  comfortDefaultsMarkup(ed) {
    const K = this.UI.kit, data = this.data.precondition || {}, d = ed.draft, options = data.comfort_options, o = this.climateFmt(), exact = ed.fold === "exact";
    return '<div class="se dk" data-pcc-scope>'
      + temperatureRing({ ...o, temperature: Number(d.temperature), short: true, size: 180, tempAttr: { "data-ed": "temperature" }, stepAttr: delta => ({ "data-ed-step": "temperature", "data-v": delta }) })
      + K.label(this.t("Duration"), '<button type="button" class="dk-lk" data-accent data-act="ed-fold:exact" aria-expanded="' + exact + '">' + escape(this.t("Exact minutes")) + '</button>')
      + durationChoice({ ...o, duration: Number(d.duration), max: data.max_minutes, keep: [ed.start.duration], attr: () => ({ "data-ed-set": "duration" }) })
      + (exact ? minuteStepper({ ...o, duration: Number(d.duration), attr: delta => ({ "data-ed-step": "duration", "data-v": delta }) }) : "")
      + comfortRows({ ...o, options, comfort: d.comfort, open: ed.fold, foldAttr: area => ({ "data-act": "ed-fold:" + area }), levelAttr: (area, kind) => ({ "data-ed-comfort": area + ":" + kind }), wheel: this.switchMarkup("ed-wheel", this.t("Steering wheel heating"), d.comfort?.steering_wheel === "on", false) })
      + K.note(this.t("Every new schedule starts from these values. Existing schedules do not change.")) + '</div>';
  }
  /* The car's own comfort controls, drawn with the vehicle card's seat and steering-wheel icons (companion-precondition.js):
     one tap steps a level (off, 1, 2, 3, off), heating warm and ventilation cool; a seat is heated or ventilated, never both.
     The stored values are the ones the Preconditioning page writes ("heat2", "vent1", "on"). */
  comfortMarkup(c, options) {
    const svg = this.comfortIcons || {};
    return comfortControls({ options, comfort: c, t: k => this.t(k), attr: key => 'data-ed-cmf="' + key + '"', glyph: name => '<svg class="ci" viewBox="0 0 24 24" aria-hidden="true">' + (svg[name] || "") + '</svg>' });
  }


  /* Automation protection: the threshold (10–50 % in 5 % steps, "at or below") as a ring with a mark where the battery is
     now, the policy switches with the threshold in their own words, and the retry/verification checks folded away. */
  protectionRing(b) {
    const min = Number(b.min_soc), soc = this.data.precondition?.battery?.soc, known = soc !== null && soc !== undefined && Number.isFinite(Number(soc));
    return { size: 222, from: 0, to: min / 100, mark: known ? Number(soc) / 100 : null, off: !b.enabled, tone: b.enabled ? "charge" : "neutral", icon: this.icon(b.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline"),
      value: this.n(min, 0), unit: "%", sub: this.t(b.enabled ? "minimum battery" : "protection is off"), label: this.t("Minimum level") + " " + this.n(min, 0) + "%" + (known ? ". " + this.t("Last reported battery: {0}%", this.n(soc, 0)) : "") };
  }
  /* What the rules mean for the battery as it was last reported; the backend decides again at every start. */
  protectionNow(b) {
    const now = this.data.precondition?.battery || {}, soc = now.soc;
    if (soc === null || soc === undefined || !Number.isFinite(Number(soc))) return { text: this.t("No battery reading yet"), tone: "neutral" };
    const reading = this.t(now.fresh === false ? "Last reading {0}%" : "Now {0}%", this.n(soc, 0)); if (!b.enabled) return { text: reading, tone: "neutral" };
    const blocked = b.block_start && Number(soc) <= Number(b.min_soc) && !(now.charging && !b.while_charging);
    return { text: reading + " · " + this.t(blocked ? "start not allowed" : "start allowed"), tone: blocked ? "warn" : "ok" };
  }
  protectionTexts(b) { const min = this.n(b.min_soc, 0); return { block_start: this.t("Don’t start at {0}% or below", min), auto_stop: this.t("Stop at {0}%", min) }; }
  protectionMarkup(ed) {
    const K = this.UI.kit, b = ed.battery, a = ed.adv, admin = this.admin(), now = this.protectionNow(b), texts = this.protectionTexts(b);
    const row = (key, title, sub, icon) => K.row({ icon: icon ? this.icon(icon) : "", title, sub, attrs: { "data-pr-row": key }, end: this.switchMarkup("pr:" + key, title, b[key] === true, !admin || (key !== "enabled" && !b.enabled)) });
    const num = (key, label, unit, min, max, step) => '<label class="dk-row"><span class="dk-x">' + escape(this.t(label)) + '<small>' + escape((this.n(min, 0) + "–" + this.n(max, 0) + " " + unit).trim()) + '</small></span><input class="num" type="number" inputmode="numeric" data-ed="adv:' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + escape(String(a[key] ?? b[key] ?? "")) + '"' + (admin ? "" : " disabled") + '></label>';
    return '<div class="dk pr" data-on="' + (b.enabled === true) + '"><div class="pr-ring">' + K.ring(this.protectionRing(b)) + '</div>'
      + K.chips([K.chip(now.text, { tick: true, tone: now.tone, cls: "pr-now" })])
      + '<input class="rng" type="range" min="10" max="50" step="5" data-ed="min_soc" value="' + escape(String(b.min_soc)) + '" style="--p:' + this.protectionFill(b) + '" aria-label="' + escape(this.t("Minimum level")) + '" aria-valuetext="' + escape(this.n(b.min_soc, 0) + "%") + '"' + (admin && b.enabled ? "" : " disabled") + '>'
      + K.list([row("enabled", this.t("Battery protection"), "", ""), row("block_start", texts.block_start, this.t("Preconditioning does not begin"), "mdi:play-circle-outline"), row("auto_stop", texts.auto_stop, this.t("Sends STOP if it is running"), "mdi:stop-circle-outline"), row("while_charging", this.t("Also while charging"), this.t("Applies with the cable plugged in too"), "mdi:ev-station")])
      + K.list(K.row({ title: this.t("Retries and checks"), sub: this.t("For advanced users"), tag: "button", attrs: { "data-act": "adv-toggle", "aria-expanded": String(!!ed.open) }, end: K.chev(true) })
        + (ed.open ? num("max_age", "Battery reading age", "s", 300, 7200, 60) + num("max_attempts", "Start attempts", "", 1, 3, 1) + num("retry_delay", "Retry delay", "s", 10, 120, 5) + num("verify_timeout", "Verification time", "s", 30, 180, 5) : "")) + '</div>';
  }
  protectionFill(b) { return ((Number(b.min_soc) - 10) / 40 * 100).toFixed(1) + "%"; }
  liveProtection(input) {
    const root = this.shadowRoot.querySelector(".cc-sheet .pr"), b = this.editor.battery; if (!root) return;
    const now = this.protectionNow(b), chip = root.querySelector(".pr-now"), texts = this.protectionTexts(b);
    this.UI.kit.paint(root.querySelector(".dk-ring"), this.protectionRing(b));
    chip.dataset.dk = now.tone; chip.querySelector("span").textContent = now.text;
    for (const [key, text] of Object.entries(texts)) { const row = root.querySelector('[data-pr-row="' + key + '"]'); row.querySelector(".dk-x").firstChild.nodeValue = text; row.querySelector("input").setAttribute("aria-label", text); }
    input.style.setProperty("--p", this.protectionFill(b)); input.setAttribute("aria-valuetext", this.n(b.min_soc, 0) + "%");
  }
  /* Draft edits: inputs only change the draft (and repaint what depends on it); nothing is written here. */
  onEditorInput(target, final) {
    const ed = this.editor; if (!ed) return false;
    const key = target.dataset.ed; if (!key) return false;
    if (ed.kind === "plan" && (key === "pl-start" || key === "pl-end")) {
      ed.draft[key === "pl-start" ? "start" : "end"] = target.value;
      /* the field keeps its focus: a browser reports every typed part of a time as a change */
      const root = this.shadowRoot.querySelector(".cc-sheet .sh-body"), sub = root?.querySelector("[data-pe-sub]"); ed.error = ""; root?.querySelector(".ed-err")?.remove();
      if (sub) sub.textContent = this.planCtl.planSub(ed.draft);
      if (root) this.planCtl.planLive(root, ed.draft, this.icon("mdi:lightning-bolt"));
      this.applyState(); return true;
    }
    if (ed.kind === "charge" && key === "target") {
      /* The slider moves by 1 %, but a new save uses the canonical steps (standard up to the fine boundary, then fine):
         the draft and every readout take the nearest accepted value. While the finger or mouse is down the input's own
         value is NOT rewritten (writing it during the gesture makes touch dragging jump); the thumb is placed on the
         accepted value once the gesture ends (change). The keyboard has its own steps (onKey). */
      const ui = window.__DEEPAL_COMPANION_UI, range = this.targetRange(), value = ui.chargeTargetSnap(Number(target.value), range);
      ed.target = value;
      if (final) { target.value = String(ui.chargeTargetSliderValue(value, range)); this.paintEditor(); }
      else this.liveGauge(ed.target, target, Number(target.value));
      return true;
    }
    /* the range is never replaced during a drag: the same element shows the value; the draft is kept on every step and
       the editor is redrawn once the gesture ends (change) */
    if (ed.kind === "comfort" && key === "temperature") { this.setClimate(key, Number(target.value)); return true; }
    if (ed.kind === "schedule-edit") {
      const s = ed.draft;
      if (key === "temperature" || key === "int-target") { this.setClimate("temperature", Number(target.value)); return true; }
      /* a browser reports every typed part of a time or a date as a change: the field keeps its focus and the words follow */
      if (key === "name") s.name = target.value; else if (key === "time") s.time = target.value; else if (key === "date") s.date = target.value;
      if (key !== "name") this.liveSchedule();
      return true;
    }
    if (ed.kind === "protection") {
      if (key === "min_soc") { ed.battery.min_soc = Number(target.value); this.liveProtection(target); return true; }
      if (key.startsWith("adv:")) { const name = key.slice(4), value = target.value === "" ? null : Number(target.value); if (name === "max_age") ed.battery.max_age = value; else ed.adv[name] = value; return true; }
    }
    return false;
  }
  liveGauge(value, range, pos) {
    const box = this.shadowRoot.querySelector(".cc-sheet .ed-gauge"); if (!box) return;
    box.innerHTML = this.segRing(value);
    const lim = this.targetRange(), ui = window.__DEEPAL_COMPANION_UI;
    /* the fill follows the thumb while it is dragged, and the accepted value when it is placed (keys, presets) */
    range.style.setProperty("--p", this.targetFill(pos ?? ui.chargeTargetSliderValue(value, lim), lim) + "%");
    range.dataset.off = String(value === lim.off);
    range.setAttribute("aria-valuetext", value > 0 ? this.n(value, 0) + "%" : this.t("None"));
    const val = this.shadowRoot.querySelector(".cc-sheet [data-ct-val]"); if (val) val.textContent = value > 0 ? this.n(value, 0) + "%" : this.t("None");
    const info = this.shadowRoot.querySelector(".cc-sheet [data-ct-info]"); if (info) { const [text, tone] = this.chargeInfo(value); info.textContent = text; info.parentElement.dataset.tone = tone; }
    for (const button of this.shadowRoot.querySelectorAll('.cc-sheet [data-ed-set="target"]')) button.setAttribute("aria-pressed", String(Number(button.dataset.v) === value));
    const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]'); if (apply) apply.disabled = value === this.editor.start;
  }
  onEditorClick(button) {
    const ed = this.editor; if (!ed) return false;
    if (button.dataset.edSet) {
      const field = button.dataset.edSet, v = button.dataset.v;
      if (field === "temperature" || field === "duration") { this.setClimate(field, Number(v)); return true; }
      if (ed.kind === "charge") ed.target = Number(v);
      else if (ed.kind === "plan" && field === "pl-full") ed.draft.full = v === "1";
      else if (ed.kind === "schedule-edit" && field === "mode") ed.draft.mode = v;
      else if (ed.kind === "schedule-edit" && field === "int-strategy") ed.draft.intelligent = { ...ed.draft.intelligent, strategy: v };
      else if (ed.kind === "schedule-edit" && field === "once") { ed.draft.repeat = v === "once" ? "once" : "custom"; if (v !== "once" && !(ed.draft.days || []).length) ed.draft.days = [0, 1, 2, 3, 4]; }
      this.paintEditor(); return true;
    }
    if (button.dataset.edDay !== undefined) {
      const day = Number(button.dataset.edDay), days = new Set(ed.draft.days || []);
      days.has(day) ? days.delete(day) : days.add(day);
      ed.draft.days = [...days].sort((a, b) => a - b); ed.draft.repeat = "custom"; this.paintEditor(); return true;
    }
    if (button.dataset.edStep) { const field = button.dataset.edStep; this.setClimate(field, this.climateNow(field) + Number(button.dataset.v)); return true; }
    if (button.dataset.edCmf) {
      ed.draft.comfort = this.cycleComfort ? this.cycleComfort(this.data.precondition?.comfort_options, ed.draft.comfort || {}, button.dataset.edCmf) : ed.draft.comfort;
      this.paintEditor(); return true;
    }
    if (button.dataset.edComfort) {
      const [area, kind] = button.dataset.edComfort.split(":"), n = Number(button.dataset.v);
      const comfort = { ...(ed.draft.comfort || {}) };
      if (n) comfort[area] = kind + n; else if (String(comfort[area] || "").startsWith(kind)) delete comfort[area];
      ed.draft.comfort = comfort; this.paintEditor(); return true;
    }
    return false;
  }
  onEditorToggle(key, on, input) {
    const ed = this.editor; if (!ed) return false;
    if (key === "ed-enabled") {
      /* only the draft and the row itself change: no repaint, so focus and scroll stay where they are; Save schedule persists it */
      ed.draft.enabled = on;
      const row = input?.closest?.(".se-en");
      if (row) { row.dataset.on = String(on); row.querySelector("[data-en-sub]").textContent = this.t(on ? "Ready for scheduled execution" : "Schedule will not run"); }
      return true;
    }
    if (key === "ed-intelligent") { ed.draft.intelligent = { ...ed.draft.intelligent, enabled: on }; ed.reveal = on; this.paintEditor(); return true; }
    if (key === "pl-on" && ed.kind === "plan") { ed.draft.on = on; this.paintEditor(); return true; }
    if (key === "ed-wheel") { const c = { ...(ed.draft.comfort || {}) }; if (on) c.steering_wheel = "on"; else delete c.steering_wheel; ed.draft.comfort = c; this.applyState(); return true; }
    if (key.startsWith("pr:")) { ed.battery[key.slice(3)] = on; this.paintEditor(); return true; }
    return false;
  }
  /* The one write of each quick editor, through the existing operation; a failure keeps the sheet open with the error
     and the true stored state, and is never followed by a second write. */
  async applyEditor() {
    const ed = this.editor; if (!ed || ed.busy || !(ed?.kind === "plan" ? this.planCan() : this.admin()) || this.offline) return;
    if (ed.kind === "plan") {
      /* the car changed a field while the person was typing: never send the old value (the same rule as the vehicle card) */
      const news = this.planCtl.planNews(ed.draft, ed.seen, false); if (news) ed.start = ed.seen.car;
      if (news === "paint") { ed.error = this.planCtl.planProblem(ed.draft) || this.t("The plan changed in the car. Check it and press Save again."); this.paintEditor(); this.planReload("plan_debug_get"); return; }
    }
    ed.busy = true; ed.error = ""; this.paintEditor();
    try {
      if (ed.kind === "plan") {
        /* the card's own checks and commands; a failure keeps the editor open with the error */
        const problem = this.planCtl.planProblem(ed.draft);
        if (problem) { ed.busy = false; ed.error = problem; this.paintEditor(); return; }
        await this.planCtl.planSend(ed.draft);
        this.page.status?.(this.t("Charge plan sent to the car"), "success"); this.closeSheet(); return;
      }
      if (ed.kind === "charge") {
        if (ed.target !== ed.start) { const saved = await this.page.patch({ charge_target: ed.target }); if (saved?.ok === false) throw saved.error; }
        this.page.status?.(this.t("Saved"), "success"); this.closeSheet(); return;
      }
      if (ed.kind === "schedule-edit") {
        const item = { ...ed.draft }; const config = this.data.precondition?.config || {};
        if (item.repeat !== "once") { const days = item.days || []; item.repeat = days.length === 7 ? "daily" : "custom"; }
        if (!this.data.precondition?.comfort_options) delete item.comfort;
        /* a schedule that never had Intelligent Climate and does not use it is sent without it, so it stays exactly as it was */
        const had = item.id && (config.schedules || []).find(x => x.id === item.id)?.intelligent;
        if (!had && item.intelligent?.enabled !== true) delete item.intelligent;
        const list = item.id ? (config.schedules || []).map(s => s.id === item.id ? item : s) : [...(config.schedules || []), item];
        this.data.precondition = await this.req("precondition_set", { value: { schedules: list } });
        this.page.status?.(this.t("Schedule saved."), "success");
        ed.busy = false; return this.backToSchedules();
      }
      if (ed.kind === "comfort") {
        const patch = {};
        if (ed.draft.temperature !== ed.start.temperature) patch.default_temperature = ed.draft.temperature;
        if (ed.draft.duration !== ed.start.duration) patch.default_duration = ed.draft.duration;
        if (JSON.stringify(ed.draft.comfort) !== JSON.stringify(ed.start.comfort)) patch.manual_comfort = { ...ed.draft.comfort };
        if (Object.keys(patch).length) this.data.precondition = { ...(this.data.precondition || {}), ...(await this.req("precondition_set", { value: patch })) };
        this.page.status?.(this.t("Saved"), "success"); this.closeSheet(); return;
      }
      if (ed.kind === "protection") {
        const config = this.data.precondition?.config || {};
        const patch = { battery: { ...(config.battery || {}), ...ed.battery } };
        for (const [key, value] of Object.entries(ed.adv)) if (value !== null && value !== undefined && value !== config[key]) patch[key] = value;
        this.data.precondition = await this.req("precondition_set", { value: patch });
        this.page.status?.(this.t("Saved"), "success"); this.closeSheet(); return;
      }
    } catch (error) {
      if (this.editor === ed) { ed.busy = false; ed.error = this.UI?.tError?.(error?.message) || error?.message || String(error); this.paintEditor(); }
    }
  }
  validSchedule() {
    const ed = this.editor, s = ed.draft;
    const fail = text => { ed.error = this.t(text); this.paintEditor(); return false; };
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.time || ""))) return fail("Choose a start time");
    if (s.repeat === "once" && !s.date) return fail("Choose a date for a one-time schedule");
    if (s.repeat !== "once" && !(s.days || []).length) return fail("Choose at least one weekday");
    const problem = intelligentProblem(s.intelligent); if (problem) return fail(problem);
    ed.error = ""; return true;
  }
  backToSchedules() {
    const sheet = this.shadowRoot.querySelector(".cc-sheet"); if (!sheet) return;
    this.sheetKind = "schedules"; this.parentSheet = null; this.sheetBack = null; sheet.dataset.kind = "schedules";
    { const sp = this.sheetSpec("schedules"); sheet.dataset.size = sp.size; sheet.closest(".cc-veil").dataset.size = sp.size; this.sheetHeadPlain({ title: this.t(sp.title), subtitle: this.t(sp.subtitle), icon: sp.icon }); this.sheetArt("schedules"); } sheet.querySelector(".sh-foot")?.remove();
    this.editor = { kind: "schedules" }; this.paintEditor();
    this.placeBack?.(); this.placeBack = null;
  }
  async toggleSchedule(id, on) {
    const config = this.data.precondition?.config || {};
    await this.savePrecondition({ schedules: (config.schedules || []).map(s => s.id === id ? { ...s, enabled: on } : s) }, "sched:" + id);
    if (this.editor?.kind === "schedules") this.paintEditor();
  }
  async deleteSchedule() {
    const ed = this.editor; if (!ed?.draft?.id) return;
    const ask = this.UI?.confirm;
    const ok = ask ? await ask(this.t("Delete this schedule?"), this.t("The schedule is removed. Sessions that already ran stay in the history."), this.t("Delete")) : false;
    if (!ok || this.editor !== ed) return;
    ed.busy = true; this.paintEditor();
    try {
      const config = this.data.precondition?.config || {};
      this.data.precondition = await this.req("precondition_set", { value: { schedules: (config.schedules || []).filter(s => s.id !== ed.draft.id) } });
      this.page.status?.(this.t("Schedule deleted."), "success"); ed.busy = false; this.backToSchedules();
    } catch (error) { ed.busy = false; ed.error = this.UI?.tError?.(error?.message) || error?.message || String(error); this.paintEditor(); }
  }

  /* ---------- energy workspace ---------- */
  /* The period's sessions. First choice: the existing date-range read ("sessions", the same rows and pricing as the
     pages), so the list is complete for the period whatever its length, with location and sort applied to that full
     set. An older backend without it falls back to the newest-first pages: they are read in bounded steps (8 pages per
     step), the list says when the period is not fully reached and offers to continue, and never says "no charges" for
     a period it has not reached. A newer request (period, step, filter or sort) always wins over an older one. */
  async loadSessions(append = false) {
    const state = this.energy;
    if (!state) return;
    const gen = state.gen = (state.gen || 0) + 1, range = this.periodRange();
    if (!append && state.day != null && !(state.day >= range.start && state.day <= range.end)) state.day = null;
    state.loading = "busy"; if (!append) state.complete = false; this.paintEnergy();
    const live = () => this.energy === state && state.gen === gen;
    try {
      if (!append && state.rangeRead !== false) {
        try {
          const [rows, meta] = await Promise.all([
            this.req("sessions", { start_time: range.start_time, end_time: range.end_time }),
            state.locations?.length ? null : this.req("sessions_page", { limit: 1 }).catch(() => null),
          ]);
          if (!live()) return;
          if (!Array.isArray(rows)) throw Error("Unknown Companion operation");
          if (meta?.locations) state.locations = meta.locations;
          state.all = rows.filter(row => Number(row.s) >= range.start && Number(row.s) <= range.end);
          state.rows = this.sortSessions(this.locationSessions(state.all, state.location), state.sort);
          state.mode = "range"; state.complete = true; state.more = false; state.next = null; state.error = "";
          this.loadCompare();
          return;
        } catch (error) {
          if (!live()) return;
          if (!/Unknown Companion operation|Unknown command|not supported/i.test(error?.message || "")) throw error;
          state.rangeRead = false;
        }
      }
      state.mode = "pages"; this.loadCompare();
      let steps = 0;
      for (;;) {
        const page = await this.req("sessions_page", { limit: 25, location: state.location || "", sort: state.sort, ...(append && state.next != null ? { before: state.next } : {}) });
        if (!live()) return;
        if (state.sort !== "newest" && page.sort !== state.sort) throw Error(this.t("Restart Home Assistant to load database sorting, then try again."));
        const known = new Set((append ? state.rows : []).map(row => row.id ?? row.s));
        const fetched = (page.rows || []).filter(row => !known.has(row.id ?? row.s));
        state.page = page; state.rows = append ? [...state.rows, ...fetched] : fetched; append = true;
        state.next = page.next_before; state.locations = page.locations || state.locations || [];
        const oldest = (page.rows || []).reduce((min, row) => Math.min(min, Number(row.s)), Infinity);
        /* complete: nothing older exists, or (newest first) the pages went past the period's start */
        state.complete = !page.has_more || (state.sort === "newest" && oldest < range.start);
        state.more = !state.complete && page.next_before != null;
        /* one step reads at most 8 pages; "Continue loading" resumes from the saved cursor */
        if (!state.more || ++steps >= 8) break;
      }
      state.error = "";
    } catch (error) { if (live()) { state.error = error?.message || String(error); state.complete = false; } }
    finally { if (live()) { state.loading = false; this.paintEnergy(); } }
  }
  /* A day picked on the chart (tap, click, Enter): the list shows only that day's charges with a short summary; the
     same day again, or Clear, shows the whole period. */
  selectDay(day) {
    const state = this.energy; if (!state) return;
    const key = Number(day); state.day = state.day === key ? null : key;
    const refocus = this.shadowRoot.activeElement?.closest?.(".c-bar");
    this.paintEnergy();
    const bar = this.shadowRoot.querySelector('.cc-sheet .en-chart .c-bar[data-day="' + key + '"]');
    if (bar) { bar.setAttribute("data-sel", "true"); bar.setAttribute("aria-pressed", String(state.day === key)); if (refocus) bar.focus({ preventScroll: true }); }
  }
  /* The previous period over the same elapsed time (a running month is compared with the same days of the last one). */
  previousRange() {
    const cur = this.periodRange(), span = cur.end - cur.start;
    let start, end;
    if (cur.custom) { end = cur.start - 1; start = end - span; }
    else if (this.period === "month") { const d = new Date(cur.start); start = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); const full = new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1; end = Math.min(full, start + span); }
    else if (this.period === "week") { start = cur.start - 7 * DAY; end = start + span; }
    else { end = cur.start - 1; start = end - span; }
    return { start, end, start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString(), partial: cur.offset === 0 && this.period !== "d30" };
  }
  async loadCompare() {
    const state = this.energy; if (!state || state.tab === "fuel") return;
    const range = this.previousRange(), key = range.start_time + range.end_time;
    if (state.compare?.key === key) return;
    state.compare = { key, loading: true };
    try {
      const prev = await this.req("charging_dashboard", { start_time: range.start_time, end_time: range.end_time });
      if (this.energy !== state || state.compare?.key !== key) return;
      state.compare = { key, period: prev?.period || null, partial: range.partial };
    } catch (_) { if (this.energy === state && state.compare?.key === key) state.compare = { key, error: true }; }
    if (this.energy === state && !state.detail && !state.editing) this.paintEnergy();
  }
  /* Summaries computed only from the period's own complete session rows (never from a partial page). */
  periodFacts(rows) {
    const el = this.data.expenses?.electricity; /* the average paid price is the backend's (paid charges with a known price only) */
    const byLocation = new Map();
    for (const row of rows) { const name = row.assignment?.profile?.name || row.assignment?.profile?.id || this.t("Not set"); byLocation.set(name, (byLocation.get(name) || 0) + (Number(row.pricing?.energy ?? row.kwh) || 0)); }
    return { avg: this.isAmount(el?.average_paid_price) ? Number(el.average_paid_price) : null, paidCount: Number(el?.paid_sessions) || 0, byLocation: [...byLocation.entries()].sort((a, b) => b[1] - a[1]) };
  }
  locationSessions(rows, location) {
    if (!location) return rows.slice();
    return rows.filter(row => { const id = row.assignment?.profile?.id || ""; return location === "__unset__" ? !id : id === location; });
  }
  /* the backend's page order: cost sorts put unpriced charges last, ties by newest */
  sortSessions(rows, sort) {
    const cost = row => { const value = row.pricing?.cost; return value === null || value === undefined ? null : Number(value); };
    return rows.slice().sort((a, b) => {
      if (sort === "oldest") return a.s - b.s;
      if (sort === "highest" || sort === "lowest") { const x = cost(a), y = cost(b); if (x === null || y === null) return (x === null) - (y === null) || b.s - a.s; return (sort === "highest" ? y - x : x - y) || b.s - a.s; }
      return b.s - a.s;
    });
  }
  /* Energy workspace: the period's figures as tiles, the daily chart and the cost and source breakdown on the left, the
     sessions with their location and sort filters on the right (one column on a phone). A session opens its details,
     with the archived charging curve, in this same sheet; Back returns to the list where it was. */
  paintEnergy(options = {}) {
    const state = this.energy; const el = this.energyEl = this.shadowRoot.querySelector(".cc-sheet .sh-body");
    if (!state || !el) return;
    if (state.editing) return;
    if (!options.force && state.tab === "fuel" && this.fuelEditorOpen()) return; /* an open refuelling editor is never replaced by a refresh */
    if (state.detail) return this.paintSessionDetail(state.detail);
    const keep = el.scrollTop, listKeep = el.querySelector(".en-list")?.scrollTop || 0;
    const fuelAvailable = this.data.fuel?.available !== false;
    const tab = fuelAvailable ? state.tab : "charging";
    if (state.tab !== tab) state.tab = tab;
    const range = this.periodRange();
    const charging = this.data.charging, fuel = this.data.fuel;
    const body = tab === "fuel" ? this.fuelWorkspace(fuel, range) : tab === "combined" ? this.combinedWorkspace(range) : this.chargeWorkspace(charging, range, state);
    /* a repaint never drops the keyboard: the same control has the focus again */
    const active = this.shadowRoot.activeElement, hold = active && el.contains(active) ? { ...active.dataset } : null;
    const K = this.UI.kit;
    el.innerHTML = '<div class="en en2">' + (fuelAvailable ? K.seg({ items: [["tab:combined", this.t("Combined")], ["tab:charging", this.t("Charging")], ["tab:fuel", this.t("Fuel")]], value: "tab:" + tab, label: this.t("Energy"), cls: "en-tabs", attr: "data-eact" }) : "") + body + '</div>';
    if (tab === "fuel") this.placeFuelEditor(el, fuel, range);
    el.scrollTop = keep; const list = el.querySelector(".en-list"); if (list) list.scrollTop = listKeep;
    if (this.drOpen && this.drSource === "history") this.mountRangeEditor();
    else if (hold?.eact) {
      const same = node => ["eact", "value", "which", "start", "day"].every(key => (node.dataset[key] || "") === (hold[key] || "")) && node.getClientRects().length && !node.disabled;
      ([...el.querySelectorAll("[data-eact]")].find(same) || (["period", "step", "choose"].includes(hold.eact) ? el.querySelector('[data-eact="choose"]') : null))?.focus({ preventScroll: true });
    }
  }
  /* The period of the Energy windows: earlier, the days with the period's name, later (only when there is a later one) and
     the calendar, which opens the choices: a week, a month or own dates in the shared calendar. */
  energyPeriod(range, line = "") {
    const K = this.UI.kit, text = this.periodText(range), own = !!this.custom || this.period === "d30", choosing = !!this.drOpen, open = choosing || !!this.energy?.choose;
    return K.period({ title: text.title, sub: line || text.name, cls: "en-step", titleAttrs: { "data-en-range": true },
      prev: own ? null : { "data-eact": "step", "data-value": "-1", disabled: choosing }, next: !own && range.offset < 0 ? { "data-eact": "step", "data-value": "1", disabled: choosing } : null,
      calendar: { "data-eact": "choose", "aria-expanded": String(open) }, icon: this.icon("mdi:calendar-month-outline"), labels: { prev: this.t("Previous period"), next: this.t("Next period"), calendar: this.t("Choose the period") } })
      + '<div class="en-choose"' + (open ? "" : " hidden") + '>' + K.seg({ items: [["week", this.t("Week")], ["month", this.t("Month")], ["custom", this.t("Custom")]], value: own || choosing ? "custom" : this.period, label: this.t("Period"), cls: "en-period", attr: "data-value", extra: { "data-eact": "period" } })
      + (choosing ? '<div class="en-dr" data-dr-host></div>' : "") + '</div>';
  }
  /* "≥ 31.97": the sign is read aloud; on screen the amber "not priced" beside it says the same */
  amountHtml(text) { const value = String(text ?? "—"), least = value.startsWith("≥ "); return (least ? '<span class="dk-sr">≥ </span>' : "") + escape(least ? value.slice(2) : value); }
  energyPart(tone, label, value, lines, warn = "") {
    return '<div class="en-part" data-k="' + tone + '"><small><i aria-hidden="true"></i>' + escape(label) + '</small><b>' + this.amountHtml(value) + '</b>' + lines.filter(Boolean).map(line => '<small>' + escape(line) + '</small>').join("") + (warn ? '<small data-warn>' + escape(warn) + '</small>' : "") + '</div>';
  }
  /* the one look of a missing price: it opens the first record that waits for one */
  unpricedPill(count, tab) { return this.UI.kit.pill(this.t("{0} not priced", this.n(count, 0)), { tone: "warn", chev: true, attrs: { "data-eact": "unpriced", "data-value": tab } }); }
  /* Figures that need more than one record (distance, cost per km, average use): a line each, or one quiet line while none of
     them is known yet. rows: [icon, tone, title, value, line below]. */
  energyFacts(rows, title) {
    const K = this.UI.kit;
    if (!rows.some(row => row[3])) return title ? K.list(K.row({ icon: this.icon("mdi:road-variant"), tone: "neutral", title, sub: this.t("Shown once there are trips and every price is known") }), { "data-en-facts": "none" }) : "";
    return K.list(rows.map(([icon, tone, name, value, line]) => K.row({ icon: this.icon(icon), tone, title: name, sub: line, end: K.value(value || "–", { strong: !!value }) })), { "data-en-facts": "known" });
  }
  distanceFact() { const km = this.data.expenses?.total?.distance_km; return ["mdi:map-marker-distance", "neutral", this.t("Distance"), this.isAmount(km) ? this.n(km * this.U.k, 0) + " " + this.U.d : "", this.isAmount(km) ? "" : this.t("No distance recorded")]; }
  costPerKmFact() {
    const total = this.data.expenses?.total, per = this.U.miles ? total?.cost_per_mi : total?.cost_per_km, known = this.isAmount(per);
    return ["mdi:cash-multiple", "finance", this.t("Cost per km"), known ? this.approx(this.data.expenses?.electricity?.cost_estimated, this.money(per, this.currency())) : "", known || (this.U.miles && this.isAmount(total?.cost_per_km)) ? "" : this.t(Number(total?.unknown) ? "Needs every price" : "Needs a recorded distance")];
  }
  fuelUseFact() { const use = this.fuelUse(); return ["mdi:gas-station-outline", "fuel", this.t("Average fuel use"), use ? use + " L/" + this.U.per : "", this.t(use ? "Between refuellings" : "Needs two refuellings")]; }
  /* Combined (plug-in hybrid): the same period's electricity and fuel together; each keeps its own unit and editor
     (Charging and Fuel tabs). Nothing here is a new calculation: the figures are the backend's period totals. */
  combinedWorkspace(range) {
    const cost = this.combinedMetric() === "cost";
    /* one empty state: a period without records has no chart to show */
    const ex = this.expenseTotals(), none = ex && this.data.charging && this.data.fuel && !Number(ex.period.sessions || 0) && !ex.fuelCount;
    return '<div class="en-cmb">' + this.combinedSum(range) + (none ? "" : '<section class="en-card en-chart"><header><h3>' + escape(this.t(cost ? "Recorded expenses per day" : "Energy per day")) + '</h3>' + this.metricSeg("combined", cost ? "cost" : "energy", [["energy", "Energy"], ["cost", "Cost"]]) + '</header>' + '<div class="en-plots">' + (cost ? this.combinedChart(range) : this.combinedEnergyChart(range)) + '</div>'
      + '<div class="legend">' + (cost ? '<span><i style="background:var(--chart-accent, rgb(var(--pc-charge)))"></i>' + escape(this.t("Electricity")) + '</span><span><i style="background:var(--series-fuel)"></i>' + escape(this.t("Fuel")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced (not in the bars)")) + '</span>'
        : (this.data.fuel?.summary?.count ? '<span><i style="background:var(--series-fuel)"></i>' + escape(this.t("Litres refuelled")) + '</span>' : "") + '<span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span>') + '</div></section>')
      + (this.data.expenses ? this.energyFacts([this.distanceFact(), this.costPerKmFact(), this.fuelUseFact()], this.t("Cost per km and average fuel use")) : "") + '</div>';
  }
  /* What the period cost: one total (the backend's, never added here), what it is made of, and how many records still wait for
     a price. Two currencies are never added, so there is no total then. */
  combinedSum(range) {
    const K = this.UI.kit, ex = this.expenseTotals(), wrap = (inner, state = "") => '<section class="dk-card en-bar en-sum"' + (state ? ' data-state="' + state + '"' : "") + '>' + this.energyPeriod(range) + inner + '</section>';
    if (!ex) return wrap(this.errorMarkup("expenses") || '<div class="dk-big">' + this.skeleton("150px") + '</div>');
    const p = ex.period, s = ex.summary || {}, sessions = Number(p.sessions || 0), litres = Number(s.litres || 0), missing = ex.elecUnknown + ex.fuelUnknown;
    if (!sessions && !ex.fuelCount) return wrap('<p class="en-none">' + escape(this.t("No charges or refuelling")) + '</p>', "empty");
    const sum = Number(this.data.expenses.total.amount || 0), amount = sum ? this.approx(p.cost_estimated, this.money(sum, ex.currency)) : ex.partial ? "—" : this.money(0, ex.currency) || ex.total;
    const free = !missing && Number(p.energy) > 0 ? Math.round((Number(p.free_energy || 0) / Number(p.energy)) * 100) : 0;
    const end = missing ? this.unpricedPill(missing, ex.elecUnknown ? "charging" : "fuel") : free > 0 ? K.pill(this.t("{0}% free charging", this.n(free, 0)), { tone: "ok", tag: "span" }) : "";
    const bar = !ex.mixed && ex.elecCost + ex.fuelCost > 0 ? '<div class="dk-bar" aria-hidden="true">' + (ex.elecCost > 0 ? '<i data-k="elec" style="flex:' + ex.elecCost + '"></i>' : "") + (ex.fuelCost > 0 ? '<i data-k="fuel" style="flex:' + ex.fuelCost + '"></i>' : "") + '</div>' : ex.mixed ? "" : '<div class="dk-bar" aria-hidden="true"><i data-rest style="flex:1"></i></div>';
    const fuelValue = !ex.fuelCount || ex.fuelMissing || (ex.fuelUnknown && !ex.fuelCost) ? "—" : (ex.fuelUnknown ? "≥ " : "") + this.money(ex.fuelCost, ex.fuelCur), both = ex.elecUnknown > 0 && ex.fuelUnknown > 0;
    const elecValue = sessions && !ex.elecUnknown && !Number(p.paid_sessions) && p.free_sessions ? this.money(0, ex.currency) || this.t("Free charging") : this.costValue(p);
    return wrap('<div class="en-total"><div><small>' + escape(this.t("Total expenses")) + '</small>' + (ex.mixed ? '<p class="en-none">' + escape(this.t("Different currencies are not added")) + '</p>' : '<b class="dk-big" data-en-total>' + (ex.partial && sum ? '<span class="dk-sr">≥ </span>' : "") + escape(amount) + '</b>') + '</div>' + end + '</div>' + bar
      + '<div class="en-parts">' + this.energyPart("elec", this.t("Electricity"), elecValue, [sessions ? this.n(p.energy, 1) + " kWh · " + this.t(sessions === 1 ? "{0} session" : "{0} sessions", this.n(sessions, 0)) : this.t("No charges")], both ? this.t("{0} not priced", this.n(ex.elecUnknown, 0)) : "")
      + this.energyPart("fuel", this.t("Fuel"), fuelValue, [ex.fuelCount ? this.n(litres, 1) + " L · " + this.t(ex.fuelCount === 1 ? "{0} refuelling" : "{0} refuellings", this.n(ex.fuelCount, 0)) : this.t("No refuelling")], both ? this.t("{0} not priced", this.n(ex.fuelUnknown, 0)) : "") + '</div>');
  }
  kpiTile(icon, tone, label, value, sub = "") {
    return '<div class="stat kpi2" data-tone="' + tone + '"><span class="kpi2-ico">' + this.icon(icon) + '</span><div><b>' + value + '</b><span>' + escape(label) + '</span>' + (sub ? '<small>' + escape(sub) + '</small>' : "") + '</div></div>';
  }
  /* a share bar with its legend: [label, value, colour] parts, values in one unit */
  /* BF-22L: the measurement basis and certainty of a session's energy (same rules as pricing.energy_class in the backend).
     Charger-side energy estimated from the battery is not "measured by the charger". */
  energyClass(pricing, kwh) {
    const energy = pricing?.energy;
    if (typeof energy === "number" && Number.isFinite(energy)) {
      const source = pricing.source;
      return source === "receipt" || source === "meter" ? "charger_measured" : source === "power" ? "charger_estimated" : "battery_estimated";
    }
    return typeof kwh === "number" && Number.isFinite(kwh) && kwh > 0 ? "battery_side" : "unknown";
  }
  energySourceLabel(name, short = false, pricing = null) {
    if (short) return this.t({ charger_measured: pricing?.source === "receipt" ? "Receipt" : "Measured", charger_estimated: "Estimated", battery_estimated: "Estimated", battery_side: "Battery side", unknown: "Unknown" }[name] || "Unknown");
    return this.t({ charger_measured: pricing?.source === "receipt" ? "Entered from the receipt" : "Measured by the charger", charger_estimated: "Estimated from charger power", battery_estimated: "Estimated from the battery", battery_side: "Added to the battery", unknown: "Unknown source" }[name] || "Unknown source");
  }
  /* The Energy source bar: the backend's per-class split when it has one; an older backend only knows charger side vs battery side. */
  energySourceParts(period) {
    const src = period?.energy_sources;
    if (!src) return [[this.t("Charger side"), Number(period?.charger_energy) || 0, "rgb(var(--pc-charge))"], [this.t("Added to the battery"), Number(period?.battery_energy) || 0, "rgb(var(--pc-neutral))"]];
    const colours = { charger_measured: "rgb(var(--pc-charge))", charger_estimated: "rgb(var(--pc-climate))", battery_estimated: "rgb(var(--pc-neutral))", battery_side: "var(--c-paid)", unknown: "var(--c-unpriced)" };
    return ["charger_measured", "charger_estimated", "battery_estimated", "battery_side"].map(name => [this.energySourceLabel(name), Number(src[name]?.energy) || 0, colours[name]]);
  }
  /* "N charges with unknown energy" stays visible: an unknown session is never counted as measured. */
  energySourceNote(period) {
    const src = period?.energy_sources;
    if (!src) return "";
    const total = Object.values(src).reduce((sum, item) => sum + (Number(item?.sessions) || 0), 0), measured = Number(src.charger_measured?.sessions) || 0, unknown = Number(src.unknown?.sessions) || 0;
    return [total && measured !== total ? this.t("{0} of {1} charges measured by the charger", measured, total) : "", unknown ? this.t(unknown === 1 ? "{0} charge has no energy reading" : "{0} charges have no energy reading", unknown) : ""].filter(Boolean).join(" · ");
  }
  shareBar(parts, unit) {
    const total = parts.reduce((sum, [, v]) => sum + (Number(v) || 0), 0);
    if (!(total > 0)) return '<p class="note">' + escape(this.t("No data for this period")) + '</p>';
    return '<div class="sb" role="img" aria-label="' + escape(parts.map(([l, v]) => l + " " + this.n(v, 1) + " " + unit).join(", ")) + '">' + parts.filter(([, v]) => v > 0).map(([, v, c]) => '<i style="flex:' + v + ';background:' + c + '"></i>').join("") + '</div>'
      + '<div class="sb-k">' + parts.map(([l, v, c]) => '<span><i style="background:' + c + '"></i>' + escape(l) + '<b>' + escape(this.n(v, 1) + " " + unit) + '</b><em>' + escape(this.n(total ? v / total * 100 : 0, 0) + "%") + '</em></span>').join("") + '</div>';
  }
  chargeWorkspace(charging, range, state) {
    const period = charging?.period || null;
    const locations = state.locations || [];
    const periodRows = (state.rows || []).filter(row => Number(row.s) >= range.start && Number(row.s) <= range.end);
    const rows = state.day != null ? periodRows.filter(row => this.dayKey(Number(row.s)) === state.day) : periodRows;
    const sum = this.chargeSum(range, period, state);
    const unpricedEnergy = period ? Math.max(0, (Number(period.energy) || 0) - (Number(period.free_energy) || 0) - (Number(period.paid_energy) || 0)) : 0;
    const breakdown = period ? '<section class="en-card en-break"><header><h3>' + escape(this.t("Cost and source")) + '</h3></header>'
      + '<p class="en-sub">' + escape(this.t("Energy by price")) + '</p>' + this.shareBar([["Free", period.free_sessions, period.free_energy, "var(--c-free)"], ["Paid", period.paid_sessions, period.paid_energy, "var(--c-paid)"], ["Not priced", period.unpriced, unpricedEnergy, "var(--c-unpriced)"]].map(([name, count, kwh, colour]) => [this.t(name) + " (" + this.n(Number(count) || 0, 0) + ")", Number(kwh) || 0, colour]), "kWh")
      + '<p class="en-sub">' + escape(this.t("Energy source")) + '</p>' + this.shareBar(this.energySourceParts(period), "kWh") + (this.energySourceNote(period) ? '<p class="note en-srcnote">' + escape(this.energySourceNote(period)) + '</p>' : '')
      + (state.complete && state.mode === "range" && state.all ? (() => { const facts = this.periodFacts(state.all); return '<p class="en-sub">' + escape(this.t("Average paid price")) + '</p><p class="en-avg" data-en-avg><b>' + escape(facts.avg === null ? "—" : this.money(facts.avg, this.currency()) + "/kWh") + '</b><small>' + escape(facts.avg === null ? this.t("No paid charge with a known price in this period") : this.t("Over {0} paid charges; free and unpriced charges are left out", facts.paidCount)) + '</small></p>'
        + (facts.byLocation.length ? '<p class="en-sub">' + escape(this.t("Energy by charging profile")) + '</p>' + this.shareBar(facts.byLocation.map(([name, kwh], i) => [name, kwh, ["rgb(var(--pc-charge))", "var(--c-paid)", "rgb(var(--pc-climate))", "rgb(var(--pc-neutral))"][Math.min(i, 3)]]), "kWh") : ""); })() : "")
      + '</section>' : "";
    const table = state.view === "table" && rows.length;
    const incomplete = !state.loading && !state.error && state.complete === false;
    const list = table ? this.sessionTable(rows) : '<div class="en-list">' + (rows.length ? rows.map(row => this.sessionRow(row)).join("") : state.loading ? '<div class="sk" style="height:56px"></div><div class="sk" style="height:56px"></div>' : incomplete || state.error ? "" : '<div class="empty">' + this.icon("mdi:ev-station") + '<span>' + escape(this.t(state.location ? "No charges at this location in this period" : "No charges in this period")) + '</span></div>') + '</div>';
    const status = state.loading === "busy" && rows.length ? '<p class="note en-status" role="status">' + escape(this.t("Loading sessions…")) + '</p>'
      : incomplete ? '<div class="banner en-status" data-tone="info" role="status" data-incomplete>' + this.icon("mdi:progress-clock") + '<span>' + escape(rows.length ? this.t("Some sessions of this period are not loaded yet.") : this.t("This period is not loaded yet. Older history is read in steps.")) + '</span></div>' : "";
    const facts = this.data.expenses?.fuel ? [this.distanceFact()] : [this.distanceFact(), this.costPerKmFact()];
    return sum
      + '<div class="en-grid"><section class="en-card en-chart"><header><h3>' + escape(this.t(state.chargeMetric === "cost" ? "Charging cost per day" : "Energy per day")) + '</h3>' + this.metricSeg("charge", state.chargeMetric === "cost" ? "cost" : "energy", [["energy", "Energy"], ["cost", "Cost"]]) + (state.chargeMetric === "cost" ? '' : '<span class="en-key"><span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span></span>') + '</header>' + (state.chargeMetric === "cost" ? this.costChart("charging", range) : this.chargeChart(charging, range)) + '</section>'
      + '<section class="en-card en-sess"><header><h3>' + escape(this.t("Charging sessions")) + '</h3><span class="note">' + escape(rows.length ? this.t(rows.length === 1 ? "{0} session" : "{0} sessions", rows.length) : "") + '</span><div class="seg en-view" role="group" aria-label="' + escape(this.t("View")) + '">' + [["list", "mdi:view-agenda-outline", "List"], ["table", "mdi:table", "Table"]].map(([v, icon, label]) => '<button type="button" data-eact="view" data-value="' + v + '" aria-pressed="' + String((state.view || "list") === v) + '" title="' + escape(this.t(label)) + '" aria-label="' + escape(this.t(label)) + '">' + this.icon(icon) + '</button>').join("") + '</div></header>'
      + '<div class="en-filters"><label>' + escape(this.t("Charging profile")) + '<select class="cc-select" data-eact="location"><option value="">' + escape(this.t("All profiles")) + '</option>' + locations.map(location => '<option value="' + escape(location.id) + '"' + (state.location === location.id ? " selected" : "") + '>' + escape(location.name) + '</option>').join("") + '</select></label>'
      + '<label>' + escape(this.t("Sort by")) + '<select class="cc-select" data-eact="sort">' + [["newest", "Newest first"], ["oldest", "Oldest first"], ["highest", "Highest cost"], ["lowest", "Lowest cost"]].map(([value, label]) => '<option value="' + value + '"' + (state.sort === value ? " selected" : "") + '>' + escape(this.t(label)) + '</option>').join("") + '</select></label></div>'
      + (state.error ? '<div class="err" role="alert">' + escape(this.UI?.tError?.(state.error) || state.error) + '</div>' : "")
      + (state.day != null ? (() => { const kwh = rows.reduce((sum, row) => sum + (Number(row.pricing?.energy ?? row.kwh) || 0), 0), unknown = rows.some(row => row.pricing?.free !== true && (row.pricing?.cost === null || row.pricing?.cost === undefined)), cost = rows.reduce((sum, row) => sum + (Number(row.pricing?.cost) || 0), 0);
          return '<div class="en-day" data-en-day><span><b>' + escape(this.dateTime(state.day)) + '</b><small>' + escape(this.t(rows.length === 1 ? "{0} session" : "{0} sessions", rows.length) + " · " + this.n(kwh, 1) + " kWh · " + (!rows.length ? "—" : unknown ? (cost ? "≥ " + this.money(cost, this.currency()) : this.t("Not priced")) : cost ? this.money(cost, this.currency()) : this.t("Free charging"))) + '</small></span><button type="button" class="ghost" data-eact="day-clear">' + escape(this.t("Show the whole period")) + '</button></div>'; })() : "")
      + status + list
      + (state.more ? '<div class="acts"><button type="button" class="ghost" data-eact="more"' + (state.loading ? " disabled" : "") + '>' + escape(this.t(incomplete ? "Continue loading" : "Load more")) + '</button></div>' : "")
      + '<div class="en-foot"><button type="button" class="ghost" data-act="open:sessions">' + this.icon("mdi:view-grid-outline") + escape(this.t("All sessions")) + '</button><button type="button" class="ghost" data-act="open:battery-history">' + this.icon("mdi:chart-line") + escape(this.t("Battery history")) + '</button><button type="button" class="ghost" data-act="open:tariffs">'  + this.icon("mdi:map-marker-outline") + escape(this.t("Charging profiles & tariffs")) + '</button><details class="en-more"><summary class="ghost">' + this.icon("mdi:dots-horizontal") + escape(this.t("More")) + '</summary><div><button type="button" class="ghost" data-act="open:data">' + this.icon("mdi:delete-restore") + escape(this.t("Deleted charges")) + '</button></div></details></div></section>' + breakdown + '</div>'
      + (this.data.expenses ? this.energyFacts(facts, this.data.expenses.fuel ? "" : this.t("Distance and cost per km")) : "");
  }
  /* The charges of the period: the energy first, then what it cost and how many they were, against the period before. */
  chargeSum(range, period, state) {
    const wrap = (inner, name = "") => '<section class="dk-card en-bar en-sum"' + (name ? ' data-state="' + name + '"' : "") + '>' + this.energyPeriod(range) + inner + '</section>';
    if (!period) return wrap(this.errorMarkup("charging") || '<div class="dk-big">' + this.skeleton("150px") + '</div>');
    const prev = state.compare?.period, change = (now, before) => { const a = Number(now), b = Number(before); if (!Number.isFinite(a) || !Number.isFinite(b)) return ""; if (b === 0) return a === 0 ? " (=)" : ""; const pct = Math.round((a - b) / b * 100); return " (" + (pct > 0 ? "+" : pct < 0 ? "−" : "") + this.n(Math.abs(pct), 0) + "%)"; };
    const count = value => this.t(Number(value) === 1 ? "{0} session" : "{0} sessions", this.n(Number(value) || 0, 0));
    const before = prev ? '<p class="dk-note" data-en-before>' + escape(this.t(state.compare?.partial ? "Same days last period" : "Previous period") + ": " + (Number(prev.sessions) ? [this.n(prev.energy, 1) + " kWh" + change(period.energy, prev.energy), this.costValue(prev), count(prev.sessions)].map(part => part.replace(/ /g, "\u00a0")).join(" · ") : this.t("No charges"))) + '</p>' : "";
    if (!Number(period.sessions)) return wrap('<p class="en-none">' + escape(this.t("No charges in this period")) + '</p>' + before, "empty");
    const free = !period.unpriced && Number(period.energy) > 0 ? Math.round((Number(period.free_energy || 0) / Number(period.energy)) * 100) : 0;
    const end = period.unpriced ? this.unpricedPill(period.unpriced, "charging") : free > 0 ? this.UI.kit.pill(this.t("{0}% free charging", this.n(free, 0)), { tone: "ok", tag: "span" }) : "";
    const price = this.isAmount(period.average_paid_price) && !period.unpriced ? this.money(period.average_paid_price, this.currency()) + "/kWh" : "";
    return wrap('<div class="en-total"><div><small>' + escape(this.t("Delivered")) + '</small><b class="dk-big">' + escape(this.n(period.energy, 1)) + '<i>kWh</i></b></div>' + end + '</div>'
      + '<div class="en-parts">' + this.energyPart("cost", this.t("Charging cost"), this.costValue(period), [price]) + this.energyPart("count", this.t("Sessions"), this.n(period.sessions, 0), []) + '</div>' + before);
  }
  /* The same sessions as a table (date, location, type, energy, source, cost); a row opens the same details. */
  sessionTable(rows) {
    const head = ["Date", "Charging profile", "Type", "Energy", "Source", "Cost"].map(label => '<th scope="col">' + escape(this.t(label)) + '</th>').join("");
    return '<div class="en-table-wrap"><table class="en-table"><thead><tr>' + head + '</tr></thead><tbody>' + rows.map(row => {
      const pricing = row.pricing || {}, cost = pricing.cost, free = pricing.free === true, when = Number(row.s) || 0;
      const state = free ? "free" : cost === null || cost === undefined ? "unpriced" : "paid", energy = pricing.energy ?? row.kwh;
      const costText = state === "unpriced" ? this.t("Not priced") : free ? this.t("Free charging") : this.approx(pricing.cost_estimated, this.money(cost, this.currency()));
      return '<tr data-state="' + state + '"><td><button type="button" class="en-tlink" data-eact="session" data-start="' + escape(String(when)) + '">' + escape(this.when(when)) + '</button></td><td>' + escape(row.assignment?.profile?.name || row.assignment?.profile?.id || "–") + '</td><td>' + (typeof row.dc === "boolean" ? (row.dc ? "DC" : "AC") : "–") + '</td><td class="en-tnum">' + escape(Number.isFinite(Number(energy)) ? this.n(energy, 1) + " kWh" : "–") + '</td><td>' + escape(this.energySourceLabel(this.energyClass(pricing, row.kwh), true, pricing)) + '</td><td class="en-tnum en-tcost">' + escape(costText) + '</td></tr>';
    }).join("") + '</tbody></table></div>';
  }
  /* A session row opens its details here; the full editor (price, location, readings) stays on the Sessions page. */
  sessionRow(row) {
    const pricing = row.pricing || {};
    const cost = pricing.cost;
    /* an explicitly free profile stays free even when the backend stores no amount for it */
    const free = pricing.free === true;
    const state = free ? "free" : cost === null || cost === undefined ? "unpriced" : "paid";
    const energy = pricing.energy ?? row.kwh;
    const when = Number(row.s) || 0;
    const location = row.assignment?.profile?.name || row.assignment?.profile?.id || "";
    const costText = state === "unpriced" ? this.t("Not priced") : free ? this.t("Free charging") : this.approx(pricing.cost_estimated, this.money(cost, this.currency()));
    const type = typeof row.dc === "boolean" ? (row.dc ? "DC" : "AC") : "";
    const stamp = this.when(when, type);
    return '<button type="button" class="en-row" data-state="' + state + '" data-eact="session" data-day="' + escape(String(this.dayKey(when))) + '" data-start="' + escape(String(when)) + '" aria-label="' + escape(stamp) + '" title="' + escape(this.t("Session details")) + '"><span class="en-dot" aria-hidden="true"></span><div><strong>' + escape(this.dateTime(when) || "–") + '</strong><small>' + escape([this.timeText(when), location].filter(Boolean).join(" · ")) + '</small></div>'
      + (type ? '<span class="en-type">' + type + '</span>' : '<span></span>')
      + '<div class="en-num"><strong>' + escape((Number.isFinite(Number(energy)) ? this.n(energy, 1) : "–") + " kWh") + '</strong><small>' + escape(this.energySourceLabel(this.energyClass(pricing, row.kwh), true, pricing)) + '</small></div>'
      + '<div class="en-cost"><strong>' + escape(costText) + '</strong></div>' + this.icon("mdi:chevron-right", "en-go") + '</button>';
  }
  /* Session details: the figures of one charge and its archived curve (the Sessions page's own chart, charging-curve.js). */
  openSession(start, fromEditor = false) {
    const state = this.energy; if (!state) return;
    const row = (state.rows || []).find(item => String(item.s) === String(start)); if (!row) return;
    const el = this.shadowRoot.querySelector(".cc-sheet .sh-body");
    if (!fromEditor) state.listScroll = el?.scrollTop || 0;
    state.detail = row;
    const type = typeof row.dc === "boolean" ? (row.dc ? "DC" : "AC") : "";
    this.sheetHead({ title: this.dateTime(Number(row.s)) + (this.timeText(Number(row.s)) ? " · " + this.timeText(Number(row.s)) : ""), subtitle: [this.t("Charging session"), type].filter(Boolean).join(" · "), icon: "mdi:chart-areaspline", back: () => this.closeSession() });
    this.paintEnergy(); if (el) el.scrollTop = 0;
  }
  closeSession() {
    const state = this.energy; if (!state) return;
    try { state.curve?.destroy?.(); } catch (_) { /* the chart is gone with the sheet */ }
    state.curve = null; state.detail = null; this.sheetHead(null); this.paintEnergy();
    const el = this.shadowRoot.querySelector(".cc-sheet .sh-body"); if (el) el.scrollTop = state.listScroll || 0;
    this.shadowRoot.querySelector('.cc-sheet .en-row[data-start="' + CSS.escape(String(state.detailStart || "")) + '"]')?.focus({ preventScroll: true });
  }
  paintSessionDetail(row) {
    const el = this.energyEl; const state = this.energy; state.detailStart = row.s;
    const pricing = row.pricing || {}, free = pricing.free === true, cost = pricing.cost;
    const energy = pricing.energy ?? row.kwh, start = Number(row.s), end = Number(row.e) || null;
    const mins = end && end > start ? Math.round((end - start) / 60000) : null;
    const dur = mins === null ? "–" : Math.floor(mins / 60) + ":" + String(mins % 60).padStart(2, "0");
    const costText = free ? this.t("Free charging") : cost === null || cost === undefined ? this.t("Not priced") : this.approx(pricing.cost_estimated, this.money(cost, this.currency()));
    const type = typeof row.dc === "boolean" ? (row.dc ? "DC" : "AC") : "–";
    const fact = (label, value) => '<div><span>' + escape(label) + '</span><b>' + escape(value || "–") + '</b></div>';
    el.innerHTML = '<div class="sd">'
      + '<div class="en-kpis en-kpis2 sd-kpis">' + this.kpiTile("mdi:lightning-bolt", "charge", this.t("Delivered"), escape(Number.isFinite(Number(energy)) ? this.n(energy, 1) : "–") + ' <small>kWh</small>')
      + this.kpiTile("mdi:timer-outline", "neutral", this.t("Duration"), escape(dur), mins === null ? "" : this.t("h:mm"))
      + this.kpiTile("mdi:database-outline", "finance", this.t("Cost"), escape(costText)) + '</div>'
      + '<section class="en-card sd-curve"><header><h3>' + escape(this.t("Charging curve")) + '</h3><span class="chip">' + escape(type) + '</span></header><div class="sd-plot" data-curve>' + (row.id ? '<div class="sk" style="height:220px"></div>' : '<p class="note">' + escape(this.t("No charging curve was recorded for this session.")) + '</p>') + '</div></section>'
      + '<section class="en-card sd-facts">' + fact(this.t("Charging profile"), row.assignment?.profile?.name || this.t("No charging profile")) + fact(this.t("Start"), this.timeText(start)) + fact(this.t("End"), end ? this.timeText(end) : "")
      /* battery levels the charging engine recorded at the start and end of this charge; unknown when not recorded */
      + fact(this.t("Battery at start"), Number.isFinite(Number(row.from)) && row.from !== null ? this.n(row.from, 0) + " %" : this.t("Unknown")) + fact(this.t("Battery at end"), Number.isFinite(Number(row.to)) && row.to !== null ? this.n(row.to, 0) + " %" : this.t("Unknown"))
      + fact(this.t("Charge type"), type) + fact(this.t("Energy source"), this.energySourceLabel(this.energyClass(pricing, row.kwh), false, pricing)) + '</section>'
      + (this.admin() && !row.live ? '<div class="sd-acts"><button type="button" class="ghost sd-del" data-eact="sdelete">' + this.icon("mdi:delete-outline") + escape(this.t("Delete charge")) + '</button><button type="button" class="btn1 sd-edit" data-eact="sedit">' + this.icon("mdi:pencil-outline") + escape(this.t("Edit charging session")) + '</button></div>' : '') + '</div>';
    if (row.id && !state.curve) this.mountSessionCurve(row);
  }
  /* The charge's price and location: the same editor the Classic Sessions page opens (energy ChargingCosts, one save
     path through costs_set), shown in this sheet. Saving updates this row and the period totals; Back or Cancel returns to
     the details, and the list keeps its tab, period, filters and scroll. */
  async editSession(row) {
    const state = this.energy; if (!state || !row) return;
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"); if (!body) return;
    const back = () => this.endSessionEdit(row);
    state.editing = row;
    this.sheetHead({ title: this.t("Edit charging session"), subtitle: this.dateTime(Number(row.s)) + " · " + this.timeText(Number(row.s)), icon: "mdi:map-marker-outline", back });
    body.innerHTML = '<div class="sd sd-ed"><div class="sk" style="height:180px"></div></div>';
    try {
      await this.UI.loadEnergy();
      const energy = window.__DEEPAL_COMPANION_ENERGY;
      if (!this.energy || state.editing !== row) return;
      const context = this.page.context || this.UI.context(this.page._hass, this.page.selected, this.page.config);
      const host = document.createElement("div"); host.className = "enpanel charging-settings history-session";
      host.innerHTML = "<style>" + energy.styles + "</style><div class=\"cc-editor\"></div>";
      const wrap = body.querySelector(".sd-ed"); wrap.replaceChildren(host);
      const manager = new energy.ChargingCosts(context, host); state.costs = manager;
      await manager.ready;
      if (!this.energy || state.editing !== row) return;
      manager.editor = String(row.s); manager.editorNode = host.querySelector(".cc-editor");
      manager.model = { chg: [row], days: [], t0: row.s, now: row.e };
      manager.isLive = () => !!this.energy && state.editing === row;
      manager.ctx = { cap: context._battKwh(), fmt: this.UI.format(this.page._hass) };
      manager.decorate = () => { manager.renderEditor(); row.pricing = manager.result(row); row.assignment = manager.record(row); };
      manager.onSaved = () => {
        try { row.pricing = manager.result(row); row.assignment = manager.record(row); } catch (_) { /* the list reload below brings the stored values */ }
        this.page.status?.(this.t("Saved"), "success");
        queueMicrotask(() => { this.endSessionEdit(row, true); this.refreshEnergyTotals(); });
      };
      manager.onCanceled = () => queueMicrotask(back);
      manager.renderEditor();
    } catch (error) {
      body.innerHTML = '<p class="note" role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>';
    }
  }
  endSessionEdit(row, saved = false) {
    const state = this.energy; if (!state) return;
    if (!saved && state.costs?.saving) return;
    if (!saved && state.costs?.dirty) { try { state.costs.cancelChanges(); } catch (_) { /* a closed editor never blocks Back */ } }
    state.costs = null; state.editing = null; state.curve = null;
    this.openSession(row.s, true);
  }
  /* after a saved or deleted charge: the period figures and this page of the list, never the whole dashboard */
  async refreshEnergyTotals() {
    const range = this.periodRange();
    try { const charging = await this.req("charging_dashboard", { start_time: range.start_time, end_time: range.end_time }); if (charging) this.data.charging = charging; }
    catch (_) { /* the totals keep their last value; the row itself is already up to date */ }
    try { const expenses = await this.req("expenses_get", { start_time: range.start_time, end_time: range.end_time, distance: true }); if (expenses) this.data.expenses = expenses; }
    catch (_) { /* the expenses keep their last value */ }
    const state = this.energy;
    if (state?.mode === "range" && state.all) state.rows = this.sortSessions(this.locationSessions(state.all, state.location), state.sort); /* a new location may move the row out of the filter */
    if (state && !state.detail && !state.editing) this.paintEnergy();
  }
  async deleteSession(row) {
    const state = this.energy; if (!state || !row?.id) return;
    const when = this.dateTime(Number(row.s)) + " " + this.timeText(Number(row.s));
    const ok = await this.page.confirmDialog(this.t("Delete this charge?"), when + ". " + this.t("It leaves the lists and totals and can be restored from “Deleted charges” for 30 days."), this.t("Delete"));
    if (!ok || !this.energy) return;
    try {
      await this.req("session_delete", { session_id: row.id });
      state.rows = (state.rows || []).filter(item => item !== row);
      if (state.all) state.all = state.all.filter(item => item !== row);
      this.page.status?.(this.t("Charge deleted. Restore it from \"Deleted charges\" within 30 days."), "success");
      this.closeSession(); this.refreshEnergyTotals();
    } catch (error) { this.page.status?.(error?.message || this.t("The charge could not be deleted."), "error"); }
  }
  async mountSessionCurve(row) {
    const state = this.energy;
    try {
      const [module, data] = await Promise.all([import("./charging-curve.js?v=2.3.0&rev=20261231-36"), this.req("session_curve", { session_id: row.id })]);
      if (!this.energy || this.energy.detail !== row) return;
      const box = this.shadowRoot.querySelector(".cc-sheet [data-curve]"); if (!box) return;
      box.replaceChildren();
      state.curve = module.mountArchivedCurve(box, this.page._hass, { ...data, mode: data.mode || (typeof row.dc === "boolean" ? (row.dc ? "DC" : "AC") : null) }, this.page.config);
    } catch (error) {
      const box = this.shadowRoot.querySelector(".cc-sheet [data-curve]");
      if (box && this.energy?.detail === row) box.innerHTML = '<p class="note" role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>';
    }
  }
  fuelWorkspace(fuel, range) {
    const K = this.UI.kit, currency = this.fuelCurrency(fuel), summary = fuel?.summary, cost = this.energy?.fuelMetric === "cost";
    const rows = this.fuelRows(fuel, range), count = Number(summary?.count || 0);
    const paid = !count ? "" : this.isAmount(summary.cost) && (Number(summary.cost) || !summary.unpriced_count) ? (summary.unpriced_count ? "≥ " : "") + this.money(summary.cost, currency) : summary.mixed ? this.t("Different currencies are not added") : "";
    const line = !fuel ? "" : count ? [this.n(summary.litres, 1) + " L", paid].filter(Boolean).join(" · ") : this.t("No refuelling");
    const average = this.isAmount(summary?.average_price) ? this.money(summary.average_price, currency) + "/L" : "";
    return '<div class="en-fu">' + this.tankRing() + '<section class="dk-card en-bar en-sum" data-en-fuel>' + this.energyPeriod(range, line) + (fuel ? "" : this.errorMarkup("fuel") || '<div>' + this.skeleton("60%") + '</div>') + '</section>' + this.fuelEditorHost()
      /* one empty state when nothing was refuelled in the period, instead of an empty chart as well */
      + (rows.length ? '<section class="en-card en-chart"><header><h3>' + escape(this.t(cost ? "Fuel expenses per day" : "Litres per day")) + '</h3>' + this.metricSeg("fuel", cost ? "cost" : "quantity", [["quantity", "Quantity"], ["cost", "Cost"]]) + '</header>' + (cost ? this.costChart("fuel", range) : this.fuelChart(fuel, range)) + '<p class="note">' + escape(this.t("Fuel bought, not fuel consumed. Companion never guesses a missing price.")) + '</p></section>' : "")
      + (fuel ? this.energyFacts([["mdi:tag-outline", "finance", this.t("Average price"), average, average ? "" : this.t(count ? "The price is missing" : "No refuelling in this period")], this.fuelUseFact()]) : "") + '</div>';
  }
  fuelRows(fuel, range) { return (fuel?.rows || []).filter(row => row && !row.deleted && row.status !== "dismissed" && Number(row.t ?? row.time) >= range.start && Number(row.t ?? row.time) <= range.end).sort((a, b) => (b.t ?? b.time) - (a.t ?? a.time)); }
  /* a numeric sensor of this car as the profile maps it; null when there is no reading */
  carNumber(key) {
    const UI = this.UI, id = UI?.resolveId?.(this.hass, this.page?.config || {}, key), state = id ? this.hass?.states?.[id] : null;
    const value = state && String(state.state).trim() !== "" ? Number(state.state) : NaN;
    return Number.isFinite(value) ? { value, unit: state.attributes?.unit_of_measurement || "" } : null;
  }
  /* What is in the tank now. A car that reports only litres shows litres without a filled ring: how full that is, is not known. */
  tankRing() {
    const K = this.UI.kit, level = this.carNumber("sensor.fuel_level"), litres = this.carNumber("sensor.fuel_volume"), reach = this.carNumber("sensor.fuel_range");
    if (!level && !litres) return "";
    const part = level ? Math.max(0, Math.min(1, level.value / 100)) : 0, low = level && level.value <= 10, value = level ? this.n(level.value, 0) : this.n(litres.value, 1), unit = level ? "%" : "L", text = this.t("in the tank");
    const U = this.UI.carUnits(this.hass, this.page?.config), range = reach ? this.t("{0} range", this.n(reach.value * U.from(reach.unit), 0) + " " + U.d) : "";
    return '<div class="en-tank">' + K.ring({ n: 48, size: 200, tone: low ? "warn" : "fuel", to: part, at: low ? null : () => "var(--series-fuel)", icon: this.icon("mdi:gas-station-outline"), value, unit, sub: text, label: value + " " + unit + " " + text, attrs: { "data-en-tank": true } })
      + K.chips([range ? K.chip(range, { icon: this.icon("mdi:road-variant"), tone: "fuel" }) : "", level && litres ? K.chip(this.n(litres.value, 1) + " L", { icon: this.icon("mdi:water-outline"), tone: "fuel" }) : ""]) + '</div>';
  }

  /* Refuellings: the card's own fuel history editor (window.__DEEPAL_COMPANION_FUEL.mountHistory, the same component as
     the Classic Sessions page) lists, adds, edits, dismisses, deletes and restores the period's refuellings with its own
     validation and refuel_* requests. The CC only hands it the period's refuel_list snapshot and a reload that rereads
     that list, so the Fuel tiles, the Overview's Total expenses and the editor follow every save. */
  fuelEditorHost() {
    return window.__DEEPAL_COMPANION_FUEL?.mountHistory ? '<section class="en-fuel-ed"><div data-fuel-host></div></section>' : "";
  }
  fuelEditorOpen() { return !!this.fuelMount?.inner.querySelector(".fh-edit"); }
  placeFuelEditor(el, fuel, range) {
    const FU = window.__DEEPAL_COMPANION_FUEL, spot = el.querySelector("[data-fuel-host]");
    if (!spot || !FU?.mountHistory || !fuel || fuel.error || fuel.available === false) return;
    if (!this.fuelMount) {
      const host = document.createElement("div"); host.className = "en-fuel-host";
      const root = this.healthShadow(host), inner = document.createElement("div"); root.append(inner);
      const style = document.createElement("style"); /* the shared rows of every window */
      style.textContent = ":host{background:transparent!important;overflow:visible!important}" + this.UI.kit.css;
      root.append(style);
      const cc = this, hass = () => Object.assign(Object.create(cc.hass || {}), { companionRequest: (op, data) => cc.req(op, data) });
      this.fuelMount = { host, inner, card: { get _hass() { return hass(); }, get _rawHass() { return cc.hass; }, get _companion() { return cc.owner?.(); } } };
    }
    const mount = this.fuelMount;
    spot.replaceWith(mount.host);
    FU.mountHistory(mount.inner, mount.card, { data: { ...fuel, rows: this.fuelRows(fuel, range) }, host: mount.inner, plain: true, reload: () => this.reloadFuel() });
  }
  /* after a refuelling save: one refuel_list read for the same period, then the Overview (Total expenses) and the Fuel
     workspace repaint with the period, tab and scroll kept */
  async reloadFuel() {
    const range = this.periodRange(), mine = this.fuelGen = (this.fuelGen || 0) + 1;
    try {
      const fresh = await this.req("refuel_list", { start_time: range.start_time, end_time: range.end_time });
      if (mine !== this.fuelGen || this.destroyed) return;
      this.data.fuel = fresh; delete this.errors.fuel;
      try { const expenses = await this.req("expenses_get", { start_time: range.start_time, end_time: range.end_time, distance: true }); if (mine === this.fuelGen && expenses) this.data.expenses = expenses; } catch (_) { /* the expenses keep their last value */ }
    } catch (error) { if (mine !== this.fuelGen || this.destroyed) return; this.errors.fuel = error?.message || String(error); }
    this.paint();
    if (this.energy) this.paintEnergy({ force: true });
  }

  /* ---------- events ---------- */
  /* A chart mark shows its date and figures on tap or keyboard focus, not only on hover. */
  showTip(mark) {
    const chart = mark.closest(".chart"); const tip = chart?.querySelector(".c-tip"); if (!tip) return;
    for (const other of chart.querySelectorAll('.c-bar[data-sel="true"]')) other.removeAttribute("data-sel");
    mark.setAttribute("data-sel", "true"); tip.textContent = mark.getAttribute("data-tip") || "";
    /* the Overview chart offers the day's sessions in the Energy workspace */
    if (!mark.closest(".cc-sheet") && chart.closest(".w") && mark.dataset.day) { const open = document.createElement("button"); open.type = "button"; open.className = "c-tip-go"; open.dataset.act = "day:" + mark.dataset.day; open.textContent = this.t("Sessions of this day"); tip.append(" ", open); }
    /* in the Energy workspace a day also marks its charges in the list beside the chart; the chart and its tooltip stay in view (no automatic scroll) */
    const list = mark.closest(".cc-sheet")?.querySelector(".en-list");
    if (list) {
      for (const row of list.querySelectorAll(".en-row")) { const on = row.dataset.day === mark.dataset.day; row.toggleAttribute("data-day-sel", on); }
    }
  }
  /* ---------- Customize dashboard (inline, inside the Overview) ---------- */
  async beginEdit() {
    if (this.edit?.active || this.view !== "overview" || this.destroyed) return;
    /* The engine is fetched here, the one moment it is needed. A failure leaves the dashboard untouched and says so. */
    if (!window.Sortable) {
      try { await this.loadSortable(); }
      catch (error) { this.page?.status?.(this.t("Widget dragging is unavailable: the drag engine could not be loaded."), "error"); return; }
      if (this.destroyed || this.edit?.active || this.view !== "overview") return;
    }
    const scroller = this.scroller(), keep = scroller.scrollTop;
    this.edit = { active: true, busy: false, category: this.category(), drag: null,
      draft: { mobile: this.layout.mobile_order.slice(), desktop: this.layout.desktop_order.slice() } };
    this.paint(true);
    if (scroller.scrollTop !== keep) scroller.scrollTop = keep;
    this.shadowRoot.querySelector(".drag-handle")?.focus?.({ preventScroll: true });
  }
  editDirty() {
    if (!this.edit) return false;
    return JSON.stringify(this.edit.draft) !== JSON.stringify({ mobile: this.layout.mobile_order, desktop: this.layout.desktop_order });
  }
  paintEditBar() {
    const bar = this.shadowRoot?.querySelector(".cc-editbar"), root = this.shadowRoot?.querySelector(".cc");
    if (!bar || !root) return;
    const on = !!this.edit?.active;
    root.classList.toggle("cc-editing", on);
    bar.hidden = !on;
    if (!on) { bar.replaceChildren(); return; }
    bar.innerHTML = '<span class="eb-hint" data-eb-hint>' + this.icon("mdi:gesture-swipe-vertical") + '<span>' + escape(this.t(this.editDirty() ? "Unsaved layout changes" : "Drag widgets to rearrange")) + '</span></span>'
      + '<div class="eb-actions"><button type="button" data-edit-act="reset">' + escape(this.t("Reset to default")) + '</button><button type="button" data-edit-act="cancel">' + escape(this.t("Cancel")) + '</button><button type="button" class="cta" data-edit-act="save"' + (this.edit.busy ? " disabled" : "") + '>' + escape(this.t("Save")) + '</button></div>';
    this.syncEditTop();
  }
  /* The toolbar sticks below the panel's own sticky header (never on top of it) and above the bottom dock. */
  syncEditTop() {
    const bar = this.shadowRoot?.querySelector(".cc-editbar");
    if (!bar) return;
    const header = this.page?.shadowRoot?.querySelector(".companion-surface>header");
    const height = header?.getBoundingClientRect?.().height || 0;
    bar.style.setProperty("--cc-edit-top", Math.max(0, Math.round(height)) + "px");
  }
  onEditAction(action) {
    if (!this.edit?.active) return;
    if (action === "save") { this.saveLayout(); return; }
    if (action === "cancel") { this.releaseSortable(); this.edit = null; this.paint(true); return; }
    if (action === "reset") {
      this.edit.draft[this.edit.category] = WIDGET_IDS.slice();
      this.paint(true);
      this.shadowRoot.querySelector(".drag-handle")?.focus?.({ preventScroll: true });
    }
  }
  async saveLayout() {
    if (!this.edit?.active || this.edit.busy) return;
    this.edit.busy = true; this.paintEditBar();
    const category = this.edit.category, order = this.normalizeOrder(this.edit.draft[category]);
    try {
      /* One category per save: the backend merges it into the stored layout, so the other order (phone or wide) is never
         written back from this session's older copy. */
      const result = await this.req("layout_set", { category, order });
      this.releaseSortable();
      this.setLayout(result?.layout || { ...this.layout, [category + "_order"]: order });
      this.edit = null;
      this.paint(true);
      this.page.status?.(this.t("Layout saved"), "success");
    } catch (error) {
      if (!this.edit) return;
      this.edit.busy = false; this.paintEditBar();
      /* One localized message for this personal action: the draft stays editable, so nothing is lost and Save retries. */
      this.page.status?.(this.t("Unable to save layout"), "error");
    }
  }
  reducedMotion() { try { return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true; } catch (_) { return false; } }
  /* ---------- Ordering engine (SortableJS) ---------- */
  /* The engine is one small local file, fetched the first time customization opens. Nothing of it runs before that, and
     nothing runs after customization closes. No CDN, no framework, no second drag implementation. */
  loadSortable() {
    if (window.Sortable) return Promise.resolve(window.Sortable);
    if (!this.sortableLoad) {
      this.sortableLoad = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "/deepal_companion/frontend/sortable.min.js?v=2.3.0&rev=20261231-36";
        script.onload = () => window.Sortable ? resolve(window.Sortable) : reject(Error("The drag engine did not start"));
        script.onerror = () => reject(Error("The drag engine could not be loaded"));
        document.head.append(script);
      });
      /* A failed fetch is retried on the next attempt instead of being remembered as broken. */
      this.sortableLoad.catch(() => { this.sortableLoad = null; });
    }
    return this.sortableLoad;
  }
  /* One instance on the live grid, only while customizing. Every widget keeps its own id; the engine moves the real
     element, so the final DOM order is the draft order with no copy to reconcile. */
  mountSortable() {
    this.releaseSortable();
    const grid = this.shadowRoot?.querySelector(".cc-grid");
    const Sortable = window.Sortable;
    if (!grid || !Sortable || !this.edit?.active || this.destroyed) return;
    this.sortable = Sortable.create(grid, {
      animation: 200, easing: "cubic-bezier(.2,.8,.25,1)",
      handle: ".drag-handle", draggable: "[data-widget]",
      forceFallback: true, fallbackOnBody: false, fallbackTolerance: 4, touchStartThreshold: 3,
      fallbackClass: "cc-drag-ghost", ghostClass: "cc-drag-slot", chosenClass: "cc-drag-chosen",
      /* The destination follows the finger, not the full-size floating copy: a short inverted zone stops the small
         phone card from swapping back and forth between two neighbours. */
      direction: "vertical", swapThreshold: .65, invertSwap: false, invertedSwapThreshold: 1,
      /* The panel's own scroll container is outside this shadow root, where the library cannot reach it: scrolled below. */
      scroll: false, emptyInsertThreshold: 12,
      onStart: event => this.sortStart(event),
      onMove: event => this.sortMove(event),
      onChange: () => this.markMates(),
      onEnd: event => this.sortEnd(event),
    });
  }
  releaseSortable() {
    if (this.sortFrame) cancelAnimationFrame(this.sortFrame);
    this.sortFrame = 0;
    window.removeEventListener("pointermove", this.onSortPointer);
    window.removeEventListener("pointerup", this.onSortUp, true);
    window.removeEventListener("pointercancel", this.onSortUp, true);
    document.removeEventListener("keydown", this.onSortKey, true);
    this.restoreOverlays();
    this.clearMates();
    this.sortHandle?.removeAttribute?.("data-active");
    this.sortHandle = null;
    try { this.sortable?.destroy(); } catch (_) { /* already gone */ }
    this.sortable = null; this.drag = null;
    const grid = this.shadowRoot?.querySelector(".cc-grid");
    grid?.removeAttribute("data-editing-drag");
    grid?.removeAttribute("data-drag-compact");
  }
  sortStart(event) {
    const id = event.item?.dataset?.widget || "";
    const source = event?.originalEvent, touch = source?.touches?.[0] || source?.changedTouches?.[0] || source;
    const start = touch && typeof touch.clientX === "number" ? { x: touch.clientX, y: touch.clientY } : null;
    /* The sticky panel header floats over the list: the preview stops below it, never under it. */
    const header = this.page?.shadowRoot?.querySelector(".companion-surface>header");
    this.drag = { id, pointer: start, ghostRect: null, ghost: null, visual: null, lastT: 0, from: this.gridOrder().indexOf(id),
      touch: source?.pointerType ? source.pointerType !== "mouse" : !!(source?.touches || source?.changedTouches),
      topInset: Math.max(8, Math.round(header?.getBoundingClientRect?.().bottom || 0) + 6) };
    this.sortHandle = this.shadowRoot.querySelector('.drag-handle[data-drag="' + id + '"]');
    this.sortHandle?.setAttribute("data-active", "");
    /* The same control keeps the keyboard: Escape cancels the gesture, the arrow keys move the widget afterwards. */
    this.sortHandle?.focus?.({ preventScroll: true });
    const grid = this.shadowRoot.querySelector(".cc-grid");
    grid?.setAttribute("data-editing-drag", "");
    /* Phones get the compact destination line; wide screens keep the full grid slot. */
    if (grid) grid.toggleAttribute("data-drag-compact", this.narrow());
    /* The pointer position drives autoscroll only; the engine keeps its own grab offset and hit testing. */
    this.onSortPointer = move => { if (this.drag) this.drag.pointer = { x: move.clientX, y: move.clientY }; };
    window.addEventListener("pointermove", this.onSortPointer, { passive: true });
    this.suspendOverlays();
    this.markMates();
    /* Escape must reach the page's own handler even when the engine has taken the pointer: the focus can be anywhere. */
    this.onSortKey = key => this.onKey(key);
    document.addEventListener("keydown", this.onSortKey, true);
    /* The engine reads the slot on a timer; a release between two reads lands where the finger left off, so one last
       check runs on the release itself, before the drop, exactly where the user let go. */
    this.onSortUp = () => this.sortable?._emulateDragOver?.();
    window.addEventListener("pointerup", this.onSortUp, true);
    window.addEventListener("pointercancel", this.onSortUp, true);
    this.sortFrame = requestAnimationFrame(time => this.sortAutoScroll(time));
  }
  gridOrder() { return [...(this.shadowRoot?.querySelectorAll(".cc-grid>[data-widget]:not(.cc-drag-ghost)") || [])].map(node => node.dataset.widget).filter(id => WIDGET_IDS.includes(id)); }
  /* A full-width widget over a row that widgets share goes above or below the whole row, never between them. It changes
     side once the pointer is inside the place it would take there, so the row does not jump back under a still finger.
     Places come from the layout, not from what is on screen: a widget still sliding to its new place is drawn at the old
     one, and a finger already inside the widget's own place never moves it. */
  sortMove(event) {
    const id = event.dragged?.dataset?.widget, over = event.related?.dataset?.widget, y = this.drag?.pointer?.y;
    if (!id || !over || id === over || y === undefined) return true;
    const order = this.gridOrder(), spans = this.rowSpans(order);
    if (spans[id] < 12 || !(spans[over] < 12)) return true;
    const row = this.rowOf(order.filter(other => other !== id), over);
    if (row.length < 2) return true;
    const grid = event.dragged.parentNode, nodes = row.map(other => grid.querySelector('[data-widget="' + other + '"]:not(.cc-drag-ghost)'));
    const first = nodes[0], last = nodes[nodes.length - 1], height = event.dragged.offsetHeight;
    const origin = grid.getBoundingClientRect().top + (event.dragged.offsetParent === grid ? grid.clientTop : -grid.offsetTop);
    const place = node => ({ top: origin + node.offsetTop, bottom: origin + node.offsetTop + node.offsetHeight });
    const own = place(event.dragged);
    if (y >= own.top && y <= own.bottom) return false;
    const above = order.indexOf(id) < order.indexOf(row[0]), box = place(above ? last : first);
    if (above ? y < box.bottom - height : y > box.top + height) return false;
    this.sortable?.captureAnimationState?.();
    grid.insertBefore(event.dragged, above ? last.nextSibling : first);
    this.sortable?.animateAll?.();
    this.markMates();
    return false;
  }
  /* Tint the widgets that will stand beside the dragged one if it is dropped now. */
  markMates() {
    const drag = this.drag; if (!drag) return;
    const order = this.gridOrder(), row = this.rowOf(this.packMoved(order, drag.id, order.indexOf(drag.id) > drag.from), drag.id);
    for (const node of this.shadowRoot.querySelectorAll(".cc-grid>[data-widget]")) node.toggleAttribute("data-drag-mate", node.dataset.widget !== drag.id && row.includes(node.dataset.widget));
  }
  clearMates() { for (const node of this.shadowRoot?.querySelectorAll("[data-drag-mate]") || []) node.removeAttribute("data-drag-mate"); }
  /* The height the preview must fit in: the visual viewport, not the layout viewport (iOS toolbars and zoom). */
  usableHeight() {
    const view = window.visualViewport?.height || Infinity;
    return Math.max(240, Math.round(Math.min(view, window.innerHeight, document.documentElement.clientHeight)));
  }
  /* An opaque colour under the widget's own tone gradient. A translucent theme card colour is composited over the
     page behind it, so nothing of the dashboard can show through the floating card. */
  ghostSurface(ghost) {
    const parse = value => {
      const match = String(value || "").match(/rgba?\(([^)]+)\)/i);
      if (!match) return null;
      const parts = match[1].split(/[,/ ]+/).filter(Boolean).map(Number);
      if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite)) return null;
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? Math.min(1, Math.max(0, parts[3])) : 1 };
    };
    const own = parse(getComputedStyle(ghost).backgroundColor);
    if (!own) return "";
    if (own.a >= 1) return "rgb(" + own.r + "," + own.g + "," + own.b + ")";
    const behind = parse(getComputedStyle(this.page || this).backgroundColor) || parse(getComputedStyle(document.body).backgroundColor) || { r: 24, g: 25, b: 28 };
    const mix = key => Math.round(own[key] * own.a + behind[key] * (1 - own.a));
    return "rgb(" + mix("r") + "," + mix("g") + "," + mix("b") + ")";
  }
  /* One visual preview per gesture: the engine moves the card, only its scale changes. The origin is the grabbed point,
     so shrinking keeps exactly that point under the finger and the card never jumps away. */
  prepareGhost() {
    const drag = this.drag, ghost = drag && this.shadowRoot?.querySelector(".cc-drag-ghost");
    if (!ghost) return null;
    const box = ghost.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    drag.ghost = ghost;
    ghost.style.setProperty("opacity", "1", "important");
    const surface = this.ghostSurface(ghost);
    if (surface) ghost.style.setProperty("background-color", surface, "important");
    const point = drag.pointer || { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const ox = Math.min(box.width, Math.max(0, point.x - box.left));
    const oy = Math.min(box.height, Math.max(0, point.y - box.top));
    /* a finger, on a phone or a tablet, needs the widgets around it in sight; a mouse keeps the widget's own size */
    const small = this.narrow() || drag.touch, vw = window.innerWidth, vh = this.usableHeight();
    const maxW = small ? vw * .75 : vw * .92;
    const maxH = small ? vh * .28 : vh * .86;
    const scale = Math.min(1, maxW / box.width, maxH / box.height);
    ghost.style.transformOrigin = ox + "px " + oy + "px";
    ghost.style.scale = scale < 1 ? String(Math.round(scale * 10000) / 10000) : "";
    drag.visual = { scale, ox, oy };
    return drag.visual;
  }
  /* Measured with no offset of ours applied, then moved by the exact distance that brings the scaled card back on
     screen. A scaled card is clamped by its visible box, never by the engine's full-size box. */
  keepGhostVisible(ghost) {
    const gap = 8;
    if (ghost.style.translate) ghost.style.translate = "";
    const box = ghost.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const visual = this.drag?.visual || { scale: 1, ox: 0, oy: 0 };
    const left = box.left + visual.ox * (1 - visual.scale), top = box.top + visual.oy * (1 - visual.scale);
    const width = box.width * visual.scale, height = box.height * visual.scale;
    const vh = this.usableHeight(), topGap = Math.max(gap, this.drag?.topInset || 0);
    let dx = 0, dy = 0;
    if (left < gap) dx = gap - left; else if (left + width > window.innerWidth - gap) dx = window.innerWidth - gap - (left + width);
    if (top < topGap) dy = topGap - top; else if (top + height > vh - gap) dy = vh - gap - (top + height);
    if (dx || dy) ghost.style.translate = dx + "px " + dy + "px";
    return { left: left + dx, top: top + dy, width, height };
  }
  /* The sticky header, the editing toolbar and the bottom dock sit over the list's top and bottom edges, exactly where
     autoscroll works. While a gesture runs they let the pointer through, so the slot under the finger is found there too. */
  suspendOverlays() {
    this.overlays = [];
    const add = node => {
      if (!node || node.dataset.ccDragThrough) return;
      node.dataset.ccDragThrough = node.style.pointerEvents || "auto";
      node.style.pointerEvents = "none"; this.overlays.push(node);
    };
    add(this.shadowRoot.querySelector(".cc-editbar"));
    add(this.page?.shadowRoot?.querySelector(".companion-surface>header"));
    add(this.page?.shadowRoot?.querySelector(".dock"));
  }
  restoreOverlays() {
    for (const node of this.overlays || []) { node.style.pointerEvents = node.dataset.ccDragThrough; delete node.dataset.ccDragThrough; }
    this.overlays = [];
  }
  /* One frame: the adaptive preview, autoscroll near the panel scroller's edges, then let the engine re-read the
     destination under the finger. Time-based, so 60 Hz and 120 Hz screens scroll at the same speed. */
  sortAutoScroll(time) {
    this.sortFrame = 0;
    const drag = this.drag;
    if (!drag) return;
    const ghost = drag.ghost || this.shadowRoot?.querySelector(".cc-drag-ghost");
    if (ghost?.isConnected) {
      if (!drag.ghost || !drag.visual) this.prepareGhost();
      drag.ghostRect = this.keepGhostVisible(ghost) || drag.ghostRect;
    }
    const now = typeof time === "number" ? time : performance.now();
    const dt = drag.lastT ? Math.min(.05, Math.max(.008, (now - drag.lastT) / 1000)) : 0;
    drag.lastT = now;
    const y = drag.pointer?.y;
    let scrolled = false;
    if (y !== undefined && dt) {
      const scroller = this.scroller();
      const standalone = scroller === document.scrollingElement || scroller === document.documentElement;
      const box = standalone ? { top: 0, bottom: this.usableHeight() } : scroller.getBoundingClientRect();
      const zone = Math.max(60, Math.min(90, Math.round(this.usableHeight() * .1)));
      let dir = 0, depth = 0;
      if (y < box.top + zone) { dir = -1; depth = (box.top + zone - y) / zone; }
      else if (y > box.bottom - zone) { dir = 1; depth = (y - (box.bottom - zone)) / zone; }
      if (dir) {
        const before = scroller.scrollTop;                                        /* 150-900 CSS px per second */
        scroller.scrollTop = before + dir * (150 + 750 * Math.min(1, Math.max(0, depth))) * dt;
        scrolled = scroller.scrollTop !== before;
      }
    }
    /* The destination is re-read while the list scrolls, even if the finger has not moved: one long gesture can carry
       the card from the first widget to the last. */
    if (drag.pointer && (scrolled || drag.pointer.x !== drag.hitX || drag.pointer.y !== drag.hitY)) {
      drag.hitX = drag.pointer.x; drag.hitY = drag.pointer.y;
      this.sortable?._emulateDragOver?.();
    }
    this.sortFrame = requestAnimationFrame(next => this.sortAutoScroll(next));
  }
  /* Drop: the widgets are already where the engine put them. The draft takes that order, and the widget itself flies
     from the drop point into its place, so the floating copy never just disappears. */
  sortEnd(event) {
    const drag = this.drag, el = event?.item;
    if (this.sortFrame) cancelAnimationFrame(this.sortFrame);
    this.sortFrame = 0;
    window.removeEventListener("pointermove", this.onSortPointer);
    window.removeEventListener("pointerup", this.onSortUp, true);
    window.removeEventListener("pointercancel", this.onSortUp, true);
    document.removeEventListener("keydown", this.onSortKey, true);
    this.restoreOverlays();
    this.clearMates();
    this.sortHandle?.removeAttribute("data-active");
    this.sortHandle = null; this.drag = null;
    const grid = this.shadowRoot?.querySelector(".cc-grid");
    grid?.removeAttribute("data-editing-drag");
    if (grid && this.edit) {
      const dropped = this.gridOrder(), order = drag ? this.packMoved(dropped, drag.id, dropped.indexOf(drag.id) > drag.from) : dropped;
      if (order.join() !== dropped.join()) {
        const focused = this.shadowRoot.activeElement;
        for (const id of order) grid.append(grid.querySelector('[data-widget="' + id + '"]'));
        focused?.focus?.({ preventScroll: true });
      }
      this.edit.draft[this.edit.category] = order;
      if (this.edit.category === "desktop") {
        const spans = this.desktopSpans(order);
        for (const node of grid.querySelectorAll("[data-widget]")) if (spans[node.dataset.widget]) node.style.setProperty("--dspan", spans[node.dataset.widget]);
        if (this.midSwap(spans)) grid.dataset.mid = "swap"; else delete grid.dataset.mid;
      }
    }
    if (grid) grid.removeAttribute("data-drag-compact");
    /* The engine still owns the element at this point: wait one frame, so the target is measured at its real size and
       place, then fly the card in from where the finger let go. */
    const from = drag?.ghostRect;
    if (el && from && !this.reducedMotion()) requestAnimationFrame(() => {
      if (!el.isConnected) return;
      const to = el.getBoundingClientRect();
      const dx = from.left - to.left, dy = from.top - to.top;
      const sx = to.width ? from.width / to.width : 1, sy = to.height ? from.height / to.height : 1;
      if ((Math.abs(dx) > 1 || Math.abs(dy) > 1) && Math.abs(dx) < window.innerWidth * 2 && Math.abs(dy) < this.usableHeight() * 4) {
        el.animate([{ transform: "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ")" }, { transform: "none" }],
          { duration: 230, easing: "cubic-bezier(.2,.8,.25,1)" });
      }
    });
    this.paintEditBar();
  }
  /* Keyboard: the same handle moves the widget, with the new order announced by the toolbar's live hint. */
  moveWidget(id, key) {
    if (!this.edit?.active) return;
    const before = this.widgetOrder(), from = before.indexOf(id), step = key === "ArrowUp" || key === "ArrowLeft" || key === "Home" ? -1 : 1;
    if (from < 0) return;
    /* A place that would split a row packs back to the same order: the arrow goes on to the next place that counts. */
    let order = null;
    for (let to = key === "Home" ? 0 : key === "End" ? before.length - 1 : from + step; to >= 0 && to < before.length && to !== from; to += step) {
      const next = before.slice(); next.splice(from, 1); next.splice(to, 0, id);
      const packed = this.packMoved(next, id, step > 0);
      if (packed.join() !== before.join()) { order = packed; break; }
    }
    if (!order) return;
    this.edit.draft[this.edit.category] = order;
    this.paint(true);
    this.shadowRoot.querySelector('[data-drag="' + id + '"]')?.focus?.({ preventScroll: true });
  }

  /* Where the current press started: the backdrop element, or null when it began on the window. */
  trackBackdrop(event) {
    const veil = event.target?.closest?.(".cc-veil");
    this._veilDown = veil && event.target === veil ? veil : null;
  }
  onClick(event) {
    /* Customizing: widget controls stay inactive; only the toolbar and the handles respond. */
    if (this.edit?.active) {
      const editButton = event.target.closest?.("[data-edit-act]");
      if (editButton) this.onEditAction(editButton.dataset.editAct);
      return;
    }
    const mark = event.target.closest?.(".c-bar[data-tip]");
    if (mark) { this.showTip(mark); if (mark.closest(".cc-sheet .en-chart") && this.energy) this.selectDay(mark.dataset.day); return; }
    const veil = event.target.closest(".cc-veil");
    if (veil && event.target === veil) { /* only a gesture that began on the backdrop dismisses: a slider drag or a map pan that
        starts inside the window and ends outside it is not a tap */
      /* a pointer gesture must have begun on the backdrop (a drag from the window is not a dismissal); a click with no
         pointer of its own (keyboard or a synthetic activation) is the backdrop acting directly */
      if (this._veilDown === veil || event.detail === 0) { event.preventDefault(); event.stopPropagation(); this.closeSheet(); }
      return;
    }
    /* the applied custom range's Edit button (the shared calendar row) opens the same editor again */
    const drEdit = event.target.closest?.("[data-dr-edit]");
    if (drEdit) { event.preventDefault(); this.openRangeEditor(this.energy ? "history" : "insights"); return; }
    const edButton = event.target.closest("[data-ed-set],[data-ed-day],[data-ed-step],[data-ed-comfort],[data-ed-cmf]");
    if (edButton && !edButton.disabled && this.onEditorClick(edButton)) return;
    const energyButton = event.target.closest("[data-eact]");
    if (energyButton && energyButton.tagName !== "SELECT") { this.onEnergy(energyButton); return; }
    if (event.target.closest?.("[data-st-clear]")) { this.clearSettingsSearch(); return; }
    const button = event.target.closest("[data-act]");
    if (!button) return;
    const action = button.dataset.act || "";
    this.pendingReveal = button.dataset.sr ? this.searchById?.get(button.dataset.sr) || null : null;
    try {
      if (action === "customize") { this.beginEdit(); return; }
      if (action === "add-dashboard") { import("./companion-dashboard.js?v=2.3.0&rev=20261231-36").then(module => module.showDashboardAdd(this.page)).catch(error => this.page.status?.(error?.message || String(error), "error")); return; }
      if (action.startsWith("view:")) { this.go(action.slice(5)); return; }
      if (action === "close" || action === "sheet:cancel") { this.closeSheet(); return; }
      if (action === "dismiss") { this.closeSheet(false, false, true); return; }
      if (action === "sched-back") { this.backToSchedules(); return; }
      if (action.startsWith("health:")) { this.healthAction(action.slice(7), button); return; }
      if (action.startsWith("diag:")) { this.openDiagnostics(action.slice(5)); return; }
      if (action.startsWith("day:")) { const day = Number(action.slice(4)); this.keepPeriodOnce = true; this.openSheet("energy").then(() => { if (this.energy) { this.energy.day = day; this.paintEnergy(); } }); return; }
      if (action === "sheet-back") { const back = this.sheetBack; this.sheetBack = null; back?.(); return; }
      if (action === "sheet:apply") { if (this.editor?.kind === "schedule-edit" && !this.validSchedule()) return; this.applyEditor(); return; }
      if (action === "sched-new") { this.openSchedule(null); return; }
      if (action.startsWith("sched-edit:")) { const item = (this.data.precondition?.config?.schedules || []).find(s => s.id === action.slice(11)); if (item) this.openSchedule(item); return; }
      if (action === "sched-delete") { this.deleteSchedule(); return; }
      if (action === "attn-ack") { this.acknowledge(button.dataset.id, button.dataset.key); return; }
      if (action.startsWith("ed-fold:")) { if (this.editor) { const key = action.slice(8); this.editor.fold = this.editor.fold === key ? "" : key; this.paintEditor(); } return; }
      if (action === "plan-old") {
        this.planOld = !this.planOld;
        if (this.editor?.kind === "plan") this.paintEditor();
        else { const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"); body.innerHTML = this.planMarkup(); body.querySelector('[data-act="plan-old"]')?.focus({ preventScroll: true }); }
        return;
      }
      if (action === "adv-toggle") { if (this.editor) { this.editor.open = !this.editor.open; this.paintEditor(); } return; }
      if (action.startsWith("retry:")) {
        const key = action.slice(6);
        if (key === "charging" || key === "fuel" || key === "expenses") { this.load(); return; }
        this.req(key === "charger" ? "charger_limit_get" : key === "precondition" ? "precondition_get" : key === "activity" ? "car_log_get" : key === "maintenance" ? "maintenance_get" : "health_get", key === "activity" ? { range: "7", limit: 5 } : {})
          .then(value => { this.data[key] = value; delete this.errors[key]; this.paint(); })
          .catch(error => { this.errors[key] = error?.message || String(error); this.paint(); });
        return;
      }
      if (action.startsWith("period:")) {
        const value = action.slice(7);
        if (value === "custom") { this.openRangeEditor("insights"); return; }
        if (value === this.period && !this.custom) return;
        this.choiceSeq++;
        this.period = value; this.periodOffset = 0; this.custom = null; this.drOpen = false; this.drEditor = null;
        this.saveRangePreference("insights", this.rangeChoice("insights", { mode: value }));
        this.applyRange().catch(error => this.page.status?.(error?.message || String(error), "error"));
        return;
      }
      if (action.startsWith("energy:")) { this.setEnergyView(action.slice(7)); this.paint(); return; }
      if (this.embedded && action === "open:charger-setup") { const go = this.page.navigate; this.embeddedDone(); go?.("charger-setup"); return; }
      if (action.startsWith("open:")) {
        const kind = action.slice(5);
        /* Explore opens the detailed workspace on the range chosen here */
        if ((kind === "energy" || kind === "fuel") && !this.drOpen) { if (this.custom) this.keepRangeOnce = true; else if (button.closest('[data-k="expenses"],.w-energy')) this.keepPeriodOnce = true; }
        this.open(kind).then(() => this.revealPending()).catch(error => this.page.status?.(error?.message || String(error), "error"));
        return;
      }
    } catch (error) { this.page.status?.(error?.message || String(error), "error"); }
  }
  onEnergy(control) {
    const act = control.dataset.eact || "";
    const state = this.energy; if (!state) return;
    if (act === "session") { this.openSession(control.dataset.start); return; }
    if (act === "sedit") { this.editSession(state.detail); return; }
    if (act === "sdelete") { this.deleteSession(state.detail); return; }
    if (act.startsWith("tab:")) { state.tab = act.slice(4); this.paintEnergy(); this.sheetHead(null); return; }
    if (act === "metric" && control.dataset.which === "combined") { this.setCombinedMetric(control.dataset.value); this.paintEnergy(); return; }
    if (act === "metric") { state[control.dataset.which === "fuel" ? "fuelMetric" : "chargeMetric"] = control.dataset.value === "cost" ? "cost" : control.dataset.which === "fuel" ? "quantity" : "energy"; this.paintEnergy(); return; }
    if (act === "more") { this.loadSessions(true); return; }
    if (act === "unpriced") { this.showUnpriced(control.dataset.value); return; }
    if (act === "choose") {
      const open = !(state.choose || this.drOpen); state.choose = open;
      if (!open) this.closeRangeEditor(); else if (this.custom) { this.openRangeEditor("history"); return; }
      this.paintEnergy(); return;
    }
    if (act === "day-clear") { state.day = null; this.paintEnergy(); return; }
    if (act === "view") { state.view = control.dataset.value === "table" ? "table" : "list"; this.paintEnergy(); return; }
    if (act === "step") {
      const next = Math.min(0, (Number(this.periodOffset) || 0) + Number(control.dataset.value || 0));
      if (next === (Number(this.periodOffset) || 0)) return;
      this.periodOffset = next;
      state.rows = []; state.next = null; state.more = false; state.loading = true;
      this.paintEnergy(); this.load({ silent: true, period: true }); this.loadSessions(); return;
    }
    const value = control.dataset.value || control.value;
    if (act === "period") {
      /* Custom opens the shared calendar first: the applied range stays on screen until Apply */
      if (value === "custom") { this.openRangeEditor("history"); return; }
      state.choose = false;
      if (value === this.period && !this.custom) { this.closeRangeEditor(); this.paintEnergy(); return; }
      this.choiceSeq++;
      this.period = value; this.periodOffset = 0; this.custom = null; this.drOpen = false; this.drEditor = null;
      this.saveRangePreference("history", this.rangeChoice("history", { mode: value }));
      /* "busy" is the in-flight marker loadSessions itself sets; anything else would block the reload */
      state.rows = []; state.next = null; state.more = false; state.loading = true;
      this.paintEnergy();
      this.load({ silent: true, period: true }); this.loadSessions(); return;
    }
    if (act === "location" || act === "sort") {
      if (value === state[act]) return; state[act] = value;
      /* the full period is already here: filter and sort it in place, keeping the scroll */
      if (state.mode === "range" && state.all && state.loading !== "busy") { state.rows = this.sortSessions(this.locationSessions(state.all, state.location), state.sort); this.paintEnergy(); return; }
      this.loadSessions(); return;
    }
  }
  async onChange(event) {
    if (this.edit?.active) return;
    const target = event.target;
    if (target.dataset.select === "vehicle") {
      const car = (this.page?.vehicles || []).find(vehicle => vehicle.id === target.value);
      if (car) await this.page.select(car.id, car.views?.[0]?.id);
      return;
    }
    if (target.dataset.eact) { this.onEnergy(target); return; }
    if (target.dataset.ed) { this.onEditorInput(target, true); return; }
    if (target.hasAttribute("data-period")) { this.period = target.value; this.paint(); this.load({ silent: false }); return; }
    if (target.dataset.toggle) {
      const on = !!target.checked;
      const key = target.dataset.toggle;
      if (this.onEditorToggle(key, on, target)) return; /* a draft switch inside a quick editor: nothing is written yet */
      target.disabled = true;
      try {
        if (key === "sched-master") { await this.savePrecondition({ scheduling_enabled: on }, "sched-master"); if (this.editor?.kind === "schedules") this.paintEditor(); }
        else if (key.startsWith("sched:")) await this.toggleSchedule(key.slice(6), on);
        else await this.saveNotifications(key, on, target.dataset.focusKey || null);
      } finally { target.disabled = false; }
    }
  }
  onKey(event) {
    if (this.onSettingsSearchKey(event)) return;
    /* The charge limit slider has two step sizes (5 % up to 95, then 1 %): its arrow keys use the same rule as the
       steppers, so the coarse part cannot trap the keyboard on one value. */
    if (this.editor?.kind === "charge" && event.target.closest?.('input[data-ed="target"]')) {
      const dir = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
      if (dir) {
        event.preventDefault();
        const ui = window.__DEEPAL_COMPANION_UI, range = this.targetRange(), next = ui?.chargeTargetStep?.(this.editor.target, dir, range), rng = event.target;
        if (next !== undefined) { this.editor.target = next; rng.value = String(ui.chargeTargetSliderValue(next, range)); this.liveGauge(next, rng); }
        return;
      }
    }
    const handle = event.target.closest?.(".drag-handle");
    if (handle && this.edit?.active && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      this.moveWidget(handle.dataset.drag, event.key);
      return;
    }
    if (event.key === "Escape" && this.edit?.active) {
      event.preventDefault();
      this.releaseSortable(); this.edit = null; this.paint(true);
      return;
    }
    const bar = event.target.closest?.(".c-bar[data-tip]");
    if (bar && (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End")) {
      const bars = [...bar.closest("svg").querySelectorAll(".c-bar[data-tip]")], i = bars.indexOf(bar);
      const next = event.key === "Home" ? bars[0] : event.key === "End" ? bars.at(-1) : bars[i + (event.key === "ArrowLeft" ? -1 : 1)];
      if (next) { event.preventDefault(); next.focus(); }
      return;
    }
    if (bar && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      if (bar.closest(".cc-sheet .en-chart") && this.energy) this.selectDay(bar.dataset.day); else this.shadowRoot.querySelector(".c-tip-go")?.click();
      return;
    }
    if (!this.sheetOpen) return;
    if (event.key === "Escape") {
      if (this.page?.shadowRoot?.querySelector("dialog[open]") || this.shadowRoot.querySelector("dialog[open]") || this.canonRoot?.querySelector("dialog[open]") || document.querySelector("dialog[open]")) return; /* a nested editor closes itself first */
      event.preventDefault(); event.stopPropagation();
      if (this.sheetBack) { const back = this.sheetBack; this.sheetBack = null; back(); return; } /* Escape leaves a module editor first */
      this.closeSheet(); return; /* only the top window: its parent comes back */
    }
    if (event.key !== "Tab") return;
    const veil = this.shadowRoot.querySelector(".cc-veil"); if (!veil) return;
    const items = [...veil.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(node => !node.disabled && node.getClientRects().length);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = this.shadowRoot.activeElement;
    if (event.shiftKey && (active === first || !veil.contains(active))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !veil.contains(active))) { event.preventDefault(); first.focus(); }
  }
  async saveNotifications(key, on, focusKey, undone = false) {
    const source = this.data.notifications;
    if (!source?.value || this.saving.notifications) return;
    /* The Quick alerts widget is rebuilt in its own slot, never the whole Overview: the page, the other widgets and the
       focused switch stay where they are through the optimistic state and the backend answer. */
    const paint = () => { if (!this.paintWidgets(["alerts"], focusKey)) this.paint(); };
    const value = structuredClone(source.value);
    if (key === "notif-master") value.enabled = on;
    else if (key === "live-charging") value.live_charging = { ...(value.live_charging || {}), enabled: on };
    else if (key === "live-climate") value.live_climate = { ...(value.live_climate || {}), enabled: on };
    else if (key === "live-open") value.live_open = { ...(value.live_open || {}), enabled: on };
    else if (key.startsWith("rule:")) {
      /* One rule, the same way the Alert Center compiles it: the stored preference (ui.events[id].on) and the compiled
         rule's enabled flag, which also needs a phone. Never a whole category, never while notifications are off. */
      const id = key.slice(5);
      if (!value.enabled) { paint(); return; }
      const devices = this.phones(value).length;
      const rule = (value.rules || []).find(item => (item.preset || item.id) === id);
      if (!rule || !devices) { paint(); return; }
      value.ui = { ...(value.ui || {}), events: { ...(value.ui?.events || {}), [id]: { ...(value.ui?.events?.[id] || {}), on } } };
      value.rules = value.rules.map(item => (item.preset || item.id) === id ? { ...item, enabled: on && devices > 0 } : item);
    }
    this.saving.notifications = true; delete this.notices.notifications; paint();
    try {
      const result = await this.req("notifications_set", { value, expected: source.value });
      this.data.notifications = { ...source, value: result.value };
      if (result.merged) {
        this.page.status?.(this.t("Saved and combined with changes made elsewhere."), "success");
        /* a merge needs the merged value only: one read of this widget, never a reload of every widget */
        try { const fresh = await this.req("notifications_get", {}); if (fresh) this.data.notifications = fresh; } catch (_) { /* the saved value above stands */ }
      }
      else this.page.status?.(this.t("Saved"), "success", undone ? null : { label: this.t("Undo"), run: () => { if (!this.destroyed) this.saveNotifications(key, !on, null, true); } });
    } catch (error) {
      const text = this.UI?.tError?.(error?.message) || error?.message || String(error);
      this.notices.notifications = text; this.page.status?.(text, "error");
    } finally { this.saving.notifications = false; paint(); }
  }
  async savePrecondition(patch, focusKey) {
    if (!this.admin() || this.saving.precondition) return;
    /* the widget is updated where it stands, never the whole Overview: the page and the focus stay put */
    this.saving.precondition = true; this.paintPrecondition(focusKey);
    try {
      await this.req("precondition_set", { value: patch });
      const fresh = await this.req("precondition_get", {});
      this.data.precondition = fresh; this.page.status?.(this.t("Saved"), "success");
    } catch (error) { this.page.status?.(this.UI?.tError?.(error?.message) || error?.message || String(error), "error"); }
    finally { this.saving.precondition = false; this.paintPrecondition(focusKey); }
  }
}

if (!customElements.get("deepal-companion-control-center")) customElements.define("deepal-companion-control-center", ControlCenter);

/* The vehicle card's limit button: the Charge target window of this application, opened over the card. `host` is what the
   card gives in place of the panel: hass, config (live), selected (vehicle and view), t, request, patch, status, navigate and
   onClose. Nothing else of the Control Center is built or loaded. Returns a handle whose close() removes the window. */
export function mountChargeTarget(host, kind = "charge") {
  const center = document.createElement("deepal-companion-control-center");
  center.embedded = kind;
  center.panel = host;
  document.body.append(center);
  return { close() { center.embeddedDone(); } };
}

/* Mounted by the panel for the #control-center route; the returned handle keeps the panel's save guards working. */
export function mountControlCenter(panel, stage) {
  const center = document.createElement("deepal-companion-control-center");
  center.panel = panel;
  stage.append(center);
  const handle = center.mountControlCenter();
  return { ...handle, get destroyed() { return !!center.destroyed; }, openRoute(route) { center.openRoute(route); }, hassChanged() { center.hassChanged(); }, destroy() { center.destroy(); center.remove(); } };
}
