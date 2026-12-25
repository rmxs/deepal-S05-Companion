/* Shared preconditioning controls: the cabin temperature ring with its − and +, the usual temperatures, the duration and the
 * car's seat and steering-wheel choices. One look and one live behaviour for the manual Start panel
 * (companion-precondition.js, quick mode), the Control Center schedule editor and the Comfort defaults editor. Each caller
 * keeps its own state, its own data attributes and its own save or command path: these helpers only draw the controls and
 * update them in place. Shapes and colours come from the shared design kit (source/ui/design-kit.js).
 *
 * Nothing that has the finger or the focus is redrawn: paintClimate() changes the ring, the number and the chosen button of
 * the same elements, so a − or + can be held down and the arrow keys can travel the whole range. */
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KIT = () => window.__DEEPAL_COMPANION_UI.kit;

export const TEMP_MIN = 18, TEMP_MAX = 32, TEMP_STEP = 0.5;
/* one established scale everywhere: cool up to 19 °C, comfortable up to 22.5 °C, warm above */
export const toneOf = t => Number(t) <= 19 ? "cool" : Number(t) <= 22.5 ? "neutral" : "warm";
const WORD = { cool: "Cool", neutral: "Comfort", warm: "Warm" };
const TEMPERATURES = [[18, "Cool"], [21, "Comfort"], [24, "Warm"]], MINUTES = [5, 10, 15];
const minutes = (o, v) => o.t("{0} min").replace("{0}", o.n(v, 0));
/* A value after one step (or as chosen), inside the limits of the car: half degrees from 18 to 32, whole minutes from 1. */
export function climateStep(field, value, delta = 0, max = 15) {
  const next = Number(value) + Number(delta);
  return field === "duration" ? Math.min(max, Math.max(1, Math.round(next))) : Math.min(TEMP_MAX, Math.max(TEMP_MIN, Math.round(next * 2) / 2));
}
const ringOf = (v, o) => ({ n: 60, from: 0, to: KIT().heatPart(v), at: KIT().heat, tone: "climate", size: o.size, top: o.top, value: o.n(v, o.short && Number.isInteger(v) ? 0 : 1), unit: "°C", sub: o.sub || o.t(WORD[toneOf(v)]) });

/* The temperature ring. o: { t, n(value, digits), temperature, top (line above), sub (line below, else the word for the
   temperature), short (no ",0"), size, disabled, tempAttr: attributes of the range input, stepAttr(delta) -> attributes of
   the − and + buttons, label }. The range input is there for the keyboard and for screen readers. */
export function temperatureRing(o) {
  const kit = KIT(), v = Number(o.temperature), dis = !!o.disabled, pm = (name, label, delta) => kit.pm(name, o.t(label), { ...o.stepAttr(delta), "data-hold": true, disabled: dis });
  return '<div class="dk-step se-temp" data-tone="' + toneOf(v) + '"' + kit.attrs({ "data-short": !!o.short, "data-top": o.top || null, "data-sub": o.sub || null }) + '>' + pm("minus", "Cooler", -TEMP_STEP) + kit.ring(ringOf(v, o))
    + '<input class="dk-sr" type="range" min="' + TEMP_MIN + '" max="' + TEMP_MAX + '" step="' + TEMP_STEP + '" value="' + v + '"' + kit.attrs({ ...o.tempAttr, "data-pcc": "temperature", "aria-label": o.t(o.label || "Cabin temperature"), "aria-valuetext": o.n(v, 1) + " °C", disabled: dis }) + '>'
    + pm("plus", "Warmer", TEMP_STEP) + '</div>';
}
/* The usual temperatures. attr(value) -> attributes of each button. */
export function temperatureChoice(o) {
  return KIT().seg({ label: o.t("Cabin temperature"), value: Number(o.temperature), disabled: !!o.disabled, cls: "se-tset",
    items: TEMPERATURES.map(([v, word]) => [v, o.t(word) + " " + o.n(v, 0) + "°", "", { ...o.attr(v), "data-pcc-preset": "temperature" }]) });
}
/* The usual durations up to the car's longest one. A stored duration in between (12 minutes) stays a choice of its own. */
export function durationChoice(o) {
  const max = Math.max(1, Number(o.max) || 15), v = Number(o.duration);
  const list = [...new Set([...MINUTES.filter(m => m < max), max, ...(o.keep || []).map(Number), v])].filter(m => Number.isFinite(m) && m >= 1).sort((a, b) => a - b);
  return KIT().seg({ label: o.t(o.label || "Duration"), value: v, disabled: !!o.disabled, cls: "se-dset", items: list.map(m => [m, minutes(o, m), "", { ...o.attr(m), "data-pcc-preset": "duration" }]) });
}
/* Any whole number of minutes. attr(delta) -> attributes of the two buttons. */
export function minuteStepper(o) {
  const kit = KIT(), pm = (name, label, delta) => kit.pm(name, o.t(label), { ...o.attr(delta), "data-hold": true, disabled: !!o.disabled });
  return '<div class="dk-exact" role="group" aria-label="' + esc(o.t(o.label || "Duration")) + '">' + pm("minus", "One minute less", -1) + '<b data-pcc-val="duration" aria-live="polite">' + esc(minutes(o, Number(o.duration))) + '</b>' + pm("plus", "One minute more", 1) + '</div>';
}

/* Shows a new temperature or duration on the controls inside "scope", without replacing one of them. */
export function paintClimate(scope, field, v, { t = s => s, n = (x, d) => Number(x).toFixed(d) } = {}) {
  if (!scope) return;
  if (field === "temperature") {
    const box = scope.querySelector(".se-temp"), input = box?.querySelector('[data-pcc="temperature"]');
    if (box) {
      box.dataset.tone = toneOf(v);
      KIT().paint(box.querySelector(".dk-ring"), ringOf(v, { t, n, short: box.dataset.short !== undefined, top: box.dataset.top, sub: box.dataset.sub }));
      if (Number(input.value) !== v) input.value = String(v);
      input.setAttribute("aria-valuetext", n(v, 1) + " °C");
    }
  } else scope.querySelectorAll('[data-pcc-val="duration"]').forEach(out => { out.textContent = minutes({ t, n }, v); });
  scope.querySelectorAll('[data-pcc-preset="' + field + '"]').forEach(b => b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.v) - v) < 0.05)));
}

