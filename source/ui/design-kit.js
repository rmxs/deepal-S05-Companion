/* ───────────────────────── Design kit ─────────────────────────
 * The building blocks that every window shares: a segmented ring, a 24-hour dial, rows, a choice bar, chips, tiles and
 * the picture slot behind a header. Pure markup and one stylesheet: no state, no listeners, no Home Assistant access.
 * The card uses it directly; the Control Center and its modules through window.__DEEPAL_COMPANION_UI.kit.
 * Icons are passed in as markup, because the card draws its own and the Control Center uses ha-icon. Texts are passed in
 * already translated and formatted (dates, times and numbers come from ui/formatters.js); esc() is applied here.
 * Something that is off is marked data-dim, never data-off: the card hides everything with data-off (styles/card-base.css). */
const KIT_CSS = `
.dk{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}
.dk :is(h3,h4,p){margin:0}
[data-dk]{--dk-t:var(--ds-ac,var(--ds-ok,52,211,153))}
[data-dk=ok]{--dk-t:var(--ds-ok,52,211,153)}[data-dk=warn]{--dk-t:var(--ds-warn,250,204,21)}[data-dk=bad]{--dk-t:var(--ds-bad,248,113,113)}[data-dk=info]{--dk-t:var(--ds-info,121,173,255)}
[data-dk=charge]{--dk-t:var(--pc-charge)}[data-dk=climate]{--dk-t:var(--pc-climate)}[data-dk=heat]{--dk-t:var(--pc-heat)}[data-dk=security]{--dk-t:var(--pc-security)}[data-dk=finance]{--dk-t:var(--pc-finance)}[data-dk=service]{--dk-t:var(--pc-service)}[data-dk=health]{--dk-t:var(--pc-health)}[data-dk=neutral]{--dk-t:var(--pc-neutral)}[data-dk=fuel]{--dk-t:var(--pc-finance)}
.dk-ring{position:relative;flex:none;box-sizing:border-box;width:min(var(--dk-size,220px),64vw);aspect-ratio:1;margin:0 auto;container-type:inline-size}
.dk-ring svg.dk-svg{display:block;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 0 10px rgba(var(--dk-t),.26))}
.dk-s{fill:color-mix(in srgb,var(--primary-text-color,currentColor) 11%,transparent)}
.dk-s:is(.on,.go){fill:var(--c,rgb(var(--dk-t)))}
.dk-mark{fill:var(--primary-text-color,currentColor)}
.dk-mid{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:2px;text-align:center;color:var(--primary-text-color)}
.dk-mid>*{max-width:62cqi}
.dk-mid :is(.i,ha-icon){--is:clamp(20px,12cqi,30px);--mdc-icon-size:clamp(20px,12cqi,30px);color:color-mix(in srgb,rgb(var(--dk-t)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.dk-mid b{display:block;font-size:19cqi;line-height:1.05;font-weight:720;letter-spacing:-.025em;font-variant-numeric:tabular-nums;white-space:nowrap}
.dk-mid b[data-len=m]{font-size:16cqi}.dk-mid b[data-len=s]{font-size:13cqi;letter-spacing:-.015em}.dk-mid b[data-len=w]{font-size:clamp(15px,10.5cqi,24px);letter-spacing:-.01em;line-height:1.15;white-space:normal;overflow-wrap:anywhere}.dk-mid b[data-long]{font-size:clamp(12.5px,7.2cqi,18px)}.dk-mid:has(>b[data-len=w]){padding-bottom:7cqi}
.dk-mid b i{margin-inline-start:.12em;font-size:.5em;font-style:normal;font-weight:650;letter-spacing:0}
.dk-mid small{font-size:clamp(11px,5.6cqi,13.5px);line-height:1.3;color:color-mix(in srgb,var(--primary-text-color) 76%,transparent);text-wrap:balance;overflow-wrap:anywhere}
.dk-ring[data-dim] .dk-mid b{color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-dial{position:relative;box-sizing:border-box;width:min(316px,100%);margin:0 auto;padding:22px 0}
.dk-dial .dk-ring{width:min(var(--dk-size,212px),calc(100% - 96px))}
.dk-h{position:absolute;font-size:11px;line-height:1;white-space:nowrap;color:var(--cp-muted-text,var(--secondary-text-color));font-variant-numeric:tabular-nums;text-shadow:0 0 4px var(--card-background-color),0 0 9px var(--card-background-color)}
.dk-h:nth-of-type(1){top:3px;left:50%;transform:translateX(-50%)}.dk-h:nth-of-type(2){top:50%;right:0;width:44px;text-align:center;transform:translateY(-50%)}.dk-h:nth-of-type(3){bottom:3px;left:50%;transform:translateX(-50%)}.dk-h:nth-of-type(4){top:50%;left:0;width:44px;text-align:center;transform:translateY(-50%)}
.dk-step{position:relative;display:flex;align-items:center;justify-content:center;gap:12px}.dk-step .dk-ring{margin:0;width:min(var(--dk-size,220px),calc(100% - 124px))}
.dk-pm{flex:none;display:grid;place-items:center;box-sizing:border-box;width:50px;height:50px;padding:0;border:1px solid var(--cp-off-line);border-radius:50%;background:color-mix(in srgb,var(--card-background-color) 62%,transparent);color:var(--primary-text-color);font:inherit;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.dk-pm:disabled{opacity:.4;cursor:default}.dk-step:has(>input:focus-visible)>.dk-ring{outline:2px solid var(--cp-accent);outline-offset:8px;border-radius:50%}
.dk-exact{display:flex;align-items:center;justify-content:center;gap:16px}.dk-exact>b{min-width:92px;font-size:22px;font-weight:700;letter-spacing:-.01em;text-align:center;font-variant-numeric:tabular-nums}.dk-exact>.dk-pm{width:44px;height:44px}
.dk-ic{display:block;width:22px;height:22px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.dk-chips{display:flex;justify-content:center;flex-wrap:wrap;gap:8px}
/* a row of states stays one row in every language; only a list of any length (.dk-wrap) goes on below */
.dk-chips:not(.dk-wrap):has(>.dk-chip+.dk-chip){flex-wrap:nowrap}.dk-chips:not(.dk-wrap)>.dk-chip:not(:only-child){min-width:0;white-space:nowrap}.dk-chips:not(.dk-wrap)>.dk-chip:not(:only-child)>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.dk-chip{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;min-height:30px;max-width:100%;padding:4px 12px;border:1px solid var(--cp-off-line);border-radius:999px;background:color-mix(in srgb,var(--card-background-color) 62%,transparent);color:var(--primary-text-color);font-size:12.5px;font-weight:600;line-height:1.25}
.dk-chip :is(.i,ha-icon){--is:16px;--mdc-icon-size:16px;flex:none;color:color-mix(in srgb,rgb(var(--dk-t)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
button.dk-chip{position:relative;margin:0;font-family:inherit;cursor:pointer}button.dk-chip::after{content:"";position:absolute;inset:-7px -3px}.dk-chip[data-tone]{border-color:rgba(var(--dk-t),.45);background:color-mix(in srgb,rgba(var(--dk-t),.14),var(--card-background-color) 40%)}
.dk-chip>i.dk-tick{flex:none;width:3px;height:14px;border-radius:2px;background:currentColor}
/* equal choices, but never narrower than their own word: a long one takes its room from the short ones */
.dk-seg{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(max-content,1fr);gap:4px;box-sizing:border-box;padding:4px;border:1px solid var(--cp-off-line);border-radius:14px;background:color-mix(in srgb,var(--card-background-color) 55%,var(--cp-off-bg))}
.dk-seg>button{display:flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;min-width:0;min-height:44px;margin:0;padding:4px 6px;border:0;border-radius:11px;background:transparent;color:var(--cp-muted-text,var(--secondary-text-color));font:inherit;font-size:13.5px;font-weight:600;line-height:1.2;text-align:center;white-space:nowrap;cursor:pointer}
.dk-seg>button:is([aria-pressed=true],[aria-selected=true]){background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.18);color:var(--cp-accent-text,var(--cp-accent));box-shadow:inset 0 0 0 1px rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.55)}
.dk-seg>button:disabled{opacity:.5;cursor:default}.dk-seg>button[hidden]{display:none}
.dk-lab>span+span{flex:none;white-space:nowrap}.dk-lab{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:2px 2px -6px;font-size:13px;line-height:1.35;color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-lk{position:relative;display:inline-flex;align-items:center;gap:5px;min-width:0;min-height:0;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;text-align:end;cursor:pointer}.dk-lk::after{content:"";position:absolute;inset-block:-13px;inset-inline:-12px 0}.dk-lk :is(.i,ha-icon){--is:17px;--mdc-icon-size:17px;flex:none}.dk-lk[data-accent]{color:var(--cp-accent-text,var(--cp-accent));font-weight:700}
.dk-go{display:flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;width:100%;min-height:52px;margin:0;padding:8px 16px;border:0;border-radius:15px;background:var(--cp-accent);color:var(--cp-ink);font:inherit;font-size:15px;font-weight:700;line-height:1.25;cursor:pointer}
.dk-go[data-quiet]{border:1px solid var(--cp-off-line);background:var(--cp-off-bg);color:var(--primary-text-color)}
.dk-go:disabled{opacity:.5;cursor:default}
.dk-go :is(.i,ha-icon){--is:20px;--mdc-icon-size:20px;flex:none}
.dk-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dk-tile{position:relative;display:block;box-sizing:border-box;min-width:0;min-height:74px;margin:0;padding:12px 14px;border:1px solid var(--cp-off-line);border-radius:15px;background:color-mix(in srgb,var(--card-background-color) 45%,var(--cp-off-bg));text-align:start}
.dk-two>.dk-tile{display:grid;grid-template-columns:minmax(0,1fr);align-content:space-between}
.dk-tile>small{display:flex;align-items:center;gap:6px;font-size:12px;line-height:1.3;color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-tile>small :is(.i,ha-icon,.dk-ic){--is:16px;--mdc-icon-size:16px;width:16px;height:16px;flex:none}
.dk-tile>b{display:block;margin-top:5px;font-size:21px;line-height:1.25;font-weight:700;letter-spacing:-.01em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dk-tile[data-dim]>b{color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-time{cursor:pointer}.dk-time>input{position:absolute;inset:0;box-sizing:border-box;width:100%;height:100%;margin:0;padding:22px 14px 2px;border:0;border-radius:inherit;background:transparent;color:inherit;font:inherit;font-size:19px;font-weight:700;opacity:0;cursor:pointer}
.dk-time>input::-webkit-calendar-picker-indicator{cursor:pointer}
.dk-time:focus-within>input{inset:auto 0 0;height:50px;padding:0 14px;opacity:1}.dk-time:focus-within>b{visibility:hidden}.dk-time:focus-within{border-color:var(--cp-accent)}.dk-time>input:focus{outline:0}
.dk-time:has(>input:disabled){cursor:default;opacity:.65}.dk-time>input:disabled{cursor:default}
.dk-list{box-sizing:border-box;min-width:0;border:1px solid var(--cp-off-line);border-radius:16px;background:color-mix(in srgb,var(--card-background-color) 45%,var(--cp-off-bg));overflow:hidden}
.dk-list>*+*{border-top:1px solid var(--cp-off-line)}
.dk-row{display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;min-height:58px;margin:0;padding:9px 14px;border:0;border-radius:0;background:transparent;color:var(--primary-text-color);font:inherit;text-align:start;text-decoration:none}
.dk-list>*+.dk-row{border-top:1px solid var(--cp-off-line)}
:is(button,a,summary,label).dk-row{cursor:pointer}.dk-row:disabled{opacity:.55;cursor:default}
.dk-g{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:10px;background:rgba(var(--dk-t),.14);color:color-mix(in srgb,rgb(var(--dk-t)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.dk-g :is(.i,ha-icon){--is:20px;--mdc-icon-size:20px}
.dk-x{flex:1;min-width:0;font-size:14px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
.dk-x small{display:block;margin-top:2px;font-size:12px;font-weight:400;line-height:1.4;color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-v{display:inline-flex;align-items:center;justify-content:flex-end;gap:3px;flex:none;max-width:48%;font-size:13.5px;font-weight:600;line-height:1.3;text-align:end;color:var(--cp-muted-text,var(--secondary-text-color));font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dk-v[data-strong]{color:var(--primary-text-color)}
.dk-chev{display:block;width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;color:var(--cp-muted-text,var(--secondary-text-color));transition:transform .2s ease}
:is(details[open]>summary,[aria-expanded=true])>.dk-chev[data-down]{transform:rotate(180deg)}[aria-expanded=true]>.dk-v>.dk-chev{transform:rotate(90deg)}
.dk-fold{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;box-sizing:border-box;padding:6px 14px 16px}.dk-list>.dk-fold{border-top:0}
.dk-ib{display:grid;place-items:center;flex:none;box-sizing:border-box;width:44px;height:44px;margin:0 -8px 0 -4px;padding:0;border:0;border-radius:12px;background:transparent;color:var(--cp-muted-text,var(--secondary-text-color));font:inherit;cursor:pointer}.dk-ib :is(.i,ha-icon,.dk-ic){--is:20px;--mdc-icon-size:20px;width:20px;height:20px}
.dk-in{flex:0 1 auto;box-sizing:border-box;width:46%;min-width:88px;min-height:44px;margin:0 -6px 0 0;padding:4px 10px;border:1px solid transparent;border-radius:11px;background:transparent;color:var(--primary-text-color);font:inherit;font-size:16px;text-align:end}.dk-in::placeholder{color:var(--cp-muted-text,var(--secondary-text-color));opacity:1}.dk-in:hover:not(:disabled){border-color:var(--cp-off-line)}.dk-in:focus{border-color:var(--cp-accent);outline:0;background:var(--card-background-color)}.dk-in:disabled{opacity:.55}
.dk-pick{position:relative;cursor:pointer}.dk-pick>select{position:absolute;inset:0;box-sizing:border-box;width:100%;height:100%;margin:0;padding:0 14px;border:0;opacity:0;font:inherit;font-size:16px;cursor:pointer;-webkit-appearance:none;appearance:none}.dk-pick:has(>select:focus-visible){outline:2px solid var(--cp-accent);outline-offset:-3px;border-radius:14px}.dk-pick:has(>select:disabled){opacity:.55;cursor:default}
.dk-list>summary{list-style:none}.dk-list>summary::-webkit-details-marker{display:none}
details.dk-list[open]>summary+*{border-top:1px solid var(--cp-off-line)}
.dk-sw{position:relative;flex:none;box-sizing:border-box;width:var(--cp-sw-w,44px);height:var(--cp-sw-h,24px);border-radius:999px;background:var(--cp-track,color-mix(in srgb,var(--primary-text-color) 18%,transparent));box-shadow:inset 0 0 0 1px var(--cp-off-line);transition:background-color .22s ease}
.dk-sw::after{content:"";position:absolute;top:calc((var(--cp-sw-h,24px) - var(--cp-sw-k,20px)) / 2);inset-inline-start:calc((var(--cp-sw-h,24px) - var(--cp-sw-k,20px)) / 2);width:var(--cp-sw-k,20px);height:var(--cp-sw-k,20px);border-radius:50%;background:var(--cp-sw-knob,var(--primary-text-color));box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .3s cubic-bezier(.3,1.3,.5,1)}
.dk-tg>input:checked~.dk-sw,.dk-row[aria-checked=true]>.dk-sw{background:var(--cp-sw-on,var(--cp-accent));box-shadow:inset 0 0 0 1px var(--cp-sw-edge,var(--cp-on-edge,transparent))}
.dk-tg>input:checked~.dk-sw::after,.dk-row[aria-checked=true]>.dk-sw::after{transform:translateX(calc(var(--cp-sw-w,44px) - var(--cp-sw-h,24px)));background:var(--cp-sw-knob-on,var(--cp-ink))}
.dk-tg{position:relative;flex:none;display:grid;place-items:center;width:max(44px,var(--cp-sw-w,44px));height:44px}.dk-tg>input{position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}.dk-tg>input:disabled{cursor:default}.dk-tg>input:disabled~.dk-sw{opacity:.45}.dk-tg>input:focus-visible~.dk-sw{outline:2px solid var(--cp-accent);outline-offset:2px}
.dk-pill{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:4px;box-sizing:border-box;flex:none;max-width:52%;min-height:36px;margin:0;padding:4px 13px;border:1px solid var(--cp-off-line);border-radius:11px;background:transparent;color:var(--primary-text-color);font:inherit;font-size:13px;font-weight:600;line-height:1.2;text-align:center}
button.dk-pill{cursor:pointer}button.dk-pill::after{content:"";position:absolute;inset:-5px -3px}
.dk-pill[data-tone]{border-color:rgba(var(--dk-t),.45);background:rgba(var(--dk-t),.1);color:color-mix(in srgb,rgb(var(--dk-t)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.dk-pill:disabled{opacity:.5;cursor:default}.dk-pill :is(.i,ha-icon,.dk-chev){--is:17px;--mdc-icon-size:17px;color:inherit}
.dk-pill .dk-chev{width:16px;height:16px;margin-inline-end:-4px}
.dk-more{display:flex;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;width:100%;min-height:46px;margin:0;padding:6px 14px;border:0;background:transparent;color:var(--cp-accent-text,var(--cp-accent));font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}
.dk-add{display:flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;width:100%;min-height:50px;margin:0;padding:8px 14px;border:1px dashed color-mix(in srgb,var(--primary-text-color) 26%,transparent);border-radius:15px;background:transparent;color:var(--cp-accent-text,var(--cp-accent));font:inherit;font-size:14px;font-weight:700;line-height:1.25;cursor:pointer}
.dk-add:disabled{opacity:.5;cursor:default}
.dk-card{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;box-sizing:border-box;min-width:0;padding:14px;border:1px solid var(--cp-off-line);border-radius:18px;background:color-mix(in srgb,var(--card-background-color) 45%,var(--cp-off-bg))}
.dk-hl{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0}
.dk-title{margin:0;font-size:15px;font-weight:700;line-height:1.3;color:var(--primary-text-color)}
.dk-note{margin:0;font-size:12.5px;line-height:1.5;color:var(--cp-muted-text,var(--secondary-text-color));overflow-wrap:anywhere}
.dk-note[data-center]{text-align:center;text-wrap:balance}
.dk-note button{display:inline;min-height:0;margin:0;padding:6px 2px;border:0;background:none;color:var(--cp-accent-text,var(--cp-accent));font:inherit;font-weight:700;cursor:pointer}
.dk-why:empty{display:none}
.dk-warnbox{display:flex;align-items:flex-start;gap:10px;margin:0;padding:11px 14px;border:1px solid rgba(var(--dk-t),.35);border-radius:14px;background:rgba(var(--dk-t),.08);font-size:13px;line-height:1.45;color:var(--primary-text-color)}
.dk-warnbox :is(.i,ha-icon){--is:18px;--mdc-icon-size:18px;flex:none;margin-top:1px;color:color-mix(in srgb,rgb(var(--dk-t)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.dk-steps{display:flex;gap:6px}.dk-steps>i{flex:1;height:5px;border-radius:3px;background:color-mix(in srgb,var(--primary-text-color) 14%,transparent)}.dk-steps>i.on{background:var(--cp-accent)}
.dk-opts{display:grid;gap:10px}
.dk-opt{display:flex;align-items:center;gap:12px;box-sizing:border-box;width:100%;min-height:62px;margin:0;padding:10px 14px;border:1px solid var(--cp-off-line);border-radius:15px;background:var(--cp-off-bg);color:var(--primary-text-color);font:inherit;font-size:14px;font-weight:600;line-height:1.3;text-align:start;cursor:pointer}
.dk-opt small{display:block;margin-top:2px;font-size:12px;font-weight:400;line-height:1.4;color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-opt>i{flex:none;box-sizing:border-box;width:20px;height:20px;border:2px solid var(--cp-muted-text,var(--secondary-text-color));border-radius:50%}
.dk-opt[aria-checked=true]{border-color:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.6);background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12)}.dk-opt[aria-checked=true]>i{border:6px solid var(--cp-accent)}
.dk-opt:disabled{opacity:.55;cursor:default}
.dk-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.dk-days>button{box-sizing:border-box;min-width:0;min-height:44px;margin:0;padding:2px;border:1px solid var(--cp-off-line);border-radius:12px;background:color-mix(in srgb,var(--card-background-color) 55%,transparent);color:var(--cp-muted-text,var(--secondary-text-color));font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.dk-days>button[aria-pressed=true]{border-color:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.5);background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.18);color:var(--cp-accent-text,var(--cp-accent))}
.dk-days>button:disabled{opacity:.55;cursor:default}
.dk-period{display:grid;grid-template-columns:minmax(min-content,1fr) auto minmax(min-content,1fr);align-items:center;gap:8px;min-width:0}
.dk-period>span{display:flex;gap:8px}.dk-period>span:last-child{justify-content:flex-end}
.dk-period>div{min-width:0;text-align:center}.dk-period>div b{display:block;font-size:15px;font-weight:700;line-height:1.3;font-variant-numeric:tabular-nums}.dk-period>div small{display:block;margin-top:1px;font-size:12px;line-height:1.35;color:var(--cp-muted-text,var(--secondary-text-color))}
.dk-rb{display:grid;place-items:center;flex:none;box-sizing:border-box;width:44px;height:44px;margin:0;padding:0;border:1px solid var(--cp-off-line);border-radius:50%;background:var(--cp-off-bg);color:var(--primary-text-color);font:inherit;cursor:pointer}
.dk-rb :is(.i,ha-icon){--is:20px;--mdc-icon-size:20px}.dk-rb:disabled{opacity:.35;cursor:default}
.dk-rb[aria-expanded=true]{border-color:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.55);color:var(--cp-accent-text,var(--cp-accent))}
.dk-bar{display:flex;gap:3px;height:10px}.dk-bar>i{display:block;min-width:5px;border-radius:5px;background:rgb(var(--dk-t))}.dk-bar>i[data-rest]{background:color-mix(in srgb,var(--primary-text-color) 14%,transparent)}
.dk-big{font-size:36px;line-height:1.1;font-weight:730;letter-spacing:-.025em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.dk-big>i{margin-inline-start:.3em;font-size:.5em;font-style:normal;letter-spacing:0}
.dk-clock{position:relative;display:block;text-align:center;color:var(--primary-text-color)}.dk-clock>small{display:block;font-size:13px;line-height:1.35}.dk-clock>b{display:block;font-size:54px;line-height:1.12;font-weight:720;letter-spacing:-.03em;font-variant-numeric:tabular-nums}.dk-clock>b>i{margin-inline-start:.12em;font-size:.42em;font-style:normal;font-weight:650;letter-spacing:0}
label.dk-clock{cursor:pointer}.dk-clock>input{position:absolute;left:50%;bottom:4px;box-sizing:border-box;width:min(250px,100%);height:56px;margin:0;padding:0 10px;border:1px solid var(--cp-accent);border-radius:14px;background:var(--card-background-color);color:var(--primary-text-color);font:inherit;font-size:30px;font-weight:700;text-align:center;opacity:0;transform:translateX(-50%);cursor:pointer}.dk-clock:focus-within>input{opacity:1}.dk-clock:focus-within>b{visibility:hidden}.dk-clock>input:focus{outline:0}.dk-clock>input:disabled{cursor:default}
:is(.dk,.dk-list,.dk-card,.dk-seg,.dk-days,.dk-step,.dk-two) :is(button,summary,a):focus-visible{outline:2px solid var(--cp-accent);outline-offset:2px}
.dk-list>:is(.dk-row,.dk-more,summary):focus-visible{outline:2px solid var(--cp-accent);outline-offset:-3px;border-radius:14px}
:has(>.dk-art){position:relative;isolation:isolate}
.dk-art{position:absolute;z-index:-1;inset:0 0 auto 0;height:var(--dk-ah,430px);max-height:100%;border-radius:inherit;pointer-events:none;background:radial-gradient(78% 58% at 50% 42%,rgba(var(--dk-t),.17),rgba(var(--dk-t),.05) 58%,transparent 78%)}
.dk-art[data-pic]{background:var(--dk-img) var(--dk-ap,72% 18%)/var(--dk-as,cover) no-repeat;-webkit-mask-image:linear-gradient(180deg,rgba(0,0,0,.8),rgba(0,0,0,.64) 45%,transparent),linear-gradient(90deg,rgba(0,0,0,.3),#000 74%);-webkit-mask-composite:source-in;mask-image:linear-gradient(180deg,rgba(0,0,0,.8),rgba(0,0,0,.64) 45%,transparent),linear-gradient(90deg,rgba(0,0,0,.3),#000 74%);mask-composite:intersect}
/* the pictures are drawn for a dark window; on a light one they keep their own colours, lighter and very faint */
:host([data-scheme=light]) .dk-art[data-pic]{opacity:.36;filter:contrast(.6) brightness(1.55) saturate(1.5)}ha-card[data-scheme=light] .dk-art[data-pic]{opacity:.36;filter:contrast(.6) brightness(1.55) saturate(1.5)}
@media (prefers-reduced-motion:reduce){.dk-chev,.dk-sw,.dk-sw::after{transition:none}}
.dk-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (max-width:340px){.dk .dk-chips:not(.dk-wrap){gap:5px}.dk .dk-chips:not(.dk-wrap)>.dk-chip:not(:only-child){gap:4px;padding-inline:8px;font-size:11.5px}}
@media (max-width:360px){.dk-chips:not(.dk-wrap){gap:6px}.dk-chips:not(.dk-wrap)>.dk-chip:not(:only-child){padding-inline:10px;font-size:12px}.dk-step{gap:8px}.dk-step .dk-ring{width:min(var(--dk-size,220px),calc(100% - 112px))}.dk-pm{width:46px;height:46px}.dk-seg>button{font-size:12.5px;padding:4px}.dk-tile{padding:10px 11px}.dk-tile>b{font-size:18px}.dk-row{gap:10px;padding:9px 11px}.dk-clock>b{font-size:46px}}
@media (max-width:400px){.dk-seg:has(>button:nth-child(4))>button{font-size:12.5px;padding:4px}}
@media (max-width:340px){.dk-seg>button,.dk-seg:has(>button:nth-child(4))>button{font-size:12px;padding:4px 3px}}
`;
/* Pictures behind a window's header: name -> [file in images/control-center/, position, size]. A name without a picture keeps the
   soft glow in the window's own tone, so nothing is requested that is not there. */
