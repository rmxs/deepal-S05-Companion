/* Shared preconditioning controls: cabin temperature (stepper and cool-to-warm slider), duration and the car's seat and
 * steering-wheel buttons. One look and one live behaviour for the manual Start panel (companion-precondition.js, quick
 * mode), the Control Center schedule editor and the Comfort defaults editor. Each caller keeps its own state, its own
 * data attributes and its own save or command path: these helpers only draw the controls and update them in place.
 *
 * A slider is never redrawn while it is being dragged: liveClimate() changes the text, track, thumb colour and presets of
 * the same <input> on every "input" event, so one gesture can travel the whole range. The caller commits on "change". */
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const TEMP_MIN = 18, TEMP_MAX = 32, TEMP_STEP = 0.5;
/* the manual panel's established scale, now used everywhere: cool up to 19 °C, comfortable up to 22.5 °C, warm above */
export const toneOf = t => Number(t) <= 19 ? "cool" : Number(t) <= 22.5 ? "neutral" : "warm";
const WORD = { cool: "Cool", neutral: "Comfortable", warm: "Warm" };
const pct = (v, min, max) => ((Math.min(max, Math.max(min, Number(v))) - min) / Math.max(1e-9, max - min) * 100).toFixed(1) + "%";

/* o: { t, n(value, digits), icon(name) -> html, temperature, duration, maxDuration, durationTitle,
        tempAttr, durAttr: the attribute string that names each range for the caller,
        stepAttr(field, delta) -> attribute string for the plus/minus buttons (omit for no stepper),
        presets: { temperature: [[value, label]], duration: [[value, label]] }, presetAttr(field, value) -> attribute string,
        comfort: html from comfortControls(), disabled, tag: optional html after the duration title } */
export function climateControls(o) {
  const t = o.t || (s => s), n = o.n || ((v, d) => Number(v).toFixed(d)), icon = o.icon || (() => "");
  const temp = Number(o.temperature), dur = Number(o.duration), max = Math.max(1, Number(o.maxDuration) || 15), tone = toneOf(temp);
  const dis = o.disabled ? " disabled" : "", ico = name => '<span class="se-ico">' + icon(name) + '</span>';
  const presets = (field, items, value) => items?.length ? '<div class="pcc-presets" role="group">' + items.map(([v, label]) => '<button type="button" ' + o.presetAttr(field, v) + ' data-pcc-preset="' + field + '" data-v="' + v + '" aria-pressed="' + String(Math.abs(Number(v) - value) < 0.05) + '"' + dis + '>' + esc(label) + '</button>').join("") + '</div>' : "";
  const step = (delta, label, name) => o.stepAttr ? '<button type="button" class="se-pm" ' + o.stepAttr("temperature", delta) + ' aria-label="' + esc(t(label)) + '"' + dis + '>' + icon(name) + '</button>' : "";
  return '<div class="pcc">'
    + '<div class="se-card se-temp" data-tone="' + tone + '">' + ico("mdi:thermometer") + '<strong>' + esc(t("Cabin temperature")) + '</strong>'
    + '<div class="se-step">' + step(-TEMP_STEP, "Cooler", "mdi:minus") + '<b data-pcc-val="temperature">' + esc(n(temp, 1)) + ' °C</b>' + step(TEMP_STEP, "Warmer", "mdi:plus") + '</div>'
    + '<input class="rng se-trng" type="range" min="' + TEMP_MIN + '" max="' + TEMP_MAX + '" step="' + TEMP_STEP + '" ' + o.tempAttr + ' data-pcc="temperature" value="' + esc(String(temp)) + '" style="--p:' + pct(temp, TEMP_MIN, TEMP_MAX) + '" aria-label="' + esc(t("Cabin temperature")) + '" aria-valuetext="' + esc(n(temp, 1) + " °C") + '"' + dis + '>'
    + '<p class="se-tword" data-pcc-word>' + esc(t(WORD[tone])) + '</p>' + presets("temperature", o.presets?.temperature, temp) + '</div>'
    + '<div class="se-card se-dur">' + ico("mdi:timer-outline") + '<strong>' + esc(t(o.durationTitle || "Duration")) + (o.tag || "") + '</strong>'
    + '<input class="rng se-drng" type="range" min="1" max="' + max + '" step="1" ' + o.durAttr + ' data-pcc="duration" value="' + esc(String(dur)) + '" style="--p:' + pct(dur, 1, max) + '" aria-label="' + esc(t(o.durationTitle || "Duration")) + '" aria-valuetext="' + esc(t("{0} min").replace("{0}", n(dur, 0))) + '"' + dis + '>'
    + '<b class="se-pill" data-pcc-val="duration">' + esc(t("{0} min").replace("{0}", n(dur, 0))) + '</b>' + presets("duration", o.presets?.duration, dur) + '</div>'
    + (o.comfort ? '<div class="se-card se-cmf">' + ico("mdi:car-seat") + '<strong>' + esc(t("Comfort functions")) + (o.comfortNote ? ' <small>' + esc(o.comfortNote) + '</small>' : '') + '</strong>' + o.comfort + '</div>' : "")
    + '</div>';
}