/* Press and hold on a − or +: the same tap again and again until the finger lifts. Only buttons with data-hold; the tap that
   the browser itself reports after a hold is not counted once more. Returns the function that removes it. */
export function bindHold(root) {
  let wait = 0, beat = 0, button = null, held = false;
  const stop = () => { clearTimeout(wait); clearInterval(beat); button = null; for (const type of ["pointerup", "pointercancel", "blur"]) window.removeEventListener(type, end, true); };
  const end = () => { stop(); setTimeout(() => { held = false; }, 60); };
  const down = event => {
    stop(); held = false;
    const target = event.target.closest?.("[data-hold]"); if (!target || target.disabled || event.button > 0) return;
    button = target;
    for (const type of ["pointerup", "pointercancel", "blur"]) window.addEventListener(type, end, true);
    wait = setTimeout(() => { held = true; beat = setInterval(() => { if (button?.isConnected && !button.disabled) button.click(); else stop(); }, 110); }, 450);
  };
  const click = event => { if (held && event.isTrusted && event.target.closest?.("[data-hold]")) { held = false; event.preventDefault(); event.stopImmediatePropagation(); } };
  root.addEventListener("pointerdown", down, true); root.addEventListener("click", click, true);
  return () => { stop(); root.removeEventListener("pointerdown", down, true); root.removeEventListener("click", click, true); };
}

/* Seats and steering wheel: one tap steps a level (off, 1, 2, 3, off); heating warm, ventilation cool.
   o: { options (the car's comfort_options), comfort (the stored values: "heat2", "vent1", "on"), attr(key) -> attribute
        string, t, glyph(name) -> svg, disabled } */
export function comfortControls(o) {
  const options = o.options; if (!options) return "";
  const t = o.t || (s => s), c = o.comfort || {}, dis = o.disabled ? " disabled" : "";
  const has = key => options[key] && (options[key].heat || options[key].vent);
  if (!options.steering_wheel && !has("driver_seat") && !has("passenger_seat")) return "";
  const level = (area, kind, max) => { const cur = String(c[area] || ""); return cur.startsWith(kind) ? Math.min(Number(cur.slice(kind.length)) || 0, max) : 0; };
  const name = (area, kind, lv) => t(kind ? (area === "driver_seat" ? "Driver seat " : "Passenger seat ") + (kind === "heat" ? "heating" : "ventilation") : "Steering wheel heating") + (lv ? " · " + lv : "");
  const btn = (area, kind) => {
    const max = kind ? Number(options[area][kind]) || 3 : 0, lv = kind ? level(area, kind, max) : 0, on = kind ? lv > 0 : c[area] === "on";
    const dots = kind ? '<span class="cmf-lv">' + Array.from({ length: Math.min(3, max) }, (_, i) => '<i' + (i < lv ? ' class="f"' : '') + '></i>').join("") + '</span>' : "";
    return '<button type="button" class="cmf ' + (kind === "vent" ? "cool" : "hot") + '" ' + o.attr(area + (kind ? ":" + kind : "")) + ' aria-pressed="' + on + '" aria-label="' + esc(name(area, kind, lv)) + '" title="' + esc(name(area, kind, lv)) + '"' + dis + '>' + o.glyph(kind === "vent" ? "seatvent" : kind === "heat" ? "seatheat" : "steering") + dots + '</button>';
  };
  const group = (area, label) => has(area) ? '<div class="cmf-g"><span>' + esc(t(label)) + '</span><div>' + (options[area].heat ? btn(area, "heat") : "") + (options[area].vent ? btn(area, "vent") : "") + '</div></div>' : '<div></div>';
  return '<div class="cmf-row">' + group("driver_seat", "Driver") + (options.steering_wheel ? '<div class="cmf-g mid"><span>' + esc(t("Steering wheel")) + '</span><div>' + btn("steering_wheel", "") + '</div></div>' : '<div></div>') + group("passenger_seat", "Passenger") + '</div>';
}
const seatKinds = (options, area) => ["heat", "vent"].filter(kind => Number(options?.[area]?.[kind]) > 0);
/* What is chosen, in a few words: the parts that will run, or that none will. */
export function comfortSummary(options, comfort, t = s => s) {
  const c = comfort || {}, on = [];
  for (const [area, label] of [["driver_seat", "Driver"], ["passenger_seat", "Passenger"]]) if (seatKinds(options, area).some(kind => new RegExp("^" + kind + "[1-9]").test(String(c[area] || "")))) on.push(t(label));
  if (options?.steering_wheel && c.steering_wheel === "on") on.push(t("Steering wheel"));
  return on.length ? on.join(", ") : t("All off");
}
/* The steering wheel of the car, the drawing that the card has in source/ui/icons.js (steering). */
export const WHEEL = '<path style="fill:currentColor;stroke:none" fill-rule="evenodd" d="M12 1.83C18.13 1.83 22.95 6.75 22.95 12.7C22.95 15 22.13 17.38 21.13 18.75C19.88 20.5 18.5 21.5 17 21.9C15.5 22.2 13.75 22.2 12 22.2C10.25 22.2 8.5 22.2 7 21.9C5.5 21.5 4.13 20.5 2.88 18.75C1.88 17.38 1.05 15 1.05 12.7C1.05 6.75 5.88 1.83 12 1.83ZM12 3.6C8.88 3.6 6.25 5 4.65 7.25C4.3 8.25 4 8.75 3.5 9.4C2.98 10.13 3.25 10.63 4.25 10.48C6.25 9.9 8.25 9.48 9.88 9.3L14.13 9.3C15.75 9.48 17.75 9.9 19.75 10.48C20.75 10.63 21.03 10.13 20.5 9.4C20 8.75 19.7 8.25 19.35 7.25C17.75 5 15.13 3.6 12 3.6ZM3.8 16.55C3.7 16 4.05 15.83 4.6 16L9.1 17.48L9.5 20.43C8.25 20.38 7.38 20.25 6.63 19.83C5.38 19 4.25 17.88 3.8 16.55ZM20.2 16.55C20.3 16 19.95 15.83 19.4 16L14.9 17.48L14.5 20.43C15.75 20.38 16.63 20.25 17.38 19.83C18.63 19 19.75 17.88 20.2 16.55ZM3.15 13C3.15 12.25 3.3 11.85 3.75 11.7C5 11.3 6.5 10.95 7.8 10.73C7.05 11.5 6.85 12.5 6.85 13.38C6.85 14.4 7.15 15.3 7.83 16.02L3.85 14.78C3.35 14.6 3.15 14.13 3.15 13ZM20.85 13C20.85 12.25 20.7 11.85 20.25 11.7C19 11.3 17.5 10.95 16.2 10.73C16.95 11.5 17.15 12.5 17.15 13.38C17.15 14.4 16.85 15.3 16.18 16.02L20.15 14.78C20.65 14.6 20.85 14.13 20.85 13ZM9.88 10.35L14.13 10.35C15.5 10.75 16.1 12 16.1 13.38C16.1 14.88 15.45 15.95 14.4 16.65L9.6 16.65C8.55 15.95 7.9 14.88 7.9 13.38C7.9 12 8.5 10.75 9.88 10.35ZM10.2 17.7L13.8 17.7L13.43 20.43L10.58 20.43Z"/>';
const WHEEL_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + WHEEL + '</svg>';
/* The same choices as one line each: a seat opens its levels, the wheel is a switch. o: { options, comfort, t, n, icon,
   open (the area whose levels are shown), foldAttr(area), levelAttr(area, kind) -> attributes, wheel: the switch, disabled } */
