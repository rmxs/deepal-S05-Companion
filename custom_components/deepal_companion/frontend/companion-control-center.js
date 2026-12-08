/* Control Center (additive): one single-page dashboard on top of the existing Companion panel.
   Two primary destinations only (Overview, Settings). Every editor is opened through the shared overlay host and mounts the
   canonical existing page module (notifications, preconditioning, charger limit, maintenance, car log, health), so a setting is
   read and saved by exactly one controller. This is the only application: the old page addresses (#card, #sessions,
   #notifications ...) are routes into its workspaces (#control-center/<workspace>), handled by the panel's openRoute.
   Widget figures come from the existing backend operations; nothing is priced, aggregated over currencies or rounded here. */
import { preconditionStatus as canonicalPreconditionStatus } from "./companion-precondition.js?v=2.1.1&rev=20261208-07";
import { carLogGroup } from "./companion-car-log.js?v=2.1.1&rev=20261208-07";
import { climateControls, comfortControls, liveClimate, CLIMATE_CSS } from "./precondition-controls.js?v=2.1.1&rev=20261208-07";
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAY = 86400000;
/* Keep in step with source/colour-tokens.json (the card's single colour source; dark and light shades). */
const ACCENTS = {
  green: [[52, 211, 153], [52, 211, 153]], blue: [[0, 145, 255], [0, 92, 190]], violet: [[160, 105, 255], [105, 35, 210]],
  amber: [[255, 191, 0], [200, 120, 0]], rose: [[255, 50, 125], [205, 15, 95]], cyan: [[0, 200, 235], [0, 115, 140]],
  lime: [[130, 225, 0], [95, 155, 0]], coral: [[255, 99, 71], [205, 65, 40]], orange: [[255, 145, 0], [200, 100, 0]],
};
/* Fixed product colours (dark, light): the identity of a feature family, independent of the selected accent and of the
   semantic ok/warn/bad colours. The accent stays for primary actions, selection, switches and focus. */
