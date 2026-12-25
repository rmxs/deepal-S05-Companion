// Vehicle location: the shared model used by the Embedded section, the Expandable row, the Popup Quick Action and
// the shared window. Synthetic Home Assistant states only; no real coordinates and no real entity.
// Run: node tests/test_vehicle_location.cjs
const assert = require("assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");

function loadModel() {
  const code = fs.readFileSync(path.join(ROOT, "source/core/location-model.js"), "utf8");
  const ctx = {
    T: (text, ...args) => String(text).replace(/\{(\d+)\}/g, (m, i) => String(args[Number(i)] ?? "")),
    hash32: (text) => "h" + String(text).replace(/[^\d]/g, "").slice(0, 6),
    resolveId: (hass, c, key) => (key === "lock.doors" ? "lock.s05_doors" : ""),
    effPrefix: () => "s05",
  };
  vm.createContext(ctx);
  vm.runInContext(code + "\nthis.api={LOCATION_MODES,locMode,locNum,locCoord,locEntityAuto,locEntity,locZones,locHome,locZoneAt,locZoneNamed,locDistance,locRead,locView,locAction,locActionView,locSig,locAgo,locHeading,locBearing,locStep,locHistoryHeading};", ctx, { filename: "location-model.js" });
  return ctx.api;
}
const M = loadModel();

// ── synthetic Home Assistant ────────────────────────────────────────────────
function hassFixture(states, entities) {
  return { states: states || {}, entities: entities || {} };
}
const tracker = (state, attributes, updated) => ({ entity_id: "device_tracker.s05_location", state, attributes: attributes || {}, last_updated: updated || "2026-12-10T09:00:00Z" });
const base = { location_on: true, location_entity: "device_tracker.s05_location", location_mode: "expand", location_hide: true };

// ── coordinate validation ───────────────────────────────────────────────────
assert.deepEqual(M.locCoord(37.98, 23.72), { lat: 37.98, lon: 23.72 }, "valid coordinates pass");
assert.deepEqual(M.locCoord(0, 0), { lat: 0, lon: 0 }, "0,0 is a coordinate pair, not a missing value");
assert.strictEqual(M.locCoord(null, 23.7), null, "missing latitude is rejected");
assert.strictEqual(M.locCoord(37.9, undefined), null, "missing longitude is rejected");
assert.strictEqual(M.locCoord("", ""), null, "empty strings are not coordinates");
assert.strictEqual(M.locCoord("north", "east"), null, "text is not a coordinate");
assert.strictEqual(M.locCoord(NaN, 23.7), null, "NaN is rejected");
assert.strictEqual(M.locCoord(Infinity, 23.7), null, "Infinity is rejected");
assert.strictEqual(M.locCoord(37.9, -Infinity), null, "negative Infinity is rejected");
assert.strictEqual(M.locCoord(90.1, 0), null, "latitude above 90 is rejected");
assert.strictEqual(M.locCoord(-90.1, 0), null, "latitude below -90 is rejected");
assert.strictEqual(M.locCoord(0, 180.1), null, "longitude above 180 is rejected");
assert.strictEqual(M.locCoord(0, -180.1), null, "longitude below -180 is rejected");
assert.deepEqual(M.locCoord(0, 23.7), { lat: 0, lon: 23.7 }, "a zero latitude stays valid");
assert.deepEqual(M.locCoord(37.9, 0), { lat: 37.9, lon: 0 }, "a zero longitude stays valid");
assert.deepEqual(M.locCoord("37.9", "23.7"), { lat: 37.9, lon: 23.7 }, "numeric text from an attribute is accepted");

// ── entity discovery ────────────────────────────────────────────────────────
const carEntities = {
  "lock.s05_doors": { entity_id: "lock.s05_doors", device_id: "car", platform: "deepal" },
  "device_tracker.s05_location": { entity_id: "device_tracker.s05_location", device_id: "car", name: "S05 location", platform: "deepal" },
};
assert.strictEqual(M.locEntityAuto(hassFixture({ "device_tracker.s05_location": tracker("home", { latitude: 1, longitude: 2 }) }, carEntities), base), "device_tracker.s05_location", "the car's own tracker is found");
assert.strictEqual(M.locEntityAuto(hassFixture({}, carEntities), base), "device_tracker.s05_location", "a tracker that reports nothing yet is still found");
const ambiguous = { ...carEntities, "device_tracker.s05_second": { entity_id: "device_tracker.s05_second", device_id: "car", name: "Second", platform: "deepal" } };
assert.strictEqual(M.locEntityAuto(hassFixture({}, ambiguous), base), "", "two equally good trackers mean: ask the user");
const phone = { ...carEntities, "device_tracker.s05_phone": { entity_id: "device_tracker.s05_phone", device_id: "car", name: "my phone", platform: "mobile_app" } };
assert.strictEqual(M.locEntityAuto(hassFixture({}, phone), base), "device_tracker.s05_location", "a phone tracker of the car device is never chosen");
const otherTracker = { "lock.s05_doors": carEntities["lock.s05_doors"], "device_tracker.s05_location": carEntities["device_tracker.s05_location"], "device_tracker.s05_other_car": { entity_id: "device_tracker.s05_other_car", device_id: "other", platform: "deepal" } };
assert.strictEqual(M.locEntityAuto(hassFixture({}, otherTracker), base), "device_tracker.s05_location", "another vehicle's tracker is not used");
assert.strictEqual(M.locEntityAuto(hassFixture({}, { "lock.s05_doors": carEntities["lock.s05_doors"] }), base), "", "no tracker at all gives no guess");
assert.strictEqual(M.locEntity(hassFixture({}, carEntities), { ...base, location_entity: "device_tracker.my_car" }), "device_tracker.my_car", "manual selection wins, even when the entity is unknown");