/* The value shown while a slider moves, on the same element: number, track fill, tone, word and preset state. */
export function liveClimate(input, { t = s => s, n = (v, d) => Number(v).toFixed(d) } = {}) {
  const kind = input?.dataset?.pcc; if (!kind) return;
  const card = input.closest(".se-card"), v = Number(input.value), min = Number(input.min), max = Number(input.max);
  input.style.setProperty("--p", pct(v, min, max));
  const text = kind === "temperature" ? n(v, 1) + " °C" : t("{0} min").replace("{0}", n(v, 0));
  input.setAttribute("aria-valuetext", text);
  const out = card?.querySelector('[data-pcc-val="' + kind + '"]'); if (out && out.textContent !== text) out.textContent = text;
  if (kind === "temperature" && card) {
    const tone = toneOf(v); if (card.dataset.tone !== tone) card.dataset.tone = tone;
    const word = card.querySelector("[data-pcc-word]"); if (word) word.textContent = t(WORD[tone]);
  }
  card?.querySelectorAll('[data-pcc-preset="' + kind + '"]').forEach(b => { const on = String(Math.abs(Number(b.dataset.v) - v) < 0.05); if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on); });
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

/* Scoped to .pcc, with fallbacks so the vehicle card (no Control Center variables) draws the same controls. */
export const CLIMATE_CSS = `
.pcc{display:grid;gap:12px;container-type:inline-size;--se-cool:var(--pc-climate,96,165,250);--se-neutral:var(--ds-ok,52,211,153);--se-warm:var(--pc-heat,251,146,60);--pcc-line:var(--cc-line,rgba(var(--rgb-primary-text-color,255,255,255),.12));--pcc-soft:var(--cc-soft,rgba(var(--rgb-primary-text-color,255,255,255),.045));--pcc-soft2:var(--cc-soft2,rgba(var(--rgb-primary-text-color,255,255,255),.07));--pcc-ac:var(--cc-ac,var(--cp-accent,rgb(var(--ds-ac,52,211,153))));--pcc-ink:var(--cc-ink,#101512)}
.pcc .se-ico{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:12px;border:1px solid var(--pcc-line);background:var(--pcc-soft);color:var(--cp-muted-text,var(--secondary-text-color))}
.pcc .se-ico ha-icon{--mdc-icon-size:20px}
.pcc .se-card{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:6px 14px;padding:12px 14px 12px 12px;border-radius:18px;border:1px solid var(--pcc-line);background:rgba(var(--rgb-primary-text-color,255,255,255),.025);min-width:0}
.pcc .se-card>strong{font-size:15px;font-weight:700;min-width:0;overflow-wrap:anywhere}
.pcc .se-card>strong small{font-weight:400;font-size:12.5px;color:var(--cp-muted-text,var(--secondary-text-color))}
.pcc .se-temp{--se-tone:var(--se-cool)}.pcc .se-temp[data-tone=neutral]{--se-tone:var(--se-neutral)}.pcc .se-temp[data-tone=warm]{--se-tone:var(--se-warm)}
.pcc .se-temp .se-ico{color:color-mix(in srgb,rgb(var(--se-tone)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.pcc .se-tword{grid-column:2/-1;margin:-4px 0 0;font-size:12px;font-weight:650;color:color-mix(in srgb,rgb(var(--se-tone)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.pcc .se-step{display:flex;align-items:center;gap:14px}
.pcc .se-step b{min-width:92px;text-align:center;font-size:30px;font-weight:720;letter-spacing:-.02em;color:color-mix(in srgb,rgb(var(--se-tone,var(--se-cool))) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor));font-variant-numeric:tabular-nums}
.pcc .se-pm{display:grid;place-items:center;width:42px;height:42px;border-radius:12px;border:1px solid var(--pcc-line);background:var(--pcc-soft);color:inherit;padding:0;cursor:pointer;font:inherit}
.pcc .se-pm ha-icon{--mdc-icon-size:20px}
.pcc .se-pm:disabled{opacity:.45;cursor:default}
.pcc .rng{-webkit-appearance:none;appearance:none;display:block;width:100%;height:32px;margin:0;padding:0;background:transparent;--p:50%;touch-action:none;cursor:pointer;border:0;box-shadow:none}
.pcc .rng::-webkit-slider-runnable-track{height:8px;border-radius:8px;background:linear-gradient(90deg,var(--pcc-ac) var(--p),var(--pcc-soft2) var(--p))}
.pcc .rng::-moz-range-track{height:8px;border-radius:8px;background:var(--pcc-soft2)}
.pcc .rng::-moz-range-progress{height:8px;border-radius:8px;background:var(--pcc-ac)}
.pcc .rng::-webkit-slider-thumb{-webkit-appearance:none;width:26px;height:26px;margin-top:-9px;border-radius:50%;background:#fff;border:0;box-shadow:0 0 0 4px rgba(var(--ds-ac,52,211,153),.45),0 2px 8px rgba(0,0,0,.4)}
.pcc .rng::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:#fff;border:0}
.pcc .rng:disabled{opacity:.45;cursor:default}
.pcc .rng:focus-visible{outline:2px solid var(--pcc-ac);outline-offset:4px;border-radius:8px}
.pcc .se-trng{grid-column:2/-1}
.pcc .rng.se-trng::-webkit-slider-runnable-track{background:linear-gradient(90deg,transparent calc(var(--p) + .1%),color-mix(in srgb,var(--card-background-color,#1e1e1e) 72%,transparent) calc(var(--p) + .1%)),linear-gradient(90deg,rgb(var(--se-cool)) 0%,rgb(var(--se-neutral)) 28%,rgb(var(--se-neutral)) 43%,rgb(var(--se-warm)) 100%)}
.pcc .rng.se-trng::-webkit-slider-thumb{box-shadow:0 0 0 4px rgba(var(--se-tone,var(--se-cool)),.5),0 2px 8px rgba(0,0,0,.4)}
.pcc .rng.se-trng::-moz-range-track{background:linear-gradient(90deg,rgb(var(--se-cool)) 0%,rgb(var(--se-neutral)) 28%,rgb(var(--se-neutral)) 43%,rgb(var(--se-warm)) 100%);opacity:.35}
.pcc .rng.se-trng::-moz-range-progress{background:transparent}
.pcc .se-dur .se-ico{color:color-mix(in srgb,rgb(var(--pc-charge,45,212,170)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.pcc .se-dur{grid-template-columns:auto auto minmax(0,1fr) auto}
.pcc .rng.se-drng{--pcc-ac:rgb(var(--pc-charge,45,212,170))}
.pcc .rng.se-drng::-webkit-slider-thumb{box-shadow:0 0 0 4px rgba(var(--pc-charge,45,212,170),.45),0 2px 8px rgba(0,0,0,.4)}
.pcc .se-pill{min-width:84px;padding:8px 12px;border-radius:12px;border:1px solid var(--pcc-line);background:var(--pcc-soft);text-align:center;font-size:17px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.pcc .pcc-presets{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px}
.pcc .pcc-presets button{flex:1 1 0;min-width:64px;min-height:38px;padding:6px 10px;border-radius:12px;border:1px solid var(--pcc-line);background:var(--pcc-soft);color:inherit;font:inherit;font-size:13px;font-weight:650;cursor:pointer}
.pcc .pcc-presets button[aria-pressed=true]{background:var(--cc-ac,rgb(var(--ds-ac,52,211,153)));border-color:transparent;color:var(--pcc-ink)}
.pcc .pcc-presets button:disabled{opacity:.45;cursor:default}
.pcc .se-cmf{grid-template-columns:auto minmax(0,1fr);align-items:start}
.pcc .se-cmf>strong{align-self:center}
.pcc .cmf-row{grid-column:1/-1;display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:end}
.pcc .cmf-g{display:grid;gap:8px;justify-items:center;min-width:0}
.pcc .cmf-g:first-child{justify-self:start}.pcc .cmf-g:last-child{justify-self:end}
.pcc .cmf-g.mid{padding:0 18px;border-left:1px solid var(--pcc-line);border-right:1px solid var(--pcc-line)}
.pcc .cmf-g>span{font-size:12.5px;color:var(--cp-muted-text,var(--secondary-text-color));text-align:center}
.pcc .cmf-g>div{display:flex;gap:10px}
.pcc .cmf{--c:var(--pc-heat,251,146,60);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;width:64px;height:60px;padding:0;border-radius:16px;border:1px solid var(--pcc-line);background:var(--pcc-soft);color:var(--cp-muted-text,var(--secondary-text-color));transition:background .2s,border-color .2s,color .2s;cursor:pointer;font:inherit}
.pcc .cmf.cool{--c:var(--pc-climate,96,165,250)}
.pcc .cmf[aria-pressed=true]{border-color:rgba(var(--c),.7);background:rgba(var(--c),.14);color:color-mix(in srgb,rgb(var(--c)) var(--cp-ink-keep,100%),var(--primary-text-color,currentColor))}
.pcc .cmf:disabled{opacity:.45;cursor:default}
.pcc .cmf .ci{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.pcc .cmf .ci .k{fill:currentColor;stroke:none}
.pcc .cmf-lv{display:flex;gap:4px;height:6px}
.pcc .cmf-lv i{width:6px;height:6px;border-radius:50%;background:rgba(var(--rgb-primary-text-color,255,255,255),.22)}
.pcc .cmf-lv i.f{background:rgb(var(--c))}
@container (max-width:520px){
  .pcc .se-card{grid-template-columns:auto minmax(0,1fr);padding:12px}
  .pcc .se-step{grid-column:1/-1;justify-content:center}
  .pcc .se-trng{grid-column:1/-1}
  .pcc .se-dur{grid-template-columns:auto minmax(0,1fr) auto}.pcc .se-drng{grid-column:1/-1;grid-row:2}
  .pcc .cmf{width:52px;height:54px;border-radius:14px}.pcc .cmf-row{gap:6px}.pcc .cmf-g>div{gap:6px}.pcc .cmf-g.mid{padding:0 8px}
}
@container (max-width:330px){
  .pcc .se-step{gap:8px}.pcc .se-step b{min-width:0;font-size:26px}
  .pcc .cmf{width:46px;height:50px}.pcc .cmf-g.mid{padding:0 4px}
}
`;