const KIT_ART = {
  plan: ["charge-plan-bg.webp", "74% 10%"], quiet: ["quiet-hours-bg.webp", "76% 0", "auto 135%"], climate: ["climate-bg.webp", "74% 10%"], morning: ["schedule-bg.webp", "90% 0"],
  departure: ["departure-bg.webp", "60% 20%", "auto 150%"],
  protection: ["battery-protection-bg.webp", "82% 5%"], fuel: ["fuel-bg.webp", "85% 5%"], service: ["maintenance-bg.webp", "100% 5%"],
};
const KIT = {
  css: KIT_CSS,
  attrs: (o) => Object.entries(o || {}).map(([k, v]) => (v === false || v === null || v === undefined ? "" : v === true ? ` ${k}` : ` ${k}="${esc(v)}"`)).join(""),
  /* A long German word in a narrow title gets its break point (a soft hyphen: shown only where the line really breaks), because
     not every browser has the word list that hyphens:auto needs. For shown text only, never for a value or a label to compare. */
  soft: (text) => String(text ?? "").replace(/(\p{L}{6,}ungs)(?=\p{L}{5,})/gu, "$1\u00ad").replace(/(\p{L}{8,})(?=[bdfgklmnprtz]ungen(?!\p{L}))/gu, "$1\u00ad"),
  chev: (down) => `<svg class="dk-chev" viewBox="0 0 24 24" aria-hidden="true"${down ? " data-down" : ""}><path d="${down ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"}"/></svg>`,
  sign: (name) => `<svg class="dk-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${{ plus: "M12 5v14M5 12h14", minus: "M5 12h14", close: "M6 6l12 12M18 6 6 18", left: "m15 6-6 6 6 6", right: "m9 6 6 6-6 6", check: "m5 12.5 4.5 4.5L19 7.5", play: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM10.2 8.8v6.4l5.2-3.2Z", stop: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9.3 9.3h5.4v5.4H9.3Z" }[name]}"/></svg>`,
  /* The segments of a ring. from/to are parts of the whole (0–1); from > to runs over the top, as a night does on a day dial.
     bar: [width, height] for a ring under 100 px (a tile): fewer, thicker bars, the first just after the top, and a thicker mark.
     run: { from, to, at }: a part that is on its way (class "go"; --i is the place of each bar in the wave, the window moves it). */
  segments({ n = 60, from = 0, to = 0, at = null, mark = null, bar = null, run = null } = {}) {
    const [w, h] = bar || [8.4, 26], y = bar ? 1.2 : 7, rx = bar ? (w * 0.38).toFixed(1) : 3.2;
    let out = "", k = 0;
    for (let i = 0; i < n; i++) {
      const p = (i + 0.5) / n, on = from === to ? false : from < to ? p >= from && p < to : p >= from || p < to, go = !on && !!run && p >= run.from && p < run.to;
      const c = on && at ? at(p) : go && run.at ? run.at(p) : "", css = [c ? `--c:${c}` : "", go ? `--i:${k++}` : ""].filter(Boolean).join(";");
      out += `<rect class="dk-s${on ? " on" : go ? " go" : ""}" x="${120 - w / 2}" y="${y}" width="${w}" height="${h}" rx="${rx}" transform="rotate(${((bar ? i + 0.5 : i) * 360 / n).toFixed(2)} 120 120)"${css ? ` style="${css}"` : ""}/>`;
    }
    if (Number.isFinite(mark)) out += `<rect class="dk-mark" ${bar ? `x="115.9" y="-7.2" width="8.2" height="${(h + 16.8).toFixed(1)}" rx="4.1"` : 'x="118.1" y="0" width="3.8" height="40" rx="1.9"'} transform="rotate(${(mark * 360).toFixed(2)} 120 120)"/>`;
    return out;
  },
  /* The text in the middle: an icon, a line above, the value with its unit, a line below. Long values take a smaller size. */
  middle({ icon = "", top = "", value = "", unit = "", sub = "", word = false } = {}) {
    const len = String(value).length + (String(unit).length > 3 ? 1 : 0);
    return icon + (top ? `<small>${esc(top)}</small>` : "") + (value !== "" ? `<b data-dk-val data-len="${word ? "w" : len <= 3 ? "l" : len <= 5 ? "m" : "s"}"${word && /\S{12}/.test(value) ? " data-long" : ""}>${esc(value)}${unit ? `<i>${esc(unit)}</i>` : ""}</b>` : "") + (sub ? `<small data-dk-sub>${esc(sub)}</small>` : "");
  },
  /* The same ring with new values, in place: used while a button is held or a slider moves, so nothing that has the
     finger or the focus is ever replaced. The icon stays as it is. */
  paint(ring, o = {}) {
    if (!ring) return;
    const svg = ring.querySelector(".dk-svg"), mid = ring.querySelector(".dk-mid"), next = document.createElement("div");
    svg.innerHTML = this.segments(o); next.innerHTML = o.mid || this.middle(o);
    for (const part of ["[data-dk-val]", "[data-dk-sub]"]) { const now = mid.querySelector(part), to = next.querySelector(part); if (now && to && now.outerHTML !== to.outerHTML) now.replaceWith(to); }
    if (o.label) ring.setAttribute("aria-label", o.label);
    ring.toggleAttribute("data-dim", !!o.off);
  },
  ring(o = {}) {
    return `<div class="dk-ring" data-dk="${esc(o.tone || "")}"${o.size ? ` style="--dk-size:${Number(o.size)}px"` : ""}${o.off ? " data-dim" : ""}${o.label ? ` role="img" aria-label="${esc(o.label)}"` : ""}${this.attrs(o.attrs)}><svg class="dk-svg" viewBox="0 0 240 240" aria-hidden="true">${this.segments(o)}</svg><div class="dk-mid"${o.label ? ' aria-hidden="true"' : ""}>${o.mid || this.middle(o)}</div></div>`;
  },
  /* A ring that is a day: midnight on top, noon at the bottom. from/to in minutes of the day; hours = the four formatted labels. */
  dial(o = {}) {
    const day = (v) => (Number.isFinite(v) ? (((v % 1440) + 1440) % 1440) / 1440 : 0), known = Number.isFinite(o.from) && Number.isFinite(o.to);
    return `<div class="dk-dial">${this.ring({ n: 48, size: 212, ...o, from: known ? day(o.from) : 0, to: known ? day(o.to) : 0 })}${(o.hours || []).map((h) => `<span class="dk-h" aria-hidden="true">${esc(this.hour(h))}</span>`).join("")}</div>`;
  },
  /* "06:00" or "6:00 am", already written by the shared clock formatter, as a short dial label */
  hour: (text) => String(text || "").replace(/[:.]00(?=\D*$)/, ""),
  /* minutes from start to end of a daily window (it may run over midnight); null when a time is missing */
  span: (from, to) => (Number.isFinite(from) && Number.isFinite(to) ? (to - from + 1440) % 1440 : null),
  icon: (html, tone = "") => `<span class="dk-g" data-dk="${esc(tone)}" aria-hidden="true">${html}</span>`,
  /* One line of a list. end is markup (a switch, a value, a button); href, act or tag make the whole line a control. */
  row({ icon = "", tone = "", title = "", sub = "", end = "", tag = "div", cls = "", attrs = {}, subAttrs = {}, more = "" } = {}) {
    return `<${tag} class="dk-row${cls ? " " + cls : ""}"${tag === "button" ? ' type="button"' : ""}${this.attrs(attrs)}>${icon ? this.icon(icon, tone) : ""}<span class="dk-x">${esc(title)}${sub ? `<small${this.attrs(subAttrs)}>${esc(sub)}</small>` : ""}${more}</span>${end}</${tag}>`;
  },
  sw: () => '<span class="dk-sw" aria-hidden="true"></span>',
  toggle: (label, checked, { disabled = false, attrs = {} } = {}) => `<span class="dk-tg"><input type="checkbox" role="switch" aria-label="${esc(label)}"${checked ? " checked" : ""}${disabled ? " disabled" : ""}${KIT.attrs(attrs)}><span class="dk-sw" aria-hidden="true"></span></span>`,
  /* A line whose value is chosen from a list: the native select lies over the whole line. shown = the text of the chosen value. */
  pick({ icon = "", tone = "", title = "", sub = "", options = [], value, shown, label = "", attrs = {}, disabled = false } = {}) {
    return `<label class="dk-row dk-pick">${icon ? this.icon(icon, tone) : ""}<span class="dk-x">${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}</span>${this.value(shown ?? (options.find(([k]) => k === value) || [])[1] ?? "", { chev: true, attrs: { "data-picked": true } })}<select aria-label="${esc(label || title)}"${this.attrs(attrs)}${disabled ? " disabled" : ""}>${options.map(([k, text]) => `<option value="${esc(k)}"${k === value ? " selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
  },
  /* A small round-cornered icon button at the end of a line. */
  iconButton: (html, label, attrs) => `<button type="button" class="dk-ib" aria-label="${esc(label)}"${KIT.attrs(attrs)}>${html}</button>`,
  /* How long something lasts, for the middle of a dial: "8 hours", "4:20 hours", "45 min". words = translated [min, hour, hours]. */
  length(minutes, [min, hour, hours]) {
    if (minutes < 60) return { value: String(minutes), unit: min };
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return { value: m ? `${h}:${String(m).padStart(2, "0")}` : String(h), unit: minutes === 60 ? hour : hours };
  },
  value: (text, { chev = false, strong = false, attrs = {} } = {}) => `<span class="dk-v"${strong ? " data-strong" : ""}${KIT.attrs(attrs)}>${esc(text)}${chev ? KIT.chev() : ""}</span>`,
  list: (rows, attrs) => `<div class="dk-list"${KIT.attrs(attrs)}>${Array.isArray(rows) ? rows.join("") : rows}</div>`,
  /* One choice out of a few. items: [value, label, icon markup, extra attributes]. */
  seg({ items = [], value, label = "", cls = "", attr = "data-v", attrs = {}, extra = {}, disabled = false, tabs = false } = {}) {
    return `<div class="dk-seg${cls ? " " + cls : ""}" role="${tabs ? "tablist" : "group"}"${label ? ` aria-label="${esc(label)}"` : ""}${this.attrs(attrs)}>${items.map(([v, text, icon = "", more = {}]) => `<button type="button"${tabs ? ` role="tab" aria-selected="${v === value}"` : ` aria-pressed="${v === value}"`} ${attr}="${esc(v)}"${this.attrs({ ...extra, ...more })}${disabled ? " disabled" : ""}>${icon}${esc(text)}</button>`).join("")}</div>`;
  },
  chip: (text, { icon = "", tone = "", tick = false, tag = "span", cls = "", strong = false, before = "", attrs = {} } = {}) => `<${tag} class="dk-chip${cls ? " " + cls : ""}"${tag === "button" ? ' type="button"' : ""} data-dk="${esc(tone)}"${strong ? " data-tone" : ""}${KIT.attrs(attrs)}>${tick ? '<i class="dk-tick" aria-hidden="true"></i>' : ""}${icon}<span>${before}${esc(text)}</span></${tag}>`,
  chips: (list) => (list.some(Boolean) ? `<div class="dk-chips">${list.filter(Boolean).join("")}</div>` : ""),
  /* A small button at the end of a row; tone "warn" is the one look for "a price is missing". */
  pill: (text, { tone = "", icon = "", chev = false, tag = "button", attrs = {} } = {}) => `<${tag} class="dk-pill"${tag === "button" ? ' type="button"' : ""}${tone ? ` data-tone data-dk="${esc(tone)}"` : ""}${KIT.attrs(attrs)}>${icon}${esc(text)}${chev ? KIT.chev() : ""}</${tag}>`,
  add: (text, attrs) => `<button type="button" class="dk-add"${KIT.attrs(attrs)}>${KIT.sign("plus")}<span>${esc(text)}</span></button>`,
  go: (text, { icon = "", quiet = false, cls = "", attrs = {} } = {}) => `<button type="button" class="dk-go${cls ? " " + cls : ""}"${quiet ? " data-quiet" : ""}${KIT.attrs(attrs)}>${icon}<span>${esc(text)}</span></button>`,
  pm: (name, label, attrs) => `<button type="button" class="dk-pm" aria-label="${esc(label)}"${KIT.attrs(attrs)}>${KIT.sign(name)}</button>`,
  label: (text, end = "") => `<div class="dk-lab"><span>${esc(text)}</span>${end}</div>`,
  note: (text, attrs) => `<p class="dk-note"${KIT.attrs(attrs)}>${esc(text)}</p>`,
  box: (text, { icon = "", tone = "warn", attrs = {} } = {}) => `<p class="dk-warnbox" data-dk="${esc(tone)}"${KIT.attrs(attrs)}>${icon}<span>${esc(text)}</span></p>`,
  steps: (n, done) => `<div class="dk-steps" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i${i < done ? ' class="on"' : ""}></i>`).join("")}</div>`,
  /* A start or end time: the text in the Home Assistant clock format, with the native time field (machine value) over it. */
  time: ({ icon = "", label = "", name = "", text = "", value = "", type = "time", cls = "", attrs = {}, disabled = false }) => `<label class="dk-tile dk-time${cls ? " " + cls : ""}"><small>${icon}${esc(label)}</small><b aria-hidden="true">${esc(text || "—")}</b><input type="${type}" value="${esc(value || "")}" aria-label="${esc(name || label)}"${KIT.attrs(attrs)}${disabled ? " disabled" : ""}></label>`,
  tile: ({ icon = "", label = "", text = "", off = false }) => `<div class="dk-tile"${off ? " data-dim" : ""}><small>${icon}${esc(label)}</small><b>${esc(text || "—")}</b></div>`,
  /* "7:30 am" split so the am/pm part is written smaller */
  clock(text) {
    const m = /^(\D*)(\d{1,2}[:.]\d{2})(\D*)$/.exec(String(text || "").trim());
    return m ? `${m[1] ? `<i>${esc(m[1].trim())}</i> ` : ""}${esc(m[2])}${m[3].trim() ? `<i>${esc(m[3].trim())}</i>` : ""}` : esc(text || "—");
  },
  /* The period line: earlier, the period with a line below, later, the calendar (or extra: a control of the window itself). */
  period({ title = "", sub = "", cls = "", titleAttrs = {}, prev = null, next = null, calendar = null, icon = "", labels = {}, extra = "", calendarFirst = false }) {
    const round = (attrs, label, body) => (attrs ? `<button type="button" class="dk-rb" aria-label="${esc(label || "")}" title="${esc(label || "")}"${KIT.attrs(attrs)}>${body}</button>` : "");
    return `<div class="dk-period${cls ? " " + cls : ""}"><span>${round(prev, labels.prev, KIT.sign("left"))}</span><div><b${KIT.attrs(titleAttrs)}>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div><span>${calendarFirst ? round(calendar, labels.calendar, icon) : ""}${round(next, labels.next, KIT.sign("right"))}${calendarFirst ? "" : round(calendar, labels.calendar, icon)}${extra}</span></div>`;
  },
  /* The cool-to-warm scale of a cabin temperature ring, 18 to 32 °C: cool, comfortable, warm. The lowest temperature
     still lights a short cool arc, so 18 °C never looks like an empty ring. */
  heat(part) {
    const p = Math.max(0, (part - 0.14) / 0.86);
    if (p < 0.28) return `color-mix(in srgb,rgb(var(--ds-ok,52,211,153)) ${(p / 0.28 * 100).toFixed(0)}%,rgb(var(--pc-climate)))`;
    if (p <= 0.43) return "rgb(var(--ds-ok,52,211,153))";
    return `color-mix(in srgb,rgb(var(--pc-heat)) ${((p - 0.43) / 0.57 * 100).toFixed(0)}%,rgb(var(--ds-ok,52,211,153)))`;
  },
  heatPart: (temp) => 0.14 + 0.86 * Math.max(0, Math.min(1, (Number(temp) - 18) / 14)),
  /* The picture (or the glow) behind a window. The window is position:relative and isolated; see .dk-art. */
  art(name, tone = "", height = 0) {
    const pic = KIT_ART[name], size = height ? `--dk-ah:${Number(height)}px;` : "";
    if (!pic) return `<span class="dk-art" aria-hidden="true" data-dk="${esc(tone)}"${size ? ` style="${size}"` : ""}></span>`;
    return `<span class="dk-art" aria-hidden="true" data-pic data-dk="${esc(tone)}" style="${size}--dk-img:url('${esc(layerAsset(`${SCRIPT_BASE}images/control-center/${pic[0]}`))}');--dk-ap:${esc(pic[1] || "72% 18%")}${pic[2] ? `;--dk-as:${esc(pic[2])}` : ""}"></span>`;
  },
};
