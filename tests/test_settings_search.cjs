// Settings search: the registry and the ranking (plain node, no browser). Run: node tests/test_settings_search.cjs
// The browser half (results in the real Settings page, navigation, keyboard, Studio coverage) runs inside
// tests/test_control_center.cjs (CONTROL_CENTER_ONLY).
// 1) Ranking: an exact name beats a description match ("Location" puts Map & Trips before Charging profiles & tariffs),
//    partial words, case, accents and synonyms all match, every query word must match.
// 2) Every nested setting names a workspace that opens, and a label that exists in the app and in all four languages.
// 3) Every destination of the Settings page (and the ones added to the search) is searchable.
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm"), { pathToFileURL } = require("url");
const ROOT = path.join(__dirname, "..");
const FRONT = path.join(ROOT, "custom_components", "deepal_companion", "frontend");
const CODES = ["de", "el", "es", "it"];

function dictionaries() {
  const out = {};
  for (const code of CODES) {
    const ctx = { window: {} }; vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(FRONT, "lang", code + ".js"), "utf8"), ctx);
    out[code] = ctx.window.__DEEPAL_COMPANION_LANGS[code].dict;
  }
  return out;
}

(async () => {
  const mod = await import(pathToFileURL(path.join(FRONT, "settings-search.js")).href);
  const { buildRegistry, searchRegistry, NESTED, WORDS } = mod;
  const dest = [
    ["card", "mdi:card-text-outline", "Card & appearance", "Layout, controls and preview", "open:card"],
    ["charger", "mdi:ev-plug-type2", "Charger setup", "Device mapping and safety", "open:charger-setup"],
    ["tariffs", "mdi:ev-station", "Charging profiles & tariffs", "Locations and prices", "open:tariffs"],
    ["alerts", "mdi:bell-outline", "Alert Center", "Rules, custom alerts, delivery and quiet hours", "open:alerts"],
    ["protection", "mdi:shield-check-outline", "Automation protection", "Battery and retry policies", "open:protection"],
    ["comfort", "mdi:car-seat-heater", "Comfort defaults", "Temperature, duration, seats and steering wheel", "open:comfort"],
    ["maintenance", "mdi:wrench-outline", "Maintenance setup", "Intervals and reminders", "open:maintenance"],
    ["data", "mdi:database-outline", "Data management", "History and backups", "open:data"],
    ["app", "mdi:tune-variant", "App", "Data update rate, card page and sidebar", "open:app"],
    ["quiet", "mdi:weather-night", "Quiet hours", "Alerts wait until these hours end", "open:quiet"],
    ["schedules", "mdi:fan", "Preconditioning", "Warm or cool the car before you drive", "open:schedules"],
    ["charge", "mdi:ev-plug-type2", "Charge target", "Target for the card and the Charger limit", "open:charge"],
    ["plan", "mdi:clock-outline", "Charge Plan", "Scheduled charging (vehicle)", "open:plan"],
    ["energy", "mdi:lightning-bolt", "Energy", "Charging, costs and session history", "open:energy"],
    ["activity", "mdi:history", "Car logs", "Vehicle activity timeline", "open:activity"],
    ["location-setup", "mdi:map-marker-radius", "Map & Trips", "Turn it on, choose the tracker and the map", "open:location-setup"],
    ["location", "mdi:map", "Map & Trips", "Where the car is now, and its trips", "open:location"],
    ["fuel", "mdi:gas-station-outline", "Fuel & Refuelling", "Refuelling, costs and consumption", "open:fuel"],
    ["sessions", "mdi:ev-station", "Charging Sessions", "All charges, prices and costs", "open:sessions"],
    ["battery-history", "mdi:chart-line", "Battery history", "Battery level and activity over time", "open:battery-history"],
  ];
  const studio = [
    { tab: "layout", tabName: "Layout", group: "", section: "Map & Trips", label: "Map & Trips", note: "", keys: [], head: true },
    { tab: "layout", tabName: "Layout", group: "", section: "Map & Trips", label: "Display mode", note: "Expandable, popup or hero map", keys: ["location_mode"], head: false },
    { tab: "layout", tabName: "Layout", group: "", section: "Map & Trips", label: "Hide unavailable location", note: "", keys: ["location_hide"], head: false },
    { tab: "look", tabName: "Appearance", group: "", section: "Colours", label: "Accent colour", note: "", keys: ["accent"], head: false },
    { tab: "vehicle", tabName: "Vehicle", group: "", section: "Tyres", label: "Pressure check", note: "", keys: ["tire_check"], head: false },
    { tab: "advanced", tabName: "Advanced", group: "Look", section: "Colours", label: "Battery colours", note: "Thresholds", keys: ["battery_low"], head: false },
  ];
  const registry = buildRegistry({ dest, studio, admin: true, fuel: true });
  const ids = (query, list = registry) => searchRegistry(list, query).map(entry => entry.id);
  const first = (query, list = registry) => ids(query, list)[0];

  // 1) ranking
  assert.equal(first("Location"), "ws:location-setup", "Location: the Map & Trips destination comes first");
  const location = ids("Location");
  assert.ok(location.includes("ws:tariffs"), "the tariffs destination still matches through its description");
  assert.ok(location.indexOf("ws:location-setup") < location.indexOf("ws:tariffs"), "an exact name ranks above a description match");
  assert.ok(location.indexOf("card:layout:Map & Trips:") < location.indexOf("ws:tariffs"), "a section named Map & Trips ranks above a description match");
  for (const query of ["gps", "map", "GPS", "position"]) assert.equal(first(query), "ws:location-setup", query + " finds the vehicle location");
  assert.equal(first("tariff"), "ws:tariffs", "tariff");
  assert.equal(first("quiet hours"), "ws:quiet", "an exact name wins over the Alert Center description");
  assert.ok(ids("quiet").includes("ws:alerts"), "the Alert Center (which holds quiet hours) is found too");
  assert.equal(first("protection"), "ws:protection");
  assert.equal(first("maintenance"), "ws:maintenance");
  assert.equal(first("preconditioning"), "ws:schedules");
  assert.equal(first("health"), "nested:health-checks", "health still finds the Health checks (Health itself is in the Control Center bar)");
  assert.ok(ids("notification").slice(0, 5).includes("ws:alerts"), "notification finds the Alert Center near the top");
  assert.ok(ids("colour").some(id => id.startsWith("card:look:Colours")), "colour finds the Studio colours");
  assert.ok(ids("color").some(id => id.startsWith("card:look:Colours")), "color (US spelling) is a synonym");
  assert.ok(ids("theme").some(id => id.startsWith("card:look:")), "theme finds the Appearance settings");
  assert.ok(ids("layout").some(id => id.startsWith("card:layout:")), "layout");
  assert.ok(ids("sensor").length > 0, "sensor");
  assert.ok(ids("temperature").includes("ws:comfort"), "temperature finds the comfort defaults");
  assert.ok(ids("battery").includes("ws:protection") && ids("battery").includes("ws:battery-history"), "battery");
  assert.ok(ids("charging").length > 3, "charging");
  assert.ok(ids("tyre").some(id => id.includes("Pressure")), "tyre finds the tire pressure check (synonym)");
  assert.deepEqual(ids("loca").slice(0, 1), ["ws:location-setup"], "a partial word matches");
  assert.equal(first("LOCATION"), first("location"), "case does not matter");
  assert.equal(first("vehícle locatión"), "ws:location-setup", "accents do not matter");
  /* the configuration destination outranks the read-only map for every location word, in every language */
  for (const query of ["location", "gps", "map", "position", "zone", "tracker"]) {
    const list = ids(query);
    assert.equal(list[0], "ws:location-setup", query + ": the settings come first");
    if (list.includes("ws:location")) assert.ok(list.indexOf("ws:location-setup") < list.indexOf("ws:location"), query + ": settings above the map");
  }
  assert.ok(ids("map").includes("ws:location"), "the map itself is still found");
  for (const query of ["ubicacion", "mapa", "posizione", "mappa", "standort", "karte", "θεση", "χαρτης"]) assert.equal(first(query), "ws:location-setup", query + ": a translated location word finds the settings first");
  assert.deepEqual(ids("zzqx"), [], "no match is an empty list");
  assert.deepEqual(ids("   "), [], "a blank query matches nothing");
  assert.deepEqual(ids("location zzqx"), [], "every word must match");
  assert.ok(ids("display mode").includes("card:layout:Map & Trips:Display mode"), "a Studio row is found by its own name, with its path");
  assert.equal(first("Map and trips"), "ws:location-setup", "the earlier name of the feature still finds it");
  assert.equal(first("hide when the location is unavailable"), "card:layout:Map & Trips:Hide unavailable location", "the earlier name of a setting still finds it");
  const row = registry.find(entry => entry.id === "card:layout:Map & Trips:Display mode");
  assert.deepEqual(row.path, ["Settings", "Card & appearance", "Layout", "Map & Trips"], "the path shows where the setting lives");
  assert.deepEqual(row.focus, { tab: "layout", section: "Map & Trips", keys: ["location_mode"], label: "Display mode", head: false }, "the focus target the Studio reveals");
  assert.deepEqual(ids("location_mode"), [], "a technical key is no search result by itself");

  // notifications: every part of the Alert Center is reachable by name and opens a real tab
  const nested = id => registry.find(entry => entry.id === "nested:" + id);
  for (const [query, id, act] of [["notification rules", "alerts-rules", "open:alerts-rules"], ["recipients", "alerts-phones", "open:alerts-delivery"], ["quiet hours", "alerts-quiet", "open:quiet"], ["live notifications", "alerts-live", "open:live"], ["quick alerts", "alerts-quick", "open:alerts-rules"], ["phones", "alerts-phones", "open:alerts-delivery"]]) {
    assert.ok(ids(query).slice(0, 3).some(found => found === "nested:" + id || found === "ws:quiet"), query + " finds " + id + " near the top: " + ids(query).slice(0, 4));
    assert.equal(nested(id).act, act, id + " opens " + act);
  }
  assert.equal(nested("alerts-rules").find, "Quick setup", "Notification rules scrolls to a control that the Rules tab renders");
  assert.ok(ids("Valet").includes("nested:alerts-valet"), "Valet finds the Valet settings in the Alert Center");
  assert.equal(nested("alerts-valet").act, "open:alerts-rules", "Valet opens the Rules tab");
  assert.equal(nested("alerts-valet").find, "Valet", "and scrolls to the Valet line");
  // conditions: a battery-only car does not offer the fuel destination; Record Service is administrator only
  const phev = buildRegistry({ dest, studio: [], admin: true, fuel: true }), bev = buildRegistry({ dest, studio: [], admin: false, fuel: false });
  assert.ok(ids("refuelling", phev).includes("ws:fuel"), "a plug-in hybrid finds Fuel & Refuelling");
  assert.ok(!ids("refuelling", bev).includes("ws:fuel"), "an electric car does not");
  assert.ok(ids("record service", phev).includes("nested:maintenance-record"), "an administrator finds Record Service");
  assert.ok(!ids("record service", bev).includes("nested:maintenance-record"), "a non-administrator does not");

  // translated labels: the search reads the translated title as well as the English one
  const german = key => ({ "Map & Trips": "Fahrzeugstandort", "Charging profiles & tariffs": "Ladeprofile & Tarife", "Locations and prices": "Orte und Preise" }[key] || key);
  assert.equal(searchRegistry(registry, "Fahrzeugstandort", german)[0].id, "ws:location-setup", "a translated name finds its setting first");
  assert.equal(searchRegistry(registry, "standort", german)[0].id, "ws:location-setup", "a partial translated word matches");
  assert.equal(searchRegistry(registry, "vehicle location", german)[0].id, "ws:location-setup", "the English name still works in another language");

  // every language: the translated name of a destination and of a nested setting finds it first (real dictionaries)
  const real = dictionaries();
  for (const code of CODES) {
    const tr = key => real[code][key] || key;
    assert.equal(searchRegistry(registry, tr("Map & Trips"), tr)[0].id, "ws:location-setup", code + ": the translated Map & Trips finds the destination first");
    assert.equal(searchRegistry(registry, tr("Quiet hours"), tr)[0].id, "ws:quiet", code + ": the translated Quiet hours finds the destination first");
    assert.equal(searchRegistry(registry, tr("Charging profiles & tariffs"), tr)[0].id, "ws:tariffs", code + ": the translated tariffs destination is found first");
    assert.equal(searchRegistry(registry, "Map & Trips", tr)[0].id, "ws:location-setup", code + ": the English name still finds it");
    assert.equal(searchRegistry(registry, tr("Battery protection"), tr)[0].id, "nested:protection-battery", code + ": a nested setting is found by its translated name");
    assert.ok(searchRegistry(registry, "gps", tr).some(entry => entry.id === "ws:location-setup"), code + ": the English technical term GPS still works");
    /* D-01: the Charge target (the desired percentage) is found by its name, its previous name and its translation, and
       opens the Charge target editor (open:charge); the Charger limit (the mechanism) stays a separate, findable setting */
    const charge = entry => entry.id === "charge-limit" || entry.id === "nested:charge-limit";
    for (const query of ["Charge target", "charge limit", tr("Charge target")]) {
      const hit = searchRegistry(registry, query, tr).find(charge);
      assert.ok(hit, code + ": '" + query + "' finds the Charge target");
      assert.equal(hit.act, "open:charge", code + ": and it opens the Charge target editor, not Charger setup");
    }
    assert.equal(searchRegistry(registry, tr("Charge target"), tr).find(charge) !== undefined, true, code + ": the translated Charge target is found");
    assert.ok(searchRegistry(registry, tr("Charger limit"), tr).length > 0, code + ": the translated Charger limit finds something");
    assert.notEqual(tr("Charge target"), tr("Charger limit"), code + ": the desired target and the enforcing limit have different names");
  }

  // 2) nested settings: workspace, label in the app, label in every language
  const sources = fs.readdirSync(FRONT).filter(name => name.endsWith(".js") && !name.endsWith(".min.js") && !name.startsWith("lang")).map(name => fs.readFileSync(path.join(FRONT, name), "utf8")).join("\n");
  const known = new Set(["open:alerts-rules", "open:alerts-delivery", "open:card", "open:charger-setup", "open:tariffs", "open:alerts", "open:quiet", "open:live", "open:comfort", "open:schedules", "open:protection", "open:charge", "open:plan", "open:maintenance", "open:record", "open:data", "open:diagnostics", "open:app"]);
  const dicts = dictionaries(), problems = [];
  const control = fs.readFileSync(path.join(FRONT, "companion-control-center.js"), "utf8");
  for (const [id, icon, title, text, act, find, words, via] of NESTED) {
    if (!known.has(act)) problems.push(id + ": unknown workspace " + act);
    if (!/^mdi:[a-z0-9-]+$/.test(icon)) problems.push(id + ": icon " + icon);
    /* the label stands in the module that draws that window, not only somewhere in the app */
    const drawn = { "open:charger-setup": ["companion-charger.js"], "open:protection": ["companion-control-center.js"], "open:comfort": ["precondition-controls.js"] }[act]?.map(name => fs.readFileSync(path.join(FRONT, name), "utf8")).join("\n") || sources;
    const labels = [find].flat(); if (!labels.some(label => drawn.toLowerCase().includes(label.toLowerCase()))) problems.push(id + ": label not found in its window: " + find);
    for (const key of [title, ...labels, ...via]) for (const code of CODES) if (!(key in dicts[code]) && !/^[A-Za-z]+( \([a-z]+\))?$/.test("") ) { if (!(key in dicts[code])) problems.push(id + ": " + code + " lacks " + key); }
    if (!(text in dicts.de)) problems.push(id + ": description not translated: " + text);
  }
  // the search texts that are not literal t() calls are covered here: every destination text and the search UI strings
  for (const [id, , title, text] of dest) for (const key of [title, text]) if (!(key in dicts.de)) problems.push("destination " + id + ": de lacks " + key);
  for (const key of ["Search settings", "Clear search", "1 result", "{0} results", "0 results", "No settings match “{0}”.", "Settings"]) for (const code of CODES) if (!(key in dicts[code])) problems.push(code + " lacks " + key);
  assert.deepEqual([...new Set(problems)], [], "nested settings and search texts are real and translated:\n" + [...new Set(problems)].join("\n"));

  // 3) every id in WORDS belongs to a destination the Control Center offers (a renamed destination cannot lose its keywords)
  const offered = new Set([...dest.map(entry => entry[0]), "record"]);
  for (const id of Object.keys(WORDS)) assert.ok(offered.has(id), "WORDS has keywords for an unknown destination: " + id);
  for (const [id] of dest) assert.ok(registry.some(entry => entry.id === "ws:" + id), "destination " + id + " is searchable");
  for (const id of offered) if (id !== "record") assert.ok(control.includes('"' + id + '"'), "the Control Center still has a destination " + id);
  console.log("PASS: settings search registry and ranking (" + registry.length + " entries, " + NESTED.length + " nested)");
})().catch(error => { console.error(error); process.exit(1); });
