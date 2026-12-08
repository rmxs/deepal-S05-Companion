/* ───────────────────────── "Energy" sheet (lazy module) ─────────────────────────
 * Loaded ONLY when the user taps the battery tile (dist/energy/energy.js); the card's main file does not contain it.
 * It reads the HA history (history/history_during_period) for battery, AC/DC charging current, odometer and power_status.
 * It writes nothing and sends no commands to the vehicle. Sources: src/energy/*.js — build: scripts/build.sh */
(function () {
"use strict";
const EN = (window.__DEEPAL_COMPANION_ENERGY = window.__DEEPAL_COMPANION_ENERGY || {});
let batteryPer100 = true; /* the per-day consumption column shows kWh/100 km (default) or kWh; the unit button under the table switches it */
let daySort = { k: "day", dir: -1 }; /* Per day order: a column header sorts by it (largest first, again: smallest first); Day switches newest/oldest */
let infoOpen = false; /* the calculation notes at the bottom of the Energy window are folded until the user asks */
let K = null; /* shared card tools: { esc, T, ico, I18N, resolveId } — given by the card in init() */
const fill = (s, a) => String(s).replace(/\{(\d+)\}/g, (m, i) => (a[i] ?? ""));
const T = (s, ...a) => (K ? K.T(s, ...a) : fill(s, a));
const ico = (n, c) => (K ? K.ico(n, c) : "");
const tError = (m) => (K && K.tError ? K.tError(m) : m);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* ───── Data: history → series → charges, drives, daily figures ───── */
const DAYS_BACK = 5, CHG_A = 0.5, GAP = 15 * 60e3, MIN_CHG = 8 * 60e3, DRV_GAP = 12 * 60e3, DEF_KWH = 18.4;
const ts = (v) => { if (typeof v === "number") return v > 1e11 ? v : v * 1000; const n = Date.parse(v); return Number.isFinite(n) ? n : NaN; };
const num = (s) => { if (s === null || s === undefined || s === "" || s === "unknown" || s === "unavailable") return NaN; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
/* HA history (minimal_response) → [[t, state]] sorted */
function rowsOf(list) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r) continue;
    const t = ts(r.lu ?? r.lc ?? r.last_updated ?? r.last_changed), s = r.s !== undefined ? r.s : r.state;
    if (Number.isFinite(t)) out.push([t, s]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}
const numSeries = (rows) => rows.map(([t, s]) => [t, num(s)]).filter((p) => Number.isFinite(p[1]));
/* last known value at time t (before the first reading: the first one) */
function at(ser, t) {
  if(!ser.length)return NaN;
  let lo=0,hi=ser.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(ser[mid][0]<=t)lo=mid+1;else hi=mid;}
  const value=lo?ser[lo-1][1]:NaN;
  return Number.isFinite(value)?value:ser[0][1];
}
const dayKey = (t,timezone) => energyDayStart(0,timezone,t);

/* Charges from the AC/DC currents. The "charging" binary_sensor is not reliable on this vehicle, while the current is.
   unavailable/unknown values do NOT count as 0: we keep the previous state up to GAP. Gaps ≤ GAP are joined. */
function chargeSegments(acRows, dcRows, now, liveOk = true) {
  const A = acRows.map(([t, s]) => [t, num(s)]), D = dcRows.map(([t, s]) => [t, num(s)]);
  const times = [...new Set([...A, ...D].map((p) => p[0]))].sort((a, b) => a - b);
  if (!times.length) return [];
  const states=new Map();let ai=0,di=0,a=NaN,d=NaN;
  for(const t of times){
    while(ai<A.length&&A[ai][0]<=t)a=A[ai++][1];
    while(di<D.length&&D[di][0]<=t)d=D[di++][1];
    const validA=Number.isFinite(a),validD=Number.isFinite(d);
    states.set(t,validA||validD?(validA&&a>CHG_A)||(validD&&d>CHG_A):null);
  }
  const state=t=>states.get(t);
  const iv = []; let prev = false;
  times.forEach((t, i) => {
    const e = i + 1 < times.length ? times[i + 1] : now, st = state(t);
    if (st === null) {
      const keep = Math.min(e - t, GAP);
      if (prev && keep > 0) iv.push([t, t + keep, true]);
      if (e - t > keep) iv.push([t + keep, e, false]);
      if (e - t > GAP) prev = false;
    } else { iv.push([t, e, st]); prev = st; }
  });
  const segs = [];
  for (const [s, e, on] of iv) {
    if (!on || e <= s) continue;
    const last = segs[segs.length - 1];
    if (last && s - last.e <= GAP) last.e = Math.max(last.e, e); else segs.push({ s, e });
  }
  /* DC only if the DC current is active for at least half of the charge; a momentary sensor spike does not make it DC */
  const prefix=[0];
  for(let i=0;i<D.length;i++)prefix.push(prefix[i]+(D[i][1]>CHG_A?Math.max(0,(i+1<D.length?D[i+1][0]:now)-D[i][0]):0));
  const dcArea=t=>{
    let lo=0,hi=D.length;while(lo<hi){const mid=(lo+hi)>>>1;if(D[mid][0]<=t)lo=mid+1;else hi=mid;}
    if(!lo)return 0;const i=lo-1;
    return prefix[i]+(D[i][1]>CHG_A?Math.max(0,Math.min(t,now)-D[i][0]):0);
  };
  const dcTime=(s,e)=>dcArea(e)-dcArea(s);
  return segs.filter((g) => g.e - g.s >= MIN_CHG).map((g) => ({ s: g.s, e: g.e, dc: dcTime(g.s, g.e) >= (g.e - g.s) / 2, live: liveOk && g.e >= now - 3 * 60e3 && state(times[times.length - 1]) !== false }));
}
/* Drives: periods when the car is on (power_status = on) and the odometer increases; without power_status: from odometer increases */
function driveSegments(powRows, odo, now) {
  const km = (s, e) => Math.max(0, at(odo, e) - at(odo, s));
  let out = [];
  if (powRows.length) {
    let st = null;
    for (let i = 0; i < powRows.length; i++) {
      const on = powRows[i][1] === "on";
      if (on && st === null) st = powRows[i][0];
      if (!on && st !== null && powRows[i][1] !== "unavailable" && powRows[i][1] !== "unknown") { out.push({ s: st, e: powRows[i][0] }); st = null; }
    }
    if (st !== null) out.push({ s: st, e: now });
  } else {
    for (let i = 1; i < odo.length; i++) if (odo[i][1] > odo[i - 1][1]) {
      const l = out[out.length - 1], s = Math.max(odo[i - 1][0], odo[i][0] - DRV_GAP);
      if (l && s - l.e <= DRV_GAP) l.e = odo[i][0]; else out.push({ s, e: odo[i][0] });
    }
  }
  return out.map((d) => ({ s: d.s, e: d.e, km: km(d.s, d.e) })).filter((d) => d.km >= 0.2 && d.km < 800);
}
/* Petrol sensor: we ignore momentary "holes" (e.g. 68 → 0 → 68 within a few minutes) that would otherwise count as huge consumption */
function despike(ser) {
  return ser.filter((p, i) => {
    const a = ser[i - 1], n = ser[i + 1]; if (!a || !n) return true;
    return !(p[1] < a[1] - 8 && n[0] - p[0] <= 15 * 60e3 && Math.abs(n[1] - a[1]) <= 2);
  });
}
/* A 0 reading (or a run of them) between two real readings is a sensor glitch however long it lasts, never an empty
   tank: it is dropped, so it never becomes consumption. The step from the reading before to the one after stays, so a
   real refuel right after the glitch (a jump up) is still seen, and a real drop is still counted. */
function dropZeroGlitch(ser) {
  const keep = [];
  for (let i = 0; i < ser.length; i++) {
    if (ser[i][1] === 0) {
      let j = i; while (j < ser.length && ser[j][1] === 0) j++;
      const before = keep[keep.length - 1];
      if (before && before[1] > 2 && j < ser.length && ser[j][1] > 2) { i = j - 1; continue; }
    }
    keep.push(ser[i]);
  }
  return keep;
}
/* The chart's percentage series (battery and petrol level): only 0-100 counts. A 0 % reading is real unless the data proves
   it impossible, so a run of zeros is dropped only when ALL hold: there is a reading before and one after it, both above
   10 %; the one after arrives within 15 minutes of the first zero; and it is within 10 points of the one before (the
   level simply came back). A long, gradual, leading, trailing or refuelled/recharged zero stays. */
function chartSeries(ser) {
  const valid = ser.filter((p) => Number.isFinite(p[1]) && p[1] >= 0 && p[1] <= 100), keep = [];
  for (let i = 0; i < valid.length; i++) {
    if (valid[i][1] !== 0) { keep.push(valid[i]); continue; }
    let j = i; while (j < valid.length && valid[j][1] === 0) j++;
    const a = valid[i - 1], b = valid[j];
    const glitch = a && b && a[1] > 10 && b[1] > 10 && b[0] - valid[i][0] <= GAP && Math.abs(b[1] - a[1]) <= 10;
    if (!glitch) for (let k = i; k < j; k++) keep.push(valid[k]);
    i = j - 1;
  }
  return keep;
}
/* Litre spellings the backend accepts for the fuel volume sensor (refuel.py LITRE_UNITS; keep both lists the same).
   An empty unit counts as litres there too: the Deepal fuel volume sensor reports litres. */
const LITRE_UNITS = ["", "l", "litre", "litres", "liter", "liters", "lt", "ltr"];
const litreUnit = (unit) => LITRE_UNITS.includes(String(unit ?? "").trim().toLowerCase());
/* Litres for Per day and refuelling: the fuel level (%) x tank (the same tank rule as refuel.py tank_litres: the setting, or 51 L when missing or outside 20-120 L) stands in before the first real litre reading, and from that reading on only the real litres are used. With refuel_source "level" everything is derived. volumeJoin marks the first real reading so the model never turns the join into a drop or a refill. */
function fuelLitres(raw, cfg) {
  const set = num(cfg.fuel_tank_l), tank = set >= 20 && set <= 120 ? set : 51;
  const derived = (raw.fuel || []).map(([t, v]) => [t, num(v)]).filter(([, n]) => Number.isFinite(n) && n >= 0 && n <= 100).map(([t, n]) => [t, n * tank / 100]);
  delete raw.volumeJoin;
  /* only real litre readings count as the litre sensor: the history of a week before its first reading holds one "unknown" row */
  raw.volume = (raw.volume || []).filter(([, v]) => Number.isFinite(num(v)));
  if (cfg.refuel_source === "level" || !raw.volume.length) raw.volume = derived;
  else { const first = raw.volume[0][0]; raw.volume = derived.filter(([t]) => t < first).concat(raw.volume); raw.volumeJoin = first; }
  return raw;
}
/* All together for the sheet. cap = battery capacity in kWh (setting) */
function model(raw, now, cap, t0in, nDays = DAYS_BACK, liveOk = true, timezone) {
  const batt = despike(numSeries(raw.batt)), odo = numSeries(raw.odo);
  const chg = chargeSegments(raw.ac, raw.dc, now, liveOk);
  chg.forEach((g) => {
    g.from = at(batt, g.s);
    const endT = g.live ? now : Math.min(now, g.e + 10 * 60e3); g.to = at(batt, endT);
    g.kwh = cap > 0 && Number.isFinite(g.from) && Number.isFinite(g.to) && g.to > g.from ? (g.to - g.from) / 100 * cap : null;
  });
  const drv = driveSegments(raw.pow, odo, now);
  const days = [], t0 = t0in !== undefined ? t0in : energyDayStart(-(nDays-1),timezone,now);
  for (let i = 0; i < nDays; i++) { const s = energyDayStart(i,timezone,t0); days.push({ t: s, key: dayKey(s,timezone), km: 0, kwh: 0, n: 0 }); }
  /* A drive that crosses local midnight (HA time zone, DST-safe through energyDayStart) is split at every day boundary by
     the timestamped odometer samples: each day gets at(odo, end of part) - at(odo, start of part), so the parts add up to
     the drive's distance. A drive without any odometer sample strictly inside it is shared by elapsed time instead
     (distance conserved) and the days it touches are marked kmEstimated; an invalid or reversed time range stays whole on
     its start day. */
  drv.forEach((d) => {
    const first = days.find((y) => y.key === dayKey(d.s,timezone));
    const valid = Number.isFinite(d.s) && Number.isFinite(d.e) && d.e > d.s && Number.isFinite(d.km);
    if (!valid || dayKey(d.s,timezone) === dayKey(d.e,timezone)) { if (first) first.km += d.km; return; }
    const measured = odo.some((p) => p[0] > d.s && p[0] < d.e);
    for (const x of days) {
      const from = Math.max(d.s, x.t), to = Math.min(d.e, energyDayStart(1,timezone,x.t));
      if (to <= from) continue;
      if (measured) x.km += Math.max(0, at(odo, to) - at(odo, from));
      else { x.km += d.km * (to - from) / (d.e - d.s); x.kmEstimated = true; }
    }
  });
  chg.forEach((g) => { const x = days.find((y) => y.key === dayKey(g.s,timezone)); if (x) { x.n++; if (g.kwh) x.kwh += g.kwh; } });
  // Keep a low-water baseline across drives: small rebounds must not be consumed twice.
  // Estimated battery energy discharged during drives; charging starts a new baseline.
  let batteryBase = NaN;
  for (let i = 0; i < batt.length; i++) {
    const [t, value] = batt[i];
    if (value < 0 || value > 100) continue;
    const charging = chg.some((g) => t >= g.s && t <= g.e);
    if (!Number.isFinite(batteryBase) || charging || value >= batteryBase + 2) { batteryBase = value; continue; }
    if (value >= batteryBase) continue;
    const next = batt[i + 1];
    if (batteryBase - value > 8 && (!next || next[1] > value + 2)) continue;
    const drop = batteryBase - value; batteryBase = value;
    const drive = drv.find((d, j) => t > d.s && t <= Math.min(d.e + 10 * 60e3, j + 1 < drv.length ? drv[j + 1].s : Infinity));
    if (!drive || !(cap > 0)) continue;
    const day = days.find((d) => d.key === dayKey(t,timezone));
    if (day) day.batteryUsed = (day.batteryUsed || 0) + drop * cap / 100;
  }
  const fuel = despike(numSeries(raw.fuel).filter((p) => p[1] >= 0 && p[1] <= 100));
  const volume=despike(dropZeroGlitch(numSeries(raw.volume||[]).filter(p=>p[1]>=0)));
  let fuelUsed = false, base = volume.length ? volume[0][1] : NaN;
  drv.forEach((d) => { d.fuel = 0; });
  for (let i = 1; i < volume.length; i++) {
    const [t, value] = volume[i], next = volume[i + 1];
    /* first real litre reading after a stretch derived from the fuel level: start again from it, so the join is never a drop or a refill */
    if (Number.isFinite(raw.volumeJoin) && t >= raw.volumeJoin && volume[i - 1][0] < raw.volumeJoin) { base = value; continue; }
    // A rise of at least 5 litres is a refill only when another reading supports it.
    if (value >= base + 5) {
      if (next && next[1] >= value - 2) base = value;
      continue;
    }
    if (value >= base) continue;
    // Large drops remain provisional until a second low reading confirms them.
    if (base - value > 8 && (!next || next[1] > value + 2)) continue;
    const drop = base - value; base = value;
    const d = drv.find((d, j) => t > d.s && t <= Math.min(d.e + 10 * 60e3, j + 1 < drv.length ? drv[j + 1].s : Infinity));
    if (!d) continue;
    d.fuel += drop; fuelUsed = true;
    const day = days.find((x) => x.key === dayKey(t,timezone));
    if (day) day.fuel = (day.fuel || 0) + drop;
  }
  return { batt, chg, drv, days, t0, now, nDays, timezone, fuel, fuelUsed, hasData: batt.length > 0 };
}
/* ───── The sheet: current state, 5-day battery curve, per day, list of charges ───── */
const PCSS = `
.enpanel .cc-location-details{transition:transform .18s cubic-bezier(.2,.8,.2,1),box-shadow .18s}.enpanel .cc-location-details.drag{transition:none;z-index:5;position:relative;cursor:grabbing;box-shadow:0 10px 26px #0007;background:var(--ds-card,var(--card-background-color))}.enpanel .cc-profiles.dragging{user-select:none;-webkit-user-select:none}.enpanel .cc-profiles.dragging .cc-grip{cursor:grabbing!important}
.enpanel{--energy-line:rgb(var(--pc-charge,45,212,170));--energy-charge:rgb(var(--ds-ac,var(--ds-ok,52,211,153)));--energy-drive:light-dark(#2457c5,#82acff);--energy-parked:light-dark(#8793a1,#8693a5);--energy-fuel:light-dark(#6d3fd1,#b79cff);--energy-battery:rgb(var(--ds-info))} /* the Energy colours: defined here once (charge = theme accent, battery = info token); charts, costs tab and Per day use only these */
.enpanel .cct{--cct-el:var(--energy-charge);--cct-fu:var(--energy-fuel);display:flex;flex-direction:column;gap:12px}.enpanel .cct-nav{display:flex;align-items:center;justify-content:space-between;gap:8px}.enpanel .cct-nav b{font-size:15px;font-weight:700;text-align:center}.enpanel .cct-nav .btn{width:44px;height:var(--cp-ctl-h,44px);min-height:44px;padding:0;display:grid;place-items:center}.enpanel .cct-nav .btn[disabled]{opacity:.35;cursor:default;pointer-events:none}
.enpanel .cct-top{display:flex;flex-direction:column;gap:10px}.enpanel .cct-sum{display:flex;align-items:flex-end;justify-content:space-between;gap:10px}.enpanel .cct-sum small{display:block;font-size:12px;color:var(--ds-fg2)}.enpanel .cct-sum b{display:block;font-size:28px;font-weight:700;font-variant-numeric:tabular-nums}.enpanel .cct-sum .cct-km{margin-top:2px;font-variant-numeric:tabular-nums}.enpanel .cct-pend{font-size:12px;font-weight:600;color:rgb(var(--ds-warn))}
.enpanel .cct-split{display:flex;height:6px;border-radius:3px;overflow:hidden;background:var(--cp-off-bg)}.enpanel .cct-split i{display:block}.enpanel .cct-split .e{background:var(--cct-el)}.enpanel .cct-split .f{background:var(--cct-fu)}
.enpanel .cct-lg{display:flex;flex-wrap:wrap;gap:14px;font-size:12px}.enpanel .cct-lg span{display:inline-flex;align-items:center;gap:5px}.enpanel .cct-lg span:before{content:"";width:8px;height:8px;border-radius:2px;background:currentColor}.enpanel .cct-lg .e{color:var(--cct-el)}.enpanel .cct-lg .f{color:var(--cct-fu)}.enpanel .cct-lg em{font-style:normal;font-weight:600;color:var(--ds-fg);font-variant-numeric:tabular-nums}
.enpanel .fh-ic{color:var(--energy-fuel);background:color-mix(in srgb,var(--energy-fuel) 14%,transparent)}.enpanel .cct-chart{padding:8px;border-radius:14px;background:var(--cp-off-bg)}.enpanel .cct-chart svg{display:block;width:100%;height:auto;color:var(--ds-fg2);touch-action:pan-y}.enpanel .cct-chart .e{fill:var(--cct-el)}.enpanel .cct-chart .f{fill:var(--cct-fu)}.enpanel .cct-chart circle{fill:currentColor}.enpanel .cct-chart .tv{fill:var(--ds-fg);font-weight:600;font-variant-numeric:tabular-nums}.enpanel .cct-chart .cct-wk{cursor:pointer;outline:none}.enpanel .cct-chart g.on .hit,.enpanel .cct-chart .cct-wk:focus-visible .hit{fill:currentColor;fill-opacity:.08}.enpanel .cct-chart .cct-wk:focus-visible .hit{stroke:currentColor;stroke-opacity:.6}.enpanel .cct-tip{margin:6px 2px 0;font-size:12px;color:var(--ds-fg)}.enpanel .cct-tip[hidden]{display:none}
.enpanel .fh-hd{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px}.enpanel .fh-hd b{font-size:14px;font-weight:700}.enpanel .fh-hd small{font-size:12px;color:var(--ds-fg2)}.enpanel .fh-hd .fh-pend{margin-left:auto}.enpanel .fh-acts{display:flex;gap:8px}.enpanel .fh-acts>button{flex:1 1 0;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}.enpanel .fh-acts .i{--is:16px;width:16px;height:16px}.enpanel .cct-fuel:empty{display:none}.enpanel .cct-empty{margin:0}
.enpanel .cct-c .fh-ic{color:var(--cct-el);background:color-mix(in srgb,var(--cct-el) 14%,transparent)}.enpanel .fh-row.cct-c{outline:none;border-radius:2px}.enpanel .fh-row.cct-c:focus-visible{box-shadow:inset 0 0 0 2px var(--cct-el)}.enpanel .cct .fh-hd{justify-content:space-between}.enpanel .cct .fh-v .cct-tag{margin:0;padding:0 7px;font-size:11px;line-height:18px;font-weight:600}.enpanel .cct .fh-v .cct-tag.free{color:light-dark(#0b7a4b,#4ade80);border-color:color-mix(in srgb,light-dark(#0b7a4b,#4ade80) 45%,transparent);background:color-mix(in srgb,light-dark(#0b7a4b,#4ade80) 12%,transparent)}.enpanel .cct .fh-acts>button{flex:1 1 100%}@media (pointer:coarse){.enpanel .cct:has(.fh-edit){padding-bottom:45vh}} /* room under the refuelling editor: the on-screen keyboard never covers it */
.enpanel .cc-removed-profile{display:block;color:rgb(var(--ds-warn));font-size:11px;line-height:1.5;margin-top:4px}.enpanel .cc-removed-profile ha-icon{--mdc-icon-size:16px;vertical-align:middle}
.enpanel .en-cost-tabs {display:flex;gap:8px;margin-bottom:10px}.enpanel .en-cost-tabs button {border:1px solid var(--ds-line);border-radius:10px;padding:8px 12px;background:transparent;color:var(--ds-fg);font:inherit;font-size:12px;cursor:pointer}.enpanel .en-cost-tabs button[aria-pressed=true] {background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.14);border-color:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.4)}.enpanel .en-cost-heading h3 {font-size:16px;margin:6px 0}.enpanel .en-cost-heading small {font-size:11px;color:var(--ds-fg2)}
.enpanel .cc-summary {display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid var(--ds-line);border-radius:16px;background:rgba(var(--ds-info),.045)}
.enpanel .cc-summary small {display:block;color:var(--ds-fg2);font-size:11px;line-height:1.5}
.enpanel .cc-summary b {display:block;font-size:23px;font-variant-numeric:tabular-nums}
.enpanel .cc-button {border:1px solid var(--cp-off-line);padding:8px 14px;background:var(--cp-off-bg);color:var(--ds-fg);font:inherit;min-height:var(--cp-ctl-h);border-radius:var(--cp-ctl-r);font-size:13px;font-weight:600;cursor:pointer}
.enpanel .cc-button.primary {background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.16);border-color:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.35)}
.enpanel .cc-button:disabled {opacity:.5}
.enpanel .cc-close {width:var(--cp-ctl-h,40px);min-width:var(--cp-ctl-h,40px);padding:0;display:inline-grid;place-items:center} .enpanel .cc-close .i {--is:18px}
/* Icons are SVG strokes. The card's global .i rule (stroke: currentColor) is not in this sheet when it opens in the panel, so the X drew nothing: give the sheet the same rule. */
.enpanel .i {width:var(--is,20px);height:var(--is,20px);fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex:none}
.enpanel .cc-button.danger{color:rgb(var(--ds-bad));border-color:rgba(var(--ds-bad),.35);background:rgba(var(--ds-bad),.08);margin-top:10px}
.enpanel .cc-reprice{margin-top:12px}.enpanel .cc-reprice p{margin:0 0 8px}.enpanel .cc-reprice .cc-field{max-width:220px}.enpanel .cc-reprice-confirm{margin-top:8px}
.enpanel .cc-delete-confirm{border:1px solid rgba(var(--ds-bad),.35);border-radius:12px;padding:12px;margin-top:12px}.enpanel .cc-delete-confirm p{font-size:12px;line-height:1.5;margin:0 0 8px}
.enpanel .cc-name-field{position:relative}.enpanel .cc-name-options{position:absolute;top:100%;left:0;right:0;z-index:5;padding:4px;background:var(--ds-card);border:1px solid var(--ds-line);border-radius:11px;box-shadow:0 8px 24px #0004}.enpanel .cc-name-options[hidden]{display:none}.enpanel .cc-name-options button{display:block;width:100%;min-height:42px;border:0;border-radius:7px;padding:8px 10px;text-align:left;font:inherit;color:var(--ds-fg);background:transparent}.enpanel .cc-name-options button:hover,.enpanel .cc-name-options button[aria-selected=true]{background:var(--cp-on-bg);color:var(--cp-accent)}
.enpanel .cc-editor:empty {display:none}
.enpanel .cc-editor form {border:1px solid var(--cp-off-line);border-radius:var(--cp-block-r);padding:var(--cp-block-p);background:var(--cp-block-bg)}
.enpanel .cc-editor-head,.enpanel .cc-actions {display:flex;align-items:center;justify-content:space-between;gap:8px}
.enpanel .cc-editor-head b {font-size:14px}
.enpanel .cc-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0}
.enpanel .cc-field {display:flex;flex-direction:column;gap:6px;font-size:11px;color:var(--ds-fg2);min-width:0}
.enpanel .cc-field input,.enpanel .cc-field select {box-sizing:border-box;width:100%;min-width:0;border:1px solid var(--ds-line);border-radius:var(--cp-ctl-r);background:var(--ds-card,#202226);color:var(--ds-fg);font:inherit;font-size:13px;padding:9px;outline-offset:2px}
.enpanel .cc-check {display:flex;align-items:center;gap:7px;font-size:12px}
.enpanel .cc-check input:not(.sw) {accent-color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)));width:17px;height:17px}
.enpanel .cc-profile {border:1px solid var(--ds-line);border-radius:12px;margin:12px 0;padding:8px 12px}
.enpanel .cc-profile legend {font-size:12px;color:var(--ds-fg)}
.enpanel .cc-info{padding:10px 12px;border:1px solid rgba(var(--ds-info),.3);border-radius:10px;background:rgba(var(--ds-info),.08);font-size:11px;line-height:1.5}.enpanel .cc-info[hidden]{display:none}
.enpanel .cc-hint {font-size:11px;line-height:1.5;color:var(--ds-fg2);margin:9px 0}
.enpanel .cc-session-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:stretch;gap:8px;margin:6px 0 18px}.enpanel .cc-session-row .cc-curve{width:56px;min-width:56px;height:auto;align-self:stretch;padding:0;border-radius:14px;border:1px solid var(--cp-off-line,var(--ds-line));background:var(--cp-off-bg,rgba(127,127,127,.06))}.enpanel .cc-session-row .cc-curve .i{--is:22px}.enpanel .cc-session-row .cc-curve:hover{background:var(--cp-on-bg,rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12))}.enpanel .cc-session-row .cc-session{margin:0}.enpanel .cc-curve{display:flex;align-items:center;justify-content:center;gap:5px;min-height:44px;color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)))}.enpanel .cc-curve svg{width:18px;height:18px}@media(max-width:380px){.enpanel .cc-curve{flex-direction:column;font-size:10px}}
.enpanel .cc-session {box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:space-between;gap:14px;border:1px solid var(--ds-line);border-radius:12px;background:rgba(var(--ds-info),.035);padding:12px 14px;color:var(--ds-fg);text-align:left;font:inherit;font-size:12px;cursor:pointer;margin:6px 0 18px}
.enpanel .cc-session .cc-location-name{display:block;font-size:12px;font-weight:600;margin-bottom:4px}.enpanel .cc-session>span:first-child{min-width:0;overflow-wrap:anywhere}
.enpanel .cc-session small {display:block;font-size:10px;line-height:1.6;color:var(--ds-fg2)}
.enpanel .cc-session .cc-price-badge {flex:none;display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px;background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.09);color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)))}.enpanel .cc-session b{font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}.enpanel .cc-session .cc-price-badge small{font-size:9px}.enpanel .cc-session .cc-price-badge i{font-style:normal;opacity:.65}
.enpanel .en-body.is-period-loading>.dc-loader{visibility:hidden}.enpanel .en-body.is-period-loading{position:relative}.en-period-loader{position:absolute;inset:0;z-index:2;display:grid;place-items:center;border-radius:12px;background:var(--ds-card,#202226);opacity:.94;min-height:120px}.en-period-loader .dc-loader{margin:0}.enpanel .is-period-loading .en-cw>svg{visibility:hidden}.enpanel .is-period-loading .en-cw{position:relative}.enpanel .en-load-error{padding:12px;color:rgb(var(--ds-warn));font-size:12px}
.cc-charts{position:relative;border:1px solid var(--ds-line,var(--divider-color));border-radius:14px;padding:12px;margin:12px 0}.cc-chart-tip{position:absolute;right:12px;top:36px;max-width:calc(100% - 24px);z-index:2;pointer-events:none;padding:7px 10px;border:1px solid var(--ds-line,var(--divider-color));border-radius:10px;background:var(--ds-card,var(--card-background-color));color:var(--ds-fg,var(--primary-text-color));font-size:11px;box-shadow:0 4px 18px #0004}.cc-chart-tip[hidden]{display:none}.cc-chart-heading{font-size:13px;font-weight:600;margin-bottom:10px}.cc-chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.cc-chart{min-width:0}.cc-chart b{font-size:11px}.cc-chart svg{display:block;width:100%;color:var(--ds-fg,var(--primary-text-color))}.cc-charts small{font-size:10px;line-height:1.5;color:var(--ds-fg2,var(--secondary-text-color))}@media(max-width:480px){.cc-chart-grid{grid-template-columns:1fr}}
.enpanel .cc-location {margin:12px 0} .enpanel .cc-advanced {margin:10px 0 14px} .enpanel .cc-advanced summary {font-size:11px;color:var(--ds-fg2);cursor:pointer} .enpanel .cc-day-cost {display:block;font-size:10px;line-height:1.5;color:var(--ds-fg2)}
.enpanel [data-cc-entity-field][hidden],.enpanel .cc-paid[hidden]{display:none}.enpanel .cc-profile-head{display:grid;grid-template-columns:1fr auto;align-items:end;gap:12px}.enpanel .cc-profile-head .cc-check{padding-bottom:10px}.enpanel .cc-actions{margin-top:12px}.enpanel .cc-profile{min-width:0}.enpanel .cc-profiles{min-width:0}
.enpanel .cc-location-details{border:1px solid var(--cp-off-line);border-radius:var(--cp-item-r);background:var(--cp-off-bg);margin:8px 0}.enpanel .cc-loc-ic{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:12px;background:var(--cp-on-bg,rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12));color:var(--cp-accent,rgb(var(--ds-ac,var(--ds-ok,52,211,153))))}.enpanel .cc-loc-ic .i{--is:20px;width:var(--is);height:var(--is);fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}.enpanel .cc-loc-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}.enpanel .cc-loc-t b{font-size:14.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.enpanel .cc-loc-t em{font-style:normal;font-size:11.5px;color:var(--ds-fg2)}.enpanel .cc-location-details>summary small.cc-loc-p{flex:none;padding:5px 10px;border-radius:999px;font-size:12px;font-weight:700;color:var(--ds-fg);background:var(--cp-off-bg,rgba(127,127,127,.08));border:1px solid var(--cp-off-line,var(--ds-line))}.enpanel .cc-location-details>summary small.cc-loc-p.free{color:var(--cp-accent,rgb(var(--ds-ac,var(--ds-ok,52,211,153))));background:var(--cp-on-bg,rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12));border-color:var(--cp-on-line,rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.45))}.enpanel .cc-location-details>summary small.cc-loc-p.unset{color:rgb(var(--ds-warn,250,204,21))}.enpanel .cc-location-details>summary{min-height:64px;gap:12px}.enpanel .cc-location-details>summary{display:flex;gap:10px;align-items:center;min-height:48px;padding:10px 12px;cursor:pointer;list-style:none}.enpanel .cc-location-details>summary>span:first-child{flex:1}.enpanel .cc-location-details>summary small{font-size:11px;color:var(--ds-fg2)}.enpanel .cc-location-details>summary::-webkit-details-marker{display:none}.enpanel .cc-location-details .cc-profile{border:0}.enpanel .cc-location-details[open]>summary{border-bottom:1px solid var(--ds-line)}
@media(max-width:420px){.enpanel .cc-grid{gap:9px}.enpanel .cc-summary{padding:10px}.enpanel .cc-profile{padding:6px 8px}}

.enpanel { flex:1 1 auto; min-height:0; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain; display:flex; flex-direction:column; gap:22px; padding:8px 6px 26px; color: var(--ds-fg); }
.enpanel .en-nav [data-wk]{color:var(--ds-fg,var(--primary-text-color,#eee))}.enpanel .en-nav [data-wk] .i{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.enpanel .en-nav [data-wk] .i path{fill:none;stroke:inherit}
.enpanel .en-nav { display:flex; align-items:center; flex-wrap:wrap; gap:10px; } .enpanel .en-nav .btn { width:44px; height:var(--cp-ctl-h,44px); padding:0; display:grid; place-items:center; } .enpanel .en-nav .btn[disabled] { opacity:.35; cursor:default; pointer-events:none; } .enpanel .en-wk { flex:1; text-align:center; } .enpanel .en-wk b { display:block; font-size:14.5px; font-weight:600; } .enpanel .en-wk small { display:block; margin-top:1px; font-size:12px; color: var(--ds-fg2); } .enpanel .en-lim { flex-basis:100%; text-align:center; }
.enpanel .en-dates { display:flex; align-items:center; gap:8px; margin-left:auto; } .enpanel .en-dates .en-wk { min-width:140px; } .enpanel .en-nav { justify-content:center; padding:10px; border:1px solid var(--ds-line); border-radius:14px; gap:10px; } @media(max-width:480px) { .enpanel .en-dates { margin-left:0; } }
.enpanel .en-body { display:flex; flex-direction:column; gap:20px; }
.enpanel .en-now { border-radius:18px; padding:14px 16px; background: rgba(var(--rgb-primary-text-color, 255,255,255), .045); border:1px solid var(--ds-line); }
.enpanel .en-now.chg { background: rgba(var(--ds-ac,var(--ds-ok,52,211,153)), .12); border-color: rgba(var(--ds-ac,var(--ds-ok,52,211,153)), .35); }
.enpanel .en-st { display:flex; align-items:center; justify-content:space-between; gap:8px; font-size:14.5px; font-weight:600; }
.enpanel .en-st span.s { display:flex; align-items:center; gap:8px; } .enpanel .en-st .i { --is:20px; } .enpanel .en-now.chg .en-st .i { color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); }
.enpanel .en-st small { font-size:12px; font-weight:500; color: var(--ds-fg2); }
.enpanel .en-big { display:flex; align-items:baseline; gap:10px; margin-top:8px; flex-wrap:wrap; } .enpanel .en-big b { font-size:38px; line-height:1; font-weight:600; font-variant-numeric: tabular-nums; } .enpanel .en-big span { font-size:14px; color: var(--ds-fg2); }
.enpanel .en-sub { margin-top:4px; font-size:13px; color: var(--ds-fg2); line-height:1.45; }
.enpanel .en-leg { display:flex; flex-wrap:wrap; gap:6px 14px; align-items:center; margin:0 0 4px; font-size:12px; color: var(--ds-fg2); } .enpanel .en-leg i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:5px; vertical-align:-1px; }
.enpanel .en-chead{display:flex;flex-direction:column;gap:10px;margin:0 0 10px}.enpanel .en-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px}.enpanel .en-dates{flex-shrink:0}.enpanel .en-stat{min-width:0;padding:8px 12px;border:1px solid var(--ds-line);border-radius:12px;background:rgba(var(--rgb-primary-text-color,255,255,255),.03)}.enpanel .en-stat small{display:block;font-size:11px;color:var(--ds-fg2)}.enpanel .en-stat b{display:block;font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ds-fg)}.enpanel .en-stat.la b{color:var(--energy-line)}.enpanel .en-stat.fu b{color:var(--energy-fuel)}.enpanel .en-stat em{display:block;font-style:normal;font-size:10.5px;color:var(--ds-fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.enpanel .en-tools{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}.enpanel .en-series,.enpanel .en-axis{display:inline-flex;gap:4px;padding:3px;border:1px solid var(--ds-line);border-radius:12px}.enpanel .en-tools button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 12px;border:0;border-radius:9px;background:transparent;color:var(--ds-fg2);font:inherit;font-size:12px;font-weight:600;cursor:pointer}.enpanel .en-tools button[aria-pressed=true]{background:rgba(var(--rgb-primary-text-color,255,255,255),.08);color:var(--ds-fg)}.enpanel .en-tools button:focus-visible{outline:2px solid var(--energy-line);outline-offset:1px}.enpanel .en-sw i{display:inline-block;width:14px;height:3px;border-radius:2px}.enpanel .en-sw[aria-pressed=false] i{opacity:.35}
.enpanel .en-cw { position:relative; } .enpanel .en-tip { position:absolute; top:2px; z-index:2; pointer-events:none; padding:8px 10px; border-radius:12px; font-size:12px; line-height:1.5; background: var(--ds-card, #1b1f27); border:1px solid var(--ds-line); box-shadow:0 4px 14px rgba(0,0,0,.35); font-variant-numeric: tabular-nums; white-space:nowrap; } .enpanel .en-tip[hidden] { display:none; } .enpanel .en-tip b { display:block; font-weight:600; margin-bottom:2px; } .enpanel .en-tip i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
.enpanel svg.en-ch { cursor:crosshair; touch-action:pan-y; user-select:none; -webkit-user-select:none;} .enpanel svg.en-ch { display:block; width:100%; height:auto; overflow:visible; } .enpanel svg text { font-size:11px; fill: var(--ds-fg2); }
.enpanel .en-pd h4 { margin:0 0 6px; } .enpanel .en-pd-t { font-variant-numeric:tabular-nums; }
.enpanel .en-pd-t { display:grid; gap:10px; font-variant-numeric:tabular-nums; }
.enpanel .en-tb { display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,.55fr) minmax(0,1.5fr) minmax(0,.9fr); gap:6px; align-items:center; box-sizing:border-box; font-size:13px; font-variant-numeric:tabular-nums; }
.enpanel .en-tb > * { min-width:0; overflow-wrap:anywhere; } .enpanel .en-tb > :not(:first-child) { text-align:right; }
.enpanel .en-tb.b { padding:10px 12px; border-radius:16px; border:1px solid var(--ds-line); background:var(--cp-off-bg,var(--ds-soft)); } .enpanel .en-tb.b.td { background:color-mix(in srgb,var(--energy-charge) 8%,var(--cp-off-bg,var(--ds-soft))); border-color:color-mix(in srgb,var(--energy-charge) 35%,var(--ds-line)); }
.enpanel .en-tb .d { display:flex; flex-direction:column; line-height:1.25; overflow-wrap:normal; hyphens:auto; font-weight:700; } .enpanel .en-tb .d em { font-style:normal; font-weight:400; font-size:10.5px; color:var(--ds-fg2); } .enpanel .en-tb.td .d { color:var(--energy-charge); }
.enpanel .en-tb .ok { color:var(--energy-charge); } .enpanel .en-tb .bu { color:var(--energy-battery); } .enpanel .en-tb .fu { color:var(--energy-fuel); } .enpanel .en-tb .z { color:var(--ds-fg2); opacity:.7; }
.enpanel .en-cn { display:flex; flex-direction:column; line-height:1.2; } .enpanel .en-cn b { font-size:16px; font-weight:700; color:var(--energy-battery); } .enpanel .en-cn b small, .enpanel .en-ch b small { font-size:10.5px; font-weight:400; color:var(--ds-fg2); } .enpanel .en-cn small { font-size:11px; color:var(--ds-fg2); } .enpanel .en-ch b { font-weight:600; color:var(--energy-charge); }
.enpanel .en-dx { grid-column:1 / -1; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; margin-top:2px; padding-top:8px; border-top:1px solid var(--ds-line); font-size:12px; color:var(--ds-fg2); text-align:left; } .enpanel .en-dx > * { text-align:left; }
.enpanel .en-dxm { display:grid; gap:2px; min-width:0; flex:1 1 140px; } .enpanel .en-dxm .soc { color:var(--energy-charge); font-weight:600; }
.enpanel .en-dx-cost { display:inline-flex; align-items:center; gap:5px; max-width:100%; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; color:var(--energy-charge); background:color-mix(in srgb,var(--energy-charge) 14%,transparent); } .enpanel .en-dx-cost .bd { margin-left:0; vertical-align:0; } .enpanel .en-dx-cost[hidden] { display:none; } .enpanel .en-dx-cost .i { --is:13px; width:13px; height:13px; flex:none; } .enpanel .en-dx-cost b { font-weight:600; white-space:normal; overflow-wrap:anywhere; } .enpanel .en-dx-cost b.cc-day-cost.unpriced { color:var(--ds-fg2); font-weight:400; }
.enpanel .en-dxf { flex:1 1 100%; display:flex; align-items:flex-start; gap:6px; color:var(--energy-fuel); } .enpanel .en-dxf .i { --is:13px; width:13px; height:13px; flex:none; margin-top:1px; }
.enpanel .en-dn { display:inline-flex; align-items:center; gap:5px; } .enpanel .en-fdot { display:inline-block; flex:none; width:6px; height:6px; border-radius:50%; background:var(--energy-fuel); }
.enpanel .en-hl { font-size:11px; line-height:1.15; text-align:right; } .enpanel .en-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }
.enpanel .en-rf { display:flex; width:max-content; max-width:100%; box-sizing:border-box; align-items:center; gap:2px; margin:2px 0 0 auto; padding:0 5px; border-radius:5px; font-size:9.5px; line-height:15px; white-space:nowrap; color:var(--energy-fuel); background:color-mix(in srgb,var(--energy-fuel) 18%,transparent); } .enpanel .en-rf .i { --is:11px; width:11px; height:11px; }
.enpanel .en-tb.h { position:sticky; top:0; z-index:1; min-height:40px; padding:2px 12px; border-radius:0; border-bottom:1px solid var(--ds-line); background:var(--ds-card,var(--card-background-color)); font-size:11.5px; color:var(--ds-fg2); } .enpanel .en-tb.h > span { display:flex; justify-content:flex-end; } .enpanel .en-tb.h > span:first-child { justify-content:flex-start; }
.enpanel .en-sh { all:unset; box-sizing:border-box; cursor:pointer; display:inline-flex; align-items:center; gap:3px; min-height:36px; min-width:36px; justify-content:flex-end; color:inherit; font:inherit; } .enpanel .en-tb.h > span:first-child .en-sh { justify-content:flex-start; } .enpanel .en-sh:focus-visible { outline:2px solid var(--energy-charge); outline-offset:1px; border-radius:8px; } .enpanel .en-sh.on .en-dl { color:var(--energy-charge); font-weight:600; } .enpanel .en-sh .en-sa { --is:12px; width:12px; height:12px; color:var(--energy-charge); }
.enpanel .en-ic { display:grid; place-items:center; width:26px; height:26px; border-radius:8px; } .enpanel .en-ic .i { --is:15px; width:15px; height:15px; } .enpanel .en-ic.km { width:32px; font-size:10.5px; font-weight:600; background:var(--ds-soft,var(--ds-line)); } .enpanel .en-ic.ok { color:var(--energy-charge); background:color-mix(in srgb,var(--energy-charge) 16%,transparent); } .enpanel .en-ic.bu { color:var(--energy-battery); background:color-mix(in srgb,var(--energy-battery) 16%,transparent); } .enpanel .en-ic.fu { color:var(--energy-fuel); background:color-mix(in srgb,var(--energy-fuel) 16%,transparent); } .enpanel .en-sh.on .en-ic { box-shadow:inset 0 0 0 1.5px currentColor; }
.enpanel .en-pd-u { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 8px 0; font-size:11px; color:var(--ds-fg2); } .enpanel .en-tog { all:unset; box-sizing:border-box; cursor:pointer; display:inline-flex; align-items:center; gap:4px; min-height:44px; padding:0 4px; font:inherit; color:var(--energy-battery); text-decoration:underline dotted; text-underline-offset:3px; } .enpanel .en-tog .i { --is:14px; width:14px; height:14px; } .enpanel .en-tog:focus-visible { outline:2px solid var(--energy-battery); border-radius:8px; } @media(max-width:360px){ .enpanel .en-tb { gap:4px; font-size:12.5px; } .enpanel .en-tb.b { padding-inline:9px; } .enpanel .en-hl { font-size:10px; } }
.enpanel .en-infotog { width:100%; display:flex; align-items:center; gap:8px; min-height:44px; margin-top:10px; padding:10px 12px; border-radius:14px; border:1px solid var(--ds-line); background: var(--ds-soft); color: var(--ds-fg); font:inherit; font-size:13px; font-weight:600; cursor:pointer; } .enpanel .en-infotog span { flex:1; text-align:left; } .enpanel .en-infotog .i { --is:20px; flex:none; } .enpanel .en-info[hidden] { display:none; }
.enpanel .en-info { display:flex; align-items:flex-start; gap:8px; padding:10px 12px; border:1px solid var(--ds-line); border-radius:12px; background:rgba(128,128,128,.05); color:var(--ds-fg2); font-size:11px; line-height:1.45; } .enpanel .en-info p { margin:0; font:inherit; } .enpanel .en-info p + p { margin-top:3px; } .enpanel .en-info-icon { flex:none; font-size:14px; line-height:1.3; }
.enpanel .en-li { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px 2px; border-top:1px solid var(--ds-line); font-size:13.5px; }
.enpanel .en-li .a { display:flex; gap:12px; min-width:0; flex:1; align-items:center; } .enpanel .en-li .ic { flex:none; width:34px; height:34px; border-radius:50%; background: rgba(var(--ds-ac,var(--ds-ok,52,211,153)), .14); color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); display:flex; align-items:center; justify-content:center; } .enpanel .en-li .ic .i { --is:18px; }
.enpanel .en-li .mid { flex:1; min-width:0; } .enpanel .en-li .bd { font-size:10px; font-weight:600; padding:1px 7px; border-radius:8px; margin-left:6px; background: rgba(var(--ds-ac,var(--ds-ok,52,211,153)), .14); color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); vertical-align:1px; }
.enpanel .en-li .bar { position:relative; height:6px; border-radius:3px; background: var(--ds-line); margin:7px 0 4px; overflow:hidden; } .enpanel .en-li .bar i { position:absolute; top:0; bottom:0; border-radius:3px; background: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); }
.enpanel .en-li .b { text-align:right; font-size:16px; font-weight:600; color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); font-variant-numeric: tabular-nums; white-space:nowrap; }
.enpanel .en-li small { display:block; color: var(--ds-fg2); font-size:12px; font-variant-numeric: tabular-nums; }
.enpanel .en-tot { display:grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap:8px; } .enpanel .en-tot div { border-radius:12px; padding:9px 12px; background: rgba(var(--rgb-primary-text-color, 255,255,255), .04); border:1px solid var(--ds-line); font-size:12px; color: var(--ds-fg2); } .enpanel .en-tot b { display:block; margin-top:2px; font-size:18px; font-weight:600; color: var(--ds-fg); font-variant-numeric: tabular-nums; } .enpanel .en-tot b.ok { color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); }
.enpanel .en-empty { display:flex; flex-direction:column; align-items:center; gap:10px; padding:30px 18px; text-align:center; color: var(--ds-fg2); font-size:13.5px; line-height:1.5; }
`;
const CL_LINE = "var(--energy-line)", CL_OK = "var(--energy-charge)", CL_DRV = "var(--energy-drive)", CL_FUEL = "var(--energy-fuel)";
const ENT = { batt: "sensor.battery_level", ac: "sensor.ac_charge_current", dc: "sensor.dc_charge_current", odo: "sensor.total_odometer", pow: "sensor.power_status", fuel: "sensor.fuel_level", range: "sensor.remaining_range", left: "sensor.remaining_charge_time_h_mm", volume: "sensor.fuel_volume" };

/* Smooth curve (monotone cubic: no overshoot) from points [x,y] with increasing x */
function mono(P) {
  const n = P.length; if (n < 2) return ""; const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = P[i + 1][0] - P[i][0]; m[i] = (P[i + 1][1] - P[i][1]) / dx[i]; }
  const t = [m[0]]; for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]); t[n - 1] = m[n - 2];
  for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = t[i + 1] = 0; continue; } const a = t[i] / m[i], b = t[i + 1] / m[i], q = a * a + b * b; if (q > 9) { const k = 3 / Math.sqrt(q); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; } }
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) { const h = dx[i] / 3; d += ` C${(P[i][0] + h).toFixed(1)} ${(P[i][1] + t[i] * h).toFixed(1)} ${(P[i + 1][0] - h).toFixed(1)} ${(P[i + 1][1] - t[i + 1] * h).toFixed(1)} ${P[i + 1][0].toFixed(1)} ${P[i + 1][1].toFixed(1)}`; }
  return d;
}
/* Values are recorded only on changes: we hold the value and change it gradually (up to RAMP before the next change) so the curve is smooth and not stepped */
const RAMP = 60 * 60e3;
function ramped(ser, t0, now) {
  const first = at(ser, t0); if (!Number.isFinite(first)) return [];
  const out = [[t0, first]];
  for (const p of ser) { if (p[0] <= t0 || p[0] > now) continue; const l = out[out.length - 1]; if (p[0] - l[0] > RAMP) out.push([p[0] - RAMP, l[1]]); out.push([p[0], p[1]]); }
  out.push([now, out[out.length - 1][1]]); return out;
}