export function comfortRows(o) {
  const kit = KIT(), t = o.t, c = o.comfort || {}, rows = [], word = { heat: "Heating", vent: "Ventilation" };
  for (const [area, label] of [["driver_seat", "Driver seat"], ["passenger_seat", "Passenger seat"]]) {
    const kinds = seatKinds(o.options, area); if (!kinds.length) continue;
    const cur = String(c[area] || ""), level = kind => cur.startsWith(kind) ? Math.min(Number(cur.slice(kind.length)) || 0, Number(o.options[area][kind])) : 0, on = kinds.find(kind => level(kind) > 0), open = o.open === area;
    rows.push(kit.row({ icon: o.icon("mdi:car-seat-heater"), title: t(label), tag: "button", attrs: { ...o.foldAttr(area), "aria-expanded": String(open) }, end: kit.value(on ? t(word[on]) + " " + o.n(level(on), 0) : t("Switched off"), { chev: true, strong: !!on }) }));
    if (open) rows.push('<div class="dk-fold">' + kinds.map(kind => kit.label(t(word[kind])) + kit.seg({ label: t(label) + ", " + t(word[kind]), value: level(kind), disabled: !!o.disabled, items: Array.from({ length: Number(o.options[area][kind]) + 1 }, (_, i) => [i, o.n(i, 0), "", o.levelAttr(area, kind)]) })).join("") + '</div>');
  }
  if (o.options?.steering_wheel) rows.push(kit.row({ icon: WHEEL_ICON, title: t("Steering wheel"), end: o.wheel }));
  return rows.length ? kit.list(rows) : "";
}

/* ---- Intelligent Climate ------------------------------------------------------------------------------------------
 * An optional condition on a schedule: start only when the cabin needs it. The BACKEND decides (preconditioning.py,
 * decide_intelligent); decideIntelligent() below is the same rule for the live preview, and tests/intelligent_cases.json
 * is checked against both. Limits mirror the vehicle's climate entity (18-32 °C in 0.5 steps) and the backend ranges. */
export const INTEL = { target: [18, 32], threshold: [5, 40], step: 0.5 };
export const INTEL_DEFAULT = { enabled: false, strategy: "auto", target: 22, heat_below: 18, cool_above: 26 };
const num = v => typeof v === "number" && Number.isFinite(v);
/* status: "ok" | "unavailable" | "stale" (the backend's own verdict on the reading). */
export function decideIntelligent(cfg, cabin, status = "ok") {
  const { heat_below: heat, cool_above: cool, strategy } = cfg;
  if (status === "stale") return { activate: false, mode: null, reason: "temperature_stale" };
  if (status !== "ok" || !num(cabin)) return { activate: false, mode: null, reason: "temperature_unavailable" };
  if ((strategy === "auto" || strategy === "heat") && cabin < heat) return { activate: true, mode: "heat", reason: "heating_needed" };
  if ((strategy === "auto" || strategy === "cool") && cabin > cool) return { activate: true, mode: "cool", reason: "cooling_needed" };
  return { activate: false, mode: null, reason: { auto: "within_comfort_interval", heat: "heating_not_needed", cool: "cooling_not_needed" }[strategy] };
}
/* The starting values of a newly configured schedule: the Comfort Defaults temperature, kept inside the comfort interval. */
export function intelligentStart(defaultTemperature) {
  const t = Number(defaultTemperature), base = { ...INTEL_DEFAULT };
  if (Number.isFinite(t)) base.target = Math.min(base.cool_above, Math.max(base.heat_below, Math.round(Math.min(INTEL.target[1], Math.max(INTEL.target[0], t)) * 2) / 2));
  return base;
}
/* The same cross rules as the backend (an enabled configuration); returns the English message to translate, or "". */
export function intelligentProblem(cfg) {
  if (!cfg || !cfg.enabled) return "";
  const { heat_below: heat, cool_above: cool, target } = cfg;
  if (cfg.strategy === "auto") {
    if (heat >= cool) return "The heating threshold must be lower than the cooling threshold";
    if (target < heat || target > cool) return "The cabin target must lie between the heating and cooling thresholds";
  } else if (cfg.strategy === "heat" && target < heat) return "The cabin target must be at or above the heating threshold";
  else if (cfg.strategy === "cool" && target > cool) return "The cabin target must be at or below the cooling threshold";
  return "";
}
/* The limits the canonical validation (preconditioning.py, validate_intelligent) puts on one field given the others. The
   dragged field is clamped; no other temperature is ever changed to make a combination valid. */
