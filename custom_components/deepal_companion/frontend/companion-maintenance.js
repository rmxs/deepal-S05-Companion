/* Maintenance workspace: one module for the Classic panel page and the Control Center sheet.
   Three destinations (Overview, Service history, Setup) and focused editors (Record Service, one maintenance item) that
   replace the destination in the same workspace: no stacked dialogs, one scroll container (the page or the sheet).
   Every figure is calculated by the backend (maintenance.py); this module only shows it and sends the existing operations
   (maintenance_get, maintenance_patch, maintenance_record_save, maintenance_record_remove). Reminders are delivered by the
   shared notification settings, so this workspace only links to them. */
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const STATUS_TONE={ok:'ok',due_soon:'warn',due:'warn',overdue:'bad',setup_required:'off',unavailable:'off',disabled:'off'};
const STATUS_NAME={ok:'OK',due_soon:'Due soon',due:'Due',overdue:'Overdue',setup_required:'Setup required',unavailable:'Unavailable',disabled:'Disabled'};
const ACTION_NAME={inspected:'Inspected',adjusted:'Adjusted',replaced:'Replaced',cleaned:'Cleaned',serviced:'Serviced'};
const KIND_NAME={inspection:'Inspection',adjustment:'Adjustment',replacement:'Replacement',recommended_replacement:'Recommended replacement',cleaning:'Cleaning',service:'Service'};
const KIND_ACTION={inspection:'inspected',adjustment:'adjusted',replacement:'replaced',recommended_replacement:'replaced',cleaning:'cleaned',service:'serviced'};
const CAT_ICON={general:'mdi:car-wrench',engine:'mdi:engine-outline',drivetrain:'mdi:car-electric-outline',high_voltage:'mdi:lightning-bolt-outline',brakes_wheels:'mdi:car-brake-abs',chassis:'mdi:steering',electrical:'mdi:car-battery',climate:'mdi:air-conditioner',cooling:'mdi:coolant-temperature'};
const has=n=>n!==null&&n!==undefined;
const RANK={disabled:0,setup_required:0,unavailable:0,ok:1,due_soon:2,due:3,overdue:4};
const TABS=[['overview','Overview'],['schedule','Schedule'],['history','History'],['setup','Setup']];
/* item icons for the schedule and Record Service lists; anything not listed uses its category icon */
const ITEM_ICON={general_service:'mdi:car-wrench',engine_oil:'mdi:oil',engine_oil_filter:'mdi:filter-outline',engine_air_filter:'mdi:air-filter',spark_plugs:'mdi:flash-outline',engine_thermostat:'mdi:thermometer',fuel_system:'mdi:gas-station-outline',carbon_canister:'mdi:filter-variant',hv_battery:'mdi:car-battery',battery_insulation:'mdi:shield-outline',battery_cell_voltage:'mdi:sine-wave',hv_wiring:'mdi:cable-data',brake_fluid:'mdi:water-outline',brake_pads_discs:'mdi:car-brake-alert',brake_lines:'mdi:pipe',tyres:'mdi:tire',wheels_nuts:'mdi:nut',steering_system:'mdi:steering',handbrake:'mdi:car-brake-parking',electrical_lighting:'mdi:car-light-high',cabin_filter:'mdi:air-filter',ac_system:'mdi:snowflake',coolant:'mdi:coolant-temperature'};

