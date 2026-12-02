/* Energy tile for one card: the battery/fuel tile in the stats row (ring or half gauge, ranges, SOC and fuel %, charge-limit tick and
   Limit pill, charging roll), its exclusive styles and the animation-keeping write of the stats row. Pure functions: the card passes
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
.gauge .c .gf { display:inline-flex; align-items:center; gap:2px; font-size:15px; font-weight:700; letter-spacing:-.02em; margin-top:2px; } .gauge .c .gf svg.i { width:14px; height:14px; transform:none; overflow:visible; }
.gauge .c small { font-size:12px; font-weight:500; color: var(--ds-fg2); }
.gauge .c .lim { margin-top:2px; font-size:10.5px; font-weight:500; letter-spacing:0; line-height:1.2; color: var(--ds-fg2); white-space:nowrap; } .gauge .c .lim b { font-weight:700; color: var(--ds-fg); opacity:.85; } /* charge limit under the fuel percentage: quiet text, the value a little stronger */
.gauge .c.hl { padding-bottom:16px; box-sizing:border-box; } .t2.batt { position:relative; } .t2.batt .lim-pill { position:absolute; left:12px; bottom:10px; padding:2px 8px; border-radius:999px; background:rgba(var(--ds-ac),.16); color:var(--ds-fg); font-size:11px; font-weight:500; line-height:1.3; white-space:nowrap; pointer-events:none; z-index:2; } /* with the limit line the stack sits higher, so the last line stays inside the tile */
.t2.batt[data-eui=gauge] { container-type:inline-size; } .t2.batt[data-eui=gauge] > .lg:not(.hv) { display:none; }
.hg { position:relative; width:100%; margin-top:6px; pointer-events:none; }
.t2 .lg.hv { flex-direction:row; justify-content:space-between; gap:6px; margin-top:6px; }
@container (min-width: 250px) { .t2.batt[data-eui=gauge] > .lg:not(.hv) { display:flex; } .t2 .lg.hv { display:none; } .hg { position:absolute; right:-4px; bottom:6px; width:68%; margin:0; } }
.hg svg { display:block; width:100%; overflow:visible; }
.hg > svg path { fill:none; stroke-width:12; stroke-linecap:round; } .hg .tr { stroke: var(--ds-line); } .hg .ev { stroke: rgb(var(--ds-ev)); filter: drop-shadow(0 0 4px rgba(var(--ds-ev), .5)); transition: stroke-dasharray .8s ease; } .hg .fu { stroke: rgb(var(--ds-fu)); transition: stroke-dasharray .8s ease; }
.hg .fg { stroke: rgb(var(--ds-ev)); opacity:.28; } .hg .fp { stroke: rgb(var(--ds-ev)); filter: drop-shadow(0 0 3px rgba(var(--ds-ev), .9)); animation: ds-chgflow 2.4s cubic-bezier(.45,.05,.55,.95) infinite, ds-chgfade 2.4s linear infinite; }
.hg .c { position:absolute; left:0; right:0; bottom:0; display:flex; flex-direction:column; align-items:center; line-height:1.05; font-size:clamp(19px, 12.5cqw, 28px); font-weight:700; letter-spacing:-.03em; color: var(--ds-fg); }
.hg .c small { font-size:12px; font-weight:500; color: var(--ds-fg2); }
.hg .c .gf { display:inline-flex; align-items:center; gap:2px; font-size:clamp(12px, 7cqw, 15px); font-weight:700; letter-spacing:-.02em; margin-top:2px; } .hg .c .gf svg.i { width:14px; height:14px; transform:none; overflow:visible; }
@media (prefers-reduced-motion: reduce) { .hg .fp { animation:none; opacity:0; } }
`;
}
/* The tile markup. m: bat, range, fuel, fuelPct, fu, evRgb, fuRgb, charging, leftTxt, remaining (charge time left), chargeTarget,
   limitOn, energyUi, energySheet, chgRoll, batteryId, planButton. */
function energyTileMarkup(m) {
  const { bat, range, fuel, fuelPct, fu, evRgb, fuRgb, charging, leftTxt, remaining, chargeTarget, limitOn, energyUi, energySheet, chgRoll: rollOn, batteryId, planButton } = m;
  const num = (n) => (n === null ? "--" : Math.round(n)), cl = (x) => (x === null ? 0 : Math.min(100, Math.max(0, x)));
  const chgSub = "";
  /* Circle: the percentage corresponds to the VISIBLE arc (from the bottom edge of the tile to the right edge), not the whole circle */
  const GD = 40, GS = 1.5, arc = (r) => { const rp = r * GS, a = (x) => (x * 180) / Math.PI; return [180 - a(Math.asin(Math.min(1, GD / rp))) - 4, 360 - a(Math.acos(Math.min(1, GD / rp))) + 4]; };
  const [o0, o1] = arc(44), [i0, i1] = arc(33), at = (a0, a1, p) => a0 + ((a1 - a0) * cl(p)) / 100, f1 = (x) => x.toFixed(1);
  const oEnd = at(o0, o1, bat);
  const clOn = limitOn; /* the limit is on only in live mode: when it is off there is no tick and no pill */
  const tgState = UI.chargeTarget(bat, charging, remaining, chargeTarget), tgMark = tgState && tgState.goal < 100 ? (() => { const a = at(o0, o1, tgState.goal) * Math.PI / 180, ln = (cls) => `<line class="${cls}" x1="${f1(50 + 41.0 * Math.cos(a))}" y1="${f1(50 + 41.0 * Math.sin(a))}" x2="${f1(50 + 47.0 * Math.cos(a))}" y2="${f1(50 + 47.0 * Math.sin(a))}"/>`; return ln(clOn ? "tg" : "tg off"); })() : ""; /* live limit: info colour; off or dry run: a muted tick, so the target still shows */ /* the limit tick is a plain white notch inside the battery band (ring r 44, stroke 8.5: band 39.75 to 48.25), from radius 41.0 to 47.0 so it keeps about 1.25 units of clearance on each edge; no halo or outline, and it never reaches the plan clock. A 100 % limit is the end of the ring itself (at the tile edge), so it gets no tick */
  const limPill = tgState && clOn && tgState.goal < 100 ? `<span class="lim-pill">${esc(T("Limit {0}%", tgState.goal))}</span>` : ""; /* shown only while the limit is on; bottom-left of the tile */
  const flow = charging && bat !== null && bat < 99.5 ? `<circle class="fg" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(o1 - oEnd)} 360" stroke-dashoffset="-${f1(oEnd)}"/><circle class="fp" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="25 360" style="--fs:-${f1(oEnd)};--fe:-${f1(Math.max(oEnd, o1 - 25))}"/>` : "";
  const hgR = fu ? 88 : 82, hgD = (r) => `M${100 - r} 100A${r} ${r} 0 0 1 ${100 + r} 100`, hgEnd = cl(bat) * 3.6;
  const hgArc = (r, p, cls) => `<path class="tr" d="${hgD(r)}" pathLength="360"/><path class="${cls}" d="${hgD(r)}" pathLength="360" stroke-dasharray="${f1(cl(p) * 3.6)} 360"/>`;
  const hgFlow = charging && bat !== null && bat < 99.5 ? `<path class="fg" d="${hgD(hgR)}" pathLength="360" stroke-dasharray="${f1(360 - hgEnd)} 360" stroke-dashoffset="-${f1(hgEnd)}"/><path class="fp" d="${hgD(hgR)}" pathLength="360" stroke-dasharray="25 360" style="--fs:-${f1(hgEnd)};--fe:-${f1(Math.max(hgEnd, 335))}"/>` : "";
  const halfGauge = energyUi === "gauge" ? `<div class="lg"><span style="color:rgb(${evRgb})">${ico("bolt")}<b>${num(range)}</b><small>km</small></span>${fu ? `<span style="color:rgb(${fuRgb})">${ico("fuel")}<b>${num(fuel)}</b><small>km</small></span>` : ""}</div><div class="hg"><svg viewBox="0 0 200 106" aria-hidden="true">${hgArc(hgR, bat === null ? 0 : bat, "ev")}${hgFlow}${fu ? hgArc(66, fuelPct === null ? 0 : fuelPct, "fu") : ""}</svg><div class="c"><span>${bat === null ? "--" : Math.round(bat)}<small>%</small></span>${fu ? `<span class="gf" style="color:rgb(${fuRgb})">${ico("fuel")}${fuelPct === null ? "--" : Math.round(cl(fuelPct))}<small>%</small></span>` : ""}</div></div><div class="lg hv"><span style="color:rgb(${evRgb})">${ico("bolt")}<b>${num(range)}</b><small>km</small></span>${fu ? `<span style="color:rgb(${fuRgb})">${ico("fuel")}<b>${num(fuel)}</b><small>km</small></span>` : ""}</div>` : "";
  /* the Energy tile rolls through its lines while charging: Charging now · time left · charging target (when set) */
  const rollTarget = tgState ? (tgState.reached ? T("Target reached") : tgState.goal >= 100 ? (tgState.eta ? T("Full at {0}", UI.clock(tgState.eta)) : T("Target") + " 100%") : (tgState.eta ? T("{0}% at ~{1}", tgState.goal, UI.clock(tgState.eta)) : T("Target") + " " + tgState.goal + "%")) : null;
  const rollLines = [T("Charging now")].concat(rollOn !== false && leftTxt ? [T("{0} left", leftTxt)] : [], rollOn !== false && rollTarget ? [rollTarget] : []);
  const rollMarkup = (lines) => lines.length < 2 ? `<b>${esc(lines[0])}</b>` : lines.length === 2 ? `<span class="cw" style="--d:0s"><b class="cf cf1">${esc(lines[0])}</b><b class="cf cf2">${esc(lines[1])}</b></span>` : `<span class="cw3"><span class="rl3">${[...lines, lines[0]].map((x) => `<b>${esc(x)}</b>`).join("")}</span></span>`;
  const chgRoll = charging ? rollMarkup(rollLines) : "";
  return `<div class="t2w"><div class="t2 batt"${energyUi === "gauge" ? " data-eui=\"gauge\"" : ""} data-ent="${esc(batteryId)}"${energySheet !== false ? ` data-energy="1" data-hold="${esc(JSON.stringify({ action: "more-info", entity: batteryId }))}"` : ""} role="button" tabindex="0">
        <div class="tt">${esc(fu ? T("Energy") : T("Battery"))}</div>
        ${charging ? `<div class="ts chg">${chgRoll}${chgSub ? `<br><span class="sub">${chgSub}</span>` : ""}</div>` : ""}
        ${energyUi === "gauge" ? halfGauge : `<div class="lg"><span style="color:rgb(${evRgb})">${ico("bolt")}<b>${num(range)}</b><small>km</small></span>${fu ? `<span style="color:rgb(${fuRgb})">${ico("fuel")}<b>${num(fuel)}</b><small>km</small></span>` : ""}</div>
        <div class="gauge"><svg viewBox="0 0 100 100" aria-hidden="true">
          <circle class="tr" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(o1 - o0)} 360" stroke-dashoffset="-${f1(o0)}"/><circle class="ev" cx="50" cy="50" r="44" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(oEnd - o0)} 360" stroke-dashoffset="-${f1(o0)}"/>${flow}${tgMark}
          ${fu ? `<circle class="tr" cx="50" cy="50" r="33" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(i1 - i0)} 360" stroke-dashoffset="-${f1(i0)}"/><circle class="fu" cx="50" cy="50" r="33" stroke-width="8.5" pathLength="360" stroke-dasharray="${f1(at(i0, i1, fuelPct) - i0)} 360" stroke-dashoffset="-${f1(i0)}"/>` : ""}</svg>
          <div class="c"><span>${bat === null ? "--" : Math.round(bat)}<small>%</small></span>${fu ? `<span class="gf" style="color:rgb(${fuRgb})">${fuelPct === null ? "--" : Math.round(cl(fuelPct))}<small>%</small></span>` : ""}</div></div>${limPill}`}</div>${planButton}</div>`;
}
/* Writes the stats row only when its markup changed, keeping a running charging effect at its current point (the climate tile shares the row). */
function energyTilePaint(host, markup, charging) {
  if(host._markup !== markup){
    // Keep a running charging effect when text or percentages change.
    /* Reading animations makes the browser recalculate every style, so it only happens while an effect is running (charging). */
    const phases=new Map(),running=charging||host._fx;
    if(running)for(const animation of host.getAnimations({subtree:true})){
      if(animation.animationName){const times=phases.get(animation.animationName)||[];times.push(animation.currentTime);phases.set(animation.animationName,times);}
    }
    host.innerHTML=markup;host._markup=markup;host._fx=!!charging;
    if(running)for(const animation of host.getAnimations({subtree:true})){
      const times=phases.get(animation.animationName);if(times?.length){const time=times.shift();if(time!==null)animation.currentTime=time;}
    }
  }
}