export function intelligentLimits(cfg) {
  const [lo, hi] = INTEL.threshold, s = INTEL.step, auto = cfg.strategy === "auto", target = Number(cfg.target);
  return {
    heat: [lo, auto ? Math.min(Number(cfg.cool_above) - s, target) : target],
    cool: [auto ? Math.max(Number(cfg.heat_below) + s, target) : target, hi],
  };
}
/* The interval the cabin target may take: between the thresholds that apply, inside the vehicle's own 18-32 range. */
export function intelligentTargetLimits(cfg) {
  const [lo, hi] = INTEL.target, strategy = cfg.strategy;
  const from = strategy === "cool" ? lo : Math.max(lo, Number(cfg.heat_below)), to = strategy === "heat" ? hi : Math.min(hi, Number(cfg.cool_above));
  return from <= to ? [from, to] : [lo, hi];
}
/* One field set to a value: snapped to 0.5, kept inside its limits. Returns the same object when nothing changed. */
export function intelligentSet(cfg, field, value) {
  const [lo, top] = field === "target" ? intelligentTargetLimits(cfg) : field === "heat_below" ? intelligentLimits(cfg).heat : intelligentLimits(cfg).cool;
  const next = Math.min(Math.max(lo, top), Math.max(lo, Math.round(Number(value) * 2) / 2));
  return next === cfg[field] ? cfg : { ...cfg, [field]: next };
}
/* One step of a field, kept in range and in 0.5 steps. */
export function intelligentStep(cfg, field, delta) { return intelligentSet(cfg, field, Number(cfg[field]) + delta); }

/* What the schedule would do if it ran now: [icon, title, detail, tone]. {0} is the cabin reading, {1} the target. A reading
   that is not current never shows a heating or cooling decision; an outdated one already says that it will be refreshed. */
const PREVIEW = {
  heating_needed: ["mdi:fire", "Heating needed", "{0} → {1}", "heat"],
  cooling_needed: ["mdi:snowflake", "Cooling needed", "{0} → {1}", "cool"],
  within_comfort_interval: ["mdi:check-circle-outline", "No activation needed", "{0} · Within selected range", "ok"],
  heating_not_needed: ["mdi:check-circle-outline", "No activation needed", "{0} · Outside the activation range", "ok"],
  cooling_not_needed: ["mdi:check-circle-outline", "No activation needed", "{0} · Outside the activation range", "ok"],
  temperature_unavailable: ["mdi:thermometer-off", "Temperature unavailable", "The schedule will be skipped if a fresh temperature reading cannot be obtained.", "neutral"],
  temperature_stale: ["mdi:thermometer-alert", "Temperature outdated", "Vehicle data will be refreshed at scheduled start.", "neutral"],
};

/* The decision surface. cabin: { temperature, status } from the backend snapshot. cfg null = a standard schedule. */
export function intelligentPreview(o) {
  const t = o.t || (s => s), n = o.n || ((v, d) => Number(v).toFixed(d)), icon = o.icon || (() => "");
  const cab = o.cabin || {}, deg = v => n(v, Number.isInteger(v) ? 0 : 1) + "°C";
  if (!o.cfg || !o.cfg.enabled) return '<div class="ic-prev" data-tone="plain" role="status"><div class="ic-dec"><span class="ic-di">' + icon("mdi:calendar-check-outline") + '</span><span><strong>' + esc(t("Standard schedule")) + '</strong><small>' + esc(t("Uses your existing comfort preset.")) + '</small></span></div></div>';
  const spec = PREVIEW[decideIntelligent(o.cfg, cab.temperature, cab.status || "unavailable").reason], current = cab.status === "ok";
  const detail = t(spec[2]).replace("{0}", num(cab.temperature) ? deg(cab.temperature) : "—").replace("{1}", deg(Number(o.cfg.target)));
  const fresh = current ? '<p class="ic-note" data-fresh="1">' + icon("mdi:thermometer-check") + '<span>' + esc(t("Cabin temperature is up to date.")) + '</span></p>' : "";
  return '<div class="ic-prev" data-tone="' + spec[3] + '" role="status"><div class="ic-dec"><span class="ic-di">' + icon(spec[0]) + '</span><span><strong>' + esc(t(spec[1])) + '</strong><small>' + esc(detail) + '</small></span></div>'
    + fresh + (cab.status === "stale" ? "" : '<p class="ic-note">' + icon("mdi:refresh") + '<span>' + esc(t("Vehicle data will refresh at scheduled start if outdated.")) + '</span></p>') + '</div>';
}

/* The activation temperature range: ONE control, three regions (heating, no activation, cooling) and a handle for each end.
   The heating handle sits just left of its temperature and the cooling handle just right of theirs, so even a gap of one step
   can never make them overlap. A legacy Heat-only or Cool-only schedule shows only its own handle and region.
   o: { t, n, icon, cfg, cabin: { temperature, status }, disabled } */
