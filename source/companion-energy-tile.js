/* Energy tile for one card: the battery/fuel tile in the stats row (ring, half gauge, liquid or two rings; ranges, SOC and fuel %, charge-limit tick, charging roll), its exclusive styles and the animation-keeping write of the stats row. Pure functions: the card passes
   its values in (energyTileMarkup) and the charger limit comes from Charging Controls as limitOn; the plan button is its markup.
   Function declarations, so the card stylesheet can include energyTileCss() although this file comes later in the bundle. */
function energyTileCss() {
  return `.gauge { position:absolute; right:-35px; bottom:-35px; width: 150px; height: 150px; pointer-events:none; }
.gauge svg { width:100%; height:100%; overflow:visible; }
.gauge circle { fill:none; stroke-linecap:round; } .gauge .tr { stroke: var(--ds-line); } .gauge line.tg { stroke:rgb(var(--ds-info)); stroke-width:1.4; stroke-linecap:butt; } .gauge line.tg.off { stroke:var(--ds-fg2); }
.gauge .ev { stroke: rgb(var(--ds-ev)); filter: drop-shadow(0 0 4px rgba(var(--ds-ev), .5)); transition: stroke-dasharray .8s ease; }
.gauge .fu { stroke: rgb(var(--ds-fu)); transition: stroke-dasharray .8s ease; }
.gauge .c { position:absolute; inset:0; display:grid; place-items:center; font-size:29px; font-weight:700; letter-spacing:-.03em; color: var(--ds-fg); }
.gauge .c { display:flex; flex-direction:column; justify-content:center; align-items:center; line-height:1.05; }
.gauge .c .gf { display:inline-flex; align-items:center; gap:2px; font-size:15px; font-weight:700; letter-spacing:-.02em; margin-top:2px; } .gauge .c .gf svg.i { width:14px; height:14px; transform:none; overflow:visible; } .t2.batt .gf > i { display:inline-flex; font-style:normal; color:rgb(var(--ds-fu)); } /* the icon carries the level colour, the number stays readable text */
.gauge .c small { font-size:12px; font-weight:500; color: var(--ds-fg2); }
.gauge .c .lim { margin-top:2px; font-size:10.5px; font-weight:500; letter-spacing:0; line-height:1.2; color: var(--ds-fg2); white-space:nowrap; } .gauge .c .lim b { font-weight:700; color: var(--ds-fg); opacity:.85; } /* charge limit under the fuel percentage: quiet text, the value a little stronger */
.gauge .c.hl { padding-bottom:16px; box-sizing:border-box; } .t2.batt { position:relative; }
.t2.batt[data-eui=gauge] { container-type:inline-size; } .t2.batt[data-eui=gauge] > .lg:not(.hv) { display:none; }
.hg { position:relative; width:100%; margin-top:6px; pointer-events:none; }
.t2 .lg.hv { flex-direction:row; justify-content:space-between; gap:6px; margin-top:6px; }
@container (min-width: 250px) { .t2.batt[data-eui=gauge] > .lg:not(.hv) { display:flex; } .t2 .lg.hv { display:none; } .hg { position:absolute; right:-4px; bottom:6px; width:68%; margin:0; } }
.hg svg { display:block; width:100%; overflow:visible; } .hg line.tg { stroke:rgb(var(--ds-info)); stroke-width:3; stroke-linecap:round; } .hg line.tg.off { stroke:var(--ds-fg2); }
.hg > svg path { fill:none; stroke-width:12; stroke-linecap:round; } .hg .tr { stroke: var(--ds-line); } .hg .ev { stroke: rgb(var(--ds-ev)); filter: drop-shadow(0 0 4px rgba(var(--ds-ev), .5)); transition: stroke-dasharray .8s ease; } .hg .fu { stroke: rgb(var(--ds-fu)); transition: stroke-dasharray .8s ease; }
.hg .fg { stroke: rgb(var(--ds-ev)); opacity:.28; } .hg .fp { stroke: rgb(var(--ds-ev)); filter: drop-shadow(0 0 3px rgba(var(--ds-ev), .9)); animation: ds-chgflow 2.4s cubic-bezier(.45,.05,.55,.95) infinite, ds-chgfade 2.4s linear infinite; }
.hg .c { position:absolute; left:0; right:0; bottom:0; display:flex; flex-direction:column; align-items:center; line-height:1.05; font-size:clamp(19px, 12.5cqw, 28px); font-weight:700; letter-spacing:-.03em; color: var(--ds-fg); }
.hg .c small { font-size:12px; font-weight:500; color: var(--ds-fg2); }
.hg .c .gf { display:inline-flex; align-items:center; gap:2px; font-size:clamp(12px, 7cqw, 15px); font-weight:700; letter-spacing:-.02em; margin-top:2px; } .hg .c .gf svg.i { width:14px; height:14px; transform:none; overflow:visible; }
.t2.batt[data-eui=liquid] { container-type:inline-size; }
/* Edge-mounted like the Temperature tile's power button: the same size (112 px circle, box 114 px) on every tile width, a small
   part cut by the bottom edge, and 3 % past the right edge on roomy tiles, up to 14 % where the text needs the room (only the outer ring; the percentages and the petrol ring stay
   whole). It only shrinks on narrow tiles, so the left column keeps its text clear. */
.t2.batt[data-eui=liquid]::before, .lq { --lqd:clamp(66px, max(calc(57cqw + 5px), calc(113cqw - 68px), calc(200cqw - 196px)), 114px); }
.t2.batt[data-eui=liquid]::before { content:""; float:right; width:0; height:calc(var(--lqd) + 17px); } /* a few px taller than a plain tile, so a long status line clears the circle; also when idle, so nothing shifts */
.lq { position:absolute; right:clamp(calc(var(--lqd) * -.14), calc(50cqw - 96px), calc(var(--lqd) * -.035)); bottom:calc(var(--lqd) / -12); width:var(--lqd); height:var(--lqd); pointer-events:none; }
.lq svg { display:block; width:100%; height:100%; overflow:visible; }
.lq .lq-tr { fill:var(--ds-line); } .lq .lq-edge { fill:none; stroke:rgba(var(--ds-ev),.4); stroke-width:.7; } .lq .lq-fr { fill:none; stroke:var(--ds-line); stroke-width:3.2; } .lq .lq-fu { fill:none; stroke:rgb(var(--ds-fu)); stroke-width:3.2; stroke-linecap:round; }
.lq .lq-wv { transition:transform 2.2s cubic-bezier(.3,0,.2,1); } .lq[data-on="0"] .lq-wv { transform:scaleY(.35); }
.lq .lq-w { fill:rgb(var(--ds-ev)); } .lq .lq-w1 { opacity:.82; stroke:light-dark(var(--ds-card), var(--ds-fg)); stroke-width:.7; stroke-opacity:.6; } .lq .lq-w2 { opacity:.5; } .lq .lq-w3 { opacity:.36; }
.lq[data-on="1"] .lq-w1 { animation:lq-d1 3.4s linear infinite; } .lq[data-on="1"] .lq-w2 { animation:lq-d2 4.3s linear infinite reverse; } .lq[data-on="1"] .lq-w3 { animation:lq-d3 5.2s linear infinite; }
.lq .lq-m { fill:rgb(var(--ds-ev)); opacity:.17; } .lq[data-on="1"] .lq-m { animation:lq-d1 6.4s linear infinite reverse; } /* the faint pool in the centre is decoration only: the ring is the reading */
.lq .lq-b { fill:rgb(var(--ds-ev)); opacity:0; }
.lq .lq-gh { fill:rgb(var(--ds-ev)); fill-opacity:.2; stroke:rgb(var(--ds-ev)); stroke-width:.9; stroke-opacity:.55; } .lq .lq-gh.off { fill:var(--ds-fg2); stroke:var(--ds-fg2); } /* ghost liquid: the room left up to the charge limit */
.lq[data-on="1"] .lq-gh { animation:lq-d1 5.6s linear infinite reverse; }
.lq[data-on="1"] .lq-b { animation:lq-rise var(--bd,2.4s) linear infinite; animation-delay:var(--bl,0s); }
.lq .c { position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; line-height:1.05; font-size:calc(var(--lqd) * .23); font-weight:700; letter-spacing:-.03em; color:var(--ds-fg); font-variant-numeric:tabular-nums; }
.lq .c small { font-size:.5em; font-weight:600; margin-left:1px; } .lq .c .lc { font-size:clamp(10px, calc(var(--lqd) * .095), 13px); font-weight:700; letter-spacing:.01em; opacity:1; margin-bottom:1px; max-width:100%; white-space:nowrap; } .lq .c .gf { display:inline-flex; align-items:center; font-size:clamp(11px, calc(var(--lqd) * .125), 15px); font-weight:700; margin-top:1px; } .lq .c .gf small { font-size:.8em; }
.lq .c .gf i { display:inline-flex; margin-right:2px; font-style:normal; } .lq .c .gf svg.i { width:1em; height:1em; transform:none; overflow:visible; }
/* very narrow tiles (circle under 80 px): "Charging" is left to the status line above */
@container (max-width: 121.9px) { .lq .c .lc { display:none; } .lq .c > span:not(.gf) > small { font-size:.43em; } .lq .c .gf small { font-size:.72em; } }
@keyframes lq-d1 { from { transform:translateX(0); } to { transform:translateX(-24px); } } @keyframes lq-d2 { from { transform:translateX(0); } to { transform:translateX(-18px); } } @keyframes lq-d3 { from { transform:translateX(0); } to { transform:translateX(-14px); } }
@keyframes lq-rise { 0% { transform:translate(0,0); opacity:0; } 15% { opacity:1; } 70% { opacity:.85; } 100% { transform:translate(calc(var(--dx,0) * 1px), calc(var(--lh,10) * -1px)); opacity:0; } }
/* Two rings: the battery in bars and the petrol as a smooth line, each with its range under it. Without petrol: one large ring beside its range.
   Every size follows the tile's inner width (99 px on a 296 px card, 155 px at 390 px), so the tile keeps its height while charging. */
.t2.batt[data-eui=rings] { --keep:100%; box-sizing:border-box; display:flex; flex-direction:column; min-height:142px; padding-bottom:10px; } ha-card[data-scheme=light] .t2.batt[data-eui=rings] { --keep:56%; }
.t2w > .t2.batt[data-eui=rings] .tt { font-size:clamp(12px, 11.2cqw, 14.5px); line-height:17px; white-space:nowrap; } .t2.batt[data-eui=rings] .ts.chg { max-width:none; margin-top:5px; font-size:13px; line-height:17px; }
.t2.batt[data-eui=rings] .ts.chg :is(.cw3, .cw) { height:17px; line-height:17px; } .t2.batt[data-eui=rings] .ts.chg .rl3 > b { height:17px; line-height:17px; }
.er { --d:clamp(44px, calc(50cqw - 5px), 66px); flex:1; display:grid; grid-template-columns:1fr 1fr; gap:10px; align-items:end; justify-items:center; font-variant-numeric:tabular-nums; } .ts.chg ~ .er { --d:clamp(44px, calc(50cqw - 5px), 56px); }
.er .ev, .er.ev { --c:rgb(var(--ds-ev)); } .er .fu { --c:var(--series-fuel); } .er[data-low="1"] .fu { --c:rgb(var(--ds-fu)); } /* petrol has its own colour (as in the charts) until it is low */
.er-c { display:grid; justify-items:center; gap:6px; min-width:0; } .ts.chg ~ .er .er-c { gap:4px; }
.er-g { position:relative; width:var(--d); height:var(--d); } .er-g svg { display:block; width:100%; height:100%; overflow:visible; }
.er-g > b { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:calc(var(--d) * .28); font-weight:680; letter-spacing:-.035em; color:var(--ds-fg); } .er-g small { margin-left:1px; padding-top:.35em; font-size:.58em; font-weight:500; letter-spacing:0; color:var(--ds-fg2); }
.er-g .dk-s.go { opacity:.3; animation:er-run 2.4s ease-in-out infinite; animation-delay:calc(var(--i) * .16s - 4.8s); } @keyframes er-run { 0%,100% { opacity:.2; } 35% { opacity:1; } }
.er-g .dk-mark { fill:rgb(var(--ds-info)); } .er-g .off .dk-mark { fill:var(--ds-fg2); } .er-t, .er-v { fill:none; stroke:var(--ds-line); stroke-width:7; } .er-v { stroke:var(--c); stroke-linecap:round; }
.er-n { display:inline-flex; align-items:center; gap:3px; height:16px; font-size:clamp(11.5px, 9.5cqw, 13.5px); line-height:16px; white-space:nowrap; } .er-n .i { --is:1.04em; color:color-mix(in srgb, var(--c) var(--keep), var(--ds-fg)); } .er-n b { font-weight:680; letter-spacing:-.02em; color:var(--ds-fg); } .er-n small { font-size:.84em; color:var(--ds-fg2); }
.er.one { --d:clamp(60px, 57cqw, 88px); grid-template-columns:1fr auto; gap:6px; } .ts.chg ~ .er.one { --d:clamp(60px, 57cqw, 76px); }
.er.one .er-n { display:grid; justify-self:start; justify-items:start; gap:2px; height:auto; font-size:clamp(18px, 16cqw, 25px); line-height:1; } .er.one .er-n .i { --is:.8em; margin-left:-2px; } .er.one .er-n small { font-size:13px; line-height:14px; }
@container (min-width: 190px) { .er:not(.one) .er-n { font-size:14.5px; } }
@container (max-width: 125px) { .er:not(.one) { gap:5px; } .er-n { gap:2px; } .er-n small { font-size:.8em; } }
@container (max-width: 115px) { .er:not(.one) { margin-inline:-5px; } } /* a range of four digits keeps clear of the other one */
/* narrow tile: the two 24 px buttons stand as far apart as the title allows, so each has a finger-sized area that does not reach the other */
@container energy (max-width: 150px) { .t2w:has(> [data-eui=rings]) > .cpb { --cr:clamp(32px, calc(100cqw - 95px), 41px); } .t2w > .t2.batt[data-eui=rings] .tt { letter-spacing:-.03em; } .t2w:has(> [data-eui=rings]) > .cpb::before { inset:-11px -19px -11px calc(29px - var(--cr)); } .t2w:has(> [data-eui=rings]) > .cpb + .cpl { right:var(--cr); } .t2w:has(> [data-eui=rings]) > .cpb + .cpl::before { inset:-11px -1px -11px -21px; } }
@media (prefers-reduced-motion: reduce) { .er-g .dk-s.go { animation:none; } .hg .fp { animation:none; opacity:0; } .lq[data-on="1"] .lq-w, .lq[data-on="1"] .lq-m, .lq[data-on="1"] .lq-b, .lq[data-on="1"] .lq-gh { animation:none; } .lq .lq-wv { transition:none; } }
`;
}
/* Liquid style: the outer ring is the reservoir (a 100-unit circle, outer radius 49, inner radius 37). */
function energyLiquidRing() { return "M1 50a49 49 0 1 0 98 0a49 49 0 1 0-98 0ZM13 50a37 37 0 1 0 74 0a37 37 0 1 0-74 0Z"; }
/* The surface height for a level: the FILLED AREA of the VISIBLE ring is proportional to the percentage (not the height), found
   by halving. The tile's bottom edge cuts the lowest twelfth of the circle (.lq bottom), so 0 % is that edge and 100 % the top.
   Empty and full lie a little outside the ring, so no wave leaves a sliver or a gap. null = unknown = empty. */
