/* One formatter per zone: building an Intl.DateTimeFormat is slow (milliseconds on a phone) and day starts are asked for hundreds of times. */
const calendarZoneFormats=new Map();
function calendarZoneFields(timezone,stamp,withTime=false){
  const key=(withTime?'t':'d')+timezone;let format=calendarZoneFormats.get(key);
  if(!format){format=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,...(withTime?{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}:{}),year:'numeric',month:'2-digit',day:'2-digit'});calendarZoneFormats.set(key,format);}
  return Object.fromEntries(format.formatToParts(new Date(stamp)).map(part=>[part.type,part.value]));
}
function haCalendarDay(now, timezone, offset=0) {
  if(!timezone)return NaN;
  const fields=(stamp,withTime=false)=>calendarZoneFields(timezone,stamp,withTime);
  const today=fields(now),date=new Date(Date.UTC(+today.year,+today.month-1,+today.day+offset)),target=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate());
  let guess=target;for(let i=0;i<3;i++){const local=fields(guess,true);guess+=target-Date.UTC(+local.year,+local.month-1,+local.day,+local.hour,+local.minute,+local.second);}
  return guess;
}

/* The currency sign of the Home Assistant currency (for example a euro, dollar or krona sign), so no screen has a fixed sign. */
function currencySymbol(currency, lang = "en") {
  const code = String(currency || "EUR").toUpperCase();
  try { return new Intl.NumberFormat(lang, { style: "currency", currency: code }).formatToParts(0).find((p) => p.type === "currency")?.value || code; }
  catch (_) { return code; }
}
/* A missing amount stays missing: null, an empty field and a non-number are unknown, never a zero. */
function moneyValue(value) {
  if (value === null || value === undefined || value === "") return NaN;
  return Number(value);
}
/* Shared Home Assistant locale facts. hass.locale is the profile: language, number/date/time format and time-zone
   choice. hass.language and hass.config.time_zone are only fallbacks when a profile value is missing. */
function haLocaleInfo(hass) {
  const l = (hass && hass.locale) || {};
  const lang = l.language || (hass && hass.language) || "en";
  return { lang, locale: lang === "el" ? "el-GR" : lang };
}
function haDateFormat(hass) {
  return (hass && hass.locale && hass.locale.date_format) || "language";
}
function haTimeFormat(hass) {
  return (hass && hass.locale && hass.locale.time_format) || "language";
}
/* Home Assistant's own 12/24-hour decision (frontend use_am_pm): explicit 12 or 24 wins; otherwise the language's
   (or, for "system", the browser's) resolved hour cycle decides. */
function haUseAmPm(hass) {
  const tf = haTimeFormat(hass);
  if (tf === "12") return true;
  if (tf === "24") return false;
  const testLanguage = tf === "language" ? haLocaleInfo(hass).locale : undefined;
  try { return !!new Intl.DateTimeFormat(testLanguage, { hour: "numeric" }).resolvedOptions().hour12; }
  catch (_) { return false; }
}
/* Home Assistant's number-formatting preference as an Intl locale: a user may format numbers differently from the
   interface language (1,234.56 or 1.234,56), and every number this card prints follows that choice. */
function haNumberLocale(hass, fallback = "en") {
  const l = (hass && hass.locale) || {}, lang = l.language || (hass && hass.language) || fallback;
  const kinds = { comma_decimal: "en-US", decimal_comma: "de-DE", space_comma: "fr-FR", apostrophe_decimal: "de-CH", quote_decimal: "de-CH" };
  return kinds[l.number_format] || (lang === "el" ? "el-GR" : lang);
}
/* A number as Home Assistant formats numbers (same value, only the presentation changes). */
function haNumber(hass, value, digits = 0, min = 0) {
  const num = moneyValue(value);
  if (!Number.isFinite(num)) return "";
  try { return new Intl.NumberFormat(haNumberLocale(hass), { minimumFractionDigits: min, maximumFractionDigits: digits }).format(num); }
  catch (_) { return String(num); }
}
/* Parse a calendar day (YYYY-MM-DD) without turning it into a UTC instant. Returns null for a missing or invalid day. */
function haIsoDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? "").trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const stamp = new Date(Date.UTC(y, mo - 1, d));
  if (stamp.getUTCFullYear() !== y || stamp.getUTCMonth() !== mo - 1 || stamp.getUTCDate() !== d) return null;
  return { y, mo, d, stamp };
}
/* A calendar date (YYYY-MM-DD) shown as the day it names: it is never parsed as UTC instant, so a maintenance date of
   4 December stays 4 December in every time zone and browser. The order follows the Home Assistant date format, even
   when that differs from the interface language (an English interface with a DD/MM/YYYY preference). */