const PRODUCT = {
  charge: [[45, 212, 170], [13, 148, 118]], climate: [[96, 165, 250], [37, 99, 235]], heat: [[251, 146, 60], [204, 92, 16]],
  security: [[129, 161, 234], [67, 97, 190]], finance: [[167, 139, 250], [109, 77, 220]], service: [[236, 138, 96], [190, 90, 50]],
  neutral: [[148, 163, 184], [90, 100, 115]], health: [[52, 211, 153], [16, 150, 100]],
};
const STATUS_TEXT = { ok: "OK", due_soon: "Due soon", due: "Due", overdue: "Overdue", setup_required: "Setup required", unavailable: "Unavailable", disabled: "Disabled" };
const STATUS_TONE = { ok: "ok", due_soon: "warn", due: "warn", overdue: "bad", setup_required: "off", unavailable: "off", disabled: "off" };
const CAT_ICON = { security: "mdi:shield-check-outline", charging: "mdi:ev-station", others: "mdi:alert-outline" };
/* Schedule and plan days use Python's weekday(): 0 = Monday ... 6 = Sunday. */
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/* Quick alerts: one representative existing rule per category (first available wins), then useful extras. */
const QUICK_RULES = [["charge_done"], ["unlocked", "open"], ["tires"], ["warn_crit", "warn"], ["battery_low", "fuel_low"], ["comfort", "climate"]];
const QUICK_FALLBACK = ["open", "warn", "key_battery", "fuel_low", "climate", "plugged_idle", "charge_interrupted", "lights", "offline"];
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
  climate: { icon: "mdi:fan", label: "Climate left on", group: "Other alerts" },
  offline: { icon: "mdi:cloud-off-outline", label: "Lost connection to the vehicle", group: "Other alerts" },
};
const STYLE = `
.cc-offline{margin:0;padding:10px 16px;font-size:13px;line-height:1.45;background:rgba(var(--ds-warn,250,204,21),.12);color:var(--primary-text-color);border-bottom:1px solid rgba(var(--ds-warn,250,204,21),.35)}
:host{display:block;color:var(--primary-text-color);color-scheme:var(--deepal-scheme,dark)}
/* The accent is the Companion accent (--ds-ac, set on this element by the panel's palette or by build()); it drives the
   gauge, the switches, the call-to-action buttons and the selected states, never a fixed green. */
:host{--cc-ac-rgb:var(--ds-ac,52,211,153);--cc-ac:rgb(var(--cc-ac-rgb));--cp-ink:rgb(var(--ds-ac-ink,16,21,18));--cp-accent:var(--cc-ac);--cp-accent-text:color-mix(in srgb,var(--cc-ac) var(--cp-accent-keep,100%),var(--primary-text-color));--cp-on-edge:color-mix(in srgb,var(--cc-ac) var(--cp-edge-keep,100%),var(--primary-text-color));--cc-ink:var(--cp-ink);--cc-track:var(--cp-track,color-mix(in srgb,var(--primary-text-color,#fff) 22%,transparent));--cc-line:var(--cp-off-line,var(--divider-color))}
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
.cc-tabs button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.16);color:var(--cc-ac)}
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
.w-title{min-width:0}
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
.gauge-btn{border:0;background:transparent;padding:0;border-radius:50%;flex:none;display:block}
.gauge-btn:hover .g-arc{filter:brightness(1.12)}
.gauge-btn:focus-visible{outline:2px solid var(--cc-ac);outline-offset:4px}
.seg{display:flex;padding:3px;gap:3px;border-radius:11px;border:1px solid var(--divider-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.04)}
.seg button{border:0;background:transparent;padding:6px 11px;border-radius:8px;font-size:12px;font-weight:600;color:var(--secondary-text-color);min-height:30px}
.seg button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.16);color:var(--cc-ac)}
.kpis{grid-column:1/-1;display:grid;grid-template-columns:repeat(var(--kpi-cols,4),minmax(0,1fr));gap:var(--gap)}
.kpi{display:grid;gap:4px;text-align:left;border:1px solid var(--divider-color);border-radius:var(--wr);padding:var(--wpad);background:var(--card-background-color);min-width:0;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.kpi:hover{border-color:rgba(var(--cc-ac-rgb),.4)}
.kpi-top{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--secondary-text-color);min-width:0}
.kpi-top ha-icon{--mdc-icon-size:16px;flex:none;color:var(--cc-ac)}
.kpi-top span{overflow-wrap:anywhere}
.kpi b{font-size:28px;line-height:1.15;letter-spacing:-.03em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.kpi small{font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.kpi[data-state=empty] b{font-size:22px;color:var(--secondary-text-color)}
.kpi[data-tone=warn] .kpi-top ha-icon{color:rgb(var(--ds-warn,250,204,21))}
.kpi[data-tone=bad] .kpi-top ha-icon{color:rgb(var(--ds-bad,248,113,113))}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(84px,1fr));gap:8px}
.stat{min-width:0;padding:9px 10px;border-radius:12px;background:rgba(var(--rgb-primary-text-color,255,255,255),.04);border:1px solid var(--divider-color)}
.stat span{display:block;font-size:10.5px;letter-spacing:.04em;text-transform:uppercase;color:var(--secondary-text-color);overflow-wrap:anywhere}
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
/* The Companion switch: the same track/thumb construction and tokens as the rest of the panel (--cp-sw-*), so both
   interfaces look and behave alike. The track is always visible, the checked track is the configured accent. */
.ccsw{position:relative;display:block;flex:none;width:var(--cp-sw-w,44px);height:var(--cp-sw-h,24px);cursor:pointer;touch-action:manipulation}
.ccsw input{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer;z-index:1}
.ccsw .sw{--k:var(--cp-sw-k,20px);position:absolute;inset:0;display:block;border-radius:999px;background:var(--cc-track);box-shadow:inset 0 0 0 1px var(--cc-line);transition:background-color .22s ease,box-shadow .22s ease}
.ccsw .sw::after{content:"";position:absolute;top:calc((var(--cp-sw-h,24px) - var(--k)) / 2);left:calc((var(--cp-sw-h,24px) - var(--k)) / 2);width:var(--k);height:var(--k);border-radius:999px;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .38s cubic-bezier(.3,1.3,.5,1),width .16s ease}
.ccsw input:checked+.sw{background:var(--cc-ac);box-shadow:inset 0 0 0 1px var(--cp-on-edge,transparent)}
.ccsw input:checked+.sw::after{transform:translateX(calc(var(--cp-sw-w,44px) - var(--k) - var(--cp-sw-h,24px) + var(--cp-sw-k,20px)))}
.ccsw:active .sw{--k:calc(var(--cp-sw-k,20px) + 5px)}
.ccsw input:disabled+.sw{opacity:.45}
.ccsw input:focus-visible+.sw{outline:2px solid var(--cc-ac);outline-offset:2px}
@media(prefers-reduced-motion:reduce){.ccsw .sw,.ccsw .sw::after{transition:none}}
.banner{display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:11px;font-size:11.5px;line-height:1.45;border:1px solid rgba(var(--ds-warn,250,204,21),.4);background:rgba(var(--ds-warn,250,204,21),.1);color:rgb(var(--ds-warn,250,204,21));overflow-wrap:anywhere}
.banner ha-icon{--mdc-icon-size:16px;flex:none}
.banner[data-tone=bad]{border-color:rgba(var(--ds-bad,248,113,113),.4);background:rgba(var(--ds-bad,248,113,113),.1);color:rgb(var(--ds-bad,248,113,113))}
.banner[data-tone=info]{border-color:var(--divider-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.04);color:var(--secondary-text-color)}
.gauge{position:relative;width:132px;height:132px;flex:none}
.gauge svg{display:block;width:100%;height:100%;overflow:visible}
.gauge .g-track{fill:none;stroke:rgba(var(--rgb-primary-text-color,255,255,255),.13);stroke-width:9}
.gauge .g-arc{fill:none;stroke:var(--cc-ac);stroke-width:9;stroke-linecap:round;transition:stroke-dasharray .4s cubic-bezier(.2,.8,.2,1)}
.gauge-centre{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:1px;text-align:center;pointer-events:none}
.gauge-centre b{font-size:27px;font-weight:750;letter-spacing:-.035em;font-variant-numeric:tabular-nums}
.gauge-centre span{font-size:10px;color:var(--secondary-text-color)}
.charge-top{display:flex;align-items:center;gap:14px;min-width:0}
.charge-facts{display:grid;gap:5px;min-width:0;font-size:12px}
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
.ev-txt{flex:1;min-width:0;font-size:12px;line-height:1.35;overflow-wrap:anywhere}
.ev-txt strong{display:block;font-size:12.5px;font-weight:600}
.ev-stamp{flex:none;text-align:right;font-size:10.5px;line-height:1.3;color:var(--secondary-text-color);white-space:nowrap}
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
.cc-veil{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.6);backdrop-filter:blur(2px)}
.cc-veil[hidden]{display:none}
.cc-sheet{display:flex;flex-direction:column;width:min(720px,100%);max-height:min(92dvh,1040px);min-height:0;border:1px solid var(--divider-color);border-radius:20px;background:var(--card-background-color);color:var(--primary-text-color);box-shadow:0 24px 60px rgba(0,0,0,.5);overflow:hidden}
.cc-sheet[data-size=compact]{width:min(480px,100%)}
.cc-sheet[data-size=wide]{width:min(1100px,100%)}
.cc-sheet[data-size=task]{width:min(800px,100%)}
.cc-sheet[data-size=full]{width:min(1420px,100%);height:min(92dvh,1040px)}
.cc-sheet .sh{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--divider-color);flex:none}
.cc-sheet{--tone-rgb:var(--cc-ac-rgb);background:radial-gradient(90% 60% at 0% 0%,rgba(var(--tone-rgb),.08),transparent 70%),var(--card-background-color)}
.cc-sheet[data-tone=charge]{--tone-rgb:var(--pc-charge,45,212,170)}.cc-sheet[data-tone=climate]{--tone-rgb:var(--pc-climate,96,165,250)}.cc-sheet[data-tone=heat]{--tone-rgb:var(--pc-heat,251,146,60)}
.cc-sheet[data-tone=security]{--tone-rgb:var(--pc-security,129,161,234)}.cc-sheet[data-tone=finance]{--tone-rgb:var(--pc-finance,167,139,250)}.cc-sheet[data-tone=service]{--tone-rgb:var(--pc-service,236,138,96)}
.cc-sheet[data-tone=neutral]{--tone-rgb:var(--pc-neutral,148,163,184)}.cc-sheet[data-tone=health]{--tone-rgb:var(--pc-health,52,211,153)}
:host{--cc-attn:245,158,11}:host([data-scheme=light]){--cc-attn:200,110,0}
.cc-sheet[data-tone=attention]{--tone-rgb:var(--cc-attn)}.cc-sheet[data-tone=attention-bad]{--tone-rgb:var(--ds-bad,248,113,113)}
/* Health overview */
.hz{display:grid;gap:12px;margin-bottom:14px}
.hz-top{display:grid;grid-template-columns:auto minmax(0,1fr);gap:18px;align-items:center}
.hz-ring{--h:var(--pc-health,52,211,153);position:relative;width:188px;height:188px}
.hz-ring[data-tone=off]{--h:var(--rgb-secondary-text-color,148,163,184)}.hz-ring[data-tone=warn]{--h:var(--cc-attn)}.hz-ring[data-tone=bad]{--h:var(--ds-bad,248,113,113)}
.hz-ring svg{width:100%;height:100%;filter:drop-shadow(0 0 14px rgba(var(--h),.35))}
.hz-track{fill:none;stroke:rgba(var(--h),.14);stroke-width:10}
.hz-arc{fill:none;stroke:rgb(var(--h));stroke-width:10;stroke-linecap:round}
.hz-mid{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:3px;text-align:center}
.hz-mid>ha-icon{--mdc-icon-size:24px;color:var(--secondary-text-color);margin-bottom:1px}
.hz-ring[data-tone=warn] .hz-mid>ha-icon,.hz-ring[data-tone=bad] .hz-mid>ha-icon{color:rgb(var(--h))}
.hz-mid span{font-size:12px;color:var(--secondary-text-color)}
.hz-mid b{display:inline-flex;align-items:center;gap:5px;max-width:132px;font-size:15px;line-height:1.2;font-weight:750;text-wrap:balance;color:rgb(var(--h))}
.hz-mid b ha-icon{--mdc-icon-size:18px}
.hz-mid small{max-width:124px;font-size:10.5px;line-height:1.25;text-wrap:balance;color:var(--secondary-text-color)}
.hz-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.hz-list li{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;min-height:38px;padding:4px 10px 4px 8px;border-radius:12px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025)}
.hz-gi{display:grid;place-items:center;width:30px;height:30px;border-radius:9px;background:rgba(var(--pc-health,52,211,153),.12);color:rgb(var(--pc-health,52,211,153))}
.hz-gi ha-icon{--mdc-icon-size:17px}
.hz-gl{font-size:13.5px;font-weight:600;overflow-wrap:anywhere}
.hz-b{padding:3px 10px;border-radius:8px;font-size:11.5px;font-weight:750;color:rgb(var(--ds-ok,52,211,153));background:rgba(var(--ds-ok,52,211,153),.14)}
.hz-list li[data-status=warning] .hz-b{color:rgb(var(--cc-attn));background:rgba(var(--cc-attn),.15)}
.hz-list li[data-status=none] .hz-b,.hz-list li[data-status=disabled] .hz-b,.hz-list li[data-status=not_applicable] .hz-b{color:var(--secondary-text-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.hz-list li[data-status=none] .hz-gl,.hz-list li[data-status=disabled] .hz-gl,.hz-list li[data-status=not_applicable] .hz-gl{color:var(--secondary-text-color)}
.hz-list li[data-status=acknowledged] .hz-b,.hz-sb[data-status=acknowledged]{color:var(--secondary-text-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.hz-list li[data-status=error] .hz-b{color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.15)}
.hz-list li[data-status=warning] .hz-gi{background:rgba(var(--cc-attn),.14);color:rgb(var(--cc-attn))}
.hz-list li[data-status=error] .hz-gi{background:rgba(var(--ds-bad,248,113,113),.14);color:rgb(var(--ds-bad,248,113,113))}
.hz-acts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.hz-empty-acts{margin-top:10px;grid-template-columns:minmax(0,260px)}
.cc-sheet .hz-btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:48px;padding:0 12px;border-radius:13px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.04);color:var(--primary-text-color);font:inherit;font-size:13.5px;font-weight:650;cursor:pointer}
.cc-sheet .hz-btn[aria-expanded=true]{border-color:var(--cc-ac);color:var(--cc-ac)}
.cc-sheet .hz-btn:disabled{opacity:.55;cursor:progress}
.hz-btn ha-icon{--mdc-icon-size:19px}
.st-foot{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:10px;margin:18px 0 4px}.st-foot .ghost{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;opacity:.85;color:inherit;text-decoration:none;background:transparent;border:0;cursor:pointer}
.hz-when{margin:10px 2px 0;min-height:1.4em;font-size:12px;color:var(--secondary-text-color)}
.cc-sheet .hz-btn[aria-busy=true]{cursor:progress}
.canon[hidden]{display:none!important}
@media(max-width:700px){.hz-top{grid-template-columns:minmax(0,1fr);justify-items:center}.hz-list{width:100%}.cc-sheet .hz-btn{flex-direction:column;gap:4px;min-height:64px;font-size:12px;text-align:center}}
.pr-row{grid-template-columns:auto minmax(0,1fr) auto}
.ed-row.pr-row{display:grid;align-items:center;gap:12px}
.pr-ico{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:rgba(var(--tone-rgb,45,212,170),.13);color:rgb(var(--tone-rgb,45,212,170))}
.pr-ico ha-icon{--mdc-icon-size:18px}
.pr-hero[data-on=true]{border-color:rgba(var(--tone-rgb,45,212,170),.4);background:linear-gradient(135deg,rgba(var(--tone-rgb,45,212,170),.16),rgba(var(--tone-rgb,45,212,170),.03) 65%)}
.pr-hero .w-ico{width:56px;height:56px;border-radius:16px}
.pr-hero .w-ico ha-icon{--mdc-icon-size:30px}
.cc-toast{position:fixed;left:50%;bottom:calc(24px + var(--safe-bottom,env(safe-area-inset-bottom,0px)));transform:translateX(-50%);z-index:120;display:flex;align-items:center;gap:9px;max-width:min(560px,calc(100vw - 32px));padding:11px 16px;border-radius:14px;border:1px solid var(--cc-line);background:var(--card-background-color,#222);color:var(--primary-text-color);box-shadow:0 12px 32px rgba(0,0,0,.35);font-size:13px;font-weight:600}
.cc-toast[hidden]{display:none}
.cc-toast ha-icon{--mdc-icon-size:18px;flex:none}
.cc-toast[data-kind=success] ha-icon{color:rgb(var(--ds-ok,52,211,153))}
.cc-toast[data-kind=error]{border-color:rgba(var(--ds-bad,248,113,113),.5)}.cc-toast[data-kind=error] ha-icon{color:rgb(var(--ds-bad,248,113,113))}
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
.cc-sheet .at-go{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px 0 16px;border:0;border-radius:12px;background:rgb(var(--a));color:#1b1206;font:inherit;font-size:14px;font-weight:700;cursor:pointer;white-space:nowrap}
.at-go ha-icon{--mdc-icon-size:18px}
.cc-sheet .at-ack{grid-column:1/-1;justify-self:end;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;padding:0 16px;border:1px solid var(--cc-line);border-radius:12px;background:transparent;color:var(--primary-text-color);font:inherit;font-size:13.5px;font-weight:650;cursor:pointer}.at-ack:disabled{opacity:.6}.at-ack ha-icon{--mdc-icon-size:18px}
.at-ok{display:flex;align-items:center;gap:10px;padding:18px;border-radius:16px;border:1px solid var(--cc-line);color:rgb(var(--ds-ok,52,211,153));font-weight:600}
.cc .chip-btn{cursor:pointer;font:inherit;font-size:11px;font-weight:650;gap:4px;padding:4px 6px 4px 8px;color:rgb(var(--cc-attn));border-color:rgba(var(--cc-attn),.45);background:rgba(var(--cc-attn),.12)}
.cc .chip-btn[data-tone=bad]{color:rgb(var(--ds-bad,248,113,113));border-color:rgba(var(--ds-bad,248,113,113),.45);background:rgba(var(--ds-bad,248,113,113),.12)}
.chip-btn ha-icon{--mdc-icon-size:14px}
@media(max-width:700px){.at-card{grid-template-columns:auto minmax(0,1fr);gap:14px;padding:16px}.at-ico{width:48px;height:48px}.at-ico::after{display:none}.at-t{padding-left:0}.cc-sheet .at-go{grid-column:1/-1;justify-content:center}.at-t h3{font-size:16px}}
.cc-sheet .sh{gap:12px;padding:14px 16px;border-bottom-color:transparent}
.cc-sheet .sh-ico{display:grid;place-items:center;flex:none;width:46px;height:46px;border-radius:14px;color:rgb(var(--tone-rgb));background:rgba(var(--tone-rgb),.14);border:1px solid rgba(var(--tone-rgb),.24)}
.cc-sheet .sh-ico ha-icon{--mdc-icon-size:24px}
.cc-sheet .sh-t{flex:1;min-width:0}
.cc-sheet .sh h2{flex:1;min-width:0;font-size:18px;font-weight:750;letter-spacing:-.015em;overflow-wrap:anywhere}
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
.en-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.en-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.en-filters{display:flex;gap:8px;flex-wrap:wrap}
.en-filters label{display:grid;gap:3px;font-size:10.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--secondary-text-color);min-width:0}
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
  .cc-sheet .sh-body{padding:12px 12px calc(24px + env(safe-area-inset-bottom,0px))}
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
  .gauge   .g-arc{transition:none}
}
/* ===== Control Center 2: bento composition, widget families, quick editors (scoped to this element) ===== */
:host{--c-free:rgb(var(--ds-ok,52,211,153));--c-paid:rgb(var(--ds-info,121,173,255));--c-unpriced:rgb(var(--ds-warn,250,204,21));--cc-soft:rgba(var(--rgb-primary-text-color,255,255,255),.045);--cc-soft2:rgba(var(--rgb-primary-text-color,255,255,255),.07);--safe-top:max(env(safe-area-inset-top,0px),var(--safe-area-inset-top,0px));--safe-bottom:max(env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px));--dock-h:64px}
.cc{container:cc/inline-size;padding:0 0 24px}
.cc-page{align-items:center;padding:4px 2px 14px}
.cc-page p{font-size:12.5px}
.cc-eyebrow{font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:var(--secondary-text-color);font-weight:600}
.eyebrow{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--secondary-text-color);font-weight:650}
.cc-grid{grid-template-columns:repeat(12,minmax(0,1fr))}
.kpis{grid-column:1/-1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--gap)}
.kpis.one{grid-template-columns:1fr}
.kpi{display:flex;align-items:center;gap:12px;padding:12px 14px;min-height:64px;border-color:var(--cc-line)}
.kpi-ico{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;background:rgba(var(--cc-ac-rgb),.13);color:var(--cc-ac)}
.kpi-ico ha-icon{--mdc-icon-size:21px}
.kpi[data-tone=warn] .kpi-ico{background:rgba(var(--ds-warn,250,204,21),.14);color:rgb(var(--ds-warn,250,204,21))}
.kpi[data-tone=bad] .kpi-ico{background:rgba(var(--ds-bad,248,113,113),.14);color:rgb(var(--ds-bad,248,113,113))}
.kpi[data-tone=finance] .kpi-ico{background:rgba(var(--pc-finance,167,139,250),.15);color:rgb(var(--pc-finance,167,139,250))}
.kpi[data-k=service]:not([data-tone]) .kpi-ico{background:rgba(var(--pc-service,236,138,96),.15);color:rgb(var(--pc-service,236,138,96))}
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
.foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:auto;min-height:40px}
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
.seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);border-radius:12px;border-color:var(--cc-line);background:var(--cc-soft)}
.seg button{min-height:36px;padding:6px 12px;border-radius:9px;font-size:12.5px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.seg button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.18);color:var(--cc-ac);box-shadow:inset 0 0 0 1px rgba(var(--cc-ac-rgb),.25)}
/* Energy Insights */
.en-ctl{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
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
.gauge-btn{align-self:center;border-radius:50%}
.gauge{width:var(--gs,210px);height:var(--gs,210px)}
.gauge svg{overflow:visible}
.gauge .g-face{fill:rgba(var(--cc-ac-rgb),.07);stroke:none}
.gauge .g-track{fill:none;stroke:var(--cc-soft2);stroke-width:2.2;stroke-linecap:round}
.gauge .g-arc{fill:none;stroke:var(--cc-ac);stroke-width:2.2;stroke-linecap:round;opacity:.9}
.gauge .g-tick{stroke:var(--cc-soft2);stroke-width:3.1;stroke-linecap:round}
.gauge .g-tick.on{stroke:var(--cc-ac);opacity:var(--o,1)}
.gauge[data-on=false] .g-face{fill:var(--cc-soft)}
.gauge-centre{gap:0}
.gauge-centre .eyebrow{font-size:8.5px}
.gauge-centre b{font-size:36px;line-height:1.05}
.gauge-centre b i{font-style:normal;font-size:20px;margin-left:1px}
.gauge[data-on=false] .gauge-centre b{font-size:26px;color:var(--secondary-text-color)}
.gauge-centre span:last-child{font-size:10.5px}
.charge-facts{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
/* Quick alerts */
.qa-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.qa{display:grid;gap:3px;align-content:start;padding:11px 12px;border-radius:13px;border:1px solid var(--cc-line);background:var(--cc-soft);min-width:0}
.qa-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:5px}
.qa-top>ha-icon{--mdc-icon-size:18px;display:grid!important;place-items:center;width:34px;height:34px;border-radius:10px;background:rgba(var(--pc-neutral,148,163,184),.12);color:var(--secondary-text-color)}
.qa[data-on=true] .qa-top>ha-icon{background:rgba(var(--pc-security,121,173,255),.15);color:rgb(var(--pc-security,121,173,255))}
.qa strong{font-size:13px;font-weight:650;line-height:1.25;overflow-wrap:anywhere}
.qa small{font-size:11px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.ccsw{width:44px;height:44px;display:grid;align-items:center}
.ccsw .sw{inset:10px 0}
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
  .w-pre .foot .note{flex:1 1 100%}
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
  .gauge{--gs:148px!important}
  .gauge-centre .eyebrow{font-size:7.5px;letter-spacing:.08em}
  .gauge-centre b{font-size:30px}
  .gauge-centre span:last-child{font-size:9.5px}
  .hero2{flex-wrap:nowrap;align-items:flex-start}
  .hero b{font-size:34px}
  .hero-cost b{font-size:22px}
  .hero small{font-size:11.5px}
  .seg button{padding:5px 8px;font-size:12px;white-space:normal;line-height:1.15;text-overflow:clip}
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
  .cc-page{padding:2px 2px 12px;flex-wrap:nowrap}
  .cc-page h2{font-size:28px}
  .cc-page p{font-size:12px}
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
  .cc-actions{flex-wrap:nowrap}
  .dock button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.15)}
}
@media(max-width:360px){.cc-page{flex-wrap:wrap;gap:8px}.cc-page>div{min-width:0}.cc-page h2{font-size:24px}.cc-actions{flex-wrap:wrap}}
@media(prefers-reduced-motion:reduce){.gauge .g-arc{transition:none}}
/* ===== Overlay host ===== */
.cc-veil{padding:16px}
.cc-sheet .sh{min-height:56px}
.cc-sheet .x{width:44px;height:44px;border-radius:12px}
.cc-sheet[data-size=full] .sh{padding-top:calc(12px + var(--safe-top))}
.cc-sheet{max-height:calc(100dvh - 32px - var(--safe-top))}
@media(max-width:700px){
  .cc-veil{padding:0}
  .cc-sheet,.cc-sheet[data-size=compact],.cc-sheet[data-size=wide],.cc-sheet[data-size=standard]{max-height:calc(100dvh - var(--safe-top) - 10px)}
  /* compact and standard popups are bottom sheets on a phone: anchored to the bottom edge, safe-area aware */
  .cc-veil{place-items:end stretch}
  .cc-sheet[data-size=compact],.cc-sheet[data-size=standard]{width:100%;max-width:none;border-radius:22px 22px 0 0;border-bottom:0;padding-bottom:env(safe-area-inset-bottom,0px)}
  .cc-sheet[data-size=full],.cc-sheet[data-size=wide],.cc-sheet[data-size=task]{width:100%;height:100dvh;max-height:100dvh;border-radius:0}
  .cc-sheet[data-size=wide] .sh,.cc-sheet[data-size=task] .sh{padding-top:calc(12px + var(--safe-top))}
  .cc-sheet .sh{padding:10px 12px}
  .cc-sheet .sh-ico{width:40px;height:40px;border-radius:12px}
  .cc-sheet .sh h2{font-size:16.5px}
}
/* ===== Charge target ===== */
/* the charging artwork lies behind the whole sheet (header included) and fades out before the controls */
.cc-sheet[data-kind=charge]{position:relative;isolation:isolate;background:var(--card-background-color)}
.cc-sheet[data-kind=charge]::before{content:"";position:absolute;z-index:-1;inset:0;border-radius:inherit;background:linear-gradient(180deg,rgba(4,10,14,.18) 0%,rgba(4,10,14,.42) 38%,rgba(4,10,14,.78) 70%,var(--card-background-color) 100%),var(--ct-art,none) 72% 18%/cover no-repeat;pointer-events:none}
:host([data-scheme=light]) .cc-sheet[data-kind=charge]::before{opacity:.22}
.cc-sheet[data-kind=charge] .sh-foot,.cc-sheet[data-kind=charge] .sh{background:transparent}
.ct{position:relative;display:grid;gap:14px;padding:0 6px 2px}
.ct-gauge{display:grid;place-items:center;padding:4px 0 0}
.sr{position:relative;width:min(300px,78vw);aspect-ratio:1}
.sr svg{display:block;width:100%;height:100%}
.sr-seg{fill:rgba(var(--rgb-primary-text-color,255,255,255),.09)}
.sr-seg.on{fill:rgb(var(--pc-charge,45,212,170));opacity:var(--o,1);filter:drop-shadow(0 0 3px rgba(var(--pc-charge,45,212,170),.35))}
.sr-mid{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;text-align:center;gap:2px;pointer-events:none}
.sr-mid ha-icon{--mdc-icon-size:34px;color:rgb(var(--pc-charge,45,212,170));margin-bottom:6px}
.sr-mid b{font-size:64px;line-height:1;font-weight:780;letter-spacing:-.045em;font-variant-numeric:tabular-nums}
.sr-mid b i{font-style:normal;font-size:40px;letter-spacing:-.02em;margin-left:2px}
.sr-mid span{font-size:15px;color:var(--secondary-text-color)}
.sr[data-on=false] .sr-mid b{font-size:40px;color:var(--secondary-text-color)}
.ct-facts{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:-4px}
.ct-lim{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-top:4px}
.ct-lim span{font-size:15px;font-weight:700}
.ct-lim b{font-size:17px;font-weight:750;font-variant-numeric:tabular-nums}
.rng.ct-rng{--cc-ac:rgb(var(--pc-charge,45,212,170))}
.rng.ct-rng::-webkit-slider-runnable-track{height:8px;background:linear-gradient(90deg,rgb(var(--pc-charge,45,212,170)) var(--p),rgba(var(--rgb-primary-text-color,255,255,255),.12) var(--p))}
.rng.ct-rng::-webkit-slider-thumb{background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--pc-charge,45,212,170),.45),0 2px 8px rgba(0,0,0,.4)}
.rng.ct-rng::-moz-range-progress{background:rgb(var(--pc-charge,45,212,170))}
.rng.ct-rng::-moz-range-thumb{background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--pc-charge,45,212,170),.45)}
.ct-presets{padding:5px;gap:5px;border-radius:16px}
.ct-presets button{min-height:46px;border-radius:12px;font-size:15px;font-weight:650}
.ct-presets button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.16);color:var(--primary-text-color);box-shadow:inset 0 0 0 2px var(--cc-ac)}
.ct-info{display:flex;align-items:flex-start;gap:12px;margin:0;padding:14px 16px;border-radius:16px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.03);font-size:13.5px;line-height:1.5}
.ct-info ha-icon{--mdc-icon-size:22px;color:rgb(var(--pc-charge,45,212,170))}
.ct-info[data-tone=warn]{border-color:rgba(var(--ds-warn,250,204,21),.35);background:rgba(var(--ds-warn,250,204,21),.07)}
.ct-info[data-tone=warn] ha-icon{color:rgb(var(--ds-warn,250,204,21))}
.ct-info[data-tone=bad]{border-color:rgba(var(--ds-bad,248,113,113),.35);background:rgba(var(--ds-bad,248,113,113),.07)}
.ct-info[data-tone=bad] ha-icon{color:rgb(var(--ds-bad,248,113,113))}
.ct-info[data-tone=off] ha-icon{color:var(--secondary-text-color)}
.ct-link{display:flex;align-items:center;gap:12px;width:100%;padding:10px 12px;border-radius:14px;border:1px solid transparent;background:transparent;font:inherit;color:inherit;text-align:left}
.ct-link:hover{border-color:var(--cc-line)}
.ct-link>ha-icon:first-child{--mdc-icon-size:20px;color:rgb(var(--pc-charge,45,212,170))}
.ct-link span{flex:1;min-width:0;font-size:13.5px;font-weight:650}
.ct-link small{display:block;font-size:12px;font-weight:400;color:var(--secondary-text-color)}
.ct-link>ha-icon:last-child{--mdc-icon-size:18px;color:var(--secondary-text-color)}
.cc-sheet[data-kind=charge] .sh-foot{border-top:0;background:transparent;padding-top:4px}
@media(max-width:700px){.sr{width:min(250px,70vw)}.sr-mid b{font-size:52px}.sr-mid b i{font-size:32px}.ct-presets button{min-height:42px;font-size:14px;padding:4px}}
/* ===== Schedule editor ===== */
.se{display:grid;gap:12px;--se-cool:var(--pc-climate,96,165,250);--se-neutral:var(--ds-ok,52,211,153);--se-warm:var(--pc-heat,251,146,60)}
.se-name{display:flex;align-items:center;gap:14px;margin:0}
.se-name span{flex:none;font-size:13px;color:var(--secondary-text-color)}
.se-name input,.se-tile input{flex:1;min-width:0;font:inherit;color:inherit;border:1px solid var(--cc-line);border-radius:12px;background:var(--cc-soft);padding:10px 12px;font-size:14px;color-scheme:var(--deepal-scheme,dark)}
.se-seg{padding:4px;gap:4px;border-radius:14px}
.se-seg button{min-height:42px;font-size:14px;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.se-seg button ha-icon{--mdc-icon-size:19px}
.se-seg button[aria-pressed=true]{background:var(--cc-ac);color:var(--cc-ink);box-shadow:none}
.se-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.se-ico{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--secondary-text-color)}
.se-ico ha-icon{--mdc-icon-size:20px}
.se-tile{display:flex;align-items:center;gap:12px;min-width:0;margin:0;padding:8px 12px 8px 8px;border-radius:16px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025)}
.se-tile>span:not(.se-ico){display:grid;gap:2px;flex:1;min-width:0}
.se-tile small{font-size:12px;color:var(--secondary-text-color)}
.se-tile input{border:0;background:transparent;padding:0;font-size:24px;font-weight:720;letter-spacing:-.01em;min-height:34px}
.se-tile input[type=date]{font-size:17px}
.se-rep .se-seg{flex:1}
.se-rep .se-seg button{min-height:36px;font-size:13px}
.se-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px}
.se-days button{min-height:40px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);font-size:13px;font-weight:650;color:var(--secondary-text-color);padding:0 4px}
.se-days button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.2);border-color:rgba(var(--cc-ac-rgb),.55);color:var(--primary-text-color)}
.se-rec{margin:-4px 2px 0}
.se-card{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:6px 14px;padding:12px 14px 12px 12px;border-radius:18px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025)}
.se-card>strong{font-size:15px;font-weight:700;min-width:0}
.se-card>strong small{font-weight:400;font-size:12.5px;color:var(--secondary-text-color)}
.se-temp{--se-tone:var(--se-cool)}.se-temp[data-tone=neutral]{--se-tone:var(--se-neutral)}.se-temp[data-tone=warm]{--se-tone:var(--se-warm)}
.se-temp .se-ico{color:rgb(var(--se-tone))}
.se-tword{grid-column:2/-1;margin:-4px 0 0;font-size:12px;font-weight:650;color:rgb(var(--se-tone))}
.se-step{display:flex;align-items:center;gap:14px}
.se-step b{min-width:92px;text-align:center;font-size:30px;font-weight:720;letter-spacing:-.02em;color:rgb(var(--se-tone,var(--se-cool)));font-variant-numeric:tabular-nums}
.se-pm{display:grid;place-items:center;width:42px;height:42px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);color:inherit;padding:0}
.se-pm ha-icon{--mdc-icon-size:20px}
.se-trng{grid-column:2/-1}
/* One fixed temperature scale (cool, comfortable, warm) along the whole track; the part above the value is dimmed. */
.rng.se-trng::-webkit-slider-runnable-track{background:linear-gradient(90deg,transparent calc(var(--p) + .1%),color-mix(in srgb,var(--card-background-color,#1e1e1e) 72%,transparent) calc(var(--p) + .1%)),linear-gradient(90deg,rgb(var(--se-cool)) 0%,rgb(var(--se-neutral)) 28%,rgb(var(--se-neutral)) 43%,rgb(var(--se-warm)) 100%)}
.rng.se-trng::-webkit-slider-thumb{background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--se-tone,var(--se-cool)),.5),0 2px 8px rgba(0,0,0,.4)}
.rng.se-trng::-moz-range-track{background:linear-gradient(90deg,rgb(var(--se-cool)) 0%,rgb(var(--se-neutral)) 28%,rgb(var(--se-neutral)) 43%,rgb(var(--se-warm)) 100%);opacity:.35}
.rng.se-trng::-moz-range-progress{background:transparent}
.se-dur .se-ico{color:rgb(var(--pc-charge,45,212,170))}
.se-dur{grid-template-columns:auto auto minmax(0,1fr) auto}
.rng.se-drng{--cc-ac:rgb(var(--pc-charge,45,212,170))}
.rng.se-drng::-webkit-slider-thumb{background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--pc-charge,45,212,170),.45),0 2px 8px rgba(0,0,0,.4)}
.se-pill{min-width:84px;padding:8px 12px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);text-align:center;font-size:17px;font-weight:700;font-variant-numeric:tabular-nums}
.se-cmf{grid-template-columns:auto minmax(0,1fr);align-items:start}
.se-cmf>strong{align-self:center}
.cmf-row{grid-column:1/-1;display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:end}
.cmf-g{display:grid;gap:8px;justify-items:center;min-width:0}
.cmf-g:first-child{justify-self:start}.cmf-g:last-child{justify-self:end}
.cmf-g.mid{padding:0 18px;border-left:1px solid var(--cc-line);border-right:1px solid var(--cc-line)}
.cmf-g>span{font-size:12.5px;color:var(--secondary-text-color)}
.cmf-g>div{display:flex;gap:10px}
.cmf{--c:var(--pc-heat,251,146,60);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;width:64px;height:60px;padding:0;border-radius:16px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--secondary-text-color);transition:background .2s,border-color .2s,color .2s}
.cmf.cool{--c:var(--pc-climate,96,165,250)}
.cmf[aria-pressed=true]{border-color:rgba(var(--c),.7);background:rgba(var(--c),.14);color:rgb(var(--c))}
.cmf .ci{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.cmf .ci .k{fill:currentColor;stroke:none}
.cmf-lv{display:flex;gap:4px;height:6px}
.cmf-lv i{width:6px;height:6px;border-radius:50%;background:rgba(var(--rgb-primary-text-color,255,255,255),.22)}
.cmf-lv i.f{background:rgb(var(--c))}
.se-on .ccsw{justify-self:end}
.se-warn{display:flex;align-items:center;gap:8px;color:rgb(var(--ds-warn,250,204,21))}
.se-warn ha-icon{--mdc-icon-size:18px}
@media(max-width:700px){
  .se-two{grid-template-columns:minmax(0,1fr)}
  .se-days{gap:5px}.se-days button{font-size:12px;min-height:38px}
  .se-card{grid-template-columns:auto minmax(0,1fr);padding:12px}
  .se-step{grid-column:1/-1;justify-content:center}
  .se-trng{grid-column:1/-1}
  .se-dur{grid-template-columns:auto minmax(0,1fr) auto}.se-drng{grid-column:1/-1;grid-row:2}
  .cmf{width:52px;height:54px;border-radius:14px}.cmf-row{gap:6px}.cmf-g>div{gap:6px}.cmf-g.mid{padding:0 8px}
  .se-name{flex-direction:column;align-items:stretch;gap:6px}
  .cc-sheet[data-kind=schedule-edit] .sh-foot .btn1,.cc-sheet[data-kind=schedule-edit] .sh-foot .btn2{font-size:13.5px;padding:8px 10px;white-space:nowrap}
}
/* Preconditioning widget: next run, then the schedules with their own switches (no analogue clock) */
.w-pre .w-head{align-items:center}
.nr2{display:grid;gap:8px;padding:12px 14px;border-radius:14px;border:1px solid var(--cc-line);background:rgba(var(--pc-climate,96,165,250),.06)}
.nr2-top{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--secondary-text-color)}
.nr2-main{display:flex;align-items:center;justify-content:space-between;gap:10px}
.nr2-main b{font-size:24px;font-weight:740;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.nr2-cal{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--secondary-text-color);padding:0}
.nr2-cal ha-icon{--mdc-icon-size:19px}
.nr2-facts{display:flex;align-items:center;gap:16px;flex-wrap:wrap;font-size:13px;font-weight:600}
.nr2-facts span{display:inline-flex;align-items:center;gap:6px}
.nr2-facts ha-icon{--mdc-icon-size:17px;color:rgb(var(--pc-climate,96,165,250))}
.nr2-facts .nr2-name{font-weight:400;color:var(--secondary-text-color);margin-left:auto}
.nr2-empty strong{font-size:13.5px;font-weight:600}
.sq-list{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;min-width:0}
.sq{display:flex;align-items:center;gap:12px;min-width:0;min-height:46px;padding:4px 2px;border-bottom:1px solid var(--cc-line)}
.sq:last-child{border-bottom:0}
.sq-t{flex:1;min-width:0;display:flex;align-items:baseline;gap:10px}
.sq-t b{font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}
.sq-t small{min-width:0;font-size:12px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.sq[data-on=false] .sq-t b{color:var(--secondary-text-color)}
/* ===== Charge plan editor ===== */
.pe{display:grid;gap:12px}
.pe-card{display:flex;align-items:center;gap:12px;padding:12px 14px 12px 12px;border-radius:18px;border:1px solid var(--cc-line);background:rgba(var(--pc-charge,45,212,170),.06)}
.pe-ico{color:rgb(var(--pc-charge,45,212,170))}
.pe-t{flex:1;min-width:0;display:grid;gap:2px}
.pe-t strong{font-size:15px}
.pe-t small{font-size:12.5px;color:var(--secondary-text-color)}
.pe-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.pe-two.off{opacity:.6}
.pe-two .se-tile{padding:10px 14px;min-height:72px}
.pe-two .pe-k{--mdc-icon-size:20px;color:var(--secondary-text-color)}
.cd-scope .cd-count{flex:none;white-space:nowrap}
.pe-end{flex-direction:column;align-items:stretch;justify-content:center;gap:2px}.pe-endrow{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}.pe-endrow>input,.pe-endrow>.pe-full{flex:1;min-width:0}
.pe-full{display:inline-flex;align-items:center;gap:8px;font-size:19px;font-weight:700;min-height:34px}
.pe-full ha-icon{--mdc-icon-size:22px;color:rgb(var(--pc-charge,45,212,170))}
.pe-fullbtn{flex:none;min-height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--cc-line);background:var(--cc-soft);font:inherit;font-size:12.5px;font-weight:650;color:var(--secondary-text-color)}
.pe-fullbtn[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.18);border-color:rgba(var(--cc-ac-rgb),.5);color:var(--primary-text-color)}
.pe-bar{position:relative;height:16px;border-radius:999px;background:rgba(var(--rgb-primary-text-color,255,255,255),.08);overflow:hidden;margin-top:4px}
.pe-bar i{position:absolute;top:0;bottom:0;background:linear-gradient(90deg,rgba(var(--pc-charge,45,212,170),.75),rgb(var(--pc-charge,45,212,170)))}
.pe-bar em{position:absolute;top:0;bottom:0;width:24px;margin-left:-24px;background:linear-gradient(90deg,transparent,rgba(var(--rgb-primary-text-color,255,255,255),.08))}
.pe-bar.off i{background:rgba(var(--rgb-primary-text-color,255,255,255),.22)}
.pe-k2{margin-top:-4px}
.pe-tz{display:flex;align-items:center;gap:10px;margin:0;padding:10px 14px;border-radius:14px;border:1px solid var(--cc-line);font-size:13px;color:var(--secondary-text-color)}
.pe-tz ha-icon{--mdc-icon-size:18px}
.pe-lock{display:flex;align-items:flex-start;gap:10px;margin:0;padding:12px 14px;border-radius:14px;border:1px solid rgba(var(--ds-warn,250,204,21),.35);background:rgba(var(--ds-warn,250,204,21),.07);font-size:13px}
.pe-lock ha-icon{--mdc-icon-size:18px;color:rgb(var(--ds-warn,250,204,21))}
@media(max-width:700px){.pe-two{grid-template-columns:minmax(0,1fr)}}
/* ===== Energy workspace ===== */
.en.en2{max-width:none;gap:14px;width:100%;box-sizing:border-box;grid-template-columns:minmax(0,1fr)}
.en.en2>*{min-width:0;max-width:100%}.en-cmb{grid-template-columns:minmax(0,1fr);min-width:0;width:100%}.en-cmb>*{min-width:0}
.cc-sheet[data-kind=energy] .sh-body,.cc-sheet[data-kind=fuel] .sh-body{scrollbar-gutter:stable;overflow-x:hidden}
.en-metric{margin-left:auto}.en-metric button{padding:5px 12px;font-size:12px}.en-card>header .en-metric+.en-key{flex-basis:100%}
.en-metric button[aria-pressed=true]{background:var(--cc-ac);color:var(--cc-ink);box-shadow:none}
.en2 .en-bar{justify-content:space-between}
.en-tabs button{display:inline-flex;align-items:center;gap:7px;padding:6px 16px}
.en-tabs button ha-icon{--mdc-icon-size:17px}
.en-tabs button[aria-pressed=true],.en-period button[aria-pressed=true]{background:var(--cc-ac);color:var(--cc-ink);box-shadow:none}
.en-kpis2{grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.kpi2{--k:var(--pc-charge,45,212,170);display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:16px;border:1px solid var(--cc-line);background:linear-gradient(150deg,rgba(var(--k),.08),transparent 60%),rgba(var(--rgb-primary-text-color,255,255,255),.025);min-width:0}
.kpi2[data-tone=finance]{--k:var(--pc-finance,167,139,250)}.kpi2[data-tone=ok]{--k:var(--ds-ok,52,211,153)}.kpi2[data-tone=neutral]{--k:var(--pc-neutral,148,163,184)}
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
.en-chart{grid-column:1;grid-row:1}
.en-chart .chart{max-width:none}
.en-break{grid-column:1;grid-row:2}
.en-sess{grid-column:2;grid-row:1/span 2;align-self:stretch;display:flex;flex-direction:column}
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
.en-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:4px}
.en-facts span{display:grid;gap:2px;padding:10px 12px;border-radius:12px;background:rgba(var(--rgb-primary-text-color,255,255,255),.04);font-size:12px;color:var(--secondary-text-color)}
.en-facts b{font-size:18px;color:var(--primary-text-color)}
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
.en-step{display:inline-flex;align-items:center;gap:4px;padding:3px;border-radius:11px;border:1px solid var(--divider-color);min-height:38px}
.en-step b{min-width:150px;text-align:center;font-size:12.5px;font-weight:650;font-variant-numeric:tabular-nums}
.en-stepb{display:grid;place-items:center;width:36px;height:32px;border:0;border-radius:8px;background:transparent;color:var(--primary-text-color);cursor:pointer}
.en-stepb:disabled{opacity:.35;cursor:default}.en-stepb ha-icon{--mdc-icon-size:20px}
.en-stepb:focus-visible,.en-tlink:focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}
.en-view{margin-left:auto}.en-view button{display:grid;place-items:center;min-width:36px;padding:4px 8px}.en-view ha-icon{--mdc-icon-size:18px}
.en-table-wrap{overflow-x:auto;border:1px solid var(--cc-line);border-radius:12px;flex:1 1 auto}
.en-table{width:100%;border-collapse:collapse;font-size:12.5px;min-width:480px}
.en-table th{position:sticky;top:0;text-align:left;font-size:11px;font-weight:650;text-transform:uppercase;letter-spacing:.04em;color:var(--secondary-text-color);padding:8px 10px;background:var(--card-background-color);border-bottom:1px solid var(--cc-line)}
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
.cc-sheet .hz-areas{display:grid;gap:10px;margin-top:16px}.cc-sheet .hz-areas>h3{margin:4px 2px 0;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--secondary-text-color)}
.cc-sheet .hz-area{border:1px solid var(--cc-line);border-radius:18px;background:var(--card-background-color);min-width:0}
.cc-sheet .hz-area>summary{display:flex;align-items:center;gap:12px;min-height:60px;padding:10px 16px;list-style:none;cursor:pointer}.cc-sheet .hz-area>summary::-webkit-details-marker{display:none}
.cc-sheet .hz-area>summary>span{flex:1;display:grid;gap:2px;min-width:0}.cc-sheet .hz-area>summary strong{font-size:14px}.cc-sheet .hz-area>summary small{font-size:12px;color:var(--secondary-text-color)}
.cc-sheet .hz-area>summary .lead{--mdc-icon-size:22px;color:var(--cc-ac)}.cc-sheet .hz-area[open] .hz-chev{transform:rotate(180deg)}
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
.cc-sheet .hz-area>summary .hz-sb{flex:none}.cc-sheet .hz-sb[data-status=warning]{color:rgb(var(--cc-attn));background:rgba(var(--cc-attn),.15)}.cc-sheet .hz-sb[data-status=error]{color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.15)}.cc-sheet .hz-sb[data-status=none],.cc-sheet .hz-sb[data-status=disabled],.cc-sheet .hz-sb[data-status=not_applicable]{color:var(--secondary-text-color);background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.en2 .en-foot .ghost{gap:7px}
.en-empty{display:grid;justify-items:center;gap:10px;padding:56px 20px;border-radius:18px;border:1px dashed var(--cc-line);text-align:center;color:var(--secondary-text-color)}
.en-empty>ha-icon{--mdc-icon-size:40px;color:rgb(var(--pc-neutral,148,163,184))}
.en-empty strong{font-size:16px;color:var(--primary-text-color)}
.en-empty span{max-width:420px;font-size:13px}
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
.sd-ed .cc-editor-head .cc-close{display:none}
@media(max-width:1000px){.en-grid{grid-template-columns:minmax(0,1fr);grid-template-rows:none}.en-chart,.en-break,.en-sess{grid-column:1;grid-row:auto}.en-kpis2{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){
  .sb-k{grid-template-columns:minmax(0,1fr)}
  .en2 .en-bar{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
  .en2 .en-bar .seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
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
.btn1,.btn2{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:48px;padding:10px 16px;border-radius:14px;font:inherit;font-size:14px;font-weight:700}
.btn1{border:0;background:var(--cc-ac);color:var(--cc-ink)}
.btn1:disabled{opacity:.45;cursor:default}
.btn1.sm{min-height:42px;padding:8px 14px;font-size:13px;border-radius:12px}
.btn1 ha-icon,.btn2 ha-icon{--mdc-icon-size:19px}
.btn2{border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--primary-text-color)}
.btn2.icon-btn{width:48px;padding:0;flex:none}
.btn2.danger{color:rgb(var(--ds-bad,248,113,113));border-color:rgba(var(--ds-bad,248,113,113),.35)}
.ed-card{display:grid;gap:12px;padding:16px;border-radius:18px;border:1px solid var(--cc-line);background:var(--card-background-color);min-width:0}
.ed-hero{background:linear-gradient(165deg,rgba(var(--cc-ac-rgb),.09),rgba(var(--cc-ac-rgb),0) 55%),var(--card-background-color)}
.ed-card h4{margin:0;font-size:15px;font-weight:700}
.ed-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;font-size:14px}
.ed-row>span{display:grid;gap:2px;min-width:0}
.ed-row strong{font-size:14px;font-weight:650;overflow-wrap:anywhere}
.ed-row small{font-size:12px;color:var(--secondary-text-color)}
.ed-row+.ed-row{border-top:1px solid var(--cc-line);padding-top:8px}
.ed-sep{border-top:1px solid var(--cc-line);padding-top:12px}
.ed-toggle{width:100%;border:0;background:transparent;padding:0;font:inherit;color:inherit;text-align:left}
.ed-err{margin:0;padding:10px 12px;border-radius:12px;font-size:13px;color:rgb(var(--ds-bad,248,113,113));background:rgba(var(--ds-bad,248,113,113),.1);border:1px solid rgba(var(--ds-bad,248,113,113),.35)}
.ed-gauge{display:grid;place-items:center}
.ed-big{font-size:40px;font-weight:760;letter-spacing:-.03em;color:rgb(var(--ds-info,121,173,255));font-variant-numeric:tabular-nums}
.ed-mid{font-size:22px;font-weight:720;font-variant-numeric:tabular-nums}
.ed-xl{display:block;font-size:46px;font-weight:780;letter-spacing:-.04em;line-height:1.05;font-variant-numeric:tabular-nums}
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
.st-quick{display:grid;gap:12px}
.w-agenda{grid-column:1/-1;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:14px 18px;padding:12px 16px!important}
.ag-head h3{margin:0;font-size:13px;font-weight:650;color:var(--secondary-text-color);text-transform:uppercase;letter-spacing:.06em}
.ag-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;min-width:0}
.ag-item{display:flex;align-items:center;gap:10px;min-width:0;min-height:52px;padding:8px 12px;border:1px solid var(--cc-line);border-radius:14px;background:var(--cc-soft);text-align:left;font:inherit;color:inherit;cursor:pointer}
.ag-item:hover{border-color:rgba(var(--cc-ac-rgb),.4)}
.ag-ico{display:grid;place-items:center;width:32px;height:32px;flex:none;border-radius:10px;background:rgba(var(--pc-neutral,148,163,184),.14);color:rgb(var(--pc-neutral,148,163,184))}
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
.ag-qa .qa{--qt:var(--pc-neutral,148,163,184);position:relative;display:grid;justify-items:center;align-content:center;gap:5px;box-sizing:border-box;width:auto;min-width:0;min-height:72px;padding:10px 6px;border:1px solid rgba(var(--qt),.3);border-radius:14px;background:rgba(var(--qt),.1);color:var(--primary-text-color);font:inherit;text-align:center;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background-color .18s ease,border-color .18s ease,scale .2s ease}
.ag-qa .qa[data-tone=climate]{--qt:var(--pc-climate,96,165,250)}.ag-qa .qa[data-tone=schedule]{--qt:var(--pc-finance,167,139,250)}.ag-qa .qa[data-tone=charge]{--qt:var(--pc-charge,45,212,170)}.ag-qa .qa[data-tone=service]{--qt:var(--pc-service,236,138,96)}
.ag-qa .qa ha-icon{--mdc-icon-size:24px;color:rgb(var(--qt))}
.ag-qa .qa span{position:static;width:auto;height:auto;overflow:visible;clip:auto;white-space:normal;font-size:12.5px;font-weight:600;line-height:1.2;overflow-wrap:anywhere}
.ag-qa .qa:hover{border-color:rgba(var(--qt),.55);background:rgba(var(--qt),.16)}
.ag-qa .qa:active{scale:.97;background:rgba(var(--qt),.22)}
.ag-qa .qa:focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px}
.ag-qa .qa .qa-s{display:none}
@media (prefers-reduced-motion:reduce){.ag-qa .qa{transition:none}.ag-qa .qa:active{scale:none}}
@container cc (max-width:999px){.w-agenda{grid-template-columns:minmax(0,1fr) auto}.ag-head{grid-column:1/-1}.ag-list{grid-column:1/-1;grid-row:2}.ag-qa{grid-column:1/-1;grid-row:3}}
@container cc (max-width:719px){.w-agenda{gap:8px}.ag-head h3{font-size:11.5px}.ag-list{grid-template-columns:1fr;gap:6px}.ag-item{min-height:44px;padding:5px 10px;gap:9px;border-radius:12px}.ag-ico{width:28px;height:28px;border-radius:9px}.ag-ico ha-icon{--mdc-icon-size:16px}.ag-t{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex:1}.ag-t small{font-size:12px;flex:0 1 auto}.ag-t b{font-size:13.5px;flex:0 1 auto;min-width:0;max-width:62%;text-align:right}.ag-t em{display:none}.ag-t .sk{width:40%!important}.ag-qa{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.ag-qa .qa{min-height:64px;padding:8px 4px}.ag-qa .qa span{font-size:11.5px}}
/* narrow phones: a long label keeps its words whole and the value moves under it; the view switches wrap instead of cutting */
@container cc (max-width:479px){.ag-t{flex-wrap:wrap;row-gap:0;min-width:0}.ag-t b{max-width:100%;margin-left:auto}.ag-t small{overflow-wrap:break-word}}
@container cc (max-width:719px){.en-ctl{flex-wrap:wrap}.en-ctl .seg{flex:1 1 auto;grid-auto-columns:minmax(max-content,1fr)}}
@container cc (max-width:479px){.ag-qa{gap:4px}.ag-qa .qa{min-height:58px;gap:5px;padding:8px 1px;border-radius:12px;align-content:start}.ag-qa .qa ha-icon{--mdc-icon-size:19px}.ag-qa .qa span{font-size:10.5px;overflow-wrap:normal}.ag-qa .qa .qa-l{display:none}.ag-qa .qa .qa-s{display:block}}
@container cc (max-width:359px){.ag-qa .qa span{font-size:9.5px;letter-spacing:-.01em}}
.st-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.st-search{display:flex;align-items:center;gap:8px;flex:0 1 320px;min-width:0;min-height:42px;padding:0 12px;border:1px solid var(--cc-line);border-radius:12px;background:var(--cc-soft)}
.st-search:focus-within{border-color:rgba(var(--cc-ac-rgb),.6)}
.st-search ha-icon{--mdc-icon-size:18px;color:var(--secondary-text-color);flex:none}
.st-search input{flex:1;min-width:0;border:0;background:transparent;color:var(--primary-text-color);font:inherit;font-size:14px;outline:none;padding:10px 0}
.st-empty{display:grid;justify-items:center;gap:6px;padding:28px 12px;text-align:center;color:var(--secondary-text-color)}
.st-empty ha-icon{--mdc-icon-size:28px}.st-empty p{margin:0}
@container cc (max-width:999px){.cat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container cc (max-width:719px){.cat-grid{grid-template-columns:1fr;gap:8px}.cat{min-height:64px!important;padding:12px 14px!important}.qchips{display:grid;grid-template-columns:1fr 1fr}.qchip{justify-content:flex-start}.st-search{flex:1 1 100%}}
/* ===== Overview layout (real-device round): 12-column bento on a wide container, shared row edges, natural heights on
   a phone. Placement follows the container width (container cc), never only the viewport. ===== */
.cc-grid{align-items:stretch}
.cc-grid>.w{height:auto}
/* §31 compact desktop row: Energy Insights, Preconditioning and Charging Control sit in ONE row (5/3/4 of the 12-column
   grid ≈ 42/26/32 %). The earlier stacked form put Preconditioning above Charging Control beside a two-row Energy
   widget, which stretched Energy to their combined height and left most of it empty. Heights stay natural (no fixed
   height anywhere); the row simply stretches the three to the tallest of them, so their edges line up. */
.w-energy{grid-column:span 5}
.w-pre{grid-column:span 3}
.w-charge{grid-column:span 4}
.w-sess,.w-activity{grid-column:span 6}
.w-notify{grid-column:1/-1}
.w-maint{grid-column:1/-1}
.w-energy .en-plot{flex:1 1 auto;display:flex;flex-direction:column;justify-content:flex-end;gap:8px;min-width:0}
.w-energy .en-plot>.chart>svg{flex:none}
.w-energy .en-plot>.empty{flex:1 1 auto;justify-content:center}
.w-energy .cmb-alt{margin:0}
.w-pre .foot,.w-charge .foot,.w-notify .foot,.w-activity .foot,.w-sess .foot{margin-top:auto}
.w-sess{display:flex;flex-direction:column;gap:12px;--tone-rgb:var(--pc-charge,45,212,170)}
.w-sess .w-ico{color:rgb(var(--pc-charge,45,212,170));background:rgba(var(--pc-charge,45,212,170),.15)}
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
.w-sess .ss-lnum small[data-state=free]{color:rgb(var(--pc-charge,45,212,170))}
.w-sess .ss-soc{position:relative;height:10px;border-radius:5px;background:rgba(var(--rgb-primary-text-color,255,255,255),.08);overflow:hidden}
.w-sess .ss-soc i{position:absolute;top:0;bottom:0;left:0}.w-sess .ss-from{background:rgba(var(--pc-charge,45,212,170),.35)}.w-sess .ss-add{background:rgb(var(--pc-charge,45,212,170))}
.w-sess .ss-socl{display:flex;justify-content:space-between;font-size:11.5px;color:var(--secondary-text-color);font-variant-numeric:tabular-nums}
.w-sess .foot{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
/* Charging graphics are the fixed charging mint in every theme; the theme accent stays on the controls. */
.w-charge .gauge .g-face{fill:rgba(var(--pc-charge,45,212,170),.07)}
.w-charge .gauge .g-arc,.w-charge .gauge .g-tick.on{stroke:rgb(var(--pc-charge,45,212,170))}
.w-charge .gauge-btn{margin-block:auto}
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
     "fuel bought, not consumed" note keeps its own line under the total, so nothing is hidden. */
  .w-energy .cmb{grid-template-columns:minmax(0,.95fr) minmax(0,1.15fr);align-items:center;column-gap:10px;row-gap:2px}
  .w-energy .cmb>.cmb-top{grid-column:1;grid-row:1}
  .w-energy .cmb>.cmb-split{grid-column:2;grid-row:1/span 2}
  .w-energy .cmb>.cmb-note{grid-column:1;grid-row:2}
  /* the three widgets' inner blocks lose a few pixels so the shared row lands in the compact band (no content removed) */
  .w-energy,.w-pre,.w-charge{padding:13px}
  .w-energy .w-head,.w-pre .w-head,.w-charge .w-head{padding-bottom:1px}
  .w-energy .en-ctl{padding-bottom:0}
  .w-charge .gauge{--gs:156px!important}
  .w-pre .banner,.w-charge .banner{padding:6px 9px;line-height:1.35}
  .w-charge .gauge-centre .eyebrow{font-size:7.5px;letter-spacing:.03em;white-space:nowrap}
  .w-charge .gauge-centre b{font-size:27px}.w-charge .gauge-centre b i{font-size:15px}
  .w-charge .gauge-centre span:last-child{font-size:9.5px;white-space:nowrap}
}
@container cc (max-width:999px){
  .w-energy{grid-column:1/-1;grid-row:auto}
  .w-pre,.w-charge{grid-column:span 3}
  .w-sess,.w-notify,.w-activity{grid-column:1/-1}
}
@container cc (min-width:860px) and (max-width:999px){.w-sess,.w-activity{grid-column:span 3}}
@container cc (max-width:719px){
  .cc-grid{grid-template-columns:minmax(0,1fr);align-items:start}
  .cc-grid>.w,.cc-grid>.kpis{grid-column:1/-1}
  .w-pre,.w-charge{padding:14px}
  .w-pre .w-title h3,.w-charge .w-title h3{font-size:16px;hyphens:manual}
  .w-pre .nr-facts,.w-pre .nr2-facts{white-space:normal;flex-wrap:wrap}
}
/* Quick alerts: tiles are one row each (icon, name and category, switch) in their own container; two columns only when
   the widget is wide enough for both. Icon colours follow the rule's category. */
.w-notify{container:wn/inline-size}
.w-notify .qa-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
@container wn (max-width:400px){.w-notify .qa-grid{grid-template-columns:minmax(0,1fr)}}
@container wn (min-width:900px){.w-notify .qa-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container wn (min-width:700px){.w-notify .qa-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
.w-notify .qat{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;padding:10px 12px;min-height:56px;height:auto;position:static;--qc:var(--pc-neutral,148,163,184)}
.w-notify .qat[data-g=charge]{--qc:var(--pc-charge,45,212,170)}.w-notify .qat[data-g=security]{--qc:var(--pc-security,121,173,255)}
.w-notify .qat[data-g=tyres]{--qc:var(--ds-warn,250,204,21)}.w-notify .qat[data-g=warning]{--qc:var(--ds-bad,248,113,113)}
.w-notify .qat[data-g=battery]{--qc:var(--pc-heat,251,146,60)}
.w-notify .qat-ico{display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:rgba(var(--qc),.14);color:rgb(var(--qc));position:static}
.w-notify .qat-ico ha-icon{--mdc-icon-size:18px}
.w-notify .qat[data-on=false] .qat-ico{opacity:.6}
.w-notify .qat-t{display:grid;gap:1px;min-width:0}
.w-notify .qat-t strong{font-size:13px;font-weight:650;line-height:1.25;overflow-wrap:anywhere;white-space:normal}
.w-notify .qat-t small{font-size:11px;line-height:1.25;color:var(--secondary-text-color);overflow-wrap:anywhere}
.w-notify .qat .ccsw{position:relative;align-self:center}
.w-notify .line-btn{min-width:0}.w-notify .line-btn span{min-width:0;overflow-wrap:anywhere}
.w-notify .foot{row-gap:4px}.w-notify .foot .lnk{min-width:0;text-align:start}

/* Energy period navigation: previous | label | next in three fixed columns */
.en-step{display:grid;grid-template-columns:36px minmax(0,1fr) 36px;align-items:center;gap:4px}
.en-step b{min-width:0;text-align:center;overflow-wrap:anywhere;line-height:1.2}
@container cc (min-width:720px){.en-step{min-width:230px}}
/* the selected Energy mode and period: the interaction accent, filled, with a ring so it reads on any surface */
.en-tabs button[aria-pressed=true],.en-period button[aria-pressed=true],.w-energy .en-ctl .seg button[aria-pressed=true]{background:var(--cc-ac)!important;color:var(--cc-ink)!important;box-shadow:0 0 0 1px var(--cc-ac)!important;font-weight:700}
.w-energy .en-ctl .seg button[aria-pressed=false]{background:transparent;color:var(--secondary-text-color)}
/* Combined (PHEV) */
.cmb{display:grid;gap:10px}
.cmb .hero b{font-size:34px}
.cmb .hero[data-state=empty] b{font-size:20px}
.cmb-split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.cmb-part{display:grid;gap:3px;align-content:start;padding:10px 12px;border-radius:14px;border:1px solid var(--cc-line);background:var(--cc-soft);min-width:0}
.cmb-part[data-k=elec]{--k:var(--pc-charge,45,212,170)}.cmb-part[data-k=fuel]{--k:var(--ds-info,121,173,255)}
.cmb-l{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--secondary-text-color)}.cmb-l ha-icon{--mdc-icon-size:16px;color:rgb(var(--k))}
.cmb-part b{font-size:20px;font-weight:720;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.cmb-part small{font-size:11.5px;color:var(--secondary-text-color);overflow-wrap:anywhere}
.cmb-note{margin:0}
.chart .c-flag{fill:var(--c-unpriced)}
.en-cmb{display:grid;gap:14px}.en-cmb .en-foot{display:flex;gap:8px;flex-wrap:wrap}
@container cc (max-width:420px){.cmb-split{grid-template-columns:minmax(0,1fr)}}

`;

