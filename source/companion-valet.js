/* ───────────────────────── Valet Guard ─────────────────────────
 * The window "Valet Guard": state 1 before a handover, state 2 while the valet has the car, state 3 the summary after
 * "I got the car back". The backend (valet.py) owns the session, the rules, the messages and the stored record; here its
 * answers are only asked for, shown and formatted. A press sends no vehicle command: "I handed the car over" and "I got the
 * car back" only change the Valet session (valet_start / valet_end). The window follows a session started or ended on another
 * phone: a report is read for the summary when it was ended elsewhere. One timer runs only while the window is open and is
 * stopped when it closes or the card is destroyed. Times and numbers use the shared Home Assistant formatters. */
const VAL_BEAT_MS = 1000, VAL_LIVE_MS = 15000, VAL_SOON_MS = 1500;
const VAL_ROLES = {
  door_fl: "Front left door", door_fr: "Front right door", door_rl: "Rear left door", door_rr: "Rear right door",
  win_fl: "Front left window", win_fr: "Front right window", win_rl: "Rear left window", win_rr: "Rear right window",
  trunk: "Trunk", hood: "Bonnet",
};
const VAL_REASON = {
  already_active: "Valet is already active.", not_active: "This Valet session is already over.",
  wrong_session: "Another Valet session started in the meantime.",
};

/* The Valet sign on its post, standing on the floor behind the car. Colours and place: .vl-post in card-vehicle.css. */
const VALET_POST = `<svg viewBox="-46 -174 92 184" aria-hidden="true"><defs><radialGradient id="vlp-s"><stop offset="0"/><stop offset="1" stop-opacity="0"/></radialGradient><linearGradient id="vlp-p"><stop offset="0"/><stop offset=".4"/><stop offset="1"/></linearGradient><linearGradient id="vlp-d" x2="1" y2="1"><stop offset="0"/><stop offset="1"/></linearGradient></defs><ellipse class="sh" cx="4" rx="42" ry="8"/><ellipse class="b1" cy="-2" rx="23" ry="5.5"/><ellipse class="b2" cy="-4.5" rx="23" ry="5.5"/><rect class="p" x="-3.5" y="-104" width="7" height="100"/><circle class="d" cy="-135" r="36"/><circle class="r" cy="-135" r="30"/></svg>`;
class CompanionValet {
  constructor(deps) {
    this.d = deps; this.win = null; this.box = null; this.liveBound = null; this.gen = 0;
    this.onBox = (event) => this.act(event);
    this.onLive = (event) => {
      if (!event.target.closest?.("[data-valet-open]") || this.d.preview()) return;
      event.preventDefault(); event.stopPropagation(); this.d.open();
    };
    this.forget();
  }
  forget() {
    this.gen++; this.state = null; this.known = null; this.error = ""; this.loadedAt = 0; this.due = false;
    this.reading = false; this.turn = 0; this.face = ""; this.rev = undefined; this.summary = null;
    this.reporting = null; this.reportSeq = 0;
  }
  destroy() {
    this.closed(); this.gen++; this.reading = false; this.loadedAt = 0; this.face = ""; this.summary = null;
    this.reporting = null; this.reportSeq = (this.reportSeq || 0) + 1;
    if (this.box) { this.listen(false); this.box = null; }
    if (this.liveBound) { this.liveBound.removeEventListener("click", this.onLive); this.liveBound = null; }
  }
  listen(on) { for (const type of ["click"]) this.box[on ? "addEventListener" : "removeEventListener"](type, this.onBox); }
  liveHost() { return this.d.el()?.valetlive || null; }
  bindLive() {
    const host = this.liveHost();
    if (this.liveBound === host) return;
    if (this.liveBound) this.liveBound.removeEventListener("click", this.onLive);
    this.liveBound = host;
    if (host) host.addEventListener("click", this.onLive);
  }

