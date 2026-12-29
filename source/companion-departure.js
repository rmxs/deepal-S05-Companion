/* ───────────────────────── Departure, one time ─────────────────────────
 * The window "I leave at 7:30": the car charged and the cabin ready at that time, once. The backend (departure.py) works out
 * every time, level and plan, sends the commands and puts the normal charge plan back; here its answers are only asked for,
 * shown and formatted.
 * Commands: only a press on Prepare, Put my normal plan back or Keep the car's plan sends one request, straight away, as Save in
 * the charge plan and Start in Preconditioning do. Cancel asks first and sends its one request after Yes. Opening, changing, closing, reconnecting and rendering send
 * nothing to the car; a lost answer is never sent again, the state is read instead.
 * Requests: departure_preview shortly after a change and once a minute while the window plans; departure_get every 15 s while
 * the window is open, else when the backend reports a change or, while something shows the departure, once a minute.
 * Times: everything here is the clock of Home Assistant's own time zone, because the time that is chosen and the car's plan are
 * wall time there. When the user's profile shows another zone, one line says so. */
const DEP_WAIT_MS = 350, DEP_SOON_MS = 1500, DEP_BEAT_MS = 5000, DEP_LIVE_MS = 15000, DEP_CALM_MS = 60000, DEP_RARE_MS = 300000;
const DEP_RESULT_S = 6 * 3600; /* how long the result of a finished departure stays above a new one */
const DEP_FIRST = "07:30", DEP_STEP = 5;
/* These stay as they are whatever time is chosen, so the part is switched off and the rest can still be prepared. */
const DEP_FIXED = ["no_plan", "plan_entities", "permission", "plan_locked", "no_climate", "no_seat_heating", "needs_cabin"];
const DEP_DENIED = { charge: "You do not have permission to change the charge plan.", cabin: "You do not have permission to control this vehicle's climate", seat: "You do not have permission to control the seats or steering wheel of this vehicle" };
/* The backend's codes in words. A code that is not here gets a general sentence, never its own name. */
const DEP_REASON = {
  too_soon: "This is too soon. Choose a time at least 5 minutes from now.", nothing_to_do: "There is nothing to prepare for this departure.",
  time_changed: "This time is on another day by now. Check the day and press again.", stale: "Something changed in the meantime. The page is up to date again: check it and press again.",
  busy: "Another command is still running. Try again in a moment.", store_newer: "This departure was saved by a newer Companion version. Update Companion to use it.",
  not_active: "This departure is already over.", nothing_to_restore: "There is no plan left to put back.",
  restore_first: "Your normal plan is not back since the last departure. Decide about it first.", plan_pending: "The car has not answered the last plan yet. Wait a few minutes.",
  no_plan: "This vehicle has no charge plan.", plan_entities: "Home Assistant does not have all parts of this car's charge plan.",
  plan_locked: "This plan was set in the Deepal app or in the car. Turn it off there first, then set it here.",
  plan_unavailable: "The car's charge plan is not available right now.", plan_unclear: "Your present charge plan cannot be read completely, so it is not replaced.",
  usual_not_restorable: "Your present charge plan could not be put back later, so it is not replaced.", clock_change: "The clocks change at that time, so the car cannot get this plan.",
  no_climate: "The climate of this car is not available.", no_seat_heating: "This car has no seat heating to control.", needs_cabin: "It starts together with the cabin. Switch on the cabin first.",
};
const DEP_CABIN_REASON = {
  already_on: "The climate was already on, so it was left alone.", already_active: "The climate was already on, so it was left alone.", start_in_progress: "The climate was already starting.", stop_in_progress: "The climate was just being switched off.",
  battery_low: "The battery was too low.", stopped_by_person: "You switched the climate off.", permission: DEP_DENIED.cabin, too_late: "The time to start it had passed.",
  interrupted: "Home Assistant restarted in the meantime.", start_failed: "The car did not start the climate.", not_confirmed: "The car did not confirm the start.",
};
const DEP_RESTORE_REASON = {
  changed_by_person: "You changed the plan yourself, so yours stays.", kept: "The car's plan stays, as you chose.",
  gave_up: "The car did not accept it.", differs: "The car has another plan now.", unreadable: "The car's plan cannot be read.",
};
const DEP_WARNING = {
  level_old: "The battery level is from an earlier reading.", target_limited: "A limit of the car or the charger stops it at {0}%.",
  stops_by_time: "The end of the plan stops it, so the level can be a little off.", target_not_kept: "Nothing stops it before you leave, so it can go above {0}%.",
  battery_low: "The battery is low, so the cabin may not start.", clock_change: "The clocks change before this departure.", time_moved: "The clocks go forward that night, so this time becomes {0}.",
};
const DEP_ELSEWHERE = ["not_plugged", "plug_unknown", "level_unknown", "short"]; /* these have a line or a box of their own */
const DEP_RESULT = {
  done: "The departure at {0} was prepared", failed: "The departure at {0} could not be prepared", cancelled: "The departure at {0} was cancelled",
  expired: "Home Assistant was off at the departure at {0}",
};
/* A sentence that ends with "7:30 a.m." keeps one full stop. */
const depStop = (text) => String(text || "").replace(/\.\.(?=\s|$)/g, ".");