function energyLiquidY(pct) {
  if (pct === null || pct <= 0) return 105;
  if (pct >= 100) return -5;
  const below = (r, d) => (d <= -r ? 0 : d >= r ? Math.PI * r * r : r * r * Math.acos(-d / r) + d * Math.sqrt(r * r - d * d)); /* circle area under the height d above the centre */
  const ring = (d) => below(49, d) - below(37, d), floor = 50 - 1100 / 12; /* the tile edge, as a height above the centre */
  const goal = ring(floor) + (pct / 100) * (ring(49) - ring(floor));
  let lo = floor, hi = 49;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (ring(mid) < goal) lo = mid; else hi = mid; }
  return 50 - (lo + hi) / 2;
}
/* The tile markup. m: bat, range, fuel, fuelPct, fu, evRgb, fuRgb, charging, leftTxt, remaining (charge time left), chargeTarget,
   limitOn, energyUi, energySheet, chgRoll, batteryId, planButton, limitButton; only the two rings use fuelLow; every design writes rangeUnit and fuelUnit. */
function energyTileMarkup(m) {
  const { bat, range, fuel, fuelPct, fu, evRgb, fuRgb, charging, leftTxt, remaining, chargeTarget, limitOn, energyUi, energySheet, chgRoll: rollOn, batteryId, planButton, limitButton } = m;
  const num = (n) => (n === null ? "--" : Math.round(n)), cl = (x) => (x === null ? 0 : Math.min(100, Math.max(0, x)));
  const chgSub = "";
  /* Circle: the percentage corresponds to the VISIBLE arc (from the bottom edge of the tile to the right edge), not the whole circle */
  const GD = 40, GS = 1.5, arc = (r) => { const rp = r * GS, a = (x) => (x * 180) / Math.PI; return [180 - a(Math.asin(Math.min(1, GD / rp))) - 4, 360 - a(Math.acos(Math.min(1, GD / rp))) + 4]; };
  const [o0, o1] = arc(44), [i0, i1] = arc(33), at = (a0, a1, p) => a0 + ((a1 - a0) * cl(p)) / 100, f1 = (x) => x.toFixed(1);
  const oEnd = at(o0, o1, bat);
  const clOn = limitOn; /* the limit is on only in live mode: when it is off there is no tick and no pill */
  const tgState = UI.chargeTarget(bat, charging, remaining, chargeTarget), tgMark = tgState && tgState.goal < 100 ? (() => { const a = Math.min(at(o0, o1, tgState.goal), o1 - 8.6) * Math.PI / 180, /* never behind the tile edge */ ln = (cls) => `<line class="${cls}" x1="${f1(50 + 41.0 * Math.cos(a))}" y1="${f1(50 + 41.0 * Math.sin(a))}" x2="${f1(50 + 47.0 * Math.cos(a))}" y2="${f1(50 + 47.0 * Math.sin(a))}"/>`; return ln(clOn ? "tg" : "tg off"); })() : ""; /* live limit: info colour; off or dry run: a muted tick, so the target still shows */ /* the limit tick is a plain white notch inside the battery band (ring r 44, stroke 8.5: band 39.75 to 48.25), from radius 41.0 to 47.0 so it keeps about 1.25 units of clearance on each edge; no halo or outline, and it never reaches the plan clock. A 100 % limit is the end of the ring itself (at the tile edge), so it gets no tick */
  const flow = charging && bat !== null && bat < 99.5 ? `<circle class="fg" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(o1 - oEnd)} 360" stroke-dashoffset="-${f1(oEnd)}"/><circle class="fp" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="25 360" style="--fs:-${f1(oEnd)};--fe:-${f1(Math.max(oEnd, o1 - 25))}"/>` : "";
  /* Liquid style (the third choice): the outer ring itself is the battery reservoir, filled from the bottom up both sides.
     Waves and bubbles move only while charging, the level moves smoothly between REPORTED readings only (nothing is
     interpolated beyond them), and the inner fuel ring of a plug-in hybrid never moves with the charge. "__lqid" becomes an id
     of this card's own in energyTilePaint. */
  const lqMarkup = (() => {
    if (energyUi !== "liquid") return "";
    const pct = bat === null ? null : cl(bat), y = energyLiquidY(pct), f2 = (x) => x.toFixed(2), ring = energyLiquidRing();
    const calm = Math.max(0, Math.min(1, Math.min(y - 1, 500 / 6 - y) / 4)); /* the waves flatten close to empty and full */
    const wave = (period, amp, id, base = "lq-w") => { let d = `M0 0q${period / 4} ${f2(-amp * calm)} ${period / 2} 0`; for (let i = 1; i < Math.ceil((100 + period) / (period / 2)); i++) d += `t${period / 2} 0`; return `<path class="${base} ${id}" d="${d}V300H0Z"/>`; };
    const on = charging && pct !== null && pct < 99.5;
    /* small bubbles rise just above each surface, along its side of the ring (radius 43), while there is room above it */
    const room = Math.min(11, y - 4), side = (s, h) => 50 + s * Math.sqrt(Math.max(0, 43 * 43 - (h - 50) * (h - 50))), from = y - 3;
    const bubbles = pct === null || pct <= 0 || room < 3 ? "" : [-1, 1].map((s) => [[-3, 1.8, 2.4, 0], [2.8, 1.3, 1.9, .8], [0, 1.5, 2.9, 1.9]].map(([off, r, d, l]) => `<circle class="lq-b" cx="${f2(side(s, from) + off)}" cy="${f2(from)}" r="${r}" style="--bd:${d}s;--bl:-${s < 0 ? l : f2(l + .5)}s;--lh:${f2(room)};--dx:${f2(side(s, from - room) - side(s, from))}"/>`).join("")).join("");
    /* charge limit: "ghost liquid", a faint layer behind the real one whose soft top edge is the limit, so what shows is the room
       still to fill (none at 100 %, once the level has reached it, or without a reading; grey while the limit is off). Like the
       other waves it drifts only while charging. */
    const ghost = pct !== null && tgState && tgState.goal < 100 && pct < tgState.goal ? `<g class="lq-lm" style="transform:translateY(${f2(energyLiquidY(tgState.goal))}px)"><g class="lq-wv">${wave(24, 2.4, clOn ? "" : "off", "lq-gh")}</g></g>` : "";
    const fuelRing = fu ? `<circle class="lq-fr" cx="50" cy="50" r="33.4"/>${cl(fuelPct) > 0 ? `<circle class="lq-fu" cx="50" cy="50" r="33.4" pathLength="100" stroke-dasharray="${f2(cl(fuelPct))} 100" transform="rotate(-90 50 50)"/>` : ""}` : "";
    return `<div class="lq" data-on="${on ? 1 : 0}" data-y="${f2(y)}" data-ev="${f2(pct === null ? 0 : pct)}" data-fu="${f2(fu && fuelPct !== null ? cl(fuelPct) : 0)}" aria-hidden="true"><svg viewBox="0 0 100 100">
          <defs><clipPath id="__lqid"><path clip-rule="evenodd" d="${ring}"/></clipPath><clipPath id="__lqidc"><circle cx="50" cy="50" r="${fu ? 31 : 36}"/></clipPath></defs>
          <path class="lq-tr" fill-rule="evenodd" d="${ring}"/>
          <g clip-path="url(#__lqid)">${ghost}<g class="lq-lv" style="transform:translateY(${f2(y)}px)"><g class="lq-wv">${wave(14, 2.6, "lq-w3")}${wave(18, 3.4, "lq-w2")}${wave(24, 4, "lq-w1")}</g></g>${bubbles}</g>
          <g clip-path="url(#__lqidc)"><g class="lq-mid" style="transform:translateY(${f2(y)}px)"><g class="lq-wv">${wave(24, 3.2, "lq-m1", "lq-m")}</g></g></g>
          <path class="lq-edge" d="${ring}"/>${fuelRing}</svg>
          <div class="c">${on ? `<span class="lc">${esc(T("Charging"))}</span>` : ""}<span>${bat === null ? "--" : Math.round(bat)}<small>%</small></span>${fu ? `<span class="gf"><i style="color:rgb(${fuRgb})">${ico("fuel")}</i>${fuelPct === null ? "--" : Math.round(cl(fuelPct))}<small>%</small></span>` : ""}</div></div>`;
  })();
  const gf = fu ? `<span class="gf"><i>${ico("fuel")}</i>${fuelPct === null ? "--" : Math.round(cl(fuelPct))}<small>%</small></span>` : "";
  const hgR = fu ? 88 : 82, hgD = (r) => `M${100 - r} 100A${r} ${r} 0 0 1 ${100 + r} 100`, hgEnd = cl(bat) * 3.6;
  /* an empty or unknown value draws no arc: a zero-long line with round ends would leave a coloured dot */
  const hgArc = (r, p, cls) => `<path class="tr" d="${hgD(r)}" pathLength="360"/>${cl(p) > 0 ? `<path class="${cls}" d="${hgD(r)}" pathLength="360" stroke-dasharray="${f1(cl(p) * 3.6)} 360"/>` : ""}`;
  const hgMark = tgState && tgState.goal < 100 ? (() => { const a = Math.PI * (1 - tgState.goal / 100), at = (r) => [f1(100 + r * Math.cos(a)), f1(100 - r * Math.sin(a))], [x1, y1] = at(hgR - 4), [x2, y2] = at(hgR + 4); return `<line class="${clOn ? "tg" : "tg off"}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; })() : ""; /* the charging target, as on the ring */
  const hgFlow = charging && bat !== null && bat < 99.5 ? `<path class="fg" d="${hgD(hgR)}" pathLength="360" stroke-dasharray="${f1(360 - hgEnd)} 360" stroke-dashoffset="-${f1(hgEnd)}"/><path class="fp" d="${hgD(hgR)}" pathLength="360" stroke-dasharray="25 360" style="--fs:-${f1(hgEnd)};--fe:-${f1(Math.max(hgEnd, 335))}"/>` : "";
  const halfGauge = energyUi === "gauge" ? `<div class="lg"><span style="color:rgb(${evRgb})">${ico("bolt")}<b>${num(range)}</b><small>${esc(m.rangeUnit || "km")}</small></span>${fu ? `<span style="color:rgb(${fuRgb})">${ico("fuel")}<b>${num(fuel)}</b><small>${esc(m.fuelUnit || "km")}</small></span>` : ""}</div><div class="hg"><svg viewBox="0 0 200 106" aria-hidden="true">${hgArc(hgR, bat === null ? 0 : bat, "ev")}${hgFlow}${hgMark}${fu ? hgArc(66, fuelPct === null ? 0 : fuelPct, "fu") : ""}</svg><div class="c"><span>${bat === null ? "--" : Math.round(bat)}<small>%</small></span>${gf}</div></div><div class="lg hv"><span style="color:rgb(${evRgb})">${ico("bolt")}<b>${num(range)}</b><small>${esc(m.rangeUnit || "km")}</small></span>${fu ? `<span style="color:rgb(${fuRgb})">${ico("fuel")}<b>${num(fuel)}</b><small>${esc(m.fuelUnit || "km")}</small></span>` : ""}</div>` : "";
  /* Two rings: a known value above zero lights at least one bar, and a running charge always has one bar on its way; nothing is drawn for 0 or unknown */
  const shown = (n) => (n === null ? "--" : haNumber(m.hass, Math.round(n)) || String(Math.round(n)));
  const erMarkup = (() => {
    if (energyUi !== "rings") return "";
    const N = 24, on = charging && bat !== null && bat < 99.5;
    const lit = cl(bat) > 0 ? Math.min(on ? N - 1 : N, Math.max(1, Math.round((cl(bat) / 100) * N))) : 0, upTo = tgState && !tgState.reached ? tgState.goal : 100;
    const bars = KIT.segments({ n: N, bar: [19.2, 26.4], to: lit / N, mark: tgState && tgState.goal < 100 ? tgState.goal / 100 : null, run: on ? { from: lit / N, to: Math.max(lit + 1, Math.round((upTo / 100) * N)) / N } : null });
    const line = `<circle class="er-t" cx="50" cy="50" r="44"/>${cl(fuelPct) > 0 ? `<circle class="er-v" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="${f1(Math.max(0.1, fuelPct >= 99.5 ? 100 : cl(fuelPct) - 2))} 100" transform="rotate(-86 50 50)"/>` : ""}`; /* the round ends add the 2 % */
    const ring = (box, art, pct, off) => `<div class="er-g"><svg${off ? ' class="off"' : ""} viewBox="${box}" aria-hidden="true">${art}</svg><b>${pct === null ? "--" : Math.round(cl(pct))}<small>%</small></b></div>`;
    const way = (icon, n, unit) => `<span class="er-n">${ico(icon)}<b>${shown(n)}</b><small>${esc(unit || "km")}</small></span>`;
    const ev = ring("0 0 240 240", bars, bat, !clOn), evWay = way("bolt", range, m.rangeUnit);
    return fu ? `<div class="er" data-low="${m.fuelLow ? 1 : 0}"><div class="er-c ev">${ev}${evWay}</div><div class="er-c fu">${ring("0 0 100 100", line, fuelPct)}${way("fuel", fuel, m.fuelUnit)}</div></div>` : `<div class="er one ev">${evWay}${ev}</div>`;
  })();
  /* the two numbers of each ring need their name when they are read aloud */
  const erLabel = energyUi !== "rings" ? "" : [charging ? T("Charging now") : "", `${T("Battery")} ${num(bat)}%, ${shown(range)} ${m.rangeUnit || "km"}`, fu ? `${T("Petrol")} ${num(fuelPct === null ? null : cl(fuelPct))}%, ${shown(fuel)} ${m.fuelUnit || "km"}` : ""].filter(Boolean).join(" · ");
  /* the Energy tile rolls through its lines while charging: Charging now · time left · charging target (when set) */
  const rollTarget = tgState ? (tgState.reached ? T("Target reached") : tgState.goal >= 100 ? (tgState.eta ? T("Full at {0}", UI.clock(tgState.eta, m.hass)) : T("Target") + " 100%") : (tgState.eta ? T("{0}% at ~{1}", tgState.goal, UI.clock(tgState.eta, m.hass)) : T("Target") + " " + tgState.goal + "%")) : null;
  const rollLines = [T("Charging now")].concat(rollOn !== false && leftTxt ? [T("{0} left", leftTxt)] : [], rollOn !== false && rollTarget ? [rollTarget] : []);
  const rollMarkup = (lines) => lines.length < 2 ? `<b>${esc(lines[0])}</b>` : lines.length === 2 ? `<span class="cw" style="--d:0s"><b class="cf cf1">${esc(lines[0])}</b><b class="cf cf2">${esc(lines[1])}</b></span>` : `<span class="cw3"><span class="rl3">${[...lines, lines[0]].map((x) => `<b>${esc(x)}</b>`).join("")}</span></span>`;
  const chgRoll = charging ? rollMarkup(rollLines) : "";
  return `<div class="t2w"><div class="t2 batt"${["gauge", "liquid", "rings"].includes(energyUi) ? ` data-eui="${energyUi}"` : ""}${erLabel ? ` aria-label="${esc(erLabel)}"` : ""} data-ent="${esc(batteryId)}"${energySheet !== false ? ` data-energy="1" data-hold="${esc(JSON.stringify({ action: "more-info", entity: batteryId }))}"` : ""} role="button" tabindex="0">
        <div class="tt">${esc(fu ? T("Energy") : T("Battery"))}</div>
        ${charging ? `<div class="ts chg">${chgRoll}${chgSub ? `<br><span class="sub">${chgSub}</span>` : ""}</div>` : ""}
        ${energyUi === "rings" ? erMarkup : energyUi === "gauge" ? halfGauge : `<div class="lg"><span style="color:rgb(${evRgb})">${ico("bolt")}<b>${num(range)}</b><small>${esc(m.rangeUnit || "km")}</small></span>${fu ? `<span style="color:rgb(${fuRgb})">${ico("fuel")}<b>${num(fuel)}</b><small>${esc(m.fuelUnit || "km")}</small></span>` : ""}</div>
        ${energyUi === "liquid" ? lqMarkup : `<div class="gauge"><svg viewBox="0 0 100 100" aria-hidden="true">
          <circle class="tr" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(o1 - o0)} 360" stroke-dashoffset="-${f1(o0)}"/>${cl(bat) > 0 ? `<circle class="ev" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(oEnd - o0)} 360" stroke-dashoffset="-${f1(o0)}"/>` : ""}${flow}${tgMark}
          ${fu ? `<circle class="tr" cx="50" cy="50" r="33" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(i1 - i0)} 360" stroke-dashoffset="-${f1(i0)}"/>${cl(fuelPct) > 0 ? `<circle class="fu" cx="50" cy="50" r="33" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(at(i0, i1, fuelPct) - i0)} 360" stroke-dashoffset="-${f1(i0)}"/>` : ""}` : ""}</svg>
          <div class="c"><span>${bat === null ? "--" : Math.round(bat)}<small>%</small></span>${gf}</div></div>`}`}</div>${planButton}${limitButton || ""}</div>`;
}
/* Liquid style: the level and the fuel ring glide from the previous REPORTED reading to the new one (Web Animations on the
   fresh nodes). A rewrite of the row for another reason continues a running glide at its point. Nothing is ever animated past
   a reading, and nothing moves under reduced motion. The fuel ring is animated only when its own value changed. */
function energyLiquidMove(host) {
  const lq = host.querySelector(".lq"), prev = host._lq;
  if (!lq) { host._lq = null; host._lqGlide = null; return; }
  const now = { y: Number(lq.dataset.y), mid: Number(lq.dataset.y), fu: Number(lq.dataset.fu) };
  host._lq = now;
  const glides = host._lqGlide || (host._lqGlide = {});
  if (!prev || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
  const glide = (key, selector, frame) => {
    const node = lq.querySelector(selector), old = glides[key], same = prev[key] === now[key];
    if (!node || (same && old?.run.playState !== "running")) return;
    const from = same ? old.from : prev[key], run = node.animate([frame(from), frame(now[key])], { duration: 1800, easing: "cubic-bezier(.4,0,.2,1)" });
    if (same) run.currentTime = old.run.currentTime;
    glides[key] = { run, from };
  };
  glide("y", ".lq-lv", (v) => ({ transform: `translateY(${v}px)` }));
  glide("mid", ".lq-mid", (v) => ({ transform: `translateY(${v}px)` }));
  glide("fu", ".lq-fu", (v) => ({ strokeDasharray: `${v} 100` }));
}
/* Writes the stats row only when its markup changed, keeping a running charging effect at its current point (the climate tile shares the row). */
function energyTilePaint(host, markup, charging) {
  if(host._markup !== markup){
    // Keep a running charging effect when text or percentages change.
    /* Reading animations makes the browser recalculate every style, so it only happens while an effect is running (charging). */
    const phases=new Map(),running=charging||host._fx;
    if(running)for(const animation of host.getAnimations({subtree:true})){
      if(animation.animationName&&animation.animationName!=="ds-dash"){const times=phases.get(animation.animationName)||[];times.push(animation.currentTime);phases.set(animation.animationName,times);}
    }
    host._lqid||(host._lqid="lqc"+(energyTilePaint.ids=(energyTilePaint.ids||0)+1));
    host.innerHTML=markup.replaceAll("__lqid",host._lqid);host._markup=markup;host._fx=!!charging;
    energyLiquidMove(host);
    /* A part that is new (one more bar on its way) joins the wave at the last known point of its effect. "ds-dash", the waiting arc, starts from the clock by itself. */
    if(running)for(const animation of host.getAnimations({subtree:true})){
      const times=phases.get(animation.animationName);if(times?.length){const time=times.length>1?times.shift():times[0];if(time!==null)animation.currentTime=time;}
    }
  }
}
