/* Climate. Stateless presentation (airflow graphic and its colour, the climate sheet frame, the interior seat layer, the
   seat/steering-wheel indicator) plus CompanionClimate: one instance per card owning the target-temperature draft, the
   temperature wheel (state, listeners, animation frame, timers) and the quick-preconditioning line and its request state.
   The card keeps the shared infrastructure: the confirm sheet (_askTemp/_needTempConfirm), the pending-command machinery
   (_pending, power button), _climateIsOn, seats (_opt/_spot) and sheet routing; it passes them in as explicit callbacks.
   Vehicle commands are sent only from a user action (wheel settle, step, Start/Stop): never on construction, render or reconnect. */
/* the airflow graphic is the same for every card: built once */
let CLIMATE_AIR_SVG = null;
function climateAirSvgBuild() {
  // middle vents: fan; side vents (dashboard slits): thin "natural" flow lines
  const R = [
    [[244, 170, 236, 195, 190, 218, 160, 233], [236, 172, 232, 200, 222, 232, 205, 250]],
    [[270, 170, 284, 198, 320, 216, 350, 233], [262, 172, 268, 205, 285, 235, 300, 250]],
  ];
  const f = (n) => n.toFixed(1), P = (p) => `M${f(p[0])} ${f(p[1])}C${f(p[2])} ${f(p[3])} ${f(p[4])} ${f(p[5])} ${f(p[6])} ${f(p[7])}`;
  const grad = (id, x0, y0, x1, y1) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(x0)}" y1="${f(y0)}" x2="${f(x1)}" y2="${f(y1)}"><stop offset="0" style="stop-color:var(--a0)" stop-opacity=".95"/><stop offset=".55" style="stop-color:var(--a1)" stop-opacity=".6"/><stop offset="1" style="stop-color:var(--a2)" stop-opacity="0"/></linearGradient>`;
  let defs = '<filter id="airb" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.2"/></filter><filter id="airb2" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation=".6"/></filter><filter id="airb3" x="-20%" y="-10%" width="140%" height="120%"><feGaussianBlur stdDeviation=".45"/></filter>', body = "";
  R.forEach(([A, B], r) => {
    const N = 9, x0 = (A[0] + B[0]) / 2, y0 = (A[1] + B[1]) / 2, x1 = (A[6] + B[6]) / 2, y1 = (A[7] + B[7]) / 2;
    defs += grad("ag" + r, x0, y0, x1, y1);
    const Br = `L${f(B[6])} ${f(B[7])}C${f(B[4])} ${f(B[5])} ${f(B[2])} ${f(B[3])} ${f(B[0])} ${f(B[1])}Z`;
    body += `<path class="bg" d="${P(A)}${Br}" fill="url(#ag${r})" filter="url(#airb)" style="--d:${(-r * 0.7).toFixed(1)}s"/>`;
    let st = "";
    for (let k = 0; k < N; k++) {
      const t = k / (N - 1), s = A.map((v, i) => v * (1 - t) + B[i] * t);
      const edge = k === 0 || k === N - 1, w = edge ? 1 : 1.4 + ((k * 7 + r) % 3) * 0.5;
      const dl = -(((k * 0.53 + r * 0.9) % 2.4)).toFixed(2), tt = (2.0 + ((k * 5 + r * 3) % 7) * 0.22).toFixed(2);
      st += `<path class="st" d="${P(s)}" pathLength="100" stroke="url(#ag${r})" stroke-width="${w}" style="--w:${(3.4 + ((k * 3 + r) % 5) * 0.4).toFixed(2)}s;--d:${dl}s;--t:${tt}s"/>`;
    }
    body += `<g filter="url(#airb2)">${st}</g>`;
  });
  // side slits: right x 438–464 (left is a mirror), flow toward the passengers
  // right slit: soft flow toward the passengers
  const W = [[0, 78, -6, -16, -22], [4, 92, 5, -10, -26], [8, 70, -4, -18, -16], [12, 100, 6, -6, -24], [16, 84, -5, -14, -28], [20, 96, 4, -9, -20], [24, 74, -3, -17, -23], [27, 88, 5, -8, -30]];
  const wisp = (p, k, side, w, da) => `<path class="st" d="${P(p)}" pathLength="100" stroke="url(#as${side})" stroke-width="${w}" stroke-dasharray="${da}" style="--w:${(3.2 + ((k * 3 + side) % 5) * 0.45).toFixed(2)}s;--d:${-(((k * 0.61 + side * 0.9) % 2.4)).toFixed(2)}s;--t:${(2.8 + ((k * 5 + side * 3) % 7) * 0.28).toFixed(2)}s"/>`;
  defs += grad("as0", 451, 123, 430, 215) + grad("as1", 80, 122, 12, 200);
  let st = "";
  W.forEach(([dx, L, a, b, c], k) => { const x = 438 + dx; st += wisp([x, 123, x + a, 123 + L * 0.3, x + b, 123 + L * 0.65, x + c, 123 + L], k, 0, (0.7 + (k % 3) * 0.2).toFixed(2), k % 2 ? "78 22" : "64 36"); });
  body += `<path class="bg" d="M438 123C436 150 424 175 412 200L440 200C450 175 464 150 465 123Z" fill="url(#as0)" filter="url(#airb)" style="opacity:.4"/><g filter="url(#airb3)">${st}</g>`;
  // left slit: the air comes out BEHIND the steering wheel (the wheel's interior is hidden with a mask) and flows outward/downward
  defs += '<mask id="wmask" maskUnits="userSpaceOnUse" x="0" y="0" width="510" height="285"><rect width="510" height="285" fill="#fff"/><ellipse cx="115" cy="137" rx="69" ry="63" fill="#000" filter="url(#airb3)"/></mask>';
  st = "";
  for (let k = 0; k < 9; k++) {
    const sx = 70 + k * 4, ex = 6 + ((k * 7) % 5) * 7, ey = 160 + ((k * 11) % 6) * 9, ph = (k % 3) * 4;
    st += wisp([sx, 121 + (k % 2), sx - 28, 123 + ph, ex + 24, ey - 48 - ph, ex, ey], k, 1, (0.7 + (k % 3) * 0.2).toFixed(2), k % 2 ? "78 22" : "62 38");
  }
  body += `<g mask="url(#wmask)"><path class="bg" d="M72 120C40 122 20 140 4 170L4 205C30 190 44 160 82 126Z" fill="url(#as1)" filter="url(#airb)" style="opacity:.45"/><g filter="url(#airb3)">${st}</g></g>`;
  return `<svg class="air" viewBox="0 0 510 285" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${defs}</defs>${body}</svg>`;
}
function climateAirSvg() { return CLIMATE_AIR_SVG || (CLIMATE_AIR_SVG = climateAirSvgBuild()); }
/* the colour limits are degrees C; a Fahrenheit home shows and sends degrees F */
function climateCelsius(v, unit) { return /F/i.test(unit || "") ? (v - 32) / 1.8 : v; }
// air colour by target temperature: < air_t1 blue, up to air_t2 yellow, above orange
function climateAirTone(svg, cfg, v) {
  if (!svg || !Number.isFinite(v)) return;
  const t1 = Number(cfg.air_t1) || 22, t2 = Number(cfg.air_t2) || 24;
  const hex2rgb = UI.hex2rgb;
  const base = v < t1 ? cfg.air_c1 : v <= t2 ? cfg.air_c2 : cfg.air_c3, rgb = hex2rgb(base, v < t1 ? "142,197,255" : v <= t2 ? "255,204,61" : "255,122,46").split(",").map(Number);
  const mix = (w) => `rgb(${rgb.map((x) => Math.round(x + (255 - x) * w)).join(",")})`, c = [mix(0.82), mix(0.4), mix(0)];
  c.forEach((x, i) => svg.style.setProperty("--a" + i, x));
}
function climateSheetMarkup(c) {
  return `<div class="dash" id="dash"><img class="b" alt="">${climateAirSvg()}<div class="dov" id="dov"></div></div>
    <div id="vtctl"></div>
    <div class="pk ${c.target_style === "bar" ? "bar" : ""}" id="pk"><div class="pt">Target</div>
      <div class="pbar"><div class="pbv"><span id="pkv">--</span><small id="pku">°C</small></div><div class="ptr"><input type="range" id="pkr" min="0" max="0" step="1" aria-label="Target"></div><div class="ptk" id="pktk"></div></div>
      <div class="pw"><div class="pp" id="pkp"></div><div class="pf l"></div><div class="pf r"></div><div class="pc"></div></div></div>
    <div class="pqx" id="pqx" hidden><span class="pqi" aria-hidden="true">${ico("precond")}</span><div class="pqs" data-pq-body></div></div>
    <div data-dep-entry></div>`;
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
   toast(msg, type), failToast(err), askTemp(v), needConfirm(), airTone(v). No other access to the card. */
class CompanionClimate {
  constructor(deps) {
    this.d = deps; this.gen = 0;
    this.tpend = undefined; this.tTimer = 0; this.tTimer2 = 0;
    this.pk = null; this.pkKey = null; this.pkIdx = -1; this.pkItems = null; this.pkRaf = 0; this.pkT = 0; this.pkUT = 0; this.pkPT = 0; this.pkUser = false; this.pkProg = false;
    this.pqT = null; this.pqD = null; this.pqBusy = false; this.pqTk = null; this.pqPoll = null; this.pqPollN = 0;
    this.pcInfo = null; this.pcBusy = false; this.pcAt = 0; this.pcRem = null;
  }
  /* timers, the interval and the animation frame end with the card; drafts (pqT/pqD) are kept for reconnect. Safe to repeat. */
  destroy() {
    this.gen++;
    clearInterval(this.pqTk); this.pqTk = null; clearTimeout(this.pqPoll); this.pqPoll = null;
    for (const t of ["pkT", "pkUT", "pkPT", "tTimer", "tTimer2"]) clearTimeout(this[t]);
    if (this.pkRaf) { cancelAnimationFrame(this.pkRaf); this.pkRaf = 0; }
  }
  /* the hero DOM was rebuilt: the wheel must be filled again */
  resetWheel() { this.pkKey = null; this.pkIdx = -1; }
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

  /* ── temperature wheel ── */
  wheelInit() {
    const el = this.d.el(), p = el.pkp, IW = 92, r = el.pkr;
    const user = () => { this.pkUser = true; clearTimeout(this.pkUT); this.pkUT = setTimeout(() => { this.pkUser = false; }, 2500); };
    r.addEventListener("input", () => {
      if (!this.pk) return;
      const i = Number(r.value); user(); this.pkIdx = i; this.wheelPaint(i);
      clearTimeout(this.pkT); this.pkT = setTimeout(() => this.wheelSettle(i), 350);
    });
    const idx = () => (this.pk ? Math.max(0, Math.min(this.pk.vals.length - 1, Math.round(p.scrollLeft / IW))) : 0);
    p.addEventListener("scroll", () => {
      if (!this.pk) return;
      this.wheelFrame();
      const i = idx();
      if (i !== this.pkIdx) { this.pkIdx = i; this.wheelPaint(i); }
      if (this.pkProg) return;
      clearTimeout(this.pkT);
      this.pkT = setTimeout(() => this.wheelSettle(i), 220);
    }, { passive: true });
    ["pointerdown", "touchstart", "wheel"].forEach((ev) => p.addEventListener(ev, user, { passive: true }));
    p.addEventListener("wheel", (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); p.scrollBy({ left: Math.sign(e.deltaY) * IW, behavior: "smooth" }); } }, { passive: false });
    UI.drag(p, { th: 4, start: (e) => { p.style.scrollSnapType = "none"; p.setPointerCapture(e.pointerId); }, end: () => { p.style.scrollSnapType = ""; p.scrollTo({ left: idx() * IW, behavior: "smooth" }); } });
    p.addEventListener("click", (e) => {
      const n = e.target.closest(".pn"); if (!n) return;
      user(); this.pkProg = false; p.scrollTo({ left: Number(n.dataset.i) * IW, behavior: "smooth" });
    });
  }
  wheelFrame() {
    if (this.pkRaf || !this.pkItems) return;
    this.pkRaf = requestAnimationFrame(() => {
      this.pkRaf = 0;
      const p = this.d.el().pkp, x = p.scrollLeft / 92;
      this.pkItems.forEach((n0, k) => {
        const n = n0.firstChild, f = k - x, a = Math.abs(f); if (a > 3.2) { n.style.transform = "none"; n.style.opacity = "0"; return; } /* the transform goes on the inner span: the snap points (.pn) stay still */
        n.style.transform = `perspective(260px) rotateY(${(-f * 36).toFixed(1)}deg) scale(${Math.max(0.62, 1 - a * 0.14).toFixed(3)})`;
        n.style.opacity = String(Math.max(0, 1 - Math.max(0, a - 1.2) * 0.5).toFixed(2));
      });
    });
  }
  wheelSetup(o) {
    const el = this.d.el(), a = o.attributes || {}, min = Number(a.min ?? 16), max = Number(a.max ?? 32), step = Number(a.step || 0.5), key = `${min}|${max}|${step}|${haNumberLocale(this.d.hass())}`; /* a changed number format writes the wheel again */
    if (this.pkKey === key) return;
    el.pk.querySelector("#pku").textContent = this.d.hass()?.config?.unit_system?.temperature || "°C";
    const dec = (String(step).split(".")[1] || "").length, vals = [];
    for (let x = min; x <= max + step / 100; x += step) vals.push(Number(x.toFixed(dec)));
    this.pk = { vals, dec }; this.pkKey = key; this.pkIdx = -1;
    el.pkp.innerHTML = vals.map((x, i) => `<div class="pn" data-i="${i}"><span>${esc(haNumber(this.d.hass(), x, dec, dec))}</span></div>`).join("");
    this.pkItems = [...el.pkp.children]; this.wheelFrame();
    el.pkr.max = String(vals.length - 1);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((q) => vals[Math.round(q * (vals.length - 1))]);
    el.pktk.innerHTML = ticks.map((x) => `<span>${Math.round(x)}°</span>`).join("");
  }
  wheelPaint(i) {
    const el = this.d.el(), { vals, dec } = this.pk;
    this.pkItems.forEach((n, k) => { n.classList.toggle("act2", k === i); n.classList.toggle("near", Math.abs(k - i) === 1); });
    this.d.airTone(vals[i]);
    el.pkv.textContent = haNumber(this.d.hass(), vals[i], dec, dec); el.pkr.value = String(i);
    el.pkr.style.setProperty("--pf", `${(i / Math.max(1, vals.length - 1)) * 100}%`);
    const at = climateCelsius(vals[i], this.d.hass()?.config?.unit_system?.temperature);
    el.pk.classList.toggle("cold", at <= 20); el.pk.classList.toggle("hot", at >= 26);
  }
  wheelScroll(i, smooth) {
    this.pkProg = true; this.d.el().pkp.scrollTo({ left: i * 92, behavior: smooth ? "smooth" : "auto" });
    clearTimeout(this.pkPT); this.pkPT = setTimeout(() => { this.pkProg = false; }, smooth ? 450 : 150);
  }
  wheelSettle(i) {
    this.pkUser = false;
    const o = this.target(); if (!o || !this.pk) return;
    const v = this.pk.vals[i], cur = parseFloat(o.state);
    if (Number.isFinite(cur) && Math.abs(cur - v) < 0.001) return;
    if (this.d.needConfirm()) { this.tpend = v; return this.d.askTemp(v); }
    return this.applyTemp(v);
  }
  /* climate view render: fill the wheel and follow the entity unless the user is turning it */
  wheelSync(o) {
    this.wheelSetup(o);
    const val = this.tpend ?? parseFloat(o.state);
    if (Number.isFinite(val) && !this.pkUser && this.pk) {
      let best = 0, bd = Infinity; this.pk.vals.forEach((x, i) => { const dd = Math.abs(x - val); if (dd < bd) { bd = dd; best = i; } });
      if (best !== this.pkIdx) { this.pkIdx = best; this.wheelPaint(best); this.wheelScroll(best, false); }
    }
  }

  /* ── preconditioning state (card button) and the quick line in the climate view ──
     Light polling (60 s; 15 s while a Companion session is active; 5 s while running or starting); never in previews, while hidden or detached. */
  fetch(force) {
    const h = this.d.hass();
    if (!h || !h.companionRequest || this.d.preview().companion || this.pcBusy || document.hidden || !this.d.connected()) return;
    const every = this.pcInfo && (this.pcInfo.running || this.pcInfo.starting) ? 5000 : this.pcInfo && this.pcInfo.active ? 15000 : 60000;
    if (!force && Date.now() - (this.pcAt || 0) < every) return;
    this.pcBusy = true; this.pcAt = Date.now();
    const gen = this.gen;
    h.companionRequest("precondition_get").then((r) => {
      if (gen !== this.gen) { this.pcAt = 0; return; } /* the card was detached meanwhile: drop the late answer, ask again on the next render */
      const st = r.state || {}, cfg = r.config || {};
      const info = { active: st.owner === "companion" && !!st.session_start && !!(r.climate && r.climate.on), scheduled: !!cfg.scheduling_enabled && (cfg.schedules || []).some((x) => x.enabled), running: st.status === "ACTIVE" || !!(r.climate && r.climate.on), starting: ["START_REQUESTED", "STARTING", "VERIFYING_START", "RETRYING_START"].includes(st.status), stopping: !!st.status && st.status !== "IDLE" && st.status !== "ACTIVE" && /STOP/.test(st.status), hasEnd: st.owner === "companion" && !!st.session_start && r.estimated_remaining != null };
      this.pcRem = { rem: r.estimated_remaining, at: Date.now() };
      const el = this.d.el(), changed = JSON.stringify(info) !== JSON.stringify(this.pcInfo || {}); if (!changed && el && el.vclim) this.quickSync(el.vclim);
      this.pcInfo = info; if (changed) this.d.force();
    }).catch(() => {}).finally(() => { this.pcBusy = false; });
  }
  /* quick-line taps: temperature, duration, back, Start/Stop */
  quickTap(q) {
    if (q.dataset.pqT) this.pqT = Number(q.dataset.pqT);
    else if (q.dataset.pqD) this.pqD = Number(q.dataset.pqD);
    else if (q.hasAttribute("data-pq-back")) { if (this.pqD) this.pqD = null; else this.pqT = null; }
    else return this.quickGo();
    this.quickSync(this.d.el().vclim);
  }
  /* One-line quick preconditioning: temperature (Cool / Comfort / Warm), duration, Start (Stop while a Companion session runs) */
  quickSync(root) {
    const q = root.querySelector("#pqx"); if (!q) return;
    const h = this.d.hass(), ok = !!(h && h.companionRequest); q.hidden = !ok; if (!ok) return;
    const t = this.pqT, d = this.pqD, info = this.pcInfo || {}, busy = !!this.pqBusy || !!info.starting, run = !!info.running && !busy;
    const left = run && info.hasEnd && this.pcRem && this.pcRem.rem != null ? Math.max(0, this.pcRem.rem - (Date.now() - this.pcRem.at) / 1000) : null;
    const mmss = left == null ? "" : String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(Math.floor(left % 60)).padStart(2, "0");
    const nm = { 18: "Cool", 21: "Comfort", 24: "Warm" }, name = t ? T(nm[t] || "") + " " + t + "°" : "";
    let html;
    if (busy) html = `<span class="pqm"><span class="sp"></span>${esc(T("Starting"))}…</span>`;
    else if (info.stopping) html = `<span class="pqm"><span class="sp"></span>${esc(T("Stopping"))}…</span>`;
    else if (!run && this.d.isOn()) html = `<span class="pqm">${esc(T("Running"))}</span>`; /* climate is on but not started by Companion: nothing to stop here */
    else if (run) html = `<span class="pqm">${esc(T("Running"))}${mmss ? " · <b>" + mmss + "</b>" : ""}</span><button type="button" class="pqg stop" data-pq-go aria-label="${esc(T("Stop preconditioning"))}">${esc(T("Stop"))}</button>`;
    else if (!t) html = [18, 21, 24].map((v) => `<button type="button" data-pq-t="${v}" aria-label="${esc(T("Preconditioning"))}: ${esc(T(nm[v]))} ${v}°">${esc(T(nm[v]))} ${v}°</button>`).join("");
    else if (!d) html = `<button type="button" class="pqc" data-pq-back aria-label="${esc(T("Change"))}">${esc(name)} <i>✕</i></button>` + [5, 10, 15].map((v) => `<button type="button" data-pq-d="${v}">${v} ${esc(T("min"))}</button>`).join("");
    else html = `<button type="button" class="pqc" data-pq-back aria-label="${esc(T("Change"))}">${esc(name)} · ${d} ${esc(T("min"))} <i>✕</i></button><button type="button" class="pqg" data-pq-go aria-label="${esc(T("Start preconditioning"))}">${esc(T("Start"))}</button>`;
    const body = q.querySelector("[data-pq-body]");
    if (body && body.dataset.h !== html) { body.dataset.h = html; body.innerHTML = html; }
    if ((run && left != null) || busy) { if (!this.pqTk) this.pqTk = setInterval(() => { const e = this.d.el(); if (!e || !e.vclim || !this.d.connected()) { clearInterval(this.pqTk); this.pqTk = null; return; } this.quickSync(e.vclim); }, 1000); }
    else if (this.pqTk) { clearInterval(this.pqTk); this.pqTk = null; }
  }
  async quickGo() {
    const h = this.d.hass(); if (this.pqBusy || !h || !h.companionRequest) return;
    const stop = !!(this.pcInfo && this.pcInfo.running), pv = this.d.preview();
    if (pv.companion && pv.mode !== "live") return; /* previews never send commands */
    this.pqBusy = true; this.quickSync(this.d.el().vclim);
    try {
      await h.companionRequest(stop ? "precondition_stop" : "precondition_start", stop ? {} : { temperature: this.pqT ?? 21, duration: this.pqD ?? 10 }); if (!stop) { this.pqT = null; this.pqD = null; }
      this.d.toast(T(stop ? "Stop preconditioning" : "Start preconditioning"), "ok");
    } catch (e) { this.d.toast(tError(e && e.message) || T("Not confirmed by the vehicle"), "error"); }
    this.pqBusy = false; this.pqPollN = 0;
    const poll = () => { this.pqPoll = null; if (!this.d.connected() || this.pqPollN++ > 12) return; this.pcAt = 0; this.fetch(true); const e = this.d.el(); if (e && e.vclim) this.quickSync(e.vclim); this.pqPoll = setTimeout(poll, 2500); };
    clearTimeout(this.pqPoll); poll();
  }
}