export function intelligentRange(o) {
  const t = o.t || (s => s), n = o.n || ((v, d) => Number(v).toFixed(d)), cfg = o.cfg, dis = o.disabled, deg = v => n(v, Number.isInteger(v) ? 0 : 1);
  const heat = cfg.strategy !== "cool", cool = cfg.strategy !== "heat";
  const thumb = (field, label, on) => on ? '<span class="ir-th" data-ir-th="' + field + '" role="slider" tabindex="' + (dis ? -1 : 0) + '" aria-orientation="horizontal" aria-label="' + esc(t(label)) + '"' + (dis ? ' aria-disabled="true"' : '') + '></span>' : "";
  const val = (field, on) => on ? '<b class="ir-v" data-ir-v="' + field + '"></b>' : "";
  const mark = num(o.cabin?.temperature) && o.cabin.status === "ok" ? '<span class="ir-cab" aria-hidden="true"><i></i><small>' + esc(t("{0}° now").replace("{0}", deg(o.cabin.temperature))) + '</small></span>' : "";
  const box = '<div class="ir-box">' + val("heat_below", heat) + val("cool_above", cool) + '<div class="ir-track"></div>' + mark + thumb("heat_below", "Heat below", heat) + thumb("cool_above", "Cool above", cool) + '</div>';
  const icon = o.icon || (() => ""), row = (field, label, ic, on) => on ? '<div class="ir-row ' + (field === "heat_below" ? "h" : "k") + '"><span class="ir-ri">' + icon(ic) + '</span><span class="ir-rl">' + esc(t(label)) + '</span><b data-ir-val="' + field + '"></b></div>' : "";
  const rows = '<div class="ir-rows">' + row("heat_below", "Heat below", "mdi:white-balance-sunny", heat) + row("cool_above", "Cool above", "mdi:snowflake", cool) + '</div>';
  const leg = '<div class="ir-leg"><span class="h">' + esc(t("Heat")) + '</span><span class="c" data-ir-mid></span><span class="k">' + esc(t("Cool")) + '</span></div>';
  const el = '<div class="ir" data-ir="' + cfg.strategy + '" role="group" data-ir-cab="' + (mark ? String(o.cabin.temperature) : "") + '">' + box + leg + rows + '<span class="ir-sr" data-ir-sr></span></div>';
  return paintRangeHtml(el, cfg, t, deg);
}
const IR_SPAN = INTEL.threshold[1] - INTEL.threshold[0];
const frac = v => Math.min(1, Math.max(0, (Number(v) - INTEL.threshold[0]) / IR_SPAN));
/* The text of the legend and of the screen-reader summary, in one place for the first draw and for every drag step. */
function rangeText(cfg, t, deg) {
  const h = deg(cfg.heat_below), c = deg(cfg.cool_above);
  const mid = cfg.strategy === "auto" ? h + "–" + c + " °C · " + t("Skip") : cfg.strategy === "heat" ? "≥ " + h + " °C · " + t("Skip") : "≤ " + c + " °C · " + t("Skip");
  const say = cfg.strategy === "auto" ? [t("Heat below") + " " + h + " °C", t("Skip") + " " + h + "–" + c + " °C", t("Cool above") + " " + c + " °C"] : cfg.strategy === "heat" ? [t("Heat below") + " " + h + " °C"] : [t("Cool above") + " " + c + " °C"];
  return { mid, say: say.join(". ") + "." };
}
/* Sets every position, label and value of a range element in place: no markup is replaced. */
export function paintIntelligentRange(box, cfg, { t = s => s, n = (v, d) => Number(v).toFixed(d) } = {}) {
  const deg = v => n(v, Number.isInteger(v) ? 0 : 1), fa = frac(cfg.heat_below), fb = frac(cfg.cool_above), cab = box.dataset.irCab;
  box.style.setProperty("--fa", cfg.strategy === "cool" ? "0" : fa.toFixed(4)); box.style.setProperty("--fb", cfg.strategy === "heat" ? "1" : fb.toFixed(4));
  box.style.setProperty("--fc", cab === "" || cab == null ? "0" : frac(cab).toFixed(4));
  const lim = intelligentLimits(cfg), text = rangeText(cfg, t, deg);
  for (const [field, [lo, hi]] of [["heat_below", lim.heat], ["cool_above", lim.cool]]) {
    const th = box.querySelector('[data-ir-th="' + field + '"]'), v = box.querySelector('[data-ir-v="' + field + '"]'); if (!th) continue;
    const now = Number(cfg[field]), words = deg(now) + " °C";
    th.setAttribute("aria-valuemin", String(lo)); th.setAttribute("aria-valuemax", String(Math.max(lo, hi))); th.setAttribute("aria-valuenow", String(now)); th.setAttribute("aria-valuetext", words);
    if (v && v.textContent !== deg(now) + "°") v.textContent = deg(now) + "°";
    const out = box.querySelector('[data-ir-val="' + field + '"]'); if (out && out.textContent !== deg(now) + "°C") out.textContent = deg(now) + "°C";
  }
  const mid = box.querySelector("[data-ir-mid]"); if (mid && mid.textContent !== text.mid) mid.textContent = text.mid;
  const sr = box.querySelector("[data-ir-sr]"); if (sr && sr.textContent !== text.say) sr.textContent = text.say;
  if (box.getAttribute("aria-label") !== text.say) box.setAttribute("aria-label", text.say);
}
function paintRangeHtml(html, cfg, t, deg) {
  const text = rangeText(cfg, t, deg), fa = cfg.strategy === "cool" ? 0 : frac(cfg.heat_below), fb = cfg.strategy === "heat" ? 1 : frac(cfg.cool_above), cabin = /data-ir-cab="([^"]*)"/.exec(html)[1];
  return html.replace('<div class="ir" ', '<div class="ir" style="--fa:' + fa.toFixed(4) + ';--fb:' + fb.toFixed(4) + ';--fc:' + (cabin === "" ? "0" : frac(cabin).toFixed(4)) + '" aria-label="' + esc(text.say) + '" ')
    .replace(/(data-ir-v="(heat_below|cool_above)")><\/b>/g, (m, a, f) => a + '>' + esc(deg(Number(cfg[f])) + "°") + '</b>')
    .replace(/(data-ir-val="(heat_below|cool_above)")><\/b>/g, (m, a, f) => a + '>' + esc(deg(Number(cfg[f])) + "°C") + '</b>')
    .replace('data-ir-mid></span>', 'data-ir-mid>' + esc(text.mid) + '</span>').replace('data-ir-sr></span>', 'data-ir-sr>' + esc(text.say) + '</span>')
    .replace(/(data-ir-th="(heat_below|cool_above)")/g, (m, a, f) => { const [lo, hi] = f === "heat_below" ? intelligentLimits(cfg).heat : intelligentLimits(cfg).cool; return a + ' aria-valuemin="' + lo + '" aria-valuemax="' + Math.max(lo, hi) + '" aria-valuenow="' + Number(cfg[f]) + '" aria-valuetext="' + esc(deg(Number(cfg[f])) + " °C") + '"'; });
}
/* Mouse, touch, pen and keyboard for one range element. The handlers work on the element only: nothing is requested and no
   markup is replaced while a handle moves. o: { cfg() -> the current draft, apply(next) -> keeps the draft, change(next, final)
   optional, t, n }. A drag ends with change(…, true); the caller saves through its own existing save action. */
