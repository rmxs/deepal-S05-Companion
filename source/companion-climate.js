/* Climate. Stateless presentation (airflow graphic and its colour, the climate sheet frame, the interior seat layer, the
   seat/steering-wheel indicator) plus CompanionClimate: one instance per card owning the target-temperature draft, the field
   with the one point for temperature and minutes (state, listeners, timers) and the timed start and its request state.
   The card keeps the shared infrastructure: the confirm sheet (_askTemp/_needTempConfirm), the pending-command machinery
   (_pending, power button), _climateIsOn, seats (_opt/_spot) and sheet routing; it passes them in as explicit callbacks.
   Vehicle commands are sent only from a user action (Start/Stop, a new target while it runs, the tile's step): never on construction, render or reconnect. */
/* the colour limits are degrees C; a Fahrenheit home shows and sends degrees F */
function climateCelsius(v, unit) { return /F/i.test(unit || "") ? (v - 32) / 1.8 : v; }
/* the temperatures the car's climate accepts; 16 to 32 only for what the entity does not say */
function climateRange(a) { return [Number(a?.min ?? 16), Number(a?.max ?? 32)]; }
/* Air colour by target temperature. It glides through the three colours of the settings: at air_t1 it is half cool and half
   mild, at air_t2 half mild and half warm; fully cool or warm AIR_GLIDE degrees C beyond the limit. */
const AIR_GLIDE = 4;
function climateAirColour(cfg, v) {
  const t1 = Number(cfg.air_t1) || 22, t2 = Math.max(t1, Number(cfg.air_t2) || 24), mid = (t1 + t2) / 2;
  const at = v < t1 ? Math.max(0, .5 - (t1 - v) / AIR_GLIDE / 2) : v > t2 ? Math.min(2, 1.5 + (v - t2) / AIR_GLIDE / 2) : t2 > t1 ? 1 + (v - mid) / (t2 - t1) : 1;
  const rgb = [[cfg.air_c1, "142,197,255"], [cfg.air_c2, "255,204,61"], [cfg.air_c3, "255,122,46"]].map(([c, d]) => UI.hex2rgb(c, d).split(",").map(Number));
  const i = at < 1 ? 0 : 1, blend = rgb[i].map((x, k) => x + (rgb[i + 1][k] - x) * (at - i)), vivid = (c) => Math.max(...c) - Math.min(...c);
  /* opposite colours, such as blue and yellow, meet in a dull olive: what they lose in strength is made up with white */
  const white = .2 * Math.max(0, 1 - vivid(blend) / (vivid(rgb[i]) + (vivid(rgb[i + 1]) - vivid(rgb[i])) * (at - i) || 1));
  return `rgb(${blend.map((x) => Math.round(x + (255 - x) * white)).join(",")})`;
}
/* nodes: the air and the Now part, whose point and temperature have the same colour (--a2) */
function climateAirTone(nodes, cfg, v) {
  if (!Number.isFinite(v)) return;
  const value = climateAirColour(cfg, v);
  for (const n of nodes) if (n && n.style.getPropertyValue("--a2") !== value) n.style.setProperty("--a2", value);
}
function climateSheetMarkup(c) {
  return `<div class="dash" id="dash"><img class="b" alt=""><canvas class="air" aria-hidden="true"></canvas><div class="dov" id="dov"></div></div>
    <section class="cln" id="pqx"><div class="cln-v" data-pq-head></div>
    <div class="pk" id="pk" aria-hidden="true"><div class="pk-f"><div class="pk-a"><i class="pk-lit"></i><div data-pk-min></div><i class="pk-g"></i><i class="pk-x"></i><i class="pk-d"></i></div></div><div class="pk-t" data-pk-deg></div></div>
    <div class="cln-b" data-pq-body></div></section>
    <section class="cln-later" data-pq-later hidden aria-label="${esc(T("Later"))}"><div data-dep-entry></div><div data-pq-plan></div></section>`;
}
function climateSeatsMarkup(layerBase) {
  const B = `${layerBase}interior/`;
  const btns = INT_SPOTS.map(([id, , icon, name, x, y]) => `<button class="sbtn ${icon === "seatvent" ? "cool" : "hot"}" data-spot="${id}" style="left:${x}%;top:${y}%" aria-label="${esc(I18N.t(name, []))}" title="${esc(name)}">${ico(icon)}<span class="lvl"><i></i><i></i><i></i></span></button>`).join("");
  return `<div class="ipane"><div class="ipi"><img data-l="base" src="${esc(layerAsset(B + "base.webp"))}" alt="">${INT_LAYERS.map((n) => `<img class="l" data-l="${n}" src="${esc(layerAsset(B + n + ".webp"))}" alt="">`).join("")}${btns}</div></div>`;
}
function climateSeatIndicator(c, level) {
  const L = level, pick = (h, v) => (L(h) > 0 ? "h" : L(v) > 0 ? "v" : "");
  const dr = pick("number.front_left_seat_heating_level", "number.front_left_seat_ventilation_level"), pa = pick("number.front_right_seat_heating_level", "number.front_right_seat_ventilation_level");
  const items = [];
  if (L("switch.steering_wheel_heating") > 0) items.push(["h", "steering", ""]);
  if (dr) items.push([dr, dr === "h" ? "seatheat" : "seatvent", ""]);
  if (pa) items.push([pa, pa === "h" ? "seatheat" : "seatvent", " m"]);
  if (!items.length) return "";
  const label = esc(T("Seats & steering wheel"));
  return `<button class="cmf" data-seats style="--hc:${UI.hex2rgb(c.lvl_orange, "251,146,60")}" aria-label="${label}" title="${label}">${items.map(([k, i, m]) => `<span class="it ${k}${m}">${ico(i)}<span class="dt"></span></span>`).join("")}</button>`;
}

