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
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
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
.ev-ico[data-cat]{color:var(--tone);background:color-mix(in srgb,var(--tone) 16%,transparent)}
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
@media(max-width:999px){
  .cc-grid{grid-template-columns:repeat(6,minmax(0,1fr))}
  .w-energy,.w-maint{grid-column:1/-1!important}
  .w-pre,.w-charge,.w-notify,.w-activity{grid-column:span 3!important}
}
@media(max-width:700px){
  /* One scroll region, room for the dock and the iPhone safe area, and no repeated energy figures in the first screen:
     on a phone the cost and delivered-energy tiles fold into the Energy Insights widget. */
  .cc{--gap:10px;padding-bottom:calc(104px + env(safe-area-inset-bottom,0px))}
  .kpis{grid-template-columns:1fr!important}
  .kpis .kpi[data-k=cost],.kpis .kpi[data-k=energy],.kpis .kpi[data-k=fuel]{display:none}
  /* balanced two-column metrics instead of four narrow columns */
  .stats,.en-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}
  /* an odd last cell fills the row instead of leaving a hole */
  .stats .stat:nth-child(3):last-child,.en-kpis .stat:nth-child(3):last-child{grid-column:1/-1}
  .cc-page{padding:2px 2px 12px;align-items:center}
  .cc-page h2{font-size:23px}
  .cc-page h2,.cc-page p{display:none} /* the panel header already names the product and the car on a phone */
  .hero b{font-size:34px}
  .facts{grid-template-columns:repeat(2,minmax(0,1fr))}
  .cc-tabs{display:none}
  .cc-grid{grid-template-columns:1fr}
  .w-pre,.w-charge,.w-notify,.w-activity,.w-energy,.w-maint{grid-column:1/-1!important}
  .kpi b{font-size:26px}
  .tile{min-height:76px;padding:8px}
  .dock{display:flex;position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:40;padding:5px;gap:5px;border-radius:16px;border:1px solid var(--divider-color);background:var(--card-background-color);box-shadow:0 8px 24px rgba(0,0,0,.4)}
  .dock button{flex:1;display:grid;place-items:center;gap:2px;border:0;background:transparent;border-radius:12px;min-height:48px;font-size:10.5px;font-weight:600;color:var(--secondary-text-color)}
  .dock button ha-icon{--mdc-icon-size:20px}
  .dock button[aria-pressed=true]{background:rgba(var(--cc-ac-rgb),.16);color:var(--cc-ac)}
  .cc-veil{padding:0;align-items:end}
  .cc-sheet,.cc-sheet[data-size=compact],.cc-sheet[data-size=wide]{width:100%;max-height:94dvh;border-radius:18px 18px 0 0}
  .cc-sheet[data-size=full]{width:100%;height:100dvh;max-height:100dvh;border-radius:0}
  .cc-sheet .sh-body{padding:12px 12px calc(18px + env(safe-area-inset-bottom,0px))}
  .en-row{grid-template-columns:1fr;gap:4px;text-align:left;width:100%}
  .cc-sheet .sh-body{padding-bottom:calc(24px + env(safe-area-inset-bottom,0px))}
  .charge-top{gap:10px}
  /* Mobile Settings: compact rows with icon, name, status and the same open action, not stretched cards. */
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
  connectedCallback() { this.build(); }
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
      + '<nav class="dock" role="tablist" aria-label="' + escape(this.t("Control Center")) + '">'
      + '<button type="button" role="tab" data-act="view:overview" data-view="overview"><ha-icon icon="mdi:view-dashboard-outline" aria-hidden="true"></ha-icon>' + escape(this.t("Overview")) + '</button>'
      + '<button type="button" role="tab" data-act="view:settings" data-view="settings"><ha-icon icon="mdi:cog-outline" aria-hidden="true"></ha-icon>' + escape(this.t("Settings")) + '</button></nav>';
    this.shadowRoot.addEventListener("click", event => this.onClick(event));
    this.shadowRoot.addEventListener("change", event => this.onChange(event));
    this.shadowRoot.addEventListener("keydown", event => this.onKey(event));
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
    return '<div class="cc-page"><div><h2 data-page-title>' + escape(this.t(this.view === "settings" ? "Settings" : "Overview")) + '</h2><p data-page-sub>' + escape(car?.name || "") + '</p></div>'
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
      sub.textContent = this.view === "settings" ? this.t("Every setting has one editor") : (car?.name || "");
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
    button.querySelector("span").textContent = total && !bad && !warn ? text + " · " + this.n(health.counts?.ok || 0, 0) + "/" + this.n(total, 0) : text;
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
    const zone = this.hass?.locale?.time_zone || this.hass?.config?.time_zone || undefined;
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
  widgets() {
    const loading = !Object.keys(this.data).length;
    return '<div class="cc-grid">' + this.kpiMarkup() + this.energyMarkup(loading) + this.preMarkup() + this.chargeMarkup() + this.notifyMarkup() + this.activityMarkup() + this.maintMarkup() + '</div>';
  }
  buildBody() { return this.widgets(); }
  skeleton(value) { return '<div class="sk" style="width:' + value + '"></div>'; }
  errorMarkup(key) {
    const text = this.errors[key];
    if (!text) return "";
    return '<div class="err" role="alert"><span>' + escape(this.UI?.tError?.(text) || text) + '</span><button type="button" data-act="retry:' + key + '">' + escape(this.t("Try again")) + '</button></div>';
  }
  kpiMarkup() {
    const range = this.periodRange();
    const charging = this.data.charging, fuel = this.data.fuel, maintenance = this.data.maintenance;
    const currency = this.currency();
    const period = charging?.period || null;
    const priced = period ? (period.paid_sessions || 0) : 0;
    const unpriced = period ? (period.unpriced || 0) : 0;
    const cost = period && priced ? period.cost : null;
    const energy = period ? period.energy : null;
    const sessions = period ? period.sessions : null;
    const freeSessions = period ? (period.free_sessions || 0) : 0;
    /* Confirmed free charging is a real state, not a missing cost: only an unknown price is shown as unknown. */
    const costText = cost !== null ? (unpriced ? "≥ " + this.money(cost, currency) : this.money(cost, currency))
      : unpriced ? "—" : sessions ? this.t("Free charging") : this.skeleton("70%");
    const costNote = unpriced ? this.t("{0} not priced", unpriced) : !sessions ? this.t("No charges in this period")
      : priced ? this.t("{0} sessions priced", priced) : this.t("{0} of {1} free", freeSessions, sessions);
    const hasFuel = this.data.fuel !== undefined && fuel?.available !== false;
    const fuelSummary = fuel?.summary || null;
    /* A missing fuel price is unknown, never zero; only a real amount is shown as money (Number(null) is 0, so test for null). */
    const fuelMoney = fuelSummary && this.isAmount(fuelSummary.cost) ? this.money(fuelSummary.cost, currency) : null;
    const fuelText = !fuelSummary ? "—" : (fuelMoney ?? (fuelSummary.unpriced_count ? "—" : this.money(0, currency)));
    const fuelNote = !fuelSummary ? this.t("No refuelling in this period") : fuelSummary.unpriced_count ? this.t("{0} not priced", fuelSummary.unpriced_count) : this.t("{0} L refuelled", this.n(fuelSummary.litres, 1));
    const service = maintenance?.summary || null;
    const serviceText = service?.name ? this.t(service.name) : service?.status === "disabled" ? this.t("Unavailable") : "—";
    const remaining = service?.remaining_days;
    const serviceNote = service?.status === "overdue" ? this.t("Overdue") : remaining !== null && remaining !== undefined ? this.t(remaining === 1 ? "{0} day left" : "{0} days left", this.n(remaining, 0)) : service?.due_date ? this.dateOnly(service.due_date) : this.t("No service date");
    const tone = service?.status === "overdue" ? "bad" : service?.status === "due" || service?.status === "due_soon" ? "warn" : "";
    /* One row of genuinely different facts. Delivered energy and the free share are not repeated here: they are the
       headline of the Energy Insights widget right below. */
    const count = 1 + (hasFuel ? 1 : 0) + 1;
    return '<div class="kpis" style="--kpi-cols:' + count + '">'
      + this.kpi("cost", "mdi:cash-multiple", this.t("Charging cost"), range.label, costText, costNote, "open:energy", unpriced > 0 && cost !== null ? "warn" : "", cost === null && !unpriced && !sessions)
      + (hasFuel ? this.kpi("fuel", "mdi:gas-station", this.t("Fuel expenses"), range.label, fuelText, fuelNote, "open:fuel", fuelSummary?.unpriced_count ? "warn" : "", !fuelSummary) : "")
      + this.kpi("service", "mdi:wrench", this.t("Next service"), service?.status ? this.t(STATUS_TEXT[service.status] || service.status) : this.t("Maintenance"), serviceText, serviceNote, "open:maintenance", tone, !service)
      + '</div>';
  }
  kpi(key, icon, label, period, value, note, action, tone, pending) {
    return '<button type="button" class="kpi" data-k="' + key + '" data-act="' + action + '"' + (tone ? ' data-tone="' + tone + '"' : "") + ' data-state="' + (pending ? "empty" : "ready") + '">'
      + '<span class="kpi-top"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon><span>' + escape(label) + ' · ' + escape(period) + '</span></span>'
      + '<b>' + (pending ? escape(this.t("No data")) : value) + '</b><small>' + escape(note) + '</small></button>';
  }
  energyMarkup() {
    const range = this.periodRange();
    const fuelAvailable = this.data.fuel?.available !== false;
    const mode = fuelAvailable && this.energyMode === "fuel" ? "fuel" : "charging";
    const charging = this.data.charging, fuel = this.data.fuel;
    const period = charging?.period || null;
    const stats = mode === "fuel" ? this.fuelStats(fuel) : this.chargeStats(period);
    const chart = mode === "fuel" ? this.fuelChart(fuel, range) : this.chargeChart(charging, range);
    const legend = mode === "fuel"
      ? (fuel?.summary ? '<div class="legend"><span><i style="background:rgb(var(--ds-info,121,173,255))"></i>' + escape(this.t("Litres refuelled")) + '</span></div>' : "")
      : '<div class="legend"><span><i style="background:rgba(var(--ds-info,121,173,255),.9)"></i>' + escape(this.t("Paid")) + '</span><span><i style="background:rgba(var(--ds-ok,52,211,153),.9)"></i>' + escape(this.t("Free")) + '</span><span><i style="background:rgba(var(--ds-warn,250,204,21),.8)"></i>' + escape(this.t("Not priced")) + '</span></div>';
    const notes = [];
    if (mode === "charging" && charging?.period?.battery_estimated) notes.push(this.t(charging.period.battery_estimated === 1 ? "{0} charge uses estimated battery energy" : "{0} charges use estimated battery energy", charging.period.battery_estimated));
    if (mode === "charging" && charging?.energy_mixed) notes.push(this.t("Charger and battery energy stay separate; no loss is estimated."));
    /* Two short choices are a segmented control, not a dropdown: the selected period is visible at a glance. */
    const periodControl = '<div class="seg" role="group" aria-label="' + escape(this.t("Period")) + '">'
      + [["month", "This month"], ["d30", "Last 30 days"]].map(([value, label]) => '<button type="button" data-act="period:' + value + '" aria-pressed="' + String(this.period === value) + '">' + escape(this.t(label)) + '</button>').join("") + '</div>';
    return '<section class="w w-energy" style="grid-column:span 7"><div class="w-head"><div class="w-id"><span class="w-ico"><ha-icon icon="' + (mode === "fuel" ? "mdi:gas-station" : "mdi:chart-areaspline") + '" aria-hidden="true"></ha-icon></span><div class="w-title"><h3>' + escape(this.t("Energy Insights")) + '</h3><p>' + escape(this.rangeLabel(range)) + '</p></div></div>'
      + '<div class="w-tools">' + (fuelAvailable ? '<div class="seg" role="group" aria-label="' + escape(this.t("Energy")) + '"><button type="button" data-act="energy:charging" aria-pressed="' + String(mode === "charging") + '">' + escape(this.t("Charging")) + '</button><button type="button" data-act="energy:fuel" aria-pressed="' + String(mode === "fuel") + '">' + escape(this.t("Fuel")) + '</button></div>' : "")
      + periodControl
      + '<button type="button" class="ghost" data-act="open:' + (mode === "fuel" ? "fuel" : "energy") + '"><span>' + escape(this.t("Explore statistics")) + '</span><ha-icon icon="mdi:arrow-expand" aria-hidden="true"></ha-icon></button></div></div>'
      + this.errorMarkup(mode === "fuel" ? "fuel" : "charging")
      + (mode === "fuel" ? this.fuelHero(fuel) : this.chargeHero(charging, period))
      + stats + chart + legend
      + (notes.length ? '<p class="note">' + escape(notes.join(" ")) + '</p>' : "")
      + '</section>';
  }
  /* The widget's headline: one number, its unit and what it measures — the figures the KPI row does not repeat. */
  chargeHero(charging, period) {
    if (!this.data.charging) return '<div class="hero"><b>' + this.skeleton("42%") + '</b></div>';
    if (!period || !period.sessions) return '<div class="hero" data-state="empty"><b>' + escape(this.t("No charges in this period")) + '</b></div>';
    return '<div class="hero"><b>' + this.n(period.energy, 1) + '</b><em>kWh</em><small>' + escape(this.t("Energy delivered")) + '</small></div>';
  }
  fuelHero(fuel) {
    if (!this.data.fuel) return '<div class="hero"><b>' + this.skeleton("42%") + '</b></div>';
    const summary = fuel?.summary;
    if (!summary) return '<div class="hero" data-state="empty"><b>' + escape(this.t("No refuelling in this period")) + '</b></div>';
    return '<div class="hero"><b>' + this.n(summary.litres, 1) + '</b><em>L</em><small>' + escape(this.t("Litres refuelled")) + '</small></div>';
  }
  chargeStats(period) {
    if (!this.data.charging) return this.statsSkeleton();
    if (!period) return '<div class="empty"><ha-icon icon="mdi:chart-line" aria-hidden="true"></ha-icon><span>' + escape(this.t("No charging data yet.")) + '</span></div>';
    if (!period.sessions) return '<div class="empty"><ha-icon icon="mdi:ev-station" aria-hidden="true"></ha-icon><span>' + escape(this.t("No charges in this period")) + '</span></div>';
    const freeShare = period.energy ? (period.free_energy / period.energy) * 100 : null;
    /* Delivered energy is the widget's headline, so it is not repeated as a cell. */
    return '<div class="stats">'
      + this.statCell(this.t("Charging cost"), this.costValue(period))
      + this.statCell(this.t("Sessions"), this.n(period.sessions, 0))
      + this.statCell(this.t("Free charging"), freeShare === null ? "–" : this.n(freeShare, 0) + "%")
      + '</div>';
  }
  /* A period's cost as the backend defines it: paid total, unknown while anything is unpriced, free when only free. */
  costValue(period) {
    if (!period) return "—";
    if (period.unpriced) return period.paid_sessions && this.isAmount(period.cost) ? "≥ " + this.money(period.cost, this.currency()) : "—";
    if (period.paid_sessions) return this.isAmount(period.cost) ? this.money(period.cost, this.currency()) : "—";
    return period.free_sessions ? this.t("Free charging") : "—";
  }
  fuelStats(fuel) {
    if (!this.data.fuel) return this.statsSkeleton();
    const summary = fuel?.summary;
    if (!summary) return '<div class="empty"><ha-icon icon="mdi:gas-station" aria-hidden="true"></ha-icon><span>' + escape(this.t("No refuelling in this period")) + '</span></div>';
    const currency = this.currency();
    return '<div class="stats">'
      + this.statCell(this.t("Fuel expenses"), this.isAmount(summary.cost) ? this.money(summary.cost, currency) : "—")
      + this.statCell(this.t("Refuellings"), this.n(summary.count, 0))
      + this.statCell(this.t("Average price"), this.isAmount(summary.average_price) ? this.money(summary.average_price, currency) : "—")
      + '</div>';
  }
  statCell(label, value) { return '<div class="stat"><span>' + escape(label) + '</span><b>' + value + '</b></div>'; }
  statsSkeleton() { return '<div class="stats">' + [0, 1, 2, 3].map(() => '<div class="stat"><span>' + this.skeleton("60%") + '</span><b>' + this.skeleton("80%") + '</b></div>').join("") + '</div>'; }
  chargeRows(charging) {
    return (charging?.chart_rows || []).map(row => ({
      s: Number(row.s), paid: Number(row.split?.paid || 0), free: Number(row.split?.free || 0), unpriced: Number(row.split?.unpriced || 0),
      total: Number(row.split?.paid || 0) + Number(row.split?.free || 0) + Number(row.split?.unpriced || 0), cost: row.pricing?.cost ?? null,
    })).filter(row => Number.isFinite(row.s)).sort((a, b) => a.s - b.s);
  }
  chargeChart(charging, range) {
    if (!this.data.charging) return '<div class="chart sk" style="height:150px"></div>';
    const rows = this.chargeRows(charging);
    if (!rows.length) return '<div class="empty"><ha-icon icon="mdi:chart-bar" aria-hidden="true"></ha-icon><span>' + escape(this.t("No charges in this period")) + '</span></div>';
    const currency = this.currency();
    return this.barChart(rows.map(row => ({
      s: row.s, value: row.total,
      parts: [[row.paid, "rgba(var(--ds-info,121,173,255),.9)"], [row.free, "rgba(var(--ds-ok,52,211,153),.9)"], [row.unpriced, "rgba(var(--ds-warn,250,204,21),.75)"]],
      title: this.dateTime(row.s) + " · " + this.n(row.total, 1) + " kWh" + (row.cost !== null ? " · " + this.money(row.cost, currency) : " · " + this.t("Not priced")),
    })), "kWh");
  }
  fuelChart(fuel, range) {
    if (!this.data.fuel) return '<div class="chart sk" style="height:150px"></div>';
    const days = new Map();
    for (const row of fuel?.rows || []) {
      if (!row || row.deleted || row.status === "dismissed") continue;
      const time = Number(row.t ?? row.time); if (!Number.isFinite(time) || time < range.start) continue;
      const key = new Date(time).setHours(0, 0, 0, 0);
      const day = days.get(key) || { s: key, litres: 0, cost: null };
      day.litres += Number(row.litres) || 0;
      if (row.total !== null && row.total !== undefined) day.cost = (day.cost || 0) + Number(row.total);
      days.set(key, day);
    }
    const rows = [...days.values()].sort((a, b) => a.s - b.s);
    if (!rows.length) return '<div class="empty"><ha-icon icon="mdi:gas-station" aria-hidden="true"></ha-icon><span>' + escape(this.t("No refuelling in this period")) + '</span></div>';
    const currency = this.currency();
    return this.barChart(rows.map(row => ({
      s: row.s, value: row.litres,
      parts: [[row.litres, "rgba(var(--ds-info,121,173,255),.9)"]],
      title: this.dateTime(row.s) + " · " + this.n(row.litres, 1) + " L" + (row.cost !== null ? " · " + this.money(row.cost, currency) : ""),
    })), "L");
  }
  barChart(rows, unit) {
    const W = 620, H = 178, left = 34, right = 8, top = 12, bottom = 26;
    const plotW = W - left - right, plotH = H - top - bottom;
    const max = Math.max(...rows.map(row => row.value), 0.001);
    const step = rows.length > 1 ? plotW / rows.length : plotW;
    const barW = Math.max(3, Math.min(26, step * 0.62));
    const y = value => top + plotH - (value / max) * plotH;
    const every = Math.max(1, Math.ceil(rows.length / 6));
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + escape(this.t("Energy delivered") + " · " + unit) + '">';
    for (const fraction of [0, 0.5, 1]) {
      const value = max * fraction, yy = y(value);
      svg += '<line class="c-grid" x1="' + left + '" y1="' + yy.toFixed(1) + '" x2="' + (W - right) + '" y2="' + yy.toFixed(1) + '"></line>';
      svg += '<text class="c-lab" x="' + (left - 5) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end">' + escape(this.n(value, value >= 10 ? 0 : 1)) + '</text>';
    }
    /* the tallest bar carries its value, so the chart reads without hovering */
    const peak = rows.reduce((best, row, index) => row.value > rows[best].value ? index : best, 0);
    rows.forEach((row, index) => {
      const cx = left + step * index + step / 2;
      let base = top + plotH;
      svg += '<g class="c-bar"><title>' + escape(row.title) + '</title>';
      for (const [value, colour] of row.parts) {
        if (!(value > 0)) continue;
        const height = Math.max(1, (value / max) * plotH);
        base -= height;
        svg += '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + base.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + height.toFixed(1) + '" rx="4" fill="' + colour + '"></rect>';
      }
      svg += '</g>';
      if (index === peak) svg += '<text class="c-lab c-peak" x="' + cx.toFixed(1) + '" y="' + (base - 6).toFixed(1) + '" text-anchor="middle">' + escape(this.n(row.value, row.value >= 10 ? 0 : 1)) + '</text>';
      if (index % every === 0 || index === rows.length - 1) {
        const label = this.dateTime(row.s).replace(/[\s,./-]*\d{4}$/, "").replace(/[\s,./-]+$/, "").trim();
        svg += '<text class="c-lab" x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + escape(label) + '</text>';
      }
    });
    svg += '<line class="c-grid" x1="' + left + '" y1="' + (top + plotH) + '" x2="' + (W - right) + '" y2="' + (top + plotH) + '"></line></svg>';
    return '<div class="chart">' + svg + '</div>';
  }

  preMarkup() {
    const data = this.data.precondition;
    const head = chip => '<div class="w-head"><div class="w-id"><span class="w-ico"><ha-icon icon="mdi:fan" aria-hidden="true"></ha-icon></span><div class="w-title"><h3>' + escape(this.t("Preconditioning")) + '</h3><p>' + escape(this.t("Warm or cool the car before you drive")) + '</p></div></div>' + (chip || "") + '</div>';
    if (this.errors.precondition) return '<section class="w w-pre" data-tone="info" style="grid-column:span 5">' + head("") + this.errorMarkup("precondition") + '</section>';
    if (!data) return '<section class="w w-pre" data-tone="info" style="grid-column:span 5">' + head("") + '<div class="sk" style="height:34px"></div><div class="sk" style="height:56px"></div></section>';
    const config = data.config || {}, upcoming = data.upcoming || [];
    const next = upcoming.filter(item => item.next_start).sort((a, b) => a.next_start - b.next_start)[0];
    const schedule = next ? (config.schedules || []).find(item => item.id === next.id) : null;
    const onSchedules = (config.schedules || []).filter(item => item.enabled);
    const hasSchedules = (config.schedules || []).length > 0;
    const recurrence = schedule ? this.recurrence(schedule) : "";
    const protect = config.battery || {};
    const blocked = data.battery?.blocked;
    /* The same resolver the Preconditioning page uses: the master switch never means the climate is running. */
    const state = this.preState(data);
    const status = this.t(state.label) + (state.label === "Stopped" ? " · " + this.t(blocked ? "START blocked" : "Ready") : "");
    const tone = state.label === "Stopped" ? (blocked ? "warn" : "off") : state.tone === "ok" ? "ok" : state.tone === "bad" ? "bad" : "warn";
    /* The operational answer first: when the car will next run, then its facts. The status chip is the same resolver the
       Preconditioning page uses, so the two can never disagree. */
    const hero = next
      ? '<div class="hero"><b>' + escape(this.timeText(next.next_start * 1000) || "–") + '</b><em>' + escape(this.dateTime(next.next_start * 1000)) + '</em><small>' + escape(schedule ? this.t(schedule.name || "Schedule") : "") + '</small></div>'
      : '<div class="hero" data-state="empty"><b>' + escape(this.t("No upcoming run")) + '</b><small>' + escape(this.t("Create schedule")) + '</small></div>';
    return '<section class="w w-pre" data-tone="info" style="grid-column:span 5">' + head('<span class="chip" data-tone="' + tone + '">' + escape(status) + '</span>')
      + (config.scheduling_enabled === false && onSchedules.length ? '<div class="banner" data-tone="info"><ha-icon icon="mdi:pause-circle-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The schedule master switch is off; no schedule will run.")) + '</span></div>' : "")
      + (blocked ? '<div class="banner"><ha-icon icon="mdi:battery-alert-variant-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("Battery protection blocks a start right now.")) + '</span></div>' : "")
      + hero
      + '<div class="facts">'
      /* A schedule that does not exist has no temperature or duration: those cells are simply not shown. */
      + (schedule ? this.statCell(this.t("Cabin target"), this.n(schedule.temperature, 1) + " °C") + this.statCell(this.t("Duration"), this.t("{0} min", this.n(schedule.duration, 0))) + this.statCell(this.t("Repeat"), recurrence) : "")
      + this.statCell(this.t("Battery protection"), protect.enabled ? this.n(protect.min_soc, 0) + "%" : this.t("Off"))
      + '</div>'
      + (protect.enabled ? '<p class="note">' + escape(this.t("Battery is at or below the protection level.")) + '</p>' : "")
      + '<div class="rows">' + this.toggleRow("sched-master", this.t("Scheduled preconditioning"), null, config.scheduling_enabled === true, this.saving.precondition || !this.admin()) + '</div>'
      + '<div class="acts"><button type="button" class="cta" data-act="open:schedules">' + escape(next ? this.t("Manage schedules") : this.t(hasSchedules ? "Manage schedules" : "Create schedule")) + '</button>'
      + '<button type="button" class="ghost" data-act="open:protection">' + escape(this.t("Protection")) + '</button></div>'
      + '</section>';
  }
  rangeLabel(range) { const from = this.dateTime(range.start), to = this.dateTime(range.end); return from && to ? from + " – " + to : from || to || ""; }
  recurrence(schedule) {
    if (!schedule) return "";
    if (schedule.repeat === "once") return schedule.date ? this.dateOnly(schedule.date) : "";
    const days = schedule.days || [];
    if (days.length === 7) return this.t("Every day");
    if (days.length === 5 && days.every(d => d <= 4)) return this.t("Weekdays");
    return days.map(day => this.t(DOW[day] || "")).filter(Boolean).join(", ");
  }
  chargeMarkup() {
    const snapshot = this.data.charger;
    const plan = this.data.plan;
    const target = Number(this.page?.config?.charge_target ?? snapshot?.target ?? 0);
    const config = snapshot?.config || {};
    const phase = snapshot?.phase || "off";
    const modeText = { off: this.t("Off"), dry: this.t("Dry run"), live: this.t("Live") }[config.mode || "off"] || this.t("Off");
    /* A temporarily unavailable charger is a warning, not an error; only a failed stop is an error. */
    const phaseTone = phase === "failed" ? "bad" : phase === "unavailable" ? "warn" : phase === "stopped" || phase === "would_stop" ? "ok" : phase === "no_target" || phase === "paused" ? "warn" : "off";
    const phaseText = { off: this.t("No charger configured"), waiting: this.t("Waiting for the target"), stopped: this.t("Stopped at the target"), paused: this.t("Paused until you plug in again"), would_stop: this.t("Dry run: would have stopped"), failed: this.t("Could not stop the charger"), unavailable: this.t("Charger not available"), no_target: this.t("No charging target set"), target_full: this.t("Target is 100%, nothing to stop") }[phase] || this.t("No charger configured");
    const plans = plan?.plans || [];
    const active = plans.filter(item => (plan?.active || []).includes(item.id));
    const planText = plans.length ? active.map(item => (item.start || "?") + "–" + (item.end || "?")).join(", ") || this.t("Plan is off") : this.t("No plan reported by the car");
    return '<section class="w w-charge" style="grid-column:span 4"><div class="w-head"><div class="w-id"><span class="w-ico"><ha-icon icon="mdi:ev-station" aria-hidden="true"></ha-icon></span><div class="w-title"><h3>' + escape(this.t("Charging Control")) + '</h3><p>' + escape(this.t("Where charging should stop")) + '</p></div></div></div>'
      + this.errorMarkup("charger")
      /* The gauge is the editor's door: tapping the target opens the canonical Charge Limit editor. */
      + '<div class="charge-top"><button type="button" class="gauge-btn" data-act="open:charge"' + (this.admin() ? "" : " disabled") + ' aria-label="' + escape(this.t("Edit target")) + '"><div class="gauge"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="g-track" cx="50" cy="50" r="44"></circle><circle class="g-arc" cx="50" cy="50" r="44" pathLength="100" transform="rotate(-90 50 50)" stroke-dasharray="' + Math.max(0, Math.min(100, target)) + ' 100"></circle></svg><div class="gauge-centre"><b>' + (target > 0 ? this.n(target, 0) + "%" : this.t("Off")) + '</b><span>' + escape(this.t("Charge limit")) + '</span></div></div></button>'
      + '<div class="charge-facts"><span class="chip" data-tone="' + (plan?.mismatch ? "warn" : "ac") + '">' + escape(modeText) + '</span><span class="chip" data-tone="' + phaseTone + '">' + escape(phaseText) + '</span>'
      + '<span class="chip">' + escape(this.chargerName()) + '</span></div></div>'
      + '<div class="rows">'
      + this.row(this.t("Charge plan"), planText, plan?.mismatch ? this.t("The car and Companion disagree about the plan.") : this.t("Set on the vehicle card"))
      + '</div>'
      + (target >= 100 ? '<div class="banner" data-tone="info"><ha-icon icon="mdi:information-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("A limit at 100% does nothing. Choose a lower target.")) + '</span></div>' : "")
      + '<div class="acts"><button type="button" class="cta" data-act="open:charge"' + (this.admin() ? "" : " disabled") + '>' + escape(this.t("Edit target")) + '</button>'
      + '<button type="button" class="ghost" data-act="open:plan">' + escape(this.t("Charge plan")) + '</button>'
      + '<button type="button" class="ghost icon-only" data-act="open:charger-setup" aria-label="' + escape(this.t("Charger setup")) + '" title="' + escape(this.t("Charger setup")) + '"><ha-icon icon="mdi:cog-outline" aria-hidden="true"></ha-icon></button></div>'
      + '</section>';
  }
  /* The canonical state resolver lives with the Preconditioning page, so both interfaces cannot drift apart. */
  preState(data) { return canonicalPreconditionStatus(data); }
  /* A charger is named by its device or its friendly name, never by a raw entity id. */
  chargerName() {
    const snapshot = this.data.charger;
    return snapshot?.device || snapshot?.control?.name || this.t("No charger configured");
  }
  notifyMarkup() {
    const data = this.data.notifications;
    if (!this.admin() || this.errors.notifications) {
      const text = this.errors.notifications ? (this.UI?.tError?.(this.errors.notifications) || this.errors.notifications) : this.t("Only administrators can change notifications.");
      return '<section class="w w-notify" style="grid-column:span 4"><div class="w-head"><div class="w-title"><h3>' + escape(this.t("Notifications")) + '</h3></div></div><p class="note">' + escape(text) + '</p></section>';
    }
    if (!data) return '<section class="w w-notify" style="grid-column:span 4"><div class="w-title"><h3>' + escape(this.t("Notifications")) + '</h3></div><div class="sk" style="height:40px"></div><div class="sk" style="height:40px"></div></section>';
    const value = data.value || {};
    const live = value.live_charging || {}, liveClimate = value.live_climate || {}, liveOpen = value.live_open || {};
    const quiet = value.ui?.quiet || value.rules?.[0]?.quiet || {};
    const quietOn = quiet.on ?? quiet.enabled;
    const devices = (value.live_charging?.devices || []).length;
    const busy = !!this.saving.notifications;
    const off = busy || !value.enabled || !devices;
    return '<section class="w w-notify" style="grid-column:span 4"><div class="w-head"><div class="w-id"><span class="w-ico"><ha-icon icon="mdi:bell-outline" aria-hidden="true"></ha-icon></span><div class="w-title"><h3>' + escape(this.t("Notifications")) + '</h3><p>' + escape(devices ? this.t("{0} phones selected", devices) : this.t("Choose a phone to receive alerts")) + '</p></div></div>'
      + '<span class="chip" data-tone="' + (value.enabled ? "ok" : "off") + '">' + escape(value.enabled ? this.t("On") : this.t("Off")) + '</span></div>'
      + (this.notices.notifications ? '<div class="banner" data-tone="bad"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.notices.notifications) + '</span></div>' : "")
      + '<div class="rows">' + this.toggleRow("notif-master", this.t("Notifications"), this.t("All Companion alerts"), value.enabled === true, busy, "notification") + '</div>'
      /* the three live rules as compact tiles: icon, name, own switch — not three long described rows */
      + '<div class="tiles">'
      + this.switchTile("live-charging", "mdi:flash", this.t("Live charging"), live.enabled === true, off)
      + this.switchTile("live-climate", "mdi:air-conditioner", this.t("Live climate"), liveClimate.enabled === true, off)
      + this.switchTile("live-open", "mdi:car-door", this.t("Left open or unlocked"), liveOpen.enabled === true, off)
      + '</div>'
      + this.row(this.t("Quiet hours"), quietOn ? (quiet.from || "?") + "–" + (quiet.to || "?") : this.t("Off"), quietOn ? this.t(quiet.mode === "skip" ? "Alerts are held back" : "Alerts arrive silently") : this.t("Alerts arrive normally"))
      + '<div class="acts"><button type="button" class="cta" data-act="open:alerts">' + escape(this.t("Manage alerts")) + '</button></div>'
      + '</section>';
  }
  /* The Car logs page's own grouping (imported, not re-implemented), so the preview shows the same entries: a whole charge,
     a preconditioning run, a parking session with its change count, never one row per door. */
  activityGroups(data) {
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
      if (groups.length >= 5) break;
    }
    return groups;
  }
  activityMarkup() {
    const data = this.data.activity;
    if (!data) return '<section class="w w-activity" style="grid-column:span 4"><div class="w-title"><h3>' + escape(this.t("Recent activity")) + '</h3></div><div class="sk" style="height:8px"></div><div class="sk" style="height:52px"></div><div class="sk" style="height:52px"></div></section>';
    const counts = data.counts || {};
    const groups = data.ready === false ? [] : this.activityGroups(data);
    return '<section class="w w-activity" style="grid-column:span 4"><div class="w-head"><div class="w-id"><span class="w-ico"><ha-icon icon="mdi:timeline-clock-outline" aria-hidden="true"></ha-icon></span><div class="w-title"><h3>' + escape(this.t("Recent activity")) + '</h3><p>' + escape(this.t("Last 7 days")) + '</p></div></div></div>'
      + this.errorMarkup("activity")
      /* a proportional bar of the real category counts, then the same numbers as its key */
      + this.distribution(counts)
      + (groups.length
        ? '<div class="ev">' + groups.map(group => {
          const stamp = group.when || this.when(group.last * 1000);
          return '<div class="ev-row"><span class="ev-ico" data-cat="' + escape(group.cat) + '" style="--tone:' + escape(group.tone) + '"><ha-icon icon="' + escape(group.icon) + '" aria-hidden="true"></ha-icon></span><div class="ev-txt"><strong>' + escape(group.head) + '</strong>'
            + (group.sub ? '<small>' + escape(group.sub) + '</small>' : '') + '</div>'
            + '<span class="ev-stamp">' + escape(stamp) + (group.badge ? '<small>' + escape(group.badge) + '</small>' : '') + '</span></div>';
        }).join("") + '</div>'
        : '<div class="empty"><ha-icon icon="mdi:timeline-clock-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("Nothing recorded in these 7 days.")) + '</span></div>')
      + '<div class="acts"><button type="button" class="cta" data-act="open:activity">' + escape(this.t("View timeline")) + '</button></div>'
      + '</section>';
  }
  maintMarkup() {
    const data = this.data.maintenance;
    if (this.errors.maintenance) return '<section class="w w-maint" style="grid-column:1/-1"><div class="w-title"><h3>' + escape(this.t("Maintenance")) + '</h3></div>' + this.errorMarkup("maintenance") + '</section>';
    if (!data) return '<section class="w w-maint" style="grid-column:1/-1"><div class="w-title"><h3>' + escape(this.t("Maintenance")) + '</h3></div><div class="sk" style="height:14px"></div></section>';
    const summary = data.summary || {};
    const counts = data.counts || summary.counts || {};
    const status = summary.status || "setup_required";
    const tone = STATUS_TONE[status] || "off";
    const due = [summary.due_date ? this.dateOnly(summary.due_date) : "", summary.remaining_km !== null && summary.remaining_km !== undefined ? this.n(summary.remaining_km, 0) + " km" : "", summary.remaining_days !== null && summary.remaining_days !== undefined ? this.t(summary.remaining_days === 1 ? "{0} day" : "{0} days", this.n(summary.remaining_days, 0)) : ""].filter(Boolean).join(" · ");
    const left = status === "overdue" ? this.t("Overdue") : summary.remaining_days !== null && summary.remaining_days !== undefined ? this.t(summary.remaining_days === 1 ? "{0} day left" : "{0} days left", this.n(summary.remaining_days, 0)) : "";
    return '<section class="w w-maint" data-tone="' + (tone === "bad" ? "bad" : tone === "warn" ? "warn" : "") + '" style="grid-column:1/-1"><div class="w-head"><div class="w-id"><span class="w-ico"><ha-icon icon="mdi:wrench-outline" aria-hidden="true"></ha-icon></span><div class="w-title"><h3>' + escape(this.t("Maintenance")) + '</h3><p>' + escape(this.t("Service schedule and history")) + '</p></div></div><span class="chip" data-tone="' + tone + '">' + escape(this.t(STATUS_TEXT[status] || status)) + '</span></div>'
      + this.errorMarkup("maintenance")
      + (data.enabled === false
        ? '<p class="note">' + escape(this.t("Maintenance is disabled")) + '</p>'
        : '<div class="hero word"><b>' + escape(summary.name ? this.t(summary.name) : this.t("Setup required")) + '</b><em>' + escape(left) + '</em><small>' + escape(due) + '</small></div>'
        + ((counts.due_soon || counts.overdue || summary.attention) ? '<p class="note">' + escape(this.t("Due soon / Overdue") + ": " + this.n(counts.due_soon || 0, 0) + " / " + this.n(counts.overdue || 0, 0) + (summary.attention ? " · " + this.t("{0} more items need attention", summary.attention) : "")) + '</p>' : ''))
      + '<div class="acts"><button type="button" class="cta" data-act="open:maintenance">' + escape(this.t("Open maintenance")) + '</button>'
      + (this.admin() ? '<button type="button" class="ghost" data-act="open:record">' + escape(this.t("Record Service")) + '</button>' : "") + '</div>'
      + '</section>';
  }
  row(label, value, note) {
    return '<div class="row"><span class="rw-lab">' + escape(label) + (note ? '<small>' + escape(note) + '</small>' : '') + '</span><span class="rw-val">' + escape(value ?? "–") + '</span></div>';
  }
  toggleRow(key, label, note, checked, disabled, focusGroup) {
    const state = this.saving[key] ? " • " + this.t("Saving…") : "";
    return '<div class="row"><span class="rw-lab">' + escape(label) + (note ? '<small>' + escape(note) + state + '</small>' : '') + '</span>'
      + '<label class="ccsw"><input type="checkbox" role="switch" data-toggle="' + key + '" data-focus-key="' + key + '"' + (checked ? " checked" : "") + (disabled ? " disabled" : "") + ' aria-label="' + escape(label) + '"><span class="sw" aria-hidden="true"></span></label></div>';
  }
  /* A compact live-rule tile: icon, name and its own switch, the whole tile tinted when the rule is on. */
  switchTile(key, icon, label, checked, disabled) {
    return '<div class="tile" data-on="' + checked + '"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon><strong>' + escape(label) + '</strong>'
      + '<label class="ccsw"><input type="checkbox" role="switch" data-toggle="' + key + '" data-focus-key="' + key + '"' + (checked ? " checked" : "") + (disabled ? " disabled" : "") + ' aria-label="' + escape(label) + '"><span class="sw" aria-hidden="true"></span></label></div>';
  }
  /* Real category counts only: a zero total draws no bar rather than a decorative one. */
  distribution(counts) {
    const cats = [["security", "Security", "var(--ds-info,121,173,255)"], ["charging", "Charging", "var(--ds-ok,52,211,153)"], ["others", "Others", "var(--ds-warn,250,204,21)"]];
    const total = cats.reduce((sum, [key]) => sum + Number(counts[key] || 0), 0);
    const bar = total ? cats.filter(([key]) => Number(counts[key] || 0)).map(([key, , colour]) => '<i style="width:' + ((Number(counts[key]) / total) * 100).toFixed(1) + '%;background:rgb(' + colour + ')"></i>').join("") : "";
    return '<div class="dist" aria-hidden="true">' + bar + '</div><div class="dist-key">'
      + cats.map(([key, label, colour]) => '<span><i style="background:rgb(' + colour + ')"></i>' + escape(this.t(label)) + ' ' + this.n(counts[key] || 0, 0) + '</span>').join("") + '</div>';
  }
  overviewMarkup() { return this.buildBody(); }

  /* ---------- settings ---------- */
  settingsMarkup() {
    const categories = [
      ["card", "mdi:card-account-details-outline", "Card & Appearance", "Layout, colours, vehicle options and the real preview", "legacy:settings", this.page?.config?.companion_design ? this.t("Design selected") : this.t("Card profile")],
      ["charger", "mdi:ev-plug-type2", "Charger Setup", "Charger, stop control, sensors and the stop direction", "open:charger-setup", this.chargerName()],
      ["tariffs", "mdi:cash-multiple", "Charging Profiles & Tariffs", "Locations, prices and free or paid charging", "legacy:chargers", this.t("Charging profiles")],
      ["protection", "mdi:shield-battery", "Automation Protection", "Battery protection and advanced retry rules", "open:protection", this.data.precondition?.config?.battery?.enabled ? this.t("Active") : this.t("Off")],
      ["maintenance", "mdi:wrench-cog-outline", "Maintenance Setup", "Intervals, driving conditions and reminders", "open:maintenance", this.data.maintenance?.enabled === false ? this.t("Disabled") : this.t("Enabled")],
      ["data", "mdi:database-cog-outline", "Data Management", "Backups, Recorder recovery and deleted charges", "legacy:data", this.t("History and backups")],
      ["system", "mdi:stethoscope", "System & Diagnostics", "Checks, sensors, versions and copies", "open:diagnostics", this.data.health ? this.t("Healthy") : this.t("Not checked")],
    ];
    return '<div class="cat-grid">' + categories.map(([id, icon, title, text, action, status]) =>
      '<button type="button" class="cat" data-act="' + action + '" data-cat="' + id + '"><span class="cat-ico"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon></span><span class="cat-text"><b>' + escape(this.t(title)) + '</b><small>' + escape(this.t(text)) + '</small></span><em>' + escape(status || "") + '</em></button>').join("")
      + '</div>'
      + '<section class="w" style="margin-top:var(--gap)"><div class="w-head"><div class="w-title"><h3>' + escape(this.t("Quick access")) + '</h3><p>' + escape(this.t("The same editors the Overview opens")) + '</p></div></div><div class="cat-grid">'
      + [["mdi:bell-outline", "Alert Center", "open:alerts"], ["mdi:calendar-clock", "Schedule Manager", "open:schedules"], ["mdi:speedometer", "Charge Limit", "open:charge"], ["mdi:wrench", "Maintenance", "open:maintenance"], ["mdi:stethoscope", "Diagnostics", "open:diagnostics"]]
        .map(([icon, title, action]) => '<button type="button" class="act-tile" data-act="' + action + '"><ha-icon icon="' + icon + '" aria-hidden="true"></ha-icon><span>' + escape(this.t(title)) + '</span></button>').join("")
      + '</div></section>';
  }

  /* ---------- overlay host ---------- */
  sheetSpec(kind) {
    const modules = {
      alerts: ["Alert Center", "wide", async body => (await import("./companion-notifications.js")).mountNotifications(this.page, body)],
      schedules: ["Preconditioning", "wide", async body => (await import("./companion-precondition.js")).mountPrecondition(body, { mode: "settings", request: (op, data) => this.page.request(op, data, this.owner()), t: this.UI.t, loaderHtml: this.UI.loaderHtml, loaderCss: this.UI.loaderCss, admin: this.admin(), notify: (message, error) => this.page.status?.(message, error ? "error" : "success"), getHass: () => this.hass })],
      protection: ["Automation Protection", "wide", async body => (await import("./companion-precondition.js")).mountPrecondition(body, { mode: "settings", request: (op, data) => this.page.request(op, data, this.owner()), t: this.UI.t, loaderHtml: this.UI.loaderHtml, loaderCss: this.UI.loaderCss, admin: this.admin(), notify: (message, error) => this.page.status?.(message, error ? "error" : "success"), getHass: () => this.hass, scrollTo: "schedules" })], /* the protection editor lives beside the schedules */
      charge: ["Charge Limit", "standard", async body => (await import("./companion-charger.js")).mountCharger(this.page, body)],
      "charger-setup": ["Charger Setup", "standard", async body => (await import("./companion-charger.js")).mountCharger(this.page, body)],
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
    if (kind === "alerts" || kind === "schedules" || kind === "protection" || kind === "charge" || kind === "charger-setup" || kind === "maintenance" || kind === "activity" || kind === "diagnostics" || kind === "energy" || kind === "fuel" || kind === "plan") return this.openSheet(kind);
    if (kind === "record") return this.openSheet("maintenance");
    return Promise.resolve();
  }
  async openSheet(kind) {
    const spec = this.sheetSpec(kind);
    if (!spec) return;
    /* a shortcut inside a sheet (Charge Limit -> Charger Setup) replaces the open sheet instead of stacking a second one */
    if (this.sheetOpen) { if (this.sheetKind === kind) return; this.closeSheet(true); }
    if (kind === "energy" || kind === "fuel") { this.energyMode = kind; this.energyKind = kind; }
    this.sheetKind = kind;
    this.opener = this.shadowRoot.activeElement;
    const veil = this.shadowRoot.querySelector(".cc-veil");
    if (!veil) return;
    this.sheetOpen = true;
    veil.hidden = false; veil.dataset.size = spec.size;
    const more = kind === "charge" ? '<button type="button" class="sh-more" data-act="open:charger-setup">' + escape(this.t("Charger setup")) + '</button>' : "";
    veil.innerHTML = '<div class="cc-sheet" data-kind="' + kind + '" data-size="' + spec.size + '" role="dialog" aria-modal="true" aria-label="' + escape(this.t(spec.title)) + '"><header class="sh"><h2>' + escape(this.t(spec.title)) + '</h2>' + more + '<button type="button" class="x" data-act="close" aria-label="' + escape(this.t("Close")) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></header><div class="sh-body" tabindex="-1"></div></div>';
    const body = veil.querySelector(".sh-body");
    const close = veil.querySelector(".x");
    close.focus({ preventScroll: true });
    if (kind === "energy" || kind === "fuel") { this.energy = { tab: kind, location: "", sort: "newest", rows: [], more: false, next: null, page: null, loading: true, error: "" }; this.paintEnergy(); await this.loadSessions(); return; }
    if (kind === "plan") { body.innerHTML = this.planMarkup(); return; }
    /* the canonical module paints its own loading state; the host must be empty so nothing of ours stays above it */
    body.replaceChildren();
    try {
      const handle = await spec.mount(body);
      if (!this.sheetOpen) { handle?.destroy?.(); return; }
      this.sheetHandle = handle;
    } catch (error) {
      body.innerHTML = '<p role="alert">' + escape(this.UI?.tError?.(error?.message) || error?.message || String(error)) + '</p>';
      this.page.status?.(error?.message || String(error), "error");
    }
  }
  closeSheet(fromDestroy = false) {
    if (!this.sheetOpen) return;
    this.sheetOpen = false;
    const handle = this.sheetHandle; this.sheetHandle = null;
    try { handle?.destroy?.(); } catch (_) { /* a closed editor must never block the dashboard */ }
    const veil = this.shadowRoot.querySelector(".cc-veil");
    if (veil) { veil.hidden = true; veil.replaceChildren(); }
    this.energy = null;
    if (!fromDestroy) { try { this.opener?.focus?.({ preventScroll: true }); } catch (_) { /* focus return is best effort */ } this.load({ silent: true }); }
  }
  planMarkup() {
    const plan = this.data.plan;
    if (!plan) return '<p class="note">' + escape(this.t("The charge plan could not be read.")) + '</p>';
    if (plan.available === false) return '<p class="note">' + escape(this.t("This car does not report a charge plan.")) + '</p>';
    const plans = plan.plans || [];
    const rows = plans.map(item => this.row((item.start || "?") + "–" + (item.end || "?"), (plan.active || []).includes(item.id) ? this.t("On") : this.t("Off"), (item.days || []).length ? (item.days || []).map(day => this.t(DOW[day] || "")).join(", ") : ""));
    return '<div class="rows">' + (rows.join("") || this.row(this.t("Charge plan"), this.t("Not set"), "")) + '</div>'
      + (plan.mismatch ? '<div class="banner"><ha-icon icon="mdi:alert-outline" aria-hidden="true"></ha-icon><span>' + escape(this.t("The car and Companion disagree about the plan.")) + '</span></div>' : "")
      + '<p class="note">' + escape(this.t("The plan is set by the car. Companion reads it here; change it on the vehicle card so the car stays the single owner.")) + '</p>';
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
  onClick(event) {
    const veil = event.target.closest(".cc-veil");
    if (veil && event.target === veil) { this.closeSheet(); return; }
    const energyButton = event.target.closest("[data-eact]");
    if (energyButton && energyButton.tagName !== "SELECT") { this.onEnergy(energyButton); return; }
    const button = event.target.closest("[data-act]");
    if (!button) return;
    const action = button.dataset.act || "";
    try {
      if (action === "legacy") { this.closeSheet(); this.page.navigateMode("settings"); return; }
      if (action.startsWith("legacy:")) { const mode = action.slice(7); this.closeSheet(); this.page.navigateMode(mode === "data" ? "history" : mode); return; }
      if (action.startsWith("view:")) { this.view = action.slice(5); this.paint(); return; }
      if (action === "close") { this.closeSheet(); return; }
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
    if (target.hasAttribute("data-period")) { this.period = target.value; this.paint(); this.load({ silent: false }); return; }
    if (target.dataset.toggle) {
      const on = !!target.checked;
      const key = target.dataset.toggle;
      target.disabled = true;
      try {
        if (key === "sched-master") await this.savePrecondition({ scheduling_enabled: on });
        else await this.saveNotifications(key, on);
      } finally { target.disabled = false; }
    }
  }
  onKey(event) {
    if (!this.sheetOpen) return;
    if (event.key === "Escape") {
      if (this.page?.shadowRoot?.querySelector("dialog[open]")) return; /* a nested editor closes itself first */
      event.preventDefault(); event.stopPropagation(); this.closeSheet(); return;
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