  /* ── life cycle: update runs after every render of the card ── */
  update() {
    if (!this.d.config() || !this.d.hass() || !this.d.el() || !this.d.connected()) { this.destroy(); return; }
    const owner = this.d.vehicleId(); if (owner !== this.owner) { this.owner = owner; this.closed(); this.forget(); }
    this.bindLive();
    if (!this.d.isOpen()) this.closed(); else if (!this.win) this.sheet(this.d.el().box);
    this.sync();
    this.entries();
  }
  closed() {
    const w = this.win; if (!w) return;
    w.gone = true; this.win = null; clearInterval(w.beat);
  }

  /* ── what the backend says ── */
  sync() {
    if (this.d.preview() || !this.d.ready() || document.hidden) return;
    const now = Date.now(), rev = this.d.revision(), since = now - this.loadedAt;
    if (rev !== this.rev) { this.rev = rev; this.due = true; }
    if (this.reading) return;
    if (!this.win) { if (!this.loadedAt || this.due) this.load(); return; }
    if (!this.loadedAt || since >= VAL_LIVE_MS || (this.due && since >= VAL_SOON_MS)) this.load();
  }
  async load() {
    const gen = this.gen, turn = this.turn; this.reading = true; this.due = false; this.loadedAt = Date.now();
    let answer = null, error = null;
    try { answer = await this.d.request("valet_get", {}); } catch (e) { error = e; }
    if (gen !== this.gen) return;
    this.reading = false;
    if (turn !== this.turn) return; /* a command was answered meanwhile: that answer is newer */
    if (error) {
      this.error = this.say(error);
      if (this.older(error)) this.known = false;
      this.show();
      return;
    }
    this.error = ""; this.known = true;
    this.take(answer);
    this.show();
  }
  take(answer) {
    if (!answer || typeof answer !== "object" || !("active" in answer) || !("settings" in answer)) {
      this.error = T("The request could not be completed"); return;
    }
    const w = this.win, prev = w?.seenActive;
    this.state = answer;
    if (w) this.maybeFollow(prev, w);
  }
  maybeFollow(prev, w) {
    if (this.summary || w.busy) return;
    const active = this.state?.active;
    if (prev && (!active || active.id !== prev) && this.state?.last?.id === prev) {
      w.seenActive = null; this.report(prev); return;
    }
    w.seenActive = active?.id || null;
  }
  async report(ident) {
    if (!ident || this.reporting === ident) return;
    this.reporting = ident;
    const seq = this.reportSeq, gen = this.gen;
    let answer = null, error = null;
    try { answer = await this.d.request("valet_report", { id: ident }); } catch (e) { error = e; }
    if (gen !== this.gen || seq !== this.reportSeq) return;
    this.reporting = null;
    if (error || !answer || typeof answer !== "object" || !answer.id) { this.summary = null; this.show(); return; }
    this.summary = answer;
    if (this.win) this.win.seenActive = null;
    this.show();
  }
  older(error) { return /unknown companion operation/i.test(String(error?.message || "")); }
  say(error) {
    if (this.older(error)) return T("Restart Home Assistant to load the updated Companion backend, then try again.");
    return (typeof tError === "function" && tError(String(error?.message || ""))) || T("The request could not be completed");
  }
  reason(code) { return T(VAL_REASON[code] || "This is not possible right now."); }
  active() { return this.known === true && !!this.state?.active; }
  offered() { return true; }
  button() {
    const on = this.active(), label = on ? T("Valet active") : T("Valet");
    return { icon: "valet", on, tone: on ? "ok" : "", sub: label, label, valetsheet: true };
  }

