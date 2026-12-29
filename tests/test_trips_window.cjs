/* Map & Trips (source/companion-trips.js) on the real card bundle, with mocked backend answers and a synthetic ha-map element
 * that only records what it is given. Invented places and trips. No service call is allowed anywhere in this file.
 * Run: node tests/test_trips_window.cjs   (FRONTEND_DIR=<dir> tests another built copy)
 */
const fs = require("fs"), path = require("path"), http = require("http"), assert = require("assert");
const repo = path.resolve(__dirname, "..");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(repo, "node_modules/playwright-core"));
const base = process.env.FRONTEND_DIR ? path.resolve(process.env.FRONTEND_DIR) : path.join(repo, "custom_components/deepal_companion/frontend");
const mime = { ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png" };
const server = http.createServer((q, r) => {
  const u = new URL(q.url, "http://x"), rel = u.pathname.startsWith("/deepal_companion/frontend/") ? decodeURIComponent(u.pathname.slice(27)) : null;
  if (rel !== null) {
    const f = path.resolve(base, rel);
    if (f.startsWith(base) && fs.existsSync(f)) { r.setHeader("Content-Type", mime[path.extname(f)] || "application/octet-stream"); r.end(fs.readFileSync(f)); return; }
    r.writeHead(404); r.end(); return;
  }
  r.setHeader("Content-Type", "text/html");
  r.end('<!doctype html><html><body style="margin:0;background:#0c0e10;font:14px Arial;--card-background-color:#1c1e22;--primary-background-color:#111316;--primary-text-color:#f2f4f7;--secondary-text-color:#a8b0ba;--divider-color:#34383e"><div id="w"></div></body></html>');
});
/* Wednesday 11 March 2026, 15:00 UTC. The coordinates are recognisable, so a leak into a text is found. */
const NOW = Date.UTC(2026, 2, 11, 15, 0) / 1000, LAT = 12.345678, LON = 45.678912, LEAK = /12\.34|45\.67/;
const at = (day, h, m) => Date.UTC(2026, 2, day, h, m) / 1000;
const trip = (start, end, km, more = {}) => ({ id: String(start), start, start_exact: true, end, end_exact: true, running: false, gap: false, km, duration: end - start, avg_speed_kmh: km / ((end - start) / 3600), battery_start: 82, battery_end: 70, battery_used: 12, fuel_used: 0, kwh_per_100km: 16.24, l_per_100km: null, has_line: false, line_from: null, ...more });
const answer = (rows, more = {}) => {
  const day_totals = {};
  for (const r of rows) { const d = new Date(r.start * 1000).toISOString().slice(0, 10); (day_totals[d] ||= { trips: 0, km: 0 }).trips++; day_totals[d].km += r.km; }
  return { available: true, has_fuel: true, rows, totals: { trips: rows.length, km: rows.reduce((a, r) => a + r.km, 0) }, day_totals, ...more };
};
let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; }, eq = (a, b, message) => { assert.deepStrictEqual(a, b, message); checks++; };

const SETUP = () => {
  class StubMap extends HTMLElement {
    constructor() { super(); this.fits = []; this.attachShadow({ mode: "open" }).innerHTML = "<style>:host{display:block;width:100%;height:100%;background:#ddd}</style>"; window.maps.push(this); }
    set entities(v) { this._e = v; } get entities() { return this._e; }
    set hass(v) { this._h = v; } get hass() { return this._h; }
    set zoom(v) { this._z = v; } get zoom() { return this._z; }
    set paths(v) { this._p = v; } get paths() { return this._p; }
    set editableLocations(v) { this._l = v; } get editableLocations() { return this._l; }
    fitBounds(points, options) { this.fits.push([points.length, options]); }
  }
  window.maps = [];
  customElements.define("ha-map", StubMap);
  window.links = []; HTMLAnchorElement.prototype.click = function () { window.links.push([this.href, this.target, this.rel]); };
};
/* One fresh card. o: { config, tracker, user, locale, unit, ops } ; ops = { name: answer | function source } */
async function card(page, o = {}) {
  await page.clock.setSystemTime(NOW * 1000);
  await page.evaluate((o) => {
    document.getElementById("w").innerHTML = ""; window.maps.length = 0; window.links.length = 0;
    window.asked = []; window.other = []; window.services = []; window.subs = []; window.held = [];
    window.ops = {}; for (const [k, v] of Object.entries(o.ops || {})) window.ops[k] = v;
    const stamp = new Date().toISOString(), st = (id, state, attributes = {}) => [id, { entity_id: id, state: String(state), attributes, last_changed: stamp, last_updated: stamp }];
    const s = Object.fromEntries([
      ...Object.entries({ battery_level: 79, remaining_range: 95, fuel_range: 498, fuel_level: 53, power_status: "off" }).map(([k, v]) => st("sensor.s05_" + k, v)),
      st("sensor.s05_total_odometer", 2811, { unit_of_measurement: o.unit || "km" }), st("lock.s05_doors", "locked"), st("binary_sensor.s05_cloud_connection", "on"),
      st("zone.home", "0", { latitude: 12.345678, longitude: 45.678912, radius: 100, friendly_name: "Home", icon: "mdi:home" }),
      ...(o.tracker === null ? [] : [st("device_tracker.car", o.tracker || "unknown", o.tracker ? { latitude: 12.345678, longitude: 45.678912, gps_accuracy: 20, heading: 90 } : {})]),
    ]);
    const config = { prefix: "s05", location_on: true, location_mode: "trips", location_entity: "device_tracker.car", ...o.config };
    window.hassOf = (more = {}) => ({
      locale: { language: "en", ...o.locale }, language: (o.locale || {}).language || "en", user: { id: "a", is_admin: o.user !== "guest" }, states: s, entities: {}, devices: {}, services: {},
      config: { time_zone: o.zone || "UTC", unit_system: { temperature: "°C", length: "km" } }, themes: { darkMode: true },
      connection: { subscribeMessage: async (fn) => { window.subs.push(fn); return () => {}; } },
      callService: async (...a) => { window.services.push(a); }, callApi: async () => ({}),
      callWS: async (m) => {
        if (String(m.op).startsWith("trips_")) {
          window.asked.push([m.op, m.data]);
          const list = window.ops[m.op], a = Array.isArray(list) ? (list.length > 1 ? list.shift() : list[0]) : list;
          if (a && a.hold) { await new Promise((r) => window.held.push(r)); return structuredClone(a.value); }
          if (a && a.fail) throw Object.assign(new Error(a.fail), { code: "invalid_format" });
          const value = a && a.byId ? a.byId[m.data.id] : a;
          if (value === undefined) throw new Error("Unknown Companion operation");
          return structuredClone(value);
        }
        window.other.push(JSON.stringify(m));
        if (m.op === "list") return [{ id: "car", name: "Demo car" }];
        if (m.op === "config_get") return { vehicle_id: "car", view_id: "probe", view_name: "probe", revision: [1, 1], config, charge_prompt: null };
        return m.op === "sessions" ? [] : {};
      }, ...more,
    });
    const c = document.createElement("deepal-companion-card");
    c.id = "c"; c.style.cssText = "display:block;margin:0 auto;max-width:460px";
    c.setConfig({ type: "custom:deepal-companion-card", vehicle_id: "car", view_id: "probe", ...config });
    document.getElementById("w").append(c); c.hass = window.testHass = window.hassOf(); window.c = c;
  }, o);
  await page.waitForFunction(() => c._built && c._companion?.vehicle_id === "car" && c._compConfigSignature);
  await settle(page);
}
const settle = async (page) => { await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); }); };
const tick = async (page, ms) => { await page.clock.runFor(ms); await page.evaluate(() => { c.hass = window.testHass = window.hassOf(); }); await settle(page); };
const strip = (page) => page.evaluate(() => { const n = c.shadowRoot.querySelector("[data-trips]"); return n && ["a", "b", "c"].map((k) => n.querySelector(`[data-${k}]`).textContent.replaceAll("\u00a0", " ")); });
const body = (page) => page.evaluate(() => (c.shadowRoot.querySelector(".sheet.show .box")?.innerText || "").replaceAll("\u00a0", " ").replaceAll("\u202f", " "));
const names = (page) => page.evaluate(() => asked.map((a) => a[0]));
const press = async (page, selector) => { await page.evaluate((s) => { const el = c.shadowRoot.querySelector(".sheet.show .box").querySelector(s); if (!el) throw Error("missing " + s); el.focus(); el.click(); }, selector); await settle(page); };
const open = async (page) => { await page.evaluate(() => { const b = c.shadowRoot.querySelector("[data-tr-open]"); b.focus(); b.click(); }); await settle(page); };
const isOpen = (page) => page.evaluate(() => !!c.shadowRoot.querySelector(".sheet.show"));

