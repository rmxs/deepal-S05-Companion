/* Charging controls for one card: the charge plan (Deepal schedule switch with start/end time and Until full) and the
   charger limit status (row, tile, Charge anyway). One instance per card. It owns the plan sheet panel, the unsaved plan draft
   and the charger-limit fetch state (every 15 s while the limit is on, every 5 minutes while it is off; one request at a time).
   The card passes its dependencies in (deps); it keeps which sheet is open (_planSheet), the shared confirm sheet (_clAsk) and
   thin adapters. The Energy tile reads clCurrent()/clDemo() and the plan button through those adapters. */
class CompanionCharging {
  constructor(deps) { this.deps = deps; this.planEl = null; this.draft = null; this.busy = false; this.clInfo = undefined; this.clAt = undefined; this.clBusy = false; }
  /* The plan sheet opened in this box: paint it (the draft starts from the car's values). */
  showPlan(d) { this.planEl = d; this.access = undefined; this.planAccessFetch(); this.planPaint(); }
  closePlan() { this.planEl = null; this.draft = null; }
  /* Who may change the plan is decided by the backend (the same rule for the card and the Control Center); this only asks, so the
     controls say so. An unanswered or older backend leaves the controls on: the backend still refuses a save that is not allowed. */
  planAccessFetch() {
    const h = this.deps.hass(), d = this.planEl;
    if (!h || !h.companionRequest || this.deps.preview()) return;
    Promise.resolve().then(() => h.companionRequest("plan_access")).then((r) => { if (this.planEl !== d || !r) return; this.access = r; this.planPaint(); }).catch(() => {});
  }
  planDenied() { return this.access ? this.access.can_control === false : false; }
  /* The Charge anyway button in the charging block: ask the backend, then read the limit again at once. */
  resumeNow() { Promise.resolve(this.deps.hass().companionRequest("charger_limit_resume")).catch(() => {}).finally(() => { this.clAt = 0; this.clFetch(true); }); }
  /* Charge plan: the Deepal Alternative schedule entities (switch + start/end time) */
  planHas() { return !!this.deps.obj("switch.charge_schedule") && !!this.deps.obj("time.charge_schedule_start") && !!this.deps.obj("time.charge_schedule_end"); }
  planOn() { return this.deps.s("switch.charge_schedule") === "on"; }
  planFullHas() { return !!this.deps.obj("switch.charge_schedule_to_full"); }
  planFull() { return this.planFullHas() && this.deps.s("switch.charge_schedule_to_full") === "on"; }
  /* A car without the Until full switch (S05 EV) takes a plan with only a start time, like the car and the Deepal app do: the End
     field may stay empty and the car then charges until it is done. True when this draft is such a plan. */
  planEndless(q) { return !!q && !q.full && !q.end && !this.planFullHas(); }
  /* Deepal Alternative marks a plan saved in the Deepal app or on the car (S05 PHEV) as not controllable: the car rejects changing it from Home Assistant. A missing attribute (BEV, older versions) means controllable. */
  planLocked() { return (this.deps.obj("switch.charge_schedule") || {}).attributes?.controllable === false; }
  /* The editor is read only for a plan set in the app or car, or for a user without permission to control the plan. */
  planReadOnly() { return this.planLocked() || this.planDenied(); }
  planVal(on, a, b, full) { return on && a && (full || b) ? (full ? T("From {0}", a) : `${a}–${b}`) : T("Off"); }
  planTime(k) { const v = String(this.deps.s("time." + k) || "").slice(0, 5); return /^\d\d:\d\d$/.test(v) ? v : ""; } /* "" for unknown: a plan without an end reports none */
  planBtn() {
    if (!this.planHas() || this.deps.config().plan_button === false) return "";
    const on = this.planOn();
    return `<button class="cpb${on ? " on" : ""}" data-plan aria-label="${esc(T("Charge plan"))}" title="${esc(T("Charge plan"))}">${ico("plan")}${on ? '<i class="cpd"></i>' : ""}</button>`;
  }
  /* The charge limit button beside the clock: a round button that shows the selected limit as a number (97), or the no-limit icon
     when there is none (Off, or 100 %). It opens the Control Center's own Charge target window (card.js navigates to it), so the
     card has no second limit editor. The number is accent coloured while the limiter is live. Shown when the Companion backend
     is there (the limit itself runs in the backend), and in the settings preview. */
  limitBtn() {
    const h = this.deps.hass(); if (!h || (!h.companionRequest && !this.deps.preview())) return "";
    const demo = this.clDemo(), raw = Math.round(Number(this.deps.config().charge_target)), t = demo && !(raw >= 1) ? 80 : raw;
    const set = Number.isFinite(t) && t >= 1 && t < 100, live = (this.clCurrent() || {}).mode === "live";
    const name = T("Charge limit") + ": " + (set ? t + "%" : T("Off"));
    return `<button class="cpb cpl${set && live ? " on" : ""}" data-limit aria-label="${esc(name)}" title="${esc(name)}">${set ? `<b class="cpn">${t}</b>` : ico("nolimit")}</button>`;
  }
  planSub(q) { return q.on ? (this.planEndless(q) ? T("From {0}", q.start || "--:--") : q.full ? T("Charging from {0} until full", q.start || "--:--") : T("Charging {0}–{1}", q.start || "--:--", q.end || "--:--")) : T("Off"); }
  /* The Deepal app refuses a plan whose end is less than 30 minutes after its start (across midnight too). */
  planGap(a, b) { const m = (t) => { const [h, n] = String(t).split(":").map(Number); return h * 60 + n; }; return ((m(b) - m(a)) % 1440 + 1440) % 1440; }
  /* Save stays off until something differs from what the car has now (switch, start, end or Until full). */
  planChanged(q) { const full = this.planFull(); return q.on !== this.planOn() || q.start !== this.planTime("charge_schedule_start") || !!q.full !== full || (!q.full && q.end !== this.planTime("charge_schedule_end")); }
  planSyncSave() { const sv = this.planEl?.querySelector("[data-plan-save]"); if (sv) sv.disabled = !!this.busy || this.planReadOnly() || !this.planOk(this.draft) || !this.planChanged(this.draft); }
  planOk(q) { return !!q.start && (!!q.full || this.planEndless(q) || (!!q.end && this.planGap(q.start, q.end) >= 30)); }
  async planPaint() {
    const d = this.planEl; if (!d) return;
    if (this.deps.style() === undefined) { /* the time fields and labels are the preconditioning panel's own, so its stylesheet is reused */
      d.innerHTML = loaderHtml("plan");
      await this.deps.loadStyle();
      if (this.planEl !== d) return;
    }
    const q = this.draft || (this.draft = { on: this.planOn(), start: this.planTime("charge_schedule_start"), end: this.planTime("charge_schedule_end"), full: this.planFull() });
    const hasFull = this.planFullHas();
    const lk = this.planLocked(), denied = this.planDenied(), dis = lk || denied ? " disabled" : "", ptz = (this.deps.obj("time.charge_schedule_start") || {}).attributes?.time_zone;
    const fld = (label, k) => `<div class="f cpc"><div class="lab"><span>${esc(T(label))}</span></div><input type="time" data-plan-t="${k}" aria-label="${esc(T(label))}" value="${esc(q[k])}"${dis}></div>`;
    /* End: a small "Until full" pill sits on the End card; when on, the time field becomes "Until full / No cutoff" */
    const pill = hasFull ? `<button type="button" class="cpfp${q.full ? " on" : ""}" data-plan-full aria-pressed="${q.full ? "true" : "false"}" aria-label="${esc(T("Charge until full"))}" title="${esc(T("No end time: the car charges until the battery is full."))}"${dis}>${esc(T("Until full"))}</button>` : "";
    const endCard = `<div class="f cpc"><div class="lab"><span>${esc(T("End"))}</span>${pill}</div>${q.full ? `<div class="cpfb"><b>${ico("battery")}<em>${esc(T("Until full"))}</em></b><span>${esc(T("No cutoff"))}</span></div>` : `<input type="time" data-plan-t="end" aria-label="${esc(T("End"))}" value="${esc(q.end)}"${dis}>`}</div>`;
    const endless = !hasFull ? `<p class="cpne" data-plan-endless${this.planEndless(q) ? "" : ' style="display:none"'}>${esc(T("No end time: the car charges until the battery is full."))}</p>` : "";
    d.innerHTML = `<style>${this.deps.style()}</style>${lk ? `<p class="lkh" data-plan-locked>${esc(T("This plan was set in the Deepal app or in the car. Turn it off there first, then set it here."))}</p>` : denied ? `<p class="lkh" data-plan-denied>${esc(T("You do not have permission to change the charge plan."))}</p>` : ""}<button class="cpr${q.on ? " on" : ""}" data-plan-sw role="switch" aria-checked="${q.on}"${dis}><span>${esc(T("Scheduled charging"))}<small data-plan-sub>${esc(this.planSub(q))}</small></span><i class="sw ${q.on ? "on" : ""}"></i></button>
      <div class="pc cpq"><div class="two">${fld("Start", "start")}${endCard}</div></div>${endless}
      <button class="cpsave" data-plan-save${lk || denied || this.busy || !this.planOk(q) || !this.planChanged(q) ? " disabled" : ""}>${esc(T("Save plan"))}</button>${ptz ? `<p class="cptz">${esc(T("Car time zone"))} ${esc(ptz)}</p>` : ""}`;
    const fb = d.querySelector("[data-plan-full]");
    if (fb) fb.addEventListener("click", () => { this.draft.full = !this.draft.full; this.planPaint(); d.querySelector("[data-plan-full]")?.focus({ preventScroll: true }); });
    d.querySelectorAll("[data-plan-t]").forEach((i) => i.addEventListener("input", () => { this.draft[i.dataset.planT] = i.value; this.planSyncSave(); const sub = d.querySelector("[data-plan-sub]"); if (sub) sub.textContent = this.planSub(this.draft); const note = d.querySelector("[data-plan-endless]"); if (note) note.style.display = this.planEndless(this.draft) ? "" : "none"; }));
  }
  async planAct(b) {
    const q = this.draft; if (!q || this.busy || this.planReadOnly()) return;
    if (b.hasAttribute("data-plan-sw")) { /* update the nodes in place so the scroll position and a focused time field survive */
      q.on = !q.on; b.classList.toggle("on", q.on); b.setAttribute("aria-checked", String(q.on));
      const sw = b.querySelector(".sw"); if (sw) sw.classList.toggle("on", q.on);
      const sub = b.querySelector("[data-plan-sub]"); if (sub) sub.textContent = this.planSub(q);
      this.planSyncSave();
      return;
    }
    const problem = this.planProblem(q);
    if (problem) return this.deps.toast(problem, "error");
    this.deps.closeSheet(); /* the window closes at once; a failure shows as a toast */
    try { await this.planSend(q); } catch (err) { this.deps.failToast(err); }
  }
  /* What is wrong with a draft before anything is sent ("" when it can be sent). Shared with the Control Center's plan editor. */
  planProblem(q) {
    const full = !!q.full && this.planFullHas(), tm = /^\d\d:\d\d$/, open = this.planEndless(q);
    if (this.planLocked()) return T("This plan was set in the Deepal app or in the car. Turn it off there first, then set it here.");
    if (this.planDenied()) return T("You do not have permission to change the charge plan.");
    if (!tm.test(q.start) || (!full && !open && !tm.test(q.end))) return T(full || open ? "Choose a start time." : "Choose a start and end time.");
    if (!full && !open && this.planGap(q.start, q.end) < 30) return T("The end time must be at least 30 minutes after the start time.");
    return "";
  }
  /* The commands for a valid draft: the Deepal schedule service, then the Until full switch when it changes. Shared with the
     Control Center's plan editor, so both places send exactly the same thing. */
  async planSend(q) {
    const full = !!q.full && this.planFullHas(), tm = /^\d\d:\d\d$/;
    /* The car service always needs an end time; with "until full" the switch replaces it, so use one the app would accept. */
    const old = this.planTime("charge_schedule_end"), m = (t) => { const [h, n] = t.split(":").map(Number); return h * 60 + n; };
    const plus8 = (() => { const v = (m(q.start) + 480) % 1440; return String(Math.floor(v / 60)).padStart(2, "0") + ":" + String(v % 60).padStart(2, "0"); })();
    const end = tm.test(q.end) && this.planGap(q.start, q.end) >= 30 ? q.end : (tm.test(old) && this.planGap(q.start, old) >= 30 ? old : plus8);
    const change = this.planFullHas() && full !== this.planFull(), open = this.planEndless(q);
    const h = this.deps.hass();
    /* No end time on a car without the Until full switch: the Deepal schedule service always needs an end, so only the Companion
       backend can send it (it asks Deepal Alternative for a plan without an end, as the car and the Deepal app save it). */
    if (open) {
      if (!h.companionRequest) throw new Error(T("A plan without an end time needs the Deepal Companion integration."));
      await h.companionRequest("plan_set", { start_time: q.start, end_time: end, enabled: !!q.on, no_end: true }); return;
    }
    /* The backend checks the user's permission on the plan entities and sends the same two commands (the schedule service, then the Until full switch when it changes). Without the Companion backend the card sends them itself. */
    if (h.companionRequest) { await h.companionRequest("plan_set", { start_time: q.start, end_time: end, enabled: !!q.on, ...(change ? { until_full: full } : {}) }); return; }
    await h.callService("deepal", "set_charge_schedule", { start_time: q.start, end_time: end, enabled: !!q.on });
    if (change) await h.callService("switch", full ? "turn_on" : "turn_off", { entity_id: this.deps.id("switch.charge_schedule_to_full") });
  }
  /* Charger limit status for the charging block: asked now and then while the car is plugged in (the limit itself runs in the backend). */
  clFetch(force) {
    const h = this.deps.hass();
    if (!h || !h.companionRequest || this.deps.preview() || this.clBusy || document.hidden) return;
    if (!force && Date.now() - (this.clAt || 0) < (this.clInfo && this.clInfo.mode === "off" ? 300000 : 15000)) return; /* a limit that is off is only looked at again every 5 minutes (a reopened card asks at once) */
    this.clBusy = true; this.clAt = Date.now();
    h.companionRequest("charger_limit_get").then((r) => {
      const info = { phase: r.phase || "off", target: Number(r.target) || 0, target_full: !!r.target_full, mode: (r.config || {}).mode || "off", power_w: typeof r.power_w === "number" ? r.power_w : null, energy_kwh: typeof r.energy_kwh === "number" ? r.energy_kwh : null };
      const changed = JSON.stringify(info) !== JSON.stringify(this.clInfo || {}); this.clInfo = info; if (changed) this.deps.force();
    }).catch(() => {}).finally(() => { this.clBusy = false; });
  }
  /* The limit row: what it is doing, the time the target is reached (the same estimate as the Target figure) and, while it holds the charger stopped, a Charge anyway button. */
  clDemo() { return this.deps.preview() && /^limit-/.test(this.deps.previewMode() || "") ? this.deps.previewMode() : ""; } /* the settings preview can show the limit without a charger */
  /* The limit as the card shows it: live data from the backend, or the settings demo values (limit-wait: 7.2 kW, limit-stop: 12.4 kWh). */
  clCurrent() { const demo = this.clDemo(); this.clFetch(); return demo ? { phase: demo === "limit-stop" ? "stopped" : "waiting", target: 80, mode: "live", power_w: 7200, energy_kwh: 12.4 } : this.clInfo; }
  /* The reading that goes after the status: the power while it waits (3.2 kW, 850 W), the energy once it has stopped (12.4 kWh). Empty when there is none. */
  clNum(i) {
    if (i.phase === "waiting" && typeof i.power_w === "number") return i.power_w >= 1000 ? `${this.deps.fmtNum(i.power_w / 1000, 1)} kW` : `${this.deps.fmtNum(i.power_w)} W`;
    if (i.phase === "stopped" && typeof i.energy_kwh === "number") return `${this.deps.fmtNum(i.energy_kwh, 1)} kWh`;
    return "";
  }
  clRow(tg) {
    const i = this.clCurrent(); if (!i || i.mode === "off" || i.phase === "off") return "";
    const admin = !(this.deps.hass() && this.deps.hass().user && this.deps.hass().user.is_admin === false), g = i.target, num = this.clNum(i), tail = num ? ` · ${num}` : "";
    const eta = tg && tg.eta && !tg.reached ? ` · ≈${UI.clock(tg.eta)}` : "";
    const rows = { waiting: [T("Limit {0}%", g) + eta + tail, "ok"], stopped: [T("Stopped at {0}%", g) + tail, "ok"], paused: [T("Limit paused until you plug in again"), "warn"], would_stop: [T("Dry run: would have stopped at {0}%", g), "info"], failed: [T("Could not stop the charger"), "bad"], unavailable: [T("Charger not available"), "warn"], no_target: [T(i.target_full || g >= 100 ? "Target is 100%, nothing to stop" : "No charging target set"), "warn"] };
    const r = rows[i.phase]; if (!r) return "";
    const btn = admin && i.phase === "stopped" ? `<button class="cg-lbtn" data-cl-resume>${esc(T("Charge anyway"))}</button>` : "";
    return `<div class="cg-lim ${r[1]}">${ico("bolt")}<span>${esc(r[0])}</span>${btn}</div>`;
  }
  /* The charger limit as one info tile (same tile as Odometer / Charge plan). Only while the limit is on; the value is the state, the target time is appended while it waits. Same data as the row above: the settings demo uses the limit-wait and limit-stop preview states. */
  clTile(v) {
    const i = this.clCurrent();
    if (!i || i.mode === "off" || i.phase === "off") return "";
    const g = i.target, tg = UI.chargeTarget(v.battery, v.charging, this.deps.s("sensor.remaining_charge_time_h_mm"), g), num = this.clNum(i);
    const eta = tg && tg.eta && !tg.reached ? ` · ≈${UI.clock(tg.eta)}` : "";
    const vals = { waiting: `${g}%${eta}`, stopped: T("Stopped"), paused: T("Paused"), would_stop: T("Dry run"), failed: T("Failed"), unavailable: T("Unavailable"), no_target: T(i.target_full || g >= 100 ? "Target 100%" : "No target") };
    const val = vals[i.phase]; if (val === undefined) return "";
    return `<div class="tile" data-cl-tile="${esc(i.phase)}" role="button" tabindex="0" title="${esc(T("Charger limit"))}">${ico("bolt")}<div><div class="v">${esc(val)}${num ? `<small>${esc(num)}</small>` : ""}</div><div class="l">${esc(T("Charger limit"))}</div></div></div>`;
  }
  clResume() {
    const h = this.deps.hass();
    if (this.deps.preview() || !h || !h.companionRequest) return;
    Promise.resolve(h.companionRequest("charger_limit_resume")).catch(() => {}).finally(() => { this.clAt = 0; this.clFetch(true); });
  }
}
/* The Control Center's plan editor reuses this class for the plan state and commands (no second implementation). */
if (window.__DEEPAL_COMPANION_UI) window.__DEEPAL_COMPANION_UI.ChargingControls = CompanionCharging;