  /* ── the card line and the button, only when they change ── */
  entries() {
    const host = this.liveHost(); if (!host) return;
    this.bindLive();
    const a = this.active() ? this.state.active : null;
    const show = !this.d.preview() && !!a;
    let html = "";
    if (show) {
      const st = this.statusOf(a), title = T("Valet active since {0}", this.hm(a.start));
      html = KIT.list([KIT.row({ icon: ico("valet"), tone: "ok", title, sub: st.text, end: KIT.chev(), tag: "button", cls: "vl-live-row",
        attrs: { "data-valet-open": "", "data-vl-open": "", "aria-label": title + ", " + st.text } })], { class: "vl-live-list" });
    }
    if ((host._html || "") !== html) { host._html = html; host.innerHTML = html; }
    if (host.hidden !== !show) host.hidden = !show;
    /* on the picture: a sign on a post beside the car; where the car is not seen from the side (from above, charging, a photo) a key beside the lock */
    const el = this.d.el(), post = el?.valetpost; if (!post) return;
    const side = show && this.d.side(), mark = !show ? "" : side ? "post" : "key";
    if ((el.hero.dataset.valet || "") !== mark) { if (mark) el.hero.dataset.valet = mark; else delete el.hero.dataset.valet; }
    if (post.hidden === side) {
      post.hidden = !side; post.innerHTML = side ? VALET_POST + ico("valet") : "";
      if (side) post.setAttribute("aria-label", T("Valet active")); else post.removeAttribute("aria-label");
    }
  }
  /* The key in the lock line; the style shows it only while the picture has no post. */
  statusKey() {
    return this.active() && !this.d.preview() ? `<span class="vl-key" role="img" aria-label="${esc(T("Valet active"))}">${ico("valet")}</span>` : "";
  }
  show() {
    if (!this.d.connected()) return;
    this.entries(); this.paint();
    const a = this.active() ? this.state.active : null;
    const face = [this.known, a?.id, a?.start, a?.phase, a?.locked, a?.unlocked].join();
    if (face !== this.face) { this.face = face; this.d.force(); }
  }