export function bindIntelligentRange(box, o) {
  const fmt = { t: o.t, n: o.n }, field = th => th.dataset.irTh, step = INTEL.step;
  const move = (name, value, final) => {
    const cur = o.cfg(), next = intelligentSet(cur, name, value);
    if (next !== cur) { o.apply(next); paintIntelligentRange(box, next, fmt); o.live?.(next); }
    if (final) o.done?.(o.cfg());
  };
  paintIntelligentRange(box, o.cfg(), fmt);
  box.querySelectorAll("[data-ir-th]").forEach(th => {
    const name = field(th);
    th.addEventListener("pointerdown", event => {
      if (event.button > 0 || th.getAttribute("aria-disabled") === "true") return;
      event.preventDefault(); th.focus({ preventScroll: true });
      const edge = name === "heat_below" ? th.getBoundingClientRect().right : th.getBoundingClientRect().left, grab = event.clientX - edge;
      try { th.setPointerCapture(event.pointerId); } catch (_) { /* a synthetic pointer without capture still works */ }
      th.dataset.irDrag = "1";
      const onMove = ev => {
        const rect = box.querySelector(".ir-box").getBoundingClientRect(), r = th.offsetWidth, width = Math.max(1, rect.width - 2 * r);
        const f = (ev.clientX - grab - rect.left - r) / width;
        move(name, INTEL.threshold[0] + Math.min(1, Math.max(0, f)) * IR_SPAN, false);
      };
      const end = ev => { th.removeEventListener("pointermove", onMove); th.removeEventListener("pointerup", end); th.removeEventListener("pointercancel", end); delete th.dataset.irDrag; try { th.releasePointerCapture(event.pointerId); } catch (_) { /* already released */ } if (ev.type === "pointerup") o.done?.(o.cfg()); };
      th.addEventListener("pointermove", onMove); th.addEventListener("pointerup", end); th.addEventListener("pointercancel", end);
    });
    th.addEventListener("keydown", event => {
      const cur = Number(o.cfg()[name]), lim = intelligentLimits(o.cfg())[name === "heat_below" ? "heat" : "cool"];
      const by = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -2, PageUp: 2 }[event.key];
      if (by === undefined && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      move(name, event.key === "Home" ? lim[0] : event.key === "End" ? Math.max(lim[0], lim[1]) : cur + by, true);
    });
  });
}

/* The shared Intelligent Climate mark of a schedule: the Sparkles icon placed right after the schedule name. Green when the
   schedule's Intelligent Climate and the master scheduling switch are on, muted when either is off, nothing for a standard
   schedule. It describes the configuration; it never says that a climate is running. */
export function intelligentMark(schedule, { master = true, t = s => s } = {}) {
  if (!schedule || !schedule.intelligent || typeof schedule.intelligent !== "object") return "";
  const on = schedule.intelligent.enabled === true && master !== false, label = esc(t("Intelligent Climate"));
  return ' <span class="ic-spark" data-on="' + on + '" role="img" aria-label="' + label + '" title="' + label + '"><ha-icon icon="mdi:creation-outline"></ha-icon></span>';
}
export const SPARK_CSS = `
.ic-spark{display:inline-grid;place-items:center;vertical-align:-3px;margin-left:2px;color:var(--secondary-text-color);opacity:.6}
.ic-spark ha-icon{--mdc-icon-size:16px;width:16px;height:16px}
.ic-spark[data-on=true]{color:rgb(var(--ds-ac,52,211,153));opacity:1}
`;

/* What unfolds under "Only when needed": the activation range and what the schedule would do now. The switch and the cabin
   target belong to the editor's own lines. o: { t, n, icon, cfg (validated or draft), cabin, problem (English message),
   disabled, convertAttr(strategy), reveal } */
export function intelligentControls(o) {
  const t = o.t || (s => s), n = o.n || ((v, d) => Number(v).toFixed(d)), icon = o.icon || (() => ""), cfg = o.cfg, dis = o.disabled ? " disabled" : "";
  if (!cfg.enabled) return "";
  const deg = v => n(v, Number.isInteger(v) ? 0 : 1) + "°C";
  /* an existing Heat-only or Cool-only schedule keeps its behaviour until the owner converts it with one explicit tap */
  const legacy = cfg.strategy === "auto" || !o.convertAttr ? "" : '<div class="ic-legacy"><span>' + icon("mdi:information-outline") + '<span>' + esc(t(cfg.strategy === "heat" ? "Heat only: starts only below {0}." : "Cool only: starts only above {0}.").replace("{0}", deg(cfg.strategy === "heat" ? cfg.heat_below : cfg.cool_above))) + '</span></span>'
    + '<button type="button" ' + o.convertAttr("auto") + (dis || "") + '>' + esc(t("Switch to automatic")) + '</button></div>';
  const bad = o.problem ? '<p class="ic-err" role="alert">' + icon("mdi:alert-circle-outline") + '<span>' + esc(t(o.problem)) + '</span></p>' : "";
  return '<div class="ic" data-on="true"' + (o.reveal ? ' data-reveal="1"' : '') + '>'
    + '<div class="ic-act"><span class="ic-lab">' + esc(t("Activation temperature")) + '</span><span class="ic-sub">' + esc(t("Drag the limits to choose when climate starts.")) + '</span>' + intelligentRange({ t, n, icon, cfg, cabin: o.cabin, disabled: !!o.disabled }) + '</div>' + legacy + bad + '</div>';
}

