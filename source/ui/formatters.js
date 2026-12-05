function haCalendarDay(now, timezone, offset=0) {
  if(!timezone)return NaN;
  const fields=(stamp,withTime=false)=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,...(withTime?{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}:{}),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(stamp)).map(part=>[part.type,part.value]));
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
/* Home Assistant's number-formatting preference as an Intl locale: a user may format numbers differently from the
   interface language (1,234.56 or 1.234,56), and every number this card prints follows that choice. */
function haNumberLocale(hass, fallback = "en") {
  const l = (hass && hass.locale) || {}, lang = l.language || (hass && hass.language) || fallback;
  const kinds = { comma_decimal: "en-US", decimal_comma: "de-DE", space_comma: "fr-FR", apostrophe_decimal: "de-CH" };
  return kinds[l.number_format] || (lang === "el" ? "el-GR" : lang);
}
/* A number as Home Assistant formats numbers (same value, only the presentation changes). */
function haNumber(hass, value, digits = 0, min = 0) {
  const num = moneyValue(value);
  if (!Number.isFinite(num)) return "";
  try { return new Intl.NumberFormat(haNumberLocale(hass), { minimumFractionDigits: min, maximumFractionDigits: digits }).format(num); }
  catch (_) { return String(num); }
}
/* A calendar date (YYYY-MM-DD) shown as the day it names: it is never parsed as a UTC instant, so a maintenance date of
   4 December stays 4 December in every time zone and browser. The order follows the Home Assistant date format, even when
   that differs from the interface language (an English interface with a DD/MM/YYYY preference). */
function haDateOnly(iso, hass, long = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return "";
  const l = (hass && hass.locale) || {}, lang = l.language || (hass && hass.language) || "en", df = l.date_format || "language";
  const locale = lang === "el" ? "el-GR" : lang, day = m[3], month = m[2], year = m[1];
  const pad = (value) => String(Number(value)).padStart(2, "0");
  try {
    if (!long && df === "DMY") return `${pad(day)}/${pad(month)}/${year}`;
    if (!long && df === "MDY") return `${pad(month)}/${pad(day)}/${year}`;
    if (!long && df === "YMD") return `${year}/${pad(month)}/${pad(day)}`;
    const stamp = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return new Intl.DateTimeFormat(locale, { day: "numeric", month: long ? "long" : "numeric", year: "numeric", timeZone: "UTC" }).format(stamp);
  } catch (_) { return `${pad(day)}/${pad(month)}/${year}`; }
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
function haFmt(hass) {
  const l = (hass && hass.locale) || {}, lang = l.language || (hass && hass.language) || "en", tf = l.time_format || "language", df = l.date_format || "language";
  /* Home Assistant's configured (operational) time zone drives daily aggregation and day boundaries; the effective
     frontend display time-zone preference, when Home Assistant exposes one, drives timestamp presentation only. */
  const tz = hass?.config?.time_zone, displayTz = haDisplayZone(hass);
  const tl = tf === "system" ? undefined : lang, dl = df === "system" ? undefined : lang;
  const symbol = currencySymbol(hass?.config?.currency, lang);
  /* Regional presentation that does not depend on the operational time zone: a calendar date, a number and money. */
  const regional = { symbol, numberLocale: haNumberLocale(hass), dateOnly: (iso, long) => haDateOnly(iso, hass, long),
    num: (value, digits, min) => haNumber(hass, value, digits, min), money: (value, currency, digits) => haMoney(hass, value, currency, digits) };
  if(!tz)return {hm:()=>"—",dm:()=>"—",wdm:()=>"—",wdh:()=>"—",date:()=>"—",timeZone:undefined,dayStart:()=>NaN,hour:()=>NaN,...regional};
  const hm = (t, seconds=false) => { const o = { hour: tf === "12" ? "numeric" : "2-digit", minute: "2-digit" }; if(seconds===true)o.second="2-digit"; if (displayTz) o.timeZone = displayTz; if (tf === "12") o.hour12 = true; else if (tf === "24") { o.hourCycle = "h23"; } try { return new Date(t).toLocaleTimeString(tl, o); } catch (_) { return ""; } };
  const dm = (t, long) => { const o = { day: "numeric", month: long ? "long" : "short" }; if (displayTz) o.timeZone = displayTz;
    try { const p = new Intl.DateTimeFormat(dl, o).formatToParts(new Date(t)), d = (p.find((x) => x.type === "day") || {}).value, m = (p.find((x) => x.type === "month") || {}).value;
      if (d && m && (df === "MDY" || df === "YMD")) return `${m} ${d}`; if (d && m && df === "DMY") return `${d} ${m}`; return new Intl.DateTimeFormat(dl, o).format(new Date(t)); } catch (_) { return ""; } };
  const wdm = (t) => { try { return `${new Intl.DateTimeFormat(dl, displayTz ? { weekday: "long", timeZone: displayTz } : { weekday: "long" }).format(new Date(t))}, ${dm(t, true)}`; } catch (_) { return dm(t, true); } };
  const wdh = (t) => { try { return `${new Intl.DateTimeFormat(dl, displayTz ? { weekday: "short", day: "numeric", timeZone: displayTz } : { weekday: "short", day: "numeric" }).format(new Date(t))} ${hm(t)}`; } catch (_) { return hm(t); } };
  const date=(t)=>{const options={day:'2-digit',month:'2-digit',year:'numeric',...(displayTz?{timeZone:displayTz}:{})};try{const formatter=new Intl.DateTimeFormat(dl,options),parts=formatter.formatToParts(new Date(t)),get=type=>parts.find(part=>part.type===type)?.value||'';return df==='DMY'?`${get('day')}/${get('month')}/${get('year')}`:df==='MDY'?`${get('month')}/${get('day')}/${get('year')}`:df==='YMD'?`${get('year')}/${get('month')}/${get('day')}`:formatter.format(new Date(t));}catch(_){return '';}};
  return { hm, dm, wdm, wdh, date, timeZone:tz, displayTimeZone:displayTz, ...regional, dayStart:(t,offset=0)=>haCalendarDay(t,tz,offset), hour:t=>Number(new Intl.DateTimeFormat("en",{hour:"numeric",hourCycle:"h23",...(tz?{timeZone:tz}:{})}).format(new Date(t))) };
}