const DAY = [trip(at(11, 8, 5), at(11, 8, 36), 18.4, { has_line: true, line_from: "car" }), trip(at(11, 11, 10), at(11, 11, 29), 9.1, { has_line: true, line_from: "phone", battery_start: 70, battery_end: 64 }), trip(at(11, 12, 30), at(11, 12, 50), 13.7, { battery_start: 64, battery_end: 55, fuel_used: 2, kwh_per_100km: null })];
const line = (t, n = 12) => Array.from({ length: n }, (_, i) => [t.start + i * 60, LAT + i / 1000, LON + i / 1000]);
const today = (more = {}) => ({ available: true, has_fuel: true, day: "2026-03-11", trips: 3, km: 41.2, running: false, last: DAY[2], ...more });
const POS = { on: true, supported: true, reports: true, saved: true, retention_days: 90, can_edit: true }, NOPOS = { ...POS, on: false, reports: false, saved: false };
const GPS = { trips_today: today(), trips_list: answer(DAY), trips_get: { byId: Object.fromEntries(DAY.map((t) => [t.id, { trip: t, has_fuel: true, line: t.has_line ? line(t) : null }])) }, trips_positions_get: POS };
const WEEK = [trip(at(9, 8, 0), at(9, 8, 30), 22), trip(at(10, 8, 5), at(10, 8, 51), 34.1, { battery_start: 80, battery_end: 56 }), trip(at(10, 13, 10), at(10, 13, 13), 0.6, { battery_start: 56, battery_end: 56 }), trip(at(10, 15, 22), at(10, 16, 34), 34.7, { fuel_used: 2 })];
const PLAIN = { trips_today: today({ trips: 0, km: 0, last: WEEK[3] }), trips_list: answer(WEEK), trips_get: { byId: Object.fromEntries(WEEK.map((t) => [t.id, { trip: t, has_fuel: true, line: null }])) }, trips_positions_get: NOPOS };

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME || undefined });
  const watchdog = setTimeout(() => { console.error("TEST TIMEOUT"); process.exit(1); }, 240000), lines = []; watchdog.unref();
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: "en-US", timezoneId: "America/New_York" });
    page.on("pageerror", (e) => lines.push("PAGEERROR " + e.message)); page.on("console", (m) => lines.push(m.text()));
    await page.clock.install({ time: NOW * 1000 }); await page.addInitScript(SETUP);
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.addScriptTag({ url: "/deepal_companion/frontend/companion-card.js" });

    /* ── nobody gets it by itself; the older choices stay as they are ── */
    for (const [name, config, tracker] of [["default", { location_on: undefined, location_mode: undefined }], ["off", { location_on: false }], ["expandable", { location_mode: "expand", location_hide: false }, "home"], ["popup", { location_mode: "popup" }, "home"], ["hidden section", { hidden: ["location"] }]]) {
      await card(page, { config, tracker, ops: GPS });
      eq(await strip(page), null, name + ": no strip"); eq(await names(page), [], name + ": no trip request");
    }
    await card(page, { config: { location_mode: "expand" }, tracker: "home" });
    ok(await page.evaluate(() => !!c.shadowRoot.querySelector(".loc-strip")), "Expandable still draws its own strip");

    /* ── the strip ── */
    await card(page, { ops: PLAIN });
    eq(await strip(page), ["Parked", "Here for 22 hours and 26 minutes", "No trips today"], "a car without a position");
    eq(await names(page), ["trips_today"], "the strip asks for one summary and nothing else");
    ok(await page.evaluate(() => c.shadowRoot.querySelector(".tr-thumb").dataset.kind === "drawing" && maps.length === 0), "no position: a drawing, no map");
    ok(await page.evaluate(() => { const b = c.shadowRoot.querySelector('.act[data-id="location"]'); if (!b || b.disabled) return false; c._onAction("location"); const open = c._tripSheet === true && c._tripTab === "now"; c._closeSheet(); return open && !c._tripSheet; }), "the location control button is there and opens the trips window");
    await tick(page, 100000); await tick(page, 100000);
    const settled = (await names(page)).length;
    for (let i = 0; i < 5; i++) await tick(page, 120000);
    eq((await names(page)).length, settled, "nothing is asked again while nothing changes");
    await page.evaluate(() => { testHass.states["sensor.s05_total_odometer"].state = "2812"; }); await tick(page, 1000);
    eq((await names(page)).length, settled + 1, "a new odometer reading asks again");
    await page.evaluate(() => { subs.forEach((f) => f({ vehicle_id: "car", revision: 9 })); }); await tick(page, 16000);
    eq((await names(page)).length, settled + 2, "a change reported by the backend asks again");

    await card(page, { tracker: "home", ops: GPS });
    eq(await strip(page), ["Home", "Here for 2 hours and 10 minutes", "Today 3 trips, 41.2 km"], "a car at a zone");
    ok(await page.evaluate(() => maps.length === 1 && maps[0].isConnected && maps[0].editableLocations.length === 1 && !!maps[0].closest("[inert]")), "the small picture is the native map with the car, out of reach of taps and keys");
    ok(!(await page.evaluate(() => other)).some((x) => /history/.test(x) && x.includes("device_tracker")), "the strip reads no history of the position");
    eq(await page.evaluate(() => c.shadowRoot.querySelector("[data-tr-open]").getAttribute("aria-label").replaceAll("\u00a0", " ")), "Map & Trips, Home, Here for 2 hours and 10 minutes, Today 3 trips, 41.2 km", "the strip has a spoken name");
    await card(page, { tracker: "not_home", ops: GPS }); eq((await strip(page))[0], "Parked", "outside every zone: Parked, never coordinates");
    await card(page, { tracker: "not_home", ops: { ...GPS, trips_today: today({ running: true, last: { ...DAY[2], start: NOW - 900, end: null, end_exact: null, running: true, duration: null } }) } });
    eq((await strip(page)).slice(0, 2), ["On the road", "Since 14:45".replace("14:45", await page.evaluate((t) => __DEEPAL_COMPANION_UI.format(testHass).hm(t * 1000), NOW - 900))], "while driving it says so");
    await card(page, { ops: { ...PLAIN, trips_today: today({ last: { ...DAY[2], end_exact: false } }) } }); ok((await strip(page))[1].startsWith("Here for about "), "an uncertain end is marked");
    await card(page, { ops: { ...PLAIN, trips_today: { available: false, has_fuel: true, day: "2026-03-11", trips: null, km: null, running: false, last: null } } }); eq(await strip(page), ["Parked", "No trips from this car", ""], "no odometer: no figure, not a zero");
    await card(page, { ops: { ...PLAIN, trips_today: today({ last: null, trips: 0, km: 0 }) } }); eq(await strip(page), ["Parked", "", "No trips today"], "no trip known: no time is invented");
    await card(page, { ops: { ...PLAIN, trips_today: { fail: "boom" } } }); eq((await strip(page))[1], "Trips could not be loaded.", "a failed summary says so");

    /* ── Now ── */
    await card(page, { tracker: "home", ops: GPS }); await open(page);
    let text = await body(page);
    for (const part of ["Map & Trips", "20 m", "Now", "Trips", "Home", "Parked here for 2 hours and 10 minutes", "Directions to the car", "Last trip", "13.7 km in 20 minutes"]) ok(text.includes(part), "Now shows " + part);
    ok(!(await names(page)).includes("trips_get"), "Now reads no line");
    ok(await page.evaluate(() => maps.filter((m) => m.isConnected).length === 2), "the window has its own map");
    await press(page, "[data-tr=nav]");
    eq(await page.evaluate(() => links), [[`https://www.google.com/maps/dir/?api=1&destination=${LAT},${LON}`, "_blank", "noopener noreferrer"]], "directions open the maps app, without a referrer");
    await page.evaluate(() => Object.defineProperty(navigator, "userAgent", { value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", configurable: true })); await press(page, "[data-tr=nav]");
    ok((await page.evaluate(() => links[1][0])).startsWith("https://maps.apple.com/?daddr="), "an iPhone opens Apple Maps");
    await page.evaluate(() => { delete navigator.userAgent; });
    const inner = () => page.evaluate(() => { const m = c.shadowRoot.querySelector(".box [data-loc-map] ha-map"); return m && { paths: (m.paths || []).map((p) => [p.color, p.points.length, p.name]), marks: (m.editableLocations || []).map((l) => l.id), fits: m.fits.length }; });
    const fits = (await inner()).fits; await press(page, "[data-tr=center]"); eq((await inner()).fits, fits + 1, "the centre button brings the car back without a new map");
    await press(page, "[data-tr=full]"); ok(await page.evaluate(() => c.shadowRoot.querySelector(".tr-map").hasAttribute("data-full") && c.shadowRoot.querySelector("[data-tr=full]").title === "Smaller map"), "the map can be larger");

    /* ── Trips of a day ── */
    await press(page, "[data-tr=tab][data-v=trips]");
    text = await body(page);
    for (const part of ["Today", "3 trips, 41.2 km", "18.4 km, battery 82 → 70%", "13.7 km, battery 64 → 55%, 2 L petrol", "Save trip lines", "90 days", "Delete saved lines"]) ok(text.includes(part), "Trips shows " + part);
    let map = await inner();
    eq(map.paths.length, 2, "a line only for the trips that have one"); ok(map.paths[0][0] !== map.paths[1][0] && /^rgb/.test(map.paths[0][0]), "each line has its own finished colour");
    eq(map.marks, ["deepal-start", "deepal-car"], "today ends at the car");
    eq(await page.evaluate(() => [...c.shadowRoot.querySelectorAll(".box [data-tr=trip]")].map((n) => n.dataset.id)), DAY.map((t) => t.id).reverse(), "the latest trip is on top");
    eq(await page.evaluate(() => [...c.shadowRoot.querySelectorAll(".box .tr-ln")].reverse().slice(0, 2).map((n) => getComputedStyle(n).backgroundColor)), map.paths.map((p) => p[0]), "a row and its line share the colour");
    eq(await page.evaluate(() => asked.filter((a) => a[0] === "trips_get").length), 2, "one read for each line");
    eq(await page.evaluate(() => asked.find((a) => a[0] === "trips_list")[1]), { start_time: at(11, 0, 0), end_time: at(12, 0, 0) }, "a day is a Home Assistant calendar day");
    ok(await page.evaluate(() => c.shadowRoot.querySelector("[data-tr=step][data-v='1']").disabled), "there is no tomorrow");
    /* the average and whose GPS it was in each row, and the trips one by one under the map */
    const rowsOf = () => page.evaluate(() => [...c.shadowRoot.querySelectorAll(".box [data-tr=trip]")].map((n) => [n.querySelector(".tr-avg").textContent.replaceAll("\u00a0", " "), n.querySelector(".dk-sr")?.textContent ?? ""]));
    eq(await rowsOf(), [["—", ""], ["≈ 16.2 kWh/100 km", "Phone GPS"], ["≈ 16.2 kWh/100 km", "Car GPS"]], "a row has its average, or a dash, and the source of its line");
    const walk = (v) => press(page, `[data-tr=walk][data-v="${v}"]`), arrows = () => page.evaluate(() => [...c.shadowRoot.querySelectorAll(".box [data-tr=walk]")].map((b) => b.disabled)), badge = () => page.evaluate(() => [...c.shadowRoot.querySelectorAll(".box .dk-chip")].map((n) => n.textContent.trim()));
    ok(text.includes("Whole day"), "it starts with the whole day"); eq([await arrows(), await badge()], [[true, false], []], "nothing before it");
    const asks = (await names(page)).length; await walk(1); text = await body(page);
    for (const part of ["Trip 1 of 3", "8:05", "Consumption", "Estimate", "≈ 16.2 kWh/100 km", "82% → 70%", "None used", "18.4 km", "31 minutes", "36 km/h"]) ok(text.includes(part), "a step shows " + part);
    eq([(await inner()).paths, (await inner()).marks, await badge()], [[map.paths[0]], ["deepal-start", "deepal-end"], ["Car GPS"]], "only its own line, in its own colour");
    await walk(1); ok((await body(page)).includes("Trip 2 of 3") && (await inner()).paths[0][0] === map.paths[1][0], "the next trip"); eq(await badge(), ["Phone GPS"], "drawn by the phone");
    await walk(1); text = await body(page); ok(text.includes("Trip 3 of 3") && text.includes("No line was saved for this trip.") && text.includes("No average for this trip") && !text.includes("Estimate") && text.includes("2 L"), "a trip without a line or an average says so");
    ok(await page.evaluate(() => !!c.shadowRoot.querySelector(".box .tr-map") && !c.shadowRoot.querySelector(".box ha-map")), "the frame of the map stays, without a line of another trip");
    eq([await arrows(), await badge(), await page.evaluate(() => c.shadowRoot.activeElement?.dataset.v)], [[false, true], [], "-1"], "the last one: the keyboard goes on to the other arrow");
    for (let i = 0; i < 3; i++) await walk(-1); ok((await body(page)).includes("Whole day") && (await inner()).paths.length === 2, "and back to the whole day"); eq((await names(page)).length, asks, "the steps ask the backend nothing");
    await walk(1); await press(page, "[data-tr=step][data-v='-1']"); ok((await body(page)).includes("Whole day"), "another day starts with the whole day"); await press(page, "[data-tr=step][data-v='1']");
    /* a late answer of a day that is no longer shown is dropped */
    await page.evaluate((v) => { ops.trips_list = [{ hold: true, value: v }, { ...v, rows: [], totals: { trips: 0, km: 0 }, day_totals: {} }]; }, answer(DAY));
    await press(page, "[data-tr=step][data-v='-1']"); ok((await body(page)).includes("Yesterday"), "the day before"); ok(await page.evaluate(() => !!c.shadowRoot.querySelector(".box .tr-wait")), "loading is shown");
    await press(page, "[data-tr=step][data-v='-1']"); await page.evaluate(() => held.forEach((r) => r())); await settle(page);
    text = await body(page); ok(text.includes("No trips on this day") && text.includes("No trips") && !text.includes("18.4 km"), "a late answer does not replace the day on screen");
    ok(await page.evaluate(() => !c.shadowRoot.querySelector(".box ha-map")), "a day without trips has no map");
    await page.evaluate((v) => { ops.trips_list = v; }, answer(DAY)); await press(page, "[data-tr=cal]"); await press(page, '[data-tr=pick][data-v="2026-03-11"]'); await press(page, '[data-tr=pick][data-v="2026-03-11"]');
    ok((await body(page)).includes("Today"), "the calendar goes to a day");

    /* ── one trip, and back ── */
    await press(page, `[data-id="${DAY[1].id}"]`); text = await body(page);
    for (const part of ["Trip", "Today, ", "Distance", "9.1 km", "19 minutes", "29 km/h", "70% → 64%", "None used", "Consumption", "Estimate", "Phone GPS", "≈ 16.2 kWh/100 km"]) ok(text.includes(part), "a trip shows " + part);
    ok((text.match(/kWh\/100 km|L\/100 km/g) || []).length === 1, "one average for one source");
    ok(!/delete/i.test(text), "a trip cannot be deleted"); eq((await inner()).marks, ["deepal-start", "deepal-end"], "a trip has a start and an end mark"); eq((await inner()).paths.length, 1, "and only its own line");
    await page.keyboard.press("Escape"); await settle(page); ok(await isOpen(page), "Escape goes back to the list"); ok((await body(page)).includes("3 trips"), "the list is back");
    await page.waitForFunction((id) => c.shadowRoot.activeElement?.dataset.id === id, DAY[1].id); checks++;
    await page.keyboard.press("Escape"); await settle(page); ok(!(await isOpen(page)), "a second Escape closes the window");
    ok(await page.evaluate(() => maps.filter((m) => m.isConnected).length === 1 && !c._trips.win && maps.filter((m) => !m.isConnected).every((m) => !m.paths?.length)), "closing drops the map and the positions");
    await tick(page, 200000); await tick(page, 61000); const closed = (await names(page)).length; for (let i = 0; i < 4; i++) await tick(page, 130000);
    eq((await names(page)).length, closed, "nothing runs after closing");

    /* ── answers after closing are dropped ── */
    await card(page, { tracker: "home", ops: { ...GPS, trips_list: { hold: true, value: answer(DAY) } } }); await open(page); await page.evaluate(() => c._closeSheet()); await page.evaluate(() => held.forEach((r) => r())); await settle(page);
    ok(!(await isOpen(page)) && !(await names(page)).includes("trips_get"), "an answer after closing changes nothing");

    /* ── a car without a position: the week ── */
    await card(page, { ops: PLAIN }); await open(page); text = await body(page);
    for (const part of ["This week", "4 trips, 91.4 km", "Tuesday", "69.4 km", "0.6 km, battery 56%", "Without a position", "Save trip lines", "The car gives no position right now."]) ok(text.includes(part), "the week shows " + part);
    eq(await page.evaluate(() => [!!c.shadowRoot.querySelector(".box ha-map"), c.shadowRoot.querySelector(".box [role=tab][aria-selected=true]")?.dataset.v]), [false, "trips"], "no map; the tabs are there and the window starts at the trips");
    eq(await page.evaluate(() => [...c.shadowRoot.querySelectorAll("[data-tr=day]")].map((b) => b.dataset.v)), Array.from({ length: 7 }, (_, i) => "2026-03-" + String(9 + i).padStart(2, "0")), "Monday to Sunday");
    eq(await page.evaluate(() => asked.find((a) => a[0] === "trips_list")[1]), { start_time: at(9, 0, 0), end_time: at(16, 0, 0) }, "one read for the week");
    await press(page, "[data-v='2026-03-09']"); ok((await body(page)).includes("Monday") && (await body(page)).includes("22 km"), "a bar chooses its day");
    ok(await page.evaluate(() => c.shadowRoot.activeElement?.dataset.v === "2026-03-09"), "the keyboard stays on the bar");
    await press(page, "[data-tr=step][data-v='-1']"); ok((await body(page)).includes("Last week"), "the week before"); await press(page, "[data-tr=step][data-v='-1']"); ok(/23 Feb – 1 Mar|Feb 23 – Mar 1/.test(await body(page)), "an older week by its dates");

    /* a home whose weeks start on Sunday: the bars, the one read and the calendar */
    await card(page, { locale: { language: "en", first_weekday: "sunday" }, ops: PLAIN }); await open(page);
    eq(await page.evaluate(() => [...c.shadowRoot.querySelectorAll("[data-tr=day]")].map((b) => b.dataset.v)), Array.from({ length: 7 }, (_, i) => "2026-03-" + String(8 + i).padStart(2, "0")), "Sunday to Saturday");
    eq(await page.evaluate(() => asked.find((a) => a[0] === "trips_list")[1]), { start_time: at(8, 0, 0), end_time: at(15, 0, 0) }, "the read follows the shown week");

    /* ── the switch ── */
    await card(page, { ops: { ...PLAIN, trips_positions_set: [{ fail: "This car does not report its position" }, { ...NOPOS, on: true, reports: true }] } }); await open(page);
    const flip = () => page.evaluate(() => { const i = c.shadowRoot.querySelector("[data-tr=save]"); i.checked = !i.checked; i.dispatchEvent(new Event("change", { bubbles: true })); }), checked = () => page.evaluate(() => c.shadowRoot.querySelector("[data-tr=save]").checked);
    eq(await checked(), false, "off by default"); await flip(); await settle(page); eq(await checked(), false, "a refused change shows the old state");
    await flip(); await settle(page); eq(await page.evaluate(() => asked.filter((a) => a[0] === "trips_positions_set").map((a) => a[1])), [{ on: true }, { on: true }], "the switch asks the backend");
    ok(await page.evaluate(() => !!c.shadowRoot.querySelector("[role=tab]")), "a car that reports a place gets the map view");
    for (const [name, o] of [["a user who is not an administrator", { user: "guest", ops: { ...PLAIN, trips_positions_get: { ...NOPOS, can_edit: false } } }], ["a car without a position entity", { ops: { ...PLAIN, trips_positions_get: { ...NOPOS, supported: false } } }]]) { await card(page, o); await open(page); ok(!(await body(page)).includes("Save trip lines"), name + " has no switch"); }

    /* ── deleting lines asks first ── */
    await card(page, { tracker: "home", ops: { ...GPS, trips_positions_delete: { ...POS, saved: false, deleted: 40 } } }); await open(page); await press(page, "[data-tr=tab][data-v=trips]"); await press(page, "[data-tr=erase]");
    ok(await page.evaluate(() => !!c.shadowRoot.querySelector("dialog[open]")), "a question comes first"); await page.keyboard.press("Escape"); await page.clock.runFor(1500); await settle(page);
    ok(await isOpen(page) && !(await names(page)).includes("trips_positions_delete"), "Escape answers no and leaves the window open");
    await page.waitForFunction(() => !c.shadowRoot.querySelector("dialog[open]")); await press(page, "[data-tr=erase]"); await page.evaluate(() => c.shadowRoot.querySelector("dialog[open] [data-yes]").click()); await page.clock.runFor(1500); await settle(page);
    ok((await names(page)).includes("trips_positions_delete") && !(await body(page)).includes("Delete saved lines"), "yes deletes them");

    /* ── unusual trips ── */
    const odd = [trip(at(11, 0, 20), at(11, 0, 50), 12, { start_exact: false, duration: null, avg_speed_kmh: null, kwh_per_100km: null, battery_start: null, battery_end: null, fuel_used: null }), trip(at(11, 7, 0), at(11, 7, 30), 5, { gap: true }), trip(at(11, 23, 40), at(12, 0, 25), 30)];
    await card(page, { locale: { language: "en", time_format: "24" }, ops: { ...PLAIN, trips_today: today(), trips_list: answer(odd), trips_get: { byId: Object.fromEntries(odd.map((t) => [t.id, { trip: t, has_fuel: true, line: null }])) } } }); await open(page); text = await body(page);
    for (const part of ["Before 00:20 to 00:50", "5 km, battery 82 → 70%, partly recorded", "23:40 to 00:25 the next day"]) ok(text.includes(part), "a row says " + part);
    await press(page, `[data-id="${odd[0].id}"]`); text = await body(page); ok(text.includes("Today, before 00:20") && (text.match(/—/g) || []).length === 4 && !/\b0 (km|L|minutes)/.test(text), "unknown values are a dash, never a zero"); ok(text.includes("no duration"), "and it says why");
    await page.keyboard.press("Escape"); await settle(page); await press(page, `[data-id="${odd[1].id}"]`); ok((await body(page)).includes("A part of this trip was not recorded."), "a gap is named");
    const moving = trip(NOW - 900, null, 6.2, { end_exact: null, running: true, duration: null, avg_speed_kmh: null, has_line: true });
    await card(page, { tracker: "not_home", ops: { ...GPS, trips_today: today({ running: true, last: moving }), trips_list: answer([moving]), trips_get: { trip: moving, has_fuel: true, line: line(moving) } } }); await open(page); ok((await body(page)).includes("This trip"), "Now shows the trip on the way");
    await press(page, "[data-tr=tab][data-v=trips]"); ok((await body(page)).includes(", on the way"), "a running trip has no end"); eq((await inner()).marks, ["deepal-start", "deepal-car"], "its line ends at the car");
    const reads = await page.evaluate(() => asked.filter((a) => a[0] === "trips_get").length), views = (await inner()).fits; await page.evaluate((v) => { ops.trips_get = v; testHass.states["sensor.s05_total_odometer"].state = "2820"; }, { trip: moving, has_fuel: true, line: line(moving, 20) }); await tick(page, 16000);
    ok(await page.evaluate((n) => asked.filter((a) => a[0] === "trips_get").length > n, reads), "a running line is read again when the car moved"); map = await inner(); ok(map.paths[0][1] === 20 && map.fits === views, "the line grows and the view of the user stays");

    /* ── failures ── */
    await card(page, { ops: { ...PLAIN, trips_list: [{ fail: "The request could not be completed" }, answer(WEEK)] } }); await open(page); ok((await body(page)).includes("Try again"), "a failed read offers another try"); await press(page, "[data-tr=retry]"); ok((await body(page)).includes("4 trips"), "and it works");
    await card(page, { ops: {} }); await open(page); ok((await body(page)).includes("Restart Home Assistant to load the updated Companion backend"), "an older backend asks for a restart");
    await card(page, { ops: { ...PLAIN, trips_list: { available: false, has_fuel: true, rows: [], totals: { trips: null, km: null }, day_totals: {} } } }); await open(page); ok((await body(page)).includes("The car does not report its kilometres"), "no odometer is explained");
    await card(page, { ops: { ...PLAIN, trips_get: { fail: "This trip was not found" } } }); await open(page); await press(page, `[data-id="${WEEK[1].id}"]`); ok((await body(page)).includes("This trip was not found"), "a trip that is gone says so");
    await card(page, { tracker: null, user: "guest", ops: { ...PLAIN, trips_positions_get: { ...POS, can_edit: false, saved: false, reports: false } } }); await open(page); ok((await body(page)).includes("This week"), "without access to the position there is no map");

    /* ── Home Assistant formats, miles, languages ── */
    const evening = [trip(at(10, 20, 5), at(10, 20, 36), 1234.5)];
    for (const [locale, zone, unit, parts] of [
      [{ language: "en", time_format: "12", number_format: "comma_decimal" }, "UTC", "km", ["8:05 PM to 8:36 PM", "1,235 km"]],
      [{ language: "en", time_format: "24", number_format: "decimal_comma" }, "UTC", "km", ["20:05 to 20:36", "1.235 km"]],
      [{ language: "en", time_format: "24", time_zone: "local" }, "UTC", "km", ["16:05 to 16:36"]],
      [{ language: "en", time_format: "24" }, "Asia/Tokyo", "km", ["05:05 to 05:36", "Wednesday"]],
      [{ language: "en", time_format: "24" }, "UTC", "mi", ["767 mi"]],
      [{ language: "de", time_format: "24" }, "UTC", "km", ["20:05 bis 20:36", "Diese Woche", "Dienstag", "1.235 km"]],
    ]) {
      const list = answer(evening); if (zone === "Asia/Tokyo") list.day_totals = { "2026-03-11": { trips: 1, km: 1234.5 } };
      await card(page, { locale, zone, unit, ops: { ...PLAIN, trips_list: list } }); await page.waitForFunction(() => c._built && !!c.shadowRoot.querySelector("[data-tr-open]")); await open(page); text = await body(page);
      for (const part of parts) ok(text.includes(part), JSON.stringify(locale) + " " + zone + " " + unit + " shows " + part + " in " + text.slice(0, 300));
    }
    await card(page, { locale: { language: "en", date_format: "DMY" }, tracker: "home", ops: { ...GPS, trips_list: answer([]) } }); await open(page); await press(page, "[data-tr=tab][data-v=trips]"); for (let i = 0; i < 3; i++) await press(page, "[data-tr=step][data-v='-1']"); ok((await body(page)).includes("Sun, 8 Mar"), "a day follows the date format");
    await card(page, { unit: "mi", ops: PLAIN }); await open(page); await press(page, `[data-id="${WEEK[1].id}"]`); text = await body(page); ok(text.includes("21.2 mi") && text.includes("mph") && text.includes("≈ 26.1 kWh/100 mi"), "miles also for speed and use");

    /* ── the calendar: from and to in the window itself, never a native date field ── */
    const cell = (iso) => press(page, `[data-tr=pick][data-v="${iso}"]`), spans = () => page.evaluate(() => asked.filter((a) => a[0] === "trips_list").map((a) => [a[1].start_time, a[1].end_time]));
    const month = () => page.evaluate(() => c.shadowRoot.querySelector(".tr-month .dk-pd b, .tr-month b")?.textContent || "");
    for (const [name, o] of [["a car with a map", { tracker: "home", ops: GPS }], ["a car without a position", { ops: PLAIN }]]) {
      await card(page, o); await open(page); if (o.tracker) await press(page, "[data-tr=tab][data-v=trips]");
      eq(await page.evaluate(() => c.shadowRoot.querySelectorAll(".box input[type=date]").length), 0, name + ": no native date field");
      const size = () => page.evaluate(() => { const r = c.shadowRoot.querySelector(".sheet.show .box").getBoundingClientRect(); return Math.round(r.height); }), sizes = [await size()];
      for (const s of ["[data-tr=step][data-v='-1']", "[data-tr=cal]", "[data-tr=cal]", ...(o.tracker ? ["[data-tr=tab][data-v=now]", "[data-tr=tab][data-v=trips]"] : []), "[data-tr=step][data-v='1']"]) { await press(page, s); sizes.push(await size()); }
      eq(new Set(sizes).size, 1, name + ": the window never jumps " + sizes);
      const empty = () => page.evaluate(() => [...c.shadowRoot.querySelectorAll(".sheet.show .box button")].filter((b) => !b.textContent.trim() && !b.firstElementChild).map((b) => b.getAttribute("aria-label")));
      eq(await empty(), [], name + ": no button is drawn empty");
      ok(await page.evaluate(() => { const r = c.shadowRoot.querySelector(".sheet.show .box [data-tr=cal] svg")?.getBoundingClientRect(); return r?.width >= 18 && r.height >= 18; }), name + ": the calendar button shows its calendar");
      await press(page, "[data-tr=cal]"); eq(await empty(), [], name + ": no empty button in the calendar"); text = await body(page); ok(text.includes("Choose the first day") && text.includes("March 2026"), name + ": the calendar opens in the window");
      eq(await page.evaluate(() => { const b = [...c.shadowRoot.querySelectorAll("[data-tr=pick]")]; return [b.length, b.filter((n) => n.disabled).length, b[0].style.gridColumnStart, b.filter((n) => n.tabIndex === 0).length]; }), [31, 20, "7", 1], name + ": Monday first, no day after today, one stop for the Tab key");
      const before = (await spans()).length; await cell("2026-03-02"); text = await body(page); ok(text.includes("Choose the last day.") && (await spans()).length === before, name + ": the first tap keeps the calendar open and asks nothing");
      ok(await page.evaluate(() => c.shadowRoot.activeElement?.dataset.v === "2026-03-02"), name + ": the tapped day keeps the focus");
      await cell("2026-03-10"); eq((await spans()).at(-1), [at(2, 0, 0), at(11, 0, 0)], name + ": the second tap loads from the first day to the last");
      text = await body(page); ok(!text.includes("Choose the") && text.includes("2 Mar") | text.includes("Mar 2") && text.includes(o.tracker ? "Today" : "Yesterday"), name + ": the days are listed: " + text.slice(0, 200));
      ok(await page.evaluate(() => !c.shadowRoot.querySelector(".box .tr-map, .box .tr-bars") && c.shadowRoot.querySelectorAll(".box [data-tr=trip]").length > 2), name + ": trips by day, no map and no bars");
      await press(page, "[data-tr=step][data-v='-1']"); eq((await spans()).at(-1), [at(-7, 0, 0), at(2, 0, 0)], name + ": the arrows move by the same length");
      await press(page, "[data-tr=cal]"); await cell("2026-03-01"); await press(page, "[data-tr=month][data-v='-1']"); await cell("2026-02-20"); eq((await spans()).at(-1), [Date.UTC(2026, 1, 20) / 1000, at(2, 0, 0)], name + ": the days may be chosen backwards and across months");
      await press(page, "[data-tr=cal]"); await press(page, "[data-tr=quick][data-v=d30]"); eq((await spans()).at(-1), [Date.UTC(2026, 1, 10) / 1000, at(12, 0, 0)], name + ": the last 30 days");
      await press(page, "[data-tr=cal]"); await cell("2026-03-10"); await cell("2026-03-10"); text = await body(page); ok(text.includes(o.tracker ? "Yesterday" : "This week"), name + ": the same day twice is that day");
      await press(page, "[data-tr=cal]"); await cell("2026-03-05"); for (let i = 0; i < 13; i++) await press(page, "[data-tr=month][data-v='-1']"); const n = (await spans()).length; await cell("2025-02-05"); ok((await body(page)).includes("Choose a period of up to 366 days") && (await spans()).length === n, name + ": more than a year is refused in words");
      await press(page, "[data-tr=quick][data-v=today]"); ok(!(await body(page)).includes("Choose the"), name + ": Today closes the calendar");
    }
    await card(page, { tracker: "home", ops: GPS }); await open(page); await press(page, "[data-tr=tab][data-v=trips]"); await press(page, "[data-tr=cal]"); await page.evaluate(() => c.shadowRoot.querySelector('[data-tr=pick][data-v="2026-03-01"]').focus());
    await page.keyboard.press("ArrowLeft"); await settle(page); eq(await page.evaluate(() => c.shadowRoot.activeElement?.dataset.v), "2026-02-28", "the arrow keys walk into the month before"); await page.keyboard.press("ArrowDown"); await settle(page); eq(await page.evaluate(() => c.shadowRoot.activeElement?.dataset.v), "2026-03-07", "and back");
    await page.keyboard.press("ArrowDown"); await settle(page); eq(await page.evaluate(() => c.shadowRoot.activeElement?.dataset.v), "2026-03-07", "but never past today");

    /* ── one window for every way in: the location button in each display mode, and the Trips button ── */
    const cap = () => page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="trips"]')?.closest(".cell").textContent.replaceAll("\u00a0", " ") ?? null);
    const tap = async (id) => { await page.evaluate((i) => c.shadowRoot.querySelector(`#actions [data-id="${i}"]`).click(), id); await settle(page); };
    const tab = () => page.evaluate(() => c.shadowRoot.querySelector(".box [role=tab][aria-selected=true]")?.dataset.v ?? null);
    for (const mode of ["expand", "popup", "hero", "trips"]) { await card(page, { config: { location_mode: mode }, tracker: "home", ops: GPS }); await tap("location"); eq([await tab(), (await body(page)).includes("Map & Trips")], ["now", true], mode + ": the button opens Map & Trips at Now"); }
    await card(page, { config: { location_mode: "expand" }, tracker: "home", ops: GPS }); eq([await cap(), await names(page)], [null, []], "the Trips button is off by default and asks nothing");
    const buttons = { buttons: ["lock", "location", "trips"], buttons_hidden: [] };
    await card(page, { config: { ...buttons, location_mode: "expand" }, tracker: "home", ops: GPS }); eq(await names(page), ["trips_today"], "switched on it asks for the summary"); ok((await page.evaluate(() => c.shadowRoot.querySelector('#actions [data-id="trips"]').getAttribute("aria-label") || "")).includes("Trips") && (await cap()).includes("41.2 km"), "and shows the distance of today: " + await cap());
    await tap("trips"); eq(await tab(), "trips", "it opens the Trips tab"); eq(await page.evaluate(() => services.length), 0, "and sends nothing to the car");
    await card(page, { config: { ...buttons, location_on: false }, tracker: null, ops: PLAIN }); ok((await cap()).includes("No trips"), "it works with Map & Trips off"); await tap("trips"); text = await body(page); ok(await tab() === null && text.includes("This week") && !text.includes("Map & Trips"), "then the window has only the trips");
    await card(page, { config: { ...buttons }, tracker: "home", ops: {} }); ok(!/\d km/.test(await cap()), "an older backend: no figure on the button");

    /* ── the same window in a host with its own header ── */
    await card(page, { tracker: "home", ops: GPS });
    const host = await page.evaluate(async () => {
      const box = document.createElement("div"), heads = [], wait = () => new Promise((r) => setTimeout(r, 0)); document.getElementById("w").append(box);
      const h = __DEEPAL_COMPANION_UI.location.mount(box, { hass: () => testHass, config: () => c._c, vehicle: () => "Demo car", vehicleId: () => "car", request: (op, data) => testHass.callWS({ op, data }), toast: () => {}, head: (over) => heads.push(over) });
      for (let i = 0; i < 9; i++) await wait(); const out = [box.querySelectorAll(".hd").length, box.innerText.includes("Directions to the car"), box.querySelectorAll("ha-map").length];
      box.querySelector("[data-tr=trip]").click(); for (let i = 0; i < 9; i++) await wait(); out.push(heads.length, heads[0].title); heads[0].back(); for (let i = 0; i < 9; i++) await wait(); out.push(heads.at(-1), !!box.querySelector("[role=tab]")); h.destroy(); out.push(box.querySelectorAll("ha-map").length); box.remove(); return out;
    });
    eq(host, [0, true, 1, 1, "Trip", null, true, 0], "no second header, the trip and its way back go to the host, and the map leaves with it");

    /* ── sizes: nothing sticks out, every control can be touched ── */
    for (const language of ["en", "el", "de", "es", "it"]) for (const width of [296, 360, 430, 1200]) {
      await page.setViewportSize({ width, height: 844 }); await card(page, { locale: { language }, tracker: "home", ops: GPS }); await page.waitForFunction(() => c._built && !!c.shadowRoot.querySelector("[data-tr-open]")); await open(page);
      for (const step of ["[data-tr=tab][data-v=trips]", "[data-tr=cal]", "[data-tr=cal]", "[data-tr=walk][data-v='1']", "[data-tr=walk][data-v='1']", "[data-tr=walk][data-v='-1']", "[data-tr=walk][data-v='-1']", `[data-id="${DAY[1].id}"]`, "[data-tr=center]"]) {
        const bad = await page.evaluate(() => { const box = c.shadowRoot.querySelector(".sheet.show .box"), b = box.querySelector("[data-tr-body]"), out = []; if (b.scrollWidth > b.clientWidth + 1) out.push("body " + b.scrollWidth + ">" + b.clientWidth);
          for (const n of b.querySelectorAll("button,.dk-tg,label")) { const r = n.getBoundingClientRect(); if (r.width < 43.5 && !n.matches("[data-tr=day],[data-tr=pick]") || r.height < 43.5) out.push((n.dataset.tr || n.className) + " " + Math.round(r.width) + "x" + Math.round(r.height)); }
          for (const n of b.querySelectorAll(".dk-seg>button,.tr-quick span,.tr-lv>span,.tr-lv>b,.tr-avg,.tr-grid>small,.dk-tile>small,.dk-tile>b")) if (n.scrollWidth > n.clientWidth + 1 || n.getClientRects().length > 1) out.push("cut " + n.textContent); return out; });
        eq(bad, [], language + " at " + width + " px"); await press(page, step);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });

    /* ── the icon of a place on the button: Home Assistant's <ha-icon> holds a glyph with a size of its own ── */
    await page.evaluate(() => customElements.define("ha-icon", class extends HTMLElement { connectedCallback() {
      if (!this.shadowRoot) this.attachShadow({ mode: "open" }).innerHTML = '<style>span{display:inline-flex;align-items:center;justify-content:center;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)}</style><span></span>';
    } }));
    for (const size of ["s", "l"]) {
      await card(page, { config: { ...buttons, button_size: size }, tracker: "home", ops: GPS });
      const place = await page.evaluate(() => { const b = c.shadowRoot.querySelector('.act[data-id="location"]'), i = b.querySelector("ha-icon"), a = b.getBoundingClientRect(), g = i.shadowRoot.querySelector("span").getBoundingClientRect();
        return { icon: i.getAttribute("icon"), off: Math.max(Math.abs(a.left + a.width / 2 - g.left - g.width / 2), Math.abs(a.top + a.height / 2 - g.top - g.height / 2)), share: g.width / a.width }; });
      eq(place.icon, "mdi:home", "the button shows the icon of the place"); ok(place.off <= 1 && place.share > .4 && place.share < .5, "centred and as large as the other icons, size " + size + ": " + JSON.stringify(place));
    }

    /* ── the map fills the tile, and the Summary together with the map in the vehicle image ── */
    const look = () => page.evaluate(() => { const r = c.shadowRoot, s = r.querySelector(".trstrip"), box = (n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, inner = box(s).map((v, i) => v + (i < 2 ? 1 : -1)), thumb = box(s.querySelector(".tr-thumb")), map = box(s.querySelector(".tr-thumb>*"));
      return { kind: s.dataset.kind, flush: thumb.every((v, i) => Math.abs(v - inner[i]) < .6), covers: map[0] <= inner[0] && map[1] <= inner[1] && map[3] >= inner[3], cut: [...s.querySelectorAll(".tr-tx>*")].some((n) => n.scrollWidth > n.clientWidth + 1), button: !r.getElementById("locbtn").hidden, open: !r.getElementById("hmap").hidden, strips: r.querySelectorAll(".trstrip").length }; });
    for (const width of [320, 390, 900]) { await page.setViewportSize({ width, height: 844 }); await card(page, { tracker: "home", ops: GPS }); const v = await look(); eq([v.kind, v.flush, v.covers, v.cut, v.button], ["map", true, true, false, false], "the map reaches the edges of the tile at " + width + " px"); }
    for (const language of ["en", "el", "de", "es", "it"]) for (const width of [296, 360, 480, 900]) {
      await page.setViewportSize({ width, height: 844 }); await card(page, { locale: { language }, tracker: "home", ops: GPS });
      eq(await page.evaluate(() => { const s = c.shadowRoot.querySelector(".trstrip"); s.scrollIntoView({ block: "center" }); const box = (q) => s.querySelector(q).getBoundingClientRect(), t = s.getBoundingClientRect(), map = box(".loc-map"), text = box(".tr-tx"), chev = box(".dk-chev"), car = map.left + map.width / 2, probe = document.createElement("i"); probe.style.cssText = "position:absolute;left:0;width:var(--tr-end)"; s.querySelector(".tr-thumb").append(probe); const end = probe.getBoundingClientRect().right, share = (end - t.left) / t.width; probe.remove();
        return { share: share >= .7 && share <= .95 && map.right >= end, clear: car > t.left + 20 && car + 12 < t.left + (text.left - t.left) * .8, behind: end > text.left + 40, before: text.right <= chev.left && chev.right <= t.right, cut: [...s.querySelectorAll(".tr-tx>*")].some((n) => n.scrollWidth > n.clientWidth + 1), tap: [car, text.left + 5, chev.left + 5].every((x) => c.shadowRoot.elementFromPoint(x, t.top + t.height / 2)?.matches("[data-tr-open]")) }; }),
        { share: true, clear: true, behind: true, before: true, cut: false, tap: true }, "the car, then the text on the fading map, then the arrow: " + language + " at " + width + " px");
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await card(page, { config: { location_mode: "embed" }, tracker: "home", ops: GPS }); eq((await look()).strips, 1, "a card with the retired Embedded shows the Summary");
    await card(page, { config: { location_hero: true }, tracker: "home", ops: GPS }); eq([(await look()).button, (await look()).open, (await look()).strips], [true, false, 1], "the Summary with the map button");
    await page.evaluate(() => c.shadowRoot.getElementById("locbtn").click()); await settle(page); eq([(await look()).open, (await look()).strips], [true, 1], "the map takes the place of the vehicle and the Summary stays");
    await page.evaluate(() => c.shadowRoot.getElementById("locbtn").click()); await settle(page); eq((await look()).open, false, "and the vehicle comes back");
    await card(page, { config: { location_hero: true }, ops: PLAIN }); { const v = await look(); eq([v.kind, v.button], ["drawing", true], "without a position the Summary and the button stay"); }
    await card(page, { config: { location_hero: true, location_hide: true }, ops: PLAIN }); eq(await page.evaluate(() => [c.shadowRoot.querySelectorAll(".trstrip").length, c.shadowRoot.getElementById("locbtn").hidden]), [0, true], "hidden without a position: neither the Summary nor the button");
    for (const [config, node] of [[{ location_mode: "expand" }, 1], [{ location_mode: "popup" }, 0], [{ location_mode: "expand", hidden: ["location"] }, 0]]) { await card(page, { config: { ...config, location_hero: true }, tracker: "home", ops: GPS }); eq(await page.evaluate(() => [c.shadowRoot.querySelectorAll(".locsec").length, c.shadowRoot.getElementById("locbtn").hidden]), [node, false], "the map button next to " + JSON.stringify(config)); }

    /* ── the choice in the settings ── */
    const patch = await page.evaluate(async () => { const s = document.createElement("deepal-companion-settings"), got = []; document.getElementById("w").append(s); s.hass = testHass; s.onPatch = (p) => got.push(p); s.cfg = __DEEPAL_COMPANION_UI.normalize({ prefix: "s05", location_on: true }); s.shadowRoot.querySelector('[data-sset="location_mode|trips"]').click(); s.remove(); return got; });
    const old = await page.evaluate(() => { const ask = (sel) => { const s = document.createElement("deepal-companion-settings"), got = []; document.getElementById("w").append(s); s.hass = testHass; s.onPatch = (p) => got.push(p); s.cfg = __DEEPAL_COMPANION_UI.normalize({ prefix: "s05", location_on: true, location_mode: "hero" }); s.shadowRoot.querySelector(sel).click(); s.remove(); return [got[0].location_mode, got[0].location_hero]; }; return [ask('[data-sset="location_mode|expand"]'), ask('[data-tgl="location_hero"]')]; });
    eq(old, [["expand", true], ["popup", false]], "a card with the retired Hero map keeps its button until it is switched off");
    /* ── the "?" of every setting: opens its help, changes nothing, and stands level with its head at one place per kind ── */
    for (const [width, language] of [[320, "el"], [390, "en"], [390, "el"], [820, "el"], [1280, "en"]]) {
      await page.setViewportSize({ width, height: 844 });
      const marks = await page.evaluate(async (language) => {
        const s = document.createElement("deepal-companion-settings"), got = [], faults = [], places = {}, hass = hassOf({ language, locale: { language } });
        const phone = { latitude: 12.3, longitude: 45.6, source_type: "gps", friendly_name: "Phone" };
        hass.states = { ...hass.states, "device_tracker.phone": { entity_id: "device_tracker.phone", state: "home", attributes: phone, last_changed: new Date().toISOString(), last_updated: new Date().toISOString() } };
        hass.entities = { "device_tracker.phone": { entity_id: "device_tracker.phone", platform: "mobile_app", device_id: "p" } };
        localStorage.setItem("deepal-companion-settings-sections", JSON.stringify("all"));
        document.getElementById("w").append(s); s.hass = hass; s.onPatch = (p) => got.push(p);
        s.cfg = __DEEPAL_COMPANION_UI.normalize({ prefix: "s05", location_on: true, location_mode: "trips", location_entity: "", phone_tracker: "device_tracker.phone" });
        for (let i = 0; i < 100 && language !== "en" && !window.__DEEPAL_COMPANION_LANGS?.[language]; i++) await new Promise((r) => setTimeout(r, 20)); /* the long Greek names wrap */
        const box = (e) => e.getBoundingClientRect(), mid = (r) => (r.top + r.bottom) / 2; let count = 0, heads = "";
        for (const tab of [...s.shadowRoot.querySelectorAll("[data-tab]")].map((b) => b.dataset.tab)) {
          s._setTab(tab); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          for (const g of s.shadowRoot.querySelectorAll(".grp.cl > .gh")) g.click();
          for (const open of [false, true]) for (const mark of s.shadowRoot.querySelectorAll(".qm")) {
            const head = mark.closest(".hh"), hw = head?.closest(".hw"), h5 = head?.querySelector(":scope > h5"), control = head?.querySelector(".sw,.stp,:scope > input"), where = tab + ": " + (head || mark.parentElement).textContent.trim().slice(0, 50) + (open ? " (open)" : "");
            if (!head || !hw || !(h5 || control)) { faults.push(where + " is outside the shared head"); continue; }
            if (open) mark.closest("summary").click();
            const q = box(mark), at = box(hw), beside = box(h5 || control), kind = h5 ? "heading" : control.matches(".sw") ? "switch" : control.matches(".stp") ? "stepper" : "input", text = hw.querySelector(".ht");
            if (!q.width) { faults.push(where + " is not visible"); continue; }
            count++; heads += head.textContent;
            if (Math.abs(mid(q) - mid(beside)) > 1) faults.push(where + " is off centre by " + (mid(q) - mid(beside)));
            if (h5 && Math.abs(at.right - q.right) > 1) faults.push(where + " is not at the right edge: " + (at.right - q.right));
            if (!h5 && (beside.left - q.right < 6 || beside.left - q.right > 22)) faults.push(where + " is not beside its control: " + (beside.left - q.right));
            const name = document.createRange(); name.selectNodeContents(h5 || head.querySelector("span"));
            if ([...name.getClientRects()].some((r) => r.right > q.left && r.left < q.right && r.bottom > q.top && r.top < q.bottom)) faults.push(where + " covers its name");
            for (let e = head.nextElementSibling; e; e = e.nextElementSibling) if (box(e).height && box(e).top < q.bottom + 2) faults.push(where + " touches what is below");
            (places[kind] ||= []).push(at.right - q.right);
            if (open && !(text.getClientRects().length && text.textContent.trim().length > 20 && box(text).top >= q.bottom)) faults.push(where + " does not open its help");
            if (!open && text.getClientRects().length) faults.push(where + " shows its help while closed");
          }
        }
        for (const [kind, list] of Object.entries(places)) if (Math.max(...list) - Math.min(...list) > 1) faults.push(kind + ": not one column, " + [...new Set(list.map(Math.round))]);
        s.remove(); localStorage.removeItem("deepal-companion-settings-sections");
        if (/[α-ω]/.test(heads) !== (language === "el")) faults.push("the names are not in " + language);
        return { faults, kinds: Object.keys(places).sort(), enough: count >= 20, saved: got.length };
      }, language);
      eq(marks, { faults: [], kinds: ["heading", "input", "stepper", "switch"], enough: true, saved: 0 }, `the "?" of every setting at ${width} px (${language})`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    eq(patch.length, 1, "one change"); eq(patch[0].location_mode, "trips", "the choice"); eq(patch[0].order.indexOf("location"), patch[0].order.indexOf("status") + 1, "the strip goes under the vehicle image");

    /* ── a card that left the page ── */
    await card(page, { tracker: "home", ops: GPS }); await open(page); await page.evaluate(() => { window.gone = c; c.remove(); asked.length = 0; testHass.states["sensor.s05_total_odometer"].state = "3000"; }); await page.clock.runFor(400000); await page.evaluate(() => { gone.hass = hassOf(); }); await settle(page);
    eq(await names(page), [], "a removed card asks nothing"); ok(await page.evaluate(() => maps.every((m) => !m.isConnected || !m.paths?.length)), "and holds no line");
    await page.evaluate(() => { document.getElementById("w").append(gone); gone.hass = testHass; }); await settle(page); ok((await body(page)).includes("Map & Trips") && (await names(page)).includes("trips_list"), "back on the page, its open window is filled again");

    /* ── privacy ── */
    await card(page, { tracker: "not_home", ops: GPS }); await open(page); await press(page, "[data-tr=tab][data-v=trips]"); await press(page, `[data-id="${DAY[0].id}"]`);
    const seen = await page.evaluate(() => c.shadowRoot.innerHTML + document.title + location.href + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    ok(!LEAK.test(seen), "no coordinate in the page, its address, its title or the browser's storage"); eq(lines.filter((l) => LEAK.test(l)), [], "no coordinate in the console"); eq(lines.filter((l) => l.startsWith("PAGEERROR")), [], "no page error");
    eq(await page.evaluate(() => services), [], "no service call");
    console.log("PASS: map and trips (" + checks + " checks)");
  } catch (error) { console.error(error); console.error(lines.slice(-6)); process.exitCode = 1; }
  finally { await browser.close(); server.close(); }
})();