/* climate on/off service call for the power button: [domain, service, entity key, data?] or null (payload unchanged) */
function climateServiceCall(o, cfg, turnOn) {
  if (!o) return null;
  const feat = o.attributes?.supported_features || 0;
  const modes = o.attributes?.hvac_modes || [];
  if (turnOn) {
    if (feat & CLIMATE_TURN_ON) return ["climate", "turn_on", "climate.cabin_climate"];
    const mode = cfg.climate_on_mode || ["auto", "heat_cool", "cool", "heat", "fan_only"].find((m) => modes.includes(m)) || modes.find((m) => m !== "off");
    return mode ? ["climate", "set_hvac_mode", "climate.cabin_climate", { hvac_mode: mode }] : null;
  }
  if (feat & CLIMATE_TURN_OFF) return ["climate", "turn_off", "climate.cabin_climate"];
  return modes.includes("off") ? ["climate", "set_hvac_mode", "climate.cabin_climate", { hvac_mode: "off" }] : null;
}

/* deps: hass(), obj(key), entityId(key), isOn(), el(), connected(), preview() -> { companion, mode }, force(),
   toast(msg, type), failToast(err), askTemp(v), needConfirm(), airTone(v), airSeen(), config(), ask(question), power() = the climate button of the
   card with its own question and pending ring, pending(). No other access to the card. */