/* Charging costs: per-account profiles and explicit per-session attribution. */
const cn = v => v === "" || v == null || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Number(v);
const profileName = p => p.name || ({home:T("Home"),work:T("Work"),public:T("Public"),free:T("Free"),ionity:"Ionity",manual:T("Manual charge")}[p.id] || p.id);
const defaultProfiles = () => ["home","work","free","ionity","public"].map(id=>({id,name:"",price:null,free:id==="work"||id==="free",source:"battery",entity:"",efficiency:90}));
/* The cost of a charge is the backend's (pricing.calculate): its pricing object travels with each session row
   (sessions, sessions_page). The browser never works out a price; a charge without backend pricing is shown "Not priced". */
const canonical = (v) => v && typeof v === "object" ? (Array.isArray(v) ? v.map(canonical) : Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))) : v;
/* Which backend session row belongs to a shown charge: by its stable id when it has one (never a recorder_* id); otherwise by
   the exact same start, and only when exactly one row has that start (two candidates, or a start one second off, stay unmatched:
   never a guess). Rows only the Recorder knows (a recorder_* id, or origin recorder without pricing) are never matched: they carry no backend price. */
const recorderOnly = (r) => !r || String(r.id ?? "").startsWith("recorder_") || (r.origin === "recorder" && !r.pricing); /* an archived charge that came from the Recorder has a stable id and a backend price: it matches like any other */
EN.matchBackendRow = (g, records) => {
  if (!g || !Array.isArray(records)) return null;
  if (g.id != null && !String(g.id).startsWith("recorder_")) {
    const byId = records.find((r) => !recorderOnly(r) && r.id === g.id);
    if (byId) return byId;
  }
  const same = records.filter((r) => !recorderOnly(r) && r.s === g.s);
  return same.length === 1 ? same[0] : null;
};
function backendResult(g, record) {
  const p = g?.pricing, assigned = !!record;
  /* the backend priced the charge with the assignment it sent along; a different local one (just saved, not reloaded yet) waits for the backend */
  const stale = g && "assignment" in g && typeof record !== "boolean" && JSON.stringify(canonical(g.assignment || null)) !== JSON.stringify(canonical(record || null));
  if (p && typeof p === "object" && !stale) return { energy: Number.isFinite(p.energy) ? p.energy : null, cost: Number.isFinite(p.cost) ? p.cost : null, source: p.source || "unassigned", estimated: p.estimated !== false, costEstimated: !!p.cost_estimated, free: p.free === true };
  return { energy: null, cost: null, source: assigned ? "pending" : "unassigned", estimated: true, costEstimated: false, free: false };
}
EN.costResult = backendResult;
function energyDayStart(offset, timezone, now=Date.now()) {
  if(!timezone)return NaN;
  const fields=(stamp,withTime=false)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,...(withTime?{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}:{}),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(stamp)).map(part=>[part.type,part.value]));
  const today=fields(now),date=new Date(Date.UTC(+today.year,+today.month-1,+today.day+offset)),target=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
  let guess=target;for(let i=0;i<3;i++){const local=fields(guess,true);guess+=target-Date.UTC(+local.year,+local.month-1,+local.day,+local.hour,+local.minute,+local.second);}
  return guess;
}
EN.periodDayStart=energyDayStart;
/* the Home Assistant calendar day of a time as YYYY-MM-DD (the key of the backend's Per day totals), "" without a zone */
const energyDateKey=(t,timezone)=>{if(!timezone||!Number.isFinite(t))return "";try{const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}catch(_){return "";}};
/* a YYYY-MM-DD date as the midnight that starts it in the Home Assistant time zone; NaN for an invalid date or no zone */
function energyDateStart(value,timezone){
  const d=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||""));if(!d||!timezone)return NaN;
  const target=Date.UTC(+d[1],+d[2]-1,+d[3]),noon=target+12*3600000,k=energyDateKey(noon,timezone).split("-");if(k.length!==3)return NaN;
  const start=energyDayStart(Math.round((target-Date.UTC(+k[0],+k[1]-1,+k[2]))/86400000),timezone,noon);
  return energyDateKey(start,timezone)===value?start:NaN;
}
class ChargingCosts {
  constructor(card,host) {
    this.card=card;this.host=host;this.data={profiles:defaultProfiles(),sessions:{}};this.queue=Promise.resolve();this.editor=null;this.message="";this.dirty=false;
    this.key="deepal_charge_costs_"+(card._c?.prefix||"s05");this.cacheKey=this.key+"_"+(card._hass?.user?.id||"local")+"_"+(card._companion?.vehicle_id||"");this.ready=this.load();
    host.addEventListener("click",e=>this.click(e));
    host.addEventListener('pointerdown',e=>{
      const grip=e.target.closest?.('.cc-grip');if(!grip||this.saving||(e.pointerType==='mouse'&&e.button!==0))return;
      clearTimeout(this.autoTimer);
      const row=grip.closest('.cc-location-details');
      window.__DEEPAL_COMPANION_UI.startReorder(e,grip,row,row.parentElement,(from,to)=>{
        this.data.profiles=this.collectProfiles(false);const [profile]=this.data.profiles.splice(from,1);this.data.profiles.splice(to,0,profile);this.renderEditor();
      },()=>this.scheduleProfileSave());
    });
    host.addEventListener("input",e=>{if(e.target.name==="reprice_since")e.target.closest(".cc-reprice")?.querySelector(".cc-reprice-confirm")?.remove(); /* a new date needs a new count before anything is sent */if(e.target.name==="total")this.manualTotal(e.target.closest("form"));if(e.target.closest("[data-cc-form]"))this.updateDirty();if(e.target.closest('[data-cc-form="profiles"]'))this.scheduleProfileSave(2000);});
    host.addEventListener("change",e=>{
      if(e.target.name==="reprice_since"){e.target.closest(".cc-reprice")?.querySelector(".cc-reprice-confirm")?.remove();return;}

      if(e.target.name==="total")this.manualTotal(e.target.closest("form"));
      if(e.target.matches("[data-cc-source]")){const group=e.target.closest(".cc-profile");group.querySelector("[data-cc-entity-field]").hidden=e.target.value==="battery";this.bindEntityPicker(group);}
      if(e.target.matches("[name=free]")&&e.target.closest(".cc-profile")){e.target.closest(".cc-profile").querySelector(".cc-paid").hidden=e.target.checked;}
      if(e.target.matches(".cc-profile [name=default]")&&e.target.checked)e.target.closest("[data-cc-form]").querySelectorAll(".cc-profile [name=default]").forEach(box=>{if(box!==e.target)box.checked=false;}); /* only one profile is suggested */
      if(e.target.matches("[name=profile]"))this.selectLocation(e.target.closest("form"));
      const group=e.target.closest('.cc-profile'),summary=group?.parentElement.querySelector('summary');
      if(summary){group.parentElement.classList.toggle('is-free',group.querySelector('[name=free]').checked);summary.querySelector('span').textContent=group.querySelector('[name=name]').value;summary.querySelector('small').textContent=group.querySelector('[name=free]').checked?T("Free charging"):group.querySelector('[name=price]').value?this.rate(group.querySelector('[name=price]').value):T("Set price");}
      if(e.target.closest("[data-cc-form]"))this.updateDirty();
      if(e.target.closest('[data-cc-form="profiles"]'))this.scheduleProfileSave();
    });
  }
  /* Wait for the save in flight, then send what was typed meanwhile (a pending timer or a changed form), until nothing newer is
     left or a round makes no progress (an invalid or rejected form stays as it is: the caller keeps the editor open). */
  async flush(){
    for(let i=0;i<6;i++){
      if(this.saveRun)await this.saveRun;
      const open=this.editor==='profiles'&&!!this.editorNode?.querySelector('form'),changed=open&&this.formState()!==this.formBaseline;
      if(!this.autoTimer&&!changed)return;
      const before=this.formBaseline;await this.autoSaveProfiles();
      if(this.formBaseline===before&&!this.saveRun&&!this.autoTimer)return;
    }
  }
  /* The window is closing: send a pending edit once (its DOM writes are skipped from now on), and stop; safe to call again. */
  dispose(){if(this.disposed)return;const pending=!!this.autoTimer,run=this.saveRun;clearTimeout(this.autoTimer);this.autoTimer=0;this.disposed=true;this.curveDialog?.remove();
    /* a pending edit is sent once: after the save in flight (autoSaveProfiles returns early while saving), or now */
    if(pending){const send=()=>this.autoSaveProfiles();run?run.then(send,send):send();}}
  /* Close the editor. For the profiles editor everything typed is sent first (the save in flight, then newer edits); an entry that
     could not be saved (invalid price, rejected, changed elsewhere) keeps the editor open with a message, and a second close discards it. */
  async closeEditor(){
    const profiles=this.editor==='profiles';
    if(profiles){
      await this.flush();
      if(this.disposed||this.editor!=='profiles')return;
      if(this.formState()!==this.formBaseline&&!this.closeWarned){
        this.closeWarned=true;const text=[this.message,T("Not saved. Close again to discard your changes.")].filter(Boolean).join(" "),note=this.editorNode?.querySelector('[role="status"]');
        this.message=text;if(note&&this.live()){note.hidden=false;note.textContent=text;}return;
      }
    }
    this.closeWarned=false;this.cancelChanges();if(profiles){this.editor=null;this.renderEditor();}
  }
  scheduleProfileSave(delay=350){this.closeWarned=false;clearTimeout(this.autoTimer);this.autoTimer=setTimeout(()=>this.autoSaveProfiles(),delay);}
  captureUi(){const root=this.editorNode?.getRootNode(),a=root?.activeElement,g=a?.closest?.('.cc-profile');return {open:[...this.editorNode.querySelectorAll('.cc-location-details')].map(d=>d.open),focus:g&&a.name?{i:g.dataset.index,n:a.name,s:a.selectionStart,e:a.selectionEnd}:null};}
  restoreUi(u){if(!u||!this.editorNode?.isConnected)return;[...this.editorNode.querySelectorAll('.cc-location-details')].forEach((d,i)=>{d.open=!!u.open[i];});if(u.focus){const el=this.editorNode.querySelector('.cc-profile[data-index="'+u.focus.i+'"] [name="'+u.focus.n+'"]');if(el){el.focus({preventScroll:true});try{if(u.focus.s!=null)el.setSelectionRange(u.focus.s,u.focus.e);}catch(_){}}}}
  async autoSaveProfiles(){
    clearTimeout(this.autoTimer);this.autoTimer=0;
    if(this.saving||this.editor!=='profiles'||!this.editorNode?.querySelector('form'))return;
    const status=this.editorNode.querySelector('[role="status"]'),show=text=>{this.message=text;if(status&&this.live()){status.hidden=false;status.textContent=text;}};
    let profiles;try{profiles=this.collectProfiles();}catch(error){show(tError(error.message));return;}
    if(!this.editorNode.querySelector('form').reportValidity())return;
    if(JSON.stringify(profiles)===JSON.stringify(this.data.profiles)&&JSON.stringify(this.data)===this.savedData)return;
    const previousProfiles=this.data.profiles;this.data.profiles=profiles;this.saving=true;const before=this.formState(),ui=this.captureUi();
    const run=(async()=>{
      try{await this.save();this.noteRepriced(previousProfiles,profiles);this.formBaseline=before;this.savedOk=true;if(!this.live())return;this.updateDirty();
        if(this.formState()===before){await this.refreshShown();if(!this.live())return;this.restoreUi(ui);const note=this.editorNode?.querySelector('[role="status"]');if(note){note.hidden=false;note.textContent=T("Saved automatically.");}this.message=T("Saved automatically.");}
        else this.scheduleProfileSave();}
      catch(error){this.savedOk=false;show(tError(error.message));}
      finally{this.saving=false;}
    })();
    this.saveRun=run;try{await run;}finally{if(this.saveRun===run)this.saveRun=null;}
  }
  formState(){const form=this.editorNode?.querySelector("form");return form?JSON.stringify([...form.querySelectorAll("input,select,textarea")].map(n=>[n.name,n.type==="checkbox"?n.checked:n.value])):null;}
  updateDirty(){const form=this.formState();this.dirty=JSON.stringify(this.data)!==this.savedData||(form!==null&&form!==this.formBaseline);this.onDirtyChange?.(this.dirty);}
  async load() {
    try{const local=JSON.parse(localStorage.getItem(this.cacheKey)||"null");if(Array.isArray(local?.profiles)&&local.sessions)this.data=local;}catch(_){}
    try{const r=await this.card._hass.callWS({type:"frontend/get_user_data",key:this.key});if(Array.isArray(r?.value?.profiles)&&r.value.sessions)this.data=r.value;this.cloudLoaded=true;}
    catch(_){this.message=T("Account unavailable; local copy loaded.");}
    this.savedData=JSON.stringify(this.data);
  }
  async save() {
    const snapshot=JSON.parse(JSON.stringify(this.data));try{localStorage.setItem(this.cacheKey,JSON.stringify(snapshot));}catch(_){}
    const send=this.queue.catch(()=>{}).then(async()=>{
      if(!this.cloudLoaded){
        const remote=await this.card._hass.callWS({type:"frontend/get_user_data",key:this.key});
        snapshot.sessions={...(remote?.value?.sessions||{}),...snapshot.sessions};this.data.sessions={...snapshot.sessions};this.cloudLoaded=true;
      }
      return this.card._hass.callWS({type:"frontend/set_user_data",key:this.key,value:snapshot});
    });this.queue=send;
    try{await send;this.savedData=JSON.stringify(snapshot);this.onSaved?.();this.message=T("Saved to your HA account.");return true;}
    catch(error){
      const text=String(error?.message||error);
      /* the backend refused because the costs were changed elsewhere (another tab or device): nothing was saved anywhere, the local copy goes back to the last saved one and the user reloads */
      if(/changed elsewhere|reload charging settings/i.test(text)){try{if(this.savedData)localStorage.setItem(this.cacheKey,this.savedData);}catch(_){}throw Error(T("Changed elsewhere – reload"));}
      throw Error(T("Saved on this device only. Account save failed.")+" "+tError(text));
    }
  }
  record(g){return g?this.data.sessions[String(Math.round(g.s/1000))]:undefined;}
  /* "Apply to past charges": each charge keeps the copy of its profile from when it was assigned, so a new price
     reaches old charges only when the user asks. The backend (costs_reprice) updates the copies and prices them;
     here we only list which saved charges still differ, to offer it and to count them. */
  noteRepriced(before,after){this.repriceIds??=new Set();for(const p of after){const old=before.find(x=>x.id===p.id);if(old&&(!!old.free!==!!p.free||cn(old.price)!==cn(p.price)))this.repriceIds.add(p.id);}}
  repriceList(p,since){return Object.entries(this.data.sessions||{}).filter(([key,r])=>r?.profile?.id===p.id&&cn(r.total)===null&&Number(key)*1000>=since&&(!!r.profile.free!==!!p.free||cn(r.profile.price)!==cn(p.price)));}
  zone(){return K?.haFmt?.(this.card._hass)?.timeZone||this.card._hass?.config?.time_zone;}
  /* "From" is midnight in the Home Assistant time zone, like every other day in the Energy sheet */
  repriceSince(box){const value=box?.querySelector('[name=reprice_since]')?.value;return value?energyDateStart(value,this.zone()):NaN;}
  repriceOffers(){
    if(!this.repriceIds?.size||!this.card._hass?.companionRequest||this.card._hass?.user?.is_admin===false)return "";
    const day=t=>energyDateKey(t,this.zone());
    return [...this.repriceIds].map(id=>{
      const p=this.data.profiles.find(x=>x.id===id),list=p?this.repriceList(p,0):[];if(!list.length)return "";
      const first=Math.min(...list.map(([key])=>Number(key)*1000));
      return '<div class="cc-info cc-reprice" data-profile="'+esc(id)+'"><p>'+esc(T("The price of {0} changed. Apply it to its past charges?",profileName(p)))+'</p><label class="cc-field">'+esc(T("From"))+'<input type="date" name="reprice_since" value="'+esc(day(first))+'"></label><div class="cc-actions"><button type="button" class="cc-button primary" data-cc="reprice">'+esc(T("Apply to past charges"))+'</button></div></div>';
    }).join("");
  }
  profileRemoved(profile){return !!profile?.id&&profile.id!=='manual'&&!this.data.profiles.some(p=>p.id===profile.id);}
  /* After a save: redraw what the sheet shows now, never an older period's body. While a period loads, its read is
     invalidated and the load is redone when it ends (missedRun); a load skipped for unsaved edits runs now. */
  async refreshShown(){
    if(!this.live())return false; /* a closed sheet (an autosave that fired after closing) sends no read and draws nothing */
    if(this.loading){this.historyGen=(this.historyGen||0)+1;this.missedRun=true;return false;}
    if(this.resume())return false;
    if(!this.model)return false;
    const fresh=await this.history(this.model);
    if(!this.live())return false;
    if(fresh&&this.dirty){this.missedRun=true;return false;} /* a value typed during the read is kept: redrawn once after save or Cancel (resume) */
    if(fresh&&!this.loading&&!this.missedRun){this.decorate(this.model,this.ctx);return true;}
    this.resume();return false;
  }
  /* the view that shows the costs is on the page: the sheet itself, or what its owner names (isLive: the panel's session dialog
     closes on save but redraws the panel list) */
  live(){return !this.disposed&&(typeof this.isLive==="function"?!!this.isLive():!!this.host?.isConnected);}
  /* redo the skipped load once (the Energy sheet sets rerun; elsewhere the shown model is read and drawn again); true when started */
  resume(){if(!this.missedRun||this.loading||this.dirty||!this.live()||(!this.rerun&&!this.model))return false;this.missedRun=false;if(this.rerun)this.rerun();else this.refreshShown();return true;}
  async history(m) {
    /* the backend session read: it copies each row's backend pricing onto the shown charges and keeps the backend's Per day
       charging cost (day_totals). An older backend sends no day totals: then no day cost is shown, never one added up here.
       A failed read leaves the charges as they were, shows one note (decorate) and the sheet keeps working; the next
       regular refresh reads again (no retry loop). Each read has a generation: an answer that arrives after a newer read
       started (another period, a later save) is dropped and returns false, so the caller does not decorate with it. */
    const gen=this.historyGen=(this.historyGen||0)+1;
    if(!this.card._hass?.companionRequest){this.historyError=false;this.dayTotals=null;return true;}
    let records,totals=null;
    try{
      if(this.archiveOnly)records=(await EN.loadChargingSessions(this.card)).rows;
      else{
        const answer=await this.card._hass.companionRequest("sessions",{start_time:new Date(m.t0).toISOString(),end_time:new Date(m.now).toISOString(),day_totals:true});
        records=Array.isArray(answer)?answer:Array.isArray(answer?.rows)?answer.rows:[];
        if(!Array.isArray(answer)&&answer?.day_totals&&typeof answer.day_totals==="object")totals=answer.day_totals;
      }
    }catch(_){if(gen!==this.historyGen)return false;this.historyError=true;this.dayTotals=null;return true;}
    if(gen!==this.historyGen)return false;
    this.historyError=false;this.dayTotals=totals;
    for(const g of m.chg){const row=EN.matchBackendRow(g,records);if(row){g.pricing=row.pricing;g.assignment=row.assignment;if(Number.isFinite(row.active_ms))g.active_ms=row.active_ms;else delete g.active_ms;}else{delete g.pricing;delete g.assignment;delete g.active_ms;}/* no authoritative backend row any more: an earlier price is never shown as current */}
    return true;
  }
  result(g){return backendResult(g,this.record(g));}
  numLocale(hass){try{return K?.haFmt?.(hass)?.numberLocale||hass?.locale?.language||"en";}catch(_){return hass?.locale?.language||"en";}} /* the card's Home Assistant number-format preference */
  money(v){const nums=this.numLocale(this.card._hass),currency=this.card._hass?.config?.currency||"EUR";try{return new Intl.NumberFormat(nums,{style:"currency",currency}).format(v);}catch(_){return new Intl.NumberFormat(nums,{style:"currency",currency:"EUR"}).format(v);}}
  unit(){return EN.currencySymbol(this.card._hass?.config?.currency,this.card._hass?.locale?.language||"en");}
  rate(v){const n=Number(v);if(v===""||v==null||!Number.isFinite(n))return "";return new Intl.NumberFormat(this.numLocale(this.card._hass),{minimumFractionDigits:2,maximumFractionDigits:6}).format(n)+" "+this.unit()+"/kWh";} /* the whole saved tariff (the input takes any step), never cut to fewer decimals */
  number(v){return new Intl.NumberFormat(this.numLocale(this.card._hass),{maximumFractionDigits:2}).format(v);}
  /* charger side and battery side are different numbers: the session row names the battery side next to the charger side when both are known, and says "added to battery (estimated)" when only the battery side is (never a silent substitute) */
  energyNote(r,g){
    const battery=Number.isFinite(g?.kwh)&&g.kwh>0?g.kwh:null; /* the backend's pricing.energy is the charger side; g.kwh is the battery side from the battery level */
    if(r.energy!==null)return battery!==null&&Math.abs(battery-r.energy)>=0.05?" · "+T("{0} kWh added to battery",this.number(battery)):"";
    return battery!==null?" · "+T("{0} kWh added to battery (estimated)",this.number(battery)):"";
  }
  label(r){return {unassigned:T("Choose location"),receipt:T("Entered energy"),meter:T("Measured energy"),power:T("Estimated from power"),battery:T("Estimated from battery"),fallback:T("Sensor unavailable, using battery estimate"),pending:T("Not priced")}[r.source]||"";}
  /* the costs tab timeline: no session rows and no charging summary card; the Profiles editor opens under the actions row */
  timeline(m,ctx) {
    const b=this.host.querySelector(".en-body");if(!b)return;
    if(this.editor&&this.editor!=="profiles")this.editor=null; /* a session editor belongs to the Energy tab */
    m.costTimeline.paint();b.querySelectorAll(".cc-editor").forEach(n=>n.remove());
    const editor=document.createElement("div");editor.className="cc-added cc-editor";
    const anchor=[...b.querySelectorAll(".fh-acts")].pop()||b.querySelector(".cct");if(anchor?.matches(".cct"))anchor.append(editor);else if(anchor)anchor.after(editor);else b.append(editor);
    this.editorNode=editor;this.renderEditor();
  }
  decorate(m,ctx) {
    this.model=m;this.ctx=ctx;if(m.costTimeline)return this.timeline(m,ctx);const b=this.host.querySelector(".en-body");if(!b)return;
    const graph=b.querySelector(".cc-charts");if(graph&&EN.renderChargingChart)graph.outerHTML=EN.renderChargingChart(m.chg,this.card._hass.locale?.language||"en",m.now,{fmt:ctx.fmt,currency:this.card._hass?.config?.currency});
    b.querySelectorAll(".cc-added").forEach(n=>n.remove());
    const completed=m.chg.filter(g=>!g.live),results=completed.map(g=>this.result(g)),known=results.filter(r=>r.cost!==null),total=known.reduce((n,r)=>n+r.cost,0);
    const canEdit=this.card._hass?.user?.is_admin!==false;/* the backend only lets administrators save costs */
    const top=document.createElement("div");top.className="cc-added cc-summary";
    top.innerHTML='<div><small>'+esc(T("Charging cost"))+'</small><b>'+(known.length?(known.every(r=>r.free)?(known.length<completed.length?"—":esc(T("Free charging"))):(known.length<completed.length&&!total?"—":(known.length<completed.length?"≥ ":"")+esc(this.money(total)))):"—")+'</b><small>'+known.length+"/"+completed.length+" "+esc(T("sessions priced"))+(known.some(r=>r.costEstimated)?" · ≈":"")+'</small></div>'+(canEdit?'<button class="cc-button" data-cc="profiles">'+esc(T("Charging profiles"))+' ⚙</button>':'');
    const totals=b.querySelector(".en-tot");if(totals)totals.after(top);else b.prepend(top);
    if(this.historyError){const note=document.createElement("p");note.className="cc-added en-load-error";note.setAttribute("role","status");note.textContent=T("Charging costs could not be loaded.");top.after(note);}
    /* the Per day details name their day (data-dx), never matched by position: the day's charging cost as the backend
       added it up (day_totals, keyed by the Home Assistant calendar day). No backend total (older backend, failed read):
       no cost line. A charge edited here but not read back yet hides its day's cost until the backend has it. */
    const days=new Map(m.days.map(d=>[String(d.key),d])),perDay=this.dayTotals;
    b.querySelectorAll(".en-dx[data-dx]").forEach(box=>{
      const day=days.get(box.dataset.dx),slot=box.querySelector(".en-dx-cost");if(!day||!slot||!perDay)return;const charges=m.chg.filter(g=>dayKey(g.s,m.timezone)===day.key);if(!charges.length)return;
      if(charges.some(g=>g.pricing&&this.result(g).source==="pending"))return;
      const x=perDay[energyDateKey(day.t,m.timezone)]||null,priced=x&&Number.isFinite(x.cost)?x.priced:0,count=Math.max(charges.length,x?.sessions||0),note=slot.querySelector("b");
      note.className="cc-day-cost"+(priced?x.free?" free":"":" unpriced");
      const dur=slot.dataset.dur||"";note.textContent=(priced?(x.free?T("Free charging"):(x.estimated?"≈ ":"")+this.money(x.cost))+(priced<count?" *":""):T("Price not set"))+(dur?" · "+dur:"");
      note.title=T("Charging cost. * = some sessions have no price.");
      const side=charges.map(g=>g.pricing?.energy);if(side.every(Number.isFinite))note.title+=" · "+T("From charger {0} kWh",this.number(side.reduce((a,b)=>a+b,0))); /* the charger side only when the backend priced every charge of the day; the Charged column is the battery side */
      slot.hidden=false;
    });
    const list=m.chg.slice().reverse();
    [...b.querySelectorAll(".en-li")].forEach((row,i)=>{
      const g=list[i];if(!g)return;const r=this.record(g),result=this.result(g),n=document.createElement("button");
      n.className="cc-added cc-session";if(canEdit)n.dataset.cc="session";else n.setAttribute("aria-disabled","true");n.dataset.start=String(g.s);
      n.dataset.costState=result.cost===null?'unpriced':result.free?'free':'paid';
      n.innerHTML='<span><span class="cc-location-name">'+esc(r?profileName(r.profile):T("Choose location"))+'</span><small>'+esc(this.label(result))+(result.energy!==null?" · "+esc(this.number(result.energy))+" kWh":"")+esc(this.energyNote(result,g))+'</small></span><span class="cc-price-badge"><span><small>'+esc(result.free?T("Free charging"):result.cost!==null?T("Cost"):g.origin==="recorder"&&!g.pricing?T("Waiting to be archived"):T("Not priced"))+'</small><b>'+(result.cost!==null?(result.estimated&&cn(r?.total)===null&&!r?.profile.free?"≈ ":"")+esc(this.money(result.cost)):esc(g.origin==="recorder"&&!g.pricing?T("Waiting to be archived"):T("Set price")))+'</b></span><i aria-hidden="true">›</i></span>';if(!canEdit)n.querySelector('.cc-price-badge i')?.remove();const group=document.createElement('div');group.className='cc-added cc-session-row';n.classList.remove('cc-added');group.append(n);
      if(this.profileRemoved(r?.profile)){const warning=document.createElement('span');warning.className='cc-removed-profile';warning.innerHTML='<ha-icon icon="mdi:map-marker-alert-outline"></ha-icon> '+esc(T("Profile removed · assign another"));n.querySelector('.cc-location-name').append(warning);}
      const curve=document.createElement('button');curve.className='cc-button cc-curve';curve.dataset.cc='curve';curve.dataset.start=String(g.s);curve.innerHTML=ico('pulse');curve.setAttribute('aria-label',T('View charging curve'));curve.title=T('View charging curve');group.append(curve);row.after(group);
    });
    const editor=document.createElement("div");editor.className="cc-added cc-editor";const anchor=this.editor&&this.editor!=="profiles"?[...b.querySelectorAll(".cc-session")].find(n=>n.dataset.start===String(this.editor)):null;(anchor?.closest('.cc-session-row')||anchor||top).after(editor);this.editorNode=editor;this.renderEditor();EN.bindChargingChart?.(b,ctx.fmt);
  }
  field(label,name,value,type="text",extra=""){return '<label class="cc-field">'+esc(label)+'<input name="'+esc(name)+'" type="'+type+'" value="'+esc(name==="efficiency"&&Number(value)===90?"":value??"")+'"'+(name==="efficiency"?' placeholder="90"':"")+' '+(type==="number"?'min="0" step="any" ':"")+extra+"></label>";}
  bindEntityPicker(group){
    const holder=group.querySelector('.cc-entity-picker');if(!holder)return;
    const hidden=group.querySelector('[name=entity]'),source=group.querySelector('[name=source]').value,units=source==='power'?['W','kW']:['Wh','kWh'];
    const hass=this.card._hass,ids=Object.keys(hass.states||{}).filter(id=>id.startsWith('sensor.')&&units.includes(hass.states[id].attributes?.unit_of_measurement));
    const friendly=id=>hass.states?.[id]?.attributes?.friendly_name||hass.entities?.[id]?.name||id;
    ids.sort((a,b)=>friendly(a).localeCompare(friendly(b)));
    holder.replaceChildren();const note=group.querySelector('.cc-entity-name');
    const update=value=>{hidden.value=value;note.textContent=value?(friendly(value)+' · '+value):'';this.updateDirty();this.scheduleProfileSave();};
    note.textContent=hidden.value?(friendly(hidden.value)+' · '+hidden.value):'';
    if(customElements.get('ha-selector')){
      const picker=document.createElement('ha-selector');picker.dataset.chargerEntity='';picker.hass=hass;picker.label=T("Charger sensor");picker.required=false;
      picker.selector={entity:{domain:'sensor',include_entities:ids}};picker.value=hidden.value||undefined;
      picker.addEventListener('value-changed',event=>{event.stopPropagation();update(typeof event.detail?.value==='string'?event.detail.value:'');});holder.append(picker);
    }else{
      const picker=document.createElement('select');picker.setAttribute('aria-label','Charger sensor');
      picker.innerHTML='<option value="">'+esc(T("Choose a sensor"))+'</option>'+ids.map(id=>'<option value="'+esc(id)+'">'+esc(friendly(id)+' · '+id)+'</option>').join('');
      if(hidden.value&&!ids.includes(hidden.value))picker.add(new Option(friendly(hidden.value)+' · '+hidden.value,hidden.value));
      picker.value=hidden.value;picker.addEventListener('change',()=>update(picker.value));holder.append(picker);
    }
  }
  cancelChanges(){
    if(this.saving)return;
    if(this.savedData){this.data=JSON.parse(this.savedData);try{localStorage.setItem(this.cacheKey,this.savedData);}catch(_){}}
    this.message='';this.dirty=false;
    if(this.editor==='profiles'){this.repriceIds?.clear();this.renderEditor();}else{this.editor=null;this.editorNode.replaceChildren();}
    this.onDirtyChange?.(false);this.onCanceled?.();this.resume();
  }
  options(value){return [["battery",T("Battery estimate")],["total",T("Total energy meter")],["session",T("Session energy meter")],["power",T("Charger power")]].map(([v,l])=>'<option value="'+v+'"'+(v===value?" selected":"")+">"+esc(l)+"</option>").join("");}
  renderEditor() {
    if(!this.editorNode)return;if(!this.editor){this.editorNode.innerHTML="";return;}
    const close='<button class="cc-button cc-close" data-cc="close" aria-label="'+esc(T("Close"))+'" title="'+esc(T("Close"))+'">'+ico("close")+'</button>',message=this.message?'<p class="cc-info" role="status">ⓘ '+esc(this.message)+"</p>":'<p class="cc-info" role="status" hidden></p>';
    if(this.editor==="profiles"){
      const sensorOptions=Object.entries(this.card._hass.states||{}).filter(([id,s])=>id.startsWith("sensor.")&&["Wh","kWh","W","kW"].includes(s.attributes?.unit_of_measurement)).map(([id,s])=>'<option value="'+esc(id)+'">'+esc(s.attributes?.friendly_name||id)+"</option>").join("");
      const usage={},priced=new Map((this.model?.chg||[]).filter(g=>Number.isFinite(g.pricing?.energy)).map(g=>[String(Math.round(g.s/1000)),g.pricing.energy]));
      /* kWh per profile: the backend's priced energy of the charge where it is known, else the receipt energy; a charge with neither makes the sum a lower bound ("≥"), never a silent undercount */
      for(const [key,r] of Object.entries(this.data.sessions||{})){const id=r?.profile?.id;if(id==null)continue;const u=usage[id]||(usage[id]={n:0,kwh:0,unknown:0});u.n++;const e=priced.has(key)?priced.get(key):Number(r.energy);if(Number.isFinite(e)&&e>0)u.kwh+=e;else u.unknown++;}
      const profiles=this.data.profiles.map((p,i)=>{const u=usage[p.id]||{n:0,kwh:0};return '<details class="cc-location-details'+(p.free?' is-free':'')+'"><summary><i class="cc-loc-ic" aria-hidden="true">'+ico(p.free?'leaf':'bolt')+'</i><span class="cc-loc-t"><b>'+esc(profileName(p))+'</b><em>'+esc(!u.n?T("No charges yet"):(u.n===1?T("1 charge"):T("{0} charges",u.n))+(u.kwh>0?" · "+(u.unknown?"≥ ":"")+new Intl.NumberFormat(this.ctx?.lang,{maximumFractionDigits:1}).format(u.kwh)+" kWh":""))+'</em></span><small class="cc-loc-p'+(p.free?' free':p.price==null?' unset':'')+'">'+esc(p.free?T("Free charging"):p.price!=null?this.rate(p.price):T("Set price"))+'</small><span aria-hidden="true">›</span></summary><fieldset class="cc-profile" data-index="'+i+'"><legend>'+esc(profileName(p))+'</legend><div class="cc-profile-head">'+this.field(T("Name"),"name",p.name||profileName(p))+'<label class="cc-check"><input name="free" type="checkbox" role="switch" class="sw"'+(p.free?' checked':'')+'>'+esc(T("Free charging"))+'</label><label class="cc-check"><input name="default" type="checkbox" role="switch" class="sw"'+(p.default?' checked':'')+'>'+esc(T("Suggest for new charges"))+'</label></div><div class="cc-paid"'+(p.free?' hidden':'')+'><div class="cc-grid">'+this.field(this.unit()+"/kWh","price",p.price,"number")+'<label class="cc-field">'+esc(T("Energy source"))+'<select name="source" data-cc-source>'+this.options(p.source)+'</select></label><div data-cc-entity-field'+(p.source==="battery"?' hidden':'')+'>'+'<input type="hidden" name="entity" value="'+esc(p.entity||'')+'"><div class="cc-entity-picker"></div><small class="cc-entity-name"></small>'+'</div></div></div><div class="cc-grid">'+this.field(T("Battery estimate efficiency (%)"),"efficiency",p.efficiency,"number",'min="1" max="100"')+'</div><p class="cc-hint">'+esc(T("Efficiency applies only to battery-based estimates. Charger and receipt energy are used as measured."))+'</p><button type="button" class="cc-button danger" data-cc="remove-profile">'+esc(T("Delete charging profile"))+'</button></fieldset></details>';}).join("");
      this.editorNode.innerHTML='<form data-cc-form="profiles"><div class="cc-editor-head"><b>'+esc(T("Charging profiles"))+'</b>'+close+'</div><p class="cc-hint">'+esc(T("Each location has its own tariff and optional charger sensor. Saved sessions keep their price."))+'</p><datalist id="cc-sensors">'+sensorOptions+'</datalist><div class="cc-profiles">'+profiles+'</div><div class="cc-actions"><button class="cc-button" data-cc="add">'+esc(T("Add location"))+'</button></div>'+message+'</form>'+this.repriceOffers();
    } else {
      const g=this.model.chg.find(g=>String(g.s)===String(this.editor));if(!g){this.editor=null;return;}const r=this.record(g),p=r?.profile,result=this.result(g);
      const locations=this.data.profiles.map(x=>{
        const rate=x.free?T("Free"):cn(x.price)!==null?this.rate(x.price):T("Price not set");
        return '<option value="'+esc(x.id)+'"'+(x.id===p?.id?" selected":"")+">"+esc(profileName(x)+" · "+rate)+"</option>";
      }).join("")+'<option value="__manual__"'+(p?.id==="manual"?" selected":"")+'>'+esc(T("Manual charge (no profile)"))+"</option>";
      const advanced=this.field(this.unit()+"/kWh","price",p?.price,"number")+'<label class="cc-check"><input name="free" type="checkbox" role="switch" class="sw"'+(p?.free?" checked":"")+">"+esc(T("Free charging"))+"</label>"+this.field(T("Receipt energy (kWh), optional"),"energy",r?.energy,"number")+this.field(T("Total paid ({0}), optional",this.unit()),"total",r?.total,"number");
      this.editorNode.innerHTML='<form data-cc-form="session"><div class="cc-editor-head"><b>'+esc(T("Charging location"))+" · "+esc(this.ctx.fmt.hm(g.s))+"</b>"+close+'</div><label class="cc-field cc-location">'+esc(T("Location"))+'<select name="profile"><option value="">'+esc(T("Choose location"))+"</option>"+locations+'</select></label><p class="cc-hint">'+esc(T("The saved location profile supplies the price or free charging."))+'</p><details class="cc-advanced"'+(p?.id==="manual"?" open":"")+'><summary>'+esc(T("Receipt or manual correction"))+'</summary><div class="cc-grid">'+advanced+'</div><p class="cc-hint">'+esc(T("Enter {0}/kWh and kWh, or only the total paid. The total wins if both are entered.",this.unit()))+'</p></details><div class="cc-actions"><button class="cc-button" data-cc="cancel">'+esc(T("Cancel changes"))+'</button><button class="cc-button primary" data-cc="save-session">'+esc(T("Save location"))+"</button></div>"+message+"</form>";
    }
    if(this.editor!=='profiles'&&this.profileRemoved(this.record(this.model.chg.find(g=>String(g.s)===String(this.editor)))?.profile)){const notice=document.createElement('p');notice.className='cc-info cc-removed-profile';notice.setAttribute('role','note');notice.textContent=T("This profile was removed. Location and cost are kept. Pick another profile to reassign it.");this.editorNode.querySelector('.cc-location').after(notice);}
    this.editorNode.querySelectorAll('.cc-location-details').forEach(details=>details.addEventListener('toggle',()=>{
      if(details.open)this.editorNode.querySelectorAll('.cc-location-details').forEach(other=>{if(other!==details)other.open=false;});
    }));
    this.editorNode.querySelector("form")?.addEventListener("submit",e=>e.preventDefault());
    this.editorNode.querySelectorAll(".cc-profile").forEach(group=>this.bindEntityPicker(group));
    window.__DEEPAL_COMPANION_UI?.enhanceChoices(this.editorNode,this.card._hass);
    this.bindProfileNames();
    this.editorNode.querySelectorAll('.cc-location-details>summary').forEach(summary=>{
      const grip=document.createElement('button');grip.type='button';grip.className='cc-grip';grip.textContent='⠿';grip.setAttribute('aria-label',T('Reorder'));grip.style.cssText='touch-action:none;cursor:grab;padding:6px;border:0;background:transparent;color:inherit;flex:none';grip.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
      grip.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key)||this.saving)return;e.preventDefault();const row=summary.parentElement,rows=[...row.parentElement.children],from=rows.indexOf(row),to=from+(e.key==='ArrowUp'?-1:1);if(to<0||to>=rows.length)return;this.data.profiles=this.collectProfiles(false);const [profile]=this.data.profiles.splice(from,1);this.data.profiles.splice(to,0,profile);this.renderEditor();this.editorNode.querySelectorAll('.cc-grip')[to]?.focus();this.scheduleProfileSave();});summary.prepend(grip);
    });
    this.formBaseline=this.formState();this.updateDirty();
  }
  manualTotal(form){
    if(!form?.elements.total||cn(form.elements.total.value)===null)return;
    const profile=form.elements.profile;if(profile.value!=='__manual__')form.elements.price.value='';
    profile.value='__manual__';if(profile._compPicker)profile._compPicker.value='__manual__';form.elements.free.checked=false;
    form.querySelector('.cc-advanced').open=true;
  }
  bindProfileNames(){
    const names=[['IONITY','Europe'],['Tesla Supercharger','Europe'],['Atlante','Spain · Italy'],['Zunder','Spain'],['Iberdrola | bp pulse','Spain'],['Repsol','Spain'],['Wenea','Spain'],['Plenitude On the Road','Italy','Be Charge'],['Ewiva','Italy'],['Free To X','Italy'],['A2A E-moving','Italy'],['PPC blue','Greece',T("PPC blue (Greek name)")],['incharge','Greece','nrg'],['EKO Charge & Go','Greece','ElpeFuture'],['Blink Charging','Greece'],['EV Loader','Greece'],['Electrip','Greece']];
    for(const input of this.editorNode.querySelectorAll('.cc-profile input[name=name]')){
      const field=input.closest('label');field.classList.add('cc-name-field');input.autocomplete='off';input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');
      const list=document.createElement('div');list.className='cc-name-options';list.hidden=true;list.setAttribute('role','listbox');list.id='cc-network-'+input.closest('.cc-profile').dataset.index;input.setAttribute('aria-controls',list.id);field.append(list);let active=-1;
      const close=()=>{list.hidden=true;active=-1;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');};
      const choose=name=>{input.value=name;close();input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));close();};
      const show=()=>{const q=input.value.trim().toLocaleLowerCase();const matches=names.filter(n=>n.join(' ').toLocaleLowerCase().includes(q)).slice(0,6);list.replaceChildren();active=-1;for(const [i,item]of matches.entries()){const option=document.createElement('button');option.type='button';option.id=list.id+'-'+i;option.setAttribute('role','option');option.setAttribute('aria-selected','false');option.textContent=item[0]+' · '+item[1];option.addEventListener('pointerdown',e=>e.preventDefault());option.addEventListener('click',()=>choose(item[0]));list.append(option);}list.hidden=!matches.length;input.setAttribute('aria-expanded',String(!!matches.length));input.removeAttribute('aria-activedescendant');};
      input.addEventListener('focus',show);input.addEventListener('input',show);input.addEventListener('blur',close);
      input.addEventListener('keydown',e=>{if(e.key==='Escape'){close();return;}if(e.key==='Enter'&&!list.hidden&&active>=0){e.preventDefault();choose(list.children[active].textContent.split(' · ')[0]);return;}if(!['ArrowDown','ArrowUp'].includes(e.key))return;e.preventDefault();if(list.hidden)show();const count=list.children.length;if(!count)return;active=(active+(e.key==='ArrowDown'?1:-1)+count)%count;[...list.children].forEach((n,i)=>n.setAttribute('aria-selected',String(i===active)));input.setAttribute('aria-activedescendant',list.children[active].id);list.children[active].scrollIntoView({block:'nearest'});});
    }
  }
  selectLocation(form) {
    const id=form.elements.profile.value,old=this.record(this.model.chg.find(g=>String(g.s)===String(this.editor)));
    if(id==="__manual__"){
      form.elements.price.value=old?.profile?.id==="manual"?old.profile.price??"":"";
      form.elements.free.checked=old?.profile?.id==="manual"?!!old.profile.free:false;
      form.querySelector(".cc-advanced").open=true;return;
    }
    const p=this.data.profiles.find(p=>p.id===id);if(!p)return;
    form.elements.price.value=p.price??"";form.elements.free.checked=!!p.free;
    if(form.elements.total&&p.id!==old?.profile?.id)form.elements.total.value="";
  }
  collectProfiles(validate=true) {
    return [...this.editorNode.querySelectorAll(".cc-profile")].map(group=>{
      const old=this.data.profiles[Number(group.dataset.index)],get=n=>group.querySelector('[name="'+n+'"]'),source=get("source").value,entity=get("entity").value.trim(),efficiency=cn(get("efficiency").value)??90;
      if(validate&&!(efficiency>=1&&efficiency<=100))throw Error(T("Efficiency must be between 1 and 100%."));
      if(validate&&!get("free").checked&&source!=="battery"){const unit=this.card._hass.states?.[entity]?.attributes?.unit_of_measurement;if(!(source==="power"?["W","kW"]:["Wh","kWh"]).includes(unit))throw Error(T("Select W/kW for power or Wh/kWh for energy."));}
      return {...old,name:get("name").value.trim().slice(0,60),price:cn(get("price").value),free:get("free").checked,default:get("default").checked,source,entity,efficiency};
    });
  }
  async click(e) {
    const button=e.target.closest("[data-cc]");if(!button)return;e.preventDefault();e.stopPropagation();const action=button.dataset.cc;
    /* closing never waits behind the click guard: it first lets the save in flight finish and sends newer edits (closeEditor) */
    if(action==="close"||(action==="profiles"&&this.editor==="profiles")||(action==="session"&&this.editor!==null&&String(this.editor)===String(button.dataset.start))){await this.closeEditor();return;}
    if(this.saving)return;
    if(action==='remove-profile'){
      const group=button.closest('.cc-profile');if(group.querySelector('.cc-delete-confirm'))return;
      const notice=document.createElement('div');notice.className='cc-delete-confirm';notice.setAttribute('role','group');notice.setAttribute('aria-label','Confirm profile deletion');
      notice.innerHTML='<p>'+esc(T("Delete this charging profile? Existing charging sessions and saved costs will be kept."))+'</p><button type="button" class="cc-button" data-cc="remove-cancel">'+esc(T("Cancel"))+'</button> <button type="button" class="cc-button danger" data-cc="remove-confirm">'+esc(T("Delete charging profile"))+'</button>';group.append(notice);notice.querySelector('button').focus();return;
    }
    if(action==='remove-cancel'){button.closest('.cc-delete-confirm').remove();return;}
    if(action==='reprice'){
      const box=button.closest('.cc-reprice'),p=this.data.profiles.find(x=>x.id===box?.dataset.profile),since=this.repriceSince(box);if(!p||!Number.isFinite(since))return;
      const count=this.repriceList(p,since).length;box.querySelector('.cc-reprice-confirm')?.remove();
      const confirm=document.createElement('div');confirm.className='cc-reprice-confirm';confirm.setAttribute('role','group');
      confirm.innerHTML='<p>'+esc(count?T("Update {0} past charges to the current price? Charges with a total paid keep it.",count):T("No past charges to update from this date."))+'</p><div class="cc-actions"><button type="button" class="cc-button" data-cc="reprice-cancel">'+esc(T("Cancel"))+'</button>'+(count?'<button type="button" class="cc-button primary" data-cc="reprice-confirm">'+esc(T("Confirm"))+'</button>':'')+'</div>';
      box.append(confirm);confirm.querySelector('button:last-child').focus();return;
    }
    if(action==='reprice-cancel'){button.closest('.cc-reprice-confirm')?.remove();return;}
    if(action==='reprice-confirm'){
      if(this.autoTimer)await this.autoSaveProfiles();
      const box=button.closest('.cc-reprice'),id=box?.dataset.profile,p=this.data.profiles.find(x=>x.id===id),since=this.repriceSince(box);if(!p||!Number.isFinite(since))return;
      this.saving=true;box.querySelectorAll('button,input').forEach(node=>node.disabled=true);
      try{
        const result=await this.card._hass.companionRequest('costs_reprice',{profile_id:id,since,expected_profile:p});
        this.repriceIds.delete(id);await this.load();this.message=T("Updated {0} past charges.",result?.updated||0);
        if(this.model)await this.refreshShown();else this.renderEditor();
      }catch(error){this.message=tError(error.message||String(error));this.renderEditor();}
      finally{this.saving=false;}
      return;
    }
    if(action==='remove-confirm'){
      const index=Number(button.closest('.cc-profile').dataset.index);this.data.profiles=this.collectProfiles(false);this.data.profiles.splice(index,1);
      this.message=T("Profile removed. Existing charges and saved costs are kept.");this.renderEditor();this.autoSaveProfiles();return;
    }
    if(action==='curve'){

      if(this.dirty){this.message='Save or cancel your changes first.';this.renderEditor();return;}
      const g=this.model?.chg.find(row=>String(row.s)===button.dataset.start);if(!g)return;
      button.disabled=true;
      try{
        const module=await import('/deepal_companion/frontend/charging-curve.js?v=2.1.0&rev=20261208-04');if(!this.host.isConnected)return;
        this.curveDialog?.remove();
        this.curveDialog=module.openCurveDialog(this.host.getRootNode(),this.card._hass,async()=>{
          if(g.id&&!String(g.id).startsWith('recorder_')){const data=await this.card._hass.companionRequest('session_curve',{session_id:g.id});return {...data,mode:data.mode||(typeof g.dc==='boolean'?(g.dc?'DC':'AC'):null)};}
          const series=EN.captureChargingCurve(this.model.curveRaw||{},g);
          return {start:g.s,end:g.e,mode:typeof g.dc==='boolean'?(g.dc?'DC':'AC'):null,series:Object.fromEntries(Object.entries(series).map(([key,rows])=>[key,rows.map(([t,value])=>({lu:t/1000,s:value}))]))};
        },this.card._c);
      }catch(error){this.message=tError(error.message);this.renderEditor();}finally{button.disabled=false;}return;
    }
    if((action==="profiles"&&this.editor==="profiles")||(action==="session"&&this.editor!==null&&String(this.editor)===String(button.dataset.start))){ /* the same opener again closes what it opened, like the close button */
      await this.closeEditor();return;
    }
    if(action==="profiles"||action==="session"){this.editor=action==="profiles"?"profiles":button.dataset.start;this.message="";this.dirty=false;const anchor=action==="session"?(button.closest('.cc-session-row')||button):this.host.querySelector(".cc-summary");if(anchor)anchor.after(this.editorNode);this.renderEditor();return;}
    if(action==="cancel"){this.cancelChanges();return;}
    if(action==="close"){await this.closeEditor();return;}
    if(this.saving)return;
    button.disabled=true;
    try {
      if((action==="save-profiles"||action==="save-session")&&!this.editorNode.querySelector("form").reportValidity())return;
      if(action==="add"){this.data.profiles=this.collectProfiles();if(this.data.profiles.length>=12)throw Error("Maximum 12 locations.");this.data.profiles.push({id:"place_"+Date.now(),name:T("New location"),price:null,free:false,source:"battery",entity:"",efficiency:90});this.dirty=true;this.renderEditor();this.scheduleProfileSave();return;}
      if(action==="save-profiles"){const previousProfiles=this.data.profiles;this.data.profiles=this.collectProfiles();this.noteRepriced(previousProfiles,this.data.profiles);}
      if(action==="save-session"){
        this.manualTotal(this.editorNode.querySelector("form"));
        const form=this.editorNode.querySelector("form"),g=this.model.chg.find(g=>String(g.s)===String(this.editor)),id=form.elements.profile.value,p=id==="__manual__"?{id:"manual",name:"",price:null,free:false,source:"battery",entity:"",efficiency:90}:this.data.profiles.find(p=>p.id===id);
        if(!p||!g)throw Error(T("Choose a location first."));
        if(id==="__manual__"&&!form.elements.free.checked&&cn(form.elements.price.value)===null&&cn(form.elements.total.value)===null)throw Error(T("Enter a price per kWh or a total paid."));
        const previous=this.record(g),{default:_suggested,...snapshot}=id==="__manual__"&&previous?.profile?.id==="manual"?previous.profile:p; /* the profile as it is now (a manual charge keeps its own); price and free come from the form; never the suggestion flag */
        if(form.elements.free.checked&&cn(form.elements.total.value)>0)throw Error(T("Leave Total paid empty for a free session."));
        this.data.sessions[String(Math.round(g.s/1000))]={start:g.s,capacity:previous?.capacity||this.ctx.cap,profile:{...snapshot,price:cn(form.elements.price.value),free:form.elements.free.checked},energy:cn(form.elements.energy.value),total:cn(form.elements.total.value)};
      }
      this.saving=true;this.editorNode.querySelectorAll("[data-cc]").forEach(node=>node.disabled=true);
      await this.save();this.dirty=false;await this.refreshShown();
    } catch(error){this.message=tError(error.message);const status=this.editorNode.querySelector('[role="status"]');if(status){status.hidden=false;status.textContent=this.message;}}
    finally{this.saving=false;button.disabled=false;this.editorNode.querySelectorAll("[data-cc]").forEach(node=>node.disabled=false);}
  }
}