class CompanionDeparture {
  constructor(deps) {
    this.d = deps; this.win = null; this.box = null; this.gen = 0; this.forget();
    this.onBox = (event) => this.act(event); this.onEntry = (event) => { if (event.target.closest("[data-dp=open]")) this.d.open(); };
  }
  forget() { this.gen++; this.state = null; this.known = null; this.error = ""; this.at = 0; this.due = false; this.reading = false; this.turn = 0; this.face = ""; }
  destroy() { this.closed(); this.gen++; this.reading = false; this.at = 0; if (this.box) { this.listen(false); this.box = null; } }
  listen(on) { for (const type of ["click", "input", "change"]) this.box[on ? "addEventListener" : "removeEventListener"](type, this.onBox); }

  /* ── life cycle: update runs after every render of the card ── */
  update() {
    if (!this.d.config() || !this.d.hass() || !this.d.el() || !this.d.connected()) { this.destroy(); return; }
    const owner = this.d.vehicleId(); if (owner !== this.owner) { this.owner = owner; this.closed(); this.forget(); }
    if (!this.d.isOpen()) this.closed(); else if (!this.win) this.sheet(this.d.el().box);
    if (this.win || this.d.shown()) this.sync();
    this.entries();
  }
  closed() {
    const w = this.win; if (!w) return;
    w.gone = true; this.win = null; clearTimeout(w.wait); clearInterval(w.beat); w.unhold?.();
  }

  /* ── what the backend says ── */
  sync() {
    if (this.d.preview() || !this.d.ready() || document.hidden) return;
    const now = Date.now(), rev = this.d.revision(), since = now - this.at;
    if (rev !== this.rev) { this.rev = rev; this.due = true; }
    if (this.reading) return;
    const every = this.win ? DEP_LIVE_MS : this.known === false ? DEP_RARE_MS : DEP_CALM_MS;
    if (!this.at || since >= every || (this.due && since >= DEP_SOON_MS)) this.load();
  }
  async load() {
    const gen = this.gen, turn = this.turn; this.reading = true; this.due = false; this.at = Date.now();
    let answer = null, error = null;
    try { answer = await this.d.request("departure_get", {}); } catch (e) { error = e; }
    if (gen !== this.gen) return;
    this.reading = false;
    if (turn !== this.turn) return; /* a command was answered meanwhile: that answer is newer */
    if (error) { this.error = this.say(error); if (this.older(error)) this.known = false; }
    else { this.error = ""; this.known = true; this.take(answer); }
    this.show();
  }
  take(answer) {
    this.state = answer;
    const w = this.win; if (w && !this.planned() && w.view && w.view.revision !== answer.revision) this.preview();
  }
  older(error) { return /unknown companion operation/i.test(String(error?.message || "")); }
  /* An answer in words. An older backend does not know these operations yet: that is a restart, not a failure. */
  say(error) {
    if (this.older(error)) return T("Restart Home Assistant to load the updated Companion backend, then try again.");
    return tError(String(error?.message || "")) || T("The request could not be completed");
  }
  reason(code, part = "") { return T((code === "permission" && DEP_DENIED[part]) || DEP_REASON[code] || "This is not possible right now."); }

  /* ── formatting: Home Assistant's own zone, see the top ── */
  F() { const h = this.d.hass(); return haFmt({ ...h, locale: { ...(h.locale || {}), time_zone: "server" } }); }
  hm(seconds) { return this.F().hm(seconds * 1000); }
  num(value) { return this.F().num(value, 0); }
  degrees(value) { return this.F().num(value, 1) + " °C"; } /* the unit the car and every cabin control here use */
  /* 0 today, 1 tomorrow, 2 another day */
  day(date, now) { const F = this.F(); return date === F.dayIso(now * 1000) ? 0 : date === F.dayIso(now * 1000, 1) ? 1 : 2; }
  moment(s) {
    const F = this.F(), date = F.dayIso(s.departure * 1000), n = this.day(date, Date.now() / 1000), time = F.clock(s.time);
    return n > 1 ? F.dateLabel(date) + ", " + time : n ? T("Tomorrow at {0}", time) : T("Today at {0}", time);
  }
  plan(p) { const F = this.F(); return !p ? "" : !p.enabled ? T("switched off") : p.until_full ? T("{0} until full", F.clock(p.start)) : T("{0} to {1}", F.clock(p.start), F.clock(p.end)); }
  /* a length of time in words, in whole five minutes from one hour on: it is an estimate */
  span(minutes) { return tripText(this.d.hass()).span((minutes >= 60 ? Math.round(minutes / 5) * 5 : minutes) * 60); }

  /* ── the ways in: a line in the charge plan and climate windows, a control button ── */
  active() { return !!this.state?.active; }
  offered() { return this.known === true || this.d.preview(); }
  button() { const on = this.active(); return { icon: "timer", on, tone: on ? "ok" : "", sub: on ? this.F().clock(this.state.time) : "off", disabled: !this.offered(), depsheet: true }; }
  entries() {
    const html = this.known !== true ? "" : KIT.list([KIT.row({ icon: ico("timer"), tone: this.active() ? "ok" : "neutral", title: T("Departure"), sub: this.active() ? this.moment(this.state) : T("Charged and ready when you leave"), tag: "button", end: KIT.chev(), attrs: { "data-dp": "open" } })], { "data-ha-name": true });
    for (const host of this.d.hosts()) if ((host._html || "") !== html) { host._html = html; host.innerHTML = html; host.onclick = this.onEntry; }
  }
  /* After an answer: the window, the lines, and the card itself only when its button changes. */
  show() {
    if (!this.d.connected()) return;
    this.entries(); this.paint();
    const face = [this.known, this.active(), this.active() && this.state.time].join(); if (face !== this.face) { this.face = face; this.d.force(); }
  }

