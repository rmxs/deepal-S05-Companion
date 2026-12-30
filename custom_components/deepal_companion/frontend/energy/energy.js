/* ───────────────────────── "Energy" sheet (lazy module) ─────────────────────────
 * Loaded ONLY when the user taps the battery tile (dist/energy/energy.js); the card's main file does not contain it.
 * It reads the HA history (history/history_during_period) for battery, AC/DC charging current, odometer and power_status.
 * It writes nothing and sends no commands to the vehicle. Sources: src/energy/*.js — build: scripts/build.sh */
(function () {
"use strict";
const EN = (window.__DEEPAL_COMPANION_ENERGY = window.__DEEPAL_COMPANION_ENERGY || {});
let batteryPer100 = true; /* the per-day consumption column shows kWh/100 km (default) or kWh; the unit button under the table switches it */
let daySort = { k: "day", dir: -1 }; /* Per day order: a column header sorts by it (largest first, again: smallest first); Day switches newest/oldest */
const secOpen = { daily: true, sessions: true, chart: false }; /* the History sections: the day list and the charges are open, the battery chart is folded until asked; a tap is kept while the page is open */
let infoOpen = false; /* the calculation notes at the bottom of the Energy window are folded until the user asks */
let K = null; /* shared card tools: { esc, T, ico, I18N, resolveId } — given by the card in init() */
const fill = (s, a) => String(s).replace(/\{(\d+)\}/g, (m, i) => (a[i] ?? ""));
const T = (s, ...a) => (K ? K.T(s, ...a) : fill(s, a));
const ico = (n, c) => (K ? K.ico(n, c) : "");
const tError = (m) => (K && K.tError ? K.tError(m) : m);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/* ───── Data: history → series → charges, drives, daily figures ───── */
const DAYS_BACK = 5, CHG_A = 0.5, GAP = 15 * 60e3, MIN_CHG = 8 * 60e3, DRV_GAP = 12 * 60e3, DEF_KWH = 18.4;
const RATE_MIN_KM = 5, FUEL_AVG_MIN_KM = 50; /* Per day: no kWh/100 km for a day under 5 km; petrol is shown in litres only, with one L/100 km average for a period of more than 50 km */
/* Every distance here is the sensor's own number. A car that counts miles is only named in miles, and the limits, which are written in km,
   are brought to its unit: `raw.k` = { odo, range } (miles per km of the odometer and of the petrol range; 1 on a km car). */
const KM_UNITS = { miles: false, d: "km", per: "100 km", k: 1, from: () => 1, t: (s, ...a) => T(s, ...a) };
const unitsOf = (hass, state) => K?.haUnits?.(hass, state?.attributes?.unit_of_measurement) || KM_UNITS;
/* A range as the windows show it: in the unit of the odometer. The calculations read the sensor itself. */
const rangeShown = (U, state) => {
  const n = num(state?.state); if (!state || !Number.isFinite(n)) return state;
  return { ...state, state: String(n * U.from(state.attributes?.unit_of_measurement)), attributes: { ...state.attributes, unit_of_measurement: U.d } };
};
const shownStates = (hass, st, id) => { const U = unitsOf(hass, st[id.odo]); return Object.fromEntries(Object.keys(ENT).map((k) => [k, k === "range" || k === "fuelRange" ? rangeShown(U, st[id[k]]) : st[id[k]]])); };
const rawUnits = (hass, st, id) => ({ odo: unitsOf(hass, st[id.odo]).k, range: unitsOf(hass, st[id.fuelRange]).k });
const AUTO_FUEL_RANGE = 940, FUEL_CTX_LOOKBACK_DAYS = [30, 90, 180], FUEL_CTX_TTL_MS = 120000, FUEL_QUANTITY_OUTAGE_MS = 72 * 3600e3, FUEL_LATE_RANGE_MS = 5e3, FUEL_CTX_EDGE_MS = 5 * 60e3, FUEL_CTX_MAX_SPAN_DAYS = 365; /* the archive refuses a longer history request */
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
function driveSegments(powRows, odo, now, k = 1) {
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
  return out.map((d) => ({ s: d.s, e: d.e, km: km(d.s, d.e) })).filter((d) => d.km >= 0.2 * k && d.km < 800 * k);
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
/* Effective fuel settings: reuse fuel_tank_l (20-120 L, else 51 L), fuel_max (0 = AUTO_FUEL_RANGE 940 km) and refuel_source (volume default, level option).
   The setting is kept in km; fullRange and k0 (litres per unit of petrol range) are in the unit of the petrol-range sensor. */
function fuelSettings(cfg, k = 1) {
  cfg = cfg || {};
  const set = num(cfg.fuel_tank_l), tank = set >= 20 && set <= 120 ? set : 51;
  const fm = num(cfg.fuel_max), fullRange = (fm > 0 ? fm : AUTO_FUEL_RANGE) * k;
  const source = cfg.refuel_source === "level" ? "level" : "volume";
  return { tank, fullRange, k0: tank / fullRange, source, volumeQuantum: 1, levelQuantum: tank / 100 };
}
/* When a fuel quantity sensor was explicitly not reporting: [from, until), until = its next number. An unchanged number is
   not an outage: history holds only changes, so a quiet sensor has no rows. */
function fuelOutages(rows) {
  const out = []; let from = NaN;
  for (const [t, v] of rows || []) {
    if (!Number.isFinite(num(v))) { if (!Number.isFinite(from)) from = t; continue; }
    if (Number.isFinite(from)) out.push([from, t]);
    from = NaN;
  }
  if (Number.isFinite(from)) out.push([from, Infinity]);
  return out;
}
/* Litres for Per day and refuelling: the fuel level (%) x tank (the same tank rule as refuel.py tank_litres: the setting, or 51 L when missing or outside 20-120 L) stands in before the first real litre reading, and from that reading on only the real litres are used. With refuel_source "level" everything is derived. volumeJoin marks the first real reading so the model never turns the join into a drop or a refill. */
function fuelLitres(raw, cfg) {
  cfg = cfg || {};
  const s = fuelSettings(cfg, raw.k?.range), tank = s.tank;
  const derived = (raw.fuel || []).map(([t, v]) => [t, num(v)]).filter(([, n]) => Number.isFinite(n) && n >= 0 && n <= 100).map(([t, n]) => [t, n * tank / 100]);
  delete raw.volumeJoin;
  const volumeOutages = fuelOutages(raw.volume);
  /* only real litre readings count as the litre sensor: the history of a week before its first reading holds one "unknown" row */
  raw.volume = (raw.volume || []).filter(([, v]) => Number.isFinite(num(v)));
  const used = s.source === "level" || !raw.volume.length ? "level" : "volume";
  if (s.source === "level" || !raw.volume.length) raw.volume = derived;
  else { const first = raw.volume[0][0]; raw.volume = derived.filter(([t]) => t < first).concat(raw.volume); raw.volumeJoin = first; }
  raw.fuelMeta = { tank, fullRange: s.fullRange, k0: s.k0, source: s.source, used, volumeQuantum: 1, levelQuantum: s.levelQuantum, join: Number.isFinite(raw.volumeJoin) ? raw.volumeJoin : NaN, outages: used === "level" ? fuelOutages(raw.fuel) : volumeOutages };
  raw.fuelSeries = fuelQuantitySeries(raw);
  return raw;
}
function fuelQuantitySeries(ctx) {
  return despike(dropZeroGlitch(numSeries(ctx && ctx.volume || []).filter((p) => p[1] >= 0)));
}
/* Accepted refills of the quantity series, by the same rule as the reconciliation below: a confirmed rise of at least 5 L. */
function fuelRefills(series, joinT) {
  const out = [];
  let bv = series.length ? series[0][1] : NaN;
  for (let i = 1; i < series.length; i++) {
    const [t, value] = series[i], next = series[i + 1];
    if (Number.isFinite(joinT) && t >= joinT && series[i - 1][0] < joinT) { bv = value; continue; }
    if (value >= bv + 5) { if (next && next[1] >= value - 2) { out.push(t); bv = value; } continue; }
    if (value >= bv || (bv - value > 8 && (!next || next[1] > value + 2))) continue;
    bv = value;
  }
  return out;
}
/* Eligible petrol-range decreases: only numeric upstream petrol-range readings > 0, deduplicated,
   counted as net new lows inside recognized drive windows (a fresh low per drive; rises ignored, parked decreases ignored).
   The one rise that moves the baseline is a refuel: at least `jumpKm` (the range of 5 L) within 5 minutes of an accepted refill. */
function fuelRangeSteps(ctx, tz, now, refills = [], jumpKm = Infinity) {
  const parsed = (ctx && ctx.fuelRange || []).map(([t, s]) => [t, num(s)]).filter((p) => Number.isFinite(p[0])).sort((a, b) => a[0] - b[0]);
  const uniq = [];
  for (const p of parsed) {
    if (uniq.length && uniq[uniq.length - 1][0] === p[0]) uniq[uniq.length - 1] = p;
    else uniq.push(p);
  }
  const clean = uniq.filter((p) => Number.isFinite(p[1]) && p[1] > 0);
  if (!clean.length) return null;
  /* A non-numeric row is lost coverage only when the range changed across it or never came back: the brief "unavailable"
     of a reload or restart returns the same number, so no decrease was missed. */
  const bad = [];
  for (let i = 0, before = NaN; i < uniq.length; i++) {
    if (uniq[i][1] > 0) { before = uniq[i][1]; continue; }
    let j = i + 1; while (j < uniq.length && !(uniq[j][1] > 0)) j++;
    if (!(j < uniq.length && uniq[j][1] === before)) bad.push(uniq[i][0]);
  }
  const lastRow = uniq[uniq.length - 1], lastValid = clean[clean.length - 1];
  const lastT = Number.isFinite(lastRow[1]) && lastRow[1] > 0
    ? Math.max(lastValid[0], Number.isFinite(ctx.fuelRangeEnd) ? ctx.fuelRangeEnd : (Number.isFinite(now) ? now : lastValid[0]))
    : lastRow[0];
  const odo = numSeries(ctx && ctx.odo || []);
  const drv = driveSegments((ctx && ctx.pow) || [], odo, Number.isFinite(now) ? now : Date.now(), ctx?.k?.odo);
  const steps = [], seen = new Set();
  for (let di = 0; di < drv.length; di++) {
    const d = drv[di];
    if (!(Number.isFinite(d.s) && Number.isFinite(d.e) && d.e >= d.s)) continue;
    const next = drv[di + 1], end = Math.min(d.e + 10 * 60e3, next && next.s > d.s ? next.s : Infinity);
    let low = NaN;
    for (const p of clean) if (p[0] <= d.s) low = p[1]; else break;
    let have = Number.isFinite(low), raised = NaN;
    for (const p of clean) {
      if (p[0] <= d.s) continue;
      if (p[0] > end) break;
      if (!have) { low = p[1]; have = true; continue; }
      if (p[1] > low) {
        /* once the jump is seen, the same refill may still settle higher */
        const rf = refills.find((t) => Math.abs(p[0] - t) <= FUEL_CTX_EDGE_MS);
        if (rf !== undefined && (rf === raised || p[1] - low >= jumpKm)) { low = p[1]; raised = rf; }
        continue;
      }
      if (p[1] < low - 1e-9) {
        const km = low - p[1]; low = p[1];
        if (!seen.has(p[0])) { seen.add(p[0]); steps.push({ t: p[0], km, day: dayKey(p[0], tz) }); }
      }
    }
  }
  return { steps, rows: clean, firstT: clean[0][0], lastT, bad };
}
/* The history window of one fuel context request: `lb` days before the shown period, through now, never longer than the archive serves. */
function fuelCtxWindow(t0, lb, real) {
  const start = t0 - lb * 864e5;
  return { start, end: Math.min(real, start + FUEL_CTX_MAX_SPAN_DAYS * 864e5) };
}
/* Automatic range-assisted fuel plan. Closed intervals allocate the accepted quantity drop D by
   range decrease per local day (A_d = D * r_d / R); the open interval at the end gets provisional
   range estimates bounded by one step of the active quantity source and the remaining tank.
   Legacy quantity attribution stays for periods without any range history; out-of-window drops are kept unallocated. */
function fuelReconcile(raw, cfg, now, tz, days, displayDrv) {
  const ctx = raw.fuelCtx || raw, base = fuelSettings(raw.cfg || cfg, (ctx.k || raw.k)?.range);
  const meta = ctx.fuelMeta || raw.fuelMeta || null;
  const s = meta ? { tank: meta.tank, k0: meta.k0, used: meta.used, levelQuantum: meta.levelQuantum, volumeQuantum: meta.volumeQuantum } : { ...base, used: base.source };
  const tank = s.tank > 0 ? s.tank : base.tank, k0 = s.k0 > 0 ? s.k0 : base.k0;
  const levelQ = s.levelQuantum > 0 ? s.levelQuantum : tank / 100, volQ = s.volumeQuantum > 0 ? s.volumeQuantum : 1;
  const sourceUsed = s.used || base.source;
  const joinT = Number.isFinite(meta && meta.join) ? meta.join : (Number.isFinite(ctx.volumeJoin) ? ctx.volumeJoin : NaN);
  const series = fuelQuantitySeries(ctx);
  const qAt = (t) => (sourceUsed === "level" || (Number.isFinite(joinT) && t < joinT)) ? levelQ : volQ;
  const range = fuelRangeSteps(ctx, tz, now, fuelRefills(series, joinT), 5 / k0);
  const rangeMode = !!range;
  const out = new Map(), intervals = [];
  let allocatedTotal = 0, unallocated = 0, acceptedTotal = 0, provisionalTotal = 0, openProvisional = 0, closedSinceRefill = 0;
  let provisionalOverflow = false, partialCoverage = false, boundaryIncomplete = !!ctx.incompleteStart;
  /* (from, to] of every interval left unresolved; awaiting = only the open estimate reached its bound. The lookback fills this too, so
     only the ones reaching the shown period are reported. */
  const gaps = [];
  let boundaryEnd = NaN;
  const add = (key, field, value, status) => {
    if (!key || !(value > 0)) return;
    const x = out.get(key) || { reconciled: 0, provisional: 0, provisionalStatus: null };
    x[field] += value;
    if (field === "provisional" && status) x.provisionalStatus = x.provisionalStatus === "incomplete" ? "incomplete" : status;
    out.set(key, x);
  };
  const outages = (meta && meta.outages) || [];
  const quantityLost = (t) => outages.some(([from, until]) => t < until && t > from + FUEL_QUANTITY_OUTAGE_MS);
  const provisionalFor = (a, b, status) => {
    if (!range || !range.steps.length) return 0;
    const q = qAt(Number.isFinite(a) ? a : -Infinity), tankLeft = Math.max(0, tank - closedSinceRefill);
    const bound = Math.min(q, tankLeft);
    let used = 0, lost = false, capped = false;
    const touched = [];
    for (const st of range.steps) {
      if (!(st.t > a && st.t <= b)) continue;
      const rawL = st.km * k0;
      if (quantityLost(st.t)) { if (rawL > 1e-12) lost = true; continue; }
      if (!(bound > 0) || used >= bound - 1e-12) { if (rawL > 1e-12) capped = true; continue; }
      const take = Math.min(rawL, bound - used);
      if (rawL - take > 1e-12) capped = true;
      if (take > 0) { add(st.day, "provisional", take, status); touched.push(st.day); used += take; provisionalTotal += take; }
    }
    if (lost || capped) {
      provisionalOverflow = true; gaps.push([a, b, !lost && status === "open"]);
      for (const k of touched) { const x = out.get(k); if (x) x.provisionalStatus = "incomplete"; }
    }
    return used;
  };
  const driveFor = (t, drv) => drv.find((d, j) => t > d.s && t <= Math.min(d.e + 10 * 60e3, j + 1 < drv.length ? drv[j + 1].s : Infinity));
  const legacyDrop = (ev) => {
    const id = ctx === raw ? (displayDrv || []) : driveSegments(ctx.pow || [], numSeries(ctx.odo || []), Number.isFinite(now) ? now : Date.now(), ctx.k?.odo);
    const d = driveFor(ev.t, id);
    if (!d) { unallocated += ev.drop; intervals.push({ t: ev.t, anchorT: ev.anchorT, drop: ev.drop, allocated: {}, unallocated: ev.drop, rangeKm: null, reason: "outside_drive" }); return; }
    d.fuel = (d.fuel || 0) + ev.drop;
    const k = dayKey(ev.t, tz); add(k, "reconciled", ev.drop); allocatedTotal += ev.drop;
    intervals.push({ t: ev.t, anchorT: ev.anchorT, drop: ev.drop, allocated: { [k]: ev.drop }, unallocated: 0, rangeKm: null, reason: "quantity_drive" });
  };
  if (rangeMode) {
    if (!series.length) {
      const used = provisionalFor(-Infinity, now, "incomplete");
      openProvisional = used; provisionalOverflow = true; boundaryIncomplete = true; gaps.push([-Infinity, now, false]);
    } else {
      /* stepsFrom = where the range decreases of the open interval start: just after the anchor's own late range report */
      let bv = series[0][1], anchorT = series[0][0], anchorIncomplete = boundaryIncomplete, stepsFrom = anchorT;
      for (let i = 1; i < series.length; i++) {
        const [t, value] = series[i], next = series[i + 1];
        if (Number.isFinite(joinT) && t >= joinT && series[i - 1][0] < joinT) {
          provisionalFor(stepsFrom, t, "incomplete");
          if (anchorIncomplete) boundaryEnd = t;
          bv = value; anchorT = stepsFrom = t; anchorIncomplete = false; continue;
        }
        if (value >= bv + 5) {
          if (next && next[1] >= value - 2) {
            provisionalFor(stepsFrom, t, "incomplete");
            if (anchorIncomplete) boundaryEnd = t;
            bv = value; anchorT = stepsFrom = t; anchorIncomplete = false; closedSinceRefill = 0;
          }
          continue;
        }
        if (value >= bv) continue;
        if (bv - value > 8 && (!next || next[1] > value + 2)) continue;
        const drop = bv - value; bv = value;
        acceptedTotal += drop; closedSinceRefill += drop;
        const rec = { t, anchorT, drop, allocated: {}, unallocated: 0, rangeKm: 0, reason: "" };
        /* a range report arriving just after its quantity report belongs to this interval, never past the next quantity reading */
        const cut = Math.min(t + FUEL_LATE_RANGE_MS, next ? next[0] : Infinity);
        if (anchorIncomplete) { rec.unallocated = drop; rec.reason = "incomplete_interval_start"; unallocated += drop; }
        else {
          const covered = range.firstT <= anchorT + FUEL_CTX_EDGE_MS && range.lastT >= t - FUEL_CTX_EDGE_MS && !range.bad.some((bt) => bt > anchorT && bt <= t);
          const beforeRange = t <= range.firstT + FUEL_CTX_EDGE_MS && anchorT < range.firstT - FUEL_CTX_EDGE_MS;
          const afterRange = anchorT >= range.lastT - FUEL_CTX_EDGE_MS;
          if (!covered && (beforeRange || afterRange)) {
            const id = driveSegments(ctx.pow || [], numSeries(ctx.odo || []), Number.isFinite(now) ? now : Date.now(), ctx.k?.odo);
            const d = driveFor(t, id);
            if (!d) { rec.unallocated = drop; rec.reason = "outside_drive"; unallocated += drop; }
            else { d.fuel = (d.fuel || 0) + drop; const k = dayKey(t, tz); rec.allocated[k] = drop; add(k, "reconciled", drop); allocatedTotal += drop; rec.reason = "quantity_drive_no_range"; }
          } else if (!covered) { rec.unallocated = drop; rec.reason = "partial_range_coverage"; unallocated += drop; partialCoverage = true; gaps.push([anchorT, t, false]); }
          else {
            const steps = range.steps.filter((st) => st.t > stepsFrom && st.t <= cut);
            const R = steps.reduce((a, st) => a + st.km, 0); rec.rangeKm = R;
            if (R > 0) {
              const by = new Map(); for (const st of steps) by.set(st.day, (by.get(st.day) || 0) + st.km);
              for (const [k, km] of by) { const v = drop * km / R; rec.allocated[k] = v; add(k, "reconciled", v); allocatedTotal += v; }
              rec.reason = "range_split";
            } else { rec.unallocated = drop; rec.reason = "no_range_decrease"; unallocated += drop; }
          }
        }
        intervals.push(rec);
        if (anchorIncomplete) boundaryEnd = t;
        anchorT = t; stepsFrom = cut; anchorIncomplete = false;
      }
      if (boundaryIncomplete) gaps.push([-Infinity, Number.isFinite(boundaryEnd) ? boundaryEnd : now, false]);
      openProvisional = provisionalFor(stepsFrom, now, "open");
      if (!range.steps.some((st) => st.t > stepsFrom && st.t <= now)) openProvisional = 0;
    }
  } else {
    let bv = series.length ? series[0][1] : NaN, anchorT = series.length ? series[0][0] : NaN;
    for (let i = 1; i < series.length; i++) {
      const [t, value] = series[i], next = series[i + 1];
      if (Number.isFinite(joinT) && t >= joinT && series[i - 1][0] < joinT) { bv = value; anchorT = t; continue; }
      if (value >= bv + 5) { if (next && next[1] >= value - 2) { bv = value; anchorT = t; } continue; }
      if (value >= bv) continue;
      if (bv - value > 8 && (!next || next[1] > value + 2)) continue;
      const drop = bv - value; bv = value; acceptedTotal += drop;
      legacyDrop({ t, drop, anchorT });
      anchorT = t;
    }
  }
  const dayKeys = new Set(days.map((d) => d.key));
  const inPeriod = (t) => dayKeys.has(dayKey(t, tz));
  for (const d of days) {
    const x = out.get(d.key), rec = x ? x.reconciled : 0, prov = x ? x.provisional : 0;
    const v = rec > 0 ? rec : prov;
    d.fuel = v > 0 ? v : 0;
    d.fuelEstimated = !!rangeMode && v > 0;
    d.fuelReconciled = !!rangeMode && rec > 0;
    d.fuelProvisional = !!rangeMode && !(rec > 0) && prov > 0;
    if (d.fuelProvisional && x && x.provisionalStatus) d.fuelProvisionalStatus = x.provisionalStatus;
  }
  const unallocatedInPeriod = intervals.reduce((a, e) => a + (inPeriod(e.t) ? e.unallocated : 0), 0);
  const from = days.length ? days[0].key : Infinity, until = days.length ? energyDayStart(1, tz, days[days.length - 1].key) : -Infinity;
  const shown = gaps.filter(([a, b]) => a < until && b >= from);
  const incomplete = shown.some((g) => !g[2]), awaiting = shown.some((g) => g[2]);
  return { estimated: rangeMode, source: sourceUsed, tank, fullRange: meta ? meta.fullRange : base.fullRange, k0, quantum: sourceUsed === "level" ? levelQ : volQ, acceptedTotal, allocatedTotal, unallocated, unallocatedInPeriod, provisionalTotal, openProvisional, provisionalOverflow, incomplete, awaiting, partialCoverage, boundaryIncomplete, intervals, steps: range ? range.steps : [], hasRange: rangeMode };
}
/* A marked trip used petrol during part of it at least; it was not necessarily driven on petrol. */
const petrolDrive = () => T("Driving") + " · " + T("Petrol");
/* All together for the sheet. cap = battery capacity in kWh (setting) */
function model(raw, now, cap, t0in, nDays = DAYS_BACK, liveOk = true, timezone) {
  const batt = despike(numSeries(raw.batt)), odo = numSeries(raw.odo);
  const chg = chargeSegments(raw.ac, raw.dc, now, liveOk);
  chg.forEach((g) => {
    g.from = at(batt, g.s);
    const endT = g.live ? now : Math.min(now, g.e + 10 * 60e3); g.to = at(batt, endT);
    g.kwh = cap > 0 && Number.isFinite(g.from) && Number.isFinite(g.to) && g.to > g.from ? (g.to - g.from) / 100 * cap : null;
  });
  const drv = driveSegments(raw.pow, odo, now, raw.k?.odo);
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
  drv.forEach((d) => { d.fuel = 0; });
  const fuelPlan = fuelReconcile(raw, raw.cfg || {}, now, timezone, days, drv);
  if (fuelPlan.estimated) drv.forEach((d, j) => {
    if (d.fuel > 0 || !(d.e > d.s)) return;
    const end = Math.min(d.e + 10 * 60e3, j + 1 < drv.length ? drv[j + 1].s : Infinity);
    const km = fuelPlan.steps.reduce((a, st) => a + (st.t > d.s && st.t <= end ? st.km : 0), 0);
    if (km > 0) d.fuel = km * fuelPlan.k0;
  });
  const fuelUsed = fuelPlan.acceptedTotal > 0 || fuelPlan.provisionalTotal > 0;
  return { batt, chg, drv, days, t0, now, nDays, timezone, fuel, fuelUsed, fuelModel: fuelPlan, hasData: batt.length > 0 };
}
/* ───── The sheet: current state, 5-day battery curve, per day, list of charges ───── */
const PCSS = `
.enpanel .cc-location-details{transition:transform .18s cubic-bezier(.2,.8,.2,1),box-shadow .18s}.enpanel .cc-location-details.drag{transition:none;z-index:5;position:relative;cursor:grabbing;box-shadow:0 10px 26px #0007;background:var(--ds-card,var(--card-background-color))}.enpanel .cc-profiles.dragging{user-select:none;-webkit-user-select:none}.enpanel .cc-profiles.dragging .cc-grip{cursor:grabbing!important}
.enpanel{--energy-line:rgb(var(--pc-charge,45,212,170));--energy-charge:var(--cp-accent,rgb(var(--ds-ac,var(--ds-ok,52,211,153))));--energy-drive:var(--series-drive,light-dark(#2457c5,#82acff));--energy-parked:var(--series-parked,light-dark(#768391,#8693a5));--energy-fuel:var(--series-fuel,light-dark(#6d3fd1,#b79cff));--energy-battery:rgb(var(--ds-info,121,173,255))} /* the Energy colours: defined here once (charge = theme accent, battery = info token); charts, costs tab and Per day use only these */
.enpanel .cct{--cct-el:var(--energy-chart-accent,var(--energy-charge));--cct-fu:var(--energy-fuel);display:flex;flex-direction:column;gap:12px}.enpanel .cct-free{grid-area:chart;display:flex;flex-direction:column;gap:10px}.enpanel .cct-free-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0}.enpanel .cct-free-list>div{min-width:0;padding:10px;border-radius:12px;background:var(--cp-off-bg)}.enpanel .cct-free-list dt{font-size:11px;color:var(--ds-fg2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.enpanel .cct-free-list dd{margin:2px 0 0;font-size:16px;font-weight:700;font-variant-numeric:tabular-nums}.enpanel .cct-free-note{margin:0;font-size:12px;color:var(--ds-fg2)}
.enpanel .cct-top{display:flex;flex-direction:column;gap:10px}.enpanel .cct-sum{display:flex;align-items:flex-end;justify-content:space-between;gap:10px}.enpanel .cct-sum small{display:block;font-size:12px;color:var(--ds-fg2)}.enpanel .cct-sum b{display:block;font-size:28px;font-weight:700;font-variant-numeric:tabular-nums}.enpanel .cct-sum .cct-km{margin-top:2px;font-variant-numeric:tabular-nums}.enpanel .cct-pend{font-size:12px;font-weight:600;color:rgb(var(--ds-warn))}
.enpanel .cct-split{display:flex;height:6px;border-radius:3px;overflow:hidden;background:var(--cp-off-bg)}.enpanel .cct-split i{display:block}.enpanel .cct-split .e{background:var(--cct-el)}.enpanel .cct-split .f{background:var(--cct-fu)}
.enpanel .cct-lg{display:flex;flex-wrap:wrap;gap:14px;font-size:12px}.enpanel .cct-lg span{display:inline-flex;align-items:center;gap:5px}.enpanel .cct-lg span:before{content:"";width:8px;height:8px;border-radius:2px;background:currentColor}.enpanel .cct-lg .e{color:var(--cct-el)}.enpanel .cct-lg .f{color:var(--cct-fu)}.enpanel .cct-lg em{font-style:normal;font-weight:600;color:var(--ds-fg);font-variant-numeric:tabular-nums}
.enpanel .fh-ic{color:var(--energy-fuel);background:color-mix(in srgb,var(--energy-fuel) 14%,transparent)}.enpanel .cct-chart{padding:8px;border-radius:14px;background:var(--cp-off-bg)}.enpanel .cct-chart svg{display:block;width:100%;height:auto;color:var(--ds-fg2);touch-action:pan-y}.enpanel .cct-chart .e{fill:var(--cct-el)}.enpanel .cct-chart .f{fill:var(--cct-fu)}.enpanel .cct-chart circle{fill:currentColor}.enpanel .cct-chart .tv{fill:var(--ds-fg);font-weight:600;font-variant-numeric:tabular-nums}.enpanel .cct-chart .cct-wk{cursor:pointer;outline:none}.enpanel .cct-chart g.on .hit,.enpanel .cct-chart .cct-wk:focus-visible .hit{fill:currentColor;fill-opacity:.08}.enpanel .cct-chart .cct-wk:focus-visible .hit{stroke:currentColor;stroke-opacity:.6}.enpanel .cct-tip{margin:6px 2px 0;font-size:12px;color:var(--ds-fg)}.enpanel .cct-tip[hidden]{display:none}
.enpanel .fh-hd{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 8px}.enpanel .fh-hd b{font-size:14px;font-weight:700}.enpanel .fh-hd small{font-size:12px;color:var(--ds-fg2)}.enpanel .fh-hd .fh-pend{margin-left:auto}.enpanel .fh-acts{display:flex;gap:8px}.enpanel .fh-acts>button{flex:1 1 0;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}.enpanel .fh-acts .i{--is:16px;width:16px;height:16px}.enpanel .cct-fuel:empty{display:none}.enpanel .cct-empty{margin:0}
.enpanel .cct-c .fh-ic{color:var(--cct-el);background:color-mix(in srgb,var(--cct-el) 14%,transparent)}.enpanel .fh-row.cct-c{outline:none;border-radius:2px}.enpanel .fh-row.cct-c:focus-visible{box-shadow:inset 0 0 0 2px var(--cct-el)}.enpanel .cct .fh-hd{justify-content:space-between}.enpanel .cct .fh-v .cct-tag{margin:0;padding:0 7px;font-size:11px;line-height:18px;font-weight:600}.enpanel .cct .fh-v .cct-tag.free{color:var(--series-free);border-color:color-mix(in srgb,var(--series-free) 45%,transparent);background:color-mix(in srgb,var(--series-free) 12%,transparent)}/* Each cost-tab action is a full-width row of its own (add refuelling, and any second action beside it), never two
   half-width buttons squeezed into one row. */
.enpanel .cct .fh-acts{flex-wrap:wrap}.enpanel .cct .fh-acts>button{flex:1 1 100%}
.enpanel .cc-removed-profile{display:block;color:rgb(var(--ds-warn));font-size:11px;line-height:1.5;margin-top:4px}.enpanel .cc-removed-profile ha-icon{--mdc-icon-size:16px;vertical-align:middle}
.enpanel .en-cost-heading h3 {font-size:16px;margin:6px 0}.enpanel .en-cost-heading small {font-size:11px;color:var(--ds-fg2)}
.enpanel .cc-summary {display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid var(--ds-line);border-radius:16px;background:rgba(var(--ds-info),.045)}
.enpanel .cc-summary small {display:block;color:var(--ds-fg2);font-size:11px;line-height:1.5}
.enpanel .cc-summary b {display:block;font-size:23px;font-variant-numeric:tabular-nums}
.enpanel .cc-close {width:var(--cp-ctl-h,40px);min-width:var(--cp-ctl-h,40px);padding:0;display:inline-grid;place-items:center} .enpanel .cc-close .i {--is:18px}
/* Icons are SVG strokes. The card's global .i rule (stroke: currentColor) is not in this sheet when it opens in the panel, so the X drew nothing: give the sheet the same rule. */
.enpanel .i {width:var(--is,20px);height:var(--is,20px);fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex:none}
.enpanel .cc-button.danger{margin-top:10px}
.enpanel .cc-eff{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;line-height:1.4}.enpanel .cc-eff[hidden]{display:none}.enpanel .cc-eff small{display:block;font-size:12px;color:var(--ds-fg2)}.enpanel .cc-eff .cc-button{flex:none;white-space:nowrap}.enpanel .cc-reprice p{margin:0}.enpanel .cc-reprice .cc-field{max-width:220px}.enpanel .cc-reprice-confirm{margin-top:8px}
.enpanel .cc-delete-confirm{border:1px solid rgba(var(--ds-bad),.35);border-radius:12px;padding:12px;margin-top:12px}.enpanel .cc-delete-confirm p{font-size:13px;line-height:1.5;margin:0 0 10px}
.enpanel .cc-name-field{position:relative}.enpanel .cc-name-options{position:absolute;top:100%;left:0;right:0;z-index:5;padding:4px;background:var(--ds-card);border:1px solid var(--ds-line);border-radius:11px;box-shadow:0 8px 24px #0004}.enpanel .cc-name-options[hidden]{display:none}.enpanel .cc-name-options button{display:block;width:100%;min-height:42px;border:0;border-radius:7px;padding:8px 10px;text-align:left;font:inherit;color:var(--ds-fg);background:transparent}.enpanel .cc-name-options button:hover,.enpanel .cc-name-options button[aria-selected=true]{background:var(--cp-on-bg);color:var(--cp-accent)}
.enpanel .cc-editor:empty {display:none}
.enpanel .cc-editor form {border:1px solid var(--cp-off-line);border-radius:var(--cp-block-r);padding:var(--cp-block-p);background:var(--cp-block-bg)}
.enpanel .cc-editor form[data-cc-form=profiles] {padding:0;border:0;border-radius:0;background:none} /* the list of locations has its own frame */
.enpanel .cc-editor-head,.enpanel .cc-actions {display:flex;align-items:center;justify-content:space-between;gap:8px}
.enpanel .cc-editor-head b {font-size:14px}
.enpanel .cc-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0}
.enpanel .cc-field {display:flex;flex-direction:column;gap:6px;font-size:11px;color:var(--ds-fg2);min-width:0}
.enpanel .cc-field input,.enpanel .cc-field select {box-sizing:border-box;width:100%;min-width:0;border:1px solid var(--ds-line);border-radius:var(--cp-ctl-r);background:var(--ds-card,var(--card-background-color));color:var(--ds-fg);font:inherit;font-size:13px;padding:9px;outline-offset:2px}
.enpanel .cc-check {display:flex;align-items:center;gap:7px;font-size:12px}
.enpanel .cc-check input:not(.sw) {accent-color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)));width:17px;height:17px}
.enpanel .cc-info{padding:10px 12px;border:1px solid rgba(var(--ds-info),.3);border-radius:10px;background:rgba(var(--ds-info),.08);font-size:11px;line-height:1.5}.enpanel .cc-info[hidden]{display:none}
.enpanel .cc-hint {font-size:11px;line-height:1.5;color:var(--ds-fg2);margin:9px 0}
.enpanel .cc-session-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:stretch;gap:8px;margin:6px 0 18px}.enpanel .cc-session-row .cc-curve{width:56px;min-width:56px;height:auto;align-self:stretch;padding:0;border-radius:14px;border:1px solid var(--cp-off-line,var(--ds-line));background:var(--cp-off-bg,rgba(127,127,127,.06))}.enpanel .cc-session-row .cc-curve .i{--is:22px}.enpanel .cc-session-row .cc-curve:hover{background:var(--cp-on-bg,rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.12))}.enpanel .cc-session-row .cc-session{margin:0}.enpanel .cc-curve{display:flex;align-items:center;justify-content:center;gap:5px;min-height:44px;color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)))}.enpanel .cc-curve svg{width:18px;height:18px}@media(max-width:380px){.enpanel .cc-curve{flex-direction:column;font-size:10px}}
.enpanel .cc-session {box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:space-between;gap:14px;border:1px solid var(--ds-line);border-radius:12px;background:rgba(var(--ds-info),.035);padding:12px 14px;color:var(--ds-fg);text-align:left;font:inherit;font-size:12px;cursor:pointer;margin:6px 0 18px}
.enpanel .cc-session .cc-location-name{display:block;font-size:12px;font-weight:600;margin-bottom:4px}.enpanel .cc-session>span:first-child{min-width:0;overflow-wrap:anywhere}
.enpanel .cc-session small {display:block;font-size:10px;line-height:1.6;color:var(--ds-fg2)}
.enpanel .cc-session .cc-price-badge {flex:none;display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:9px;background:rgba(var(--ds-ac,var(--ds-ok,52,211,153)),.09);color:rgb(var(--ds-ac,var(--ds-ok,52,211,153)))}.enpanel .cc-session b{font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}.enpanel .cc-session .cc-price-badge small{font-size:9px}.enpanel .cc-session .cc-price-badge i{font-style:normal;opacity:.65}
.enpanel .en-body.is-period-loading>.dc-loader{visibility:hidden}.enpanel .en-body.is-period-loading{position:relative}.en-period-loader{position:absolute;inset:0;z-index:2;display:grid;place-items:center;border-radius:12px;background:var(--ds-card,var(--card-background-color));opacity:.94;min-height:120px}.en-period-loader .dc-loader{margin:0}.enpanel .is-period-loading .en-cw>svg{opacity:.35}.enpanel .is-period-loading :is(.en-cw,.en-tot,.cct-top){position:relative}.enpanel :is(.en-tot,.cct-top)>.en-period-loader{min-height:0;overflow:hidden}.enpanel :is(.en-tot,.cct-top)>.en-period-loader .dc-loader{flex-direction:row;gap:10px;padding:0}.enpanel :is(.en-tot,.cct-top)>.en-period-loader .dc-loader-ring{width:46px;height:46px}.enpanel :is(.en-tot,.cct-top)>.en-period-loader .dc-loader-ring svg.i{width:20px;height:20px}.enpanel .en-load-error{padding:12px;color:rgb(var(--ds-warn));font-size:12px}
.cc-charts{position:relative;border:1px solid var(--ds-line,var(--divider-color));border-radius:14px;padding:12px;margin:12px 0}.cc-chart-tip{position:absolute;right:12px;top:36px;max-width:calc(100% - 24px);z-index:2;pointer-events:none;padding:7px 10px;border:1px solid var(--ds-line,var(--divider-color));border-radius:10px;background:var(--ds-card,var(--card-background-color));color:var(--ds-fg,var(--primary-text-color));font-size:11px;box-shadow:0 4px 18px #0004}.cc-chart-tip[hidden]{display:none}.cc-chart-heading{font-size:13px;font-weight:600;margin-bottom:10px}.cc-chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}.cc-chart{min-width:0}.cc-chart b{font-size:11px}.cc-chart svg{display:block;width:100%;color:var(--ds-fg,var(--primary-text-color))}.cc-charts small{font-size:10px;line-height:1.5;color:var(--ds-fg2,var(--secondary-text-color))}@media(max-width:480px){.cc-chart-grid{grid-template-columns:1fr}}
.enpanel .cc-location {margin:12px 0} .enpanel .cc-advanced {margin:10px 0 14px} .enpanel .cc-advanced summary {font-size:11px;color:var(--ds-fg2);cursor:pointer} .enpanel .cc-day-cost {display:block;font-size:10px;line-height:1.5;color:var(--ds-fg2)}
.enpanel [data-cc-entity-field][hidden],.enpanel .cc-paid[hidden]{display:none}.enpanel .cc-actions{margin-top:12px}.enpanel .cc-profile{min-width:0}.enpanel .cc-profiles{min-width:0}
/* charging locations: one line each, opened in place */
.enpanel .cc-profiles{overflow:clip}.enpanel .cc-profiles:empty{display:none}.enpanel .cc-location-details{background:transparent}
.enpanel .cc-location-details>summary{min-height:64px;list-style:none}.enpanel .cc-location-details>summary::-webkit-details-marker{display:none}
.enpanel .cc-location-details>summary:focus-visible{outline:2px solid var(--cp-accent);outline-offset:-3px;border-radius:14px}
.enpanel .cc-loc-ic .i{--is:20px;width:var(--is);height:var(--is);fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.enpanel .cc-loc-t b{font-weight:600}.enpanel .cc-loc-t em{font-style:normal}.enpanel .cc-loc-p{display:contents}
.enpanel .cc-grip{margin:0 -8px 0 -12px;touch-action:none;cursor:grab}.enpanel .cc-grip svg{width:24px;height:24px;fill:currentColor}
.enpanel .cc-location-details .cc-profile{margin:0;padding:6px 14px 16px;border:0;border-radius:0}.enpanel .cc-location-details .cc-grid{margin:0}@media(max-width:520px){.enpanel .cc-location-details .cc-grid{grid-template-columns:minmax(0,1fr)}}
.enpanel .cc-location-details[open]>summary .dk-pill{display:none} /* the price field itself is open below */
@media(max-width:360px){.enpanel .cc-location-details>summary{flex-wrap:wrap}.enpanel .cc-location-details>summary>.dk-x{flex-basis:84px}.enpanel .cc-location-details>summary>.cc-loc-p>.dk-pill{order:3;margin-inline-start:auto}}
.enpanel .cc-location-details .cc-field{font-size:12.5px;line-height:1.35}.enpanel .cc-location-details .cc-field :is(input,select){min-height:46px;margin:0;padding:8px 12px;font-size:16px}
.enpanel .cc-location-details [data-cc-entity-field]{grid-column:1/-1;min-width:0}.enpanel .cc-location-details .cc-button.danger{justify-self:start;margin:0}
.enpanel .cc-reprice{display:grid;gap:10px;margin-top:14px;padding:12px 14px;border:1px solid rgba(var(--ds-info),.35);border-radius:14px;background:rgba(var(--ds-info),.08);font-size:13px;line-height:1.45}
@media(max-width:420px){.enpanel .cc-grid{gap:9px}.enpanel .cc-summary{padding:10px}}
@media(max-width:360px){.enpanel .en-tot{gap:6px}.enpanel .en-tot>div:where(:not(.en-period-loader)){padding:8px 9px}.enpanel .en-tot b{font-size:19px}.enpanel .en-tot b i{font-size:11.5px}} /* three period figures on a 320 px phone: the value and its unit stay on one line */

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
.enpanel .en-chead{display:flex;flex-direction:column;gap:10px;margin:0 0 10px}.enpanel .en-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px}.enpanel .en-dates{flex-shrink:0}.enpanel .en-custom{margin-top:10px;min-width:0}.enpanel .en-stat{min-width:0;padding:8px 12px;border:1px solid var(--ds-line);border-radius:12px;background:rgba(var(--rgb-primary-text-color,255,255,255),.03)}.enpanel .en-stat small{display:block;font-size:11px;color:var(--ds-fg2)}.enpanel .en-stat b{display:block;font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ds-fg)}.enpanel .en-stat.la b{color:var(--energy-line)}.enpanel .en-stat.fu b{color:var(--energy-fuel)}.enpanel .en-stat em{display:block;font-style:normal;font-size:10.5px;color:var(--ds-fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.enpanel .en-tools{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}.enpanel .en-series,.enpanel .en-axis{display:inline-flex;gap:4px;padding:3px;border:1px solid var(--ds-line);border-radius:12px}.enpanel .en-tools button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 12px;border:0;border-radius:9px;background:transparent;color:var(--ds-fg2);font:inherit;font-size:12px;font-weight:600;cursor:pointer}.enpanel .en-tools button[aria-pressed=true]{background:rgba(var(--rgb-primary-text-color,255,255,255),.08);color:var(--ds-fg)}.enpanel .en-tools button:focus-visible{outline:2px solid var(--energy-line);outline-offset:1px}.enpanel .en-sw i{display:inline-block;width:14px;height:3px;border-radius:2px}.enpanel .en-sw[aria-pressed=false] i{opacity:.35}
.enpanel .en-cw { position:relative; } .enpanel .en-tip { position:absolute; top:2px; z-index:2; pointer-events:none; padding:8px 10px; border-radius:12px; font-size:12px; line-height:1.5; background: var(--ds-card,var(--card-background-color)); border:1px solid var(--ds-line); box-shadow:0 4px 14px rgba(0,0,0,.35); font-variant-numeric: tabular-nums; max-width:calc(100% - 12px); white-space:normal; overflow-wrap:anywhere; box-sizing:border-box; } .enpanel .en-tip[hidden] { display:none; } .enpanel .en-tip b { display:block; font-weight:600; margin-bottom:2px; } .enpanel .en-tip i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
.enpanel svg.en-ch { cursor:crosshair; touch-action:pan-y; user-select:none; -webkit-user-select:none;} .enpanel svg.en-ch { display:block; width:100%; height:auto; overflow:visible; } .enpanel svg text { font-size:11px; fill: var(--ds-fg2); }
.enpanel .en-pd h4 { margin:0 0 6px; } .enpanel .en-pd-t { font-variant-numeric:tabular-nums; }
.enpanel .en-pd-t { display:grid; gap:10px; font-variant-numeric:tabular-nums; }
.enpanel .en-tb { display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,.55fr) minmax(0,1.5fr) minmax(0,.9fr); gap:6px; align-items:center; box-sizing:border-box; font-size:13px; font-variant-numeric:tabular-nums; }
.enpanel .en-tb > * { min-width:0; overflow-wrap:anywhere; } .enpanel .en-tb > :not(:first-child) { text-align:right; }
.enpanel .en-tb.b { min-height:44px; padding:10px 12px; border-radius:16px; border:1px solid var(--ds-line); background:var(--cp-off-bg,var(--ds-soft)); } .enpanel .en-tb.b.td { background:color-mix(in srgb,var(--energy-charge) 8%,var(--cp-off-bg,var(--ds-soft))); border-color:color-mix(in srgb,var(--energy-charge) 35%,var(--ds-line)); }
.enpanel .en-tb .d { display:flex; flex-direction:column; line-height:1.25; overflow-wrap:normal; hyphens:auto; font-weight:700; } .enpanel .en-tb .d em { font-style:normal; font-weight:400; font-size:10.5px; color:var(--ds-fg2); } .enpanel .en-tb.td .d { color:var(--energy-charge); }
.enpanel .en-tb .ok { color:var(--energy-charge); } .enpanel .en-tb .bu { color:var(--energy-battery); } .enpanel .en-tb .fu { color:var(--energy-fuel); } .enpanel .en-tb .z { color:var(--ds-fg2); opacity:.7; }
.enpanel .en-cn { display:flex; flex-direction:column; line-height:1.2; } .enpanel .en-cn b { font-size:16px; font-weight:700; color:var(--energy-battery); } .enpanel .en-cn b small, .enpanel .en-ch b small { font-size:10.5px; font-weight:400; color:var(--ds-fg2); } .enpanel .en-cn small { font-size:11px; color:var(--ds-fg2); } .enpanel .en-ch b { font-weight:600; color:var(--energy-charge); }
.enpanel .en-dx { grid-column:1 / -1; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; margin-top:2px; padding-top:8px; border-top:1px solid var(--ds-line); font-size:12px; color:var(--ds-fg2); text-align:left; } .enpanel .en-dx > * { text-align:left; }
.enpanel .en-dxm { display:grid; gap:2px; min-width:0; flex:1 1 140px; } .enpanel .en-dxm .soc { color:var(--ds-fg2); }
.enpanel .en-dxc { flex:1 1 100%; display:grid; gap:7px; box-sizing:border-box; min-width:0; padding:9px 11px; border-radius:12px; color:var(--ds-fg); background:color-mix(in srgb,var(--energy-charge) 12%,transparent); } .enpanel .en-dxr { display:flex; align-items:center; justify-content:space-between; gap:4px 10px; min-width:0; } .enpanel .en-dxr[hidden] { display:none; } .enpanel .en-dxr > .l { min-width:0; color:var(--ds-fg2); } .enpanel .en-dxr > b { flex:none; font-weight:700; }
.enpanel .en-dxl { display:inline-flex; align-items:center; gap:6px; color:var(--energy-charge); font-weight:700; white-space:nowrap; } .enpanel .en-dxl .i { --is:13px; width:13px; height:13px; flex:none; } .enpanel .en-dxl .bd { margin-left:0; vertical-align:0; }
.enpanel .en-dx-cost { min-width:0; text-align:right; } .enpanel .en-dx-cost[hidden] { display:none; } .enpanel .en-dx-cost b { font-weight:700; white-space:normal; overflow-wrap:anywhere; } .enpanel .en-dx-cost b.cc-day-cost { margin:0; font-size:inherit; color:var(--ds-fg); } .enpanel .en-dx-cost b.cc-day-cost.unpriced { color:var(--ds-fg2); font-weight:400; }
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
.enpanel .en-when{display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px}.enpanel .en-when .en-sd,.enpanel .en-when .en-sl{white-space:nowrap}.enpanel .en-when .en-sd{font-weight:600}.enpanel .en-when .en-sl{font-size:12.5px;color:var(--ds-fg2)}.enpanel .en-when .bd{margin-left:0}
.enpanel .en-li .bar { position:relative; height:6px; border-radius:3px; background: var(--ds-line); margin:7px 0 4px; overflow:hidden; } .enpanel .en-li .bar i { position:absolute; top:0; bottom:0; border-radius:3px; background: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); }
.enpanel .en-li .b { text-align:right; font-size:16px; font-weight:600; color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); font-variant-numeric: tabular-nums; white-space:nowrap; }
.enpanel .en-li small { display:block; color: var(--ds-fg2); font-size:12px; font-variant-numeric: tabular-nums; }
.enpanel .en-tot { display:grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap:8px; } .enpanel .en-tot>div:where(:not(.en-period-loader)) { border-radius:12px; padding:9px 12px; background: rgba(var(--rgb-primary-text-color, 255,255,255), .04); border:1px solid var(--ds-line); font-size:12px; color: var(--ds-fg2); } .enpanel .en-tot b { display:block; margin-top:2px; font-size:18px; font-weight:600; color: var(--ds-fg); font-variant-numeric: tabular-nums; } .enpanel .en-tot b.ok { color: rgb(var(--ds-ac,var(--ds-ok,52,211,153))); }
.enpanel .en-empty { display:flex; flex-direction:column; align-items:center; gap:10px; padding:30px 18px; text-align:center; color: var(--ds-fg2); font-size:13.5px; line-height:1.5; }
/* ── Unified Energy & Costs workspace: one status surface, one period card, one chart card and the folded sections.
   The tabs are the Energy Insights segmented control; the sections are the Health Area Reports pattern. ── */
.enpanel{container-type:inline-size;padding:10px 12px 26px;gap:12px}
/* The Energy / Costs tabs are part of the window's structure, like its header: only the body below them scrolls, so no
   content (the Monthly / Custom choice, the date row) can ever pass underneath them. */
.enpanel:has(>.en-cost-tabs){overflow:hidden;padding-bottom:0}
.enpanel .en-cost-tabs{flex:none;width:100%}
/* the body stays inside the panel's own box: a negative inline margin reached outside the card sheet's 2 px inner padding */
.enpanel .en-cost-tabs~.en-body{position:relative;flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:2px 0 20px}
.enpanel .en-body{gap:12px}
.enpanel .en-card{border:1px solid var(--ds-line);border-radius:16px;background:var(--cp-off-bg,rgba(127,127,127,.05));padding:12px}
.enpanel .en-card-hd{display:flex;align-items:center;gap:8px;margin:0 0 10px}
.enpanel .en-card-hd .i{--is:18px;color:var(--energy-charge)}
.enpanel .en-card-hd h3{margin:0;font-size:16px;font-weight:700}
.enpanel .en-card>.en-nav{flex-direction:column;align-items:stretch;gap:8px;border:0;padding:0;margin:0 0 10px}
.enpanel .en-card>.en-nav .seg{display:flex;width:100%;box-sizing:border-box}
.enpanel .en-card>.en-nav .seg>button{flex:1 1 0}
.enpanel .en-card>.en-nav .en-dates{margin-left:0;width:100%}
.enpanel .en-card>.en-nav .en-dates .en-wk{flex:1;min-width:0}
@container (min-width:700px){.enpanel .en-card>.en-nav .seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;width:auto;max-width:100%;margin-inline:auto}.enpanel .en-card>.en-nav .seg>button{padding:0 26px}}
.enpanel .en-now{margin:0;padding:14px 16px;border-radius:16px;border:1px solid var(--ds-line);background:var(--cp-off-bg,rgba(127,127,127,.05))}
.enpanel .en-now.chg{border-color:color-mix(in srgb,var(--energy-charge) 40%,var(--ds-line));background:color-mix(in srgb,var(--energy-charge) 8%,var(--cp-off-bg,rgba(127,127,127,.05)))}
.enpanel .en-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(76px,1fr));margin-top:12px;padding-top:12px;border-top:1px solid var(--ds-line)}
.enpanel .en-m{min-width:0;padding:0 12px;border-left:1px solid var(--ds-line)}
.enpanel .en-m:first-child{padding-left:0;border-left:0}
.enpanel .en-m small{display:block;margin-bottom:4px;font-size:11px;line-height:1.3;color:var(--ds-fg2)}
.enpanel .en-m b{display:block;font-size:24px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums}
.enpanel .en-m b i{margin-left:3px;font-size:13px;font-weight:500;font-style:normal;color:var(--ds-fg2)}
.enpanel .en-m em{display:block;margin-top:3px;font-size:11px;font-style:normal;line-height:1.35;color:var(--ds-fg2)}
.enpanel .en-last{display:flex;flex-wrap:wrap;gap:2px 8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--ds-line);font-size:12.5px;line-height:1.45;color:var(--ds-fg2)}
.enpanel .en-last b{font-weight:600;color:var(--ds-fg)}
.enpanel .en-last .ok{font-style:normal;font-weight:600;color:var(--energy-charge)}
.enpanel .en-tot{margin-top:0}
.enpanel .en-tot>div:where(:not(.en-period-loader)){padding:10px 12px;display:flex;flex-direction:column}
/* the period's charging cost is the history card's own footer, not a card inside a card */
.enpanel .en-period .cc-summary{margin-top:12px;padding:12px 0 0;border:0;border-top:1px solid var(--ds-line);border-radius:0;background:none}.enpanel .en-period .cc-summary .cc-button{flex:0 0 auto;white-space:nowrap} /* the profiles action stays one line, even in Greek on a 320 px phone */
.enpanel .en-tot b{margin-top:2px;font-size:22px;white-space:nowrap}
.enpanel .en-tot b i{font-style:normal;font-size:13px;font-weight:500;color:var(--ds-fg2)}
.enpanel .en-grid{display:flex;flex-direction:column;gap:12px}
.enpanel .en-col{display:flex;flex-direction:column;gap:12px;min-width:0}
.enpanel .energy-chart-block{display:flex;flex-direction:column;gap:10px;min-width:0}
.enpanel .energy-chart-block>.en-card-hd{order:0}.enpanel .energy-chart-block>.en-chead{order:1}.enpanel .energy-chart-block>.en-cw{order:2}.enpanel .energy-chart-block>.en-leg{order:3}.enpanel .energy-chart-block>.en-zoom{order:4}.enpanel .energy-chart-block>.en-stats{order:5}
.enpanel .en-zoom{margin:0}
.enpanel .en-sec{flex:none;border:1px solid var(--ds-line);border-radius:16px;background:var(--cp-off-bg,rgba(127,127,127,.05));overflow:hidden}
.enpanel .en-sec>summary{display:flex;align-items:center;gap:10px;min-height:56px;padding:12px;list-style:none;cursor:pointer}
.enpanel .en-sec>summary::-webkit-details-marker{display:none}
.enpanel .en-sec>summary:focus-visible{outline:2px solid var(--energy-charge);outline-offset:-2px;border-radius:16px}
.enpanel .en-sic{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:11px;background:color-mix(in srgb,var(--energy-charge) 14%,transparent);color:var(--energy-charge)}
.enpanel .en-sic .i{--is:18px}
.enpanel .en-stt{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0}
.enpanel .en-stt b{font-size:14.5px;font-weight:600}
.enpanel .en-stt small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--ds-fg2)}
.enpanel .en-chv{flex:none;display:grid;place-items:center;color:var(--ds-fg2);transition:transform .18s ease}
.enpanel .en-sec[open] .en-chv{transform:rotate(180deg)}
.enpanel .en-sec[open]>summary{border-bottom:1px solid var(--ds-line)}
.enpanel .en-sec-body{padding:10px 12px 14px}
.enpanel .en-sec-body .en-pd h4{display:none}
.enpanel .en-calc{padding:0;overflow:hidden;flex:none}
.enpanel .en-calc .en-infotog{min-height:56px;margin:0;padding:0 14px;border:0;background:none;font-size:14px}.enpanel .en-calc .en-info{margin:0 12px 12px}
.enpanel .cct-sum b{font-size:32px}
.enpanel .cct-chart-hd{margin:0 0 8px;font-size:14px;font-weight:600}
.enpanel .cct-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.enpanel .cct-acts>button{flex:1 1 100%;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:6px}
@container (min-width:820px){
.enpanel{padding:18px 20px 24px;gap:14px}
.enpanel .en-grid{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:16px;align-items:start}
.enpanel .en-m b{font-size:26px}
.enpanel .energy-chart-block{height:100%}
.enpanel .cct-top{display:grid;grid-template-columns:minmax(0,45fr) minmax(0,55fr);grid-template-areas:"side chart";gap:10px 16px;align-items:start}
.enpanel .cct-side{grid-area:side;display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border:1px solid var(--ds-line);border-radius:14px;background:var(--cp-off-bg,rgba(127,127,127,.05))}
.enpanel .cct-top>.cct-chart{grid-area:chart}
}
@container (max-width:400px){
.enpanel .en-m{padding:0 8px}
.enpanel .en-m b{font-size:22px}
}
/* four figures on a narrow phone: two by two, never three and one */
@container (max-width:360px){
.enpanel .en-metrics:has(>:nth-child(4)){grid-template-columns:repeat(2,minmax(0,1fr));row-gap:12px}
.enpanel .en-metrics:has(>:nth-child(4))>.en-m:nth-child(odd){padding-left:0;border-left:0}
}
/* Round 4B: unified chart styling for the Energy sheet (tokens from source/companion-shared.css). */
.enpanel{--energy-line:var(--series-free);--energy-chart-accent:var(--chart-accent,light-dark(color-mix(in srgb,var(--energy-charge) 55%,var(--ds-fg,var(--primary-text-color))),var(--energy-charge)))}
.enpanel svg.en-ch text,.enpanel .cct-chart svg text,.enpanel .cc-chart svg text,.enpanel .cct-tip,.enpanel .en-tip,.enpanel .cc-chart-tip,.enpanel .en-leg,.enpanel .cct-lg{font-variant-numeric:tabular-nums}
.enpanel svg.en-ch text{font-size:var(--chart-axis-size,10px);letter-spacing:.01em}
.enpanel svg.en-ch .en-yt{stroke-dasharray:var(--chart-grid-dash,3 4);stroke-opacity:var(--chart-grid-opacity,.55)}
.enpanel svg.en-ch .en-batt,.enpanel svg.en-ch .en-fuel{stroke-width:var(--chart-line-w,2.5px)}
.enpanel .en-leg{gap:4px 10px;margin:0 0 6px;font-size:11px}
.enpanel .en-leg i{width:8px;height:8px;border-radius:2px;margin-right:4px}
.enpanel .en-tip{padding:var(--chart-tip-pad,5px 10px);border-radius:var(--chart-tip-r,10px);font-size:var(--chart-tip-size,11.5px);line-height:1.4;box-shadow:0 6px 18px rgba(0,0,0,.28);max-width:calc(100% - 16px);white-space:normal;overflow-wrap:anywhere}
.enpanel .en-tip b{font-size:12px;margin-bottom:1px}
.enpanel .cct-lg{gap:4px 10px;font-size:11px}
.enpanel .cct-tip{display:block;width:fit-content;max-width:calc(100% - 16px);min-height:0;margin:6px auto 0;padding:var(--chart-tip-pad,5px 10px);border:1px solid var(--ds-line);border-radius:var(--chart-tip-r,10px);background:var(--ds-card);font-size:var(--chart-tip-size,11.5px);line-height:1.4;color:var(--ds-fg);text-align:center;overflow-wrap:anywhere;box-sizing:border-box}
.enpanel .cct-tip[hidden]{display:none}
.enpanel .cc-chart svg text,.enpanel .cct-chart svg text{font-size:var(--chart-axis-size,10px);letter-spacing:.01em}
.enpanel .cct-chart .tv{font-size:11px}
.enpanel .cc-chart svg line,.enpanel .cct-chart svg line{stroke-dasharray:none;opacity:.45}
.enpanel .cc-chart-tip{top:30px;right:10px;max-width:calc(100% - 20px);padding:var(--chart-tip-pad,5px 10px);border-radius:var(--chart-tip-r,10px);font-size:var(--chart-tip-size,11.5px);line-height:1.4;box-shadow:0 6px 18px rgba(0,0,0,.28)}
.enpanel .cct-chart .cct-wk.on .hit,.enpanel .cct-chart .cct-wk:focus-visible .hit{stroke:var(--ds-fg);stroke-opacity:1;stroke-width:1.5}
.enpanel .cct-empty,.enpanel .en-empty,.enpanel .cc-chart-empty{padding:26px 14px;border:1px dashed var(--ds-line,var(--divider-color));border-radius:14px;background:color-mix(in srgb,var(--ds-card,var(--card-background-color)) 55%,transparent);font-size:12.5px;line-height:1.45;color:var(--ds-fg2,var(--secondary-text-color));text-align:center;box-sizing:border-box}
.enpanel .cc-chart-empty .cc-chart-heading{font-size:13px;font-weight:600;color:var(--ds-fg);margin-bottom:4px}
/* four figures: two by two on a phone, one row when there is room */
.enpanel .en-tot small{margin-top:2px;font-size:11.5px;line-height:1.35;color:var(--ds-fg2);font-variant-numeric:tabular-nums}
.enpanel .en-tot b.bu{color:var(--energy-battery)}.enpanel .en-tot b.fu{color:var(--energy-fuel)}
.enpanel .en-tot b i{white-space:nowrap}
.enpanel .en-tot[data-n="4"]{grid-template-columns:repeat(2,minmax(0,1fr))}
@container (max-width:519px){.enpanel .en-tot[data-n="3"]{grid-template-columns:repeat(2,minmax(0,1fr))}.enpanel .en-tot[data-n="3"]>div:first-child{grid-column:1/-1}}
@container (min-width:620px){.enpanel .en-tot[data-n="4"]{grid-template-columns:repeat(4,minmax(0,1fr))}}
.enpanel .cc-summary[hidden]{display:none}
.enpanel .en-sec-body>.energy-chart-block{padding:0;border:0;background:none}.enpanel .en-sec-body>.energy-chart-block>.en-card-hd{display:none}
.enpanel .cct .en-period>.en-nav{margin:0}
.enpanel .fh-row.can,.enpanel .fh-row[data-refuel]:has(.fh-ed){cursor:pointer}
.enpanel .cct-pend,.enpanel .td-say{color:var(--series-unpriced)}.enpanel .cct-tag.miss{border-color:rgba(var(--ds-warn),.35);background:rgba(var(--ds-warn),.1);color:var(--series-unpriced)}.enpanel .cct .fh-acts{margin-top:12px}
@container (max-width:699px){.enpanel .cct-side{display:flex;flex-direction:column;gap:8px}}
/* the period buttons are as easy to hit on a computer as on a phone */
.enpanel .en-card>.en-nav .seg>button{min-height:40px}
/* ── Today ── */
.enpanel .td-cost{--cct-el:var(--energy-charge);--cct-fu:var(--energy-fuel)}
.enpanel .tdy{display:flex;flex-direction:column;gap:12px}.enpanel .tdy>div:empty{display:none}.enpanel .td-two{display:flex;flex-direction:column;gap:12px}
.enpanel .tdy .en-card-hd h3{flex:1;min-width:0}
.enpanel .td-cur{flex:none;min-width:18px;text-align:center;font-style:normal;font-size:16px;font-weight:700;line-height:1;color:var(--energy-charge)}
.enpanel .td-go{flex:none;display:inline-flex;align-items:center;gap:2px;min-height:44px;margin:-12px -8px -12px 0;padding:0 8px;border:0;border-radius:10px;background:none;color:var(--energy-chart-accent);font:inherit;font-size:13px;font-weight:600;cursor:pointer}.enpanel .td-go .i{--is:16px}
.enpanel :is(.td-go,.td-chip,.td-more):focus-visible{outline:2px solid var(--energy-charge);outline-offset:1px}
.enpanel .td-chg{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-top:10px}.enpanel .td-chg>b{font-size:44px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.enpanel .td-chg>span{display:flex;flex-direction:column;align-items:flex-end;gap:2px;text-align:right;min-width:0}.enpanel .td-chg strong{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums}.enpanel .td-chg small{font-size:13px;color:var(--ds-fg2)}
.enpanel .td-bar{position:relative;height:12px;margin-top:12px;border-radius:6px;background:var(--ds-line)}.enpanel .td-bar i,.enpanel .td-bar u{position:absolute;left:0;top:0;bottom:0;border-radius:6px;background:var(--energy-charge)}.enpanel .td-bar u{opacity:.45;background:var(--ds-card,var(--card-background-color))}
.enpanel .td-bar em{position:absolute;top:-3px;bottom:-3px;width:2px;margin-left:-1px;border-radius:1px;background:var(--ds-fg)}
.enpanel .td-note{margin:8px 0 0;font-size:12.5px;line-height:1.45;color:var(--ds-fg2);font-variant-numeric:tabular-nums}.enpanel .td-note .ok{font-style:normal;font-weight:600;color:var(--energy-chart-accent)}
.enpanel .td-days{display:flex;align-items:center;gap:8px;margin:12px 0 0;font-size:13px;line-height:1.4;color:var(--ds-fg)}.enpanel .td-days .i{--is:18px;color:var(--energy-charge)}
.enpanel .td-price{border-color:color-mix(in srgb,rgb(var(--ds-warn)) 45%,var(--ds-line))}.enpanel .td-price .en-card-hd .i{color:rgb(var(--ds-warn))}
.enpanel .td-n{flex:none;min-width:24px;padding:0 7px;box-sizing:border-box;border-radius:12px;font-size:12.5px;font-weight:700;line-height:24px;text-align:center;color:var(--ds-fg);background:rgba(var(--ds-warn),.2)}
.enpanel .td-price ul,.enpanel .td-bars{margin:0;padding:0;list-style:none}.enpanel .td-item{padding:10px 0;border-top:1px solid var(--ds-line)}.enpanel .td-item:first-child{padding-top:0;border-top:0}
.enpanel .td-it{display:flex;align-items:center;gap:10px}.enpanel .td-it>i{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:11px;color:var(--energy-charge);background:color-mix(in srgb,var(--energy-charge) 14%,transparent)}.enpanel .td-item.fuel .td-it>i{color:var(--energy-fuel);background:color-mix(in srgb,var(--energy-fuel) 14%,transparent)}.enpanel .td-it .i{--is:18px}
.enpanel .td-it span{min-width:0}.enpanel .td-it b{display:block;font-size:14px;font-weight:600}.enpanel .td-it small{display:block;font-size:12.5px;line-height:1.4;color:var(--ds-fg2);font-variant-numeric:tabular-nums}
.enpanel .td-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.enpanel .td-chip{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;max-width:100%;box-sizing:border-box;padding:6px 14px;border:1px solid var(--cp-off-line,var(--ds-line));border-radius:var(--cp-ctl-r,12px);background:var(--ds-card,var(--card-background-color));color:var(--ds-fg);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;overflow-wrap:anywhere}
.enpanel .td-chip small{font-size:12px;font-weight:500;color:var(--ds-fg2);white-space:nowrap}.enpanel .td-chip .i{--is:16px}.enpanel .td-chip.own{background:none}.enpanel .td-chip:disabled{opacity:.5;cursor:default}
.enpanel .td-more{display:flex;align-items:center;justify-content:center;gap:4px;width:100%;min-height:44px;margin-top:4px;border:0;background:none;color:var(--energy-chart-accent);font:inherit;font-size:13px;font-weight:600;cursor:pointer}.enpanel .td-more .i{--is:16px}
.enpanel .td-say{margin:8px 0 0;font-size:12.5px;color:rgb(var(--ds-warn))}.enpanel .td-say[hidden]{display:none}
.enpanel .td-cost .cct-split{margin:10px 0 8px}
.enpanel .td-sum{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 10px;margin:0 0 10px}.enpanel .td-sum b{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}.enpanel .td-sum i{font-style:normal;font-size:13px;font-weight:500;color:var(--ds-fg2)}.enpanel .td-sum small{font-size:12.5px;color:var(--ds-fg2)}
.enpanel .td-bars{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.enpanel .td-bars li{display:grid;grid-template-rows:16px 84px 18px 10px;justify-items:center;align-items:end;min-width:0;font-variant-numeric:tabular-nums}.enpanel .td-bars li b{align-self:end;font-size:11.5px;font-weight:600;line-height:14px}
.enpanel .td-bars li i{width:min(100%,30px);border-radius:5px 5px 2px 2px;background:var(--energy-drive);opacity:.6}.enpanel .td-bars li.now i{opacity:1}
.enpanel .td-bars li small{max-width:100%;overflow:hidden;font-size:11.5px;line-height:16px;white-space:nowrap;text-overflow:ellipsis;color:var(--ds-fg2)}.enpanel .td-bars li.now small{font-weight:700;color:var(--ds-fg)}
.enpanel .td-bars u,.enpanel .td-key u{display:block;width:7px;height:7px;border-radius:50%;text-decoration:none}.enpanel u.on{background:var(--energy-fuel)}
.enpanel .td-key{display:flex;align-items:center;gap:6px;margin:8px 0 0;font-size:12px;color:var(--ds-fg2)}
.enpanel .td-wait{height:56px;border-radius:10px;background:var(--ds-line);opacity:.5}.enpanel .td-wait.tall{height:150px}
.enpanel .td-add{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:48px}.enpanel .td-add .i{--is:18px}
@container (min-width:700px){.enpanel .td-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;gap:14px}.enpanel .td-two>div{display:grid}}
`;
const CL_LINE = "var(--energy-line)", CL_OK = "var(--energy-chart-accent,var(--energy-charge))", CL_DRV = "var(--energy-drive)", CL_FUEL = "var(--energy-fuel)";
const ENT = { batt: "sensor.battery_level", ac: "sensor.ac_charge_current", dc: "sensor.dc_charge_current", odo: "sensor.total_odometer", pow: "sensor.power_status", fuel: "sensor.fuel_level", range: "sensor.remaining_range", fuelRange: "sensor.fuel_range", left: "sensor.remaining_charge_time_h_mm", volume: "sensor.fuel_volume" };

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
/* One formatter per zone: building an Intl.DateTimeFormat is slow (milliseconds on a phone) and day starts are asked for hundreds of times. */
const energyZoneFormats=new Map();
function energyZoneFields(timezone,stamp,withTime=false){
  const key=(withTime?'t':'d')+timezone;let format=energyZoneFormats.get(key);
  if(!format){format=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,...(withTime?{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}:{}),year:'numeric',month:'2-digit',day:'2-digit'});energyZoneFormats.set(key,format);}
  return Object.fromEntries(format.formatToParts(new Date(stamp)).map(part=>[part.type,part.value]));
}
function energyDayStart(offset, timezone, now=Date.now()) {
  if(!timezone)return NaN;
  const fields=(stamp,withTime=false)=>energyZoneFields(timezone,stamp,withTime);
  const today=fields(now),date=new Date(Date.UTC(+today.year,+today.month-1,+today.day+offset)),target=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
  let guess=target;for(let i=0;i<3;i++){const local=fields(guess,true);guess+=target-Date.UTC(+local.year,+local.month-1,+local.day,+local.hour,+local.minute,+local.second);}
  return guess;
}
EN.periodDayStart=energyDayStart;
/* the Home Assistant calendar day of a time as YYYY-MM-DD (the key of the backend's Per day totals), "" without a zone */
const energyDateKey=(t,timezone)=>{if(!timezone||!Number.isFinite(t))return "";try{const p=energyZoneFields(timezone,t);return p.year+"-"+p.month+"-"+p.day;}catch(_){return "";}};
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
    this.tl=null;this.ctx=null;this.today=null;this.pending=null; /* what the Costs and Today tabs show, and an editor Today asked Costs to open */
    host.addEventListener("click",e=>this.click(e));
    host.addEventListener('pointerdown',e=>{
      const grip=e.target.closest?.('.cc-grip');if(!grip||this.saving||(e.pointerType==='mouse'&&e.button!==0))return;
      clearTimeout(this.autoTimer);
      const row=grip.closest('.cc-location-details');
      window.__DEEPAL_COMPANION_UI.startReorder(e,grip,row,row.parentElement,(from,to)=>{
        this.data.profiles=this.collectProfiles(false);const [profile]=this.data.profiles.splice(from,1);this.data.profiles.splice(to,0,profile);this.renderEditor();
      },()=>this.scheduleProfileSave());
    });
    host.addEventListener("input",e=>{if(e.target.name==="reprice_since")e.target.closest(".cc-reprice")?.querySelector(".cc-reprice-confirm")?.remove(); /* a new date needs a new count before anything is sent */if(e.target.name==="total")this.manualTotal(e.target.closest("form"));if(e.target.name==="efficiency")this.paintEfficiency();if(e.target.closest("[data-cc-form]"))this.updateDirty();if(e.target.closest('[data-cc-form="profiles"]'))this.scheduleProfileSave(2000);});
    host.addEventListener("change",e=>{
      if(e.target.name==="reprice_since"){e.target.closest(".cc-reprice")?.querySelector(".cc-reprice-confirm")?.remove();return;}

      if(e.target.name==="total")this.manualTotal(e.target.closest("form"));
      if(e.target.matches("[data-cc-source]")){const group=e.target.closest(".cc-profile");group.querySelector("[data-cc-entity-field]").hidden=e.target.value==="battery";this.bindEntityPicker(group);}
      if(e.target.matches("[name=free]")&&e.target.closest(".cc-profile")){e.target.closest(".cc-profile").querySelector(".cc-paid").hidden=e.target.checked;}
      if(e.target.matches(".cc-profile [name=default]")&&e.target.checked)e.target.closest("[data-cc-form]").querySelectorAll(".cc-profile [name=default]").forEach(box=>{if(box!==e.target)box.checked=false;}); /* only one profile is suggested */
      if(e.target.matches("[name=profile]"))this.selectLocation(e.target.closest("form"));
      const group=e.target.closest('.cc-profile'),summary=group?.parentElement.querySelector('summary');
      if(summary)this.paintProfileHead(group,summary);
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
    this.closeWarned=false;this.cancelChanges();if(profiles){this.editor=null;this.renderEditor();this.onEditorClosed?.("profiles");}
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
    const previousProfiles=this.data.profiles;this.data.profiles=profiles;this.saving=true;const before=this.formState();
    const run=(async()=>{
      try{await this.save();this.noteRepriced(previousProfiles,profiles);this.formBaseline=before;this.savedOk=true;if(!this.live())return;this.updateDirty();
        if(this.formState()===before){await this.refreshShown();if(!this.live())return;const note=this.editorNode?.querySelector('[role="status"]');if(note){note.hidden=false;note.textContent=T("Saved automatically.");}this.message=T("Saved automatically.");}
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
    catch(_){this.message=T("Charging data could not be loaded from Home Assistant; showing the copy saved in this browser.");}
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
    try{await send;this.savedData=JSON.stringify(snapshot);this.onSaved?.();return true;}
    catch(error){
      const text=String(error?.message||error);
      /* the backend refused because the costs were changed elsewhere (another tab or device): nothing was saved anywhere, the local copy goes back to the last saved one and the user reloads */
      if(/changed elsewhere|reload charging settings/i.test(text)){try{if(this.savedData)localStorage.setItem(this.cacheKey,this.savedData);}catch(_){}throw Error(T("Changed elsewhere – reload"));}
      throw Error(T("Failed to save changes.")+" "+tError(text));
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
      return '<div class="cc-reprice" data-profile="'+esc(id)+'"><p>'+esc(T("The price of {0} changed. Apply it to its past charges?",profileName(p)))+'</p><label class="cc-field">'+esc(T("From"))+'<input type="date" name="reprice_since" value="'+esc(day(first))+'"></label><div class="cc-actions"><button type="button" class="cc-button primary" data-cc="reprice">'+esc(T("Apply to past charges"))+'</button></div></div>';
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
  resume(){if(!this.missedRun||this.loading||this.dirty||this.hold?.()||!this.live()||(!this.rerun&&!this.model))return false;this.missedRun=false;if(this.rerun)this.rerun();else this.refreshShown();return true;}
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
  label(r){return {unassigned:T("Choose a charging profile"),receipt:T("Entered energy"),meter:T("Measured energy"),power:T("Estimated from power"),battery:T("Estimated from battery"),fallback:T("Sensor unavailable, using battery estimate"),pending:T("Not priced")}[r.source]||"";}
  /* the costs tab timeline: no session cards and no charging summary card; both editors open in place */
  timeline(m,ctx) {
    const b=this.host.querySelector(".en-body");if(!b)return;
    const typing=this.editor==="profiles"&&b.contains(this.editorNode)&&!!this.captureUi().focus;
    m.costTimeline.paint();
    if(typing){ /* the field in use is never replaced: that would close the phone's keyboard. Only the offers under the form follow the save */
      this.editorNode.querySelectorAll(".cc-reprice").forEach(n=>n.remove());this.editorNode.insertAdjacentHTML("beforeend",this.repriceOffers());return;
    }
    b.querySelectorAll(".cc-editor").forEach(n=>n.remove());
    const editor=document.createElement("div");editor.className="cc-added cc-editor";
    /* a charge is edited under its own row, the charging profiles under their button */
    const row=this.editor&&this.editor!=="profiles"?[...b.querySelectorAll(".cct-c")].find(n=>n.dataset.charge===String(this.editor)):null;
    if(this.editor&&this.editor!=="profiles"&&!row)this.editor=null;
    const anchor=row||b.querySelector(".cct-acts")||b.querySelector(".cct");if(anchor?.matches(".cct"))anchor.append(editor);else if(anchor)anchor.after(editor);else b.append(editor);
    this.editorNode=editor;this.renderEditor();
  }
  /* every redraw keeps the place, the open location and the field in use */
  decorate(m,ctx) {
    const back=window.__DEEPAL_COMPANION_UI.holdScroll(this.host.querySelector(".en-body")),ui=this.editorNode?.isConnected?this.captureUi():null;
    this.draw(m,ctx);if(ui&&this.editorNode)this.restoreUi(ui);back();
  }
  draw(m,ctx) {
    this.model=m;this.ctx=ctx;if(m.costTimeline)return this.timeline(m,ctx);const b=this.host.querySelector(".en-body");if(!b)return;
    const graph=b.querySelector(".cc-charts");if(graph&&EN.renderChargingChart)graph.outerHTML=EN.renderChargingChart(m.chg,this.card._hass.locale?.language||"en",m.now,{fmt:ctx.fmt,currency:this.card._hass?.config?.currency});
    b.querySelectorAll(".cc-added").forEach(n=>n.remove());
    const completed=m.chg.filter(g=>!g.live),results=completed.map(g=>this.result(g)),known=results.filter(r=>r.cost!==null),total=known.reduce((n,r)=>n+r.cost,0);
    const canEdit=this.card._hass?.user?.is_admin!==false;/* the backend only lets administrators save costs */
    const top=document.createElement("div");top.className="cc-added cc-summary";
    top.innerHTML='<div><small>'+esc(T("Charging cost"))+'</small><b>'+(known.length?(known.every(r=>r.free)?(known.length<completed.length?"—":esc(T("Free charging"))):(known.length<completed.length&&!total?"—":(known.length<completed.length?"≥ ":"")+esc(this.money(total)))):"—")+'</b><small>'+known.length+"/"+completed.length+" "+esc(T("sessions priced"))+(known.some(r=>r.costEstimated)?" · ≈":"")+'</small></div>'+(canEdit?'<button class="cc-button" data-cc="profiles">'+esc(T("Charging profiles"))+' ⚙</button>':'');
    const totals=b.querySelector(".en-tot");if(this.ownTab)top.hidden=true;if(totals)totals.after(top);else b.prepend(top); /* with a Costs tab the money of the period is there, once */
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
      /* the charger side is the backend's sum too, and only when it covers every charge of the day; "≈" only when it is worked out, not measured or from a receipt */
      const side=box.querySelector(".en-dx-side");if(side&&x&&Number.isFinite(x.energy)&&x.energy>0&&x.sessions>=charges.length){side.querySelector("b").textContent=(x.energy_estimated?"≈ ":"")+new Intl.NumberFormat(this.numLocale(this.card._hass),{minimumFractionDigits:1,maximumFractionDigits:1}).format(x.energy)+" kWh";side.hidden=false;}
      slot.hidden=false;
    });
    const list=m.chg.slice().reverse();
    [...b.querySelectorAll(".en-li")].forEach((row,i)=>{
      const g=list[i];if(!g)return;const r=this.record(g),result=this.result(g),n=document.createElement("button");
      n.className="cc-added cc-session";if(canEdit)n.dataset.cc="session";else n.setAttribute("aria-disabled","true");n.dataset.start=String(g.s);
      n.dataset.costState=result.cost===null?'unpriced':result.free?'free':'paid';
      n.innerHTML='<span><span class="cc-location-name">'+esc(r?profileName(r.profile):T("Choose a charging profile"))+'</span><small>'+esc(this.label(result))+(result.energy!==null?" · "+esc(this.number(result.energy))+" kWh":"")+esc(this.energyNote(result,g))+'</small></span><span class="cc-price-badge"><span><small>'+esc(result.free?T("Free charging"):result.cost!==null?T("Cost"):g.origin==="recorder"&&!g.pricing?T("Waiting to be archived"):T("Not priced"))+'</small><b>'+(result.cost!==null?(result.estimated&&cn(r?.total)===null&&!r?.profile.free?"≈ ":"")+esc(this.money(result.cost)):esc(g.origin==="recorder"&&!g.pricing?T("Waiting to be archived"):T("Set price")))+'</b></span><i aria-hidden="true">›</i></span>';if(!canEdit)n.querySelector('.cc-price-badge i')?.remove();const group=document.createElement('div');group.className='cc-added cc-session-row';n.classList.remove('cc-added');group.append(n);
      if(this.profileRemoved(r?.profile)){const warning=document.createElement('span');warning.className='cc-removed-profile';warning.innerHTML='<ha-icon icon="mdi:map-marker-alert-outline"></ha-icon> '+esc(T("Profile removed · assign another"));n.querySelector('.cc-location-name').append(warning);}
      const curve=document.createElement('button');curve.className='cc-button cc-curve';curve.dataset.cc='curve';curve.dataset.start=String(g.s);curve.innerHTML=ico('pulse');curve.setAttribute('aria-label',T('View charging curve'));curve.title=T('View charging curve');group.append(curve);row.after(group);
    });
    const editor=document.createElement("div");editor.className="cc-added cc-editor";const anchor=this.editor&&this.editor!=="profiles"?[...b.querySelectorAll(".cc-session")].find(n=>n.dataset.start===String(this.editor)):null;(anchor?.closest('.cc-session-row')||anchor||top).after(editor);this.editorNode=editor;this.renderEditor();EN.bindChargingChart?.(b,ctx.fmt);
  }
  field(label,name,value,type="text",extra=""){return '<label class="cc-field">'+esc(label)+'<input name="'+esc(name)+'" type="'+type+'" value="'+esc(name==="efficiency"&&Number(value)===90?"":value??"")+'"'+(name==="efficiency"?' placeholder="90"':"")+' '+(type==="number"?'min="0" step="any" ':"")+extra+"></label>";}
  /* What a charge costs at a location, at the end of its line: the amount, "Free", or the amber call to set it. */
  priceTag(free,price){const DK=kit(),set=price!=null&&price!=="";return free?DK.value(T("Free"),{strong:true}):set?DK.value(this.rate(price),{strong:true}):DK.pill(T("Set price"),{tag:"span",tone:"warn"});}
  /* The closed line follows what is typed in the open location. */
  paintProfileHead(group,summary){
    const free=group.querySelector('[name=free]').checked,price=group.querySelector('[name=price]').value,used=summary.querySelector('.cc-loc-t em');
    group.parentElement.classList.toggle('is-free',free);summary.querySelector('.cc-loc-t b').textContent=group.querySelector('[name=name]').value;
    summary.querySelector('.cc-loc-ic').innerHTML=ico(free?'leaf':'bolt');summary.querySelector('.cc-loc-p').innerHTML=this.priceTag(free,price);
    used.textContent=used.dataset.used||T(!free&&price===""?"The price is missing":"No charges yet");
  }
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
      const picker=document.createElement('select');picker.setAttribute('aria-label',T('Charger sensor'));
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
  /* What the owner's receipts say about the charging loss, worked out by the backend (costs_get with efficiency). It is
     offered under the efficiency of each profile and changes nothing until it is tapped. Read once per opening. */
  async loadEfficiency(){
    if(this.efficiencyRead||!this.card._hass?.companionRequest||this.card._hass?.user?.is_admin===false)return;
    this.efficiencyRead=true;
    try{this.efficiency=(await this.card._hass.companionRequest("costs_get",{efficiency:true}))?.efficiency||null;}catch(_){this.efficiency=null;}
    if(!this.disposed&&this.editor==="profiles")this.paintEfficiency();
  }
  paintEfficiency(){
    this.editorNode?.querySelectorAll(".cc-profile").forEach(group=>{
      const box=group.querySelector(".cc-eff"),x=this.efficiency?.[this.data.profiles[Number(group.dataset.index)]?.id];if(!box)return;
      box.hidden=!Number.isFinite(x?.percent)||x.percent===(cn(group.querySelector("[name=efficiency]").value)??90);if(box.hidden){box.replaceChildren();return;}
      const percent=this.number(x.percent);
      box.innerHTML='<span>'+esc(T("Your receipts show {0}%",percent))+'<small>'+esc(T(x.own?"{0} charges of this profile with receipt energy":"{0} charges from all paid profiles with receipt energy",x.receipts))+'</small></span><button type="button" class="cc-button primary" data-cc="use-efficiency" data-percent="'+esc(x.percent)+'">'+esc(T("Use {0}%",percent))+'</button>';
    });
  }
  renderEditor() {
    if(this.editor!=="profiles")this.efficiencyRead=false; /* a receipt may change before the profiles are opened again */
    if(!this.editorNode)return;if(!this.editor){this.editorNode.innerHTML="";return;}
    const close='<button class="cc-button cc-close" data-cc="close" aria-label="'+esc(T("Close"))+'" title="'+esc(T("Close"))+'">'+ico("close")+'</button>',message=this.message?'<p class="cc-info" role="status">ⓘ '+esc(this.message)+"</p>":'<p class="cc-info" role="status" hidden></p>';
    if(this.editor==="profiles"){
      const sensorOptions=Object.entries(this.card._hass.states||{}).filter(([id,s])=>id.startsWith("sensor.")&&["Wh","kWh","W","kW"].includes(s.attributes?.unit_of_measurement)).map(([id,s])=>'<option value="'+esc(id)+'">'+esc(s.attributes?.friendly_name||id)+"</option>").join("");
      const usage={},priced=new Map((this.model?.chg||[]).filter(g=>Number.isFinite(g.pricing?.energy)).map(g=>[String(Math.round(g.s/1000)),g.pricing.energy]));
      /* kWh per profile: the backend's priced energy of the charge where it is known, else the receipt energy; a charge with neither makes the sum a lower bound ("≥"), never a silent undercount */
      for(const [key,r] of Object.entries(this.data.sessions||{})){const id=r?.profile?.id;if(id==null)continue;const u=usage[id]||(usage[id]={n:0,kwh:0,unknown:0});u.n++;const e=priced.has(key)?priced.get(key):Number(r.energy);if(Number.isFinite(e)&&e>0)u.kwh+=e;else u.unknown++;}
      const DK=kit(),num=new Intl.NumberFormat(this.ctx?.fmt?.numberLocale||this.ctx?.lang,{maximumFractionDigits:1});
      const profiles=this.data.profiles.map((p,i)=>{
        const u=usage[p.id]||{n:0,kwh:0},unset=!p.free&&p.price==null,used=u.n?(u.n===1?T("1 charge"):T("{0} charges",u.n))+(u.kwh>0?" · "+(u.unknown?"≥ ":"")+num.format(u.kwh)+" kWh":""):"";
        return '<details class="cc-location-details'+(p.free?' is-free':'')+'"><summary class="dk-row"><span class="dk-g cc-loc-ic" data-dk="charge" aria-hidden="true">'+ico(p.free?'leaf':'bolt')+'</span><span class="dk-x cc-loc-t"><b>'+esc(profileName(p))+'</b><small><em data-used="'+esc(used)+'">'+esc(used||T(unset?"The price is missing":"No charges yet"))+'</em></small></span><span class="cc-loc-p">'+this.priceTag(p.free,p.price)+'</span>'+DK.chev(true)+'</summary>'
          +'<fieldset class="cc-profile dk" data-index="'+i+'"><legend class="dk-sr">'+esc(profileName(p))+'</legend>'+this.field(T("Name"),"name",p.name||profileName(p))
          +DK.list([DK.row({tag:"label",title:T("Free charging"),end:DK.toggle(T("Free charging"),!!p.free,{attrs:{name:"free"}})}),DK.row({tag:"label",title:T("Suggest for new charges"),end:DK.toggle(T("Suggest for new charges"),!!p.default,{attrs:{name:"default"}})})])
          +'<div class="cc-paid"'+(p.free?' hidden':'')+'><div class="cc-grid">'+this.field(this.unit()+"/kWh","price",p.price,"number",'inputmode="decimal"')+'<label class="cc-field">'+esc(T("Energy source"))+'<select name="source" data-cc-source>'+this.options(p.source)+'</select></label><div data-cc-entity-field'+(p.source==="battery"?' hidden':'')+'><input type="hidden" name="entity" value="'+esc(p.entity||'')+'"><div class="cc-entity-picker"></div><small class="cc-entity-name"></small></div></div></div>'
          +this.field(T("Battery estimate efficiency (%)"),"efficiency",p.efficiency,"number",'min="1" max="100" inputmode="decimal"')+'<div class="cc-eff" hidden></div>'+DK.note(T("Efficiency applies only to battery-based estimates. Charger and receipt energy are used as measured."))
          +'<button type="button" class="cc-button danger" data-cc="remove-profile">'+esc(T("Delete charging profile"))+'</button></fieldset></details>';}).join("");
      this.editorNode.innerHTML='<form class="dk" data-cc-form="profiles"><div class="cc-editor-head"><b>'+esc(T("Charging profiles"))+'</b>'+close+'</div><datalist id="cc-sensors">'+sensorOptions+'</datalist>'+(profiles?'':DK.note(T("There are no locations yet.")))+'<div class="cc-profiles dk-list">'+profiles+'</div>'+DK.add(T("Add location"),{"data-cc":"add"})+message+DK.note(T("Charges that are already done keep their price."))+'</form>'+this.repriceOffers();
      this.paintEfficiency();this.loadEfficiency();
    } else {
      const g=this.model.chg.find(g=>String(g.s)===String(this.editor));if(!g){this.editor=null;return;}const r=this.record(g),p=r?.profile,result=this.result(g);
      const locations=this.data.profiles.map(x=>{
        const rate=x.free?T("Free"):cn(x.price)!==null?this.rate(x.price):T("Price not set");
        return '<option value="'+esc(x.id)+'"'+(x.id===p?.id?" selected":"")+">"+esc(profileName(x)+" · "+rate)+"</option>";
      }).join("")+'<option value="__manual__"'+(p?.id==="manual"?" selected":"")+'>'+esc(T("Manual charge (no profile)"))+"</option>";
      const advanced=this.field(this.unit()+"/kWh","price",p?.price,"number")+'<label class="cc-check"><input name="free" type="checkbox" role="switch" class="sw"'+(p?.free?" checked":"")+">"+esc(T("Free charging"))+"</label>"+this.field(T("Receipt energy (kWh), optional"),"energy",r?.energy,"number")+this.field(T("Total paid ({0}), optional",this.unit()),"total",r?.total,"number");
      this.editorNode.innerHTML='<form data-cc-form="session"><div class="cc-editor-head"><b>'+esc(T("Edit charging session"))+" · "+esc(this.ctx.fmt.hm(g.s))+"</b>"+close+'</div><label class="cc-field cc-location">'+esc(T("Charging profile"))+'<select name="profile"><option value="">'+esc(T("Choose a charging profile"))+"</option>"+locations+'</select></label><p class="cc-hint">'+esc(T("The selected charging profile supplies the price or free charging."))+'</p><details class="cc-advanced"'+(p?.id==="manual"||cn(r?.energy)!==null||cn(r?.total)!==null?" open":"")+'><summary>'+esc(T("Receipt or manual correction"))+'</summary><div class="cc-grid">'+advanced+'</div><p class="cc-hint">'+esc(T("Enter {0}/kWh and kWh, or only the total paid. The total wins if both are entered.",this.unit()))+'</p></details><div class="cc-actions"><button class="cc-button" data-cc="cancel">'+esc(T("Cancel changes"))+'</button><button class="cc-button primary" data-cc="save-session">'+esc(T("Save changes"))+"</button></div>"+message+"</form>";
    }
    if(this.editor!=='profiles'&&this.profileRemoved(this.record(this.model.chg.find(g=>String(g.s)===String(this.editor)))?.profile)){const notice=document.createElement('p');notice.className='cc-info cc-removed-profile';notice.setAttribute('role','note');notice.textContent=T("This charging profile was removed. The profile details and cost are kept. Pick another charging profile to reassign it.");this.editorNode.querySelector('.cc-location').after(notice);}
    this.editorNode.querySelectorAll('.cc-location-details').forEach(details=>{let toPrice=false;
      details.querySelector('summary').addEventListener('click',e=>{toPrice=!details.open&&!!e.target.closest('.dk-pill');});
      details.addEventListener('toggle',()=>{
        if(!details.open)return;
        this.editorNode.querySelectorAll('.cc-location-details').forEach(other=>{if(other!==details)other.open=false;});
        if(toPrice){toPrice=false;details.querySelector('[name=price]')?.focus();}
      });
    });
    this.editorNode.querySelector("form")?.addEventListener("submit",e=>e.preventDefault());
    this.editorNode.querySelectorAll(".cc-profile").forEach(group=>this.bindEntityPicker(group));
    window.__DEEPAL_COMPANION_UI?.enhanceChoices(this.editorNode,this.card._hass);
    this.bindProfileNames();
    this.editorNode.querySelectorAll('.cc-location-details>summary').forEach(summary=>{
      const grip=document.createElement('button');grip.type='button';grip.className='dk-ib cc-grip';grip.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+[9,15].map(x=>[5,9.7,14.3,19].map(y=>'<circle cx="'+x+'" cy="'+y+'" r="1.4"/>').join('')).join('')+'</svg>';grip.setAttribute('aria-label',T('Reorder')+': '+(summary.querySelector('.cc-loc-t b')?.textContent||''));grip.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
      grip.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key)||this.saving)return;e.preventDefault();const row=summary.parentElement,rows=[...row.parentElement.children],from=rows.indexOf(row),to=from+(e.key==='ArrowUp'?-1:1);if(to<0||to>=rows.length)return;this.data.profiles=this.collectProfiles(false);const [profile]=this.data.profiles.splice(from,1);this.data.profiles.splice(to,0,profile);this.renderEditor();this.editorNode.querySelectorAll('.cc-grip')[to]?.focus();this.scheduleProfileSave();});summary.prepend(grip);
    });
    this.formBaseline=this.formState();this.updateDirty();
  }
  /* A total paid belongs to the chosen charging profile, so the station is kept; only a charge without one becomes a manual
     charge. An amount was paid, so Free goes off, and comes back when the total is emptied again. */
  manualTotal(form){
    if(!form?.elements.total)return;
    const profile=form.elements.profile,free=form.elements.free;
    if(cn(form.elements.total.value)===null){if(form.dataset.wasFree){free.checked=true;delete form.dataset.wasFree;}return;}
    if(free.checked){form.dataset.wasFree="1";free.checked=false;}
    if(!profile.value){form.elements.price.value='';profile.value='__manual__';if(profile._compPicker)profile._compPicker.value='__manual__';}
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
    delete form.dataset.wasFree;
    const id=form.elements.profile.value,old=this.record(this.model.chg.find(g=>String(g.s)===String(this.editor)));
    if(id==="__manual__"){
      form.elements.price.value=old?.profile?.id==="manual"?old.profile.price??"":"";
      form.elements.free.checked=old?.profile?.id==="manual"?!!old.profile.free:false;
      form.querySelector(".cc-advanced").open=true;return;
    }
    const p=this.data.profiles.find(p=>p.id===id);if(!p)return;
    form.elements.price.value=p.price??"";form.elements.free.checked=!!p.free;
    if(form.elements.total&&p.free)form.elements.total.value=""; /* a typed total goes with the new profile, except to a free one */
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
      const notice=document.createElement('div');notice.className='cc-delete-confirm';notice.setAttribute('role','group');notice.setAttribute('aria-label',T('Delete charging profile'));
      notice.innerHTML='<p>'+esc(T("Delete this charging profile? Existing charging sessions and saved costs will be kept."))+'</p><button type="button" class="cc-button" data-cc="remove-cancel">'+esc(T("Cancel"))+'</button> <button type="button" class="cc-button danger" data-cc="remove-confirm">'+esc(T("Delete charging profile"))+'</button>';group.append(notice);notice.querySelector('button').focus();return;
    }
    if(action==='use-efficiency'){
      const input=button.closest('.cc-profile').querySelector('[name=efficiency]');input.value=button.dataset.percent;
      for(const type of ['input','change'])input.dispatchEvent(new Event(type,{bubbles:true}));input.focus({preventScroll:true});return;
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
        const module=await import('/deepal_companion/frontend/charging-curve.js?v=2.3.0&rev=20261230-32');if(!this.host.isConnected)return;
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
    if(action==="profiles"||action==="session"){this.editor=action==="profiles"?"profiles":button.dataset.start;this.message="";this.dirty=false;const anchor=action==="session"?(button.closest('.cc-session-row,.cct-c')||button):this.host.querySelector(".cc-summary,.cct-acts");if(anchor)anchor.after(this.editorNode);this.renderEditor();window.__DEEPAL_COMPANION_UI.reveal(this.editorNode);return;}
    if(action==="cancel"){this.cancelChanges();return;}
    if(action==="close"){await this.closeEditor();return;}
    if(this.saving)return;
    button.disabled=true;
    try {
      if((action==="save-profiles"||action==="save-session")&&!this.editorNode.querySelector("form").reportValidity())return;
      if(action==="add"){this.data.profiles=this.collectProfiles();if(this.data.profiles.length>=12)throw Error("Maximum 12 locations.");this.data.profiles.push({id:"place_"+Date.now(),name:T("New location"),price:null,free:false,source:"battery",entity:"",efficiency:90});this.dirty=true;this.renderEditor();
        /* the new location is open, in view and ready for its name */
        const added=[...this.editorNode.querySelectorAll('.cc-location-details')].at(-1),name=added.querySelector('[name=name]');added.open=true;name.focus({preventScroll:true});name.select();window.__DEEPAL_COMPANION_UI.reveal(added);
        this.scheduleProfileSave();return;}
      if(action==="save-profiles"){const previousProfiles=this.data.profiles;this.data.profiles=this.collectProfiles();this.noteRepriced(previousProfiles,this.data.profiles);}
      if(action==="save-session"){
        this.manualTotal(this.editorNode.querySelector("form"));
        const form=this.editorNode.querySelector("form"),g=this.model.chg.find(g=>String(g.s)===String(this.editor)),id=form.elements.profile.value,p=id==="__manual__"?{id:"manual",name:"",price:null,free:false,source:"battery",entity:"",efficiency:90}:this.data.profiles.find(p=>p.id===id);
        if(!p||!g)throw Error(T("Choose a charging profile first."));
        if(id==="__manual__"&&!form.elements.free.checked&&cn(form.elements.price.value)===null&&cn(form.elements.total.value)===null)throw Error(T("Enter a price per kWh or a total paid."));
        const previous=this.record(g),{default:_suggested,...snapshot}=id==="__manual__"&&previous?.profile?.id==="manual"?previous.profile:p; /* the profile as it is now (a manual charge keeps its own); price and free come from the form; never the suggestion flag */
        if(form.elements.free.checked&&cn(form.elements.total.value)>0)throw Error(T("Leave Total paid empty for a free session."));
        this.data.sessions[String(Math.round(g.s/1000))]={start:g.s,capacity:previous?.capacity||this.ctx.cap,profile:{...snapshot,price:cn(form.elements.price.value),free:form.elements.free.checked},energy:cn(form.elements.energy.value),total:cn(form.elements.total.value)};
      }
      this.saving=true;this.editorNode.querySelectorAll("[data-cc]").forEach(node=>node.disabled=true);
      await this.save();if(action==="save-session")this.message=T("Charging session updated.");this.dirty=false;await this.refreshShown();
    } catch(error){this.message=tError(error.message);const status=this.editorNode.querySelector('[role="status"]');if(status){status.hidden=false;status.textContent=this.message;}}
    finally{this.saving=false;button.disabled=false;this.editorNode.querySelectorAll("[data-cc]").forEach(node=>node.disabled=false);}
  }
}