EN.ChargingCosts = ChargingCosts;
EN.styles = PCSS;
const LOAD = () => K.loaderHtml("bolt");
function renderEnergyGraph(m,ctx){
  m={...m,batt:chartSeries(m.batt),fuel:chartSeries(m.fuel)};
  const nl=ctx.fmt?.numberLocale||ctx.lang,f=(n)=>new Intl.NumberFormat(nl,{maximumFractionDigits:1}).format(n),fu=m.fuel.length>0&&ctx.hasFuel;
  const W=Math.max(300,Math.min(1440,Number(ctx.chartWidth)||340)),H=W>700?300:W>420?245:215,L=36,R=12,top=26,ph=H-82,bottom=top+ph,track=bottom+17,pw=W-L-R;
  const t0=ctx.zoomRange?.start??m.t0,span=(ctx.zoomRange?.end??energyDayStart(m.nDays,m.timezone,m.t0))-t0,tEnd=Math.min(m.now,t0+span),X=t=>L+(Math.min(Math.max(t,t0),t0+span)-t0)/span*pw;
  /* BF-22F: the Y axis. Auto (default) fits what the visible series draw inside the visible window (including a level
     carried in from before it), with a small margin and readable ticks, clamped to 0-100 %; Full range is always 0-100 %. Hidden series do not count.
     It is worked out once per render (period, series or zoom change), never on a pointer move. */
  const hidden=ctx.hidden||{},showB=!hidden.batt,showF=fu&&!hidden.fuel,yMode=ctx.yMode==="full"?"full":"auto";
  const inWindow=series=>{const out=[];let before=null;for(const p of series){if(!Number.isFinite(p[1]))continue;if(p[0]<t0){before=p;continue;}if(p[0]>tEnd)break;out.push(p);}return {samples:out,before};};
  const bw=inWindow(m.batt),fw=fu?inWindow(m.fuel):{samples:[],before:null};
  const drawn=series=>tEnd<t0?[]:ramped(series,t0,tEnd).map(p=>p[1]);
  const axisValues=[...(showB?drawn(m.batt):[]),...(showF?drawn(m.fuel):[])];
  const axis=energyAxis(axisValues,yMode),ymin=axis.min,ymax=axis.max,Y=v=>top+(ymax-Math.min(ymax,Math.max(ymin,v)))/(ymax-ymin)*ph;
  const ticks=Math.max(3,Math.min(10,Math.floor(pw/85))),every=Math.max(1,Math.ceil(span/86400000/ticks));
  const uid="en"+Math.random().toString(36).slice(2,8);
  let svg=`<svg class="en-ch" tabindex="0" data-t0="${t0}" data-span="${span}" data-ymin="${ymin}" data-ymax="${ymax}" data-axis="${yMode}" data-width="${W}" data-left="${L}" data-right="${R}" data-top="${top}" data-height="${ph}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T(fu ? 'Battery and petrol history' : 'Battery history'))}"><defs><linearGradient id="${uid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${CL_LINE}" stop-opacity=".2"/><stop offset="1" stop-color="${CL_LINE}" stop-opacity="0"/></linearGradient></defs>`;
  for(const level of axis.ticks)svg+=`<line class="en-yt" x1="${L}" x2="${W-R}" y1="${Y(level)}" y2="${Y(level)}" stroke="currentColor" stroke-opacity=".13" stroke-dasharray="3 5"/><text x="${L-8}" y="${Y(level)+4}" text-anchor="end" style="font-size:10px">${level}%</text>`;
  m.days.filter(day=>span>=2*86400000&&day.t>=t0&&day.t<t0+span).forEach((day,index)=>{if(index%every===0){const x=X(day.t);svg+=`<line x1="${x}" x2="${x}" y1="${top}" y2="${bottom}" stroke="currentColor" stroke-opacity=".045"/><text x="${Math.min(W-R-20,Math.max(L+18,x))}" y="${H-3}" text-anchor="middle" style="font-size:10px">${esc(ctx.fmt.dm(day.t))}</text>`;}});
  if(span<2*86400000)for(let i=0;i<5;i++){const t=t0+span*i/4;svg+=`<text x="${Math.max(L+16,Math.min(W-R-16,X(t)))}" y="${H-3}" text-anchor="middle" style="font-size:10px">${esc(ctx.fmt.hm(t))}</text>`;}
  if(tEnd<t0+span-60000)svg+=`<rect x="${X(tEnd)}" y="${top}" width="${Math.max(0,W-R-X(tEnd))}" height="${ph}" fill="currentColor" opacity=".025"/>`;
  /* BF-22H: charging bands. The kWh above a band is the battery side worked out from the battery level and the capacity
     setting (an estimate, so it carries ≈); the charger-side energy of a charge is on its session card. */
  const labels=[],span_=(a,b)=>ctx.fmt.hm(a)+"–"+ctx.fmt.hm(b);
  m.chg.filter(g=>g.e>t0&&g.s<t0+span).forEach(g=>{const x=X(g.s),width=Math.max(2,X(g.e)-x),kind=typeof g.dc==="boolean"?(g.dc?"DC":"AC"):"",what=[T("Charging"),kind,span_(g.s,g.live?m.now:g.e),g.kwh>0?"≈ "+f(g.kwh)+" kWh "+T("added to the battery (from the battery level)"):""].filter(Boolean).join(" · ");svg+=`<rect class="en-band" x="${x}" y="${top}" width="${width}" height="${ph}" rx="2" fill="${CL_OK}" opacity=".1"><title>${esc(what)}</title></rect>`;if(g.kwh>0){const text="≈"+f(g.kwh),half=text.length*3+4;labels.push({x:Math.min(W-R-half,Math.max(L+half,(X(g.s)+X(g.e))/2)),text,half,value:g.kwh});}});
  const kept=[];for(const label of labels.sort((a,b)=>b.value-a.value)){if(!kept.some(other=>Math.abs(other.x-label.x)<other.half+label.half+8))kept.push(label);}
  for(const label of kept)svg+=`<text class="en-kwh" x="${label.x}" y="15" text-anchor="middle" style="fill:${CL_OK};font-size:10px;font-weight:600">${esc(label.text)}</text>`;
  /* one point per sample (a sample only moves the x by at least 0.01 px, so no low or high is dropped) */
  const curve=series=>{if(tEnd<t0)return [];const points=[];for(const [t,value]of ramped(series,t0,tEnd)){const x=X(t);if(!points.length||x>points[points.length-1][0]+.01)points.push([x,Y(value)]);}return points;};
  const edge=[];
  const battery=showB?curve(m.batt):[];
  if(battery.length>1){const path=mono(battery),last=battery[battery.length-1];svg+=`<path class="en-batt-fill" d="${path} L${last[0]} ${bottom} L${battery[0][0]} ${bottom} Z" fill="url(#${uid})"/><path class="en-batt" d="${path}" fill="none" stroke="${CL_LINE}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${CL_LINE}" stroke="var(--ds-card,#1b1f27)" stroke-width="2"/>`;const v=at(m.batt,tEnd);if(Number.isFinite(v))edge.push({y:last[1],x:last[0],text:f(v)+"%",color:CL_LINE});}
  if(showF){const petrol=curve(m.fuel);if(petrol.length>1){const last=petrol[petrol.length-1];svg+=`<path class="en-fuel" d="${mono(petrol)}" fill="none" stroke="${CL_FUEL}" stroke-width="2" stroke-dasharray="6 5" stroke-linejoin="round" stroke-linecap="round"/>`;const v=at(m.fuel,tEnd);if(Number.isFinite(v))edge.push({y:last[1],x:last[0],text:f(v)+"%",color:CL_FUEL});}}
  /* BF-22J: the latest value of each visible line at its right end, pushed apart when the two would overlap */
  edge.sort((a,b)=>a.y-b.y);for(let i=1;i<edge.length;i++)if(edge[i].y-edge[i-1].y<13)edge[i].y=edge[i-1].y+13;
  for(const e of edge){const right=e.x>W-R-34;svg+=`<text class="en-edge" x="${right?e.x-8:e.x+8}" y="${Math.min(bottom-2,Math.max(top+10,e.y-7))}" text-anchor="${right?"end":"start"}" style="fill:${e.color};font-size:11px;font-weight:700">${esc(e.text)}</text>`;}
  /* BF-22I: the activity timeline, thicker, each block names what it was and when */
  svg+=`<rect x="${L}" y="${track}" width="${pw}" height="10" rx="5" fill="var(--energy-parked)" opacity=".35"><title>${esc(T("Parked"))}</title></rect>`;
  for(const [list,color]of [[m.drv,null],[m.chg,CL_OK]])for(const g of list.filter(g=>g.e>t0&&g.s<t0+span)){const label=color?T("Charging")+(typeof g.dc==="boolean"?" "+(g.dc?"DC":"AC"):""):fu&&g.fuel>0?T("Petrol driving"):T("Driving");svg+=`<rect class="en-seg" x="${X(g.s)}" y="${track}" width="${Math.max(3,X(g.e)-X(g.s))}" height="10" rx="5" fill="${color||(fu&&g.fuel>0?CL_FUEL:CL_DRV)}"><title>${esc(label+" · "+span_(g.s,g.live?m.now:g.e))}</title></rect>`;}
  svg+=`<g class="en-cur" visibility="hidden"><line y1="${top}" y2="${track+10}" stroke="var(--ds-fg)" stroke-opacity=".5" stroke-dasharray="3 4"/><circle r="4" cy="0" fill="${CL_LINE}" stroke="var(--ds-card,#1b1f27)" stroke-width="2"/></g></svg>`;
  return `<div class="energy-chart-block"><div class="en-chead">${energyChartHead(m,ctx,{fu,showB,showF,yMode,t0,tEnd,bw,fw})}</div><div class="en-leg"><span><i style="background:${CL_OK}"></i>${esc(T('Charging'))} (kWh)</span><span><i style="background:${CL_DRV}"></i>${esc(T('Driving'))}</span>${fu?`<span><i style="background:${CL_FUEL}"></i>${esc(T('Petrol driving'))}</span>`:''}<span><i style="background:var(--energy-parked)"></i>${esc(T('Parked'))}</span></div><div class="en-cw">${svg}<div class="en-tip" hidden></div></div><p class="hint" style="margin-top:8px">${window.__DEEPAL_COMPANION_UI.chartTapHint()}</p></div>`;
}
/* BF-22F: a readable axis for 0-100 % values. Auto: the lowest and highest value with a margin of 2 to 4 points (never moved
   to the other side when one side hits 0 or 100), at least 10 points tall, bounds on even numbers so the bottom stays near
   the lowest reading; the ticks are the round values inside those bounds. Full range, or no values: 0-100 in 20s. */