function haDateOnly(iso, hass, long = false) {
  const day = haIsoDay(iso);
  if (!day) return "";
  const { locale: langLocale } = haLocaleInfo(hass), df = haDateFormat(hass);
  if (long) return haDateLabel(iso, hass, { month: "long", year: true });
  if (df === "DMY" || df === "MDY" || df === "YMD") {
    const pad = (value) => String(Number(value)).padStart(2, "0");
    if (df === "DMY") return `${pad(day.d)}/${pad(day.mo)}/${String(day.y).padStart(4, "0")}`;
    if (df === "MDY") return `${pad(day.mo)}/${pad(day.d)}/${String(day.y).padStart(4, "0")}`;
    return `${String(day.y).padStart(4, "0")}/${pad(day.mo)}/${pad(day.d)}`;
  }
  try {
    const locale = df === "system" ? undefined : langLocale;
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", year: "numeric", timeZone: "UTC" }).format(day.stamp);
  } catch (_) { return `${String(day.d).padStart(2, "0")}/${String(day.mo).padStart(2, "0")}/${day.y}`; }
}
/* A named calendar date label (short or long month, optional weekday/year), used by compact lists, schedules and
   date-range controls. The day never shifts. Explicit DMY/MDY/YMD orders are kept even when they differ from the
   language; a YMD label carries the year so its order is clear. */
function haDateLabel(iso, hass, opts = {}) {
  const day = haIsoDay(iso);
  if (!day) return "";
  const { locale: langLocale } = haLocaleInfo(hass), df = haDateFormat(hass);
  const month = opts.month || "short", withYear = !!opts.year, weekday = opts.weekday || "";
  const weekdayFmt = weekday ? new Intl.DateTimeFormat(langLocale, { weekday, timeZone: "UTC" }) : null;
  const monthFmt = new Intl.DateTimeFormat(langLocale, { month, timeZone: "UTC" });
  const dayFmt = new Intl.DateTimeFormat(langLocale, { day: "numeric", timeZone: "UTC" });
  const yearFmt = new Intl.DateTimeFormat(langLocale, { year: "numeric", timeZone: "UTC" });
  const wd = weekdayFmt ? weekdayFmt.format(day.stamp) : "";
  if (df === "DMY" || df === "MDY" || df === "YMD") {
    const d = dayFmt.format(day.stamp), m = monthFmt.format(day.stamp), y = yearFmt.format(day.stamp);
    const core = df === "DMY" ? `${d} ${m}${withYear ? ` ${y}` : ""}` : df === "MDY" ? `${m} ${d}${withYear ? `, ${y}` : ""}` : `${y} ${m} ${d}`;
    return wd ? `${wd}, ${core}` : core;
  }
  try {
    const locale = df === "system" ? undefined : langLocale;
    return new Intl.DateTimeFormat(locale, { day: "numeric", month, ...(withYear ? { year: "numeric" } : {}), ...(weekday ? { weekday } : {}), timeZone: "UTC" }).format(day.stamp);
  } catch (_) { return wd ? `${wd}, ${day.d} ${month}` : `${day.d} ${month}`; }
}
/* A stored time of day ("HH:MM") shown in the Home Assistant time format, language and 12/24-hour choice. No zone
   conversion is applied: a schedule time is a wall-clock value in the Home Assistant time zone. */
