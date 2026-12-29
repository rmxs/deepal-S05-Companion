// Remaining charge time: "22:53" and plain minutes ("1373") both become hours and minutes. Plain node. Run: node tests/test_charge_left.cjs
const fs = require("fs"), path = require("path"), assert = require("assert");
const src = fs.readFileSync(path.join(__dirname, "..", "source", "ui", "ui-tools.js"), "utf8");
const UI = new Function(src.slice(0, src.indexOf("\nconst sheetHd")) + "\nreturn UI;")();
assert.equal(UI.leftHm("22:53"), "22:53");
assert.equal(UI.leftHm("1373"), "22:53");
assert.equal(UI.leftHm("45"), "0:45");
assert.equal(UI.leftHm(" 61 "), "1:01");
assert.equal(UI.leftHm("1373.4"), "22:53");
assert.equal(UI.leftHm("unavailable"), "unavailable");
assert.equal(UI.leftHm(null), "");
const hours = UI.chargeTarget(40, true, "1373", 80, 0), same = UI.chargeTarget(40, true, "22:53", 80, 0);
assert.ok(hours.eta && same.eta && hours.eta.getTime() === same.eta.getTime(), "the target estimate reads minutes like H:MM");
/* one answer for when a charge ends: the target while it is ahead, else full; unknown stays unknown */
const end = (...a) => { const e = UI.chargeEnd(...a, 0); return [e.pct, e.minutes, e.eta && e.eta.getTime() / 60000]; };
assert.deepEqual(end(68, true, "01:20", 80), [80, 30, 30], "12 of 32 points take 30 of 80 minutes");
assert.deepEqual(end(68, true, "80", 80), [80, 30, 30], "plain minutes count the same");
for (const target of [0, 100, 68, 50]) assert.deepEqual(end(68, true, "01:20", target), [100, 80, 80], "no target, 100 % or a target already reached: full");
assert.deepEqual(end(68, true, "unavailable", 80), [100, null, null]); assert.deepEqual(end(null, true, "01:20", 80), [100, 80, null]); assert.deepEqual(end(68, false, "01:20", 80), [100, 80, null], "not charging: no end");
console.log("ok   remaining charge time in minutes and in H:MM gives the same hours and minutes and the same target estimate");
// Entity detection is by translation key, so Italian (or any) entity names do not matter; without the formatted sensor the card uses the minutes sensor.
const card = fs.readFileSync(path.join(__dirname, "..", "source", "card.js"), "utf8");
const slice = card.slice(card.indexOf("const PFX_SIG"), card.indexOf("const hasFuel"));
const resolveId = new Function(slice + "\nreturn resolveId;")();
const reg = (withFormatted) => {
  const e = { "sensor.s05_livello_batteria": ["battery_level"], "lock.s05_porte": ["doors"], "sensor.s05_autonomia": ["remaining_range"], "sensor.s05_tempo_di_ricarica_rimanente": ["remaining_charge_time"] };
  if (withFormatted) e["sensor.s05_tempo_di_ricarica_rimanente_h_mm"] = ["remaining_charge_time_formatted"];
  return Object.fromEntries(Object.entries(e).map(([id, [tk]]) => [id, { entity_id: id, platform: "deepal", translation_key: tk, device_id: "d1" }]));
};
const hass = (withFormatted) => { const entities = reg(withFormatted); return { entities, states: Object.fromEntries(Object.keys(entities).map((id) => [id, { state: "1", attributes: {} }])) }; };
const cfg = { prefix: "s05" }, key = "sensor.remaining_charge_time_h_mm";
assert.equal(resolveId(hass(true), cfg, key), "sensor.s05_tempo_di_ricarica_rimanente_h_mm", "Italian names: the formatted sensor is found by translation key");
assert.equal(resolveId(hass(false), cfg, key), "sensor.s05_tempo_di_ricarica_rimanente", "no formatted sensor: the minutes sensor is used");
assert.equal(resolveId(hass(false), { ...cfg, entities: { [key]: "sensor.s05_tempo_di_ricarica_rimanente" } }, key), "sensor.s05_tempo_di_ricarica_rimanente", "a saved mapping still wins");
const old = hass(false); // an older integration: the H:MM sensor exists but has another translation key
old.entities["sensor.s05_tempo_di_ricarica_rimanente_h_mm"] = { entity_id: "sensor.s05_tempo_di_ricarica_rimanente_h_mm", platform: "deepal", translation_key: "remaining_charge_time_hmm", device_id: "d1" };
old.states["sensor.s05_tempo_di_ricarica_rimanente_h_mm"] = { state: "7:15", attributes: {} };
assert.equal(resolveId(old, cfg, key), "sensor.s05_tempo_di_ricarica_rimanente_h_mm", "another translation key: the entity id ending in _h_mm is used, not the minutes sensor");
console.log("ok   remaining charge time: found by translation key in any language, minutes sensor as the fallback");
