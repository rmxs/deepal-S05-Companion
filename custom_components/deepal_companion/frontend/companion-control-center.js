/* Control Center (additive): one single-page dashboard on top of the existing Companion panel.
   Two primary destinations only (Overview, Settings). Every editor is opened through the shared overlay host and mounts the
   canonical existing page module (notifications, preconditioning, charger limit, maintenance, car log, health), so a setting is
   read and saved by exactly one controller. The legacy panel, its tabs, routes and default landing page are untouched; the
   Control Center is one extra route (#control-center) with a return path to the legacy panel.
   Widget figures come from the existing backend operations; nothing is priced, aggregated over currencies or rounded here. */
import { preconditionStatus as canonicalPreconditionStatus } from "./companion-precondition.js";
import { carLogGroup } from "./companion-car-log.js";
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const DAY = 86400000;
/* Keep in step with source/colour-tokens.json (the card's single colour source; dark and light shades). */
const ACCENTS = {
  green: [[52, 211, 153], [52, 211, 153]], blue: [[0, 145, 255], [0, 92, 190]], violet: [[160, 105, 255], [105, 35, 210]],
  amber: [[255, 191, 0], [200, 120, 0]], rose: [[255, 50, 125], [205, 15, 95]], cyan: [[0, 200, 235], [0, 115, 140]],
  lime: [[130, 225, 0], [95, 155, 0]], coral: [[255, 99, 71], [205, 65, 40]], orange: [[255, 145, 0], [200, 100, 0]],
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
:host{display:block;color:var(--primary-text-color);color-scheme:var(--deepal-scheme,dark)}
/* The accent is the Companion accent (--ds-ac, set on this element by the panel's palette or by build()); it drives the
   gauge, the switches, the call-to-action buttons and the selected states, never a fixed green. */
:host{--cc-ac-rgb:var(--ds-ac,52,211,153);--cc-ac:rgb(var(--cc-ac-rgb));--cc-ink:var(--cp-ink,#101512);--cc-track:var(--cp-track,color-mix(in srgb,var(--primary-text-color,#fff) 22%,transparent));--cc-line:var(--cp-off-line,var(--divider-color))}
.cc{--pad:16px;--gap:12px;--wpad:14px;--wr:16px;max-width:1600px;margin:0 auto;padding:0 0 28px;font-size:14px}
.cc *{box-sizing:border-box}
.cc h2,.cc h3,.cc h4,.cc p{margin:0}
.cc button{font:inherit;color:inherit;cursor:pointer;touch-action:manipulation}
.cc :focus-visible{outline:2px solid var(--cc-ac);outline-offset:2px;border-radius:10px}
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
.cc-grid{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:var(--gap)}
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
.ccsw input:checked+.sw{background:var(--cc-ac);box-shadow:none}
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
.cc-sheet[data-size=full]{width:min(1420px,100%);height:min(92dvh,1040px)}
.cc-sheet .sh{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--divider-color);flex:none}
.cc-sheet .sh h2{flex:1;min-width:0;font-size:15.5px;font-weight:700;overflow-wrap:anywhere}
.cc-sheet .x{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:11px;border:1px solid var(--divider-color);background:transparent}
.cc-sheet .x svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.cc-sheet .sh-body{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:14px}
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
.lnk{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;padding:6px 2px;min-height:40px;font-size:13px;font-weight:650;color:var(--cc-ac);border-radius:8px}
.lnk ha-icon{--mdc-icon-size:17px}
.lnk:hover span{text-decoration:underline;text-underline-offset:3px}
.lnk-quiet{color:var(--secondary-text-color);font-weight:550}
.lnk-quiet ha-icon{color:var(--cc-ac)}
.cc .lnk{color:var(--cc-ac)}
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
.wd span{display:grid;place-items:center;height:28px;border-radius:8px;font-size:11.5px;font-weight:700;color:var(--secondary-text-color);background:var(--cc-soft)}
.wd span[data-on=true]{background:rgba(var(--ds-info,121,173,255),.32);color:var(--primary-text-color)}
.clock{flex:none;width:64px;height:64px}
.clock>circle:first-child{fill:rgba(var(--ds-info,121,173,255),.1);stroke:rgba(var(--ds-info,121,173,255),.35);stroke-width:1}
.clock .ck-t line{stroke:var(--secondary-text-color);stroke-width:1.2;stroke-linecap:round}
.clock .ck-h,.clock .ck-m{stroke:var(--primary-text-color);stroke-linecap:round}
.clock .ck-h{stroke-width:2.4}.clock .ck-m{stroke-width:1.6}
.clock .ck-c{fill:rgb(var(--ds-info,121,173,255))}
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
.qa-top>ha-icon{--mdc-icon-size:19px;color:var(--secondary-text-color)}
.qa[data-on=true] .qa-top>ha-icon{color:var(--cc-ac)}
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
  .dock{display:grid;grid-template-columns:1fr 1fr;gap:6px;position:fixed;left:0;right:0;bottom:0;z-index:40;margin:0;padding:6px 10px calc(6px + var(--safe-bottom));border:0;border-top:1px solid var(--divider-color);border-radius:0;background:var(--card-background-color);box-shadow:0 -6px 18px rgba(0,0,0,.18)}
  .dock button{display:grid;place-items:center;gap:2px;border:0;background:transparent;min-height:52px;border-radius:14px;font-size:11px;font-weight:600;color:var(--secondary-text-color)}
  .dock button ha-icon{--mdc-icon-size:21px}
  .dock button[aria-pressed=true]{color:var(--cc-ac)}
  .chip-health{padding:6px 10px;min-height:36px}
  .chip-health span{font-size:12px}
  .chip-health .hc-l{display:none}
  .cc-actions{flex-wrap:nowrap}
  .dock button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.15)}
}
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
  .cc-sheet[data-size=full],.cc-sheet[data-size=wide]{height:100dvh;max-height:100dvh;border-radius:0}
  .cc-sheet[data-size=wide] .sh{padding-top:calc(12px + var(--safe-top))}
}
/* ===== Quick editors ===== */
.cc-sheet .sh-body{display:grid;align-content:start;gap:12px}
.cc-sheet .x.back svg{stroke-width:2.2}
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
.fld input{box-sizing:border-box;width:100%;min-width:0;min-height:48px;padding:10px 14px;border-radius:13px;border:1px solid var(--cc-line);background:var(--cc-soft);color:var(--primary-text-color);font:inherit;font-size:16px;color-scheme:inherit}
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
@container cc (max-width:999px){.cat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container cc (max-width:719px){.cat-grid{grid-template-columns:1fr;gap:8px}.cat{min-height:64px!important;padding:12px 14px!important}.qchips{display:grid;grid-template-columns:1fr 1fr}.qchip{justify-content:flex-start}}
`;

const loaderHtml = () => (window.__DEEPAL_COMPANION_UI?.loaderHtml?.("trunk") || "") + "";

class ControlCenter extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.data = {}; this.errors = {}; this.notices = {}; this.saving = {};
    this.view = "overview"; this.energyMode = "charging"; this.period = "month";
    this.built = false; this.sheetOpen = false; this.sheetHandle = null; this.generation = 0; this.destroyed = false;
  }
  set panel(value) { this.page = value; if (this.isConnected) this.build(); }
  get panel() { return this.page; }
  get hass() { return this.page?._hass; }
  get UI() { return window.__DEEPAL_COMPANION_UI; }
  t(key, ...args) { return this.page ? this.page.t(key, ...args) : key; }
  admin() { return !!this.hass?.user?.is_admin; }
  dark() { return this.hass?.themes?.darkMode !== false; }
  owner() { return { ...(this.page?.selected || {}) }; }
  connectedCallback() {
    this.build();
    if (!this.resizer && typeof ResizeObserver === "function") {
      this.resizer = new ResizeObserver(() => { const narrow = this.narrow(); if (this.lastNarrow !== undefined && narrow !== this.lastNarrow && this.view === "overview") this.paint(); this.lastNarrow = narrow; });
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
  build() {
    if (this.built || this.destroyed || !this.page) return;
    this.built = true;
    this.style.setProperty("--ds-ac", this.accent());
    this.shadowRoot.innerHTML = '<style>' + STYLE + '</style><div class="cc"><header class="cc-head">' + this.headMarkup()
      + '</header><main class="cc-body" tabindex="-1"></main></div><div class="cc-veil" hidden></div>'
      + '<nav class="dock" aria-label="' + escape(this.t("Control Center")) + '">'
      + '<button type="button" data-act="view:overview" data-view="overview"><ha-icon icon="mdi:view-grid-outline" aria-hidden="true"></ha-icon>' + escape(this.t("Overview")) + '</button>'
      + '<button type="button" data-act="view:settings" data-view="settings"><ha-icon icon="mdi:cog-outline" aria-hidden="true"></ha-icon>' + escape(this.t("Settings")) + '</button></nav>';
    this.shadowRoot.addEventListener("click", event => this.onClick(event));
    this.shadowRoot.addEventListener("change", event => this.onChange(event));
    this.shadowRoot.addEventListener("input", event => { if (event.target.dataset?.ed) this.onEditorInput(event.target, false); });
    this.shadowRoot.addEventListener("keydown", event => this.onKey(event));
    this.shadowRoot.addEventListener("focusin", event => { const mark = event.target.closest?.(".c-bar[data-tip]"); if (mark) this.showTip(mark); });
    this.paint();
    this.load();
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
      + '<button type="button" class="chip-health" data-health data-act="open:diagnostics" aria-label="' + escape(this.t("Health")) + '" data-tone="off"><ha-icon icon="mdi:heart-pulse" aria-hidden="true"></ha-icon><span>' + escape(this.t("Health")) + '</span></button>'
      + '<div class="cc-tabs" role="tablist"><button type="button" role="tab" data-act="view:overview" data-view="overview">' + escape(this.t("Overview")) + '</button><button type="button" role="tab" data-act="view:settings" data-view="settings">' + escape(this.t("Settings")) + '</button></div>'
      + '<button type="button" class="ghost" data-act="legacy" title="' + escape(this.t("Return to the classic panel")) + '"><ha-icon icon="mdi:arrow-left" aria-hidden="true"></ha-icon><span>' + escape(this.t("Classic panel")) + '</span></button>'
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
    const button = this.shadowRoot.querySelector("[data-health]");
    if (!button) return;
    const health = this.data.health;
    if (!health) { button.dataset.tone = "off"; button.querySelector("span").textContent = this.t("Health"); button.title = ""; return; }
    const counts = health.counts || {}; const total = (health.checks || []).length || (counts.ok || 0) + (counts.warning || 0) + (counts.error || 0) + (counts.info || 0);
    const bad = Number(counts.error || 0), warn = Number(counts.warning || 0);
    button.dataset.tone = bad ? "bad" : warn ? "warn" : total ? "ok" : "off";
    button.querySelector("ha-icon").setAttribute("icon", bad ? "mdi:alert-circle-outline" : warn ? "mdi:alert-outline" : "mdi:check-circle-outline");
    const text = bad ? this.t("{0} problems", bad) : warn ? this.t("{0} warnings", warn) : total ? this.t("Healthy") : this.t("Not checked");
    /* label and count are separate, so a phone can show the count alone */
    const count = total && !bad && !warn ? this.n(health.counts?.ok || 0, 0) + "/" + this.n(total, 0) : "";
    button.querySelector("span").outerHTML = '<span><span class="hc-l">' + escape(text) + (count ? " · " : "") + '</span>' + escape(count) + '</span>';
    if (!count) button.querySelector(".hc-l").classList.remove("hc-l");
    button.title = this.t("Open diagnostics");
    button.setAttribute("aria-label", this.t("Health") + ": " + button.textContent);
  }
  paint() {
    if (this.destroyed) return;
    this.style.setProperty("--ds-ac", this.accent()); /* the Companion accent follows the selected theme colour, never a fixed green */
    this.paintHead();
    for (const button of this.shadowRoot.querySelectorAll("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === this.view));
    const body = this.shadowRoot.querySelector(".cc-body");
    if (!body) return;
    const focused = this.shadowRoot.activeElement?.dataset?.focusKey || null;
    body.innerHTML = this.view === "settings" ? this.settingsMarkup() : this.overviewMarkup();
    if (focused) { const again = this.shadowRoot.querySelector('[data-focus-key="' + focused + '"]'); again?.focus?.({ preventScroll: true }); }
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
  periodRange() {
    const now = Date.now();
    if (this.period === "month") {
      const d = new Date(now); const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
      return { start, end: now, start_time: new Date(start).toISOString(), end_time: new Date(now).toISOString(), label: this.t("This month") };
    }
    return { start: now - 29 * DAY, end: now, start_time: new Date(now - 29 * DAY).toISOString(), end_time: new Date(now).toISOString(), label: this.t("Last 30 days") };
  }
  req(op, data) { return this.page.request(op, data || {}, this.owner()); }
  async load(options = {}) {
    if (!this.page?.selected?.vehicle_id || this.destroyed) return;
    const mine = this.generation = (this.generation || 0) + 1;
    const range = this.periodRange();
    this.loading = true;
    if (!options.silent) this.paint();
    const jobs = {
      health: () => this.req("health_get", {}),
      charging: () => this.req("charging_dashboard", { start_time: range.start_time, end_time: range.end_time }),
      notifications: () => this.req("notifications_get", {}),
      precondition: () => this.req("precondition_get", {}),
      charger: () => this.req("charger_limit_get", {}),
      plan: () => this.req("plan_debug_get", {}),
      activity: () => this.req("car_log_get", { range: "7", limit: 40 }), /* bounded: enough rows to group the newest five sessions */
      maintenance: () => this.req("maintenance_get", {}),
      fuel: () => this.req("refuel_list", { start_time: range.start_time, end_time: range.end_time }),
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
  destroy() {
    this.resizer?.disconnect(); this.resizer = null;
    this.destroyed = true; this.generation = (this.generation || 0) + 1;
    if (this.sheetOpen) this.closeSheet(true);
    this.sheetHandle = null;
  }
  mountControlCenter() {
    return {
      busy: false, dirty: false,
      flush: async () => {},
      refresh: () => this.refresh(),
      destroy: () => this.destroy(),
    };
  }

  /* ---------- overview ---------- */
  /* Asymmetric bento: a compact fact strip, the analytical widget beside the operational one, three distinct widget
     families, then one horizontal service band. Grid placement lives in CSS (container queries), never inline. */
  widgets() {
    return '<div class="cc-grid">' + this.kpiMarkup() + this.energyMarkup() + this.preMarkup() + this.chargeMarkup() + this.notifyMarkup() + this.activityMarkup() + this.maintMarkup() + '</div>';
  }
  buildBody() { return this.widgets(); }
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
    const tile = (key, icon, label, value, note, action, chip, toneAttr) => '<button type="button" class="kpi" data-k="' + key + '" data-act="' + action + '" data-state="' + (value === null ? "empty" : "ready") + '"' + (toneAttr ? ' data-tone="' + toneAttr + '"' : '') + '>'
      + '<span class="kpi-ico">' + this.icon(icon) + '</span><span class="kpi-main"><span class="kpi-top">' + escape(label) + '</span><b>' + (value === null ? this.skeleton("70%") : escape(value)) + '</b>' + (note ? '<small>' + escape(note) + '</small>' : '') + '</span>' + (chip || '') + '</button>';
    return '<div class="kpis' + (hasFuel ? '' : ' one') + '">'
      + (hasFuel ? tile("fuel", "mdi:gas-station-outline", this.t("Fuel expenses") + " · " + range.label, fuelValue, fuelNote, "open:fuel", "", summary?.unpriced_count ? "warn" : "") : "")
      + tile("service", "mdi:wrench-outline", this.t("Next service"), serviceValue, service?.name && status !== "ok" ? this.t(service.name) : "", "open:maintenance", status ? '<span class="chip" data-tone="' + tone + '">' + escape(this.t(STATUS_TEXT[status] || status)) + '</span>' : "", tone === "bad" || tone === "warn" ? tone : "")
      + '</div>';
  }

  /* ---------- Energy Insights ---------- */
  energyMarkup() {
    const range = this.periodRange();
    const fuelAvailable = this.data.fuel?.available !== false;
    const mode = fuelAvailable && this.energyMode === "fuel" ? "fuel" : "charging";
    const charging = this.data.charging, fuel = this.data.fuel;
    const period = charging?.period || null;
    const seg = (group, items, current, attr) => '<div class="seg" role="group" aria-label="' + escape(group) + '">' + items.map(([value, label]) => '<button type="button" data-act="' + attr + ':' + value + '" aria-pressed="' + String(current === value) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>';
    const legend = mode === "fuel"
      ? (fuel?.summary?.count ? '<span><i style="background:rgb(var(--ds-info,121,173,255))"></i>' + escape(this.t("Litres refuelled")) + '</span>' : "")
      : '<span><i class="k-free"></i>' + escape(this.t("Free")) + '</span><span><i class="k-paid"></i>' + escape(this.t("Paid")) + '</span><span><i class="k-unpriced"></i>' + escape(this.t("Not priced")) + '</span>';
    const provenance = mode === "charging" && period?.battery_estimated ? this.t(period.battery_estimated === 1 ? "{0} charge uses estimated battery energy" : "{0} charges use estimated battery energy", period.battery_estimated)
      : mode === "charging" && period?.sessions ? this.t("Measured by the charger") : "";
    return '<section class="w w-energy">'
      + this.head(mode === "fuel" ? "mdi:gas-station-outline" : "mdi:lightning-bolt-outline", this.t("Energy Insights"), this.rangeLabel(range), this.link("open:" + (mode === "fuel" ? "fuel" : "energy"), this.t("Explore")))
      + '<div class="en-ctl">' + (fuelAvailable ? seg(this.t("Energy"), [["charging", "Charging"], ["fuel", "Fuel"]], mode, "energy") : '<span></span>')
      + seg(this.t("Period"), [["month", "This month"], ["d30", "30 days"]], this.period, "period") + '</div>'
      + this.errorMarkup(mode === "fuel" ? "fuel" : "charging")
      + (mode === "fuel" ? this.fuelHero(fuel) : this.chargeHero(charging, period))
      + (mode === "fuel" ? this.fuelChart(fuel, range) : this.chargeChart(charging, range))
      + '<div class="en-legend"><div class="legend">' + legend + '</div>' + (provenance ? '<span class="note">' + escape(provenance) + '</span>' : '') + '</div>'
      + (mode === "charging" && charging?.energy_mixed ? '<p class="note">' + escape(this.t("Charger and battery energy stay separate; no loss is estimated.")) + '</p>' : "")
      + '</section>';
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
    if (period.unpriced) return { value: period.paid_sessions && this.isAmount(period.cost) ? "≥ " + this.money(period.cost, currency) : "—", note: this.t("{0} not priced", period.unpriced), tone: "warn" };
    if (period.paid_sessions) return { value: this.isAmount(period.cost) ? this.money(period.cost, currency) : "—", note: shareNote || this.t("{0} sessions priced", period.paid_sessions), tone: "" };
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
    if (period.unpriced) return period.paid_sessions && this.isAmount(period.cost) ? "≥ " + this.money(period.cost, this.currency()) : "—";
    if (period.paid_sessions) return this.isAmount(period.cost) ? this.money(period.cost, this.currency()) : "—";
    return period.free_sessions ? this.t("Free charging") : "—";
  }
  statCell(label, value) { return '<div class="stat"><span>' + escape(label) + '</span><b>' + value + '</b></div>'; }
  statsSkeleton() { return '<div class="stats">' + [0, 1, 2].map(() => '<div class="stat"><span>' + this.skeleton("60%") + '</span><b>' + this.skeleton("80%") + '</b></div>').join("") + '</div>'; }
  chargeRows(charging) {
    return (charging?.chart_rows || []).map(row => ({
      s: Number(row.s), paid: Number(row.split?.paid || 0), free: Number(row.split?.free || 0), unpriced: Number(row.split?.unpriced || 0),
      total: Number(row.split?.paid || 0) + Number(row.split?.free || 0) + Number(row.split?.unpriced || 0), cost: row.pricing?.cost ?? null,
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
      bins.set(key, bin);
    }
    const currency = this.currency();
    return this.barChart([...bins.values()].sort((a, b) => a.s - b.s).map(bin => {
      const total = bin.paid + bin.free + bin.unpriced;
      const price = !bin.n ? "" : bin.unpriced > 0 ? this.t("Not priced") : bin.paid > 0 && bin.cost !== null ? this.money(bin.cost, currency) : bin.free > 0 ? this.t("Free charging") : "";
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
      const time = Number(row.t ?? row.time); if (!Number.isFinite(time) || time < range.start) continue;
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
  barChart(rows, unit) {
    const narrow = this.narrow(), W = narrow ? 340 : 640, H = narrow ? 170 : 196, left = narrow ? 24 : 30, right = 4, top = 18, bottom = 22;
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
        svg += '<g class="c-bar" tabindex="0" role="button" data-tip="' + escape(row.tip) + '" aria-label="' + escape(row.tip) + '"><title>' + escape(row.tip) + '</title>';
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
        if (valued <= 8) svg += '<text class="c-lab c-peak" x="' + cx.toFixed(1) + '" y="' + (base - 5).toFixed(1) + '" text-anchor="middle">' + escape(this.n(row.value, row.value >= 10 ? 1 : 1)) + '</text>';
      }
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
    const blocked = data.battery?.blocked;
    /* Stopped/Ready (the canonical resolver), the scheduler switch and the next run are three separate facts. */
    const state = this.preState(data);
    const status = this.t(state.label) + (state.label === "Stopped" ? " · " + this.t(blocked ? "START blocked" : "Ready") : "");
    const tone = state.label === "Stopped" ? (blocked ? "warn" : "off") : state.tone === "ok" ? "ok" : state.tone === "bad" ? "bad" : "warn";
    const master = config.scheduling_enabled === true;
    const runMs = next ? next.next_start * 1000 : null;
    const days = schedule ? (schedule.repeat === "once" ? [] : (schedule.days || [])) : [];
    const chips = schedule && schedule.repeat !== "once" ? '<div class="wd" aria-label="' + escape(this.recurrence(schedule)) + '">' + DOW.map((label, i) => '<span data-on="' + days.includes(i) + '">' + escape(this.t(label).slice(0, 1)) + '</span>').join("") + '</div>' : "";
    const clock = runMs ? this.clockMarkup(runMs) : "";
    const run = next && schedule
      ? '<div class="nr"><div class="nr-top"><span class="eyebrow">' + escape(this.t("Next run")) + '</span><span class="chip" data-tone="' + tone + '">' + escape(status) + '</span></div>'
        + '<div class="nr-main"><div><b class="nr-time">' + escape(this.timeText(runMs) || "–") + '</b><strong>' + escape(schedule.name || this.t("Schedule")) + '</strong><small>' + escape([this.dayLabel(runMs), this.recurrence(schedule)].filter(Boolean).join(" · ")) + '</small></div>' + clock + '</div>'
        + chips
        + '<div class="nr-facts"><span>' + escape(this.n(schedule.temperature, 1) + " °C") + '</span><span>' + escape(this.t("{0} min", this.n(schedule.duration, 0))) + '</span></div></div>'
      : '<div class="nr nr-empty"><div class="nr-top"><span class="eyebrow">' + escape(this.t("Next run")) + '</span><span class="chip" data-tone="' + tone + '">' + escape(status) + '</span></div><strong>' + escape(this.t(master || !schedules.length ? "No upcoming run" : "The schedule master switch is off; no schedule will run.")) + '</strong>'
        + (this.admin() ? '<button type="button" class="pill" data-act="open:' + (schedules.length ? "schedules" : "schedule-new") + '">' + this.icon(schedules.length ? "mdi:calendar-edit" : "mdi:plus") + '<span>' + escape(this.t(schedules.length ? "Manage schedules" : "Create schedule")) + '</span></button>' : '') + '</div>';
    return '<section class="w w-pre" data-tone="info">' + head
      + '<div class="line"><span>' + escape(this.t("Scheduler")) + '</span>' + this.switchMarkup("sched-master", this.t("Scheduled preconditioning"), master, this.saving.precondition || !this.admin()) + '</div>'
      + (!master && enabled.length ? '<div class="banner" data-tone="info">' + this.icon("mdi:pause-circle-outline") + '<span>' + escape(this.t("The schedule master switch is off; no schedule will run.")) + '</span></div>' : "")
      + (blocked ? '<div class="banner">' + this.icon("mdi:battery-alert-variant-outline") + '<span>' + escape(this.t("Battery protection blocks a start right now.")) + '</span></div>' : "")
      + run
      + '<button type="button" class="line line-btn" data-act="open:protection"><span>' + escape(this.t("Protection") + " · " + (protect.enabled ? this.n(protect.min_soc, 0) + "%" : this.t("Off"))) + '</span>' + this.icon(protect.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline", "sh-ico") + '</button>'
      + '<div class="foot">' + this.link("open:schedules", this.t("Schedules")) + '<span class="note">' + escape(this.t(enabled.length === 1 ? "{0} of {1} schedules on" : "{0} of {1} schedules on", enabled.length, schedules.length)) + '</span></div>'
      + '</section>';
  }
  /* A small analogue face for the next run: a static picture of the time, not a live clock. */
  clockMarkup(ms) {
    let h = NaN, m = NaN;
    try { const zone = this.UI?.displayZone?.(this.hass); const parts = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "numeric", hourCycle: "h23", ...(zone ? { timeZone: zone } : {}) }).formatToParts(new Date(ms)); h = Number(parts.find(p => p.type === "hour")?.value); m = Number(parts.find(p => p.type === "minute")?.value); } catch (_) { return ""; }
    if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
    const hand = (deg, len) => { const a = (deg - 90) * Math.PI / 180; return 'x2="' + (24 + Math.cos(a) * len).toFixed(1) + '" y2="' + (24 + Math.sin(a) * len).toFixed(1) + '"'; };
    let ticks = ""; for (let i = 0; i < 12; i++) { const a = (i * 30 - 90) * Math.PI / 180; ticks += '<line x1="' + (24 + Math.cos(a) * 17.5).toFixed(1) + '" y1="' + (24 + Math.sin(a) * 17.5).toFixed(1) + '" x2="' + (24 + Math.cos(a) * 20).toFixed(1) + '" y2="' + (24 + Math.sin(a) * 20).toFixed(1) + '"></line>'; }
    return '<svg class="clock" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22.5"></circle><g class="ck-t">' + ticks + '</g><line class="ck-h" x1="24" y1="24" ' + hand((h % 12) * 30 + m / 2, 10) + '></line><line class="ck-m" x1="24" y1="24" ' + hand(m * 6, 15) + '></line><circle class="ck-c" cx="24" cy="24" r="1.8"></circle></svg>';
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
    const phaseText = { off: this.t("No charger configured"), waiting: this.t("Waiting for the target"), stopped: this.t("Stopped at the target"), paused: this.t("Paused until you plug in again"), would_stop: this.t("Dry run: would have stopped"), failed: this.t("Could not stop the charger"), unavailable: this.t("Unavailable"), no_target: this.t("No charging target set"), target_full: this.t("Target is 100%, nothing to stop") }[phase] || this.t("No charger configured");
    const plans = plan?.plans || [];
    const active = plans.filter(item => (plan?.active || []).includes(item.id));
    const planText = !plan ? "–" : plan.available === false ? this.t("Not reported") : active.length ? active.map(item => (item.start || "?") + "–" + (item.end || "?")).join(", ") : this.t("Off");
    return '<section class="w w-charge">' + this.head("mdi:power-plug-outline", this.t("Charging Control"), "")
      + this.errorMarkup("charger")
      + '<button type="button" class="gauge-btn" data-act="open:charge"' + (this.admin() ? "" : " disabled") + ' aria-label="' + escape(this.t("Edit target") + ": " + (target ? this.n(target, 0) + "%" : this.t("Off"))) + '">' + this.gaugeMarkup(target, 204) + '</button>'
      + '<div class="charge-facts"><span class="chip" data-tone="' + phaseTone + '" title="' + escape(this.chargerName()) + '">' + escape(phaseText) + '</span><span class="note">' + escape(this.t("{0} mode", modeText)) + '</span></div>'
      + (target >= 100 ? '<div class="banner" data-tone="info">' + this.icon("mdi:information-outline") + '<span>' + escape(this.t("A limit at 100% does nothing. Choose a lower target.")) + '</span></div>' : "")
      + '<button type="button" class="line line-btn" data-act="open:plan"><span>' + escape(this.t("Charge plan") + " · " + planText) + '</span>' + this.icon(plan?.mismatch ? "mdi:calendar-alert" : "mdi:calendar-clock-outline", plan?.mismatch ? "sh-ico warn" : "sh-ico") + '</button>'
      + '<div class="foot">' + (this.admin() ? this.link("open:charge", this.t("Edit target")) : '<span></span>') + this.link("open:plan", this.t("Plan"), "mdi:chevron-right") + '</div>'
      + '</section>';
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
      return '<div class="qa" data-on="' + (pref && master) + '"><div class="qa-top">' + this.icon(meta.icon) + this.switchMarkup("rule:" + id, this.t(meta.label), pref, lock) + '</div><strong>' + escape(this.t(meta.label)) + '</strong><small>' + escape(this.t(meta.group)) + '</small></div>';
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
      + '<div class="w-head"><div class="w-id"><span class="w-ico">' + head + '</span><div class="w-title"><h3>' + escape(summary.name ? this.t(summary.name) : this.t("Maintenance")) + '</h3><p>' + escape([this.t("Maintenance"), summary.due_date ? this.dateOnly(summary.due_date) : ""].filter(Boolean).join(" · ")) + '</p></div></div><span class="chip" data-tone="' + tone + '">' + escape(this.t(STATUS_TEXT[status] || status)) + '</span></div>'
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
      ["card", "mdi:card-text-outline", "Card & appearance", "Layout, controls and preview", "legacy:settings", ""],
      ["charger", "mdi:ev-plug-type2", "Charger setup", "Device mapping and safety", "open:charger-setup", this.chargerName()],
      ["tariffs", "mdi:ev-station", "Charging profiles & tariffs", "Locations and prices", "legacy:chargers", ""],
      ["protection", "mdi:shield-check-outline", "Automation protection", "Battery and retry policies", "open:protection", pre ? (pre.enabled ? this.t("Active") : this.t("Off")) : ""],
      ["maintenance", "mdi:wrench-outline", "Maintenance setup", "Intervals and reminders", "open:maintenance", this.data.maintenance?.enabled === false ? this.t("Disabled") : ""],
      ["data", "mdi:database-outline", "Data management", "History and backups", "legacy:data", ""],
      ["system", "mdi:cog-outline", "System & diagnostics", "Checks and sensors", "open:diagnostics", ""],
    ];
    const quick = [["mdi:bell-outline", "Alerts", "open:alerts"], ["mdi:calendar-clock", "Schedules", "open:schedules"], ["mdi:power-plug-outline", "Charge target", "open:charge"], ["mdi:clock-outline", "Charge plan", "open:plan"]];
    return '<section class="w st-quick"><h3>' + escape(this.t("Quick access")) + '</h3><div class="qchips">'
      + quick.map(([icon, title, action]) => '<button type="button" class="qchip" data-act="' + action + '"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon><span>' + escape(this.t(title)) + '</span></button>').join("")
      + '</div></section><div class="cat-grid">' + categories.map(([id, icon, title, text, action, status]) =>
      '<button type="button" class="cat" data-act="' + action + '" data-cat="' + id + '"><span class="cat-ico"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon></span><span class="cat-text"><b>' + escape(this.t(title)) + '</b><small>' + escape(this.t(text)) + '</small></span>'
      + (status ? '<em>' + escape(status) + '</em>' : '') + '<ha-icon class="cat-go" icon="mdi:chevron-right" aria-hidden="true"></ha-icon></button>').join("")
      + '</div>';
  }

  /* ---------- overlay host ---------- */
  sheetSpec(kind) {
    const modules = {
      alerts: ["Alert Center", "wide", async body => (await import("./companion-notifications.js")).mountNotifications(this.page, body)],
      schedules: ["Schedules", "standard", null],
      "schedule-edit": ["Edit schedule", "standard", null],
      protection: ["Automation Protection", "compact", null],
      quiet: ["Quiet hours", "compact", null],
      charge: ["Charge limit", "compact", null],
      "charger-setup": ["Charger Setup", "wide", async body => (await import("./companion-charger.js")).mountCharger(this.page, body)],
      maintenance: ["Maintenance", "wide", async body => (await import("./companion-maintenance.js")).mountMaintenance(this.page, body)],
      activity: ["Car logs", "wide", async body => (await import("./companion-car-log.js")).mountCarLog(this.page, body)],
      diagnostics: ["Health & Diagnostics", "wide", async body => (await import("./companion-health.js")).mountHealth(this.page, body)],
      energy: ["Energy", "full", null],
      fuel: ["Fuel & Refuelling", "full", null],
      plan: ["Charge plan", "compact", null],
    };
    const spec = modules[kind];
    if (!spec) return null;
    return { title: spec[0], size: spec[1], mount: spec[2], kind };
  }
  open(kind) {
    if (kind === "alerts" || kind === "quiet" || kind === "schedules" || kind === "protection" || kind === "charge" || kind === "charger-setup" || kind === "maintenance" || kind === "activity" || kind === "diagnostics" || kind === "energy" || kind === "fuel" || kind === "plan") return this.openSheet(kind);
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
    if (kind === "energy" || kind === "fuel") { this.energyMode = kind; this.energyKind = kind; }
    this.sheetKind = kind; this.parentSheet = null;
    const veil = this.shadowRoot.querySelector(".cc-veil");
    if (!veil) return;
    this.sheetOpen = true;
    veil.hidden = false; veil.dataset.size = spec.size;
    veil.innerHTML = '<div class="cc-sheet" data-kind="' + kind + '" data-size="' + spec.size + '" role="dialog" aria-modal="true" aria-label="' + escape(this.t(spec.title)) + '"><header class="sh">' + ((this.sheetStack || []).length ? '<button type="button" class="x back" data-act="close" aria-label="' + escape(this.t("Back")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg></button>' : '') + '<h2>' + escape(this.t(spec.title)) + '</h2><button type="button" class="x" data-act="dismiss" aria-label="' + escape(this.t("Close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></header><div class="sh-body" tabindex="-1"></div></div>';
    const sheet = veil.querySelector(".cc-sheet");
    const body = veil.querySelector(".sh-body");
    veil.querySelector('.x[data-act="dismiss"]').focus({ preventScroll: true });
    if (kind === "energy" || kind === "fuel") { this.energy = { tab: kind, location: "", sort: "newest", rows: [], more: false, next: null, page: null, loading: true, error: "" }; this.paintEnergy(); await this.loadSessions(); return; }
    if (this.nativeKinds().includes(kind)) {
      try { await this.mountNative(kind, body, sheet, options); }
      catch (error) { body.innerHTML = '<p role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>'; }
      return;
    }
    /* A canonical page runs in its own shadow root with the panel's stylesheet, exactly as on the Classic panel, so its
       controls and its own dialogs are styled, and no Control Center class (.seg, .chip, .row …) can restyle it. */
    body.replaceChildren();
    const holder = document.createElement("div");
    holder.className = "canon";
    holder.style.cssText = "display:block;height:auto;max-height:none;overflow:visible;padding:0;margin:0;background:transparent;min-width:0";
    /* Charger Setup is device mapping and safety only: the charge target has its own editor, one link away. */
    if (kind === "charger-setup") body.insertAdjacentHTML("beforeend", '<div class="canon-note"><span>' + escape(this.t("The charge target has its own editor.")) + '</span>' + this.link("open:charge", this.t("Charge target"), "mdi:chevron-right") + '</div>');
    body.append(holder);
    const croot = holder.attachShadow({ mode: "open" });
    const href = this.page?.shadowRoot?.querySelector('link[rel=stylesheet]')?.href || "/deepal_companion/frontend/companion-panel.css";
    croot.innerHTML = '<link rel="stylesheet" href="' + escape(href) + '"><style>.stage{display:block;min-width:0;border:0;background:transparent;padding:0}' + (kind === "charger-setup" ? '.cl .cl-tile{display:none!important}.cl .cl-box{grid-template-columns:minmax(0,1fr)!important}' : '') + '</style>';
    const stage = document.createElement("section"); stage.className = "stage"; croot.append(stage);
    this.canonRoot = croot;
    try {
      const handle = await spec.mount(stage, options);
      if (handle && options.record && this.sheetKind === kind) this.startRecord(croot);
      if (!this.sheetOpen || this.sheetKind !== kind) { handle?.destroy?.(); return; }
      this.sheetHandle = handle;
    } catch (error) {
      body.innerHTML = '<p role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>';
      this.page.status?.(error?.message || String(error), "error");
    }
  }
  /* Overview "Record Service": the canonical Maintenance page opens with its own Record Service editor (one editor,
     one save path); closing that editor returns to Maintenance, and closing Maintenance returns to the Overview. */
  startRecord(root) {
    let tries = 0;
    const go = () => {
      if (!this.sheetOpen || this.sheetKind !== "maintenance") return;
      const button = root.querySelector('.mt [data-act="record"]:not([disabled])');
      if (button) { button.click(); return; }
      if (++tries < 40) setTimeout(go, 100);
    };
    go();
  }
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
    this.energy = null; this.editor = null; this.parentSheet = null;
    if (replacing) return;
    const stack = this.sheetStack || [];
    if (!fromDestroy && !dismiss && stack.length) {
      const parent = stack.pop(); this.sheetStack = stack;
      this.openSheet(parent.kind, { ...parent.options, fromStack: true }); return;
    }
    this.sheetStack = [];
    this.lockScroll(false);
    if (!fromDestroy) { try { this.opener?.focus?.({ preventScroll: true }); } catch (_) { /* focus return is best effort */ } this.load({ silent: true }); }
  }
  /* Charge plan: what Home Assistant requested (the plan entities) beside what the car reports (its plan list). Read-only
     here: the plan is written by the car card's existing plan editor (deepal.set_charge_schedule with its guards), and the
     Control Center has no mapping to those entities, so it shows the state honestly instead of a second editor. */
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
    const times = plan.times || {}, on = plan.switch === "on";
    const timeBox = (label, value) => '<div class="fld"><span>' + escape(this.t(label)) + '</span><div class="pl-time"><b>' + escape(value || "--:--") + '</b>' + this.icon("mdi:clock-outline") + '</div></div>';
    const requested = '<div class="ed-card ed-hero"><div class="ed-row"><span><strong>' + escape(this.t("Charge plan")) + '</strong><small>' + escape(this.t("Requested schedule")) + '</small></span><span class="chip" data-tone="' + (on ? "ok" : "") + '">' + escape(on ? this.t("On") : this.t("Off")) + '</span></div>'
      + '<div class="pl-two">' + timeBox("Start", times.start) + timeBox("End", times.end) + '</div>'
      + '<div class="qbar pl-q" aria-hidden="true">' + bar(times.start, times.end, on) + '</div><div class="qbar-k"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div></div>';
    const plans = plan.plans || [], active = plan.active || [];
    const tone = plan.pending ? "" : plan.mismatch ? "warn" : plans.length ? "ok" : "";
    const label = plan.pending ? this.t("Waiting for the car") : plan.mismatch ? this.t("Differs") : plans.length ? this.t("Verified") : this.t("Not reported");
    const rows = plans.map(item => {
      const days = (item.days || []).length ? (item.days || []).map(day => this.t(DOW[day] || "")).join(", ") : "";
      const extra = [span(item.start, item.end), days].filter(Boolean).join(" · ");
      return '<div class="ed-row"><span><strong>' + escape((item.start || "?") + " – " + (item.end || "?")) + '</strong>' + (extra ? '<small>' + escape(extra) + '</small>' : '') + '</span><span class="chip" data-tone="' + (active.includes(item.id) ? "ok" : "") + '">' + escape(active.includes(item.id) ? this.t("On") : this.t("Off")) + '</span></div>';
    }).join("");
    const reported = '<div class="ed-card"><div class="ed-row"><span><strong>' + escape(this.t("Vehicle reported plan")) + '</strong></span><span class="chip" data-tone="' + tone + '">' + escape(label) + '</span></div>'
      + (rows || '<p class="note">' + escape(this.t("The car reports no plan.")) + '</p>')
      + (plan.mismatch ? '<div class="banner"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The car and Companion disagree about the plan.")) + '</span></div>' : "") + '</div>';
    return requested + reported + '<p class="note">' + escape(this.t("The plan is set by the car. Companion reads it here; change it on the vehicle card so the car stays the single owner.")) + '</p>';
  }

  /* ---------- contextual quick editors ----------
     Each one is presentation over the existing authoritative operation and its backend validation (charge target:
     panel.patch({charge_target}); schedules and protection: precondition_set; quiet hours: notifications_set with
     the expected revision). A draft is written only by its Apply/Save button; Cancel, X, Escape and the backdrop never
     write. The full canonical page of each feature stays one link away. */
  nativeKinds() { return ["charge", "schedules", "schedule-edit", "protection", "quiet", "plan"]; }
  sheetFooter(primary, extra = "") {
    return '<footer class="sh-foot">' + extra + '<button type="button" class="btn2" data-act="sheet:cancel">' + escape(this.t("Cancel")) + '</button><button type="button" class="btn1" data-act="sheet:apply">' + escape(primary) + '</button></footer>';
  }
  async mountNative(kind, body, sheet, options) {
    if (kind === "plan") { body.innerHTML = this.planMarkup(); return; }
    body.innerHTML = '<div class="sk" style="height:180px"></div>';
    if (kind === "charge") {
      const charger = await this.req("charger_limit_get", {}).catch(error => ({ error }));
      if (!this.sheetOpen || this.sheetKind !== kind) return;
      if (charger?.error) { body.innerHTML = '<p role="alert">' + escape(charger.error.message || String(charger.error)) + '</p>'; return; }
      this.data.charger = charger;
      const start = this.chargeTarget();
      this.editor = { kind, target: start, start, error: "" };
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Apply target")));
      return this.paintEditor();
    }
    if (kind === "quiet") {
      const fresh = await this.req("notifications_get", {}).catch(error => ({ error }));
      if (!this.sheetOpen || this.sheetKind !== kind) return;
      if (fresh?.error) { body.innerHTML = '<p role="alert">' + escape(fresh.error.message || String(fresh.error)) + '</p>'; return; }
      this.data.notifications = fresh;
      const quiet = fresh.value?.ui?.quiet || fresh.value?.rules?.[0]?.quiet || {};
      this.editor = { kind, on: !!(quiet.on ?? quiet.enabled), from: quiet.from || "22:00", to: quiet.to || "07:00", mode: quiet.mode === "skip" ? "skip" : "silent", error: "" };
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save")));
      return this.paintEditor();
    }
    /* schedules, a single schedule and protection share the preconditioning snapshot */
    const fresh = await this.req("precondition_get", {}).catch(error => ({ error }));
    if (!this.sheetOpen || this.sheetKind !== kind) return;
    if (fresh?.error) { body.innerHTML = '<p role="alert">' + escape(fresh.error.message || String(fresh.error)) + '</p>'; return; }
    this.data.precondition = fresh;
    const config = fresh.config || {};
    if (kind === "schedules") { this.editor = { kind }; if (options.create) return this.openSchedule(null); return this.paintEditor(); }
    if (kind === "schedule-edit") return this.paintEditor();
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
    const html = ed.kind === "charge" ? this.chargeEditorMarkup(ed) : ed.kind === "schedules" ? this.schedulesMarkup() : ed.kind === "schedule-edit" ? this.scheduleEditorMarkup(ed) : ed.kind === "protection" ? this.protectionMarkup(ed) : ed.kind === "quiet" ? this.quietMarkup(ed) : "";
    body.innerHTML = html + (ed.error ? '<p class="ed-err" role="alert">' + escape(ed.error) + '</p>' : "");
    body.scrollTop = keep;
    const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]');
    if (apply) apply.disabled = !!ed.busy || (ed.kind === "charge" && ed.target === ed.start) || !this.admin();
  }
  /* Charge target (target 04): proportional gauge, slider 50–99 %, equal presets Off/70/80/90 (the existing editor's own
     range and presets), availability and mode as separate facts, and a shortcut to Charger Setup, never its fields. */
  chargeEditorMarkup(ed) {
    const snapshot = this.data.charger || {}, config = snapshot.config || {};
    const phase = snapshot.phase || "off";
    const avail = phase === "unavailable" ? [this.t("Charger unavailable"), "warn"] : phase === "failed" ? [this.t("Could not stop the charger"), "bad"] : !config.device_id && !config.control ? [this.t("No charger configured"), "off"] : [this.t("Charger available"), "ok"];
    const modeText = { off: this.t("Off"), dry: this.t("Dry run"), live: this.t("Live") }[config.mode || "off"] || this.t("Off");
    const target = ed.target;
    const presets = [[0, this.t("Off")], [70, "70%"], [80, "80%"], [90, "90%"]];
    return '<div class="ed-card ed-hero">' + '<div class="ed-gauge">' + this.gaugeMarkup(target, 220) + '</div>'
      + '<div class="charge-facts"><span class="chip" data-tone="' + avail[1] + '">' + escape(avail[0]) + '</span><span class="note">' + escape(this.t("{0} mode", modeText)) + '</span></div>'
      + '<input class="rng" type="range" min="50" max="99" step="1" data-ed="target" value="' + (target > 0 ? Math.min(99, Math.max(50, target)) : 50) + '" aria-label="' + escape(this.t("Charge limit")) + '"' + (this.admin() ? "" : " disabled") + ' style="--p:' + (target > 0 ? ((Math.min(99, Math.max(50, target)) - 50) / 49 * 100).toFixed(1) : 0) + '%">'
      + '<div class="seg" role="group" aria-label="' + escape(this.t("Presets")) + '">' + presets.map(([value, label]) => '<button type="button" data-ed-set="target" data-v="' + value + '" aria-pressed="' + String(target === value || (!target && !value)) + '"' + (this.admin() ? "" : " disabled") + '>' + escape(label) + '</button>').join("") + '</div>'
      + '<p class="note">' + escape(this.t("Target applies through the existing charge-limit controller.")) + '</p></div>'
      + '<button type="button" class="ed-link" data-act="open:charger-setup"><span><strong>' + escape(this.t("Charger Setup")) + '</strong><small>' + escape(this.t("Device mapping and controller mode")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>';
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
        + (big ? '<div class="nr-main"><div><b class="nr-time">' + escape(item.time || "–") + '</b><small>' + escape([this.t(item.mode === "ready_by" ? "Ready by" : "Start"), this.recurrence(item), next ? this.dayLabel(next * 1000) : ""].filter(Boolean).join(" · ")) + '</small></div>' + (next ? this.clockMarkup(next * 1000) : "") + '</div>'
          + (days.length ? '<div class="wd">' + DOW.map((label, i) => '<span data-on="' + days.includes(i) + '">' + escape(this.t(label).slice(0, 1)) + '</span>').join("") + '</div>' : "")
          : '<small class="sc-sub">' + escape([item.time, this.recurrence(item)].filter(Boolean).join(" · ")) + '</small>')
        + '<div class="sc-foot"><span>' + escape(this.n(item.temperature, 1) + " °C · " + this.t("{0} min", this.n(item.duration, 0))) + '</span>' + (admin ? '<button type="button" class="lnk" data-act="sched-edit:' + escape(item.id) + '"><span>' + escape(this.t("Edit")) + '</span>' + this.icon("mdi:pencil-outline") + '</button>' : "") + '</div></article>';
    };
    const protect = config.battery || {};
    return '<div class="ed-card"><div class="ed-row"><span><strong>' + escape(this.t("Scheduled preconditioning")) + '</strong><small>' + escape(this.t("Master switch")) + '</small></span>' + this.switchMarkup("sched-master", this.t("Scheduled preconditioning"), config.scheduling_enabled === true, busy || !admin) + '</div>'
      + '<div class="ed-row ed-sep"><span class="note">' + escape(this.t(on === 1 ? "{0} enabled schedule" : "{0} enabled schedules", on)) + '</span>' + (admin && list.length < 20 ? '<button type="button" class="btn1 sm" data-act="sched-new">' + this.icon("mdi:plus") + '<span>' + escape(this.t("New schedule")) + '</span></button>' : "") + '</div>'
      + (list.length ? '<div class="sc-list">' + list.map(card).join("") + '</div>' : '<div class="empty">' + this.icon("mdi:calendar-blank-outline") + '<span>' + escape(this.t("No schedules yet.")) + '</span></div>')
      + '</div>'
      + '<button type="button" class="ed-link" data-act="open:protection">' + this.icon(protect.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline", "lead") + '<span><strong>' + escape(this.t("Battery protection")) + '</strong><small>' + escape(protect.enabled ? this.n(protect.min_soc, 0) + "% · " + this.t("Active") : this.t("Off")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>'
      + '<button type="button" class="ed-link" data-act="canonical:schedules"><span><strong>' + escape(this.t("Preconditioning page")) + '</strong><small>' + escape(this.t("History, notifications and manual start")) + '</small></span>' + this.icon("mdi:open-in-new") + '</button>';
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
    const sheet = this.shadowRoot.querySelector(".cc-sheet");
    if (sheet) {
      sheet.dataset.kind = "schedule-edit";
      sheet.querySelector(".sh h2").textContent = this.t(item ? "Edit schedule" : "New schedule");
      sheet.querySelector(".sh-foot")?.remove();
      sheet.insertAdjacentHTML("beforeend", this.sheetFooter(this.t("Save schedule"), item ? '<button type="button" class="btn2 danger icon-btn" data-act="sched-delete" aria-label="' + escape(this.t("Delete")) + '" title="' + escape(this.t("Delete")) + '">' + this.icon("mdi:trash-can-outline") + '</button>' : ""));
      sheet.querySelector(".sh-body").scrollTop = 0;
    }
    this.paintEditor();
  }
  /* Schedule editor (target 06): name, time, Start/Ready by, Once/Repeat with weekday chips or a date, temperature and
     duration within the backend's ranges (18–32 °C in 0.5 steps, 1–15 min), the car's comfort options, enabled. */
  scheduleEditorMarkup(ed) {
    const s = ed.draft, data = this.data.precondition || {};
    const once = s.repeat === "once";
    const days = s.days || [];
    const temp = Number(s.temperature), dur = Number(s.duration);
    const max = Number(data.max_minutes) || 15;
    const tPct = ((Math.min(32, Math.max(18, temp)) - 18) / 14 * 100).toFixed(1), dPct = ((Math.min(max, Math.max(1, dur)) - 1) / Math.max(1, max - 1) * 100).toFixed(1);
    const ms = (() => { const [h, m] = String(s.time || "").split(":").map(Number); if (!Number.isFinite(h) || !Number.isFinite(m)) return null; const at = new Date(); at.setHours(h, m, 0, 0); return at.getTime(); })();
    const comfort = this.comfortMarkup(s.comfort || {}, data.comfort_options);
    return '<div class="ed-card ed-hero"><label class="fld"><span>' + escape(this.t("Schedule name")) + '</span><input type="text" maxlength="60" data-ed="name" value="' + escape(s.name || "") + '" placeholder="' + escape(this.t("Schedule")) + '"></label>'
      + '<div class="seg" role="group" aria-label="' + escape(this.t("Mode")) + '">' + [["ready_by", "Ready by"], ["start", "Start"]].map(([v, l]) => '<button type="button" data-ed-set="mode" data-v="' + v + '" aria-pressed="' + String(s.mode === v) + '">' + escape(this.t(l)) + '</button>').join("") + '</div>'
      + '<div class="nr-main"><label class="fld fld-time"><span>' + escape(this.t(s.mode === "ready_by" ? "Ready by" : "Start time")) + '</span><input type="time" data-ed="time" value="' + escape(s.time || "") + '" required></label>' + (ms ? this.clockLocal(s.time) : "") + '</div>'
      + '<div class="seg" role="group" aria-label="' + escape(this.t("Repeat")) + '">' + [["once", "Once"], ["repeat", "Repeat"]].map(([v, l]) => '<button type="button" data-ed-set="once" data-v="' + v + '" aria-pressed="' + String((v === "once") === once) + '">' + escape(this.t(l)) + '</button>').join("") + '</div>'
      + (once ? '<label class="fld"><span>' + escape(this.t("Date")) + '</span><input type="date" data-ed="date" value="' + escape(s.date || "") + '"></label>'
        : '<div class="wd wd-pick" role="group" aria-label="' + escape(this.t("Days")) + '">' + DOW.map((label, i) => '<button type="button" data-ed-day="' + i + '" aria-pressed="' + days.includes(i) + '" aria-label="' + escape(this.t(label)) + '">' + escape(this.t(label).slice(0, 1)) + '</button>').join("") + '</div><p class="note">' + escape(this.recurrence({ ...s, repeat: days.length === 7 ? "daily" : "custom", days }) || this.t("Choose at least one weekday")) + '</p>')
      + '</div>'
      + '<div class="ed-card"><div class="ed-row"><strong>' + escape(this.t("Cabin temperature")) + '</strong>' + this.icon("mdi:thermometer", "sh-ico") + '</div>'
      + '<div class="stepper"><button type="button" class="btn2 icon-btn" data-ed-step="temperature" data-v="-0.5" aria-label="' + escape(this.t("Cooler")) + '">' + this.icon("mdi:minus") + '</button><b class="ed-big">' + escape(this.n(temp, 1)) + ' °C</b><button type="button" class="btn2 icon-btn" data-ed-step="temperature" data-v="0.5" aria-label="' + escape(this.t("Warmer")) + '">' + this.icon("mdi:plus") + '</button></div>'
      + '<input class="rng" type="range" min="18" max="32" step="0.5" data-ed="temperature" value="' + escape(String(temp)) + '" style="--p:' + tPct + '%" aria-label="' + escape(this.t("Cabin temperature")) + '">'
      + '<div class="ed-row"><strong>' + escape(this.t("Duration")) + '</strong><b class="ed-mid">' + escape(this.t("{0} min", this.n(dur, 0))) + '</b></div>'
      + '<input class="rng" type="range" min="1" max="' + max + '" step="1" data-ed="duration" value="' + escape(String(dur)) + '" style="--p:' + dPct + '%" aria-label="' + escape(this.t("Duration")) + '"></div>'
      + '<div class="ed-card">' + comfort + '<div class="ed-row' + (comfort ? ' ed-sep' : '') + '"><strong>' + escape(this.t("Schedule enabled")) + '</strong>' + this.switchMarkup("ed-enabled", this.t("Schedule enabled"), s.enabled !== false, false) + '</div></div>';
  }
  /* The car's own comfort choices (driver/passenger seat heat or ventilation levels, steering wheel), only when supported;
     the same stored values the Preconditioning page writes ("heat2", "vent1", "on"). */
  comfortMarkup(c, options) {
    if (!options) return "";
    const has = key => options[key] && (options[key].heat || options[key].vent);
    const rows = [];
    for (const [area, label] of [["driver_seat", "Driver"], ["passenger_seat", "Passenger"]]) {
      if (!has(area)) continue;
      for (const kind of ["heat", "vent"]) {
        const max = Number(options[area][kind]) || 0; if (!max) continue;
        const cur = String(c[area] || ""), level = cur.startsWith(kind) ? Math.min(Number(cur.slice(kind.length)) || 0, max) : 0;
        rows.push('<div class="ed-row"><span><strong>' + escape(this.t(label)) + '</strong><small>' + escape(this.t(kind === "heat" ? "Seat heating" : "Seat ventilation")) + '</small></span><div class="seg seg-sm" role="group">' + Array.from({ length: max + 1 }, (_, n) => '<button type="button" data-ed-comfort="' + area + ':' + kind + '" data-v="' + n + '" aria-pressed="' + String(level === n) + '">' + escape(n ? String(n) : this.t("Off")) + '</button>').join("") + '</div></div>');
      }
    }
    if (options.steering_wheel) rows.push('<div class="ed-row"><strong>' + escape(this.t("Steering wheel heating")) + '</strong>' + this.switchMarkup("ed-wheel", this.t("Steering wheel heating"), c.steering_wheel === "on", false) + '</div>');
    return rows.join("");
  }
  clockLocal(hhmm) { const [h, m] = String(hhmm).split(":").map(Number); return this.clockFace(h, m) || ""; }
  clockFace(h, m) {
    if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
    const hand = (deg, len) => { const a = (deg - 90) * Math.PI / 180; return 'x2="' + (24 + Math.cos(a) * len).toFixed(1) + '" y2="' + (24 + Math.sin(a) * len).toFixed(1) + '"'; };
    let ticks = ""; for (let i = 0; i < 12; i++) { const a = (i * 30 - 90) * Math.PI / 180; ticks += '<line x1="' + (24 + Math.cos(a) * 17.5).toFixed(1) + '" y1="' + (24 + Math.sin(a) * 17.5).toFixed(1) + '" x2="' + (24 + Math.cos(a) * 20).toFixed(1) + '" y2="' + (24 + Math.sin(a) * 20).toFixed(1) + '"></line>'; }
    return '<svg class="clock" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22.5"></circle><g class="ck-t">' + ticks + '</g><line class="ck-h" x1="24" y1="24" ' + hand((h % 12) * 30 + m / 2, 10) + '></line><line class="ck-m" x1="24" y1="24" ' + hand(m * 6, 15) + '></line><circle class="ck-c" cx="24" cy="24" r="1.8"></circle></svg>';
  }
  /* Automation protection (target 19): the threshold (10–50 % in 5 % steps, "at or below"), the three policy switches,
     and the retry/verification checks kept apart under Advanced. */
  protectionMarkup(ed) {
    const b = ed.battery, a = ed.adv, soc = this.data.precondition?.battery?.soc;
    const pct = ((Number(b.min_soc) - 10) / 40 * 100).toFixed(1);
    const sw = (key, label, note) => '<div class="ed-row"><span><strong>' + escape(label) + '</strong>' + (note ? '<small>' + escape(note) + '</small>' : '') + '</span>' + this.switchMarkup("pr:" + key, label, b[key] === true, !this.admin() || (key !== "enabled" && !b.enabled)) + '</div>';
    const num = (key, label, unit, min, max, step) => '<label class="ed-row"><span><strong>' + escape(label) + '</strong><small>' + escape(min + "–" + max + " " + unit) + '</small></span><input class="num" type="number" inputmode="numeric" data-ed="adv:' + key + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + escape(String(a[key] ?? b[key] ?? "")) + '"' + (this.admin() ? "" : " disabled") + '></label>';
    return '<div class="ed-card ed-hero">' + sw("enabled", this.t("Battery protection"), this.t("Traction battery"))
      + '<div class="nr-main"><div><span class="note">' + escape(this.t("Minimum level")) + '</span><b class="ed-xl">' + escape(this.n(b.min_soc, 0)) + '%</b></div><span class="w-ico">' + this.icon(b.enabled ? "mdi:shield-check-outline" : "mdi:shield-off-outline") + '</span></div>'
      + '<input class="rng" type="range" min="10" max="50" step="5" data-ed="min_soc" value="' + escape(String(b.min_soc)) + '" style="--p:' + pct + '%" aria-label="' + escape(this.t("Minimum level")) + '"' + (this.admin() && b.enabled ? "" : " disabled") + '>'
      + '<p class="note">' + escape(this.t("Protection threshold, not the current battery level.") + (Number.isFinite(Number(soc)) ? " " + this.t("Last reported battery: {0}%", this.n(soc, 0)) : "")) + '</p></div>'
      + '<div class="ed-card"><h4>' + escape(this.t("Protection rules")) + '</h4>' + sw("block_start", this.t("Block START at or below minimum")) + sw("auto_stop", this.t("Request STOP at minimum")) + sw("while_charging", this.t("Apply while charging")) + '</div>'
      + '<div class="ed-card"><button type="button" class="ed-row ed-toggle" data-act="adv-toggle" aria-expanded="' + ed.open + '"><strong>' + escape(this.t("Advanced retries and checks")) + '</strong>' + this.icon(ed.open ? "mdi:chevron-up" : "mdi:chevron-down", "sh-ico") + '</button>'
      + (ed.open ? num("max_age", this.t("Battery reading age"), "s", 300, 7200, 60) + num("max_attempts", this.t("Start attempts"), "", 1, 3, 1) + num("retry_delay", this.t("Retry delay"), "s", 10, 120, 5) + num("verify_timeout", this.t("Verification time"), "s", 30, 180, 5) : "") + '</div>';
  }
  /* Quiet hours (target 08): one interval for every alert, an overnight bar, Silent or No notification. */
  quietMarkup(ed) {
    const toMin = hhmm => { const [h, m] = String(hhmm).split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
    const a = toMin(ed.from), b = toMin(ed.to);
    let bar = "";
    if (a !== null && b !== null && ed.on) {
      const seg = (x, y) => '<i style="left:' + (x / 14.4).toFixed(2) + '%;width:' + ((y - x) / 14.4).toFixed(2) + '%"></i>';
      bar = a <= b ? seg(a, b) : seg(0, b) + seg(a, 1440);
    }
    return '<div class="ed-card ed-hero"><div class="ed-row"><span><strong>' + escape(this.t("Quiet hours")) + '</strong><small>' + escape(this.t("Critical alerts keep their existing exceptions.")) + '</small></span>' + this.switchMarkup("qh-on", this.t("Quiet hours"), ed.on, !this.admin()) + '</div>'
      + '<label class="fld"><span>' + escape(this.t("From")) + '</span><input type="time" data-ed="from" value="' + escape(ed.from) + '"' + (ed.on ? "" : " disabled") + '></label>'
      + '<label class="fld"><span>' + escape(this.t("To")) + '</span><input type="time" data-ed="to" value="' + escape(ed.to) + '"' + (ed.on ? "" : " disabled") + '></label>'
      + '<div class="qbar" aria-hidden="true">' + bar + '</div><div class="qbar-k"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>'
      + '<div class="seg" role="group" aria-label="' + escape(this.t("Delivery")) + '">' + [["silent", "Silent"], ["skip", "No notification"]].map(([v, l]) => '<button type="button" data-ed-set="mode" data-v="' + v + '" aria-pressed="' + String(ed.mode === v) + '"' + (ed.on ? "" : " disabled") + '>' + escape(this.t(l)) + '</button>').join("") + '</div></div>'
      + '<button type="button" class="ed-link" data-act="open:alerts"><span><strong>' + escape(this.t("Alert Center")) + '</strong><small>' + escape(this.t("Every rule, phones and delivery options")) + '</small></span>' + this.icon("mdi:chevron-right") + '</button>';
  }
  /* Draft edits: inputs only change the draft (and repaint what depends on it); nothing is written here. */
  onEditorInput(target, final) {
    const ed = this.editor; if (!ed) return false;
    const key = target.dataset.ed; if (!key) return false;
    if (ed.kind === "charge" && key === "target") { ed.target = Number(target.value); if (final) this.paintEditor(); else this.liveGauge(ed.target, target); return true; }
    if (ed.kind === "schedule-edit") {
      const s = ed.draft;
      if (key === "name") s.name = target.value;
      else if (key === "time") s.time = target.value;
      else if (key === "date") s.date = target.value;
      else if (key === "temperature") s.temperature = Number(target.value);
      else if (key === "duration") s.duration = Number(target.value);
      if (key !== "name" && (final || key === "temperature" || key === "duration")) this.paintEditor();
      return true;
    }
    if (ed.kind === "protection") {
      if (key === "min_soc") { ed.battery.min_soc = Number(target.value); if (final) this.paintEditor(); else { const big = this.shadowRoot.querySelector(".cc-sheet .ed-xl"); if (big) big.textContent = this.n(ed.battery.min_soc, 0) + "%"; target.style.setProperty("--p", ((ed.battery.min_soc - 10) / 40 * 100).toFixed(1) + "%"); } return true; }
      if (key.startsWith("adv:")) { const name = key.slice(4), value = target.value === "" ? null : Number(target.value); if (name === "max_age") ed.battery.max_age = value; else ed.adv[name] = value; return true; }
    }
    if (ed.kind === "quiet" && (key === "from" || key === "to")) { ed[key] = target.value; if (final) this.paintEditor(); return true; }
    return false;
  }
  liveGauge(value, range) {
    const box = this.shadowRoot.querySelector(".cc-sheet .ed-gauge"); if (!box) return;
    box.innerHTML = this.gaugeMarkup(value, 220);
    range.style.setProperty("--p", ((Math.min(99, Math.max(50, value)) - 50) / 49 * 100).toFixed(1) + "%");
    for (const button of this.shadowRoot.querySelectorAll('.cc-sheet [data-ed-set="target"]')) button.setAttribute("aria-pressed", String(Number(button.dataset.v) === value));
    const apply = this.shadowRoot.querySelector('.cc-sheet [data-act="sheet:apply"]'); if (apply) apply.disabled = value === this.editor.start;
  }
  onEditorClick(button) {
    const ed = this.editor; if (!ed) return false;
    if (button.dataset.edSet) {
      const field = button.dataset.edSet, v = button.dataset.v;
      if (ed.kind === "charge") ed.target = Number(v);
      else if (ed.kind === "schedule-edit" && field === "mode") ed.draft.mode = v;
      else if (ed.kind === "schedule-edit" && field === "once") { ed.draft.repeat = v === "once" ? "once" : "custom"; if (v !== "once" && !(ed.draft.days || []).length) ed.draft.days = [0, 1, 2, 3, 4]; }
      else if (ed.kind === "quiet") ed.mode = v;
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
    if (key === "ed-wheel") { const c = { ...(ed.draft.comfort || {}) }; if (on) c.steering_wheel = "on"; else delete c.steering_wheel; ed.draft.comfort = c; return true; }
    if (key.startsWith("pr:")) { ed.battery[key.slice(3)] = on; this.paintEditor(); return true; }
    if (key === "qh-on") { ed.on = on; this.paintEditor(); return true; }
    return false;
  }
  /* The one write of each quick editor, through the existing operation; a failure keeps the sheet open with the error
     and the true stored state, and is never followed by a second write. */
  async applyEditor() {
    const ed = this.editor; if (!ed || ed.busy || !this.admin()) return;
    ed.busy = true; ed.error = ""; this.paintEditor();
    try {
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
      if (ed.kind === "protection") {
        const config = this.data.precondition?.config || {};
        const patch = { battery: { ...(config.battery || {}), ...ed.battery } };
        for (const [key, value] of Object.entries(ed.adv)) if (value !== null && value !== undefined && value !== config[key]) patch[key] = value;
        this.data.precondition = await this.req("precondition_set", { value: patch });
        this.page.status?.(this.t("Saved"), "success"); this.closeSheet(); return;
      }
      if (ed.kind === "quiet") {
        const source = this.data.notifications; const value = structuredClone(source.value);
        const quiet = { on: ed.on, from: ed.from, to: ed.to, mode: ed.mode };
        value.ui = { ...(value.ui || {}), quiet };
        /* the compiled rules carry the same quiet interval (as the Alert Center compiles it) */
        value.rules = (value.rules || []).map(rule => rule.preset ? { ...rule, quiet: { enabled: ed.on, from: ed.from, to: ed.to, mode: ed.mode === "skip" ? "skip" : "silent" } } : rule);
        const result = await this.req("notifications_set", { value, expected: source.value });
        this.data.notifications = { ...source, value: result.value };
        this.page.status?.(this.t(result.merged ? "Saved and combined with changes made elsewhere." : "Saved"), "success"); this.closeSheet(); return;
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
    this.sheetKind = "schedules"; this.parentSheet = null; sheet.dataset.kind = "schedules";
    sheet.querySelector(".sh h2").textContent = this.t("Schedules"); sheet.querySelector(".sh-foot")?.remove();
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
  async loadSessions(append = false) {
    const state = this.energy;
    if (!state || state.loading === "busy") return;
    state.loading = "busy"; this.paintEnergy();
    try {
      const page = await this.req("sessions_page", { limit: 8, location: state.location || "", sort: state.sort, ...(append && state.next != null ? { before: state.next } : {}) });
      if (!this.energy) return;
      if (state.sort !== "newest" && page.sort !== state.sort) throw Error(this.t("Restart Home Assistant to load database sorting, then try again."));
      const fetched = page.rows || [];
      state.page = page; state.rows = append ? [...state.rows, ...fetched] : fetched;
      state.next = page.next_before; state.locations = page.locations || state.locations || [];
      /* the list follows the selected period: no paging past its start */
      const start = this.periodRange().start;
      state.more = !!page.has_more && fetched.some(row => Number(row.s) >= start);
      state.error = "";
    } catch (error) { if (this.energy) state.error = error?.message || String(error); }
    finally { if (this.energy) { state.loading = false; this.paintEnergy(); } }
  }
  paintEnergy() {
    const state = this.energy; const el = this.energyEl = this.shadowRoot.querySelector(".cc-sheet .sh-body");
    if (!state || !el) return;
    const fuelAvailable = this.data.fuel?.available !== false;
    const tab = fuelAvailable ? state.tab : "charging";
    const range = this.periodRange();
    const charging = this.data.charging, fuel = this.data.fuel;
    const body = tab === "fuel" ? this.fuelWorkspace(fuel, range) : this.chargeWorkspace(charging, range, state);
    el.innerHTML = '<div class="en"><div class="en-bar">'
      + '<div class="seg" role="group" aria-label="' + escape(this.t("Energy")) + '"><button type="button" data-eact="tab:charging" aria-pressed="' + String(tab === "charging") + '">' + escape(this.t("Charging")) + '</button>' + (fuelAvailable ? '<button type="button" data-eact="tab:fuel" aria-pressed="' + String(tab === "fuel") + '">' + escape(this.t("Fuel")) + '</button>' : "") + '</div>'
      + '<div class="seg" role="group" aria-label="' + escape(this.t("Period")) + '">' + [["month", "This month"], ["d30", "Last 30 days"]].map(([value, label]) => '<button type="button" data-eact="period" data-value="' + value + '" aria-pressed="' + String(this.period === value) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>'
      + '</div>' + body + '</div>';
  }
  chargeWorkspace(charging, range, state) {
    const period = charging?.period || null;
    const stats = this.chargeStats(period);
    const chart = this.chargeChart(charging, range);
    const locations = state.locations || [];
    const rows = (state.rows || []).filter(row => Number(row.s) >= range.start);
    return '<div class="en-kpis">' + (period ? [this.statCell(this.t("Delivered"), this.n(period.energy, 1) + " kWh"), this.statCell(this.t("Charging cost"), this.costValue(period)), this.statCell(this.t("Sessions"), this.n(period.sessions, 0)), this.statCell(this.t("Free charging"), period.energy ? this.n((period.free_energy / period.energy) * 100, 0) + "%" : "–")].join("") : stats.replace(/class="stats"/, 'class="en-kpis"')) + '</div>'
      + chart
      + '<div class="en-filters"><label>' + escape(this.t("Location")) + '<select class="cc-select" data-eact="location"><option value="">' + escape(this.t("All locations")) + '</option>' + locations.map(location => '<option value="' + escape(location.id) + '"' + (state.location === location.id ? " selected" : "") + '>' + escape(location.name) + '</option>').join("") + '</select></label>'
      + '<label>' + escape(this.t("Sort by")) + '<select class="cc-select" data-eact="sort">' + [["newest", "Newest first"], ["oldest", "Oldest first"], ["highest", "Highest cost"], ["lowest", "Lowest cost"]].map(([value, label]) => '<option value="' + value + '"' + (state.sort === value ? " selected" : "") + '>' + escape(this.t(label)) + '</option>').join("") + '</select></label></div>'
      + (state.error ? '<div class="err" role="alert">' + escape(this.UI?.tError?.(state.error) || state.error) + '</div>' : "")
      + '<div class="en-list">' + (rows.length ? rows.map(row => this.sessionRow(row)).join("") : state.loading ? '<div class="sk" style="height:52px"></div><div class="sk" style="height:52px"></div>' : '<div class="empty"><ha-icon icon="mdi:ev-station" aria-hidden="true"></ha-icon><span>' + escape(this.t("No charges in this period")) + '</span></div>') + '</div>'
      + (state.more ? '<div class="acts"><button type="button" class="ghost" data-eact="more">' + escape(this.t("Load more")) + '</button></div>' : "")
      + '<div class="en-foot"><button type="button" class="ghost" data-act="legacy:history">' + escape(this.t("Open the full Sessions page")) + '</button></div>';
  }
  /* A session opens the existing Sessions page, where its price, location and curve are edited; the row is a real button. */
  sessionRow(row) {
    const pricing = row.pricing || {};
    const cost = pricing.cost;
    /* an explicitly free profile stays free even when the backend stores no amount for it */
    const free = pricing.free === true;
    const state = free ? "free" : cost === null || cost === undefined ? "unpriced" : "paid";
    const energy = pricing.energy ?? row.kwh;
    const when = Number(row.s) || 0;
    const location = row.assignment?.profile?.name || row.assignment?.profile?.id || "";
    const costText = state === "unpriced" ? this.t("Not priced") : free ? this.t("Free charging") : this.money(cost, this.currency());
    const stamp = this.when(when, typeof row.dc === "boolean" ? (row.dc ? "DC" : "AC") : "");
    return '<button type="button" class="en-row" data-state="' + state + '" data-eact="session" data-start="' + escape(String(when)) + '" aria-label="' + escape(stamp) + '" title="' + escape(this.t("Open the full Sessions page")) + '"><div><strong>' + escape(this.dateTime(when) || "–") + '</strong><small>' + escape(this.timeText(when) + (typeof row.dc === "boolean" ? (this.timeText(when) ? " · " : "") + (row.dc ? "DC" : "AC") : "")) + '</small></div>'
      + '<div><strong>' + escape((Number.isFinite(Number(energy)) ? this.n(energy, 1) : "–") + " kWh") + '</strong><small>' + escape(this.t(pricing.source === "battery" || pricing.source === "fallback" ? "Estimated from the battery" : "Measured by the charger")) + '</small></div>'
      + '<div><strong>' + escape(costText) + '</strong><small>' + escape(location) + '</small></div></button>';
  }
  fuelWorkspace(fuel, range) {
    const currency = this.currency();
    const summary = fuel?.summary;
    const rows = (fuel?.rows || []).filter(row => row && !row.deleted && row.status !== "dismissed" && Number(row.t ?? row.time) >= range.start).sort((a, b) => (b.t ?? b.time) - (a.t ?? a.time));
    return '<div class="en-kpis">' + (summary ? [this.statCell(this.t("Litres refuelled"), this.n(summary.litres, 1) + " L"), this.statCell(this.t("Fuel expenses"), this.isAmount(summary.cost) ? this.money(summary.cost, currency) : "—"), this.statCell(this.t("Refuellings"), this.n(summary.count, 0)), this.statCell(this.t("Average price"), this.isAmount(summary.average_price) ? this.money(summary.average_price, currency) : "—")].join("") : "") + '</div>'
      + this.fuelChart(fuel, range)
      + '<p class="note">' + escape(this.t("Fuel bought, not fuel consumed. Companion never guesses a missing price.")) + '</p>'
      + '<div class="en-list">' + (rows.length ? rows.map(row => {
        const when = Number(row.t ?? row.time);
        const cost = row.total === null || row.total === undefined ? this.t("Not priced") : this.money(row.total, row.currency || currency);
        return '<article class="en-row" data-state="' + (row.total === null || row.total === undefined ? "unpriced" : "paid") + '"><div><strong>' + escape(this.dateTime(when) || "–") + '</strong><small>' + escape([this.timeText(when), row.estimated ? this.t("Approximately {0} L added", this.n(row.litres, 1)) : ""].filter(Boolean).join(" · ")) + '</small></div>'
          + '<div><strong>' + escape(this.n(row.litres, 1) + " L") + '</strong><small>' + escape(row.estimated ? this.t("Estimated") : this.t("Recorded")) + '</small></div>'
          + '<div><strong>' + escape(cost) + '</strong><small></small></div></article>';
      }).join("") : '<div class="empty"><ha-icon icon="mdi:gas-station" aria-hidden="true"></ha-icon><span>' + escape(this.t("No refuelling in this period")) + '</span></div>') + '</div>'
      + '<div class="en-foot"><button type="button" class="ghost" data-act="legacy:history">' + escape(this.t("Open the full Sessions page")) + '</button></div>';
  }

  /* ---------- events ---------- */
  /* A chart mark shows its date and figures on tap or keyboard focus, not only on hover. */
  showTip(mark) {
    const chart = mark.closest(".chart"); const tip = chart?.querySelector(".c-tip"); if (!tip) return;
    for (const other of chart.querySelectorAll('.c-bar[data-sel="true"]')) other.removeAttribute("data-sel");
    mark.setAttribute("data-sel", "true"); tip.textContent = mark.getAttribute("data-tip") || "";
  }
  onClick(event) {
    const mark = event.target.closest?.(".c-bar[data-tip]");
    if (mark) { this.showTip(mark); return; }
    const veil = event.target.closest(".cc-veil");
    if (veil && event.target === veil) { this.closeSheet(false, false, true); return; }
    const edButton = event.target.closest("[data-ed-set],[data-ed-day],[data-ed-step],[data-ed-comfort]");
    if (edButton && !edButton.disabled && this.onEditorClick(edButton)) return;
    const energyButton = event.target.closest("[data-eact]");
    if (energyButton && energyButton.tagName !== "SELECT") { this.onEnergy(energyButton); return; }
    const button = event.target.closest("[data-act]");
    if (!button) return;
    const action = button.dataset.act || "";
    try {
      if (action === "legacy") { this.closeSheet(); this.page.navigateMode("settings"); return; }
      if (action.startsWith("legacy:")) { const mode = action.slice(7); this.closeSheet(); this.page.navigateMode(mode === "data" ? "history" : mode); return; }
      if (action.startsWith("view:")) { this.go(action.slice(5)); return; }
      if (action === "close" || action === "sheet:cancel") { this.closeSheet(); return; }
      if (action === "dismiss") { this.closeSheet(false, false, true); return; }
      if (action === "sheet:apply") { if (this.editor?.kind === "schedule-edit" && !this.validSchedule()) return; this.applyEditor(); return; }
      if (action === "sched-new") { this.openSchedule(null); return; }
      if (action.startsWith("sched-edit:")) { const item = (this.data.precondition?.config?.schedules || []).find(s => s.id === action.slice(11)); if (item) this.openSchedule(item); return; }
      if (action === "sched-delete") { this.deleteSchedule(); return; }
      if (action === "adv-toggle") { if (this.editor) { this.editor.open = !this.editor.open; this.paintEditor(); } return; }
      if (action.startsWith("canonical:")) { const mode = { schedules: "preconditioning" }[action.slice(10)] || action.slice(10); this.closeSheet(false, false, true); this.page.navigateMode(mode); return; }
      if (action.startsWith("retry:")) {
        const key = action.slice(6);
        if (key === "charging" || key === "fuel") { this.load(); return; }
        this.req(key === "charger" ? "charger_limit_get" : key === "precondition" ? "precondition_get" : key === "activity" ? "car_log_get" : key === "maintenance" ? "maintenance_get" : "health_get", key === "activity" ? { range: "7", limit: 5 } : {})
          .then(value => { this.data[key] = value; delete this.errors[key]; this.paint(); })
          .catch(error => { this.errors[key] = error?.message || String(error); this.paint(); });
        return;
      }
      if (action.startsWith("period:")) { const value = action.slice(7); if (value === this.period) return; this.period = value; this.paint(); this.load({ silent: false }); return; }
      if (action.startsWith("energy:")) { this.energyMode = action.slice(7); this.paint(); return; }
      if (action.startsWith("open:")) { this.open(action.slice(5)).catch(error => this.page.status?.(error?.message || String(error), "error")); return; }
    } catch (error) { this.page.status?.(error?.message || String(error), "error"); }
  }
  onEnergy(control) {
    const act = control.dataset.eact || "";
    const state = this.energy; if (!state) return;
    /* the session detail editor lives on the existing Sessions page, so the row takes the user there */
    if (act === "session") { this.closeSheet(); this.page.navigateMode("history"); return; }
    if (act.startsWith("tab:")) { state.tab = act.slice(4); this.paintEnergy(); return; }
    if (act === "more") { this.loadSessions(true); return; }
    const value = control.dataset.value || control.value;
    if (act === "period") {
      if (value === this.period) return;
      this.period = value;
      /* "busy" is the in-flight marker loadSessions itself sets; anything else would block the reload */
      state.rows = []; state.next = null; state.more = false; state.loading = true;
      this.paintEnergy(); this.paint();
      this.load({ silent: true }); this.loadSessions(); return;
    }
    if (act === "location") { if (value === state.location) return; state.location = value; this.loadSessions(); return; }
    if (act === "sort") { if (value === state.sort) return; state.sort = value; this.loadSessions(); return; }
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
    if (!this.sheetOpen) return;
    if (event.key === "Escape") {
      if (this.page?.shadowRoot?.querySelector("dialog[open]") || this.shadowRoot.querySelector("dialog[open]") || this.canonRoot?.querySelector("dialog[open]") || document.querySelector("dialog[open]")) return; /* a nested editor closes itself first */
      event.preventDefault(); event.stopPropagation(); this.closeSheet(false, false, true); return;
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
  return { ...handle, destroy() { center.destroy(); center.remove(); } };
}