  /* ── the window ── */
  sheet(box) {
    if (!this.d.connected()) return; /* a detached card asks nothing; update() opens the window again when it is back */
    if (this.box !== box) { if (this.box) this.listen(false); this.box = box; this.listen(true); }
    if (!this.win) {
      const w = this.win = { on: { charge: true, cabin: true, seat: false }, off: {}, time: "", day: "", seq: 0, dirty: true, view: null, viewAt: 0, sent: null, error: "", note: "", busy: "", open: "", edit: false, again: 0 };
      w.beat = setInterval(() => this.tick(), DEP_BEAT_MS);
      this.d.controls().then((m) => { if (!w.gone) { w.ctl = m; w.unhold = m.bindHold(box); this.paint(); } }).catch(() => {}); /* without it a press is still one step */
      if (!this.reading) this.load();
    }
    this.paint();
  }
  tick() {
    const w = this.win; if (!w || document.hidden || !this.d.connected()) return;
    this.sync();
    if (w.time && !this.planned() && !w.busy && Date.now() - w.viewAt >= (w.error ? DEP_LIVE_MS : DEP_CALM_MS)) this.preview(); /* the figures follow the clock */
  }
  /* The window shows the prepared departure, unless its time is being changed. */
  planned() { return this.active() && !this.win?.edit; }

  /* ── planning ── */
  begin(again) {
    const w = this.win, s = this.state;
    w.time = s?.time || DEP_FIRST; w.day = "";
    if (again) {
      const c = s.charge, b = s.cabin;
      w.on = { charge: c.on, cabin: b.on, seat: !!b.seat };
      w.target = c.on && c.target && UI.chargeTargetValid(c.target, this.policy()) ? c.target : undefined;
      w.temperature = (b.on && b.temperature) || undefined; w.level = b.seat || undefined;
    }
    w.base = this.mark(w); this.ask(0);
  }
  /* What the person can choose here, to tell whether something was changed since the window offered it. */
  mark(w) { return JSON.stringify([w.time, w.on.charge, w.on.cabin, w.on.seat, w.target ?? null, w.temperature ?? null, w.level ?? null]); }
  unsaved() { const w = this.win; return !!w?.base && !w.busy && !this.planned() && this.mark(w) !== w.base; }
  /* Cancelling asks first. The answer counts for the departure the question was about, and only while it is still the one that runs. */
  cancel(s) {
    this.d.ask({ key: "departure_cancel", show: { icon: "timer", head: "Departure", text: this.moment(s), sub: this.back(s.restore) || "", rgb: "var(--ds-warn)", noText: "No", yesText: "Yes" },
      run: () => { const now = this.state; if (now?.active && now.id === s.id) this.send("departure_cancel", { revision: now.revision }); } });
  }
  policy() { return this.d.config().constraints?.charge_target; }
  wanted(w) {
    const on = (part) => !!w.on[part] && !w.off[part], more = (key, value) => (value === undefined ? {} : { [key]: value });
    return { time: w.time, charge: { on: on("charge"), ...more("target", w.target) }, cabin: { on: on("cabin"), ...more("temperature", w.temperature) }, seat: { on: on("seat"), ...more("level", w.level) } };
  }
  ask(delay = DEP_WAIT_MS) {
    const w = this.win; w.dirty = true; w.seq++; w.again = 0; clearTimeout(w.wait);
    if (delay) w.wait = setTimeout(() => this.preview(), delay); else this.preview();
    this.paint();
  }
  async preview() {
    const w = this.win; if (!w || !w.time) return;
    clearTimeout(w.wait); const seq = ++w.seq, sent = this.wanted(w); w.viewAt = Date.now();
    let view = null, error = null;
    try { view = await this.d.request("departure_preview", sent); } catch (e) { error = e; }
    if (w.gone || seq !== w.seq) return;
    if (error) { w.error = this.say(error); w.dirty = true; this.paint(); return; }
    w.error = ""; w.view = view; w.sent = sent; w.dirty = false;
    let changed = false;
    for (const part of ["charge", "cabin", "seat"]) {
      const off = !view[part].available && DEP_FIXED.includes(view[part].reason);
      if (off !== !!w.off[part]) { w.off[part] = off; changed ||= w.on[part]; }
    }
    if (changed && w.again++ < 3) { w.dirty = true; this.preview(); }
    this.paint();
  }

  /* ── commands: one press, one request ── */
  async send(op, data) {
    const w = this.win; if (!w || w.busy) return;
    w.busy = op; w.note = ""; w.seq++; clearTimeout(w.wait); this.turn++; this.paint();
    const gen = this.gen; let answer = null, error = null;
    try { answer = await this.d.request(op, data); } catch (e) { error = e; }
    if (gen !== this.gen) return;
    this.turn++; w.busy = "";
    if (error) w.note = this.say(error);
    else {
      const { accepted, reason, view, ...state } = answer;
      this.state = state; this.known = true; this.error = ""; this.at = Date.now();
      if (accepted) { w.edit = false; w.base = this.mark(w); } else w.note = this.reason(reason);
    }
    if (w.gone) { if (w.note) this.d.toast(w.note, "error"); this.show(); return; }
    if (error) this.load(); /* what was really done is read, never sent again */
    if (!this.planned()) { if (w.time) this.ask(0); else this.begin(false); }
    this.show();
    this.box?.querySelector(w.note ? "[data-s=say]" : "[data-dp-head]")?.focus({ preventScroll: true });
  }