function energyAxis(values,mode){
  const valid=(values||[]).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
  if(mode==="full"||!valid.length)return {min:0,max:100,ticks:[100,80,60,40,20,0],mode:mode==="full"?"full":"auto"};
  const low=Math.min(...valid),high=Math.max(...valid),pad=Math.max(2,Math.min(4,(high-low)*.05));
  let lo=Math.max(0,low-pad),hi=Math.min(100,high+pad);
  if(hi-lo<10){lo=Math.max(0,Math.min(90,(low+high)/2-5));hi=lo+10;}
  const min=Math.floor(lo/2)*2,max=Math.min(100,Math.ceil(hi/2)*2),steps=[2,5,10,20,25];
  const marks=s=>{const out=[];for(let v=Math.floor(max/s)*s;v>=min;v-=s)out.push(v);return out;};
  const step=steps.find(s=>{const n=marks(s).length;return n>=3&&n<=6;})||steps.find(s=>marks(s).length<=7)||25;
  return {min,max,ticks:marks(step),step,mode:"auto"};
}
/* BF-22E/G: the chart head: Low, High and Latest of the battery from the real samples of the visible window (each with its
   time; not the axis bounds), the petrol level for a plug-in hybrid, the series switches and the Auto / 0-100 % axis switch. */
function energyChartHead(m,ctx,o){
  const nl=ctx.fmt?.numberLocale||ctx.lang,f0=n=>new Intl.NumberFormat(nl,{maximumFractionDigits:0}).format(n),when=t=>ctx.fmt.dm(t)+" "+ctx.fmt.hm(t);
  const samples=o.bw.samples,latest=[...m.batt].reverse().find(p=>p[0]<=o.tEnd&&Number.isFinite(p[1]));
  let low=null,high=null;for(const p of samples){if(!low||p[1]<low[1])low=p;if(!high||p[1]>high[1])high=p;}
  const stat=(cls,label,p)=>`<div class="en-stat ${cls}"><small>${esc(T(label))}</small><b>${p?esc(f0(p[1]))+"%":"–"}</b><em>${p?esc(when(p[0])):esc(T("No reading in this range"))}</em></div>`;
  const fuelLatest=o.fu?[...m.fuel].reverse().find(p=>p[0]<=o.tEnd&&Number.isFinite(p[1])):null;
  const sw=(key,label,on,color,dash)=>`<button type="button" class="en-sw" data-enseries="${key}" aria-pressed="${on}"><i style="${dash?`background:repeating-linear-gradient(90deg,${color} 0 5px,transparent 5px 8px)`:`background:${color}`}"></i>${esc(T(label))}</button>`;
  return `<div class="en-stats">${stat("lo","Low",low)}${stat("hi","High",high)}${stat("la","Latest",latest)}${o.fu?stat("fu","Petrol",fuelLatest):""}</div>`
    +`<div class="en-tools"><div class="en-series" role="group" aria-label="${esc(T("Series"))}">${sw("batt","Battery",o.showB,CL_LINE,false)}${o.fu?sw("fuel","Petrol",o.showF,CL_FUEL,true):""}</div>`
    +`<div class="en-axis" role="group" aria-label="${esc(T("Y axis"))}"><button type="button" data-enaxis="auto" aria-pressed="${o.yMode==="auto"}" title="${esc(T("Fit the axis to the visible readings"))}">${esc(T("Auto"))}</button><button type="button" data-enaxis="full" aria-pressed="${o.yMode==="full"}" title="${esc(T("Show 0 to 100 %"))}">0–100%</button></div></div>`;
}