// ── Home Assistant zones ────────────────────────────────────────────────────
const zoneStates = {
  "zone.home": { entity_id: "zone.home", attributes: { latitude: 37.98, longitude: 23.72, radius: 100, friendly_name: "Home", icon: "mdi:home" }, state: "0" },
  "zone.work": { entity_id: "zone.work", attributes: { latitude: 37.99, longitude: 23.73, radius: 120, friendly_name: "Work", icon: "mdi:briefcase" }, state: "0" },
  "zone.garage": { entity_id: "zone.garage", attributes: { latitude: 37.981, longitude: 23.721, radius: 20, friendly_name: "Garage", icon: "mdi:garage" }, state: "0" },
  "zone.shop": { entity_id: "zone.shop", attributes: { latitude: 38.5, longitude: 24.0, radius: 50, friendly_name: "Shopping Center" }, state: "0" },
  "zone.passive": { entity_id: "zone.passive", attributes: { latitude: 37.9811, longitude: 23.7209, radius: 200, friendly_name: "Quiet", passive: true }, state: "0" },
};
const zones = M.locZones(hassFixture(zoneStates));
assert.strictEqual(zones.length, 5, "every zone of the home is read");
assert.deepEqual(M.locZoneNamed(zones, "home"), { ...zones.find((z) => z.slug === "home") }, "the tracker state names its zone");
assert.strictEqual(M.locZoneNamed(zones, "not_home"), null, "not_home is not a zone");
assert.strictEqual(M.locZoneAt(zones, M.locCoord(37.98, 23.72)).name, "Home", "a coordinate inside Home resolves to Home");
assert.strictEqual(M.locZoneAt(zones, M.locCoord(37.981, 23.721)).name, "Garage", "overlapping zones: the smallest one wins");
assert.strictEqual(M.locZoneAt(zones, M.locCoord(37.9811, 23.7209)).name, "Garage", "a passive zone never hides an active one");
assert.strictEqual(M.locZoneAt(zones, M.locCoord(-33.9, 18.4)), null, "a coordinate outside every zone matches nothing");
/* Zone assurance: a zero radius is a point, a bad radius falls back to 100 m, and the state is matched in any case. */
const oddZones = M.locZones(hassFixture({
  "zone.point": { attributes: { latitude: 1, longitude: 1, radius: 0, friendly_name: "Point" } },
  "zone.broken": { attributes: { latitude: 2, longitude: 2, radius: "wide", friendly_name: "Broken" } },
}));
assert.strictEqual(M.locZoneAt(oddZones, M.locCoord(1, 1)).name, "Point", "a zone with radius 0 still contains its own point");
assert.strictEqual(M.locZoneAt(oddZones, M.locCoord(1.001, 1)), null, "a zone with radius 0 contains nothing else");
assert.strictEqual(oddZones.find((z) => z.slug === "broken").radius, 100, "a radius that is not a number falls back to 100 m");
assert.strictEqual(M.locZoneNamed(zones, "HOME").name, "Home", "the tracker state is matched without case");
const noRadius = M.locZones(hassFixture({ "zone.none": { attributes: { latitude: 3, longitude: 3, friendly_name: "None" } } }));
assert.strictEqual(noRadius[0].radius, 100, "a zone without a radius uses the Home Assistant default");
const passiveOnly = M.locZones(hassFixture({ "zone.passive": zoneStates["zone.passive"] }));
assert.strictEqual(M.locZoneAt(passiveOnly, M.locCoord(37.9811, 23.7209)).name, "Quiet", "a passive zone still answers when nothing else contains the point");
const renamed = M.locZones(hassFixture({ "zone.home": { attributes: { ...zoneStates["zone.home"].attributes, friendly_name: "Casa" } } }));
assert.strictEqual(M.locZoneNamed(renamed, "home").name, "Casa", "a renamed zone keeps its tracker state");
const removed = M.locZones(hassFixture({ "zone.home": { attributes: zoneStates["zone.home"].attributes } }));
assert.strictEqual(removed.length, 1, "a removed zone is gone");
assert.ok(M.locDistance({ lat: 0, lon: 0 }, { lat: 0, lon: 0 }) === 0, "the same point is 0 m away");