const styles=`
.mt{--mt-ac:var(--cp-accent,var(--primary-color,#29c99a));--mt-ac-ink:var(--cp-ink,#0b1510);--mt-line:var(--cp-off-line,var(--divider-color,#42464a));--mt-card:color-mix(in srgb,var(--primary-text-color,#eee) 3.5%,transparent);--mt-soft:color-mix(in srgb,var(--primary-text-color,#eee) 5%,transparent);--mt-r:16px;
 --mt-tone:var(--pc-service,236,138,96);--mt-blue:var(--pc-climate,96,165,250);--mt-ok:var(--ds-ok,52,211,153);--mt-warn:var(--ds-warn,250,204,21);--mt-bad:var(--ds-bad,248,113,113);
 container:mt/inline-size;display:block;width:100%;max-width:1180px;margin:0 auto;color:var(--primary-text-color);font-size:14px;line-height:1.4}
.mt *{box-sizing:border-box}
.mt label{margin:0}  /* the panel stylesheet gives every label a 14px margin */
.mt p{margin:0}
.mt ha-icon{--mdc-icon-size:20px;flex:none}
.mt button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.mt button:disabled{cursor:default;opacity:.5}
.mt :focus-visible{outline:2px solid var(--mt-ac);outline-offset:2px}
.mt .note{font-size:12.5px;line-height:1.5;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .err{margin:0 0 12px;padding:10px 12px;border-radius:12px;font-size:13px;color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));background:rgba(var(--mt-bad),.1)}
.mt .ok-note{margin:0 0 12px;padding:10px 12px;border-radius:12px;font-size:13px;color:color-mix(in srgb,rgb(var(--mt-ok)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));background:rgba(var(--mt-ok),.1)}
.mt .chip{display:inline-flex;align-items:center;flex:none;padding:3px 10px;border-radius:999px;font-size:11.5px;font-weight:650;white-space:nowrap;border:1px solid var(--mt-line);color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .chip.ok{color:color-mix(in srgb,rgb(var(--mt-ok)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));border-color:rgba(var(--mt-ok),.35);background:rgba(var(--mt-ok),.1)}
.mt .chip.warn{color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));border-color:rgba(var(--mt-warn),.4);background:rgba(var(--mt-warn),.1)}
.mt .chip.bad{color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));border-color:rgba(var(--mt-bad),.4);background:rgba(var(--mt-bad),.1)}
.mt .dot{width:9px;height:9px;border-radius:50%;flex:none;background:var(--secondary-text-color)}
.mt .dot.ok{background:rgb(var(--mt-ok))}.mt .dot.warn{background:rgb(var(--mt-warn))}.mt .dot.bad{background:rgb(var(--mt-bad))}
.mt .ico{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;background:var(--mt-soft);border:1px solid var(--mt-line);color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .ico ha-icon{--mdc-icon-size:20px}
.mt .ico.tone{color:color-mix(in srgb,rgb(var(--mt-tone)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));background:rgba(var(--mt-tone),.13);border-color:rgba(var(--mt-tone),.22)}
/* destinations */
.mt .mt-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 14px}
.mt .tabs{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:4px;padding:4px;border-radius:14px;border:1px solid var(--mt-line);background:var(--mt-soft);min-width:0;flex:1 1 100%}
.mt .tabs button{min-height:36px;padding:0 10px;border:1px solid transparent;border-radius:10px;background:transparent;font-size:13px;font-weight:600;color:var(--cp-muted-text,var(--secondary-text-color));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .15s,color .15s,border-color .15s}
.mt .tabs button:hover{color:var(--primary-text-color)}
.mt .tabs button[aria-selected=true]{background:var(--mt-ac);color:var(--mt-ac-ink)}
.mt .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 18px;border-radius:12px;border:1px solid var(--mt-line);background:var(--mt-soft);font-weight:650;font-size:13.5px;white-space:nowrap;transition:background .15s,border-color .15s,filter .15s}
.mt .btn:hover:not(:disabled){border-color:color-mix(in srgb,var(--mt-ac) 50%,var(--mt-line))}
.mt .btn.primary{background:var(--mt-ac);border-color:transparent;color:var(--mt-ac-ink)}
.mt .btn.primary:hover:not(:disabled){filter:brightness(1.06)}
.mt .btn.quiet{border-color:transparent;background:transparent;color:var(--cp-accent-text,var(--mt-ac));padding:0 8px;min-height:36px}
.mt .btn.danger{color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .btn ha-icon{--mdc-icon-size:18px}
.mt .row-actions{display:flex;gap:8px;flex-wrap:wrap}
.mt .actions{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:10px}
.mt .actions.one{grid-template-columns:minmax(0,1fr)}
/* surfaces */
.mt .grid{display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
.mt .card{border:1px solid var(--mt-line);border-radius:var(--mt-r);background:var(--mt-card);padding:14px;min-width:0}
.mt .card>h3,.mt .sec-h{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px;font-size:14px;font-weight:700}
.mt .sec-h small{font-weight:500;font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .sec-h .lbl{display:flex;align-items:baseline;gap:6px;min-width:0}
/* next service: ring gauge and fact tiles */
.mt .svc{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;padding:16px;background:radial-gradient(120% 90% at 0% 0%,rgba(var(--mt-tone),.10),transparent 60%),var(--mt-card)}
.mt .ring{position:relative;width:min(188px,100%);aspect-ratio:1;margin:0 auto}
.mt .ring svg{display:block;width:100%;height:100%;overflow:visible}
.mt .ring .trk{fill:none;stroke:color-mix(in srgb,var(--primary-text-color,#eee) 11%,transparent);stroke-width:10;stroke-linecap:round}
.mt .ring .val{fill:none;stroke-width:10;stroke-linecap:round;transition:stroke-dashoffset .5s ease}
.mt .ring .mid{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;text-align:center;gap:1px;padding:18px}
.mt .ring .mid ha-icon{--mdc-icon-size:26px;color:color-mix(in srgb,rgb(var(--mt-tone)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));margin-bottom:4px}
.mt .ring .mid span{font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .ring .mid b{font-size:30px;line-height:1.05;font-weight:760;letter-spacing:-.03em;font-variant-numeric:tabular-nums;white-space:nowrap}
.mt .ring .mid b small{font-size:17px;font-weight:650;letter-spacing:0;margin-left:3px}
.mt .ring .mid b.bad{color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.mt .ring .mid b.warn{color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .ring .mid em{font-style:normal;font-size:13px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .ring .mid em strong{color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));font-weight:700}
.mt .ring .mid em strong.ok{color:var(--primary-text-color)}
.mt .tiles{display:grid;gap:8px;align-content:center;min-width:0}
.mt .tile{display:flex;align-items:center;gap:12px;min-width:0;padding:10px 12px;border-radius:14px;border:1px solid var(--mt-line);background:var(--mt-soft)}
.mt .tile .ico{width:38px;height:38px;border-radius:11px;background:transparent}
.mt .tile div{min-width:0;flex:1}
.mt .tile strong{display:block;font-size:13.5px;font-weight:650;overflow-wrap:anywhere}
.mt .tile small{display:block;font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color));overflow-wrap:anywhere}
.mt .svc-top{display:flex;align-items:center;justify-content:space-between;gap:10px;grid-column:1/-1}
.mt .svc-top .eyebrow{font-size:12px;font-weight:600;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .attn{grid-column:1/-1;display:flex;align-items:center;gap:8px;font-size:12.5px;color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .attn ha-icon{--mdc-icon-size:18px}
/* upcoming work chips */
.mt .wchips{display:flex;flex-wrap:wrap;gap:8px}
.mt .wchip{display:inline-flex;align-items:center;gap:7px;min-height:38px;max-width:100%;padding:0 12px 0 9px;border-radius:12px;border:1px solid var(--mt-line);background:var(--mt-soft);font-size:12.5px;font-weight:600;text-align:left;transition:border-color .15s,background .15s}
.mt .wchip:hover{border-color:color-mix(in srgb,var(--mt-ac) 50%,var(--mt-line))}
.mt .wchip ha-icon{--mdc-icon-size:18px;color:color-mix(in srgb,rgb(var(--mt-ok)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .wchip.warn ha-icon{color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.mt .wchip.bad ha-icon{color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.mt .wchip.off ha-icon{color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .wchip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mt .last{display:flex;align-items:center;gap:12px;min-width:0}
.mt .last div{flex:1;min-width:0}
.mt .last strong{display:block;font-size:13.5px}
.mt .last small{display:block;font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color));overflow-wrap:anywhere}
/* schedule */
.mt .grp+.grp{margin-top:14px}
.mt .grp-h{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .grp-h ha-icon{--mdc-icon-size:16px;color:color-mix(in srgb,rgb(var(--mt-tone)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .grp-h small{margin-left:auto;font-size:11.5px;font-weight:500;letter-spacing:0;text-transform:none}
.mt .task{display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;align-items:center;gap:12px;width:100%;min-height:56px;padding:8px 12px;margin:0;border:1px solid var(--mt-line);border-radius:14px;background:var(--mt-soft);text-align:left;transition:border-color .15s,background .15s}
.mt .task+.task{margin-top:6px}
.mt .task:hover{border-color:color-mix(in srgb,var(--mt-ac) 45%,var(--mt-line))}
.mt .task .ico{width:36px;height:36px;border-radius:11px;background:transparent}
.mt .task strong{display:block;font-size:13.5px;font-weight:650;overflow-wrap:anywhere}
.mt .task small{display:block;font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color));overflow-wrap:anywhere}
.mt .task .bar{margin-top:6px;max-width:260px}
.mt .task .left{font-size:12.5px;color:var(--cp-muted-text,var(--secondary-text-color));text-align:right;white-space:nowrap}
.mt .task .left.bad{color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.mt .task .left.warn{color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .task .go{--mdc-icon-size:18px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .task.off{background:transparent}
.mt .task.off strong{color:var(--cp-muted-text,var(--secondary-text-color));font-weight:550}
.mt .bar{position:relative;height:5px;border-radius:999px;background:color-mix(in srgb,var(--primary-text-color,#eee) 10%,transparent);overflow:hidden}
.mt .bar i{position:absolute;inset:0 auto 0 0;border-radius:inherit;background:rgb(var(--mt-ok))}
.mt .bar.warn i{background:rgb(var(--mt-warn))}.mt .bar.bad i{background:rgb(var(--mt-bad))}
/* history */
.mt .rec{border:1px solid var(--mt-line);border-radius:14px;background:var(--mt-card)}
.mt .rec+.rec{margin-top:8px}
.mt .rec>summary{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:12px;padding:10px 12px;cursor:pointer;list-style:none}
.mt .rec>summary::-webkit-details-marker{display:none}
.mt .rec strong{display:block;font-size:13.5px}
.mt .rec small{display:block;font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color));overflow-wrap:anywhere}
.mt .rec .amt{font-weight:650;font-size:13px;white-space:nowrap}
.mt .rec .body{padding:0 12px 12px;display:grid;gap:10px}
.mt .pills{display:flex;flex-wrap:wrap;gap:6px}
.mt .mtr-chips{display:flex;flex-wrap:wrap;gap:6px;min-height:34px}.mt .mtr-chip{display:inline-flex;align-items:center;gap:6px;min-height:34px;padding:0 12px;border-radius:999px;border:1px solid var(--divider-color);background:transparent;color:inherit;font:inherit;font-size:12.5px;cursor:pointer}
.mt .mtr-chip[aria-pressed=true]{background:rgba(var(--cc-ac-rgb,45,212,170),.16);border-color:rgba(var(--cc-ac-rgb,45,212,170),.5)}.mt .mtr-add{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.mt .mtr-add input{width:110px;min-height:40px}
.mt .mtr-sw{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0}.mt .mtr-sec{display:grid;gap:8px;margin:12px 0 0}.mt .mtr-sec h4{margin:0;font-size:13px}
.mt .pill{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:var(--mt-soft);border:1px solid var(--mt-line);font-size:12px}
.mt .pill em{font-style:normal;color:var(--cp-muted-text,var(--secondary-text-color))}
/* forms */
.mt .fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.mt .fld{display:grid;align-content:start;gap:6px;min-width:0;font-size:12.5px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .fld.span{grid-column:1/-1}
.mt input:not([type=checkbox]),.mt select,.mt textarea{display:block;width:100%;min-width:0;min-height:44px;margin:0;padding:9px 12px;border-radius:12px;border:1px solid var(--mt-line);background:color-mix(in srgb,var(--primary-text-color,#eee) 4%,transparent);color:var(--primary-text-color);font:inherit;font-size:14px;color-scheme:var(--deepal-scheme,dark)}
.mt select{appearance:none;-webkit-appearance:none;padding-right:34px;background-image:linear-gradient(45deg,transparent 50%,currentColor 50%),linear-gradient(135deg,currentColor 50%,transparent 50%);background-position:calc(100% - 17px) 52%,calc(100% - 12px) 52%;background-size:5px 5px;background-repeat:no-repeat}
.mt textarea{min-height:64px;resize:vertical}
.mt [aria-invalid=true]{border-color:rgb(var(--mt-bad))!important}
.mt input:focus,.mt select:focus,.mt textarea:focus{outline:none;border-color:var(--mt-ac);box-shadow:0 0 0 3px color-mix(in srgb,var(--mt-ac) 22%,transparent)}
/* switches are the shared panel switch (.sw, .sw.on) */
.mt .sw{appearance:none;-webkit-appearance:none;cursor:pointer}
.mt .sw-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px}
.mt .sw-row>span{display:flex;align-items:center;gap:12px;min-width:0}
.mt .sw-row strong{display:block;font-size:14px;font-weight:650}.mt .sw-row small{display:block;font-size:12px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .kv{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0 0;margin-top:10px;border-top:1px solid var(--mt-line);font-size:13px}
.mt .kv span{color:var(--cp-muted-text,var(--secondary-text-color))}
/* focused editors */
.mt .ed{display:grid;gap:12px}
.mt .ed-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;padding:8px 0;background:var(--mt-bg,var(--card-background-color,#1c1c1c));box-shadow:0 -24px 0 var(--mt-bg,var(--card-background-color,#1c1c1c))}
.mt .ed-head div{flex:1;min-width:0}
.mt .ed-head h2{margin:0;font-size:18px;font-weight:750;overflow-wrap:anywhere}
.mt .ed-head p{font-size:12.5px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .icon-btn{display:grid;place-items:center;flex:none;width:44px;height:44px;padding:0;border-radius:12px;border:1px solid var(--mt-line);background:transparent}
.mt .in2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.mt .tin{display:flex;align-items:center;gap:12px;min-width:0;padding:8px 12px 8px 8px;border-radius:14px;border:1px solid var(--mt-line);background:var(--mt-soft)}
.mt .tin:focus-within{border-color:var(--mt-ac)}
.mt .tin .ico{background:transparent}
.mt .tin label{display:grid;gap:0;flex:1;min-width:0;font-size:11.5px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .tin input,.mt .tin textarea{min-height:30px;padding:2px 0;border:0;background:transparent;font-size:16px;font-weight:650;box-shadow:none!important}
.mt .tin .unit{font-size:13px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .tin.notes{align-items:flex-start}
.mt .tin.notes textarea{font-size:14px;font-weight:450;min-height:48px}
.mt .list-h{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:4px}
.mt .list-h h3{margin:0;flex:1;min-width:0;font-size:15px;font-weight:700}
.mt .count{display:inline-flex;align-items:center;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:color-mix(in srgb,var(--mt-ac) 18%,transparent);color:var(--cp-accent-text,var(--mt-ac));white-space:nowrap}
.mt .ilist{border:1px solid var(--mt-line);border-radius:14px;background:var(--mt-bg,transparent);padding:4px 6px;overflow:auto;overscroll-behavior:contain}
.mt .ig-h{position:sticky;top:-4px;z-index:1;display:flex;align-items:center;gap:7px;padding:9px 8px 5px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--cp-muted-text,var(--secondary-text-color));background:var(--mt-bg,var(--card-background-color,#1c1c1c))}
.mt .ig-h ha-icon{--mdc-icon-size:15px;color:color-mix(in srgb,rgb(var(--mt-tone)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .pick{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;align-items:center;gap:10px;min-height:50px;padding:6px 8px;border-radius:11px;transition:background .15s}
.mt .pick+.pick{border-top:1px solid color-mix(in srgb,var(--mt-line) 60%,transparent)}
.mt .pick.on{background:color-mix(in srgb,var(--mt-ac) 7%,transparent)}
.mt .pick label{display:contents;cursor:pointer}
.mt .pick input[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;width:22px;height:22px;margin:0;border-radius:7px;border:2px solid color-mix(in srgb,var(--primary-text-color,#eee) 30%,transparent);background:transparent;cursor:pointer}
.mt .pick input[type=checkbox]:checked{background:var(--mt-ac);border-color:var(--mt-ac)}
.mt .pick input[type=checkbox]:checked::after{content:'';position:absolute;left:6px;top:2px;width:5px;height:10px;border:solid var(--mt-ac-ink);border-width:0 2.5px 2.5px 0;transform:rotate(45deg)}
.mt .pick .pi{--mdc-icon-size:19px;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .pick.on .pi{color:var(--primary-text-color)}
.mt .pick .nm{font-size:13.5px;font-weight:600;overflow-wrap:anywhere;min-width:0}
.mt .pick .nm .due{display:block;font-size:11px;font-weight:650;color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .pick select{width:auto;min-width:118px;min-height:34px;padding:4px 30px 4px 10px;border-radius:10px;font-size:12.5px;font-weight:600}
.mt .pick .one{display:inline-flex;align-items:center;min-width:118px;min-height:34px;padding:0 10px;border-radius:10px;border:1px solid var(--mt-line);font-size:12.5px;font-weight:600;color:var(--cp-muted-text,var(--secondary-text-color))}
.mt .pick:not(.on) select{opacity:.55}
.mt .ed-foot{position:sticky;bottom:0;z-index:2;display:flex;align-items:center;justify-content:flex-end;gap:10px;flex-wrap:wrap;padding:12px 0 calc(12px + max(env(safe-area-inset-bottom,0px),var(--safe-area-inset-bottom,0px)));margin-top:2px;border-top:1px solid var(--mt-line);background:var(--mt-bg,var(--card-background-color,#1c1c1c));box-shadow:0 48px 0 var(--mt-bg,var(--card-background-color,#1c1c1c))}
.mt .ed-foot .msg{flex:1 1 160px;min-width:0;font-size:12.5px;color:color-mix(in srgb,rgb(var(--mt-bad)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.mt .ed-foot .btn{min-width:132px}
.mt .ed-foot .btn.primary{min-width:180px}
.mt .facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.mt .fact{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:var(--mt-soft);border:1px solid var(--mt-line);min-width:0}
.mt .fact .ico{width:34px;height:34px;border-radius:10px;background:transparent}
.mt .fact span{display:block;font-size:11.5px;color:var(--cp-muted-text,var(--secondary-text-color))}.mt .fact b{display:block;margin-top:1px;font-size:14.5px;overflow-wrap:anywhere}
.mt .row-x{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between}
@container mt (min-width:560px){
 .mt .svc{grid-template-columns:auto minmax(0,1fr);align-items:center;column-gap:20px}
 .mt .ring{width:188px}
 .mt .ilist{max-height:360px}
}
@container mt (min-width:900px){
 .mt .grid.setup{grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
}
@container mt (max-width:460px){
 .mt .card,.mt .svc{padding:12px}
 .mt .fields,.mt .facts{grid-template-columns:minmax(0,1fr)}
 .mt .in2{grid-template-columns:minmax(0,1fr)}
 .mt .task{grid-template-columns:auto minmax(0,1fr) auto;gap:10px}
 .mt .task .left{grid-column:2;grid-row:2;text-align:left;white-space:normal;margin-top:-4px}
 .mt .task .go{grid-row:1/span 2;grid-column:3}
 .mt .task .ico{grid-row:1/span 2}
 .mt .actions{grid-template-columns:minmax(0,1fr)}
 .mt .actions .btn.primary{order:-1}
 .mt .pick{gap:8px}
 .mt .pick select,.mt .pick .one{min-width:0;max-width:118px}
 .mt .list-h h3{flex-basis:100%}
 .mt .ed-foot .msg{flex-basis:100%}
 .mt .ed-foot .msg:empty{display:none}
 .mt .ed-foot .btn{flex:1 1 0;min-width:0}
 .mt .ed-foot .btn.primary{flex:1.4 1 0;min-width:0}
}
@media (prefers-reduced-motion:reduce){.mt *{transition:none!important}}
`;