function haClock(hhmm, hass) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || "").trim());
  if (!m) return "";
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return "";
  const { locale: langLocale } = haLocaleInfo(hass), ampm = haUseAmPm(hass);
  const o = { hour: ampm ? "numeric" : "2-digit", minute: "2-digit", hourCycle: ampm ? "h12" : "h23", timeZone: "UTC" };
  try { return new Intl.DateTimeFormat(langLocale, o).format(new Date(Date.UTC(2026, 0, 1, h, mi))); }
  catch (_) { return String(hhmm); }
}
/* The calendar day of a timestamp in the Home Assistant configured zone, as YYYY-MM-DD (machine-readable value). */
function haDayIso(t, hass, offset = 0) {
  const time = Number(t);
  if (!Number.isFinite(time)) return "";
  const zone = hass && hass.config && hass.config.time_zone;
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(time)).map((x) => [x.type, x.value]));
    const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + offset));
    if (!Number.isFinite(d.getTime())) return "";
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  } catch (_) {
    const d = new Date(time);
    if (!Number.isFinite(d.getTime())) return "";
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
}
/* Money in the Home Assistant currency, or in a currency recorded with an older amount (never relabelled). The symbol and its
   placement come from the currency itself and the precision from the amount's kind, so no screen has a fixed sign. */
function haMoney(hass, value, currency, digits) {
  const code = String(currency || (hass && hass.config && hass.config.currency) || "EUR").toUpperCase(), num = moneyValue(value);
  if (!Number.isFinite(num)) return "";
  const opts = { style: "currency", currency: code, ...(digits ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : {}) };
  try { return new Intl.NumberFormat(haNumberLocale(hass), opts).format(num); }
  catch (_) {
    try { return new Intl.NumberFormat(haNumberLocale(hass), { maximumFractionDigits: digits || 2 }).format(num) + " " + code; }
    catch (_) { return String(num) + " " + code; }
  }
}
/* Home Assistant's profile setting hass.locale.time_zone is a choice, not a zone: "server" (the configured zone) or
   "local" (the browser's own zone). Passing it to Intl throws a RangeError, which left every date and time blank on a
   real installation. Only a real IANA name is used as given; "local" uses the device zone (undefined). */
function haDisplayZone(hass) {
  const choice = hass?.locale?.time_zone, server = hass?.config?.time_zone || undefined;
  if (!choice || choice === "server") return server;
  if (choice === "local") return undefined;
  try { new Intl.DateTimeFormat("en", { timeZone: choice }); return choice; } catch (_) { return server; }
}
/* The first day of the week chosen in Home Assistant, 0 = Monday ... 6 = Sunday. "language" follows the language, as Home Assistant does;
   without the setting (an older Home Assistant) weeks start on Monday. For totals and calendars only: a schedule's days are stored values. */