/* Styles for the block above: container-based geometry, only canonical tokens (--pc-*, --ds-*, --cc-*). */
export const INTELLIGENT_CSS = SPARK_CSS + `
.ic{display:grid;gap:12px;container-type:inline-size;min-width:0}
.ic-di{display:grid;place-items:center;flex:none;border-radius:12px;color:rgb(var(--ds-ac,52,211,153));background:color-mix(in srgb,rgb(var(--ds-ac,52,211,153)) 14%,transparent)}
.ic-act{display:grid;gap:4px;padding:12px 14px 10px;border-radius:18px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025);min-width:0}
.ic-lab{font-size:15px;font-weight:700}.ic-sub{font-size:12.5px;color:var(--secondary-text-color);margin-bottom:2px}
.ir{--r:30px;--hl:rgb(var(--pc-heat));--ok:rgb(var(--ds-ok,52,211,153));--cl:rgb(var(--pc-climate));display:grid;gap:4px;min-width:0;--xa:calc(var(--r) + var(--fa) * (100% - 2 * var(--r)));--xb:calc(var(--r) + var(--fb) * (100% - 2 * var(--r)))}
.ir-box{position:relative;height:84px;min-width:0;touch-action:pan-y}
.ir-track{position:absolute;left:0;right:0;top:36px;height:10px;border-radius:99px;background:linear-gradient(90deg,var(--hl) 0,var(--hl) var(--xa),var(--ok) var(--xa),var(--ok) var(--xb),var(--cl) var(--xb),var(--cl) 100%)}
.ir[data-ir=cool] .ir-track{background:linear-gradient(90deg,var(--ok) 0,var(--ok) var(--xb),var(--cl) var(--xb),var(--cl) 100%)}
.ir[data-ir=heat] .ir-track{background:linear-gradient(90deg,var(--hl) 0,var(--hl) var(--xa),var(--ok) var(--xa),var(--ok) 100%)}
.ir-th{position:absolute;top:26px;width:var(--r);height:var(--r);border-radius:50%;box-sizing:border-box;border:3px solid var(--tc);background:var(--card-background-color);cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:0 2px 8px rgba(0,0,0,.35);z-index:2;outline:none;transition:transform .12s}
.ir-th::before{content:"";position:absolute;inset:-12px 0 -12px 0}
.ir-th[data-ir-th=heat_below]{--tc:var(--hl);left:calc(var(--fa) * (100% - 2 * var(--r)))}.ir-th[data-ir-th=heat_below]::before{left:-14px}
.ir-th[data-ir-th=cool_above]{--tc:var(--cl);left:calc(var(--r) + var(--fb) * (100% - 2 * var(--r)))}.ir-th[data-ir-th=cool_above]::before{right:-14px}
.ir-th[data-ir-drag]{cursor:grabbing;transform:scale(1.08)}
.ir-th:focus-visible{box-shadow:0 0 0 3px rgb(var(--cc-ac-rgb,52,211,153))}
.ir-th[aria-disabled=true]{opacity:.45;cursor:default}
.ir-v{position:absolute;top:0;transform:translateX(-50%);padding:2px 0;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;text-align:center}
.ir-v[data-ir-v=heat_below]{left:clamp(26px,min(calc(var(--fa) * (100% - 2 * var(--r)) + var(--r) / 2),calc(var(--r) + var(--fb) * (100% - 2 * var(--r)) + var(--r) / 2 - 54px)),calc(100% - 80px));color:color-mix(in srgb,var(--hl) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.ir-v[data-ir-v=cool_above]{left:clamp(80px,max(calc(var(--r) + var(--fb) * (100% - 2 * var(--r)) + var(--r) / 2),calc(var(--fa) * (100% - 2 * var(--r)) + var(--r) / 2 + 54px)),calc(100% - 26px));color:color-mix(in srgb,var(--cl) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.ir[data-ir=heat] .ir-v[data-ir-v=heat_below]{left:clamp(26px,calc(var(--fa) * (100% - 2 * var(--r)) + var(--r) / 2),calc(100% - 26px))}
.ir[data-ir=cool] .ir-v[data-ir-v=cool_above]{left:clamp(26px,calc(var(--r) + var(--fb) * (100% - 2 * var(--r)) + var(--r) / 2),calc(100% - 26px))}
.ir-cab{position:absolute;top:57px;left:clamp(30px,calc(var(--r) + var(--fc) * (100% - 2 * var(--r))),calc(100% - 30px));transform:translateX(-50%);display:grid;justify-items:center;gap:1px;pointer-events:none;z-index:1}
.ir-cab i{width:0;height:0;border:6px solid transparent;border-top:0;border-bottom:9px solid var(--primary-text-color)}
.ir-cab small{font-size:12px;color:var(--secondary-text-color);white-space:nowrap;font-variant-numeric:tabular-nums}
.ir-leg{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:8px;font-size:12px;font-weight:650}.ir-leg .c{text-align:center;color:color-mix(in srgb,var(--ok) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));overflow-wrap:anywhere}
.ir-leg .h{color:color-mix(in srgb,var(--hl) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.ir-leg .k{color:color-mix(in srgb,var(--cl) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.ir-box:not(:has(.ir-cab)){height:62px}
.ir-rows{display:grid;margin-top:2px;border-top:1px solid var(--cc-line)}
.ir-row{display:flex;align-items:center;gap:12px;min-height:44px;font-size:14px;font-weight:600}
.ir-ri{display:grid;place-items:center;flex:none;width:28px}.ir-ri ha-icon{--mdc-icon-size:20px}.ir-rl{flex:1;min-width:0;color:var(--secondary-text-color);font-weight:500}
.ir-row b{font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.ir-row.h .ir-ri,.ir-row.h b{color:color-mix(in srgb,var(--hl) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.ir-row.k .ir-ri,.ir-row.k b{color:color-mix(in srgb,var(--cl) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.ir-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.ic-legacy{display:grid;gap:8px;padding:10px 12px;border-radius:14px;border:1px solid var(--cc-line);font-size:12.5px;color:var(--secondary-text-color)}
.ic-legacy>span{display:flex;gap:8px;align-items:flex-start}.ic-legacy ha-icon{--mdc-icon-size:18px;flex:none}
.ic-legacy button{justify-self:start;min-height:40px;padding:6px 14px;border-radius:12px;border:1px solid var(--cc-line);background:var(--cc-soft);color:inherit;font:inherit;font-weight:650;cursor:pointer}
.ic-err{display:flex;align-items:flex-start;gap:8px;margin:0;font-size:12.5px;line-height:1.4;color:color-mix(in srgb,rgb(var(--ds-bad,248,113,113)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}.ic-err ha-icon{--mdc-icon-size:18px;flex:none}
.ic-prev{display:grid;gap:8px;padding:12px 14px;border-radius:18px;border:1px solid var(--cc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025);min-width:0}
.ic-dec{display:flex;align-items:center;gap:12px;min-width:0}
.ic-di{width:38px;height:38px;color:var(--secondary-text-color);background:var(--cc-soft)}.ic-di ha-icon{--mdc-icon-size:20px}
.ic-dec>span:last-child{display:grid;gap:1px;min-width:0}.ic-dec strong{font-size:14px;overflow-wrap:anywhere}.ic-dec small{font-size:12.5px;color:var(--secondary-text-color);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.ic-note{display:flex;align-items:flex-start;gap:8px;margin:0;font-size:12.5px;line-height:1.35;color:var(--secondary-text-color)}.ic-note ha-icon{--mdc-icon-size:16px;flex:none;margin-top:1px}.ic-note span{min-width:0;overflow-wrap:anywhere}
.ic-prev[data-tone=heat] .ic-di{color:rgb(var(--pc-heat));background:color-mix(in srgb,rgb(var(--pc-heat)) 14%,transparent)}
.ic-prev[data-tone=cool] .ic-di{color:rgb(var(--pc-climate));background:color-mix(in srgb,rgb(var(--pc-climate)) 14%,transparent)}
.ic-prev[data-tone=ok] .ic-di{color:rgb(var(--ds-ok,52,211,153));background:color-mix(in srgb,rgb(var(--ds-ok,52,211,153)) 14%,transparent)}
.ic-prev[data-tone=neutral] .ic-di{color:var(--secondary-text-color);background:var(--cc-soft)}
.ic-prot{display:flex;align-items:center;gap:10px;padding:2px 6px;font-size:12.5px;color:var(--secondary-text-color)}.ic-prot ha-icon{--mdc-icon-size:18px;flex:none}.ic-prot span{flex:1;min-width:0;overflow-wrap:anywhere}.ic-prot b{color:var(--primary-text-color);font-variant-numeric:tabular-nums}
@container (max-width:380px){.ic-act{padding:10px 10px 8px}}
@media(prefers-reduced-motion:no-preference){.ic[data-reveal]{animation:ic-in .18s ease-out}@keyframes ic-in{from{opacity:.4;transform:translateY(-4px)}}}
`;