/* Light theme: the accent and status colours are made for dark surfaces. Text written in them is mixed with the theme's own
   text colour (about 5:1 on white); the dark theme keeps the sheet exactly as written. Fills and borders are unchanged. */
const COLOURED_TEXT = /(?<![-\w])color:(rgb\(var\(--[\w-]+(?:,(?:[\d ,]+|var\(--[\w-]+\)))?\)\)|var\(--(?:cc-ac|c-free|c-paid|c-unpriced)\))/g;
const lightInk = css => css.replace(COLOURED_TEXT, "color:color-mix(in srgb,$1 45%,var(--primary-text-color))")
  .replace(/(?<![-\w])color:var\(--secondary-text-color\)/g, "color:color-mix(in srgb,var(--secondary-text-color) 75%,var(--primary-text-color))"); /* grey text on tinted chips */
/* The shared loader inside a sheet: its own style (a shadow root does not inherit it), drawn compact. */
const sheetLoaderCss = () => (window.__DEEPAL_COMPANION_UI?.loaderCss || "") + ".ldr.dc-loader.dc-loader{gap:8px;min-height:96px;padding:16px;box-sizing:border-box;font-size:12.5px}.dc-loader.dc-loader .dc-loader-ring{width:32px;height:32px}.dc-loader.dc-loader .dc-loader-ring .i,.dc-loader.dc-loader .dc-loader-initials{display:none}";

/* The notification activity inside a Health report: the same rows, drawn flat (no card, no frame, no dark surface) with one separator per entry. */
const HZ_FLAT_ACTIVITY = ".design-history,.design-history .activity-list{background:transparent!important;border:0!important;box-shadow:none!important}.design-history .activity-list{display:block!important}"
  + ".design-history .activity-heading{margin:4px 0 4px!important}.design-history .activity-alert{background:transparent!important;border:0!important;border-top:1px solid var(--divider-color,rgba(127,127,127,.25))!important;border-radius:0!important;box-shadow:none!important;padding:10px 0 8px 12px!important}"
  + ".design-history .activity-alert::before{top:10px!important;bottom:8px!important}.design-history .activity-icon{background:transparent!important;width:28px!important;height:28px!important}.design-history .activity-alert{grid-template-columns:28px minmax(0,1fr) 36px!important}.design-history .activity-confirm{background:transparent!important}";
/* Card & Appearance Studio, inside the sheet's canonical root (panel stylesheet): editor beside a sticky preview when
   the sheet is wide, one focused pane with an Edit / Live preview switch when it is narrow. */
