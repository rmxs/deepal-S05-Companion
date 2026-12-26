/* Conditions built for the "parked" alerts: the defaults and the user's own advanced rows. Plain Node, no browser: node tests/test_advanced_conditions.cjs */
const assert = require("assert"), path = require("path"), {pathToFileURL} = require("url");
(async () => {
  const {createNotificationRules} = await import(pathToFileURL(path.join(__dirname, "..", "custom_components", "deepal_companion", "frontend", "notification-rules.js")).href);
  const K = {T: (t, ...a) => t.replace(/\{(\d+)\}/g, (m, i) => a[i] ?? ""), DIAG: [], OPEN_ITEMS: [["binary_sensor.front_left_door", "Front left door"]], TIRES: [], resolveId: (hass, cfg, key) => key.replace(".", ".s05_")};
  const NF = createNotificationRules(K);
  const states = {};
  for (const e of ["sensor.s05_power_status", "binary_sensor.s05_engine", "sensor.s05_total_odometer", "lock.s05_doors", "binary_sensor.s05_doors_lock_state", "binary_sensor.s05_low_beam", "binary_sensor.s05_high_beam", "binary_sensor.s05_any_door_open", "cover.s05_windows", "binary_sensor.s05_charger_plugged", "binary_sensor.s05_charging", "binary_sensor.s05_climate_on", "sensor.s05_battery_level", "binary_sensor.s05_front_left_door"]) states[e] = {state: "off"};
  const hass = {states};
  const rule = (events) => NF.localRules(hass, {prefix: "s05", notify: {events}}).find((r) => r.preset === "unlocked");

  const def = rule({});
  assert(def.condition.includes("is_state('sensor.s05_power_status', 'off') or"), "default: off, or on and not moving");
  assert(def.condition.includes("total_odometer"), "default uses the odometer");
  assert.equal(def.preset_options.adv.on, false);

  const advanced = rule({unlocked: {adv: {on: true, mode: "any", rows: [{s: "power", v: "off", t: 15}, {s: "odo", v: "still", t: 30}]}}});
  assert(advanced.condition.includes("is_state('sensor.s05_power_status', 'off') and (states.sensor.s05_power_status is not none and (now() - states.sensor.s05_power_status.last_changed).total_seconds() >= 900)"));
  assert(def.condition.includes("states.sensor.s05_total_odometer is not none and (now() - states.sensor.s05_total_odometer.last_changed)"), "a missing odometer is not an error");
  assert(advanced.condition.includes("states.sensor.s05_total_odometer.last_changed).total_seconds() >= 1800"));
  assert(/\) or \(now\(\)/.test(advanced.condition) || advanced.condition.includes(" or "), "any = or");
  assert(!advanced.condition.includes("is_state('sensor.s05_power_status', 'on')"), "the default gate is replaced");

  const all = rule({unlocked: {adv: {on: true, mode: "all", rows: [{s: "lights", v: "on", t: 0}, {s: "odo", v: "still", t: 1}]}}});
  assert(all.condition.includes("(is_state('binary_sensor.s05_low_beam', 'on')) or (is_state('binary_sensor.s05_high_beam', 'on'))"), "lights: any of them on");
  assert(all.condition.includes(">= 120"), "a still odometer counts at least 2 minutes");
  assert(all.condition.includes(") and ("), "all = and");

  /* A range in a text is written in the unit of the odometer, whatever unit its own sensor uses; what is saved keeps "km". */
  const units = (h, unit) => ({ miles: unit === "mi", d: unit === "mi" ? "mi" : "km", k: unit === "mi" ? 0.621371192 : 1, t: K.T }), M = createNotificationRules({ ...K, units });
  const car = { states: { "sensor.s05_total_odometer": { attributes: { unit_of_measurement: "mi" } }, "sensor.s05_remaining_range": { attributes: { unit_of_measurement: "mi" } }, "sensor.s05_fuel_range": { attributes: { unit_of_measurement: "km" } } } }, cfg = { prefix: "s05" };
  const saved = "Battery {battery}%, {range} km, {fuel_range} km, 5 km", seen = M.shownText(car, cfg, saved);
  assert.equal(seen, "Battery {battery}%, {range} mi, {fuel_range} mi, 5 km");
  assert.equal(M.keptText(car, cfg, seen), saved, "typing in the shown text saves the same text");
  assert.equal(M.keptText({ states: {} }, cfg, "{range} mi"), "{range} mi", "a km car's own text is never touched");
  /* The limit of "Low fuel" is saved in km and shown and typed in the unit of the odometer. */
  const thr = M.EV.fuel_low.thr, mi = M.limit(car, cfg, thr), km = M.limit({ states: {} }, cfg, thr);
  assert.deepEqual([mi.show(50), mi.min, mi.max, mi.step], [31, 6, 249, 1]);
  for (let v = mi.min; v <= mi.max; v++) { const kept = mi.keep(v); assert(Number.isInteger(kept) && kept >= thr.min && kept <= thr.max, "saved in whole km within the limits"); assert.equal(mi.show(kept), v, "the number typed in miles comes back"); }
  assert(Number.isNaN(mi.keep(NaN)), "an empty field stays invalid");
  assert.deepEqual([km.show(50), km.keep(55), km.min, km.max, km.step], [50, 55, thr.min, thr.max, thr.step], "a km car is untouched");
  assert.equal(M.limit(car, cfg, M.EV.battery_low.thr).show(20), 20, "a percentage is not a distance");

  const off = rule({unlocked: {adv: {on: false, mode: "any", rows: [{s: "power", v: "on", t: 5}]}}});
  assert(off.condition.includes("total_odometer"), "advanced off: the default gate stays");
  const junk = rule({unlocked: {adv: {on: true, mode: "x", rows: [{s: "nope", v: "on", t: 1}, {s: "power", v: "bad", t: 1}, null]}}});
  assert.deepEqual(junk.preset_options.adv, {on: true, mode: "any", rows: []}, "unknown rows are dropped");
  assert(junk.condition.includes("total_odometer"), "no valid rows: the default gate stays");
  const nodoor = NF.localRules({states: {"sensor.s05_power_status": {state: "off"}, "lock.s05_doors": {state: "locked"}}}, {prefix: "s05", notify: {events: {unlocked: {adv: {on: true, mode: "any", rows: [{s: "win", v: "open", t: 0}]}}}}}).find((r) => r.preset === "unlocked");
  assert(nodoor && !nodoor.condition.includes("cover.s05_windows"), "a sensor the car does not have is ignored");
  /* "Why isn't it sending?": the same conditions, one by one */
  assert(def.checks.length >= 4 && def.checks[0].label === "Doors are unlocked", "defaults: the situation, then the parked checks");
  assert(def.checks.some((c) => c.label === "Power status is off" && c.show.includes("states('sensor.s05_power_status')")), "default: power check shows the value");
  assert(advanced.checks.some((c) => c.label.startsWith("Odometer: Not changing for at least 30 min") && c.show.includes("odometer last changed")), "advanced: one check per row");
  assert(advanced.checks.some((c) => c.label === "Any of your conditions is true"), "advanced: the combination");
  assert(def.checks.every((c) => c.label && c.test.includes("{{")), "every check is a template");
  assert(def.checks.every((c) => typeof c.help === "string" && c.help.length > 20 && c.help.length <= 1500), "default: every check has an explanation");
  assert(advanced.checks.every((c) => c.help && c.help.length <= 1500), "advanced: every check has an explanation");
  assert(def.checks.find((c) => c.label === "Power status is off").show.includes("changed"), "values say when the sensor last changed");
  const unparked = NF.localRules(hass, {prefix: "s05", notify: {events: {unlocked: {parked: false}}}}).find((r) => r.preset === "unlocked");
  assert.equal(unparked.checks.length, 1, "not parked: only the situation");
  /* climate is a part of the comfort alert, also on a car without seat or wheel heating, and never because of a remote start (15 minutes) */
  assert(!NF.EV.climate, "no separate climate alert");
  const comfort = (list, delay) => NF.localRules({states: Object.fromEntries(list.map((e) => [e, {state: "off"}]))}, {prefix: "s05", notify: {events: {comfort: {delay}}}}).find((r) => r.preset === "comfort");
  assert(comfort(["binary_sensor.s05_climate_on"], 10).condition.includes("is_state('binary_sensor.s05_climate_on', 'on') and (states.binary_sensor.s05_climate_on is not none and (now() - states.binary_sensor.s05_climate_on.last_changed).total_seconds() >= 600)"), "10 minutes before the alert's own 10: 20 in all");
  assert(comfort(["climate.s05_cabin_climate"], 30).condition.includes("states('climate.s05_cabin_climate') not in ['off', 'unavailable', 'unknown'] and (states.climate.s05_cabin_climate is not none and (now() - states.climate.s05_cabin_climate.last_changed).total_seconds() >= 0)"), "a car without the running sensor");
  assert(!comfort(["number.s05_front_left_seat_heating_level"], 10).condition.includes("climate"), "a car without climate readings");
  assert(!comfort(["sensor.s05_power_status"], 10), "a car with none of them has no such alert");
  console.log("advanced conditions: ok");
})().catch((e) => { console.error(e); process.exit(1); });