// ── readings ────────────────────────────────────────────────────────────────
const missingHass = hassFixture({}, {});
assert.strictEqual(M.locRead(missingHass, { ...base, location_on: false }).status, "off", "disabled is its own state");
assert.strictEqual(M.locRead(missingHass, { ...base, location_entity: "" }).status, "none", "no entity is not an error");
assert.strictEqual(M.locRead(hassFixture({}, {}), base).status, "missing", "an entity that is gone is reported as missing");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unknown") }, {}), base).status, "unknown", "the owner's current reading is unknown, not a failure");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unavailable") }, {}), base).status, "unavailable", "unavailable is its own state");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("home") }, {}), base).status, "invalid", "a zone without coordinates has no usable position");
const ok = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("home", { latitude: 37.98, longitude: 23.72, gps_accuracy: 8 }), ...zoneStates }, {}), base);
assert.strictEqual(ok.status, "ok", "a real reading is ok");
assert.strictEqual(ok.zone.name, "Home", "the tracker's own zone is used");
assert.strictEqual(ok.accuracy, 8, "the reported accuracy is kept");
assert.strictEqual(M.locView(ok).text, "Home", "the section shows the zone name");
assert.strictEqual(M.locView(ok).icon, "mdi:home", "the zone icon is used");
const away = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("not_home", { latitude: -33.9, longitude: 18.4 }) }, {}), base);
assert.strictEqual(away.status, "ok", "outside every zone is a real position");
assert.strictEqual(M.locView(away).text, "Away", "outside every zone reads Away, never an invented address");
assert.strictEqual(M.locView(M.locRead(missingHass, base)).text, "Entity not found", "a gone entity is named plainly");
assert.strictEqual(M.locView(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unavailable") }, {}), base)).text, "Location not available", "an unavailable reading has neutral wording");
assert.strictEqual(M.locView(M.locRead(missingHass, base)).live, false, "an unavailable reading never looks live");
assert.strictEqual(M.locView(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unknown") }, {}), base)).zone, false, "unknown is not a zone");
const zero = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("not_home", { latitude: 0, longitude: 0 }) }, {}), base);
assert.strictEqual(zero.status, "ok", "a 0,0 pair is a real reading, not a missing one");
const last = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unavailable") }, {}), base, { entity: "device_tracker.s05_location", coord: { lat: 1, lon: 2 }, at: Date.now() });
assert.strictEqual(M.locView(last).text, "Last known location", "an earlier reading of this session is labelled, never shown as live");

// ── no position of the car: the home zone of Home Assistant is the map's place of last resort ──
assert.strictEqual(M.locHome(zones).id, "zone.home", "the home zone is found by its own key");
assert.strictEqual(M.locHome([]), null, "no zone means no home");
const noFix = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unknown"), ...zoneStates }, {}), base);
assert.strictEqual(noFix.status, "unknown", "a reading without a position keeps its own status");
assert.strictEqual(noFix.mapped, false, "the home zone is never a vehicle position");
assert.strictEqual(noFix.home.name, "Home", "the home zone gives the map a place to draw");
assert.strictEqual(M.locView(noFix).text, "Location not available", "the words stay neutral while the map shows the home zone");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unavailable"), ...zoneStates }, {}), base).home.name, "Home", "an unavailable reading also gets the home map");
assert.strictEqual(M.locRead(hassFixture({ ...zoneStates }, {}), base).home.name, "Home", "a missing entity also gets the home map");
const renamedHome = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unknown"), "zone.home": { attributes: { latitude: 1, longitude: 1, friendly_name: "Casa" } } }, {}), base);
assert.strictEqual(renamedHome.home.name, "Casa", "a renamed home zone is still the home zone");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unknown"), "zone.work": zoneStates["zone.work"] }, {}), base).home, null, "without a home zone no stand-in map is invented");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("unknown"), "zone.home": { attributes: { friendly_name: "Home" } } }, {}), base).home, null, "a home zone without coordinates is not a map position");
assert.strictEqual(M.locRead(hassFixture({ "device_tracker.s05_location": tracker("home", { latitude: 37.98, longitude: 23.72 }) }, {}), base).home, null, "a config with no zones has no home map");
assert.strictEqual(M.locRead(hassFixture({ ...zoneStates }, { ...base, location_entity: "" }), { ...base, location_entity: "" }).home, null, "no chosen entity means no map at all");

// ── freshness ───────────────────────────────────────────────────────────────
assert.strictEqual(M.locAgo(20 * 1000), "just now", "seconds read as just now");
assert.strictEqual(M.locAgo(5 * 60000), "5 min ago", "minutes are counted");
assert.strictEqual(M.locAgo(3 * 3600000), "3 h ago", "hours are counted");
assert.strictEqual(M.locAgo(NaN), "", "an unknown age prints nothing");

// ── direction of the car ────────────────────────────────────────────────────
assert.strictEqual(M.locHeading(0), null, "0 is what a parked car sends, not a direction");
assert.strictEqual(M.locHeading("90"), 90, "a heading from the tracker is used");
assert.strictEqual(M.locHeading(361), null, "a heading out of range is ignored");
assert.ok(Math.abs(M.locBearing({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }) - 90) < 0.01, "due east is 90 degrees");
const t0 = M.locStep(null, { lat: 0, lon: 0 }, null);
assert.strictEqual(t0.heading, null, "one position gives no direction");
assert.strictEqual(M.locStep(t0, { lat: 0, lon: 0.0001 }, null), t0, "GPS wander under 25 m never turns the car");
const t1 = M.locStep(t0, { lat: 0, lon: 0.001 }, null);
assert.ok(Math.abs(t1.heading - 90) < 0.01, "a real move gives the direction");
assert.strictEqual(M.locStep(t1, { lat: 0, lon: 0.001 }, null).heading, t1.heading, "a parked car keeps its direction");
assert.strictEqual(M.locStep(t1, { lat: 0, lon: 0.001 }, 200).heading, 200, "the tracker's own heading wins");
const rows = [{ a: { latitude: 0, longitude: 0 } }, { a: {} }, { a: { latitude: 0.001, longitude: 0 } }];
assert.ok(Math.abs(M.locHistoryHeading(rows)) < 0.01, "history gives a parked car its last direction (north here)");
assert.strictEqual(M.locHistoryHeading([]), null, "no history, no direction");

/* ── the car on the map: home with a red mark without a position, turned the short way, nothing on an old engine ── */
{
  const node = () => ({ style: {}, attrs: {}, getAttribute(k) { return this.attrs[k] ?? null; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const env = { window: {}, customElements: { get: () => undefined }, document: { createElement: () => { const img = node(), mark = node(); return { style: {}, querySelector: (s) => (s === "img" ? img : mark) }; } },
    carMarkerUrl: (color) => "marker/" + color, locStep: M.locStep, locHistoryHeading: M.locHistoryHeading, DeepalS05Card: function () {}, registerCardComponent: () => {} };
  vm.createContext(env);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "source/companion-location.js"), "utf8") + "\nthis.Part = CompanionLocationPart;", env);
  const part = new env.Part({ config: () => ({ car_color: "blue" }), hass: () => null, preview: () => false });
  const map = { editableLocations: [], entities: [1] };
  const record = { el: map, car: null, sig: "", angle: 0, m: { mapped: false, entity: "t", home: { lat: 1, lon: 2 }, accuracy: null } };
  part.paintCar(record);
  const mark = record.car.querySelector("span"), img = record.car.querySelector("img");
  assert.strictEqual(JSON.stringify(map.editableLocations[0].location), "[1,2]", "without a position the car stands at home");
  assert.strictEqual(mark.style.display, "grid", "and carries the red mark");
  assert.strictEqual(img.attrs.src, "marker/blue", "in the chosen paint colour");
  assert.strictEqual(map.entities.length, 0, "the standard marker is not drawn under it");
  const drive = (heading) => { record.m = { mapped: true, entity: "t", coord: { lat: 3, lon: 4 }, heading, accuracy: null }; part.track(record.m); part.paintCar(record); };
  drive(350);
  assert.strictEqual(mark.style.display, "none", "a real position has no mark");
  drive(10);
  assert.strictEqual(((record.angle % 360) + 360) % 360, 10, "the car points to the new heading");
  assert.ok(record.angle === 10 || record.angle === 370, "turned the short way");
  const old = { el: { entities: [1] }, m: record.m, car: null, sig: "", angle: 0 };
  part.paintCar(old);
  assert.strictEqual(old.el.entities.length, 1, "an engine without editableLocations keeps the standard marker");
}

// ── Quick Action gating ─────────────────────────────────────────────────────
assert.strictEqual(M.locAction(hassFixture({ "device_tracker.s05_location": tracker("home", { latitude: 1, longitude: 2 }) }, {}), { ...base, location_mode: "popup" }), true, "Popup mode shows the Quick Action");
assert.strictEqual(M.locAction(hassFixture({}, {}), { ...base, location_mode: "popup" }), false, "hiding on removes the Quick Action");
assert.strictEqual(M.locAction(hassFixture({}, {}), { ...base, location_mode: "popup", location_hide: false }), true, "hiding off keeps a compact Quick Action");
assert.strictEqual(M.locAction(hassFixture({ "device_tracker.s05_location": tracker("home", { latitude: 1, longitude: 2 }) }, {}), base), true, "the button follows its own switch in every display mode");
assert.strictEqual(M.locAction(hassFixture({}, {}), { ...base, location_mode: "trips" }), true, "Trips: the button opens the trips also without a position");
assert.strictEqual(M.locAction(hassFixture({}, {}), { ...base, location_on: false }), false, "no button while Map and trips is off");
assert.strictEqual(M.locActionView(hassFixture({ "device_tracker.s05_location": tracker("work", { latitude: 37.99, longitude: 23.73 }), ...zoneStates }, {}), { ...base, location_mode: "popup" }).text, "Work", "the Quick Action follows the current zone");
assert.strictEqual(M.locMode({}), "expand", "Expandable is the default");
assert.strictEqual(M.locMode({ location_mode: "nonsense" }), "expand", "an unknown mode falls back to Expandable");
assert.deepEqual(M.LOCATION_MODES, ["embed", "expand", "popup", "hero", "trips"], "five display modes; trips is drawn by companion-trips.js");
assert.strictEqual(M.locMode({ location_mode: "hero" }), "hero", "Hero Map is its own display mode");
assert.strictEqual(M.locView(ok).sub, "GPS available", "a real fix says GPS available");
assert.strictEqual(M.locView(noFix).sub, "Waiting for vehicle GPS data", "no fix waits, and names no position");
assert.strictEqual(M.locAction(hassFixture({ "device_tracker.s05_location": tracker("home", { latitude: 1, longitude: 2 }) }, {}), { ...base, location_mode: "hero" }), true, "Hero Map keeps the button too");

// ── zone keys: the tracker state is authoritative ───────────────────────────
assert.strictEqual(M.locZoneNamed(zones, "zone.work").name, "Work", "a state holding the full entity id still resolves");
assert.strictEqual(M.locZoneNamed(renamed, "casa").name, "Casa", "Home Assistant reports a renamed zone by its own key");
assert.strictEqual(M.locZoneNamed(renamed, "home").name, "Casa", "the entity key keeps working after a rename");
assert.strictEqual(M.locZoneNamed(passiveOnly, "passive").name, "Quiet", "a passive zone named by the tracker is still that zone");
const disagree = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("work", { latitude: 37.98, longitude: 23.72, gps_accuracy: 30 }), ...zoneStates }, {}), base);
assert.strictEqual(disagree.zone.name, "Work", "the tracker's own zone wins over the coordinate, as in Home Assistant");
const cross = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("work", { latitude: -33.9, longitude: 18.4, gps_accuracy: 30 }), ...zoneStates }, {}), base);
assert.strictEqual(cross.zone.name, "Work", "a zone state without a nearby coordinate is never replaced by a guess");
const noZoneState = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("not_home", { latitude: 37.99, longitude: 23.73, gps_accuracy: 30 }), ...zoneStates }, {}), base);
/* not_home is Home Assistant's own answer: the coordinates place the marker, they never turn it into a zone. */
assert.strictEqual(noZoneState.zone, null, "not_home keeps its own meaning, even with coordinates inside a zone");
assert.strictEqual(M.locView(noZoneState).text, "Away", "not_home reads Away, exactly as Home Assistant shows it");
assert.strictEqual(noZoneState.status, "ok", "a not_home reading with coordinates still has a position for the map");
assert.strictEqual(noZoneState.accuracy, 30, "GPS accuracy is reported, never inferred from the zone radius");
const placeName = M.locRead(hassFixture({ "device_tracker.s05_location": tracker("Office parking", { latitude: 37.99, longitude: 23.73, gps_accuracy: 30 }), ...zoneStates }, {}), base);
assert.strictEqual(placeName.zone.name, "Work", "a state that names no Home Assistant zone is the one case that uses the coordinates");