const STUDIO_CSS = ".stage{container-type:inline-size}.studio{display:grid;gap:16px;min-width:0}"
  /* the switch sticks flush under the sheet header on a solid band, so scrolled rows disappear under it and never show around it */
  + ".studio-bar{position:sticky;top:0;z-index:40;min-width:0;padding:12px 0 8px;margin-bottom:-8px;background:var(--card-background-color)}"
  + ".studio-switch{display:flex;gap:4px;padding:4px;border-radius:999px;background:var(--secondary-background-color,rgba(127,127,127,.14))}"
  + ".studio-switch button{flex:1;min-height:40px;border:0;border-radius:999px;background:transparent;color:var(--primary-text-color);font:inherit;font-weight:600;cursor:pointer}"
  + ".studio-switch [aria-selected=true]{background:var(--cc-ac,var(--primary-color));color:var(--cc-ink,var(--text-primary-color,#fff))}"
  + ".studio-switch button:focus-visible{outline:2px solid var(--cc-ac,var(--primary-color));outline-offset:2px}"
  + ".studio[data-view=edit] .studio-preview{display:none}.studio[data-view=preview] .studio-edit{display:none}"
  + ".studio-edit{display:grid;gap:16px;min-width:0;align-content:start}.studio-edit .app-settings-editor{margin:0;min-width:0}"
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
    this.built = false; this.sheetOpen = false; this.sheetHandle = null; this.generation = 0; this.destroyed = false;
  }
  set panel(value) { this.page = value; if (this.isConnected) this.build(); }
  get panel() { return this.page; }
  get hass() { return this.page?._hass; }
  get UI() { return window.__DEEPAL_COMPANION_UI; }
  t(key, ...args) { return this.page ? this.page.t(key, ...args) : key; }
  admin() { return !!this.hass?.user?.is_admin; }
  /* The charge plan is a vehicle operation: the backend (plan_debug_get access) says whether this user may change it, the same
     rule as the vehicle card. An older backend gives no answer; then only an administrator is offered the editor. */
  planCan() { const access = this.data.plan?.access; return access && typeof access.can_control === "boolean" ? access.can_control : this.admin(); }
  dark() { return this.hass?.themes?.darkMode !== false; }
  owner() { return { ...(this.page?.selected || {}) }; }
  connectedCallback() {
    this.build();
    this.watchConnection(); clearInterval(this.connPoll); this.connPoll = setInterval(() => this.watchConnection(), 5000);
    if (!this.resizer && typeof ResizeObserver === "function") {
      this.resizer = new ResizeObserver(() => { const narrow = this.narrow(); if (this.lastNarrow !== undefined && narrow !== this.lastNarrow && this.view === "overview") this.paint(); else this.queueFit(); this.lastNarrow = narrow; });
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
  }
  ink(css) { return this.dark() ? css : lightInk(css); }
  paintStyle() {
    const style = this.shadowRoot.querySelector("style[data-cc-style]"), dark = this.dark();
    if (style && this.styleInk !== dark) { this.styleInk = dark; style.textContent = this.ink(STYLE + CLIMATE_CSS); }
  }
  build() {
    if (this.built || this.destroyed || !this.page) return;
    this.built = true;
    /* The panel's status line sits under the sheets, so while the Control Center is shown every status message (saving,
       saved, failed) is shown as a toast above them instead of the panel's own line (which keeps its state but is not shown,
       so one message never appears twice); destroy() restores it. */
    if (!this.statusOrig && typeof this.page.status === "function") {
      const page = this.page, orig = page.status; this.statusOrig = orig;
      page.status = (message, kind = "info") => { const out = orig.call(page, message, kind); const line = page.shadowRoot?.querySelector(".status"); if (line) line.hidden = true; this.toastShow(message, kind); return out; };
    }
    this.paintAccent();
    this.productColours();
    this.shadowRoot.innerHTML = '<style data-cc-style></style><div class="cc"><header class="cc-head">' + this.headMarkup()
      + '</header><main class="cc-body" tabindex="-1"></main></div><div class="cc-veil" hidden></div>'
      + '<nav class="dock" aria-label="' + escape(this.t("Control Center")) + '">' + this.dockMarkup() + '</nav>';

    this.styleInk = null; this.paintStyle();
    this.unwatchLanguage = this.UI?.onLanguage?.(() => this.relabel());
    this.shadowRoot.addEventListener("click", event => this.onClick(event));
    this.shadowRoot.addEventListener("change", event => this.onChange(event));
    this.shadowRoot.addEventListener("input", event => { if (event.target.dataset?.ed) this.onEditorInput(event.target, false); else if (event.target.matches?.("[data-st-search]")) this.onSettingsSearch(event.target); });
    this.shadowRoot.addEventListener("keydown", event => this.onKey(event));
    this.shadowRoot.addEventListener("focusin", event => { const mark = event.target.closest?.(".c-bar[data-tip]"); if (mark) this.showTip(mark); });
    const keep = this.page.ccState; this.page.ccState = null;
    if (keep?.view === "settings") this.view = "settings";
    this.paint();
    this.load();
    if (keep?.resume) this.open(keep.resume);
    const route = this.page.takeRoute?.(); if (route) this.openRoute(route);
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
    const state = this.mountControlCenter();
    if (this.sheetOpen && !state.dirty && !state.busy && this.sheetSpec(this.sheetKind)) { const kind = this.sheetKind; this.closeSheet(true); this.openSheet(kind); }
  }
  /* A route (an old page address, a notification link or an in-app link) opens its workspace here. Nothing else renders. */
  openRoute(route) {
    if (this.destroyed || !route) return;
    if (route.view === "settings") { this.go("settings"); return; }
    /* the plain address (Back from a workspace, or an unknown link) closes a workspace that holds no unsaved work and shows the Overview */
    if (!route.kind) { if (this.sheetOpen && !this.sheetHandle?.dirty && !this.sheetHandle?.busy) this.closeSheet(false, false, true); if (!this.sheetOpen) this.go("overview"); return; }
    const settingsKind = ["card", "tariffs", "charger-setup", "alerts", "quiet", "comfort", "protection", "data", "schedules"].includes(route.kind);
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
  paint() {
    if (this.destroyed) return;
    this.paintAccent(); /* the Companion accent follows the selected theme colour, never a fixed green */
    this.productColours();
    this.paintStyle();
    this.paintHead();
    for (const button of this.shadowRoot.querySelectorAll("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === this.view));
    const body = this.shadowRoot.querySelector(".cc-body");
    if (!body) return;
    const focused = this.shadowRoot.activeElement?.dataset?.focusKey || null;
    /* A repaint (new data, a state change) never moves the page: keep the scroll position across the swap. */
    const box = this.scroller(), keep = box.scrollTop;
    body.innerHTML = this.view === "settings" ? this.settingsMarkup() : this.overviewMarkup();
    if (keep && box.scrollTop !== keep) box.scrollTop = keep;
    if (this.view === "overview") this.queueFit();
    if (focused) { const again = this.shadowRoot.querySelector('[data-focus-key="' + focused + '"]'); again?.focus?.({ preventScroll: true }); if (again?.setSelectionRange && again.value) try { again.setSelectionRange(again.value.length, again.value.length); } catch (_) { /* not a text field */ } }
  }

  /* §31: the three operational widgets share one row, so the Energy card no longer spans the other two and has no
     leftover height for the chart to fill. The chart keeps its natural aspect (≈175 px at a third of the width) and the
     row height comes from real content. This also removes the old stretch feedback, where a taller row handed the chart
     more height, which made the row taller again. */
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
  intl(kind, ms) {
    const locale = this.hass?.locale?.language || this.hass?.language || undefined;
    const zone = this.UI?.displayZone ? this.UI.displayZone(this.hass) : (this.hass?.config?.time_zone || undefined); /* never the raw "server"/"local" choice */
    const options = kind === "date" ? { day: "2-digit", month: "2-digit", year: "numeric" } : { hour: "2-digit", minute: "2-digit" };
    try { return new Intl.DateTimeFormat(locale, { ...options, ...(zone ? { timeZone: zone } : {}) }).format(new Date(ms)); }
    catch (_) { return ""; }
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
  /* Date and time without a dangling separator when one of them is unavailable. */
  when(ms, extra) {
    return [this.dateTime(ms), this.timeText(ms), extra].filter(Boolean).join(" · ");
  }
  dateOnly(iso) { const out = this.UI?.dateOnly?.(iso, this.hass) || this.fmt()?.dateOnly?.(iso); return out || (iso ? String(iso) : "–"); }
  /* The analysed period: this month or the last 30 days on the Overview; in the Energy sheet also a calendar week or a
     month, stepped back and forward with periodOffset (0 = the current one, never the future). */
  periodRange() {
    const now = Date.now(), offset = Math.min(0, Math.round(Number(this.periodOffset) || 0));
    const span = (start, end, label) => { const stop = Math.min(end, now); return { start, end: stop, start_time: new Date(start).toISOString(), end_time: new Date(stop).toISOString(), label, offset }; };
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
        const start = F.dayStart(now, -Math.max(0, weekday) + offset * 7), end = F.dayStart(start, 7) - 1;
        return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This week"));
      }
      return span(F.dayStart(now, -29), now, this.t("Last 30 days"));
    }
    if (this.period === "month") {
      const d = new Date(now); const start = new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime(), end = new Date(d.getFullYear(), d.getMonth() + offset + 1, 1).getTime() - 1;
      return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This month"));
    }
    if (this.period === "week") {
      const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
      const start = d.getTime(), e = new Date(d); e.setDate(e.getDate() + 7); const end = e.getTime() - 1;
      return span(start, end, offset ? this.dateTime(start) + " – " + this.dateTime(end) : this.t("This week"));
    }
    return span(now - 29 * DAY, now, this.t("Last 30 days"));
  }

  req(op, data) { return this.page.request(op, data || {}, this.owner()); }
  async load(options = {}) {
    if (!this.page?.selected?.vehicle_id || this.destroyed) return;
    const mine = this.generation = (this.generation || 0) + 1;
    const range = this.periodRange();
    this.loading = true;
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
      expenses: () => this.req("expenses_get", { start_time: range.start_time, end_time: range.end_time }),
    };
    await Promise.all(Object.entries(jobs).map(async ([key, run]) => {
      try {
        const value = await run();
        if (mine !== this.generation || this.destroyed) return;
        this.data[key] = value; delete this.errors[key];
      } catch (error) {
        if (mine !== this.generation || this.destroyed) return;
        this.errors[key] = error?.message || String(error);
      }
    }));
    if (mine !== this.generation || this.destroyed) return;
    this.loading = false;
    this.paint();
    /* an open Energy workspace reads the same snapshot: it must never keep the previous period's figures */
    if (this.energy) this.paintEnergy();
  }
  refresh() { return this.load({ silent: true }); }
  toastShow(message, kind) {
    if (this.destroyed || !this.shadowRoot) return;
    let toast = this.shadowRoot.querySelector(".cc-toast");
    if (!toast) { toast = document.createElement("div"); toast.className = "cc-toast"; toast.setAttribute("role", "status"); toast.setAttribute("aria-live", "polite"); this.shadowRoot.append(toast); }
    clearTimeout(this.toastTimer);
    if (!message) { toast.hidden = true; return; }
    const shown = kind === "error" ? (this.UI?.tError?.(message) || message) : message;
    toast.dataset.kind = kind; toast.hidden = false;
    toast.innerHTML = this.icon(kind === "error" ? "mdi:alert-circle-outline" : kind === "success" ? "mdi:check-circle-outline" : kind === "warning" ? "mdi:alert-outline" : "mdi:progress-clock") + '<span></span>';
    toast.querySelector("span").textContent = shown;
    if (kind !== "error") this.toastTimer = setTimeout(() => { toast.hidden = true; }, kind === "info" ? 4000 : 2600);
  }
  /* Home Assistant's socket: while it is down, Apply, Save and every switch are off and the sheet says why; an open
     draft stays as it is. When it is back the data is read again (fresh state, never a replayed command). */
  watchConnection() {
    const c = this.hass?.connection; if (!c || c === this.conn) return;
    this.unwatchConnection?.();
    const down = () => { if (this.destroyed || this.offline) return; this.offline = true; this.connectionState(); };
    const up = () => { if (this.destroyed || !this.offline) return; this.offline = false; this.connectionState(); this.toastShow(this.t("Connection restored. The data is read again."), "success"); this.load({ silent: true }); };
    c.addEventListener?.("disconnected", down); c.addEventListener?.("ready", up);
    this.conn = c; this.unwatchConnection = () => { c.removeEventListener?.("disconnected", down); c.removeEventListener?.("ready", up); this.conn = null; };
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
    this.unwatchLanguage?.(); this.unwatchLanguage = null;
    this.unwatchConnection?.(); clearInterval(this.connPoll);
    if (this.statusOrig && this.page) { this.page.status = this.statusOrig; this.statusOrig = null; }
    clearTimeout(this.toastTimer);
    this.resizer?.disconnect(); this.resizer = null;
    this.destroyed = true; this.generation = (this.generation || 0) + 1;
    /* Shared navigation state: the next Control Center (after a profile switch re-renders the panel, or when the user
       comes back from a Classic page) opens on the same view, and reopens the editor that asked to resume. */
    if (this.page && !this.destroyedOnce) { this.destroyedOnce = true; this.page.ccState = { view: this.view, resume: this.resume && Date.now() - this.resume.at < 15000 ? this.resume.kind : null }; }
    if (this.sheetOpen) this.closeSheet(true);
    this.sheetHandle = null;
  }
  mountControlCenter() {
    const cc = this;
    return {
      /* the panel reads these before it reloads after a lost connection: an open draft or a running save is never dropped */
      get busy() { return !!(cc.editor?.busy || cc.sheetHandle?.busy); },
      get dirty() { const ed = cc.editor; return !!(ed && ((ed.draft && ed.start !== undefined && JSON.stringify(ed.draft) !== JSON.stringify(ed.start)) || ed.kind === "schedule-edit" || (ed.kind === "charge" && ed.target !== ed.start) || ed.kind === "protection")) || !!cc.sheetHandle?.dirty; },
      flush: async () => {},
      refresh: () => this.refresh(),
      destroy: () => this.destroy(),
    };
  }

  /* ---------- overview ---------- */
  /* Asymmetric bento: a compact fact strip, the analytical widget beside the operational one, three distinct widget
     families, then one horizontal service band. Grid placement lives in CSS (container queries), never inline. */
  widgets() {
    return '<div class="cc-grid">' + this.kpiMarkup() + this.agendaMarkup() + this.energyMarkup() + this.preMarkup() + this.chargeMarkup() + this.sessionsMarkup() + this.activityMarkup() + this.notifyMarkup() + this.maintMarkup() + '</div>';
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
      const text = !on || !start ? this.t("Off") : view && view.until_full === true ? this.t("Charging from {0} until full", start) : view && !view.end ? this.t("From {0}", start) : this.t("Daily {0}", start + ((view ? view.end : times.end) ? "–" + (view ? view.end : times.end) : ""));
      items.push(item("plan", "mdi:clock-outline", this.t("Charge plan"), text, plan.pending ? this.t("Waiting for the car") : plan.mismatch ? this.t("Differs") : "", "open:plan", plan.mismatch ? "warn" : on ? "charge" : ""));
    }
    /* service */
    const mt = this.data.maintenance, summary = mt?.summary || {};
    if (this.errors.maintenance) items.push(item("service", "mdi:wrench-outline", this.t("Service"), this.t("Unavailable"), "", "open:maintenance", "warn"));
    else if (!mt) items.push(item("service", "mdi:wrench-outline", this.t("Service"), "", "", "open:maintenance", "", "loading"));
    else if (mt.enabled !== false) {
      const due = summary.due_date ? this.dateOnly(summary.due_date) : Number.isFinite(Number(summary.due_km)) && summary.due_km !== null ? this.t("Due at {0} km", this.n(summary.due_km, 0)) : "";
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
    const tile = (key, icon, label, value, note, action, chip, toneAttr) => '<button type="button" class="kpi" data-k="' + key + '" data-act="' + action + '" data-state="' + (value === null ? "empty" : "ready") + '"' + (toneAttr ? ' data-tone="' + toneAttr + '"' : '') + '>'
      + '<span class="kpi-ico">' + this.icon(icon) + '</span><span class="kpi-main"><span class="kpi-top">' + escape(label) + '</span><b>' + (value === null ? this.skeleton("70%") : escape(value)) + '</b>' + (note ? '<small>' + escape(note) + '</small>' : '') + '</span>' + (chip || '') + '</button>';
    void fuelValue; void fuelNote;
    return '<div class="kpis">'
      + tile("expenses", "mdi:cash-multiple", this.t("Total expenses") + " · " + range.label, total, totalNote, hasFuel && this.energyView() === "fuel" ? "open:fuel" : "open:energy", "", totalTone || "finance")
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
      ? (fuel?.summary?.count ? '<span><i style="background:rgb(var(--ds-info,121,173,255))"></i>' + escape(this.t("Litres refuelled")) + '</span>' : "")
      : '<span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span>';
    const provenance = mode === "charging" && period?.battery_estimated ? this.t(period.battery_estimated === 1 ? "{0} charge uses estimated battery energy" : "{0} charges use estimated battery energy", period.battery_estimated)
      : mode === "charging" && period?.sessions ? (period.energy_sources ? this.energySourceNote(period) || this.t("Measured by the charger") : "") : "";
    return '<section class="w w-energy">'
      + this.head(mode === "fuel" ? "mdi:gas-station-outline" : mode === "combined" ? "mdi:car-electric-outline" : "mdi:lightning-bolt-outline", this.t("Energy Insights"), this.rangeLabel(range), this.link("open:" + (mode === "fuel" ? "fuel" : "energy"), this.t("Explore")))
      + '<div class="en-ctl">' + (fuelAvailable ? seg(this.t("Energy"), [["combined", "Combined"], ["charging", "Charging"], ["fuel", "Fuel"]], mode, "energy") : '<span></span>')
      + seg(this.t("Period"), [["month", "This month"], ["d30", "30 days"]], this.period, "period") + '</div>'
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
    const mixed = !!e.total.mixed;
    const elecText = elecUnknown && !elecCost ? "—" : this.approx(period.cost_estimated, this.money(elecCost, currency));
    const fuelText = !fuelCount ? this.t("no records") : fuelUnknown && !fuelCost ? "—" : this.money(fuelCost, fuelCur);
    const parts = [this.t("Electricity") + " " + elecText]; if (hasFuel) parts.push(this.t("Fuel") + " " + fuelText);
    const unknown = Number(e.total.unknown || 0), sum = Number(e.total.amount || 0);
    let total, note, tone = unknown ? "warn" : "";
    if (mixed) { total = "—"; note = this.t("Different currencies are not added") + " · " + parts.join(" · "); tone = "warn"; }
    else {
      total = unknown ? (sum ? this.t("At least {0}", this.approx(period.cost_estimated, this.money(sum, currency))) : "—") : sum ? this.approx(period.cost_estimated, this.money(sum, currency)) : this.t("No expenses");
      note = unknown ? this.t("{0} not priced", this.n(unknown, 0)) + " · " + parts.join(" · ") : !sum ? (period.sessions ? this.t("Free charging") : hasFuel ? this.t("No charges or refuelling") : this.t("No charges")) : parts.join(" · ");
    }
    return { total, note, tone, partial: unknown > 0, mixed, hasFuel, elecCost, elecUnknown, elecText, fuelCost, fuelUnknown, fuelText, fuelCount, currency, fuelCur, period, summary, averagePaid: period.average_paid_price, averageFuel: hasFuel ? summary.average_price : null };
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
      + part("elec", "mdi:lightning-bolt-outline", this.t("Electricity"), this.costValue(p), [sessions ? this.n(p.energy, 1) + " kWh · " + sessionText : this.t("No charges in this period"), p.unpriced ? this.t("{0} not priced", p.unpriced) : paidPrice ? this.t("Average paid price") + " " + paidPrice : p.free_sessions && p.free_sessions === p.sessions ? this.t("Free charging") : ""])
      + part("fuel", "mdi:gas-station-outline", this.t("Fuel"), !ex.fuelCount ? this.t("No records") : ex.fuelUnknown && !ex.fuelCost ? "—" : (ex.fuelUnknown ? "≥ " : "") + this.money(ex.fuelCost, ex.fuelCur), [ex.fuelCount ? this.t("{0} L purchased", this.n(litres, 1)) + " · " + fuelText : this.t("No refuelling in this period"), ex.fuelUnknown ? this.t("{0} not priced", ex.fuelUnknown) : fuelPrice ? this.t("Average price") + " " + fuelPrice : ""])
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
    return (charged ? this.chargeChart(this.data.charging, range) : "") + (refuelled ? this.fuelChart(this.data.fuel, range) : "");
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
    const days = this.dailyExpenses(range), count = d => fuel ? d.nFuel : d.nElec, amount = d => fuel ? d.fuel : d.elec, unknown = d => fuel ? d.unknownFuel : d.unknownElec;
    if (!days.some(d => count(d))) return '<div class="empty">' + this.icon(fuel ? "mdi:gas-station-outline" : "mdi:ev-station") + '<span>' + escape(this.t(fuel ? "No refuelling in this period" : "No charges in this period")) + '</span></div>';
    if (!days.some(d => amount(d) > 0 || unknown(d))) return '<p class="note cmb-alt">' + escape(this.t("No recorded expenses")) + '</p>';
    const colour = fuel ? "var(--c-paid)" : "rgb(var(--pc-charge,45,212,170))", label = this.t(fuel ? "Fuel" : "Electricity");
    return this.barChart(days.map(d => ({ s: d.s, value: amount(d), flag: unknown(d) > 0, peak: amount(d) > 0 ? this.approx(!fuel && d.estimated, this.money(amount(d), cur)) : "", parts: [[amount(d), colour]],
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
    const days = this.dailyExpenses(range);
    if (!days.some(d => d.n)) return '<div class="empty">' + this.icon("mdi:chart-bar") + '<span>' + escape(this.t("No charges or refuelling")) + '</span></div>';
    const cur = ex?.currency || this.currency();
    /* BF-23: Combined is always money. Nothing cost anything (free charging, no refuelling): the axis stays in currency
       with an explicit note; delivered energy is never substituted (it has its own tab) and kWh never share an axis with money. */
    const none = !days.some(d => d.elec + d.fuel > 0 || d.unknown) ? '<p class="note cmb-alt">' + escape(this.t("No recorded expenses")) + '</p>' : "";
    return none + this.barChart(days.map(d => ({ s: d.s, value: d.elec + d.fuel, flag: d.unknown > 0, peak: d.elec + d.fuel > 0 ? this.approx(d.estimated, this.money(d.elec + d.fuel, cur)) : "",
      parts: [[d.elec, "rgb(var(--pc-charge,45,212,170))"], [d.fuel, "var(--c-paid)"]],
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
  fuelHero(fuel) {
    if (!this.data.fuel) return '<div class="hero2"><div class="hero"><b>' + this.skeleton("120px") + '</b></div></div>';
    const summary = fuel?.summary;
    if (!summary || !summary.count) return '<div class="hero2"><div class="hero" data-state="empty"><b>' + escape(this.t("No records")) + '</b><small>' + escape(this.t("No refuelling in this period")) + '</small></div></div>';
    const currency = this.currency();
    return '<div class="hero2"><div class="hero"><b>' + this.n(summary.litres, 1) + '</b><em>L</em><small>' + escape(this.t("Litres refuelled") + " · " + this.t("Refuellings") + " " + this.n(summary.count, 0)) + '</small></div>'
      + '<div class="hero hero-cost" data-tone="' + (summary.unpriced_count ? "warn" : "") + '"><b>' + escape(this.isAmount(summary.cost) ? this.money(summary.cost, currency) : "—") + '</b><small>' + escape(summary.unpriced_count ? this.t("{0} not priced", summary.unpriced_count) : this.isAmount(summary.average_price) ? this.t("Average price") + " " + this.money(summary.average_price, currency) : "") + '</small></div></div>';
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
  /* Every day of the selected period, so the chart's x axis is the period itself (empty days stay empty, never invented). */
  periodDays(range) {
    const days = []; let key = this.dayKey(range.start); const last = this.dayKey(range.end); let guard = 0;
    while (key <= last && guard++ < 40) { days.push(key); key = this.dayKey(key + DAY + 3 * 3600000); }
    return days;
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
    const bins = new Map(this.periodDays(range).map(key => [key, { s: key, paid: 0, free: 0, unpriced: 0, cost: null, n: 0 }]));
    for (const row of rows) {
      const key = this.dayKey(row.s); const bin = bins.get(key) || { s: key, paid: 0, free: 0, unpriced: 0, cost: null, n: 0 };
      bin.paid += row.paid; bin.free += row.free; bin.unpriced += row.unpriced; bin.n++;
      if (row.cost !== null && row.cost !== undefined) bin.cost = (bin.cost || 0) + Number(row.cost);
      bin.estimated = bin.estimated || row.estimated;
      bins.set(key, bin);
    }
    const currency = this.currency();
    return this.barChart([...bins.values()].sort((a, b) => a.s - b.s).map(bin => {
      const total = bin.paid + bin.free + bin.unpriced;
      const price = !bin.n ? "" : bin.unpriced > 0 ? this.t("Not priced") : bin.paid > 0 && bin.cost !== null ? this.approx(bin.estimated, this.money(bin.cost, currency)) : bin.free > 0 ? this.t("Free charging") : "";
      return { s: bin.s, value: total, parts: [[bin.free, "var(--c-free)"], [bin.paid, "var(--c-paid)"], [bin.unpriced, "var(--c-unpriced)"]],
        tip: this.dateTime(bin.s) + (bin.n ? " · " + this.n(total, 1) + " kWh" + (price ? " · " + price : "") : " · " + this.t("No charges")) };
    }), "kWh");
  }
  fuelChart(fuel, range) {
    if (!this.data.fuel) return '<div class="chart sk" style="height:170px"></div>';
    const bins = new Map(this.periodDays(range).map(key => [key, { s: key, litres: 0, cost: null, n: 0 }]));
    let any = false;
    for (const row of fuel?.rows || []) {
      if (!row || row.deleted || row.status === "dismissed") continue;
      const time = Number(row.t ?? row.time); if (!Number.isFinite(time) || time < range.start || time > range.end) continue;
      const key = this.dayKey(time); const bin = bins.get(key) || { s: key, litres: 0, cost: null, n: 0 };
      bin.litres += Number(row.litres) || 0; bin.n++; any = true;
      if (row.total !== null && row.total !== undefined) bin.cost = (bin.cost || 0) + Number(row.total);
      bins.set(key, bin);
    }
    if (!any) return '<div class="empty">' + this.icon("mdi:gas-station-outline") + '<span>' + escape(this.t("No refuelling in this period")) + '</span></div>';
    const currency = this.currency();
    return this.barChart([...bins.values()].sort((a, b) => a.s - b.s).map(bin => ({ s: bin.s, value: bin.litres, parts: [[bin.litres, "var(--c-paid)"]],
      tip: this.dateTime(bin.s) + " · " + (bin.n ? this.n(bin.litres, 1) + " L" + (bin.cost !== null ? " · " + this.money(bin.cost, currency) : "") : this.t("No refuelling")) })), "L");
  }
  /* Rounded, date-labelled bars with a unit on the value axis. Every day with data is a focusable mark whose details show
     on tap, hover or keyboard focus (no hover-only information). */
  barChart(rows, unit, opts = {}) {
    const narrow = this.narrow(), W = narrow ? 340 : 640, H = !narrow && this.chartFitH ? this.chartFitH : narrow ? 170 : this.chartCompact ? 100 : 196, left = narrow ? 24 : 30, right = 4, top = 18, bottom = 22;
    const plotW = W - left - right, plotH = H - top - bottom;
    const raw = Math.max(...rows.map(row => row.value), 0);
    const nice = value => { if (value <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(value))); const m = value / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };
    const stepTick = nice(raw / 3), max = Math.max(stepTick * Math.ceil(raw / stepTick || 1), stepTick);
    const n = rows.length, step = plotW / Math.max(n, 1), barW = Math.max(4, Math.min(30, step * 0.62));
    const y = value => top + plotH - (value / max) * plotH;
    const labelEvery = Math.max(1, Math.ceil(n / (narrow ? 5 : 7)));
    const valued = rows.filter(row => row.value > 0).length;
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
        if (valued <= 8) svg += '<text class="c-lab c-peak" x="' + cx.toFixed(1) + '" y="' + (base - 5).toFixed(1) + '" text-anchor="middle">' + escape(row.peak !== undefined ? row.peak : this.n(row.value, 1)) + '</text>';
      }
      if (row.flag) svg += '<circle class="c-flag" cx="' + cx.toFixed(1) + '" cy="' + (top + plotH - 4).toFixed(1) + '" r="3.2"><title>' + escape(row.tip) + '</title></circle>';
      if (index % labelEvery === 0) svg += '<text class="c-lab" x="' + cx.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + escape(this.shortDay(row.s)) + '</text>';
    });
    svg += '</svg>';
    return '<div class="chart">' + svg + '<p class="c-tip" aria-live="polite"></p></div>';
  }

  /* ---------- Preconditioning ---------- */
  preMarkup() {
    const data = this.data.precondition;
    const head = this.head("mdi:fan", this.t("Preconditioning"), "");
    if (this.errors.precondition) return '<section class="w w-pre" data-tone="info">' + head + this.errorMarkup("precondition") + '</section>';
    if (!data) return '<section class="w w-pre" data-tone="info">' + head + '<div class="sk" style="height:34px"></div><div class="sk" style="height:96px"></div></section>';
    const config = data.config || {}, upcoming = data.upcoming || [];
    const schedules = config.schedules || [];
    const enabled = schedules.filter(item => item.enabled);
    const next = upcoming.filter(item => item.next_start && schedules.some(s => s.id === item.id && s.enabled)).sort((a, b) => a.next_start - b.next_start)[0];
    const schedule = next ? schedules.find(item => item.id === next.id) : null;
    const protect = config.battery || {};
    /* The backend's own verdict (battery_blocks): only a current reading at or below the level blocks; an old or missing
       reading does not block yet, because Start (manual or scheduled) first asks the car for a new reading and checks again. */
    const verdict = data.battery?.blocked || null, blocked = verdict === "battery_low";
    const lowButOld = !blocked && (verdict === "battery_stale" || verdict === "battery_unavailable") && protect.enabled && Number(data.battery?.soc) <= Number(protect.min_soc);
    /* Stopped/Ready (the canonical resolver), the scheduler switch and the next run are three separate facts. */
    const state = this.preState(data);
    const status = this.t(state.label) + (state.label === "Stopped" ? " · " + this.t(blocked ? "START blocked" : "Ready") : "");
    const tone = state.label === "Stopped" ? (blocked ? "warn" : "off") : state.tone === "ok" ? "ok" : state.tone === "bad" ? "bad" : "warn";
    const master = config.scheduling_enabled === true;
    const runMs = next ? next.next_start * 1000 : null;
    /* Next run first: day and time, the cabin temperature and duration; then each schedule with its own switch, so a
       disabled schedule is enabled right here. With the master switch off a schedule can still be enabled, and the
       widget says plainly that nothing runs until the scheduler is on. */
    const run = next && schedule
      ? '<div class="nr2" data-next-run="' + (runMs || "") + '"><div class="nr2-top"><span>' + escape(this.t("Next schedule")) + '</span><span class="chip" data-tone="' + (master ? tone : "warn") + '">' + escape(master ? status : this.t("Paused")) + '</span></div>'
        + '<div class="nr2-main"><b>' + escape(schedule.name || this.recurrence(schedule) || "–") + '</b>' + (this.admin() ? '<button type="button" class="nr2-cal" data-act="open:schedules" aria-label="' + escape(this.t("Schedules")) + '">' + this.icon("mdi:calendar-edit") + '</button>' : "") + '</div>'
        + '<div class="nr2-facts"><span>' + this.icon("mdi:thermometer") + escape(this.n(schedule.temperature, 1) + " °C") + '</span><span>' + this.icon("mdi:timer-outline") + escape(this.t("{0} min", this.n(schedule.duration, 0))) + '</span><span class="nr2-name">' + escape(this.t(schedule.mode === "ready_by" ? "Ready by" : "Start") + " " + (schedule.time || "")) + '</span></div></div>'
      : '<div class="nr2 nr2-empty"><div class="nr2-top"><span>' + escape(this.t("Next run")) + '</span><span class="chip" data-tone="' + tone + '">' + escape(status) + '</span></div><strong>' + escape(this.t(!schedules.length ? "No schedules yet." : enabled.length ? (master ? "No upcoming run" : "The schedule master switch is off; no schedule will run.") : "No schedule is enabled.")) + '</strong>'
        + (this.admin() && !schedules.length ? '<button type="button" class="pill" data-act="open:schedule-new">' + this.icon("mdi:plus") + '<span>' + escape(this.t("Create schedule")) + '</span></button>' : '') + '</div>';
    const busy = this.saving.precondition || !this.admin();
    const rows = schedules.slice(0, 3).map(item => '<div class="sq" data-on="' + item.enabled + '"><span class="sq-t"><b>' + escape(item.time || "–") + '</b><small>' + escape([item.name, this.t(item.mode === "ready_by" ? "Ready by" : "Start"), this.recurrence(item)].filter(Boolean).join(" · ")) + '</small></span>' + this.switchMarkup("sched:" + item.id, item.name || this.t("Schedule"), item.enabled, busy) + '</div>').join("");
    return '<section class="w w-pre" data-tone="info">' + this.head("mdi:fan", this.t("Preconditioning"), "", this.switchMarkup("sched-master", this.t("Scheduled preconditioning"), master, busy))
      + (!master && enabled.length ? '<div class="banner" data-tone="info">' + this.icon("mdi:pause-circle-outline") + '<span>' + escape(this.t("The schedule master switch is off; no schedule will run.")) + '</span></div>' : "")
      + (blocked ? '<div class="banner">' + this.icon("mdi:battery-alert-variant-outline") + '<span>' + escape(this.t("Battery protection blocks a start right now.")) + '</span></div>'
        : lowButOld ? '<div class="banner" data-tone="info">' + this.icon("mdi:battery-clock-outline") + '<span>' + escape(this.t("The last battery reading ({0}%) is old. A start first asks the car for a new reading and is blocked if the battery is still at or below {1}%.", this.n(data.battery.soc, 0), this.n(protect.min_soc, 0))) + '</span></div>' : "")
      + run
      + (rows ? '<div class="sq-list">' + rows + '</div>' : "")
      + '<button type="button" class="line line-btn" data-act="open:protection"><span>' + escape(this.t("Protection") + " · " + (protect.enabled ? this.n(protect.min_soc, 0) + "%" : this.t("Off"))) + '</span>' + this.icon(protect.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline", "sh-ico") + '</button>'
      + '<div class="foot"><span class="note">' + escape(this.t(schedules.length === 1 ? "{0} of {1} schedule on" : "{0} of {1} schedules on", enabled.length, schedules.length)) + '</span>' + this.link("open:schedules", this.t("Schedules")) + '</div>'
      + '</section>';
  }

  /* "Today", "Tomorrow" or the date of a run, in Home Assistant's display settings. */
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
  /* The configured target as a segmented 270° gauge: lit segments up to the target (proportional, 0–100 %), a fine
     progress arc under them, a static interior tint. It shows a setting, never the current battery or a live charge. */
  gaugeMarkup(target, size = 160) {
    const on = Number.isFinite(target) && target > 0;
    const value = on ? Math.max(0, Math.min(100, target)) : 0;
    const N = 44, sweep = 270, start = 135, r1 = 41, r2 = 48;
    let ticks = "";
    for (let i = 0; i < N; i++) {
      const frac = i / (N - 1), a = (start + frac * sweep) * Math.PI / 180;
      const lit = on && frac <= value / 100 + 1e-9;
      ticks += '<line class="g-tick' + (lit ? ' on' : '') + '" style="--o:' + (lit ? (0.45 + 0.55 * frac).toFixed(2) : '1') + '" x1="' + (60 + Math.cos(a) * r1).toFixed(2) + '" y1="' + (60 + Math.sin(a) * r1).toFixed(2) + '" x2="' + (60 + Math.cos(a) * r2).toFixed(2) + '" y2="' + (60 + Math.sin(a) * r2).toFixed(2) + '"></line>';
    }
    const arc = (r) => { const a0 = start * Math.PI / 180, a1 = (start + sweep) * Math.PI / 180; return 'M' + (60 + Math.cos(a0) * r).toFixed(2) + ',' + (60 + Math.sin(a0) * r).toFixed(2) + ' A' + r + ',' + r + ' 0 1 1 ' + (60 + Math.cos(a1) * r).toFixed(2) + ',' + (60 + Math.sin(a1) * r).toFixed(2); };
    return '<div class="gauge" style="--gs:' + size + 'px" data-on="' + on + '"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="g-face" cx="60" cy="60" r="36"></circle>'
      + '<path class="g-track" d="' + arc(36.5) + '" pathLength="100"></path><path class="g-arc" d="' + arc(36.5) + '" pathLength="100" stroke-dasharray="' + (on ? value : 0) + ' 100"></path>' + ticks + '</svg>'
      + '<div class="gauge-centre"><span class="eyebrow">' + escape(this.t("Charge target")) + '</span><b>' + (on ? this.n(value, 0) + '<i>%</i>' : escape(this.t("Off"))) + '</b><span>' + escape(on ? this.t("Configured limit") : this.t("No charging target set")) + '</span></div></div>';
  }
  chargeTarget() { const value = Number(this.page?.config?.charge_target ?? this.data.charger?.target); return Number.isFinite(value) ? value : null; }
  chargeMarkup() {
    const snapshot = this.data.charger;
    const plan = this.data.plan;
    const target = this.chargeTarget();
    const config = snapshot?.config || {};
    const phase = snapshot?.phase || "off";
    const modeText = { off: this.t("Off"), dry: this.t("Dry run"), live: this.t("Live") }[config.mode || "off"] || this.t("Off");
    /* Availability and mode are separate facts. A temporarily unavailable charger is a warning, a failed stop an error. */
    const phaseTone = phase === "failed" ? "bad" : phase === "unavailable" || phase === "no_target" || phase === "paused" ? "warn" : phase === "stopped" || phase === "would_stop" ? "ok" : "off";
    const phaseText = { off: this.t("No charger configured"), waiting: this.t("Waiting for the target"), stopped: this.t("Stopped at the target"), paused: this.t("Paused until you plug in again"), would_stop: this.t("Dry run: would have stopped"), failed: this.t("Could not stop the charger"), unavailable: this.t("Charger unavailable"), no_target: this.t("No charging target set"), target_full: this.t("Target is 100%, nothing to stop") }[phase] || this.t("No charger configured");
    const plans = plan?.plans || [];
    const active = plans.filter(item => (plan?.active || []).includes(item.id));
    const planText = !plan ? "–" : plan.available === false ? this.t("Not reported") : active.length ? active.map(item => (item.start || "?") + "–" + (item.end || (plan.plan?.full_supported ? this.t("Until full") : "?"))).join(", ") : plan.plan?.enabled === true && plan.plan.start ? (plan.plan.until_full === true ? this.t("Charging from {0} until full", plan.plan.start) : plan.plan.end ? plan.plan.start + "–" + plan.plan.end : this.t("From {0}", plan.plan.start)) : this.t("Off");
    return '<section class="w w-charge">' + this.head("mdi:power-plug-outline", this.t("Charging Control"), "")
      + this.errorMarkup("charger")
      + '<button type="button" class="gauge-btn" data-act="open:charge"' + (this.admin() ? "" : " disabled") + ' aria-label="' + escape(this.t("Edit target") + ": " + (target ? this.n(target, 0) + "%" : this.t("Off"))) + '">' + this.gaugeMarkup(target, 204) + '</button>'
      + '<div class="charge-facts">' + (phase === "unavailable" || phase === "failed" ? '<button type="button" class="chip chip-btn" data-tone="' + phaseTone + '" data-act="open:attention" title="' + escape(this.chargerName()) + '">' + this.icon(phase === "failed" ? "mdi:alert-circle-outline" : "mdi:alert-outline") + escape(phaseText) + this.icon("mdi:chevron-right") + '</button>' : '<span class="chip" data-tone="' + phaseTone + '" title="' + escape(this.chargerName()) + '">' + escape(phaseText) + '</span>') + '<span class="note">' + escape(this.t("{0} mode", modeText)) + '</span></div>'
      + (target >= 100 ? '<div class="banner" data-tone="info">' + this.icon("mdi:information-outline") + '<span>' + escape(this.t("A limit at 100% does nothing. Choose a lower target.")) + '</span></div>' : "")
      + '<button type="button" class="line line-btn" data-act="open:plan"><span>' + escape(this.t("Charge plan") + " · " + planText) + '</span>' + this.icon(plan?.mismatch ? "mdi:calendar-alert" : "mdi:calendar-clock-outline", plan?.mismatch ? "sh-ico warn" : "sh-ico") + '</button>'
      + '<div class="foot">' + (this.admin() ? this.link("open:charge", this.t("Edit target")) : '<span></span>') + this.link("open:plan", this.t("Plan"), "mdi:chevron-right") + '</div>'
      + '</section>';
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
    try { this.data.health = await this.req("health_dismiss", { id, key }); this.page.healthShared = null; /* the shared five-second answer is older */ }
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
    const health = this.data.health;
    /* No answer yet: the placeholder, with Run checks so a failed or missing first load is never a dead end. */
    if (!health) return '<div class="hz"><div class="sk" style="height:220px"></div><div class="hz-acts hz-empty-acts"><button type="button" class="hz-btn" data-act="health:run"' + (this.healthRunning ? ' disabled aria-busy="true"' : '') + '>' + this.icon(this.healthRunning ? "mdi:progress-clock" : "mdi:play-outline") + '<span>' + escape(this.t(this.healthRunning ? "Checking…" : "Run checks")) + '</span></button></div></div>';
    const checks = health.checks || [], total = checks.length, ok = checks.filter(check => check.status === "ok").length;
    const bad = Number(health.counts?.error || 0), warn = Number(health.counts?.warning || 0);
    /* Zero checks is "Not checked" (the same word as the header chip), never a manufactured "Healthy". */
    const tone = bad ? "bad" : warn ? "warn" : total ? "ok" : "off";
    const word = bad ? this.t("Problem found") : warn ? this.t("Needs attention") : total ? this.t("Healthy") : this.t("Not checked");
    const R = 78, C = 2 * Math.PI * R, frac = total ? ok / total : 0;
    /* Attention and problem states show their sign above the text, so the word keeps the full width of the ring. */
    const alert = tone === "warn" ? "mdi:alert-outline" : tone === "bad" ? "mdi:alert-circle-outline" : "";
    const ring = '<div class="hz-ring" data-tone="' + tone + '"><svg viewBox="0 0 180 180" aria-hidden="true"><circle class="hz-track" cx="90" cy="90" r="' + R + '"></circle><circle class="hz-arc" cx="90" cy="90" r="' + R + '" stroke-dasharray="' + (C * frac).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 90 90)"></circle></svg>'
      + '<div class="hz-mid">' + this.icon(alert || "mdi:car-side") + '<span>' + escape(this.t("Vehicle health")) + '</span><b>' + (alert ? "" : this.icon(tone === "ok" ? "mdi:check-circle-outline" : "mdi:help-circle-outline")) + escape(word) + '</b><small>' + (total ? escape(this.t("{0} of {1} checks passed", this.n(ok, 0), this.n(total, 0))) : "") + '</small></div></div>';
    const badge = { acknowledged: "Acknowledged", ok: "OK", warning: "Warning", error: "Problem", none: "Not checked", disabled: "Off", not_applicable: "Not applicable" };
    const list = '<ul class="hz-list">' + this.healthGroups().map(group => '<li data-status="' + group.status + '"><span class="hz-gi">' + this.icon(group.icon) + '</span><span class="hz-gl">' + escape(this.t(group.label)) + '</span><span class="hz-b">' + escape(this.t(badge[group.status])) + '</span></li>').join("") + '</ul>';
    const reportsOpen = !!this.healthIssues();
    return '<div class="hz"><div class="hz-top">' + ring + list + '</div><div class="hz-acts">'
      + '<button type="button" class="hz-btn" data-act="health:run"' + (this.healthRunning ? ' disabled aria-busy="true"' : '') + '>' + this.icon(this.healthRunning ? "mdi:progress-clock" : "mdi:play-outline") + '<span>' + escape(this.t(this.healthRunning ? "Checking…" : "Run checks")) + '</span></button>'
      + '<button type="button" class="hz-btn" data-act="health:reports" aria-expanded="' + reportsOpen + '">' + this.icon("mdi:file-document-outline") + '<span>' + escape(this.t("View reports")) + '</span></button>'
      + '<button type="button" class="hz-btn" data-act="health:copy">' + this.icon("mdi:content-copy") + '<span>' + escape(this.t("Copy diagnostics")) + '</span></button></div>'
      + '<p class="hz-when" role="status">' + escape(this.healthRunning ? this.t("Running all checks…") : Number(health.checked) ? this.t("Last checked {0}", this.dateTime(Number(health.checked) * 1000) + " " + this.timeText(Number(health.checked) * 1000)) : "") + '</p></div>';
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
    return '<section class="hz-areas" aria-label="' + escape(this.t("Area reports")) + '"><h3>' + escape(this.t("Area reports")) + '</h3>'
      + areas.map(([key, icon, title, sub]) => { const status = groups.find(group => group.key === key)?.status || "none"; return '<details class="hz-area" data-hz-area="' + key + '"><summary>' + this.icon(icon, "lead") + '<span><strong>' + escape(this.t(title)) + '</strong><small>' + escape(this.t(sub)) + '</small></span><span class="hz-b hz-sb" data-status="' + status + '">' + escape(this.t(badge[status])) + '</span>' + this.icon("mdi:chevron-down", "hz-chev") + '</summary><div class="hz-area-body" data-hz-body></div></details>'; }).join("")
      + '<p class="note">' + escape(this.t("The Charge Plan details and the sensor list are in the reports below.")) + '</p></section>';
  }
  bindHealthAreas(body, focus) {
    for (const node of body.querySelectorAll("details[data-hz-area]")) {
      node.addEventListener("toggle", () => { if (node.open && !node.dataset.loaded) { node.dataset.loaded = "1"; this.mountHealthArea(node.dataset.hzArea, node.querySelector("[data-hz-body]")); } });
      if (focus && focus === node.dataset.hzArea) node.open = true;
    }
  }
  healthShadow(box) {
    const href = this.page?.shadowRoot?.querySelector('link[rel=stylesheet]')?.href || "/deepal_companion/frontend/companion-panel.css";
    const root = box.attachShadow({ mode: "open" });
    root.innerHTML = '<link rel="stylesheet" href="' + escape(href) + '"><style>:host{display:block;min-width:0;background:transparent!important;padding:0!important;min-height:0!important}[hidden]{display:none!important}.design-history{display:block;background:transparent}.design-history .activity-list{grid-template-columns:minmax(0,1fr)!important}</style>';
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
          ["Rules", this.t("{0} of {1} on", (value.rules || []).filter(rule => rule.enabled).length, (value.rules || []).length)],
          ["Accepted by Home Assistant", this.n(accepted, 0), ""], ["Failed sends", this.n(failed, 0), failed ? "bad" : ""]])
          + '<p class="hz-fn">' + escape(this.t("“Sent” means Home Assistant accepted the alert; it does not confirm that the phone received it. A failed send shows its error below.")) + '</p>'
          + '<button type="button" class="hz-link" data-act="open:alerts">' + this.icon("mdi:help-circle-outline", "lead") + '<span><strong>' + escape(this.t("Why isn’t an alert sending?")) + '</strong><small>' + escape(this.t("Open the alert in the Alert Center and choose “Why isn’t it sending?”")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button></div><div class="hz-embed"></div>';
        const holder = document.createElement("section"); holder.className = "design-history"; this.healthShadow(box.querySelector(".hz-embed")).append(holder);
        const { mountActivity } = await import("./notification-activity.js?v=2.1.1&rev=20261208-07");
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
        if (!cfg.enabled && !cfg.control) { box.innerHTML = '<p class="note">' + escape(this.t("No charger is set up for the charge limit.")) + '</p>' + this.link("open:charger-setup", this.t("Charger setup"), "mdi:arrow-top-right"); return; }
        const unavailable = c.control?.state === "unavailable" || c.phase === "unavailable";
        box.innerHTML = '<div class="hz-flat">' + kv([["Charger availability", this.t(String(c.phase || "off").replace(/_/g, " ")), c.failed || unavailable ? (c.failed ? "bad" : "warn") : "ok"], ["Configured limit", Number.isFinite(Number(c.target)) ? this.n(c.target, 0) + "%" : "—"],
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
        const module = await import("./companion-precondition.js?v=2.1.1&rev=20261208-07");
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
    if (what === "copy") { const copy = this.canonRoot?.querySelector(".health-copy"); if (copy) { copy.click(); control.querySelector("span").textContent = this.t("Copied"); setTimeout(() => { if (control.isConnected) control.querySelector("span").textContent = this.t("Copy diagnostics"); }, 2000); } return; }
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
      + '<div class="foot">' + this.link("open:alerts", this.t("All alerts")) + '<button type="button" class="lnk lnk-quiet" data-act="open:live"><span>' + escape(this.t("Live notifications") + " · " + this.t("{0} of {1} on", liveOn, live.length || 3)) + '</span>' + this.icon("mdi:chevron-right") + '</button></div>'
      + '<p class="note">' + escape(devices === 1 ? this.t("{0} phone selected", 1) : this.t("{0} phones selected", devices)) + '</p>'
      + '</section>';
  }

  /* ---------- Recent activity ---------- */
  activityGroups(data, limit = 3) {
    const rows = data.rows || [];
    const bySession = new Map();
    for (const row of rows) if (row.session) { if (!bySession.has(row.session)) bySession.set(row.session, []); bySession.get(row.session).push(row); }
    const t = (key, ...args) => this.t(key, ...args), format = { hm: ms => this.timeText(ms) };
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
      + '<div class="foot">' + this.link("open:battery-history", this.t("Battery history"), "mdi:chart-line") + this.link("open:sessions", this.t("All sessions")) + '</div></section>';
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
          const sub = group.badge && group.sub ? group.badge : group.sub || group.badge || "";
          return '<div class="ev-row"><span class="ev-ico" data-cat="' + escape(group.cat) + '" style="--tone:' + escape(group.tone) + '">' + this.icon(group.icon) + '</span><div class="ev-txt"><strong>' + escape(group.head) + '</strong>'
            + (sub ? '<small>' + escape(sub) + '</small>' : '') + '</div>'
            + (stamp ? '<time class="ev-stamp">' + escape(stamp) + '</time>' : '') + '</div>';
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
    const due = summary.due_km !== null && summary.due_km !== undefined && Number.isFinite(Number(summary.due_km)) ? this.t("Due at {0} km", this.n(summary.due_km, 0)) : "";
    const overdue = Number(counts.overdue || 0), soon = Number(counts.due_soon || 0) + Number(counts.due || 0);
    const metric = (value, label) => '<div class="mt"><b>' + escape(value) + '</b><small>' + escape(label) + '</small></div>';
    return '<section class="w w-maint" data-tone="' + (tone === "bad" ? "bad" : tone === "warn" ? "warn" : "") + '">'
      + '<div class="w-head"><div class="w-id"><span class="w-ico">' + head + '</span><div class="w-title"><h3>' + escape(summary.name ? this.t(summary.name) : this.t("Maintenance")) + '</h3><p>' + escape(this.t("Maintenance")) + '</p></div></div><span class="chip" data-tone="' + tone + '">' + escape(this.t(STATUS_TEXT[status] || status)) + '</span></div>'
      + (status === "disabled" ? '<p class="note">' + escape(this.t("Maintenance is disabled")) + '</p>'
        : '<div class="mts">' + (hasKm ? metric(Number(km) < 0 ? this.t("{0} km over", this.n(-Number(km), 0)) : this.n(km, 0) + " km", [this.t("Distance remaining"), due].filter(Boolean).join(" · ")) : due ? metric(due, this.t("Distance")) : "")
          + metric(this.t("{0} overdue", this.n(overdue, 0)), soon ? this.t("{0} due soon", this.n(soon, 0)) : summary.attention ? this.t("{0} more items need attention", summary.attention) : this.t("Nothing else due")) + '</div>')
      + '<div class="foot">' + this.link("open:maintenance", this.t("Service details")) + (this.admin() && status !== "disabled" ? this.link("open:record", this.t("Record Service"), "mdi:plus") : "") + '</div>'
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
      ["charger", "mdi:ev-plug-type2", "Charger setup", "Device mapping and safety", "open:charger-setup", this.chargerName()],
      ["tariffs", "mdi:ev-station", "Charging profiles & tariffs", "Locations and prices", "open:tariffs", ""],
      ["alerts", "mdi:bell-outline", "Alert Center", "Rules, custom alerts, delivery and quiet hours", "open:alerts", ""],
      ["protection", "mdi:shield-check-outline", "Automation protection", "Battery and retry policies", "open:protection", pre ? (pre.enabled ? this.t("Active") : this.t("Off")) : ""],
      ["comfort", "mdi:car-seat-heater", "Comfort defaults", "Temperature, duration, seats and steering wheel", "open:comfort", ""],
      ["maintenance", "mdi:wrench-outline", "Maintenance setup", "Intervals and reminders", "open:maintenance", this.data.maintenance?.enabled === false ? this.t("Disabled") : ""],
      ["data", "mdi:database-outline", "Data management", "History and backups", "open:data", ""],
      ["system", "mdi:heart-pulse", "Health", "Checks, diagnostics and reports", "open:diagnostics", ""],
    ];
    const quick = [["mdi:bell-outline", "Alerts", "open:alerts"], ["mdi:calendar-clock", "Schedules", "open:schedules"], ["mdi:power-plug-outline", "Charge target", "open:charge"], ["mdi:clock-outline", "Charge plan", "open:plan"]];
    this.settingsIndex = categories;
    const query = this.settingsQuery || "";
    return '<section class="w st-quick"><div class="st-top"><h3>' + escape(this.t("Quick access")) + '</h3><label class="st-search">' + this.icon("mdi:magnify") + '<input type="search" data-st-search data-focus-key="st-search" placeholder="' + escape(this.t("Search settings")) + '" aria-label="' + escape(this.t("Search settings")) + '" value="' + escape(query) + '" autocomplete="off" enterkeyhint="search"></label></div><div class="qchips">'
      + quick.map(([icon, title, action]) => '<button type="button" class="qchip" data-act="' + action + '"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon><span>' + escape(this.t(title)) + '</span></button>').join("")
      + '</div></section><div class="st-found" aria-live="polite">' + this.settingsResults(query) + '</div>'
      + '<p class="st-foot">' + (this.admin() ? '<button type="button" class="ghost" data-act="add-dashboard">' + this.icon("mdi:plus") + '<span>' + escape(this.t("Add to dashboard")) + '</span></button>' : '') + '<a class="ghost" href="https://ko-fi.com/leftk" target="_blank" rel="noopener noreferrer" aria-label="' + escape(this.t("Support Lefteris on Ko-fi (opens in a new tab)")) + '">' + escape(this.t("Support me on Ko-fi")) + '</a></p>';
  }
  /* Settings search: every destination by its translated title and description (and the English text, so either
     language finds it). A result opens the same canonical editor as its category or Quick access button. */
  settingsEntries() {
    const pre = this.settingsIndex || [];
    const extra = [
      ["quiet", "mdi:weather-night", "Quiet hours", "Alerts wait until these hours end", "open:quiet", ""],
      ["schedules", "mdi:fan", "Preconditioning", "Warm or cool the car before you drive", "open:schedules", ""],
      ["charge", "mdi:ev-plug-type2", "Charge target", "Set the maximum charge level for the vehicle", "open:charge", ""],
      ["plan", "mdi:clock-outline", "Charge Plan", "Scheduled charging (vehicle)", "open:plan", ""],
      ["energy", "mdi:lightning-bolt", "Energy", "Charging, costs and session history", "open:energy", ""],
      ["activity", "mdi:history", "Car logs", "Vehicle activity timeline", "open:activity", ""],
    ].concat(this.admin() ? [["record", "mdi:plus", "Record Service", "Service, history and configuration", "open:record", ""]] : []);
    return pre.concat(extra);
  }
  settingsResults(query) {
    const grid = list => '<div class="cat-grid">' + list.map(([id, icon, title, text, action, status]) =>
      '<button type="button" class="cat" data-act="' + action + '" data-cat="' + id + '"><span class="cat-ico"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon></span><span class="cat-text"><b>' + escape(this.t(title)) + '</b><small>' + escape(this.t(text)) + '</small></span>'
      + (status ? '<em>' + escape(status) + '</em>' : '') + '<ha-icon class="cat-go" icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>').join("") + '</div>';
    const fold = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return grid(this.settingsIndex || []);
    const hits = this.settingsEntries().filter(([, , title, text]) => { const hay = fold([this.t(title), this.t(text), title, text].join(" ")); return words.every(word => hay.includes(word)); });
    return hits.length ? grid(hits) : '<div class="empty st-empty">' + this.icon("mdi:magnify-close") + '<p>' + escape(this.t("No settings match “{0}”.", query)) + '</p></div>';
  }
  onSettingsSearch(input) {
    this.settingsQuery = input.value;
    const box = this.shadowRoot.querySelector(".st-found"); if (box) box.innerHTML = this.settingsResults(this.settingsQuery);
  }

  /* ---------- overlay host ---------- */
  sheetSpec(kind) {
    /* title, size, mount, icon, subtitle, product tone */
    const modules = {
      alerts: ["Alert Center", "wide", null, "mdi:bell-outline", "Rules, delivery and quiet hours", "security"],
      schedules: ["Preconditioning", "standard", null, "mdi:fan", "Warm or cool the car before you drive", "climate"],
      "schedule-edit": ["Schedule", "task", null, "mdi:calendar-clock", "Preconditioning (climate & comfort)", "climate"],
      protection: ["Automation Protection", "compact", null, "mdi:shield-check-outline", "Battery protection and advanced retry rules", "charge"],
      quiet: ["Quiet hours", "compact", null, "mdi:weather-night", "Alerts wait until these hours end", "security"],
      comfort: ["Comfort defaults", "standard", null, "mdi:car-seat-heater", "Temperature, duration, seats and steering wheel", "climate"],
      charge: ["Charge target", "standard", null, "mdi:ev-plug-type2", "Set the maximum charge level for the vehicle", "charge"],
      "charger-setup": ["Charger Setup", "task", async body => (await import("./companion-charger.js?v=2.1.1&rev=20261208-07")).mountCharger(this.page, body), "mdi:ev-station", "Charger, sensors and stop control", "charge"],
      maintenance: ["Maintenance", "task", async (body, options = {}) => (await import("./companion-maintenance.js?v=2.1.1&rev=20261208-07")).mountMaintenance(this.page, body, { embedded: true, open: kind => this.open(kind), head: over => this.sheetHead(over), view: options.record ? "record" : options.view }), "mdi:wrench-outline", "Service, history and configuration", "service"],
      activity: ["Car logs", "wide", async body => (await import("./companion-car-log.js?v=2.1.1&rev=20261208-07")).mountCarLog(this.page, body), "mdi:history", "Vehicle activity timeline", "security"],
      diagnostics: ["Health", "task", async (body, options = {}) => (await import("./companion-health.js?v=2.1.1&rev=20261208-07")).mountHealth(this.page, body, { focus: options.focus }), "mdi:heart-pulse", "System checks, diagnostics and reports", "health"],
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
    };
    const spec = modules[kind];
    if (!spec) return null;
    return { title: spec[0], size: spec[1], mount: spec[2], icon: spec[3], subtitle: spec[4], tone: spec[5], kind };
  }
  /* The sheet header: back (when a parent sheet or a module editor waits), the tone icon tile, title and subtitle, close.
     A module editor can take the header over (title, subtitle, icon and a Back that returns to the module); null restores. */
  headMarkupFor(head, back) {
    return (back ? '<button type="button" class="x back" data-act="' + back + '" aria-label="' + escape(this.t("Back")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg></button>' : '')
      + '<span class="sh-ico"><ha-icon icon="' + escape(head.icon || "mdi:circle-outline") + '" aria-hidden="true"></ha-icon></span><div class="sh-t"><h2>' + escape(head.title) + '</h2>' + (head.subtitle ? '<p>' + escape(head.subtitle) + '</p>' : '') + '</div>'
      + '<button type="button" class="x" data-act="dismiss" aria-label="' + escape(this.t("Close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button>';
  }
  sheetHeadPlain(head) {
    const header = this.shadowRoot.querySelector(".cc-sheet .sh"); if (!header) return;
    header.innerHTML = this.headMarkupFor(head, this.parentSheet === "schedules" ? "sched-back" : (this.sheetStack || []).length ? "close" : "");
  }
  sheetHead(over) {
    const header = this.shadowRoot.querySelector(".cc-sheet .sh"), spec = this.sheetSpec(this.sheetKind);
    if (!header || !spec) return;
    this.sheetBack = over?.back || null;
    const head = over ? { title: over.title, subtitle: over.subtitle, icon: over.icon || spec.icon } : { title: this.t(spec.title), subtitle: this.t(spec.subtitle), icon: spec.icon };
    header.innerHTML = this.headMarkupFor(head, over?.back ? "sheet-back" : (this.sheetStack || []).length ? "close" : "");
    header.closest(".cc-sheet").toggleAttribute("data-editor", !!over);
    header.closest(".cc-sheet").setAttribute("aria-label", head.title);
  }
  open(kind) {
    if (kind === "alerts" || kind === "quiet" || kind === "comfort" || kind === "schedules" || kind === "protection" || kind === "charge" || kind === "charger-setup" || kind === "maintenance" || kind === "activity" || kind === "diagnostics" || kind === "energy" || kind === "fuel" || kind === "plan" || kind === "attention" || kind === "tariffs" || kind === "data" || kind === "card" || kind === "sessions" || kind === "battery-history") return this.openSheet(kind);
    if (kind === "record") return this.openSheet("maintenance", { record: true });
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
      parent = this.parentSheet === kind ? null : { kind: this.sheetKind === "schedule-edit" ? "schedules" : this.sheetKind, options: {} };
      this.closeSheet(true, true);
    } else {
      if (!options.fromStack) this.opener = this.shadowRoot.activeElement;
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
    veil.innerHTML = '<div class="cc-sheet" data-kind="' + kind + '" data-size="' + spec.size + '" data-tone="' + spec.tone + '" role="dialog" aria-modal="true" aria-label="' + escape(this.t(spec.title)) + '"><header class="sh">' + this.headMarkupFor({ title: this.t(spec.title), subtitle: this.t(spec.subtitle), icon: spec.icon }, (this.sheetStack || []).length ? "close" : "") + '</header><div class="sh-body" tabindex="-1"></div></div>';
    const sheet = veil.querySelector(".cc-sheet");
    const body = veil.querySelector(".sh-body");
    veil.querySelector('.x[data-act="dismiss"]').focus({ preventScroll: true });
    if (kind === "energy" || kind === "fuel") {
      /* the Energy history opens on the current week (shortest useful period); a day picked on the Overview chart keeps
         the Overview's period so that day is in range */
      const basePeriod = this.period, keep = this.keepPeriodOnce; this.keepPeriodOnce = false;
      const view = this.energyView(), tab = kind === "fuel" ? "fuel" : view === "combined" ? "combined" : view === "fuel" ? "fuel" : "charging";
      if (!keep && (this.period !== "week" || this.periodOffset)) { this.period = "week"; this.periodOffset = 0; this.load({ silent: true }); }
      this.energy = { tab, basePeriod, location: "", sort: "newest", rows: [], more: false, next: null, page: null, loading: true, error: "" }; this.paintEnergy(); await this.loadSessions(); return;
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
        const handle = await (await import("./companion-alert-center.js?v=2.1.1&rev=20261208-07")).mountAlertCenter(this, body, sheet, kind === "quiet" ? { ...options, only: "quiet", onSaved: () => { if (this.sheetOpen && this.sheetKind === "quiet") this.closeSheet(); } } : options);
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
    const href = this.page?.shadowRoot?.querySelector('link[rel=stylesheet]')?.href || "/deepal_companion/frontend/companion-panel.css";
    croot.innerHTML = '<link rel="stylesheet" href="' + escape(href) + '"><style>' + sheetLoaderCss() + '.stage{display:block;min-width:0;border:0;background:transparent;padding:0}' + (kind === "charger-setup" ? '.cl .cl-tile{display:none!important}.cl .cl-box{grid-template-columns:minmax(0,1fr)!important}' : '') + (kind === "maintenance" ? '.stage,.mt:has(.ed),.mt-root:has(>.ed){display:flex;flex-direction:column;flex:1 0 auto}.mt .ed{display:flex;flex-direction:column;flex:1 0 auto}.mt .ed>*{flex:none}.mt .ed>.ed-foot{margin-top:auto;box-shadow:none}' : '') + (kind === "diagnostics" ? '.health-verdict,.health-tiles,.health-actions{display:none!important}' : '') + (kind === "card" ? STUDIO_CSS : '') + (kind === "sessions" ? '.archive>.page-head{display:none}.archive{margin:0}' : '') + (kind === "battery-history" ? '.history-line-card{margin:0}' : '') + (kind === "data" ? '.data-mgmt.box{border:0;padding:0;margin:0;background:transparent;box-shadow:none}.dm-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}.dm-item{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--ds-line,var(--divider-color));border-radius:14px;background:var(--ds-card2,transparent)}.dm-item>ha-icon{--mdc-icon-size:22px;flex:none;color:var(--secondary-text-color)}.dm-item>div{flex:1 1 auto;min-width:0;display:grid;gap:3px}.dm-item strong{font-size:14px}.dm-item small{font-size:12px;line-height:1.45;color:var(--secondary-text-color)}.dm-item button{flex:none;min-height:40px;min-width:92px}.dm-note{font-size:12px;color:var(--secondary-text-color);margin:12px 2px 0}@media(max-width:520px){.dm-item{flex-wrap:wrap}.dm-item>div{flex:1 1 calc(100% - 40px)}.dm-item button{flex:1 1 100%;margin-left:34px}}' : '') + '</style>';
    const stage = document.createElement("section"); stage.className = "stage"; croot.append(stage);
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
  /* Overview "Record Service": the Maintenance workspace opens straight in its own Record Service editor (one editor, one
     save path); leaving that editor returns to Maintenance, and closing Maintenance returns to the Overview. */
  /* The page behind an open sheet does not scroll or take touches; the saved position comes back on close. */
  lockScroll(on) {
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
    if (veil) { veil.hidden = true; veil.replaceChildren(); }
    try { this.energy?.curve?.destroy?.(); } catch (_) { /* the chart goes with the sheet */ }
    this.dropClimateNow();
    for (const handle of this.healthHandles || []) { try { handle?.destroy?.(); } catch (_) { /* best effort */ } }
    this.healthHandles = [];
    /* the Overview shows this month or the last 30 days: a week or a past month chosen in the sheet stays in the sheet */
    if (this.energy && (this.period !== this.energy.basePeriod || this.periodOffset)) { this.period = this.energy.basePeriod === "week" ? "month" : this.energy.basePeriod || "month"; this.periodOffset = 0; }
    this.energy = null; this.fuelMount = null; this.editor = null; this.parentSheet = null; this.sheetBack = null;
    if (replacing) return;
    const stack = this.sheetStack || [];
    if (!fromDestroy && !dismiss && stack.length) {
      const parent = stack.pop(); this.sheetStack = stack;
      this.openSheet(parent.kind, { ...parent.options, fromStack: true }); return;
    }
    this.sheetStack = [];
    if (!fromDestroy && /^#control-center\/./.test(location.hash)) this.page.syncModeHash?.(null); /* the address names the open workspace only while it is open */
    this.lockScroll(false);
    if (!fromDestroy) { try { this.opener?.focus?.({ preventScroll: true }); } catch (_) { /* focus return is best effort */ } this.load({ silent: true }); }
  }
  /* Charge plan, read-only fallback (when the plan entities cannot be resolved): what Home Assistant requested beside what
     the car reports. */
  planControls() {
    const UI = window.__DEEPAL_COMPANION_UI; if (!UI?.ChargingControls || !UI.resolveId) return null;
    const hass = () => this.page?._hass, cfg = () => this.page?.config || {};
    const id = key => UI.resolveId(hass(), cfg(), key), obj = key => hass()?.states?.[id(key)];
    const noValue = UI.noValue || ["unknown", "unavailable", "none", "None", "null", ""], s = key => { const o = obj(key); return !o || noValue.includes(o.state) ? null : o.state; };
    return new UI.ChargingControls({ hass, id, obj, s, config: cfg, toast: (text, tone) => this.page.status?.(text, tone), failToast: error => this.page.status?.(this.UI?.tError?.(error?.message) || error?.message || String(error), "error"), closeSheet: () => {}, preview: () => false });
  }
  /* Charge plan editor: Scheduled charging on/off, start, end or Until full, the window on a 24-hour bar and the car's time
     zone; below it what the car itself reports. Only what the Deepal plan supports: one daily window. */
  planEditorMarkup(ed) {
    const ctl = this.planCtl, q = ed.draft, locked = ctl.planLocked(), hasFull = ctl.planFullHas(), denied = !this.planCan(), dis = locked || denied ? " disabled" : "";
    const toMin = hhmm => { const [h, m] = String(hhmm || "").split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
    const open = ctl.planEndless(q), a = toMin(q.start), b = q.full || open ? (a === null ? null : (a + 480) % 1440) : toMin(q.end);
    const seg = (x, y) => '<i style="left:' + (x / 14.4).toFixed(2) + '%;width:' + ((y - x) / 14.4).toFixed(2) + '%"></i>';
    const bar = a === null || b === null ? "" : a <= b ? seg(a, b) : seg(0, b) + seg(a, 1440);
    const tz = (ctl.deps.obj("time.charge_schedule_start") || {}).attributes?.time_zone;
    const sub = ctl.planSub(q);
    const plan = this.data.plan || {}, mismatch = plan.mismatch;
    return '<div class="pe">' + (locked ? '<p class="pe-lock">' + this.icon("mdi:lock-outline") + escape(this.t("This plan was set in the Deepal app or in the car. Turn it off there first, then set it here.")) + '</p>' : denied ? '<p class="pe-lock" data-plan-denied>' + this.icon("mdi:lock-outline") + escape(this.t("You do not have permission to change the charge plan.")) + '</p>' : "")
      + '<div class="pe-card"><span class="se-ico pe-ico">' + this.icon("mdi:calendar-clock") + '</span><span class="pe-t"><strong>' + escape(this.t("Scheduled charging")) + '</strong><small data-pe-sub>' + escape(sub) + '</small></span>' + this.switchMarkup("pl-on", this.t("Scheduled charging"), q.on, !!dis) + '</div>'
      + '<div class="pe-two' + (q.on ? "" : " off") + '"><label class="se-tile"><span><small>' + escape(this.t("Start")) + '</small><input type="time" data-ed="pl-start" value="' + escape(q.start || "") + '"' + dis + '></span></label>'
      + '<div class="se-tile pe-end"><small>' + escape(this.t("End")) + '</small><div class="pe-endrow">' + (q.full ? '<b class="pe-full">' + this.icon("mdi:battery-charging-high") + escape(this.t("Until full")) + '</b>' : '<input type="time" data-ed="pl-end" value="' + escape(q.end || "") + '"' + dis + '>')
      + (hasFull ? '<button type="button" class="pe-fullbtn" data-ed-set="pl-full" data-v="' + (q.full ? 0 : 1) + '" aria-pressed="' + !!q.full + '"' + dis + '>' + escape(this.t("Until full")) + '</button>' : "") + '</div></div></div>'
      + '<div class="pe-bar' + (q.on ? "" : " off") + '" aria-hidden="true">' + bar + ((q.full || open) && a !== null ? '<em style="left:' + (((a + 480) % 1440) / 14.4).toFixed(2) + '%"></em>' : "") + '</div><div class="qbar-k pe-k2"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>'
      + (q.full || open ? '<p class="note">' + escape(this.t("No end time: the car charges until the battery is full.")) + '</p>' : "")
      + (tz ? '<p class="pe-tz">' + this.icon("mdi:information-outline") + escape(this.t("Car time zone") + ": " + tz) + '</p>' : "")
      + (mismatch ? '<div class="banner"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The car and Companion disagree whether the plan is on or off.")) + '</span></div>' : "")
      + '<p class="note">' + escape(this.t("The charge target is separate: it sets where charging stops, the plan sets when it starts.")) + '</p>' + this.diagRow("plan", "What the car reports and what Companion sent") + '</div>';
  }
  planMarkup() {
    const plan = this.data.plan;
    if (!plan) return '<p class="note">' + escape(this.t("The charge plan could not be read.")) + '</p>';
    if (plan.available === false) return '<div class="ed-card"><p class="note">' + escape(this.t("This car does not report a charge plan.")) + '</p></div>';
    const toMin = hhmm => { const [h, m] = String(hhmm || "").split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
    const bar = (start, end, on) => {
      const a = toMin(start), b = toMin(end);
      if (a === null || b === null || !on) return "";
      const seg = (x, y) => '<i style="left:' + (x / 14.4).toFixed(2) + '%;width:' + ((y - x) / 14.4).toFixed(2) + '%"></i>';
      return a <= b ? seg(a, b) : seg(0, b) + seg(a, 1440);
    };
    const span = (start, end) => { const a = toMin(start), b = toMin(end); return a !== null && b !== null && b < a ? this.t("Overnight") : ""; };
    const view = plan.plan || null, times = plan.times || {}, on = view ? view.enabled === true : plan.switch === "on";
    const noEnd = view && view.until_full === true ? this.t("Until full") : "";
    const timeBox = (label, value) => '<div class="fld"><span>' + escape(this.t(label)) + '</span><div class="pl-time"><b>' + escape(value || "--:--") + '</b>' + this.icon("mdi:clock-outline") + '</div></div>';
    const requested = '<div class="ed-card ed-hero"><div class="ed-row"><span><strong>' + escape(this.t("Charge plan")) + '</strong><small>' + escape(this.t("Requested schedule")) + '</small></span><span class="chip" data-tone="' + (on ? "ok" : "") + '">' + escape(on ? this.t("On") : this.t("Off")) + '</span></div>'
      + '<div class="pl-two">' + timeBox("Start", view?.start || times.start) + timeBox("End", noEnd || view?.end || times.end) + '</div>'
      + '<div class="qbar pl-q" aria-hidden="true">' + (noEnd ? "" : bar(view?.start || times.start, view?.end || times.end, on)) + '</div><div class="qbar-k"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div></div>';
    const plans = plan.plans || [], active = plan.active || [];
    const tone = plan.pending ? "" : plan.mismatch ? "warn" : plans.length ? "ok" : "";
    const label = plan.pending ? this.t("Waiting for the car") : plan.mismatch ? this.t("Differs") : plans.length ? this.t("Verified") : this.t("Not reported");
    const rows = plans.map(item => {
      const days = (item.days || []).length ? (item.days || []).map(day => this.t(DOW[day] || "")).join(", ") : "";
      const extra = [span(item.start, item.end), days].filter(Boolean).join(" · ");
      return '<div class="ed-row"><span><strong>' + escape((item.start || "?") + " – " + (item.end || (view?.full_supported ? this.t("Until full") : this.t("No end reported")))) + '</strong>' + (extra ? '<small>' + escape(extra) + '</small>' : '') + '</span><span class="chip" data-tone="' + (active.includes(item.id) ? "ok" : "") + '">' + escape(active.includes(item.id) ? this.t("On") : this.t("Off")) + '</span></div>';
    }).join("");
    const reported = '<div class="ed-card"><div class="ed-row"><span><strong>' + escape(this.t("Vehicle reported plan")) + '</strong></span><span class="chip" data-tone="' + tone + '">' + escape(label) + '</span></div>'
      + (rows || '<p class="note">' + escape(this.t("The car reports no plan.")) + '</p>')
      + (plan.mismatch ? '<div class="banner"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The car and Companion disagree whether the plan is on or off.")) + '</span></div>' : "")
      + ((plan.mismatch_fields || []).includes("until_full") ? '<div class="banner"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The Until full switch and the car's plan disagree.")) + '</span></div>' : "")
      + ((plan.requested_differs || []).length ? '<div class="banner"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The car's plan differs from what Companion last asked for.")) + '</span></div>' : "") + '</div>';
    return requested + reported + '<p class="note">' + escape(this.t("The plan is set by the car. Companion reads it here; change it on the vehicle card so the car stays the single owner.")) + '</p>';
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
      /* The plan editor is the vehicle card's own plan logic (CompanionCharging: state, checks and the
         deepal.set_charge_schedule / Until full commands), resolved to this vehicle's entities like the card does. */
      const ctl = this.planControls();
      if (!ctl || !ctl.planHas()) { body.innerHTML = '<div class="banner" data-tone="info" data-plan-readonly>' + this.icon("mdi:information-outline") + '<span>' + escape(this.t("Editing needs this car's charge schedule switch and its start and end time entities. They were not found, so the plan is shown read only.")) + '</span></div>' + this.planMarkup() + this.diagRow("plan", "What the car reports and what Companion sent"); return; }
      this.planCtl = ctl; ctl.access = this.data.plan?.access;
      this.editor = { kind, draft: { on: ctl.planOn(), start: ctl.planTime("charge_schedule_start"), end: ctl.planTime("charge_schedule_end"), full: ctl.planFull() }, error: "" };
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save plan")));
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
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save target")));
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
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save defaults")));
      return this.paintEditor();
    }
    if (kind === "protection") {
      const battery = config.battery || {};
      this.editor = { kind, battery: { ...battery }, adv: { max_attempts: config.max_attempts, retry_delay: config.retry_delay, verify_timeout: config.verify_timeout }, open: !!options.advanced, error: "" };
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Apply")));
      return this.paintEditor();
    }
  }
  paintEditor() {
    const body = this.shadowRoot.querySelector(".cc-sheet .sh-body"); const ed = this.editor;
    if (!body || !ed) return;
    const keep = body.scrollTop;
    const html = ed.kind === "charge" ? this.chargeEditorMarkup(ed) : ed.kind === "schedules" ? this.schedulesMarkup() : ed.kind === "schedule-edit" ? this.scheduleEditorMarkup(ed) : ed.kind === "protection" ? this.protectionMarkup(ed) : ed.kind === "comfort" ? this.comfortDefaultsMarkup(ed) : ed.kind === "plan" ? this.planEditorMarkup(ed) : "";
    body.innerHTML = html + (ed.error ? '<p class="ed-err" role="alert">' + escape(ed.error) + '</p>' : "");
    if (ed.kind === "schedules") this.mountClimateNow(body);
    body.scrollTop = keep;
    this.applyState();
  }
  applyState() {
    const ed = this.editor; if (!ed) return;
    const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]');
    if (apply) apply.disabled = this.offline || !!ed.busy || (ed.kind === "charge" && ed.target === ed.start) || (ed.kind === "comfort" && JSON.stringify(ed.draft) === JSON.stringify(ed.start)) || (ed.kind === "plan" && (!this.planCtl || this.planCtl.planLocked() || !this.planCtl.planOk(ed.draft) || !this.planCtl.planChanged(ed.draft))) || !(ed.kind === "plan" ? this.planCan() : this.admin());
  }
  /* The quick preconditioning panel of the vehicle card (status, Start/Stop with temperature, duration and comfort),
     in its own shadow root with its own styles. One instance per sheet: a repaint moves it into the new slot. */
  async mountClimateNow(body) {
    const slot = body.querySelector("[data-pc-now]"); if (!slot) return;
    if (this.pcNow) { slot.replaceWith(this.pcNow.host); return; }
    const host = document.createElement("div"); host.className = "cl-now"; host.dataset.pcNow = "";
    const inner = document.createElement("div"), hide = document.createElement("style"); hide.textContent = ".pc.q .q-row2,.pc.q .q-flush:has(>[data-act=sched-toggle]){display:none!important}"; /* schedules and notifications have their own places in the Control Center */ host.attachShadow({ mode: "open" }).append(hide, inner);
    const sheetKind = this.sheetKind, record = this.pcNow = { host, handle: null };
    slot.replaceWith(host);
    try {
      const module = await import("./companion-precondition.js?v=2.1.1&rev=20261208-07");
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
    return '<div class="sr" data-on="' + on + '" role="img" aria-label="' + escape(on ? this.t("Configured limit") + " " + this.n(value, 0) + "%" : this.t("No charging target set")) + '"><svg viewBox="0 0 240 240" aria-hidden="true">' + segs + '</svg>'
      + '<div class="sr-mid">' + this.icon("mdi:battery-charging-outline") + '<b>' + (on ? this.n(value, 0) + '<i>%</i>' : escape(this.t("Off"))) + '</b><span>' + escape(on ? this.t("Configured limit") : this.t("No charging target set")) + '</span></div></div>';
  }
  chargeInfo(target) {
    const snapshot = this.data.charger || {}, config = snapshot.config || {}, phase = snapshot.phase || "off";
    const pct = this.n(target, 0) + "%";
    if (!(target > 0)) return [this.t("No charging target: charging continues until the car stops it."), "off"];
    if (!config.device_id && !config.control) return [this.t("No charger is configured, so the target is stored but charging is not stopped."), "warn"];
    if (phase === "unavailable") return [this.t("The charger is unavailable: charging cannot be stopped at {0} until it is back online.", pct), "warn"];
    if (phase === "failed") return [this.t("The last stop command failed. Check Charger Setup before relying on the {0} limit.", pct), "bad"];
    if (config.mode === "dry") return [this.t("Dry run: the controller only reports when it would stop at {0}.", pct), "off"];
    if (config.mode !== "live") return [this.t("The controller is off: the {0} target is stored but not enforced.", pct), "warn"];
    return [this.t("Charging stops at the configured limit ({0}). You can adjust the target at any time.", pct), "ok"];
  }
  chargeEditorMarkup(ed) {
    const snapshot = this.data.charger || {}, config = snapshot.config || {};
    const phase = snapshot.phase || "off";
    const avail = phase === "unavailable" ? [this.t("Charger unavailable"), "warn"] : phase === "failed" ? [this.t("Could not stop the charger"), "bad"] : !config.device_id && !config.control ? [this.t("No charger configured"), "off"] : [this.t("Charger available"), "ok"];
    const modeText = { off: this.t("Off"), dry: this.t("Dry run"), live: this.t("Live") }[config.mode || "off"] || this.t("Off");
    const target = ed.target, clamp = Math.min(99, Math.max(50, target || 50));
    /* five equal presets: the editor's Off/70/80/90, and the maximum 99 % or the custom value being set */
    const custom = target > 0 && ![70, 80, 90, 99].includes(target) ? target : 99;
    const presets = [[0, this.t("Off")], [70, "70%"], [80, "80%"], [90, "90%"], [custom, this.n(custom, 0) + "%"]];
    const info = this.chargeInfo(target), dis = this.admin() ? "" : " disabled";
    const art = new URL("./images/control-center/charge-target-bg.webp", import.meta.url).href;
    this.shadowRoot.querySelector('.cc-sheet[data-kind="charge"]')?.style.setProperty("--ct-art", 'url("' + art + '")');
    return '<div class="ct" data-avail="' + avail[1] + '" data-mode="' + escape(config.mode || "off") + '" title="' + escape(avail[0] + " · " + this.t("{0} mode", modeText)) + '"><div class="ct-gauge ed-gauge">' + this.segRing(target) + '</div>'
      + '<div class="ct-lim"><span>' + escape(this.t("Charge limit")) + '</span><b data-ct-val>' + (target > 0 ? this.n(target, 0) + "%" : escape(this.t("Off"))) + '</b></div>'
      + '<input class="rng ct-rng" type="range" min="50" max="99" step="1" data-ed="target" value="' + clamp + '" aria-label="' + escape(this.t("Charge limit")) + '"' + dis + ' style="--p:' + (target > 0 ? ((clamp - 50) / 49 * 100).toFixed(1) : 0) + '%">'
      + '<div class="seg ct-presets" role="group" aria-label="' + escape(this.t("Presets")) + '">' + presets.map(([value, label]) => '<button type="button" data-ed-set="target" data-v="' + value + '" aria-pressed="' + String(target === value || (!target && !value)) + '"' + dis + '>' + escape(label) + '</button>').join("") + '</div>'
      + '<p class="ct-info" data-tone="' + info[1] + '">' + this.icon(info[1] === "ok" || info[1] === "off" ? "mdi:information-outline" : "mdi:alert-outline") + '<span data-ct-info>' + escape(info[0]) + '</span></p>'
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
      return '<article class="sc" data-on="' + item.enabled + '"><div class="sc-top"><strong>' + escape(item.name || this.t("Schedule")) + '</strong>' + this.switchMarkup("sched:" + item.id, item.name || this.t("Schedule"), item.enabled, busy || !admin) + '</div>'
        + (big ? '<div class="nr-main"><div><b class="nr-time">' + escape(item.time || "–") + '</b><small>' + escape([this.t(item.mode === "ready_by" ? "Ready by" : "Start"), this.recurrence(item), next ? this.dayLabel(next * 1000) : ""].filter(Boolean).join(" · ")) + '</small></div></div>'
          + (days.length ? '<div class="wd">' + DOW.map((label, i) => '<span data-on="' + days.includes(i) + '">' + escape(this.t(label).slice(0, 1)) + '</span>').join("") + '</div>' : "")
          : '<small class="sc-sub">' + escape([item.time, this.recurrence(item)].filter(Boolean).join(" · ")) + '</small>')
        + '<div class="sc-foot"><span>' + escape(this.n(item.temperature, 1) + " °C · " + this.t("{0} min", this.n(item.duration, 0))) + '</span>' + (admin ? '<button type="button" class="lnk" data-act="sched-edit:' + escape(item.id) + '"><span>' + escape(this.t("Edit")) + '</span>' + this.icon("mdi:pencil-outline") + '</button>' : "") + '</div></article>';
    };
    const protect = config.battery || {};
    /* P5 WS06: manual operation is the card's own quick panel (precondition_start/stop with its battery and freshness
       checks), shown only in this list, never inside a schedule draft; below the list, the last runs in one line each. */
    const KIND = { start_confirmed: ["mdi:play-circle-outline", "Started", "ok"], stop_confirmed: ["mdi:stop-circle-outline", "Stopped", ""], start_blocked: ["mdi:shield-alert-outline", "Start blocked", "warn"], schedule_skipped: ["mdi:debug-step-over", "Schedule skipped", "warn"], schedule_missed: ["mdi:clock-alert-outline", "Schedule missed", "warn"], start_error: ["mdi:alert-circle-outline", "Start failed", "bad"], stop_error: ["mdi:alert-circle-outline", "Stop failed", "bad"], auto_shutdown: ["mdi:timer-off-outline", "Stopped automatically", ""], battery_stop: ["mdi:battery-alert-variant-outline", "Stopped by battery protection", "warn"] };
    const runs = (data.history || []).filter(item => KIND[item.kind]).slice(0, 5);
    const history = '<div class="ed-card cl-hist"><h4>' + escape(this.t("Recent runs")) + '</h4>' + (runs.length ? runs.map(item => { const [icon, label, tone] = KIND[item.kind]; const name = (config.schedules || []).find(sc => sc.id === item.schedule_id)?.name; return '<div class="ed-row" data-kind="' + escape(item.kind) + '"><span class="cl-hrow">' + this.icon(icon) + '<span><strong>' + escape(this.t(label)) + '</strong><small>' + escape([this.when(Number(item.time) * 1000), name || (item.source === "schedule" ? this.t("Schedule") : item.source ? this.t("Manual") : "")].filter(Boolean).join(" · ")) + '</small></span></span>' + (tone ? '<span class="chip" data-tone="' + tone + '">' + escape(this.t(tone === "ok" ? "OK" : tone === "bad" ? "Problem" : "Warning")) + '</span>' : "") + '</div>'; }).join("") : '<p class="note">' + escape(this.t("No runs yet.")) + '</p>') + '</div>';
    return '<div class="cl-now" data-pc-now></div><div class="ed-card"><div class="ed-row"><span><strong>' + escape(this.t("Scheduled preconditioning")) + '</strong><small>' + escape(this.t("Master switch")) + '</small></span>' + this.switchMarkup("sched-master", this.t("Scheduled preconditioning"), config.scheduling_enabled === true, busy || !admin) + '</div>'
      + '<div class="ed-row ed-sep"><span class="note">' + escape(this.t(on === 1 ? "{0} enabled schedule" : "{0} enabled schedules", on)) + '</span>' + (admin && list.length < 20 ? '<button type="button" class="btn1 sm" data-act="sched-new">' + this.icon("mdi:plus") + '<span>' + escape(this.t("New schedule")) + '</span></button>' : "") + '</div>'
      + (list.length ? '<div class="sc-list">' + list.map(card).join("") + '</div>' : '<div class="empty">' + this.icon("mdi:calendar-blank-outline") + '<span>' + escape(this.t("No schedules yet.")) + '</span></div>')
      + '</div>'
      + '<button type="button" class="ed-link" data-act="open:protection">' + this.icon(protect.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline", "lead") + '<span><strong>' + escape(this.t("Battery protection")) + '</strong><small>' + escape(protect.enabled ? this.n(protect.min_soc, 0) + "% · " + this.t("Active") : this.t("Off")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>'
      + history
      + '<button type="button" class="ed-link" data-act="open:comfort">' + this.icon("mdi:car-seat-heater", "lead") + '<span><strong>' + escape(this.t("Comfort defaults")) + '</strong><small>' + escape(this.t("Temperature, duration, seats and steering wheel")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>'
      + this.diagRow("climate", "Checks for scheduled runs and the last result");
  }
  async loadComfort() {
    if (this.comfortIcons) return;
    try { const mod = await import("./companion-precondition.js?v=2.1.1&rev=20261208-07"); this.comfortIcons = mod.COMFORT_ICON_SVG; this.cycleComfort = mod.cycleComfortLevel; }
    catch (_) { this.comfortIcons = {}; } /* without the module the editor still works, the buttons only lose their glyphs */
  }
  openSchedule(item) {
    const config = this.data.precondition?.config || {};
    const d = new Date(); d.setDate(d.getDate() + 1);
    /* a new schedule starts from the canonical page's own defaults (default temperature and duration from settings) */
    const draft = item ? structuredClone(item) : { name: "", repeat: "weekdays", mode: "ready_by", date: d.toISOString().slice(0, 10), time: "07:30", duration: config.default_duration, temperature: config.default_temperature, days: [0, 1, 2, 3, 4], enabled: true, comfort: {} };
    if (draft.repeat === "daily") draft.days = [0, 1, 2, 3, 4, 5, 6];
    this.parentSheet = "schedules";
    this.sheetKind = "schedule-edit";
    this.editor = { kind: "schedule-edit", draft, isNew: !item, error: "" };
    this.sheetBack = () => this.backToSchedules(); /* Escape returns to the list, like Back */
    const sheet = this.shadowRoot.querySelector(".cc-sheet");
    if (sheet) {
      sheet.dataset.kind = "schedule-edit";
      sheet.dataset.size = "task"; sheet.closest(".cc-veil").dataset.size = "task";
      const sp = this.sheetSpec("schedule-edit"); this.sheetHeadPlain({ title: this.t(item ? "Edit schedule" : "New schedule"), subtitle: this.t(sp.subtitle), icon: sp.icon });
      sheet.querySelector(".sh-foot")?.remove();
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save schedule"), item ? '<button type="button" class="btn2 danger icon-btn" data-act="sched-delete" aria-label="' + escape(this.t("Delete")) + '" title="' + escape(this.t("Delete")) + '">' + this.icon("mdi:trash-can-outline") + '</button>' : ""));
      sheet.querySelector(".sh-body").scrollTop = 0;
    }
    this.paintEditor();
  }
  /* Schedule editor: Ready by / Start at, the time, Once (a date) or Repeat (weekdays), cabin temperature with a stepper and
     a cool-to-warm slider, duration, the car's own graphical seat and steering-wheel controls and the enable switch. The
     backend's ranges stay: 18–32 °C in 0.5 steps, 1 to the car's maximum minutes. */
  scheduleEditorMarkup(ed) {
    const s = ed.draft, data = this.data.precondition || {};
    const once = s.repeat === "once";
    const days = s.days || [];
    const temp = Number(s.temperature), dur = Number(s.duration);
    const max = Number(data.max_minutes) || 15;
    const tPct = ((Math.min(32, Math.max(18, temp)) - 18) / 14 * 100).toFixed(1), dPct = ((Math.min(max, Math.max(1, dur)) - 1) / Math.max(1, max - 1) * 100).toFixed(1);
    const comfort = this.comfortMarkup(s.comfort || {}, data.comfort_options);
    const seg = (field, items, cur) => '<div class="seg se-seg" role="group">' + items.map(([v, l, ic]) => '<button type="button" data-ed-set="' + field + '" data-v="' + v + '" aria-pressed="' + String(cur === v) + '">' + (ic ? this.icon(ic) : "") + escape(this.t(l)) + '</button>').join("") + '</div>';
    const ico = name => '<span class="se-ico">' + this.icon(name) + '</span>';
    const recur = once ? "" : this.recurrence({ ...s, repeat: days.length === 7 ? "daily" : "custom", days });
    return '<div class="se">'
      + '<label class="se-name"><span>' + escape(this.t("Schedule name")) + '</span><input type="text" maxlength="60" data-ed="name" value="' + escape(s.name || "") + '" placeholder="' + escape(this.t("Schedule")) + '"></label>'
      + seg("mode", [["ready_by", "Ready by", "mdi:flag-checkered"], ["start", "Start at", "mdi:play-outline"]], s.mode)
      + '<div class="se-two"><label class="se-tile">' + ico("mdi:clock-outline") + '<span><small>' + escape(this.t(s.mode === "ready_by" ? "Time (ready by)" : "Start time")) + '</small><input type="time" data-ed="time" value="' + escape(s.time || "") + '" required></span></label>'
      + '<div class="se-tile se-rep">' + ico("mdi:repeat") + seg("once", [["once", "Once"], ["repeat", "Repeat"]], once ? "once" : "repeat") + '</div></div>'
      + (once ? '<label class="se-tile">' + ico("mdi:calendar-month-outline") + '<span><small>' + escape(this.t("Date")) + '</small><input type="date" data-ed="date" value="' + escape(s.date || "") + '"></span></label>'
        : '<div class="se-days" role="group" aria-label="' + escape(this.t("Days")) + '">' + DOW.map((label, i) => '<button type="button" data-ed-day="' + i + '" aria-pressed="' + days.includes(i) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>'
          + '<p class="note se-rec">' + escape(recur || this.t("Choose at least one weekday")) + '</p>')
      + this.climateCardsMarkup(s, data, s.mode === "ready_by" ? "Preparation time" : "Duration")
      + '<div class="se-card se-on">' + ico("mdi:power") + '<strong>' + escape(this.t("Schedule enabled")) + '</strong>' + this.switchMarkup("ed-enabled", this.t("Schedule enabled"), s.enabled !== false, false) + '</div>'
      + (data.config?.scheduling_enabled === false && s.enabled !== false ? '<p class="note se-warn">' + this.icon("mdi:pause-circle-outline") + escape(this.t("Scheduled preconditioning is switched off, so this schedule will not run until it is turned on.")) + '</p>' : "")
      + (s.mode === "ready_by" ? '<p class="note">' + escape(this.t("Starts the preparation time before the ready time. The cabin may not reach the target by then.")) + '</p>' : "")
      + '</div>';
  }
  /* Cabin temperature (stepper and cool-to-warm slider), duration and the car's own comfort buttons: one set of controls
     for a schedule and for the comfort defaults. */
  climateCardsMarkup(s, data, durTitle) {
    return climateControls({
      t: (k, ...a) => this.t(k, ...a), n: (v, d) => this.n(v, d), icon: name => this.icon(name),
      temperature: Number(s.temperature), duration: Number(s.duration), maxDuration: Number(data.max_minutes) || 15, durationTitle: durTitle,
      tempAttr: 'data-ed="temperature"', durAttr: 'data-ed="duration"', stepAttr: (field, delta) => 'data-ed-step="' + field + '" data-v="' + delta + '"',
      comfort: this.comfortMarkup(s.comfort || {}, data.comfort_options), comfortNote: "(" + this.t("optional") + ")",
    });
  }
  /* Comfort defaults (Settings): what a manual Start uses and where a new schedule starts. Existing schedules keep their
     own values; nothing is sent to the car. */
  comfortDefaultsMarkup(ed) {
    const data = this.data.precondition || {}, sched = (data.config?.schedules || data.schedules || []).length;
    return '<div class="se">'
      + '<div class="banner" data-tone="info">' + this.icon("mdi:information-outline") + '<span>' + escape(this.t("Defaults only: a manual Start uses them and a new schedule starts from them. Saving sends nothing to the car and does not change existing schedules.")) + '</span></div>'
      + this.climateCardsMarkup(ed.draft, data, "Duration")
      + '<div class="ed-card cd-scope"><div class="ed-row"><span><strong>' + escape(this.t("Existing schedules")) + '</strong><small>' + escape(this.t("Each keeps its own temperature, duration and comfort functions.")) + '</small></span><span class="chip cd-count">' + escape(this.t(sched === 1 ? "{0} schedule" : "{0} schedules", sched)) + '</span></div>'
      + '<div class="ed-row"><span><strong>' + escape(this.t("Run now")) + '</strong><small>' + escape(this.t("Start and stop the climate, and see what the car reports, under Climate.")) + '</small></span>' + this.link("open:schedules", this.t("Climate"), "mdi:arrow-top-right") + '</div></div>'
      + '</div>';
  }
  /* The car's own comfort controls, drawn with the vehicle card's seat and steering-wheel icons (companion-precondition.js):
     one tap steps a level (off, 1, 2, 3, off), heating warm and ventilation cool; a seat is heated or ventilated, never both.
     The stored values are the ones the Preconditioning page writes ("heat2", "vent1", "on"). */
  comfortMarkup(c, options) {
    const svg = this.comfortIcons || {};
    return comfortControls({ options, comfort: c, t: k => this.t(k), attr: key => 'data-ed-cmf="' + key + '"', glyph: name => '<svg class="ci" viewBox="0 0 24 24" aria-hidden="true">' + (svg[name] || "") + '</svg>' });
  }


  /* Automation protection (target 19): the threshold (10–50 % in 5 % steps, "at or below"), the three policy switches,
     and the retry/verification checks kept apart under Advanced. */
  protectionMarkup(ed) {
    const b = ed.battery, a = ed.adv, soc = this.data.precondition?.battery?.soc;
    const pct = ((Number(b.min_soc) - 10) / 40 * 100).toFixed(1);
    const sw = (key, label, note, icon) => '<div class="ed-row' + (icon ? ' pr-row' : '') + '">' + (icon ? '<span class="pr-ico">' + this.icon(icon) + '</span>' : '') + '<span><strong>' + escape(label) + '</strong>' + (note ? '<small>' + escape(note) + '</small>' : '') + '</span>' + this.switchMarkup("pr:" + key, label, b[key] === true, !this.admin() || (key !== "enabled" && !b.enabled)) + '</div>';
    const num = (key, label, unit, min, max, step) => '<label class="ed-row"><span><strong>' + escape(label) + '</strong><small>' + escape(min + "–" + max + " " + unit) + '</small></span><input class="num" type="number" inputmode="numeric" data-ed="adv:' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + escape(String(a[key] ?? b[key] ?? "")) + '"' + (this.admin() ? "" : " disabled") + '></label>';
    return '<div class="ed-card ed-hero pr-hero" data-on="' + (b.enabled === true) + '">' + sw("enabled", this.t("Battery protection"), this.t("Traction battery"), "mdi:battery-heart-variant")
      + '<div class="nr-main"><div><span class="note">' + escape(this.t("Minimum level")) + '</span><b class="ed-xl">' + escape(this.n(b.min_soc, 0)) + '%</b></div><span class="w-ico">' + this.icon(b.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline") + '</span></div>'
      + '<input class="rng" type="range" min="10" max="50" step="5" data-ed="min_soc" value="' + escape(String(b.min_soc)) + '" style="--p:' + pct + '%" aria-label="' + escape(this.t("Minimum level")) + '"' + (this.admin() && b.enabled ? "" : " disabled") + '>'
      + '<p class="note">' + escape(this.t("Protection threshold, not the current battery level.") + (Number.isFinite(Number(soc)) ? " " + this.t("Last reported battery: {0}%", this.n(soc, 0)) : "")) + '</p></div>'
      + '<div class="ed-card"><h4>' + escape(this.t("Protection rules")) + '</h4>' + sw("block_start", this.t("Block START at or below minimum"), "", "mdi:play-circle-outline") + sw("auto_stop", this.t("Request STOP at minimum"), "", "mdi:stop-circle-outline") + sw("while_charging", this.t("Apply while charging"), "", "mdi:lightning-bolt-outline") + '</div>'
      + '<div class="ed-card"><button type="button" class="ed-row ed-toggle" data-act="adv-toggle" aria-expanded="' + ed.open + '"><strong>' + escape(this.t("Advanced retries and checks")) + '</strong>' + this.icon(ed.open ? "mdi:chevron-up" : "mdi:chevron-down", "sh-ico") + '</button>'
      + (ed.open ? num("max_age", this.t("Battery reading age"), "s", 300, 7200, 60) + num("max_attempts", this.t("Start attempts"), "", 1, 3, 1) + num("retry_delay", this.t("Retry delay"), "s", 10, 120, 5) + num("verify_timeout", this.t("Verification time"), "s", 30, 180, 5) : "") + '</div>';
  }
  /* Draft edits: inputs only change the draft (and repaint what depends on it); nothing is written here. */
  onEditorInput(target, final) {
    const ed = this.editor; if (!ed) return false;
    const key = target.dataset.ed; if (!key) return false;
    if (ed.kind === "plan" && (key === "pl-start" || key === "pl-end")) {
      ed.draft[key === "pl-start" ? "start" : "end"] = target.value;
      if (final) this.paintEditor(); else { const sub = this.shadowRoot.querySelector(".cc-sheet [data-pe-sub]"); if (sub) sub.textContent = this.planCtl.planSub(ed.draft); const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]'); if (apply) apply.disabled = !this.planCtl.planOk(ed.draft) || !this.planCtl.planChanged(ed.draft); }
      return true;
    }
    if (ed.kind === "charge" && key === "target") { ed.target = Number(target.value); if (final) this.paintEditor(); else this.liveGauge(ed.target, target); return true; }
    /* the range is never replaced during a drag: the same element shows the value; the draft is kept on every step and
       the editor is redrawn once the gesture ends (change) */
    if (ed.kind === "comfort" && (key === "temperature" || key === "duration")) { ed.draft[key] = Number(target.value); liveClimate(target, { t: (k, ...a) => this.t(k, ...a), n: (v, d) => this.n(v, d) }); this.applyState(); return true; }
    if (ed.kind === "schedule-edit") {
      const s = ed.draft;
      if (key === "name") s.name = target.value;
      else if (key === "time") s.time = target.value;
      else if (key === "date") s.date = target.value;
      else if (key === "temperature") s.temperature = Number(target.value);
      else if (key === "duration") s.duration = Number(target.value);
      if (key === "temperature" || key === "duration") { liveClimate(target, { t: (k, ...a) => this.t(k, ...a), n: (v, d) => this.n(v, d) }); return true; }
      if (key !== "name" && final) this.paintEditor();
      return true;
    }
    if (ed.kind === "protection") {
      if (key === "min_soc") { ed.battery.min_soc = Number(target.value); if (final) this.paintEditor(); else { const big = this.shadowRoot.querySelector(".cc-sheet .ed-xl"); if (big) big.textContent = this.n(ed.battery.min_soc, 0) + "%"; target.style.setProperty("--p", ((ed.battery.min_soc - 10) / 40 * 100).toFixed(1) + "%"); } return true; }
      if (key.startsWith("adv:")) { const name = key.slice(4), value = target.value === "" ? null : Number(target.value); if (name === "max_age") ed.battery.max_age = value; else ed.adv[name] = value; return true; }
    }
    return false;
  }
  liveGauge(value, range) {
    const box = this.shadowRoot.querySelector(".cc-sheet .ed-gauge"); if (!box) return;
    box.innerHTML = this.segRing(value);
    range.style.setProperty("--p", ((Math.min(99, Math.max(50, value)) - 50) / 49 * 100).toFixed(1) + "%");
    const val = this.shadowRoot.querySelector(".cc-sheet [data-ct-val]"); if (val) val.textContent = value > 0 ? this.n(value, 0) + "%" : this.t("Off");
    const info = this.shadowRoot.querySelector(".cc-sheet [data-ct-info]"); if (info) { const [text, tone] = this.chargeInfo(value); info.textContent = text; info.parentElement.dataset.tone = tone; }
    for (const button of this.shadowRoot.querySelectorAll('.cc-sheet [data-ed-set="target"]')) button.setAttribute("aria-pressed", String(Number(button.dataset.v) === value));
    const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]'); if (apply) apply.disabled = value === this.editor.start;
  }
  onEditorClick(button) {
    const ed = this.editor; if (!ed) return false;
    if (button.dataset.edSet) {
      const field = button.dataset.edSet, v = button.dataset.v;
      if (ed.kind === "charge") ed.target = Number(v);
      else if (ed.kind === "plan" && field === "pl-full") ed.draft.full = v === "1";
      else if (ed.kind === "schedule-edit" && field === "mode") ed.draft.mode = v;
      else if (ed.kind === "schedule-edit" && field === "once") { ed.draft.repeat = v === "once" ? "once" : "custom"; if (v !== "once" && !(ed.draft.days || []).length) ed.draft.days = [0, 1, 2, 3, 4]; }
      this.paintEditor(); return true;
    }
    if (button.dataset.edDay !== undefined) {
      const day = Number(button.dataset.edDay), days = new Set(ed.draft.days || []);
      days.has(day) ? days.delete(day) : days.add(day);
      ed.draft.days = [...days].sort((a, b) => a - b); ed.draft.repeat = "custom"; this.paintEditor(); return true;
    }
    if (button.dataset.edStep) {
      const s = ed.draft, next = Math.round((Number(s.temperature) + Number(button.dataset.v)) * 2) / 2;
      s.temperature = Math.min(32, Math.max(18, next)); this.paintEditor(); return true;
    }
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
    if (key === "ed-enabled") { ed.draft.enabled = on; return true; }
    if (key === "pl-on" && ed.kind === "plan") { ed.draft.on = on; this.paintEditor(); return true; }
    if (key === "ed-wheel") { const c = { ...(ed.draft.comfort || {}) }; if (on) c.steering_wheel = "on"; else delete c.steering_wheel; ed.draft.comfort = c; return true; }
    if (key.startsWith("pr:")) { ed.battery[key.slice(3)] = on; this.paintEditor(); return true; }
    return false;
  }
  /* The one write of each quick editor, through the existing operation; a failure keeps the sheet open with the error
     and the true stored state, and is never followed by a second write. */
  async applyEditor() {
    const ed = this.editor; if (!ed || ed.busy || !(ed?.kind === "plan" ? this.planCan() : this.admin()) || this.offline) return;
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
        if (ed.target !== ed.start) { this.page.patch({ charge_target: ed.target }); await this.page.queue; }
        this.page.status?.(this.t("Saved"), "success"); this.closeSheet(); return;
      }
      if (ed.kind === "schedule-edit") {
        const item = { ...ed.draft }; const config = this.data.precondition?.config || {};
        if (item.repeat !== "once") { const days = item.days || []; item.repeat = days.length === 7 ? "daily" : "custom"; }
        if (!this.data.precondition?.comfort_options) delete item.comfort;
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
    ed.error = ""; return true;
  }
  backToSchedules() {
    const sheet = this.shadowRoot.querySelector(".cc-sheet"); if (!sheet) return;
    this.sheetKind = "schedules"; this.parentSheet = null; this.sheetBack = null; sheet.dataset.kind = "schedules";
    { const sp = this.sheetSpec("schedules"); sheet.dataset.size = sp.size; sheet.closest(".cc-veil").dataset.size = sp.size; this.sheetHeadPlain({ title: this.t(sp.title), subtitle: this.t(sp.subtitle), icon: sp.icon }); } sheet.querySelector(".sh-foot")?.remove();
    this.editor = { kind: "schedules" }; this.paintEditor();
  }
  async toggleSchedule(id, on) {
    const config = this.data.precondition?.config || {};
    await this.savePrecondition({ schedules: (config.schedules || []).map(s => s.id === id ? { ...s, enabled: on } : s) });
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
    if (this.period === "month") { const d = new Date(cur.start); start = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); const full = new Date(d.getFullYear(), d.getMonth(), 1).getTime() - 1; end = Math.min(full, start + span); }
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
    el.innerHTML = '<div class="en en2"><div class="en-bar">'
      + '<div class="seg en-tabs" role="group" aria-label="' + escape(this.t("Energy")) + '">' + (fuelAvailable ? '<button type="button" data-eact="tab:combined" aria-pressed="' + String(tab === "combined") + '">' + this.icon("mdi:car-electric-outline") + escape(this.t("Combined")) + '</button>' : "") + '<button type="button" data-eact="tab:charging" aria-pressed="' + String(tab === "charging") + '">' + this.icon("mdi:ev-station") + escape(this.t("Charging")) + '</button>' + (fuelAvailable ? '<button type="button" data-eact="tab:fuel" aria-pressed="' + String(tab === "fuel") + '">' + this.icon("mdi:gas-station-outline") + escape(this.t("Fuel")) + '</button>' : "") + '</div>'
      + '<div class="seg en-period" role="group" aria-label="' + escape(this.t("Period")) + '">' + [["week", "Week"], ["month", "Month"], ["d30", "Last 30 days"]].map(([value, label]) => '<button type="button" data-eact="period" data-value="' + value + '" aria-pressed="' + String(this.period === value) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>'
      /* previous | label | next: three fixed columns, so the label stays centred when an arrow is disabled (Last 30 days
         has no steps: both arrows stay in place, disabled) */
      + '<div class="en-step" role="group" aria-label="' + escape(this.t("Period")) + '"><button type="button" class="en-stepb" data-eact="step" data-value="-1" aria-label="' + escape(this.t("Previous period")) + '"' + (this.period === "d30" ? " disabled" : "") + '>' + this.icon("mdi:chevron-left") + '</button><b data-en-range>' + escape(range.label) + '</b><button type="button" class="en-stepb" data-eact="step" data-value="1" aria-label="' + escape(this.t("Next period")) + '"' + (this.period !== "d30" && range.offset < 0 ? "" : " disabled") + '>' + this.icon("mdi:chevron-right") + '</button></div>'
      + '</div>' + body + '</div>';
    if (tab === "fuel") this.placeFuelEditor(el, fuel, range);
    el.scrollTop = keep; const list = el.querySelector(".en-list"); if (list) list.scrollTop = listKeep;
  }
  /* Combined (plug-in hybrid): the same period's electricity and fuel together; each keeps its own unit and editor
     (Charging and Fuel tabs). Nothing here is a new calculation: the figures are the backend's period totals. */
  combinedWorkspace(range) {
    const cost = this.combinedMetric() === "cost";
    return '<div class="en-cmb">' + this.combinedHero() + '<section class="en-card en-chart"><header><h3>' + escape(this.t(cost ? "Recorded expenses per day" : "Energy per day")) + '</h3>' + this.metricSeg("combined", cost ? "cost" : "energy", [["energy", "Energy"], ["cost", "Cost"]]) + '</header>' + (cost ? this.combinedChart(range) : this.combinedEnergyChart(range))
      + '<div class="legend">' + (cost ? '<span><i style="background:rgb(var(--pc-charge,45,212,170))"></i>' + escape(this.t("Electricity")) + '</span><span><i style="background:var(--c-paid)"></i>' + escape(this.t("Fuel")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced (not in the bars)")) + '</span>'
        : '<span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span>') + '</div></section>'
      + '<div class="en-foot"><button type="button" class="ghost" data-eact="tab:charging">' + this.icon("mdi:ev-station") + escape(this.t("Charging sessions")) + '</button><button type="button" class="ghost" data-eact="tab:fuel">' + this.icon("mdi:gas-station-outline") + escape(this.t("Refuellings")) + '</button></div></div>';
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
    if (!src) return [[this.t("Charger side"), Number(period?.charger_energy) || 0, "rgb(var(--pc-charge,45,212,170))"], [this.t("Added to the battery"), Number(period?.battery_energy) || 0, "rgb(var(--pc-neutral,148,163,184))"]];
    const colours = { charger_measured: "rgb(var(--pc-charge,45,212,170))", charger_estimated: "rgb(var(--pc-climate,96,165,250))", battery_estimated: "rgb(var(--pc-neutral,148,163,184))", battery_side: "var(--c-paid)", unknown: "var(--c-unpriced)" };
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
    const prev = state.compare?.period, change = (now, before) => { const a = Number(now), b = Number(before); if (!Number.isFinite(a) || !Number.isFinite(b)) return ""; if (b === 0) return a === 0 ? " (=)" : ""; const pct = Math.round((a - b) / b * 100); return " (" + (pct > 0 ? "+" : pct < 0 ? "−" : "") + Math.abs(pct) + "%)"; };
    const prevLabel = state.compare?.partial ? this.t("Same days last period") : this.t("Previous period");
    const kpis = period ? [
      this.kpiTile("mdi:lightning-bolt", "charge", this.t("Delivered"), escape(this.n(period.energy, 1)) + ' <small>kWh</small>', prev ? prevLabel + ": " + this.n(prev.energy, 1) + " kWh" + change(period.energy, prev.energy) : ""),
      this.kpiTile("mdi:database-outline", "finance", this.t("Charging cost"), escape(this.costValue(period)), prev ? prevLabel + ": " + this.costValue(prev) : ""),
      this.kpiTile("mdi:ev-plug-type2", "charge", this.t("Sessions"), escape(this.n(period.sessions, 0)), prev ? prevLabel + ": " + this.n(prev.sessions, 0) + change(period.sessions, prev.sessions) : ""),
      this.kpiTile("mdi:gift-outline", "ok", this.t("Free charging"), escape(period.energy ? this.n((period.free_energy / period.energy) * 100, 0) + "%" : "–"), this.t("Share of delivered energy")),
    ].join("") : '<div class="sk" style="height:72px"></div><div class="sk" style="height:72px"></div><div class="sk" style="height:72px"></div><div class="sk" style="height:72px"></div>';
    const unpricedEnergy = period ? Math.max(0, (Number(period.energy) || 0) - (Number(period.free_energy) || 0) - (Number(period.paid_energy) || 0)) : 0;
    const breakdown = period ? '<section class="en-card en-break"><header><h3>' + escape(this.t("Cost and source")) + '</h3></header>'
      + '<p class="en-sub">' + escape(this.t("Energy by price")) + '</p>' + this.shareBar([[this.t("Free"), Number(period.free_energy) || 0, "var(--c-free)"], [this.t("Paid"), Number(period.paid_energy) || 0, "var(--c-paid)"], [this.t("Not priced"), unpricedEnergy, "var(--c-unpriced)"]], "kWh")
      + '<p class="en-sub">' + escape(this.t("Energy source")) + '</p>' + this.shareBar(this.energySourceParts(period), "kWh") + (this.energySourceNote(period) ? '<p class="note en-srcnote">' + escape(this.energySourceNote(period)) + '</p>' : '')
      + '<div class="en-facts"><span><b>' + escape(this.n(period.paid_sessions || 0, 0)) + '</b>' + escape(this.t("Paid")) + '</span><span><b>' + escape(this.n(period.free_sessions || 0, 0)) + '</b>' + escape(this.t("Free")) + '</span><span><b>' + escape(this.n(period.unpriced || 0, 0)) + '</b>' + escape(this.t("Not priced")) + '</span></div>'
      + (state.complete && state.mode === "range" && state.all ? (() => { const facts = this.periodFacts(state.all); return '<p class="en-sub">' + escape(this.t("Average paid price")) + '</p><p class="en-avg" data-en-avg><b>' + escape(facts.avg === null ? "—" : this.money(facts.avg, this.currency()) + "/kWh") + '</b><small>' + escape(facts.avg === null ? this.t("No paid charge with a known price in this period") : this.t("Over {0} paid charges; free and unpriced charges are left out", facts.paidCount)) + '</small></p>'
        + (facts.byLocation.length ? '<p class="en-sub">' + escape(this.t("Energy by location")) + '</p>' + this.shareBar(facts.byLocation.map(([name, kwh], i) => [name, kwh, ["rgb(var(--pc-charge,45,212,170))", "var(--c-paid)", "rgb(var(--pc-climate,96,165,250))", "rgb(var(--pc-neutral,148,163,184))"][Math.min(i, 3)]]), "kWh") : ""); })() : "")
      + '</section>' : "";
    const table = state.view === "table" && rows.length;
    const incomplete = !state.loading && !state.error && state.complete === false;
    const list = table ? this.sessionTable(rows) : '<div class="en-list">' + (rows.length ? rows.map(row => this.sessionRow(row)).join("") : state.loading ? '<div class="sk" style="height:56px"></div><div class="sk" style="height:56px"></div>' : incomplete || state.error ? "" : '<div class="empty">' + this.icon("mdi:ev-station") + '<span>' + escape(this.t(state.location ? "No charges at this location in this period" : "No charges in this period")) + '</span></div>') + '</div>';
    const status = state.loading === "busy" && rows.length ? '<p class="note en-status" role="status">' + escape(this.t("Loading sessions…")) + '</p>'
      : incomplete ? '<div class="banner en-status" data-tone="info" role="status" data-incomplete>' + this.icon("mdi:progress-clock") + '<span>' + escape(rows.length ? this.t("Some sessions of this period are not loaded yet.") : this.t("This period is not loaded yet. Older history is read in steps.")) + '</span></div>' : "";
    return '<div class="en-kpis en-kpis2">' + kpis + '</div>'
      + '<div class="en-grid"><section class="en-card en-chart"><header><h3>' + escape(this.t(state.chargeMetric === "cost" ? "Charging cost per day" : "Energy per day")) + '</h3>' + this.metricSeg("charge", state.chargeMetric === "cost" ? "cost" : "energy", [["energy", "Energy"], ["cost", "Cost"]]) + (state.chargeMetric === "cost" ? '' : '<span class="en-key"><span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span></span>') + '</header>' + (state.chargeMetric === "cost" ? this.costChart("charging", range) : this.chargeChart(charging, range)) + '</section>'
      + breakdown
      + '<section class="en-card en-sess"><header><h3>' + escape(this.t("Sessions")) + '</h3><span class="note">' + escape(rows.length ? this.t(rows.length === 1 ? "{0} session" : "{0} sessions", rows.length) : "") + '</span><div class="seg en-view" role="group" aria-label="' + escape(this.t("View")) + '">' + [["list", "mdi:view-agenda-outline", "List"], ["table", "mdi:table", "Table"]].map(([v, icon, label]) => '<button type="button" data-eact="view" data-value="' + v + '" aria-pressed="' + String((state.view || "list") === v) + '" title="' + escape(this.t(label)) + '" aria-label="' + escape(this.t(label)) + '">' + this.icon(icon) + '</button>').join("") + '</div></header>'
      + '<div class="en-filters"><label>' + escape(this.t("Location")) + '<select class="cc-select" data-eact="location"><option value="">' + escape(this.t("All locations")) + '</option>' + locations.map(location => '<option value="' + escape(location.id) + '"' + (state.location === location.id ? " selected" : "") + '>' + escape(location.name) + '</option>').join("") + '</select></label>'
      + '<label>' + escape(this.t("Sort by")) + '<select class="cc-select" data-eact="sort">' + [["newest", "Newest first"], ["oldest", "Oldest first"], ["highest", "Highest cost"], ["lowest", "Lowest cost"]].map(([value, label]) => '<option value="' + value + '"' + (state.sort === value ? " selected" : "") + '>' + escape(this.t(label)) + '</option>').join("") + '</select></label></div>'
      + (state.error ? '<div class="err" role="alert">' + escape(this.UI?.tError?.(state.error) || state.error) + '</div>' : "")
      + (state.day != null ? (() => { const kwh = rows.reduce((sum, row) => sum + (Number(row.pricing?.energy ?? row.kwh) || 0), 0), unknown = rows.some(row => row.pricing?.free !== true && (row.pricing?.cost === null || row.pricing?.cost === undefined)), cost = rows.reduce((sum, row) => sum + (Number(row.pricing?.cost) || 0), 0);
          return '<div class="en-day" data-en-day><span><b>' + escape(this.dateTime(state.day)) + '</b><small>' + escape(this.t(rows.length === 1 ? "{0} session" : "{0} sessions", rows.length) + " · " + this.n(kwh, 1) + " kWh · " + (!rows.length ? "—" : unknown ? (cost ? "≥ " + this.money(cost, this.currency()) : this.t("Not priced")) : cost ? this.money(cost, this.currency()) : this.t("Free charging"))) + '</small></span><button type="button" class="ghost" data-eact="day-clear">' + escape(this.t("Show the whole period")) + '</button></div>'; })() : "")
      + status + list
      + (state.more ? '<div class="acts"><button type="button" class="ghost" data-eact="more"' + (state.loading ? " disabled" : "") + '>' + escape(this.t(incomplete ? "Continue loading" : "Load more")) + '</button></div>' : "")
      + '<div class="en-foot"><button type="button" class="ghost" data-act="open:sessions">' + this.icon("mdi:view-grid-outline") + escape(this.t("All sessions")) + '</button><button type="button" class="ghost" data-act="open:battery-history">' + this.icon("mdi:chart-line") + escape(this.t("Battery history")) + '</button><button type="button" class="ghost" data-act="open:tariffs">'  + this.icon("mdi:map-marker-outline") + escape(this.t("Locations and prices")) + '</button><button type="button" class="ghost" data-act="open:data">' + this.icon("mdi:delete-restore") + escape(this.t("Deleted charges")) + '</button></div></section></div>';
  }
  /* The same sessions as a table (date, location, type, energy, source, cost); a row opens the same details. */
  sessionTable(rows) {
    const head = ["Date", "Location", "Type", "Energy", "Source", "Cost"].map(label => '<th scope="col">' + escape(this.t(label)) + '</th>').join("");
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
      + '<section class="en-card sd-facts">' + fact(this.t("Location"), row.assignment?.profile?.name || this.t("No location")) + fact(this.t("Start"), this.timeText(start)) + fact(this.t("End"), end ? this.timeText(end) : "")
      /* battery levels the charging engine recorded at the start and end of this charge; unknown when not recorded */
      + fact(this.t("Battery at start"), Number.isFinite(Number(row.from)) && row.from !== null ? this.n(row.from, 0) + " %" : this.t("Unknown")) + fact(this.t("Battery at end"), Number.isFinite(Number(row.to)) && row.to !== null ? this.n(row.to, 0) + " %" : this.t("Unknown"))
      + fact(this.t("Charge type"), type) + fact(this.t("Energy source"), this.energySourceLabel(this.energyClass(pricing, row.kwh), false, pricing)) + '</section>'
      + (this.admin() && !row.live ? '<div class="sd-acts"><button type="button" class="ghost sd-del" data-eact="sdelete">' + this.icon("mdi:delete-outline") + escape(this.t("Delete charge")) + '</button><button type="button" class="btn1 sd-edit" data-eact="sedit">' + this.icon("mdi:pencil-outline") + escape(this.t("Edit price and location")) + '</button></div>' : '') + '</div>';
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
    this.sheetHead({ title: this.t("Edit price and location"), subtitle: this.dateTime(Number(row.s)) + " · " + this.timeText(Number(row.s)), icon: "mdi:map-marker-outline", back });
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
    try { const expenses = await this.req("expenses_get", { start_time: range.start_time, end_time: range.end_time }); if (expenses) this.data.expenses = expenses; }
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
      const [module, data] = await Promise.all([import("./charging-curve.js?v=2.1.1&rev=20261208-07"), this.req("session_curve", { session_id: row.id })]);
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
    const currency = this.currency();
    const summary = fuel?.summary;
    const rows = (fuel?.rows || []).filter(row => row && !row.deleted && row.status !== "dismissed" && Number(row.t ?? row.time) >= range.start && Number(row.t ?? row.time) <= range.end).sort((a, b) => (b.t ?? b.time) - (a.t ?? a.time));
    /* one empty state when nothing was refuelled in the period, instead of empty tiles, an empty chart and an empty list */
    if (fuel && !rows.length) return '<div class="en-empty">' + this.icon("mdi:gas-station-outline") + '<strong>' + escape(this.t("No refuelling in this period")) + '</strong><span>' + escape(this.t("Fuel bought, not fuel consumed. Companion never guesses a missing price.")) + '</span></div>' + this.fuelEditorHost();
    const priced = rows.filter(row => row.total !== null && row.total !== undefined).length;
    return '<div class="en-kpis en-kpis2">' + (summary ? [this.kpiTile("mdi:gas-station-outline", "neutral", this.t("Litres refuelled"), escape(this.n(summary.litres, 1)) + ' <small>L</small>'), this.kpiTile("mdi:database-outline", "finance", this.t("Fuel expenses"), escape(this.isAmount(summary.cost) ? this.money(summary.cost, currency) : "—")), this.kpiTile("mdi:counter", "neutral", this.t("Refuellings"), escape(this.n(summary.count, 0))), this.kpiTile("mdi:tag-outline", "finance", this.t("Average price"), escape(this.isAmount(summary.average_price) ? this.money(summary.average_price, currency) : "—"))].join("") : "") + '</div>'
      + '<div class="en-grid"><section class="en-card en-chart"><header><h3>' + escape(this.t(this.energy?.fuelMetric === "cost" ? "Fuel expenses per day" : "Litres per day")) + '</h3>' + this.metricSeg("fuel", this.energy?.fuelMetric === "cost" ? "cost" : "quantity", [["quantity", "Quantity"], ["cost", "Cost"]]) + '</header>' + (this.energy?.fuelMetric === "cost" ? this.costChart("fuel", range) : this.fuelChart(fuel, range)) + '<p class="note">' + escape(this.t("Fuel bought, not fuel consumed. Companion never guesses a missing price.")) + '</p></section>'
      + '<section class="en-card en-break"><header><h3>' + escape(this.t("Prices")) + '</h3></header>' + this.shareBar([[this.t("Priced"), priced, "var(--c-paid)"], [this.t("Not priced"), rows.length - priced, "var(--c-unpriced)"]], "") + '</section>'
      + this.fuelEditorHost() + '</div>';
  }

  /* Refuellings: the card's own fuel history editor (window.__DEEPAL_COMPANION_FUEL.mountHistory, the same component as
     the Classic Sessions page) lists, adds, edits, dismisses, deletes and restores the period's refuellings with its own
     validation and refuel_* requests. The CC only hands it the period's refuel_list snapshot and a reload that rereads
     that list, so the Fuel tiles, the Overview's Total expenses and the editor follow every save. */
  fuelEditorHost() {
    return window.__DEEPAL_COMPANION_FUEL?.mountHistory ? '<section class="en-card en-sess en-fuel-ed"><div data-fuel-host></div></section>' : "";
  }
  fuelEditorOpen() { return !!this.fuelMount?.inner.querySelector(".fh-edit"); }
  placeFuelEditor(el, fuel, range) {
    const FU = window.__DEEPAL_COMPANION_FUEL, spot = el.querySelector("[data-fuel-host]");
    if (!spot || !FU?.mountHistory || !fuel || fuel.error || fuel.available === false) return;
    if (!this.fuelMount) {
      const host = document.createElement("div"); host.className = "en-fuel-host";
      const root = this.healthShadow(host), inner = document.createElement("div"); root.append(inner);
      const style = document.createElement("style"); /* the layout the Classic Sessions page gives the same component (energy.js .enpanel rules), on the sheet's own surface */
      style.textContent = ":host{background:transparent!important}.fh-hd{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px}.fh-hd b{font-size:15px;font-weight:700}.fh-hd small{font-size:12px;color:var(--ds-fg2)}.fh-hd .fh-pend{margin-left:auto}.fh-acts{display:flex;gap:8px}.fh-acts>button{flex:1 1 0;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}.fh-acts .i{--is:16px;width:16px;height:16px}";
      root.append(style);
      const cc = this, hass = () => Object.assign(Object.create(cc.hass || {}), { companionRequest: (op, data) => cc.req(op, data) });
      this.fuelMount = { host, inner, card: { get _hass() { return hass(); }, get _rawHass() { return cc.hass; }, get _companion() { return cc.owner?.(); } } };
    }
    const mount = this.fuelMount;
    spot.replaceWith(mount.host);
    const rows = (fuel.rows || []).filter(row => row && !row.deleted && row.status !== "dismissed" && Number(row.t ?? row.time) >= range.start && Number(row.t ?? row.time) <= range.end).sort((a, b) => (b.t ?? b.time) - (a.t ?? a.time));
    FU.mountHistory(mount.inner, mount.card, { data: { ...fuel, rows }, host: mount.inner, reload: () => this.reloadFuel() });
  }
  /* after a refuelling save: one refuel_list read for the same period, then the Overview (Total expenses) and the Fuel
     workspace repaint with the period, tab and scroll kept */
  async reloadFuel() {
    const range = this.periodRange(), mine = this.fuelGen = (this.fuelGen || 0) + 1;
    try {
      const fresh = await this.req("refuel_list", { start_time: range.start_time, end_time: range.end_time });
      if (mine !== this.fuelGen || this.destroyed) return;
      this.data.fuel = fresh; delete this.errors.fuel;
      try { const expenses = await this.req("expenses_get", { start_time: range.start_time, end_time: range.end_time }); if (mine === this.fuelGen && expenses) this.data.expenses = expenses; } catch (_) { /* the expenses keep their last value */ }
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
    /* in the Energy workspace a day also marks its charges in the list beside the chart */
    const list = mark.closest(".cc-sheet")?.querySelector(".en-list");
    if (list) {
      let first = null;
      for (const row of list.querySelectorAll(".en-row")) { const on = row.dataset.day === mark.dataset.day; row.toggleAttribute("data-day-sel", on); if (on && !first) first = row; }
      first?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }
  onClick(event) {
    const mark = event.target.closest?.(".c-bar[data-tip]");
    if (mark) { this.showTip(mark); if (mark.closest(".cc-sheet .en-chart") && this.energy) this.selectDay(mark.dataset.day); return; }
    const veil = event.target.closest(".cc-veil");
    if (veil && event.target === veil) { this.closeSheet(false, false, true); return; }
    const edButton = event.target.closest("[data-ed-set],[data-ed-day],[data-ed-step],[data-ed-comfort],[data-ed-cmf]");
    if (edButton && !edButton.disabled && this.onEditorClick(edButton)) return;
    const energyButton = event.target.closest("[data-eact]");
    if (energyButton && energyButton.tagName !== "SELECT") { this.onEnergy(energyButton); return; }
    const button = event.target.closest("[data-act]");
    if (!button) return;
    const action = button.dataset.act || "";
    try {
      if (action === "add-dashboard") { import("./companion-dashboard.js?v=2.1.1&rev=20261208-07").then(module => module.showDashboardAdd(this.page)).catch(error => this.page.status?.(error?.message || String(error), "error")); return; }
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
      if (action === "adv-toggle") { if (this.editor) { this.editor.open = !this.editor.open; this.paintEditor(); } return; }
      if (action.startsWith("retry:")) {
        const key = action.slice(6);
        if (key === "charging" || key === "fuel" || key === "expenses") { this.load(); return; }
        this.req(key === "charger" ? "charger_limit_get" : key === "precondition" ? "precondition_get" : key === "activity" ? "car_log_get" : key === "maintenance" ? "maintenance_get" : "health_get", key === "activity" ? { range: "7", limit: 5 } : {})
          .then(value => { this.data[key] = value; delete this.errors[key]; this.paint(); })
          .catch(error => { this.errors[key] = error?.message || String(error); this.paint(); });
        return;
      }
      if (action.startsWith("period:")) { const value = action.slice(7); if (value === this.period) return; this.period = value; this.paint(); this.load({ silent: false }); return; }
      if (action.startsWith("energy:")) { this.setEnergyView(action.slice(7)); this.paint(); return; }
      if (action.startsWith("open:")) { this.open(action.slice(5)).catch(error => this.page.status?.(error?.message || String(error), "error")); return; }
    } catch (error) { this.page.status?.(error?.message || String(error), "error"); }
  }
  onEnergy(control) {
    const act = control.dataset.eact || "";
    const state = this.energy; if (!state) return;
    if (act === "session") { this.openSession(control.dataset.start); return; }
    if (act === "sedit") { this.editSession(state.detail); return; }
    if (act === "sdelete") { this.deleteSession(state.detail); return; }
    if (act.startsWith("tab:")) { state.tab = act.slice(4); this.paintEnergy(); return; }
    if (act === "metric" && control.dataset.which === "combined") { this.setCombinedMetric(control.dataset.value); this.paintEnergy(); return; }
    if (act === "metric") { state[control.dataset.which === "fuel" ? "fuelMetric" : "chargeMetric"] = control.dataset.value === "cost" ? "cost" : control.dataset.which === "fuel" ? "quantity" : "energy"; this.paintEnergy(); return; }
    if (act === "more") { this.loadSessions(true); return; }
    if (act === "day-clear") { state.day = null; this.paintEnergy(); return; }
    if (act === "view") { state.view = control.dataset.value === "table" ? "table" : "list"; this.paintEnergy(); return; }
    if (act === "step") {
      const next = Math.min(0, (Number(this.periodOffset) || 0) + Number(control.dataset.value || 0));
      if (next === (Number(this.periodOffset) || 0)) return;
      this.periodOffset = next;
      state.rows = []; state.next = null; state.more = false; state.loading = true;
      this.paintEnergy(); this.load({ silent: true }); this.loadSessions(); return;
    }
    const value = control.dataset.value || control.value;
    if (act === "period") {
      if (value === this.period) return;
      this.period = value; this.periodOffset = 0;
      /* "busy" is the in-flight marker loadSessions itself sets; anything else would block the reload */
      state.rows = []; state.next = null; state.more = false; state.loading = true;
      this.paintEnergy(); this.paint();
      this.load({ silent: true }); this.loadSessions(); return;
    }
    if (act === "location" || act === "sort") {
      if (value === state[act]) return; state[act] = value;
      /* the full period is already here: filter and sort it in place, keeping the scroll */
      if (state.mode === "range" && state.all && state.loading !== "busy") { state.rows = this.sortSessions(this.locationSessions(state.all, state.location), state.sort); this.paintEnergy(); return; }
      this.loadSessions(); return;
    }
  }
  async onChange(event) {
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
        if (key === "sched-master") { await this.savePrecondition({ scheduling_enabled: on }); if (this.editor?.kind === "schedules") this.paintEditor(); }
        else if (key.startsWith("sched:")) await this.toggleSchedule(key.slice(6), on);
        else await this.saveNotifications(key, on);
      } finally { target.disabled = false; }
    }
  }
  onKey(event) {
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
      this.closeSheet(false, false, true); return;
    }
    if (event.key !== "Tab") return;
    const veil = this.shadowRoot.querySelector(".cc-veil"); if (!veil) return;
    const items = [...veil.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(node => !node.disabled && node.getClientRects().length);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = this.shadowRoot.activeElement;
    if (event.shiftKey && (active === first || !veil.contains(active))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !veil.contains(active))) { event.preventDefault(); first.focus(); }
  }
  async saveNotifications(key, on) {
    const source = this.data.notifications;
    if (!source?.value || this.saving.notifications) return;
    const value = structuredClone(source.value);
    if (key === "notif-master") value.enabled = on;
    else if (key === "live-charging") value.live_charging = { ...(value.live_charging || {}), enabled: on };
    else if (key === "live-climate") value.live_climate = { ...(value.live_climate || {}), enabled: on };
    else if (key === "live-open") value.live_open = { ...(value.live_open || {}), enabled: on };
    else if (key.startsWith("rule:")) {
      /* One rule, the same way the Alert Center compiles it: the stored preference (ui.events[id].on) and the compiled
         rule's enabled flag, which also needs a phone. Never a whole category, never while notifications are off. */
      const id = key.slice(5);
      if (!value.enabled) return;
      const devices = this.phones(value).length;
      const rule = (value.rules || []).find(item => (item.preset || item.id) === id);
      if (!rule || !devices) return;
      value.ui = { ...(value.ui || {}), events: { ...(value.ui?.events || {}), [id]: { ...(value.ui?.events?.[id] || {}), on } } };
      value.rules = value.rules.map(item => (item.preset || item.id) === id ? { ...item, enabled: on && devices > 0 } : item);
    }
    this.saving.notifications = true; delete this.notices.notifications; this.paint();
    try {
      const result = await this.req("notifications_set", { value, expected: source.value });
      this.data.notifications = { ...source, value: result.value };
      if (result.merged) { this.page.status?.(this.t("Saved and combined with changes made elsewhere."), "success"); await this.load({ silent: true }); }
      else this.page.status?.(this.t("Saved"), "success");
    } catch (error) {
      const text = this.UI?.tError?.(error?.message) || error?.message || String(error);
      this.notices.notifications = text; this.page.status?.(text, "error");
    } finally { this.saving.notifications = false; this.paint(); }
  }
  async savePrecondition(patch) {
    if (!this.admin() || this.saving.precondition) return;
    this.saving.precondition = true; this.paint();
    try {
      await this.req("precondition_set", { value: patch });
      const fresh = await this.req("precondition_get", {});
      this.data.precondition = fresh; this.page.status?.(this.t("Saved"), "success");
    } catch (error) { this.page.status?.(this.UI?.tError?.(error?.message) || error?.message || String(error), "error"); }
    finally { this.saving.precondition = false; this.paint(); }
  }
}

if (!customElements.get("deepal-companion-control-center")) customElements.define("deepal-companion-control-center", ControlCenter);

/* Mounted by the panel for the #control-center route; the returned handle keeps the panel's save guards working. */
export function mountControlCenter(panel, stage) {
  const center = document.createElement("deepal-companion-control-center");
  center.panel = panel;
  stage.append(center);
  const handle = center.mountControlCenter();
  return { ...handle, get destroyed() { return !!center.destroyed; }, openRoute(route) { center.openRoute(route); }, destroy() { center.destroy(); center.remove(); } };
}
