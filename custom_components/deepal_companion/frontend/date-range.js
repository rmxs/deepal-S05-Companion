/* One shared custom date range for the card and the Control Center: the calendar button, the editor with its one
   floating calendar (first tap = one end, second tap = the other), the compact applied row and the saved choice. The dates are local calendar days in the Home Assistant zone; the backend op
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
  const chevron = (dir) => '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + (dir < 0 ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7") + '"/></svg>';
  const CSS = `
.dr-editor{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto auto;grid-template-areas:"from to apply cancel" "note note note note" "quick quick quick quick";align-items:end;gap:6px 8px;width:100%;min-width:0;padding:0;border:0;background:none;color:var(--ds-fg)}
.dr-field{display:flex;flex-direction:column;gap:3px;min-width:0;margin:0} /* the panel stylesheet gives every label a 14 px margin: the fields must sit on the same line as the two actions */.dr-from{grid-area:from}.dr-to{grid-area:to}
.dr-lab{font-size:10.5px;line-height:1.15;font-weight:600;color:var(--ds-fg2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dr-box{display:flex;align-items:center;width:100%;min-width:0;min-height:44px;box-sizing:border-box;margin:0;padding:0 10px;border:1px solid var(--ds-line);border-radius:10px;background:rgba(var(--rgb-primary-text-color,255,255,255),.04);color:var(--ds-fg);font:inherit;text-align:start;cursor:pointer}
.dr-box[data-next]{border-color:rgba(var(--ds-ac,var(--ds-ok)),.55)} /* the end the next tap chooses */
.dr-box:focus-visible{outline:2px solid rgb(var(--ds-ac,var(--ds-ok)));outline-offset:2px}
.dr-txt{flex:1 1 auto;min-width:0;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dr-box[data-empty] .dr-txt{font-weight:500;color:var(--ds-fg2)}
/* The calendar floats over the page in the look of the phone's own one. It is a popover, so no window clips it; an old
   browser without popovers shows it as a block under the fields. */
.dr-pick{grid-column:1/-1;box-sizing:border-box;width:min(348px,calc(100vw - 16px));margin:0;padding:12px 12px 14px;border:1px solid var(--ds-line);border-radius:30px;background:color-mix(in srgb,var(--ds-card,var(--card-background-color)) 86%,transparent);backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);box-shadow:var(--cp-shadow);color:var(--ds-fg);user-select:none;-webkit-user-select:none}
.dr-pick[popover]{position:fixed;inset:auto;overflow:auto;overscroll-behavior:contain}
.dr-pick[popover]:not(:popover-open){display:none}
.dr-head{display:flex;align-items:center;gap:2px;padding-bottom:4px}
.dr-head button,.dr-months button,.dr-day{margin:0;padding:0;border:0;background:none;box-shadow:none;color:var(--ds-fg);font:inherit;cursor:pointer;touch-action:manipulation}
.dr-head button{display:grid;place-items:center;flex:none;width:44px;height:44px;min-width:44px;min-height:44px;border-radius:12px}
.dr-head [data-title]{display:flex;align-items:center;justify-content:flex-start;gap:6px;width:auto;min-width:0;margin-inline-end:auto;padding:0 8px;font-size:17px;font-weight:650;white-space:nowrap}
.dr-head [data-title] svg{width:16px;height:16px;color:rgb(var(--ds-ac,var(--ds-ok)))}
.dr-head [data-title][aria-expanded=true] svg{rotate:90deg}
.dr-head button:disabled,.dr-months button:disabled,.dr-day:disabled{opacity:.32;cursor:default}
.dr-week,.dr-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.dr-week span{padding:4px 0 6px;text-align:center;font-size:11px;text-transform:uppercase;font-weight:600;color:var(--ds-fg2);white-space:nowrap;overflow:hidden}
.dr-days{row-gap:2px}
.dr-day{position:relative;z-index:0;display:grid;place-items:center;height:44px;min-width:0;min-height:44px;width:100%;border-radius:0;font-size:18px;font-weight:450;font-variant-numeric:tabular-nums}
/* the range is one band behind the days; its two ends are filled circles */
.dr-day::before,.dr-day::after{content:"";position:absolute;pointer-events:none}
.dr-day::before{z-index:-2;inset:2px 0}
.dr-day::after{z-index:-1;left:50%;top:50%;width:40px;height:40px;margin:-20px 0 0 -20px;box-sizing:border-box;border-radius:50%}
.dr-day[data-in]::before{background:rgba(var(--ds-ac,var(--ds-ok)),.18)}
.dr-day[data-in=start]::before{left:calc(50% - 20px);border-radius:20px 0 0 20px}
.dr-day[data-in=end]::before{right:calc(50% - 20px);border-radius:0 20px 20px 0}
.dr-day[data-in=one]::before{background:none}
.dr-day[data-col="0"]:not([data-in=start])::before{border-top-left-radius:10px;border-bottom-left-radius:10px}
.dr-day[data-col="6"]:not([data-in=end])::before{border-top-right-radius:10px;border-bottom-right-radius:10px}
.dr-day[data-today]::after{border:1px solid rgba(var(--rgb-primary-text-color,255,255,255),.35)}
.dr-day:is([data-in=start],[data-in=end],[data-in=one]){color:rgb(var(--ds-ac-ink,16,21,18));font-weight:700}
.dr-day:is([data-in=start],[data-in=end],[data-in=one])::after{border:0;background:rgb(var(--ds-ac,var(--ds-ok)))}
.dr-months{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding-top:4px}
.dr-months button{min-height:56px;border-radius:14px;font-size:15px;font-weight:550}
.dr-foot{display:flex;align-items:center;gap:8px;padding-top:10px}
.dr-foot span{flex:1 1 auto;min-width:0;text-align:center;font-size:12.5px;line-height:1.25;font-weight:600;color:var(--ds-fg2)}
.dr-foot button{flex:none;display:grid;place-items:center;box-sizing:border-box;height:44px;min-height:44px;margin:0;padding:0 18px;border:1px solid var(--ds-line);border-radius:22px;background:rgba(var(--rgb-primary-text-color,255,255,255),.06);color:var(--ds-fg);font:inherit;font-size:15px;font-weight:550;cursor:pointer}
.dr-foot [data-done]{width:44px;min-width:44px;padding:0;border:0;background:rgb(var(--ds-ac,var(--ds-ok)));color:rgb(var(--ds-ac-ink,16,21,18))}
.dr-foot button:disabled{opacity:.4;cursor:default}
.dr-months button[aria-pressed=true]{background:rgba(var(--ds-ac,var(--ds-ok)),.18)}
.dr-pick button:focus-visible{outline:2px solid rgb(var(--ds-ac,var(--ds-ok)));outline-offset:-2px}
.dr-pick .dr-day:focus-visible{outline:0}.dr-pick .dr-day:focus-visible::after{outline:2px solid var(--ds-fg);outline-offset:-1px}
@media(hover:hover){.dr-head button:not(:disabled):hover,.dr-months button:not(:disabled):hover{background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}}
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
    /* One row that shows the choice (From, To, check and cross) and opens the one calendar that makes it. The hidden
       inputs hold the machine values (YYYY-MM-DD). */
    host.innerHTML = '<div class="dr-editor" role="group" aria-label="' + t("Select date range") + '">'
      + '<div class="dr-field dr-from"><span class="dr-lab">' + t("From") + '</span><button type="button" class="dr-box" data-box="from" data-empty aria-haspopup="dialog" aria-expanded="false"><span class="dr-txt" data-from-txt></span></button>'
      + '<input type="hidden" data-from value="' + start + '"></div>'
      + '<div class="dr-field dr-to"><span class="dr-lab">' + t("To") + '</span><button type="button" class="dr-box" data-box="to" data-empty aria-haspopup="dialog" aria-expanded="false"><span class="dr-txt" data-to-txt></span></button>'
      + '<input type="hidden" data-to value="' + end + '"></div>'
      + '<button type="button" class="dr-btn" data-apply disabled aria-label="' + t("Apply") + '" title="' + t("Apply") + '">' + CHECK + '</button>'
      + '<button type="button" class="dr-btn" data-cancel aria-label="' + t("Cancel") + '" title="' + t("Cancel") + '">' + CROSS + '</button>'
      + '<div class="dr-pick" data-pick role="dialog" aria-label="' + t("Select date range") + '" lang="' + (lang || "en") + '"></div>'
      + ((opts.quick || []).length ? '<div class="dr-quick">' + opts.quick.map((q, i) => '<button type="button" data-quick="' + i + '" aria-pressed="' + !!q.on + '">' + q.label + "</button>").join("") + "</div>" : "")
      + '<p class="dr-note"><b data-days></b><span class="dr-year" data-year></span><span data-note role="status"></span></p></div>';
    const box = host.firstElementChild, from = box.querySelector("[data-from]"), to = box.querySelector("[data-to]"),
      note = box.querySelector("[data-note]"), count = box.querySelector("[data-days]"), apply = box.querySelector("[data-apply]"),
      year = box.querySelector("[data-year]"), fromTxt = box.querySelector("[data-from-txt]"), toTxt = box.querySelector("[data-to-txt]"),
      fromBox = box.querySelector('[data-box="from"]'), toBox = box.querySelector('[data-box="to"]');
    let busy = false, problem = "";
    /* The year lives in the supporting line; a range that crosses a year carries it in both fields instead. */
    const paint = () => {
      const a = dayNo(from.value), b = dayNo(to.value), cross = Number.isFinite(a) && Number.isFinite(b) && new Date(a * 864e5).getUTCFullYear() !== new Date(b * 864e5).getUTCFullYear();
      fromTxt.textContent = short(from.value, lang, cross, fmt) || "—";
      toTxt.textContent = short(to.value, lang, cross, fmt) || "—";
      fromBox.toggleAttribute("data-empty", !short(from.value, lang, cross, fmt));
      toBox.toggleAttribute("data-empty", !short(to.value, lang, cross, fmt));
      const ya = Number.isFinite(a) ? new Date(a * 864e5).getUTCFullYear() : null, yb = Number.isFinite(b) ? new Date(b * 864e5).getUTCFullYear() : null;
      fromBox.toggleAttribute("data-next", !from.value);
      toBox.toggleAttribute("data-next", !!from.value && !to.value);
      year.textContent = cross ? ya + " – " + yb : yb === null ? "" : String(yb);
    };
    const check = () => {
      const f = from.value, e = to.value, n = days(f, e);
      const open = !f || !e; /* still choosing: a hint, not a mistake */
      let bad = "";
      if (open) bad = t("Select both dates.");
      else if (e > today) bad = t("Future dates are not available.");
      else if (days(f, e) > MAX_DAYS) bad = t("The date range is too long.");
      count.textContent = n > 0 && !bad ? t("{0} days selected", n) : "";
      paint();
      note.textContent = bad;
      note.parentElement.toggleAttribute("data-bad", !!bad && !open);
      problem = open ? "" : bad;
      apply.disabled = !!bad || busy;
      return !bad;
    };
    /* The calendar. A tap on a finished range (or on none) starts a new one; the next tap ends it, and an earlier day
       becomes the start, so the order of the two taps never matters. */
    const pick = box.querySelector("[data-pick]"), dayIso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
    const allowed = (n) => n <= dayNo(today) && !(n < dayNo(min)); /* no min: the comparison with NaN is false */
    /* an instant that falls on this calendar day in the zone the formatter prints, so a name never moves by a day */
    const stamp = (n) => [12, 0, 23].map((h) => n * 864e5 + h * 36e5).find((at) => zoneDay(fmt?.displayTimeZone, at) === dayIso(n)) ?? n * 864e5 + 432e5;
    const name = (kind, n, options) => { try { return (fmt?.[kind] && fmt[kind](stamp(n))) || new Intl.DateTimeFormat(lang || "en", { timeZone: "UTC", ...options }).format(new Date(n * 864e5)); } catch (_) { return dayIso(n); } };
    const digits = (n) => fmt?.num?.(n, 0) || String(n);
    const fullName = (n) => fmt?.dateLabel?.(dayIso(n), { month: "long", year: true, weekday: "long" }) || short(dayIso(n), lang, true);
    const monthStart = (y, m) => Date.UTC(y, m, 1) / 864e5;
    let cursor = dayNo(end || start || today), months = false; /* cursor: the day the keyboard stands on; its month is the one shown */
    const draw = (focus) => {
      const at = new Date(cursor * 864e5), y = at.getUTCFullYear(), m = at.getUTCMonth(), first = monthStart(y, m), after = monthStart(y, m + 1);
      const back = months ? monthStart(y, 0) - 1 : first - 1, next = months ? monthStart(y + 1, 0) : after;
      const step = (dir, n, text) => '<button type="button" data-step="' + dir + '" aria-label="' + t(text) + '"' + (allowed(n) ? "" : " disabled") + ">" + chevron(dir) + "</button>";
      let html = '<div class="dr-head"><button type="button" data-title aria-expanded="' + months + '" aria-live="polite">' + (months ? name("year", first, { year: "numeric" }) : name("monthYear", first, { month: "long", year: "numeric" })) + chevron(1) + "</button>"
        + step(-1, back, months ? "Earlier" : "Previous month") + step(1, next, months ? "Later" : "Next month") + "</div>";
      if (months) {
        html += '<div class="dr-months">';
        for (let i = 0; i < 12; i++) {
          const a = monthStart(y, i), z = monthStart(y, i + 1) - 1;
          html += '<button type="button" data-month="' + i + '" aria-pressed="' + (i === m) + '"' + (a <= dayNo(today) && !(z < dayNo(min)) ? "" : " disabled") + ">" + name("monthShort", a, { month: "short" }) + "</button>";
        }
        html += "</div>";
      } else {
        const mondayBased = (new Date(first * 864e5).getUTCDay() + 6) % 7, lead = fmt?.weekOffset ? fmt.weekOffset(mondayBased) : mondayBased;
        const a = dayNo(from.value), b = Number.isFinite(dayNo(to.value)) ? dayNo(to.value) : a;
        html += '<div class="dr-week" aria-hidden="true">';
        for (let i = 0; i < 7; i++) html += "<span>" + name("weekdayShort", first - lead + i, { weekday: "short" }) + "</span>";
        html += '</div><div class="dr-days">';
        for (let n = first; n < after; n++) {
          const inside = n >= a && n <= b, part = !inside ? "" : a === b ? "one" : n === a ? "start" : n === b ? "end" : "mid";
          html += '<button type="button" class="dr-day" data-day="' + dayIso(n) + '" data-col="' + (lead + n - first) % 7 + '" tabindex="' + (n === cursor ? 0 : -1) + '" aria-pressed="' + inside + '" aria-label="' + fullName(n) + '"'
            + (part ? ' data-in="' + part + '"' : "") + (dayIso(n) === today ? ' data-today aria-current="date"' : "") + (n === first && lead ? ' style="grid-column-start:' + (lead + 1) + '"' : "") + (allowed(n) ? "" : " disabled") + ">" + digits(n - first + 1) + "</button>";
        }
        html += "</div>";
      }
      html += '<div class="dr-foot"><button type="button" data-reset' + (from.value ? "" : " disabled") + ">" + t("Reset") + '</button><span role="status">' + (problem || (to.value ? label(from.value, to.value, lang, tz, false, fmt) : ""))
        + '</span><button type="button" data-done aria-label="' + t("Apply") + '" title="' + t("Apply") + '"' + (apply.disabled ? " disabled" : "") + ">" + CHECK + "</button></div>";
      pick.innerHTML = html;
      if (focus) pick.querySelector(focus)?.focus({ preventScroll: true });
    };
    const clamp = (n) => { const low = dayNo(min); return Math.min(dayNo(today), Number.isFinite(low) ? Math.max(low, n) : n); };
    /* the same day in another month, or that month's last day */
    const shift = (count) => { const at = new Date(cursor * 864e5), y = at.getUTCFullYear(), m = at.getUTCMonth() + count; cursor = clamp(Math.min(monthStart(y, m) + at.getUTCDate() - 1, monthStart(y, m + 1) - 1)); };
    const choose = (value) => {
      if (!from.value || to.value) { from.value = value; to.value = ""; }
      else if (dayNo(value) < dayNo(from.value)) { to.value = from.value; from.value = value; }
      else to.value = value;
      cursor = dayNo(value); check(); draw('[data-day="' + value + '"]');
    };
    pick.addEventListener("click", (event) => {
      const node = event.target.closest("button");
      if (!node || node.disabled || busy) return;
      if (node.dataset.day) choose(node.dataset.day);
      else if (node.dataset.step) { shift(Number(node.dataset.step) * (months ? 12 : 1)); draw('[data-step="' + node.dataset.step + '"]'); }
      else if (node.dataset.month) { shift(Number(node.dataset.month) - new Date(cursor * 864e5).getUTCMonth()); months = false; draw("[data-title]"); }
      else if ("reset" in node.dataset) { from.value = to.value = ""; check(); draw('[tabindex="0"]'); }
      else if ("done" in node.dataset) { hide(); apply.click(); }
      else { months = !months; draw("[data-title]"); }
    });
    /* The floating window: under the fields when it fits there, else above them, else as low as the screen allows. The
       browser closes it on a tap outside and with Escape; the dates chosen so far stay in the fields. */
    const floating = typeof pick.showPopover === "function";
    const shown = () => floating && pick.matches(":popover-open");
    let up = false; /* open until its toggle event: the browser may close it before Escape reaches the page */
    let roots = [];
    /* Escape closes only the calendar: heard on the window first, because the card closes its own sheet on it */
    const escape = (event) => { if (event.key !== "Escape" || !up || !box.isConnected) return; event.preventDefault(); event.stopPropagation(); hide(); fromBox.focus({ preventScroll: true }); };
    const follow = (on) => {
      window.removeEventListener("keydown", escape, true); window.removeEventListener("resize", place); roots.forEach((root) => root.removeEventListener("scroll", place, true)); roots = [];
      if (!on) return;
      window.addEventListener("keydown", escape, true); window.addEventListener("resize", place);
      /* a scroll inside a shadow root is not heard outside it */
      for (let node = box; node; node = node.getRootNode().host) { const root = node.getRootNode(); roots.push(root); root.addEventListener("scroll", place, true); }
    };
    const place = () => {
      if (!shown()) { follow(false); return; } /* closed, or its page was painted again */
      const a = fromBox.getBoundingClientRect(), b = toBox.getBoundingClientRect(), view = window.visualViewport, high = view?.height || innerHeight, top = (view?.offsetTop || 0) + 8, bottom = top + high - 16;
      pick.style.maxHeight = high - 16 + "px";
      const w = pick.offsetWidth, h = pick.offsetHeight;
      pick.style.left = Math.max(8, Math.min((a.left + b.right - w) / 2, document.documentElement.clientWidth - w - 8)) + "px";
      pick.style.top = (a.bottom + 8 + h <= bottom ? a.bottom + 8 : a.top - 8 - h >= top ? a.top - 8 - h : Math.max(top, bottom - h)) + "px";
    };
    const hide = () => { if (shown()) pick.hidePopover(); up = false; };
    const show = () => {
      if (busy || !box.isConnected) return;
      if (floating && !shown()) { months = false; cursor = dayNo(to.value || from.value) || clamp(cursor); draw(); pick.showPopover(); up = true; follow(true); }
      place(); pick.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
    };
    if (floating) {
      pick.setAttribute("popover", "auto");
      pick.addEventListener("toggle", () => { const open = up = shown(); if (!open) follow(false); [fromBox, toBox].forEach((node) => node.setAttribute("aria-expanded", open)); });
      /* a finger on the calendar never drags the window under it */
      ["pointerdown", "touchstart", "touchmove"].forEach((type) => pick.addEventListener(type, (event) => event.stopPropagation(), { passive: true }));
    }
    [fromBox, toBox].forEach((node) => node.addEventListener("click", show));
    pick.addEventListener("keydown", (event) => {
      if (!event.target.dataset.day) return;
      const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key], page = { PageUp: -1, PageDown: 1 }[event.key];
      if (!move && !page) return;
      event.preventDefault(); event.stopPropagation();
      if (page) shift(page); else cursor = clamp(cursor + move);
      draw('[data-day="' + dayIso(cursor) + '"]');
    });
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
    check(); draw();
    return { focus: show, destroy: () => { hide(); follow(false); host.innerHTML = ""; } };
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