/* A timed start (precondition_start) takes 18 to 32 °C in half degrees and 1 to 15 whole minutes. */
const CLIMATE_TIMED = [18, 32], CLIMATE_MAX_MIN = 15, CLIMATE_HOLD_MS = 700;
const CLIMATE_REFUSED = {
  battery_low: "Battery is at or below the protection level.", start_in_progress: "A start is already in progress.", stop_in_progress: "A stop is in progress.",
  already_on: "Climate is already on, so nothing was changed.", already_active: "A preconditioning session is already running.",
};
class CompanionClimate {
  constructor(deps) {
    this.d = deps; this.gen = 0;
    this.tpend = undefined; this.tTimer = 0; this.tTimer2 = 0;
    this.pk = null; this.pkKey = null; this.pick = null; this.drag = null; this.hold = 0; this.spent = false; this.face = null; this.phase = ""; this.ran = null; this.plain = 0;
    this.pqBusy = ""; this.pqSent = 0; this.pqTk = null; this.pqPoll = null; this.pqPollN = 0;
    this.pcInfo = null; this.pcBusy = false; this.pcAt = 0; this.pcRem = null;
  }
  /* timers, the interval and the animation frame end with the card; the choice (pick) is kept for reconnect. Safe to repeat. */
  destroy() {
    this.gen++;
    this.air?.destroy(); this.air = null;
    clearInterval(this.pqTk); this.pqTk = null; clearTimeout(this.pqPoll); this.pqPoll = null;
    for (const t of ["tTimer", "tTimer2", "plain"]) clearTimeout(this[t]);
    this.plain = 0;
    this.drag = null; this.letGo();
  }
  /* the air over the dashboard photo (source/companion-airflow.js); a new canvas gets a new flow, the same one goes on */
  airSync(on) {
    const cv = this.d.el().dash.querySelector(".air");
    if (this.air?.cv !== cv) { this.air?.destroy(); this.air = new CompanionAirflow(cv, () => this.d.airSeen()); }
    this.air.set(on);
  }
  /* the hero DOM was rebuilt: the field must be filled again */
  resetField() { this.pkKey = null; this.drag = null; this.letGo(); }
  /* Target temperature: directly from the climate entity (no helper) */
  target() {
    const a = this.d.obj("climate.cabin_climate")?.attributes;
    if (!a || a.temperature == null) return null;
    return { state: String(a.temperature), attributes: { min: a.min_temp, max: a.max_temp, step: a.target_temp_step } };
  }
  /* While the climate is off, a new target also turns it on (the confirm sheet says so). The mode asks for that: since Deepal
     Alternative 1.10.0 a temperature alone is only stored. */
  setTarget(v) {
    const on = !this.d.isOn() && (this.d.obj("climate.cabin_climate")?.attributes?.hvac_modes || []).includes("heat_cool");
    return this.d.hass().callService("climate", "set_temperature", { entity_id: this.d.entityId("climate.cabin_climate"), temperature: v, ...(on ? { hvac_mode: "heat_cool" } : {}) });
  }
  /* The choice for the next start: { t, m, u } = target, minutes, unit. It is made here and stays until it is changed here: neither a
     reading nor the car's last target moves it. It outlives the window and the page (this device, this car), except in previews. */
  chosen() {
    if (!this.pick) { const p = this.d.preview().companion ? null : lsRead(this.pickKey()); this.pick = p && p.u === this.unit() ? p : {}; }
    return this.pick;
  }
  pickKey() { return `deepal-s05-climate:${this.d.config().prefix}`; }
  unit() { return this.d.hass()?.config?.unit_system?.temperature || "°C"; }
  keep(p) { this.pick = { ...this.chosen(), ...p, u: this.unit() }; if (!this.drag && !this.d.preview().companion) lsWrite(this.pickKey(), this.pick); }
  minutes() { return Math.min(CLIMATE_MAX_MIN, Math.max(1, Math.round(Number(this.chosen().m) || Number(this.pcInfo?.minutes) || 10))); }
  /* the temperature the window shows: the target while the climate runs, else the choice */
  shown() {
    const car = parseFloat(this.target()?.state);
    if (this.running() || this.startBusy()) return this.tpend ?? car;
    const t = Number(this.chosen().t), [min, max] = climateRange(this.target()?.attributes);
    return this.chosen().t != null && Number.isFinite(t) ? Math.min(max, Math.max(min, t)) : car;
  }
  /* A start with a known end. Not without Companion's backend, and not when the user chose a "Climate on-mode" of their own:
     a timed start always uses the automatic mode, and the user's setting wins. */
  timed() { const mode = this.d.config().climate_on_mode; return !!this.d.hass()?.companionRequest && (!mode || mode === "heat_cool"); }
  /* The degrees C of a timed start at this target, or null where only the plain command can do it (a target outside 18 to 32 °C). */
  timedAt(v) {
    const t = Math.round(climateCelsius(Number(v), this.d.hass()?.config?.unit_system?.temperature) * 2) / 2;
    return this.timed() && t >= CLIMATE_TIMED[0] && t <= CLIMATE_TIMED[1] ? t : null;
  }
  frozen() { const pv = this.d.preview(); return !!pv.companion && pv.mode !== "live"; } /* previews never send a timed start */
  running() { return this.d.isOn() || !!this.pcInfo?.running; }
  /* A target sent at once: a new temperature while the climate runs, or the − and + of the tile. */
  async applyTemp(v) {
    this.tpend = v; clearTimeout(this.tTimer2);
    this.tTimer2 = setTimeout(() => { this.tpend = undefined; this.d.force(); }, 6000);
    this.d.force();
    try { await this.setTarget(v); }
    catch (err) { this.tpend = undefined; this.d.failToast(err); }
  }
  step(dir) {
    const o = this.target();
    if (!o) return;
    const a = o.attributes || {}, step = a.step || 0.5, min = a.min ?? 16, max = a.max ?? 32;
    const cur = this.tpend ?? parseFloat(o.state);
    if (!Number.isFinite(cur)) return;
    this.tpend = Math.min(max, Math.max(min, Math.round((cur + dir * step) / step) * step));
    clearTimeout(this.tTimer);
    this.tTimer = setTimeout(() => {
      const v = this.tpend;
      if (this.d.needConfirm()) return this.d.askTemp(v);
      this.applyTemp(v);
    }, 800);
    clearTimeout(this.tTimer2);
    this.d.force();
  }