function haFirstWeekday(hass) {
  const choice = hass?.locale?.first_weekday, at = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].indexOf(choice);
  if (at >= 0 || choice !== "language") return Math.max(0, at);
  const lang = hass?.locale?.language || hass?.language || "en";
  try { const own = new Intl.Locale(lang), info = own.getWeekInfo?.() || own.weekInfo; if (info?.firstDay) return (info.firstDay + 6) % 7; } catch (_) { /* the plain answer below */ }
  return /^en(-US)?$/i.test(lang) ? 6 : 0;
}
function haFmt(hass) {
  const { locale: langLocale } = haLocaleInfo(hass), df = haDateFormat(hass), tf = haTimeFormat(hass), ampm = haUseAmPm(hass);
  /* Home Assistant's configured (operational) time zone drives daily aggregation and day boundaries; the effective
     frontend display time-zone preference, when Home Assistant exposes one, drives timestamp presentation only. */
  const tz = hass?.config?.time_zone, displayTz = haDisplayZone(hass);
  /* system means the browser/device locale for that field; language means the Home Assistant language. */
  const dl = df === "system" ? undefined : langLocale;
  const zone = displayTz ? { timeZone: displayTz } : {};
  const symbol = currencySymbol(hass?.config?.currency, haLocaleInfo(hass).locale);
  const valid = (t) => { const d = new Date(t); return Number.isFinite(d.getTime()) ? d : null; };
  /* Regional presentation that does not depend on the operational time zone: a calendar date, a number and money. */
  const regional = { symbol, numberLocale: haNumberLocale(hass), dateOnly: (iso, long) => haDateOnly(iso, hass, long),
    dateLabel: (iso, opts) => haDateLabel(iso, hass, opts), clock: (hhmm) => haClock(hhmm, hass), dayIso: (t, offset) => haDayIso(t, hass, offset),
    weekOffset: (weekday) => (weekday - haFirstWeekday(hass) + 7) % 7, /* days since the week began; weekday: 0 = Monday */
    weekdayShort: (t) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(dl, { weekday: "short", ...zone }).format(d); } catch (_) { return ""; } },
    weekdayLong: (t) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(dl, { weekday: "long", ...zone }).format(d); } catch (_) { return ""; } },
    monthShort: (t) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(dl, { month: "short", ...zone }).format(d); } catch (_) { return ""; } },
    monthLong: (t) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(dl, { month: "long", ...zone }).format(d); } catch (_) { return ""; } },
    dayNumeric: (t) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(dl, { day: "numeric", ...zone }).format(d); } catch (_) { return ""; } },
    monthYear: (t) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(dl, { month: "long", year: "numeric", ...zone }).format(d); } catch (_) { return ""; } },
    num: (value, digits, min) => haNumber(hass, value, digits, min), money: (value, currency, digits) => haMoney(hass, value, currency, digits) };
  if(!tz)return {hm:()=>"—",dm:()=>"—",wdm:()=>"—",wdh:()=>"—",date:()=>"—",dt:()=>"—",wd:()=>"—",timeZone:undefined,displayTimeZone:undefined,dayStart:()=>NaN,hour:()=>NaN,...regional};
  const timeOpts = (seconds) => { const o = { hour: ampm ? "numeric" : "2-digit", minute: "2-digit", hourCycle: ampm ? "h12" : "h23" }; if (seconds === true) o.second = "2-digit"; return o; };
  const hm = (t, seconds = false) => { const d = valid(t); if (!d) return ""; try { return new Intl.DateTimeFormat(langLocale, { ...timeOpts(seconds), ...zone }).format(d); } catch (_) { return ""; } };
  const dm = (t, long = false) => { const d = valid(t); if (!d) return "";
    try {
      if (df === "DMY" || df === "MDY" || df === "YMD") {
        const day = new Intl.DateTimeFormat(langLocale, { day: "numeric", ...zone }).format(d);
        const mon = new Intl.DateTimeFormat(langLocale, { month: long ? "long" : "short", ...zone }).format(d);
        if (df === "DMY") return `${day} ${mon}`;
        if (df === "MDY") return `${mon} ${day}`;
        const yr = new Intl.DateTimeFormat(langLocale, { year: "numeric", ...zone }).format(d);
        return `${yr} ${mon} ${day}`;
      }
      return new Intl.DateTimeFormat(dl, { day: "numeric", month: long ? "long" : "short", ...zone }).format(d);
    } catch (_) { return ""; } };
  const wdm = (t) => { const d = valid(t); if (!d) return ""; try {
    if (df === "DMY" || df === "MDY" || df === "YMD") return `${regional.weekdayLong(t)}, ${dm(t, true)}`;
    return new Intl.DateTimeFormat(dl, { weekday: "long", day: "numeric", month: "long", ...zone }).format(d);
  } catch (_) { return dm(t, true); } };
  const date = (t) => { const d = valid(t); if (!d) return "";
    try {
      if (df === "DMY" || df === "MDY" || df === "YMD") {
        const p = Object.fromEntries(new Intl.DateTimeFormat(langLocale, { day: "2-digit", month: "2-digit", year: "numeric", ...zone }).formatToParts(d).map((x) => [x.type, x.value]));
        return df === "DMY" ? `${p.day}/${p.month}/${p.year}` : df === "MDY" ? `${p.month}/${p.day}/${p.year}` : `${p.year}/${p.month}/${p.day}`;
      }
      return new Intl.DateTimeFormat(dl, { day: "2-digit", month: "2-digit", year: "numeric", ...zone }).format(d);
    } catch (_) { return ""; } };
  const dt = (t) => { const d = valid(t); if (!d) return "";
    try {
      if (df !== "DMY" && df !== "MDY" && df !== "YMD" && tf !== "system") {
        const loc = df === "system" ? undefined : langLocale;
        return new Intl.DateTimeFormat(loc, { weekday: "short", day: "numeric", month: "short", ...timeOpts(false), ...zone }).format(d);
      }
      const wd = regional.weekdayShort(t), day = dm(t), time = hm(t);
      return [wd ? `${wd}, ${day}` : day, time].filter(Boolean).join(", ");
    } catch (_) { return ""; } };
  const wd = (t) => { const d = valid(t); if (!d) return ""; const w = regional.weekdayShort(t), time = hm(t); return w && time ? `${w}, ${time}` : (w || time); };
  return { hm, dm, wdm, wdh: dt, date, dt, wd, timeZone: tz, displayTimeZone: displayTz, ...regional, dayStart:(t,offset=0)=>haCalendarDay(t,tz,offset), hour:t=>Number(new Intl.DateTimeFormat("en",{hour:"numeric",hourCycle:"h23",...(tz?{timeZone:tz}:{})}).format(new Date(t))) };
}
/* ── Kilometres or miles ──
   A car counts in the unit of its own odometer; without one, in the unit of Home Assistant. A sensor's own number is never converted
   (100 on a mile car is 100 mi). `k` turns a figure the backend keeps in kilometres into this unit, and a limit written in kilometres too.
   `t` is the translation for this car. In every language "km" is the same sign, so a mile car reads the translated sentence with "mi" in
   its place; a sentence with the word itself ("kilometres") has its own wording under the same key: MILE_WORDS here for English, `miles`
   in the language files. A km car always gets exactly the plain translation. */