/* the shared window building blocks (source/ui/design-kit.js), handed over by the card bundle */
const kit = () => window.__DEEPAL_COMPANION_UI.kit;
EN.ChargingCosts = ChargingCosts;
EN.styles = (window.__DEEPAL_COMPANION_UI?.controlsCss || "") + PCSS;
const LOAD = () => K.loaderHtml("bolt");
function renderEnergyGraph(m,ctx){
  m={...m,batt:chartSeries(m.batt),fuel:chartSeries(m.fuel)};
  const nl=ctx.fmt?.numberLocale||ctx.lang,f=(n)=>new Intl.NumberFormat(nl,{maximumFractionDigits:1}).format(n),fu=m.fuel.length>0&&ctx.hasFuel;
  const W=Math.max(300,Math.min(1440,Number(ctx.chartWidth)||340)),H=W>700?360:W>420?340:300,L=36,R=12,top=26,ph=H-82,bottom=top+ph,track=bottom+17,pw=W-L-R;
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
  for(const level of axis.ticks)svg+=`<line class="en-yt" x1="${L}" x2="${W-R}" y1="${Y(level)}" y2="${Y(level)}" stroke="currentColor"/><text x="${L-8}" y="${Y(level)+4}" text-anchor="end" style="font-size:10px">${level}%</text>`;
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
  if(battery.length>1){const path=mono(battery),last=battery[battery.length-1];svg+=`<path class="en-batt-fill" d="${path} L${last[0]} ${bottom} L${battery[0][0]} ${bottom} Z" fill="url(#${uid})"/><path class="en-batt" d="${path}" fill="none" stroke="${CL_LINE}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="4" fill="${CL_LINE}" stroke="var(--ds-card,var(--card-background-color))" stroke-width="2"/>`;const v=at(m.batt,tEnd);if(Number.isFinite(v))edge.push({y:last[1],x:last[0],text:f(v)+"%",color:CL_LINE});}
  if(showF){const petrol=curve(m.fuel);if(petrol.length>1){const last=petrol[petrol.length-1];svg+=`<path class="en-fuel" d="${mono(petrol)}" fill="none" stroke="${CL_FUEL}" stroke-width="2" stroke-dasharray="6 5" stroke-linejoin="round" stroke-linecap="round"/>`;const v=at(m.fuel,tEnd);if(Number.isFinite(v))edge.push({y:last[1],x:last[0],text:f(v)+"%",color:CL_FUEL});}}
  /* BF-22J: the latest value of each visible line at its right end, pushed apart when the two would overlap */
  edge.sort((a,b)=>a.y-b.y);for(let i=1;i<edge.length;i++)if(edge[i].y-edge[i-1].y<13)edge[i].y=edge[i-1].y+13;
  for(const e of edge){const right=e.x>W-R-34;svg+=`<text class="en-edge" x="${right?e.x-8:e.x+8}" y="${Math.min(bottom-2,Math.max(top+10,e.y-7))}" text-anchor="${right?"end":"start"}" style="fill:${e.color};font-size:11px;font-weight:700">${esc(e.text)}</text>`;}
  /* BF-22I: the activity timeline, thicker, each block names what it was and when */
  svg+=`<rect x="${L}" y="${track}" width="${pw}" height="10" rx="5" fill="var(--energy-parked)" opacity=".35"><title>${esc(T("Parked"))}</title></rect>`;
  for(const [list,color]of [[m.drv,null],[m.chg,CL_OK]])for(const g of list.filter(g=>g.e>t0&&g.s<t0+span)){const label=color?T("Charging")+(typeof g.dc==="boolean"?" "+(g.dc?"DC":"AC"):""):fu&&g.fuel>0?petrolDrive():T("Driving");svg+=`<rect class="en-seg" x="${X(g.s)}" y="${track}" width="${Math.max(3,X(g.e)-X(g.s))}" height="10" rx="5" fill="${color||(fu&&g.fuel>0?CL_FUEL:CL_DRV)}"><title>${esc(label+" · "+span_(g.s,g.live?m.now:g.e))}</title></rect>`;}
  svg+=`<g class="en-cur" visibility="hidden"><line y1="${top}" y2="${track+10}" stroke="var(--ds-fg)" stroke-opacity=".5" stroke-dasharray="3 4"/><circle r="4" cy="0" fill="${CL_LINE}" stroke="var(--ds-card,var(--card-background-color))" stroke-width="2"/></g></svg>`;
  const head=energyChartHead(m,ctx,{fu,showB,showF,yMode,t0,tEnd,bw,fw}),title=T(fu?"Battery & Petrol History":"Battery History");
  return `<section class="en-card energy-chart-block"><div class="en-card-hd">${ico("battery")}<h3>${esc(title)}</h3></div><div class="en-chead">${head.tools}</div><div class="en-cw">${svg}<div class="en-tip" hidden></div></div><div class="en-leg"><span><i style="background:${CL_OK}"></i>${esc(T('Charging'))} (kWh)</span><span><i style="background:${CL_DRV}"></i>${esc(T('Driving'))}</span>${fu?`<span><i style="background:${CL_FUEL}"></i>${esc(petrolDrive())}</span>`:''}<span><i style="background:var(--energy-parked)"></i>${esc(T('Parked'))}</span></div><p class="hint en-zoom">${window.__DEEPAL_COMPANION_UI.chartTapHint()}</p>${head.stats}</section>`;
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
  const stats=`<div class="en-stats">${stat("lo","Lowest",low)}${stat("hi","Highest",high)}${stat("la","Latest",latest)}${o.fu?stat("fu","Petrol",fuelLatest):""}</div>`;
  const tools=`<div class="en-tools"><div class="en-series" role="group" aria-label="${esc(T("Series"))}">${sw("batt","Battery",o.showB,CL_LINE,false)}${o.fu?sw("fuel","Petrol",o.showF,CL_FUEL,true):""}</div>`
    +`<div class="en-axis" role="group" aria-label="${esc(T("Y axis"))}"><button type="button" data-enaxis="auto" aria-pressed="${o.yMode==="auto"}" title="${esc(T("Fit the axis to the visible readings"))}">${esc(T("Auto"))}</button><button type="button" data-enaxis="full" aria-pressed="${o.yMode==="full"}" title="${esc(T("Show 0 to 100 %"))}">0–100%</button></div></div>`;
  return {stats,tools};
}