export async function mountMaintenance(panel,stage,options={}){
  const t=(...args)=>panel.t(...args);
  const host=document.createElement('div');host.className='mt';host.innerHTML='<style>'+styles+'</style><div class="mt-root"></div>';stage.append(host);
  const root=host.querySelector('.mt-root'),owner={...panel.selected},admin=!!panel._hass?.user?.is_admin,embedded=!!options.embedded;
  let dead=false,data=null,busy=false,again=false,unsub=null,timer=null,note='',flash='',historyExtra=[],generation=0,lastSig=null,coalesce=null;
  let view=['overview','schedule','history','setup'].includes(options.view)?options.view:'overview',editor=null,back='overview';
  /* Regional presentation comes from the effective Home Assistant settings (date format, number format, currency). */
  const ui=window.__DEEPAL_COMPANION_UI,localeOf=()=>ui?.numberLocale?ui.numberLocale(panel._hass):panel._hass?.locale?.language||undefined;
  let nf=null,nfKey=null;
  const nfNow=()=>{const key=String(localeOf()??'');if(key!==nfKey){nfKey=key;nf=new Intl.NumberFormat(key||undefined,{maximumFractionDigits:1});}return nf;};
  const num=n=>has(n)?nfNow().format(n):'–',km=n=>has(n)?t('{0} km',nfNow().format(n)):'–';
  const days=n=>!has(n)?'–':t(Math.abs(n)===1?'{0} day':'{0} days',nfNow().format(n));
  const count=n=>t(n===1?'{0} item':'{0} items',nfNow().format(n));
  /* A service date is a calendar day: it never shifts through a time zone, and follows the Home Assistant date format. */
  const date=iso=>{if(!iso)return '–';const shown=ui?.dateOnly?ui.dateOnly(iso,panel._hass):'';if(shown)return shown;const d=new Date(iso+'T00:00:00');return Number.isNaN(d.getTime())?iso:d.toLocaleDateString(localeOf()||undefined,{day:'numeric',month:'short',year:'numeric'});};
  const money=(value,currency)=>has(value)?(ui?.money?ui.money(panel._hass,value,currency,2):'')||(nfNow().format(value)+' '+(currency||'')):'';
  const icon=name=>'<ha-icon icon="'+escape(name)+'" aria-hidden="true"></ha-icon>';
  const chip=status=>'<span class="chip '+(STATUS_TONE[status]||'off')+'">'+escape(t(STATUS_NAME[status]||status))+'</span>';
  const opt=(value,label,sel)=>'<option value="'+escape(value)+'"'+(sel?' selected':'')+'>'+escape(label)+'</option>';
  const dis=admin?'':' disabled';
  const numOrNull=v=>v===''||v==null?null:Number(v);
  const itemOf=id=>(data.items||[]).find(i=>i.id===id);
  const names=()=>({...(data.item_names||{}),...Object.fromEntries((data.items||[]).map(i=>[i.id,i.name]))});
  /* What is left for one item, in the units it actually has: a time-only item never gets a mileage. */
  const left=row=>{
    if(row.status==='overdue')return has(row.remaining_km)&&row.remaining_km<0?t('{0} km overdue',nfNow().format(-row.remaining_km)):has(row.remaining_days)?t(Math.abs(row.remaining_days)===1?'{0} day overdue':'{0} days overdue',nfNow().format(-row.remaining_days)):t('Overdue');
    if(row.status==='due')return t('Service due');
    if(row.status==='setup_required')return t('Setup required');
    if(row.status==='disabled')return t('Disabled');
    return [has(row.remaining_days)?days(row.remaining_days):'',!row.time_only&&has(row.remaining_km)?km(row.remaining_km):''].filter(Boolean).join(' · ');
  };
  const intervalText=item=>[has(item.interval_months)?t('{0} months',item.interval_months):'',!item.time_only&&has(item.interval_km)?km(item.interval_km):''].filter(Boolean).join(' · ')||'–';
  const kinds=x=>(x.kinds||[]).map(k=>t(KIND_NAME[k]||k)).join(' · ');
  /* Elapsed share of the interval, only where both ends are real: the baseline and the due date or due mileage. */
  const timeShare=item=>{if(!item?.base?.date||!item.due_date)return null;const a=Date.parse(item.base.date),b=Date.parse(item.due_date),now=Date.parse(data.today);if(!(b>a)||Number.isNaN(now))return null;return Math.min(1,Math.max(0,(now-a)/(b-a)));};
  const kmShare=item=>{if(item?.time_only||!has(item?.interval_km)||!has(item?.remaining_km)||!item.interval_km)return null;return Math.min(1,Math.max(0,1-item.remaining_km/item.interval_km));};
  const bar=(share,status)=>share===null?'':'<div class="bar '+(STATUS_TONE[status]==='bad'?'bad':STATUS_TONE[status]==='warn'?'warn':'')+'" role="presentation"><i style="width:'+(share*100).toFixed(1)+'%"></i></div>';

  async function call(op,payload){
    busy=true;note='';const mine=++generation;
    try{const fresh=await panel.request(op,payload||{},owner);if(!dead&&mine===generation){generation++;data=fresh;}return true;}
    catch(error){if(!dead&&mine===generation)note=String(error?.message||error||t('The request could not be completed'));return false;}
    finally{busy=false;}
  }
  async function load(){
    if(busy){again=true;return;}busy=true;
    const mine=++generation;
    try{const fresh=await panel.request('maintenance_get',{},owner);if(!dead&&mine===generation){data=fresh;note='';}}
    catch(error){if(!dead&&mine===generation)note=String(error?.message||error);}
    finally{busy=false;if(!dead&&mine===generation)draw();}
    if(!dead&&again&&!busy){again=false;load();}
  }

  /* ----- destinations ----- */
  const tile=(ic,title,sub,attr='')=>`<div class="tile"${attr}><span class="ico">${icon(ic)}</span><div><strong>${escape(title)}</strong><small>${escape(sub)}</small></div></div>`;
  /* The ring shows what is left of the interval that runs out first, only from real baselines; without one it stays empty. */
  function ring(s,lead){
    const shares=[timeShare(lead),kmShare(lead)].filter(x=>x!==null),used=shares.length?Math.max(...shares):null;
    const tone=STATUS_TONE[s.status],left=used===null?0:tone==='bad'?1:1-used;
    const R=78,C=2*Math.PI*R,arc=C*.75,shown=arc*Math.max(0,Math.min(1,left));
    const stroke=tone==='bad'?'rgb(var(--mt-bad))':tone==='warn'?'rgb(var(--mt-warn))':'url(#mtg)';
    let big,unit='';
    if(has(s.remaining_days)){const d=s.remaining_days;big=nfNow().format(Math.abs(d));unit=t(Math.abs(d)===1?'day':'days');}else big='–';
    const over=has(s.remaining_days)&&s.remaining_days<0;
    const kmLine=s.time_only?t('Time-based only'):s.mileage_unavailable&&!has(s.remaining_km)?t('Mileage unavailable'):has(s.remaining_km)?(s.remaining_km<0?t('{0} km overdue',nfNow().format(-s.remaining_km)):''):'';
    return `<div class="ring" data-meter="time" role="img" aria-label="${escape(t('Next service')+': '+(over?t(Math.abs(s.remaining_days)===1?'{0} day overdue':'{0} days overdue',big):days(s.remaining_days)))}">
      <svg viewBox="0 0 188 188" aria-hidden="true"><defs><linearGradient id="mtg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="rgb(var(--mt-blue))"/><stop offset="1" stop-color="rgb(var(--mt-ok))"/></linearGradient></defs>
      <circle class="trk" cx="94" cy="94" r="${R}" stroke-dasharray="${arc.toFixed(1)} ${C.toFixed(1)}" transform="rotate(135 94 94)"/>
      ${shown>0?`<circle class="val" cx="94" cy="94" r="${R}" stroke="${stroke}" stroke-dasharray="${shown.toFixed(1)} ${C.toFixed(1)}" transform="rotate(135 94 94)"/>`:''}</svg>
      <div class="mid">${icon('mdi:wrench-outline')}<span>${escape(over?t('Overdue by'):t('Next service'))}</span><b class="${over?'bad':tone==='warn'?'warn':''}">${escape(big)}<small>${escape(unit)}</small></b>
      ${!s.time_only&&has(s.remaining_km)&&s.remaining_km>=0?`<em data-meter="distance">${escape(t('or'))} <strong class="ok">${escape(km(s.remaining_km))}</strong></em>`:kmLine?`<em data-meter="distance">${escape(kmLine)}</em>`:''}</div></div>`;
  }
  function overview(){
    if(!data.enabled)return `<div class="card"><div class="sw-row"><span><span class="ico tone">${icon('mdi:wrench-outline')}</span><span><strong>${escape(t('Maintenance is disabled'))}</strong><small>${escape(t('Turn maintenance on in Setup to follow service deadlines.'))}</small></span></span><button type="button" class="btn" data-tab="setup">${escape(t('Open setup'))}</button></div></div>`;
    const s=data.summary||{},lead=itemOf(s.item)||null;
    let hero;
    if(!s.item||s.status==='setup_required'){
      hero=`<div class="card svc" data-hero><div class="svc-top"><span class="eyebrow">${escape(t('Next scheduled service'))}</span>${chip('setup_required')}</div><div class="sw-row" style="grid-column:1/-1"><span><span class="ico tone">${icon('mdi:clipboard-text-clock-outline')}</span><span><strong>${escape(t('Setup required'))}</strong><small>${escape(t('Enter the vehicle history in Setup so the deadlines can be calculated.'))}</small></span></span><button type="button" class="btn" data-tab="setup">${escape(t('Open setup'))}</button></div></div>`;
    }else{
      hero=`<div class="card svc" data-hero>${ring(s,lead)}<div class="tiles">
        <div class="svc-top"><span class="eyebrow">${escape(t('Next scheduled service'))}</span>${chip(s.status)}</div>
        ${tile('mdi:calendar-month-outline',t(s.name),t('Due')+': '+date(s.due_date))}
        ${s.time_only?'':tile('mdi:road-variant',t('Due mileage'),km(s.due_km))}
        ${tile('mdi:speedometer',t('Current mileage'),km(data.mileage))}</div>
        ${s.attention?`<p class="attn">${icon('mdi:alert-circle-outline')}<span>${escape(t(s.attention===1?'{0} other item needs earlier attention: {1}':'{0} other items need earlier attention: {1}',s.attention,t(s.attention_item||'')))}</span></p>`:''}</div>`;
    }
    const last=(data.history||[])[0];
    const recent=`<div class="card" data-recent><div class="last"><span class="ico tone">${icon('mdi:history')}</span><div>${last?`<strong>${escape(t('Last service')+': '+date(last.date))}</strong><small>${escape([has(last.km)?km(last.km):'',count((last.items||[]).length),has(last.cost)?money(last.cost,last.currency||data.currency):''].filter(Boolean).join(' · '))}</small>`:`<strong>${escape(t('Last service'))}</strong><small>${escape(t('No service recorded yet.'))}</small>`}</div>${last?`<button type="button" class="btn quiet" data-tab="history">${escape(t('All history'))}${icon('mdi:chevron-right')}</button>`:''}</div></div>`;
    const actions=`<div class="actions${admin?'':' one'}"><button type="button" class="btn" data-tab="schedule">${icon('mdi:format-list-checks')}${escape(t('Service details'))}</button>${admin?`<button type="button" class="btn primary" data-act="record">${icon('mdi:plus')}${escape(t('Record Service'))}</button>`:''}</div>`;
    return `<div class="grid ov">${hero}${upcoming()}${recent}${actions}</div>`;
  }
  const itemIcon=id=>ITEM_ICON[id]||CAT_ICON[itemOf(id)?.category]||'mdi:wrench-outline';
  function upcoming(){
    const items=data.next_items,c=data.counts||{};
    let inner;
    if(items===undefined)inner=`<p class="note">${escape(t('Restart Home Assistant to load the updated Companion backend.'))}</p>`;
    else if(!items.length)inner=`<p class="note">${escape(t('Nothing is scheduled yet.'))}</p>`;
    else inner=`<div class="wchips">${items.map(x=>{const item=itemOf(x.id)||x,tone=STATUS_TONE[x.status]||'off';return `<button type="button" class="wchip ${tone}" data-item="${escape(x.id)}" title="${escape(left({...item,...x}))}">${icon(tone==='bad'?'mdi:alert-circle-outline':tone==='warn'?'mdi:clock-alert-outline':'mdi:check-circle-outline')}<span>${escape(t(x.name))}</span></button>`;}).join('')}</div>`;
    const flags=[c.overdue?t(c.overdue===1?'{0} overdue':'{0} overdue',c.overdue):'',(c.due_soon||0)+(c.due||0)?t('{0} due soon',(c.due_soon||0)+(c.due||0)):''].filter(Boolean).join(' · ');
    return `<div class="card" data-upcoming data-status><div class="sec-h"><span class="lbl">${escape(t('Upcoming work'))}<small>${items?.length?'('+escape(count(items.length))+')':''}</small></span><small>${escape(flags)}</small></div>${inner}</div>`;
  }
  const taskRow=item=>{const tone=item.enabled?(STATUS_TONE[item.status]||'off'):'off',share=item.enabled?Math.max(timeShare(item)??-1,kmShare(item)??-1):-1;
    return `<button type="button" class="task${item.enabled?'':' off'}" data-item="${escape(item.id)}"><span class="ico">${icon(itemIcon(item.id))}</span><span><strong>${escape(t(item.name))}</strong><small>${escape(kinds(item)+' · '+intervalText(item))}</small>${share>=0?bar(share,item.status):''}</span><span class="left ${tone==='bad'||tone==='warn'?tone:''}">${escape(item.enabled?left(item):t('Disabled'))}</span>${icon('mdi:chevron-right').replace('<ha-icon','<ha-icon class="go"')}</button>`;};
  const byCategory=list=>{const order=(data.categories||[]).map(c=>c.id);const groups=new Map();for(const x of list){const cat=itemOf(x.id)?.category||'general';if(!groups.has(cat))groups.set(cat,[]);groups.get(cat).push(x);}return [...groups.entries()].sort((a,b)=>order.indexOf(a[0])-order.indexOf(b[0]));};
  const catName=id=>t((data.categories||[]).find(c=>c.id===id)?.name||id);
  function scheduleView(){
    const all=data.items||[];
    if(!all.length)return `<div class="card"><p class="note">${escape(t('Nothing is scheduled yet.'))}</p></div>`;
    const sorted=list=>[...list].sort((a,b)=>(b.enabled-a.enabled)||((RANK[b.status]??0)-(RANK[a.status]??0)));
    const on=all.filter(i=>i.enabled).length;
    return `<div class="card" data-items><div class="sec-h"><span class="lbl">${escape(t('Maintenance schedule'))}<small>${escape(t('{0} of {1} enabled',on,all.length))}</small></span>${admin?`<span class="row-actions"><button type="button" class="btn quiet" data-act="all-on">${escape(t('Enable all'))}</button><button type="button" class="btn quiet" data-act="all-off">${escape(t('Disable all'))}</button></span>`:''}</div>
      ${byCategory(all).map(([cat,list])=>`<div class="grp" data-cat="${escape(cat)}"><div class="grp-h">${icon(CAT_ICON[cat]||'mdi:wrench-outline')}${escape(catName(cat))}<small>${escape(count(list.length))}</small></div>${sorted(list).map(taskRow).join('')}</div>`).join('')}</div>`;
  }
  function historyView(){
    const rows=[...data.history,...historyExtra.filter(x=>!data.history.some(h=>h.id===x.id))];
    const head=`<div class="sec-h"><span class="lbl">${escape(t('Service history'))}<small>${data.history_total?escape(t(data.history_total===1?'{0} record':'{0} records',data.history_total)):''}</small></span>${admin&&data.enabled?`<button type="button" class="btn primary" data-act="record" style="min-height:38px">${icon('mdi:plus')}${escape(t('Record Service'))}</button>`:''}</div>`;
    if(!rows.length)return head+`<div class="card"><div class="last"><span class="ico tone">${icon('mdi:history')}</span><div><strong>${escape(t('No service recorded yet.'))}</strong><small>${escape(t('Recorded services restart the deadlines of the items they cover.'))}</small></div></div></div>`;
    const nm=names();
    return head+rows.map(r=>{const items=r.items||[],shown=items.slice(0,3).map(x=>t(nm[x.id]||x.id));const more=items.length>3?' +'+(items.length-3):'';
      return `<details class="rec" data-rec="${escape(r.id)}"><summary><span class="ico tone">${icon('mdi:wrench-check-outline')}</span><span><strong>${escape(date(r.date))}${has(r.km)?' · '+escape(km(r.km)):''}</strong><small>${escape(shown.join(', ')+more)}</small></span><span class="amt">${escape(has(r.cost)?money(r.cost,r.currency||data.currency):count(items.length))}</span></summary>
        <div class="body"><div class="pills">${items.map(x=>`<span class="pill">${escape(t(nm[x.id]||x.id))}<em>${escape(t(ACTION_NAME[x.action]||x.action))}</em></span>`).join('')}</div>
        ${r.workshop?`<p class="note">${escape(t('Workshop'))}: ${escape(r.workshop)}</p>`:''}${r.notes?`<p class="note">${escape(r.notes)}</p>`:''}
        ${admin?`<div class="row-actions"><button type="button" class="btn" data-act="hist-edit" data-id="${escape(r.id)}">${icon('mdi:pencil-outline')}${escape(t('Edit'))}</button><button type="button" class="btn danger" data-act="hist-delete" data-id="${escape(r.id)}">${icon('mdi:delete-outline')}${escape(t('Delete'))}</button></div>`:''}</div></details>`;}).join('')
      +(data.history_total>data.history_offset+data.history.length+historyExtra.length?`<div class="row-actions" style="margin-top:12px"><button type="button" class="btn" data-act="hist-more">${escape(t('Show older'))}</button></div>`:'');
  }
  function setupView(){
    const init=data.config.initial||{},mode=init.mode||'',done=init.completed||[];
    const general=`<div class="card"><label class="sw-row"><span><span class="ico tone">${icon('mdi:wrench-cog-outline')}</span><span><strong>${escape(t('Maintenance enabled'))}</strong><small>${escape(data.vehicle.name+' · '+(data.vehicle.powertrain==='phev'?'PHEV':'BEV'))}</small></span></span><input type="checkbox" class="sw${data.enabled?' on':''}" data-act="master" ${data.enabled?'checked':''}${dis}></label>
      ${data.vehicle.powertrain==='bev'?`<p class="note">${escape(t('Drivetrain'))}: ${escape(data.awd?t('Four-wheel drive (AWD)'):t('Two-wheel drive'))}. ${escape(t('The drivetrain is set in Card & appearance, Vehicle.'))}</p>`:''}
      <div class="kv"><span>${escape(t('Maintenance schedule'))}</span><button type="button" class="btn quiet" data-tab="schedule">${escape(t('{0} of {1} enabled',(data.items||[]).filter(i=>i.enabled).length,(data.items||[]).length))}${icon('mdi:chevron-right')}</button></div></div>`;
    const baseline=`<div class="card" data-baseline><h3>${escape(t('Vehicle baseline'))}</h3><div class="fields">
      <label class="fld span">${escape(t('Vehicle history'))}<select data-s="mode"${dis}>${opt('',t('Not set'),!mode)}${opt('new',t('New vehicle, no previous service'),mode==='new')}${opt('serviced',t('Vehicle with previous service'),mode==='serviced')}</select></label>
      <label class="fld">${escape(mode==='serviced'?t('Last service date'):t('Purchase or delivery date'))}<input type="date" max="${escape(data.today||'')}" data-s="date" value="${escape(init.date||'')}"${dis}></label>
      <label class="fld">${escape(mode==='serviced'?t('Mileage at last service'):t('Mileage at delivery'))}<input type="number" inputmode="numeric" min="0" step="1" data-s="km" value="${escape(init.km??'')}"${dis}></label>
      <label class="fld span">${escape(t('Driving conditions'))}<select data-s="driving"${dis}>${opt('normal',t('Normal'),data.config.driving!=='severe')}${data.severe_available===false?'':opt('severe',t('Severe'),data.config.driving==='severe')}</select></label></div>
      ${data.severe_available===false?`<p class="note" style="margin-top:8px">${escape(t('Severe driving conditions are only part of the PHEV manual, so a BEV keeps the normal intervals.'))}</p>`:''}
      ${mode==='serviced'?`<p class="sec-h" style="margin:14px 0 6px;font-size:13px">${escape(t('Maintenance items actually completed'))}</p><div class="ilist">${(data.items||[]).map(i=>`<div class="pick${done.includes(i.id)?' on':''}"><label><input type="checkbox" data-done="${escape(i.id)}" ${done.includes(i.id)?'checked':''}${dis}>${icon(itemIcon(i.id)).replace('<ha-icon','<ha-icon class="pi"')}<span class="nm">${escape(t(i.name))}</span></label></div>`).join('')}</div>`:''}
      <div class="row-x" style="margin-top:12px"><p class="note">${escape(t('The current mileage is never copied without your confirmation.'))}</p><div class="row-actions"><button type="button" class="btn" data-act="use-km"${dis}>${escape(t('Use current mileage'))}</button><button type="button" class="btn primary" data-act="setup-save"${dis}>${escape(t('Save'))}</button></div></div></div>`;
    return `<div class="grid setup">${general}${baseline}${remindersCard()}</div>`;
  }
  /* Maintenance reminders (days and kilometres ahead, what to send, phones): the backend owns the values (maintenance_get /
     maintenance_patch {notify}); every change is saved at once through the same call() the rest of this workspace uses. */
  const LEAD={days:{high:365,start:7,label:'Days before',hint:'Remind me when this many days are left',unit:'{0} days'},km:{high:50000,start:250,label:'Kilometres before',hint:'Remind me when this many kilometres are left',unit:'{0} km'}},MAX_LEADS=6;
  function remindersCard(){
    const n=data.config.notify||{},dis=admin?'':' disabled',devices=data.devices||[];
    const lead=kind=>{const L=LEAD[kind],vals=n[kind]||[];return `<div class="mtr-sec" data-mt-lead="${kind}"><h4>${escape(t(L.label))}</h4><p class="note">${escape(t(L.hint))}</p><div class="mtr-chips" data-mt-list="${kind}">${vals.map(v=>`<button type="button" class="mtr-chip" data-mt-remove="${kind}" data-value="${v}" aria-pressed="false" aria-label="${escape(t('Remove'))} ${escape(t(L.unit,v))}"${dis}>${escape(t(L.unit,v))}${icon('mdi:close')}</button>`).join('')}</div><div class="mtr-add"><input type="number" inputmode="numeric" min="1" max="${L.high}" step="1" value="${L.start}" data-mt-new="${kind}" aria-label="${escape(t('New reminder'))}"${dis}><button type="button" class="btn" data-mt-add="${kind}"${dis}>${icon('mdi:plus')}${escape(t('Add'))}</button></div></div>`;};
    const sw=(key,label,sub)=>`<label class="mtr-sw"><span><strong>${escape(t(label))}</strong><small>${escape(t(sub))}</small></span><input type="checkbox" role="switch" class="sw" data-mt-switch="${key}"${n[key]?' checked':''}${dis}></label>`;
    const known=new Set(devices.map(d=>d.svc)),phones=[...devices.map(d=>[d.svc,d.name||d.svc]),...(n.devices||[]).filter(svc=>!known.has(svc)).map(svc=>[svc,svc+' · '+t('Unavailable')])];
    return `<div class="card" data-mt-reminders><h3>${escape(t('Reminders'))}</h3>${sw('enabled','Maintenance reminders','Reminders for service dates and mileage')}${data.enabled===false?`<p class="note">${escape(t('Maintenance is switched off on the Maintenance page, so no reminders are sent.'))}</p>`:''}${lead('days')}${lead('km')}
      <div class="mtr-sec"><h4>${escape(t('What to send'))}</h4>${sw('due','When service is due','The day the date or mileage is reached')}${sw('overdue','When service is overdue','After the date or mileage has passed')}${sw('complete','When a service is recorded','A short confirmation that it was saved')}</div>
      <div class="mtr-sec"><h4>${escape(t('Phones'))}</h4><p class="note">${escape(t('Nothing selected: the phones of your enabled notifications are used.'))}</p><div class="mtr-chips" data-mt-devices>${phones.map(([svc,name])=>`<button type="button" class="mtr-chip" data-mt-device="${escape(svc)}" aria-pressed="${(n.devices||[]).includes(svc)}"${dis}>${escape(name)}</button>`).join('')}</div></div>
      <div class="kv"><span>${escape(t('Notification settings'))}</span><button type="button" class="btn quiet" data-act="alerts">${escape(t('Notification settings'))}${icon('mdi:chevron-right')}</button></div></div>`;
  }
  async function saveNotify(next){
    const ok=await call('maintenance_patch',{notify:next});
    if(!ok){const failed=note;await load();note=failed;} /* the page returns to what is saved and keeps the backend's text */
    draw(true);
  }

  /* ----- focused editors (replace the destination; Cancel and close never write) ----- */
  /* Embedded in the Control Center the sheet header carries the editor's title, subtitle and Back; on the Classic page
     the editor draws its own header. */
  const edHead=(title,sub,ic)=>{if(embedded&&options.head){options.head({title,subtitle:sub,icon:ic,back:()=>{view=back;closeEditor('');}});return '';}
    return `<div class="ed-head"><button type="button" class="icon-btn" data-act="ed-back" aria-label="${escape(t('Back'))}">${icon('mdi:chevron-left')}</button><span class="ico tone">${icon(ic)}</span><div><h2>${escape(title)}</h2>${sub?`<p>${escape(sub)}</p>`:''}</div></div>`;};
  const edFoot=(primary,extra='')=>`<div class="ed-foot"><p class="msg" data-err role="alert"></p>${extra}<button type="button" class="btn" data-act="ed-cancel">${escape(t('Cancel'))}</button><button type="button" class="btn primary" data-act="ed-save"${dis}>${icon('mdi:check')}${escape(primary)}</button></div>`;
  const actionsOf=i=>{const a=[...new Set((i?.kinds||[]).map(k=>KIND_ACTION[k]).filter(Boolean))];return a.length?a:['serviced'];};
  function recordEditor(ed){
    const nm=names(),next=new Set((data.next_items||[]).map(x=>x.id));
    const pick=i=>{const actions=actionsOf(i),on=ed.items.has(i.id),cur=ed.items.get(i.id)||actions[0];
      const act=actions.length===1?`<span class="one">${escape(t(ACTION_NAME[actions[0]]))}</span>`:`<select data-action-sel="${escape(i.id)}" aria-label="${escape(t('Service action')+': '+t(i.name))}">${actions.map(a=>opt(a,t(ACTION_NAME[a]),a===cur)).join('')}</select>`;
      return `<div class="pick${on?' on':''}" data-pick="${escape(i.id)}"><label><input type="checkbox" data-it="${escape(i.id)}" ${on?'checked':''}>${icon(itemIcon(i.id)).replace('<ha-icon','<ha-icon class="pi"')}<span class="nm">${escape(t(i.name))}</span></label>${act}</div>`;};
    const extra=[...ed.items.keys()].filter(id=>!itemOf(id)).map(id=>`<div class="pick on" data-pick="${escape(id)}"><label><input type="checkbox" data-it="${escape(id)}" checked>${icon('mdi:wrench-outline').replace('<ha-icon','<ha-icon class="pi"')}<span class="nm">${escape(t(nm[id]||id))}</span></label><span class="one">${escape(t(ACTION_NAME[ed.items.get(id)]||ed.items.get(id)))}</span></div>`).join('');
    /* items due at this service first, then the rest by category */
    const due=(data.items||[]).filter(i=>next.has(i.id)),rest=(data.items||[]).filter(i=>!next.has(i.id));
    const groups=(due.length?`<div class="ig-h">${icon('mdi:calendar-check-outline')}${escape(t('Due at this service'))}</div>${due.map(pick).join('')}`:'')
      +byCategory(rest).map(([cat,list])=>`<div class="ig-h">${icon(CAT_ICON[cat]||'mdi:wrench-outline')}${escape(catName(cat))}</div>${list.map(pick).join('')}`).join('');
    const cur=ed.currency||data.currency;
    return `<div class="ed" data-editor="record">${edHead(ed.id?t('Edit service record'):t('Record Service'),t('Add a completed service to your history'),'mdi:clipboard-text-outline')}
      <div class="in2"><div class="tin"><span class="ico">${icon('mdi:calendar-month-outline')}</span><label>${escape(t('Service date'))}<input type="date" name="date" max="${escape(data.today)}" value="${escape(ed.date)}"></label></div>
        <div class="tin"><span class="ico">${icon('mdi:speedometer')}</span><label>${escape(t('Mileage at service'))}<input type="number" inputmode="numeric" name="km" min="0" step="1" value="${escape(ed.km??'')}"></label><span class="unit">km</span></div></div>
      <p class="note">${escape(t('Check the mileage: for a past service enter the mileage of that day.'))}</p>
      <div class="list-h"><h3>${escape(t('Completed maintenance items'))}</h3>${next.size&&!ed.id?`<button type="button" class="btn quiet" data-act="pick-next">${escape(t('Select due items'))}</button>`:''}<span class="count" data-count>${escape(t('{0} selected',nfNow().format(ed.items.size)))}</span></div>
      <div class="ilist" role="group" aria-label="${escape(t('Completed maintenance items'))}">${groups}${extra}</div>
      <div class="fields"><label class="fld">${escape(t('Workshop'))}<input name="workshop" maxlength="120" value="${escape(ed.workshop)}" placeholder="${escape(t('Optional'))}"></label>
        <label class="fld">${escape(t('Cost')+(cur?' ('+cur+')':''))}<input type="number" inputmode="decimal" name="cost" min="0" step="0.01" value="${escape(ed.cost??'')}" placeholder="0.00"></label></div>
      <div class="tin notes"><span class="ico">${icon('mdi:message-text-outline')}</span><label>${escape(t('Notes (optional)'))}<textarea name="notes" rows="2" maxlength="1000">${escape(ed.notes)}</textarea></label></div>
      ${edFoot(t('Save service'))}</div>`;
  }
  function itemEditor(ed){
    const item=itemOf(ed.id);if(!item)return '';const base=item.base||{},own=item.base&&item.base.origin==='item';
    const kmField=item.time_only?'':`<label class="fld">${escape(t('Custom mileage interval (km)'))}<input type="number" min="1" step="1" data-f="km" value="${escape(item.custom&&item.interval_km!==item.factory_km?item.interval_km:'')}" placeholder="${escape(has(item.factory_km)?item.factory_km:'')}"${dis}></label>`;
    const extras=admin?`${own?`<button type="button" class="btn quiet" data-act="item-clear">${escape(t('Clear last service'))}</button>`:''}<button type="button" class="btn quiet" data-act="item-reset">${escape(t('Restore factory defaults'))}</button>`:'';
    const fact=(ic,k,v)=>`<div class="fact"><span class="ico">${icon(ic)}</span><div><span>${escape(k)}</span><b>${escape(v)}</b></div></div>`;
    return `<div class="ed" data-editor="item" data-item-body="${escape(item.id)}">${edHead(t(item.name),[catName(item.category),kinds(item)].filter(Boolean).join(' · '),itemIcon(item.id))}
      <div class="card"><div class="row-x" style="margin-bottom:10px"><span class="note">${escape(item.time_only?t('Time-based only'):t('Time or distance, whichever comes first'))}</span>${item.enabled?chip(item.status):chip('disabled')}</div>
        <div class="facts">${fact('mdi:calendar-month-outline',t('Next due date'),date(item.due_date))}${item.time_only?'':fact('mdi:road-variant',t('Next due mileage'),km(item.due_km))}
        ${fact('mdi:timer-sand',t('Remaining days'),days(item.remaining_days))}${item.time_only?'':fact('mdi:map-marker-distance',t('Remaining kilometres'),km(item.remaining_km))}</div>
        ${item.note?`<p class="note" style="margin-top:10px">${escape(t(item.note))}</p>`:''}
        <p class="note" style="margin-top:10px">${escape(t('Last service'))}: ${escape(base.date?date(base.date)+(!item.time_only&&has(base.km)?' · '+km(base.km):''):'–')}</p>
        ${item.mileage_unavailable?`<p class="note" style="color:color-mix(in srgb,rgb(var(--mt-warn)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))">${escape(t('The mileage needed for this item is not available.'))}</p>`:''}</div>
      <div class="card"><label class="sw-row"><span><span><strong>${escape(t('Enabled'))}</strong><small>${escape(t('Factory'))}: ${escape([has(item.factory_months)?t('{0} months',item.factory_months):'',has(item.factory_km)?km(item.factory_km):''].filter(Boolean).join(' / '))}</small></span></span><input type="checkbox" class="sw${item.enabled?' on':''}" data-f="enabled" ${item.enabled?'checked':''}${dis}></label>
        <div class="fields" style="margin-top:8px"><label class="fld">${escape(t('Custom time interval (months)'))}<input type="number" min="1" max="240" step="1" data-f="months" value="${escape(item.custom&&item.interval_months!==item.factory_months?item.interval_months:'')}" placeholder="${escape(has(item.factory_months)?item.factory_months:'')}"${dis}></label>${kmField}</div>
        <p class="sec-h" style="margin:14px 0 8px;font-size:13px">${escape(t('Last completed service'))}</p>
        <div class="fields"><label class="fld">${escape(t('Date'))}<input type="date" max="${escape(data.today||'')}" data-f="base_date" value="${escape(own?base.date:'')}"${dis}></label>
        ${item.time_only?'':`<label class="fld">${escape(t('Mileage'))}<input type="number" min="0" step="1" data-f="base_km" value="${escape(own&&has(base.km)?base.km:'')}"${dis}></label>`}</div>
        ${extras?`<div class="row-actions" style="margin-top:10px">${extras}</div>`:''}</div>
      ${edFoot(t('Save'))}</div>`;
  }

  /* The page keeps what the reader is doing across a refresh: open groups, the scroll position and keyboard focus. A refresh
     that would show exactly the same thing writes nothing, so frequent charging updates cannot make the page jump. */
  const sig=value=>{try{return JSON.stringify(value)}catch(_){return ''}};
  const scroller=()=>{let node=host.parentElement;while(node&&node!==document.body&&node.scrollHeight<=node.clientHeight){node=node.parentElement||node.getRootNode()?.host||null;}return node&&node!==document.body?node:document.scrollingElement;};
  const activeIn=()=>{const r=host.getRootNode();return (r&&r.activeElement!==undefined?r:document).activeElement;};
  const focusKey=node=>!node||!node.dataset?null:node.dataset.tab?'t:'+node.dataset.tab:node.dataset.item?'i:'+node.dataset.item:node.dataset.act?'a:'+node.dataset.act+(node.dataset.id||''):null;
  function draw(force){
    if(editor&&!force)return;  // a refresh never replaces a draft
    if(!data){lastSig=null;root.innerHTML=note?`<p class="err">${escape(note)}</p>`:'<p class="note">'+escape(t('Loading…'))+'</p>';return;}
    if(editor){root.innerHTML=editor.kind==='record'?recordEditor(editor):itemEditor(editor);lastSig=null;return;}
    const top=`<div class="mt-top"><div class="tabs" role="tablist" aria-label="${escape(t('Maintenance'))}">${TABS.map(([k,l])=>`<button type="button" role="tab" data-tab="${k}" aria-selected="${String(view===k)}">${escape(t(l))}</button>`).join('')}</div></div>`;
    const html=(note?`<p class="err" role="alert">${escape(t(note))}</p>`:'')+(flash?`<p class="ok-note" role="status">${escape(flash)}</p>`:'')+(!admin?`<p class="note" style="margin:0 0 12px">${escape(t('Only an administrator can change maintenance.'))}</p>`:'')
      +top+`<section data-view="${view}">${view==='history'?historyView():view==='setup'?setupView():view==='schedule'?scheduleView():overview()}</section>`;
    const next=sig([html,admin]);
    if(!force&&next===lastSig&&root.querySelector('.mt-top'))return;  // the user-visible payload did not change
    lastSig=next;
    const open=[...root.querySelectorAll('details[open]')].map(d=>d.dataset.cat||d.dataset.rec).filter(Boolean);
    const box=scroller(),y=box?box.scrollTop:0,active=focusKey(activeIn());
    root.innerHTML=html;
    for(const id of open)root.querySelector('details[data-cat="'+id+'"],details[data-rec="'+id+'"]')?.setAttribute('open','');
    if(box)box.scrollTop=y;
    if(active){const node=[...root.querySelectorAll('[data-tab],[data-item],[data-act]')].find(n=>focusKey(n)===active);if(node)node.focus({preventScroll:true});}
  }
  const toTop=()=>{const box=scroller();if(box)box.scrollTop=Math.max(0,box.scrollTop+(host.getBoundingClientRect().top-(box.getBoundingClientRect?.().top||0))-8);};
  /* the sticky editor header and footer need the colour of the surface they scroll over (a sheet or the page) */
  const surface=()=>{let node=host.parentElement||host.getRootNode()?.host;while(node){const c=getComputedStyle(node).backgroundColor;if(c&&c!=='transparent'&&!/rgba\(.*,\s*0\)$/.test(c))return c;node=node.parentElement||node.getRootNode?.()?.host||null;}return '';};
  function openEditor(ed){const bg=surface();if(bg)host.style.setProperty('--mt-bg',bg);back=view;editor=ed;flash='';draw(true);toTop();root.querySelector('.ed input,.ed select,.ed button[data-act=ed-back]')?.focus({preventScroll:true});}
  function closeEditor(message){editor=null;flash=message||'';if(embedded&&options.head)options.head(null);draw(true);toTop();}
  const edErr=text=>{const e=root.querySelector('[data-err]');if(e)e.textContent=text||'';};
  function startRecord(existing){
    const items=new Map((existing?.items||[]).map(x=>[x.id,x.action]));
    openEditor({kind:'record',id:existing?.id||null,date:existing?.date||data.today,km:existing?existing.km:has(data.mileage)?Math.floor(data.mileage):'',items,workshop:existing?.workshop||'',cost:existing?.cost??'',notes:existing?.notes||'',currency:existing?.currency||null});
  }
  /* the draft lives in the editor object, so a redraw of the item list keeps typed values */
  function readRecord(){
    const q=s=>root.querySelector(s);
    if(!editor||editor.kind!=='record')return;
    editor.date=q('[name=date]').value;editor.km=q('[name=km]').value;editor.workshop=q('[name=workshop]').value;editor.cost=q('[name=cost]').value;editor.notes=q('[name=notes]').value;
  }
  function syncPicks(){
    for(const row of root.querySelectorAll('[data-pick]')){const id=row.dataset.pick,on=editor.items.has(id);row.classList.toggle('on',on);const box=row.querySelector('[data-it]');if(box)box.checked=on;
      for(const b of row.querySelectorAll('[data-action]'))b.setAttribute('aria-pressed',String(on&&editor.items.get(id)===b.dataset.action));}
    const c=root.querySelector('[data-count]');if(c)c.textContent=t('{0} selected',nfNow().format(editor.items.size));
  }
  const defaultAction=id=>{const i=itemOf(id);return KIND_ACTION[i?.kinds?.[0]]||'serviced';};
  async function saveRecord(){
    readRecord();const q=s=>root.querySelector(s),ed=editor;
    for(const el of root.querySelectorAll('[aria-invalid]'))el.removeAttribute('aria-invalid');
    const bad=(sel,text)=>{const el=q(sel);el?.setAttribute('aria-invalid','true');el?.focus();edErr(text);};
    if(!/^\d{4}-\d{2}-\d{2}$/.test(ed.date||''))return bad('[name=date]',t('Choose the service date'));
    if(data.today&&ed.date>data.today)return bad('[name=date]',t('The service date cannot be in the future'));
    const kmValue=numOrNull(ed.km);
    if(kmValue!==null&&!(Number.isInteger(kmValue)&&kmValue>=0))return bad('[name=km]',t('Enter the mileage as a whole number of kilometres'));
    const cost=numOrNull(ed.cost);
    if(cost!==null&&!(cost>=0))return bad('[name=cost]',t('Enter a cost of zero or more'));
    if(!ed.items.size){edErr(t('Choose at least one maintenance item'));return;}
    const save=q('[data-act=ed-save]');if(save.disabled)return;save.disabled=true;save.setAttribute('aria-busy','true');edErr('');
    historyExtra=[];
    const ok=await call('maintenance_record_save',{id:ed.id||undefined,date:ed.date,km:kmValue,items:[...ed.items].map(([id,action])=>({id,action})),workshop:ed.workshop,cost,notes:ed.notes});
    if(dead)return;
    if(ok){view=ed.id?'history':back;closeEditor(ed.id?t('Service record updated'):t('Service recorded'));return;}
    if(editor===ed){save.disabled=false;save.removeAttribute('aria-busy');edErr(t(note));note='';}
  }
  async function saveItem(reset){
    const box=root.querySelector('[data-item-body]');if(!box)return;const id=box.dataset.itemBody,f=name=>box.querySelector('[data-f="'+name+'"]');
    const change=reset?{reset:true}:{enabled:f('enabled').checked,months:numOrNull(f('months')?.value)};
    if(!reset){if(f('km'))change.km=numOrNull(f('km').value);const bd=f('base_date')?.value;if(bd)change.base={date:bd,km:f('base_km')?numOrNull(f('base_km').value):null};}
    const save=root.querySelector('[data-act=ed-save]');if(save)save.disabled=true;
    const ok=await call('maintenance_patch',{items:{[id]:change}});
    if(dead)return;if(ok)closeEditor(t('Saved'));else{if(save)save.disabled=false;edErr(t(note));note='';}
  }

  /* ----- events ----- */
  async function onClick(e){
    if(editor&&editor.kind==='record'){
      const act=e.target.closest('[data-action]');
      if(act){readRecord();editor.items.set(act.dataset.for,act.dataset.action);syncPicks();return;}
    }
    const tab=e.target.closest('[data-tab]');
    if(tab){view=tab.dataset.tab;flash='';note='';draw(true);root.querySelector('[data-tab="'+view+'"]')?.focus({preventScroll:true});return;}
    const mtAdd=e.target.closest('[data-mt-add]'),mtRemove=e.target.closest('[data-mt-remove]'),mtDevice=e.target.closest('[data-mt-device]');
    if((mtAdd||mtRemove||mtDevice)&&admin&&data&&!busy){
      const cur=structuredClone(data.config.notify||{});cur.days=cur.days||[];cur.km=cur.km||[];cur.devices=cur.devices||[];
      if(mtAdd){const kind=mtAdd.dataset.mtAdd,L=LEAD[kind],value=Number(root.querySelector('[data-mt-new="'+kind+'"]').value);
        if(!Number.isInteger(value)||value<1||value>L.high){note=t('Enter whole numbers within the allowed range');draw(true);return;}
        if(!cur[kind].includes(value)&&cur[kind].length>=MAX_LEADS){note=t('Up to {0} reminders',MAX_LEADS);draw(true);return;}
        note='';cur[kind]=[...new Set([...cur[kind],value])].sort((a,b)=>b-a);}
      else if(mtRemove){const kind=mtRemove.dataset.mtRemove;cur[kind]=cur[kind].filter(v=>String(v)!==mtRemove.dataset.value);note='';}
      else{const svc=mtDevice.dataset.mtDevice;cur.devices=cur.devices.includes(svc)?cur.devices.filter(x=>x!==svc):[...cur.devices,svc];note='';}
      return saveNotify(cur);
    }
    const itemBtn=e.target.closest('[data-item]');
    if(itemBtn&&!editor){if(itemOf(itemBtn.dataset.item))openEditor({kind:'item',id:itemBtn.dataset.item});return;}
    const button=e.target.closest('[data-act]');if(!button||button.disabled)return;const act=button.dataset.act,id=button.dataset.id;
    if(act==='master')return;
    if(act==='ed-back'||act==='ed-cancel'||act==='ed-close'){view=back;closeEditor('');return;}
    if(act==='ed-save'){if(editor?.kind==='record')return saveRecord();if(editor?.kind==='item')return saveItem(false);return;}
    if(act==='pick-next'){readRecord();for(const x of data.next_items||[])if(!editor.items.has(x.id))editor.items.set(x.id,defaultAction(x.id));syncPicks();return;}
    if(act==='alerts'){if(options.open)options.open('alerts');else panel.navigateMode?.('notifications');return;}
    if(act==='hist-more'){try{const more=await panel.request('maintenance_get',{offset:data.history.length+historyExtra.length},owner);historyExtra=[...historyExtra,...more.history];draw(true);}catch(error){note=String(error?.message||error);draw(true);}return;}
    if(!admin)return;
    if(act==='record')return startRecord(null);
    if(act==='hist-edit'){const rec=[...data.history,...historyExtra].find(r=>r.id===id);if(rec)startRecord(rec);return;}
    if(act==='hist-delete'){if(await panel.confirmDialog(t('Delete this service record?'),t('The deadlines of the items it covered are recalculated.'),t('Delete'))){historyExtra=[];if(await call('maintenance_record_remove',{id}))flash=t('Service record deleted');draw(true);}return;}
    if(act==='item-clear'){if(await panel.confirmDialog(t('Clear last service'),t('The date and mileage you entered for this item are removed. The service history stays.'),t('Clear'))){const ok=await call('maintenance_patch',{items:{[editor.id]:{clear_base:true}}});if(ok)closeEditor(t('Saved'));else{edErr(t(note));note='';}}return;}
    if(act==='item-reset'){if(await panel.confirmDialog(t('Restore factory defaults'),t('The interval returns to the manual. The service history stays.'),t('Restore')))return saveItem(true);return;}
    if(act==='all-on'){await call('maintenance_patch',{all_items:'enable'});draw(true);return;}
    if(act==='all-off'){if(await panel.confirmDialog(t('Disable all'),t('Every item is switched off. Settings and history stay.'),t('Disable all'))){await call('maintenance_patch',{all_items:'disable'});draw(true);}return;}
    if(act==='use-km'){const input=root.querySelector('[data-s=km]');if(input&&has(data.mileage)&&await panel.confirmDialog(t('Use current mileage'),t('Use {0} as the mileage of this service date?',km(Math.floor(data.mileage))),t('Use')))input.value=Math.floor(data.mileage);return;}
    if(act==='setup-save'){
      const s=name=>root.querySelector('[data-s="'+name+'"]'),mode=s('mode').value;
      const payload={driving:s('driving').value};
      payload.initial=mode?{mode,date:s('date').value,km:numOrNull(s('km').value),completed:[...root.querySelectorAll('[data-done]')].filter(c=>c.checked).map(c=>c.dataset.done)}:{mode:null};
      button.disabled=true;const ok=await call('maintenance_patch',payload);flash=ok?t('Saved'):'';draw(true);return;
    }
  }
  root.addEventListener('click',onClick);
  root.addEventListener('change',async e=>{
    const el=e.target;
    if(el.classList.contains('sw'))el.classList.toggle('on',el.checked);
    if(el.matches('[data-mt-switch]')&&admin&&data&&!busy){const cur=structuredClone(data.config.notify||{});cur[el.dataset.mtSwitch]=el.checked;return saveNotify(cur);}
    if(el.matches('[data-act=master]')&&admin){const ok=await call('maintenance_patch',{enabled:el.checked});draw(true);if(!ok)return;return;}
    if(editor?.kind==='record'){
      if(el.matches('[data-it]')){readRecord();const id=el.dataset.it;if(el.checked)editor.items.set(id,editor.items.get(id)||root.querySelector('[data-action-sel="'+id+'"]')?.value||defaultAction(id));else editor.items.delete(id);syncPicks();return;}
      if(el.matches('[data-action-sel]')){readRecord();editor.items.set(el.dataset.actionSel,el.value);syncPicks();return;}
    }
    /* changing "Vehicle history" redraws the baseline form so its labels and the "completed items" list follow; typed values stay */
    if(el.matches('[data-s=mode]')&&!editor){
      const val=n=>root.querySelector('[data-s='+n+']')?.value,saved={date:val('date'),km:val('km'),driving:val('driving')},keep=data.config.initial;
      data.config.initial={...keep,mode:el.value||null};draw(true);data.config.initial=keep;
      for(const [n,v] of Object.entries(saved)){const node=root.querySelector('[data-s='+n+']');if(node&&v!=null)node.value=v;}
      root.querySelector('[data-s=mode]')?.focus({preventScroll:true});
    }
    if(el.matches('[data-done]'))el.closest('.pick')?.classList.toggle('on',el.checked);
  });
  host.addEventListener('keydown',e=>{if(e.key==='Escape'&&editor){e.stopPropagation();view=back;closeEditor('');}});
  draw();await load();
  if(options.view==='record'&&data&&admin&&data.enabled)startRecord(null);
  /* The backend tells the page when the result changes; no polling beyond a slow safety refresh. */
  timer=setInterval(()=>{if(!document.hidden&&!editor)load();},120000);
  const queueRefresh=()=>{if(dead||editor)return;clearTimeout(coalesce);coalesce=setTimeout(()=>{if(!dead&&!editor)load();},300);};  // one refresh per burst of updates
  try{const stop=await panel._hass.connection.subscribeMessage(message=>{if(!message.vehicle_id||message.vehicle_id===owner.vehicle_id)queueRefresh();},{type:'deepal_companion/subscribe'});if(dead)stop();else unsub=stop;}catch(_){}
  return {get busy(){return busy;},get dirty(){return !!editor;},flush:async()=>{},record:()=>{if(data&&admin&&data.enabled)startRecord(null);},
    destroy(){dead=true;if(editor&&embedded&&options.head)options.head(null);clearInterval(timer);clearTimeout(coalesce);try{unsub?.();}catch(_){}unsub=null;host.remove();}};
}