/* Per day list: one card per day, sortable headers (Day · km · Consumption · Charged), today tinted in the theme colour.
   Top tier: day, km, consumption (+ total kWh), charged. Bottom tier: battery start → end, trips and driving time, the charge
   pill (duration; the day's backend charging cost is put in front by ChargingCosts.decorate through data-dx) and, plug-in
   hybrid only, one fuel line (fuel consumed, refuelling the backend recorded that day). No expanding, no petrol column. */
function perDayTable(m, ctx, f, lbl) {
  const { hasFuel, now } = ctx, fmt = ctx.fmt, today = fmt.dayStart(now), yday = fmt.dayStart(now, -1);
  let weekday = () => ""; try { const w = new Intl.DateTimeFormat(ctx.lang, { weekday: "short", ...(fmt.timeZone ? { timeZone: fmt.timeZone } : {}) }); weekday = (t) => w.format(new Date(t)); } catch (_) {}
  const refuels = new Map(), rf = ctx.refuels;
  for (const row of rf?.rows || []) { if (!Number.isFinite(row?.t) || !(row.litres > 0)) continue; const key = dayKey(row.t, m.timezone), x = refuels.get(key) || { litres: 0 }; x.litres += row.litres; refuels.set(key, x); }
  /* the amount paid that day is the backend's sum (refuel_list day_totals); a day it left out (unpriced or mixed currencies) or an older backend: no cost line */
  const paidOn = (t) => { const x = rf?.dayTotals?.[energyDateKey(t, m.timezone)]; return x && Number.isFinite(x.total) && rf.money ? rf.money(x.total, x.currency) : ""; };
  const fu = !!hasFuel, fuelRate = fu && !!m.fuelUsed; /* fuel consumed only when the volume really dropped while driving */
  const per100 = (d) => d.batteryUsed > 0 && d.km >= 1 ? d.batteryUsed / d.km * 100 : null;
  const bat = (d) => batteryPer100 ? per100(d) : (d.batteryUsed > 0 ? d.batteryUsed : null);
  const fuelPer100 = (d) => d.fuel > 0 && d.km >= 1 ? d.fuel / d.km * 100 : null;
  const val = { day: (d) => d.t, km: (d) => d.km > 0 ? d.km : null, chg: (d) => d.n ? (d.kwh > 0 ? d.kwh : 0) : null, bat };
  const sortK = val[daySort.k] ? daySort.k : "day", dir = sortK === daySort.k ? daySort.dir : -1;
  const rows = m.days.filter((d) => d.t <= now).sort((a, b) => { const x = val[sortK](a), y = val[sortK](b); if (x === null && y === null) return b.t - a.t; if (x === null) return 1; if (y === null) return -1; return x === y ? b.t - a.t : (x - y) * dir; });
  const unit = batteryPer100 ? "kWh/100 km" : "kWh";
  const head = (k, label, inner) => { const on = sortK === k, arrow = on ? ico(dir < 0 ? "down" : "up", "en-sa") : ""; return `<span role="columnheader" aria-sort="${on ? (dir < 0 ? "descending" : "ascending") : "none"}"><button type="button" class="en-sh${on ? " on" : ""}" data-ensort="${k}" aria-label="${esc(T("Sort by {0}", label))}" title="${esc(T("Sort by {0}", label))}">${inner}${arrow}</button></span>`; };
  const dash = '<span class="z">–</span>', litresOf = (v) => rf?.fm?.litres ? rf.fm.litres(v) : f(v, 1) + " L";
  const mins = (n) => { n = Math.max(1, Math.round(n)); return n >= 60 ? `${Math.floor(n / 60)}${T("h")} ${n % 60}′` : `${n}′`; };
  let h = `<div class="en-pd" data-sort="${sortK}"><h4>${esc(T("Per day"))}</h4><div class="en-pd-t" role="table" aria-label="${esc(T("Per day"))}"><div class="en-tb h" role="row">`
    + head("day", T("Day"), `<span class="en-dl">${esc(T("Day"))}</span>`)
    + head("km", T("Km"), `<span class="en-hl">km</span>`)
    + head("bat", T("Consumption"), `<span class="en-hl bu">${esc(T("Consumption"))}</span>`)
    + head("chg", T("Charged"), `<span class="en-hl ok" title="${esc(T("Added to battery"))}">${esc(T("Charged"))}</span>`) + `</div>`;
  rows.forEach((d) => {
    const key = fmt.dayStart(d.t), isToday = key === today, wd = key === today || key === yday ? "" : weekday(d.t), b = bat(d), r = refuels.get(d.key);
    const fuelUsed = fuelRate && d.fuel > 0, fuelMark = fu && (fuelUsed || !!r) ? `<i class="en-fdot" role="img" title="${esc(T("Petrol"))}" aria-label="${esc(T("Petrol"))}"></i>` : "";
    const chg = d.n ? `<span class="ok">${d.kwh > 0 ? esc(f(d.kwh, 1)) + " <small>kWh</small>" : "✓"}</span>` : dash;
    const cons = b !== null ? `<span class="en-cn"><b>${esc(f(b, 1))} <small>${esc(unit)}</small></b>${batteryPer100 && d.batteryUsed > 0 ? `<small>${esc(T("{0} kWh total", f(d.batteryUsed, 1)))}</small>` : ""}</span>` : dash;
    h += `<div class="en-tb b${isToday ? " td" : ""}" role="row" data-day="${esc(d.key)}"><span class="d" role="cell"><span class="en-dn">${esc(lbl(d.t))}${fuelMark}</span>${wd ? `<em>${esc(wd)}</em>` : ""}</span><span role="cell" class="${d.km > 0 ? "" : "z"}">${d.km > 0 ? (d.kmEstimated ? "≈ " : "") + esc(f(d.km, d.km < 10 ? 1 : 0)) : "–"}</span><span role="cell" class="bu">${cons}</span><span role="cell" class="en-ch">${chg}</span>`;
    /* bottom tier: battery start → end, trips and driving time, the charge pill (its cost is added by ChargingCosts.decorate through data-dx; a
       missing value is simply left out, never 0) and, on a plug-in hybrid, the fuel line */
    const nextT = (m.days.find((x) => x.t > d.t) || {}).t ?? d.t + 864e5, endT = Math.min(nextT, now);
    const s0 = (m.batt || []).length && m.batt[0][0] <= endT ? at(m.batt || [], d.t) : NaN, s1 = (m.batt || []).length && m.batt[0][0] <= endT ? at(m.batt || [], endT) : NaN;
    const trips = (m.drv || []).filter((g) => dayKey(g.s, m.timezone) === d.key), driveMin = trips.reduce((a, g) => a + Math.max(0, g.e - g.s) / 60e3, 0);
    const dayCharges = (m.chg || []).filter((g) => dayKey(g.s, m.timezone) === d.key);
    /* charging time: the backend's active_ms where it has one (a held live session does not keep growing); else the session length, named "Session duration" */
    const allActive = dayCharges.length > 0 && dayCharges.every((g) => Number.isFinite(g.active_ms));
    const chMin = dayCharges.reduce((a, g) => a + (Number.isFinite(g.active_ms) ? Math.max(0, g.active_ms) : Math.max(0, (g.live ? now : g.e) - g.s)) / 60e3, 0);
    let left = "";
    if (Number.isFinite(s0) && Number.isFinite(s1)) left += `<span class="soc">${esc(f(s0, 0))}% → ${esc(f(s1, 0))}%</span>`;
    if (trips.length) left += `<span>${esc(T(trips.length === 1 ? "{0} trip" : "{0} trips", trips.length))} · ${esc(driveMin >= 59.5 ? T("{0} h {1} min driving", Math.floor(Math.round(driveMin) / 60), Math.round(driveMin) % 60) : T("{0} min driving", Math.max(1, Math.round(driveMin))))}</span>`;
    const dur = chMin > 0 ? mins(chMin) : "";
    const kinds = [...new Set((m.chg || []).filter((g) => dayKey(g.s, m.timezone) === d.key).map((g) => (g.dc ? "DC" : "AC")))];
    const kind = kinds.length > 1 ? "AC + DC" : kinds[0] || "";
    const pill = d.n ? `<span class="en-dx-cost" data-dur="${esc(dur)}" data-dur-kind="${allActive ? "active" : "session"}" title="${esc(allActive ? T("Charging time") : T("Session duration"))}"${dur ? "" : " hidden"}><span aria-hidden="true">${ico("bolt")}</span>${kind ? `<span class="bd">${esc(kind)}</span>` : ""}<b>${esc(dur)}</b></span>` : "";
    /* two lines: the petrol used (drop icon) and the petrol added (pump icon), each with its own details */
    const fline = (icon, parts) => `<span class="en-dxf"><span aria-hidden="true">${ico(icon)}</span><span>${esc(parts.join(" · "))}</span></span>`;
    let fuel = "";
    if (fuelUsed) { const fc = [T("Fuel consumed") + " " + litresOf(d.fuel)], fp = fuelPer100(d); if (fp !== null) fc.push(f(fp, 1) + " L/100 km"); fuel += fline("drop", fc); }
    if (fu && r) { const fa = [T("Fuel added") + " " + litresOf(r.litres)], cost = paidOn(d.t); if (cost) fa.push(T("Refuelling cost") + " " + cost); fuel += fline("fuel", fa); }
    if (left || pill || fuel) h += `<div class="en-dx" role="cell" data-dx="${esc(d.key)}">${left ? `<span class="en-dxm">${left}</span>` : ""}${pill}${fuel}</div>`;
    h += `</div>`;
  });
  const avg = fu ? rf?.average : null, avgText = avg && Number.isFinite(avg.l_per_100km) ? T("≈ {0} L/100 km (average)", f(avg.l_per_100km, 1)) : "";
  h += `</div>${avgText ? `<p class="hint en-fuel-avg" title="${esc(T("Litres bought after the first refuelling, divided by the kilometres driven up to the last one."))}">${esc(avgText)}</p>` : ""}<div class="en-pd-u"><span title="${esc(T("Added to battery"))}">${esc(T("Charged"))} kWh</span><button type="button" class="en-tog" data-entoggle aria-pressed="${batteryPer100}" title="${esc(T("Tap to switch between kWh and kWh/100 km"))}">${ico("battery")}${unit}</button></div></div>`;
  return h;
}
function view(m, ctx) {
  const { lang, cap, st, hasFuel, now } = ctx, nl = ctx.fmt?.numberLocale || lang, f = (n, d) => new Intl.NumberFormat(nl, { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
  const hm = (t) => ctx.fmt.hm(t);
  const wd = (t) => ctx.fmt.dm(t);
  const lbl = (t) => { const key=ctx.fmt.dayStart(t);return key===ctx.fmt.dayStart(now)?T("Today"):key===ctx.fmt.dayStart(now,-1)?T("Yesterday"):wd(t); };
  const v = (id) => { const s = st[id]; return s ? s.state : undefined; };
  const bat = (() => { const x = num(v("batt")), g = m.batt.length ? m.batt[m.batt.length - 1][1] : NaN; return (!Number.isFinite(x) || (x === 0 && g > 5)) && Number.isFinite(g) ? g : x; })(), range = num(v("range")), liveSeg = m.chg.find((g) => g.live);
  const acN = num(v("ac")), dcN = num(v("dc")), curA = Math.max(Number.isFinite(acN) ? acN : 0, Number.isFinite(dcN) ? dcN : 0);
  const chgNow = !!liveSeg || curA > CHG_A, on = v("pow") === "on";
  /* 1. current state */
  let h = "";
  const eta = (() => { const mm = /^(\d+):(\d{2})/.exec(String(v("left") || "")); return mm && Number.isFinite(bat) && bat < 100 ? now + (Number(mm[1]) * 60 + Number(mm[2])) * 60e3 : null; })();
  if (!ctx.cur) { /* another week: only the totals and the chart */ } else if (chgNow) {
    h += `<div class="en-now chg"><div class="en-st"><span class="s">${ico("bolt")}${esc(T("Charging"))}</span><small>${esc(liveSeg && liveSeg.dc ? "DC" : "AC")}${curA > 0 ? ` · ${esc(f(curA, 0))} A` : ""}</small></div>
      <div class="en-big"><b>${Number.isFinite(bat) ? esc(f(bat, 0)) + "%" : "–"}</b>${eta ? `<span>${esc(T("Full at {0}", hm(eta)))}</span>` : ""}</div>
      <div class="en-sub">${liveSeg && Number.isFinite(liveSeg.from) ? esc(T("From {0}% at {1}", f(liveSeg.from, 0), hm(liveSeg.s))) : ""}${liveSeg && liveSeg.kwh ? ` · +${esc(f(liveSeg.kwh, 1))} kWh` : ""}</div></div>`;
  } else {
    const last = m.chg.filter((g) => !g.live).slice(-1)[0];
    h += `<div class="en-now"><div class="en-st"><span class="s">${ico(on ? "engine" : "info")}${esc(on ? T("Vehicle on") : T("Parked"))}</span><small>${Number.isFinite(range) ? esc(f(range, 0)) + " km" : ""}</small></div>
      <div class="en-big"><b>${Number.isFinite(bat) ? esc(f(bat, 0)) + "%" : "–"}</b>${hasFuel && Number.isFinite(num(v("fuel"))) ? `<span>${esc(T("Fuel {0}%", f(num(v("fuel")), 0)))}</span>` : ""}</div>
      <div class="en-sub">${last ? esc(T("Last charge: {0} {1} – {2}, {3}% → {4}%", lbl(last.s), hm(last.s), hm(last.e), f(last.from, 0), f(last.to, 0))) + (last.kwh ? ` · <span class="ok-t" style="color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)))">${esc(f(last.kwh, 1))} kWh</span>` : "") : esc(T("No charge in the period shown."))}</div></div>`;
  }
  { /* totals of the period */
    const km = m.days.reduce((a, d) => a + (d.km > 0 ? d.km : 0), 0), kwh = m.chg.reduce((a, g) => a + (g.kwh > 0 ? g.kwh : 0), 0);
    h += `<div class="en-tot"><div>${esc(T("Driving"))}<b>${esc(f(km, 0))} km</b></div><div>${esc(T("Charged"))}<b class="ok">${kwh > 0 ? esc(f(kwh, 1)) + " kWh" : "–"}</b></div><div>${esc(T("Charges"))}<b>${m.chg.length}</b></div></div>`;
  }
  /* 2. curve */
  h += `<div class="en-nav"></div>`;
  const fu = m.fuelUsed && hasFuel, tEnd=m.now;
  h += renderEnergyGraph(m,ctx);
  /* 3. per day: days/values without data show "–", not 0 */
  h += perDayTable(m, ctx, f, lbl);
  /* 4. charges */
  h += `<div><h4>${esc(T("Charges"))}</h4>`;
  if (!m.chg.length) h += `<p class="hint">${esc(T("No charges in the period shown."))}</p>`;
  m.chg.slice().reverse().forEach((g) => {
    const act = Number.isFinite(g.active_ms), dur = Math.round((act ? g.active_ms : g.e - g.s) / 60e3), dh = dur >= 60 ? `${Math.floor(dur / 60)}${T("h")} ${dur % 60}′` : `${dur}′`;
    const ok = Number.isFinite(g.from) && Number.isFinite(g.to), lo = ok ? Math.min(100, Math.max(0, Math.min(g.from, g.to))) : 0, wd2 = ok ? Math.min(100, Math.max(1, Math.abs(g.to - g.from))) : 0;
    h += `<div class="en-li"><span class="a"><span class="ic">${ico("plug")}</span><span class="mid">${esc(lbl(g.s))} · ${esc(hm(g.s))} – ${esc(g.live ? T("now") : hm(g.e))}<span class="bd">${esc(g.dc ? "DC" : "AC")}</span>${ok ? `<span class="bar"><i style="left:${lo}%;width:${wd2}%"></i></span>` : ""}<small>${ok ? esc(f(g.from, 0)) + " → " + esc(f(g.to, 0)) + "% · " : ""}<span title="${esc(act ? T("Charging time") : T("Session duration"))}">${esc(dh)}</span></small></span></span><span class="b" title="${esc(T("Added to battery"))}">${g.kwh ? esc(f(g.kwh, 1)) + " kWh" : ""}</span></div>`;
  });
  h += `<button type="button" class="en-infotog" data-eninfo aria-expanded="${infoOpen}"><span>${esc(T("How it is calculated"))}</span>${ico(infoOpen ? "chevu" : "chevd")}</button><aside class="en-info"${infoOpen ? "" : " hidden"}><span class="en-info-icon" aria-hidden="true">ⓘ</span><div><p>${esc(T("Battery use: net level drop during drives × {0} kWh capacity.", f(cap, 1)))}</p>${fu ? `<p>${esc(T("Petrol use: fuel drops recorded while driving. Before the litre sensor existed, the fuel level (%) × tank size (51 L unless set) is used."))}</p>` : ""}<p>${esc(T("Charging: battery increase × capacity. All figures are estimates; delayed readings and small top-ups may be missed."))}</p><p>${esc(T("History combines the Home Assistant Recorder with the readings Companion saves itself, so it can go back further than the Recorder keeps."))}</p></div></aside></div>`;

  return h;
}

/* Recover Recorder sessions without fetching the entire Companion session list. */
EN.captureChargingCurve=(raw,session)=>Object.fromEntries([['ac','ac'],['dc','dc'],['battery','batt']].map(([role,key])=>{
  const rows=raw[key]||[],anchor=rows.filter(([t])=>t<=session.s&&t>=session.s-86400000).at(-1),inside=rows.filter(([t])=>t>session.s&&t<=session.e),points=[];
  for(const [t,state]of [...(anchor?[anchor]:[]),...inside]){const n=num(state),value=Number.isFinite(n)&&n>=0?n:null;if(!points.length||points.at(-1)[1]!==value)points.push([t,value]);}
  return [role,points];
}));
EN.importChargeRows=async(hass,rows,checkpoint=false)=>{
  let offset=0,total=0;
  do{let batch=rows.slice(offset,offset+20);while(batch.length>1&&JSON.stringify(batch).length>900000)batch=batch.slice(0,Math.ceil(batch.length/2));
    const end=offset+batch.length,result=await hass.companionRequest('sessions_import',{rows:batch,...(checkpoint?{curve_version:1,sync_complete:end>=rows.length}:{})});total+=result.imported||0;offset=end;
  }while(offset<rows.length);
  return total;
};
EN.syncRecorderCharges=async(card)=>{
  const hass=card._hass,now=Date.now(),cap=card._battKwh?card._battKwh():Number(card._c.battery_kwh)||DEF_KWH;
  const ids={batt:K.resolveId(hass,card._c,ENT.batt),ac:K.resolveId(hass,card._c,ENT.ac),dc:K.resolveId(hass,card._c,ENT.dc)};
  const entities=[...new Set(Object.values(ids))];
  const history=await hass.companionRecorderHistory({type:'history/history_during_period',start_time:new Date(0).toISOString(),end_time:new Date(now).toISOString(),entity_ids:entities,include_start_time_state:false,significant_changes_only:false,minimal_response:true,no_attributes:true});
  const raw={batt:rowsOf(history?.[ids.batt]),ac:rowsOf(history?.[ids.ac]),dc:rowsOf(history?.[ids.dc]),odo:[],pow:[],fuel:[]};
  /* no price is sent: the backend prices every archived charge itself (pricing.calculate) */
  const rows=model(raw,now,cap,now,0,true).chg.filter(g=>!g.live&&!g.gap&&g.to>g.from).map(g=>({...g,capacity:cap,origin:'recorder',curve:EN.captureChargingCurve(raw,g)}));
  const imported=await EN.importChargeRows(hass,rows,true);
  return {imported};
};
/* Preserve recovered completed charges in the independent Companion archive. */
EN.loadChargingSessions=async(card)=>{
  const hass=card._hass,now=Date.now(),cap=card._battKwh?card._battKwh():Number(card._c.battery_kwh)||DEF_KWH;
  const archived=await hass.companionRequest("sessions",{});
  const saved=await hass.companionRequest("costs_get",{}),settings=saved?.value||{},assignments=settings.sessions||{};
  const ids={batt:K.resolveId(hass,card._c,ENT.batt),ac:K.resolveId(hass,card._c,ENT.ac),dc:K.resolveId(hass,card._c,ENT.dc)};
  const entities=[...new Set(Object.values(ids).filter(Boolean))];
  const key=JSON.stringify([card._companion?.vehicle_id,entities,cap]);
  let history,warning="";
  try{
    if(card._recorderCharges?.key===key&&now-card._recorderCharges.at<300000)history=card._recorderCharges.value;
    else{
      history=await hass.companionRecorderHistory({type:"history/history_during_period",start_time:new Date(0).toISOString(),end_time:new Date(now).toISOString(),entity_ids:entities,include_start_time_state:false,significant_changes_only:false,minimal_response:true,no_attributes:true});
      card._recorderCharges={key,at:now,value:history};
    }
  }catch(_){history={};warning=T("HA Recorder history could not be loaded. Only the Companion archive is shown.");}
  const raw={batt:rowsOf(history?.[ids.batt]),ac:rowsOf(history?.[ids.ac]),dc:rowsOf(history?.[ids.dc]),odo:[],pow:[],fuel:[]};
  /* a charge only the Recorder knows has no backend price yet: it is shown "Not priced" until it is archived (never priced here) */
  const recovered=model(raw,now,cap,now,0,true).chg.filter(g=>!archived.some(a=>a.s<=g.e&&a.e>=g.s)).map(g=>{
    const assignment=assignments[String(Math.round(g.s/1000))]||null;
    return {...g,id:"recorder_"+Math.round(g.s/1000),capacity:cap,origin:"recorder",assignment,curve:EN.captureChargingCurve(raw,g)};
  });
  const archiveRow=({assignment:_assignment,...row})=>row; /* the archive takes the charge, not the browser's assignment copy */
  const completed=recovered.filter(row=>!row.live&&!row.gap&&row.to>row.from);
  if(completed.length&&hass.user?.is_admin){
    try{
      await EN.importChargeRows(hass,completed.map(archiveRow));
      const persisted=await hass.companionRequest('sessions',{});
      return {rows:[...recovered.filter(row=>!persisted.some(a=>a.s<=row.e&&a.e>=row.s)),...persisted].sort((a,b)=>a.s-b.s),warning};
    }catch(error){warning=T("Recovered charges couldn’t be archived and still depend on Recorder history: ")+tError(error.message||String(error));}
  }
  return {rows:[...recovered,...archived].sort((a,b)=>a.s-b.s),warning};
};

function renderChargingChart(sessions,lang="en",now=Date.now(),options={}){
  const unit=EN.currencySymbol(options.currency,lang);
  const count=options.period===7?7:30,dateLabel=t=>options.fmt?.date?options.fmt.date(t):"—",shortDate=t=>options.fmt?.dm?options.fmt.dm(t):"—",heading="Charging · "+count+" days";
  
  if(!sessions.some(row=>!row.live&&row.s<=now))return '<section class="cc-charts cc-chart-empty"><div class="cc-chart-heading">'+esc(heading)+'</div><p class="cc-hint">'+esc(T("No completed charging sessions available for this chart yet."))+'</p></section>';
  const zone=options.fmt?.timeZone,days=[];let batteryOnly=false;
  for(let i=count-1;i>=0;i--){const t=energyDayStart(-i,zone,now);days.push({t,energy:0,cost:0,missing:0});}
  const inWindow=[];
  for(const row of sessions){
    if(row.live||row.s>now)continue;
    const t=energyDayStart(0,zone,row.s);const day=days.find(x=>x.t===t);if(day)inWindow.push({row,day});
  }
  /* one basis for the whole chart: the charger side only when the backend has it for every session shown, else the battery side for all of them (never a day that adds the two together); the note under the chart names the basis */
  const chargerBasis=inWindow.length>0&&inWindow.every(({row})=>Number.isFinite(row.pricing?.energy));
  batteryOnly=!chargerBasis;
  for(const {row,day} of inWindow){
    const energy=chargerBasis?row.pricing.energy:row.kwh;
    if(Number.isFinite(energy)&&energy>0)day.energy+=energy;
    if(Number.isFinite(row.pricing?.cost)){day.cost+=row.pricing.cost;if(row.pricing.cost_estimated)day.est=true;}else day.missing++;
  }
  const numLocale=options.fmt?.numberLocale||lang,fmt=new Intl.NumberFormat(numLocale,{maximumFractionDigits:2});
  const chart=(key,label,unit,color)=>{
    const max=Math.max(1,...days.map(d=>d[key])),bars=days.map((d,i)=>{
      const slot=300/count,gap=Math.min(2.5,Math.max(1,slot*.16)),height=d[key]>0?Math.max(3,d[key]/max*80):0,x=30+i*slot+gap/2,y=100-height; /* wide bars with a small gap; a value is never thinner than 3 units */
      return '<rect x="'+x+'" y="'+y+'" width="'+Math.max(3,slot-gap)+'" height="'+height+'" rx="2" fill="'+color+'"><title>'+esc(dateLabel(d.t)+': '+(key==="cost"&&d.est?"≈ ":"")+fmt.format(d[key])+' '+unit)+'</title></rect>'+(key==="cost"&&d.missing?'<circle cx="'+(x+(slot-gap)/2)+'" cy="108" r="2" fill="var(--energy-fuel)"><title>'+esc(T("Unpriced sessions"))+'</title></circle>':"");
    }).join("");
    return '<div class="cc-chart"><b>'+esc(label)+'</b><svg viewBox="0 0 340 133" role="img" tabindex="0" aria-label="'+esc(label)+'"><title>'+esc(label+' · '+count+" days")+'</title><line x1="27" y1="100" x2="331" y2="100" stroke="currentColor" opacity=".2"/><text x="27" y="14" fill="currentColor" font-size="9">'+esc(fmt.format(max)+' '+unit)+'</text>'+bars+'<text x="30" y="128" fill="currentColor" font-size="9">'+esc(shortDate(days[0].t))+'</text><text x="327" y="128" text-anchor="end" fill="currentColor" font-size="9">'+esc(shortDate(now))+'</text></svg></div>';
  };
  return '<section class="cc-charts" data-cc-series="'+esc(JSON.stringify(days))+'" data-cc-lang="'+esc(lang)+'" data-cc-unit="'+esc(unit)+'"><div class="cc-chart-heading">'+esc(heading)+'</div><div class="cc-chart-grid">'+chart("energy",T("Charged energy"),"kWh","var(--energy-charge)")+chart("cost",T("Charging cost"),unit,"var(--energy-charge)")+'</div><div class="cc-chart-tip" role="tooltip" hidden></div><small>'+esc(T("Energy may be estimated. Amber dots mark unpriced sessions; they are left out of the cost bars."))+(batteryOnly?' '+esc(T("When any session has no charger reading, every session counts the energy added to the battery (estimated).")):"")+'</small></section>';
}
EN.renderChargingChart=renderChargingChart;
EN.currencySymbol=(currency,lang="en")=>{try{const code=String(currency||"EUR").toUpperCase();return new Intl.NumberFormat(lang,{style:"currency",currency:code}).formatToParts(0).find(p=>p.type==="currency")?.value||code;}catch(_){return "EUR";}};
EN.bindChargingChart=(host,haFormat=null)=>{
  for(const root of host.querySelectorAll(".cc-charts")){
    if(!root.dataset.ccSeries)continue;
    if(root._ccBound)continue;root._ccBound=true;
    const days=JSON.parse(root.dataset.ccSeries),lang=root.dataset.ccLang||"en",numLocale=haFormat?.numberLocale||lang,format=new Intl.NumberFormat(numLocale,{maximumFractionDigits:2}),tip=root.querySelector(".cc-chart-tip");let index=days.length-1;
    const show=(svg,i)=>{index=Math.max(0,Math.min(days.length-1,i));const day=days[index];if(!day)return;
      tip.textContent=(haFormat?.date?haFormat.date(day.t):"—")+" · "+format.format(day.energy)+" kWh · "+(day.est?"≈ ":"")+format.format(day.cost)+" "+(root.dataset.ccUnit||"")+(day.missing?" · "+day.missing+" "+T("unpriced"):"");tip.hidden=false;
    };
    const point=event=>{const svg=event.target.closest(".cc-chart svg");if(!svg)return;const box=svg.getBoundingClientRect();show(svg,Math.floor(((event.clientX-box.left)/box.width*340-30)/(300/days.length)));};
    root.addEventListener("pointermove",point);root.addEventListener("pointerdown",point);
    root.addEventListener("pointerleave",()=>{tip.hidden=true;});
    root.addEventListener("focusin",event=>{if(event.target.matches("svg"))show(event.target,index);});
    root.addEventListener("focusout",()=>{tip.hidden=true;});
    root.addEventListener("keydown",event=>{if(event.target.matches("svg")&&["ArrowLeft","ArrowRight"].includes(event.key)){event.preventDefault();show(event.target,index+(event.key==="ArrowRight"?1:-1));}});
  }
};

/* The costs tab, one timeline: a month navigator, one month total split Electricity · Fuel, one chart of cost per week
   (charging and refuelling columns together) and one "This month" list of charges and refuellings. Charging profiles stay on the Energy tab.
   Every amount is the backend's: a session's pricing.cost and the refuel_list rows and summary. A missing price is counted
   as unpriced and never as 0; the month total only adds those confirmed amounts. Fuel appears only when the backend
   reports refuelling data (a plug-in hybrid); an electric car sees electricity alone. */
function costTimelineDays(charges,tl,ctx){
  const F=ctx.fmt,next=t=>F?.timeZone?F.dayStart(t,1):new Date(new Date(t).getFullYear(),new Date(t).getMonth(),new Date(t).getDate()+1).getTime();
  const days=[];for(let t=tl.month;Number.isFinite(t)&&t<tl.next&&days.length<32;t=next(t))days.push({t,el:0,fu:0,miss:0,elN:0,fuN:0,elFree:0});
  const at=t=>{for(let i=days.length-1;i>=0;i--)if(t>=days[i].t)return days[i];return null;};
  const s={days,el:0,elPriced:0,elFree:0,elMissing:0,estimated:false,fuel:null,fuelMissing:0,fuelCount:0,foreign:false};
  const cur=c=>String(c||"").toUpperCase(),home=cur(ctx.currency); /* a refuelling saved in another currency is never added to this currency's totals or bars */
  for(const g of charges){
    if(g.live||!(g.s>=tl.month&&g.s<tl.next))continue;
    const day=at(g.s),cost=g.pricing?.cost;
    if(Number.isFinite(cost)){s.el+=cost;s.elPriced++;if(g.pricing.free===true)s.elFree++;if(day){day.el+=cost;day.elN++;if(g.pricing.free===true)day.elFree++;}if(g.pricing.cost_estimated){s.estimated=true;if(day)day.est=true;}}
    else{s.elMissing++;if(day)day.miss++;}
  }
  if(tl.fuel){
    const sum=tl.fuel.summary||{};s.fuelCount=sum.count||0;s.fuelMissing=sum.unpriced_count||0;
    s.fuel=s.fuelCount&&Number.isFinite(sum.cost)?sum.cost:null;
    for(const row of tl.fuel.rows||[]){const other=!!(home&&cur(row.currency)&&cur(row.currency)!==home);if(other)s.foreign=true;const day=at(row.t);if(!day||other)continue;if(Number.isFinite(row.total)){day.fu+=row.total;day.fuN++;}else day.miss++;}
    if(s.foreign)s.fuel=null;
  }
  return s;
}
/* the part that depends on the charging prices: repainted alone after a profile save (the refuelling list keeps its editors) */
function costTimelineTop(charges,tl,ctx){
  const s=costTimelineDays(charges,tl,ctx),fuelFailed=!!tl.fuel?.error,fuelOn=!!tl.fuel&&!fuelFailed,fm=tl.fm,money=tl.money;
  const sameCurrency=!s.foreign; /* per refuelling: row.currency is the currency it was saved in (the list's currency is only today's HA currency) */
  const fuelKnown=fuelOn&&s.fuel!==null,known=s.elPriced>0||fuelKnown,missing=s.elMissing+s.fuelMissing;
  const total=known&&sameCurrency&&!fuelFailed?s.el+(fuelKnown?s.fuel:0):null; /* a failed fuel read: no total and no cost per km, never the electricity alone */
  /* cost per km: the month total above divided by the odometer distance of the month (shown only with a known, fully priced total and at least 1 km: with unpriced items it would be understated; never 0) */
  const km=tl.km,perKm=total!==null&&!missing&&Number.isFinite(km)&&km>=1?'<small class="cct-km">'+esc((s.estimated?"≈ ":"")+money(total/km)+" / km · "+new Intl.NumberFormat(ctx.lang||"en",{maximumFractionDigits:0}).format(km)+" km")+'</small>':"";
  let html='<div class="cct-sum"><div><small>'+esc(T("Total cost"))+'</small><b>'+(total!==null?(s.estimated?"≈ ":"")+esc(money(total)):"—")+'</b>'+perKm+'</div>'+(fuelFailed?'<span class="cct-pend">'+esc(T("Fuel costs could not be loaded."))+'</span>':missing?'<span class="cct-pend">'+esc(T("{0} unpriced",missing))+'</span>':"")+'</div>';
  if(fuelOn&&total>0&&s.el+(fuelKnown?s.fuel:0)>0){const e=Math.round(s.el/(s.el+(fuelKnown?s.fuel:0))*1000)/10;html+='<div class="cct-split" aria-hidden="true"><i class="e" style="width:'+e+'%"></i><i class="f" style="width:'+(100-e)+'%"></i></div>';}
  html+='<div class="cct-lg"><span class="e">'+esc(T("Electricity"))+'<em>'+(s.elPriced?(s.estimated?"≈ ":"")+esc(money(s.el)):"—")+'</em></span>'+(fuelOn?'<span class="f">'+esc(T("Fuel"))+'<em>'+(fuelKnown?esc(fm.money(s.fuel)):"—")+'</em></span>':"")+'</div>';
  const weeks=costTimelineWeeks(s.days),max=Math.max(0,...weeks.map(w=>w.el+w.fu));
  if(!max&&!weeks.some(w=>w.miss))return html+'<p class="cc-hint cct-empty">'+esc(T("No costs recorded this month."))+'</p>';
  /* one wide column per week of the month (1–7, 8–14, 15–21, 22–28, 29–end): electricity below, fuel stacked on top, the week's
     total above; a week with only unpriced items says "—", never 0; a priced part is never thinner than 3 units */
  const n=Math.max(1,weeks.length),L=8,R=332,B=140,slot=(R-L)/n,w=Math.min(56,slot*.62),scale=max?104/max:0,label=T("Cost per week");
  const tall=v=>v>0?Math.max(3,v*scale):0,tz=ctx.fmt?.timeZone,dm=t=>ctx.fmt?.dm?ctx.fmt.dm(t):"";
  const range=(a,b)=>{try{return new Intl.DateTimeFormat(ctx.lang||"en",{day:"numeric",month:"short",...(tz?{timeZone:tz}:{})}).formatRange(new Date(a),new Date(b));}catch(_){return a===b?dm(a):dm(a)+"–"+dm(b);}};
  const day=t=>{try{return new Intl.DateTimeFormat(ctx.lang||"en",{day:"numeric",...(tz?{timeZone:tz}:{})}).format(new Date(t));}catch(_){return "";}},axis=k=>k.t===k.end?day(k.t):day(k.t)+"–"+day(k.end); /* the month is in the navigator above */
  const tip=k=>[range(k.t,k.end),T("Electricity")+" "+(k.elN?(k.elFree===k.elN?T("Free"):(k.est?"≈ ":"")+money(k.el)):"—"),fuelOn?T("Fuel")+" "+(k.fuN?fm.money(k.fu):"—"):"",k.miss?T("{0} unpriced",k.miss):""].filter(Boolean).join(" · ");
  const head=k=>k.elN+k.fuN?(k.elFree===k.elN&&!k.fuN?T("Free"):(k.est?"≈ ":"")+money(k.el+k.fu)):k.miss?"—":"";
  const bars=weeks.map((k,i)=>{
    const x=L+i*slot+(slot-w)/2,cx=(x+w/2).toFixed(1),he=tall(k.el),hf=tall(k.fu),text=head(k),t=tip(k);
    return '<g class="cct-wk" data-cct-week="'+i+'" data-tip="'+esc(t)+'" tabindex="0" role="button" aria-label="'+esc(t)+'"><rect class="hit" x="'+(L+i*slot).toFixed(1)+'" y="0" width="'+slot.toFixed(1)+'" height="'+(B+22)+'" rx="8" fill="transparent"/>'
      +(he>0?'<rect class="e" x="'+x.toFixed(1)+'" y="'+(B-he).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+he.toFixed(1)+'" rx="3"/>':"")
      +(hf>0?'<rect class="f" x="'+x.toFixed(1)+'" y="'+(B-he-hf).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+hf.toFixed(1)+'" rx="3"/>':"")
      +(text?'<text class="tv" x="'+cx+'" y="'+Math.max(10,B-he-hf-6).toFixed(1)+'" text-anchor="middle" font-size="9">'+esc(text)+'</text>':"")
      +(k.miss?'<circle cx="'+cx+'" cy="'+(B+5)+'" r="2"/>':"")
      +'<text x="'+cx+'" y="'+(B+18)+'" text-anchor="middle" fill="currentColor" font-size="9">'+esc(axis(k))+'</text><title>'+esc(t)+'</title></g>';
  }).join("");
  return html+'<section class="cct-chart"><svg viewBox="0 0 340 '+(B+24)+'" role="group" aria-label="'+esc(label)+'"><line x1="'+L+'" y1="'+B+'" x2="'+R+'" y2="'+B+'" stroke="currentColor" opacity=".2"/>'+bars+'</svg><p class="cct-tip" role="status" hidden></p></section>';
}
/* the month's days in weeks of the month: 1–7, 8–14, 15–21, 22–28 and 29 to the end (no fifth week in a 28-day February) */
function costTimelineWeeks(days){
  const weeks=[];for(let i=0;i<days.length;i+=7){const part=days.slice(i,i+7),k={t:part[0].t,end:part[part.length-1].t,el:0,fu:0,miss:0,elN:0,fuN:0,elFree:0};for(const d of part){k.el+=d.el;k.fu+=d.fu;k.miss+=d.miss;k.elN+=d.elN;k.fuN+=d.fuN;k.elFree+=d.elFree;k.est=k.est||!!d.est;}weeks.push(k);}
  return weeks;
}
/* "This month": the month's charges as rows in the refuelling row layout (.fh-row), mixed with the refuellings by date, newest
   first. The cost is the backend's pricing.cost: Free only for a confirmed 0, Not priced when it is missing; never computed here. */
function costTimelineCharges(charges,tl,ctx){
  const F=ctx.fmt,money=tl.money,kwh=new Intl.NumberFormat(ctx.lang||"en",{minimumFractionDigits:1,maximumFractionDigits:1});
  return charges.filter(g=>!g.live&&g.s>=tl.month&&g.s<tl.next).map(g=>{
    const p=g.pricing||{},energy=Number.isFinite(p.energy)?p.energy:Number.isFinite(g.kwh)&&g.kwh>0?g.kwh:null,name=tl.name?.(g)||"";
    const when=(F?.dm?F.dm(g.s):"")+" · "+(F?.hm?F.hm(g.s):""),batteryOnly=!Number.isFinite(p.energy)&&energy!==null,sub=[energy!==null?(batteryOnly?T("{0} kWh added to battery (estimated)",kwh.format(energy)):(p.estimated===false?"":"≈ ")+kwh.format(energy)+" kWh"):"",name].filter(Boolean).join(" · ")||T("Charging");
    const cost=Number.isFinite(p.cost)?p.cost:null,free=p.free===true,waiting=cost===null&&g.origin==="recorder"&&!g.pricing,missingText=waiting?T("Waiting to be archived"):T("Not priced"),tag=(text,free)=>'<span class="fh-mk cct-tag'+(free?' free':'')+'">'+esc(text)+'</span>';
    const value=cost===null?tag(missingText):free?tag(T("Free"),true):'<b>'+(p.cost_estimated?"≈ ":"")+esc(money(cost))+'</b>';
    const said=[when,sub,cost===null?missingText:free?T("Free"):money(cost)].join(", ");
    return {t:g.s,html:'<div class="fh-row cct-c" role="listitem" data-charge="'+esc(String(g.s))+'" tabindex="0" aria-label="'+esc(said)+'"><span class="fh-ic">'+ico("bolt")+'</span><div class="fh-m"><b>'+esc(when)+'</b><small>'+esc(sub)+'</small></div><div class="fh-v">'+value+'</div><span></span></div>'};
  });
}
function costTimelineCount(n){return n===1?T("1 entry"):T("{0} entries",n);}
/* an electric car (no refuelling data): the list holds the charges alone, in the same row layout */
function costTimelineList(items,tl){
  if(!items.length)return "";
  const rows=items.slice().sort((a,b)=>b.t-a.t);
  return (tl.css?'<style>'+tl.css+'</style>':"")+'<section class="fh-fuel cct-list" aria-label="'+esc(T("This month"))+'"><div class="fh-hd"><b>'+esc(T("This month"))+'</b><small>'+esc(costTimelineCount(rows.length))+'</small></div><div class="fh-list" role="list">'+rows.map(r=>r.html).join("")+'</div></section>';
}
function renderCostTimeline(charges,tl,ctx){
  const label=new Intl.DateTimeFormat(ctx.lang,{month:"long",year:"numeric",...(ctx.fmt?.timeZone?{timeZone:ctx.fmt.timeZone}:{})}).format(new Date(tl.month+86400000));
  return '<div class="cct"><div class="cct-nav"><button type="button" class="btn" data-cct-month="'+tl.prev+'" aria-label="'+esc(T("Previous month"))+'">'+ico("chevl")+'</button><b>'+esc(label)+'</b><button type="button" class="btn" data-cct-month="'+tl.next+'" aria-label="'+esc(T("Next month"))+'"'+(tl.next>tl.now?" disabled":"")+'>'+ico("chevr")+'</button></div>'
    +'<div class="cct-top">'+costTimelineTop(charges,tl,ctx)+'</div><div class="cct-fuel">'+(tl.fuel&&!tl.fuel.error?"":costTimelineList(costTimelineCharges(charges,tl,ctx),tl))+'</div></div>';
}
EN.costTimelineTop=costTimelineTop;EN.costTimelineCharges=costTimelineCharges;EN.renderCostTimeline=renderCostTimeline; /* for tests */

EN.panel = (d, card, options = {}) => {
  let stop = false, timer = 0, busy = false, chartObserver=null, lastChart=null, onVisible=()=>{};
  if(card._companion)card._compEnergyHost?.energyCleanup?.();
  let costs;
  d.energyCleanup=()=>{stop=true;clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);chartObserver?.disconnect();costs?.dispose?.();costs?.curveDialog?.remove();}; /* safe to call again */
  if(card._companion)card._compEnergyHost=d;
  costs = options.chartOnly ? {ready:Promise.resolve(),dirty:false,history:async()=>true,decorate:()=>{}} : new ChargingCosts(card, d);
  const get = () => card._hass, S = () => (get() && get().states) || {};
  const ids = () => { const o = {}; for (const [k, key] of Object.entries(ENT)) o[k] = K.resolveId(get(), card._c, key); return o; };
  const body = () => d.querySelector(".en-body");
  const empty = (icon, txt, retry) => { const b = body(); if (!b) return; b.innerHTML = `${options.chartOnly?'<div class="en-nav"></div>':''}<div class="en-empty">${ico(icon)}<span>${esc(txt)}</span>${retry ? `<button class="btn sm" data-retry>${esc(T("Retry"))}</button>` : ""}</div>`;if(options.chartOnly)paintNav(get().locale?.language||"en"); };
  let selT = null,chartRange=null,chartAxis="auto",chartHidden={};
  const repaintChart=(wrapper,m,ctx)=>{const template=document.createElement('template');template.innerHTML=renderEnergyGraph(m,ctx);wrapper.innerHTML=template.content.querySelector('.en-cw').innerHTML;const head=wrapper.closest('.energy-chart-block')?.querySelector('.en-chead'),fresh=template.content.querySelector('.en-chead');if(head&&fresh)head.innerHTML=fresh.innerHTML;bind(m,ctx);};
  /* tap/drag on the chart: vertical line and the values at that moment */
  const bind = (m, ctx) => {
    const b = body(), svg = b && b.querySelector("svg.en-ch"), tip = b && b.querySelector(".en-tip"), cur = svg && svg.querySelector(".en-cur"); if (!svg || !tip || !cur) return;
    const t0 = Number(svg.dataset.t0), span = Number(svg.dataset.span), ymin = Number(svg.dataset.ymin), ymax = Number(svg.dataset.ymax) || 100, VW = Number(svg.dataset.width)||340, left=Number(svg.dataset.left)||10, right=Number(svg.dataset.right)||10, top=Number(svg.dataset.top)||12, ph=Number(svg.dataset.height)||96, plotWidth=VW-left-right, nl=ctx.fmt?.numberLocale||ctx.lang, f0 = (n) => new Intl.NumberFormat(nl, { maximumFractionDigits: 0 }).format(n);
    const fmt = { format: (t) => K.haFmt(get()).wdh(t) };
    const batt = chartSeries(m.batt), fuel = chartSeries(m.fuel); /* the tooltip reads what the lines draw */
    const show = (t) => {
      if(t0>m.now){tip.hidden=true;return;}t = Math.min(m.now,t0+span, Math.max(t0, t)); selT = t;
      const bv = at(batt, t), fv = fuel.length ? at(fuel, t) : NaN, vx = left + (t - t0) / span * plotWidth;
      const chg = m.chg.find((g) => t >= g.s && t <= (g.live ? ctx.now : g.e)), drv = !chg && m.drv.find((g) => t >= g.s && t <= g.e);
      const stx = chg ? [CL_OK, T("Charging") + " " + (chg.dc ? "DC" : "AC")] : drv ? (drv.fuel > 0 ? [CL_FUEL, T("Petrol driving")] : [CL_DRV, T("Driving")]) : ["var(--ds-fg2)", T("Parked")];
      cur.setAttribute("visibility", "visible"); const ln = cur.querySelector("line"), dt = cur.querySelector("circle");
      ln.setAttribute("x1", vx.toFixed(1)); ln.setAttribute("x2", vx.toFixed(1)); dt.setAttribute("cx", vx.toFixed(1));
      if (Number.isFinite(bv) && !(ctx.hidden || {}).batt) { dt.setAttribute("visibility", "visible"); dt.setAttribute("cy", (top + (ymax - Math.min(ymax, Math.max(ymin, bv))) / (ymax - ymin) * ph).toFixed(1)); } else dt.setAttribute("visibility", "hidden");
      tip.hidden = false;
      tip.innerHTML = `<b>${esc(fmt.format(t))}</b><i style="background:${stx[0]}"></i>${esc(stx[1])}<br>${esc(T("Battery"))} ${Number.isFinite(bv) ? esc(f0(bv)) + "%" : "–"}${ctx.hasFuel && Number.isFinite(fv) ? `<br>${esc(T("Petrol"))} ${esc(f0(fv))}%` : ""}`;
      const w = svg.getBoundingClientRect().width || 1, px = vx / VW * w; tip.style.left = px < w / 2 ? "auto" : "6px"; tip.style.right = px < w / 2 ? "6px" : "auto";
    };
    const at_ = (e) => { const r = svg.getBoundingClientRect(); return t0 + ((e.clientX - r.left) / r.width * VW - left) / plotWidth * span; };
    let down = false;
    svg.addEventListener("keydown",e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();show((selT??m.now)+(e.key==="ArrowRight"?1:-1)*span/100);}});
    svg.addEventListener("pointerdown", (e) => { down = true; show(at_(e)); });
    svg.addEventListener("pointermove", (e) => { if (down || e.pointerType === "mouse") show(at_(e)); });
    const up = () => { down = false; }; svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !down) { cur.setAttribute("visibility", "hidden"); tip.hidden = true; selT = null; } });
    const wrapper=svg.parentElement,block=wrapper.closest('.energy-chart-block');
    /* BF-22E/F: series switches and the Auto / 0-100 % axis: one repaint of the head and the plot (the zoom stays) */
    if(block&&!block._enTools){block._enTools=true;block.addEventListener('click',e=>{const axis=e.target.closest('[data-enaxis]'),series=e.target.closest('[data-enseries]');if(!axis&&!series)return;
      const {m:mm,ctx:cc}=lastChart||{m,ctx};if(axis)chartAxis=cc.yMode=axis.dataset.enaxis;else{const key=series.dataset.enseries,next={...(cc.hidden||{})};next[key]=!next[key];const fuelShown=cc.hasFuel&&mm.fuel?.length>0;if(next.batt&&(next.fuel||!fuelShown))return;chartHidden=cc.hidden=next;}
      repaintChart(block.querySelector('.en-cw'),mm,cc);block.querySelector(axis?'[data-enaxis="'+axis.dataset.enaxis+'"]':'[data-enseries="'+series.dataset.enseries+'"]')?.focus({preventScroll:true});});}
    if(!wrapper._dcChartZoom)wrapper._dcChartZoom=window.__DEEPAL_COMPANION_UI.mountChartZoom(wrapper,()=>({start:m.t0,end:energyDayStart(m.nDays,m.timezone,m.t0)}),range=>{chartRange=range;ctx.zoomRange=range;repaintChart(wrapper,m,ctx);},{minSpan:3600000,initial:chartRange,controlsHost:wrapper.parentElement.querySelector('.en-leg')});
    if (selT !== null) show(selT);
  };
  let off = 0, period = 7, reqId = 0, limitT = null;
  let costView=false,lastEnergyModel=null;
  if(options.chartOnly)period=7;
  /* 7-day windows ending today (not Monday–Sunday): always full days; offset -1 = the 7 days before */
  const zone=()=>K.haFmt(get()).timeZone;
  const wkStart = (o,now=Date.now()) => energyDayStart(-(period-1)+o*period,zone(),now);
  const wkEnd = (o,now=Date.now()) => energyDayStart(1+o*period,zone(),now);
  const paintNav = (lang) => {
    const n = d.querySelector(".en-nav"); if (!n) return;
    const now=Date.now(),t0=wkStart(off,now),t1=wkEnd(off,now)-1, fm = { format: (t) => K.haFmt(get()).dm(t) };
    const noPrev = !options.chartOnly && limitT !== null && limitT > t0, days = limitT !== null ? Math.max(1, Math.round((Date.now() - limitT) / 86400000)) : 0;
    const limitNote = days === 1 ? "History starts about 1 day ago." : "History starts about {0} days ago.";
    const pillSnap = window.__DEEPAL_COMPANION_UI?.pillSnap?.(n); n.innerHTML = `<div class="seg" role="group" aria-label="${esc(T("Period"))}"><button data-period="7" data-k="period" class="${period === 7 ? "on" : ""}" aria-pressed="${period === 7}">${esc(T("Weekly"))}</button><button data-period="30" data-k="period" class="${period === 30 ? "on" : ""}" aria-pressed="${period === 30}">${esc(T("Monthly"))}</button></div><div class="en-dates"><button class="btn" data-wk="-1" aria-label="${esc(T("Previous period"))}"${noPrev ? " disabled" : ""}>${ico("chevl")}</button><div class="en-wk"><b>${esc(fm.format(t0))} – ${esc(fm.format(t1))}</b><small>${esc(T(off === 0 ? "Last {0} days" : "{0}-day period", period))}</small></div><button class="btn" data-wk="1" aria-label="${esc(T("Next period"))}"${off >= 0 ? " disabled" : ""}>${ico("chevr")}</button></div>${noPrev ? `<p class="hint en-lim">${esc(T(limitNote, days))}</p>` : ""}`;
    window.__DEEPAL_COMPANION_UI?.pillApply?.(n,pillSnap);

  };
  const startPeriodLoading = () => {
    const b=body();if(!b)return;b.style.minHeight=b.getBoundingClientRect().height+'px';b.classList.add('is-period-loading');b.setAttribute('aria-busy','true');
    b.querySelectorAll('.en-period-loader,.en-load-error').forEach(node=>node.remove());
    const target=b.querySelector('.en-cw')||b,loader=document.createElement('div');loader.className='en-period-loader';loader.setAttribute('role','status');loader.setAttribute('aria-label',T('Loading history'));loader.innerHTML=LOAD();target.append(loader);
  };
  const run = async (first, force) => {
    if (costs.dirty && !stop) costs.missedRun = true; /* redone after the edit is saved or cancelled (costs.resume) */
    if (stop || !get() || costs.dirty || (!force && d.querySelector(".fh-x .fh-edit")) || (busy && !force)) return; /* an open refuelling editor is never replaced by the timed refresh */ busy = true; const my = ++reqId;
    costs.loading = my; costs.missedRun = false;
    try {
      await costs.ready;
      if (!d.isConnected) return; /* a detached sheet (closed card, removed view) sends no history, session or refuelling request */
      const hass = get(), st = S(), id = ids(), real = Date.now(), cfg = card._c || {}, cap = card._battKwh ? card._battKwh() : (Number(cfg.battery_kwh) > 0 ? Number(cfg.battery_kwh) : DEF_KWH);
      if(costView&&hass.companionRequest){
        await costs.load();
        /* one month for charging and refuelling; the month lives in the fuel view state so a refuelling saved in another month follows it */
        const FU=window.__DEEPAL_COMPANION_FUEL,F=K.haFmt(hass),view=FU?.view(card),monthOf=t=>FU?FU.monthStart(F,t):new Date(new Date(t).getFullYear(),new Date(t).getMonth(),1).getTime();
        const month=view?.month&&view.month<=real?view.month:monthOf(real),next=monthOf(month+32*86400000),prev=monthOf(month-86400000);
        const [available,fuel]=await Promise.all([EN.loadChargingSessions(card),FU?.loadMonth?FU.loadMonth(card,month,next):null]);
        if(my!==reqId||stop||!d.isConnected)return; /* a detached sheet sends no odometer request */
        const charges=available.rows;
        /* the month's distance from the odometer (same history source as the Energy tab); a failed or missing read just hides the cost per km */
        let monthKm=null;
        if(st[id.odo]){try{const od=numSeries(rowsOf((await hass.callWS({type:"history/history_during_period",start_time:new Date(month).toISOString(),end_time:new Date(Math.min(next,real)).toISOString(),entity_ids:[id.odo],include_start_time_state:true,significant_changes_only:false,minimal_response:true,no_attributes:true}))?.[id.odo]));
          if(od.length>1){const d=at(od,Math.min(next,real))-at(od,month);if(Number.isFinite(d)&&d>=0)monthKm=d;}}catch(_){monthKm=null;}
          if(my!==reqId||stop)return;}
        const m={chg:charges,days:[],t0:charges.length?charges[0].s:real,now:real};
        const ctx={cap,lang:hass.locale?.language||hass.language||"en",fmt:F,now:real,currency:hass.config?.currency};
        const tl={month,next,prev,now:real,fuel,km:monthKm,fm:fuel&&!fuel.error?FU.fmt(hass,fuel.currency):null,money:v=>costs.money(v),canEdit:hass.user?.is_admin!==false,css:FU?.css||"",
          name:g=>{const r=costs.record(g)||g.assignment;return r?.profile?profileName(r.profile):"";}};
        m.costTimeline={paint:()=>{const top=body()?.querySelector('.cct-top');if(top)top.innerHTML=costTimelineTop(m.chg,tl,ctx);}};
        costs.archiveOnly=true;
        body().innerHTML=renderCostTimeline(charges,tl,ctx);
        if(available.warning){const note=document.createElement("p");note.className="cc-info";note.textContent=available.warning;body().prepend(note);}
        if(fuel&&!fuel.error){ /* plug-in hybrid: one "This month" list, the charges mixed with the refuellings (their editors stay the fuel module's) */
          await FU.mountHistory(body(),card,{data:fuel,host:body().querySelector('.cct-fuel'),merge:{title:T("This month"),rows:costTimelineCharges(charges,tl,ctx),note:costTimelineCount},reload:()=>run(false,true)});
          if(my!==reqId||stop)return;
        }
        costs.decorate(m,ctx);
        return;
      }
      costs.archiveOnly=false;

      const t0 = wkStart(off,real), tEnd = Math.min(real,wkEnd(off,real)), cur = off === 0, lang = (hass.locale && hass.locale.language) || hass.language || "en";
      paintNav(lang);
      if(options.chartOnly)d.dispatchEvent(new CustomEvent('energy-period',{detail:{start:t0,end:tEnd,period},bubbles:true}));
      if (!st[id.batt]) { empty("info", T("Battery sensor not found. Check the prefix in Settings → Vehicle.")); return; }
      const fuelOn = card._hasFuel ? card._hasFuel() : cfg.powertrain !== "ev"; /* an electric car has no fuel data to load or draw */
      const want = ["batt", "ac", "dc", "odo", "pow", "fuel", "volume"].filter((k) => st[id[k]] && (fuelOn || (k !== "fuel" && k !== "volume")));
      let res;
      try {
        res = await hass.callWS({ type: "history/history_during_period", start_time: new Date(t0).toISOString(), end_time: new Date(tEnd).toISOString(), entity_ids: want.map((k) => id[k]), include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true });
      } catch (_) { if (my === reqId){if(!body().querySelector('.en-now'))empty("alert", T("Couldn't load history from Home Assistant."), true);else{const note=document.createElement('p');note.className='en-load-error';note.textContent=T("Couldn't load history from Home Assistant.");body().querySelector('.en-nav')?.after(note);}}return; }
      if (my !== reqId) return;
      const raw = {}; for (const k of ["batt", "ac", "dc", "odo", "pow", "fuel", "volume"]) raw[k] = rowsOf(res && res[id[k]]);
      if(!litreUnit(st[id.volume]?.attributes?.unit_of_measurement))raw.volume=[];
      /* refuelling from the fuel level: litres = level % x tank (the same source and tank setting the backend uses) */
      fuelLitres(raw,cfg);
      /* recorder limit: if the data starts inside the week (or is missing) there is no older history */
      const fr = raw.batt.length ? raw.batt[0][0] : null;
      if (fr === null) { if (limitT === null) limitT = tEnd; } else if (fr > t0 + 5 * 60e3) limitT = limitT === null ? fr : Math.min(limitT, fr);
      paintNav(lang);
      const m = model(raw, tEnd, cap, t0, period, cur, K.haFmt(hass).timeZone);
      if (hass.companionRequest) {
        const archiveRows = await hass.companionRequest("sessions", {
          start_time: new Date(t0).toISOString(), end_time: new Date(tEnd).toISOString()
        }).catch(() => []);
        const archived = archiveRows.filter(g => g.e - g.s >= MIN_CHG);
        // Preserve older Recorder sessions and prefer canonical backend records on overlap.
        m.chg = [
          ...m.chg.filter(g => !archived.some(a => a.s <= g.e && a.e >= g.s)),
          ...archived
        ].sort((a,b)=>a.s-b.s);
        for (const day of m.days) { day.n=0; day.kwh=0; }
        for (const charge of m.chg) {
          const day=m.days.find(d=>d.key===dayKey(charge.s,m.timezone));
          if(day){day.n++;if(charge.kwh>0)day.kwh+=charge.kwh;}
        }
      }
m.curveRaw=raw;
      if (!m.hasData) { empty("info", T("No battery history yet. The Home Assistant recorder must record it.")); return; }
      const ctx = { zoomRange:chartRange,yMode:chartAxis,hidden:chartHidden,chartWidth: Math.round(body()?.clientWidth||340), fmt: K.haFmt(hass), lang, cap, cur, st: Object.fromEntries(Object.keys(ENT).map((k) => [k, st[id[k]]])), hasFuel: fuelOn && !!st[id.fuel], now: real };
      if (!d.isConnected) return; /* detached while the history loaded: no session request */
      const fresh = await costs.history(m);
      if (my !== reqId || stop) return;
      if (fresh === false || costs.dirty) { costs.missedRun = true; return; } /* a save made this read stale, or an edit started: the load is redone (finally / costs.resume) */
      /* the day's refuellings for the Per day fuel column: backend records only (a plug-in hybrid); nothing is sent from a detached sheet */
      if (ctx.hasFuel && !options.chartOnly && d.isConnected) {
        const FU = window.__DEEPAL_COMPANION_FUEL;
        try { const data = FU ? await FU.request(card, "refuel_list", { start_time: t0 / 1000, end_time: tEnd / 1000 }) : null; if (data?.available) ctx.refuels = { average: data.average || null, rows: data.rows || [], dayTotals: data.day_totals && typeof data.day_totals === "object" ? data.day_totals : null, fm: FU.fmt(hass, data.currency), money: (v, c) => FU.fmt(hass, c || data.currency).money(v), currency: data.currency }; } catch (_) { /* an older backend: no refuel tags */ }
        if (my !== reqId || stop) return;
        if (costs.dirty) { costs.missedRun = true; return; }
      }
      ctx.chartWidth=Math.round(body()?.clientWidth||340);
      lastChart={m,ctx};
      if(options.chartOnly){
        const template=document.createElement("template");template.innerHTML=view(m,ctx);
        const chart=template.content.querySelector(".en-cw")?.parentElement;
        if(chart){body().replaceChildren(chart);body().insertAdjacentHTML("afterbegin",'<div class="en-nav"></div>');paintNav(lang);bind(m,ctx);}else empty("info",T("No battery history yet. The Home Assistant recorder must record it."));
        return;
      }
      lastEnergyModel=m;
      body().innerHTML = view(m, ctx); paintNav(lang); bind(m, ctx); costs.decorate(m, ctx);
      if (res?._companion_damaged) { const note = document.createElement("p"); note.className = "en-load-error en-damaged"; note.setAttribute("role", "status"); note.textContent = T("Part of the saved history is damaged and could not be read."); body().prepend(note); }
    } finally { if (costs.loading === my) costs.loading = 0; if (my === reqId){busy = false;const b=body();if(b){b.querySelectorAll('.en-period-loader').forEach(node=>node.remove());b.classList.remove('is-period-loading');b.removeAttribute('aria-busy');b.style.minHeight='';}resizeChart();} if (my === reqId && !stop && d.isConnected) costs.resume?.(); }
  };
  costs.rerun = () => run(false, true); /* a load skipped or made stale by a save is redone once (ChargingCosts.resume) */
  d.classList.add("enpanel");
  d.innerHTML = `<style>${PCSS}</style><div class="en-body"><div class="en-nav"></div>${LOAD()}</div>`;
  infoOpen = false;
  if(get()?.companionRequest&&!options.chartOnly){
    const tabs=document.createElement("div");tabs.className="en-cost-tabs";
    tabs.innerHTML='<button data-en-mode="energy" aria-pressed="true">'+esc(T("Energy"))+'</button><button data-en-mode="costs" aria-pressed="false">'+esc(T("Costs"))+'</button>';
    d.insertBefore(tabs,body());
    if(card._compOpenCosts){card._compOpenCosts=false;costView=true;tabs.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(n.dataset.enMode==="costs")));}
    tabs.addEventListener("click",event=>{
      const button=event.target.closest("[data-en-mode]");if(!button)return;
      if(costs.dirty||(button.dataset.enMode==="costs"&&costs.editor==="profiles"&&(costs.autoTimer||costs.saving))){costs.message=T("Save or close the location editor first.");const status=costs.editorNode?.querySelector("[role=status]");if(status){status.hidden=false;status.textContent=costs.message;}return;}
      costView=button.dataset.enMode==="costs";
      if(costView&&costs.editor==="profiles")costs.editor=null; /* Charging profiles live on the Energy tab only */
      tabs.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(n===button)));
      body().innerHTML=LOAD();run(true,true);
    });
  }
  /* costs tab timeline: month navigator and the tap/keyboard read-out of the cost-per-week chart */
  const cctShow=(g)=>{const tip=g?.closest('.cct-chart')?.querySelector('.cct-tip');if(!tip)return;tip.textContent=g.dataset.tip||'';tip.hidden=!g.dataset.tip;g.closest('svg').querySelectorAll('[data-cct-week]').forEach(n=>n.classList.toggle('on',n===g));};
  d.addEventListener("click",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(week){cctShow(week);return;}
    const button=event.target.closest?.('[data-cct-month]');if(!button||button.disabled||!costView)return;
    if(costs.dirty){const status=d.querySelector(".cc-editor [role=status]");if(status){status.hidden=false;status.textContent=T("Save or close the editor before changing dates.");}return;}
    /* an open refuelling editor or Add form with typed values keeps the month: changing it would drop what was typed */
    if([...d.querySelectorAll(".fh-x .fh-edit input")].some(input=>input.value!==input.defaultValue)){const status=d.querySelector(".fh-x [data-fh-status]");if(status){status.hidden=false;status.setAttribute("role","status");status.textContent=T("Save or close the editor before changing dates.");}return;}
    const view=window.__DEEPAL_COMPANION_FUEL?.view(card);if(view)view.month=Number(button.dataset.cctMonth);
    startPeriodLoading();run(true,true);
  });
  d.addEventListener("keydown",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(!week)return;
    if(event.key==="Enter"||event.key===" "){event.preventDefault();cctShow(week);return;}
    if(!["ArrowLeft","ArrowRight"].includes(event.key))return;event.preventDefault();
    const all=[...week.closest('svg').querySelectorAll('[data-cct-week]')],i=Math.max(0,Math.min(all.length-1,all.indexOf(week)+(event.key==="ArrowRight"?1:-1)));all[i].focus();cctShow(all[i]);
  });
  /* the refuelling editor in the costs tab: a focused field is brought to the middle of the view, again when the on-screen
     keyboard resizes the viewport, so the keyboard never covers it (the room below is the .cct padding in the CSS) */
  const vv=window.visualViewport;let vvFit=null;
  const fit=field=>{if(!field?.isConnected)return;field.scrollIntoView?.({block:"center",behavior:matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});};
  d.addEventListener("focusin",event=>{
    const field=event.target;if(!field.matches?.('.cct .fh-edit input'))return;
    requestAnimationFrame(()=>fit(field));
    if(vv){if(vvFit)vv.removeEventListener("resize",vvFit);vvFit=()=>{vv.removeEventListener("resize",vvFit);vvFit=null;if(field.getRootNode()?.activeElement===field)fit(field);};vv.addEventListener("resize",vvFit);}
  });
  const vvStop=()=>{if(vvFit){vv.removeEventListener("resize",vvFit);vvFit=null;}};
  d.addEventListener("focusout",event=>{if(!event.relatedTarget?.matches?.('.cct .fh-edit input'))vvStop();});
  {const cleanup=d.energyCleanup;d.energyCleanup=()=>{vvStop();cleanup?.();};} /* the sheet's cleanup (energy.js) also drops a waiting keyboard listener */

  d.addEventListener("click", (e) => {
    if (e.target.closest("[data-cc]")) return;
    const sortBtn = e.target.closest("[data-ensort]"), unitBtn = e.target.closest("[data-entoggle]");
    if (sortBtn || unitBtn) {
      if (unitBtn) batteryPer100 = !batteryPer100;
      else { const k = sortBtn.dataset.ensort; daySort = daySort.k === k ? { k, dir: -daySort.dir } : { k, dir: -1 }; }
      if (lastChart) {
        const {m,ctx}=lastChart;
        // Re-rendering the body resets scroll positions; keep them where the user was.
        const scrolls=[];for(let n=d;n;n=n.parentElement||n.getRootNode?.().host)if(n.scrollTop)scrolls.push([n,n.scrollTop]);
        const winY=window.scrollY;
        body().innerHTML = view(m, ctx); paintNav(ctx.lang); costs.decorate(m, ctx); bind(m, ctx);
        for(const [n,y] of scrolls)n.scrollTop=y;window.scrollTo(0,winY);
        (unitBtn ? d.querySelector("[data-entoggle]") : [...d.querySelectorAll("[data-ensort]")].find((n) => n.dataset.ensort === sortBtn.dataset.ensort))?.focus({preventScroll:true});
      }
      return;
    }
    const tog = e.target.closest("[data-eninfo]");
    if (tog) { infoOpen = !infoOpen; tog.setAttribute("aria-expanded", String(infoOpen)); const box = d.querySelector(".en-info"); if (box) box.hidden = !infoOpen; const ic0 = tog.querySelector(".i"); if (ic0) ic0.outerHTML = ico(infoOpen ? "chevu" : "chevd"); return; }
    const p = e.target.closest("[data-period]");
    if (costs.dirty && e.target.closest("[data-period],[data-wk]")) { const status = d.querySelector(".cc-editor [role=status]"); if (status) status.textContent = T("Save or close the editor before changing dates."); return; }
    if (p && Number(p.dataset.period) !== period) { period = Number(p.dataset.period); off = 0; selT = null;chartRange=null; startPeriodLoading();run(true, true); return; }
    const w = e.target.closest("[data-wk]");
    if (w && !w.disabled) { off = Math.min(0, off + Number(w.dataset.wk)); selT = null;chartRange=null; startPeriodLoading();run(true, true); return; }
    if (e.target.closest("[data-retry]")) { body().innerHTML = '<div class="en-nav"></div>' + LOAD(); run(true, true); }
  });
  run(true);
  const resizeChart=()=>{
    if(stop||busy||!d.isConnected||!lastChart||costs.dirty||!body()?.querySelector('svg.en-ch'))return;
    const width=Math.round(body().clientWidth||340);if(Math.abs(width-lastChart.ctx.chartWidth)<8)return;
    const {m,ctx}=lastChart;ctx.chartWidth=width;
    if(options.chartOnly){const template=document.createElement('template');template.innerHTML=view(m,ctx);const chart=template.content.querySelector('.energy-chart-block');if(chart){body().replaceChildren(chart);body().insertAdjacentHTML("afterbegin",'<div class="en-nav"></div>');paintNav(ctx.lang);}}
    else{body().innerHTML=view(m,ctx);paintNav(ctx.lang);costs.decorate(m,ctx);}
    bind(m,ctx);
  };chartObserver=new ResizeObserver(resizeChart);chartObserver.observe(d);
  /* A hidden browser tab skips the periodic history refresh; the one it missed runs once when the tab is shown again. */
  let missed=false;
  const refresh = () => { if (costView || off === 0) run(false); };
  onVisible=()=>{if(document.hidden||!missed)return;missed=false;if(!stop&&d.isConnected)refresh();};
  document.addEventListener('visibilitychange',onVisible);
  timer = setInterval(() => { if (!d.isConnected) { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange',onVisible); return; } if (document.hidden) { missed = true; return; } refresh(); }, 120000);
};
/* Optional module translations (English source keys) — taken by the card's I18N through addExtra */
EN.lang = {};
EN.ready = false;
EN.init = (ctx) => { K = ctx; EN.ready = true; };
EN.perDayTable = perDayTable; EN.ChargingCosts = ChargingCosts; EN.litreUnit = litreUnit; EN.fuelLitres = fuelLitres; EN.dropZeroGlitch = dropZeroGlitch; EN.energyAxis = energyAxis; EN.chartSeries = chartSeries; /* for tests */ EN.model = model; EN.chargeSegments = chargeSegments; EN.driveSegments = driveSegments; EN.rowsOf = rowsOf;
})();

