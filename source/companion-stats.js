/* Statistics sheet for one card: chart of a sensor from the Home Assistant long-term statistics (raw history when a sensor has none), and the range window.
   One instance per card. It owns the open panel, the chosen period, the request cache (5 minutes, at most 24 entries) and the chart readout.
   The card passes its dependencies in (deps) and keeps only which sheet is open (_stSheet); stale answers are dropped when the panel has changed. */
/* A sensor with a unit has this window also while it has no reading (unknown, unavailable): its history is still there. */
function statsAvailable(id, o) { return !!o && /^sensor\./.test(id) && (BAD.includes(o.state) || (o.state !== "" && Number.isFinite(Number(o.state)))) && !!o.attributes?.unit_of_measurement; }
class CompanionStats {
  constructor(deps) { this.deps = deps; this.id = null; this.el = null; this.range = undefined; this.seen = undefined; this.cache = null; this.data = null; this.y = null; this.rgInfo = false; this.rgTemp = false; }
  /* Called by the card render while this sheet is open: build the panel once per sensor, refresh it in place on a new reading. */
  render(box, id) {
    this.id = id;
    /* sensor statistics: same popup style as the other sheets; data from the Home Assistant long-term statistics */
    if (!this.el || !box.contains(this.el) || this.el.dataset.id !== id) {
      const o = this.deps.entity(id), info = Object.values(INFO_ITEMS).find((x) => this.deps.entityId(x[0]) === id), rg = id === "__range";
      box.className = "box wide nfp stp-sheet";
      box.innerHTML = sheetHd(rg ? "gauge" : info ? info[2] : "info", rg ? T("Range") : info ? haUnits(this.deps.hass(), o?.attributes?.unit_of_measurement).t(info[1]) : (o?.attributes?.friendly_name || id));
      if (!rg) box.querySelector(".hd [data-close]")?.insertAdjacentHTML("beforebegin", `<button class="x" data-stmore aria-label="${esc(T("More details"))}" title="${esc(T("More details"))}">${ico("info")}</button>`);
      else { this.rgInfo = false; this.rgTemp = false; box.querySelector(".hd [data-close]")?.insertAdjacentHTML("beforebegin", `<button class="x" data-rginfo aria-pressed="false" aria-label="${esc(T("How it is calculated"))}" title="${esc(T("How it is calculated"))}">${ico("info")}</button>`); }
      const d = document.createElement("div"); d.className = "stpanel"; d.dataset.id = id; d.innerHTML = loaderHtml(info ? info[2] : "gauge");
      box.appendChild(d); this.el = d; this.range = this.range || "7"; this.load(d, id);
    } else if (this.seen !== this.deps.entity(id)?.state) {
      this.seen = this.deps.entity(id)?.state; this.load(this.el, id); /* a new reading while the window is open: refresh in place, without the loader */
    }
  }
  /* Clicks inside the sheet; true when the click belonged to the statistics. */
  click(e) {
    { const gi = e.target.closest("[data-rginfo]"), gt = e.target.closest("[data-rgtemp]"), sp = this.el;
      if (gi && sp) { this.rgInfo = !this.rgInfo; gi.setAttribute("aria-pressed", String(this.rgInfo)); const b = sp.querySelector(".rginfo"); if (b) b.hidden = !this.rgInfo && !b.dataset.keep; return true; }
      if (gt && sp) { this.rgTemp = !this.rgTemp; gt.setAttribute("aria-expanded", String(this.rgTemp)); const b = sp.querySelector(".rgtemp"); if (b) b.hidden = !this.rgTemp; gt.querySelector(".i")?.replaceWith(Object.assign(document.createElement("span"), { innerHTML: ico(this.rgTemp ? "chevu" : "chevd") }).firstElementChild); return true; } }
    if (e.target.closest("[data-stmore]")) { this.deps.more(this.id); return true; }
    { const rb = e.target.closest("[data-strange]"); if (rb && this.el) { /* the value and the periods stay in place while the new period loads */
      this.range = rb.dataset.strange; this.el.querySelectorAll("[data-strange]").forEach((b) => b.setAttribute("aria-pressed", String(b === rb))); this.el.setAttribute("aria-busy", "true"); this.load(this.el, this.id); return true; } }
    if (e.target.closest?.(".stsvg")) { this.pick(e); return true; }
    return false;
  }
  /* The parts every statistics window has: the value now with its moment, the level bar of a percentage, the periods and the empty chart. */
  head(value, unit, side) {
    const n = value == null || value === "" ? NaN : Number(value), share = unit === "%" && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null;
    return `<div class="sth"><div${Number.isFinite(n) ? "" : " data-none"}><b>${esc(!Number.isFinite(n) ? "—" : this.deps.fmtNum(n, Number.isInteger(n) ? 0 : 1))}</b><span${unit === "%" ? " data-tight" : ""}>${esc(unit)}</span></div><small>${side}</small></div>${share == null ? "" : `<div class="dk-bar stlevel" aria-hidden="true"><i style="flex:${share}"${share ? "" : " hidden"}></i><i data-rest style="flex:${100 - share}"${share < 100 ? "" : " hidden"}></i></div>`}`;
  }
  tabs(range) { return KIT.seg({ items: [["7", T("7 days")], ["30", T("30 days")], ["365", T("12 months")]], value: range, label: T("Period"), attr: "data-strange", cls: "sttabs" }); }
  blank(title, text) { return `<div class="stblank"><div aria-hidden="true">${[34, 52, 45, 68, 58, 74, 79].map((h) => `<i style="height:${h}%"></i>`).join("")}</div><b>${esc(title)}</b><p>${esc(text)}</p></div>`; }
  noData() { return this.blank(T("No readings yet"), T("The chart fills in once Home Assistant has collected enough of them.")); }
  /* Writes a finished view. The chosen period keeps the keyboard focus, because its button is written again. */
  show(d, html) {
    const active = d.getRootNode?.()?.activeElement, focused = d.contains(active) && active.closest?.("[data-strange]");
    d.innerHTML = html; d.removeAttribute("aria-busy");
    if (focused) d.querySelector("[data-strange][aria-pressed=true]")?.focus({ preventScroll: true });
  }
  /* The recorder's own words are English and technical: one sentence instead. */
  fail(d, e, head) { if (this.el === d) this.show(d, `${head}${this.tabs(["30", "365"].includes(this.range) ? this.range : "7")}${this.blank(T("Could not load the statistics."), T("Choose a period to try again."))}`); }
  /* The sheet closed: answers still in flight are ignored, because they check the panel they were started for. */
  close() { this.el = null; }
  async fetch(id, period, start) {
    const key = id + "|" + (this.deps.entity(id)?.attributes?.unit_of_measurement || "") + "|" + period + "|" + Math.floor(start / 3600000), now = Date.now();
    this.cache ||= new Map();
    const hit = this.cache.get(key); if (hit && now - hit.t < 300000) return hit.v;
    const h = this.deps.rawHass() || this.deps.hass();
    const r = await h.callWS({ type: "recorder/statistics_during_period", start_time: new Date(start).toISOString(), end_time: new Date(now).toISOString(), statistic_ids: [id], period, types: ["mean", "min", "max", "state", "change"] });
    let v = (r && r[id]) || [];
    if (!v.length) v = await this.hist(h, id, period, start, now); /* sensor without a state class: no long-term statistics */
    this.cache.set(key, { t: now, v }); if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value); /* bounded */
    return v;
  }
  /* Recent history for sensors that have no long-term statistics: the same rows as the statistics (start, mean, min, max, h:1), at most 30 days and only what the recorder still keeps. */
  async hist(h, id, period, start, now) {
    const from = Math.max(start, now - 30 * 864e5), hourly = period === "hour";
    const r = await h.callWS({ type: "history/history_during_period", start_time: new Date(from).toISOString(), end_time: new Date(now).toISOString(), entity_ids: [id], include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true });
    const b = new Map();
    for (const x of (r && r[id]) || []) {
      const t = x && (typeof (x.lu ?? x.lc) === "number" ? (x.lu ?? x.lc) * 1000 : Date.parse(x.last_updated ?? x.last_changed)), n = x && (x.s !== undefined ? x.s : x.state);
      if (!Number.isFinite(t) || n === "" || n === null || n === "unknown" || n === "unavailable" || !Number.isFinite(Number(n))) continue;
      const k = hourly ? Math.floor(t / 36e5) * 36e5 : new Date(t).setHours(0, 0, 0, 0), e = b.get(k) || { start: k, sum: 0, n: 0, min: Infinity, max: -Infinity, h: 1 };
      e.sum += Number(n); e.n++; e.min = Math.min(e.min, Number(n)); e.max = Math.max(e.max, Number(n)); b.set(k, e);
    }
    return [...b.values()].sort((x, y) => x.start - y.start).map((e) => ({ start: e.start, mean: e.sum / e.n, min: e.min, max: e.max, h: 1 }));
  }
  async load(d, id) {
    if (id === "__range") return this.rangeLoad(d);
    const o = this.deps.entity(id), a = o?.attributes || {}, unit = a.unit_of_measurement || "", kind = a.device_class === "distance" || (a.state_class === "total_increasing" && /km|mi/.test(unit)) ? "dist" : /fuel/.test(id) ? "fuel" : "gen";
    const range = this.range, f = haFmt(this.deps.rawHass() || this.deps.hass()), day = 86400000, now = Date.now();
    const dec = Number.isInteger(Number(o?.state)) ? 0 : 1, nf = (n, x = dec) => n == null || !Number.isFinite(n) ? "—" : this.deps.fmtNum(n, x);
    const ms = new Date(); ms.setDate(1); ms.setHours(0, 0, 0, 0);
    const at = o?.last_changed ? new Date(o.last_changed).getTime() : NaN, when = !Number.isFinite(at) || BAD.includes(o.state) ? "" : at >= f.dayStart(now) ? T("Today") + ", " + f.hm(at) : at >= f.dayStart(now, -1) ? T("Yesterday") + ", " + f.hm(at) : f.wdh(at);
    const head = this.head(o?.state, unit, when ? `<span class="sr">${esc(T("Updated"))} </span>${esc(when)}` : "");
    try {
      const period = range === "365" ? "month" : range === "7" && kind !== "dist" ? "hour" : "day";
      const start = range === "365" ? now - 365 * day : Math.min(now - Number(range) * day, kind !== "gen" ? ms.getTime() : Infinity);
      /* Home Assistant adds the current hour to its statistics only after it ends, so for a distance the km since the last statistics row are added from the live odometer. */
      const cur = Number(o?.state), t0 = new Date(); t0.setHours(0, 0, 0, 0);
      const live = (list, from) => {
        const L = list[list.length - 1];
        if (kind !== "dist" || !L || L.state == null || !Number.isFinite(cur) || !(cur > L.state)) return list;
        const extra = cur - L.state, prev = list[list.length - 2];
        if (L.start < from) return [...list, { start: from, change: extra, state: cur }];
        const base = L.change != null ? Math.max(0, L.change) : prev && prev.state != null ? Math.max(0, L.state - prev.state) : 0;
        return [...list.slice(0, -1), { ...L, change: base + extra, state: cur }];
      };
      this.seen = o?.state;
      const rows = live(await this.fetch(id, period, start), period === "month" ? ms.getTime() : t0.getTime());
      if (this.el !== d) return;
      const daily = kind === "dist" ? (period === "day" && start <= now - 30 * day ? rows : live(await this.fetch(id, "day", Math.min(now - 30 * day, ms.getTime())), t0.getTime())) : rows; /* the "30 days" figures always use 30 days of data, whichever tab is open */
      if (this.el !== d) return;
      const val = (r) => r.mean ?? r.state ?? null;
      const chg = (list) => list.map((r, i) => r.change != null ? Math.max(0, r.change) : (i && r.state != null && list[i - 1].state != null ? Math.max(0, r.state - list[i - 1].state) : null));
      const inRange = rows.filter((r) => r.start >= now - Number(range === "365" ? 365 : range) * day - day);
      let pts = [], bars = null, kv = [];
      const kvb = (l, v, sub = "") => `<div class="stk" title="${esc(T(l))}"><div class="sv"><b>${esc(v)}</b>${sub ? `<i>${esc(sub)}</i>` : ""}</div><small>${esc(T(l))}</small></div>`;
      if (kind === "dist") {
        const c = chg(inRange); bars = inRange.map((r, i) => [r.start, c[i] || 0]);
        const dc = chg(daily), dd = daily.map((r, i) => [r.start, dc[i] || 0]);
        const sumSince = (t) => dd.filter(([s]) => s >= t).reduce((x, [, v]) => x + v, 0);
        const today = new Date(); today.setHours(0, 0, 0, 0); const wk = new Date(today); wk.setDate(today.getDate() - f.weekOffset((today.getDay() + 6) % 7));
        const month = dd.filter(([s]) => s >= ms.getTime()), best = month.reduce((b, x) => x[1] > b[1] ? x : b, [0, 0]);
        const last30 = dd.filter(([s]) => s >= now - 30 * day), tot30 = last30.reduce((x, [, v]) => x + v, 0), driven = last30.filter(([, v]) => v > 0).length;
        kv = [kvb("Today", nf(sumSince(today.getTime()), 1) + " " + unit), kvb("This week", nf(sumSince(wk.getTime()), 0) + " " + unit), kvb("This month", nf(sumSince(ms.getTime()), 0) + " " + unit),
          kvb("Average per day", nf(tot30 / 30, 1) + " " + unit, T("30 days")), kvb("Average per week", nf(tot30 / 30 * 7, 0) + " " + unit, T("30 days")),
          kvb("Most this month", best[1] > 0 ? nf(best[1], 0) + " " + unit : "—", best[1] > 0 ? f.dm(best[0]) : ""), kvb("Days driven", String(driven), T("30 days"))];
      } else {
        pts = inRange.map((r) => [r.start, val(r), r.min, r.max]).filter((p) => p[1] != null);
        const vs = pts.map((p) => p[1]);
        if (kind === "fuel") {
          /* Hourly rows, not daily means: a refuel is a step between two steady readings; the gauge overshoots and glitches (0/100) while filling, so only steady hours (min and max within 2) count. */
          const hr = await this.fetch(id, "hour", now - 365 * day);
          if (this.el !== d) return;
          const stb = hr.filter((r) => { const m = val(r); return m != null && (r.max ?? m) - (r.min ?? m) <= 2; });
          const fills = [], drops = [];
          for (let i = 1; i < stb.length; i++) {
            const dl = val(stb[i]) - val(stb[i - 1]);
            if (dl > 3) fills.push({ t: (hr.find((r) => r.start > stb[i - 1].start) || stb[i]).start, up: dl });
            else if (dl < 0) drops.push([stb[i].start, -dl]);
          }
          const used = (t) => drops.filter(([s]) => s >= t).reduce((x, [, v]) => x + v, 0), lastFill = fills[fills.length - 1];
          kv = [kvb("Used, last 7 days", nf(used(now - 7 * day), 1) + " " + unit), kvb("Used, last 30 days", nf(used(now - 30 * day), 1) + " " + unit), kvb("Used this month", nf(used(ms.getTime()), 1) + " " + unit),
            kvb("Average per day", nf(used(now - 30 * day) / 30, 2) + " " + unit, T("30 days")), kvb("Last refuel", lastFill ? f.dm(lastFill.t) : "—", lastFill ? "+" + nf(lastFill.up, 0) + " " + unit : "")];
        } else if (vs.length) {
          const mins = pts.map((p) => p[2] ?? p[1]), maxs = pts.map((p) => p[3] ?? p[1]), lo = Math.min(...mins), hi = Math.max(...maxs);
          const at = (arr, v) => pts[arr.indexOf(v)]?.[0];
          kv = [kvb("Average", nf(vs.reduce((x, y) => x + y, 0) / vs.length, 1) + " " + unit), kvb("Lowest", nf(lo, 1) + " " + unit, at(mins, lo) ? f.dm(at(mins, lo)) : ""), kvb("Highest", nf(hi, 1) + " " + unit, at(maxs, hi) ? f.dm(at(maxs, hi)) : "")];
        }
      }
      const empty = kind === "dist" ? !bars.length : !pts.length;
      if (empty) return this.show(d, head + this.tabs(range) + this.noData());
      this.show(d, `${head}${this.tabs(range)}
        <div class="stc">${this.chart(kind, bars, pts, range, unit, f)}</div>
        <p class="stread" aria-live="polite">${chartTapHint()}</p>
        <div class="stg">${kv.join("")}</div>
        <p class="hint stnote">${esc(rows.length && rows[0].h ? T("No long-term statistics for this sensor. Showing the last {0} days of history.", Math.max(1, Math.round((now - rows[0].start) / day))) : T("Home Assistant keeps statistics on your own server, so they last over time."))}</p>`);
    } catch (e) { this.fail(d, e, head); }
  }
  /* Range window: only what the card does not already show. The car's own range figure is a fixed factor of the battery level, so the real range is worked out from the kilometres driven and the battery used (Home Assistant statistics). */
  async rangeLoad(d) {
    const day = 86400000, H = 3600000, now = Date.now(), f = haFmt(this.deps.rawHass() || this.deps.hass()), nf = (n, x = 0) => n == null || !Number.isFinite(n) ? "—" : this.deps.fmtNum(n, x);
    const range = ["30","365"].includes(this.range) ? this.range : "7", span = range === "365" ? 365 : 30, fuel = hasFuel(this.deps.hass(), this.deps.config());
    this.seen = this.deps.entity("__range")?.state; /* the range window has no sensor of its own: keep the render check from reloading it again */
    /* every distance in the unit of the odometer, the car's own range too; the limits below are written in km */
    const unit = (key) => this.deps.entity(this.deps.entityId(key))?.attributes?.unit_of_measurement, U = haUnits(this.deps.hass(), unit("sensor.total_odometer")), k = U.k, own = U.from(unit("sensor.remaining_range"));
    const ids = ["sensor.remaining_range", "sensor.battery_level", "sensor.fuel_level", "sensor.outside_temperature", "sensor.total_odometer"].map((k) => this.deps.entityId(k));
    try {
      const bad = []; /* what could not be loaded: never shown as "no readings" */
      const rows = await Promise.all(ids.map((id, i) => i === 2 && !fuel ? [] : this.fetch(id, "hour", now - span * day).catch((e) => { bad[i] = e || new Error(""); return []; })));
      if (this.el !== d) return;
      if (ids.every((_, i) => bad[i] || (i === 2 && !fuel))) throw bad[0];
      const val = (r) => r.mean ?? r.state ?? null, M = rows.slice(0, 4).map((l) => new Map(l.map((r) => [r.start, val(r)]).filter((x) => x[1] != null)));
      if (own !== 1) M[0].forEach((v, t) => M[0].set(t, v * own));
      const [ev, soc, fv, tp] = M, odo = rows[4], socR = new Map(rows[1].map((r) => [r.start, r]));
      const chg = new Map(); odo.forEach((r, i) => { const c = r.change != null ? r.change : (i && r.state != null && odo[i - 1].state != null ? r.state - odo[i - 1].state : null); if (c != null && c >= 0 && c < 400 * k) chg.set(r.start, c); });
      const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
      /* electric range over time (the petrol range is not mixed in) */
      const tot = [...ev.keys()].sort((a, b) => a - b).filter((h) => ev.get(h) > 0).map((h) => [h, ev.get(h)]);
      /* per day: km driven and battery used (sum of the hourly drops, charging ignored) */
      const days = new Map(), hs = [...soc.keys()].sort((a, b) => a - b);
      for (let i = 1; i < hs.length; i++) {
        if (hs[i] - hs[i - 1] !== H) continue;
        const dd = new Date(hs[i]).setHours(0, 0, 0, 0), e = days.get(dd) || { km: 0, used: 0, t: [], fuel: 0 }, ds = soc.get(hs[i]) - soc.get(hs[i - 1]);
        if (ds < 0 && ds > -60) e.used -= ds;
        if (fuel && fv.get(hs[i]) > 0 && fv.get(hs[i - 1]) > 0) { const dv = fv.get(hs[i]) - fv.get(hs[i - 1]); if (dv < -0.5 && dv > -30) e.fuel -= dv; } /* fuel level drops in %; a refuel is a rise and a 0 reading is a glitch */
        e.km += chg.get(hs[i]) || 0; if (tp.has(hs[i])) e.t.push(tp.get(hs[i])); days.set(dd, e);
      }
      const drv = [...days.entries()].filter(([, e]) => e.km >= 5 * k).map(([t, e]) => ({ t, km: e.km, fuel: e.fuel, used: e.used })).filter((x) => x.t >= now - Number(range) * day - day), kmF = drv.reduce((x, y) => x + y.km, 0), fSum = drv.reduce((x, y) => x + y.fuel, 0), tankL = (() => { const v = Number(this.deps.entity(this.deps.entityId("sensor.fuel_volume"))?.state), l = Number(this.deps.entity(ids[2])?.state); return v > 0 && l >= 10 ? v / l * 100 : null; })(), lPer100 = fuel && tankL && kmF >= 20 * k ? fSum / 100 * tankL / kmF * 100 : null;
      /* hybrids: a day with petrol used is left out, the engine drove part of those km and the battery did not */ /* trips = runs of consecutive hours with distance. Battery used = highest level in the first hour minus lowest level in the last hour (exact, unlike the difference of hourly means); charging inside a run, or a run that used petrol, is flagged */
      const petrolAt = (h) => fuel && fv.get(h) > 0 && fv.get(h - H) > 0 && fv.get(h) - fv.get(h - H) < -0.5 && fv.get(h) - fv.get(h - H) > -30, hrs = [...chg.keys()].filter((h) => chg.get(h) >= 0.2 * k).sort((a, b) => a - b), trips = [];
      for (let i = 0; i < hrs.length;) {
        let j = i; while (j + 1 < hrs.length && hrs[j + 1] - hrs[j] === H) j++;
        const a = hrs[i], z = hrs[j]; let km = 0, rise = false, pet = petrolAt(z + H); const tt = [];
        for (let h = a; h <= z; h += H) { km += chg.get(h) || 0; if (tp.has(h)) tt.push(tp.get(h)); if (petrolAt(h)) pet = true; if (h > a && soc.has(h) && soc.has(h - H) && soc.get(h) - soc.get(h - H) > 1) rise = true; }
        /* known limit: a rise is only looked for after the first hour of a run, so a car that drove and then charged inside its first hour counts the charge as battery used (rare; checking the first hour would also drop every morning trip that follows an overnight charge) */ /* the highest / lowest level of an hour; the odd 0 reading the car sends (a glitch) is replaced by the hourly mean */
        const hiL = (r) => !r ? null : (r.max != null && (r.mean == null || r.max <= r.mean + 40) ? r.max : r.mean), loL = (r) => !r ? 1e9 : (r.min != null && r.min > 0 && (r.mean == null || r.min >= r.mean - 40) ? r.min : (r.mean ?? 1e9));
        const s0 = hiL(socR.get(a)), s1 = Math.min(loL(socR.get(z)), chg.get(z + H) >= 0.2 * k ? 1e9 : loL(socR.get(z + H))); /* the battery level often arrives later than the odometer: the quiet hour after the trip is included */
        /* a trip starting at 99 % or more is left out: after a charge the car shows 100 % and falls to about 95 % within the hour, which is not driving */ if (!rise && s0 != null && s0 < 99 && s1 < 1e9 && s0 >= s1 && km >= k) trips.push({ t: new Date(a).setHours(0, 0, 0, 0), km, used: s0 - s1, end: s1, pet, temp: mean(tt) });
        i = j + 1;
      }
      /* real range: battery-only trips (short ones too, they add up), not at a low level (the engine helps there); the totals must be large enough that the 1 % steps of the battery level do not matter */
      const ok = trips.filter((x) => x.end >= 15 && !x.pet).map((x) => ({ t: x.t, per: x.km / x.used, temp: x.temp, km: x.km, used: x.used }));
      const allT = trips.filter((x) => x.t >= now - Number(range) * day - day), kmA = allT.reduce((x, y) => x + y.km, 0), bPer100 = kmA >= 20 * k ? allT.reduce((x, y) => x + y.used, 0) / kmA * 100 : null;
      const from = now - Number(range) * day, sel = ok.filter((x) => x.t >= from - day);
      const sum = (a, k) => a.reduce((x, y) => x + y[k], 0), per = sum(sel, "used") >= 5 && sum(sel, "km") >= 8 * k ? sum(sel, "km") / sum(sel, "used") : null;
      const lastEv = ev.get(hs[hs.length - 1]), lastSoc = soc.get(hs[hs.length - 1]), carPer = lastEv > 0 && lastSoc >= 20 ? lastEv / lastSoc : null;
      const kvb = (l, v, sub = "") => `<div class="stk" title="${esc(T(l))}"><div class="sv"><b>${v}</b>${sub ? `<i>${esc(sub)}</i>` : ""}</div><small>${esc(T(l))}</small></div>`;
      const tips = [], kvr = (l, v, tip, sub = "") => (tips.push([l, tip]), `<div class="stk" title="${esc(U.t(tip))}"><b>${v}</b>${sub ? `<i>${esc(sub)}</i>` : ""}<small>${esc(U.t(l))}</small></div>`), share = per != null && carPer ? per / carPer * 100 : null;
      const kv = [kvr("Efficiency", share == null ? "—" : nf(share, 0) + "%", "Your real range compared with what the car shows: 100% means you get exactly what the dashboard promises"), kvr("Per 1% battery", per == null ? "—" : nf(per, 2) + " " + U.d, "Kilometres you really drive per 1% of battery")];
      if (bPer100 != null) { const kw = this.deps.batteryKwh(); kv.push(kvr("Per 100 km", kw > 0 ? nf(bPer100 / 100 * kw, 1) + " kWh" : nf(bPer100, 0) + "%", fuel ? "Battery and petrol used per 100 km of all your driving" : "Battery used per 100 km of all your driving", fuel && lPer100 != null ? "+ " + nf(lPer100, 1) + " L" : "")); }
      let pts = tot.filter((p) => p[0] >= from).map((p) => [p[0], p[1]]), fpts = fuel ? [...fv.keys()].sort((a, b) => a - b).filter((h) => h >= from && fv.get(h) > 0).map((h) => [h, fv.get(h)]) : [];
      if (range === "365") { const dn = (a) => { const g = new Map(); a.forEach(([t, v]) => { const k = new Date(t).setHours(0, 0, 0, 0), e = g.get(k) || [0, 0]; e[0] += v; e[1]++; g.set(k, e); }); return [...g.entries()].sort((a, b) => a[0] - b[0]).map(([t, e]) => [t, e[0] / e[1]]); }; pts = dn(pts); fpts = dn(fpts); } /* a year: one point per day */
      const bands = [["< 5°", -99, 5], ["5–12°", 5, 12], ["12–20°", 12, 20], ["20–28°", 20, 28], ["> 28°", 28, 99]], curT = Number(this.deps.entity(ids[3])?.state);
      const bv = bands.map(([l, a, b]) => { const g = sel.filter((x) => x.temp != null && x.temp >= a && x.temp < b); return { l, v: g.length && sum(g, "used") >= 5 && sum(g, "km") >= 8 * k ? sum(g, "km") / sum(g, "used") * 100 : null, now: Number.isFinite(curT) && curT >= a && curT < b }; });
      const mx = Math.max(1, ...bv.map((b) => b.v || 0));
      const bars = bv.filter((b) => b.v != null).length > 1 ? `<button class="rgtog" data-rgtemp aria-expanded="${!!this.rgTemp}"><span>${esc(T("Real range by outside temperature"))}</span>${ico(this.rgTemp ? "chevu" : "chevd")}</button><div class="rgtemp"${this.rgTemp ? "" : " hidden"}><div class="rgt">${bv.map((b) => `<div class="r${b.now ? " now" : ""}"><span>${esc(b.l)}</span><div class="b"><i style="width:${b.v == null ? 0 : Math.round(b.v / mx * 100)}%"></i></div><b>${b.v == null ? "—" : nf(b.v, 0)}</b></div>`).join("")}</div></div>` : "";
      const note = per == null && (bad[1] || bad[4]) ? T("Could not load the statistics.") : per == null ? T("Not enough driving yet. The real range appears after a few trips that use at least 5% of the battery.") : U.t("Based on {0} battery-only trips ({1} km). Trips with the engine running and trips at a low battery level are left out. The car's own figure is simply the battery level times a fixed factor.", String(sel.length), nf(sel.reduce((x, y) => x + y.km, 0), 0));
      this.show(d, `<div class="sth"><div${per == null ? " data-none" : ""}><b>${esc(nf(per == null ? null : per * 100, 0))}</b><span>${U.d}</span></div><small>${esc(T("Real range on a full battery (est.)"))}</small></div>
        ${this.tabs(range)}
        ${!pts.length ? (bad[0] ? this.blank(T("Could not load the statistics."), T("Choose a period to try again.")) : this.noData()) : `<div class="stc">${(fpts.length > 1 ? `<div class="rgl"><span><i></i>${esc(T("Electric range"))}</span><span><i class="p"></i>${esc(T("Petrol tank"))} %</span></div>` : "") + this.chart("gen", [], pts, range, U.d, f, fpts)}</div>
        <p class="stread" aria-live="polite">${chartTapHint()}</p>`}
        <div class="stg rg${kv.length}">${kv.join("")}</div>${bars}
        <div class="rginfo"${per == null ? ' data-keep="1"' : this.rgInfo ? "" : " hidden"}><span>${esc(note)}</span>${tips.map(([l, tp]) => `<span><b>${esc(U.t(l))}</b> · ${esc(U.t(tp))}</span>`).join("")}</div>`);
      const ib = d.closest?.(".box")?.querySelector("[data-rginfo]"); if (ib) { ib.hidden = per == null; ib.setAttribute("aria-pressed", String(!!this.rgInfo)); } /* without a figure the explanation is always open: no button that does nothing */
    } catch (e) { this.fail(d, e, ""); }
  }
  chart(kind, bars, pts, range, unit, f, extra) {
    const W = 340, H = 150, L = 34, R = 6, T0 = 10, B = 22, pw = W - L - R, ph = H - T0 - B;
    const longSpan = kind === "dist" || (pts.length > 1 && pts[pts.length - 1][0] - pts[0][0] > 200 * 864e5), lab = (t) => range === "365" && longSpan ? (f.monthShort?.(t) || f.dm(t)) : range === "7" && kind !== "dist" ? (f.weekdayShort?.(t) || f.dm(t)) : f.dm(t);
    let svg = "", data = [];
    if (kind === "dist") {
      const mx = Math.max(1, ...bars.map((b) => b[1])), bw = pw / Math.max(bars.length, 1);
      const top = Math.ceil(mx / 10) * 10 || 10;
      [0, .5, 1].forEach((g) => { const y = T0 + ph - g * ph; svg += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 4}" y="${y + 3}" text-anchor="end">${Math.round(top * g)}</text>`; });
      bars.forEach(([t, v], i) => { const h = v / top * ph, x = L + i * bw + bw * .15; svg += `<rect class="bar${v > 0 ? "" : " z"}" x="${x.toFixed(1)}" y="${(T0 + ph - Math.max(h, 1.5)).toFixed(1)}" width="${(bw * .7).toFixed(1)}" height="${Math.max(h, 1.5).toFixed(1)}" rx="${Math.min(3, bw * .3).toFixed(1)}" data-i="${i}"/>`; data.push([t, v]); });
      const step = Math.max(1, Math.ceil(bars.length / 6));
      bars.forEach(([t], i) => { if (i % step === 0) svg += `<text class="ax" x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(lab(t))}</text>`; });
    } else {
      const band = kind !== "fuel", lo = Math.min(...pts.map((p) => band ? p[2] ?? p[1] : p[1])), hi = Math.max(...pts.map((p) => band ? p[3] ?? p[1] : p[1])), /* fuel: the hourly mean only, so a one-off 0 reading does not stretch the scale */ pad = (hi - lo) * .1 || 1, y0 = lo - pad, y1 = hi + pad;
      const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1, X = (t) => L + (t1 === t0 ? pw / 2 : (t - t0) / (t1 - t0) * pw), Y = (v) => T0 + ph - (v - y0) / (y1 - y0) * ph;
      [0, .5, 1].forEach((g) => { const v = y0 + (y1 - y0) * g, y = Y(v); svg += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text class="ax" x="${L - 4}" y="${y + 3}" text-anchor="end">${this.deps.fmtNum(v, Math.abs(y1 - y0) < 10 ? 1 : 0)}</text>`; });
      if (kind !== "fuel" && pts.some((p) => p[2] != null)) svg += `<path class="band" d="M${pts.map((p) => X(p[0]).toFixed(1) + " " + Y(p[3] ?? p[1]).toFixed(1)).join("L")}L${pts.slice().reverse().map((p) => X(p[0]).toFixed(1) + " " + Y(p[2] ?? p[1]).toFixed(1)).join("L")}Z"/>`;
      const line = pts.map((p) => X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join("L");
      svg += `<path class="area" d="M${line}L${X(t1).toFixed(1)} ${T0 + ph}L${X(t0).toFixed(1)} ${T0 + ph}Z"/><path class="ln" d="M${line}"/>`;
      if (extra && extra.length > 1) svg += `<path class="ln2" d="M${extra.map((p) => X(Math.min(t1, Math.max(t0, p[0]))).toFixed(1) + " " + (T0 + ph - Math.min(100, Math.max(0, p[1])) / 100 * ph).toFixed(1)).join("L")}"/>`; /* petrol tank level, 0-100 % over the chart height */
      data = pts.map((p) => [p[0], p[1], X(p[0])]);
      const n = 5; for (let i = 0; i < n; i++) { const t = t0 + (t1 - t0) * i / (n - 1); svg += `<text class="ax" x="${X(t).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}">${esc(lab(t))}</text>`; }
      svg += `<line class="cur" y1="${T0}" y2="${T0 + ph}" visibility="hidden"/><circle class="dot" r="4" visibility="hidden"/>`;
      this.y = Y;
    }
    this.data = { kind, data, L, pw, W, unit, lab: (t) => kind === "dist" || range !== "7" ? f.dm(t, true) : f.wdh(t) };
    return `<svg class="stsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(T("Chart"))}">${svg}</svg>`;
  }
  pick(e) {
    const svg = e.target.closest?.(".stsvg"), sd = this.data; if (!svg || !sd || !sd.data.length) return;
    const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * sd.W; let i;
    if (sd.kind === "dist") { i = Math.min(sd.data.length - 1, Math.max(0, Math.floor((x - sd.L) / (sd.pw / sd.data.length)))); svg.querySelectorAll(".bar").forEach((b) => b.classList.toggle("sel", Number(b.dataset.i) === i)); }
    else { i = sd.data.reduce((b, p, k) => Math.abs(p[2] - x) < Math.abs(sd.data[b][2] - x) ? k : b, 0); const p = sd.data[i], cur = svg.querySelector(".cur"), dot = svg.querySelector(".dot"); cur.setAttribute("x1", p[2]); cur.setAttribute("x2", p[2]); cur.setAttribute("visibility", "visible"); dot.setAttribute("cx", p[2]); dot.setAttribute("cy", this.y(p[1])); dot.setAttribute("visibility", "visible"); }
    const p = sd.data[i], rd = this.el?.querySelector(".stread"); if (rd) rd.textContent = `${sd.lab(p[0])} · ${this.deps.fmtNum(p[1], 1)} ${sd.unit}`;
  }
}