const MILES_PER_KM = 0.621371192;
const MILE_WORDS = {
  "Km": "Miles",
  "Every how many kilometres": "Every how many miles",
  "Kilometres before": "Miles before",
  "Kilometres before the service": "Miles before the service",
  "Remind me when this many kilometres are left": "Remind me when this many miles are left",
  "Enter the mileage as a whole number of kilometres": "Enter the mileage as a whole number of miles",
  "Kilometres you really drive per 1% of battery": "Miles you really drive per 1% of battery",
  "Petrol used in this period divided by all its kilometres, including the electric ones.": "Petrol used in this period divided by all its miles, including the electric ones.",
  "When the fuel range falls below this many kilometers.": "When the fuel range falls below this many miles.",
  "0 = automatic (940 km for the hybrid). Enter a positive value to override.": "0 = automatic (584 mi for the hybrid). Enter a positive value to override.",
  "The car does not report its kilometres, so there are no trips.": "The car does not report its miles, so there are no trips.",
};
const isMiles = (unit) => /^mi(les?)?$/i.test(String(unit || "").trim());
function inMiles(text) {
  return String(text).replace(/(?<![\p{L}\p{N}_])km\/(?:h(?![\p{L}\p{N}_])|\u03ce\.)/gu, "mph").replace(/(?<![\p{L}\p{N}_])km(?![\p{L}\p{N}_])/gu, "mi");
}
/* `from(unit)`: what a number of another distance sensor is multiplied by to be in the car's own unit. 1 when it already is, or does not say. */
const isKm = (unit) => /^(km|kilomet(er|re)s?)$/i.test(String(unit || "").trim());
function haUnits(hass, unit) {
  if (!(unit ? isMiles(unit) : hass?.config?.unit_system?.length === "mi")) return { miles: false, d: "km", v: "km/h", per: "100 km", k: 1, from: (other) => (isMiles(other) ? 1 / MILES_PER_KM : 1), t: (text, ...a) => T(text, ...a) };
  const t = (text, ...a) => {
    const own = I18N.miles ? I18N.miles[text] : MILE_WORDS[text], shown = own ?? inMiles(T(text));
    return a.length ? shown.replace(/\{(\d+)\}/g, (m, i) => (a[i] ?? "")) : shown;
  };
  return { miles: true, d: "mi", v: "mph", per: "100 mi", k: MILES_PER_KM, from: (other) => (isKm(other) ? MILES_PER_KM : 1), t };
}