/* The icon buttons of comfortControls(). Scoped to .pcc, with fallbacks so the vehicle card (no Control Center variables)
   draws the same buttons. */
export const CLIMATE_CSS = `
.pcc{display:grid;gap:12px;container-type:inline-size;--pcc-line:var(--cp-off-line,var(--cc-line,rgba(var(--rgb-primary-text-color,255,255,255),.12)));--pcc-soft:var(--cp-off-bg,var(--cc-soft,rgba(var(--rgb-primary-text-color,255,255,255),.045)))}
.pcc .cmf-row{grid-column:1/-1;display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:end}
.pcc .cmf-g{display:grid;gap:8px;justify-items:center;min-width:0}
.pcc .cmf-g:first-child{justify-self:start}.pcc .cmf-g:last-child{justify-self:end}
.pcc .cmf-g.mid{padding:0 18px;border-left:1px solid var(--pcc-line);border-right:1px solid var(--pcc-line)}
.pcc .cmf-g>span{font-size:12.5px;color:var(--cp-muted-text,var(--secondary-text-color));text-align:center}
.pcc .cmf-g>div{display:flex;gap:10px}
.pcc .cmf{--c:var(--pc-heat,251,146,60);display:flex;flex-direction:column;flex-wrap:nowrap;align-items:center;justify-content:center;gap:5px;width:64px;height:60px;min-width:0;max-width:none;margin:0;padding:0;border-radius:16px;border:1px solid var(--pcc-line);background:var(--pcc-soft);color:var(--cp-muted-text,var(--secondary-text-color));transition:background .2s,border-color .2s,color .2s;cursor:pointer;font:inherit}
.pcc .cmf.cool{--c:var(--pc-climate,96,165,250)}
.pcc .cmf[aria-pressed=true]{border-color:rgba(var(--c),.7);background:rgba(var(--c),.14);color:color-mix(in srgb,rgb(var(--c)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.pcc .cmf:disabled{opacity:.45;cursor:default}
.pcc .cmf .ci{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.pcc .cmf .ci .k{fill:currentColor;stroke:none}
.pcc .cmf-lv{display:flex;gap:4px;height:6px}
.pcc .cmf-lv i{width:6px;height:6px;border-radius:50%;background:rgba(var(--rgb-primary-text-color,255,255,255),.22)}
.pcc .cmf-lv i.f{background:rgb(var(--c))}
@container (max-width:520px){
  .pcc .cmf{width:52px;height:54px;border-radius:14px}.pcc .cmf-row{gap:6px}.pcc .cmf-g>div{gap:6px}.pcc .cmf-g.mid{padding:0 8px}
}
@container (max-width:330px){
  .pcc .cmf{width:46px;height:50px}.pcc .cmf-g.mid{padding:0 4px}
}
`;