  /* ── painting ── */
  paint() {
    const w = this.win, box = this.box, s = this.state; if (!w || !box || !this.d.isOpen() || this.d.covered() || !this.d.connected()) return; /* covered: a question uses the box now */
    if (!w.time && s && !this.active()) { this.begin(false); return; }
    const shape = !s ? (this.error ? "error" : "wait") : this.planned() ? "set" : "plan";
    if (w.shape !== shape || !box.querySelector("[data-dp-body]")) {
      w.shape = shape;
      const slot = (names) => names.map((name) => `<div data-s="${name}"></div>`).join("");
      const time = `<div class="dp-time">${KIT.pm("minus", T("Earlier"), { "data-dp": "time", "data-v": "-1", "data-hold": true })}<label class="dk-clock"><small></small><b aria-hidden="true"></b><input type="time" data-dp="clock"></label>${KIT.pm("plus", T("Later"), { "data-dp": "time", "data-v": "1", "data-hold": true })}</div>`;
      const parts = { wait: `<div class="tr-wait">${loaderHtml("timer")}</div>`, error: slot(["say"]), set: '<div class="dk-clock"><small></small><b></b></div>' + slot(["say", "rows", "go"]),
        plan: slot(["last"]) + time + slot(["say", "line"]) + `<div class="dk-list" data-dp-parts>${slot(["charge", "charge-set", "cable", "cabin", "cabin-set", "seat", "seat-set"])}</div>` + slot(["go"]) };
      box.innerHTML = KIT.art("departure", "charge", shape === "set" ? 300 : 330) + sheetHd("timer", T("Departure"), " ") + `<div class="msbody dk" data-dp-body data-ha-name>${parts[shape]}</div>`;
      const head = box.querySelector(".hd h3"); head.tabIndex = -1; head.setAttribute("data-dp-head", "");
      const live = box.querySelector("[data-s=say]"); if (live) { live.setAttribute("role", "status"); live.tabIndex = -1; }
    }
    this.text(".hd .ver", shape === "set" ? this.moment(s) : T("Say when you leave"));
    if (shape === "error") this.put("say", this.fault(this.error));
    else if (shape === "set") this.paintSet(w, s);
    else if (shape === "plan") this.paintPlan(w, s);
  }
  text(selector, value) { const node = this.box.querySelector(selector); if (node && node.textContent !== value) node.textContent = value; }
  html(selector, value) { const node = this.box.querySelector(selector); if (node && node._html !== value) { node._html = value; node.innerHTML = value; } }
  /* Only what changed is written, and the control that had the focus gets it back. */
  put(name, html) {
    const slot = this.box.querySelector(`[data-s=${name}]`); if (!slot || (slot._html || "") === html) return;
    const active = this.box.getRootNode().activeElement, keep = active?.dataset?.dp && slot.contains(active) ? `[data-dp=${JSON.stringify(active.dataset.dp)}]` + (active.dataset.v === undefined ? "" : `[data-v=${JSON.stringify(active.dataset.v)}]`) : "";
    slot._html = html; slot.innerHTML = html;
    if (keep) slot.querySelector(keep)?.focus({ preventScroll: true });
  }
  alert(text, tone = "warn") { return KIT.box(depStop(text), { icon: ico(tone === "info" ? "info" : "alert"), tone }); }
  fault(text) { return this.alert(text) + KIT.go(T("Try again"), { quiet: true, attrs: { "data-dp": "retry" } }); }
  late(target, clock, level) { return tripKnown(level) ? T("There is not enough time for {0}%. At {1} it will be about {2}%.", this.num(target), clock, this.num(level)) : T("There is not enough time for {0}%.", this.num(target)); }
  /* The profile shows another time zone than Home Assistant's own: say which one is meant here. */
  zone(seconds) { const h = this.d.hass(); return seconds && haFmt(h).hm(seconds * 1000) !== this.hm(seconds) ? KIT.note(T("Times are in the time zone of Home Assistant, {0}.", h.config.time_zone), { "data-center": true }) : ""; }

