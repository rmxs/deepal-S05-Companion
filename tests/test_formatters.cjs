/* Regional presentation follows the effective Home Assistant settings: a calendar date keeps its day and follows the date
   format even when it differs from the language, and money/number formatting follows the configured currency, its symbol
   placement and the number-format preference. */
const assert = require("assert"), fs = require("fs"), path = require("path");
(async () => {
  const code = fs.readFileSync(path.resolve(__dirname, "../source/ui/formatters.js"), "utf8");
  const lib = await import("data:text/javascript;base64," + Buffer.from(
    code + "\nexport { haDateOnly, haNumberLocale, haNumber, haMoney, haFmt };\n").toString("base64"));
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
  console.log("PASS: Home Assistant date, number and currency formatting");
})().catch((error) => { console.error(error); process.exit(1); });
