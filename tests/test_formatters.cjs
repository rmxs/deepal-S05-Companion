/* Regional presentation follows the effective Home Assistant settings: a calendar date keeps its day and follows the date
   format even when it differs from the language, and money/number formatting follows the configured currency, its symbol
   placement and the number-format preference. */
const assert = require("assert"), fs = require("fs"), path = require("path");
(async () => {
  const code = fs.readFileSync(path.resolve(__dirname, "../source/ui/formatters.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(
    code + "\nexport { haDateOnly, haDateLabel, haClock, haDayIso, haNumberLocale, haNumber, haMoney, haFmt, haDisplayZone, haUnits, MILE_WORDS };\n").toString("base64"));
  const hass = (language, { date = "language", time = "language", number = "language", currency = "EUR", tz = "Europe/Athens" } = {}) => ({
    locale: { language, date_format: date, time_format: time, number_format: number },
    config: { currency, time_zone: tz },
  });

  // A date-only value is the calendar day it names, in every locale: it never shifts through a time zone.
  for (const language of ["en", "el", "de", "ja", "en-US"]) {
    const shown = lib.haDateOnly("2026-12-04", hass(language));
    assert(/\b4\b|04/.test(shown), `the day stays 4 (${language}: ${shown})`);
    assert(/12/.test(shown), `the month stays December (${language}: ${shown})`);
    assert(!/2026-12-03|3\.12|12\/3\b/.test(shown), `no day shift (${language}: ${shown})`);
  }
  // The order is the Home Assistant date-format preference, not the language.
  assert.strictEqual(lib.haDateOnly("2026-12-04", hass("en", { date: "DMY" })), "04/12/2026", "English interface, European order");
  assert.strictEqual(lib.haDateOnly("2026-12-04", hass("el", { date: "MDY" })), "12/04/2026", "Greek interface, US order");
  assert.strictEqual(lib.haDateOnly("2026-12-04", hass("de", { date: "YMD" })), "2026/12/04", "explicit year-first order");
  assert(/Δεκ/.test(lib.haDateOnly("2026-12-04", hass("el"), true)), "the month name is localised");
  assert.strictEqual(lib.haDateOnly("", hass("en")), "", "a missing date stays empty");

  // Money: the configured currency decides the symbol and its placement, the number format decides the separators.
  const euro = lib.haMoney(hass("el", { currency: "EUR" }), 1234.5, undefined, 2);
  assert(/1\.234,50/.test(euro) && euro.includes("€"), `Greek euro: ${euro}`);
  const gbp = lib.haMoney(hass("en-GB", { currency: "GBP" }), 12.5, undefined, 2);
  assert(/£12\.50/.test(gbp), `British pound: ${gbp}`);
  const usd = lib.haMoney(hass("en-US", { currency: "USD" }), 12.5, undefined, 2);
  assert(/\$12\.50/.test(usd), `US dollar: ${usd}`);
  const yen = lib.haMoney(hass("ja-JP", { currency: "JPY" }), 13, undefined, 0);
  assert(/13/.test(yen) && !/13[.,]00/.test(yen), `a currency without decimals: ${yen}`);
  assert(lib.haMoney(hass("en-US", { currency: "USD" }), -4.25, undefined, 2).includes("-"), "a negative amount keeps its sign");
  assert(/1\.234,50/.test(lib.haMoney(hass("en", { currency: "EUR", number: "decimal_comma" }), 1234.5, undefined, 2)), "the number format wins over the language");
  assert.strictEqual(lib.haMoney(hass("en"), null), "", "an unknown amount is never shown as zero");
  assert(/0[.,]00/.test(lib.haMoney(hass("en-GB", { currency: "GBP" }), 0, undefined, 2)), "a known zero is a formatted zero");
  // A recorded currency is shown as recorded, never relabelled by a later Home Assistant currency change.
  assert(lib.haMoney(hass("en-US", { currency: "USD" }), 10, "EUR", 2).includes("€"), "an older euro amount keeps its euro sign");

  // Numbers follow the same preference, with the metric's own precision.
  assert.strictEqual(lib.haNumberLocale(hass("de", { number: "comma_decimal" })), "en-US");
  assert.strictEqual(lib.haNumber(hass("de", { number: "decimal_comma" }), 1234.56, 1), "1.234,6");
  assert.strictEqual(lib.haNumber(hass("en", { number: "comma_decimal" }), 1234.5, 0), "1,235");
  assert.strictEqual(lib.haNumber(hass("en"), null), "", "no number, no text");

  // The same behaviour through the card's one formatter.
  const fmt = lib.haFmt(hass("en-GB", { date: "DMY", time: "24", currency: "GBP" }));
  assert.strictEqual(fmt.dateOnly("2026-12-04"), "04/12/2026");
  assert(/£/.test(fmt.money(3, undefined, 2)));
  assert.strictEqual(fmt.num(1234, 0), "1,234");
  assert(fmt.timeZone === "Europe/Athens", "the operational time zone stays available");
  /* CC-16: a real Home Assistant profile sends hass.locale.time_zone = "server" or "local" (a choice, not a zone name).
     It used to reach Intl as a timeZone, which throws, so every date and time came out blank on the owner's phone. */
  const at = Date.UTC(2026, 11, 4, 9, 5);
  for (const choice of ["server", "local", "", undefined, "Not/AZone"]) {
    const h = { locale: { language: "en", date_format: "DMY", time_format: "24", number_format: "language", time_zone: choice }, config: { currency: "EUR", time_zone: "Europe/Athens" } };
    const f = lib.haFmt(h);
    assert(/^\d{2}:\d{2}$/.test(f.hm(at)), `a time is shown for time_zone=${choice}: "${f.hm(at)}"`);
    assert(/^\d{2}\/12\/2026$/.test(f.date(at)), `a date is shown for time_zone=${choice}: "${f.date(at)}"`);
  }
  assert.strictEqual(lib.haFmt({ locale: { language: "en", time_format: "24", time_zone: "server" }, config: { time_zone: "Europe/Athens" } }).hm(at), "11:05", "server uses the configured zone");
  assert.strictEqual(lib.haDisplayZone({ locale: { time_zone: "local" }, config: { time_zone: "Europe/Athens" } }), undefined, "local uses the device zone");

  /* Home Assistant Date and Time Compliance: every presentation follows date format, time format, language and the
     effective time-zone choice. The fixed instant is 07:25 on Thursday 17 December 2026 in Athens (05:25 UTC). */
  const winter = Date.UTC(2026, 11, 17, 5, 25), summer = Date.UTC(2026, 6, 17, 5, 25);
  const profile = (locale, tz = "Europe/Athens", language = locale.language) => ({ locale: { number_format: "language", time_zone: "server", ...locale, language }, config: { currency: "EUR", time_zone: tz } });
  const greek = lib.haFmt(profile({ language: "el", date_format: "DMY", time_format: "24" }));
  assert(greek.dt(winter).includes("Πέμ"), "Greek weekday is localised: " + greek.dt(winter));
  assert(/^\d{2}\/12\/2026$/.test(greek.dateOnly("2026-12-17")), "Greek date-only follows DMY: " + greek.dateOnly("2026-12-17"));
  assert.strictEqual(greek.dateLabel("2026-12-17", { month: "short" }), "17 Δεκ", "Greek short date is localised and day-first");
  assert.strictEqual(greek.clock("07:25"), "07:25", "Greek 24-hour clock");
  assert.strictEqual(greek.hm(winter), "07:25", "Greek 24-hour timestamp in the server zone");
  assert(greek.dm(winter).includes("17") && greek.dm(winter).includes("Δεκ") && greek.dm(winter).indexOf("17") < greek.dm(winter).indexOf("Δεκ"), "Greek DMY order: " + greek.dm(winter));
  assert(greek.dt(winter).includes("17 Δεκ") && greek.dt(winter).includes("07:25"), "Next start and details share the Greek format: " + greek.dt(winter));
  assert(greek.weekdayShort(winter).length > 0 && greek.monthShort(winter).includes("Δεκ"), "localised Greek weekday/month for charts");
  assert(greek.wdh(winter).includes("17 Δεκ") && greek.wdh(winter).includes("07:25"), "chart tooltip uses the shared preferences: " + greek.wdh(winter));

  const us = lib.haFmt(profile({ language: "en-US", date_format: "MDY", time_format: "12" }));
  assert.strictEqual(us.dateOnly("2026-12-17"), "12/17/2026", "US date-only MDY");
  assert.strictEqual(us.dateLabel("2026-12-17", { month: "short" }), "Dec 17", "US short date");
  assert(/^7:25\s?AM$/.test(us.clock("07:25")), "US 12-hour clock: " + us.clock("07:25"));
  assert(/^7:25\s?AM$/.test(us.hm(winter)), "US 12-hour timestamp: " + us.hm(winter));
  assert(us.dm(winter).includes("Dec 17") && us.dt(winter).includes("Dec 17") && us.dt(winter).includes("7:25"), "US MDY and 12-hour stay consistent: " + us.dt(winter));
  assert(us.wdh(winter).includes("Dec 17") && us.wdh(winter).includes("7:25"), "US chart tooltip: " + us.wdh(winter));
  assert(/^12:00\s?AM$/.test(us.clock("00:00")), "12-hour midnight: " + us.clock("00:00"));
  assert(/^12:00\s?PM$/.test(us.clock("12:00")), "12-hour noon: " + us.clock("12:00"));

  const uk = lib.haFmt(profile({ language: "en-GB", date_format: "DMY", time_format: "24" }));
  assert.strictEqual(uk.dateOnly("2026-12-17"), "17/12/2026", "UK date-only DMY");
  assert.strictEqual(uk.dateLabel("2026-12-17", { month: "short" }), "17 Dec", "UK short date");
  assert.strictEqual(uk.clock("07:25"), "07:25", "UK 24-hour clock");
  assert(uk.dm(winter).includes("17 Dec") && uk.dt(winter).includes("17 Dec") && uk.dt(winter).includes("07:25"), "UK DMY and 24-hour stay consistent: " + uk.dt(winter));
  assert(uk.wdh(winter).includes("17 Dec") && uk.wdh(winter).includes("07:25"), "UK chart tooltip: " + uk.wdh(winter));
  assert(/^12:00$/.test(uk.hm(Date.UTC(2026, 11, 17, 10, 0))), "24-hour noon: " + uk.hm(Date.UTC(2026, 11, 17, 10, 0)));
  assert(/^00:00$/.test(uk.clock("00:00")), "24-hour midnight: " + uk.clock("00:00"));

  const iso = lib.haFmt(profile({ language: "de", date_format: "YMD", time_format: "24" }));
  assert.strictEqual(iso.dateOnly("2026-12-17"), "2026/12/17", "explicit ISO date-only");
  assert.strictEqual(iso.dateLabel("2026-12-17", { month: "short" }), "2026 Dez 17", "explicit YMD label keeps year first and localises the month");
  assert(iso.dm(winter).includes("2026") && iso.dm(winter).includes("Dez") && iso.dm(winter).indexOf("2026") < iso.dm(winter).indexOf("Dez"), "YMD order: " + iso.dm(winter));
  assert(iso.dt(winter).includes("2026 Dez 17") && iso.dt(winter).includes("07:25"), "YMD Next start/details consistency: " + iso.dt(winter));

  /* "language" and "system" are resolved, not left as raw values; the explicit 12/24 and DMY/MDY/YMD values still win. */
  const langEn = lib.haFmt(profile({ language: "en", date_format: "language", time_format: "language" }));
  const langDe = lib.haFmt(profile({ language: "de", date_format: "language", time_format: "language" }));
  const langEl = lib.haFmt(profile({ language: "el", date_format: "language", time_format: "language" }));
  /* Same decision as Home Assistant's frontend use_am_pm: explicit 12/24 wins, otherwise the language (or the browser for
     "system") resolved hour cycle decides, and an AM/PM clock uses the numeric hour like HA formatTime. */
  assert(/^7:25\s?AM$/.test(langEn.clock("07:25")), "English language default uses HA's numeric 12-hour clock: " + langEn.clock("07:25"));
  assert(/^7:25\s?AM$/.test(langEn.hm(winter)), "English language default timestamp matches its clock: " + langEn.hm(winter));
  assert.strictEqual(langDe.clock("07:25"), "07:25", "German language default time format is 24-hour: " + langDe.clock("07:25"));
  const el12 = new Intl.DateTimeFormat("el-GR", { hour: "numeric" }).resolvedOptions().hour12;
  const elClock = langEl.clock("07:25");
  assert(elClock.includes(":25") && elClock !== "07:25" && !/language/i.test(elClock), "Greek language default resolves through Intl, never the raw preference: " + elClock + " (hour12=" + el12 + ")");
  const sys = profile({ language: "en", date_format: "system", time_format: "system" });
  const sysF = lib.haFmt(sys);
  const sysHour12 = !!new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
  const sysExpected = new Intl.DateTimeFormat("en", { hour: sysHour12 ? "numeric" : "2-digit", minute: "2-digit", hourCycle: sysHour12 ? "h12" : "h23", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 1, 7, 25)));
  assert.strictEqual(sysF.clock("07:25"), sysExpected, "system time format follows the browser hour cycle in the HA language: " + sysF.clock("07:25"));
  assert(sysF.hm(winter).length > 0 && sysF.dm(winter).length > 0, "system date/time preferences resolve to a real format");
  assert(/\d/.test(lib.haDateOnly("2026-12-17", { locale: { language: "en", date_format: "system" }, config: { time_zone: "Europe/Athens" } })), "system date preference resolves for date-only values");

  /* Server vs browser time zone, a midnight boundary and both sides of a DST transition. */
  const localExpected = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(winter));
  const localF = lib.haFmt(profile({ language: "en", date_format: "DMY", time_format: "24", time_zone: "local" }));
  assert.strictEqual(localF.hm(winter), localExpected, "local follows the device zone: " + localF.hm(winter));
  assert.strictEqual(lib.haFmt(profile({ language: "en", date_format: "DMY", time_format: "24" })).hm(winter), "07:25", "server follows the configured zone in winter");
  assert.strictEqual(lib.haFmt(profile({ language: "en", date_format: "DMY", time_format: "24" })).hm(summer), "08:25", "Athens DST adds an hour in summer");
  assert.strictEqual(lib.haFmt(profile({ language: "en", date_format: "DMY", time_format: "24" })).hm(Date.UTC(2026, 2, 29, 0, 59)), "02:59", "just before the spring DST change");
  assert.strictEqual(lib.haFmt(profile({ language: "en", date_format: "DMY", time_format: "24" })).hm(Date.UTC(2026, 2, 29, 1, 0)), "04:00", "just after the spring DST change");
  const boundaryF = lib.haFmt(profile({ language: "en", date_format: "YMD", time_format: "24" }));
  assert(/^2026\/12\/17$/.test(boundaryF.date(Date.UTC(2026, 11, 16, 22, 30))), "midnight boundary in Athens is 17 December: " + boundaryF.date(Date.UTC(2026, 11, 16, 22, 30)));
  const laF = lib.haFmt(profile({ language: "en", date_format: "YMD", time_format: "24" }, "America/Los_Angeles"));
  assert(/^2026\/12\/16$/.test(laF.date(Date.UTC(2026, 11, 16, 22, 30))), "same instant is still 16 December in Los Angeles: " + laF.date(Date.UTC(2026, 11, 16, 22, 30)));
  assert.strictEqual(lib.haDayIso(Date.UTC(2026, 11, 16, 22, 30), profile({ language: "en" })), "2026-12-17", "HA calendar day across midnight");
  assert.strictEqual(lib.haDayIso(Date.UTC(2026, 11, 16, 22, 30), profile({ language: "en" }), -1), "2026-12-16", "previous calendar day");
  assert.strictEqual(lib.haDayIso(Date.UTC(2026, 11, 16, 22, 30), profile({ language: "en" }, "America/Los_Angeles")), "2026-12-16", "calendar day in another zone");

  /* Date-only maintenance and schedule values never shift, whatever the configured zone. */
  for (const zone of ["Europe/Athens", "America/Los_Angeles", "Pacific/Kiritimati", "UTC"]) {
    const d = lib.haFmt(profile({ language: "en", date_format: "YMD", time_format: "24" }, zone));
    assert.strictEqual(d.dateOnly("2026-12-17"), "2026/12/17", `date-only keeps its day in ${zone}`);
    assert(d.dt !== undefined && d.dateLabel("2026-12-17", { month: "long", year: true }).includes("2026"), `long date keeps its year in ${zone}`);
  }

  /* Missing or invalid values stay safe and never print Invalid Date or a shifted day. */
  assert.strictEqual(lib.haDateLabel("", profile({ language: "en" })), "", "missing date label stays empty");
  assert.strictEqual(lib.haDateLabel("2026-02-30", profile({ language: "en" })), "", "invalid date label stays empty");
  assert.strictEqual(lib.haClock("", profile({ language: "en" })), "", "missing clock stays empty");
  assert.strictEqual(lib.haClock("99:99", profile({ language: "en" })), "", "invalid clock stays empty");
  assert.strictEqual(lib.haFmt(profile({ language: "en" })).dt(NaN), "", "invalid timestamp stays empty");
  assert.strictEqual(lib.haFmt(profile({ language: "en" })).weekdayShort(NaN), "", "invalid weekday stays empty");
  /* Home Assistant Number Format compliance: the effective HA number-format preference is independent of language,
     date/time format and currency. These are the presentation cases used by every corrected consumer. */
  const nf = (language, number_format, currency = "EUR") => ({ locale: { language, number_format }, config: { currency, time_zone: "Europe/Athens" } });
  assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), 29.8, 1, 1), "29,8", "English language, decimal comma");
  assert.strictEqual(lib.haNumber(nf("el", "comma_decimal"), 29.8, 1, 1), "29.8", "Greek language, decimal point");
  assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), 2.86, 2, 2), "2,86", "tyre pressure precision");
  assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), -1234.5, 1, 1), "-1.234,5", "negative value and grouping");
  assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), 0, 2, 2), "0,00", "a genuine zero stays zero");
  assert.strictEqual(lib.haNumber(nf("en", "comma_decimal"), 1234567.89, 2, 2), "1,234,567.89", "large value with thousands grouping");
  assert.strictEqual(lib.haNumber(nf("en", "space_comma"), 1234.5, 1, 1), "1\u202f234,5", "space grouping and decimal comma");
  assert.strictEqual(lib.haNumber(nf("en", "apostrophe_decimal"), 1234.5, 1, 1), "1'234.5", "apostrophe grouping");
  assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), 4.29, 2, 2), "4,29", "fractional kWh keeps its precision");
  for (const missing of [null, undefined, "", NaN, Infinity, -Infinity]) assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), missing, 1, 1), "", "unknown/invalid never becomes zero: " + missing);
  assert.strictEqual(lib.haNumber(nf("en", "decimal_comma"), "-0", 0, 0).replace("-", ""), "0", "negative zero stays zero");
  assert(lib.haNumber(nf("en", "decimal_comma"), 1234.5, 1, 1).includes("1.234,5") && lib.haNumber(nf("en", "comma_decimal"), 1234.5, 1, 1).includes("1,234.5"));
  const euroComma = lib.haMoney(nf("en", "decimal_comma"), 1234.5, "EUR", 2), gbpDot = lib.haMoney(nf("el", "comma_decimal", "GBP"), 12.5, "GBP", 2), usdDot = lib.haMoney(nf("de", "comma_decimal", "USD"), 12.5, "USD", 2), jpy = lib.haMoney(nf("en", "decimal_comma", "JPY"), 13, "JPY", 0);
  assert(/1\.234,50/.test(euroComma) && euroComma.includes("€"), "money follows number-format independently of English language: " + euroComma);
  assert(/£12\.50/.test(gbpDot), "Greek language with decimal point and GBP: " + gbpDot);
  assert(/\$12\.50/.test(usdDot), "German language with decimal point and USD: " + usdDot);
  assert(/13/.test(jpy) && !/13[.,]00/.test(jpy), "JPY keeps its currency precision: " + jpy);
  assert(/0,00/.test(lib.haMoney(nf("en", "decimal_comma"), 0, undefined, 2)), "known zero money is shown");
  assert.strictEqual(lib.haMoney(nf("en", "decimal_comma"), null), "", "unknown money stays empty");
  const unknownCur = lib.haMoney(nf("en", "decimal_comma"), 31.5, "XX1", 2);
  assert(unknownCur.includes("31,5") && unknownCur.endsWith("XX1"), "unknown currency keeps its code and is never relabelled: " + unknownCur);
  const f2 = lib.haFmt(nf("el", "comma_decimal", "USD"));
  assert.strictEqual(f2.num(1234.5, 1, 1), "1,234.5", "fmt.num follows the HA number format, not the Greek language");
  assert(/\$1,234\.50/.test(f2.money(1234.5, undefined, 2)), "fmt.money follows the same preference and currency");
  assert.strictEqual(lib.haNumberLocale(nf("en", "language")), "en", "language fallback stays language-based");
  // The first day of the week is the Home Assistant choice; without one, weeks start on Monday. Days since the week began, for Monday, Saturday and Sunday.
  const week = (first_weekday, language = "en-US") => { const f = lib.haFmt({ locale: { language, first_weekday }, config: {} }); return [0, 5, 6].map((d) => f.weekOffset(d)).join(); };
  assert.deepStrictEqual(["monday", "sunday", "saturday", undefined, "unknown"].map((d) => week(d)), ["0,5,6", "1,6,0", "2,0,1", "0,5,6", "0,5,6"], "a named first day");
  assert.deepStrictEqual([week("language", "en-US"), week("language", "el"), week("language", "de")], ["1,6,0", "0,5,6", "0,5,6"], "the first day of the language");
  /* The car's own unit: a km car reads exactly the plain translation, a miles car never reads a kilometre. */
  globalThis.T = (text, ...a) => a.length ? text.replace(/\{(\d+)\}/g, (m, i) => a[i] ?? "") : text;
  globalThis.I18N = { miles: null };
  const metric = { config: { unit_system: { length: "km" } } }, imperial = { config: { unit_system: { length: "mi" } } };
  const km = lib.haUnits(imperial, "km"), mi = lib.haUnits(metric, "mi");
  assert.deepStrictEqual([km.miles, km.d, km.v, km.per, km.k, km.t("Due at {0} km", 5), km.t("Every how many kilometres")], [false, "km", "km/h", "100 km", 1, "Due at 5 km", "Every how many kilometres"], "a km car stays as it was, also in a miles home");
  assert.deepStrictEqual([mi.miles, mi.d, mi.v, mi.per, mi.k], [true, "mi", "mph", "100 mi", 0.621371192]);
  assert.deepStrictEqual([mi.t("Due at {0} km", "5 km"), mi.t("km/h"), mi.t("Every how many kilometres"), mi.t("Kmh")], ["Due at 5 km mi", "mph", "Every how many miles", "Kmh"], "the sentence changes, an argument never");
  assert.deepStrictEqual([mi.from("km") * 100, mi.from("mi"), mi.from("miles"), mi.from(""), mi.from(undefined), mi.from("m"), km.from("km"), km.from(undefined), Math.round(km.from("mi") * 100)], [62.1371192, 1, 1, 1, 1, 1, 1, 1, 161], "another sensor's distance in the unit of the car, never converted twice");
  assert.deepStrictEqual([lib.haUnits(imperial).d, lib.haUnits(metric).d, lib.haUnits(null).d, lib.haUnits(metric, "miles").d], ["mi", "km", "km", "mi"], "without an odometer the Home Assistant unit system decides");
  globalThis.I18N = { miles: { "Mileage": "Μίλια" } }; globalThis.T = (text) => ({ "Mileage": "Χιλιόμετρα", "km/h": "km/ώ." })[text] || text;
  assert.deepStrictEqual([lib.haUnits(metric, "mi").t("Mileage"), lib.haUnits(metric, "mi").t("km/h"), lib.haUnits(metric, "km").t("Mileage")], ["Μίλια", "mph", "Χιλιόμετρα"], "a language brings its own words");
  assert.strictEqual(Math.round(940 * mi.k), 584, "the full tank of the hybrid in miles");
  console.log("PASS: Home Assistant date, number and currency formatting (including HA number format and date/time compliance)");
})().catch((error) => { console.error(error); process.exit(1); });