// ── the native map adapter: no reliance on an element that is already defined ─
(async () => {
  const source = fs.readFileSync(path.join(ROOT, "source/companion-location.js"), "utf8");
  const cut = source.indexOf("/* The shared part of every surface");
  assert.ok(cut > 0, "the adapter block is found in the source");
  const adapter = source.slice(0, cut);
  /* The element factory: it carries the properties the adapter feature-detects, and nothing else. */
  /* A real custom element carries its reactive properties on the prototype, so `in` finds them. The factory here
     carries the same names as own fields. */
  const element = (tag) => ({ localName: tag, className: "", hass: undefined, config: null, entities: undefined, nodes: undefined,
    zoom: undefined, themeMode: undefined, autoFit: undefined, fitZones: undefined, darkMode: undefined,
    removed: false, setConfig(config) { this.config = config; }, remove() { this.removed = true; } });
  const load = (env) => {
    const ctx = { console: { warn() {} }, LOCATION_ZOOM: 15, window: env.window, customElements: env.customElements, document: env.document, Math, Promise, setTimeout, clearTimeout };
    vm.createContext(ctx);
    vm.runInContext(adapter + "\nthis.api={locMapCreate,locMapConfig,locMapEngine,locMapNative,locMapBuild};", ctx, { filename: "location-adapter.js" });
    return ctx.api;
  };
  const hass = { themes: { darkMode: true } };
  const engineClass = class { };
  const freshEnv = () => ({ window: {}, customElements: { get: () => undefined }, document: { createElement: element } });
  /* The reported case: the user never opened a map card or the Map dashboard, so no map element is registered. */
  assert.strictEqual(load(freshEnv()).locMapEngine(), "", "no map card element is registered on a fresh page");
  /* 1. The engine is registered: the map is the surface itself, never a card around it. */
  const engineEnv = { window: {}, customElements: { get: (tag) => (tag === "ha-map" ? engineClass : undefined) }, document: { createElement: element } };
  const surface = await load(engineEnv).locMapCreate(hass, "device_tracker.s05_location");
  assert.ok(surface && surface.localName === "ha-map", "the native map engine is used directly, without the Lovelace card");
  assert.deepEqual(surface.entities, [{ entity_id: "device_tracker.s05_location" }], "the engine takes the tracker as its entity list");
  assert.strictEqual(surface.zoom, 15, "the engine zooms to the vehicle");
  assert.strictEqual(surface.themeMode, "auto", "the engine follows the Home Assistant theme itself");
  assert.strictEqual(surface.autoFit, false, "one fit at load, and later updates keep the user's zoom and pan");
  assert.strictEqual(surface.hass, hass, "a release that takes hass receives it");
  assert.strictEqual(surface.config, null, "no card configuration is involved in the surface");
  /* Lifecycle: the engine has the states before its entity setter runs, and a theme change reaches an open map. */
  const orderEnv = { window: {}, customElements: { get: (tag) => (tag === "ha-map" ? engineClass : undefined) },
    document: { createElement: (tag) => {
      const el = element(tag);
      Object.defineProperty(el, "entities", { get() { return el._entities; }, set(value) { el._entities = value; el._hassAtEntities = el.hass; } });
      return el;
    } } };
  const ordered = await load(orderEnv).locMapCreate(hass, "device_tracker.s05_location");
  assert.strictEqual(ordered._hassAtEntities, hass, "the engine has hass before it receives the entity list");
  assert.ok(/if \("darkMode" in have\.el\) have\.el\.darkMode = this\.d\.dark\(\) !== false;/.test(source), "a theme change is passed to an open map");
  /* 2. An older engine contract: nodes instead of entities, and only darkMode. */
  const oldElement = (tag) => { const el = element(tag); delete el.entities; delete el.themeMode; el.darkMode = undefined; return el; };
  const oldEnv = { window: {}, customElements: { get: (tag) => (tag === "ha-map" ? engineClass : undefined) }, document: { createElement: oldElement } };
  const oldSurface = await load(oldEnv).locMapCreate(hass, "device_tracker.s05_location");
  assert.deepEqual(oldSurface.nodes, [{ entity_id: "device_tracker.s05_location" }], "an older engine receives its nodes");
  assert.strictEqual(oldSurface.darkMode, true, "an older engine receives the theme it understands");
  /* 3. A frontend that offers a map element it cannot drive: the card is the fallback. */
  const asked = [];
  const bare = (tag) => { const el = element(tag); delete el.entities; delete el.nodes; return el; };
  const cardEnv = {
    window: { loadCardHelpers: async () => ({ createCardElement: (config) => { asked.push(config); return element("hui-map-card"); } }) },
    customElements: { get: (tag) => (tag === "ha-map" ? class NoReactiveProperties { } : undefined) }, document: { createElement: bare },
  };
  const card = await load(cardEnv).locMapCreate(hass, "device_tracker.s05_location");
  assert.ok(card && card.localName === "hui-map-card", "the card is used only when the engine cannot be driven");
  assert.strictEqual(card.hass, hass, "the fallback card receives hass");
  assert.strictEqual(asked.length, 1, "one map card is created");
  assert.deepEqual(asked[0], { type: "map", entities: ["device_tracker.s05_location"], default_zoom: 15, hours_to_show: 0, theme_mode: "auto" }, "the fallback follows the theme itself and shows no history trail");
  /* 4. The import that the loader performs registers the engine: the surface wins and the card frame is dropped. */
  let imported = false;
  const lateEnv = {
    window: { loadCardHelpers: async () => ({ createCardElement: () => { imported = true; return element("hui-map-card"); } }) },
    customElements: { get: (tag) => (tag === "ha-map" && imported ? engineClass : undefined) }, document: { createElement: element },
  };
  const late = await load(lateEnv).locMapCreate(hass, "device_tracker.s05_location");
  assert.ok(late && late.localName === "ha-map", "loading the card registers the engine, so the surface is used");
  assert.strictEqual(late.removed, false, "the surface itself is kept");
  /* 5. An error card is not a map, and a page with no map at all says so instead of showing a broken map. */
  const errorEnv = { window: { loadCardHelpers: async () => ({ createCardElement: () => element("hui-error-card") }) }, customElements: { get: () => undefined }, document: { createElement: element } };
  assert.strictEqual(await load(errorEnv).locMapCreate(hass, "device_tracker.s05_location"), null, "an error card is never used as a map");
  const brokenEnv = { window: { loadCardHelpers: async () => { throw new Error("offline"); } }, customElements: { get: (tag) => (tag === "hui-map-card" ? engineClass : undefined) }, document: { createElement: element } };
  const fallback = await load(brokenEnv).locMapCreate(hass, "device_tracker.s05_location");
  assert.ok(fallback && fallback.localName === "hui-map-card", "a failing loader falls back to an already registered card");
  assert.strictEqual(fallback.config.theme_mode, "auto", "the fallback map follows the theme too");
  assert.strictEqual(await load(freshEnv()).locMapCreate(hass, "device_tracker.s05_location"), null, "no loader and no element means no map, not a broken map");
  assert.strictEqual(await load(engineEnv).locMapCreate(hass, ""), null, "no entity means no map");

  // ── the built card wires the same model in ─────────────────────────────────
  const bundle = fs.readFileSync(path.join(ROOT, "custom_components/deepal_companion/frontend/companion-card.js"), "utf8");
assert.ok(/registerCardComponent\(\{\s*id:\s*"location"/.test(bundle), "the card registers the location component");
assert.ok(/const CARD_COMPONENT_ORDER = \[[^\]]*"location"/.test(bundle), "the component order includes location");
assert.ok(bundle.split('location: "Map and trips"').length === 3 && !/Vehicle location"|Location section|Location map/.test(bundle), "the section and the button carry one label");
assert.ok(bundle.includes('location_mode: "expand"'), "Expandable is the default mode in the built card");
assert.ok(bundle.includes("locMapBuild") && bundle.includes("loadCardHelpers"), "the native map adapter is inside the card bundle");
assert.ok(bundle.includes("this._heroMap") && bundle.includes("data-hmap") && bundle.includes("id=\"locbtn\""), "the hero switches between the vehicle and the map through its own toolbar button");
assert.ok(bundle.includes('"Show vehicle location"') && bundle.includes('"Show vehicle"'), "the hero toggle is labelled for both views");
assert.ok(bundle.includes('T("Hero map")'), "the Appearance Studio offers Hero Map");
assert.ok(!/locbtn[\s\S]{0,80}_onAction/.test(bundle), "the hero toggle never sends a vehicle command");
assert.ok(bundle.includes('LOCATION_MAP_ENGINE = "ha-map"') && bundle.includes('"entities" in el'), "the bundle drives the native map engine itself");
assert.ok(bundle.includes("--ha-card-border-width:0"), "the fallback card loses its frame with Home Assistant's own variables");
assert.ok(bundle.includes('T("Map shows your home zone")') && bundle.includes("data-loc-home"), "a tracker without a fix gets the map at the home zone of Home Assistant");
assert.ok(/want\(m\) \{ return m\.mapped \? m\.entity : m\.home \? "zone\.home" : ""; \}/.test(bundle), "the home map is drawn for zone.home, never for the car");
assert.ok(bundle.includes('theme_mode: "auto"'), "the bundle asks the native map to follow the theme");
assert.ok(!/locMapBuild[\s\S]{0,200}googleapis/.test(bundle), "no external map provider is called");
assert.ok(!bundle.includes("LOCATION_WINDOW_CSS") && !bundle.includes("_locSheet"), "there is one window, Map and trips: the older map window is gone");
assert.ok(bundle.includes("data-loc-kicker") && bundle.includes('T("GPS available")'), "the window states the GPS status once");
assert.ok(bundle.includes("locamb-b") && bundle.includes("loc-strip") && bundle.includes("loc-map-demo"), "the ambient map and the location strip are the two card surfaces");
assert.ok(bundle.includes('T("Last GPS fix")') && bundle.includes('T("Last tracker update")'), "each time row says what it measures");
assert.ok(!bundle.includes('T("Last location update")'), "the tracker entity update is never called a location update");
assert.ok(bundle.includes("previewLocation") && bundle.includes("companion_preview_location"), "the Appearance Studio has synthetic location states");
assert.ok(bundle.includes("location: {") && bundle.includes("actionView:"), "the shared location API is on the card's UI object");

// ── the panel and the Control Center reuse it, and add no second implementation ─
/* ── privacy and diagnostics: the coordinates stay in the browser ── */
const modelSource = fs.readFileSync(path.join(ROOT, "source/core/location-model.js"), "utf8");
for (const banned of ["fetch(", "XMLHttpRequest", "navigator.geolocation", "localStorage", "sessionStorage", "callService", "companionRequest", "indexedDB"]) {
  assert.ok(!adapter.includes(banned), "the location adapter never uses " + banned);
  assert.ok(!modelSource.includes(banned), "the location model never uses " + banned);
}
const diagnostics = fs.readFileSync(path.join(ROOT, "custom_components/deepal_companion/diagnostics.py"), "utf8");
assert.ok(!/latitude|longitude|gps_accuracy|location_entity/.test(diagnostics), "Download diagnostics carries no coordinates and no location entity");
assert.ok(bundle.includes("loc-map-demo") && bundle.includes("Map preview"), "the Appearance Studio shows a labelled placeholder instead of real tiles");
/* Appearance Studio: the four settings are there, and the section follows the saved widget order. */
assert.ok(/this\._tg\("location_on"/.test(bundle), "the Appearance Studio has the on/off switch");
assert.ok(/this\._tg\("location_hide"/.test(bundle) && bundle.includes('data-set="location_entity"'), "the Appearance Studio has the entity field and the hide choice");
assert.ok(bundle.includes('node.style.order = String(Math.max(0, (c.order || []).indexOf("location")))'), "the section follows the saved widget order");
assert.ok(bundle.includes("location_hide: false"), "hiding is off by default: the car stays on the map");
assert.ok(bundle.includes("editableLocations") && bundle.includes("images/marker/"), "the car is drawn with its own top view");
/* Settings Accessibility: the window's gear opens the one editor, only for an administrator, never in the preview; the section list never writes location_on. */
assert.ok(bundle.includes('"data-tr": "settings"') && bundle.includes("canSettings:") && bundle.includes("#control-center/location-setup"), "the window has a line that opens the Map and trips settings");
assert.ok(/canSettings: \(\) => !!\(this\._rawHass \|\| this\._hass\)\?\.user\?\.is_admin/.test(bundle), "the gear is for administrators, like the card's Settings button");
assert.ok(!/hidden:[^;]*location_on/.test(bundle.slice(bundle.indexOf("if (d.vis)"), bundle.indexOf("if (d.vis)") + 900)), "showing or hiding a section never changes location_on");

const front = (name) => fs.readFileSync(path.join(ROOT, "custom_components/deepal_companion/frontend", name), "utf8");
const panel = front("companion-panel.js");
for (const preset of ["loc-home", "loc-work", "loc-zone", "loc-away", "loc-unknown"]) assert.ok(!panel.includes("'" + preset + "'"), "the Appearance Studio preview offers " + preset);
const cc = front("companion-control-center.js");
assert.ok(/case "location": return this\.locationMarkup\(\)/.test(cc), "the Control Center renders the location widget");
assert.ok(/widgetShown\(id\)/.test(cc) && cc.includes('id !== "location"'), "the widget is gated on the saved configuration");
assert.ok(!/locZoneAt|locMapBuild|locRead\(/.test(cc), "the Control Center holds no second location model or map");
assert.ok(/this\.UI\?\.location\?\.mount/.test(cc), "the Control Center shows the card's own window");
for (const code of ["de", "el", "es", "it"]) {
  const dict = front("lang/" + code + ".js");
  for (const key of ["Map preview", "From your Home Assistant zones", "Location: Custom zone", "Location: Unknown", "Map shows your home zone", "Last GPS fix", "Last tracker update", "Hero map", "GPS available", "Show vehicle location"]) assert.ok(dict.includes('"' + key + '"'), code + " translates " + key);
}

/* ── Hero Map refinement (LOC-01…LOC-13): one overlay system, one action slot, one header ── */
const locCss = fs.readFileSync(path.join(ROOT, "source/styles/card-location.css"), "utf8");
assert.ok(/\.hero\[data-hmap="1"\] \.shade-left/.test(locCss) && /\.hero\[data-hmap="1"\] \.shade-top/.test(locCss) && /\.hero\[data-hmap="1"\] \.shade-bot/.test(locCss), "the hero's dark shades leave Map View (they sat above the map and dimmed it)");
assert.ok(locCss.includes('.hero[data-hmap="1"] .foot { display:none; }'), "Map View hides the settings action: one bottom-right action, not two over one slot");
assert.ok(locCss.includes('.hero[data-hmap="1"] .title'), "Map View leaves the top-left corner to the native zoom control");
assert.ok(/\.hmap-info \{[^}]*z-index:4/.test(locCss), "the location text sits above the map and its fade");
assert.ok(/\.hmap-open \{[^}]*z-index:4/.test(locCss), "the Expand Map action sits above the fade too");
assert.ok(/\.hmap-veil \{[^}]*pointer-events:none/.test(locCss) && /\.locamb-g \{[^}]*pointer-events:none/.test(locCss), "decorative overlays never take a pointer event");
assert.ok(!/\.hmap[^,{]*\{[^}]*(brightness|contrast|saturate|hue-rotate)\(/.test(locCss) && !/\.loc-map[^,{]*\{[^}]*(brightness|contrast|saturate)\(/.test(locCss), "no brightness, contrast or saturation filter on map tiles");
assert.ok(locCss.includes(".hmap.muted .hmap-info b"), "a missing GPS reading gets a smaller, neutral heading");
assert.ok(/linear-gradient\(to top[^;]*transparent 52%\)/.test(locCss) && !/linear-gradient\(90deg/.test(locCss.slice(locCss.indexOf(".hmap-veil"), locCss.indexOf(".hmap-info"))), "the fade is local to the bottom text, with no side gradients and no vignette");

console.log("PASS: vehicle location model, discovery, zones, readings, freshness, Quick Action gating, native map adapter, Hero Map layering and studio/Control Center reuse");
})().catch((error) => { console.error(error); process.exit(1); });