  paintPlan(w, s) {
    const F = this.F(), v = w.view;
    if (w.error) w.day = "";
    else if (v && !w.dirty) { const n = this.day(v.date, v.now); w.day = n === 0 ? T("Today I leave at") : n === 1 ? T("Tomorrow I leave at") : ""; }
    this.text(".dp-time small", w.day || T("I leave at")); this.html(".dp-time b", KIT.clock(F.clock(w.time)));
    const input = this.box.querySelector(".dp-time input"), label = T("Departure time");
    if (input.value !== w.time && this.box.getRootNode().activeElement !== input) input.value = w.time;
    if (input.getAttribute("aria-label") !== label) input.setAttribute("aria-label", label);
    this.box.querySelector("[data-dp-body]").toggleAttribute("data-soon", w.dirty);
    this.put("last", this.result(s, w));
    const say = [w.note && this.alert(w.note), w.error ? this.fault(w.error) : this.error && this.alert(this.error)];
    if (v && !w.error) {
      const inPart = ["charge", "cabin", "seat"].some((part) => v[part].on && !v[part].available);
      if (!v.ok && (!inPart || ["too_soon", "store_newer"].includes(v.reason))) say.push(this.alert(this.reason(v.reason)));
      if (v.charge.on && v.charge.available && v.warnings.includes("short")) say.push(this.alert(this.late(v.charge.target, F.clock(v.time), v.charge.level_at_departure)));
      for (const code of v.warnings) {
        if (code === "clock_change" || code === "time_moved") say.push(this.alert(T(DEP_WARNING[code], F.clock(v.time)), "info"));
        else if (!DEP_WARNING[code] && !DEP_ELSEWHERE.includes(code)) say.push(this.alert(T("Something about this departure is uncertain. Check the car before you leave."), "info"));
      }
    }
    this.put("say", say.filter(Boolean).join(""));
    this.put("line", v ? this.line(v) : "");
    this.box.querySelector("[data-dp-parts]").hidden = !v;
    if (v) this.paintParts(w, v);
    const busy = w.busy === "departure_prepare";
    this.put("go", (v || w.error ? "" : `<div class="tr-wait">${loaderHtml("timer")}</div>`) + KIT.go(busy ? T("Sending…") : T("Prepare it"), { icon: KIT.sign("check"), cls: w.dirty && !w.error && v?.ok ? "dp-soon" : "", attrs: { "data-dp": "prepare", disabled: !!w.busy || w.dirty || !v?.ok } })
      + (w.edit ? KIT.go(T("Leave it as it is"), { quiet: true, attrs: { "data-dp": "back", disabled: !!w.busy } }) : "") + KIT.note(T("Nothing is sent to the car before you press it."), { "data-center": true }) + this.zone(v?.departure));
  }
  /* The backend's times on one line: when it charges, when that is ready, when the cabin starts. Only the places are worked out here. */
  line(v) {
    const c = v.charge, b = v.cabin, cabin = b.on && b.available;
    if (!c.on || !c.available || !c.start || c.short) return "";
    const from = cabin ? Math.min(c.start, b.start) : c.start, place = (t) => 4 + Math.min(1, Math.max(0, (t - from) / Math.max(60, v.departure - from))) * 92;
    const points = [[c.start, this.hm(c.start), T("Charging")]];
    if (c.ready) points.push([c.ready, this.hm(c.ready), this.num(c.target) + "%"]);
    points.push(cabin ? [b.start, this.hm(b.start), T("Cabin")] : [v.departure, this.F().clock(v.time), T("Departure")]);
    points.sort((x, y) => x[0] - y[0]);
    /* the texts stand under their moment, moved apart as far as they need to stay readable */
    const at = points.map(([t]) => place(t)), gap = 31, last = at.length - 1;
    at.forEach((x, i) => { at[i] = Math.max(12, x, i ? at[i - 1] + gap : 0); });
    for (let i = last; i >= 0; i--) at[i] = Math.min(at[i], i === last ? 88 : at[i + 1] - gap);
    const bar = (a, z, tone) => `<i data-dk="${tone}" style="left:${a.toFixed(1)}%;width:${Math.max(3, z - a).toFixed(1)}%"></i>`;
    return `<div class="dk-card dp-line" role="img" aria-label="${esc(points.map(([, time, name]) => name + " " + time).join(", "))}"><div class="dp-bar"${c.ready ? "" : " data-open"}>${bar(place(c.start), place(c.ready || v.departure), "ok")}${cabin ? bar(place(b.start), place(v.departure), "info") : ""}</div><div class="dp-lab" aria-hidden="true">${points.map(([, time, name], i) => `<span style="left:${at[i].toFixed(1)}%"><b>${esc(time)}</b>${esc(name)}</span>`).join("")}</div></div>`;
  }
  /* One part: what happens and why, and its switch; a tap on the text opens its own setting. */
  part(name, { icon, tone, title, lines, set }) {
    const w = this.win, open = !!set && w.open === name, text = esc(title) + lines.filter(Boolean).map((line) => `<small>${esc(line)}</small>`).join("");
    this.put(name, `<div class="dk-row">${KIT.icon(ico(icon), tone)}${set ? `<button type="button" class="dk-x dp-x" data-dp="open-${name}" aria-expanded="${open}">${text}</button><span class="dp-more" aria-hidden="true">${KIT.chev(true)}</span>` : `<span class="dk-x">${text}</span>`}${KIT.toggle(title, w.on[name] && !w.off[name], { disabled: !!w.off[name] || !!w.busy, attrs: { "data-dp": "on", "data-v": name } })}</div>`);
    return open;
  }
  /* minus, value, plus: the buttons stay the same elements while the value changes, so they can be held down */
  stepper(name, open, { text, label, less, more, low, high, notes = [] }) {
    this.put(name + "-set", open ? `<div class="dk-fold"><div class="dk-exact" role="group" aria-label="${esc(label)}">${KIT.pm("minus", less, { "data-dp": name + "-step", "data-v": "-1", "data-hold": true })}<b aria-live="polite"></b>${KIT.pm("plus", more, { "data-dp": name + "-step", "data-v": "1", "data-hold": true })}</div><div data-dp-notes></div></div>` : "");
    if (!open) return;
    const host = `[data-s=${name}-set] `, [minus, plus] = this.box.querySelectorAll(host + ".dk-pm");
    this.text(host + "b", text); this.html(host + "[data-dp-notes]", notes.filter(Boolean).map((note) => KIT.note(depStop(note))).join(""));
    minus.disabled = low; plus.disabled = high;
  }
  paintParts(w, v) {
    const c = v.charge, b = v.cabin, seat = v.seat, warned = (codes) => codes.filter((code) => v.warnings.includes(code)).map((code) => T(DEP_WARNING[code], this.num(c.target)));
    /* charging */
    const on = w.on.charge && !w.off.charge, goal = w.target ?? c.target_asked, short = on && c.available && c.short, there = c.why === "already_there", asked = w.dirty && w.target !== undefined && w.target !== c.target_asked;
    const open = this.part("charge", { icon: "plug", tone: !c.available ? "neutral" : short ? "warn" : "ok", title: short ? T("Charging as far as it gets") : T("Charging to {0}%", this.num(asked ? goal : c.target)), lines: this.chargeLines(c, on, short, b.available, warned), set: !w.off.charge });
    const usual = this.plan(c.usual_plan), e = c.estimate, p = UI.chargeTargetPolicy(this.policy()), notes = !c.available || there ? [] : [
      c.action === "temporary" && c.plan ? T("The car gets this plan: {0}.", this.plan(c.plan)) + " " + T("Your normal plan ({0}) returns at {1}.", usual, this.hm(c.restore_at)) : c.why === "usual_plan_fits" ? T("Your normal plan ({0}) already fits, so nothing is sent for it.", usual) : c.why === "no_plan_needed" ? T("No plan is needed: the car charges as soon as it is plugged in.") : "",
      { limit: T("The charger limit stops it at {0}%.", this.num(c.target)), car: T("The car's own limit stops it at {0}%.", this.num(c.target)), full: T("It charges until the battery is full.") }[c.stop_by],
      e?.margin_minutes > 0 ? T("The time includes a reserve of {0}.", this.span(e.margin_minutes)) : ""];
    this.stepper("charge", open, { text: this.num(goal) + "%", label: T("Charge target"), less: T("Lower target"), more: T("Higher target"), low: goal <= p.min, high: goal >= UI.chargeTargetTop(p), notes });
    /* the cable: a line only when it needs somebody */
    const cable = on && c.available && !there;
    this.put("cable", cable && v.warnings.includes("not_plugged") ? KIT.row({ icon: ico("plug"), tone: "bad", title: T("The cable is not plugged in"), sub: T("Plug it in, or it cannot charge") })
      : cable && v.warnings.includes("plug_unknown") ? KIT.row({ icon: ico("plug"), tone: "warn", title: T("Is the cable plugged in?"), sub: T("The car does not say. Check it yourself.") }) : "");
    /* the cabin */
    const temp = w.temperature ?? b.temperature, ctl = w.ctl;
    const cabinOpen = this.part("cabin", { icon: "fan", tone: b.available ? "info" : "neutral", title: T("Cabin at {0}", this.degrees(temp)), set: !w.off.cabin && !!ctl,
      lines: b.available ? [T("Starts at {0}, {1} before you leave", this.hm(b.start), this.span(b.minutes)), ...(w.on.cabin ? warned(["battery_low"]) : [])] : [this.reason(b.reason, "cabin")] });
    this.stepper("cabin", cabinOpen, { text: this.degrees(temp), label: T("Cabin temperature"), less: T("Cooler"), more: T("Warmer"), low: !!ctl && temp <= ctl.TEMP_MIN, high: !!ctl && temp >= ctl.TEMP_MAX });
    /* the driver's seat, only for a car that has it */
    if (seat.reason === "no_seat_heating") { this.put("seat", ""); this.put("seat-set", ""); return; }
    const top = seat.max_level || 3, level = Math.min(w.level ?? seat.level ?? 1, top);
    const seatOpen = this.part("seat", { icon: "seatheat", tone: seat.available ? "heat" : "neutral", title: T("Driver seat"), set: !w.off.seat, lines: [!seat.available ? this.reason(seat.reason, "seat") : w.on.seat ? T("Heating {0}", this.num(level)) : T("Off")] });
    this.put("seat-set", seatOpen ? `<div class="dk-fold">${KIT.seg({ label: T("Driver seat heating"), value: w.on.seat ? level : null, items: Array.from({ length: top }, (_, i) => [i + 1, this.num(i + 1)]), extra: { "data-dp": "level" } })}</div>` : "");
  }
  /* What the charge will do, how long it takes, and what that figure comes from. */
  chargeLines(c, on, short, cabin, warned) {
    const e = c.estimate, timed = tripKnown(e?.minutes);
    if (!c.available && c.reason) return [this.reason(c.reason, "charge"), on && cabin && T("Switch charging off to prepare only the cabin.")];
    if (c.why === "already_there") return [T("The battery is already at {0}%.", this.num(c.level))];
    const what = short ? (c.start_reason === "usual" ? T("Starts at {0}, up to about {1}%", this.hm(c.start), this.num(c.level_at_departure)) : T("Starts right away, up to about {0}%", this.num(c.level_at_departure)))
      : !tripKnown(c.level) ? T("The battery level is not known, so there is no estimate.")
      : timed ? T("Now {0}%, needs about {1}", this.num(c.level), this.span(e.minutes)) : T("Now {0}%. There is no earlier charge to estimate the time from.", this.num(c.level));
    const from = !timed ? "" : e.basis === "history" ? (e.charges === 1 ? T("Estimated from your last charge") : T("Estimated from your last {0} charges", this.num(e.charges)))
      : e.basis === "power" ? T("Estimated from the charger's power, {0} kW", this.F().num(e.power_kw, 1)) : T("Estimated for a household socket, no earlier charge is known");
    return [what, from, ...(on ? warned(["level_old", "target_limited", "stops_by_time", "target_not_kept"]) : [])];
  }