/* Per day list: one card per day, sortable headers (Day · km · Consumption · Charged), today tinted in the theme colour.
   Top tier: day, km, consumption (+ total kWh), charged. Bottom tier: the battery of the day (start → end), trips and driving time, the charge
   box (each charge with its own levels, duration, kWh to the battery; the day's backend charging cost and charger kWh are added by ChargingCosts.decorate through data-dx) and, plug-in
   hybrid only, one fuel line (fuel consumed, refuelling the backend recorded that day). No expanding, no petrol column. */
function perDayTable(m, ctx, f, lbl) {
  const { hasFuel, now } = ctx, U = ctx.U || KM_UNITS, fmt = ctx.fmt, today = fmt.dayStart(now), yday = fmt.dayStart(now, -1);
  const weekday = (t) => fmt.weekdayShort?.(t) || "";
  const refuels = new Map(), rf = ctx.refuels;
  for (const row of rf?.rows || []) { if (!Number.isFinite(row?.t) || !(row.litres > 0)) continue; const key = dayKey(row.t, m.timezone), x = refuels.get(key) || { litres: 0 }; x.litres += row.litres; refuels.set(key, x); }
  /* the amount paid that day is the backend's sum (refuel_list day_totals); a day it left out (unpriced or mixed currencies) or an older backend: no cost line */
  const paidOn = (t) => { const x = rf?.dayTotals?.[energyDateKey(t, m.timezone)]; return x && Number.isFinite(x.total) && rf.money ? rf.money(x.total, x.currency) : ""; };
  const fu = !!hasFuel, fuelRate = fu && !!m.fuelUsed; /* fuel consumed only when the volume really dropped while driving */
  const per100 = (d) => d.batteryUsed > 0 && d.km >= RATE_MIN_KM * U.k ? d.batteryUsed / d.km * 100 : null;
  const bat = (d) => batteryPer100 ? per100(d) : (d.batteryUsed > 0 ? d.batteryUsed : null);
  const val = { day: (d) => d.t, km: (d) => d.km > 0 ? d.km : null, chg: (d) => d.n ? (d.kwh > 0 ? d.kwh : 0) : null, bat };
  const sortK = val[daySort.k] ? daySort.k : "day", dir = sortK === daySort.k ? daySort.dir : -1;
  const rows = m.days.filter((d) => d.t <= now).sort((a, b) => { const x = val[sortK](a), y = val[sortK](b); if (x === null && y === null) return b.t - a.t; if (x === null) return 1; if (y === null) return -1; return x === y ? b.t - a.t : (x - y) * dir; });
  const unit = batteryPer100 ? "kWh/" + U.per : "kWh";
  const head = (k, label, inner) => { const on = sortK === k, arrow = on ? ico(dir < 0 ? "down" : "up", "en-sa") : ""; return `<span role="columnheader" aria-sort="${on ? (dir < 0 ? "descending" : "ascending") : "none"}"><button type="button" class="en-sh${on ? " on" : ""}" data-ensort="${k}" aria-label="${esc(T("Sort by {0}", label))}" title="${esc(T("Sort by {0}", label))}">${inner}${arrow}</button></span>`; };
  const dash = '<span class="z">–</span>', litresOf = (v) => rf?.fm?.litres ? rf.fm.litres(v) : f(v, 1) + " L";
  const smallLitres = (v) => (v > 0 && v < 0.1 ? f(v, v < 0.01 ? 3 : 2) + " L" : litresOf(v));
  const fuelRateText = (v) => f(v, v > 0 && v < 0.1 ? 2 : 1);
  const mins = (n) => { n = Math.max(1, Math.round(n)); return n >= 60 ? `${Math.floor(n / 60)}${T("h")} ${n % 60}′` : `${n}′`; };
  let h = `<div class="en-pd" data-sort="${sortK}"><h4>${esc(T("Per day"))}</h4><div class="en-pd-t" role="table" aria-label="${esc(T("Per day"))}"><div class="en-tb h" role="row">`
    + head("day", T("Day"), `<span class="en-dl">${esc(T("Day"))}</span>`)
    + head("km", U.t("Km"), `<span class="en-hl">${U.d}</span>`)
    + head("bat", T("Consumption"), `<span class="en-hl bu">${esc(T("Consumption"))}</span>`)
    + head("chg", T("Charged"), `<span class="en-hl ok" title="${esc(T("Added to battery"))}">${esc(T("Charged"))}</span>`) + `</div>`;
  rows.forEach((d) => {
    const key = fmt.dayStart(d.t), isToday = key === today, wd = key === today || key === yday ? "" : weekday(d.t), b = bat(d), r = refuels.get(d.key);
    const fuelUsed = fuelRate && d.fuel > 0, fuelMark = fu && (fuelUsed || !!r) ? `<i class="en-fdot" role="img" title="${esc(T("Petrol"))}" aria-label="${esc(T("Petrol"))}"></i>` : "";
    const chg = d.n ? `<span class="ok">${d.kwh > 0 ? esc(f(d.kwh, 1)) + " <small>kWh</small>" : "✓"}</span>` : dash;
    const cons = b !== null ? `<span class="en-cn"><b>${esc(f(b, 1))} <small>${esc(unit)}</small></b>${batteryPer100 && d.batteryUsed > 0 ? `<small>${esc(T("{0} kWh total", f(d.batteryUsed, 1)))}</small>` : ""}</span>` : d.batteryUsed > 0 ? `<span class="en-cn"><b>${esc(f(d.batteryUsed, 1))} <small>kWh</small></b></span>` : dash; /* a short day keeps its total */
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
    if (Number.isFinite(s0) && Number.isFinite(s1)) left += `<span class="soc">${esc(T(isToday ? "Battery today" : "Battery of the day"))} ${esc(f(s0, 0))}% → ${esc(f(s1, 0))}%</span>`;
    if (trips.length) left += `<span>${esc(T(trips.length === 1 ? "{0} trip" : "{0} trips", trips.length))} · ${esc(driveMin >= 59.5 ? T("{0} h {1} min driving", Math.floor(Math.round(driveMin) / 60), Math.round(driveMin) % 60) : T("{0} min driving", Math.max(1, Math.round(driveMin))))}</span>`;
    const dur = chMin > 0 ? mins(chMin) : "";
    /* each charge has its own line with its own levels (the battery of the day is another figure); the amounts are the day's totals */
    const chargeLine = (g) => `<span class="en-dxl"><span aria-hidden="true">${ico("bolt")}</span><span class="bd">${g.dc ? "DC" : "AC"}</span>${Number.isFinite(g.from) && Number.isFinite(g.to) ? `<span class="en-dxs">${esc(f(g.from, 0))}% → ${esc(f(g.to, 0))}%</span>` : ""}</span>`;
    const lines = dayCharges.map(chargeLine), dxr = (label, value) => `<div class="en-dxr">${label}${value}</div>`;
    const cost = `<span class="en-dx-cost" data-dur="${esc(dur)}" data-dur-kind="${allActive ? "active" : "session"}" title="${esc(allActive ? T("Charging time") : T("Session duration"))}"${dur ? "" : " hidden"}><b>${esc(dur)}</b></span>`;
    const pill = d.n ? `<div class="en-dxc">${lines.length > 1 ? lines.map((line) => dxr(line, "")).join("") + dxr(`<span class="l">${esc(T("{0} charges", lines.length))}</span>`, cost) : dxr(lines[0] || `<span class="l">${esc(T("Charging"))}</span>`, cost)}`
      + (d.kwh > 0 ? dxr(`<span class="l">${esc(T("Added to battery"))}</span>`, `<b>${esc(f(d.kwh, 1))} kWh</b>`) : "")
      + `<div class="en-dxr en-dx-side" hidden><span class="l">${esc(T("From charger"))}</span><b></b></div></div>` : "";
    /* two lines: the petrol used (drop icon) and the petrol added (pump icon), each with its own details */
    const fline = (icon, parts) => `<span class="en-dxf"><span aria-hidden="true">${ico(icon)}</span><span>${esc(parts.join(" · "))}</span></span>`;
    let fuel = "";
    if (fuelUsed) {
      const est = !!d.fuelEstimated, fc = [T("Fuel consumed") + " " + (est ? "≈ " : "") + (est ? smallLitres(d.fuel) : litresOf(d.fuel))];
      if (est && d.fuelProvisional) fc.push(T("Awaiting fuel reading"));
      fuel += fline("drop", fc);
    }
    if (fu && r) { const fa = [T("Fuel added") + " " + litresOf(r.litres)], cost = paidOn(d.t); if (cost) fa.push(T("Refuelling cost") + " " + cost); fuel += fline("fuel", fa); }
    if (left || pill || fuel) h += `<div class="en-dx" role="cell" data-dx="${esc(d.key)}">${left ? `<span class="en-dxm">${left}</span>` : ""}${pill}${fuel}</div>`;
    h += `</div>`;
  });
  /* the shown period: all petrol used (also what no day could be given) over all kilometres, electric ones included */
  const sumKm = m.days.reduce((a, d) => a + (d.km > 0 ? d.km : 0), 0), sumFuel = m.days.reduce((a, d) => a + (d.fuel > 0 ? d.fuel : 0), 0) + (m.fuelModel?.unallocatedInPeriod || 0);
  const avgText = fuelRate && sumFuel > 0 && sumKm > FUEL_AVG_MIN_KM * U.k ? U.t("≈ {0} L/100 km (average)", fuelRateText(sumFuel / sumKm * 100)) : "";
  const fmo = m.fuelModel;
  const unal = fmo && fmo.unallocatedInPeriod > 0 ? `<p class="hint en-fuel-unalloc">${esc(T("Unallocated fuel: {0}", smallLitres(fmo.unallocatedInPeriod)))}</p>` : "";
  const note = !(fmo && fmo.estimated) ? "" : fmo.incomplete ? T("Some fuel estimates are incomplete because sensor data is missing.") : fmo.awaiting ? T("Some fuel estimates are awaiting updated fuel readings.") : "";
  const inc = note ? `<p class="hint en-fuel-incomplete">${esc(note)}</p>` : "";
  h += `</div>${avgText ? `<p class="hint en-fuel-avg" title="${esc(U.t("Petrol used in this period divided by all its kilometres, including the electric ones."))}">${esc(avgText)}</p>` : ""}${unal}${inc}<div class="en-pd-u"><span title="${esc(T("Added to battery"))}">${esc(T("Charged"))} kWh</span><button type="button" class="en-tog" data-entoggle aria-pressed="${batteryPer100}" title="${esc(U.t("Tap to switch between kWh and kWh/100 km"))}">${ico("battery")}${unit}</button></div></div>`;
  return h;
}
function view(m, ctx) {
  const { lang, cap, st, hasFuel, now } = ctx, U = ctx.U || KM_UNITS, nl = ctx.fmt?.numberLocale || lang, f = (n, d) => new Intl.NumberFormat(nl, { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
  const hm = (t) => ctx.fmt.hm(t);
  const wd = (t) => ctx.fmt.dm(t);
  const lbl = (t) => { const key=ctx.fmt.dayStart(t);return key===ctx.fmt.dayStart(now)?T("Today"):key===ctx.fmt.dayStart(now,-1)?T("Yesterday"):wd(t); };
  const v = (id) => { const s = st[id]; return s ? s.state : undefined; };
  const unitOf = (id) => st[id]?.attributes?.unit_of_measurement || "km"; /* shownStates: the ranges are in the unit of the odometer */
  const bat = (() => { const x = num(v("batt")), g = m.batt.length ? m.batt[m.batt.length - 1][1] : NaN; return (!Number.isFinite(x) || (x === 0 && g > 5)) && Number.isFinite(g) ? g : x; })(), range = num(v("range")), fuelPct = num(v("fuel")), fuelRange = num(v("fuelRange")), liveSeg = m.chg.find((g) => g.live);
  const acN = num(v("ac")), dcN = num(v("dc")), curA = Math.max(Number.isFinite(acN) ? acN : 0, Number.isFinite(dcN) ? dcN : 0);
  const chgNow = !!liveSeg || curA > CHG_A, on = v("pow") === "on";
  /* 1. current state */
  let h = "";
  const end = chgNow ? window.__DEEPAL_COMPANION_UI?.chargeEnd?.(Number.isFinite(bat) ? bat : null, true, v("left"), ctx.target, now) : null;
  /* 1. vehicle status: one shared surface (state, then Battery · Petrol · Range), then the last charge */
  const last = m.chg.filter((g) => !g.live).slice(-1)[0], okSoc = !!last && Number.isFinite(last.from) && Number.isFinite(last.to);
  const rangeLabel = hasFuel ? T("Electric range") : T("Range"); /* a car with fuel has an electric range and, where reported, a fuel range */
  const metric = (label, value, unit, extra) => `<div class="en-m"><small>${esc(label)}</small><b>${value}${unit ? `<i>${esc(unit)}</i>` : ""}</b>${extra ? `<em>${esc(extra)}</em>` : ""}</div>`;
  if (!ctx.cur || ctx.tabs) { /* another period: the status describes now, so it stays out; with the Today tab it lives there */ } else {
    const state = chgNow ? [ico("bolt"), T("Charging")] : on ? [ico("engine"), T("Vehicle on")] : [ico("info"), T("Parked")];
    const meta = chgNow ? [liveSeg && liveSeg.dc ? "DC" : "AC", curA > 0 ? `${f(curA, 0)} A` : "", end?.eta ? (end.pct < 100 ? T("{0}% at ~{1}", end.pct, hm(end.eta.getTime())) : T("Full at {0}", hm(end.eta.getTime()))) : ""].filter(Boolean).join(" · ") : "";
    h += `<section class="en-now${chgNow ? " chg" : ""}" aria-label="${esc(T("Vehicle status"))}"><div class="en-st"><span class="s">${state[0]}${esc(state[1])}</span><small>${esc(meta)}</small></div><div class="en-metrics">`
      + metric(T("Battery"), Number.isFinite(bat) ? esc(f(bat, 0)) + "%" : "–")
      + (hasFuel ? metric(T("Petrol"), Number.isFinite(fuelPct) ? esc(f(fuelPct, 0)) + "%" : "–") : "")
      + metric(rangeLabel, Number.isFinite(range) ? esc(f(range, 0)) : "–", unitOf("range"), hasFuel && Number.isFinite(fuelRange) ? T("Fuel range") + " " + f(fuelRange, 0) + " " + unitOf("fuelRange") : "")
      + `</div>`;
    h += chgNow && liveSeg
      ? `<div class="en-last"><b>${esc(T("Charging"))}</b><span>${Number.isFinite(liveSeg.from) ? esc(T("From {0}% at {1}", f(liveSeg.from, 0), hm(liveSeg.s))) : esc(hm(liveSeg.s))}${liveSeg.kwh ? ` · <i class="ok">+${esc(f(liveSeg.kwh, 1))} kWh</i>` : ""}</span></div>`
      : last
        ? `<div class="en-last"><b>${esc(T("Last charge"))}</b><span>${esc(lbl(last.s))} · ${esc(hm(last.s))}–${esc(hm(last.e))}</span><span>${okSoc ? `${esc(f(last.from, 0))}% → ${esc(f(last.to, 0))}%` : ""}${okSoc && last.kwh ? " · " : ""}${last.kwh ? `<i class="ok">${esc(f(last.kwh, 1))} kWh</i> ${esc(T("Added to battery"))}` : ""}</span></div>`
        : `<div class="en-last"><span>${esc(T("No charge in the period shown."))}</span></div>`;
    h += `</section>`;
  }
  { /* 2. period: the shared selector, then distance, consumption, energy and (plug-in hybrid) petrol of the period */
    const km = m.days.reduce((a, d) => a + (d.km > 0 ? d.km : 0), 0), kwh = m.chg.reduce((a, g) => a + (g.kwh > 0 ? g.kwh : 0), 0), used = m.days.reduce((a, d) => a + (d.batteryUsed > 0 ? d.batteryUsed : 0), 0);
    const petrol = hasFuel && m.fuelUsed ? m.days.reduce((a, d) => a + (d.fuel > 0 ? d.fuel : 0), 0) + (m.fuelModel?.unallocatedInPeriod || 0) : 0, near = m.fuelModel?.estimated ? "≈ " : "";
    /* the same arithmetic as the day list below: battery used over all kilometres, only from RATE_MIN_KM */
    const tile = (label, value, unit, sub, cls = "", tip = "") => `<div${tip ? ` title="${esc(tip)}"` : ""}>${esc(label)}<b${cls ? ` class="${cls}"` : ""}>${value}${unit ? ` <i>${esc(unit)}</i>` : ""}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
    const rate = used > 0 && km >= RATE_MIN_KM * U.k;
    h += `<section class="en-card en-period"><div class="en-nav"></div><div class="en-tot" data-n="${petrol > 0 ? 4 : 3}">`
      + tile(T("Distance driven"), esc(f(km, 0)), U.d)
      + tile(T("Consumption"), rate ? esc(f(used / km * 100, 1)) : used > 0 ? esc(f(used, 1)) : "–", rate ? "kWh/" + U.per : used > 0 ? "kWh" : "", rate ? T("{0} kWh total", f(used, 1)) : "", "bu")
      + tile(T("Energy added"), kwh > 0 ? esc(f(kwh, 1)) : "–", kwh > 0 ? "kWh" : "", T(m.chg.length === 1 ? "1 charge" : "{0} charges", m.chg.length), "ok", T("Added to battery"))
      + (petrol > 0 ? tile(T("Fuel consumed"), near + esc(f(petrol, petrol < 1 ? 2 : 1)), "L", km > FUEL_AVG_MIN_KM * U.k ? U.t("≈ {0} L/100 km (average)", f(petrol / km * 100, petrol / km * 100 < 0.1 ? 2 : 1)) : "", "fu", U.t("Petrol used in this period divided by all its kilometres, including the electric ones.")) : "")
      + `</div></section>`;
  }
  /* 3. the day list and the charges, then the battery chart and the calculation notes, both folded */
  const fu = m.fuelUsed && hasFuel;
  const sec = (key, icon, title, sub, inner) => `<details class="en-sec" data-en-sec="${key}"${secOpen[key] ? " open" : ""}><summary><i class="en-sic" aria-hidden="true">${ico(icon)}</i><span class="en-stt"><b>${esc(title)}</b><small>${esc(sub)}</small></span><span class="en-chv" aria-hidden="true">${ico("chevd")}</span></summary><div class="en-sec-body">${inner}</div></details>`;
  h += `<div class="en-grid"><div class="en-col main">` + sec("daily", "pulse", T("Per day"), T("Trips and consumption"), perDayTable(m, ctx, f, lbl)) + `</div><div class="en-col side">`;
  const kwhAll = m.chg.reduce((a, g) => a + (g.kwh > 0 ? g.kwh : 0), 0), outer = h; h = '<div class="en-sessions">';
  if (!m.chg.length) h += `<p class="hint">${esc(T("No charges in the period shown."))}</p>`;
  m.chg.slice().reverse().forEach((g) => {
    const act = Number.isFinite(g.active_ms), dur = Math.round((act ? g.active_ms : g.e - g.s) / 60e3), dh = dur >= 60 ? `${Math.floor(dur / 60)}${T("h")} ${dur % 60}′` : `${dur}′`;
    const ok = Number.isFinite(g.from) && Number.isFinite(g.to), lo = ok ? Math.min(100, Math.max(0, Math.min(g.from, g.to))) : 0, wd2 = ok ? Math.min(100, Math.max(1, Math.abs(g.to - g.from))) : 0;
    h += `<div class="en-li"><span class="a"><span class="ic">${ico("plug")}</span><span class="mid"><span class="en-when"><span class="en-sd">${esc(lbl(g.s))}</span><span class="en-sl">${esc(hm(g.s))} – ${esc(g.live ? T("now") : hm(g.e))}</span><span class="bd">${esc(g.dc ? "DC" : "AC")}</span></span>${ok ? `<span class="bar"><i style="left:${lo}%;width:${wd2}%"></i></span>` : ""}<small>${ok ? esc(f(g.from, 0)) + " → " + esc(f(g.to, 0)) + "% · " : ""}<span title="${esc(act ? T("Charging time") : T("Session duration"))}">${esc(dh)}</span></small></span></span><span class="b" title="${esc(T("Added to battery"))}">${g.kwh ? esc(f(g.kwh, 1)) + " kWh" : ""}</span></div>`;
  });
  h = outer + sec("sessions", "plug", T("Charging sessions"), m.chg.length ? [String(m.chg.length), kwhAll > 0 ? `${f(kwhAll, 1)} kWh ${T("Added to battery")}` : ""].filter(Boolean).join(" · ") : T("No charge in the period shown."), h + "</div>");
  h += "</div></div>" + sec("chart", "battery", hasFuel ? T("Battery and petrol level") : T("Battery level"), T("Level over time, charging and driving"), renderEnergyGraph(m, ctx));
  h += `<section class="en-card en-calc"><button type="button" class="en-infotog" data-eninfo aria-expanded="${infoOpen}"><span>${esc(T("How it is calculated"))}</span>${ico(infoOpen ? "chevu" : "chevd")}</button><aside class="en-info"${infoOpen ? "" : " hidden"}><span class="en-info-icon" aria-hidden="true">ⓘ</span><div><p>${esc(T("Battery use: net level drop during drives × {0} kWh capacity.", f(cap, 1)))}</p>${fu ? `<p>${esc(T(m.fuelModel?.estimated ? "Daily petrol consumption is estimated from vehicle range and fuel readings. Earlier estimates may be adjusted when updated fuel measurements arrive." : "Petrol use: fuel drops recorded while driving. Before the litre sensor existed, the fuel level (%) × tank size (51 L unless set) is used."))}</p>` : ""}<p>${esc(T("Charging: battery increase × capacity. All figures are estimates; delayed readings and small top-ups may be missed."))}</p><p>${esc(T("History combines the Home Assistant Recorder with the readings Companion saves itself, so it can go back further than the Recorder keeps."))}</p></div></aside></section>`;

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
  return '<section class="cc-charts" data-cc-series="'+esc(JSON.stringify(days))+'" data-cc-lang="'+esc(lang)+'" data-cc-unit="'+esc(unit)+'"><div class="cc-chart-heading">'+esc(heading)+'</div><div class="cc-chart-grid">'+chart("energy",T("Charged energy"),"kWh","var(--energy-chart-accent,var(--energy-charge))")+chart("cost",T("Charging cost"),unit,"var(--energy-chart-accent,var(--energy-charge))")+'</div><div class="cc-chart-tip" role="tooltip" hidden></div><small>'+esc(T("Energy may be estimated. Amber dots mark unpriced sessions; they are left out of the cost bars."))+(batteryOnly?' '+esc(T("When any session has no charger reading, every session counts the energy added to the battery (estimated).")):"")+'</small></section>';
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

/* The costs tab, one timeline: the period it shares with History (week, month or a custom range), one period total split
   Electricity · Fuel, one chart of the cost per bucket (charging and refuelling columns together) and one list of the
   period's charges and refuellings. Every row opens its editor in place, and so do the charging profiles.
   Every amount is the backend's. The total, its electricity and fuel parts, the unpriced count and the cost per km are
   expenses_get (tl.expenses), never added up here; without that answer they stay unknown. The columns of the chart place
   each session's pricing.cost and each refuelling in its bucket. A missing price is never 0. Fuel appears only when the
   backend reports refuelling data (a plug-in hybrid); an electric car sees electricity alone.

   The window is [start, end): one calendar month, or the range the shared calendar resolved. The chart resolution follows
   the length of the window (parts of a day, days, weeks or months), so a year never draws more than 62 columns, and every
   total is the same arithmetic whatever the columns are. */
/* the window of a timeline: an explicit start/end, else the month the older callers pass */
function costBounds(tl){
  const s=Number.isFinite(tl.start)?tl.start:tl.month,e=Number.isFinite(tl.end)?tl.end:tl.next;
  return {s:Number.isFinite(s)?s:0,e:Number.isFinite(e)?e:0};
}
/* the column length for a window: up to 2 days in six-hour parts, up to 2 weeks in days, up to about 4 months in weeks,
   and months for a longer window; never more than 62 columns */
function costUnit(s,e){
  const days=Math.max(1,(e-s)/864e5);
  return days<=2?"hour":days<=14?"day":days<=120?"week":"month";
}
function costSteps(s,e,unit,ctx){
  const F=ctx.fmt,day=(t,n)=>{if(F?.dayStart)return F.dayStart(t,n);const d=new Date(t),x=new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);return x.getTime();};
  const monthStart=t=>{if(F?.timeZone){const n=Number(new Intl.DateTimeFormat("en-CA",{day:"numeric",timeZone:F.timeZone}).format(new Date(t)));return day(t,-(n-1));}const d=new Date(t);return new Date(d.getFullYear(),d.getMonth(),1).getTime();};
  const next=at=>unit==="hour"?at+6*36e5:unit==="day"?day(at,1):unit==="week"?day(at,7):monthStart(monthStart(at)+32*864e5);
  const out=[];let at=unit==="month"?monthStart(s):day(s,0);
  while(at<e&&out.length<62){const n=next(at);out.push({t:at,end:Math.min(n,e),next:n,el:0,fu:0,miss:0,elN:0,fuN:0,elFree:0,est:false});at=n;}
  return out;
}
/* the chart's buckets with their confirmed electricity and fuel and their unpriced counts; `waiting` counts the charges only
   Home Assistant's recorder knows, which the backend has not archived and so cannot have in its totals yet */
function costTimelineData(charges,tl,ctx){
  const {s,e}=costBounds(tl),unit=costUnit(s,e),steps=costSteps(s,e,unit,ctx);
  const at=t=>{for(let i=steps.length-1;i>=0;i--)if(t>=steps[i].t)return steps[i];return null;};
  const r={steps,unit,waiting:0,kwhEach:true};
  const cur=c=>String(c||"").toUpperCase(),home=cur(ctx.currency); /* a refuelling saved in another currency is never drawn in this currency's bars */
  for(const g of charges){
    if(g.live||!(g.s>=s&&g.s<e))continue;
    const step=at(g.s),cost=g.pricing?.cost;
    if(g.origin==="recorder"&&!g.pricing)r.waiting++;
    if(!Number.isFinite(g.pricing?.energy))r.kwhEach=false;
    if(!step)continue;
    if(Number.isFinite(cost)){step.el+=cost;step.elN++;if(g.pricing.free===true)step.elFree++;if(g.pricing.cost_estimated)step.est=true;}
    else step.miss++;
  }
  for(const row of tl.fuel?.rows||[]){const other=!!(home&&cur(row.currency)&&cur(row.currency)!==home),step=at(row.t);if(!step||other)continue;if(Number.isFinite(row.total)){step.fu+=row.total;step.fuN++;}else step.miss++;}
  return r;
}
/* What the backend says about the window, ready to word: an unknown or mixed-currency total is null, never 0. */
/* On a car that counts miles the cost per mile is the backend's own figure (cost_per_mi); its distance, kept in km, is only written in miles. */
function costTotals(tl,waiting,U=KM_UNITS){
  const x=tl.expenses,total=x?.total,el=x?.electricity,failed=!!tl.fuel?.error,per=U.miles?total?.cost_per_mi:total?.cost_per_km,ok=!!total&&!failed;
  return {failed,
    total:ok&&Number.isFinite(total.amount)&&!["none","unknown"].includes(total.state)?total.amount:null,
    el:el&&el.paid_sessions+el.free_sessions>0?el.cost:null,
    fuel:ok&&!total.mixed&&Number.isFinite(x.fuel?.cost)?x.fuel.cost:null,
    missing:(total?.unknown||0)+waiting,estimated:!!el?.cost_estimated,
    perKm:ok&&!waiting&&Number.isFinite(per)?per:null,km:Number.isFinite(total?.distance_km)?total.distance_km*U.k:total?.distance_km,
    /* every session is confirmed free and there is no other money: no chart to draw, one compact summary instead */
    free:ok&&total.state==="free"&&!waiting,sessions:el?.sessions||0,kwh:el?.energy||0};
}
/* the part that depends on the charging prices: repainted alone after a profile save (the refuelling list keeps its editors) */
function costTimelineTop(charges,tl,ctx){
  const s=costTimelineData(charges,tl,ctx),U=ctx.U||KM_UNITS,x=costTotals(tl,s.waiting,U),fuelFailed=x.failed,fuelOn=!!tl.fuel&&!fuelFailed,fm=tl.fm,money=tl.money,near=x.estimated?"≈ ":"";
  const perKm=x.perKm===null?"":'<small class="cct-km">'+esc(near+money(x.perKm)+" / "+U.d+" · "+new Intl.NumberFormat(ctx.fmt?.numberLocale||ctx.lang||"en",{maximumFractionDigits:0}).format(x.km)+" "+U.d)+'</small>';
  let html='<div class="cct-side"><div class="cct-sum"><div><small>'+esc(T("Total cost"))+'</small><b>'+(x.total!==null?near+esc(money(x.total)):"—")+'</b>'+perKm+'</div>'+(fuelFailed?'<span class="cct-pend">'+esc(T("Fuel costs could not be loaded."))+'</span>':x.missing?'<span class="cct-pend">'+esc(T("{0} unpriced",x.missing))+'</span>':"")+'</div>';
  if(fuelOn&&x.total>0){const e=Math.round((x.el||0)/x.total*1000)/10;html+='<div class="cct-split" aria-hidden="true"><i class="e" style="width:'+e+'%"></i><i class="f" style="width:'+(100-e)+'%"></i></div>';}
  html+='<div class="cct-lg"><span class="e">'+esc(T("Electricity"))+'<em>'+(x.el!==null?near+esc(money(x.el)):"—")+'</em></span>'+(fuelOn?'<span class="f">'+esc(T("Fuel"))+'<em>'+(x.fuel!==null?esc(fm.money(x.fuel)):"—")+'</em></span>':"")+'</div>';
  const steps=s.steps,max=Math.max(0,...steps.map(w=>w.el+w.fu));
  if(x.free){
    const kwh=new Intl.NumberFormat(ctx.fmt?.numberLocale||ctx.lang||"en",{minimumFractionDigits:1,maximumFractionDigits:1});
    return html+'</div><section class="cct-chart cct-free" aria-label="'+esc(T("Free charging"))+'"><div class="cct-chart-hd">'+esc(T("Free charging"))+'</div><dl class="cct-free-list">'
      +'<div><dt>'+esc(T("Charging sessions"))+'</dt><dd>'+esc(String(x.sessions))+'</dd></div>'
      +'<div><dt>'+esc(T("Energy"))+'</dt><dd>'+esc((s.kwhEach?"":"≈ ")+kwh.format(x.kwh)+" kWh")+'</dd></div>'
      +'<div><dt>'+esc(T("Total cost"))+'</dt><dd>'+esc(money(0))+'</dd></div></dl>'
      +'<p class="cct-free-note">'+esc(T("Every charging session in this period is free."))+'</p></section>';
  }
  if(!max&&!steps.some(w=>w.miss))return html+'<p class="cc-hint cct-empty">'+esc(tl.mode==="custom"?T("No costs recorded in this period."):tl.mode==="month"?T("No costs recorded this month."):T("No costs recorded in this period."))+'</p></div>';
  /* one wide column per bucket: electricity below, fuel stacked on top, the bucket total above; a bucket with only unpriced
     items says "—", never 0; a priced part is never thinner than 3 units */
  const n=Math.max(1,steps.length),L=8,R=332,B=140,slot=(R-L)/n,w=Math.min(56,slot*.62),scale=max?104/max:0;
  const label=T(s.unit==="hour"?"Cost per hour":s.unit==="day"?"Cost per day":s.unit==="week"?"Cost per week":"Cost per month");
  const tall=v=>v>0?Math.max(3,v*scale):0,tz=ctx.fmt?.timeZone,dm=t=>ctx.fmt?.dm?ctx.fmt.dm(t):"";
  const range=(a,b)=>{const f=ctx.fmt;if(f?.dm){const x=f.dm(a),y=f.dm(b-1);if(x&&y)return a===b||x===y?x:x+"–"+y;}try{return new Intl.DateTimeFormat(ctx.lang||"en",{day:"numeric",month:"short",...(tz?{timeZone:tz}:{})}).formatRange(new Date(a),new Date(b-1));}catch(_){return a===b?dm(a):dm(a)+"–"+dm(b);}};
  const day=t=>ctx.fmt?.dayNumeric?.(t)||"";
  const hour=t=>ctx.fmt?.hm?.(t)||"";
  const month=t=>ctx.fmt?.monthShort?.(t)||"";
  const title=k=>s.unit==="hour"?hour(k.t)+"–"+hour(k.end):s.unit==="day"?day(k.t):s.unit==="week"?range(k.t,k.end):month(k.t);
  const axis=k=>s.unit==="hour"?hour(k.t):s.unit==="day"||s.unit==="week"?day(k.t):month(k.t);
  const tip=k=>[title(k),T("Electricity")+" "+(k.elN?(k.elFree===k.elN?T("Free"):(k.est?"≈ ":"")+money(k.el)):"—"),fuelOn?T("Fuel")+" "+(k.fuN?fm.money(k.fu):"—"):"",k.miss?T("{0} unpriced",k.miss):""].filter(Boolean).join(" · ");
  const head=k=>k.elN+k.fuN?(k.elFree===k.elN&&!k.fuN?T("Free"):(k.est?"≈ ":"")+money(k.el+k.fu)):k.miss?"—":"";
  const bars=steps.map((k,i)=>{
    const x=L+i*slot+(slot-w)/2,cx=(x+w/2).toFixed(1),he=tall(k.el),hf=tall(k.fu),text=head(k),t=tip(k);
    return '<g class="cct-wk" data-cct-week="'+i+'" data-tip="'+esc(t)+'" tabindex="0" role="button" aria-label="'+esc(t)+'"><rect class="hit" x="'+(L+i*slot).toFixed(1)+'" y="0" width="'+slot.toFixed(1)+'" height="'+(B+22)+'" rx="8" fill="transparent"/>'
      +(he>0?'<rect class="e" x="'+x.toFixed(1)+'" y="'+(B-he).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+he.toFixed(1)+'" rx="3"/>':"")
      +(hf>0?'<rect class="f" x="'+x.toFixed(1)+'" y="'+(B-he-hf).toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+hf.toFixed(1)+'" rx="3"/>':"")
      +(text?'<text class="tv" x="'+cx+'" y="'+Math.max(10,B-he-hf-6).toFixed(1)+'" text-anchor="middle" font-size="9">'+esc(text)+'</text>':"")
      +(k.miss?'<circle cx="'+cx+'" cy="'+(B+5)+'" r="2"/>':"")
      +'<text x="'+cx+'" y="'+(B+18)+'" text-anchor="middle" fill="currentColor" font-size="9">'+esc(axis(k))+'</text><title>'+esc(t)+'</title></g>';
  }).join("");
  return html+'</div><section class="cct-chart"><div class="cct-chart-hd">'+esc(T("Expense breakdown"))+'</div><svg viewBox="0 0 340 '+(B+24)+'" role="group" aria-label="'+esc(label)+'"><line x1="'+L+'" y1="'+B+'" x2="'+R+'" y2="'+B+'" stroke="currentColor" opacity=".2"/>'+bars+'</svg><p class="cct-tip" role="status" hidden></p></section>';
}
/* the period's charges as rows in the refuelling row layout (.fh-row), mixed with the refuellings by date, newest first.
   The cost is the backend's pricing.cost: Free only for a confirmed 0, Not priced when it is missing; never computed here. */
function costTimelineCharges(charges,tl,ctx){
  const {s,e}=costBounds(tl),F=ctx.fmt,money=tl.money,kwh=new Intl.NumberFormat(ctx.fmt?.numberLocale||ctx.lang||"en",{minimumFractionDigits:1,maximumFractionDigits:1});
  return charges.filter(g=>!g.live&&g.s>=s&&g.s<e).map(g=>{
    const p=g.pricing||{},energy=Number.isFinite(p.energy)?p.energy:Number.isFinite(g.kwh)&&g.kwh>0?g.kwh:null,name=tl.name?.(g)||"";
    const when=(F?.dm?F.dm(g.s):"")+" · "+(F?.hm?F.hm(g.s).replace(/ /g,"\u00a0"):""),batteryOnly=!Number.isFinite(p.energy)&&energy!==null,sub=[energy!==null?(batteryOnly?T("{0} kWh added to battery (estimated)",kwh.format(energy)):(p.estimated===false?"":"≈ ")+kwh.format(energy)+" kWh"):"",name].filter(Boolean).join(" · ")||T("Charging");
    const cost=Number.isFinite(p.cost)?p.cost:null,free=p.free===true,waiting=cost===null&&g.origin==="recorder"&&!g.pricing,missingText=waiting?T("Waiting to be archived"):T("Not priced"),tag=(text,free)=>'<span class="fh-mk cct-tag'+(free?' free':cost===null&&!waiting?' miss':'')+'">'+esc(text)+'</span>';
    const value=cost===null?tag(missingText):free?tag(T("Free"),true):'<b>'+(p.cost_estimated?"≈ ":"")+esc(money(cost))+'</b>';
    const said=[when,sub,cost===null?missingText:free?T("Free"):money(cost)].join(", ");
    const open=tl.canEdit?'<button type="button" class="fh-ed" data-cc="session" data-start="'+esc(String(g.s))+'" aria-label="'+esc(T("Edit the price of {0}",when))+'" title="'+esc(T("Edit charging session"))+'">'+ico("pen")+'</button>':'<span></span>';
    return {t:g.s,id:String(g.s),html:'<div class="fh-row cct-c'+(tl.canEdit?" can":"")+'" role="listitem" data-charge="'+esc(String(g.s))+'"'+(tl.canEdit?'':' tabindex="0"')+' aria-label="'+esc(said)+'"><span class="fh-ic">'+ico("bolt")+'</span><div class="fh-m"><b>'+esc(when)+'</b><small>'+esc(sub)+'</small></div><div class="fh-v">'+value+'</div>'+open+'</div>'};
  });
}
function costTimelineCount(n){return n===1?T("1 entry"):T("{0} entries",n);}
/* an electric car (no refuelling data): the list holds the charges alone, in the same row layout */
function costTimelineList(items,tl){
  if(!items.length)return "";
  const rows=items.slice().sort((a,b)=>b.t-a.t);
  return (tl.css?'<style>'+tl.css+'</style>':"")+'<section class="fh-fuel cct-list" aria-label="'+esc(T("Transactions"))+'"><div class="fh-hd"><b>'+esc(T("Transactions"))+'</b><small>'+esc(costTimelineCount(rows.length))+'</small></div><div class="fh-list" role="list">'+rows.map(r=>r.html).join("")+'</div></section>';
}
/* the shared period selector (paintNav in energy.js), the totals with their chart, the list, then the charging profiles */
function renderCostTimeline(charges,tl,ctx){
  return '<div class="cct"><section class="en-card en-period cct-period"><div class="en-nav"></div></section>'
    +'<div class="cct-top">'+costTimelineTop(charges,tl,ctx)+'</div><div class="cct-fuel">'+(tl.fuel&&!tl.fuel.error?"":costTimelineList(costTimelineCharges(charges,tl,ctx),tl))+'</div>'
    +(tl.canEdit?'<div class="cct-acts"><button type="button" class="cc-button" data-cc="profiles">'+ico("plug")+esc(T("Charging profiles & tariffs"))+'</button></div>':"")+'</div>';
}
EN.costTimelineTop=costTimelineTop;EN.costTimelineCharges=costTimelineCharges;EN.renderCostTimeline=renderCostTimeline; /* for tests */
EN.costBounds=costBounds;EN.costUnit=costUnit;EN.costSteps=costSteps;EN.costTimelineData=costTimelineData;

/* The Today tab: the first page of the Energy window. The live vehicle state is drawn at once; what is still without a
   price, this month's cost and the last seven days follow as their own reads arrive, each in its own block, so a slow
   history never holds back the rest.
   Money is the backend's (expenses_get): unknown stays "—", and the cost per km appears only when the backend gives it.
   The distance bars are kilometres of any kind; a mark names the days on which petrol was used (the car reports no
   electric or petrol share of a distance). */
const TODAY_USUAL_DAYS=28,TODAY_MIN_DAYS=7,TODAY_MIN_KM=50,TODAY_PRICE_DAYS=30,TODAY_PRICE_ROWS=3,TODAY_WEEK_TTL_MS=600000; /* the 30 days are the shared period "d30", which Show more opens */
/* the usual distance of a day: every calendar day of the last four weeks counts, days without a drive too; null while less
   than a week is known or hardly anything was driven, so no guess is shown */
function todayUsualKm(m,k=1){
  const first=m?.firstReading;if(!Number.isFinite(first))return null;
  const today=m.days[m.days.length-1]?.t,full=m.days.filter(d=>d.t>=first&&d.t<today); /* whole days only: today is not over */
  const km=full.reduce((a,d)=>a+(d.km>0?d.km:0),0);
  return full.length>=TODAY_MIN_DAYS&&km>=TODAY_MIN_KM*k?km/full.length:null;
}
const todayNum=(x,n,d=0)=>new Intl.NumberFormat(x.fmt?.numberLocale||x.lang||"en",{maximumFractionDigits:d,minimumFractionDigits:d}).format(n);
const todayDay=(x,t)=>{const k=x.fmt.dayStart(t);return k===x.fmt.dayStart(x.now)?T("Today"):k===x.fmt.dayStart(x.now,-1)?T("Yesterday"):x.fmt.dm(t);};
const todayLeft=n=>n>=60?Math.floor(n/60)+T("h")+" "+n%60+"′":n+"′";
/* the live state: while charging, the progress and the finish time come first */
function todayLive(x){
  const v=id=>x.st[id]?.state,bat=num(v("batt")),range=num(v("range")),fuel=num(v("fuel")),fuelRange=num(v("fuelRange")),amps=Math.max(num(v("ac"))||0,num(v("dc"))||0);
  const unit=id=>x.st[id]?.attributes?.unit_of_measurement||"km"; /* shownStates: the ranges are in the unit of the odometer */
  const live=x.live,charging=amps>CHG_A||!!live,f=(n,d=0)=>todayNum(x,n,d);
  const metric=(label,value,unit,extra)=>'<div class="en-m"><small>'+esc(label)+'</small><b>'+value+(unit?'<i>'+esc(unit)+'</i>':'')+'</b>'+(extra?'<em>'+esc(extra)+'</em>':'')+'</div>';
  const known=n=>Number.isFinite(n),pct=n=>known(n)?esc(f(n))+"%":"–";
  const mm=/^(\d+):(\d{2})/.exec(String(x.left||"")),mins=mm?Number(mm[1])*60+Number(mm[2]):0;
  const dc=live&&typeof live.dc==="boolean"?live.dc:(num(v("dc"))||0)>CHG_A,kind=dc?"DC":"AC";
  let h='<section class="en-now td-live'+(charging?" chg":"")+'" aria-label="'+esc(T("Vehicle status"))+'">';
  if(charging){
    const goal=x.end||null,eta=goal?goal.at:mins>0&&known(bat)&&bat<100?x.now+mins*6e4:null,from=live&&known(live.from)?Math.min(live.from,bat):null,target=x.target?.pct;
    h+='<div class="en-st"><span class="s">'+ico("bolt")+esc(T("Charging"))+'</span><small>'+esc([kind,amps>0?f(amps)+" A":""].filter(Boolean).join(" · "))+'</small></div>'
      +'<div class="td-chg"><b>'+pct(bat)+'</b><span>'+(eta?'<strong>'+esc(goal?T("{0}% at ~{1}",goal.pct,x.fmt.hm(eta)):T("Full at {0}",x.fmt.hm(eta)))+'</strong><small>'+esc(T("{0} left",todayLeft(goal?goal.minutes:mins)))+'</small>':'<small>'+esc(T("Finish time not reported yet"))+'</small>')+'</span></div>'
      +(known(bat)?'<div class="td-bar" role="img" aria-label="'+esc(T("Battery")+" "+f(bat)+"%")+'"><i style="width:'+Math.max(0,Math.min(100,bat))+'%"></i>'+(from!==null?'<u style="width:'+Math.max(0,Math.min(100,from))+'%"></u>':'')+(target>0&&target<100?'<em style="left:'+target+'%"></em>':'')+'</div>':'')
      +(live||(!goal&&x.target?.text)?'<p class="td-note">'+[live&&known(live.from)?esc(T("From {0}% at {1}",f(live.from),x.fmt.hm(live.s))):"",live?.kwh>0?'<i class="ok">+'+esc(f(live.kwh,1))+' kWh</i>':"",!goal&&x.target?.text?esc(x.target.text):""].filter(Boolean).join(" · ")+'</p>':'');
  }else h+='<div class="en-st"><span class="s">'+(v("pow")==="on"?ico("engine")+esc(T("Vehicle on")):ico("info")+esc(T("Now")))+'</span></div>';
  const U=x.U||KM_UNITS,days=x.usual>0&&known(range)&&range>0?range/x.usual:null;
  h+='<div class="en-metrics">'+(charging?"":metric(T("Battery"),pct(bat)))+(x.hasFuel?metric(T("Petrol"),pct(fuel)):"")
    +metric(x.hasFuel?T("Electric range"):T("Range"),known(range)?esc(f(range)):"–",unit("range"))
    +(x.hasFuel&&known(fuelRange)?metric(T("Fuel range"),esc(f(fuelRange)),unit("fuelRange")):"")+'</div>';
  if(days!==null)h+='<p class="td-days" title="'+esc(U.t("Your average distance per day over the last four weeks: {0} km",f(x.usual)))+'">'+ico("battery")+'<span>'+esc(days<1?T("≈ less than a day of your usual driving on battery"):T(days<1.5?"≈ {0} day of your usual driving on battery":"≈ {0} days of your usual driving on battery",f(days<10?Math.floor(days*2)/2:Math.floor(days),days<10&&Math.floor(days*2)%2?1:0)))+'</span></p>';
  const last=x.last;
  if(!charging&&last){const ok=known(last.from)&&known(last.to),kwh=Number.isFinite(last.kwh)&&last.kwh>0;
    h+='<div class="en-last"><b>'+esc(T("Last charge"))+'</b><span>'+esc(todayDay(x,last.s)+" · "+x.fmt.hm(last.s)+"–"+x.fmt.hm(last.e))+'</span><span>'+(ok?esc(f(last.from)+"% → "+f(last.to)+"%"):"")+(ok&&kwh?" · ":"")+(kwh?'<i class="ok">'+esc(f(last.kwh,1))+' kWh</i>':"")+'</span></div>';}
  return h+'</section>';
}
/* what still has no price in the last 30 days: a charge takes one of the user's own charging profiles with one tap, or its
   cost; a refuelling takes its cost. Only administrators can change prices, everyone else reads the count. */
function todayPrices(x){
  const items=x.unpriced;if(!items?.length)return "";
  const f=(n,d=0)=>todayNum(x,n,d),shown=items.slice(0,TODAY_PRICE_ROWS);
  const row=item=>{
    const g=item.row,charge=item.kind==="charge",energy=charge?(Number.isFinite(g.pricing?.energy)?g.pricing.energy:g.kwh):g.litres;
    const what=[energy>0?"≈ "+f(energy,1)+(charge?" kWh":" L"):"",charge&&g.assignment?.profile?profileName(g.assignment.profile):""].filter(Boolean).join(" · ");
    const chips=!x.admin?"":'<div class="td-chips">'
      +(charge&&!g.assignment?.profile?.id?(x.profiles||[]).filter(p=>p.free||cn(p.price)!==null).slice(0,4).map(p=>'<button type="button" class="td-chip" data-td-assign="'+esc(p.id)+'" data-id="'+esc(g.id)+'">'+esc(profileName(p))+(p.free&&profileName(p)===T("Free")?'':'<small>'+esc(p.free?T("Free"):x.rate(p.price))+'</small>')+'</button>').join(""):"")
      +'<button type="button" class="td-chip own" data-td-price="'+(charge?"charge":"refuel")+'" data-id="'+esc(charge?String(g.s):g.id)+'" data-t="'+esc(String(item.t))+'">'+ico("pen")+esc(T("Enter cost"))+'</button></div>';
    return '<li class="td-item'+(charge?"":" fuel")+'"><div class="td-it"><i aria-hidden="true">'+ico(charge?"bolt":"fuel")+'</i><span><b>'+esc(charge?T("Charging"):T("Refuelling"))+'</b><small>'+esc(todayDay(x,item.t)+" · "+x.fmt.hm(item.t)+(what?" · "+what:""))+'</small></span></div>'+chips+'</li>';
  };
  return '<section class="en-card td-price"><div class="en-card-hd">'+ico("alert")+'<h3>'+esc(T("Without a price"))+'</h3><span class="td-n">'+esc(String(items.length))+'</span></div><ul>'+shown.map(row).join("")+'</ul>'
    +(items.length>shown.length?'<button type="button" class="td-more" data-td-go="costs" data-td-period="d30">'+esc(T("Show {0} more in Costs",items.length-shown.length))+ico("chevr")+'</button>':"")+'<p class="td-say" role="status" hidden></p></section>';
}
/* this month so far, exactly as the Costs tab shows it */
function todayCost(x){
  const head='<div class="en-card-hd"><i class="td-cur" aria-hidden="true">'+esc(x.symbol||"")+'</i><h3>'+esc(T("This month"))+'</h3>',open='<button type="button" class="td-go" data-td-go="costs">'+esc(T("Costs"))+ico("chevr")+'</button></div>';
  if(x.expenses===undefined)return '<section class="en-card td-cost" aria-busy="true">'+head+open+'<div class="td-wait"></div></section>';
  if(x.expenses===null)return '<section class="en-card td-cost">'+head+open+'<p class="hint">'+esc(T("Costs could not be loaded."))+'</p></section>';
  const U=x.U||KM_UNITS,s=costTotals({expenses:x.expenses,fuel:null},0,U),near=s.estimated?"≈ ":"",fuel=x.hasFuel&&!!x.expenses.fuel;
  const part=(cls,label,value)=>'<span class="'+cls+'">'+esc(label)+'<em>'+(value!==null?esc(value):"—")+'</em></span>';
  return '<section class="en-card td-cost">'+head+open+'<div class="cct-sum"><div><b>'+(s.free?esc(T("Free")):s.total!==null?esc(near+x.money(s.total)):"—")+'</b>'
    +(s.perKm!==null?'<small class="cct-km">'+esc((s.free?"":near+x.money(s.perKm)+" / "+U.d+" · ")+todayNum(x,s.km)+" "+U.d)+'</small>':'')+'</div>'+(s.missing?'<span class="cct-pend">'+esc(T("{0} unpriced",s.missing))+'</span>':'')+'</div>'
    +(s.total===null&&!s.missing&&x.expenses.total?.state==="none"?'<p class="hint">'+esc(T("No costs recorded this month."))+'</p>':'')
    +(fuel&&s.total>0&&s.el!==null&&s.fuel!==null?'<div class="cct-split" aria-hidden="true"><i class="e" style="width:'+Math.round(s.el/s.total*100)+'%"></i><i class="f" style="width:'+(100-Math.round(s.el/s.total*100))+'%"></i></div>':'')
    +(fuel?'<div class="cct-lg">'+part("e",T("Electricity"),s.el!==null?near+x.money(s.el):null)+part("f",T("Fuel"),s.fuel!==null?x.money(s.fuel):null)+'</div>':'')+'</section>';
}
/* the last seven days: the kilometres of each day, with a petrol mark on the days that used petrol */
function todayWeek(x){
  const head='<div class="en-card-hd">'+ico("pulse")+'<h3>'+esc(T("Last 7 days"))+'</h3><button type="button" class="td-go" data-td-go="energy">'+esc(T("History"))+ico("chevr")+'</button></div>';
  if(x.days===undefined)return '<section class="en-card td-week" aria-busy="true">'+head+'<div class="td-wait tall"></div></section>';
  if(x.days===null)return '<section class="en-card td-week">'+head+'<p class="hint">'+esc(T("Couldn't load history from Home Assistant."))+'</p></section>';
  const U=x.U||KM_UNITS,f=(n,d=0)=>todayNum(x,n,d),max=Math.max(...x.days.map(d=>d.km||0)),sum=x.days.reduce((a,d)=>a+(d.km>0?d.km:0),0),petrol=x.hasFuel&&x.days.some(d=>d.fuel>0),km=n=>n>0&&n<1?"<1":f(n);
  if(!(max>0))return '<section class="en-card td-week">'+head+'<p class="hint">'+esc(T("No drives in the last 7 days."))+'</p></section>';
  const bars=x.days.map((d,i)=>{const today=i===x.days.length-1,said=[todayDay(x,d.t),km(d.km||0)+" "+U.d,x.hasFuel&&d.fuel>0?T("Petrol used"):""].filter(Boolean).join(" · ");
    return '<li'+(today?' class="now"':'')+' title="'+esc(said)+'" aria-label="'+esc(said)+'"><b>'+(d.km>0?esc(km(d.km)):"")+'</b><i style="height:'+(d.km>0?Math.max(4,Math.round(d.km/max*100)):0)+'%"></i><small>'+esc(today?T("Today"):x.fmt.weekdayShort?.(d.t)||x.fmt.dm(d.t))+'</small>'+(petrol?'<u'+(d.fuel>0?' class="on"':'')+'></u>':'')+'</li>';}).join("");
  return '<section class="en-card td-week">'+head+'<p class="td-sum"><b>'+esc(f(sum))+' <i>'+U.d+'</i></b><small>'+esc(U.t("≈ {0} km per day",f(sum/x.days.length)))+'</small></p><ul class="td-bars">'+bars+'</ul>'+(petrol?'<p class="td-key"><u class="on"></u>'+esc(T("Petrol used that day"))+'</p>':'')+'</section>';
}
function renderToday(x){
  return '<div class="tdy"><div data-td="live">'+todayLive(x)+'</div><div data-td="price">'+todayPrices(x)+'</div><div class="td-two"><div data-td="cost">'+todayCost(x)+'</div><div data-td="week">'+todayWeek(x)+'</div></div>'
    +(x.hasFuel&&x.admin?'<button type="button" class="cc-button td-add" data-td-add>'+ico("plus")+esc(T("Add refuelling"))+'</button>':"")+'</div>';
}
/* draw again only the blocks that changed, so the focus and an open tooltip elsewhere stay */
function paintToday(body,x){
  const box=body?.querySelector(".tdy");if(!box){if(body)body.innerHTML=renderToday(x);return;}
  for(const [key,draw]of [["live",todayLive],["price",todayPrices],["cost",todayCost],["week",todayWeek]]){
    const slot=box.querySelector('[data-td="'+key+'"]'),html=draw(x);if(slot&&slot._tdHtml!==html){slot._tdHtml=html;slot.innerHTML=html;}
  }
}
EN.today={usualKm:todayUsualKm,live:todayLive,prices:todayPrices,cost:todayCost,week:todayWeek,render:renderToday}; /* for tests */

EN.panel = (d, card, options = {}) => {
  let stop = false, timer = 0, busy = false, chartObserver=null, lastChart=null, onVisible=()=>{}, cleaned=false, fuelCtxCache = new Map();
  const dropZooms = root => { root?.querySelectorAll?.('.dc-chart-zoom-host').forEach(node => node._dcChartZoom?.destroy?.()); };
  if(card._companion)card._compEnergyHost?.energyCleanup?.();
  let costs;
  d.energyCleanup=()=>{if(cleaned)return;cleaned=true;stop=true;dropZooms(d);clearInterval(timer);timer=0;document.removeEventListener('visibilitychange',onVisible);chartObserver?.disconnect();chartObserver=null;drEditor?.destroy();drEditor=null;costs?.dispose?.();costs?.curveDialog?.remove();if(card._compEnergyHost===d)card._compEnergyHost=null;}; /* safe to call again */
  if(card._companion)card._compEnergyHost=d;
  costs = options.chartOnly ? {ready:Promise.resolve(),dirty:false,history:async()=>true,decorate:()=>{}} : new ChargingCosts(card, d);
  const get = () => card._hass, S = () => (get() && get().states) || {};
  const ids = () => { const o = {}; for (const [k, key] of Object.entries(ENT)) o[k] = K.resolveId(get(), card._c, key); return o; };
  const fuelBoundary = (r, start, t0) => {
    const ser = r.fuelSeries || [];
    if (!ser.length) return false;
    if (ser[0][0] > start + FUEL_CTX_EDGE_MS && ser[0][0] <= t0) return true;
    let bv = ser[0][1];
    for (let i = 1; i < ser.length; i++) {
      const [t, value] = ser[i], next = ser[i + 1];
      if (t > t0) break;
      if (Number.isFinite(r.volumeJoin) && t >= r.volumeJoin && ser[i - 1][0] < r.volumeJoin) { if (t > start) return true; bv = value; continue; }
      if (value >= bv + 5) { if (next && next[1] >= value - 2) { bv = value; if (t > start) return true; } continue; }
      if (value >= bv) continue;
      if (bv - value > 8 && (!next || next[1] > value + 2)) continue;
      bv = value; if (t > start) return true;
    }
    return false;
  };
  /* Bounded fuel reconciliation context: one history request per lookback (30/90/180 d) through now, cached per panel. */
  const loadFuelCtx = async (hass, st, id, cfg, t0, real, my) => {
    const k = rawUnits(hass, st, id), key = [vehKey, id.fuel, id.fuelRange, k.odo, k.range, cfg.fuel_tank_l ?? "", cfg.fuel_max ?? "", cfg.refuel_source ?? "", t0].join("|");
    const hit = fuelCtxCache.get(key);
    if (hit && real - hit.at < FUEL_CTX_TTL_MS) return hit.raw;
    /* Only what the petrol estimate reads. The charging currents are by far the largest history (tens of thousands of rows) and it never uses them. */
    const keys = ["fuel", "volume", "fuelRange", "pow", "odo"];
    const ents = keys.map((k) => id[k]).filter(Boolean);
    for (const lb of FUEL_CTX_LOOKBACK_DAYS) {
      const { start, end } = fuelCtxWindow(t0, lb, real);
      let res;
      try {
        res = await hass.callWS({ type: "history/history_during_period", start_time: new Date(start).toISOString(), end_time: new Date(end).toISOString(), entity_ids: ents, include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true });
      } catch (_) { return null; }
      if (stop || my !== reqId || !d.isConnected) return null;
      const r = {}; for (const k of keys) r[k] = rowsOf(res && res[id[k]]);
      /* Without a numeric petrol-range history in the window the existing quantity-based display path is kept. */
      if (!r.fuelRange.some(([, s]) => { const n = Number(s); return Number.isFinite(n) && n > 0; })) return false; /* answered, nothing to use; null is a failed or interrupted read */
      if (!litreUnit(st[id.volume]?.attributes?.unit_of_measurement)) r.volume = [];
      r.cfg = cfg; r.k = k; r.fuelCtx = r;
      if (end === real && st[id.fuelRange] && num(st[id.fuelRange].state) > 0) r.fuelRangeEnd = real;
      fuelLitres(r, cfg);
      const ok = fuelBoundary(r, start, t0);
      if (ok || lb === FUEL_CTX_LOOKBACK_DAYS[FUEL_CTX_LOOKBACK_DAYS.length - 1]) {
        r.incompleteStart = !ok;
        if (fuelCtxCache.size >= 8) fuelCtxCache.delete(fuelCtxCache.keys().next().value);
        fuelCtxCache.set(key, { at: real, raw: r });
        return r;
      }
    }
    return null;
  };
  const body = () => d.querySelector(".en-body");
  const empty = (icon, txt, retry) => { const b = body(); if (!b) return; dropZooms(b); b.innerHTML = `${options.chartOnly?'<div class="en-nav"></div>':todayView?'':'<section class="en-card en-period"><div class="en-nav"></div></section>'}<div class="en-empty">${ico(icon)}<span>${esc(txt)}</span>${retry ? `<button class="btn sm" data-retry>${esc(T("Retry"))}</button>` : ""}</div>`;paintNav(get().locale?.language||"en"); };
  let selT = null,chartRange=null,chartAxis="auto",chartHidden={},chartNodes=null;
  const repaintChart=(wrapper,m,ctx)=>{const template=document.createElement('template');template.innerHTML=renderEnergyGraph(m,ctx);const active=wrapper.getRootNode().activeElement,hadFocus=!!active&&active.matches?.('svg.en-ch')&&wrapper.contains(active);wrapper.innerHTML=template.content.querySelector('.en-cw').innerHTML;const block=wrapper.closest('.energy-chart-block'),fresh=template.content.querySelector('.energy-chart-block');const head=block?.querySelector('.en-chead'),stats=block?.querySelector('.en-stats');if(head&&fresh)head.innerHTML=fresh.querySelector('.en-chead').innerHTML;if(stats&&fresh)stats.innerHTML=fresh.querySelector('.en-stats').innerHTML;bind(m,ctx);if(hadFocus)wrapper.querySelector('svg.en-ch')?.focus({preventScroll:true});};
  /* tap/drag on the chart: vertical line and the values at that moment */
  const bind = (m, ctx) => {
    const b = body(), svg = b && b.querySelector("svg.en-ch"), tip = b && b.querySelector(".en-tip"), cur = svg && svg.querySelector(".en-cur"); if (!svg || !tip || !cur) return;
    chartNodes={svg,tip,cur};
    const hide = () => { selT = null; cur.setAttribute("visibility", "hidden"); tip.hidden = true; };
    const t0 = Number(svg.dataset.t0), span = Number(svg.dataset.span), ymin = Number(svg.dataset.ymin), ymax = Number(svg.dataset.ymax) || 100, VW = Number(svg.dataset.width)||340, left=Number(svg.dataset.left)||10, right=Number(svg.dataset.right)||10, top=Number(svg.dataset.top)||12, ph=Number(svg.dataset.height)||96, plotWidth=VW-left-right, nl=ctx.fmt?.numberLocale||ctx.lang, f0 = (n) => new Intl.NumberFormat(nl, { maximumFractionDigits: 0 }).format(n);
    const fmt = { format: (t) => K.haFmt(get()).wdh(t) };
    const batt = chartSeries(m.batt), fuel = chartSeries(m.fuel); /* the tooltip reads what the lines draw */
    const show = (t) => {
      if(t0>m.now){tip.hidden=true;return;}t = Math.min(m.now,t0+span, Math.max(t0, t)); selT = t;
      const bv = at(batt, t), fv = fuel.length ? at(fuel, t) : NaN, vx = left + (t - t0) / span * plotWidth;
      const chg = m.chg.find((g) => t >= g.s && t <= (g.live ? ctx.now : g.e)), drv = !chg && m.drv.find((g) => t >= g.s && t <= g.e);
      const stx = chg ? [CL_OK, T("Charging") + " " + (chg.dc ? "DC" : "AC")] : drv ? (drv.fuel > 0 ? [CL_FUEL, petrolDrive()] : [CL_DRV, T("Driving")]) : ["var(--ds-fg2)", T("Parked")];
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
    const up = (e) => { down = false; if (e?.type === "pointercancel") hide(); }; svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
    svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !down && !e.buttons) hide(); });
    const wrapper=svg.parentElement,block=wrapper.closest('.energy-chart-block');
    /* BF-22E/F: series switches and the Auto / 0-100 % axis: one repaint of the head and the plot (the zoom stays) */
    if(block&&!block._enTools){block._enTools=true;block.addEventListener('click',e=>{const axis=e.target.closest('[data-enaxis]'),series=e.target.closest('[data-enseries]');if(!axis&&!series)return;
      const {m:mm,ctx:cc}=lastChart||{m,ctx};if(axis)chartAxis=cc.yMode=axis.dataset.enaxis;else{const key=series.dataset.enseries,next={...(cc.hidden||{})};next[key]=!next[key];const fuelShown=cc.hasFuel&&mm.fuel?.length>0;if(next.batt&&(next.fuel||!fuelShown))return;chartHidden=cc.hidden=next;}
      repaintChart(block.querySelector('.en-cw'),mm,cc);block.querySelector(axis?'[data-enaxis="'+axis.dataset.enaxis+'"]':'[data-enseries="'+series.dataset.enseries+'"]')?.focus({preventScroll:true});});}
    if(!wrapper._dcChartZoom)wrapper._dcChartZoom=window.__DEEPAL_COMPANION_UI.mountChartZoom(wrapper,()=>({start:m.t0,end:energyDayStart(m.nDays,m.timezone,m.t0)}),range=>{chartRange=range;ctx.zoomRange=range;repaintChart(wrapper,m,ctx);},{minSpan:3600000,initial:chartRange,controlsHost:wrapper.parentElement.querySelector('.en-leg'),onNavigateStart:()=>{selT=null;const n=chartNodes;if(n){n.cur.setAttribute("visibility","hidden");n.tip.hidden=true;}}});
    if (selT !== null) show(selT);
  };
  let off = 0, period = 7, reqId = 0, limitT = null;
  let costView=false,lastEnergyModel=null;
  period = "week"; /* one meaning in every tab and in the Control Center: "week" (Monday to Sunday), "month" (calendar month), "d30" (the last 30 days, under Custom) or an applied custom range */
  /* The custom period (shared with Energy Insights and Battery & Petrol History through the date-range module).
     `custom` is the applied window; `drOpen` shows the editor and never changes what the view shows until Apply. */
  let custom = null, lastCustom = null, drOpen = false, drEditor = null, prefLoaded = false, prefJob = null, picked = false; /* lastCustom: the dates Custom opens again after a preset was chosen */
  const vehKey = card._c?.prefix || "s05";
  const DR = () => window.__DEEPAL_COMPANION_DATE_RANGE;
  const customActive = () => !!custom && !drOpen;
  const drReady = window.__DEEPAL_COMPANION_DATE_RANGE ? Promise.resolve() : import("/deepal_companion/frontend/date-range.js?v=2.3.0&rev=20261230-32").catch(() => null);
  drReady.then(() => { const M = DR(); if (!stop && M && d.isConnected && !d.querySelector("style[data-dr]")) { const s = document.createElement("style"); s.dataset.dr = "1"; s.textContent = M.CSS; d.append(s); } });
  const zone=()=>K.haFmt(get()).timeZone;
  /* calendar weeks and months in the Home Assistant time zone; `o` steps back (0 = the running one) */
  const monthOf = (t) => { const x = energyZoneFields(zone(), t); return energyDayStart(1 - Number(x.day), zone(), t); };
  const weekday = (t) => { const x = energyZoneFields(zone(), t); return K.haFmt(get()).weekOffset((new Date(Date.UTC(+x.year, +x.month - 1, +x.day)).getUTCDay() + 6) % 7); }; /* days since the week began */
  const monthAt = (o, now) => { let t = monthOf(now); for (let i = 0; i > o; i--) t = monthOf(t - 36e5); return t; };
  const wkStart = (o,now=Date.now()) => customActive() ? custom.start : period === "month" ? monthAt(o, now) : period === "d30" ? energyDayStart(-29, zone(), now) : energyDayStart(-weekday(now) + 7 * o, zone(), now);
  const wkEnd = (o,now=Date.now()) => customActive() ? custom.end : period === "month" ? monthOf(monthAt(o, now) + 32 * 864e5) : period === "d30" ? energyDayStart(1, zone(), now) : energyDayStart(-weekday(now) + 7 * o + 7, zone(), now);
  /* the days that are drawn: a running week or month stops at today, so no empty future is shown */
  const shownDays = (now) => customActive() ? custom.days : Math.max(1, Math.round((Math.min(wkEnd(off, now), energyDayStart(1, zone(), now)) - wkStart(off, now)) / 864e5));
  /* bring the window to a day outside it (a refuelling saved in another month, a price opened from Today): its calendar month */
  const showDay = (t) => {
    picked = true;
    const now = Date.now(); if (!Number.isFinite(t) || t > now || (t >= wkStart(off, now) && t < wkEnd(off, now))) return;
    custom = null; drOpen = false; period = "month"; off = 0;
    while (off > -240 && wkStart(off, now) > t) off--;
  };
  /* the inline calendar editor (the shared date-range module): two date fields, the day count, Cancel and Apply.
     Opening it restores the applied dates; nothing is requested until Apply. */
  const mountCustomEditor = (lang) => {
    const host = d.querySelector("[data-dr-host]"), M = DR();
    if (!host) return;
    if (!M) { drOpen = false; paintNav(lang); return; }
    drEditor?.destroy(); drEditor = null;
    drEditor = M.editor(host, {
      t: T, lang, tz: zone(), fmt: K.haFmt(get()), from: (custom || lastCustom)?.from || "", to: (custom || lastCustom)?.to || "",
      quick: [{ label: T("Last 30 days"), on: !custom && period === "d30", pick: () => pickPeriod("d30") }],
      onCancel: () => { drOpen = false; drEditor = null; paintNav(lang); },
      onApply: async (from, to) => {
        try {
          const w = await M.resolve(get(), from, to);
          if (stop || !d.isConnected) return false;
          picked = true; custom = { from: w.from, to: w.to, start: w.start * 1000, end: w.end * 1000, days: w.days };
          lastCustom = { from: custom.from, to: custom.to }; /* returning to Custom gives these dates back */
          drOpen = false; drEditor = null; off = 0; selT = null; chartRange = null;
          M.save(get(), vehKey, "energy", { mode: "custom", from: custom.from, to: custom.to });
          startPeriodLoading(); run(true, true);
          return true;
        } catch (error) { return { error: tError(error?.message) }; }
      },
    });
    drEditor?.focus();
  };
  /* a preset of the shared period: saved for History and Costs together */
  const pickPeriod = (next) => {
    picked = true;
    custom = null; drOpen = false; drEditor?.destroy(); drEditor = null; off = 0; period = next; selT = null; chartRange = null;
    const M = DR(); if (M) M.save(get(), vehKey, "energy", M.withLast({ mode: next }, lastCustom));
    startPeriodLoading(); run(true, true);
  };
  const chartW = () => Math.max(260, Math.round(body()?.clientWidth || 340) - (options.chartOnly ? 0 : 52)); /* the folded chart section has its own padding, and no size while it is closed */
  const costsOpen = () => costView; /* prices and refuellings go back further than the recorder */
  const paintNav = (lang) => {
    const n = d.querySelector(".en-nav"); if (!n) return;
    const now=Date.now(),t0=wkStart(off,now),t1=wkEnd(off,now)-1, F=K.haFmt(get()), fm = { format: (t) => F.dm(t) };
    const noPrev = !options.chartOnly && !costsOpen() && limitT !== null && limitT > t0, days = limitT !== null ? Math.max(1, Math.round((Date.now() - limitT) / 86400000)) : 0;
    const limitNote = days === 1 ? "History starts about 1 day ago." : "History starts about {0} days ago.";
    const M = DR(), shown = customActive(), range = shown ? M.label(custom.from, custom.to, lang, zone(), custom.from.slice(0, 4) !== custom.to.slice(0, 4), F) : "";
    const isOn = (value) => drOpen ? value === "custom" : value === "custom" ? !!custom || period === "d30" : !custom && period === value;
    const segBtn = (value, text) => `<button data-period="${value}" data-k="period" class="${isOn(value) ? "on" : ""}" aria-pressed="${isOn(value)}">${text}</button>`;
    const rolling = !custom && period === "d30", month = period === "month";
    const title = month ? F.monthYear?.(t0 + 864e5) || fm.format(t0) + " – " + fm.format(t1) : fm.format(t0) + " – " + fm.format(t1);
    const sub = off === 0 ? T(month ? "This month" : "This week") : off === -1 ? T(month ? "Last month" : "Last week") : month ? fm.format(t0) + " – " + fm.format(t1) : T("Week");
    const dates = shown || rolling
      ? M ? M.row({ t: T, text: rolling ? esc(T("Last 30 days")) : range }) + `<p class="hint en-custom-note">${esc(rolling ? fm.format(t0) + " – " + fm.format(t1) : T("{0} days selected", custom.days))}</p>` : `<div class="en-dates"><div class="en-wk"><b>${esc(T("Last 30 days"))}</b></div></div>`
      : `<div class="en-dates"><button class="btn" data-wk="-1" aria-label="${esc(T(month ? "Previous month" : "Previous period"))}"${noPrev ? " disabled" : ""}>${ico("chevl")}</button><div class="en-wk"><b>${esc(title)}</b><small>${esc(sub)}</small></div><button class="btn" data-wk="1" aria-label="${esc(T(month ? "Next month" : "Next period"))}"${off >= 0 ? " disabled" : ""}>${ico("chevr")}</button></div>`;
    n.innerHTML = `<div class="seg" role="group" aria-label="${esc(T("Period"))}">${segBtn("week", esc(T("Week")))}${segBtn("month", esc(T("Month")))}${segBtn("custom", (M ? M.ICON : "") + "<span>" + esc(T("Custom")) + "</span>")}</div>${drOpen ? '<div class="en-custom" data-dr-host></div>' : dates}${noPrev && !shown ? `<p class="hint en-lim">${esc(T(limitNote, days))}</p>` : ""}`;
    if (drOpen) mountCustomEditor(lang);

  };
  const startPeriodLoading = () => {
    const b=body();if(!b)return;b.style.minHeight=b.getBoundingClientRect().height+'px';b.classList.add('is-period-loading');b.setAttribute('aria-busy','true');
    b.querySelectorAll('.en-period-loader,.en-load-error').forEach(node=>node.remove());
    const target=b.querySelector('.en-tot,.cct-top')||b.querySelector('.en-cw')||b, /* over the figures that are being replaced: they are always in view, the chart may be folded */
      loader=document.createElement('div');loader.className='en-period-loader';loader.setAttribute('role','status');loader.setAttribute('aria-label',T('Loading history'));loader.innerHTML=LOAD();target.append(loader);
  };
  const refuelOpen = () => !!d.querySelector(".fh-x .fh-edit");
  /* a redraw that the user did not ask for keeps the place, the open location and the field in use */
  const keepPlace = () => {
    const back = window.__DEEPAL_COMPANION_UI.holdScroll(body()), ui = costs.editor && costs.editorNode?.isConnected ? costs.captureUi() : null;
    return () => { if (ui && costs.editor) costs.restoreUi(ui); back(); };
  };
  costs.hold = refuelOpen;
  /* run(first, force, redo): run(true…) = opened or changed by the user, run(false) = the timed refresh, redo = a skipped load done again */
  const run = async (first, force, redo) => {
    const timed = !first && !force;
    /* asked before the load and again before the body is replaced, because an editor may be opened meanwhile. The timed refresh is simply
       skipped while any editor is open; a load the user asked for is redone after the edit is saved, closed or cancelled (costs.resume) */
    const blocked = () => timed ? costs.dirty || refuelOpen() || !!d.querySelector(".cc-editor form") : (costs.dirty || (!!redo && refuelOpen())) && (costs.missedRun = true);
    if (stop || !get() || blocked() || (busy && !force)) return; busy = true; const my = ++reqId;
    costs.loading = my; costs.missedRun = false;
    try {
      await costs.ready; if (stop || !d.isConnected) return;
      if (!d.isConnected) return; /* a detached sheet (closed card, removed view) sends no history, session or refuelling request */
      const hass = get(), st = S(), id = ids(), real = Date.now(), cfg = card._c || {}, cap = card._battKwh ? card._battKwh() : (Number(cfg.battery_kwh) > 0 ? Number(cfg.battery_kwh) : DEF_KWH);
      if (!prefLoaded) { /* the saved choice, once. A tab opened while it still loads waits for the same read; a period the user chose meanwhile wins */
        prefJob ??= (async () => {
          await drReady; const M = DR(); if (!M || stop || !d.isConnected) return;
          const pick = (await M.load(hass, vehKey)).energy; if (stop) return;
          lastCustom ??= M.lastOf(pick); if (picked) return;
          if (pick && pick.mode === "custom" && typeof pick.from === "string" && typeof pick.to === "string") {
            try { const w = await M.resolve(hass, pick.from, pick.to); if (!stop && !picked) custom = { from: w.from, to: w.to, start: w.start * 1000, end: w.end * 1000, days: w.days }; }
            catch (_) { /* an obsolete or invalid saved range falls back to the preset */ }
          } else if (pick && ["week", "month", "d30"].includes(pick.mode)) period = pick.mode;
        })();
        await prefJob; prefLoaded = true; if (my !== reqId || stop || !d.isConnected) return;
      }
      const nDS = shownDays(real);
      if(todayView&&hass.companionRequest&&st[id.batt]){
        const F=K.haFmt(hass),lang=hass.locale?.language||hass.language||"en",fuelOn=card._hasFuel?card._hasFuel():cfg.powertrain!=="ev",hasFuel=fuelOn&&!!st[id.fuel];
        const old=costs.today,goal=window.__DEEPAL_COMPANION_UI?.chargeTarget?.(st[id.batt]?.state,true,st[id.left]?.state,cfg.charge_target),end=window.__DEEPAL_COMPANION_UI?.chargeEnd?.(st[id.batt]?.state,true,st[id.left]?.state,cfg.charge_target,real);
        /* the values of the last reading stay while the next one loads; the first time each block waits on its own */
        const x=costs.today={...(old||{}),fmt:F,U:unitsOf(hass,st[id.odo]),lang,now:real,hasFuel,admin:hass.user?.is_admin!==false,symbol:costs.unit(),money:v=>costs.money(v),rate:v=>costs.rate(v),profiles:costs.data.profiles,
          st:shownStates(hass,st,id),left:window.__DEEPAL_COMPANION_UI?.leftHm?.(st[id.left]?.state)??st[id.left]?.state,target:goal&&goal.goal<100?{pct:goal.goal,text:goal.reached?T("Target {0}% reached",goal.goal):T("Target {0}%",goal.goal)}:null,end:end?.pct<100?{pct:end.pct,minutes:end.minutes,at:end.eta.getTime()}:null};
        const mine=()=>my===reqId&&!stop&&d.isConnected&&todayView,paint=()=>{if(mine()){costs.today=x;paintToday(body(),x);}};
        paint();
        const iso=t=>new Date(t).toISOString(),month=monthOf(real),since=energyDayStart(1-TODAY_PRICE_DAYS,zone(),real),t28=energyDayStart(-TODAY_USUAL_DAYS,zone(),real);
        const FU=window.__DEEPAL_COMPANION_FUEL;
        const cost=hass.companionRequest("expenses_get",{start_time:iso(month),end_time:iso(real),distance:true}).then(r=>{x.expenses=r||null;},()=>{x.expenses=null;}).then(paint);
        const prices=Promise.all([
          hass.companionRequest("sessions",{start_time:iso(since),end_time:iso(real)}).catch(()=>null),
          hasFuel&&FU?FU.request(card,"refuel_list",{start_time:since/1000,end_time:real/1000}).catch(()=>null):null,
        ]).then(([answer,fuel])=>{
          const rows=Array.isArray(answer)?answer:Array.isArray(answer?.rows)?answer.rows:null;
          if(rows){const done=rows.filter(g=>!g.live).sort((a,b)=>b.s-a.s);x.live=rows.find(g=>g.live)||null;x.last=done[0]||null;
            x.unpriced=[...done.filter(g=>g.id&&!Number.isFinite(g.pricing?.cost)).map(row=>({kind:"charge",t:row.s,row})),...(fuel?.available?fuel.rows||[]:[]).filter(r=>r.total==null).map(row=>({kind:"refuel",t:row.t,row}))].sort((a,b)=>b.t-a.t);}
        }).then(paint);
        const week=(async()=>{
          const keys=["batt","odo","pow","fuel","volume"].filter(k=>st[id[k]]&&(hasFuel||(k!=="fuel"&&k!=="volume")));
          /* four weeks of history are read again only after the car moved or its fuel changed, on a new day, or after ten minutes */
          const seen=JSON.stringify([vehKey,zone(),t28,cap,hasFuel,cfg.fuel_tank_l,cfg.fuel_max,cfg.refuel_source,...["odo","fuel","volume","fuelRange"].map(k=>[id[k],st[id[k]]?.state,st[id[k]]?.attributes?.unit_of_measurement])]);
          if(x.days&&x.weekSeen===seen&&real-x.weekAt<TODAY_WEEK_TTL_MS)return;
          try{
            const [res,fctx]=await Promise.all([hass.callWS({type:"history/history_during_period",start_time:iso(t28),end_time:iso(real),entity_ids:keys.map(k=>id[k]),include_start_time_state:true,significant_changes_only:false,minimal_response:true,no_attributes:true}),
              hasFuel&&st[id.fuelRange]?loadFuelCtx(hass,st,id,cfg,t28,real,my).catch(()=>null):null]);
            const raw={ac:[],dc:[]};for(const k of ["batt","odo","pow","fuel","volume"])raw[k]=rowsOf(res&&res[id[k]]);
            if(!litreUnit(st[id.volume]?.attributes?.unit_of_measurement))raw.volume=[];
            raw.cfg=cfg;raw.k=rawUnits(hass,st,id);if(fctx)raw.fuelCtx=fctx;fuelLitres(raw,cfg);
            const m=model(raw,real,cap,t28,TODAY_USUAL_DAYS+1,true,zone()),first=raw.odo.find(p=>Number.isFinite(num(p[1])));
            m.firstReading=first?Math.max(first[0],t28):NaN;
            x.usual=todayUsualKm(m,raw.k.odo);x.days=m.days.slice(-7);
            const whole=my===reqId&&(fctx!==null||!hasFuel||!st[id.fuelRange]); /* an interrupted or incomplete read is never kept */
            x.weekSeen=whole?seen:null;x.weekAt=real;
          }catch(_){if(!x.days)x.days=null;}
        })().then(paint);
        await Promise.all([cost,prices,week]);
        return;
      }
      if(costView&&hass.companionRequest){
        if(typeof card._compOpenFuel==="number")showDay(card._compOpenFuel); /* Fuel history from the card strip */
        await costs.load();
        /* the same window as History (the shared period): charging, refuelling and every total follow it */
        const FU=window.__DEEPAL_COMPANION_FUEL,F=K.haFmt(hass),start=wkStart(off,real),next=Math.min(wkEnd(off,real),energyDayStart(1,zone(),real)),lang=hass.locale?.language||hass.language||"en";
        paintNav(lang);
        /* every total of the tab, the distance and the cost per km are the backend's (expenses_get); the rows only fill the list and the chart */
        const until=Math.min(next-1,real),readExpenses=()=>hass.companionRequest("expenses_get",{start_time:new Date(start).toISOString(),end_time:new Date(until).toISOString(),distance:true}).catch(()=>null);
        const [available,fuel,expenses]=await Promise.all([EN.loadChargingSessions(card),FU?.loadMonth?FU.loadMonth(card,start,next):null,readExpenses()]);
        if(my!==reqId||stop||!d.isConnected)return; /* a detached sheet sends no odometer request */
        const charges=available.rows;
        const m={chg:charges,days:[],t0:charges.length?charges[0].s:real,now:real};
        const ctx={cap,lang,fmt:F,U:unitsOf(hass,st[id.odo]),now:real,currency:hass.config?.currency};
        const tl={start,end:Math.min(next,real),month:start,next,now:real,mode:custom?"custom":period,fuel,expenses,fm:fuel&&!fuel.error?FU.fmt(hass,fuel.currency):null,money:v=>costs.money(v),canEdit:hass.user?.is_admin!==false,css:FU?.css||"",
          name:g=>{const r=costs.record(g)||g.assignment;return r?.profile?profileName(r.profile):"";}};
        costs.tl=tl;costs.ctx=ctx;
        /* after a price change: the rows follow at once and the new totals are read from the backend before they are shown */
        let current=true; /* the first paint follows the read above */
        m.costTimeline={paint:async()=>{
          if(!current){
            const fresh=new Map(costTimelineCharges(m.chg,tl,ctx).map(r=>[r.id,r.html]));
            body()?.querySelectorAll('.cct-c[data-charge]').forEach(row=>{const html=fresh.get(row.dataset.charge);if(html&&html!==row._html){const box=document.createElement("template");box.innerHTML=html;box.content.firstChild._html=html;row.replaceWith(box.content.firstChild);}});
            const totals=await readExpenses();if(costs.tl!==tl)return;tl.expenses=totals; /* a failed read: the old total no longer matches the prices, so it is unknown */
          }
          current=false;const top=body()?.querySelector('.cct-top');if(top)top.innerHTML=costTimelineTop(m.chg,tl,ctx);}};
        if(blocked())return; /* an editor opened while this was read is never replaced */
        costs.archiveOnly=true;const back=first?null:keepPlace();
        body().innerHTML=renderCostTimeline(charges,tl,ctx);paintNav(lang);
        if(available.warning){const note=document.createElement("p");note.className="cc-info";note.textContent=available.warning;body().prepend(note);}
        if(fuel&&!fuel.error){ /* plug-in hybrid: one list, the charges mixed with the refuellings (their editors stay the fuel module's) */
          await FU.mountHistory(body(),card,{data:fuel,host:body().querySelector('.cct-fuel'),merge:{title:T("Transactions"),rows:costTimelineCharges(charges,tl,ctx),note:costTimelineCount} /* the same title a battery-only car gets, and true after the window moves */,follow:showDay,reload:()=>run(false,true)});
          if(my!==reqId||stop)return;
        }
        /* what Today asked for: one price editor or the Add refuelling form, opened in place */
        const want=costs.pending;costs.pending=null;
        if(want?.kind==="charge"&&tl.canEdit&&charges.some(g=>String(g.s)===want.id))costs.editor=want.id;
        costs.decorate(m,ctx);back?.();
        if(want?.kind==="refuel")[...body().querySelectorAll("[data-fh-edit]")].find(n=>n.dataset.fhEdit===want.id)?.click();
        if(want?.kind==="add")body().querySelector('[data-fh="add"]')?.click();
        if(want&&want.kind!=="list")body().querySelector(".fh-edit,.cc-editor form")?.scrollIntoView?.({block:"center"});
        return;
      }
      costs.archiveOnly=false;

      const t0 = wkStart(off,real), tEnd = Math.min(real,wkEnd(off,real)), cur = customActive() ? custom.end > real : off === 0, lang = (hass.locale && hass.locale.language) || hass.language || "en";
      paintNav(lang);
      if(options.chartOnly)d.dispatchEvent(new CustomEvent('energy-period',{detail:{start:t0,end:tEnd,period:nDS,custom:customActive()?{from:custom.from,to:custom.to}:null},bubbles:true}));
      if (!st[id.batt]) { empty("info", T("Battery sensor not found. Check the prefix in Settings → Vehicle.")); return; }
      const fuelOn = card._hasFuel ? card._hasFuel() : cfg.powertrain !== "ev"; /* an electric car has no fuel data to load or draw */
      const want = ["batt", "ac", "dc", "odo", "pow", "fuel", "volume"].filter((k) => st[id[k]] && (fuelOn || (k !== "fuel" && k !== "volume")));
      let fuelUnread = false;
      const rangeOn = fuelOn && !options.chartOnly && !!st[id.fuelRange] && !!id.fuelRange;
      const fuelCtxP = rangeOn ? loadFuelCtx(hass, st, id, cfg, t0, real, my).catch(() => { fuelUnread = true; return null; }) : null;
      let res;
      try {
        res = await hass.callWS({ type: "history/history_during_period", start_time: new Date(t0).toISOString(), end_time: new Date(tEnd).toISOString(), entity_ids: want.map((k) => id[k]), include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true });
      } catch (_) { if (my === reqId && !stop){if(!body().querySelector('.en-tot'))empty("alert", T("Couldn't load history from Home Assistant."), true);else{const note=document.createElement('p');note.className='en-load-error';note.textContent=T("Couldn't load history from Home Assistant.");body().querySelector('.en-nav')?.after(note);}}return; }
      if (my !== reqId || stop || !d.isConnected) return;
      const fctx = fuelCtxP ? await fuelCtxP : null;
      if (my !== reqId || stop || !d.isConnected) return;
      const raw = {}; for (const k of ["batt", "ac", "dc", "odo", "pow", "fuel", "volume"]) raw[k] = rowsOf(res && res[id[k]]);
      if(!litreUnit(st[id.volume]?.attributes?.unit_of_measurement))raw.volume=[];
      raw.cfg = cfg; raw.k = rawUnits(hass, st, id);
      if (fctx) raw.fuelCtx = fctx;
      /* refuelling from the fuel level: litres = level % x tank (the same source and tank setting the backend uses) */
      fuelLitres(raw,cfg);
      /* recorder limit: if the data starts inside the week (or is missing) there is no older history */
      const fr = raw.batt.length ? raw.batt[0][0] : null;
      if (fr === null) { if (limitT === null) limitT = tEnd; } else if (fr > t0 + 5 * 60e3) limitT = limitT === null ? fr : Math.min(limitT, fr);
      paintNav(lang);
      const m = model(raw, tEnd, cap, t0, nDS, cur, K.haFmt(hass).timeZone);
      if (hass.companionRequest) {
        const archiveRows = await hass.companionRequest("sessions", {
          start_time: new Date(t0).toISOString(), end_time: new Date(tEnd).toISOString()
        }).catch(() => { m.chargesUnread = true; return []; }); /* said on the page: missing charges must not look like none */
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
      const ctx = { zoomRange:chartRange,yMode:chartAxis,hidden:chartHidden,chartWidth: chartW(), fmt: K.haFmt(hass), U: unitsOf(hass, st[id.odo]), lang, cap, cur, st: shownStates(hass, st, id), hasFuel: fuelOn && !!st[id.fuel], now: real, target: cfg.charge_target, tabs: !!d.querySelector(".en-cost-tabs") };
      if (stop || !d.isConnected) return; /* detached or dismissed while the history loaded: no session request */
      const fresh = await costs.history(m);
      if (my !== reqId || stop) return;
      if (fresh === false || costs.dirty) { costs.missedRun = true; return; } /* a save made this read stale, or an edit started: the load is redone (finally / costs.resume) */
      /* the day's refuellings for the Per day fuel column: backend records only (a plug-in hybrid); nothing is sent from a detached sheet */
      if (ctx.hasFuel && !options.chartOnly && d.isConnected) {
        const FU = window.__DEEPAL_COMPANION_FUEL;
        try { const data = FU ? await FU.request(card, "refuel_list", { start_time: t0 / 1000, end_time: tEnd / 1000 }) : null; if (data?.available) ctx.refuels = { average: data.average || null, rows: data.rows || [], dayTotals: data.day_totals && typeof data.day_totals === "object" ? data.day_totals : null, fm: FU.fmt(hass, data.currency), money: (v, c) => FU.fmt(hass, c || data.currency).money(v), currency: data.currency }; } catch (error) { ctx.refuelsUnread = !/Unknown Companion operation/i.test(error?.message || ""); /* an older backend has no refuellings */ }
        if (my !== reqId || stop) return;
        if (costs.dirty) { costs.missedRun = true; return; }
      }
      ctx.unread = [m.chargesUnread && T("The saved charges could not be read, so some may be missing."), ctx.refuelsUnread && T("The refuellings could not be read."), fuelUnread && T("The fuel history could not be read.")].filter(Boolean);
      ctx.chartWidth=chartW();
      lastChart={m,ctx};
      if(options.chartOnly){
        const template=document.createElement("template");template.innerHTML=view(m,ctx);
        const chart=template.content.querySelector(".en-cw")?.parentElement;
        if(chart){dropZooms(body());body().replaceChildren(chart);body().insertAdjacentHTML("afterbegin",'<div class="en-nav"></div>');paintNav(lang);bind(m,ctx);}else empty("info",T("No battery history yet. The Home Assistant recorder must record it."));
        return;
      }
      if (blocked()) return;
      const back = first ? null : keepPlace();
      dropZooms(body());
      lastEnergyModel=m;
      body().innerHTML = view(m, ctx); paintNav(lang); bind(m, ctx); costs.decorate(m, ctx); sayUnread(ctx); back?.();
      if (res?._companion_damaged) { const note = document.createElement("p"); note.className = "en-load-error en-damaged"; note.setAttribute("role", "status"); note.textContent = T("Part of the saved history is damaged and could not be read."); body().prepend(note); }
    } finally { if (costs.loading === my) costs.loading = 0; if (my === reqId && !stop){busy = false;const b=body();if(b){b.querySelectorAll('.en-period-loader').forEach(node=>node.remove());b.classList.remove('is-period-loading');b.removeAttribute('aria-busy');b.style.minHeight='';}resizeChart();} if (my === reqId && !stop && d.isConnected) costs.resume?.(); }
  };
  /* A part that could not be read is named: it must not look like "no data". */
  const sayUnread = (ctx) => { for (const text of [...(ctx.unread || [])].reverse()) { const note = document.createElement("p"); note.className = "en-load-error en-unread"; note.setAttribute("role", "status"); note.textContent = text; body().prepend(note); } };
  costs.rerun = () => run(false, true, true); /* a load skipped or made stale by a save is redone once (ChargingCosts.resume) */
  d.classList.add("enpanel");
  d.innerHTML = `<style>${PCSS}</style><div class="en-body"><div class="en-nav"></div>${LOAD()}</div>`;
  infoOpen = false;
  /* an open refuelling editor or Add form with typed values keeps the period: changing it would drop what was typed */
  const refuelTyped = () => {
    if (![...d.querySelectorAll(".fh-x .fh-edit input")].some((input) => input.value !== input.defaultValue)) return false;
    const status = d.querySelector(".fh-x [data-fh-status]"); if (status) { status.hidden = false; status.setAttribute("role", "status"); status.textContent = T("Save or close the editor before changing dates."); }
    return true;
  };
  /* a folded section keeps the user's choice */
  d.addEventListener("toggle", (e) => {
    const key = e.target?.dataset?.enSec; if (!key || !(key in secOpen)) return; secOpen[key] = e.target.open;
  }, true);
  d.addEventListener("click", () => { if (costs.missedRun) setTimeout(() => costs.resume(), 0); }); /* a refuelling editor that held a load back may just have been closed */
  let todayView=false;
  if(get()?.companionRequest&&!options.chartOnly){
    const MODES=[["today",T("Today")],["energy",T("History")],["costs",T("Costs")]];
    const tabs=document.createElement("div");tabs.className="en-cost-tabs";
    todayView=true;costs.ownTab=true; /* prices and their profiles have their own tab: History shows no second cost summary */
    if(card._compOpenCosts){card._compOpenCosts=false;costView=true;todayView=false;}
    const now=()=>costView?"costs":todayView?"today":"energy";
    tabs.innerHTML=MODES.map(([key,label])=>'<button data-en-mode="'+key+'" aria-pressed="'+(key===now())+'">'+esc(label)+'</button>').join("");
    d.insertBefore(tabs,body());
    const busySay=()=>{costs.message=T("Save or close the location editor first.");const status=costs.editorNode?.querySelector("[role=status]");if(status){status.hidden=false;status.textContent=costs.message;}};
    /* false while something typed would be lost: the tab stays and says so */
    const show=mode=>{
      if(costs.dirty||costs.saving||(costs.editor==="profiles"&&costs.autoTimer)){busySay();return false;}
      if(costView&&mode!=="costs"&&refuelTyped())return false;
      costView=mode==="costs";todayView=mode==="today";
      costs.editor=null;costs.message="";drOpen=false;drEditor?.destroy();drEditor=null;selT=null;
      tabs.querySelectorAll("button").forEach(n=>n.setAttribute("aria-pressed",String(n.dataset.enMode===mode)));
      dropZooms(body());body().innerHTML=LOAD();run(true,true);return true;
    };
    tabs.addEventListener("click",event=>{const button=event.target.closest("[data-en-mode]");if(button)show(button.dataset.enMode);});
    /* Today's shortcuts: a tab, one price editor in Costs, the Add refuelling form, or one of the user's profiles on a charge */
    d.addEventListener("click",async event=>{
      if(!todayView)return;
      const b=event.target.closest?.("[data-td-go],[data-td-price],[data-td-add],[data-td-assign]");if(!b||b.disabled)return;
      event.preventDefault();
      if(b.dataset.tdGo){if(b.dataset.tdGo==="costs"){costs.pending={kind:"list"};custom=null;period=b.dataset.tdPeriod||"month";off=0;}show(b.dataset.tdGo);return;}
      if(b.dataset.tdPrice){costs.pending={kind:b.dataset.tdPrice,id:b.dataset.id};showDay(Number(b.dataset.t));show("costs");return;}
      if("tdAdd" in b.dataset){costs.pending={kind:"add"};show("costs");return;}
      const box=b.closest(".td-price"),say=text=>{const p=box?.querySelector(".td-say");if(p){p.hidden=!text;p.textContent=text||"";}};
      if(box?._busy)return;box._busy=true;say("");
      const buttons=[...box.querySelectorAll("button")];buttons.forEach(n=>n.disabled=true);b.setAttribute("aria-busy","true");
      try{
        await get().companionRequest("charge_profile_assign",{session_id:b.dataset.id,profile_id:b.dataset.tdAssign});
        await costs.load();card._loadRemote?.(); /* the card's own reminder follows at once */
        if(d.isConnected&&todayView)await run(false,true);
      }catch(error){say(tError(error?.message||String(error)));}
      finally{box._busy=false;b.removeAttribute("aria-busy");buttons.forEach(n=>n.disabled=false);}
    });
  }
  /* costs tab timeline: the tap/keyboard read-out of the cost chart */
  const cctShow=(g)=>{const tip=g?.closest('.cct-chart')?.querySelector('.cct-tip');if(!tip)return;tip.textContent=g.dataset.tip||'';tip.hidden=!g.dataset.tip;g.closest('svg').querySelectorAll('[data-cct-week]').forEach(n=>n.classList.toggle('on',n===g));};
  d.addEventListener("click",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(week){cctShow(week);return;}
    /* anywhere on a charge row opens what its pencil opens */
    const row=costView&&event.target.closest?.('.cct-c[data-charge]');if(row&&!event.target.closest("button"))row.querySelector('[data-cc="session"]')?.click();
  });
  d.addEventListener("keydown",event=>{
    const week=event.target.closest?.('[data-cct-week]');if(!week)return;
    if(event.key==="Enter"||event.key===" "){event.preventDefault();cctShow(week);return;}
    if(!["ArrowLeft","ArrowRight"].includes(event.key))return;event.preventDefault();
    const all=[...week.closest('svg').querySelectorAll('[data-cct-week]')],i=Math.max(0,Math.min(all.length-1,all.indexOf(week)+(event.key==="ArrowRight"?1:-1)));all[i].focus();cctShow(all[i]);
  });

  d.addEventListener("click", (e) => {
    if (e.target.closest("[data-cc]")) return;
    const sortBtn = e.target.closest("[data-ensort]"), unitBtn = e.target.closest("[data-entoggle]");
    if (sortBtn || unitBtn) {
      if (unitBtn) batteryPer100 = !batteryPer100;
      else { const k = sortBtn.dataset.ensort; daySort = daySort.k === k ? { k, dir: -daySort.dir } : { k, dir: -1 }; }
      if (lastChart) {
        const {m,ctx}=lastChart;
        // Re-rendering the body resets scroll positions; keep them where the user was.
        const back=keepPlace();
        dropZooms(body()); body().innerHTML = view(m, ctx); paintNav(ctx.lang); costs.decorate(m, ctx); bind(m, ctx); sayUnread(ctx);
        back();
        (unitBtn ? d.querySelector("[data-entoggle]") : [...d.querySelectorAll("[data-ensort]")].find((n) => n.dataset.ensort === sortBtn.dataset.ensort))?.focus({preventScroll:true});
      }
      return;
    }
    const tog = e.target.closest("[data-eninfo]");
    if (tog) { infoOpen = !infoOpen; tog.setAttribute("aria-expanded", String(infoOpen)); const box = d.querySelector(".en-info"); if (box) box.hidden = !infoOpen; const ic0 = tog.querySelector(".i"); if (ic0) ic0.outerHTML = ico(infoOpen ? "chevu" : "chevd"); return; }
    const p = e.target.closest("[data-period]");
    if (costs.dirty && e.target.closest("[data-period],[data-wk],[data-dr-edit]")) { const status = d.querySelector(".cc-editor [role=status]"); if (status) { status.hidden = false; status.textContent = T("Save or close the editor before changing dates."); } return; }
    const edit = e.target.closest("[data-dr-edit]");
    if (costsOpen() && (e.target.closest("[data-period],[data-wk],[data-dr-edit]")) && refuelTyped()) return;
    if (edit) { drOpen = true; paintNav((get()?.locale && get().locale.language) || get()?.language || "en"); return; }
    if (p) {
      /* Custom opens the editor first: the applied range stays on screen until Apply (Cancel keeps it, or the preset) */
      if (p.dataset.period === "custom") {
        if (!drOpen) { drOpen = true; paintNav((get()?.locale && get().locale.language) || get()?.language || "en"); }
        return;
      }
      if (custom || drOpen || p.dataset.period !== period) pickPeriod(p.dataset.period);
      return;
    }
    const w = e.target.closest("[data-wk]");
    if (w && !w.disabled) { picked = true; off = Math.min(0, off + Number(w.dataset.wk)); selT = null;chartRange=null; startPeriodLoading();run(true, true); return; }
    if (e.target.closest("[data-retry]")) { dropZooms(body()); body().innerHTML = '<div class="en-nav"></div>' + LOAD(); run(true, true); }
  });
  run(true);
  const resizeChart=()=>{
    if(stop||busy||!d.isConnected||!lastChart||costs.dirty||!body()?.querySelector('svg.en-ch'))return;
    const width=chartW();if(Math.abs(width-lastChart.ctx.chartWidth)<8)return;
    const {m,ctx}=lastChart,back=keepPlace();ctx.chartWidth=width;
    dropZooms(body());
    if(options.chartOnly){const template=document.createElement('template');template.innerHTML=view(m,ctx);const chart=template.content.querySelector('.energy-chart-block');if(chart){body().replaceChildren(chart);body().insertAdjacentHTML("afterbegin",'<div class="en-nav"></div>');paintNav(ctx.lang);}}
    else{body().innerHTML=view(m,ctx);paintNav(ctx.lang);costs.decorate(m,ctx);sayUnread(ctx);}
    bind(m,ctx);back();
  };chartObserver=new ResizeObserver(resizeChart);chartObserver.observe(d);
  /* A hidden browser tab skips the periodic history refresh; the one it missed runs once when the tab is shown again. */
  let missed=false;
  /* a live window (a preset at offset 0, or a custom range that ends today) refreshes; a closed past range does not */
  const refresh = () => { if (customActive() ? custom.end > Date.now() : (todayView || costView || off === 0)) run(false); };
  onVisible=()=>{if(document.hidden||!missed)return;missed=false;if(!stop&&d.isConnected)refresh();};
  document.addEventListener('visibilitychange',onVisible);
  timer = setInterval(() => { if (!d.isConnected) { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange',onVisible); return; } if (document.hidden) { missed = true; return; } refresh(); }, 120000);
};
/* Optional module translations (English source keys) — taken by the card's I18N through addExtra */
EN.lang = {};
EN.ready = false;
EN.init = (ctx) => { K = ctx; EN.ready = true; };
EN.view = view; EN.perDayTable = perDayTable; EN.ChargingCosts = ChargingCosts; EN.litreUnit = litreUnit; EN.fuelLitres = fuelLitres; EN.fuelSettings = fuelSettings; EN.fuelReconcile = fuelReconcile; EN.fuelRangeSteps = fuelRangeSteps; EN.fuelCtxWindow = fuelCtxWindow; EN.fuelQuantitySeries = fuelQuantitySeries; EN.dropZeroGlitch = dropZeroGlitch; EN.energyAxis = energyAxis; EN.chartSeries = chartSeries; /* for tests */ EN.model = model; EN.chargeSegments = chargeSegments; EN.driveSegments = driveSegments; EN.rowsOf = rowsOf;
})();