  /* ── formatting: shared Home Assistant formatters ── */
  F() { return haFmt(this.d.hass() || {}); }
  hm(seconds) { return this.F().hm(seconds * 1000); }
  num(value, digits = 0) { return this.F().num(value, digits); }
  day(seconds) { return this.F().dayIso(seconds * 1000); }
  dayName(seconds) {
    const F = this.F(), iso = F.dayIso(seconds * 1000), now = Date.now();
    return iso === F.dayIso(now) ? T("Today") : iso === F.dayIso(now, -1) ? T("Yesterday") : F.dateLabel(iso);
  }
  when(seconds) {
    if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) return "—";
    const F = this.F(), iso = this.day(Number(seconds));
    return iso === F.dayIso(Date.now()) ? F.hm(Number(seconds) * 1000) : F.dateLabel(iso) + ", " + F.hm(Number(seconds) * 1000);
  }
  /* Minutes by the clock: 10:37:11 to 10:40:10 is 3 minutes, as the times shown say. Never below zero. */
  minutes(from, to) { return Math.max(0, Math.floor(Number(to) / 60) - Math.floor(Number(from) / 60)); }
  duration(minutes) {
    const total = Math.max(0, Math.floor(Number(minutes) || 0));
    if (total < 60) return { value: this.num(total, 0), unit: T(total === 1 ? "minute" : "minutes") };
    if (total < 1440) {
      const h = Math.floor(total / 60), m = total % 60;
      return { value: m ? `${h}:${String(m).padStart(2, "0")}` : this.num(h, 0), unit: T(h === 1 ? "hour" : "hours") };
    }
    const d = Math.floor(total / 1440), h = Math.floor((total % 1440) / 60);
    const days = T(d === 1 ? "{0} day" : "{0} days", this.num(d, 0));
    const hours = h ? T(h === 1 ? "{0} hour" : "{0} hours", this.num(h, 0)) : "";
    return { value: hours ? days + " " + hours : days, unit: "", lines: hours ? [days, hours] : [days] };
  }
  durHtml(minutes) {
    const d = this.duration(minutes);
    if (d.lines) return `<span class="vl-lines">${d.lines.map((line) => `<span data-vl-val>${esc(line)}</span>`).join("")}</span>`;
    return `<span data-vl-val>${esc(d.value)}</span>${d.unit ? `<i data-vl-unit>${esc(d.unit)}</i>` : ""}`;
  }
  elapsedMinutes(a) { return this.minutes(a.start || 0, Date.now() / 1000); }
  summaryMinutes(s) { return s.start !== null && s.start !== undefined && s.end !== null && s.end !== undefined ? this.minutes(s.start, s.end) : Math.max(0, Math.floor(Number(s.duration || 0) / 60)); }
  summarySub(s) {
    if (s.start === null || s.start === undefined || s.end === null || s.end === undefined) return "";
    if (this.day(s.start) === this.day(s.end)) return `${this.dayName(s.start)}, ${T("{0} to {1}", this.hm(s.start), this.hm(s.end))}`;
    return T("{0} to {1}", this.when(s.start), this.when(s.end));
  }
  roleName(role) { const key = VAL_ROLES[role]; return key ? T(key) : ""; }
  statusOf(a) {
    if (a.unlocked === true || a.locked === false) return { text: T("Unlocked"), icon: ico("unlock"), tone: "warn", strong: true };
    if (a.phase === "guarding") return { text: T("Parked and locked"), icon: ico("lock"), tone: "ok", strong: true };
    return { text: T("Waiting for it to be parked and locked"), icon: ico("valet"), tone: "neutral", strong: false };
  }
  eventTitle(ev) {
    if (!ev) return T("No events");
    if (ev.kind === "unlocked") return T("It was unlocked");
    if (ev.kind === "locked") return T("It was locked");
    if (["door_open", "window_open", "trunk_open", "hood_open"].includes(ev.kind)) {
      const role = this.roleName(ev.role);
      return role ? T("Opened: {0}", role) : T("Something opened");
    }
    return "";
  }
  eventIcon(ev) {
    if (!ev) return { icon: ico("valet"), tone: "neutral" };
    if (ev.kind === "unlocked") return { icon: ico("unlock"), tone: "warn" };
    if (ev.kind === "locked") return { icon: ico("lock"), tone: "ok" };
    if (ev.kind === "door_open") return { icon: ico("door"), tone: "warn" };
    if (ev.kind === "window_open") return { icon: ico("windowopen"), tone: "warn" };
    if (ev.kind === "trunk_open") return { icon: ico("trunkopen"), tone: "warn" };
    if (ev.kind === "hood_open") return { icon: ico("hood"), tone: "warn" };
    return { icon: ico("valet"), tone: "neutral" };
  }
  watchText(s) {
    const set = s?.settings || {}, n = s?.notify;
    if (n && (n.enabled === false || !(Number(n.phones) > 0))) return T("Notifications are off. I will only keep the history.");
    const U = this.d.units ? this.d.units() : haUnits(this.d.hass(), null), F = this.F(), parts = [];
    if (set.unlock !== false) parts.push(T("if it unlocks"));
    if (set.openings !== false) parts.push(T("if something opens"));
    if (set.distance !== false) {
      const shown = Number(set.distance_km ?? 3) * U.k;
      const limit = F.num(shown, Number.isInteger(shown) ? 0 : 1);
      parts.push(U.t("if it moves more than {0} km", limit));
    }
    if (set.battery === true) parts.push(T("if the battery drops"));
    if (!parts.length) return T("No alerts are switched on. I will only keep the history.");
    const list = parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " " + T("or") + " " + parts[parts.length - 1];
    return T("I will notify you {0}.", list);
  }
  distText(s) {
    if (s.distance === null || s.distance === undefined) return "—";
    const value = Number(s.distance); if (!Number.isFinite(value)) return "—";
    const unit = String(s.unit || "").toLowerCase() === "mi" ? "mi" : "km";
    return this.num(value, value < 100 ? 1 : 0) + " " + unit;
  }
  batteryText(s) {
    const a = s.battery_start, b = s.battery_end;
    if (a === null || a === undefined) return b === null || b === undefined ? "—" : "— → " + this.num(b, 0) + "%";
    if (b === null || b === undefined) return this.num(a, 0) + " → —";
    return Number(a) === Number(b) ? this.num(b, 0) + "%" : this.num(a, 0) + " → " + this.num(b, 0) + "%";
  }
  activeRows(a) {
    const ev = a.last_event, ei = this.eventIcon(ev);
    const last = KIT.row({ icon: ei.icon, tone: ei.tone, title: this.eventTitle(ev), sub: ev ? T("Last event") : "",
      end: ev && ev.time !== null && ev.time !== undefined ? `<span class="dk-v vl-time" data-strong>${esc(this.when(ev.time))}</span>` : "" });
    const signal = a.last_signal === null || a.last_signal === undefined ? "" : KIT.row({ icon: ico("wifi"), tone: "info",
      title: T("Last signal from the car"), end: `<span class="dk-v vl-time" data-strong>${esc(this.when(a.last_signal))}</span>` });
    return KIT.list([last, signal].filter(Boolean));
  }
  tilesHtml(s) {
    const tile = (icon, label, text) => KIT.tile({ icon: ico(icon), label: T(label), text });
    return `<div class="dk-two vl-tiles">${tile("road", "Trip", this.distText(s))}${tile("battery", "Battery", this.batteryText(s))}${tile("door", "Openings", s.openings === null || s.openings === undefined ? "—" : this.num(s.openings, 0))}${tile("chat", "Notifications", s.notifications === null || s.notifications === undefined ? "—" : this.num(s.notifications, 0))}</div>`;
  }
  timelineRow(ev) {
    const time = ev && ev.time !== null && ev.time !== undefined ? `<span class="dk-v vl-time" data-strong>${esc(this.when(ev.time))}</span>` : "";
    let icon = ico("valet"), tone = "info", title = "";
    if (ev.kind === "handover") { title = T("You handed it over"); }
    else if (ev.kind === "parked") { icon = '<b class="vl-p">P</b>'; tone = "ok"; title = T("It was parked and locked"); }
    else if (ev.kind === "received") { title = T("You got it back"); }
    else if (ev.kind === "locked") { icon = ico("lock"); tone = "ok"; title = T("It was locked"); }
    else if (ev.kind === "left_unlocked") { icon = ico("unlock"); tone = "warn"; title = T("Left unlocked"); }
    else if (ev.kind === "unlocked_open") {
      const names = (ev.roles || []).map((r) => this.roleName(r)).filter(Boolean);
      icon = ico("unlock"); tone = "warn"; title = names.length ? T("Unlocked and opened: {0}", names.join(", ")) : T("It was unlocked");
    }
    else if (ev.kind === "unlocked") { icon = ico("unlock"); tone = "warn"; title = T("It was unlocked"); }
    else if (["door_open", "window_open", "trunk_open", "hood_open"].includes(ev.kind)) {
      const ei = this.eventIcon(ev); icon = ei.icon; tone = ei.tone; title = this.eventTitle(ev);
    }
    else title = T("Something opened");
    return KIT.row({ icon, tone, title, end: time, cls: "vl-tlrow" });
  }
  timelineHtml(s) {
    const rows = Array.isArray(s.timeline) ? s.timeline.map((ev) => this.timelineRow(ev)) : [];
    return rows.length ? KIT.list(rows) : "";
  }

  /* ── the window ── */
  sheet(box) {
    if (!this.d.connected()) return;
    if (this.box !== box) { if (this.box) this.listen(false); this.box = box; this.listen(true); }
    if (!this.win) {
      this.summary = null; this.reporting = null; this.reportSeq = (this.reportSeq || 0) + 1;
      const w = this.win = { busy: "", note: "", seenActive: this.state?.active?.id || null, shape: "", gone: false };
      w.beat = setInterval(() => this.tick(), VAL_BEAT_MS);
      if (!this.reading) this.load();
    }
    this.paint();
  }
  tick() {
    const w = this.win; if (!w || w.gone) return;
    if (!this.d.isOpen()) { this.closed(); return; }
    if (!this.d.connected() || document.hidden) return;
    this.sync(); this.tickDur();
  }
  shape() {
    if (this.summary) return "summary";
    if (this.state?.active) return "active";
    if (this.reporting) return "wait";
    if (this.known === false || (this.error && !this.state)) return "error";
    if (!this.known && !this.state) return "wait";
    return "one";
  }
  skeleton(shape) {
    const slot = (name, cls = "") => `<div data-vl-slot="${name}"${cls ? ` class="${cls}"` : ""}></div>`;
    if (shape === "wait") return `<div class="tr-wait">${loaderHtml("valet")}</div>`;
    if (shape === "error") return slot("say");
    if (shape === "one") return slot("say") + slot("text") + slot("main") + slot("note");
    if (shape === "active") return slot("say") + slot("dur") + slot("status", "vl-status") + slot("rows") + slot("main");
    return slot("say") + slot("dur") + slot("tiles") + slot("partial") + slot("timeline") + slot("main");
  }
  build(box, shape) {
    box.innerHTML = KIT.art("valet", "ok", shape === "summary" ? 300 : 330)
      + sheetHd("valet", T("Valet Guard"), " ")
      + `<div class="msbody dk vlbody" data-vl-body data-ha-name>${this.skeleton(shape)}</div>`;
    const head = box.querySelector(".hd h3"); if (head) head.tabIndex = -1;
    const say = box.querySelector('[data-vl-slot="say"]'); if (say) { say.setAttribute("role", "status"); say.tabIndex = -1; }
  }
  text(selector, value) { const node = this.box?.querySelector(selector); if (node && node.textContent !== value) node.textContent = value; }
  put(name, html) {
    const slot = this.box?.querySelector(`[data-vl-slot="${name}"]`); if (!slot || (slot._html || "") === html) return;
    const active = this.box.getRootNode().activeElement;
    const keep = active?.dataset?.vl && slot.contains(active) ? `[data-vl=${JSON.stringify(active.dataset.vl)}]` : "";
    slot._html = html; slot.innerHTML = html;
    if (keep) slot.querySelector(keep)?.focus({ preventScroll: true });
  }
  alert(text, tone = "warn") { return KIT.box(text, { icon: ico(tone === "info" ? "info" : "alert"), tone }); }
  fault(text) { return this.alert(text) + KIT.go(T("Try again"), { quiet: true, attrs: { "data-vl": "retry" } }); }
  paint() {
    const w = this.win, box = this.box;
    if (!w || !box || !this.d.isOpen() || !this.d.connected()) return;
    const shape = this.shape();
    if (w.shape !== shape || !box.querySelector("[data-vl-body]")) { w.shape = shape; this.build(box, shape); }
    this.fill(w, box, shape);
  }
  fill(w, box, shape) {
    if (shape === "wait") { this.text(".hd .ver", ""); return; }
    if (shape === "error") { this.text(".hd .ver", ""); this.put("say", this.fault(this.error || T("The request could not be completed"))); return; }
    const note = w.note || this.error;
    if (shape === "one") {
      this.text(".hd .ver", T("Watching while you are away"));
      this.put("say", note ? this.alert(note) : "");
      this.put("text", `<p class="vl-text">${esc(this.watchText(this.state))}</p>`);
      this.put("main", KIT.go(T("I handed the car over"), { icon: ico("valet"), cls: "vl-main", attrs: { "data-vl": "start", disabled: !!w.busy, "aria-busy": w.busy === "valet_start" ? "true" : null } }));
      this.put("note", KIT.note(T("No command is sent to the car."), { "data-center": true }));
      return;
    }
    if (shape === "active") {
      const a = this.state.active, st = this.statusOf(a);
      this.text(".hd .ver", T("Handed over at {0}", this.when(a.start)));
      this.put("say", note ? this.alert(note) : "");
      this.put("dur", `${KIT.label(T("Duration"))}<div class="dk-big vl-dur" data-vl-dur>${this.durHtml(this.elapsedMinutes(a))}</div>`);
      this.put("status", KIT.chips([KIT.chip(st.text, { icon: st.icon, tone: st.tone, strong: st.strong })]));
      this.put("rows", this.activeRows(a));
      this.put("main", KIT.go(T("I got the car back"), { icon: ico("valet"), cls: "vl-main", attrs: { "data-vl": "end", disabled: !!w.busy, "aria-busy": w.busy === "valet_end" ? "true" : null } }));
      return;
    }
    const s = this.summary || {};
    this.text(".hd .ver", this.summarySub(s));
    this.put("say", "");
    this.put("dur", `${KIT.label(T("Duration"))}<div class="dk-big vl-dur">${this.durHtml(this.summaryMinutes(s))}</div>`);
    this.put("tiles", this.tilesHtml(s));
    this.put("partial", s.distance_partial ? KIT.note(T("The distance is incomplete: the odometer was not known at handover.")) : "");
    this.put("timeline", this.timelineHtml(s));
    this.put("main", KIT.go(T("OK"), { cls: "vl-main", attrs: { "data-vl": "ok" } }));
  }
  tickDur() {
    const w = this.win, box = this.box; if (!w || !box || w.shape !== "active") return;
    const a = this.state?.active; if (!a) return;
    const node = box.querySelector("[data-vl-dur]"); if (!node) return;
    const html = this.durHtml(this.elapsedMinutes(a));
    if (node._html !== html) { node._html = html; node.innerHTML = html; }
  }

  /* ── one press, one request ── */
  async send(op, data) {
    const w = this.win; if (!w || w.busy) return;
    w.busy = op; w.note = ""; this.turn++;
    this.paint();
    const gen = this.gen;
    let answer = null, error = null;
    try { answer = await this.d.request(op, data); } catch (e) { error = e; }
    if (gen !== this.gen) return;
    this.turn++; w.busy = "";
    if (error) {
      w.note = this.say(error);
      this.d.toast(w.note, "error");
    } else if (answer && typeof answer === "object") {
      const { accepted, reason, summary, ...state } = answer;
      if ("active" in state && "settings" in state) {
        const prev = w.seenActive;
        this.state = state; this.known = true; this.error = ""; this.loadedAt = Date.now();
        if (accepted) {
          w.note = "";
          if (op === "valet_end") { this.summary = summary || null; w.seenActive = null; }
          else { this.summary = null; w.seenActive = state.active?.id || null; }
        } else {
          w.note = this.reason(reason);
          if (reason === "not_active" && prev && state.last?.id === prev) { w.seenActive = null; this.report(prev); }
          else w.seenActive = state.active?.id || null;
          this.d.toast(w.note, "error");
        }
      } else {
        w.note = T("The request could not be completed");
        this.d.toast(w.note, "error");
      }
    } else {
      w.note = T("The request could not be completed");
      this.d.toast(w.note, "error");
    }
    this.show();
    if (w.gone) return;
    (this.box?.querySelector(w.note ? '[data-vl-slot="say"]' : '[data-vl="ok"], [data-vl="start"], [data-vl="end"]') || null)?.focus({ preventScroll: true });
  }
  act(event) {
    const w = this.win, hit = event.target.closest?.("[data-vl]"); if (!w || !hit || !this.d.isOpen() || event.type !== "click") return;
    if (w.busy) return;
    const kind = hit.dataset.vl;
    if (kind === "start") this.send("valet_start", {});
    else if (kind === "end") { const id = this.state?.active?.id; if (id) this.send("valet_end", { id }); }
    else if (kind === "ok") this.d.close();
    else if (kind === "retry") { this.error = ""; w.note = ""; this.load(); }
  }
}

/* The card's adapter: one part per card, created on first use. */
DeepalS05Card.prototype._valetPart = function () {
  return this._valet || (this._valet = new CompanionValet({
    el: () => this._el, config: () => this._c, hass: () => this._hass, connected: () => this.isConnected, preview: () => !!this._isCompanionPreview,
    ready: () => !!(this._companion?.vehicle_id && this._rawHass), vehicleId: () => this._companion?.vehicle_id || "", revision: () => this._compSeenRevision,
    request: (op, data) => companionRequest(this._rawHass, this._companion, op, data), toast: (text, kind) => this._toast(text, kind),
    force: () => this._force(), units: () => this._units(), isOpen: () => !!this._valetSheet, side: () => this._costumePart().place() === "side",
    open: () => { this._valetSheet = true; this._force(); }, close: () => this._closeTop(),
  }));
};
registerCardComponent({ id: "valet", update: (card) => { if (card._c) card._valetPart().update(); }, destroy: (card) => card._valet?.destroy() });