  /* ── prepared ── */
  step(tone, title, sub) {
    const mark = tone === "ok" ? KIT.sign("check") : ico(tone === "wait" ? "plan" : "alert");
    return `<div class="dk-row"><span class="dp-st" data-dk="${tone === "wait" ? "neutral" : tone}" aria-hidden="true">${mark}</span><span class="dk-x">${esc(title)}${sub ? `<small>${esc(depStop(sub))}</small>` : ""}</span></div>`;
  }
  chargeStep(c) {
    const plan = this.plan(c.plan), sent = T("The charge plan was sent");
    switch (c.plan_status) {
      case "planned": case "sending": return this.step("wait", T("The charge plan is being sent"), plan);
      case "sent": return c.reason === "unconfirmed" ? this.step("warn", sent, T("{0}, the car has not confirmed it", plan)) : this.step("wait", sent, T("{0}, waiting for the car to confirm", plan));
      case "confirmed": return this.step("ok", sent, T("{0}, the car confirmed it", plan));
      case "usual": return this.step("ok", T("Your normal plan fits"), T("Nothing had to be sent for it"));
      case "failed": return this.step("bad", T("The charge plan was not sent"), c.reason === "interrupted" ? T("Home Assistant restarted in the meantime.") : T("The car did not accept it."));
      case "yours": return this.step("ok", T("Your own charge plan stays"), T("You changed it, so charging is left to your plan"));
      default: return c.progress === "charged" ? "" : this.step("ok", T("No charge plan is needed"), T("The car charges as soon as it is plugged in"));
    }
  }
  cableStep(c, live) {
    if (!c.on || ["off", "yours"].includes(c.progress)) return "";
    const level = tripKnown(live.level) ? this.num(live.level) + "%" : "", join = (text) => [level, text].filter(Boolean).join(", ");
    if (c.progress === "charged") return this.step("ok", T("The battery is ready"), join(c.reached_at ? T("since {0}", this.hm(c.reached_at)) : ""));
    if (live.charging) return this.step("ok", T("The car is charging"), join(c.ready ? T("ready at about {0}", this.hm(c.ready)) : ""));
    if (live.plugged === false) return this.step("bad", T("The cable is not plugged in"), T("Plug it in, or it cannot charge"));
    if (live.plugged !== true) return this.step("warn", T("Is the cable plugged in?"), T("The car does not say. Check it yourself."));
    return this.step("ok", T("The cable is plugged in"), join(c.start > this.state.now ? T("waits for {0}", this.hm(c.start)) : T("not charging yet")));
  }
  cabinStep(b) {
    if (!b.on) return "";
    const seat = b.seat ? T("driver seat {0}", this.num(b.seat)) : "", why = b.reason ? T(DEP_CABIN_REASON[b.reason] || "The reason is not known.") : "";
    const [tone, text] = { planned: ["wait", T("Starts at {0}", this.hm(b.start))], starting: ["wait", T("Starting now")], on: ["ok", T("The climate is on")], skipped: ["warn", T("It was not started.")], stopped: ["warn", T("It was stopped.")], failed: ["bad", T("It could not be started.")], missed: ["bad", T("It was not started.")], cancelled: ["warn", T("It was cancelled.")] }[b.status] || ["warn", T("Its state is not known.")];
    return this.step(tone, T("Cabin at {0}", this.degrees(b.temperature)), why ? text + " " + why : [text, ["planned", "starting", "on"].includes(b.status) && seat].filter(Boolean).join(", "));
  }
  /* What happens to the normal plan, in one sentence; "" when there is nothing to say. */
  back(r) {
    const plan = this.plan(r.plan), why = r.reason ? T(DEP_RESTORE_REASON[r.reason] || "The reason is not known.") : "";
    switch (r.status) {
      case "none": return "";
      case "armed": return T("Your normal plan returns, {0}", plan);
      case "pending": return T("Your normal plan goes back soon, {0}", plan);
      case "sending": case "sent": return T("Your normal plan is being put back, {0}", plan);
      case "done": return T("Your normal plan is back.");
      case "skipped": return why || T("The car's plan stays.");
      case "failed": return [T("Your normal plan was not put back, {0}.", plan), why].filter(Boolean).join(" ");
      default: return T("Check the charge plan of the car.");
    }
  }
  paintSet(w, s) {
    const c = s.charge, b = s.cabin, r = s.restore, clock = this.F().clock(s.time), busy = !!w.busy;
    const wrong = !!s.problem || c.plan_status === "failed" || c.reason === "unconfirmed" || r.status === "failed" || ["failed", "missed", "skipped", "stopped"].includes(b.status) || (c.progress === "waiting" && s.live.plugged === false);
    this.text(".dk-clock small", wrong ? T("Departure at") : T("All set for")); this.html(".dk-clock b", KIT.clock(clock));
    this.put("say", [w.note && this.alert(w.note), this.error && this.alert(this.error), s.problem && this.alert(this.reason(s.problem)), c.on && c.short && !["charged", "yours", "off"].includes(c.progress) && this.alert(this.late(c.target, clock, c.level_at_departure))].filter(Boolean).join(""));
    const back = this.back(r), rows = [c.on && this.chargeStep(c), this.cableStep(c, s.live), this.cabinStep(b), back && this.step(r.status === "failed" ? "bad" : "wait", T("After the departure"), back)];
    this.put("rows", KIT.list(rows.filter(Boolean)));
    this.put("go", (r.can_restore ? this.decide(busy) : "") + KIT.go(T("Change the time"), { quiet: true, attrs: { "data-dp": "edit", disabled: busy || !!s.problem } })
      + KIT.go(w.busy === "departure_cancel" ? T("Sending…") : T("Cancel the departure"), { quiet: true, attrs: { "data-dp": "cancel", disabled: busy || !!s.problem } }) + this.zone(s.departure));
  }
  decide(busy) { return KIT.go(T("Put my normal plan back"), { quiet: true, attrs: { "data-dp": "restore", disabled: busy } }) + KIT.go(T("Keep the car's plan"), { quiet: true, attrs: { "data-dp": "keep", disabled: busy } }); }
  /* The last departure in one line, while its plan is not settled and for some hours after it. */
  result(s, w) {
    if (s.active || !s.ended) return "";
    const r = s.restore, open = ["pending", "sending", "sent", "failed"].includes(r.status);
    if (!open && (s.status === "cancelled" || s.now - s.ended > DEP_RESULT_S)) return "";
    const tone = s.status === "failed" ? "bad" : s.status === "done" && r.status !== "failed" ? "ok" : "warn"; /* a plan that did not come back does not make a prepared departure a failed one */
    return KIT.list([this.step(tone, T(DEP_RESULT[s.status] || "The departure at {0} is over", this.F().clock(s.time)), this.back(r))]) + (r.can_restore ? this.decide(!!w.busy) : "");
  }

