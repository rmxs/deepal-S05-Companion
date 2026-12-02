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
function haFmt(hass) {
  const l = (hass && hass.locale) || {}, lang = l.language || (hass && hass.language) || "en", tf = l.time_format || "language", df = l.date_format || "language";
  const tz = hass?.config?.time_zone, tl = tf === "system" ? undefined : lang, dl = df === "system" ? undefined : lang;
  const symbol = currencySymbol(hass?.config?.currency, lang);
  if(!tz)return {hm:()=>"—",dm:()=>"—",wdm:()=>"—",wdh:()=>"—",date:()=>"—",timeZone:undefined,dayStart:()=>NaN,hour:()=>NaN,symbol};
  const hm = (t, seconds=false) => { const o = { hour: tf === "12" ? "numeric" : "2-digit", minute: "2-digit" }; if(seconds===true)o.second="2-digit"; if (tz) o.timeZone = tz; if (tf === "12") o.hour12 = true; else if (tf === "24") { o.hourCycle = "h23"; } try { return new Date(t).toLocaleTimeString(tl, o); } catch (_) { return ""; } };
  const dm = (t, long) => { const o = { day: "numeric", month: long ? "long" : "short" }; if (tz) o.timeZone = tz;
    try { const p = new Intl.DateTimeFormat(dl, o).formatToParts(new Date(t)), d = (p.find((x) => x.type === "day") || {}).value, m = (p.find((x) => x.type === "month") || {}).value;
      if (d && m && (df === "MDY" || df === "YMD")) return `${m} ${d}`; if (d && m && df === "DMY") return `${d} ${m}`; return new Intl.DateTimeFormat(dl, o).format(new Date(t)); } catch (_) { return ""; } };
  const wdm = (t) => { try { return `${new Intl.DateTimeFormat(dl, tz ? { weekday: "long", timeZone: tz } : { weekday: "long" }).format(new Date(t))}, ${dm(t, true)}`; } catch (_) { return dm(t, true); } };
  const wdh = (t) => { try { return `${new Intl.DateTimeFormat(dl, tz ? { weekday: "short", day: "numeric", timeZone: tz } : { weekday: "short", day: "numeric" }).format(new Date(t))} ${hm(t)}`; } catch (_) { return hm(t); } };
  const date=(t)=>{const options={day:'2-digit',month:'2-digit',year:'numeric',...(tz?{timeZone:tz}:{})};try{const formatter=new Intl.DateTimeFormat(dl,options),parts=formatter.formatToParts(new Date(t)),get=type=>parts.find(part=>part.type===type)?.value||'';return df==='DMY'?`${get('day')}/${get('month')}/${get('year')}`:df==='MDY'?`${get('month')}/${get('day')}/${get('year')}`:df==='YMD'?`${get('year')}/${get('month')}/${get('day')}`:formatter.format(new Date(t));}catch(_){return '';}};
  return { hm, dm, wdm, wdh, date, timeZone:tz, symbol, dayStart:(t,offset=0)=>haCalendarDay(t,tz,offset), hour:t=>Number(new Intl.DateTimeFormat("en",{hour:"numeric",hourCycle:"h23",...(tz?{timeZone:tz}:{})}).format(new Date(t))) };
}