  /* ── the field: one point, right = warmer, up = more minutes. While the climate is off it only chooses. While it runs the point
     falls with the time that is left and moves sideways only; the new target is sent once, when the finger leaves. The buttons
     above it change both values step by step, also for a keyboard and a screen reader, so the field itself is hidden from those. ── */
  fieldInit() {
    const el = this.d.el(), f = el.pk.querySelector(".pk-f"), area = f.querySelector(".pk-a"), q = el.vclim.querySelector("#pqx");
    const at = (e) => { const r = area.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (r.bottom - e.clientY) / r.height, r }; };
    const move = (e) => {
      const g = this.drag, p = at(e), n = this.pk.vals.length - 1;
      const t = this.pk.vals[Math.min(n, Math.max(0, Math.round((p.x + g.dx) * n)))], m = Math.min(CLIMATE_MAX_MIN, Math.max(1, Math.round((p.y + g.dy) * CLIMATE_MAX_MIN)));
      if (g.run) { if (t !== this.shown()) { g.t = t; this.tpend = t; } } else this.keep(this.timedAt(t) === null ? { t } : { t, m });
      this.d.airTone(this.shown()); this.quickSync(el.vclim);
    };
    const end = (e, drop) => {
      const g = this.drag; if (!g || e.pointerId !== g.id) return;
      this.drag = null; el.pk.classList.remove("held");
      if (!g.run) return this.keep({});
      if (g.t === undefined) { this.tpend = undefined; return; }
      if (drop || !this.running() || g.t === g.was) { this.tpend = undefined; this.d.airTone(this.shown()); return this.quickSync(el.vclim); }
      this.keep({ t: g.t }); return this.applyTemp(g.t);
    };
    f.addEventListener("pointerdown", (e) => {
      if (this.drag || e.button > 0 || !this.pk || (this.phase !== "off" && this.phase !== "on")) return;
      const p = at(e), run = this.phase === "on", dot = f.querySelector(".pk-d").getBoundingClientRect(), dx = dot.left + dot.width / 2 - e.clientX, dy = dot.top + dot.height / 2 - e.clientY;
      const near = Math.hypot(dx, dy) <= 44; if (run && !near) return; /* a running climate changes only by the point itself, never by a touch beside it */
      e.stopPropagation(); /* the window does not take this for a pull to close */
      this.drag = { id: e.pointerId, run, dx: near ? dx / p.r.width : 0, dy: near ? -dy / p.r.height : 0, was: this.shown() };
      if (run) clearTimeout(this.tTimer2);
      try { f.setPointerCapture(e.pointerId); } catch (_) {}
      el.pk.classList.add("held"); if (!near) move(e);
    });
    f.addEventListener("pointermove", (e) => { if (this.drag && e.pointerId === this.drag.id) move(e); });
    f.addEventListener("pointerup", (e) => end(e, false)); f.addEventListener("pointercancel", (e) => end(e, true)); f.addEventListener("lostpointercapture", (e) => end(e, true));
    f.addEventListener("touchmove", (e) => { if (this.drag && e.cancelable) e.preventDefault(); }, { passive: false });
    /* Hold to start: a scroll, a short tap or a finger that leaves the button starts nothing */
    q.addEventListener("pointerdown", (e) => {
      this.spent = false; const go = e.target.closest("[data-pq-go]"); this.face = go ? go.classList.contains("stop") : null;
      const b = e.target.closest("[data-pq-hold]"); if (!b || b.disabled || e.button > 0) return;
      this.letGo(); b.classList.add("hold");
      this.hold = { b, id: e.pointerId, x: e.clientX, y: e.clientY, timer: setTimeout(() => { this.letGo(); if (b.isConnected && this.phase === "off") { this.spent = true; this.begin(); } }, CLIMATE_HOLD_MS) };
    });
    const leave = (e) => { if (this.hold && e.pointerId === this.hold.id) this.letGo(); };
    q.addEventListener("pointermove", (e) => { if (this.hold && e.pointerId === this.hold.id && Math.hypot(e.clientX - this.hold.x, e.clientY - this.hold.y) > 12) this.letGo(); });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => q.addEventListener(ev, leave));
    q.addEventListener("contextmenu", (e) => { if (e.target.closest("[data-pq-hold],.pk-f")) e.preventDefault(); });
  }
  letGo() { const h = this.hold; if (!h) return; this.hold = 0; clearTimeout(h.timer); h.b.classList.remove("hold"); }
  fieldSetup(o) {
    const el = this.d.el(), a = o.attributes || {}, [min, max] = climateRange(a), step = Number(a.step || 0.5), cfg = this.d.config(), h = this.d.hass();
    const key = [min, max, step, this.unit(), haNumberLocale(h), cfg.air_t1, cfg.air_t2, cfg.air_c1, cfg.air_c2, cfg.air_c3].join("|"); /* a changed number format or airflow colour draws it again */
    if (this.pkKey === key) return;
    const dec = (String(step).split(".")[1] || "").length, vals = [];
    for (let x = min; x <= max + step / 100; x += step) vals.push(Number(x.toFixed(dec)));
    this.pk = { vals, dec, min, max }; this.pkKey = key;
    const at = (x) => ((x - min) / (max - min || 1)) * 100, stops = Array.from({ length: 9 }, (_, i) => climateAirColour(cfg, climateCelsius(min + ((max - min) * i) / 8, this.unit())));
    el.pk.style.setProperty("--pk-hue", `linear-gradient(90deg, ${stops.join(", ")})`);
    el.pk.querySelector("[data-pk-deg]").innerHTML = [...new Set([0, 0.25, 0.5, 0.75, 1].map((k) => Math.round(min + (max - min) * k)))].map((x) => `<span style="left:${Math.min(100, at(x)).toFixed(2)}%">${esc(haNumber(h, x, 0, 0))}°</span>`).join("");
    el.pk.querySelector("[data-pk-min]").innerHTML = [5, 10, 15].map((m) => `<span class="pk-m" style="bottom:${((m / CLIMATE_MAX_MIN) * 100).toFixed(2)}%">${esc(haNumber(h, m, 0, 0))}′</span>`).join("");
  }
  /* climate view render: fill the field; where the point stands is written by quickSync */
  fieldSync(o) { this.fieldSetup(o); this.quickSync(this.d.el().vclim); }
  /* One step of a value. While the climate runs the last step is sent once, after a moment without another one. */
  nudge(what, dir) {
    if (!this.pk || (this.phase !== "off" && this.phase !== "on")) return;
    if (what === "m") { if (this.phase === "off") this.keep({ m: Math.min(CLIMATE_MAX_MIN, Math.max(1, this.minutes() + dir)) }); return this.quickSync(this.d.el().vclim); }
    const { vals } = this.pk, cur = this.shown(); let i = 0; vals.forEach((x, k) => { if (Math.abs(x - cur) < Math.abs(vals[i] - cur)) i = k; });
    const t = vals[Math.min(vals.length - 1, Math.max(0, i + dir))]; if (t === cur) return;
    if (this.phase === "off") this.keep({ t });
    else { this.tpend = t; clearTimeout(this.tTimer2); clearTimeout(this.tTimer); this.tTimer = setTimeout(() => { if (!this.running()) { this.tpend = undefined; return this.d.force(); } this.keep({ t }); this.applyTemp(t); }, 800); }
    this.d.airTone(t); this.quickSync(this.d.el().vclim);
  }

  /* ── preconditioning state (card button) and the Now and Later parts of the climate view ──
     Light polling (60 s; 15 s while a Companion session is active; 5 s while running or starting); never in previews, while hidden or detached. */
  fetch(force) {
    const h = this.d.hass();
    if (!h || !h.companionRequest || this.d.preview().companion || this.pcBusy || document.hidden || !this.d.connected()) return;
    const every = this.pcInfo && (this.pcInfo.running || this.pcInfo.starting) ? 5000 : this.pcInfo && this.pcInfo.active ? 15000 : 60000;
    if (!force && Date.now() - (this.pcAt || 0) < every) return;
    this.pcBusy = true; const asked = this.pcAt = Date.now();
    const gen = this.gen;
    h.companionRequest("precondition_get").then((r) => {
      if (gen !== this.gen) { this.pcAt = 0; return; } /* the card was detached meanwhile: drop the late answer, ask again on the next render */
      const st = r.state || {}, cfg = r.config || {};
      const info = { active: st.owner === "companion" && !!st.session_start && !!(r.climate && r.climate.on), scheduled: !!cfg.scheduling_enabled && (cfg.schedules || []).some((x) => x.enabled), running: st.status === "ACTIVE" || !!(r.climate && r.climate.on), starting: ["START_REQUESTED", "STARTING", "VERIFYING_START", "RETRYING_START"].includes(st.status), stopping: !!st.status && st.status !== "IDLE" && st.status !== "ACTIVE" && /STOP/.test(st.status), hasEnd: st.owner === "companion" && !!st.session_start && r.estimated_remaining != null,
        minutes: cfg.default_duration, plans: (cfg.schedules || []).length, plansOn: !!cfg.scheduling_enabled, next: Math.min(...(r.upcoming || []).map((x) => x.next_start).filter(Boolean)) || null };
      if (!Number.isFinite(info.next)) info.next = null;
      this.pcRem = { rem: r.estimated_remaining, at: Date.now() };
      const el = this.d.el(), changed = JSON.stringify(info) !== JSON.stringify(this.pcInfo || {}); if (!changed && el && el.vclim) this.quickSync(el.vclim);
      this.pcInfo = info; this.settled(asked, info, st); if (changed) this.d.force();
    }).catch(() => {}).finally(() => { this.pcBusy = false; });
  }
  /* The start sent from here has an answer from the car: the wheel follows the car again, and a failure is told once. */
  settled(asked, info, st) {
    if (!this.pqSent || asked < this.pqSent || this.pqBusy || info.starting) return;
    if (!info.running && st.status === "IDLE" && Date.now() - this.pqSent < 8000) return; /* a reading from before the start: wait for the next one */
    this.pqSent = 0; clearTimeout(this.tTimer2); this.tTimer2 = setTimeout(() => { this.tpend = undefined; this.d.force(); }, 6000);
    if (!info.running && ["FAILED", "UNKNOWN"].includes(st.status)) { this.tpend = undefined; this.d.toast(tError(st.last_error) || T("Not confirmed by the vehicle"), "error"); }
  }
  /* Taps of the Now part: a step, Start or Stop. A short tap on Hold to start only says how; from a keyboard or a screen reader,
     where nothing can be held, it asks first. */
  quickTap(q, e) {
    if (this.spent) { this.spent = false; return; } /* the finger that held Start leaves it: the button may be Stop by now */
    const face = this.face; this.face = null;
    if (q.dataset.pqS) return this.nudge(q.dataset.pqS[0], q.dataset.pqS[1] === "+" ? 1 : -1);
    if (e && e.detail > 0 && typeof face === "boolean" && face !== q.classList.contains("stop")) return; /* it turned from Start into Stop (or back) under the finger: that tap was not meant for it */
    if (!q.hasAttribute("data-pq-hold")) return this.press();
    if (this.phase !== "off") return;
    return e && e.detail === 0 ? this.askStart() : this.d.toast(T("Hold to start"), "info");
  }
  press() {
    if (this.pqBusy) return;
    if (this.frozen()) return this.d.power();
    const info = this.pcInfo || {};
    if (info.starting || info.hasEnd || (info.running && !this.d.isOn())) return this.send("precondition_stop", {});
    if (this.d.isOn()) return this.d.power(); /* started in the car or the Deepal app: the card's own button */
    return this.d.config().confirm.includes("climate") ? this.askStart() : this.begin();
  }
  /* The one question before a start, with both values. With the confirmation off the button is held instead: one guard, never two. */
  askStart() {
    if (this.startBusy()) return this.startAgain();
    const v = this.shown(), m = this.minutes(), timed = this.timedAt(v) !== null, deg = haNumber(this.d.hass(), v, 0, 1);
    return this.d.ask({ id: "climate", key: "climate", show: { text: timed ? T("{0}° for {1} min", deg, m) : `${deg}°` }, run: () => this.begin(v, m) });
  }
  /* The start itself: exactly one command with everything in it. */
  begin(v = this.shown(), m = this.minutes()) {
    if (this.frozen()) return this.d.power();
    if (this.running()) return;
    if (this.startBusy()) return this.startAgain();
    this.keep({ t: v, m });
    if (this.timedAt(v) !== null) return this.start(v, m);
    /* no timed start possible: the target that also turns the climate on; nothing more is sent until the car is on or had its time */
    this.plain = setTimeout(() => { this.plain = 0; this.d.force(); }, 20000);
    return this.applyTemp(v).then(() => { if (this.tpend === undefined) { clearTimeout(this.plain); this.plain = 0; this.d.force(); } });
  }
  /* From the start until the car is on, a second one would only be refused. */
  startBusy() { return !this.running() && (this.pqBusy === "start" || !!this.pqSent || !!this.plain || !!this.pcInfo?.starting); }
  startAgain() { this.d.toast(T(CLIMATE_REFUSED.start_in_progress), "info"); this.d.force(); }
  start(v, m) {
    if (this.pqBusy) return;
    this.tpend = v; this.ran = m; clearTimeout(this.tTimer2); this.tTimer2 = setTimeout(() => { this.tpend = undefined; this.pqSent = 0; this.d.force(); }, 180000);
    return this.send("precondition_start", { temperature: this.timedAt(v), duration: m });
  }
  /* One tap, one request. What the car really did is read afterwards, never sent again. */
  async send(op, data) {
    const h = this.d.hass(), start = op === "precondition_start"; if (this.pqBusy || !h?.companionRequest) return;
    this.pqBusy = start ? "start" : "stop"; if (!start) { this.pqSent = 0; this.tpend = undefined; } this.d.force();
    let bad = "";
    try { const r = await h.companionRequest(op, data); if (r?.accepted === false) bad = T(CLIMATE_REFUSED[r.reason] || "This is not possible right now."); }
    catch (e) { bad = tError(e?.message) || T("Not confirmed by the vehicle"); }
    this.pqBusy = ""; this.pqSent = start && !bad ? Date.now() : 0;
    if (bad) { if (start) this.tpend = undefined; this.d.toast(bad, "error"); }
    if (!this.d.connected()) return;
    this.d.force(); this.pqPollN = 0;
    const poll = () => { this.pqPoll = null; if (!this.d.connected() || this.pqPollN++ > 12) return; this.pcAt = 0; this.fetch(true); const e = this.d.el(); if (e && e.vclim) this.quickSync(e.vclim); this.pqPoll = setTimeout(poll, 2500); };
    clearTimeout(this.pqPoll); poll();
  }
  /* Now: both values with their steps, the field, and Start or Stop. Later: Departure and the schedules. Only what changed is
     written, in place, so a press or a drag is never lost to a new reading. */
  quickSync(root) {
    const q = root.querySelector("#pqx"), el = this.d.el(); if (!q) return;
    const h = this.d.hass(), info = this.pcInfo || {}, pend = this.d.pending(), on = this.running();
    const starting = this.pqBusy === "start" || (!!info.starting && !this.pqBusy) || ((!!this.pqSent || !!this.plain) && !on) || (pend && !on), stopping = this.pqBusy === "stop" || (!!info.stopping && !starting) || (pend && on), run = on && !starting && !stopping;
    const left = run && info.hasEnd && this.pcRem?.rem != null ? Math.max(0, this.pcRem.rem - (Date.now() - this.pcRem.at) / 1000) : null;
    const known = !!this.d.obj("climate.cabin_climate") && this.d.obj("climate.cabin_climate").state !== "unavailable", o = this.target();
    this.phase = !known ? "none" : starting ? "starting" : stopping ? "stopping" : run ? "on" : "off";
    if (!on && !starting) this.ran = null; if (on && this.plain) { clearTimeout(this.plain); this.plain = 0; }
    const v = this.shown(), m = this.minutes(), timed = this.timedAt(v) !== null, lock = this.phase !== "off" && this.phase !== "on", dec = this.pk?.dec ?? 1;
    const step = (k, label, end) => `<button type="button" data-pq-s="${k}" aria-label="${esc(T(label))}"${lock || end ? " disabled" : ""}>${k[1] === "+" ? KIT.sign("plus") : KIT.sign("minus")}</button>`;
    const deg = Number.isFinite(v) ? haNumber(h, v, Number.isInteger(v) ? 0 : dec, dec) : "--";
    let head = o ? `<div class="cln-n" role="group" aria-label="${esc(T("Temperature"))}">${step("t-", "Lower temperature", this.pk && v <= this.pk.min)}<p class="cln-c" aria-live="polite"><b class="t">${esc(deg)}°</b><small>${esc(T("Temperature"))}</small></p>${step("t+", "Higher temperature", this.pk && v >= this.pk.max)}</div>` : "";
    if (run) head += left == null ? `<div class="cln-n one"><p class="cln-c"><b class="w"><i class="cln-d"></i>${esc(T("Running"))}</b></p></div>`
      : `<div class="cln-n one"><p class="cln-c" role="timer"><b>${String(Math.floor(left / 60)).padStart(2, "0")}:${String(Math.floor(left % 60)).padStart(2, "0")}</b><small>${esc(T("Remaining"))}</small></p></div>`;
    else if (timed) head += `<div class="cln-n" role="group" aria-label="${esc(T("Duration"))}">${step("m-", "Fewer minutes", m <= 1)}<p class="cln-c" aria-live="polite"><b>${esc(haNumber(h, m, 0, 0))}</b><small>${esc(T("minutes"))}</small></p>${step("m+", "More minutes", m >= CLIMATE_MAX_MIN)}</div>`;
    this.write(q.querySelector("[data-pq-head]"), head);
    /* the point */
    const high = run ? (left == null ? null : left / 60) : timed ? m : null, cls = { flat: high == null, on: run, lock }, x = this.pk && Number.isFinite(v) ? Math.min(1, Math.max(0, (v - this.pk.min) / (this.pk.max - this.pk.min || 1))) : 0;
    for (const [k, val] of Object.entries(cls)) if (el.pk.classList.contains(k) !== val) el.pk.classList.toggle(k, val);
    const ghost = run && left != null && this.ran && this.ran * 60 > left + 20 ? this.ran : null;
    for (const [k, val] of [["--px", (x * 100).toFixed(2) + "%"], ["--py", high == null ? "50%" : (Math.min(1, high / CLIMATE_MAX_MIN) * 100).toFixed(2) + "%"], ["--pg", ghost ? ((ghost / CLIMATE_MAX_MIN) * 100).toFixed(2) + "%" : "-1"]]) if (el.pk.style.getPropertyValue(k) !== val) el.pk.style.setProperty(k, val);
    if (el.pk.classList.contains("fell") !== !!ghost) el.pk.classList.toggle("fell", !!ghost);
    /* Start or Stop */
    const wait = '<span class="cln-w" aria-hidden="true"></span>', stop = run || (starting && !!info.starting && !this.pqBusy), ask = this.frozen() || this.d.config().confirm.includes("climate");
    const face = stop ? KIT.sign("stop") + `<span>${esc(T("Stop"))}</span>` : starting ? wait + `<span>${esc(T("Starting"))}…</span>` : stopping ? wait + `<span>${esc(T("Stopping"))}…</span>` : KIT.sign("play") + `<span>${esc(T(ask ? "Start" : "Hold to start"))}</span>`;
    const state = starting && stop ? `<p class="cln-s">${wait}${esc(T("Starting"))}…</p>` : this.phase === "off" && o && !timed ? `<p class="cln-s">${esc(T("The car decides when it turns off"))}</p>` : "";
    this.write(q.querySelector("[data-pq-body]"), `${state}<button type="button" class="cln-go${stop || stopping ? " stop" : ""}" data-pq-go${this.phase === "off" && !ask ? " data-pq-hold" : ""}${!known || (!stop && lock) ? " disabled" : ""}>${face}</button>`);
    if (this.hold && !(this.hold.b.isConnected && this.phase === "off")) this.letGo();
    const later = root.querySelector("[data-pq-later]"), plan = later.querySelector("[data-pq-plan]");
    if (later.hidden !== !h?.companionRequest) later.hidden = !h?.companionRequest;
    const when = !this.pcInfo ? "" : !info.plans ? T("No schedules yet.") : !info.plansOn ? T("Scheduled preconditioning is off.") : info.next ? haFmt(h).dt(info.next * 1000) : T("No upcoming run.");
    this.write(plan, KIT.list([KIT.row({ icon: ico("cal"), tone: "info", title: T("Schedules"), sub: when, tag: "button", end: KIT.chev(), attrs: { "data-precondition": true, id: "pqplan" } })]));
    if (left != null || starting || stopping) { if (!this.pqTk) this.pqTk = setInterval(() => { const e = this.d.el(); if (!e || !e.vclim || !this.d.connected()) { clearInterval(this.pqTk); this.pqTk = null; return; } this.fetch(); this.quickSync(e.vclim); }, 1000); }
    else if (this.pqTk) { clearInterval(this.pqTk); this.pqTk = null; }
  }
  write(box, html) { if (box._html === html) return; box._html = html; UI.patch(box, html); }
}