  /* ── touches ── */
  act(event) {
    const w = this.win, hit = event.target.closest?.("[data-dp]"); if (!w || !hit || !this.d.isOpen()) return;
    const kind = hit.dataset.dp, dir = Number(hit.dataset.v), v = w.view, s = this.state;
    if (event.type !== ({ clock: "input", on: "change" }[kind] || "click") || w.busy) return;
    if (kind === "clock") { if (/^\d\d:\d\d$/.test(hit.value) && hit.value !== w.time) { w.time = hit.value; w.note = ""; this.ask(); } }
    else if (kind === "on") { w.on[hit.dataset.v] = hit.checked; w.note = ""; this.ask(); }
    else if (kind === "time") { const now = UI.toMinutes(w.time), next = dir > 0 ? Math.floor(now / DEP_STEP) + 1 : Math.ceil(now / DEP_STEP) - 1; w.time = UI.fromMinutes((next * DEP_STEP + 1440) % 1440); w.note = ""; this.ask(); }
    else if (kind.startsWith("open-")) { const part = kind.slice(5); w.open = w.open === part ? "" : part; this.paint(); }
    else if (kind === "charge-step") { const p = this.policy(); w.target = Math.max(UI.chargeTargetPolicy(p).min, UI.chargeTargetStep(w.target ?? v.charge.target_asked, dir, p)); this.ask(); }
    else if (kind === "cabin-step") { w.temperature = w.ctl.climateStep("temperature", w.temperature ?? v.cabin.temperature, dir * w.ctl.TEMP_STEP); this.ask(); }
    else if (kind === "level") { w.level = dir; w.on.seat = true; this.ask(); } /* choosing a level means heating */
    else if (kind === "retry") { this.error = ""; w.error = ""; this.load(); if (w.time) this.ask(0); else this.paint(); }
    else if (kind === "edit") { w.edit = true; w.note = ""; w.view = null; this.begin(true); }
    else if (kind === "back") { w.edit = false; w.note = ""; w.seq++; clearTimeout(w.wait); this.paint(); }
    else if (kind === "prepare") { if (v?.ok && !w.dirty) this.send("departure_prepare", { ...w.sent, revision: v.revision, departure: v.departure }); }
    else if (kind === "cancel") this.cancel(s);
    else if (kind === "restore") this.send("departure_restore", { revision: s.revision });
    else if (kind === "keep") this.send("departure_restore", { revision: s.revision, keep: true });
  }
}

/* The card's adapter: one part per card, created on first use. */
DeepalS05Card.prototype._departurePart = function () {
  return this._departure || (this._departure = new CompanionDeparture({
    el: () => this._el, config: () => this._c, hass: () => this._hass, connected: () => this.isConnected, preview: () => !!this._isCompanionPreview,
    ready: () => !!this._companion?.vehicle_id && !!this._rawHass, vehicleId: () => this._companion?.vehicle_id || "", revision: () => this._compSeenRevision,
    request: (op, data) => companionRequest(this._rawHass, this._companion, op, data), toast: (text, kind) => this._toast(text, kind), force: () => this._force(), controls: () => this._climateControls(),
    ask: (question) => this._ask(question), covered: () => !!this._confirm,
    isOpen: () => !!this._depSheet, open: () => { this._depSheet = true; this._force(); }, hosts: () => this.shadowRoot.querySelectorAll("[data-dep-entry]"),
    shown: () => this._planSheet || this._view === "climate" || !(this._c.buttons_hidden || []).includes("departure"),
  }));
};
registerCardComponent({ id: "departure", update: (card) => { if (card._c) card._departurePart().update(); }, destroy: (card) => card._departure?.destroy() });
