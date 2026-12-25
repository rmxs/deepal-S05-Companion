/* One shared custom date range for the card and the Control Center: the calendar button, the editor, the compact
   applied row and the saved choice. The dates are local calendar days in the Home Assistant zone; the backend op
   `date_range` turns them into the one window every consumer queries, so the same selection gives the same result
   in the Energy popup, the Costs popup, Energy Insights and Battery & Petrol History.

   The host passes its own translate function (`t`) and language, so this module owns no text. It owns no colour
   literal either: every rule uses the canonical --ds-* tokens. */
(() => {
  const KEY = "deepal_period";
  const ICON = '<svg class="dr-cal" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3.5V7M16 3.5V7"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const CROSS = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  /* The one edit icon of an applied range: the same drawing in every consumer, at the standard 18 px icon size. */
  const EDIT = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 6.5l3 3"/></svg>';
  const CSS = `
.dr-editor{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto auto;grid-template-areas:"from to apply cancel" "note note note note" "quick quick quick quick";align-items:end;gap:6px 8px;width:100%;min-width:0;padding:0;border:0;background:none;color:var(--ds-fg)}
.dr-field{display:flex;flex-direction:column;gap:3px;min-width:0;margin:0} /* the panel stylesheet gives every label a 14 px margin: the fields must sit on the same line as the two actions */.dr-from{grid-area:from}.dr-to{grid-area:to}
.dr-lab{font-size:10.5px;line-height:1.15;font-weight:600;color:var(--ds-fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dr-box{position:relative;display:flex;align-items:center;min-width:0;min-height:44px;box-sizing:border-box;padding:0 10px;border:1px solid var(--ds-line);border-radius:10px;background:rgba(var(--rgb-primary-text-color,255,255,255),.04);color:var(--ds-fg);cursor:pointer}
.dr-field:focus-within .dr-box{border-color:rgba(var(--ds-ac,var(--ds-ok)),.55)}
.dr-field:has(input:focus-visible) .dr-box{box-shadow:0 0 0 2px rgba(var(--ds-ac,var(--ds-ok)),.2)}
.dr-txt{flex:1 1 auto;min-width:0;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dr-box[data-empty] .dr-txt{font-weight:500;color:var(--ds-fg2)}
.dr-box input{position:absolute;inset:0;min-width:0;width:100%;max-width:100%;height:100%;box-sizing:border-box;margin:0;padding:0;border:0;font:inherit;font-size:16px;line-height:1;color:transparent;background:transparent;-webkit-appearance:none;appearance:none;opacity:0;cursor:pointer}
.dr-box input::-webkit-datetime-edit,.dr-box input::-webkit-date-and-time-value{min-width:0;text-align:left;-webkit-appearance:none}
.dr-box input::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;margin:0;padding:0;opacity:0;cursor:pointer}
.dr-btn{flex:none;display:grid;place-items:center;box-sizing:border-box;width:44px;height:44px;min-width:44px;padding:0;border:1px solid var(--ds-line);border-radius:10px;background:transparent;color:var(--ds-fg2);cursor:pointer}
.dr-btn svg{display:block}
.dr-btn[data-apply]{grid-area:apply;background:rgba(var(--ds-ac,var(--ds-ok)),.16);border-color:rgba(var(--ds-ac,var(--ds-ok)),.45);color:rgb(var(--ds-ac,var(--ds-ok)))}
.dr-btn[data-cancel]{grid-area:cancel}
.dr-btn[data-cancel]:hover,.dr-btn[data-cancel]:focus-visible{color:var(--ds-fg);border-color:rgba(var(--rgb-primary-text-color,255,255,255),.3)}
.dr-btn:focus-visible{outline:2px solid rgb(var(--ds-ac,var(--ds-ok)));outline-offset:2px}
.dr-btn:disabled{opacity:.42;cursor:default}
.dr-quick{grid-area:quick;display:flex;flex-wrap:wrap;gap:8px}
.dr-quick button{min-height:44px;padding:0 14px;border:1px solid var(--ds-line);border-radius:10px;background:transparent;color:var(--ds-fg);font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.dr-quick button[aria-pressed=true]{background:rgba(var(--ds-ac,var(--ds-ok)),.16);border-color:rgba(var(--ds-ac,var(--ds-ok)),.45)}
.dr-quick button:focus-visible{outline:2px solid rgb(var(--ds-ac,var(--ds-ok)));outline-offset:2px}
.dr-note{grid-area:note;display:flex;align-items:baseline;min-width:0;margin:2px 0 0;font-size:11.5px;line-height:1.3;color:var(--ds-fg2)}
.dr-note b{font-weight:600;font-variant-numeric:tabular-nums}.dr-note .dr-year{font-variant-numeric:tabular-nums}
.dr-note .dr-year:not(:empty)::before,.dr-note [data-note]:not(:empty)::before{content:"·";margin:0 6px}
.dr-note [data-note]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dr-note[data-bad]{color:rgb(var(--ds-warn))}
@media(min-width:640px){.dr-editor{grid-template-columns:minmax(0,200px) minmax(0,200px) auto auto;justify-content:start}}
/* A 320 px phone keeps the one row: two equal fields and the two 44 px actions, with a tighter field padding. */
@media(max-width:359px){.dr-box{padding:0 8px}.dr-txt{font-size:12.5px}}
.dr-row{display:flex;align-items:center;gap:10px;width:100%;min-width:0;box-sizing:border-box;padding:8px 10px;border:1px solid var(--ds-line);border-radius:12px;background:rgba(var(--rgb-primary-text-color,255,255,255),.04);color:var(--ds-fg)}
.dr-row .dr-cal{flex:none;color:rgb(var(--ds-ac,var(--ds-ok)))}
.dr-row b{flex:1 1 auto;min-width:0;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dr-row button{flex:none;display:grid;place-items:center;width:34px;height:34px;min-height:34px;padding:0;box-sizing:border-box;border:1px solid var(--ds-line);border-radius:9px;background:transparent;color:var(--ds-fg2);cursor:pointer}
.dr-row button svg{display:block}
.dr-row button:hover,.dr-row button:focus-visible{color:var(--ds-fg)}
.dr-seg{display:inline-flex;align-items:center;gap:6px}
`;

  const pad = (n) => String(n).padStart(2, "0");
  const iso = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const dayNo = (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const [y, m, d] = value.split("-").map(Number);
    const t = Date.UTC(y, m - 1, d);
    const back = new Date(t);
    return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? t / 864e5 : NaN;
  };
  const days = (from, to) => {
    const a = dayNo(from), b = dayNo(to);
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a + 1 : 0;
  };
  const zoneDay = (timeZone, at = Date.now()) => {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
      return parts; // en-CA gives YYYY-MM-DD
    } catch (_) {
      return iso(new Date(at));
    }
  };
  /* One compact field value, in the caller's language and Home Assistant date format: "12 Dec", or "12 Dec 2026" when
     the range crosses a year. The shared formatter is used when the host passes it; the language fallback keeps the standalone
     module usable. A calendar day is never shifted. */
  const short = (value, lang, withYear, fmt) => {
    const n = dayNo(value);
    if (!Number.isFinite(n)) return "";
    const d = new Date(n * 864e5);
    if (fmt && typeof fmt.dateLabel === "function") { const out = fmt.dateLabel(value, { month: "short", year: !!withYear }); if (out) return out; }
    try { return new Intl.DateTimeFormat(lang || "en", { timeZone: "UTC", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) }).format(d); }
    catch (_) { return iso(d); }
  };
  /* "15 Nov – 12 Dec"; the years appear when the range crosses a year or when the caller asks for them. With the shared
     formatter the date order and month names follow the Home Assistant profile. */
  const label = (from, to, lang, timeZone, forceYear, fmt) => {
    const na = dayNo(from), nb = dayNo(to);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return "";
    const a = new Date(na * 864e5), b = new Date(nb * 864e5);
    const cross = forceYear || a.getUTCFullYear() !== b.getUTCFullYear();
    if (fmt && typeof fmt.dateLabel === "function") {
      const left = fmt.dateLabel(from, { month: "short", year: cross }), right = fmt.dateLabel(to, { month: "short", year: cross });
      if (left && right) return from === to ? left : left + " – " + right;
    }
    const opts = () => ({ timeZone: "UTC", day: "numeric", month: "short", ...(cross ? { year: "numeric" } : {}) });
    try {
      const f = new Intl.DateTimeFormat(lang || "en", opts());
      if (from === to) return f.format(a);
      try { return new Intl.DateTimeFormat(lang || "en", opts()).formatRange(a, b); } catch (_) { return f.format(a) + " – " + new Intl.DateTimeFormat(lang || "en", opts()).format(b); }
    } catch (_) { return iso(a) + " – " + iso(b); }
  };

  /* The persisted choice: one object per user (the Home Assistant user data), one entry per vehicle and workspace. */
  async function load(hass, vehicle) {
    try {
      const out = await hass.callWS({ type: "frontend/get_user_data", key: KEY });
      const all = out && out.value && typeof out.value === "object" ? out.value : {};
      const saved = all.byVehicle && all.byVehicle[vehicle];
      return saved && typeof saved === "object" ? saved : {};
    } catch (_) { return {}; }
  }
  /* One save at a time. A save reads the stored value, adds its own workspace and writes the whole value back, so two
     saves that overlap (two workspaces, two quick clicks, another tab of the same user) could drop one of them. The
     queue makes the second save read what the first one wrote. */
  const queue = { p: Promise.resolve() };
  function save(hass, vehicle, workspace, choice) {
    const job = queue.p.then(async () => {
      const out = await hass.callWS({ type: "frontend/get_user_data", key: KEY });
      const all = out && out.value && typeof out.value === "object" ? out.value : {};
      const byVehicle = { ...(all.byVehicle || {}) };
      byVehicle[vehicle] = { ...(byVehicle[vehicle] || {}), [workspace]: choice };
      await hass.callWS({ type: "frontend/set_user_data", key: KEY, value: { ...all, v: 1, byVehicle } });
      return true;
    }).catch(() => false);
    queue.p = job.then(() => undefined, () => undefined);
    return job;
  }
  /* The saved choice plus the last custom dates the workspace applied, so Custom opens them again after a preset was chosen.
     `lastOf` gives those dates back from a saved preset or from an applied custom range. */
  const withLast = (choice, last) => last && last.from && last.to ? { ...choice, last: { from: last.from, to: last.to } } : { ...choice };
  const lastOf = (pick) => pick && pick.last && typeof pick.last.from === "string" && typeof pick.last.to === "string" ? { from: pick.last.from, to: pick.last.to }
    : pick && pick.mode === "custom" && typeof pick.from === "string" && typeof pick.to === "string" ? { from: pick.from, to: pick.to } : null;
  /* One accepted choice per workspace: beats an old response, and costs nothing when nothing changed. */
  const same = (a, b) => !!a && !!b && a.mode === b.mode && (a.mode !== "custom" || (a.from === b.from && a.to === b.to));

  /* One year of calendar days: the application's own limit, the same number the backend resolver holds (MAX_DAYS in
     date_range.py). The recorder has no day limit of its own; the limit keeps the calendar, the charts and the period
     reads bounded together. The backend refuses a longer range with the same message. */
  const MAX_DAYS = 366;
  const editor = (host, opts) => {
    const t = opts.t || ((s) => s), lang = opts.lang, tz = opts.tz, fmt = opts.fmt, today = zoneDay(tz), min = opts.min || "";
    const start = opts.from && Number.isFinite(dayNo(opts.from)) ? opts.from : "";
    const end = opts.to && Number.isFinite(dayNo(opts.to)) ? opts.to : "";
    /* One row: From, To, check and cross. Both dates sit in their own field; the native picker opens over the field it
       belongs to, so the compact text needs no separate opener and the full picker stays one tap away. */
    host.innerHTML = '<div class="dr-editor" role="group" aria-label="' + t("Select date range") + '">'
      + '<label class="dr-field dr-from"><span class="dr-lab">' + t("From") + '</span><span class="dr-box" data-box="from" data-empty><span class="dr-txt" data-from-txt></span>'
      + '<input type="date" data-from aria-label="' + t("From") + '" max="' + today + '"' + (min ? ' min="' + min + '"' : "") + ' value="' + start + '"></span></label>'
      + '<label class="dr-field dr-to"><span class="dr-lab">' + t("To") + '</span><span class="dr-box" data-box="to" data-empty><span class="dr-txt" data-to-txt></span>'
      + '<input type="date" data-to aria-label="' + t("To") + '" max="' + today + '"' + (min ? ' min="' + min + '"' : "") + ' value="' + end + '"></span></label>'
      + '<button type="button" class="dr-btn" data-apply disabled aria-label="' + t("Apply") + '" title="' + t("Apply") + '">' + CHECK + '</button>'
      + '<button type="button" class="dr-btn" data-cancel aria-label="' + t("Cancel") + '" title="' + t("Cancel") + '">' + CROSS + '</button>'
      + ((opts.quick || []).length ? '<div class="dr-quick">' + opts.quick.map((q, i) => '<button type="button" data-quick="' + i + '" aria-pressed="' + !!q.on + '">' + q.label + "</button>").join("") + "</div>" : "")
      + '<p class="dr-note"><b data-days></b><span class="dr-year" data-year></span><span data-note role="status"></span></p></div>';
    const box = host.firstElementChild, from = box.querySelector("[data-from]"), to = box.querySelector("[data-to]"),
      note = box.querySelector("[data-note]"), count = box.querySelector("[data-days]"), apply = box.querySelector("[data-apply]"),
      year = box.querySelector("[data-year]"), fromTxt = box.querySelector("[data-from-txt]"), toTxt = box.querySelector("[data-to-txt]"),
      fromBox = box.querySelector('[data-box="from"]'), toBox = box.querySelector('[data-box="to"]');
    let busy = false, touched = false; /* the first message appears after a choice, never on an untouched editor */
    /* The year lives in the supporting line; a range that crosses a year carries it in both fields instead. */
    const paint = () => {
      const a = dayNo(from.value), b = dayNo(to.value), cross = Number.isFinite(a) && Number.isFinite(b) && new Date(a * 864e5).getUTCFullYear() !== new Date(b * 864e5).getUTCFullYear();
      fromTxt.textContent = short(from.value, lang, cross, fmt) || "—";
      toTxt.textContent = short(to.value, lang, cross, fmt) || "—";
      fromBox.toggleAttribute("data-empty", !short(from.value, lang, cross, fmt));
      toBox.toggleAttribute("data-empty", !short(to.value, lang, cross, fmt));
      const ya = Number.isFinite(a) ? new Date(a * 864e5).getUTCFullYear() : null, yb = Number.isFinite(b) ? new Date(b * 864e5).getUTCFullYear() : null;
      year.textContent = cross ? ya + " – " + yb : yb === null ? "" : String(yb);
    };
    const check = () => {
      const f = from.value, e = to.value, n = days(f, e);
      let bad = "";
      if (!f || !e) bad = t("Select both dates.");
      else if (!Number.isFinite(dayNo(f)) || !Number.isFinite(dayNo(e))) bad = t("Select both dates.");
      else if (dayNo(e) < dayNo(f)) bad = t("The end date is before the start date.");
      else if (e > today) bad = t("Future dates are not available.");
      else if (days(f, e) > MAX_DAYS) bad = t("The date range is too long.");
      count.textContent = n > 0 && !bad ? t("{0} days selected", n) : "";
      paint();
      note.textContent = bad && touched ? bad : "";
      if (bad && touched) note.setAttribute("data-bad", ""); else note.removeAttribute("data-bad");
      apply.disabled = !!bad || busy;
      return !bad;
    };
    /* the whole field opens the native calendar; a browser without showPicker keeps its own tap to open it */
    const openPicker = (input) => { try { input.showPicker?.(); } catch (_) { /* not from a user gesture, or already open */ } };
    from.addEventListener("click", () => openPicker(from)); to.addEventListener("click", () => openPicker(to));
    const onInput = () => { touched = true; if (from.value && to.value && dayNo(to.value) < dayNo(from.value)) to.value = from.value; check(); };
    from.addEventListener("input", onInput); to.addEventListener("input", onInput);
    from.addEventListener("change", onInput); to.addEventListener("change", onInput);
    box.querySelector("[data-cancel]").addEventListener("click", () => opts.onCancel?.());
    /* a rolling choice of the host ("Last 30 days"): applied at once, it needs no dates */
    box.querySelectorAll("[data-quick]").forEach((node) => node.addEventListener("click", () => { if (!busy) opts.quick[Number(node.dataset.quick)]?.pick?.(); }));
    apply.addEventListener("click", async () => {
      if (!check() || busy) return;
      busy = true; check(); note.textContent = t("Applying…");
      const out = await opts.onApply?.(from.value, to.value);
      busy = false;
      if (out === false) { note.textContent = t("The date range could not be applied."); return; }
      if (out && typeof out === "object" && out.error) note.textContent = out.error;
    });
    box.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); opts.onCancel?.(); }
    });
    check();
    return { focus: () => from.focus({ preventScroll: true }), destroy: () => { host.innerHTML = ""; } };
  };

  const row = (opts) => {
    const t = opts.t || ((s) => s);
    return '<div class="dr-row"><span aria-hidden="true">' + ICON + "</span><b>" + (opts.text || "") + '</b><button type="button" data-dr-edit aria-label="' + t("Edit dates") + '" title="' + t("Edit dates") + '">' + (opts.editIcon || EDIT) + "</button></div>";
  };

  async function resolve(hass, from, to) {
    const out = await hass.callWS({ type: "deepal_companion/request", op: "date_range", vehicle_id: "", data: { from, to } });
    return out;
  }

  window.__DEEPAL_COMPANION_DATE_RANGE = { KEY, CSS, ICON, EDIT, MAX_DAYS, iso, dayNo, days, zoneDay, short, label, load, save, withLast, lastOf, same, editor, row, resolve };
})();
